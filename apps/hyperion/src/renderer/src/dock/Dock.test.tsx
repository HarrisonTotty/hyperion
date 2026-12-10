import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FIXTURE_SIZE_PX } from "../test/dockFixture";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { DEFAULT_PRESET } from "./presets";
import { keptLayout } from "./savedDockview";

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

/** A panel the dock shows. */
function panelOf({ api }: DockReady, panel: string) {
  const found = api.getPanel(panel);
  if (found === undefined) {
    throw new Error(`the dock shows ${panel}`);
  }
  return found;
}

describe("the dock's keys", () => {
  it("moves to the next group on F6 in the main window", async () => {
    const user = userEvent.setup();
    await readyDock();
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    await user.keyboard("{F6}");

    expect(screen.getByRole("tab", { name: "LIST TEST" })).toHaveFocus();
  });
});

/**
 * What Dockview's two live regions hold, polite and assertive: the dock's own, not a panel's
 * readouts.
 */
function spoken(): (string | null)[] {
  return [...document.querySelectorAll(".dv-live-region, .dv-live-region-assertive")].map(
    (region) => region.textContent,
  );
}

describe("the dock's live region (the UX ruling, val-w02-rest)", () => {
  it("says a panel's title and HIDDEN as it is hidden", async () => {
    const dock = await readyDock();

    await act(async () => {
      panelOf(dock, "list-test").api.close();
    });

    expect(spoken()).toEqual(["LIST TEST HIDDEN", ""]);
  });

  it("says its title and SHOWN as it is shown", async () => {
    const dock = await readyDock();
    await act(async () => {
      panelOf(dock, "list-test").api.close();
    });

    await act(async () => {
      dock.controller.toggle("list-test");
    });

    expect(spoken()).toEqual(["LIST TEST SHOWN", ""]);
  });

  it("says nothing as a tab moves to another group", async () => {
    const dock = await readyDock();

    await act(async () => {
      panelOf(dock, "list-test").api.moveTo({ group: panelOf(dock, "test-pattern").group });
    });

    expect(spoken()).toEqual(["", ""]);
  });

  it("says nothing as a layout loads", async () => {
    const dock = await readyDock();
    const loaded = spoken();

    await act(async () => {
      dock.controller.restore(dock.controller.defaultSaved());
    });

    expect([loaded, spoken()]).toEqual([
      ["", ""],
      ["", ""],
    ]);
  });
});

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
      panelOf(dock, "list-test").api.moveTo({ group: panelOf(dock, "test-pattern").group });
    });

    expect([dock.controller.station.get(), told]).toEqual(["CUSTOM", 1]);
  });

  it("keeps the title when a tab is switched", async () => {
    const dock = await readyDock();
    // A station whose first group holds two tabs, applied as the preset.
    await act(async () => {
      dock.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { referencePanel: "test-pattern" },
      });
      dock.controller.restore({
        version: 1,
        dockview: keptLayout(dock.api.toJSON()),
        hiddenPlaces: {},
        activePreset: DEFAULT_PRESET,
      });
    });

    await act(async () => {
      panelOf(dock, "test-pattern").api.setActive();
    });

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("keeps the title when the main window resizes", async () => {
    const dock = await readyDock();
    await act(async () => {
      dock.api.layout(FIXTURE_SIZE_PX.width, FIXTURE_SIZE_PX.height);
      dock.controller.restore(dock.controller.defaultSaved());
    });

    // 8.11.1 tells no layout change for a resize alone, so a panel added and closed at once is
    // what has the title compare the resized grid, its split's share kept, with the one it loaded.
    await act(async () => {
      dock.api.layout(900, 600);
      dock.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { referencePanel: "list-test", direction: "right" },
      });
      panelOf(dock, "test-pattern:2").api.close();
    });

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });
});
