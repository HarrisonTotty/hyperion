import { mkdirSync, readFileSync } from "node:fs";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { loadavg } from "node:os";
import { dirname, join, resolve } from "node:path";

import { CommanderError } from "commander";
import {
  app,
  BrowserWindow,
  contentTracing,
  dialog,
  ipcMain,
  type IpcMainInvokeEvent,
  type Rectangle,
  Menu,
  screen,
  session,
  shell,
} from "electron";

import type {
  DockReport,
  FramePacingName,
  InterfaceScale,
  GeometryOverride,
  PerfLaunch,
  QualitySettingName,
  SpikeLaunch,
  ViewsCheckLaunch,
} from "../preload/api";
import { type CompileBudgetLaunch, compileBudgetSwitch } from "../preload/compileBudgetLaunch";
import { geometrySwitch, geometryText } from "../preload/geometryLaunch";
import type { GraphicsLaunch } from "../preload/graphicsLaunch";
import { spikeSwitch } from "../preload/spikeLaunch";
import { perfSwitch } from "../preload/perfLaunch";
import { viewsCheckSwitch } from "../preload/viewsCheckLaunch";
import { pageUrl, registerAppScheme, serveAppScheme } from "./appScheme";
import { displayReadingOf, rectangleOf } from "./dock/displayAt";
import { dispatchMenuCommand, LockCopy, registerDockHandlers } from "./dock/dockIpc";
import {
  exportLayoutFile,
  importLayoutFile,
  type LayoutFileIo,
  NODE_LAYOUT_FILES,
} from "./dock/layoutFiles";
import { freezeAtQuit, layoutAnswerOf, LayoutStore } from "./dock/layoutStore";
import { PresetStore } from "./dock/presets";
import { type ApplicationMenu, installApplicationMenu, menuDispatch } from "./menu/electronMenu";
import { type FocusedWindow, focusedWindowOf } from "./menu/focusedWindow";
import { APP_NAME, type MenuAction } from "./menu/template";
import { CdpTracing } from "./cdpTracing";
import {
  type ClientArgs,
  DEFAULT_CHECK_FRAME_RATE_HZ,
  isOrdinaryLaunch,
  parseClientArgs,
  quitsWithLastWindow,
  serverUrlOf,
  userArgs,
  type ViewsCheckPixelRatio,
} from "./cli";
import { DevConsole, devConsoleOffer } from "./devConsole";
import { parseNvidiaSmi, readDrmMemory, readNvidiaSmi } from "./fdinfo";
import { GpuClockReader } from "./gpuClocks";
import {
  applyGraphicsSwitches,
  type ChromiumSwitch,
  GPU_TIMING_SWITCH,
  launchModeOf,
  SAFE_MODE_SWITCH,
  SOFTWARE_MODE_SWITCH,
} from "./graphics/switches";
import { reduceProfileFile } from "./inspectionTiming";
import { isOwnPage, isWindowsOwnPage } from "./ipcSender";
import {
  type MainWindowLaunch,
  mainWindowOptions,
  openMainWindow,
  windowPreferences,
} from "./mainWindow";
import { PageProfiler } from "./pageProfile";
import { POPOUT_PAGE, type PopoutContext, PopoutWindows } from "./popouts";
import { restoredBoxAnswer, tearOutAnswer } from "./tearOut";
import { DEFAULT_PROFILE } from "./profile";
import { applyProfile, type ProfileIo, raiseWindow, takeProfileLock } from "./profileLaunch";
import { NODE_PROFILE_STORE_IO, openProfileStore } from "./profileStore";
import { SettingsStore } from "./settings";
import { reduceTraceFile } from "./reduceTrace";
import {
  activeGpu,
  describeMachine,
  MemorySampler,
  nodeMachineSources,
  runOptionsOf,
} from "./results";
import { LoadSampler } from "./sizesResults";
import { type DisplayArea, openingBox } from "./windowBounds";
import {
  launchSwitches,
  registerSpikeHandlers,
  spikeResultsDir,
  SpikeTrace,
  spikeWatchdogMs,
} from "./spike";
import { workerPartials } from "./spikePartialsWorker";
import { SpikeSession } from "./spikeSession";
import { registerStillHandlers, StillFolder, STILLS_DIR_NAME } from "./stills";
import {
  INSPECTION_TIMING_DIR,
  reduceWindowFile,
  registerViewsCheckHandlers,
  viewsCheckDirs,
  ViewsCheckSession,
  viewsCheckWatchdogMs,
} from "./viewsCheck";
import { GpuProcessMonitor } from "./graphics/gpuProcessMonitor";
import { SOFTWARE_WAIT_FACTOR, softwareModeRefusal } from "./graphics/softwareMode";
import { registerPerfHandlers } from "./perf/handlers";
import { isLoopback, PERF_RUN_ENV, preparePerfSession } from "./perf/session";
import { x11RelaunchArgs } from "./graphics/x11Relaunch";
import { guardWindow } from "./navigation";
import { machinePerformanceThreads } from "./performanceThreads";
import {
  perfGpuTiming,
  perfSwitches,
  perfSwitchesInForce,
  PerfWindowDisplay,
  perfWindowSize,
} from "./perf/launch";
import { denyPermissionRequests } from "./permissions";

/** The preload script, beside this bundle in `out/`, which every client window takes. */
const PRELOAD_PATH = join(__dirname, "../preload/index.js");

function reportLoadFailure(error: unknown): void {
  console.error("failed to load the renderer:", error);
}

/**
 * The command line's arguments, or `undefined` once the command line has ended the run, as
 * `--help`, `--version` and a usage error do.
 */
function resolveArgs(): ClientArgs | undefined {
  try {
    return parseClientArgs(userArgs(process.argv, app.isPackaged), __APP_VERSION__);
  } catch (error) {
    if (error instanceof CommanderError) {
      // The help, the version or the usage error has been written already.
      app.exit(error.exitCode);
      return undefined;
    }
    throw error;
  }
}

/** The descent spike's window: its canvas size per setting, and whether it is shown (T13.c). */
interface SpikeWindow {
  readonly launch: SpikeLaunch;
  /** A hidden run never shows its window and renders offscreen (`--smoke`, or the recipe's `--hidden`). */
  readonly hidden: boolean;
  /** Its geometry override (`--geometry`, plan R14), or `undefined` for its setting's own. */
  readonly geometry: GeometryOverride | undefined;
  /** Its compile budget (`--compile-budget`, plan R14), or `undefined` for the engine's default. */
  readonly compileBudget: CompileBudgetLaunch | undefined;
}

