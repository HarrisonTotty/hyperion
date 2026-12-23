import { act, render, screen, within } from "@testing-library/react";
import { DockviewWillDropEvent, PanelTransfer } from "dockview-react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { FIXTURE_SIZE_PX } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { helmPreset } from "../test/presetFixtures";
import { nthPopout, popoutWindows } from "../test/popoutWindows";
import { openerWindow, type TestWindow } from "../test/secondWindow";
import { draggedSplitter } from "../test/splitterDrag";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { stylesheetRule } from "../test/stylesheet";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import type { SavedLayout } from "../../../preload/api";
import { DOCK_ANNOUNCEMENTS_LABEL } from "./announcer";
import { defaultLayout } from "./defaultLayout";
import { openDockDocument } from "./dockDocuments";
import { popOut } from "./popouts";
import { DEFAULT_PRESET } from "./presets";
import { keptLayout } from "./savedDockview";
import { createViewLock, type ViewLock, ViewLockContext } from "./viewLock";

/**
 * A development build's dock, rendered, once Dockview is ready and the load's own layout changes,
 * which Dockview tells a microtask late, are told.
 */
async function readyDock(): Promise<DockReady> {
  const onReady = vi.fn<(dock: DockReady) => void>();
  render(<Dock developmentBuild onReady={onReady} />);
  await act(async () => undefined);
  const ready = onReady.mock.calls[0]?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return ready;
}

/** The default layout of a development build, as a saved one, under fixed group IDs. */
const SAVED_DEFAULT: SavedLayout = {
  version: 1,
  dockview: defaultLayout(["test-pattern", "list-test"], () => crypto.randomUUID()),
  hiddenPlaces: {},
  activePreset: DEFAULT_PRESET,
  locked: false,
  basePreset: DEFAULT_PRESET,
  previous: null,
};

/** A panel the dock shows. */
function panelOf({ api }: DockReady, panel: string) {
  const found = api.getPanel(panel);
  if (found === undefined) {
    throw new Error(`the dock shows ${panel}`);
  }
  return found;
}

describe("the dock's keys", () => {
  it("moves to the next group on F6 in the main window", async () => {
    const user = userEvent.setup();
    // The main window's document, a dock document as `main.tsx` opens it; its canvas warm-up gets no
    // context, as jsdom draws none.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    await readyDock();
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    await user.keyboard("{F6}");

    expect(screen.getByRole("tab", { name: "LIST TEST" })).toHaveFocus();
  });
});

describe("the dock's keyboard resize (plan W07, W07.T6)", () => {
  it("resizes the focused group on Ctrl+Shift with an arrow, in a dock document", async () => {
    const user = userEvent.setup();
    // The main window's document, a dock document as `main.tsx` opens it; its canvas warm-up gets no
    // context, as jsdom draws none.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    const dock = await readyDock();
    act(() => {
      dock.api.layout(FIXTURE_SIZE_PX.width, FIXTURE_SIZE_PX.height);
    });
    const group = panelOf(dock, "test-pattern").group;
    const before = group.api.width;
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    await user.keyboard("{Control>}{Shift>}{ArrowRight}{/Shift}{/Control}");

    expect(group.api.width).toBeGreaterThan(before);
  });
});

/**
 * What Dockview's two live regions hold, polite and assertive, which it writes nothing to once the
 * dock's announcer speaks for it (plan W07, W07.T1).
 */
function dockviewRegions(): (string | null)[] {
  return [...document.querySelectorAll(".dv-live-region, .dv-live-region-assertive")].map(
    (region) => region.textContent,
  );
}

/** What the dock's own output in the main window holds (plan W07, W07.T1). */
function spoken(): string | null {
  return screen.getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent;
}

/**
 * {@link readyDock}, the main window's document opened as a dock document, as `main.tsx` opens it,
 * so that the dock's output stands in it; its canvas warm-up gets no context, as jsdom draws none.
 */
async function speakingDock(): Promise<DockReady> {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onTestFinished(openDockDocument(document));
  return readyDock();
}

