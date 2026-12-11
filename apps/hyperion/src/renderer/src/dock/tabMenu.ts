/**
 * A tab's context menu (plan W02, Design note 14; plan W03, Design note 9): `POP OUT` and `DOCK
 * BACK` where they apply, then `HIDE`, with no maximize, which the dock doesn't offer.
 */

import type { GetTabContextMenuItemsParams, ReactContextMenuItemConfig } from "dockview-react";

import type { HostValue } from "./panelHost";
import { canPopOut, dockBack, inPopout, isPopoutOpening, popOut } from "./popouts";

/**
 * The items of a tab's context menu: `POP OUT` for a tab of the main grid, or one of several in a
 * popout; `DOCK BACK` for a tab in a popout; and `HIDE`, which hides its panel as Delete in its
 * strip does.
 *
 * @remarks
 * Dockview 8.11.1's menu takes no key, so it is the pointer's: the keyboard pops out and docks back
 * from the group header's actions (`DockHeaderActions`). While the view is locked (plan W04, Design
 * note 4) it offers nothing, which Dockview shows as no menu. A menu opened before the lock stays
 * open as it comes, since Dockview dismisses it only on a key, a pointer down outside it or a
 * resize, so each item reads the lock again as it is chosen, and does nothing under it (Design
 * note 5, "Refused as well as disabled").
 *
 * @param lock - The dock's lock, read as the menu opens and as an item is chosen.
 */
export function tabMenuItems(
  params: GetTabContextMenuItemsParams,
  lock: Pick<HostValue<boolean>, "get">,
): ReactContextMenuItemConfig[] {
  if (lock.get()) {
    return [];
  }
  /** `act`, unless the lock has come since the menu opened. */
  const unlessLocked =
    (act: () => void): (() => void) =>
    () => {
      if (!lock.get()) {
        act();
      }
    };
  const items: ReactContextMenuItemConfig[] = [];
  if (canPopOut(params.api, params.panel)) {
    items.push({
      label: "POP OUT",
      action: unlessLocked(() => {
        void popOut(params.api, params.panel).catch((error: unknown) => {
          console.error("dock: the tab could not be popped out", error);
        });
      }),
    });
  }
  // Not while a tab of the group pops out, the header's `DOCK BACK` then reading `PENDING`.
  if (inPopout(params.panel) && !isPopoutOpening(params.panel)) {
    items.push({
      label: "DOCK BACK",
      action: unlessLocked(() => {
        dockBack(params.api, params.panel);
      }),
    });
  }
  items.push({
    label: "HIDE",
    action: unlessLocked(() => {
      params.panel.api.close();
    }),
  });
  return items;
}
