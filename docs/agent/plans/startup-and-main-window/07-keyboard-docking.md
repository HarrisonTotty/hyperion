# Plan W07: Keyboard Docking of HYPERION's Own

- **Milestone:** none. The owner ruled on 2026-12-10 that HYPERION takes no `dockview-enterprise`
  licence, so the keyboard move the [roadmap](README.md#awaiting-the-owner) left "for later" is
  this plan. It has no step of its own in the brainstorm's
  [Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack):
  it comes after step 4, Lock View.
- **Depends on:** [W02](02-the-dock.md) and [W03](03-popouts-and-the-panel-contract.md) as built;
  [W04](04-lock-view.md).T1 and T2 as built, from W07.T4 on; and
  [W06](06-layouts-presets-and-the-guide.md).T7's key draft and `PAGE_CHORDS`, for W07.T7 alone.
- **Brainstorm sections covered** (in [the brainstorm](../../brainstorming/startup-and-main-window.md)):
  "The dock"'s `keyboardNavigation` and `getTabContextMenuItems` bullets; step 4 of "Dragging
  out" (Ctrl+M's docking); the full group in "Showing and hiding panels"; the "Resizing groups"
  and "Popping out, docking back, maximizing" rows of "Lock View"; the key conflicts of "The
  guide's revisions"; Decisions 2, 4 and 10.

Paths are under `apps/hyperion/src/` unless they start with `docs/`. Dockview's facts are from
8.11.1's MIT core as installed (`dockview-core/dist/package/main.esm.mjs` and its typings under
`dist/cjs/`), each cited by its source file and member, read on 2026-12-10, none run.

## Goal

When this plan is done, every change to the dock's arrangement has a keyboard path. Ctrl+M picks
up the focused panel. The arrows step through every group of every HYPERION window, with Pop Out
last, and Enter chooses one. The arrows then choose its centre or a side, and Enter puts the panel
there. A preview outline in the target's window shows each step. Ctrl+Shift with an arrow moves
the focused group's edge by a step. No tab strip overflows: a group is never narrower than its
tabs, a panel shown into a full group opens below or beside it, and a drop into a full group is
refused. Where a strip still can't hold its tabs, a labelled `<n> TABS` control in the group's
header lists them. The tab has a menu of HYPERION's own on a right click, Shift+F10 or the menu
key, with `HIDE`, `MOVE`, `POP OUT` and `DOCK BACK`, each showing its key. The lock refuses every
new command and says so. The dock speaks in the ship's words.

## Scope and non-goals

- In scope: the five items of the brief: the keyboard move, the keyboard resize, the strip that
  never overflows, the tab's menu and the lock over them; and Dockview's own announcements, which
  the free core already makes in English (Design note 13).
