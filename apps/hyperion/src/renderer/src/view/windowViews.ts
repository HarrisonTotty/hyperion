/**
 * The release rule for views drawn in a window that can close under them (R01.T13's rule, as
 * R07.T21 amended it, per window; plan W05, Design note 2): each view drawn in a window is
 * dropped once, at the first of the opener's close of the window, the window's `pagehide`, a
 * move of its panel to another window and its unmount.
 *
 * @remarks
 * Where the opener closes a window itself, it drops the window's views (their contexts and
 * attachments, by `dispose()`) before the call, without waiting for the `pagehide`: R07.T21's
 * hidden smoke found the `pagehide` one of the opener's frames after the opener's `close()`, and
 * that frame would submit to a closing context. Every other close, the user's among them, is met
 * on the window's `pagehide`. A dock window holds several views and drops one while it stays open,
 * so {@link windowViewsOf} holds them all; {@link holdChildView} is R07.T21's one view in one
 * child on top of it, as the child-window smoke uses it. A close the opener did not make can still
 * leave a frame between the close and the `pagehide`, so a "context configuration is invalid"
 * error from a closing window stays expected, never a fault.
 */

import type { RenderView } from "./engine/types";

/**
 * What dropped a view: the opener's close of its window, the window's `pagehide`, a move of its
 * panel to another window, or its unmount.
 */
export type ViewRelease = "close" | "pagehide" | "move" | "unmount";

/**
 * What drops a view as its window closes: the opener's own close of the window, or the window's
 * `pagehide`. A child window's view has no other release.
 */
export type ChildRelease = "close" | "pagehide";

