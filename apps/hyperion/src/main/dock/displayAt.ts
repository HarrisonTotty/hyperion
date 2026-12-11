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

/** `box` as Electron's `Rectangle`, for `screen.getDisplayMatching`. */
export function rectangleOf(box: ScreenBox): BoxRectangle {
  return { x: box.left, y: box.top, width: box.width, height: box.height };
}
