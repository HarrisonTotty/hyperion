/**
 * Reads the dock's saved layout from `unknown` (plan W02, W02.T8.a; Design notes 11 and 13): the
 * dock's members of `layout.json`, and the layout the renderer hands `saveLayout`.
 *
 * @remarks
 * Pure, importing only the catalogue and the popouts' box, so that it is tested in Node. 8.11.1's `validate.ts` is
 * commented out and `fromJSON` checks only the root's shape and the groups' IDs, so every check
 * here is the parser's own. Of Dockview's part it keeps the grid's size and orientation and a branch
 * root; each node's type, data, size and `visible`; each group's ID, views and active view; each
 * panel's ID, component and title; and the active group where it names a group kept. Of each
 * popout window (plan W03, Design note 11) it keeps its one group or its window's grid, by the
 * grid's rules, its box, which must be four finite numbers, where a window can take it (`null`
 * where not, counted), and the main grid's group it came from where that is kept; never its URL,
 * whatever the layout says, so that the dock opens it on the popout page alone. Floating and edge groups are left out. A panel unknown, unavailable in this
 * build or a further copy of a one-copy panel is dropped from the panels, the views and the hidden
 * places, groups, branches and popouts left empty are pruned, but for an empty group of the main
 * grid a popout names as the one it came from, kept hidden, and each dropped instance is named in
 * `dropped`, which the store's notes log ({@link describeLeftOut}): `dropped` names the panels
 * this build can't hold, and those alone. Entries left out though their panel is in this build, or
 * for their shape, are counted in `leftOut`: a view naming no panel the layout holds, a panel in no
 * group of the grid or a popout (a floating or an edge group's), a popout's box no window can
 * take, and a hidden place of a further copy or out of shape. Anything else out of shape refuses the dock part whole, as does a layout
 * past the caps: deeper than {@link MAX_GRID_DEPTH}, or more than {@link MAX_LAYOUT_ENTRIES}
 * nodes, views, panels, popouts or places.
 * Only plain objects are read: a `Map` or a `Set`, which the bridge's structured clone carries, is
 * out of shape.
 */

import type {
  DockviewBranchJson,
  DockviewGridJson,
  DockviewGroupJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPanelJson,
  DockviewPopoutJson,
  DockviewPopoutPlaceJson,
  PanelNeighbour,
  PanelPlace,
  PanelWindowPlace,
  PreviousLayout,
  SavedLayout,
  ScreenBox,
} from "../../preload/api";
import {
  catalogueEntry,
  isPanelId,
  panelAvailable,
  parseInstanceId,
} from "../../renderer/src/dock/catalogue";
import { isPresetName } from "../../renderer/src/dock/presetNames";
import { parseScreenBox } from "../popouts";

/** What a layout is read against: the build, which decides the panels it may hold. */
export interface LayoutContext {
  /** A development build: `!app.isPackaged`, which offers the development panels. */
  readonly developmentBuild: boolean;
}

/** The deepest the grid may nest, its root at 1, before it is refused. */
export const MAX_GRID_DEPTH = 32;

/**
 * The most nodes, views in a group, panels, popouts or hidden places a layout may hold: its nodes
 * counted over the main grid and every popout's grid together.
 */
export const MAX_LAYOUT_ENTRIES = 512;

/** The longest a group's ID, a preset's name or a panel's title may be, characters. */
const MAX_NAME_LENGTH = 256;

/** The most dropped instances {@link describeLeftOut} names one by one. */
const NAMED_DROPPED = 8;

/** A refusal: the dock part is out of shape. */
export interface LayoutRefusal {
  readonly kind: "refused";
  readonly reason: string;
}

/** What a read left out: the instances this build can't hold, and a count of the rest. */
export interface LeftOut {
  /** The instances this build can't hold (unknown, not offered, or a copy its panel doesn't allow). */
  readonly dropped: ReadonlyArray<string>;
  /** The entries left out though their panel is in this build, or for their shape. */
  readonly leftOut: number;
}

