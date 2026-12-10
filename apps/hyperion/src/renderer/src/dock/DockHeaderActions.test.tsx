import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { secondWindow } from "../test/secondWindow";
import { DockHeaderActions } from "./DockHeaderActions";

/** Renders `group`'s header actions, as Dockview does in its header. */
function renderActions(api: DockviewApi, group: DockviewGroupPanel): void {
  render(
    <DockHeaderActions
      api={group.api}
      containerApi={api}
      group={group}
      panels={group.panels}
      activePanel={group.activePanel}
      isGroupActive
      headerPosition="top"
    />,
  );
}

/** Stubs `window.open` to answer with a second window, counting the times it is opened. */
function popoutWindow(): { readonly window: Window; readonly opens: () => number } {
  const second = secondWindow();
  let opens = 0;
  vi.stubGlobal("open", (_url: string, name: string) => {
    opens += 1;
    second.window.name = name;
    return second.window;
  });
  return { window: second.window, opens: () => opens };
}

describe("a group's header actions", () => {
  it("offers POP OUT on a main-grid group", async () => {
    const user = userEvent.setup();
    const popout = popoutWindow();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    renderActions(api, panel.group);

    const button = screen.getByRole("button", { name: "POP OUT" });
    await user.click(button);

    expect([screen.queryByRole("button", { name: "DOCK BACK" }), popout.opens()]).toEqual([
      null,
      1,
    ]);
  });

  it("offers DOCK BACK on a popout's group", async () => {
    const popout = popoutWindow();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const done = api.addPopoutGroup(panel.group);
    popout.window.dispatchEvent(new Event("load"));
    await act(async () => {
      await done;
    });
    renderActions(api, panel.group);

    expect([
      panel.group.api.location.type,
      screen.getByRole("button", { name: "DOCK BACK" }).textContent,
      screen.queryByRole("button", { name: "POP OUT" }),
    ]).toEqual(["popout", "DOCK BACK", null]);
  });
});
