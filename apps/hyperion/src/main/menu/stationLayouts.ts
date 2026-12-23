/**
 * View > Station Layouts (plan W06, W06.T4; Design note 9): the presets as radio items, Reset to
 * Default and Restore Previous Layout, as menu data; and File's Import Layout… and Export Layout…
 * (W06.T6).
 *
 * @remarks
 * Pure, drawn from the dock's last report main accepted, as Instrument Panels is: the presets come
 * in the report's order, the built-ins' then the profile's own by name, all adjacent, since
 * Electron's radio item clears "all adjacent items in the same menu", so they form one group. The
 * active preset is checked, and none is while the station title reads `CUSTOM`. Before the first
 * report the submenu is disabled. Under the lock the presets, Reset to Default and Restore Previous
 * Layout are disabled, and the dock refuses their commands (`lockRefuses`); the submenu itself
 * stays open, and Save Layout As… and Delete Layout… stay offered, since they move no panel
 * (W06.T5). Delete Layout… is disabled while the profile holds no preset of its own.
 */

import type { DockReport } from "../../preload/api";
import type { MenuEntry, MenuSubmenu } from "./template";

/** The submenu's label. */
export const STATION_LAYOUTS_LABEL = "Station Layouts";

/**
 * Station Layouts from the dock's last report, or disabled where none has come.
 *
 * @param locked - `MenuState.locked` (plan W04): the presets, Reset and Restore are disabled.
 */
export function stationLayoutsMenu(dock: DockReport | null, locked: boolean): MenuSubmenu {
  if (dock === null) {
    return { kind: "submenu", label: STATION_LAYOUTS_LABEL, enabled: false, entries: [] };
  }
  const presets = dock.presets.map(({ name }): MenuEntry => ({
    kind: "radio",
    label: name,
    checked: name === dock.activePreset,
    enabled: !locked,
    action: { kind: "command", command: { kind: "apply-preset", name } },
  }));
  return {
    kind: "submenu",
    label: STATION_LAYOUTS_LABEL,
    entries: [
      ...presets,
      { kind: "separator" },
      {
        kind: "action",
        label: "Save Layout As…",
        action: { kind: "command", command: { kind: "save-preset" } },
        enabled: true,
      },
      {
        kind: "action",
        label: "Delete Layout…",
        action: { kind: "command", command: { kind: "delete-preset" } },
        enabled: dock.presets.some((preset) => !preset.builtIn),
      },
      { kind: "separator" },
      {
        kind: "action",
        label: "Reset to Default",
        action: { kind: "command", command: { kind: "reset-layout" } },
        enabled: !locked,
      },
      {
        kind: "action",
        label: "Restore Previous Layout",
        action: { kind: "command", command: { kind: "restore-previous" } },
        enabled: !locked && dock.hasPrevious,
      },
    ],
  };
}

/**
 * File's Import Layout… and Export Layout… (plan W06, W06.T6; Design note 11), at its head, as
 * menu data: both disabled before the first report, and Import Layout… under the lock too, whose
 * command the dock refuses (`lockRefuses`). Export Layout… changes no arrangement, so it stays
 * offered under the lock.
 *
 * @param locked - `MenuState.locked` (plan W04).
 */
export function layoutFileItems(dock: DockReport | null, locked: boolean): readonly MenuEntry[] {
  return [
    {
      kind: "action",
      label: "Import Layout…",
      action: { kind: "command", command: { kind: "import-layout" } },
      enabled: dock !== null && !locked,
    },
    {
      kind: "action",
      label: "Export Layout…",
      action: { kind: "command", command: { kind: "export-layout" } },
      enabled: dock !== null,
    },
  ];
}
