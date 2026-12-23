import { screen, within } from "@testing-library/react";
import userEvent, { type UserEvent } from "@testing-library/user-event";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { announcements } from "../test/liveRegions";
import { movingDock, type MovingDock, tabOf } from "../test/movingDock";
import { nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { renderOverlayOf } from "../test/renderOverlay";
import { DockController } from "./dockController";
import { addDockDocumentSetup, openDockDocument } from "./dockDocuments";
import { type DockAnnouncer, VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import { resizeChord, watchLayoutKeys } from "./layoutKeys";
import { createMoveSession, type MoveSession } from "./moveSession";
import { PanelStates } from "./panelState";
import { popOut } from "./popouts";
import { stripsHandOff } from "./tabStrip";
import { createViewLock } from "./viewLock";

/** Ctrl+Shift with →, as user-event types it. */
const CTRL_SHIFT_RIGHT = "{Control>}{Shift>}{ArrowRight}{/Shift}{/Control}";

/** Ctrl+Shift with ←. */
const CTRL_SHIFT_LEFT = "{Control>}{Shift>}{ArrowLeft}{/Shift}{/Control}";

/**
 * The default layout's dock, `TEST PATTERN` beside `LIST TEST`, 600 px each, under its layout keys
 * in every dock document, at 20 px to the rem: the step is 40 px, and `TEST PATTERN`'s minimum
 * 480 px.
 *
 * @param speaker - Hears the layout keys' words in the dock's announcer's place, where given.
 */
async function resizable(
  locked = false,
  speaker: Pick<DockAnnouncer, "announce"> | null = null,
): Promise<DockviewApi> {
  document.documentElement.style.fontSize = "20px";
  onTestFinished(() => {
    document.documentElement.style.removeProperty("font-size");
  });
  const { api, announcer } = dockFixture();
  const controller = new DockController(api, {
    developmentBuild: true,
    remPx: () => 20,
    newGroupId: () => crypto.randomUUID(),
    states: new PanelStates(),
    bridge: null,
    announcer,
  });
  onTestFinished(() => {
    controller.dispose();
  });
  controller.restore(controller.defaultSaved());
  await Promise.resolve();
  // The main window's document, a dock document as `main.tsx` opens it; its canvas warm-up gets no
  // context, as jsdom draws none.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onTestFinished(openDockDocument(document));
  // The dock's output in every dock document, then its layout keys, as `Dock` sets them up.
  onTestFinished(addDockDocumentSetup(announcer.setup));
  onTestFinished(
    addDockDocumentSetup(
      watchLayoutKeys({
        api,
        controller,
        strips: stripsHandOff().strips,
        lock: createViewLock(locked),
        announcer: speaker ?? announcer,
        move: createMoveSession(),
      }),
    ),
  );
  return api;
}

function panelOf(api: DockviewApi, id: string): IDockviewPanel {
  const panel = api.getPanel(id);
  if (panel === undefined) {
    throw new Error(`the dock shows ${id}`);
  }
  return panel;
}

/** What the dock's announcer says while `keys` are typed, in the documents given or the test's. */
async function spokenWhile(
  type: (keys: string) => Promise<void>,
  keys: string,
  documents?: ReadonlyArray<Document>,
): Promise<ReadonlyArray<string | null>> {
  const heard = await announcements(async () => {
    await type(keys);
  }, documents);
  return heard.map((region) => region.textContent);
}

describe("the keyboard's resize keys (plan W07, W07.T6)", () => {
  it("resizes on Ctrl+Shift with an arrow", async () => {
    const user = userEvent.setup();
    const api = await resizable();
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    await user.keyboard(CTRL_SHIFT_RIGHT);

    expect(panelOf(api, "test-pattern").group.api.width).toBe(640);
  });

  it("resizes from the content of a panel rendered always, beside the grid", async () => {
    const user = userEvent.setup();
    const api = await resizable();
    const testPattern = panelOf(api, "test-pattern");
    // As a GPU panel renders, its content in Dockview's overlay, which a click there focuses.
    testPattern.api.setRenderer("always");
    renderOverlayOf(testPattern).focus();

    await user.keyboard(CTRL_SHIFT_RIGHT);

    expect(testPattern.group.api.width).toBe(640);
  });

  it("leaves it in a text field alone", async () => {
    const user = userEvent.setup();
    const api = await resizable();
    const field = document.createElement("input");
    panelOf(api, "test-pattern").view.content.element.append(field);
    field.focus();

    await user.keyboard(CTRL_SHIFT_RIGHT);

    expect(panelOf(api, "test-pattern").group.api.width).toBe(600);
  });

  it("keeps it from the tab strip's arrows", async () => {
    const user = userEvent.setup();
    const api = await resizable();
    // A second tab beside TEST PATTERN, to which the strip's → would move the focus.
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referencePanel: "test-pattern" },
    });
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    await user.keyboard(CTRL_SHIFT_RIGHT);

    expect(screen.getByRole("tab", { name: "TEST PATTERN" })).toHaveFocus();
  });

  it.each([
    { outcome: "the share", first: "", keys: CTRL_SHIFT_RIGHT, words: "TEST PATTERN WIDTH 53 %" },
    // Three steps take TEST PATTERN from 600 px to its 480 px minimum; the fourth moves nothing.
    {
      outcome: "the limit",
      first: CTRL_SHIFT_LEFT.repeat(3),
      keys: CTRL_SHIFT_LEFT,
      words: "TEST PATTERN WIDTH 40 % · AT LIMIT",
    },
  ])("announces the share of the dock, and the limit: $outcome", async ({ first, keys, words }) => {
    const user = userEvent.setup();
    await resizable();
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();
    if (first.length > 0) {
      await user.keyboard(first);
    }

    expect((await spokenWhile((typed) => user.keyboard(typed), keys)).at(-1)).toBe(words);
  });

  it("refuses the resize while locked and speaks the refusal, no > read aloud", async () => {
    const user = userEvent.setup();
    await resizable(true);
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    // The spoken form (the UX ruling val-w07-t1), the output being heard alone.
    expect(await spokenWhile((typed) => user.keyboard(typed), CTRL_SHIFT_RIGHT)).toEqual([
      VIEW_LOCKED_REFUSAL_SPOKEN,
    ]);
  });

  it("announces that no split stands across it", async () => {
    const user = userEvent.setup();
    await resizable();
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();

    expect(
      await spokenWhile(
        (typed) => user.keyboard(typed),
        "{Control>}{Shift>}{ArrowUp}{/Shift}{/Control}",
      ),
    ).toEqual(["TEST PATTERN HEIGHT 100 % · NO SPLIT"]);
  });

  it("says nothing again on a held chord's repeats at its limit", async () => {
    const user = userEvent.setup();
    const said: string[] = [];
    // The dock's words as they are handed to the announcer, each one, repeats among them.
    await resizable(false, { announce: (text) => said.push(text) });
    screen.getByRole("tab", { name: "TEST PATTERN" }).focus();
    // Three steps to TEST PATTERN's minimum, then the chord held for three repeats.
    await user.keyboard(
      `${CTRL_SHIFT_LEFT.repeat(3)}{Control>}{Shift>}{ArrowLeft>4/}{/Shift}{/Control}`,
    );

    expect(said.slice(3)).toEqual(["TEST PATTERN WIDTH 40 % · AT LIMIT"]);
  });

  it("runs in a second window's document", async () => {
    const { opened } = popoutWindows({ holdLoad: true });
    const api = await resizable();
    const listTest = panelOf(api, "list-test");
    // Held, so that jsdom's own late `load` lays nothing out again under the focus.
    const done = popOut(api, listTest.group);
    const popout = nthPopout(opened, 0);
    popout.load();
    if (!(await done)) {
      throw new Error("LIST TEST's group pops out");
    }
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referenceGroup: listTest.group, direction: "right" },
    });
    // A dock document, as the dock's popout watch opens each popout's (plan W03).
    onTestFinished(openDockDocument(popout.second.document));
    popout.second.document.documentElement.style.fontSize = "20px";
    const user = userEvent.setup({ document: popout.second.document });
    const before = listTest.group.api.width;
    within(popout.second.document.body).getByRole("tab", { name: "LIST TEST" }).focus();

    await user.keyboard(CTRL_SHIFT_LEFT);

    expect(listTest.group.api.width).toBe(before - 40);
  });

  it("runs from a panel rendered always in a second window's document", async () => {
    const { opened } = popoutWindows({ holdLoad: true });
    const api = await resizable();
    const listTest = panelOf(api, "list-test");
    const done = popOut(api, listTest.group);
    const popout = nthPopout(opened, 0);
    popout.load();
    if (!(await done)) {
      throw new Error("LIST TEST's group pops out");
    }
    api.addPanel({
      id: "test-pattern:2",
      component: "test-pattern",
      title: "TEST PATTERN 2",
      position: { referenceGroup: listTest.group, direction: "right" },
    });
    onTestFinished(openDockDocument(popout.second.document));
    popout.second.document.documentElement.style.fontSize = "20px";
    const user = userEvent.setup({ document: popout.second.document });
    const before = listTest.group.api.width;
    listTest.api.setRenderer("always");
    const overlay = renderOverlayOf(listTest);
    overlay.focus();

    await user.keyboard(CTRL_SHIFT_LEFT);

    expect([overlay.ownerDocument === popout.second.document, listTest.group.api.width]).toEqual([
      true,
      before - 40,
    ]);
  });
});