describe("the dock's live region (the UX ruling, val-w02-rest)", () => {
  it("routes Dockview's announcements to the dock's own output", async () => {
    const dock = await speakingDock();

    await act(async () => {
      panelOf(dock, "list-test").api.close();
    });

    expect([spoken(), dockviewRegions()]).toEqual(["LIST TEST HIDDEN", ["", ""]]);
  });

  it("says a panel's title and HIDDEN as it is hidden", async () => {
    const dock = await speakingDock();

    await act(async () => {
      panelOf(dock, "list-test").api.close();
    });

    expect(spoken()).toBe("LIST TEST HIDDEN");
  });

  it("says its title and SHOWN as it is shown", async () => {
    const dock = await speakingDock();
    await act(async () => {
      panelOf(dock, "list-test").api.close();
    });

    await act(async () => {
      dock.controller.toggle("list-test");
    });

    expect(spoken()).toBe("LIST TEST SHOWN");
  });

  it("says nothing as a tab moves to another group", async () => {
    const dock = await speakingDock();

    await act(async () => {
      panelOf(dock, "list-test").api.moveTo({ group: panelOf(dock, "test-pattern").group });
    });

    expect(spoken()).toBe("");
  });

  it("says nothing as a layout loads", async () => {
    const dock = await speakingDock();
    const loaded = spoken();

    await act(async () => {
      dock.controller.restore(dock.controller.defaultSaved());
    });

    expect([loaded, spoken()]).toEqual(["", ""]);
  });
});

describe("the dock's station title", () => {
  it("titles the dock DEFAULT", async () => {
    const dock = await readyDock();

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("titles it CUSTOM once a panel moves", async () => {
    const dock = await readyDock();
    let told = 0;
    dock.controller.station.watch(() => {
      told += 1;
    });

    await act(async () => {
      panelOf(dock, "list-test").api.moveTo({ group: panelOf(dock, "test-pattern").group });
    });

    expect([dock.controller.station.get(), told]).toEqual(["CUSTOM", 1]);
  });

  it("keeps the title when a tab is switched", async () => {
    const dock = await readyDock();
    // A station whose first group holds two tabs, applied as the preset.
    await act(async () => {
      dock.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { referencePanel: "test-pattern" },
      });
      dock.controller.restore({
        version: 1,
        dockview: keptLayout(dock.api.toJSON()),
        hiddenPlaces: {},
        activePreset: DEFAULT_PRESET,
        locked: false,
        basePreset: DEFAULT_PRESET,
        previous: null,
      });
    });

    await act(async () => {
      panelOf(dock, "test-pattern").api.setActive();
    });

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("keeps the title when the main window resizes", async () => {
    const dock = await readyDock();
    await act(async () => {
      dock.api.layout(FIXTURE_SIZE_PX.width, FIXTURE_SIZE_PX.height);
      dock.controller.restore(dock.controller.defaultSaved());
    });

    // 8.11.1 tells no layout change for a resize alone, so a panel added and closed at once is
    // what has the title compare the resized grid, its split's share kept, with the one it loaded.
    await act(async () => {
      dock.api.layout(900, 600);
      dock.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { referencePanel: "list-test", direction: "right" },
      });
      panelOf(dock, "test-pattern:2").api.close();
    });

    expect(dock.controller.station.get()).toBe("DEFAULT");
  });

  it("titles it CUSTOM once a popout's splitter is dragged (plan W03, W03.T6)", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    const { opened } = popoutWindows();
    const dock = await strictDock();
    let done: Promise<boolean> = Promise.resolve(false);
    act(() => {
      done = popOut(dock.api, panelOf(dock, "list-test").group);
    });
    const popout = nthPopout(opened, 0);
    vi.spyOn(popout.second.window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("load"));
      await done;
    });
    // LIST TEST's popout split, TEST PATTERN 2's group to its right, and saved as SPLIT.
    act(() => {
      dock.controller.newCopy("test-pattern");
      panelOf(dock, "test-pattern:2").api.moveTo({
        group: panelOf(dock, "list-test").group,
        position: "right",
      });
      dock.controller.savedAs("SPLIT", dock.controller.saved().dockview);
    });
    const before = dock.controller.station.get();
    const group = panelOf(dock, "list-test").group;
    const user = userEvent.setup({ document: popout.second.document });
    await draggedSplitter(user, popout.second.document, () => {
      group.api.setSize({ width: group.api.width - 40 });
    });

    expect([before, dock.controller.station.get()]).toEqual(["SPLIT", "CUSTOM"]);
  });
});

