/**
 * Which group of a popout holds its window's top-right corner, where the popout's status line
 * stands (plan W03, Design note 17).
 */

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";

import { popoutWindowOf } from "./popouts";

/** How far apart two edges may be, CSS px, and still meet: Dockview's sizes are fractional. */
const EDGE_TOLERANCE_PX = 1;

/**
 * The group whose header holds the top-right corner of the space `groups` fill: of the groups whose
 * right edges meet the rightmost, the topmost.
 *
 * @remarks
 * Read from the groups' boxes, so it holds at whatever size the window is laid out. A lone group
 * holds it whatever its box; groups not yet laid out, all at one place, give the first. `null` for
 * no groups.
 */
export function cornerGroupOf(
  groups: ReadonlyArray<DockviewGroupPanel>,
): DockviewGroupPanel | null {
  const boxes = groups.map((group) => ({ group, box: group.element.getBoundingClientRect() }));
  const right = Math.max(...boxes.map(({ box }) => box.right));
  let corner: (typeof boxes)[number] | null = null;
  for (const entry of boxes) {
    if (
      entry.box.right >= right - EDGE_TOLERANCE_PX &&
      (corner === null || entry.box.top < corner.box.top - EDGE_TOLERANCE_PX)
    ) {
      corner = entry;
    }
  }
  return corner?.group ?? null;
}

/**
 * Whether `group` stands in a popout and holds its window's top-right corner, among the groups of
 * the same window: in the main grid, never.
 */
export function holdsPopoutCorner(api: DockviewApi, group: DockviewGroupPanel): boolean {
  const own = popoutWindowOf(group);
  if (own === null) {
    return false;
  }
  return cornerGroupOf(api.groups.filter((each) => popoutWindowOf(each) === own)) === group;
}
