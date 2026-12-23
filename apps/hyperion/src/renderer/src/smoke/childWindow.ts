/**
 * R07.T21's scene: an instrument view in a same-origin child window, beside the main view in the
 * opener, both drawn by the opener's one engine (R01.T13's prototype, rebuilt;
 * `src/smoke/childWindow.ts` places the child on the second display), extended by plan W05's
 * phases (Design note 10).
 *
 * @remarks
 * The opener draws its full-window `cockpit` canvas in its own animation frames, and the child's
 * `child instrument` canvas is drawn in the child's, as a dock popout's views are (W05): each with
 * a marker in its top-left quadrant and a one-pass post-process, as R01.T11's soak does. On a
 * second display Chromium should pace the child from that display's vsync. Halfway a shown child
 * is resized (a hidden one never is).
 *
 * W05's phases: main minimizes the opener at 0.6 of a shown run and restores it at 0.7
 * (`openerSpellOf` in `src/smoke/childWindow.ts`), and the page marks the spell by
 * `visibilitychange`, counting both windows' frames in it ({@link spellReading}). At
 * {@link MOVE_AT} the opener moves a third canvas, `moved instrument`, into the child. Its view is
 * released by the move, found at the opener's next frame, and made again on a new canvas in the
 * child, drawn in the child's frames (W05 Design note 3; {@link moveReading}).
 *
 * At the end the opener closes the child under R01.T13's rule as R07.T21 amended it
 * ({@link holdChildView}, in `view/windowViews.ts` since W05.T1): its views are dropped at the
 * opener's `close()`, and its `pagehide`, which can come a frame later, finds nothing left to drop
 * (the record says how many of the opener's frames came between; the main process counts any
 * uncaptured GPU error against the run). The opener draws on for {@link CLOSE_TAIL_MS}. Not part
 * of `just test-render`: it needs a display and a real GPU, and its figures are R07's record.
 */

import { PACING_TOLERANCE } from "../lib/vsyncPacing";
import { loadRenderEngine } from "../view/engine/loadEngine";
import { requestAdapterOutcome } from "../view/engine/platform";
import type { GraphicsStatusStore } from "../view/engine/status";
import type { PassTimes, RenderEngine, RenderView, ViewSize } from "../view/engine/types";
import {
  type ChildRelease,
  type HeldView,
  holdChildView,
  type ViewRelease,
  windowViewsOf,
} from "../view/windowViews";
import { type Checks, drawOf, flatSpec, frameOf, fullScreenMesh, triangleMesh } from "./harness";
import { ownBeside, percentile, recordPassTimes } from "./soak";

/** How long the opener draws on after the child closes, ms. */
export const CLOSE_TAIL_MS = 2_000;

/** The child's size after its halfway resize, CSS px. */
export const CHILD_RESIZED = { width: 800, height: 600 } as const;

/** The share of the run at which the opener moves `moved instrument` into the child (W05). */
export const MOVE_AT = 0.8;

/**
 * How long before main's minimize ({@link ChildWindowRates.minimizeAtMs}) a `hidden` still counts
 * as the spell, ms: main's clock starts at the child's creation, a little before the page's, so its
 * minimize can reach the page early.
 */
export const SPELL_SLACK_MS = 500;

/** The share of the frames its own rate gives in the spell that the child must draw there. */
export const SPELL_SHARE = 0.5;

/** The moved instrument's canvas, CSS px: a slot's, in the opener's top right, then the child's. */
export const MOVED_SIZE = { width: 320, height: 240 } as const;

/**
 * What the main process tells the page: the displays' rates, whether the child is offscreen, and
 * the target name its window-open handler allows.
 */
export interface ChildWindowRates {
  /** The child's `window.open` target name (`src/smoke/childWindow.ts`'s `CHILD_FRAME_NAME`). */
  readonly frameName: string;
  /** The opener's display's refresh rate, Hz; 0 when unknown. */
  readonly mainHz: number;
  /** The child's display's refresh rate, Hz; 0 when unknown. */
  readonly childHz: number;
  /** An offscreen child on the opener's display: the harness's proof, paced offscreen. */
  readonly hidden: boolean;
  /**
   * When main minimizes a shown opener, ms from the child's opening (`openerSpellOf` in
   * `src/smoke/childWindow.ts`); `null` in a hidden run, which never minimizes it.
   */
  readonly minimizeAtMs: number | null;
}

