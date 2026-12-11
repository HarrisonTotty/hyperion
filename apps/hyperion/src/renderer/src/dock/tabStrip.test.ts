import { createDockview } from "dockview-react";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { FIXTURE_SIZE_PX } from "../test/dockFixture";
import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { type FakeStripMeasure, fakeStripMeasure } from "../test/fakeStripMeasure";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { secondWindow } from "../test/secondWindow";
import { DOCK_OPTIONS } from "./dockOptions";
import { domStripMeasure, type TabStrips, watchTabStrips } from "./tabStrip";

/**
 * Dockview's vanilla dock in jsdom with the dock's own options, as `dockFixture`'s, each group's
 * header holding an action element (`.test-header-actions`), as W03's `DockHeaderActions` does.
 */
function dockWithActions(): DockviewApi {
  const element = document.createElement("div");
  document.body.append(element);
  const api = createDockview(element, {
    ...DOCK_OPTIONS,
    createComponent: () => ({
      element: document.createElement("div"),
      init: () => undefined,
    }),
    createRightHeaderActionComponent: () => {
      const actions = document.createElement("div");
      actions.className = "test-header-actions";
      return { element: actions, init: () => undefined, dispose: () => undefined };
    },
  });
  api.layout(FIXTURE_SIZE_PX.width, FIXTURE_SIZE_PX.height);
  onTestFinished(() => {
    api.dispose();
    element.remove();
  });
  return api;
}

/** The group a panel stands in. */
function groupOf(api: DockviewApi, panel: string): DockviewGroupPanel {
  const found = api.getPanel(panel)?.group;
  if (found === undefined) {
    throw new Error(`the dock shows ${panel}`);
  }
  return found;
}

/** A group's strip, its header row and its header's action element. */
function partsOf(group: DockviewGroupPanel): {
  readonly strip: HTMLElement;
  readonly header: HTMLElement;
  readonly actions: HTMLElement;
} {
  const strip = group.model.tabsListElement;
  const header = strip.closest<HTMLElement>(".dv-tabs-and-actions-container");
  const actions = header?.querySelector<HTMLElement>(".test-header-actions") ?? null;
  if (header === null || actions === null) {
    throw new Error("a group's strip stands in a header row with its actions");
  }
  return { strip, header, actions };
}

/** The tab of `panel` in `group`'s strip. */
function tabOf(group: DockviewGroupPanel, panel: string): HTMLElement {
  const tab = [...group.model.tabsListElement.querySelectorAll<HTMLElement>(".dv-tab")].find(
    (each) => group.model.getPanelForTab(each)?.id === panel,
  );
  if (tab === undefined) {
    throw new Error(`${group.id} holds a tab of ${panel}`);
  }
  return tab;
}

/** Watches the dock's strips through `measure` until the test ends, before the dock goes. */
function watched(api: DockviewApi, measure: FakeStripMeasure): TabStrips {
  const strips = watchTabStrips(api, measure);
  onTestFinished(() => {
    strips.dispose();
  });
  return strips;
}

/**
 * One group of tabs A, B and C, C shown, each `tabPx` wide, its header actions 80 px, its header
 * `headerPx`, watched.
 */
function threeTabs(
  tabPx = 100,
  headerPx = 380,
): {
  readonly group: DockviewGroupPanel;
  readonly measure: FakeStripMeasure;
  readonly strips: TabStrips;
} {
  const api = dockWithActions();
  for (const id of ["a", "b", "c"]) {
    api.addPanel({ id, component: "test-pattern", title: id.toUpperCase() });
  }
  const group = groupOf(api, "c");
  const measure = fakeStripMeasure();
  const strips = watched(api, measure);
  const { header, actions } = partsOf(group);
  for (const id of ["a", "b", "c"]) {
    measure.layOut(tabOf(group, id), tabPx);
  }
  measure.layOut(actions, 80);
  measure.layOut(header, headerPx);
  return { group, measure, strips };
}

