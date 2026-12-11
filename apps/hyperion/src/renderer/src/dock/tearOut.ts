/**
 * The tear-out (plan W03, Design note 12): a tab or a group's header dragged to where nothing took
 * it opens in a popout under the cursor, as Pop Out does without a drag.
 *
 * @remarks
 * Dockview fires `onWillDragPanel` and `onWillDragGroup` in its drag source's `dragstart`, before
 * its fallback sets `text/plain` on a drag carrying nothing, so setting {@link PANEL_DRAG_TYPE}
 * there leaves the drag no type another application takes. The watch keeps the drag's grab offset
 * and its group's size, and listens for `dragend` on the drag's source element itself, which a
 * drop may have moved into another document. A `dragend` whose `dropEffect` is `"none"` was let go
 * where nothing took it: main says whether the cursor stands in a HYPERION window, where the drop
 * is cancelled, or where on the desktop the popout opens (`main/tearOut.ts`). Every event is read
 * by its members, never by `instanceof DragEvent`, since a drag in a popout belongs to that
 * window's realm. A touch or pen drag runs on pointer events, which carry no `dataTransfer` and fire
 * no `dragend`: it never tears out, and Pop Out stays its path. CSS px are DIP while the zoom is
 * held (Design note 5).
 */

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";

import type { DockApi, TearOutRequest } from "../../../preload/api";
import type { HostValue } from "./panelHost";
import { popOut, type PopoutItem } from "./popouts";

/**
 * The private data type every tab and group drag carries, and the only one, so that no other
 * application, a text editor among them, takes the drop.
 */
export const PANEL_DRAG_TYPE = "application/x-hyperion-panel";

/** The `dropEffect` of a `dragend` read by its members, or `null` where it carries none. */
function dropEffectOf(event: Event): string | null {
  const transfer: unknown = Reflect.get(event, "dataTransfer");
  if (typeof transfer !== "object" || transfer === null) {
    return null;
  }
  const effect: unknown = Reflect.get(transfer, "dropEffect");
  return typeof effect === "string" ? effect : null;
}

/**
 * Watches the dock's drags for a tear-out (Design note 12): each tab or group drag carries
 * {@link PANEL_DRAG_TYPE} alone, and one that nothing took and that main finds outside every
 * HYPERION window pops its tab's panel, or its header's group, out at main's box.
 *
 * @param dock - The bridge to main, or `null` in a window that has none, a test's dock: its drags
 *   carry the private type and never tear out.
 * @param lock - The view's lock (plan W04, Design note 5): no drag starts under `disableDnd`, and
 *   a drag that ends while it holds pops nothing out, whatever main answers. Always given, so that
 *   a dock can't watch its drags without it.
 * @returns Its end, after which no answer still to come pops anything out.
 */
export function watchTearOut(
  api: DockviewApi,
  dock: Pick<DockApi, "tearOut"> | null,
  lock: Pick<HostValue<boolean>, "get">,
): () => void {
  let stopped = false;
  /** Stops the last drag's wait for its `dragend`, so that one drag's end is heard once. */
  let stopWaiting: (() => void) | null = null;

  const tearOut = async (
    request: TearOutRequest,
    item: PopoutItem,
    stands: () => boolean,
  ): Promise<void> => {
    if (dock === null || lock.get()) {
      return;
    }
    const answer = await dock.tearOut(request);
    // The item may have gone, or the lock come, while main answered; `popOut` refuses what
    // `canPopOut` does, all a popout holds among it, and moves the focus into the new window.
    if (stopped || answer.kind === "inside" || !stands() || lock.get()) {
      return;
    }
    await popOut(api, item, answer.box);
  };

  const begin = (
    native: DragEvent | PointerEvent,
    item: PopoutItem,
    group: DockviewGroupPanel,
    stands: () => boolean,
  ): void => {
    stopWaiting?.();
    stopWaiting = null;
    // A pointer drag (touch or pen) carries no transfer, and its end is no `dragend`.
    if (!("dataTransfer" in native) || native.dataTransfer === null) {
      return;
    }
    native.dataTransfer.setData(PANEL_DRAG_TYPE, "");
    const source = native.currentTarget;
    if (source === null || dock === null) {
      return;
    }
    const box = group.element.getBoundingClientRect();
    const request: TearOutRequest = {
      sizePx: { width: box.width, height: box.height },
      grabPx: { x: native.clientX - box.left, y: native.clientY - box.top },
    };
    const onEnd = (end: Event): void => {
      stopWaiting = null;
      if (stopped || dropEffectOf(end) !== "none") {
        return;
      }
      void tearOut(request, item, stands).catch((error: unknown) => {
        console.warn("dock: a tear-out failed", error);
      });
    };
    source.addEventListener("dragend", onEnd, { once: true });
    stopWaiting = () => {
      source.removeEventListener("dragend", onEnd);
    };
  };

  const panels = api.onWillDragPanel((event) => {
    const { panel } = event;
    begin(event.nativeEvent, panel, panel.group, () => api.getPanel(panel.id) === panel);
  });
  const groups = api.onWillDragGroup((event) => {
    const { group } = event;
    begin(event.nativeEvent, group, group, () => api.getGroup(group.id) === group);
  });
  return () => {
    stopped = true;
    stopWaiting?.();
    panels.dispose();
    groups.dispose();
  };
}
