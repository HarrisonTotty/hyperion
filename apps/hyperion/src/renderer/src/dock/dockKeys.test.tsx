import { fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi } from "dockview-react";
import { describe, expect, it, onTestFinished } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { watchDockKeys } from "./dockKeys";

/**
 * Three groups left to right, `a`, `b` and `c`, the first holding a second tab, `a2`, behind `a`,
 * with the dock's keys on the test's document.
 */
function threeGroups(): DockviewApi {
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
  onTestFinished(watchDockKeys(document, api));
  return api;
}

/** The visible tab of the group holding panel `id`. */
function shownTab(api: DockviewApi, id: string): HTMLElement {
  const tab = api
    .getPanel(id)
    ?.group.element.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  if (tab === null || tab === undefined) {
    throw new Error(`panel ${id}'s group shows a tab`);
  }
  return tab;
}

describe("watchDockKeys", () => {
  it("focuses the next group's tab on F6", async () => {
    const user = userEvent.setup();
    const api = threeGroups();
    shownTab(api, "a").focus();

    await user.keyboard("{F6}");

    expect(document.activeElement).toBe(shownTab(api, "b"));
  });

  it("goes back on Shift+F6, wrapping", async () => {
    const user = userEvent.setup();
    const api = threeGroups();
    shownTab(api, "a").focus();

    await user.keyboard("{Shift>}{F6}{/Shift}");

    expect(document.activeElement).toBe(shownTab(api, "c"));
  });

  it("shows the next tab of the focused group on Ctrl+]", async () => {
    const user = userEvent.setup();
    const api = threeGroups();
    shownTab(api, "a").focus();

    await user.keyboard("{Control>}]{/Control}");

    expect([api.getPanel("a")?.group.activePanel?.id, document.activeElement]).toEqual([
      "a2",
      shownTab(api, "a2"),
    ]);
  });

  it("leaves Ctrl with the + key at BracketRight to Zoom In", () => {
    const api = threeGroups();
    shownTab(api, "a").focus();

    // German QWERTZ's `+` key, which user-event's US layout cannot type.
    const handled = !fireEvent.keyDown(shownTab(api, "a"), {
      key: "+",
      code: "BracketRight",
      ctrlKey: true,
    });

    expect([handled, api.getPanel("a")?.group.activePanel?.id]).toEqual([false, "a"]);
  });

  it("leaves Ctrl+] in a text field alone", async () => {
    const user = userEvent.setup();
    const api = threeGroups();
    const field = document.body.appendChild(document.createElement("input"));
    onTestFinished(() => {
      field.remove();
    });
    field.focus();

    await user.keyboard("{Control>}]{/Control}");

    expect([document.activeElement, api.getPanel("a")?.group.activePanel?.id]).toEqual([
      field,
      "a",
    ]);
  });
});
