/**
 * A splitter's drag by the pointer, in any dock document (plan W03, W03.T6): Dockview tells the main
 * grid's at its end as a layout change, but a popout's grid tells its API nothing, so the drag's end
 * is read from the pointer here.
 */

import type { DockDocumentSetup } from "./dockDocuments";

/** A splitter between two views of a grid, Dockview's `.dv-sash`. */
const SASH = ".dv-sash";

/** What ends Dockview's drag of a splitter, on the splitter's document (`Splitview`'s `end`). */
const DRAG_ENDS = ["pointerup", "pointercancel", "contextmenu"] as const;

/** Whether an event's target is an element, of whatever realm: a popout's is its own window's. */
function isElement(target: EventTarget | null): target is Element {
  return target !== null && "nodeType" in target && target.nodeType === 1;
}

/**
 * A dock document setup (plan W03, Design note 15) that calls `onEnd` as each drag of a splitter by
 * the pointer ends in its document, where Dockview's own drag ends.
 *
 * @remarks
 * Both are captured, so that no handler stopping the pointer's events hides a drag. Like Dockview's,
 * a drag ends at the first release, cancel or context menu, of any pointer.
 */
export function sashDragEnds(onEnd: () => void): DockDocumentSetup {
  return (document) => {
    let dragging = false;
    const started = (event: Event): void => {
      if (isElement(event.target) && event.target.closest(SASH) !== null) {
        dragging = true;
      }
    };
    const ended = (): void => {
      if (dragging) {
        dragging = false;
        onEnd();
      }
    };
    document.addEventListener("pointerdown", started, true);
    for (const type of DRAG_ENDS) {
      document.addEventListener(type, ended, true);
    }
    return () => {
      document.removeEventListener("pointerdown", started, true);
      for (const type of DRAG_ENDS) {
        document.removeEventListener(type, ended, true);
      }
    };
  };
}
