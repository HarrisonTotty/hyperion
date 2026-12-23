/**
 * The hidden panels' places (plan W02, Design note 6): where a panel stood when it left the layout,
 * and where showing it again puts it.
 *
 * @remarks
 * Pure, over the kept form of Dockview's layout (`savedDockview.ts`), its popouts' groups among it
 * (plan W03, W03.T6 and T8). A group's ID is a UUID never reused (`DOCK_OPTIONS`), so a group found
 * again is the one the panel left.
 */

import type {
  DockviewBranchJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  PanelNeighbour,
  PanelPlace,
  PanelWindowPlace,
} from "../../../preload/api";

type GridNode = DockviewNodeJson;

/**
 * A side of a panel's group, where a split puts a group beside it: a `split` neighbour's side
 * (`api.ts`'s {@link PanelNeighbour}, which the saved layout carries).
 */
export type SplitSide = Extract<PanelNeighbour, { readonly kind: "split" }>["side"];

/** The dock as showing reads it: each group's panels, in tab order, by group ID, and its sizes. */
export interface DockShape extends DockSizes {
  readonly groups: ReadonlyMap<string, ReadonlyArray<string>>;
}

/** What showing reads of the dock as it stands, beside its saved form (plan W07, W07.T2.b). */
export interface DockSizes {
  /** Whether a tab of `title` would not fit in `group`'s strip at its width: `TabStrips.full`. */
  readonly full: (group: string, title: string) => boolean;
  /** `group`'s height, CSS px. */
  readonly heightPx: (group: string) => number;
  /** The least height `group` takes with any of its tabs shown, CSS px: its tallest minimum. */
  readonly minimumHeightPx: (group: string) => number;
}

/** The panel a show puts in the dock: its tab's title and the least height it takes, CSS px. */
export interface ShownPanel {
  readonly title: string;
  readonly minimumHeightPx: number;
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
 * Where each panel stands, by panel ID: in the main grid, or in a popout with that window's box
 * (plan W03, Design note 13), so that a panel hidden from a popout can be shown in one there again.
 *
 * @remarks
 * A neighbour is the tab before the panel, else the tab after it, else, alone in its group, the
 * nearest sibling group's first panel, the one before it else the one after, with the side its
 * group stands on; a popout's neighbours are of its own window. Orientation alternates with each
 * level of nesting. A popout saved with no box takes the main window's place, having none to open
 * at. A popped-out panel is so shown, never taken as hidden (W03.T2's validation).
 */
export function placesOf(layout: DockviewLayoutJson): ReadonlyMap<string, PanelPlace> {
  const places = new Map<string, PanelPlace>();
  let window: PanelWindowPlace = { kind: "main" };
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
      places.set(panel, { window, group, index, neighbour });
    });
  };
  visitBranch(layout.grid.root.data, layout.grid.orientation === "HORIZONTAL");
  for (const popout of layout.popoutGroups ?? []) {
    window = popout.position === null ? { kind: "main" } : { kind: "popout", box: popout.position };
    if ("grid" in popout) {
      visitBranch(popout.grid.root.data, popout.grid.orientation === "HORIZONTAL");
    } else {
      const leaf: GridNode = { type: "leaf", data: popout.data, size: 0 };
      placeGroup(popout.data.id, popout.data.views, [leaf], 0, sides(true));
    }
  }
  return places;
}

/**
 * The dock's groups that a panel can be shown in, and their panels in tab order, by group ID, from
 * its saved form: the main grid's and the popouts' (plan W03, W03.T8), but no hidden group, each
 * grid walked depth first, the popouts in their saved order.
 *
 * @remarks
 * A group popped out whole leaves its source group in the main grid, empty and hidden, for Dock
 * Back to return to (Design note 11). A panel hidden from it before it popped out finds it gone, so
 * that it is shown beside its neighbour, wherever that now stands, rather than into a group no one
 * sees.
 */
export function dockGroupsOf(
  layout: DockviewLayoutJson,
): ReadonlyMap<string, ReadonlyArray<string>> {
  const groups = new Map<string, ReadonlyArray<string>>();
  const visit = (node: GridNode): void => {
    const children = childrenOf(node);
    if (children !== null) {
      for (const child of children) {
        visit(child);
      }
    } else if (node.type === "leaf" && node.visible !== false) {
      groups.set(node.data.id, node.data.views);
    }
  };
  visit(layout.grid.root);
  for (const popout of layout.popoutGroups ?? []) {
    if ("grid" in popout) {
      const root: DockviewBranchJson = popout.grid.root;
      visit(root);
    } else {
      groups.set(popout.data.id, popout.data.views);
    }
  }
  return groups;
}

/** The dock as showing reads it: its groups ({@link dockGroupsOf}) and its `sizes` as it stands. */
export function dockShapeOf(layout: DockviewLayoutJson, sizes: DockSizes): DockShape {
  return { ...sizes, groups: dockGroupsOf(layout) };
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
 * Where a tab of `shown` goes into `group` at `index`: there, or, where the group's strip is full
 * (plan W07, Design note 8), a split below the group where its height holds both its own minimum
 * and the panel's, else one to its right, so that no strip takes a tab it has no room for.
 */
function intoGroup(dock: DockShape, group: string, index: number, shown: ShownPanel): ShowPosition {
  const beside = dock.groups.get(group)?.[0];
  if (beside === undefined || !dock.full(group, shown.title)) {
    return { kind: "group", group, index };
  }
  const holdsBoth = dock.heightPx(group) >= dock.minimumHeightPx(group) + shown.minimumHeightPx;
  return { kind: "split", panel: beside, side: holdsBoth ? "below" : "right" };
}

/**
 * Where showing a hidden panel puts it: in its group at its index where the group stands, else
 * beside its neighbour, a tab beside it or a split on its side, else on the right of the main grid.
 *
 * @remarks
 * A group whose strip is full for the panel's tab takes it as a split below it, or to its right
 * where its height doesn't hold both (plan W07, W07.T2.b).
 */
export function showPosition(
  place: PanelPlace | undefined,
  dock: DockShape,
  shown: ShownPanel,
): ShowPosition {
  if (place === undefined) {
    return { kind: "main-right" };
  }
  const views = dock.groups.get(place.group);
  if (views !== undefined) {
    return intoGroup(dock, place.group, Math.min(place.index, views.length), shown);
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
            : intoGroup(
                dock,
                found.group,
                found.index + (neighbour.side === "after" ? 1 : 0),
                shown,
              );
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
