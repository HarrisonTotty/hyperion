import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { IDockviewPanel } from "dockview-react";

import { dockFixture } from "../test/dockFixture";
import { movingDock } from "../test/movingDock";
import { focusIn, nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { DOCK_ANNOUNCEMENTS_LABEL } from "./announcer";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { openDockDocument } from "./dockDocuments";
import { focusTab } from "./dockKeys";
import { createMoveSession } from "./moveSession";
import { fixedValue } from "./panelHost";
import { popOut } from "./popouts";
import { tabMenuItems } from "./tabMenu";
import { stripsHandOff } from "./tabStrip";
import { createViewLock } from "./viewLock";

/** The labels of `panel`'s tab's menu, in order, the view locked where `locked` says so. */
function labelsOf(
  api: Parameters<typeof tabMenuItems>[0]["api"],
  panel: IDockviewPanel,
  locked = false,
): string[] {
  return tabMenuItems({ api, panel }, fixedValue(locked)).map((item) => item.label);
}

describe("a tab's menu", () => {
  it("offers HIDE, which hides the panel at its place", async () => {
    const user = userEvent.setup();
    // The main window's document a dock document, as `main.tsx` opens it: the menu is heard there.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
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

  it("gives HIDE its key", () => {
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });

    expect(
      tabMenuItems({ api, panel }, fixedValue(false)).map(({ label, keys }) => [label, keys]),
    ).toEqual([
      ["POP OUT", null],
      ["HIDE", "DELETE"],
    ]);
  });

  it("offers POP OUT on a main-grid tab and DOCK BACK in a popout", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const main = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const popped = api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { direction: "right" },
    });
    await poppedOut(api, popped, opened);

    expect([labelsOf(api, main), labelsOf(api, popped)]).toEqual([
      ["POP OUT", "HIDE"],
      ["DOCK BACK", "HIDE"],
    ]);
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

  it.each(["HIDE", "POP OUT", "DOCK BACK"])(
    "does nothing from a menu opened before the lock came: %s",
    async (label) => {
      const { opened } = popoutWindows();
      const { api } = dockFixture();
      const main = api.addPanel({ id: "test-pattern", component: "test-pattern" });
      api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { direction: "right" },
      });
      const popped = api.addPanel({
        id: "list-test",
        component: "list-test",
        position: { referencePanel: "test-pattern:2" },
      });
      await poppedOut(api, popped, opened);
      const where = (): ReadonlyArray<string> =>
        api.panels.map((panel) => `${panel.id} ${panel.group.api.location.type}`);
      const before = where();
      const panel = label === "DOCK BACK" ? popped : main;
      const lock = createViewLock(false);
      // The menu as it opens, unlocked; the lock comes; then its item is chosen.
      const item = tabMenuItems({ api, panel }, lock).find((each) => each.label === label);
      const action = item?.run;
      if (action === undefined) {
        throw new Error(`the menu offers ${label}`);
      }
      lock.set(true);
      act(() => {
        action();
      });
      await Promise.resolve();

      expect([where(), opened.length]).toEqual([before, 1]);
    },
  );

  it("gives its popout's focus to the next tab after DOCK BACK of one tab of several", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    api.addPanel({ id: "list-test", component: "list-test", position: { referencePanel: panel } });
    const popout = await poppedOut(api, panel.group, opened);
    const dockBackItem = tabMenuItems({ api, panel }, fixedValue(false)).find(
      (item) => item.label === "DOCK BACK",
    );
    if (dockBackItem === undefined) {
      throw new Error("a tab of a popout offers DOCK BACK");
    }
    // TEST PATTERN shown and its tab focused, as the menu gives the focus back before its item runs.
    act(() => {
      focusTab(panel);
    });
    const before = focusIn(popout);
    act(() => {
      dockBackItem.run();
    });

    expect([before, panel.group.api.location.type, focusIn(popout)]).toEqual([
      "tab test-pattern",
      "grid",
      "tab list-test",
    ]);
  });
});

