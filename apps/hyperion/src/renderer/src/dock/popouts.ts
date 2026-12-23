/**
 * Popping out and docking back (plan W03, Design notes 7 to 9): the dock's popout page, Pop Out and
 * Dock Back of a tab or a group, and the dock's watch of its popouts' windows.
 *
 * @remarks
 * A popout is a window Dockview opens with `window.open` on {@link POPOUT_URL}, which main allows
 * under Dockview's name for it (`main/popouts.ts`). Its name, the `window.open` target, is read off
 * the window itself, never derived from a group's ID: a popout restored without its grid reference
 * opens under a new ID while its group keeps the saved one (Design note 2).
 */

import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";

import type { DockApi, PopoutReport, ScreenBox } from "../../../preload/api";
import { catalogueEntry, parseInstanceId } from "./catalogue";
import { openDockDocument } from "./dockDocuments";
import { focusTab, handFocusOn } from "./dockKeys";
import type { DockViews } from "./gpu/dockViews";

/**
 * The popout page, Dockview's default, which resolves on the page's own origin: the dev server's
 * or `app://hyperion` (Design note 1).
 */
export const POPOUT_URL = "/popout.html";

/** What Pop Out and Dock Back act on: a tab's panel, or a whole group. */
export type PopoutItem = IDockviewPanel | DockviewGroupPanel;

/** Whether `item` is a group, which holds panels, rather than a panel. */
function isGroup(item: PopoutItem): item is DockviewGroupPanel {
  return "panels" in item;
}

/** The group `item` stands in, or is. */
function groupOf(item: PopoutItem): DockviewGroupPanel {
  return isGroup(item) ? item : item.group;
}

/** The popout window `group` stands in, or `null` for a group of the main window. */
export function popoutWindowOf(group: DockviewGroupPanel): Window | null {
  const location = group.api.location;
  return location.type === "popout" ? location.getWindow() : null;
}

/**
 * The name of the popout window `group` stands in, its `window.open` target, by which main knows
 * it, or `null` for a group of the main window.
 */
export function popoutNameOf(group: DockviewGroupPanel): string | null {
  return popoutWindowOf(group)?.name ?? null;
}

/**
 * The box `item` takes on the desktop, DIP: its group's box in its own window, from that window's
 * top left (Design note 8), since Dockview's default adds the opener's `screenX` to a box measured
 * in a popout.
 */
export function popoutBox(item: PopoutItem): ScreenBox {
  const element = groupOf(item).element;
  const view = element.ownerDocument.defaultView;
  const rect = element.getBoundingClientRect();
  return {
    left: (view?.screenX ?? 0) + rect.left,
    top: (view?.screenY ?? 0) + rect.top,
    width: rect.width,
    height: rect.height,
  };
}

/** The groups a popout is opening from, its window not yet loaded. */
const opening = new Set<DockviewGroupPanel>();

/** What hears a popout begin or end opening. */
const openingListeners = new Set<() => void>();

/** Marks a popout from `group` as opening, or as opened, and tells every listener. */
function setOpening(group: DockviewGroupPanel, isOpening: boolean): void {
  if (isOpening) {
    opening.add(group);
  } else {
    opening.delete(group);
  }
  for (const listener of openingListeners) {
    listener();
  }
}

/**
 * Whether a popout from `item`'s group is opening, its window not yet loaded: the group's header
 * action reads `PENDING` meanwhile, `POP OUT` in the main grid and `DOCK BACK` in a popout, and
 * nothing more of the group pops out or docks back.
 */
export function isPopoutOpening(item: PopoutItem): boolean {
  return opening.has(groupOf(item));
}

/**
 * Registers `listener` for every popout that begins or ends opening.
 *
 * @returns Its removal.
 */
export function onPopoutOpening(listener: () => void): () => void {
  openingListeners.add(listener);
  return () => {
    openingListeners.delete(listener);
  };
}

/**
 * What each dock, by its API's `id`, hears of a pop out whose window did not open: a tab's menu
 * and a group's header pop out through APIs of their own on the one dock, which share its `id`
 * alone.
 */
const failureWatchers = new Map<string, (item: PopoutItem) => void>();

/**
 * Tells `onFailed` of each pop out in the dock of `api` whose window did not open, whichever way it
 * was asked for: the keyboard move's `POP OUT`, a tab's menu, a group's header or a tear-out (the
 * val-w03-t2 ruling; val-stack-3). By then Dockview has put the item back where it was.
 *
 * @returns Its end.
 */
