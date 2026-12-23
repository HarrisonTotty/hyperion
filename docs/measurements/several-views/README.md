# Several views results

The recorded runs of plan R07's by-hand checks of several views
([`07-lit-bodies-styles-and-main-screen.md`](../../agent/plans/rendering-and-planets/07-lit-bodies-styles-and-main-screen.md)):
T20, a photorealistic primary and two wireframe instruments in `VIEW`, and T21, an instrument view
in a child window on a second monitor; and plan W05's T8, GPU panels in popouts. R12 folds them
into `docs/measurements/rendering/`.

## For the owner: the runs

Each is one command on a quiet machine: no other agent, lane, build or test running, and the load
average under 1 when it starts (README, "Measurements on a quiet machine"). Commit what a run
writes here.

### R07.T20, on the RTX 3080 and on the UHD 620

```sh
just views-check                  # the RTX 3080: the high setting, a 1920 × 1080 px window
just views-check --setting low    # the UHD 620: the low setting, a 1280 × 720 px window
```

The run takes about four minutes and drives itself; no server is needed. `VIEW` opens on the kept
`PHASE TEST` scene and goes through five phases, each settled for 5 s and then traced, its 20 s
window measured from a second after the trace starts:

1. the photorealistic primary alone;
2. the primary with both instruments open in the wireframe (T20's cockpit); after it the primary's
   stage narrows to 80% and 65% of its width and widens again, a step every 2 s;
3. the primary in the wireframe, with two wireframe instruments;
4. instrument 1 photorealistic beside a wireframe instrument 2;
5. the wireframe primary alone.

Then the cockpit is set up again and a dialog asks whether every view is the right way up.
Checklist:

- [ ] Leave the window alone while the phases run (about three and a half minutes); don't cover
      it, move it or resize it.
- [ ] Watch the resize after phase 2: only the primary changes size; the instruments keep theirs
      and nothing flickers or tears.
- [ ] At the dialog, click each view in turn and hold an arrow key a moment: as a camera turns up
      the bodies move down, and as it turns right they move left, in every view, and nothing is
      upside down or mirrored. Then answer **Yes** or **No** (**Skip** leaves it unanswered). The
      dialog waits three minutes.
- [ ] The run ends with `views check: exit 0`. Commit the two files it names.

On the UHD 620, `--setting low` gives `VIEW` the low setting throughout since R07.T17: the budgets
(one photorealistic view, the photorealistic primary at 30 Hz), the 1280 × 720 window, the sky
and both styles' frames. A low-setting record from before T17, marked provisional with "before
R07.T17 the low setting reaches VIEW's budgets and the window's size only", is to be repeated.

`--hidden` runs the same phases offscreen, with no presentation times and no question;
`--smoke` runs them in 2 s windows, hidden, and writes under `target/views-check/`. Neither is a
T20 result.

### R07.T21, with a second display

Connect a second display and extend the desktop onto it (ideally at another refresh rate than the
first, so that the pacing can tell the two apart), then:

```sh
just child-window-check --seconds 60
```

It opens a window on the primary display and, a moment later, a child window on the second
display; the child is resized after 30 s, closes at 60 s, and the main window draws on for 2 s.
Plan W05's phases come between (its Design note 10): the main window minimizes at 36 s and comes
back at 42 s, and at 48 s a small third view, `moved instrument`, moves from the main window's top
right into the child's. With one display it refuses (exit 2) and opens nothing. Checklist:

- [ ] The child window stands on the second display and draws a green marker in its top left.
- [ ] The main window draws throughout but while minimized, before and after the child closes.
- [ ] The record's `T21 no GPU-process exit` line reads 0: the run is R07's on-screen check of a
      child window under the Vulkan surface (R07's Risks, "Hidden-window resizes restart the GPU
      process").
- [ ] While the main window is minimized, the child draws on: its ground keeps breathing. The
      record's `W05 the child drew on while the opener was minimized` line passes on at least half
      the frames the child's own rate gives in the spell, and `W05 opener restore asked at` reads
      `minimized until then: yes`. Where the window manager ignores the minimize (i3) they read
      `not measured` and `no`, and another machine's run owes the reading.
- [ ] At 48 s the small view leaves the main window and draws in the child's top right; the
      record's `W05 the moved view was released at the move and drew in the child` line passes.
- [ ] The run ends with `child window check: exit 0`. Commit the record it names.

`--hidden` puts an offscreen child on the one display instead, to prove the harness; it writes
under `target/views-check/`.

### W05.T8, GPU panels in popouts, with a second display

One sitting on the RTX 3080 (X11, i3) with a second display, best at another rate. It gives two
records here.

1. `just child-window-check --seconds 60`, with R07.T21's checklist above. i3 ignores the minimize,
   so the spell reads `not measured`; a Mac's run owes it.
2. A built run, its page from `app://hyperion/`, by the checklist below, whose capitals are
   `GPU TEST`'s readouts:

   ```sh
   just gen-surface && pnpm --filter hyperion preview
   ```

- [ ] View > Developer > Toggle Developer Tools; keep the console open.
- [ ] View > Instrument Panels > Debug > `GPU TEST`, then New GPU TEST. Right-click `GPU TEST 2`'s
      tab and choose `POP OUT`. In a terminal run `sleep 3; i3-msg move container to output right`,
      and click the popout before the three seconds are up. Both copies draw the green marker.
- [ ] Each copy: `DISPLAY` names its window's display, `INTERVAL MEDIAN` and `WINDOW PERIOD` read
      its `DISPLAY PERIOD`, and `PACING` reads `PACED`. `NOT PACED` on the popout is a finding.
- [ ] Note `GPU TEST 2`'s `VIEW`, and drag its tab between the windows ten times: `VIEW` rises by
      one a move, `RELEASED` reads `MOVE`, and the console shows no
      `the GPU device raised an uncaptured error`.
- [ ] Close the popout with `$mod+Shift+q`: `GPU TEST 2` docks back and draws. Pop it out again
      and close it by File > Close Window: the same.
- [ ] Pop it out once more and drag `TEST PATTERN`'s tab into it. Switch the main display to an
      empty workspace (say `$mod+9`): `GPU TEST 2` draws on, no readout marked stale (`S`).
      Resize the popout (`$mod+r`, then the arrows): `CANVAS` follows. Click `TEST PATTERN`'s tab
      and back: `GPU TEST 2` shows drawn at once.
- [ ] Write the record on this template (X11 gives every display one scale, so its last line
      waits for a Mac) and commit it with the child window's. Enter each run's verdicts as one
      line under plan W05's Risks, and T21's in R07's.

```text
# GPU panels in popouts (W05.T8): <machine>, <date>

- Machine: <CPU>, <GPU and driver>, <OS>; Electron <version>, Chromium <version>
- Displays: <label>, <rate> Hz, scale <n>, for each, as GPU TEST reads them

- One engine in two windows (GPU TEST and GPU TEST 2 drawing at once): <pass or fail>
- Each paced by its own display: <each copy's p50 and p95 against its display's period>
- Ten moves: <generation before and after>; uncaptured GPU errors: <count>
- Closed by the title bar, then by File > Close Window: <docked back and drawing, each>
- Main window minimized: <drew on>, <followed a resize>, <showed at once on a tab switch>
- At a display of another scale: <ratio before and after>, <the marker sharp>
```

## Files

A T20 run is two files, written by the client's main process (`apps/hyperion/src/main/
viewsCheckResults.ts`):

- `<date>-<machine>-<setting>.json`: the results file, schema `hyperion.views-check.results`,
  version 1, a few tens of kilobytes. A second run of the same day, machine and setting gets `-2`,
  and so on; a smoke run's name ends `-smoke`.
- `<date>-<machine>-<setting>.md`: its summary: T20's checks with their verdicts, the phases, the
  views, and the by-eye items.

A T21 run writes `<date>-<machine>-child-window.md` (`-hidden` for the hidden variant): the
machine, the displays, then every check of the harness with its figures, the GPU process's exits
among them. `<machine>` is the host name,
lower-cased, with anything but `a`–`z`, `0`–`9` and `-` dropped. The PNG of each phase's last
frame goes to `target/views-check/captures-<time>/` and is never committed.

A W05.T8 built run's record, `<date>-<machine>-gpu-panels.md`, is written by hand on the template
above, `<machine>` named as T21's is.

## What a T20 results file holds

Every figure is `{ "value": …, "reason": null }`, or `{ "value": null, "reason": "…" }` with the
reason it is missing, as the descent spike's are.

| Part                         | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `run`                        | The machine (CPU, threads, memory, governor, load average at the start, Chromium's GPU and driver), the versions, the platform and launch mode, the setting, every switch applied, whether the window was shown, its size, the device-pixel ratio, the pass timer, the display's rate and vsync period, the captures' directory, and whether the run is provisional                                                                       |
| `phases`                     | Per phase: whether it held its configuration, the primary's rate and T, each view's style, canvas, draws, GPU time and submission time a draw, its passes' labels and its scene target's scale; the intervals between animation frames, between the primary's draws and between presentations; the main thread's and the GPU's time a frame; the GPU process's time a frame and its copy slices; Design note 21's frame and headroom rows |
| `findings.rightWayUp`        | The person's answer at the dialog                                                                                                                                                                                                                                                                                                                                                                                                         |
| `findings.copies`            | The views' passes named as copies (none is the pass), and the GPU process's copy slices a frame by phase                                                                                                                                                                                                                                                                                                                                  |
| `findings.resize`            | Every texture made or destroyed during the resize, by the view it belongs to, and each view's canvas at each step: the pass is the primary's attachments made again and none of the instruments'                                                                                                                                                                                                                                          |
| `findings.frameTime`         | T20's cockpit against Design note 21: the low setting's 33 ms on the UHD 620                                                                                                                                                                                                                                                                                                                                                              |
| `findings.lowCases`          | The two wireframe-primary phases against Design note 21 at 60 Hz, with what a miss does (T20; decision-r07-t18, items 4 and 5)                                                                                                                                                                                                                                                                                                            |
| `findings.perCanvasOverhead` | Per pair of phases (a primary alone, then with the two instruments): the GPU process's main-thread time a primary draw, without and with, and the difference per canvas; the instruments' own GPU time a draw beside it; and the larger pair's figure, an upper bound, against the client's `PER_CANVAS_OVERHEAD_MS` (0.3 ms, provisional)                                                                                                |
| `findings.passTimer`         | The pass timer's console warnings ("dropping some", "not timed") and the resolves it dropped: none is the pass                                                                                                                                                                                                                                                                                                                            |
| `findings.faults`            | The engine's faults and the GPU process's exits                                                                                                                                                                                                                                                                                                                                                                                           |

How the figures are read:

- **T** is the display's vsync period from its refresh rate (`Display.displayFrequency`), or twice
  it for a photorealistic primary on the low setting, which draws at 30 Hz. The 95th-percentile
  row is T + 1 ms at 60 Hz and 35 ms at 30 Hz (R05 Design note 21). A hidden run has no window, so
  T and the presentation figures are missing with "no window shown".
- **The pass timer** is lifted to `full` by the client's `--hyperion-gpu-timing` switch, which a
  check launch applies on the Vulkan path; elsewhere it may be `quantized` or `absent`, and then
  the GPU rows say so.
- **The windows:** every trace figure is clipped to the phase's measured window, which the page
  marks with a `performance.measure` span, so the trace's figures and the page's frames cover one
  span; the trace records R05's five categories for timed runs, without `gpu`.
- **The primary** fills `VIEW`'s stage beside its side columns, not the whole window: the record
  gives every canvas's size. The window asks for its size in device pixels; a tiling window
  manager may give it its tile instead, and the record reads the size it ended at.
- **The per-canvas overhead** is an upper bound: the GPU process's main-thread time a primary draw
  that each canvas adds, the decoding of the instruments' own commands as well as their
  presentation, which the pass timer cannot see. Which figure replaces `PER_CANVAS_OVERHEAD_MS` is
  the owner's ruling (R07's Risks, "Deviations in the T20 and T21 harnesses").
- **A quiet machine:** a run started with the load average at or above 1, a hidden run and a
  smoke run are marked provisional, and none of them is a T20 result (a low-setting run was too,
  until R07.T17).
