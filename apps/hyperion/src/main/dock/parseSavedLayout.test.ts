import { describe, expect, it } from "vitest";

import type { DockviewLayoutJson } from "../../preload/api";
import { changed, DOCK_WROTE, GROUPS, PLACE, POPPED_OUT, SAVED } from "../fixtures/dockLayout";
import { parseLayoutFile } from "../profileStore";
import { LayoutStore } from "./layoutStore";
import {
  describeLeftOut,
  MAX_GRID_DEPTH,
  MAX_LAYOUT_ENTRIES,
  parseDockview,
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

  it("answers the panel IDs it drops", () => {
    const read = parseSavedLayout(SAVED, BUILT);

    expect(read.kind === "layout" ? read.dropped : read.kind).toEqual([
      "test-pattern",
      "list-test",
      "test-pattern:2",
    ]);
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

  it("reads a layout without a lock as unlocked", () => {
    const { locked: _locked, ...unlockedFile } = SAVED;
    const read = parseSavedLayout(unlockedFile, DEVELOPMENT);

    expect(read.kind === "layout" ? read.layout.locked : read.kind).toBe(false);
  });

  it("reads a locked layout as locked", () => {
    expect(parseSavedLayout({ ...SAVED, locked: true }, DEVELOPMENT)).toMatchObject({
      kind: "layout",
      layout: { locked: true },
    });
  });

  it("refuses a lock that is not a boolean", () => {
    for (const locked of ["true", 1, {}, null]) {
      expect(parseSavedLayout({ ...SAVED, locked }, DEVELOPMENT)).toEqual({
        kind: "refused",
        reason: "its lock is not true or false",
      });
    }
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
      { layout: () => read.layout, updateLayout: () => {}, flushSync: () => {} },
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
        locked: false,
        basePreset: null,
        previous: null,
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
  // A node holding a panel, hidden, would list its panels as shown in the View menu, yet stand
  // nowhere: Dockview hides only a node that holds none.
  it("shows a group that holds a panel, though saved hidden", () => {
    const hidden = changed(DOCK_WROTE, ["grid", "root", "data", 0, "visible"], false);

    expect(keptDockview(hidden).grid).toEqual(DOCK_WROTE.grid);
  });

  it("shows a branch that holds a panel, though saved hidden", () => {
    const hidden = changed(DOCK_WROTE, ["grid", "root", "data", 1, "visible"], false);

    expect(keptDockview(hidden).grid).toEqual(DOCK_WROTE.grid);
  });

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

/** {@link PLACE} in a popout at `box`. */
function placeAtBox(box: unknown): unknown {
  return { ...PLACE, window: { kind: "popout", box } };
}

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

  it("keeps a hidden place's popout box", () => {
    // TEST PATTERN, hidden from a popout of its own (plan W03, W03.T8).
    const place = {
      ...PLACE,
      group: GROUPS.alone,
      index: 0,
      neighbour: null,
      window: { kind: "popout", box: { left: 1700, top: 120, width: 640, height: 480 } },
    };

    expect(parseHiddenPlaces({ "test-pattern": place }, DEVELOPMENT)).toEqual({
      kind: "places",
      places: { "test-pattern": place },
      dropped: [],
      leftOut: 0,
    });
  });

  it("drops a hidden place's box that is not finite", () => {
    const read = parseHiddenPlaces(
      {
        "test-pattern": placeAtBox({ left: Number.NaN, top: 120, width: 640, height: 480 }),
        "list-test": placeAtBox({
          left: 1700,
          top: 120,
          width: Number.POSITIVE_INFINITY,
          height: 480,
        }),
      },
      DEVELOPMENT,
    );

    // The rest of each place is kept, in the main window, each box counted as left out.
    expect(read).toEqual({
      kind: "places",
      places: { "test-pattern": PLACE, "list-test": PLACE },
      dropped: [],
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

/** {@link POPPED_OUT}'s popouts as the parser keeps them: everything but the page they named. */
const KEPT_POPOUTS = POPPED_OUT.popoutGroups.map(({ url: _page, ...kept }) => kept);

/** Dockview's part read from `value` in a development build, which must read. */
function keptDockview(value: unknown): DockviewLayoutJson {
  const read = parseDockview(value, DEVELOPMENT);
  if (read.kind === "refused") {
    throw new Error(`the layout is refused: ${read.reason}`);
  }
  return read.dockview;
}

/** {@link POPPED_OUT} with its popouts replaced by `to`. */
function popouts(to: unknown): unknown {
  return changed(POPPED_OUT, ["popoutGroups"], to);
}

describe("the popouts (plan W03, W03.T6)", () => {
  it("keeps a popout's groups, grid and box", () => {
    expect(keptDockview(POPPED_OUT).popoutGroups).toEqual(KEPT_POPOUTS);
  });

  it("keeps a popout's empty reference group", () => {
    // Both groups the popouts came from, though no panel is left in them, so Dock Back returns
    // there; each kept hidden, as Dockview left it.
    expect(keptDockview(POPPED_OUT).grid).toEqual(POPPED_OUT.grid);
  });

  it("keeps a popout's empty reference group hidden, though saved shown", () => {
    const shown = changed(POPPED_OUT, ["grid", "root", "data", 0, "visible"], true);

    expect(keptDockview(shown).grid).toEqual(POPPED_OUT.grid);
  });

  it("keeps hidden the empty group a split popout comes back to, though 0 px across", () => {
    // The dock gives a split popout with no origin one at its load (`savedDockview.ts`), and saves
    // it so; the rule that shows a leaf holding a panel leaves it hidden.
    const zero = changed(POPPED_OUT, ["grid", "root", "data", 1, "size"], 0);

    expect(keptDockview(zero).grid.root.data[1]).toEqual({
      type: "leaf",
      data: { views: [], id: GROUPS.right },
      size: 0,
      visible: false,
    });
  });

  it("keeps an active group that stands in a popout", () => {
    expect(keptDockview(POPPED_OUT).activeGroup).toBe(GROUPS.splitRight);
  });

  it("reads any popout URL as the popout page", () => {
    // The layout's page is never kept, so the dock opens each popout on its own page
    // (`savedDockview.test.ts`'s "keeps no page a layout names").
    const read = ["https://example.com/", "javascript:alert(1)", 7, undefined].map(
      (url) =>
        keptDockview(
          changed(
            changed(POPPED_OUT, ["popoutGroups", 0, "url"], url),
            ["popoutGroups", 1, "url"],
            url,
          ),
        ).popoutGroups,
    );

    expect(read).toEqual([KEPT_POPOUTS, KEPT_POPOUTS, KEPT_POPOUTS, KEPT_POPOUTS]);
  });

  it("drops a popout emptied of panels", () => {
    // A built run holds neither test panel: both popouts go, and the empty groups they came from
    // with them.
    expect(parseDockview(POPPED_OUT, BUILT)).toEqual({
      kind: "dockview",
      dockview: {
        grid: { ...POPPED_OUT.grid, root: { type: "branch", data: [], size: 800 } },
        panels: {},
      },
      dropped: ["test-pattern", "list-test", "test-pattern:2"],
      leftOut: 0,
    });
  });

  it("refuses a box that is not finite", () => {
    const reasons = [
      { top: Number.NaN, left: 1700, width: 640, height: 480 },
      { top: 120, left: Number.POSITIVE_INFINITY, width: 640, height: 480 },
      { top: 120, left: 1700, width: "640", height: 480 },
      { top: 120, left: 1700, width: 640 },
      [120, 1700, 640, 480],
    ].map((box) => {
      const read = parseDockview(
        changed(POPPED_OUT, ["popoutGroups", 0, "position"], box),
        DEVELOPMENT,
      );
      return read.kind === "refused" ? read.reason : "read";
    });

    expect(new Set(reasons)).toEqual(new Set(["a popout's box is not four finite numbers"]));
  });

  it("leaves out a box no window can take, and counts it", () => {
    const empty = changed(POPPED_OUT, ["popoutGroups", 0, "position", "width"], 0);
    const read = parseDockview(empty, DEVELOPMENT);

    expect(
      read.kind === "dockview"
        ? [read.dockview.popoutGroups?.map(({ position }) => position), read.leftOut]
        : read.reason,
    ).toEqual([[null, KEPT_POPOUTS[1]?.position], 1]);
  });

  it("keeps no empty group for a split popout with no box", () => {
    // The split popout's box no window can take: its groups dock into the main grid, so the group
    // it came from is no Dock Back target, and the main grid keeps only the one-group popout's.
    const boxless = changed(POPPED_OUT, ["popoutGroups", 1, "position", "height"], 0);
    const kept = keptDockview(boxless);

    expect([
      kept.popoutGroups?.map((popout) => popout.gridReferenceGroup),
      kept.grid.root.data.map((node) => (node.type === "leaf" ? node.data.id : "branch")),
    ]).toEqual([[GROUPS.left, undefined], [GROUPS.left]]);
  });

  it("refuses popouts out of shape and past the cap", () => {
    const [alone] = POPPED_OUT.popoutGroups;
    const reasons = [
      popouts({}),
      popouts(Array.from({ length: MAX_LAYOUT_ENTRIES + 1 }, () => null)),
      popouts([null]),
      changed(POPPED_OUT, ["popoutGroups", 0, "gridReferenceGroup"], 4),
      popouts([{ gridReferenceGroup: alone.gridReferenceGroup, position: alone.position }]),
    ].map((layout) => {
      const read = parseDockview(layout, DEVELOPMENT);
      return read.kind === "refused" ? read.reason : "read";
    });

    expect(reasons).toEqual([
      "its popouts are not a list",
      `it holds more than ${String(MAX_LAYOUT_ENTRIES)} popouts`,
      "a popout is not an object",
      "a popout's reference group is not a group's ID",
      "a popout holds neither a group nor a grid",
    ]);
  });

  it("keeps a popout's reference only where the main grid keeps that group", () => {
    const named = changed(POPPED_OUT, ["popoutGroups", 0, "gridReferenceGroup"], GROUPS.below);

    expect(keptDockview(named).popoutGroups).toEqual([
      { position: POPPED_OUT.popoutGroups[0].position, data: POPPED_OUT.popoutGroups[0].data },
      KEPT_POPOUTS[1],
    ]);
  });

  it("refuses a group that stands both in a popout and in the main grid", () => {
    const twice = changed(POPPED_OUT, ["popoutGroups", 0, "data", "id"], GROUPS.right);
    const read = parseDockview(twice, DEVELOPMENT);

    expect(read.kind === "refused" ? read.reason : "read").toBe(
      `its group "${GROUPS.right}" stands twice`,
    );
  });

  it("keeps the popouts through the whole file", () => {
    const file = { ...SAVED, dockview: POPPED_OUT, activePreset: null };
    const read = parseSavedLayout(file, DEVELOPMENT);

    expect(read.kind === "layout" ? read.layout.dockview.popoutGroups : read.kind).toEqual(
      KEPT_POPOUTS,
    );
  });
});

describe("the previous layout and the base preset (plan W06, W06.T3)", () => {
  /** {@link SAVED} as the layout a change replaced, CUSTOM, from the preset `HELM`. */
  const BEHIND = { ...SAVED, activePreset: null, basePreset: "HELM", previous: null };

  it("drops a previous layout's own previous layout", () => {
    const nested = { ...SAVED, previous: { ...BEHIND, previous: { ...SAVED, basePreset: "OLD" } } };
    const read = parseSavedLayout(nested, DEVELOPMENT);

    expect(read.kind === "layout" ? read.layout.previous : read.kind).toEqual({
      version: 1,
      dockview: DOCK_WROTE,
      hiddenPlaces: {},
      activePreset: null,
      locked: false,
      basePreset: "HELM",
    });
  });

  it("reads a layout without previous or basePreset as none", () => {
    const { previous: _previous, basePreset: _basePreset, ...older } = SAVED;
    const read = parseSavedLayout(older, DEVELOPMENT);

    expect(
      read.kind === "layout" ? [read.layout.previous, read.layout.basePreset] : read.kind,
    ).toEqual([null, null]);
  });

  it("refuses an active preset that is not a preset's name", () => {
    expect([
      refusal({ ...SAVED, activePreset: "helm" }),
      refusal({ ...SAVED, activePreset: "x".repeat(25) }),
    ]).toEqual([
      "its active preset is not a preset's name",
      "its active preset is not a preset's name",
    ]);
  });

  it("refuses a base preset that is not a preset's name", () => {
    expect([
      refusal({ ...SAVED, basePreset: "helm" }),
      refusal({ ...SAVED, basePreset: 7 }),
    ]).toEqual([
      "its base preset is not a preset's name",
      "its base preset is not a preset's name",
    ]);
  });

  it("leaves out a previous layout out of shape, and counts it", () => {
    const read = parseSavedLayout({ ...SAVED, previous: { ...BEHIND, version: 2 } }, DEVELOPMENT);

    expect(read.kind === "layout" ? [read.layout, read.leftOut] : read.kind).toEqual([SAVED, 1]);
  });
});