/** Dockview's part read: what is kept, and what was left out of it. */
export type DockviewRead =
  ({ readonly kind: "dockview"; readonly dockview: DockviewLayoutJson } & LeftOut) | LayoutRefusal;

/** The hidden places read: those kept, and what was left out of them. */
export type HiddenPlacesRead =
  | ({ readonly kind: "places"; readonly places: Readonly<Record<string, PanelPlace>> } & LeftOut)
  | LayoutRefusal;

/** A saved layout read: the layout and what was left out, none (W01's file), or a refusal. */
export type SavedLayoutRead =
  | ({ readonly kind: "layout"; readonly layout: SavedLayout } & LeftOut)
  | { readonly kind: "none" }
  | LayoutRefusal;

/** A node of the grid read: kept, pruned as left empty, or refused. */
type NodeRead =
  | { readonly kind: "kept"; readonly node: DockviewNodeJson }
  | { readonly kind: "pruned" }
  | LayoutRefusal;

/** Whether `value` is a plain object, as JSON makes one, whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Whether `value` is a name the layout may hold: a string of 1 to 256 characters. */
function isName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_NAME_LENGTH;
}

/** Text from the layout as a log line quotes it: at most 64 characters, in JSON's quotes. */
function quoted(text: string): string {
  return JSON.stringify(text.length > 64 ? `${text.slice(0, 64)}…` : text);
}

/** A refusal for `reason`. */
function refused(reason: string): LayoutRefusal {
  return { kind: "refused", reason };
}

/**
 * The log's words for what a layout left out: each of the first eight panels dropped quoted, at
 * most 64 characters, then a count of the rest, then a count of the entries left out for their
 * shape, so that no layout writes more than ten lines.
 */
export function describeLeftOut(read: LeftOut): ReadonlyArray<string> {
  const named = read.dropped
    .slice(0, NAMED_DROPPED)
    .map((id) => `the panel ${quoted(id)}, which this build doesn't hold`);
  const rest = read.dropped.length - named.length;
  return [
    ...named,
    ...(rest > 0 ? [`${String(rest)} more panels this build doesn't hold`] : []),
    ...(read.leftOut > 0
      ? [
          `${String(read.leftOut)} ${read.leftOut === 1 ? "entry" : "entries"} out of the grid or out of shape`,
        ]
      : []),
  ];
}

/** Whether this build may hold the instance `id`: known, offered, and a copy its panel allows. */
function heldInstance(id: string, context: LayoutContext): boolean {
  const instance = parseInstanceId(id);
  if (instance === null) {
    return false;
  }
  const entry = catalogueEntry(instance.panel);
  return (
    panelAvailable(entry, context.developmentBuild) &&
    (instance.copy === 1 || entry.copies === "several")
  );
}

/**
 * Reads the panels: refused where one is out of shape, its entry's name not its ID, or its
 * component not its instance's panel; the instances this build can't hold dropped.
 */
function readPanels(
  value: unknown,
  context: LayoutContext,
  dropped: Set<string>,
): Map<string, DockviewPanelJson> | LayoutRefusal {
  if (!isRecord(value)) {
    return refused("its panels are not an object");
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_LAYOUT_ENTRIES) {
    return refused(`it holds more than ${String(MAX_LAYOUT_ENTRIES)} panels`);
  }
  const kept = new Map<string, DockviewPanelJson>();
  for (const [key, panel] of entries) {
    if (!isRecord(panel)) {
      return refused(`its panel ${quoted(key)} is not an object`);
    }
    const id = panel["id"];
    const contentComponent = panel["contentComponent"];
    const title = panel["title"];
    if (
      id !== key ||
      !isName(contentComponent) ||
      typeof title !== "string" ||
      title.length > MAX_NAME_LENGTH
    ) {
      return refused(`its panel ${quoted(key)} has not its ID, its component and its title`);
    }
    if (!heldInstance(key, context)) {
      dropped.add(key);
      continue;
    }
    if (parseInstanceId(key)?.panel !== contentComponent) {
      return refused(`its panel ${quoted(key)} names another panel's component`);
    }
    kept.set(key, { id: key, contentComponent, title });
  }
  return kept;
}

