/**
 * The tear-out in main (plan W03, Design note 12): where a tab or a group dragged to where nothing
 * took it was let go, from the cursor's place on the desktop.
 *
 * @remarks
 * The renderer sees a drag end with `dropEffect` `"none"` and asks; main reads
 * `screen.getCursorScreenPoint()`, DIP, which Linux gives on X11 alone (Wayland has no global
 * cursor, and `just client` forces X11 there). A cursor within a shown, unminimized HYPERION
 * window's bounds is `inside`: the drop was cancelled there, over a tab strip or the development
 * console, and nothing opens. Anywhere else the popout's box is the cursor less the grab offset, at
 * the dragged item's size, put by {@link clampOntoDisplays} on the display nearest the cursor.
 * Pure: Electron's windows, cursor and display are handed in.
 */

import type { RestoredBox, ScreenBox, TearOutAnswer, TearOutRequest } from "../preload/api";
import { clampOntoDisplays, type DipRect, type DisplayArea } from "./windowBounds";

/** A point on the desktop in DIP, as Electron's `Point`. */
export interface DipPoint {
  readonly x: number;
  readonly y: number;
}

/** A HYPERION window as the tear-out reads it: a `BrowserWindow`'s frame bounds and its state. */
export interface TearOutWindow {
  getBounds(): DipRect;
  isVisible(): boolean;
  isMinimized(): boolean;
}

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The finite numbers `value` holds under `first` and `second`, or `null`. */
function finitePair(
  value: unknown,
  first: string,
  second: string,
): readonly [number, number] | null {
  if (!isRecord(value)) {
    return null;
  }
  const a = value[first];
  const b = value[second];
  return typeof a === "number" && Number.isFinite(a) && typeof b === "number" && Number.isFinite(b)
    ? [a, b]
    : null;
}

/**
 * A tear-out request from `unknown`: its size positive and finite, its grab offset finite, else
 * `null`.
 */
export function parseTearOutRequest(value: unknown): TearOutRequest | null {
  if (!isRecord(value)) {
    return null;
  }
  const size = finitePair(value["sizePx"], "width", "height");
  const grab = finitePair(value["grabPx"], "x", "y");
  if (size === null || grab === null || size[0] <= 0 || size[1] <= 0) {
    return null;
  }
  return { sizePx: { width: size[0], height: size[1] }, grabPx: { x: grab[0], y: grab[1] } };
}

/** Whether `point` stands within `bounds`, its right and bottom edges left out. */
function within(point: DipPoint, bounds: DipRect): boolean {
  return (
    point.x >= bounds.x &&
    point.x < bounds.x + bounds.width &&
    point.y >= bounds.y &&
    point.y < bounds.y + bounds.height
  );
}

/** `value` held within `low` and `high`. */
function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/**
 * Where a drag nothing took ended (Design note 12): `inside` for a cursor within any of `windows`
 * that is shown and not minimized, else `outside` at the box under the cursor.
 *
 * @remarks
 * The box takes the request's size and stands with the cursor at the grab offset from its top left,
 * the offset held within the box so that the box is under the cursor, then clamped onto
 * `display`'s work area, capped at its size. Bounds know no stacking order, so a drop on another
 * application above a HYPERION window counts as inside (plan W03, Risks).
 *
 * @param cursor - `screen.getCursorScreenPoint()`, DIP.
 * @param windows - Every HYPERION window: the main window, the popouts and the console.
 * @param display - The display nearest the cursor (`screen.getDisplayNearestPoint`).
 */
export function tearOutAnswer(
  cursor: DipPoint,
  windows: ReadonlyArray<TearOutWindow>,
  display: DisplayArea,
  request: TearOutRequest,
): TearOutAnswer {
  if (
    windows.some(
      (window) => window.isVisible() && !window.isMinimized() && within(cursor, window.getBounds()),
    )
  ) {
    return { kind: "inside" };
  }
  const { width, height } = request.sizePx;
  const grabX = clamp(request.grabPx.x, 0, width);
  const grabY = clamp(request.grabPx.y, 0, height);
  const placed = clampOntoDisplays(
    { x: cursor.x - grabX, y: cursor.y - grabY, width, height },
    display.id,
    [display],
    display.id,
  );
  const box: ScreenBox = {
    left: placed.x,
    top: placed.y,
    width: placed.width,
    height: placed.height,
  };
  return { kind: "outside", box };
}

/** Whether two boxes share any area. */
function overlaps(a: DipRect, b: DipRect): boolean {
  return (
    Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) &&
    Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y)
  );
}

/**
 * Where a closed popout's box stands now (plan W03, Design note 13): `connected` where it overlaps
 * a connected display's work area, the box put by {@link clampOntoDisplays} on the display it
 * overlaps most; else `gone`, so that the panel stays in the main window.
 *
 * @param box - The popout's box as its panel was hidden: its frame's top left and its content's
 *   size, DIP, as `parseScreenBox` read it.
 * @param displays - Every connected display, `screen.getAllDisplays()`'s IDs and work areas.
 */
export function restoredBoxAnswer(
  box: ScreenBox,
  displays: ReadonlyArray<DisplayArea>,
): RestoredBox {
  const rect: DipRect = { x: box.left, y: box.top, width: box.width, height: box.height };
  const [first] = displays;
  if (first === undefined || !displays.some((display) => overlaps(rect, display.workArea))) {
    return { kind: "gone" };
  }
  // The display it overlaps most takes it; the primary is never reached, the box overlapping one.
  const placed = clampOntoDisplays(rect, null, displays, first.id);
  return {
    kind: "connected",
    box: { left: placed.x, top: placed.y, width: placed.width, height: placed.height },
  };
}
