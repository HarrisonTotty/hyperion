import { act, screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { DockviewApi, IDockviewPanel, LiveRegionEvent } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type {
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPanelJson,
  LayoutImport,
  MenuCommand,
  PanelPlace,
  SavedLayout,
  SavedPreset,
  ScreenBox,
} from "../../../preload/api";
import { dockFixture, type DockFixtureOptions, FIXTURE_SIZE_PX } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { announcements } from "../test/liveRegions";
import {
  focusIn,
  nthPopout,
  type OpenedPopout,
  poppedOut,
  popoutWindows,
} from "../test/popoutWindows";
import { helmPreset } from "../test/presetFixtures";
import { draggedSplitter, splitterIn } from "../test/splitterDrag";
import {
  type DockBridge,
  DockController,
  type DockOutcome,
  type PresetsChange,
  SAVE_DEBOUNCE_MS,
} from "./dockController";
import {
  DOCK_ANNOUNCEMENTS_LABEL,
  VIEW_LOCKED_REFUSAL,
  VIEW_LOCKED_REFUSAL_SPOKEN,
} from "./announcer";
import type { PanelInstanceId } from "./catalogue";
import type { MoveTarget } from "./dockCommands";
import { openDockDocument } from "./dockDocuments";
import { focusTab } from "./dockKeys";
import { createPanelHost, fixedValue } from "./panelHost";
import { PanelStateKey, PanelStates } from "./panelState";
import { dockBack, popOut, popoutWindowOf, watchPopouts } from "./popouts";
import { DEFAULT_PRESET } from "./presets";
import { dockviewLayout, keptLayout } from "./savedDockview";
import type { DockSizePx } from "./gridSize";
import { createWholesale, type WholesaleTarget } from "./wholesale";
import { createViewLock, lockOptions, type ViewLock } from "./viewLock";

/**
 * A controller of a development build over a fresh fixture, at 20 px to the rem, reporting to
 * `bridge` where one is given, with the presets main gave where they are given, and disposed when
 * the test ends.
 */
function controlled(
  bridge: DockBridge | null = null,
  options: DockFixtureOptions = {},
  presets?: ReadonlyArray<SavedPreset>,
  dockSize: () => DockSizePx | null = () => ({
    widthPx: FIXTURE_SIZE_PX.width,
    heightPx: FIXTURE_SIZE_PX.height,
  }),
): {
  readonly controller: DockController;
  readonly fixture: ReturnType<typeof dockFixture>;
  readonly states: PanelStates;
} {
  const fixture = dockFixture(options);
  const states = new PanelStates();
  const controller = new DockController(fixture.api, {
    developmentBuild: true,
    remPx: () => 20,
    newGroupId: () => crypto.randomUUID(),
    states,
    bridge,
    announcer: fixture.announcer,
    ...(presets === undefined ? {} : { presets }),
    dockSize,
  });
  onTestFinished(() => {
    controller.dispose();
  });
  return { controller, fixture, states };
}

/** The main grid's groups left to right, each its panels in tab order. */
function columns(api: DockviewApi): ReadonlyArray<ReadonlyArray<string>> {
  const root = api.toJSON().grid.root;
  return (Array.isArray(root.data) ? root.data : []).map((node) =>
    Array.isArray(node.data) ? [] : node.data.views,
  );
}

/** A node of Dockview's saved grid as nested lists, each group its panels in tab order. */
function gridShape(node: ReturnType<DockviewApi["toJSON"]>["grid"]["root"]): unknown {
  return Array.isArray(node.data) ? node.data.map(gridShape) : node.data.views;
}

/** A dock on the default layout, as `DEFAULT`, its load's late layout change told. */
async function defaultDock(
  bridge: DockBridge | null = null,
  options: DockFixtureOptions = {},
  dockSize?: () => DockSizePx | null,
): Promise<ReturnType<typeof controlled>> {
  const dock = controlled(bridge, options, undefined, dockSize);
  dock.controller.restore(dock.controller.defaultSaved());
  await Promise.resolve();
  return dock;
}

/**
 * A layout as a dock wrote it, its titles stale: `TEST PATTERN` and its copy 2 in one group, and
 * `LIST TEST` to their right.
 */
function staleLayout(): DockviewLayoutJson {
  const { api } = dockFixture();
  api.addPanel({ id: "test-pattern", component: "test-pattern", title: "STALE" });
  api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    title: "OLD NAME",
    position: { referencePanel: "test-pattern" },
  });
  api.addPanel({
    id: "list-test",
    component: "list-test",
    position: { referencePanel: "test-pattern", direction: "right" },
  });
  return keptLayout(api.toJSON());
}

/** Where LIST TEST stood beside TEST PATTERN, to its right, its group gone. */
const LIST_TEST_PLACE: PanelPlace = {
  group: "gone",
  index: 0,
  neighbour: { kind: "split", panel: "test-pattern", side: "right" },
  window: { kind: "main" },
};

/** A layout of TEST PATTERN alone, in one group, from an empty dock's kept form. */
function changed(empty: DockviewLayoutJson): DockviewLayoutJson {
  return {
    ...empty,
    grid: {
      ...empty.grid,
      root: {
        type: "branch",
        data: [
          {
            type: "leaf",
            data: { id: "alone", views: ["test-pattern"], activeView: "test-pattern" },
            size: 1000,
          },
        ],
        size: 1000,
      },
    },
    panels: {
      "test-pattern": {
        id: "test-pattern",
        contentComponent: "test-pattern",
        title: "TEST PATTERN",
      },
    },
  };
}

/** `dockview` as a layout main kept, with no hidden place, under `activePreset`. */
function saved(dockview: DockviewLayoutJson, activePreset: string | null = null): SavedLayout {
  return {
    version: 1,
    dockview,
    hiddenPlaces: {},
    activePreset,
    locked: false,
    basePreset: activePreset,
    previous: null,
  };
}

/** Each panel's ID with what `read` gives of it, in the dock's order. */
function eachPanel<T>(
  controller: { readonly fixture: ReturnType<typeof dockFixture> },
  read: (id: string) => T,
) {
  return Object.fromEntries(
    controller.fixture.api.panels.map((panel) => [panel.id, read(panel.id)]),
  );
}

