/**
 * The dock's Dockview theme (plan W02, Design note 14): its class, `.dock-theme` in `styles.css`,
 * maps Dockview's variables onto the guide's tokens, every length in rem, so that the tabs scale
 * with the panels (Decision 9).
 */

import type { DockviewTheme } from "dockview-react";

/** HYPERION's dock theme: no gap between groups, and a line where a dragged tab will drop. */
export const HYPERION_DOCK_THEME: Readonly<DockviewTheme> = {
  name: "hyperion",
  className: "dock-theme",
  colorScheme: "dark",
  gap: 0,
  dndTabIndicator: "line",
};
