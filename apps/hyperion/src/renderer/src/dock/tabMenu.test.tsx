import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { IDockviewPanel } from "dockview-react";

import { dockFixture } from "../test/dockFixture";
import { nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { popOut } from "./popouts";
import { tabMenuItems } from "./tabMenu";

/** The labels of `panel`'s tab's menu, in order, the view locked where `locked` says so. */
function labelsOf(
  api: Parameters<typeof tabMenuItems>[0]["api"],
  panel: IDockviewPanel,
  locked = false,
): string[] {
  return tabMenuItems(
    {
      api,
      panel,
      group: panel.group,
      event: new MouseEvent("contextmenu"),
    },
    locked,
  ).map((item) => ("label" in item ? item.label : ""));
}

describe("a tab's menu", () => {
  it("offers HIDE, which hides the panel at its place", async () => {
    const user = userEvent.setup();
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }

    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    await user.click(screen.getByRole("menuitem", { name: "HIDE" }));

    expect([
      screen.queryByRole("tab", { name: "LIST TEST" }),
      ready.controller.hiddenPlaces.has("list-test"),
    ]).toEqual([null, true]);
  });

  it("offers POP OUT but not DOCK BACK on a main-grid tab", () => {
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });

    expect(labelsOf(api, panel)).toEqual(["POP OUT", "HIDE"]);
  });

  it("offers DOCK BACK but not POP OUT on a popout's only tab", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    await poppedOut(api, panel, opened);

    expect(labelsOf(api, panel)).toEqual(["DOCK BACK", "HIDE"]);
  });

  it("offers both on one tab of several in a popout", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    api.addPanel({ id: "list-test", component: "list-test", position: { referencePanel: panel } });
    await poppedOut(api, panel.group, opened);

    expect(labelsOf(api, panel)).toEqual(["POP OUT", "DOCK BACK", "HIDE"]);
  });

  it("offers neither while another tab of its popout pops out", async () => {
    const { opened } = popoutWindows({ holdLoad: true });
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const other = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { referencePanel: panel },
    });
    const first = popOut(api, panel.group);
    nthPopout(opened, 0).load();
    await first;
    const second = popOut(api, other);
    const whileOpening = labelsOf(api, panel);
    // The second window loads, the tab's group leaving the opening state: TEST PATTERN is then all
    // its popout holds, so its menu docks it back.
    nthPopout(opened, 1).load();
    await second;

    expect([whileOpening, labelsOf(api, panel)]).toEqual([["HIDE"], ["DOCK BACK", "HIDE"]]);
  });

  it("offers nothing while locked", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const main = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const popped = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { direction: "right" },
    });
    await poppedOut(api, popped.group, opened);

    expect([labelsOf(api, main, true), labelsOf(api, popped, true)]).toEqual([[], []]);
  });
});
