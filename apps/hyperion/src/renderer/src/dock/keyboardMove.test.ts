import type { AddPanelPositionOptions, DockviewApi, IDockviewPanel } from "dockview-react";
import { describe, expect, it } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import type { PanelInstanceId } from "./catalogue";
import {
  groupOrder,
  type MoveGroup,
  type MoveKey,
  type MoveOffer,
  type MoveState,
  type MoveStep,
  type MoveStrips,
  moveOffer,
  joinMoveWords,
  moveWords,
  startMove,
  stepMove,
} from "./keyboardMove";

/** Strips none of which is full. */
const ROOMY: MoveStrips = { full: () => false };

/** Adds the panel `id`, titled `title`, at `position`, to the fixture's dock. */
function add(
  api: DockviewApi,
  id: PanelInstanceId,
  title: string,
  position?: AddPanelPositionOptions,
): IDockviewPanel {
  return api.addPanel({
    id,
    component: id,
    title,
    ...(position === undefined ? {} : { position }),
  });
}

/** A step's words as the announcer speaks them, for a moving `TEST PATTERN`. */
function said(state: MoveState): string {
  return joinMoveWords(moveWords(state, "TEST PATTERN"));
}

/** The words of the move after each of `keys` from `state`, or what ended it. */
function wordsOfKeys(state: MoveState, keys: ReadonlyArray<MoveKey>): ReadonlyArray<string> {
  const words: string[] = [];
  let now: MoveState | null = state;
  for (const key of keys) {
    if (now === null) {
      words.push("(ended)");
      continue;
    }
    const step = stepMove(now, key);
    switch (step.kind) {
      case "moving":
        now = step.state;
        words.push(said(now));
        break;
      case "commit":
        now = null;
        words.push(`(commit ${JSON.stringify(step.command)})`);
        break;
      case "cancel":
        now = null;
        words.push("(cancelled)");
        break;
    }
  }
  return words;
}

/** The step the last of `keys` makes from `state`, each before it stepping the move on. */
function lastStep(state: MoveState, keys: ReadonlyArray<MoveKey>): MoveStep {
  let now = state;
  let step: MoveStep | null = null;
  for (const key of keys) {
    if (step !== null) {
      if (step.kind !== "moving") {
        throw new Error(`the move ended before ${key}`);
      }
      now = step.state;
    }
    step = stepMove(now, key);
  }
  if (step === null) {
    throw new Error("no key was pressed");
  }
  return step;
}

/** A group of an offer, by its title alone: another group, with room. */
function group(title: string, parts: Partial<MoveGroup> = {}): MoveGroup {
  return { id: `${title.toLowerCase()}-group`, title, own: false, full: false, ...parts };
}

/** The move of `TEST PATTERN` started on `offer`, which must offer a target. */
function started(offer: MoveOffer): MoveState {
  const state = startMove("test-pattern", offer);
  if (state === null) {
    throw new Error("the offer holds a target");
  }
  return state;
}

/** LIST TEST, NAVIGATION and POP OUT, the move starting at LIST TEST. */
const THREE: MoveOffer = {
  groups: [group("LIST TEST"), group("NAVIGATION")],
  popOut: true,
  start: 0,
};