/** The walk of the grid: what it reads against, and what it has met so far. */
interface GridWalk {
  readonly panels: ReadonlyMap<string, DockviewPanelJson>;
  readonly dropped: Set<string>;
  /** Views of no panel the layout holds, counted. */
  missingViews: number;
  /** Popouts' boxes no window can take, left out, counted. */
  boxesLeftOut: number;
  /** The groups met, by ID, to refuse one given twice. */
  readonly groups: Set<string>;
  /** The panels placed in a group, to refuse one placed twice and to find those in none. */
  readonly placed: Set<string>;
  /** The groups the popouts came from, kept in the main grid, hidden, though left empty. */
  readonly keepEmpty: Set<string>;
  nodes: number;
}

/** A popout read: kept, with the group it names as its origin, dropped as left empty, or refused. */
type PopoutRead =
  | {
      readonly kind: "kept";
      readonly groups: { readonly data: DockviewGroupJson } | { readonly grid: DockviewGridJson };
      readonly reference: string | undefined;
      readonly position: ScreenBox | null;
    }
  | { readonly kind: "dropped" }
  | LayoutRefusal;

/** A node's size and `visible`, as Dockview saves them. */
interface NodeFrame {
  readonly size: number;
  readonly visible?: boolean;
}

/** A node's size and `visible`, or a refusal. */
function nodeFrame(node: Readonly<Record<string, unknown>>): NodeFrame | LayoutRefusal {
  const size = node["size"];
  const visible = node["visible"];
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0) {
    return refused("a node's size is not a finite length of at least 0");
  }
  if (visible !== undefined && typeof visible !== "boolean") {
    return refused("a node's visible is not true or false");
  }
  return visible === undefined ? { size } : { size, visible };
}

/**
 * The frame of a node that holds a panel: shown, whatever the layout says, since Dockview hides
 * only a node with none, and a panel hidden so would read as shown in the View menu, yet stand
 * nowhere (val-stack-2).
 */
function shownFrame(frame: NodeFrame): NodeFrame {
  return frame.visible === false ? { size: frame.size } : frame;
}

/** A group's views as kept: those of panels kept, each placed once; one of no panel counted. */
function readViews(
  group: Readonly<Record<string, unknown>>,
  walk: GridWalk,
): string[] | LayoutRefusal {
  const given = group["views"];
  if (!Array.isArray(given)) {
    return refused("a group has no list of views");
  }
  const views: ReadonlyArray<unknown> = given;
  if (views.length > MAX_LAYOUT_ENTRIES) {
    return refused(`a group holds more than ${String(MAX_LAYOUT_ENTRIES)} views`);
  }
  const kept: string[] = [];
  for (const view of views) {
    if (typeof view !== "string") {
      return refused("a group's view is not a panel's ID");
    }
    if (walk.placed.has(view)) {
      return refused(`its panel ${quoted(view)} stands in two places`);
    }
    walk.placed.add(view);
    if (walk.panels.has(view)) {
      kept.push(view);
    } else if (!walk.dropped.has(view)) {
      // A view of no panel the layout holds; one of a panel dropped goes with it, already named.
      walk.missingViews += 1;
    }
  }
  return kept;
}

/** A group read, its views those kept, none where none is; or a refusal. */
function readGroup(value: unknown, walk: GridWalk): DockviewGroupJson | LayoutRefusal {
  if (!isRecord(value)) {
    return refused("a leaf holds no group");
  }
  const id = value["id"];
  if (!isName(id)) {
    return refused("a group has no ID");
  }
  if (walk.groups.has(id)) {
    return refused(`its group ${quoted(id)} stands twice`);
  }
  walk.groups.add(id);
  const views = readViews(value, walk);
  if ("kind" in views) {
    return views;
  }
  const active = value["activeView"];
  if (active !== undefined && typeof active !== "string") {
    return refused(`its group ${quoted(id)}'s active view is not a panel's ID`);
  }
  const [first] = views;
  // The view shown where it is kept, else the first, so that every group holding one shows one.
  const shown = active !== undefined && views.includes(active) ? active : first;
  return shown === undefined ? { id, views } : { id, views, activeView: shown };
}

