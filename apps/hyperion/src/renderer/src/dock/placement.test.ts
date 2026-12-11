import { describe, expect, it } from "vitest";

import { dockShapeOf, placesOf, showPosition } from "./placement";
import type {
  DockviewBranchJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  PanelNeighbour,
  PanelPlace,
} from "../../../preload/api";
import type { DockSizes, ShowPosition, ShownPanel } from "./placement";

type GridNode = DockviewNodeJson;

/** A group of `views`, `sizePx` CSS px along its branch. */
function group(id: string, views: ReadonlyArray<string>, sizePx = 500): GridNode {
  return { type: "leaf", data: { id, views: [...views] }, size: sizePx };
}

/** A branch of `children`, `sizePx` CSS px across them. */
function split(children: ReadonlyArray<GridNode>, sizePx = 600): DockviewBranchJson {
  return { type: "branch", data: [...children], size: sizePx };
}

/** A layout of `root`, its children laid out left to right. */
function layout(root: DockviewBranchJson): DockviewLayoutJson {
  return {
    grid: { root, width: 1000, height: 600, orientation: "HORIZONTAL" },
    panels: {},
  };
}

/** A dock whose every strip has room, so that sizes never move a show. */
const ROOMY: DockSizes = { full: () => false, heightPx: () => 0, minimumHeightPx: () => 0 };

/** A panel shown, `X`, of a 200 px minimum. */
const SHOWN: ShownPanel = { title: "X", minimumHeightPx: 200 };

/**
 * A dock whose strips are full in the groups of `full` alone, each group `heightPx` high and of a
 * 300 px minimum.
 */
function sizes(full: ReadonlyArray<string>, heightPx: number): DockSizes {
  return {
    full: (id) => full.includes(id),
    heightPx: () => heightPx,
    minimumHeightPx: () => 300,
  };
}

/** The place of a panel whose group is gone, with `neighbour`. */
function gone(neighbour: PanelNeighbour | null): PanelPlace {
  return { window: { kind: "main" }, group: "gone", index: 0, neighbour };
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
        window: { kind: "main" },
        group: "g2",
        index: 0,
        neighbour: { kind: "split", panel: "a", side: "right" },
      },
      {
        window: { kind: "main" },
        group: "g2",
        index: 0,
        neighbour: { kind: "split", panel: "c", side: "above" },
      },
      {
        window: { kind: "main" },
        group: "g3",
        index: 0,
        neighbour: { kind: "split", panel: "b", side: "below" },
      },
    ]);
  });

  it("takes the tab before it, else the tab after it, as its neighbour", () => {
    const places = placesOf(NESTED);

    expect([places.get("a2")?.neighbour, places.get("a")?.neighbour]).toEqual([
      { kind: "tab", panel: "a", side: "after" },
      { kind: "tab", panel: "a2", side: "before" },
    ]);
  });

  it("shows in its group at its index, held to the strip", () => {
    const shape = dockShapeOf(layout(split([group("g1", ["a", "a2"])])), ROOMY);

    expect(
      showPosition(
        { window: { kind: "main" }, group: "g1", index: 9, neighbour: null },
        shape,
        SHOWN,
      ),
    ).toEqual({
      kind: "group",
      group: "g1",
      index: 2,
    });
  });
});

describe("a full group (plan W07, W07.T2.b)", () => {
  const ONE_GROUP = layout(split([group("g1", ["a", "a2"])]));
  const IN_G1: PanelPlace = { window: { kind: "main" }, group: "g1", index: 1, neighbour: null };

  describe("shows a panel into its full group", () => {
    it("below it where the height holds both", () => {
      // 500 px holds the group's 300 px and the panel's 200 px.
      expect(showPosition(IN_G1, dockShapeOf(ONE_GROUP, sizes(["g1"], 500)), SHOWN)).toEqual({
        kind: "split",
        panel: "a",
        side: "below",
      });
    });

    it("to its right where it does not", () => {
      expect(showPosition(IN_G1, dockShapeOf(ONE_GROUP, sizes(["g1"], 499)), SHOWN)).toEqual({
        kind: "split",
        panel: "a",
        side: "right",
      });
    });
  });

  it("splits beside a full neighbour's group", () => {
    const place = gone({ kind: "tab", panel: "a2", side: "after" });

    expect(showPosition(place, dockShapeOf(ONE_GROUP, sizes(["g1"], 800)), SHOWN)).toEqual({
      kind: "split",
      panel: "a",
      side: "below",
    });
  });
});

