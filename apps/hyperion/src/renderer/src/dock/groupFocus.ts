/**
 * Where a dock group's nodes stand, for the keys and drags that ask which group holds the focus or
 * a pointer (plan W07, Design note 3; the validation of stack 3).
 *
 * @remarks
 * A group's tabs, header and content stand in its element, but for a panel rendered `"always"`, as
 * every GPU panel is (`gpu/panelRenderer.ts`): Dockview keeps that panel's content in a focusable
 * `div.dv-render-overlay` placed over its group, beside the grid, inside no group's element, and a
 * click in content with no focusable element of its own gives that div the focus.
 */

import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";

/** The class of the element Dockview keeps a panel rendered `"always"`'s content in. */
const RENDER_OVERLAY = "dv-render-overlay";

/** Whether `node` stands in `panel`'s content, the render overlay Dockview keeps it in included. */
export function contentHolds(panel: IDockviewPanel, node: Node): boolean {
  const content = panel.view.content.element;
  const overlay = content.parentElement;
  return (
    content.contains(node) ||
    (overlay !== null && overlay.classList.contains(RENDER_OVERLAY) && overlay.contains(node))
  );
}

/** Whether `node` stands in `group`: in its element, or in the content of one of its panels. */
export function groupHolds(group: DockviewGroupPanel, node: Node): boolean {
  return group.element.contains(node) || group.panels.some((panel) => contentHolds(panel, node));
}

/**
 * The group holding `document`'s focus, in its tab strip, its header or its content, or none where
 * no group of `document` holds it.
 */
export function focusedGroupIn(
  api: Pick<DockviewApi, "groups">,
  document: Document,
): DockviewGroupPanel | undefined {
  const focused = document.activeElement;
  if (focused === null) {
    return undefined;
  }
  return api.groups.find(
    (group) => group.element.ownerDocument === document && groupHolds(group, focused),
  );
}
