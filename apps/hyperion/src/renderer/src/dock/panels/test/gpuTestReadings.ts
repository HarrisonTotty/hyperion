/**
 * `GPU TEST`'s readings (plan W05, Design note 9): its frame intervals' median and 95th percentile
 * against the interval its draws are due at on its display under the launch's frame pacing, paced
 * or not within R07.T21's tolerance, its window's measured period, its canvas, and its GPU time a
 * draw.
 *
 * @remarks
 * Pure but for the keeper, which the panel's draw and the engine's pass times feed outside React,
 * and which the panel publishes twice a second.
 */

import {
  PACING_TOLERANCE,
  VSYNC_SEEN_FRAMES,
  VSYNC_WINDOW_FRAMES,
  vsyncsPerDraw,
} from "../../../lib/vsyncPacing";
import type { FramePacingName } from "../../../../../preload/api";
import { passUnionNs } from "../../../view/engine/passSpans";
import type { PassTimes, ViewSize } from "../../../view/engine/types";
import type { GpuFrame } from "../gpu/GpuSurface";

/** `GPU TEST`'s design rate, Hz: R07.T21's scene's, its view's pacer's. */
export const GPU_TEST_RATE_HZ = 60;

/**
 * A view's pacing: none before {@link VSYNC_SEEN_FRAMES} intervals, without its display's rate, or
 * under `rate` without its window's measured period; else its intervals' median and 95th
 * percentile, its display's period, the interval its draws are due at, and whether it is paced.
 */
export type PacingReading =
  | { readonly kind: "none" }
  | {
      readonly kind: "reading";
      readonly medianMs: number;
      readonly p95Ms: number;
      readonly displayPeriodMs: number;
      /**
       * The interval a view at {@link GPU_TEST_RATE_HZ} draws at on that display, ms: one period
       * under `display`, which draws it in every animation frame; under `rate`, a whole number of
       * its periods ({@link vsyncsPerDraw}), one at 60 Hz, two at 120 Hz.
       */
      readonly dueMs: number;
      /**
       * Whether the median stands within {@link PACING_TOLERANCE} of {@link dueMs}, and under
       * `rate` its window's measured period within it of the display's too: a window paced by
       * another display's rate draws at the due interval all the same.
       */
      readonly paced: boolean;
    };

/** `sorted`'s `share` percentile, nearest rank: `sorted` ascending and not empty. */
function percentileOf(sorted: ReadonlyArray<number>, share: number): number {
  return sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)] ?? Number.NaN;
}

/** Whether `ms` stands within {@link PACING_TOLERANCE} of `dueMs`. */
function within(ms: number, dueMs: number): boolean {
  return Math.abs(ms - dueMs) <= PACING_TOLERANCE * dueMs;
}

/**
 * The pacing of a view at {@link GPU_TEST_RATE_HZ} drawn as `readings` say, on a display at
 * `displayHz`, under the launch's `framePacing` (the dock's, `DockGpu.framePacing`).
 *
 * @param readings - Its intervals, oldest first, a zero or a non-finite one left out; and its
 *   window's period, as its view's pacer measures it.
 * @param displayHz - Its display's refresh rate, `null` where main reads none.
 */
export function pacingOf(
  readings: Pick<GpuTestReadings, "intervalsMs" | "windowPeriodMs">,
  displayHz: number | null,
  framePacing: FramePacingName,
): PacingReading {
  const seen = readings.intervalsMs.filter((ms) => Number.isFinite(ms) && ms > 0);
  const { windowPeriodMs } = readings;
  if (
    displayHz === null ||
    !(displayHz > 0) ||
    seen.length < VSYNC_SEEN_FRAMES ||
    (framePacing === "rate" && windowPeriodMs === null)
  ) {
    return { kind: "none" };
  }
  const sorted = seen.toSorted((a, b) => a - b);
  const medianMs = percentileOf(sorted, 0.5);
  const displayPeriodMs = 1000 / displayHz;
  let dueMs: number;
  let paced: boolean;
  switch (framePacing) {
    case "display":
      dueMs = displayPeriodMs;
      paced = within(medianMs, dueMs);
      break;
    case "rate":
      dueMs = vsyncsPerDraw(GPU_TEST_RATE_HZ, displayPeriodMs) * displayPeriodMs;
      paced =
        within(medianMs, dueMs) &&
        windowPeriodMs !== null &&
        within(windowPeriodMs, displayPeriodMs);
      break;
  }
  return {
    kind: "reading",
    medianMs,
    p95Ms: percentileOf(sorted, 0.95),
    displayPeriodMs,
    dueMs,
    paced,
  };
}

