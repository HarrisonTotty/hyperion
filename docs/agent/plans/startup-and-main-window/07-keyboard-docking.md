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
`dist/cjs/`), cited by source file and member, read on 2026-12-10, none run. The four rulings
cited "(ruled 2026-12-10)" are the design and UX decision agent's, in the validation of this plan.

## Goal

When this plan is done, every change to the dock's arrangement has a keyboard path. Ctrl+M picks up
the focused panel. The arrows step through every group of every HYPERION window, with Pop Out last,
and Enter chooses one. The arrows then choose its centre or a side, and Enter puts the panel there,
a preview outline in the target's window showing each step. Ctrl+Shift with an arrow moves the
focused group's edge by a step. A panel shown into a group whose tab strip is full opens below or
beside it, and a drop into a full strip is refused and says why. A strip too wide for its group
clips, and a labelled `<n> TABS` control in the group's header lists its tabs. The tab has a menu of
HYPERION's own on a right click, Shift+F10 or the menu key, with `HIDE`, `MOVE`, `POP OUT` and
`DOCK BACK`, each with its key. The lock refuses every new command and says so, and the dock speaks
in the ship's words.

## Scope and non-goals

- In scope: the keyboard move, the keyboard resize, the tab strip's rules (the full strip and
  `<n> TABS`), the tab's menu, the lock over them, and the words the dock speaks, Dockview's own
  among them.
