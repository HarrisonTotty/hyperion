/**
 * The main window (plan W01, T4.b): the window an ordinary launch opens, on the `main` surface, and
 * the web preferences every client window takes.
 *
 * @remarks
 * Electron is reached through narrow interfaces, as `profileLaunch.ts` reaches it, so that the
 * window's options and its opening are tested on fakes: the options are data, and
 * {@link openMainWindow} is handed the window's maker, the page's load and the app's quit. Until
 * T6 the window is today's, 1600 × 900; until T5 its menu bar hides.
 */

import type { BrowserWindowConstructorOptions, WebPreferences } from "electron";

import type { FramePacingName, QualitySettingName, Surface } from "../preload/api";
import { framePacingSwitch } from "../preload/framePacingLaunch";
import { type GraphicsLaunch, graphicsArguments } from "../preload/graphicsLaunch";
import { performanceThreadsSwitch } from "../preload/machineLaunch";
import { planetViewerSwitch } from "../preload/planetViewerLaunch";
import { qualitySwitch } from "../preload/qualityLaunch";
import { serverUrlSwitch } from "../preload/serverUrl";
import { surfaceSwitch } from "../preload/surfaceLaunch";
import { type GuardedContents, guardWindow } from "./navigation";
import { profileTitle } from "./profile";
import { holdTitle, type TitledWindow } from "./profileLaunch";

/** The main window's title, before its profile's name (Design note 8). */
export const MAIN_WINDOW_TITLE = "HYPERION";

/** What every window of a launch takes: the same for the main window and the console. */
export interface WindowLaunch {
  /**
   * The preload script, `out/preload/index.js`, which `index.ts` resolves beside its own bundle,
   * so that this module's place in the build moves nothing.
   */
  readonly preloadPath: string;
  /** The server the client links to (`serverUrlOf`). */
  readonly serverUrl: string;
  readonly graphics: GraphicsLaunch;
  readonly setting: QualitySettingName;
  readonly framePacing: FramePacingName;
  /** The machine's performance cores' threads (`machinePerformanceThreads`), or `null`. */
  readonly performanceThreads: number | null;
  /** Whether the client offers the `PLANET VIEWER` (plan R15). */
  readonly planetViewer: boolean;
}

/**
 * A client window's web preferences: the sandbox, context isolation and no Node integration, the
 * preload, and in the preload's `argv` the launch's switches, the window's surface, then `extra`, a
 * check run's own.
 */
export function windowPreferences(
  launch: WindowLaunch,
  surface: Surface,
  extra: readonly string[] = [],
): WebPreferences {
  return {
    preload: launch.preloadPath,
    sandbox: true,
    contextIsolation: true,
    nodeIntegration: false,
    // The sandboxed preload has no way to read the command line, so the launch rides in its argv.
    additionalArguments: [
      serverUrlSwitch(launch.serverUrl),
      ...graphicsArguments(launch.graphics.launchMode, launch.graphics.gpuTiming),
      qualitySwitch(launch.setting),
      framePacingSwitch(launch.framePacing),
      performanceThreadsSwitch(launch.performanceThreads),
      planetViewerSwitch(launch.planetViewer),
      surfaceSwitch(surface),
      ...extra,
    ],
  };
}

/**
 * The main window's options: today's ordinary window's, hidden until its first frame on the
 * console background, on the `main` surface, until T6 gives it its floor and its bounds.
 */
export function mainWindowOptions(launch: WindowLaunch): BrowserWindowConstructorOptions {
  return {
    width: 1600,
    height: 900,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    backgroundColor: "#05080d",
    autoHideMenuBar: true,
    webPreferences: windowPreferences(launch, "main"),
  };
}

/** The part of a `BrowserWindow` that {@link openMainWindow} reaches. */
export interface MainBrowserWindow extends TitledWindow {
  readonly webContents: GuardedContents;
  show(): void;
  once(event: "ready-to-show" | "closed", listener: () => void): unknown;
}

/** What {@link openMainWindow} is handed: the window's options, and Electron's steps around it. */
export interface MainWindowOpening<W extends MainBrowserWindow> {
  /** {@link mainWindowOptions}'. */
  readonly options: BrowserWindowConstructorOptions;
  /** Makes the window: `new BrowserWindow(options)`. */
  readonly create: (options: BrowserWindowConstructorOptions) => W;
  /** Loads the client's page into the window, as every window of the launch loads it. */
  readonly load: (window: W) => void;
  /** The launch's profile, which the title names unless it is `default`. */
  readonly profile: string;
  /** `shell.openExternal`, for the web links the page opens. */
  readonly openExternal: (url: string) => Promise<void>;
  /** `app.quit`. */
  readonly quit: () => void;
}

/**
 * Opens the main window: made from its options, shown at `ready-to-show`, kept on its page, titled
 * `HYPERION` with its profile, and loaded.
 *
 * @remarks
 * Its `closed` quits the app, on every platform (Design note 9, Decision 5): its popouts can't
 * outlive it, and a bridge client has nothing to show without it. The development console's
 * closing never quits.
 */
export function openMainWindow<W extends MainBrowserWindow>(opening: MainWindowOpening<W>): W {
  const window = opening.create(opening.options);
  window.once("ready-to-show", () => {
    window.show();
  });
  guardWindow(window.webContents, opening.openExternal);
  holdTitle(window, profileTitle(MAIN_WINDOW_TITLE, opening.profile));
  window.once("closed", () => {
    opening.quit();
  });
  opening.load(window);
  return window;
}
