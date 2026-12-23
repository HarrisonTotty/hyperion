/**
 * The keyboard's resize (plan W07, Design notes 6 and 12): which edge Ctrl+Shift with an arrow moves
 * in W02's kept grid, the two sizes either side of it, and the words of its outcome.
 *
 * @remarks
 * Pure, over the kept form of a window's grid (`savedDockview.ts`): Dockview's sashes are a private
 * structure, and no public API names the views between them, so the edge is read from the grid the
 * dock keeps. Each branch lays its children out across its orientation, the root's the grid's, and
 * each child branch the other way; a node's `size` is its length across its parent's orientation.
 * A hidden node, such as the group a popped-out group leaves in the main grid, takes no part.
 */

import type {
  DockviewBranchJson,
  DockviewGridJson,
  DockviewLayoutJson,
  DockviewNodeJson,
} from "../../../preload/api";
import type { ResizeDirection } from "./dockCommands";

/** How far one press moves an edge, rem at its group's document's rem (Design note 6). */
export const RESIZE_STEP_REM = 2;

/** The length an edge's move changes: a width for ← and →, a height for ↑ and ↓. */
export type ResizeAxis = "width" | "height";

/** A grid's orientation, as the kept form names it. */
type Orientation = DockviewGridJson["orientation"];

/** The length `direction` changes. */
export function axisOf(direction: ResizeDirection): ResizeAxis {
  let axis: ResizeAxis;
  switch (direction) {
    case "left":
    case "right":
      axis = "width";
      break;
    case "up":
    case "down":
      axis = "height";
      break;
  }
  return axis;
}

/** The orientation of a split whose children's lengths are `axis`. */
function orientationAcross(axis: ResizeAxis): Orientation {
  return axis === "width" ? "HORIZONTAL" : "VERTICAL";
}

function orthogonal(orientation: Orientation): Orientation {
  return orientation === "HORIZONTAL" ? "VERTICAL" : "HORIZONTAL";
}

/** Whether `direction` moves an edge toward the end of its split: → and ↓. */
function forward(direction: ResizeDirection): boolean {
  return direction === "right" || direction === "down";
}

function shown(node: DockviewNodeJson): boolean {
  return node.visible !== false;
}

/** A branch on the way to a group, its orientation, and the child of it the way goes through. */
interface Step {
  readonly branch: DockviewBranchJson;
  readonly orientation: Orientation;
  readonly index: number;
}

/** The branches from the root down to the group `group`'s leaf, or `null` where none holds it. */
function pathTo(
  branch: DockviewBranchJson,
  orientation: Orientation,
  group: string,
): ReadonlyArray<Step> | null {
  for (const [index, child] of branch.data.entries()) {
    const step: Step = { branch, orientation, index };
    if (child.type === "leaf") {
      if (child.data.id === group) {
        return [step];
      }
    } else {
      const below = pathTo(child, orthogonal(orientation), group);
      if (below !== null) {
        return [step, ...below];
      }
    }
  }
  return null;
}

/**
 * The least length `axis` the node can take: a group's own minimum; a branch across `axis` its
 * shown children's together; a branch the other way its widest child's.
 */
function minimumOf(
  node: DockviewNodeJson,
  orientation: Orientation,
  axis: ResizeAxis,
  minimumPx: (group: string, axis: ResizeAxis) => number,
): number {
  if (node.type === "leaf") {
    return minimumPx(node.data.id, axis);
  }
  const children = node.data
    .filter(shown)
    .map((child) => minimumOf(child, orthogonal(orientation), axis, minimumPx));
  return orientation === orientationAcross(axis)
    ? children.reduce((sum, each) => sum + each, 0)
    : Math.max(0, ...children);
}

/** The group a node is sized through: itself, or a shown group standing directly in it. */
function sizedThrough(node: DockviewNodeJson): string | null {
  if (node.type === "leaf") {
    return node.data.id;
  }
  const leaf = node.data.find(
    (child): child is Extract<DockviewNodeJson, { type: "leaf" }> =>
      child.type === "leaf" && shown(child),
  );
  return leaf?.data.id ?? null;
}

