#!/usr/bin/env python3
"""Report which golden files changed, separating version-header churn from moved output.

Usage:
    golden_diff.py [--base REF] [--head REF] [--lines N]

Compares crates/*/tests/golden/**/*.golden at HEAD (default: the working tree, untracked
included) with BASE (default HEAD). To check one commit C, use `--base C^ --head C`. Every golden
starts with `# generator_version = N`, so a GENERATOR_VERSION bump touches every file; this report
hides that and shows only goldens whose content moved, with the first N changed labels of each
(default 5). A golden deleted in one place and added with the same content in another (a crate
split moving it) is listed as renamed, not as deleted and new. It also compares GENERATOR_VERSION,
read from crates/hyperion-base/src/version.rs or, at a ref before the crate split, from
crates/hyperion-sim/src/version.rs, checks the header of every golden at HEAD against it, and
states whether the pair is consistent:

- content moved, version not bumped    -> bump required (or the change is a bug)
- version bumped, goldens not blessed  -> run `just bless`
- version rose by more than one        -> fine only if the range spans that many tasks

The game's goldens, under crates/hyperion-game/tests/golden/, pin play and carry a second header
line, `# play_version = P` (plan G03, Design note 15). The report strips it as it strips the first,
reads PLAY_VERSION from crates/hyperion-game/src/version.rs, and requires both current versions on
every play golden at HEAD. A moved play golden needs a PLAY_VERSION bump, or a GENERATOR_VERSION
one, which the report leaves to a check; PLAY_VERSION rising by more than one, or with no play
golden moved, is a check too. The generator's checks look at the other goldens alone. Base's
crates/hyperion-base/tests/golden/rng/session_streams.golden, which pins the session keying under
the generator header alone, is play's too: the report holds it to the play rule (ruling L3.5).

Exit status: 0 when nothing is inconsistent (checks to make by hand may remain), 1 when the verdict
lists a problem, 2 on bad arguments.
"""

from __future__ import annotations

import argparse
import re
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True

HEADER_RE = re.compile(r"^#\s*generator_version\s*=\s*(\d+)\s*$")
VERSION_RE = re.compile(r"GeneratorVersion::new\((\d+)\)")
# The game's goldens pin play: their second header line is `# play_version = P`, and PLAY_VERSION
# lives in the game's `version.rs` (plan G03, Design note 15).
PLAY_HEADER_RE = re.compile(r"^#\s*play_version\s*=\s*(\d+)\s*$")
PLAY_VERSION_RE = re.compile(r"PlayVersion::new\((\d+)\)")
PLAY_VERSION_FILE = "crates/hyperion-game/src/version.rs"
PLAY_PREFIX = "crates/hyperion-game/tests/golden/"
# Play's goldens outside the game, which carry the generator header alone: base's pin of the session
# keying, which moves only with play (ruling L3.5).
PLAY_PINS = ("crates/hyperion-base/tests/golden/rng/session_streams.golden",)
# Where GENERATOR_VERSION lives, newest first: base's since the crate split (plan R04, T4.a), the
# sim's before it. Each ref is read at the first path it has.
VERSION_FILES = ("crates/hyperion-base/src/version.rs", "crates/hyperion-sim/src/version.rs")
# Plain pathspecs match `*` literally at directory boundaries; `:(glob)` makes it one level.
GOLDEN_SPEC = ":(glob)crates/*/tests/golden/**"
GOLDEN_PATH_RE = re.compile(r"^crates/[^/]+/tests/golden/.+\.golden$")
# The surface crate's goldens directly in its golden directory pin the provisional test planet,
# which belongs to no universe, and carry TEST_PLANET_VERSION in their header instead (rendering
# plan R05, Design note 13). R09's goldens, which carry GENERATOR_VERSION, live in subdirectories
# of it (`wire/` for the payload codec, R09.T3; `height/` for the heights, R09.T9), which the rule
# does not match, as `cube_golden.rs`'s flat check of the directory does not read them.
TEST_PLANET_PREFIX = "crates/hyperion-surface/tests/golden/"
TEST_PLANET_FILE = "crates/hyperion-surface/src/lib.rs"
TEST_PLANET_RE = re.compile(r"pub const TEST_PLANET_VERSION: u32 = (\d+);")


