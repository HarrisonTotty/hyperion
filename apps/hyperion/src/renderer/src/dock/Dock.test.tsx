import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { DEFAULT_PRESET } from "./presets";

/**
 * A development build's dock, rendered, once Dockview is ready and the load's own layout changes,
 * which Dockview tells a microtask late, are told.
 */
async function readyDock(): Promise<DockReady> {
  const onReady = vi.fn<(dock: DockReady) => void>();
  render(<Dock developmentBuild onReady={onReady} />);
  await act(async () => undefined);
  const ready = onReady.mock.calls[0]?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return ready;
}

/** The group a panel stands in. */
function groupOf({ api }: DockReady, panel: string) {
  const found = api.getPanel(panel)?.group;
  if (found === undefined) {
    throw new Error(`the dock shows ${panel}`);
  }
  return found;
}

describe("the dock's station title", () => {
  it("titles the dock DEFAULT", async () => {
    const dock = await readyDock();

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("titles it CUSTOM once a panel moves", async () => {
    const dock = await readyDock();
    let told = 0;
    dock.controller.station.watch(() => {
      told += 1;
    });

    await act(async () => {
      dock.api.getPanel("list-test")?.api.moveTo({ group: groupOf(dock, "test-pattern") });
    });

    expect([dock.controller.station.get(), told]).toEqual(["CUSTOM", 1]);
  });

  it("keeps the title when a tab is switched or the main window resizes", async () => {
    const dock = await readyDock();
    // A station of two tabs in one group, applied as the preset.
    dock.api.getPanel("list-test")?.api.moveTo({ group: groupOf(dock, "test-pattern") });
    dock.controller.restore(dock.api.toJSON(), DEFAULT_PRESET);
    await act(async () => undefined);

    await act(async () => {
      dock.api.getPanel("test-pattern")?.api.setActive();
      dock.api.layout(900, 600);
    });

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });
});