/** The variable by which `just descent-spike --hidden` keeps a full run's window hidden. */
const SPIKE_HIDDEN_ENV = "HYPERION_SPIKE_HIDDEN";

/** The spike window's content size: Design note 21's 1080p for high and 720p for low. */
function spikeSize(launch: Pick<SpikeLaunch | ViewsCheckLaunch, "setting">): {
  readonly width: number;
  readonly height: number;
} {
  return launch.setting === "high" ? { width: 1920, height: 1080 } : { width: 1280, height: 720 };
}

/**
 * The several-views check's window size (R07.T20): 1920 × 1080 or 1280 × 720 device pixels,
 * whatever the display's scale, so that its canvases are R05 Design note 21's 1080p and 720p, or
 * `zoom` times that, its layout still that many CSS px (`--device-pixel-ratio`); a tiling window
 * manager may still size it to its own tile, which the record reads at the end.
 *
 * @param zoom - The page's zoom factor, a hidden run's device-pixel ratio: 1, 2 or 3.
 */
function viewsCheckSize(
  launch: ViewsCheckLaunch,
  scaleFactor: number,
  zoom: ViewsCheckPixelRatio,
): { readonly width: number; readonly height: number } {
  const px = spikeSize(launch);
  const scale = scaleFactor > 0 ? scaleFactor : 1;
  return {
    width: Math.round((px.width * zoom) / scale),
    height: Math.round((px.height * zoom) / scale),
  };
}

/** The several-views check's window (R07.T20): shown unless hidden. */
interface ViewsCheckWindowRun {
  readonly launch: ViewsCheckLaunch;
  /** A hidden run never shows its window and renders offscreen (`--smoke`, or the recipe's `--hidden`). */
  readonly hidden: boolean;
  /** Its geometry override (`--geometry`, plan R14), or `undefined` for its setting's own. */
  readonly geometry: GeometryOverride | undefined;
  /** Its compile budget (`--compile-budget`, plan R14), or `undefined` for the engine's default. */
  readonly compileBudget: CompileBudgetLaunch | undefined;
  /**
   * The zoom factor its page is drawn at, which Chromium counts in its `devicePixelRatio`
   * (`--device-pixel-ratio`; the owner's Retina report, 2026-11-01): 1 on a shown run.
   */
  readonly zoom: ViewsCheckPixelRatio;
  /**
   * The offscreen frame clock of a hidden run, animation frames a second (`--frame-rate`, R07.T19):
   * Electron's 60 unless given; a shown run's display gives its own.
   */
  readonly frameRateHz: number;
}

function createWindow(
  serverUrl: string,
  graphics: GraphicsLaunch,
  setting: QualitySettingName,
  framePacing: FramePacingName,
  spike: SpikeWindow | null,
  check: ViewsCheckWindowRun | null = null,
  planetViewer = false,
  perf: PerfWindow | null = null,
): BrowserWindow {
  const run = spike ?? check ?? perf;
  const size =
    check !== null
      ? // Offscreen rendering draws at a device-pixel ratio of 1, whatever the display's, times
        // the page's zoom.
        viewsCheckSize(
          check.launch,
          check.hidden ? 1 : screen.getPrimaryDisplay().scaleFactor,
          check.zoom,
        )
      : perf !== null
        ? // A perf run's from its scene: the station's 1080p on both settings.
          perfWindowSize(perf.launch)
        : spike === null
          ? { width: 1600, height: 900 }
          : spikeSize(spike.launch);
  const window = new BrowserWindow({
    ...size,
    useContentSize: run !== null,
    // The spike and a perf run hold their size; the check's may meet a smaller display, and
    // records what it got.
    minWidth: spike === null && perf === null ? 1024 : size.width,
    minHeight: spike === null && perf === null ? 640 : size.height,
    show: false,
    backgroundColor: "#05080d",
    autoHideMenuBar: true,
    webPreferences: {
      // The development console's window, which the check launches open alone (Design note 10).
      ...windowPreferences(
        {
          preloadPath: PRELOAD_PATH,
          serverUrl,
          graphics,
          setting,
          framePacing,
          // Read at each window's making: a few milliseconds on macOS, none elsewhere.
          performanceThreads: machinePerformanceThreads(),
          planetViewer,
        },
        "dev-console",
        [
          ...(spike === null ? [] : [spikeSwitch(spike.launch)]),
          ...(check === null ? [] : [viewsCheckSwitch(check.launch)]),
          ...(perf === null ? [] : [perfSwitch(perf.launch)]),
          ...(run?.geometry === undefined ? [] : [geometrySwitch(run.geometry)]),
          ...(run?.compileBudget === undefined ? [] : [compileBudgetSwitch(run.compileBudget)]),
        ],
      ),
      // A hidden spike run renders offscreen, as the smoke harness's does: a hidden window on a
      // hardware adapter draws nothing otherwise, and headless Ozone's GPU process exits there.
      ...(run?.hidden === true ? { offscreen: true, backgroundThrottling: false } : {}),
      // A hidden check's Retina: its layout the setting's size in CSS px, its canvases `zoom` times.
      ...(check === null || check.zoom === 1 ? {} : { zoomFactor: check.zoom }),
    },
  });

  if (run?.hidden !== true) {
    window.once("ready-to-show", () => {
      window.show();
    });
  }
  if (check?.hidden === true && check.frameRateHz !== DEFAULT_CHECK_FRAME_RATE_HZ) {
    // A hidden check's animation frames follow its offscreen frame clock, Electron's 60 Hz unless
    // set, so that it can pace as a faster panel would (R07.T19).
    window.webContents.setFrameRate(check.frameRateHz);
    window.webContents.once("did-finish-load", () => {
      logLine(`views check: offscreen frame clock ${String(window.webContents.getFrameRate())} Hz`);
    });
  }

  guardWindow(window.webContents, (url) => shell.openExternal(url));
  loadPage(window);
  return window;
}

/** Loads the client's page into `window`, the main window's and the development console's alike. */
function loadPage(window: BrowserWindow): void {
  // electron-vite's dev server in development, the app://hyperion/ scheme in every other run.
  window.loadURL(pageUrl("index")).catch(reportLoadFailure);
}

