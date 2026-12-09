import { describe, expect, it, vi } from "vitest";

import { DOCK_CHANNELS } from "../main/dock/dockIpc";
import type { DockReport, MenuCommand } from "./api";
import { DOCK_CHANNEL_NAMES, type DockApiDeps, dockMember, readLayoutAnswer } from "./dockApi";

/** `ipcRenderer` as the functions reach it: invokes recorded, and main's messages sent on demand. */
function fakeRenderer(): {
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
        return Promise.resolve(undefined);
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
      { kind: "set-lock", locked: true },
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

  it("gives the development console no dock", () => {
    const renderer = fakeRenderer();

    expect([
      "dock" in dockMember("dev-console", renderer.deps),
      "dock" in dockMember("main", renderer.deps),
    ]).toEqual([false, true]);
  });

  it("sends a report on its own channel", async () => {
    const renderer = fakeRenderer();
    const report: DockReport = { panels: [{ id: "list-test", shown: false, available: true }] };
    await dockMember("main", renderer.deps).dock?.reportDock(report);

    expect(renderer.invoked).toEqual([[DOCK_CHANNEL_NAMES.report, report]]);
  });

  it("stops hearing commands once stopped", () => {
    const renderer = fakeRenderer();
    const heard = vi.fn<(command: MenuCommand) => void>();
    const stop = dockMember("main", renderer.deps).dock?.onMenuCommand(heard);
    stop?.();
    renderer.emit(DOCK_CHANNEL_NAMES.menuCommand, { kind: "toggle-panel", panel: "list-test" });

    expect([heard.mock.calls.length, renderer.listening()]).toEqual([0, 0]);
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
});
