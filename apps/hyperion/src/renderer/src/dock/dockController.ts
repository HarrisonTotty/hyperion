/**
 * The dock's logic over Dockview's API (plan W02, Design notes 8 and 12): what the dock does to its
 * layout, kept out of its component, so that the tests drive it on Dockview's vanilla dock.
 */

import type { DockviewApi, SerializedDockview } from "dockview-react";

import {
  PANEL_CATALOGUE,
  catalogueEntry,
  instanceTitle,
  panelAvailable,
  parseInstanceId,
} from "./catalogue";
import type { PanelId } from "./catalogue";
import { defaultLayout } from "./defaultLayout";

/** What a {@link DockController} is made with besides its dock. */
export interface DockControllerOptions {
  /** `HyperionApi.developmentBuild`: whether the development panels are offered. */
  readonly developmentBuild: boolean;
  /** CSS px in one rem in the main document, read at each load for the panels' minimums. */
  readonly remPx: () => number;
  /** A fresh group ID: the dock's `groupIdGenerator`. */
  readonly newGroupId: () => string;
}

/** How a {@link DockController.restore} went: the layout given, or the default in its place. */
export type RestoreAnswer = "restored" | "defaulted";

/** The dock's logic over its Dockview API: loading a layout, and the panels' registry data. */
export class DockController {
  readonly #api: DockviewApi;
  readonly #options: DockControllerOptions;

  constructor(api: DockviewApi, options: DockControllerOptions) {
    this.#api = api;
    this.#options = options;
  }

  /** The panels this build offers, in the catalogue's order. */
  get available(): ReadonlyArray<PanelId> {
    return PANEL_CATALOGUE.filter((entry) =>
      panelAvailable(entry, this.#options.developmentBuild),
    ).map((entry) => entry.id);
  }

  /** The default layout of this build, in fresh groups. */
  defaultLayout(): SerializedDockview {
    return defaultLayout(this.available, this.#options.newGroupId);
  }

  /**
   * Loads `layout` whole, the path of every wholesale load (W06's too), then sets each panel's
   * title and minimum from the registry again, since either may have changed since it was saved.
   *
   * @remarks
   * Dockview checks little of a layout and throws after emptying the dock on one it can't build,
   * so a refused layout gives the default in its place, with a warning.
   */
  restore(layout: SerializedDockview): RestoreAnswer {
    let answer: RestoreAnswer = "restored";
    try {
      this.#api.fromJSON(layout);
    } catch (error: unknown) {
      console.warn("dock: the layout could not be built, so the default layout stands", error);
      this.#api.fromJSON(this.defaultLayout());
      answer = "defaulted";
    }
    this.#applyRegistry();
    return answer;
  }

  /**
   * Sets every panel's title and minimum, its `minimum` in rem at the main document's rem, from the
   * registry.
   *
   * @remarks
   * Through the panel's state, since 8.11.1's `DockviewPanel` takes its minimum from its options or
   * its state alone: its API's `setConstraints` reaches no listener.
   */
  #applyRegistry(): void {
    const remPx = this.#options.remPx();
    for (const panel of this.#api.panels) {
      const parsed = parseInstanceId(panel.id);
      if (parsed !== null) {
        const { minimum } = catalogueEntry(parsed.panel);
        panel.updateFromStateModel({
          ...panel.toJSON(),
          title: instanceTitle(parsed.panel, parsed.copy),
          minimumWidth: minimum.widthRem * remPx,
          minimumHeight: minimum.heightRem * remPx,
        });
      }
    }
  }
}