describe("DockController", () => {
  it("titles each panel from the registry after a load", () => {
    const dock = controlled();

    dock.controller.restore(saved(staleLayout()));

    expect(eachPanel(dock, (id) => dock.fixture.api.getPanel(id)?.title)).toEqual({
      "test-pattern": "TEST PATTERN",
      "test-pattern:2": "TEST PATTERN 2",
      "list-test": "LIST TEST",
    });
  });

  it("a restored GPU panel renders always", () => {
    // A layout of GPU TEST and TEST PATTERN as a dock wrote it: the kept form holds no renderer.
    const { api } = dockFixture();
    api.addPanel({ id: "gpu-test", component: "gpu-test" });
    api.addPanel({
      id: "test-pattern",
      component: "test-pattern",
      position: { referencePanel: "gpu-test" },
    });
    const dock = controlled();

    dock.controller.restore(saved(keptLayout(api.toJSON())));

    expect(eachPanel(dock, (id) => dock.fixture.api.getPanel(id)?.api.renderer)).toEqual({
      "gpu-test": "always",
      "test-pattern": "onlyWhenVisible",
    });
  });

  it("sets each panel's minimum from the registry at the main document's rem", () => {
    const dock = controlled();

    dock.controller.restore(saved(staleLayout()));

    expect(
      eachPanel(dock, (id) => {
        const panel = dock.fixture.api.getPanel(id);
        return [panel?.minimumWidth, panel?.minimumHeight];
      }),
    ).toEqual({
      "test-pattern": [480, 440],
      "test-pattern:2": [480, 440],
      "list-test": [320, 240],
    });
  });

  it("lays a restored group out at its new minimum at once", () => {
    const dock = controlled();
    const wide = dock.controller.defaultLayout();
    const [first, second] = wide.grid.root.data;
    if (first === undefined || second === undefined) {
      throw new Error("the default layout of a development build holds two groups");
    }
    // LIST TEST at 5% of the width, under its 16rem minimum.
    const narrow: DockviewLayoutJson = {
      ...wide,
      grid: {
        ...wide.grid,
        root: {
          ...wide.grid.root,
          data: [
            { ...first, size: 950 },
            { ...second, size: 50 },
          ],
        },
      },
    };

    dock.controller.restore(saved(narrow));

    expect(dock.fixture.api.getPanel("list-test")?.group.api.width).toBe(320);
  });

  it("puts the default in place of a layout Dockview fails after emptying the dock", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = controlled();
    dock.controller.restore(saved(staleLayout()));
    const corrupt: DockviewLayoutJson = {
      grid: {
        root: {
          type: "branch",
          // @ts-expect-error -- a group ID that is no string, which main's parser refuses, to check
          // the guard behind it: Dockview refuses it only once it has cleared the dock.
          data: [{ type: "leaf", data: { id: 5, views: ["list-test"] }, size: 1 }],
          size: 1,
        },
        width: 1,
        height: 1,
        orientation: "HORIZONTAL",
      },
      panels: {
        "list-test": { id: "list-test", contentComponent: "list-test", title: "LIST TEST" },
      },
    };

    expect([
      dock.controller.restore(saved(corrupt)),
      dock.fixture.api.panels.map((panel) => panel.id),
    ]).toEqual(["defaulted", ["test-pattern", "list-test"]]);
  });

  it("reads CUSTOM after a restore with no preset", () => {
    const dock = controlled();

    dock.controller.restore(saved(staleLayout()));

    expect(dock.controller.station.get()).toBe("CUSTOM");
  });

  it("reads DEFAULT after a defaulted load, whatever preset it was given", () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = controlled();
    const refused: DockviewLayoutJson = {
      grid: {
        // @ts-expect-error -- a root that is a group, which main's parser refuses, to check the
        // guard behind it: Dockview refuses it.
        root: { type: "leaf", data: { id: "g", views: [] }, size: 1 },
        width: 1,
        height: 1,
        orientation: "HORIZONTAL",
      },
      panels: {},
    };

    dock.controller.restore(saved(refused, "HELM"));

    expect([dock.controller.station.get(), dock.controller.basePreset]).toEqual([
      "DEFAULT",
      "DEFAULT",
    ]);
  });

  it("takes the preset again at a restore after CUSTOM, telling its watchers once", () => {
    const dock = controlled();
    dock.controller.restore(saved(staleLayout()));
    let told = 0;
    dock.controller.station.watch(() => {
      told += 1;
    });

    dock.controller.restore(dock.controller.defaultSaved());

    expect([dock.controller.station.get(), told]).toEqual(["DEFAULT", 1]);
  });

  it("stops tracking the title once disposed", async () => {
    const dock = controlled();
    dock.controller.restore(dock.controller.defaultSaved());

    dock.controller.dispose();
    const listTest = dock.fixture.api.getPanel("list-test");
    const target = dock.fixture.api.getPanel("test-pattern")?.group;
    if (listTest === undefined || target === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    listTest.api.moveTo({ group: target });
    await Promise.resolve();

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("remembers a panel closed in its tab strip", async () => {
    const user = userEvent.setup();
    const dock = await defaultDock();
    const testPatternGroup = dock.fixture.api.getPanel("test-pattern")?.group.id;

    screen.getByRole("tab", { name: "LIST TEST" }).focus();
    await user.keyboard("{Delete}");

    expect(dock.controller.hiddenPlaces.get("list-test")).toEqual({
      window: { kind: "main" },
      group: expect.any(String),
      index: 0,
      neighbour: { kind: "split", panel: "test-pattern", side: "right" },
    });
    expect(dock.controller.hiddenPlaces.get("list-test")?.group).not.toBe(testPatternGroup);
  });

  it("shows a hidden panel where it was", async () => {
    const dock = await defaultDock();
    const copy = dock.controller.newCopy("test-pattern");
    // LIST TEST between TEST PATTERN and its copy, in one group.
    const listTest = dock.fixture.api.getPanel("list-test");
    const group = dock.fixture.api.getPanel("test-pattern")?.group;
    if (copy === null || listTest === undefined || group === undefined) {
      throw new Error("the default layout holds both test panels, and a copy opens");
    }
    listTest.api.moveTo({ group, index: 1 });
    dock.fixture.api.getPanel(copy)?.api.moveTo({ group, index: 2 });
    await Promise.resolve();

    dock.controller.hide("list-test");
    const hidden = columns(dock.fixture.api);
    dock.controller.toggle("list-test");

    expect([hidden, columns(dock.fixture.api)]).toEqual([
      [["test-pattern", "test-pattern:2"]],
      [["test-pattern", "list-test", "test-pattern:2"]],
    ]);
  });

  it("shows a hidden panel below its full group", async () => {
    const fixture = dockFixture();
    const full = new Set<string>();
    const controller = new DockController(fixture.api, {
      developmentBuild: true,
      remPx: () => 20,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
      strips: { full: (group) => full.has(group.id) },
    });
    onTestFinished(() => {
      controller.dispose();
    });
    controller.restore(controller.defaultSaved());
    await Promise.resolve();
    const listTest = fixture.api.getPanel("list-test");
    const group = fixture.api.getPanel("test-pattern")?.group;
    if (listTest === undefined || group === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    listTest.api.moveTo({ group, index: 1 });
    await Promise.resolve();
    controller.hide("list-test");
    // The group's strip is full now, at 800 px high: room for TEST PATTERN's 22 rem and LIST TEST's
    // 12 rem, at 20 px to the rem.
    full.add(group.id);
    controller.toggle("list-test");

    // The main grid: one column, TEST PATTERN's group over LIST TEST's.
    expect(gridShape(fixture.api.toJSON().grid.root)).toEqual([[["test-pattern"], ["list-test"]]]);
  });

  it("shows a hidden panel right of its full group whose tallest minimum the height can't hold beside it", async () => {
    const fixture = dockFixture();
    const full = new Set<string>();
    const controller = new DockController(fixture.api, {
      developmentBuild: true,
      remPx: () => 20,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
      strips: { full: (group) => full.has(group.id) },
    });
    onTestFinished(() => {
      controller.dispose();
    });
    controller.restore(controller.defaultSaved());
    await Promise.resolve();
    const copy = controller.newCopy("test-pattern");
    const group = fixture.api.getPanel("test-pattern")?.group;
    const listTest = fixture.api.getPanel("list-test");
    if (copy === null || group === undefined || listTest === undefined) {
      throw new Error("the default layout holds both test panels, and a copy opens");
    }
    fixture.api.getPanel(copy)?.api.moveTo({ group, index: 1 });
    listTest.api.moveTo({ group, index: 2 });
    await Promise.resolve();
    controller.hide("test-pattern");
    listTest.api.setActive();
    // LIST TEST shown (12 rem), its copy of TEST PATTERN not (22 rem): 800 px holds 12 rem and
    // TEST PATTERN's own 22 rem, at 20 px to the rem, but not 22 and 22.
    full.add(group.id);
    controller.toggle("test-pattern");

    expect(gridShape(fixture.api.toJSON().grid.root)).toEqual([
      ["test-pattern:2", "list-test"],
      ["test-pattern"],
    ]);
  });

  it("opens copy 2 to the right of copy 1", async () => {
    const dock = await defaultDock();

    const copy = dock.controller.newCopy("test-pattern");

    expect([copy, columns(dock.fixture.api)]).toEqual([
      "test-pattern:2",
      [["test-pattern"], ["test-pattern:2"], ["list-test"]],
    ]);
  });

  it("opens a copy on the right of the main grid when no copy is shown", async () => {
    const dock = await defaultDock();
    dock.controller.hide("test-pattern");

    dock.controller.newCopy("test-pattern");

    expect(columns(dock.fixture.api)).toEqual([["list-test"], ["test-pattern:2"]]);
  });

  it("discards copy 2 and its state when hidden", async () => {
    const dock = await defaultDock();
    const marks = new PanelStateKey("marks", 0);
    const copy = dock.controller.newCopy("test-pattern");
    if (copy === null) {
      throw new Error("TEST PATTERN opens a further copy");
    }
    dock.states.of(copy).write(marks, 7);

    dock.controller.hide(copy);

    expect([
      dock.controller.isShown(copy),
      dock.states.of(copy).read(marks),
      [...dock.controller.hiddenPlaces.keys()],
    ]).toEqual([false, 0, []]);
  });

  it("reads no hide while it restores", async () => {
    const dock = await defaultDock();
    const onlyTestPattern = staleLayout();
    const { api } = dockFixture();
    api.fromJSON(dockviewLayout(onlyTestPattern, () => crypto.randomUUID()));
    for (const id of ["test-pattern:2", "list-test"]) {
      const panel = api.getPanel(id);
      if (panel !== undefined) {
        api.removePanel(panel);
      }
    }

    dock.controller.restore(saved(keptLayout(api.toJSON())));
    await Promise.resolve();

    expect([...dock.controller.hiddenPlaces.keys()]).toEqual([]);
  });

  it("shows no further copy that isn't shown", async () => {
    const dock = await defaultDock();

    dock.controller.toggle("test-pattern:2");

    expect(dock.controller.isShown("test-pattern:2")).toBe(false);
  });

  it("shows and copies no panel the build doesn't offer", async () => {
    const fixture = dockFixture();
    const builtRun = new DockController(fixture.api, {
      developmentBuild: false,
      remPx: () => 20,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
    });
    onTestFinished(() => {
      builtRun.dispose();
    });
    builtRun.restore(builtRun.defaultSaved());

    builtRun.toggle("test-pattern");

    expect([builtRun.newCopy("test-pattern"), fixture.api.panels.length]).toEqual([null, 0]);
  });

  it("focuses a shown panel's tab", async () => {
    const dock = await defaultDock();
    // LIST TEST behind TEST PATTERN in one group, its tab not shown.
    const group = dock.fixture.api.getPanel("test-pattern")?.group;
    if (group === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    dock.fixture.api.getPanel("list-test")?.api.moveTo({ group, index: 0 });
    dock.fixture.api.getPanel("test-pattern")?.api.setActive();

    dock.controller.focus("list-test");

    expect(screen.getByRole("tab", { name: "LIST TEST", selected: true })).toHaveFocus();
  });

  it("reports every first copy and each shown further copy", async () => {
    const main = fakeDock();
    const dock = await defaultDock(main.api);
    dock.controller.newCopy("test-pattern");
    dock.controller.hide("list-test");
    await Promise.resolve();

    expect(main.reports.at(-1)).toEqual({
      panels: [
        { id: "test-pattern", shown: true, available: true },
        { id: "gpu-test", shown: false, available: true },
        { id: "list-test", shown: false, available: true },
        { id: "test-pattern:2", shown: true, available: true },
      ],
      popouts: [],
      locked: false,
      presets: [{ name: "DEFAULT", builtIn: true }],
      activePreset: null,
      hasPrevious: false,
    });
  });

  it("sends no report after a resize or a tab switch", async () => {
    const main = fakeDock();
    const dock = await defaultDock(main.api);
    const group = dock.fixture.api.getPanel("test-pattern")?.group;
    if (group === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    dock.fixture.api.getPanel("list-test")?.api.moveTo({ group });
    await Promise.resolve();
    const sent = main.reports.length;

    dock.fixture.api.layout(900, 700);
    dock.fixture.api.getPanel("test-pattern")?.api.setActive();
    await Promise.resolve();

    expect(main.reports.length).toBe(sent);
  });

  it("hides a shown panel on toggle-panel", async () => {
    const dock = await defaultDock();
    dock.controller.run({ kind: "toggle-panel", panel: "list-test" });

    expect(dock.fixture.api.panels.map((panel) => panel.id)).toEqual(["test-pattern"]);
  });

  it("shows a hidden panel again on toggle-panel", async () => {
    const dock = await defaultDock();
    dock.controller.run({ kind: "toggle-panel", panel: "list-test" });
    dock.controller.run({ kind: "toggle-panel", panel: "list-test" });

    expect(dock.fixture.api.panels.map((panel) => panel.id)).toEqual(["test-pattern", "list-test"]);
  });

  it("opens a further copy on new-copy", async () => {
    const dock = await defaultDock();
    dock.controller.run({ kind: "new-copy", panel: "test-pattern" });

    expect(dock.fixture.api.panels.map((panel) => panel.id)).toContain("test-pattern:2");
  });

  it("ignores toggle-panel for a panel it doesn't know", async () => {
    const dock = await defaultDock();
    dock.controller.run({ kind: "toggle-panel", panel: "no-such-panel" });

    expect(dock.fixture.api.panels.map((panel) => panel.id)).toEqual(["test-pattern", "list-test"]);
  });

  it("ignores new-copy given an instance ID", async () => {
    const dock = await defaultDock();
    dock.controller.run({ kind: "new-copy", panel: "test-pattern:2" });

    expect(dock.fixture.api.panels.map((panel) => panel.id)).toEqual(["test-pattern", "list-test"]);
  });

  it("docks a popout back on close-popout", async () => {
    const { opened } = popoutWindows();
    const dock = await defaultDock();
    const panel = dock.fixture.api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds no TEST PATTERN");
    }
    const popout = await poppedOut(dock.fixture.api, panel, opened);
    const before = panel.group.api.location.type;
    dock.controller.run({ kind: "close-popout", name: popout.name });

    expect([
      before,
      popout.closes() > 0,
      panel.group.api.location.type,
      dock.fixture.api.panels.map(({ id }) => id).toSorted(),
    ]).toEqual(["popout", true, "grid", ["list-test", "test-pattern"]]);
  });

  it("leaves the popouts be on close-popout for a name none bears", async () => {
    const { opened } = popoutWindows();
    const dock = await defaultDock();
    const panel = dock.fixture.api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds no TEST PATTERN");
    }
    const popout = await poppedOut(dock.fixture.api, panel, opened);
    dock.controller.run({ kind: "close-popout", name: "popout-no-such-window" });

    expect([popout.closes(), panel.group.api.location.type]).toEqual([0, "popout"]);
  });

  it("focuses a shown panel's tab on focus-panel", async () => {
    const dock = await defaultDock();
    dock.controller.run({ kind: "focus-panel", panel: "list-test" });

    expect(screen.getByRole("tab", { name: "LIST TEST", selected: true })).toHaveFocus();
  });

  it("warns when main refuses the report", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await defaultDock(fakeDock({ refuseReports: true }).api);

    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith("dock: main refused the dock's report", expect.any(Error));
    });
  });

  it("restores the layout and its hidden places", () => {
    const dock = controlled();
    const onlyTestPattern = keptLayout(dockFixture().api.toJSON());
    const withTestPattern = changed(onlyTestPattern);
    const answer = dock.controller.restore({
      version: 1,
      dockview: withTestPattern,
      hiddenPlaces: { "list-test": LIST_TEST_PLACE },
      activePreset: null,
      locked: false,
      basePreset: null,
      previous: null,
    });

    expect([
      answer,
      dock.fixture.api.panels.map((panel) => panel.id),
      Object.fromEntries(dock.controller.hiddenPlaces),
    ]).toEqual(["restored", ["test-pattern"], { "list-test": LIST_TEST_PLACE }]);
  });

  it("gives the layout as it stands, with its hidden places and active preset", async () => {
    const dock = await defaultDock();
    dock.controller.hide("list-test");
    await Promise.resolve();
    const layout = dock.controller.saved();

    expect([
      Object.keys(layout.dockview.panels),
      Object.keys(layout.hiddenPlaces),
      layout.activePreset,
      layout.version,
    ]).toEqual([["test-pattern"], ["list-test"], null, 1]);
  });

  describe("saves 250 ms after the last change and at once on pagehide", () => {
    it("saves once its last change has rested 250 ms", async () => {
      vi.useFakeTimers();
      const main = fakeDock();
      const dock = await defaultDock(main.api);
      dock.controller.hide("list-test");
      await Promise.resolve();
      vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 50);
      // A second change within the wait starts it again.
      dock.controller.newCopy("test-pattern");
      await Promise.resolve();
      vi.advanceTimersByTime(SAVE_DEBOUNCE_MS - 1);
      const beforeRest = main.saved.length;
      vi.advanceTimersByTime(1);

      expect([beforeRest, main.saved.length]).toEqual([0, 1]);
    });

    it("saves at once on pagehide", async () => {
      vi.useFakeTimers();
      const main = fakeDock();
      const dock = await defaultDock(main.api);
      const release = dock.controller.watchPage(window);
      onTestFinished(release);
      dock.controller.hide("list-test");
      window.dispatchEvent(new Event("pagehide"));

      expect(main.saved.map((layout) => Object.keys(layout.hiddenPlaces))).toEqual([["list-test"]]);
    });
  });

  it("saves the layout a later load gives, as a wholesale load", async () => {
    vi.useFakeTimers();
    const main = fakeDock();
    const dock = await defaultDock(main.api);
    dock.controller.restore(saved(staleLayout()));
    await Promise.resolve();
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);

    expect(main.saved.map((layout) => Object.keys(layout.dockview.panels))).toEqual([
      ["test-pattern", "test-pattern:2", "list-test"],
    ]);
  });

  it("writes nothing back for its own load", async () => {
    vi.useFakeTimers();
    const main = fakeDock();
    await defaultDock(main.api);
    vi.advanceTimersByTime(10 * SAVE_DEBOUNCE_MS);

    expect(main.saved).toEqual([]);
  });

  it("lets the page and a pending save go once released", async () => {
    vi.useFakeTimers();
    const main = fakeDock();
    const dock = await defaultDock(main.api);
    const release = dock.controller.watchPage(window);
    dock.controller.hide("list-test");
    await Promise.resolve();
    release();
    window.dispatchEvent(new Event("pagehide"));
    vi.advanceTimersByTime(10 * SAVE_DEBOUNCE_MS);

    expect(main.saved).toEqual([]);
  });

  it("warns when main refuses the layout", async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = await defaultDock(fakeDock({ refuseSaves: true }).api);
    dock.controller.hide("list-test");
    dock.controller.flush();
    vi.useRealTimers();

    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith("dock: main refused the dock's layout", expect.any(Error));
    });
  });

  it("drops a hidden place for a panel the layout shows or the build doesn't offer", () => {
    const dock = controlled();
    dock.controller.restore({
      ...dock.controller.defaultSaved(),
      hiddenPlaces: { "list-test": LIST_TEST_PLACE, "no-such-panel": LIST_TEST_PLACE },
    });

    expect([...dock.controller.hiddenPlaces.keys()]).toEqual([]);
  });

  it("stays CUSTOM across a restore", async () => {
    const dock = await defaultDock();
    dock.controller.hide("list-test");
    await Promise.resolve();
    const layout = dock.controller.saved();
    const again = controlled();
    again.controller.restore(layout);
    await Promise.resolve();

    expect([layout.activePreset, again.controller.station.get()]).toEqual([null, "CUSTOM"]);
  });

  it("answers defaulted when Dockview refuses the layout", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = controlled();
    const refused: DockviewLayoutJson = {
      grid: {
        // @ts-expect-error -- a root that is a group, which main's parser refuses, to check the
        // guard behind it: Dockview refuses it.
        root: { type: "leaf", data: { id: "g", views: [] }, size: 1 },
        width: 1,
        height: 1,
        orientation: "HORIZONTAL",
      },
      panels: {},
    };

    const answer = dock.controller.restore(saved(refused));

    expect({
      answer,
      panels: dock.fixture.api.panels.map((panel) => panel.id),
      warned: warn.mock.calls.length,
    }).toEqual({ answer: "defaulted", panels: ["test-pattern", "list-test"], warned: 1 });
  });
});

/** Where `id`'s group stands, `grid` or `popout`, or `none` while it isn't shown. */
function standing(api: DockviewApi, id: string): string {
  return api.getPanel(id)?.group.api.location.type ?? "none";
}

/** Gives `popout`'s window the box Dockview's `dimensions()` reads: its frame's place, its size. */
function placeWindow(popout: OpenedPopout, box: ScreenBox): void {
  for (const [name, value] of [
    ["screenX", box.left],
    ["screenY", box.top],
    ["innerWidth", box.width],
    ["innerHeight", box.height],
  ] as const) {
    Object.defineProperty(popout.second.window, name, { configurable: true, value });
  }
}