describe("a tab's POP OUT whose window did not open (plan W07, W07.T5.b)", () => {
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
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }
    const told: string[] = [];
    onTestFinished(
      ready.controller.watchOutcomes((outcome) => {
        told.push(`${outcome.standing}: ${outcome.text}`);
      }),
    );
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    await user.click(screen.getByRole("menuitem", { name: "POP OUT" }));

    await vi.waitFor(() => {
      expect(told).toEqual(["fault: LIST TEST NOT POPPED OUT: its window did not open"]);
    });
  });
});

describe("a tab's MOVE (plan W07, W07.T5.b)", () => {
  it("offers MOVE before HIDE where the dock's move stands", async () => {
    const { api } = await movingDock();
    const panel = api.getPanel("test-pattern");
    if (panel === undefined) {
      throw new Error("the default layout shows TEST PATTERN");
    }

    expect(labelsOf(api, panel)).toEqual(["POP OUT", "MOVE", "HIDE"]);
  });

  it.each([
    ["linux", "CTRL+M"],
    ["darwin", "Control+M"],
  ])("shows MOVE's key as CTRL+M, and as ⌃M on macOS: %s", async (platform, key) => {
    const user = userEvent.setup();
    // A dock document, whose listener opens a tab's menu (W07.T4's validation); its canvas warm-up
    // gets no context, as jsdom draws none.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    render(
      <Dock developmentBuild platform={platform} onReady={vi.fn<(dock: DockReady) => void>()} />,
    );
    await act(async () => undefined);

    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    // Named by its label alone, its key its description; macOS's ⌃ is drawn and read "Control+",
    // never typed (plan W07, Design note 2).
    expect(screen.getByRole("menuitem", { name: "MOVE" })).toHaveAccessibleDescription(key);
  });

  it("starts the keyboard's move from MOVE", async () => {
    const user = userEvent.setup();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    render(<Dock developmentBuild onReady={vi.fn<(dock: DockReady) => void>()} />);
    await act(async () => undefined);
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });

    await user.click(screen.getByRole("menuitem", { name: "MOVE" }));

    expect(screen.getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent).toMatch(
      /^MOVING LIST TEST: /u,
    );
  });

  it("offers no MOVE once the dock's move is let go", () => {
    const { api, announcer } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const detach = createMoveSession().attach({
      api,
      controller: { movePanel: () => Promise.resolve(false) },
      strips: stripsHandOff().strips,
      lock: createViewLock(false),
      announcer,
      platform: "linux",
    });
    const attached = labelsOf(api, panel);
    detach();

    expect([attached, labelsOf(api, panel)]).toEqual([
      ["POP OUT", "MOVE", "HIDE"],
      ["POP OUT", "HIDE"],
    ]);
  });

  it("holds MOVE back in its place, saying why, where no group takes the panel", async () => {
    const { opened } = popoutWindows();
    const { api, lock } = await movingDock();
    const listTest = api.getPanel("list-test");
    if (listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    const offered = (): ReadonlyArray<readonly [string, string | undefined]> =>
      tabMenuItems({ api, panel: listTest }, lock).map((each) => [each.label, each.heldBack]);
    const before = offered();
    // LIST TEST all its popout holds, which offers no POP OUT, and no group beside it anywhere.
    await poppedOut(api, listTest.group, opened);
    api.getPanel("test-pattern")?.api.close();

    expect([before, offered()]).toEqual([
      [
        ["POP OUT", undefined],
        ["MOVE", undefined],
        ["HIDE", undefined],
      ],
      [
        ["DOCK BACK", undefined],
        ["MOVE", "NOT AVAILABLE: no group to take LIST TEST"],
        ["HIDE", undefined],
      ],
    ]);
  });

  it("starts no move from a menu opened before the lock came", async () => {
    const { api, lock, move } = await movingDock();
    const panel = api.getPanel("test-pattern");
    const item =
      panel === undefined
        ? undefined
        : tabMenuItems({ api, panel }, lock).find((each) => each.label === "MOVE");
    if (item === undefined) {
      throw new Error("the menu offers MOVE");
    }
    lock.set(true);

    act(() => {
      item.run();
    });

    expect(move.state.get()).toBeNull();
  });
});