- Not here: popping out into a new window and docking a whole popout back, which are W03's
  `POP OUT` and `DOCK BACK`. The move's last target calls W03's `POP OUT`, and its moves into the
  main window's groups dock a tab back. Also not here: the focus command's binding (W02's Risks)
  and a Window menu.
- Not built: anything of `dockview-enterprise` (owner, 2026-12-10). That covers its keyboard
  navigation and docking, `MultiRowTabsModule`, `AdvancedOverflowModule` and layout history
  (Decision 10). Not built either: floating groups (Decision 2), a maximize, and keyboard focus
  on Dockview's splitters (Design note 7).
- **Order:** W07.T2 and W07.T3 land before any plan offers a real panel in a built run (the UX
  ruling of 2026-12-09 on the overflowing strip).

## Provides

```ts
// renderer/src/dock/announcer.ts (W07.T1)
export interface DockAnnouncer {
  announce(text: string): void; // in the dock document whose window has the focus, else the main
  readonly announcer: (event: AnnouncementEvent) => void; // Dockview's `announcer` option
  readonly getAnnouncement: (event: LiveRegionEvent) => string | null; // null while held
  hold(): () => void; // Dockview's events say nothing until every hold is released
  readonly setup: (document: Document) => () => void; // for W03's `addDockDocumentSetup`
}
export function createDockAnnouncer(): DockAnnouncer;
export function dockAnnouncement(event: LiveRegionEvent): string | null; // the words, pure
export const VIEW_LOCKED_REFUSAL: string; // Design note 13

// renderer/src/dock/tabStrip.ts (W07.T2)
export interface StripMeasure {
  tabsPx(group: DockviewGroupPanel): ReadonlyArray<number>; // each tab's width
  actionsPx(group: DockviewGroupPanel): number; // the header actions' width
  roomPx(group: DockviewGroupPanel): number; // the header's width
  titlePx(group: DockviewGroupPanel, title: string): number; // a tab of that title
  overflowing(group: DockviewGroupPanel): boolean; // its strip wider than its room
  watch(group: DockviewGroupPanel, onChange: () => void): () => void; // its window's observers
}
export function stripNeedPx(tabsPx: ReadonlyArray<number>, actionsPx: number): number;
export interface TabStrips {
  full(group: DockviewGroupPanel, adding: ReadonlyArray<string>): boolean; // titles to add
  overflowing(group: string): HostValue<boolean>;
  dispose(): void;
}
export function watchTabStrips(api: DockviewApi, measure: StripMeasure): TabStrips;
export function domStripMeasure(): StripMeasure;
// renderer/src/dock/fullDrops.ts (W07.T2.b)
export function refuseFullDrops(api: DockviewApi, strips: TabStrips): HostDisposable;
// renderer/src/dock/placement.ts (W02's): its `DockShape` gains, for `showPosition` (W07.T2.b),
//   full(group: string, title: string): boolean, and heightPx(group: string): number

// renderer/src/dock/DockMenu.tsx (W07.T3): a menu portalled into its anchor's own document
export interface DockMenuItem {
  readonly label: string; // upper case
  readonly keys: string | null; // shown on the item: `DELETE`, `CTRL+M`
  readonly checked?: boolean; // a radio item (the TABS list)
  readonly run: () => void;
}
export interface DockMenuProps {
  readonly anchor: Element; // the tab or the control; the menu opens in its document
  readonly label: string; // the menu's accessible name
  readonly items: ReadonlyArray<DockMenuItem>;
  readonly onClose: () => void;
}
export function DockMenu(props: DockMenuProps): JSX.Element;
// renderer/src/dock/DockTabsControl.tsx (W07.T3): `<n> TABS`, in W03's DockHeaderActions
// W02's tabMenuItems (W07.T4) returns ReadonlyArray<DockMenuItem>, not Dockview's ContextMenuItem

// renderer/src/dock/dockCommands.ts (W07.T5.a, W07.T6): the dock's own commands, never bridged
export type MoveSide = "center" | "left" | "right" | "top" | "bottom"; // Dockview's `Position`
export type MoveTarget =
  | { readonly kind: "group"; readonly group: string; readonly side: MoveSide }
  | { readonly kind: "pop-out" };
export type ResizeDirection = "left" | "right" | "up" | "down";
export type LayoutCommand =
  | { readonly kind: "move-panel"; readonly panel: PanelInstanceId; readonly target: MoveTarget }
  | { readonly kind: "resize-group"; readonly group: string; readonly direction: ResizeDirection };
export type DockCommand = MenuCommand | LayoutCommand;
// W04's lockRefuses(command: DockCommand); W02's DockController.run(command: DockCommand)

// renderer/src/dock/keyboardMove.ts (W07.T5.a): pure
export interface MoveOffer {
  readonly groups: ReadonlyArray<{ id: string; title: string; own: boolean; full: boolean }>;
  readonly popOut: boolean; // where W03 offers POP OUT for the tab
}
export type MoveKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Enter" | "Escape";
export type MoveState =
  | {
      readonly phase: "targets";
      readonly panel: PanelInstanceId;
      readonly offer: MoveOffer;
      readonly index: number;
    } // `offer.groups`, then POP OUT where offered
  | {
      readonly phase: "sides";
      readonly panel: PanelInstanceId;
      readonly offer: MoveOffer;
      readonly index: number;
      readonly side: MoveSide;
    };
export type MoveStep =
  | { readonly kind: "moving"; readonly state: MoveState }
  | { readonly kind: "commit"; readonly command: LayoutCommand }
  | { readonly kind: "cancel" };
/** Every window's groups: the main grid's, then each popout's in `getPopouts()`'s order, each
 * grid walked depth first in W02's kept form, as F6 steps within one document. */
export function groupOrder(api: DockviewApi): ReadonlyArray<string>;
export function moveOffer(api: DockviewApi, panel: PanelInstanceId, strips: TabStrips): MoveOffer;
export function startMove(panel: PanelInstanceId, offer: MoveOffer): MoveState | null;
export function stepMove(state: MoveState, key: MoveKey): MoveStep; // arrows, Enter, Escape
export function moveWords(state: MoveState): string; // the preview's and the announcement's

// renderer/src/dock/layoutKeys.ts (W07.T5.b, W07.T6)
export type LayoutKeyPress = Pick<
  KeyboardEvent,
  | "key"
  | "code"
  | "ctrlKey"
  | "altKey"
  | "metaKey"
  | "shiftKey"
  | "repeat"
  | "isComposing"
  | "target"
>; // `code` and `isComposing` for Ctrl+M
export function isMoveChord(press: LayoutKeyPress): boolean; // Design note 2
export function resizeChord(press: LayoutKeyPress): ResizeDirection | null;
export interface LayoutKeysDeps {
  readonly api: DockviewApi;
  readonly controller: DockController; // `run`, through which every command goes
  readonly strips: TabStrips;
  readonly lock: ViewLock;
  readonly announcer: DockAnnouncer;
}
export function watchLayoutKeys(deps: LayoutKeysDeps): (document: Document) => () => void;
// renderer/src/dock/MovePreview.tsx (W07.T5.b): the outline in the target's own document

// renderer/src/dock/resize.ts (W07.T6): pure, over W02's kept form of the grid
export const RESIZE_STEP_REM = 2;
export type ResizeEdge =
  | {
      readonly kind: "edge";
      readonly axis: "width" | "height";
      readonly give: string;
      readonly take: string;
      readonly stepPx: number;
    } // group IDs; stepPx cut to the giver's room
  | { readonly kind: "limit" }
  | { readonly kind: "none" };
export function resizeEdge(
  grid: DockviewGridJson,
  group: string,
  direction: ResizeDirection,
  stepPx: number,
  minimumPx: (group: string, axis: "width" | "height") => number,
): ResizeEdge;
```

- **Preload and main** (W07.T5.c): `DockApi.raiseMainWindow(): Promise<void>` in `dockMember`,
  on `DOCK_CHANNELS.raiseMain` (`hyperion:dock:raise-main`), repeated in `DOCK_CHANNEL_NAMES`.
  Its handler in `dockIpc.ts` takes only the main window's top frame (`isOwnPage`), then restores
  the window if it is minimized and focuses it, as W03's `raisePopout` does a popout.
- **Options:** W02's `DOCK_OPTIONS` gains `disableTabsOverflowList: true` (W07.T2.a), its type's
  `Pick` widened by `"disableTabsOverflowList"`. `Dock` passes the announcer's `announcer` and
  `getAnnouncement` (W07.T1).
- **Main's menu data** (W07.T7): W06's `PAGE_CHORDS` gains `Ctrl+M`, `Ctrl+Shift+Left`,
  `Ctrl+Shift+Right`, `Ctrl+Shift+Up` and `Ctrl+Shift+Down`.
- **Test helper:** `test/fakeStripMeasure.ts` (`fakeStripMeasure(widths)`), since jsdom lays
  nothing out.

## Consumes

- **W02:** `Dock`, `DOCK_OPTIONS` (`dockOptions.ts`), `DockController` (`run`, `focus`, `flush`,
  `saved` and its 250 ms save, the station title's comparison on `structure` and `geometry`),
  `DockTab` and its `HIDE`, `tabMenuItems`, `watchDockKeys`, `isTextEntry` made realm-safe
  (W02.T5), `showPosition`, `DockShape` and `PanelPlace` (`placement.ts`), `parseInstanceId`,
  `instanceTitle`, `catalogueEntry`, `HostValue`, `useHostValue`, `DockviewGridJson` and its nodes
  (`api.ts`), `MenuCommand`, the theme (`.dock-theme`), `dockFixture` with `FIXTURE_SIZE_PX`,
  `secondWindow`, `fakeDock`.
- **W03:** `addDockDocumentSetup` and `openDockDocument` (`dockDocuments.ts`), `DockHeaderActions`
  and its status line's slot, `popOut(api, item)`, `dockBack(api, item)`, `watchPopouts`, `focus`
  raising a popout through `raisePopout`, `dockMember`, `registerDockHandlers`'s sender check,
  the interface scale's root font size, and `POP OUT` and `DOCK BACK` in `tabMenuItems`.
- **W04:** `ViewLock`, `useViewLocked`, `lockRefuses` and `run`'s drop of a refused command,
  `tabMenuItems` empty under the lock, and `guardLockedTabKeys`'s capture-phase pattern.
- **W06:** `PAGE_CHORDS` (`main/menu/accelerators.ts`) and `accelerators.test.ts`; the guide's
  key-conflict table (W06.T7's draft).
- **Dockview 8.11.1:**
  - `dockviewPanelApi.ts`: `DockviewPanelApiImpl.moveTo({ group, position, index })`.
  - `dockviewComponent.ts`: `_doMoveGroupOrPanel`, `createGroup`, `getNextGroupId`
    (`groupIdGenerator`), `sizingForDrop`, `getGridviewForGroup`, `deferLocationChange`.
  - `component.api.ts`: `DockviewApi`'s `groups`, `getGroup`, `getPanel`, `getPopouts()`,
    `toJSON()`, `onWillShowOverlay`, `onWillDrop`, `onDidAddPanel`, `onDidRemovePanel`,
    `onDidActivePanelChange`, `onDidLayoutChange`, `onDidAddGroup`, `onDidRemoveGroup`.
  - `dockviewGroupPanelApi.ts`, `gridviewPanelApi.ts`: `setSize`, `setConstraints`, `getWindow`,
    `location`.
  - `dockviewGroupPanel.ts`: the `minimumWidth` and `minimumHeight` getters, `applyConstraints`,
    `width`, `height`, `element`, `panels`, `activePanel`, `model.tabsListElement`.
  - `splitview.ts`: `Splitview.onDidChange`, `relayout`, `addView`'s sash. `gridview.ts`:
    `Gridview.locked`.
  - `tabs.ts`: `Tabs._onKeyDown`. `tabsContainer.ts`: `showTabsOverflowControl`,
    `toggleDropdown`. `tabOverflowControl.ts`: `createDropdownElementHandle`.
  - `contextMenuService.ts`: `ContextMenuController.show`. `liveRegionService.ts` and
    `options.ts`: `announcements`, `announcer`, `getAnnouncement`, `LiveRegionEvent`.
  - `events.ts`: `DockviewWillShowOverlayLocationEvent`. `dockviewGroupPanelModel.ts`:
    `DockviewWillDropEvent`, `handleDropEvent`. `droptarget.ts`: `Droptarget`'s overlay state.
  - `modules.ts`: `ENTERPRISE_MODULE_NAMES`. `allModules.ts`: `AllModules`.
    `accessibilityMessages.ts`: `DEFAULT_MESSAGES`.
  - `dockview-react`: `IDockviewHeaderActionsProps`.

## Design notes

1. **What the free core gives.** 8.11.1's `ENTERPRISE_MODULE_NAMES` (`modules.ts`) hold
   `KeyboardDocking`, `KeyboardNavigation`, `MultiRowTabs`, `AdvancedOverflow`, `LayoutHistory`
   and six more. The core's `AllModules` (`allModules.ts`) hold `LiveRegion`, `ContextMenu` and
   `HeaderActions` among their ten. So the move, the overflow and the menu are HYPERION's own, on
   public API alone. The commercial keyboard docking is the model: "`Ctrl`+`M` arms a two-phase
   move (arrows cycle the target group with a live drop preview + screen-reader narration, `Enter`
   docks, `Escape` cancels)" (`options.ts`, `keyboardNavigation`), and its narration has a target
   phase and an edge phase (`accessibilityMessages.ts`, `movePickTarget` and `movePickEdge`).
   HYPERION keeps the brainstorm's key and that shape.
2. **The keys,** chosen as W02.T5 chose Ctrl+] (its Design note 2):
   - **Ctrl+M** starts a move. It is Ctrl on every platform, so macOS's ⌘M stays Minimize. The
     press needs Ctrl with no Alt, Meta or Shift, so AltGr, which is Ctrl+Alt on Windows, never
     makes it.
     - It matches `key` `m` or `M`. It also matches `code` `KeyM` where the layout types a letter
       of another script there: a `key` in `\p{L}` outside `a`–`z`, such as Russian's `ь` or
       Greek's `μ`.
     - It never matches `code` alone. French AZERTY types `,` at `KeyM`, and Ctrl with it is
       Settings… (`CmdOrCtrl+,`).
     - It leaves a key repeat, a composition (`isComposing`) and a press in a text field
       (`isTextEntry`) alone.
     - No menu item takes Ctrl+M on any platform, and W07.T7 adds it to `PAGE_CHORDS`. Electron's
       `minimize` role would take `CommandOrControl+M`, but W06's fallback for ⌘M (its Risks)
       puts that role in the macOS HYPERION menu alone, where the key is ⌘M.
   - **Ctrl+Shift with an arrow** resizes. It matches `key` `ArrowLeft`, `ArrowRight`, `ArrowUp` or
     `ArrowDown` with Ctrl and Shift and no Alt or Meta, so it works on every layout.
     - It meets a text field's word selection, so it leaves text entry alone.
     - It meets `VIEW`'s rate chord nowhere. That chord is the primary modifier alone
       (`flightKeyAction`'s `primaryModifierAlone`), with no Shift.
     - Dockview's commercial spatial focus would have taken it (W06's table, "not bound").
     - macOS's Mission Control takes ⌃ with an arrow and no Shift. The owner's Mac checks that ⌃⇧
       with an arrow reaches the page.
   - **Shift+F10 and the menu key** open the tab's menu. Chromium sends them to the focused tab as
     a `contextmenu` event, which opened Dockview's own menu there (the ruling of 2026-12-09). On
     macOS, VoiceOver's VO+Shift+M sends the same event.
   - **While moving,** the arrows, Enter and Escape act on the move. They are caught in the
     capture phase on the dock document, as W04's `guardLockedTabKeys` is, since Dockview's
     `Tabs._onKeyDown` takes an arrow with any modifier as a plain one (`tabs.ts`). The same
     catch keeps Ctrl+Shift with an arrow from moving the focus along a tab strip.
3. **The move.** Ctrl+M acts on the panel whose tab has the focus, or, with the focus in a panel's
   content, on its group's shown panel. It does nothing with the focus outside every group. It has
   two phases, as Dockview's has:
   - **Targets.** The targets come in `groupOrder`'s order, W07's own across the windows: the
     main grid's groups, then each popout's in `getPopouts()`'s order, each grid walked depth first
     in W02's kept form, as F6 steps within one document (W02.T5). Then comes `POP OUT`, where W03
     offers it for this tab (a tab in the main grid, or one of several in a popout).
     - The panel's own group is a target only while it holds another tab. The move starts there,
       else at the next target.
     - An empty group a popout keeps hidden as its reference (W03's Design note 11) is no target.
     - → and ↓ step to the next target and ← and ↑ to the one before, wrapping.
     - Enter on a group opens its sides. Enter on `POP OUT` pops the panel out by W03's `popOut`.
   - **Sides.** `INTO` (Dockview's `center`) is offered on a group other than the panel's own
     that isn't full (Design note 9). The phase starts there, else at `BELOW`, the side that keeps
     the group's width.
     - ←, →, ↑ and ↓ choose `LEFT OF`, `RIGHT OF`, `ABOVE` and `BELOW`. The arrow opposite the
       side chosen goes back to `INTO` where it is offered.
     - Enter moves the panel there. Escape goes back to the targets.
   - **Ending.** Escape among the targets, or Ctrl+M again, cancels the move. A pointer down, the
     window's blur, the lock being set, or a structural layout change the move didn't make also
     cancel it. So does any other key, which then goes on to its own handler.
   - **Nothing to move to.** With no target at all, Ctrl+M only announces (Design note 13).
4. **Doing the move.** A move is the `LayoutCommand` `move-panel`, through W02's `run`, so the lock
   is checked in one place (Design note 12). `run` calls `panel.api.moveTo({ group, position })`,
   `position` being the side, and for `INTO` an `index` of the target's tab count, which puts it
   last (`DockviewPanelApiImpl.moveTo`, `dockviewPanelApi.ts`).
   - In `_doMoveGroupOrPanel` (`dockviewComponent.ts`), `INTO` is `movePanelIntoGroup`.
   - A side, from a group of several tabs, makes a group by `createGroup`. Its ID comes from
     `getNextGroupId`, so it is W02's UUID. Its size is `sizingForDrop`'s `Sizing.Split`, half
     the target, as a drop's is.
   - A side, from a group of one, moves that group whole and keeps its ID.
   - `getGridviewForGroup` finds a popout's grid, so a move between windows takes the same call.
   - The panel's `onDidLocationChange` fires once, at the end (`deferLocationChange`), so W02's
     host and W05's view rebind as after a drag.
   - Dockview moves no DOM focus. So `run` then calls W02's `focus` of the panel, which W03's
     path raises in a popout. Where the panel went from a popout into the main window, `run` calls
     `raiseMainWindow()` (W07.T5.c), since a page can't raise its own window (W03's Design note 7).
   - `run` holds the announcer over the move (`hold()`), since a lone tab's group moved whole
     between windows changes its group's location, which Dockview's live region would announce as
     a dock back or a popout (`LiveRegionService`). The move's own outcome is spoken instead.
   - The move is a structural layout change. W02's places, its report, its save and the station
     title's comparison all read it as they read a drag.
5. **The preview** (`MovePreview`) is the drop overlay's look from W02's Design note 14: a 2px
   `--accent` outline and no fill. It is portalled into the target group's own document and placed
   at the group's `getBoundingClientRect()` in that window. It outlines the whole group among the
   targets, and the half on the chosen side, or the whole group for `INTO`, among the sides. Its
   label is `moveWords`'s state (Design note 13). The source tab reads `MOVING` beside its title,
   text and not colour alone. Both go when the move ends.
6. **The resize.** Ctrl+Shift with an arrow moves an edge of the focused group by
   `RESIZE_STEP_REM` (2 rem, at its document's rem). It acts on the group holding the focus, as
   Ctrl+M does. A held chord steps on at its repeats.
   - **Which edge.** The edge is in the group's nearest split across that axis, the nearest branch
     of W02's kept grid (`toJSON().grid`, or a popout's nested grid) laid out along it. It is the
     edge toward the arrow where a neighbour stands that way, else the one behind it. So the edge
     follows the arrow: → on the left of two groups widens it, and on the right one narrows it.
   - **The two calls.** `Splitview.onDidChange` clamps a view's new size and gives the difference
     to the split's views from the last one backwards (`splitview.ts`, `relayout`), not to its
     neighbour. So `run` makes two `group.api.setSize` calls (`dockviewGroupPanelApi.ts`).
     - Both new sizes are read before either call: the giving side's less the step, the taking
       side's plus it. Then it sets the giving side, then the taking side. Any third view takes
       the step and then gives it back. Where the giver is the split's last view, the first call
       already grows the taker, and the second, setting the size it holds, moves nothing. A size
       read between the calls would take the step twice.
     - The step is cut to what the giving side holds above its minimum (`DockviewGroupPanel`'s
       `minimumWidth` or `minimumHeight`). So no other view moves, and at a minimum nothing does.
     - A side that is a branch is sized through a group standing directly in it, whose size
       across the branch is the branch's. Where none stands there, the step is the focused group's
       own `setSize`, and Dockview shares it out.
   - **The lock.** `Gridview.locked` only sets the sashes' `pointer-events: none` class
     (`gridview.ts`, `BranchNode.disabled`), and `setSize` checks nothing. So the lock's refusal
     is HYPERION's own (Design note 12).
   - **Saving.** A popout's nested grid fires no `onDidLayoutChange` for a resize, since nothing
     listens to its gridview's `onDidChange`, while the main grid's fires `geometry`. So `run`
     treats each resize as a `geometry` change: the title's comparison, then W02's 250 ms save.
7. **Why not the splitters** (lean, 2026-12-10). The guide's keyboard rule could be met by making
   Dockview's splitters focusable separators (WAI-ARIA's window splitter). But a sash is a 4px
   `div.dv-sash` with a `pointerdown` listener and no `tabindex`, role or key handling
   (`Splitview.addView`, `splitview.ts`). It is rebuilt as views come and go, and it parts two
   views that may be branches, which no public API names. Decorating it would rest on Dockview's
   private structure. The group's `setSize` and the kept grid are public.
8. **No strip overflows: each group is as wide as its tabs.** `DockviewGroupPanel.minimumWidth`
   reads the group's explicit constraints first, then its active panel's minimum, then 100 px
   (`dockviewGroupPanel.ts`). So `watchTabStrips` sets each group's minimum width by
   `setConstraints({ minimumWidth })` (`gridviewPanelApi.ts`), to the larger of `stripNeedPx` and
   the active panel's own minimum.
   - **The need** is its tabs' widths and its header actions' width, which share the header's one
     row (`tabsContainer.ts`). The actions include W03's `POP OUT` and the popout's status line.
   - **When it is set.** The constraint is a number taken at the call (`applyConstraints`). So it
     is set again whenever a tab is added, removed or shown, the active panel changes, or a tab or
     the actions change width. The width can change with a font's load, a copy's title or the
     interface scale. The group's own window's `ResizeObserver` watches for it, by the panel
     contract's rule.
   - **At once.** The grid honours a new minimum at once: a leaf's `onDidChange` reaches
     `Splitview.onDidChange`, which clamps and lays out.
   - **The dropdown goes.** Dockview's overflow dropdown is a `div` with no role, `tabindex` or
     label, opened by `click` alone (`createDropdownElementHandle`, `tabOverflowControl.ts`;
     `toggleDropdown`). It is a button without a label, and the keyboard can't reach it, so
     `disableTabsOverflowList: true` removes it and its observer (`showTabsOverflowControl`).
9. **The full group.** A group is full when a tab of the title being added would not fit: its need
   plus that tab's width exceeds its header's width.
   - **A new tab's width** is its title measured at the tab's computed font and letter spacing,
     with a 2D canvas's `measureText` in the group's document. To that is added the tab's fixed
     part (padding and `HIDE`), read from a shown tab as its width less its title's.
   - **Showing into a full group.** W02's `showPosition` gives a split below the full group where
     its height holds both panels' minimums, else one to its right. Below keeps the group's width.
     This holds for a place's group and for a neighbour's tab. Its `DockShape` gains `full` and
     `heightPx` for it.
   - **Full at its width** (lean, 2026-12-10). A group is measured at its width as it stands, not
     at the room its neighbours could give above their minimums. So a drop never resizes the
     groups beside it, and one that would fit only that way is refused, its edges still taking
     it. The UX review rules on it.
   - **Dropping into a full group** is refused, but a drop on its edge, which splits it, is taken.
     `refuseFullDrops` (`fullDrops.ts`) calls `preventDefault()` on `onWillShowOverlay` for a
     full group's `tab`, `header_space` and `center` `content` overlays, so none shows. It calls
     it again on `onWillDrop`, which also fires where a smooth tab animation skips the overlay.
     - `preventDefault` on the overlay clears the drop target's state, so no drop fires
       (`Droptarget`, `droptarget.ts`).
     - A reorder within the group is no addition, so it passes. A dragged group adds all its
       tabs' titles.
     - Dockview's group-level `locked` is not used: it also refuses a reorder by a drop on a tab
       (`tab.ts`).
   - **Where it can't hold.** Four cases are left: a window narrower than its groups' minimums, a
     group whose tabs alone exceed its window, a layout restored or applied from a wider window or
     a smaller scale, and a popout docking its panels back into a full group. There the strip
     clips and scrolls, as Dockview scrolls it, and Design note 10's control lists the tabs.
10. **The `TABS` control.** `DockTabsControl` stands in W03's `DockHeaderActions` while its
    group's `overflowing` reads true. That is the strip's `tabsListElement.scrollWidth` over its
    `clientWidth`, read at the strip's changes.
    - It is a `button.control` reading `<n> TABS`, the group's tab count, with
      `aria-haspopup="menu"` and `aria-expanded`.
    - It opens `DockMenu` with a radio item for each tab, in strip order, the shown tab checked.
      Choosing one shows that tab and focuses it.
    - It switches tabs alone, so it stays offered under the lock (Decision 4). The Lock View
      table's "no header actions" reads "no Pop Out or Dock Back" (W04's correction), as the
      popout's status line stays there.
    - The ruling's temporary exception ends here: the strip never overflows where it can hold,
      and where it can't, a labelled control reaches every tab.
11. **The tab's menu: HYPERION's own** (lean, 2026-12-10). Dockview's menu is `div[role=menu]` with
    click-only items. It moves no focus and takes no arrow, and the Enter that closes it also
    activates the tab (`ContextMenuController.show`, `contextMenuService.ts`). So the README's
    Shift+F10 path doesn't work today, and W03's "chosen by the arrows and Enter" can't hold on
    it.
    - **Why build one.** Every command has another keyboard path: Delete, Ctrl+M with `POP OUT`
      last, and the header's buttons. The menu is still worth its S. It is where a pointer user
      finds `MOVE` and its key, which the guide puts on the control. It also pops out or docks
      back one tab of several in one step.
    - **`DockMenu`** is WAI-ARIA's menu: `role="menu"` of `menuitem` buttons, at least 2rem high.
      - It is portalled into its anchor's own document, under the anchor, and clamped into its
        window.
      - The focus goes to its first item. ↑ and ↓ wrap, Home and End go to the ends, and Enter or
        Space chooses.
      - Escape, Tab, a pointer down outside it, or the window's blur closes it, giving the focus
        back to the anchor.
    - **The tab opens it.** `DockTab` opens it at a `contextmenu` event on the tab: a right click,
      a long press, Shift+F10 or the menu key. W02's `tabMenuItems` give its items:
      - `HIDE` (`DELETE`);
      - `MOVE` (`CTRL+M`), from W07.T5.b;
      - W03's `POP OUT` and `DOCK BACK`, offered as W03 offers them.
    - The dock no longer passes `getTabContextMenuItems`, so Dockview shows no menu of its own.
12. **Lock View.** W04's `lockRefuses` takes `DockCommand` and classes `move-panel` and
    `resize-group` as refused. Its exhaustive switch makes each kind classed as it is added. `run`
    drops a refused one.
    - Under the lock, Ctrl+M starts no move and Ctrl+Shift with an arrow resizes nothing. Each
      announces `VIEW_LOCKED_REFUSAL` (Design note 13).
    - Setting the lock cancels a move in progress.
    - A tab's `contextmenu` opens nothing, since W04 empties `tabMenuItems`, and Shift+F10 and the
      menu key announce the refusal. A right click does too.
    - `<n> TABS` works, as tab switching does, by W04's correction to "no header actions" (Design
      note 10).
    - This answers the brainstorm's rows as written: keyboard docking (Ctrl+M) is turned off, and
      no group resizes, by pointer or key.
