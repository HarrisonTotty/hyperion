import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { movingDock, tabOf } from "../test/movingDock";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { DOCK_ANNOUNCEMENTS_LABEL } from "./announcer";
import { Dock, type DockReady } from "./Dock";
import type { DockOutcome } from "./dockController";
import { openDockDocument } from "./dockDocuments";
import { watchLayoutKeys } from "./layoutKeys";
import type { MoveSession } from "./moveSession";

/** The panel the move under way moves, or `null` where none runs. */
function moving(move: MoveSession): string | null {
  return move.state.get()?.panel ?? null;
}

/** A held Ctrl+M's repeat, which user-event makes none of. */
function heldCtrlM(): KeyboardEvent {
  return new KeyboardEvent("keydown", {
    key: "m",
    code: "KeyM",
    ctrlKey: true,
    repeat: true,
    bubbles: true,
  });
}

describe("the keyboard move's ends and outcomes (plan W07, W07.T5.b)", () => {
  it("cancels the move at a second Ctrl+M, a held one's repeat doing nothing", async () => {
    const user = userEvent.setup();
    const { api, move, spoken } = await movingDock();
    const tab = tabOf(api, "test-pattern");
    tab.focus();
    await user.keyboard("{Control>}m{/Control}");
    tab.dispatchEvent(heldCtrlM());
    const held = moving(move);

    await user.keyboard("{Control>}m{/Control}");

    expect([held, moving(move), spoken()]).toEqual(["test-pattern", null, "MOVE CANCELLED"]);
  });

  it("cancels the move at another key, which goes on to its own handler", async () => {
    const user = userEvent.setup();
    const { api, move, spoken } = await movingDock();
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}");
    const heard: string[] = [];
    const hear = (event: KeyboardEvent): void => {
      heard.push(event.key);
    };
    document.addEventListener("keydown", hear);
    onTestFinished(() => {
      document.removeEventListener("keydown", hear);
    });

    await user.keyboard("a");

    expect([moving(move), spoken(), heard]).toEqual([null, "MOVE CANCELLED", ["a"]]);
  });

  it("leaves the move under way at a modifier alone", async () => {
    const user = userEvent.setup();
    const { api, move } = await movingDock();
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}");

    await user.keyboard("{Shift}{Alt}");

    expect(moving(move)).toBe("test-pattern");
  });

  it("says MOVE NOT AVAILABLE where no group takes the panel", async () => {
    const { opened } = popoutWindows();
    const { api, move, deps, spoken } = await movingDock();
    const listTest = api.getPanel("list-test");
    if (listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    // LIST TEST all its popout holds, which offers no POP OUT, and no group beside it anywhere.
    const popout = await poppedOut(api, listTest.group, opened);
    api.getPanel("test-pattern")?.api.close();
    onTestFinished(watchLayoutKeys(deps)(popout.second.document));
    const user = userEvent.setup({ document: popout.second.document });
    await user.click(tabOf(api, "list-test"));

    await user.keyboard("{Control>}m{/Control}");

    expect([moving(move), spoken()]).toEqual([
      null,
      "MOVE NOT AVAILABLE: no group to take LIST TEST",
    ]);
  });

  it("says POPPED OUT once its window has opened", async () => {
    const user = userEvent.setup();
    const opens: Array<(opened: boolean) => void> = [];
    const { api, spoken } = await movingDock({
      popOut: () =>
        new Promise<boolean>((resolve) => {
          opens.push(resolve);
        }),
    });
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}{ArrowRight}{Enter}");
    const waiting = spoken();

    for (const open of opens) {
      open(true);
    }
    await vi.waitFor(() => {
      expect(spoken()).not.toBe(waiting);
    });

    expect([waiting, spoken()]).toEqual(["POP OUT: 2 OF 2", "TEST PATTERN POPPED OUT"]);
  });

  it("leaves NOT POPPED OUT to the layout bar where its window did not open, said once", async () => {
    const user = userEvent.setup();
    // A window main's handler denied: `window.open` answers `null`.
    vi.stubGlobal("open", () => null);
    const { api, controller, spoken } = await movingDock();
    const told: DockOutcome[] = [];
    onTestFinished(
      controller.watchOutcomes((outcome) => {
        told.push(outcome);
      }),
    );
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}m{/Control}{ArrowRight}{Enter}");

    await vi.waitFor(() => {
      expect(told).toHaveLength(1);
    });
    expect([told, spoken()]).toEqual([
      [{ text: "TEST PATTERN NOT POPPED OUT: its window did not open", standing: "fault" }],
      "POP OUT: 2 OF 2",
    ]);
  });

  it("says nothing more, and logs, where its pop out throws before its window is asked for", async () => {
    const user = userEvent.setup();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { api, spoken } = await movingDock({
      popOut: () => {
        throw new Error("no window");
      },
    });
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}m{/Control}{ArrowRight}{Enter}");

    await vi.waitFor(() => {
      expect(warn).toHaveBeenCalledWith("dock: test-pattern could not be moved", expect.any(Error));
    });
    expect(spoken()).toBe("POP OUT: 2 OF 2");
  });

  it("says NOT MOVED where its target has gone from view", async () => {
    const user = userEvent.setup();
    const { api, spoken } = await movingDock();
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}{Enter}");
    // Hidden, as no structural change the move hears: the controller takes nothing into it.
    api.getPanel("list-test")?.group.api.setVisible(false);

    await user.keyboard("{Enter}");

    await vi.waitFor(() => {
      expect(spoken()).toBe("TEST PATTERN NOT MOVED: its target is gone");
    });
  });
});

