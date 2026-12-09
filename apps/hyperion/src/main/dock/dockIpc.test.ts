import { describe, expect, it, vi } from "vitest";

import type { DockReport } from "../../preload/api";
import { isOwnPage, type SenderFrame } from "../ipcSender";
import {
  dispatchMenuCommand,
  DOCK_CHANNELS,
  type DockHandlerDeps,
  registerDockHandlers,
  sendMenuCommand,
} from "./dockIpc";

const PAGE = "app://hyperion/index.html";

/** An IPC event as the handlers read it: the frame that sent it. */
interface FakeEvent {
  readonly senderFrame: SenderFrame | null;
}

/**
 * The dock's handlers registered over a fake `ipcMain`, the main window's main frame `main`, over
 * `layouts` or a store that keeps nothing.
 */
function registered(
  main: SenderFrame,
  layouts?: DockHandlerDeps<FakeEvent>["layouts"],
): {
  readonly call: (channel: string, event: FakeEvent, ...args: unknown[]) => unknown;
  readonly reports: DockReport[];
  readonly logged: string[];
} {
  const handlers = new Map<string, (event: FakeEvent, ...args: unknown[]) => unknown>();
  const reports: DockReport[] = [];
  const logged: string[] = [];
  registerDockHandlers<FakeEvent>({
    handle: (channel, listener) => {
      handlers.set(channel, listener);
    },
    isSender: (event) => isOwnPage(event.senderFrame, PAGE, main),
    onReport: (report) => {
      reports.push(report);
    },
    layouts: layouts ?? {
      load: () => ({ kind: "default" }),
      save: () => ({ kind: "saved" }),
    },
    log: (line) => {
      logged.push(line);
    },
  });
  return {
    call: (channel, event, ...args) => {
      const handler = handlers.get(channel);
      if (handler === undefined) {
        throw new Error(`no handler on ${channel}`);
      }
      return handler(event, ...args);
    },
    reports,
    logged,
  };
}

const REPORT: DockReport = { panels: [{ id: "test-pattern", shown: true, available: true }] };

describe("the dock's channels in main", () => {
  it("refuses a report from any frame but the main window's main frame", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const refusals = [
      // The development console, whose page is the same; a frame inside the main window; another
      // page; a frame gone.
      { senderFrame: { url: PAGE } },
      { senderFrame: { url: `${PAGE}#frame` } },
      { senderFrame: { url: "https://example.com/" } },
      { senderFrame: null },
    ].map((event) => {
      try {
        dock.call(DOCK_CHANNELS.report, event, REPORT);
        return "accepted";
      } catch (error: unknown) {
        return error instanceof Error ? error.name : "thrown";
      }
    });
    dock.call(DOCK_CHANNELS.report, { senderFrame: main }, REPORT);

    expect([refusals, dock.reports]).toEqual([
      ["DockCallRefused", "DockCallRefused", "DockCallRefused", "DockCallRefused"],
      [REPORT],
    ]);
  });

  it("refuses a report out of shape, with a line in main's log", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect(() =>
      dock.call(DOCK_CHANNELS.report, { senderFrame: main }, { panels: [{ id: "x:y" }] }),
    ).toThrow("hyperion:dock:report refused: the report is out of shape");
    expect([dock.reports, dock.logged]).toEqual([
      [],
      ["dock: a report is refused: panel 0's ID \"x:y\" names no panel's copy"],
    ]);
  });

  it("answers loadLayout from the layout store", () => {
    const main = { url: PAGE };
    const dock = registered(main, {
      load: () => ({ kind: "default" }),
      save: () => ({ kind: "saved" }),
    });

    expect(dock.call(DOCK_CHANNELS.loadLayout, { senderFrame: main })).toEqual({
      kind: "default",
    });
  });

  it("refuses a save the layout store refuses", () => {
    const main = { url: PAGE };
    const dock = registered(main, {
      load: () => ({ kind: "default" }),
      save: () => ({ kind: "refused", reason: "its grid's root is not a branch" }),
    });

    expect(() =>
      dock.call(DOCK_CHANNELS.saveLayout, { senderFrame: main }, { version: 1 }),
    ).toThrow("hyperion:dock:save-layout refused: the layout is out of shape");
  });

  it("refuses the layout's calls from another frame, a save reaching no store", () => {
    const saves: unknown[] = [];
    const dock = registered(
      { url: PAGE },
      {
        load: () => ({ kind: "default" }),
        save: (value) => {
          saves.push(value);
          return { kind: "saved" };
        },
      },
    );
    const refusals = [DOCK_CHANNELS.loadLayout, DOCK_CHANNELS.saveLayout].map((channel) => {
      try {
        dock.call(channel, { senderFrame: { url: PAGE } }, { version: 1 });
        return "accepted";
      } catch (error: unknown) {
        return error instanceof Error ? error.message : "thrown";
      }
    });

    expect([refusals, saves]).toEqual([
      [
        "hyperion:dock:load-layout refused: not the main window's page",
        "hyperion:dock:save-layout refused: not the main window's page",
      ],
      [],
    ]);
  });

  it("rebuilds the menu from the last report after it dispatches a command", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    dock.call(DOCK_CHANNELS.report, { senderFrame: main }, REPORT);
    const sent: unknown[][] = [];
    const drawnFrom: Array<DockReport | undefined> = [];
    dispatchMenuCommand(
      { isDestroyed: () => false, send: (...args) => sent.push(args) },
      { kind: "toggle-panel", panel: "test-pattern" },
      () => {
        drawnFrom.push(dock.reports.at(-1));
      },
    );

    expect([sent, drawnFrom]).toEqual([
      [[DOCK_CHANNELS.menuCommand, { kind: "toggle-panel", panel: "test-pattern" }]],
      [REPORT],
    ]);
  });

  it("sends a command on its channel while the main window stands", () => {
    const send = vi.fn<(channel: string, ...args: unknown[]) => void>();
    let destroyed = false;
    const contents = { isDestroyed: () => destroyed, send };
    sendMenuCommand(contents, { kind: "toggle-panel", panel: "list-test" });
    destroyed = true;
    sendMenuCommand(contents, { kind: "toggle-panel", panel: "list-test" });

    expect(send.mock.calls).toEqual([
      [DOCK_CHANNELS.menuCommand, { kind: "toggle-panel", panel: "list-test" }],
    ]);
  });
});
