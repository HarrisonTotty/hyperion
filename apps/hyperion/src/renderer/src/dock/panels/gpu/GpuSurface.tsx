import { useEffect, useEffectEvent, useState } from "react";

import { FramePacer } from "../../../view/budget/framePacing";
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
  /**
   * The canvas's accessible name: a picture's, `role="img"`, since what it draws is the panel's
   * to say in words in the DOM beside it.
   */
  readonly label: string;
  /** The view's design rate, Hz: its pacer draws it in the frames that rate takes. */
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

/** A view the surface holds, the document it was made in, its pacer, and the size it was given. */
interface Holding {
  readonly held: HeldView;
  readonly madeIn: Document;
  /** The view's own pacing, in its window's frames alone: a move makes a new one (Design note 5). */
  readonly pacer: FramePacer;
  /** The device px the view was last sized to, `null` before it was. */
  sizedPx: ViewSize | null;
}

/** Whether two sizes are the same. */
function sameSize(a: ViewSize, b: ViewSize): boolean {
  return a.widthPx === b.widthPx && a.heightPx === b.heightPx;
}

/**
 * The canvas a GPU panel draws through, on the dock's one engine, in whichever window the panel
 * stands (plan W05, Design notes 3 to 6).
 *
 * @remarks
 * Its view is made at a frame, on a canvas that stands in the host's document, in a window that may
 * still hold one (`DockGpu.stands`), and is held in that window under the release rule
 * (`DockGpu.viewsIn`). Dockview moves a panel's content into another window before it reports the
 * move, so the surface goes by its canvas: a held view whose canvas has left the document it was
 * made in is released by `move`, found at each frame and at the host's window or visibility change.
 * After any release but the unmount it renders a new canvas, keyed by its count of releases, in
 * the portal's current document; an adopted canvas is never configured again. A canvas the engine
 * refuses a view is logged and drawn on no more.
 *
 * It asks for its window's frames only while the host is visible and keeps its view while hidden,
 * so a tab switch draws at once, and a panel restored as a background tab configures its canvas
 * once, at its first visible frame. Each view has its own {@link FramePacer} in the launch's
 * `framePacing`, which decides the frames it draws in at `rateHz` and measures its window's
 * period. The view is sized to the host's size times its ratio when made, and again as either
 * changes, a popout reaching a display of another scale among them. A draw goes ahead only where
 * {@link maySubmit} allows it.
 */
export function GpuSurface({ host, viewName, label, rateHz, draw, state }: GpuSurfaceProps) {
  const engine = useDockEngine();
  const gpu = useDockGpu();
  const [releases, setReleases] = useState(0);
  // The canvas as React mounts it, a new one at each release's key.
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  // The panel's latest draw and rate, so that a new callback or rate reaches the frames without a
  // new view: the pacer keeps a beat for each rate.
  const onDraw = useEffectEvent((view: RenderView, frame: GpuFrame): void => {
    draw(view, frame);
  });
  const drawsNow = useEffectEvent((pacer: FramePacer): boolean => pacer.draws(rateHz));
  useEffect(() => {
    if (engine.kind !== "ready" || canvas === null) {
      return undefined;
    }
    let holding: Holding | null = null;
    // Read through the object: a release found at a window or visibility change ends the loop.
    const life = { ended: false };
    /** The frame asked of the host, `null` while none is. */
    let asked: (() => void) | null = null;
    const record = (patch: Partial<GpuViewState>): void => {
      state.set({ ...state.get(), ...patch });
    };
    const unask = (): void => {
      asked?.();
      asked = null;
    };
    /** Sizes the held view to the host's device px, where they changed since it was last sized. */
    const fit = (): void => {
      const view = holding?.held.view() ?? null;
      const sizePx = framePx(host);
      if (holding === null || view === null || sizePx === null) {
        return;
      }
      if (holding.sizedPx === null || !sameSize(holding.sizedPx, sizePx)) {
        view.resize(sizePx);
        holding.sizedPx = sizePx;
      }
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
      unask();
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
          pacer: new FramePacer(gpu.framePacing),
          sizedPx: null,
        },
      };
    };
    /** Asks the host's next frame, while it is shown and none is asked. */
    const ask = (): void => {
      if (!life.ended && asked === null && host.visible.get()) {
        asked = host.requestFrame(frame);
      }
    };
    const frame = (nowMs: number): void => {
      asked = null;
      if (life.ended) {
        return;
      }
      const hostWindow = host.window.get();
      if (holding === null) {
        const making = make(hostWindow);
        switch (making.kind) {
          case "refused":
            // The loop ends, a show included: the engine refused this canvas, and asking again
            // would fare no better.
            life.ended = true;
            return;
          case "made":
            holding = making.holding;
            fit();
            break;
          case "not-yet":
            break;
        }
      } else if (releasedNow()) {
        // The loop ends here; the new canvas's starts the next view's.
        return;
      } else {
        holding.pacer.frame(nowMs);
        const due = drawsNow(holding.pacer);
        const view = holding.held.view();
        const sizePx = framePx(host);
        if (
          due &&
          view !== null &&
          sizePx !== null &&
          maySubmit(holding.held, canvas, holding.madeIn, hostWindow)
        ) {
          onDraw(view, { nowMs, periodMs: holding.pacer.periodMs, sizePx });
        }
      }
      ask();
    };
    ask();
    const stopWindow = host.window.watch(() => {
      releasedNow();
    });
    const stopVisible = host.visible.watch(() => {
      if (releasedNow()) {
        return;
      }
      if (host.visible.get()) {
        ask();
      } else {
        unask();
      }
    });
    // A size found on a canvas that has moved is the next view's: the release comes first.
    const refit = (): void => {
      if (!releasedNow()) {
        fit();
      }
    };
    const stopSize = host.size.watch(refit);
    const stopRatio = host.devicePixelRatio.watch(refit);
    return () => {
      life.ended = true;
      unask();
      stopWindow();
      stopVisible();
      stopSize();
      stopRatio();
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
  return (
    <canvas
      key={releases}
      ref={setCanvas}
      className="gpu-surface"
      // A picture, not a control: it takes no focus, and the panel says what it shows in words.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="img"
      aria-label={label}
    />
  );
}