/** `panel` of `dock` popped out by its tab, the `index`th window of `opened` loaded. */
async function poppedOutOf(
  dock: DockReady,
  panel: string,
  opened: Parameters<typeof nthPopout>[0],
  index: number,
): Promise<void> {
  let done: Promise<boolean> = Promise.resolve(false);
  act(() => {
    done = popOut(dock.api, panelOf(dock, panel));
  });
  const popout = nthPopout(opened, index);
  vi.spyOn(popout.second.window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  await act(async () => {
    popout.second.window.dispatchEvent(new Event("load"));
    await done;
  });
}

describe("the dock's main grid with only its popouts' origins (plan W03, W03.T6; val-last2)", () => {
  it("lays it out again at the dock element's size once its last shown panel is hidden", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    // jsdom lays nothing out: every element, the one Dockview lays out in among them, is given
    // the fixture's size.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(FIXTURE_SIZE_PX.width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(FIXTURE_SIZE_PX.height);
    const { opened } = popoutWindows();
    const dock = await strictDock();
    act(() => {
      dock.controller.newCopy("test-pattern");
      dock.controller.run({
        kind: "move-panel",
        panel: "test-pattern:2",
        target: { kind: "group", group: panelOf(dock, "list-test").group.id, side: "bottom" },
      });
    });
    await poppedOutOf(dock, "list-test", opened, 0);
    await poppedOutOf(dock, "test-pattern:2", opened, 1);
    act(() => {
      dock.controller.hide("test-pattern");
    });

    expect([dock.api.width, dock.api.height]).toEqual([
      FIXTURE_SIZE_PX.width,
      FIXTURE_SIZE_PX.height,
    ]);
  });
});

/** A development build's dock under `lock`, rendered and ready, its layout `layout`. */
async function dockUnder(
  lock: ViewLock,
  layout?: SavedLayout,
): Promise<{ readonly ready: DockReady; readonly container: HTMLElement }> {
  // The main window's document a dock document, as `main.tsx` opens it: a tab's menu is heard there.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onTestFinished(openDockDocument(document));
  const onReady = vi.fn<(dock: DockReady) => void>();
  const { container } = render(
    <ViewLockContext value={lock}>
      <Dock developmentBuild layout={layout} onReady={onReady} />
    </ViewLockContext>,
  );
  await act(async () => undefined);
  const ready = onReady.mock.calls[0]?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return { ready, container };
}

