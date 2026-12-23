# Plan W05: GPU Panels in Popouts

- **Milestone:** none: step 5 of the brainstorm's
  [Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack).
- **Depends on:** [W02](02-the-dock.md) and [W03](03-popouts-and-the-panel-contract.md) as built;
  rendering R01's engine, and R07.T21's release rule (R01.T13's, as amended) and its harness
  ([R07](../rendering-and-planets/07-lit-bodies-styles-and-main-screen.md), "R07.T21 A child
  window on a second monitor").
- **Brainstorm sections covered,** in
  [the brainstorm](../../brainstorming/startup-and-main-window.md): "GPU panels in a popout",
  whole; `renderer: "always"` under "The dock"; the GPU panel's part of "The panel contract";
  `GPU TEST` under "Where today's displays go"; Decisions 3 and 9 as they bear on GPU panels. It
  carries forward the rendering brainstorm's "Several views in one client".

## Goal

When this plan is done, a panel that draws with the GPU works in any window of the dock. Every GPU
panel, in the main window or a popout, draws through one engine on the opener's one `GPUDevice`,
made when the first such panel is shown. It is mounted with `renderer: "always"` and configures
its canvas at its first visible frame, once; from then on it keeps the canvas configured as a
background tab, never losing its context, and draws nothing there. A move into another window
releases its view under R07.T21's rule and configures a new one on a new canvas in the new
document. Each window's GPU panels draw in that window's own animation frames, at its measured
vsync period and its device-pixel ratio. `GPU TEST`, a development panel, shows all of it. The
child-window check gains a move and a minimized opener, so that one run by the owner on two
displays gives R07.T21's record and this plan's.

## Scope and non-goals

- In scope: the release rule where the client imports it; the dock's one engine; the surface every
  GPU panel draws through; `renderer: "always"` from the registry; a window's display, read from
  main; `GPU TEST`; the child-window check's new phases; the minimized-opener check; the owner's
  runs.
- Not here: a real GPU panel. `VIEW` and the `PLANET VIEWER` stay in the development console, on
  its own device (brainstorm, "Where today's displays go"; W01's Design note 10). Nor a budget
  across panels: each GPU panel keeps its own rate, and the low setting's one photorealistic view
  and a resolution controller across panels come with the first real GPU panel, as `VIEW`'s
  policy does today (`view/budget/viewBudget.ts`). `PER_CANVAS_OVERHEAD_MS` and R07.T20 stay R07's.
- Not here: the main window's `backgroundThrottling: false`, which W03 sets (its Design note 6).
  This plan checks it (Design note 8).

## Provides

```ts
// apps/hyperion/src/renderer/src/view/windowViews.ts (R07.T21's hold, moved and extended)
export type ViewRelease = "close" | "pagehide" | "move" | "unmount";
export type ChildRelease = "close" | "pagehide"; // R07.T21's, moved; `closeRelease` reads it
export interface ClosingWindow {
  /* R07.T21's `ClosingChild`, renamed: `close()` and its `pagehide` listeners */
}
export interface HeldView {
  view(): RenderView | null;
  releasedBy(): ViewRelease | null;
  release(by: "move" | "unmount"): void; // its window stays open; nothing once dropped
}
export interface WindowViews {
  hold(view: RenderView, canvas: Node | null): HeldView; // `null`: the smoke's child, untracked
  closing(): void; // the opener's close of the window, before it: drops every view held
  releaseIn(document: Document, by: ChildRelease): void; // held views whose canvas stands there
  dispose(): void; // stops listening, drops nothing
}
export function windowViewsOf(window: ClosingWindow): WindowViews;
export function holdChildView(child: ClosingWindow, view: RenderView): HeldChildView; // as today
export function isChildRelease(release: ViewRelease): release is ChildRelease;
// lib/vsyncPacing.ts gains R07.T21's `PACING_TOLERANCE` (0.03), moved from the smoke scene.

// apps/hyperion/src/renderer/src/displays/view/useViewEngine.ts (extended)
export function useViewEngine(source?: ViewEngineSource, wanted?: boolean): ViewEngineState;

// apps/hyperion/src/renderer/src/dock/gpu/DockGpuProvider.tsx, with DockGpuContext
export interface DockGpu {
  readonly engine: ViewEngineState; // the dock's one engine
  readonly framePacing: FramePacingName; // the launch's
  demand(): () => void; // a GPU panel's demand; the call returned withdraws it
  viewsIn(window: Window): WindowViews; // made at the window's first view
  closing(window: Window): void; // first in W03's `onWillClosePopoutWindow` handler; and
  // `releaseIn` on every other window's holds, as at each dock document's `pagehide`
  displayAt(box: ScreenBox): Promise<DisplayReading | null>; // `HyperionApi.dock`'s, for panels
}
export function DockGpuProvider(props: DockGpuProviderProps): JSX.Element;
export function useDockEngine(): ViewEngineState; // demands while mounted

// apps/hyperion/src/renderer/src/dock/gpu/panelRenderer.ts
export function panelRenderer(entry: Pick<PanelCatalogueEntry, "draws">): DockviewPanelRenderer;
export function withRegistryRenderers(
  layout: SerializedDockview, // Dockview's own form, as `savedDockview.ts` gives it back
  catalogue: ReadonlyArray<Pick<PanelCatalogueEntry, "id" | "draws">>,
): SerializedDockview;

// apps/hyperion/src/renderer/src/dock/panels/gpu/, under W03's contract lint
export interface GpuFrame {
  readonly nowMs: number; // its window's animation frame (`PanelHost.requestFrame`)
  readonly periodMs: number; // that window's measured vsync period
  readonly sizePx: ViewSize; // the host's size × the host's ratio, rounded
}
export interface GpuViewState {
  readonly generation: number; // views made since mount
  readonly lastRelease: ViewRelease | null;
  readonly window: HostWindow["kind"] | null; // where the held view stands, `null` with none
}
export interface GpuViewStore extends HostValue<GpuViewState> {
  set(state: GpuViewState): void; // the surface's alone
}
export function createGpuViewStore(): GpuViewStore; // GpuSurface.tsx
export interface GpuSurfaceProps {
  readonly host: PanelHost;
  readonly viewName: string; // `PanelProps.instance`
  readonly rateHz: 60 | 30;
  readonly draw: (view: RenderView, frame: GpuFrame) => void;
  readonly state: GpuViewStore; // the panel's, read by `useSyncExternalStore`
}
export function GpuSurface(props: GpuSurfaceProps): JSX.Element;
// maySubmit.ts
export function maySubmit(
  held: HeldView,
  canvas: Node,
  madeIn: Document, // the document its view was made in
  host: HostWindow,
): boolean;

// apps/hyperion/src/preload/api.ts, dockApi.ts; src/main/dock/displayAt.ts and dockIpc.ts
interface DockApi {
  /* W02's and W03's members, then the display holding most of a box (W03's `ScreenBox`, DIP):
     its `label`, `refreshHz` (`Display.displayFrequency`, `null` at 0 Hz) and `scaleFactor` */
  displayAt(box: ScreenBox): Promise<DisplayReading | null>;
}
export function displayReadingOf(display: DisplayLike): DisplayReading;
// The box is parsed from `unknown` by W03's box parser (`parseScreenBox`), consumed, not written.

// apps/hyperion/src/renderer/src/dock/panels/test/ and the catalogue's `gpu-test`
export function GpuTestPanel(props: PanelProps): JSX.Element; // `GPU TEST`
export function gpuTestSceneOf(engine: RenderEngine): GpuTestScene; // one an engine, remade
export function pacingOf(
  readings: Pick<GpuTestReadings, "intervalsMs" | "windowPeriodMs">,
  displayHz: number | null,
  framePacing: FramePacingName, // the dock's, `DockGpu.framePacing`
): PacingReading;
```

## Consumes

- **W01:** `MainWindow`, which holds the window's one `GraphicsStatusProvider` (W01's Design
  note 14); the development console in its own window, on its own device (its Design note 10).
- **W02:** `PANEL_CATALOGUE`, `PanelCatalogueEntry` (`id`, `draws`, `build`, `copies`) and
  `PanelId`; the registry's `Record<PanelId, ComponentType<PanelProps>>` (its Design note 3);
  `PanelProps` (`instance`, `host`); `PanelHost` (`window`, `devicePixelRatio`, `visible`, `size`,
  each a `HostValue`, and `requestFrame`), rebound on `onDidLocationChange` (its Design note 4);
  `DockController`'s `addPanel` calls and its `restore` (its Design note 12), with
  `savedDockview.ts` (W02.T8.b); the `Dock` component; `HyperionApi.dock`, `dockApi.ts` and
  `dockIpc.ts`'s `registerDockHandlers`; `dock/panels/test/`; `fakePanelHost.ts` and
  `secondWindow.ts`.
- **W03:** `ScreenBox`, and W03's box parser (`parseScreenBox`), which its `restoredBox` handler
  uses; the dock's
  `onWillClosePopoutWindow` handler, which runs `closing(window)` before `dock.closePopout(name)`
  (its Design note 7); the main window unthrottled (its Design note 6); every dock document's
  setup, the canvas warm-up among it, and `addDockDocumentSetup` (its Design note 15); the
  contract's lint over `dock/panels/**` (its Design note 16).
- **Rendering:** R01's `RenderEngine`, `ResilientEngine` and `loadRenderEngine`; `useViewEngine`'s
  `ViewEngineSource`, `DEFAULT_ENGINE_SOURCE` and `ViewEngineState`; `FramePacer` on `VsyncClock`;
  `graphicsAnnunciation`; R07.T21's `holdChildView`, `closeRelease` and `just child-window-check`;
  the fakes `fakeViewEngineSource` and `FakeRenderEngine` (with `raiseRestored`).

## Design notes

1. **One engine for the dock, made on demand and kept.** `DockGpuProvider` sits in W02's `Dock`,
   above `DockviewReact`, whose portals carry its context into every window. It makes one engine
   through `useViewEngine` at a GPU panel's first demand (`wanted`, latched true) and keeps it until
   the dock unmounts: a layout with no GPU panel loads no engine chunk and asks no adapter (R01
   Design notes 14 and 24), and no pipeline is built twice. It also hands panels
   `HyperionApi.dock`'s `displayAt`, since panel code reaches no global and a popout has no
   preload. After a device loss `ResilientEngine` re-creates each view on its canvas; every other
   handle is the caller's to make again at `onRestored`.
2. **The release rule, per window.** R07.T21's rule (R01.T13's as-built notes) holds one view in
   one child; a dock window holds several, and releases one while it stays open. So
   `windowViewsOf(window)` holds every view drawn in a window, and a view drops at the first of:
   the opener's close, `closing()`, from `onWillClosePopoutWindow`, which Dockview fires "as
   dockview lets go of a popout window, while that window is still open" for every close it makes
   (a user's it meets on the popout's `beforeunload`); the window's `pagehide`, for a close that
   bypasses Dockview, such as main's destroying it or one Dockview finds only by polling `closed`;
   a move of its panel; an unmount. A window's close or `pagehide` also drops every view held in
   another window whose canvas stands in its document (`releaseIn`), which a pending report (note 3)
   can leave there: `DockGpu` calls it on every other window's holds from `closing` and from a
   `pagehide` listener on each dock document (W03's `addDockDocumentSetup`). Each view is disposed
   of once, and a window's `pagehide` listener goes with its last view. `holdChildView` keeps its
   behaviour on top of it, so R07.T21's scene and tests stand. It narrows its hold's `releasedBy()`
   by `isChildRelease`, and throws on a `move` or an `unmount`, which nothing calls on a child's
   hold: a broken invariant.
3. **A move is a close followed by an open, found by the canvas.** Dockview moves a panel's DOM,
   not its component: an `always` panel's content element is appended to the destination window's
   overlay container (`OverlayRenderContainer.attach`), and since 8.9 detached from the source
   window's (#1762, fixing #1759), while dockview-react's portal into it stays mounted. The canvas
   is so adopted into the new document with its context, of which the WebGPU spec says nothing.
   Dockview reports the move late. A panel's location change waits until no layout mutation is
   open (`deferLocationChange`), `addPopoutGroup` holds one open until its popout has loaded
   (`mutationAsync`), and overlapping mutations report as one. So while any popout opens, a
   startup restore's included, the DOM has moved but `onDidLocationChange`, and the host's rebind
   on it, come only when the last mutation closes, and the old window's frames run in between. The
   surface therefore goes by its canvas, not the event. A held view whose canvas has left the
   document it was made in is released by `move`, found at each frame and at the host's window or
   visibility change. After any release but an unmount the surface renders a new `<canvas>`, keyed
   by its count of releases, in the portal's current document. A view is made, at a frame, only on
   a canvas that stands in the host's document, and is held in that window. The surface never
   reconfigures an adopted canvas, whose `getContext("webgpu")` would hand back the moved context.
4. **`maySubmit` is the guard in that gap.** A draw goes ahead only with the view held, its canvas
   connected and still in the document it was made in, that document the host's, and the host's
   window open. While Dockview's report is pending, the host's frames and document are still the
   old window's, so nothing is drawn until the location change comes. A popout closed in the gap
   drops every view whose canvas stands in it, wherever it is held (note 2), so a canvas that went
   out and came back with no frame between can't bring its old context home; docked back, the
   panel makes a new canvas and view.
5. **Each panel draws in its own window's frames.** `GpuSurface` asks `requestFrame` only while the
   host is visible, and keeps its view while hidden, so a tab switch draws at once. A view is made
   at a visible frame, so a panel restored as a background tab has no configured canvas until it is
   first shown: it configures then, once, and never loses a context to hiding. Its
   `FramePacer`, in the launch's `framePacing` (`display` by default, `DEFAULT_FRAME_PACING`),
   lives as long as its view: a move makes a new one, whose `VsyncClock` measures the new window.
   No panel draws in the opener's frames, so a popout's panels draw on while the main window is
   minimized. Its view's state is a `GpuViewStore`, a `HostValue` the panel makes and reads by
   `useSyncExternalStore`, as W02's hosts are read, and the surface writes where the view changes,
   so no effect notifies a parent.
6. **Per display.** The canvas's backing size is the host's size times its device-pixel ratio,
   rounded; the ratio's watch resizes the view when a popout reaches a display of another scale.
   The interface scale moves the host's size alone, since Chromium's zoom stays at 100% (Decision
   9), and for the same reason a CSS pixel is a DIP in `displayAt`'s box. Pacing reads each
   window's measured period; the display's own rate is main's, as R07.T21's record reads it.
7. **`renderer: "always"` comes from the registry.** `panelRenderer` gives `"always"` where `draws`
   is `"gpu"`, `"onlyWhenVisible"` otherwise, in every `addPanel`. W02's kept form holds no
   panel's `renderer` (its Design note 11), and a file's should not count anyway, so `restore`,
   the one wholesale load (W06's presets and imports included), passes the layout through
   `withRegistryRenderers` once `savedDockview.ts` has turned it back into Dockview's own form,
   just before `fromJSON`. That sets the `renderer` of each of its `panels` from the catalogue it
   is given, by the panel's component, which is its panel ID (W02's Design note 3).
8. **The minimized opener.** W03 unthrottles the main window (its Design note 6): a popout's
   timers run in the opener's realm, and Dockview lays popouts out and places an `always` panel's
   overlay in the opener's `requestAnimationFrame` (`overlayRenderContainer.ts`, `dom.ts`). A
   minimized, throttled opener would so leave a popout's GPU panel unplaced after a resize or a
   tab switch, though its own frames run. T7 measures the throttled case and T8 checks W03's.
9. **`GPU TEST`** is R07.T21's scene as a panel (a dark ground, a green marker, a tone pass) at
   60 Hz: a Debug panel of development builds with `copies: "several"` (Decision 3), so that two
   copies in two windows show one device. `gpuTestSceneOf` keeps one scene an engine, shared by
   every copy, and remakes its meshes, materials and tone pass at `onRestored`; it imports nothing
   from `smoke/`, a check page's code. The panel reads out its window, display and ratio; its
   canvas; its frame intervals' median and 95th percentile against its window's measured period
   and its display's, paced or not (`PACING_TOLERANCE`); its view's generation and last release;
   its GPU time a draw (`onPassTimes`, by view name). Its draw keeps the intervals, and its
   readouts are published twice a second. It asks `DockGpu.displayAt` with its window's box at
   mount, at a move or a ratio change, and every 2 s while shown, on its host window's timer; the
   effect clears the timer and drops a late answer by an `ignore` flag. With one display's rate it
   can't tell two displays at one rate apart: the child-window check's record says whether they
   differ. With no view to be had it states the graphics condition in its body
   (`graphicsAnnunciation`), since the header strip may be on another monitor.
10. **The child-window check is extended, not copied**, so one shown run gives R07.T21's record and
    this plan's. The child's view draws in the child's own frames, as the dock's do; R07.T21's
    checks read as before, its pacing check having timed those frames already. A move phase moves
    a third canvas into the child under Design note 3, and in a minimized-opener phase main
    minimizes and restores the opener, which keeps the default throttling. A spell the page never
    sees, where the window manager ignores the minimize (i3), passes as `not measured` with its
    reason, as R07.T21's hidden run passes its pacing check; the run's exit is then 0 if every
    other check passes, and another machine's run owes the reading.

## Tasks

### W05.T1 The release rule where the client imports it

**Built** (2026-12-09): see "Deviations in W05.T1, as built" under
[Risks](#risks-and-open-points).

Size S. Move `holdChildView`, `ClosingChild` (as `ClosingWindow`), `HeldChildView` and
`ChildRelease` from `renderer/src/smoke/childWindow.ts` to `renderer/src/view/windowViews.ts`, and
`PACING_TOLERANCE` to `lib/vsyncPacing.ts`. Add `windowViewsOf` and `isChildRelease`
(Design note 2) and build `holdChildView` on them; `closeRelease`, `resizeDue` and the scene stay.

- **Tests:** `view/windowViews.test.ts`, on a fake window whose `pagehide` fires only when the test
  fires it, as `childWindow.test.ts`'s does: R07.T21's hold cases, moved; "drops every view of a
  window at its closing"; "a move drops one view and the pagehide the rest"; "releases in a
  document only the views whose canvas stands there"; "disposes of each view once, in any order";
  "stops listening with its last view".
- **Acceptance:** `pnpm --filter hyperion exec vitest run src/renderer/src/view/windowViews.test.ts
src/renderer/src/smoke/childWindow.test.ts`; `just ci`; `just test-render`.

### W05.T2 The dock's one engine

**Built** (2026-12-11): see "Deviations in W05.T2, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/gpu/DockGpuProvider.tsx` (Design notes 1 and 2) with `useDockEngine`; the windows'
holds, a `WeakMap` from `Window` to `WindowViews`; `closing(window)` in W03's handler, and the
`pagehide` setup on each dock document; `useViewEngine`'s `wanted`; the provider in W02's `Dock`.

- **Tests:** `dock/gpu/DockGpuProvider.test.tsx`, on `fakeViewEngineSource` and
  `secondWindow.ts`: "asks no adapter while no GPU panel demands one"; "gives two panels in two
  windows one engine"; "keeps the engine when the last panel goes, and disposes of it with the
  dock"; "asks nothing in the safe mode"; "a popout's closing drops its own views and leaves the
  main window's"; "a popout's closing or pagehide drops a view held elsewhere whose canvas stands
  in it". `displays/view/useViewEngine.test.tsx`, new:
  "asks no adapter until wanted".
- **Acceptance:** `pnpm --filter hyperion exec vitest run
src/renderer/src/dock/gpu/DockGpuProvider.test.tsx
src/renderer/src/displays/view/useViewEngine.test.tsx`; `just ci`.

### W05.T3 The GPU surface

#### W05.T3.a The view, its moves and its guard

**Built** (2026-12-11): see "Deviations in W05.T3.a, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/panels/gpu/GpuSurface.tsx` with `createGpuViewStore`, and
`dock/panels/gpu/maySubmit.ts` (Design notes 3 and 4): the canvas keyed by its count of
releases; the view made at a frame on a canvas in the host's document and held in that window;
the release by `move` at a frame, or at the host's window or visibility change, that finds the
canvas in another document; the store written where the view changes; the release at unmount.
Here the surface asks `requestFrame` again at every frame, whether shown or not, and draws in
each; T3.b gates the frames by visibility and paces them. `maySubmit.test.ts` joins
`vitest.config.mts`'s `DOM_TESTS`.

- **Tests:** `dock/panels/gpu/GpuSurface.test.tsx`, on `fakePanelHost()`, `secondWindow.ts` and a
  `FakeRenderEngine`: "makes its view at its first frame, in its host's document"; "a move drops
  the view before the next frame and makes one on a canvas in the new document"; "a move whose
  location change Dockview defers draws nothing until it comes, then releases once, by move" (the
  surface's element moved into the second window's document before the fake host's window is);
  "a popout's closing drops its view, and docked back it makes a new one"; "a popout closed while
  its move's report is pending drops the moved view, and docked back it makes a new one"; "never
  submits once its window has closed"; "disposes of its view once at unmount"; "its store reads
  the generation and the last release". `dock/panels/gpu/maySubmit.test.ts`, in `DOM_TESTS`: each
  condition alone refuses.
- **Acceptance:** `pnpm --filter hyperion exec vitest run src/renderer/src/dock/panels/gpu`;
  `just ci`.

#### W05.T3.b Its frames, its pacing and its size

**Built** (2026-12-11): see "Deviations in W05.T3.b, as built" under
[Risks](#risks-and-open-points).

Size M. In `GpuSurface.tsx` (Design notes 5 and 6): T3.a's every-frame request gated by the
host's visibility, so frames come only while visible and a view is made at a visible frame; a
`FramePacer` a view in the launch's `framePacing`, which decides the frames it draws in; the size
and ratio watches.

- **Tests:** `dock/panels/gpu/GpuSurface.test.tsx`: "asks no frame while hidden and keeps its
  view"; "restored as a background tab, configures once at its first visible frame"; "under rate
  pacing a 30 Hz view draws in every second frame at 60 Hz and every fourth at
  120 Hz"; "under display pacing it draws in every second frame at both"; "makes a new pacer at a
  move"; "a ratio change resizes the view to the new device pixels"; "a size change resizes it".
- **Acceptance:** `pnpm --filter hyperion exec vitest run src/renderer/src/dock/panels/gpu`;
  `just ci`.

### W05.T4 `renderer: "always"` from the registry

**Built** (2026-12-11): see "Deviations in W05.T4, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/gpu/panelRenderer.ts` (Design note 7), in `DockController`'s `addPanel` calls and
its `restore`, given `PANEL_CATALOGUE`. Until T6 no catalogue entry draws with the GPU, so the GPU
cases run on a catalogue the test gives.

- **Tests:** `dock/gpu/panelRenderer.test.ts`: "a GPU panel renders always, a DOM panel only when
  visible"; "sets every panel's renderer from the catalogue it is given, popouts' panels included";
  "leaves a panel no entry names as it is".
- **Acceptance:** `pnpm --filter hyperion exec vitest run
src/renderer/src/dock/gpu/panelRenderer.test.ts`; `just ci`.

### W05.T5 A window's display, from main

**Built** (2026-12-11), its main and preload halves: see "Deviations in W05.T5, as built"
under [Risks](#risks-and-open-points).

Size S. `src/main/dock/displayAt.ts`; its handler in `registerDockHandlers`, which takes the box as
`unknown` through W03's box parser (`parseScreenBox`), answers only the main window's main frame
(`isOwnPage`) and reads `screen.getDisplayMatching`; `displayAt` in `dockApi.ts`, typed in
`api.ts`, and on `DockGpu`.

- **Tests:** `src/main/dock/displayAt.test.ts`: "reads the display's label, rate and scale"; "gives
  no rate for a display that reports 0 Hz". `src/main/dock/dockIpc.test.ts`: "refuses a display
  request from any frame but the main window's"; "refuses a box W03's parser refuses".
  `src/preload/dockApi.test.ts`: "calls main's display channel".
- **Acceptance:** `pnpm --filter hyperion exec vitest run src/main/dock
src/preload/dockApi.test.ts`; `just ci`.

### W05.T6 `GPU TEST`

**Built** (2026-12-11): see "Deviations in W05.T6, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/panels/test/GpuTestPanel.tsx`, `gpuTestScene.ts` and `gpuTestReadings.ts` (Design
note 9); `gpu-test` in `PANEL_CATALOGUE` and the registry; `test/fakeRenderEngine.ts`, whose
`createPostProcess` throws today, gives a post-process handle, as its `createMaterial` does.

- **Tests:** `gpuTestReadings.test.ts`: "is paced within 3% of its display's period"; "has no
  reading before 30 intervals, or with no rate". `gpuTestScene.test.ts`, on that
  `FakeRenderEngine`: "gives every copy one scene an engine"; "remakes its meshes,
  materials and tone pass when the engine is restored". `GpuTestPanel.test.tsx`: "draws its scene
  through the dock's engine"; "states the safe mode and asks no adapter"; "reads NOT VISIBLE and draws
  nothing as a background tab"; "reads VIEW 2, released by a move, after a move"; "two copies in
  two windows draw on one engine"; "asks for its display again after a move and stops asking at
  unmount". W02's `dock/dockController.test.tsx`: "a restored GPU panel renders always".
- **Acceptance:** `pnpm --filter hyperion exec vitest run src/renderer/src/dock/panels/test
src/renderer/src/dock/dockController.test.tsx`;
  `python3 .claude/skills/console-ux/scripts/ux_lint.py apps/hyperion/src/renderer/src/dock/panels`
  finds no error; `just ci`.

### W05.T7 The child-window check: own frames, a move and a minimized opener

**Built** (2026-12-23): see "Deviations in W05.T7, as built" under
[Risks](#risks-and-open-points).

Size M. Design note 10, in `src/smoke/childWindow.ts`, `src/smoke/main.ts` and
`renderer/src/smoke/childWindow.ts`. The child's view draws in its own frames. From the child's
opening, main minimizes the opener at 0.6 of a shown run and restores it at 0.7; the page marks
the spell by `visibilitychange`. At 0.8 the opener moves a third canvas, `moved instrument`, into
the child. The record gains `W05 the moved view was released at the move and drew in the child`
and `W05 the child drew on while the opener was minimized`, with both windows' frames in the
spell, or `not measured` and its reason; the directory's README gains their by-eye items.

- **Tests:** `src/smoke/childWindow.test.ts`: "minimizes at 0.6 and restores at 0.7 of a shown run,
  never a hidden one". `src/renderer/src/smoke/childWindow.test.ts`: "moves once, at 0.8"; the
  move's readings (released by the move, then frames in the child; never released; released
  otherwise); the spell's (frames in it; none; never seen, which passes as `not measured`).
- **Acceptance:** `pnpm --filter hyperion exec vitest run src/smoke/childWindow.test.ts
src/renderer/src/smoke/childWindow.test.ts`; `just ci`; `just test-render`; by hand on the
  development machine (RTX 3080, X11), never shown: `just child-window-check --hidden --seconds 8`
  exits 0, as R07.T21's hidden smokes ran.

### W05.T8 The on-screen runs, by hand, for the owner

**Prepared** (2026-12-23): the checklist and the record's template are in
`docs/measurements/several-views/README.md`, for one sitting on the RTX 3080 (X11, i3) with a
second display. A Mac's run owes the minimized spell and the change of scale.

Size S to prepare: the checklist in `docs/measurements/several-views/README.md`. The runs are the
owner's, on two displays at different rates and scales where they are to hand: the owner's Mac
with a second display, and the development machine (X11, i3) once one is connected there.

1. `just child-window-check --seconds 60`: R07.T21's record, with T7's phases. Under i3 the
   minimized spell may read `not measured` (Design note 10); the Mac's run gives it.
2. A built run (`app://`), with View > Developer > Toggle Developer Tools open: `GPU TEST` in the
   main window and `GPU TEST 2` in a popout on the second display, each paced by its own display.
   Drag `GPU TEST 2` between the windows ten times: its view generation rises by one a move, and
   the console shows no "the GPU device raised an uncaptured error". Close a popout by its title
   bar, another by File > Close Window: each docks back and draws. Minimize the main window:
   `GPU TEST 2` draws on, follows its popout's resize and shows at once on a tab switch. Move the
   popout to a display of another scale: the marker stays sharp.

- **Acceptance:** the records, as R07.T21's is. By hand, the owner's:
  `just child-window-check --seconds 60` writes `<date>-<machine>-child-window.md`, and the owner
  writes `<date>-<machine>-gpu-panels.md` from the built run on Verification's template, both in
  `docs/measurements/several-views/`; each run's verdicts are entered as one line under Risks here,
  and R07.T21's in R07, whatever they are. A failed check, such as a child paced by the opener's
  display, is a finding recorded there, not a failed task.

## Verification

- Every task's tests run in jsdom or Node on fake engines and windows; no test in `just ci` needs
  a GPU. `just test-render` runs in T1 and T7, which change the smoke harness.
- The hidden child-window smoke (T7) runs the harness and the move on a real device, off screen.
- The owner's runs (T8) show the rest on screen: one device in two windows, each paced by its own
  display, releases with no uncaptured error, the minimized opener and each display's ratio. The
  second run's record, written by hand from `GPU TEST`'s readouts:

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

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction ("GPU panels in a popout", "Each window paces its own views").** "The
  design doesn't depend on it" holds for the views' frames, not for the dock around them. Dockview
  places an `always` panel's overlay in the opener's animation frames, and a panel's timers run in
  the opener's realm, so a throttled, minimized opener would stall a popout's GPU panel after a
  resize or a tab switch. W03's unthrottled main window answers it (Design note 8), and T8 checks
  it.
- **A canvas that changes document.** Chromium's handling of a configured WebGPU canvas adopted
  into another document is not verified, and the WebGPU spec is silent. Design note 3 never relies
  on it; T7's move phase runs the release on a real device.
- **Pacing per display is Chromium's, per platform.** Whether a child window is paced by its own
  display is what R07.T21's run asks, on X11 first; on Windows every window may be paced from one
  display. Each window's views draw at whatever rate its frames come, and `GPU TEST` says which.
- **A minimized window draws on.** Unthrottled, a minimized window's page stays `visible`
  (Electron's "Page visibility"), so its GPU panels may keep drawing. Stopping them needs each
  window's minimized state from main in `PanelHost.visible`: T8 measures the cost, and the first
  real GPU panel decides.
- **The popout page, and the Vulkan surface.** R01.T13 proved an `about:blank` child; Dockview's
  popouts load `popout.html` under `app://`, which W01 checks in the main window and T8's built run
  in the popouts. A hidden child's resize restarted the GPU process under the Vulkan surface
  (R01.T12, T13); a shown popout's resize is T8's check, as it is R07.T21's.
- **For the README's shared names:** `view/windowViews.ts` (`windowViewsOf`, and `holdChildView`
  moved from R07.T21's scene); `dock/gpu/` (`DockGpuProvider`, `useDockEngine`, `panelRenderer`,
  `withRegistryRenderers`); `dock/panels/gpu/` (`GpuSurface`, `maySubmit`); `DockApi.displayAt`.
  W03's box parser (`parseScreenBox`) is W03's, which W05 consumes.
- **Deviations in W05.T1, as built (2026-12-09).**
  - `releaseIn` matches a canvas by its owner document, connected or not; a `null` canvas (the
    smoke's child) never matches.
  - `WindowViews.hold` throws once `dispose()` has run, which drops nothing: `closing`, `releaseIn`
    and `release` still drop what it holds. A view held after the last one dropped, even after a
    `pagehide`, listens again, so a closed window's `WindowViews` is never held in again (T2).
  - `view/windowViews.test.ts` runs in the jsdom project (`DOM_TESTS` in `vitest.config.mts`), on
    real documents. R01's T13 notes, R07's T21 records and the brainstorm still place the rule in
    the smoke scene.
- **Deviations in W05.T4, as built (2026-12-11).**
  - `panelRenderer(entry)` and `withRegistryRenderers(layout, catalogue)` as the Provides give
    them. The controller's `#addCopy` passes `renderer`, and both its loads, `restore`'s and the
    default's, pass Dockview's form through `withRegistryRenderers(…, PANEL_CATALOGUE)` before
    `fromJSON`; W06's wholesale loads go through `restore`.
  - No controller test tells the registry's renderer from Dockview's default yet: every entry in
    `PANEL_CATALOGUE` draws with the DOM, `onlyWhenVisible` either way. W05.T6's `GPU TEST`
    brings the first case that does.
- **Deviations in W05.T5, as built (2026-12-11).**
  - `api.ts`'s `DisplayReading` is `{ label, refreshHz, scaleFactor }`, `refreshHz` `null` at 0 Hz;
    `DockApi.displayAt(box)` answers it, or `null` where the preload's `readDisplayReading` refuses
    main's answer. `main/dock/displayAt.ts` gives `DisplayLike`, `displayReadingOf` and
    `rectangleOf(box)`, Electron's `Rectangle` for `screen.getDisplayMatching`.
  - `registerDockHandlers` gains the channel `hyperion:dock:display-at` and the dep
    `displayAt(box)`, which `index.ts` gives as
    `displayReadingOf(screen.getDisplayMatching(rectangleOf(box)))`; a box `parseScreenBox`
    refuses is refused and logged. `fakeDock` takes
    `display` (a 60 Hz display at a ratio of 1 by default).
  - Left for whichever of W05.T2 (lane w05-t1, beside this one) and T5 lands second, and done in
    W05.T2: `DockGpu.displayAt`, `DockGpuProvider` handing panels `HyperionApi.dock`'s `displayAt`
    (Design note 1).
  - The validation's considers (639827e1): `rectangleOf` rounds a box to whole DIP, as
    `windowBounds.ts` does, holds its corner within `MAX_MATCHED_COORD_DIP` (2^30, a new export) of
    the origin, short of the 32-bit `Rectangle` that a box at `left: -3e9` overflowed, and its size
    at least 1 DIP; `fakeDock.displayBoxes` records the boxes `displayAt` is asked, which T6's
    count after a move consumes.
  - Tests beyond the list: `displayAt.test.ts` "matches a box as Electron's rectangle";
    `dockApi.test.ts` "reads main's display, and anything out of shape as none".
- **Deviations in W05.T2, as built (2026-12-11).**
  - `DockGpu.displayAt(box)` is `HyperionApi.dock`'s (T5's, which landed first): the provider takes
    the bridge (`bridge`, which `Dock` passes and `DockBridge` gains) and answers `null` without
    one. `useDockGpu()` is exported beside `useDockEngine`: T3's surface takes the engine from `useDockEngine()`, and
    `viewsIn` and `framePacing` from `useDockGpu()`. `demand` is a function-typed member.
  - The windows' holds are `DockViews` (`dock/gpu/dockViews.ts`), made once in `Dock` and given to
    the provider (`views`) and to `watchPopouts` (a third, optional argument whose `closing` runs
    before `closePopout`), since `Dock` stands above the provider's context.
  - A close's `releaseIn` reaches the open dock documents' windows, heard by `addDockDocumentSetup`.
    A window past its `closing` or its `pagehide` is forgotten and `viewsIn` throws for it: T3's
    surface makes no view in a window past its closing, nor reads `window.closed` alone for it.
  - The demand is an external store the provider reads by `useSyncExternalStore`, latched at the
    first; its withdrawal changes nothing. `useViewEngine(source, false)` asks for nothing and needs
    no `GraphicsStatusContext` (W02's and W03's `Dock` tests have none); wanted, it still throws
    without one, so T6's tests mount a store.
  - `Dock` takes an optional `framePacing`, `"display"` by default as `ViewDisplay`'s;
    `MainWindow` passes `window.hyperion.framePacing`.
  - Design note 1's "asks no adapter" holds for the dock alone: R01's `feedGraphicsStatus` asks its
    one adapter for the status outside the safe mode. In a pod, headless built runs on SwiftShader
    with no GPU panel: one adapter request, the feed's, no device and no engine chunk; in the safe
    mode none.
  - For T3: the dock's unmount may dispose of the engine before the surfaces' unmount releases
    their views (React cleans up a deleted tree's effects from the top), so a view's disposal after
    its engine's must be harmless.
- **Deviations in W05.T3.a, as built (2026-12-11).**
  - `DockGpu` and `DockViews` gain `stands(window)`, false past a window's closing or `pagehide`:
    the surface asks it and `window.closed` before it makes a view, since `viewsIn` throws there
    (T2). T5's `displayAt` goes beside it.
  - The frame loop is the effect's, one a canvas: a release found at a frame or by the window or
    visibility watch ends it and changes the key, and the new canvas's effect starts the next. A
    view is made at a frame and first drawn at the next. A re-run of the effect while mounted
    releases by `move` where the canvas left, else `unmount`, and takes a new canvas too.
  - Each view has its own `VsyncClock`, made with it and noting only its frames: `periodMs`.
    `sizePx` is `host.size` × `host.devicePixelRatio`, rounded, read at each frame; no draw while
    the host has no size. Nothing resizes the view and `rateHz` is unread: both T3.b's, whose
    `FramePacer` is made with the view too and whose visibility gate goes into the loop.
  - `GpuViewState` gains `refused`: a `createView` that throws is logged, `refused` set, and the
    loop ends until the surface mounts again. `draw` is reached through `useEffectEvent`; the
    canvas, `.gpu-surface` in `styles.css`, reaches the effect by a callback ref into state.
  - For T6: the panel makes its store once (`useState(createGpuViewStore)`) and keeps `viewName`
    fixed; it reads the store by `useSyncExternalStore(state.watch, state.get)`, names its canvas
    if the guide asks (the surface gives it no label), and a draw comes two frames after the
    engine is ready.
- **Deviations in W05.T3.b, as built (2026-12-11).**
  - Frames are asked only while `host.visible` reads true: the visibility watch, after looking for
    a release, asks one at a show and cancels the pending one at a hide. A refused canvas ends the
    loop for good, a show included.
  - Each view's `FramePacer` (`DockGpu.framePacing`) replaces T3.a's `VsyncClock`: made with the
    view and told only of its frames after; `periodMs` is its clock's. `rateHz` is read through
    `useEffectEvent`, so a change of rate keeps the view (the pacer keeps a beat a rate).
  - The view is sized to the host's size × ratio, rounded, at its making and at each `size` or
    `devicePixelRatio` change, after looking for a release; an unchanged size is skipped, nothing
    is sized while the host has no size, and the panel's `draw` never resizes.
  - For T6: frames stop while hidden, so the first interval after a show spans the hidden spell and
    `GPU TEST`'s intervals leave it out. `periodMs` reads `DEFAULT_VSYNC_MS` until 30 of a view's
    own intervals are seen, again after each move.
- **Deviations in W05.T6, as built (2026-12-11).**
  - `pacingOf` takes the launch's `framePacing`. It gives `{ kind: "none" }` before 30 intervals, or
    with no rate or window period. The median is due at one period P under `display`, which draws
    every frame, and at `vsyncsPerDraw(60, P) × P` under `rate`; in both, the window's measured
    period stands within 3% of P (Design note 9; the stack's validation, 2026-12-23).
  - A draw is kept only where a frame was submitted: `GpuTestScene.draw` returns whether it was,
    none from a device loss to the restore, and none while the copy's own view stands refused.
  - A copy leaves another view's `view-refused` out of its statement (`faultFor`'s rule). With no
    engine it states `VIEWS_NOT_MADE`, `VIEW`'s fault, now in `view/engine/status.ts`.
  - `GpuSurface` takes a required `label`, its canvas's accessible name as a picture, `role="img"`
    (lean, 2026-12-11). `GpuFrame` is unchanged: `WINDOW PERIOD` reads `—` until the view has drawn
    30 intervals, as `periodMs` is `DEFAULT_VSYNC_MS` until then.
  - The panel demands the engine itself (`useDockEngine`) and renders its `GpuSurface` only while a
    view can be had. A refused canvas reads `GRAPHICS VIEW REFUSED` with its own clause (the guide's
    draft), and any other graphics annunciation is stated in the body.
  - Its readings drawn from frames go stale (`StaleSlot`) after two publishes with no draw, and all
    of them are dropped at each write of the view's store. GPU time is `passUnionNs` over the view's
    own passes. `displayAt` is also asked at each change of visibility.
  - `Dimensions` and `drawnText` (the `U+<hex>` mapping) move out of `TestPatternPanel.tsx` into
    `dock/panels/test/`. The canvas fills the panel, the readings on a plate over it; the
    catalogue's `gpu-test` is 44 × 25 rem, its working in its comment.
  - The guide's word list takes twelve draft rows, `device px` among them, and amends `DISPLAY` and
    `GRAPHICS VIEW REFUSED`. Ruled 2026-12-23: `TAB` reads `VISIBLE` or `NOT VISIBLE`; `P95` stays.
  - The scene's material and tone pass stay out of the engine's catalogue, as R07.T21's do:
    registering them would move the smoke harness (lean, 2026-12-11).
  - `ux_lint.py` skips paths with a `test` directory (W02.T3), so the acceptance lints
    `dock/panels/gpu/` alone; the panel's files, linted as copies elsewhere, give no finding.
  - Tests beyond the list: eight of the panel's, four of the keeper's, and one each of the pacing's,
    the scene's (no device) and the surface's ("names its canvas a picture, by its label").
- **Deviations in W05.T7, as built (2026-12-23).**
  - `runChildWindow` returns a setup error, `null` or `no adapter: <kind>`. With no adapter both W05
    checks read `not measured` with that reason, as main's brief asked, and the run exits 2.
  - The moved view is held in the opener's `windowViewsOf`, found moved at the opener's next frame,
    and made again on a new canvas in the child, held in the child's. A canvas moved and not yet
    found goes with the child (`releaseIn`, at the close and the `pagehide`).
  - Main's spell is `openerSpellOf` in `src/smoke/childWindow.ts`. It logs
    `W05 opener minimize asked at` and `W05 opener restore asked at`, and the record's by-eye list
    gains two W05 items.
  - The spell counts from 500 ms before main's minimize, which main passes the page as
    `childMinimizeMs`, and passes on half the frames the child's own p50 gives there. Main's
    restore line adds `minimized until then: yes` or `no`, and restores an opener whose child
    closed in the spell (the validation, 2026-12-23).
  - Left undone: the RTX 3080's `just child-window-check --hidden --seconds 8`, the owner's. In the
    pod the script refuses with no X server; its by-hand headless run is in the lane's outbox.
