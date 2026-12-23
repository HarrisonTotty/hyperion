/**
 * The tab strip's hiding keys under the lock (plan W04, W04.T2; Design note 4): Dockview 8.11.1's
 * strip closes the focused tab on Delete or Backspace, checking nothing, so the lock stops those two
 * keys before the strip hears them.
 */

import type { ViewLock } from "./viewLock";

/** An event target that can be matched against a selector, an element of any window's realm. */
interface MatchingTarget {
  matches(selector: string): boolean;
}

/**
 * Whether `target` can be matched against a selector, read by its own `matches`: an element of a
 * popout belongs to that window's realm, where `instanceof Element` is false.
 */
function canMatch(target: EventTarget): target is EventTarget & MatchingTarget {
  return "matches" in target && typeof target.matches === "function";
}

/**
 * Stops Delete and Backspace on a focused tab of `document` while the view is locked (Design note
 * 4), so that the strip hides nothing; every other key, and either key elsewhere (a panel's text
 * field among them), goes on as it would.
 *
 * @remarks
 * The keys are stopped in the capture phase, on their way to the tab, the target the strip reads
 * them on. `addDockDocumentSetup` runs it in every dock document, the main one and each popout's.
 *
 * @returns Its end.
 */
export function guardLockedTabKeys(document: Document, lock: ViewLock): () => void {
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!lock.get() || (event.key !== "Delete" && event.key !== "Backspace")) {
      return;
    }
    const target = event.target;
    if (target !== null && canMatch(target) && target.matches(".dv-tab")) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  document.addEventListener("keydown", onKeyDown, { capture: true });
  return () => {
    document.removeEventListener("keydown", onKeyDown, { capture: true });
  };
}