- Not here: popping out into a new window and docking a whole popout back, which are W03's
  `POP OUT` and `DOCK BACK`. The move's last target calls W03's `popOut`, and its moves into the
  main window's groups dock a tab back. Also not here: the focus command's binding (W02's Risks)
  and a Window menu.
- Not built: anything of `dockview-enterprise` (owner, 2026-12-10), so no `MultiRowTabsModule` and
  no layout history (Decision 10); floating groups (Decision 2); a maximize; keyboard focus on
  Dockview's splitters (Design note 6); group minimums from the tabs' width (Design note 7,
  ruled 2026-12-10).
- **Order:** W07.T2 and W07.T3 land before any plan offers a real panel in a built run (the UX
  ruling of 2026-12-09 on the overflowing strip).

## Provides

```ts
// renderer/src/dock/announcer.ts (W07.T1)
export interface DockAnnouncer {
  announce(text: string): void; // in the dock document whose window has the focus, else the main
  hold(): () => void; // Dockview's events say nothing until every hold is released
  readonly announcer: (event: AnnouncementEvent) => void; // Dockview's options
  readonly getAnnouncement: (event: LiveRegionEvent) => string | null;
  readonly setup: (document: Document) => () => void; // for W03's addDockDocumentSetup
}
export function createDockAnnouncer(): DockAnnouncer;
export const VIEW_LOCKED_REFUSAL: string; // Design note 12, shown (the UX ruling val-w07-t1)
export const VIEW_LOCKED_REFUSAL_SPOKEN: string; // spoken: no ">" read aloud (val-w07-t1, W07.T4)

// renderer/src/dock/tabStrip.ts (W07.T2.a); StripMeasure's members are the builder's
export interface TabStrips {
  full(group: DockviewGroupPanel, adding: ReadonlyArray<string>): boolean; // titles to add
  overflowing(group: string): HostValue<boolean>; // its strip wider than its room
  dispose(): void; // sets nothing on Dockview; its one write is a strip's scroll (note 7)
}
export function watchTabStrips(api: DockviewApi, measure: StripMeasure): TabStrips;
export function domStripMeasure(): StripMeasure;
// renderer/src/dock/fullDrops.ts (W07.T2.b): refuseFullDrops(api, strips, announcer), for `Dock`

// renderer/src/dock/DockMenu.tsx (W07.T3): a menu portalled into its anchor's own document
export interface DockMenuItem {
  readonly label: string; // upper case
  readonly keys: ReactNode | null; // shown on the item: `DELETE`, `CTRL+M` or `⌃M` (note 2)
  readonly checked?: boolean; // a `menuitemradio` (the TABS list)
  readonly run: () => void;
}
export function DockMenu(props: DockMenuProps): JSX.Element; // anchor, label, items, onClose
// DockTabsControl.tsx (W07.T3): `<n> TABS` in W03's DockHeaderActions.
// W02's tabMenuItems (W07.T4) returns ReadonlyArray<DockMenuItem>, not Dockview's items.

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

// renderer/src/dock/keyboardMove.ts (W07.T5.a): groupOrder and moveOffer read the live API;
// startMove(panel, offer), stepMove(state, key) and moveWords(state) are pure, their types the
// builder's
export interface MoveOffer {
  readonly groups: ReadonlyArray<{ id: string; title: string; own: boolean; full: boolean }>;
  readonly popOut: boolean; // where W03 offers POP OUT for the tab
}
export function groupOrder(api: DockviewApi): ReadonlyArray<string>; // Design note 3
export function moveOffer(api: DockviewApi, panel: PanelInstanceId, strips: TabStrips): MoveOffer;

// renderer/src/dock/layoutKeys.ts (W07.T5.b, W07.T6); a press keeps `code` and `isComposing`
export function isMoveChord(press: LayoutKeyPress): boolean;
export function resizeChord(press: LayoutKeyPress): ResizeDirection | null;
export function watchLayoutKeys(deps: LayoutKeysDeps): (document: Document) => () => void;
// LayoutKeysDeps: { api, controller, strips, lock: ViewLock, announcer }

// renderer/src/dock/resize.ts (W07.T6): RESIZE_STEP_REM (2), and the pure resizeEdge over
// W02's kept grid: the giver, the taker and the step cut to the giver's room, or none
```

- **W02's controller:** `DockControllerOptions` gains `strips: TabStrips` (W07.T2.b),
  `announcer: DockAnnouncer` (W07.T1), `popOut: (panel: IDockviewPanel) => void` (W03's `popOut`
  over the dock's API, W07.T5.a) and `raiseMainWindow: () => Promise<void>` (W07.T5.c). Its
  `run` takes `DockCommand`.
- **W02's placement:** `DockShape` gains `full(group: string, title: string): boolean` and
  `heightPx(group: string): number`, for `showPosition` (W07.T2.b).
- **Preload and main** (W07.T5.c): `DockApi.raiseMainWindow(): Promise<void>` in `dockMember`, on
  `DOCK_CHANNELS.raiseMain` (`hyperion:dock:raise-main`), repeated in `DOCK_CHANNEL_NAMES`. Its
  handler takes only the main window's top frame (`isOwnPage`), then restores the window if it is
  minimized and focuses it, as W03's `raisePopout` does a popout.
- **Options:** `DOCK_OPTIONS` gains `disableTabsOverflowList: true` and `scrollbars: "native"`, its
  type's `Pick` widened with them (W07.T3). `Dock` passes the announcer's `announcer` and
  `getAnnouncement` (W07.T1).
- **Menu data** (W07.T7): `PAGE_CHORDS` gains `Ctrl+M` and `Ctrl+Shift+Left`, `Right`, `Up` and
  `Down`. **Test helper:** `test/fakeStripMeasure.ts`, since jsdom lays nothing out.

## Consumes

- **W02:** `Dock`, `DOCK_OPTIONS`, its `getAnnouncement` and its two words, `<TITLE> HIDDEN` and
  `<TITLE> SHOWN` (the UX ruling of 2026-12-10, val-w02-rest), which W07.T1 takes over unchanged;
  `DockController` (`run`, `focus`, `restore`, the 250 ms save, the title's comparison on
  `structure` and `geometry`) and `DockControllerOptions`; `DockTab` and its `HIDE`; `tabMenuItems`;
  `watchDockKeys`; `isTextEntry`, realm-safe (W02.T5); `showPosition` and `DockShape`
  (`placement.ts`); `PanelPlace` and `DockviewGridJson` (`preload/api.ts`, types only);
  `instanceTitle`; `HostValue`, `useHostValue`; `MenuCommand`; `.dock-theme`; `dockFixture`,
  `FIXTURE_SIZE_PX`, `secondWindow`, `fakeDock`.
- **W03:** `addDockDocumentSetup`, `DockHeaderActions`, `popOut`, `dockBack`, `focus` raising a
  popout through `raisePopout`, `dockMember`, the sender check, the interface scale's root font
  size, and `POP OUT` and `DOCK BACK` in `tabMenuItems`.
- **W04:** `ViewLock`, `useViewLocked`, `lockRefuses` and `run`'s drop of a refused command,
  `tabMenuItems` empty under the lock, `guardLockedTabKeys`'s capture-phase pattern, and its
  correction reading the lock's "no header actions" as "no Pop Out or Dock Back".
- **W06:** `PAGE_CHORDS` and `accelerators.test.ts`; the guide's key-conflict table (W06.T7).
- **Dockview 8.11.1**, each cited where a Design note uses it: `moveTo` (`dockviewPanelApi.ts`);
  `_doMoveGroupOrPanel`, `movePanelIntoGroup`, `createGroup`, `getNextGroupId`, `sizingForDrop`,
  `getGridviewForGroup` and `deferLocationChange` (`dockviewComponent.ts`); `DockviewApi`'s
  `groups`, `getPopouts()`, `popoutRestorationPromise`, `toJSON()`, `onWillShowOverlay`,
  `onWillDrop` and its panel and layout events (`component.api.ts`); the group's `setSize`,
  `minimumWidth` and `model.tabsListElement`; `Splitview`'s `onDidChange`, `relayout` and sash, and
  `Gridview.locked`; `Tabs._onKeyDown`, `showTabsOverflowControl` and `createDropdownElementHandle`;
  `ContextMenuController.show`; `announcer`, `getAnnouncement` and `LiveRegionEvent` (`options.ts`,
  `liveRegionService.ts`); the overlay and drop events (`events.ts`, `dockviewGroupPanelModel.ts`,
  `droptarget.ts`); `ENTERPRISE_MODULE_NAMES` and `AllModules`.

## Design notes

1. **The free core.** `ENTERPRISE_MODULE_NAMES` (`modules.ts`) hold `KeyboardDocking`,
   `KeyboardNavigation`, `MultiRowTabs`, `AdvancedOverflow` and `LayoutHistory` among their 11.
   The core's `AllModules` (`allModules.ts`) hold `LiveRegion`, `ContextMenu` and `HeaderActions`
   among their 10. The commercial docking is the model kept: "`Ctrl`+`M` arms a two-phase move
   (arrows cycle the target group with a live drop preview + screen-reader narration, `Enter`
   docks, `Escape` cancels)" (`options.ts`, `keyboardNavigation`).
2. **The keys,** chosen as W02.T5 chose Ctrl+]:
   - **Ctrl+M** starts a move: Ctrl on every platform, so ⌘M stays Minimize, with no Alt, Meta or
     Shift, so AltGr (Ctrl+Alt on Windows) never makes it. It matches `key` `m` or `M`, or `code`
     `KeyM` where the layout types a letter of another script there (a `key` in `\p{L}` outside
     `a`–`z`, such as Russian's `ь`). It never matches `code` alone: AZERTY types `,` at `KeyM`.
     A repeat, a composition (`isComposing`) and a press in a text field (`isTextEntry`) are left
     alone. No menu item takes it; W06's fallback for ⌘M puts the `minimize` role in the macOS
     HYPERION menu alone.
   - **Ctrl+Shift with an arrow** resizes. It meets a text field's word selection, left alone, and
     not `VIEW`'s rate chord, the primary modifier alone (`primaryModifierAlone`). It takes W06's
     "not bound" row. macOS's Mission Control takes ⌃ with an arrow and no Shift: the owner's Mac
     checks the rest.
   - **Shift+F10 and the menu key** reach the focused tab as `contextmenu` (the ruling of
     2026-12-09), as VoiceOver's VO+Shift+M does on macOS.
   - **While moving,** the arrows, Enter and Escape are caught in the capture phase, as W04's
     `guardLockedTabKeys` is, since `Tabs._onKeyDown` (`tabs.ts`) takes an arrow with any modifier
     as a plain one. So is Ctrl+Shift with an arrow.
   - **Shown:** `CTRL+M` on Windows and Linux. On macOS, `⌃M`: the guide's `CTRL` is the primary
     modifier, ⌘ there, so `CTRL+M` would read as Minimize. B612 has neither `⌃` nor `⌘`
     (`glyphs.py`), so `components/ControlGlyph.tsx`, beside `CommandGlyph.tsx`, draws `⌃`
     (U+2303) in `currentColor`, read "Control+", and the sign is never typed. B612 also lacks
     `⇧`, `←` and `→`: no client string shows them, and only the guide's key table, a document,
     writes `⌃⇧`.
3. **The move** (ruled 2026-12-10: the groups in grid order) acts on the panel whose tab has the
   focus, or on the shown panel of the group whose content has it, and on nothing else.
   - **Targets.** `groupOrder` gives the main grid's groups, then each popout's in `getPopouts()`'s
     order, each grid walked depth first in W02's kept form, as F6 steps within one document. Then
     comes `POP OUT`, where W03 offers it for the tab. The panel's own group is a target only
     while it holds another tab; the move starts there, else at the next. A popout's hidden empty
     reference group (W03's Design note 11) is no target. → and ↓ step on, ← and ↑ back,
     wrapping. Enter on a group opens its sides; on `POP OUT`, it pops the panel out.
   - **Sides.** `INTO` (Dockview's `center`) is offered on another group that isn't full (note 8),
     and the sides start there, else at `BELOW`, which keeps the group's width. ←, →, ↑ and ↓
     choose `LEFT OF`, `RIGHT OF`, `ABOVE` and `BELOW`; the opposite arrow goes back to `INTO`
     where it is offered. Enter moves the panel; Escape goes back to the targets.
   - **Ending.** Escape among the targets or Ctrl+M again cancels. So do a pointer down, the
     window's blur, the lock, a structural change the move didn't make, and any other key, which
     goes on to its own handler. With no target at all, Ctrl+M only announces.
4. **Doing the move.** `move-panel` goes through W02's `run`, so the lock is checked in one place.
   - `run` holds the announcer, then calls `panel.api.moveTo({ group, position })`, the side as
     `position`, and for `INTO` an `index` of the target's tab count, so it goes last
     (`dockviewPanelApi.ts`). `_doMoveGroupOrPanel` takes the same path for a move between windows
     (`getGridviewForGroup`). A new group's ID is W02's UUID (`createGroup`, `getNextGroupId`) and
     its size half the target's (`sizingForDrop`), as a drop's.
   - A side from a group of one moves that group whole, keeping its ID, except a popout's only
     group: its panel is taken out, the popout window closes (`doRemoveGroup`), and a new group
     with a new UUID is made. A move into a centre that empties a popout closes it too
     (`movePanelIntoGroup`), and a move that empties its source shares out that split
     (`Sizing.Distribute`), as a drag does. W03's close path takes the window.
   - The panel's `onDidLocationChange` fires once, at the move's end (`deferLocationChange`), so
     W02's host and W05's view rebind as after a drag, a move between windows included.
   - Dockview moves no DOM focus, so `run` calls W02's `focus`, which raises a popout (W03), and,
     after a move from a popout into the main window, `raiseMainWindow()`: a page can't raise its
     own window.
   - The hold, released after, keeps Dockview's live region from calling a lone group's change of
     window a dock back or a popout (`_trackLocation`). The move's outcome is spoken instead.
   - The move is a structural change: W02's places, report, save and title read it as a drag's.
5. **The preview** (`MovePreview`) is the drop overlay's look (W02's Design note 14): a 2px
   `--accent` outline, no fill, portalled into the target group's own document at its
   `getBoundingClientRect()`. It outlines the group among the targets, and the chosen half, or the
   whole for `INTO`, among the sides, labelled with `moveWords`. The source tab takes a 2px dashed
   `--accent` outline inset, unlike the focus ring's solid one, and `MOVING` as its accessible
   description, so its width, and with it its strip's `full` and `overflowing`, hold during the
   move.
6. **The resize** (ruled 2026-12-10: the chord, not focusable splitters). Ctrl+Shift with an arrow
   moves an edge of the focused group by `RESIZE_STEP_REM` (2 rem) at its document's rem; a held
   chord steps on. A sash is a 4px `div.dv-sash` with a `pointerdown` listener alone, rebuilt as
   views come and go, between views no public API names (`Splitview.addView`). Decorating it would
   rest on Dockview's private structure and add a tab stop at every edge.
   - **The edge** is in the group's nearest split across that axis in W02's kept grid (or a
     popout's): the one toward the arrow where a neighbour stands that way, else the one behind.
     → widens the left of two groups and narrows the right one.
   - **Two calls.** `Splitview.onDidChange` gives a change to the split's last views first
     (`relayout`), not to the neighbour. So `run` reads both new sizes first, the giver's less the
     step and the taker's plus it, then sets the giver, then the taker (`setSize`). A third view
     takes the step and gives it back; where the giver is last, the second call changes nothing.
     The step is cut to what the giver holds above its minimum. A branch is sized through a group
     standing directly in it; where none does, the focused group's own `setSize` is the step.
   - **The lock.** `Gridview.locked` only sets the sashes' class (`gridview.ts`), and `setSize`
     checks nothing, so the refusal is HYPERION's (note 11).
   - **Saving.** A popout's grid fires no `onDidLayoutChange` for a resize, so `run` treats each as
     a `geometry` change: the title's comparison, then W02's 250 ms save.
7. **The strip** (ruled 2026-12-10: no group minimums from the tabs; Risks). `watchTabStrips`
   reads each strip and sets nothing on Dockview, so the groups' sizes and proportions stay
   Dockview's and the operator's, as today. Its one write is a strip's scroll.
   - **What it reads.** Each group's need, its tabs' widths and its header actions' (W03's
     `POP OUT`, the popout's status line), which share the header's row (`tabsContainer.ts`), and
     `overflowing`, the strip's `tabsListElement.scrollWidth` over its `clientWidth`. It reads them
     at each tab added, removed or shown, at each change of a strip's, a tab's or the header
     actions' size, through the group window's own `ResizeObserver` (the panel contract), which
     reports after that window has laid them out, and at a `focusout` that leaves a strip.
   - **The tab in view.** Dockview brings a tab into view only as it is activated
     (`_scrollTabIntoView`, `tabs.ts`), and the tab is the panel's only title. A narrowing keeps
     the strip's `scrollLeft`, and the browser scrolls a tab in only as it takes the focus, so
     W07's own resize from a focused strip (note 6) would push it out. So at each read it keeps
     one tab whole in view: the focused tab while the focus is in the strip (after F6 or a click,
     the shown one), else the shown tab. Where that tab lies past the strip's edge, it sets the
     strip's `scrollLeft` to show it whole.
8. **The full group** (ruled 2026-12-10: full at its current width, the refusal saying why). A
   group is full when its need and a tab of the title being added, measured by a 2D canvas's
   `measureText` at the tab's computed font and letter spacing plus a shown tab's fixed part,
   would exceed its width as it stands; a strip that already clips is full. A drop never narrows
   groups the operator didn't touch; widening a group stays its own act.
   - **Showing into it.** `showPosition` gives a split below it where its height holds both
     panels' minimums, else one to its right, through `DockShape`'s `full` and `heightPx`.
   - **Dropping into it.** `refuseFullDrops` calls `preventDefault()` on `onWillShowOverlay` for a
     full group's `tab`, `header_space` and `center` `content` overlays, which clears the drop
     target's state (`droptarget.ts`). On `onWillDrop` it refuses `tab` at any index, since a drop
     on the header's empty space arrives as a `tab` at the end (`tabsContainer.ts`), and `content`
     at `center`. A reorder within the group passes; a dragged group adds all its titles. A drop on
     an edge, which splits, is taken. Dockview's group-level `locked` is not used: it refuses a
     reorder too (`tab.ts`).
   - **Saying why.** While the drag is over the refused strip or centre, a label in the group's
     own document stands where the overlay would, in the preview's label style (note 5):
     `TAB STRIP FULL: drop on an edge to split the group`. It goes when the drag leaves the group
     or ends. The first refusal of a drag also announces it.
9. **Where the strip clips:** a group the operator's splitter or chord, a narrower window or the
   scale leaves narrower than its tabs, a layout restored or applied from a wider window, and a
   popout docking its panels back into a full group. The strip clips: its tabs keep their width,
   the one at the edge cut mid-title, and the focused tab, or else the shown tab, stays in view
   (note 7).
   - **No scroll by hand.** The clipped strip moves only to keep the focused tab, or else the
     shown tab, in view, never by the wheel or a scrollbar. `scrollbars: "native"` drops
     Dockview's `Scrollbar`, a 4px translucent thumb shown on hover (`scrollbar.ts`; `tabs.ts`'s
     constructor), and
     `.dock-theme .dv-tabs-container, .dv-popout-window .dv-tabs-container { overflow: hidden }`
     the browser's.
   - **In every window.** Dockview gives a popout's container, `div.dv-popout-window`, only a
     theme class it finds as `dockview-theme-*` above the main grid (`getDockviewTheme`, `dom.ts`;
     `popoutWindow.ts`), which W02's `dock-theme` is not. So the rule names the popout's
     container beside `.dock-theme`. W07's own look (the menu, `<n> TABS`, the preview, the full
     group's label and the moving tab's outline) is in classes of its own in `styles.css`, which
     Dockview copies into every popout, never under `.dock-theme`: the menu and the preview are
     portalled into a document's body, outside the dock, in the main window too.
   - **The wheel.** `Tabs` takes the wheel itself and sets `scrollLeft` whatever the scrollbars
     (`tabs.ts`), so a capture-phase `wheel` guard in each dock document stops a wheel on a strip
     before it. It stays passive, `stopPropagation` alone: a listener that is not passive would
     hold every wheel scroll in that document, `LIST TEST`'s among them. Programmatic scrolling
     and the browser's scroll to a focused tab still work under `overflow: hidden`.
   - **The dropdown goes.** Dockview's overflow dropdown is a `div` with no role, `tabindex` or
     label, opened by `click` alone (`createDropdownElementHandle`), so `disableTabsOverflowList`
     removes it (`showTabsOverflowControl`), in the task that adds the control.
   - **`<n> TABS`.** `DockTabsControl` stands in W03's `DockHeaderActions` while `overflowing`
     reads true. It is a `button.control` reading `<n> TABS` (`1 TAB`), its count in B612 Mono,
     with `aria-haspopup="menu"` and `aria-expanded`. It opens `DockMenu` with a `menuitemradio`
     for each tab in strip order, the shown one `aria-checked` and marked `•`, which both faces
     hold, not by colour alone. A choice shows and focuses that tab. It switches tabs alone, so it
     stays under the lock (Decision 4), as W04's correction allows. The ruling's temporary
     exception ends here.
10. **The tab's menu** (ruled 2026-12-10: HYPERION's own). Dockview's (`ContextMenuController.show`)
    takes no focus, its items are click-only, and its Enter also activates the tab. HYPERION's is
    where `MOVE` shows its key, and it pops out or docks back one tab of several in one step;
    every item has another path, so no action rests on a right click.
    - **`DockMenu`** is WAI-ARIA's menu: `menuitem` buttons at least 2rem high, portalled into its
      anchor's document under the anchor, clamped into its window. The focus goes to its first
      item; ↑ and ↓ wrap, Home and End go to the ends, Enter or Space chooses. Escape, Tab, the
      focus leaving it or the window's blur closes it, the focus going back to the anchor; a
      pointer down outside closes it with the focus where the pointer puts it (amended, the
      validation val-w07-t6, as built in W07.T3).
    - **`DockTab`** opens it at the tab's `contextmenu`, with `tabMenuItems`: `HIDE` (`DELETE`),
      `MOVE` (`CTRL+M`, from W07.T5.b), and W03's `POP OUT` and `DOCK BACK` where W03 offers them.
      The dock passes no `getTabContextMenuItems`.
11. **Lock View.** W04's `lockRefuses` takes `DockCommand` and classes `move-panel` and
    `resize-group` as refused, and `run` drops them. Under the lock Ctrl+M starts no move,
    Ctrl+Shift with an arrow resizes nothing, and a tab's `contextmenu` opens nothing (W04 empties
    `tabMenuItems`); each announces `VIEW_LOCKED_REFUSAL`. Setting the lock cancels a move.
    `<n> TABS` works. So the brainstorm's rows hold as written: keyboard docking (Ctrl+M) is turned
    off, and no group resizes, by pointer or key.
