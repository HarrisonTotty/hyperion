import { DockviewReact } from "dockview-react";
import type { FramePacingName, SavedLayout, SavedPreset } from "../../../preload/api";
import type { DockviewApi, DockviewReadyEvent, IDockviewPanelProps } from "dockview-react";
import type { FunctionComponent } from "react";
import { useContext, useEffect, useMemo, useRef, useState } from "react";

import { rootRemPx } from "../lib/useElementSize";
import { createDockAnnouncer } from "./announcer";
import { createTabMenuOpeners } from "./tabMenus";
import { PANEL_CATALOGUE, panelAvailable } from "./catalogue";
import { DockContext, TabStripsContext } from "./dockContext";
import { addDockDocumentSetup } from "./dockDocuments";
import { watchLayoutKeys } from "./layoutKeys";
import { guardLockedTabKeys } from "./lockedTabKeys";
import { createMoveSession } from "./moveSession";
import { MovePreview } from "./MovePreview";
import type { DockFrameContext } from "./dockContext";
import { type DockBridge, DockController } from "./dockController";
import { watchDockKeys } from "./dockKeys";
import { DockHeaderActions } from "./DockHeaderActions";
import { DOCK_OPTIONS } from "./dockOptions";
import { DockTab } from "./DockTab";
import { DockWatermark } from "./DockWatermark";
import { refuseFullDrops } from "./fullDrops";
import { dockSizeOf } from "./gridSize";
import { type HostFeeds, useHostValue } from "./panelHost";
import { DockGpuProvider } from "./gpu/DockGpuProvider";
import { DockViews } from "./gpu/dockViews";
import { PanelStates } from "./panelState";
import { PanelFrame } from "./PanelFrame";
import { watchPopouts } from "./popouts";
import { guardStripWheel } from "./stripWheel";
import { domStripMeasure, stripsHandOff, watchTabStrips } from "./tabStrip";
import { watchTearOut } from "./tearOut";
import { HYPERION_DOCK_THEME } from "./theme";
import { createViewLock, lockOptions, ViewLockContext } from "./viewLock";

// Each panel's Dockview component key is its panel ID; every one is rendered by the one frame.
const COMPONENTS: Readonly<Record<string, FunctionComponent<IDockviewPanelProps>>> =
  Object.fromEntries(PANEL_CATALOGUE.map((entry) => [entry.id, PanelFrame]));

/** The dock once Dockview is ready: its controller, and its API for the main window's own steps. */
export interface DockReady {
  readonly controller: DockController;
  readonly api: DockviewApi;
  /** What the dock feeds every panel's host: the lock among them (plan W04, Design note 1). */
  readonly feeds: HostFeeds;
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
  /**
   * The profile's own presets main gave (`loadPresets`, plan W06, W06.T4), read with the layout,
   * so that its first restore knows them; unknown where not given. Read once, when Dockview is
   * ready: a later write reaches the controller through its `setPresets`.
   */
  readonly presets?: ReadonlyArray<SavedPreset> | undefined;
  /** Called once Dockview is ready and the layout loaded, the default's title `DEFAULT`. */
  readonly onReady: (ready: DockReady) => void;
  /**
   * How the GPU panels' views are paced, the launch's `--frame-pacing` (plan W05): a mount without
   * it, a test's, counts frames, as `VIEW`'s does.
   */
  readonly framePacing?: FramePacingName | undefined;
  /**
   * The platform the client runs on, `window.hyperion.platform`, for the keys a tab's `MOVE` shows
   * (plan W07, W07.T5.b): a mount without it, a test's, shows Linux's.
   */
  readonly platform?: string | undefined;
}

