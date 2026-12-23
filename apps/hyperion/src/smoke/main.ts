/**
 * The headless smoke harness's main process (R01.T9, Design note 17): a plain Electron entry that
 * loads `smoke.html` in a hidden offscreen window, refuses every request but `file:` and `data:`,
 * waits for the page's one report, prints it a line a check and exits with 0 (pass), 1 (a property
 * failed, no check ran, a request went out or the page logged an uncaptured GPU error), 2 (a setup
 * error, such as no adapter) or 3 (the watchdog).
 *
 * @remarks
 * Its switches come from the `just test-render` recipe's command line, never from the client's
 * `graphicsSwitches`, which a test keeps free of the unsafe flag and the adapter override. The
 * page's variant and fixture arrive as `--smoke-variant=` and `--smoke-fixture=`, and the part of
 * its groups to run as `--smoke-part=1` to `34`, `twins` (plan R07's airless twins), `scatter`
 * (plan R11, R11.T6.b), `ladder`, `casters` (plan R14, R14.T6.c), `reverse`
 * (fix-black-edges-reverse) or `decoration` (plan R11, R11.T2.b; every group without it), the
 * ladder's at the quality setting `--smoke-setting=high` or `low` names (plan R12, R12.T7.a), and
 * `--smoke-twin-workers=<n>` the atmosphere twins' workers, at most 4 (a quarter of the hardware
 * threads, at most 4, without it);
 * `--smoke-gpu-timing=1` says the run lifted timestamp quantization (the hardware runs of T11),
 * and `--smoke-soak=<seconds>` runs T11's and T12's soak scene instead of the checks, hidden and
 * offscreen unless `--smoke-show=1`. They reach the page in the query string. The main process
 * makes no request itself (Node's `fetch` would bypass Chromium's `webRequest`).
 * `--smoke-watchdog-scale=<k>`, which stays in the main process, stretches the watchdog's
 * allowances k times, a whole number from 1 to {@link SMOKE_WATCHDOG_SCALE_MAX}, for a machine
 * much slower than the development one (`scripts/testRender.sh`'s `HYPERION_SMOKE_WATCHDOG_SCALE`).
 * `--smoke-captures=<dir>` asks the page for R05.T12.c's atmosphere comparison frames, which are
 * saved there as PNGs, for a person to look at. `--smoke-geometry=<field>=<value>[,…]` is the page's
 * lit terrain's geometry over its setting's (plan R14, Design note 17;
 * `preload/geometryLaunch.ts`), checked here, a setup error where it is not one, and handed to the
 * page as `geometry-<field>` (`renderer/src/smoke/geometry.ts`).
 *
 * `--smoke-transfer=<ws URL>` runs R03.T15's transfer check instead (plan R10, R10.T15.b;
 * `smoke/transfer.ts` on the page): `--smoke-transfer-universe=<ID>`'s
 * `--smoke-transfer-body=<ID>` field asked of the server at that loopback WebSocket, the one
 * request beside `file:` and `data:` it lets out (`transferSocketUrl`); a URL that is not a
 * loopback server's is a setup error (exit 2). `scripts/transferCheck.sh` starts the server and
 * surveys the body first.
 *
 * `--smoke-child=<seconds>` runs R07.T21's child window instead (`childWindow.ts`): on the client's
 * own graphics switches, shown, the child on a second display, refused with a setup error (exit 2)
 * before any window opens when Electron sees one display; `--smoke-child-hidden=1` puts it
 * offscreen on the same display instead, to prove the harness. `--smoke-out=<dir>` writes the
 * run's record there. In a shown run main minimizes the opener at 0.6 of the run from the child's
 * opening and restores it at 0.7 (plan W05, Design note 10).
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  app,
  BrowserWindow,
  ipcMain,
  type IpcMainInvokeEvent,
  nativeImage,
  screen,
  session,
} from "electron";

import {
  type CancelledRequest,
  isOfflineUrl,
  isUncapturedGpuError,
  judgeSmokeRun,
  readSmokeImages,
  readSmokeResult,
  readWatchdogScale,
  SMOKE_EXIT,
  SMOKE_RESULT_CHANNEL,
  SMOKE_WATCHDOG_SCALE_MAX,
  smokeWatchdogMs,
  transferSocketUrl,
} from "./result";
import { isOwnPage } from "../main/ipcSender";
import { registerStillHandlers, StillFolder, STILLS_DIR_NAME } from "../main/stills";
import { describeMachine, nodeMachineSources } from "../main/results";
import { applyGraphicsSwitches, graphicsSwitches, launchModeOf } from "../main/graphics/switches";
import {
  CHILD_FRAME_NAME,
  type ChildWindowRun,
  childDisplayOf,
  childOpenHandler,
  childWindowMarkdown,
  type DisplayInfo,
  displayLine,
  machineName,
  openerSpellOf,
  recordName,
  refusalLine,
  withGpuExits,
} from "./childWindow";
import { geometryValueText, parseGeometryOverride } from "../preload/geometryLaunch";
import { startSoak } from "./soak";

/** The value of `--<name>=value` on the command line, or `fallback`. */
function argument(name: string, fallback: string): string {
  const prefix = `--${name}=`;
  return process.argv.find((arg) => arg.startsWith(prefix))?.slice(prefix.length) ?? fallback;
}

