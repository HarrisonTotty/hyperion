import { act, within } from "@testing-library/react";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { focusIn, nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { DockController } from "./dockController";
import { addDockDocumentSetup } from "./dockDocuments";
import { focusTab } from "./dockKeys";
import { createPanelHost, fixedValue, type HostWindow } from "./panelHost";
import { PanelStateKey, PanelStates } from "./panelState";
import {
  dockBack,
  notPoppedOut,
  popOut,
  popoutReports,
  watchPopoutFailures,
  watchPopouts,
} from "./popouts";

/** A dock of two panels, `TEST PATTERN` as `a` and `LIST TEST` as `b`, two tabs of one group. */
function twoTabs(): {
  readonly api: DockviewApi;
  readonly a: IDockviewPanel;
  readonly b: IDockviewPanel;
} {
  const { api } = dockFixture();
  const a = api.addPanel({ id: "test-pattern", component: "test-pattern" });
  const b = api.addPanel({
    id: "list-test",
    component: "list-test",
    position: { referencePanel: a },
  });
  return { api, a, b };
}

/**
 * The panels of the rightmost group of Dockview's saved grid, `node` a node of it: each branch's
 * last child, down to a leaf.
 */
function rightmostViews(node: unknown): unknown {
  if (typeof node !== "object" || node === null) {
    return null;
  }
  const type: unknown = Reflect.get(node, "type");
  const data: unknown = Reflect.get(node, "data");
  if (type === "branch" && Array.isArray(data)) {
    return rightmostViews(data.at(-1));
  }
  return type === "leaf" && typeof data === "object" && data !== null
    ? Reflect.get(data, "views")
    : null;
}

/** The location of `panel`'s group, `grid` or `popout`. */
function whereIs(panel: IDockviewPanel): string {
  return panel.group.api.location.type;
}

describe("Pop Out and Dock Back", () => {
  it("pops a panel out at its own window's box", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    vi.stubGlobal("screenX", 100);
    vi.stubGlobal("screenY", 50);
    vi.spyOn(a.group.element, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 10, y: 20, width: 300, height: 200 }),
    );
    // The whole group, both tabs, into one popout, at the opener's box for it.
    const first = await poppedOut(api, a.group, opened);
    const popoutGroup = a.group;
    Object.defineProperty(first.second.window, "screenX", { configurable: true, value: 400 });
    Object.defineProperty(first.second.window, "screenY", { configurable: true, value: 300 });
    vi.spyOn(popoutGroup.element, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 0, y: 0, width: 640, height: 480 }),
    );
    // One tab of the two, from the popout, at its box in the popout's own window.
    await poppedOut(api, a, opened);

    expect(opened.map(({ url, features }) => [url, features])).toEqual([
      ["/popout.html", "top=70,left=110,width=300,height=200"],
      ["/popout.html", "top=300,left=400,width=640,height=480"],
    ]);
  });

  it("takes a panel's host into a popout and back", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    const host = createPanelHost(a.api, { locked: fixedValue(false) });
    const seen: Array<HostWindow["kind"]> = [];
    const stop = host.window.watch(() => {
      seen.push(host.window.get().kind);
    });
    const popout = await poppedOut(api, a, opened);
    const inPopout = host.window.get();
    dockBack(api, a);
    stop();

    expect([
      inPopout.window === popout.second.window,
      inPopout.document === popout.second.document,
      host.window.get().window === window,
      seen,
    ]).toEqual([true, true, true, ["popout", "main"]]);
  });

  it("docks a whole popout back by closing its window", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = twoTabs();
    const popout = await poppedOut(api, a, opened);
    const before = whereIs(a);
    dockBack(api, a);

    // The dock's close, then Dockview's own as it lets the window go: every close is idempotent.
    expect([
      before,
      popout.closes() > 0,
      whereIs(a),
      a.group === b.group,
      api.getPopouts(),
    ]).toEqual(["popout", true, "grid", true, []]);
  });

  it("docks one tab of several to the right of the main grid", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = twoTabs();
    const c = api.addPanel({ id: "c", component: "c", position: { direction: "left" } });
    const popout = await poppedOut(api, a.group, opened);
    dockBack(api, a);

    expect([
      popout.closes(),
      whereIs(a),
      whereIs(b),
      whereIs(c),
      rightmostViews(api.toJSON().grid.root),
    ]).toEqual([0, "grid", "popout", "grid", ["test-pattern"]]);
  });

  it("docks one group of a split popout to the right of the main grid", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = twoTabs();
    const popout = await poppedOut(api, a.group, opened);
    // Split inside the popout: LIST TEST to the right of TEST PATTERN, in a group of its own.
    b.api.moveTo({ group: a.group, position: "right" });
    const split = api.groups.filter((group) => group.api.location.type === "popout").length;
    dockBack(api, b.group);

    expect([
      split,
      popout.closes(),
      whereIs(a),
      whereIs(b),
      rightmostViews(api.toJSON().grid.root),
    ]).toEqual([2, 0, "popout", "grid", ["list-test"]]);
  });

  it("asks main to close a window Dockview lets go", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    const dock = fakeDock();
    const stop = watchPopouts(api, dock.api);
    const popout = await poppedOut(api, a, opened);
    // The window's own close button: its page's beforeunload, which Dockview listens to.
    popout.second.window.dispatchEvent(new Event("beforeunload"));
    stop();

    expect([dock.closed, whereIs(a)]).toEqual([[popout.name], "grid"]);
  });

  it("drops a closing window's GPU views before main closes it", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    const order: string[] = [];
    const closings: Window[] = [];
    const stop = watchPopouts(
      api,
      {
        closePopout: (name) => {
          order.push(`main closes ${name}`);
          return Promise.resolve();
        },
      },
      {
        closing: (window) => {
          closings.push(window);
          order.push("its views drop");
        },
      },
    );
    const popout = await poppedOut(api, a, opened);
    popout.second.window.dispatchEvent(new Event("beforeunload"));
    stop();

    expect([order, closings.map((window) => window === popout.second.window)]).toEqual([
      ["its views drop", `main closes ${popout.name}`],
      [true],
    ]);
  });

  it("logs a popout that could not open", async () => {
    const warned: unknown[][] = [];
    vi.spyOn(console, "warn").mockImplementation((...args: unknown[]) => {
      warned.push(args);
    });
    // A window main's handler denied: `window.open` answers `null`.
    vi.stubGlobal("open", () => null);
    const { api, a } = twoTabs();
    const stop = watchPopouts(api, null);
    const opened = await popOut(api, a);
    stop();

    expect([opened, whereIs(a), warned.map(([first]) => first)]).toEqual([
      false,
      "grid",
      expect.arrayContaining(["dock: a popout could not open (blocked)"]),
    ]);
  });

  it("tells the dock's watch of a pop out whose window did not open, by its words", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.stubGlobal("open", () => null);
    const { api, a, b } = twoTabs();
    const told: string[] = [];
    const stop = watchPopoutFailures(api, (item) => {
      told.push(notPoppedOut(item));
    });
    onTestFinished(stop);
    await popOut(api, a);
    await popOut(api, a.group);
    b.api.close();
    await popOut(api, a.group);

    expect(told).toEqual([
      "test-pattern NOT POPPED OUT: its window did not open",
      "GROUP list-test NOT POPPED OUT: its window did not open",
      "test-pattern NOT POPPED OUT: its window did not open",
    ]);
  });

  it("tells the dock's watch nothing of a pop out that opened, refused or let go", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = twoTabs();
    const told: unknown[] = [];
    const stop = watchPopoutFailures(api, (item) => {
      told.push(item);
    });
    await poppedOut(api, a, opened);
    // A group with no panels, which `canPopOut` refuses before any window is asked for.
    const refused = await popOut(api, api.addGroup());
    stop();
    vi.stubGlobal("open", () => null);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const letGo = await popOut(api, b);

    expect([refused, letGo, told]).toEqual([false, false, []]);
  });

  it("asks main to raise the popout of a panel it focuses", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const dock = fakeDock();
    const controller = new DockController(api, {
      developmentBuild: true,
      remPx: () => 16,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: dock.api,
    });
    controller.restore(controller.defaultSaved());
    const panel = api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    const popout = await poppedOut(api, panel, opened);
    controller.focus("test-pattern");
    controller.focus("list-test");
    controller.dispose();

    expect(dock.raised).toEqual([popout.name]);
  });

  it("names a restored popout by its window, not its group", async () => {
    const { opened } = popoutWindows();
    const first = twoTabs();
    await poppedOut(first.api, first.a, opened);
    // Saved, then restored with no grid reference group: Dockview opens it under a new group ID
    // while its group keeps the saved one (Design note 2).
    const saved = first.api.toJSON();
    const savedGroup = saved.popoutGroups?.[0]?.data?.id;
    const restored = {
      ...saved,
      popoutGroups: (saved.popoutGroups ?? []).map(
        ({ gridReferenceGroup: _dropped, ...rest }) => rest,
      ),
    };
    const { api } = dockFixture();
    const dock = fakeDock();
    const stop = watchPopouts(api, dock.api);
    const controller = new DockController(api, {
      developmentBuild: true,
      remPx: () => 16,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: dock.api,
    });
    // Dockview opens a restored popout on a timer of its own, which the test's clock runs.
    vi.useFakeTimers();
    api.fromJSON(restored);
    await vi.advanceTimersByTimeAsync(0);
    const window = nthPopout(opened, 1);
    window.second.window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    const group = api.getPanel("test-pattern")?.group;
    controller.focus("test-pattern");
    window.second.window.dispatchEvent(new Event("beforeunload"));
    stop();
    controller.dispose();

    expect([
      group?.id === savedGroup,
      window.name === `${api.id}-${savedGroup ?? ""}`,
      dock.raised,
      dock.closed,
    ]).toEqual([true, false, [window.name], [window.name]]);
  });

  it("refuses to pop out an empty group", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const empty = api.addGroup({ direction: "right" });

    expect([await popOut(api, empty), opened.length]).toEqual([false, 0]);
  });

  it("keeps a further copy's state as it pops out", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const states = new PanelStates();
    const controller = new DockController(api, {
      developmentBuild: true,
      remPx: () => 16,
      newGroupId: () => crypto.randomUUID(),
      states,
      bridge: null,
    });
    controller.restore(controller.defaultSaved());
    const marks = new PanelStateKey("marks", 0);
    const copy = controller.newCopy("test-pattern");
    const panel = copy === null ? undefined : api.getPanel(copy);
    if (copy === null || panel === undefined) {
      throw new Error("TEST PATTERN opens a further copy");
    }
    states.of(copy).write(marks, 7);
    await poppedOut(api, panel, opened);
    // Dockview tells its layout's changes a microtask late, which the controller reads.
    await Promise.resolve();

    expect([controller.isShown(copy), states.of(copy).read(marks)]).toEqual([true, 7]);
  });

  it("gives a popped-out first copy no hidden place", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const controller = new DockController(api, {
      developmentBuild: true,
      remPx: () => 16,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
    });
    controller.restore(controller.defaultSaved());
    const panel = api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout holds TEST PATTERN");
    }
    await poppedOut(api, panel, opened);
    await Promise.resolve();

    expect([controller.isShown("test-pattern"), [...controller.hiddenPlaces.keys()]]).toEqual([
      true,
      [],
    ]);
  });
});

