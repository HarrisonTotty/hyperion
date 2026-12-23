import { describe, expect, it } from "vitest";

import type { PassTimes } from "../../../view/engine/types";
import { GpuTestKeeper, pacingOf } from "./gpuTestReadings";

/** `n` intervals at `ms` each. */
const at = (ms: number, n = 40): number[] => Array.from({ length: n }, () => ms);

/** A window at `hz`: its period, ms. */
const periodAt = (hz: number): number => 1000 / hz;

/** Readings of `intervalsMs` in a window measured at `windowHz`. */
const drawnAt = (intervalsMs: number[], windowHz: number) => ({
  intervalsMs,
  windowPeriodMs: periodAt(windowHz),
});

/** Whether a reading is paced, and the interval it was due at. */
const verdict = (reading: ReturnType<typeof pacingOf>): [number, boolean] | "none" =>
  reading.kind === "none" ? "none" : [reading.dueMs, reading.paced];

describe("GPU TEST's pacing", () => {
  it("is paced within 3% of its display's period", () => {
    const period = periodAt(60);
    // The 95th percentile by nearest rank, the 38th of 40: among the four slow draws.
    const within = pacingOf(
      drawnAt([...at(period * 1.029, 36), ...at(period * 1.5, 4)], 60),
      60,
      "display",
    );
    const beyond = pacingOf(drawnAt(at(period * 1.031), 60), 60, "display");

    expect([within, beyond.kind === "reading" && beyond.paced]).toEqual([
      {
        kind: "reading",
        medianMs: period * 1.029,
        p95Ms: period * 1.5,
        displayPeriodMs: period,
        dueMs: period,
        paced: true,
      },
      false,
    ]);
  });

  it("is due at each period of a 60 or a 120 Hz display under display pacing, which draws every frame", () => {
    expect([
      verdict(pacingOf(drawnAt(at(periodAt(60)), 60), 60, "display")),
      verdict(pacingOf(drawnAt(at(periodAt(120)), 120), 120, "display")),
    ]).toEqual([
      [periodAt(60), true],
      [periodAt(120), true],
    ]);
  });

  it("is not paced under display pacing where its window keeps another display's rate", () => {
    expect([
      verdict(pacingOf(drawnAt(at(periodAt(60)), 60), 120, "display")),
      verdict(pacingOf(drawnAt(at(periodAt(120)), 120), 60, "display")),
    ]).toEqual([
      [periodAt(120), false],
      [periodAt(60), false],
    ]);
  });

  it("is not paced under display pacing where its window's period is another display's, though its median is due", () => {
    // A window at 120 Hz dropping every second frame draws every 16.67 ms on a 60 Hz display.
    expect(verdict(pacingOf(drawnAt(at(periodAt(60)), 120), 60, "display"))).toEqual([
      periodAt(60),
      false,
    ]);
  });

  it("is due at every period of a 60 Hz display and every second of a 120 Hz one under rate pacing", () => {
    expect([
      verdict(pacingOf(drawnAt(at(periodAt(60)), 60), 60, "rate")),
      verdict(pacingOf(drawnAt(at(periodAt(60)), 120), 120, "rate")),
    ]).toEqual([
      [periodAt(60), true],
      [periodAt(60), true],
    ]);
  });

  it("is not paced under rate pacing where its window's period is another display's", () => {
    // Its 60 Hz draws fall at the due interval all the same: only its window's period tells.
    expect([
      verdict(pacingOf(drawnAt(at(periodAt(60)), 60), 120, "rate")),
      verdict(pacingOf(drawnAt(at(periodAt(60)), 120), 60, "rate")),
    ]).toEqual([
      [periodAt(60), false],
      [periodAt(60), false],
    ]);
  });

  it("has no reading before 30 intervals, with no rate, or before its window's period", () => {
    expect([
      pacingOf(drawnAt(at(periodAt(60), 29), 60), 60, "display"),
      pacingOf(drawnAt(at(periodAt(60)), 60), null, "display"),
      pacingOf(drawnAt(at(periodAt(60)), 60), 0, "display"),
      pacingOf(drawnAt([...at(periodAt(60), 29), 0, Number.NaN], 60), 60, "display"),
      pacingOf({ intervalsMs: at(periodAt(60)), windowPeriodMs: null }, 60, "display"),
      pacingOf({ intervalsMs: at(periodAt(60)), windowPeriodMs: null }, 60, "rate"),
    ]).toEqual([
      { kind: "none" },
      { kind: "none" },
      { kind: "none" },
      { kind: "none" },
      { kind: "none" },
      { kind: "none" },
    ]);
  });
});

