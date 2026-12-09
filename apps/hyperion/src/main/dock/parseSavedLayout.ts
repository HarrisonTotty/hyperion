/**
 * Reads the dock's saved layout from `unknown` (plan W02, W02.T8.a; Design notes 11 and 13): the
 * dock's members of `layout.json`, and the layout the renderer hands `saveLayout`.
 *
 * @remarks
 * Pure, importing only the catalogue, so that it is tested in Node. 8.11.1's `validate.ts` is
 * commented out and `fromJSON` checks only the root's shape and the groups' IDs, so every check
 * here is the parser's own. Of Dockview's part it keeps the grid's size and orientation and a branch
 * root; each node's type, data, size and `visible`; each group's ID, views and active view; each
 * panel's ID, component and title; and the active group where it names a group kept. Floating,
 * popout and edge groups are left out (W03 adds the popouts). A panel unknown, unavailable in this
 * build or a further copy of a one-copy panel is dropped from the panels, the views and the hidden
 * places, groups and branches left empty are pruned, and each dropped instance is named in
 * `dropped`, which the store's notes log. Anything else out of shape refuses the dock part whole.
 */

import type {
  DockviewBranchJson,
  DockviewGroupJson,
  DockviewLayoutJson,
  DockviewNodeJson,
  DockviewPanelJson,
  PanelNeighbour,
  PanelPlace,
  SavedLayout,
} from "../../preload/api";
import {
  catalogueEntry,
  isPanelId,
  panelAvailable,
  parseInstanceId,
} from "../../renderer/src/dock/catalogue";

/** What a layout is read against: the build, which decides the panels it may hold. */
export interface LayoutContext {
  /** A development build: `!app.isPackaged`, which offers the development panels. */
  readonly developmentBuild: boolean;
}

/** The deepest the grid may nest, branches and leaves counted, before it is refused. */
export const MAX_GRID_DEPTH = 32;

/** The most nodes the grid may hold, before it is refused. */
export const MAX_GRID_NODES = 512;

/** The longest a group's ID, a preset's name or a title may be, characters. */
const MAX_NAME_LENGTH = 256;

/** A refusal: the dock part is out of shape. */
export interface LayoutRefusal {
  readonly kind: "refused";
  readonly reason: string;
}

/** Dockview's part read: what is kept, and the instances dropped from it. */
export type DockviewRead =
  | {
      readonly kind: "dockview";
      readonly dockview: DockviewLayoutJson;
      readonly dropped: ReadonlyArray<string>;
    }
  | LayoutRefusal;

/** The hidden places read: those kept, and the panels dropped from them. */
export type HiddenPlacesRead =
  | {
      readonly kind: "places";
      readonly places: Readonly<Record<string, PanelPlace>>;
      readonly dropped: ReadonlyArray<string>;
    }
  | LayoutRefusal;

/** A saved layout read: the layout and what was dropped, none (W01's file), or a refusal. */
export type SavedLayoutRead =
  | {
      readonly kind: "layout";
      readonly layout: SavedLayout;
      readonly dropped: ReadonlyArray<string>;
    }
  | { readonly kind: "none" }
  | LayoutRefusal;

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Whether `value` is a name the layout may hold: a string of 1 to 256 characters. */
function isName(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= MAX_NAME_LENGTH;
}

/** Text from the layout as a reason quotes it: at most 64 characters, in JSON's quotes. */
function quoted(text: string): string {
  return JSON.stringify(text.length > 64 ? `${text.slice(0, 64)}…` : text);
}

/**
 * The walk's refusal, thrown at the first member out of shape and caught by {@link parseDockview},
 * which answers it as a {@link LayoutRefusal}: it never leaves this module.
 */
class Refused extends Error {
  override readonly name = "Refused";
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
): Map<string, DockviewPanelJson> {
  if (!isRecord(value)) {
    throw new Refused("its panels are not an object");
  }
  const kept = new Map<string, DockviewPanelJson>();
  for (const [key, panel] of Object.entries(value)) {
    if (!isRecord(panel)) {
      throw new Refused(`its panel ${quoted(key)} is not an object`);
    }
    const id = panel["id"];
    const contentComponent = panel["contentComponent"];
    const title = panel["title"];
    if (id !== key || !isName(contentComponent) || typeof title !== "string") {
      throw new Refused(`its panel ${quoted(key)} has not its ID, its component and its title`);
    }
    if (!heldInstance(key, context)) {
      dropped.add(key);
      continue;
    }
    if (parseInstanceId(key)?.panel !== contentComponent) {
      throw new Refused(`its panel ${quoted(key)} names another panel's component`);
    }
    kept.set(key, { id: key, contentComponent, title });
  }
  return kept;
}

