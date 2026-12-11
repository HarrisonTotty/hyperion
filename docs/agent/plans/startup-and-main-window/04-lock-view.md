# Plan W04: Lock View

- **Milestone:** none: step 4 of the brainstorm's
  [Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack).
- **Depends on:** [W02](02-the-dock.md) and [W03](03-popouts-and-the-panel-contract.md) as built,
  and through them [W01](01-electron-groundwork.md)'s menu template, header strip and `MainWindow`.
- **Brainstorm sections covered** (in [the brainstorm](../../brainstorming/startup-and-main-window.md)):
  "Lock View", whole; the lock's parts of "Who owns what" and "Layouts: saving, restoring and
  presets"; the lock's mark under "The guide's revisions"; Decisions 4 and 6, and Decision 8's last
  sentence.

## Goal

When this plan is done, View > Lock View is a checkbox that freezes the layout in the main window
and in every popout, as the brainstorm's Lock View table sets out: no splitter moves, no tab or
group drags or tears out, no panel hides, pops out or docks back, the menu's panel items and File >
Close Window on a popout are disabled, and on macOS and Windows no popout window moves, resizes or
closes. Tabs still switch, the panels work as before and the main window stays resizable. The lock
is saved with the layout, so a locked bridge opens locked, popouts included, and a mark in the
header strip says so. W06's wholesale changes read the same flag.

## Scope and non-goals

- In scope: the checkbox and its command; every row of the Lock View table but the wholesale row;
  the lock in the saved layout and the dock's report; the mark, drafted for the guide; the Linux
  caveat, recorded.
- Not here: the wholesale row. W06 disables its items from `MenuState.locked` and classes its
  commands in `lockRefuses`. Not used: Dockview's group-level `locked`; the lock is the whole
  dock's. No accelerator for Lock View (W06's accelerator draft). No server or crew role sets the
  lock (Decision 6).

## Provides

```ts
// apps/hyperion/src/renderer/src/dock/viewLock.ts
/** Lock View in the renderer: a watched value, as a panel's host reads it, which the dock sets. */
export interface ViewLock extends HostValue<boolean> {
  set(locked: boolean): void;
}
export function createViewLock(locked: boolean): ViewLock;
/** Given by `MainWindow` around the header strip and the dock; null on the development console. */
export const ViewLockContext = createContext<ViewLock | null>(null);
export function useViewLocked(): boolean; // false where no lock is given
export interface LockOptions {
  readonly locked: boolean;
  readonly disableDnd: boolean;
}
export function lockOptions(locked: boolean): LockOptions; // both options, always together
/** Whether the lock refuses a command: an exhaustive switch over `MenuCommand`, no default. */
export function lockRefuses(command: MenuCommand): boolean;

// apps/hyperion/src/renderer/src/dock/lockedTabKeys.ts
/** Stops Delete and Backspace on a focused tab of one dock document while the view is locked. */
export function guardLockedTabKeys(document: Document, lock: ViewLock): () => void;

// apps/hyperion/src/main/popouts.ts (W03's)
/** The three user calls on a popout's OS window on macOS and Windows; none on Linux. */
export function applyPopoutLock(
  window: TrackedWindow,
  locked: boolean,
  platform: NodeJS.Platform,
): void;
```

- **Types extended** in `api.ts`: `MenuCommand` gains `{ kind: "set-lock"; locked: boolean }`;
  `DockReport` and `SavedLayout` gain `locked: boolean`, a file without it reading `false`.
  W02's `readMenuCommand` takes `set-lock`.
- **Main:** W01's `MenuState` gains `locked`, main's copy of the lock, and W02's
  `instrumentPanelsMenu(dock, developmentBuild)` takes it as a third argument. W03's
  `TrackedWindow` gains `setMovable`, `setResizable` and `setClosable`; `PopoutWindows` gains
  `setLocked(locked)` (every popout now, and each one tracked later) and `unlockForQuit()`, and its
  `close(name)` makes the window closable first.
- **The mark:** `LockMark` (`components/LockMark.tsx`), in W01's `HeaderStrip` and W03's
  `PopoutStatusLine`; `VIEW LOCKED` joins the guide's nomenclature list.

## Consumes

- **W01:** `menuTemplate`, `MenuState` and its `MenuEntry` data; `HeaderStrip`; `MainWindow`; the
  profile store's `layout.json`, read at `ready`; the quit at the main window's `closed`.
- **W02:** `Dock`, `DockTab` and its `HIDE`, `tabMenuItems` and `watchDockKeys`; `DockController`'s
  `run`, `restore`, `flush`, report and saved layout; `createPanelHost`'s `HostFeeds`, `HostValue`;
  `DockReport`, `MenuCommand`, `SavedLayout`, `LayoutAnswer`, their parsers and `readMenuCommand`;
  `instrumentPanelsMenu`; `MainWindow`'s wait for `loadLayout` before it mounts the dock; the test
  helpers `dockFixture.ts` and `secondWindow.ts`.
- **W03:** `PopoutWindows`, `TrackedWindow`, the clamp before `track` and `setMinimumSizes`; the
  layout's freeze at `before-quit`; `DockHeaderActions` as W03 fills it (`POP OUT`, `DOCK BACK`,
  the status line) and Pop Out and Dock Back in `tabMenuItems`; `watchTearOut`;
  `addDockDocumentSetup`; `close-popout`, `set-interface-scale` and File > Close Window on
  `MenuState.focusedWindow` (`FocusedWindow`); `PopoutStatusLine`.

