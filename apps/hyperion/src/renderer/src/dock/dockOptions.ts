/**
 * The Dockview options every HYPERION dock is made with (plan W02, W02.T4.a), shared by `Dock` and
 * the tests' fixture, so that both build the same dock.
 */

import type { DockviewOptions } from "dockview-react";

/** The dock's own options. */
export const DOCK_OPTIONS: Required<
  Pick<DockviewOptions, "groupIdGenerator" | "disableFloatingGroups">
> = {
  // Groups move between windows (W03), and Dockview's own counter is unique within one dock only;
  // a UUID is never reused, so a group found again is the one a panel left (Design note 6).
  groupIdGenerator: () => crypto.randomUUID(),
  // No group floats over the grid (Decision 2).
  disableFloatingGroups: true,
};
