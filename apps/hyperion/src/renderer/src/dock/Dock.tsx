import { DockviewReact } from "dockview-react";
import type { DockviewReadyEvent, IDockviewPanelProps } from "dockview-react";
import type { FunctionComponent } from "react";
import { useState } from "react";

import { rootRemPx } from "../lib/useElementSize";
import { PANEL_CATALOGUE } from "./catalogue";
import { DockContext } from "./dockContext";
import type { DockFrameContext } from "./dockContext";
import { DockController } from "./dockController";
import { DOCK_OPTIONS } from "./dockOptions";
import { fixedValue } from "./panelHost";
import { PanelStates } from "./panelState";
import { PanelFrame } from "./PanelFrame";

// Each panel's Dockview component key is its panel ID; every one is rendered by the one frame.
const COMPONENTS: Readonly<Record<string, FunctionComponent<IDockviewPanelProps>>> =
  Object.fromEntries(PANEL_CATALOGUE.map((entry) => [entry.id, PanelFrame]));

interface DockProps {
  /** `HyperionApi.developmentBuild`: whether the development panels are offered. */
  readonly developmentBuild: boolean;
}

/**
 * The main window's dock (plan W02, W02.T4.a): Dockview's React dock over the registry's panels,
 * loaded with the default layout.
 *
 * @remarks
 * It owns the panels' state stores and the hosts' feeds, which its frames read through
 * {@link DockContext}; the lock's feed is a fixed `false` until W04. Its logic is the
 * {@link DockController}'s, made once Dockview is ready, with the main document's rem for the
 * panels' minimums. T8.b restores the saved layout in the default's place.
 */
export function Dock({ developmentBuild }: DockProps) {
  const [frame] = useState<DockFrameContext>(() => ({
    states: new PanelStates(),
    feeds: { locked: fixedValue(false) },
  }));
  const ready = (event: DockviewReadyEvent): void => {
    const controller = new DockController(event.api, {
      developmentBuild,
      remPx: rootRemPx,
      newGroupId: DOCK_OPTIONS.groupIdGenerator,
    });
    controller.restore(controller.defaultLayout());
  };
  return (
    <DockContext value={frame}>
      <DockviewReact className="dock" components={COMPONENTS} onReady={ready} {...DOCK_OPTIONS} />
    </DockContext>
  );
}
