import { Orientation } from "dockview-react";
import { describe, expect, it } from "vitest";

import { defaultLayout } from "./defaultLayout";

/** Group IDs `g1`, `g2`, … in the order asked. */
function countingIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `g${next}`;
  };
}

describe("defaultLayout", () => {
  it("puts the test panels side by side in a development build", () => {
    const layout = defaultLayout(["test-pattern", "list-test"], countingIds());

    expect(layout).toEqual({
      grid: {
        root: {
          type: "branch",
          data: [
            {
              type: "leaf",
              data: { id: "g1", views: ["test-pattern"], activeView: "test-pattern" },
              size: 500,
            },
            {
              type: "leaf",
              data: { id: "g2", views: ["list-test"], activeView: "list-test" },
              size: 500,
            },
          ],
          size: 1000,
        },
        width: 1000,
        height: 1000,
        orientation: Orientation.HORIZONTAL,
      },
      panels: {
        "test-pattern": {
          id: "test-pattern",
          contentComponent: "test-pattern",
          title: "TEST PATTERN",
        },
        "list-test": { id: "list-test", contentComponent: "list-test", title: "LIST TEST" },
      },
      activeGroup: "g1",
    });
  });

  it("is empty in a built run", () => {
    const layout = defaultLayout([], countingIds());

    expect([layout.grid.root.data, layout.panels, layout.activeGroup]).toEqual([[], {}, undefined]);
  });
});
