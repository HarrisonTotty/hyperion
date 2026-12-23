# HYPERION task runner — `just` lists recipes, `just ci` is the gate before a commit and
# `just ci-slow` adds the slow statistical tests. `just smart-ci` runs the part of `just ci` that a
# change needs, chosen from its diff.
#
# The recipes and their scripts run on Linux and on stock macOS, and on Windows from WSL or Git
# Bash. macOS's bash is 3.2 and its tools are BSD's, so they use neither bash 4 (`exec {fd}<`,
# `declare -A`, `mapfile`, `${x,,}`) nor GNU-only options (`cp --reflink`, `realpath -e`, `sed -i`
# with no suffix, `date +%N`, `stat -c`), and an array that may be empty is expanded as
# `${a[@]+"${a[@]}"}`, since bash before 4.4 calls `"${a[@]}"` of an empty array unbound under
# `set -u`. The util-linux and coreutils tools that macOS lacks are in `tools/portable`.

set shell := ["bash", "-euo", "pipefail", "-c"]

# Last on PATH, so that a system's own tools come first and Linux runs util-linux's and
# coreutils': stand-ins for `flock`, `setsid` and `timeout`, which stock macOS lacks, in Perl,
# which it ships. Trimmed before it is appended, so that a recipe that runs `just` adds it once.
portable := justfile_directory() / "tools" / "portable"
path_separator := if os_family() == "windows" { ";" } else { ":" }
export PATH := trim_end_match(env("PATH"), path_separator + portable) + path_separator + portable

_default:
    @just --list

# Electron 45 has no install script: it downloads its binary the first time `require('electron')`
# runs, while electron-vite (`just client`) only looks for the binary's path and stops at
# "Electron uninstall" in a checkout where nothing has asked yet. Asking here fetches it, and on
# later runs reads the path it finds.
# Install frontend dependencies, then Electron's binary.
install:
    pnpm install
    pnpm --silent --filter hyperion exec node -p "require('electron')"

