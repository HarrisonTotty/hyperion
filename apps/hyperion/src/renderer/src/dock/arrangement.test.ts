import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";
import { describe, expect, it } from "vitest";

import { sameArrangement } from "./arrangement";

type GridNode = SerializedDockview["grid"]["root"];

function group(
  id: string,
  views: ReadonlyArray<string>,
  size: number,
  activeView?: string,
): GridNode {
  return {
    type: "leaf",
    data: { id, views: [...views], ...(activeView === undefined ? {} : { activeView }) },
    size,
  };
}

function split(children: ReadonlyArray<GridNode>, size: number): GridNode {
  return { type: "branch", data: [...children], size };
}

/** A layout of `root` in a grid of `width` × `height`. */
function layout(root: GridNode, width = 1000, height = 600): SerializedDockview {
  return { grid: { root, width, height, orientation: Orientation.HORIZONTAL }, panels: {} };
}

/** `TEST PATTERN` and `TEST PATTERN 2` in one group, beside `LIST TEST`, at `share` of the width. */
function twoGroups(share: number, widthPx = 1000): SerializedDockview {
  return layout(
    split(
      [
        group("a", ["test-pattern", "test-pattern:2"], share * widthPx),
        group("b", ["list-test"], (1 - share) * widthPx),
      ],
      600,
    ),
    widthPx,
  );
}

describe("sameArrangement", () => {
  it("is the same whatever the tab shown, the group IDs and the window's size", () => {
    const base = twoGroups(0.5);
    const otherTabAndIds = layout(
      split(
        [
          group("x", ["test-pattern", "test-pattern:2"], 500, "test-pattern:2"),
          group("y", ["list-test"], 500),
        ],
        600,
      ),
    );

    expect([
      sameArrangement(base, otherTabAndIds),
      // A smaller window, its sizes rounded half a point off.
      sameArrangement(base, twoGroups(0.505, 640)),
    ]).toEqual([true, true]);
  });

  it("differs when a panel moves group or a split moves a point", () => {
    const base = twoGroups(0.5);
    const movedGroup = layout(
      split(
        [group("a", ["test-pattern"], 500), group("b", ["test-pattern:2", "list-test"], 500)],
        600,
      ),
    );
    const reordered = layout(
      split(
        [group("a", ["test-pattern:2", "test-pattern"], 500), group("b", ["list-test"], 500)],
        600,
      ),
    );

    expect([
      sameArrangement(base, movedGroup),
      sameArrangement(base, reordered),
      sameArrangement(base, twoGroups(0.515)),
    ]).toEqual([false, false, false]);
  });
});
