import { useEffect, useMemo, useState } from "react";

import type { DockApi, LayoutAnswer, SavedPreset } from "../../../preload/api";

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
import { LayoutBar, type LayoutBarContent } from "./LayoutBar";

/** The station title before the dock is ready: the preset it loads (plan W02, Design note 7). */
const LOADING_STATION = fixedValue(DEFAULT_PRESET);

/**
 * Main's answer to `loadLayout`, the lock made from it (plan W04, Design notes 1 and 8), and the
 * profile's own presets (plan W06, W06.T4).
 */
interface Loaded {
  readonly answer: LayoutAnswer;
  readonly lock: ViewLock;
  /** The presets main gave, or `null` where it gave none, so that no preset is taken as gone. */
  readonly presets: ReadonlyArray<SavedPreset> | null;
}

/** The answer, with the lock it starts: the saved layout's, or unlocked for the default. */
function loaded(answer: LayoutAnswer, presets: ReadonlyArray<SavedPreset> | null): Loaded {
  return {
    answer,
    lock: createViewLock(answer.kind === "saved" && answer.layout.locked),
    presets,
  };
}

/** What the layout bar holds, under a key of its own for each time it opens. */
interface HeldBar {
  readonly content: LayoutBarContent;
  readonly key: number;
}

/** The bar opened on `content`, under a new key, so that it replaces what `held` held. */
function opened(held: HeldBar | null, content: LayoutBarContent): HeldBar {
  return { content, key: (held?.key ?? 0) + 1 };
}

/** Main's answer to `loadLayout`, or the default where it gave none, with a warning. */
async function layoutFrom(bridge: DockApi): Promise<LayoutAnswer> {
  try {
    return await bridge.loadLayout();
  } catch (error: unknown) {
    console.warn("dock: main gave no layout, so the default layout stands", error);
    return { kind: "default" };
  }
}

/** The profile's presets main gave, or `null` where it gave none, with a warning (plan W06). */
async function presetsFrom(bridge: DockApi): Promise<ReadonlyArray<SavedPreset> | null> {
  try {
    return await bridge.loadPresets();
  } catch (error: unknown) {
    console.warn("dock: main gave no presets, so Station Layouts lists the built-ins alone", error);
    return null;
  }
}

/**
 * The root of the main window's surface (plan W01, Design note 14): the header strip over the work
 * area, which W02's dock fills.
 *
 * @remarks
 * It holds its window's server connection, its socket read on a worker as the development console's
 * is, the link's context, the window's one graphics status store, and the surface module's check,
 * whose `data-surface-module` attribute shows the module's worker compiling under the page's
 * scheme. The work area holds the dock (plan W02, W02.T4.a), mounted once main has answered
 * `loadLayout` with the layout it kept or the default (W02.T8.b), and `loadPresets` with the
 * profile's presets, so that the dock's first restore knows them (plan W06, W06.T4), the work area
 * empty meanwhile, with no "Loading…". The strip's station title is the dock's: the active preset's
 * name, or `CUSTOM` once the arrangement changes (W02.T4.b). Lock View (plan W04) is made once main
 * has answered, from the answered layout's `locked`, and given around the header strip and the
 * dock, so that the dock is built locked before its layout loads. There is no navigation bar and
 * there are no display keys: the panels and presets take the place of the station's fixed displays.
 * The strip's status area stands in every popout too, as its status line (plan W03, Design note
 * 17): the dock reads it from `StatusAreaContext`, given the values the strip shows.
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
    window.hyperion.dock === undefined ? loaded({ kind: "default" }, null) : null,
  );
  useEffect(() => {
    const bridge = window.hyperion.dock;
    if (bridge === undefined) {
      return undefined;
    }
    let ignore = false;
    // The presets with the layout, so that the dock's first restore knows them (plan W06, W06.T4).
    const load = async (): Promise<void> => {
      const [answer, presets] = await Promise.all([layoutFrom(bridge), presetsFrom(bridge)]);
      if (!ignore) {
        setLayout(loaded(answer, presets));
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
  // What the layout bar holds, under a key of its own for each command, so that a later one
  // replaces what it holds (plan W06, Design note 10); `null` while it is closed.
  const [bar, setBar] = useState<HeldBar | null>(null);
  // The menu's commands run on the dock once it is ready (plan W02, W02.T7.b), but for Save Layout
  // As… and Delete Layout…, which open the layout bar, as a failed change's outcome does (W06.T5).
  useEffect(() => {
    const bridge = window.hyperion.dock;
    if (dock === null || bridge === undefined) {
      return undefined;
    }
    const open = (content: LayoutBarContent): void => {
      setBar((held) => opened(held, content));
    };
    const stopCommands = bridge.onMenuCommand((command) => {
      if (command.kind === "save-preset" || command.kind === "delete-preset") {
        open({ kind: command.kind === "save-preset" ? "save" : "delete" });
      } else {
        dock.controller.run(command);
      }
    });
    // The outcomes the dock states: a failed change, an import's and an export's (W06.T5, T6), and
    // a pop out whose window did not open (W07.T5.b).
    const stopOutcomes = dock.controller.watchOutcomes((outcome) => {
      open({ kind: "result", ...outcome });
    });
    return () => {
      stopCommands();
      stopOutcomes();
    };
  }, [dock]);
  const bridge = window.hyperion.dock;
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
            {dock === null || bridge === undefined ? null : (
              <LayoutBar
                key={bar?.key ?? 0}
                content={bar?.content ?? null}
                dock={dock.controller}
                writePresets={(presets) => bridge.writePresets(presets)}
                onClose={() => {
                  setBar(null);
                }}
                onOutcome={(content) => {
                  setBar((held) => opened(held, content));
                }}
              />
            )}
            <main className="main-window__work">
              <StatusAreaContext value={statusArea}>
                {layout === null ? null : (
                  <Dock
                    developmentBuild={window.hyperion.developmentBuild}
                    bridge={bridge}
                    layout={layout.answer.kind === "saved" ? layout.answer.layout : undefined}
                    presets={layout.presets ?? undefined}
                    onReady={setDock}
                    framePacing={window.hyperion.framePacing}
                    platform={window.hyperion.platform}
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