/** The walk of the grid: what it reads against, and what it has met so far. */
interface GridWalk {
  readonly panels: ReadonlyMap<string, DockviewPanelJson>;
  readonly dropped: Set<string>;
  /** The groups met, by ID, to refuse one given twice. */
  readonly groups: Set<string>;
  /** The panels placed in a group, to refuse one placed twice and to find those in none. */
  readonly placed: Set<string>;
  nodes: number;
}

/** A node's size and `visible`, refused out of shape. */
function nodeFrame(node: Readonly<Record<string, unknown>>): {
  readonly size: number;
  readonly visible?: boolean;
} {
  const size = node["size"];
  const visible = node["visible"];
  if (typeof size !== "number" || !Number.isFinite(size) || size < 0) {
    throw new Refused("a node's size is not a finite length of at least 0");
  }
  if (visible !== undefined && typeof visible !== "boolean") {
    throw new Refused("a node's visible is not true or false");
  }
  return visible === undefined ? { size } : { size, visible };
}

/** A group's views as kept: those of panels kept, each placed once; dropped ones noted. */
function readViews(group: Readonly<Record<string, unknown>>, walk: GridWalk): string[] {
  const given = group["views"];
  if (!Array.isArray(given)) {
    throw new Refused("a group has no list of views");
  }
  const views: ReadonlyArray<unknown> = given;
  const kept: string[] = [];
  for (const view of views) {
    if (typeof view !== "string") {
      throw new Refused("a group's view is not a panel's ID");
    }
    if (walk.placed.has(view)) {
      throw new Refused(`its panel ${quoted(view)} stands in two places`);
    }
    walk.placed.add(view);
    if (walk.panels.has(view)) {
      kept.push(view);
    } else {
      // A view of a panel dropped, or of none the layout holds.
      walk.dropped.add(view);
    }
  }
  return kept;
}

/** A leaf as kept, or `null` where none of its views is. */
function readLeaf(
  node: Readonly<Record<string, unknown>>,
  walk: GridWalk,
): DockviewNodeJson | null {
  const frame = nodeFrame(node);
  const group = node["data"];
  if (!isRecord(group)) {
    throw new Refused("a leaf holds no group");
  }
  const id = group["id"];
  if (!isName(id)) {
    throw new Refused("a group has no ID");
  }
  if (walk.groups.has(id)) {
    throw new Refused(`its group ${quoted(id)} stands twice`);
  }
  walk.groups.add(id);
  const views = readViews(group, walk);
  if (views.length === 0) {
    return null;
  }
  const active = group["activeView"];
  if (active !== undefined && typeof active !== "string") {
    throw new Refused(`its group ${quoted(id)}'s active view is not a panel's ID`);
  }
  const data: DockviewGroupJson = {
    id,
    views,
    // The view shown where it is kept, else the first, so that every group shows one.
    activeView: active !== undefined && views.includes(active) ? active : (views[0] ?? ""),
  };
  return { type: "leaf", data, ...frame };
}

/** A branch as kept, or `null` where none of its children is, unless it is the root. */
function readBranch(
  node: Readonly<Record<string, unknown>>,
  walk: GridWalk,
  depth: number,
  root: boolean,
): DockviewBranchJson | null {
  const frame = nodeFrame(node);
  const given = node["data"];
  if (!Array.isArray(given)) {
    throw new Refused("a branch holds no list of nodes");
  }
  const children: ReadonlyArray<unknown> = given;
  const kept: DockviewNodeJson[] = [];
  for (const child of children) {
    const read = readNode(child, walk, depth + 1);
    if (read !== null) {
      kept.push(read);
    }
  }
  return kept.length === 0 && !root ? null : { type: "branch", data: kept, ...frame };
}

/** A node as kept, or `null` where it is pruned. */
function readNode(value: unknown, walk: GridWalk, depth: number): DockviewNodeJson | null {
  walk.nodes += 1;
  if (walk.nodes > MAX_GRID_NODES) {
    throw new Refused(`its grid holds more than ${String(MAX_GRID_NODES)} nodes`);
  }
  if (depth > MAX_GRID_DEPTH) {
    throw new Refused(`its grid nests deeper than ${String(MAX_GRID_DEPTH)}`);
  }
  if (!isRecord(value)) {
    throw new Refused("a node of its grid is not an object");
  }
  const type = value["type"];
  if (type === "leaf") {
    return readLeaf(value, walk);
  }
  if (type === "branch") {
    return readBranch(value, walk, depth, false);
  }
  throw new Refused("a node of its grid is neither a leaf nor a branch");
}

