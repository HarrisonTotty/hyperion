import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { DOCK_ANNOUNCEMENTS_LABEL, VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { openDockDocument } from "./dockDocuments";
import { keptLayout } from "./savedDockview";
import { createViewLock, ViewLockContext } from "./viewLock";

/** A development build's dock, rendered and ready. */
async function readyDock(): Promise<DockReady> {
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

/** The main window's document opened as a dock document, so that the dock's output stands in it. */
function openedMain(): void {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onTestFinished(openDockDocument(document));
}

describe("the tab's own menu (plan W07, W07.T4)", () => {
  it("opens the tab's menu at a contextmenu with the focus in it", async () => {
    const user = userEvent.setup();
    await readyDock();
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    const menu = screen.getByRole("menu", { name: "LIST TEST" });

    expect([
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent),
      within(menu).getByRole("menuitem", { name: "POP OUT" }),
    ]).toEqual([["POP OUT", "HIDEDELETE"], document.activeElement]);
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

    expect([screen.queryByRole("menu"), screen.getByRole("tab", { name: "LIST TEST" })]).toEqual([
      null,
      document.activeElement,
    ]);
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
});
