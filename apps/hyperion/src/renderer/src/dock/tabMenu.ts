/**
 * A tab's context menu (plan W02, Design note 14): `HIDE` alone, with no maximize, which the dock
 * doesn't offer; W03 adds Pop Out and Dock Back.
 */

import type { GetTabContextMenuItemsParams, ReactContextMenuItemConfig } from "dockview-react";

/** The items of a tab's context menu: `HIDE`, which hides its panel as Delete in its strip does. */
export function tabMenuItems(params: GetTabContextMenuItemsParams): ReactContextMenuItemConfig[] {
  return [
    {
      label: "HIDE",
      action: () => {
        params.panel.api.close();
      },
    },
  ];
}
