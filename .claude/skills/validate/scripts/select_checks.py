#!/usr/bin/env python3
"""Choose HYPERION's checks for the changed files and print them as a tiered check plan.

Usage:
    select_checks.py [TASK_ID] [--base REF | --base A..B] [--feature PLAN_SET] [--args-stdin]

Changes are the working tree against REF (default HEAD) plus untracked files, or, for A..B, the
commits in that range. A bare word that names a commit is taken as the base. The plan has three
tiers: targeted checks for what changed (fast), the task's acceptance commands when a task ID is
given, and the gate to finish with: `just smart-ci`, the part of `just ci` that the branch's change
needs (integration runs the full `just ci`). `--feature` names the plan set when plan numbers are
ambiguous.
`--args-stdin` reads the arguments from standard input as one line of free text.

Always exits 0. Problems are printed in the plan as `TOOLING ERROR:` lines, and ignored arguments
are listed, so the caller can report them.
"""

from __future__ import annotations

import re
import shlex
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True

# P for a galaxy plan task, R for a rendering plan task, G for a game simulation plan task, W for a
# startup and main window plan task; plan_task.py picks the plan set by it. A task (P02.T5), a subtask (P05.T1.a) or a sub-subtask
# (P14.T54.b.l).
TASK_RE = re.compile(r"^([PRGW])(\d{2})\.T(\d+)((?:\.[a-z]+){0,2})$", re.IGNORECASE)
RUST_FILE = re.compile(r"(\.rs|Cargo\.(toml|lock)|clippy\.toml|rustfmt\.toml|rust-toolchain\.toml)$|^\.cargo/")
TS_FILE = re.compile(
    r"(\.(ts|tsx|mts|cts|js|mjs|cjs|jsx)|package\.json|tsconfig[^/]*\.json|pnpm-lock\.yaml|"
    r"\.oxlintrc\.json|pnpm-workspace\.yaml)$"
)
GENERATED = "packages/protocol/src/generated/"
PRETTIER_SKIP = re.compile(rf"(\.(rs|toml|lock)$|^{GENERATED}|^\.claude/|^target/)")
WORKSPACE_WIDE = re.compile(r"^(Cargo\.(toml|lock)|rust-toolchain\.toml|rustfmt\.toml|\.cargo/)")
INFRA = re.compile(r"^(justfile|\.github/|\.pre-commit-config\.yaml)")
# The engine, the smoke harness and every shader (catalogued in `view/engine/catalogue.ts`): a
# change to any runs `just test-render` (R01.T9.e).
RENDER_PATHS = re.compile(
    r"^apps/hyperion/(src/renderer/src/view/(engine|shaders)/|src/renderer/src/smoke/|src/smoke/|"
    r"src/renderer/smoke\.html$|scripts/testRender\.sh$)|\.wgsl$"
)
# The files that choose what each quality setting makes, its materials and pipelines (plan R12,
# R12.T7.a): a change to any runs `just test-render`'s ladder part alone (`--part=ladder`), and a
# change that runs the whole of test-render runs the ladder in it. `tools/smart-ci/smart_ci.py`'s
# `LADDER_PATHS` is the same table, and its tests hold the two equal.
LADDER_PATHS = re.compile(
    r"^apps/hyperion/src/renderer/src/view/(photoreal/renderer|terrain/(materialSet|terrainPass)|"
    r"quality/qualitySetting|atmosphere/settings|surface/decoration/decorationSetting)\.ts$"
)
# The engine that draws a lit body without an atmosphere by its lit modules' airless twins (plan R07,
# perf-bodies-pass): a change to it runs `just test-render`'s twins part alone (`--part=twins`), and a
# change that runs the whole of test-render runs the twins' part in it. `tools/smart-ci/smart_ci.py`'s
# `TWINS_PATHS` is the same table, and its tests hold the two equal.
TWINS_PATHS = re.compile(r"^apps/hyperion/src/renderer/src/view/atmosphere/sourceTableEngine\.ts$")
# A test marked slow runs only under `just test-slow`, so a change that touches one runs those slow
# tests by name beside the gate (never the whole slow suite, which is integration's `just ci-slow`).
SLOW_MARK = re.compile(r'#\[ignore\s*=\s*"slow')
DETERMINISM_CRATES = {"hyperion-sim", "hyperion-base", "hyperion-surface", "hyperion-testkit", "hyperion-fit",
                      "hyperion-game", "hyperion-ecs"}