12. **The words**, a draft for the UX ruling (`TARGET` names a body, so a step reads `GROUP`):
    - `MOVING TEST PATTERN: arrows choose the group, ENTER its side, ESCAPE cancels`.
    - `GROUP LIST TEST: 2 of 4` and `POP OUT: 4 of 4`. A group is named by its shown tab's title,
      or, where the moving panel is that tab, by its next tab's.
    - `INTO LIST TEST`, `LEFT OF`, `RIGHT OF`, `ABOVE`, `BELOW LIST TEST`; on a full group,
      `BELOW LIST TEST: its tab strip is full`.
    - `TEST PATTERN MOVED: right of LIST TEST`, `TEST PATTERN POPPED OUT`, and `MOVE CANCELLED`,
      with `: the layout changed` or `: the view is locked` where that ended it.
    - `MOVE NOT AVAILABLE: no group to take TEST PATTERN`.
    - The move's `POP OUT` target speaks `TEST PATTERN POPPED OUT`, while W03's own Pop Out stays
      silent until W03 rules on its words: the UX ruling should see both paths.
    - `TEST PATTERN WIDTH 52 %` (or `HEIGHT`), its share of its window's dock, then
      `: at its limit` or `: no split across it` where nothing moved.
    - `VIEW LOCKED: clear View > Lock View to change the layout`.
    - Dockview's events through `getAnnouncement`: W02's words, taken over unchanged (the UX
      ruling of 2026-12-10, val-w02-rest): `TEST PATTERN HIDDEN` at a close and
      `TEST PATTERN SHOWN` at an open. Every other event stays silent until W03 rules on its
      words, and loading a layout is not announced.
    - **Where.** `announcer` routes Dockview's events to HYPERION's one polite `output` per dock
      document, in the window that has the focus, and Dockview writes nothing to its own regions
      (`liveRegionService.ts`). `restore` holds the announcer until `popoutRestorationPromise`
      settles, since restored popouts reopen after `fromJSON`'s quiet `load`. A repeated message
      is cleared and set again in the next frame.
13. **The guide's drafts** (W07.T7), for the UX review agent: the key-conflict table's rows for
    Ctrl+M, Ctrl+Shift with the arrows (replacing "not bound"), Shift+F10 and the menu key, and the
    move's arrows, Enter and Escape, each written `⌃` on macOS; the nomenclature list's `MOVE`,
    `MOVING`, `GROUP`, `INTO`, `LEFT OF`, `RIGHT OF`, `ABOVE`, `BELOW`, `MOVED`, `MOVE CANCELLED`,
    `MOVE NOT AVAILABLE`, `TAB STRIP FULL`, `POPPED OUT`, `TABS`, `WIDTH`, `HEIGHT` and the key
    `⌃` (Control, macOS), `SHOWN` and `HIDDEN` being W02's; under Typography, `⌃` (U+2303) among
    the drawn signs, in `currentColor`, read "Control+" and never typed; the dock's look, with
    the tab's menu, `<n> TABS`, the preview, the moving tab's outline and the full group's label;
    the end of the overflowing strip's exception of 2026-12-09; and under Layout, the clipped
    strip as a standing rule: a dock group's tab strip may clip where a splitter, the chord, the
    window or the scale leaves the group narrower than its tabs; its tabs keep their width, it
    never scrolls by the operator's hand, the focused tab, or else the shown tab, stays in view,
    and `<n> TABS` in the group's header lists every tab.

## Tasks

DOM tests are `.test.tsx` or listed in `vitest.config.mts`'s `DOM_TESTS`: `dock/tabStrip.test.ts`,
`dock/fullDrops.test.ts` and `dock/keyboardMove.test.ts` join it; `dock/resize.test.ts` is pure.
Every task ends with `just ci` passing. W07.T1 to T3 need W03 as built, W07.T4 to T6 W04.T1 and
T2, and W07.T7 W06.T7.

