/**
 * A tab's menu (plan W02, Design note 14; plan W03, Design note 9; plan W07, Design note 10): `POP
 * OUT` and `DOCK BACK` where they apply, `MOVE` where the dock's keyboard move stands, then `HIDE`,
 * with no maximize, which the dock doesn't offer, each with its key, for HYPERION's own `DockMenu`.
 */

import type { DockviewApi, IDockviewPanel } from "dockview-react";
import { createElement } from "react";

import { handFocusOn } from "./dockKeys";
import type { DockMenuItem } from "./DockMenu";
import { MoveKeys } from "./MoveKeys";
import { instanceOf, offeredMove } from "./moveSession";
import type { HostValue } from "./panelHost";
import { canPopOut, dockBack, inPopout, isPopoutOpening, popOut } from "./popouts";

/** The tab a menu is for: its panel, in the dock of `api`. */
export interface TabMenuTarget {
  readonly api: DockviewApi;
  readonly panel: IDockviewPanel;
}

/** `HIDE`'s key, Delete on the focused tab, as the item shows it. */
export const HIDE_KEY = "DELETE";

/**
 * The items of a tab's menu: `POP OUT` for a tab of the main grid, or one of several in a popout;
 * `DOCK BACK` for a tab in a popout; `MOVE`, which starts the keyboard's move of its panel as Ctrl+M
 * does, and shows that key (plan W07, W07.T5.b), where the dock's move stands; and `HIDE`, which
 * hides its panel as Delete in its strip does, and shows that key. None drops the focus
 * ({@link handFocusOn}): `HIDE` gives it to the next tab, else the one before, as Delete does, else
 * to the shown tab of the group beside, and `DOCK BACK` of a part of a popout the same there.
 *
 * @remarks
 * While the view is locked (plan W04, Design note 4) it offers nothing, and the tab opens no menu.
 * A menu opened before the lock closes as it comes (`DockTab`); each item also reads the lock again
 * as it is chosen, and does nothing under it (Design note 5, "Refused as well as disabled").
 *
 * @param lock - The dock's lock, read as the menu opens and as an item is chosen.
 */
export function tabMenuItems(
  { api, panel }: TabMenuTarget,
  lock: Pick<HostValue<boolean>, "get">,
): ReadonlyArray<DockMenuItem> {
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
  const items: DockMenuItem[] = [];
  if (canPopOut(api, panel)) {
    items.push({
      label: "POP OUT",
      keys: null,
      run: unlessLocked(() => {
        void popOut(api, panel).catch((error: unknown) => {
          console.error("dock: the tab could not be popped out", error);
        });
      }),
    });
  }
  // Not while a tab of the group pops out, the header's `DOCK BACK` then reading `PENDING`.
  if (inPopout(panel) && !isPopoutOpening(panel)) {
    items.push({
      label: "DOCK BACK",
      keys: null,
      // The tab leaves its popout, the focused window, with the focus, which `dockBack` gives to
      // the next tab there, else to the next group's shown tab: Chromium gives it to nothing.
      run: unlessLocked(() => {
        dockBack(api, panel);
      }),
    });
  }
  // The dock's move, which its session offers while it is attached to this dock (W07.T5.b).
  const move = offeredMove(api);
  const instance = instanceOf(panel.id);
  if (move !== null && instance !== null) {
    // Held back, with why, where no group takes it (the val-stack-3 ruling 6).
    const heldBack = move.heldBack(instance);
    items.push({
      label: "MOVE",
      keys: createElement(MoveKeys, { platform: move.platform }),
      ...(heldBack === null ? {} : { heldBack }),
      // Chosen once the menu has closed and given the focus back to the tab.
      run: unlessLocked(() => {
        move.start(instance);
      }),
    });
  }
  items.push({
    label: "HIDE",
    keys: HIDE_KEY,
    run: unlessLocked(() => {
      // As Delete in the strip has it (Dockview's `Tabs._closeTab`), the focus to the next tab,
      // else the one before it; and from a lone tab, to the shown tab of the group beside.
      handFocusOn(api, panel, () => {
        panel.api.close();
      });
    }),
  });
  return items;
}
