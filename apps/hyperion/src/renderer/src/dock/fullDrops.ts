/**
 * A full group's refusal of a drop into its strip (plan W07, W07.T2.b, Design note 8; the ruling of
 * 2026-12-10: full at its current width, the refusal saying why).
 *
 * @remarks
 * A drop never narrows groups the operator didn't touch, so a tab that would not fit a group's
 * strip is kept out of it, and a drop on the group's edge, which splits it, is taken. Dockview's
 * group-level `locked` is not used: it refuses a reorder within the group too (`tab.ts`).
 */

import type { DockviewGroupDropLocation, DockviewGroupPanel, Position } from "dockview-react";

import type { DockAnnouncer } from "./announcer";
import { groupHolds } from "./groupFocus";
import { isNode, type TabStrips } from "./tabStrip";

/** The words a refused drop shows over the full group, and announces (Design note 8). */
export const TAB_STRIP_FULL = "TAB STRIP FULL: drop on an edge to split the group";

/** A drag's payload, Dockview's `PanelTransfer`, as the refusal reads it. */
export interface DragTransfer {
  readonly viewId: string;
  readonly groupId: string;
  /** The panel dragged, or `null` for a whole group. */
  readonly panelId: string | null;
}

/**
 * An overlay about to show or a drop about to land, as the refusal reads Dockview's
 * `DockviewWillShowOverlayLocationEvent` and `DockviewWillDropEvent`.
 */
export interface DropEvent {
  readonly kind: DockviewGroupDropLocation;
  readonly position: Position;
  readonly group: DockviewGroupPanel | undefined;
  /** The drag's own event, whose target is what stands under the pointer. */
  readonly nativeEvent: { readonly target: EventTarget | null };
  readonly getData: () => DragTransfer | undefined;
  readonly preventDefault: () => void;
}

/** The dock as the refusal reads it: Dockview's API, its drag and drop events and its lookups. */
export interface DropSource {
  /** The dock's own ID, which a drag of its own carries as its `viewId`. */
  readonly id: string;
  readonly onWillShowOverlay: (listener: (event: DropEvent) => void) => { dispose(): void };
  readonly onWillDrop: (listener: (event: DropEvent) => void) => { dispose(): void };
  readonly onWillDragPanel: (listener: () => void) => { dispose(): void };
  readonly onWillDragGroup: (listener: () => void) => { dispose(): void };
  readonly getPanel: (
    id: string,
  ) => { readonly id: string; readonly title: string | undefined } | undefined;
  readonly groups: ReadonlyArray<DockviewGroupPanel>;
}

/** Where over a group the refusal's words stand: over its strip, or over its content. */
type RefusedArea = "strip" | "content";

/** The refusal's words standing over a group, and the end of their listeners. */
interface Standing {
  readonly group: DockviewGroupPanel;
  readonly area: RefusedArea;
  readonly element: HTMLElement;
  readonly stop: () => void;
}

/** The titles a drag would add to a group: its panel's, or every panel's of a dragged group. */
function draggedTitles(source: DropSource, data: DragTransfer): ReadonlyArray<string> | null {
  if (data.panelId !== null) {
    const panel = source.getPanel(data.panelId);
    return panel === undefined ? null : [panel.title ?? panel.id];
  }
  const group = source.groups.find((each) => each.id === data.groupId);
  return group === undefined ? null : group.panels.map((panel) => panel.title ?? panel.id);
}

/**
 * The area of a group a drop would put a tab into: its strip for a tab or the header's empty
 * space, its content for the centre; none for a side, which splits the group.
 */
function intoArea(event: DropEvent): RefusedArea | null {
  let area: RefusedArea | null;
  switch (event.kind) {
    case "tab":
    case "header_space":
      area = "strip";
      break;
    case "content":
      area = event.position === "center" ? "content" : null;
      break;
    case "edge":
      area = null;
      break;
  }
  return area;
}

/** `group`'s header row, which its strip, its empty space and its actions share. */
function headerRowOf(group: DockviewGroupPanel): HTMLElement | null {
  return group.model.tabsListElement.closest<HTMLElement>(".dv-tabs-and-actions-container");
}

/**
 * Where the refusal's words stand over `group`, CSS px in its window, and whether they may grow
 * below it: over its content, or, for its strip, from its tabs to the end of the header's empty
 * space, past neither its actions nor a popout's status line, from the row's top down.
 */
function boxOver(
  group: DockviewGroupPanel,
  area: RefusedArea,
): { readonly box: DOMRect; readonly grows: boolean } {
  const header = headerRowOf(group);
  if (area === "content" || header === null) {
    const content = group.element.querySelector<HTMLElement>(".dv-content-container");
    return { box: (content ?? group.element).getBoundingClientRect(), grows: false };
  }
  const row = header.getBoundingClientRect();
  const tabs = group.model.tabsListElement.getBoundingClientRect();
  const end =
    header.querySelector<HTMLElement>(":scope > .dv-void-container")?.getBoundingClientRect()
      .right ?? tabs.right;
  return { box: new DOMRect(tabs.left, row.top, end - tabs.left, row.height), grows: true };
}

/**
 * The refusal's words in `document`: its state and colon tracked as an annunciation is, its
 * sentence untracked, as `StatusText` sets a status (the guide's Typography).
 */