13. **The words**, a draft for the UX ruling, by Typography's rule for a status and its sentence:
    - Starting a move:
      - `MOVING TEST PATTERN: arrows choose the target, Enter its side, Escape cancels`.
    - Each target: `TARGET LIST TEST: 2 of 4`, or `TARGET POP OUT: 4 of 4`. A group is named by
      its shown tab's title. Where the moving panel is that tab, it is named by its group's next
      tab.
    - Each side: `INTO LIST TEST`, `LEFT OF`, `RIGHT OF`, `ABOVE` or `BELOW LIST TEST`. On a full
      group the phase opens `BELOW LIST TEST: its tab strip is full`.
    - Its outcome, one of:
      - `TEST PATTERN MOVED: right of LIST TEST`, or `TEST PATTERN POPPED OUT`;
      - `MOVE CANCELLED`, `MOVE CANCELLED: the layout changed`, or
        `MOVE CANCELLED: the view is locked`;
      - `MOVE NOT AVAILABLE: no target for TEST PATTERN`.
    - A resize: `TEST PATTERN WIDTH 52 %` (or `HEIGHT`). The figure is the group's share of its
      window's dock, in whole percent. A step that moved nothing adds `: at its limit`, and a group
      with no split across the axis reads `: no split across it`.
    - The refusal: `VIEW LOCKED: clear View > Lock View to change the layout`.
    - Dockview's own events, through `getAnnouncement`: `TEST PATTERN SHOWN`,
      `TEST PATTERN HIDDEN`, `TEST PATTERN POPPED OUT` and `TEST PATTERN DOCKED BACK`. A maximize,
      a restore and a float are never offered and say nothing.
    - **Where they are spoken.** The free core's `LiveRegionService` puts two hidden regions in
      every window and today announces "TEST PATTERN closed" in English (`liveRegionService.ts`).
      A move's adds and removes run inside `movingLock` and say nothing there, but a group's
      change of location does (`_trackLocation`), hence the move's hold (Design note 4).
      `announcer` routes every event to HYPERION's one polite `output` per dock document. Dockview
      then writes nothing to its own regions.
    - **Which document.** The `output` is in the document whose window has the focus, where the
      screen reader is.
    - **During a load.** Dockview runs `fromJSON` as a `load` mutation, which its live region
      already keeps quiet. But restored popouts reopen on timers after it. So W02's `restore`
      holds the announcer until `popoutRestorationPromise` settles, and a wholesale change doesn't
      speak panel by panel. W06's layout bar states its outcome.
    - **A repeat.** A repeated message is cleared and set again in the next frame, so it is spoken
      again.
