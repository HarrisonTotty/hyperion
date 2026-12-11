import { describe, expect, it } from "vitest";

import type { DockviewLayoutJson, PanelPlace, PresetLayout, ScreenBox } from "../../../preload/api";
import { sameArrangement } from "./arrangement";
import { freshGroupIds } from "./groupIds";

/** IDs `n1`, `n2`, … in the order they are asked for. */
function counter(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `n${String(next)}`;
  };
}

/** A box a popout was saved at. */
const BOX: ScreenBox = { left: 1700, top: 120, width: 640, height: 480 };

/**
 * `TEST PATTERN` in `g1`, beside a column of `LIST TEST` in `g2` over `g3`, left empty and hidden
 * by its popout of copy 2 of `TEST PATTERN`; a split popout of copies 3 and 4.
 */
const LAYOUT: DockviewLayoutJson = {
  grid: {
    root: {
      type: "branch",
      data: [
        { type: "leaf", data: { id: "g1", views: ["test-pattern"] }, size: 500 },
        {
          type: "branch",
          data: [
            { type: "leaf", data: { id: "g2", views: ["list-test"] }, size: 300 },
            { type: "leaf", data: { id: "g3", views: [] }, size: 300, visible: false },
          ],
          size: 500,
        },
      ],
      size: 600,
    },
    width: 1000,
    height: 600,
    orientation: "HORIZONTAL",
  },
  panels: {},
  activeGroup: "g2",
  popoutGroups: [
    { gridReferenceGroup: "g3", position: BOX, data: { id: "p1", views: ["test-pattern:2"] } },
    {
      position: { ...BOX, top: 700 },
      grid: {
        root: {
          type: "branch",
          data: [
            { type: "leaf", data: { id: "p2", views: ["test-pattern:3"] }, size: 320 },
            { type: "leaf", data: { id: "p3", views: ["test-pattern:4"] }, size: 320 },
          ],
          size: 480,
        },
        width: 640,
        height: 480,
        orientation: "HORIZONTAL",
      },
    },
  ],
};

/** A place in `group`, beside `TEST PATTERN`. */
function placeIn(group: string): PanelPlace {
  return {
    group,
    index: 1,
    neighbour: { kind: "tab", panel: "test-pattern", side: "after" },
    window: { kind: "main" },
  };
}

/** {@link LAYOUT} with `TEST PATTERN 5` hidden from `g1` and `TEST PATTERN 6` from a group gone. */
const PRESET: PresetLayout = {
  dockview: LAYOUT,
  hiddenPlaces: { "test-pattern:5": placeIn("g1"), "test-pattern:6": placeIn("gone") },
};

describe("fresh group IDs (plan W06, W06.T1.b)", () => {
  it("gives every group a new ID and keeps every reference to it", () => {
    const fresh = freshGroupIds(PRESET, counter());

    expect([fresh.dockview.grid.root, fresh.dockview.activeGroup, fresh.hiddenPlaces]).toEqual([
      {
        type: "branch",
        data: [
          { type: "leaf", data: { id: "n1", views: ["test-pattern"] }, size: 500 },
          {
            type: "branch",
            data: [
              { type: "leaf", data: { id: "n2", views: ["list-test"] }, size: 300 },
              { type: "leaf", data: { id: "n3", views: [] }, size: 300, visible: false },
            ],
            size: 500,
          },
        ],
        size: 600,
      },
      "n2",
      { "test-pattern:5": placeIn("n1"), "test-pattern:6": placeIn("n7") },
    ]);
  });

  it("renames a popout's groups and its reference group", () => {
    const fresh = freshGroupIds(PRESET, counter());

    expect(
      fresh.dockview.popoutGroups?.map((popout) =>
        "grid" in popout
          ? [popout.gridReferenceGroup, popout.position, popout.grid.root.data]
          : [popout.gridReferenceGroup, popout.position, popout.data],
      ),
    ).toEqual([
      ["n3", BOX, { id: "n4", views: ["test-pattern:2"] }],
      [
        undefined,
        { ...BOX, top: 700 },
        [
          { type: "leaf", data: { id: "n5", views: ["test-pattern:3"] }, size: 320 },
          { type: "leaf", data: { id: "n6", views: ["test-pattern:4"] }, size: 320 },
        ],
      ],
    ]);
  });

  it("keeps the arrangement", () => {
    expect(sameArrangement(freshGroupIds(PRESET, counter()).dockview, LAYOUT)).toBe(true);
  });

  it("leaves the layout given as it was", () => {
    const given = structuredClone(PRESET);
    freshGroupIds(given, counter());

    expect(given).toEqual(PRESET);
  });
});