describe("the dock under Lock View (plan W04)", () => {
  it("builds the dock locked when the answered layout is locked", async () => {
    const answered: SavedLayout = { ...SAVED_DEFAULT, locked: true };
    // `MainWindow` makes the lock from the answered layout, and the dock is built under it.
    const { container } = await dockUnder(createViewLock(answered.locked), answered);
    // Split views have no role: their class is Dockview's only mark.
    const grids = [...container.querySelectorAll(".dv-split-view-container")];
    const tabs = within(container).getAllByRole("tab");

    expect(
      grids.length > 0 && grids.every((grid) => grid.classList.contains("dv-splitview-disabled")),
    ).toBe(true);
    expect(tabs.length > 0 && tabs.every((tab) => !tab.draggable)).toBe(true);
  });

  it("locks and unlocks Dockview as the lock changes", async () => {
    const lock = createViewLock(false);
    const { container } = await dockUnder(lock);
    const draggable = (): ReadonlyArray<boolean> =>
      within(container)
        .getAllByRole("tab")
        .map((tab) => tab.draggable);
    const before = draggable();
    act(() => {
      lock.set(true);
    });
    const locked = draggable();
    act(() => {
      lock.set(false);
    });

    expect([before, locked, draggable()]).toEqual([
      [true, true],
      [false, false],
      [true, true],
    ]);
  });

  it("keeps the station title as Dockview takes the lock", async () => {
    const lock = createViewLock(false);
    const { ready } = await dockUnder(lock);
    await act(async () => {
      lock.set(true);
    });

    expect(ready.controller.station.get()).toBe(DEFAULT_PRESET);
  });

  it("hides nothing on Delete on a focused tab while locked", async () => {
    const user = userEvent.setup();
    // The main window's document, a dock document as `main.tsx` opens it, so that the dock's setups
    // run in it; its canvas warm-up gets no context, as jsdom draws none.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    await dockUnder(createViewLock(true));
    screen.getByRole("tab", { name: "LIST TEST" }).focus();

    await user.keyboard("{Delete}");

    expect(screen.getByRole("tab", { name: "LIST TEST" })).toBeInTheDocument();
  });

  it("offers no HIDE on a tab's right click while locked", async () => {
    const user = userEvent.setup();
    await dockUnder(createViewLock(true));

    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    expect(screen.queryByRole("menuitem", { name: "HIDE" })).toBeNull();
  });

  it("closes a tab's menu as the lock comes, the focus back on its tab, and keeps it closed", async () => {
    const user = userEvent.setup();
    const lock = createViewLock(false);
    await dockUnder(lock);
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    const opened = screen.getByRole("menuitem", { name: "HIDE" }).getAttribute("role");
    // The tab's own menu closes as the lock comes (plan W07, W07.T4), its items refusing too.
    act(() => {
      lock.set(true);
    });
    const underLock = screen.queryByRole("menu");
    // Nor does it come back as the lock clears: it closed.
    act(() => {
      lock.set(false);
    });

    expect([opened, underLock, screen.queryByRole("menu")]).toEqual(["menuitem", null, null]);
    expect(screen.getByRole("tab", { name: "LIST TEST" })).toHaveFocus();
  });

  it("gives the focus back to a tab not shown as the lock closes its menu", async () => {
    const user = userEvent.setup();
    const lock = createViewLock(false);
    const { ready } = await dockUnder(lock);
    const listTest = ready.api.getPanel("list-test");
    const testPattern = ready.api.getPanel("test-pattern");
    if (listTest === undefined || testPattern === undefined) {
      throw new Error("the default layout shows TEST PATTERN and LIST TEST");
    }
    // LIST TEST behind TEST PATTERN in one group, its tab not shown, its menu open.
    act(() => {
      listTest.api.moveTo({ group: testPattern.group });
      testPattern.api.setActive();
    });
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST", selected: false }),
    });
    const inMenu = screen.getByRole("menu", { name: "LIST TEST" }).contains(document.activeElement);
    act(() => {
      lock.set(true);
    });

    expect(inMenu).toBe(true);
    expect(screen.getByRole("tab", { name: "LIST TEST" })).toHaveFocus();
  });

  it("gives Dockview no tab menu", async () => {
    const user = userEvent.setup();
    await dockUnder(createViewLock(false));
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    // The tab's menu is HYPERION's own, named for its tab; Dockview's own shows nowhere.
    expect([
      screen.getByRole("menu", { name: "LIST TEST" }).classList.contains("dock-menu"),
      document.querySelectorAll(".dv-context-menu").length,
    ]).toEqual([true, 0]);
  });

  it("gives each panel's host the lock", async () => {
    const lock = createViewLock(false);
    const { ready } = await dockUnder(lock);

    expect(ready.feeds.locked).toBe(lock);
  });
});

/**
 * How many of the window's observers, which the tests stub, hear a tab: the strip watcher's alone,
 * since Dockview's own hear each strip, for its overflow dropdown.
 */
function hearingTabs(): number {
  return FakeResizeObserver.instances.filter((observer) =>
    [...observer.observed].some((element) => element.classList.contains("dv-tab")),
  ).length;
}

describe("the dock's tab strips (plan W07)", () => {
  it("makes one strip watcher and disposes it with the dock", async () => {
    const { unmount } = render(
      <Dock developmentBuild onReady={vi.fn<(dock: DockReady) => void>()} />,
    );
    await act(async () => undefined);
    const standing = hearingTabs();
    unmount();

    expect([standing, hearingTabs()]).toEqual([1, 0]);
  });
});

/**
 * Lays every dock group's header out 300 px wide and each tab 200 px, which jsdom lays nothing
 * out by: a strip of one tab has no room for another.
 */