def is_play(path: str) -> bool:
    """A golden of the game's, which carries the play line."""
    return path.startswith(PLAY_PREFIX)


def governed_by_play(path: str) -> bool:
    """A golden that the play rule governs: the game's, and play's pins outside it."""
    return is_play(path) or path in PLAY_PINS


def is_test_planet(path: str) -> bool:
    return path.startswith(TEST_PLANET_PREFIX) and "/" not in path[len(TEST_PLANET_PREFIX):]


def test_planet_version_in(text: str | None) -> int | None:
    if text is None:
        return None
    m = TEST_PLANET_RE.search(text)
    return int(m.group(1)) if m else None


def run(root: Path, *args: str) -> tuple[int, str]:
    proc = subprocess.run(["git", "-C", str(root), *args], capture_output=True, text=True)
    return proc.returncode, proc.stdout


def repo_root() -> Path:
    proc = subprocess.run(["git", "rev-parse", "--show-toplevel"], capture_output=True, text=True)
    if proc.returncode == 0:
        return Path(proc.stdout.strip())
    return Path(__file__).resolve().parents[4]


def usage_error(message: str) -> None:
    print(f"golden_diff.py: {message}", file=sys.stderr)
    sys.exit(2)


def check_ref(root: Path, ref: str, flag: str) -> None:
    if ".." in ref:
        usage_error(f"{flag} takes one commit, not a range. For the commits A..B, use --base A --head B; "
                    "for one commit C, --base C^ --head C.")
    code, _ = run(root, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
    if code != 0:
        usage_error(f"{flag} {ref!r} is not a commit in {root}.")


def at_ref(root: Path, ref: str, path: str) -> str | None:
    code, out = run(root, "show", f"{ref}:{path}")
    return out if code == 0 else None


def version_in(text: str | None, pattern: re.Pattern[str] = VERSION_RE) -> int | None:
    if text is None:
        return None
    m = pattern.search(text)
    return int(m.group(1)) if m else None


def split_headers(text: str) -> tuple[int | None, int | None, list[str]]:
    """The generator version, the play version and the body: the first `generator_version` line
    and the first `play_version` line are taken out, wherever they stand."""
    version = None
    play = None
    body = []
    for line in text.splitlines():
        m = HEADER_RE.match(line)
        p = PLAY_HEADER_RE.match(line)
        if m and version is None:
            version = int(m.group(1))
        elif p and play is None:
            play = int(p.group(1))
        else:
            body.append(line)
    return version, play, body


def split_header(text: str) -> tuple[int | None, list[str]]:
    version, _, body = split_headers(text)
    return version, body


def by_label(body: list[str]) -> dict[str, str]:
    """Map each line of a golden body to a stable key, so that a line which only shifted position
    still matches. A `label = value` line keys on its label within its section (the last unlabelled
    line above it), because sections repeat labels such as `word[0]`. An unlabelled line keys on its
    full text. Repeats within a section get an occurrence number."""
    out: dict[str, str] = {}
    section = ""
    for line in body:
        text = line.strip()
        if not text:
            continue
        if "=" in text:
            name = text.split("=", 1)[0].strip()
            base = f"{name} [in {section}]" if section else name
        else:
            section = text
            base = text[:80]
        key, n = base, 1
        while key in out:
            n += 1
            key = f"{base} (#{n})"
        out[key] = line
    return out


def shorten(key: str) -> str:
    """A key for display: the section part cut to 40 characters."""
    name, sep, section = key.partition(" [in ")
    return f"{name} [in {section[:40]}…]" if sep and len(section) > 41 else key


def describe(entry: tuple[str, list[str], list[str], list[str]], limit: int) -> str:
    path, changed, gained, lost = entry
    parts = []
    for name, items in (("changed", changed), ("new", gained), ("gone", lost)):
        if items:
            shown = ", ".join(shorten(k) for k in items[:limit]) + (" …" if len(items) > limit else "")
            parts.append(f"{len(items)} {name} ({shown})")
    return f"  {path}: " + "; ".join(parts)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--base", default="HEAD", help="commit to compare against (default HEAD)")
    parser.add_argument("--head", help="commit to compare (default: the working tree)")
    parser.add_argument("--lines", type=int, default=5, help="changed labels to show per golden")
    args = parser.parse_args()
    root = repo_root()
    check_ref(root, args.base, "--base")
    if args.head:
        check_ref(root, args.head, "--head")
    head_name = args.head or "the working tree"

    def read_head(path: str) -> str | None:
        if args.head:
            return at_ref(root, args.head, path)
        file = root / path
        return file.read_text(encoding="utf-8") if file.exists() else None

    def first_version(read) -> int | None:
        return next((v for path in VERSION_FILES if (v := version_in(read(path))) is not None), None)

    old_version = first_version(lambda path: at_ref(root, args.base, path))
    new_version = first_version(read_head)
    print(f"GENERATOR_VERSION: {old_version} at {args.base} -> {new_version} in {head_name}")
    old_planet = test_planet_version_in(at_ref(root, args.base, TEST_PLANET_FILE))
    new_planet = test_planet_version_in(read_head(TEST_PLANET_FILE))
    if old_planet is not None or new_planet is not None:
        print(f"TEST_PLANET_VERSION: {old_planet} at {args.base} -> {new_planet} in {head_name}")
    old_play = version_in(at_ref(root, args.base, PLAY_VERSION_FILE), PLAY_VERSION_RE)
    new_play = version_in(read_head(PLAY_VERSION_FILE), PLAY_VERSION_RE)
    if old_play is not None or new_play is not None:
        print(f"PLAY_VERSION: {old_play} at {args.base} -> {new_play} in {head_name}")

    entries: list[tuple[str, str]] = []
    if args.head:
        _, tracked = run(root, "diff", "--name-status", "--no-renames", args.base, args.head, "--", GOLDEN_SPEC)
        _, listed = run(root, "ls-tree", "-r", "--name-only", args.head, "--", "crates")
        every_golden = [p for p in listed.splitlines() if GOLDEN_PATH_RE.match(p)]
    else:
        _, tracked = run(root, "diff", "--name-status", "--no-renames", args.base, "--", GOLDEN_SPEC)
        _, untracked = run(root, "ls-files", "--others", "--exclude-standard", "--", GOLDEN_SPEC)
        entries += [("A", p) for p in untracked.splitlines() if p]
        every_golden = [p.relative_to(root).as_posix() for p in root.glob("crates/*/tests/golden/**/*.golden")]
    for line in tracked.splitlines():
        status, _, path = line.partition("\t")
        entries.append((status[:1], path))

    header_only, moved, extended, added, deleted = [], [], [], [], []
    for status, path in sorted(set(entries), key=lambda e: e[1]):
        if not path.endswith(".golden"):
            continue
        new_text = read_head(path)
        if status == "D" or new_text is None:
            deleted.append(path)
            continue
        old_text = at_ref(root, args.base, path)
        if old_text is None:
            added.append(path)
            continue
        _, old_body = split_header(old_text)
        _, new_body = split_header(new_text)
        if old_body == new_body:
            header_only.append(path)
            continue
        old_map, new_map = by_label(old_body), by_label(new_body)
        changed = [k for k in new_map if k in old_map and new_map[k] != old_map[k]]
        gained = [k for k in new_map if k not in old_map]
        lost = [k for k in old_map if k not in new_map]
        (moved if changed or lost else extended).append((path, changed, gained, lost))

    # A deleted golden whose content (below the header) reappears in exactly one added golden was
    # renamed, as the crate split moves base's goldens; any header change shows in `stale_header`.
    renamed: list[tuple[str, str]] = []
    added_bodies: dict[tuple[str, ...], list[str]] = {}
    for path in added:
        text = read_head(path)
        if text is not None:
            added_bodies.setdefault(tuple(split_header(text)[1]), []).append(path)
    for path in list(deleted):
        text = at_ref(root, args.base, path)
        targets = added_bodies.get(tuple(split_header(text)[1])) if text is not None else None
        if targets and len(targets) == 1 and targets[0] in added:
            renamed.append((path, targets[0]))
            deleted.remove(path)
            added.remove(targets[0])

    stale_header = []
    stale_play = []
    for path in sorted(every_golden):
        text = read_head(path)
        header, play, _ = split_headers(text) if text is not None else (None, None, [])
        expected = new_planet if is_test_planet(path) else new_version
        if expected is not None and header != expected:
            stale_header.append((path, header))
        if is_play(path) and new_play is not None and play != new_play:
            stale_play.append((path, play))
    planet_moved = [e for e in moved if is_test_planet(e[0])]
    play_moved = [e for e in moved if governed_by_play(e[0])]
    moved_universe = [e for e in moved if not is_test_planet(e[0]) and not governed_by_play(e[0])]
    # The generator's checks look at the generator's goldens alone, and the play checks at the
    # game's, so that a bump of one version never answers for goldens that only the other moves.
    generator_touched = [e for e in moved + extended if not governed_by_play(e[0])] + [
        path for path in added + deleted if not governed_by_play(path)]
    generator_new = [e for e in extended if not governed_by_play(e[0])] + [
        path for path in added if not governed_by_play(path)]
    play_new = [e for e in extended if governed_by_play(e[0])] + [path for path in added if governed_by_play(path)]

    if not (header_only or moved or extended or added or deleted or renamed):
        print("No golden files changed.")
    if moved:
        print(f"\nPinned values changed ({len(moved)}): existing output moved; each must be explained by the change")
        for entry in moved:
            print(describe(entry, args.lines))
    if extended:
        print(f"\nExtended only ({len(extended)}): new values pinned, every existing value unchanged")
        for entry in extended:
            print(describe(entry, args.lines))
    if added:
        print(f"\nNew goldens ({len(added)}):")
        for path in added:
            print(f"  {path}")
    if deleted:
        print(f"\nDeleted goldens ({len(deleted)}):")
        for path in deleted:
            print(f"  {path}")
    if renamed:
        print(f"\nRenamed goldens ({len(renamed)}): moved to another path, output identical")
        for old, new in renamed:
            print(f"  {old} -> {new}")
    if header_only:
        print(f"\nHeader only ({len(header_only)}): version line changed, output identical")

    problems: list[str] = []
    checks: list[str] = []
    readable = old_version is not None and new_version is not None
    rise = new_version - old_version if old_version is not None and new_version is not None else 0
    if not readable:
        problems.append(f"Could not read GENERATOR_VERSION from {' or '.join(VERSION_FILES)} at both ends; "
                        "compare by hand.")
    if rise < 0:
        problems.append(f"GENERATOR_VERSION went down by {-rise}. A version number is never reused.")
    if moved_universe and readable and rise == 0:
        problems.append("Pinned values changed but GENERATOR_VERSION was not bumped: bump it and run `just bless`,\n"
                        "    or, if the change was not meant to move output, find what moved it.")
    if stale_header:
        shown = "\n".join(f"      {path}: header {v}" for path, v in stale_header)
        problems.append(f"Goldens whose header is not GENERATOR_VERSION {new_version}, or TEST_PLANET_VERSION "
                        f"{new_planet} directly under {TEST_PLANET_PREFIX} (run `just bless`):\n{shown}")
    if planet_moved and old_planet is not None and new_planet is not None and new_planet <= old_planet:
        problems.append("Test-planet goldens moved but TEST_PLANET_VERSION was not bumped: bump it in "
                        f"{TEST_PLANET_FILE} and run `just bless`,\n"
                        "    or, if the change was not meant to move them, find what moved them.")
    play_readable = old_play is not None and new_play is not None
    play_rise = new_play - old_play if play_readable else 0
    if new_play is None and any(governed_by_play(path) for path in every_golden):
        problems.append(f"Could not read PLAY_VERSION from {PLAY_VERSION_FILE} in {head_name}, "
                        "but play goldens exist; compare by hand.")
    if play_rise < 0:
        problems.append(f"PLAY_VERSION went down by {-play_rise}. A version number is never reused.")
    if play_moved and play_readable and play_rise == 0 and rise == 0:
        problems.append("Play goldens moved but neither PLAY_VERSION nor GENERATOR_VERSION was bumped: bump\n"
                        f"    PLAY_VERSION in {PLAY_VERSION_FILE} and re-bless the game's goldens by test name\n"
                        "    (`HYPERION_BLESS=1 cargo test -p hyperion-game <name>`), or, if the change was not meant\n"
                        "    to move play, find what moved it.")
    if stale_play:
        shown = "\n".join(f"      {path}: play_version {v}" for path, v in stale_play)
        problems.append(f"Play goldens whose play line is not PLAY_VERSION {new_play} (re-bless them by test name):\n"
                        f"{shown}")
    if play_rise > 1:
        checks.append(f"PLAY_VERSION rose by {play_rise}. That is right only if the range spans {play_rise} tasks that\n"
                      "    each changed play; one task bumps once.")
    if play_rise > 0 and not play_moved:
        checks.append("PLAY_VERSION bumped but no play golden's value moved. Check that the bump was needed: a\n"
                      "    change to play may move what no golden pins, such as a snapshot's contents.")
    if play_moved and rise > 0 and play_rise == 0:
        checks.append("Play goldens moved under a GENERATOR_VERSION bump alone. That is right only if the generator\n"
                      "    change explains each moved play value; a change to play itself bumps PLAY_VERSION.")
    if play_new and play_readable and play_rise == 0 and rise == 0:
        checks.append("New play labels were pinned with neither version bumped. For each, check whether play already\n"
                      "    produced its value at the base; if its computation changed since, it is moved play and\n"
                      "    needs the PLAY_VERSION bump.")
    if rise > 1:
        checks.append(f"GENERATOR_VERSION rose by {rise}. That is right only if the range spans {rise} tasks that\n"
                      "    each moved output; one task bumps once.")
    if generator_new and readable and rise == 0:
        checks.append("Only new labels were pinned, and no previously pinned value changed. That does not prove\n"
                      "    output held: a new label may pin a value the base already generated without pinning it.\n"
                      "    For each new label, check whether its value existed at the base; if its computation changed\n"
                      "    since, it is moved output and needs the bump. Only a value that did not exist at all is new.")
    if deleted:
        checks.append("Goldens were deleted. A golden goes only with the test that wrote it; confirm that test went too.")
    if rise > 0 and not generator_touched:
        checks.append("GENERATOR_VERSION bumped but no generator golden's value moved. Check that the bump was\n"
                      "    needed: a change that moves no pinned value may still move unpinned ones.")

    print("\nVerdict:")
    for item in problems:
        print(f"  - Problem: {item}")
    for item in checks:
        print(f"  - Check: {item}")
    if problems:
        print("  Inconsistent: resolve every problem above.")
    elif moved:
        print("  Consistent" + (", after the checks above" if checks else "")
              + ". Now account for every changed value above against the task.")
    elif checks:
        print("  No inconsistency found; make the checks above.")
    elif extended or added or header_only or renamed:
        print("  Consistent.")
    else:
        print("  Nothing to reconcile.")
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
