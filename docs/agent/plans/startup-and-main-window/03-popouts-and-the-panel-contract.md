# Plan W03: Popouts, the tear-out, the interface scale and the panel contract

- **Milestone:** none: step 3 of the brainstorm's
  [Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack).
- **Depends on:** [W01](01-electron-groundwork.md) (the scheme, the main window's options, the
  menu's data, the profile store, the clamp and the floor) and [W02](02-the-dock.md) (the dock,
  `PanelHost`, the places, the report, the commands and the saved layout), as built.
- **Brainstorm sections covered** (in [the brainstorm](../../brainstorming/startup-and-main-window.md)):
  "Panels on other monitors" but "GPU panels in a popout" (W05); "The panel contract"; the
  interface-scale bullet and File > Close Window under "The application menu"; the popout case of
  "Showing and hiding panels"; the popout status line under "The guide's revisions"; Decisions 1,
  2, 8 and 9.

## Goal

When this plan is done, a tab or a group can leave the main window: `POP OUT`, on the tab's
context menu or the group's header, or a drag let go outside every HYPERION window opens it in a
popout window, under the cursor, on any display. Tabs and groups drag between windows. Closing a
popout, `DOCK BACK` and File > Close Window put its panels back into the main window (Decision 1),
and the next launch reopens the popouts where they were. View > Actual Size, Zoom In and Zoom Out
set one interface scale, saved in the profile, as the root font size of the main window and every
popout, with Chromium's zoom held at 100% (Decision 9). Every dock document gets the scale, the
stroke properties and the canvas warm-up; a lint keeps the opener's globals out of panel code; and
each popout carries a compact status line, drafted for the guide.

## Scope and non-goals

- In scope: the README's W03 bullet, whole; File > Close Window in every window, with its
  accelerator and the macOS File menu that holds it, which W01 leaves to this plan; the group
  header's actions; raising a popout when W02's `focus` brings forward a panel in it.
- Not here: GPU panels in popouts and their pacing (W05); the lock on popouts and on the tear-out
  (W04, on this plan's tracker and handlers); presets carrying popouts (W06, through this plan's
  window-open handler); the host following its panel between windows, which is W02's (its Design
  note 4) and which T2's test and the checks by hand take through real popouts.
- No scale per window, no Window menu, no floating groups (Decision 2) and no layout undo
  (Decision 10). The development console stays at 100% (Design note 14).

## Provides

```ts
// apps/hyperion/src/preload/api.ts (W02's types, extended)
/** A box on the desktop in DIP, as Dockview's `Box`: the frame's top left, the content's size. */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}
export type InterfaceScale = 0.8 | 0.9 | 1 | 1.1 | 1.25 | 1.5;
export interface TearOutRequest {
  readonly sizePx: { readonly width: number; readonly height: number };
  readonly grabPx: { readonly x: number; readonly y: number };
}
export type TearOutAnswer =
  { readonly kind: "inside" } | { readonly kind: "outside"; readonly box: ScreenBox };
export type RestoredBox =
  { readonly kind: "connected"; readonly box: ScreenBox } | { readonly kind: "gone" };
/** A popout's name is its window's `name`, the `window.open` target Dockview gave it. */
export interface PopoutReport {
  readonly name: string;
  readonly minimumPx: { readonly width: number; readonly height: number }; // its content's
}
// DockReport gains `popouts: ReadonlyArray<PopoutReport>`; MenuCommand gains
// { kind: "set-interface-scale"; scale } and { kind: "close-popout"; name }; PanelPlace's window
// gains { kind: "popout"; box: ScreenBox }; SavedLayout's `dockview` keeps `popoutGroups`.
// DockApi gains closePopout(name), raisePopout(name), tearOut(request), restoredBox(box) and
// interfaceScale(), each a promise.

// apps/hyperion/src/main/popouts.ts
/** Dockview's popout window name: its dock's counter, a hyphen, a group's UUID. */
export function isPopoutName(name: string): boolean;
/** A box from `unknown`: finite, its size positive and at most 16,384 DIP. W05 takes it too. */
export function parseScreenBox(value: unknown): ScreenBox | null;
export type OpenDetails = Pick<HandlerDetails, "url" | "frameName" | "features">;
export interface PopoutContext {
  readonly popoutUrl: string; // pageUrl("popout")
  readonly displays: ReadonlyArray<DisplayArea>;
  readonly primaryId: number;
}
export type OpenDecision =
  | { readonly kind: "popout"; readonly options: BrowserWindowConstructorOptions }
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "deny" };
export function popoutOpenDecision(details: OpenDetails, context: PopoutContext): OpenDecision;
/** The `BrowserWindow` calls the tracker makes; W04 adds the lock's three. */
export interface TrackedWindow {
  readonly id: number; // the window's identity, by which `closed` forgets it
  readonly webContents: Pick<WebContents, "setZoomMode" | "setWindowOpenHandler" | "on">;
  getBounds(): Rectangle;
  setBounds(bounds: Rectangle): void;
  getSize(): number[];
  getContentSize(): number[];
  setMinimumSize(width: number, height: number): void;
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  focus(): void;
  close(): void;
  once(event: "closed", listener: () => void): void;
}
/** The popouts' OS windows by name: clamped, guarded, zoom held, forgotten by identity. */
export declare class PopoutWindows {
  track(window: TrackedWindow, name: string): void;
  get(name: string): TrackedWindow | undefined;
  nameOf(id: number): string | undefined;
  all(): ReadonlyArray<TrackedWindow>;
  close(name: string): void;
  raise(name: string): void;
  setMinimumSizes(popouts: ReadonlyArray<PopoutReport>): void;
}

// apps/hyperion/src/main/menu/focusedWindow.ts
export type FocusedWindow =
  | { readonly kind: "main" }
  | { readonly kind: "popout"; readonly name: string }
  | { readonly kind: "dev-console" }
  | { readonly kind: "none" };
export interface KnownWindows {
  readonly mainId: number;
  readonly devConsoleId: number | null; // none while the console is closed
  readonly nameOf: (id: number) => string | undefined; // `PopoutWindows.nameOf`
}
export function focusedWindowOf(focusedId: number | null, known: KnownWindows): FocusedWindow;

// apps/hyperion/src/main/settings.ts: `settings.json`, which W03 writes first
export interface SettingsFile {
  readonly version: 1;
  readonly interfaceScale: InterfaceScale;
}
export function parseSettingsFile(value: unknown): SettingsFile; // the defaults on any fault
```

By name:

- Main: `POPOUT_PAGE` and `holdZoom(contents)` in `popouts.ts`; `parseTearOutRequest`,
  `tearOutAnswer(cursor, windows, display, request)` and `restoredBoxAnswer(box, displays)` in
  `tearOut.ts`; `INTERFACE_SCALES`, `parseInterfaceScale`, `steppedScale(scale, step)` and
  `capToWorkArea(size, workArea)` in `interfaceScale.ts`; `DEFAULT_SETTINGS` in `settings.ts`.
  W01's `MenuState` gains `focusedWindow: FocusedWindow` and `interfaceScale`, and `MenuAction`
  `{ kind: "close-dev-console" }`. The View items and Close Window on a popout are `MenuEntry`s
  with W02's `command` action.
- The preload: `dockMember`'s five new members, and W02's `readMenuCommand` takes
  `set-interface-scale` and `close-popout`.
- Renderer, in `dock/`: `rootFontSizePx(scale)` and `setInterfaceScale(scale)`
  (`interfaceScale.ts`); `addDockDocumentSetup(setup)` and `openDockDocument(document)`
  (`dockDocuments.ts`); `POPOUT_URL`, `popOut(api, item)`, `dockBack(api, item)` and
  `watchPopouts(api, dock)` (`popouts.ts`); `PANEL_DRAG_TYPE` and `watchTearOut(api, dock)`
  (`tearOut.ts`); `DockHeaderActions.tsx`, registered as the dock's `rightHeaderActionsComponent`;
  `PopoutStatusLine.tsx`; `POP OUT` and `DOCK BACK` in W02's `tabMenuItems`.
- `lib/strokes.ts`'s `watchStrokeProperties(root)` at its root's own window's ratio;
  `src/renderer/public/popout.html`; `.oxlintrc.json`'s override for panel code.

## Consumes

- **W01:** `PageEntry` and `pageUrl` (`appScheme.ts`); `mainWindowOptions` and `openMainWindow`;
  `DipRect`, `DisplayArea`, `clampOntoDisplays`, `CONSOLE_FLOOR_REM` and `minimumWindowDip`
  (`windowBounds.ts`); the pure `menuTemplate`, `MenuEntry`, `MenuState`, `MenuAction` and
  `electronTemplate`'s dispatch, with the menu rebuilt at `browser-window-focus` and
  `browser-window-blur`; the profile store's `read` and `write` of `settings.json`; `DevConsole`;
  `HeaderStrip`'s status area (`GraphicsModeBanner`, `UtcClock`, `LinkStatus`);
  `guardWindow(contents, openExternal)` (`navigation.ts`), whose window-open handler T1 replaces
  on the main window; today's `isOwnPage`, `isSameDocument` and `isSafeExternalUrl`.
- **W02:** `Dock` and its options (`groupIdGenerator: () => crypto.randomUUID()`,
  `disableFloatingGroups`, `dndStrategy` left `"auto"`); `tabMenuItems`; `DockController`'s `run`,
  `focus`, `report`, `saved` and `flush`, and its 250 ms save; `PanelHost`, whose rem it reads from
  its own document root's inline style (its Design note 4); `PANELS` and `minimum`; `placesOf` and
  `showPosition`; `DockApi`, `dockMember`, `readMenuCommand`, `DockReport`, `MenuCommand`,
  `SavedLayout`, `PanelPlace`; `parseDockReport`, `parseSavedLayout`, `layoutStore.ts` and
  `dockIpc.ts`; `watchDockKeys(document, api)`; `TEST PATTERN` and `LIST TEST`; the test helpers
  `dockFixture.ts`, `secondWindow.ts` and `fakeDock.ts`.

## Design notes

Dockview's facts are from 8.11.1's source (`dockviewComponent.ts`, `popoutWindow.ts`,
`popoutWindowService.ts`, `dom.ts`, `options.ts`, `dndCapabilities.ts`, `dnd/backend.ts`),
Electron's from 45.1.0's `electron.d.ts` and `lib/browser/parse-features-string.ts`, read on
2026-12-08.

