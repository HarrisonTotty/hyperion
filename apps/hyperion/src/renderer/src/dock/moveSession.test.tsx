import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { movingDock, tabOf } from "../test/movingDock";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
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

  it.each([
    ["it answers it did not open", (): Promise<boolean> => Promise.resolve(false)],
    [
      "it throws before it is asked for",
      (): Promise<boolean> => {
        throw new Error("no window");
      },
    ],
  ])("says NOT POPPED OUT where its window did not open: %s", async (_case, popOut) => {
    const user = userEvent.setup();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { api, spoken } = await movingDock({ popOut });
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}m{/Control}{ArrowRight}{Enter}");

    await vi.waitFor(() => {
      expect(spoken()).toBe("TEST PATTERN NOT POPPED OUT: its window did not open");
    });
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
