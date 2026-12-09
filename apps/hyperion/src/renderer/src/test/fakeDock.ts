/**
 * A fake of the preload's dock functions (plan W02, W02.T7.a), for the renderer's tests: it keeps
 * every report, sends commands as main's menu would, and answers nothing it isn't told to.
 */

import type { DockApi, DockReport, MenuCommand } from "../../../preload/api";

/** The fake dock functions, with what the renderer sent through them and a way to send it commands. */
export interface FakeDock {
  /** The functions, for `HyperionApi.dock`. */
  readonly api: DockApi;
  /** Every report the renderer sent, oldest first. */
  readonly reports: ReadonlyArray<DockReport>;
  /** How many listeners `onMenuCommand` holds now. */
  readonly listeners: () => number;
  /** Sends `command` to every listener, as main's menu does on a click. */
  readonly send: (command: MenuCommand) => void;
}

/**
 * The fake dock functions.
 *
 * @param refuseReports - Whether `reportDock` rejects, as main does a report it refuses.
 */
export function fakeDock(refuseReports = false): FakeDock {
  const reports: DockReport[] = [];
  const listeners = new Set<(command: MenuCommand) => void>();
  return {
    api: {
      reportDock: (report) => {
        reports.push(report);
        return refuseReports
          ? Promise.reject(new Error("hyperion:dock:report refused: the report is out of shape"))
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
    },
    reports,
    listeners: () => listeners.size,
    send: (command) => {
      for (const listener of listeners) {
        listener(command);
      }
    },
  };
}
