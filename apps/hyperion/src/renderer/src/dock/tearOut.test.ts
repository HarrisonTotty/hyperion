import { within } from "@testing-library/react";
import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";
import { describe, expect, it, vi } from "vitest";

import type { DockApi, TearOutAnswer } from "../../../preload/api";
import { dockFixture } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { nthPopout, type OpenedPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { fixedValue } from "./panelHost";
import { PANEL_DRAG_TYPE, watchTearOut } from "./tearOut";
import { createViewLock } from "./viewLock";

/** The lock of a dock never locked, as most of these drags are watched under. */
const UNLOCKED = fixedValue(false);

/** A drag's `dataTransfer` as Dockview and the watch reach it, which jsdom doesn't give. */
interface FakeTransfer {
  readonly types: string[];
  readonly items: { readonly length: number };
  effectAllowed: string;
  dropEffect: string;
  setData(type: string, data: string): void;
  setDragImage(): void;
}

function fakeTransfer(dropEffect = "none"): FakeTransfer {
  const types: string[] = [];
  return {
    types,
    items: {
      get length() {
        return types.length;
      },
    },
    effectAllowed: "uninitialized",
    dropEffect,
    setData: (type) => {
      if (!types.includes(type)) {
        types.push(type);
      }
    },
    setDragImage: () => {},
  };
}

/**
 * Fires `type` at `element` as a drag event of `element`'s own window's realm, with `transfer` and
 * the cursor at `at`, CSS px in that window.
 */
function fireDrag(
  element: Element,
  type: "dragstart" | "dragend",
  transfer: FakeTransfer,
  at: { readonly x: number; readonly y: number } = { x: 0, y: 0 },
): void {
  const realm = element.ownerDocument.defaultView;
  if (realm === null) {
    throw new Error("the element stands in no window");
  }
  const event = new realm.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperties(event, {
    dataTransfer: { value: transfer },
    clientX: { value: at.x },
    clientY: { value: at.y },
  });
  element.dispatchEvent(event);
}

/** `selector`'s element in `root`, which must stand there. */
function elementIn(root: Element, selector: string): Element {
  const found = root.querySelector(selector);
  if (found === null) {
    throw new Error(`no ${selector} in the group`);
  }
  return found;
}

/**
 * The tab named `name` in `root`, Dockview's drag source for its panel: the dock's element, or a
 * popout's group, never the whole body, where Dockview leaves its drag ghost, a copy of the tab,
 * until a timer the test doesn't run.
 */
function tabNamed(name: string, root: HTMLElement): HTMLElement {
  return within(root).getByRole("tab", { name });
}

/** The empty part of `group`'s header, Dockview's drag source for the whole group. */
function headerOf(group: DockviewGroupPanel): Element {
  return elementIn(group.element, ".dv-void-container");
}

/** Drags `source` from `at` and lets it go with `dropEffect`, as the user would. */
function dragAndDrop(
  source: Element,
  dropEffect: string,
  at: { readonly x: number; readonly y: number } = { x: 50, y: 32 },
): FakeTransfer {
  const transfer = fakeTransfer(dropEffect);
  fireDrag(source, "dragstart", transfer, at);
  fireDrag(source, "dragend", transfer, at);
  return transfer;
}

/** Four panels: `a` and `b` two tabs of one group, `c` and `d` two tabs of a group to their right. */
function fourPanels(): {
  readonly api: DockviewApi;
  /** The element the dock stands in. */
  readonly element: HTMLElement;
  readonly a: IDockviewPanel;
  readonly b: IDockviewPanel;
  readonly c: IDockviewPanel;
  readonly d: IDockviewPanel;
} {
  const { api, element } = dockFixture();
  const a = api.addPanel({ id: "test-pattern", component: "test-pattern" });
  const b = api.addPanel({
    id: "list-test",
    component: "list-test",
    position: { referencePanel: a },
  });
  const c = api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    position: { referencePanel: a, direction: "right" },
  });
  const d = api.addPanel({
    id: "list-test:2",
    component: "list-test",
    position: { referencePanel: c },
  });
  return { api, element, a, b, c, d };
}