/** Whether `value` is a length Dockview's grid can have: finite and more than 0. */
function isPositiveLength(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** Reads Dockview's part, or refuses it with its reason (Design note 11). */
export function parseDockview(value: unknown, context: LayoutContext): DockviewRead {
  try {
    if (!isRecord(value)) {
      throw new Refused("its dock layout is not an object");
    }
    const grid = value["grid"];
    if (!isRecord(grid)) {
      throw new Refused("it has no grid");
    }
    const width = grid["width"];
    const height = grid["height"];
    const orientation = grid["orientation"];
    if (!isPositiveLength(width) || !isPositiveLength(height)) {
      throw new Refused("its grid's size is not finite and more than 0");
    }
    if (orientation !== "HORIZONTAL" && orientation !== "VERTICAL") {
      throw new Refused("its grid's orientation is neither HORIZONTAL nor VERTICAL");
    }
    const root = grid["root"];
    if (!isRecord(root) || root["type"] !== "branch") {
      throw new Refused("its grid's root is not a branch");
    }
    const dropped = new Set<string>();
    const panels = readPanels(value["panels"], context, dropped);
    const walk: GridWalk = { panels, dropped, groups: new Set(), placed: new Set(), nodes: 1 };
    const tree = readBranch(root, walk, 1, true);
    if (tree === null) {
      throw new Refused("its grid's root is not a branch");
    }
    // A panel in no group of the grid, a floating or an edge group's, is left out.
    const kept = new Map([...panels].filter(([id]) => walk.placed.has(id)));
    for (const id of panels.keys()) {
      if (!kept.has(id)) {
        dropped.add(id);
      }
    }
    const keptGroups = new Set<string>();
    const collect = (node: DockviewNodeJson): void => {
      if (node.type === "leaf") {
        keptGroups.add(node.data.id);
      } else {
        node.data.forEach(collect);
      }
    };
    collect(tree);
    const activeGroup = value["activeGroup"];
    const dockview: DockviewLayoutJson = {
      grid: { root: tree, width, height, orientation },
      panels: Object.fromEntries(kept),
      ...(typeof activeGroup === "string" && keptGroups.has(activeGroup) ? { activeGroup } : {}),
    };
    return { kind: "dockview", dockview, dropped: [...dropped] };
  } catch (error: unknown) {
    if (error instanceof Refused) {
      return { kind: "refused", reason: error.message };
    }
    throw error;
  }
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

/** A place read, or `undefined` where it is out of shape. */
function readPlace(value: unknown): PanelPlace | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const group = value["group"];
  const index = value["index"];
  const neighbour = readNeighbour(value["neighbour"]);
  const window = value["window"];
  if (
    !isName(group) ||
    typeof index !== "number" ||
    !Number.isInteger(index) ||
    index < 0 ||
    neighbour === undefined ||
    !isRecord(window) ||
    window["kind"] !== "main"
  ) {
    return undefined;
  }
  return { group, index, neighbour, window: { kind: "main" } };
}

/**
 * Reads the hidden places: refused unless an object; a place of a panel this build can't hold, of a
 * further copy (whose state goes when it is hidden), or out of shape is dropped.
 *
 * @param value - The places, or `undefined` for none.
 */
export function parseHiddenPlaces(value: unknown, context: LayoutContext): HiddenPlacesRead {
  if (value === undefined) {
    return { kind: "places", places: {}, dropped: [] };
  }
  if (!isRecord(value)) {
    return { kind: "refused", reason: "its hidden places are not an object" };
  }
  const places: Record<string, PanelPlace> = {};
  const dropped: string[] = [];
  for (const [panel, given] of Object.entries(value)) {
    const place = readPlace(given);
    if (isPanelId(panel) && heldInstance(panel, context) && place !== undefined) {
      places[panel] = place;
    } else {
      dropped.push(panel);
    }
  }
  return { kind: "places", places, dropped };
}

/**
 * Reads a saved layout: `layout.json`'s dock members, or the renderer's `saveLayout`. Another
 * version, or a Dockview part or hidden places out of shape, refuses it; a file with no Dockview
 * part, W01's, or a `null` one, has none.
 */
export function parseSavedLayout(value: unknown, context: LayoutContext): SavedLayoutRead {
  if (!isRecord(value)) {
    return { kind: "refused", reason: "it is not an object" };
  }
  const version = value["version"];
  if (version !== 1) {
    return {
      kind: "refused",
      reason:
        typeof version === "number"
          ? `its version is ${String(version)}, not 1`
          : "it has no version number",
    };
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
  if (activePreset !== null && !isName(activePreset)) {
    return { kind: "refused", reason: "its active preset is not a name" };
  }
  return {
    kind: "layout",
    layout: { version: 1, dockview: dockview.dockview, hiddenPlaces: hidden.places, activePreset },
    dropped: [...new Set([...dockview.dropped, ...hidden.dropped])],
  };
}
