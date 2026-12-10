/**
 * The Dockview options every HYPERION dock is made with (plan W02, W02.T4.a), shared by `Dock` and
 * the tests' fixture, so that both build the same dock.
 */

import type { DockviewOptions, LiveRegionEvent } from "dockview-react";

import { POPOUT_URL } from "./popouts";

/**
 * What the dock's live region says as a panel is shown or hidden, in the ship's words (the UX
 * ruling, val-w02-rest): its title and `SHOWN` as it opens, and `HIDDEN` as it closes.
 *
 * @remarks
 * Every other event, a group's move to a popout among them, says nothing until W03 rules its words;
 * Dockview says nothing as a layout loads. `null` silences Dockview's own English.
 */
export function dockAnnouncement({ kind, panel }: LiveRegionEvent): string | null {
  const title = panel.title ?? panel.id;
  let words: string | null;
  switch (kind) {
    case "open":
      words = `${title} SHOWN`;
      break;
    case "close":
      words = `${title} HIDDEN`;
      break;
    case "maximize":
    case "restore":
    case "float":
    case "dock":
    case "popout":
      words = null;
      break;
  }
  return words;
}

/** The dock's own options. */
export const DOCK_OPTIONS: Required<
  Pick<
    DockviewOptions,
    "groupIdGenerator" | "disableFloatingGroups" | "getAnnouncement" | "popoutUrl"
  >
> = {
  // Groups move between windows (W03), and Dockview's own counter is unique within one dock only;
  // a UUID is never reused, so a group found again is the one a panel left (Design note 6).
  groupIdGenerator: () => crypto.randomUUID(),
  // No group floats over the grid (Decision 2).
  disableFloatingGroups: true,
  getAnnouncement: dockAnnouncement,
  // The popout page (plan W03, Design note 1), which a popout restored from a layout opens too.
  popoutUrl: POPOUT_URL,
};