/** A dock of three panels, `a`, `b` and `c`, the tabs of one group in that order. */
function threeTabs(): {
  readonly api: DockviewApi;
  readonly a: IDockviewPanel;
  readonly b: IDockviewPanel;
  readonly c: IDockviewPanel;
} {
  const { api, a, b } = twoTabs();
  const c = api.addPanel({ id: "c", component: "c", position: { referencePanel: a } });
  return { api, a, b, c };
}

// Chromium gives the focus of a tab leaving its page to nothing, as jsdom does, and the popout
// stays the focused window (plan W07, W07.T4, the third validation).
describe("Dock Back's focus in its popout", () => {
  it("gives it to the next tab as one tab of three docks back", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = threeTabs();
    const popout = await poppedOut(api, a.group, opened);
    act(() => {
      focusTab(b);
    });
    const before = focusIn(popout);
    act(() => {
      dockBack(api, b);
    });

    expect([before, whereIs(b), focusIn(popout)]).toEqual(["tab list-test", "grid", "tab c"]);
    expect(
      within(popout.second.document.body)
        .getByRole("tab", { name: "c" })
        .getAttribute("aria-selected"),
    ).toBe("true");
  });

  it("gives it to the tab before as the last of several docks back", async () => {
    const { opened } = popoutWindows();
    const { api, a, c } = threeTabs();
    const popout = await poppedOut(api, a.group, opened);
    act(() => {
      focusTab(c);
    });
    act(() => {
      dockBack(api, c);
    });

    expect(focusIn(popout)).toBe("tab list-test");
  });

  it("gives it to the next group's shown tab as a lone tab of a split popout docks back", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = twoTabs();
    const popout = await poppedOut(api, a.group, opened);
    // LIST TEST to the right of TEST PATTERN in the popout, each alone in its group.
    act(() => {
      b.api.moveTo({ group: a.group, position: "right" });
      focusTab(a);
    });
    act(() => {
      dockBack(api, a);
    });

    expect([whereIs(a), whereIs(b), focusIn(popout)]).toEqual(["grid", "popout", "tab list-test"]);
  });

  it("gives it to the group before's shown tab as a split popout's last group docks back", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = twoTabs();
    const popout = await poppedOut(api, a.group, opened);
    act(() => {
      b.api.moveTo({ group: a.group, position: "right" });
      focusTab(b);
    });
    act(() => {
      dockBack(api, b.group);
    });

    expect([whereIs(a), whereIs(b), focusIn(popout)]).toEqual([
      "popout",
      "grid",
      "tab test-pattern",
    ]);
  });

  it("leaves it where it stands on a tab that stays", async () => {
    const { opened } = popoutWindows();
    const { api, a, c } = threeTabs();
    const popout = await poppedOut(api, a.group, opened);
    act(() => {
      focusTab(c);
    });
    act(() => {
      dockBack(api, a);
    });

    expect([whereIs(a), focusIn(popout)]).toEqual(["grid", "tab c"]);
  });
});