/**
 * A leaf read: kept, or pruned where none of its views is, but for a group a popout came from,
 * kept empty and hidden, so that Dock Back returns there (Design note 11).
 */
function readLeaf(node: Readonly<Record<string, unknown>>, walk: GridWalk): NodeRead {
  const frame = nodeFrame(node);
  if ("kind" in frame) {
    return frame;
  }
  const data = readGroup(node["data"], walk);
  if ("kind" in data) {
    return data;
  }
  if (data.views.length > 0) {
    return { kind: "kept", node: { type: "leaf", data, ...shownFrame(frame) } };
  }
  return walk.keepEmpty.has(data.id)
    ? { kind: "kept", node: { type: "leaf", data, size: frame.size, visible: false } }
    : { kind: "pruned" };
}

/** A branch's children as kept, those left empty pruned, or a refusal. */
function readChildren(
  node: Readonly<Record<string, unknown>>,
  walk: GridWalk,
  depth: number,
): DockviewNodeJson[] | LayoutRefusal {
  const given = node["data"];
  if (!Array.isArray(given)) {
    return refused("a branch holds no list of nodes");
  }
  const children: ReadonlyArray<unknown> = given;
  const kept: DockviewNodeJson[] = [];
  for (const child of children) {
    const read = readNode(child, walk, depth + 1);
    if (read.kind === "refused") {
      return read;
    }
    if (read.kind === "kept") {
      kept.push(read.node);
    }
  }
  return kept;
}

/** A branch below the root read: kept, or pruned where none of its children is. */
function readBranch(
  node: Readonly<Record<string, unknown>>,
  walk: GridWalk,
  depth: number,
): NodeRead {
  const frame = nodeFrame(node);
  if ("kind" in frame) {
    return frame;
  }
  const children = readChildren(node, walk, depth);
  if ("kind" in children) {
    return children;
  }
  if (children.length === 0) {
    return { kind: "pruned" };
  }
  const holdsPanel = children.some((child) => groupsOf(child).length > 0);
  return {
    kind: "kept",
    node: { type: "branch", data: children, ...(holdsPanel ? shownFrame(frame) : frame) },
  };
}

/** A node read, within the caps of depth and count. */
function readNode(value: unknown, walk: GridWalk, depth: number): NodeRead {
  walk.nodes += 1;
  if (walk.nodes > MAX_LAYOUT_ENTRIES) {
    return refused(`its grid holds more than ${String(MAX_LAYOUT_ENTRIES)} nodes`);
  }
  if (depth > MAX_GRID_DEPTH) {
    return refused(`its grid nests deeper than ${String(MAX_GRID_DEPTH)}`);
  }
  if (!isRecord(value)) {
    return refused("a node of its grid is not an object");
  }
  const type = value["type"];
  if (type === "leaf") {
    return readLeaf(value, walk);
  }
  if (type === "branch") {
    return readBranch(value, walk, depth);
  }
  return refused("a node of its grid is neither a leaf nor a branch");
}

/** The grid's root read: a branch, kept even when its children are pruned, or a refusal. */
function readRoot(value: unknown, walk: GridWalk): DockviewBranchJson | LayoutRefusal {
  if (!isRecord(value) || value["type"] !== "branch") {
    return refused("its grid's root is not a branch");
  }
  const frame = nodeFrame(value);
  if ("kind" in frame) {
    return frame;
  }
  const children = readChildren(value, walk, 1);
  if ("kind" in children) {
    return children;
  }
  return { type: "branch", data: children, ...frame };
}