# `cargo test` runs ts-rs's export tests, which rewrite the checked-in bindings through
# TS_RS_EXPORT_DIR (.cargo/config.toml). An environment value takes precedence over that config,
# so pointing it at a scratch directory keeps the tree untouched and `gen-protocol-check` honest.
NO_EXPORT = 'TS_RS_EXPORT_DIR="$(mktemp -d)" '


CATALOGUE = "apps/hyperion/src/renderer/src/view/engine/catalogue.ts"
RELATIVE_IMPORT = re.compile(r'\bfrom\s+"(\.{1,2}/[^"]+)"')


class ToolingError(Exception):
    pass


def catalogue_sources(root: Path) -> set[str]:
    """The files the shader catalogue imports, whose specs it renders (R01.T9.e).

    A material's blend, cull, uniforms and bindings can live beside its feature (the wireframe's in
    `view/wireframe/submit.ts`), so a change there routes `just test-render` as a shader's does.
    """
    path = root / CATALOGUE
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return set()
    sources: set[str] = set()
    for spec in RELATIVE_IMPORT.findall(text):
        resolved = (path.parent / spec).resolve()
        for candidate in (resolved.with_suffix(".ts"), resolved.with_suffix(".tsx"), resolved / "index.ts"):
            if candidate.is_file():
                sources.add(candidate.relative_to(root.resolve()).as_posix())
                break
    return sources


def harness_runs(changed: list[str], catalogued: set[str]) -> tuple[list[str], list[str], list[str]]:
    """The changed files that run the whole of `just test-render`, those that run its ladder part
    alone (`LADDER_PATHS`), and those that run its twins part alone (`TWINS_PATHS`), as `just
    smart-ci` routes them."""
    render = [f for f in changed if RENDER_PATHS.search(f) or f in catalogued]
    ladder = [f for f in changed if f not in render and LADDER_PATHS.search(f)]
    twins = [f for f in changed if f not in render and TWINS_PATHS.search(f)]
    return render, ladder, twins


def git(root: Path, *args: str) -> list[str]:
    """Run git with NUL-separated output (`-z`), so unusual file names come back unquoted."""
    try:
        out = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True, check=True)
    except (OSError, subprocess.CalledProcessError) as err:
        detail = err.stderr.strip() if isinstance(err, subprocess.CalledProcessError) else str(err)
        raise ToolingError(f"git {' '.join(args)} failed: {detail}") from err
    return [p for p in out.stdout.split("\0") if p]


def is_commit(root: Path, ref: str) -> bool:
    proc = subprocess.run(
        ["git", "-C", str(root), "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}"],
        capture_output=True,
        text=True,
    )
    return proc.returncode == 0


def is_base(root: Path, word: str) -> bool:
    if ".." in word:
        start, _, end = word.partition("..")
        return bool(start) and is_commit(root, start) and is_commit(root, end or "HEAD")
    return is_commit(root, word)


