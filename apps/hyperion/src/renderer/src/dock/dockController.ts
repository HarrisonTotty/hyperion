/**
 * The dock's logic over Dockview's API (plan W02, Design notes 3, 5, 6, 7, 8, 9 and 12): what the
 * dock does to its layout, kept out of its component, so that the tests drive it on Dockview's
 * vanilla dock.
 */

import type {
  AddPanelPositionOptions,
  DockviewApi,
  IDockviewPanel,
  LayoutChangeReason,
} from "dockview-react";

import type {
  DockApi,
  DockReport,
  DockviewLayoutJson,
  LayoutExport,
  LayoutImport,
  PanelPlace,
  PresetsWrite,
  PreviousLayout,
  RestoredBox,
  SavedLayout,
  SavedPreset,
  ScreenBox,
} from "../../../preload/api";
import {
  createDockAnnouncer,
  type DockAnnouncer,
  VIEW_LOCKED_REFUSAL,
  VIEW_LOCKED_REFUSAL_SPOKEN,
} from "./announcer";
import { sameArrangement } from "./arrangement";
import {
  PANEL_CATALOGUE,
  catalogueEntry,
  instanceId,
  instanceTitle,
  isPanelId,
  nextCopy,
  panelAvailable,
  parseInstanceId,
} from "./catalogue";
import type { PanelId, PanelInstanceId } from "./catalogue";
import { defaultLayout } from "./defaultLayout";
import { addDockDocumentSetup } from "./dockDocuments";
import { rootRemPx } from "../lib/useElementSize";
import type { DockCommand, MovePanelCommand, MoveTarget, ResizeDirection } from "./dockCommands";
import { focusTab, handFocusOn } from "./dockKeys";
import { setInterfaceScale } from "./interfaceScale";
import type { HostDisposable, HostValue } from "./panelHost";
import type { PanelStates } from "./panelState";
import { panelRenderer, withRegistryRenderers } from "./gpu/panelRenderer";
import {
  type DockShape,
  dockShapeOf,
  placesOf,
  type ShowPosition,
  type ShownPanel,
  showPosition,
} from "./placement";
import { keepGridSized, type DockSizePx } from "./gridSize";
import { keepOriginsOut } from "./popoutOrigins";
import {
  notPoppedOut,
  popOut,
  popoutNameOf,
  popoutReports,
  popoutWindowOf,
  watchPopoutFailures,
} from "./popouts";
import { CUSTOM_TITLE, DEFAULT_PRESET, menuPresets } from "./presets";
import { gridHolding, RESIZE_STEP_REM, resizeEdge } from "./resize";
import { sashDragEnds } from "./sashDrags";
import { dockviewLayout, keptLayout } from "./savedDockview";
import type { TabStrips } from "./tabStrip";
import { createViewLock, lockRefuses, type ViewLock } from "./viewLock";
import {
  createWholesale,
  LOCKED,
  UNBUILT,
  type WholesaleOutcome,
  type WholesaleTarget,
} from "./wholesale";

/** How long the dock waits after its last layout change before it saves the layout, ms. */
export const SAVE_DEBOUNCE_MS = 250;

/** A place to show a panel, as Dockview's `addPanel` takes it. */
function positionOf(position: ShowPosition): AddPanelPositionOptions {
  let options: AddPanelPositionOptions;
  switch (position.kind) {
    case "group":
      options = { referenceGroup: position.group, index: position.index };
      break;
    case "split":
      options = { referencePanel: position.panel, direction: position.side };
      break;
    case "main-right":
      options = { direction: "right" };
      break;
  }
  return options;
}

/**
 * The part of the dock's bridge to main the dock calls (`HyperionApi.dock`): the controller's
 * report, save and raise, the popouts' watch's close, and the tear-out's question (plan W03); the
 * GPU panels' display (plan W05); and the main window's raise after the keyboard's move (plan W07).
 */
export type DockBridge = Pick<
  DockApi,
  | "reportDock"
  | "saveLayout"
  | "raisePopout"
  | "raiseMainWindow"
  | "closePopout"
  | "tearOut"
  | "restoredBox"
  | "displayAt"
  | "importLayout"
  | "exportLayout"
>;

/**
 * An outcome the layout bar states (plan W06, Design notes 10 and 11): its words, plain, or a fault
 * in `--status-caution`.
 */
export interface DockOutcome {
  readonly text: string;
  readonly standing: "plain" | "fault";
  /** The words a screen reader says, where they differ from those shown. */
  readonly spoken?: string;
}

/** The words for `count` panels an import left out: `1 panel`, `2 panels`. */
function panelsCount(count: number): string {
  return count === 1 ? "1 panel" : `${String(count)} panels`;
}

/** What a {@link DockController} is made with besides its dock. */
export interface DockControllerOptions {
  /** `HyperionApi.developmentBuild`: whether the development panels are offered. */
  readonly developmentBuild: boolean;
  /** CSS px in one rem in the main document, read at each load for the panels' minimums. */
  readonly remPx: () => number;
  /** A fresh group ID: the dock's `groupIdGenerator`. */
  readonly newGroupId: () => string;
  /** The panels' state stores, which a further copy's hiding discards from (Decision 8). */
  readonly states: PanelStates;
  /** The bridge to main, or `null` in a window that has none: a test's dock, never the console. */
  readonly bridge: DockBridge | null;
  /**
   * Lock View (plan W04, Design note 1): `MainWindow`'s, which `set-lock` sets and the report and
   * the saved layout carry; an unlocked one of the controller's own where none is given.
   */
  readonly lock?: ViewLock;
  /**
   * Pops a panel out by the keyboard's move (plan W07, Design note 4), settling once its window has
   * opened or failed to: W03's `popOut` over the dock's API where none is given.
   */
  readonly popOut?: (panel: IDockviewPanel) => Promise<boolean>;
  /**
   * The dock's announcer (plan W07, Design note 12), which Dockview speaks through: `Dock`'s, which
   * a restore and a move hold; one of the controller's own, which speaks nowhere, where none is
   * given.
   */
  readonly announcer?: DockAnnouncer;
  /**
   * The profile's own presets as main gave them (plan W06, W06.T4), which `MainWindow` reads
   * beside the layout, so that the first restore knows them; unknown where not given, until
   * {@link DockController.setPresets}.
   */
  readonly presets?: ReadonlyArray<SavedPreset>;
  /**
   * The dock's tab strips (plan W07, W07.T2.b): a panel shown into a group whose strip is full for
   * its tab opens below the group or to its right. None: no strip is ever full.
   */
  readonly strips?: Pick<TabStrips, "full">;
  /**
   * The dock element's size now (plan W03, W03.T6), which a main grid fallen to 0 px is laid out
   * at again; `null` where it has none. None: the grid is left as it is.
   */
  readonly dockSize?: () => DockSizePx | null;
}

/**
 * A change of the profile's presets (plan W06, W06.T5), made of the presets standing at its turn:
 * the presets to write, or why it writes nothing.
 */
export type PresetsChange = (
  presets: ReadonlyArray<SavedPreset>,
) =>
  | { readonly kind: "write"; readonly presets: ReadonlyArray<SavedPreset> }
  | { readonly kind: "refused"; readonly reason: string };

/**
 * How a presets change went: written, the presets it wrote taken; refused by the change at its
 * turn; or failed, with the reason in the profile's words.
 */
export type PresetsChangeOutcome =
  | { readonly kind: "written"; readonly presets: ReadonlyArray<SavedPreset> }
  | { readonly kind: "refused" | "failed"; readonly reason: string };

/** Why a write failed where main refused the list rather than answering its outcome. */
const PRESETS_REFUSED = "the profile's layouts were not written";