describe("a popout's report (plan W03, W03.T6)", () => {
  it("reports a popout's minimum as its largest panel's at the current rem", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    // TEST PATTERN, 24 × 22 rem, and LIST TEST, 16 × 12, together in one popout, at 20 px a rem.
    const popout = await poppedOut(api, a.group, opened);

    expect(popoutReports(api, 20)).toEqual([
      { name: popout.name, minimumPx: { width: 480, height: 440 } },
    ]);
  });

  it("reports a restored popout once its window opens, and none once it closes", async () => {
    const { opened } = popoutWindows();
    const first = twoTabs();
    await poppedOut(first.api, first.a.group, opened);
    const saved = first.api.toJSON();
    const { api } = dockFixture();
    const dock = fakeDock();
    const controller = new DockController(api, {
      developmentBuild: true,
      remPx: () => 16,
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: dock.api,
    });
    // Dockview opens a restored popout on a timer of its own, with no change of structure.
    vi.useFakeTimers();
    api.fromJSON(saved);
    await vi.advanceTimersByTimeAsync(0);
    const restored = nthPopout(opened, 1);
    restored.second.window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    const open = dock.reports.at(-1)?.popouts;
    restored.second.window.dispatchEvent(new Event("beforeunload"));
    await vi.advanceTimersByTimeAsync(0);
    const closed = dock.reports.at(-1)?.popouts;
    controller.dispose();

    expect([open, closed]).toEqual([
      [{ name: restored.name, minimumPx: { width: 384, height: 352 } }],
      [],
    ]);
  });
});