14. **The guide's drafts** (W07.T7) go to the UX review agent.
    - **The key-conflict table.** W06.T7's table gains rows for Ctrl+M, Ctrl+Shift with the
      arrows (replacing "not bound"), Shift+F10 and the menu key, and the move's arrows, Enter
      and Escape.
    - **The nomenclature list** gains `MOVE`, `MOVING`, `TARGET`, `INTO`, `LEFT OF`, `RIGHT OF`,
      `ABOVE`, `BELOW`, `MOVED`, `MOVE CANCELLED`, `MOVE NOT AVAILABLE`, `SHOWN`, `HIDDEN`,
      `POPPED OUT`, `DOCKED BACK`, `TABS`, `WIDTH` and `HEIGHT`.
    - **The dock's look** (W02.T9's entry) gains the tab's menu, the `TABS` control, the move's
      preview and `MOVING`.
    - **The temporary exception.** The overflowing strip's exception in the 2026-12-09 ruling is
      recorded as ended.

## Tasks

DOM tests are `.test.tsx` or listed in `vitest.config.mts`'s `DOM_TESTS`. `dock/tabStrip.test.ts`,
`dock/fullDrops.test.ts` and `dock/keyboardMove.test.ts` run on W02's fixture or second window, so
they join the list; `dock/resize.test.ts` is pure. Every task ends with `just ci` passing. W07.T1
to T3 need W03 as built. W07.T4 to T6 also need W04.T1 and T2: the lock, `lockRefuses`, and
`tabMenuItems` under the lock. W07.T7 needs W06.T7.

