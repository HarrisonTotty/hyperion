/**
 * The interface scale in main (plan W03, Design note 14; Decision 9): its six steps, the step
 * View's Zoom In and Zoom Out take, and the main window's floor at a scale, capped at its
 * display's work area.
 *
 * @remarks
 * Pure, importing nothing that carries a value but the floor's own module, so that the preload
 * takes {@link isInterfaceScale} from it too. The renderer sets the scale as the root font size of
 * every dock document (`dock/interfaceScale.ts`); main steps it, saves it and sets the floor.
 */

import type { InterfaceScale } from "../preload/api";
import { DEFAULT_ROOT_FONT_PX, type DipSize, minimumWindowDip } from "./windowBounds";

/** The interface scale's steps, smallest first: 80, 90, 100, 110, 125 and 150%. */
export const INTERFACE_SCALES: ReadonlyArray<InterfaceScale> = [0.8, 0.9, 1, 1.1, 1.25, 1.5];

/** Whether `value` is one of the six {@link INTERFACE_SCALES}. */
export function isInterfaceScale(value: unknown): value is InterfaceScale {
  return INTERFACE_SCALES.some((scale) => scale === value);
}

/**
 * The scale `step` steps from `scale`: the next for Zoom In (`1`), the previous for Zoom Out
 * (`-1`), held at either end, where the step is `scale` itself.
 */
export function steppedScale(scale: InterfaceScale, step: 1 | -1): InterfaceScale {
  const at = INTERFACE_SCALES.indexOf(scale);
  return INTERFACE_SCALES[at + step] ?? scale;
}

/**
 * `size` no larger than `workArea`, either way: the floor where the console floor in rem passes the
 * display, as at 125% and 150% on a laptop, where the guide's "Layout" lets a window stand below
 * the floor.
 */
export function capToWorkArea(size: DipSize, workArea: DipSize): DipSize {
  return {
    width: Math.min(size.width, Math.max(0, workArea.width)),
    height: Math.min(size.height, Math.max(0, workArea.height)),
  };
}

/**
 * The main window's floor at `scale`: the console floor at its root font size with `frame`, the
 * window's outer size less its content's, capped at `workArea`, its display's.
 */
export function scaledFloorDip(scale: InterfaceScale, frame: DipSize, workArea: DipSize): DipSize {
  return capToWorkArea(minimumWindowDip(DEFAULT_ROOT_FONT_PX * scale, frame), workArea);
}