/** Lets the bridge's answer and Dockview's late events run: four turns of microtasks. */
async function settled(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe("showing a panel whose popout has closed (plan W03, W03.T8)", () => {
  /** The popout's window's box as `TEST PATTERN` is hidden from it. */
  const BOX: ScreenBox = { left: 1700, top: 120, width: 640, height: 480 };

  /**
   * The default dock, reporting to `dock` where one is given, with `TEST PATTERN`'s group popped
   * out at {@link BOX}, then `TEST PATTERN` hidden, which closes its popout.
   */
  async function hiddenFromClosedPopout(dock: ReturnType<typeof fakeDock> | null): Promise<{
    readonly api: DockviewApi;
    readonly controller: DockController;
    readonly opened: ReadonlyArray<OpenedPopout>;
  }> {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(dock?.api ?? null);
    const panel = fixture.api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    placeWindow(await poppedOut(fixture.api, panel.group, opened), BOX);
    controller.hide("test-pattern");
    await settled();
    if (fixture.api.getPopouts().length > 0) {
      throw new Error("hiding the one panel of a popout closes it");
    }
    return { api: fixture.api, controller, opened };
  }

  it("shows a panel whose popout has closed in a new popout at its box", async () => {
    const dock = fakeDock();
    const { api, controller, opened } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    const reopened = await vi.waitFor(() => nthPopout(opened, 1));
    reopened.second.window.dispatchEvent(new Event("load"));
    await vi.waitFor(() => {
      expect(standing(api, "test-pattern")).toBe("popout");
    });

    expect([dock.restoredBoxes, reopened.features]).toEqual([
      [BOX],
      "top=120,left=1700,width=640,height=480",
    ]);
  });

  it("shows nothing at main's answer where the lock came while main answered", async () => {
    const dock = fakeDock();
    const { api, controller, opened } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    // Main's answer comes a microtask later: the lock comes first (plan W04, the ruling
    // val-w01-t2).
    controller.run({ kind: "set-lock", locked: true });
    await settled();

    expect([dock.restoredBoxes, opened.length, api.getPanel("test-pattern")]).toEqual([
      [BOX],
      1,
      undefined,
    ]);
  });

  it("shows it in the main window when its display is gone", async () => {
    const dock = fakeDock({ restoredBox: { kind: "gone" } });
    const { api, controller, opened } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    await settled();

    expect([dock.restoredBoxes, opened.length, standing(api, "test-pattern")]).toEqual([
      [BOX],
      1,
      "grid",
    ]);
  });

  it("shows it in the main window, with a warning, where main refuses its box", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const dock = fakeDock({ restoredBox: "refused" });
    const { api, controller, opened } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    await settled();

    expect([
      opened.length,
      standing(api, "test-pattern"),
      warned.mock.calls.map(([first]) => first),
    ]).toEqual([1, "grid", ["dock: main refused the box of test-pattern's popout"]]);
  });

  it("shows it in the main window with no bridge to ask", async () => {
    const { api, controller, opened } = await hiddenFromClosedPopout(null);
    controller.toggle("test-pattern");

    expect([opened.length, standing(api, "test-pattern")]).toEqual([1, "grid"]);
  });

  it("shows it in its group while its popout is open", async () => {
    const { opened } = popoutWindows();
    const dock = fakeDock();
    const { controller, fixture } = await defaultDock(dock.api);
    const pattern = fixture.api.getPanel("test-pattern");
    const list = fixture.api.getPanel("list-test");
    if (pattern === undefined || list === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    list.api.moveTo({ group: pattern.group });
    await poppedOut(fixture.api, pattern.group, opened);
    controller.hide("list-test");
    await settled();
    controller.toggle("list-test");
    await settled();

    expect([
      dock.restoredBoxes,
      standing(fixture.api, "list-test"),
      fixture.api.getPanel("list-test")?.group === pattern.group,
    ]).toEqual([[], "popout", true]);
  });

  it("shows a panel hidden from a split popout beside its neighbour there", async () => {
    const { opened } = popoutWindows();
    const dock = fakeDock();
    const { controller, fixture } = await defaultDock(dock.api);
    const pattern = fixture.api.getPanel("test-pattern");
    const list = fixture.api.getPanel("list-test");
    if (pattern === undefined || list === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    // LIST TEST split to TEST PATTERN's right in one popout, then hidden: its group goes, the
    // popout stands.
    await poppedOut(fixture.api, pattern.group, opened);
    list.api.moveTo({ group: pattern.group, position: "right" });
    controller.hide("list-test");
    await settled();
    controller.toggle("list-test");
    await settled();

    expect([dock.restoredBoxes, opened.length, standing(fixture.api, "list-test")]).toEqual([
      [],
      1,
      "popout",
    ]);
  });

  it("shows a panel hidden before its group popped out beside its neighbour, not into the empty group", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const pattern = fixture.api.getPanel("test-pattern");
    const list = fixture.api.getPanel("list-test");
    if (pattern === undefined || list === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    // LIST TEST hidden from TEST PATTERN's group, which then pops out whole, leaving it empty and
    // hidden in the main grid.
    list.api.moveTo({ group: pattern.group });
    controller.hide("list-test");
    await settled();
    await poppedOut(fixture.api, pattern.group, opened);
    controller.toggle("list-test");
    await settled();

    expect([
      standing(fixture.api, "list-test"),
      fixture.api.getPanel("list-test")?.group === pattern.group,
    ]).toEqual(["popout", true]);
  });

  it("keeps the box a popout was resized to, hidden from its tab", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const panel = fixture.api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    const popout = await poppedOut(fixture.api, panel.group, opened);
    await settled();
    // Resized and moved after the last read; Dockview tells a resize 100 ms after it ends.
    vi.useFakeTimers();
    placeWindow(popout, BOX);
    popout.second.window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(100);
    vi.useRealTimers();
    // The tab's HIDE, which closes the panel without the controller.
    panel.api.close();
    await settled();

    expect(controller.hiddenPlaces.get("test-pattern")?.window).toEqual({
      kind: "popout",
      box: BOX,
    });
  });

  it("asks main once for two shows before it answers", async () => {
    const dock = fakeDock({ restoredBox: { kind: "gone" } });
    const { api, controller } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    controller.toggle("test-pattern");
    await settled();

    expect([
      dock.restoredBoxes,
      api.panels.filter((panel) => panel.id === "test-pattern").length,
    ]).toEqual([[BOX], 1]);
  });

  it("adds nothing once the dock is disposed before main answers", async () => {
    const dock = fakeDock({ restoredBox: { kind: "gone" } });
    const { api, controller } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    controller.dispose();
    await settled();

    expect(standing(api, "test-pattern")).toBe("none");
  });

  it("adds nothing to a layout loaded before main answers", async () => {
    const dock = fakeDock({ restoredBox: { kind: "gone" } });
    const { api, controller } = await hiddenFromClosedPopout(dock);
    controller.toggle("test-pattern");
    controller.restore(saved(keptLayout(api.toJSON())));
    await settled();

    expect(standing(api, "test-pattern")).toBe("none");
  });
});

/** A development build's dock on the default layout under `lock`, reporting to `bridge`. */
async function lockedDock(
  lock: ViewLock,
  bridge: DockBridge | null = null,
): Promise<{ readonly controller: DockController; readonly api: DockviewApi }> {
  const fixture = dockFixture();
  const controller = new DockController(fixture.api, {
    developmentBuild: true,
    remPx: () => 20,
    newGroupId: () => crypto.randomUUID(),
    states: new PanelStates(),
    bridge,
    lock,
  });
  onTestFinished(() => {
    controller.dispose();
  });
  controller.restore(controller.defaultSaved());
  await Promise.resolve();
  return { controller, api: fixture.api };
}

describe("Lock View (plan W04)", () => {
  it("drops a refused command while locked", async () => {
    const { controller, api } = await lockedDock(createViewLock(true));
    controller.run({ kind: "toggle-panel", panel: "list-test" });
    controller.run({ kind: "new-copy", panel: "test-pattern" });

    expect(api.panels.map(({ id }) => id).toSorted()).toEqual(["list-test", "test-pattern"]);
  });

  it("runs every command while unlocked", async () => {
    const { opened } = popoutWindows();
    const lock = createViewLock(false);
    const { controller, api } = await lockedDock(lock);
    const listTest = api.getPanel("list-test");
    if (listTest === undefined) {
      throw new Error("the default layout holds LIST TEST");
    }
    const popout = await poppedOut(api, listTest, opened);
    controller.run({ kind: "close-popout", name: popout.name });
    controller.run({ kind: "toggle-panel", panel: "list-test" });
    controller.run({ kind: "new-copy", panel: "test-pattern" });
    controller.run({ kind: "focus-panel", panel: "test-pattern" });
    controller.run({ kind: "set-lock", locked: true });

    expect([popout.closes() > 0, api.panels.map(({ id }) => id).toSorted(), lock.get()]).toEqual([
      true,
      ["test-pattern", "test-pattern:2"],
      true,
    ]);
  });

  it("reports and saves at once on set-lock", async () => {
    const main = fakeDock();
    const { controller } = await lockedDock(createViewLock(false), main.api);
    controller.run({ kind: "set-lock", locked: true });

    // No timer has run: the report and the save are both at once.
    expect([main.reports.at(-1)?.locked, main.saved.at(-1)?.locked]).toEqual([true, true]);
  });

  it("keeps the station title when the lock is set", async () => {
    const { controller } = await lockedDock(createViewLock(false));
    controller.run({ kind: "set-lock", locked: true });
    await Promise.resolve();

    expect(controller.station.get()).toBe(DEFAULT_PRESET);
  });

  it("keeps the client's lock across a restore", async () => {
    const lock = createViewLock(true);
    const { controller } = await lockedDock(lock);
    controller.restore({ ...controller.defaultSaved(), locked: false });

    expect([lock.get(), controller.saved().locked]).toEqual([true, true]);
  });
});

describe("showing a panel hidden from a popout that stands (plan W03, W03.T8's validation)", () => {
  /** A popout's box. */
  const BOX: ScreenBox = { left: 1700, top: 120, width: 640, height: 480 };

  /**
   * The default dock, reporting to `dock`, with one popout at {@link BOX}: `TEST PATTERN` and its
   * copy 2 as tabs of one group, `LIST TEST` split to their right, then hidden, its group gone.
   */
  async function hiddenFromSplitPopout(dock: ReturnType<typeof fakeDock>): Promise<{
    readonly api: DockviewApi;
    readonly controller: DockController;
    readonly opened: ReadonlyArray<OpenedPopout>;
    readonly popout: OpenedPopout;
  }> {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(dock.api);
    const pattern = fixture.api.getPanel("test-pattern");
    const list = fixture.api.getPanel("list-test");
    if (pattern === undefined || list === undefined) {
      throw new Error("the default layout holds both test panels");
    }
    const popout = await poppedOut(fixture.api, pattern.group, opened);
    placeWindow(popout, BOX);
    controller.newCopy("test-pattern");
    fixture.api.getPanel("test-pattern:2")?.api.moveTo({ group: pattern.group });
    list.api.moveTo({ group: pattern.group, position: "right" });
    controller.hide("list-test");
    await settled();
    return { api: fixture.api, controller, opened, popout };
  }

  it("shows it in its popout, not a second window over it, its neighbour gone to the main window", async () => {
    const dock = fakeDock();
    const { api, controller, opened, popout } = await hiddenFromSplitPopout(dock);
    // LIST TEST's neighbour, TEST PATTERN, docked back alone: the popout stands with its copy 2.
    const pattern = api.getPanel("test-pattern");
    if (pattern === undefined) {
      throw new Error("TEST PATTERN stands in the popout");
    }
    dockBack(api, pattern);
    await settled();
    controller.toggle("list-test");
    await settled();
    const list = api.getPanel("list-test");

    expect([
      dock.restoredBoxes,
      opened.length,
      list === undefined ? null : popoutWindowOf(list.group) === popout.second.window,
    ]).toEqual([[], 1, true]);
  });

  it("shows it in the popout standing at its very box after a restart", async () => {
    const dock = fakeDock();
    const first = await hiddenFromSplitPopout(dock);
    const layout = first.controller.saved();
    const { opened } = popoutWindows();
    const { controller, fixture } = controlled(dock.api);
    const api = fixture.api;
    // Dockview reopens a restored popout on a timer of its own.
    vi.useFakeTimers();
    controller.restore(layout);
    await vi.advanceTimersByTimeAsync(0);
    const reopened = nthPopout(opened, 0);
    placeWindow(reopened, BOX);
    reopened.second.window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    // LIST TEST's neighbour docked back, so that only the popout's box tells its window.
    const pattern = api.getPanel("test-pattern");
    if (pattern === undefined) {
      throw new Error("TEST PATTERN stands in the restored popout");
    }
    dockBack(api, pattern);
    await settled();
    controller.toggle("list-test");
    await settled();
    const list = api.getPanel("list-test");

    expect([
      dock.restoredBoxes,
      opened.length,
      list === undefined ? null : popoutWindowOf(list.group) === reopened.second.window,
    ]).toEqual([[], 1, true]);
  });

  it("shows it in its popout after a restart, though that moved after the hide", async () => {
    const dock = fakeDock();
    const first = await hiddenFromSplitPopout(dock);
    // Moved and resized after LIST TEST was hidden; Dockview tells a resize 100 ms after it ends.
    const moved = { left: 300, top: 200, width: 700, height: 500 };
    vi.useFakeTimers();
    placeWindow(first.popout, moved);
    first.popout.second.window.dispatchEvent(new Event("resize"));
    vi.advanceTimersByTime(100);
    vi.useRealTimers();
    const layout = first.controller.saved();
    const { opened } = popoutWindows();
    const { controller, fixture } = controlled(dock.api);
    const api = fixture.api;
    vi.useFakeTimers();
    controller.restore(layout);
    await vi.advanceTimersByTimeAsync(0);
    // Dockview reopens the popout at the box it saved, the moved one.
    const reopened = nthPopout(opened, 0);
    placeWindow(reopened, moved);
    reopened.second.window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    const pattern = api.getPanel("test-pattern");
    if (pattern === undefined) {
      throw new Error("TEST PATTERN stands in the restored popout");
    }
    dockBack(api, pattern);
    await settled();
    controller.toggle("list-test");
    await settled();
    const list = api.getPanel("list-test");

    expect([
      dock.restoredBoxes,
      opened.length,
      list === undefined ? null : popoutWindowOf(list.group) === reopened.second.window,
    ]).toEqual([[], 1, true]);
  });

  it("shows it in the popout it left though that has moved since", async () => {
    const dock = fakeDock();
    const { api, controller, opened, popout } = await hiddenFromSplitPopout(dock);
    const pattern = api.getPanel("test-pattern");
    if (pattern === undefined) {
      throw new Error("TEST PATTERN stands in the popout");
    }
    dockBack(api, pattern);
    // Moved and resized after LIST TEST was hidden, unheard: its place keeps the old box.
    placeWindow(popout, { left: 300, top: 200, width: 700, height: 500 });
    await settled();
    controller.toggle("list-test");
    await settled();
    const list = api.getPanel("list-test");

    expect([
      dock.restoredBoxes,
      opened.length,
      list === undefined ? null : popoutWindowOf(list.group) === popout.second.window,
    ]).toEqual([[], 1, true]);
  });

  it("keeps the box a popout was moved to, hidden from its tab", async () => {
    // Dockview polls a popout's place on the opener's frames and tells a move 100 ms after it.
    vi.useFakeTimers();
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const panel = fixture.api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    const popout = await poppedOut(fixture.api, panel.group, opened);
    await vi.advanceTimersByTimeAsync(50);
    const size = {
      width: popout.second.window.innerWidth,
      height: popout.second.window.innerHeight,
    };
    Object.defineProperty(popout.second.window, "screenX", { configurable: true, value: 1700 });
    Object.defineProperty(popout.second.window, "screenY", { configurable: true, value: 120 });
    await vi.advanceTimersByTimeAsync(200);
    vi.useRealTimers();
    // The tab's HIDE, which closes the panel without the controller.
    panel.api.close();
    await settled();

    expect(controller.hiddenPlaces.get("test-pattern")?.window).toEqual({
      kind: "popout",
      box: { left: 1700, top: 120, ...size },
    });
  });
});

/**
 * A layout Dockview wrote of `TEST PATTERN` in the main grid, `LIST TEST` in a popout and copy 2
 * of `TEST PATTERN` in a second one, each popped out of a group of the main grid.
 */
async function twoPopouts(): Promise<DockviewLayoutJson> {
  const { opened } = popoutWindows();
  const { api } = dockFixture();
  api.addPanel({ id: "test-pattern", component: "test-pattern" });
  const list = api.addPanel({
    id: "list-test",
    component: "list-test",
    position: { direction: "right" },
  });
  const copy = api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    position: { direction: "right" },
  });
  await poppedOut(api, list.group, opened);
  await poppedOut(api, copy.group, opened);
  return keptLayout(api.toJSON());
}

