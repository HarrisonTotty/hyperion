import { describe, expect, it } from "vitest";

import { dockShapeOf, placesOf, showPosition } from "./placement";
import type {
  DockviewBranchJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  PanelNeighbour,
  PanelPlace,
} from "../../../preload/api";
import type { ShowPosition } from "./placement";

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
    const shape = dockShapeOf(layout(split([group("g1", ["a", "a2"])])));

    expect(
      showPosition({ window: { kind: "main" }, group: "g1", index: 9, neighbour: null }, shape),
    ).toEqual({
      kind: "group",
      group: "g1",
      index: 2,
    });
  });
});

describe("falls back to its neighbour, then to the right of the main grid", () => {
  const shape = dockShapeOf(layout(split([group("g1", ["a", "a2"])])));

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
    expect(showPosition(place, shape)).toEqual(position);
  });
});