/**
 * Whether the child's frames are paced by its own display: its median interval within
 * {@link PACING_TOLERANCE} of that display's period, and the reading of it.
 *
 * @remarks
 * Two displays at one rate cannot tell the child's pacing from the opener's, which the detail
 * says; a hidden child is paced by offscreen rendering, not by a display.
 */
export function childPacing(
  childIntervalsMs: ReadonlyArray<number>,
  openerIntervalsMs: ReadonlyArray<number>,
  rates: ChildWindowRates,
): { readonly pass: boolean; readonly detail: string } {
  const child = percentile(childIntervalsMs, 0.5);
  const opener = percentile(openerIntervalsMs, 0.5);
  const childPeriodMs = rates.childHz > 0 ? 1000 / rates.childHz : Number.NaN;
  const mainPeriodMs = rates.mainHz > 0 ? 1000 / rates.mainHz : Number.NaN;
  const paced = Math.abs(child - childPeriodMs) <= PACING_TOLERANCE * childPeriodMs;
  const figures = `child p50 ${child.toFixed(2)} ms (p95 ${percentile(childIntervalsMs, 0.95).toFixed(2)}, n ${String(childIntervalsMs.length)}) against its display's ${childPeriodMs.toFixed(2)} ms; opener p50 ${opener.toFixed(2)} ms against its display's ${mainPeriodMs.toFixed(2)} ms`;
  if (rates.hidden) {
    return {
      pass: childIntervalsMs.length > 0,
      detail: `${figures}; hidden: offscreen pacing, not a display's`,
    };
  }
  // Apart only where the band about the child's period leaves the opener's period out.
  const apart = Math.abs(childPeriodMs - mainPeriodMs) > PACING_TOLERANCE * childPeriodMs;
  return {
    pass: childIntervalsMs.length > 0 && paced,
    detail: `${figures}; ${apart ? "the displays' rates differ, so the child's own display paces it" : "both displays run at one rate, so this cannot tell the child's display from the opener's"}`,
  };
}

/**
 * Whether the opener's `close()` dropped the child's view, and where the child's `pagehide` came
 * after it, from the opener's frame count at each (`null` where no `pagehide` came).
 *
 * @remarks
 * The view is dropped at the close, so no frame after it draws the closing child, however late
 * the `pagehide`; the frames between are a finding beside the release. A `pagehide` that never
 * came fails it: the `pagehide` is the release of every close the opener does not make.
 */
export function closeRelease(
  releasedBy: ChildRelease | null,
  atClose: number,
  atPagehide: number | null,
): { readonly pass: boolean; readonly detail: string } {
  let reading: { readonly pass: boolean; readonly detail: string };
  switch (releasedBy) {
    case null:
      reading = { pass: false, detail: "the view was never dropped" };
      break;
    case "pagehide":
      reading = {
        pass: false,
        detail: "the child closed before the opener closed it: its pagehide dropped the view",
      };
      break;
    case "close": {
      const after = atPagehide === null ? null : atPagehide - atClose;
      reading =
        after === null
          ? { pass: false, detail: "dropped at the close, but no pagehide reached the opener" }
          : {
              pass: true,
              detail: `at the close; the pagehide came ${after === 0 ? "before the opener's next frame" : `${String(after)} of the opener's frames later`} and dropped nothing`,
            };
      break;
    }
  }
  return reading;
}

/**
 * Whether the opener resizes the child on this frame: once, halfway through the child's
 * `seconds`, and never where the child is hidden.
 *
 * @remarks
 * A hidden child has no size of its own (R01.T13), so its resize is the shown run's; and a hidden
 * run resizes no window, so that it can borrow a display as an offscreen proxy without reaching it.
 */
export function resizeDue(
  hidden: boolean,
  resized: boolean,
  elapsedMs: number,
  seconds: number,
): boolean {
  return !hidden && !resized && elapsedMs >= (seconds * 1000) / 2;
}

/**
 * Whether the child drew at a new size after its resize: some size drawn after the first
 * `before` of `sizes` differs from the last one drawn before it.
 */
export function resizedFrom(sizes: ReadonlyArray<string>, before: number): boolean {
  const last = sizes[before - 1];
  return last !== undefined && sizes.slice(before).some((size) => size !== last);
}

/** Whether the opener moves `moved instrument` into the child on this frame: once, at {@link MOVE_AT}. */
export function moveDue(moved: boolean, elapsedMs: number, seconds: number): boolean {
  return !moved && elapsedMs >= Math.round(seconds * 1000 * MOVE_AT);
}

