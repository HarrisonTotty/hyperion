#!/usr/bin/env bash
# The headless smoke harness's runner (R01.T9, Design note 17), called by `just test-render` under
# the heavy-test lock after a build. It runs the built harness on SwiftShader with no display, once
# per part of the page and variant: the parts one after the other, the variants of a part at once.
# It exits with the code of the first run, in part and then variant order, that does not exit 0: 1
# a property failed or a request went out, 2 a setup error (no adapter), 3 the watchdog.
#
#   testRender.sh [--variant=NAME]... [--part=N|twins|scatter|ladder|casters|reverse|decoration]...
#                 [--setting=high|low]...
#                 [--fixture=broken-wgsl|external-fetch] [--drop-adapter-switches] [--captures=DIR]
#                 [--geometry=FIELD=VALUE[,...]]
#
# The page's groups are in thirty-four parts, 1 to 34 (`src/renderer/src/smoke/page.ts`), each a run
# of its own under its own watchdog, the harness's hang detector (perf-smoke, 2026-10-13): parts 2
# to 6, 8 to 14 and 30 hold the atmosphere's CPU-twin groups (2 R08.T6.b but its four absorbers, 3
# R08.T6.g and R08.T14.c's thick read on a Saturn-class figure, 4 R08.T8.b's far limb, 5 R08.T6.f's
# Saturn-class figure and R08.T6.i, 6 R08.T6.b's four absorbers, 8 R08.T6.f's Earth and
# R07.T8.e–f's cell pass, 9 R08.T8.a's march band, R08.T11.e's giant, R08.T18.a's thermal
# emission and R08.T16.b's disc air, 10 R08.T7 and R08.T8.e's
# slot layers on its binary, 11 R08.T9.b's two and R08.T8.c's far limb's footprint, 12 R08.T11.b's
# face count, which took part 8 to its watchdog, and R08.T11.e's Earth, 13 R08.T14.c's thick read,
# its kernels' catalogue, its Earth, R08.T14.f's correction alone on Earth and its specialised march, which would have taken parts 9, 11
# and 12 to some 160 to 166 s at their slowest gates, 2026-10-27), 14 R08.T15.a.2's deck, its
# marches' catalogue and its twins (2026-10-30), 30 R08.T18.b's thermal forms against their twins
# and R08.T11's (T) row (2026-11-14), part 4 also R05.T12.e's marches
# and part 6 R05.T12.c's frames, each first, part 7 R10's terrain groups but R10.T16's frame and
# shared pass, part 15 that frame's relief and R14's levers' frames on it, part 20 its surfaces on
# the datum and its symbology, part 21 the shared pass, part 16 R14.T3.c's ground under a grounded
# craft, part 17 R08.T8.d's packed far
# limb's kernels and their general forms' check, part 18 R14.T2's frame by the visibility buffer,
# part 19 its frame under the high setting's cascades, part 22 part 15's ridge by the visibility
# buffer with the two-pass occlusion, part 23 R14.T2's frames by the visibility buffer through the
# renderer, part 24 plan R07's packed disc cells' kernels, part 25 plan R11's decoration library
# against its reference, its kernels' catalogue and the generated detail sets, part 26 plan R11's
# clouds (R11.T7.b), part 27 plan R11's far ocean (R11.T8.b), part 28 plan R11's stills (R11.T10),
# part 29 plan R14's instance path (R14.T5.d), part 31 plan R11's stills of terrain, at a size and
# tiled (R11.T10.e; part 28 took 222 s of its 360 s alone on a pod with them, 2026-11-18), part 32
# plan R11's ring slab (R11.T9.c), part 33 plan R11's authoritative rocks (R11.T4, with R14.T5.c),
# part 34 their frame by the visibility buffer (R14.T5.e), and part 1 every other group.
# SwiftShader's GPU process and the twins together took some 940 CPU-seconds for the two variants
# (measured 2026-10-13), so on a machine busy with other work, with about 4 cores left to the
# smoke, a run of the whole page outlasted the 180 s watchdog however its work overlapped. Three
# parts left the third 140 s once R08.T7 had joined it (load 3 to 9), so there were four; four
# left three of them 124 to 155 s once R08.T6.f's slices had joined them (load about 7), so there
# are five, each about a fifth of the page; R08.T9.b's surface lighting took a sixth of its own,
# and R10's terrain groups a seventh once R10.T9.b's cascades took the sixth to 163 s at a load of
# 2 (2026-10-21). R08.T8.c's footprints, whose nodes the twins and SwiftShader march on every limb
# from above the top, took part 4 past its 180 s watchdog and parts 2, 3, 5 and 6 to 149 to 159 s
# (2026-10-22), so there are nine: R08.T6.i, R08.T6.f's Earth, R08.T8.a's march band and R08.T7
# moved to parts 5, 8 and 9, and R08.T8.c's footprint took part 8, every part about 130 s at most
# at those figures but part 2, R08.T6.b's alone at 149 s. R08.T8.e's slot layers took part 2 past
# the watchdog (175 s at 100bee27's gate), so R08.T6.b's four absorbers moved to part 6 and
# R08.T9.b's Saturn-class figure to part 2: 140 s and 122 to 124 s at a load of 7 to 12
# (2026-10-23); with R08.T8.e's slot-layer texel checks part 2 holds 141 s, part 6 133 to 137 and
# part 9 158 to 160 at a load of 7 to 14, and with R08.T7's binary's in part 1 instead part 9
# held 152 to 154 s and part 1 122 to 123 at a load of 8 to 11; no group of part 9 fitted another
# part whole, so there are ten, R08.T7 and the binary's slot layers in part 10 (part 9 88 s and part
# 10 98 s on the whole render at a load of median 14, each part's start 1 to 7 s); and part 8 stood
# at 151 to 153 s, so there are eleven, R08.T8.c's footprint in part 11 (51 s; part 8 93 s). The
# whole render took 1,281 s at a load of median 14, its longest parts 6 (154 s) and 2 (149 s); the
# two parts' starts and their twins set up again cost it about 30 s (2026-10-23).
# R14 took part 7 to 242 s of its 360 s on a pod, so R10.T16's frame took part 15 (2026-11-02);
# R14.T3.c's grounded craft took part 15 to 262 s, so it took part 16 (2026-11-03). R08.T8.d's
# packed far limb's catalogue and frames took some 170 s on a pod, so they took part 17 (2026-11-03).
# Part 15 stood at 317 s of its 360 s on a pod, so R14.T2's frame by the visibility buffer took
# part 18, and part 7 at 293 s, so its frame under the cascades took part 19 (2026-11-05).
# Part 15 still stood at 347 s and part 7 at 323 s of their 360 s on a pod, so the frame's
# symbology took part 20 (about 180 s of part 15) and R10.T16's shared pass (157 s) part 21
# (2026-11-06).
# The ridge by the visibility buffer with the occlusion, which compiles the shading's forms, took
# part 22; parts 18 and 22 stood at 272 s and 239 s, so the frames through the renderer took part 23
# (2026-11-05; their lane's parts 20 and 21, renumbered when both lanes landed).
# Plan R07's packed disc cells' kernels and their twins (some 63 s on a pod) took parts 9, 16 and
# 17 past their watchdogs under a pod's load, so they took part 24 (2026-11-05; their lane's part
# 20, renumbered when both lanes landed). Plan R11's decoration library took part 25 and its clouds
# part 26, each alone (2026-11-13). Plan R11's far ocean (R11.T8.b) took part 27, its own.
# Part 12 stood at 324 to 336 s of its 360 s under a pod's load, and ended two gates on its watchdog
# with no check failing, so R08.T18.b's thermal forms, their twins and R08.T11's (T) row took part
# 30 (2026-11-14; parts 28 and 29 then other lanes'). Alone on a pod (48 vCPU), part 12 took 274 s
# before and 110 s after, and part 30 197 s, (T)'s row 124 s of it (95 s beside part 12's shared
# read).
# Plan R07's airless twins (perf-bodies-pass: their catalogue and the checks that the bodies and
# the lit terrain drawn by them draw their modules' bytes) took a part of their own, 150 s on a pod;
# with the twins compiled beside its groups part 10 went past its watchdog (346 s of 360 at BASE
# alone, at a pod's load of 36 to 49), so R10.T16.g's datum group moved to part 24, after plan R07's
# packed cells: part 10 then held 251 s, part 24 218 s and the twins' part 143 s (2026-11-19). Their
# part is the named part `twins` below, as the ladder's is, not a number.
# Plan R11's still mount, its job's small still of flat colours and its PNG round trip through the
# harness's main process took part 28, alone, some 2 s on a pod (2026-11-14; parts 25 to 27 are
# other lanes').
# Plan R14's instance path (R14.T5.d: its kernels' catalogue, the instance cull against its twin over
# 10⁶ instances and their frame, and the instances above the cluster cull) took part 29, alone
# (2026-11-13; parts 25 to 28 are the lanes' beside it).
# Plan R07's lean forms of the lit bodies (perf-bodies-pass-2: their catalogue and the check of
# their bytes) joined part 29 after the instance path, 192 s of its 360 s with their emissive check
# (2026-11-26); on a pod shared with other tenants part 29 then ran 334 s alone at BASE, so
# perf-bodies-pass-3 spread the lean checks over the light parts: the lean forms' catalogue and
# their check at 80° in part 29, at 120° with the other cuts' airless twins in part 33, the other
# cuts' forms and the screen path's resolves in part 26, their table-only twins and the ringed
# bodies of the other cuts in part 25, and the emissive check and the lone bodies of the other cuts
# in part 27 after the ocean's, each part 180 to 221 s at a load of 32 to 40.
# Plan R11's ring slab (R11.T9.c: its two materials' catalogue, its frames on both settings against
# their twin and R02's ellipses, and its forms drawn alone) took part 32, alone, as R11's others
# took theirs (2026-11-18): in part 1 it took 12 to 22 s, part 1 then 268 s of its 360 s on a pod.
# Its captures are part 1's, with the others.
# --part=N runs that part alone (every part by default). --part=casters runs the named part of plan
# R14's rocks cast into the cascades (R14.T6.c), which streams a high pass and a low one of its own
# about a grounded craft; it is named rather than numbered so that the lanes landing beside it,
# which add numbered parts, take none of the same number. It runs after the numbered parts when no
# part is asked for (2026-11-25). --part=reverse runs the free camera's reverse over the lit terrain
# (fix-black-edges-reverse; `src/renderer/src/smoke/reverse.ts`) and through the live pass over
# steep ground below the datum (fix-seam-pinholes; `reverseGround.ts`), named as the casters' is,
# after them: some 150 s alone on a pod (48 vCPU), 120 s of it the live pass's (2026-12-02).
# --part=decoration runs the named part of plan R11's decoration on the terrain (R11.T2.b;
# `src/renderer/src/smoke/decoration.ts` and `terrainFrame.ts`): its decorated forms', their twins'
# and its hook's twin's catalogue, the hook against its reference, and a decorated pass over a
# generated world with its sets, drawn against itself with decoration withheld, by the plain forms
# and by its airless twins, about 130 s on a pod; named for the same reason, it runs after reverse
# when no part is asked for (2026-11-26).
#
# --part=twins runs plan R07's airless twins (perf-bodies-pass; `src/renderer/src/smoke/cellPass.ts`,
# `litTerrain.ts` and `airlessPasses.ts`): their catalogue, and the checks that the lit modules drawn
# by them (the bodies, the lit terrain and its cloudy forms, the clouds and the seas) draw their
# modules' bytes on an airless body, a run per variant as a numbered part's; the rocks' twins are
# checked in their own frames, part 34's, and the pebbles' in the scatter part's. It runs after the
# numbered parts, before the scatter and the ladder, when no part is asked for.
#
# --part=scatter runs plan R11's decorative scatter (R11.T6.a–b; `src/renderer/src/smoke/scatter.ts`),
# a part of its own by name, as the ladder is, rather than a number (it landed beside the rocks'
# parts 33 and 34, its lane's part 31 being the stills'): its kernels' and materials' catalogue, its
# cull against its twin, its placement against its twin over the Moon-like fixture's finest patches
# on both vertex paths, and the scatter through a lit pass at the surface, drawn again by its airless
# twins, each variant side by side, about 150 s on a pod. It runs after the parts and the twins,
# before the ladder, when no part is asked for.
#
# --part=ladder runs plan R12's ladder (R12.T7.a; `src/renderer/src/smoke/ladder.ts`): once per
# quality setting and variant, side by side, each run making and drawing what its setting makes, so
# that a setting left to rot fails the render. It runs after the parts when no part is asked for;
# --setting=NAME runs it at that setting alone (both by default).
#
# --captures=DIR also renders the capture frames (R05.T12.c's atmosphere comparison, R08.T8.b's
# ascent, R05.T11.c's terrain, R05.T13.b's spike, R07.T9's occultation, R07.T10.c's eclipse scene)
# and saves them in DIR as PNGs, each named for its variant; they are part 1's, and they scale part
# 1's watchdog (`src/smoke/result.ts`'s `smokeWatchdogMs`): it gains `CAPTURES_WATCHDOG_MS`, and
# part 1's outer limit below gains the same `captures_allowance_s` (each times the scale below), so
# that it stays 120 s over the watchdog. Alone the captures overran part 1's 180 s (2026-10-21).
#
# HYPERION_SMOKE_WATCHDOG_SCALE=k (1 to `scale_max` below; 1 when unset or empty) stretches every
# watchdog k times, and the outer limits below with it, for a machine much slower than the
# development one (`src/smoke/result.ts`'s `SMOKE_WATCHDOG_SCALE_MAX`); a run with k ≠ 1 says so on
# its first line.
#
# --geometry=FIELD=VALUE[,...] draws the page's lit terrain passes with those fields of their geometry
# over their setting's (plan R14, Design note 17; clusterPath=false is the way back), said on the
# run's first line; the checks that draw a frame both ways set each side's themselves.
#
# --drop-adapter-switches removes only `--enable-unsafe-webgpu` and `--use-webgpu-adapter`, keeping
# the headless Ozone, ANGLE and Vulkan switches, so that Electron starts and finds no adapter.
#
# A variant keeps 1.4 to 2.3 cores busy, so a part's variants run side by side rather than one after
# another (perf-ts.md, Q2; 141 s for both against about 230 s, measured 2026-10-10). Each run's
# output goes to a log of its own, and the logs are printed whole in order once every run has ended,
# each with the time from its part's start to its own end; the exit code is the one the runs gave
# one after another, except that a later run is no longer skipped after a failure.
#
# Each run gets a fresh `--user-data-dir`, removed afterwards, so that a run killed part-way leaves
# no profile, lock or cache for the next, and none is shared between runs; it does not reach the
# session's D-Bus. Electron runs in a process group of its own under a `timeout`, and every group
# is killed when the script ends for any reason. `setsid` and `timeout` are util-linux's and
# coreutils', or on macOS the justfile's `tools/portable` stand-ins. It runs on bash 3.2 (macOS's):
# an array that may be empty is expanded as `${a[@]+"${a[@]}"}`, and there is no `wait -n`.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
electron="$here/node_modules/.bin/electron"

