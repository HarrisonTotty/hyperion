import { DockviewReact } from "dockview-react";
import type { SavedLayout } from "../../../preload/api";
import type { DockviewApi, DockviewReadyEvent, IDockviewPanelProps } from "dockview-react";
import type { FunctionComponent } from "react";
import { useEffect, useMemo, useState } from "react";

import { rootRemPx } from "../lib/useElementSize";
import { PANEL_CATALOGUE, panelAvailable } from "./catalogue";
import { DockContext } from "./dockContext";
import type { DockFrameContext } from "./dockContext";
import { type DockBridge, DockController } from "./dockController";
import { watchDockKeys } from "./dockKeys";
import { DockHeaderActions } from "./DockHeaderActions";
import { DOCK_OPTIONS } from "./dockOptions";
import { DockTab } from "./DockTab";
import { DockWatermark } from "./DockWatermark";
import { fixedValue } from "./panelHost";
import { PanelStates } from "./panelState";
import { PanelFrame } from "./PanelFrame";
import { watchPopouts } from "./popouts";
import { tabMenuItems } from "./tabMenu";
import { watchTearOut } from "./tearOut";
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
  /** `HyperionApi.dock`, the bridge the dock reports to main through; none in a test's dock. */
  readonly bridge?: DockBridge | undefined;
  /**
   * The layout main kept (`loadLayout`, plan W02, W02.T8.b), or none for the default: read once,
   * when Dockview is ready.
   */
  readonly layout?: SavedLayout | undefined;
  /** Called once Dockview is ready and the layout loaded, the default's title `DEFAULT`. */
  readonly onReady: (ready: DockReady) => void;
}

/**
 * The main window's dock (plan W02, W02.T4.a): Dockview's React dock over the registry's panels,
 * loaded with the layout main kept, or the default.
 *
 * @remarks
 * It owns the panels' state stores and the hosts' feeds, which its frames read through
 * {@link DockContext}; the lock's feed is a fixed `false` until W04. Its logic is the
 * {@link DockController}'s, made once Dockview is ready, with the main document's rem for the
 * panels' minimums. It wears {@link HYPERION_DOCK_THEME}, with {@link DockTab} for every tab and
 * {@link DockWatermark} while it holds no panel (W02.T4.c), and listens for its own keys on the main
 * document ({@link watchDockKeys}, W02.T5). It reports to main and saves its layout through
 * `bridge` (W02.T7.b, T8.b), at once on the main window's `pagehide`. A group pops out and docks
 * back from {@link DockHeaderActions} and a tab from its menu (plan W03, W03.T2), and main closes
 * each popout window Dockview lets go ({@link watchPopouts}).
 */
export function Dock({ developmentBuild, bridge, layout, onReady }: DockProps) {
  // Made once for the dock's life: the stores outlive every frame, and the lock's feed is fixed.
  const [stores] = useState(() => ({
    states: new PanelStates(),
    feeds: { locked: fixedValue(false) },
  }));
  const anyAvailable = PANEL_CATALOGUE.some((entry) => panelAvailable(entry, developmentBuild));
  // One value while its parts hold, so that the frames reading it render only when it changes.
  const frame = useMemo<DockFrameContext>(
    () => ({ ...stores, anyAvailable }),
    [stores, anyAvailable],
  );
  const [api, setApi] = useState<DockviewApi | null>(null);
  const [standing, setStanding] = useState<DockController | null>(null);
  // The dock's own keys on the main document while the dock stands; W03 adds each popout's.
  useEffect(() => (api === null ? undefined : watchDockKeys(document, api)), [api]);
  // Main closes the windows Dockview lets go, and a popout that can't open is logged (plan W03).
  useEffect(() => (api === null ? undefined : watchPopouts(api, bridge ?? null)), [api, bridge]);
  // A tab or a header dragged to where nothing took it opens in a popout (plan W03, Design note 12).
  useEffect(() => (api === null ? undefined : watchTearOut(api, bridge ?? null)), [api, bridge]);
  // The main window's pagehide saves the layout at once while the dock stands (Design note 10).
  useEffect(() => standing?.watchPage(window), [standing]);
  const ready = (event: DockviewReadyEvent): void => {
    const controller = new DockController(event.api, {
      developmentBuild,
      remPx: rootRemPx,
      newGroupId: DOCK_OPTIONS.groupIdGenerator,
      states: stores.states,
      bridge: bridge ?? null,
    });
    controller.restore(layout ?? controller.defaultSaved());
    setApi(event.api);
    setStanding(controller);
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
        getTabContextMenuItems={tabMenuItems}
        rightHeaderActionsComponent={DockHeaderActions}
        onReady={ready}
        {...DOCK_OPTIONS}
      />
    </DockContext>
  );
}