1. **The popout page is a static file**, `src/renderer/public/popout.html`: `lang="en"`,
   `index.html`'s policy, `<title>HYPERION</title>`, an empty body and no script. Dockview's
   `addStyles` copies a sheet with an `href` as a `<link>`, which the built run's CSS is and
   `'self'` admits, and an inline sheet (the dev server's) as `<style>`s, which `'unsafe-inline'`
   styles admit. Vite serves and copies a public directory "as-is without transform", so the dev
   server injects no client script into it. The dock passes `popoutUrl: POPOUT_URL`, Dockview's
   default, which resolves on either origin; W01's `PageEntry` gains `"popout"`.
2. **The allow-list and the name.** Dockview opens a popout with `window.open`, the features its
   box and the name its dock's page-wide counter, which no option sets, a hyphen and a group ID, a
   UUID (W02); so `isPopoutName` takes digits, a hyphen and a UUID. That group ID is not always
   the popout group's: `fromJSON` passes `overridePopoutGroup` only where the saved popout names a
   `gridReferenceGroup`, so a popout restored without one opens under a new ID while its group
   keeps the saved one (8.11.1's `_doAddPopoutGroup`). So the renderer never derives a name: it
   reads the window's own `name`, the target, readable from the same-origin opener, through
   `onDidAddPopoutGroup`'s `window` or a panel's `getWindow()`, and `onWillClosePopoutWindow`'s
   `id` is that target too (`popoutWindow.ts`). A request is a popout when its URL, cut by
   `pageOf`, is `pageUrl("popout")` and its name passes; a web link goes to the browser after
   `isSafeExternalUrl`; anything else is denied. `setWindowOpenHandler` replaces any earlier
   handler, so T1 installs `popoutOpenDecision` on the main window after W01's `guardWindow`. Each
   popout gets its own handler, denying all but web links, and a `will-navigate` guard that
   compares against `pageUrl("popout")`, not `guardWindow`'s `getURL()`, since a child's first URL
   may be `about:blank`.
3. **The popout's options:** the clamped box with `useContentSize: true`, the console's
   background `#05080d`, `autoHideMenuBar: true`; `sandbox`, `contextIsolation` and
   `nodeIntegration` as the opener's, `backgroundThrottling: false` and no preload. Electron maps
   the features' `width` and `height` to the outer size while Dockview saves `innerWidth` and
   `innerHeight`, so without `useContentSize` a popout would shrink by its frame at each restart.
   The popout runs no script, so every call to main comes from the main window's top frame, which
   the sender checks hold to. No `parent`, since a child window stays above its parent. A sandbox
   unlike the opener's would put the popout in a process of its own and make `window.open` return
   `null`.
4. **The clamp** is W01's `clampOntoDisplays`, given no display of the box's own: the display it
   overlaps most, else the primary's work area, its size capped and moved the least distance
   inside. The handler clamps the requested box, and `did-create-window` clamps the frame again
   from `getBounds()`, its title bar now known, before `track`. Pop Out, the tear-out, a restore
   and W06's presets all open through it. `track` keys the window by name and forgets it at
   `closed` only while that name still holds the same `id`, so a late `closed` of an old window
   leaves a new one under its name, the second guard to W06's fresh group IDs.
5. **Zoom held at 100%.** Electron 45 has `webContents.setZoomMode` (`default`, per origin;
   `isolated`; `manual`; `disabled`, which ignores every zoom change "in this webContents").
   `holdZoom` sets `disabled` on the main window's webContents and on each popout's as it is
   tracked, so another same-origin window's zoom (the development console's) can't reach them and
   nothing rests on the opener's mode reaching its children. Pinch zoom stays off, Electron's
   default. The console and the check launches keep `default` and their `zoomFactor`.
6. **The main window isn't throttled either.** A popout's script, its timers among them, runs in
   the opener's context, and Dockview lays popouts out and places an `always` panel's overlay from
   the opener's animation frames, so a minimized main window's throttling would slow every popout.
   The main window takes `backgroundThrottling: false`, as the popouts do; W05 relies on it, and
   checks whether the frames run while the main window is minimized.
7. **Closing and raising.** The dock's `onWillClosePopoutWindow` handler calls
   `dock.closePopout(name)`, and main closes the tracked window unless it is destroyed; it is an
   extension point, and W05 adds `closing(window)` before the call. Dockview's own `close()` of
   the window, its `beforeunload` listener and its 250 ms poll of `closed` stay, and every close is
   idempotent. `onDidOpenPopoutWindowFail` logs its reason (`url-refused`, `blocked`,
   `unscriptable`, `closed`) with `console.warn`; Dockview has docked the group back. W02's
   `focus` of a panel in a popout calls `dock.raisePopout(name)`, and main restores the window if
   it is minimized and focuses it: a page can't raise its own window.
8. **Pop Out and Dock Back.** `POP OUT` calls `addPopoutGroup(item, { position })`, the item's box
   measured in its own window, since Dockview's default box adds the opener's `screenX`. A tab
   alone in its group takes the group (8.11, under `closeEmptyGroups`). `DOCK BACK` of all a popout
   holds closes its window, the user's path, so Dockview's "best attempt to place it back" runs
   once (Decision 1). `DOCK BACK` of a part, a tab of several or a group of a split popout, moves
   it to the right of the main grid (`moveTo({ position: "right" })`): the public `PopoutGroup`
   (`id`, `group`, `window`) doesn't name the group it came from.
9. **Where they are offered.** `tabMenuItems` gains `POP OUT` (a tab in the main grid, or one of
   several in a popout) and `DOCK BACK` (a tab in a popout) beside `HIDE`. `DockHeaderActions`,
   this plan's component in the dock's `rightHeaderActionsComponent` slot, shows a `POP OUT`
   button on a main-grid group and `DOCK BACK` on a popout's, `2rem` square at least, acting on
   its group. Free Dockview has no keyboard docking (W02's Design note 2), so these are the
   keyboard's paths: Tab reaches the button from the group's tab strip, and Shift+F10 or the menu
   key opens a focused tab's menu for one tab, its items chosen by the arrows and Enter (Chromium
   fires `contextmenu` there; where it doesn't, `watchDockKeys` dispatches one on the tab).
10. **A popout's minimum size.** Main can't know a popout's panels as it opens, so
    `DockReport.popouts` gives each popout's name and the content minimum, the largest `minimum`
    among its panels at the current rem. `setMinimumSize` bounds the outer window, so main adds
    the frame (`getSize()` less `getContentSize()`, as `minimumWindowDip` does) and caps the sum at
    its display's work area. A split popout's true floor is larger, but Dockview's nested grid
    doesn't expose it, and a group's minimum is its active panel's (W02).
11. **Popouts across a restart.** W02's `parseDockview` keeps `popoutGroups`, so W06's presets,
    parsed through it, keep them too: each one's group views by the grid's rules, its nested
    `grid`, `gridReferenceGroup`, a finite `position`, and `url` read as `POPOUT_URL` whatever it
    says; an emptied popout is dropped. A whole group popped out leaves its source group empty and
    hidden in the main grid (`setVisible(false)`), as the popout's `gridReferenceGroup`, so Dock
    Back returns there after a relaunch: `parseDockview` keeps an empty group that a popout names
    so, where it prunes other emptied groups. W02's `parseHiddenPlaces` keeps a popout place's box,
    by `parseScreenBox`. When the main window closes, Dockview's
    `beforeunload` docks every popout back, and a quit closes them, so the saves that follow,
    W02's `pagehide` one among them, would lose them. W02's layout store takes no save after
    `before-quit` or the main window's `close`, and flushes the last layout before.
12. **The tear-out.** `onWillDragPanel` and `onWillDragGroup` fire in the drag backend's
    `onDragStart`, before its fallback sets `text/plain` to `""` on a drag carrying nothing. The
    handler sets `PANEL_DRAG_TYPE` there, so no other application takes the drop. It reads the
    event by its members, never `instanceof DragEvent`, since a drag in a popout belongs to that
    window's realm. It keeps the grab offset and the size (the tab's group's content box, or the
    group's) and listens for `dragend` on the source element itself, which a drop may move to
    another document. At a `dragend` whose `dropEffect` is `"none"` it asks `dock.tearOut`. Main
    reads `screen.getCursorScreenPoint()` (DIP; Linux runs on X11, as Wayland lacks it): within a
    shown, unminimized HYPERION window's bounds is `inside`, a drop cancelled there; else the box's
    top left is the cursor less the grab offset, put by `clampOntoDisplays` on the display
    `getDisplayNearestPoint` gives. The renderer pops the item out at that box. CSS px are DIP
    while the zoom is held (note 5).
13. **Showing a panel whose popout has closed.** A popout place records its window's box
    (`screenX`, `screenY`, `innerWidth`, `innerHeight`, as Dockview's `dimensions()`) as the panel
    is hidden. On Show, a group that still exists takes it by W02's rule. Otherwise
    `dock.restoredBox` answers `connected` with the box clamped, where it overlaps a connected
    display, and the panel is added at `showPosition` and popped out at once; or `gone`, and it
    stays in the main window. A further copy is discarded when hidden (Decision 8), so this is a
    first copy's.
14. **The interface scale lives in main.** Main reads `settings.json` at `ready` into `MenuState`
    (a fault gives `DEFAULT_SETTINGS`, 100%, with a log line). The pure template gives Actual Size,
    Zoom In and Zoom Out (`CmdOrCtrl+0`, `CmdOrCtrl+=`, `CmdOrCtrl+-`, W06 keeping them) each a
    `set-interface-scale` command at `steppedScale` of the state's scale, disabled where that is
    the scale already. Main's dispatch of that command saves the scale, redraws the menu and sets
    the main window's floor before sending it on. The floor is `minimumWindowDip` at the scale's
    root font size, capped at its display's work area (`capToWorkArea`), since at 125% and 150%
    80 rem is 1600 and 1920 DIP and the guide expects windows below the floor there ("Layout",
    "Accessibility"); it is set from the saved scale at `ready-to-show` and again as the window's
    display changes. The renderer awaits `dock.interfaceScale()` before its first render, then
    only sets the root font size of every dock document and resets the panels' minimums (W02's
    Design note 12). W02's host watches its own document root's inline style and reads its rem
    there, and no `resize` fires, since a root font size leaves the viewport alone. The development
    console stays at 100%: Decision 9 names the main window and the popouts, and its displays hear
    of a rem change only from `resize` (`useElementSize`, `useStrokeMetrics`).
15. **Every dock document.** `dockDocuments.ts` runs each setup on each open dock document: the
    root font size, `watchStrokeProperties` at that window's ratio, `warmCanvas2d`, W02's
    `watchDockKeys`, and W04's and W05's own. The main document opens at start, a popout's at
    `onDidAddPopoutGroup`, which fires after its `load`, restored popouts included (the per-call
    `onDidOpen` fires before the load and not for `fromJSON`), and each closes at
    `onDidRemovePopoutGroup`. Dockview copies the opener's stylesheets at a popout's load only, and
    not the root's inline style, so every stylesheet loads at startup and none lazily.
16. **The lint.** oxlint 1.83 takes `overrides` (`files`, `excludeFiles`, `rules`), and its
    `no-restricted-globals` skips type-only references, so `useRef<HTMLDivElement>` passes while
    `x instanceof HTMLElement` fails. The override covers `src/renderer/src/dock/panels/**`, tests
    excluded, each name's message pointing at `props.host`: `window`, `document`, `self`,
    `globalThis`, `top`, `parent`, `opener`, `frames`, `location`, `requestAnimationFrame`,
    `cancelAnimationFrame`, `requestIdleCallback`, `performance` (a popout's frame times count from
    its own time origin), `devicePixelRatio`, `matchMedia`, `getComputedStyle`, `getSelection`,
    `innerWidth`, `innerHeight`, `screen`, `screenX`, `screenY`, `visualViewport`,
    `addEventListener`, `removeEventListener`, `dispatchEvent` and `focus`; and, since an object of
    a popout belongs to its realm and an observer follows its maker's rendering, `Node`, `Element`,
    `HTMLElement`, `SVGElement`, `HTMLCanvasElement`, `Event`, `KeyboardEvent`, `MouseEvent`,
    `PointerEvent`, `DragEvent`, `FocusEvent`, `WheelEvent`, `ResizeObserver` and
    `IntersectionObserver`. Panels import by relative paths, which `paths` can't match, so
    `no-restricted-imports` takes two `patterns` (1.83's `RestrictedPattern`): `regex`
    `(^|/)lib/useElementSize$`, and `regex` `(^|/)lib/strokes$` with `importNames`
    `["useStrokeMetrics"]`, both bound to the opener's window.
17. **The status line.** Dockview lays a popout's grid out at the window's inner size, so a strip
    beside it would cover the grid. The line stands in `DockHeaderActions` on one group a popout,
    the one whose header holds the window's top-right corner, found from the groups' boxes at each
    layout change. It renders `HeaderStrip`'s status-area components, so the two can't differ: the
    mode banner, the graphics mode banner, `UTC` and the link status, and the alert counts and
    W04's mark as they come. It is a draft for the guide's "Layout", for the UX review agent.
18. **File > Close Window** (`CmdOrCtrl+W`) is this plan's in every window, in File on every
    platform, macOS's File menu holding it alone until W06's layout items. Main keeps
    `MenuState.focusedWindow` from `browser-window-focus` and `browser-window-blur`
    (`focusedWindowOf`, `none` when no window of the app has the focus). On a popout the item
    carries `close-popout` with its name, and the controller docks the whole popout back through
    Dockview (note 8); on the development console it is `close-dev-console`, and main closes that
    window; on the main window and with nothing focused it is disabled, so a stray Cmd+W or Ctrl+W
    never quits.

## Tasks

DOM tests are `.test.tsx` or listed in `vitest.config.mts`'s `DOM_TESTS`: `dock/popouts.test.ts`
and `dock/tearOut.test.ts` join the list, where `lib/strokes.test.ts` already stands.

### W03.T1 The popout page and the popout windows in main

**Built** (2026-12-09): see "Deviations in W03.T1, as built" under
[Risks](#risks-and-open-points).

Size M. `src/renderer/public/popout.html` and `PageEntry`'s `"popout"` (Design note 1);
`src/main/popouts.ts` (notes 2 to 5). In `mainWindowOptions` and `openMainWindow`: after
`guardWindow`, the window-open handler answers by `popoutOpenDecision`; `did-create-window` clamps
and tracks; `holdZoom`, and `backgroundThrottling: false`.

- Tests: `src/main/popouts.test.ts`: "allows the popout page under a popout name", "denies the
  popout page under any other name", "denies another page under a popout name", "hands a web link
  to the browser and opens no window", "denies a popout's window.open but web links", "holds a
  popout to the popout page on will-navigate though its first URL was about:blank", "keeps the
  opener's sandbox, isolation and node
  integration with no preload", "gives the content size, the console background and no
  throttling", "clamps the frame once the window exists", "holds the zoom of each window it
  tracks", "forgets a window at its close", "a late closed of an old window leaves a new one of
  the same name tracked", "parses a finite box and refuses any other".
  `src/renderer/src/popoutPage.test.ts` (`?raw`): "has the main page's Content Security Policy",
  "runs no script".
  `src/main/mainWindow.test.ts`: "holds the main window's zoom", "does not throttle the main
  window in the background", "answers window.open by the popout decision, not guardWindow's".
- Accept: `just ci`; `out/renderer/popout.html` exists after `pnpm --filter hyperion build`;
  `pnpm --filter hyperion exec vitest run src/main/popouts.test.ts src/main/mainWindow.test.ts`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/popoutPage.test.ts`.

### W03.T2 Pop Out, Dock Back, closing and raising

**Built** (2026-12-10): see "Deviations in W03.T2, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/popouts.ts` (notes 7 to 9): the dock's `popoutUrl`, `onWillClosePopoutWindow` and
`onDidOpenPopoutWindowFail`; `POP OUT` and `DOCK BACK` in `tabMenuItems`; `DockHeaderActions`,
registered as `rightHeaderActionsComponent`; `focus` raising a popout. `closePopout` and
`raisePopout` in `dockMember` and `dockIpc.ts`, each checking the main window's top frame and a
tracked name.

- Tests: `dock/popouts.test.ts`, on `dockFixture`, with `window.open` giving `secondWindow`: "pops
  a panel out at its own window's box", "takes a panel's host into a popout and back", "docks a
  whole popout back by closing its window", "docks one tab of several to the right of the main
  grid", "asks main to close a window Dockview lets go", "logs a popout that could not open",
  "asks main to raise the popout of a panel it focuses", "names a restored popout by its window,
  not its group" (a restored popout whose group ID differs from its window's name).
  `dock/DockHeaderActions.test.tsx`:
  "offers POP OUT on a main-grid group", "offers DOCK BACK on a popout's group".
  `src/main/popouts.test.ts`: "closes a tracked popout by name", "ignores a name it does not
  track", "restores and focuses a minimized popout it raises". `src/main/dock/dockIpc.test.ts`:
  "refuses a close from any frame but the main window's", "refuses a raise from any frame but the
  main window's".
- Accept: `just ci`; `pnpm --filter hyperion exec vitest run src/renderer/src/dock src/main/dock`;
  `pnpm --filter hyperion exec vitest run src/main/popouts.test.ts`. By hand on the owner's Mac
  (one display) and the development machine (X11): `POP OUT` opens `TEST PATTERN` beside the main
  window, reading `WINDOW POPOUT`; `DOCK BACK` and the window's close button each put it back
  where it was; a tab and a group's header drag from the main window into a popout and back
  (`dndStrategy: "auto"`); `LIST TEST` in a popout scrolls and takes the keyboard's focus; Tab
  reaches `POP OUT` and `DOCK BACK`, and Shift+F10 on a focused tab, the arrows and Enter pop it
  out alone.

### W03.T3 Every dock document

**Built** (2026-12-10): see "Deviations in W03.T3, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/dockDocuments.ts` (note 15); `watchStrokeProperties` reads its root's own window;
the main surface opens its document there, and the development console keeps `main.tsx`'s two
calls; `watchPopouts` opens and closes the popouts'.

- Tests: `lib/strokes.test.ts`: "sets a second window's ratio's strokes on that window's root".
  `dock/dockDocuments.test.tsx`: "runs every setup on a document that opens", "runs a setup added
  later on the open documents", "cleans each setup up as its document closes", "warms a 2D canvas
  and watches the dock's keys in each document".
- Accept: `just ci`; `pnpm --filter hyperion exec vitest run src/renderer/src/dock`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/lib/strokes.test.ts`. By hand on the
  development machine: a popout's root carries `--line-scale` and `--mark-stroke` (its developer
  tools), and F6 moves between its groups.

### W03.T4 The interface scale

**Built** (2026-12-11): see "Deviations in W03.T4, as built" under
[Risks](#risks-and-open-points).

Size M. Main: `src/main/interfaceScale.ts` and `settings.ts`; the three View `MenuEntry`s,
`MenuState.interfaceScale`, the dispatch's save, the capped floor at startup and on each change
(note 14); `interfaceScale` in `dockMember` and `dockIpc.ts`; `readMenuCommand`'s
`set-interface-scale`. Renderer: `dock/interfaceScale.ts` as a dock document setup; `main.tsx`
awaits the scale on the main surface; `DockController.run` takes `set-interface-scale` and resets
the minimums.

- Tests: `src/main/interfaceScale.test.ts`: "steps through 80, 90, 100, 110, 125 and 150%",
  "holds at either end", "caps a floor at its display's work area". `src/main/settings.test.ts`:
  "reads a saved scale", "reads another version or scale as the defaults".
  `src/main/menu/template.test.ts`: "gives Zoom In and Zoom Out the next and previous steps",
  "disables Zoom In at 150%, Zoom Out at 80% and Actual Size at 100%".
  `src/main/dock/dockIpc.test.ts`: "refuses a scale request from any frame but the main window's".
  `src/preload/dockApi.test.ts`: "hands on set-interface-scale at one of the six scales", "drops
  set-interface-scale at any other".
  `dock/interfaceScale.test.tsx`: "sets 16 px times the scale on each dock document's root", "sets
  it on a popout's document as it opens", "resets the panels' minimums". `dock/panelHost.test.tsx`:
  "hears a change of scale with no resize".
- Accept: `just ci`; `pnpm --filter hyperion exec vitest run src/main src/preload`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the owner's Mac: the
  items step the main window and a popout together, tabs scaling with panels; `TEST PATTERN`'s
  `PIXEL RATIO` stays 2 at all six and its `REM` follows; a pinch and Ctrl+wheel zoom nothing; at
  150% the main window still fits the display; the scale and its floor hold across a relaunch.

### W03.T5 The panel contract's lint

**Built** (2026-12-09): see "Deviations in W03.T5, as built" under
[Risks](#risks-and-open-points).

Size S. `.oxlintrc.json`'s override (note 16); `PanelHost`'s TSDoc states the contract; any test
panel brought under it.

- Tests: none new; `pnpm lint` runs in `just ci`.
- Accept: `just ci`. In the lane, before the commit: `window.innerWidth`,
  `new ResizeObserver(() => {})` and `x instanceof HTMLElement` added to `TEST PATTERN` each fail
  `pnpm lint` (`no-restricted-globals`); importing `useElementSize` from
  `"../../../lib/useElementSize"`, and `useStrokeMetrics` from `lib/strokes` by its relative path,
  each fail (`no-restricted-imports`); and `useRef<HTMLDivElement>(null)` and an import of
  `strokeProperties` pass.

### W03.T6 Popouts across a restart

**Built** (2026-12-10): see "Deviations in W03.T6, as built" under
[Risks](#risks-and-open-points).

Size M. `parseDockview`'s popout groups and the layout store's freeze (note 11);
`DockReport.popouts`, `parseDockReport` and `setMinimumSizes` with the frame and the cap, reported
again on a change of scale (note 10).

- Tests: W02's `src/main/dock/parseSavedLayout.test.ts`, on `parseDockview`: "keeps a popout's
  groups, grid and box", "keeps a popout's empty reference group", "reads any popout URL as the
  popout page", "drops a popout emptied of panels", "refuses a box that is not finite"; on
  `parseSavedLayout`: "keeps the popouts through the whole file".
  `src/main/dock/parseDockReport.test.ts`: "reads each popout's name and minimum".
  `src/main/popouts.test.ts`: "sets each popout's minimum with its frame, capped at its work area".
  `src/main/dock/layoutStore.test.ts`: "takes no save after the quit begins", "takes no save once
  the main window is closing". `dock/popouts.test.ts`: "reports a popout's minimum as its largest
  panel's at the current rem".
- Accept: `just ci`;
  `pnpm --filter hyperion exec vitest run src/main src/renderer/src/dock/popouts.test.ts`. By hand
  on the owner's Mac and the development machine: with two popouts open, Quit, and closing the
  main window, each relaunch with both where they were at their content sizes.

### W03.T7 The tear-out

**Built** (2026-12-10): see "Deviations in W03.T7, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/tearOut.ts`, `src/main/tearOut.ts`, `tearOut` in `dockMember` and its handler in
`dockIpc.ts` (note 12).

- Tests: `src/main/tearOut.test.ts`: "answers inside for a cursor in any HYPERION window", "puts
  the box under the cursor at the grab offset", "clamps the box to the cursor's display's work
  area", "refuses a size that is not positive and finite". `src/main/dock/dockIpc.test.ts`:
  "refuses a tear-out from any frame but the main window's". `dock/tearOut.test.ts`: "sets only
  the private type on a dragged tab or group", "asks main where a drag nothing took ended", "does
  nothing for a drag something took", "pops out the panel for a tab and the group for a header",
  "does nothing when main answers inside", "reads a drag from another window's realm".
- Accept: `just ci`;
  `pnpm --filter hyperion exec vitest run src/main/tearOut.test.ts src/main/dock`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/dock/tearOut.test.ts`. By hand on the
  owner's Mac and the development machine: a tab let go on the desktop beside the main window
  opens there under the cursor; a header's drag takes its group; a drop on the tab strip or the
  development console does nothing; a drop on a text editor inserts nothing. Two displays, the
  owner's when to hand, and Windows at two scale factors when one is: a drop on the second display
  opens inside its work area.

### W03.T8 Showing a panel whose popout has closed

**Built** (2026-12-11): see "Deviations in W03.T8, as built" under
[Risks](#risks-and-open-points).

Size S. The popout place and `parseHiddenPlaces` keeping it; Show's path through
`restoredBox`, `restoredBox` in `dockMember` and `dockIpc.ts` (by `parseScreenBox`), and main's
`restoredBoxAnswer` (note 13).

- Tests: `dock/placement.test.ts`: "records the box of a popout a panel is hidden from".
  `dock/dockController.test.tsx`: "shows a panel whose popout has closed in a new popout at its
  box", "shows it in the main window when its display is gone", "shows it in its group while its
  popout is open". W02's `src/main/dock/parseSavedLayout.test.ts`, on `parseHiddenPlaces`: "keeps
  a hidden place's popout box", "drops a hidden place's box that is not finite".
  `src/main/tearOut.test.ts`: "answers connected and clamped for a box on a display", "answers
  gone for a box on no display".
  `src/main/dock/dockIpc.test.ts`: "refuses a restored box from any frame but the main window's",
  "refuses a box its parser refuses".
- Accept: `just ci`; `pnpm --filter hyperion exec vitest run src/renderer/src/dock src/main`. By
  hand on the owner's Mac: hiding `TEST PATTERN`, alone in a popout, closes the popout, and showing
  it from View > Instrument Panels reopens it there.

### W03.T9 File > Close Window

**Built** (2026-12-10): see "Deviations in W03.T9, as built" under
[Risks](#risks-and-open-points).

Size S. `src/main/menu/focusedWindow.ts` and `MenuState.focusedWindow`, kept at each focus and
blur; Close Window and macOS's File menu in `menuTemplate`; `close-dev-console`; the controller's
`close-popout`; `readMenuCommand`'s `close-popout` (note 18).

- Tests: `src/main/menu/focusedWindow.test.ts`: "reads the main window", "reads a popout by its
  name", "reads the development console", "reads none with no window focused".
  `src/main/menu/template.test.ts`: "gives Close Window CmdOrCtrl+W in File on every platform",
  "gives macOS a File menu holding Close Window", "sends close-popout for a focused popout",
  "closes a focused development console", "disables Close Window on the main window", "disables
  Close Window with no window focused". `src/preload/dockApi.test.ts`: "hands on close-popout with
  its name", "drops close-popout without a name". `dock/dockController.test.tsx`: "docks a popout
  back on close-popout".
- Accept: `just ci`; `pnpm --filter hyperion exec vitest run src/main/menu src/preload`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/dock/dockController.test.tsx`. By hand
  on the owner's Mac: Cmd+W docks a popout back, closes the development console, and is disabled
  in the main window; on the development machine Ctrl+W does the same, the popout's menu bar
  hidden until Alt.

### W03.T10 The popout's status line, a draft

**Built** (2026-12-10): see "Deviations in W03.T10, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/PopoutStatusLine.tsx` in `DockHeaderActions`, the status area shared with
`HeaderStrip` (note 17); the guide's draft entry under "Layout", for the UX review agent.

- Tests: `dock/PopoutStatusLine.test.tsx`: "shows the link state and the time", "shows the mode
  banner while a mode holds". `dock/DockHeaderActions.test.tsx`: "puts the status line on a
  popout's top-right group alone", "puts none in the main window".
- Accept: `just ci`; `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; the UX review
  agent's ruling recorded in Risks. By hand on the owner's Mac: with the main window minimized, a
  popout's `UTC` keeps counting (note 6).

## Verification

Every task's acceptance passes, and `just ci` after each. Then one run by hand on the owner's Mac
(one display, a packaged tree at the landing branch's version) and on the development machine
(X11): Pop Out, Dock Back, the cross-window drag, the tear-out, closing and relaunching with
popouts, the six scales, Close Window, a panel shown back into a popout, raising it by its focus,
and the status line with the main window minimized. The two-display and mixed-scale runs wait for
the owner's hardware, as R07.T21's does, and are recorded here when run.

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction** ("Popout windows"): the allow-list can't take "a name that has the
  dock's prefix": the dock's ID is Dockview's page-wide counter, which no option sets and
  StrictMode's second mount advances in development. It takes the name's form, `isPopoutName`
  (Design note 2).
- **Brainstorm correction** ("Dragging out", step 4): "Ctrl+M's docking" is not the keyboard's
  path. In 8.11.1 `keyboardNavigationService.ts` and `keyboardDockingService.ts` are in the
  commercial `packages/dockview-enterprise`, and core's `AllModules` registers neither (W02 and W04
  agree). The keyboard and accessible paths to Pop Out and Dock Back are HYPERION's own: the
  group header's button and the tab's context menu opened by Shift+F10 (Design note 9).
- **Brainstorm correction** ("Popout windows"): `overrideBrowserWindowOptions` can't give a popout
  "a minimum size from its panels". Main answers `window.open` before the renderer has said which
  panels the window will hold, so the options carry no minimum, and main sets it once the window
  exists, from `DockReport.popouts` (Design note 10).
- **Brainstorm correction** ("Showing and hiding panels"): a panel whose popout closed, and whose
  neighbour now stands in another popout, is shown beside that neighbour without asking main. A
  panel whose popout still stands, a split one that lost the panel's group, is shown in that
  popout. The brainstorm's lean, a new popout at the old bounds, holds where the popout has closed
  and the neighbour stands in the main window, or none is found (the decision agent's ruling,
  val-w03-t8, 2026-12-11; W03.T8 as built).
- **For the README.** `INTERFACE_SCALES` lives in `src/main/interfaceScale.ts`, since main steps
  and saves the scale; `dock/interfaceScale.ts` keeps the root font size. New homes:
  `dock/dockDocuments.ts`, `dock/DockHeaderActions.tsx`, `dock/tearOut.ts`,
  `src/main/tearOut.ts`, `src/main/settings.ts` and `src/main/menu/focusedWindow.ts`.
  `parseDockview`, `parseHiddenPlaces` and `readMenuCommand` are extended by W03 too.
- **The quit's last 250 ms.** The layout store's freeze refuses W02's `pagehide` save, so a change
  made in the 250 ms before a quit is lost. W02.T8.b's check by hand and W02's matching Risk say
  so: a change made more than 250 ms before the quit is kept.
- **Dockview in a popout runs on the opener's frames.** `watchElementResize` and its animation
  frames are the opener's globals (`dom.ts`), so a popout's own layout may lag while the main
  window is minimized. W05's minimized-opener check covers it.
- **Late stylesheets.** Vite's hot updates restyle the opener alone: reopen a popout in
  development.
- **Touch and pen.** Under `"auto"` touch and pen drags run on pointer events (`options.ts`'s
  `dndStrategy`), which fire no HTML5 `dragend`: they never tear out, and Pop Out stays.
- **The tear-out's edges.** Escape with the cursor outside every window tears out too. A drop on
  another application above a HYPERION window's bounds counts as inside, since bounds know no
  stacking order. macOS slides a cancelled drag back before `dragend`, so the popout opens a moment
  late. Mixed scale factors on Windows may offset DIP across displays; `dipToScreenPoint` is used
  only if the check finds an offset.
- **Group IDs.** A hand-edited layout whose group IDs aren't UUIDs fails the allow-list, and its
  popouts dock into the main grid with `blocked` logged.
- **Below the floor.** At 125% and 150% on a laptop the floor is capped at the work area, so the
  main window and a popout can be smaller than 80 × 45 rem; the guide's "Accessibility" lets a
  console hold parts back there.
- **Shared components in other windows.** `ConsoleFrame`'s focus repair reads the global
  `document` and tests `instanceof HTMLElement`, so it isn't popout-safe; the status line takes
  only the status area's components. The lint reaches `dock/panels/` and two helpers, and a
  helper bound to the opener added elsewhere needs its line.
- **Facts not verified by running:** the chain from a tab's `onDragStart` to `onWillDragPanel`
  being synchronous (read in parts; the text-editor drop checks it); `POP OUT` of a tab already in
  a popout; `getPopouts()`'s fields, read from the event's fire site; a popout's elements under the
  dev server (T2's look by hand); Chromium firing `contextmenu` on Shift+F10 at a focused tab. T1
  and T5 settled the rest (their records).
- **Deviations in W03.T5, as built (2026-12-09).** The override sits in the root `.oxlintrc.json`,
  whose globs oxlint matches from the config's directory, so its `files` is
  `apps/hyperion/src/renderer/src/dock/panels/**`, with `excludeFiles` `**/*.test.ts` and
  `**/*.test.tsx`. At oxlint 1.83.0 a type-only reference to a restricted name passes (the panels'
  `Element`, `HTMLElement` and `KeyboardEvent` annotations), and `TEST PATTERN` and `LIST TEST`
  passed as built, so no panel changed. The `useElementSize` pattern takes `allowTypeImports`, so
  `ElementSize` imports as a type. The lane check behaved as the Acceptance says.
  - Not covered, for the plan that builds the first real panel: `lib/useScrollMetrics` and
    `lib/textEntry`'s `isTextEntry` (its `instanceof HTMLInputElement`) are bound to the opener
    too, and components that wrap a bound helper (`SpatialView`, `LegendSymbol`) pass the lint.
- **Deviations in W03.T1, as built (2026-12-09).**
  - `PopoutWindows` has T1's `track`, `get`, `nameOf` and `all`; T2 adds `close` and `raise`, and
    note 10's task `setMinimumSizes`. `TrackedWindow` holds T1's calls alone (`id`, `getBounds`,
    `setBounds`, `once`, and `webContents`' `setZoomMode`, `setBackgroundThrottling`,
    `setWindowOpenHandler` and `on`), narrow interfaces as `navigation.ts`'s, which later tasks
    widen. `PopoutWindows` takes `{ context, openExternal }`, `context()` being `index.ts`'s
    `popoutContext()`, read at each `track`, as `openMainWindow`'s `popoutContext` is at each
    request. The frame's clamp of Design note 4 is `track`'s first step.
  - A popout request is also denied unless its features are exactly `top`, `left`, `width` and
    `height`, each once as `key=number`, giving a box `parseScreenBox` takes, and unless its URL is
    the page itself (a fragment aside, as its guard compares). Electron turns any other feature
    into a window option, so the validation found `show=no`, `opacity=0`, `focusable=no` and
    `minWidth=5000` applied. Dockview writes exactly the four, and logs a denial as `blocked`.
  - `popoutOptions` also pins each window option a features string can name: shown, framed,
    opaque, focusable, closable, movable and resizable; never above others, in kiosk mode or
    larger than the screen; minimum 0 and maximum 16,384 DIP. `fullscreen` is left unset, since
    an explicit `false` hides macOS's full-screen button, and `fullscreenable` is pinned `true`.
  - Electron 45 doesn't apply a `window.open` child's `backgroundThrottling: false` from the
    handler's options: a built run's popout read `getBackgroundThrottling()` `true`, so `track`
    calls `setBackgroundThrottling(false)`, and the option stays.
  - `openMainWindow`'s opening gains `popouts` and `popoutContext`.
    `openAnswer(decision, details, openExternal)` turns a decision into Electron's response,
    logging a denial. `navigation.ts`'s `externalLinksOnly(openExternal)` is the deny-but-web-links
    handler that `guardWindow` and a popout's guard share; `openAnswer` hands web links to it.
  - In a pod, headless on the built run: `out/renderer/popout.html` is the source's bytes. A
    `window.open` of `/popout.html` under a popout name opened, clamped from (5000, 5000) to the
    primary's centre, zoom held, unthrottled, with no `window.hyperion`, its own `window.open` and
    navigation off the page refused. The page under another name, and `index.html` and
    `smoke.html` under popout names, were denied. That settles `setZoomMode("disabled")` on a
    `window.open` child. Vite 8.3.0, serving `src/renderer` as electron-vite's renderer server
    does, gave `/popout.html` as the source's bytes, with no script, where `/` carries
    `/@vite/client`.
- **Deviations in W03.T2, as built (2026-12-10).**
  - Dock Back of one tab of several moves it into a group added at the main grid's right
    (`api.addGroup({ direction: "right" })`), since a panel's `moveTo` with no group keeps it in
    its own; a group's `moveTo({ position: "right" })` adds the right-hand group by itself and
    moves the group's panels into it.
  - `dock/popouts.ts` also gives `popoutWindowOf(group)`, `popoutNameOf(group)` (the window's own
    `name`), `popoutBox(item)`, `inPopout(item)` and `canPopOut(api, item)`; `PopoutItem` is a
    panel or a group. `DOCK_OPTIONS` takes `popoutUrl: POPOUT_URL`, so a restored popout opens it
    too. `DockBridge` gains `raisePopout` and `closePopout`, and `Dock` runs `watchPopouts`.
  - The tab's menu lists `POP OUT`, `DOCK BACK`, then `HIDE`. Dockview's menu takes no key (W02's
    Risks; the keyboard-path ruling, val-w02-step3, 2026-12-09), so `DockHeaderActions`'
    `.control` is the keyboard's path. It reads `PENDING`, held back, while its window opens, and
    its focus ring is inset. The guide drafts its entry and `POP OUT` and `DOCK BACK`'s rows.
    `PopoutWindows.raise` is `raiseWindow`'s, so `TrackedWindow` gains `show`.
    `PopoutWindows.close` and `raise` let an untracked or destroyed window be, and `dockIpc.ts`
    refuses a name that isn't a string.
  - In a pod, headless on the built run: the tab menu's `POP OUT` opened `TEST PATTERN` in a popout
    reading `WINDOW POPOUT`; `DOCK BACK`, and the window's close by main, each put it back in its
    place; a minimized popout came back restored and focused on the dock's `focus-panel`. While a
    popout stands, main logs that a save "leaves out 1 entry": W02's `parseDockview` keeps no
    popout groups until T6.
  - The popout page's `body` carries the dock's theme class, `dock-theme`. Dockview 8.11.1
    carries into a popout only a `dockview-theme-*` class it finds above the main grid, so no
    `.dock-theme` rule reached a popout: its tabs were Dockview's, mixed case at 16 px, with no
    strip or group ground. With the class, every `.dock-theme` rule, W02's and any later, reaches
    a popout as it reaches the main grid. In the pod the popout's tab, strip, group, `HIDE` and
    `DOCK BACK` read the main window's computed styles. `popoutPage.test.ts` holds the page to
    `HYPERION_DOCK_THEME.className`.
  - Checks by hand still to run, on the owner's Mac and the development machine (X11), which the
    pod's run stands in for: `POP OUT` beside the main window, the close button, a tab and a
    group's header dragged both ways, `LIST TEST` scrolling and taking the focus in a popout, and
    Tab reaching `POP OUT` and `DOCK BACK`. The Shift+F10 check is void: the menu takes no key,
    so the keyboard pops out a whole group from its header, and one tab alone only with W07's own
    tab menu (the owner's ruling, 2026-12-10). Design note 9's Shift+F10 path is superseded.
  - The shared test fake `test/popoutWindows.ts` stubs `window.open` with second windows named as
    Dockview asks: `popoutWindows({ holdLoad })`, each window's `load()` and `closes()`,
    `poppedOut(api, item, opened)` and `nthPopout(opened, index)`. `test/fakeDock.ts` records
    `closed` and `raised`. `popOut(api, item)` always takes `popoutBox(item)`; T7 and T8 widen it
    with a box of their own.
- **W03.T2, the validation's fixes (2026-12-10, val-w03-t2).**
  - A popped-out group leaves its source group empty and hidden in the main grid (Design note 11).
    That group kept its `POP OUT`, out of sight and in the main window's Tab order, and pressing it
    brought an empty group into the main grid. Now `DockHeaderActions` offers nothing on a group
    with no panels or one not shown (`api.isVisible`, heard on `onDidVisibilityChange`), and
    `canPopOut` and `popOut` refuse a group with no panels.
  - The pending state is the group's, in `popouts.ts` (`isPopoutOpening(item)`,
    `onPopoutOpening(listener)`), not one header's React state. `popOut` refuses anything of a
    group whose popout is opening, and `canPopOut` reads it for the tab's menu, so the menu's
    `POP OUT` opens no second, empty window while the header reads `PENDING`.
  - Once a popout opens, `popOut` focuses its item's shown tab in the new window through W02's
    `focusTab`, so the keyboard's focus follows the group and shows.
  - The places read the popouts' groups too (found by lane w01-t2, building W03.T6).
    `placesOf` reads the main grid alone, so the controller's `#readPlaces` took a popped-out panel
    as hidden: a first copy gained a hidden place, and a further copy's state was discarded as it
    popped out.
    - `placement.ts`'s `popoutPlacesOf(groups)` gives each popout panel its popout group and index,
      with no neighbour, until W03.T8 gives a popout a place of its own.
    - A panel hidden from a popout is shown again on the right of the main grid, never at its old
      main-grid place, whose group stands hidden and empty while the popout does.
    - Tests (`popouts.test.ts`): "keeps a further copy's state as it pops out" and "gives a
      popped-out first copy no hidden place".
  - Tests: "offers nothing on the hidden group a popout left", "moves the focus into the popout"
    and "opens no second window from the tab's menu while the header's is pending"
    (`DockHeaderActions.test.tsx`); "refuses to pop out an empty group" (`popouts.test.ts`).
  - The guide's drafts: `PENDING` also stands for a popout window's opening, the header's
    `POP OUT` alone reads it, a group with no panels carries no action, and the header is the
    keyboard's way for a whole group only. The `DOCK BACK` row no longer cites `DOCKED`, which the
    word list doesn't hold.
- **Ruled 2026-12-10 (val-w03-t2, as the UX decision agent).**
  - `POP OUT` and `DOCK BACK` stand as drafted. The brainstorm names the menu's items "Pop Out,
    Dock Back and Hide", and two unlike verbs keep the commands hard to confuse. If a ship `DOCK`
    command or the `DOCKED` status ever stands in the dock's chrome or in one list with them,
    `DOCK BACK` is renamed then.
  - A popout that fails to open stays logged in W03.T2 (Design note 7), the group staying where it
    was and `POP OUT` returning. W07 shows its reason on screen, with its drafts of the dock's
    outcome words, before a built run offers its first real panel; W03.T10's status line, in a
    popout a failure never opens, doesn't.
  - Silence in the dock's live region through pop out and dock back stands; words for them are
    W07.T1's announcer's.
- **Deviations in W03.T9, as built (2026-12-10).**
  - `focusedWindowOf(focused, { main, devConsole, popoutName })` takes the windows themselves,
    compared by identity (`AppWindows<W>`), in place of the Provides' `KnownWindows` (`mainId`,
    `devConsoleId`, `nameOf`) and a focused ID: `getFocusedWindow()` hands the window, and main
    holds the main window and the console as windows; a popout alone is looked up by its ID
    (`popouts.nameOf(window.id)`). A focused window that is none of the three reads `none`.
    `installApplicationMenu`'s host gains `focused()`, and `sameMenuState` compares it with
    `drawsAlike`, which takes the main window and none as one, both disabling Close Window, so
    that leaving the app and coming back doesn't set the Linux menu bar again; a later item that
    tells them apart widens `drawsAlike`. The menu is also drawn again when any window closes,
    since a focused window's closing may hand the focus on with no `browser-window-focus`
    (headless Ozone's does). `MenuWindow` gains `on("closed")` and `ConsoleWindow` `close()`.
  - `MenuAction` gains `close-dev-console` (`menuDispatch`'s `closeDevConsole`, and
    `DevConsole.close()`); `MenuCommand` gains `{ kind: "close-popout"; name }`. The item disabled
    on the main window or with none focused carries `close-dev-console`, which Electron never
    dispatches. The accelerator is `template.ts`' `CLOSE_WINDOW_ACCELERATOR`.
  - File on Windows and Linux reads Close Window, Settings… and Exit, a separator between each;
    macOS's File holds Close Window alone. W06's Import and Export go above Close Window.
  - The controller's `close-popout` closes the named popout's window (`popoutWindowOf`), so that
    Dockview docks each of its groups back once; a name no popout bears is let be.
    `readMenuCommand` takes a non-empty string name.
  - In a pod, a headless built run with `--dev-console`, driven through the main process's
    inspector: Close Window was enabled on the focused console; `POP OUT`, then Close Window on
    the focused popout, docked `TEST PATTERN` back and closed the window; Close Window then closed
    the console; it was disabled on the main window and with nothing focused; the main window's
    close exited 0. Still to run: ⌘W and Ctrl+W themselves on the owner's Mac and the development
    machine, with the popout's menu bar hidden until Alt.
- **Deviations in W03.T7, as built (2026-12-10).**
  - The size sent is the dragged item's group's whole box, tab strip included, for a tab and a
    header alike (T2's `popoutBox` measure), not note 12's content box, so the popout's own strip
    leaves the panel its size. The grab offset runs from that box's top left, in the drag's window,
    and main holds it within the box. A `ScreenBox` is the frame's top left, so the tab lands a
    title bar below the grab point: the check by hand judges it.
  - After main answers, `watchTearOut` pops out an item that still stands through `popOut`, which
    takes the tear-out's box as an optional third argument (T2's record) and keeps T2's refusals,
    `PENDING` and the focus's move: a drag of all a popout holds, let go outside, does nothing
    (lean, 2026-12-10; its window's title bar moves it). W04's lock check goes beside these checks.
  - `main/tearOut.ts` exports `DipPoint` and `TearOutWindow` (`getBounds`, `isVisible`,
    `isMinimized`); `index.ts` hands it `BrowserWindow.getAllWindows()` and
    `getDisplayNearestPoint`'s `{ id, workArea }`. `DockHandlerDeps` gains `tearOut(request)`; the
    channel refuses a request out of shape with a log line; the preload's `readTearOutAnswer` reads
    an answer out of shape as `inside`. `DockBridge` gains `tearOut`; `fakeDock` gains a `tearOut`
    option (inside unless given) and `tearOuts`.
  - Settled by test on Dockview 8.11.1's real drag source: `onWillDragPanel` fires within the tab's
    `dragstart`, so `PANEL_DRAG_TYPE` is the drag's only type (a fact Risks listed unverified).
  - In a pod, headless on the built run, with a temporary patch since reverted (the console given a
    dock bridge, the main window `nodeIntegrationInSubFrames`): the main window's top frame was
    answered; a subframe of it (`app://hyperion/popout.html`) and the console were refused, main
    logging each.
  - Checks by hand still to run, on the owner's Mac and the development machine (X11), as the
    task's Accept lists them: the drag itself, beside the main window and by a header; a drop on
    the tab strip, the console and a text editor; macOS's slide-back; two displays; Windows at two
    scale factors.
- **Deviations in W03.T6, as built (2026-12-10).**
  - `DockviewLayoutJson.popoutGroups` keeps Dockview's two forms, `DockviewPopoutGroupJson`
    (`data`) and `DockviewPopoutGridJson` (`grid`), each with an optional `gridReferenceGroup`
    and `position: ScreenBox | null`, told apart by `"grid" in`. No `url` is kept: the parser
    leaves the layout's out, and `dockviewLayout` gives Dockview `POPOUT_URL`, as
    `savedDockview.test.ts`'s "keeps no page a layout names" holds. Main can't import the
    renderer's `POPOUT_URL`, since `dock/popouts.ts` needs the DOM's types.
  - A box that isn't four finite numbers refuses the dock part. A finite box `parseScreenBox`
    refuses is kept `null` and counted: Dockview then asks for a 0 size, main denies it, and the
    groups dock back. A one-group popout's goes to the group it came from. A split popout with no
    box keeps no `gridReferenceGroup`, since Dockview docks its groups into the main grid and would
    show the empty group they came from (W03.T6's validation, 2026-12-11).
  - The main grid keeps an empty group that a kept popout names, forced hidden. A popout's
    reference to a group that the main grid doesn't keep is dropped. `activeGroup` may be a
    popout's group.
  - The controller also reports at `onDidAddPopoutGroup` and `onDidRemovePopoutGroup`, since a
    restored popout opens with no change of structure. `popoutReports(api, remPx)` is in
    `dock/popouts.ts`. W03.T4 need only set the rem before `run` ends: its last report then sends
    the new minimums, and T4's tests gain "reports each popout's minimum at the new scale".
    `parseDockReport` refuses a report with no `popouts` list.
  - `TrackedWindow` gains `getSize`, `getContentSize` and `setMinimumSize`. Main calls
    `setMinimumSizes` at each report it accepts. It reads the frame and the cap each time (the
    work area of the display the window overlaps most) and keeps no minimums, so W04.T4 keeps the
    last ones for its unlock.
  - `LayoutStore.freeze()` takes no save after it and runs the profile store's `flushSync`.
    `LayoutSaveAnswer` gains `frozen`, which `dockIpc.ts` doesn't refuse. The store logs one line
    for the first save it lets go. `index.ts` calls `freezeAtQuit(layouts, { app, mainWindow })`.
    The freeze is never lifted, so a quit that something cancels (W04's Design note 10) leaves
    later changes unsaved for the rest of the run.
  - In a pod, headless on the built run (a 1920 × 1080 screen): a popout came back after Quit,
    and two after closing the main window, under their saved names, read from `window.name`, at
    their boxes and minimums. Dock Back after a relaunch went to the empty group. A change 400 ms
    or more before the quit was kept, and one 100 ms before was lost.
  - Checks by hand still to run, on the owner's Mac and the development machine (X11): two
    popouts across Quit and across closing the main window, each back where it was at its content
    size, its frame included in its minimum.
  - The validation's fixes (the owner's checks, 2026-12-23): a popout's splitter dragged by the
    pointer told Dockview's API nothing, so it was saved only with the next change in the main
    grid. `DockController.watchSashes()` (`sashDrags.ts`, a dock document setup) takes each drag's
    end as a change of geometry: the title's comparison (W06's note 8), then the save. Headless,
    it was saved in a second and kept by a quit 400 ms after.
  - The validation's fixes (val-final, 2026-12-23): a split popout whose origin had gone was saved
    with no `gridReferenceGroup`, and 8.11.1 took its own first group as origin, so its last panel
    was lost at a dock back or a close, and a hide recursed. `dockviewLayout(kept, newId)` now
    gives each such popout with a box a hidden empty group at the end of the main grid, which it
    names; saved with it, it isn't added again. Its ID is the dock's `newGroupId`'s, a UUID none of
    the layout's groups holds: once a dock back fills it, a move can carry it whole into a popout
    as its first group, which names that popout's window, and `isPopoutName` takes only UUIDs. A
    panel docked back into it comes back at the main grid's right, at its minimum width. A
    one-group popout needs none, as Dockview puts it back itself; one with no box gets none.
    Headless, by the verdict's steps and a relaunch: no panel lost and no error at a dock back, a
    close, a hide, a reset or Restore Previous Layout.
  - The validation's last fix (val-last, 2026-12-23): a move could carry into a popout the group
    it came from, and its last panel's leaving recursed in `doRemoveGroup`. `keepOriginsOut`
    (`dock/popoutOrigins.ts`) hears `onDidMutateLayout` and moves such a group's tabs into a fresh
    group, every share and the active group kept, before the layout change reads it.
  - The validation's fix (val-last2, 2026-12-23): a hide or a move into a popout could leave only a
    column of hidden origins, made the root at 0 px, so main refused every save. `keepGridSized`
    (`dock/gridSize.ts`) hears `onDidMutateLayout` and lays it out at `DockControllerOptions.dockSize`.
- **Deviations in W03.T8, as built (2026-12-11).**
  - `PanelWindowPlace` is a union, its popout member `{ kind: "popout"; box: ScreenBox }`.
    `restoredBox` is on `hyperion:dock:restored-box`. `DockHandlerDeps` gains `restoredBox(box)`,
    which `index.ts` answers from `screen.getAllDisplays()`. The channel refuses a box
    `parseScreenBox` refuses, with a log line. The preload's `readRestoredBox` reads an answer out
    of shape as `gone`. `DockBridge` gains `restoredBox`. `fakeDock` answers `connected` at the box
    asked unless its `restoredBox` option gives an answer or `refused`, and records
    `restoredBoxes`.
  - `restoredBoxAnswer(box, displays)` answers `connected` where the box overlaps a work area, not
    a display's bounds, since `DisplayArea` holds only the work area, as the clamp does
    (`windowBounds.ts` exports `overlapArea`). The box goes on the display it overlaps most.
  - `placesOf` reads the popouts from the kept form (W03.T6), replacing W03.T2's
    `popoutPlacesOf`. Each place takes its popout's `position` as its box, its neighbours of its
    own window, and a popout with no box gives main-window places. A panel hidden from a popout
    that stands goes back into its group there, no longer to the main grid's right.
  - `dockShapeOf` leaves out hidden groups and takes in the popouts' groups, which W07's `full`
    and `heightPx` meet too. A panel hidden from a group that later popped out whole was shown into
    that group, now empty and hidden (found by this lane); it is now shown beside its neighbour.
  - Show asks `restoredBox` only for a popout place whose group is gone and whose `showPosition`
    lands outside every standing popout. Where it lands beside a neighbour in a popout, the panel
    goes there unasked (lean, 2026-12-11): a split popout that lost the panel's group still stands,
    and note 13's path would open a second window at its box. Otherwise, at main's answer, the
    place is read again, the panel is added by W02's rule and popped out at the box main answers
    (`popOut(api, panel, box)`), or left where added on `gone`, a refusal or no bridge. A second
    show while main answers does nothing, nor does an answer after `dispose` or a `restore`.
  - The answer checks no lock: W04's lock check goes beside its `isShown` check in
    `#showInPopout`.
  - `hide` reads the places first, and the controller reads them again at
    `onDidPopoutGroupPositionChange` and `onDidPopoutGroupSizeChange`. A tab's `HIDE`, its menu's
    `HIDE` and Delete close the panel without `hide`, so they keep the box Dockview last told: it
    tells a move 100 ms after it ends, polled on the opener's frames, so none while the main window
    is minimized (W05's minimized-opener check).
  - `parseHiddenPlaces` keeps a place whose box `parseScreenBox` refuses, in the main window, and
    counts the box as left out.
  - In a pod, headless on the built run (a 1920 × 1080 screen):
    - A popout moved to (300, 200) at 700 × 500 closed when `TEST PATTERN`, alone in it, was hidden
      from View > Instrument Panels. Showing it reopened a popout at that box, before a relaunch
      and after one.
    - `LIST TEST`, hidden from `TEST PATTERN`'s group before that group popped out, was shown into
      the popout beside `TEST PATTERN`.
    - A panel reopened in a popout left Dockview's empty, hidden group at the main grid's right
      while the popout stood, as Pop Out of a lone tab does; three hide-and-show cycles left one.
  - Checks by hand still to run, on the owner's Mac (the task's Accept): hiding `TEST PATTERN`,
    alone in a popout, closes the popout, and showing it reopens it there.
- **W03.T8, the validation's fixes (2026-12-11, val-w03-t8).**
  - A split popout that still stood, its panel's group gone and that panel's neighbour hidden or
    docked back, got a second window opened over it when the panel was shown, and the stacked
    window was saved across a quit. The controller now keeps the popout window each hidden first
    copy left, for the run alone. While that window stands, the panel is shown in it, split to the
    right of one of its groups' active panel. After a restart, the popout standing at the
    place's very box counts as the one it left. Otherwise note 13's path runs.
  - Tests (`dockController.test.tsx`): "shows it in its popout, not a second window over it, its
    neighbour gone to the main window", "shows it in the popout standing at its very box after a
    restart", "shows it in the popout it left though that has moved since", and, for the move
    listener, "keeps the box a popout was moved to, hidden from its tab".
- **W03.T2, the second validation's fixes (2026-12-11).**
  - **`DOCK BACK` while a tab pops out of its popout.** The header gave a popout group's `DOCK BACK`
    `aria-disabled` while a popout from its group opened, one of its tabs popping out from the tab's
    menu, yet a press still docked the whole popout back, the tab on its way out among it.
    - Now `dockBack` docks nothing back while `isPopoutOpening(item)`, and the header's `DOCK BACK`
      reads `PENDING` meanwhile, as the main grid's `POP OUT` does.
    - The tab's menu offers no `DOCK BACK` then, as it offers no `POP OUT`.
    - Tests: "reads PENDING for DOCK BACK, docking nothing back, while a tab pops out of its popout"
      (`DockHeaderActions.test.tsx`); "offers neither while another tab of its popout pops out"
      (`tabMenu.test.tsx`).
  - **The watermark with every panel popped out.** The main grid read its `NO PANELS SHOWN`
    statement, which is false: the panels are shown, in popouts.
    - `DockWatermark` hears the dock's layout (`onDidLayoutChange`). While any popout holds a panel
      it reads `PANELS IN POPOUTS: choose DOCK BACK in one to bring its panels here`, the ruling's
      words below.
    - The main grid's watermark and the one each hidden, empty source group mounts read alike.
    - Test: "says the panels stand in popouts once every one is popped out"
      (`DockWatermark.test.tsx`), through the real dock.
  - **The pod's run.** Headless, on the built run, with both groups popped out by their headers:
    the main window read `PANELS IN POPOUTS: choose DOCK BACK in one to bring its panels here` and
    offered no header action. With one docked back, its panel stood in the main grid again and the
    statement went. The race of a tab popping out while `DOCK BACK` is pressed is jsdom's to test:
    a window opens too fast to press meanwhile.
- **Ruled 2026-12-11 (val-w03-t2-second, as the UX decision agent).**
  - **(a) The third statement** stands as drafted: `PANELS IN POPOUTS: choose DOCK BACK in one to
bring its panels here`.
    - Its state is upper case and its sentence mixed case, through `StatusText`, as its siblings.
    - `ALL PANELS IN POPOUTS` is refused: four words, past "three words or fewer", and "all" is
      false while another panel is hidden.
    - `DOCK BACK in a popout brings its panels here` is refused: the siblings give the action as a
      command.
    - It names no View > Instrument Panels: once every panel the build offers stands in a popout,
      the clause would be false. If the owner wants the menu named, the clause (`..., or show one
under View > Instrument Panels`) is added only while the menu would show a panel into the
      main grid.
  - **(b) Pending.** While a popout from a group opens, that group's header action reads `PENDING`,
    held back with `aria-disabled`: `POP OUT` on a group of the main grid, and `DOCK BACK` on a
    popout's group. The pending state is the group's (`isPopoutOpening`).
    - A popout's group carries no `POP OUT`, and one of its tabs pops out only from the tab's menu,
      which closes once chosen. A held-back `DOCK BACK` would show the pending pop-out nowhere and
      would owe a reason.
    - The tab's menu leaves `DOCK BACK` out meanwhile.
    - This replaces val-w03-t2's draft "the header's `POP OUT` alone reads it".
  - **(c) The main grid speaks** while it is empty and panels stand in popouts: an empty work area
    with no statement reads as a fault or a lost layout.
  - **Wording.** The draft marks came off the statement, and "but nothing is hidden" became "though
    its panels are shown", since a panel can be hidden while the others stand in popouts.
  - **Not covered**, for the owner's checks: the statement at 1920 x 1080 and 1280 x 720; the
    header's `PENDING` during a real window's opening on the owner's Mac and on X11; and the popout
    window's own close button while one of its tabs pops out, Dockview's close path, which
    `dockBack`'s check doesn't cover.
- **Deviations in W03.T10, as built (2026-12-10).**
  - **Its size.** The UX ruling below made T10 larger than the plan's S: a measured give-way
    (`dock/statusLineFit.ts` and its tests, and the line's own measuring), a region of its own and
    the guide's amendments, about M. The give-way can be taken out again, the ruling binding until
    then (main, 2026-12-10).
  - **The shared parts.** `components/StatusArea.tsx`'s `StatusArea` draws `ModeBanner`,
    `GraphicsModeBanner`, `UtcClock` and `LinkStatus` in the strip's order.
    - The mode banner first left `HeaderStrip`'s markup for `components/ModeBanner.tsx`, as
      W01.T4.a's record says.
    - `StatusAreaState` (`linkStatus`, `modeBanner`) is what it shows; `StatusAreaProps` adds `cut`,
      the parts a popout's narrow header leaves out; `StatusAreaPart` names the four.
    - `HeaderStripProps` extends `StatusAreaState`.
  - **The values in a popout.** `MainWindow` makes one `StatusAreaState`, kept while the link's
    state holds, gives it to `HeaderStrip`, and provides it around the dock as
    `components/statusAreaContext.ts`'s `StatusAreaContext`. `PopoutStatusLine` reads it through
    `useStatusArea()`, which throws with no provider, and its graphics banner reads
    `GraphicsStatusProvider` through Dockview's portals.
  - **The corner.** `dock/popoutCorner.ts`'s `cornerGroupOf(groups)` and `holdsPopoutCorner(api,
group)`: of the groups whose right edges meet the rightmost, within 1 px, the topmost; a lone
    group holds it whatever its box, and no main-grid group does. `DockHeaderActions` hears it at
    the dock's `onDidLayoutChange`, which a popout window's resize fires too, and the group's
    `onDidLocationChange`. Its actions are a `div`, since the line's `section` and the clock's `p`
    are no phrasing content.
  - **The give-way** (the ruling's (c)). `statusLineFit.ts`'s `partsGivingWay(room, previous)`:
    the time, then the graphics mode banner, each while the tab strip stands whole; then the tab
    strip's room; last the link status. Once the tabs clip, Dockview's overflow dropdown stands
    beside the controls, so the link goes where the line wouldn't stand beside both. A part comes
    back with `1rem` to spare.
    - **Widths.** Each part counts at the widest form it can take, measured in the line's own
      styles from a hidden, `aria-hidden` sizer: the four link labels, the graphics banner's two
      forms, and `UTC 00:00:00`. Nothing depends on what has been seen, so a line opened with the
      link up, or mounted again on another group, reckons the same. The dropdown counts at least
      `3rem`, or wider once measured so.
    - **When.** `PopoutStatusLine` measures before paint at each render, and at each resize of the
      header or itself, through its own window's `ResizeObserver` and `flushSync`. It measures only
      once its own rule holds (`display: flex`): a popout's first render comes before Dockview has
      copied the stylesheets in, when an unstyled clock is as wide as the window.
    - **The link's slot.** The link status stands in a slot as wide as its widest label, its label
      at the start (`--popout-link-px`, the ruling's follow-up below), so that nothing beside it
      moves as its label changes.
    - **Empty.** A line with every part gone and no mode holds nothing: it names no region and
      takes no padding (`.popout-status--empty`).
    - `.dock-actions .control` never wraps or shrinks.
    - **Drag room overruled.** The first review's "2rem of empty header to drag the group by" was
      built, then overruled by the UX re-review: it gave parts way while everything fitted.
  - **Tests beyond the plan's.**
    - `DockHeaderActions.test.tsx`: "moves the status line to the group that comes to hold the
      corner" and "finds the corner again as the popout's window is resized".
    - `statusLineFit.test.ts`: the drop order at set widths, the dropdown once the tabs clip, the
      return with `1rem` to spare, the mode banner that never goes, and a part that stands nowhere.
    - `PopoutStatusLine.test.tsx`, in a stub Dockview header at set widths:
      - "gives the time way first, and brings it back only with 1rem to spare";
      - "gives the link status way last, and then names no region";
      - "keeps the mode banner, and its region, in the narrowest header".
    - `MainWindow.test.tsx`: "shows the strip's link status in a popout's status line, as the link
      drops", through the real dock and Dockview's portal.
    - `test/StatusAreaHarness.tsx` gives tests the area's values and a graphics store, as
      `MainWindow` does.
  - **The pod's runs.** Headless, on the built run, in graphics safe mode, against the same probe
    before the give-way:
    - Before, a 400/400 split's corner group collapsed its tab strip to 0 px. Its line ran 539 px
      past the window's edge, and `DOCK BACK`, squeezed to 60 px, stood outside the window.
    - After, at 400 px the tab strip clipped to 54 px beside the dropdown and the link status in
      its 171 px slot, and `DOCK BACK` stood whole at the edge. At 330 px, in the range where the
      dropdown would have cut `DOCK BACK`, and at 360 px, the link status had given way and the
      tabs stood whole. At 256 px (`LIST TEST`'s floor) the tabs clipped too. Back at 400 px the
      link returned.
    - Sampled eight times over six seconds as the link's label changed, nothing in the header
      moved.
    - A single-group 800 px popout kept the time and the link; in graphics safe mode it gave the
      time way (about 851 px wanted).
    - The popout's `UTC` kept counting with the main window minimized.
  - **Checks by hand still to run.** On the owner's Mac: `UTC` keeps counting with the main window
    minimized (note 6). Also, from the ruling's "Not covered":
    - each part going and coming as a cut, with no flicker as the link label changes;
    - a popout at 125% and 150%;
    - `TRAINING` beside the tabs;
    - each "Server link" announced once per change, and the region's name read on entering it;
    - a display at a device-pixel ratio of 2.
  - **For W04.** A popout group always offers `DOCK BACK` today, so the actions render only with an
    action. W04's lock, if it takes the header's actions away, must keep the corner's line.
    - Every part added to the line, W04.T5's `LockMark` or the alert counts, joins
      `StatusLineRoom.partPx` and the hidden sizer. The fit counts only the parts it names, and
      `controlsPx` is the actions' width less the line's, so a part counted nowhere could push
      `DOCK BACK` out.
- **Ruled 2026-12-10 (val-w03-t10, as the UX decision agent), on W03.T10's draft "A popout's
  status line" (`docs/frontend/ux-guidelines.md`, "Layout"): accepted with amendments.**
  - **(a) Before `DOCK BACK`: accepted.** `DOCK BACK` keeps its place at the right of every popout
    group, as the accepted entry under "The dock's look" puts it. Tab still runs from the strip to
    it, since the line takes no focus. The line still holds the window's top right, as the status
    area does in the main window.
  - **(b) `1rem` between parts: accepted.** It sits on the `0.25rem` base and is twice the
    `0.5rem` between `UTC` and its time, so each part reads as one. The `0.75rem` padding puts the
    link status `1.25rem` from `DOCK BACK`'s text, more than the gap between parts, so the control
    reads apart from the line.
  - **(c) A narrow popout drops parts: yes.** The line gives up room before the tabs and the
    controls do. Each part goes at once and as a cut, with no note in its place, is reckoned at its
    widest, and returns, as a cut, once it would stand whole with `1rem` to spare. The order: the
    `UTC` time; the graphics mode banner; the tab strip's room; the link status. The mode banner
    never gives way. `DOCK BACK`, and every other control in the header, never wraps, shrinks or is
    cut for the line. No group minimum is set for the line (val-w07-plan-d).
  - **(d) A name: yes, a region of its own.** Dockview 8.11.1 makes every group a `region` named by
    its panel's title, so without its own region the line's link state and mode would read as the
    panel's. The line is a `section` named "Status area", not a `header` or `banner`, which inside
    the group's region would not be top-level.
  - **Amendments**, made in the draft: "the tab strip's" where "the strip's" read as the header
    strip's; the region's sentence; and the give-way's sub-bullet.
  - **Not ruled:** where the alert counts and W04's lock mark go in the order, and whether a popout
    shows the newest unacknowledged alert in full, which the plans that build them rule on; and a
    corner group narrower than the mode banner beside `DOCK BACK`, about 16 rem, to bring back if a
    real panel's minimum is that narrow.
- **Ruled 2026-12-10 (val-w03-t10 follow-up, as the UX decision agent), on the line's reserved
  width: another form.** Keep a reservation, but give it to the link status alone: a fixed slot as
  wide as its widest label, the hidden sizer's figure, the label at the slot's start, since text
  is left-aligned. Do not reserve the whole line with its parts at its right: wherever the time or
  the graphics banner stands beside the link, the spare width goes to the line's start and those
  parts jump about 60 px with each change of the link's label. Reasons: a clipped tab whose title
  changes every few seconds is motion with no change of state ("Motion and sound"); "a changing
  value never shifts its neighbours" ("Typography"); and "A field has a fixed width sized for its
  longest possible value" ("Numbers, units and time"). The spare width falls between the label and
  `DOCK BACK`, which only widens the gap ruling (b) set as the least; the slot goes with the link
  as a cut. Not ruled: the main window's header strip shifts the same way (`UTC` and the banners
  move as the link's label changes, the area standing right under `space-between`); a slot for the
  shared `LinkStatus` there would change every station, so it is for W01's owner.
- **Ruled 2026-12-11 (val-w03-t10, as the UX decision agent), on the link status going last,**
  raised by the UX re-review of 2026-12-10. The guide's reason, "every value in the popout still
  carries with its `S`", was false before a value's first answer and in every built run today.
  - The order stands for real panels. If the link went sooner, a 256 px popout couldn't hold the
    slot, the padding and `DOCK BACK`, so `DOCK BACK` would be cut. A link that went only while
    nominal would come and go with its own readings.
  - The reason became "since every server value in the popout still shows the link's loss: stale,
    with its `S`, or missing, `—`, before its first answer. A popout with no server value, such as
    the development panels', then shows the link's state only in the main window's header strip."
  - Nothing waits on the owner.
- **Ruled 2026-12-11 (val-w03-t10, as the UX decision agent), on the header strip's link status**
  (the lane's question 2): not left to the owner. The guide already rules on it: "A field has a
  fixed width sized for its longest possible value and its status marks" ("Numbers, units and
  time"), "Motion communicates a change of state and nothing else" ("Motion and sound"), and
  Design note 17's "the two can't differ". So the link's slot moves from `PopoutStatusLine` into
  the shared `StatusArea`, and the header strip and every popout's line draw it alike: as wide as
  the widest label, the label at its start. It costs the strip no room, since `LINK INCOMPATIBLE`
  must fit already. Measured in the validator's pod, the strip's `UTC` had moved 63 px (1336 to
  1273 px) as `NO CARRIER` turned to `ESTABLISHING LINK`, while the popout's parts stayed still.
- **W03.T10, the validation's fixes (2026-12-11, val-w03-t10).**
  - **The tests' promises.** `tabMenu.test.tsx`'s and `DockHeaderActions.test.tsx`'s second
    `popOut` was discarded with a bare `void`, and the first left its group in `popouts.ts`'s
    module-level opening state. Each now keeps the promise, loads the window and awaits it.
  - **The stylesheet guard,** tested: "measures nothing until the popout's stylesheets hold"
    (`PopoutStatusLine.test.tsx`), the line laid out without its rule, then with it.
  - **The link's slot, shared** (the ruling's question 2). The slot moved from `PopoutStatusLine`
    into `StatusArea`, so that the header strip draws it too. Measured in the validator's pod, the
    strip's `UTC` moved 63 px as `NO CARRIER` turned to `ESTABLISHING LINK`.
    - The live `LinkStatus` and every `LINK_STATUS_LABEL`, hidden and `aria-hidden`, share one
      grid cell of `.link-slot`: the slot is the widest label's width in its own styles, with no
      measuring, the label at its start.
    - The popout's `--popout-link-px` property and its rule went. The line's sizer still reckons
      the link's widest for the give-way.
    - Test: "sizes the link status's slot by every label it can read, which only one reads"
      (`StatusArea.test.tsx`).
  - **The records.** "The corner" lost its stale "the line stands even where the group offers no
    action"; "For W04" gained the parts W04 adds to the line. The guide's reason for the link going
    last took the ruling's words, and the header strip's item names the slot.
  - **From the verdict's findings.** `isPopoutOpening`'s comment names `DOCK BACK` reading
    `PENDING` too. The watermark's test reads the main grid's own statement, not any copy.
- **Deviations in W03.T3, as built (2026-12-10).**
  - `DockDocumentSetup` is `(document: Document) => () => void`. `addDockDocumentSetup(setup)`
    returns its removal, which ends it in every open document; `openDockDocument(document)` returns
    its close, which ends each setup there, the last first. A second add or open does nothing.
  - The strokes (`watchStrokeProperties` on the document's root) and `warmCanvas2d` are
    `dockDocuments.ts`'s own, run first in each document; T4 adds the root font size by
    `addDockDocumentSetup`. `main.tsx` reads `surfaceRoot` first: the main window's surface opens
    its document, and every other root keeps the two calls.
  - `Dock` adds `watchDockKeys` as a setup. F6 steps through the groups standing in the document it
    is pressed in, in document order (a split view places each view's element at its index), and
    passes over a group with no panel, as a popped-out group's place in the main grid: so F6 in a
    popout moves between its groups and stays in its window. With no tab focused, a key takes the
    dock's active group only where it stands in that document.
  - `watchPopouts` opens a popout's document at `onDidAddPopoutGroup`, and those standing as it
    starts, and closes each whose window
    is no longer among `getPopouts()`, at `onDidRemovePopoutGroup` (whose `window` may be gone) and
    at its own end, since Dockview tells no removal as it disposes.
  - Tests: `popoutWindows` answers a popout's canvases with no 2D context, as jsdom draws none;
    `Dock.test.tsx`'s F6 test opens its document as `main.tsx` does. "warms a 2D canvas and watches
    the dock's keys in each document" is two tests, one reason each: "warms a 2D canvas in each
    document" and "watches the dock's keys in a popout's document, F6 stepping through its own
    groups". Beyond the list: `dockKeys.test.tsx` "steps past the place a popped-out group leaves in
    the main grid" and "leaves another window's tabs alone on Ctrl+] with no tab focused";
    `popouts.test.ts`, "the popouts' dock documents": a popout's document opens once its window
    loads and closes as its group docks back and as the watch ends, and one standing as the watch
    starts opens.
  - In a pod, headless on the built run: the main window's root and a popout's, its two groups
    (`TEST PATTERN` popped out, `LIST TEST` moved beside it), each carry `--line-scale: 2` and
    `--mark-stroke: 2px` at a ratio of 1; F6 there goes `LIST TEST`, `TEST PATTERN`, and Shift+F6
    back, the main window's focus untouched. Still to run by hand on the development machine (X11):
    the acceptance's check, with a popout on a display of another ratio.
  - From the validation (val-w03-t3): a document's close ends its added setups the last first, then
    its own strokes and warm-up, as its start ran them; "ends its setups the last first as its
    document closes, its own strokes last" holds it. The Ctrl+] test presses the key with
    user-event in the popout and reads the main window's selected tab.
- **Deviations in W03.T4, as built (2026-12-11).**
  - `InterfaceScale` is `api.ts`'s; `INTERFACE_SCALES`, `isInterfaceScale`,
    `steppedScale(scale, step)` (`1` or `-1`), `capToWorkArea` and
    `scaledFloorDip(scale, frame, workArea)` are `main/interfaceScale.ts`'s, which imports no
    value but the floor's, so the preload's `readMenuCommand` and `readInterfaceScale` take
    `isInterfaceScale` from it: a type guard, in place of the Provides' `parseInterfaceScale`, since
    its callers test membership alone. `settings.ts` adds `readSettingsFile(value)`, giving
    `{ settings, fault }`, and `SettingsStore(store, log)`, which logs the fault, holds the scale
    and saves it, telling its watches, beside `parseSettingsFile`.
  - View's three items stand between Instrument Panels ▸ and the full-screen item, a separator
    on either side. `MenuState.interfaceScale` and `ApplicationMenuHost.interfaceScale`; main's
    `sendCommand` has `SettingsStore` save the scale and the floor set again before the command
    is sent; the menu is drawn again after the send, as W02.T7.b's `dispatchMenuCommand` does.
    `DockHandlerDeps.interfaceScale` answers the new channel `hyperion:dock:interface-scale`; a
    refused or failed answer reads as 100%.
  - `MainWindowOpening.floor` (`MainWindowFloor`: `scale`, `workAreaOf`, and `watch`, which returns
    its removal) replaces W01's floor at 16 px: `holdMainWindowFloor` sets the minimum at the
    reveal, at each of the window's bounds events but `close`, at each change of scale and at each
    display's change (`screen`'s three events), only where it changes, and releases its watch at
    `closed`. `revealMainWindow` takes its `hold` as its third argument. W01's `minimumWindowDip`
    rounds the rem product to a millionth before its ceiling: 45 rem at 110% was 793 DIP.
  - Renderer: `rootFontSizePx`, `setInterfaceScale(scale)`, which holds one dock document setup
    setting the root's `font-size`, ends the one before and returns its own end (a test's), and
    `savedInterfaceScale(dock)`, which
    `main.tsx` awaits on the main surface before opening its document. `DockController.run`'s
    `set-interface-scale` sets it, sets the minimums again from the registry and forces a layout,
    as a load does. `fakeDock` takes `interfaceScale`.
  - On W04.T1: `lockRefuses` allows `set-interface-scale` (Lock View allows the scale), in its
    allowed group and in its test's list.
  - Tests beyond the list: `dock/interfaceScale.test.tsx` "gives 16 px times the scale", "passes
    main's scale on", "takes 100% where there is no bridge", "takes 100% and logs where main
    refuses the scale" and "ends the scale it set, each root losing its font size";
    `dockApi.test.ts` "asks main for the interface scale on its channel" and "reads main's scale
    answer, and anything else, as 100%"; `main/interfaceScale.test.ts` "gives the
    floor at each scale in whole DIP, its frame added"; `settings.test.ts`' store: "reads the saved
    scale", "logs a file it can't read and stands at 100%", "saves a new scale to settings.json,
    then tells its watches"; `mainWindow.test.ts` "caps its floor at its display's work area as
    it shows", "sets its floor again at a new scale", "sets its floor again as it moves onto
    another display", "stops watching the scale and the displays as it closes". The template's
    View list in "offers Developer's three items…" holds the three items.
  - From the validation (val-w03-t3-t4): `interfaceScale.test.tsx`'s reset is an `afterEach`, which
    runs before the documents close (vitest runs `onTestFinished` last registered first), and
    throws where the shared document keeps a font size; two tests with two reasons are split. A
    reload of the main window dropped W03.T1's zoom hold: `popouts.ts`' `holdZoomAgain` takes it
    again through `"default"` at each main-frame `did-navigate` (`MainContents` hears it), and
    `mainWindow.test.ts` "holds its zoom again after each load of its page, a reload among them".
  - With W03.T6 under it: "reports each popout's minimum at the new scale" holds a rescale's
    report, T6's `popoutReports` at the main document's new rem, from which main sets each popout's
    minimum size.
  - In a pod, headless on the built run (1600 × 900 screen, a popout of `LIST TEST`): Zoom In,
    Zoom Out and Actual Size, clicked through main's inspector, set the main window's and the
    popout's root to 12.8, 14.4, 16, 17.6, 20 and 24 px together, the tabs 26 to 48 px;
    `TEST PATTERN`'s `REM` followed (`12.80 px` to `24.00 px`) and `PIXEL RATIO` stayed `1.00000`;
    each item was disabled at its end. The floor read 1024 × 601 at 80%, 1280 × 745 at 100%,
    1408 × 817 at 110%, and the 1600 × 900 work area from 125%. A pinch and Ctrl+wheel left the
    visual scale and the zoom factor at 1. A relaunch opened at the saved 150% and 110%, the
    floor with it. Still to run on the owner's Mac: Retina's ratio of 2, and a laptop's work area.
- **W03.T8, the second validation's fixes (2026-12-11, val-w03-t8b).**
  - A popout moved after a panel was hidden from it, then a quit and a relaunch, still got a
    second window when the panel was shown: the place kept the old box, which matched no standing
    popout. Each hidden first copy whose popout stands now takes that window's box at every move
    or resize Dockview tells, so the saved box is the popout's own.
  - The limit: Dockview tells a move 100 ms after it ends, polled on the opener's frames. A move
    in the 100 ms before a quit, or one while the main window is minimized, keeps the old box.
  - Test (`dockController.test.tsx`): "shows it in its popout after a restart, though that moved
    after the hide".
- **W03.T10, the second validation's fixes (2026-12-11).** The link slot's rules are tested over
  `stylesheetRule` ("stacks every label in the slot's one cell, its width the widest's, the others
  unseen", `StatusArea.test.tsx`); the hidden labels' rule takes `.link-slot > .link-slot__forms`
  so that the test reads it alone. The ruling that moved the slot into the header strip is
  recorded above, and the README's renderer table gains T10's shared names.