/**
 * Whether the moved view was released by its move and drew in the child: what dropped the view
 * made in the opener, and the frames in which the child drew the view made again there.
 */
export function moveReading(
  releasedBy: ViewRelease | null,
  framesInChild: number,
): { readonly pass: boolean; readonly detail: string } {
  let reading: { readonly pass: boolean; readonly detail: string };
  switch (releasedBy) {
    case null:
      reading = { pass: false, detail: "never released: the move was not found" };
      break;
    case "move":
      reading =
        framesInChild > 0
          ? {
              pass: true,
              detail: `released by the move, then drawn in ${String(framesInChild)} of the child's frames`,
            }
          : { pass: false, detail: "released by the move, but never drawn in the child" };
      break;
    case "close":
    case "pagehide":
    case "unmount":
      reading = { pass: false, detail: `released by ${releasedBy}, not by the move` };
      break;
  }
  return reading;
}

/**
 * The opener's minimized spell as the page saw it by `visibilitychange`: never, or from its first
 * `hidden`, with its length, ms, to its end or to the reading, and both windows' frames in it (the
 * child's those in which it drew its view).
 */
export type OpenerSpell =
  | { readonly kind: "unseen" }
  | {
      readonly kind: "seen";
      /** Whether the opener was visible again before the reading. */
      readonly ended: boolean;
      readonly ms: number;
      readonly openerFrames: number;
      readonly childFrames: number;
    };

/**
 * Whether a `hidden` `elapsedMs` into the run is the minimized spell's start: not before main's
 * minimize, less {@link SPELL_SLACK_MS}, and never in a hidden run.
 */
export function spellCounts(elapsedMs: number, minimizeAtMs: number | null): boolean {
  return minimizeAtMs !== null && elapsedMs >= minimizeAtMs - SPELL_SLACK_MS;
}

/**
 * Whether the child drew on while the opener was minimized: at least {@link SPELL_SHARE} of the
 * frames its own rate gives in the spell, with the opener's frames beside them. A hidden run has
 * no spell, and one the page never saw, where the window manager ignores the minimize (i3), passes
 * as `not measured` with its reason (Design note 10): another machine's run owes the reading.
 *
 * @param childPeriodMs - The median of the child's frame intervals over the run, ms: its own rate.
 */
export function spellReading(
  spell: OpenerSpell,
  hidden: boolean,
  childPeriodMs: number,
): { readonly pass: boolean; readonly detail: string } {
  if (hidden) {
    return { pass: true, detail: "not measured: a hidden run never minimizes its opener" };
  }
  let reading: { readonly pass: boolean; readonly detail: string };
  switch (spell.kind) {
    case "unseen":
      reading = {
        pass: true,
        detail:
          "not measured: the opener's page never went hidden, as where the window manager ignores the minimize (i3); another machine's run owes the reading",
      };
      break;
    case "seen": {
      const dueFrames = spell.ms / childPeriodMs;
      const figures = `${String(spell.childFrames)} of the child's frames, of the ${dueFrames.toFixed(0)} its own p50 of ${childPeriodMs.toFixed(2)} ms gives, and ${String(spell.openerFrames)} of the opener's in the opener's ${spell.ms.toFixed(0)} ms hidden${spell.ended ? "" : ", never seen visible again"}`;
      const drewOn =
        Number.isFinite(dueFrames) &&
        spell.childFrames > 0 &&
        spell.childFrames >= SPELL_SHARE * dueFrames;
      reading = drewOn
        ? { pass: true, detail: figures }
        : {
            pass: false,
            detail: `the child drew under ${String(SPELL_SHARE * 100)}% of its own rate's frames: ${figures}`,
          };
      break;
    }
  }
  return reading;
}

/**
 * The median and 95th percentile of a pass's spans, µs, its count, and its own time's median where
 * it differs ({@link ownBeside}).
 */
function passFigures(values: ReadonlyArray<number>, ownNs: ReadonlyArray<number>): string {
  return `${(percentile(values, 0.5) / 1000).toFixed(1)} µs (p95 ${(percentile(values, 0.95) / 1000).toFixed(1)}, n ${String(values.length)}${ownBeside(values, ownNs)})`;
}

/** A view's canvas size in device pixels, for a window's inner size. */
function windowSize(target: Window): ViewSize {
  const ratio = target.devicePixelRatio;
  return {
    widthPx: Math.max(1, Math.round(target.innerWidth * ratio)),
    heightPx: Math.max(1, Math.round(target.innerHeight * ratio)),
  };
}

