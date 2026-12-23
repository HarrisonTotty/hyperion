import { describe, expect, it } from "vitest";

import type {
  DockviewBranchJson,
  DockviewGridJson,
  DockviewLayoutJson,
  DockviewLeafJson,
  DockviewNodeJson,
} from "../../../preload/api";
import type { ResizeDirection } from "./dockCommands";
import {
  gridHolding,
  type ResizeEdge,
  resizeEdge,
  resizeWords,
  shareOf,
  splitAcross,
} from "./resize";

/** A group of one panel, its ID its panel's, `size` px across its parent. */
function leaf(id: string, size: number, visible = true): DockviewLeafJson {
  return {
    type: "leaf",
    data: { id, views: [id], activeView: id },
    size,
    ...(visible ? {} : { visible: false }),
  };
}

function branch(size: number, ...data: ReadonlyArray<DockviewNodeJson>): DockviewBranchJson {
  return { type: "branch", data, size };
}

/** A grid of 1000 × 600 px whose root lays `data` out side by side, left to right. */
function row(...data: ReadonlyArray<DockviewNodeJson>): DockviewGridJson {
  return { root: branch(600, ...data), width: 1000, height: 600, orientation: "HORIZONTAL" };
}

/** Every group's least length, 100 px, but where `minimums` gives one. */
function minimums(given: Readonly<Record<string, number>> = {}): (group: string) => number {
  return (group) => given[group] ?? 100;
}

/** The edge a 32 px step moves for `group`. */
function edgeOf(
  grid: DockviewGridJson,
  group: string,
  direction: ResizeDirection,
  minimumPx: (group: string) => number = minimums(),
): ResizeEdge | null {
  return resizeEdge(grid, group, direction, 32, minimumPx);
}

/** Which group gives the step and which takes it. */
function pairOf(
  edge: ResizeEdge | null,
): { readonly giver: string | undefined; readonly taker: string | undefined } | null {
  return edge === null ? null : { giver: edge.giver?.group, taker: edge.taker?.group };
}

