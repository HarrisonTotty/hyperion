# Plan W06: Station layouts, import and export, and the guide

- **Milestone:** none: step 6 of the brainstorm's
  [Suggested order of attack](../../brainstorming/startup-and-main-window.md#suggested-order-of-attack).
- **Depends on:** [W02](02-the-dock.md) as built; [W03](03-popouts-and-the-panel-contract.md) and
  [W04](04-lock-view.md) as built, for the popouts' clamp and the lock; through them
  [W01](01-electron-groundwork.md)'s menu template and profile store.
- **Brainstorm sections covered** (in
  [the brainstorm](../../brainstorming/startup-and-main-window.md)): "Layouts: saving, restoring
  and presets", with "The previous layout"; the File and View rows of "The application menu" and
  its Station Layouts bullet; the station title under "The main window"; the presets in "Who owns
  what"; the wholesale row of "Lock View"; the last item of "The guide's revisions"; Decisions 6, 9
  and 10.

## Goal

When this plan is done, View > Station Layouts lists the built-in `DEFAULT` and the profile's own
presets as radio items, then Save Layout As…, Delete Layout…, Reset to Default and Restore
Previous Layout. Applying a preset replaces the whole layout, popouts included, each clamped onto a
connected display, and the station title reads its name until the arrangement changes, then
`CUSTOM`. Each wholesale change keeps the layout it replaces, one deep. File > Import Layout… and
Export Layout… read and write the saved layout's own file. Naming and deleting a preset take their
further step in a bar under the header strip, not a modal dialog. The guide has drafts of the
menu's labels and accelerators and of the rules that keep the menu's, the dock's, the panels' and
the OS's keys apart.

## Scope and non-goals

- In scope: W06's items in the [README's scope by plan](README.md#scope-by-plan), with the
  accelerators of every plan's menu items and the guide's drafts for all of them.
- Not here: the station presets (helm, navigation, science), which arrive with their panels; the
  popouts' clamp (W03) and the lock's own rows (W04), which this plan reads; keeping a crew's
  layouts in step across clients; any layout undo but the previous layout (Decision 10).
- Not used: Dockview's `layoutHistory` (Decision 10, and commercial in 8.11.1) and `fromJSON`'s
  `reuseExistingPanels` (Design note 5).

## Provides

```ts
// apps/hyperion/src/preload/api.ts (W02's types, extended)
interface SavedPreset { readonly name: string; readonly layout: PresetLayout } // W06.T1.a
type PresetLayout = Pick<SavedLayout, "dockview" | "hiddenPlaces">; // W06.T1.a
interface PresetEntry { readonly name: string; readonly builtIn: boolean } // W06.T1.a
interface SavedLayout {
  /* … W02's members, `activePreset` among them, and W04's */
  readonly basePreset: string | null; // W06.T3; Design note 8
  readonly previous: Omit<SavedLayout, "previous"> | null; // W06.T3; one deep (Design note 7)
}
interface DockReport {
  /* … W02's, W03's and W04's members */
  readonly presets: ReadonlyArray<PresetEntry>; // W06.T4
  readonly activePreset: string | null; // null while the title reads CUSTOM
  readonly hasPrevious: boolean;
}
type MenuCommand = /* W02's, W03's and W04's members */
  | { readonly kind: "apply-preset"; readonly name: string }
  | { readonly kind: "reset-layout" | "restore-previous" } // W06.T4
  | { readonly kind: "save-preset" | "delete-preset" } // W06.T5: each opens the layout bar
  | { readonly kind: "import-layout" | "export-layout" }; // W06.T6
type PresetsWrite = { kind: "written" } | { kind: "failed"; reason: string };
type LayoutImport =
  | { kind: "imported"; fileName: string; layout: SavedLayout; leftOut: number }
  | { kind: "refused"; fileName: string; reason: string }
  | { kind: "canceled" };
type LayoutExport =
  | { kind: "exported"; fileName: string }
  | { kind: "failed"; reason: string }
  | { kind: "canceled" };
// readMenuCommand (W02's, src/preload/dockApi.ts) hands on the seven kinds (W06.T4, T5, T6)
// DockApi (src/preload/dockApi.ts) gains one invoke each:
loadPresets(): Promise<ReadonlyArray<SavedPreset>>; // W06.T2
writePresets(presets: ReadonlyArray<SavedPreset>): Promise<PresetsWrite>; // W06.T2
importLayout(): Promise<LayoutImport>; // W06.T6
exportLayout(layout: SavedLayout): Promise<LayoutExport>; // W06.T6

// apps/hyperion/src/main/profileStore.ts (W01's ProfileStore, extended; W06.T2)
type ProfileFile = "settings.json" | "presets.json"; // `layout.json` stays updateLayout's alone
writeNow(file: ProfileFile, value: unknown): PresetsWrite; // atomic, at once, with its outcome
keepAside(file: ProfileFile): void; // renamed `<file>.invalid`, over an older one
// apps/hyperion/src/main/dock/presets.ts (W06.T2); handlers in W02's dockIpc.ts
export const PRESETS_FILE = "presets.json";
export interface ParsedPresets {
  readonly presets: ReadonlyArray<SavedPreset>;
  readonly dropped: ReadonlyArray<string>; // a dropped preset's name, or `#<index>`, for the log
}
export function parsePresets(value: unknown, context: LayoutContext): ParsedPresets | null;
export function presetsFileText(presets: ReadonlyArray<SavedPreset>): string;
// apps/hyperion/src/main/dock/layoutFiles.ts (W06.T6)
export function readLayoutFile(name: string, bytes: Uint8Array, context: LayoutContext)
  : LayoutImport; // at most 1 MiB, then `JSON.parse` and `parseSavedLayout`
export function layoutFileText(layout: SavedLayout): string; // `previous` written as null
export function layoutFileName(title: string): string; // "HELM 2" -> "helm-2.json"
// apps/hyperion/src/main/menu/stationLayouts.ts (W06.T4, T5, T6) and accelerators.ts (W06.T7)
export function stationLayoutsMenu(dock: DockReport | null, locked: boolean): readonly MenuEntry[];
export function layoutFileItems(dock: DockReport | null, locked: boolean): readonly MenuEntry[];
export const PAGE_CHORDS: ReadonlyArray<string>; // the page's chords, which no accelerator takes

// apps/hyperion/src/renderer/src/dock/presetNames.ts (W06.T1.a): a leaf, importing nothing
export const CUSTOM_TITLE = "CUSTOM"; // moved from W02's presets.ts, which re-exports it
export const BUILT_IN_PRESET_NAMES: ReadonlyArray<string>; // ["DEFAULT"], the built-ins' order
export const PRESET_NAME_MAX_CHARS = 24;
export function isPresetName(text: string): boolean; // the name rule, for the preload and main
// apps/hyperion/src/renderer/src/dock/presets.ts (W02's DEFAULT_PRESET; W06.T1.a)
export const MAX_USER_PRESETS = 16;
export interface BuiltInPreset {
  readonly name: string;
  layout(available: ReadonlyArray<PanelId>, newId: () => string): PresetLayout;
}
export const BUILT_IN_PRESETS: ReadonlyArray<BuiltInPreset>; // DEFAULT: W02's defaultLayout
export type PresetNameEntry =
  | { kind: "new" | "replaces"; name: string }
  | { kind: "empty" } // enters nothing (Design note 10)
  | { kind: "rejected"; reason: string };