/** A press of `key` with Ctrl and Shift held, and what else `rest` gives. */
function chord(key: string, rest: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey: true, ...rest });
}

describe("the resize's chord", () => {
  it("takes each arrow, a held chord's repeats among them", () => {
    expect(
      [
        chord("ArrowLeft"),
        chord("ArrowRight", { repeat: true }),
        chord("ArrowUp"),
        chord("ArrowDown"),
      ].map(resizeChord),
    ).toEqual(["left", "right", "up", "down"]);
  });

  it("leaves it with Alt or Meta, without Shift, or in a composition alone", () => {
    expect(
      [
        chord("ArrowLeft", { altKey: true }),
        chord("ArrowLeft", { metaKey: true }),
        chord("ArrowLeft", { shiftKey: false }),
        chord("ArrowLeft", { isComposing: true }),
      ].map(resizeChord),
    ).toEqual([null, null, null, null]);
  });
});

/** The panel the move under way moves, or `null` where none runs. */
function moving(move: MoveSession): string | null {
  return move.state.get()?.panel ?? null;
}

/** A `keydown` of Ctrl+M as user-event makes none: in a composition, or a held key's repeat. */
function ctrlM(rest: Partial<KeyboardEventInit>): KeyboardEvent {
  return new KeyboardEvent("keydown", {
    key: "m",
    code: "KeyM",
    ctrlKey: true,
    bubbles: true,
    ...rest,
  });
}

