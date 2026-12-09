/**
 * The default layout (plan W02, Design note 8), in Dockview's saved form, so that a first launch, a
 * refused file and W06's Reset to Default all load through `fromJSON`.
 */

import { Orientation } from "dockview-react";
import type { SerializedDockview } from "dockview-react";

import { catalogueEntry, instanceTitle } from "./catalogue";
import type { PanelId } from "./catalogue";

/** The panels the default layout holds, left to right, those the build offers. */
const DEFAULT_PANELS: ReadonlyArray<PanelId> = ["test-pattern", "list-test"];

// The grid's size as saved: Dockview scales the groups' sizes to the dock it lays out in, so any
// size will do; the groups share it equally.
const GRID_PX = 1000;

/**
 * The default layout: each default panel the build offers, side by side in that order, each in a
 * fresh group of an equal width; none, an empty dock, where the build offers none.
 *
 * @param available - The panels this build offers (`panelAvailable`).
 * @param newId - A fresh group ID each call, the dock's `groupIdGenerator`.
 */
export function defaultLayout(
  available: ReadonlyArray<PanelId>,
  newId: () => string,
): SerializedDockview {
  const shown = DEFAULT_PANELS.filter((panel) => available.includes(panel));
  const groups = shown.map((panel) => ({ panel, group: newId() }));
  const widthPx = groups.length === 0 ? GRID_PX : GRID_PX / groups.length;
  return {
    grid: {
      root: {
        type: "branch",
        data: groups.map(({ panel, group }) => ({
          type: "leaf",
          data: { id: group, views: [panel], activeView: panel },
          size: widthPx,
        })),
        size: GRID_PX,
      },
      width: GRID_PX,
      height: GRID_PX,
      orientation: Orientation.HORIZONTAL,
    },
    panels: Object.fromEntries(
      shown.map((panel) => [
        panel,
        { id: panel, contentComponent: catalogueEntry(panel).id, title: instanceTitle(panel, 1) },
      ]),
    ),
    ...(groups[0] === undefined ? {} : { activeGroup: groups[0].group }),
  };
}