/** The group's nearest split across an axis, the child of it holding the group, and its neighbours. */
interface Split {
  readonly orientation: Orientation;
  readonly item: DockviewNodeJson;
  /** The nearest shown child after the item, if any. */
  readonly ahead: DockviewNodeJson | undefined;
  /** The nearest shown child before the item, if any. */
  readonly behind: DockviewNodeJson | undefined;
  /** How many of its children are shown, the item among them. */
  readonly shownCount: number;
}

/**
 * The group's nearest split across `axis` in `grid` where it has a shown neighbour, or `null` where
 * it stands in none: a group of a row stands in no split across its height, and a split whose other
 * children are all hidden, such as the group a popped-out group leaves, is passed over for the one
 * around it.
 */
function splitOf(grid: DockviewGridJson, group: string, axis: ResizeAxis): Split | null {
  const path = pathTo(grid.root, grid.orientation, group);
  const step = path?.findLast(
    (each) =>
      each.orientation === orientationAcross(axis) &&
      each.branch.data.some((child, index) => index !== each.index && shown(child)),
  );
  const item = step?.branch.data[step.index];
  if (step === undefined || item === undefined) {
    return null;
  }
  const children = step.branch.data;
  return {
    orientation: step.orientation,
    item,
    ahead: children.slice(step.index + 1).find(shown),
    behind: children.slice(0, step.index).findLast(shown),
    shownCount: children.filter(shown).length,
  };
}

/** The neighbour across the edge `direction` moves: toward the arrow, else behind it. */
function neighbourOf(split: Split, direction: ResizeDirection): DockviewNodeJson | undefined {
  const toward = forward(direction) ? split.ahead : split.behind;
  return toward ?? (forward(direction) ? split.behind : split.ahead);
}

/**
 * Whether the group `group` stands in a split across `axis` in `grid` with a shown neighbour: an
 * edge a resize could move, at its limit, out of reach, or not.
 */
export function splitAcross(grid: DockviewGridJson, group: string, axis: ResizeAxis): boolean {
  return splitOf(grid, group, axis) !== null;
}

/**
 * Whether the chord can move the edge `direction` moves for the group `group`: its neighbour has a
 * group standing directly in it, or the split holds the two alone.
 *
 * @remarks
 * A neighbour that is a branch of branches alone can't be sized: no group's `setSize` reaches its
 * length. The focused group's own call is then the step, which Dockview gives to the split's last
 * views first (`Splitview.relayout`), so in a split of three or more it would move another edge.
 */
export function edgeInReach(
  grid: DockviewGridJson,
  group: string,
  direction: ResizeDirection,
): boolean {
  const split = splitOf(grid, group, axisOf(direction));
  const neighbour = split === null ? undefined : neighbourOf(split, direction);
  return (
    split !== null &&
    neighbour !== undefined &&
    (sizedThrough(neighbour) !== null || split.shownCount === 2)
  );
}

/** A side of a moved edge: the group its node is sized through, and the node's new length, px. */
export interface EdgeSide {
  readonly group: string;
  readonly sizePx: number;
}

/**
 * An edge a resize moves (Design note 6): the giver loses the step and the taker gains it, each set
 * through a group standing directly in its node, the giver first.
 *
 * @remarks
 * A side is `null` where no group stands directly in its node, a branch of branches alone, in a
 * split of the two alone: the other side's call is then the step, the focused group's own side's,
 * which always has one, since the focused group stands directly in it.
 */
export interface ResizeEdge {
  readonly axis: ResizeAxis;
  readonly giver: EdgeSide | null;
  readonly taker: EdgeSide | null;
  /** The step, cut to what the giver holds above its minimum: 0 at its limit. */
  readonly stepPx: number;
}

/**
 * The edge Ctrl+Shift with `direction` moves for the group `group` in `grid`, or `null` with no
 * split across the axis or none in reach ({@link edgeInReach}).
 *
 * @remarks
 * The edge is in the group's nearest split across the axis: the one toward the arrow where a shown
 * neighbour stands that way, else the one behind it. The arrow moves the edge its way, so → widens
 * the left of the two and narrows the right one. Both new lengths are read from `grid` as it stands
 * before the step.
 *
 * @param stepPx - The step, px: {@link RESIZE_STEP_REM} at the group's document's rem.
 * @param minimumPx - A group's least length `axis`, px: its shown panel's minimum.
 */