# A new worktree starts with no `target/`, and its first `just ci` builds every dependency for
# every profile and target. This gives it another worktree's build directory as a copy-on-write
# clone: instant, and taking no space until either copy changes. On Linux it clones with
# `cp --reflink=always`, which btrfs and XFS support; on macOS with clonefile(2), which APFS
# supports, called through Python's ctypes (the Command Line Tools ship Python 3), since macOS's
# `cp -c` makes a full copy where it cannot clone. Dependencies from the registry are then fresh;
# the workspace's own crates are rebuilt, since this worktree's checkout of their sources is newer
# than the source's build of them (cargo's hashes do not depend on the worktree's path, so their
# build steps' directories are the source's; cargo 1.99 and 1.100 alike). It refuses when `target/`
# exists, and when the filesystem cannot clone it says so and copies nothing, since a plain copy
# would be tens of gigabytes. It holds every one of the source's cargo locks while copying, so that
# no build of the source is caught half-written; a build there waits for the copy, and the copy for
# a build. On Linux, when the source's `target/` is the root of a btrfs subvolume
# (`just target-subvolume`), it takes a snapshot of it instead, still under those locks: seconds
# rather than minutes, so the source's builds barely wait (a 33 GB, 115k-file tree that took 31.6 s
# to clone took 1.5 s to snapshot; perf-build.md Q3), and the snapshot shares the source's metadata
# where a clone writes an extent reference per extent. The snapshot is a subvolume itself, so seeds
# from a seeded worktree snapshot too, and it is deleted with `rm -rf` like any directory. Both
# tests are unprivileged reads (`stat`: the filesystem's type, and inode 256, a subvolume's root);
# where either fails, or the snapshot does (another filesystem), it clones as before.
# Seed this worktree's `target/` from another worktree's, e.g. `just seed-target ../agent-x`.
seed-target source:
    #!/usr/bin/env bash
    set -euo pipefail
    here="{{ justfile_directory() }}"
    src="$(CDPATH='' cd -- "{{ source }}" && pwd -P)/target"
    if [[ -e "$here/target" ]]; then
        echo "error: $here/target exists; seed-target only seeds a worktree that has none" >&2
        exit 1
    fi
    if [[ ! -d "$src" ]]; then
        echo "error: $src is not a directory: name a worktree that has built" >&2
        exit 1
    fi
    if [[ "$src" -ef "$here/target" ]]; then
        echo "error: the source is this worktree" >&2
        exit 1
    fi
    if [[ "$(uname -s)" == Darwin ]]; then
        # clonefile(2) clones a directory's whole tree, timestamps included, or fails.
        clone=(python3 -c '
    import ctypes, os, sys
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.clonefile(os.fsencode(sys.argv[1]), os.fsencode(sys.argv[2]), 0) != 0:
        sys.exit("clonefile {} {}: {}".format(sys.argv[1], sys.argv[2], os.strerror(ctypes.get_errno())))
    ')
        how="clonefile(2)"
    else
        clone=(cp -r --reflink=always --preserve=timestamps)
        how="cp --reflink=always"
    fi
    probe="$here/.seed-target-probe"
    trap 'rm -rf "$probe" "$here/target.seeding"' EXIT
    if ! "${clone[@]}" "$here/justfile" "$probe" 2>/dev/null; then
        echo "error: this filesystem cannot clone files ($how failed), so nothing was copied;" >&2
        echo "a plain copy would take as much space again: build from scratch with \`just ci\` instead" >&2
        exit 1
    fi
    # Cargo's locks, in each profile's directory at any depth (`target/debug`, and
    # `target/cross/<triple>/debug` four levels down): `.cargo-build-lock` and, where the build
    # made final artefacts, `.cargo-artifact-lock`, which a build holds exclusively, and
    # `.cargo-lock`, which it holds shared, so that holding it exclusively keeps a build out too
    # (cargo 1.99 and 1.100 alike, 2026-11-17). The build steps' directories and rustdoc's output
    # hold none, and are not searched.
    locks=()
    while IFS= read -r -d '' lock; do
        locks+=("$lock")
    done < <(find "$src" \( -name build -o -name deps -o -name .fingerprint -o -name incremental \
        -o -name doc \) -prune -o \( -name .cargo-build-lock -o -name .cargo-lock \
        -o -name .cargo-artifact-lock \) -print0)
    # All of them or none: where a build holds one, those taken are let go and the copy waits for
    # that one alone, then starts again, so that it never holds a lock while it waits for another,
    # and cannot deadlock against a build that holds some and waits for the rest, whatever order
    # cargo takes them in. Each on a descriptor of its own, numbered from 20, since bash 3.2 cannot
    # allocate one (`exec {fd}<`).
    while true; do
        fd=20
        busy=""
        for lock in ${locks[@]+"${locks[@]}"}; do
            eval "exec $fd<\"\$lock\""
            if ! flock -n "$fd"; then
                busy="$lock"
                break
            fi
            fd=$((fd + 1))
        done
        if [[ -z "$busy" ]]; then break; fi
        while [[ "$fd" -ge 20 ]]; do
            eval "exec $fd<&-"
            fd=$((fd - 1))
        done
        echo "waiting for a build in the source to finish ($busy)..." >&2
        (eval "exec 9<\"\$busy\"" && flock 9)
    done
    start=$SECONDS
    # `stat -f -c` and `stat -c` are GNU's, so on Linux alone.
    if [[ "$(uname -s)" == Linux && "$(stat -f -c %T "$src")" == btrfs && "$(stat -c %i "$src")" == 256 ]] \
        && command -v btrfs >/dev/null; then
        if btrfs subvolume snapshot "$src" "$here/target.seeding" >/dev/null; then
            how="btrfs subvolume snapshot"
        else
            echo "the snapshot failed, so cloning instead..." >&2
            rm -rf "$here/target.seeding"
        fi
    fi
    if [[ "$how" != "btrfs subvolume snapshot" ]]; then
        "${clone[@]}" "$src" "$here/target.seeding"
    fi
    mv "$here/target.seeding" "$here/target"
    echo "seeded $here/target from $src in $((SECONDS - start)) s ($how)" >&2

# A worktree's `target/` becomes the root of a btrfs subvolume of its own, so that `just
# seed-target` from this worktree takes a snapshot instead of cloning the tree file by file (Linux,
# on btrfs; nothing to do elsewhere). It clones the tree into a new subvolume, as a seed does, then
# swaps the two and deletes the old tree, holding every cargo lock of `target/` throughout. A
# build that starts meanwhile waits on the old tree's lock, and builds into the new tree, unlocked,
# once it ends: run it when this worktree is idle. Once per worktree; a seed taken from a converted
# one is a subvolume already.
# Make this worktree's `target/` a btrfs subvolume, the source of instant seeds (Linux, btrfs).
target-subvolume:
    #!/usr/bin/env bash
    set -euo pipefail
    here="{{ justfile_directory() }}"
    target="$here/target"
    new="$here/target.subvolume"
    old="$here/target.unconverted"
    if [[ "$(uname -s)" != Linux ]]; then
        echo "error: btrfs subvolumes are Linux's; on $(uname -s), seed-target clones" >&2
        exit 1
    fi
    if [[ -e "$new" || -e "$old" ]]; then
        echo "error: $new or $old exists, from a conversion that did not finish: if target/ is missing," \
            "rename $old to target/; then remove what is left" >&2
        exit 1
    fi
    if [[ ! -d "$target" ]]; then
        echo "error: $target is not a directory: there is nothing to convert" >&2
        exit 1
    fi
    if [[ "$(stat -f -c %T "$target")" != btrfs ]]; then
        echo "error: $target is not on btrfs ($(stat -f -c %T "$target")), so seed-target clones from it" >&2
        exit 1
    fi
    if [[ "$(stat -c %i "$target")" == 256 ]]; then
        echo "$target is a subvolume already" >&2
        exit 0
    fi
    # As in seed-target: every cargo lock of `target/`, all of them or none.
    locks=()
    while IFS= read -r -d '' lock; do
        locks+=("$lock")
    done < <(find "$target" \( -name build -o -name deps -o -name .fingerprint -o -name incremental \
        -o -name doc \) -prune -o \( -name .cargo-build-lock -o -name .cargo-lock \
        -o -name .cargo-artifact-lock \) -print0)
    while true; do
        fd=20
        busy=""
        for lock in ${locks[@]+"${locks[@]}"}; do
            eval "exec $fd<\"\$lock\""
            if ! flock -n "$fd"; then
                busy="$lock"
                break
            fi
            fd=$((fd + 1))
        done
        if [[ -z "$busy" ]]; then break; fi
        while [[ "$fd" -ge 20 ]]; do
            eval "exec $fd<&-"
            fd=$((fd - 1))
        done
        echo "waiting for a build in this worktree to finish ($busy)..." >&2
        (eval "exec 9<\"\$busy\"" && flock 9)
    done
    # Until the swap, a failure leaves `target/` as it was; after it, only the old tree is left.
    trap '[[ -e "$target" ]] || mv "$old" "$target"; rm -rf "$new"' EXIT
    start=$SECONDS
    btrfs subvolume create "$new" >/dev/null
    cp -r --reflink=always --preserve=timestamps "$target/." "$new/"
    mv "$target" "$old"
    mv "$new" "$target"
    trap - EXIT
    rm -rf "$old"
    echo "converted $target to a btrfs subvolume in $((SECONDS - start)) s" >&2

# Install the git pre-commit and pre-push hooks into this clone. Their expensive checks (Clippy,
# oxlint, tsc, the bindings' check, and `just test` on push) skip, printing why, when `just
# smart-ci` passed on the exact tree being committed or pushed and its plan covered the check: its
# gate stamp (`tools/smart-ci/stamp.py`; Clippy and the bindings' check only by the workspace's
# own, which `just smart-ci --hook-checks` runs). Otherwise they run as before; the other hooks
# always run.
hooks:
    uvx pre-commit install --install-hooks

# Run every pre-commit hook against all files, every check whatever the gate stamps.
pre-commit:
    SMART_CI_NO_STAMPS=1 uvx pre-commit run --all-files

# Run the game server.
server *args:
    cargo run -p hyperion-server -- {{ args }}

# The `--` tells electron-vite that the rest of the line is the client's own command line, which
# electron-vite hands to Electron without the separator, so Chromium sees a switch there as its own:
# `--hyperion-gpu-timing` (lift timestamp quantization, for performance runs only) is given like any
# other client option, `just client --hyperion-gpu-timing`. `--setting low` draws VIEW at the low
# quality setting (R07.T17; `high` without it), `just client --setting low`. A Wayland session gets
# `--ozone-platform=x11` here, because the client's own relaunch through XWayland would end
# `electron-vite dev` and leave the new window on a dead dev server (R01 Design note 3).
# Run the bridge client (Electron) with hot reload, e.g. `just client --port 9000`.
client *args: gen-surface
    #!/usr/bin/env bash
    set -euo pipefail
    x11=()
    if [[ "${XDG_SESSION_TYPE:-}" == wayland ]]; then
        x11=(--ozone-platform=x11)
    fi
    pnpm --filter hyperion exec electron-vite dev -- ${x11[@]+"${x11[@]}"} {{ args }}

# A client of a running server, like the bridge: it sends R03's `scene_ship`, since no console
# does until sessions exist, and the server starts the ship at the galactic centre, in no system,
# where `VIEW` shows only its kept scene under `TRAINING`. The setting is not saved, so run it again
# after each server start. `just place-ship --help` lists the options (universe, system, target,
# distance, time, rate; `--port` or `HYPERION_SERVER_PORT` as for the client).
# Place the ship stand-in in a generated system on the running server, e.g. `just place-ship --rate 10`.
[positional-arguments]
place-ship *args:
    cd apps/hyperion && node scripts/placeShip.mjs "$@"

# The descent's demand record (R05.T13.a, Design note 19): the scripted descent at a fixed step
# through `selectPatches` with ranges from real bakes, in cells of {hard, min(hard, 4σ_n)} ×
# {ridges off, on} × {high, low}, written to `docs/measurements/descent-spike/`. Options:
# `--rules hard,calibrated`, `--ridges off,on`, `--settings high,low`, `--rate 64` (Hz),
# `--cap-hours 2` (wall time, shared by the cells; a cell cut short says so), `--out <dir>`;
# `--write-fixture` writes the unit test's ranges instead. CPU only; not part of `ci`.
# Record the descent's patch demand, e.g. `just descent-demand --rules calibrated`.
[positional-arguments]
descent-demand *args: gen-surface
    cd apps/hyperion && node --no-warnings scripts/descentDemand.mjs "$@"

# The descent spike (R05.T13.c): builds everything, starts a local server with `--num-workers 2`
# and runs the client's `--descent-spike` with the spike's options (`--setting high|low`,
# `--seed <u64>`, `--smoke`, `--out <dir>`, `--workers <n>`, `--vertex-path`, `--normals`,
# `--ridged on|off`, `--dawn-safety on|off`, `--capture <dir>`, `--trace-profile on|off`) and the
# recipe's own: `--companion-load <threads>` (Design note 20), `--cold-cache` (an empty GPU shader
# cache) and `--hidden` (the window never shown). The trace is a Perfetto protobuf stream over CDP
# on the spike window's own debugger, taken in windows of script time (R05.T14.e, T14.i), with V8's
# CPU profiler and `gpu` only under `--trace-profile on`, a diagnostic run that is never judged.
# `--smoke` runs 10 s hidden, its trace in three windows, each decoded and checked frame by frame
# against the renderer's own series, writes no results and exits with a status. A run's profile,
# where its trace windows wait, and Electron's `TMPDIR`, where Chromium spools each window's
# stream, are under `target/descent-spike/`, on disk. A run writes its results under
# `docs/measurements/descent-spike/`. Not part of `ci`.
# Run the descent spike, e.g. `just descent-spike --setting low` or `just descent-spike --smoke`.
[positional-arguments]
descent-spike *args:
    just build
    bash apps/hyperion/scripts/descentSpike.sh "$@"

# The several-views check (R07.T20): builds the client and runs it with `--views-check`, which
# opens VIEW on the kept PHASE TEST scene, drives it through its phases (a photorealistic primary
# alone and with two wireframe instruments, a resize of the primary alone, a wireframe primary with
# two wireframe instruments, with a photorealistic and a wireframe instrument, and alone) and
# writes a results file and its summary into `docs/measurements/several-views/`. Options:
# `--setting high|low` (VIEW's setting; the window 1920 × 1080 or 1280 × 720), `--hidden` (never
# shown, offscreen), `--smoke` (short windows, hidden, written under `target/views-check/`) and
# `--out <dir>`. A shown run asks once whether every view is the right way up. No server is needed.
# By hand, on a quiet machine; not part of `ci`.
# Run the several-views check, e.g. `just views-check` or `just views-check --setting low`.
[positional-arguments]
views-check *args: gen-surface
    pnpm --filter hyperion build
    bash apps/hyperion/scripts/viewsCheck.sh "$@"

# R07.T21's child window on a second monitor: builds the client and runs the smoke harness's
# child-window scene on the client's own graphics switches, the opener on the primary display and a
# same-origin child window, a view of the opener's engine, on the second. It records the child's
# pacing beside its display's period, both views' frame times and the release of the child's view
# at the opener's `close()` of it, as `<date>-<machine>-child-window.md` in
# `docs/measurements/several-views/`.
# Options: `--seconds <n>` (the child's time, 60 by default), `--hidden` (an offscreen child on one
# display, the harness's own proof, written under `target/views-check/`) and `--out <dir>`. With
# one display it refuses (exit 2) before opening any window. Shown: by hand; not part of `ci`.
# Run the child-window check on two displays, e.g. `just child-window-check --seconds 60`.
[positional-arguments]
child-window-check *args: gen-surface
    pnpm --filter hyperion build
    bash apps/hyperion/scripts/childWindowCheck.sh "$@"

# R12's perf mode (R12.T4.b; Design notes 7, 13 and 14): builds the client and the release server,
# then runs one scene of `@hyperion/perf`'s catalogue `<reps>` times on this machine after its
# warm-up, the preconditions checked first, the local server restarted with a fresh data directory
# before each repetition, and appends the run's record to `target/perf-run/runs.v1.jsonl`, which
# `just perf-record` adds to the store. The commit, the tree's state and hyperion-base's
# `GENERATOR_VERSION` go to the client in the environment (`apps/hyperion/scripts/perfRun.sh`).
# Options: `--setting high|low`, `--perf-control`, `--force`, `--perf-out <file>`, `--hidden`,
# `--software` (SwiftShader in a pod: its figures are never a GPU's). By hand, on a quiet machine;
# not part of `ci`.
# Run a perf scene, e.g. `just perf-run cockpit-descent 5 --setting low`.
[positional-arguments]
perf-run scene reps *args: gen-surface
    pnpm --filter hyperion build
    cargo build --release --quiet -p hyperion-server
    bash apps/hyperion/scripts/perfRun.sh "$@"

# R12's consolidated record (R12.T1.b): validates a perf run's record (one record as JSON, or JSON
# lines as `--perf-out` appends them), or folds one of R05's descent-spike results files, appends
# it to `docs/measurements/rendering/runs.v1.jsonl` under the first free ID and regenerates
# `budget.md`'s generated sections. `<file>` is relative to the repository's root. Options:
# `--store <path>`, `--budget <path>`. Run under Node's type stripping; not part of `ci`, whose
# sync test checks that `budget.md` agrees with the store.
# Add a record to the store, e.g. `just perf-record docs/measurements/descent-spike/<file>.json`.
[positional-arguments]
perf-record file *args:
    node packages/perf/src/cli/record.ts "$@"

# Regenerates `docs/measurements/rendering/budget.md`'s generated sections from `runs.v1.jsonl`
# (R12.T1.b), leaving its prose as it is; `--check` writes nothing and fails if they are stale.
# Regenerate the measured budget's tables, e.g. `just perf-table` or `just perf-table --check`.
[positional-arguments]
perf-table *args:
    node packages/perf/src/cli/table.ts "$@"

# States a record of `runs.v1.jsonl` against the last comparable one (R12.T6, Design note 7): same
# scene and version, machine, power profile and setting, or a refusal naming the field that
# differs. Per metric (GPU busy and main-thread time a frame, the missed-frame fraction) it prints
# both medians and ranges, the effect and the verdict, `SAME`, `BETTER` or `REGRESSION`, then the
# percentiles for reading. Options: `--against <id>`, `--store <path>`. A regression is a finding:
# it exits 0 on any verdict and 1 only on a refusal or a record it cannot find.
# Compare a record with the last comparable run, e.g. `just perf-compare 2026-11-13-uhd620-cockpit-descent-2`.
[positional-arguments]
perf-compare id *args:
    node packages/perf/src/cli/compare.ts "$@"

# Build the client and run the headless smoke harness on SwiftShader, once per capability path
# (R01.T9, Design note 17): every catalogued shader offline, then the engine's checks on read-back
# frames. Not part of `ci` (R01.T9.e); every task touching `view/engine/`, `src/smoke/` or a
# catalogued shader runs it. Arguments go to `apps/hyperion/scripts/testRender.sh`
# (`--variant=`, `--fixture=broken-wgsl|external-fetch`, `--drop-adapter-switches`). The surface
# module is made first, so that the build bundles the current one rather than a stale one. Its two
# steps are recipes of their own, so that `just smart-ci` builds the client beside its other builds
# and runs the harness in the same hold of the heavy-test lock as its suites (perf-ts Q1).
test-render *args: gen-surface _test-render-build
    just _locked just _test-render-run {{ args }}

# `test-render`'s build of the client, which bundles the surface module that `gen-surface` made.
_test-render-build:
    pnpm --filter hyperion build

# `test-render`'s runs of the harness, on the client built already; the caller holds the heavy-test
# lock.
[positional-arguments]
_test-render-run *args:
    bash apps/hyperion/scripts/testRender.sh "$@"

# Replay a descent-spike capture natively (R05.T15, Design note 22): `tools/gpu-replay`, outside
# the workspace, so that the workspace's builds never build wgpu (`ci` checks the tool in a target
# directory of its own, `gpu-replay-check`). It validates the capture's WGSL with naga, replays its
# frames offscreen on the default adapter and writes a results file into
# `docs/measurements/descent-spike/` (`--out` elsewhere). `--present` replays in a window with FIFO
# presentation instead: a visible window, so by hand only. `--setting high|low` where the capture
# records none.
# Replay a capture, e.g. `just replay /path/to/capture --present`.
[positional-arguments]
replay *args:
    cargo run --release --manifest-path tools/gpu-replay/Cargo.toml -- replay "$@"

# `cargo <args>` on `tools/gpu-replay`, in `target/tools`: its own build directory, so that its
# builds run beside the workspace's without waiting on their lock, and wgpu never lands in theirs.
[positional-arguments]
_gpu-replay-cargo command *args:
    cargo "$1" --locked --manifest-path "{{ justfile_directory() }}/tools/gpu-replay/Cargo.toml" \
        --target-dir "{{ justfile_directory() }}/target/tools" "${@:2}"

# Clippy over every target of the tool, then its tests less the one that needs a GPU adapter
# (`tests/replay.rs`, ignored): the capture reader, naga's validation of the fixture's WGSL and
# the results' schema, on the CPU in well under a second, so they run outside the heavy-test lock.
# A cold build costs about a minute for each of Clippy and the tests (measured 2026-10-03 under
# shared load), a few seconds after an edit. `ci` runs it beside the workspace's builds.
# Lint and test tools/gpu-replay, less its GPU test.
gpu-replay-check:
    just _gpu-replay-cargo clippy --all-targets -- -D warnings
    just _gpu-replay-cargo test

# `cargo <args>` on `tools/meshbuild`, the offline builder of mesh pages (R14.T5.a), in
# `target/tools-meshbuild`: outside the workspace, as `tools/gpu-replay` is, and with a build
# directory of its own, since its dev profile is optimised for its tests.
[positional-arguments]
_meshbuild-cargo command *args:
    cargo "$1" --locked --manifest-path "{{ justfile_directory() }}/tools/meshbuild/Cargo.toml" \
        --target-dir "{{ justfile_directory() }}/target/tools-meshbuild" "${@:2}"

# rustfmt, Clippy over every target, rustdoc, then the tests: the DAG's checks on its procedural
# test meshes and their pages' SHA-256, the byte test that the pages are the same on every
# platform (plan R14, T5.a). About 25 s from cold, 10 s of it the 10⁶-triangle terrain (pod,
# 16 vCPU, 2026-11-02). `ci` runs it beside the workspace's builds.
# Format-check, lint and test tools/meshbuild.
meshbuild-check:
    cargo fmt --manifest-path "{{ justfile_directory() }}/tools/meshbuild/Cargo.toml" --check
    just _meshbuild-cargo clippy --all-targets -- -D warnings
    RUSTDOCFLAGS="-D warnings" just _meshbuild-cargo doc --no-deps
    just _meshbuild-cargo test

# The tool's test that replays the fixture on the default GPU adapter, offscreen, with no window,
# under the heavy-test lock. `ci-slow` runs it; it fails where no adapter is found.
# Run tools/gpu-replay's GPU test (needs an adapter).
test-gpu-replay:
    just _gpu-replay-cargo test --no-run
    just _locked just _gpu-replay-cargo test --test replay -- --ignored

# Typecheck Rust and TypeScript.
check: gen-surface
    cargo check --workspace --all-targets
    pnpm typecheck

# Lint Rust (clippy) and TypeScript (oxlint, type-aware).
lint: gen-surface _clippy _oxlint

# Clippy over every target of the workspace. It compiles each one as `cargo check` does, so a
# compile error fails it too: `ci` runs it in place of `check`'s `cargo check`.
_clippy: (_clippy-for "--workspace")

# The recipes named `_<step>-for`, and `_rustfmt-check`, `_nextest-run`, `_doctest-run`,
# `_vitest-run` and `_wasip1-nextest`, are the steps of `ci` with their scope as parameters: `ci`'s
# own recipes give them the whole workspace, and `just smart-ci` the crates, packages or files that a
# change reaches. `packages` is cargo's selection: `--workspace`, or `-p <crate>` for each crate with
# the `--features` that `--workspace` would give it, so that its build is `ci`'s build.
_clippy-for packages:
    cargo clippy {{ packages }} --all-targets -- -D warnings

# rustdoc over every crate of the workspace, its warnings errors: an intra-doc link that does not
# resolve, names an item that is not public or is ambiguous, a bare URL, a stray HTML tag, a
# redundant link target. Until it, no check ran rustdoc, and links broke unseen. It builds in the
# workspace's own build directory, `ci` running it right after Clippy: `RUSTDOCFLAGS` reaches only
# rustdoc's runs, so the dependencies' metadata that Clippy built is reused (11 s after
# `cargo clean --doc`, 0.1 s warm, at 4 jobs on 2026-10-19), where a directory of its own would add
# a cold build of every dependency to every checkout (62 s and 0.8 GB). `--no-deps`: the
# workspace's crates alone. A set `CARGO_ENCODED_RUSTDOCFLAGS` would take the place of
# `RUSTDOCFLAGS` and drop `-D warnings`; nothing `ci` runs sets it. It documents the host's target
# only: code behind another target's cfg (the surface crate's `wasm` module) goes unchecked here.
# Check the workspace's docs with rustdoc, its warnings errors.
doc-check: (_doc-check-for "--workspace")

# `doc-check` over `packages`, cargo's selection as for `_clippy-for`: `--workspace`, or
# `-p <crate>` for each crate with the `--features` that `cargo doc --workspace` gives it, which
# builds no dev-dependencies.
_doc-check-for packages:
    RUSTDOCFLAGS="-D warnings" cargo doc {{ packages }} --no-deps

# The platforms that `cross-clippy` checks, less the one it runs on: Linux, macOS on Apple silicon
# and Windows, each on the architecture its developers use. `rust-toolchain.toml` lists them too,
# so that rustup installs their standard libraries.
cross_targets := "x86_64-unknown-linux-gnu aarch64-apple-darwin x86_64-pc-windows-msvc"

# `_clippy`, `gpu-replay-check`'s and `meshbuild-check`'s Clippy for the other platforms (macOS and
# Windows, from Linux): code gated to one platform (`cfg(unix)`, `target_os = "linux"`) can leave an
# import or a helper unused on another, which only that platform's Clippy sees. Clippy never links,
# so the dependencies that compile C for their target (alloca, under the dev-dependency criterion,
# and gpu-replay's wayland-backend) get a stand-in compiler and archiver that write empty files, and
# no SDK is needed: only the rustup targets. The host keeps its own compiler for the build scripts.
# It builds in `target/cross` and `target/tools-cross`, beside the other builds, so `ci` runs it
# with the checks beside them: about a second when nothing changed, a minute or more from cold.
# Clippy for the other platforms (macOS and Windows from Linux), with no SDK.
cross-clippy: (_cross-clippy-for "--workspace" "gpu-replay meshbuild")

# `cross-clippy` over the workspace's `packages` (none if empty) and over each of the `tools` named
# under tools/ (`gpu-replay`, `meshbuild`; none if empty).
_cross-clippy-for packages tools:
    #!/usr/bin/env bash
    set -euo pipefail
    root="{{ justfile_directory() }}"
    host="$(rustc -vV | sed -n 's/^host: //p')"
    targets=()
    for target in {{ cross_targets }}; do
        if [[ "$target" != "$host" ]]; then targets+=("$target"); fi
    done
    installed="$(rustup target list --installed)"
    for target in "${targets[@]}"; do
        grep -qx "$target" <<<"$installed" || {
            echo "error: the rustup target $target is missing: run \`rustup target add ${targets[*]}\`" >&2
            exit 1
        }
    done
    mkdir -p "$root/target/cross"
    stub="$root/target/cross/stub-cc"
    # cc-rs probes the compiler with `-E` (answered as clang) and `-?` (refused, so not cl), then
    # compiles to `-o`/`-Fo` and archives with `ar <mode> <archive>` or `-out:<archive>`. Written
    # beside and renamed into place, so that a build running the old one never reads half of it.
    cat >"$stub.new" <<'EOF'
    #!/usr/bin/env bash
    # cross-clippy's stand-in C compiler and archiver: an empty file at the output path.
    set -euo pipefail
    out=""
    if [[ $# -ge 2 && "$1" =~ ^[A-Za-z]+$ ]]; then out="$2"; fi
    prev=""
    for arg in "$@"; do
        case "$arg" in
            -E) echo '#pragma message "clang"'; exit 0 ;;
            '-?' | '/?') exit 1 ;;
            --version) echo stub-cc; exit 0 ;;
        esac
        if [[ "$prev" == -o ]]; then out="$arg"; fi
        case "$arg" in
            -out:*) out="${arg#-out:}" ;;
            -o?*) out="${arg#-o}" ;;
            -Fo?* | /Fo?*) out="${arg#?Fo}" ;;
        esac
        prev="$arg"
    done
    if [[ -z "$out" ]]; then echo "stub-cc: no output path in: $*" >&2; exit 1; fi
    : >"$out"
    EOF
    chmod +x "$stub.new"
    mv -f "$stub.new" "$stub"
    flags=()
    for target in "${targets[@]}"; do
        export "CC_${target//-/_}=$stub" "AR_${target//-/_}=$stub"
        flags+=(--target "$target")
    done
    if [[ -n "{{ packages }}" ]]; then
        cargo clippy {{ packages }} --all-targets "${flags[@]}" --target-dir "$root/target/cross" -- -D warnings
    fi
    for tool in {{ tools }}; do
        cargo clippy --locked --manifest-path "$root/tools/$tool/Cargo.toml" --all-targets "${flags[@]}" \
            --target-dir "$root/target/tools-cross" -- -D warnings
    done