### W07.T1 The dock's announcer, in the ship's words

Size S. `dock/announcer.ts`, its `output` set up in every dock document through W03's
`addDockDocumentSetup`; `Dock` passes `announcer` and `getAnnouncement`; W02's `restore` holds it
until `popoutRestorationPromise` settles (Design note 13).

- Tests: `dock/announcer.test.tsx`: "puts one polite output in each dock document as it opens",
  "speaks in the document whose window has the focus", "speaks a repeated message again", "gives a
  panel's open and close, a popout and a dock back in the ship's words", "says nothing for a
  maximize, a restore or a float", "says nothing of Dockview's while held, and speaks again once
  every hold is released". `dock/Dock.test.tsx`: "routes Dockview's announcements to the dock's own
  output". `dock/dockController.test.tsx`: "keeps quiet over a restore until its popouts have
  opened" (a fake `popoutRestorationPromise`).
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`;
  `python3 .claude/skills/console-ux/scripts/ux_lint.py apps/hyperion/src/renderer/src/dock` finds
  no error. By hand on the development machine (X11), with Orca: hiding `TEST PATTERN` is spoken
  `TEST PATTERN HIDDEN`, once.

### W07.T2 The tab strip that never overflows

#### W07.T2.a Each group as wide as its tabs

Size M. `dock/tabStrip.ts` (`watchTabStrips`, `stripNeedPx`, `domStripMeasure`),
`test/fakeStripMeasure.ts`, and `DOCK_OPTIONS`' `disableTabsOverflowList: true` (Design note 8).
It passes `overflowing` to the dock's context for W07.T3.

- Tests: `dock/tabStrip.test.ts`: "needs its tabs' widths and its header actions'", "sets a group's
  minimum to the larger of its strip's need and its shown panel's minimum", "sets it again when a
  tab is added, removed or shown", "sets it again when a tab's width or its header actions' width
  changes", "reads a group overflowing only while its strip is wider than its room", "watches a
  popout's group in its own window". `dock/Dock.test.tsx`: "builds the dock with no overflow list".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the
  development machine at 1920×1080: with six tabs in one of two groups, the splitter stops where
  that group's tabs would be cut; at 125% the minimum grows with the tabs.

#### W07.T2.b The full group

Size M. `TabStrips.full` with `domStripMeasure`'s `titlePx`; W02's `showPosition` taking the full
group through `DockShape`'s `full` and `heightPx`; `dock/fullDrops.ts`'s `refuseFullDrops`,
installed by `Dock` (Design note 9).

- Tests: `dock/tabStrip.test.ts`: "reads a group full when a tab of the title would not fit",
  "counts every tab of a dragged group". `dock/placement.test.ts`: "shows a panel into its full
  group below it where the height holds both", "to its right where it does not".
  `dock/dockController.test.tsx`: "shows a hidden panel below its full group".
  `dock/fullDrops.test.ts`, on fake overlay and drop events: "refuses a full group's strip and
  centre", "takes a drop on a full group's edge", "takes a reorder within a full group", "refuses
  the drop as well as the overlay", "reads a drag in a second window's group".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the
  development machine: a tab dragged onto a full group's strip shows no overlay and stays, while
  its edge splits. With `TEST PATTERN 3` hidden from a group, the window narrowed until that
  group stands at its minimum, and so is full, showing `TEST PATTERN 3` again opens it below the
  group.

### W07.T3 The dock's menu and the TABS control

Size M. `dock/DockMenu.tsx`, and `dock/DockTabsControl.tsx` in W03's `DockHeaderActions`, with the
menu's and the control's look in `.dock-theme` (Design notes 10 and 11).

- Tests: `dock/DockMenu.test.tsx`: "opens in its anchor's document with the focus on its first
  item", "moves by the arrows, Home and End, wrapping", "runs an item on Enter, Space or a click,
  then closes", "closes on Escape and on Tab, giving the focus back to its anchor", "closes at a
  pointer down outside it", "opens in a second window's document", "shows each item's keys".
  `dock/DockTabsControl.test.tsx`: "stands in the header only while its group's strip overflows",
  "reads the group's tab count", "lists the tabs in strip order with the shown one checked", "shows
  the chosen tab and focuses it".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T1;
  `python3 .claude/skills/console-ux/scripts/contrast.py` passes. By hand on the development
  machine at 1280×720 CSS px: with the nine copies of `TEST PATTERN` and `LIST TEST` in one
  group, about 2,000 px of tabs, the strip can't hold and `10 TABS` appears. Tab reaches it, and
  Enter, the arrows and Enter show a clipped tab. With four tabs left the strip holds and the
  control goes.

### W07.T4 The tab's own menu

Size S. `DockTab` opens `DockMenu` at its `contextmenu`; `tabMenuItems` gives `DockMenuItem`s
with their keys; `Dock` stops passing `getTabContextMenuItems`; the refusal under the lock (Design
notes 11 and 12).

- Tests: `dock/DockTab.test.tsx`: "opens the tab's menu at a contextmenu with the focus in it",
  "opens it from a focused tab's Shift+F10" (a `contextmenu` dispatched on the focused tab, as
  Chromium sends it);, "hides its panel by the menu's HIDE", "opens no menu while locked and
  announces the refusal". `dock/DockTabsControl.test.tsx`: "stays offered while locked".
  `dock/tabMenuItems.test.ts`: "gives HIDE its key", "offers POP OUT on a main-grid tab and DOCK
  BACK in a popout". `dock/Dock.test.tsx`: "gives Dockview no tab menu".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T1.
  By hand:
  - On the development machine: Shift+F10, the menu key and a right click each open the menu on a
    tab. ↓ and Enter pop the tab out alone, and Escape gives the focus back to the tab.
  - On the owner's Mac: VoiceOver's VO+Shift+M opens it.

### W07.T5 The keyboard move

#### W07.T5.a The move's model and the controller's move

Size M. `dock/dockCommands.ts`; W04's `lockRefuses` over `DockCommand`; `dock/keyboardMove.ts`
(`groupOrder`, `moveOffer`, `startMove`, `stepMove`, `moveWords`); `DockController.run` takes
`move-panel`, holding the announcer over it (Design notes 3, 4, 12 and 13).

- Tests: `dock/keyboardMove.test.ts`: "orders the main grid's groups, then each popout's" (on the
  fixture and a second window), "starts on its own group while it holds another tab, else at the
  next target", "steps through every window's groups by the arrows, wrapping, POP OUT last", "offers
  POP OUT only where W03 offers it for the tab", "offers no INTO on its own group or a full one,
  opening at BELOW", "chooses a side by its arrow and goes back to INTO by the opposite one", "goes
  back to the targets on Escape, and ends on a second Escape", "commits a move-panel on Enter among
  the sides", "names each step as the words say". `dock/viewLock.test.ts`: "classes move-panel as
  refused". `dock/dockController.test.tsx`: "moves a panel into another group, last", "splits a
  panel to a side of a group", "moves a panel into a popout's group", "focuses the moved panel's
  tab", "pops a panel out by its POP OUT target", "says no dock back for a lone tab's group moved
  out of a popout", "drops a move-panel while locked".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`.