export function watchPopoutFailures(
  api: Pick<DockviewApi, "id">,
  onFailed: (item: PopoutItem) => void,
): () => void {
  const dock = api.id;
  failureWatchers.set(dock, onFailed);
  return () => {
    if (failureWatchers.get(dock) === onFailed) {
      failureWatchers.delete(dock);
    }
  };
}

/**
 * The words for a pop out of `item` whose window did not open: `LIST TEST NOT POPPED OUT: its
 * window did not open`, a group of several named by its shown tab, as the keyboard move names a
 * group (`GROUP LIST TEST`).
 */
export function notPoppedOut(item: PopoutItem): string {
  let name: string;
  if (!isGroup(item)) {
    name = item.title ?? item.id;
  } else {
    const shown = item.activePanel;
    const title = shown === undefined ? item.id : (shown.title ?? shown.id);
    name = item.panels.length > 1 ? `GROUP ${title}` : title;
  }
  return `${name} NOT POPPED OUT: its window did not open`;
}

/**
 * Pops `item` out into a window of its own, at its own box (Design note 8): a tab alone in its
 * group takes the group, as Dockview does under `closeEmptyGroups`.
 *
 * @remarks
 * It refuses what {@link canPopOut} refuses: a group with no panels, such as the hidden one a
 * popped-out group leaves, and anything of a group whose popout is opening, so that no second,
 * empty window opens. Once the window has opened, the keyboard's focus follows the item, to its
 * shown tab in its new window.
 *
 * @param box - Where the window opens, DIP: the tear-out's, under the cursor (Design note 12);
 *   its own box, {@link popoutBox}, unless given.
 * @returns Whether the popout opened; where it didn't, Dockview has put the item back, the dock's
 * watch logs why, and {@link watchPopoutFailures} tells it.
 */
export function popOut(api: DockviewApi, item: PopoutItem, box?: ScreenBox): Promise<boolean> {
  if (!canPopOut(api, item)) {
    return Promise.resolve(false);
  }
  const group = groupOf(item);
  const shown = isGroup(item) ? item.activePanel : item;
  setOpening(group, true);
  return api
    .addPopoutGroup(item, { position: box ?? popoutBox(item), popoutUrl: POPOUT_URL })
    .then((opened) => {
      if (!opened) {
        failureWatchers.get(api.id)?.(item);
      } else if (shown !== undefined) {
        focusTab(shown);
      }
      return opened;
    })
    .finally(() => {
      setOpening(group, false);
    });
}

/** Whether `item` stands in a popout window. */
export function inPopout(item: PopoutItem): boolean {
  return popoutWindowOf(groupOf(item)) !== null;
}

/**
 * Whether `item` can be popped out: anything in the main grid, or a part of a popout, but never a
 * group with no panels, nor anything of a group whose popout is opening.
 */
export function canPopOut(api: DockviewApi, item: PopoutItem): boolean {
  const group = groupOf(item);
  if (group.panels.length === 0 || isPopoutOpening(item)) {
    return false;
  }
  if (group.api.location.type === "grid") {
    return true;
  }
  return inPopout(item) && !isWholePopout(api, item);
}

/** The groups that stand in the popout window `popout`. */
function groupsIn(api: DockviewApi, popout: Window): ReadonlyArray<DockviewGroupPanel> {
  return api.groups.filter((group) => popoutWindowOf(group) === popout);
}

/** Whether `item` is all its popout holds: its window's one group, or that group's one tab. */
function isWholePopout(api: DockviewApi, item: PopoutItem): boolean {
  const group = groupOf(item);
  const popout = popoutWindowOf(group);
  return (
    popout !== null &&
    groupsIn(api, popout).length === 1 &&
    (isGroup(item) || group.panels.length === 1)
  );
}

/**
 * Docks `item` back into the main window (Design note 8, Decision 1).
 *
 * @remarks
 * All a popout holds is docked back by closing its window, the user's own path, so that Dockview's
 * attempt to put it back where it came from runs once. A part of a popout, one tab of several or
 * one group of a split popout, goes to the right of the main grid: Dockview's public popout doesn't
 * name the group it came from. A group moves there whole (`moveTo` with no group adds one at the
 * main grid's edge); a tab moves into a group added there, since a panel's `moveTo` with no group
 * keeps it in its own.
 *
 * It docks nothing back while a popout from `item`'s group is opening, a tab of it popping out into
 * a window of its own, as the header's `DOCK BACK` then stands held back: else the whole popout,
 * the tab on its way out among it, would go back.
 *
 * A part docked back leaves its popout's focus on the next tab there, else on the next group's
 * shown tab ({@link handFocusOn}): the popout stays the focused window, and Chromium gives the focus
 * of a tab or a control leaving the page to nothing. A whole popout's window closes, and the main
 * window's focus stands as it was.
 */