# oxlint, type-aware; it reads the surface module's `.d.ts`, so `gen-surface` must have run.
_oxlint:
    pnpm lint

# Format everything in place.
fmt:
    cargo fmt --all
    pnpm format

# Verify formatting without changing files.
fmt-check: (_rustfmt-check "--all") _prettier-check-all

_rustfmt-check packages:
    cargo fmt {{ packages }} -- --check

_prettier-check-all:
    pnpm format:check

# Prettier over the `files` named (paths without spaces): `format:check` over those files alone,
# less its own exclusions, which `just smart-ci` filters out, since Prettier refuses a file named on
# its command line that a negated pattern excludes. `--ignore-unknown` skips what Prettier does not
# format, as a directory's walk does.
_prettier-check files:
    pnpm exec prettier --check --ignore-unknown {{ files }}

# One lock, shared by every worktree of this clone (it lives in the common git directory), around
# the test runs that use every core. Parallel lanes build freely, but only one runs its tests at a
# time: two suites at once each take twice as long, and the load fails the timing-sensitive server
# tests (`ws`, `outbound`) and time budgets for no fault of the code. Builds happen before the lock.
# `HYPERION_HEAVY_LOCK` names another lock file, for smart-ci's tests of `_locked` alone.
heavy_lock := env("HYPERION_HEAVY_LOCK", `git rev-parse --path-format=absolute --git-common-dir` / "hyperion-heavy-tests.lock")

# The run that goes first (perf-build L5 part a): a `_locked` run with `HYPERION_HEAVY_PRIORITY=1`
# (integration's) writes its PID here before it waits and removes it once it holds the lock.
heavy_priority := trim_end_match(heavy_lock, ".lock") + ".priority"

