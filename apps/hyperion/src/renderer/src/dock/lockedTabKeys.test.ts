import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi } from "dockview-react";
import { describe, expect, it, onTestFinished } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { nthPopout, popoutWindows } from "../test/popoutWindows";
import { guardLockedTabKeys } from "./lockedTabKeys";
import { popOut } from "./popouts";
import { createViewLock, type ViewLock } from "./viewLock";

/** A dock of `TEST PATTERN` and `LIST TEST` as two tabs of one group, `LIST TEST` shown. */
function twoTabs(): DockviewApi {
  const { api } = dockFixture();
  const pattern = api.addPanel({ id: "test-pattern", component: "test-pattern" });
  api.addPanel({ id: "list-test", component: "list-test", position: { referencePanel: pattern } });
  return api;
}

/** The IDs of the dock's panels, the hidden ones gone. */
function panelIds(api: DockviewApi): ReadonlyArray<string> {
  return api.panels.map((panel) => panel.id);
}

/** Guards `document` with `lock` until the test ends. */
function guarded(document: Document, lock: ViewLock): void {
  onTestFinished(guardLockedTabKeys(document, lock));
}

describe("the tab strip's keys under the lock (plan W04, W04.T2)", () => {
  it.each(["Delete", "Backspace"])(
    "stops Delete and Backspace on a focused tab while locked: %s",
    async (key) => {
      const user = userEvent.setup();
      const api = twoTabs();
      guarded(document, createViewLock(true));
      screen.getByRole("tab", { name: "list-test" }).focus();

      await user.keyboard(`{${key}}`);

      expect(panelIds(api)).toEqual(["test-pattern", "list-test"]);
    },
  );

  it("stops Delete on a tab in a second window's document", async () => {
    // Held, so that jsdom's own late `load` lays nothing out again under the focus.
    const { opened } = popoutWindows({ holdLoad: true });
    const api = twoTabs();
    const pattern = api.getPanel("test-pattern");
    if (pattern === undefined) {
      throw new Error("the dock holds TEST PATTERN");
    }
    const done = popOut(api, pattern.group);
    const popout = nthPopout(opened, 0);
    popout.load();
    if (!(await done)) {
      throw new Error("the group pops out");
    }
    guarded(popout.second.document, createViewLock(true));
    const user = userEvent.setup({ document: popout.second.document });
    within(popout.second.document.body).getByRole("tab", { name: "list-test" }).focus();

    await user.keyboard("{Delete}");

    expect(panelIds(api)).toEqual(["test-pattern", "list-test"]);
  });

  it.each([
    { name: "Enter", keys: "{Enter}" },
    { name: "Space", keys: " " },
  ])(
    "lets Enter, Space and the arrows through while locked: $name shows the focused tab",
    async ({ keys }) => {
      const user = userEvent.setup();
      twoTabs();
      guarded(document, createViewLock(true));
      screen.getByRole("tab", { name: "test-pattern" }).focus();

      await user.keyboard(keys);

      expect(screen.getByRole("tab", { name: "test-pattern" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    },
  );

  it("lets Enter, Space and the arrows through while locked: ArrowLeft moves the focus", async () => {
    const user = userEvent.setup();
    twoTabs();
    guarded(document, createViewLock(true));
    screen.getByRole("tab", { name: "list-test" }).focus();

    await user.keyboard("{ArrowLeft}");

    expect(screen.getByRole("tab", { name: "test-pattern" })).toHaveFocus();
  });

  it("lets Delete through in a panel's text field", async () => {
    const user = userEvent.setup();
    const api = twoTabs();
    guarded(document, createViewLock(true));
    const field = document.createElement("input");
    api.getPanel("list-test")?.view.content.element.append(field);
    await user.click(field);

    await user.keyboard("ab{ArrowLeft}{Delete}");

    expect(field).toHaveValue("a");
  });

  it("lets Delete through once unlocked", async () => {
    const user = userEvent.setup();
    const api = twoTabs();
    const lock = createViewLock(true);
    guarded(document, lock);
    lock.set(false);
    screen.getByRole("tab", { name: "list-test" }).focus();

    await user.keyboard("{Delete}");

    expect(panelIds(api)).toEqual(["test-pattern"]);
  });
});