describe("a held key in the keyboard's move (plan W07, the second validation of stack 3)", () => {
  it("steps once at a held Enter, its repeats committing nothing", async () => {
    const user = userEvent.setup();
    const { api, move, spoken } = await movingDock();
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}");

    // Held past the keyboard's delay: one press, then its repeats.
    await user.keyboard("{Enter>3}");

    expect([
      move.state.get()?.kind,
      spoken(),
      api.getPanel("test-pattern")?.group === api.getPanel("list-test")?.group,
    ]).toEqual(["sides", "INTO LIST TEST", false]);
  });

  it("goes back once at a held Escape, its repeats ending nothing", async () => {
    const user = userEvent.setup();
    const { api, move } = await movingDock();
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}{Enter}");

    await user.keyboard("{Escape>3}");

    expect(move.state.get()?.kind).toBe("targets");
  });

  it("steps on at a held arrow's repeats", async () => {
    const user = userEvent.setup();
    const { api, controller, spoken } = await movingDock();
    // A third target, TEST PATTERN 2's group, before POP OUT.
    controller.newCopy("test-pattern");
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}");

    await user.keyboard("{ArrowRight>2}");

    expect(spoken()).toBe("POP OUT: 3 OF 3");
  });

  it("commits nothing at the repeats of the menu's held Enter that chose MOVE", async () => {
    const user = userEvent.setup();
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(document));
    render(<Dock developmentBuild onReady={vi.fn<(dock: DockReady) => void>()} />);
    await act(async () => undefined);
    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    await user.keyboard("{ArrowDown}");
    const chosen = screen.getByRole("menuitem", { name: "MOVE" });

    // The menu's Enter chooses MOVE and gives the focus back to the tab, which hears its repeats.
    await user.keyboard("{Enter>3}");

    // Still moving, its tab marked so, where a repeat would have committed its first target.
    expect([
      chosen.isConnected,
      screen.getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent,
      screen.getByRole("tab", { name: "LIST TEST" }).getAttribute("aria-description"),
    ]).toEqual([false, expect.stringMatching(/^MOVING LIST TEST: /u), "MOVING"]);
  });
});