/**
 * Sets HYPERION's application menu, and its about panel, on an ordinary launch (plan W01, T5;
 * Design notes 11 and 12). The check launches keep Electron's default menu.
 */
function setApplicationMenu(
  devConsoleOffered: boolean,
  dispatch: (action: MenuAction) => void,
  dock: () => DockReport | null,
  focused: () => FocusedWindow,
  locked: () => boolean,
  interfaceScale: () => InterfaceScale,
): ApplicationMenu {
  app.setAboutPanelOptions({ applicationName: APP_NAME, applicationVersion: __APP_VERSION__ });
  return installApplicationMenu({
    app,
    windows: () => BrowserWindow.getAllWindows(),
    focusedWindow: () => BrowserWindow.getFocusedWindow(),
    platform: process.platform,
    developmentBuild: !app.isPackaged,
    devConsoleOffered,
    dock,
    focused,
    locked,
    interfaceScale,
    setMenu: (template) => {
      Menu.setApplicationMenu(Menu.buildFromTemplate(template));
    },
    dispatch,
  });
}

/** A perf run's window (plan R12, R12.T4.b): its setting's size, shown unless hidden. */
interface PerfWindow {
  readonly launch: PerfLaunch;
  /** A hidden run never shows its window and renders offscreen (the recipe's `--hidden`). */
  readonly hidden: boolean;
  readonly geometry: undefined;
  readonly compileBudget: undefined;
}

/** The variable naming the `nvidia-smi -q -x` reading the recipe took before the launch. */
const SPIKE_NVIDIA_BASELINE_ENV = "HYPERION_SPIKE_NVIDIA_BASELINE";

/**
 * The device's memory before the client held any, bytes, which the results subtract (Design note
 * 18): the recipe reads `nvidia-smi` before Electron starts, since the GPU process can start
 * before the main process could; `null` without a reading (off NVIDIA, or not the recipe).
 */
function nvidiaBaseline(variable: string = SPIKE_NVIDIA_BASELINE_ENV): number | null {
  const path = process.env[variable];
  if (path === undefined) {
    return null;
  }
  try {
    const reading = parseNvidiaSmi(readFileSync(path, "utf8"));
    return reading.kind === "nvidia" ? (reading.gpus[0]?.usedBytes ?? null) : null;
  } catch (error: unknown) {
    console.error("descent spike: the nvidia-smi baseline could not be read:", error);
    return null;
  }
}

/**
 * Registers the stills' handlers (plan R11, R11.T10.c), once a process, before any window: each
 * call is checked against the main frame of the window it came from, at the window's own page.
 */
function registerStills(): void {
  const page = pageUrl("index");
  registerStillHandlers<IpcMainInvokeEvent>({
    handle: (channel, listener) => {
      ipcMain.handle(channel, listener);
    },
    isSender: (event) =>
      isWindowsOwnPage(
        event.senderFrame,
        page,
        BrowserWindow.fromWebContents(event.sender)?.webContents.mainFrame ?? null,
      ),
    folder: new StillFolder(join(app.getPath("userData"), STILLS_DIR_NAME)),
    logError: (message, error) => {
      console.error(message, error);
    },
  });
}

/** Writes one line of a spike run's or a views check's log to stdout, where the recipe reads it. */
function logLine(line: string): void {
  process.stdout.write(`${line}\n`);
}

/**
 * States a run's geometry override on its first line (plan R14, Design note 17), so that a before
 * and an after run of one build say which each drew; nothing for the setting's own geometry.
 */
function logGeometry(run: string, geometry: GeometryOverride | undefined): void {
  if (geometry !== undefined) {
    logLine(`${run}: geometry ${geometryText(geometry)} over the setting's`);
  }
}

/** States a run's compile budget on its first lines, where it gives one (plan R14). */
function logCompileBudget(run: string, budget: CompileBudgetLaunch | undefined): void {
  if (budget !== undefined) {
    logLine(`${run}: compile budget ${String(budget)}`);
  }
}

/**
 * Wires a spike run's handlers to its window (T13.c): the trace, over the window's own debugger
 * (T14.i), the memory sampler and the results file, each call checked against the window's own
 * page.
 */
function startSpikeSession(
  window: BrowserWindow,
  launch: SpikeLaunch,
  graphics: GraphicsLaunch,
  switches: ReadonlyArray<ChromiumSwitch>,
  hidden: boolean,
  nvidiaBaselineBytes: number | null,
  framePacing: FramePacingName,
): void {
  const trace = new SpikeTrace(
    new CdpTracing(window.webContents.debugger, {
      log: logLine,
      nowMs: () => performance.now(),
    }),
    { profiled: launch.traceProfile === "on" },
  );
  const startedAt = new Date();
  /** The renderer's last private-memory reading, bytes, for the sampler. */
  let rendererBytes: number | null = null;
  const clocks = new GpuClockReader({
    platform: process.platform,
    gpu: () => app.getGPUInfo("basic").then(activeGpu),
  });
  const memory = new MemorySampler(
    {
      appMetrics: () => app.getAppMetrics(),
      rendererPrivateBytes: () => Promise.resolve(rendererBytes),
      drm: (pid) => readDrmMemory(pid, process.platform),
      nvidia: () => readNvidiaSmi(),
      clocks: (nvidia) => clocks.read(nvidia),
      nowMs: () => performance.now(),
    },
    (error: unknown) => {
      console.error("descent spike: a memory sample failed:", error);
    },
  );
  const spikeSession = new SpikeSession({
    launch,
    describe: async () => ({
      startedAt,
      machine: await describeMachine(nodeMachineSources(() => app.getGPUInfo("basic"))),
      versions: {
        app: __APP_VERSION__,
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        node: process.versions.node,
        v8: process.versions.v8,
      },
      platform: process.platform,
      launchMode: graphics.launchMode,
      setting: launch.setting,
      seed: launch.seed,
      world: launch.world,
      style: launch.style,
      options: runOptionsOf(launch),
      switches: switches.map(({ name, value }) =>
        value === undefined ? `--${name}` : `--${name}=${value}`,
      ),
      shown: !hidden,
      displayHz: hidden ? null : screen.getDisplayMatching(window.getBounds()).displayFrequency,
      framePacing,
      nvidiaBaselineBytes,
    }),
    trace,
    traceDir: app.getPath("userData"),
    reduce: (path, categories) => reduceTraceFile(path, { categories }),
    memory,
    // The measured sizes' 1-minute load at the start, each minute and the end (R10.T14.b).
    ...(launch.sizes === "on"
      ? {
          load: new LoadSampler({
            platform: process.platform,
            loadavg,
            nowMs: () => performance.now(),
          }),
        }
      : {}),
    outDir: launch.out ?? resolve(process.cwd(), spikeResultsDir(null, graphics.launchMode)),
    // On a worker thread, so that building them never holds this thread (R14's Mac measurements).
    partials: (start) => workerPartials(start, logLine),
    exit: (code) => {
      app.exit(code);
    },
    log: logLine,
  });
  const page = pageUrl("index");
  registerSpikeHandlers<IpcMainInvokeEvent>({
    handle: (channel, listener) => {
      ipcMain.handle(channel, listener);
    },
    isSender: (event) => isOwnPage(event.senderFrame, page, window.webContents.mainFrame),
    ...spikeSession.operations(),
    rendererMemory: (bytes) => {
      rendererBytes = bytes;
    },
  });
  const watchdog = setTimeout(
    () => {
      process.stdout.write("descent spike: WATCHDOG the run did not end\n");
      app.exit(3);
    },
    spikeWatchdogMs(launch, graphics.launchMode),
  );
  app.once("will-quit", () => {
    clearTimeout(watchdog);
  });
  window.webContents.once("render-process-gone", (_event, details) => {
    process.stdout.write(`descent spike: FAIL the renderer exited (${details.reason})\n`);
    app.exit(1);
  });
  // A window closed before the run ended is a failed run, not the ordinary quit's 0.
  window.once("closed", () => {
    if (!spikeSession.ended) {
      process.stdout.write("descent spike: FAIL the window was closed before the run ended\n");
      app.exit(1);
    }
  });
}