export function resizeEdge(
  grid: DockviewGridJson,
  group: string,
  direction: ResizeDirection,
  stepPx: number,
  minimumPx: (group: string, axis: ResizeAxis) => number,
): ResizeEdge | null {
  const axis = axisOf(direction);
  const split = splitOf(grid, group, axis);
  const neighbour = split === null ? undefined : neighbourOf(split, direction);
  if (split === null || neighbour === undefined || !edgeInReach(grid, group, direction)) {
    return null;
  }
  const { item } = split;
  // The pair either side of the edge, in the split's order: the one before it grows as the edge
  // moves forward.
  const itemFirst = neighbour === split.ahead;
  const [before, after] = itemFirst ? [item, neighbour] : [neighbour, item];
  const [giver, taker] = forward(direction) ? [after, before] : [before, after];
  const childOrientation = orthogonal(split.orientation);
  const room = Math.max(0, giver.size - minimumOf(giver, childOrientation, axis, minimumPx));
  const step = Math.min(stepPx, room);
  const sideOf = (node: DockviewNodeJson, sizePx: number): EdgeSide | null => {
    const through = sizedThrough(node);
    return through === null ? null : { group: through, sizePx };
  };
  return {
    axis,
    giver: sideOf(giver, giver.size - step),
    taker: sideOf(taker, taker.size + step),
    stepPx: step,
  };
}

/**
 * The grid of the window that holds the group `group`: the main grid, or a split popout's own, or
 * `null` where it stands alone in a popout, or nowhere.
 */
export function gridHolding(layout: DockviewLayoutJson, group: string): DockviewGridJson | null {
  if (pathTo(layout.grid.root, layout.grid.orientation, group) !== null) {
    return layout.grid;
  }
  for (const popout of layout.popoutGroups ?? []) {
    if ("grid" in popout && pathTo(popout.grid.root, popout.grid.orientation, group) !== null) {
      return popout.grid;
    }
  }
  return null;
}

/**
 * The group `group`'s share of its window's dock across `axis`, 0 to 1: 1 for a group standing
 * alone in a popout, or not found.
 */
export function shareOf(layout: DockviewLayoutJson, group: string, axis: ResizeAxis): number {
  const grid = gridHolding(layout, group);
  const path = grid === null ? null : pathTo(grid.root, grid.orientation, group);
  if (grid === null || path === null) {
    return 1;
  }
  let share = 1;
  for (const { branch, orientation, index } of path) {
    if (orientation === orientationAcross(axis)) {
      const total = branch.data.filter(shown).reduce((sum, child) => sum + child.size, 0);
      const size = branch.data[index]?.size ?? 0;
      share *= total > 0 ? size / total : 1;
    }
  }
  return share;
}

/**
 * Why a resize moved nothing: the giver at its minimum, no split across the axis, or an edge out of
 * the chord's reach ({@link edgeInReach}).
 */
export type ResizeHeld = "limit" | "no-split" | "out-of-reach";

/**
 * The reasons' words, each one annunciation of three words or fewer, in upper case (lean,
 * 2026-12-23): `AT LIMIT` names no group, since the giver may be the neighbour; an edge out of the
 * chord's reach says what does reach it, `DRAG TO RESIZE` (the validation, val-w07-t6).
 */
const HELD_WORDS: Readonly<Record<ResizeHeld, string>> = {
  limit: "AT LIMIT",
  "no-split": "NO SPLIT",
  "out-of-reach": "DRAG TO RESIZE",
};

/**
 * The words of a resize's outcome (Design note 12), a draft for the UX ruling, in the forms the
 * move's words take (the ruling val-w07-t5a): the panel's title and `WIDTH` or `HEIGHT`, its share of
 * its window's dock, then why nothing moved where nothing did, as `TEST PATTERN WIDTH 52 %` and
 * `TEST PATTERN WIDTH 52 % · AT LIMIT`.
 *
 * @param title - The title of the panel shown in the focused group.
 * @param share - Its share of its window's dock across the axis, 0 to 1, as {@link shareOf} gives.
 * @param held - Why nothing moved, or `null` where the edge moved.
 */
export function resizeWords(
  title: string,
  axis: ResizeAxis,
  share: number,
  held: ResizeHeld | null,
): string {
  const words = `${title} ${axis === "width" ? "WIDTH" : "HEIGHT"} ${String(Math.round(share * 100))} %`;
  return held === null ? words : `${words} · ${HELD_WORDS[held]}`;
}