#### W07.T5.b Ctrl+M and the preview

Size M. `dock/layoutKeys.ts` (`LayoutKeyPress`, `isMoveChord`, `watchLayoutKeys`) as a dock
document setup; `dock/MovePreview.tsx`; `MOVING` on `DockTab`; `MOVE` in `tabMenuItems` (Design
notes 2, 3, 5, 12 and 13).

- Tests: `dock/layoutKeys.test.tsx`: "starts a move on Ctrl+M from a focused tab", "starts it from a
  panel's content for its group's shown panel", "takes Ctrl+M where the layout types another script
  at KeyM", "leaves Ctrl+M with Alt, Meta or Shift alone", "leaves Ctrl+M in a text field, a
  composition or a repeat alone", "leaves Ctrl with the comma at KeyM to Settings", "keeps the
  move's arrows from the tab strip", "cancels the move at a pointer down, a blur, a layout change or
  the lock", "announces each step and the outcome", "refuses Ctrl+M while locked and announces the
  refusal", "runs in a second window's document". `dock/MovePreview.test.tsx`: "outlines the target
  group in its own document", "outlines the half on the side chosen, and the whole for INTO",
  "labels the target as the words say", "goes when the move ends". `dock/tabMenuItems.test.ts`:
  "offers MOVE with its key".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T1.
  By hand on the development machine (X11), with a popout open:
  - From the keyboard alone, `TEST PATTERN` moves into `LIST TEST`'s group, then beside it on each
    side. It moves into the popout's group, the focus following it. Its last target pops it out.
  - The preview follows each step, and Orca speaks each.
  - Under `setxkbmap de`, `fr` and `ru`, Ctrl+M starts the move, and on `fr` Ctrl with the comma
    still opens Settings….

