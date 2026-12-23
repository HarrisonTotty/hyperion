/**
 * The main process's side of R07.T21, the child window on a second monitor: which display the
 * child goes on, the refusal when there is none, the one window the page may open and the record
 * the run writes.
 *
 * @remarks
 * R01.T13's prototype was a scratch branch that no longer exists, so this harness rebuilds it in
 * the smoke harness, outside the client, whose every window stays denied: an opener whose full
 * window canvas stands for the main view, and a same-origin `window.open` child on another display
 * whose canvas is a view of the opener's engine, drawn in the child's own animation frames. The page
 * keeps R01.T13's rule as R07.T21 amended it (it drops the child's view at the opener's `close()`
 * of it, or on the child's `pagehide` where the child closes otherwise) and records both windows'
 * frame intervals, each view's GPU time and what follows the child's closing. A hidden
 * variant (`--smoke-child-hidden=1`) puts an offscreen child on the same display, to prove the
 * harness on a machine with one display; its pacing is offscreen rendering's, not a display's.
 *
 * Plan W05's phases (Design note 10): the child's views draw in the child's own frames; main
 * minimizes a shown opener at 0.6 of the run and restores it at 0.7 ({@link openerSpellOf}), the
 * page marking the spell; and at 0.8 the page moves a third canvas into the child.
 */

import { hostname } from "node:os";

import { keepsLoadAverage, QUIET_RULE_UNCHECKED, quietOf } from "../main/machineLoad";
import type { MachineDescription } from "../main/results";

/** The child's `window.open` target name, the one the opener's window-open handler allows. */
export const CHILD_FRAME_NAME = "hyperion-t21-child";

/** The child's content size, DIP: an instrument's 4:3, larger than a slot's. */
export const CHILD_SIZE = { width: 640, height: 480 } as const;

/** A display as the harness reads it from Electron's `screen`. */
export interface DisplayInfo {
  readonly id: number;
  readonly label: string;
  readonly bounds: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  readonly workArea: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
  /** Its refresh rate, Hz (`Display.displayFrequency`); 0 when unknown. */
  readonly displayFrequency: number;
  readonly scaleFactor: number;
}

/** A display in one line: its ID, label, size and rate. */
export function displayLine(display: DisplayInfo): string {
  const { width, height, x, y } = display.bounds;
  const label = display.label.length > 0 ? ` ${display.label}` : "";
  return `display ${String(display.id)}${label} ${String(width)} × ${String(height)} at (${String(x)}, ${String(y)}), ${display.displayFrequency.toFixed(2)} Hz, scale ${String(display.scaleFactor)}`;
}

/** The display the child goes on: the first that is not `mainId`'s, or `null` with one display. */
export function childDisplayOf(
  displays: ReadonlyArray<DisplayInfo>,
  mainId: number,
): DisplayInfo | null {
  return displays.find((display) => display.id !== mainId) ?? null;
}

/** The refusal printed when the run needs a second display and Electron sees none. */
export function refusalLine(displays: ReadonlyArray<DisplayInfo>): string {
  return `SETUP R07.T21 needs a second display, and Electron sees ${String(displays.length)}: ${displays.map(displayLine).join("; ")}. Connect a second display (or extend the desktop onto one) and run again; no window was opened.`;
}

/** What `setWindowOpenHandler` is given, as far as the harness reads it. */
export interface OpenRequest {
  readonly url: string;
  readonly frameName: string;
}

/** The child window's options, as `overrideBrowserWindowOptions` takes them. */
export interface ChildWindowOptions {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly useContentSize: true;
  readonly show: boolean;
  readonly title: string;
  readonly webPreferences: {
    readonly sandbox: true;
    readonly contextIsolation: true;
    readonly nodeIntegration: false;
    readonly offscreen: boolean;
    readonly backgroundThrottling: false;
  };
}

/**
 * The opener's answer to a window it asks for: the child, centred in `display`'s work area, and
 * nothing else (any other URL or target name is denied).
 *
 * @param hidden - Whether the child is offscreen and never shown (the harness's own proof).
 */
export function childOpenResponse(
  request: OpenRequest,
  display: DisplayInfo,
  hidden: boolean,
):
  | { readonly action: "deny" }
  | { readonly action: "allow"; readonly overrideBrowserWindowOptions: ChildWindowOptions } {
  if (request.frameName !== CHILD_FRAME_NAME || request.url !== "about:blank") {
    return { action: "deny" };
  }
  const { workArea } = display;
  return {
    action: "allow",
    overrideBrowserWindowOptions: {
      x: Math.round(workArea.x + (workArea.width - CHILD_SIZE.width) / 2),
      y: Math.round(workArea.y + (workArea.height - CHILD_SIZE.height) / 2),
      width: CHILD_SIZE.width,
      height: CHILD_SIZE.height,
      useContentSize: true,
      show: !hidden,
      title: "HYPERION R07.T21 child window",
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        offscreen: hidden,
        backgroundThrottling: false,
      },
    },
  };
}

/**
 * The opener's window-open handler: {@link childOpenResponse}'s answer to the first request it
 * allows, and a refusal of every request after it, so that the page has its one child once.
 */
export function childOpenHandler(
  display: DisplayInfo,
  hidden: boolean,
): (request: OpenRequest) => ReturnType<typeof childOpenResponse> {
  let opened = false;
  return (request) => {
    const response = opened
      ? ({ action: "deny" } as const)
      : childOpenResponse(request, display, hidden);
    opened ||= response.action === "allow";
    return response;
  };
}

/** The share of the run, from the child's opening, at which main minimizes a shown opener. */
export const MINIMIZE_AT = 0.6;

/** The share of the run at which main restores it. */
export const RESTORE_AT = 0.7;

