import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";
import { describe, expect, it } from "vitest";

import { sameArrangement } from "./arrangement";

type GridNode = SerializedDockview["grid"]["root"];

/** A group of `views`, `sizePx` CSS px along its branch. */
function group(
  id: string,
  views: ReadonlyArray<string>,
  sizePx: number,
  activeView?: string,
): GridNode {
  return {
    type: "leaf",
    data: { id, views: [...views], ...(activeView === undefined ? {} : { activeView }) },
    size: sizePx,
  };
}

/** A branch of `children`, `sizePx` CSS px across them. */
function split(children: ReadonlyArray<GridNode>, sizePx: number): GridNode {
  return { type: "branch", data: [...children], size: sizePx };
}

/** A layout of `root` in a grid of `widthPx` × `heightPx`, CSS px. */
function layout(root: GridNode, widthPx = 1000, heightPx = 600): SerializedDockview {
  return {
    grid: { root, width: widthPx, height: heightPx, orientation: Orientation.HORIZONTAL },
    panels: {},
  };
}

/**
 * `TEST PATTERN` and `TEST PATTERN 2` in one group, beside `LIST TEST`, the first group at `share`
 * of a grid `widthPx` CSS px wide.
 */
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
      // A smaller window, its sizes rounded nine tenths of a point off.
      sameArrangement(base, twoGroups(0.509, 640)),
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
      // A point and a tenth.
      sameArrangement(base, twoGroups(0.511)),
    ]).toEqual([false, false, false]);
  });
});