/** A window as its views' release reads it: its `close()` and its `pagehide` listeners. */
export interface ClosingWindow {
  close(): void;
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

/** A view held in a window until its release. */
export interface HeldView {
  /** The view while it may be drawn, `null` once it is dropped. */
  view(): RenderView | null;
  /** What dropped the view, `null` while it is held. */
  releasedBy(): ViewRelease | null;
  /**
   * Drops the view while its window stays open: its panel moved to another window, or unmounted.
   * Does nothing once the view is dropped.
   */
  release(by: "move" | "unmount"): void;
}

/** Every view held in one window, each dropped once under the release rule. */
export interface WindowViews {
  /**
   * Holds `view`, drawn on `canvas`, in this window until its release; the window's `pagehide` is
   * listened for while it holds any view.
   *
   * @param canvas - The view's canvas, which {@link WindowViews.releaseIn} looks for; `null` leaves
   *   the view out of every `releaseIn` (the child-window smoke's).
   * @throws Error once {@link WindowViews.dispose} has been called: a broken invariant.
   */
  hold(view: RenderView, canvas: Node | null): HeldView;
  /** The opener's close of the window, called before it: drops every view held, by `close`. */
  closing(): void;
  /**
   * Drops, by `by`, every view held here whose canvas stands in `document`, connected or not (its
   * owner document): another window's close or `pagehide`, met for a canvas that moved into that
   * window while its view is still held here.
   */
  releaseIn(document: Document, by: ChildRelease): void;
  /** Stops listening for the window's `pagehide`, and drops nothing. */
  dispose(): void;
}

/** One view and its canvas: held, or dropped and by what. */
interface Holding {
  readonly canvas: Node | null;
  state:
    | { readonly kind: "held"; readonly view: RenderView }
    | { readonly kind: "dropped"; readonly by: ViewRelease };
}

/**
 * Holds every view drawn in `window` under the release rule (Design note 2).
 *
 * @remarks
 * A view drops at the first of {@link WindowViews.closing}, the window's `pagehide`, a
 * {@link WindowViews.releaseIn} that finds its canvas and its own {@link HeldView.release}; it is
 * disposed of then, and every later release of it does nothing. One `pagehide` listener serves
 * all the window's views: added with the first view held, it goes with the last one dropped.
 */
export function windowViewsOf(window: ClosingWindow): WindowViews {
  /** The views still held, in the order they were held. */
  const held = new Set<Holding>();
  let listening = false;
  let disposed = false;

  const onPagehide = (): void => {
    dropWhere(() => true, "pagehide");
  };
  /** Listens for the `pagehide` while any view is held, until the views are disposed of. */
  const listenWhileHeld = (): void => {
    const wanted = !disposed && held.size > 0;
    if (wanted && !listening) {
      window.addEventListener("pagehide", onPagehide);
    } else if (!wanted && listening) {
      window.removeEventListener("pagehide", onPagehide);
    }
    listening = wanted;
  };
  const drop = (holding: Holding, by: ViewRelease): void => {
    const { state } = holding;
    if (state.kind === "dropped") {
      return;
    }
    // Dropped before it is disposed of, so that a release its disposal raises finds nothing.
    held.delete(holding);
    holding.state = { kind: "dropped", by };
    listenWhileHeld();
    state.view.dispose();
  };
  // Over the views held when it is called: one held as another is disposed of stays held.
  const dropWhere = (wanted: (holding: Holding) => boolean, by: ViewRelease): void => {
    for (const holding of Array.from(held)) {
      if (wanted(holding)) {
        drop(holding, by);
      }
    }
  };

  return {
    hold: (view, canvas) => {
      if (disposed) {
        throw new Error("a window's views were disposed of, so they hold no other view");
      }
      const holding: Holding = { canvas, state: { kind: "held", view } };
      held.add(holding);
      listenWhileHeld();
      return {
        view: () => (holding.state.kind === "held" ? holding.state.view : null),
        releasedBy: () => (holding.state.kind === "dropped" ? holding.state.by : null),
        release: (by) => {
          drop(holding, by);
        },
      };
    },
    closing: () => {
      dropWhere(() => true, "close");
    },
    releaseIn: (document, by) => {
      dropWhere(
        (holding) => holding.canvas !== null && holding.canvas.ownerDocument === document,
        by,
      );
    },
    dispose: () => {
      disposed = true;
      listenWhileHeld();
    },
  };
}

/** Whether a view's release is one a child window's view can have: its window's close. */
export function isChildRelease(release: ViewRelease): release is ChildRelease {
  let child: boolean;
  switch (release) {
    case "close":
    case "pagehide":
      child = true;
      break;
    case "move":
    case "unmount":
      child = false;
      break;
  }
  return child;
}

/** A child window's view, held until the opener's `close()` of it or the child's `pagehide`. */
export interface HeldChildView {
  /** The view while the child may be drawn, `null` once it is dropped. */
  view(): RenderView | null;
  /** What dropped the view, `null` while it is held. */
  releasedBy(): ChildRelease | null;
  /** The opener's close of the child: drops the view, then closes the window. */
  close(): void;
}

/**
 * Holds `view`, a view of the opener's engine on a canvas in `child`, under the release rule
 * (R07.T21's hold, on {@link windowViewsOf}).
 *
 * @remarks
 * Where the opener closes the child itself, {@link HeldChildView.close} disposes of the view
 * before it closes the window; every other close is met on the child's `pagehide`. Whichever comes
 * first disposes of the view; the other does nothing, so it is disposed of once. The `pagehide`
 * listener is removed with the view. Nothing moves or unmounts a child's view, so
 * {@link HeldChildView.releasedBy} throws on such a release, a broken invariant.
 */
export function holdChildView(child: ClosingWindow, view: RenderView): HeldChildView {
  const views = windowViewsOf(child);
  const held = views.hold(view, null);
  return {
    view: () => held.view(),
    releasedBy: () => {
      const cause = held.releasedBy();
      if (cause === null || isChildRelease(cause)) {
        return cause;
      }
      throw new Error(
        `a child window's view was released by ${cause}, which no child's hold makes`,
      );
    },
    close: () => {
      // Dropped first, so that a `pagehide` that `close()` raises at once finds nothing to drop.
      views.closing();
      child.close();
    },
  };
}
