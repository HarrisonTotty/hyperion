/**
 * View > Instrument Panels (plan W02, W02.T7.b; Design notes 3 and 9): every panel the dock
 * reports, by its panel-system category, as menu data.
 *
 * @remarks
 * Pure, drawn from the dock's last report main accepted: the menu holds no layout state of its own,
 * so the two can't disagree for longer than one round trip. Before the first report it is disabled.
 * Categories keep the panel system's order, one with no available panel is left out, and Debug
 * stands only in a development build. Each panel is a checkbox, checked while shown, followed by
 * each shown further copy's (Decision 8), then New `<TITLE>` where it allows several, disabled at
 * the cap. Under Lock View every panel's item is disabled, New included (plan W04, Design note 13).
 */

import type { DockReport } from "../../preload/api";
import {
  instanceId,
  instanceTitle,
  nextCopy,
  PANEL_CATALOGUE,
  PANEL_CATEGORIES,
  type PanelCatalogueEntry,
  parseInstanceId,
} from "../../renderer/src/dock/catalogue";
import type { MenuEntry, MenuSubmenu } from "./template";

/** The submenu's label. */
export const INSTRUMENT_PANELS_LABEL = "Instrument Panels";

/**
 * A panel's checkbox, its first copy's, then each shown further copy's, then New `<TITLE>`; each
 * disabled while `locked`.
 */
function panelEntries(
  entry: PanelCatalogueEntry,
  shown: ReadonlySet<string>,
  locked: boolean,
): ReadonlyArray<MenuEntry> {
  const copies = [...shown]
    .flatMap((id) => {
      const parsed = parseInstanceId(id);
      return parsed !== null && parsed.panel === entry.id && parsed.copy > 1 ? [parsed.copy] : [];
    })
    .toSorted((a, b) => a - b);
  const checkbox = (copy: number): MenuEntry => {
    const instance = instanceId(entry.id, copy);
    return {
      kind: "checkbox",
      label: instanceTitle(entry.id, copy),
      checked: shown.has(instance),
      enabled: !locked,
      action: { kind: "command", command: { kind: "toggle-panel", panel: instance } },
    };
  };
  const newCopy: MenuEntry = {
    kind: "action",
    label: `New ${entry.title}`,
    action: { kind: "command", command: { kind: "new-copy", panel: entry.id } },
    // Disabled once every copy to the cap is shown, which bounds the menu.
    enabled: !locked && nextCopy(entry.id, shown) !== null,
  };
  return [checkbox(1), ...copies.map(checkbox), ...(entry.copies === "several" ? [newCopy] : [])];
}

/**
 * Instrument Panels from the dock's last report, or disabled where none has come.
 *
 * @remarks
 * Under the lock the submenus stay open, so that the checks still say what is shown; their items
 * are disabled.
 *
 * @param developmentBuild - `MenuState.developmentBuild`, under which alone Debug stands.
 * @param locked - `MenuState.locked` (plan W04): every panel's item is disabled, New included.
 */
export function instrumentPanelsMenu(
  dock: DockReport | null,
  developmentBuild: boolean,
  locked: boolean,
): MenuSubmenu {
  if (dock === null) {
    return { kind: "submenu", label: INSTRUMENT_PANELS_LABEL, enabled: false, entries: [] };
  }
  const available = new Set(dock.panels.filter((each) => each.available).map((each) => each.id));
  const shown = new Set(dock.panels.filter((each) => each.shown).map((each) => each.id));
  const categories = PANEL_CATEGORIES.filter(
    (category) => category.id !== "debug" || developmentBuild,
  ).flatMap((category): ReadonlyArray<MenuSubmenu> => {
    const panels = PANEL_CATALOGUE.filter(
      (entry) => entry.category === category.id && available.has(entry.id),
    );
    return panels.length === 0
      ? []
      : [
          {
            kind: "submenu",
            label: category.label,
            entries: panels.flatMap((entry) => panelEntries(entry, shown, locked)),
          },
        ];
  });
  return {
    kind: "submenu",
    label: INSTRUMENT_PANELS_LABEL,
    // A build that offers no panel has nothing to list.
    enabled: categories.length > 0,
    entries: categories,
  };
}