# Run a command under the heavy-test lock, waiting for its turn (a crashed holder releases it). The
# lock is flock(2) on the lock file, held by this shell's descriptor 9 and the copies its children
# inherit, and so released when they all end, whatever ends them. `flock` is util-linux's, or on
# stock macOS `tools/portable/flock`, which takes the same lock, so the two exclude each other.
# flock has no queue, so any waiter blocked on it may win when the lock is released. A run with
# priority blocks on it; every other waiter tries it every 2 s instead, so that while a run with
# priority waits (`heavy_priority` names it, a live process other than this one, and it renews the
# file every 30 s) the others step aside, re-checking every 10 s, and the priority run takes the
# lock when it is next released (against a waiter that a `_locked` of before this rule blocks, at
# even odds). A file whose process has ended, or that is 5 minutes old (its PID may name another
# process since), is ignored. The command runs without `HYPERION_HEAVY_PRIORITY`.
[positional-arguments]
_locked +cmd:
    #!/usr/bin/env bash
    set -euo pipefail
    exec 9>"{{ heavy_lock }}"
    priority="{{ heavy_priority }}"
    # The PID of another live run with priority that waits for the lock, if the file names one.
    ahead() {
        local pid
        pid="$(cat "$priority" 2>/dev/null || true)"
        [[ "$pid" =~ ^[0-9]+$ && "$pid" != "$$" ]] && kill -0 "$pid" 2>/dev/null \
            && [[ -n "$(find "$priority" -mmin -5 2>/dev/null)" ]] && echo "$pid"
    }
    first="${HYPERION_HEAVY_PRIORITY:-}"
    unset HYPERION_HEAVY_PRIORITY
    # End the wait's background jobs, and remove the priority file if it names this run (and not
    # another run with priority since). On a hangup, an interrupt or a termination too: a shell that
    # traps none of them ends at once, skipping its EXIT trap.
    renewing=""
    locking=""
    give_up() {
        local named=""
        for job in $renewing $locking; do kill "$job" 2>/dev/null || true; done
        renewing=""
        locking=""
        { IFS= read -r named <"$priority"; } 2>/dev/null || true
        if [[ "$named" == "$$" ]]; then rm -f "$priority"; fi
    }
    if [[ "$first" == 1 ]]; then
        # The traps first, so that no signal finds the file written and no trap to remove it. A
        # signal's trap ignores the next ones at once (the group's signal and `just`'s passing it on
        # both arrive), so that none cuts its clean-up short.
        trap give_up EXIT
        trap 'trap "" HUP INT TERM; give_up; exit 129' HUP
        trap 'trap "" HUP INT TERM; give_up; exit 130' INT
        trap 'trap "" HUP INT TERM; give_up; exit 143' TERM
        echo "$$" >"$priority.$$"
        mv -f "$priority.$$" "$priority"
    fi
    if [[ "$first" == 1 ]] && ! flock -n 9; then
        echo "waiting, with priority, for another heavy test run to finish (lock {{ heavy_lock }})..." >&2
        waited=$SECONDS
        # The file is renewed beside the wait by a loop without the lock's descriptor or the output's
        # (its last `sleep` may outlive it), and only while it still names this run, since `touch`
        # would make it anew. The wait itself blocks on the lock, as a waiter of before this rule
        # does, in the background, so that a signal ends it at once (bash runs a trap only once its
        # foreground command ends).
        (
            exec 9>&- </dev/null >/dev/null 2>&1
            while sleep 30; do
                if [[ "$(cat "$priority" 2>/dev/null || true)" == "$$" ]]; then touch "$priority"; fi
            done
        ) &
        renewing=$!
        flock 9 &
        locking=$!
        wait "$locking"
        locking=""
        echo "lock taken after $((SECONDS - waited)) s of waiting, running: $*" >&2
    elif [[ "$first" != 1 ]] && { [[ -n "$(ahead)" ]] || ! flock -n 9; }; then
        echo "waiting for another heavy test run to finish (lock {{ heavy_lock }})..." >&2
        waited=$SECONDS
        while true; do
            pid="$(ahead || true)"
            if [[ -n "$pid" ]]; then
                echo "stepping aside for the run with priority ($pid)..." >&2
                while [[ -n "$(ahead || true)" ]]; do sleep 10; done
            fi
            if flock -n 9; then break; fi
            sleep 2
        done
        echo "lock taken after $((SECONDS - waited)) s of waiting, running: $*" >&2
    fi
    if [[ "$first" == 1 ]]; then
        give_up
        trap - EXIT HUP INT TERM
    fi
    held=$SECONDS
    status=0
    # The command, and everything it runs, can tell that it holds the lock: a machine's build-slot
    # command runs a holder's builds without a slot, since a holder that waited for one could
    # deadlock against a slot's holder waiting for this lock.
    export HYPERION_HEAVY_HELD=1
    # Run in its own memory-capped cgroup where systemd allows it, so that a runaway heavy run is
    # stopped (by the cap, or by systemd-oomd watching the user manager) instead of freezing the
    # machine or taking the login session with it, as happened on 2026-10-03. `HEAVY_MEMORY_MAX`
    # overrides the cap, and `HEAVY_SLICE` names a user slice to run it in (such as one that bounds
    # all of a session's agent work together). Its CPU is capped too, at 12 cores by default
    # (`HEAVY_CPU_QUOTA` overrides it), so that on a 16-thread machine the desktop, the other
    # processes and I/O completion keep at least 4 (the freeze of 2026-10-13, whose bench ran 15
    # workers and a 16-thread runtime uncapped). With no systemd (macOS) it runs uncapped.
    if command -v systemd-run >/dev/null && systemd-run --user --scope --quiet true 2>/dev/null; then
        slice=()
        if [ -n "${HEAVY_SLICE:-}" ]; then slice=(--slice="$HEAVY_SLICE"); fi
        systemd-run --user --scope --quiet ${slice[@]+"${slice[@]}"} -p MemoryMax="${HEAVY_MEMORY_MAX:-22G}" -p MemorySwapMax=2G \
            -p CPUQuota="${HEAVY_CPU_QUOTA:-1200%}" "$@" || status=$?
    else
        "$@" || status=$?
    fi
    echo "heavy-test lock released after $((SECONDS - held)) s" >&2
    exit "$status"

# The native suites run under cargo-nextest, which schedules every test of every binary on one pool
# of cores, where `cargo test` ran its 108 binaries one after another, each finishing on its longest
# test with most cores idle: 419 s against 221 s in the lock for the same tests, doctests and vitest
# included (2026-10-03, both under heavy shared load). Nextest runs each test in its own process, so
# a fixture in a `OnceLock` is built once per test rather than once per binary; the suite is written
# for that already (`test-slow` and the wasip1 suites run under nextest too). It runs no doctests,
# so `cargo test --doc` follows; doctests cannot be built without being run, so they build inside
# the lock, as they did under `cargo test`. vitest follows, outside the lock (`_vitest-run`).
# Run all tests (built first, then the Rust suites under the heavy-test lock, then vitest).
test: gen-surface _test-build
    just _locked just _test-run
    just _vitest-all

# Build the native test binaries, outside the heavy-test lock. Not after `gen-surface` itself: `ci`
# builds while `tsc` and oxlint read the module that `gen-surface` would delete and rewrite.
_test-build: (_test-build-for "--workspace")

_test-build-for packages:
    cargo nextest run {{ packages }} --no-run

# Run the native suites and the doctests; the caller holds the heavy-test lock.
_test-run: (_nextest-run "--workspace" "") (_doctest-run "--workspace" "")

# `filter`, empty for every test, is nextest's filter expression (`-E`): `just smart-ci` gives the tests
# that its change reaches.
_nextest-run packages filter:
    cargo nextest run {{ packages }}{{ if filter == "" { "" } else { " -E " + quote(filter) } }}

# `filters`, empty for every doctest, are rustdoc's test-name filters: `just smart-ci` gives the paths
# of the files whose doctests its change reaches, each test's name starting with its file's path.
_doctest-run packages filters:
    cargo test {{ packages }} --doc{{ if filters == "" { "" } else { " -- " + filters } }}

# Every package's vitest suite, which `ci` runs beside its builds, outside the heavy-test lock.
_vitest-all: (_vitest-run "" "")

# vitest: every package's suite (`pnpm test`) if `package` is empty, else that pnpm package's
# `test` over the test files named (all of them if none), as paths from the package's directory. It
# takes no heavy-test lock (decision-test-coverage.md R1): at most 4 workers, in a scope of its own
# capped at 5 GB and 4 cores where systemd allows it, in the slice `HEAVY_SLICE` names as `_locked`'s
# scope is, and at 4 workers alone elsewhere (macOS, Windows). It ends by printing its wall time, its
# scope's peak memory and the load before and after, the figures that R1's trial records.
_vitest-run package files:
    #!/usr/bin/env bash
    set -euo pipefail
    suite=(pnpm {{ if package == "" { "test" } else { "--filter " + package + " test" } }} --maxWorkers=4 {{ files }})
    # The 1, 5 and 15-minute load: Linux's /proc, or macOS's sysctl.
    load() { cut -d ' ' -f 1-3 /proc/loadavg 2>/dev/null || sysctl -n vm.loadavg 2>/dev/null | tr -d '{}' || echo unknown; }
    # The suite inside its scope, then the scope's peak (cgroup v2's `memory.peak`, over every process
    # it held), read by this shell before the scope ends with it.
    read -r -d '' in_scope <<'EOF' || true
    status=0
    "$@" || status=$?
    group="$(sed -n 's/^0:://p' /proc/self/cgroup)"
    peak="$(cat "/sys/fs/cgroup$group/memory.peak" 2>/dev/null || true)"
    if [[ "$peak" =~ ^[0-9]+$ ]]; then echo "vitest: its scope's peak memory $((peak / 1048576)) MiB" >&2; fi
    exit "$status"
    EOF
    start=$SECONDS
    before="$(load)"
    status=0
    if command -v systemd-run >/dev/null && systemd-run --user --scope --quiet true 2>/dev/null; then
        slice=()
        if [ -n "${HEAVY_SLICE:-}" ]; then slice=(--slice="$HEAVY_SLICE"); fi
        systemd-run --user --scope --quiet ${slice[@]+"${slice[@]}"} -p MemoryMax=5G -p MemorySwapMax=0 \
            -p CPUQuota=400% bash -c "$in_scope" vitest "${suite[@]}" || status=$?
    else
        "${suite[@]}" || status=$?
    fi
    echo "vitest: exit $status after $((SECONDS - start)) s at 4 workers; load $before before, $(load) after" >&2
    exit "$status"

# Run the slow tests (`#[ignore = "slow: ..."]`) under the slow-test profile, with cargo-nextest
# (`cargo install cargo-nextest --locked`) so that every binary's tests share one pool of cores.
# Nextest runs no doctests, but no doctest is slow. `.config/nextest.toml` holds the `slow` profile.
# Then the fitted tables' check reruns every fast fit and compares bytes (plan 15, P15.T2). It uses
# every core too, so it runs in the same hold of the lock, from the binary built beforehand, and is
# timed.
[positional-arguments]
test-slow *args:
    cargo nextest run --workspace --cargo-profile slow-test --profile slow --run-ignored only --no-run
    cargo build -q -p hyperion-fit
    just _locked bash -c '{{ slow_then_check }}' test-slow "$@"

