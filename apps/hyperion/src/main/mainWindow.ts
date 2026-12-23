/**
 * The main window (plan W01, T4.b): the window an ordinary launch opens, on the `main` surface, and
 * the web preferences every client window takes.
 *
 * @remarks
 * Electron is reached through narrow interfaces, as `profileLaunch.ts` reaches it, so that the
 * window's options and its opening are tested on fakes: the options are data, and
 * {@link openMainWindow} is handed the window's maker, the page's load and the app's quit. It opens at
 * its restored box (T6), no smaller than the console floor, maximized or in full screen as it was
 * left, and records its bounds as they change. Its menu bar shows (T5).
 */

import type { BrowserWindowConstructorOptions, WebPreferences } from "electron";

import type { FramePacingName, InterfaceScale, QualitySettingName, Surface } from "../preload/api";
import { developmentBuildSwitch } from "../preload/developmentBuildLaunch";
import { framePacingSwitch } from "../preload/framePacingLaunch";
import { type GraphicsLaunch, graphicsArguments } from "../preload/graphicsLaunch";
import { performanceThreadsSwitch } from "../preload/machineLaunch";
import { planetViewerSwitch } from "../preload/planetViewerLaunch";
import { qualitySwitch } from "../preload/qualityLaunch";
import { serverUrlSwitch } from "../preload/serverUrl";
import { surfaceSwitch } from "../preload/surfaceLaunch";
import { scaledFloorDip } from "./interfaceScale";
import { type GuardedContents, guardWindow } from "./navigation";
import {
  holdZoom,
  holdZoomAgain,
  type OpenAnswer,
  openAnswer,
  type OpenDetails,
  type PopoutContext,
  popoutOpenDecision,
  type PopoutWindows,
  type TrackedWindow,
  type ZoomedContents,
} from "./popouts";
import { profileTitle } from "./profile";
import { holdTitle, type TitledWindow } from "./profileLaunch";
import type { DipRect, DipSize, SavedWindowBounds } from "./windowBounds";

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

/** What the main window takes beside every window's launch. */
export interface MainWindowLaunch extends WindowLaunch {
  /**
   * Whether the client is a development build, `!app.isPackaged`, whose dock offers the
   * development panels (plan W02, W02.T1).
   */
  readonly developmentBuild: boolean;
}

/**
 * A client window's web preferences: the sandbox, context isolation and no Node integration, the
 * preload, and in the preload's `argv` the launch's switches, the window's surface, then `extra`, a
 * check run's own or the main window's development-build switch.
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
 * The main window's options: at `box`, its restored bounds, hidden until its first frame on the
 * console background, on the `main` surface, and never throttled in the background.
 *
 * @remarks
 * Its minimum, the console floor with its frame, is set at `ready-to-show`, once the frame can be
 * measured ({@link openMainWindow}). A popout's script, its timers among them, runs in the main
 * window's context, and Dockview lays popouts out from its animation frames, so a minimized main
 * window's throttling would slow every popout (plan W03, Design note 6).
 *
 * @param box - The box it opens at, DIP: `openingBox`'s.
 */
export function mainWindowOptions(
  launch: MainWindowLaunch,
  box: DipRect,
): BrowserWindowConstructorOptions {
  return {
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    show: false,
    backgroundColor: "#05080d",
    autoHideMenuBar: false,
    webPreferences: {
      ...windowPreferences(launch, "main", [developmentBuildSwitch(launch.developmentBuild)]),
      backgroundThrottling: false,
    },
  };
}

/** The window's events that change its bounds or its state, at each of which they are recorded. */
const BOUNDS_EVENTS = [
  "resize",
  "move",
  "maximize",
  "unmaximize",
  "enter-full-screen",
  "leave-full-screen",
  "close",
] as const;

/** One of {@link BOUNDS_EVENTS}. */
export type BoundsEvent = (typeof BOUNDS_EVENTS)[number];

