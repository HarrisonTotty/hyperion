/**
 * The kept form of Dockview's layout (plan W02, W02.T8.b; Design notes 10 to 12): 8.11.1's
 * `toJSON()` to the part `layout.json` keeps, `api.ts`'s {@link DockviewLayoutJson}, and back for
 * `fromJSON`.
 *
 * @remarks
 * Pure, but for {@link dockviewLayout}'s calls to its `newId`. The kept part is what main's parser
 * keeps (`main/dock/parseSavedLayout.ts`): the grid's size, orientation and root; each node's type,
 * size and `visible`; each group's ID, views and the view it shows; each panel's ID, component and
 * title; the active group; and each popout's group or grid, the group it came from and its box
 * (plan W03, W03.T6). The way back gives each popout {@link POPOUT_URL}, the page Dockview saved it
 * on, and each split popout with a box that names no group of the main grid a hidden empty one
 * there to come back to. Everything else Dockview saves (a panel's minimum, its renderer, a
 * group's constraints, the floating groups) is left to the registry and the dock to set again at
 * each load. Dockview names its orientation by its `Orientation` enum, whose values are the kept
 * form's strings, so each way maps it by comparison rather than a cast.
 */

import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";

import type {
  DockviewBranchJson,
  DockviewGridJson,
  DockviewGroupJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPanelJson,
  DockviewPopoutJson,
  ScreenBox,
} from "../../../preload/api";
import { POPOUT_URL } from "./popouts";

/** A node of Dockview's saved grid. */
type DockviewNode = SerializedDockview["grid"]["root"];

/** Dockview's saved grid, the main window's or a popout's. */
type DockviewGrid = SerializedDockview["grid"];

/** A popout as Dockview saves it. */
type DockviewPopout = NonNullable<SerializedDockview["popoutGroups"]>[number];

/** A group as Dockview saves it, in a leaf or a popout. */
type DockviewGroup = NonNullable<DockviewPopout["data"]>;

/** A node's `visible`, where it is set. */
function visibleOf(node: { readonly visible?: boolean }): { readonly visible?: boolean } {
  return node.visible === undefined ? {} : { visible: node.visible };
}

/** A group's ID, its views and the one it shows, in the kept form. */
function keptGroup(group: DockviewGroup): DockviewGroupJson {
  const { id, views, activeView } = group;
  return { id, views: [...views], ...(activeView === undefined ? {} : { activeView }) };
}

/** A group of the kept form in Dockview's saved form. */
function dockviewGroup(group: DockviewGroupJson): DockviewGroup {
  const { id, views, activeView } = group;
  return { id, views: [...views], ...(activeView === undefined ? {} : { activeView }) };
}

/** A node of Dockview's grid in the kept form. */
function keptNode(node: DockviewNode): DockviewNodeJson {
  const size = node.size ?? 0;
  if (Array.isArray(node.data)) {
    return { type: "branch", data: node.data.map(keptNode), size, ...visibleOf(node) };
  }
  return { type: "leaf", data: keptGroup(node.data), size, ...visibleOf(node) };
}

/**
 * A grid of Dockview's, the main window's or a popout's, in the kept form.
 *
 * @throws Error where its root is a group, which 8.11.1 never saves: a grid's root is a branch.
 */
function keptGrid(grid: DockviewGrid): DockviewGridJson {
  const root = keptNode(grid.root);
  if (root.type !== "branch") {
    throw new Error("dock: Dockview saved a grid whose root is a group, not a branch");
  }
  return {
    root,
    width: grid.width,
    height: grid.height,
    orientation: grid.orientation === Orientation.HORIZONTAL ? "HORIZONTAL" : "VERTICAL",
  };
}

/** A box's four members alone, or `null` for none. */
function boxOf(box: ScreenBox | null | undefined): ScreenBox | null {
  return box === null || box === undefined
    ? null
    : { left: box.left, top: box.top, width: box.width, height: box.height };
}

/**
 * A popout of Dockview's in the kept form, its page left out.
 *
 * @throws Error where it holds neither a group nor a grid, which 8.11.1 never saves.
 */
function keptPopout(popout: DockviewPopout): DockviewPopoutJson {
  const place = {
    ...(popout.gridReferenceGroup === undefined
      ? {}
      : { gridReferenceGroup: popout.gridReferenceGroup }),
    position: boxOf(popout.position),
  };
  if (popout.grid !== undefined) {
    return { grid: keptGrid(popout.grid), ...place };
  }
  if (popout.data !== undefined) {
    return { data: keptGroup(popout.data), ...place };
  }
  throw new Error("dock: Dockview saved a popout of neither a group nor a grid");
}

/**
 * The part of Dockview's saved layout the dock keeps.
 *
 * @throws Error where a grid's root is a group, a popout holds no group, or a panel has no
 *   component, which 8.11.1's `toJSON` of the dock never gives: a grid's root is always a branch,
 *   a popout holds a group or a grid, and the dock adds every panel by its component.
 */
export function keptLayout(layout: SerializedDockview): DockviewLayoutJson {
  const grid = keptGrid(layout.grid);
  const panels = Object.fromEntries(
    Object.values(layout.panels).map((panel): [string, DockviewPanelJson] => {
      const { id, contentComponent, title } = panel;
      // The dock adds every panel by its component, so Dockview saves one.
      if (contentComponent === undefined) {
        throw new Error(`dock: Dockview saved the panel ${id} without its component`);
      }
      // A title left out is kept empty: the registry titles every panel again at each load.
      return [id, { id, contentComponent, title: title ?? "" }];
    }),
  );
  const popoutGroups = (layout.popoutGroups ?? []).map(keptPopout);
  return {
    grid,
    panels,
    ...(layout.activeGroup === undefined ? {} : { activeGroup: layout.activeGroup }),
    ...(popoutGroups.length > 0 ? { popoutGroups } : {}),
  };
}

