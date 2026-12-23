import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { nthPopout, popoutWindows } from "../test/popoutWindows";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { blurWindow } from "../test/windowBlur";
import { DOCK_ANNOUNCEMENTS_LABEL, VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { openDockDocument } from "./dockDocuments";
import { popOut } from "./popouts";
import { keptLayout } from "./savedDockview";
import { createViewLock, ViewLockContext } from "./viewLock";

/** A development build's dock, rendered and ready. */
/**
 * The main window's document opened as a dock document, as `main.tsx` opens it, so that the dock's
 * output and the tab menus' listener stand in it; its canvas warm-up gets no context.
 */
function openedMain(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onTestFinished(openDockDocument(document));
}

async function readyDock(): Promise<DockReady> {
  openedMain();
  const onReady = vi.fn<(dock: DockReady) => void>();
  render(<Dock developmentBuild onReady={onReady} />);
  await act(async () => undefined);
  const ready = onReady.mock.calls[0]?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return ready;
}

describe("DockTab", () => {
  it("hides its panel by HIDE", async () => {
    const user = userEvent.setup();
    const dock = await readyDock();

    await user.click(
      within(screen.getByRole("tab", { name: "LIST TEST" })).getByRole("button", { name: "HIDE" }),
    );

    expect([
      screen.queryByRole("tab", { name: "LIST TEST" }),
      dock.controller.hiddenPlaces.has("list-test"),
    ]).toEqual([null, true]);
  });

  it("follows its panel's title as it changes", async () => {
    const dock = await readyDock();

    act(() => {
      dock.api.getPanel("list-test")?.api.setTitle("RENAMED");
    });

    expect(
      within(screen.getByRole("tab", { name: "RENAMED" })).getByText("RENAMED"),
    ).toBeInTheDocument();
  });

  it("shows its title with its copy's number", async () => {
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }

    // A layout holding copy 2 under a stale title, which the load titles from the registry.
    await act(async () => {
      ready.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        title: "OLD NAME",
        position: { referencePanel: "test-pattern" },
      });
      ready.controller.restore({
        version: 1,
        dockview: keptLayout(ready.api.toJSON()),
        hiddenPlaces: {},
        activePreset: null,
        locked: false,
        basePreset: null,
        previous: null,
      });
    });

    expect(
      within(screen.getByRole("tab", { name: "TEST PATTERN 2" })).getByText("TEST PATTERN 2"),
    ).toBeInTheDocument();
  });

  it("shows no HIDE while locked", async () => {
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(
      <ViewLockContext value={createViewLock(true)}>
        <Dock developmentBuild onReady={onReady} />
      </ViewLockContext>,
    );
    await act(async () => undefined);

    expect(
      within(screen.getByRole("tab", { name: "LIST TEST" })).queryByRole("button", {
        name: "HIDE",
      }),
    ).toBeNull();
  });
});