/** The part of the main window's `webContents` that {@link openMainWindow} reaches. */
export interface MainContents extends GuardedContents, ZoomedContents {
  setWindowOpenHandler(handler: (details: OpenDetails) => OpenAnswer): void;
  on(
    event: "will-navigate",
    listener: (event: { preventDefault(): void }, url: string) => void,
  ): unknown;
  on(
    event: "did-create-window",
    listener: (window: TrackedWindow, details: { readonly frameName: string }) => void,
  ): unknown;
  /** Each navigation of its main frame, the page's first load and each reload among them. */
  on(event: "did-navigate", listener: () => void): unknown;
}

/** The part of a `BrowserWindow` that {@link openMainWindow} reaches. */
export interface MainBrowserWindow extends TitledWindow {
  readonly webContents: MainContents;
  show(): void;
  focus(): void;
  maximize(): void;
  setFullScreen(flag: boolean): void;
  setMinimumSize(width: number, height: number): void;
  getSize(): number[];
  getContentSize(): number[];
  getNormalBounds(): DipRect;
  isMaximized(): boolean;
  isFullScreen(): boolean;
  once(event: "ready-to-show" | "closed", listener: () => void): unknown;
  on(event: "page-title-updated", listener: (event: { preventDefault(): void }) => void): unknown;
  on(event: BoundsEvent, listener: () => void): unknown;
}

/** How the main window keeps its bounds (Design note 7): its record, and where it records them. */
export interface MainWindowBounds {
  /** The record it opens from, whose box is in its options, or `null` without one. */
  readonly saved: SavedWindowBounds | null;
  /** The display a box matches most: `screen.getDisplayMatching(box).id`. */
  readonly displayIdOf: (box: DipRect) => number;
  /** Records the window's bounds: the store's `updateLayout({ mainWindow })`. */
  readonly record: (bounds: SavedWindowBounds) => void;
}

/**
 * Where the main window's floor is read (plan W03, Design note 14): the interface scale in force,
 * the work area of the display a box stands on, and what changes either.
 */
export interface MainWindowFloor {
  /** The scale main read from `settings.json`, or set since. */
  readonly scale: () => InterfaceScale;
  /** The work area of the display a box matches most: `screen.getDisplayMatching(box).workArea`. */
  readonly workAreaOf: (box: DipRect) => DipSize;
  /**
   * Calls `changed` at each change of the scale or of a display, for the floor to be set again.
   *
   * @returns The call that stops it, which the window's `closed` makes.
   */
  readonly watch: (changed: () => void) => () => void;
}

/** What {@link openMainWindow} is handed: the window's options, and Electron's steps around it. */
export interface MainWindowOpening<W extends MainBrowserWindow> {
  /** {@link mainWindowOptions}'. */
  readonly options: BrowserWindowConstructorOptions;
  /** Its record, and where it records its bounds. */
  readonly bounds: MainWindowBounds;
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
  /** The popouts' windows, which track each window the page opens (plan W03, Design note 4). */
  readonly popouts: Pick<PopoutWindows, "track">;
  /** The popout page and the desktop now, which each `window.open` is decided on. */
  readonly popoutContext: () => PopoutContext;
  /** Where its floor is read (plan W03, Design note 14). */
  readonly floor: MainWindowFloor;
}

/**
 * Holds the main window's minimum at the console floor (plan W03, Design note 14): at the interface
 * scale's root font size with its frame and menu bar, capped at its display's work area, since at
 * 125% and 150% 80 rem passes a laptop's. It is set again at each change of the window's bounds or
 * state, which may take it to another display or change its frame, and of the scale or a display,
 * where the floor changes.
 *
 * @returns The call that sets it now, which the reveal makes first, and the call that stops the
 *   watch of the scale and the displays, which the window's `closed` makes.
 */
