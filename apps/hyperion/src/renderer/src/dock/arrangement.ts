/**
 * Whether two layouts are one arrangement (plan W02, Design note 7): what the station title reads
 * `CUSTOM` at the first difference from.
 */

import type { SerializedDockview } from "dockview-react";

type GridNode = SerializedDockview["grid"]["root"];

/** How far a split's share may move, as a fraction of its branch, and still be the same: a point. */
const SHARE_TOLERANCE = 0.01;

/** The node's children, or `null` for a group. */
function childrenOf(node: GridNode): ReadonlyArray<GridNode> | null {
  return Array.isArray(node.data) ? node.data : null;
}

/** The group's panels in their tab order, or `null` for a branch. */
function viewsOf(node: GridNode): ReadonlyArray<string> | null {
  return Array.isArray(node.data) ? null : node.data.views;
}

/**
 * Each child's share of its branch; equal shares where the branch has no size, as a dock laid out
 * at no size reads.
 */
function sharesOf(children: ReadonlyArray<GridNode>): ReadonlyArray<number> {
  const sizes = children.map((child) => child.size ?? 0);
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return sizes.map((size) => (total > 0 ? size / total : 1 / sizes.length));
}

function sameViews(a: ReadonlyArray<string> | null, b: ReadonlyArray<string> | null): boolean {
  return a !== null && b !== null && a.length === b.length && a.every((id, i) => id === b[i]);
}

function sameNode(a: GridNode, b: GridNode): boolean {
  const aChildren = childrenOf(a);
  const bChildren = childrenOf(b);
  if (aChildren === null || bChildren === null) {
    return aChildren === null && bChildren === null && sameViews(viewsOf(a), viewsOf(b));
  }
  if (aChildren.length !== bChildren.length) {
    return false;
  }
  const aShares = sharesOf(aChildren);
  const bShares = sharesOf(bChildren);
  return aChildren.every((child, i) => {
    const other = bChildren[i];
    const share = aShares[i];
    const otherShare = bShares[i];
    return (
      other !== undefined &&
      share !== undefined &&
      otherShare !== undefined &&
      Math.abs(share - otherShare) <= SHARE_TOLERANCE &&
      sameNode(child, other)
    );
  });
}

/**
 * Whether two layouts' main grids are one arrangement: the same panels in the same groups, in the
 * same tab order, under the same splits, each split's share within a percentage point.
 *
 * @remarks
 * It ignores the tab shown (Decision 4), the group IDs, the active group and the grid's size, so
 * that switching a tab or resizing the window leaves the station title. W06 adds the popouts.
 */
export function sameArrangement(a: SerializedDockview, b: SerializedDockview): boolean {
  return a.grid.orientation === b.grid.orientation && sameNode(a.grid.root, b.grid.root);
}