/**
 * `layout` with no popout naming the group it came from, and so no empty group of the main grid
 * for it: a popout's closing then leaves the main grid as it was.
 */
function withoutReferences(layout: DockviewLayoutJson): DockviewLayoutJson {
  return {
    ...layout,
    grid: {
      ...layout.grid,
      root: {
        ...layout.grid.root,
        data: layout.grid.root.data.filter(
          (node) => node.type === "branch" || node.data.views.length > 0,
        ),
      },
    },
    popoutGroups: (layout.popoutGroups ?? []).map(
      ({ gridReferenceGroup: _reference, ...popout }) => popout,
    ),
  };
}

/**
 * Restores `layout` titled `HELM` on a fresh controller with fake timers, which stay on: Dockview
 * opens its popouts on timers of its own, each a window `opened` gives, loaded by the test.
 */
async function restoredWithPopouts(layout: DockviewLayoutJson): Promise<{
  readonly controller: DockController;
  readonly api: DockviewApi;
  readonly opened: ReadonlyArray<OpenedPopout>;
}> {
  // Each window loads when the test says, as a window not yet shown would.
  const { opened } = popoutWindows({ holdLoad: true });
  const { controller, fixture } = controlled();
  vi.useFakeTimers();
  controller.restore(saved(layout, "HELM"));
  await vi.advanceTimersByTimeAsync(0);
  return { controller, api: fixture.api, opened };
}

/** Loads the `index`th window opened and lets Dockview take it as the popout. */
async function loadPopout(
  opened: ReadonlyArray<OpenedPopout>,
  index: number,
): Promise<OpenedPopout> {
  const popout = nthPopout(opened, index);
  popout.load();
  await vi.advanceTimersByTimeAsync(0);
  return popout;
}

/** Resizes `popout`'s window, which Dockview tells 100 ms later as a change of geometry. */
async function resized(popout: OpenedPopout): Promise<void> {
  popout.second.window.dispatchEvent(new Event("resize"));
  await vi.advanceTimersByTimeAsync(100);
}

describe("the station title across wholesale changes (plan W06, W06.T3)", () => {
  it("titles the dock with the applied preset", async () => {
    const { controller, fixture } = await defaultDock();
    controller.setPresets([helmPreset()]);
    await createWholesale(controller, fixture.api)({ kind: "preset", name: "HELM" });

    expect(controller.station.get()).toBe("HELM");
  });

  it("titles it CUSTOM once a group moves into a popout", async () => {
    // No popout names a group of the main grid, so only the popouts can tell the change.
    const { controller, api, opened } = await restoredWithPopouts(
      withoutReferences(await twoPopouts()),
    );
    await loadPopout(opened, 0);
    await vi.advanceTimersByTimeAsync(100);
    await loadPopout(opened, 1);
    // Copy 2's group moved into LIST TEST's popout, to its right.
    const list = api.getPanel("list-test");
    if (list === undefined) {
      throw new Error("the layout holds LIST TEST");
    }
    api.getPanel("test-pattern:2")?.api.moveTo({ group: list.group, position: "right" });
    await vi.advanceTimersByTimeAsync(0);

    expect(controller.station.get()).toBe("CUSTOM");
  });

  it("keeps the title while a restored popout opens", async () => {
    const { controller, opened } = await restoredWithPopouts(await twoPopouts());
    await loadPopout(opened, 0);
    await vi.advanceTimersByTimeAsync(100);
    // Both stand: a resize of one, a change that compares the arrangement, finds the same.
    await resized(await loadPopout(opened, 1));

    expect(controller.station.get()).toBe("HELM");
  });

  it("compares nothing while the popouts still open", async () => {
    const { controller, opened } = await restoredWithPopouts(await twoPopouts());
    // The first popout stands and tells its size while the second still opens.
    await resized(await loadPopout(opened, 0));
    const whileOpening = controller.station.get();
    await loadPopout(opened, 1);

    expect([whileOpening, controller.station.get()]).toEqual(["HELM", "HELM"]);
  });

  it("reads the baseline of the load that stands, a newer load replacing one still opening", async () => {
    const layout = await twoPopouts();
    const { controller, opened } = await restoredWithPopouts(layout);
    // Loaded again before the first load's popouts open. The newer load's first popout then stands
    // and tells its size while its second still opens.
    controller.restore(saved(layout, "HELM"));
    await vi.advanceTimersByTimeAsync(0);
    const newer = opened.length - 1;
    // The first load's window loads late, after the newer load began: its wait ends now.
    await loadPopout(opened, 0);
    await resized(await loadPopout(opened, newer));

    expect(controller.station.get()).toBe("HELM");
  });
});

/** What the dock's output in the test's document holds. */
function spokenHere(): string | null {
  return screen.getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent;
}

/** Words for every one of Dockview's events, those the dock keeps silent among them. */
function everyKindSaid({ kind, panel }: LiveRegionEvent): string {
  return `${panel.title ?? panel.id} ${kind.toUpperCase()}`;
}

/** The panel `id` in `api`'s dock, which must hold it. */
function panelOf(api: DockviewApi, id: string): IDockviewPanel {
  const panel = api.getPanel(id);
  if (panel === undefined) {
    throw new Error(`the dock holds no ${id}`);
  }
  return panel;
}

/** A node of the kept grid as nested lists: a shown group as its panels, a branch as its nodes. */
type Nested = ReadonlyArray<string> | ReadonlyArray<Nested>;

/** `node` as {@link Nested}, its hidden groups left out. */
function nested(node: DockviewNodeJson): Nested {
  return node.type === "leaf"
    ? node.data.views
    : node.data.filter((child) => child.visible !== false).map(nested);
}

/** The panels of `id`'s group, in tab order. */
function tabsBeside(api: DockviewApi, id: string): ReadonlyArray<string> {
  return panelOf(api, id).group.panels.map((panel) => panel.id);
}

/** The keyboard's move of `panel` to `target`, as `run` takes it. */
function move(controller: DockController, panel: PanelInstanceId, target: MoveTarget): void {
  controller.run({ kind: "move-panel", panel, target });
}

/**
 * A controller of a development build on its default layout, its pop out given as `opening`, so
 * that a test says when its window has opened.
 */
async function poppingDock(
  opening: () => Promise<boolean>,
): Promise<{ readonly controller: DockController; readonly lock: ViewLock }> {
  const fixture = dockFixture();
  const lock = createViewLock(false);
  const controller = new DockController(fixture.api, {
    developmentBuild: true,
    remPx: () => 20,
    newGroupId: () => crypto.randomUUID(),
    states: new PanelStates(),
    bridge: null,
    lock,
    announcer: fixture.announcer,
    popOut: opening,
  });
  onTestFinished(() => {
    controller.dispose();
  });
  controller.restore(controller.defaultSaved());
  await Promise.resolve();
  return { controller, lock };
}

/** A panel of the kept form, as the registry titles it. */
function panelJson(id: PanelInstanceId, title: string): DockviewPanelJson {
  return { id, contentComponent: id.split(":")[0] ?? id, title };
}

/**
 * TEST PATTERN in the main grid, and a popout at a box split between LIST TEST and TEST PATTERN 2
 * that names no group it came from, as the dock saves one once that group has gone.
 */
function splitWithoutOrigin(): DockviewLayoutJson {
  return {
    grid: {
      root: { type: "branch", data: [leafOf("test-pattern", 1000)], size: 700 },
      width: 1000,
      height: 700,
      orientation: "HORIZONTAL",
    },
    panels: {
      "test-pattern": panelJson("test-pattern", "TEST PATTERN"),
      "list-test": panelJson("list-test", "LIST TEST"),
      "test-pattern:2": panelJson("test-pattern:2", "TEST PATTERN 2"),
    },
    popoutGroups: [
      {
        grid: {
          root: {
            type: "branch",
            data: [leafOf("list-test", 320), leafOf("test-pattern:2", 320)],
            size: 480,
          },
          width: 640,
          height: 480,
          orientation: "HORIZONTAL",
        },
        position: { left: 1700, top: 120, width: 640, height: 480 },
      },
    ],
  };
}

/** The layout restored, its popout open, and TEST PATTERN 2's group docked back from it. */
async function oneGroupLeft(): Promise<{
  readonly controller: DockController;
  readonly api: DockviewApi;
  readonly popout: OpenedPopout;
}> {
  const { controller, api, opened } = await restoredWithPopouts(splitWithoutOrigin());
  const popout = await loadPopout(opened, 0);
  dockBack(api, panelOf(api, "test-pattern:2").group);
  await vi.advanceTimersByTimeAsync(0);
  return { controller, api, popout };
}

/** The same, but LIST TEST alone in its popout, a group of its own (`data`), with no origin named. */
function oneGroupWithoutOrigin(): DockviewLayoutJson {
  const layout = splitWithoutOrigin();
  return {
    ...layout,
    panels: {
      "test-pattern": panelJson("test-pattern", "TEST PATTERN"),
      "list-test": panelJson("list-test", "LIST TEST"),
    },
    popoutGroups: [
      {
        data: { id: "group-list-test", views: ["list-test"], activeView: "list-test" },
        position: { left: 1700, top: 120, width: 640, height: 480 },
      },
    ],
  };
}

describe("a restored popout whose origin group has gone (plan W03, W03.T6)", () => {
  it("docks its last panel back into the main window", async () => {
    const { api } = await oneGroupLeft();
    dockBack(api, panelOf(api, "list-test").group);
    await vi.advanceTimersByTimeAsync(0);

    expect(["test-pattern", "list-test", "test-pattern:2"].map((id) => standing(api, id))).toEqual([
      "grid",
      "grid",
      "grid",
    ]);
  });

  it("docks its last panel back as its window closes", async () => {
    const { api, popout } = await oneGroupLeft();
    popout.second.window.close();
    await vi.advanceTimersByTimeAsync(0);

    expect([standing(api, "list-test"), api.getPopouts().length]).toEqual(["grid", 0]);
  });

  it("hides its last panel, its window closing", async () => {
    const { api, controller } = await oneGroupLeft();
    controller.hide("list-test");
    await vi.advanceTimersByTimeAsync(0);

    expect([
      standing(api, "list-test"),
      api.getPopouts().length,
      Object.keys(controller.saved().hiddenPlaces),
    ]).toEqual(["none", 0, ["list-test"]]);
  });

  it("resets to the default layout", async () => {
    const { api, controller } = await oneGroupLeft();
    const outcome = await createWholesale(controller, api)({ kind: "reset" });

    expect([outcome, columns(api), api.getPopouts().length]).toEqual([
      { kind: "applied" },
      [["test-pattern"], ["list-test"]],
      0,
    ]);
  });

  it("keeps one group to come back to across a save and a relaunch", async () => {
    const first = await restoredWithPopouts(splitWithoutOrigin());
    await loadPopout(first.opened, 0);
    const relaunched = await restoredWithPopouts(first.controller.saved().dockview);
    await loadPopout(relaunched.opened, 0);
    const kept = relaunched.controller.saved().dockview;
    const empty = kept.grid.root.data.filter(
      (node) => node.type === "leaf" && node.data.views.length === 0,
    );

    expect([
      empty.map((node) => node.type === "leaf" && node.visible === false),
      kept.popoutGroups?.map((popout) => popout.gridReferenceGroup),
    ]).toEqual([[true], empty.map((node) => (node.type === "leaf" ? node.data.id : null))]);
  });

  it("names the group to come back to by an ID of the dock's own, as a popout's name needs", async () => {
    // Dockview reopens a popout under its dock's counter and its first group's ID, which main
    // opens only where that ID is a UUID; the group takes a panel docked back, and can be moved
    // whole into a popout.
    const { controller, opened } = await restoredWithPopouts(splitWithoutOrigin());
    await loadPopout(opened, 0);
    const [reference] = controller.saved().dockview.popoutGroups ?? [];

    expect(reference?.gridReferenceGroup).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u,
    );
  });

  it.each(["import", "preset", "restore-previous"] as const)(
    "docks its last panel back where the %s loads it",
    async (way) => {
      const { opened } = popoutWindows({ holdLoad: true });
      const { controller, fixture } = controlled();
      const { api } = fixture;
      const layout = splitWithoutOrigin();
      // The previous layout as a launch before the fix saved it, its popout naming no origin.
      const { previous: _none, ...previous } = saved(layout);
      controller.restore({ ...controller.defaultSaved(), previous });
      controller.setPresets([{ name: "SPLIT", layout: { dockview: layout, hiddenPlaces: {} } }]);
      vi.useFakeTimers();
      const targets: Readonly<Record<typeof way, WholesaleTarget>> = {
        import: { kind: "import", layout: saved(layout) },
        preset: { kind: "preset", name: "SPLIT" },
        "restore-previous": { kind: "restore-previous" },
      };
      const loading = createWholesale(controller, api)(targets[way]);
      await vi.advanceTimersByTimeAsync(0);
      await loadPopout(opened, 0);
      const outcome = await loading;
      dockBack(api, panelOf(api, "test-pattern:2").group);
      await vi.advanceTimersByTimeAsync(0);
      dockBack(api, panelOf(api, "list-test").group);
      await vi.advanceTimersByTimeAsync(0);

      expect([outcome, standing(api, "list-test")]).toEqual([{ kind: "applied" }, "grid"]);
    },
  );

  it.each(["dock back", "close"] as const)(
    "keeps a one-group popout's panel, its origin gone, at a %s",
    async (way) => {
      const { api, opened } = await restoredWithPopouts(oneGroupWithoutOrigin());
      const popout = await loadPopout(opened, 0);
      if (way === "dock back") {
        dockBack(api, panelOf(api, "list-test").group);
      } else {
        popout.second.window.close();
      }
      await vi.advanceTimersByTimeAsync(0);

      expect(standing(api, "list-test")).toBe("grid");
    },
  );
});

