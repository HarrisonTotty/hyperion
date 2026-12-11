import { describe, expect, it } from "vitest";

import { capToWorkArea, INTERFACE_SCALES, steppedScale } from "./interfaceScale";

describe("the interface scale's steps (plan W03, Design note 14)", () => {
  it("steps through 80, 90, 100, 110, 125 and 150%", () => {
    const up: number[] = [0.8];
    for (let step = 0; step < 5; step += 1) {
      up.push(steppedScale(INTERFACE_SCALES[step] ?? 1, 1));
    }
    const down: number[] = [1.5];
    for (let step = 5; step > 0; step -= 1) {
      down.push(steppedScale(INTERFACE_SCALES[step] ?? 1, -1));
    }

    expect([up, down]).toEqual([
      [0.8, 0.9, 1, 1.1, 1.25, 1.5],
      [1.5, 1.25, 1.1, 1, 0.9, 0.8],
    ]);
  });

  it("holds at either end", () => {
    expect([steppedScale(1.5, 1), steppedScale(0.8, -1)]).toEqual([1.5, 0.8]);
  });
});

describe("the main window's floor at a scale", () => {
  it("caps a floor at its display's work area", () => {
    // 80 × 45 rem at 150%, 1920 × 1080 DIP, on a laptop's 1440 × 860 work area, and on a 4K one's.
    expect([
      capToWorkArea({ width: 1920, height: 1080 }, { width: 1440, height: 860 }),
      capToWorkArea({ width: 1920, height: 1080 }, { width: 3840, height: 2110 }),
    ]).toEqual([
      { width: 1440, height: 860 },
      { width: 1920, height: 1080 },
    ]);
  });
});
