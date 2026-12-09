import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";
import { describe, expect, it, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { DockController } from "./dockController";

/** A controller of a development build over a fresh fixture, at 20 px to the rem. */
function controlled(): {
  readonly controller: DockController;
  readonly fixture: ReturnType<typeof dockFixture>;
} {
  const fixture = dockFixture();
  const controller = new DockController(fixture.api, {
    developmentBuild: true,
    remPx: () => 20,
    newGroupId: () => crypto.randomUUID(),
  });
  return { controller, fixture };
}

/**
 * A layout as a dock wrote it, its titles stale: `TEST PATTERN` and its copy 2 in one group, and
 * `LIST TEST` to their right.
 */
function staleLayout(): SerializedDockview {
  const { api } = dockFixture();
  api.addPanel({ id: "test-pattern", component: "test-pattern", title: "STALE" });
  api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    title: "OLD NAME",
    position: { referencePanel: "test-pattern" },
  });
  api.addPanel({
    id: "list-test",
    component: "list-test",
    position: { referencePanel: "test-pattern", direction: "right" },
  });
  return api.toJSON();
}

/** Each panel's ID with what `read` gives of it, in the dock's order. */
function eachPanel<T>(
  controller: { readonly fixture: ReturnType<typeof dockFixture> },
  read: (id: string) => T,
) {
  return Object.fromEntries(
    controller.fixture.api.panels.map((panel) => [panel.id, read(panel.id)]),
  );
}

describe("DockController", () => {
  it("titles each panel from the registry after a load", () => {
    const dock = controlled();

    dock.controller.restore(staleLayout(), null);

    expect(eachPanel(dock, (id) => dock.fixture.api.getPanel(id)?.title)).toEqual({
      "test-pattern": "TEST PATTERN",
      "test-pattern:2": "TEST PATTERN 2",
      "list-test": "LIST TEST",
    });
  });

  it("sets each panel's minimum from the registry at the main document's rem", () => {
    const dock = controlled();

    dock.controller.restore(staleLayout(), null);

    expect(
      eachPanel(dock, (id) => {
        const panel = dock.fixture.api.getPanel(id);
        return [panel?.minimumWidth, panel?.minimumHeight];
      }),
    ).toEqual({
      "test-pattern": [480, 440],
      "test-pattern:2": [480, 440],
      "list-test": [320, 240],
    });
  });

  it("lays a restored group out at its new minimum at once", () => {
    const dock = controlled();
    const narrow = dock.controller.defaultLayout();
    const [first, second] = Array.isArray(narrow.grid.root.data) ? narrow.grid.root.data : [];
    if (first === undefined || second === undefined) {
      throw new Error("the default layout of a development build holds two groups");
    }
    // LIST TEST at 5% of the width, under its 16rem minimum.
    first.size = 950;
    second.size = 50;

    dock.controller.restore(narrow, null);

    expect(dock.fixture.api.getPanel("list-test")?.group.api.width).toBe(320);
  });

  it("puts the default in place of a layout Dockview fails after emptying the dock", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = controlled();
    dock.controller.restore(staleLayout(), null);
    const corrupt: SerializedDockview = {
      grid: {
        root: {
          type: "branch",
          // @ts-expect-error -- a group ID that is no string, as a corrupt file holds, which
          // Dockview refuses only once it has cleared the dock.
          data: [{ type: "leaf", data: { id: 5, views: ["list-test"] }, size: 1 }],
          size: 1,
        },
        width: 1,
        height: 1,
        orientation: Orientation.HORIZONTAL,
      },
      panels: { "list-test": { id: "list-test", contentComponent: "list-test" } },
    };

    expect([
      dock.controller.restore(corrupt, null),
      dock.fixture.api.panels.map((panel) => panel.id),
    ]).toEqual(["defaulted", ["test-pattern", "list-test"]]);
  });

  it("reads CUSTOM after a restore with no preset", () => {
    const dock = controlled();

    dock.controller.restore(staleLayout(), null);

    expect(dock.controller.station.get()).toBe("CUSTOM");
  });

  it("reads DEFAULT after a defaulted load, whatever preset it was given", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = controlled();
    const refused: SerializedDockview = {
      grid: {
        root: { type: "leaf", data: { id: "g", views: [] }, size: 1 },
        width: 1,
        height: 1,
        orientation: Orientation.HORIZONTAL,
      },
      panels: {},
    };

    dock.controller.restore(refused, "HELM");

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("takes the preset again at a restore after CUSTOM, telling its watchers once", () => {
    const dock = controlled();
    dock.controller.restore(staleLayout(), null);
    let told = 0;
    dock.controller.station.watch(() => {
      told += 1;
    });

    dock.controller.restore(dock.controller.defaultLayout(), "DEFAULT");

    expect([dock.controller.station.get(), told]).toEqual(["DEFAULT", 1]);
  });

  it("stops tracking the title once disposed", async () => {
    const dock = controlled();
    dock.controller.restore(dock.controller.defaultLayout(), "DEFAULT");

    dock.controller.dispose();
    const listTest = dock.fixture.api.getPanel("list-test");
    const target = dock.fixture.api.getPanel("test-pattern")?.group;
    if (listTest === undefined || target === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    listTest.api.moveTo({ group: target });
    await Promise.resolve();

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("answers defaulted when Dockview refuses the layout", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = controlled();
    const refused: SerializedDockview = {
      grid: {
        root: { type: "leaf", data: { id: "g", views: [] }, size: 1 },
        width: 1,
        height: 1,
        orientation: Orientation.HORIZONTAL,
      },
      panels: {},
    };

    const answer = dock.controller.restore(refused, null);

    expect({
      answer,
      panels: dock.fixture.api.panels.map((panel) => panel.id),
      warned: warn.mock.calls.length,
    }).toEqual({ answer: "defaulted", panels: ["test-pattern", "list-test"], warned: 1 });
  });
});