/**
 * Starts a perf run (plan R12, R12.T4.b; Design note 14): the preconditions, the server and the
 * samplers first, then the run window, its trace and its handlers, each call checked against the
 * window's own page; the GPU or renderer process gone, or the window closed, ends the run as
 * failed, with a record where a repetition has ended.
 */
async function startPerfRun(
  args: ClientArgs,
  launch: PerfLaunch,
  graphics: GraphicsLaunch,
  switches: ReadonlyArray<ChromiumSwitch>,
): Promise<void> {
  if (graphics.launchMode === "safe") {
    process.stderr.write("perf run: REFUSED safe mode has no WebGPU to measure\n");
    app.exit(2);
    return;
  }
  const hidden = process.env[PERF_RUN_ENV.hidden] === "1";
  // The runner reads it as it writes the record, which may be after the window has closed.
  const windowDisplay = new PerfWindowDisplay((bounds: Rectangle) =>
    screen.getDisplayMatching(bounds),
  );
  const perfSession = await preparePerfSession({
    launch,
    graphics,
    // Every switch in force (Design note 5): the recipe's on the command line, then perf mode's.
    switches: perfSwitchesInForce(process.argv, app.isPackaged, switches),
    hidden,
    remoteUrl: isLoopback(args.address) ? null : serverUrlOf(args),
    patience: graphics.launchMode === "software" ? SOFTWARE_WAIT_FACTOR : 1,
    env: process.env,
    // The built main process is `apps/hyperion/out/main/index.js`.
    repoRoot: resolve(__dirname, "../../../.."),
    userData: app.getPath("userData"),
    appVersion: __APP_VERSION__,
    gpuInfo: (kind) => app.getGPUInfo(kind),
    appMetrics: () => app.getAppMetrics(),
    display: () => windowDisplay.read(),
    nvidiaBaselineBytes: nvidiaBaseline(PERF_RUN_ENV.nvidiaBaseline),
    log: logLine,
    exit: (code) => {
      app.exit(code);
    },
  });
  if (perfSession === null) {
    app.exit(2);
    return;
  }
  const { runner } = perfSession;
  const opened = createWindow(
    serverUrlOf(args),
    graphics,
    launch.setting,
    args.framePacing,
    null,
    null,
    false,
    { launch, hidden, geometry: undefined, compileBudget: undefined },
  );
  windowDisplay.attach(opened);
  // Before its destruction, so that a record written after an early close names its display.
  opened.once("close", () => {
    windowDisplay.read();
  });
  perfSession.attachWindow(opened.webContents.debugger);
  // A perf run shows the renderer's console nowhere else: its warnings and errors go to the run's
  // log, so that a run that stalls is placed.
  opened.webContents.on("console-message", (details) => {
    if (details.level === "warning" || details.level === "error") {
      for (const line of details.message.split("\n")) {
        logLine(`perf run: renderer: ${line}`);
      }
    }
  });
  const page = pageUrl("index");
  registerPerfHandlers<IpcMainInvokeEvent>({
    handle: (channel, listener) => {
      ipcMain.handle(channel, listener);
    },
    isSender: (event) => isOwnPage(event.senderFrame, page, opened.webContents.mainFrame),
    operations: runner.operations(),
  });
  const fault = (reason: string): void => {
    void runner.fault(reason).catch((error: unknown) => {
      console.error("perf run: the run could not be ended:", error);
    });
  };
  opened.webContents.once("render-process-gone", (_event, details) => {
    fault(`the renderer exited (${details.reason})`);
  });
  app.on("child-process-gone", (_event, details) => {
    if (details.type === "GPU" && !runner.ended) {
      fault(`the GPU process exited (${details.reason})`);
    }
  });
  opened.once("closed", () => {
    if (!runner.ended) {
      fault("the window was closed before the run ended");
    }
  });
}

/** The variable by which `just views-check --hidden` keeps a full check's window hidden. */
const VIEWS_CHECK_HIDDEN_ENV = "HYPERION_VIEWS_CHECK_HIDDEN";

/** How long the person at a shown check has to answer before the run carries on unanswered. */
const RIGHT_WAY_UP_TIMEOUT_MS = 180_000;

/**
 * Asks the person at a shown check whether every view is the right way up (R07.T20).
 *
 * @remarks
 * Not modal, so that the views can be flown while it stands: the measured phases are over, and
 * the scene's bodies lie on the horizon line, where only turning a camera shows a view upside down.
 */
