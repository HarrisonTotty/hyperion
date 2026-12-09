/**
 * The dock's logic over Dockview's API (plan W02, Design notes 7, 8 and 12): what the dock does to
 * its layout, kept out of its component, so that the tests drive it on Dockview's vanilla dock.
 */

import type { DockviewApi, LayoutChangeReason, SerializedDockview } from "dockview-react";

import { sameArrangement } from "./arrangement";

import {
  PANEL_CATALOGUE,
  catalogueEntry,
  instanceTitle,
  panelAvailable,
  parseInstanceId,
} from "./catalogue";
import type { PanelId } from "./catalogue";
import { defaultLayout } from "./defaultLayout";
import type { HostDisposable, HostValue } from "./panelHost";
import { CUSTOM_TITLE, DEFAULT_PRESET } from "./presets";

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

/**
 * The dock's logic over its Dockview API: loading a layout, the panels' registry data, and the
 * station title.
 */
export class DockController {
  readonly #api: DockviewApi;
  readonly #options: DockControllerOptions;
  // The preset last applied, `null` once the arrangement differs from it (Design note 7).
  #activePreset: string | null = null;
  // The arrangement read back after the last load, which `#activePreset` holds while it stands.
  #baseline: SerializedDockview | null = null;
  readonly #stationWatchers = new Set<() => void>();
  readonly #layoutChange: HostDisposable;

  constructor(api: DockviewApi, options: DockControllerOptions) {
    this.#api = api;
    this.#options = options;
    this.#layoutChange = api.onDidLayoutChange((event) => {
      this.#layoutChanged(event.reasons);
    });
  }

  /**
   * The station title: the active preset's name, or `CUSTOM` once the main grid's arrangement
   * differs from the one it loaded as.
   */
  readonly station: HostValue<string> = {
    get: () => this.#activePreset ?? CUSTOM_TITLE,
    watch: (onChange) => {
      const watcher = (): void => {
        onChange();
      };
      this.#stationWatchers.add(watcher);
      return () => {
        this.#stationWatchers.delete(watcher);
      };
    },
  };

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
   * title and minimum from the registry again, since either may have changed since it was saved,
   * and takes `activePreset` (`null` for `CUSTOM`) as the title while the arrangement stands.
   *
   * @remarks
   * Dockview checks little of a layout and throws after emptying the dock on one it can't build,
   * so a refused layout gives the default in its place, with a warning.
   */
  restore(layout: SerializedDockview, activePreset: string | null): RestoreAnswer {
    let answer: RestoreAnswer = "restored";
    try {
      this.#api.fromJSON(layout);
    } catch (error: unknown) {
      console.warn("dock: the layout could not be built, so the default layout stands", error);
      this.#loadDefault();
      answer = "defaulted";
    }
    this.#applyRegistry();
    // Laid out again at its size, forced, since the load laid it out before the minimums were set
    // and Dockview skips a layout at the size it stands at.
    this.#api.layout(this.#api.width, this.#api.height, true);
    // A layout is its own baseline, as it was saved still matching its preset. Dockview tells its
    // layout's changes a microtask late, the load's own among them, and those match it.
    this.#baseline = this.#api.toJSON();
    this.#setActivePreset(answer === "defaulted" ? DEFAULT_PRESET : activePreset);
    return answer;
  }

  /**
   * Loads the default layout in place of a refused one.
   *
   * @throws Error where Dockview refuses the default too, a broken invariant.
   */
  #loadDefault(): void {
    try {
      this.#api.fromJSON(this.defaultLayout());
    } catch (error: unknown) {
      throw new Error("dock: Dockview refused the default layout", { cause: error });
    }
  }

  /** Lets Dockview's events go; the dock's disposal lets them go too. */
  dispose(): void {
    this.#layoutChange.dispose();
    this.#stationWatchers.clear();
  }

  /** Turns the title `CUSTOM` at the first change of arrangement since the last load. */
  #layoutChanged(reasons: ReadonlySet<LayoutChangeReason>): void {
    if (
      this.#activePreset !== null &&
      this.#baseline !== null &&
      (reasons.has("structure") || reasons.has("geometry")) &&
      !sameArrangement(this.#baseline, this.#api.toJSON())
    ) {
      this.#setActivePreset(null);
    }
  }

  #setActivePreset(next: string | null): void {
    if (next !== this.#activePreset) {
      this.#activePreset = next;
      for (const watcher of this.#stationWatchers) {
        watcher();
      }
    }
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
