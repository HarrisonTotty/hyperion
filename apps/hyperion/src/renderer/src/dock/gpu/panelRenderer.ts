/**
 * How Dockview renders each panel, from the registry (plan W05, Design note 7): a GPU panel
 * `"always"`, so that its canvas stays mounted in a background tab and keeps its context, and every
 * other panel `"onlyWhenVisible"`.
 *
 * @remarks
 * Set in every `addPanel`, and on every panel of a layout the dock loads, by its component, which
 * is its panel ID (W02's Design note 3). W02's kept form holds no panel's renderer, and a file's
 * should not count anyway, so a load takes the registry's.
 */

import type { DockviewPanelRenderer, SerializedDockview } from "dockview-react";

import type { PanelCatalogueEntry } from "../catalogue";

/** The renderer of a panel that draws as `entry` does. */
export function panelRenderer(entry: Pick<PanelCatalogueEntry, "draws">): DockviewPanelRenderer {
  let renderer: DockviewPanelRenderer;
  switch (entry.draws) {
    case "gpu":
      renderer = "always";
      break;
    case "dom":
      renderer = "onlyWhenVisible";
      break;
  }
  return renderer;
}

/**
 * `layout`, Dockview's own form as `savedDockview.ts` gives it back, with each of its panels'
 * renderer set from `catalogue` by the panel's component: the main grid's and the popouts' alike,
 * since a layout's `panels` holds every window's. A panel no entry names keeps what it had.
 */
export function withRegistryRenderers(
  layout: SerializedDockview,
  catalogue: ReadonlyArray<Pick<PanelCatalogueEntry, "id" | "draws">>,
): SerializedDockview {
  const panels = Object.fromEntries(
    Object.entries(layout.panels).map(([id, panel]) => {
      const entry = catalogue.find((each) => each.id === panel.contentComponent);
      return [id, entry === undefined ? panel : { ...panel, renderer: panelRenderer(entry) }];
    }),
  );
  return { ...layout, panels };
}
