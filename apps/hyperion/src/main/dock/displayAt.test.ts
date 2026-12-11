import { describe, expect, it } from "vitest";

import { displayReadingOf, MAX_MATCHED_COORD_DIP, rectangleOf } from "./displayAt";

describe("a window's display, from main (plan W05, Design note 6)", () => {
  it("reads the display's label, rate and scale", () => {
    expect(
      displayReadingOf({ label: "Built-in Retina Display", displayFrequency: 120, scaleFactor: 2 }),
    ).toEqual({ label: "Built-in Retina Display", refreshHz: 120, scaleFactor: 2 });
  });

  it("gives no rate for a display that reports 0 Hz", () => {
    expect(
      displayReadingOf({ label: "", displayFrequency: 0, scaleFactor: 1 }).refreshHz,
    ).toBeNull();
  });

  it("rounds a box to whole DIP and holds it within Electron's rectangle", () => {
    expect([
      rectangleOf({ left: -3e9, top: 3e9, width: 640.4, height: 479.6 }),
      rectangleOf({ left: 10.5, top: -0.6, width: 0.2, height: 0.6 }),
    ]).toEqual([
      { x: -MAX_MATCHED_COORD_DIP, y: MAX_MATCHED_COORD_DIP, width: 640, height: 480 },
      { x: 11, y: -1, width: 1, height: 1 },
    ]);
  });

  it("matches a box as Electron's rectangle", () => {
    expect(rectangleOf({ left: -1200, top: 40, width: 640, height: 480 })).toEqual({
      x: -1200,
      y: 40,
      width: 640,
      height: 480,
    });
  });
});
