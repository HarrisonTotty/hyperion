import { createDockview } from "dockview-react";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { FIXTURE_SIZE_PX } from "../test/dockFixture";
import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { type FakeStripMeasure, fakeStripMeasure } from "../test/fakeStripMeasure";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { stubCanvas } from "../test/RecordingContext2D";
import { secondWindow } from "../test/secondWindow";
import { DOCK_OPTIONS } from "./dockOptions";
import { domStripMeasure, stripsHandOff, type TabStrips, watchTabStrips } from "./tabStrip";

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

  it.each([
    // Clipped, 360 px of tabs in 320 px of room: the strip, at its room, keeps its size.
    { what: "a tab", headerPx: 400, part: "tab", px: 150, reading: [true, 470] },
    // Clipped: the header widens past the tabs, and the strip widens to them.
    { what: "the strip", headerPx: 400, part: "header", px: 600, reading: [false, 440] },
    // 160 px to spare: the actions widen into it, and the strip keeps its size.
    { what: "the header actions", headerPx: 600, part: "actions", px: 100, reading: [false, 460] },
  ] as const)(
    "reads it again when a tab, the strip or the header actions change size: $what",
    ({ headerPx, part, px, reading }) => {
      const { group, measure, strips } = threeTabs(120, headerPx);
      const { header, actions } = partsOf(group);
      const resized = { tab: tabOf(group, "b"), header, actions }[part];
      measure.layOut(resized, px);

      expect([strips.overflowing(group.id).get(), strips.needPx(group.id)]).toEqual(reading);
    },
  );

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

  it("hears a group moved into a popout through the popout's window alone", async () => {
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
    watched(api, measure);
    await poppedOut(api, groupOf(api, "b"), opened);
    const group = groupOf(api, "b");

    expect(
      [partsOf(group).strip, tabOf(group, "b")].map((element) => measure.hears(element, document)),
    ).toEqual([false, false]);
  });

  it("reads a removed group not overflowing, and tells its watchers", () => {
    const api = dockWithActions();
    const a = api.addPanel({ id: "a", component: "test-pattern", title: "A" });
    const b = api.addPanel({
      id: "b",
      component: "test-pattern",
      title: "B",
      position: { referencePanel: a, direction: "right" },
    });
    const group = groupOf(api, "b");
    const measure = fakeStripMeasure();
    const strips = watched(api, measure);
    measure.layOut(tabOf(group, "b"), 200);
    measure.layOut(partsOf(group).header, 150);
    const told = vi.fn<() => void>();
    onTestFinished(strips.overflowing(group.id).watch(told));
    b.api.close();

    expect([strips.overflowing(group.id).get(), told.mock.calls.length]).toEqual([false, 1]);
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

  it("keeps the shown tab in view beside the focused one where both fit", () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    tabOf(group, "b").focus();
    // 200 px of room: B, focused, stands at 100 to 200, and C, shown, at 200 to 300.
    measure.layOut(header, 280);

    expect(measure.scrollPx(strip)).toBe(100);
  });

  it("keeps the focused tab at the edge away from the shown one where both don't fit", () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    tabOf(group, "b").focus();
    // 150 px of room: B, focused, at 100 to 200 and C, shown, at 200 to 300 take 200 px. B stands
    // at the left edge, so that as much of C shows as fits, where the least move would stop at 50.
    measure.layOut(header, 230);

    expect(measure.scrollPx(strip)).toBe(100);
  });

  it("keeps the shown tab while its window doesn't have the focus", () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    tabOf(group, "a").focus();
    // As after the window itself lost the focus: its active element stays, its focus ring goes.
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
    measure.layOut(header, 230);

    expect(measure.scrollPx(strip)).toBe(150);
  });

  it("reads a strip again when the focus leaves it", () => {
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

    expect(measure.scrollPx(strip)).toBe(150);
  });

  it("reads a strip again when the focus comes back into it with its window", () => {
    const { group, measure } = threeTabs(100, 380);
    const { strip, header } = partsOf(group);
    const tab = tabOf(group, "a");
    tab.focus();
    const hasFocus = vi.spyOn(document, "hasFocus").mockReturnValue(false);
    measure.layOut(header, 230);
    hasFocus.mockReturnValue(true);
    // A window given the focus back gives it to its active element, from nowhere, which no
    // user-event call can make.
    tab.dispatchEvent(new FocusEvent("focusin", { bubbles: true, relatedTarget: null }));

    expect(measure.scrollPx(strip)).toBe(0);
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

describe("the full group (W07.T2.b)", () => {
  // Each tab of a one-letter title 100 px, so 90 px of it fixed, its title 10 px a letter (the
  // fake's), and the header's actions 80 px: a need of 380 px.

  it("reads a group full when a tab of the title would not fit at its width", () => {
    const { group, strips } = threeTabs(100, 500);

    // 90 + 30 px fits the 500 px header exactly; 90 + 50 px does not.
    expect([strips.full(group, ["NEW"]), strips.full(group, ["NEWER"])]).toEqual([false, true]);
  });

  it("reads a strip that already clips as full", () => {
    const { group, measure, strips } = threeTabs(100, 400);
    // Dockview's overflow dropdown takes 40 px of the row beside the actions, which the need
    // leaves out: 300 px of tabs in 280 px of room, though the need fits the row.
    const dropdown = document.createElement("div");
    dropdown.className = "dv-tabs-overflow-dropdown-root";
    partsOf(group).actions.before(dropdown);
    measure.layOut(dropdown, 40);

    expect(strips.full(group, [])).toBe(true);
  });

  it("reads a group full at its header's width as it stands, though its tabs still fit", () => {
    const { group, measure, strips } = threeTabs(100, 500);
    // The header narrows while the tabs fit: the strip, as wide as its tabs, keeps its size, so
    // nothing heard changes.
    measure.layOut(partsOf(group).header, 450);

    expect(strips.full(group, ["NEW"])).toBe(true);
  });

  it("counts every tab of a dragged group", () => {
    const { group, strips } = threeTabs(100, 520);

    // One tab of 100 px fits the 140 px left; two do not.
    expect([strips.full(group, ["X"]), strips.full(group, ["X", "Y"])]).toEqual([false, true]);
  });
});

describe("the strips handed on", () => {
  it("forwards full to the watcher handed it", () => {
    const { group, strips } = threeTabs(100, 380);
    const handOff = stripsHandOff();
    handOff.hand(strips);

    expect(handOff.strips.full(group, ["X"])).toBe(true);
  });

  it("reads no group full once the watcher handed it is let go", () => {
    const { group, strips } = threeTabs(100, 380);
    const handOff = stripsHandOff();
    handOff.hand(strips);
    handOff.hand(null);

    expect(handOff.strips.full(group, ["X"])).toBe(false);
  });

  it("reads the overflow of the watcher handed it", () => {
    const { group, strips } = threeTabs(100, 300);
    const handOff = stripsHandOff();
    handOff.hand(strips);

    expect(handOff.strips.overflowing(group.id).get()).toBe(true);
  });

  it("gives one overflow value a group, whichever watcher it forwards to", () => {
    const { group, strips } = threeTabs(100, 300);
    const handOff = stripsHandOff();
    const before = handOff.strips.overflowing(group.id);
    handOff.hand(strips);

    expect(handOff.strips.overflowing(group.id)).toBe(before);
  });

  it("tells an overflow's watchers as the watcher handed changes", () => {
    const { group, strips } = threeTabs(100, 300);
    const handOff = stripsHandOff();
    const told = vi.fn<() => void>();
    onTestFinished(handOff.strips.overflowing(group.id).watch(told));
    handOff.hand(strips);

    expect(told).toHaveBeenCalledTimes(1);
  });

  it("tells an overflow's watchers of its watcher's changes", () => {
    const { group, measure, strips } = threeTabs(100, 300);
    const handOff = stripsHandOff();
    handOff.hand(strips);
    const told = vi.fn<() => void>();
    onTestFinished(handOff.strips.overflowing(group.id).watch(told));
    measure.layOut(partsOf(group).header, 600);

    expect(told).toHaveBeenCalledTimes(1);
  });
});

describe("the DOM's strip measure", () => {
  it("measures a title at its tab's font and letter spacing", () => {
    const recorder = stubCanvas();
    const tab = document.createElement("div");
    Object.assign(tab.style, {
      fontStyle: "italic",
      fontWeight: "700",
      fontSize: "14px",
      fontFamily: "B612",
      letterSpacing: "normal",
    });
    document.body.append(tab);
    onTestFinished(() => {
      tab.remove();
    });
    domStripMeasure().titlePx(tab, "NEW");

    expect([recorder.sets("font").at(-1), recorder.sets("letterSpacing").at(-1)]).toEqual([
      "italic 700 14px B612",
      "0px",
    ]);
  });

  it("measures a title upper-cased where its tab is", () => {
    const recorder = stubCanvas();
    const tab = document.createElement("div");
    tab.style.textTransform = "uppercase";
    document.body.append(tab);
    onTestFinished(() => {
      tab.remove();
    });
    domStripMeasure().titlePx(tab, "New tab");

    expect(recorder.calls("measureText").map(({ args }) => args[0])).toEqual(["NEW TAB"]);
  });

  it("reads a header row's width inside its border", () => {
    const header = document.createElement("div");
    Object.defineProperty(header, "clientWidth", { configurable: true, value: 480 });

    expect(domStripMeasure().rowPx(header)).toBe(480);
  });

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

  it("reads a tab's span from its box, its strip's and the strip's scroll", () => {
    const strip = document.createElement("div");
    const tab = document.createElement("div");
    strip.append(tab);
    vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 0, 300, 32));
    vi.spyOn(tab, "getBoundingClientRect").mockReturnValue(new DOMRect(61, 0, 80, 32));
    Object.defineProperty(strip, "clientLeft", { configurable: true, value: 1 });
    Object.defineProperty(strip, "scrollLeft", { configurable: true, value: 40 });

    expect(domStripMeasure().spanPx(strip, tab)).toEqual({ startPx: 90, endPx: 170 });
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
    onTestFinished(domStripMeasure().watchSize(element, vi.fn<() => void>()));
    const observer = FakeResizeObserver.instances.find((each) => each.observed.has(element));

    expect(observer).toBeInstanceOf(SecondWindowObserver);
  });

  it("tells a watcher stopped before the next frame nothing of a size it heard", () => {
    const second = secondWindow();
    Object.defineProperty(second.window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: FakeResizeObserver,
    });
    const [stopped, standing] = [0, 1].map(() => {
      const element = second.document.createElement("div");
      second.document.body.append(element);
      return element;
    });
    if (stopped === undefined || standing === undefined) {
      throw new Error("two elements are made");
    }
    const measure = domStripMeasure();
    const toldStopped = vi.fn<() => void>();
    const stop = measure.watchSize(stopped, toldStopped);
    // Another element still heard in the window, so that its frame stands.
    onTestFinished(measure.watchSize(standing, vi.fn<() => void>()));
    const observer = FakeResizeObserver.instances.find((each) => each.observed.has(stopped));
    observer?.callback(
      [stopped, standing].map((target) => ({
        target,
        contentRect: target.getBoundingClientRect(),
        borderBoxSize: [],
        contentBoxSize: [],
        devicePixelContentBoxSize: [],
      })),
      observer,
    );
    stop();
    second.runFrames(16);

    expect(toldStopped).not.toHaveBeenCalled();
  });

  it("cancels its window's next frame as the window's last watcher stops", () => {
    const second = secondWindow();
    Object.defineProperty(second.window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: FakeResizeObserver,
    });
    const element = second.document.createElement("div");
    second.document.body.append(element);
    const stop = domStripMeasure().watchSize(element, vi.fn<() => void>());
    const observer = FakeResizeObserver.instances.find((each) => each.observed.has(element));
    observer?.callback(
      [
        {
          target: element,
          contentRect: element.getBoundingClientRect(),
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        },
      ],
      observer,
    );
    stop();

    expect(second.pendingFrames()).toBe(0);
  });

  it("tells a size it hears at its window's next frame", () => {
    const second = secondWindow();
    Object.defineProperty(second.window, "ResizeObserver", {
      configurable: true,
      writable: true,
      value: FakeResizeObserver,
    });
    const element = second.document.createElement("div");
    second.document.body.append(element);
    const changed = vi.fn<() => void>();
    onTestFinished(domStripMeasure().watchSize(element, changed));
    const observer = FakeResizeObserver.instances.find((each) => each.observed.has(element));
    observer?.callback(
      [
        {
          target: element,
          contentRect: element.getBoundingClientRect(),
          borderBoxSize: [],
          contentBoxSize: [],
          devicePixelContentBoxSize: [],
        },
      ],
      observer,
    );
    const during = changed.mock.calls.length;
    second.runFrames(16);

    expect([during, changed.mock.calls.length]).toEqual([0, 1]);
  });
});
