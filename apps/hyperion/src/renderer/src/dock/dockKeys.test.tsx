import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi } from "dockview-react";
import { describe, expect, it, onTestFinished } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { renderOverlayOf } from "../test/renderOverlay";
import { watchDockKeys } from "./dockKeys";

/**
 * Four groups left to right, `A` (with `A2` behind it), `Z`, `B` and `C`, `Z` made last, so that
 * the grid's order is not the order the groups were made in; the dock's keys on the test's document.
 */
function fourGroups(): DockviewApi {
  const { api } = dockFixture();
  api.addPanel({ id: "a", component: "x", title: "A" });
  api.addPanel({ id: "a2", component: "x", title: "A2", position: { referencePanel: "a" } });
  api.getPanel("a")?.api.setActive();
  api.addPanel({
    id: "b",
    component: "x",
    title: "B",
    position: { referencePanel: "a", direction: "right" },
  });
  api.addPanel({
    id: "c",
    component: "x",
    title: "C",
    position: { referencePanel: "b", direction: "right" },
  });
  api.addPanel({
    id: "z",
    component: "x",
    title: "Z",
    position: { referencePanel: "b", direction: "left" },
  });
  onTestFinished(watchDockKeys(document, api));
  return api;
}

describe("watchDockKeys", () => {
  it("focuses the next group's tab on F6", async () => {
    const user = userEvent.setup();
    fourGroups();
    screen.getByRole("tab", { name: "A" }).focus();

    await user.keyboard("{F6}");

    expect(screen.getByRole("tab", { name: "Z" })).toHaveFocus();
  });

  it("steps from the content of a panel rendered always, not from the active group", async () => {
    const user = userEvent.setup();
    const api = fourGroups();
    const c = api.getPanel("c");
    if (c === undefined) {
      throw new Error("the dock shows C");
    }
    // As a GPU panel renders, its content in Dockview's overlay, beside the grid.
    c.api.setRenderer("always");
    renderOverlayOf(c).focus();
    api.getPanel("a")?.group.api.setActive();

    await user.keyboard("{F6}");

    // From C, wrapping, where the active group's step would give Z.
    expect(screen.getByRole("tab", { name: "A" })).toHaveFocus();
  });

  it("steps past the place a popped-out group leaves in the main grid", async () => {
    const user = userEvent.setup();
    const { opened } = popoutWindows();
    const api = fourGroups();
    const z = api.getPanel("z");
    if (z === undefined) {
      throw new Error("the four groups hold Z");
    }
    await poppedOut(api, z.group, opened);
    screen.getByRole("tab", { name: "A" }).focus();

    await user.keyboard("{F6}");

    expect(screen.getByRole("tab", { name: "B" })).toHaveFocus();
  });

  it("leaves another window's tabs alone on Ctrl+] with no tab focused", async () => {
    const { opened } = popoutWindows();
    const api = fourGroups();
    const z = api.getPanel("z");
    const a = api.getPanel("a");
    if (z === undefined || a === undefined) {
      throw new Error("the four groups hold Z and A");
    }
    const popout = await poppedOut(api, z.group, opened);
    onTestFinished(watchDockKeys(popout.second.document, api));
    const user = userEvent.setup({ document: popout.second.document });
    // A's group in the main window is the dock's active group, the popout's focus on its body.
    a.api.setActive();

    await user.keyboard("{Control>}]{/Control}");

    expect(screen.getByRole("tab", { name: "A" })).toHaveAttribute("aria-selected", "true");
  });

  it("goes back on Shift+F6, wrapping", async () => {
    const user = userEvent.setup();
    fourGroups();
    screen.getByRole("tab", { name: "A" }).focus();

    await user.keyboard("{Shift>}{F6}{/Shift}");

    expect(screen.getByRole("tab", { name: "C" })).toHaveFocus();
  });

  it("shows the next tab of the focused group on Ctrl+]", async () => {
    const user = userEvent.setup();
    fourGroups();
    screen.getByRole("tab", { name: "A" }).focus();

    await user.keyboard("{Control>}]{/Control}");

    expect(screen.getByRole("tab", { name: "A2", selected: true })).toHaveFocus();
  });

  it("shows the previous tab of the focused group on Ctrl+[, wrapping", async () => {
    const user = userEvent.setup();
    fourGroups();
    screen.getByRole("tab", { name: "A" }).focus();

    await user.keyboard("{Control>}[[{/Control}");

    expect(screen.getByRole("tab", { name: "A2", selected: true })).toHaveFocus();
  });

  it("leaves Ctrl with the + key at BracketRight to Zoom In", async () => {
    // German QWERTZ, where the `+` key stands at `BracketRight`.
    const user = userEvent.setup({ keyboardMap: [{ code: "BracketRight", key: "+" }] });
    fourGroups();
    screen.getByRole("tab", { name: "A" }).focus();

    await user.keyboard("{Control>}[BracketRight]{/Control}");

    expect(screen.getByRole("tab", { name: "A", selected: true })).toHaveFocus();
  });

  it("leaves Ctrl+] in a text field alone", async () => {
    const user = userEvent.setup();
    const api = fourGroups();
    // A field in panel A's own content, in the group the press would act on.
    const content = api.getPanel("a")?.view.content.element;
    if (content === undefined) {
      throw new Error("panel A has its content");
    }
    const field = content.appendChild(document.createElement("input"));
    field.focus();

    await user.keyboard("{Control>}]{/Control}");

    expect([field, screen.getByRole("tab", { name: "A", selected: true })]).toEqual([
      document.activeElement,
      expect.anything(),
    ]);
  });
});
