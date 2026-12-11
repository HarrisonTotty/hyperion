import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import type { DisplayReading, DockApi, FramePacingName, ScreenBox } from "../../../../preload/api";
import {
  DEFAULT_ENGINE_SOURCE,
  useViewEngine,
  type ViewEngineSource,
  type ViewEngineState,
} from "../../displays/view/useViewEngine";
import type { WindowViews } from "../../view/windowViews";
import { addDockDocumentSetup } from "../dockDocuments";
import type { DockViews } from "./dockViews";

/**
 * What the dock gives its GPU panels (plan W05, Design notes 1 and 2): its one engine, the
 * launch's frame pacing, a panel's demand, and each window's views under the release rule.
 */
export interface DockGpu {
  /** The dock's one engine, on the opener's one device, made at a GPU panel's first demand. */
  readonly engine: ViewEngineState;
  /** The launch's `--frame-pacing`. */
  readonly framePacing: FramePacingName;
  /**
   * A GPU panel's demand for the engine: the first makes it.
   *
   * @returns Its withdrawal, after which the engine stands all the same, kept until the dock
   *   unmounts (Design note 1).
   */
  readonly demand: () => () => void;
  /**
   * The views held in `window`, made at its first view.
   *
   * @throws Error for a window past its closing or its `pagehide`, which {@link DockGpu.stands}
   *   tells first.
   */
  viewsIn(window: Window): WindowViews;
  /** Whether `window` may hold a view: not past its closing or its `pagehide`. */
  stands(window: Window): boolean;
  /**
   * The opener's close of `window`: drops its views and every view held elsewhere whose canvas
   * stands in its document. W03's `onWillClosePopoutWindow` handler makes this call first, through
   * the `Dock`'s {@link DockViews}.
   */
  closing(window: Window): void;
  /**
   * The display holding most of `box`, a window's box in DIP, from main (`HyperionApi.dock`'s,
   * plan W05, W05.T5), since panel code reaches no global and a popout has no preload; `null` where
   * main gives none, or in a dock with no bridge to main.
   */
  readonly displayAt: (box: ScreenBox) => Promise<DisplayReading | null>;
}

/** The dock's {@link DockGpu}, `null` outside a {@link DockGpuProvider}. */
export const DockGpuContext = createContext<DockGpu | null>(null);

/** What a {@link DockGpuProvider} is made with. */
export interface DockGpuProviderProps {
  /** The dock, Dockview's React dock among it, whose portals carry the context into every window. */
  readonly children: ReactNode;
  /** The dock's views by window, which W03's popout handler closes too (the `Dock`'s). */
  readonly views: DockViews;
  /** The launch's `--frame-pacing`. */
  readonly framePacing: FramePacingName;
  /** How the engine is made: R01's by default, a fake in a test. */
  readonly source?: ViewEngineSource | undefined;
  /** The bridge to main the panels' display comes through, `HyperionApi.dock`; none in a test's dock. */
  readonly bridge?: Pick<DockApi, "displayAt"> | undefined;
}

/**
 * The GPU panels' demand for the engine, an external store the provider reads (Design note 1):
 * latched at the first demand, which a panel's effect makes, as it would subscribe to any store.
 */
class EngineDemand {
  #wanted = false;
  readonly #listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  /** Whether any GPU panel has demanded the engine: the store's snapshot. */
  readonly wanted = (): boolean => this.#wanted;

  readonly demand = (): (() => void) => {
    if (!this.#wanted) {
      this.#wanted = true;
      for (const listener of this.#listeners) {
        listener();
      }
    }
    // The engine is kept once made, so a withdrawal changes nothing.
    return () => undefined;
  };
}

/**
 * The dock's one engine and its views by window (plan W05, Design notes 1 and 2), for every GPU
 * panel in every window of the dock.
 *
 * @remarks
 * It sits in W02's `Dock`, above Dockview, so that a popout's panels read it through Dockview's
 * portals. It makes the engine through `useViewEngine` at a GPU panel's first demand, latched, and
 * keeps it until it unmounts: a layout with no GPU panel loads no engine chunk and asks for no
 * device, and no pipeline is built twice. After a device loss R01's `ResilientEngine` makes each
 * view again on its canvas; every other handle is its panel's to make again at `onRestored`. Each
 * dock document's `pagehide` reaches {@link DockViews} through its document setup.
 */
export function DockGpuProvider({
  children,
  views,
  framePacing,
  source = DEFAULT_ENGINE_SOURCE,
  bridge,
}: DockGpuProviderProps) {
  const [demands] = useState(() => new EngineDemand());
  const wanted = useSyncExternalStore(demands.subscribe, demands.wanted);
  const engine = useViewEngine(source, wanted);
  useEffect(() => addDockDocumentSetup(views.documentSetup), [views]);
  const { demand } = demands;
  const gpu = useMemo<DockGpu>(
    () => ({
      engine,
      framePacing,
      demand,
      viewsIn: (window) => views.viewsIn(window),
      stands: (window) => views.stands(window),
      closing: (window) => {
        views.closing(window);
      },
      displayAt: (box) => bridge?.displayAt(box) ?? Promise.resolve(null),
    }),
    [engine, framePacing, demand, views, bridge],
  );
  return <DockGpuContext value={gpu}>{children}</DockGpuContext>;
}

/**
 * The dock's {@link DockGpu}, for a GPU panel's surface.
 *
 * @throws Error when no {@link DockGpuProvider} is above the caller, a wiring bug.
 */
export function useDockGpu(): DockGpu {
  const gpu = useContext(DockGpuContext);
  if (gpu === null) {
    throw new Error("a GPU panel needs the dock's DockGpuProvider above it");
  }
  return gpu;
}

/**
 * The dock's one engine for a GPU panel, demanded while the panel is mounted (Design note 1).
 *
 * @throws Error when no {@link DockGpuProvider} is above the caller, a wiring bug.
 */
export function useDockEngine(): ViewEngineState {
  const { engine, demand } = useDockGpu();
  useEffect(() => demand(), [demand]);
  return engine;
}
