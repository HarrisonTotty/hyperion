import { describe, expect, it } from "vitest";

import {
  clampOntoDisplays,
  type DisplayArea,
  minimumWindowDip,
  parseSavedWindowBounds,
  openingBox,
  type SavedWindowBounds,
} from "./windowBounds";

/** A 1920 × 1080 primary with a 32 DIP panel at its top, and a 2560 × 1440 display to its right. */
const PRIMARY: DisplayArea = { id: 1, workArea: { x: 0, y: 32, width: 1920, height: 1048 } };
const RIGHT: DisplayArea = { id: 2, workArea: { x: 1920, y: 0, width: 2560, height: 1440 } };
const BOTH = [PRIMARY, RIGHT];

describe("putting a box back on a connected display", () => {
  it("keeps a box on its display while that display is connected", () => {
    const box = { x: 2100, y: 200, width: 1600, height: 900 };

    expect(clampOntoDisplays(box, RIGHT.id, BOTH, PRIMARY.id)).toEqual(box);
    // Recorded on the right display yet lying over the primary: back onto its own.
    expect(
      clampOntoDisplays({ x: 100, y: 100, width: 1600, height: 900 }, RIGHT.id, BOTH, PRIMARY.id),
    ).toEqual({ x: 1920, y: 100, width: 1600, height: 900 });
  });

  it("moves a box whose display is gone onto the one it overlaps most", () => {
    // Its display, 3, is gone; most of it lies on the right display.
    const box = { x: 1700, y: 400, width: 1200, height: 800 };

    expect(clampOntoDisplays(box, 3, BOTH, PRIMARY.id)).toEqual({
      x: 1920,
      y: 400,
      width: 1200,
      height: 800,
    });
  });

  it("centres a box that overlaps no display in the primary's work area", () => {
    const box = { x: 9000, y: 9000, width: 1200, height: 800 };

    expect(clampOntoDisplays(box, 3, BOTH, PRIMARY.id)).toEqual({
      x: 360,
      y: 156,
      width: 1200,
      height: 800,
    });
  });

  it("caps the size at the work area and moves the box the least distance inside", () => {
    // Taller than the primary's work area, and past its left and top edges.
    const box = { x: -200, y: 0, width: 1800, height: 1200 };

    expect(clampOntoDisplays(box, PRIMARY.id, BOTH, PRIMARY.id)).toEqual({
      x: 0,
      y: 32,
      width: 1800,
      height: 1048,
    });
    // Past the right display's bottom-right corner by 100 DIP each way.
    expect(
      clampOntoDisplays({ x: 3000, y: 740, width: 1580, height: 800 }, RIGHT.id, BOTH, PRIMARY.id),
    ).toEqual({ x: 2900, y: 640, width: 1580, height: 800 });
  });

  it("opens at 1600 × 900 centred on the primary display with no record", () => {
    expect(openingBox(null, BOTH, PRIMARY.id)).toEqual({
      x: 160,
      y: 106,
      width: 1600,
      height: 900,
    });
  });

  it("opens a record at its box, put back on a connected display", () => {
    const saved: SavedWindowBounds = {
      normal: { x: 1000, y: 200, width: 1600, height: 900 },
      maximized: true,
      fullScreen: false,
      displayId: RIGHT.id,
    };

    // The right display is gone; the box overlaps the primary.
    expect(openingBox(saved, [PRIMARY], PRIMARY.id)).toEqual({
      x: 320,
      y: 180,
      width: 1600,
      height: 900,
    });
  });
});

describe("the console floor", () => {
  it("adds the frame and the menu bar to the floor", () => {
    expect(minimumWindowDip(16, { width: 0, height: 0 })).toEqual({ width: 1280, height: 720 });
    // A Linux window's menu bar, 25 DIP, and a 2 DIP border either side.
    expect(minimumWindowDip(16, { width: 4, height: 29 })).toEqual({ width: 1284, height: 749 });
    // A larger interface scale's root font size (W03).
    expect(minimumWindowDip(20, { width: 0, height: 28 })).toEqual({ width: 1600, height: 928 });
  });
});

describe("the main window's record", () => {
  const record = {
    normal: { x: 10, y: 20, width: 1600, height: 900 },
    maximized: false,
    fullScreen: true,
    displayId: 2_779_098_405,
  };

  it("reads a well-formed record, its display's ID past 2^53 as Linux's EDID IDs can be", () => {
    const linux = { ...record, displayId: 19_501 * 2 ** 40 + 0x4c_2d_00 };

    expect([parseSavedWindowBounds(record), parseSavedWindowBounds(linux)]).toEqual([
      record,
      linux,
    ]);
  });

  it("reads a malformed record as none", () => {
    for (const broken of [
      undefined,
      null,
      "1600x900",
      [record],
      { ...record, normal: null },
      { ...record, normal: { x: 10, y: 20, width: 0, height: 900 } },
      { ...record, normal: { x: Number.NaN, y: 20, width: 1600, height: 900 } },
      { ...record, normal: { x: "10", y: 20, width: 1600, height: 900 } },
      { ...record, maximized: "no" },
      { ...record, fullScreen: undefined },
      { ...record, displayId: 1.5 },
      { normal: record.normal },
    ]) {
      expect(parseSavedWindowBounds(broken)).toBeNull();
    }
  });
});