/**
 * How a test moves a tab alone in its group beside a popout's group: by the keyboard's move
 * (`movePanel`), or as Dockview's drops call, a tab's (`panel.api.moveTo`) or its group's by the
 * header (`group.api.moveTo`). Each carries the whole group, with its ID.
 */
type BesideWay = "the keyboard" | "a tab's drop" | "a header's drop";

/** Moves `panel`, alone in its group, to `side` of `beside`'s group, `way`. */
function moveBeside(
  controller: DockController,
  api: DockviewApi,
  way: BesideWay,
  panel: PanelInstanceId,
  beside: PanelInstanceId,
  side: "right" | "bottom" = "right",
): void {
  const target = panelOf(api, beside).group;
  switch (way) {
    case "the keyboard":
      move(controller, panel, { kind: "group", group: target.id, side });
      break;
    case "a tab's drop":
      panelOf(api, panel).api.moveTo({ group: target, position: side });
      break;
    case "a header's drop":
      panelOf(api, panel).group.api.moveTo({ group: target, position: side });
      break;
  }
}

/**
 * The verdict's steps (val-last): TEST PATTERN and TEST PATTERN 2 sharing a group, TEST PATTERN 2
 * popped out by its tab, and TEST PATTERN moved `way` to `side` of it there, which carries the
 * group the popout came from into it.
 */
async function originCarriedIn(
  way: BesideWay,
  side: "right" | "bottom" = "right",
  bridge: DockBridge | null = null,
): Promise<{
  readonly controller: DockController;
  readonly api: DockviewApi;
  readonly popout: OpenedPopout;
  readonly opened: ReadonlyArray<OpenedPopout>;
}> {
  const { opened } = popoutWindows();
  const { controller, fixture } = await defaultDock(bridge);
  const { api } = fixture;
  api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    title: "TEST PATTERN 2",
    position: { referencePanel: "test-pattern", direction: "within" },
  });
  const popout = await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
  moveBeside(controller, api, way, "test-pattern", "test-pattern:2", side);
  return { controller, api, popout, opened };
}

/** The ID of each group under `node`. */
function idsOf(node: DockviewNodeJson): ReadonlyArray<string> {
  return node.type === "leaf" ? [node.data.id] : node.data.flatMap(idsOf);
}

/** Whether a popout of `layout` names as the group it came from a group standing in it. */
function holdsItsOrigin(layout: DockviewLayoutJson): boolean {
  return (layout.popoutGroups ?? []).some((popout) => {
    const ids = "grid" in popout ? idsOf(popout.grid.root) : [popout.data.id];
    return popout.gridReferenceGroup !== undefined && ids.includes(popout.gridReferenceGroup);
  });
}

/** Each group under `node`: its tabs, the one it shows, and its size. */
function leaves(node: DockviewNodeJson): ReadonlyArray<unknown> {
  return node.type === "leaf"
    ? [[node.data.views, node.data.activeView, node.size]]
    : node.data.flatMap(leaves);
}

/** The popouts' groups in `api`'s dock: each one's tabs, the one it shows, and its size. */
function popoutGroupsOf(api: DockviewApi): ReadonlyArray<unknown> {
  return (keptLayout(api.toJSON()).popoutGroups ?? []).flatMap((popout) =>
    "grid" in popout ? leaves(popout.grid.root) : [[popout.data.views, popout.data.activeView]],
  );
}

/** How the main window's last shown panel goes, with its two others in popouts. */
type LastPanelWay = "hidden" | "moved into a popout";

/**
 * The verdict's steps: from the default, `TEST PATTERN 2` below `LIST TEST`, both popped out by
 * their tabs, and `TEST PATTERN` gone `way`, so that the main grid holds only the column of the
 * two groups the popouts came from, hidden at 0 px.
 */
async function columnOfOrigins(
  way: LastPanelWay,
  dockSize?: () => DockSizePx | null,
): Promise<{
  readonly controller: DockController;
  readonly api: DockviewApi;
  readonly main: ReturnType<typeof fakeDock>;
}> {
  const main = fakeDock();
  const { opened } = popoutWindows();
  const { controller, fixture } = await defaultDock(main.api, {}, dockSize);
  const { api } = fixture;
  api.addPanel({ id: "test-pattern:2", component: "test-pattern", title: "TEST PATTERN 2" });
  move(controller, "test-pattern:2", {
    kind: "group",
    group: panelOf(api, "list-test").group.id,
    side: "bottom",
  });
  await poppedOut(api, panelOf(api, "list-test"), opened);
  await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
  switch (way) {
    case "hidden":
      controller.hide("test-pattern");
      break;
    case "moved into a popout":
      move(controller, "test-pattern", {
        kind: "group",
        group: panelOf(api, "list-test").group.id,
        side: "center",
      });
      break;
  }
  await settled();
  return { controller, api, main };
}

/**
 * Whether `layout`'s main grid has a size main's parser takes: finite and more than 0 px, as
 * `readGridFrame` in `main/dock/parseSavedLayout.ts` asks, which the renderer can't import.
 */
function sizedForMain(layout: DockviewLayoutJson): boolean {
  const { width, height } = layout.grid;
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

describe("a main grid left with only its popouts' origins (plan W03, W03.T6; val-last2)", () => {
  const ways: ReadonlyArray<LastPanelWay> = ["hidden", "moved into a popout"];

  it.each(ways)("keeps the dock's size, and saves, once TEST PATTERN is %s", async (way) => {
    const { controller, api, main } = await columnOfOrigins(way);
    controller.flush();
    const last = main.saved.at(-1);

    expect([
      [api.width, api.height],
      last === undefined ? null : sizedForMain(last.dockview),
    ]).toEqual([[FIXTURE_SIZE_PX.width, FIXTURE_SIZE_PX.height], true]);
  });

  it.each(ways)("docks a panel back where it is seen, once TEST PATTERN is %s", async (way) => {
    const { api } = await columnOfOrigins(way);
    dockBack(api, panelOf(api, "test-pattern:2").group);
    await settled();

    expect([
      panelOf(api, "test-pattern:2").api.location.type,
      panelOf(api, "test-pattern:2").group.api.width > 0,
      sizedForMain(keptLayout(api.toJSON())),
    ]).toEqual(["grid", true, true]);
  });

  it.each([
    ["no element", null],
    ["an element of 0 px", { widthPx: 0, heightPx: 0 }],
  ] as const)("leaves the grid as it is where the dock has %s", async (_name, size) => {
    const { api } = await columnOfOrigins("hidden", () => size);

    expect(api.width).toBe(0);
  });

  it.each(ways)("resets to the default across the window once TEST PATTERN is %s", async (way) => {
    const { controller, api } = await columnOfOrigins(way);
    await createWholesale(controller, api)({ kind: "reset" });
    await settled();
    const widths = api.groups
      .filter((group) => group.api.location.type === "grid" && group.api.isVisible)
      .map((group) => group.api.width);

    expect([widths.reduce((sum, width) => sum + width, 0), api.width]).toEqual([
      FIXTURE_SIZE_PX.width,
      FIXTURE_SIZE_PX.width,
    ]);
  });
});

describe("a popout that comes to hold the group it came from (plan W03, W03.T6; val-last)", () => {
  const ways: ReadonlyArray<BesideWay> = ["the keyboard", "a tab's drop", "a header's drop"];

  it.each(ways)("keeps TEST PATTERN, carried in by %s, as it is hidden", async (way) => {
    const { controller, api } = await originCarriedIn(way);
    dockBack(api, panelOf(api, "test-pattern:2").group);
    controller.hide("test-pattern");

    expect([standing(api, "test-pattern"), api.getPopouts().length, columns(api)]).toEqual([
      "none",
      0,
      [["list-test"], ["test-pattern:2"]],
    ]);
  });

  it.each(ways)("keeps TEST PATTERN, carried in by %s, as it moves out", async (way) => {
    const { controller, api } = await originCarriedIn(way);
    dockBack(api, panelOf(api, "test-pattern:2").group);
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "right",
    });

    expect([standing(api, "test-pattern"), api.getPopouts().length]).toEqual(["grid", 0]);
  });

  it.each(ways)("resets to the default once TEST PATTERN is carried in by %s", async (way) => {
    const { controller, api } = await originCarriedIn(way);
    dockBack(api, panelOf(api, "test-pattern:2").group);
    const outcome = await createWholesale(controller, api)({ kind: "reset" });

    expect([outcome, columns(api), api.getPopouts().length]).toEqual([
      { kind: "applied" },
      [["test-pattern"], ["list-test"]],
      0,
    ]);
  });

  it("keeps TEST PATTERN carried in through another popout first", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referencePanel: "test-pattern", direction: "within" },
    });
    await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
    await poppedOut(api, panelOf(api, "list-test"), opened);
    moveBeside(controller, api, "a header's drop", "test-pattern", "list-test");
    moveBeside(controller, api, "a header's drop", "test-pattern", "test-pattern:2");
    dockBack(api, panelOf(api, "test-pattern:2").group);
    controller.hide("test-pattern");

    expect([standing(api, "test-pattern"), standing(api, "list-test")]).toEqual(["none", "popout"]);
  });

  it("keeps the focus on the tab the keyboard moved", async () => {
    const { popout } = await originCarriedIn("the keyboard");

    expect(focusIn(popout)).toBe("tab TEST PATTERN");
  });

  it("names the group it moves the tabs into by a UUID, as a popout's name needs", async () => {
    // Dockview reopens a popout under its first group's ID, which main opens only where it is a
    // UUID; with its companion docked back, that group is the popout's first.
    const { api } = await originCarriedIn("a tab's drop");
    dockBack(api, panelOf(api, "test-pattern:2").group);
    const ids = (keptLayout(api.toJSON()).popoutGroups ?? []).flatMap((popout) =>
      "grid" in popout ? idsOf(popout.grid.root) : [popout.data.id],
    );

    expect(ids).toEqual([
      expect.stringMatching(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u),
    ]);
  });

  it.each([
    ["at the popout's right", "right", false],
    ["at the popout's bottom", "bottom", false],
    ["beside two groups", "right", true],
    ["below two groups", "bottom", true],
  ] as const)(
    "keeps the shares Dockview's drop gave, and its active group, %s",
    async (_name, side, three) => {
      // A watch made before the controller's sees the popout as the drop left it, before the
      // repair: Dockview tells its listeners in the order they came.
      const fixture = dockFixture();
      let dropped: ReadonlyArray<unknown> | null = null;
      const watch = fixture.api.onDidMutateLayout(({ kind }) => {
        if (
          kind === "move" &&
          dropped === null &&
          panelOf(fixture.api, "test-pattern").api.location.type === "popout"
        ) {
          dropped = [popoutGroupsOf(fixture.api), fixture.api.activeGroup?.activePanel?.id];
        }
      });
      onTestFinished(() => {
        watch.dispose();
      });
      const controller = new DockController(fixture.api, {
        developmentBuild: true,
        remPx: () => 20,
        newGroupId: () => crypto.randomUUID(),
        states: new PanelStates(),
        bridge: null,
      });
      onTestFinished(() => {
        controller.dispose();
      });
      controller.restore(controller.defaultSaved());
      const { api } = fixture;
      const { opened } = popoutWindows();
      api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        title: "TEST PATTERN 2",
        position: { referencePanel: "test-pattern", direction: "within" },
      });
      await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
      if (three) {
        moveBeside(controller, api, "a tab's drop", "list-test", "test-pattern:2", side);
      }
      moveBeside(
        controller,
        api,
        "a tab's drop",
        "test-pattern",
        three ? "list-test" : "test-pattern:2",
        side,
      );

      expect([
        [popoutGroupsOf(api), api.activeGroup?.activePanel?.id],
        holdsItsOrigin(controller.saved().dockview),
      ]).toEqual([dropped, false]);
    },
  );

  it.each([
    ["its own", "test-pattern:3"],
    ["another's", "list-test"],
  ] as const)(
    "keeps a group's tabs in their order, the one it shows, and the dock's active group, %s",
    async (_name, active) => {
      const { opened } = popoutWindows();
      const { controller, fixture } = await defaultDock();
      const { api } = fixture;
      for (const [id, title] of [
        ["test-pattern:2", "TEST PATTERN 2"],
        ["test-pattern:3", "TEST PATTERN 3"],
        ["test-pattern:4", "TEST PATTERN 4"],
      ] as const) {
        api.addPanel({
          id,
          component: "test-pattern",
          title,
          position: { referencePanel: "test-pattern", direction: "within" },
        });
      }
      await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
      panelOf(api, "test-pattern:3").api.setActive();
      panelOf(api, active).api.setActive();
      moveBeside(controller, api, "a header's drop", "test-pattern", "test-pattern:2");

      expect([
        popoutGroupsOf(api),
        api.activeGroup?.activePanel?.id,
        holdsItsOrigin(controller.saved().dockview),
      ]).toEqual([
        [
          [["test-pattern:2"], "test-pattern:2", 512],
          [["test-pattern", "test-pattern:3", "test-pattern:4"], "test-pattern:3", 512],
        ],
        active,
        false,
      ]);
    },
  );

  it.each([
    ["a tab's drop", ["TEST PATTERN POPOUT"]],
    // The keyboard's move holds Dockview's words; its session says its own as it ends.
    ["the keyboard", []],
  ] as const)("says nothing of the repair after %s", async (way, said) => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(null, { getAnnouncement: everyKindSaid });
    const { api } = fixture;
    onTestFinished(fixture.announcer.setup(document));
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referencePanel: "test-pattern", direction: "within" },
    });
    const popout = await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
    onTestFinished(fixture.announcer.setup(popout.second.document));
    await settled();
    const heard = await announcements(async () => {
      moveBeside(controller, api, way, "test-pattern", "test-pattern:2");
      await settled();
    }, [document, popout.second.document]);

    expect(heard.map((region) => region.textContent)).toEqual(said);
  });

  it("lets no layout change, save or title read a popout holding its origin", async () => {
    const main = fakeDock();
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(main.api);
    const { api } = fixture;
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referencePanel: "test-pattern", direction: "within" },
    });
    await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
    await settled();
    controller.savedAs("SPLIT", controller.saved().dockview);
    const titles: string[] = [];
    controller.station.watch(() => {
      titles.push(controller.station.get());
    });
    // The report, the save and the title read the layout at Dockview's layout change.
    const read: boolean[] = [];
    const watch = api.onDidLayoutChange(() => {
      read.push(holdsItsOrigin(keptLayout(api.toJSON())));
    });
    onTestFinished(() => {
      watch.dispose();
    });
    moveBeside(controller, api, "a tab's drop", "test-pattern", "test-pattern:2");
    await settled();
    controller.flush();

    expect([read, main.saved.some((layout) => holdsItsOrigin(layout.dockview)), titles]).toEqual([
      [false],
      false,
      ["CUSTOM"],
    ]);
  });

  it("brings the layout back by Restore Previous Layout, its last panel then leaving soundly", async () => {
    const { controller, api, opened } = await originCarriedIn("a tab's drop");
    dockBack(api, panelOf(api, "test-pattern:2").group);
    const wholesale = createWholesale(controller, api);
    await wholesale({ kind: "reset" });
    const restored = wholesale({ kind: "restore-previous" });
    await vi.waitFor(() => {
      expect(opened.length).toBe(2);
    });
    nthPopout(opened, 1).second.window.dispatchEvent(new Event("load"));
    const outcome = await restored;
    controller.hide("test-pattern");

    expect([outcome, standing(api, "test-pattern"), api.getPopouts().length]).toEqual([
      { kind: "applied" },
      "none",
      0,
    ]);
  });

  it("repairs a popout under Dockview's own lock, its share kept", async () => {
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    const { opened } = popoutWindows();
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referencePanel: "test-pattern", direction: "within" },
    });
    await poppedOut(api, panelOf(api, "test-pattern:2"), opened);
    api.updateOptions(lockOptions(true));
    moveBeside(controller, api, "a tab's drop", "test-pattern", "test-pattern:2");

    expect([popoutGroupsOf(api), holdsItsOrigin(controller.saved().dockview)]).toEqual([
      [
        [["test-pattern:2"], "test-pattern:2", 512],
        [["test-pattern"], "test-pattern", 512],
      ],
      false,
    ]);
  });
});