## Design notes

Dockview's facts are from 8.11.1's source at its tag (`dockviewComponent.ts`, `gridview.ts`,
`options.ts`, `optionsModules.ts`, `contextMenuService.ts`, `dndCapabilities.ts`, `tab.ts`,
`tabs.ts`); Electron's from v45.1.0's `browser-window.md`, `native_window_mac.mm`,
`native_window_views.cc` and `browser.cc`. All were read on 2026-12-08, none run.

1. **One store, in the renderer.** The renderer owns the layout ("Who owns what"), so it owns the
   lock. `MainWindow` makes the `ViewLock` once `loadLayout` answers and gives it by context to the
   header strip and the dock, and to each host as the lock in its `HostFeeds`. Whatever reads it in
   a popout runs in the opener's React tree, portalled there, so no popout needs a message of its
   own. Main keeps only a copy, for the menu and the popouts' OS windows.
2. **What Dockview blocks.** `locked` disables every sash. Its setter walks the main grid, the edge
   shell and every floating and popout grid; a popout grid that `fromJSON` restores takes it when
   its window opens; every branch node takes its grid's. `disableDnd` turns both drag backends
   off on every tab and group header and refuses the groups' drop overlays. Both are in
   `PROPERTY_KEYS_DOCKVIEW`, so `Dock` passes `lockOptions(useViewLocked())` as props and
   `dockview-react` hands each change to `updateOptions`. Neither touches the API, the context
   menu, the header actions or the tab strip's own keys.
3. **Tabs still switch, with no work** (Decision 4). A tab activates on its `pointerdown`, and on
   Enter or Space in its strip, and neither path checks an option. The strip's arrows, Home and End
   and W02's `watchDockKeys` (F6, Ctrl+] and Ctrl+[) move the focus or the shown tab only.
4. **The chrome reads the lock.** `DockTab` renders no `HIDE`. `DockHeaderActions` renders neither
   `POP OUT` nor `DOCK BACK`, and keeps the popout's status line, which shares its slot.
   `tabMenuItems` returns `[]`, which Dockview shows as no menu. The strip closes the focused tab
   on Delete or Backspace, checking nothing, so `guardLockedTabKeys` stops those two keys alone in
   the capture phase when their target is a `.dv-tab`. It tests the target by its own `matches`,
   reached through an `in` check, never by `instanceof Element`, which is false for an element of
   a popout's realm. `addDockDocumentSetup` installs it in every dock document, the main one
   included. No plan offers Dockview's maximize.
5. **Refused as well as disabled.** `lockRefuses` classes each command, and `DockController.run`
   drops a refused one while locked, which catches one sent before the menu was redrawn. It
   classes `toggle-panel`, `new-copy` and `close-popout` as refused, and `set-lock`,
   `set-interface-scale` and W02's `focus-panel` as allowed, since a focus changes no layout. W06
   classes its own kinds: with no default branch, a new kind fails to compile until it is classed.
   `watchTearOut` checks the lock before it pops out, though no drag starts under `disableDnd`.
6. **Keyboard docking.** Dockview 8.11.1's `keyboardNavigation`, Ctrl+M with it, needs the
   commercial `dockview-enterprise` (Risks), so the dock has no keyboard docking to turn off. Its
   keyboard paths are W03's: `POP OUT` and `DOCK BACK` on the group's header, and the tab's menu on
   Shift+F10 or the menu key. Note 4 removes both under the lock.
7. **The lock is no layout change.** Setting or clearing it leaves the station title as it stands,
   keeps no previous layout (Decision 10) and records no place. Dockview fires no layout change for
   it, so `run` calls `flush` after `set-lock`, which reports and saves at once.
8. **A restored lock holds before the first interaction.** The `ViewLock` starts from the answered
   layout's `locked` and the dock mounts after it, so Dockview is built locked, with no drag,
   before `fromJSON` runs. Main seeds its copy at `ready` from the layout it validated, so each
   popout `fromJSON` reopens is locked as it is tracked, before the renderer's first report.
9. **The OS windows.** `applyPopoutLock` makes all three calls on macOS and Windows, and none on
   Linux (note 11). `track` applies main's copy after W03's clamp, and each report that changes
   the copy applies it to all. Electron's `setResizable(false)` on Windows sets the window's limits
   to its size and restores the earlier ones on `true`, so while a popout is held
   `setMinimumSizes` keeps the minimums and applies none, and unlocking applies the last ones after
   `setResizable(true)`.
10. **The quit.** Electron cancels `close()` on a window that isn't closable, on macOS and Windows,
    and a quit with it (`NativeWindowMac::Close`, `NativeWindowViews::Close`,
    `Browser::OnWindowCloseCancelled`). So `unlockForQuit` runs at `before-quit`, which Electron
    emits before it closes the windows, and `close(name)` makes its window closable first. W03's
    freeze has kept the layout, its lock included.
11. **Linux.** `setMovable` and `setClosable` do nothing there. `setResizable(false)` sets the
    window's minimum and maximum to its size (`NativeWindowViews::SetResizable`), and GNOME's
    mutter then refuses the window full screen (`meta_window_recalc_features`), which the lock
    must leave. So on Linux `applyPopoutLock` touches no window property, and a popout's lock is
    Dockview's `locked` and `disableDnd` alone: the window manager can move, resize and close it.
    Main doesn't cancel that close with `preventDefault` in the `close` event: a close button that
    does nothing reads as a hung window, and the brainstorm accepts the outcome. The panels dock
    back as usual, the lock stays set, and the layout is saved as left.
