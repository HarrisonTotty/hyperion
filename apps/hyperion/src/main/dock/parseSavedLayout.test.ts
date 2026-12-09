import { describe, expect, it } from "vitest";

import { changed, DOCK_WROTE, GROUPS, PLACE, SAVED } from "../fixtures/dockLayout";
import { parseLayoutFile } from "../profileStore";
import { LayoutStore } from "./layoutStore";
import {
  describeLeftOut,
  MAX_GRID_DEPTH,
  MAX_LAYOUT_ENTRIES,
  parseHiddenPlaces,
  parseSavedLayout,
} from "./parseSavedLayout";

/** A development build, which offers the test panels. */
const DEVELOPMENT = { developmentBuild: true } as const;

/** A built run, which offers none of them. */
const BUILT = { developmentBuild: false } as const;

/** A leaf of one group holding `view`, as Dockview writes it. */
function leaf(id: string, view: string): unknown {
  return { type: "leaf", data: { id, views: [view], activeView: view }, size: 400 };
}

/** SAVED with its grid's root holding `data`. */
function withRootData(data: unknown): unknown {
  return changed(SAVED, ["dockview", "grid", "root", "data"], data);
}

/** Why a layout is refused, or `read` where it is not. */
function refusal(value: unknown): string {
  const read = parseSavedLayout(value, DEVELOPMENT);
  return read.kind === "refused" ? read.reason : "read";
}

describe("the dock's saved layout", () => {
  it("keeps a layout the dock wrote as it was", () => {
    expect(parseSavedLayout(SAVED, DEVELOPMENT)).toEqual({
      kind: "layout",
      layout: SAVED,
      dropped: [],
      leftOut: 0,
    });
  });

  it("drops a development panel in a built run from its group and the hidden places", () => {
    const layout = { ...SAVED, hiddenPlaces: { "list-test": PLACE } };

    expect(parseSavedLayout(layout, BUILT)).toEqual({
      kind: "layout",
      layout: {
        ...SAVED,
        dockview: {
          grid: { ...DOCK_WROTE.grid, root: { type: "branch", data: [], size: 800 } },
          panels: {},
        },
        hiddenPlaces: {},
      },
      dropped: ["test-pattern", "list-test", "test-pattern:2"],
      leftOut: 0,
    });
  });

  it("drops a further copy of a one-copy panel", () => {
    const right = ["dockview", "grid", "root", "data", 1, "data", 0, "data"];
    const withCopy = changed(
      changed(SAVED, [...right, "views"], ["list-test", "list-test:2"]),
      ["dockview", "panels", "list-test:2"],
      { id: "list-test:2", contentComponent: "list-test", title: "LIST TEST 2" },
    );

    expect(parseSavedLayout(withCopy, DEVELOPMENT)).toEqual({
      kind: "layout",
      layout: SAVED,
      dropped: ["list-test:2"],
      leftOut: 0,
    });
  });

  it("prunes a group and a branch left empty", () => {
    const layout = {
      ...SAVED,
      dockview: {
        ...DOCK_WROTE,
        grid: {
          ...DOCK_WROTE.grid,
          root: {
            ...DOCK_WROTE.grid.root,
            data: [
              DOCK_WROTE.grid.root.data[0],
              {
                type: "branch",
                data: [leaf(GROUPS.right, "list-test:2"), leaf(GROUPS.below, "list-test:3")],
                size: 600,
              },
            ],
          },
        },
        panels: {
          "test-pattern": DOCK_WROTE.panels["test-pattern"],
          "list-test:2": { id: "list-test:2", contentComponent: "list-test", title: "LIST TEST 2" },
          "list-test:3": { id: "list-test:3", contentComponent: "list-test", title: "LIST TEST 3" },
        },
      },
    };

    expect(parseSavedLayout(layout, DEVELOPMENT)).toEqual({
      kind: "layout",
      layout: {
        ...SAVED,
        // The active group was pruned, so none is named.
        dockview: {
          grid: {
            ...DOCK_WROTE.grid,
            root: { ...DOCK_WROTE.grid.root, data: [DOCK_WROTE.grid.root.data[0]] },
          },
          panels: { "test-pattern": DOCK_WROTE.panels["test-pattern"] },
        },
      },
      dropped: ["list-test:2", "list-test:3"],
      leftOut: 0,
    });
  });

  it("refuses another version, a malformed grid and a non-finite size", () => {
    const root = ["dockview", "grid", "root"];

    expect([
      refusal({ ...SAVED, version: 2 }),
      refusal(changed(SAVED, ["dockview", "grid", "orientation"], "DIAGONAL")),
      refusal(changed(SAVED, root, DOCK_WROTE.grid.root.data[0])),
      refusal(changed(SAVED, ["dockview", "grid", "width"], Number.NaN)),
      refusal(changed(SAVED, [...root, "data", 0, "size"], Number.POSITIVE_INFINITY)),
      refusal(changed(SAVED, [...root, "data", 1, "data", 1, "data", "id"], GROUPS.left)),
      refusal(changed(SAVED, [...root, "data", 1, "data", 1, "data", "views"], ["test-pattern"])),
    ]).toEqual([
      "its version is 2, not 1",
      "its grid's orientation is neither HORIZONTAL nor VERTICAL",
      "its grid's root is not a branch",
      "its grid's size is not finite and more than 0",
      "a node's size is not a finite length of at least 0",
      `its group "${GROUPS.left}" stands twice`,
      'its panel "test-pattern" stands in two places',
    ]);
  });

  it("gives the default for a file with no dock", () => {
    const read = parseLayoutFile({ version: 1, mainWindow: null }, DEVELOPMENT);
    if (read.kind !== "layout") {
      throw new Error("W01's file reads");
    }
    const store = new LayoutStore(
      { layout: () => read.layout, updateLayout: () => {} },
      DEVELOPMENT,
      () => {},
    );

    expect(store.load()).toEqual({ kind: "default" });
  });

  it("reads a file with no dock as none, with a note", () => {
    expect(parseLayoutFile({ version: 1, mainWindow: null }, DEVELOPMENT)).toEqual({
      kind: "layout",
      layout: {
        version: 1,
        mainWindow: null,
        dockview: null,
        hiddenPlaces: null,
        activePreset: null,
      },
      notes: ["it has no dock layout, so the dock opens on its default"],
    });
  });

  it("counts a view of no panel and a panel in no group as left out, not dropped", () => {
    const right = ["dockview", "grid", "root", "data", 1, "data", 0, "data", "views"];
    const strays = changed(
      changed(SAVED, right, ["list-test", "no-panel-entry"]),
      ["dockview", "panels", "test-pattern:3"],
      { id: "test-pattern:3", contentComponent: "test-pattern", title: "TEST PATTERN 3" },
    );

    expect(parseSavedLayout(strays, DEVELOPMENT)).toEqual({
      kind: "layout",
      layout: SAVED,
      dropped: [],
      leftOut: 2,
    });
  });
});