async function askRightWayUp(): Promise<"yes" | "no" | null> {
  const { response } = await dialog.showMessageBox({
    type: "question",
    title: "HYPERION views check",
    message: "Is every view the right way up?",
    detail:
      "The measured phases are done. Three views are open: PRIMARY, photorealistic, filling the " +
      "stage, and INSTRUMENT 1 and INSTRUMENT 2, wireframes at its right edge. Click each in turn " +
      "and hold an arrow key a moment to turn its camera: as a camera turns up the bodies move " +
      "down, and as it turns right they move left, in every view; nothing is upside down or " +
      "mirrored. Then answer. Skip ends the run without an answer; a picture of each phase is " +
      "saved under target/views-check/.",
    buttons: ["Yes", "No", "Skip"],
    defaultId: 0,
    cancelId: 2,
    noLink: true,
    signal: AbortSignal.timeout(RIGHT_WAY_UP_TIMEOUT_MS),
  });
  return response === 0 ? "yes" : response === 1 ? "no" : null;
}

/**
 * Wires a several-views check's handlers to its window (R07.T20): a trace window and a capture a
 * phase, the question at a shown run, the console's pass-timer warnings and the GPU process's
 * exits, and the results file, each call checked against the window's own page.
 */
function startViewsCheckSession(
  window: BrowserWindow,
  launch: ViewsCheckLaunch,
  graphics: GraphicsLaunch,
  switches: ReadonlyArray<ChromiumSwitch>,
  hidden: boolean,
  pacing: { readonly framePacing: FramePacingName; readonly frameRateHz: number },
): void {
  const startedAt = new Date();
  const stamp = startedAt.toISOString().replaceAll(/[-:]/g, "").slice(0, 15);
  const repo = process.cwd();
  const dirs = viewsCheckDirs(launch, graphics.launchMode);
  // The page's CPU profile over an inspection's profiled run, from the page's load, which names
  // what ran in each of its long tasks (lane perf-page-long-tasks).
  const pageProfile =
    launch.run === "inspection" && launch.timing === true
      ? new PageProfiler(window.webContents.debugger, (line) => {
          process.stdout.write(`${line}\n`);
        })
      : null;
  if (pageProfile !== null) {
    window.webContents.once("did-finish-load", () => {
      void pageProfile.start().catch((error: unknown) => {
        process.stdout.write(
          `views check: the page's CPU profile did not start: ${String(error)}\n`,
        );
      });
    });
  }
  const checkSession = new ViewsCheckSession({
    launch,
    describe: async () => ({
      startedAt,
      machine: await describeMachine(nodeMachineSources(() => app.getGPUInfo("basic"))),
      versions: {
        app: __APP_VERSION__,
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        node: process.versions.node,
        v8: process.versions.v8,
      },
      platform: process.platform,
      launchMode: graphics.launchMode,
      setting: launch.setting,
      smoke: launch.smoke,
      switches: switches.map(({ name, value }) =>
        value === undefined ? `--${name}` : `--${name}=${value}`,
      ),
      shown: !hidden,
      displayHz: hidden ? null : screen.getDisplayMatching(window.getBounds()).displayFrequency,
      framePacing: pacing.framePacing,
      frameRateHz: hidden ? pacing.frameRateHz : null,
    }),
    windowSize: () => {
      const [widthDip = 0, heightDip = 0] = window.getContentSize();
      return { widthDip, heightDip };
    },
    tracing: contentTracing,
    tracePath: (phase) => join(app.getPath("userData"), `views-check-${phase}.pftrace`),
    reduce: reduceWindowFile,
    profilePath: (name) => join(app.getPath("userData"), `views-check-profile-${name}.pftrace`),
    reduceProfile: reduceProfileFile,
    ...(pageProfile === null ? {} : { pageProfile }),
    timingDir: resolve(repo, INSPECTION_TIMING_DIR),
    removeFile: (path) => rm(path, { force: true }),
    capturesDir: resolve(repo, dirs.captures, `captures-${stamp}`),
    // From the repository's root with forward slashes, the same on every platform.
    capturesRecordedAs: `${dirs.captures}/captures-${stamp}`,
    capture: async (path) => {
      await mkdir(dirname(path), { recursive: true });
      const image = await window.webContents.capturePage();
      await writeFile(path, image.toPNG());
    },
    readText: (path) => readFile(path, "utf8"),
    ask: hidden ? null : askRightWayUp,
    outDir: launch.out ?? resolve(repo, dirs.out),
    exit: (code) => {
      app.exit(code);
    },
    log: (line) => {
      process.stdout.write(`${line}\n`);
    },
  });
  const page = pageUrl("index");
  registerViewsCheckHandlers<IpcMainInvokeEvent>({
    handle: (channel, listener) => {
      ipcMain.handle(channel, listener);
    },
    isSender: (event) => isOwnPage(event.senderFrame, page, window.webContents.mainFrame),
    session: checkSession,
    run: launch.run,
    timing: launch.timing === true,
  });
  window.webContents.on("console-message", (details) => {
    checkSession.consoleMessage(details.message);
    if (details.level === "error") {
      checkSession.consoleError(details.message);
    }
  });
  app.on("child-process-gone", (_event, details) => {
    if (details.type === "GPU") {
      checkSession.gpuProcessGone();
    }
  });
  const watchdog = setTimeout(
    () => {
      process.stdout.write("views check: WATCHDOG the run did not end\n");
      app.exit(3);
    },
    viewsCheckWatchdogMs(launch, graphics.launchMode),
  );
  app.once("will-quit", () => {
    clearTimeout(watchdog);
  });
  window.webContents.once("render-process-gone", (_event, details) => {
    process.stdout.write(`views check: FAIL the renderer exited (${details.reason})\n`);
    app.exit(1);
  });
  window.once("closed", () => {
    if (!checkSession.ended) {
      process.stdout.write("views check: FAIL the window was closed before the run ended\n");
      app.exit(1);
    }
  });
}

