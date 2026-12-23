import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { blurWindow } from "../test/windowBlur";
import { TabStripsContext } from "./dockContext";
import { DockHeaderActions } from "./DockHeaderActions";
import { DockTabsControl } from "./DockTabsControl";
import type { HostValue } from "./panelHost";
import { stripsHandOff, type TabStrips } from "./tabStrip";
import { createViewLock, ViewLockContext } from "./viewLock";

/** A strip's overflow, which a test sets. */
interface Flag extends HostValue<boolean> {
  set(value: boolean): void;
}

/** A {@link Flag} that starts at `initial`. */
function flag(initial: boolean): Flag {
  let value = initial;
  const watchers = new Set<() => void>();
  return {
    get: () => value,
    watch: (onChange) => {
      const watcher = (): void => {
        onChange();
      };
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    set: (next) => {
      value = next;
      for (const watcher of watchers) {
        watcher();
      }
    },
  };
}

/** A watcher whose every group overflows as `overflowing` says, and none is full. */
function fakeStrips(overflowing: HostValue<boolean>): TabStrips {
  return {
    needPx: () => 0,
    overflowing: () => overflowing,
    full: () => false,
    dispose: () => undefined,
  };
}

/** A fixture's dock of one group holding `titles`, each a panel, in strip order. */
function oneGroup(titles: ReadonlyArray<string>): {
  readonly api: DockviewApi;
  readonly panels: ReadonlyArray<IDockviewPanel>;
} {
  const { api } = dockFixture();
  const panels: IDockviewPanel[] = [];
  for (const [at, title] of titles.entries()) {
    const reference = panels[0];
    panels.push(
      api.addPanel({
        id: `test-pattern:${String(at + 1)}`,
        component: "test-pattern",
        title,
        ...(reference === undefined ? {} : { position: { referencePanel: reference } }),
      }),
    );
  }
  return { api, panels };
}

/** The control over the group of `panels`, under `strips`, the first panel shown. */
function control(panels: ReadonlyArray<IDockviewPanel>, strips: TabStrips): ReactNode {
  const group = panels[0]?.group;
  if (group === undefined) {
    throw new Error("the group holds a panel");
  }
  return (
    <TabStripsContext value={strips}>
      <DockTabsControl group={group.id} panels={panels} activePanel={group.activePanel} />
    </TabStripsContext>
  );
}

describe("<n> TABS (plan W07, Design note 9)", () => {
  it("stands only while its group's strip overflows", () => {
    const overflowing = flag(false);
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST"]);
    render(control(panels, fakeStrips(overflowing)));
    const before = screen.queryByRole("button", { name: "2 TABS" });
    act(() => {
      overflowing.set(true);
    });
    const clipped = screen.getByRole("button", { name: "2 TABS" }).textContent;
    act(() => {
      overflowing.set(false);
    });

    expect([before, clipped, screen.queryByRole("button", { name: "2 TABS" })]).toEqual([
      null,
      "2 TABS",
      null,
    ]);
  });

  it("goes once the strip stops clipping after the dock's watcher is made again", () => {
    // Through W07.T2.b's hand-off, as `Dock` gives it: StrictMode's second effect lets the first
    // watcher go and hands a second, whose strip doesn't clip.
    const handOff = stripsHandOff();
    handOff.hand(fakeStrips(flag(true)));
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST"]);
    render(control(panels, handOff.strips));
    const first = screen.getByRole("button", { name: "2 TABS" }).textContent;
    const again = flag(false);
    act(() => {
      handOff.hand(null);
      handOff.hand(fakeStrips(again));
    });
    const remade = screen.queryByRole("button", { name: "2 TABS" });
    act(() => {
      again.set(true);
    });
    const clippedAgain = screen.getByRole("button", { name: "2 TABS" }).textContent;
    act(() => {
      again.set(false);
    });

    expect([first, remade, clippedAgain, screen.queryByRole("button", { name: "2 TABS" })]).toEqual(
      ["2 TABS", null, "2 TABS", null],
    );
  });

  it("reads the group's tab count, and 1 TAB for one", () => {
    const three = oneGroup(["TEST PATTERN", "LIST TEST", "NAVIGATION"]);
    const one = oneGroup(["TEST PATTERN"]);
    render(
      <>
        {control(three.panels, fakeStrips(flag(true)))}
        {control(one.panels, fakeStrips(flag(true)))}
      </>,
    );

    // Each count in its own element, the one B612 Mono sets (`.dock-tabs__count`), before its word.
    const counts = [
      within(screen.getByRole("button", { name: "3 TABS" })).getByText("3"),
      within(screen.getByRole("button", { name: "1 TAB" })).getByText("1"),
    ];

    expect(
      counts.map((count) => [count.className, count.parentElement?.lastChild?.textContent]),
    ).toEqual([
      ["dock-tabs__count", "TABS"],
      ["dock-tabs__count", "TAB"],
    ]);
  });

  it("lists the tabs in strip order as menuitemradio items, the shown one checked and marked •", async () => {
    const user = userEvent.setup();
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST", "NAVIGATION"]);
    panels[1]?.api.setActive();
    render(control(panels, fakeStrips(flag(true))));
    await user.click(screen.getByRole("button", { name: "3 TABS" }));
    const items = screen.getAllByRole("menuitemradio");

    expect(items.map((item) => [item.textContent, item.getAttribute("aria-checked")])).toEqual([
      ["TEST PATTERN", "false"],
      ["•LIST TEST", "true"],
      ["NAVIGATION", "false"],
    ]);
  });

  it("shows the chosen tab and focuses it", async () => {
    const user = userEvent.setup();
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST", "NAVIGATION"]);
    panels[0]?.api.setActive();
    render(control(panels, fakeStrips(flag(true))));
    await user.click(screen.getByRole("button", { name: "3 TABS" }));
    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    expect(screen.getByRole("tab", { name: "NAVIGATION", selected: true })).toHaveFocus();
  });
  it("opens its list at a press and closes it at the next, saying which", async () => {
    const user = userEvent.setup();
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST", "NAVIGATION"]);
    render(control(panels, fakeStrips(flag(true))));
    await user.click(screen.getByRole("button", { name: "3 TABS", expanded: false }));
    const opened = screen.getByRole("menu", { name: "Tabs" }).getAttribute("aria-label");
    await user.click(screen.getByRole("button", { name: "3 TABS", expanded: true }));

    expect([
      opened,
      screen.queryByRole("menu"),
      screen.getByRole("button", { name: "3 TABS" }).getAttribute("aria-expanded"),
    ]).toEqual(["Tabs", null, "false"]);
  });

  it("stays offered while locked", async () => {
    // In the group's header, as `DockHeaderActions` gives it under the lock: no POP OUT, but
    // `<n> TABS`, which switches tabs alone, and still shows a clipped one.
    const user = userEvent.setup();
    const { api, panels } = oneGroup(["TEST PATTERN", "LIST TEST"]);
    const group = panels[0]?.group;
    if (group === undefined) {
      throw new Error("the group holds a panel");
    }
    render(
      <StatusAreaHarness>
        <ViewLockContext value={createViewLock(true)}>
          <TabStripsContext value={fakeStrips(flag(true))}>
            <DockHeaderActions
              api={group.api}
              containerApi={api}
              group={group}
              panels={group.panels}
              activePanel={group.activePanel}
              isGroupActive
              headerPosition="top"
            />
          </TabStripsContext>
        </ViewLockContext>
      </StatusAreaHarness>,
    );
    const popOut = screen.queryByRole("button", { name: "POP OUT" });
    await user.click(screen.getByRole("button", { name: "2 TABS" }));
    await user.click(screen.getByRole("menuitemradio", { name: "TEST PATTERN" }));

    expect(popOut).toBeNull();
    expect(screen.getByRole("tab", { name: "TEST PATTERN", selected: true })).toHaveFocus();
  });

  it("keeps the focus in the dock as the control goes with its list open", async () => {
    const user = userEvent.setup();
    const overflowing = flag(true);
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST"]);
    panels[0]?.api.setActive();
    render(control(panels, fakeStrips(overflowing)));
    await user.click(screen.getByRole("button", { name: "2 TABS" }));
    const inList = screen.getByRole("menu", { name: "Tabs" }).contains(document.activeElement);
    // The strip stops clipping with the list open and focused: the control and its list go.
    act(() => {
      overflowing.set(false);
    });

    expect(inList).toBe(true);
    expect(screen.getByRole("tab", { name: "TEST PATTERN", selected: true })).toHaveFocus();
  });

  it("keeps the focus in the dock as the control goes with the focus on it", () => {
    // As Ctrl+Shift+→ held on it widens its group until the tabs fit (plan W07, W07.T6).
    const overflowing = flag(true);
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST"]);
    panels[0]?.api.setActive();
    render(control(panels, fakeStrips(overflowing)));
    act(() => {
      screen.getByRole("button", { name: "2 TABS" }).focus();
    });
    act(() => {
      overflowing.set(false);
    });

    expect(screen.getByRole("tab", { name: "TEST PATTERN", selected: true })).toHaveFocus();
  });

  it("gives the focus back to the control as its window blurs with its list open", async () => {
    const user = userEvent.setup();
    const { panels } = oneGroup(["TEST PATTERN", "LIST TEST"]);
    render(control(panels, fakeStrips(flag(true))));
    await user.click(screen.getByRole("button", { name: "2 TABS" }));
    const inList = screen.getByRole("menu", { name: "Tabs" }).contains(document.activeElement);
    blurWindow(window);

    expect(inList).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("button", { name: "2 TABS", expanded: false })).toHaveFocus();
  });
});