adapter_switches=(--enable-unsafe-webgpu --use-webgpu-adapter=swiftshader)
headless_switches=(--ozone-platform=headless --use-angle=swiftshader --enable-features=Vulkan --use-vulkan=swiftshader)
# Chromium's GPU watchdog, off, as `viewsCheck.sh`'s software mode has it (its note: the watchdog
# took SwiftShader's long frames for a hung GPU and ended its process, exit_code=512). It so ended
# parts of at least 11 gates from 2026-10-21, one of them on a BASE (research-leans-46); a part that
# hangs now waits for its own watchdog. An array of its own, so that `--drop-adapter-switches`
# keeps it and the two lists `viewsCheckScript.test.ts` holds equal to `viewsCheck.sh`'s stay so.
gpu_watchdog_switches=(--disable-gpu-watchdog)

variants=()
parts=()
twins=0
ladder=0
scatter=0
settings=()
fixture=none
captures=()
geometry=()
for arg in "$@"; do
    case "$arg" in
        --variant=*) variants+=("${arg#--variant=}") ;;
        --part=[1-9] | --part=1[0-9] | --part=2[0-9] | --part=3[0-4]) parts+=("${arg#--part=}") ;;
        --part=twins) twins=1 ;;
        --part=ladder) ladder=1 ;;
        --part=casters) parts+=(casters) ;;
        --part=reverse) parts+=(reverse) ;;
        --part=decoration) parts+=(decoration) ;;
        --part=scatter) scatter=1 ;;
        --setting=high | --setting=low) settings+=("${arg#--setting=}") ;;
        --fixture=*) fixture="${arg#--fixture=}" ;;
        --drop-adapter-switches) adapter_switches=() ;;
        --captures=*) captures=("--smoke-captures=${arg#--captures=}") ;;
        --geometry=*) geometry=("--smoke-geometry=${arg#--geometry=}") ;;
        *) echo "testRender.sh: unknown argument $arg" >&2; exit 2 ;;
    esac