12. **The lock in files.** `SavedLayout.locked` is HYPERION's part. A file without it reads as
    unlocked, so W02's files stay valid at version 1; one that isn't a boolean fails the file.
    Only `MainWindow`'s first read takes it: `DockController.restore` ignores it, so applying a
    preset, importing a file and restoring the previous layout keep the client's lock. The lock is
    the client's preference (Decision 6), and a file from another bridge mustn't lock this one.
13. **The menu.** Lock View is a checkbox after Station Layouts, checked from `MenuState.locked`.
    Its click sends `set-lock` with the opposite of `MenuState.locked`, not the item's own toggle,
    so a stale menu can't invert it. Under the lock every Instrument Panels item is disabled, New
    `<TITLE>` included (Decision 8), and so is W03's File > Close Window while
    `MenuState.focusedWindow.kind` is `"popout"`. On the development console it stays enabled,
    since that window is no part of the layout. A native item can't say why it is disabled
    (`toolTip` is macOS only): the checked Lock View beside it and the mark say it.
14. **The mark, a draft.** `VIEW LOCKED` in upper-case `--text-muted` after the station title, with
    no rule: the banner's rule marks modes of operation, and the lock is the station layout's
    state. It is text, never colour alone, in an `output` mounted with the strip and empty while
    unlocked, so a change is announced. The popout's status line carries it too, at its start,
    since whoever is at that monitor may not see the main window. The draft adds `VIEW LOCKED` to
    the nomenclature list as a Status ("One name per thing"). The UX review agent rules on it.

## Tasks

### W04.T1 The lock in the renderer, saved and reported

**Built** (2026-12-11): see "Deviations in W04.T1, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/viewLock.ts`; `MainWindow` makes the lock and gives it; `Dock` passes `lockOptions`;
each host's `locked`; `run` takes `set-lock`, drops what `lockRefuses` names and flushes; the report
and saved layout carry `locked`, and `restore` ignores it; `api.ts`'s members, `readMenuCommand`
and the two parsers (Design notes 1, 2, 5, 7, 8 and 12).

- Tests: `dock/viewLock.test.ts`: "classes toggle-panel, new-copy and close-popout as refused",
  "classes set-lock, set-interface-scale and focus-panel as allowed", "tells its watchers once for
  each change". `dock/dockController.test.tsx`: "drops a refused command while locked", "runs every
  command while unlocked", "reports and saves at once on set-lock", "keeps the station title when
  the lock is set", "keeps the client's lock across a restore". `dock/Dock.test.tsx`: "builds the
  dock locked when the answered layout is locked", "gives each panel's host the lock".
  `main/dock/parseSavedLayout.test.ts`: "reads a layout without a lock as unlocked", "refuses a
  lock that is not a boolean". `main/dock/parseDockReport.test.ts`: "refuses a report without its
  lock". `preload/dockApi.test.ts`: "hands on set-lock with its boolean".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock src/main/dock
src/preload/dockApi.test.ts` passes; `just ci` passes.

### W04.T2 The dock's chrome under the lock

**Built** (2026-12-11): see "Deviations in W04.T2, as built" under
[Risks](#risks-and-open-points).

Size S. `DockTab`, `DockHeaderActions` and `tabMenuItems` read the lock; `dock/lockedTabKeys.ts`,
installed through `addDockDocumentSetup`, its test listed in `vitest.config.mts`'s `DOM_TESTS`;
`watchTearOut`'s check (Design notes 4 and 5).

- Tests: `dock/DockTab.test.tsx`: "shows no HIDE while locked". `dock/tabMenuItems.test.ts`, new if
  W02 left none: "offers nothing while locked". `dock/DockHeaderActions.test.tsx`: "offers neither
  POP OUT nor DOCK BACK while locked", "keeps the popout's status line while locked".
  `dock/lockedTabKeys.test.ts`: "stops Delete and Backspace on a focused tab while locked", "stops
  Delete on a tab in a second window's document" (W02's `secondWindow.ts`), "lets Enter, Space and
  the arrows through while locked", "lets Delete through in a panel's text field", "lets Delete
  through once unlocked". `dock/tearOut.test.ts`: "pops nothing out while locked".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock` passes; `just ci` passes.
  By hand on the development machine, with `"locked": true` set in the profile's `layout.json`,
  which T1 reads at launch, since Lock View's item comes in T3; in the main window and a popout: a
  splitter, a drag of a tab or a group's header, a drag out of every window, Delete on a focused
  tab and a right click change nothing; a click, Enter and Ctrl+] each switch the tab shown; the
  main window resizes, its panels keeping their proportions and the title not turning `CUSTOM`.

### W04.T3 The menu

**Built** (2026-12-11): see "Deviations in W04.T3, as built" under
[Risks](#risks-and-open-points).

Size S. `MenuState.locked`, seeded at `ready` from the parsed layout, then each accepted report's;
View > Lock View; `instrumentPanelsMenu` and Close Window on a focused popout disabled under the
lock (Design note 13).

- Tests: `src/main/menu/template.test.ts`: "checks Lock View while locked", "sends set-lock with
  the opposite of the lock", "disables Close Window on a focused popout while locked", "keeps Close
  Window enabled on the development console while locked" (`focusedWindow` of kind `"popout"`, then
  `"dev-console"`). `main/menu/instrumentPanels.test.ts`: "disables every panel's item while
  locked, New included". `main/dock/dockIpc.test.ts`: "seeds the lock from the saved layout",
  "takes the lock from each report it accepts".
