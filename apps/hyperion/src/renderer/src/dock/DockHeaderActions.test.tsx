import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { DockHeaderActions } from "./DockHeaderActions";
import { popOut } from "./popouts";
import { tabMenuItems } from "./tabMenu";

/**
 * Renders `group`'s header actions, as Dockview does in its header.
 *
 * @returns The element they stand in.
 */
function renderActions(api: DockviewApi, group: DockviewGroupPanel): HTMLElement {
  return render(
    <DockHeaderActions
      api={group.api}
      containerApi={api}
      group={group}
      panels={group.panels}
      activePanel={group.activePanel}
      isGroupActive
      headerPosition="top"
    />,
  ).container;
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
    const params = { api, panel, group: panel.group, event: new MouseEvent("contextmenu") };
    // The menu, opened before the header's press, and chosen while it reads PENDING.
    const menuPopOut = tabMenuItems(params).find(
      (item) => "label" in item && item.label === "POP OUT",
    );
    renderActions(api, panel.group);
    await user.click(screen.getByRole("button", { name: "POP OUT" }));
    if (menuPopOut === undefined || !("action" in menuPopOut)) {
      throw new Error("the main grid's tab offers POP OUT");
    }
    menuPopOut.action();
    const labels = tabMenuItems(params).map((item) => ("label" in item ? item.label : ""));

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
    act(() => {
      void popOut(api, other);
    });
    const pending = screen.getByRole("button", { name: "PENDING" });
    const held = pending.getAttribute("aria-disabled");
    await user.click(pending);
    const whileOpening = [nthPopout(opened, 0).closes(), tab.group.api.location.type];
    await act(async () => {
      nthPopout(opened, 1).load();
      await Promise.resolve();
    });

    expect([
      held,
      whileOpening,
      screen.getByRole("button", { name: "DOCK BACK" }).getAttribute("aria-disabled"),
    ]).toEqual(["true", [0, "popout"], null]);
  });
});