# The client's slow tests: the descent spike's terrain clearance on all six of its ruling's runs
# (seeds 0, 1 and 7, ridges off and on, decision-r05-descent-clearance.md), some 600 real bakes a
# run, and its descent over `TERRAIN TEST`'s moon through the terrain session (R10.T14.c), about
# 1,600 real bakes in-process, about 120 s. `just ci` runs the roughest clearance run alone, and the
# moon's measurement in parts.
test-slow-client: gen-surface
    just _locked bash -c 'cd apps/hyperion && HYPERION_SLOW_TESTS=1 pnpm exec vitest run src/renderer/src/view/spike/clearance.wasm.test.ts src/renderer/src/view/spike/bodyDescent.wasm.test.ts'

# The body of `test-slow`'s locked step: the slow tests with the recipe's arguments, then the timed
# check.
slow_then_check := 'cargo nextest run --workspace --cargo-profile slow-test --profile slow --run-ignored only "$@" && start=$SECONDS && cargo run -q -p hyperion-fit -- check --rerun-fast && echo "hyperion-fit check --rerun-fast: $((SECONDS - start)) s" >&2'

# `just hold-ci [--version N] [--since REV] [--plan] [--threads N]` (`tools/smart-ci/hold_ci.py`): the
# next version's held tests on this tree, so that a train's blockers surface the day their code lands.
# From the code's graph, it runs every test that reaches version N's holds (by default the newest
# version with a union of them), then the slow censuses that read any version's holds, each alone on
# 16 test threads and ended past 2 h (nextest's `hold-ci` profile), then, with `--since`, the tests
# of the crates `REV..HEAD` touched; all at the slow-test profile, from one build. A test that passed
# on the same Rust inputs is not run again. `--plan` lists the tests and runs nothing. It takes no
# lock: run it where nothing else heavy runs, or under `just _locked`.
# The next version's held tests, then the slow censuses that read holds, then the touched crates'.
[positional-arguments]
hold-ci *args:
    @python3 "{{ justfile_directory() }}/tools/smart-ci/hold_ci.py" "$@"

# The WebAssembly checks (plan R04). Two targets: `wasm32-wasip1` under wasmtime, a second
# architecture with a 32-bit `usize`, for base, the surface crate, the testkit and the sim; and
# `wasm32-unknown-unknown`, the client's, under wasm-bindgen-test (R04.T8). `just wasm-tools`
# installs what they need. Every recipe checks its tools first and fails, never skips, when one is
# missing: a gate that passes by skipping is not a gate (R04 Design note 11).

# wasmtime, as `just wasm-tools` installs it.
wasmtime_version := "49.0.1"

# wasm-bindgen-cli, as `just wasm-tools` installs it: the version of `wasm-bindgen` that
# `Cargo.lock` names, which wasm-bindgen-test's runner must match exactly.
wasm_bindgen_version := `sed -n '/^name = "wasm-bindgen"$/{n;s/^version = "\(.*\)"$/\1/p;}' Cargo.lock | head -n 1`

# The crates whose suites run under wasm32-wasip1.
wasip1_crates := "-p hyperion-base -p hyperion-surface -p hyperion-sim -p hyperion-testkit -p hyperion-game -p hyperion-ecs"

# The sky table modules' tests that `ci` and `just smart-ci` leave out of their wasip1 runs, as
# nextest's filter expression (`M` in decision-test-coverage.md §3.3, W-R1, and its addendum). The
# march's, the limits', the caps', dgl's, the luminosity tables' and the census plan's and cells'
# tests compare one wasip1 computation with another: on wasip1 they prove only that nothing traps on
# a threadless 32-bit target and that their same-target identities hold, so `test-wasm-sky` runs
# them there, in the slow pass every day a commit lands. The tests that pin a value on every target
# stay in `ci`'s wasip1 run: those named `golden` or `pinned`, and the three named here. smart-ci's
# tests (`tools/smart-ci/test_smart_ci.py`) fail if a test this selects pins a value.
wasm_sky := ("package(hyperion-sim) & test(/^sky::(band|limits|caps|dgl|luminosity|census::(cell|query))::/) & not ("
    + "test(/golden|pinned/)"
    + " | test(=sky::luminosity::tests::parallel_build_equals_serial)"
    + " | test(=sky::census::cell::tests::the_capped_bulge_record_is_bounded_star_by_star)"
    + " | test(=sky::limits::tests::on_300_000_synthetic_stars_the_pyramid_evaluates_at_most_a_hundredth_of_the_pairs)"
    + ")")

# The filter of `ci`'s wasip1 run: every test but `wasm_sky`'s.
wasip1_filter := "not (" + wasm_sky + ")"

# cargo-nextest is installed only if missing; `test-slow` needs it as well.
# Install the WebAssembly checks' tools: both targets, wasmtime, wasm-bindgen-cli and nextest.
wasm-tools:
    rustup target add wasm32-wasip1 wasm32-unknown-unknown
    cargo install wasmtime-cli --version {{ wasmtime_version }} --locked
    cargo install wasm-bindgen-cli --version {{ wasm_bindgen_version }} --locked
    command -v cargo-nextest >/dev/null || cargo install cargo-nextest --locked

# Fail, naming `just wasm-tools`, unless each tool group named is present. `wasip1`: the target,
# wasmtime (or `WASMTIME` set to it) and cargo-nextest. `browser`: the target and
# wasm-bindgen-test's runner; `bindgen`: the target and `wasm-bindgen`, each at `Cargo.lock`'s
# version.
[positional-arguments]
_wasm-preflight +tools:
    #!/usr/bin/env bash
    set -euo pipefail
    missing() {
        echo "error: $1 is missing: run \`just wasm-tools\` to install the WebAssembly checks' tools" >&2
        exit 1
    }
    installed="$(rustup target list --installed)"
    for tool in "$@"; do
        case "$tool" in
            wasip1)
                grep -qx wasm32-wasip1 <<<"$installed" || missing "the rustup target wasm32-wasip1"
                found="$("${WASMTIME:-wasmtime}" --version 2>/dev/null || true)"
                [[ "$found" == "wasmtime {{ wasmtime_version }}"* ]] \
                    || missing "wasmtime {{ wasmtime_version }} (${WASMTIME:-wasmtime}: '${found:-none}')"
                cargo nextest --version >/dev/null 2>&1 || missing "cargo-nextest"
                ;;
            browser)
                grep -qx wasm32-unknown-unknown <<<"$installed" \
                    || missing "the rustup target wasm32-unknown-unknown"
                runner="$(wasm-bindgen-test-runner --version 2>/dev/null || true)"
                [[ "$runner" == "wasm-bindgen-test-runner {{ wasm_bindgen_version }}" ]] \
                    || missing "wasm-bindgen-test-runner {{ wasm_bindgen_version }} (found '${runner:-none}')"
                ;;
            bindgen)
                grep -qx wasm32-unknown-unknown <<<"$installed" \
                    || missing "the rustup target wasm32-unknown-unknown"
                cli="$(wasm-bindgen --version 2>/dev/null || true)"
                [[ "$cli" == "wasm-bindgen {{ wasm_bindgen_version }}" ]] \
                    || missing "wasm-bindgen {{ wasm_bindgen_version }} (found '${cli:-none}')"
                ;;
            *)
                echo "error: _wasm-preflight: unknown tool group $tool" >&2
                exit 2
                ;;
        esac
    done

# `cargo <args>` with wasmtime as the runner for wasm32-wasip1. Goldens are read at host paths fixed
# at compile time, so the guest is given the repository, and the target directory if it lies
# elsewhere, at those same paths. The runner is set here, not in `.cargo/config.toml`, so that a
# bare `cargo test --target wasm32-wasip1` names none. A guest sees none of the host's environment
# but what the runner passes. It passes nextest's run id (`--env NEXTEST_RUN_ID`, nothing when the
# variable is unset, as under `cargo test`), by which the sim's sky tests build their luminosity
# tables once a run and share them (`sky::testing::shared`): 1,532 s of the sky's wasip1 tests
# without it, 895 s with it (2026-10-11). The modules carry no DWARF: `.cargo/config.toml` says why,
# and how to build one test's module with it.
[positional-arguments]
_wasip1 +args:
    #!/usr/bin/env bash
    set -euo pipefail
    dirs="--dir={{ justfile_directory() }}"
    if [[ -n "${CARGO_TARGET_DIR:-}" ]]; then
        # Its absolute path, symbolic links resolved; cargo would create it.
        mkdir -p "$CARGO_TARGET_DIR"
        dirs+=" --dir=$(CDPATH='' cd -- "$CARGO_TARGET_DIR" && pwd -P)"
    fi
    export CARGO_TARGET_WASM32_WASIP1_RUNNER="${WASMTIME:-wasmtime} --env NEXTEST_RUN_ID $dirs"
    # nextest's `wasip1` profile (`.config/nextest.toml`), for a JUnit report of its own, unless the
    # run gives its own `--profile`, which wins.
    export NEXTEST_PROFILE="${NEXTEST_PROFILE:-wasip1}"
    cargo "$@"

# The wasip1 suites run under cargo-nextest, one wasmtime process per test across every core:
# wasip1 has no threads, so `cargo test` ran each binary's tests one at a time, the fast suite in
# 975 s against nextest's 206 s (R04.T7.c, under shared load). wasmtime caches compiled modules, so
# a binary is compiled once, not once per test.
wasip1_nextest := "nextest run --target wasm32-wasip1 " + wasip1_crates

# Fail unless a build of the surface crate with relaxed SIMD stops on a crate's guard (R04 Design
# note 10). Its own target directory keeps the flagged build from evicting the unflagged one.
_relaxed-simd-refused:
    #!/usr/bin/env bash
    set -euo pipefail
    log="$(mktemp)"
    trap 'rm -f "$log"' EXIT
    if RUSTFLAGS="-C target-feature=+relaxed-simd" \
        CARGO_TARGET_DIR="{{ justfile_directory() }}/target/relaxed-simd-check" \
        cargo build --target wasm32-wasip1 -p hyperion-surface >"$log" 2>&1; then
        echo "error: built with +relaxed-simd: the guards of hyperion-base and hyperion-surface are gone" >&2
        exit 1
    fi
    if ! grep -q "relaxed SIMD is banned in hyperion-" "$log"; then
        cat "$log" >&2
        echo "error: the +relaxed-simd build failed, but not on the relaxed-SIMD guard" >&2
        exit 1
    fi
    echo "the +relaxed-simd build is refused by its guard" >&2

# Built first, then run in one hold of the heavy-test lock. The doctests wait for `test-wasm-slow`,
# and the tests of `wasm_sky` for `test-wasm-sky`.
# The fast WebAssembly checks, run by `ci`: relaxed SIMD refused, wasip1, Clippy and the browser.
test-wasm-fast: _relaxed-simd-refused _browser-clippy _wasm-fast-build
    just _locked just _wasm-fast-run

# The builds of `test-wasm-fast`, outside the heavy-test lock, and the browser target's test lists.
_wasm-fast-build: (_wasm-preflight "wasip1" "browser")
    just _wasip1-build "{{ wasip1_crates }}" ""
    just _browser prepare

# The fast WebAssembly suites, built already, less `wasm_sky`, which `test-wasm-sky` runs; the
# caller holds the heavy-test lock.
_wasm-fast-run: (_wasm-run wasip1_crates wasip1_filter browser_crates)