/** Whether `value` is a length Dockview's grid can have: finite and more than 0. */
function isPositiveLength(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** A grid's frame: its record, size and orientation; or a refusal. */
function readGridFrame(
  value: unknown,
):
  | (Omit<DockviewGridJson, "root"> & { readonly grid: Readonly<Record<string, unknown>> })
  | LayoutRefusal {
  if (!isRecord(value)) {
    return refused("it has no grid");
  }
  const width = value["width"];
  const height = value["height"];
  const orientation = value["orientation"];
  if (!isPositiveLength(width) || !isPositiveLength(height)) {
    return refused("its grid's size is not finite and more than 0");
  }
  if (orientation !== "HORIZONTAL" && orientation !== "VERTICAL") {
    return refused("its grid's orientation is neither HORIZONTAL nor VERTICAL");
  }
  return { grid: value, width, height, orientation };
}

/** A popout's grid read: its size, orientation and root; or a refusal. */
function readGrid(value: unknown, walk: GridWalk): DockviewGridJson | LayoutRefusal {
  const frame = readGridFrame(value);
  if ("kind" in frame) {
    return frame;
  }
  const root = readRoot(frame.grid["root"], walk);
  if ("kind" in root) {
    return root;
  }
  return { root, width: frame.width, height: frame.height, orientation: frame.orientation };
}

/** The IDs of the groups `node` holds that show a panel. */
function groupsOf(node: DockviewNodeJson): ReadonlyArray<string> {
  if (node.type === "branch") {
    return node.data.flatMap(groupsOf);
  }
  return node.data.views.length > 0 ? [node.data.id] : [];
}

/** The IDs of every group `node` holds, those kept empty among them. */
function everyGroupOf(node: DockviewNodeJson): ReadonlyArray<string> {
  return node.type === "leaf" ? [node.data.id] : node.data.flatMap(everyGroupOf);
}

/** A popout's box read: the box, `null` for none, and whether one was left out; or a refusal. */
type BoxRead = { readonly box: ScreenBox | null; readonly leftOut: boolean } | LayoutRefusal;

/**
 * A popout's box: `null` for none, as Dockview's `Box | null`, and for four finite numbers no
 * window can take, which `parseScreenBox` refuses (a size of 0, say), left out, so that the popout
 * docks back where it came from rather than opening; refused where it is not four finite numbers.
 */
function readBox(value: unknown): BoxRead {
  if (value === undefined || value === null) {
    return { box: null, leftOut: false };
  }
  if (!isRecord(value)) {
    return refused("a popout's box is not four finite numbers");
  }
  const [left, top, width, height] = ["left", "top", "width", "height"].map((key) => value[key]);
  if (
    typeof left !== "number" ||
    typeof top !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    ![left, top, width, height].every((each) => Number.isFinite(each))
  ) {
    return refused("a popout's box is not four finite numbers");
  }
  const box = parseScreenBox({ left, top, width, height });
  return { box, leftOut: box === null };
}

/**
 * A popout read (Design note 11): its group, or its window's grid where Dockview gave one, by the
 * grid's rules; dropped where it holds no panel kept.
 *
 * @remarks
 * A popout with no box opens at none: Dockview asks for a 0 size, main denies it, and the groups
 * dock back. One group goes into the group it came from. Several go into the main grid, and
 * Dockview shows the group they came from again though it holds nothing, so a split popout with no
 * box keeps no reference to it, which the main grid then prunes.
 */
function readPopout(value: unknown, walk: GridWalk): PopoutRead {
  if (!isRecord(value)) {
    return refused("a popout is not an object");
  }
  const box = readBox(value["position"]);
  if ("kind" in box) {
    return box;
  }
  const reference = value["gridReferenceGroup"];
  if (reference !== undefined && !isName(reference)) {
    return refused("a popout's reference group is not a group's ID");
  }
  const groups = readPopoutGroups(value, walk);
  if ("kind" in groups) {
    return groups;
  }
  if (groups.held === null) {
    return { kind: "dropped" };
  }
  if (box.leftOut) {
    walk.boxesLeftOut += 1;
  }
  const split = "grid" in groups.held;
  return {
    kind: "kept",
    groups: groups.held,
    reference: split && box.box === null ? undefined : reference,
    position: box.box,
  };
}

/**
 * A popout's groups, as Dockview's `fromJSON` reads them: its grid where it has one, else its one
 * group; `null` where none of them holds a panel kept.
 */
function readPopoutGroups(
  popout: Readonly<Record<string, unknown>>,
  walk: GridWalk,
):
  | { readonly held: Extract<PopoutRead, { readonly kind: "kept" }>["groups"] | null }
  | LayoutRefusal {
  const grid = popout["grid"];
  if (grid !== undefined && grid !== null) {
    const read = readGrid(grid, walk);
    if ("kind" in read) {
      return read;
    }
    return { held: read.root.data.length === 0 ? null : { grid: read } };
  }
  const group = popout["data"];
  if (!isRecord(group)) {
    return refused("a popout holds neither a group nor a grid");
  }
  const data = readGroup(group, walk);
  if ("kind" in data) {
    return data;
  }
  return { held: data.views.length === 0 ? null : { data } };
}

/** A popout as kept: its groups, the main grid's group it came from where it has one, its box. */
function keptPopout(
  held: Extract<PopoutRead, { readonly kind: "kept" }>["groups"],
  reference: string | undefined,
  position: ScreenBox | null,
): DockviewPopoutJson {
  const place: DockviewPopoutPlaceJson =
    reference === undefined ? { position } : { gridReferenceGroup: reference, position };
  return "grid" in held ? { ...place, grid: held.grid } : { ...place, data: held.data };
}

/** The popouts read: those kept, or a refusal; none where the layout has none. */
function readPopouts(
  value: unknown,
  walk: GridWalk,
): ReadonlyArray<Extract<PopoutRead, { readonly kind: "kept" }>> | LayoutRefusal {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    return refused("its popouts are not a list");
  }
  const popouts: ReadonlyArray<unknown> = value;
  if (popouts.length > MAX_LAYOUT_ENTRIES) {
    return refused(`it holds more than ${String(MAX_LAYOUT_ENTRIES)} popouts`);
  }
  const kept: Array<Extract<PopoutRead, { readonly kind: "kept" }>> = [];
  for (const popout of popouts) {
    const read = readPopout(popout, walk);
    if (read.kind === "refused") {
      return read;
    }
    if (read.kind === "kept") {
      kept.push(read);
    }
  }
  return kept;
}