done
if [[ ${#variants[@]} -eq 0 ]]; then
    variants=(default no-subgroups)
fi
if [[ ${#parts[@]} -eq 0 && $twins -eq 0 && $scatter -eq 0 && $ladder -eq 0 ]]; then
    parts=(1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29 30 31 32 33 34)
    twins=1
    scatter=1
    ladder=1
    parts+=(casters reverse decoration)
fi
if [[ ${#settings[@]} -eq 0 ]]; then
    settings=(high low)
fi
# The units run one after the other: each part's variants side by side, the twins' and then the
# scatter's as a part's, then the ladder's settings and variants side by side.
units=(${parts[@]+"${parts[@]}"})
if [[ $twins -eq 1 ]]; then
    units+=(twins)
fi
if [[ $scatter -eq 1 ]]; then
    units+=(scatter)
fi
if [[ $ladder -eq 1 ]]; then
    units+=(ladder)
fi

# Each run's outer limit, s: 120 s (`outer_margin_s`) over its watchdog (`src/smoke/result.ts`'s
# `SMOKE_WATCHDOG_BASE_MS`, 180 s), and over part 1's with the captures, which gains
# `CAPTURES_WATCHDOG_MS` (`result.test.ts` holds the allowance equal to it), and over the named part
# reverse's, whose watchdog is `REVERSE_WATCHDOG_MS` (`reverse_watchdog_s`; R10.T10.c: some 150 s
# alone and 215 s beside its other variant on a pod since fix-seam-pinholes, 2026-12-02). The
# scale stretches the watchdog's share of each limit and leaves the margin as it is.
outer_limit_s=300
captures_allowance_s=2400
reverse_watchdog_s=720
outer_margin_s=120

# The watchdogs' scale, and its largest (`src/smoke/result.ts`'s `SMOKE_WATCHDOG_SCALE_MAX`).
scale_max=4
scale="${HYPERION_SMOKE_WATCHDOG_SCALE:-1}"
case "$scale" in
    [1-${scale_max}]) ;;
    *) echo "testRender.sh: HYPERION_SMOKE_WATCHDOG_SCALE must be a whole number from 1 to $scale_max, not '$scale'" >&2; exit 2 ;;
esac
if [[ "$scale" != 1 ]]; then
    echo "testRender.sh: every watchdog stretched $scale times (HYPERION_SMOKE_WATCHDOG_SCALE)"
fi
if [[ ${#geometry[@]} -gt 0 ]]; then
    echo "testRender.sh: the lit terrain's geometry ${geometry[0]#--smoke-geometry=} over each setting's"
fi

# Milliseconds since the epoch: GNU date's `%3N`, or Perl's clock where date has no `%N` (macOS).
now_ms() {
    local now
    now="$(date +%s%3N 2>/dev/null || true)"
    if [[ -z "$now" || "$now" == *[!0-9]* ]]; then
        now="$(perl -MTime::HiRes=time -e 'printf "%d\n", time * 1000')"
    fi
    echo "$now"
}

# Per run, by its index (part by part, each part's variants in order, the ladder's by setting): its
# part, its variant, its setting (the ladder's, else empty), its profile and its process group until
# it has ended, then its exit code and how long it took from its part's start. An ended run's group
# and profile are gone and are cleared, so that the cleanup never kills a group that has since
# taken the same ID.
run_parts=()
run_variants=()
run_settings=()
profiles=()
groups=()
statuses=()
took=()
logs=""
printed=0
# A run cut short (an interrupt, or an outer timeout) still shows what its runs had written, on
# stderr, before their logs go.
cleanup() {
    local each i
    for each in ${groups[@]+"${groups[@]}"}; do
        if [[ -n "$each" ]]; then
            kill -KILL -- "-$each" 2>/dev/null || true
        fi
    done
    for each in ${profiles[@]+"${profiles[@]}"}; do
        if [[ -n "$each" ]]; then
            rm -rf -- "$each"
        fi
    done
    if [[ -n "$logs" ]]; then
        if [[ $printed -eq 0 ]]; then
            for i in ${run_parts[@]+"${!run_parts[@]}"}; do
                if [[ -f "$logs/$i.log" ]]; then
                    echo "== smoke run cut short: variant ${run_variants[i]}, part ${run_parts[i]}$(setting_words "$i"), fixture $fixture" >&2
                    cat "$logs/$i.log" >&2 || true
                fi
            done
        fi
        rm -rf -- "$logs"
    fi
}
trap cleanup EXIT

# The run's setting in its header, `, setting NAME`, for a ladder's run; nothing for a part's.
setting_words() {
    if [[ -n "${run_settings[$1]:-}" ]]; then
        echo ", setting ${run_settings[$1]}"
    fi
}
trap 'exit 130' INT
trap 'exit 143' TERM

# Electron's package fetches its binary the first time it is asked for it (`require("electron")`),
# which runs started at once would each try, and all but one fail (seen in a fresh worktree,
# 2026-10-11): it is asked for here first, alone. A binary already fetched is only looked up.
if ! (cd "$here" && node -e 'require("electron")' >&2); then
    echo "testRender.sh: Electron's binary is missing and could not be fetched" >&2
    exit 2
fi

logs="$(mktemp -d "${TMPDIR:-/tmp}/hyperion-smoke-logs.XXXXXX")"
for part in "${units[@]}"; do
    start=$(now_ms)
    first=${#run_parts[@]}
    limit_s=$(( (outer_limit_s - outer_margin_s) * scale + outer_margin_s ))
    if [[ ${#captures[@]} -gt 0 && "$part" == 1 ]]; then
        limit_s=$((limit_s + captures_allowance_s * scale))
    fi
    if [[ "$part" == reverse ]]; then
        limit_s=$(( reverse_watchdog_s * scale + outer_margin_s ))
    fi
    if [[ "$part" == ladder ]]; then
        unit_settings=("${settings[@]}")
    else
        unit_settings=("")
    fi
    for setting in "${unit_settings[@]}"; do
        for variant in "${variants[@]}"; do
            i=${#run_parts[@]}
            run_parts[i]=$part
            run_variants[i]=$variant
            run_settings[i]=$setting
            setting_args=()
            if [[ -n "$setting" ]]; then
                setting_args=("--smoke-setting=$setting")
            fi
            profiles[i]="$(mktemp -d "${TMPDIR:-/tmp}/hyperion-smoke.XXXXXX")"
            env -u DISPLAY -u WAYLAND_DISPLAY DBUS_SESSION_BUS_ADDRESS=unix:path=/nonexistent \
                setsid timeout --kill-after=10 "$limit_s" "$electron" \
                ${adapter_switches[@]+"${adapter_switches[@]}"} "${headless_switches[@]}" \
                "${gpu_watchdog_switches[@]}" \
                "--user-data-dir=${profiles[i]}" "$here/out/main/smoke.js" --smoke-variant="$variant" \
                --smoke-part="$part" ${setting_args[@]+"${setting_args[@]}"} --smoke-fixture="$fixture" \
                --smoke-watchdog-scale="$scale" \
                ${captures[@]+"${captures[@]}"} ${geometry[@]+"${geometry[@]}"} \
                >"$logs/$i.log" 2>&1 &
            groups[i]=$!
        done
    done

    # Each run's end, seen within a fifth of a second: the shell reaps a run as it ends, after which
    # `kill -0` finds no process, and `wait` then gives the code it kept.
    running=$(( ${#run_parts[@]} - first ))
    while [[ $running -gt 0 ]]; do
        for (( i = first; i < ${#run_parts[@]}; i++ )); do
            if [[ -z "${took[i]:-}" ]] && ! kill -0 "${groups[i]}" 2>/dev/null; then
                status=0
                wait "${groups[i]}" || status=$?
                statuses[i]=$status
                took[i]=$(( $(now_ms) - start ))
                kill -KILL -- "-${groups[i]}" 2>/dev/null || true
                groups[i]=""
                rm -rf -- "${profiles[i]}"
                profiles[i]=""
                running=$((running - 1))
            fi
        done
        if [[ $running -gt 0 ]]; then
            sleep 0.2
        fi
    done
done

first_failure=0
for i in "${!run_parts[@]}"; do
    echo "== smoke run: variant ${run_variants[i]}, part ${run_parts[i]}$(setting_words "$i"), fixture $fixture"
    cat "$logs/$i.log"
    echo "== exit ${statuses[i]} after ${took[i]} ms"
    if [[ $first_failure -eq 0 && ${statuses[i]} -ne 0 ]]; then
        first_failure=${statuses[i]}
    fi
done
printed=1
exit "$first_failure"