# The wasip1 suites of `wasip1` (cargo's selection, of `wasip1_crates`; none if empty), with nextest's
# filter expression `filter` (`-E`, or empty), and the browser target's of `browser` (some of
# `browser_crates`; none if empty), side by side in the caller's hold of the heavy-test lock (perf-wasm
# W2): the browser's binaries run one at a time on one thread, about 42 s, beside wasip1's pool of
# every core, rather than after it. The browser's output is held until both end, and the recipe
# fails if either did. A filter may select no test, which passes: smart-ci's, less `wasm_sky`, for a
# change that reaches only `wasm_sky`'s tests.
_wasm-run wasip1 filter browser:
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{ justfile_directory() }}"
    browser_log="$(mktemp)"
    browser=""
    # The browser's job in a process group of its own (`setsid` is util-linux's, or the justfile's
    # `tools/portable` stand-in), killed whole if this recipe ends before it does, so that no runner
    # outlives it holding the lock.
    trap 'if [[ -n "$browser" ]]; then kill -- "-$browser" 2>/dev/null || true; fi; rm -f "$browser_log"' EXIT
    if [[ -n {{ quote(browser) }} ]]; then
        setsid just _browser run {{ quote(browser) }} >"$browser_log" 2>&1 &
        browser=$!
    fi
    status=0
    if [[ -n {{ quote(wasip1) }} ]]; then
        just _wasip1-nextest {{ quote(wasip1) }} {{ if filter == "" { '""' } else { "--no-tests=warn" } }} {{ quote(filter) }} || status=$?
    fi
    browser_status=0
    if [[ -n "$browser" ]]; then
        wait "$browser" || browser_status=$?
        browser=""
        cat "$browser_log"
    fi
    if [[ "$status" -ne 0 || "$browser_status" -ne 0 ]]; then
        echo "error: the WebAssembly suites failed (wasip1: exit $status; the browser target: exit $browser_status)" >&2
        exit 1
    fi

# The store's suite alone, without its `serde` feature and with it (`ecs_suite`, `ecs_suite_serde`),
# natively and on wasip1 (plan G02, T1.c; R2.2): the workspace's runs build the store with the
# features its dependents ask for, so they check one form of it at most. `ci` builds them in its main
# phase and runs them in its locked one; smart-ci plans both for a change to the store's crate.
ecs_suite := "-p hyperion-ecs"
ecs_suite_serde := ecs_suite + " --features serde"

# Build the store's suite both ways, natively and on wasip1, outside the heavy-test lock.
_ecs-build: (_wasm-preflight "wasip1") (_test-build-for ecs_suite) (_test-build-for ecs_suite_serde) (_wasip1-build ecs_suite "") (_wasip1-build ecs_suite_serde "")

# Run the store's suite both ways, natively and on wasip1, built already; the caller holds the
# heavy-test lock.
_ecs-run: (_nextest-run ecs_suite "") (_nextest-run ecs_suite_serde "") (_wasip1-nextest ecs_suite "") (_wasip1-nextest ecs_suite_serde "")

# Build the wasip1 suites of `packages` (cargo's selection, of `wasip1_crates`) and compile their
# modules, outside the heavy-test lock. A test binary is a WebAssembly module, which wasmtime compiles
# to machine code the first time it runs and caches; nextest's listing runs each binary, so the listing
# compiles them here and the run under the lock compiles nothing (a small saving: seconds). `filter`
# (nextest's `-E`, or empty) skips the binaries it selects no test of, as the run does.
_wasip1-build packages filter:
    just _wasip1 nextest list --target wasm32-wasip1 {{ packages }}{{ if filter == "" { "" } else { " -E " + quote(filter) } }} >/dev/null

# The wasip1 suites of `packages`, with nextest's `flags` and filter expression (`-E`, or empty).
_wasip1-nextest packages flags filter="":
    just _wasip1 nextest run --target wasm32-wasip1 {{ packages }} {{ flags }}{{ if filter == "" { "" } else { " -E " + quote(filter) } }}

# Clippy for the browser target over the crates that run there, so that code compiled only there
# (the testkit's embedded golden arm, the surface crate's `src/wasm.rs`) is linted under the
# crates' own `clippy.toml` files, which `just lint`, run on the host, never applies to it, and so
# that the bans of the relaxed intrinsics bind (R04 Design notes 10 and 12).
_browser-clippy: (_browser-clippy-for browser_crates)

# `_browser-clippy` over `crates`, some of `browser_crates`.
_browser-clippy-for crates: (_wasm-preflight "browser")
    cargo clippy --target wasm32-unknown-unknown -p {{ replace(crates, " ", " -p ") }} --all-targets -- -D warnings

# The tests of `wasm_sky`, which `ci` leaves out, on wasip1 at the test profile: the slow pass's
# part S. Built first, as `ci` builds the sim's suites there, so that after `ci` (or the pass's own
# build of this first line, under a build slot) nothing builds; their module compiled by the
# listing, outside the heavy-test lock; then run under it.
# The sky table modules' tests on wasip1, which `ci` leaves to the slow pass.
test-wasm-sky: (_wasm-preflight "wasip1")
    just _wasip1-nextest "-p hyperion-sim" "--no-run"
    just _wasip1-build "-p hyperion-sim" {{ quote(wasm_sky) }}
    just _locked just _wasip1-nextest "-p hyperion-sim" "" {{ quote(wasm_sky) }}

# `test-wasm-sky`, so that `ci-slow` runs every test; then, built first and run under the heavy-test
# lock, the slow tests at the slow-test profile with `test-slow`'s nextest profile, and the
# doctests, which nextest does not run and `cargo test` runs one at a time (88 s under shared load,
# so not in `ci`; they are built in the locked step, since cargo cannot build doctests without
# running them).
# The slow WebAssembly checks, run by `ci-slow`: the sky's, the slow suites and the doctests.
test-wasm-slow: (_wasm-preflight "wasip1") test-wasm-sky
    just _wasip1 nextest list --target wasm32-wasip1 {{ wasip1_crates }} --cargo-profile slow-test --run-ignored only >/dev/null
    just _locked just _wasip1 {{ wasip1_nextest }} --cargo-profile slow-test --profile slow --run-ignored only
    just _locked just _wasip1 test --target wasm32-wasip1 {{ wasip1_crates }} --doc

# The client's surface module: the surface crate built for wasm32-unknown-unknown in release, then
# `wasm-bindgen --target web` into the renderer's `generated/surface/`, which git, Prettier and
# oxlint ignore (R04.T10.b). `check`, `lint`, `test`, `client` and `build` make it first, since the
# client's TypeScript needs its `.d.ts`, and so do the git hooks that run pnpm (`_with-surface`).
# Build the surface crate's WebAssembly module and its glue for the client.
gen-surface: (_wasm-preflight "bindgen")
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{ justfile_directory() }}"
    # The crate's manifest names its `lib` alone, and the `cdylib` is asked for here: in the
    # manifest it made cargo name the native library without a hash, so that two native builds of
    # it with different features (the test build's, with `testing`, and one without) overwrote each
    # other's copy, and each rebuilt every crate above it. `lib,cdylib`, not `cdylib` alone, builds
    # the module the manifest's two crate types built, byte for byte: cargo runs the release
    # profile's thin LTO only on a unit that is not also a `lib` (alone, the module was 145,093 B
    # against 137,969 B, 2026-10-10).
    cargo rustc -q -p hyperion-surface --lib --target wasm32-unknown-unknown --release --crate-type lib,cdylib -- -C target-feature=+simd128
    target="${CARGO_TARGET_DIR:-target}"
    out=apps/hyperion/src/renderer/src/generated/surface
    # Generated beside the module and swapped in only when it differs, so that an unchanged module
    # keeps its files' times and the caches keyed on them (tsc's, Vite's) stay valid.
    fresh="$out.new"
    rm -rf "$fresh"
    wasm-bindgen --target web --out-dir "$fresh" \
        "$target/wasm32-unknown-unknown/release/hyperion_surface.wasm"
    if diff -rq "$fresh" "$out" >/dev/null 2>&1; then
        rm -rf "$fresh"
    else
        rm -rf "$out"
        mv "$fresh" "$out"
    fi

# The WGSL digest pins of `discReflectance.test.ts` and `thickKernels.test.ts`: each
# `<NAME>_DIGESTS` table's expected hex strings, digested from the kernels' sources by the file's
# own `digestOf` and rewritten in place, its comments and all else untouched
# (`apps/hyperion/src/tools/pinDigests.ts`). A generator, not a test: after resolving a digest
# conflict, run it and commit what it writes. `--check` writes nothing and fails on a stale pin.
# About 3 s, with no build.
# Re-pin the client's WGSL digest tables from the kernels' sources (`--check` only compares).
[positional-arguments]
pin-digests *args:
    cd apps/hyperion && node scripts/pinDigests.mjs "$@"

# Run a command once the surface module is built: the git hooks' pnpm entries, since a fresh
# worktree has no generated module and the client's typecheck, lint and tests need it.
[positional-arguments]
_with-surface +cmd: gen-surface
    "$@"

# Both the fast and the slow WebAssembly checks.
test-wasm: test-wasm-fast test-wasm-slow

# The crates whose suites run on wasm32-unknown-unknown, the client's target: those the client ships
# or tests with. Not the sim, which no browser loads (R04 Design note 11).
browser_crates := "hyperion-base hyperion-surface hyperion-testkit"

# The cargo selection that `_browser`'s native lists are built and listed from by default:
# `browser_crates` with the features `--workspace` gives them (the fitting crate asks for the sim's
# `testing`, which asks for the surface crate's), so that the lists link the libraries of these
# crates that the test build made. The surface crate's
# test executables are still built again: outside `--workspace`, the dependencies of its
# dev-dependency Criterion resolve with fewer features. `_smart-ci-test` holds it to the
# workspace's.
browser_native := "-p hyperion-base -p hyperion-surface -p hyperion-testkit --features hyperion-surface/testing"

# How long one runner call may run on the browser target, in seconds (a test binary, or a part of one,
# `browser_split`): wasm-bindgen-test's Node mode has no timeout of its own. The runner's `timeout` is
# coreutils', or `tools/portable/timeout`.
browser_timeout := "600"

# The browser target's library test binaries that run in parts, each part a runner call of its own
# under its own `browser_timeout`: `<crate>=<filter>` entries, a crate's in their order. A crate's
# library with filters f1 … fn runs n + 1 times: the k-th call the tests whose names contain fk (the
# runner's filter, a substring, as libtest's) and none of f1 … f(k-1) (its `--skip`, the same
# match), and the last those that contain none of them, so that every test runs once. `prepare`
# fails if a filter is in none of its crate's test names. The surface crate's `material::` (its two
# heaviest goldens, the class, weights and albedo tests) took 229 s of the library's 394 s, and the
# rest 165 s (2026-10-15, in the heavy-test lock, at a 1-minute load of 8 to 20; each call's time
# includes the runner's bindings and Electron's start), where in one call it took 406 s (R10.T10.a's
# gate, 2026-10-14). `material::weights::` (its tests and golden) runs as a part of its own ahead of
# the rest of `material::`, which had reached 555–595 s of its 600 s on the laptop (R10.T1.c,
# 2026-10-21; plan 10's halo follow-up, deferred finding 10).
browser_split := "hyperion-surface=material::weights:: hyperion-surface=material::"

