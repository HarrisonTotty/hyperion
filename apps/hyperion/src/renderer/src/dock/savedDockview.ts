/**
 * The kept form of Dockview's layout (plan W02, W02.T8.b; Design notes 10 to 12): 8.11.1's
 * `toJSON()` to the part `layout.json` keeps, `api.ts`'s {@link DockviewLayoutJson}, and back for
 * `fromJSON`.
 *
 * @remarks
 * Pure. The kept part is what main's parser keeps (`main/dock/parseSavedLayout.ts`): the grid's
 * size, orientation and root; each node's type, size and `visible`; each group's ID, views and the
 * view it shows; each panel's ID, component and title; the active group; and each popout's group
 * or grid, the group it came from and its box (plan W03, W03.T6), the way back giving each popout
 * {@link POPOUT_URL}, the page Dockview saved it on. Everything else
 * Dockview saves (a panel's minimum, its renderer, a group's constraints, the floating groups) is
 * left to the registry and the dock to set again at each load. Dockview names its orientation by
 * its `Orientation` enum, whose values are the kept form's strings, so each way maps it by
 * comparison rather than a cast.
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

/** The kept form as Dockview's `fromJSON` takes it. */
export function dockviewLayout(kept: DockviewLayoutJson): SerializedDockview {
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