const variant = argument("smoke-variant", "default");
const fixture = argument("smoke-fixture", "none");
/** The part of the page's groups to run, each its own run under its own watchdog, or `all`. */
const part = argument("smoke-part", "all");
/** The quality setting the `ladder` part runs at (plan R12, R12.T7.a), or "" for none. */
const setting = argument("smoke-setting", "");
/** The twin workers the page starts, or "" for its default (`twinPool.ts`). */
const twinWorkers = argument("smoke-twin-workers", "");
const gpuTiming = argument("smoke-gpu-timing", "0");
/**
 * Whether the frame's timings also draw the measured Earth through the thick read, its bake
 * forced on (plan R08, R08.T14.c's frame record): a smoke-only override, the route staying gated.
 */
const thickRead = argument("smoke-thick-read", "0");
/** The soak's length in seconds (T11, T12); 0 runs the checks. */
const soakSeconds = Number(argument("smoke-soak", "0"));
const show = argument("smoke-show", "0") === "1";
const resize = argument("smoke-resize", "1") === "1";
const video = argument("smoke-video", "");
const capturePath = argument("smoke-capture", "");
/** Where R05.T12.c's comparison frames are saved, or "" for none. */
const capturesDir = argument("smoke-captures", "");
/** The page's geometry override as given (plan R14), or "" for its settings' own. */
const geometryText = argument("smoke-geometry", "");
/** R07.T21's child-window run's length in seconds; 0 runs the checks. */
const childSeconds = Number(argument("smoke-child", "0"));
/** Whether the child is offscreen on the main display: the harness's proof on one display. */
const childHidden = argument("smoke-child-hidden", "0") === "1";
/** Where the child-window run's record goes, or "" for none. */
const outDir = argument("smoke-out", "");
/** The watchdog's factor (`scripts/testRender.sh`'s `HYPERION_SMOKE_WATCHDOG_SCALE`), as given. */
const watchdogScaleText = argument("smoke-watchdog-scale", "1");
const watchdogScale = readWatchdogScale(watchdogScaleText);
/** The transfer check's server, as given, or "" for the checks (plan R10, R10.T15.b). */
const transferAsked = argument("smoke-transfer", "");
/** The server's WebSocket the transfer check may reach, or `null` with none asked or allowed. */
const transferUrl = transferAsked === "" ? null : transferSocketUrl(transferAsked);
const transferUniverse = argument("smoke-transfer-universe", "");
const transferBody = argument("smoke-transfer-body", "");
const cancelled: CancelledRequest[] = [];
/** The page's uncaptured GPU errors, as the engine logged them. */
const gpuErrors: string[] = [];
/** The page's own URL, without its query: the only frame allowed to report. */
const PAGE_URL = pathToFileURL(join(__dirname, "../renderer/smoke.html")).href;

/**
 * Saves the report's images as `<name>-<variant>.png` in `dir` (`nativeImage` takes BGRA), a line
 * each; an image that cannot be saved, and the count of malformed ones, are lines too, so that the
 * judged checks are never lost to a capture.
 */