# Run the browser target's suites (`--lib --tests`, at the slow-test profile, since debug wasm is
# slow) on the V8 that Electron ships, through `tools/electron-node/node` (R04 Design note 13).
# First it proves, through the shim, that `node` is Electron; then it builds, compares each crate's
# test list with the native one less its `native_only` tests, since a plain `#[test]` compiles there
# and is silently dropped (Design note 12); then it runs the tests under the heavy-test lock.
# The browser target's suites, on Electron's V8: base, the surface crate, the testkit.
test-wasm-browser: (_browser "prepare")
    just _locked just _browser run

# The browser target's suites in two steps: `prepare` proves the shim, builds both targets and
# compares the test lists, outside the lock; `run` runs the tests, built already, and its caller
# holds the heavy-test lock. `prepare` records each crate's test binaries as its build reports them
# (`browser-tests/<crate>` in the target directory: path, crate directory, source, and `lib` for the
# library's, which `browser_split` may run in parts, or `test`), and `run` hands each to the runner
# as `cargo test` would, from its crate's directory, so that no cargo runs under the lock (perf-wasm
# W3): CI-93's run waited 10 minutes there for another build's lock on the target directory, with
# nothing to build. Both lists come from one `cargo test` over the three
# crates at once, with each test attributed to its crate by the binary it is listed from: a
# `cargo test -p` of one crate resolves features for that crate alone, and so built every crate a
# second time for its list (47 s of a cold `ci`, 2026-10-03), and again after every edit. `crates`,
# some of `browser_crates`, narrows the browser builds and runs, and the lists compared, to those crates
# (`just smart-ci`). `native` is the cargo selection the native lists are built and listed from,
# `crates` among them: `browser_native`, or under smart-ci the selection of its own test build,
# which then builds nothing again.
_browser mode crates=browser_crates native=browser_native: (_wasm-preflight "browser")
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{ justfile_directory() }}"
    electron="$(pnpm --silent --filter hyperion exec node -p "require('electron')" | tail -n 1)"
    expected="$(pnpm --silent --filter hyperion exec node -p "require('electron/package.json').version" | tail -n 1)"
    if [[ ! -x "$electron" ]]; then
        echo "error: Electron's binary ($electron) is missing: run \`just install\`" >&2
        exit 1
    fi
    export HYPERION_ELECTRON="$electron"
    export PATH="{{ justfile_directory() }}/tools/electron-node:$PATH"
    version="$(node -p process.versions.electron 2>/dev/null || true)"
    if [[ "$version" != "$expected" ]]; then
        echo "error: \`node\` on PATH is not Electron $expected through tools/electron-node (it printed '$version')" >&2
        exit 1
    fi
    echo "wasm-bindgen-test on Electron $version, V8 $(node -p process.versions.v8)"
    export CARGO_TARGET_WASM32_UNKNOWN_UNKNOWN_RUNNER="timeout {{ browser_timeout }} wasm-bindgen-test-runner"
    packages=()
    for crate in {{ crates }}; do packages+=(-p "$crate"); done
    browser=(--target wasm32-unknown-unknown --profile slow-test --lib --tests)
    host=(--lib --tests {{ native }})
    binaries="${CARGO_TARGET_DIR:-target}/browser-tests"
    case "{{ mode }}" in
        run)
            # The runner writes each binary's bindings to a new directory in the system's temporary
            # directory (Rust's `env::temp_dir`: TMPDIR, or on Windows TMP, then TEMP, which Git Bash
            # hands a native program as Windows paths), and has no option to put them elsewhere; a
            # runner stopped by its timeout leaves them there. Each call is given a directory of its own
            # under the target directory instead, removed when the call ends, or when this recipe does.
            # Listing, as `prepare` does, writes none.
            scratch="${CARGO_TARGET_DIR:-target}/browser-tmp"
            mkdir -p "$scratch"
            scratch="$(CDPATH='' cd -- "$scratch" && pwd -P)"
            tmp=""
            trap 'if [[ -n "$tmp" ]]; then rm -rf "$tmp"; fi; rmdir "$scratch" 2>/dev/null || true' EXIT
            for crate in {{ crates }}; do
                if [[ ! -f "$binaries/$crate" ]]; then
                    echo "error: no list of $crate's browser test binaries ($binaries/$crate): run \`just _browser prepare\` first" >&2
                    exit 1
                fi
                # The crate's `browser_split` filters, in their order.
                filters=()
                count=0
                for split in {{ browser_split }}; do
                    if [[ "${split%%=*}" == "$crate" ]]; then
                        filters+=("${split#*=}")
                        count=$((count + 1))
                    fi
                done
                runs=()
                while IFS= read -r line; do runs+=("$line"); done <"$binaries/$crate"
                for run in ${runs[@]+"${runs[@]}"}; do
                    IFS="$(printf '\t')" read -r binary directory source kind <<<"$run"
                    # One call, or n + 1 for a library with n filters: the k-th (from 0) the tests whose
                    # names contain filter k and none before it, the last those that contain none.
                    parts=0
                    if [[ "$kind" == lib ]]; then parts="$count"; fi
                    part=0
                    while [[ "$part" -le "$parts" ]]; do
                        args=()
                        if [[ "$part" -lt "$parts" ]]; then args+=("${filters[$part]}"); fi
                        skip=0
                        while [[ "$skip" -lt "$part" ]]; do
                            args+=(--skip "${filters[$skip]}")
                            skip=$((skip + 1))
                        done
                        label="${args[*]+ ${args[*]}}"
                        echo "     Running $source$label ($binary)"
                        tmp="$(mktemp -d "$scratch/run.XXXXXX")"
                        status=0
                        (cd "$directory" && TMPDIR="$tmp" TMP="$tmp" TEMP="$tmp" \
                            timeout {{ browser_timeout }} wasm-bindgen-test-runner "$binary" ${args[@]+"${args[@]}"}) \
                            || status=$?
                        rm -rf "$tmp"
                        tmp=""
                        if [[ "$status" -ne 0 ]]; then
                            echo "error: $crate's browser tests failed: $source$label ($binary), exit $status" >&2
                            exit "$status"
                        fi
                        part=$((part + 1))
                    done
                done
            done
            exit 0
            ;;
        prepare) ;;
        *)
            echo "error: _browser: unknown mode {{ mode }}" >&2
            exit 2
            ;;
    esac
    # The test binaries of each crate, in the order `cargo test` runs them (the library's, then the
    # integration tests' by name), each written beside and renamed into place.
    mkdir -p "$binaries"
    cargo test "${browser[@]}" "${packages[@]}" --no-run --message-format=json-render-diagnostics \
        | python3 -c '
    import json, os, sys
    out, crates = sys.argv[1], sys.argv[2:]
    found = {crate: [] for crate in crates}
    for line in sys.stdin:
        if not line.startswith("{"):
            sys.stderr.write(line)
            continue
        message = json.loads(line)
        if message.get("reason") != "compiler-artifact" or not message.get("executable"):
            continue
        if not message.get("profile", {}).get("test"):
            continue
        directory = os.path.dirname(message["manifest_path"])
        target = message["target"]
        kind = "test" if "test" in target["kind"] or "bin" in target["kind"] else "lib"
        found.setdefault(os.path.basename(directory), []).append(
            (target["kind"] == ["test"], target["name"], message["executable"], directory, target["src_path"], kind))
    for crate in crates:
        if not found[crate]:
            sys.exit(f"error: the build reported no browser test binary of {crate}")
        path = os.path.join(out, crate)
        with open(path + ".new", "w", encoding="utf-8", newline="\n") as listing:
            for _, _, binary, directory, source, kind in sorted(found[crate]):
                listing.write(f"{binary}\t{directory}\t{os.path.relpath(source, directory)}\t{kind}\n")
        os.replace(path + ".new", path)
    ' "$binaries" {{ crates }}
    cargo test "${host[@]}" --no-run
    # `crate test` lines, sorted, of a `cargo test <args> -- --list` over the crates `args` select:
    # each binary's `Running` line names its file, and the build's artifact messages map the file to
    # its crate. Every other line goes to standard error, so that a failed build or runner shows
    # there and stops the recipe with its own message, not as a difference between the lists.
    lists() {
        cargo test "$@" --message-format=json-render-diagnostics -- --list 2>&1 \
            | python3 -c '
    import json, os, re, sys
    crate_of, crate = {}, None
    for line in sys.stdin:
        line = line.rstrip("\n")
        if line.startswith("{"):
            message = json.loads(line)
            if message.get("reason") == "compiler-artifact" and message.get("executable"):
                crate_of[os.path.basename(message["executable"])] = os.path.basename(
                    os.path.dirname(message["manifest_path"]))
            continue
        running = re.match(r"\s*Running .*\((.*)\)$", line)
        if running:
            crate = crate_of[os.path.basename(running.group(1))]
        elif line.endswith(": test"):
            print(crate, line[: -len(": test")])
        elif line and not re.fullmatch(r"\d+ tests?, \d+ benchmarks?", line):
            print(line, file=sys.stderr)
    ' | sort
    }
    native_lists="$(lists "${host[@]}")"
    browser_lists="$(lists "${browser[@]}" "${packages[@]}")"
    # The names of one crate's tests in those lines; `grep` finding none is not an error.
    tests() { { grep -E "^$1 " || true; } | cut -d ' ' -f 2-; }
    for crate in {{ crates }}; do
        on_native="$(tests "$crate" <<<"$native_lists" | { grep -v 'native_only::' || true; })"
        on_browser="$(tests "$crate" <<<"$browser_lists")"
        if [[ "$on_native" != "$on_browser" ]]; then
            echo "error: $crate's tests on wasm32-unknown-unknown differ from its native ones less native_only::" >&2
            echo "(a test file or module without the \`wasm_bindgen_test as test\` import, or a test compiled out outside a native_only module):" >&2
            diff <(echo "$on_native") <(echo "$on_browser") >&2 || true
            exit 1
        fi
        echo "$crate: $(grep -c . <<<"$on_native") tests on the browser target, as natively less native_only"
        # A `browser_split` filter in none of the crate's test names (its module renamed or gone)
        # would leave the whole library to the last call, and its time with it.
        for split in {{ browser_split }}; do
            if [[ "${split%%=*}" == "$crate" ]] && ! grep -qF -- "${split#*=}" <<<"$on_browser"; then
                echo "error: browser_split's filter ${split#*=} is in none of $crate's test names on the browser target" >&2
                exit 1
            fi
        done
    done

# Run the Criterion benchmarks, e.g. `just bench -- samplers`.
bench *args:
    cargo bench --workspace --no-run {{ args }}
    just _locked cargo bench --workspace {{ args }}

# GENERATOR_VERSION, read from its source in `hyperion-base` (re-exported by the sim) for `--since`.
generator_version := `sed -n 's/^pub const GENERATOR_VERSION: GeneratorVersion = GeneratorVersion::new(\([0-9]*\));$/\1/p' crates/hyperion-base/src/version.rs`

# Run an offline fit into the sim's tables at the current generator version, updating
# crates/hyperion-fit/tables.lock and tables::MANIFEST (plan 15), e.g. `just fit mge`.
fit task *args:
    cargo run --release -p hyperion-fit -- run {{ task }} --since {{ generator_version }} {{ args }}

# Fail if a fitted table is stale, hand-edited, ahead of the generator version or unregistered.
fit-check:
    cargo run -q -p hyperion-fit -- check

