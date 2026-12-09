import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";
import { describe, expect, it } from "vitest";

import { dockShapeOf, placesOf, showPosition } from "./placement";

type GridNode = SerializedDockview["grid"]["root"];

/** A group of `views`, `sizePx` CSS px along its branch. */
function group(id: string, views: ReadonlyArray<string>, sizePx = 500): GridNode {
  return { type: "leaf", data: { id, views: [...views] }, size: sizePx };
}

/** A branch of `children`, `sizePx` CSS px across them. */
function split(children: ReadonlyArray<GridNode>, sizePx = 600): GridNode {
  return { type: "branch", data: [...children], size: sizePx };
}

/** A layout of `root`, its children laid out left to right. */
function layout(root: GridNode): SerializedDockview {
  return {
    grid: { root, width: 1000, height: 600, orientation: Orientation.HORIZONTAL },
    panels: {},
  };
}

/** `a` and `a2` in `g1`, beside a column of `b` over `c`. */
const NESTED = layout(
  split([group("g1", ["a", "a2"]), split([group("g2", ["b"]), group("g3", ["c"])])]),
);

describe("placesOf and showPosition", () => {
  it("takes a sibling group's panel and the side when it stood alone", () => {
    const beside = placesOf(layout(split([group("g1", ["a", "a2"]), group("g2", ["b"])])));
    const nested = placesOf(NESTED);

    expect([beside.get("b"), nested.get("b"), nested.get("c")]).toEqual([
      {
        window: "main",
        group: "g2",
        index: 0,
        neighbour: { kind: "split", panel: "a", side: "right" },
      },
      {
        window: "main",
        group: "g2",
        index: 0,
        neighbour: { kind: "split", panel: "c", side: "above" },
      },
      {
        window: "main",
        group: "g3",
        index: 0,
        neighbour: { kind: "split", panel: "b", side: "below" },
      },
    ]);
  });

  it("falls back to its neighbour, then to the right of the main grid", () => {
    const shape = dockShapeOf(layout(split([group("g1", ["a", "a2"])])));

    expect([
      showPosition({ window: "main", group: "g1", index: 9, neighbour: null }, shape),
      showPosition(
        {
          window: "main",
          group: "gone",
          index: 1,
          neighbour: { kind: "tab", panel: "a2", side: "after" },
        },
        shape,
      ),
      showPosition(
        {
          window: "main",
          group: "gone",
          index: 0,
          neighbour: { kind: "split", panel: "a", side: "below" },
        },
        shape,
      ),
      showPosition(
        {
          window: "main",
          group: "gone",
          index: 0,
          neighbour: { kind: "split", panel: "x", side: "left" },
        },
        shape,
      ),
      showPosition(undefined, shape),
    ]).toEqual([
      { kind: "group", group: "g1", index: 2 },
      { kind: "group", group: "g1", index: 2 },
      { kind: "split", panel: "a", side: "below" },
      { kind: "main-right" },
      { kind: "main-right" },
    ]);
  });
});