/**
 * The main window's dock (plan W02, W02.T4.a): Dockview's React dock over the registry's panels,
 * loaded with the layout main kept, or the default.
 *
 * @remarks
 * It owns the panels' state stores and the hosts' feeds, which its frames read through
 * {@link DockContext}, the lock's feed being {@link ViewLockContext}'s lock, or an unlocked one of
 * its own where none is given (plan W04, Design note 1). Dockview takes the lock's two options as
 * props, so a dock whose lock starts set is built locked, before its layout loads (Design notes 2
 * and 8). Its logic is the
 * {@link DockController}'s, made once Dockview is ready, with the main document's rem for the
 * panels' minimums. It wears {@link HYPERION_DOCK_THEME}, with {@link DockTab} for every tab and
 * {@link DockWatermark} while it holds no panel (W02.T4.c), and listens for its own keys in every dock
 * document ({@link watchDockKeys}, W02.T5; W03.T3). It reports to main and saves its layout through
 * `bridge` (W02.T7.b, T8.b), at once on the main window's `pagehide`. A group pops out and docks
 * back from {@link DockHeaderActions} and a tab from its menu, HYPERION's own, which `DockTab`
 * opens, Dockview given none (plan W03, W03.T2; plan W07, W07.T4), and main closes each popout
 * window Dockview lets go ({@link watchPopouts}). Its GPU panels share one engine and their views'
 * release, from {@link DockGpuProvider} (plan W05, W05.T2). Dockview speaks through the dock's
 * announcer, in the ship's words, its output in every dock document (plan W07, W07.T1).
 * One {@link watchTabStrips} reads every group's tab strip while the dock stands (plan W07,
 * W07.T2.a), which the controller reads through {@link stripsHandOff}, and by which
 * {@link refuseFullDrops} keeps a full strip's drops out (W07.T2.b).
 */
