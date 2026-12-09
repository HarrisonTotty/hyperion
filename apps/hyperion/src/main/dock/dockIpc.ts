/**
 * The dock's channels in the main process (plan W02, W02.T7.a; Design notes 9 and 13): the
 * renderer's report in, the menu's commands out.
 *
 * @remarks
 * Every handler accepts the main window's main frame alone (`isOwnPage`), so that neither the
 * development console, which loads the same page, nor a frame inside the main window reaches it,
 * and reads its arguments as `unknown`. The preload repeats the channels' names
 * (`preload/dockApi.ts`'s `DOCK_CHANNEL_NAMES`), since it is bundled apart; `dockApi.test.ts`
 * holds them equal. T8.a adds the layout's two.
 */

import type { DockReport, MenuCommand } from "../../preload/api";
import { parseDockReport } from "./parseDockReport";

/** The dock's channels. */
export const DOCK_CHANNELS = {
  report: "hyperion:dock:report",
  menuCommand: "hyperion:dock:menu-command",
} as const;

/** A dock call refused: from another frame than the main window's, or out of shape. */
export class DockCallRefused extends Error {
  override readonly name = "DockCallRefused";
}

/** What the dock's handlers need: `ipcMain.handle`, the sender check, and main's side. */
export interface DockHandlerDeps<E> {
  readonly handle: (channel: string, listener: (event: E, ...args: unknown[]) => unknown) => void;
  /** Whether `event` comes from the main window's main frame, at its page (`isOwnPage`). */
  readonly isSender: (event: E) => boolean;
  /** Takes a report main has accepted: kept as the menu's, and the menu drawn again. */
  readonly onReport: (report: DockReport) => void;
  /** Tells a refused call, one line, in the main process, where its details stay. */
  readonly log: (line: string) => void;
}

/**
 * Registers the dock's handlers, once a process: each refuses a call from any frame but the main
 * window's main frame, and a report out of shape, with a log line here and a refusal there that
 * names the channel alone.
 */
export function registerDockHandlers<E>(deps: DockHandlerDeps<E>): void {
  deps.handle(DOCK_CHANNELS.report, (event, report) => {
    if (!deps.isSender(event)) {
      deps.log(`dock: ${DOCK_CHANNELS.report} refused: not the main window's page`);
      throw new DockCallRefused(`${DOCK_CHANNELS.report} refused: not the main window's page`);
    }
    const read = parseDockReport(report);
    if (read.kind === "refused") {
      deps.log(`dock: a report is refused: ${read.reason}`);
      throw new DockCallRefused(`${DOCK_CHANNELS.report} refused: the report is out of shape`);
    }
    deps.onReport(read.report);
    return undefined;
  });
}

/** The part of the main window's `webContents` a command is sent through. */
export interface MenuCommandTarget {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
}

/** Sends the dock a command from the menu, while its window stands. */
export function sendMenuCommand(contents: MenuCommandTarget, command: MenuCommand): void {
  if (!contents.isDestroyed()) {
    contents.send(DOCK_CHANNELS.menuCommand, command);
  }
}