### W07.T1 The dock's announcer, in the ship's words

**Built** (2026-12-11): see "Deviations in W07.T1, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/announcer.ts`, its `output` in every dock document by `addDockDocumentSetup`; `Dock`
passes `announcer` and `getAnnouncement`, W02's words moved into the announcer unchanged;
`restore` holds it until the popouts have opened; `DockControllerOptions.announcer` (Design note
12).

- Tests: `dock/announcer.test.tsx`: "puts one polite output in each dock document as it opens",
  "speaks in the document whose window has the focus", "speaks a repeated message again", "gives
  a panel's close and open in W02's words", "says nothing for any other event", "says nothing of
  Dockview's while held". `dock/Dock.test.tsx`:
  "routes Dockview's announcements to the dock's own output". `dock/dockController.test.tsx`:
  "keeps quiet over a restore until its popouts have opened".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`;
  `python3 .claude/skills/console-ux/scripts/ux_lint.py apps/hyperion/src/renderer/src/dock` finds
  no error. By hand on the development machine (X11), with Orca: hiding `TEST PATTERN` is spoken
  `TEST PATTERN HIDDEN`, once.

### W07.T2 The tab strip's rules

#### W07.T2.a The strip's measure

**Built** (2026-12-11): see "Deviations in W07.T2.a, as built" under
[Risks](#risks-and-open-points).

Size S. `dock/tabStrip.ts` (`watchTabStrips`, `domStripMeasure`, `overflowing`, the tab kept in
view, the read at a `focusout`) and `test/fakeStripMeasure.ts`. `Dock` makes the one
`watchTabStrips(api, domStripMeasure())` at its ready and disposes it with the dock (Design note
7).

- Tests: `dock/tabStrip.test.ts`: "needs its tabs' widths and its header actions'", "reads a group
  overflowing only while its strip is wider than its room", "reads it again when a tab, the strip
  or the header actions change size", "watches a popout's group in its own window", "brings the
  shown tab into view when its strip narrows past it", "keeps the focused tab in view while the
  focus is in the strip", "reads a strip again when the focus leaves it", "sets no constraint and
  no size on any group". `dock/Dock.test.tsx`: "makes one strip watcher and disposes it with the
  dock".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the development
  machine: a group dragged narrower than its tabs clips its strip, its tabs at full width and the
  one at the edge cut, the shown tab kept in view, and the strip's arrows still reach every tab;
  after F6, narrowing the window by the window manager keeps the focused tab in view, as W07.T6's
  chord will; narrowed and widened back, the window keeps the operator's proportions, as before
  W07.

#### W07.T2.b The full group

**Built** (2026-12-11): see "Deviations in W07.T2.b, as built" under
[Risks](#risks-and-open-points).

Size M. `TabStrips.full`; `Dock`'s watcher passed to `DockControllerOptions.strips` and to
`refuseFullDrops`; `showPosition` through `DockShape`'s `full` and `heightPx`; `dock/fullDrops.ts`,
installed by `Dock` (Design note 8).

- Tests: `dock/tabStrip.test.ts`: "reads a group full when a tab of the title would not fit at its
  width", "reads a strip that already clips as full", "counts every tab of a dragged group".
  `dock/placement.test.ts`: "shows a panel into its full group below it where the height holds
  both", "to its right where it does not", "splits beside a full neighbour's group".
  `dock/dockController.test.tsx`: "shows a hidden panel
  below its full group". `dock/fullDrops.test.ts`, on fake events: "refuses a full group's strip and
  centre", "refuses a drop on its header's empty space", "takes a drop on its edge", "takes a
  reorder within it", "refuses the drop as well as the overlay", "shows the refusal's reason over
  the full group", "takes the reason away when the drag leaves or ends", "announces a refused drop
  once a drag", "reads a drag in a second window's group".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the
  development machine: a tab dragged onto a full group's strip shows no overlay but the
  `TAB STRIP FULL` label, stays, and is announced, while the group's edge splits. With
  `LIST TEST` hidden from a group of several and the window narrowed until that group is full,
  showing `LIST TEST` from View > Instrument Panels opens it below the group.

### W07.T3 The dock's menu and the TABS control

**Built** (2026-12-11): see "Deviations in W07.T3, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/DockMenu.tsx`; `dock/DockTabsControl.tsx` in `DockHeaderActions`; with them, the
clipped strip's rules: `disableTabsOverflowList`, `scrollbars: "native"`, the strip's
`overflow: hidden` under `.dock-theme` and `.dv-popout-window`, and the passive wheel guard, a dock
document setup; their look in classes of their own in `styles.css`, not under `.dock-theme`
(Design notes 9 and 10).

- Tests: `dock/DockMenu.test.tsx`: "opens in its anchor's document with the focus on its first
  item", "moves by the arrows, Home and End, wrapping", "runs an item on Enter, Space or a click,
  then closes", "closes on Escape and on Tab, giving the focus back", "closes at a pointer down
  outside it", "opens in a second window's document", "shows each item's keys".
  `dock/DockTabsControl.test.tsx`: "stands only while its group's strip overflows", "reads the
  group's tab count, and 1 TAB for one", "lists the tabs in strip order as menuitemradio items, the
  shown one checked and marked •", "shows the chosen tab and focuses it". `dock/Dock.test.tsx`:
  "builds the dock with no overflow list", "builds the dock so a strip takes no wheel and shows no
  scrollbar, in the main document and a second window's" (each strip's `scrollWidth` stubbed above
  its `clientWidth`, a wheel dispatched from a tab leaving `scrollLeft` as it was, no
  `.dv-scrollbar`, and the `overflow: hidden` rule read for both selectors by `stylesheetRule`).
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T1;
  `python3 .claude/skills/console-ux/scripts/contrast.py` passes. By hand on the development
  machine: at 1920×1080, copies of `TEST PATTERN` and `LIST TEST` are dragged into one group until
  its strip is full and the next drop is refused; narrowed to 1280×720 CSS px, the strip clips, the
  shown tab stays in view, the wheel over the strip moves nothing, no scrollbar shows, and
  `<n> TABS` appears; Tab reaches it, and Enter, the arrows and Enter show a clipped tab; widened
  back, the control goes. The same holds in a popout: a group popped out and narrowed clips, shows
  no scrollbar and takes no wheel or sideways swipe.

### W07.T4 The tab's own menu

