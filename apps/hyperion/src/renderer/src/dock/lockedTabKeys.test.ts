import type { DockviewApi } from "dockview-react";
import { describe, expect, it, onTestFinished } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { guardLockedTabKeys } from "./lockedTabKeys";
import { createViewLock, type ViewLock } from "./viewLock";

/** A dock of `TEST PATTERN` and `LIST TEST` as two tabs of one group, `LIST TEST` shown. */
function twoTabs(): { readonly api: DockviewApi; readonly element: HTMLElement } {
  const { api, element } = dockFixture();
  const pattern = api.addPanel({ id: "test-pattern", component: "test-pattern" });
  api.addPanel({ id: "list-test", component: "list-test", position: { referencePanel: pattern } });
  return { api, element };
}

/** The tab of the panel `id` in `root`, which Dockview gives its ID in a data attribute. */
function tabOf(root: ParentNode, title: string): HTMLElement {
  const tab = [...root.querySelectorAll<HTMLElement>(".dv-tab")].find(
    (each) => each.textContent.trim() === title,
  );
  if (tab === undefined) {
    throw new Error(`no tab reads ${title}`);
  }
  return tab;
}

/** Presses `key` on `target`, as the keyboard does on the focused element. */
function press(target: EventTarget, key: string): void {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** Guards `document` with `lock` until the test ends. */
function guarded(document: Document, lock: ViewLock): void {
  onTestFinished(guardLockedTabKeys(document, lock));
}

describe("the tab strip's keys under the lock (plan W04, W04.T2)", () => {
  it("stops Delete and Backspace on a focused tab while locked", () => {
    const { api, element } = twoTabs();
    guarded(document, createViewLock(true));
    press(tabOf(element, "list-test"), "Delete");
    press(tabOf(element, "test-pattern"), "Backspace");

    expect(api.panels.map((panel) => panel.id)).toEqual(["test-pattern", "list-test"]);
  });

  it("stops Delete on a tab in a second window's document", async () => {
    const { opened } = popoutWindows();
    const { api, element } = twoTabs();
    const pattern = api.getPanel("test-pattern");
    if (pattern === undefined) {
      throw new Error("the dock holds TEST PATTERN");
    }
    const popout = await poppedOut(api, pattern.group, opened);
    guarded(popout.second.document, createViewLock(true));
    press(tabOf(popout.second.document, "list-test"), "Delete");

    expect([
      api.panels.map((panel) => panel.id),
      element.querySelectorAll(".dv-tab").length,
    ]).toEqual([["test-pattern", "list-test"], 0]);
  });

  it("lets Enter, Space and the arrows through while locked", () => {
    const { api, element } = twoTabs();
    guarded(document, createViewLock(true));
    const pattern = tabOf(element, "test-pattern");
    press(pattern, "Enter");
    const afterEnter = api.getPanel("test-pattern")?.api.isActive;
    press(tabOf(element, "list-test"), " ");
    const afterSpace = api.getPanel("list-test")?.api.isActive;
    const arrow = new KeyboardEvent("keydown", {
      key: "ArrowLeft",
      bubbles: true,
      cancelable: true,
    });
    tabOf(element, "list-test").dispatchEvent(arrow);

    expect([afterEnter, afterSpace, arrow.defaultPrevented]).toEqual([true, true, true]);
  });

  it("lets Delete through in a panel's text field", () => {
    const { api } = twoTabs();
    guarded(document, createViewLock(true));
    const field = document.createElement("input");
    api.getPanel("list-test")?.view.content.element.append(field);
    const heard: string[] = [];
    const listen = (event: KeyboardEvent): void => {
      heard.push(event.key);
    };
    document.addEventListener("keydown", listen);
    onTestFinished(() => {
      document.removeEventListener("keydown", listen);
    });
    press(field, "Delete");

    expect([heard, api.panels.length]).toEqual([["Delete"], 2]);
  });

  it("lets Delete through once unlocked", () => {
    const { api, element } = twoTabs();
    const lock = createViewLock(true);
    guarded(document, lock);
    lock.set(false);
    press(tabOf(element, "list-test"), "Delete");

    expect(api.panels.map((panel) => panel.id)).toEqual(["test-pattern"]);
  });
});
