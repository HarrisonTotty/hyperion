import type { IDockviewPanel } from "dockview-react";

/**
 * The focusable element Dockview keeps a panel rendered `"always"`'s content in, over its group and
 * beside the grid (`dock/groupFocus.ts`), which a click in content with no focusable element of
 * its own gives the focus.
 */
export function renderOverlayOf(panel: IDockviewPanel): HTMLElement {
  const overlay = panel.view.content.element.parentElement;
  if (overlay === null || !overlay.classList.contains("dv-render-overlay")) {
    throw new Error(`${panel.id} is rendered "always", its content in Dockview's overlay`);
  }
  return overlay;
}