/**
 * Sets up the GPU before `ready`: relaunches a Wayland session through XWayland, or puts the
 * launch's graphics switches on the command line.
 *
 * @remarks
 * With the software switch (plan R01, R01.T16) there is no relaunch, no graphics switch of the
 * client's and no timing toggle: the views check or the descent spike runs on the command line's
 * own SwiftShader and headless switches, and a relaunch's `--ozone-platform=x11` would win over
 * headless Ozone. A software spike with `--dawn-safety off` still takes the spike's Dawn toggles
 * (`launchSwitches`).
 *
 * @returns The launch's graphics set-up, or `undefined` once a relaunch has been asked for and this
 * process is exiting.
 */
function prepareGraphics(
  spike: SpikeLaunch | undefined,
  viewsCheck: boolean,
  perf: PerfLaunch | undefined,
):
  | { readonly graphics: GraphicsLaunch; readonly switches: ReadonlyArray<ChromiumSwitch> }
  | undefined {
  const software = app.commandLine.hasSwitch(SOFTWARE_MODE_SWITCH);
  // `process.argv.slice(1)`: Electron supplies the executable itself (R01 Design note 3).
  const relaunchArgs = software
    ? undefined
    : x11RelaunchArgs(process.argv.slice(1), process.env, process.platform);
  if (relaunchArgs !== undefined) {
    app.relaunch({ args: [...relaunchArgs] });
    app.exit(0);
    return undefined;
  }
  // Without it Chromium blocked WebGPU for the page after the second GPU-process crash, so the
  // client never got the chance to report and recover (R01 Design note 6).
  app.disableDomainBlockingFor3DAPIs();
  const mode = launchModeOf(process.platform, {
    safe: app.commandLine.hasSwitch(SAFE_MODE_SWITCH),
    software,
  });
  if (perf !== undefined) {
    // Perf mode's are R01's with the timing toggle, the control run's without it, and no other
    // switch (plan R12, R12.T4.a; Design note 4).
    const control = { mode, control: perf.control };
    const switches = perfSwitches({ platform: process.platform, ...control });
    applyGraphicsSwitches(app.commandLine, switches);
    return { graphics: { launchMode: mode, gpuTiming: perfGpuTiming(control) }, switches };
  }
  // The timing toggle lifts the quantization in every mode that draws with WebGPU, safe mode's
  // none. A spike run always asks for it (T14.b's `launchSwitches`), and so does a views check
  // (R07.T20).
  const gpuTiming =
    mode !== "safe" &&
    (spike !== undefined || viewsCheck || app.commandLine.hasSwitch(GPU_TIMING_SWITCH));
  const switches = launchSwitches(
    { platform: process.platform, mode, gpuTiming },
    spike === undefined ? undefined : { dawnSafety: spike.dawnSafety },
  );
  applyGraphicsSwitches(app.commandLine, switches);
  return { graphics: { launchMode: mode, gpuTiming }, switches };
}

/** Where the launch's profile writes: its directory, and its lines to stderr. */
const PROFILE_IO: ProfileIo = {
  makeDirectory: (path) => {
    mkdirSync(path, { recursive: true });
  },
  writeError: (line) => {
    process.stderr.write(`${line}\n`);
  },
};

/** The popout page and the desktop as they are at a popout's request (plan W03, Design note 4). */
function popoutContext(): PopoutContext {
  return {
    popoutUrl: pageUrl(POPOUT_PAGE),
    displays: screen.getAllDisplays().map(({ id, workArea }) => ({ id, workArea })),
    primaryId: screen.getPrimaryDisplay().id,
  };
}

