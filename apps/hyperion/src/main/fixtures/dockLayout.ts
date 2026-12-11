/**
 * A layout the dock wrote (plan W02, W02.T8.a): 8.11.1's `toJSON()` of the development build's
 * default layout with copy 2 of `TEST PATTERN` split below `LIST TEST`, taken from Dockview in
 * jsdom (the group IDs given here). The layout parser's and the layout store's tests start from it
 * and change one thing each.
 */

import type { PanelPlace, SavedLayout } from "../../preload/api";

/** The groups' IDs, UUIDs as `groupIdGenerator` gives them. */
export const GROUPS = {
  left: "6f1c3e2a-5b7d-4e19-9a2c-1d8e4f6b7a01",
  right: "a2d94b71-3c5e-4f80-8b16-2e7f9c0d5a12",
  below: "246341f9-5f69-479b-a314-ab230b5836e6",
  /** {@link POPPED_OUT}'s popout of `TEST PATTERN` alone. */
  alone: "0c8e2f4a-6b1d-4c3e-9f5a-7d2b8e1c4a60",
  /** {@link POPPED_OUT}'s split popout: its left group, `LIST TEST`'s, and its right. */
  splitLeft: "5e7a9c1b-3d2f-4a6e-8b0c-9f1e3d5a7b42",
  splitRight: "9d3f5b7a-1c2e-4d6f-8a0b-2c4e6f8a0b13",
} as const;

/** Dockview's own saved form, as `toJSON()` gives it. */
export const DOCK_WROTE = {
  grid: {
    root: {
      type: "branch",
      data: [
        {
          type: "leaf",
          data: { views: ["test-pattern"], activeView: "test-pattern", id: GROUPS.left },
          size: 600,
        },
        {
          type: "branch",
          data: [
            {
              type: "leaf",
              data: { views: ["list-test"], activeView: "list-test", id: GROUPS.right },
              size: 400,
            },
            {
              type: "leaf",
              data: { views: ["test-pattern:2"], activeView: "test-pattern:2", id: GROUPS.below },
              size: 400,
            },
          ],
          size: 600,
        },
      ],
      size: 800,
    },
    width: 1200,
    height: 800,
    orientation: "HORIZONTAL",
  },
  panels: {
    "test-pattern": { id: "test-pattern", contentComponent: "test-pattern", title: "TEST PATTERN" },
    "list-test": { id: "list-test", contentComponent: "list-test", title: "LIST TEST" },
    "test-pattern:2": {
      id: "test-pattern:2",
      contentComponent: "test-pattern",
      title: "TEST PATTERN 2",
    },
  },
  activeGroup: GROUPS.below,
} as const;

/**
 * A layout of two popouts (plan W03, W03.T6), as 8.11.1's `toJSON()` wrote it in jsdom from
 * {@link DOCK_WROTE} (the group IDs and boxes given here): `TEST PATTERN`'s group popped out whole,
 * then `LIST TEST`'s, with copy 2 of `TEST PATTERN` moved to its right in that popout. The main
 * grid holds the two groups they came from, empty and hidden, and the group below, emptied, is
 * gone.
 */
export const POPPED_OUT = {
  grid: {
    root: {
      type: "branch",
      data: [
        { type: "leaf", data: { views: [], id: GROUPS.left }, size: 600, visible: false },
        { type: "leaf", data: { views: [], id: GROUPS.right }, size: 1200, visible: false },
      ],
      size: 800,
    },
    width: 1200,
    height: 800,
    orientation: "HORIZONTAL",
  },
  panels: DOCK_WROTE.panels,
  activeGroup: GROUPS.splitRight,
  popoutGroups: [
    {
      gridReferenceGroup: GROUPS.left,
      position: { top: 120, left: 1700, width: 640, height: 480 },
      url: "/popout.html",
      data: { views: ["test-pattern"], activeView: "test-pattern", id: GROUPS.alone },
    },
    {
      gridReferenceGroup: GROUPS.right,
      position: { top: 640, left: 1700, width: 1024, height: 400 },
      url: "/popout.html",
      grid: {
        root: {
          type: "branch",
          data: [
            {
              type: "leaf",
              data: { views: ["list-test"], activeView: "list-test", id: GROUPS.splitLeft },
              size: 512,
            },
            {
              type: "leaf",
              data: {
                views: ["test-pattern:2"],
                activeView: "test-pattern:2",
                id: GROUPS.splitRight,
              },
              size: 512,
            },
          ],
          size: 400,
        },
        width: 1024,
        height: 400,
        orientation: "HORIZONTAL",
      },
    },
  ],
} as const;

/** Where a hidden panel stood: second in the left group, after `TEST PATTERN`'s tab. */
export const PLACE: PanelPlace = {
  group: GROUPS.left,
  index: 1,
  neighbour: { kind: "tab", panel: "test-pattern", side: "after" },
  window: { kind: "main" },
};

/** The layout the controller saves: Dockview's part, no hidden place, and the title's preset. */
export const SAVED: SavedLayout = {
  version: 1,
  dockview: DOCK_WROTE,
  hiddenPlaces: {},
  activePreset: "DEFAULT",
  locked: false,
  basePreset: "DEFAULT",
  previous: null,
};

/** `value` with the member at `path` set to `to`, every other member as it was. */
export function changed(
  value: unknown,
  path: ReadonlyArray<string | number>,
  to: unknown,
): unknown {
  const [head, ...rest] = path;
  if (head === undefined) {
    return to;
  }
  if (Array.isArray(value) && typeof head === "number") {
    const items: ReadonlyArray<unknown> = value;
    return items.map((each, index) => (index === head ? changed(each, rest, to) : each));
  }
  if (typeof value === "object" && value !== null && typeof head === "string") {
    const entries = Object.entries(value);
    const own = entries.find(([name]) => name === head)?.[1];
    return Object.fromEntries([
      ...entries.filter(([name]) => name !== head),
      [head, changed(own, rest, to)],
    ]);
  }
  throw new Error(`no member ${String(head)} to change`);
}
