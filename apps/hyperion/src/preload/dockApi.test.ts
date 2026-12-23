import { describe, expect, it, vi } from "vitest";

import { DOCK_CHANNELS } from "../main/dock/dockIpc";
import type { DockReport, MenuCommand, SavedLayout, SavedPreset } from "./api";
import {
  DOCK_CHANNEL_NAMES,
  type DockApiDeps,
  dockMember,
  readDisplayReading,
  readInterfaceScale,
  readLayoutAnswer,
  readLayoutExport,
  readLayoutImport,
  readPresetsAnswer,
  readPresetsWrite,
} from "./dockApi";
import { readTearOutAnswer } from "./dockApi";
import { readRestoredBox } from "./dockApi";

/**
 * `ipcRenderer` as the functions reach it: invokes recorded and answered by `answer`, and main's
 * messages sent on demand.
 */
function fakeRenderer(answer: (channel: string) => Promise<unknown> = () => Promise.resolve()): {
  readonly deps: DockApiDeps;
  readonly invoked: unknown[][];
  readonly emit: (channel: string, message: unknown) => void;
  readonly listening: () => number;
} {
  const invoked: unknown[][] = [];
  const listeners = new Map<string, Set<(event: unknown, message: unknown) => void>>();
  return {
    deps: {
      invoke: (channel, ...args) => {
        invoked.push([channel, ...args]);
        return answer(channel);
      },
      on: (channel, listener) => {
        const set = listeners.get(channel) ?? new Set();
        set.add(listener);
        listeners.set(channel, set);
      },
      removeListener: (channel, listener) => {
        listeners.get(channel)?.delete(listener);
      },
    },
    invoked,
    emit: (channel, message) => {
      for (const listener of listeners.get(channel) ?? []) {
        listener({}, message);
      }
    },
    listening: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

/** An empty dock's layout, as the controller saves one. */
const EMPTY_LAYOUT: SavedLayout = {
  version: 1,
  dockview: {
    grid: {
      root: { type: "branch", data: [], size: 100 },
      width: 100,
      height: 100,
      orientation: "HORIZONTAL",
    },
    panels: {},
  },
  hiddenPlaces: {},
  activePreset: null,
  locked: false,
  basePreset: null,
  previous: null,
};

describe("the preload's dock functions", () => {
  it("uses the main process's channels", () => {
    expect(DOCK_CHANNEL_NAMES).toEqual(DOCK_CHANNELS);
  });

  it("hands on only a command of the closed set", () => {
    const renderer = fakeRenderer();
    const dock = dockMember("main", renderer.deps).dock;
    const heard = vi.fn<(command: MenuCommand) => void>();
    dock?.onMenuCommand(heard);
    for (const message of [
      { kind: "toggle-panel", panel: "test-pattern" },
      { kind: "toggle-panel", panel: "test-pattern:3" },
      { kind: "new-copy", panel: "test-pattern" },
      { kind: "focus-panel", panel: "list-test" },
      // A member it doesn't know, left out:
      { kind: "toggle-panel", panel: "list-test", extra: 1 },
      // Out of the set or out of shape:
      { kind: "new-copy", panel: "test-pattern:2" },
      { kind: "toggle-panel", panel: "no-such-panel" },
      { kind: "toggle-panel", panel: "test-pattern:10" },
      { kind: "toggle-panel" },
      { kind: "lock-view", locked: true },
      { kind: "toggle-panel", panel: 7 },
      "toggle-panel",
      null,
    ]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, message);
    }

    expect(heard.mock.calls).toEqual([
      [{ kind: "toggle-panel", panel: "test-pattern" }],
      [{ kind: "toggle-panel", panel: "test-pattern:3" }],
      [{ kind: "new-copy", panel: "test-pattern" }],
      [{ kind: "focus-panel", panel: "list-test" }],
      [{ kind: "toggle-panel", panel: "list-test" }],
    ]);
  });

  it("hands on set-lock with its boolean", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const message of [
      { kind: "set-lock", locked: true },
      { kind: "set-lock", locked: false },
      { kind: "set-lock", locked: "true" },
      { kind: "set-lock" },
    ]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, message);
    }

    expect(heard.mock.calls).toEqual([
      [{ kind: "set-lock", locked: true }],
      [{ kind: "set-lock", locked: false }],
    ]);
  });

  it("passes apply-preset with a name", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind: "apply-preset", name: "HELM 2" });

    expect(heard.mock.calls).toEqual([[{ kind: "apply-preset", name: "HELM 2" }]]);
  });

  it("drops apply-preset without one", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const message of [{ kind: "apply-preset" }, { kind: "apply-preset", name: 2 }]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, message);
    }

    expect(heard).not.toHaveBeenCalled();
  });

  it("drops apply-preset whose name breaks the name rule", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const name of ["helm", "", " HELM", "HELM  2", "X".repeat(25), "HELM/2"]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind: "apply-preset", name });
    }

    expect(heard).not.toHaveBeenCalled();
  });

  it("passes reset-layout and restore-previous", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const kind of ["reset-layout", "restore-previous"]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind, extra: 1 });
    }

    expect(heard.mock.calls).toEqual([[{ kind: "reset-layout" }], [{ kind: "restore-previous" }]]);
  });

  it("passes import-layout and export-layout", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const kind of ["import-layout", "export-layout"]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind });
    }

    expect(heard.mock.calls).toEqual([[{ kind: "import-layout" }], [{ kind: "export-layout" }]]);
  });

  it("drops import-layout with a payload", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const message of [
      { kind: "import-layout", path: "/etc/passwd" },
      { kind: "export-layout", layout: {} },
    ]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, message);
    }

    expect(heard).not.toHaveBeenCalled();
  });

  it("imports and exports on their channels and hands back main's answers", async () => {
    const renderer = fakeRenderer((channel) =>
      Promise.resolve(
        channel === DOCK_CHANNEL_NAMES.importLayout
          ? { kind: "canceled" }
          : { kind: "exported", fileName: "helm.json" },
      ),
    );
    const dock = dockMember("main", renderer.deps).dock;
    const answers = [await dock?.importLayout(), await dock?.exportLayout(EMPTY_LAYOUT)];

    expect([answers, renderer.invoked]).toEqual([
      [{ kind: "canceled" }, { kind: "exported", fileName: "helm.json" }],
      [[DOCK_CHANNEL_NAMES.importLayout], [DOCK_CHANNEL_NAMES.exportLayout, EMPTY_LAYOUT]],
    ]);
  });

  it("reads main's import and export answers, and anything else as refused or failed", () => {
    expect([
      readLayoutImport({ kind: "imported", fileName: "a.json", layout: EMPTY_LAYOUT, leftOut: 2 }),
      readLayoutImport({ kind: "imported", fileName: "a.json", layout: EMPTY_LAYOUT, leftOut: -1 }),
      readLayoutImport({ kind: "refused", fileName: "a.json", reason: "is not JSON" }),
      readLayoutImport(null),
      readLayoutExport({ kind: "failed", reason: "a.json could not be written: EACCES" }),
      readLayoutExport({ kind: "exported" }),
    ]).toEqual([
      { kind: "imported", fileName: "a.json", layout: EMPTY_LAYOUT, leftOut: 2 },
      { kind: "refused", fileName: "a.json", reason: "was answered out of shape" },
      { kind: "refused", fileName: "a.json", reason: "is not JSON" },
      { kind: "refused", fileName: "", reason: "was answered out of shape" },
      { kind: "failed", reason: "a.json could not be written: EACCES" },
      { kind: "failed", reason: "main's answer is out of shape" },
    ]);
  });

  it("passes save-preset and delete-preset", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const kind of ["save-preset", "delete-preset"]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind });
    }

    expect(heard.mock.calls).toEqual([[{ kind: "save-preset" }], [{ kind: "delete-preset" }]]);
  });

  it("drops save-preset with a payload", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const message of [
      { kind: "save-preset", name: "HELM" },
      { kind: "delete-preset", name: "HELM" },
    ]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, message);
    }

    expect(heard).not.toHaveBeenCalled();
  });

  it("hands on close-popout with its name", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, {
      kind: "close-popout",
      name: "popout-6f1c3e2a",
      extra: 1,
    });

    expect(heard.mock.calls).toEqual([[{ kind: "close-popout", name: "popout-6f1c3e2a" }]]);
  });

  it("drops close-popout without a name", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const message of [
      { kind: "close-popout" },
      { kind: "close-popout", name: "" },
      { kind: "close-popout", name: 7 },
      { kind: "close-popout", panel: "popout-6f1c3e2a" },
    ]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, message);
    }

    expect(heard.mock.calls).toEqual([]);
  });

  it("hands on set-interface-scale at one of the six scales", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const scale of [0.8, 0.9, 1, 1.1, 1.25, 1.5]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind: "set-interface-scale", scale });
    }

    expect(heard.mock.calls.map(([command]) => command)).toEqual(
      [0.8, 0.9, 1, 1.1, 1.25, 1.5].map((scale) => ({ kind: "set-interface-scale", scale })),
    );
  });

  it("drops set-interface-scale at any other", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    for (const scale of [1.2, 2, 0, -1, "1.25", null, undefined, Number.NaN]) {
      renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind: "set-interface-scale", scale });
    }

    expect(heard).not.toHaveBeenCalled();
  });

  it("calls main's display channel", async () => {
    const reading = { label: "DELL U2723QE", refreshHz: 59.95, scaleFactor: 1.5 };
    const renderer = fakeRenderer(() => Promise.resolve(reading));
    const box = { left: 100, top: 80, width: 640, height: 480 };

    const read = await dockMember("main", renderer.deps).dock?.displayAt(box);

    expect([read, renderer.invoked]).toEqual([reading, [[DOCK_CHANNEL_NAMES.displayAt, box]]]);
  });

  it("reads main's display, and anything out of shape as none", () => {
    expect(
      [
        { label: "", refreshHz: null, scaleFactor: 1 },
        { label: "", refreshHz: 0, scaleFactor: 1 },
        { label: "", refreshHz: 60, scaleFactor: 0 },
        { label: 7, refreshHz: 60, scaleFactor: 1 },
        null,
      ].map(readDisplayReading),
    ).toEqual([{ label: "", refreshHz: null, scaleFactor: 1 }, null, null, null, null]);
  });

  it("asks main for the interface scale on its channel", async () => {
    const renderer = fakeRenderer(() => Promise.resolve(1.25));

    const read = await dockMember("main", renderer.deps).dock?.interfaceScale();

    expect([read, renderer.invoked]).toEqual([1.25, [[DOCK_CHANNEL_NAMES.interfaceScale]]]);
  });

  it("reads main's scale answer, and anything else, as 100%", () => {
    expect([1.25, 1.3, "1.5", null, undefined].map(readInterfaceScale)).toEqual([1.25, 1, 1, 1, 1]);
  });

  it("gives the development console no dock", () => {
    const renderer = fakeRenderer();

    expect([
      "dock" in dockMember("dev-console", renderer.deps),
      "dock" in dockMember("main", renderer.deps),
    ]).toEqual([false, true]);
  });

  it("sends a report on its own channel", async () => {
    const renderer = fakeRenderer();
    const report: DockReport = {
      panels: [{ id: "list-test", shown: false, available: true }],
      popouts: [],
      locked: false,
      presets: [],
      activePreset: null,
      hasPrevious: false,
    };
    await dockMember("main", renderer.deps).dock?.reportDock(report);

    expect(renderer.invoked).toEqual([[DOCK_CHANNEL_NAMES.report, report]]);
  });

  it("asks main to raise the main window on its channel", async () => {
    const renderer = fakeRenderer();
    await dockMember("main", renderer.deps).dock?.raiseMainWindow();

    expect(renderer.invoked).toEqual([[DOCK_CHANNEL_NAMES.raiseMain]]);
  });

  it("asks main to close and to raise a popout by its window's name", async () => {
    const renderer = fakeRenderer();
    const dock = dockMember("main", renderer.deps).dock;
    const name = "1-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43";
    await dock?.closePopout(name);
    await dock?.raisePopout(name);

    expect(renderer.invoked).toEqual([
      [DOCK_CHANNEL_NAMES.closePopout, name],
      [DOCK_CHANNEL_NAMES.raisePopout, name],
    ]);
  });

  it("asks main where a tear-out landed on its channel and hands back main's answer", async () => {
    const box = { left: 900, top: 400, width: 300, height: 200 };
    const renderer = fakeRenderer(() => Promise.resolve({ kind: "outside", box }));
    const request = { sizePx: { width: 300, height: 200 }, grabPx: { x: 40, y: 12 } };

    expect([
      await dockMember("main", renderer.deps).dock?.tearOut(request),
      renderer.invoked,
    ]).toEqual([{ kind: "outside", box }, [[DOCK_CHANNEL_NAMES.tearOut, request]]]);
  });

  it("reads main's tear-out answer, and anything else as inside", () => {
    const box = { left: 900, top: 400, width: 300, height: 200 };
    expect([
      readTearOutAnswer({ kind: "outside", box }),
      readTearOutAnswer({ kind: "inside" }),
      readTearOutAnswer({ kind: "outside", box: { ...box, width: 0 } }),
      readTearOutAnswer({ kind: "outside", box: { ...box, left: Number.NaN } }),
      readTearOutAnswer({ kind: "outside" }),
      readTearOutAnswer(undefined),
    ]).toEqual([
      { kind: "outside", box },
      { kind: "inside" },
      { kind: "inside" },
      { kind: "inside" },
      { kind: "inside" },
      { kind: "inside" },
    ]);
  });

  it("asks main for a closed popout's box on its channel and hands back main's answer", async () => {
    const box = { left: 1700, top: 120, width: 640, height: 480 };
    const renderer = fakeRenderer(() => Promise.resolve({ kind: "connected", box }));

    expect([
      await dockMember("main", renderer.deps).dock?.restoredBox(box),
      renderer.invoked,
    ]).toEqual([{ kind: "connected", box }, [[DOCK_CHANNEL_NAMES.restoredBox, box]]]);
  });

  it("reads main's restored box, and anything else as gone", () => {
    const box = { left: 1700, top: 120, width: 640, height: 480 };
    expect([
      readRestoredBox({ kind: "connected", box }),
      readRestoredBox({ kind: "gone" }),
      readRestoredBox({ kind: "connected", box: { ...box, height: -1 } }),
      readRestoredBox({ kind: "connected", box: { ...box, top: Number.POSITIVE_INFINITY } }),
      readRestoredBox({ kind: "connected" }),
      readRestoredBox(null),
    ]).toEqual([
      { kind: "connected", box },
      { kind: "gone" },
      { kind: "gone" },
      { kind: "gone" },
      { kind: "gone" },
      { kind: "gone" },
    ]);
  });

  it("stops hearing commands once stopped", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    const stop = dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    stop?.();
    renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind: "toggle-panel", panel: "list-test" });

    expect([heard.mock.calls.length, renderer.listening()]).toEqual([0, 0]);
  });

  it("loads the layout on its channel and hands back main's answer", async () => {
    const layout = { version: 1, dockview: {}, hiddenPlaces: {}, activePreset: "DEFAULT" };
    const renderer = fakeRenderer(() => Promise.resolve({ kind: "saved", layout }));
    const answer = await dockMember("main", renderer.deps).dock?.loadLayout();

    expect([answer, renderer.invoked]).toEqual([
      { kind: "saved", layout },
      [[DOCK_CHANNEL_NAMES.loadLayout]],
    ]);
  });

  it("saves the layout on its channel", async () => {
    const renderer = fakeRenderer();
    await dockMember("main", renderer.deps).dock?.saveLayout(EMPTY_LAYOUT);

    expect(renderer.invoked).toEqual([[DOCK_CHANNEL_NAMES.saveLayout, EMPTY_LAYOUT]]);
  });

  it("hands back main's refusal of a save", async () => {
    const refusal = new Error("hyperion:dock:save-layout refused: the layout is out of shape");
    const renderer = fakeRenderer(() => Promise.reject(refusal));
    const dock = dockMember("main", renderer.deps).dock;

    await expect(dock?.saveLayout(EMPTY_LAYOUT)).rejects.toBe(refusal);
  });

  it("reads main's layout answer, and anything else as the default", () => {
    const layout = { version: 1, dockview: {}, hiddenPlaces: {}, activePreset: null };

    expect([
      readLayoutAnswer({ kind: "saved", layout }),
      readLayoutAnswer({ kind: "default" }),
      readLayoutAnswer({ kind: "saved" }),
      readLayoutAnswer(undefined),
    ]).toEqual([
      { kind: "saved", layout },
      { kind: "default" },
      { kind: "default" },
      { kind: "default" },
    ]);
  });

  it("loads the presets on their channel and hands back main's list", async () => {
    const helm: SavedPreset = { name: "HELM", layout: EMPTY_LAYOUT };
    const renderer = fakeRenderer(() => Promise.resolve([helm]));
    const presets = await dockMember("main", renderer.deps).dock?.loadPresets();

    expect([presets, renderer.invoked]).toEqual([[helm], [[DOCK_CHANNEL_NAMES.loadPresets]]]);
  });

  it("writes the presets on their channel and hands back main's outcome", async () => {
    const helm: SavedPreset = { name: "HELM", layout: EMPTY_LAYOUT };
    const renderer = fakeRenderer(() => Promise.resolve({ kind: "written" }));
    const outcome = await dockMember("main", renderer.deps).dock?.writePresets([helm]);

    expect([outcome, renderer.invoked]).toEqual([
      { kind: "written" },
      [[DOCK_CHANNEL_NAMES.writePresets, [helm]]],
    ]);
  });

  it("reads main's presets, leaving out an entry with no name of the rule or no layout", () => {
    const helm = { name: "HELM", layout: EMPTY_LAYOUT };

    expect([
      readPresetsAnswer([helm, { name: "helm", layout: EMPTY_LAYOUT }, { name: "NAV" }, "HELM"]),
      readPresetsAnswer({ presets: [helm] }),
      readPresetsAnswer(undefined),
    ]).toEqual([[helm], [], []]);
  });

  it("reads main's write outcome, and anything else as failed", () => {
    expect([
      readPresetsWrite({ kind: "written" }),
      readPresetsWrite({ kind: "failed", reason: "presets.json could not be written: EROFS" }),
      readPresetsWrite({ kind: "failed" }),
      readPresetsWrite(undefined),
    ]).toEqual([
      { kind: "written" },
      { kind: "failed", reason: "presets.json could not be written: EROFS" },
      { kind: "failed", reason: "main's answer is out of shape" },
      { kind: "failed", reason: "main's answer is out of shape" },
    ]);
  });
});
