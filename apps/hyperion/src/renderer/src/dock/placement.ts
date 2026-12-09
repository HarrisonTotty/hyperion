/**
 * The hidden panels' places (plan W02, Design note 6): where a panel stood when it left the layout,
 * and where showing it again puts it.
 *
 * @remarks
 * Pure, over Dockview's saved form. A group's ID is a UUID never reused (`DOCK_OPTIONS`), so a
 * group found again is the one the panel left.
 */

import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";

type GridNode = SerializedDockview["grid"]["root"];

/** A side of a panel's group, where a split puts a group beside it. */
export type SplitSide = "left" | "right" | "above" | "below";

/**
 * A panel a hidden panel stood beside, for when its group is gone: a tab of its strip, which it
 * stood `after` or `before`, or, where it stood alone, a sibling group's panel and the side of it
 * its group stood on.
 */
export type PanelNeighbour =
  | { readonly kind: "tab"; readonly panel: string; readonly side: "after" | "before" }
  | { readonly kind: "split"; readonly panel: string; readonly side: SplitSide };

/** Where a panel stood: its window, its group, its index in the tab strip, and its neighbour. */
export interface PanelPlace {
  /** The window: the main window's until W03 adds a popout's. */
  readonly window: "main";
  readonly group: string;
  readonly index: number;
  readonly neighbour: PanelNeighbour | null;
}

/** The dock as showing reads it: each group's panels, in tab order, by group ID. */
export interface DockShape {
  readonly groups: ReadonlyMap<string, ReadonlyArray<string>>;
}

/** Where showing a panel puts it, as Dockview's `addPanel` positions take it. */
export type ShowPosition =
  | { readonly kind: "group"; readonly group: string; readonly index: number }
  | { readonly kind: "split"; readonly panel: string; readonly side: SplitSide }
  | { readonly kind: "main-right" };

interface Leaf {
  readonly group: string;
  readonly views: ReadonlyArray<string>;
}

function childrenOf(node: GridNode): ReadonlyArray<GridNode> | null {
  return Array.isArray(node.data) ? node.data : null;
}

/** The first or the last group under `node`, the one nearest a sibling on that end. */
function endLeaf(node: GridNode, end: "first" | "last"): Leaf | null {
  const children = childrenOf(node);
  if (children === null) {
    return Array.isArray(node.data) ? null : { group: node.data.id, views: node.data.views };
  }
  const child = end === "first" ? children[0] : children.at(-1);
  return child === undefined ? null : endLeaf(child, end);
}

/** The sides of a branch laid out `horizontal`ly (its children left to right) or not. */
function sides(horizontal: boolean): { readonly after: SplitSide; readonly before: SplitSide } {
  return horizontal ? { after: "right", before: "left" } : { after: "below", before: "above" };
}

/**
 * Where each panel of the main grid stands, by panel ID.
 *
 * @remarks
 * A neighbour is the tab before the panel, else the tab after it, else, alone in its group, the
 * nearest sibling group's first panel, the one before it else the one after, with the side its
 * group stands on. Orientation alternates with each level of nesting.
 */
export function placesOf(layout: SerializedDockview): ReadonlyMap<string, PanelPlace> {
  const places = new Map<string, PanelPlace>();
  // A branch's children, laid out left to right where `horizontal`, else top to bottom; a nested
  // branch lays its own out the other way.
  const visitBranch = (children: ReadonlyArray<GridNode>, horizontal: boolean): void => {
    children.forEach((child, at) => {
      const nested = childrenOf(child);
      if (nested !== null) {
        visitBranch(nested, !horizontal);
      } else if (!Array.isArray(child.data)) {
        placeGroup(child.data.id, child.data.views, children, at, sides(horizontal));
      }
    });
  };
  const placeGroup = (
    group: string,
    views: ReadonlyArray<string>,
    siblings: ReadonlyArray<GridNode>,
    at: number,
    side: { readonly after: SplitSide; readonly before: SplitSide },
  ): void => {
    const before = siblings[at - 1];
    const after = siblings[at + 1];
    const beforeLeaf = before === undefined ? null : endLeaf(before, "last");
    const afterLeaf = after === undefined ? null : endLeaf(after, "first");
    views.forEach((panel, index) => {
      const prior = views[index - 1];
      const next = views[index + 1];
      let neighbour: PanelNeighbour | null = null;
      if (prior !== undefined) {
        neighbour = { kind: "tab", panel: prior, side: "after" };
      } else if (next !== undefined) {
        neighbour = { kind: "tab", panel: next, side: "before" };
      } else if (beforeLeaf?.views[0] !== undefined) {
        neighbour = { kind: "split", panel: beforeLeaf.views[0], side: side.after };
      } else if (afterLeaf?.views[0] !== undefined) {
        neighbour = { kind: "split", panel: afterLeaf.views[0], side: side.before };
      }
      places.set(panel, { window: "main", group, index, neighbour });
    });
  };
  visitBranch(
    childrenOf(layout.grid.root) ?? [],
    layout.grid.orientation === Orientation.HORIZONTAL,
  );
  return places;
}

/** The dock's groups and their panels, from its saved form. */
export function dockShapeOf(layout: SerializedDockview): DockShape {
  const groups = new Map<string, ReadonlyArray<string>>();
  const visit = (node: GridNode): void => {
    const children = childrenOf(node);
    if (children !== null) {
      for (const child of children) {
        visit(child);
      }
    } else if (!Array.isArray(node.data)) {
      groups.set(node.data.id, node.data.views);
    }
  };
  visit(layout.grid.root);
  return { groups };
}

/** The group holding `panel` in `dock`, with the panel's index there. */
function groupOf(
  dock: DockShape,
  panel: string,
): { readonly group: string; readonly index: number } | null {
  for (const [group, views] of dock.groups) {
    const index = views.indexOf(panel);
    if (index >= 0) {
      return { group, index };
    }
  }
  return null;
}

/**
 * Where showing a hidden panel puts it: in its group at its index where the group stands, else
 * beside its neighbour, a tab beside it or a split on its side, else on the right of the main grid.
 */
export function showPosition(place: PanelPlace | undefined, dock: DockShape): ShowPosition {
  if (place === undefined) {
    return { kind: "main-right" };
  }
  const views = dock.groups.get(place.group);
  if (views !== undefined) {
    return { kind: "group", group: place.group, index: Math.min(place.index, views.length) };
  }
  const neighbour = place.neighbour;
  if (neighbour !== null) {
    let position: ShowPosition | null = null;
    switch (neighbour.kind) {
      case "tab": {
        const found = groupOf(dock, neighbour.panel);
        position =
          found === null
            ? null
            : {
                kind: "group",
                group: found.group,
                index: found.index + (neighbour.side === "after" ? 1 : 0),
              };
        break;
      }
      case "split":
        position =
          groupOf(dock, neighbour.panel) === null
            ? null
            : { kind: "split", panel: neighbour.panel, side: neighbour.side };
        break;
    }
    if (position !== null) {
      return position;
    }
  }
  return { kind: "main-right" };
}