/** Reads Dockview's part, or refuses it with its reason (Design note 11). */
export function parseDockview(value: unknown, context: LayoutContext): DockviewRead {
  if (!isRecord(value)) {
    return refused("its dock layout is not an object");
  }
  const frame = readGridFrame(value["grid"]);
  if ("kind" in frame) {
    return frame;
  }
  const dropped = new Set<string>();
  const panels = readPanels(value["panels"], context, dropped);
  if ("kind" in panels) {
    return panels;
  }
  const walk: GridWalk = {
    panels,
    dropped,
    missingViews: 0,
    boxesLeftOut: 0,
    groups: new Set(),
    placed: new Set(),
    keepEmpty: new Set(),
    nodes: 1,
  };
  // The popouts first, so that the main grid keeps the groups they came from.
  const popouts = readPopouts(value["popoutGroups"], walk);
  if ("kind" in popouts) {
    return popouts;
  }
  for (const { reference } of popouts) {
    if (reference !== undefined) {
      walk.keepEmpty.add(reference);
    }
  }
  const root = readRoot(frame.grid["root"], walk);
  if ("kind" in root) {
    return root;
  }
  const grid: DockviewGridJson = {
    root,
    width: frame.width,
    height: frame.height,
    orientation: frame.orientation,
  };
  // A panel in no group of the grid or a popout, a floating or an edge group's, is left out, and
  // counted.
  const kept = new Map([...panels].filter(([id]) => walk.placed.has(id)));
  // The groups that show a panel, the main grid's and the popouts', which the active group may be.
  const groups = new Set([
    ...groupsOf(grid.root),
    ...popouts.flatMap(({ groups: held }) =>
      "grid" in held ? groupsOf(held.grid.root) : [held.data.id],
    ),
  ]);
  // A popout names the group it came from where the main grid keeps it, else none, so that Dock
  // Back takes Dockview's own way.
  const mainGroups = new Set(everyGroupOf(grid.root));
  const popoutGroups = popouts.map(({ groups: held, reference, position }) =>
    keptPopout(
      held,
      reference !== undefined && mainGroups.has(reference) ? reference : undefined,
      position,
    ),
  );
  const activeGroup = value["activeGroup"];
  const dockview: DockviewLayoutJson = {
    grid,
    panels: Object.fromEntries(kept),
    ...(typeof activeGroup === "string" && groups.has(activeGroup) ? { activeGroup } : {}),
    ...(popoutGroups.length > 0 ? { popoutGroups } : {}),
  };
  return {
    kind: "dockview",
    dockview,
    dropped: [...dropped],
    leftOut: walk.missingViews + walk.boxesLeftOut + (panels.size - kept.size),
  };
}

