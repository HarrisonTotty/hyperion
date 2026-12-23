import { describe, expect, it } from "vitest";

import type { TearOutRequest } from "../preload/api";
import {
  parseTearOutRequest,
  restoredBoxAnswer,
  tearOutAnswer,
  type TearOutWindow,
} from "./tearOut";
import type { DipRect, DisplayArea } from "./windowBounds";

/** A window at `bounds`, shown and not minimized unless told. */
function windowAt(
  bounds: DipRect,
  state: { readonly visible?: boolean; readonly minimized?: boolean } = {},
): TearOutWindow {
  return {
    getBounds: () => bounds,
    isVisible: () => state.visible ?? true,
    isMinimized: () => state.minimized ?? false,
  };
}

/** A 1920 × 1080 display whose work area leaves out a 40 DIP bar at the top. */
const DISPLAY: DisplayArea = { id: 7, workArea: { x: 0, y: 40, width: 1920, height: 1040 } };

/** The main window, and a popout on the right of the display. */
const WINDOWS = [
  windowAt({ x: 100, y: 100, width: 1200, height: 800 }),
  windowAt({ x: 1400, y: 200, width: 400, height: 300 }),
];

const REQUEST: TearOutRequest = { sizePx: { width: 300, height: 200 }, grabPx: { x: 40, y: 12 } };

describe("the tear-out in main", () => {
  it("answers inside for a cursor in any HYPERION window", () => {
    expect([
      tearOutAnswer({ x: 500, y: 500 }, WINDOWS, DISPLAY, REQUEST),
      tearOutAnswer({ x: 1500, y: 250 }, WINDOWS, DISPLAY, REQUEST),
    ]).toEqual([{ kind: "inside" }, { kind: "inside" }]);
  });

  it("looks past a hidden or minimized window", () => {
    const bounds = { x: 100, y: 100, width: 1200, height: 800 };
    const windows = [windowAt(bounds, { visible: false }), windowAt(bounds, { minimized: true })];
    expect(tearOutAnswer({ x: 500, y: 500 }, windows, DISPLAY, REQUEST).kind).toBe("outside");
  });

  it("puts the box under the cursor at the grab offset", () => {
    expect(tearOutAnswer({ x: 1350, y: 700 }, WINDOWS, DISPLAY, REQUEST)).toEqual({
      kind: "outside",
      box: { left: 1310, top: 688, width: 300, height: 200 },
    });
  });

  it("holds the grab offset within the box", () => {
    const request = { ...REQUEST, grabPx: { x: -50, y: 900 } };
    expect(tearOutAnswer({ x: 1000, y: 950 }, WINDOWS, DISPLAY, request)).toEqual({
      kind: "outside",
      box: { left: 1000, top: 750, width: 300, height: 200 },
    });
  });

  it("clamps the box to the cursor's display's work area", () => {
    const wide = { sizePx: { width: 2500, height: 600 }, grabPx: { x: 10, y: 10 } };
    expect([
      tearOutAnswer({ x: 1910, y: 45 }, WINDOWS, DISPLAY, REQUEST),
      tearOutAnswer({ x: 1900, y: 1000 }, WINDOWS, DISPLAY, wide),
    ]).toEqual([
      { kind: "outside", box: { left: 1620, top: 40, width: 300, height: 200 } },
      { kind: "outside", box: { left: 0, top: 480, width: 1920, height: 600 } },
    ]);
  });

  it("refuses a size that is not positive and finite", () => {
    const sizes: ReadonlyArray<unknown> = [
      { width: 0, height: 200 },
      { width: 300, height: -1 },
      { width: Number.NaN, height: 200 },
      { width: 300, height: Number.POSITIVE_INFINITY },
      { width: "300", height: 200 },
      null,
    ];
    expect([
      sizes.map((sizePx) => parseTearOutRequest({ sizePx, grabPx: { x: 0, y: 0 } })),
      parseTearOutRequest(REQUEST),
    ]).toEqual([sizes.map(() => null), REQUEST]);
  });

  it("refuses a grab offset that is not finite, and anything not a request", () => {
    expect([
      parseTearOutRequest({ ...REQUEST, grabPx: { x: Number.NaN, y: 0 } }),
      parseTearOutRequest({ ...REQUEST, grabPx: [0, 0] }),
      parseTearOutRequest("tear"),
      parseTearOutRequest([REQUEST]),
    ]).toEqual([null, null, null, null]);
  });
});

describe("a closed popout's box (plan W03, W03.T8)", () => {
  /** {@link DISPLAY}, and a 1280 × 800 display to its right with a 40 DIP bar at the bottom. */
  const DISPLAYS: ReadonlyArray<DisplayArea> = [
    DISPLAY,
    { id: 8, workArea: { x: 1920, y: 0, width: 1280, height: 760 } },
  ];

  it("answers connected and clamped for a box on a display", () => {
    expect([
      // On the primary as it was.
      restoredBoxAnswer({ left: 200, top: 100, width: 640, height: 480 }, DISPLAYS),
      // Mostly on the right one, below its work area's bottom: moved up onto it.
      restoredBoxAnswer({ left: 2000, top: 500, width: 640, height: 480 }, DISPLAYS),
    ]).toEqual([
      { kind: "connected", box: { left: 200, top: 100, width: 640, height: 480 } },
      { kind: "connected", box: { left: 2000, top: 280, width: 640, height: 480 } },
    ]);
  });

  it("answers gone for a box on no display", () => {
    expect([
      // Where a third display, now disconnected, stood.
      restoredBoxAnswer({ left: 3400, top: 100, width: 640, height: 480 }, DISPLAYS),
      restoredBoxAnswer({ left: 200, top: 100, width: 640, height: 480 }, []),
    ]).toEqual([{ kind: "gone" }, { kind: "gone" }]);
  });
});