#### W07.T5.c Raising the main window after a move

Size S. `raiseMainWindow` in `api.ts`, `dockMember`, `DOCK_CHANNELS` and `DOCK_CHANNEL_NAMES`, and
its handler in `dockIpc.ts`; `run`'s call after a move from a popout into the main window (Design
note 4).

- Tests: `main/dock/dockIpc.test.ts`: "refuses a raise of the main window from any frame but its
  own", "restores and focuses a minimized main window it raises". `preload/dockApi.test.ts`: its
  "uses the main process's channels" meets `raiseMain`. `dock/dockController.test.tsx`: "raises the
  main window after a move out of a popout", "raises nothing after a move within one window".
- Accept: `pnpm --filter hyperion exec vitest run src/main/dock src/preload/dockApi.test.ts`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the development
  machine (X11): a panel moved from a popout into the main window takes the focus there, the main
  window raised.

### W07.T6 The keyboard's resize

Size M. `dock/resize.ts` (`resizeEdge`); `resizeChord` in `layoutKeys.ts`; `resize-group` in
`LayoutCommand`, classed as refused; `run`'s two `setSize` calls, the title's comparison and the
save (Design notes 6, 12 and 13).

- Tests: `dock/resize.test.ts`: "moves the edge toward the arrow where a neighbour stands that way",
  "moves the edge behind it where none does", "finds the edge in the group's nearest split across
  the axis", "sizes a branch through a group standing directly in it", "cuts the step to what the
  giving side holds above its minimum", "gives both new sizes as read before the step", "answers
  none for a group with no split across the axis". `dock/dockController.test.tsx`: "moves the edge
  between two groups by a step", "leaves a third group as it was", "moves the edge by one step where
  the giving group is the split's last", "resizes a popout's group", "saves after a resize in a
  popout", "drops a resize-group while locked". `dock/layoutKeys.test.tsx`: "resizes on Ctrl+Shift
  with an arrow", "leaves it in a text field alone", "keeps it from the tab strip's arrows",
  "announces the share of the dock, and the limit". `dock/viewLock.test.ts`: "classes resize-group
  as refused".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand:
  - On the development machine: in a row of three groups, Ctrl+Shift+→ on the first widens it
    into the second alone. On the last it narrows it, and a held chord stops at the minimum. A
    relaunch keeps the sizes, in the main window and in a popout.
  - On the owner's Mac: ⌃⇧ with each arrow reaches the page, and Mission Control takes none of
    them.

