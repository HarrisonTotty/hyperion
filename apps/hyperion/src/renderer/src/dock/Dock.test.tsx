import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { FIXTURE_SIZE_PX } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { helmPreset } from "../test/presetFixtures";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import type { SavedLayout } from "../../../preload/api";
import { DOCK_ANNOUNCEMENTS_LABEL } from "./announcer";
import { defaultLayout } from "./defaultLayout";
import { openDockDocument } from "./dockDocuments";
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
});

/** A development build's dock under `lock`, rendered and ready, its layout `layout`. */
async function dockUnder(
  lock: ViewLock,
  layout?: SavedLayout,
): Promise<{ readonly ready: DockReady; readonly container: HTMLElement }> {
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

  it("hides nothing from a tab's menu opened before the lock came", async () => {
    const user = userEvent.setup();
    const lock = createViewLock(false);
    await dockUnder(lock);
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    // Dockview leaves its menu open as the lock comes: no key, pointer or resize dismisses it.
    act(() => {
      lock.set(true);
    });

    await user.click(screen.getByRole("menuitem", { name: "HIDE" }));

    expect(screen.getByRole("tab", { name: "LIST TEST" })).toBeInTheDocument();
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