/** A frame at `nowMs`. */
function frameAt(nowMs: number): {
  readonly nowMs: number;
  readonly periodMs: number;
  readonly sizePx: { readonly widthPx: number; readonly heightPx: number };
} {
  return { nowMs, periodMs: 16.6, sizePx: { widthPx: 640, heightPx: 400 } };
}

/** A pass under `label` from `beginNs` to `endNs`. */
function pass(label: string, beginNs: number, endNs: number): PassTimes["passes"][number] {
  return { label, ns: endNs - beginNs, beginNs, endNs, bracketed: false };
}

/** `keeper`'s draws at `count` frames 16 ms apart from `fromMs`; the time of the last. */
function drawn(keeper: GpuTestKeeper, fromMs: number, count: number): number {
  for (let n = 0; n < count; n += 1) {
    keeper.drew(frameAt(fromMs + 16 * n));
  }
  return fromMs + 16 * (count - 1);
}

describe("GPU TEST's keeper", () => {
  it("leaves out the interval a show starts, and drops every reading at a new view", () => {
    const keeper = new GpuTestKeeper("gpu-test");
    keeper.drew(frameAt(0));
    keeper.drew(frameAt(16));
    keeper.resume();
    keeper.drew(frameAt(5000));
    keeper.drew(frameAt(5017));
    keeper.passTimes({ frame: 1, timer: "full", passes: [pass("gpu-test", 0, 100_000)] });
    const shown = keeper.readings().intervalsMs;
    keeper.restart();

    expect([shown, keeper.readings()]).toEqual([
      [16, 17],
      { intervalsMs: [], windowPeriodMs: null, canvasPx: null, gpuTimeMs: null, stale: false },
    ]);
  });

  it("reads its window's period once its view has drawn 30 intervals", () => {
    const keeper = new GpuTestKeeper("gpu-test");
    const lastMs = drawn(keeper, 0, 30);
    const before = keeper.readings().windowPeriodMs;
    keeper.drew(frameAt(lastMs + 16));

    expect([before, keeper.readings().windowPeriodMs]).toEqual([null, 16.6]);
  });

  it("goes stale after two publishes with no draw, and at a show until a draw is published", () => {
    const keeper = new GpuTestKeeper("gpu-test");
    drawn(keeper, 0, 3);
    const drawing = keeper.publish().stale;
    const once = keeper.publish().stale;
    const twice = keeper.publish().stale;
    keeper.drew(frameAt(2000));
    const again = keeper.publish().stale;
    keeper.resume();
    const shown = keeper.readings().stale;
    keeper.drew(frameAt(9000));

    expect([drawing, once, twice, again, shown, keeper.publish().stale]).toEqual([
      false,
      false,
      true,
      false,
      true,
      false,
    ]);
  });

  it("times its own view's passes as their union, its post-process's among them, and no other copy's", () => {
    const keeper = new GpuTestKeeper("gpu-test");
    for (const frame of [1, 2, 3]) {
      // The tone pass stamped from before the scene's pass ends, as on Metal: 50 µs past its end.
      const sceneNs = 200_000 * frame;
      keeper.passTimes({
        frame,
        timer: "full",
        passes: [
          pass("gpu-test", 0, sceneNs),
          pass("gpu-test tone", sceneNs - 20_000, sceneNs + 50_000),
          pass("gpu-test:2", 0, 9_000_000),
        ],
      });
    }

    expect(keeper.readings().gpuTimeMs).toBeCloseTo(0.45, 9);
  });
});
