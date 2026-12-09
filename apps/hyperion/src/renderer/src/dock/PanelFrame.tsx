import type { IDockviewPanelProps } from "dockview-react";
import { useState } from "react";

import { instanceId, parseInstanceId } from "./catalogue";
import { useDockContext } from "./dockContext";
import { createPanelHost } from "./panelHost";
import { panelDefinition } from "./registry";

/**
 * The frame Dockview renders for every panel (plan W02, W02.T4.a): it makes the panel's host over
 * its Dockview API and hands the registry's component its instance, copy, host and store.
 *
 * @remarks
 * A panel's Dockview component key is its panel ID and its Dockview ID its instance ID. One whose ID
 * is outside the grammar renders nothing: the saved layout's parser drops such a panel before it
 * loads (W02.T8).
 */
export function PanelFrame({ api }: IDockviewPanelProps) {
  const dock = useDockContext();
  // One host for the frame's life: it follows the panel into any window, and needs no disposal.
  const [host] = useState(() => createPanelHost(api, dock.feeds));
  const parsed = parseInstanceId(api.id);
  if (parsed === null) {
    return null;
  }
  const instance = instanceId(parsed.panel, parsed.copy);
  const Panel = panelDefinition(parsed.panel).component;
  return (
    <Panel instance={instance} copy={parsed.copy} host={host} store={dock.states.of(instance)} />
  );
}
