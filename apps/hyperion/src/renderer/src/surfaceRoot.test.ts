import { describe, expect, it } from "vitest";

import type { PerfApi, SpikeApi, Surface } from "../../preload/api";
import { surfaceRoot } from "./surfaceRoot";
import { TEST_SPIKE_LAUNCH } from "./test/stubHyperionApi";

/** A function of the launch's API that choosing the root never calls. */
function unused(): Promise<never> {
  return Promise.reject(new Error("choosing the root calls none of the launch's functions"));
}

const PERF: PerfApi = {
  config: unused,
  describe: unused,
  warmUpSample: unused,
  beginRepetition: unused,
  endRepetition: unused,
  finish: unused,
};

const SPIKE: SpikeApi = {
  launch: TEST_SPIKE_LAUNCH,
  startTrace: unused,
  cycleTrace: unused,
  stopTrace: unused,
  sampleMemory: unused,
  writeResults: unused,
  writePart: unused,
  writeCapture: unused,
  end: unused,
};

const SURFACES: readonly Surface[] = ["main", "dev-console"];

describe("the renderer's root", () => {
  it("puts a perf run, then a spike, before either surface", () => {
    expect(
      SURFACES.map((surface) => [
        surfaceRoot({ surface, perf: PERF, spike: SPIKE }),
        surfaceRoot({ surface, spike: SPIKE }),
      ]),
    ).toEqual(
      SURFACES.map(() => [
        { kind: "perf", perf: PERF },
        { kind: "spike", spike: SPIKE },
      ]),
    );
  });

  it("roots main at MainWindow and anything else at App", () => {
    expect(surfaceRoot({ surface: "main" })).toEqual({ kind: "main-window" });
    expect(surfaceRoot({ surface: "dev-console" })).toEqual({ kind: "app" });
  });
});
