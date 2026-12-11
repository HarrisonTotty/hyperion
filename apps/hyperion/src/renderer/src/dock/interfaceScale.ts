/**
 * The interface scale in the renderer (plan W03, Design note 14; Decision 9): the root font size of
 * every dock document, the main window's and each popout's, 16 px at 100%.
 *
 * @remarks
 * Main reads the scale from `settings.json`, steps it from View's items and saves it; the main
 * surface awaits it before its first render ({@link savedInterfaceScale}), and the dock sets each
 * change it is sent ({@link setInterfaceScale}). A root font size leaves the viewport alone, so no
 * `resize` fires: a panel hears the change through its host, which watches its own document root's
 * inline style (W02's Design note 4). Chromium's zoom stays at 100% in every window, so the
 * device-pixel ratio stays the display's. The development console is no dock document, and stays
 * at 100%.
 */

import type { DockApi, InterfaceScale } from "../../../preload/api";
import { addDockDocumentSetup } from "./dockDocuments";

/** The root font size at 100%, CSS's `medium`, px. */
const ROOT_FONT_PX_AT_ONE = 16;

/** The root font size at `scale`, px: 16 px times the scale. */
export function rootFontSizePx(scale: InterfaceScale): number {
  return ROOT_FONT_PX_AT_ONE * scale;
}

/** The end of the dock document setup that holds the scale set last, or `null` before the first. */
let holding: (() => void) | null = null;

/**
 * Sets the root font size of `scale` on every open dock document's root, and on each that opens
 * after, until the next call.
 *
 * @remarks
 * The setup of the scale before it ends with no change, so that no document's rem falls back
 * between the two.
 */
export function setInterfaceScale(scale: InterfaceScale): void {
  const fontSize = `${String(rootFontSizePx(scale))}px`;
  const before = holding;
  holding = addDockDocumentSetup((document) => {
    document.documentElement.style.fontSize = fontSize;
    return () => undefined;
  });
  before?.();
}

/**
 * The scale main read, for the main surface's first render: 100% where there is no bridge, or main
 * refuses the call or can't answer it, which is logged.
 */
export async function savedInterfaceScale(
  dock: Pick<DockApi, "interfaceScale"> | undefined,
): Promise<InterfaceScale> {
  if (dock === undefined) {
    return 1;
  }
  try {
    return await dock.interfaceScale();
  } catch (error: unknown) {
    console.warn("dock: main gave no interface scale, so the page stands at 100%", error);
    return 1;
  }
}
