/**
 * The dock's layout keys (plan W07, Design note 2), a dock document setup for W03's
 * `addDockDocumentSetup`: Ctrl+Shift with an arrow resizes the focused group (W07.T6, Design note
 * 6), and Ctrl+M moves a panel (W07.T5.b). This is the keys' shape, which both build on: the press,
 * the setup's deps, the resize's chord, and the chords' order.
 *
 * @remarks
 * Every chord is heard in the capture phase, as W04's `guardLockedTabKeys` is, since Dockview
 * 8.11.1's strip (`Tabs._onKeyDown`) takes an arrow with any modifier as a plain one. Each chord is
 * a {@link LayoutChord}, and they hear a press in {@link CHORDS}' order until one takes it; a press
 * a chord takes goes no further, to the strip or the page. A chord that must hear first, as the
 * move's arrows do while it runs (Design note 2), stands before the resize. A press in a text field
 * is the field's: Ctrl+Shift with an arrow selects a word there.
 */

import type { DockviewApi } from "dockview-react";

import { isTextEntry } from "../lib/textEntry";
import type { DockAnnouncer } from "./announcer";
import type { ResizeDirection } from "./dockCommands";
import type { DockController } from "./dockController";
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
  /** The dock's strips (`stripsHandOff`'s), which the move reads (W07.T5.b). */
  readonly strips: TabStrips;
  /** Lock View, under which no chord changes the layout, and each says why (Design note 11). */
  readonly lock: ViewLock;
  /** Speaks each step and outcome in the window that has the focus (W07.T1). */
  readonly announcer: Pick<DockAnnouncer, "announce">;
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

/** The layout keys' chords, in the order they hear a press. */
// W07.T6 adds the resize's chord here, and W07.T5.b the move's before it.
const CHORDS: ReadonlyArray<LayoutChord> = [];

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
