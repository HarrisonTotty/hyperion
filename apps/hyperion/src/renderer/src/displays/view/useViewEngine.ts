import { useContext, useEffect, useState, useSyncExternalStore } from "react";

import { launchCompileBudget } from "../../view/engine/launchCompileBudget";
import { loadRenderEngine } from "../../view/engine/loadEngine";
import { type AdapterOutcome, requestAdapterOutcome } from "../../view/engine/platform";
import {
  type GraphicsStatus,
  GraphicsStatusContext,
  type GraphicsStatusStore,
  navigatorGpu,
} from "../../view/engine/status";
import type { RenderEngine } from "../../view/engine/types";

/** Where the view's engine stands: being made, made, or not to be had. */
export type ViewEngineState =
  | { readonly kind: "pending" }
  | { readonly kind: "ready"; readonly engine: RenderEngine }
  /** No adapter or no engine; the graphics status says why (R01's annunciation). */
  | { readonly kind: "unavailable" };

/** How the hook makes its engine: R01's by default, a fake in a test. */
export interface ViewEngineSource {
  readonly requestAdapter: () => Promise<AdapterOutcome>;
  readonly load: (
    outcome: AdapterOutcome & { readonly kind: "adapter" },
    status: GraphicsStatusStore,
  ) => Promise<RenderEngine>;
}

/** R01's own: `navigator.gpu`'s adapter, and the engine by its lazy import. */
export const DEFAULT_ENGINE_SOURCE: ViewEngineSource = {
  requestAdapter: () => requestAdapterOutcome(navigatorGpu()),
  load: (outcome, status) => loadRenderEngine(outcome, status, launchCompileBudget()),
};

/** The engine not made yet: one object, so that a caller's memo of the state holds. */
const PENDING: ViewEngineState = { kind: "pending" };

/** No engine to be had: one object, as {@link PENDING}. */
const UNAVAILABLE: ViewEngineState = { kind: "unavailable" };

/** A subscription to nothing, for a hook with no store while its engine isn't wanted. */
function subscribeToNothing(): () => void {
  return () => undefined;
}

/** Whether the graphics' standing condition rules out a view, so that no adapter is asked for. */
function ruledOut({ condition }: GraphicsStatus): boolean {
  return (
    condition.kind === "safe-mode" ||
    condition.kind === "disabled" ||
    condition.kind === "no-webgpu" ||
    condition.kind === "no-adapter"
  );
}

/**
 * The view's engine, made when the display mounts and disposed when it unmounts (plan R02,
 * R02.T15.a).
 *
 * @remarks
 * The engine is loaded through R01's `loadRenderEngine`, whose dynamic import keeps it out of the
 * entry chunk until a view first mounts. A fresh adapter is asked for, since an adapter is consumed
 * by its first device (R01 Design note 7), and the engine reports its faults to the client's one
 * graphics status store. The safe mode, a disabled session and a missing WebGPU or adapter ask
 * for nothing.
 *
 * While `wanted` is false nothing is asked for, and the engine stays `pending`, or `unavailable`
 * where the graphics status already rules a view out (plan W05, Design note 1): the dock's provider
 * stands in every dock and makes its engine only at a GPU panel's first demand. Nor does it need a graphics status store until then, so that a dock holding no GPU panel,
 * a test's among them, runs without one.
 *
 * @param wanted - Whether the engine is to be made now: true unless the caller holds it back.
 * @throws Error when no `GraphicsStatusContext` provider is above a caller that wants the engine, a
 *   wiring bug.
 */
export function useViewEngine(
  source: ViewEngineSource = DEFAULT_ENGINE_SOURCE,
  wanted = true,
): ViewEngineState {
  const store = useContext(GraphicsStatusContext);
  if (store === null && wanted) {
    throw new Error("useViewEngine needs a GraphicsStatusContext provider");
  }
  const status = useSyncExternalStore(
    store?.subscribe ?? subscribeToNothing,
    () => store?.getSnapshot() ?? null,
  );
  const unavailable = status !== null && ruledOut(status);
  const [state, setState] = useState<ViewEngineState>(PENDING);
  useEffect(() => {
    if (unavailable || !wanted || store === null) {
      return undefined;
    }
    const life = { ended: false };
    // Read through a call, since the awaits between the reads are where it changes.
    const ended = (): boolean => life.ended;
    const made: { engine: RenderEngine | null } = { engine: null };
    const make = async (): Promise<void> => {
      const outcome = await source.requestAdapter();
      if (ended()) {
        return;
      }
      if (outcome.kind !== "adapter") {
        setState(UNAVAILABLE);
        return;
      }
      const engine = await source.load(outcome, store);
      if (ended()) {
        engine.dispose();
        return;
      }
      made.engine = engine;
      setState({ kind: "ready", engine });
    };
    make().catch((error: unknown) => {
      console.error("the view's engine could not be made:", error);
      if (!ended()) {
        setState(UNAVAILABLE);
      }
    });
    return () => {
      life.ended = true;
      made.engine?.dispose();
      setState(PENDING);
    };
  }, [store, source, unavailable, wanted]);
  if (unavailable) {
    return UNAVAILABLE;
  }
  return wanted ? state : PENDING;
}