describe("the keyboard move's answer (plan W07, W07.T5.b)", () => {
  it("answers a pop out once its window has opened", async () => {
    // The window's opening, which the test says when.
    const opens: Array<(opened: boolean) => void> = [];
    const { controller } = await poppingDock(
      () =>
        new Promise<boolean>((resolve) => {
          opens.push(resolve);
        }),
    );
    let answered = false;
    const answer = controller
      .movePanel({
        kind: "move-panel",
        panel: "test-pattern",
        target: { kind: "pop-out" },
      })
      .then((moved) => {
        answered = true;
        return moved;
      });
    await Promise.resolve();
    const before = answered;
    for (const open of opens) {
      open(true);
    }

    expect([before, await answer]).toEqual([false, true]);
  });

  it("answers a move the lock refuses as not run", async () => {
    const { controller, lock } = await poppingDock(() => Promise.resolve(true));
    lock.set(true);

    await expect(
      controller.movePanel({
        kind: "move-panel",
        panel: "test-pattern",
        target: { kind: "pop-out" },
      }),
    ).resolves.toBe(false);
  });
});

describe("the keyboard's move (plan W07, W07.T5.a)", () => {
  it("moves a panel into another group, last", async () => {
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({ group: panelOf(api, "list-test").group });
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });

    expect(columns(api)).toEqual([["list-test", "test-pattern:2", "test-pattern"]]);
  });

  it("splits a panel to a side of a group", async () => {
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    // A group of one moves whole, keeping its ID (Design note 4).
    const group = panelOf(api, "test-pattern").group.id;
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "bottom",
    });

    expect([
      nested(keptLayout(api.toJSON()).grid.root),
      panelOf(api, "test-pattern").group.id,
    ]).toEqual([[[["list-test"], ["test-pattern"]]], group]);
  });

  it("moves a panel into a popout's group", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    await poppedOut(api, panelOf(api, "list-test"), opened);
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });

    expect([standing(api, "test-pattern"), tabsBeside(api, "test-pattern")]).toEqual([
      "popout",
      ["list-test", "test-pattern"],
    ]);
  });

  it("closes a popout whose last panel it moves out", async () => {
    const { opened } = popoutWindows();
    const main = fakeDock();
    const { controller, fixture } = await defaultDock(main.api);
    const { api } = fixture;
    const stop = watchPopouts(api, main.api);
    onTestFinished(stop);
    const popout = await poppedOut(api, panelOf(api, "test-pattern"), opened);
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });
    await settled();

    // W03's close path takes the window: main is asked to close it.
    expect([popout.closes() > 0, api.getPopouts().length, main.closed]).toEqual([
      true,
      0,
      [popout.name],
    ]);
  });

  it("focuses the moved panel's tab", async () => {
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });

    expect(screen.getByRole("tab", { name: "TEST PATTERN", selected: true })).toHaveFocus();
  });

  it("pops a panel out by its POP OUT target", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    move(controller, "test-pattern", { kind: "pop-out" });
    nthPopout(opened, 0).second.window.dispatchEvent(new Event("load"));

    await vi.waitFor(() => {
      expect(standing(fixture.api, "test-pattern")).toBe("popout");
    });
  });

  it("pops a panel out through the popOut it is given", async () => {
    const fixture = dockFixture();
    const popped: string[] = [];
    const controller = new DockController(fixture.api, {
      developmentBuild: true,
      remPx: () => 20,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
      popOut: (panel) => {
        popped.push(panel.id);
        return Promise.resolve(true);
      },
    });
    onTestFinished(() => {
      controller.dispose();
    });
    controller.restore(controller.defaultSaved());
    move(controller, "list-test", { kind: "pop-out" });

    expect(popped).toEqual(["list-test"]);
  });

  it("says no dock back for a lone group moved out of a popout", async () => {
    const { opened } = popoutWindows();
    // Dockview's dock and popout kinds given words, which W02's keep silent: the move's hold of the
    // announcer (W07.T1) keeps them unsaid.
    const { controller, fixture } = await defaultDock(null, { getAnnouncement: everyKindSaid });
    const { api } = fixture;
    onTestFinished(fixture.announcer.setup(document));
    // LIST TEST's popout split with TEST PATTERN 2's group, a group of one, which moves whole.
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    onTestFinished(fixture.announcer.setup(popout.second.document));
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "right",
    });
    await settled();
    const heard = await announcements(async () => {
      move(controller, "test-pattern:2", {
        kind: "group",
        group: panelOf(api, "test-pattern").group.id,
        side: "right",
      });
      await settled();
    }, [document, popout.second.document]);

    expect([standing(api, "test-pattern:2"), heard.map((region) => region.textContent)]).toEqual([
      "grid",
      [],
    ]);
  });

  it("says nothing as its POP OUT target opens a popout", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(null, { getAnnouncement: everyKindSaid });
    onTestFinished(fixture.announcer.setup(document));
    const heard = await announcements(async () => {
      move(controller, "test-pattern", { kind: "pop-out" });
      nthPopout(opened, 0).second.window.dispatchEvent(new Event("load"));
      await vi.waitFor(() => {
        expect(standing(fixture.api, "test-pattern")).toBe("popout");
      });
      await settled();
    });

    expect(heard.map((region) => region.textContent)).toEqual([]);
  });

  it("rebinds a moved panel's host once, at the move's end", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    const panel = panelOf(api, "test-pattern");
    const host = createPanelHost(panel.api, { locked: fixedValue(false) });
    const told: string[] = [];
    const rebound: boolean[] = [];
    const location = panel.api.onDidLocationChange((event) => {
      told.push(event.location.type);
    });
    onTestFinished(() => {
      location.dispose();
    });
    const stop = host.window.watch(() => {
      rebound.push(host.window.get().window === popout.second.window);
    });
    onTestFinished(stop);
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });

    expect([told, rebound]).toEqual([["popout"], [true]]);
  });

  it("takes nothing into a hidden group, a gone one, or its own strip", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({ group: panelOf(api, "test-pattern").group });
    // LIST TEST's group popped out whole leaves its hidden group in the main grid.
    await poppedOut(api, panelOf(api, "list-test").group, opened);
    const hidden = api.groups.find((group) => !group.api.isVisible);
    if (hidden === undefined) {
      throw new Error("a group popped out whole leaves a hidden group");
    }
    const before = api.toJSON();
    for (const group of [hidden.id, "no-such-group", panelOf(api, "test-pattern").group.id]) {
      move(controller, "test-pattern", { kind: "group", group, side: "center" });
    }

    expect(keptLayout(api.toJSON())).toEqual(keptLayout(before));
  });

  it("drops a move-panel while locked", async () => {
    const { controller, api } = await lockedDock(createViewLock(true));
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });

    expect(columns(api)).toEqual([["test-pattern"], ["list-test"]]);
  });
});

describe("raising the main window after a move (plan W07, W07.T5.c)", () => {
  it("raises the main window after a move out of a popout", async () => {
    const { opened } = popoutWindows();
    const main = fakeDock();
    const { controller, fixture } = await defaultDock(main.api);
    const { api } = fixture;
    // LIST TEST's popout holds TEST PATTERN 2 too, so that it stays open after the move.
    await poppedOut(api, panelOf(api, "list-test"), opened);
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "center",
    });
    await settled();
    move(controller, "list-test", {
      kind: "group",
      group: panelOf(api, "test-pattern").group.id,
      side: "right",
    });
    await settled();

    expect([standing(api, "list-test"), api.getPopouts().length, main.mainRaises()]).toEqual([
      "grid",
      1,
      1,
    ]);
  });

  it("leaves the popout's focus on its next tab after a move out of it", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(fakeDock().api);
    const { api } = fixture;
    // LIST TEST's popout holds TEST PATTERN 2 too, so that it stays open after the move.
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "center",
    });
    await settled();
    act(() => {
      focusTab(panelOf(api, "list-test"));
    });
    const before = focusIn(popout);
    move(controller, "list-test", {
      kind: "group",
      group: panelOf(api, "test-pattern").group.id,
      side: "right",
    });
    await settled();

    // Chromium gives the focus of a tab leaving its page to nothing, as jsdom does.
    expect([before, standing(api, "list-test"), focusIn(popout)]).toEqual([
      "tab LIST TEST",
      "grid",
      "tab TEST PATTERN 2",
    ]);
  });

  it("raises nothing after a move within one window", async () => {
    const { opened } = popoutWindows();
    const main = fakeDock();
    const { controller, fixture } = await defaultDock(main.api);
    const { api } = fixture;
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "center",
    });
    // LIST TEST's popout holds TEST PATTERN 2 too.
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "center",
    });
    await settled();
    move(controller, "test-pattern:2", {
      kind: "group",
      group: panelOf(api, "list-test").group.id,
      side: "right",
    });
    await settled();

    // Within the main window, then within the popout, which main raises as the focus stays there.
    expect([standing(api, "test-pattern:2"), main.mainRaises(), main.raised]).toEqual([
      "popout",
      0,
      [popout.name],
    ]);
  });
});

/** What the dock's output in `each`, a dock document, says now. */
function saidIn(each: Document): string | null {
  return within(each.body).getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent;
}

describe("a pop out whose window did not open (plan W07, W07.T5.b)", () => {
  it("is said in the popout that has the focus, the layout bar told too", async () => {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock();
    const { api, announcer } = fixture;
    onTestFinished(announcer.setup(document));
    // LIST TEST's popout holds TEST PATTERN 2 too, so that either may pop out of it.
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    onTestFinished(announcer.setup(popout.second.document));
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "center",
    });
    await settled();
    vi.spyOn(popout.second.document, "hasFocus").mockReturnValue(true);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("open", () => null);
    const told: string[] = [];
    onTestFinished(
      controller.watchOutcomes((outcome) => {
        told.push(outcome.text);
      }),
    );

    await popOut(api, panelOf(api, "list-test"));

    expect([told, saidIn(popout.second.document), saidIn(document)]).toEqual([
      ["LIST TEST NOT POPPED OUT: its window did not open"],
      "LIST TEST NOT POPPED OUT: its window did not open",
      "",
    ]);
  });

  it("is left to the layout bar where no popout has the focus", async () => {
    const { controller, fixture } = await defaultDock();
    const { api, announcer } = fixture;
    onTestFinished(announcer.setup(document));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("open", () => null);
    const told: string[] = [];
    onTestFinished(
      controller.watchOutcomes((outcome) => {
        told.push(outcome.text);
      }),
    );

    await popOut(api, panelOf(api, "list-test"));

    expect([told, saidIn(document)]).toEqual([
      ["LIST TEST NOT POPPED OUT: its window did not open"],
      "",
    ]);
  });
});

