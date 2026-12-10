import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { describe, expect, it, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { secondWindow, type TestWindow } from "../test/secondWindow";
import { DockController } from "./dockController";
import { createPanelHost, fixedValue, type HostWindow } from "./panelHost";
import { PanelStates } from "./panelState";
import { dockBack, popOut, watchPopouts } from "./popouts";

/** A window Dockview opened, as the stubbed `window.open` gave it. */
interface OpenedPopout {
  readonly url: string;
  readonly name: string;
  readonly features: string;
  readonly second: TestWindow;
  /** How many times the dock closed it, as its close button would. */
  readonly closes: () => number;
}

/**
 * Stubs `window.open` to answer with a second window, named as Dockview asks, as main's handler
 * would; a close of one runs its `beforeunload`, as a real window's does.
 */
function popoutWindows(): { readonly opened: OpenedPopout[] } {
  const opened: OpenedPopout[] = [];
  vi.stubGlobal("open", (url: string, name: string, features: string) => {
    const second = secondWindow();
    second.window.name = name;
    let closes = 0;
    Object.defineProperty(second.window, "close", {
      configurable: true,
      value: () => {
        closes += 1;
        second.window.dispatchEvent(new Event("beforeunload"));
      },
    });
    opened.push({ url, name, features, second, closes: () => closes });
    return second.window;
  });
  return { opened };
}

/** The window Dockview opened `index`th, which must have been opened. */
function nth(opened: ReadonlyArray<OpenedPopout>, index: number): OpenedPopout {
  const popout = opened[index];
  if (popout === undefined) {
    throw new Error(`no popout window ${String(index)} was opened`);
  }
  return popout;
}

/** Pops `item` out and lets its window load, as a real one does once it is shown. */
async function poppedOut(
  api: DockviewApi,
  item: IDockviewPanel | DockviewGroupPanel,
  opened: ReadonlyArray<OpenedPopout>,
): Promise<OpenedPopout> {
  const done = popOut(api, item);
  const popout = nth(opened, opened.length - 1);
  popout.second.window.dispatchEvent(new Event("load"));
  expect(await done).toBe(true);
  return popout;
}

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
    api.fromJSON(restored);
    // Dockview opens a restored popout on a timer of its own.
    await vi.waitFor(() => {
      expect(opened).toHaveLength(2);
    });
    const window = nth(opened, 1);
    window.second.window.dispatchEvent(new Event("load"));
    await vi.waitFor(() => {
      expect(api.getPopouts()).toHaveLength(1);
    });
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
});