function fullStrips(): void {
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function width(
    this: HTMLElement,
  ) {
    return this.classList.contains("dv-tabs-and-actions-container") ? 300 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(
    this: HTMLElement,
  ) {
    return this.classList.contains("dv-tab") ? new DOMRect(0, 0, 200, 32) : new DOMRect();
  });
}

describe("the dock's full strips (plan W07, W07.T2.b)", () => {
  it("refuses a drop into a full strip, through the refusal it installs", async () => {
    fullStrips();
    // Dockview's drop events as the dock's effect subscribes to them, fired as a drop would be.
    const drops: Array<(event: DockviewWillDropEvent) => void> = [];
    const onReady = vi.fn<(ready: DockReady) => void>((ready) => {
      // An own value over the API's getter, which the dock's effect then subscribes through.
      Object.defineProperty(ready.api, "onWillDrop", {
        configurable: true,
        value: (listener: (event: DockviewWillDropEvent) => void) => {
          drops.push(listener);
          return { dispose: () => undefined };
        },
      });
    });
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }
    const source = panelOf(ready, "list-test").group;
    const drop = new DockviewWillDropEvent({
      nativeEvent: new PointerEvent("pointerup"),
      position: "center",
      getData: () => new PanelTransfer(ready.api.id, source.id, "list-test"),
      kind: "tab",
      group: panelOf(ready, "test-pattern").group,
      api: ready.api,
    });
    for (const listener of drops) {
      listener(drop);
    }

    expect(drop.defaultPrevented).toBe(true);
  });

  it("shows a hidden panel beside its full group, through the strips it gives the controller", async () => {
    fullStrips();
    const dock = await readyDock();
    const group = panelOf(dock, "test-pattern").group;
    act(() => {
      panelOf(dock, "list-test").api.moveTo({ group, position: "center" });
    });
    act(() => {
      dock.controller.hide("list-test");
    });

    act(() => {
      dock.controller.toggle("list-test");
    });

    expect(panelOf(dock, "list-test").group).not.toBe(group);
  });
});

describe("the dock's presets (plan W06, W06.T4)", () => {
  it("lists the profile's presets from its first report", async () => {
    const main = fakeDock();
    render(
      <Dock
        developmentBuild
        bridge={main.api}
        presets={[helmPreset()]}
        onReady={() => undefined}
      />,
    );
    await act(async () => undefined);

    expect(main.reports[0]?.presets).toEqual([
      { name: DEFAULT_PRESET, builtIn: true },
      { name: "HELM", builtIn: false },
    ]);
  });
});

/**
 * A development build's dock under StrictMode, as `main.tsx` renders it, its effects run twice, and
 * under the status area a popout's status line reads (W03.T10), once Dockview is ready.
 */
async function strictDock(lock: ViewLock = createViewLock(false)): Promise<DockReady> {
  const onReady = vi.fn<(dock: DockReady) => void>();
  render(
    <StrictMode>
      <StatusAreaHarness>
        <ViewLockContext value={lock}>
          <Dock developmentBuild onReady={onReady} />
        </ViewLockContext>
      </StatusAreaHarness>
    </StrictMode>,
  );
  await act(async () => undefined);
  const ready = onReady.mock.calls.at(-1)?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return ready;
}

/** Each tab strip in `document`, Dockview's `.dv-tabs-container`. */
function stripsIn(document: Document): ReadonlyArray<HTMLElement> {
  return [...document.querySelectorAll<HTMLElement>(".dv-tabs-container")];
}

/**
 * Lays `strip` out `contentPx` wide in `roomPx` of room, its scroll a value of its own that Dockview
 * and the watcher may set, as jsdom lays nothing out.
 */
function layOut(strip: HTMLElement, contentPx: number, roomPx: number): void {
  let scrollPx = 0;
  Object.defineProperty(strip, "scrollWidth", { configurable: true, get: () => contentPx });
  Object.defineProperty(strip, "clientWidth", { configurable: true, get: () => roomPx });
  Object.defineProperty(strip, "scrollLeft", {
    configurable: true,
    get: () => scrollPx,
    set: (value: number) => {
      scrollPx = value;
    },
  });
}

/**
 * Tells every observer of the strips' sizes, then runs the test window's frames twice, the strip
 * measure's among the first, and what those ask among the second.
 */