/** Why a write is not made where main gave no presets: a list built from none would replace them. */
const PRESETS_UNREAD = "the profile's layouts could not be read";

/**
 * Main's reason for a failed write in the profile's words: its file's name, `presets.json`, is
 * the profile's layouts on screen, and stays in the log (the UX review of W06.T5).
 */
function presetsReason(reason: string): string {
  return reason
    .replace(/^presets\.json was\b/u, "the profile's layouts were")
    .replace(/^presets\.json\b/u, "the profile's layouts");
}

/** How a {@link DockController.restore} went: the layout given, or the default in its place. */
export type RestoreAnswer = "restored" | "defaulted";

/**
 * The dock's logic over its Dockview API: loading a layout, the panels' registry data, the station
 * title, and showing and hiding panels with the places they leave.
 */
export class DockController {
  readonly #api: DockviewApi;
  readonly #options: DockControllerOptions;
  readonly #lock: ViewLock;
  readonly #announcer: DockAnnouncer;
  // The preset last applied, `null` once the arrangement differs from it (Design note 7).
  #activePreset: string | null = null;
  // The arrangement read back after the last load, which `#activePreset` holds while it stands:
  // none while the load's popouts still open (plan W06, Design note 8).
  #baseline: DockviewLayoutJson | null = null;
  // Each load, so that a baseline read late is of the load still standing.
  #loads = 0;
  // The preset last applied or saved, which outlives `CUSTOM` (plan W06, Design note 8).
  #basePreset: string | null = null;
  // All of the layout the last wholesale change replaced (plan W06, Design note 7).
  #previous: PreviousLayout | null = null;
  // The profile's own presets, as main last gave them (plan W06, W06.T3 and T4).
  #presets: ReadonlyArray<SavedPreset>;
  // Whether main has given the presets, before which no active preset is taken as gone.
  #presetsKnown = false;
  readonly #stationWatchers = new Set<() => void>();
  // Who hears a wholesale change fail: the main window's layout bar (plan W06, Design note 10).
  readonly #outcomeWatchers = new Set<(outcome: DockOutcome) => void>();
  // The presets' writes, each after the one before has been answered (W06.T5).
  #presetWrites: Promise<unknown> = Promise.resolve();
  readonly #layoutChange: HostDisposable;
  // A popout opening or closing, which a restored one does with no change of structure (W03.T6).
  readonly #popoutChanges: ReadonlyArray<HostDisposable>;
  // A popout window moved or resized, whose box its panels' places keep (W03.T8).
  readonly #popoutMoves: ReadonlyArray<HostDisposable>;
  // A pop out whose window did not open, which the layout bar states, and a popout with the focus
  // hears (W07.T5.b, val-stack-3).
  readonly #stopPopoutFailures: () => void;
  // No popout holds the group it came from, which a move can carry into it (W03.T6, val-last).
  readonly #stopOriginsOut: () => void;
  // The main grid never stands at 0 px, as a hide or a move can leave it (W03.T6, val-last2).
  readonly #stopGridSized: () => void;
  // Station Layouts' changes, one at a time (plan W06, W06.T3 and T4).
  readonly #wholesale: (target: WholesaleTarget) => Promise<WholesaleOutcome>;
  // The panels whose closed popout's box main is asked about, each shown once it answers (W03.T8).
  readonly #restoring = new Set<PanelId>();
  #disposed = false;
  // Where each shown panel stood at the last read, so that one gone since is hidden at its place.
  #places: ReadonlyMap<string, PanelPlace> = new Map();
  // Each hidden first copy's place, by panel ID (Design note 6).
  readonly #hiddenPlaces = new Map<PanelId, PanelPlace>();
  // The popout window each shown panel stood in at the last read, and the one each hidden first
  // copy left, for this run alone: a place's box can't tell its popout from another (W03.T8).
  #shownWindows: ReadonlyMap<string, Window> = new Map();
  readonly #hiddenWindows = new Map<PanelId, Window>();
  // The report last sent, as JSON's text, whole, so that one that tells nothing new is not sent
  // again and a member a later plan adds is compared too (Design note 9).
  #reportedText: string | null = null;
  // The layout last saved or restored, as JSON's text, so that one that changes nothing is not
  // written again (Design note 10).
  #savedText: string | null = null;
  #saveTimer: ReturnType<typeof setTimeout> | null = null;
  readonly #pageHidden = (): void => {
    this.flush();
  };
  // One setup for the controller's life: added again while it stands, it runs once.
  readonly #sashDragEnds = sashDragEnds(() => {
    if (!this.#disposed) {
      this.#layoutChanged(new Set<LayoutChangeReason>(["geometry"]));
    }
  });

  constructor(api: DockviewApi, options: DockControllerOptions) {
    this.#api = api;
    this.#options = options;
    this.#lock = options.lock ?? createViewLock(false);
    this.#announcer = options.announcer ?? createDockAnnouncer();
    this.#presets = options.presets ?? [];
    this.#presetsKnown = options.presets !== undefined;
    this.#layoutChange = api.onDidLayoutChange((event) => {
      this.#layoutChanged(event.reasons);
    });
    this.#popoutChanges = [api.onDidAddPopoutGroup, api.onDidRemovePopoutGroup].map((event) =>
      event(() => {
        this.#sendReport();
      }),
    );
    this.#popoutMoves = [
      api.onDidPopoutGroupPositionChange((): void => {
        this.#readPlaces();
      }),
      api.onDidPopoutGroupSizeChange((): void => {
        this.#readPlaces();
      }),
    ];
    this.#stopPopoutFailures = watchPopoutFailures(api, (item) => {
      const text = notPoppedOut(item);
      this.#tell({ text, standing: "fault" });
      // The bar's output speaks in the main window alone: a popout with the focus hears the words
      // from the dock's announcer there, once (the UX review of val-stack-3's fixes).
      if (!this.#disposed && api.getPopouts().some((each) => each.window.document.hasFocus())) {
        this.#announcer.announce(text);
      }
    });
    this.#stopOriginsOut = keepOriginsOut(api);
    this.#stopGridSized = keepGridSized(api, options.dockSize ?? (() => null));
    this.#wholesale = createWholesale(this, api);
  }

  /**
   * The station title: the active preset's name, or `CUSTOM` once the arrangement, the popouts'
   * windows among it (plan W06, W06.T1.b), differs from the one it loaded as.
   */
  readonly station: HostValue<string> = {
    get: () => this.#activePreset ?? CUSTOM_TITLE,
    watch: (onChange) => {
      const watcher = (): void => {
        onChange();
      };
      this.#stationWatchers.add(watcher);
      return () => {
        this.#stationWatchers.delete(watcher);
      };
    },
  };

  /** The panels this build offers, in the catalogue's order. */
  get available(): ReadonlyArray<PanelId> {
    return PANEL_CATALOGUE.filter((entry) =>
      panelAvailable(entry, this.#options.developmentBuild),
    ).map((entry) => entry.id);
  }

  /** Each hidden first copy's place, by panel ID: where showing it puts it back. */
  get hiddenPlaces(): ReadonlyMap<PanelId, PanelPlace> {
    return this.#hiddenPlaces;
  }

  /** The base preset (plan W06, Design note 8): the preset last applied or saved, or none. */
  get basePreset(): string | null {
    return this.#basePreset;
  }

  /** The layout the last wholesale change replaced (plan W06, Design note 7), or none. */
  get previous(): PreviousLayout | null {
    return this.#previous;
  }

  /** The profile's own presets, as main last gave them (plan W06, W06.T4). */
  get presets(): ReadonlyArray<SavedPreset> {
    return this.#presets;
  }

  /**
   * Takes the profile's own presets as main gives them after each write (W06.T5's), and reports them
   * for Station Layouts; the first come in {@link DockControllerOptions.presets}.
   *
   * @remarks
   * An active preset they no longer hold titles the station `CUSTOM`, its name kept as the base
   * preset, so that Save Layout As… still offers it: the W06.T3 validator's ruling (2026-12-11),
   * which a deleted active preset follows too (Design note 10).
   */
  setPresets(presets: ReadonlyArray<SavedPreset>): void {
    if (this.#disposed) {
      return;
    }
    this.#presets = presets;
    this.#presetsKnown = true;
    const active = this.#activePreset;
    this.#setActivePreset(this.#held(active));
    if (this.#activePreset !== active) {
      // A deleted active preset: the layout is CUSTOM now, which the profile keeps.
      this.#scheduleSave();
    }
    this.#sendReport();
  }

  /** Whether the view is locked: the client's lock, which a wholesale change reads (plan W04). */
  get locked(): boolean {
    return this.#lock.get();
  }

  /** Whether the controller is disposed: a wholesale change that waited ends there. */
  get disposed(): boolean {
    return this.#disposed;
  }

  /** A fresh group ID: the dock's `groupIdGenerator`, for a wholesale change's target. */
  newGroupId(): string {
    return this.#options.newGroupId();
  }

  /** Whether the instance stands in the dock, in any group. */
  isShown(instance: PanelInstanceId): boolean {
    return this.#api.getPanel(instance) !== undefined;
  }

  /**
   * Hides a shown instance, or shows a hidden first copy where it was (Design note 6): a panel's
   * checkbox under View > Instrument Panels.
   *
   * @remarks
   * A further copy is never hidden, its hiding discarding it, so one not shown has nothing to show.
   */
  toggle(instance: PanelInstanceId): void {
    if (this.isShown(instance)) {
      this.hide(instance);
      return;
    }
    const parsed = parseInstanceId(instance);
    if (parsed === null || parsed.copy !== 1 || !this.available.includes(parsed.panel)) {
      return;
    }
    const place = this.#hiddenPlaces.get(parsed.panel);
    const shape = this.#shape();
    const position = showPosition(place, shape, this.#shown(parsed.panel));
    if (
      place?.window.kind === "popout" &&
      !shape.groups.has(place.group) &&
      !this.#standsInPopout(position)
    ) {
      // Its popout may stand still, a split one that lost the panel's group with it: shown there,
      // never in a second window over it (W03.T8's validation).
      const standing = this.#standingPopoutOf(parsed.panel, place.window.box);
      if (standing === null) {
        this.#showInPopout(parsed.panel, place.window.box);
      } else {
        this.#addCopy(parsed.panel, 1, standing);
      }
      return;
    }
    this.#addCopy(parsed.panel, 1, position);
  }

  /**
   * Hides a shown instance, as its tab's `HIDE`, Delete in its tab strip and the menu do: a first
   * copy at its place, a further copy discarded with its state.
   */
  hide(instance: PanelInstanceId): void {
    const panel = this.#api.getPanel(instance);
    if (panel !== undefined) {
      // Its place as it stands, its popout's box among it, should the window have moved unheard.
      this.#readPlaces();
      panel.api.close();
      // Read at once, rather than at Dockview's late layout change, so that a show that follows
      // finds the place.
      this.#readPlaces();
    }
  }

  /**
   * Opens the panel's next copy (Decision 8), the lowest free number, split to the right of its
   * last shown copy, or on the right of the main grid where none is shown.
   *
   * @returns The copy's instance ID, or `null` at the cap, for a one-copy panel, or one this build
   *   does not offer.
   */
  newCopy(panel: PanelId): PanelInstanceId | null {
    if (!this.available.includes(panel)) {
      return null;
    }
    const copy = nextCopy(panel, new Set(this.#api.panels.map((each) => each.id)));
    if (copy === null) {
      return null;
    }
    // The last shown copy: the highest-numbered one of this panel standing in the dock.
    let last: number | null = null;
    for (const each of this.#api.panels) {
      const parsed = parseInstanceId(each.id);
      if (parsed !== null && parsed.panel === panel && parsed.copy > (last ?? 0)) {
        last = parsed.copy;
      }
    }
    this.#addCopy(
      panel,
      copy,
      last === null
        ? { kind: "main-right" }
        : { kind: "split", panel: instanceId(panel, last), side: "right" },
    );
    return instanceId(panel, copy);
  }

  /**
   * Brings a shown instance's tab forward and focuses it: the focus command, which no key binds
   * yet (the plan's Risks). A panel in a popout also has main raise its window (plan W03, Design
   * note 7), since a page can't raise its own, by the window's own name.
   */
  focus(instance: PanelInstanceId): void {
    const panel = this.#api.getPanel(instance);
    if (panel === undefined) {
      return;
    }
    focusTab(panel);
    const popout = popoutNameOf(panel.group);
    if (popout !== null) {
      void this.#options.bridge?.raisePopout(popout).catch((error: unknown) => {
        console.warn(`dock: main could not raise the popout ${popout}`, error);
      });
    }
  }

  /**
   * The dock as it stands, for View > Instrument Panels: every panel's first copy in the
   * catalogue's order, then each shown further copy, by panel and copy, each with whether this
   * build offers it; and each popout window with its content's minimum at the current rem, which
   * main sets on it (plan W03, Design note 10).
   *
   * @remarks
   * A change of the interface scale is reported again, the minimums with it: W03.T4's
   * `set-interface-scale`, as every command, ends in a report, at the rem it has set. Station
   * Layouts reads its presets, the active preset where it is among them (none while the title
   * reads `CUSTOM`), and whether a previous layout is kept (plan W06, Design note 9).
   */
  report(): DockReport {
    const developmentBuild = this.#options.developmentBuild;
    const standing = new Set(this.#api.panels.map((panel) => panel.id));
    const further = PANEL_CATALOGUE.flatMap((entry) =>
      [...standing]
        .flatMap((id) => {
          const parsed = parseInstanceId(id);
          return parsed !== null && parsed.panel === entry.id && parsed.copy > 1
            ? [parsed.copy]
            : [];
        })
        .toSorted((a, b) => a - b)
        .map((copy) => ({
          id: instanceId(entry.id, copy),
          shown: true,
          available: panelAvailable(entry, developmentBuild),
        })),
    );
    const presets = menuPresets(this.#presets);
    return {
      panels: [
        ...PANEL_CATALOGUE.map((entry) => ({
          id: entry.id,
          shown: standing.has(entry.id),
          available: panelAvailable(entry, developmentBuild),
        })),
        ...further,
      ],
      popouts: popoutReports(this.#api, this.#options.remPx()),
      locked: this.#lock.get(),
      presets,
      activePreset: presets.some((preset) => preset.name === this.#activePreset)
        ? this.#activePreset
        : null,
      hasPrevious: this.#previous !== null,
    };
  }

  /**
   * Runs a command from main's menu (`onMenuCommand`) or the renderer's own (plan W07), its panel
   * read first: one this build or the instance grammar doesn't know does nothing; `close-popout`
   * docks back the popout of its name (plan W03); `move-panel` and `resize-group` are the keyboard's
   * move and resize. The report follows.
   *
   * @remarks
   * While the view is locked a command the lock refuses is dropped, one sent before main drew the
   * menu again among them (plan W04, Design note 5). `set-lock` sets the lock and reports and saves
   * at once, since Dockview tells no layout change for it, and leaves the station title as it
   * stands (Design note 7). Applying a preset, Reset to Default and Restore Previous Layout run as
   * wholesale changes, one at a time, each reported once it ends (plan W06, Design note 9).
   */
  run(command: DockCommand): void {
    if (this.#lock.get() && lockRefuses(command)) {
      return;
    }
    switch (command.kind) {
      case "toggle-panel": {
        const instance = this.#instanceOf(command.panel);
        if (instance !== null) {
          this.toggle(instance);
        }
        break;
      }
      case "new-copy":
        if (isPanelId(command.panel)) {
          this.newCopy(command.panel);
        }
        break;
      case "focus-panel": {
        const instance = this.#instanceOf(command.panel);
        if (instance !== null) {
          this.focus(instance);
        }
        break;
      }
      case "close-popout":
        this.#closePopout(command.name);
        break;
      case "move-panel":
        // It reports as it runs.
        void this.movePanel(command).catch((error: unknown) => {
          console.warn(`dock: ${command.panel} could not be moved`, error);
        });
        return;
      case "resize-group":
        this.#resizeGroup(command.group, command.direction);
        break;
      case "set-lock":
        this.#lock.set(command.locked);
        this.flush();
        return;
      case "set-interface-scale":
        // Every dock document's root font size, then the panels' minimums at the main document's
        // new rem (plan W03, Design note 14; W02's Design note 12), laid out again so that they
        // bind at once.
        setInterfaceScale(command.scale);
        this.#applyRegistry();
        this.#api.layout(this.#api.width, this.#api.height, true);
        break;
      case "apply-preset":
        this.#change({ kind: "preset", name: command.name });
        return;
      case "reset-layout":
        this.#change({ kind: "reset" });
        return;
      case "restore-previous":
        this.#change({ kind: "restore-previous" });
        return;
      case "save-preset":
      case "delete-preset":
        // The main window's layout bar takes these before the dock (plan W06, Design note 10);
        // neither changes the dock until the bar has written the presets.
        return;
      case "import-layout":
        void this.#importLayout().catch((error: unknown) => {
          console.error("dock: a layout could not be imported", error);
        });
        return;
      case "export-layout":
        void this.#exportLayout().catch((error: unknown) => {
          console.error("dock: the layout could not be exported", error);
        });
        return;
    }
    this.#sendReport();
  }

  /**
   * Tells `onOutcome` each outcome the layout bar states (plan W06, Design notes 10 and 11): a
   * wholesale change that failed (`LAYOUT NOT APPLIED: <why>`, or the lock's refusal), an import's
   * and an export's, and a pop out whose window did not open (W07.T5.b); with none watching, each
   * is logged.
   *
   * @returns Stops the watch.
   */
  watchOutcomes(onOutcome: (outcome: DockOutcome) => void): () => void {
    const watcher = (outcome: DockOutcome): void => {
      onOutcome(outcome);
    };
    this.#outcomeWatchers.add(watcher);
    return () => {
      this.#outcomeWatchers.delete(watcher);
    };
  }

  /** Tells the watchers `outcome`, or logs it where none watches; nothing once the dock has closed. */
  #tell(outcome: DockOutcome): void {
    if (this.#disposed) {
      return;
    }
    if (this.#outcomeWatchers.size === 0) {
      console.warn(`dock: ${outcome.text}`);
    }
    for (const watcher of this.#outcomeWatchers) {
      watcher(outcome);
    }
  }

  /**
   * The words for a wholesale change that failed: the lock's refusal where the lock came while it
   * waited (the UX ruling of 2026-12-11), else `<state>: <why>`.
   */
  #failedChange(state: string, reason: string): DockOutcome {
    return reason === LOCKED
      ? { text: VIEW_LOCKED_REFUSAL, standing: "plain", spoken: VIEW_LOCKED_REFUSAL_SPOKEN }
      : { text: `${state}: ${reason}`, standing: "plain" };
  }

  /**
   * The layout as it stands once the popouts a load is opening stand (`popoutRestorationPromise`,
   * plan W06, Design note 5): what Save Layout As… writes, so that a preset saved as its popouts
   * still open keeps them all (W06.T5's validation).
   */
  async savedOnceOpen(): Promise<SavedLayout> {
    await this.#api.popoutRestorationPromise;
    return this.saved();
  }

  /**
   * Titles the layout with `name`, the preset Save Layout As… has just written as `dockview` (plan
   * W06, Design note 8): the base preset, the baseline the arrangement written, and the active
   * preset while the dock still stands as it was written, `CUSTOM` where it has changed since.
   * Reports and saves at once.
   */
  savedAs(name: string, dockview: DockviewLayoutJson): void {
    if (this.#disposed) {
      return;
    }
    this.#basePreset = name;
    this.#baseline = dockview;
    this.#setActivePreset(sameArrangement(dockview, this.#kept()) ? name : null);
    this.flush();
  }

  /**
   * Writes the profile's presets as `change` makes them of those standing at its turn, after every
   * write asked before it has been answered (plan W06, W06.T5), and takes them once main answers
   * that they are written; so that no write is built from a list another is replacing.
   *
   * @param write - The preload's `writePresets`. One that rejects, main refusing the list, fails
   *   with a warning.
   * @returns The outcome, `failed` with nothing written where main gave no presets, since a list
   *   built from none would replace the profile's; it rejects only where `change` throws, a broken
   *   invariant.
   */
  writePresets(
    change: PresetsChange,
    write: (presets: ReadonlyArray<SavedPreset>) => Promise<PresetsWrite>,
  ): Promise<PresetsChangeOutcome> {
    const next = this.#presetWrites.then(() => this.#writePresets(change, write));
    this.#presetWrites = next.catch(() => undefined);
    return next;
  }

  /** Runs one presets change to its end. */
  async #writePresets(
    change: PresetsChange,
    write: (presets: ReadonlyArray<SavedPreset>) => Promise<PresetsWrite>,
  ): Promise<PresetsChangeOutcome> {
    if (!this.#presetsKnown) {
      console.warn("dock: the presets are not written, since main gave none to build them from");
      return { kind: "failed", reason: PRESETS_UNREAD };
    }
    const made = change(this.#presets);
    if (made.kind === "refused") {
      return made;
    }
    let answer: PresetsWrite;
    try {
      answer = await write(made.presets);
    } catch (error: unknown) {
      console.warn("dock: main refused the presets", error);
      return { kind: "failed", reason: PRESETS_REFUSED };
    }
    if (answer.kind === "failed") {
      console.warn(`dock: ${answer.reason}`);
      return { kind: "failed", reason: presetsReason(answer.reason) };
    }
    this.setPresets(made.presets);
    return { kind: "written", presets: made.presets };
  }

  /**
   * Runs a wholesale change, then reports whether or not it changed anything (plan W06, Design
   * note 9), so that a radio item its click checked but the dock refused is put right in one round
   * trip. A change that fails is told to the layout bar ({@link DockController.watchOutcomes}), or
   * logged where none watches, and one that breaks an invariant is logged as an error; once the dock
   * has closed, nothing is reported, told or logged.
   */
  #change(target: WholesaleTarget): void {
    void this.#changeThenReport(target).catch((error: unknown) => {
      console.error("dock: a wholesale change broke", error);
    });
  }

  /**
   * File > Import Layout… (plan W06, Design note 11): main's open dialog, then the file it read
   * loaded as a wholesale change, its outcome told to the layout bar, and a report after it,
   * whatever it changed. A clean import shows only in the layout; one that left panels out says how
   * many, and a file main refused says why.
   */
  async #importLayout(): Promise<void> {
    const bridge = this.#options.bridge;
    if (bridge === null) {
      return;
    }
    let answer: LayoutImport;
    try {
      answer = await bridge.importLayout();
    } catch (error: unknown) {
      console.warn("dock: main refused the import", error);
      this.#tell({ text: "LAYOUT NOT IMPORTED: the file could not be read", standing: "plain" });
      return;
    }
    switch (answer.kind) {
      case "canceled":
        return;
      case "refused":
        this.#tell({
          text: `LAYOUT NOT IMPORTED: ${answer.fileName} ${answer.reason}`,
          standing: "plain",
        });
        return;
      case "imported":
        break;
    }
    try {
      const outcome = await this.#wholesale({ kind: "import", layout: answer.layout });
      if (outcome.kind === "failed") {
        // The lock's own refusal, or Dockview's: an import's other failure, the dock closed, is untold.
        this.#tell(
          outcome.reason === UNBUILT
            ? {
                text: `LAYOUT NOT IMPORTED: ${answer.fileName} could not be built`,
                standing: "plain",
              }
            : this.#failedChange("LAYOUT NOT IMPORTED", outcome.reason),
        );
      } else if (answer.leftOut > 0) {
        this.#tell({
          text: `LAYOUT IMPORTED: ${answer.fileName}, ${panelsCount(answer.leftOut)} not in this build left out`,
          standing: "plain",
        });
      }
    } finally {
      if (!this.#disposed) {
        this.#reportedText = null;
        this.#sendReport();
      }
    }
  }

  /**
   * File > Export Layout… (plan W06, Design note 11): the layout as it stands handed to main's save
   * dialog, and its outcome told to the layout bar. Nothing of the dock changes.
   */
  async #exportLayout(): Promise<void> {
    const bridge = this.#options.bridge;
    if (bridge === null) {
      return;
    }
    let answer: LayoutExport;
    try {
      answer = await bridge.exportLayout(this.saved());
    } catch (error: unknown) {
      console.warn("dock: main refused the export", error);
      answer = { kind: "failed", reason: "the layout could not be written" };
    }
    switch (answer.kind) {
      case "canceled":
        break;
      case "exported":
        this.#tell({ text: `LAYOUT EXPORTED: ${answer.fileName}`, standing: "plain" });
        break;
      case "failed":
        this.#tell({ text: `LAYOUT NOT EXPORTED: ${answer.reason}`, standing: "fault" });
        break;
    }
  }

  /** Runs `target`'s wholesale change, then reports, whatever it changed, while the dock stands. */
  async #changeThenReport(target: WholesaleTarget): Promise<void> {
    try {
      const outcome = await this.#wholesale(target);
      // A dock that has closed has no change to tell of (`#tell`).
      if (outcome.kind === "failed") {
        this.#tell(this.#failedChange("LAYOUT NOT APPLIED", outcome.reason));
      }
    } finally {
      if (!this.#disposed) {
        this.#reportedText = null;
        this.#sendReport();
      }
    }
  }

  /**
   * Docks the popout named `name` back whole (plan W03, Design note 18): its window closed, as Dock
   * Back of all a popout holds closes it, so that Dockview puts each of its groups back once. A
   * name no popout of the dock bears is let be.
   */
  #closePopout(name: string): void {
    const group = this.#api.groups.find((each) => popoutNameOf(each) === name);
    if (group !== undefined) {
      popoutWindowOf(group)?.close();
    }
  }

  /**
   * Moves a shown panel by the keyboard's move (plan W07, Design note 4), as a drag would: into a
   * group's strip, last, or split to a side of it, in any window; or pops it out. Its tab then takes
   * the focus, through {@link focus}, which raises a popout, since Dockview moves none.
   *
   * @remarks
   * Dockview's `moveTo` takes the drop's path (`_doMoveGroupOrPanel`): a new group takes a fresh ID
   * and half the target's size, a side from a group of one moves that group, keeping its ID, but
   * for a popout's only group and for one carried into the popout it came from, whose tabs
   * `keepOriginsOut` moves into a fresh group (W03.T6), and a popout the move empties closes, by
   * W03's close path. The panel tells its location once, at the move's end
   * (`deferLocationChange`), so its host rebinds as after a drag. Dockview's layout change then
   * reads the places, the report, the save and the title. A group that no longer stands or is
   * hidden, such as one a popped-out group left, takes nothing, nor does the panel's own strip,
   * where it stands already.
   *
   * The move holds the announcer (W07.T1), the pop out until its window has opened, so that
   * Dockview's live region calls no lone group's change of window a dock back or a popout
   * (`_trackLocation`): the move's outcome is the dock's to speak (W07.T5.b).
   *
   * A move out of a popout into the main window has main raise it (W07.T5.c), as {@link focus}
   * raises a popout, since the popout's window kept the focus and a page can't take it. The window
   * a panel leaves gives its focus to a tab there (`handFocusOn`).
   */
  #movePanel(instance: PanelInstanceId, target: MoveTarget): Promise<boolean> {
    const panel = this.#api.getPanel(instance);
    if (panel === undefined) {
      return Promise.resolve(false);
    }
    let moved: Promise<boolean>;
    switch (target.kind) {
      case "pop-out":
        // W03's popOut gives its tab the focus once its window has opened.
        moved = this.#popOut(panel);
        break;
      case "group": {
        const group = this.#api.groups.find((each) => each.id === target.group);
        if (
          group === undefined ||
          !group.api.isVisible ||
          (target.side === "center" && group === panel.group)
        ) {
          return Promise.resolve(false);
        }
        const fromPopout = popoutNameOf(panel.group);
        const release = this.#announcer.hold();
        try {
          const move = (): void => {
            panel.api.moveTo(
              target.side === "center"
                ? { group, position: "center", index: group.panels.length }
                : { group, position: target.side },
            );
          };
          // A window the panel leaves keeps its focus on a tab there, not on its body (the third
          // validation of W07.T5.b); in its own window, the panel's tab takes it.
          if (group.element.ownerDocument === panel.group.element.ownerDocument) {
            move();
          } else {
            handFocusOn(this.#api, panel, move);
          }
          this.focus(instance);
        } finally {
          release();
        }
        if (fromPopout !== null && popoutNameOf(panel.group) === null) {
          void this.#options.bridge?.raiseMainWindow().catch((error: unknown) => {
            console.warn("dock: main could not raise the main window", error);
          });
        }
        moved = Promise.resolve(true);
        break;
      }
    }
    return moved;
  }

  /**
   * Runs the keyboard's move (plan W07, Design note 4), as {@link run}'s `move-panel` does, and
   * answers once it has whether the panel moved, a pop out once its window has opened (W03's
   * `popOut`), so that the move speaks its outcome then (W07.T5.b).
   *
   * @remarks
   * `false` covers the lock's refusal, a target gone and a window that failed to open. The move
   * speaks the first two; the third is the layout bar's to state (`watchPopoutFailures`), and the
   * move says nothing of it.
   */
  movePanel(command: MovePanelCommand): Promise<boolean> {
    if (this.#lock.get() && lockRefuses(command)) {
      return Promise.resolve(false);
    }
    const moved = this.#movePanel(command.panel, command.target);
    this.#sendReport();
    return moved;
  }

  /**
   * Moves an edge of the group `id` one step `direction` by the keyboard's resize (plan W07, Design
   * note 6): {@link RESIZE_STEP_REM} at its document's rem, in its window's grid, cut to what the
   * giver holds above its minimum. A group that no longer stands or is hidden moves nothing, nor
   * does one with no split across the axis.
   *
   * @remarks
   * Two calls, both lengths read before either: Dockview's split gives a view's change to its last
   * views first (`Splitview.relayout`), not to the neighbour, so the giver is set, then the taker,
   * and a third view takes the step and gives it back. Where the giver is the split's last, the
   * second call changes nothing. Each is the group's `setSize`, which checks nothing, so the lock's
   * refusal is {@link run}'s. A popout's grid tells no layout change for it, so the resize is a
   * change of geometry here, in every window: the title's comparison, then the save.
   */
  #resizeGroup(id: string, direction: ResizeDirection): void {
    const group = this.#api.groups.find((each) => each.id === id);
    const grid = gridHolding(this.#kept(), id);
    if (group === undefined || !group.api.isVisible || grid === null) {
      return;
    }
    const edge = resizeEdge(
      grid,
      id,
      direction,
      RESIZE_STEP_REM * rootRemPx(group.element.ownerDocument),
      (each, axis) => {
        const found = this.#api.groups.find((other) => other.id === each);
        if (found === undefined) {
          return 0;
        }
        return axis === "width" ? found.minimumWidth : found.minimumHeight;
      },
    );
    if (edge === null || edge.stepPx === 0) {
      return;
    }
    for (const side of [edge.giver, edge.taker]) {
      if (side !== null) {
        this.#api.groups
          .find((each) => each.id === side.group)
          ?.api.setSize(edge.axis === "width" ? { width: side.sizePx } : { height: side.sizePx });
      }
    }
    this.#layoutChanged(new Set<LayoutChangeReason>(["geometry"]));
  }

  /**
   * Pops `panel` out, the option's way or W03's `popOut` over the dock's API, the announcer held
   * until it settles.
   */
  #popOut(panel: IDockviewPanel): Promise<boolean> {
    const release = this.#announcer.hold();
    let popping: Promise<boolean>;
    try {
      popping = this.#options.popOut?.(panel) ?? popOut(this.#api, panel);
    } catch (error: unknown) {
      // Thrown before its window was asked for: nothing is under way to hold Dockview's words for.
      release();
      throw error;
    }
    return popping
      .catch((error: unknown) => {
        console.warn(`dock: ${panel.id} could not be popped out`, error);
        return false;
      })
      .finally(release);
  }

  /** The default layout of this build, in fresh groups. */
  defaultLayout(): DockviewLayoutJson {
    return defaultLayout(this.available, this.#options.newGroupId);
  }

  /** The default layout as a saved one, as `DEFAULT` with no hidden place: the first launch's. */
  defaultSaved(): SavedLayout {
    return {
      version: 1,
      dockview: this.defaultLayout(),
      hiddenPlaces: {},
      activePreset: DEFAULT_PRESET,
      locked: this.#lock.get(),
      basePreset: DEFAULT_PRESET,
      previous: null,
    };
  }

  /**
   * The layout as it stands (Design note 10): the kept part of Dockview's, each hidden first copy's
   * place, the active preset, `null` while the title reads `CUSTOM`, the client's lock, the base
   * preset and the previous layout (plan W06, Design notes 7 and 8).
   */
  saved(): SavedLayout {
    return {
      version: 1,
      dockview: this.#kept(),
      hiddenPlaces: Object.fromEntries(this.#hiddenPlaces),
      activePreset: this.#activePreset,
      locked: this.#lock.get(),
      basePreset: this.#basePreset,
      previous: this.#previous,
    };
  }

  /**
   * Reports and saves at once, a save pending or not: the main window's `pagehide`, and W03's
   * freeze at the quit.
   */
  flush(): void {
    this.#cancelSave();
    this.#sendReport();
    this.#save();
  }

  /**
   * Loads `layout` whole, the path of every wholesale load (W06's too), then sets each panel's
   * title and minimum from the registry again, since either may have changed since it was saved,
   * takes its hidden places, and takes its `activePreset` (`null` for `CUSTOM`) as the title while
   * the arrangement stands.
   *
   * @remarks
   * Dockview checks little of a layout and throws after emptying the dock on one it can't build,
   * so a refused layout gives the default in its place, with a warning. A place is taken only for
   * a first copy this build offers that the layout doesn't show. The dock's first layout counts as
   * saved: its load writes nothing back, so a refused file stays until the kept layout changes, a
   * tab switch included. Its `locked` is left as it is: the lock is the client's, which only
   * `MainWindow`'s first read takes, so a preset, an import or the previous layout keeps the
   * client's lock (plan W04, Design note 12). It takes the layout's base preset, `DEFAULT` where it
   * defaults, and its previous layout (plan W06, Design notes 7 and 8). A layout that holds popouts
   * is read back as the title's baseline only once they stand, so that a popout still opening, and
   * the layout changes it fires, are no difference. The dock's announcer is held until then too, so
   * that Dockview says nothing of the popouts reopening (plan W07, Design note 12).
   */
  restore(layout: SavedLayout): RestoreAnswer {
    // Dockview's announcements are held until the load's popouts have opened, which they do after
    // its quiet load, so that none is called shown or popped out (plan W07, Design note 12).
    const release = this.#announcer.hold();
    try {
      return this.#restoreHeld(layout);
    } finally {
      // The load's own restoration, which `fromJSON` began.
      void this.#api.popoutRestorationPromise.finally(release).catch((error: unknown) => {
        console.warn("dock: the restored popouts could not be awaited", error);
      });
    }
  }

  /** {@link restore}'s load, the announcer held. */
  #restoreHeld(layout: SavedLayout): RestoreAnswer {
    let answer: RestoreAnswer = "restored";
    try {
      // Each panel's renderer from the registry, which no file sets (plan W05, Design note 7).
      this.#api.fromJSON(
        withRegistryRenderers(
          dockviewLayout(layout.dockview, this.#options.newGroupId),
          PANEL_CATALOGUE,
        ),
      );
    } catch (error: unknown) {
      console.warn("dock: the layout could not be built, so the default layout stands", error);
      this.#loadDefault();
      answer = "defaulted";
    }
    this.#applyRegistry();
    // Laid out again at its size, forced, since the load laid it out before the minimums were set
    // and Dockview skips a layout at the size it stands at.
    this.#api.layout(this.#api.width, this.#api.height, true);
    // A layout is its own baseline, as it was saved still matching its preset. Dockview tells its
    // layout's changes a microtask late, the load's own among them, and those match it: the places
    // read now are the ones the late change finds, so the load hides nothing. Dockview opens the
    // popouts on timers of its own, so a layout holding any is read back only once they stand,
    // a popout still opening being no difference (plan W06, Design note 8).
    const kept = this.#kept();
    this.#loads += 1;
    const load = this.#loads;
    const popoutsOpen = answer === "restored" && (layout.dockview.popoutGroups?.length ?? 0) > 0;
    this.#baseline = popoutsOpen ? null : kept;
    if (popoutsOpen) {
      void this.#readBaselineOnceOpen(load).catch((error: unknown) => {
        console.warn("dock: the restored popouts could not be awaited", error);
      });
    }
    this.#places = placesOf(kept);
    this.#shownWindows = this.#popoutWindowsOfPanels();
    this.#hiddenPlaces.clear();
    this.#hiddenWindows.clear();
    // A show still waiting on main's answer was of the layout this one replaces.
    this.#restoring.clear();
    if (answer === "restored") {
      for (const [panel, place] of Object.entries(layout.hiddenPlaces)) {
        if (isPanelId(panel) && this.available.includes(panel) && !this.isShown(panel)) {
          this.#hiddenPlaces.set(panel, place);
        }
      }
    }
    this.#basePreset = answer === "defaulted" ? DEFAULT_PRESET : layout.basePreset;
    this.#previous = layout.previous;
    // Last, since a change of the active preset reports, the base and previous layout with it.
    this.#setActivePreset(
      this.#held(answer === "defaulted" ? DEFAULT_PRESET : layout.activePreset),
    );
    this.#cancelSave();
    // The dock's first load counts as saved, so that it writes nothing back and a refused file
    // stays; a later one, W06's wholesale loads, saves once its own late change rests.
    this.#savedText ??= JSON.stringify(this.saved());
    this.#sendReport();
    return answer;
  }

  /** Reads the baseline of the load `load` once its popouts stand, while that load stands. */
  async #readBaselineOnceOpen(load: number): Promise<void> {
    await this.#api.popoutRestorationPromise;
    if (load === this.#loads && !this.#disposed) {
      this.#baseline = this.#kept();
    }
  }

  /**
   * Loads the default layout in place of a refused one.
   *
   * @throws Error where Dockview refuses the default too, a broken invariant.
   */
  #loadDefault(): void {
    try {
      this.#api.fromJSON(
        withRegistryRenderers(
          dockviewLayout(this.defaultLayout(), this.#options.newGroupId),
          PANEL_CATALOGUE,
        ),
      );
    } catch (error: unknown) {
      throw new Error("dock: Dockview refused the default layout", { cause: error });
    }
  }

  /**
   * Saves the layout at once at `page`'s `pagehide` (Design note 10), until the release it gives
   * is called, which also lets a pending save go: the dock's effect on the main window.
   */
  watchPage(page: Pick<Window, "addEventListener" | "removeEventListener">): () => void {
    page.addEventListener("pagehide", this.#pageHidden);
    return () => {
      page.removeEventListener("pagehide", this.#pageHidden);
      this.#cancelSave();
    };
  }

  /**
   * Takes each drag of a splitter by the pointer, in every dock document, as a change of geometry,
   * until the release it gives is called (plan W03, W03.T6): the title's comparison, then the save
   * once the layout rests.
   *
   * @remarks
   * A popout's grid tells Dockview's API nothing of its splitters, so without it a drag there was
   * saved only with the next change in the main grid. The main grid's drag is told by Dockview too,
   * and both make one save.
   */
  watchSashes(): () => void {
    return addDockDocumentSetup(this.#sashDragEnds);
  }

  /** Lets Dockview's events and a pending save go; the dock's disposal ends Dockview's. */
  dispose(): void {
    this.#disposed = true;
    this.#outcomeWatchers.clear();
    this.#layoutChange.dispose();
    for (const change of this.#popoutChanges) {
      change.dispose();
    }
    for (const move of this.#popoutMoves) {
      move.dispose();
    }
    this.#stopPopoutFailures();
    this.#stopOriginsOut();
    this.#stopGridSized();
    this.#stationWatchers.clear();
    this.#cancelSave();
  }

  /**
   * Reads the places after a structural change, whatever made it, and turns the title `CUSTOM` at
   * the first change of arrangement since the last load.
   */
  #layoutChanged(reasons: ReadonlySet<LayoutChangeReason>): void {
    if (reasons.has("structure")) {
      this.#readPlaces();
      this.#sendReport();
    }
    // Any change, a splitter's drag among them, saves once the layout rests (Design note 10).
    this.#scheduleSave();
    if (
      this.#activePreset !== null &&
      this.#baseline !== null &&
      (reasons.has("structure") || reasons.has("geometry")) &&
      !sameArrangement(this.#baseline, this.#kept())
    ) {
      this.#setActivePreset(null);
    }
  }

  /**
   * Reads where each shown panel stands, in the main grid or a popout (plan W03): a first copy gone
   * since the last read is hidden at the place it had, a further copy gone is discarded with its
   * state, and a panel shown again has no hidden place.
   */
  #readPlaces(): void {
    const now = placesOf(this.#kept());
    for (const [id, place] of this.#places) {
      const parsed = parseInstanceId(id);
      if (!now.has(id) && parsed !== null) {
        if (parsed.copy === 1) {
          this.#hiddenPlaces.set(parsed.panel, place);
          const left = this.#shownWindows.get(id);
          if (left === undefined) {
            this.#hiddenWindows.delete(parsed.panel);
          } else {
            this.#hiddenWindows.set(parsed.panel, left);
          }
        }
        this.#options.states.hidden(instanceId(parsed.panel, parsed.copy));
      }
    }
    for (const id of now.keys()) {
      const parsed = parseInstanceId(id);
      if (parsed !== null && parsed.copy === 1) {
        this.#hiddenPlaces.delete(parsed.panel);
        this.#hiddenWindows.delete(parsed.panel);
      }
    }
    this.#places = now;
    this.#shownWindows = this.#popoutWindowsOfPanels();
    this.#followStandingPopouts();
  }

  /**
   * Gives each hidden first copy whose popout still stands that window's box as it stands now
   * (W03.T8's second validation): a popout moved since the panel was hidden is saved at its new
   * box, so that after a restart the box still tells the popout the panel left.
   */
  #followStandingPopouts(): void {
    const standing = new Set(this.#shownWindows.values());
    for (const [panel, window] of this.#hiddenWindows) {
      const place = this.#hiddenPlaces.get(panel);
      if (place?.window.kind === "popout" && standing.has(window)) {
        const box = {
          left: window.screenX,
          top: window.screenY,
          width: window.innerWidth,
          height: window.innerHeight,
        };
        const was = place.window.box;
        if (
          box.left !== was.left ||
          box.top !== was.top ||
          box.width !== was.width ||
          box.height !== was.height
        ) {
          this.#hiddenPlaces.set(panel, { ...place, window: { kind: "popout", box } });
        }
      }
    }
  }

  /** The popout window each panel standing in one stands in, by panel ID. */
  #popoutWindowsOfPanels(): ReadonlyMap<string, Window> {
    const windows = new Map<string, Window>();
    for (const group of this.#api.groups) {
      const window = popoutWindowOf(group);
      if (window !== null) {
        for (const panel of group.panels) {
          windows.set(panel.id, window);
        }
      }
    }
    return windows;
  }

  /**
   * Where a first copy hidden from a popout is shown in that popout while it stands, beside the
   * active panel of one of its groups, or `null` where it has closed.
   *
   * @remarks
   * The popout is the window the panel left, while this run holds it; after a restart, a popout
   * standing at the place's very box, as Dockview reopened it there.
   */
  #standingPopoutOf(panel: PanelId, box: ScreenBox): ShowPosition | null {
    const left = this.#hiddenWindows.get(panel);
    const group = this.#api.groups.find((each) => {
      const window = popoutWindowOf(each);
      if (window === null || each.panels.length === 0) {
        return false;
      }
      return left === undefined
        ? window.screenX === box.left &&
            window.screenY === box.top &&
            window.innerWidth === box.width &&
            window.innerHeight === box.height
        : window === left;
    });
    const beside = group?.activePanel ?? group?.panels[0];
    return beside === undefined ? null : { kind: "split", panel: beside.id, side: "right" };
  }

  /** The kept part of Dockview's layout as it stands. */
  #kept(): DockviewLayoutJson {
    return keptLayout(this.#api.toJSON());
  }

  /**
   * The dock as showing reads it: its kept form's groups, and, as it stands, its strips' room and
   * its groups' heights (plan W07, W07.T2.b).
   */
  #shape(): DockShape {
    const strips = this.#options.strips;
    return dockShapeOf(this.#kept(), {
      full: (group, title) => {
        // `getGroup` gives Dockview's interface; the strips read the group itself.
        const found = this.#api.groups.find((each) => each.id === group);
        return found !== undefined && strips !== undefined && strips.full(found, [title]);
      },
      heightPx: (group) => this.#api.getGroup(group)?.height ?? 0,
      // The tallest of its panels' minimums, not Dockview's group minimum, its shown panel's
      // alone: a split below must hold any of its tabs shown (the review).
      minimumHeightPx: (group) => {
        const found = this.#api.getGroup(group);
        const remPx = this.#options.remPx();
        const minimums = (found?.panels ?? []).map((panel) => {
          const parsed = parseInstanceId(panel.id);
          return parsed === null ? 0 : catalogueEntry(parsed.panel).minimum.heightRem * remPx;
        });
        return Math.max(found?.minimumHeight ?? 0, ...minimums);
      },
    });
  }

  /** A first copy of `panel` as a show puts it: its tab's title and its minimum at the rem. */
  #shown(panel: PanelId): ShownPanel {
    return {
      title: instanceTitle(panel, 1),
      minimumHeightPx: catalogueEntry(panel).minimum.heightRem * this.#options.remPx(),
    };
  }

  /** Saves the layout {@link SAVE_DEBOUNCE_MS} after the last change, a pending save restarted. */
  #scheduleSave(): void {
    if (this.#options.bridge === null) {
      return;
    }
    this.#cancelSave();
    this.#saveTimer = setTimeout(() => {
      this.#saveTimer = null;
      this.#save();
    }, SAVE_DEBOUNCE_MS);
  }

  #cancelSave(): void {
    if (this.#saveTimer !== null) {
      clearTimeout(this.#saveTimer);
      this.#saveTimer = null;
    }
  }

  /** Hands main the layout as it stands where it differs from the last saved or restored. */
  #save(): void {
    const bridge = this.#options.bridge;
    if (bridge === null) {
      return;
    }
    const layout = this.saved();
    const text = JSON.stringify(layout);
    if (text === this.#savedText) {
      return;
    }
    this.#savedText = text;
    void bridge.saveLayout(layout).catch((error: unknown) => {
      console.warn("dock: main refused the dock's layout", error);
    });
  }

  /** The instance a command's panel names, or `null` where it names none. */
  #instanceOf(text: string): PanelInstanceId | null {
    const parsed = parseInstanceId(text);
    return parsed === null ? null : instanceId(parsed.panel, parsed.copy);
  }

  /**
   * Sends main the report where it differs from the last sent, with no timer: the menu lags one
   * round trip at most, and a change that alters no panel's standing sends nothing.
   */
  #sendReport(): void {
    const bridge = this.#options.bridge;
    if (bridge === null) {
      return;
    }
    const report = this.report();
    const text = JSON.stringify(report);
    if (text === this.#reportedText) {
      return;
    }
    this.#reportedText = text;
    void bridge.reportDock(report).catch((error: unknown) => {
      console.warn("dock: main refused the dock's report", error);
    });
  }

  /**
   * Whether showing at `position` puts the panel in a popout that stands: beside a neighbour there,
   * in the window it was hidden from or another.
   */
  #standsInPopout(position: ShowPosition): boolean {
    let group: string | undefined;
    switch (position.kind) {
      case "group":
        group = position.group;
        break;
      case "split":
        group = this.#api.getPanel(position.panel)?.group.id;
        break;
      case "main-right":
        group = undefined;
        break;
    }
    return group !== undefined && this.#api.getGroup(group)?.api.location.type === "popout";
  }

  /**
   * Shows a first copy hidden from a popout that has closed (Design note 13): main is asked where
   * the popout's box stands now, and the panel is added by W02's rule, then popped out at once at
   * the box clamped onto a connected display, or left in the main window where the box's display
   * is gone, main refuses, or there is no bridge.
   *
   * @remarks
   * A show of the panel while main is asked does nothing more, and one that the dock has shown
   * meanwhile, a load since (`restore`), a controller disposed, or a lock that came while main
   * answered (plan W04, the ruling val-w01-t2), adds nothing. The dock may change
   * while main answers, so the place is read again then. Where the popout can't open, Dockview leaves the panel where it
   * was added and the dock's watch logs why.
   */
  #showInPopout(panel: PanelId, box: ScreenBox): void {
    const bridge = this.#options.bridge;
    if (bridge === null) {
      this.#addCopy(
        panel,
        1,
        showPosition(this.#hiddenPlaces.get(panel), this.#shape(), this.#shown(panel)),
      );
      return;
    }
    if (this.#restoring.has(panel)) {
      return;
    }
    this.#restoring.add(panel);
    const show = (answer: RestoredBox): void => {
      // A load since the ask (`restore`) forgot it. A lock that came while main answered drops it
      // (plan W04, the ruling val-w01-t2): no window was asked for yet.
      if (
        !this.#restoring.delete(panel) ||
        this.#disposed ||
        this.isShown(panel) ||
        this.#lock.get()
      ) {
        return;
      }
      const added = this.#addCopy(
        panel,
        1,
        showPosition(this.#hiddenPlaces.get(panel), this.#shape(), this.#shown(panel)),
      );
      if (answer.kind === "connected") {
        void popOut(this.#api, added, answer.box).catch((error: unknown) => {
          console.warn(`dock: ${panel} could not be popped out again`, error);
        });
      }
      this.#sendReport();
    };
    void bridge
      .restoredBox(box)
      .catch((error: unknown): RestoredBox => {
        console.warn(`dock: main refused the box of ${panel}'s popout`, error);
        return { kind: "gone" };
      })
      .then(show)
      .catch((error: unknown) => {
        this.#restoring.delete(panel);
        console.warn(`dock: ${panel} could not be shown again`, error);
      });
  }

  /** Adds a copy of `panel` at `position`, titled, sized and rendered as the registry has it. */
  #addCopy(panel: PanelId, copy: number, position: ShowPosition): IDockviewPanel {
    const entry = catalogueEntry(panel);
    const { minimum } = entry;
    const remPx = this.#options.remPx();
    const added = this.#api.addPanel({
      id: instanceId(panel, copy),
      component: panel,
      title: instanceTitle(panel, copy),
      renderer: panelRenderer(entry),
      minimumWidth: minimum.widthRem * remPx,
      minimumHeight: minimum.heightRem * remPx,
      position: positionOf(position),
    });
    this.#readPlaces();
    return added;
  }

  /**
   * `name` as the active preset where the profile holds it, or none, `CUSTOM`, where it holds no
   * such preset any longer (the W06.T3 validator's ruling): a restored layout's, or a previous
   * layout's, named for a preset since deleted. Before main has given the presets, any name holds.
   */
  #held(name: string | null): string | null {
    return !this.#presetsKnown ||
      name === null ||
      menuPresets(this.#presets).some((preset) => preset.name === name)
      ? name
      : null;
  }

  /**
   * Sets the active preset, telling the station title's watchers, and main, whose Station Layouts
   * checks it (plan W06, Design note 9), where it changes.
   */
  #setActivePreset(next: string | null): void {
    if (next !== this.#activePreset) {
      this.#activePreset = next;
      for (const watcher of this.#stationWatchers) {
        watcher();
      }
      this.#sendReport();
    }
  }

  /**
   * Sets every panel's title and minimum, its `minimum` in rem at the main document's rem, from the
   * registry.
   *
   * @remarks
   * Through the panel's state, since 8.11.1's `DockviewPanel` takes its minimum from its options or
   * its state alone: its API's `setConstraints` reaches no listener.
   */
  #applyRegistry(): void {
    const remPx = this.#options.remPx();
    for (const panel of this.#api.panels) {
      const parsed = parseInstanceId(panel.id);
      if (parsed !== null) {
        const { minimum } = catalogueEntry(parsed.panel);
        panel.updateFromStateModel({
          ...panel.toJSON(),
          title: instanceTitle(parsed.panel, parsed.copy),
          minimumWidth: minimum.widthRem * remPx,
          minimumHeight: minimum.heightRem * remPx,
        });
      }
    }
  }
}
