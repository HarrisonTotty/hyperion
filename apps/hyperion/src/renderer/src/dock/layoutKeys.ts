/**
 * The dock's layout keys (plan W07, Design note 2), a dock document setup for W03's
 * `addDockDocumentSetup`: Ctrl+Shift with an arrow resizes the focused group (W07.T6, Design note
 * 6), and Ctrl+M moves a panel (W07.T5.b).
 *
 * @remarks
 * Every chord is heard in the capture phase, as W04's `guardLockedTabKeys` is, since Dockview
 * 8.11.1's strip (`Tabs._onKeyDown`) takes an arrow with any modifier as a plain one. Each chord is
 * a {@link LayoutChord}, and they hear a press in {@link CHORDS}' order until one takes it; a press
 * a chord takes goes no further, to the strip or the page. A chord that must hear first, as the
 * move's arrows do while it runs (Design note 2), stands before the resize. A press in a text field
 * is the field's: Ctrl+Shift with an arrow selects a word there.
 */

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";

import { isTextEntry } from "../lib/textEntry";
import { type DockAnnouncer, VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import type { ResizeDirection } from "./dockCommands";
import type { DockController } from "./dockController";
import type { MoveSession } from "./moveSession";
import {
  axisOf,
  edgeInReach,
  gridHolding,
  type ResizeAxis,
  type ResizeHeld,
  resizeWords,
  shareOf,
  splitAcross,
} from "./resize";
import { keptLayout } from "./savedDockview";
import type { TabStrips } from "./tabStrip";
import type { ViewLock } from "./viewLock";

/** What the layout keys read of a key press: a `keydown`'s, its `code` and composition kept. */
export type LayoutKeyPress = Pick<
  KeyboardEvent,
  | "key"
  | "code"
  | "ctrlKey"
  | "shiftKey"
  | "altKey"
  | "metaKey"
  | "repeat"
  | "isComposing"
  | "target"
>;

/** What {@link watchLayoutKeys} acts through. */
export interface LayoutKeysDeps {
  readonly api: DockviewApi;
  /** Runs each chord's command, the lock checked there too (plan W04). */
  readonly controller: Pick<DockController, "run">;
  /**
   * The dock's strips (`stripsHandOff`'s), for a chord that reads them; the move reads the same
   * strips through {@link MoveSession.attach} (W07.T5.b).
   */
  readonly strips: TabStrips;
  /** Lock View, under which no chord changes the layout, and each says why (Design note 11). */
  readonly lock: ViewLock;
  /** Speaks each step and outcome in the window that has the focus (W07.T1). */
  readonly announcer: Pick<DockAnnouncer, "announce">;
  /**
   * The dock's keyboard move (W07.T5.b), made once for the dock's life: the preview and a tab's
   * `MOVE` read and start it too.
   */
  readonly move: MoveSession;
}

/** One chord's hearing in one dock document: its presses, and its end. */
interface LayoutChordWatch {
  /** Whether the chord takes `event`, which then goes no further. */
  readonly pressed: (event: KeyboardEvent) => boolean;
  /** Lets go of what the chord holds in the document. */
  readonly stop: () => void;
}

/** A chord of the layout keys, set up in each dock document. */
type LayoutChord = (deps: LayoutKeysDeps, document: Document) => LayoutChordWatch;

/** The direction each arrow resizes, by `key`, which an arrow keeps on every layout. */
const RESIZE_ARROWS: Readonly<Record<string, ResizeDirection>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

/**
 * The direction a press resizes (Design note 2), or `null` for any other: Ctrl and Shift with an
 * arrow, on every platform, with no Alt or Meta, so that `VIEW`'s rate chord (the primary modifier
 * alone) and macOS's Mission Control (⌃ with an arrow) keep theirs. A repeat steps on, as a held
 * chord does; a composition and a press in a text field are left alone.
 */
export function resizeChord(press: LayoutKeyPress): ResizeDirection | null {
  if (
    !press.ctrlKey ||
    !press.shiftKey ||
    press.altKey ||
    press.metaKey ||
    press.isComposing ||
    isTextEntry(press.target) ||
    !Object.hasOwn(RESIZE_ARROWS, press.key)
  ) {
    return null;
  }
  return RESIZE_ARROWS[press.key] ?? null;
}

/** The group holding `document`'s focus: its tab strip's or its content's. */
function focusedGroup(api: DockviewApi, document: Document): DockviewGroupPanel | undefined {
  const focused = document.activeElement;
  return api.groups.find(
    (group) => group.element.ownerDocument === document && group.element.contains(focused),
  );
}

function lengthOf(group: DockviewGroupPanel, axis: ResizeAxis): number {
  return axis === "width" ? group.api.width : group.api.height;
}

/**
 * The resize's chord (Design note 6): Ctrl+Shift with an arrow on the focused group runs a
 * `resize-group` and speaks its outcome, the shown panel's share of its window's dock and, where
 * nothing moved, why (Design note 12); under the lock it runs nothing and speaks the refusal. A
 * chord with no group focused is let be.
 *
 * @remarks
 * A held chord's repeat that would say again what its last press said says nothing, so that a chord
 * held at its limit doesn't restart the same words at the keyboard's repeat rate.
 */
function watchResize(deps: LayoutKeysDeps, document: Document): LayoutChordWatch {
  let lastWords: string | null = null;
  const say = (words: string, repeat: boolean): void => {
    if (!repeat || words !== lastWords) {
      deps.announcer.announce(words);
    }
    lastWords = words;
  };
  return {
    pressed: (event) => {
      const direction = resizeChord(event);
      const group = direction === null ? undefined : focusedGroup(deps.api, document);
      if (direction === null || group === undefined) {
        return false;
      }
      if (deps.lock.get()) {
        say(VIEW_LOCKED_REFUSAL_SPOKEN, event.repeat);
        return true;
      }
      const axis = axisOf(direction);
      const before = lengthOf(group, axis);
      deps.controller.run({ kind: "resize-group", group: group.id, direction });
      const layout = keptLayout(deps.api.toJSON());
      const grid = gridHolding(layout, group.id);
      let held: ResizeHeld | null = null;
      if (lengthOf(group, axis) === before) {
        if (grid === null || !splitAcross(grid, group.id, axis)) {
          held = "no-split";
        } else {
          held = edgeInReach(grid, group.id, direction) ? "limit" : "out-of-reach";
        }
      }
      say(
        resizeWords(group.activePanel?.title ?? "", axis, shareOf(layout, group.id, axis), held),
        event.repeat,
      );
      return true;
    },
    stop: () => undefined,
  };
}

/** A letter, of any script. */
const LETTER = /^\p{L}$/u;

/** A letter of the Latin alphabet's `a` to `z`, of either case. */
const LATIN_LETTER = /^[a-z]$/iu;

/**
 * Whether a press is Ctrl+M, repeated or not (Design note 2): Ctrl on every platform, so that ⌘M
 * stays Minimize, with no Alt, Meta or Shift, so that AltGr (Ctrl+Alt on Windows) never makes it.
 * It is the `key` `m` or `M`, or, where the layout types a letter of another script at the M key,
 * such as Russian's `ь`, the `code` `KeyM`; never `code` alone, since AZERTY types `,` at `KeyM`. A
 * composition and a press in a text field are left alone.
 */
export function movePress(press: LayoutKeyPress): boolean {
  if (
    !press.ctrlKey ||
    press.altKey ||
    press.metaKey ||
    press.shiftKey ||
    press.isComposing ||
    isTextEntry(press.target)
  ) {
    return false;
  }
  if (press.key === "m" || press.key === "M") {
    return true;
  }
  return press.code === "KeyM" && LETTER.test(press.key) && !LATIN_LETTER.test(press.key);
}

/** Whether a press starts the keyboard's move (W07.T5.b): Ctrl+M, its repeat left alone. */
export function isMoveChord(press: LayoutKeyPress): boolean {
  return !press.repeat && movePress(press);
}

/**
 * The move's chord (W07.T5.b): Ctrl+M on a focused tab or a group's content, and, while a move
 * runs, its arrows, Enter and Escape, through the dock's move. It hears first, since the arrows
 * are the move's while it runs (Design note 2).
 */
const moveChord: LayoutChord = (deps, document) => deps.move.hear(document);

/**
 * The layout keys' chords, in the order they hear a press: the move's first, whose arrows are its
 * own while it runs, then the resize's, which hears Ctrl+Shift with an arrow once no move takes it.
 */
const CHORDS: ReadonlyArray<LayoutChord> = [moveChord, watchResize];

/**
 * The dock document setup of the layout keys (Design note 2): each of {@link CHORDS} hears the
 * document's key presses, in the capture phase, until the setup's end.
 *
 * @returns The setup: given a dock document, it listens there until its returned function is
 *   called.
 */
export function watchLayoutKeys(deps: LayoutKeysDeps): (document: Document) => () => void {
  return (document) => {
    const watches = CHORDS.map((chord) => chord(deps, document));
    const pressed = (event: KeyboardEvent): void => {
      if (watches.some((watch) => watch.pressed(event))) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    document.addEventListener("keydown", pressed, { capture: true });
    return () => {
      document.removeEventListener("keydown", pressed, { capture: true });
      for (const watch of watches) {
        watch.stop();
      }
    };
  };
}