describe("the tab's own menu (plan W07, W07.T4)", () => {
  it("opens the tab's menu at a contextmenu with the focus in it", async () => {
    const user = userEvent.setup();
    await readyDock();
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    const menu = screen.getByRole("menu", { name: "LIST TEST" });

    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
    ).toEqual(["POP OUT", "MOVECTRL+M", "HIDEDELETE"]);
    expect(within(menu).getByRole("menuitem", { name: "POP OUT" })).toHaveFocus();
  });

  it("opens it from a focused tab's Shift+F10", async () => {
    await readyDock();
    const tab = screen.getByRole("tab", { name: "LIST TEST" });
    tab.focus();
    // Chromium sends Shift+F10, and the menu key, as a `contextmenu` on the focused element.
    act(() => {
      tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });

    expect(
      within(screen.getByRole("menu", { name: "LIST TEST" })).getByRole("menuitem", {
        name: "POP OUT",
      }),
    ).toHaveFocus();
  });

  it("hides its panel by the menu's HIDE", async () => {
    const user = userEvent.setup();
    const ready = await readyDock();
    const tab = screen.getByRole("tab", { name: "LIST TEST" });
    tab.focus();
    act(() => {
      tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
    });
    await user.keyboard("{End}{Enter}");

    expect([
      screen.queryByRole("tab", { name: "LIST TEST" }),
      screen.queryByRole("menu"),
      ready.controller.hiddenPlaces.has("list-test"),
    ]).toEqual([null, null, true]);
  });

  it("gives the focus back to its tab on Escape", async () => {
    const user = userEvent.setup();
    await readyDock();
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("tab", { name: "LIST TEST" })).toHaveFocus();
  });

  it("opens no menu while locked and announces the refusal", async () => {
    const user = userEvent.setup();
    openedMain();
    render(
      <ViewLockContext value={createViewLock(true)}>
        <Dock developmentBuild onReady={vi.fn<(dock: DockReady) => void>()} />
      </ViewLockContext>,
    );
    await act(async () => undefined);
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    expect([
      screen.queryByRole("menu"),
      screen.getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent,
    ]).toEqual([null, VIEW_LOCKED_REFUSAL_SPOKEN]);
  });

  it("opens its menu again once its panel moves to another group", async () => {
    const user = userEvent.setup();
    const ready = await readyDock();
    const listTest = ready.api.getPanel("list-test");
    const testPattern = ready.api.getPanel("test-pattern");
    if (listTest === undefined || testPattern === undefined) {
      throw new Error("the default layout shows TEST PATTERN and LIST TEST");
    }
    // Dockview makes a new tab element for the panel in its new group.
    act(() => {
      listTest.api.moveTo({ group: testPattern.group });
    });
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    expect(screen.getByRole("menu", { name: "LIST TEST" })).toBeInTheDocument();
  });

  it("opens its menu in its popout once its group pops out", async () => {
    const { opened } = popoutWindows();
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(
      <StatusAreaHarness>
        <Dock developmentBuild onReady={onReady} />
      </StatusAreaHarness>,
    );
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    const listTest = ready?.api.getPanel("list-test");
    if (ready === undefined || listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    let done: Promise<boolean> = Promise.resolve(false);
    act(() => {
      done = popOut(ready.api, listTest.group);
    });
    const popout = nthPopout(opened, 0);
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("load"));
      await done;
    });
    const tab = within(popout.second.document.body).getByRole("tab", { name: "LIST TEST" });
    act(() => {
      tab.dispatchEvent(
        new popout.second.window.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
    });

    expect(
      within(popout.second.document.body).getByRole("menu", { name: "LIST TEST" }),
    ).toBeInTheDocument();
  });

  it("closes its menu at a press on its tab", async () => {
    const user = userEvent.setup();
    await readyDock();
    const tab = screen.getByRole("tab", { name: "LIST TEST" });
    await user.pointer({ keys: "[MouseRight]", target: tab });
    const opened = screen.getByRole("menu").getAttribute("aria-label");
    await user.pointer({ keys: "[MouseLeft]", target: tab });

    expect([opened, screen.queryByRole("menu")]).toEqual(["LIST TEST", null]);
  });

  it("opens it afresh at a second contextmenu, the focus on its first item", async () => {
    const user = userEvent.setup();
    await readyDock();
    const tab = screen.getByRole("tab", { name: "LIST TEST" });
    await user.pointer({ keys: "[MouseRight]", target: tab });
    await user.keyboard("{ArrowDown}");
    await user.pointer({ keys: "[MouseRight]", target: tab });

    expect(screen.getByRole("menuitem", { name: "POP OUT" })).toHaveFocus();
  });

  it("keeps the focus in the strip after the menu's HIDE", async () => {
    const user = userEvent.setup();
    const ready = await readyDock();
    const listTest = ready.api.getPanel("list-test");
    const testPattern = ready.api.getPanel("test-pattern");
    if (listTest === undefined || testPattern === undefined) {
      throw new Error("the default layout shows TEST PATTERN and LIST TEST");
    }
    act(() => {
      listTest.api.moveTo({ group: testPattern.group });
    });
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    await user.click(screen.getByRole("menuitem", { name: "HIDE" }));

    expect(screen.getByRole("tab", { name: "TEST PATTERN" })).toHaveFocus();
  });

  it("gives the focus to the group beside's shown tab after the menu's HIDE of a lone tab", async () => {
    const user = userEvent.setup();
    await readyDock();
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    await user.click(screen.getByRole("menuitem", { name: "HIDE" }));

    expect(screen.queryByRole("tab", { name: "LIST TEST" })).toBeNull();
    expect(screen.getByRole("tab", { name: "TEST PATTERN" })).toHaveFocus();
  });

  it("opens its menu again once its panel has docked back from a popout", async () => {
    const { opened } = popoutWindows();
    const user = userEvent.setup();
    const onReady = vi.fn<(dock: DockReady) => void>();
    openedMain();
    render(
      <StatusAreaHarness>
        <Dock developmentBuild onReady={onReady} />
      </StatusAreaHarness>,
    );
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    const listTest = ready?.api.getPanel("list-test");
    if (ready === undefined || listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    let done: Promise<boolean> = Promise.resolve(false);
    act(() => {
      done = popOut(ready.api, listTest.group);
    });
    const popout = nthPopout(opened, 0);
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("load"));
      await done;
    });
    // Its window closed, as DOCK BACK of all a popout holds does: the tab back in the main window.
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("beforeunload"));
      await Promise.resolve();
    });
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    expect(screen.getByRole("menu", { name: "LIST TEST" })).toBeInTheDocument();
  });

  it.each([
    ["F6", "{F6}"],
    ["Shift+F6", "{Shift>}{F6}{/Shift}"],
    ["Ctrl+]", "{Control>}]{/Control}"],
    // user-event reads `[[` as the key `[`.
    ["Ctrl+[", "{Control>}[[{/Control}"],
  ])("closes its menu as %s takes the focus to a tab", async (_name, keys) => {
    const user = userEvent.setup();
    const ready = await readyDock();
    const listTest = ready.api.getPanel("list-test");
    const testPattern = ready.api.getPanel("test-pattern");
    if (listTest === undefined || testPattern === undefined) {
      throw new Error("the default layout shows TEST PATTERN and LIST TEST");
    }
    // Two tabs in LIST TEST's group, so that Ctrl+] and Ctrl+[ have a tab to go to.
    act(() => {
      testPattern.api.moveTo({ group: listTest.group });
      listTest.api.setActive();
    });
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    const inMenu = screen.getByRole("menu").contains(document.activeElement);
    await user.keyboard(keys);

    expect([
      inMenu,
      screen.queryByRole("menu"),
      document.activeElement?.getAttribute("role"),
    ]).toEqual([true, null, "tab"]);
  });

  it("gives the focus back to its tab as its window blurs with its menu open", async () => {
    const user = userEvent.setup();
    await readyDock();
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    const inMenu = screen.getByRole("menu", { name: "LIST TEST" }).contains(document.activeElement);
    blurWindow(window);

    expect(inMenu).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("tab", { name: "LIST TEST" })).toHaveFocus();
  });

  it("gives the focus back to its tab as the lock comes, not in a later render", async () => {
    const user = userEvent.setup();
    openedMain();
    const lock = createViewLock(false);
    render(
      <ViewLockContext value={lock}>
        <Dock developmentBuild onReady={() => undefined} />
      </ViewLockContext>,
    );
    await act(async () => undefined);
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    const tab = screen.getByRole("tab", { name: "LIST TEST" });
    // Within one `act` React renders nothing until it ends: the focus has moved at the lock itself.
    const focusAtLock: Array<Element | null> = [];
    act(() => {
      lock.set(true);
      focusAtLock.push(document.activeElement);
    });

    expect(focusAtLock).toEqual([tab]);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(tab).toHaveFocus();
  });
});
