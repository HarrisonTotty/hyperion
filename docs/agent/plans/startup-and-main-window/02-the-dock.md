# Plan W02: The Dock in the Main Window

- **Milestone:** none: step 2 of the brainstorm's
  [Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack).
- **Depends on:** [W01](01-electron-groundwork.md) as built: the menu's `MenuEntry` data and
  `MenuState`, the profile store, the `surface` switch and `MainWindow` with its `HeaderStrip`.
- **Brainstorm sections covered** (in
  [the brainstorm](../../brainstorming/startup-and-main-window.md)): "The main window" for the
  station title and "Who owns what"; "The dock", "The panel registry" and "The panel contract";
  "Showing and hiding panels"; "Layouts: saving, restoring and presets" as far as saving, restoring
  and the default layout; `TEST PATTERN` and `LIST TEST`; the Layout and the dock's look of "The
  guide's revisions"; Decisions 2, 3, 8, 9 (the theme in `rem`) and 10.

## Goal

When this plan is done, the main window's work area is a Dockview dock in the guide's tokens. Two
development panels, `TEST PATTERN` and `LIST TEST`, are written against a host that gives each its
own window, document, device-pixel ratio, rem, frames, visibility and size, and keep their state in
stores outside their components. View > Instrument Panels lists every panel by its category, with
further copies under Decision 8, and a panel hidden by any path comes back where it was. The
layout, the hidden panels' places and the active preset are saved through main, validated and
restored at the next launch, with the default layout where none is saved or the file is refused.
The header strip reads `DEFAULT`, then `CUSTOM` once the arrangement changes. The guide's Layout
and the dock's look are drafted.

## Scope and non-goals