def repo_root() -> Path:
    here = Path(__file__).resolve().parent
    proc = subprocess.run(["git", "-C", str(here), "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    return Path(proc.stdout.strip()) if proc.returncode == 0 else here.parents[3]


def normal_task(word: str) -> str | None:
    m = TASK_RE.match(word.strip(",;:."))
    if not m:
        return None
    return f"{m[1].upper()}{m[2]}.T{m[3]}" + m[4].lower()


def parse_args(root: Path, argv: list[str]) -> tuple[str | None, str, str | None, list[str]]:
    """Returns the task ID, the base, the plan set and warnings about the arguments."""
    if "--args-stdin" in argv:
        text = sys.stdin.read()
        try:
            extra = shlex.split(text)
        except ValueError:
            extra = text.split()
        argv = [a for a in argv if a != "--args-stdin"] + extra
    task, base, feature = None, None, None
    warnings: list[str] = []
    ignored: list[str] = []
    it = iter(argv)
    for word in it:
        flag, eq, value = word.partition("=")
        if flag in ("--base", "--feature"):
            if not eq:
                value = next(it, "")
            if not value:
                warnings.append(f"`{flag}` was given without a value; ignored.")
            elif flag == "--base":
                base = value
            else:
                feature = value
        elif found := normal_task(word):
            if task and found != task:
                warnings.append(f"Several task IDs given; using {task}, ignoring {found}.")
            else:
                task = found
        elif base is None and is_base(root, word):
            base = word
        else:
            ignored.append(word)
    if ignored:
        warnings.append("Ignored arguments: " + " ".join(ignored))
    return task, base or "HEAD", feature, warnings


def read_or_empty(path: Path) -> str:
    """The file's text, or `""` if it cannot be read (gone, renamed away, or not text)."""
    try:
        return path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def crate_of(path: str) -> str | None:
    parts = path.split("/")
    return parts[1] if len(parts) > 2 and parts[0] == "crates" else None


def changes(root: Path, base: str) -> tuple[list[str], set[str], str]:
    """The changed paths, the deleted ones, and a description of what was compared."""
    if not is_base(root, base):
        raise ToolingError(f"--base {base!r} is not a commit or an A..B range of commits in {root}.")
    if ".." in base:
        start, _, end = base.partition("..")
        end = end or "HEAD"
        changed = git(root, "diff", "-z", "--name-only", start, end)
        deleted = set(git(root, "diff", "-z", "--name-only", "--diff-filter=D", start, end))
        return sorted(set(changed)), deleted, f"the commits {start}..{end} (checks still run on the working tree)"
    changed = git(root, "diff", "-z", "--name-only", base) + git(root, "ls-files", "-z", "--others", "--exclude-standard")
    deleted = set(git(root, "diff", "-z", "--name-only", "--diff-filter=D", base))
    return sorted(set(changed)), deleted, f"the working tree against {base}, untracked files included"


def main() -> None:
    root = repo_root()
    task, base, feature, warnings = parse_args(root, sys.argv[1:])
    print(f"Repository: {root}")
    try:
        changed, deleted, compared = changes(root, base)
    except ToolingError as err:
        print(f"TOOLING ERROR: {err}")
        print("No check plan was made. Report this; the caller must fix the arguments.")
        return
    print(f"Changes: {compared}")
    if task:
        print(f"Task: {task}" + (f" (plan set {feature})" if feature else ""))
    for warning in warnings:
        print(f"Note: {warning}")
    print()

    if not changed and task is None:
        print("No changed files. Nothing to validate unless the caller asked for the full gate:")
        print(f"- `{NO_EXPORT}just ci`")
        return

    rust = [f for f in changed if RUST_FILE.search(f)]
    ts = [f for f in changed if TS_FILE.search(f) and not f.startswith(GENERATED)]
    prettier = [f for f in changed if not PRETTIER_SKIP.search(f)]
    goldens = [f for f in changed if "/tests/golden/" in f]
    crates = sorted({c for f in rust + goldens if (c := crate_of(f))})
    workspace_wide = any(WORKSPACE_WIDE.search(f) for f in changed)
    infra = [f for f in changed if INFRA.search(f)]
    protocol = [f for f in changed if f.startswith(("crates/hyperion-protocol/", GENERATED))]
    client = bool(ts or protocol)
    determinism = [f for f in changed if crate_of(f) in DETERMINISM_CRATES] or (workspace_wide and bool(rust))
    slow_marked = sorted(f for f in rust if f not in deleted and SLOW_MARK.search(read_or_empty(root / f)))
    benches = sorted({f for f in changed if re.match(r"crates/[^/]+/benches/[^/]+\.rs$", f)})
    manifests = [f for f in changed if f.endswith(("package.json", "pnpm-lock.yaml"))]
    ux_guide = "docs/frontend/ux-guidelines.md" in changed

    areas = []
    if rust or goldens:
        areas.append(f"Rust ({', '.join(crates) or 'workspace'})")
    if ts:
        areas.append("TypeScript")
    if protocol:
        areas.append("protocol")
    if goldens:
        areas.append(f"{len(goldens)} golden file(s)")
    if infra:
        areas.append("build or hook config")
    docs = [f for f in changed if f.endswith(".md")]
    if docs:
        areas.append(f"{len(docs)} Markdown file(s)")
    print(f"Changed files ({len(changed)}): {'; '.join(areas) or 'other'}")
    for f in changed[:40]:
        print(f"  {f}{'  (deleted)' if f in deleted else ''}")
    if len(changed) > 40:
        print(f"  … and {len(changed) - 40} more")
    print()

    tier1: list[tuple[str, str]] = []
    if protocol:
        tier1.append(("just gen-protocol-check", "protocol types or bindings changed; runs before any test can rewrite them"))
    if rust:
        tier1.append(("cargo fmt --all -- --check", "Rust files changed"))
        tier1.append(("cargo clippy --workspace --all-targets -- -D warnings", "Rust files changed; pedantic, warnings are errors"))
        tier1.append(("just doc-check", "Rust files changed; rustdoc with -D warnings: no links to private items, no broken or redundant links"))
    if workspace_wide and rust:
        tier1.append((f"{NO_EXPORT}cargo test --workspace", "workspace-wide Rust config changed"))
    else:
        for crate in crates:
            prefix = NO_EXPORT if crate == "hyperion-protocol" else ""
            tier1.append((f"{prefix}cargo test -p {crate}", f"{crate} changed"))
    for bench in benches:
        tier1.append((f"cargo bench -p {crate_of(bench)} --bench {Path(bench).stem} -- --test", "benchmark changed; runs each once"))
    if prettier:
        tier1.append(("pnpm format:check", "Prettier owns TS, CSS, JSON, YAML and Markdown formatting"))
    if client:
        tier1.append(("pnpm typecheck", "TypeScript or the bindings it imports changed"))
    if ts:
        tier1.append(("pnpm lint", "oxlint --type-aware --deny-warnings"))
    if client:
        tier1.append(("pnpm test", "TypeScript or the bindings it imports changed"))

    if any(cmd.startswith(NO_EXPORT) for cmd, _ in tier1):
        print(f"Commands starting `{NO_EXPORT.strip()}` send ts-rs's binding export to a scratch")
        print("directory, so the tests don't rewrite the checked-in bindings. Run them exactly as written.\n")
    print("## Tier 1: targeted (run all; stop before tier 2 if any fail)\n")
    if tier1:
        for i, (cmd, why) in enumerate(tier1, 1):
            print(f"{i}. `{cmd}`  # {why}")
    else:
        print("(nothing targeted for these files)")
    print()

    print("## Tier 2: task acceptance\n")
    if task:
        script = root / ".claude" / "skills" / "implement-task" / "scripts" / "plan_task.py"
        if script.exists():
            cmd = [sys.executable, "-B", str(script), task, "--acceptance"] + (["--feature", feature] if feature else [])
            out = subprocess.run(cmd, capture_output=True, text=True, cwd=root)
            if out.returncode == 0:
                print(out.stdout.strip())
                print("\n(A command listed here and in tier 3 runs once, in tier 3. A `just ci` here is met by")
                print("tier 3's `just smart-ci`: a lane's gate is smart-ci, and integration runs the full `just ci`.)")
            else:
                print(f"TOOLING ERROR: plan_task.py exited {out.returncode}; report it, and read the task's")
                print(f"acceptance criteria in its plan by hand. Its message: {(out.stderr or out.stdout).strip()}")
        else:
            print(f"TOOLING ERROR: {script} not found; read {task}'s acceptance criteria in its plan by hand.")
    else:
        print("(no task ID given)")
    print()

    # A lane's gate is `just smart-ci`: the steps of `just ci` that the branch's change reaches, against
    # its merge-base with the integration branch, uncommitted and untracked files included, with
    # `just test-render` when a shader, the engine or the smoke harness changed (R01.T9.e), and its
    # ladder part alone when a file that chooses what a setting makes did (R12.T7.a), and its twins
    # part alone when the airless twins' engine did (plan R07, perf-bodies-pass). The
    # orchestrator's integration runs the full `just ci`, and `just ci-slow` stays the full gate. The
    # slow tests run only under `just test-slow`, so a changed file that marks one runs those tests by
    # name beside the gate.
    gate: list[tuple[str, str]] = [
        (
            f"{NO_EXPORT}just smart-ci",
            "the lane's gate: the steps of `just ci` the change reaches, test-render included where "
            "needed, and of the suites the tests that reach the changed code through its graph "
            "(`just smart-ci --plan` lists them, each with its cause; `--all-tests` runs every test "
            "of the changed crates instead)",
        )
    ]
    if slow_marked:
        gate.append((f"just test-slow <the slow tests in {', '.join(slow_marked[:3])}>",
                     "the slow tests the change marks, by name; never the whole slow suite"))
    skipped: list[str] = []
    if client or infra:
        gate.append(("pnpm build", "the client must still build"))
    # The WebAssembly checks are no separate step: `just smart-ci` runs the fast suites on wasm32 of
    # the crates that changed, as `just ci` does for all of them, and each fails, naming
    # `just wasm-tools`, when a tool is missing (plan R04, T7.c).
    if determinism:
        skipped.append("AArch64 golden run: nowhere to run it (no remote, and the CI workflow was removed on "
                       "2026-09-22; plan 01's Risks says how to restore one)")
    if manifests:
        skipped.append("`pnpm install --frozen-lockfile`: it would change node_modules. Check "
                       "instead that pnpm-lock.yaml changed together with any package.json dependency change")
    print("## Tier 3: gate (run after tiers 1 and 2 pass)\n")
    for i, (cmd, why) in enumerate(gate, 1):
        print(f"{i}. `{cmd}`  # {why}")
    if skipped:
        print("\nNot runnable here (report as skipped, never as passed):")
        for s in skipped:
            print(f"- {s}")
    print()

    notes = []
    if goldens:
        notes.append(
            "Golden files changed: `python3 .claude/skills/sim-determinism/scripts/golden_diff.py` "
            "shows whether GENERATOR_VERSION was bumped and which goldens changed beyond their header."
        )
    if ux_guide:
        notes.append("The UX guide changed: plan tasks that edit it usually give `grep` strings as acceptance.")
    if infra:
        notes.append("The justfile or a hook config changed: the gate above is the minimum, and a recipe it "
                     "calls may itself have moved, so read the diff before trusting a pass.")
    render, ladder, twins = harness_runs(changed, catalogue_sources(root))
    if render:
        notes.append(f"{render[0]} touches the engine, the harness or a shader: `just smart-ci` builds "
                     "the client beside its other steps and runs `just test-render`'s harness last, in the "
                     "same hold of the heavy-test lock as its suites.")
    elif ladder:
        notes.append(f"{ladder[0]} chooses what a quality setting makes: `just smart-ci` builds the client "
                     "beside its other steps and runs `just test-render --part=ladder`, the harness's ladder "
                     "part alone, last, in the same hold of the heavy-test lock as its suites.")
    if twins and not render:
        notes.append(f"{twins[0]} draws airless bodies by their lit modules' airless twins: `just smart-ci` "
                     "builds the client beside its other steps and runs `just test-render --part=twins`, the "
                     "harness's twins part alone, last, in the same hold of the heavy-test lock as its suites.")
    if determinism:
        notes.append("A determinism crate changed: its slow tests run at integration (`just ci-slow`). "
                     "`just smart-ci` runs the tests of the crates that depend on it that reach the change; "
                     "`--dependents` adds their Clippy, for a change to what they use.")
    if notes:
        print("## Notes\n")
        for n in notes:
            print(f"- {n}")


if __name__ == "__main__":
    main()