describe("the layout's caps and hostile input", () => {
  it("refuses a grid nested deeper than 32", () => {
    let node: unknown = leaf(GROUPS.left, "test-pattern");
    for (let depth = 0; depth < MAX_GRID_DEPTH; depth += 1) {
      node = { type: "branch", data: [node], size: 100 };
    }

    expect(refusal(withRootData([node]))).toBe(
      `its grid nests deeper than ${String(MAX_GRID_DEPTH)}`,
    );
  });

  it("refuses a grid of more than 512 nodes", () => {
    const leaves = Array.from({ length: MAX_LAYOUT_ENTRIES }, (_, n) =>
      leaf(`group-${String(n)}`, `missing-${String(n)}`),
    );

    expect(refusal(withRootData(leaves))).toBe(
      `its grid holds more than ${String(MAX_LAYOUT_ENTRIES)} nodes`,
    );
  });

  it("drops a panel named __proto__ and keeps the places' prototype", () => {
    const text = JSON.stringify(SAVED).replace(
      '"panels":{',
      '"panels":{"__proto__":{"id":"__proto__","contentComponent":"test-pattern","title":"X"},',
    );
    const layout: unknown = JSON.parse(
      text.replace('"hiddenPlaces":{}', `"hiddenPlaces":{"__proto__":${JSON.stringify(PLACE)}}`),
    );
    const read = parseSavedLayout(layout, DEVELOPMENT);
    const places = read.kind === "layout" ? read.layout.hiddenPlaces : null;

    expect([
      read.kind === "layout" ? read.dropped : read.kind,
      places === null ? null : Object.getPrototypeOf(places) === Object.prototype,
      places === null ? null : Object.keys(places),
    ]).toEqual([["__proto__"], true, []]);
  });

  it("refuses a Map where an object stands", () => {
    expect(refusal(changed(SAVED, ["dockview", "panels"], new Map()))).toBe(
      "its panels are not an object",
    );
  });

  it("names at most eight dropped panels for the log, quoted and cut, then counts the rest", () => {
    const dropped = ["x".repeat(80), ...Array.from({ length: 9 }, (_, n) => `copy-${String(n)}`)];

    expect(describeLeftOut({ dropped, leftOut: 3 })).toEqual([
      `the panel "${"x".repeat(64)}…", which this build doesn't hold`,
      ...Array.from(
        { length: 7 },
        (_, n) => `the panel "copy-${String(n)}", which this build doesn't hold`,
      ),
      "2 more panels this build doesn't hold",
      "3 entries out of the grid or out of shape",
    ]);
  });
});

describe("the hidden places", () => {
  it("keeps a first copy's place, drops an unknown panel's, and counts a further copy's and one out of shape", () => {
    expect(
      parseHiddenPlaces(
        {
          "list-test": PLACE,
          "test-pattern:2": PLACE,
          "no-such-panel": PLACE,
          "test-pattern": { ...PLACE, index: -1 },
        },
        DEVELOPMENT,
      ),
    ).toEqual({
      kind: "places",
      places: { "list-test": PLACE },
      dropped: ["no-such-panel"],
      leftOut: 2,
    });
  });

  it("reads none where the file has null", () => {
    expect(parseHiddenPlaces(null, DEVELOPMENT)).toEqual({
      kind: "places",
      places: {},
      dropped: [],
      leftOut: 0,
    });
  });
});