/** A setup on every dock document until the test ends, recording the documents it starts and ends. */
function recordedSetup(): { readonly started: Document[]; readonly ended: Document[] } {
  const started: Document[] = [];
  const ended: Document[] = [];
  onTestFinished(
    addDockDocumentSetup((document) => {
      started.push(document);
      return () => {
        ended.push(document);
      };
    }),
  );
  return { started, ended };
}

describe("the popouts' dock documents (plan W03, W03.T3)", () => {
  it("opens a popout's document as a dock document once its window loads", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    onTestFinished(watchPopouts(api, null));
    const setup = recordedSetup();

    const popout = await poppedOut(api, a, opened);

    expect(setup.started).toEqual([popout.second.document]);
  });

  it("closes a popout's dock document as its group docks back", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    onTestFinished(watchPopouts(api, null));
    const setup = recordedSetup();
    const popout = await poppedOut(api, a, opened);

    dockBack(api, a);

    expect(setup.ended).toEqual([popout.second.document]);
  });

  it("closes the popouts' dock documents as the watch ends", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    const stop = watchPopouts(api, null);
    const setup = recordedSetup();
    const popout = await poppedOut(api, a, opened);

    stop();

    expect(setup.ended).toEqual([popout.second.document]);
  });

  it("opens the documents of the popouts standing as the watch starts", async () => {
    const { opened } = popoutWindows();
    const { api, a } = twoTabs();
    const setup = recordedSetup();
    const popout = await poppedOut(api, a, opened);

    onTestFinished(watchPopouts(api, null));

    expect(setup.started).toEqual([popout.second.document]);
  });
});
