import { HeaderStrip } from "../components/HeaderStrip";
import { useServerConnection } from "../lib/connection";
import { openLinkSocket } from "../lib/linkSocket";
import { ServerLinkContext, useServerLinkValue } from "../lib/serverLink";
import { GraphicsStatusProvider } from "../view/engine/GraphicsStatusProvider";
import { navigatorGpu } from "../view/engine/status";
import { useSurfaceModuleCheck } from "../wasm/useSurfaceModuleCheck";

/**
 * The station title: the built-in preset's name, which W02 drives from the layout. The guide's
 * nomenclature list gives `DEFAULT` to a graphics mode already; that clash is open for the UX
 * review in W06's Risks.
 */
const STATION_TITLE = "DEFAULT";

/**
 * The root of the main window's surface (plan W01, Design note 14): the header strip over the work
 * area, which W02's dock fills.
 *
 * @remarks
 * It holds its window's server connection, its socket read on a worker as the development
 * console's is, the link's context, the window's one graphics status store, and the surface
 * module's check, whose `data-surface-module` attribute shows the module's worker compiling under
 * the page's scheme. The work area is an empty `<main>` until the dock, since the guide's "Never"
 * rules out "Loading…". There is no navigation bar and there are no display keys: the panels and
 * presets take the place of the station's fixed displays.
 */
export function MainWindow() {
  const connection = useServerConnection(
    window.hyperion.serverUrl,
    __APP_VERSION__,
    openLinkSocket,
  );
  useSurfaceModuleCheck(connection.serverGeneratorVersion);
  const link = useServerLinkValue(connection);
  return (
    <GraphicsStatusProvider graphics={window.hyperion.graphics} gpu={navigatorGpu()}>
      <ServerLinkContext value={link}>
        <div className="main-window">
          <HeaderStrip title={STATION_TITLE} linkStatus={connection.status} modeBanner={null} />
          <main className="main-window__work" />
        </div>
      </ServerLinkContext>
    </GraphicsStatusProvider>
  );
}