describe("the keyboard's move (plan W07, Design note 3)", () => {
  it("orders the main grid's groups, then each popout's", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    // A | (B over C) | D in the main grid, E a tab of A's; then D's group popped out whole and
    // split there with E, then C's.
    const a = add(api, "test-pattern", "A");
    const b = add(api, "list-test", "B", { referencePanel: a, direction: "right" });
    const c = add(api, "test-pattern:2", "C", { referencePanel: b, direction: "below" });
    const d = add(api, "list-test:2", "D", { direction: "right" });
    const e = add(api, "test-pattern:3", "E", { referencePanel: a });
    await poppedOut(api, d.group, opened);
    e.api.moveTo({ group: d.group, position: "right" });
    await poppedOut(api, c.group, opened);

    expect(groupOrder(api)).toEqual([a, b, d, e, c].map((panel) => panel.group.id));
  });

  it("starts on its own group while it holds another tab, else at the next", () => {
    const { api } = dockFixture();
    const a = add(api, "test-pattern", "TEST PATTERN");
    add(api, "test-pattern:2", "TEST PATTERN 2", { referencePanel: a });
    const b = add(api, "list-test", "LIST TEST", { referencePanel: a, direction: "right" });
    add(api, "list-test:2", "LIST TEST 2", { referencePanel: b, direction: "right" });
    const startOf = (panel: PanelInstanceId): string => said(started(moveOffer(api, panel, ROOMY)));

    expect([startOf("test-pattern"), startOf("list-test")]).toEqual([
      "GROUP TEST PATTERN 2: 1 OF 4",
      "GROUP LIST TEST 2: 2 OF 3",
    ]);
  });

  it("steps through every window's groups by the arrows, wrapping, POP OUT last", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const a = add(api, "test-pattern", "TEST PATTERN");
    const b = add(api, "list-test", "LIST TEST", { referencePanel: a, direction: "right" });
    add(api, "test-pattern:2", "TEST PATTERN 2", { referencePanel: b, direction: "right" });
    await poppedOut(api, b, opened);
    const state = started(moveOffer(api, "test-pattern", ROOMY));

    expect([
      said(state),
      ...wordsOfKeys(state, ["ArrowRight", "ArrowDown", "ArrowRight", "ArrowLeft", "ArrowUp"]),
    ]).toEqual([
      "GROUP TEST PATTERN 2: 1 OF 3",
      "GROUP LIST TEST: 2 OF 3",
      "POP OUT: 3 OF 3",
      "GROUP TEST PATTERN 2: 1 OF 3",
      "POP OUT: 3 OF 3",
      "GROUP LIST TEST: 2 OF 3",
    ]);
  });

  it("offers POP OUT only where W03 offers it", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const a = add(api, "test-pattern", "TEST PATTERN");
    const b = add(api, "list-test", "LIST TEST", { referencePanel: a, direction: "right" });
    const c = add(api, "test-pattern:2", "TEST PATTERN 2", {
      referencePanel: a,
      direction: "right",
    });
    add(api, "list-test:2", "LIST TEST 2", { referencePanel: c });
    // B alone in its popout, C one tab of two in another.
    await poppedOut(api, b, opened);
    await poppedOut(api, c.group, opened);
    const offered = (panel: PanelInstanceId): boolean => moveOffer(api, panel, ROOMY).popOut;

    expect([offered("test-pattern"), offered("list-test"), offered("test-pattern:2")]).toEqual([
      true,
      false,
      true,
    ]);
  });

  it("offers no INTO on its own group or a full one, starting at BELOW", () => {
    const offer: MoveOffer = {
      groups: [
        group("LIST TEST", { full: true }),
        group("TEST PATTERN 2", { own: true }),
        group("NAVIGATION"),
      ],
      popOut: false,
      start: 0,
    };
    const sidesAt = (at: number): string =>
      wordsOfKeys({ ...started(offer), at }, ["Enter", "ArrowUp"]).join(", ");

    expect([sidesAt(0), sidesAt(1), sidesAt(2)]).toEqual([
      "BELOW LIST TEST · INTO NOT AVAILABLE: its tab strip is full, ABOVE LIST TEST",
      "BELOW TEST PATTERN 2 · INTO NOT AVAILABLE: it holds TEST PATTERN, ABOVE TEST PATTERN 2",
      "INTO NAVIGATION, ABOVE NAVIGATION",
    ]);
  });

  it("chooses a side by its arrow and goes back to INTO by the opposite one", () => {
    expect(
      wordsOfKeys(started(THREE), [
        "Enter",
        "ArrowLeft",
        "ArrowRight",
        "ArrowRight",
        "ArrowUp",
        "ArrowDown",
        "ArrowDown",
        "ArrowLeft",
      ]),
    ).toEqual([
      "INTO LIST TEST",
      "LEFT OF LIST TEST",
      "INTO LIST TEST",
      "RIGHT OF LIST TEST",
      "ABOVE LIST TEST",
      "INTO LIST TEST",
      "BELOW LIST TEST",
      "LEFT OF LIST TEST",
    ]);
  });

  it("goes back to the groups on Escape, and ends on a second", () => {
    expect(
      wordsOfKeys(started(THREE), ["ArrowRight", "Enter", "ArrowLeft", "Escape", "Escape"]),
    ).toEqual([
      "GROUP NAVIGATION: 2 OF 3",
      "INTO NAVIGATION",
      "LEFT OF NAVIGATION",
      "GROUP NAVIGATION: 2 OF 3",
      "(cancelled)",
    ]);
  });

  it("commits a move-panel on Enter among the sides", () => {
    // Enter opens NAVIGATION's sides at INTO, → chooses RIGHT OF, and Enter commits it.
    expect(lastStep(started({ ...THREE, start: 1 }), ["Enter", "ArrowRight", "Enter"])).toEqual({
      kind: "commit",
      command: {
        kind: "move-panel",
        panel: "test-pattern",
        target: { kind: "group", group: "navigation-group", side: "right" },
      },
    });
  });

  it("commits a pop out on Enter at POP OUT", () => {
    expect(stepMove({ ...started(THREE), at: 2 }, "Enter")).toEqual({
      kind: "commit",
      command: { kind: "move-panel", panel: "test-pattern", target: { kind: "pop-out" } },
    });
  });

  it("starts no move where nothing can take the panel", () => {
    expect(startMove("test-pattern", { groups: [], popOut: false, start: 0 })).toBeNull();
  });

  it("names its own group by its next tab where the moving panel is the one shown", () => {
    const { api } = dockFixture();
    const a = add(api, "test-pattern", "TEST PATTERN");
    add(api, "list-test", "LIST TEST", { referencePanel: a });
    add(api, "test-pattern:2", "TEST PATTERN 2", { referencePanel: a, direction: "right" });
    a.api.setActive();

    expect(said(started(moveOffer(api, "test-pattern", ROOMY)))).toBe("GROUP LIST TEST: 1 OF 3");
  });

  it("reads each other group's strip for the panel's tab, never its own", () => {
    const { api } = dockFixture();
    const a = add(api, "test-pattern", "TEST PATTERN");
    add(api, "test-pattern:2", "TEST PATTERN 2", { referencePanel: a });
    const b = add(api, "list-test", "LIST TEST", { referencePanel: a, direction: "right" });
    const asked: Array<ReadonlyArray<string>> = [];
    const strips: MoveStrips = {
      full: (_group, adding) => {
        asked.push(adding);
        return true;
      },
    };
    const offer = moveOffer(api, "test-pattern", strips);

    expect([offer.groups.map(({ id, full }) => [id, full]), asked]).toEqual([
      [
        [a.group.id, false],
        [b.group.id, true],
      ],
      [["TEST PATTERN"]],
    ]);
  });

  it("wraps its start to the first group past the last with no POP OUT", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    const a = add(api, "test-pattern", "TEST PATTERN");
    const b = add(api, "list-test", "LIST TEST", { referencePanel: a, direction: "right" });
    // LIST TEST alone in its popout, the last group, which W03 doesn't pop out again.
    await poppedOut(api, b, opened);

    expect(said(started(moveOffer(api, "list-test", ROOMY)))).toBe("GROUP TEST PATTERN: 1 OF 1");
  });

  it("offers nothing for a panel the dock doesn't hold", () => {
    const { api } = dockFixture();
    add(api, "test-pattern", "TEST PATTERN");

    expect(moveOffer(api, "list-test", ROOMY)).toEqual({ groups: [], popOut: false, start: 0 });
  });

  it("names each step as the words say", () => {
    const full = started({ ...THREE, groups: [group("LIST TEST", { full: true })] });
    const own = started({ ...THREE, groups: [group("LIST TEST", { own: true })] });

    expect([
      said(full),
      ...wordsOfKeys(started(THREE), ["ArrowUp", "ArrowRight", "Enter"]),
      ...wordsOfKeys(started(THREE), ["Enter", "ArrowLeft", "ArrowRight", "ArrowRight"]),
      ...wordsOfKeys(started(THREE), ["Enter", "ArrowUp", "ArrowDown", "ArrowDown"]),
      ...wordsOfKeys(full, ["Enter"]),
      ...wordsOfKeys(own, ["Enter"]),
    ]).toEqual([
      "GROUP LIST TEST: 1 OF 2 · TAB STRIP FULL",
      "POP OUT: 3 OF 3",
      "GROUP LIST TEST: 1 OF 3",
      "INTO LIST TEST",
      "INTO LIST TEST",
      "LEFT OF LIST TEST",
      "INTO LIST TEST",
      "RIGHT OF LIST TEST",
      "INTO LIST TEST",
      "ABOVE LIST TEST",
      "INTO LIST TEST",
      "BELOW LIST TEST",
      "BELOW LIST TEST · INTO NOT AVAILABLE: its tab strip is full",
      "BELOW LIST TEST · INTO NOT AVAILABLE: it holds TEST PATTERN",
    ]);
  });
});
