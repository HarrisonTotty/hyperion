/**
 * The tab strips' wheel guard (plan W07, Design note 9): a clipped strip never scrolls by the
 * operator's hand, by the wheel or a sideways swipe, in any dock document.
 */

/** A tab strip, Dockview's `.dv-tabs-container`. */
const STRIP = ".dv-tabs-container";

/** Whether an event's target is an element, of whatever realm: a popout's is its own window's. */
function isElement(target: EventTarget | null): target is Element {
  return target !== null && "nodeType" in target && target.nodeType === 1;
}

/**
 * Stops every wheel over a tab strip in `document` before the strip's own handler, which sets its
 * `scrollLeft` whatever its scrollbars (`Tabs`, `tabs.ts`), until the returned function is called:
 * a dock document setup (plan W03, Design note 15).
 *
 * @remarks
 * In the capture phase, passive, and `stopPropagation` alone: a listener that is not passive would
 * hold every wheel scroll in the document, a list's among them. The strip's `overflow: hidden`
 * (`styles.css`) keeps the browser's own scroll off it, and a scroll set by the strip's watcher, or
 * the browser's to a focused tab, still moves it.
 */
export function guardStripWheel(document: Document): () => void {
  const wheel = (event: WheelEvent): void => {
    if (isElement(event.target) && event.target.closest(STRIP) !== null) {
      event.stopPropagation();
    }
  };
  document.addEventListener("wheel", wheel, { capture: true, passive: true });
  return () => {
    document.removeEventListener("wheel", wheel, { capture: true });
  };
}