describe("the edge a resize moves", () => {
  it("moves the edge toward the arrow where a neighbour stands that way", () => {
    const grid = row(leaf("a", 300), leaf("b", 400), leaf("c", 300));

    expect(pairOf(edgeOf(grid, "a", "right"))).toEqual({ giver: "b", taker: "a" });
  });

  it("moves the edge behind it where none does", () => {
    const grid = row(leaf("a", 300), leaf("b", 400), leaf("c", 300));

    expect(pairOf(edgeOf(grid, "c", "right"))).toEqual({ giver: "c", taker: "b" });
  });

  it("finds the edge in the group's nearest split across the axis", () => {
    // Right of `a`, a column of `b` over a row of `c` and `d`: `c` stands in two splits across
    // its width, the row and, further out, the grid's own.
    const grid = row(
      leaf("a", 500),
      branch(500, leaf("b", 300), branch(300, leaf("c", 250), leaf("d", 250))),
    );

    expect(pairOf(edgeOf(grid, "c", "right"))).toEqual({ giver: "d", taker: "c" });
  });

  it("moves a height in a column", () => {
    // `b` and `c` stand one above the other in the column to the right of `a`.
    const grid = row(leaf("a", 500), branch(500, leaf("b", 300), leaf("c", 300)));
    const edge = edgeOf(grid, "b", "down");

    expect([edge?.axis, pairOf(edge)]).toEqual(["height", { giver: "c", taker: "b" }]);
  });

  it("sizes a branch through a group standing directly in it", () => {
    // The column right of `a` holds a row of `x` and `y`, then `b`, which stands in it directly.
    const grid = row(
      leaf("a", 500),
      branch(500, branch(300, leaf("x", 250), leaf("y", 250)), leaf("b", 300)),
    );

    expect(edgeOf(grid, "a", "right")?.giver).toEqual({ group: "b", sizePx: 468 });
  });

  it("sizes the focused group alone where no group stands directly in its neighbour", () => {
    const grid = row(
      leaf("a", 500),
      branch(
        500,
        branch(300, leaf("x", 250), leaf("y", 250)),
        branch(300, leaf("z", 250), leaf("w", 250)),
      ),
    );
    const edge = edgeOf(grid, "a", "right");

    expect([edge?.giver, edge?.taker]).toEqual([null, { group: "a", sizePx: 532 }]);
  });

  it("cuts the step to what the giver holds above its minimum", () => {
    const grid = row(leaf("a", 500), leaf("b", 500));

    expect(edgeOf(grid, "a", "right", minimums({ b: 480 }))?.stepPx).toBe(20);
  });

  it("takes a branch's minimum as its widest group's", () => {
    // The column's groups stand one above the other: it is as narrow as its widest minimum.
    const grid = row(leaf("a", 500), branch(500, leaf("b", 300), leaf("c", 300)));

    expect(edgeOf(grid, "a", "right", minimums({ b: 300, c: 490 }))?.stepPx).toBe(10);
  });

  it("gives both new sizes as read before the step", () => {
    const grid = row(leaf("a", 400), leaf("b", 600));
    const edge = edgeOf(grid, "a", "right");

    expect([edge?.giver, edge?.taker]).toEqual([
      { group: "b", sizePx: 568 },
      { group: "a", sizePx: 432 },
    ]);
  });

  it("passes over a hidden neighbour", () => {
    // `h` is the hidden group a popped-out group leaves in the main grid.
    const grid = row(leaf("h", 0, false), leaf("a", 500), leaf("b", 500));

    expect(pairOf(edgeOf(grid, "a", "left"))).toEqual({ giver: "a", taker: "b" });
  });

  it("passes over a split whose other groups are hidden", () => {
    // Right of `a`, a column of `b` over a row of `c` and `d`, `d` popped out: the row is no split
    // for `c`, and the edge is the grid's own, between `a` and the column.
    const grid = row(
      leaf("a", 500),
      branch(500, leaf("b", 300), branch(300, leaf("c", 500), leaf("d", 0, false))),
    );

    expect(pairOf(edgeOf(grid, "c", "left"))).toEqual({ giver: "a", taker: "b" });
  });

  it("answers none where its neighbour holds no group directly, in a split of three", () => {
    // The column holds rows alone, so no group's size reaches its width, and the one call the
    // focused group would make Dockview gives to `c`, the split's last.
    const grid = row(
      leaf("a", 400),
      branch(
        400,
        branch(300, leaf("x", 200), leaf("y", 200)),
        branch(300, leaf("z", 200), leaf("w", 200)),
      ),
      leaf("c", 400),
    );

    expect(edgeOf(grid, "a", "right")).toBeNull();
  });

  it("answers none with no split across the axis", () => {
    const grid = row(leaf("a", 500), leaf("b", 500));

    expect(edgeOf(grid, "a", "up")).toBeNull();
  });
});

describe("a resize's outcome", () => {
  it("gives a group's share of its window's dock", () => {
    const layout: DockviewLayoutJson = {
      grid: row(leaf("a", 520), branch(480, leaf("b", 450), leaf("c", 150))),
      panels: {},
    };

    expect([shareOf(layout, "a", "width"), shareOf(layout, "c", "height")]).toEqual([0.52, 0.25]);
  });

  it("words the share, then why nothing moved", () => {
    expect([
      resizeWords("TEST PATTERN", "width", 0.524, null),
      resizeWords("LIST TEST", "height", 1, "no-split"),
      resizeWords("TEST PATTERN", "width", 0.333, "out-of-reach"),
    ]).toEqual([
      "TEST PATTERN WIDTH 52 %",
      "LIST TEST HEIGHT 100 % · NO SPLIT",
      "TEST PATTERN WIDTH 33 % · DRAG TO RESIZE",
    ]);
  });

  it("tells a split across the axis from none, a hidden neighbour none", () => {
    const pair = row(leaf("a", 500), leaf("b", 500));
    const alone = row(leaf("a", 1000), leaf("h", 0, false));

    expect([
      splitAcross(pair, "a", "width"),
      splitAcross(pair, "a", "height"),
      splitAcross(alone, "a", "width"),
    ]).toEqual([true, false, false]);
  });

  it("finds no grid for a group alone in a popout, and gives it the whole of its window", () => {
    const layout: DockviewLayoutJson = {
      grid: row(leaf("a", 1000)),
      panels: {},
      popoutGroups: [{ data: { id: "p", views: ["p"], activeView: "p" }, position: null }],
    };

    expect([gridHolding(layout, "p"), shareOf(layout, "p", "width")]).toEqual([null, 1]);
  });
});