/** The box main answers with outside every window. */
const OUTSIDE: TearOutAnswer = {
  kind: "outside",
  box: { left: 900, top: 400, width: 300, height: 200 },
};

/** An answer of main's the test gives when it chooses. */
function deferred(): {
  readonly promise: Promise<TearOutAnswer>;
  readonly resolve: (answer: TearOutAnswer) => void;
} {
  const settle: Array<(answer: TearOutAnswer) => void> = [];
  const promise = new Promise<TearOutAnswer>((resolve) => {
    settle.push(resolve);
  });
  return {
    promise,
    resolve: (answer) => {
      for (const each of settle) {
        each(answer);
      }
    },
  };
}

/** Waits for the `index`th popout's window to open, and fires its `load`. */
async function openedAt(opened: ReadonlyArray<OpenedPopout>, index: number): Promise<OpenedPopout> {
  await vi.waitFor(() => {
    expect(opened.length).toBeGreaterThan(index);
  });
  const popout = nthPopout(opened, index);
  popout.second.window.dispatchEvent(new Event("load"));
  return popout;
}

describe("the tear-out", () => {
  it("sets only the private type on a dragged tab or group", () => {
    const { api, element, c } = fourPanels();
    watchTearOut(api, null, UNLOCKED);
    const tab = fakeTransfer();
    fireDrag(tabNamed("test-pattern", element), "dragstart", tab);
    const header = fakeTransfer();
    fireDrag(headerOf(c.group), "dragstart", header);

    expect([tab.types, header.types]).toEqual([[PANEL_DRAG_TYPE], [PANEL_DRAG_TYPE]]);
  });

  it("asks main where a drag nothing took ended", () => {
    const { api, element, a } = fourPanels();
    const dock = fakeDock();
    watchTearOut(api, dock.api, UNLOCKED);
    vi.spyOn(a.group.element, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 10, y: 20, width: 300, height: 200 }),
    );
    dragAndDrop(tabNamed("test-pattern", element), "none", { x: 50, y: 32 });

    expect(dock.tearOuts).toEqual([
      { sizePx: { width: 300, height: 200 }, grabPx: { x: 40, y: 12 } },
    ]);
  });

  it("does nothing for a drag something took", () => {
    const { api, element, c } = fourPanels();
    const dock = fakeDock({ tearOut: OUTSIDE });
    watchTearOut(api, dock.api, UNLOCKED);
    dragAndDrop(tabNamed("test-pattern", element), "move");
    dragAndDrop(headerOf(c.group), "copy");

    expect(dock.tearOuts).toEqual([]);
  });

  it("pops out the panel for a tab and the group for a header", async () => {
    const { opened } = popoutWindows();
    const { api, element, a, b, c, d } = fourPanels();
    watchTearOut(api, fakeDock({ tearOut: OUTSIDE }).api, UNLOCKED);

    dragAndDrop(tabNamed("test-pattern", element), "none");
    await openedAt(opened, 0);
    await vi.waitFor(() => {
      expect(a.group.api.location.type).toBe("popout");
    });
    dragAndDrop(headerOf(c.group), "none");
    await openedAt(opened, 1);
    await vi.waitFor(() => {
      expect(c.group.api.location.type).toBe("popout");
    });

    expect([
      opened.map(({ features }) => features),
      [b.group.api.location.type, a.group === b.group],
      [d.group.api.location.type, c.group === d.group],
    ]).toEqual([
      ["top=400,left=900,width=300,height=200", "top=400,left=900,width=300,height=200"],
      ["grid", false],
      ["popout", true],
    ]);
  });

  it("does nothing when main answers inside", async () => {
    const { opened } = popoutWindows();
    const { api, element, a } = fourPanels();
    const answered = Promise.resolve<TearOutAnswer>({ kind: "inside" });
    const tearOut = vi.fn<DockApi["tearOut"]>(() => answered);
    watchTearOut(api, { tearOut }, UNLOCKED);
    dragAndDrop(tabNamed("test-pattern", element), "none");
    // The watch awaited this answer before the test did, so it has acted on it by now.
    await answered;

    expect([tearOut.mock.calls.length, opened.length, a.group.api.location.type]).toEqual([
      1,
      0,
      "grid",
    ]);
  });

  it("asks nothing for a drop after the watch has ended", () => {
    const { api, element } = fourPanels();
    const dock = fakeDock({ tearOut: OUTSIDE });
    const stop = watchTearOut(api, dock.api, UNLOCKED);
    const tab = tabNamed("test-pattern", element);
    const transfer = fakeTransfer();
    fireDrag(tab, "dragstart", transfer);
    stop();
    fireDrag(tab, "dragend", transfer);

    expect(dock.tearOuts).toEqual([]);
  });

  it("pops nothing out for an answer that comes after the watch has ended", async () => {
    const { opened } = popoutWindows();
    const { api, element, a } = fourPanels();
    const answer = deferred();
    const stop = watchTearOut(api, { tearOut: () => answer.promise }, UNLOCKED);
    dragAndDrop(tabNamed("test-pattern", element), "none");
    stop();
    answer.resolve(OUTSIDE);
    // The watch awaited this answer before the test did, so it has acted on it by now.
    await answer.promise;

    expect([opened.length, a.group.api.location.type]).toEqual([0, "grid"]);
  });

  it("pops nothing out for a panel that went while main answered", async () => {
    const { opened } = popoutWindows();
    const { api, element, a } = fourPanels();
    const answer = deferred();
    watchTearOut(api, { tearOut: () => answer.promise }, UNLOCKED);
    dragAndDrop(tabNamed("test-pattern", element), "none");
    api.removePanel(a);
    answer.resolve(OUTSIDE);
    await answer.promise;

    expect([opened.length, api.getPanel("test-pattern")]).toEqual([0, undefined]);
  });

  it("tears nothing out of a popout the tab holds alone", async () => {
    const { opened } = popoutWindows();
    const { api, a } = fourPanels();
    // `a` alone into a popout, which it then is all of.
    await poppedOut(api, a, opened);
    const answer = deferred();
    const tearOut = vi.fn<DockApi["tearOut"]>(() => answer.promise);
    watchTearOut(api, { tearOut }, UNLOCKED);
    dragAndDrop(tabNamed("test-pattern", a.group.element), "none");
    answer.resolve(OUTSIDE);
    await answer.promise;

    expect([tearOut.mock.calls.length, opened.length, a.group.api.location.type]).toEqual([
      1,
      1,
      "popout",
    ]);
  });

  it("reads a drag from another window's realm", async () => {
    const { opened } = popoutWindows();
    const { api, a, b } = fourPanels();
    const dock = fakeDock({ tearOut: OUTSIDE });
    // `a` and `b` into a popout, a realm of its own, before the watch starts.
    await poppedOut(api, a.group, opened);
    watchTearOut(api, dock.api, UNLOCKED);
    const tab = tabNamed("test-pattern", a.group.element);
    const transfer = dragAndDrop(tab, "none");
    await openedAt(opened, 1);
    await vi.waitFor(() => {
      expect(a.group).not.toBe(b.group);
    });

    expect([
      tab.ownerDocument === document,
      transfer.types,
      dock.tearOuts.length,
      a.group.api.location.type,
    ]).toEqual([false, [PANEL_DRAG_TYPE], 1, "popout"]);
  });

  it("pops nothing out while locked", () => {
    const { api, element } = fourPanels();
    const dock = fakeDock({ tearOut: OUTSIDE });
    watchTearOut(api, dock.api, createViewLock(true));
    dragAndDrop(tabNamed("test-pattern", element), "none");

    // Main, never asked, gives no box to pop out at.
    expect(dock.tearOuts).toEqual([]);
  });

  it("pops nothing out where the lock came while main answered", async () => {
    const { opened } = popoutWindows();
    const { api, element } = fourPanels();
    const answer = deferred();
    const lock = createViewLock(false);
    watchTearOut(api, { tearOut: () => answer.promise }, lock);
    dragAndDrop(tabNamed("test-pattern", element), "none");
    lock.set(true);
    answer.resolve(OUTSIDE);
    await answer.promise;
    await Promise.resolve();

    expect(opened).toHaveLength(0);
  });
});
