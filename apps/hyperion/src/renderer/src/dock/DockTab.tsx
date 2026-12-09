import type { IDockviewPanelHeaderProps } from "dockview-react";

import { instanceTitle, parseInstanceId } from "./catalogue";

/**
 * A dock panel's tab (plan W02, Design note 14): its title, with a further copy's number
 * (`TEST PATTERN 2`), from the registry.
 *
 * @remarks
 * Dockview's own tab around it is the `tab` of the strip's `tablist`, named by the panel's
 * Dockview title, which the controller sets from the registry too. T6 adds its `HIDE` button.
 */
export function DockTab({ api }: IDockviewPanelHeaderProps) {
  const parsed = parseInstanceId(api.id);
  const title = parsed === null ? (api.title ?? api.id) : instanceTitle(parsed.panel, parsed.copy);
  return (
    <span className="dock-tab">
      <span className="dock-tab__title">{title}</span>
    </span>
  );
}
