/**
 * No popout holds the group it came from (plan W03, W03.T6; the final validation's last
 * must-fix): the live layout's counterpart of `savedDockview.ts`' origins, which see to a layout
 * as it loads.
 *
 * @remarks
 * Dockview 8.11.1 keeps, for each popout, the ID of the group it came from, which its groups dock
 * back into. A move to a side carries a whole group with its ID where it moves a tab alone in its
 * group, or a group by its header, so that group can come to stand in the very popout that names
 * it: by the keyboard's move, a drop, or a move from another popout. As the popout's last group
 * then goes, by a hide, a move out, Reset to Default or a preset, `doRemoveGroup` first removes the
 * popout's empty origin, which is that same group, without end: the panel is lost, an empty window
 * stays, and the dock is broken until a relaunch. A dock back or a closed window was sound.
 *
 * So after each change of the layout, a load's aside, each such group's tabs move, in their order
 * and with the one it showed, into a fresh group in its place, and it closes, each group of the
 * popout keeping its share of the window. The popout then names no group that stands, and its
 * groups dock back as a popout's whose origin has gone, into the main grid. The repair runs as
 * Dockview ends the change, before its layout change, which the dock reads once a microtask
 * later: no report, save or title reads the layout between the two, and Dockview's live region
 * says nothing of moves within a window. While another popout is opening, Dockview holds the
 * change open, so the repair waits for that window.
 */

import type { DockviewApi, IDockviewGroupPanel, SerializedDockview } from "dockview-react";

/** A node of a popout's saved grid, as Dockview's `toJSON` gives it. */
type SavedNode = NonNullable<
  NonNullable<SerializedDockview["popoutGroups"]>[number]["grid"]
>["root"];

/** The ID of each group under `node`, a leaf's own or each of a branch's, in the grid's order. */
function groupsUnder(node: SavedNode): ReadonlyArray<string> {
  return Array.isArray(node.data) ? node.data.flatMap(groupsUnder) : [node.data.id];
}

/** A group that stands in the popout that names it as the group it came from. */
interface OwnOrigin {
  readonly group: IDockviewGroupPanel;
  /** The IDs of the groups standing in its popout, in the grid's order, its own among them. */
  readonly members: ReadonlyArray<string>;
}

/** Each group of `api`'s dock that stands in the popout naming it as the group it came from. */
function ownOrigins(api: DockviewApi): ReadonlyArray<OwnOrigin> {
  const found: OwnOrigin[] = [];
  for (const popout of api.toJSON().popoutGroups ?? []) {
    const reference = popout.gridReferenceGroup;
    const group = reference === undefined ? undefined : api.getGroup(reference);
    if (group === undefined) {
      continue;
    }
    let members: ReadonlyArray<string> = [];
    if (popout.grid !== undefined) {
      members = groupsUnder(popout.grid.root);
    } else if (popout.data !== undefined) {
      members = [popout.data.id];
    }
    if (members.includes(group.id)) {
      found.push({ group, members });
    }
  }
  return found;
}

/**
 * Moves `origin`'s tabs into a fresh group in its place, in their order and with the one it shows,
 * each share of its popout and the dock's active group kept; `origin`, emptied, closes.
 *
 * @remarks
 * The focus needs nothing: a group carried into another window takes none with it, and the
 * keyboard's move gives the moved tab the focus once its move, this repair within it, has ended.
 */
function moveOut(api: DockviewApi, origin: OwnOrigin): void {
  const { group, members } = origin;
  const panels = [...group.panels];
  const shown = group.activePanel;
  const wasActive = api.activeGroup === group;
  const shares: Array<readonly [string, number, number]> = [];
  for (const id of members) {
    const member = api.getGroup(id);
    if (member !== undefined) {
      shares.push([id, member.api.width, member.api.height]);
    }
  }
  // Beside it on either way: its splitview's own, or a branch of the two that closes with it.
  const fresh = api.addGroup({ referenceGroup: group.id, direction: "right", skipSetActive: true });
  // The shown tab goes first: an empty group shows the first tab it takes, where a tab set active
  // would make its group the dock's active one. The others then take their places around it.
  const inOrder =
    shown === undefined ? panels : [shown, ...panels.filter((each) => each !== shown)];
  for (const panel of inOrder) {
    const index = panel === shown ? 0 : panels.indexOf(panel);
    panel.api.moveTo({ group: fresh, position: "center", index, skipSetActive: true });
  }
  // Dockview closes a group emptied under `closeEmptyGroups`, its default; this, under any options.
  if (api.getGroup(group.id) !== undefined) {
    api.removeGroup(group);
  }
  // A group added and one removed move their siblings' splitters, so each share is set again.
  for (const [id, width, height] of shares) {
    const member = id === group.id ? fresh : api.getGroup(id);
    member?.api.setSize({ width, height });
  }
  // Only the active group's removal moves the dock's active group, to the first that stands.
  if (wasActive) {
    fresh.api.setActive();
  }
}

/**
 * Keeps every popout of `api`'s dock from holding the group it came from: after each change of the
 * layout, a load's aside, each such group's tabs move into a fresh group in its place.
 *
 * @returns Its end.
 */
export function keepOriginsOut(api: DockviewApi): () => void {
  let mending = false;
  const subscription = api.onDidMutateLayout(({ kind }) => {
    // A load's popouts name groups of the main grid, `savedDockview.ts` seeing to it; a repair's
    // own changes are its own.
    if (mending || kind === "load" || kind === "clear") {
      return;
    }
    const origins = ownOrigins(api);
    if (origins.length === 0) {
      return;
    }
    mending = true;
    try {
      for (const origin of origins) {
        moveOut(api, origin);
      }
    } finally {
      mending = false;
    }
  });
  return () => {
    subscription.dispose();
  };
}
