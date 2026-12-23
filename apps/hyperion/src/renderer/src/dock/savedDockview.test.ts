import { describe, expect, it } from "vitest";

import type {
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPopoutJson,
  ScreenBox,
} from "../../../preload/api";
import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { defaultLayout } from "./defaultLayout";
import { dockviewLayout, keptLayout } from "./savedDockview";

/** A `newId` for a layout that needs no origin: the test fails where one is asked for. */
function noOrigin(): string {
  throw new Error("test: a group ID was asked for where no popout needs an origin");
}

/** A `newId` giving `ids` in turn: the test fails where more are asked for. */
function idsInTurn(...ids: ReadonlyArray<string>): () => string {
  const left = [...ids];
  return () => {
    const id = left.shift();
    if (id === undefined) {
      throw new Error("test: more group IDs were asked for than the test gives");
    }
    return id;
  };
}

/** A layout the dock wrote: the default, copy 2 of TEST PATTERN split below LIST TEST. */
function written(): ReturnType<ReturnType<typeof dockFixture>["api"]["toJSON"]> {
  const { api } = dockFixture();
  let next = 0;
  api.fromJSON(
    dockviewLayout(
      defaultLayout(["test-pattern", "list-test"], () => {
        next += 1;
        return `group-${String(next)}`;
      }),
      noOrigin,
    ),
  );
  api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    title: "TEST PATTERN 2",
    position: { referencePanel: "list-test", direction: "below" },
  });
  return api.toJSON();
}

describe("the kept form of Dockview's layout", () => {
  it("carries a layout through the kept form unchanged", () => {
    const layout = written();

    expect(dockviewLayout(keptLayout(layout), noOrigin)).toEqual(layout);
  });

  it("keeps only the members the file holds", () => {
    const layout = written();
    const extra = {
      ...layout,
      panels: Object.fromEntries(
        Object.entries(layout.panels).map(([id, panel]) => [id, { ...panel, minimumWidth: 480 }]),
      ),
      floatingGroups: [],
    };

    expect(keptLayout(extra)).toEqual(keptLayout(layout));
  });
});

describe("the kept form's popouts (plan W03, W03.T6)", () => {
  it("carries a popout of one group and a split popout through the kept form, each on the popout page", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    api.fromJSON(written());
    const list = api.getPanel("list-test");
    const pattern = api.getPanel("test-pattern");
    const copy = api.getPanel("test-pattern:2");
    if (list === undefined || pattern === undefined || copy === undefined) {
      throw new Error("the written layout holds its three panels");
    }
    // TEST PATTERN's group whole, then LIST TEST's, copy 2 split to its right in that popout.
    await poppedOut(api, pattern.group, opened);
    await poppedOut(api, list.group, opened);
    copy.api.moveTo({ group: list.group, position: "right" });
    const layout = api.toJSON();

    expect(dockviewLayout(keptLayout(layout), noOrigin)).toEqual(layout);
  });

  it("keeps no page a layout names", () => {
    const layout = {
      ...written(),
      popoutGroups: [
        {
          data: { id: "group-9", views: ["test-pattern"], activeView: "test-pattern" },
          position: null,
          url: "https://example.com/",
        },
      ],
    };

    expect(
      dockviewLayout(keptLayout(layout), noOrigin).popoutGroups?.map(({ url }) => url),
    ).toEqual(["/popout.html"]);
  });
});

/** The box a popout opens at. */
const BOX: ScreenBox = { left: 1700, top: 120, width: 640, height: 480 };

/** A leaf of the kept form, 500 px across: `group`, holding `views`. */
function leaf(group: string, views: ReadonlyArray<string>): DockviewNodeJson {
  return { type: "leaf", data: { id: group, views: [...views] }, size: 500 };
}

/**
 * A popout of the kept form split between two groups, `first` holding LIST TEST and `second` TEST
 * PATTERN 2, at `position`, naming `reference` as the group it came from where one is given.
 */
function splitPopout(
  position: ScreenBox | null,
  reference?: string,
  [first, second]: readonly [string, string] = ["a", "b"],
): DockviewPopoutJson {
  return {
    grid: {
      root: {
        type: "branch",
        data: [leaf(first, ["list-test"]), leaf(second, ["test-pattern:2"])],
        size: 480,
      },
      width: 640,
      height: 480,
      orientation: "HORIZONTAL",
    },
    ...(reference === undefined ? {} : { gridReferenceGroup: reference }),
    position,
  };
}

/** A kept layout: the main grid's group `main` holding TEST PATTERN, then `more`; and `popouts`. */
function keptWith(
  popouts: ReadonlyArray<DockviewPopoutJson>,
  more: ReadonlyArray<DockviewNodeJson> = [],
): DockviewLayoutJson {
  return {
    grid: {
      root: { type: "branch", data: [leaf("main", ["test-pattern"]), ...more], size: 700 },
      width: 1000,
      height: 700,
      orientation: "HORIZONTAL",
    },
    panels: {},
    popoutGroups: [...popouts],
  };
}

/**
 * What `dockviewLayout` gives of `kept`, its new group IDs from `newId`: the main grid's nodes, and
 * each popout's origin.
 */
function originsOf(
  kept: DockviewLayoutJson,
  newId: () => string = noOrigin,
): readonly [unknown, unknown] {
  const { grid, popoutGroups } = dockviewLayout(kept, newId);
  return [grid.root.data, popoutGroups?.map((popout) => popout.gridReferenceGroup)];
}

/** The main grid's group `main` as Dockview takes it. */
const MAIN = { type: "leaf", data: { id: "main", views: ["test-pattern"] }, size: 500 };

/** The hidden empty group of the main grid that a split popout comes back to, named `id`. */
function origin(id: string): unknown {
  return { type: "leaf", data: { id, views: [] }, size: 0, visible: false };
}

describe("a split popout's origin (plan W03, W03.T6)", () => {
  it("gives a split popout that names none a hidden empty group at the end of the main grid", () => {
    expect(originsOf(keptWith([splitPopout(BOX)]), idsInTurn("fresh"))).toEqual([
      [MAIN, origin("fresh")],
      ["fresh"],
    ]);
  });

  it("gives one the same where the group it names is none of the main grid's", () => {
    const named = ["gone", "a"].map(
      (reference) => originsOf(keptWith([splitPopout(BOX, reference)]), idsInTurn("fresh"))[1],
    );

    expect(named).toEqual([["fresh"], ["fresh"]]);
  });

  it("gives two such popouts a group each, under new IDs no group of the layout holds", () => {
    // The generator first gives the main grid's group, then the first origin's ID again, then a
    // group of the second popout.
    const two = keptWith([splitPopout(BOX), splitPopout(BOX, undefined, ["c", "d"])]);

    expect(originsOf(two, idsInTurn("main", "fresh-1", "b", "fresh-1", "d", "fresh-2"))[1]).toEqual(
      ["fresh-1", "fresh-2"],
    );
  });

  it.each([
    [
      "a split popout naming a group of the main grid",
      keptWith([splitPopout(BOX, "empty")], [{ ...leaf("empty", []), visible: false }]),
    ],
    ["a one-group popout", keptWith([{ data: { id: "d", views: ["list-test"] }, position: BOX }])],
    ["a split popout with no box", keptWith([splitPopout(null)])],
  ])("gives none to %s", (_name, kept) => {
    expect(originsOf(kept)[0]).toEqual(kept.grid.root.data);
  });
});
