/**
 * The hidden panels' places (plan W02, Design note 6): where a panel stood when it left the layout,
 * and where showing it again puts it.
 *
 * @remarks
 * Pure, over the kept form of Dockview's layout (`savedDockview.ts`). A group's ID is a UUID never
 * reused (`DOCK_OPTIONS`), so a group found again is the one the panel left.
 */

import type {
  DockviewLayoutJson,
  DockviewNodeJson,
  PanelNeighbour,
  PanelPlace,
} from "../../../preload/api";

type GridNode = DockviewNodeJson;

/**
 * A side of a panel's group, where a split puts a group beside it: a `split` neighbour's side
 * (`api.ts`'s {@link PanelNeighbour}, which the saved layout carries).
 */
export type SplitSide = Extract<PanelNeighbour, { readonly kind: "split" }>["side"];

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
  return node.type === "branch" ? node.data : null;
}

/** The first or the last group under `node`, the one nearest a sibling on that end. */
function endLeaf(node: GridNode, end: "first" | "last"): Leaf | null {
  if (node.type === "leaf") {
    return { group: node.data.id, views: node.data.views };
  }
  const child = end === "first" ? node.data[0] : node.data.at(-1);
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
export function placesOf(layout: DockviewLayoutJson): ReadonlyMap<string, PanelPlace> {
  const places = new Map<string, PanelPlace>();
  // A branch's children, laid out left to right where `horizontal`, else top to bottom; a nested
  // branch lays its own out the other way.
  const visitBranch = (children: ReadonlyArray<GridNode>, horizontal: boolean): void => {
    children.forEach((child, at) => {
      if (child.type === "branch") {
        visitBranch(child.data, !horizontal);
      } else {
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
      places.set(panel, { window: { kind: "main" }, group, index, neighbour });
    });
  };
  visitBranch(layout.grid.root.data, layout.grid.orientation === "HORIZONTAL");
  return places;
}

/** A popout's group, as the dock reads it: its ID, and its panels' IDs in tab order. */
export interface PopoutGroupShape {
  readonly id: string;
  readonly views: ReadonlyArray<string>;
}

/**
 * Where each panel standing in a popout stands, by panel ID (plan W03): a popped-out panel is
 * shown, so that it is never taken as hidden, a first copy gaining a hidden place or a further
 * copy losing its state.
 *
 * @remarks
 * A place names the main window alone until W03.T8 gives a popout one of its own, so each takes its
 * popout group and its index there, with no neighbour. A panel hidden from a popout is then shown
 * again on the right of the main grid, {@link showPosition} finding no such group in the main
 * grid's shape; never at its main-grid place from before it popped out, whose group stands there
 * hidden and empty while the popout does.
 */
export function popoutPlacesOf(
  groups: ReadonlyArray<PopoutGroupShape>,
): ReadonlyMap<string, PanelPlace> {
  const places = new Map<string, PanelPlace>();
  for (const group of groups) {
    group.views.forEach((panel, index) => {
      places.set(panel, { window: { kind: "main" }, group: group.id, index, neighbour: null });
    });
  }
  return places;
}

/** The dock's groups and their panels, from its saved form. */
export function dockShapeOf(layout: DockviewLayoutJson): DockShape {
  const groups = new Map<string, ReadonlyArray<string>>();
  const visit = (node: GridNode): void => {
    const children = childrenOf(node);
    if (children !== null) {
      for (const child of children) {
        visit(child);
      }
    } else if (node.type === "leaf") {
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