- In scope: W02's items in the [README's scope by plan](README.md#scope-by-plan), and the dock's
  own keys, which the free Dockview lacks (Design note 2).
- Not here: popouts, the tear-out, Pop Out and Dock Back, the group header's actions slot
  (`rightHeaderActionsComponent`, W03's), the interface scale, the per-document set-up and the
  lint (W03). The host follows a panel into any window, but only the main window holds panels
  until W03. Lock View (W04): the host's `locked` reads `false`. The `GPU TEST` panel and
  `renderer: "always"` (W05). Station Layouts, presets but `DEFAULT`, import, export and the
  menu's labels and accelerators (W06).
- Not built: keyboard docking and Dockview's layout history, both commercial in 8.11.1 (Design
  note 2); a real panel; a panel's state kept across launches (Design note 5).

## Provides

```ts
// renderer/src/dock/catalogue.ts: pure, no DOM or React types, so that main imports it. It holds
// `PanelId`, `PanelCategory` and `PanelCatalogueEntry`, the brainstorm's `PanelDefinition` but
// `component`; registry.ts's `PanelDefinition` extends the entry with it.
type PanelId = "test-pattern" | "list-test"; // W05 adds "gpu-test"
type PanelInstanceId = PanelId | `${PanelId}:${number}`; // a further copy is `<panel id>:<n>`
function parseInstanceId(text: string): { panel: PanelId; copy: number } | null;
function nextCopy(panel: PanelId, shown: ReadonlySet<string>): number | null; // null at the cap

// renderer/src/dock/panelHost.ts
interface HostValue<T> {
  get(): T;
  watch(onChange: () => void): () => void;
}
interface PanelHost {
  readonly window: HostValue<HostWindow>; // { window, document, kind: "main" | "popout" }
  readonly devicePixelRatio: HostValue<number>;
  readonly remPx: HostValue<number>;
  readonly visible: HostValue<boolean>; // shown, and the active tab of its group
  readonly locked: HostValue<boolean>; // false until W04
  readonly size: HostValue<{ readonly widthPx: number; readonly heightPx: number } | null>;
  requestFrame(callback: (timeMs: number) => void): () => void; // on its own window
}
interface PanelProps {
  readonly instance: PanelInstanceId;
  readonly copy: number; // 1 for the first
  readonly host: PanelHost;
  readonly store: PanelStore; // this instance's (panelState.ts)
}
function createPanelHost(source: HostSource, feeds: HostFeeds): PanelHost; // feeds.locked: W04's
function usePanelState<T>(store: PanelStore, key: PanelStateKey<T>): readonly [T, (v: T) => void];

// renderer/src/dock/: placement.ts, arrangement.ts and defaultLayout.ts, all pure
function placesOf(layout: DockviewLayoutJson): ReadonlyMap<string, PanelPlace>;
function showPosition(place: PanelPlace | undefined, dock: DockShape): ShowPosition;
function sameArrangement(a: DockviewLayoutJson, b: DockviewLayoutJson): boolean;
function defaultLayout(available: ReadonlyArray<PanelId>, newId: () => string): DockviewLayoutJson;

// renderer/src/dock/dockController.ts: the dock's logic over Dockview's API
declare class DockController {
  restore(layout: SavedLayout): "restored" | "defaulted"; // every wholesale load (W06's too)
  run(command: MenuCommand): void; // the handler behind `onMenuCommand`
  report(): DockReport; // the dock as it stands
  saved(): SavedLayout; // the layout as it stands, its places and preset with it
  flush(): void; // reports and saves at once
  focus(instance: PanelInstanceId): void; // brings its tab forward and focuses it
  readonly station: HostValue<string>; // the active preset's name, or `CUSTOM`
}

// preload/api.ts, types only; `HyperionApi` gains `dock?: DockApi` and `developmentBuild`
interface DockApi {
  reportDock(report: DockReport): Promise<void>;
  onMenuCommand(listener: (command: MenuCommand) => void): () => void;
  loadLayout(): Promise<LayoutAnswer>; // { kind: "saved"; layout } or { kind: "default" }
  saveLayout(layout: SavedLayout): Promise<void>;
}
interface DockReport {
  // every first copy, then each shown further copy; W03, W04 and W06 add members
  readonly panels: ReadonlyArray<{ id: string; shown: boolean; available: boolean }>;
}
type MenuCommand =
  | { readonly kind: "toggle-panel"; readonly panel: string } // an instance ID
  | { readonly kind: "new-copy"; readonly panel: string } // a panel ID
  | { readonly kind: "focus-panel"; readonly panel: string }; // no binding yet (Risks)
interface SavedLayout {
  readonly version: 1; // `layout.json`'s, shared with W01's `mainWindow`
  readonly dockview: DockviewLayoutJson; // the part of Dockview's `toJSON()` that is kept
  readonly hiddenPlaces: Readonly<Record<string, PanelPlace>>; // first copies only
  readonly activePreset: string | null; // null while the title reads CUSTOM
}
```

- **Data:** `PANEL_CATEGORIES` (the panel system's ten, `photorealistic` to `debug`, in its order,
  with menu labels), `PANEL_CATALOGUE`, `MAX_PANEL_COPIES` (9), `panelAvailable`, the registry's
  `PANELS`, and `DEFAULT_PRESET` and `CUSTOM_TITLE` in `dock/presets.ts`, which W06 extends. A
  `PanelPlace` is `group`, `index`, `neighbour` (a tab beside it, or a panel it split from, with
  the side) and `window`, which W03 extends from the main window's to a popout's. A `PanelStore`
  reads, writes and watches values by a typed `PanelStateKey`, a module constant.
- **The dock** in `renderer/src/dock/`: `Dock`, `PanelFrame`, `DockTab`, `DockWatermark`,
  `tabMenuItems`, `HYPERION_DOCK_THEME` (with `.dock-theme` in `styles.css`) and
  `watchDockKeys(document, api)`. The test panels are in `dock/panels/test/`.
- **Preload:** `preload/developmentBuildLaunch.ts` (`developmentBuildSwitch`,
  `developmentBuildFromArgv`); `preload/dockApi.ts` (`dockMember(surface, deps)`, `readMenuCommand`
  and `DOCK_CHANNEL_NAMES`, which repeats main's `DOCK_CHANNELS`, as `stillsApi.ts` does).
- **Main,** in `src/main/dock/`: `dockIpc.ts` (`DOCK_CHANNELS`: `report` `hyperion:dock:report`,
  `menuCommand` `hyperion:dock:menu-command`, `loadLayout` `hyperion:dock:load-layout`,
  `saveLayout` `hyperion:dock:save-layout`; `registerDockHandlers`, `sendMenuCommand`);
  `parseDockReport.ts`; `parseSavedLayout.ts` (`parseSavedLayout(value, context)`, with
  `parseDockview` and `parseHiddenPlaces`, each answering what it parsed and `dropped`, the panel
  IDs left out, or a refusal with its reason; `LayoutContext` is `{ developmentBuild }`);
  `layoutStore.ts`, the last layout accepted. In `src/main/menu/`: `instrumentPanelsMenu`, pure,
  from the report and `developmentBuild` to a `MenuSubmenu` of `MenuEntry` data; `MenuState.dock`;
  W01's `MenuAction` gains `{ readonly kind: "command"; readonly command: MenuCommand }`, and
  `MenuEntry` checkbox and radio items with `checked` and `enabled` (radio for W06).
- **Test helpers** in `renderer/src/test/`: `dockFixture.ts` (Dockview's vanilla component in
  jsdom), `fakePanelHost.ts`, `secondWindow.ts` (a second jsdom window) and `fakeDock.ts`.

## Consumes

- **W01:** `menuTemplate`, `MenuEntry`, `electronTemplate`'s `dispatch` and `MenuState` with its
  `developmentBuild`; `openMainWindow`'s window, whose main frame alone the handlers accept; the
  profile store and `LayoutFile`, which gains `SavedLayout`'s members beside `mainWindow`, with
  `ProfileStore.updateLayout(patch: Partial<LayoutFile>)` (the coordinator's ruling, for W01);
  `HyperionApi.surface`; `MainWindow`'s work area and `HeaderStrip`'s `title`. W01 passes the
  renderer no development-build flag, so W02.T1 adds one.
- **The client:** `windowRange`, `formatListPosition`, `isOwnPage`, `stillsApi.ts`'s channels and
  their test, the switch of `planetViewerLaunch.ts`, `subscribeGpuProcessGone`'s event pattern,
  `stylesheetRule`, `FakeResizeObserver` and `tsconfig.node.json`'s list of renderer files.
- **Dockview 8.11.1** (`dockview-react` on `dockview` and `dockview-core`, MIT), read at its tag
  on 2026-12-08: the React component's props; `toJSON`, `fromJSON`, `addPanel`, `getGroup` and
  `onDidLayoutChange` with its `reasons`; the panel API's `getWindow`, `location`, `isVisible`,
  `width`, `height`, their events, `setTitle` and `setConstraints`; `DockviewTheme`.

## Design notes

1. **Dockview, pinned.** `dockview-react` is a runtime dependency at exactly `8.11.1`, and
   `pnpm-workspace.yaml`'s `overrides` hold `dockview` and `dockview-core`, which it takes at
   `^8.11.1`, at `8.11.1` too: every fact here was read at that tag. `main.tsx` imports its
   `dist/styles/dockview.css` before `styles.css`. An upgrade is a task of its own.
2. **The free Dockview and the dock's keys.** `keyboardNavigation` and `layoutHistory` are served
   by modules of the commercial `dockview-enterprise`, which 8.11.1's core doesn't register, so
   neither is set. The core tab strip is a WAI-ARIA tablist: arrows, Home and End move the focus,
   Enter and Space activate, Delete and Backspace close. `watchDockKeys` adds F6 and Shift+F6 (the
   next or previous group's active tab, in the grid's order, wrapping) and Ctrl+] and Ctrl+[ (the
   next or previous tab of the group holding the focus). The brackets match by `key` (`"]"` and
   `"["`) with Ctrl and no Alt, Meta or Shift, on every platform, never by `code`: on German
   QWERTZ the `+` key stands at `BracketRight`, where `code` would meet W03's Zoom In. A press in
   a text field (`isTextEntry`) is left alone; T5 makes `isTextEntry` read an element by its
   `localName`, not `instanceof`, since a popout's elements belong to that window's realm.
   Keyboard docking is not built (Risks).
3. **Catalogue, registry and copies** (Decisions 3 and 8). Main needs the panels' data and can't
   import components, so `catalogue.ts` holds the data and the instance IDs, and `registry.ts`
   adds components through a complete `Record<PanelId, ComponentType<PanelProps>>`; a panel's
   Dockview component key is its ID. A further copy is `<panel id>:<n>`, n from 2 to 9, titled
   `<TITLE> <n>`. New `<TITLE>` takes the lowest free n and splits to the right of its panel's last
   shown copy, to be seen beside it, or opens on the right of the main grid where no copy is shown.
   At nine copies it is disabled, which bounds the menu. The `TEST PATTERN` panel allows several
   copies, to exercise the path, and `LIST TEST` one.
4. **The host watches the panel's own window.** Each `HostValue` keeps one snapshot until it
   changes, for `useSyncExternalStore`, and subscribes only while watched, its last watcher
   releasing it, so a host needs no disposal. Its window is the panel's (`getWindow()`), rebound on
   `onDidLocationChange`: the ratio by that window's `matchMedia`, frames by its
   `requestAnimationFrame`, a pending frame moving with it, and the rem by that window's
   `MutationObserver` on its document root's `style` attribute, read as the root's computed font
   size. Decision 9 sets the scale there, and no `resize` fires for it; W03 only sets the size.
   Visibility and size are Dockview's, 0 × 0 reading `null`. W04's lock feeds `locked`.
5. **The state stores.** The dock makes one `PanelStates`, keyed by instance ID, and hands each
   `PanelFrame` its instance's `PanelStore`. A first copy's state outlives hiding, moving and
   docking back; a further copy's goes when it is hidden (Decision 8). Stores are in memory and in
   no layout: crew state is the server's, and a panel's own state across launches is a later ask.
6. **Places come from every structural change.** On each layout change whose reasons hold
   `structure`, the controller reads `placesOf(toJSON())`. A first copy read last time and gone now
   is hidden at its last place, whatever removed it: `HIDE`, Delete in its tab strip, the context
   menu or the menu. A neighbour is the tab before it, else after it, else, alone in its group, the
   nearest sibling group's first panel and its side. Showing tries the group at the index, then
   the neighbour (a tab beside it, or a split on its side), then the right of the main grid. Group
   IDs are UUIDs (`groupIdGenerator`), never reused, so a group found is the one it left. `restore`
   suspends the tracking while it loads, then takes the places from its layout and reads afresh.
7. **The station title.** `activePreset` names the preset last applied, `DEFAULT` in W02. On each
   layout change whose reasons hold `structure` or `geometry`, the controller compares the main
   grid with the arrangement read back after the preset's load; at the first difference
   `activePreset` becomes null, read `CUSTOM` until W06 applies a preset. `sameArrangement`
   compares the panels shown, their groups and tab order, and each split's proportion to within a
   percentage point; it ignores the tab shown (Decision 4), group IDs and the window's size. A
   restored layout is its own baseline, since it was saved still matching. W06 adds the popouts.
8. **The default layout** is written in Dockview's saved form, so a first launch, a refused file
   and W06's Reset to Default all load through `fromJSON`. A development build's holds the
   `TEST PATTERN` panel and, to its right, `LIST TEST`, half the width each, in fresh groups. A
   built run has no panel for it, so its dock is empty under the watermark.
9. **The report and the menu.** The controller sends the report after each structural change and
   each command, when it differs from the last sent, with no timer: the menu lags one round trip
   at most, and a splitter's drag sends nothing. Main rebuilds the menu from each report it
   accepts, and again from the last one after every menu command it dispatches, since Electron
   flips a checkbox's mark on its click and a command that changes nothing (one W04's lock
   refuses) sends no new report. Before the first report Instrument Panels is disabled.
   Categories keep the panel system's order, one with no available panel is left out, and Debug
   stands only under `MenuState.developmentBuild`. Each panel is a checkbox, followed by each
   shown further copy's, then New `<TITLE>`.
10. **Saving.** The controller sends `saveLayout` 250 ms after the last layout change of any
    reason, so a drag is sent once it rests, and at once on the main window's `pagehide`. Main
    checks it, keeps it in the layout store and writes the dock's members through
    `ProfileStore.updateLayout`, which keeps one `LayoutFile` and writes it whole, debounced and
    atomic, so W01's bounds and the dock's part never overwrite each other. W03 freezes the layout
    store at the quit.
11. **The file.** `layout.json` holds `SavedLayout`'s members beside W01's `mainWindow`, under one
    version; W04 and W06 add theirs. The parser keeps, of Dockview's part, `grid.width` and
    `grid.height` (finite, positive), `grid.orientation` (`HORIZONTAL` or `VERTICAL`) and a
    `branch` root; each node's `type`, `data`, `size` (finite, at least 0) and `visible`; each
    group's `id`, `views` and `activeView`; each panel's `id`, `contentComponent` and `title`; and
    `activeGroup` where it names a kept group. 8.11.1's `validate.ts` is commented out and
    `fromJSON` checks only the root's shape and the groups' IDs, so these checks are the parser's
    own. Floating and edge groups are dropped; W03 adds the popouts. A panel unknown, unavailable
    under `LayoutContext.developmentBuild` or a further copy of a one-copy panel is dropped from
    panels, views and hidden places, emptied groups and branches are pruned, and the log names
    each from the parser's `dropped`. A refused dock part, or none (W01's file), gives the default
    layout with a log line; the bounds stand, and the file stays until the next write, as in W01's
    store.
12. **Restoring.** From T8.b, `MainWindow` awaits `loadLayout` before it mounts the dock, its work
    area empty meanwhile, with no "Loading…"; until then the dock mounts on the default layout.
    `restore` calls `fromJSON` in a `try`, since Dockview throws after emptying the dock on a
    layout it can't build: it answers `restored`, or `defaulted` with the default layout in its
    place and a warning, which W06's wholesale change reads. After each load every panel's title
    and minimum (its `minimum` in rem times the main document's rem) are set from the registry
    again, as either may have changed since the save. W05's `withRegistryRenderers` joins this
    path; W03 sets the minimums again on a rescale.
13. **Validation and senders.** The parsers are pure modules in `src/main/dock/`, tested in Node,
    importing only the catalogue. The handlers accept only the main window's main frame
    (`isOwnPage`). The preload gives `dock` on the main surface alone, so the development console
    has none, and hands on only what `readMenuCommand` accepts.
14. **The theme and the dock's look**, W02.T9's draft. `HYPERION_DOCK_THEME` is `name: "hyperion"`,
    `className: "dock-theme"`, `colorScheme: "dark"`, `gap: 0` and `dndTabIndicator: "line"`.
    `.dock-theme` maps Dockview's variables onto the tokens, every length in `rem`: the dock's
    ground and its tab strips on `--surface-0`; groups on `--surface-1`, `--line` separators,
    square corners; tabs 2rem high in B612 at 0.875rem, upper case, 0.15em spacing, hovered on
    `--surface-2`; the drop overlay a 2px `--accent` outline with no fill; the focus ring the
    guide's 2px `--accent`; transitions 100 ms, none under reduced motion. Each group's visible tab
    stands on `--surface-1` in `--text` under a 2px `--accent` top rule, and its other tabs in
    `--text-muted` with none, so shape and text tell them apart. The active group is marked by
    nothing else: where the keyboard is, the focus ring shows. A tab carries a `HIDE` button, a
    text label as the guide asks, filling the tab's 2rem height and at least 2rem wide, the guide's
    least pointer target, with `tabIndex` −1, since role `tab` makes its children
    presentational; the tab's name stays Dockview's `aria-label`, its title, so Delete is the
    keyboard's and the screen reader's path (Risks: the tab's menu takes no key). The context menu
    offers `HIDE`, and no maximize is offered. The watermark reads, by Typography's rule for a
    status and its sentence:
    - `NO PANELS SHOWN: choose one under View > Instrument Panels` where a panel can be shown;
    - `NO PANELS BUILT: this build has none yet` otherwise.

## Tasks

DOM tests are `.test.tsx` or listed in `vitest.config.mts`'s `DOM_TESTS`. Every task ends with
`just ci` passing.

### W02.T1 The catalogue and the development-build flag

**Built** (2026-12-09; main's switch after W01.T4.b): see "Deviations in W02.T1, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/catalogue.ts` with `PanelId` and `PanelCategory` (Design note 3), added to
`tsconfig.node.json`'s `include` and kept free of DOM and React types; `developmentBuildLaunch.ts`,
the switch from main's `!app.isPackaged` to `HyperionApi.developmentBuild`, on the pattern of
`planetViewerLaunch.ts`, which W01's `mainWindowOptions` (`src/main/mainWindow.ts`) passes as
`developmentBuildSwitch(!app.isPackaged)`; `test/stubHyperionApi.ts`.

- Tests: `dock/catalogue.test.ts`: "gives every panel a unique ID and a unique upper-case title",
  "reads only the instance-ID grammar", "takes the lowest free copy from 2", "offers no copy past
  the cap", "offers a development panel only in a development build".
  `preload/developmentBuildLaunch.test.ts`: "reads the switch main sets", "reads a launch without
  it as a built run". W01's `mainWindow.test.ts`: "hands the preload the main surface and the
  launch's switches" gains the development-build switch.
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock/catalogue.test.ts` and
  `pnpm --filter hyperion exec vitest run src/preload/developmentBuildLaunch.test.ts`.

### W02.T2 The panel host and the state stores

**Built** (2026-12-09): see "Deviations in W02.T2, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/panelHost.ts`, `dock/panelState.ts`, `test/fakePanelHost.ts` and
`test/secondWindow.ts` (Design notes 4 and 5).

- Tests: `dock/panelHost.test.tsx`: "schedules frames on its own window", "moves a pending frame to
  the window its panel moves to", "hears its own window's ratio change", "hears a root font-size
  change with no resize", "stops listening once no watch is left". `dock/panelState.test.tsx`:
  "keeps an instance's state across an unmount", "discards a further copy's state".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`.

### W02.T3 TEST PATTERN and LIST TEST

**Built** (2026-12-09): see "Deviations in W02.T3, as built" under
[Risks](#risks-and-open-points).

Size M. `TestPatternPanel` reads `WINDOW` (`MAIN` or `POPOUT`), `DISPLAY` (its window's `screen`),
`PIXEL RATIO`, `REM`, `SIZE` (`—` before layout), `FOCUS` and `KEYS`, the last eight keys typed in
it, heard on its host's document and kept in its store. `ListTestPanel` is a `listbox` of 200 rows
of 2rem, moved by the arrow, Home, End and page keys, its position from `windowRange` and
`formatListPosition` at its host's rem, its selected row kept in its store. Neither reads the
global `window` or `document`.

- Tests: `TestPatternPanel.test.tsx`: "shows its window, ratio, rem and size from its host",
  "echoes a key typed in its own window's document, not the opener's". `ListTestPanel.test.tsx`:
  "shows the rows in view and the total", "comes back on its selected row after an unmount".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock/panels/test`;
  `python3 .claude/skills/console-ux/scripts/ux_lint.py apps/hyperion/src/renderer/src/dock` finds
  no error.

### W02.T4 The dock in the main window

#### W02.T4.a The dock, the registry and the default layout

**Built** (2026-12-09): see "Deviations in W02.T4.a, as built" under
[Risks](#risks-and-open-points).

Size M. `dockview-react` and the overrides (Design note 1); `registry.ts`, `PanelFrame.tsx`,
`Dock.tsx` (`groupIdGenerator: () => crypto.randomUUID()`, `disableFloatingGroups: true`),
`defaultLayout.ts`, and the controller with `restore`; `MainWindow` mounts the dock on the default
layout directly; `test/dockFixture.ts` (Design notes 3, 8 and 12).

- Tests: `dock/defaultLayout.test.ts`: "puts the test panels side by side in a development build",
  "is empty in a built run". `dock/dockController.test.tsx`: "titles each panel from the registry
  after a load", "answers defaulted when Dockview refuses the layout". `MainWindow.test.tsx`:
  "mounts the dock in its work area".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src`. By hand on the development
  machine (`just client`): the test panels stand side by side in the main window.

#### W02.T4.b The arrangement and the station title

**Built** (2026-12-09): see "Deviations in W02.T4.b, as built" under
[Risks](#risks-and-open-points).

Size S. `arrangement.ts`, `presets.ts`, the controller's `station`, and `HeaderStrip`'s `title`
from it (Design note 7).

- Tests: `dock/arrangement.test.ts`: "is the same whatever the tab shown, the group IDs and the
  window's size", "differs when a panel moves group or a split moves a point".
  `dock/Dock.test.tsx`: "titles the dock DEFAULT", "titles it CUSTOM once a panel moves", "keeps
  the title when a tab is switched or the main window resizes".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the
  development machine: the strip reads `DEFAULT`, and a tab dragged into the other group turns it
  `CUSTOM`.

#### W02.T4.c The theme, the tab and the watermark

**Built** (2026-12-09): see "Deviations in W02.T4.c, as built" under
[Risks](#risks-and-open-points).

Size M. `theme.ts` and `.dock-theme` in `styles.css`; `DockTab.tsx`, its title alone until T6;
`DockWatermark.tsx` (Design note 14).

- Tests: `dock/theme.test.ts`, over `stylesheetRule(".dock-theme")`: "gives every length in rem",
  "gives the drop overlay no fill and no status colour". `DockTab.test.tsx`: "shows its title with
  its copy's number". `DockWatermark.test.tsx`: "says none is built in a built run".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T3;
  from the repository root, `python3 .claude/skills/console-ux/scripts/contrast.py` passes, and so
  does `python3 .claude/skills/console-ux/scripts/contrast.py text-muted surface-0` for the hidden
  tabs. By hand on the development machine at 1280×720 CSS px: the tabs, separators, watermark
  and focus ring read as Design note 14 says.

### W02.T5 The dock's keys

**Built** (2026-12-09): see "Deviations in W02.T5, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/dockKeys.ts`, which the dock runs on the main document; `lib/textEntry.ts`'s
`isTextEntry` by `localName` (Design note 2).

- Tests: `dock/dockKeys.test.tsx`, on the fixture: "focuses the next group's tab on F6", "goes
  back on Shift+F6, wrapping", "shows the next tab of the focused group on Ctrl+]", "leaves Ctrl
  with the + key at BracketRight to Zoom In", "leaves Ctrl+] in a text field alone".
  `lib/textEntry.test.ts`, a new file listed in `DOM_TESTS`: "takes a field in a second window's
  document for text entry".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock/dockKeys.test.tsx` and
  `pnpm --filter hyperion exec vitest run src/renderer/src/lib/textEntry.test.ts`.

### W02.T6 Showing and hiding, with the remembered place

**Built** (2026-12-09): see "Deviations in W02.T6, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/placement.ts`; the controller's show, hide, copies, `focus` and places; `HIDE` on
the tab and in `tabMenuItems` (Design notes 3, 5 and 6).

- Tests: `dock/placement.test.ts`: "takes a sibling group's panel and the side when it stood
  alone", "falls back to its neighbour, then to the right of the main grid".
  `dock/dockController.test.tsx`: "remembers a panel closed in its tab strip", "shows a hidden
  panel where it was", "opens copy 2 to the right of copy 1", "opens a copy on the right of the
  main grid when no copy is shown", "discards copy 2 and its state when hidden", "reads no hide
  while it restores", "focuses a shown panel's tab". `DockTab.test.tsx`: "hides its panel by HIDE".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. Until T7, a hidden panel
  comes back only at the next launch.

### W02.T7 The report, the commands and View > Instrument Panels

#### W02.T7.a The bridge

**Built** (2026-12-09): see "Deviations in W02.T7.a, as built" under
[Risks](#risks-and-open-points).

Size M. `api.ts`'s `DockApi`, `DockReport` and `MenuCommand`; `preload/dockApi.ts` with
`DOCK_CHANNEL_NAMES`; `main/dock/dockIpc.ts` with `DOCK_CHANNELS` (`report`, `menuCommand`) and
`parseDockReport.ts`, wired in `main/index.ts`, the last report kept in `MenuState`;
`test/fakeDock.ts` (Design notes 9 and 13).

- Tests: `preload/dockApi.test.ts`: "uses the main process's channels" (`DOCK_CHANNEL_NAMES` equal
  to `DOCK_CHANNELS`), "hands on only a command of the closed set", "gives the development console
  no dock". `main/dock/parseDockReport.test.ts`: "refuses an unknown panel, a malformed ID, a
  duplicate and an over-long list". `main/dock/dockIpc.test.ts`: "refuses a report from any frame
  but the main window's main frame".
- Accept: `pnpm --filter hyperion exec vitest run src/preload/dockApi.test.ts src/main/dock`.

#### W02.T7.b The menu and the renderer's side

**Built** (2026-12-09): see "Deviations in W02.T7.b, as built" under
[Risks](#risks-and-open-points).

Size M. `main/menu/instrumentPanels.ts` in `menuTemplate`'s View menu; the `command` action, the
checkbox and radio items and their conversion in `electronTemplate`; main's rebuild after each
dispatched command; the controller's `report` and `run`; `MainWindow` subscribes to
`onMenuCommand` (Design notes 3 and 9).

- Tests: `main/menu/instrumentPanels.test.ts`: "shows Debug only in a development build", "puts a
  shown further copy's checkbox below its panel's, then New TEST PATTERN", "disables Instrument
  Panels before the first report". `main/menu/electronMenu.test.ts` (W01's): "dispatches a
  checkbox's command on its click". `main/dock/dockIpc.test.ts`: "rebuilds the menu from the last
  report after it dispatches a command". `dock/dockController.test.tsx`: "reports every first copy
  and each shown further copy", "sends no report after a resize or a tab switch".
  `MainWindow.test.tsx`: "hides a panel on the menu's toggle".
- Accept: `pnpm --filter hyperion exec vitest run src/main src/renderer/src`. By hand on the
  development machine: the Debug submenu lists both test panels checked; each hides and comes back
  in place; New `TEST PATTERN` adds `TEST PATTERN 2` with its own checkbox.

### W02.T8 Saving and restoring the layout

#### W02.T8.a The file in main

**Built** (2026-12-09): see "Deviations in W02.T8.a, as built" under
[Risks](#risks-and-open-points).

Size M. `api.ts`'s `SavedLayout`, `DockviewLayoutJson`, `PanelPlace` and `LayoutAnswer`;
`main/dock/parseSavedLayout.ts` and `layoutStore.ts`; `DOCK_CHANNELS`' `loadLayout` and
`saveLayout`, repeated in `DOCK_CHANNEL_NAMES`; `LayoutFile`'s new members, written through
`updateLayout` (Design notes 10, 11 and 13).

- Tests: `main/dock/parseSavedLayout.test.ts`, over a layout the dock wrote: "drops a development
  panel in a built run from its group and the hidden places", "drops a further copy of a one-copy
  panel", "prunes a group and a branch left empty", "refuses another version, a malformed grid
  and a non-finite size", "gives the default for a file with no dock".
  `main/dock/layoutStore.test.ts`, over W01's store on a memory file system: "keeps the bounds
  through a dock write", "keeps the dock's part through a bounds write".
- Accept: `pnpm --filter hyperion exec vitest run src/main src/preload/dockApi.test.ts`.

#### W02.T8.b Restoring and saving in the renderer

**Built** (2026-12-09): see "Deviations in W02.T8.b, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/savedDockview.ts` (Dockview's `toJSON` to the kept part and back, with the one
documented cast where Dockview's types use its enums); `MainWindow`'s wait for `loadLayout`; the
controller's `saved`, its save after 250 ms and at `pagehide` (Design notes 7, 10 and 12).

- Tests: `dock/savedDockview.test.ts`: "carries a layout through the kept form unchanged".
  `dock/dockController.test.tsx`: "restores the layout and its hidden places", "gives the layout
  as it stands, with its hidden places and active preset", "saves 250 ms after the last change and
  at once on pagehide", "stays CUSTOM across a restore". `MainWindow.test.tsx`: "mounts the dock
  once the layout is loaded".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src`. By hand on the development
  machine: a rearranged layout with a panel hidden comes back after a relaunch, the panel showing
  in its place under `CUSTOM`; a splitter dragged more than 250 ms before a quit is kept (W03's
  freeze); a broken `layout.json` gives `DEFAULT` and a log line, and the window keeps its bounds.

### W02.T9 The guide's Layout and the dock's look, as drafts

**Drafted** (2026-12-09), the UX review's ruling under Risks: "W02.T9's ruling".

Size S. In `docs/frontend/ux-guidelines.md`'s "Layout": the frame becomes the header strip and the
dock, with no navigation bar (the development console keeps its own); "Each display has a unique
title in the same place" becomes each panel's unique tab title; and the dock's look as Design note
14 gives it. The UX review agent rules, under the owner's delegation of UX calls; the client is
built to the draft meanwhile.

- Accept: from the repository root, `pnpm exec prettier --check docs/frontend/ux-guidelines.md`
  passes; the ruling, and any change it asks for, is in Risks.

## Verification

- Every task's acceptance passes, then `just ci`.
- By hand on the development machine (Arch Linux, i3, a device-pixel ratio of 0.78125): a first
  launch opens on `DEFAULT`; every hide path (`HIDE`, Delete, the context menu, the menu) comes
  back in place; copies 2 and 3 of `TEST PATTERN` open and hide, leaving no hidden entry; F6 and
  Ctrl+] work from a panel's focus; a relaunch restores the layout, its hidden places and its
  title; at 1280×720 CSS px, the 80 × 45 rem floor, nothing in the dock is cut.
- On the owner's Mac, by the owner: the global menu's Instrument Panels and its checkmarks.
- The UX review agent's ruling on W02.T9 is recorded.

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction: keyboard navigation and layout history are not in the free
  Dockview.** In 8.11.1, `keyboardNavigationService.ts`, `keyboardDockingService.ts` and
  `layoutHistoryService.ts` are in `packages/dockview-enterprise`, under a commercial licence, and
  core's `AllModules` has none of them. "The dock"'s `keyboardNavigation: true` and its keys, and
  Ctrl+M in "Dragging out" and the Lock View table, assume them. W02 binds F6, Shift+F6, Ctrl+]
  and Ctrl+[ itself (Design note 2); the keyboard moves a panel only by hiding and showing it and
  by W03's `POP OUT` and `DOCK BACK`. The owner ruled no licence (2026-12-10): a keyboard move of
  HYPERION's own is W07's. W03 and W04 agree; Decision 10 is unaffected.
- **Brainstorm correction: the bridge has one function per operation, not a pair.** "Who owns
  what" names `reportDock` and `onMenuCommand`, and "Layouts" sends saving through "the same
  preload pair". Loading and saving the layout are operations of their own, so each has its own
  function by the rules, as the README's shared names have them, and later plans add theirs.
- **Brainstorm correction: the no-Window-menu lean has lost its reason.** "The application menu"
  leans to no Window menu because choosing a shown panel "focuses its window and its tab", but
  "Showing and hiding panels" makes that choice hide it, and W02 builds the hide, with
  `focus-panel` unbound. Finding a shown panel from the menu now needs the focus command bound
  somewhere, or a Window menu. The binding comes with the real panels' keys, or a later ruling.
- **Brainstorm correction: a focused tab hides on Delete or Backspace.** Dockview's tab strip
  closes it unchecked. "Showing and hiding panels" should list the key among the ways to hide;
  W02 records its place (Design note 6), and W04 guards it under the lock.
- Limit: in the dock, Delete (or Backspace) on a focused tab is the keyboard's only way to hide a
  panel; View > Instrument Panels hides one from the menu (T7.b). 8.11.1's tab menu takes no key:
  Shift+F10 opens it with the focus left on the tab, its items are `div`s with role `menuitem`
  that answer a click alone, and Enter dismisses it. W03's `POP OUT` and `DOCK BACK` reach the
  keyboard through the group header's actions, not the tab's menu.
- The focus command ("Choosing a panel that is already shown"): `DockController.focus` and the
  `focus-panel` command are provided for the real panels' keys, with no binding until those exist.
  Raising a popout's window for it is W03's open point.
- For W04's builder: `MenuCommand` gains `focus-panel`, so `lockRefuses` must class it, as
  allowed, since a focus changes no layout; its exhaustive switch won't compile until it does.
- Risk: a group's minimum is its active panel's alone (8.11.1's `DockviewGroupPanel`), and
  proportions bend where minimums bind at the floor, which could read `CUSTOM` after a resize
  there. W02.T4.b's check by hand looks at it.
- Risk: W03's freeze at the quit refuses the `pagehide` save, so a change in the last 250 ms
  before a quit is lost.
- Limit: where a layout types `[` or `]` only with AltGr or Option, Ctrl+] and Ctrl+[ can't be
  typed there. The tab strip's arrows and Enter still switch tabs, and W06's key draft records it.
- **Deviations in W02.T1, as built (2026-12-09).**
  - Built in two steps: main's switch came after W01.T4.b. `mainWindowOptions` takes a
    `MainWindowLaunch`, `WindowLaunch` with `developmentBuild` (`index.ts`: `!app.isPackaged`), and
    passes `developmentBuildSwitch` as its one `extra`; the development console's window has none.
  - Added names: `catalogueEntry(panel)`, `isPanelId(text)`, `instanceId(panel, copy)` (copy 1 is
    the panel's ID; outside 1 to 9 a `RangeError`). `panelAvailable(entry, developmentBuild)` takes
    `Pick<PanelCatalogueEntry, "build">`. `PanelCategory` is derived from `PANEL_CATEGORIES`
    (`photorealistic`, `navigation`, `scientific`, `flight-instruments`, `communications`,
    `tactical`, `engineering`, `operations`, `miscellaneous`, `debug`; labels the brainstorm's).
  - `parseInstanceId` reads the grammar alone (a panel ID is `[a-z][a-z-]*`): a further copy of a
    one-copy panel parses, for the layout parser to drop. `nextCopy` is `null` for a one-copy panel.
    Minimums: `TEST PATTERN` 20 × 16 rem (24 × 22 from T3), `LIST TEST` 16 × 12 rem.
  - For W02.T7.b: three category labels hold `&`, an Electron mnemonic on Windows and Linux, so
    `electronTemplate` must double it (`&&`). Their title case goes to W06's ruling on the labels.
  - W02.T1's packaged-launch test passes W01.T6's box (a commit of its own at the landing): it
    called `mainWindowOptions` with the launch alone, which `tsc` refused.
  - For W02.T9, the UX ruling of 2026-12-09: every test-panel word stays as built, and T9's draft
    lists each, development builds only: `TEST PATTERN` (`TEST PATTERN <n>`), `LIST TEST`, `WINDOW`
    (`MAIN`, `POPOUT`), `DISPLAY`, `SIZE`, `PIXEL RATIO`, `REM`, `px`, `FOCUS` (`IN PANEL`,
    `IN WINDOW`, `NOT IN WINDOW`), `KEYS` (`NONE` before the first), `U+<hex>`, `ROW`.
- **Deviations in W02.T2, as built (2026-12-09).**
  - `HostValue`'s `get` and `watch` are function properties, not methods, so they pass unbound to
    `useSyncExternalStore`; W04's `ViewLock` and W05's `GpuViewStore` keep them free of `this`.
  - Added in `panelHost.ts`: `HostWindow`, `PanelSize`, `HostEvent`, `HostDisposable`, `HostFeeds`
    (`{ locked }`), `fixedValue(value)` (T4.a's lock until W04), and `HostSource`, the part of
    8.11.1's `DockviewPanelApi` read (`getWindow`, `location.type`, `onDidLocationChange`,
    `isVisible`, `onDidVisibilityChange`, `width`, `height`, `onDidDimensionsChange`), first met
    by Dockview's own type at T4.a's `PanelFrame`. `kind` is `popout` where `location.type` is.
  - `size` reads `null` where either side is 0, not only at 0 × 0: a panel with no area draws
    nothing. A watched `remPx` changes a microtask after the root's style.
  - `panelState.ts`: `new PanelStateKey(name, initial)`; `PanelStore`'s `read`, `write` and
    `watch(key, onChange(value))`; `PanelStates.of(instance)`, and `hidden(instance)`, which
    drops a further copy's store, for T6 to call.
  - Helpers: `secondWindow()` (an iframe's realm) and `openerWindow()` (the test's own window,
    stubbed) give a `TestWindow` with `runFrames`, `pendingFrames`, `setDevicePixelRatio` and
    `armedRatioQueries`, and no `close()` or `load`, which W03 and W05 add. `fakePanelHost(initial)`
    gives `{ host, set…, runFrames, pendingFrames }`.
- **Deviations in W02.T3, as built (2026-12-09).**
  - `TEST PATTERN`'s minimum is 24 × 22 rem, so that its readings, eight keys on as many lines at
    B612's tallest line height, fit unscrolled; it clips below it. Below the floor (W03's scales)
    it would need a readout's position and total, or parts held back.
  - Added `useHostValue(value)` in `panelHost.ts`, `useSyncExternalStore` over a `HostValue`.
  - Readings: `PIXEL RATIO` to 5 decimals, `REM` as `16.00 px`, `DISPLAY` and `SIZE` as
    `W × H px`, each in an `output`, `DISPLAY` heard on its window's `resize` and `screen`
    `change`; `FOCUS` is `IN PANEL`, `IN WINDOW` or `NOT IN WINDOW`; `KEYS` writes the space bar
    `Space` and each code point B612 doesn't draw `U+XXXX`. `LIST TEST`'s rows read `ROW <n>`; a
    page key moves the rows in view less one. W02.T9 adds these words to the nomenclature list with
    the panels.
  - `ux_lint.py` skips every path with a `test` directory, so T3's acceptance over `dock` doesn't
    read `dock/panels/test/`; the panels, linted as copies elsewhere, give no error. W03's contract
    lint and W05's `GPU TEST` meet the same skip.
  - From the validation: `KEYS` reads `NONE` before the first key and `Unidentified` for a key with
    no value; `SIZE` shows at 4 Hz (`useThrottledValue`, which takes the host window's timers), and
    `SIZE` and `DISPLAY` stand in right-aligned fields; the selected row keeps an inset outline
    while the list has the focus.
  - `lib/strokes.test.ts` lists every rule that paints `--surface-2` (decision-thin-line-contrast);
    `LIST TEST`'s hovered and selected rows joined it, as T4.c's hovered tab and menu item did.
- **Deviations in W02.T4.a, as built (2026-12-09).**
  - Until T8.b, `DockController.restore` takes and `defaultLayout` gives Dockview's own
    `SerializedDockview`; T8.b moves them to T8.a's `SavedLayout` and `DockviewLayoutJson`, and
    T4.b's `sameArrangement` with them. The controller also has `available` and `defaultLayout()`.
  - 8.11.1's `DockviewPanel` ignores its API's `setConstraints` (no listener) and takes its minimum
    from its options or its state alone, so each load resets every panel's title and minimum by
    `panel.updateFromStateModel({ ...panel.toJSON(), title, minimumWidth, minimumHeight })`.
    W03's rescale takes that path, and T6's `addPanel` passes the minimums in its options. Consumes'
    `setTitle` and `setConstraints` give way to `IDockviewPanel`'s `toJSON` and
    `updateFromStateModel`; a forced `layout(width, height, true)` after each load makes the
    minimums bind at once. A refused default throws, a broken invariant.
  - 8.11.1's `DockviewGroupLocation` has an `edge` member too: `HostSource.location.type` takes it,
    read as the main window.
  - Added: `new DockController(api, DockControllerOptions)` (`developmentBuild`, `remPx` read at
    each load, `newGroupId`), `RestoreAnswer`, `dock/dockOptions.ts` (`DOCK_OPTIONS`, shared by
    `Dock` and `dockFixture`), `dock/dockContext.ts` (`DockContext`, `useDockContext`,
    `DockFrameContext`: the stores and the hosts' feeds; a frame takes its host and store once, for
    its life), `panelDefinition(panel)` beside `PANELS`, `instanceTitle(panel, copy)` in the
    catalogue, and `FIXTURE_SIZE_PX` (1200 × 800) where `dockFixture()` lays out. `Dock` takes
    `developmentBuild`; the theme and watermark are Dockview's own until T4.c.
  - W01's `MainWindow` test "has no navigation bar and an empty work area" is now "has no
    navigation bar", the work area the dock's.
- **Deviations in W02.T4.b, as built (2026-12-09).**
  - Until T8.b, `restore(layout, activePreset)` takes the title's preset beside the layout (`null`
    for `CUSTOM`); a defaulted load reads `DEFAULT`. The controller gains `dispose()`.
  - Dockview tells `onDidLayoutChange` a microtask late, batched (8.11.1's `AsapEvent`), and a
    listener hears only the batches fired after it subscribed, so a load's own changes arrive after
    `restore` returns. The title holds by comparing with the baseline read straight after the load,
    not by a flag; T6's places and its "reads no hide while it restores" meet the same lateness.
  - `Dock`'s `onReady(ready)` gives `{ controller, api }` (`DockReady`), which `MainWindow` keeps
    for the strip's title (`DEFAULT` until it is ready) and W06's `createWholesale` takes. A dock
    laid out at no size reads even shares, which `sameArrangement` matches.
  - `Dock.test.tsx`'s tests move panels through that API, since jsdom drags no tab; "keeps the
    title when a tab is switched or the main window resizes" is two tests, one reason each.
    `MainWindow.test.tsx` adds "titles the header strip CUSTOM once a panel is closed in its tab
    strip" (Delete on a focused tab).
  - Answered from the source: in 8.11.1 a resize of the dock's container fires no layout change (its
    `layout` reaches the splitviews without the grid's `onDidChange`); the title compares at the next
    structural change. Limit: a resize that clamps a group at its minimum keeps the clamped sizes in
    `toJSON`, so that next change reads `CUSTOM`; W06's presets meet it at the floor.
  - The UX decision of 2026-12-08 (val-w01-t4a) keeps `DEFAULT` beside the graphics `DEFAULT`;
    W06's Risks, which still call the clash open, are to carry it.
  - Checks by hand on the development machine (a drag turns the strip `CUSTOM`, a resize at the
    floor): pending. In a pod, a headless built launch reads `DEFAULT` over the test panels side by
    side, half the width each.
- **Deviations in W02.T7.a, as built (2026-12-09).**
  - Added: `DockReportPanel` in `api.ts`; `dockApi(deps)` beside `dockMember(surface, deps)`, over
    `DockApiDeps` (`invoke`, `on`, `removeListener`); `DockCallRefused`, `DockHandlerDeps`
    (`handle`, `isSender`, `onReport`, `log`) and `MenuCommandTarget` in `dockIpc.ts`;
    `MAX_REPORTED_PANELS` and `DockReportRead` in `parseDockReport.ts`, which also refuses a further
    copy of a one-copy panel. `readMenuCommand` checks the panel too: an instance ID for
    `toggle-panel` and `focus-panel`, a panel's ID for `new-copy`.
  - A refused report (another frame, or out of shape) rejects `reportDock` with the channel's name
    alone, and main logs why; T7.b's controller catches it.
  - `MenuState.dock` is the last report accepted, `null` before the first. `installApplicationMenu`'s
    host reads it through `dock()`, `sameMenuState` compares it by reference, and `main()`'s report
    handler keeps it and calls `redraw()`. For T7.b: the `command` action's dispatch is
    `sendMenuCommand(mainWindow.webContents, command)`, then `redraw()`.
  - `test/fakeDock.ts`'s fake gives `{ api, reports, listeners(), send }`, and from T8.a
    `fakeDock(options)` and `saved`; a refusal rejects with the message Electron's `invoke` gives.
- **Deviations in W02.T8.a, as built (2026-12-09).**
  - `LayoutFile` gains `dockview`, `hiddenPlaces` and `activePreset`, each `null` where the file
    has none or its dock part is refused, never left out, so the store keeps no refused part as a
    newer build's member. W01's `parseLayoutFile` and `openProfileStore` take a `LayoutContext` as
    their last argument. Notes: one per panel dropped, and one for a dock part refused or missing;
    a `null` `dockview`, as the store writes before the first save, is none.
  - `api.ts`'s kept form is `DockviewGridJson`, `DockviewBranchJson`, `DockviewLeafJson`,
    `DockviewNodeJson`, `DockviewGroupJson` and `DockviewPanelJson`, in Dockview's own member names
    (`width`, `height`), so it loads with `fromJSON` as it stands. `PanelPlace` holds `group`,
    `index`, `neighbour` (`PanelNeighbour` or `null`) and `window` (`{ kind: "main" }`). A
    `PanelNeighbour` is a `tab` with `side` `before` or `after`, or a `split` with `side` `left`,
    `right`, `above` or `below`, beside its `panel`; T6's `placement.ts` records and reads it from
    the refactor after T6 (one type, `window` the object). W03 widens `PanelPlace.window`
    (`PanelWindowPlace`) to a union.
  - The parsers answer `{ …, dropped }`, `{ kind: "none" }` or `{ kind: "refused", reason }`, read
    plain objects alone (a `Map` is out of shape) and cap the grid at `MAX_GRID_DEPTH` (32) deep and
    `MAX_LAYOUT_ENTRIES` (512) nodes, views a group, panels and places. A group keeps its
    `activeView` where it names a view kept, else shows its first; a panel in no group of the grid
    is dropped; a hidden place out of shape is dropped, not refused, and `null` places are none.
    From the validation: a read's `dropped` names only the instances this build can't hold
    (unknown, not offered, or a further copy of a one-copy panel), which W06's report may call
    "not in this build"; `leftOut` counts the rest left out (a view of no panel, a panel in no
    group of the grid, a further copy's place, a place out of shape). `describeLeftOut(read)` gives
    the log's words: eight panels quoted and cut, a count of the rest, then `leftOut`.
  - For W06: its import's `leftOut` (W06.T2's answer) counts W02's `dropped`, while a W02 read
    has a `leftOut` of its own, the entries left out for their shape: W06 renames its count, or
    sums the two, so that one name means one count.
  - `LayoutStore(file, context, log)` gives `load()` and `save(value)`; a refused save rejects
    `saveLayout` and is logged. `registerDockHandlers` takes `layouts`. The preload's
    `readLayoutAnswer` reads the answer's kind alone, with a documented cast. `fakeDock(options)`
    takes `{ layout, refuseReports, refuseSaves }` and keeps `saved`.
  - In a pod, headless: a layout saved through the main window's `dock` stands in `layout.json`
    beside the bounds and loads after a relaunch; a report and a layout out of shape are refused;
    the console has no `dock`.
- **Deviations in W02.T4.c, as built (2026-12-09).**
  - `.dock-theme` sets 8.11.1's `--dv-*` variables (read from its `dockview.css`) to the tokens,
    lengths in rem, and leaves out `--dv-floating-box-shadow`, which `ux_lint.py` refuses by name
    and no floating group needs. Rules beside it: the tab's type and the 2px `--accent` top rule on
    each group's visible tab, every tab hovered on `--surface-2` and pressed on `--surface-0` (in
    `lib/strokes.test.ts`'s inventory), and the focus ring, 2px `--accent`, over Dockview's
    `!important` one. The tab's `aria-label` is its title (8.11.1's `components/tab/tab.ts`), so
    `HIDE` leaves its name alone.
  - `DockTab` reads the panel's Dockview title, heard on its changes, which also names the tab, so
    the two are one; the controller sets it from the registry at each load and each panel it adds.
    `DockWatermark` reads `DockFrameContext.anyAvailable`, and adds a test, "says where to show one
    once none is shown". Both files' tests render `Dock`. Until T6 the tab has no pointer close.
  - Lengths: the drop's outline is `0.125rem` (Design note 14's 2px) in `.dock-theme`; the tab's
    rule and the focus ring stay `2px`, and the tab's spacing `0.15em`, in the rules beside it,
    which "gives every length in rem" doesn't read.
  - From the UX review: the dock's ground is `.dv-dockview`'s, set to `--surface-0`; the drop's
    outline and the strip's scrollbar take 100 ms, none under reduced motion, over Dockview's own
    timings; a sash's hit area is 2rem across, taken from the groups' content and never from a tab
    strip (W02.T9's ruling).
  - The overflowing tab strip (the UX ruling, val-w02-step3, 2026-12-09, and the owner's, no
    licence, 2026-12-10): Dockview's dropdown stays with the strip that scrolls under it, and no
    control or cap of HYPERION's own: a recorded, temporary exception to the guide's "Never scroll
    horizontally" and "a button without a label", confined to development builds, where the
    keyboard reaches every clipped tab. It ends before the first real panel is offered in a built
    run, by the no-licence route, planned as W07 (a strip that never overflows; where that can't
    hold, a labelled, focusable `.control` in the group's header actions). A splitter's keyboard
    resizing goes to W07 too.
  - From the validation: `HIDE` stands the strip's full height under the tab's rule, so that it no
    longer overflows the strip; the watermark stands at the dock's top left.
  - From the second validation (val-w02-rest): Design note 1's order holds in the dev server alone.
    The built page links `styles.css`, a chunk it shares with `smoke.html`, before `dockview.css`,
    so a rule that tied Dockview's lost there: the tab's hover and press now outrank Dockview's
    per-state colours, (0,7,0) by `:is(.dv-active-tab, .dv-inactive-tab)` over Dockview's (0,6,0).
    The tab strips stand at `z-index` 100, over the sashes' 99 in the one stacking context every
    group shares however they nest, and under the overlays' 999, so no sash takes any of a strip.
    A side-by-side sash's hit area is 1rem each side, a stacked one's 2rem up. The visible tab's
    rule is drawn by its `::after`, which takes no pointer, so `HIDE` stands the full 2rem. The
    tab's menu stands on `--surface-1`, apart from its pressed item's `--surface-0`.
  - From the final validation (val-w02-final): the lifted strips stood over Dockview's separators
    too (a view's `::before`, z-index 5), which broke for every strip they crossed. Per the UX
    ruling, the strip of every group in a side-by-side split's later view draws the 1px `--line`
    separator as its left border, inside the strip, and a stacked group's edge is its strip's top,
    with no line. A stacked sash stands 2px above Dockview's centre (`margin-top: -2px`), its hit
    area from `calc(4px - 2rem)`, so the strip below covers none of its 4px band.
  - `test/cssCascade.ts` reads a stylesheet's rules and their specificity for theme.test.ts, which
    jsdom now runs (`DOM_TESTS`), and for the `--surface-2` inventory, which reads a wrapped
    selector whole.
  - Tests beyond the list: theme.test.ts "times the drop and the strip's scrollbar at 100 ms, none
    under reduced motion", "takes a splitter's 2rem hit area from the groups' content", "draws the
    visible tab's rule over the tab, so that HIDE stands its full height", "sets the tab's menu on
    --surface-1, apart from its items' hovered and pressed surfaces", "outranks every Dockview rule
    it overrides, on importance or specificity, not order", "keeps every tab strip and every
    splitter in one stacking context, however the groups nest", "stands the tab strips over the
    splitters and under the overlays", "draws the side-by-side separator inside the strip, as its
    left border (val-w02-final)", "draws the separator on every strip off the dock's left edge,
    however the groups nest" and "stands a stacked splitter's 4px band wholly above the tab strip
    below it"; DockTab.test.tsx "follows its panel's title as it changes";
    DockWatermark.test.tsx "says where to show one once none is shown".
  - Seen in a pod's headless launch: the tabs 2rem high, the rule and the surfaces, and the
    watermark's `NO PANELS SHOWN` once both panels are closed by Delete. Headless built runs, in the
    default layout at 1280×720 and `TEST PATTERN | (LIST TEST, TEST PATTERN 2 over TEST PATTERN 3)`
    at 1600×875: every tab hovered on `--surface-2` and pressed on `--surface-0`, `HIDE` 32 px
    high, no point of a strip on a sash, the sashes reaching 15 px each side and 31 px up. In
    `TEST PATTERN | (LIST TEST over (TEST PATTERN 2 | TEST PATTERN 3))` at 1600×875, after the
    final validation: the separators at x 800 and 1200 `--line` down their whole height, strips
    included, each first tab a pixel to their right; no point of a strip on a sash; the stacked
    sash's band 4 rows above the strip, hovered and pressed, its hit area 32 px above it. The check
    by hand on the development machine is pending.
- **Deviations in W02.T5, as built (2026-12-09).**
  - `watchDockKeys(document, api)` finds the grid's order from `toJSON()`'s nesting and the group
    holding the focus by its element, else `api.activeGroup`; it shows the target and focuses its
    tab (`[role="tab"][aria-selected="true"]` in the group's element). Ctrl+] and Ctrl+[ wrap
    within the group, as F6 does across groups. The main grid alone: W03 adds the popouts' groups.
  - `Dock` keeps Dockview's API in state from `onReady` and runs the keys on the main document in an
    effect. `isTextEntry` reads an input's `type` attribute (no type is `text`) and editable content
    through `isContentEditable` where the element has it.
  - F6 with Ctrl, Alt or Meta is left alone; with the focus in no group both keys start from the
    active group; a held key repeats; Ctrl+] from a panel's content moves the focus to the tab.
  - For W03: `GalaxyMapPanel.tsx` (`instanceof HTMLSelectElement`) and `PlanetViewerDisplay.tsx`
    (`instanceof HTMLCanvasElement`) still test an event's target by its realm's class.
  - Tests beyond the list: dockKeys.test.tsx "shows the previous tab of the focused group on
    Ctrl+[, wrapping"; Dock.test.tsx "moves to the next group on F6 in the main window".
- **Deviations in W02.T6, as built (2026-12-09).**
  - `placement.ts` takes `api.ts`'s `PanelPlace` and `PanelNeighbour` (the refactor after T6),
    `window` `{ kind: "main" }`, its `SplitSide` derived from the latter; with `dockShapeOf`,
    `DockShape` and `ShowPosition` (`group`, `split`, `main-right`).
  - The controller takes `states` in its options and gains `hiddenPlaces` (first copies, by panel
    ID), `isShown`, `toggle(instance)`, `hide(instance)`, `newCopy(panel)` and `focus(instance)`,
    T7.b's `run` to call them. It reads places at each `structure` change and at once after its own
    hides and adds; `restore` reads them afresh and clears the hidden places until T8.b brings them.
  - `HIDE` on the tab and `tabMenuItems` (`dock/tabMenu.ts`, `HIDE` alone) call
    `panel.api.close()`, as Delete does, not `hide`, so W04's lock guards Dockview's close itself,
    and the next read records the place. `focusTab` is `dockKeys.ts`'s.
  - `ux_lint.py` reads a private name such as `#add` as a hex colour; the controller's is `#addCopy`.
  - `restore` doesn't suspend the tracking (Design note 6): it reads the places from the loaded
    layout, and Dockview's late change then finds nothing gone. It records no place and discards no
    state for the panels a load drops, so a dropped copy 2 reopens with its old state: W06 decides.
  - The places and the shape read `grid.root` alone: W03 reads `popoutGroups` and sets `window`, or
    a popped-out panel reads as hidden. Since T8.b the three functions take the kept form.
  - T7.b's `run` parses its command's `panel` first; `toggle` on a further copy not shown does
    nothing, and `toggle` and `newCopy` of a panel the build doesn't offer do nothing. With copy 1
    hidden, New opens copy 2 on the main grid's right.
  - From the validations: the live region speaks the ship's words (the UX ruling, val-w02-rest):
    `dockAnnouncement` answers `<TITLE> HIDDEN` on `close` and `<TITLE> SHOWN` on `open`, `null`
    otherwise until W03 rules its words; Dockview announces no move and no load. `DockTab`'s remark
    gives Delete as the keyboard's path to hide (Risks).
  - Tests beyond the list: tabMenu.test.tsx "a tab's menu"; placement.test.ts "shows in its group
    at its index, held to the strip", "takes the tab before it, else the tab after it, as its
    neighbour", and the fallback test's cases one each under its name, "before its tab neighbour"
    among them; dockController.test.tsx "shows no further copy that isn't shown" and "shows and
    copies no panel the build doesn't offer"; Dock.test.tsx's live region: "says a panel's title and
    HIDDEN as it is hidden", "says its title and SHOWN as it is shown", "says nothing as a tab moves
    to another group" and "says nothing as a layout loads".
- **Deviations in W02.T7.b, as built (2026-12-09).**
  - `MenuEntry` gains `checkbox` and `radio` items (`label`, `checked`, `enabled`, `action`) and
    `MenuSubmenu` an optional `enabled`; `MenuAction` gains `command`. `menuDispatch`'s handlers
    gain `sendCommand`, which `main()` gives `dockIpc.ts`'s `dispatchMenuCommand`: it sends the
    command, then redraws from the last report. `electronTemplate` doubles every `&` in a label,
    Electron's mnemonic mark, read alike on every platform.
  - `instrumentPanelsMenu(dock, developmentBuild)` (`INSTRUMENT_PANELS_LABEL`) stands first in
    View, before the full-screen item, disabled before the first report and where no category
    has a panel to offer.
  - The controller takes `bridge: DockBridge | null` (`Pick<DockApi, "reportDock">`; T8.b adds
    `saveLayout`) and gains `report()` and `run(command)`. It reports at each `structure` change,
    each command and each restore, where the report's JSON text, whole, differs from the last sent
    (so W03's, W04's and W06's members are compared too), and logs a refusal. `Dock` takes an
    optional `bridge`; `MainWindow` passes `window.hyperion.dock` and runs `onMenuCommand`'s
    commands once the dock is ready.
  - In a pod, headless: Debug lists both test panels checked; LIST TEST's checkbox hides it and
    shows it back in its group; New TEST PATTERN adds TEST PATTERN 2 with its own checkbox, the
    title turning `CUSTOM`. Still to run: the development machine and the owner's Mac.
  - Tests beyond the list: instrumentPanels.test.ts "unchecks a hidden panel", "disables New at the
    cap", "leaves out a category with no available panel" and "stands disabled where no panel can
    be shown"; electronMenu.test.ts "doubles an ampersand…" and "sends a command for the dock",
    and, from the second validation, a greyed submenu in "keeps roles, labels, accelerators and
    enabled as given"; dockIpc.test.ts "sends a command on its channel while the main window
    stands"; dockController.test.tsx's `run` cases and "warns when main refuses the report";
    MainWindow.test.tsx "lets the menu's commands go once it is gone".
- **Deviations in W02.T8.b, as built (2026-12-09).**
  - `dock/savedDockview.ts`: `keptLayout(json)` and `dockviewLayout(kept)`, the orientation mapped
    by comparison, so no cast is needed. `defaultLayout`, `sameArrangement`, `placesOf` and
    `dockShapeOf` take the kept form, and the controller reads `keptLayout(api.toJSON())`.
  - `restore(layout: SavedLayout)`, which W06's wholesale loads take, beside `defaultSaved()`,
    `saved()`, `flush()` and `SAVE_DEBOUNCE_MS` (250). `watchPage(page)` hears the window's
    `pagehide`, which flushes, until its release, which `Dock`'s effect calls and which lets a
    pending save go too; W03's popouts take no page. `DockBridge` gains `saveLayout`. A restore
    takes a hidden place only for an offered first copy it doesn't show. The dock's first load
    counts as saved, writing nothing back, so a refused file stays until the kept layout changes (a
    tab switch included); a later load, W06's wholesale ones, saves 250 ms after its own late
    change, and `flush` saves it at once. A save that changes nothing isn't sent.
  - For W03: `keptLayout` and `dockviewLayout` keep the main grid alone; W03 adds `popoutGroups`
    both ways, as `parseDockview` does, or `saved()` drops every popout.
  - The plan's "saves 250 ms after the last change and at once on pagehide" is a `describe` around
    two tests, one reason each, as are the review's added cases.
  - `MainWindow` keeps its work area empty until `loadLayout` answers (a rejection reads as the
    default), then mounts `Dock` with `layout`; a window with no bridge opens on the default.
    `fakeDock`'s `layout` may be a promise, answered later.
  - In a pod, headless: a layout with LIST TEST hidden and TEST PATTERN 2 added came back after a
    relaunch under `CUSTOM`, LIST TEST showing back beside TEST PATTERN; a broken `layout.json`
    gave `DEFAULT` and one log line. Still to run: the development machine, and the drag kept more
    than 250 ms before a quit, which waits for W03's freeze.
  - From the second validation: T6's "shows and copies no panel the build doesn't offer" builds its
    controller to T8.b's options (`bridge: null`) and restores `defaultSaved()`.
  - Tests beyond the list: savedDockview.test.ts "keeps only the members the file holds";
    dockController.test.tsx "saves the layout a later load gives…", "writes nothing back for its
    own load", "lets the page and a pending save go once released", "warns when main refuses the
    layout" and "drops a hidden place for a panel the layout shows or the build doesn't offer";
    MainWindow.test.tsx "opens on the default when main gives no layout".
- **W02.T9's ruling (the UX review agent, 2026-12-09): accepted with changes**, which the draft
  and the client now carry.
  - In the guide: the frame stays "fixed", its work area the dock in the main window and panels
    on a grid in the development console, whose navigation bar is a third part; "each display has
    a unique title in the same place, and each instrument panel a unique title on its tab"; Delete
    is the keyboard's way to hide and the tab's menu the pointer's; the splitter's bands and its
    hit area off the tab strips; state changes eased out, a tab switch instant; the drop's outline
    `0.125rem`; the `DISPLAY` row's added rename removed.
  - In the client (`fix(client): W02.T4.c The guide's ruling`): `HIDE` in `--accent`, `--text`
    under the pointer; the tab's menu's items `2rem` high in the tab's type and `--accent`,
    hovered and pressed, sizes in rem; the splitter's hit area taken from the groups' content,
    `--accent` while dragged; the splitter's band and the drop's outline eased out.
  - No key resizes a split: W07's, with keyboard docking. Considered and left: a grip marking a
    splitter at rest. The overflowing tab strip's exception (W02.T4.c's record) stands in the
    draft, with its end.
  - From the second validation (val-w02-rest), in the draft: Backspace beside Delete; the tab's
    menu on `--surface-1`; the live region's words, and `<PANEL> HIDDEN` and `<PANEL> SHOWN`
    (Status) in the word list, per the UX ruling of 2026-12-10.
  - **The UX ruling of 2026-12-10 (val-w02-final, the UX decision agent with the ux-reviewer): the
    separators and the tab strips.** Side by side, the `1px` `--line` separator runs along the
    tab strips, drawn inside each strip as its left border (W02.T4.c), not by lifting Dockview's
    own over it, which would cut the first tab's left pixel and its focus ring. Stacked, the lower
    strip's top is the groups' edge, with no line, which would cut the visible tab's `--accent`
    rule. The splitters' band and hit area still stop at the strips. The draft reads "between
    `1px` `--line` separators, which run along the tab strips side by side; a stacked group's
    edge is its strip's top" and "A splitter between two groups lies along the separator", in
    place of the lane's unruled "separators that stop at the tab strips".
