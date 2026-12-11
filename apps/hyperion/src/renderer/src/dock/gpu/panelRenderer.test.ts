import { Orientation, type SerializedDockview } from "dockview-react";
import { describe, expect, it } from "vitest";

import type { PanelCatalogueEntry } from "../catalogue";
import { panelRenderer, withRegistryRenderers } from "./panelRenderer";

/**
 * A catalogue the test gives, in which `TEST PATTERN` draws with the GPU and `LIST TEST` with the
 * DOM: until W05.T6's `GPU TEST`, no real entry draws with the GPU.
 */
const CATALOGUE: ReadonlyArray<Pick<PanelCatalogueEntry, "id" | "draws">> = [
  { id: "test-pattern", draws: "gpu" },
  { id: "list-test", draws: "dom" },
];

/**
 * `LIST TEST` in the main grid and `TEST PATTERN` in a popout, each renderer as a file gave it, and
 * a panel no entry names.
 */
function layout(): SerializedDockview {
  return {
    grid: {
      root: {
        type: "branch",
        data: [{ type: "leaf", data: { id: "g1", views: ["list-test"] }, size: 100 }],
        size: 100,
      },
      width: 100,
      height: 100,
      orientation: Orientation.HORIZONTAL,
    },
    panels: {
      "list-test": {
        id: "list-test",
        contentComponent: "list-test",
        title: "LIST TEST",
        renderer: "always",
      },
      "test-pattern": {
        id: "test-pattern",
        contentComponent: "test-pattern",
        title: "TEST PATTERN",
      },
      "no-such-panel": {
        id: "no-such-panel",
        contentComponent: "no-such-panel",
        renderer: "always",
      },
    },
    popoutGroups: [
      {
        data: { id: "g2", views: ["test-pattern"] },
        position: { left: 0, top: 0, width: 400, height: 300 },
      },
    ],
  };
}

describe("a panel's renderer from the registry (plan W05, Design note 7)", () => {
  it("a GPU panel renders always, a DOM panel only when visible", () => {
    expect([panelRenderer({ draws: "gpu" }), panelRenderer({ draws: "dom" })]).toEqual([
      "always",
      "onlyWhenVisible",
    ]);
  });

  it("sets every panel's renderer from the catalogue it is given, popouts' panels included", () => {
    const { panels } = withRegistryRenderers(layout(), CATALOGUE);

    expect([panels["list-test"]?.renderer, panels["test-pattern"]?.renderer]).toEqual([
      "onlyWhenVisible",
      "always",
    ]);
  });

  it("leaves a panel no entry names as it is", () => {
    const given = layout();

    expect(withRegistryRenderers(given, CATALOGUE).panels["no-such-panel"]).toBe(
      given.panels["no-such-panel"],
    );
  });
});