describe("falls back to its neighbour, then to the right of the main grid", () => {
  const shape = dockShapeOf(layout(split([group("g1", ["a", "a2"])])), ROOMY);

  it.each<[string, PanelPlace | undefined, ShowPosition]>([
    [
      "beside its tab neighbour",
      gone({ kind: "tab", panel: "a2", side: "after" }),
      { kind: "group", group: "g1", index: 2 },
    ],
    [
      "before its tab neighbour",
      gone({ kind: "tab", panel: "a2", side: "before" }),
      { kind: "group", group: "g1", index: 1 },
    ],
    [
      "on its split neighbour's side",
      gone({ kind: "split", panel: "a", side: "below" }),
      { kind: "split", panel: "a", side: "below" },
    ],
    [
      "on the right where its neighbour is gone too",
      gone({ kind: "split", panel: "x", side: "left" }),
      { kind: "main-right" },
    ],
    ["on the right with no place", undefined, { kind: "main-right" }],
  ])("%s", (_case, place, position) => {
    expect(showPosition(place, shape, SHOWN)).toEqual(position);
  });
});

describe("a popout's places (plan W03, W03.T8)", () => {
  /** A popout's box: its frame's top left and its content's size, as Dockview saves it. */
  const BOX = { left: 1700, top: 120, width: 640, height: 480 };

  /**
   * `a` alone in the main grid, a popout of `b` and `b2` in one group, and a split popout of `c`
   * beside `d`, the one it came from left empty and hidden.
   */
  const POPPED: DockviewLayoutJson = {
    ...layout(split([group("g1", ["a"]), { ...group("g0", []), visible: false }])),
    popoutGroups: [
      { data: { id: "p1", views: ["b", "b2"] }, position: BOX },
      {
        gridReferenceGroup: "g0",
        grid: {
          root: split([group("p2", ["c"]), group("p3", ["d"])]),
          width: 640,
          height: 480,
          orientation: "HORIZONTAL",
        },
        position: { ...BOX, top: 700 },
      },
    ],
  };

  it("records the box of a popout a panel is hidden from", () => {
    const places = placesOf(POPPED);

    expect([places.get("b2"), places.get("c")]).toEqual([
      {
        window: { kind: "popout", box: BOX },
        group: "p1",
        index: 1,
        neighbour: { kind: "tab", panel: "b", side: "after" },
      },
      {
        window: { kind: "popout", box: { ...BOX, top: 700 } },
        group: "p2",
        index: 0,
        neighbour: { kind: "split", panel: "d", side: "left" },
      },
    ]);
  });

  it("shows nothing into a hidden group", () => {
    // A panel hidden from g0 beside `a`, which has since moved to g1.
    const place: PanelPlace = {
      window: { kind: "main" },
      group: "g0",
      index: 0,
      neighbour: { kind: "tab", panel: "a", side: "after" },
    };

    expect(showPosition(place, dockShapeOf(POPPED, ROOMY), SHOWN)).toEqual({
      kind: "group",
      group: "g1",
      index: 1,
    });
  });

  it("shows a panel beside its neighbour in a popout", () => {
    const place: PanelPlace = {
      window: { kind: "main" },
      group: "gone",
      index: 1,
      neighbour: { kind: "tab", panel: "c", side: "after" },
    };

    expect(showPosition(place, dockShapeOf(POPPED, ROOMY), SHOWN)).toEqual({
      kind: "group",
      group: "p2",
      index: 1,
    });
  });
});
