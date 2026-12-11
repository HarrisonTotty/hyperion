import { describe, expect, it } from "vitest";

import type {
  DockviewBranchJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPopoutJson,
} from "../../../preload/api";
import { sameArrangement } from "./arrangement";

type GridNode = DockviewNodeJson;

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
function split(children: ReadonlyArray<GridNode>, sizePx: number): DockviewBranchJson {
  return { type: "branch", data: [...children], size: sizePx };
}

/** A layout of `root` in a grid of `widthPx` × `heightPx`, CSS px. */
function layout(root: DockviewBranchJson, widthPx = 1000, heightPx = 600): DockviewLayoutJson {
  return {
    grid: { root, width: widthPx, height: heightPx, orientation: "HORIZONTAL" },
    panels: {},
  };
}

/**
 * `TEST PATTERN` and `TEST PATTERN 2` in one group, beside `LIST TEST`, the first group at `share`
 * of a grid `widthPx` CSS px wide.
 */
function twoGroups(share: number, widthPx = 1000): DockviewLayoutJson {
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

/** A box a popout was saved at. */
const POPOUT_BOX = { left: 1700, top: 120, width: 640, height: 480 };

/** `TEST PATTERN` alone in the main grid, whose second group a popout left empty and hidden. */
const MAIN = split(
  [group("a", ["test-pattern"], 500), { ...group("b", [], 500), visible: false }],
  600,
);

/** A popout of one group of `views`, at `box`, from the group `b`. */
function onePopout(id: string, views: ReadonlyArray<string>, box = POPOUT_BOX): DockviewPopoutJson {
  return { gridReferenceGroup: "b", position: box, data: { id, views: [...views] } };
}

/** A popout of `LIST TEST` beside copy 2 of `TEST PATTERN`, the first at `share` of 640 px. */
function splitPopout(share: number, box = POPOUT_BOX): DockviewPopoutJson {
  return {
    position: box,
    grid: {
      root: split(
        [group("p", ["list-test"], share * 640), group("q", ["test-pattern:2"], (1 - share) * 640)],
        480,
      ),
      width: 640,
      height: 480,
      orientation: "HORIZONTAL",
    },
  };
}

/** {@link MAIN} with `popouts`. */
function withPopouts(popouts: ReadonlyArray<DockviewPopoutJson>): DockviewLayoutJson {
  return { ...layout(MAIN), popoutGroups: popouts };
}

describe("sameArrangement across windows (plan W06, W06.T1.b)", () => {
  it("tells a group moved into a popout", () => {
    // Copy 2's group, a popout of its own, moved to LIST TEST's right in LIST TEST's popout.
    const apart = withPopouts([
      onePopout("p", ["list-test"]),
      onePopout("q", ["test-pattern:2"], { ...POPOUT_BOX, top: 700 }),
    ]);

    expect(sameArrangement(apart, withPopouts([splitPopout(0.5)]))).toBe(false);
  });

  it("tells a split moved within a popout", () => {
    // A point and a tenth.
    expect(
      sameArrangement(withPopouts([splitPopout(0.5)]), withPopouts([splitPopout(0.511)])),
    ).toBe(false);
  });

  it("ignores a popout's box", () => {
    const moved = { left: 3000, top: 40, width: 900, height: 700 };

    expect(
      sameArrangement(
        withPopouts([onePopout("p", ["list-test"]), splitPopout(0.5)]),
        withPopouts([onePopout("r", ["list-test"], moved), splitPopout(0.5, moved)]),
      ),
    ).toBe(true);
  });

  it("matches the popouts whatever their order", () => {
    expect(
      sameArrangement(
        withPopouts([onePopout("p", ["list-test"]), splitPopout(0.5)]),
        withPopouts([splitPopout(0.5), onePopout("p", ["list-test"])]),
      ),
    ).toBe(true);
  });
});
