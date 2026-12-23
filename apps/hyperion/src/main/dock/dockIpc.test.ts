import { describe, expect, it, vi } from "vitest";

import type { DockReport, SavedLayout, SavedPreset } from "../../preload/api";
import type { ScreenBox, TearOutRequest } from "../../preload/api";
import { DOCK_WROTE, SAVED } from "../fixtures/dockLayout";
import { isOwnPage, type SenderFrame } from "../ipcSender";
import type { FocusedWindow } from "../menu/focusedWindow";
import {
  dispatchMenuCommand,
  DOCK_CHANNELS,
  DockCallRefused,
  type DockHandlerDeps,
  LockCopy,
  registerDockHandlers,
  sendMenuCommand,
} from "./dockIpc";
import { PresetStore } from "./presets";

const PAGE = "app://hyperion/index.html";

/** An IPC event as the handlers read it: the frame that sent it. */
interface FakeEvent {
  readonly senderFrame: SenderFrame | null;
}

/** The popouts main tracks in the handlers' tests, each window named `popout <name>`. */
const TRACKED_POPOUTS: ReadonlySet<string> = new Set(["popout-g1"]);

/**
 * The dock's handlers registered over a fake `ipcMain`, the main window's main frame `main`, over
 * `layouts` and `presets` or stores that keep nothing, `lock` or an unlocked copy of its own,
 * `focused` as the window that has the focus, the main window unless given, and a main window
 * minimized where `minimized` says so.
 */