/** A neighbour read: `null` for none, `undefined` where it is out of shape. */
function readNeighbour(value: unknown): PanelNeighbour | null | undefined {
  if (value === null) {
    return null;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  const kind = value["kind"];
  const panel = value["panel"];
  const side = value["side"];
  if (typeof panel !== "string" || parseInstanceId(panel) === null) {
    return undefined;
  }
  if (kind === "tab" && (side === "before" || side === "after")) {
    return { kind, panel, side };
  }
  if (
    kind === "split" &&
    (side === "left" || side === "right" || side === "above" || side === "below")
  ) {
    return { kind, panel, side };
  }
  return undefined;
}

/**
 * A place's window read (plan W03, W03.T8): the main window's, or a popout's with its box where
 * `parseScreenBox` takes it, else the main window's with the box dropped; `undefined` where it is
 * out of shape.
 */
function readWindow(
  value: unknown,
): { readonly window: PanelWindowPlace; readonly boxDropped: boolean } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const kind = value["kind"];
  if (kind === "main") {
    return { window: { kind }, boxDropped: false };
  }
  if (kind !== "popout") {
    return undefined;
  }
  const box = parseScreenBox(value["box"]);
  return box === null
    ? { window: { kind: "main" }, boxDropped: true }
    : { window: { kind, box }, boxDropped: false };
}

/** A place read, with whether its popout's box was dropped; `undefined` where it is out of shape. */
function readPlace(
  value: unknown,
): { readonly place: PanelPlace; readonly boxDropped: boolean } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const group = value["group"];
  const index = value["index"];
  const neighbour = readNeighbour(value["neighbour"]);
  const window = readWindow(value["window"]);
  if (
    !isName(group) ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    neighbour === undefined ||
    window === undefined
  ) {
    return undefined;
  }
  return {
    place: { group, index, neighbour, window: window.window },
    boxDropped: window.boxDropped,
  };
}

/**
 * Reads the hidden places: refused unless an object of at most {@link MAX_LAYOUT_ENTRIES}; a
 * place of a panel this build can't hold is dropped, and one of a further copy (whose state goes
 * when it is hidden) or out of shape is left out and counted. A popout place keeps its window's
 * box (plan W03, W03.T8), and one whose box a window can't take keeps the rest, in the main
 * window, its box counted as left out.
 *
 * @param value - The places, or `undefined` or `null` for none.
 */
export function parseHiddenPlaces(value: unknown, context: LayoutContext): HiddenPlacesRead {
  if (value === undefined || value === null) {
    return { kind: "places", places: {}, dropped: [], leftOut: 0 };
  }
  if (!isRecord(value)) {
    return refused("its hidden places are not an object");
  }
  const entries = Object.entries(value);
  if (entries.length > MAX_LAYOUT_ENTRIES) {
    return refused(`it holds more than ${String(MAX_LAYOUT_ENTRIES)} hidden places`);
  }
  const places: Record<string, PanelPlace> = {};
  const dropped: string[] = [];
  let leftOut = 0;
  for (const [panel, given] of entries) {
    const read = readPlace(given);
    if (!heldInstance(panel, context)) {
      dropped.push(panel);
    } else if (isPanelId(panel) && read !== undefined) {
      places[panel] = read.place;
      leftOut += read.boxDropped ? 1 : 0;
    } else {
      leftOut += 1;
    }
  }
  return { kind: "places", places, dropped, leftOut };
}