describe("the tab strips' measure", () => {
  it("needs its tabs' widths and its header actions'", () => {
    const api = dockWithActions();
    for (const id of ["a", "b", "c"]) {
      api.addPanel({ id, component: "test-pattern", title: id.toUpperCase() });
    }
    const group = groupOf(api, "a");
    const measure = fakeStripMeasure();
    const strips = watched(api, measure);
    measure.layOut(tabOf(group, "a"), 100);
    measure.layOut(tabOf(group, "b"), 120);
    measure.layOut(tabOf(group, "c"), 90);
    measure.layOut(partsOf(group).actions, 80);

    expect(strips.needPx(group.id)).toBe(390);
  });

  it("reads a group overflowing only while its strip is wider than its room", () => {
    const { group, measure, strips } = threeTabs(100, 380);
    const { header } = partsOf(group);
    const seen = [strips.overflowing(group.id).get()];
    measure.layOut(header, 379);
    seen.push(strips.overflowing(group.id).get());
    measure.layOut(header, 380);
    seen.push(strips.overflowing(group.id).get());

    expect(seen).toEqual([false, true, false]);
  });

  it("reads it again when a tab, the strip or the header actions change size", () => {
    // Clipped: 360 px of tabs in 320 px of room; each step is heard only through what it changes.
    const { group, measure, strips } = threeTabs(120, 400);
    const { header, actions } = partsOf(group);
    const reading = (): [boolean, number] => [
      strips.overflowing(group.id).get(),
      strips.needPx(group.id),
    ];
    const seen = [reading()];
    // A tab widens; the strip, already at its room, keeps its size.
    measure.layOut(tabOf(group, "b"), 150);
    seen.push(reading());
    // The header widens past the tabs: the strip widens to them.
    measure.layOut(header, 600);
    seen.push(reading());
    // The actions widen into the room to spare: the strip keeps its size.
    measure.layOut(actions, 100);
    seen.push(reading());

    expect(seen).toEqual([
      [true, 440],
      [true, 470],
      [false, 470],
      [false, 490],
    ]);
  });

  it("watches a popout's group in its own window", async () => {
    const { opened } = popoutWindows();
    const api = dockWithActions();
    const a = api.addPanel({ id: "a", component: "test-pattern", title: "A" });
    api.addPanel({
      id: "b",
      component: "test-pattern",
      title: "B",
      position: { referencePanel: a, direction: "right" },
    });
    const measure = fakeStripMeasure();
    const strips = watched(api, measure);
    const popout = await poppedOut(api, groupOf(api, "b"), opened);
    const group = groupOf(api, "b");
    const { strip, header } = partsOf(group);
    measure.layOut(tabOf(group, "b"), 200);
    measure.layOut(header, 150);

    expect([
      strip.ownerDocument === popout.second.document,
      measure.hears(strip),
      strips.overflowing(group.id).get(),
    ]).toEqual([true, true, true]);
  });

  it("brings the shown tab into view when its strip narrows past it", () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    // 150 px of room: C, shown, stands at 200 to 300.
    measure.layOut(header, 230);

    expect(measure.scrollPx(strip)).toBe(150);
  });

  it("keeps the focused tab in view while the focus is in the strip", () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    measure.layOut(header, 230);
    tabOf(group, "a").focus();
    // 120 px of room: A, focused, stands at 0 to 100, scrolled out at 150.
    measure.layOut(header, 200);

    expect(measure.scrollPx(strip)).toBe(0);
  });

  it("reads a strip again when the focus leaves it", async () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    tabOf(group, "a").focus();
    measure.layOut(header, 230);
    const elsewhere = document.createElement("button");
    document.body.append(elsewhere);
    onTestFinished(() => {
      elsewhere.remove();
    });
    elsewhere.focus();
    // The reading waits for the focus to have moved, a microtask on.
    await Promise.resolve();

    expect(measure.scrollPx(strip)).toBe(150);
  });

  it("sets no constraint and no size on any group", () => {
    const api = dockWithActions();
    const a = api.addPanel({ id: "a", component: "test-pattern", title: "A" });
    api.addPanel({
      id: "b",
      component: "test-pattern",
      title: "B",
      position: { referencePanel: a, direction: "right" },
    });
    const groups = [groupOf(api, "a"), groupOf(api, "b")];
    const set = groups.flatMap((group) => [
      vi.spyOn(group.api, "setConstraints"),
      vi.spyOn(group.api, "setSize"),
    ]);
    const before = JSON.stringify(api.toJSON().grid);
    const measure = fakeStripMeasure();
    watched(api, measure);
    for (const group of groups) {
      measure.layOut(tabOf(group, group.activePanel?.id ?? ""), 300);
      measure.layOut(partsOf(group).header, 120);
    }

    expect([
      set.reduce((calls, spy) => calls + spy.mock.calls.length, 0),
      api.toJSON().grid,
    ]).toEqual([0, JSON.parse(before)]);
  });
});

describe("the DOM's strip measure", () => {
  it("tells the strip's scroll listeners of its scroll at once, as Dockview's scrollbar learns it", () => {
    const strip = document.createElement("div");
    document.body.append(strip);
    onTestFinished(() => {
      strip.remove();
    });
    const heard = vi.fn<() => void>();
    strip.addEventListener("scroll", heard);
    domStripMeasure().scrollTo(strip, 40);

    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("hears an element through its own window's ResizeObserver", () => {
    const second = secondWindow();
    class SecondWindowObserver extends FakeResizeObserver {}
    Object.defineProperty(second.window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: SecondWindowObserver,
    });
    const element = second.document.createElement("div");
    second.document.body.append(element);
    const changed = vi.fn<() => void>();
    const stop = domStripMeasure().watchSize(element, changed);
    onTestFinished(stop);
    const observer = FakeResizeObserver.instances.find((each) => each.observed.has(element));
    const box = element.getBoundingClientRect();
    observer?.callback(
      [
        {
          target: element,
          contentRect: box,
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        },
      ],
      observer,
    );

    expect([observer instanceof SecondWindowObserver, changed.mock.calls.length]).toEqual([
      true,
      1,
    ]);
  });
});