/**
 * When main minimizes the opener and restores it, ms from the child's opening: at
 * {@link MINIMIZE_AT} and {@link RESTORE_AT} of a shown run's `seconds`, and never in a hidden
 * run, whose offscreen opener has no window to minimize. The opener keeps the default throttling,
 * so that the spell asks whether the child draws on in its own frames (Design note 10).
 */
export function openerSpellOf(
  hidden: boolean,
  seconds: number,
): { readonly minimizeAtMs: number; readonly restoreAtMs: number } | null {
  return hidden
    ? null
    : {
        minimizeAtMs: Math.round(seconds * 1000 * MINIMIZE_AT),
        restoreAtMs: Math.round(seconds * 1000 * RESTORE_AT),
      };
}

/** The line a run's GPU-process exits give, and the exit code with them: one exit fails a pass. */
export function withGpuExits(
  exitCode: number,
  exits: number,
  codes: { readonly pass: number; readonly failed: number },
): { readonly line: string; readonly exitCode: number } {
  return {
    line: `${exits === 0 ? "PASS" : "FAIL"} T21 no GPU-process exit: ${String(exits)}`,
    exitCode: exitCode === codes.pass && exits > 0 ? codes.failed : exitCode,
  };
}

/** What heads the run's record. */
export interface ChildWindowRun {
  readonly startedAt: Date;
  readonly hidden: boolean;
  readonly displays: ReadonlyArray<DisplayInfo>;
  readonly mainDisplayId: number;
  readonly childDisplayId: number;
  readonly versions: { readonly electron: string; readonly chromium: string };
  readonly switches: ReadonlyArray<string>;
  /** `process.platform`: whether its machine keeps a load average (R05.T20). */
  readonly platform: NodeJS.Platform;
  /** The machine as the descent spike's records describe it, read at the run's start. */
  readonly machine: MachineDescription;
  readonly exitCode: number;
}

/**
 * The record's load-average line's text: the averages, marked provisional under Design note 27's
 * rule as R05.T20 reads it (`quietOf`), at a load of 1 or more; on Windows, which keeps none, no
 * averages, and always provisional, since whether its machine was quiet is unchecked.
 */
function loadAverageText(run: ChildWindowRun): string {
  if (!keepsLoadAverage(run.platform)) {
    return `none (${QUIET_RULE_UNCHECKED}): provisional`;
  }
  const averages = run.machine.loadAverage.map((value) => value.toFixed(2)).join(", ");
  return quietOf(run.platform, run.machine.loadAverage).provisional
    ? `${averages} (provisional: under 1 asked)`
    : averages;
}

/** The machine's name in a record's file name, as the descent spike's results take it. */
export function machineName(): string {
  const name = hostname()
    .toLowerCase()
    .replaceAll(/[^a-z0-9-]/g, "");
  return name.length > 0 ? name : "machine";
}

/** The record's file name: `<date>-<machine>-child-window[-hidden].md`. */
export function recordName(run: ChildWindowRun, machine: string): string {
  return `${run.startedAt.toISOString().slice(0, 10)}-${machine}-child-window${run.hidden ? "-hidden" : ""}.md`;
}

/** The run's record: what it ran on, then the harness's own lines, each check with its figures. */
export function childWindowMarkdown(
  run: ChildWindowRun,
  machine: string,
  lines: ReadonlyArray<string>,
): string {
  const role = (display: DisplayInfo): string =>
    display.id === run.mainDisplayId
      ? " (the opener's)"
      : display.id === run.childDisplayId
        ? " (the child's)"
        : "";
  return [
    `# A child window on a second monitor (R07.T21): ${machine}, ${run.startedAt.toISOString().slice(0, 10)}`,
    "",
    `- **Run:** ${run.hidden ? "hidden, offscreen, on one display: the harness's own proof, not T21's record" : "shown, the child on the second display"}; exit ${String(run.exitCode)} (${run.exitCode === 0 ? "every check passed" : "a check failed or the run could not be set up"})`,
    `- **Versions:** Electron ${run.versions.electron}, Chromium ${run.versions.chromium}`,
    `- **Machine:** ${run.machine.cpu}, ${String(run.machine.logicalCores)} threads; GPU ${run.machine.gpu.value === null ? `unknown (${run.machine.gpu.reason})` : `${run.machine.gpu.value.description ?? `${String(run.machine.gpu.value.vendorId)}:${String(run.machine.gpu.value.deviceId)}`}, driver ${run.machine.gpu.value.driverVersion ?? "unknown"}`}; governor ${run.machine.governor.value ?? `unknown (${run.machine.governor.reason})`}`,
    `- **Load average at the start:** ${loadAverageText(run)}`,
    `- **Switches:** ${run.switches.length === 0 ? "none" : run.switches.map((each) => `\`${each}\``).join(" ")}`,
    "",
    "## Displays",
    "",
    ...run.displays.map((display) => `- ${displayLine(display)}${role(display)}`),
    "",
    "## The harness's lines",
    "",
    "```text",
    ...lines,
    "```",
    "",
    "## For the owner, by eye",
    "",
    "- [ ] The child window stood on the second display and drew (a green marker in its top left on a dark ground).",
    "- [ ] The main window drew the whole time but while minimized, before and after the child closed.",
    "- [ ] No GPU-process exit (the run's `T21 no GPU-process exit` line): this shown run is R07's on-screen check of a child window under the Vulkan surface (R07's Risks, \"Hidden-window resizes restart the GPU process\").",
    "- [ ] At 0.6 of the run the main window minimized, and at 0.7 it came back; the child drew on throughout, its ground still breathing (plan W05).",
    "- [ ] At 0.8 the small `moved instrument` view left the main window's top right and drew in the child's (plan W05).",
    "",
  ].join("\n");
}
