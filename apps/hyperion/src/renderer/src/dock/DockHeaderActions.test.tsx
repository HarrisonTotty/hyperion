import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { focusIn, nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { Dock, type DockReady } from "./Dock";
import { openDockDocument } from "./dockDocuments";
import { DockHeaderActions } from "./DockHeaderActions";
import { popOut } from "./popouts";
import { tabMenuItems } from "./tabMenu";
import { createViewLock, type ViewLock, ViewLockContext } from "./viewLock";

/**
 * Renders `group`'s header actions, as Dockview does in its header, under the status area's
 * providers, as `MainWindow` gives them.
 *
 * @returns The element they stand in.
 */
function renderActions(
  api: DockviewApi,
  group: DockviewGroupPanel,
  lock: ViewLock = createViewLock(false),
): HTMLElement {
  return render(
    <StatusAreaHarness>
      <ViewLockContext value={lock}>
        <DockHeaderActions
          api={group.api}
          containerApi={api}
          group={group}
          panels={group.panels}
          activePanel={group.activePanel}
          isGroupActive
          headerPosition="top"
        />
      </ViewLockContext>
    </StatusAreaHarness>,
  ).container;
}

/** Lays `group` out at `box`, CSS px in its window, which jsdom gives no element. */
function laidOut(
  group: DockviewGroupPanel,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
): void {
  vi.spyOn(group.element, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect(box));
}

/** The popout's status line, a region of its own. */
const STATUS_LINE = { name: "Status area" } as const;

/** The status line in `container`, to say it is absent; `getByRole` says it is there. */
function statusLineIn(container: HTMLElement): HTMLElement | null {
  return within(container).queryByRole("region", STATUS_LINE);
}

describe("a group's header actions", () => {
  it("offers POP OUT on a main-grid group", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    renderActions(api, panel.group);

    await user.click(screen.getByRole("button", { name: "POP OUT" }));

    expect([screen.queryByRole("button", { name: "DOCK BACK" }), opened.length]).toEqual([null, 1]);
  });

  it("offers DOCK BACK on a popout's group", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    await poppedOut(api, panel.group, opened);
    renderActions(api, panel.group);

    expect([
      panel.group.api.location.type,
      screen.getByRole("button", { name: "DOCK BACK" }).textContent,
      screen.queryByRole("button", { name: "POP OUT" }),
    ]).toEqual(["popout", "DOCK BACK", null]);
  });

  it("gives its popout's focus to the next group's shown tab at DOCK BACK of a split popout's group", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const moved = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: panel },
    });
    const popout = await poppedOut(api, panel.group, opened);
    // LIST TEST to the right of TEST PATTERN in the popout, a group of its own.
    act(() => {
      moved.api.moveTo({ group: panel.group, position: "right" });
    });
    renderActions(api, moved.group);

    await user.click(screen.getByRole("button", { name: "DOCK BACK" }));

    expect([moved.group.api.location.type, focusIn(popout)]).toEqual(["grid", "tab test-pattern"]);
  });

  it("reads PENDING, held back, until its window opens, and opens no second window", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    renderActions(api, panel.group);

    await user.click(screen.getByRole("button", { name: "POP OUT" }));
    const pending = screen.getByRole("button", { name: "PENDING" });
    await user.click(pending);
    const whilePending = [pending.getAttribute("aria-disabled"), opened.length];
    await act(async () => {
      nthPopout(opened, 0).load();
      await Promise.resolve();
    });

    expect([whilePending, screen.queryByRole("button", { name: "PENDING" })]).toEqual([
      ["true", 1],
      null,
    ]);
  });

  it("turns to POP OUT as its own group docks back from a popout", async () => {
    const { opened } = popoutWindows();
    const first = dockFixture();
    const tab = first.api.addPanel({ id: "test-pattern", component: "test-pattern" });
    first.api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: tab },
    });
    await poppedOut(first.api, tab, opened);
    // Restored with no grid reference group, the popout's group is the one that docks back.
    const saved = first.api.toJSON();
    const restored = {
      ...saved,
      popoutGroups: (saved.popoutGroups ?? []).map(
        ({ gridReferenceGroup: _dropped, ...rest }) => rest,
      ),
    };
    const { api } = dockFixture();
    vi.useFakeTimers();
    api.fromJSON(restored);
    await vi.advanceTimersByTimeAsync(0);
    const popout = nthPopout(opened, 1);
    popout.second.window.dispatchEvent(new Event("load"));
    await vi.advanceTimersByTimeAsync(0);
    const group = api.getPanel("test-pattern")?.group;
    if (group === undefined) {
      throw new Error("the restored layout holds TEST PATTERN");
    }
    renderActions(api, group);
    const actions = { name: /^(?:POP OUT|DOCK BACK)$/u };
    const before = screen.getByRole("button", actions).textContent;
    act(() => {
      popout.second.window.dispatchEvent(new Event("beforeunload"));
    });

    expect([
      before,
      group.api.location.type,
      screen.getByRole("button", actions).textContent,
    ]).toEqual(["DOCK BACK", "grid", "POP OUT"]);
  });

  it("offers nothing on the hidden group a popout left", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    api.addPanel({ id: "list-test", component: "list-test", position: { direction: "right" } });
    const source = panel.group;
    await poppedOut(api, source, opened);
    const actions = renderActions(api, source);

    expect([
      source.api.isVisible,
      source.panels.length,
      within(actions).queryByRole("button"),
    ]).toEqual([false, 0, null]);
  });

  it("moves the focus into the popout", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    renderActions(api, panel.group);

    await user.click(screen.getByRole("button", { name: "POP OUT" }));
    const popout = nthPopout(opened, 0);
    await act(async () => {
      popout.load();
      await Promise.resolve();
    });
    const focused = popout.second.window.document.activeElement;

    expect([focused?.getAttribute("role"), focused?.textContent]).toEqual([
      "tab",
      expect.stringContaining("test-pattern"),
    ]);
  });

  it("opens no second window from the tab's menu while the header's is pending", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    api.addPanel({ id: "list-test", component: "list-test", position: { referencePanel: panel } });
    const target = { api, panel };
    // The menu, opened before the header's press, and chosen while it reads PENDING.
    const menuPopOut = tabMenuItems(target, createViewLock(false)).find(
      (item) => item.label === "POP OUT",
    );
    renderActions(api, panel.group);
    await user.click(screen.getByRole("button", { name: "POP OUT" }));
    if (menuPopOut === undefined) {
      throw new Error("the main grid's tab offers POP OUT");
    }
    menuPopOut.run();
    const labels = tabMenuItems(target, createViewLock(false)).map((item) => item.label);

    expect([opened.length, labels]).toEqual([1, ["HIDE"]]);
  });

  it("reads PENDING for DOCK BACK, docking nothing back, while a tab pops out of its popout", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const tab = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const other = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: tab },
    });
    const first = popOut(api, tab.group);
    nthPopout(opened, 0).load();
    await first;
    renderActions(api, tab.group);
    // LIST TEST, one tab of the popout's two, on its way into a window of its own.
    let second = Promise.resolve(false);
    act(() => {
      second = popOut(api, other);
    });
    const pending = screen.getByRole("button", { name: "PENDING" });
    const held = pending.getAttribute("aria-disabled");
    await user.click(pending);
    const whileOpening = [nthPopout(opened, 0).closes(), tab.group.api.location.type];
    await act(async () => {
      nthPopout(opened, 1).load();
      await second;
    });

    expect([
      held,
      whileOpening,
      screen.getByRole("button", { name: "DOCK BACK" }).getAttribute("aria-disabled"),
    ]).toEqual(["true", [0, "popout"], null]);
  });

  it("puts the status line on a popout's top-right group alone", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const left = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const topRight = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: left },
    });
    const bottomRight = api.addPanel({
      id: "test-pattern-2",
      component: "test-pattern",
      position: { referencePanel: left },
    });
    await poppedOut(api, left.group, opened);
    // Split inside the popout: LIST TEST to the right, and TEST PATTERN 2 below it.
    topRight.api.moveTo({ group: left.group, position: "right" });
    bottomRight.api.moveTo({ group: topRight.group, position: "bottom" });
    laidOut(left.group, { x: 0, y: 0, width: 400, height: 800 });
    laidOut(topRight.group, { x: 400, y: 0, width: 400, height: 400 });
    laidOut(bottomRight.group, { x: 400, y: 400, width: 400, height: 400 });

    const [leftActions, topRightActions, bottomRightActions] = [left, topRight, bottomRight].map(
      (panel) => renderActions(api, panel.group),
    );
    if (leftActions === undefined || topRightActions === undefined) {
      throw new Error("each group's actions are rendered");
    }

    expect([
      statusLineIn(leftActions),
      within(topRightActions).getByRole("region", STATUS_LINE).getAttribute("aria-label"),
      bottomRightActions === undefined ? undefined : statusLineIn(bottomRightActions),
    ]).toEqual([null, "Status area", null]);
  });

  it("puts none in the main window", () => {
    popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });

    expect(statusLineIn(renderActions(api, panel.group))).toBeNull();
  });

  it("moves the status line to the group that comes to hold the corner", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const left = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const right = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: left },
    });
    await poppedOut(api, left.group, opened);
    right.api.moveTo({ group: left.group, position: "right" });
    laidOut(left.group, { x: 0, y: 0, width: 400, height: 800 });
    laidOut(right.group, { x: 400, y: 0, width: 400, height: 800 });
    const container = renderActions(api, left.group);
    const before = statusLineIn(container);
    // LIST TEST back beside TEST PATTERN: its group goes, and the left one fills the window.
    await act(async () => {
      right.api.moveTo({ group: left.group });
      await Promise.resolve();
    });

    expect([
      before,
      within(container).getByRole("region", STATUS_LINE).getAttribute("aria-label"),
    ]).toEqual([null, "Status area"]);
  });

  it("finds the corner again as the popout's window is resized", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const left = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const right = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: left },
    });
    const popout = await poppedOut(api, left.group, opened);
    right.api.moveTo({ group: left.group, position: "right" });
    // Not laid out yet: every box at one place, where the first group holds the corner.
    const [leftActions, rightActions] = [left, right].map((panel) =>
      renderActions(api, panel.group),
    );
    if (leftActions === undefined || rightActions === undefined) {
      throw new Error("each group's actions are rendered");
    }
    const before = [
      statusLineIn(leftActions)?.getAttribute("aria-label"),
      statusLineIn(rightActions),
    ];
    laidOut(left.group, { x: 0, y: 0, width: 400, height: 800 });
    laidOut(right.group, { x: 400, y: 0, width: 400, height: 800 });
    vi.useFakeTimers();
    // Dockview tells a popout's resize once it has rested, 100 ms on.
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("resize"));
      await vi.advanceTimersByTimeAsync(100);
    });

    expect([
      before,
      statusLineIn(leftActions),
      within(rightActions).getByRole("region", STATUS_LINE).getAttribute("aria-label"),
    ]).toEqual([["Status area", null], null, "Status area"]);
  });

  it("offers neither POP OUT nor DOCK BACK while locked", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const main = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const popped = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { direction: "right" },
    });
    await poppedOut(api, popped.group, opened);
    const lock = createViewLock(true);
    renderActions(api, main.group, lock);
    renderActions(api, popped.group, lock);

    expect([
      screen.queryByRole("button", { name: "POP OUT" }),
      screen.queryByRole("button", { name: "DOCK BACK" }),
    ]).toEqual([null, null]);
  });

  it("moves the focus to the shown tab when the lock removes a focused POP OUT", () => {
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const lock = createViewLock(false);
    renderActions(api, panel.group, lock);
    // Where Tab from the strip would put it: pressing it would pop the group out.
    screen.getByRole("button", { name: "POP OUT" }).focus();
    act(() => {
      lock.set(true);
    });

    expect(screen.getByRole("tab", { name: "test-pattern" })).toHaveFocus();
  });

  it("keeps PENDING, held back, as the lock comes while its window opens", async () => {
    const user = userEvent.setup();
    popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const lock = createViewLock(false);
    renderActions(api, panel.group, lock);
    await user.click(screen.getByRole("button", { name: "POP OUT" }));
    act(() => {
      lock.set(true);
    });

    expect(screen.getByRole("button", { name: "PENDING" }).getAttribute("aria-disabled")).toBe(
      "true",
    );
  });

  it("keeps the focus on PENDING as the lock comes while its window opens", async () => {
    const user = userEvent.setup();
    popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const lock = createViewLock(false);
    renderActions(api, panel.group, lock);
    await user.click(screen.getByRole("button", { name: "POP OUT" }));
    act(() => {
      lock.set(true);
    });

    expect(screen.getByRole("button", { name: "PENDING" })).toHaveFocus();
  });

  it("moves the focus to the shown tab when a popout fails to open under the lock", async () => {
    // A window main's handler denied: `window.open` answers `null`.
    vi.stubGlobal("open", () => null);
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const lock = createViewLock(false);
    renderActions(api, panel.group, lock);
    screen.getByRole("button", { name: "POP OUT" }).focus();
    let done = Promise.resolve(false);
    // Pressed, then locked before Dockview answers: the action stands as PENDING, focused.
    act(() => {
      done = popOut(api, panel.group);
      lock.set(true);
    });
    await act(async () => {
      await done;
    });

    expect(screen.getByRole("tab", { name: "test-pattern" })).toHaveFocus();
  });

  it("keeps the popout's status line while locked", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    await poppedOut(api, panel.group, opened);
    laidOut(panel.group, { x: 0, y: 0, width: 800, height: 600 });

    expect(
      within(renderActions(api, panel.group, createViewLock(true)))
        .getByRole("region", STATUS_LINE)
        .getAttribute("aria-label"),
    ).toBe("Status area");
  });
});

describe("a group's POP OUT whose window did not open (plan W07, W07.T5.b)", () => {
  it("is told to the layout bar's watch, once", async () => {
    const user = userEvent.setup();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    // A window main's handler denied: `window.open` answers `null`.
    vi.stubGlobal("open", () => null);
    onTestFinished(openDockDocument(document));
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    const group = ready?.api.getPanel("list-test")?.group;
    if (ready === undefined || group === undefined) {
      throw new Error("the dock is ready once it has rendered, LIST TEST in a group");
    }
    const told: string[] = [];
    onTestFinished(
      ready.controller.watchOutcomes((outcome) => {
        told.push(`${outcome.standing}: ${outcome.text}`);
      }),
    );

    await user.click(within(group.element).getByRole("button", { name: "POP OUT" }));

    await vi.waitFor(() => {
      expect(told).toEqual(["fault: LIST TEST NOT POPPED OUT: its window did not open"]);
    });
  });
});
