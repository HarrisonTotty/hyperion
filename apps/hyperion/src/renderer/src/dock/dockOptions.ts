/**
 * The Dockview options every HYPERION dock is made with (plan W02, W02.T4.a), shared by `Dock` and
 * the tests' fixture, so that both build the same dock.
 *
 * @remarks
 * The live region's two options, `announcer` and `getAnnouncement`, are the dock's announcer's,
 * made once for each dock (plan W07, W07.T1): `Dock` and the fixture pass its own.
 */

import type { DockviewOptions } from "dockview-react";

import { POPOUT_URL } from "./popouts";

/** The dock's own options. */
export const DOCK_OPTIONS: Required<
  Pick<
    DockviewOptions,
    | "groupIdGenerator"
    | "disableFloatingGroups"
    | "popoutUrl"
    | "disableTabsOverflowList"
    | "scrollbars"
  >
> = {
  // Groups move between windows (W03), and Dockview's own counter is unique within one dock only;
  // a UUID is never reused, so a group found again is the one a panel left (Design note 6).
  groupIdGenerator: () => crypto.randomUUID(),
  // No group floats over the grid (Decision 2).
  disableFloatingGroups: true,
  // The popout page (plan W03, Design note 1), which a popout restored from a layout opens too.
  popoutUrl: POPOUT_URL,
  // A clipped strip's tabs are listed by `<n> TABS` (plan W07, Design note 9): Dockview's overflow
  // dropdown, a `div` with no role, tab stop or name, opened by a click alone, goes.
  disableTabsOverflowList: true,
  // No translucent thumb shown on hover (`Scrollbar`): the strip clips, its `overflow: hidden`
  // under the dock's theme in every window (`styles.css`), and takes no wheel (`stripWheel.ts`).
  scrollbars: "native",
};