function saveImages(dir: string, report: unknown): string[] {
  const { images, rejected } = readSmokeImages(report);
  const lines = rejected > 0 ? [`CAPTURE REJECTED ${rejected} malformed images`] : [];
  try {
    mkdirSync(dir, { recursive: true });
  } catch (error: unknown) {
    return [...lines, `CAPTURE FAILED ${dir}: ${String(error)}`];
  }
  for (const image of images) {
    const path = join(dir, `${image.name}-${variant}.png`);
    try {
      const rgba = Buffer.from(image.rgba, "base64");
      const bgra = Buffer.alloc(rgba.length);
      for (let i = 0; i + 3 < rgba.length; i += 4) {
        bgra[i] = rgba[i + 2] ?? 0;
        bgra[i + 1] = rgba[i + 1] ?? 0;
        bgra[i + 2] = rgba[i] ?? 0;
        bgra[i + 3] = rgba[i + 3] ?? 255;
      }
      const png = nativeImage
        .createFromBitmap(bgra, { width: image.width, height: image.height })
        .toPNG();
      writeFileSync(path, png);
      lines.push(`CAPTURE ${path}`);
    } catch (error: unknown) {
      lines.push(`CAPTURE FAILED ${path}: ${String(error)}`);
    }
  }
  return lines;
}

function finish(lines: ReadonlyArray<string>, exitCode: number): void {
  for (const line of lines) {
    process.stdout.write(`${line}\n`);
  }
  app.exit(exitCode);
}

/** A harness window refuses every other window and every navigation. */
function lockDown(window: BrowserWindow): void {
  window.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  window.webContents.on("will-navigate", (event) => {
    event.preventDefault();
  });
}

app.on("window-all-closed", () => {
  // The run ends by its report or the watchdog, never by a closed window.
});

if (!Number.isFinite(soakSeconds) || soakSeconds < 0) {
  finish([`SETUP --smoke-soak must be a number of seconds, not ${soakSeconds}`], SMOKE_EXIT.setup);
}
if (transferAsked !== "" && transferUrl === null) {
  finish(
    [`SETUP --smoke-transfer must be a loopback server's ws://host:port/ws, not ${transferAsked}`],
    SMOKE_EXIT.setup,
  );
}
if (transferUrl !== null && (transferUniverse === "" || transferBody === "")) {
  finish(
    ["SETUP --smoke-transfer needs --smoke-transfer-universe and --smoke-transfer-body"],
    SMOKE_EXIT.setup,
  );
}
if (!Number.isFinite(childSeconds) || childSeconds < 0) {
  finish(
    [`SETUP --smoke-child must be a number of seconds, not ${String(childSeconds)}`],
    SMOKE_EXIT.setup,
  );
}
if (watchdogScale === null) {
  finish(
    [
      `SETUP --smoke-watchdog-scale must be a whole number from 1 to ${SMOKE_WATCHDOG_SCALE_MAX}, not ${watchdogScaleText}`,
    ],
    SMOKE_EXIT.setup,
  );
}

/** The client's own switches, for the child-window run: T21 asks of the client's graphics. */
const childSwitches =
  childSeconds > 0
    ? graphicsSwitches({
        platform: process.platform,
        mode: launchModeOf(process.platform, { safe: false, software: false }),
        gpuTiming: true,
      })
    : [];
// Before `ready`: Chromium reads its switches when the GPU process starts.
applyGraphicsSwitches(app.commandLine, childSwitches);

/**
 * How long a run may take before the watchdog ends it: part 1's grows with the captures and with
 * the GPU timings, and every run's with the scale.
 */
const WATCHDOG_MS = smokeWatchdogMs({
  part,
  captures: capturesDir !== "",
  gpuTiming: gpuTiming === "1",
  thickRead: thickRead === "1",
  soakSeconds,
  childSeconds,
  scale: watchdogScale ?? 1,
  transfer: transferUrl !== null,
});

/** A display as the child-window run records it. */
function displayInfo(display: Electron.Display): DisplayInfo {
  return {
    id: display.id,
    label: display.label,
    bounds: display.bounds,
    workArea: display.workArea,
    displayFrequency: display.displayFrequency,
    scaleFactor: display.scaleFactor,
  };
}

/** The child-window run's displays: the opener's (the primary) and the child's, or a refusal. */
function childDisplays():
  | {
      readonly kind: "ready";
      readonly all: DisplayInfo[];
      readonly main: DisplayInfo;
      readonly child: DisplayInfo;
    }
  | { readonly kind: "refused"; readonly line: string } {
  const all = screen.getAllDisplays().map(displayInfo);
  const main = displayInfo(screen.getPrimaryDisplay());
  const child = childDisplayOf(all, main.id) ?? (childHidden ? main : null);
  return child === null
    ? { kind: "refused", line: refusalLine(all) }
    : { kind: "ready", all, main, child };
}