export function Dock({
  developmentBuild,
  bridge,
  layout,
  presets,
  onReady,
  framePacing = "display",
  platform = "linux",
}: DockProps) {
  // The lock `MainWindow` gives, taken once for the dock's life, or one of the dock's own.
  const given = useContext(ViewLockContext);
  const [lock] = useState(() => given ?? createViewLock(false));
  const locked = useHostValue(lock);
  // Made once for the dock's life: the stores outlive every frame, and each host reads the lock.
  const [stores] = useState(() => ({
    states: new PanelStates(),
    feeds: { locked: lock },
  }));
  // The GPU panels' views by window, which a popout's close reaches too (plan W05, Design note 2).
  const [views] = useState(() => new DockViews());
  // The dock's announcer, its output in every dock document while the dock stands (plan W07).
  const [announcer] = useState(createDockAnnouncer);
  // Who opens each tab's menu, heard in every dock document (plan W07, W07.T4).
  const [tabMenus] = useState(createTabMenuOpeners);
  useEffect(() => addDockDocumentSetup(tabMenus.setup), [tabMenus]);
  // The dock's keyboard move, made once for the dock's life (plan W07, W07.T5.b).
  const [move] = useState(createMoveSession);
  const anyAvailable = PANEL_CATALOGUE.some((entry) => panelAvailable(entry, developmentBuild));
  // One value while its parts hold, so that the frames reading it render only when it changes.
  const frame = useMemo<DockFrameContext>(
    () => ({ ...stores, anyAvailable, announcer, tabMenus }),
    [stores, anyAvailable, announcer, tabMenus],
  );
  useEffect(() => addDockDocumentSetup(announcer.setup), [announcer]);
  const [api, setApi] = useState<DockviewApi | null>(null);
  // The element Dockview lays the main grid out in, whose size a grid fallen to 0 px takes again.
  const dockElement = useRef<HTMLDivElement>(null);
  const [standing, setStanding] = useState<DockController | null>(null);
  // The strips the controller made at the ready reads, which follow the effect's watcher below.
  const [handOff] = useState(stripsHandOff);
  // The dock's own keys in every dock document while the dock stands, the main window's and each
  // popout's (plan W03, Design note 15).
  useEffect(
    () =>
      api === null ? undefined : addDockDocumentSetup((document) => watchDockKeys(document, api)),
    [api],
  );
  // Main closes the windows Dockview lets go, and a popout that can't open is logged (plan W03).
  useEffect(
    () => (api === null ? undefined : watchPopouts(api, bridge ?? null, views)),
    [api, bridge, views],
  );
  // A tab or a header dragged to where nothing took it opens in a popout (plan W03, Design note 12),
  // never under the lock (plan W04, Design note 5).
  useEffect(
    () => (api === null ? undefined : watchTearOut(api, bridge ?? null, lock)),
    [api, bridge, lock],
  );
  // Delete and Backspace on a focused tab hide nothing under the lock, in every dock document
  // (plan W04, Design note 4).
  useEffect(() => addDockDocumentSetup((document) => guardLockedTabKeys(document, lock)), [lock]);
  // The layout keys in every dock document while the dock stands (plan W07, Design note 2).
  useEffect(
    () =>
      api === null || standing === null
        ? undefined
        : addDockDocumentSetup(
            watchLayoutKeys({
              api,
              controller: standing,
              strips: handOff.strips,
              lock,
              announcer,
              move,
            }),
          ),
    [api, standing, handOff, lock, announcer, move],
  );
  // The keyboard's move acts on the dock as it stands, and each tab's menu offers it (plan W07,
  // W07.T5.b).
  useEffect(
    () =>
      api === null || standing === null
        ? undefined
        : move.attach({
            api,
            controller: standing,
            strips: handOff.strips,
            lock,
            announcer,
            platform,
          }),
    [api, standing, handOff, lock, announcer, move, platform],
  );
  // The main window's pagehide saves the layout at once while the dock stands (Design note 10).
  useEffect(() => standing?.watchPage(window), [standing]);
  // A splitter dragged in any dock document saves, a popout's among them (plan W03, W03.T6).
  useEffect(() => standing?.watchSashes(), [standing]);
  // Every group's tab strip read in every window, the focused or shown tab kept in view (plan W07,
  // Design note 7): one watcher for the dock's life, which sets nothing on Dockview. The controller
  // reads it through the hand-off, a full strip refuses a drop into it (W07.T2.b), and the
  // header's `<n> TABS` reads its overflow through the same hand-off (W07.T3).
  useEffect(() => {
    if (api === null) {
      return undefined;
    }
    const strips = watchTabStrips(api, domStripMeasure());
    handOff.hand(strips);
    // The refusal speaks through the dock's announcer, in the window that has the focus (W07.T1).
    const stopRefusing = refuseFullDrops(api, strips, announcer);
    return () => {
      stopRefusing();
      handOff.hand(null);
      strips.dispose();
    };
  }, [api, handOff, announcer]);
  // No tab strip takes the wheel, in any dock document (plan W07, Design note 9).
  useEffect(() => addDockDocumentSetup(guardStripWheel), []);
  const ready = (event: DockviewReadyEvent): void => {
    const controller = new DockController(event.api, {
      developmentBuild,
      remPx: rootRemPx,
      newGroupId: DOCK_OPTIONS.groupIdGenerator,
      states: stores.states,
      bridge: bridge ?? null,
      lock,
      announcer,
      ...(presets === undefined ? {} : { presets }),
      strips: handOff.strips,
      dockSize: () => dockSizeOf(dockElement.current),
    });
    controller.restore(layout ?? controller.defaultSaved());
    setApi(event.api);
    setStanding(controller);
    onReady({ controller, api: event.api, feeds: stores.feeds });
  };
  return (
    <DockContext value={frame}>
      {/* The lock the dock holds, given or its own, for the chrome under it (plan W04). */}
      <ViewLockContext value={lock}>
        <DockGpuProvider views={views} framePacing={framePacing} bridge={bridge}>
          <TabStripsContext value={handOff.strips}>
            <DockviewReact
              ref={dockElement}
              className="dock"
              theme={HYPERION_DOCK_THEME}
              components={COMPONENTS}
              defaultTabComponent={DockTab}
              watermarkComponent={DockWatermark}
              rightHeaderActionsComponent={DockHeaderActions}
              onReady={ready}
              announcer={announcer.announcer}
              getAnnouncement={announcer.getAnnouncement}
              {...DOCK_OPTIONS}
              {...lockOptions(locked)}
            />
          </TabStripsContext>
          {api === null ? null : <MovePreview move={move} api={api} />}
        </DockGpuProvider>
      </ViewLockContext>
    </DockContext>
  );
}