### W07.T7 The guide's drafts and the page's chords

Size S. `PAGE_CHORDS`' new chords; the guide's drafts under "Controls and commanding", the
nomenclature list and the dock's look (Design note 14).

- Tests: `main/menu/accelerators.test.ts` (W06's): "binds none of the page's chords" now meets
  Ctrl+M and Ctrl+Shift with each arrow, on each platform's template.
- Accept: `pnpm --filter hyperion exec vitest run src/main/menu`;
  `pnpm exec prettier --check docs/frontend/ux-guidelines.md` from the repository root; the UX
  review agent's ruling is recorded in Risks.

## Verification

Every task's acceptance passes, then `just ci`. Then one run by hand on the development machine
(Arch Linux, i3, X11) with a popout, using the keyboard alone:

- every move kind (into a group, to each side, between windows, and the pop out);
- the resize, in the main window and in the popout;
- the tab's menu;
- `<n> TABS` at 1280×720;
- the full group refusing a drop and a show;
- each refused under the lock, and announced;
- a relaunch keeping what was done.

On the owner's Mac, by the owner: Ctrl+M and ⌃⇧ with the arrows reach the page, ⌘M still
minimizes, and VoiceOver speaks the announcements.

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction, withdrawn in part.** W02, W03 and W04 recorded that Ctrl+M's keyboard
  docking is not in the free Dockview, that it is not the keyboard's path to Pop Out, and that the
  lock has none to turn off. W07 builds it, so "The dock"'s Ctrl+M, step 4 of "Dragging out" and
  the Lock View row hold as written. Only `keyboardNavigation: true` stays unset: HYPERION's own
  keys stand in for it.
- **Brainstorm correction** ("The dock"): `getTabContextMenuItems` is not used. The tab's menu is
  HYPERION's own, since Dockview's takes no key (Design note 11), and it adds `MOVE`.
- **Brainstorm correction** ("Showing and hiding panels"): a panel whose old group is full opens
  below it, or to its right, not as a tab in it (the ruling of 2026-12-09; Design note 9).
- **Brainstorm correction** ("Lock View"): the "Resizing groups" row also needs the keyboard's
  resize refused, since `locked` stops only the pointer (Design note 6). The `<n> TABS` control
  stands under the lock by W04's correction, which reads "no header actions" as "no Pop Out or Dock
  Back" (Design note 10).
- **For W03's builder:** Design note 9 there says Shift+F10's menu items are "chosen by the arrows
  and Enter". On Dockview's menu they are not (the ruling of 2026-12-09). Build `POP OUT` and
  `DOCK BACK` in `tabMenuItems` as planned, and W07.T4 makes the path true.
- **For W03, a finding:** a pointer drag of a popout's splitter fires no `onDidLayoutChange` either
  (Design note 6). W02's save then misses it until the next change in the main grid.
- Risk: a strip minimum set after the fonts load can clamp a split. The next structural change
  then reads `CUSTOM`, as W02's own clamp at the floor does. W07.T2.a's check by hand looks at a
  restore.
- Limit: the resize acts in the group's nearest split across the axis. The edge of an enclosing
  split is reached from a group beside it.
- Limit: with the dropdown gone, a strip that can't hold still scrolls by the wheel, under
  Dockview's custom scrollbar. `<n> TABS` is the labelled path to every tab there.
- Not verified, by reading only: Chromium's `contextmenu` from the menu key and VoiceOver's
  VO+Shift+M; macOS leaving ⌃⇧ with an arrow to the page; `letterSpacing` on a canvas context
  in a popout's document; the popout closing when the move takes its last panel (Dockview's
  special path for a popout's only group, in `_doMoveGroupOrPanel`); and the restored popouts'
  announcements after `fromJSON`'s quiet `load` mutation. The checks by hand of W07.T1, T2.b, T4,
  T5.b and T6 cover them.
- Leans (2026-12-10), each the smallest reversible choice:
  - HYPERION's own tab menu (Design note 11);
  - the resize by a chord on the group, not focusable splitters (Design note 7);
  - the targets in the grid's order, as Dockview's own docking cycles them, not by direction,
    since `adjacentGroupInDirection` sees the main grid alone and measures by the DOM;
  - a full group's show opening below it;
  - a group full at its width as it stands, not at the room its neighbours could give (Design
    note 9), for the UX review to rule on.
