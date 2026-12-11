import { useEffect, useMemo, useState } from "react";

import type { LayoutAnswer } from "../../../preload/api";

import { HeaderStrip } from "../components/HeaderStrip";
import type { StatusAreaState } from "../components/StatusArea";
import { StatusAreaContext } from "../components/statusAreaContext";
import { Dock } from "../dock/Dock";
import type { DockReady } from "../dock/Dock";
import { fixedValue, useHostValue } from "../dock/panelHost";
import { DEFAULT_PRESET } from "../dock/presets";
import { createViewLock, type ViewLock, ViewLockContext } from "../dock/viewLock";
import { useServerConnection } from "../lib/connection";
import { openLinkSocket } from "../lib/linkSocket";
import { ServerLinkContext, useServerLinkValue } from "../lib/serverLink";
import { GraphicsStatusProvider } from "../view/engine/GraphicsStatusProvider";
import { navigatorGpu } from "../view/engine/status";
import { useSurfaceModuleCheck } from "../wasm/useSurfaceModuleCheck";

/** The station title before the dock is ready: the preset it loads (plan W02, Design note 7). */
const LOADING_STATION = fixedValue(DEFAULT_PRESET);

/** Main's answer to `loadLayout`, and the lock made from it (plan W04, Design notes 1 and 8). */
interface Loaded {
  readonly answer: LayoutAnswer;
  readonly lock: ViewLock;
}

/** The answer, with the lock it starts: the saved layout's, or unlocked for the default. */
function loaded(answer: LayoutAnswer): Loaded {
  return {
    answer,
    lock: createViewLock(answer.kind === "saved" && answer.layout.locked),
  };
}

/**
 * The root of the main window's surface (plan W01, Design note 14): the header strip over the work
 * area, which W02's dock fills.
 *
 * @remarks
 * It holds its window's server connection, its socket read on a worker as the development
 * console's is, the link's context, the window's one graphics status store, and the surface
 * module's check, whose `data-surface-module` attribute shows the module's worker compiling under
 * the page's scheme. The work area holds the dock (plan W02, W02.T4.a), mounted once main has
 * answered `loadLayout` with the layout it kept or the default (W02.T8.b), the work area empty
 * meanwhile, with no "Loading…". The strip's station title is the dock's: the active preset's
 * name, or `CUSTOM` once the arrangement changes (W02.T4.b). Lock View (plan W04) is made once
 * main has answered, from the answered layout's `locked`, and given around the header strip and
 * the dock, so that the dock is built locked before its layout loads. There is no navigation bar
 * and there are no display keys: the panels and presets take the place of the station's fixed
 * displays. The strip's status area stands in every popout too, as its status line (plan W03,
 * Design note 17): the dock reads it from `StatusAreaContext`, given the values the strip shows.
 */
export function MainWindow() {
  const connection = useServerConnection(
    window.hyperion.serverUrl,
    __APP_VERSION__,
    openLinkSocket,
  );
  useSurfaceModuleCheck(connection.serverGeneratorVersion);
  const link = useServerLinkValue(connection);
  // One value for the strip and every popout's status line, kept while the link's state holds, so
  // that a latency update re-renders no popout's line.
  const statusArea = useMemo<StatusAreaState>(
    () => ({ linkStatus: connection.status, modeBanner: null }),
    [connection.status],
  );
  // The layout main kept and the lock made from it, `null` while main answers; a window with no
  // bridge opens on the default, unlocked.
  const [layout, setLayout] = useState<Loaded | null>(() =>
    window.hyperion.dock === undefined ? loaded({ kind: "default" }) : null,
  );
  useEffect(() => {
    const bridge = window.hyperion.dock;
    if (bridge === undefined) {
      return undefined;
    }
    let ignore = false;
    const load = async (): Promise<void> => {
      let answer: LayoutAnswer;
      try {
        answer = await bridge.loadLayout();
      } catch (error: unknown) {
        console.warn("dock: main gave no layout, so the default layout stands", error);
        answer = { kind: "default" };
      }
      if (!ignore) {
        setLayout(loaded(answer));
      }
    };
    void load().catch((error: unknown) => {
      console.error("dock: the layout could not be taken", error);
    });
    return () => {
      ignore = true;
    };
  }, []);
  const [dock, setDock] = useState<DockReady | null>(null);
  const station = useHostValue(dock?.controller.station ?? LOADING_STATION);
  // The menu's commands run on the dock once it is ready (plan W02, W02.T7.b).
  useEffect(() => {
    const bridge = window.hyperion.dock;
    return dock === null || bridge === undefined
      ? undefined
      : bridge.onMenuCommand((command) => {
          dock.controller.run(command);
        });
  }, [dock]);
  return (
    <GraphicsStatusProvider graphics={window.hyperion.graphics} gpu={navigatorGpu()}>
      <ServerLinkContext value={link}>
        <ViewLockContext value={layout?.lock ?? null}>
          <div className="main-window">
            <HeaderStrip
              title={station}
              linkStatus={statusArea.linkStatus}
              modeBanner={statusArea.modeBanner}
            />
            <main className="main-window__work">
              <StatusAreaContext value={statusArea}>
                {layout === null ? null : (
                  <Dock
                    developmentBuild={window.hyperion.developmentBuild}
                    bridge={window.hyperion.dock}
                    layout={layout.answer.kind === "saved" ? layout.answer.layout : undefined}
                    onReady={setDock}
                    framePacing={window.hyperion.framePacing}
                  />
                )}
              </StatusAreaContext>
            </main>
          </div>
        </ViewLockContext>
      </ServerLinkContext>
    </GraphicsStatusProvider>
  );
}