describe("the dock's announcer (plan W07, W07.T1)", () => {
  it("keeps quiet over a restore until its popouts have opened", async () => {
    const { opened } = popoutWindows();
    const first = await defaultDock();
    await poppedOut(first.fixture.api, panelOf(first.fixture.api, "test-pattern"), opened);
    const layout = first.controller.saved();
    // Every kind given words, so that a popout reopening after the quiet load would be heard.
    const { controller, fixture } = controlled(null, { getAnnouncement: everyKindSaid });
    onTestFinished(fixture.announcer.setup(document));
    // Dockview reopens a restored popout on a timer of its own, which the test's clock runs.
    vi.useFakeTimers();
    const heard = await announcements(async () => {
      controller.restore(layout);
      await vi.advanceTimersByTimeAsync(0);
      nthPopout(opened, 1).second.window.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(0);
    });
    vi.useRealTimers();

    expect([
      standing(fixture.api, "test-pattern"),
      heard.map((region) => region.textContent),
    ]).toEqual(["popout", []]);
  });

  it("speaks Dockview's words again after a move", async () => {
    const { controller, fixture } = await defaultDock();
    onTestFinished(fixture.announcer.setup(document));
    move(controller, "test-pattern", {
      kind: "group",
      group: panelOf(fixture.api, "list-test").group.id,
      side: "center",
    });
    controller.hide("list-test");

    expect(spokenHere()).toBe("LIST TEST HIDDEN");
  });

  it("speaks Dockview's words again once a pop out settles, or fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fixture = dockFixture();
    // Made as each pop out asks, so that no rejection waits unhandled.
    const answers = [
      (): Promise<boolean> => Promise.resolve(true),
      (): Promise<boolean> => Promise.reject(new Error("no window")),
    ];
    const controller = new DockController(fixture.api, {
      developmentBuild: true,
      remPx: () => 20,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
      announcer: fixture.announcer,
      popOut: () => (answers.shift() ?? (() => Promise.resolve(false)))(),
    });
    onTestFinished(() => {
      controller.dispose();
    });
    controller.restore(controller.defaultSaved());
    onTestFinished(fixture.announcer.setup(document));
    // The first pop out opens; the second fails, its warning logged. Each settles, then a hide.
    move(controller, "test-pattern", { kind: "pop-out" });
    await settled();
    controller.hide("test-pattern");
    const afterOpened = spokenHere();
    move(controller, "list-test", { kind: "pop-out" });
    await settled();
    controller.hide("list-test");

    expect([afterOpened, spokenHere(), warn.mock.calls.length]).toEqual([
      "TEST PATTERN HIDDEN",
      "LIST TEST HIDDEN",
      1,
    ]);
  });

  it("speaks Dockview's words again where a pop out throws before it returns", async () => {
    const fixture = dockFixture();
    const controller = new DockController(fixture.api, {
      developmentBuild: true,
      remPx: () => 20,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
      announcer: fixture.announcer,
      popOut: () => {
        throw new Error("no window asked for");
      },
    });
    onTestFinished(() => {
      controller.dispose();
    });
    controller.restore(controller.defaultSaved());
    // The restore's own hold lets go once its popouts, none, have opened.
    await settled();
    onTestFinished(fixture.announcer.setup(document));
    // The throw comes back out of `run`: nothing was asked of the window, nor held for it.
    const thrown = (() => {
      try {
        move(controller, "test-pattern", { kind: "pop-out" });
        return null;
      } catch (error: unknown) {
        return error instanceof Error ? error.message : "not an Error";
      }
    })();
    controller.hide("list-test");

    expect([thrown, spokenHere()]).toEqual(["no window asked for", "LIST TEST HIDDEN"]);
  });

  it("speaks Dockview's words again once the restore's popouts have opened", async () => {
    const { opened } = popoutWindows();
    const first = await defaultDock();
    await poppedOut(first.fixture.api, panelOf(first.fixture.api, "test-pattern"), opened);
    const layout = first.controller.saved();
    const { controller, fixture } = controlled();
    onTestFinished(fixture.announcer.setup(document));
    vi.useFakeTimers();
    controller.restore(layout);
    await vi.advanceTimersByTimeAsync(0);
    nthPopout(opened, 1).second.window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    await settled();
    const heard = await announcements(async () => {
      controller.hide("list-test");
      await settled();
    });

    expect(heard.map((region) => region.textContent)).toEqual(["LIST TEST HIDDEN"]);
  });
});

/** Runs `command`, then the station title once the dock has reported after it. */
async function reportedAfter(
  controller: DockController,
  main: ReturnType<typeof fakeDock>,
  command: MenuCommand,
): Promise<string> {
  const sent = main.reports.length;
  controller.run(command);
  await vi.waitFor(() => {
    expect(main.reports.length).toBeGreaterThan(sent);
  });
  return controller.station.get();
}

describe("Station Layouts' commands (plan W06, W06.T4)", () => {
  it("reports again after an apply that changes nothing", async () => {
    const main = fakeDock();
    const { controller } = await defaultDock(main.api);
    const sent = main.reports.length;
    // DEFAULT applied again: the same arrangement, the same title, nothing new to report.
    controller.run({ kind: "apply-preset", name: DEFAULT_PRESET });
    await vi.waitFor(() => {
      expect(main.reports).toHaveLength(sent + 1);
    });

    expect(main.reports.at(-1)).toEqual(main.reports.at(-2));
  });

  it("reports nothing once the dock has closed while a change waited", async () => {
    const main = fakeDock();
    const { controller } = await defaultDock(main.api);
    const sent = main.reports.length;
    controller.run({ kind: "apply-preset", name: DEFAULT_PRESET });
    controller.dispose();
    await settled();

    expect(main.reports).toHaveLength(sent);
  });

  it("warns of nothing once the dock has closed while a change waited", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { controller } = await defaultDock(fakeDock().api);
    controller.run({ kind: "apply-preset", name: DEFAULT_PRESET });
    controller.dispose();
    await settled();

    expect(warn).not.toHaveBeenCalled();
  });

  it("reports again after an apply the dock refuses, its check where it was", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock();
    const { controller } = await defaultDock(main.api);
    const sent = main.reports.length;
    // A preset the profile no longer holds, which Electron's click checked in the menu.
    controller.run({ kind: "apply-preset", name: "GONE" });
    await vi.waitFor(() => {
      expect(main.reports).toHaveLength(sent + 1);
    });

    expect([main.reports.at(-1)?.activePreset, warn.mock.calls]).toEqual([
      DEFAULT_PRESET,
      [["dock: LAYOUT NOT APPLIED: no layout is named GONE"]],
    ]);
  });

  it("applies a preset of the profile's own on apply-preset, keeping the layout it replaced", async () => {
    const main = fakeDock();
    const { controller } = await defaultDock(main.api);
    controller.setPresets([helmPreset()]);
    controller.run({ kind: "apply-preset", name: "HELM" });
    await vi.waitFor(() => {
      expect(main.reports.at(-1)?.activePreset).toBe("HELM");
    });

    expect([controller.station.get(), main.reports.at(-1)?.hasPrevious]).toEqual(["HELM", true]);
  });

  it("resets to the default on reset-layout, and goes back on restore-previous", async () => {
    const main = fakeDock();
    const { controller } = await defaultDock(main.api);
    controller.setPresets([helmPreset()]);
    const applied = await reportedAfter(controller, main, { kind: "apply-preset", name: "HELM" });
    const reset = await reportedAfter(controller, main, { kind: "reset-layout" });
    const restored = await reportedAfter(controller, main, { kind: "restore-previous" });

    expect([applied, reset, restored]).toEqual(["HELM", DEFAULT_PRESET, "HELM"]);
  });

  it("lists the presets main gave it", async () => {
    const main = fakeDock();
    const { controller } = controlled(main.api, {}, [helmPreset()]);
    controller.restore(controller.defaultSaved());
    await settled();

    expect(main.reports.at(-1)?.presets).toEqual([
      { name: DEFAULT_PRESET, builtIn: true },
      { name: "HELM", builtIn: false },
    ]);
  });

  it("names in no report a restored preset the presets main gave it lack", async () => {
    const main = fakeDock();
    const { controller } = controlled(main.api, {}, []);
    controller.restore(saved(controller.defaultLayout(), "GONE"));
    await settled();

    expect([
      controller.station.get(),
      controller.basePreset,
      main.reports.map((report) => report.activePreset),
    ]).toEqual(["CUSTOM", "GONE", main.reports.map(() => null)]);
  });

  it("titles CUSTOM the layout Restore Previous brings back of a preset deleted since", async () => {
    const main = fakeDock();
    const { controller } = controlled(main.api, {}, [helmPreset()]);
    controller.restore(controller.defaultSaved());
    await settled();
    await reportedAfter(controller, main, { kind: "apply-preset", name: "HELM" });
    await reportedAfter(controller, main, { kind: "reset-layout" });
    // HELM deleted, as W06.T5's Delete Layout… or a hand's edit of presets.json does.
    controller.setPresets([]);
    const restored = await reportedAfter(controller, main, { kind: "restore-previous" });

    expect([restored, controller.basePreset, main.reports.at(-1)?.activePreset]).toEqual([
      "CUSTOM",
      "HELM",
      null,
    ]);
  });

  it("reports no active preset the profile no longer holds", async () => {
    const main = fakeDock();
    const dock = controlled(main.api);
    dock.controller.restore(saved(dock.controller.defaultLayout(), "GONE"));
    await settled();

    expect([dock.controller.station.get(), main.reports.at(-1)?.activePreset]).toEqual([
      "GONE",
      null,
    ]);
  });

  it("titles CUSTOM a layout whose preset the profile no longer holds once main gives the presets, its name kept as the base", async () => {
    const main = fakeDock();
    const dock = controlled(main.api);
    dock.controller.restore(saved(dock.controller.defaultLayout(), "GONE"));
    await settled();
    const before = dock.controller.station.get();
    dock.controller.setPresets([helmPreset()]);

    expect([
      before,
      dock.controller.station.get(),
      dock.controller.basePreset,
      main.reports.at(-1)?.activePreset,
    ]).toEqual(["GONE", "CUSTOM", "GONE", null]);
  });

  it("keeps the title of a preset the profile holds as main gives the presets", async () => {
    const dock = controlled(fakeDock().api);
    const helm = helmPreset();
    dock.controller.restore(saved(helm.layout.dockview, "HELM"));
    await settled();
    dock.controller.setPresets([helm]);

    expect(dock.controller.station.get()).toBe("HELM");
  });

  it("reports the title turning CUSTOM", async () => {
    const main = fakeDock();
    const dock = await defaultDock(main.api);
    dock.controller.hide("list-test");
    await settled();

    expect([dock.controller.station.get(), main.reports.at(-1)?.activePreset]).toEqual([
      "CUSTOM",
      null,
    ]);
  });
});

describe("Save Layout As and Delete Layout (plan W06, W06.T5)", () => {
  it("writes nothing where main gave no presets, a save, a replace and a delete failing in words", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock();
    // No presets option, as `Dock` builds the dock where main could not read the profile's.
    const { controller } = await defaultDock(main.api);
    const helm = helmPreset();
    const changes: ReadonlyArray<PresetsChange> = [
      (presets) => ({ kind: "write", presets: [...presets, helm] }),
      (presets) => ({
        kind: "write",
        presets: presets.map((each) => (each.name === helm.name ? helm : each)),
      }),
      (presets) => ({ kind: "write", presets: presets.filter((each) => each.name !== helm.name) }),
    ];
    const outcomes = await Promise.all(
      changes.map((change) =>
        controller.writePresets(change, (presets) => main.api.writePresets(presets)),
      ),
    );

    expect([outcomes, main.presetWrites]).toEqual([
      changes.map(() => ({ kind: "failed", reason: "the profile's layouts could not be read" })),
      [],
    ]);
  });

  it("titles the layout with the name it is saved as, and keeps it while the arrangement holds", async () => {
    const main = fakeDock();
    const dock = await defaultDock(main.api);
    dock.controller.hide("list-test");
    await settled();
    const before = dock.controller.station.get();
    dock.controller.savedAs("SOLO", dock.controller.saved().dockview);
    dock.fixture.api.layout(900, 700);
    await settled();

    expect([
      before,
      dock.controller.station.get(),
      dock.controller.basePreset,
      main.saved.at(-1)?.activePreset,
    ]).toEqual(["CUSTOM", "SOLO", "SOLO", "SOLO"]);
  });

  it("saves the layout CUSTOM once its active preset is deleted, its name kept as the base", async () => {
    vi.useFakeTimers();
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const main = fakeDock();
    const helm = helmPreset();
    const { controller } = controlled(main.api, {}, [helm]);
    controller.restore(saved(helm.layout.dockview, "HELM"));
    await vi.advanceTimersByTimeAsync(0);
    controller.setPresets([]);
    await vi.advanceTimersByTimeAsync(SAVE_DEBOUNCE_MS);

    expect([main.saved.at(-1)?.activePreset, main.saved.at(-1)?.basePreset]).toEqual([
      null,
      "HELM",
    ]);
  });

  it("tells its watchers why a change failed, and logs nothing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock();
    const { controller } = await defaultDock(main.api);
    const told: DockOutcome[] = [];
    controller.watchOutcomes((outcome) => {
      told.push(outcome);
    });
    await reportedAfter(controller, main, { kind: "apply-preset", name: "GONE" });

    expect([told, warn.mock.calls]).toEqual([
      [{ text: "LAYOUT NOT APPLIED: no layout is named GONE", standing: "plain" }],
      [],
    ]);
  });
});

/** A layout file as main reads one (`readLayoutFile`): `HELM`'s arrangement, titled `CUSTOM`. */
function importedHelm(leftOut = 0): LayoutImport {
  return {
    kind: "imported",
    fileName: "helm.json",
    layout: {
      ...saved(helmPreset().layout.dockview, null),
      basePreset: "HELM",
    },
    leftOut,
  };
}

/** The dock's outcomes as it tells them, from now on. */
function heardOutcomes(controller: DockController): DockOutcome[] {
  const heard: DockOutcome[] = [];
  controller.watchOutcomes((outcome) => {
    heard.push(outcome);
  });
  return heard;
}

