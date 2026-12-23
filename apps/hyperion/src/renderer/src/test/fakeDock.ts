/**
 * A fake of the preload's dock functions (plan W02, W02.T7.a and T8.a), for the renderer's tests:
 * it keeps every report and every layout saved, sends commands as main's menu would, and answers
 * `loadLayout` with the layout it is given; `loadPresets` answers the presets it is given, and each
 * `writePresets` is kept and answered written, or as the test answers it (plan W06, W06.T2 and T5).
 */

import type {
  DockApi,
  DisplayReading,
  DockReport,
  InterfaceScale,
  LayoutAnswer,
  LayoutExport,
  LayoutImport,
  MenuCommand,
  PresetsWrite,
  SavedLayout,
  SavedPreset,
} from "../../../preload/api";
import type { TearOutAnswer, TearOutRequest } from "../../../preload/api";
import type { RestoredBox, ScreenBox } from "../../../preload/api";

/** The fake dock functions, with what the renderer sent through them and a way to send it commands. */
export interface FakeDock {
  /** The functions, for `HyperionApi.dock`. */
  readonly api: DockApi;
  /** Every report the renderer sent, oldest first. */
  readonly reports: ReadonlyArray<DockReport>;
  /** Every layout the renderer saved, oldest first. */
  readonly saved: ReadonlyArray<SavedLayout>;
  /** Every list of presets the renderer wrote, oldest first. */
  readonly presetWrites: ReadonlyArray<ReadonlyArray<SavedPreset>>;
  /** Every layout the renderer asked main to export, oldest first (plan W06, W06.T6). */
  readonly exported: ReadonlyArray<SavedLayout>;
  /** Every popout name the renderer asked main to close, oldest first (plan W03). */
  readonly closed: ReadonlyArray<string>;
  /** Every popout name the renderer asked main to raise, oldest first. */
  readonly raised: ReadonlyArray<string>;
  /** How many times the renderer asked main to raise the main window (plan W07, W07.T5.c). */
  readonly mainRaises: () => number;
  /** Every tear-out the renderer asked main about, oldest first (plan W03, W03.T7). */
  readonly tearOuts: ReadonlyArray<TearOutRequest>;
  /** Every closed popout's box the renderer asked main about, oldest first (plan W03, W03.T8). */
  readonly restoredBoxes: ReadonlyArray<ScreenBox>;
  /** Every box the renderer asked main the display of, oldest first (plan W05). */
  readonly displayBoxes: ReadonlyArray<ScreenBox>;
  /** How many listeners `onMenuCommand` holds now. */
  readonly listeners: () => number;
  /** Sends `command` to every listener, as main's menu does on a click. */
  readonly send: (command: MenuCommand) => void;
}

/** A refusal's message as the renderer gets it through Electron's `invoke`. */
function refusal(call: string, why: string): string {
  const channel = `hyperion:dock:${call}`;
  return `Error invoking remote method '${channel}': DockCallRefused: ${channel} refused: ${why}`;
}

/** What the fake answers and refuses. */
export interface FakeDockOptions {
  /** `loadLayout`'s answer, or a promise of it to answer later: the default unless given. */
  readonly layout?: LayoutAnswer | Promise<LayoutAnswer>;
  /** Whether `reportDock` rejects, as main does a report it refuses. */
  readonly refuseReports?: boolean;
  /** Whether `saveLayout` rejects, as main does a layout it refuses. */
  readonly refuseSaves?: boolean;
  /** `loadPresets`' answer: none unless given. */
  readonly presets?: ReadonlyArray<SavedPreset>;
  /** How `writePresets` answers each write, kept first: written at once unless given (W06.T5). */
  readonly writePresets?: (presets: ReadonlyArray<SavedPreset>) => Promise<PresetsWrite>;
  /** `importLayout`'s answer: nothing chosen unless given (W06.T6). */
  readonly importLayout?: () => Promise<LayoutImport>;
  /** How `exportLayout` answers each export, kept first: nothing chosen unless given. */
  readonly exportLayout?: (layout: SavedLayout) => Promise<LayoutExport>;
  /** `tearOut`'s answer: inside unless given. */
  readonly tearOut?: TearOutAnswer;
  /**
   * `restoredBox`'s answer, or `refused` to reject as main does a box it refuses: unless given,
   * `connected` at the box asked about, as main clamps one.
   */
  readonly restoredBox?: RestoredBox | "refused";
  /** `interfaceScale`'s answer (plan W03): 100% unless given. */
  readonly interfaceScale?: InterfaceScale;
  /** `displayAt`'s answer (plan W05): a 60 Hz display at a ratio of 1 unless given. */
  readonly display?: DisplayReading | null;
}