/** Writes the child-window run's record into `--smoke-out`, a line saying where (or why not). */
function writeChildRecord(run: ChildWindowRun, lines: ReadonlyArray<string>): string[] {
  if (outDir === "") {
    return [];
  }
  const machine = machineName();
  const path = join(outDir, recordName(run, machine));
  try {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(path, childWindowMarkdown(run, machine, lines));
    return [`RECORD ${path}`];
  } catch (error: unknown) {
    return [`RECORD FAILED ${path}: ${String(error)}`];
  }
}

void app
  .whenReady()
  .then(async (): Promise<void> => {
    const watchdog = setTimeout(() => {
      finish([`WATCHDOG no report after ${WATCHDOG_MS} ms`], SMOKE_EXIT.watchdog);
    }, WATCHDOG_MS);
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, decide) => {
      decide(false);
    });
    session.defaultSession.webRequest.onBeforeRequest(
      { urls: ["<all_urls>"] },
      (details, reply) => {
        // The transfer check's one socket, to the server it was given.
        if (isOfflineUrl(details.url) || details.url === transferUrl) {
          reply({});
          return;
        }
        cancelled.push({ url: details.url, resourceType: details.resourceType });
        reply({ cancel: true });
      },
    );
    const child = childSeconds > 0 ? childDisplays() : null;
    if (child?.kind === "refused") {
      clearTimeout(watchdog);
      finish([child.line], SMOKE_EXIT.setup);
      return;
    }
    const childStartedAt = new Date();
    // Read at the start, for the load average then.
    const childMachine =
      child === null
        ? null
        : await describeMachine(nodeMachineSources(() => app.getGPUInfo("basic")));
    // The child-window run is on screen, as T21 asks, unless it proves the harness hidden.
    const shown = show || (child !== null && !childHidden);
    const window = new BrowserWindow({
      show: shown,
      width: 1600,
      height: 900,
      webPreferences: {
        // Headless Ozone segfaults without offscreen rendering (Design note 17).
        offscreen: !shown,
        preload: join(__dirname, "../preload/smoke.js"),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    lockDown(window);
    const childLines: string[] = [];
    let gpuExits = 0;
    if (child !== null) {
      childLines.push(
        `T21 opener on ${displayLine(child.main)}`,
        `T21 child asked on ${displayLine(child.child)}`,
      );
      // The one window the page may open, once: its child, on the second display.
      window.webContents.setWindowOpenHandler(childOpenHandler(child.child, childHidden));
      window.webContents.on("did-create-window", (opened) => {
        // The child opens nothing and goes nowhere, as the harness's own window does not.
        lockDown(opened);
        const on = screen.getDisplayMatching(opened.getBounds());
        childLines.push(`T21 child opened on ${displayLine(displayInfo(on))}`);
        // The opener's minimized spell, from the child's opening (W05); never in a hidden run.
        const spell = openerSpellOf(childHidden, childSeconds);
        // Between the minimize and the restore, so that a child closed in the spell restores it.
        let inSpell = false;
        const spellTimers =
          spell === null
            ? []
            : [
                setTimeout(() => {
                  inSpell = true;
                  window.minimize();
                  childLines.push(
                    `W05 opener minimize asked at ${(spell.minimizeAtMs / 1000).toFixed(1)} s`,
                  );
                }, spell.minimizeAtMs),
                setTimeout(() => {
                  // Read before the restore: whether the window manager minimized it at all.
                  const minimized = window.isMinimized();
                  inSpell = false;
                  window.restore();
                  childLines.push(
                    `W05 opener restore asked at ${(spell.restoreAtMs / 1000).toFixed(1)} s; minimized until then: ${minimized ? "yes" : "no"}`,
                  );
                }, spell.restoreAtMs),
              ];
        opened.once("closed", () => {
          for (const timer of spellTimers) {
            clearTimeout(timer);
          }
          if (inSpell) {
            window.restore();
            childLines.push("W05 opener restored: the child closed in the spell");
          }
          childLines.push("T21 child window closed");
        });
      });
      // A shown child under the Vulkan surface is R07's on-screen check of a GPU-process restart.
      app.on("child-process-gone", (_event, details) => {
        if (details.type === "GPU") {
          gpuExits += 1;
          childLines.push(`T21 GPU process gone: ${details.reason}`);
        }
      });
    }
    const stopSoak =
      soakSeconds > 0
        ? startSoak({
            window,
            capturePath: capturePath === "" ? null : capturePath,
            seconds: soakSeconds,
            show,
            resize,
          })
        : (): Promise<void> => Promise.resolve();
    // The client's still handlers (plan R11, R11.T10.c), over the run's own user-data directory,
    // which part 28 saves and reads back through.
    registerStillHandlers<IpcMainInvokeEvent>({
      handle: (channel, listener) => {
        ipcMain.handle(channel, listener);
      },
      isSender: (event) => isOwnPage(event.senderFrame, PAGE_URL, window.webContents.mainFrame),
      folder: new StillFolder(join(app.getPath("userData"), STILLS_DIR_NAME)),
      logError: (message, error) => {
        process.stderr.write(`${message} ${String(error)}\n`);
      },
    });
    ipcMain.handle(SMOKE_RESULT_CHANNEL, async (event, report: unknown) => {
      if (!isOwnPage(event.senderFrame, PAGE_URL)) {
        return;
      }
      try {
        await stopSoak();
        const result = readSmokeResult(report);
        if (result === null) {
          finish(["SETUP the page's report is malformed"], SMOKE_EXIT.setup);
          return;
        }
        // The broken fixture's shader raises its own validation errors; its check already fails.
        const judged = judgeSmokeRun(result, cancelled, fixture === "broken-wgsl" ? [] : gpuErrors);
        const exits = child === null ? null : withGpuExits(judged.exitCode, gpuExits, SMOKE_EXIT);
        const lines = exits === null ? judged.lines : [...judged.lines, exits.line];
        const exitCode = exits?.exitCode ?? judged.exitCode;
        const saved = capturesDir === "" ? [] : saveImages(capturesDir, report);
        const recorded =
          child === null || childMachine === null
            ? []
            : writeChildRecord(
                {
                  startedAt: childStartedAt,
                  hidden: childHidden,
                  displays: child.all,
                  mainDisplayId: child.main.id,
                  childDisplayId: child.child.id,
                  versions: {
                    electron: process.versions.electron,
                    chromium: process.versions.chrome,
                  },
                  switches: [
                    ...process.argv.filter(
                      (arg) =>
                        arg.startsWith("--") &&
                        !arg.startsWith("--smoke-") &&
                        !arg.startsWith("--user-data-dir"),
                    ),
                    ...childSwitches.map(({ name, value }) =>
                      value === undefined ? `--${name}` : `--${name}=${value}`,
                    ),
                  ],
                  platform: process.platform,
                  machine: childMachine,
                  exitCode,
                },
                [...childLines, ...lines],
              );
        finish([...childLines, ...lines, ...saved, ...recorded], exitCode);
      } catch (error: unknown) {
        finish([`SETUP the report could not be judged: ${String(error)}`], SMOKE_EXIT.setup);
      } finally {
        clearTimeout(watchdog);
      }
    });
    window.webContents.on("console-message", (details) => {
      if (details.level === "error" || details.level === "warning") {
        process.stderr.write(`page ${details.level}: ${details.message}\n`);
      }
      if (details.level === "error" && isUncapturedGpuError(details.message)) {
        gpuErrors.push(details.message);
      }
    });
    await window.loadFile(join(__dirname, "../renderer/smoke.html"), {
      query: {
        variant,
        fixture,
        part,
        ...(setting === "" ? {} : { setting }),
        ...(twinWorkers === "" ? {} : { twinWorkers }),
        // The child-window run lifts the quantization with the client's own timing switch.
        gpuTiming: child === null ? gpuTiming : "1",
        ...(thickRead === "1" ? { thickRead } : {}),
        soak: String(soakSeconds),
        child: String(childSeconds),
        ...(child === null
          ? {}
          : {
              childFrame: CHILD_FRAME_NAME,
              childHz: String(child.child.displayFrequency),
              mainHz: String(child.main.displayFrequency),
              childHidden: childHidden ? "1" : "0",
              // When main minimizes the opener, for the page's spell; none in a hidden run.
              childMinimizeMs: String(openerSpellOf(childHidden, childSeconds)?.minimizeAtMs ?? ""),
            }),
        captures: capturesDir === "" ? "0" : "1",
        // Throws, a setup error, for one that is not an override.
        ...(geometryText === ""
          ? {}
          : Object.fromEntries(
              Object.entries(parseGeometryOverride(geometryText)).map(([field, value]) => [
                `geometry-${field}`,
                geometryValueText(value),
              ]),
            )),
        ...(video === "" ? {} : { video: pathToFileURL(video).href }),
        ...(transferUrl === null
          ? {}
          : { transfer: transferUrl, universe: transferUniverse, body: transferBody }),
      },
    });
    return undefined;
  })
  .catch((error: unknown) => {
    finish([`SETUP ${error instanceof Error ? error.message : String(error)}`], SMOKE_EXIT.setup);
  });
