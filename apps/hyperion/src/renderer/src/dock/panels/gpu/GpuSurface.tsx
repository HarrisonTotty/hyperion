import { useEffect, useEffectEvent, useState } from "react";

import { VsyncClock } from "../../../lib/vsyncPacing";
import type { RenderView, ViewSize } from "../../../view/engine/types";
import type { HeldView, ViewRelease } from "../../../view/windowViews";
import { useDockEngine, useDockGpu } from "../../gpu/DockGpuProvider";
import type { HostValue, HostWindow, PanelHost } from "../../panelHost";
import { maySubmit } from "./maySubmit";

/** What a GPU panel's draw is given at each frame it draws in. */
export interface GpuFrame {
  /** Its window's animation frame, ms (`PanelHost.requestFrame`). */
  readonly nowMs: number;
  /** That window's measured vsync period, ms. */
  readonly periodMs: number;
  /** The host's size times the host's ratio, rounded: the device px the view draws. */
  readonly sizePx: ViewSize;
}

/** Where a GPU panel's view stands, for its readouts. */
export interface GpuViewState {
  /** The views made since the panel mounted. */
  readonly generation: number;
  /** What dropped the last view, `null` before any was dropped. */
  readonly lastRelease: ViewRelease | null;
  /** The window the held view stands in, `null` while none is held. */
  readonly window: HostWindow["kind"] | null;
  /**
   * Whether the engine refused the surface's canvas a view (`createView` threw: no WebGPU context,
   * or one that could not be configured); the surface then draws no more until it mounts again.
   */
  readonly refused: boolean;
}

/** A GPU panel's view state, which its surface alone writes and the panel reads. */
export interface GpuViewStore extends HostValue<GpuViewState> {
  /** The surface's alone: the view's state as it changes. */
  set(state: GpuViewState): void;
}