# `fit-check` with the `hyperion-fit` binary that the test build just before it made: `_test-build`,
# or smart-ci's of a selection with the crate, which builds the binary for the crate's integration
# tests and puts it at `target/debug/hyperion-fit`. `cargo run -p hyperion-fit` resolves features for
# the crate alone, so after an edit to the sim it built the crate's lib and binary a second time
# (27.9 s at 4 jobs, perf-build.md Q6), and `cargo build --workspace --bin hyperion-fit`, without the
# dev-dependencies, rebuilds them too (1m09s). The same binary, from the same sources.
_fit-check-built:
    "${CARGO_TARGET_DIR:-target}/debug/hyperion-fit" check

# Pinned figures only compare here (`HYPERION_PINS_KEEP`): they are re-pinned by test name, with
# `just repin` below, so that a figure that moved fails here first.
# Regenerate the golden files after a deliberate GENERATOR_VERSION bump.
bless:
    HYPERION_BLESS=1 HYPERION_PINS_KEEP=1 cargo test --workspace

# The figures that tests pin (`hyperion_testkit::pins`, in `crates/*/tests/pins/`) are blessed by
# test name: every test of the workspace with one of the names given (its function's name) runs
# alone, one at a time, at 16 test threads, under `HYPERION_BLESS=1`, its slow tests under the
# slow-test profile; then the keys under those names that no test pins any more are dropped.
# `--check` runs them unblessed and fails on a stale, missing or no longer pinned key, and with no
# names checks every test a pins file names (`tools/repin/repin.py`).
# Re-pin the figures the named tests pin, e.g. `just repin the_census_is_pinned`.
[positional-arguments]
repin *args:
    python3 "{{ justfile_directory() }}/tools/repin/repin.py" "$@"

# Regenerate the TypeScript protocol bindings from the Rust protocol crate.
gen-protocol:
    rm -rf packages/protocol/src/generated
    cargo test -p hyperion-protocol export_bindings

# Fail if the checked-in protocol bindings are stale.
gen-protocol-check: (_gen-protocol-check-for "--workspace")

# Over the workspace's library tests rather than `-p hyperion-protocol`, so that features resolve as
# for the workspace's test build and the build is that one, not a second build of the protocol and
# its dependencies with features of their own (41 s of a cold `ci`, 2026-10-03). Only the protocol's
# tests are named `export_bindings*`. `just smart-ci` gives its test build's selection for the same
# reason: `-p` for each crate it tests, the protocol among them, with their `--workspace` features.
_gen-protocol-check-for packages:
    #!/usr/bin/env bash
    set -euo pipefail
    fresh="$(mktemp -d)"
    trap 'rm -rf "$fresh"' EXIT
    TS_RS_EXPORT_DIR="$fresh" cargo test --quiet {{ packages }} --lib export_bindings
    diff -r "$fresh" packages/protocol/src/generated \
        || { echo "protocol bindings are stale: run 'just gen-protocol'" >&2; exit 1; }

# The procedural generation's flowcharts (`tools/procgen-flowcharts/procgen_flowcharts.py`), drawn by
# Graphviz from `tools/procgen-flowcharts/data/*.toml` after validating them: one chart for each stage
# (galaxy, stars, planets) and the complete pipeline, into `out/procgen-flowcharts/`, which is
# gitignored. `just flowcharts --help` lists the options (charts, formats, detail, output); `--check`
# validates and draws nothing. It runs under uv, in the Python 3.14 of its
# `tools/procgen-flowcharts/pyproject.toml`, which uv fetches where the machine's `python3` is older
# (macOS's lacks `tomllib`), without the project's dev tools (mypy, ruff). Its tests are `uv run
# --project tools/procgen-flowcharts python -B tools/procgen-flowcharts/test_procgen_flowcharts.py`.
# Not part of `ci`.
# Draw the procedural-generation flowcharts, e.g. `just flowcharts --check` or `just flowcharts --format svg,png`.
[positional-arguments]
flowcharts *args:
    @uv run --no-dev --project "{{ justfile_directory() }}/tools/procgen-flowcharts" python -B "{{ justfile_directory() }}/tools/procgen-flowcharts/procgen_flowcharts.py" "$@"

# Build release artifacts.
build: gen-surface
    cargo build --workspace --release
    pnpm build

# `ci` runs what `fmt-check check lint test fit-check gen-protocol-check test-wasm-fast` ran, and
# `cross-clippy`, `doc-check` and smart-ci's own tests, in three phases. First, beside the builds,
# the checks that need no cargo build directory of the worktree (formatting, `tsc`, oxlint, and the
# relaxed-SIMD refusal, the tools' checks and `cross-clippy`, which have target directories of
# their own, and `_smart-ci-test`), their output held until they finish. Second, the cargo steps
# one after another, since they share the build directory's lock: Clippy, which compiles every
# target as `cargo check` would, so `check`'s `cargo check` is not repeated; rustdoc
# (`doc-check`), on the dependencies' metadata Clippy built, here rather than beside the builds,
# where it waited on their lock (16 s of a 19 s Clippy, 2026-10-19) and then held up the next of
# them for its own run; the bindings' check, before any test can rewrite the bindings it compares;
# then every test build, the fitted tables' check right after the native one, whose `hyperion-fit`
# binary it runs. Beside both, vitest, as a job of its own at 4 workers in its capped scope, which
# takes no lock (decision-test-coverage.md R1), its output held too. Third, one hold of the
# heavy-test lock for all the Rust suites, rather than three turns in the queue behind other
# worktrees. `smart-ci` runs these same steps, fewer of them and narrower, and `_smart-ci-test`
# fails if this recipe runs a step, or a step runs a command, that smart-ci does not know
# (`CI_STEPS` in `tools/smart-ci/smart_ci.py`).
# The gate before a commit: everything but the slow tests, with the fast suites on WebAssembly.
ci: gen-surface (_wasm-preflight "wasip1" "browser")
    #!/usr/bin/env bash
    set -euo pipefail
    cd "{{ justfile_directory() }}"
    side_log="$(mktemp)"
    vitest_log="$(mktemp)"
    trap 'rm -f "$side_log" "$vitest_log"' EXIT
    just fmt-check _typecheck-ts _oxlint _relaxed-simd-refused gpu-replay-check meshbuild-check cross-clippy _smart-ci-test >"$side_log" 2>&1 &
    side=$!
    just _vitest-all >"$vitest_log" 2>&1 &
    vitest=$!
    status=0
    just _clippy doc-check _browser-clippy gen-protocol-check _test-build _fit-check-built _wasm-fast-build _ecs-build || status=$?
    side_status=0
    wait "$side" || side_status=$?
    vitest_status=0
    wait "$vitest" || vitest_status=$?
    cat "$side_log" "$vitest_log"
    if [[ "$status" -ne 0 || "$side_status" -ne 0 || "$vitest_status" -ne 0 ]]; then
        echo "error: ci failed before the locked suites (builds, rustdoc and Rust checks: exit $status; formatting, TypeScript, the relaxed-SIMD refusal, gpu-replay, meshbuild, cross-clippy and smart-ci's tests: exit $side_status; vitest: exit $vitest_status)" >&2
        exit 1
    fi
    just _locked just _test-run _wasm-fast-run _ecs-run

# `just smart-ci [BASE] [--plan] [--dependents] [--all-tests] [--explain]` (`tools/smart-ci/smart_ci.py`;
# `--help` for the rules). The change is every path that differs between the merge-base of HEAD and
# BASE (by default `rendering-and-planets`, the integration branch) and the working tree, untracked
# files included, so it works before a commit as well as after; `A...B` plans the commits of B since
# its merge-base with A, with `--plan`. Each path runs the checks that read it, through `ci`'s own
# steps above, scoped and in `ci`'s order: a TypeScript-free change skips every TypeScript check; a
# change to a crate's code runs that crate's rustfmt and Clippy (native, wasm32 where `ci` runs it,
# and the other platforms' for a crate with code that differs between them: the server, and any other
# its guard finds), with the features `ci` gives it, its rustdoc (`doc-check`'s, with the features
# `cargo doc --workspace` gives it; a Markdown file that the crate's root includes as its docs runs
# it too), and the tests that reach the changed code, in any crate, through the code's graph
# (`tools/smart-ci/rust_graph.py`): nextest and wasip1 test by test, through the filters above,
# doctests by file, the browser suites by crate; a TypeScript source the vitest files whose imports
# reach it, outside the lock as `ci` runs them. The protocol crate adds the bindings' check and the
# TypeScript side, the surface module's sources `gen-surface` and the vitest files that import it,
# Markdown Prettier alone, and shaders, the engine and the smoke harness `just test-render`'s steps,
# its run in the suites' hold of the heavy-test lock. A path no rule knows, and the inputs of the
# whole workspace (this justfile, Cargo.toml, Cargo.lock, pnpm-lock.yaml, rust-toolchain.toml,
# `.cargo/`, `tools/portable/`), run the full `ci`'s phases.
# `--plan` prints the plan, each step with the paths that caused it and the tests chosen, and runs
# nothing; a run prints it first. `--all-tests` runs every test of the changed crates and every
# vitest file, as smart-ci did before the graph. `--dependents` adds the Clippy and rustdoc of every
# crate that depends on a changed one (and with `--all-tests` their tests); a changed `Cargo.toml`
# always adds their Clippy, rustdoc and tests. `--full` runs the full `ci`'s phases whatever the
# diff (integration's run).
# Run it capped, with `SMART_CI_SLOT` naming the machine's build-slot command where there is one,
# never inside it: smart-ci holds a slot only while it builds. Its suites take the heavy-test lock as
# `ci`'s do, unless they are small by the timings recorded from earlier runs (at most 300 of
# nextest's tests and 300 s), which run capped without it, in a build slot of their own where
# `SMART_CI_SLOT` names the command; `--full` and test-render's run always take it.
# `SMART_CI_PRIORITY=1` (integration's runs, over its unpushed commits or with `--full`) gives any
# plan that takes the lock priority on it, and integration's runs timestamp every recipe line
# (`JUST_TIMESTAMP=true`). A run that passes writes a gate stamp, keyed by the tree it checked
# (untracked files included), under `<git common dir>/smart-ci/stamps/`: the git hooks skip the
# checks it covers when that tree is committed or pushed (`hooks` above; the workspace Clippy and
# bindings' check only when the plan ran the workspace's own, which `--hook-checks` runs in place of
# the changed crates'), and `python3 -I tools/smart-ci/stamp.py check <commit>` says whether a tree has one. A
# failed run writes none.
# The gate a change needs, chosen from its diff: `ci`'s steps, only those the change reaches.
[positional-arguments]
smart-ci *args:
    @SMART_CI_JUST="{{ just_executable() }}" python3 "{{ justfile_directory() }}/tools/smart-ci/smart_ci.py" "$@"

# smart-ci's tests: its rules, path by path, and its agreement with `ci`, which runs it.
_smart-ci-test:
    SMART_CI_JUST="{{ just_executable() }}" python3 -B "{{ justfile_directory() }}/tools/smart-ci/test_smart_ci.py"

# TypeScript's type check; the client's needs the surface module's `.d.ts`, from `gen-surface`.
_typecheck-ts:
    pnpm typecheck

# `ci` plus the slow statistical tests, natively and on WebAssembly: the full gate.
ci-slow: ci test-slow test-wasm-slow test-gpu-replay test-slow-client