/** A keyboard layout's keys, as user-event types them: Ctrl, and what `keys` types at each code. */
function layout(keys: Readonly<Record<string, string>>): Array<{ code: string; key: string }> {
  return [
    { code: "ControlLeft", key: "Control" },
    ...Object.entries(keys).map(([code, key]) => ({ code, key })),
  ];
}

describe("the move's chord (plan W07, W07.T5.b)", () => {
  it("starts a move on Ctrl+M from a focused tab", async () => {
    const user = userEvent.setup();
    const { api, move } = await movingDock();
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}m{/Control}");

    expect(moving(move)).toBe("test-pattern");
  });

  it("starts it from a panel's content for its group's shown panel", async () => {
    const user = userEvent.setup();
    const { api, move } = await movingDock();
    const content = api.getPanel("list-test")?.group.element.querySelector(".dv-content-container");
    const inside = document.createElement("button");
    content?.append(inside);
    inside.focus();

    await user.keyboard("{Control>}m{/Control}");

    expect(moving(move)).toBe("list-test");
  });

  it("starts it from the content of a panel rendered always, beside the grid", async () => {
    const user = userEvent.setup();
    const { api, move } = await movingDock();
    const testPattern = panelOf(api, "test-pattern");
    // As a GPU panel renders, its content in Dockview's overlay, which a click there focuses.
    testPattern.api.setRenderer("always");
    renderOverlayOf(testPattern).focus();

    await user.keyboard("{Control>}m{/Control}");

    expect(moving(move)).toBe("test-pattern");
  });

  it("takes Ctrl+M where the layout types another script at KeyM", async () => {
    // Russian's ь at the M key.
    const user = userEvent.setup({ keyboardMap: layout({ KeyM: "ь" }) });
    const { api, move } = await movingDock();
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}ь{/Control}");

    expect(moving(move)).toBe("test-pattern");
  });

  it.each(["Alt", "Meta", "Shift"])(
    "leaves Ctrl+M with Alt, Meta or Shift alone: %s",
    async (held) => {
      const user = userEvent.setup();
      const { api, move } = await movingDock();
      tabOf(api, "test-pattern").focus();

      await user.keyboard(`{Control>}{${held}>}m{/${held}}{/Control}`);

      expect(moving(move)).toBeNull();
    },
  );

  it.each([
    ["a text field", "field"],
    ["a composition", "composition"],
    ["a repeat", "repeat"],
  ] as const)(
    "leaves Ctrl+M in a text field, a composition or a repeat alone: %s",
    async (_case, kind) => {
      const user = userEvent.setup();
      const { api, move } = await movingDock();
      const tab = tabOf(api, "test-pattern");
      tab.focus();
      if (kind === "field") {
        const field = document.createElement("input");
        api
          .getPanel("test-pattern")
          ?.group.element.querySelector(".dv-content-container")
          ?.append(field);
        field.focus();
        await user.keyboard("{Control>}m{/Control}");
      } else {
        tab.dispatchEvent(ctrlM(kind === "composition" ? { isComposing: true } : { repeat: true }));
      }

      expect(moving(move)).toBeNull();
    },
  );

  it("leaves Ctrl with the comma at KeyM alone", async () => {
    // AZERTY types a comma at KeyM; its M is at Semicolon.
    const user = userEvent.setup({ keyboardMap: layout({ KeyM: ",", Semicolon: "m" }) });
    const { api, move } = await movingDock();
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}[KeyM]{/Control}");

    expect(moving(move)).toBeNull();
  });

  it("keeps the move's arrows from the tab strip", async () => {
    const user = userEvent.setup();
    const { api, controller, move } = await movingDock();
    // TEST PATTERN and its copy in one strip, whose arrows would move the focus between them.
    const copy = controller.newCopy("test-pattern");
    const group = api.getPanel("test-pattern")?.group;
    if (copy === null || group === undefined) {
      throw new Error("a copy of TEST PATTERN opens");
    }
    api.getPanel(copy)?.api.moveTo({ group, position: "center" });
    const tab = tabOf(api, "test-pattern");
    tab.focus();
    await user.keyboard("{Control>}m{/Control}");

    await user.keyboard("{ArrowRight}");

    expect([document.activeElement === tab, moving(move)]).toEqual([true, "test-pattern"]);
  });

  it.each([
    [
      "a pointer down",
      "MOVE CANCELLED",
      (_dock: MovingDock, user: UserEvent): Promise<void> =>
        user.pointer({ keys: "[MouseLeft>]", target: document.body }),
    ],
    [
      "a blur",
      "MOVE CANCELLED",
      (): Promise<void> => {
        window.dispatchEvent(new Event("blur"));
        return Promise.resolve();
      },
    ],
    [
      "a layout change",
      "MOVE CANCELLED: the layout changed",
      (dock: MovingDock): Promise<void> => {
        dock.api.getPanel("list-test")?.api.close();
        return Promise.resolve();
      },
    ],
    [
      "the lock",
      "MOVE CANCELLED: the view is locked",
      (dock: MovingDock): Promise<void> => {
        dock.lock.set(true);
        return Promise.resolve();
      },
    ],
  ])(
    "cancels the move at a pointer down, a blur, a layout change or the lock: %s",
    async (_case, words, end) => {
      const user = userEvent.setup();
      const dock = await movingDock();
      tabOf(dock.api, "test-pattern").focus();
      await user.keyboard("{Control>}m{/Control}");
      const started = moving(dock.move);

      await end(dock, user);

      expect([started, moving(dock.move), dock.spoken()]).toEqual(["test-pattern", null, words]);
    },
  );

  it("announces each step and the outcome", async () => {
    const user = userEvent.setup();
    const { api, spoken } = await movingDock();
    tabOf(api, "test-pattern").focus();
    const said: Array<string | null> = [];
    await user.keyboard("{Control>}m{/Control}");
    said.push(spoken());
    await user.keyboard("{ArrowRight}");
    said.push(spoken());
    await user.keyboard("{ArrowLeft}");
    said.push(spoken());
    await user.keyboard("{Enter}");
    said.push(spoken());
    await user.keyboard("{Enter}");
    said.push(spoken());

    expect(said).toEqual([
      "MOVING TEST PATTERN: arrows choose the group, ENTER its side, ESCAPE cancels · GROUP LIST TEST: 1 OF 2",
      "POP OUT: 2 OF 2",
      "GROUP LIST TEST: 1 OF 2",
      "INTO LIST TEST",
      "TEST PATTERN MOVED: into LIST TEST",
    ]);
  });

  it("ends a move at the resize's chord, which the resize then hears", async () => {
    const user = userEvent.setup();
    const { api, move, spoken } = await movingDock();
    tabOf(api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}");
    const before = panelOf(api, "test-pattern").group.api.width;

    await user.keyboard(CTRL_SHIFT_RIGHT);

    // The move's chord hears first: its run takes no Ctrl+Shift arrow, which the resize's then takes.
    expect([moving(move), panelOf(api, "test-pattern").group.api.width > before, spoken()]).toEqual(
      [null, true, expect.stringMatching(/^TEST PATTERN WIDTH /u)],
    );
  });

  it("refuses Ctrl+M while locked and announces the refusal", async () => {
    const user = userEvent.setup();
    const { api, lock, move, spoken } = await movingDock();
    lock.set(true);
    tabOf(api, "test-pattern").focus();

    await user.keyboard("{Control>}m{/Control}");

    expect([moving(move), spoken()]).toEqual([null, VIEW_LOCKED_REFUSAL_SPOKEN]);
  });

  it("runs in a second window's document", async () => {
    const { opened } = popoutWindows();
    const { api, move, deps } = await movingDock();
    const listTest = api.getPanel("list-test");
    if (listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    const popout = await poppedOut(api, listTest.group, opened);
    onTestFinished(watchLayoutKeys(deps)(popout.second.document));
    const user = userEvent.setup({ document: popout.second.document });
    // user-event gives the tab the focus in its own document, as the operator's click would.
    await user.click(tabOf(api, "list-test"));

    await user.keyboard("{Control>}m{/Control}");

    expect(moving(move)).toBe("list-test");
  });

  it("runs from a panel rendered always in a second window's document", async () => {
    const { opened } = popoutWindows({ holdLoad: true });
    const { api, move, deps } = await movingDock();
    const listTest = panelOf(api, "list-test");
    // Held, so that jsdom's own late `load` lays nothing out again under the focus.
    const done = popOut(api, listTest.group);
    const popout = nthPopout(opened, 0);
    popout.load();
    if (!(await done)) {
      throw new Error("LIST TEST's group pops out");
    }
    onTestFinished(watchLayoutKeys(deps)(popout.second.document));
    const user = userEvent.setup({ document: popout.second.document });
    listTest.api.setRenderer("always");
    const overlay = renderOverlayOf(listTest);
    overlay.focus();

    await user.keyboard("{Control>}m{/Control}");

    expect([overlay.ownerDocument === popout.second.document, moving(move)]).toEqual([
      true,
      "list-test",
    ]);
  });
});