async function main(): Promise<void> {
  // Before the app is ready, so that `--help` and a usage error answer without a window appearing.
  const args = resolveArgs();
  if (args === undefined) {
    return;
  }
  // A launch quits once its windows have closed, on macOS too, except a perf run, whose runner ends
  // it once its record is written (plan W01, Design note 9). The listener stands on every launch,
  // since without one Electron quits at the last window itself.
  app.on("window-all-closed", () => {
    if (quitsWithLastWindow(args)) {
      app.quit();
    }
  });
  // The check-only software mode is a views check's or a descent spike's alone, never a player's
  // (plan R01, R01.T16; main's ruling for the spike, 2026-11-01).
  const softwareRefusal = softwareModeRefusal({
    software: app.commandLine.hasSwitch(SOFTWARE_MODE_SWITCH),
    packaged: app.isPackaged,
    run:
      args.viewsCheck !== undefined
        ? "views check"
        : args.spike !== undefined
          ? "descent spike"
          : args.perf !== undefined
            ? "perf run"
            : null,
    out: args.viewsCheck?.out ?? args.spike?.out ?? args.perf?.out ?? null,
    cwd: process.cwd(),
    // The built main process is `apps/hyperion/out/main/index.js`.
    repoRoot: resolve(__dirname, "../../../.."),
  });
  if (softwareRefusal !== null) {
    process.stderr.write(`${softwareRefusal}\n`);
    app.exit(2);
    return;
  }
  // A check launch keeps its script's fresh `--user-data-dir` and takes no lock, so that it runs
  // beside a client (plan W01, Design note 5).
  const ordinary = isOrdinaryLaunch(args);
  const profile = ordinary ? applyProfile(app, args.profile, PROFILE_IO) : DEFAULT_PROFILE;
  if (profile === undefined) {
    return;
  }
  const serverUrl = serverUrlOf(args);
  // Before `ready`, on every launch: a built run's page loads from app://hyperion/ (plan W01, T2).
  registerAppScheme();
  // Also before `ready`: Chromium reads its switches when the GPU process starts.
  const prepared = prepareGraphics(args.spike, args.viewsCheck !== undefined, args.perf);
  if (prepared === undefined) {
    return;
  }
  // Electron holds the lock on `userData`, so it is taken after the profile's `setPath`, and after
  // a relaunch through XWayland has exited.
  if (ordinary && !takeProfileLock(app, profile, PROFILE_IO)) {
    return;
  }
  const { graphics, switches } = prepared;
  const nvidiaBaselineBytes = args.spike === undefined ? null : nvidiaBaseline();
  // Watching from before `ready`, so that no crash of the GPU process goes uncounted.
  const gpuMonitor = new GpuProcessMonitor({
    app,
    windows: () => BrowserWindow.getAllWindows(),
    mode: graphics.launchMode,
    args: process.argv.slice(1),
    nowMs: () => performance.now(),
    viewsCheckLog: args.viewsCheck === undefined ? null : logLine,
  });
  app.once("will-quit", () => {
    gpuMonitor.dispose();
  });

  await app.whenReady();
  denyPermissionRequests(session.defaultSession);
  serveAppScheme(join(__dirname, "../renderer"));
  registerStills();
  if (args.perf !== undefined) {
    await startPerfRun(args, args.perf, graphics, switches);
    return;
  }
  const spike = args.spike;
  if (spike !== undefined) {
    const hidden = spike.smoke || process.env[SPIKE_HIDDEN_ENV] === "1";
    logGeometry("descent spike", args.geometry);
    logCompileBudget("descent spike", args.compileBudget);
    const window = createWindow(serverUrl, graphics, args.setting, args.framePacing, {
      launch: spike,
      hidden,
      geometry: args.geometry,
      compileBudget: args.compileBudget,
    });
    startSpikeSession(
      window,
      spike,
      graphics,
      switches,
      hidden,
      nvidiaBaselineBytes,
      args.framePacing,
    );
    return;
  }
  const viewsCheck = args.viewsCheck;
  if (viewsCheck !== undefined) {
    const hidden = viewsCheck.smoke || process.env[VIEWS_CHECK_HIDDEN_ENV] === "1";
    const zoom = args.viewsCheckPixelRatio ?? 1;
    if (!hidden && zoom !== 1) {
      process.stderr.write(
        "--device-pixel-ratio is an option of a hidden run: a shown window takes its display's\n",
      );
      app.exit(2);
      return;
    }
    const frameRateHz = args.viewsCheckFrameRateHz ?? DEFAULT_CHECK_FRAME_RATE_HZ;
    if (!hidden && frameRateHz !== DEFAULT_CHECK_FRAME_RATE_HZ) {
      process.stderr.write(
        "--frame-rate is an option of a hidden run: a shown window's frames follow its display\n",
      );
      app.exit(2);
      return;
    }
    logGeometry("views check", args.geometry);
    logCompileBudget("views check", args.compileBudget);
    const window = createWindow(
      serverUrl,
      graphics,
      args.setting,
      args.framePacing,
      null,
      {
        launch: viewsCheck,
        hidden,
        geometry: args.geometry,
        compileBudget: args.compileBudget,
        zoom,
        frameRateHz,
      },
      // The planet viewer run drives the PLANET VIEWER, which its launch offers (plan R15, T6).
      viewsCheck.run === "planet-viewer",
    );
    startViewsCheckSession(window, viewsCheck, graphics, switches, hidden, {
      framePacing: args.framePacing,
      frameRateHz,
    });
    return;
  }
  // The PLANET VIEWER, a development tool (plan R15), on a development build or where asked for.
  const planetViewer = !app.isPackaged || args.planetViewer === true;
  const launch: MainWindowLaunch = {
    preloadPath: PRELOAD_PATH,
    serverUrl,
    graphics,
    setting: args.setting,
    framePacing: args.framePacing,
    // Read at each window's making: a few milliseconds on macOS, none elsewhere.
    performanceThreads: machinePerformanceThreads(),
    planetViewer,
    // The dock's development panels, in a client that is not packaged (plan W02, W02.T1).
    developmentBuild: !app.isPackaged,
  };
  // The profile's store, read at `ready` and flushed at `will-quit` (Design note 6).
  // The build decides the panels the dock's saved layout may hold (plan W02, Design note 11).
  const layoutContext = { developmentBuild: !app.isPackaged };
  const store = openProfileStore(
    app.getPath("userData"),
    NODE_PROFILE_STORE_IO,
    (line) => {
      console.warn(line);
    },
    layoutContext,
  );
  app.once("will-quit", () => {
    store.flushSync();
  });
  const saved = store.layout().mainWindow;
  // The interface scale (plan W03, Design note 14): `settings.json`'s, read now, a fault giving
  // 100% with a log line, and saved at each change, which also sets the main window's floor again.
  const settings = new SettingsStore(store, (line) => {
    console.warn(line);
  });
  // The displays' changes, which move a work area under the main window's floor.
  const displayChanges = new Set<() => void>();
  const displayChanged = (): void => {
    for (const changed of displayChanges) {
      changed();
    }
  };
  screen.on("display-added", displayChanged);
  screen.on("display-removed", displayChanged);
  screen.on("display-metrics-changed", displayChanged);
  const displays: ReadonlyArray<DisplayArea> = screen
    .getAllDisplays()
    .map(({ id, workArea }) => ({ id, workArea }));
  const popouts = new PopoutWindows({
    context: popoutContext,
    openExternal: (url) => shell.openExternal(url),
    platform: process.platform,
  });
  // A locked popout is made closable as the quit begins, which it would cancel on macOS and
  // Windows (plan W04, Design note 10).
  app.on("before-quit", () => {
    popouts.unlockForQuit();
  });
  // Closing it quits, on every platform (Design note 9, Decision 5).
  const mainWindow = openMainWindow({
    options: mainWindowOptions(launch, openingBox(saved, displays, screen.getPrimaryDisplay().id)),
    bounds: {
      saved,
      displayIdOf: (box) => screen.getDisplayMatching(box).id,
      record: (bounds) => {
        store.updateLayout({ mainWindow: bounds });
      },
    },
    create: (options) => new BrowserWindow(options),
    load: loadPage,
    profile,
    openExternal: (url) => shell.openExternal(url),
    quit: () => {
      app.quit();
    },
    popouts,
    popoutContext,
    floor: {
      scale: () => settings.interfaceScale,
      workAreaOf: (box) => screen.getDisplayMatching(box).workArea,
      watch: (changed) => {
        const stopScale = settings.watch(changed);
        displayChanges.add(changed);
        return () => {
          stopScale();
          displayChanges.delete(changed);
        };
      },
    },
  });
  // The development console in a window of its own, beside it with `--dev-console` (Design note
  // 10); closing it leaves the main window.
  const devConsole = new DevConsole(
    () =>
      createWindow(serverUrl, graphics, args.setting, args.framePacing, null, null, planetViewer),
    profile,
  );
  // Main's copy of Lock View (plan W04, Design notes 8 and 13), seeded from the layout the dock is
  // answered, then each accepted report's: the menu draws Lock View from it.
  const lock = new LockCopy(layoutAnswerOf(store.layout()));
  // The popouts take it now, so that each one the dock reopens at launch comes up locked, before
  // the first report (plan W04, Design note 8).
  popouts.setLocked(lock.locked);
  // The dock's last report, from which the menu draws Instrument Panels (plan W02, W02.T7.a).
  let dockReport: DockReport | null = null;
  // Which window has the focus, for File > Close Window (plan W03, Design note 18) and the parent of
  // File's dialogs (plan W06, Design note 11).
  const focusedNow = (): FocusedWindow =>
    focusedWindowOf(BrowserWindow.getFocusedWindow(), {
      main: mainWindow,
      devConsole: devConsole.window,
      popoutName: (window) => popouts.nameOf(window.id),
    });
  // HYPERION's application menu, its Developer ▸ offering the console as the launch does (T5).
  const menu = setApplicationMenu(
    devConsoleOffer(args, app.isPackaged).offered,
    menuDispatch({
      showDevConsole: () => {
        devConsole.show();
      },
      // File > Close Window on the console (plan W03, Design note 18).
      closeDevConsole: () => {
        devConsole.close();
      },
      openExternal: (url) => shell.openExternal(url),
      // A command for the dock goes to the main window, the menu drawn again after (W02.T7.b).
      sendCommand: (command) => {
        if (command.kind === "set-interface-scale") {
          // Saved and the floor set before the dock sets it; the menu is drawn again after.
          settings.setInterfaceScale(command.scale);
        }
        if (!mainWindow.isDestroyed()) {
          dispatchMenuCommand(
            mainWindow.webContents,
            command,
            () => {
              menu.redraw();
            },
            () => {
              raiseWindow(mainWindow);
            },
          );
        }
      },
      logError: (message, detail) => {
        console.error(message, detail);
      },
    }),
    () => dockReport,
    focusedNow,
    () => lock.locked,
    () => settings.interfaceScale,
  );
  // File's layout dialogs (plan W06, Design note 11): JSON files, and on Linux the save dialog's own
  // check before a file is written over, which the other platforms make unasked.
  const layoutFileFilters = [{ name: "Layout", extensions: ["json"] }];
  const layoutFileIo: LayoutFileIo<BrowserWindow> = {
    ...NODE_LAYOUT_FILES,
    chooseFileToOpen: async (parent) => {
      const chosen = await dialog.showOpenDialog(parent, {
        title: "Import Layout",
        filters: layoutFileFilters,
        properties: ["openFile"],
      });
      return chosen.canceled ? null : (chosen.filePaths[0] ?? null);
    },
    chooseFileToSave: async (parent, defaultName) => {
      const chosen = await dialog.showSaveDialog(parent, {
        title: "Export Layout",
        defaultPath: defaultName,
        filters: layoutFileFilters,
        properties: process.platform === "linux" ? ["showOverwriteConfirmation"] : [],
      });
      // Electron 45 gives an empty path where nothing was chosen.
      return chosen.canceled || chosen.filePath === "" ? null : chosen.filePath;
    },
  };
  // The dock's layout, written through the store beside the bounds (plan W02, W02.T8.a), and
  // frozen as the quit begins or the main window closes (plan W03, Design note 11).
  const layouts = new LayoutStore(store, layoutContext, (line) => {
    console.warn(line);
  });
  freezeAtQuit(layouts, { app, mainWindow });
  // The dock's channels take the main window's main frame alone (plan W02, Design note 13).
  const page = pageUrl("index");
  registerDockHandlers<IpcMainInvokeEvent>({
    handle: (channel, listener) => {
      ipcMain.handle(channel, listener);
    },
    isSender: (event) =>
      !mainWindow.isDestroyed() &&
      isOwnPage(event.senderFrame, page, mainWindow.webContents.mainFrame),
    onReport: (report) => {
      dockReport = report;
      menu.redraw();
      // Main's copy of the lock, which has taken the report's, before the minimums it holds back
      // (plan W04, W04.T4); an unchanged lock is let be.
      popouts.setLocked(lock.locked);
      // Each popout's minimum, from its panels, which main can't know as it opens (plan W03).
      popouts.setMinimumSizes(report.popouts);
    },
    lock,
    layouts,
    // The profile's presets, `presets.json`, read now and written at once (plan W06, W06.T2).
    presets: new PresetStore(store, layoutContext, (line) => {
      console.warn(line);
    }),
    popouts,
    mainWindow,
    // The tear-out (plan W03, Design note 12): the cursor now, against every HYPERION window.
    tearOut: (request) => {
      const cursor = screen.getCursorScreenPoint();
      const { id, workArea } = screen.getDisplayNearestPoint(cursor);
      return tearOutAnswer(cursor, BrowserWindow.getAllWindows(), { id, workArea }, request);
    },
    // A closed popout's box on the displays connected now (plan W03, Design note 13).
    restoredBox: (box) =>
      restoredBoxAnswer(
        box,
        screen.getAllDisplays().map(({ id, workArea }) => ({ id, workArea })),
      ),
    interfaceScale: () => settings.interfaceScale,
    // A window's display, for a GPU panel's pacing (plan W05, Design note 6).
    displayAt: (box) => displayReadingOf(screen.getDisplayMatching(rectangleOf(box))),
    // File > Import Layout… and Export Layout… (plan W06, Design note 11): the OS's dialogs, each on
    // the window its item was chosen from, and the file read or written by main itself.
    layoutFiles: {
      importFrom: (parent) =>
        importLayoutFile(layoutFileIo, parent, layoutContext, (line) => {
          console.warn(line);
        }),
      exportTo: (parent, layout) => exportLayoutFile(layoutFileIo, parent, layout),
    },
    dialogs: {
      focused: focusedNow,
      popout: (name) =>
        BrowserWindow.getAllWindows().find(
          (window) => !window.isDestroyed() && popouts.nameOf(window.id) === name,
        ),
      main: () => mainWindow,
    },
    layoutContext,
    log: (line) => {
      console.warn(line);
    },
  });
  if (devConsoleOffer(args, app.isPackaged).openAtLaunch) {
    devConsole.show();
  }
  // A second launch of this profile raises the main window, its own options ignored (Design note
  // 5); once the main window has closed the app is quitting.
  app.on("second-instance", () => {
    if (!mainWindow.isDestroyed()) {
      raiseWindow(mainWindow);
    }
  });
}

main().catch((error: unknown) => {
  console.error("failed to start:", error);
  app.exit(1);
});
