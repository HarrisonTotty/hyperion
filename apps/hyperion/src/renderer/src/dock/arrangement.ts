/**
 * Whether two layouts are one arrangement (plan W02, Design note 7; plan W06, Design note 8): what
 * the station title reads `CUSTOM` at the first difference from.
 */

import type {
  DockviewBranchJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPopoutJson,
} from "../../../preload/api";

type GridNode = DockviewNodeJson;

/** How far a split's share may move, as a fraction of its branch, and still be the same: a point. */
const SHARE_TOLERANCE = 0.01;

/** The node's children, or `null` for a group. */
function childrenOf(node: GridNode): ReadonlyArray<GridNode> | null {
  return node.type === "branch" ? node.data : null;
}

/** The group's panels in their tab order, or `null` for a branch. */
function viewsOf(node: GridNode): ReadonlyArray<string> | null {
  return node.type === "leaf" ? node.data.views : null;
}

/**
 * Each child's share of its branch; equal shares where the branch has no size, as a dock laid out
 * at no size reads.
 */
function sharesOf(children: ReadonlyArray<GridNode>): ReadonlyArray<number> {
  const sizes = children.map((child) => child.size);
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

/** A popout's groups as a branch: its window's grid, or its one group as a grid of one. */
function popoutRoot(popout: DockviewPopoutJson): DockviewBranchJson {
  return "grid" in popout
    ? popout.grid.root
    : { type: "branch", data: [{ type: "leaf", data: popout.data, size: 0 }], size: 0 };
}

/**
 * Whether two popouts hold one arrangement: the same groups and tabs under the same splits, laid
 * out the same way where both split. Neither box counts, since it follows the displays and the
 * clamp, nor the group each came from.
 */
function samePopout(a: DockviewPopoutJson, b: DockviewPopoutJson): boolean {
  const orientationsAgree =
    !("grid" in a) || !("grid" in b) || a.grid.orientation === b.grid.orientation;
  return orientationsAgree && sameNode(popoutRoot(a), popoutRoot(b));
}

/** Whether two lists of popouts are one arrangement, each of `a`'s matched by one of `b`'s. */
function samePopouts(
  a: ReadonlyArray<DockviewPopoutJson>,
  b: ReadonlyArray<DockviewPopoutJson>,
): boolean {
  if (a.length !== b.length) {
    return false;
  }
  // Matched whatever their order: Dockview lists each popout as its window opens, on staggered
  // timers, a late one last. A panel stands in one window, so a popout matches one at most, and
  // the first match is the only one.
  const unmatched = [...b];
  return a.every((popout) => {
    const at = unmatched.findIndex((other) => samePopout(popout, other));
    if (at < 0) {
      return false;
    }
    unmatched.splice(at, 1);
    return true;
  });
}

/**
 * Whether two layouts are one arrangement: in the main grid and in each popout window, the same
 * panels in the same groups, in the same tab order, under the same splits, each split's share
 * within a percentage point.
 *
 * @remarks
 * It ignores the tab shown (Decision 4), the group IDs, the active group, the grid's size and a
 * popout's box, so that switching a tab, resizing the window or a popout moving onto another
 * display leaves the station title (plan W06, Design note 8). A group moved into a popout, or a
 * split moved within one, is a new arrangement.
 */
export function sameArrangement(a: DockviewLayoutJson, b: DockviewLayoutJson): boolean {
  return (
    a.grid.orientation === b.grid.orientation &&
    sameNode(a.grid.root, b.grid.root) &&
    samePopouts(a.popoutGroups ?? [], b.popoutGroups ?? [])
  );
}