/** A node of the kept form in Dockview's saved form. */
function dockviewNode(node: DockviewNodeJson): DockviewNode {
  if (node.type === "branch") {
    return {
      type: "branch",
      data: node.data.map(dockviewNode),
      size: node.size,
      ...visibleOf(node),
    };
  }
  return { type: "leaf", data: dockviewGroup(node.data), size: node.size, ...visibleOf(node) };
}

/** A grid of the kept form in Dockview's saved form. */
function dockviewGrid(grid: DockviewGridJson): DockviewGrid {
  const root: DockviewBranchJson = grid.root;
  return {
    root: dockviewNode(root),
    width: grid.width,
    height: grid.height,
    orientation: grid.orientation === "HORIZONTAL" ? Orientation.HORIZONTAL : Orientation.VERTICAL,
  };
}

/** A popout of the kept form in Dockview's saved form, opening the popout page. */
function dockviewPopout(popout: DockviewPopoutJson): DockviewPopout {
  const place = {
    ...(popout.gridReferenceGroup === undefined
      ? {}
      : { gridReferenceGroup: popout.gridReferenceGroup }),
    position: boxOf(popout.position),
    url: POPOUT_URL,
  };
  return "grid" in popout
    ? { grid: dockviewGrid(popout.grid), ...place }
    : { data: dockviewGroup(popout.data), ...place };
}

/** Every group's ID in `node`, a leaf's own or each of a branch's leaves'. */
function groupIdsOf(node: DockviewNodeJson): ReadonlyArray<string> {
  return node.type === "leaf" ? [node.data.id] : node.data.flatMap(groupIdsOf);
}

/** Every group's ID in `kept`, the main grid's and the popouts'. */
function everyGroupId(kept: DockviewLayoutJson): ReadonlySet<string> {
  return new Set([
    ...groupIdsOf(kept.grid.root),
    ...(kept.popoutGroups ?? []).flatMap((popout) =>
      "grid" in popout ? groupIdsOf(popout.grid.root) : [popout.data.id],
    ),
  ]);
}

/**
 * `kept` with an origin for each split popout that would open and has none in the main grid (plan
 * W03, W03.T6): a hidden empty group at the end of the main grid, which the popout names as the
 * group it came from.
 *
 * @remarks
 * A split popout saved once the group it came from had gone names none, or one the main grid no
 * longer holds. 8.11.1's `fromJSON` then takes the popout's own first group as its origin, and
 * docking its last group back moves that group into itself and removes its panels from every
 * window; a hide then recurses without end. A one-group popout is put back in the main grid as it
 * is, and a popout with no box can't open, its groups docked back where it stands, so neither
 * needs one, and the second must not show an empty group as it fails. Once restored, the group
 * stands as Dockview's origin for the popout, is saved with it, and the next load finds it named,
 * so the groups don't pile up across launches.
 *
 * Its ID is `newId`'s, a UUID like every other group's, and none the layout holds: the group takes
 * a panel docked back into it, can then be moved whole into a popout as its first group, and
 * Dockview reopens that popout under a name of its dock's counter and that group's ID, which main
 * opens only in that form (`isPopoutName`).
 */
function withOrigins(kept: DockviewLayoutJson, newId: () => string): DockviewLayoutJson {
  const popouts = kept.popoutGroups ?? [];
  const mainGroups = new Set(groupIdsOf(kept.grid.root));
  const taken = new Set(everyGroupId(kept));
  const origins: DockviewNodeJson[] = [];
  const popoutGroups: DockviewPopoutJson[] = [];
  for (const popout of popouts) {
    const reference = popout.gridReferenceGroup;
    if (
      !("grid" in popout) ||
      popout.position === null ||
      (reference !== undefined && mainGroups.has(reference))
    ) {
      popoutGroups.push(popout);
      continue;
    }
    let id = newId();
    while (taken.has(id)) {
      id = newId();
    }
    taken.add(id);
    origins.push({ type: "leaf", data: { id, views: [] }, size: 0, visible: false });
    popoutGroups.push({ ...popout, gridReferenceGroup: id });
  }
  if (origins.length === 0) {
    return kept;
  }
  const root = kept.grid.root;
  return {
    ...kept,
    grid: { ...kept.grid, root: { ...root, data: [...root.data, ...origins] } },
    popoutGroups,
  };
}

/**
 * The kept form as Dockview's `fromJSON` takes it, each split popout with a box given a group of the
 * main grid to come back to where it names none there ({@link withOrigins}).
 *
 * @param newId - A fresh group ID each call, the dock's `groupIdGenerator`, for those groups.
 */
export function dockviewLayout(
  layout: DockviewLayoutJson,
  newId: () => string,
): SerializedDockview {
  const kept = withOrigins(layout, newId);
  const popoutGroups = (kept.popoutGroups ?? []).map(dockviewPopout);
  return {
    grid: dockviewGrid(kept.grid),
    panels: Object.fromEntries(
      Object.values(kept.panels).map((panel) => [
        panel.id,
        { id: panel.id, contentComponent: panel.contentComponent, title: panel.title },
      ]),
    ),
    ...(kept.activeGroup === undefined ? {} : { activeGroup: kept.activeGroup }),
    ...(popoutGroups.length > 0 ? { popoutGroups } : {}),
  };
}