function resized(frames: TestWindow): void {
  act(() => {
    FakeResizeObserver.resizeObserved();
    frames.runFrames(16);
    frames.runFrames(32);
  });
}

describe("the clipped tab strip (plan W07, Design note 9)", () => {
  it("builds the dock with no overflow list", async () => {
    const frames = openerWindow();
    await strictDock();
    for (const strip of stripsIn(document)) {
      layOut(strip, 900, 300);
      // Its tab past the strip's edge, which Dockview's dropdown would list.
      vi.spyOn(strip, "getBoundingClientRect").mockReturnValue(
        DOMRect.fromRect({ x: 0, y: 0, width: 300, height: 32 }),
      );
      for (const tab of strip.querySelectorAll(".dv-tab")) {
        vi.spyOn(tab, "getBoundingClientRect").mockReturnValue(
          DOMRect.fromRect({ x: 250, y: 0, width: 200, height: 32 }),
        );
      }
    }
    resized(frames);

    expect(document.querySelectorAll(".dv-tabs-overflow-dropdown-root")).toHaveLength(0);
  });

  it("shows <n> TABS while a strip clips and takes it away after, its watcher made twice", async () => {
    const frames = openerWindow();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    await strictDock();
    const [strip] = stripsIn(document);
    if (strip === undefined) {
      throw new Error("the default layout has a group");
    }
    layOut(strip, 900, 300);
    resized(frames);
    const clipped = screen.getByRole("button", { name: "1 TAB" }).textContent;
    layOut(strip, 200, 300);
    resized(frames);

    expect([clipped, screen.queryByRole("button", { name: "1 TAB" })]).toEqual(["1 TAB", null]);
  });

  it("builds the dock so a strip takes no wheel and shows no scrollbar, in the main document and a second window's", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    const { opened } = popoutWindows();
    const dock = await strictDock();
    const listTest = dock.api.getPanel("list-test");
    if (listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    let done: Promise<boolean> = Promise.resolve(false);
    act(() => {
      done = popOut(dock.api, listTest.group);
    });
    const popout = nthPopout(opened, 0);
    vi.spyOn(popout.second.window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("load"));
      await done;
    });
    const wheeled = [document, popout.second.document].map((each) => {
      const [strip] = stripsIn(each);
      const tab = strip?.querySelector(".dv-tab");
      const view = each.defaultView;
      if (strip === undefined || tab === null || tab === undefined || view === null) {
        throw new Error("each window's group has a strip with a tab");
      }
      layOut(strip, 900, 300);
      tab.dispatchEvent(
        new view.WheelEvent("wheel", { deltaX: 40, bubbles: true, cancelable: true }),
      );
      return [strip.scrollLeft, each.querySelectorAll(".dv-scrollbar").length];
    });

    expect([
      wheeled,
      stylesheetRule(".dock-theme .dv-tabs-container"),
      stylesheetRule(".dv-popout-window .dv-tabs-container"),
    ]).toEqual([
      [
        [0, 0],
        [0, 0],
      ],
      expect.stringContaining("overflow: hidden;"),
      expect.stringContaining("overflow: hidden;"),
    ]);
  });

  it("shows a clipped tab from <n> TABS while locked", async () => {
    const user = userEvent.setup();
    const frames = openerWindow();
    const dock = await strictDock(createViewLock(true));
    const listTest = dock.api.getPanel("list-test");
    const testPattern = dock.api.getPanel("test-pattern");
    if (listTest === undefined || testPattern === undefined) {
      throw new Error("the default layout shows TEST PATTERN and LIST TEST");
    }
    act(() => {
      testPattern.api.moveTo({ group: listTest.group });
      listTest.api.setActive();
    });
    const strip = stripsIn(document).find((each) => listTest.group.element.contains(each));
    if (strip === undefined) {
      throw new Error("LIST TEST's group has a strip");
    }
    layOut(strip, 900, 300);
    resized(frames);
    await user.click(screen.getByRole("button", { name: "2 TABS" }));
    await user.click(screen.getByRole("menuitemradio", { name: "TEST PATTERN" }));

    expect(screen.getByRole("tab", { name: "TEST PATTERN", selected: true })).toHaveFocus();
  });
});