/** The fake dock functions. */
export function fakeDock(options: FakeDockOptions = {}): FakeDock {
  const {
    layout = { kind: "default" },
    refuseReports = false,
    refuseSaves = false,
    presets = [],
    interfaceScale = 1,
  } = options;
  const reports: DockReport[] = [];
  const saved: SavedLayout[] = [];
  const presetWrites: Array<ReadonlyArray<SavedPreset>> = [];
  const exported: SavedLayout[] = [];
  const closed: string[] = [];
  const raised: string[] = [];
  let mainRaises = 0;
  const tearOuts: TearOutRequest[] = [];
  const restoredBoxes: ScreenBox[] = [];
  const displayBoxes: ScreenBox[] = [];
  const listeners = new Set<(command: MenuCommand) => void>();
  return {
    api: {
      reportDock: (report) => {
        reports.push(report);
        return refuseReports
          ? Promise.reject(new Error(refusal("report", "the report is out of shape")))
          : Promise.resolve();
      },
      onMenuCommand: (listener) => {
        // A fresh wrapper, so that one listener given twice is two subscriptions, as on the bridge.
        const subscribed = (command: MenuCommand): void => {
          listener(command);
        };
        listeners.add(subscribed);
        return () => {
          listeners.delete(subscribed);
        };
      },
      loadLayout: () => Promise.resolve(layout),
      saveLayout: (given) => {
        saved.push(given);
        return refuseSaves
          ? Promise.reject(new Error(refusal("save-layout", "the layout is out of shape")))
          : Promise.resolve();
      },
      loadPresets: () => Promise.resolve(presets),
      importLayout: () => options.importLayout?.() ?? Promise.resolve({ kind: "canceled" }),
      exportLayout: (given) => {
        exported.push(given);
        return options.exportLayout?.(given) ?? Promise.resolve({ kind: "canceled" });
      },
      writePresets: (given) => {
        presetWrites.push(given);
        return options.writePresets?.(given) ?? Promise.resolve({ kind: "written" });
      },
      closePopout: (name) => {
        closed.push(name);
        return Promise.resolve();
      },
      raisePopout: (name) => {
        raised.push(name);
        return Promise.resolve();
      },
      raiseMainWindow: () => {
        mainRaises += 1;
        return Promise.resolve();
      },
      tearOut: (request) => {
        tearOuts.push(request);
        return Promise.resolve(options.tearOut ?? { kind: "inside" });
      },
      restoredBox: (box) => {
        restoredBoxes.push(box);
        const answer = options.restoredBox ?? { kind: "connected", box };
        return answer === "refused"
          ? Promise.reject(new Error(refusal("restored-box", "the box is out of shape")))
          : Promise.resolve(answer);
      },
      interfaceScale: () => Promise.resolve(interfaceScale),
      displayAt: (box) => {
        displayBoxes.push(box);
        return Promise.resolve(
          options.display === undefined
            ? { label: "", refreshHz: 60, scaleFactor: 1 }
            : options.display,
        );
      },
    },
    reports,
    saved,
    presetWrites,
    exported,
    closed,
    raised,
    mainRaises: () => mainRaises,
    tearOuts,
    restoredBoxes,
    displayBoxes,
    listeners: () => listeners.size,
    send: (command) => {
      for (const listener of listeners) {
        listener(command);
      }
    },
  };
}
