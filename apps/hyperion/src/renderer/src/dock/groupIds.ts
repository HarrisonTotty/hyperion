/**
 * Fresh group IDs for a layout about to be loaded wholesale (plan W06, W06.T1.b; Design note 5).
 *
 * @remarks
 * Pure but for its calls to `newId`. Dockview reopens a popout under `${dock id}-${group id}`,
 * the ID taken from the saved group, so a layout loaded again (a preset re-applied, the previous
 * layout restored twice) would reuse the name of a window still closing; and W02's hidden places
 * rely on a group's ID never being reused (its Design note 6). So every group ID the layout holds
 * is replaced, each by one new ID wherever it stands: the main grid's groups, each popout's group
 * or its window's grid, a popout's reference to the group it came from, the active group, and the
 * hidden places' groups, a group gone from the layout among them. Panels keep their IDs, so the
 * places' neighbours stand. `sameArrangement` ignores group IDs, so nothing else sees the change.
 */

import type {
  DockviewBranchJson,
  DockviewGridJson,
  DockviewGroupJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPopoutJson,
  PanelPlace,
  PresetLayout,
} from "../../../preload/api";

/** The new ID of each group ID met, made at its first meeting. */
type Renames = (id: string) => string;

/** `newId` as a renaming that gives one ID the same new ID wherever it stands. */
function renamesBy(newId: () => string): Renames {
  const renamed = new Map<string, string>();
  return (id) => {
    const known = renamed.get(id);
    if (known !== undefined) {
      return known;
    }
    const fresh = newId();
    renamed.set(id, fresh);
    return fresh;
  };
}

function renamedGroup(group: DockviewGroupJson, rename: Renames): DockviewGroupJson {
  return { ...group, id: rename(group.id) };
}

function renamedNode(node: DockviewNodeJson, rename: Renames): DockviewNodeJson {
  return node.type === "leaf"
    ? { ...node, data: renamedGroup(node.data, rename) }
    : renamedBranch(node, rename);
}

function renamedBranch(branch: DockviewBranchJson, rename: Renames): DockviewBranchJson {
  return { ...branch, data: branch.data.map((child) => renamedNode(child, rename)) };
}

function renamedGrid(grid: DockviewGridJson, rename: Renames): DockviewGridJson {
  return { ...grid, root: renamedBranch(grid.root, rename) };
}

function renamedPopout(popout: DockviewPopoutJson, rename: Renames): DockviewPopoutJson {
  const reference =
    popout.gridReferenceGroup === undefined
      ? {}
      : { gridReferenceGroup: rename(popout.gridReferenceGroup) };
  return "grid" in popout
    ? { ...popout, ...reference, grid: renamedGrid(popout.grid, rename) }
    : { ...popout, ...reference, data: renamedGroup(popout.data, rename) };
}

function renamedDockview(dockview: DockviewLayoutJson, rename: Renames): DockviewLayoutJson {
  const grid = renamedGrid(dockview.grid, rename);
  const popoutGroups = dockview.popoutGroups?.map((popout) => renamedPopout(popout, rename));
  return {
    ...dockview,
    grid,
    ...(dockview.activeGroup === undefined ? {} : { activeGroup: rename(dockview.activeGroup) }),
    ...(popoutGroups === undefined ? {} : { popoutGroups }),
  };
}

/**
 * `layout` with every group a new ID from `newId`, every reference to it kept (Design note 5).
 *
 * @param newId - A fresh group ID at each call: the dock's `groupIdGenerator`. It is called once
 *   for each distinct group ID, a hidden place's group gone from the layout among them, in reading
 *   order: the main grid, each popout (its reference, then its groups), the active group, then the
 *   hidden places.
 */
export function freshGroupIds(layout: PresetLayout, newId: () => string): PresetLayout {
  const rename = renamesBy(newId);
  const dockview = renamedDockview(layout.dockview, rename);
  const hiddenPlaces = Object.fromEntries(
    Object.entries(layout.hiddenPlaces).map(([panel, place]): [string, PanelPlace] => [
      panel,
      { ...place, group: rename(place.group) },
    ]),
  );
  return { dockview, hiddenPlaces };
}