function registered(
  main: SenderFrame,
  layouts?: DockHandlerDeps<FakeEvent>["layouts"],
  presets?: DockHandlerDeps<FakeEvent>["presets"],
  lock: LockCopy = new LockCopy({ kind: "default" }),
  focused: FocusedWindow = { kind: "main" },
  minimized = false,
): {
  readonly call: (channel: string, event: FakeEvent, ...args: unknown[]) => unknown;
  readonly reports: DockReport[];
  /** Main's copy of the lock as each accepted report reached `onReport`. */
  readonly locksAtReport: boolean[];
  readonly logged: string[];
  /** Each popout the handlers closed or raised, as `close <name>` or `raise <name>`. */
  readonly popouts: string[];
  /** Each call the handlers made on the main window, by its method's name (plan W07, W07.T5.c). */
  readonly mainWindow: string[];
  /** Each tear-out request the handlers passed on, as main read it. */
  readonly tearOuts: TearOutRequest[];
  /** Each closed popout's box the handlers passed on, as main read it (plan W03, W03.T8). */
  readonly restoredBoxes: ScreenBox[];
  /** Each box the display handler passed on, as main read it (plan W05). */
  readonly displayBoxes: ScreenBox[];
  /** Each file dialog the handlers opened, as `import on <window>` or `export on <window>` (W06). */
  readonly dialogs: string[];
  /** Each layout the export handler passed on, as main read it. */
  readonly exported: SavedLayout[];
} {
  const handlers = new Map<string, (event: FakeEvent, ...args: unknown[]) => unknown>();
  const reports: DockReport[] = [];
  const locksAtReport: boolean[] = [];
  const logged: string[] = [];
  const popouts: string[] = [];
  const mainWindow: string[] = [];
  const tearOuts: TearOutRequest[] = [];
  const restoredBoxes: ScreenBox[] = [];
  const displayBoxes: ScreenBox[] = [];
  const dialogs: string[] = [];
  const exported: SavedLayout[] = [];
  registerDockHandlers<FakeEvent, string>({
    handle: (channel, listener) => {
      handlers.set(channel, listener);
    },
    isSender: (event) => isOwnPage(event.senderFrame, PAGE, main),
    onReport: (report) => {
      reports.push(report);
      locksAtReport.push(lock.locked);
    },
    lock,
    layouts: layouts ?? {
      load: () => ({ kind: "default" }),
      save: () => ({ kind: "saved" }),
    },
    presets: presets ?? {
      load: () => [],
      write: () => ({ kind: "written" }),
    },
    popouts: {
      close: (name) => {
        popouts.push(`close ${name}`);
      },
      raise: (name) => {
        popouts.push(`raise ${name}`);
      },
    },
    mainWindow: {
      isMinimized: () => minimized,
      restore: () => {
        mainWindow.push("restore");
      },
      show: () => {
        mainWindow.push("show");
      },
      focus: () => {
        mainWindow.push("focus");
      },
    },
    tearOut: (request) => {
      tearOuts.push(request);
      return { kind: "outside", box: { left: 900, top: 400, width: 300, height: 200 } };
    },
    restoredBox: (box) => {
      restoredBoxes.push(box);
      return { kind: "connected", box };
    },
    interfaceScale: () => 1.25,
    displayAt: (box) => {
      displayBoxes.push(box);
      return { label: "DELL U2723QE", refreshHz: 59.95, scaleFactor: 1.5 };
    },
    layoutFiles: {
      importFrom: (parent) => {
        dialogs.push(`import on ${parent}`);
        return Promise.resolve({ kind: "canceled" });
      },
      exportTo: (parent, layout) => {
        dialogs.push(`export on ${parent}`);
        exported.push(layout);
        return Promise.resolve({ kind: "exported", fileName: "helm.json" });
      },
    },
    dialogs: {
      focused: () => focused,
      popout: (name) => (TRACKED_POPOUTS.has(name) ? `popout ${name}` : undefined),
      main: () => "main",
    },
    layoutContext: { developmentBuild: true },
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
    locksAtReport,
    logged,
    popouts,
    mainWindow,
    tearOuts,
    restoredBoxes,
    displayBoxes,
    dialogs,
    exported,
  };
}

/** A presets store over no file, whose every write fails for want of space. */
function failingPresets(): PresetStore {
  return new PresetStore(
    {
      read: () => undefined,
      writeNow: () => ({ kind: "failed", reason: "presets.json could not be written: ENOSPC" }),
      keepAside: () => {},
    },
    { developmentBuild: true },
    () => {},
  );
}

/** A popout's name, Dockview's `window.open` target. */
const POPOUT = "1-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43";

/** The senders a popout's call is refused from, as for a report, and the main frame's own. */
const OTHER_FRAMES: ReadonlyArray<FakeEvent> = [
  { senderFrame: { url: PAGE } },
  { senderFrame: { url: `${PAGE}#frame` } },
  { senderFrame: { url: "https://example.com/" } },
  { senderFrame: null },
];

/** Calls `channel` from each of `events`, saying for each whether it was accepted or refused. */
function outcomes(
  dock: ReturnType<typeof registered>,
  channel: string,
  events: ReadonlyArray<FakeEvent>,
  name: unknown,
): string[] {
  return events.map((event) => {
    try {
      dock.call(channel, event, name);
      return "accepted";
    } catch (error: unknown) {
      return error instanceof Error ? error.name : "thrown";
    }
  });
}

const REPORT: DockReport = {
  panels: [{ id: "test-pattern", shown: true, available: true }],
  popouts: [],
  locked: false,
  presets: [],
  activePreset: null,
  hasPrevious: false,
};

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

  it("refuses a preset write from a frame other than the main window's", () => {
    const writes: unknown[] = [];
    const dock = registered({ url: PAGE }, undefined, {
      load: () => [],
      write: (value) => {
        writes.push(value);
        return { kind: "written" };
      },
    });
    const refusals = [DOCK_CHANNELS.loadPresets, DOCK_CHANNELS.writePresets].map((channel) => {
      try {
        dock.call(channel, { senderFrame: { url: PAGE } }, []);
        return "accepted";
      } catch (error: unknown) {
        return error instanceof Error ? error.message : "thrown";
      }
    });

    expect([refusals, writes]).toEqual([
      [
        "hyperion:dock:load-presets refused: not the main window's page",
        "hyperion:dock:write-presets refused: not the main window's page",
      ],
      [],
    ]);
  });

  it("keeps an invalid presets file aside and answers no presets", () => {
    const main = { url: PAGE };
    const keptAside: string[] = [];
    const presets = new PresetStore(
      {
        read: () => ({ version: 2, presets: [] }),
        writeNow: () => ({ kind: "written" }),
        keepAside: (file) => {
          keptAside.push(file);
        },
      },
      { developmentBuild: true },
      () => {},
    );
    const dock = registered(main, undefined, presets);

    expect([dock.call(DOCK_CHANNELS.loadPresets, { senderFrame: main }), keptAside]).toEqual([
      [],
      ["presets.json"],
    ]);
  });

  it("answers a presets write with its outcome", () => {
    const main = { url: PAGE };
    const helm: SavedPreset = { name: "HELM", layout: { dockview: DOCK_WROTE, hiddenPlaces: {} } };
    const dock = registered(main, undefined, failingPresets());

    expect(dock.call(DOCK_CHANNELS.writePresets, { senderFrame: main }, [helm])).toEqual({
      kind: "failed",
      reason: "presets.json could not be written: ENOSPC",
    });
  });

  it("refuses a presets list out of shape", () => {
    const main = { url: PAGE };
    const dock = registered(main, undefined, failingPresets());

    expect(() => dock.call(DOCK_CHANNELS.writePresets, { senderFrame: main }, "HELM")).toThrow(
      "hyperion:dock:write-presets refused: the presets are out of shape",
    );
  });

  it("refuses a close from any frame but the main window's", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect([
      outcomes(dock, DOCK_CHANNELS.closePopout, OTHER_FRAMES, POPOUT),
      outcomes(dock, DOCK_CHANNELS.closePopout, [{ senderFrame: main }], POPOUT),
      dock.popouts,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      ["accepted"],
      [`close ${POPOUT}`],
    ]);
  });

  it("refuses a display request from any frame but the main window's", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const box = { left: 100, top: 80, width: 640, height: 480 };

    expect([
      outcomes(dock, DOCK_CHANNELS.displayAt, OTHER_FRAMES, box),
      dock.call(DOCK_CHANNELS.displayAt, { senderFrame: main }, box),
      dock.displayBoxes,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      { label: "DELL U2723QE", refreshHz: 59.95, scaleFactor: 1.5 },
      [box],
    ]);
  });

  it("refuses a box W03's parser refuses", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const refused = [
      null,
      "100,80,640,480",
      { left: 100, top: 80, width: 0, height: 480 },
      { left: 100, top: 80, width: 640, height: Number.NaN },
      { left: 100, top: 80, width: 640 },
    ].flatMap((box) => outcomes(dock, DOCK_CHANNELS.displayAt, [{ senderFrame: main }], box));

    expect([refused, dock.displayBoxes, dock.logged.length]).toEqual([
      Array.from({ length: 5 }, () => "DockCallRefused"),
      [],
      5,
    ]);
  });

  it("refuses a scale request from any frame but the main window's", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect([
      outcomes(dock, DOCK_CHANNELS.interfaceScale, OTHER_FRAMES, undefined),
      dock.call(DOCK_CHANNELS.interfaceScale, { senderFrame: main }),
    ]).toEqual([Array.from({ length: 4 }, () => "DockCallRefused"), 1.25]);
  });

  it("refuses a raise from any frame but the main window's", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect([
      outcomes(dock, DOCK_CHANNELS.raisePopout, OTHER_FRAMES, POPOUT),
      outcomes(dock, DOCK_CHANNELS.raisePopout, [{ senderFrame: main }], POPOUT),
      dock.popouts,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      ["accepted"],
      [`raise ${POPOUT}`],
    ]);
  });

  it("refuses a raise of the main window from any frame but its own", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect([
      outcomes(dock, DOCK_CHANNELS.raiseMain, OTHER_FRAMES, undefined),
      // The calls as the refusals left them, before the main frame's own.
      [...dock.mainWindow],
      outcomes(dock, DOCK_CHANNELS.raiseMain, [{ senderFrame: main }], undefined),
      dock.mainWindow,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      [],
      ["accepted"],
      ["show", "focus"],
    ]);
  });

  it("restores and focuses a minimized main window it raises", () => {
    const main = { url: PAGE };
    const dock = registered(main, undefined, undefined, undefined, undefined, true);
    dock.call(DOCK_CHANNELS.raiseMain, { senderFrame: main });

    expect(dock.mainWindow).toEqual(["restore", "show", "focus"]);
  });

  it("refuses a popout's name that is not a string, with a line in main's log", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const frame = [{ senderFrame: main }];

    expect([
      outcomes(dock, DOCK_CHANNELS.closePopout, frame, 7),
      outcomes(dock, DOCK_CHANNELS.raisePopout, frame, null),
      dock.logged,
      dock.popouts,
    ]).toEqual([
      ["DockCallRefused"],
      ["DockCallRefused"],
      [
        `dock: ${DOCK_CHANNELS.closePopout} refused: the name is not a string`,
        `dock: ${DOCK_CHANNELS.raisePopout} refused: the name is not a string`,
      ],
      [],
    ]);
  });

  it("refuses a tear-out from any frame but the main window's", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const request: TearOutRequest = {
      sizePx: { width: 300, height: 200 },
      grabPx: { x: 40, y: 12 },
    };

    expect([
      outcomes(dock, DOCK_CHANNELS.tearOut, OTHER_FRAMES, request),
      dock.call(DOCK_CHANNELS.tearOut, { senderFrame: main }, request),
      dock.tearOuts,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      { kind: "outside", box: { left: 900, top: 400, width: 300, height: 200 } },
      [request],
    ]);
  });

  it("refuses a tear-out out of shape, with a line in main's log", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect([
      outcomes(dock, DOCK_CHANNELS.tearOut, [{ senderFrame: main }], { sizePx: { width: 0 } }),
      dock.logged,
      dock.tearOuts,
    ]).toEqual([
      ["DockCallRefused"],
      [`dock: ${DOCK_CHANNELS.tearOut} refused: the request is out of shape`],
      [],
    ]);
  });

  it("refuses a restored box from any frame but the main window's", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const box: ScreenBox = { left: 1700, top: 120, width: 640, height: 480 };

    expect([
      outcomes(dock, DOCK_CHANNELS.restoredBox, OTHER_FRAMES, box),
      dock.call(DOCK_CHANNELS.restoredBox, { senderFrame: main }, box),
      dock.restoredBoxes,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      { kind: "connected", box },
      [box],
    ]);
  });

  it("refuses a box its parser refuses", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const boxes = [
      { left: 1700, top: 120, width: 0, height: 480 },
      { left: Number.NaN, top: 120, width: 640, height: 480 },
      { left: 1700, top: 120, width: 640 },
      "1700,120,640,480",
    ];

    expect([
      boxes.flatMap((box) =>
        outcomes(dock, DOCK_CHANNELS.restoredBox, [{ senderFrame: main }], box),
      ),
      new Set(dock.logged),
      dock.restoredBoxes,
    ]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      new Set([`dock: ${DOCK_CHANNELS.restoredBox} refused: the box is out of shape`]),
      [],
    ]);
  });

  it("rebuilds the menu from the last report after it dispatches a command", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    dock.call(DOCK_CHANNELS.report, { senderFrame: main }, REPORT);
    const done: unknown[] = [];
    dispatchMenuCommand(
      { isDestroyed: () => false, send: (...args) => done.push(["sent", ...args]) },
      { kind: "toggle-panel", panel: "test-pattern" },
      () => {
        done.push(["drawn from", dock.reports.at(-1)]);
      },
      () => {
        done.push(["raised"]);
      },
    );

    expect(done).toEqual([
      ["sent", DOCK_CHANNELS.menuCommand, { kind: "toggle-panel", panel: "test-pattern" }],
      ["drawn from", REPORT],
    ]);
  });

  it("raises the main window before it sends Save Layout As or Delete Layout", () => {
    const done: unknown[] = [];
    for (const kind of ["save-preset", "delete-preset"] as const) {
      dispatchMenuCommand(
        { isDestroyed: () => false, send: (_channel, command) => done.push(["sent", command]) },
        { kind },
        () => undefined,
        () => {
          done.push(["raised"]);
        },
      );
    }

    expect(done).toEqual([
      ["raised"],
      ["sent", { kind: "save-preset" }],
      ["raised"],
      ["sent", { kind: "delete-preset" }],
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

describe("main's copy of the lock (plan W04)", () => {
  it("seeds the lock from the saved layout", () => {
    expect([
      new LockCopy({ kind: "saved", layout: { ...SAVED, locked: true } }).locked,
      new LockCopy({ kind: "saved", layout: SAVED }).locked,
      new LockCopy({ kind: "default" }).locked,
    ]).toEqual([true, false, false]);
  });

  it("takes the lock from each report it accepts", () => {
    const main = { url: PAGE };
    const lock = new LockCopy({ kind: "default" });
    const dock = registered(main, undefined, undefined, lock);
    const seen: boolean[] = [];
    for (const locked of [true, false]) {
      dock.call(DOCK_CHANNELS.report, { senderFrame: main }, { ...REPORT, locked });
      seen.push(lock.locked);
    }

    expect(seen).toEqual([true, false]);
  });

  it("keeps the lock over a report it refuses", () => {
    const main = { url: PAGE };
    const lock = new LockCopy({ kind: "saved", layout: { ...SAVED, locked: true } });
    const dock = registered(main, undefined, undefined, lock);
    // From the development console, whose page is the same, and out of shape.
    for (const [event, report] of [
      [{ senderFrame: { url: PAGE } }, REPORT],
      [{ senderFrame: main }, { ...REPORT, locked: "no" }],
    ] as const) {
      expect(() => dock.call(DOCK_CHANNELS.report, event, report)).toThrow(DockCallRefused);
    }

    expect(lock.locked).toBe(true);
  });

  it("takes the lock before onReport, so that the menu drawn there checks Lock View from it", () => {
    const main = { url: PAGE };
    const dock = registered(main);
    dock.call(DOCK_CHANNELS.report, { senderFrame: main }, { ...REPORT, locked: true });

    expect(dock.locksAtReport).toEqual([true]);
  });
});

describe("File's layout dialogs (plan W06, W06.T6)", () => {
  it("parents the dialog on the focused popout", async () => {
    const main = { url: PAGE };
    const dock = registered(main, undefined, undefined, undefined, {
      kind: "popout",
      name: "popout-g1",
    });
    await dock.call(DOCK_CHANNELS.importLayout, { senderFrame: main });
    await dock.call(DOCK_CHANNELS.exportLayout, { senderFrame: main }, SAVED);

    expect(dock.dialogs).toEqual(["import on popout popout-g1", "export on popout popout-g1"]);
  });

  it("parents it on the main window otherwise", async () => {
    const main = { url: PAGE };
    const docks = (
      [
        { kind: "main" },
        { kind: "dev-console" },
        { kind: "none" },
        // A popout main no longer tracks, as one closing.
        { kind: "popout", name: "popout-gone" },
      ] as const
    ).map((focused) => registered(main, undefined, undefined, undefined, focused));
    await Promise.all(
      docks.map((dock) => dock.call(DOCK_CHANNELS.importLayout, { senderFrame: main })),
    );

    expect(docks.flatMap((dock) => dock.dialogs)).toEqual(
      Array.from({ length: 4 }, () => "import on main"),
    );
  });

  it("refuses an export from a frame other than the main window's", async () => {
    const main = { url: PAGE };
    const dock = registered(main);
    const answers = outcomes(dock, DOCK_CHANNELS.exportLayout, OTHER_FRAMES, SAVED);
    await dock.call(DOCK_CHANNELS.exportLayout, { senderFrame: main }, SAVED);

    expect([answers, dock.dialogs]).toEqual([
      Array.from({ length: 4 }, () => "DockCallRefused"),
      ["export on main"],
    ]);
  });

  it("exports the layout main read, with no window bounds", async () => {
    const main = { url: PAGE };
    const dock = registered(main);
    await dock.call(
      DOCK_CHANNELS.exportLayout,
      { senderFrame: main },
      { ...SAVED, mainWindow: { normal: { x: 0, y: 0, width: 1, height: 1 } } },
    );

    expect(dock.exported).toEqual([SAVED]);
  });

  it("refuses an import from a frame other than the main window's", () => {
    const dock = registered({ url: PAGE });

    expect([
      outcomes(dock, DOCK_CHANNELS.importLayout, OTHER_FRAMES, undefined),
      dock.dialogs,
    ]).toEqual([Array.from({ length: 4 }, () => "DockCallRefused"), []]);
  });

  it("refuses an export of a layout out of shape, opening no dialog", () => {
    const main = { url: PAGE };
    const dock = registered(main);

    expect([
      outcomes(dock, DOCK_CHANNELS.exportLayout, [{ senderFrame: main }], { ...SAVED, version: 2 }),
      outcomes(dock, DOCK_CHANNELS.exportLayout, [{ senderFrame: main }], {
        ...SAVED,
        dockview: null,
      }),
      dock.dialogs,
      dock.logged,
    ]).toEqual([
      ["DockCallRefused"],
      ["DockCallRefused"],
      [],
      [
        `dock: ${DOCK_CHANNELS.exportLayout} refused: its version is 2, not 1`,
        `dock: ${DOCK_CHANNELS.exportLayout} refused: it holds no layout`,
      ],
    ]);
  });
});