/** A view store at its start: no view made, none dropped. */
export function createGpuViewStore(): GpuViewStore {
  let state: GpuViewState = { generation: 0, lastRelease: null, window: null, refused: false };
  const watchers = new Set<() => void>();
  return {
    get: () => state,
    watch: (onChange) => {
      const watcher = (): void => {
        onChange();
      };
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    set: (next) => {
      state = next;
      for (const watcher of watchers) {
        watcher();
      }
    },
  };
}

/** What a {@link GpuSurface} is made with. */
export interface GpuSurfaceProps {
  readonly host: PanelHost;
  /** The view's name in the engine's pass times: the panel's instance ID. */
  readonly viewName: string;
  /** The view's design rate, Hz, by which W05.T3.b paces its draws; until then it draws every frame. */
  readonly rateHz: 60 | 30;
  /** Draws a frame of the panel's on its view. */
  readonly draw: (view: RenderView, frame: GpuFrame) => void;
  /** The panel's view state, read by `useSyncExternalStore`. */
  readonly state: GpuViewStore;
}

/** The device px a frame draws: the host's size times its ratio, rounded; `null` with no area. */
function framePx(host: PanelHost): ViewSize | null {
  const size = host.size.get();
  if (size === null) {
    return null;
  }
  const ratio = host.devicePixelRatio.get();
  const widthPx = Math.round(size.widthPx * ratio);
  const heightPx = Math.round(size.heightPx * ratio);
  return widthPx > 0 && heightPx > 0 ? { widthPx, heightPx } : null;
}

/** A frame's attempt at a view: made, not to be made yet, or refused by the engine. */
type Making =
  | { readonly kind: "made"; readonly holding: Holding }
  | { readonly kind: "not-yet" }
  | { readonly kind: "refused" };

/** A view the surface holds, the document it was made in, and its window's frame clock. */
interface Holding {
  readonly held: HeldView;
  readonly madeIn: Document;
  /** The vsync period of the window the view was made in, measured from its frames alone. */
  readonly clock: VsyncClock;
}

/**
 * The canvas a GPU panel draws through, on the dock's one engine, in whichever window the panel
 * stands (plan W05, Design notes 3 and 4).
 *
 * @remarks
 * Its view is made at a frame, on a canvas that stands in the host's document, in a window that may
 * still hold one (`DockGpu.stands`), and is held in that window under the release rule
 * (`DockGpu.viewsIn`). Dockview moves a panel's content into another window before it reports the
 * move, so the surface goes by its canvas: a held view whose canvas has left the document it was
 * made in is released by `move`, found at each frame and at the host's window or visibility change.
 * After any release but the unmount it renders a new canvas, keyed by its count of releases, in
 * the portal's current document; an adopted canvas is never configured again. A draw goes ahead only
 * where {@link maySubmit} allows it, with the period a clock made with the view measures in its
 * window. A canvas the engine refuses a view is logged and drawn on no more. Until W05.T3.b it asks
 * for a frame at every frame, shown or not, and draws in each.
 */
export function GpuSurface({ host, viewName, draw, state }: GpuSurfaceProps) {
  const engine = useDockEngine();
  const gpu = useDockGpu();
  const [releases, setReleases] = useState(0);
  // The canvas as React mounts it, a new one at each release's key.
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  // The panel's latest draw, so that a new callback reaches the frames without a new view.
  const onDraw = useEffectEvent((view: RenderView, frame: GpuFrame): void => {
    draw(view, frame);
  });
  useEffect(() => {
    if (engine.kind !== "ready" || canvas === null) {
      return undefined;
    }
    let holding: Holding | null = null;
    // Read through the object: a release found at a window or visibility change ends the loop.
    const life = { ended: false };
    let cancelFrame = (): void => undefined;
    const record = (patch: Partial<GpuViewState>): void => {
      state.set({ ...state.get(), ...patch });
    };
    /** A held view's release, found: a new canvas for the next view. */
    const releasedNow = (): boolean => {
      if (holding === null) {
        return false;
      }
      if (holding.held.releasedBy() === null && canvas.ownerDocument !== holding.madeIn) {
        holding.held.release("move");
      }
      const by = holding.held.releasedBy();
      if (by === null) {
        return false;
      }
      holding = null;
      life.ended = true;
      cancelFrame();
      record({ lastRelease: by, window: null });
      setReleases((count) => count + 1);
      return true;
    };
    /** A view on the canvas, where it stands in the host's document in a window that may hold one. */
    const make = (hostWindow: HostWindow): Making => {
      if (
        !canvas.isConnected ||
        canvas.ownerDocument !== hostWindow.document ||
        hostWindow.window.closed ||
        !gpu.stands(hostWindow.window)
      ) {
        return { kind: "not-yet" };
      }
      let view: RenderView;
      try {
        view = engine.engine.createView(canvas, viewName);
      } catch (error: unknown) {
        console.error(`the GPU panel ${viewName} could not make its view:`, error);
        record({ refused: true });
        return { kind: "refused" };
      }
      record({ generation: state.get().generation + 1, window: hostWindow.kind });
      return {
        kind: "made",
        holding: {
          held: gpu.viewsIn(hostWindow.window).hold(view, canvas),
          madeIn: hostWindow.document,
          clock: new VsyncClock(),
        },
      };
    };
    const frame = (nowMs: number): void => {
      if (life.ended) {
        return;
      }
      const hostWindow = host.window.get();
      if (holding === null) {
        const making = make(hostWindow);
        if (making.kind === "refused") {
          // The loop ends: the engine refused this canvas, and the next would fare no better.
          return;
        }
        holding = making.kind === "made" ? making.holding : null;
      } else if (releasedNow()) {
        // The loop ends here; the new canvas's starts the next view's.
        return;
      } else {
        holding.clock.note(nowMs);
        const view = holding.held.view();
        const sizePx = framePx(host);
        if (
          view !== null &&
          sizePx !== null &&
          maySubmit(holding.held, canvas, holding.madeIn, hostWindow)
        ) {
          onDraw(view, { nowMs, periodMs: holding.clock.periodMs, sizePx });
        }
      }
      cancelFrame = host.requestFrame(frame);
    };
    cancelFrame = host.requestFrame(frame);
    const check = (): void => {
      releasedNow();
    };
    const stopWindow = host.window.watch(check);
    const stopVisible = host.visible.watch(check);
    return () => {
      life.ended = true;
      cancelFrame();
      stopWindow();
      stopVisible();
      if (holding !== null && holding.held.releasedBy() === null) {
        // At a re-run the panel stays: a canvas that left its view's document is a move's, and the
        // next view takes a new canvas, as after any release. After an unmount the count is moot.
        const by = canvas.ownerDocument === holding.madeIn ? "unmount" : "move";
        holding.held.release(by);
        record({ lastRelease: by, window: null });
        setReleases((count) => count + 1);
      }
    };
  }, [engine, canvas, host, viewName, state, gpu]);
  return <canvas key={releases} ref={setCanvas} className="gpu-surface" />;
}
