import { describe, expect, it } from "vitest";

import type { PassTimes } from "../../../view/engine/types";
import { GpuTestKeeper, pacingOf } from "./gpuTestReadings";

/** `n` intervals at `ms` each. */
const at = (ms: number, n = 40): number[] => Array.from({ length: n }, () => ms);

describe("GPU TEST's pacing", () => {
  it("is paced within 3% of its display's period", () => {
    const period = 1000 / 60;
    // The 95th percentile by nearest rank, the 38th of 40: among the four slow draws.
    const within = pacingOf([...at(period * 1.029, 36), ...at(period * 1.5, 4)], 60);
    const beyond = pacingOf(at(period * 1.031), 60);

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

  it("is paced at every second period of a 120 Hz display, where its 60 Hz draws fall", () => {
    const reading = pacingOf(at(1000 / 60), 120);

    expect(reading.kind === "reading" && [reading.dueMs, reading.paced]).toEqual([1000 / 60, true]);
  });

  it("has no reading before 30 intervals, or with no rate", () => {
    expect([
      pacingOf(at(1000 / 60, 29), 60),
      pacingOf(at(1000 / 60), null),
      pacingOf(at(1000 / 60), 0),
      pacingOf([...at(1000 / 60, 29), 0, Number.NaN], 60),
    ]).toEqual([{ kind: "none" }, { kind: "none" }, { kind: "none" }, { kind: "none" }]);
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