- Accept: `pnpm --filter hyperion exec vitest run src/main/menu src/main/dock` passes; `just ci`
  passes.

### W04.T4 The popout windows

**Built** (2026-12-11): see "Deviations in W04.T4, as built" under
[Risks](#risks-and-open-points).

Size S. In `main/popouts.ts`: `applyPopoutLock`, `TrackedWindow`'s three calls, `setLocked`, the
lock at `track`, the minimums held while a popout is held, `unlockForQuit` at `before-quit` and
`close(name)` making its window closable first (Design notes 8 to 11). `applyPopoutLock` takes the
platform, and its TSDoc states the Linux caveat.

- Tests: `main/popouts.test.ts`, on fake windows: "locks every tracked popout when the lock is
  set", "locks a popout tracked while the lock is set", "unlocks every popout when the lock
  clears", "holds no window property of a popout on Linux", "holds the minimums while locked and
  applies the last ones as it unlocks", "makes every popout closable at the quit", "makes a popout
  closable before closing it".
- Accept: `pnpm --filter hyperion exec vitest run src/main/popouts.test.ts` passes; `just ci`
  passes. By hand on the development machine (Linux, X11): a locked popout's splitters, tabs and
  header hold as in the main window, View > Enter Full Screen fills its display and leaves full
  screen at its old size, and the window manager's move, resize and close work, the close docking
  its panels back with the lock still set (Design note 11). By hand on the owner's Mac, and on
  Windows when one is to hand: a locked popout can't be moved, resized or closed (its close button,
  ⌘W or Ctrl+W, Alt+F4 on Windows) and still enters full screen from View; Quit and closing the
  main window each quit; the next launch reopens the popouts locked.

### W04.T5 The mark, and the guide's draft