export function presetNameEntry(text: string, user: ReadonlyArray<SavedPreset>): PresetNameEntry;
export function menuPresets(user: ReadonlyArray<SavedPreset>): ReadonlyArray<PresetEntry>;
// dock/groupIds.ts (W06.T1.b): every group ID replaced, every reference kept (Design note 5)
export function freshGroupIds(layout: PresetLayout, newId: () => string): PresetLayout;
// dock/arrangement.ts: W02's sameArrangement, extended to the popouts' windows (W06.T1.b)
// apps/hyperion/src/renderer/src/dock/wholesale.ts (W06.T3)
// WholesaleTarget: { kind: "preset"; name } | { kind: "reset" | "restore-previous" }
//   | { kind: "import"; layout: SavedLayout }; WholesaleOutcome: applied, or failed with a reason
export function createWholesale(
  controller: DockController,
  dock: Pick<DockviewApi, "popoutRestorationPromise">,
): (target: WholesaleTarget) => Promise<WholesaleOutcome>;
// apps/hyperion/src/renderer/src/mainWindow/LayoutBar.tsx (W06.T5)
// LayoutBarContent: { kind: "save" | "delete" } | { kind: "result"; text }
export function LayoutBar(props: LayoutBarProps): JSX.Element | null; // null while closed
```

## Consumes

- **W01:** `menuTemplate`, `MenuState`, `MenuEntry` and `electronTemplate` (`src/main/menu/`);
  `ProfileStore` and `ProfileFile` (`profileStore.ts`); the main `BrowserWindow` from
  `openMainWindow`; `HeaderStrip`'s `title` and `MainWindow`.
- **W02:** `SavedLayout` (`dockview`, `hiddenPlaces`, `activePreset`), `DockviewLayoutJson`,
  `PanelId` and `PanelPlace`; `parseSavedLayout` with `parseDockview`, `parseHiddenPlaces`, their
  `dropped` (the panel IDs left out) and `LayoutContext`; `defaultLayout(available, newId)`;
  `DockController`'s `restore(layout): "restored" | "defaulted"`, `saved(): SavedLayout`, `run`,
  `flush` and `station`; `DEFAULT_PRESET`, `CUSTOM_TITLE` (which W06.T1.a moves to
  `presetNames.ts`) and `sameArrangement`, with its Design note 7 on the station title;
  `tsconfig.node.json`'s list of renderer files (W02.T1); `DockReport`, `MenuCommand`,
  `parseDockReport`, `registerDockHandlers` and `sendMenuCommand`; the `command` action and radio
  items of `MenuEntry`; `watchDockKeys` matching `key` with Ctrl alone and skipping text entry,
  with its tests in `dock/dockKeys.test.tsx` (W02.T5, its Design note 2); the test helpers
  `dockFixture.ts` and `fakeDock.ts`, and `dock/dockController.test.tsx`.
- **W03:** `PopoutWindows` (`src/main/popouts.ts`) and the clamp of its Design note 4, which Pop
  Out, the tear-out, a restore and a preset all open through; `MenuState.focusedWindow`
  (`FocusedWindow`); the zoom items of its Design note 14, whose accelerators W06.T7 settles.
- **W04:** `MenuState.locked`; `lockRefuses` (`dock/viewLock.ts`); `SavedLayout.locked`; its Design
  note 12, that `restore` ignores the lock, so a wholesale change keeps the client's.

## Design notes

1. **Presets live in `presets.json`**, in the profile's `userData` beside `layout.json`, so each
   profile has its own ("Profiles"). The file is separate because `layout.json` is rewritten on
   every debounced change, and a fault in one file must not take the other. It holds
   `{ "version": 1, "presets": [{ "name", "layout" }] }`. Main reads it at `ready` and writes it
   whole on each save or delete. W06 adds two operations to W01's store: `writeNow`, since Save
   Layout As… shows whether the write succeeded, which the debounced `write` can't answer; and
   `keepAside`. A file that fails to parse is renamed `presets.json.invalid` at once, with a line in
   the log, and the profile starts with no presets. `presets.json` is written only on a save, so
   the next save would otherwise overwrite every preset a newer client wrote, unseen. W06 writes
   no `layout.json` of its own: `previous` and `basePreset` reach it in W02's save, through
   W01's `updateLayout`, and none of the store's file operations can name it.
2. **A preset holds the arrangement:** Dockview's part, with each popout's box, and the hidden
   panels' places. It holds no lock (Decision 6), no interface scale (Decision 9), no previous
   layout and no active preset, and the main window's bounds are W01's `mainWindow`, outside the
   `SavedLayout`. They belong to the machine, so applying or importing a station never moves the
   main window. Which monitor shows which panel is part of a station, so the popouts' boxes go with
   it, clamped as they open.
3. **Names** are the station titles they become, so they are upper case: letters `A`–`Z`, digits,
   spaces and hyphens, 1 to 24 characters once trimmed and their spaces collapsed, upper-cased as
   they are typed. Names are unique, and `CUSTOM` and the built-ins' names are refused. A profile
   keeps at most 16 presets, so the submenu and the layout bar stay one short list at 1280×720.
   An emptied name is no name and no refusal (`empty`, note 10). The rule (`isPresetName`),
   `CUSTOM_TITLE` and the built-ins' names live in `dock/presetNames.ts`, a leaf that imports
   nothing and holds no DOM or React types, since main and the client preload import it, as
   `stillsApi.ts` imports `stillAnswers.ts`. It is listed in `tsconfig.node.json`'s `include`,
   as `catalogue.ts` is. Importing `presets.ts` instead would pull `defaultLayout.ts` into the
   node project, which `tsc -b` refuses (TS6307). Only the client preload imports it, never the
   smoke entry, so the two preload entries share no chunk the sandboxed preload can't `require`.
4. **Built-ins.** `BUILT_IN_PRESETS` is a constant, as the registry is. Each builds its layout from
   the panels available in this build and a source of fresh IDs: `DEFAULT` is W02's
   `defaultLayout(available, newId)` with no hidden places, and Reset to Default applies it. A
   built-in is never written, replaced or deleted. The station presets join the list with their
   panels, and a test holds each built-in to the catalogue's panels. A user's preset or an imported
   layout that names a panel not built is parsed as a restored layout is (`parseDockview`,
   `parseHiddenPlaces`): the unknown IDs are dropped, and a preset left empty applies the empty
   dock.
5. **A wholesale change** (a preset, Reset to Default, Import Layout or Restore Previous Layout)
   runs in the renderer, one at a time:
   1. It awaits `popoutRestorationPromise`. Dockview restores popouts on staggered timers, and a
      `fromJSON` cancels those still pending, so a snapshot taken mid-restore would lose them.
   2. It snapshots the layout with W02's `saved`.
   3. It gives the target fresh group IDs (`freshGroupIds`): every group ID in `dockview`, in its
      `popoutGroups` and their nested grids, and in the hidden places, each reference with it.
      Two reasons. Dockview reopens a popout as `${this.id}-${groupId}`, the ID taken from
      `overridePopoutGroup`, so re-applying the current preset, a second Restore Previous Layout
      or the snapshot after a failure would reuse the name of a window that `clear()` is still
      closing. And W02's places rely on group IDs never being reused (its Design note 6).
      `sameArrangement` ignores the IDs, so nothing else sees the change.
   4. It loads the target through `restore`, W02's one wholesale path, with the target's active
      and base presets, awaits the popouts again, keeps the snapshot as the previous layout
      (note 7), and calls `flush`.

   A panel's state lives in its store, and a GPU panel survives a close and an open (W05), so
   `reuseExistingPanels` isn't needed. `fromJSON` reopens each popout by `addPopoutGroup` at its
   saved box, so W03's clamp takes it onto a connected display. A popout that fails to open docks
   its groups into the main grid (8.11.1's `handleBlockedPopout`).

6. **A failed apply.** `fromJSON` throws on a layout it can't build: before touching the dock for a
   fault in the root's shape, and after emptying it for any later fault (8.11.1's `_doFromJSON`).
   W02's `restore` then applies the default layout and answers `defaulted`, and the change
   restores the snapshot in its place, under fresh IDs too, keeps the previous layout as it was,
   and states `LAYOUT NOT APPLIED: <why>` in the layout bar. Every target has passed the parser,
   so this guards only against Dockview's own checks.
7. **The previous layout** is `SavedLayout.previous`: all of the layout a change replaced, without
   its own `previous`, so it is one deep; the parser drops a nested one, and a version-1 file
   without `previous` or `basePreset` reads both as none. Restore Previous Layout is a wholesale
   change too, so a second one goes back. It puts back the arrangement, the hidden places and the
   active and base presets; the lock stands (W04's note 12). A change whose target has the current
   arrangement still applies, so moved popouts go back, but keeps the previous layout as it was.
   Otherwise a second Reset to Default would discard the custom layout that the first one kept.
8. **The title, `CUSTOM` and the base preset.** W02 sets `activePreset` to null, `CUSTOM`, at the
   first difference from the arrangement read back after a preset's load, and compares the main
   grid alone (its Design note 7). W06 extends `sameArrangement` to the popouts: the groups each
   popout window holds, their tab order and its nested grid's splits, but not its box, which
   follows the displays and the clamp. After every load, the startup's restore included, the
   comparison waits for `popoutRestorationPromise` and only then reads its baseline, so a popout
   still opening is no difference. The title is the active preset's name, `DEFAULT` or the
   user's, through the controller's `station`. The base preset is the preset last applied or
   saved, or the one an imported file names (note 11), and it outlives `CUSTOM` and the preset's
   deletion. Save Layout As… offers its name unless it is a built-in's, so saving over the station
   one started from takes one `Enter`.
9. **The submenu**, in W01's `MenuEntry` with W02's `command` actions. The built-ins come in their
   own order, then the user's presets alphabetically, all adjacent: Electron's radio item clears
   "all adjacent items in the same menu", so they form one group. Then a separator, Save Layout As…
   and Delete Layout…, a separator, and Reset to Default and Restore Previous Layout. The active
   preset is checked, and none is while the title reads `CUSTOM`. W02's controller sends only a
   report that differs from the last, but each of this plan's commands sends one, so a radio item
   its click checked but the dock refused is put right in one round trip. The preload hands on a
   command only as W02's `readMenuCommand` accepts it (W02's Design note 13), so each task that
   adds kinds extends it: a known kind, and `apply-preset`'s `name` a string within the name rule
   (`presetNames.ts`'s `isPresetName`). Before the first report the submenu is disabled. Delete
   Layout… is disabled while the user has no preset, and Restore Previous Layout while none is
   kept. Under the lock (`MenuState.locked`) the presets, Reset to Default, Restore Previous Layout
   and File > Import Layout… are disabled and refused (`lockRefuses`). Save Layout As…, Delete
   Layout… and Export Layout… stay offered: they change no arrangement. Saving retitles the
   station, and deleting the active preset makes it `CUSTOM`, but no panel moves.
10. **The layout bar, in place of a dialog.** The guide allows no modal dialog short of an
    `ARM`/`EXECUTE` decision ("Never"). Save Layout As… and Delete Layout… open a bar under the
    main window's header strip. The dock gives up its height, the panels keep running, and the
    focus isn't trapped. Main raises the main window before sending either command, since a
    popout's menu or macOS's global menu can send it. The bar also states the outcomes of import,
    export and a failed apply, so this plan's feedback has one place. A later command replaces
    what it holds, and `Escape`, `CANCEL` or `CLOSE` closes it, returning the focus.
    - **Save:** `SAVE LAYOUT AS`, a `NAME` field showing its format (`A–Z 0–9 SPACE -, 1–24`),
      `SAVE` and `CANCEL`. `Enter` enters the name. `Escape`, and `Enter` in an emptied field
      (`isEmptyEntry`), enter nothing and are never refused, as the guide's data-entry rule asks:
      the bar closes. The name of one of the user's presets states `REPLACES <NAME>`, and the
      button reads `REPLACE`. A refusal stands under the field as
      `NAME REJECTED: <why, and what is valid>`. The button shows `PENDING` while main writes;
      then the bar closes and the title shows the name, or it states `LAYOUT NOT SAVED: <why>`.
    - **Delete:** `DELETE LAYOUT` with its consequence,
      `Deletes the layout from this profile; not undone`, a `DELETE <NAME>` button for each of the
      user's presets, and `CANCEL`. The menu item and the button are two separate acts, and a
      deletion is four actions deep (View, Station Layouts, Delete Layout…, `DELETE <NAME>`),
      within the guide's limit, where one `DELETE` under a list would make five. There is no
      hazard striping, which is `ARM`'s. Deleting the active preset leaves the layout titled
      `CUSTOM`, and Save Layout As… still offers the name (note 8), so a mistaken deletion is
      undone in one step.
11. **Import and export go through main and the OS's dialogs**, one invoke each, since the renderer
    has no file access. Main parents `showOpenDialog` or `showSaveDialog` on the focused popout,
    when `MenuState.focusedWindow` is of kind `popout` (its `name`, then `PopoutWindows.get`), and
    otherwise on the main window. On macOS that is a sheet on the window the item was chosen from,
    and elsewhere a dialog modal to that window alone; every other window keeps running. The OS's
    chooser is the only way to pick a file, so the guide's "Never" gains it as a named exception (a
    draft). The filter is JSON, the default name is `layoutFileName` of the title, and Linux takes
    `showOverwriteConfirmation`. The handlers take only the main window's top frame (`isOwnPage`)
    and parse every argument from `unknown`.
    - **Import** reads at most 1 MiB as UTF-8, then `JSON.parse`. A file with no `dockview` member
      is refused: `parseSavedLayout` would read it as the default layout, as it does W01's file,
      but an import of nothing is a mistake to report. The rest goes through `parseSavedLayout`,
      restore's own parser, so a file passes exactly what a restored layout does. `leftOut` is the
      count of the panel IDs the parsers answer as `dropped` (W02's). The file's lock and previous
      layout are ignored, and W01's `mainWindow` is not read (note 2). The base preset becomes the
      file's `activePreset`, else its `basePreset`, else none, and the title reads `CUSTOM`. The
      bar states `LAYOUT NOT IMPORTED: <file> <why>`, or
      `LAYOUT IMPORTED: <file>, <n> PANELS NOT IN THIS BUILD LEFT OUT`; a clean import shows only
      in the layout.
    - **Export** writes the `SavedLayout`, its `basePreset` included, with `previous` as null and
      without W01's `mainWindow`, so any profile reads it. The handler writes the chosen path
      itself, atomically, never through the profile store. The bar states `LAYOUT EXPORTED: <file>`
      or `LAYOUT NOT EXPORTED: <why>`.
12. **Accelerators, a draft for the guide.** Every accelerator holds `CmdOrCtrl` (⌘ on macOS, Ctrl
    elsewhere), or is the full-screen role's F11 on Windows and Linux. None is a bare key, and none
    is F1 to F10. HYPERION's own items take exactly `CmdOrCtrl+,` (Settings…, W01's),
    `CmdOrCtrl+W` (Close Window, W03's), and `CmdOrCtrl+0`, `CmdOrCtrl+=` and `CmdOrCtrl+-`
    (Actual Size, Zoom In and Zoom Out, W03's, kept). Electron maps `=` and `Plus` to the same
    key, `VKEY_OEM_PLUS`, so `=` loses nothing and keeps macOS's unshifted ⌘=. Roles keep their
    own accelerators. Lock View, the panels, Station Layouts and the layout files take none: they
    are seldom used, each chord would be a future clash with a panel's keys, and the menu is
    reached from the keyboard on every platform. W02's focus command takes no key until the real
    panels, and ⌘1 to ⌘9 (Ctrl+1 to Ctrl+9) are left free for it.
    - **The page's keys never meet the menu's.** The panels' single keys take no modifier
      (`useDisplayKeys`, `viewKeyAction`, `viewDisplayKey`). `VIEW`'s rate chord is `CmdOrCtrl`
      with ↑ or ↓, on its focused canvas alone. The dock's tab keys match `key` `]` and `[` with
      Ctrl alone, no Alt, Meta or Shift, on every platform, and leave a press in a text field
      alone (`isTextEntry`); they never match `code`. Electron's accelerators match virtual keys,
      so the two could meet only where a key the menu names (W, comma, 0, = or −) typed `]` or `[`
      unshifted, which no common layout does. Matching `code` would meet: on German QWERTZ the
      `+` key stands at `BracketRight`, so Ctrl with it would be both Zoom In and the next tab.
      So it doesn't matter whether Electron hands a key to the page or to the menu first.
    - **W02.T5 builds the dock's side** of this rule in `watchDockKeys`, with its tests in
      `dock/dockKeys.test.tsx`. Where a layout types `[` or `]` with AltGr (Ctrl+Alt on Windows) or
      Option, the chord can't be made, and the tab strip's arrows and Enter switch tabs there
      (W02's Design note 2).
    - **Labels** follow the OS, in title case with `…` on an item that takes a further step; panel
      titles and preset names keep their upper case.
13. **The key conflicts, a draft for the guide.** Today's keys, audited:

    | Key                             | Bound by                                 | Meets                                    | Rule                                      |
    | ------------------------------- | ---------------------------------------- | ---------------------------------------- | ----------------------------------------- |
    | F1–F5                           | the development console's displays       | Windows' F1 for help                     | no menu item takes F1–F10                 |
    | F6, ⇧F6                         | the dock's group focus (W02)             | macOS's media keys: F6 needs Fn          | kept                                      |
    | `Ctrl+]`, `Ctrl+[`              | the dock's tabs (W02)                    | nothing: Ctrl, not ⌘, on macOS too       | `key` with Ctrl alone, never `code`       |
    | Ctrl with the `+` key           | Zoom In (`CmdOrCtrl+=`, `VKEY_OEM_PLUS`) | `BracketRight` on German QWERTZ          | Zoom In's alone: the dock matches `key`   |
    | `[` `]` typed with AltGr        | the dock's tabs; `VIEW`'s targets        | AltGr adds Alt (Ctrl+Alt on Windows)     | dock: the tab strip's keys; `VIEW`: a gap |
    | ⌘↑ ⌘↓, Ctrl+↑ Ctrl+↓            | `VIEW`'s rate, on its focused canvas     | a text field's own ⌘↑ ⌘↓, off the canvas | canvas only; in `PAGE_CHORDS`             |
    | `0` `=` `+` `-` `[` `]`, digits | `VIEW`'s single keys                     | the scale's three `CmdOrCtrl` items      | apart by the modifier, as built           |
    | ⌘1–⌘9, Ctrl+1–Ctrl+9            | nothing yet                              | none                                     | left for the focus command                |
    | Ctrl+Shift+arrows               | Dockview's spatial focus (commercial)    | word selection in a text field           | not bound                                 |
    | Alt (Windows, Linux)            | a popout's hidden menu bar               | no panel's key today                     | panels bind no Alt chord                  |
    | ⌘M, window cycling              | macOS                                    | no Window menu                           | checked by hand (Risks)                   |

## Tasks

### W06.T1 Preset names, the built-ins, fresh group IDs and the arrangement across windows

Two subtasks, both pure.

- **W06.T1.a Preset names and the built-ins.** Size S. `SavedPreset`, `PresetLayout` and
  `PresetEntry` in `api.ts`; `dock/presetNames.ts`, with `CUSTOM_TITLE` moved there and
  re-exported by `presets.ts`, added to `tsconfig.node.json`'s `include`; `dock/presets.ts`'s
  additions (Design notes 3 and 4).
  - Tests: `dock/presetNames.test.ts`: "takes the built-ins' names as names", "refuses a
    lower-case letter, a character outside A–Z, digits, spaces and hyphens, and a 25th
    character". `dock/presets.test.ts`: "upper-cases and trims a typed name", "answers empty for
    an emptied name, not a refusal", "rejects CUSTOM and a built-in's name", "rejects a
    seventeenth preset", "names the preset a name replaces", "lists the built-ins first, then the
    user's alphabetically", "holds every built-in to the catalogue's panels", "names the
    built-ins as BUILT_IN_PRESET_NAMES does".
  - Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock` passes; `just ci`
    passes, its typecheck taking `presetNames.ts` in the node project.
  - **Built** (2026-12-10): see "Deviations in W06.T1.a, as built" under
    [Risks](#risks-and-open-points).
- **W06.T1.b Fresh group IDs and the arrangement across windows.** Size S. `dock/groupIds.ts`;
  `sameArrangement` extended to the popouts' windows (Design notes 5 and 8).
  - Tests: `dock/groupIds.test.ts`: "gives every group a new ID and keeps every reference to it",
    "renames a popout's groups and its reference group". `dock/arrangement.test.ts`: "tells a
    group moved into a popout", "tells a split moved within a popout", "ignores a popout's box".
  - Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock` passes; `just ci`
    passes.
  - **Built** (2026-12-11): see "Deviations in W06.T1.b, as built" under
    [Risks](#risks-and-open-points).

### W06.T2 The presets' file in the profile

Size M. `main/dock/presets.ts`, importing `presetNames.ts` alone of the renderer's files, for
`CUSTOM_TITLE` and the built-ins' names; `presets.json`, `writeNow` and `keepAside` in W01's
store; the `loadPresets` and `writePresets` handlers in `dockIpc.ts` with the sender check, and
their preload members; `PresetsWrite` in `api.ts` (Design notes 1, 2 and 4).

- Tests: `main/dock/presets.test.ts`: "reads back the file it writes", "drops a preset whose layout
  fails the layout parser", "drops a panel the build doesn't have", "refuses a file of another
  version", "drops a preset named CUSTOM or after a built-in", "names each preset it drops".
  `main/dock/dockIpc.test.ts`: "refuses a preset write from a frame other than the main window's",
  "keeps an invalid presets file aside and answers no presets". `main/profileStore.test.ts`:
  "answers failed when a write now cannot be made", "keeps a refused file aside as .invalid, over
  an older one".
- Accept: `pnpm --filter hyperion exec vitest run src/main` passes; `just ci` passes.
- **Built** (2026-12-10): see "Deviations in W06.T2, as built" under
  [Risks](#risks-and-open-points).

### W06.T3 The wholesale change, the previous layout and the station title

**Built** (2026-12-11): see "Deviations in W06.T3, as built" under
[Risks](#risks-and-open-points).

Size M. `dock/wholesale.ts`, on W02's `saved` and `restore`'s answer; `SavedLayout.previous` and
`basePreset`, read by `parseSavedLayout`, which checks `basePreset` with `presetNames.ts`'s
`isPresetName`; the title from the active preset (Design notes 5 to 8).
`dock/wholesale.test.ts` runs Dockview's fixture in jsdom, so it is listed in
`vitest.config.mts`'s `DOM_TESTS`.

- Tests: `dock/wholesale.test.ts`, on `dockFixture.ts` with a fake `popoutRestorationPromise`
  (Dockview itself is not tested again): "keeps the layout it replaces as the previous layout",
  "keeps one previous layout, not two", "waits for the popouts to open before it snapshots",
  "opens a re-applied preset's popouts under new names", "keeps the previous layout when the
  target has the current arrangement", "restores the snapshot when the target is refused", "keeps
  the client's lock", "goes back on a second restore", "runs one change at a time".
  `main/dock/parseSavedLayout.test.ts`: "drops a previous layout's own previous layout", "reads a
  layout without previous or basePreset as none". `dock/dockController.test.tsx`: "titles the dock
  with the applied preset", "titles it CUSTOM once a group moves into a popout", "keeps the title
  while a restored popout opens".
- Accept: `pnpm --filter hyperion exec vitest run src/renderer/src/dock src/main/dock` passes;
  `just ci` passes.

### W06.T4 View > Station Layouts: the presets, Reset and Restore Previous

**Built** (2026-12-11): see "Deviations in W06.T4, as built" under
[Risks](#risks-and-open-points).

Size M. `main/menu/stationLayouts.ts` in W01's View menu, with the radio items, Reset to Default
and Restore Previous Layout; `DockReport`'s presets, active preset and `hasPrevious`, read by
`parseDockReport`; `apply-preset`, `reset-layout` and `restore-previous`, taken by
`readMenuCommand`, classed in `lockRefuses` and run as wholesale changes, with a report after each
(Design notes 4 and 9). `readMenuCommand`, in the client preload alone, and `parseDockReport`
check names with `presetNames.ts`, the one renderer file either imports for them.

- Tests: `main/menu/stationLayouts.test.ts`: "lists the presets as one group of adjacent radio
  items", "checks the active preset", "checks none while the layout is CUSTOM", "disables the
  submenu before the first report", "disables Restore Previous Layout while none is kept",
  "disables the presets, Reset and Restore Previous while locked".
  `main/dock/parseDockReport.test.ts`: "refuses a report whose active preset is not among its
  presets". `dock/viewLock.test.ts` (W04's): "classes applying, resetting and restoring as
  refused". `dock/dockController.test.tsx`: "reports again after an apply that changes nothing".
  `src/preload/dockApi.test.ts`: "passes apply-preset with a name", "drops apply-preset without
  one", "drops apply-preset whose name breaks the name rule", "passes reset-layout and
  restore-previous".
- Accept: `just ci` passes, and so does
  `pnpm --filter hyperion exec vitest run src/main src/renderer/src src/preload/dockApi.test.ts`.
  By hand on the development machine (Linux): with two presets in `presets.json`, each applies
  from the menu with the radio mark following, Reset to Default and Restore Previous Layout act as
  Design note 7 says, and a relaunch keeps the previous layout.

### W06.T5 The layout bar: Save Layout As… and Delete Layout…

**Built** (2026-12-11): see "Deviations in W06.T5, as built" under
[Risks](#risks-and-open-points).

Size M. The two items; `save-preset` and `delete-preset`, which main sends after raising the main
window, taken by `readMenuCommand` (no payload, so no name import) and classed in `lockRefuses`;
`mainWindow/LayoutBar.tsx` under the header strip, styled from the guide's tokens, writing through
`writePresets`; the guide's draft of the bar under "Layout", with its names for the nomenclature
list, for the UX review agent (Design notes 3, 8 and 10).

- Tests: `mainWindow/LayoutBar.test.tsx`: "upper-cases a name as it is typed", "saves the layout
  under the name on Enter", "closes on Escape and saves nothing", "closes on Enter in an emptied
  field and saves nothing", "states the preset a name replaces and offers REPLACE", "states why a
  name is rejected", "shows PENDING until the write is answered", "states LAYOUT NOT SAVED when
  the write fails", "offers the base preset's name", "offers a DELETE button for each of the
  user's presets", "titles the layout CUSTOM when its preset is deleted and still offers its
  name", "puts the focus back when it closes". `main/menu/stationLayouts.test.ts`: "disables
  Delete Layout while the user has no preset", "keeps Save Layout As and Delete Layout offered
  while locked". `dock/viewLock.test.ts`: "classes saving and deleting a preset as allowed".
  `src/preload/dockApi.test.ts`: "passes save-preset and delete-preset", "drops save-preset with a
  payload".
- Accept: `just ci` passes, and so does
  `pnpm --filter hyperion exec vitest run src/main src/renderer/src src/preload/dockApi.test.ts`.
  The UX review agent's ruling on the draft is recorded in Risks.

### W06.T6 File > Import Layout… and Export Layout…

**Built** (2026-12-23): see "Deviations in W06.T6, as built" under
[Risks](#risks-and-open-points).

Size M. `main/dock/layoutFiles.ts`, counting W02's `dropped`; `layoutFileItems` at the head of File
(W01's on Windows and Linux, W03's on macOS, its note 18); the `importLayout` and `exportLayout`
handlers with their dialogs' parent; `import-layout` as a wholesale change and `export-layout` from
the controller's `saved`, taken by `readMenuCommand` (no payload) and classed in `lockRefuses`,
each outcome in the layout bar; the guide's draft of the file dialogs' exception under "Never"
(Design note 11). `readLayoutFile` checks names only through `parseSavedLayout` (W06.T3).

- Tests: `main/dock/layoutFiles.test.ts`: "refuses a file over 1 MiB", "refuses a file that is not
  JSON", "refuses JSON with no layout in it", "refuses a layout of an unknown version", "counts
  the panels it leaves out", "ignores the file's lock, previous layout and window bounds", "takes
  the file's active preset as the base preset", "takes the file's base preset when it names no
  active one", "writes the previous layout as null and no window bounds", "names the file after
  the station title". `main/dock/parseSavedLayout.test.ts`: "answers the panel IDs it drops".
  `main/dock/dockIpc.test.ts`: "parents the dialog on the focused popout", "parents it on the main
  window otherwise", "refuses an export from a frame other than the main window's".
  `dock/viewLock.test.ts`: "classes importing as refused and exporting as allowed".
  `dock/dockController.test.tsx`: "states the panels an import left out".
  `src/preload/dockApi.test.ts`: "passes import-layout and export-layout", "drops import-layout
  with a payload".
- Accept: `just ci` passes, and so does
  `pnpm --filter hyperion exec vitest run src/main src/renderer/src src/preload/dockApi.test.ts`.
  By hand on the development machine (Linux): an exported layout imports unchanged into another
  profile (`--profile`), and a hand-edited file whose popout box lies off every display opens that
  popout on the primary display's work area. By hand on the owner's
  macOS machine: each dialog is a sheet on the window its item was chosen from, and the other
  windows keep drawing.

### W06.T7 The guide's drafts: the menu's labels and accelerators, and the key conflicts

**Built** (2026-12-23): see "Deviations in W06.T7, as built" under
[Risks](#risks-and-open-points).

Size S. The guide's draft entries under "Controls and commanding" for the labels, the
accelerators and the conflict rules; W01's and W03's items checked against them; `PAGE_CHORDS`
from the table (`CmdOrCtrl+Up`, `CmdOrCtrl+Down`, `Ctrl+]`, `Ctrl+[`, `F6`, `Shift+F6`) (Design
notes 12 and 13). The dock's side of the rule, and its tests, are W02.T5's
(`dock/dockKeys.test.tsx`).

- Tests: `main/menu/accelerators.test.ts`, on each platform's template: "gives every accelerator
  CmdOrCtrl or F11", "binds no bare key and none of F1 to F10", "binds none of the page's chords".
- Accept: `pnpm --filter hyperion exec vitest run src/main/menu` passes; `just ci` passes; the UX
  review agent's ruling on the drafts is recorded in Risks. By hand on the owner's macOS machine:
  minimising and window cycling with no Window menu (Risks).

## Verification

Every task's acceptance passes. Then one run by hand on the development machine (Linux): save two
presets, one with a popout, and relaunch; apply each, apply the same one again, reset, and restore
the previous layout twice, each popout reopening once and staying; delete the active preset and
find the title `CUSTOM`; export, import into a fresh profile, and find the layout and its popout as
they were. The owner's runs wait for the hardware: the dialogs and the menu's keys on macOS
(W06.T6, W06.T7), and on two displays a preset whose popout stood on the second, applied with that
display disconnected, opening it on the primary.

## Generator version

None: the plan is client-only and moves no generated output.

## Risks and open points

- **Brainstorm correction: the main window's bounds and the previous layout.** "What is saved"
  puts the main window's bounds in HYPERION's part, "Presets" calls a preset a saved layout, and
  "Import and export" has both write "the same file". As planned, W01 keeps the bounds as
  `mainWindow`, beside the `SavedLayout`. A preset carries none (Design note 2), an exported file
  holds no `mainWindow` and no `previous` (Design note 11), and no wholesale change moves the main
  window. "The previous layout" keeps "all of it": it keeps everything a change replaces, and two
  parts aren't put back, the bounds, which stand outside it, and the lock, which `restore` ignores
  (W04's Design note 12). The four sections should say so.
- **Brainstorm correction: what the lock disables in Station Layouts.** The Lock View table's
  "Changing the layout wholesale" row names "Station Layouts" whole. It should name the presets,
  Reset to Default and Restore Previous Layout: Save Layout As…, Delete Layout… and Export
  Layout… change no arrangement, so they stay offered under the lock (Design note 9). W04 leaves
  the classing to this plan.
- Recorded gap: `viewKeyAction` drops a key pressed with Ctrl or Alt, so where `[` or `]` needs
  AltGr, `VIEW`'s target keys can't be typed. `VIEW` is the development console's until it
  becomes a panel; the fix belongs to that plan.
- Not verified: whether a radio group with no item checked shows none on Windows and Linux;
  Electron's documents describe only the click. W06.T4's check by hand covers it. If a platform
  checks one anyway, the submenu gains a disabled `CUSTOM` radio item, checked while the title
  reads it.
- Not verified: the order in which Electron hands a key to the page and to the menu, and whether
  the page's `preventDefault` stops an accelerator. Design note 12 keeps the two sets apart, so
  neither order matters.
- Built for ⌘M (W06.T7's record, 2026-12-23): with no Window menu, the brainstorm's lean, a hidden
  item with the `minimize` role ends the HYPERION menu and keeps ⌘M. Window cycling stays the
  operating system's; the owner's Mac checks both.
- Ruled, 2026-12-08 (val-w01-t4a, the UX decision): `DEFAULT` is already a graphics mode on the
  nomenclature list, against "one name per thing". The brainstorm names the built-in preset
  `DEFAULT`, and the two never share a display (the graphics readout, the station title); both are
  kept, the graphics one becoming `GRAPHICS DEFAULT` should the two ever share a display
  unlabelled, and the draft lists the second meaning.
  The OS's file dialogs are modal to their parent window, and "Never" has no exception for them
  yet (Design note 11).
- Lean: the layout bar opens in the main window even when its command came from a popout, since
  the station title it changes is the main window's, and main raises that window first.
- Applying a preset closes every popout and opens the target's, staggered by Dockview's
  `DESERIALIZATION_POPOUT_DELAY_MS` for each window, whose value was not read. W06.T4's check by
  hand looks at the flash.
- **Deviations in W06.T1.a, as built (2026-12-10).**
  - `presetNames.ts` also holds `DEFAULT_PRESET` (moved from W02's `presets.ts`, so that
    `BUILT_IN_PRESET_NAMES` is `[DEFAULT_PRESET]` in the leaf) and `MAX_USER_PRESETS` (so that
    W06.T2's parser caps a file at 16 without importing `presets.ts`); `presets.ts` re-exports
    both with `CUSTOM_TITLE`.
  - `isPresetName` is the shape alone (A–Z, digits, hyphens, single spaces between words, 1 to
    24 characters): `CUSTOM` and `DEFAULT` pass it, and `presetNameEntry` refuses them.
  - `presetNameEntry`'s refusals are the sentence after `NAME REJECTED:`, for W06.T5's bar:
    `at most 24 characters, <n> given`, `use A–Z, 0–9, spaces and hyphens`,
    `CUSTOM names a changed layout; choose another`,
    `<NAME> is a built-in layout; choose another` and
    `a profile keeps 16 layouts; delete one first`. A name the user already has is `replaces`
    even at 16 presets.
  - A character outside A–Z is refused as it is typed, before it is upper-cased, so that no
    letter turns into A–Z ones and passes the rule, as `ß` would into `SS` (lean, 2026-12-10).
- **Deviations in W06.T2, as built (2026-12-10).**
  - `main/dock/presets.ts` also holds `PresetStore`, beside W02's `LayoutStore`: it reads
    `presets.json` from the profile store at `ready`, keeps a refused file aside with a log line,
    answers `load()`, and checks the renderer's list as the file is read in `write(value)`, which
    answers `PresetsWriteAnswer` (`refused`, or W06's `PresetsWrite`). `writePresets`' handler
    throws `DockCallRefused` on a refusal, as `saveLayout`'s does, and answers a failed write.
    `index.ts` hands `registerDockHandlers` a `presets` member built on the store.
  - `parsePresets` drops a repeated name and any preset past `MAX_USER_PRESETS` (16), refuses a
    file of more than `MAX_LAYOUT_ENTRIES` presets, and names a preset with no name of the rule
    `#<index>`.
  - `ProfileStore.writeNow` answers `failed` with `<file> could not be written: <code>` (Node's
    code, as `EACCES`), keeps the file's last value on a failure, and drops a write of the file
    still waiting. `keepAside` renames to `keptAsideName(file)`, `<file>.invalid`, over an older
    one, with a log line, and leaves alone a file that was missing: the store keeps each file's
    read (missing, unusable or JSON), which tells a missing file from one that isn't JSON.
  - The preload's `readPresetsAnswer` keeps an entry with a name of the rule and an object layout,
    cast as main checked it; `readPresetsWrite` reads anything else as `failed`. W02's `fakeDock`
    takes `presets` and records `presetWrites`, for W06.T4 and T5.
  - The log names the first eight presets a read drops, as
    `dock: presets.json drops the preset "<NAME>"`, then `<n> more presets`, and each panel a
    kept preset loses, as `LayoutStore` names a layout's (`ParsedPresets.leftOut`, a member beside
    Provides' two).
  - `writeNow` also answers `failed` with `<file> was given nothing JSON can hold`. A file the
    store couldn't keep aside is never written over that session: `writeNow` answers `failed`
    with `<file> could not be kept aside, so it is not written over`, and `write` logs and writes
    nothing. `presetsFileText` is the text the store writes for the value `PresetStore` hands
    `writeNow`; the tests read it back.
  - In a pod, a headless built run driven through the main process's inspector: a `CUSTOM`
    preset is dropped with a log line and `loadPresets` answers the rest; `writePresets` writes
    at once; a list out of shape is refused across the bridge; a version-2 file is kept aside over
    an older `.invalid`, and `loadPresets` answers none.
- **Deviations in W06.T1.b, as built (2026-12-11).**
  - `freshGroupIds` gives each old group ID one new ID wherever it stands, a hidden place's group
    gone from the layout among them, drawn from `newId` in reading order. It answers the two
    `PresetLayout` members alone, so W06.T3 spreads the rest of a `SavedLayout` back.
  - `sameArrangement` matches the popouts in any order, first match: Dockview lists each as its
    window opens, on staggered timers, and a panel stands in one window, so a popout matches one
    at most. A one-group popout, which Dockview saves as its group alone, compares as a grid of
    that one group. A popout's box, its grid's size and its reference group are ignored.
  - For W06.T3: `restore` reads its baseline before the popouts open, so a preset that holds
    popouts turns `CUSTOM` as they open unless the baseline waits for `popoutRestorationPromise`
    (note 8; T3's "keeps the title while a restored popout opens"). Until T3, no layout the dock
    writes keeps an active preset with popouts: `DEFAULT` holds none, and a pop out from the main
    grid empties a group there or takes a tab from one, which turns the title `CUSTOM` first.
- **Deviations in W06.T3, as built (2026-12-11).**
  - `SavedLayout`'s `basePreset` and `previous` are required, `previous` typed `PreviousLayout`
    (`Omit<SavedLayout, "previous">`); W01's `LayoutFile` and the layout store carry both.
  - `parseSavedLayout` refuses an `activePreset` or a `basePreset` that `isPresetName` refuses, and
    reads the previous layout by the same rules, its own `previous` unread.
  - A previous layout out of shape is left out and counted in `leftOut`, and one with no Dockview
    part is left out uncounted, rather than refusing the layout it stands behind (lean,
    2026-12-11). Its dropped panels join `dropped`.
  - The controller gains `basePreset`, `previous`, `presets` with `setPresets(presets)`,
    `newGroupId()`, `locked` and `disposed`: `createWholesale` takes the controller and the dock
    alone, so a user preset, the dock's ID source and the lock are read from the controller.
    `restore` takes the layout's base preset (`DEFAULT` where it defaults) and its previous layout.
  - A load that holds popouts compares nothing until `popoutRestorationPromise` settles, its
    baseline none meanwhile, so that no layout change a popout fires as it opens turns the title
    `CUSTOM`. Then it reads its baseline, the load still standing. Any other load reads it at once,
    as before.
  - `WholesaleOutcome` is `{ kind: "applied" }` or `{ kind: "failed"; reason }`. The reasons are
    `the view is locked`, `the dock has closed`, `no layout is named <NAME>`,
    `there is no previous layout` and `the layout could not be built`, for the bar's
    `LAYOUT NOT APPLIED: <why>`.
  - A change fails where the controller's lock holds at its turn, or once the popouts stand,
    besides T4's `lockRefuses` classing. It ends unsaved where the dock was disposed while it
    waited. It rejects only on a broken invariant (Dockview refusing the default too), and the
    next change still runs.
  - A preset applies titled and based on its name, and Reset is `DEFAULT`'s. Restore Previous
    takes the previous layout's own active and base presets, and an import takes the target's as
    given. The target counts as the current arrangement where it re-applies the active preset, or
    `sameArrangement` holds.
  - For W06.T4:
    - `lockRefuses` classes `apply-preset`, `reset-layout` and `restore-previous` as refused, and
      `run` hands them to the wholesale change.
    - `hasPrevious` is `controller.previous !== null`.
    - Main's presets reach the controller before its first restore
      (`DockControllerOptions.presets`, as W06.T4 built it), and through `setPresets` after each
      write.
    - A restored layout or a previous layout may name an active preset the profile no longer holds,
      so the report and `parseDockReport`'s check must allow for it (QUESTION, below).
  - For W06.T5: Save Layout As… sets the base and active presets and reads the baseline again, and
    deleting the active preset sets it to null (`CUSTOM`). Each needs a controller setter, and
    neither is a wholesale change.
  - For W06.T6: the import's target has `activePreset: null` and note 11's `basePreset`, and
    `previous` is stripped before `parseSavedLayout`, so `leftOut` counts the file's own dropped
    panels.
  - QUESTION, ruled 2026-12-11 (the W06.T3 validator): an active preset the profile no longer
    holds is titled `CUSTOM`, the name kept as the base preset; W06.T4 built it (its record).
  - In a pod, headless on the built run, driven through a temporary hook since reverted
    (`window.__hyperionProbe` in `Dock`'s ready):
    - A custom arrangement, then a preset holding a popout: the title read the preset, and the
      previous layout was the custom one. Re-applying opened the popout under a new name.
    - A target Dockview refused failed, the snapshot loaded back.
    - A change while locked failed. Importing a locked layout left the client unlocked.
    - Restore Previous went back, before a relaunch and after one.
  - The validation's fixes (2026-12-11, from the W06.T3 validator, built in W06.T4's lane):
    - The name test, which counts a target as the current arrangement where its active preset is
      the snapshot's, is taken only for a preset and Reset, as `targetLayout`'s switch says of each
      target (`byName`). Restore Previous and an import compare by `sameArrangement` alone.
      Before, a previous layout under the active preset's name, which Save Layout As… over a
      rearranged preset leaves, kept the layout just loaded as the previous one, so a second
      Restore Previous didn't go back (Design note 7).
    - `wholesale.test.ts` adds "goes back on a second restore where both layouts carry one
      preset's name", which fails with the old test. It also adds "keeps the previous layout on
      re-applying a preset whose split the panels' minimums move as it loads", which fails without
      the name test, and "keeps the layout an import replaces under the active preset's name as the
      previous one", which fails with an import compared by name.
    - `dockController.test.tsx`'s "reads DEFAULT after a defaulted load, whatever preset it was
      given" also holds the base preset at `DEFAULT`.
- **Deviations in W06.T4, as built (2026-12-11).**
  - `stationLayoutsMenu(dock, locked)` returns the `MenuSubmenu` (`STATION_LAYOUTS_LABEL`), as
    `instrumentPanelsMenu` does, between Instrument Panels and Lock View: the presets as adjacent
    radio items, a separator, Reset to Default and Restore Previous Layout. It is disabled before
    the first report, and Restore while none is kept. Under the lock the presets, Reset and Restore
    are disabled and the submenu stays open. W06.T5's two items go between the presets and the
    separator before Reset.
  - The report carries `presets` (`menuPresets`), `activePreset`, named only where it is among
    them, and `hasPrevious`. `parseDockReport` checks them (`MAX_REPORTED_PRESETS`,
    `isPresetName`, none twice). The controller reports again where the active preset changes,
    `restore` setting the base and previous layout before it.
  - `readMenuCommand` takes `apply-preset` with a name of the rule, `reset-layout` and
    `restore-previous`. `lockRefuses` refuses all three, and `run` drops one with no report of
    its own: main's redraw after each command puts the radio mark back.
  - The controller makes `createWholesale(this, api)` in its constructor. `run` hands it the three
    commands and reports once each ends, whatever it changed. A change that fails is logged as
    `dock: LAYOUT NOT APPLIED: <why>` until W06.T5's bar states it. Once the dock has closed,
    nothing is reported or logged.
  - Ruled, 2026-12-11 (the W06.T3 validator), closing W06.T3's QUESTION: an active preset the profile
    no longer holds is titled `CUSTOM`, `activePreset` `null` and `basePreset` keeping the name,
    so that Save Layout As… still offers it. `MainWindow` reads `loadPresets` beside `loadLayout`,
    and `Dock`'s `presets` reach `DockControllerOptions.presets` before the first restore. The
    controller demotes in `restore` and in `setPresets` (`#held`), and W06.T5's deletion of the
    active preset follows the same rule. Where main gives no presets they stay unknown, and any name
    holds.
  - The tests beyond the plan's cover the ruling's three cases (a preset deleted since and brought
    back by Restore Previous, a `presets.json` kept aside, one edited by hand), the base preset
    kept, the report naming no preset its `presets` lack, the title turning `CUSTOM`, a refused
    apply's report, and a dock closed while a change waited.
  - Checked headless in a pod: applying a preset, Reset and Restore Previous each changed the layout,
    the radio mark following; under the lock all three were greyed and refused; the ruling's cases
    titled the dock `CUSTOM`, the base kept. The native menus are the owner's to check.
- **Deviations in W06.T5, as built (2026-12-11).**
  - Station Layouts holds Save Layout As… and Delete Layout… after the presets, between two
    separators; Delete Layout… is disabled while the profile holds no preset of its own. Both stay
    offered under the lock, which the plan requires (note 9, the README's correction), and
    `lockRefuses` classes `save-preset` and `delete-preset` as allowed. `readMenuCommand` drops
    either with any member but its kind. `dispatchMenuCommand` takes a `raise`, which `index.ts`
    gives as `raiseWindow(mainWindow)`, called before either is sent.
  - `MainWindow` takes the two commands before the controller, whose `run` returns on them, and
    opens the bar under a fresh key for each, so that a later command replaces what it holds. It
    watches the controller's failed changes (`watchFailures`, new) and opens the bar on
    `LAYOUT NOT APPLIED: <why>`, W06.T4's logged outcome; with no watcher the controller still logs.
  - `LayoutBarContent`'s `result` carries a `standing`: `refused`, plain, for a refused apply or
    name, and `fault`, `--status-caution`, for a failed write. `LayoutBar` takes `onOutcome` too:
    a write answered after a later command replaced its bar opens the bar on its outcome.
  - Every presets write goes through the controller's `writePresets(change, write)`, one at a
    time, each list built by its `PresetsChange` from the presets standing at its turn, and taken
    by `setPresets` once main answers `written`, so that no write brings back a preset another
    deleted. Save re-reads the name against those presets at its turn. A reason names the
    profile's layouts, never `presets.json`, which stays in the log: main's answered reason has its
    file's name replaced, and a write main refuses reads `the profile's layouts were not written`.
  - `savedAs(name, dockview)` sets the base preset and takes the arrangement written as the
    baseline, titling the dock with the name while it still stands so, else `CUSTOM`; it reports
    and saves at once. `setPresets` saves where it demotes the active preset, so that a deleted
    active preset's `CUSTOM`, the base keeping its name (the val-w06-t3b ruling), reaches
    `layout.json`. A disposed controller takes neither.
  - While a write is pending, `CANCEL` is held back, described by the `PENDING` button, and
    `Escape` does nothing; the other `DELETE <NAME>` buttons are held back, described by it too.
    `DELETE <NAME>` buttons are listed by name, as the submenu lists the presets. A deletion that
    fails states `LAYOUT NOT DELETED: <why>`. An outcome is closed by `DISMISS` and takes no focus,
    so `Escape` closes it only once the focus is in the bar. The note under the field keeps its
    line, so that the bar keeps its height as a name is typed.
  - The field upper-cases a to z as they are typed and nothing else, its caret kept, so that `ß`
    stays and is refused (the ruling of 2026-12-10). Save focuses the field, the offered name
    selected (`showSelected`); Delete focuses its first `DELETE <NAME>`. The focus before the bar
    opened is read in a layout effect, before the bar's own effects move it, and given back as it
    closes. `.main-window`'s rows are `auto auto 1fr`, the bar's frame in the second, so that the
    header strip, `VIEW LOCKED` with it, never moves. W02's `fakeDock` takes `writePresets`.
  - The tests beyond the plan's, in `LayoutBar.test.tsx`, `MainWindow.test.tsx`,
    `dockController.test.tsx` and `dockIpc.test.ts`, cover `ß` refused, `LAYOUT NOT DELETED`, a
    write main refuses, Delete's `PENDING` and its held buttons, `CANCEL`, `CANCEL` and `Escape`
    held while pending, a later command replacing the bar, an outcome after it was replaced,
    `DISMISS`, writes built in turn, `savedAs`, the demotion saved, `watchFailures`, Delete
    Layout… from the menu, and main raising the main window.
  - Ruled, 2026-12-11 (the UX review agent), on the guide's draft: accepted with changes, which it
    now holds. The format reads `A–Z 0–9 SPACE -, 1 to 24 CHARACTERS`. `CANCEL` is held back
    and `Escape` does nothing while the file is written. An outcome's control is `DISMISS`, not
    `CLOSE`. `LAYOUT NOT DELETED` is accepted, and so are caution for a failed write and plain
    text for a refused apply. `presets.json` is refused on screen. Its sentence that deleting a
    station layout is not a hazardous command, so takes no `ARM`/`EXECUTE`, needs the owner's
    confirmation, and stands in a commit of its own.
  - Checked headless in a pod: a preset saved, replaced under its name with `REPLACE`, and deleted,
    the active one going `CUSTOM` with its name still offered; `PENDING` until each write was
    answered; both items offered and working under the lock; a failed apply stated in the bar. The
    look at 1920×1080 and 1280×720 is the owner's to check. `just ci` was not run in the pod.
  - The validation's fixes (2026-12-23): a save reads the layout through the controller's
    `savedOnceOpen()` (after `popoutRestorationPromise`), and Delete Layout… opens on `CANCEL`.
  - The second validation's fixes (val-stack-2): the store's failed write gives `causeOf`'s words
    in place of W06.T2's code (`layoutFiles.ts` exports it), and the save bar's note is an `output`.
  - The validation's fixes (val-stack-3 and the owner's checks, 2026-12-23): where `loadPresets`
    failed, `writePresets` writes nothing for the run and fails
    `the profile's layouts could not be read`, so that no list built from none replaces the file;
    the guide's save note adds `each spoken as it comes` (ruling 9); `MainWindow.test.tsx` waits
    for the dock (`dockTaken`).
- **Deviations in W06.T6, as built (2026-12-23).**
  - `layoutFiles.ts` also exports `importLayoutFile`/`exportLayoutFile` over `LayoutFileIo<W>`,
    `NODE_LAYOUT_FILES` (one non-blocking open, checked on its handle, read to 1 MiB + 1; a temp
    file, fsync, rename) and `shownFileName` (B612's characters only, `drawnText.ts`' `isDrawn`,
    now in `tsconfig.node.json`). `readLayoutFile` also refuses text that isn't strict UTF-8.
  - `registerDockHandlers<E, W>` gains `layoutFiles`, `dialogs` and `layoutContext`;
    `dialogParentOf` takes the main window where the focused popout isn't tracked, and the export's
    layout is parsed first. File's two items stand before a separator and Close Window (for T7).
  - T5's `watchFailures` is `watchOutcomes` (`DockOutcome`: `text`, `plain | fault`, `spoken`),
    which the bar's `result` takes. Any wholesale change the lock refused as it waited states
    `VIEW_LOCKED_REFUSAL`, its spoken form `VIEW_LOCKED_REFUSAL_SPOKEN` (announcer.ts): for W07.T4.
  - Ruled, 2026-12-23 (the UX review agent): the draft accepted with changes, which it holds: the
    left-out count in mixed case, causes in words, a name in B612's characters, and the lock's
    refusal for any change it stopped as it waited.
  - Leans (2026-12-23): `helm.json is not JSON`; a file over 1 MiB `is too large to be a layout
file`, the guide listing no binary unit; `not in this build` also counts a further copy of a
    one-copy panel, which `dropped` names too. Run by hand in a pod: see the outbox.
  - The validation's fixes (val-stack-2): `readLayoutFile` takes a `log` past Provides' three, as
    `importLayoutFile` does; a file out of shape reads `holds a layout out of shape`, the parser's
    reason going to main's log alone. `parseSavedLayout` shows any node holding a panel.
- **Deviations in W06.T7, as built (2026-12-23).**
  - `accelerators.ts` also exports `chordOf` (`CmdOrCtrl` ⌘ on macOS, `Plus` as `=`),
    `holdsCommandKey` and `menuAccelerators`, over Electron 45's role accelerators: Linux's read at
    run time, macOS's and Windows' following the source, unrun there (the owner's check).
  - For W07.T7: `PAGE_CHORDS` takes one chord a line; `Ctrl+M` stays apart from macOS's ⌘M. The
    draft is "The menu's keys (a draft)" at the end of "Controls and commanding", a row a key.
  - Ruled, 2026-12-23 (the UX review agent): accepted with changes, which it holds: Shift with F6
    in the chord rule, the German `+` key, and the native menu bar a recorded departure.
  - Ctrl+Shift with the arrows reads "nothing yet": the commercial Dockview is ruled out (README),
    and W07.T7 binds them. ⌘M and window cycling with no Window menu wait on the owner's check.
  - The validation's fixes (val-stack-3 and the owner's checks, 2026-12-23): ⌘M by a hidden
    `minimize` role item ending the HYPERION menu, macOS alone (`MenuRoleItem.hidden`:
    `visible: false`, `acceleratorWorksWhenHidden`; the role table's `CommandOrControl+M`);
    `MenuAccelerator` a union on `source`; a test of chords `holdsCommandKey` refuses.