/** The moved instrument's canvas size in device pixels, in `target`. */
function movedSize(target: Window): ViewSize {
  const ratio = target.devicePixelRatio;
  return {
    widthPx: Math.max(1, Math.round(MOVED_SIZE.width * ratio)),
    heightPx: Math.max(1, Math.round(MOVED_SIZE.height * ratio)),
  };
}

/** A canvas filling `target`'s document. */
function fillingCanvas(target: Window): HTMLCanvasElement {
  const doc = target.document;
  doc.body.setAttribute("style", "margin:0;background:#000;overflow:hidden;");
  const canvas = doc.createElement("canvas");
  canvas.setAttribute("style", "position:fixed;inset:0;width:100vw;height:100vh;");
  doc.body.append(canvas);
  return canvas;
}

/** The moved instrument's canvas in `target`'s document, in its top right, over the full one. */
function slotCanvas(target: Window): HTMLCanvasElement {
  const canvas = target.document.createElement("canvas");
  canvas.setAttribute(
    "style",
    `position:fixed;top:0;right:0;width:${String(MOVED_SIZE.width)}px;height:${String(MOVED_SIZE.height)}px;`,
  );
  target.document.body.append(canvas);
  return canvas;
}

/** The post-process each view runs: an exposure scale standing in for R07's tone mapping. */
function makeTone(engine: RenderEngine): ReturnType<RenderEngine["createPostProcess"]> {
  return engine.createPostProcess({
    name: "tone",
    displayName: "T21 TONE",
    uniforms: [{ name: "exposure", type: "f32" }],
    fragmentWgsl: `
struct Draw { exposure : f32 }
@group(1) @binding(0) var<uniform> draw : Draw;
@group(2) @binding(0) var colour : texture_2d<f32>;
@group(2) @binding(1) var colourSampler : sampler;
@fragment fn fragmentMain(@location(0) uv : vec2f) -> @location(0) vec4f {
  let c = textureSample(colour, colourSampler, uv).rgb * draw.exposure;
  return vec4f(c / (1.0 + c), 1.0);
}`,
  });
}

/** W05's two checks, the move's and the minimized opener's. */
const MOVE_CHECK = "W05 the moved view was released at the move and drew in the child";
const SPELL_CHECK = "W05 the child drew on while the opener was minimized";

/**
 * Runs the scene for `seconds` and records its figures as checks.
 *
 * @returns `null`, or the setup error of a run with no adapter, whose W05 checks read
 *   `not measured` with that reason.
 */
