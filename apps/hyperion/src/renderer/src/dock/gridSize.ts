/**
 * The main grid never falls to 0 px (plan W03, W03.T6; the validation's must-fix of val-last2).
 *
 * @remarks
 * A popped-out panel's group stays in the main grid, hidden, 0 px across, for its popout to dock
 * back into. Where a column holds only such groups and the last group beside it goes, Dockview
 * 8.11.1's `removeView` makes that column the grid's root at the size it had, so the grid is 0 px
 * wide. Dockview lays itself out again only as its element changes size, so until then main
 * refuses every save, whose grid must be more than 0 px, a panel docked back can't be seen, and a
 * reset gives each panel its minimum. So after each change of the layout, where the grid is 0 px
 * either way, it is laid out again at the dock element's own size. That runs as Dockview ends the
 * change, before its layout change, which the save reads a microtask later; the layout changes
 * nothing that a second pass would find again.
 */

import type { DockviewApi } from "dockview-react";

/** The dock element's own size, in CSS pixels. */
export interface DockSizePx {
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * The size of `element`, the element Dockview lays its main grid out in: `null` where there is
 * none, or it is not in its document.
 */
export function dockSizeOf(element: HTMLElement | null): DockSizePx | null {
  if (element === null || !element.isConnected) {
    return null;
  }
  return { widthPx: element.clientWidth, heightPx: element.clientHeight };
}

/**
 * Keeps `api`'s main grid from standing at 0 px: after each change of the layout that leaves it
 * 0 px wide or high, it is laid out at `measure`'s size.
 *
 * @param measure - The dock element's size now; `null`, or a size of 0 px either way, as where
 *   the element is not laid out yet or not shown, leaves the grid as it is.
 * @returns Its end.
 */
export function keepGridSized(api: DockviewApi, measure: () => DockSizePx | null): () => void {
  const subscription = api.onDidMutateLayout(() => {
    if (api.width > 0 && api.height > 0) {
      return;
    }
    const size = measure();
    if (size !== null && size.widthPx > 0 && size.heightPx > 0) {
      api.layout(size.widthPx, size.heightPx, true);
    }
  });
  return () => {
    subscription.dispose();
  };
}
