import { useEffect, useState } from "react";

import { HeaderStrip } from "../components/HeaderStrip";
import { Dock } from "../dock/Dock";
import type { DockReady } from "../dock/Dock";
import { fixedValue, useHostValue } from "../dock/panelHost";
import { DEFAULT_PRESET } from "../dock/presets";
import { useServerConnection } from "../lib/connection";
import { openLinkSocket } from "../lib/linkSocket";
import { ServerLinkContext, useServerLinkValue } from "../lib/serverLink";
import { GraphicsStatusProvider } from "../view/engine/GraphicsStatusProvider";
import { navigatorGpu } from "../view/engine/status";
import { useSurfaceModuleCheck } from "../wasm/useSurfaceModuleCheck";

/** The station title before the dock is ready: the preset it loads (plan W02, Design note 7). */
const LOADING_STATION = fixedValue(DEFAULT_PRESET);

/**
 * The root of the main window's surface (plan W01, Design note 14): the header strip over the work
 * area, which W02's dock fills.
 *
 * @remarks
 * It holds its window's server connection, its socket read on a worker as the development
 * console's is, the link's context, the window's one graphics status store, and the surface
 * module's check, whose `data-surface-module` attribute shows the module's worker compiling under
 * the page's scheme. The work area holds the dock (plan W02, W02.T4.a), on the default layout until
 * W02.T8.b restores the saved one, and the strip's station title is the dock's: the active preset's
 * name, or `CUSTOM` once the arrangement changes (W02.T4.b). There is no navigation bar and there
 * are no display keys: the panels and presets take the place of the station's fixed displays.
 */
export function MainWindow() {
  const connection = useServerConnection(
    window.hyperion.serverUrl,
    __APP_VERSION__,
    openLinkSocket,
  );
  useSurfaceModuleCheck(connection.serverGeneratorVersion);
  const link = useServerLinkValue(connection);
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
        <div className="main-window">
          <HeaderStrip title={station} linkStatus={connection.status} modeBanner={null} />
          <main className="main-window__work">
            <Dock
              developmentBuild={window.hyperion.developmentBuild}
              bridge={window.hyperion.dock}
              onReady={setDock}
            />
          </main>
        </div>
      </ServerLinkContext>
    </GraphicsStatusProvider>
  );
}