**Built** (2026-12-23): see "Deviations in W07.T4, as built" under
[Risks](#risks-and-open-points).

Size S. `DockTab` opens `DockMenu` at its `contextmenu`; `tabMenuItems` gives `DockMenuItem`s with
their keys; `Dock` passes no `getTabContextMenuItems`; the refusal under the lock (Design notes 10
and 11).

- Tests: `dock/DockTab.test.tsx`: "opens the tab's menu at a contextmenu with the focus in it",
  "opens it from a focused tab's Shift+F10" (a `contextmenu` on the focused tab, as Chromium sends
  it), "hides its panel by the menu's HIDE", "opens no menu while locked and announces the
  refusal". `dock/DockTabsControl.test.tsx`: "stays offered while locked".
  `dock/tabMenuItems.test.ts`: "gives HIDE its key", "offers POP OUT on a main-grid tab and DOCK
  BACK in a popout". `dock/Dock.test.tsx`: "gives Dockview no tab menu".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T1.
  By hand on the development machine: Shift+F10, the menu key and a right click each open the menu;
  ↓ and Enter pop one tab of several out; Escape gives the focus back to the tab. On the owner's
  Mac: VoiceOver's VO+Shift+M opens it.

### W07.T5 The keyboard move

#### W07.T5.a The move's model and the controller's move

**Built** (2026-12-11): see "Deviations in W07.T5.a, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/dockCommands.ts`; `lockRefuses` over `DockCommand`; `dock/keyboardMove.ts`;
`run`'s `move-panel` and `DockControllerOptions.popOut` (Design notes 3, 4 and 11).

- Tests: `dock/keyboardMove.test.ts`: "orders the main grid's groups, then each popout's",
  "starts on its own group while it holds another tab, else at the next", "steps through every
  window's groups by the arrows, wrapping, POP OUT last", "offers POP OUT only where W03 offers it",
  "offers no INTO on its own group or a full one, starting at BELOW", "chooses a side by its arrow
  and goes back to INTO by the opposite one", "goes back to the groups on Escape, and ends on a
  second", "commits a move-panel on Enter among the sides", "names each step as the words say".
  `dock/viewLock.test.ts`: "classes move-panel as refused". `dock/dockController.test.tsx`: "moves
  a panel into another group, last", "splits a panel to a side of a group", "moves a panel into a
  popout's group", "closes a popout whose last panel it moves out", "focuses the moved panel's
  tab", "pops a panel out by its POP OUT target", "says no dock back for a lone group moved out of
  a popout", "rebinds a moved panel's host once, at the move's end", "drops a move-panel while
  locked".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`.

#### W07.T5.b Ctrl+M and the preview

**Built** (2026-12-23): see "Deviations in W07.T5.b, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/layoutKeys.ts` as a dock document setup; `dock/MovePreview.tsx`; the source tab's
outline; `components/ControlGlyph.tsx`; `MOVE` in `tabMenuItems`, its key as Design note 2 shows
it (Design notes 2, 3, 5 and 12).

- Tests: `dock/layoutKeys.test.tsx`: "starts a move on Ctrl+M from a focused tab", "starts it from
  a panel's content for its group's shown panel", "takes Ctrl+M where the layout types another
  script at KeyM", "leaves Ctrl+M with Alt, Meta or Shift alone", "leaves Ctrl+M in a text field,
  a composition or a repeat alone", "leaves Ctrl with the comma at KeyM alone", "keeps the move's
  arrows from the tab strip", "cancels the move at a pointer down, a blur, a layout change or the
  lock", "announces each step and the outcome", "refuses Ctrl+M while locked and announces the
  refusal", "runs in a second window's document". `dock/MovePreview.test.tsx`: "outlines the
  target group in its own document", "outlines the half on the side chosen, and the whole for
  INTO", "labels the target as the words say", "marks the source tab by its outline, its width
  unchanged", "goes when the move ends". `dock/tabMenuItems.test.ts`: "shows MOVE's key as CTRL+M,
  and as ⌃M on macOS". `components/ControlGlyph.test.tsx`: "draws the sign in currentColor and
  reads Control+", "types no U+2303".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`; `ux_lint.py` as in T1.
  By hand on the development machine (X11), with a popout open: from the keyboard alone,
  `TEST PATTERN` moves into `LIST TEST`'s group, beside it on each side and into the popout's
  group, the focus following, and its last target pops it out; the preview follows each step and
  Orca speaks each. Under `setxkbmap de` and `ru`, Ctrl+M starts the move; under `fr`, Ctrl with
  the M key (at `Semicolon`) starts it and Ctrl with the key at `KeyM` (`,`) doesn't.

#### W07.T5.c Raising the main window after a move

**Built** (2026-12-23): see "Deviations in W07.T5.c, as built" under
[Risks](#risks-and-open-points).

Size S. `raiseMainWindow` in `api.ts`, `dockMember`, `DOCK_CHANNELS`, `DOCK_CHANNEL_NAMES` and its
handler; `DockControllerOptions.raiseMainWindow`, called after a move from a popout into the main
window (Design note 4).

- Tests: `main/dock/dockIpc.test.ts`: "refuses a raise of the main window from any frame but its
  own", "restores and focuses a minimized main window it raises". `preload/dockApi.test.ts`: "uses
  the main process's channels" meets `raiseMain`. `dock/dockController.test.tsx`: "raises the main
  window after a move out of a popout", "raises nothing after a move within one window".
- Accept: `pnpm --filter hyperion exec vitest run src/main/dock src/preload/dockApi.test.ts`;
  `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the development
  machine: a panel moved from a popout into the main window takes the focus there, the main window
  raised.

### W07.T6 The keyboard's resize

**Built** (2026-12-23): see "Deviations in W07.T6, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/resize.ts`; `resizeChord` in `layoutKeys.ts`; `resize-group`, classed as refused;
`run`'s two `setSize` calls, the title's comparison and the save (Design notes 6, 11 and 12).

- Tests: `dock/resize.test.ts`: "moves the edge toward the arrow where a neighbour stands that
  way", "moves the edge behind it where none does", "finds the edge in the group's nearest split
  across the axis", "sizes a branch through a group standing directly in it", "cuts the step to
  what the giver holds above its minimum", "gives both new sizes as read before the step",
  "answers none with no split across the axis". `dock/dockController.test.tsx`: "moves the edge
  between two groups by a step", "leaves a third group as it was", "moves it by one step where the
  giver is the split's last", "resizes a popout's group and saves", "drops a resize-group while
  locked". `dock/layoutKeys.test.tsx`: "resizes on Ctrl+Shift with an arrow", "leaves it in a text
  field alone", "keeps it from the tab strip's arrows", "announces the share of the dock, and the
  limit". `dock/viewLock.test.ts`: "classes resize-group as refused".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock`. By hand on the
  development machine: in a row of three groups, Ctrl+Shift+→ on the first widens it into the
  second alone, on the last narrows it, and a held chord stops at the minimum; a relaunch keeps the
  sizes, in the main window and a popout. On the owner's Mac: ⌃⇧ with each arrow reaches the page.

### W07.T7 The guide's drafts and the page's chords

**Built** (2026-12-23): see "Deviations in W07.T7, as built" under
[Risks](#risks-and-open-points).

Size S. `PAGE_CHORDS`' new chords; the guide's drafts under "Controls and commanding", Layout's
clipped strip, Typography's `⌃`, the nomenclature list and the dock's look (Design note 13).

- Tests: `main/menu/accelerators.test.ts` (W06's): "binds none of the page's chords" meets Ctrl+M
  and Ctrl+Shift with each arrow, on each platform's template.
- Accept: `pnpm --filter hyperion exec vitest run src/main/menu`;
  `pnpm exec prettier --check docs/frontend/ux-guidelines.md` from the repository root; the UX
  review agent's ruling is recorded in Risks.

## Verification

Every task's acceptance passes, then `just ci`. Then one run by hand on the development machine
(Arch Linux, i3, X11) with a popout, from the keyboard alone: every move (into a group, to each
side, between windows, the pop out), the resize in both windows, the tab's menu, a full group
refusing a drop with its reason and a show opening below it, `<n> TABS` once that group is
narrowed to 1280×720 with the wheel moving nothing, each refused under the lock and announced, and
a relaunch keeping it all. On the owner's Mac: Ctrl+M and ⌃⇧ with the arrows reach
the page, ⌘M still minimizes, `⌃M` reads right in the tab's menu, and VoiceOver speaks the
announcements.

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction, withdrawn in part.** W02, W03 and W04 recorded that Ctrl+M's docking
  is not in the free Dockview, not the keyboard's path to Pop Out, and nothing for the lock to turn
  off. W07 builds it, so "The dock"'s Ctrl+M, step 4 of "Dragging out" and the Lock View row hold
  as written; only `keyboardNavigation: true` stays unset.
- **Brainstorm correction** ("The dock"): `getTabContextMenuItems` is not used; the tab's menu is
  HYPERION's own (Design note 10), and adds `MOVE`.
- **Brainstorm correction** ("Showing and hiding panels"): a panel whose old group is full opens
  below it, or to its right, not as a tab in it (the ruling of 2026-12-09; Design note 8).
- **Brainstorm correction** ("Lock View"): the "Resizing groups" row also needs the keyboard's
  resize refused, since `locked` stops only the pointer (Design note 6). `<n> TABS` stands under
  the lock by W04's reading of "no header actions" (Design note 9).
- **For W03's builder:** Design note 9 there says Shift+F10's menu items are "chosen by the arrows
  and Enter"; on Dockview's menu they are not. Build `POP OUT` and `DOCK BACK` in `tabMenuItems` as
  planned; W07.T4 makes the path true.
- **For W03, a finding** (fixed 2026-12-23, W03.T6): a pointer drag of a popout's splitter fires
  no `onDidLayoutChange` either, so W02's save missed it until the next change in the main grid.
  `DockController.watchSashes()` now takes each drag's end, in every dock document, as a
  `geometry` change.
- **Ruled 2026-12-10 (val-w07-plan-d, the UX decision agent), on W07's lean: no group minimums
  from the tabs** (Design note 7). The 2026-12-09 ruling's "groups no narrower than their tabs"
  is not built; its other rules are, and its own fallback, the labelled control, takes the rest.
  The ruling's conditions: the clipped strip never scrolls by the operator's hand (Design note
  9), the focused tab, or else the shown tab, stays in view (Design note 7), and the guide
  records the clipped strip as a standing rule (Design note 13).
  - **Why.** A minimum tied to the tabs must be capped where a split's tabs exceed its room, or
    Dockview clips the groups beyond. Dockview's `setConstraints` then saves the split's sizes as
    its proportions at each call (`GridviewPanel.applyConstraints`, `Splitview.relayout`), so
    keeping the operator's proportions takes a record of them. That record must be told the
    operator's changes from its own, in every window, and a popout's grid reports none. Three
    reviews found that machinery wrong in a new way each time (val-w07-plan-b and -c). Without it
    Dockview's proportions are never touched, and "Lock View"'s "keep their proportions as it
    resizes" holds as it does today.
  - **What the operator loses.** A splitter, the chord or a narrower window can leave a group
    narrower than its tabs. Its strip then clips at once, its tabs at full width and the one at the
    edge cut, where the first design held the splitter at the tabs' width. Every tab stays reached
    by the strip's arrows, Home and End, Ctrl+] and Ctrl+[, and `<n> TABS`. A panel shown into a
    full group and a drop onto a full strip are still kept out of the strip (Design note 8).
- Limit: a window narrower than its groups' own minimums, as a popout split side by side or the
  main window below the floor at 125% or 150% (W03's Risks), cuts the groups beyond, as today.
- Limit: the resize acts in the group's nearest split across the axis; an enclosing split's edge
  is reached from a group beside it.
- Limit: a clipped strip moves only to keep the focused tab, or else the shown tab, in view, so
  its other clipped tabs are seen only through `<n> TABS` and the strip's keys (Design note 9).
- **For W02.T4.c and W03, a finding:** `.dock-theme` reaches no popout, since Dockview carries
  into a popout's container only a `dockview-theme-*` class (Design note 9). So the whole theme's
  look stays out of popouts, unless W02's class takes that prefix or W03 adds it to each popout's
  container. W07 depends on neither.
- Not verified, by reading only: Chromium's `contextmenu` from the menu key and VoiceOver's
  VO+Shift+M; macOS leaving ⌃⇧ with an arrow to the page; `letterSpacing` on a popout document's
  canvas context; restored popouts' announcements after the quiet `load`. The checks by hand of
  W07.T1, T2.b, T4 and T6 cover them.
- Ruled 2026-12-10 (design and UX decision agent): HYPERION's own tab menu (Design note 10); the
  resize by the chord, listed in T7's key table since no control shows it (Design note 6); "full"
  at the group's current width, the refusal saying why (Design note 8); the move's groups in grid
  order (Design note 3). The words of Design note 12 follow its UX rulings (`GROUP`, `ENTER`,
  `ESCAPE`, `1 TAB`; `MOVE` kept), and Dockview's own events keep W02's words (the UX ruling of
  2026-12-10, val-w02-rest), its popout and dock back silent until W03 rules on theirs.
- **For the builders (the plan's last review, 2026-12-10).** W07.T2.b's full-group label and
  W07.T5.b's moving-tab outline take W07's own classes (Design note 9), never `.dock-theme`, which
  no popout receives. The Risks' "the focused tab, or else the shown tab" kept in view is a reading
  of the ruling's "the shown tab", on the guide's "Focus is always visible" and because the strip's
  arrows move only the focus.
- **From W03.T2's validation (2026-12-10, val-w03-t2, as the UX decision agent).** A popout that
  fails to open is logged in W03.T2 and shown on screen by W07, beside the dock's outcome words and
  the refusals that say why (Design note 12), before a built run offers its first real panel.
  Since W03.T2's theme fix every popout's `body` carries `dock-theme`, so a `.dock-theme` rule now
  reaches popouts; W07's own classes (Design note 9) still serve.
- **Deviations in W07.T5.a, as built (2026-12-11).**
  - **Before W07.T1 and T2.** `moveOffer` takes `MoveStrips`, `TabStrips.full`'s signature alone,
    which a `TabStrips` meets. `run` holds no announcer: W02's `dockAnnouncement` keeps Dockview's
    `dock` and `popout` kinds silent, so "says no dock back…" passes on W02's words.
  - **For W07.T1:** hold the announcer around both of `run`'s moves, the pop out until W03's `popOut`
    settles, and give that test words for those kinds, so that it fails without the hold.
  - **`MoveOffer.start`**, added: the target the move starts at, `groups.length` for `POP OUT`, since
    a lone own group is no target and "the next" can't be read from `groups`. It wraps to the first.
  - **`DockControllerOptions.popOut` is optional**, W03's `popOut` over the dock's API by default;
    `Dock` passes none. `run` takes nothing into a hidden or gone group, or `INTO` the panel's own.
  - **The words:** the count upper case, `GROUP LIST TEST: 2 OF 4` and `POP OUT: 4 OF 4`, as one
    annunciation (the review's UX reading, as the guide's `TRACKS PENDING 12 OF 261`); each side
    names the group; `moveWords` names the steps alone, the `MOVING` line and outcomes being T5.b's.
  - **`dockCommands.ts`** holds `MovePanelCommand` alone as `LayoutCommand`; W07.T6 adds the resize.
    `test/liveRegions.ts`'s `announcements` takes the documents it watches, realm-safe.
- **Deviations in W07.T1, as built (2026-12-11).**
  - **`DockControllerOptions.announcer` is optional**, one of the controller's own that speaks
    nowhere by default, as `lock` is; `Dock` passes the one it gives Dockview. Both of `run`'s moves
    hold it, the pop out until `popOut` settles or throws, so T5.a's "`run` holds no announcer" no
    longer stands; "says no dock back…" gives every kind words, and fails without the hold.
  - **`DockControllerOptions.popOut` returns `Promise<boolean>`**, W03's `popOut`'s type, so that
    the hold lasts until the window has opened or failed to.
  - **`DOCK_OPTIONS` drops `getAnnouncement`**; W02's `dockAnnouncement` moved, unchanged, into
    `announcer.ts`. `dockFixture` makes an announcer per dock (`DockFixture.announcer`) and takes a
    `getAnnouncement` of a test's own (`DockFixtureOptions`).
  - **`DOCK_ANNOUNCEMENTS_LABEL`**, added: "Dock announcements", the `.visually-hidden` output's
    name, by which the tests find it. `VIEW_LOCKED_REFUSAL` has no reader yet (W07.T4 to T6).
  - **The output** stands first in its body, so that the main window doesn't scroll by its 1px box.
    Only the output that spoke last holds words. Words set in the task that closes their document,
    as hiding a popout's last panel from inside it does, go to another window's output.
- **Ruled 2026-12-11 (val-w07-t5a, the decision agent): the move's words**, for W07.T5.b and T7,
  whose UX reviews may refine the wording alone. A full group stays a target without `INTO`:
  `GROUP LIST TEST: 2 OF 4 · TAB STRIP FULL`; `TAB STRIP FULL` and ": its tab strip is full" are one
  name in two forms, the `BELOW` reason saying what is withheld, its cause after the colon, and the
  panel's own group takes a `BELOW` reason in the same slot. `moveWords` gives parts: the head, the
  place (`<n> OF <m>`, upper case), the reason, and a join for the announcer. `GROUP`, `INTO`,
  `LEFT OF`, `RIGHT OF`, `ABOVE` and `BELOW` are kept. `POPPED OUT` is spoken once the window has
  opened (W07.T1's `popOut` promise); a failure takes words of its own (the val-w03-t2 ruling),
  which the layout bar shows since val-stack-3 (W07.T5.b's "A failed pop out is shown").
- **Deviations in W07.T2.a, as built (2026-12-11).**
  - **`TabStrips.needPx(group)`**, added: the need, its tabs' widths and its header actions' (0 for
    a group not watched), which T2.b's `full` adds a tab to. The need leaves out Dockview's overflow
    dropdown, which stands in the right actions container while the tabs clip.
  - **`StripMeasure`**: `widthPx`, `contentPx`, `roomPx`, `spanPx`, `scrollPx`, `scrollTo` and
    `watchSize(element, changed)`, the last through one `ResizeObserver` per window, the element's
    own.
  - **`Dock`** makes the watcher in an effect on its API, disposed at the effect's cleanup:
    Dockview calls `ready` once under `StrictMode` while effects run twice, so a cleanup would end a
    watcher made in `ready` for good. T2.b, which gives `DockControllerOptions.strips` in `ready`,
    needs a route that survives this: a `TabStrips` made once that forwards to the effect's
    watcher, owning one `overflowing` value a group and telling its watchers when the watcher is
    replaced, or `<n> TABS` can stand after its strip stops clipping (the validation). W07.T3's
    `<n> TABS` and W07.T5's keys read the dock's strips through it.
  - **The kept tab** (the review, lean, 2026-12-11): the focused tab counts only while its window
    has the focus (`document.hasFocus()`), since an unfocused window draws no focus ring, and the
    shown tab stands beside it where both fit; else the focused tab stands at the edge away from the
    shown one. A `focusin` from outside the strip is read too, as is a `focusout` that leaves it.
  - **`fakeStripMeasure()`** (T2.b's and T3's tests): `layOut(element, px)` sets a tab's, a header
    action's or the header row's width and tells the watchers of each element whose size that
    changed; `hears` says where an element is heard. Every width is 0 until laid out.
  - **The need is the header's content:** a later view's 1px separator, its header's left border
    (W02), lies outside it, for T2.b's `full`.
  - **`domStripMeasure`'s scroll dispatches a `scroll` event** on the strip at once (lean,
    2026-12-11). Dockview's custom scrollbar learns the strip's scroll only from that event, and a
    frame after a resize puts back the one it last learned: in the built run, a popout's shown tab
    was left out of view at its first layout. With T3's `scrollbars: "native"` the event may go.
    Its watchers are told at the window's next frame (the review): Dockview's overflow dropdown
    answers that event by changing the header row, which during the observer's delivery left a
    "ResizeObserver loop completed with undelivered notifications" in that popout.
- **Deviations in W07.T2.b, as built (2026-12-11).**
  - **`TabStrips.full(group, adding)`** keeps Provides' signature, which W07.T5.a's `MoveStrips`
    takes, so that it can become `Pick<TabStrips, "full">`. A tab of a title is its
    `StripMeasure.titlePx` (added, with `rowPx`: the header row's `clientWidth`) and the shown
    tab's fixed part, else the first tab's; a strip that clips is full.
  - **`DockShape`** also gains `minimumHeightPx(group)`: `dockShapeOf(layout, sizes: DockSizes)`,
    and `showPosition(place, dock, shown: ShownPanel)`, the panel's title and minimum. The split is
    placed against the group's first panel. The group's minimum is the tallest of its panels'
    catalogue minimums, not Dockview's, its shown panel's alone (the review). Ruled (val-stack-1,
    2026-12-23, ruling 3): a split below must hold any of the group's tabs, since choosing a tab is
    instant and must cut nothing; more shows go to the right as a result.
  - **`DockControllerOptions.strips?: Pick<TabStrips, "full">`**, optional as `lock` is: none, no
    strip is full. `Dock` gives it `stripsHandOff()`'s strips at `ready`, and its effect hands
    them its watcher (T2.a's record).
  - **`stripsHandOff()`** (`tabStrip.ts`): the dock's one `TabStrips` for anything made outside
    `Dock`'s strip effect. It forwards `needPx`, `overflowing` and `full` to the watcher last
    handed; while none is, no group is full or overflowing and none has a need. Its
    `overflowing(group)` is one value a group, whose watchers are told again at each hand-over;
    its `dispose` only lets the watcher go. W07.T3's `<n> TABS` and W07.T5.b's
    `LayoutKeysDeps.strips` take these strips. Before the effect hands one over, as at the
    controller's first restore, no show splits.
  - **`full` reads the header row's width as it stands**, at each call: while the tabs fit,
    Dockview's void container takes a change of the header's width, which no element heard
    reports (the review).
  - **`refuseFullDrops(source, strips, announcer)`** takes `DropSource`, the part of
    `DockviewApi` it reads, so that its tests drive fake events, and W07.T1's announcer
    (`Pick<DockAnnouncer, "announce">`), which `Dock` passes: the refusal speaks in the dock's own
    output of the window that has the focus. A drag's first refusal is announced again after
    Dockview's next `onWillDragPanel` or `onWillDragGroup`.
  - **The words go** at a `dragleave` whose `relatedTarget` is outside the group, at `drop`,
    `dragend`, `pointerup` or `pointercancel` in the group's document, at Dockview's
    `onWillDrop`, and at any overlay not refused. A drop on the dock's own edge, Dockview's
    `edge`, whose band runs along the top of the top row's strips, is refused where its target
    stands in a full group's header row, as that strip is (the review): Dockview's root target
    listens in the capture phase, so it hears every drag first. A drag of another dock's passes.
    Ruled (val-stack-1, 2026-12-23, ruling 4): the dock's top edge over a full strip stays refused;
    Design note 8's "edge" is a group's, which still splits.
  - **`fakeStripMeasure()`** measures a title at `TITLE_CHARACTER_PX` (10 px) a character and a
    header row at its laid-out width.
  - **The refusal's look** (the UX review; ruled, val-stack-1, 2026-12-23, ruling 4, accepted as
    built): `.dock-drop-refusal`, its words on a
    plate in `--surface-0` under a 1px `--line` rule, a panel's, in `--text`, set as `StatusText`
    sets a status (the state tracked, the sentence not) and left-aligned. Over the content it
    covers the content; over the strip, the tabs and the header's empty space, past neither the
    header actions nor a popout's status line, from the row's top down as its words wrap. W07.T5.b's
    preview label follows it, and W07.T7 writes both into the guide.
  - **Not run yet:** the task's two checks by hand on the development machine, a tab dragged onto a
    full group's strip, and `LIST TEST` shown below a full, narrowed group (`owner-checks.md`).
- **Deviations in W07.T3, as built (2026-12-11).**
  - **The strips reach `<n> TABS` through `TabStripsContext`** (`dockContext.ts`): `Dock` provides
    W07.T2.b's hand-off strips, read in one hook, `useStripOverflowing(group)`, which hears each
    watcher the hand-off is handed, StrictMode's second among them.
  - **W03.T10's popout status line counts `<n> TABS` where it counted Dockview's dropdown:** at its
    widest form (the line's sizer, `99 TABS`, from a 5rem floor), and never among the controls, so
    that its coming and going moves no fit; `StatusLineRoom.dropdownPx` is now `tabsControlPx`.
  - **A pointer down outside `DockMenu`** closes it with the focus where the pointer puts it, not on
    the anchor (lean, 2026-12-11): the press moves the focus itself, and a tab anchor focused first
    (W07.T4) would have the strip's watcher scroll toward it. Escape, Tab and the blur give it back.
  - **The menu** stands above its anchor where it can't fit below, never runs past its window, and
    scrolls there, showing `1-8 of 11` (`.list-position`). An item's keys are its description, in
    `.control__key`'s B612 Mono. `DockHeaderActions` renders `<n> TABS` where W03 offers no action,
    and under the lock, where W04.T2 offers none.
  - **The strip's `overflow: hidden` is two rules**, one per selector, for `stylesheetRule`.
    `FakeResizeObserver.resizeObserved()`, new, tells observers that read their entries.
- **`layoutKeys.ts`'s shape (W07.T6, 2026-12-23), for W07.T5.b.** `LayoutKeysDeps` holds the
  dock's `api`, the `controller` (`run`), the `strips` (the hand-off's), the `lock` (`ViewLock`)
  and the `announcer` (`announce`). `Dock` installs `watchLayoutKeys` in every dock document. Each
  chord is a `LayoutChord`: given the deps and a document, it gives `pressed(event)`, whether it
  takes the press, and `stop()`. The chords hear a press in `CHORDS`' order until one takes it,
  which the setup then stops in the capture phase. The move's chord stands before the resize's.
- **Deviations in W07.T6, as built (2026-12-23).**
  - **The words** (lean, 2026-12-23), upper case in the move's ruled forms: `TEST PATTERN WIDTH 53 %`,
    then `· AT LIMIT`, `· NO SPLIT` or `· DRAG TO RESIZE` where nothing moved, each of three words
    or fewer (the UX review; `DRAG TO RESIZE` for `OUT OF REACH`, the validation val-w07-t6), for
    Design note 12's ": at its limit". The group is named by its shown
    tab. The chord speaks them through the announcer, and a held chord's repeat says nothing new.
  - **Out of reach** (the review): no group's `setSize` reaches a neighbour that holds branches
    alone, and the focused group's one call goes to the split's last views, so in a split of three
    or more that edge moves nothing (`edgeInReach`). In a split of two the one call stands. A split
    whose other children are all hidden is passed over for the one around it.
  - **Under the lock** the chord takes the press and speaks `VIEW_LOCKED_REFUSAL_SPOKEN`, W07.T4's
    spoken form (val-w07-t1; on the stack, 2026-12-23). `run` drops the command too.
  - **`resize.ts`** also exports `axisOf`, `splitAcross`, `edgeInReach`, `gridHolding`, `shareOf`
    and `resizeWords`; `ResizeGroupCommand` is in `dockCommands.ts`. The step is the group's own
    document's rem, `rootRemPx(doc)` (`lib/useElementSize.ts`), and the cut Dockview's minimums.
  - **For W07.T7** (the UX review): "The dock's look" says the live region speaks of nothing but
    `HIDDEN` and `SHOWN`; the resize's outcome and the refusal now speak, and T7's drafts list them
    with their reasons. `HEIGHT` is also the guide's word for a distance above the ground and for
    `GALACTIC` +z (the `ELEVATION` row): T7 amends that row or names the panel's another way.
- **Deviations in W07.T4, as built (2026-12-23).**
  - **`tabMenuItems({ api, panel }, lock)`** takes a `TabMenuTarget` and gives `DockMenuItem`s in the
    order built, `POP OUT`, `DOCK BACK`, `HIDE`, `HIDE`'s key `DELETE` (`HIDE_KEY`). W07.T5.b adds
    `MOVE` there. Its tests stand in `dock/tabMenu.test.tsx`, as W04.T2's record has it.
  - **`DockFrameContext` gains `announcer`** (`Pick<DockAnnouncer, "announce">`), through which a
    locked tab's `contextmenu` speaks `VIEW_LOCKED_REFUSAL_SPOKEN`, added beside the shown
    `VIEW_LOCKED_REFUSAL` (the UX ruling val-w07-t1). The menu is named by its tab's title.
  - **A menu open as the lock comes closes,** and stays closed after, the focus in it going back to
    its tab, as Escape gives it back (main's finding); each item still reads the lock as it is
    chosen. Dockview's
    `.dock-theme .dv-context-menu*` rules and `--dv-context-menu-background-color` are gone; the
    theme's and the strokes' tests read `.dock-menu`.
  - **The items' order** is the guide's and the brainstorm's ("Pop Out, Dock Back and Hide"), not
    Design note 10's list: in the check by hand Enter alone pops one tab of several out. Since
    W07.T5.b put `MOVE` before `HIDE`, ↓ then Enter chooses `MOVE` on a main-grid tab (`DOCK BACK`
    in a popout), as W07.T7 corrects this record; `MOVE`'s place is for its UX review.
  - **The menu** is bound to the tab element of the panel's group of the moment, since Dockview makes
    one for each group; a primary press on the tab closes it, a second `contextmenu` opens it afresh
    on its first item, and its items are read as it opens. The menu's `HIDE` gives the focus to the
    next tab, else the one before, as Delete does. Tests beyond the plan's are in `DockTab.test.tsx`
    (the focus back on Escape, the move, the popout, the press, a second opening, `HIDE`'s focus)
    and `tabMenu.test.tsx` (the focus after `DOCK BACK` of one tab of several).
- **Ruled 2026-12-11 (val-w07-t1, the UX decision agent): the lock's refusal in two forms.** Shown
  (`VIEW_LOCKED_REFUSAL`): `VIEW LOCKED: clear View > Lock View to change the layout`. Spoken
  (`VIEW_LOCKED_REFUSAL_SPOKEN`): `VIEW LOCKED: clear Lock View in the View menu to change the layout`,
  so that no `>` is read aloud. The announcer speaks the second: W07.T4's tab, W07.T5.b's Ctrl+M and
  W07.T6's chord under the lock (Design note 11).
- **W07.T4, the validation's fixes (2026-12-23, val-stack-2).**
  - **A tab's menu is heard in each dock document** (`dock/tabMenus.ts`: `createTabMenuOpeners`, a
    dock document setup, one `contextmenu` listener there): it finds the tab at the event by the
    panel ID its part carries (`data-tab-panel`) and calls that panel's opener, which `DockTab`
    registers. A listener bound to the tab element missed every one Dockview builds at a move between
    groups, a pop out or a dock back. `DockFrameContext` gains `tabMenus`. A test's dock opens the
    main document as `main.tsx` does, for the listener to hear it.
  - **`DockMenu` closes as the focus leaves it** by any way (F6, Shift+F6, Ctrl+], Ctrl+[, a press),
    and at its anchor's press unless `anchorToggles`, which `<n> TABS` sets (W07.T3's part).
    `<n> TABS` going with its list open gives the focus to its group's shown tab.
  - **The second validation's fix (val-stack-3):** a `focusout` with no `relatedTarget` is left to
    the window's `blur`, which Chromium sends after it and which gives the focus back to the anchor;
    a press on what takes no focus has closed the menu at its `pointerdown`. `test/windowBlur.ts`
    sends a window's blur in Chromium's order.
  - **The third validation's fixes (val-stack-3):** `dockKeys.ts` gains `handFocusOn(api, item,
leave)`, which runs `leave` and gives the focus it drops to `focusHeirOf(api, item)`'s tab, read
    before: the next tab, else the one before, else the shown tab of the next group in its document,
    in F6's order (`groupsInOrder`), else of the one before. A focus `leave` doesn't drop stays.
    `dockBack` runs its moves through it, for the menu's `DOCK BACK` and the header's alike: Chromium
    gives the focus of a tab leaving its page to nothing, and the popout keeps the window's focus. A
    whole popout's window closes as before. The menu's `HIDE` runs through it too, so that a lone
    tab's gives the focus to the group beside; Delete, Dockview's own, still gives it to a tab of the
    same group alone. `DockTab` keeps its open menu in a ref, which the lock's watcher reads, to focus
    the anchor outside a render. `test/popoutWindows.ts` gains `focusIn`.

- **Deviations in W07.T5.b, as built (2026-12-23).**
  - **`moveWords(state, panelTitle)`** gives `MoveWords` (`head`, `place`, `reason`), which
    `joinMoveWords` joins. `BELOW`'s reason reads `INTO NOT AVAILABLE: its tab strip is full`, or
    `INTO NOT AVAILABLE: it holds TEST PATTERN`, after the guide's `AUTO NOT AVAILABLE` (the UX
    review).
  - **For W07.T7, the outcomes drafted:** `TEST PATTERN MOVED: right of LIST TEST`, `POPPED OUT`
    once the window has opened, `NOT POPPED OUT: its window did not open`,
    `NOT MOVED: its target is gone`, `MOVE CANCELLED` with `: the layout changed` or
    `: the view is locked`, and `MOVE NOT AVAILABLE: no group to take LIST TEST`.
  - **`DockController.movePanel(command): Promise<boolean>`**, public: the move's answer, a pop out
    once its window has opened (W07.T1's should-fix); `run`'s `move-panel` calls it. W07.T5.c
    raises the main window from it.
  - **`dock/moveSession.ts`:** `createMoveSession()`, made once in `Dock`, gives the one
    `MoveSession` (`state`, `start`, `attach(MoveDeps)`, `hear`) that the chord, `MOVE` and
    `MovePreview` share. `LayoutKeysDeps` gains `move`.
  - **For W07.T6:** `MoveDeps.controller` is `Pick<DockController, "movePanel">`, while
    `LayoutKeysDeps.controller` stays `run`'s; `LayoutKeysDeps.strips` has no reader yet, the move
    taking the same strips through `attach`.
  - **Leans:** a held Ctrl+M starts one move, and its repeat does nothing during one; a modifier
    alone ends none; any other key ends it and goes on to its own handler.
  - **`MOVE` in W07.T4's menu:** `tabMenuItems` offers it before `HIDE`, its keys `MoveKeys`
    (`CTRL+M`, or `⌃M` read `Control+M` on macOS), where `offeredMove(api)` gives the dock's move,
    which `MoveSession.attach` registers by `api.id` (each tab has its own `DockviewApi`);
    `MoveDeps` gains `platform`, which `Dock` takes. The UX review suggested showing `MOVE`
    unavailable, with its reason, where it has no target, which ruling 6 of val-stack-3 took and
    the third validation's fixes built.
  - **For W07.T7, the look:** the preview's words stand centred in its box on the refusal's plate,
    one rule for both, its outline `0.125rem`, the count in B612 Mono; the moving tab's dashed
    outline stands at `-0.3125rem`, inside the focus ring.
  - **Tests:** MOVE's key test is in `dock/tabMenu.test.tsx`, the ends and outcomes in
    `dock/moveSession.test.tsx`; the acceptance also runs `components/ControlGlyph.test.tsx`.
  - **Not run yet:** the checks by hand on the development machine: X11, Orca, and
    `setxkbmap de`, `ru` and `fr` (`owner-checks.md`).
- **Deviations in W07.T5.c, as built (2026-12-23).**
  - **`raiseMainWindow` is the bridge's** (`DockBridge` gains it, beside `raisePopout`), not a
    `DockControllerOptions` member: the controller calls it after a group move whose panel left a
    popout for the main window. `fakeDock` counts it (`mainRaises`).
  - **Main's handler** takes `DockHandlerDeps.mainWindow` (`RaisedWindow`) and raises it by
    `raiseWindow`, as a second launch does, on `DOCK_CHANNELS.raiseMain`
    (`hyperion:dock:raise-main`).
  - **Not run yet:** the check by hand on the development machine (`owner-checks.md`).
- **Deviations in W07.T7, as built (2026-12-23).**
  - **`PAGE_CHORDS`** gains `Ctrl+M` and `Ctrl+Shift+Left`, `Right`, `Up` and `Down`. "binds none
    of the page's chords" meets them on each platform's template; "counts the keyboard path's chords
    among the page's", added, holds them in the list.
  - **The guide's drafts** stand where Design note 13 places them, with lane menus' notes from the
    W07.T3 and T4 reviews: a `DELETE` Key row (for the owner), Shift+F10 and the menu key in the key
    table, and `<n> TABS` in "A popout's status line". `styles.css`'s rules for Dockview's strip
    scrollbar and overflow dropdown, which match nothing since W07.T3, go; `theme.test.ts` reads the
    drop's timing alone.
  - **Where a record and the code differ, the guide follows the code:** the tab's menu's order is
    `POP OUT`, `DOCK BACK`, `MOVE`, `HIDE` (W07.T4, T5.b); Escape, Tab and the blur give the focus
    back, while the focus leaving a dock menu any other way, a press outside among them, leaves it
    there (Design note 10, amended as the validation val-w07-t6 ruled).
- **Ruled 2026-12-23 (the UX review agent, on W07.T7's guide drafts): accepted with amendments,
  every one taken.**
  - Colour's drawn characters gain `⌃`. The key table's prose names Ctrl+M's M key on another
    script's layout and Ctrl with Shift for the resize (a must-fix).
  - The clipped strip names every case Design note 9 lists. The tab's menu gives `MOVE` and `HIDE`
    their keys and closes as the focus leaves it. `<n> TABS` is a draft, in the tab's menu's keys,
    Escape back to it.
  - The full group: its definition, a plate of its own (a panel's border, not its `--surface-1`),
    the dock's own edge refused, and the shown panel's minimum below it. The move: its steps, the
    `POP OUT` preview's words over the panel's own group, and the moving tab's outline.
  - The resize states its unreachable edge, `DRAG TO RESIZE`, needing the owner's confirmation (a
    must-fix). The live region speaks in the focused window, else the main one, of the shown
    panel's share. Every row is marked a draft; `MOVE CANCELLED` names a press and the blur; the
    refusal is shown in the layout bar; `CTRL` is Linux's and Windows' Control.
  - Not taken then: `MOVE` held back with its reason where no group can take the panel, which
    W07.T5.b's third validation's fixes built (ruling 6). Lane menus' two questions, ruled
    (val-stack-3, 2026-12-23, rulings 4 and 5): the lock's refusal at a right-clicked tab stays
    spoken only, `VIEW LOCKED` already standing in that window, and Delete does nothing inside the
    open tab menu, being the tab's own key, as `CTRL+M` is.
- **The validation's fixes in W07.T5.b (val-stack-3, 2026-12-23).** `dock/groupFocus.ts` finds a
  group by a node (`focusedGroupIn`, `groupHolds`, `contentHolds`), counting a panel rendered
  `"always"`'s content, which Dockview keeps in a `div.dv-render-overlay` beside the grid, so a GPU
  panel's included. The move's and the resize's chords, `dockKeys`' F6 and Ctrl+], and the full
  strip's refusal use it; a later lookup by node should too, not `group.element.contains`.
- **The second validation's fix in W07.T5.b (val-stack-3, 2026-12-23).** A held Enter or Escape acts
  once in a move: its repeats, the menu's held Enter that chose `MOVE` among them, do nothing. A
  held arrow steps on, and a held Ctrl+M still does nothing during a move.
- **The third validation's fixes in W07.T5.b (val-stack-3, 2026-12-23).** `MOVE` with no group to
  take the panel keeps its place, held back, reading `NOT AVAILABLE: no group to take <PANEL>`
  (ruling 6): a later item held back takes `DockMenuItem.heldBack`. A move into another window
  leaves the window it left focused on a tab there (`handFocusOn`).
- **A failed pop out is shown (val-stack-3, 2026-12-23).** `popOut` tells `watchPopoutFailures`,
  by the dock's `api.id`, of a window that did not open, whatever asked; the controller states
  `<PANEL> NOT POPPED OUT: its window did not open` in the layout bar, and the dock's announcer says
  it only in a popout with the focus, where the bar can't be heard. The move says nothing.
- **No move leaves a popout holding its origin (val-last, 2026-12-23).** Note 4's group of one,
  carried into the popout it came from, has its tabs moved into a fresh group by plan 03's
  `keepOriginsOut` within the move: the move's words are said once, and its tab keeps the focus.