export function holdMainWindowFloor(
  window: MainBrowserWindow,
  floor: MainWindowFloor,
): { readonly hold: () => void; readonly release: () => void } {
  let set: DipSize | null = null;
  const hold = (): void => {
    const [outerWidth = 0, outerHeight = 0] = window.getSize();
    const [contentWidth = 0, contentHeight = 0] = window.getContentSize();
    const minimum = scaledFloorDip(
      floor.scale(),
      { width: outerWidth - contentWidth, height: outerHeight - contentHeight },
      floor.workAreaOf(window.getNormalBounds()),
    );
    if (set === null || set.width !== minimum.width || set.height !== minimum.height) {
      set = minimum;
      window.setMinimumSize(minimum.width, minimum.height);
    }
  };
  for (const event of BOUNDS_EVENTS) {
    if (event !== "close") {
      window.on(event, hold);
    }
  }
  return { hold, release: floor.watch(hold) };
}

/**
 * Shows the main window at its first frame (Design notes 7 and 8): its minimum set to the console
 * floor by `holdFloor` ({@link holdMainWindowFloor}'s), then maximized and focused, or shown and
 * put in full screen, as its record has it, or else shown.
 */
export function revealMainWindow(
  window: MainBrowserWindow,
  saved: SavedWindowBounds | null,
  holdFloor: () => void,
): void {
  holdFloor();
  if (saved?.fullScreen === true) {
    window.show();
    window.setFullScreen(true);
  } else if (saved?.maximized === true) {
    // `maximize` shows a hidden window, without focusing it.
    window.maximize();
    window.focus();
  } else {
    window.show();
  }
}

/**
 * Records the main window's bounds at each change of them or of its state, and as it closes: its
 * normal bounds whatever its state, maximized, full screen and its display (Design note 7).
 */
export function recordWindowBounds(window: MainBrowserWindow, bounds: MainWindowBounds): void {
  const take = (): void => {
    const normal = window.getNormalBounds();
    bounds.record({
      normal: { x: normal.x, y: normal.y, width: normal.width, height: normal.height },
      maximized: window.isMaximized(),
      fullScreen: window.isFullScreen(),
      displayId: bounds.displayIdOf(normal),
    });
  };
  for (const event of BOUNDS_EVENTS) {
    window.on(event, take);
  }
}

/**
 * Opens the main window: made from its options, shown at `ready-to-show` as its record has it,
 * kept on its page, titled `HYPERION` with its profile, recording its bounds, and loaded.
 *
 * @remarks
 * Its `window.open` opens a popout where `popoutOpenDecision` allows one (plan W03, Design note 2),
 * a handler that replaces `guardWindow`'s, and each window it opens is tracked, clamped once its
 * frame is known. Its zoom is held at 100% (Design note 5).
 *
 * Its `closed` quits the app, on every platform (Design note 9, Decision 5): its popouts can't
 * outlive it, and a bridge client has nothing to show without it. The development console's
 * closing never quits.
 */
export function openMainWindow<W extends MainBrowserWindow>(opening: MainWindowOpening<W>): W {
  const window = opening.create(opening.options);
  const floor = holdMainWindowFloor(window, opening.floor);
  window.once("ready-to-show", () => {
    revealMainWindow(window, opening.bounds.saved, floor.hold);
  });
  guardWindow(window.webContents, opening.openExternal);
  // After guardWindow, whose handler this replaces: setWindowOpenHandler keeps the last.
  window.webContents.setWindowOpenHandler((details) =>
    openAnswer(popoutOpenDecision(details, opening.popoutContext()), details, opening.openExternal),
  );
  window.webContents.on("did-create-window", (child, details) => {
    opening.popouts.track(child, details.frameName);
  });
  holdZoom(window.webContents);
  // A reload of the page drops the hold: each main-frame navigation takes it again.
  window.webContents.on("did-navigate", () => {
    holdZoomAgain(window.webContents);
  });
  holdTitle(window, profileTitle(MAIN_WINDOW_TITLE, opening.profile));
  recordWindowBounds(window, opening.bounds);
  window.once("closed", () => {
    floor.release();
    opening.quit();
  });
  opening.load(window);
  return window;
}