export async function runChildWindow(
  status: GraphicsStatusStore,
  checks: Checks,
  seconds: number,
  rates: ChildWindowRates,
): Promise<string | null> {
  const outcome = await requestAdapterOutcome(navigator.gpu);
  if (outcome.kind !== "adapter") {
    const reason = `no adapter: ${outcome.kind}`;
    checks.check(MOVE_CHECK, true, `not measured: ${reason}`);
    checks.check(SPELL_CHECK, true, `not measured: ${reason}`);
    return reason;
  }
  document.body.setAttribute("style", "margin:0;background:#000;overflow:hidden;");
  const engine: RenderEngine = await loadRenderEngine(outcome, status);
  const times = new Map<string, number[]>();
  const ownTimes = new Map<string, number[]>();
  const stopTimes = engine.onPassTimes((frame: PassTimes) => {
    recordPassTimes(frame, times, ownTimes);
  });
  let losses = 0;
  const stopFaults = engine.onFault((fault) => {
    if (fault.kind === "device-lost") {
      losses += 1;
    }
  });
  const material = engine.createMaterial(flatSpec("t21 marker"));
  const background = engine.createMaterial(flatSpec("t21 background"));
  const full = fullScreenMesh(engine, "t21 full", -3);
  const tone = makeTone(engine);
  const markers = new Map<number, ReturnType<RenderEngine["createMesh"]>>();
  const markerFor = (aspect: number): ReturnType<RenderEngine["createMesh"]> => {
    const key = Math.round(aspect * 1000);
    const known = markers.get(key);
    if (known !== undefined) {
      return known;
    }
    const mesh = triangleMesh(engine, `t21 marker ${String(key)}`, [
      -0.8 * aspect,
      0.2,
      -0.2 * aspect,
      0.2,
      -0.8 * aspect,
      0.8,
    ]);
    markers.set(key, mesh);
    return mesh;
  };
  const draw = (view: RenderView, name: string, size: ViewSize, nowMs: number): void => {
    view.resize(size);
    const aspect = size.widthPx / size.heightPx;
    const shade = 0.5 + 0.5 * Math.sin(nowMs / 1000);
    view.render(
      frameOf(
        name,
        [
          drawOf(full, background, [0.02, 0.02, 0.05 * shade, 1]),
          drawOf(markerFor(aspect), material, [0, 1, 0, 1]),
        ],
        aspect,
        [{ postProcess: tone, uniforms: { exposure: new Float32Array([1]) } }],
      ),
    );
  };

  const cockpit = engine.createView(fillingCanvas(window), "cockpit");
  // The third canvas, in the opener until its move, held under the release rule there.
  const openerViews = windowViewsOf(window);
  const movedCanvas = slotCanvas(window);
  const movedHeld: HeldView = openerViews.hold(
    engine.createView(movedCanvas, "moved instrument"),
    movedCanvas,
  );
  const child = window.open("", rates.frameName, `popup,width=640,height=480`);
  checks.check(
    "T21 the child window opened",
    child !== null,
    child === null
      ? "window.open gave no window"
      : `a same-origin child, ${child.innerWidth} × ${child.innerHeight} CSS px`,
  );
  if (child === null) {
    openerViews.closing();
    cockpit.dispose();
    engine.dispose();
    return null;
  }
  const childView = holdChildView(
    child,
    engine.createView(fillingCanvas(child), "child instrument"),
  );
  // The moved view, made again in the child once the move is found.
  const childViews = windowViewsOf(child);
  let movedInChild: HeldView | null = null;
  // The opener's frames counted, so that the pagehide is placed against the close.
  const frames: { drawn: number; atClose: number; atPagehide: number | null } = {
    drawn: 0,
    atClose: 0,
    atPagehide: null,
  };
  child.addEventListener("pagehide", () => {
    frames.atPagehide ??= frames.drawn;
    // A canvas moved into the child but not yet found goes with it.
    openerViews.releaseIn(child.document, "pagehide");
  });

  // The opener's minimized spell, as its page sees it: from its first `hidden` to its `visible`.
  const spell: {
    startMs: number | null;
    endMs: number | null;
    openerFrames: number;
    childFrames: number;
  } = { startMs: null, endMs: null, openerFrames: 0, childFrames: 0 };
  const inSpell = (): boolean => spell.startMs !== null && spell.endMs === null;
  const start = performance.now();
  const onVisibility = (): void => {
    const nowMs = performance.now();
    if (
      document.visibilityState === "hidden" &&
      spell.startMs === null &&
      spellCounts(nowMs - start, rates.minimizeAtMs)
    ) {
      spell.startMs = nowMs;
    } else if (document.visibilityState === "visible" && inSpell()) {
      spell.endMs = nowMs;
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  // The child's own frames: its intervals timed, its views drawn in them, as a popout's are.
  const childIntervals: number[] = [];
  const childSizes: string[] = [];
  let movedFramesInChild = 0;
  let childLast: number | null = null;
  let childOpen = true;
  const childTick = (nowMs: number): void => {
    if (!childOpen) {
      return;
    }
    if (childLast !== null) {
      childIntervals.push(nowMs - childLast);
    }
    childLast = nowMs;
    const view = childView.view();
    if (view !== null) {
      const size = windowSize(child);
      const text = `${String(size.widthPx)} × ${String(size.heightPx)}`;
      if (childSizes.at(-1) !== text) {
        childSizes.push(text);
      }
      draw(view, "child instrument", size, nowMs);
      if (inSpell()) {
        spell.childFrames += 1;
      }
    }
    const moved = movedInChild?.view() ?? null;
    if (moved !== null) {
      draw(moved, "moved instrument", movedSize(child), nowMs);
      movedFramesInChild += 1;
    }
    child.requestAnimationFrame(childTick);
  };
  child.requestAnimationFrame(childTick);

  const openerIntervals: number[] = [];
  let last: number | null = null;
  let resized = false;
  let movedAt = false;
  /** The child's sizes, as drawn, before its resize was asked for. */
  let sizesBeforeResize = 0;
  let closedAtMs: number | null = null;
  let framesAfterClose = 0;
  await new Promise<void>((resolve) => {
    const tick = (nowMs: number): void => {
      if (last !== null) {
        openerIntervals.push(nowMs - last);
      }
      last = nowMs;
      frames.drawn += 1;
      if (inSpell()) {
        spell.openerFrames += 1;
      }
      draw(cockpit, "cockpit", windowSize(window), nowMs);
      // A moved canvas found by its document, as the dock's surface finds one (W05 Design note
      // 3): its view released by the move, and made again on a new canvas in the child, which
      // takes the old one's place as the surface's does.
      if (movedHeld.releasedBy() === null && movedCanvas.ownerDocument !== document) {
        movedHeld.release("move");
        const canvas = slotCanvas(child);
        movedCanvas.remove();
        movedInChild = childViews.hold(engine.createView(canvas, "moved instrument"), canvas);
      }
      const moving = movedHeld.view();
      if (moving !== null) {
        draw(moving, "moved instrument", movedSize(window), nowMs);
      }
      const elapsedMs = nowMs - start;
      if (resizeDue(rates.hidden, resized, elapsedMs, seconds)) {
        resized = true;
        sizesBeforeResize = childSizes.length;
        child.resizeTo(CHILD_RESIZED.width, CHILD_RESIZED.height);
      }
      if (closedAtMs === null && moveDue(movedAt, elapsedMs, seconds)) {
        movedAt = true;
        // Adopted with its context, as Dockview moves a panel's content; found at the next frame.
        child.document.body.append(movedCanvas);
      }
      if (closedAtMs === null && elapsedMs >= seconds * 1000) {
        closedAtMs = nowMs;
        childOpen = false;
        frames.atClose = frames.drawn;
        // Every view in the child dropped before the close, its moved one with its own, and the
        // moved canvas's first view where its move is not yet found.
        openerViews.releaseIn(child.document, "close");
        childViews.closing();
        childView.close();
      } else if (closedAtMs !== null) {
        framesAfterClose += 1;
      }
      if (closedAtMs !== null && nowMs - closedAtMs >= CLOSE_TAIL_MS) {
        resolve();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  document.removeEventListener("visibilitychange", onVisibility);
  stopTimes();
  stopFaults();
  const snapshot = status.getSnapshot();
  const release = closeRelease(childView.releasedBy(), frames.atClose, frames.atPagehide);
  checks.check("T21 the child's view was dropped at its close", release.pass, release.detail);
  const pacing = childPacing(childIntervals, openerIntervals, rates);
  checks.check("T21 the child is paced by its own display", pacing.pass, pacing.detail);
  const cockpitTimes = times.get("cockpit") ?? [];
  const childTimes = times.get("child instrument") ?? [];
  checks.check(
    "T21 frame times beside the main view's",
    openerIntervals.length > 0 && cockpitTimes.length > 0 && childTimes.length > 0,
    `opener frame p50 ${percentile(openerIntervals, 0.5).toFixed(2)} ms, p95 ${percentile(openerIntervals, 0.95).toFixed(2)} ms; GPU: cockpit ${passFigures(cockpitTimes, ownTimes.get("cockpit") ?? [])}, child instrument ${passFigures(childTimes, ownTimes.get("child instrument") ?? [])}, their post-processes ${passFigures(times.get("cockpit tone") ?? [], ownTimes.get("cockpit tone") ?? [])} and ${passFigures(times.get("child instrument tone") ?? [], ownTimes.get("child instrument tone") ?? [])}; timer ${snapshot.timer}`,
  );
  checks.check(
    "T21 the child followed its resize",
    rates.hidden || resizedFrom(childSizes, sizesBeforeResize),
    `child canvas ${childSizes.join(" → ")} device px${rates.hidden ? "; hidden: not resized, since an offscreen child has no size of its own (R01.T13); its resize is the shown run's" : ""}`,
  );
  checks.check(
    "T21 the opener drew on after the child closed",
    framesAfterClose > 0 && losses === 0,
    `${String(framesAfterClose)} frames in ${String(CLOSE_TAIL_MS)} ms after the close; device losses ${String(losses)}, fault ${JSON.stringify(snapshot.fault)}`,
  );
  const move = moveReading(movedHeld.releasedBy(), movedFramesInChild);
  checks.check(MOVE_CHECK, move.pass, move.detail);
  const minimized = spellReading(
    spell.startMs === null
      ? { kind: "unseen" }
      : {
          kind: "seen",
          ended: spell.endMs !== null,
          ms: (spell.endMs ?? performance.now()) - spell.startMs,
          openerFrames: spell.openerFrames,
          childFrames: spell.childFrames,
        },
    rates.hidden,
    percentile(childIntervals, 0.5),
  );
  checks.check(SPELL_CHECK, minimized.pass, minimized.detail);
  openerViews.closing();
  openerViews.dispose();
  childViews.dispose();
  cockpit.dispose();
  engine.dispose();
  return null;
}
