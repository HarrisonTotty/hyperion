/**
 * The dock's announcer (plan W07, Design note 12): HYPERION's one polite `output` in each dock
 * document, which speaks the dock's words and Dockview's, in the window that has the focus.
 *
 * @remarks
 * Dockview hands every announcement to {@link DockAnnouncer.announcer} once its `getAnnouncement`
 * has given the words, and then writes nothing to its own live regions (`liveRegionService.ts`),
 * which stand empty in each document. Only the output that spoke last holds words: the others are
 * emptied, so that none holds a statement since overtaken.
 * A hold silences Dockview's announcements alone, while a change the dock speaks of in its own
 * words is under way, or while a restore's popouts reopen after its quiet load.
 */

import type { AnnouncementEvent, LiveRegionEvent } from "dockview-react";

/**
 * What the dock shows as the lock refuses a change of the layout (Design note 12; the UX ruling
 * val-w07-t1).
 */
export const VIEW_LOCKED_REFUSAL = "VIEW LOCKED: clear View > Lock View to change the layout";

/**
 * What the dock speaks as the lock refuses a change of the layout (the UX ruling val-w07-t1): the
 * menu's path in words, so that no `>` is read aloud.
 */
export const VIEW_LOCKED_REFUSAL_SPOKEN =
  "VIEW LOCKED: clear Lock View in the View menu to change the layout";

/** The accessible name of the dock's output in each dock document. */
export const DOCK_ANNOUNCEMENTS_LABEL = "Dock announcements";

/** The dock's announcer, made once for the dock's life. */
export interface DockAnnouncer {
  /**
   * Speaks `text` in the dock document whose window has the focus, else in the main window's; a
   * repeat of what that output holds is cleared and set again in the next frame, so that it is
   * heard again. A hold doesn't silence it.
   */
  announce(text: string): void;
  /**
   * Silences Dockview's announcements until every hold is released.
   *
   * @returns The hold's release, which releases it once however often it is called.
   */
  hold(): () => void;
  /** Dockview's `announcer` option: it speaks Dockview's announcements while nothing holds them. */
  readonly announcer: (event: AnnouncementEvent) => void;
  /** Dockview's `getAnnouncement` option: the dock's words for Dockview's events. */
  readonly getAnnouncement: (event: LiveRegionEvent) => string | null;
  /** The dock document setup that puts the output in each dock document (plan W03, Design note 15). */
  readonly setup: (document: Document) => () => void;
}

/**
 * The dock's words for Dockview's events, W02's, in the ship's words (the UX ruling, val-w02-rest):
 * a panel's title and `SHOWN` as it opens, and `HIDDEN` as it closes.
 *
 * @remarks
 * Every other event, a group's move to a popout among them, says nothing until W03 rules its words;
 * Dockview says nothing as a layout loads. `null` silences Dockview's own English.
 */
function dockWords({ kind, panel }: LiveRegionEvent): string | null {
  const title = panel.title ?? panel.id;
  let words: string | null;
  switch (kind) {
    case "open":
      words = `${title} SHOWN`;
      break;
    case "close":
      words = `${title} HIDDEN`;
      break;
    case "maximize":
    case "restore":
    case "float":
    case "dock":
    case "popout":
      words = null;
      break;
  }
  return words;
}

/** A dock document's output, and the frame a repeat waits for there, if any. */
interface DocumentOutput {
  readonly output: HTMLOutputElement;
  frame: number | null;
  /** The words set there in the current task, which its document's closing hands on. */
  fresh: string | null;
}

/** Cancels the frame a repeat waits for in `each`, if any. */
function cancelFrame(each: Document, held: DocumentOutput): void {
  if (held.frame !== null) {
    each.defaultView?.cancelAnimationFrame(held.frame);
    held.frame = null;
  }
}

/**
 * Makes the dock's announcer, which speaks nowhere until its {@link DockAnnouncer.setup} has run in
 * a dock document.
 */
export function createDockAnnouncer(): DockAnnouncer {
  const outputs = new Map<Document, DocumentOutput>();
  let holds = 0;
  // The output of the popout whose window has the focus, else the main window's, else the first.
  const focusedOutput = (): [Document, DocumentOutput] | undefined => {
    const entries = [...outputs];
    return (
      entries.find(([each]) => each !== document && each.hasFocus()) ??
      entries.find(([each]) => each === document) ??
      entries[0]
    );
  };
  const announce = (text: string): void => {
    const focused = focusedOutput();
    if (focused === undefined) {
      return;
    }
    const [each, held] = focused;
    // The other windows' outputs keep no words since said elsewhere; a removal is never spoken.
    for (const [other, otherHeld] of outputs) {
      if (otherHeld !== held) {
        cancelFrame(other, otherHeld);
        otherHeld.output.textContent = "";
        otherHeld.fresh = null;
      }
    }
    cancelFrame(each, held);
    held.fresh = text;
    queueMicrotask(() => {
      if (held.fresh === text) {
        held.fresh = null;
      }
    });
    const view = each.defaultView;
    if (held.output.textContent !== text || view === null) {
      held.output.textContent = text;
      return;
    }
    // A live region speaks a change: the same text set again is none, so it is cleared first.
    held.output.textContent = "";
    held.frame = view.requestAnimationFrame(() => {
      held.frame = null;
      held.output.textContent = text;
    });
  };
  return {
    announce,
    hold: () => {
      holds += 1;
      let released = false;
      return () => {
        if (!released) {
          released = true;
          holds -= 1;
        }
      };
    },
    announcer: (event) => {
      if (holds === 0) {
        announce(event.message);
      }
    },
    getAnnouncement: dockWords,
    setup: (each) => {
      const output = each.createElement("output");
      output.className = "visually-hidden";
      output.setAttribute("aria-label", DOCK_ANNOUNCEMENTS_LABEL);
      // First in the body, where its 1px box stands at the page's top: after the main window's
      // full-height root it would stand below the window and make the page scroll.
      each.body.prepend(output);
      const held: DocumentOutput = { output, frame: null, fresh: null };
      outputs.set(each, held);
      return () => {
        cancelFrame(each, held);
        output.remove();
        if (outputs.get(each) === held) {
          outputs.delete(each);
        }
        // Words set in the task that closes the document, as hiding a popout's last panel from
        // inside it closes its window, were never heard there: another window's output says them.
        const words = held.fresh;
        held.fresh = null;
        if (words !== null) {
          announce(words);
        }
      };
    },
  };
}