/**
 * Reads a saved layout: `layout.json`'s dock members, or the renderer's `saveLayout`. Another
 * version, a Dockview part or hidden places out of shape, a lock that is not a boolean (plan
 * W04, Design note 12), or a base preset that is not a preset's name (plan W06, Design note 8),
 * refuses it; a file with no Dockview part, W01's, or a `null` one, has none, and one with no lock
 * is unlocked.
 *
 * @remarks
 * Its previous layout (plan W06, Design note 7) is read by the same rules but its own `previous`,
 * which is dropped, so that it stays one deep. A previous layout out of shape is left out, and
 * counted, rather than refusing the layout it stands behind. A file without `previous` or
 * `basePreset`, W02's and W04's, reads both as none.
 */
export function parseSavedLayout(value: unknown, context: LayoutContext): SavedLayoutRead {
  const read = readLayout(value, context);
  if (read.kind !== "layout") {
    return read;
  }
  const given = isRecord(value) ? value["previous"] : undefined;
  const previous =
    given === undefined || given === null
      ? ({ kind: "none" } as const)
      : readLayout(given, context);
  // One deep: the previous layout's own previous one, which `readLayout` gives as none, is dropped.
  let behind: PreviousLayout | null = null;
  if (previous.kind === "layout") {
    const { previous: _ownPrevious, ...rest } = previous.layout;
    behind = rest;
  }
  return {
    kind: "layout",
    layout: { ...read.layout, previous: behind },
    dropped: [
      ...new Set([...read.dropped, ...(previous.kind === "layout" ? previous.dropped : [])]),
    ],
    leftOut:
      read.leftOut +
      (previous.kind === "layout" ? previous.leftOut : 0) +
      (previous.kind === "refused" ? 1 : 0),
  };
}

/** A saved layout read with no previous layout: the one {@link parseSavedLayout} reads twice. */
function readLayout(value: unknown, context: LayoutContext): SavedLayoutRead {
  if (!isRecord(value)) {
    return refused("it is not an object");
  }
  const version = value["version"];
  if (version !== 1) {
    return refused(
      typeof version === "number"
        ? `its version is ${String(version)}, not 1`
        : "it has no version number",
    );
  }
  // None: W01's file, or one the store wrote before the dock saved a layout.
  if (value["dockview"] === undefined || value["dockview"] === null) {
    return { kind: "none" };
  }
  const dockview = parseDockview(value["dockview"], context);
  if (dockview.kind === "refused") {
    return dockview;
  }
  const hidden = parseHiddenPlaces(value["hiddenPlaces"], context);
  if (hidden.kind === "refused") {
    return hidden;
  }
  const activePreset = value["activePreset"] ?? null;
  // A preset's name by the rule, so that an imported file's can become its base preset (plan W06).
  if (activePreset !== null && (typeof activePreset !== "string" || !isPresetName(activePreset))) {
    return refused("its active preset is not a preset's name");
  }
  const basePreset = value["basePreset"] ?? null;
  if (basePreset !== null && (typeof basePreset !== "string" || !isPresetName(basePreset))) {
    return refused("its base preset is not a preset's name");
  }
  // A file without the lock is unlocked, so W02's files stay valid; any other value that isn't a
  // boolean, `null` among them, fails the file (plan W04, Design note 12).
  const given = value["locked"];
  const locked = given === undefined ? false : given;
  if (typeof locked !== "boolean") {
    return refused("its lock is not true or false");
  }
  return {
    kind: "layout",
    layout: {
      version: 1,
      dockview: dockview.dockview,
      hiddenPlaces: hidden.places,
      activePreset,
      locked,
      basePreset,
      previous: null,
    },
    dropped: [...new Set([...dockview.dropped, ...hidden.dropped])],
    leftOut: dockview.leftOut + hidden.leftOut,
  };
}
