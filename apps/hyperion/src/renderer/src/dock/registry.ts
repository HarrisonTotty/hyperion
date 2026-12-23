/**
 * The panel registry (plan W02, Design note 3): the catalogue's data with each panel's component,
 * which the main process can't import, so the catalogue keeps the data and this the components.
 */

import type { ComponentType } from "react";

import { PANEL_CATALOGUE, catalogueEntry } from "./catalogue";
import type { PanelCatalogueEntry, PanelId } from "./catalogue";
import type { PanelProps } from "./panelHost";
import { GpuTestPanel } from "./panels/test/GpuTestPanel";
import { ListTestPanel } from "./panels/test/ListTestPanel";
import { TestPatternPanel } from "./panels/test/TestPatternPanel";

/** A panel as the dock builds it: the brainstorm's `PanelDefinition`. */
export interface PanelDefinition extends PanelCatalogueEntry {
  readonly component: ComponentType<PanelProps>;
}

// Complete by its type, so that a panel added to the catalogue without a component fails to build.
const COMPONENTS: Readonly<Record<PanelId, ComponentType<PanelProps>>> = {
  "test-pattern": TestPatternPanel,
  "gpu-test": GpuTestPanel,
  "list-test": ListTestPanel,
};

/** A panel's definition. */
export function panelDefinition(panel: PanelId): PanelDefinition {
  return { ...catalogueEntry(panel), component: COMPONENTS[panel] };
}

/** Every panel the client knows, in the catalogue's order, each with its component. */
export const PANELS: ReadonlyArray<PanelDefinition> = PANEL_CATALOGUE.map((entry) =>
  panelDefinition(entry.id),
);