/** What `GPU TEST` reads out of its draws and its pass times, as published. */
export interface GpuTestReadings {
  /** The last {@link VSYNC_WINDOW_FRAMES} intervals between its view's draws, oldest first, ms. */
  readonly intervalsMs: ReadonlyArray<number>;
  /**
   * Its window's vsync period as its view's pacer measures it, ms; `null` until its view has drawn
   * {@link VSYNC_SEEN_FRAMES} intervals, before which the pacer takes a 60 Hz display's.
   */
  readonly windowPeriodMs: number | null;
  /** The device px its view's last draw drew, `null` before one. */
  readonly canvasPx: ViewSize | null;
  /** The median of its view's recent draws' GPU time, ms; `null` with no timed draw. */
  readonly gpuTimeMs: number | null;
  /**
   * Whether the readings above have stopped: no draw in the last two publishes (1 s, twice their
   * period: the guide's Data states), or a show with no draw published since.
   */
  readonly stale: boolean;
}

/** The readings before any draw. */
export const NO_READINGS: GpuTestReadings = {
  intervalsMs: [],
  windowPeriodMs: null,
  canvasPx: null,
  gpuTimeMs: null,
  stale: false,
};

/** The timed resolves the GPU time's median is taken over. */
const GPU_TIMES_KEPT = 30;

/** The publishes with no draw after which the readings are stale. */
const QUIET_PUBLISHES = 2;

/**
 * Keeps `GPU TEST`'s draws and GPU times for its readings, for its views, named `viewName`.
 *
 * @remarks
 * The frames stop while the panel is hidden, so the first interval after a show spans the hidden
 * spell, which {@link GpuTestKeeper.resume} leaves out. A view's readings are its window's, so
 * {@link GpuTestKeeper.restart}, at each change of the view's standing, drops them all.
 */
export class GpuTestKeeper {
  readonly #viewName: string;
  readonly #intervalsMs: number[] = [];
  readonly #gpuTimesMs: number[] = [];
  #lastDrawMs: number | null = null;
  /** The intervals drawn since the view's start, for {@link GpuTestReadings.windowPeriodMs}. */
  #drawnIntervals = 0;
  #windowPeriodMs: number | null = null;
  #canvasPx: ViewSize | null = null;
  #drewSincePublish = false;
  #quietPublishes = 0;

  constructor(viewName: string) {
    this.#viewName = viewName;
  }

  /** Notes a draw at `frame`. */
  drew(frame: GpuFrame): void {
    if (this.#lastDrawMs !== null) {
      this.#intervalsMs.push(frame.nowMs - this.#lastDrawMs);
      if (this.#intervalsMs.length > VSYNC_WINDOW_FRAMES) {
        this.#intervalsMs.shift();
      }
      this.#drawnIntervals += 1;
    }
    this.#lastDrawMs = frame.nowMs;
    this.#windowPeriodMs = frame.periodMs;
    this.#canvasPx = frame.sizePx;
    this.#drewSincePublish = true;
  }

  /** At a show: leaves out the next draw's interval, the readings stale until a draw's publish. */
  resume(): void {
    this.#lastDrawMs = null;
    this.#drewSincePublish = false;
    this.#quietPublishes = QUIET_PUBLISHES;
  }

  /** At a change of the view's standing, a release, a new view or a refusal: drops every reading. */
  restart(): void {
    this.#intervalsMs.length = 0;
    this.#gpuTimesMs.length = 0;
    this.#lastDrawMs = null;
    this.#drawnIntervals = 0;
    this.#windowPeriodMs = null;
    this.#canvasPx = null;
    this.#drewSincePublish = false;
    this.#quietPublishes = 0;
  }

  /**
   * Notes a resolve's pass times: the time in which any of the view's own passes ran, its tone
   * pass's among them, which overlap on Metal ({@link passUnionNs}).
   */
  passTimes(times: PassTimes): void {
    const own = times.passes.filter(
      (pass) => pass.label === this.#viewName || pass.label.startsWith(`${this.#viewName} `),
    );
    const ns = passUnionNs(own);
    if (ns > 0) {
      this.#gpuTimesMs.push(ns / 1e6);
      if (this.#gpuTimesMs.length > GPU_TIMES_KEPT) {
        this.#gpuTimesMs.shift();
      }
    }
  }

  /** The readings as they stand. */
  readings(): GpuTestReadings {
    const gpuTimes = this.#gpuTimesMs.toSorted((a, b) => a - b);
    return {
      intervalsMs: [...this.#intervalsMs],
      windowPeriodMs: this.#drawnIntervals >= VSYNC_SEEN_FRAMES ? this.#windowPeriodMs : null,
      canvasPx: this.#canvasPx,
      gpuTimeMs: gpuTimes.length === 0 ? null : percentileOf(gpuTimes, 0.5),
      stale: this.#quietPublishes >= QUIET_PUBLISHES,
    };
  }

  /** The readings at a publish, which counts towards their staleness. */
  publish(): GpuTestReadings {
    this.#quietPublishes = this.#drewSincePublish ? 0 : this.#quietPublishes + 1;
    this.#drewSincePublish = false;
    return this.readings();
  }
}