**Built** (2026-12-11): see "Deviations in W04.T5, as built" under
[Risks](#risks-and-open-points).

Size S. `LockMark` in `HeaderStrip` and `PopoutStatusLine`; in the guide, the draft entry under
"Layout" and `VIEW LOCKED`'s row in the nomenclature list, as a Status, for the UX review agent
(Design note 14).

- Tests: `components/LockMark.test.tsx`: "reads VIEW LOCKED while locked", "is empty while
  unlocked", "renders nothing without a lock". `dock/PopoutStatusLine.test.tsx`: "shows VIEW
  LOCKED while locked".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/components/LockMark.test.tsx
src/renderer/src/dock` passes; `python3 .claude/skills/console-ux/scripts/ux_lint.py
apps/hyperion/src/renderer/src/components/LockMark.tsx
apps/hyperion/src/renderer/src/components/HeaderStrip.tsx
apps/hyperion/src/renderer/src/dock/PopoutStatusLine.tsx` finds no error; `just ci` passes; the
  UX review agent's ruling is recorded in Risks.

## Verification

Every task's acceptance passes. Then, by hand on the development machine with two popouts: every
row of the brainstorm's table and the mark under the lock; the "Still allowed" paragraph under the
lock (a panel's own controls, a tab switch, focusing a window, full screen of the main window and
of a popout, and the main window resized with its panels' proportions kept and its title not
turning `CUSTOM`); a relaunch, the popouts reopened locked; the lock cleared, every row free again.
W04.T4's macOS and Windows rows are the owner's or wait for a Windows machine, and are recorded
here as they run.

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction: keyboard docking is not in the free Dockview.** In 8.11.1
  `keyboardNavigation` needs the `KeyboardNavigation` module, which ships with `KeyboardDocking` in
  the commercial `dockview-enterprise` (`optionsModules.ts`, `modules.ts`; dockview.dev's licence
  page). The table's "keyboard docking (Ctrl+M) is turned off" has nothing to turn off; even
  licensed, 8.11.1's `DockviewKeybindings` has no docking key to turn off alone. W02's Risks carry
  the same for "The dock" and "Dragging out".
- **Brainstorm correction: a focused tab hides on Delete or Backspace,** so the table's "Hiding
  panels" row also needs `guardLockedTabKeys` (Design note 4; W02's Risks).
- **Brainstorm correction: "no header actions".** The popout's status line stands in the header
  actions (W03), so the row reads "no Pop Out or Dock Back in the header actions".
- **Brainstorm correction: a locked popout cancels the quit on macOS and Windows** unless main makes
  it closable first (Design note 10); the paragraph after the table gains this.
- **Brainstorm correction: the popout row and the Linux paragraph.** On Linux main holds no window
  property: `setResizable(false)` would cost full screen under GNOME's mutter, which "Still
  allowed" keeps (Design note 11). The table's last row holds on macOS and Windows; the paragraph
  after it reads "On Linux a locked popout can still be moved, resized and closed by the window
  manager".
- **The Linux caveat, recorded.** There the window manager can still move, resize and close a
  locked popout; Dockview's lock holds inside it, closing it docks its panels back, and the lock
  stays set (Design note 11).
- Open: whether Alt+F4 reaches a Windows popout whose system menu's Close is disabled, and whether
  a double-click on its title bar maximizes it; W04.T4's Windows check answers both.
- T1 and T3 reconcile the names shared across plans (`DockHeaderActions`, `FocusedWindow`, W03 as
  Close Window's owner) with W02 and W03 as built, before their own changes.
- Read in the source, not run: that the page's own `window.close()`, which Dockview uses, passes a
  window that isn't closable (`WebContents::CloseContents` destroys the contents unchecked), and
  that `disableDnd`'s update reaches popout groups (`createGroup` adds each to the component's
  `groups`). The checks by hand of W04.T2 and T4 cover both.
- **Deviations in W04.T1, as built (2026-12-11).**
  - `DockControllerOptions.lock?: ViewLock` is optional, the controller making an unlocked one of
    its own where none is given, so that a dock built without `MainWindow` (a test's) stands.
    `Dock` takes `ViewLockContext`'s lock once, or one of its own, feeds it to every host and the
    controller, passes `lockOptions` after `DOCK_OPTIONS`, and gives the lock it holds by
    `ViewLockContext` around Dockview, so that T2's and T5's chrome reads it under any dock.
    `DockReady` gains `feeds`, the hosts' feeds: no panel renders its host's lock yet, and a readout
    in `TEST PATTERN` would be new words for the UX ruling, so the dock's test reads the feed.
    `MainWindow` makes the lock beside the answer it holds (`Loaded`), not in a render.
  - `run` drops a refused command before its switch while locked, sending no report; `set-lock`
    sets the lock and calls `flush`. `set-interface-scale` is not yet a `MenuCommand`: W03.T4,
    which adds it, classes it allowed in `lockRefuses` (its compile error names the place) and
    adds it to `viewLock.test.ts`' allowed list.
  - `parseSavedLayout` reads an absent lock as `false`, and refuses the dock part for any value that
    isn't a boolean, `null` among them, the profile store then opening the default, unlocked.
    `LayoutFile` gains `locked` (`false` beside no dock layout), which `LayoutStore.save` writes
    with the dock's other members through `updateLayout`. `parseDockReport` refuses a report whose
    `locked` isn't a boolean. W02's preload test's command outside the set was `set-lock`; it is
    `lock-view` now.
  - The names shared with W03, read as built: `DockHeaderActions` (W03.T2) and `FocusedWindow`
    (`main/menu/focusedWindow.ts`, W03.T9) stand. `addDockDocumentSetup` (W03.T3),
    `PopoutStatusLine` (W03.T10) and `set-interface-scale` (W03.T4) don't yet, so T2's install of
    `guardLockedTabKeys` waits on W03.T3, and T5's mark in the status line on W03.T10.
  - A lock in `layout.json` holds only beside a dock layout, which a fresh profile writes at its
    first change: T2's check by hand sets `"locked": true` in a file that holds one.
  - For T4, from W03.T6's lane: unlocking a popout must apply its last minimums after
    `setResizable(true)` (Design note 9), and the layout store's freeze at `before-quit` is never
    lifted, so a quit the lock cancels would leave later changes unsaved: `unlockForQuit` must run
    before the freeze, or a cancelled quit must lift it.
  - In a pod, a headless built run driven over the dock's menu-command channel from main:
    `set-lock` made every tab undraggable and disabled every sash; a hide and a new copy sent after
    it were dropped; `layout.json` held `"locked": true` at once; a relaunch built the dock locked;
    `set-lock` false cleared and saved it. On a staged two-tab group, locked, a `pointerdown` and
    Enter each switched the tab shown. Delete on a focused tab still hides it: T2's
    `guardLockedTabKeys`.
- **Deviations in W04.T3, as built (2026-12-11).**
  - Lock View follows Instrument Panels directly, before the separator. Station Layouts ▸ isn't in
    the menu yet (W06's `stationLayoutsMenu`); it goes between the two when it comes.
  - Main's copy is `LockCopy` in `main/dock/dockIpc.ts`. It is made before the menu, which draws
    at once, and so before the `LayoutStore`. It is seeded from `layoutAnswerOf(store.layout())`,
    which `layoutStore.ts` now exports: the answer the dock is given at `ready`, so main's copy and
    the renderer's lock start equal. It is built on the `savedLayoutOf` that the store's
    constructor uses and the `answerOf` that `load()` uses, and `layoutStore.test.ts`' "answers at
    ready from the file what a store made over it answers" checks it.
  - `DockHandlerDeps.lock` takes each accepted report's lock before `onReport`, so the menu drawn
    there checks Lock View from the new lock. `dockIpc.test.ts` adds "keeps the lock over a report
    it refuses" and "takes the lock before onReport, so that the menu drawn there checks Lock View
    from it". `index.ts`' `onReport` is left as it was for T4's `setLocked`.
  - For T4: `PopoutWindows` is made before the copy, so T4 calls `popouts.setLocked(lock.locked)`
    once the copy is made, to lock each popout it reopens. Since `take` runs before `onReport`,
    T4 compares each report's lock with a value of its own, or makes `setLocked` idempotent.
  - W03.T9's `closeWindowItem` (`template.ts`) still owns Close Window, as built, and takes the
    lock as a second argument: the check of W03 as Close Window's owner, which the Risks above ask
    of T1 and T3.
  - `ApplicationMenuHost` gains `locked`, and `sameMenuState` compares it, so a changed lock draws
    the menu again: `electronMenu.test.ts`' "draws Lock View again as main's copy of the lock
    changes".
  - Under the lock, Instrument Panels and its category submenus stay enabled, so their checks still
    say what is shown; every item in them is disabled. `instrumentPanels.test.ts` adds "keeps its
    submenus open while locked, so that the checks still say what is shown", and
    `template.test.ts` adds "keeps Lock View enabled, locked or not".
  - Lock View is enabled before the first report, as at every other time. The renderer runs menu
    commands only once the dock is ready, so a `set-lock` sent before that is lost. The redraw after
    the click puts the check back.
  - In a pod, a headless built run driven through the main process's inspector, the menu's items
    clicked there:
    - Lock View's click locked the dock and checked it, and a second click unlocked it.
    - Under the lock, every Debug item greyed, New included, and so did File > Close Window on a
      focused popout. On the development console Close Window stayed enabled.
    - At a relaunch, Lock View was checked from the menu's first draw, before the first report.
- **Deviations in W04.T4, as built (2026-12-11).**
  - **`applyPopoutLock(window, locked, platform)`** takes a `Pick` of `TrackedWindow`'s three
    calls, which any `TrackedWindow` meets. It calls `setMovable`, `setResizable` and
    `setClosable`, each with `!locked`, on `darwin` and `win32` alone; every other platform is taken as Linux is,
    touching nothing. Its TSDoc states the Linux caveat.
  - **`PopoutWindowsDeps` gains `platform`**, which `index.ts` gives as `process.platform`.
  - **`PopoutWindows`.**
    - `setLocked(locked)` applies the lock to every popout. A popout tracked while it holds comes up
      locked after W03's clamp.
    - `setMinimumSizes` keeps each tracked popout's last minimum by name, and applies none while
      the lock holds the windows (macOS and Windows). On Linux the minimums still apply, no lock
      holding the window there. A late report of a window gone keeps nothing, so that a popout
      restored under its name takes none of its minimum.
    - As the lock clears, each popout takes its last minimum after `setResizable(true)`. This
      follows W03.T6's record: `setMinimumSizes` kept no minimums, so W04.T4 keeps the last ones.
    - `unlockForQuit()` makes every popout closable on macOS and Windows, and on Linux does
      nothing. It leaves the lock set.
    - `close(name)` calls `setClosable(true)` before `close()` on macOS and Windows.
    - The minimums kept are forgotten at the window's `closed`.
  - **The lock in `index.ts`,** from W04.T3's `LockCopy`. `index.ts` calls
    `popouts.setLocked(lock.locked)` as the copy is made at `ready`, seeded from the layout the dock
    is answered, so that every popout the dock reopens at launch comes up locked before the first
    report (Design note 8). It calls it again at each accepted report, before `setMinimumSizes`,
    the copy having taken the report's `locked` (W04.T1) first.
    - Built before T1, the call passed `lockedUntilW04T1`, typed `"locked" extends keyof DockReport
? never : false`. That read false for every report, and failed to compile once T1 gave
      `DockReport` its `locked` (TS2322, checked on the rebase onto T1), so the rebase made the call
      `report.locked`.
    - `setLocked` ignores an unchanged lock, since `onReport` can't see the old value, the copy
      having taken the new one before it.
    - `app.on("before-quit")` calls `unlockForQuit()`. It is registered as `PopoutWindows` is
      made, before `freezeAtQuit`, so it runs before the layout's freeze: T1's record's "must run
      before the freeze" holds, and no quit is left for the freeze to outlast.
  - **The quit, checked (W03.T6's record: the freeze is never lifted).** In the source, nothing in HYPERION
    cancels a close or a quit. No `close`, `before-quit` or `will-quit` listener calls
    `preventDefault`, and no page sets a `beforeunload` return value: Dockview's popout listener
    only closes the popout.
    - Every quit is an `app.quit()`: Quit, ⌘Q, and the main window's `closed`, which quits on every
      platform. Each emits `before-quit` before Electron closes a window, so `unlockForQuit` has made
      every popout closable before the close Electron would otherwise cancel. Popouts are no child
      windows (no `parent`), so the main window's close takes none with it.
    - So with the lock, no quit HYPERION starts can be cancelled. W03's freeze at `before-quit`,
      never lifted, has no cancelled quit to outlast.
    - One path stays out of reach, open for the Windows check: Electron emits no `before-quit` on a
      Windows shutdown or logoff. There neither the freeze nor the unlock runs, and the layout last
      saved, on the 250 ms debounce, stands. Whether a non-closable popout then delays the session's
      end is to see on Windows.
  - **Tests,** under the plan's titles, on fake windows in `main/popouts.test.ts`. `FakePopout`
    records the three calls and each minimum in `done`, and `tracker(opened, platform)` defaults to
    Linux, where the earlier tests' expectations stand. `mainWindow.test.ts`'s child fake gains the
    three calls.
  - **The pod's run.** Headless, on the built run: with a popout open, `app.quit()` emitted
    `before-quit` with both windows standing. Each window closed, then `will-quit` and `quit 0`, and
    the process exited 0, about 15 ms after the call.
    - On W04.T1, the lock set over the dock's menu-command channel (`set-lock`, as T3's menu will
      send it), then `TEST PATTERN` popped out by its header: the popout's tab read
      `draggable="false"`, as the main window's did, so Dockview's lock reaches popout groups (this
      plan's "read in the source, not run"). The probe wrapped `setMovable`, `setResizable` and
      `setClosable`: main called none on Linux, and both windows stayed movable, resizable and
      closable. Quit with the locked popout open quit, exit 0.
    - The macOS, Windows and X11 checks are the owner's (W04.T4's Accept). The Accept's relaunch
      row, the popouts reopened locked, needs both W04.T1 and W04.T3's seed.
    - Open for the Windows check: `setResizable(false)` pins a Windows window's limits to its
      size, so a popout locked while maximized or in full screen may not come back to its old
      size as it is restored or leaves full screen.
  - **Tests beyond the plan's:** "forgets a closed popout's minimum". "locks a popout tracked while
    the lock is set" pins the lock after W03's clamp. "makes every popout closable at the quit"
    checks that the quit makes the windows closable alone, on two open popouts and one gone.
- **W04.T4, the validation's fixes (2026-12-11).** "ignores a lock that hasn't changed"
  (`main/popouts.test.ts`): each report sets the lock again, and with `setLocked`'s guard gone the
  other tests all passed.
- **Deviations in W04.T5, as built (2026-12-11).**
  - **`LockMark`** (`components/LockMark.tsx`) is an `output` named "View lock" reading
    `VIEW_LOCKED` (`VIEW LOCKED`) while locked and empty while unlocked. It renders nothing where
    no lock is given (the development console). `HeaderStrip` puts it after the title in
    `.console__identity`.
  - **Mounting.** It mounts as the layout answers, `MainWindow` giving `ViewLockContext` then, not
    with the strip, so a lock restored at launch stands unannounced. That matches nothing being
    announced as a layout loads (the ruling below).
  - **In a popout.** `PopoutStatusLine` puts it at the line's start. `statusLineFit.ts`'s
    `StatusLinePart` adds `"lock"`, a part of `StatusLineRoom.partPx` that never gives way,
    measured from the line's hidden sizer as W03.T10's record asks, so the fit counts it.
    - A line holding the mark names its region even with every other part gone.
    - `.lock-mark:empty` stands out of the flow (`position: absolute`), so an empty mark takes no
      flex gap and stays a live region.
  - **Tests:** the plan's, and also:
    - "counts VIEW LOCKED, giving the link way sooner so that DOCK BACK stands"
      (`PopoutStatusLine.test.tsx`);
    - "counts the lock's mark, which never gives way" (`statusLineFit.test.ts`);
    - "puts VIEW LOCKED after the station title" (`HeaderStrip.test.tsx`).
  - **For W04.T2.** Under the lock `DockHeaderActions` renders neither `POP OUT` nor `DOCK BACK`
    (Design note 4). T2 takes `DOCK BACK` out of the locked fit test's header and renames that test.
    - Until T2, a locked popout's corner group narrower than 288 px cut `DOCK BACK`, by up to
      32 px at `LIST TEST`'s 256 px floor (val-w04-t5b, measured headless; ruled to stand, as
      transitional). The floor then falls to the mark and the dropdown, about 185 px.
    - T2 drops `DOCK BACK` from `renderInHeader`'s locked header, which covers both locked fit
      tests ("counts VIEW LOCKED, giving the link way sooner so that DOCK BACK stands" and "gives
      the link way as the view locks in a narrow header"), and renames the first.
    - Done in W04.T2 (2026-12-11), which ends the clip: no `DOCK BACK` stands under the lock to be
      cut. The test harness's `HeaderActions` gives `DOCK BACK` only while unlocked, the actions
      measuring 110 px with it and none without. The first test reads "counts VIEW LOCKED in DOCK
      BACK's stead, giving the link way sooner": the link stands down to 375 px, the ruling's
      figure, not 485 px. The second locks a 374 px header, between the unlocked line's 349 px and
      the locked one's 375 px.
  - **The pod's run.** Headless, on the built run, the lock set and cleared over the dock's
    menu-command channel (`set-lock`):
    - The strip's mark was empty while unlocked: out of the flow, 0 px wide.
    - Locked, it read `VIEW LOCKED` (113 px, `--text-muted`) after the title, and at the start of a
      popout's line.
    - In a split popout's 400 px and 330 px corner group the link gave way and the mark stood, with
      `DOCK BACK` whole at the edge.
    - Unlocked again, both marks emptied. Quit exited 0.
- **Ruled 2026-12-11 (val-w04-t5, as the UX decision agent): accepted with two amendments.**
  - (1) `VIEW LOCKED` never gives way in a popout's narrow header, as the mode banner does not.
    Under the lock it is the popout's only statement of why its chrome holds ("Elements with states
    or modes always show the current one"), while the link's loss still shows on every server
    value. Once W04.T2 takes `DOCK BACK` away under the lock, it costs about 375 px of header in the
    fit test's terms, not the 485 px measured with `DOCK BACK` standing.
  - (2) The accessible name "View lock" stands: the subject is named and its state is the content,
    as "Mode", "Graphics mode" and "Server link" are.
  - (3) The empty mark taken out of the flex flow by `position: absolute` stands: `display: none`
    or unmounting would take the live region out of the accessibility tree. It mounts as the
    layout answers, so a lock restored at launch stands unannounced, as nothing is announced as a
    layout loads (the UX ruling of 2026-12-10).
  - (4) The row stands as amended.
  - Amendment (a): in the give-way sub-bullet of "A popout's status line", "so that neither pushes
    `DOCK BACK` out" reads "so that neither pushes a control in the header out", since under the
    lock (Design note 4) `VIEW LOCKED` never stands beside `DOCK BACK`. `PopoutStatusLine`'s TSDoc
    follows, and W04.T2 takes `DOCK BACK` out of the locked fit test's header and renames that
    test.
  - Amendment (b): `VIEW LOCKED`'s row reads "Lock View's mark, a draft: after the header strip's
    station title, and at the start of a popout's status line, while the view is locked; the
    dock's arrangement then holds as it stands, and choosing View > Lock View, checked while the
    lock holds, clears it. Here "view" is the arrangement of the console's instrument panels and
    their windows, the View menu's word, which the mark's place in the console's own chrome tells
    apart from the `VIEW` display and its pictures, which no lock holds (the UX ruling of
    2026-12-11)".
  - **Ruled 2026-12-11 (val-w04-t5b, as the UX decision agent): keep `VIEW LOCKED`.** It repeats
    the menu item's own words, so a glance leads to View > Lock View, the one control that clears
    it. `LAYOUT LOCKED` would give one lock two names ("One name per thing") and point at View >
    Station Layouts, which the lock disables. The overlap with the `VIEW` display is the kind the
    `DEFAULT` and `DOCK BACK` rulings allow, told apart by the mark's place in the console's own
    chrome (amendment (b)). If a panel titled `VIEW` ever shares a group header with the mark, that
    panel's title takes the qualifier. Nothing waits on the owner.
- **Deviations in W04.T2, as built (2026-12-11).**
  - `tabMenuItems(params, locked)` takes the lock; `Dock` gives it `lock.get()` through a function
    made once, so that Dockview takes no new options at each render. Its tests stand in W02's
    `dock/tabMenu.test.tsx`, where W07.T4's `dock/tabMenuItems.test.ts` titles go too.
  - `watchTearOut(api, dock, lock)` takes the lock, always given (a test's unlocked watch gives
    `fixedValue(false)`), and reads it before it asks main and again at the answer. Test beyond the
    plan's: "pops nothing out where the lock came while main answered".
  - `guardLockedTabKeys` stops the two keys with `preventDefault` and `stopPropagation` in the
    capture phase, on a target whose own `matches(".dv-tab")` holds, a popout's element being of
    its window's realm. `Dock` installs it through `addDockDocumentSetup`. Two of its plan titles
    run as `it.each`, the plan's title leading each case. `dock/Dock.test.tsx` tests the wiring:
    "hides nothing on Delete on a focused tab while locked", "offers no HIDE on a tab's right click
    while locked".
  - For W07.T3: under the lock, `DockHeaderActions` returns `null` on every group but a popout's
    corner group, which keeps its status line. `<n> TABS` must stand ahead of that return. A
    pending action stays, as `PENDING` held back, until its window opens, and a focused action the
    lock takes away, as it comes or as a pending popout ends under it, first gives the focus to its
    group's shown tab (the UX review). Tests beyond the plan's: "moves the focus to the shown tab
    when the lock removes a focused POP OUT", "keeps PENDING, held back, as the lock comes while
    its window opens", "keeps the focus on PENDING as the lock comes while its window opens",
    "moves the focus to the shown tab when a popout fails to open under the lock".
  - In a pod, a headless built run on W04.T5's tip, the layout written to the profile and Lock
    View clicked in the menu, in the main window and a split popout: no `HIDE`, no header action,
    no draggable tab, every split view disabled, an empty tab menu, the popout's status line kept,
    `VIEW LOCKED` in the strip and the line; a focused `POP OUT` gave the focus to its group's
    shown tab; Delete and Backspace on a focused tab hid nothing; Enter, Ctrl+] and a click
    switched the main window's tab, Enter the popout's; a real drag of a sash (`sendInputEvent`)
    moved nothing in either window, where unlocked it moved; resized, the main window kept its
    proportions and `DEFAULT`. Started from a `"locked": true` layout, the same, Lock View checked.
    Not run: real drags of a tab or a header, a drag out of every window, a click and Ctrl+] in
    the popout.
- **W04.T2, the validation's fixes (2026-12-11, val-w01-t2).**
  - A tab's menu opened before the lock still hid, popped out and docked back under it, in the
    built client: Dockview dismisses its menu only on a key, a pointer down outside it or a resize.
    `tabMenuItems(params, lock)` now takes the lock (`Pick<HostValue<boolean>, "get">`, as
    `watchTearOut` does), offers nothing while it holds as the menu opens, and each item reads it
    again as it is chosen, doing nothing under it. Tests: "does nothing from a menu opened before
    the lock came" (`dock/tabMenu.test.tsx`, for `HIDE`, `POP OUT` and `DOCK BACK`), and "hides
    nothing from a tab's menu opened before the lock came" (`dock/Dock.test.tsx`, a real menu).
  - **For W07.T4:** its own menu must close, or do nothing, as the lock comes.
  - **Ruled (val-w01-t2, as the decision agent): the lock doesn't stop a popout already opening.**
    The lock refuses what begins after it; what has already asked for its window completes and
    comes up locked, since aborting it would itself change the layout and Dockview's
    `addPopoutGroup` has no cancel. What still waits on main, with no window asked for, is dropped
    at main's answer: the tear-out, as built, and `DockController.#showInPopout`, which now reads
    the lock beside a load since the ask. Test: "shows nothing at main's answer where the lock came
    while main answered" (`dock/dockController.test.tsx`).
  - **Ruled (val-w01-t2): the guide's lock bullet goes in now,** a draft under "The dock's look"
    after the splitter's bullet, with "A popout's status line"'s two amendments. The second keeps
    the clause on `DOCK BACK` beside it: "carry only their `DOCK BACK`, which keeps its place at
    the right of every group, and nothing while Lock View holds".