export function dockBack(api: DockviewApi, item: PopoutItem): void {
  const popout = popoutWindowOf(groupOf(item));
  if (popout === null || isPopoutOpening(item)) {
    return;
  }
  if (isWholePopout(api, item)) {
    popout.close();
    return;
  }
  handFocusOn(api, item, () => {
    if (isGroup(item)) {
      item.api.moveTo({ position: "right" });
    } else {
      item.api.moveTo({ group: api.addGroup({ direction: "right" }) });
    }
  });
}

/**
 * Each popout window open, by its name, with its content's minimum at `remPx` (Design note 10):
 * the largest `minimum` among the panels of all its groups, each way, in the order Dockview opened
 * them. Main adds the window's frame and sets it, since it can't know a popout's panels as it opens
 * one.
 *
 * @remarks
 * A group's minimum is its active panel's (W02), and a split popout's true floor is larger, which
 * Dockview's nested grid doesn't expose; the largest panel's is the floor every tab can stand in.
 *
 * @param remPx - CSS px in one rem, at the current interface scale.
 */
export function popoutReports(api: DockviewApi, remPx: number): ReadonlyArray<PopoutReport> {
  // Dockview's `getWindow()` gives `null` once a window has gone, whatever its type says.
  return api.getPopouts().flatMap(({ window }: { readonly window: Window | null }) => {
    if (window === null) {
      return [];
    }
    let widthRem = 0;
    let heightRem = 0;
    for (const group of groupsIn(api, window)) {
      for (const panel of group.panels) {
        const instance = parseInstanceId(panel.id);
        if (instance !== null) {
          const { minimum } = catalogueEntry(instance.panel);
          widthRem = Math.max(widthRem, minimum.widthRem);
          heightRem = Math.max(heightRem, minimum.heightRem);
        }
      }
    }
    const report: PopoutReport = {
      name: window.name,
      minimumPx: { width: widthRem * remPx, height: heightRem * remPx },
    };
    return [report];
  });
}

/**
 * Watches the dock's popouts (Design note 7): a window Dockview lets go, by its own close, its
 * `beforeunload` or its poll of `closed`, is closed by main too, every close being idempotent; a
 * popout that could not open is logged, Dockview having put its group back.
 *
 * @remarks
 * Each popout's document is a dock document while its window stands (Design note 15): it opens as
 * Dockview tells the popout's group, once its window has loaded, restored popouts included, and
 * closes once its window is no longer one of Dockview's popouts, at the group's removal or at this
 * watch's end, when Dockview tells no removal.
 *
 * @param dock - The bridge to main, or `null` in a window that has none: a test's dock.
 * @param views - The dock's GPU views by window (plan W05, Design note 2), whose `closing` drops a
 *   closing window's views before main closes it, or `null` for none.
 * @returns Its end.
 */
export function watchPopouts(
  api: DockviewApi,
  dock: Pick<DockApi, "closePopout"> | null,
  views: Pick<DockViews, "closing"> | null = null,
): () => void {
  const documents = new Map<Window, () => void>();
  const open = (popout: Window): void => {
    if (!documents.has(popout)) {
      documents.set(popout, openDockDocument(popout.document));
    }
  };
  const closeGone = (standing: ReadonlySet<Window>): void => {
    for (const [popout, close] of documents) {
      if (!standing.has(popout)) {
        documents.delete(popout);
        close();
      }
    }
  };
  for (const popout of api.getPopouts()) {
    open(popout.window);
  }
  const added = api.onDidAddPopoutGroup((popout) => {
    open(popout.window);
  });
  // Dockview drops the popout before it tells the removal, whose window may be gone by then.
  const removed = api.onDidRemovePopoutGroup(() => {
    closeGone(new Set(api.getPopouts().map((popout) => popout.window)));
  });
  const closing = api.onWillClosePopoutWindow((event) => {
    // The window's GPU views drop while it still stands, before main closes it (plan W05).
    views?.closing(event.window);
    void dock?.closePopout(event.id).catch((error: unknown) => {
      console.warn(`dock: main could not close the popout ${event.id}`, error);
    });
  });
  const failed = api.onDidOpenPopoutWindowFail((failure) => {
    console.warn(`dock: a popout could not open (${failure.reason})`, failure.error ?? "");
  });
  return () => {
    added.dispose();
    removed.dispose();
    closing.dispose();
    failed.dispose();
    closeGone(new Set());
  };
}
