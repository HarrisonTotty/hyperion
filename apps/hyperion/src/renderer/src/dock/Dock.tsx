import { DockviewReact } from "dockview-react";
import type { DockviewApi, DockviewReadyEvent, IDockviewPanelProps } from "dockview-react";
import type { FunctionComponent } from "react";
import { useEffect, useState } from "react";

import { rootRemPx } from "../lib/useElementSize";
import { PANEL_CATALOGUE, panelAvailable } from "./catalogue";
import { DockContext } from "./dockContext";
import type { DockFrameContext } from "./dockContext";
import { DockController } from "./dockController";
import { watchDockKeys } from "./dockKeys";
import { DOCK_OPTIONS } from "./dockOptions";
import { DockTab } from "./DockTab";
import { DockWatermark } from "./DockWatermark";
import { fixedValue } from "./panelHost";
import { PanelStates } from "./panelState";
import { PanelFrame } from "./PanelFrame";
import { DEFAULT_PRESET } from "./presets";
import { HYPERION_DOCK_THEME } from "./theme";

// Each panel's Dockview component key is its panel ID; every one is rendered by the one frame.
const COMPONENTS: Readonly<Record<string, FunctionComponent<IDockviewPanelProps>>> =
  Object.fromEntries(PANEL_CATALOGUE.map((entry) => [entry.id, PanelFrame]));

/** The dock once Dockview is ready: its controller, and its API for the main window's own steps. */
export interface DockReady {
  readonly controller: DockController;
  readonly api: DockviewApi;
}

interface DockProps {
  /** `HyperionApi.developmentBuild`: whether the development panels are offered. */
  readonly developmentBuild: boolean;
  /** Called once Dockview is ready and the default layout loaded, as `DEFAULT`. */
  readonly onReady: (ready: DockReady) => void;
}

/**
 * The main window's dock (plan W02, W02.T4.a): Dockview's React dock over the registry's panels,
 * loaded with the default layout.
 *
 * @remarks
 * It owns the panels' state stores and the hosts' feeds, which its frames read through
 * {@link DockContext}; the lock's feed is a fixed `false` until W04. Its logic is the
 * {@link DockController}'s, made once Dockview is ready, with the main document's rem for the
 * panels' minimums. It wears {@link HYPERION_DOCK_THEME}, with {@link DockTab} for every tab and
 * {@link DockWatermark} while it holds no panel (W02.T4.c), and listens for its own keys on the main
 * document ({@link watchDockKeys}, W02.T5). T8.b restores the saved layout in the default's place.
 */
export function Dock({ developmentBuild, onReady }: DockProps) {
  const [frame] = useState<DockFrameContext>(() => ({
    states: new PanelStates(),
    feeds: { locked: fixedValue(false) },
    anyAvailable: PANEL_CATALOGUE.some((entry) => panelAvailable(entry, developmentBuild)),
  }));
  const [api, setApi] = useState<DockviewApi | null>(null);
  // The dock's own keys on the main document while the dock stands; W03 adds each popout's.
  useEffect(() => (api === null ? undefined : watchDockKeys(document, api)), [api]);
  const ready = (event: DockviewReadyEvent): void => {
    const controller = new DockController(event.api, {
      developmentBuild,
      remPx: rootRemPx,
      newGroupId: DOCK_OPTIONS.groupIdGenerator,
    });
    controller.restore(controller.defaultLayout(), DEFAULT_PRESET);
    setApi(event.api);
    onReady({ controller, api: event.api });
  };
  return (
    <DockContext value={frame}>
      <DockviewReact
        className="dock"
        theme={HYPERION_DOCK_THEME}
        components={COMPONENTS}
        defaultTabComponent={DockTab}
        watermarkComponent={DockWatermark}
        onReady={ready}
        {...DOCK_OPTIONS}
      />
    </DockContext>
  );
}
