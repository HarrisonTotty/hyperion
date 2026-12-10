/**
 * The kept form of Dockview's layout (plan W02, W02.T8.b; Design notes 10 to 12): 8.11.1's
 * `toJSON()` to the part `layout.json` keeps, `api.ts`'s {@link DockviewLayoutJson}, and back for
 * `fromJSON`.
 *
 * @remarks
 * Pure. The kept part is what main's parser keeps (`main/dock/parseSavedLayout.ts`): the grid's
 * size, orientation and root; each node's type, size and `visible`; each group's ID, views and the
 * view it shows; each panel's ID, component and title; and the active group. Everything else
 * Dockview saves (a panel's minimum, its renderer, a group's constraints, the floating and popout
 * groups until W03) is left to the registry and the dock to set again at each load. Dockview names
 * its orientation by its `Orientation` enum, whose values are the kept form's strings, so each way
 * maps it by comparison rather than a cast.
 */

import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";

import type {
  DockviewBranchJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPanelJson,
} from "../../../preload/api";

/** A node of Dockview's saved grid. */
type DockviewNode = SerializedDockview["grid"]["root"];

/** A node's `visible`, where it is set. */
function visibleOf(node: { readonly visible?: boolean }): { readonly visible?: boolean } {
  return node.visible === undefined ? {} : { visible: node.visible };
}

/** A node of Dockview's grid in the kept form. */
function keptNode(node: DockviewNode): DockviewNodeJson {
  const size = node.size ?? 0;
  if (Array.isArray(node.data)) {
    return { type: "branch", data: node.data.map(keptNode), size, ...visibleOf(node) };
  }
  const { id, views, activeView } = node.data;
  return {
    type: "leaf",
    data: { id, views: [...views], ...(activeView === undefined ? {} : { activeView }) },
    size,
    ...visibleOf(node),
  };
}

/**
 * The part of Dockview's saved layout the dock keeps.
 *
 * @throws Error where the grid's root is a group, or a panel has no component, which 8.11.1's
 *   `toJSON` of the dock never gives: its root is always a branch, and the dock adds every panel by
 *   its component.
 */
export function keptLayout(layout: SerializedDockview): DockviewLayoutJson {
  const root = keptNode(layout.grid.root);
  if (root.type !== "branch") {
    throw new Error("dock: Dockview saved a grid whose root is a group, not a branch");
  }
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
  return {
    grid: {
      root,
      width: layout.grid.width,
      height: layout.grid.height,
      orientation: layout.grid.orientation === Orientation.HORIZONTAL ? "HORIZONTAL" : "VERTICAL",
    },
    panels,
    ...(layout.activeGroup === undefined ? {} : { activeGroup: layout.activeGroup }),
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
  const { id, views, activeView } = node.data;
  return {
    type: "leaf",
    data: { id, views: [...views], ...(activeView === undefined ? {} : { activeView }) },
    size: node.size,
    ...visibleOf(node),
  };
}

/** The kept form as Dockview's `fromJSON` takes it. */
export function dockviewLayout(kept: DockviewLayoutJson): SerializedDockview {
  const root: DockviewBranchJson = kept.grid.root;
  return {
    grid: {
      root: dockviewNode(root),
      width: kept.grid.width,
      height: kept.grid.height,
      orientation:
        kept.grid.orientation === "HORIZONTAL" ? Orientation.HORIZONTAL : Orientation.VERTICAL,
    },
    panels: Object.fromEntries(
      Object.values(kept.panels).map((panel) => [
        panel.id,
        { id: panel.id, contentComponent: panel.contentComponent, title: panel.title },
      ]),
    ),
    ...(kept.activeGroup === undefined ? {} : { activeGroup: kept.activeGroup }),
  };
}
