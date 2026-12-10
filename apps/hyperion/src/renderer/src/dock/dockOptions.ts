/**
 * The Dockview options every HYPERION dock is made with (plan W02, W02.T4.a), shared by `Dock` and
 * the tests' fixture, so that both build the same dock.
 */

import type { DockviewOptions } from "dockview-react";

/** The dock's own options. */
export const DOCK_OPTIONS: Required<
  Pick<DockviewOptions, "groupIdGenerator" | "disableFloatingGroups" | "getAnnouncement">
> = {
  // Groups move between windows (W03), and Dockview's own counter is unique within one dock only;
  // a UUID is never reused, so a group found again is the one a panel left (Design note 6).
  groupIdGenerator: () => crypto.randomUUID(),
  // No group floats over the grid (Decision 2).
  disableFloatingGroups: true,
  // Dockview's live region speaks its own English ("LIST TEST closed"), not the ship's words, which
  // aren't ruled yet: it stays silent until they are.
  getAnnouncement: () => null,
};