describe("Import Layout… and Export Layout… (plan W06, W06.T6)", () => {
  it("states the panels an import left out", async () => {
    const main = fakeDock({ importLayout: () => Promise.resolve(importedHelm(2)) });
    const { controller } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    await reportedAfter(controller, main, { kind: "import-layout" });

    expect(heard).toEqual([
      {
        text: "LAYOUT IMPORTED: helm.json, 2 panels not in this build left out",
        standing: "plain",
      },
    ]);
  });

  it("loads an imported layout titled CUSTOM on the file's preset, saying nothing of a clean one", async () => {
    const main = fakeDock({ importLayout: () => Promise.resolve(importedHelm()) });
    const { controller, fixture } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    const title = await reportedAfter(controller, main, { kind: "import-layout" });

    expect([title, controller.basePreset, columns(fixture.api), heard]).toEqual([
      "CUSTOM",
      "HELM",
      [["list-test"], ["test-pattern"]],
      [],
    ]);
  });

  it("states a file main refused, and changes nothing", async () => {
    const main = fakeDock({
      importLayout: () =>
        Promise.resolve({ kind: "refused", fileName: "helm.json", reason: "is not JSON" }),
    });
    const { controller } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "import-layout" });
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect([heard, controller.station.get()]).toEqual([
      [{ text: "LAYOUT NOT IMPORTED: helm.json is not JSON", standing: "plain" }],
      DEFAULT_PRESET,
    ]);
  });

  it("states the lock's refusal where the lock came while the dialog stood", async () => {
    const choosing: Array<(answer: LayoutImport) => void> = [];
    const main = fakeDock({
      importLayout: () =>
        new Promise<LayoutImport>((resolve) => {
          choosing.push(resolve);
        }),
    });
    const lock = createViewLock(false);
    const { controller } = await lockedDock(lock, main.api);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "import-layout" });
    lock.set(true);
    await vi.waitFor(() => {
      expect(choosing).toHaveLength(1);
    });
    choosing[0]?.(importedHelm());
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect([heard, controller.station.get()]).toEqual([
      [{ text: VIEW_LOCKED_REFUSAL, standing: "plain", spoken: VIEW_LOCKED_REFUSAL_SPOKEN }],
      DEFAULT_PRESET,
    ]);
  });

  it("states the lock's refusal of a preset the lock stopped as it waited", async () => {
    const lock = createViewLock(false);
    const main = fakeDock();
    const { controller } = await lockedDock(lock, main.api);
    controller.setPresets([helmPreset()]);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "apply-preset", name: "HELM" });
    // The change starts at its turn, a microtask on: the lock comes first.
    lock.set(true);
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect(heard).toEqual([
      { text: VIEW_LOCKED_REFUSAL, standing: "plain", spoken: VIEW_LOCKED_REFUSAL_SPOKEN },
    ]);
  });

  it("states an import main refused, plain", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock({ importLayout: () => Promise.reject(new Error("refused")) });
    const { controller } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "import-layout" });
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect(heard).toEqual([
      { text: "LAYOUT NOT IMPORTED: the file could not be read", standing: "plain" },
    ]);
  });

  it("states an export main refused as a fault", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const main = fakeDock({ exportLayout: () => Promise.reject(new Error("refused")) });
    const { controller } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "export-layout" });
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect(heard).toEqual([
      { text: "LAYOUT NOT EXPORTED: the layout could not be written", standing: "fault" },
    ]);
  });

  it("exports the layout as it stands, stating the file written", async () => {
    const main = fakeDock({
      exportLayout: () => Promise.resolve({ kind: "exported", fileName: "default.json" }),
    });
    const { controller } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "export-layout" });
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect([heard, main.exported]).toEqual([
      [{ text: "LAYOUT EXPORTED: default.json", standing: "plain" }],
      [controller.saved()],
    ]);
  });

  it("states an export that failed as a fault", async () => {
    const main = fakeDock({
      exportLayout: () =>
        Promise.resolve({
          kind: "failed",
          reason: "helm.json could not be written: access denied",
        }),
    });
    const { controller } = await defaultDock(main.api);
    const heard = heardOutcomes(controller);
    controller.run({ kind: "export-layout" });
    await vi.waitFor(() => {
      expect(heard).toHaveLength(1);
    });

    expect(heard).toEqual([
      {
        text: "LAYOUT NOT EXPORTED: helm.json could not be written: access denied",
        standing: "fault",
      },
    ]);
  });

  it("exports under the lock, and refuses an import", async () => {
    let imports = 0;
    const main = fakeDock({
      importLayout: () => {
        imports += 1;
        return Promise.resolve({ kind: "canceled" });
      },
    });
    const { controller } = await lockedDock(createViewLock(true), main.api);
    controller.run({ kind: "export-layout" });
    controller.run({ kind: "import-layout" });
    await settled();

    expect([main.exported.length, imports]).toEqual([1, 0]);
  });
});

/** Sets every dock document's rem, as the interface scale does, until the test ends. */
function atRem(px: number, ...documents: ReadonlyArray<Document>): void {
  for (const each of [document, ...documents]) {
    each.documentElement.style.fontSize = `${String(px)}px`;
  }
  onTestFinished(() => {
    for (const each of [document, ...documents]) {
      each.documentElement.style.removeProperty("font-size");
    }
  });
}

/** The lengths of `grid`'s root's children, px: the main grid's columns, left to right. */
function lengthsOf(grid: DockviewLayoutJson["grid"]): ReadonlyArray<number> {
  return grid.root.data.map((node) => Math.round(node.size));
}

/** The lengths across the first popout's grid, px, or none where it holds one group. */
function popoutLengths(layout: DockviewLayoutJson): ReadonlyArray<number> {
  const popout = layout.popoutGroups?.[0];
  return popout !== undefined && "grid" in popout ? lengthsOf(popout.grid) : [];
}

/** A group of `panel` alone, `size` px across its parent. */
function leafOf(panel: PanelInstanceId, size: number): DockviewNodeJson {
  return { type: "leaf", data: { id: `group-${panel}`, views: [panel], activeView: panel }, size };
}

/**
 * A layout of `TEST PATTERN`, then a column of two rows of two copies of `LIST TEST` each, then
 * `TEST PATTERN 2`: a split of three whose middle holds no group directly.
 */
function besideRows(): DockviewLayoutJson {
  const ids: ReadonlyArray<PanelInstanceId> = [
    "test-pattern",
    "list-test",
    "list-test:2",
    "list-test:3",
    "list-test:4",
    "test-pattern:2",
  ];
  return {
    grid: {
      root: {
        type: "branch",
        data: [
          leafOf("test-pattern", 400),
          {
            type: "branch",
            data: [
              {
                type: "branch",
                data: [leafOf("list-test", 200), leafOf("list-test:2", 200)],
                size: 400,
              },
              {
                type: "branch",
                data: [leafOf("list-test:3", 200), leafOf("list-test:4", 200)],
                size: 400,
              },
            ],
            size: 400,
          },
          leafOf("test-pattern:2", 400),
        ],
        size: 800,
      },
      width: 1200,
      height: 800,
      orientation: "HORIZONTAL",
    },
    panels: Object.fromEntries(
      ids.map((id) => [id, { id, contentComponent: id.split(":")[0] ?? id, title: id }]),
    ),
  };
}

/** A dock on the default layout with a copy of `TEST PATTERN` to the right of `LIST TEST`. */
async function threeColumns(): Promise<ReturnType<typeof controlled>> {
  const dock = await defaultDock();
  dock.fixture.api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    position: { referencePanel: "list-test", direction: "right" },
  });
  await settled();
  return dock;
}

describe("the keyboard's resize (plan W07, W07.T6)", () => {
  // At 20 px to the rem, the step is 40 px.
  it("moves the edge between two groups by a step", async () => {
    atRem(20);
    const { controller, fixture } = await defaultDock();
    const { api } = fixture;
    const before = lengthsOf(keptLayout(api.toJSON()).grid);
    controller.run({
      kind: "resize-group",
      group: panelOf(api, "test-pattern").group.id,
      direction: "right",
    });

    expect([before, lengthsOf(keptLayout(api.toJSON()).grid)]).toEqual([
      [600, 600],
      [640, 560],
    ]);
  });

  it("leaves a third group as it was", async () => {
    atRem(20);
    const { controller, fixture } = await threeColumns();
    const { api } = fixture;
    const third = lengthsOf(keptLayout(api.toJSON()).grid)[2];
    controller.run({
      kind: "resize-group",
      group: panelOf(api, "test-pattern").group.id,
      direction: "right",
    });

    expect(lengthsOf(keptLayout(api.toJSON()).grid)[2]).toBe(third);
  });

  it("moves it by one step where the giver is the split's last", async () => {
    atRem(20);
    const { controller, fixture } = await threeColumns();
    const { api } = fixture;
    const [first = 0, second = 0, last = 0] = lengthsOf(keptLayout(api.toJSON()).grid);
    controller.run({
      kind: "resize-group",
      group: panelOf(api, "test-pattern:2").group.id,
      direction: "right",
    });

    expect(lengthsOf(keptLayout(api.toJSON()).grid)).toEqual([first, second + 40, last - 40]);
  });

  it("resizes a popout's group and saves", async () => {
    const { opened } = popoutWindows();
    const main = fakeDock();
    const { controller, fixture } = await defaultDock(main.api);
    const { api } = fixture;
    // LIST TEST's popout, split with TEST PATTERN 2's group to its right.
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "right",
    });
    await settled();
    atRem(20, popout.second.document);
    controller.flush();
    const [left = 0, right = 0] = popoutLengths(keptLayout(api.toJSON()));
    const before = main.saved.length;
    vi.useFakeTimers();
    // LIST TEST narrows: TEST PATTERN 2's group, at 512 px, has but 32 px above its minimum.
    controller.run({
      kind: "resize-group",
      group: panelOf(api, "list-test").group.id,
      direction: "left",
    });
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);

    expect(main.saved.slice(before).map((layout) => popoutLengths(layout.dockview))).toEqual([
      [left - 40, right + 40],
    ]);
  });

  it("turns the station title CUSTOM", async () => {
    atRem(20);
    const { controller, fixture } = await defaultDock();
    const before = controller.station.get();
    controller.run({
      kind: "resize-group",
      group: panelOf(fixture.api, "test-pattern").group.id,
      direction: "right",
    });

    expect([before, controller.station.get()]).toEqual([DEFAULT_PRESET, "CUSTOM"]);
  });

  it("moves nothing where its neighbour holds no group directly, in a split of three", async () => {
    atRem(10);
    const fixture = dockFixture();
    const controller = new DockController(fixture.api, {
      developmentBuild: true,
      remPx: () => 10,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
    });
    onTestFinished(() => {
      controller.dispose();
    });
    // TEST PATTERN, a column of two rows of LIST TEST's copies, then TEST PATTERN 2.
    controller.restore(saved(besideRows()));
    await settled();
    const before = lengthsOf(keptLayout(fixture.api.toJSON()).grid);
    controller.run({
      kind: "resize-group",
      group: panelOf(fixture.api, "test-pattern").group.id,
      direction: "right",
    });

    expect(lengthsOf(keptLayout(fixture.api.toJSON()).grid)).toEqual(before);
  });

  it("drops a resize-group while locked", async () => {
    const { controller, api } = await lockedDock(createViewLock(true));
    controller.run({
      kind: "resize-group",
      group: panelOf(api, "test-pattern").group.id,
      direction: "right",
    });

    expect(lengthsOf(keptLayout(api.toJSON()).grid)).toEqual([600, 600]);
  });
});

describe("a splitter dragged by the pointer (plan W03, W03.T6)", () => {
  /**
   * The default dock, saving to `main`, with LIST TEST's popout split, TEST PATTERN 2's group to
   * its right: the popout's document a dock document, as the dock's watch of popouts makes it, the
   * drags watched until the test ends, and every change saved; with a pointer in the popout.
   */
  async function splitPopout(main: ReturnType<typeof fakeDock>): Promise<{
    readonly api: DockviewApi;
    readonly controller: DockController;
    readonly popout: OpenedPopout;
    readonly stop: () => void;
    readonly user: UserEvent;
  }> {
    const { opened } = popoutWindows();
    const { controller, fixture } = await defaultDock(main.api);
    const { api } = fixture;
    const popout = await poppedOut(api, panelOf(api, "list-test"), opened);
    controller.newCopy("test-pattern");
    panelOf(api, "test-pattern:2").api.moveTo({
      group: panelOf(api, "list-test").group,
      position: "right",
    });
    await settled();
    onTestFinished(openDockDocument(popout.second.document));
    const stop = controller.watchSashes();
    onTestFinished(stop);
    controller.flush();
    // No delay between its steps, so that it takes no fake timer of its own.
    const user = userEvent.setup({ document: popout.second.document, delay: null });
    return { api, controller, popout, stop, user };
  }

  // The tests' fake timers advance with the clock, so that the turn of the timers Testing Library
  // waits for after each step of the pointer comes.

  /** Narrows LIST TEST's group 40 px, as a drag of the popout's splitter does. */
  function narrowed(api: DockviewApi): void {
    const group = panelOf(api, "list-test").group;
    group.api.setSize({ width: group.api.width - 40 });
  }

  it("saves the popout's grid as the drag ends", async () => {
    const main = fakeDock();
    const { api, popout, user } = await splitPopout(main);
    const [left = 0, right = 0] = popoutLengths(keptLayout(api.toJSON()));
    const before = main.saved.length;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await draggedSplitter(user, popout.second.document, () => {
      narrowed(api);
    });
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);

    expect(main.saved.slice(before).map((layout) => popoutLengths(layout.dockview))).toEqual([
      [left - 40, right + 40],
    ]);
  });

  it("turns the station title CUSTOM as the drag ends", async () => {
    const { api, controller, popout, user } = await splitPopout(fakeDock());
    controller.savedAs("SPLIT", controller.saved().dockview);
    const before = controller.station.get();
    await draggedSplitter(user, popout.second.document, () => {
      narrowed(api);
    });

    expect([before, controller.station.get()]).toEqual(["SPLIT", "CUSTOM"]);
  });

  it("takes no drag once its watch ends", async () => {
    const main = fakeDock();
    const { api, popout, stop, user } = await splitPopout(main);
    stop();
    const before = main.saved.length;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await draggedSplitter(user, popout.second.document, () => {
      narrowed(api);
    });
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);

    expect(main.saved.length - before).toBe(0);
  });

  it("ends the drag at the pointer's cancel, as Dockview's does", async () => {
    const main = fakeDock();
    const { api, popout, user } = await splitPopout(main);
    const [left = 0, right = 0] = popoutLengths(keptLayout(api.toJSON()));
    const before = main.saved.length;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await user.pointer({ keys: "[MouseLeft>]", target: splitterIn(popout.second.document) });
    narrowed(api);
    // user-event has no cancel; the system sends one, as when a touch turns into a gesture.
    popout.second.document.dispatchEvent(
      new popout.second.window.PointerEvent("pointercancel", { bubbles: true }),
    );
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);

    expect(main.saved.slice(before).map((layout) => popoutLengths(layout.dockview))).toEqual([
      [left - 40, right + 40],
    ]);
  });

  it("takes a press off the splitter as no drag", async () => {
    const main = fakeDock();
    const { api, user } = await splitPopout(main);
    const before = main.saved.length;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await user.pointer({ keys: "[MouseLeft>]", target: panelOf(api, "list-test").group.element });
    narrowed(api);
    await user.pointer({ keys: "[/MouseLeft]" });
    vi.advanceTimersByTime(SAVE_DEBOUNCE_MS);

    expect(main.saved.length - before).toBe(0);
  });
});

describe("Save Layout As… while popouts open (W06.T5's validation)", () => {
  it("reads the layout to save once the popouts still opening stand", async () => {
    const { controller, fixture } = await defaultDock();
    const opened: Array<() => void> = [];
    const opening = new Promise<void>((resolve) => {
      opened.push(resolve);
    });
    Object.defineProperty(fixture.api, "popoutRestorationPromise", { get: () => opening });
    const read = controller.savedOnceOpen();
    // A popout's group lands in the layout while the read waits, as a restored one does.
    controller.hide("list-test");
    opened[0]?.();

    expect(Object.keys((await read).hiddenPlaces)).toEqual(["list-test"]);
  });
});
