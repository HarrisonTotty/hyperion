/**
 * A window's display, from main (plan W05, Design note 6): the display holding most of a box, as a
 * GPU panel's pacing reads it, which the renderer can't, since panel code reaches no global and a
 * popout has no preload.
 *
 * @remarks
 * Pure. The box comes in through W03's box parser (`parseScreenBox`), and main matches it with
 * `screen.getDisplayMatching`.
 */

import type { DisplayReading, ScreenBox } from "../../preload/api";

/** Electron's `Display`, as much of it as a reading takes. */
export interface DisplayLike {
  readonly label: string;
  /** Hz; 0 where Chromium does not know it. */
  readonly displayFrequency: number;
  readonly scaleFactor: number;
}

/** Electron's `Rectangle` of a box, DIP: its top-left corner and its size. */
export interface BoxRectangle {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The reading of `display`: its label, its rate where it reports one, and its scale. */
export function displayReadingOf(display: DisplayLike): DisplayReading {
  return {
    label: display.label,
    refreshHz: display.displayFrequency > 0 ? display.displayFrequency : null,
    scaleFactor: display.scaleFactor,
  };
}

/**
 * The farthest a matched box's corner stands from the desktop's origin, DIP: 2^30, past any desktop
 * and short of the 32-bit integers Electron's `Rectangle` holds, which a box such as `left: -3e9`
 * overflowed, wrapping to the far side and matching the far display rather than the nearest.
 */
export const MAX_MATCHED_COORD_DIP = 2 ** 30;

/** `value` held within `low` and `high`. */
function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}

/**
 * `box` as Electron's `Rectangle`, for `screen.getDisplayMatching`: in whole DIP, as
 * `windowBounds.ts` rounds a box, its corner held within {@link MAX_MATCHED_COORD_DIP} of the origin
 * and its size at least 1 DIP.
 */
export function rectangleOf(box: ScreenBox): BoxRectangle {
  return {
    x: clamp(Math.round(box.left), -MAX_MATCHED_COORD_DIP, MAX_MATCHED_COORD_DIP),
    y: clamp(Math.round(box.top), -MAX_MATCHED_COORD_DIP, MAX_MATCHED_COORD_DIP),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
  };
}
