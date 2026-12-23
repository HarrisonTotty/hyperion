import type { IDockviewPanelProps } from "dockview-react";
import { useState } from "react";

import { instanceId, parseInstanceId } from "./catalogue";
import type { PanelId, PanelInstanceId } from "./catalogue";
import { useDockContext } from "./dockContext";
import type { DockFrameContext } from "./dockContext";
import { createPanelHost } from "./panelHost";
import type { PanelHost } from "./panelHost";
import type { PanelStore } from "./panelState";
import { panelDefinition } from "./registry";

/** What a frame holds for its life: its panel's instance, host and store. */
interface FramedPanel {
  readonly panel: PanelId;
  readonly instance: PanelInstanceId;
  readonly copy: number;
  readonly host: PanelHost;
  readonly store: PanelStore;
}

/** The frame's panel, or `null` for an ID outside the grammar. */
function framedPanel(api: IDockviewPanelProps["api"], dock: DockFrameContext): FramedPanel | null {
  const parsed = parseInstanceId(api.id);
  if (parsed === null) {
    return null;
  }
  const instance = instanceId(parsed.panel, parsed.copy);
  return {
    panel: parsed.panel,
    instance,
    copy: parsed.copy,
    host: createPanelHost(api, dock.feeds),
    store: dock.states.of(instance),
  };
}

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
  // Taken once, for the frame's life: the host follows the panel into any window and needs no
  // disposal, and the store is the instance's while it is shown, whatever the dock does to its map.
  const [framed] = useState(() => framedPanel(api, dock));
  if (framed === null) {
    return null;
  }
  const Panel = panelDefinition(framed.panel).component;
  return (
    <Panel instance={framed.instance} copy={framed.copy} host={framed.host} store={framed.store} />
  );
}
