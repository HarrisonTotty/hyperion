# Startup and the Main Window: Roadmap

Action plans for building what
[the startup and main window brainstorm](../../brainstorming/startup-and-main-window.md) designs:
a launch that opens a main window with a standard application menu and a Dockview work area of
instrument panels, which can be dragged onto other monitors, shown and hidden from the menu and
locked. This file is the index: what each plan covers, the order they run in, the names they share
and where they differ from the galaxy plans' conventions. The brainstorm is the specification. A
plan says how to build a part of it, never what to build, and where a plan and the brainstorm
disagree the brainstorm wins until it is revised. Its
[Decisions](../../brainstorming/startup-and-main-window.md#decisions) (1 to 10) bind every plan.

## Outcome

- An ordinary launch opens the main window: the OS menu bar and HYPERION's application menu, the
  guide's header strip and the dock, restored as it was left, popouts included.
- Every panel is listed under View > Instrument Panels, by its panel-system category, and shown or
  hidden from there, coming back where it was.
- A tab or a group dragged out of every HYPERION window opens there in a popout, on any monitor;
  closing a popout docks its panels back.
- View > Lock View freezes the layout in every window; tabs still switch.
- Station Layouts applies, saves and deletes presets, with one layout kept to restore; layouts
  are imported and exported as files.
- The development console opens in a window of its own, and the check launches go straight to it.
- No real panel is built. Three test panels (`TEST PATTERN`, `LIST TEST`, `GPU TEST`) prove the
  system in development builds.

The app works at the end of every plan. No plan leaves `just ci` failing.

## Plans

| Plan                                        | Title                                                       | Depends on                         |
| ------------------------------------------- | ----------------------------------------------------------- | ---------------------------------- |
| [W01](01-electron-groundwork.md)            | Electron groundwork                                         | none                               |
| [W02](02-the-dock.md)                       | The dock in the main window                                 | W01                                |
| [W03](03-popouts-and-the-panel-contract.md) | Popouts, the tear-out, the interface scale and the contract | W01, W02                           |
| [W04](04-lock-view.md)                      | Lock View                                                   | W02, W03                           |
| [W05](05-gpu-panels-in-popouts.md)          | GPU panels in popouts                                       | W02, W03; rendering R07.T21 (read) |
| [W06](06-layouts-presets-and-the-guide.md)  | Station layouts, import and export, and the guide           | W02; W03 and W04 as built          |
| [W07](07-keyboard-docking.md)               | Keyboard docking of HYPERION's own                          | W02, W03 and W04 as built; W06.T7  |

The plans follow the brainstorm's
[Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack),
one plan to a step from W01 to W06. They were written in parallel on 2026-12-08 against the tree
at `0271f7e57` and each other's drafts. W04 and W05 can run side by side once W03 has landed.
W06.T1 and T2 can run beside them; W06.T3 waits for W04.T1, and W06.T4 to T6 for W04.T1 and T3,
since W06 classes its commands in W04's `lockRefuses` and reads its `MenuState.locked`.

W07, which has no step of its own and comes after step 4, was added on 2026-12-10, against the
tree at `5264d00`, after the owner ruled out the commercial `dockview-enterprise` (see
[Awaiting the owner](#awaiting-the-owner)). W07.T1 to T3 can run once W03 has landed, and W07.T4
to T6 once W04.T1 and T2 have, since W07 classes its commands in W04's `lockRefuses`. W07.T7 adds
its keys to W06.T7's draft and `PAGE_CHORDS`, so it follows W06.T7. W07.T2 and T3, the tab strip's
rules and its `<n> TABS` control, land before any plan offers a real panel in a built run (the UX
ruling of 2026-12-09).

## Scope by plan

Each item of the brainstorm is built in exactly one plan. Where two plans touch one thing, the
first builds it and the later one extends it.

- **W01** (main process and preload, and the renderer's root): plan tooling for the `W` prefix;
  the `app://hyperion/` scheme for built runs, checked with the module workers, the WebAssembly
  and WebGPU; `--profile`, `userData` and the single-instance lock; the main window's frame
  (hidden until `ready-to-show`, the console background, the menu bar shown, the 80 × 45 rem
  floor) with its bounds saved and restored onto connected displays; the application menu's
  skeleton (the macOS HYPERION menu, Edit's roles, View's fixed items, Help) as pure data; the
  `surface` switch; the development console in its own window from View > Developer and
  `--dev-console`, with the check launches pointed at it; a `MainWindow` root with the header
  strip and an empty work area; closing the main window quits on every platform.
- **W02** (the dock): `dockview-react`; the theme from the guide's tokens, in `rem`; the custom
  tab with its close button; the panel catalogue and registry with copies and instance IDs
  (Decisions 3 and 8); `PanelProps` and the `PanelHost` written against the panel's own document
  from the start, its rem watched on its own document's root; the panels' state stores;
  `TEST PATTERN` and `LIST TEST`; the dock's own keys; the header strip's station title
  (`DEFAULT`, then `CUSTOM`); showing and hiding with the remembered place; the dock's four
  preload functions; View > Instrument Panels; saving and restoring the layout through main, with
  validation and the default layout; the guide's Layout revision and the dock's look, as drafts.
- **W03** (other windows): `popout.html`; the window-open allow-list and the popout windows'
  options, tracking, `will-navigate` guard, bounds clamping and closing; the main window's
  `backgroundThrottling: false`; docking back; Pop Out and Dock Back, in the group header and the
  tab's menu, which are the keyboard's path; the cross-window drag checked; the tear-out; showing a
  panel whose popout has closed; File > Close Window with the focused window it reads, and the
  macOS File menu; the interface scale in every window, with Chromium's zoom held at 100%
  (Decision 9); the per-document setup (root font size, stroke properties, canvas warm-up); the
  contract's lint; the popout's compact status line, as a draft.
- **W04** (the lock): Lock View's checkbox and every row of the brainstorm's
  [Lock View table](../../brainstorming/startup-and-main-window.md#lock-view) but the wholesale
  one, across the dock and the popout windows; the lock saved with the layout; the header strip's
  mark, as a draft; tabs still switch (Decision 4); the Linux caveat.
- **W05** (GPU panels): `GPU TEST`; GPU panels on the opener's one `GPUDevice` in any window;
  `renderer: "always"` and not drawing while hidden; a move as a close then an open, under
  R07.T21's release rule; each window paced by its own frames; per-display ratio and refresh; the
  minimized-opener check; R07.T21's on-screen run on two displays, the owner's.
- **W06** (layouts): View > Station Layouts (presets as radio items, Save Layout As…, Delete
  Layout…, Reset to Default, Restore Previous Layout, Decision 10), with the Lock View table's
  wholesale row from W04's flag; the built-in `DEFAULT`; applying a preset with its popouts,
  clamped onto connected displays; the previous layout, one deep; File > Import Layout… and Export
  Layout…; the station title from the active preset; the guide's menu labels and accelerators, and
  the key conflicts, as drafts.
- **W07** (the keyboard's docking): the dock's announcements in the ship's words, Dockview's own
  routed through them; Dockview's overflow list removed; a panel shown into a full group split
  beside it and a drop into it refused with its reason, and a `<n> TABS` control where a strip
  clips; HYPERION's own menu, and the tab's menu on Shift+F10; the keyboard move on Ctrl+M,
  between groups, to their sides, between windows and out to a popout; the keyboard's resize on
  Ctrl+Shift with the arrows; each refused under the lock; its keys and words, as drafts.

## Shared names

The names the plans share. The owning plan settles each signature in its Provides, and every
other plan's Consumes uses that plan's name. A plan that adds a shared name adds it here too.
Paths are under `apps/hyperion/src/`.

### Main process

| Name                                                                                                            | Home                            | Owner, then extended by                                      |
| --------------------------------------------------------------------------------------------------------------- | ------------------------------- | ------------------------------------------------------------ |
| `registerAppScheme()`, `serveAppScheme(rendererDir)`, `pageUrl(entry)`, `PageEntry`                             | `main/appScheme.ts`             | W01; W03 (`"popout"`)                                        |
| `resolveProfile(args)`, `profileTitle`                                                                          | `main/profile.ts`               | W01                                                          |
| `guardWindow(contents, openExternal)`                                                                           | `main/navigation.ts`            | W01; W03                                                     |
| `openMainWindow`, `mainWindowOptions`                                                                           | `main/mainWindow.ts`            | W01; W02, W03                                                |
| `DevConsole`, `devConsoleOffer`                                                                                 | `main/devConsole.ts`            | W01; W03 (`close`)                                           |
| `clampOntoDisplays`, `DisplayArea`, `SavedWindowBounds`, `CONSOLE_FLOOR_REM`, `minimumWindowDip`                | `main/windowBounds.ts`          | W01                                                          |
| `ProfileStore` (`read`, `write`, `layout`, `updateLayout(patch)`, `flushSync`), `LayoutFile`, `parseLayoutFile` | `main/profileStore.ts`          | W01; W02, W04, W06 (`presets.json`, `writeNow`, `keepAside`) |
| `SettingsFile`, `parseSettingsFile`, `DEFAULT_SETTINGS`                                                         | `main/settings.ts`              | W03                                                          |
| `INTERFACE_SCALES`, `isInterfaceScale`, `steppedScale`, `capToWorkArea`                                         | `main/interfaceScale.ts`        | W03                                                          |
| `menuTemplate(state, platform)` (pure), `MenuState`, `MenuEntry`, `MenuAction`                                  | `main/menu/template.ts`         | W01; W02, W03, W04, W06                                      |
| `electronTemplate(entries, dispatch)`                                                                           | `main/menu/electronMenu.ts`     | W01; W02                                                     |
| `instrumentPanelsMenu`                                                                                          | `main/menu/instrumentPanels.ts` | W02; W04                                                     |
| `FocusedWindow`, `focusedWindowOf`                                                                              | `main/menu/focusedWindow.ts`    | W03                                                          |
| `stationLayoutsMenu`, `layoutFileItems`                                                                         | `main/menu/stationLayouts.ts`   | W06                                                          |
| `PAGE_CHORDS`                                                                                                   | `main/menu/accelerators.ts`     | W06; W07                                                     |
| `parseDockReport`, `parseSavedLayout`, `LayoutContext`, `dropped`                                               | `main/dock/`                    | W02; W03, W04, W06                                           |
| The layout store                                                                                                | `main/dock/layoutStore.ts`      | W02; W03                                                     |
| `displayAt` (a window's display)                                                                                | `main/dock/displayAt.ts`        | W05                                                          |
| `registerDockHandlers`, `sendMenuCommand`, `DOCK_CHANNELS`                                                      | `main/dock/dockIpc.ts`          | W02; W03, W04, W05, W06, W07                                 |
| `parsePresets`, `presetsFileText`, `ParsedPresets`                                                              | `main/dock/presets.ts`          | W06                                                          |
| Import and export                                                                                               | `main/dock/layoutFiles.ts`      | W06                                                          |
| `isPopoutName`, `popoutOpenDecision`, `PopoutWindows`, `TrackedWindow`, `parseScreenBox`                        | `main/popouts.ts`               | W03; W04 (`applyPopoutLock`, `setLocked`, `unlockForQuit`)   |
| `tearOutAnswer`, `restoredBoxAnswer`                                                                            | `main/tearOut.ts`               | W03                                                          |

### Preload

| Name                                                                                                                    | Home                                                                       | Owner, then extended by                                        |
| ----------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `Surface`, `HyperionApi.surface`                                                                                        | typed in `preload/api.ts`, switched in `preload/surfaceLaunch.ts`          | W01                                                            |
| `HyperionApi.developmentBuild`                                                                                          | typed in `preload/api.ts`, switched in `preload/developmentBuildLaunch.ts` | W02                                                            |
| `HyperionApi.dock` (`reportDock`, `onMenuCommand`, `loadLayout`, `saveLayout`), `readMenuCommand`, `DOCK_CHANNEL_NAMES` | `preload/dockApi.ts`, typed in `api.ts`                                    | W02; W03, W04, W05 (`displayAt`), W06, W07 (`raiseMainWindow`) |
| `DockReport`, `MenuCommand`, `SavedLayout` and the bridge's other shapes                                                | `preload/api.ts`, types only                                               | W02; W03, W04, W05, W06                                        |

### Renderer

| Name                                                                                                         | Home                                      | Owner, then extended by                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `MainWindow`                                                                                                 | `renderer/src/mainWindow/MainWindow.tsx`  | W01; W02, W04, W06 (`LayoutBar.tsx`)                                                                                 |
| `HeaderStrip`                                                                                                | `renderer/src/components/HeaderStrip.tsx` | W01; W03, W04                                                                                                        |
| `LockMark`                                                                                                   | `renderer/src/components/LockMark.tsx`    | W04                                                                                                                  |
| `PanelId`, `PanelCategory`, `PanelCatalogueEntry`, `PANEL_CATALOGUE`, instance IDs (pure; main imports it)   | `renderer/src/dock/catalogue.ts`          | W02; W05                                                                                                             |
| `PanelDefinition`, `PANELS`                                                                                  | `renderer/src/dock/registry.ts`           | W02; W05                                                                                                             |
| `PanelProps`, `PanelHost`, `HostValue`, `HostWindow`, `HostFeeds`, `createPanelHost`                         | `renderer/src/dock/panelHost.ts`          | W02; W03, W04                                                                                                        |
| `PanelStore`, `PanelStateKey`, `PanelStates`, `usePanelState`                                                | `renderer/src/dock/panelState.ts`         | W02                                                                                                                  |
| `DockController` (`restore`, `run`, `report`, `saved`, `flush`, `focus`, `station`), `DockControllerOptions` | `renderer/src/dock/dockController.ts`     | W02; W03, W04, W05, W06, W07 (`run` takes `DockCommand`; options `strips`, `announcer`, `popOut`, `raiseMainWindow`) |
| `Dock`, `PanelFrame`, `DockTab`, `DockWatermark`, `tabMenuItems`, `HYPERION_DOCK_THEME`                      | `renderer/src/dock/`                      | W02; W03, W04, W05, W07                                                                                              |
| `DOCK_OPTIONS`                                                                                               | `renderer/src/dock/dockOptions.ts`        | W02; W07                                                                                                             |
| The kept form of Dockview's layout                                                                           | `renderer/src/dock/savedDockview.ts`      | W02; W03 (`popoutGroups`), W05                                                                                       |
| `watchDockKeys`                                                                                              | `renderer/src/dock/dockKeys.ts`           | W02; W03                                                                                                             |
| The hidden panels' places, `showPosition`, `DockShape`                                                       | `renderer/src/dock/placement.ts`          | W02; W03, W07 (`DockShape`'s `full`, `heightPx`)                                                                     |
| `sameArrangement`                                                                                            | `renderer/src/dock/arrangement.ts`        | W02; W06                                                                                                             |
| `DEFAULT_PRESET`                                                                                             | `renderer/src/dock/presetNames.ts`        | W02; W06                                                                                                             |
| `CUSTOM_TITLE`, `isPresetName`, the built-ins' names (a leaf module; the preload and main import it)         | `renderer/src/dock/presetNames.ts`        | W06, from W02's `presets.ts`                                                                                         |
| `defaultLayout`                                                                                              | `renderer/src/dock/defaultLayout.ts`      | W02; W06                                                                                                             |
| `addDockDocumentSetup`, `openDockDocument`                                                                   | `renderer/src/dock/dockDocuments.ts`      | W03; W04, W05, W07                                                                                                   |
| `DockHeaderActions`                                                                                          | `renderer/src/dock/DockHeaderActions.tsx` | W03; W04, W07 (`DockTabsControl`)                                                                                    |
| `PopoutStatusLine`                                                                                           | `renderer/src/dock/PopoutStatusLine.tsx`  | W03; W04                                                                                                             |
| `watchTearOut`, `PANEL_DRAG_TYPE`                                                                            | `renderer/src/dock/tearOut.ts`            | W03; W04                                                                                                             |
| `rootFontSizePx`, `setInterfaceScale`                                                                        | `renderer/src/dock/interfaceScale.ts`     | W03                                                                                                                  |
| `ViewLock`, `ViewLockContext`, `useViewLocked`, `lockOptions`, `lockRefuses`                                 | `renderer/src/dock/viewLock.ts`           | W04; W06, W07 (`DockCommand`)                                                                                        |
| `guardLockedTabKeys`                                                                                         | `renderer/src/dock/lockedTabKeys.ts`      | W04                                                                                                                  |
| `createWholesale`                                                                                            | `renderer/src/dock/wholesale.ts`          | W06                                                                                                                  |
| `freshGroupIds`                                                                                              | `renderer/src/dock/groupIds.ts`           | W06                                                                                                                  |
| `DockGpuProvider`, `useDockEngine`, `panelRenderer`, `withRegistryRenderers`                                 | `renderer/src/dock/gpu/`                  | W05                                                                                                                  |
| `DockGpuContext`, `useDockGpu`, `DockViews`                                                                  | `renderer/src/dock/gpu/`                  | W05                                                                                                                  |
| `DockAnnouncer`, `createDockAnnouncer`, `VIEW_LOCKED_REFUSAL`                                                | `renderer/src/dock/announcer.ts`          | W07                                                                                                                  |
| `StripMeasure`, `TabStrips`, `watchTabStrips`, `domStripMeasure`                                             | `renderer/src/dock/tabStrip.ts`           | W07                                                                                                                  |
| `refuseFullDrops`                                                                                            | `renderer/src/dock/fullDrops.ts`          | W07                                                                                                                  |
| `DockMenu`, `DockMenuItem`, `DockMenuProps`                                                                  | `renderer/src/dock/DockMenu.tsx`          | W07                                                                                                                  |
| `DockTabsControl`                                                                                            | `renderer/src/dock/DockTabsControl.tsx`   | W07                                                                                                                  |
| `MoveSide`, `MoveTarget`, `ResizeDirection`, `LayoutCommand`, `DockCommand`                                  | `renderer/src/dock/dockCommands.ts`       | W07                                                                                                                  |
| `MoveOffer`, `groupOrder`, `moveOffer`, `startMove`, `stepMove`, `moveWords`                                 | `renderer/src/dock/keyboardMove.ts`       | W07                                                                                                                  |
| `LayoutKeysDeps`, `isMoveChord`, `resizeChord`, `watchLayoutKeys`                                            | `renderer/src/dock/layoutKeys.ts`         | W07                                                                                                                  |
| `MovePreview`                                                                                                | `renderer/src/dock/MovePreview.tsx`       | W07                                                                                                                  |
| `RESIZE_STEP_REM`, `resizeEdge`                                                                              | `renderer/src/dock/resize.ts`             | W07                                                                                                                  |
| `GpuSurface`, `maySubmit`                                                                                    | `renderer/src/dock/panels/gpu/`           | W05                                                                                                                  |
| `windowViewsOf`, `holdChildView` (moved from the smoke scene)                                                | `renderer/src/view/windowViews.ts`        | W05                                                                                                                  |
| `TEST PATTERN`, `LIST TEST`, `GPU TEST`                                                                      | `renderer/src/dock/panels/test/`          | W02; W05 (`GPU TEST`)                                                                                                |
| `dockFixture`, `fakePanelHost`, `secondWindow`, `openerWindow`, `fakeDock`                                   | `renderer/src/test/`                      | W02                                                                                                                  |
| `fakeStripMeasure`                                                                                           | `renderer/src/test/`                      | W07                                                                                                                  |
| Name                                                                                                         | Home                                           | Owner, then extended by                                                                                              |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `MainWindow`                                                                                                 | `renderer/src/mainWindow/MainWindow.tsx`       | W01; W02, W04, W06 (`LayoutBar.tsx`)                                                                                 |
| `HeaderStrip`                                                                                                | `renderer/src/components/HeaderStrip.tsx`      | W01; W03, W04                                                                                                        |
| `LockMark`, `VIEW_LOCKED`                                                                                    | `renderer/src/components/LockMark.tsx`         | W04                                                                                                                  |
| `PanelId`, `PanelCategory`, `PanelCatalogueEntry`, `PANEL_CATALOGUE`, instance IDs (pure; main imports it)   | `renderer/src/dock/catalogue.ts`               | W02; W05                                                                                                             |
| `PanelDefinition`, `PANELS`                                                                                  | `renderer/src/dock/registry.ts`                | W02; W05                                                                                                             |
| `PanelProps`, `PanelHost`, `HostValue`, `HostWindow`, `HostFeeds`, `createPanelHost`                         | `renderer/src/dock/panelHost.ts`               | W02; W03, W04                                                                                                        |
| `PanelStore`, `PanelStateKey`, `PanelStates`, `usePanelState`                                                | `renderer/src/dock/panelState.ts`              | W02                                                                                                                  |
| `DockController` (`restore`, `run`, `report`, `saved`, `flush`, `focus`, `station`), `DockControllerOptions` | `renderer/src/dock/dockController.ts`          | W02; W03, W04, W05, W06, W07 (`run` takes `DockCommand`; options `strips`, `announcer`, `popOut`, `raiseMainWindow`) |
| `Dock`, `PanelFrame`, `DockTab`, `DockWatermark`, `tabMenuItems`, `HYPERION_DOCK_THEME`                      | `renderer/src/dock/`                           | W02; W03, W04, W05, W07                                                                                              |
| `DOCK_OPTIONS`                                                                                               | `renderer/src/dock/dockOptions.ts`             | W02; W07                                                                                                             |
| The kept form of Dockview's layout                                                                           | `renderer/src/dock/savedDockview.ts`           | W02; W03 (`popoutGroups`), W05                                                                                       |
| `watchDockKeys`                                                                                              | `renderer/src/dock/dockKeys.ts`                | W02; W03                                                                                                             |
| The hidden panels' places, `showPosition`, `DockShape`                                                       | `renderer/src/dock/placement.ts`               | W02; W03, W07 (`DockShape`'s `full`, `heightPx`)                                                                     |
| `sameArrangement`                                                                                            | `renderer/src/dock/arrangement.ts`             | W02; W06                                                                                                             |
| `DEFAULT_PRESET`                                                                                             | `renderer/src/dock/presetNames.ts`             | W02; W06                                                                                                             |
| `CUSTOM_TITLE`, `isPresetName`, the built-ins' names (a leaf module; the preload and main import it)         | `renderer/src/dock/presetNames.ts`             | W06, from W02's `presets.ts`                                                                                         |
| `defaultLayout`                                                                                              | `renderer/src/dock/defaultLayout.ts`           | W02; W06                                                                                                             |
| `addDockDocumentSetup`, `openDockDocument`                                                                   | `renderer/src/dock/dockDocuments.ts`           | W03; W04, W05, W07                                                                                                   |
| `DockHeaderActions`                                                                                          | `renderer/src/dock/DockHeaderActions.tsx`      | W03; W04, W07 (`DockTabsControl`)                                                                                    |
| `PopoutStatusLine`                                                                                           | `renderer/src/dock/PopoutStatusLine.tsx`       | W03; W04                                                                                                             |
| `StatusArea`, `StatusAreaPart`, `StatusAreaState`, `StatusAreaProps`                                         | `renderer/src/components/StatusArea.tsx`       | W03; W04                                                                                                             |
| `ModeBanner`                                                                                                 | `renderer/src/components/ModeBanner.tsx`       | W03; R07 (`mainScreen/`)                                                                                             |
| `StatusAreaContext`, `useStatusArea`                                                                         | `renderer/src/components/statusAreaContext.ts` | W03; W04                                                                                                             |
| `StatusLineRoom`, `StatusLinePart`, `partsGivingWay`, `GIVE_WAY_ORDER`                                       | `renderer/src/dock/statusLineFit.ts`           | W03; W04                                                                                                             |
| `cornerGroupOf`, `holdsPopoutCorner`                                                                         | `renderer/src/dock/popoutCorner.ts`            | W03                                                                                                                  |
| `StatusAreaHarness`                                                                                          | `renderer/src/test/StatusAreaHarness.tsx`      | W03; W04                                                                                                             |
| `watchTearOut`, `PANEL_DRAG_TYPE`                                                                            | `renderer/src/dock/tearOut.ts`                 | W03; W04                                                                                                             |
| `rootFontSizePx`, `setInterfaceScale`                                                                        | `renderer/src/dock/interfaceScale.ts`          | W03                                                                                                                  |
| `ViewLock`, `ViewLockContext`, `useViewLocked`, `lockOptions`, `lockRefuses`                                 | `renderer/src/dock/viewLock.ts`                | W04; W06, W07 (`DockCommand`)                                                                                        |
| `guardLockedTabKeys`                                                                                         | `renderer/src/dock/lockedTabKeys.ts`           | W04                                                                                                                  |
| `createWholesale`                                                                                            | `renderer/src/dock/wholesale.ts`               | W06                                                                                                                  |
| `freshGroupIds`                                                                                              | `renderer/src/dock/groupIds.ts`                | W06                                                                                                                  |
| `DockGpuProvider`, `useDockEngine`, `panelRenderer`, `withRegistryRenderers`                                 | `renderer/src/dock/gpu/`                       | W05                                                                                                                  |
| `DockAnnouncer`, `createDockAnnouncer`, `VIEW_LOCKED_REFUSAL`                                                | `renderer/src/dock/announcer.ts`               | W07                                                                                                                  |
| `StripMeasure`, `TabStrips`, `watchTabStrips`, `domStripMeasure`                                             | `renderer/src/dock/tabStrip.ts`                | W07                                                                                                                  |
| `refuseFullDrops`                                                                                            | `renderer/src/dock/fullDrops.ts`               | W07                                                                                                                  |
| `DockMenu`, `DockMenuItem`, `DockMenuProps`                                                                  | `renderer/src/dock/DockMenu.tsx`               | W07                                                                                                                  |
| `DockTabsControl`                                                                                            | `renderer/src/dock/DockTabsControl.tsx`        | W07                                                                                                                  |
| `MoveSide`, `MoveTarget`, `ResizeDirection`, `LayoutCommand`, `DockCommand`                                  | `renderer/src/dock/dockCommands.ts`            | W07                                                                                                                  |
| `MoveOffer`, `groupOrder`, `moveOffer`, `startMove`, `stepMove`, `moveWords`                                 | `renderer/src/dock/keyboardMove.ts`            | W07                                                                                                                  |
| `LayoutKeysDeps`, `isMoveChord`, `resizeChord`, `watchLayoutKeys`                                            | `renderer/src/dock/layoutKeys.ts`              | W07                                                                                                                  |
| `MovePreview`                                                                                                | `renderer/src/dock/MovePreview.tsx`            | W07                                                                                                                  |
| `RESIZE_STEP_REM`, `resizeEdge`                                                                              | `renderer/src/dock/resize.ts`                  | W07                                                                                                                  |
| `GpuSurface`, `maySubmit`                                                                                    | `renderer/src/dock/panels/gpu/`                | W05                                                                                                                  |
| `windowViewsOf`, `holdChildView` (moved from the smoke scene)                                                | `renderer/src/view/windowViews.ts`             | W05                                                                                                                  |
| `TEST PATTERN`, `LIST TEST`, `GPU TEST`                                                                      | `renderer/src/dock/panels/test/`               | W02; W05 (`GPU TEST`)                                                                                                |
| `dockFixture`, `fakePanelHost`, `secondWindow`, `openerWindow`, `fakeDock`                                   | `renderer/src/test/`                           | W02                                                                                                                  |
| `fakeStripMeasure`                                                                                           | `renderer/src/test/`                           | W07                                                                                                                  |

The renderer imports from the preload only `api.ts`, and only its types
(`.claude/rules/typescript-dev.md`), so every shape that crosses the bridge is typed there and
parsed from `unknown` in main.

## Conventions

The galaxy roadmap's
[Conventions every plan follows](../galaxy-generation/README.md#conventions-every-plan-follows) bind
these plans: the ten-section plan layout, the records as built and the tests. The rendering
roadmap's [Conventions](../rendering-and-planets/README.md#conventions) on test commands, GPU
checks by hand and no golden images bind them too. Only what differs is stated here.

- **Task IDs** are `W<nn>.T<n>`, with subtasks `W02.T3.a`. W01.T1 teaches the tooling the prefix:
  `implement-task`'s `plan_task.py` and `plan_split.py`, `validate`'s `select_checks.py`, the
  issue queue's `task_id_pattern` (`.claude/gh-collab/config.json`, and its copy in `fakes.py`),
  their tests and the `plan-conformance-reviewer` agent. Until it lands, the skills' own suites
  fail on these plans (`just ci` runs neither), so W01.T1 lands with the plans or first. Briefing a
  W task needs its milestone and its `plan:W0n` label made first.
- **Generator version:** these plans are client-only and move no generated output. Each plan's
  Generator version section says so in a line.
- **Tests.** Main-process logic is kept in pure modules (the menu's template, the parsers, the
  allow-list, the bounds clamp) and tested with Vitest, as `navigation.ts` and `permissions.ts`
  are. Renderer logic is tested under jsdom, on W02's Dockview fixture and second window;
  Dockview's own behaviour is not re-tested. A jsdom test is a `.test.tsx` or is listed in
  `vitest.config.mts`'s `DOM_TESTS`. A client test runs as
  `pnpm --filter hyperion exec vitest run <path>`. What needs real windows or real displays
  (popouts, dragging out, two monitors, the scheme in a built run) is a check by hand that names
  its machine, or a launch check where the existing harnesses reach it.
- **Guide edits are drafts.** Each plan drafts the guide entries its own features need, and a UX
  review agent rules on them as the owner delegated for UX calls (2026-11-01). The client is
  built to the draft meanwhile.
- **Owner's files.** `docs/frontend/panel-system.md` is the owner's and is edited only on
  request. A plan that finds the brainstorm wrong lists the correction under its Risks, headed
  "Brainstorm correction"; they are collected [below](#brainstorm-corrections) for one revision
  pass.

## Awaiting the owner

Nothing awaits the owner now.

- **Keyboard docking: decided by the owner on 2026-12-10.** Dockview's keyboard navigation,
  keyboard docking (the brainstorm's Ctrl+M), multi-row tabs and layout history are in the
  commercial `dockview-enterprise` package, not in the MIT core the plans use. The owner takes no
  licence for it. HYPERION builds its own keyboard path on the MIT core:
  - the tab strip's own keys, and the dock's keys (W02.T5);
  - Pop Out and Dock Back on the group's header (W03);
  - [W07](07-keyboard-docking.md)'s parts:
    - the move on Ctrl+M, between groups, to their sides, between windows and out to a popout;
    - the resize on Ctrl+Shift with the arrows;
    - the tab's own menu on Shift+F10 and the menu key, since Dockview's menu takes no key (the
      ruling of 2026-12-09);
    - in place of `MultiRowTabsModule`, the tab strip's rules: a show into a full strip opens
      beside it, a drop onto one is refused with its reason, and a strip that clips shows a
      labelled `<n> TABS` control (the "can't hold" route of the 2026-12-09 ruling, ruled
      2026-12-10 by val-w07-plan-d on conditions).

## Brainstorm corrections

The plans' research found these; each is stated in full in its plan's Risks.

- **The dock** ([W02](02-the-dock.md)): keyboard navigation and layout history are not in the
  free Dockview (above); the bridge has one function per operation, not "the preload pair", so
  loading and saving the layout are functions of their own; a focused tab is hidden by Delete or
  Backspace, which "Showing and hiding panels" should list; the no-Window-menu lean rests on
  choosing a shown panel focusing it, but that choice hides it, so finding a shown panel needs the
  focus command bound, or a Window menu, when the real panels' keys come.
- **The startup sequence** ([W01](01-electron-groundwork.md)): the check launches' page moves to
  `app://hyperion/` with every built run; Developer ▸ appears, with the console alone, in any
  build launched with `--dev-console`.
- **Popout windows** ([W03](03-popouts-and-the-panel-contract.md)): the window-open allow-list
  matches the popout name's form, not "the dock's prefix", since Dockview's dock ID is a page-wide
  counter no option sets; Ctrl+M is not the keyboard's path to Pop Out; a popout's minimum size
  can't come from its panels at open, so main sets it afterwards, from the dock's report.
- **Lock View** ([W04](04-lock-view.md)): the "Popping out, docking back, maximizing" row's
  keyboard docking (Ctrl+M) has nothing to turn off; the "Hiding panels" row also guards Delete
  and Backspace; "no header actions" reads "no Pop Out or Dock Back", since the popout's status
  line stands there; a locked popout would cancel the quit on macOS and Windows unless main makes
  it closable first; on Linux main holds no window property of a popout, since
  `setResizable(false)` costs full screen under GNOME.
- **GPU panels in a popout** ([W05](05-gpu-panels-in-popouts.md)): a minimized opener's frames do
  matter to the dock around the views, since Dockview places an `always` panel's overlay in the
  opener's animation frames; the main window's `backgroundThrottling: false` answers it.
- **Layouts** ([W06](06-layouts-presets-and-the-guide.md)): the main window's bounds stay beside
  the saved layout, not in it, so presets, the previous layout and exported files carry none, and
  the previous layout doesn't put back the lock; the lock disables the presets, Reset to Default
  and Restore Previous Layout, not Station Layouts whole, since saving, deleting and exporting
  change no arrangement.
- **Keyboard docking** ([W07](07-keyboard-docking.md)):
  - It withdraws in part the corrections above on Ctrl+M: W07 builds the keyboard docking, so
    "The dock"'s Ctrl+M, step 4 of "Dragging out" and Lock View's "keyboard docking (Ctrl+M) is
    turned off" hold as written, and only `keyboardNavigation: true` stays unset.
  - The tab's menu is HYPERION's own, not `getTabContextMenuItems`, and it adds Move.
  - A panel shown into its old group when that group is full opens below it, or to its right.
  - The "Resizing groups" row also refuses the keyboard's resize, which `locked` doesn't stop.