function refusalWords(document: Document): HTMLElement {
  const words = document.createElement("p");
  words.className = "dock-drop-refusal__words";
  const end = TAB_STRIP_FULL.indexOf(":") + 1;
  const state = document.createElement("span");
  state.className = "status-text__state";
  state.textContent = TAB_STRIP_FULL.slice(0, end);
  const sentence = document.createElement("span");
  sentence.className = "status-text__sentence";
  sentence.textContent = TAB_STRIP_FULL.slice(end);
  words.append(state, sentence);
  return words;
}

/**
 * Refuses a drop into a full group's strip in every window (Design note 8): Dockview's overlay for
 * a full group's tab, header space and centre is prevented, which clears its drop target, and so
 * is the drop itself, a drop on the header's empty space arriving as a tab at the end.
 *
 * @remarks
 * A group is full for the titles the drag would add ({@link TabStrips.full}): its panel's, or every
 * panel's of a dragged group. A reorder within the group passes, as does a drag of another dock's.
 * A drop on a group's edge splits it, and is taken; one on the dock's own edge is taken too, but
 * where it stands over a full strip, which is refused as the strip is.
 *
 * While the drag stands over a refused strip or centre, {@link TAB_STRIP_FULL} stands where the
 * overlay would, in the group's own document; it goes when the drag leaves the group, is dropped
 * or ends. The first refusal of a drag also announces it.
 *
 * @returns Its end.
 */
export function refuseFullDrops(
  source: DropSource,
  strips: Pick<TabStrips, "full">,
  announcer: Pick<DockAnnouncer, "announce">,
): () => void {
  let standing: Standing | null = null;
  // Whether this drag's refusal has been announced: each new drag starts unannounced.
  let announced = false;

  const leave = (): void => {
    standing?.stop();
    standing = null;
  };

  const stand = (group: DockviewGroupPanel, area: RefusedArea): void => {
    if (standing?.group !== group || standing.area !== area) {
      leave();
      const { ownerDocument: document } = group.element;
      const element = document.createElement("div");
      element.className = "dock-drop-refusal";
      element.append(refusalWords(document));
      document.body.append(element);
      // The drag leaving the group, or its end, takes the words away, in whichever window; a GPU
      // panel's content stands beside the grid (`groupFocus.ts`), and Dockview's drop target hears
      // a drag over it.
      const left = (event: DragEvent): void => {
        if (!isNode(event.relatedTarget) || !groupHolds(group, event.relatedTarget)) {
          leave();
        }
      };
      const ended = (): void => {
        leave();
      };
      const ends = ["drop", "dragend", "pointerup", "pointercancel"] as const;
      document.addEventListener("dragleave", left, true);
      for (const type of ends) {
        document.addEventListener(type, ended, true);
      }
      standing = {
        group,
        area,
        element,
        stop: () => {
          element.remove();
          document.removeEventListener("dragleave", left, true);
          for (const type of ends) {
            document.removeEventListener(type, ended, true);
          }
        },
      };
    }
    // Where the overlay would stand, as the group now lies in its window; over the strip it grows
    // down into the group as its words wrap, never above the group.
    const { box, grows } = boxOver(group, area);
    const height = `${String(box.height)}px`;
    Object.assign(standing.element.style, {
      left: `${String(box.left)}px`,
      top: `${String(box.top)}px`,
      width: `${String(box.width)}px`,
      height: grows ? "" : height,
      minHeight: grows ? height : "",
    });
  };

  // The group whose header row stands under the pointer, for a drop on the dock's own edge: its
  // band runs along the top of the top row's strips, and Dockview's root target, which listens in
  // the capture phase and so hears every drag first, takes a drag there (the review).
  const stripUnder = (target: EventTarget | null): DockviewGroupPanel | undefined =>
    isNode(target)
      ? source.groups.find((each) => headerRowOf(each)?.contains(target) === true)
      : undefined;

  // The group a drop of `event` would put tabs into that its strip has no room for, or none. A drop
  // on the dock's edge over a strip is a drop on that strip.
  const refusedIn = (event: DropEvent): { group: DockviewGroupPanel; area: RefusedArea } | null => {
    const under = event.kind === "edge" ? stripUnder(event.nativeEvent.target) : undefined;
    const group = under ?? event.group;
    const data = event.getData();
    const area = under === undefined ? intoArea(event) : "strip";
    if (group === undefined || data === undefined || area === null) {
      return null;
    }
    if (data.viewId !== source.id || data.groupId === group.id) {
      return null;
    }
    const titles = draggedTitles(source, data);
    return titles !== null && strips.full(group, titles) ? { group, area } : null;
  };

  const refuse = (): void => {
    if (!announced) {
      announced = true;
      announcer.announce(TAB_STRIP_FULL);
    }
  };

  const listening = [
    source.onWillDragPanel(() => {
      announced = false;
    }),
    source.onWillDragGroup(() => {
      announced = false;
    }),
    source.onWillShowOverlay((event) => {
      const refused = refusedIn(event);
      if (refused === null) {
        leave();
        return;
      }
      event.preventDefault();
      stand(refused.group, refused.area);
      refuse();
    }),
    source.onWillDrop((event) => {
      if (refusedIn(event) !== null) {
        event.preventDefault();
        refuse();
      }
      leave();
    }),
  ];

  return () => {
    for (const each of listening) {
      each.dispose();
    }
    leave();
  };
}
