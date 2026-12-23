import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DockviewApi, IDockviewPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { announcements } from "../test/liveRegions";
import { nthPopout, popoutWindows } from "../test/popoutWindows";
import { DockController } from "./dockController";
import { addDockDocumentSetup, openDockDocument } from "./dockDocuments";
import { type DockAnnouncer, VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import { resizeChord, watchLayoutKeys } from "./layoutKeys";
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
