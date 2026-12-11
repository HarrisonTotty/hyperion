/**
 * The dock's GPU views, held by window (plan W05, Design note 2): each window's views under
 * R07.T21's release rule (`view/windowViews.ts`), and the releases a closing window owes the views
 * held in the others.
 *
 * @remarks
 * A view is held in the window it was made in, and drops at the first of the opener's close of
 * that window ({@link DockViews.closing}, from W03's `onWillClosePopoutWindow` handler), the
 * window's `pagehide`, a move of its panel and its unmount. A window's close or `pagehide` also drops
 * every view held in another window whose canvas stands in its document: a canvas Dockview has
 * moved there before its report of the move came (Design note 3). The other windows are the dock's
 * open documents', heard through {@link DockViews.documentSetup}, which W03's
 * `addDockDocumentSetup` runs on each. A closed window's holds are forgotten, and no view is held
 * in it again: Dockview tells the close while the window still stands, so its panels' surfaces must
 * make no new view there (W05.T3), and {@link DockViews.viewsIn} refuses one.
 */

import type { DockDocumentSetup } from "../dockDocuments";
import { type ChildRelease, windowViewsOf, type WindowViews } from "../../view/windowViews";

/** The dock's GPU views by window, and the releases between windows. */
export class DockViews {
  /** Each window's views, made at its first view. */
  readonly #held = new WeakMap<Window, WindowViews>();
  /** The windows of the dock's open documents, whose views a closing window's release reaches. */
  readonly #windows = new Set<Window>();
  /** The windows past their closing or their `pagehide`, which hold no view again. */
  readonly #gone = new WeakSet<Window>();

  /**
   * The views held in `window`, made at its first view (Design note 2).
   *
   * @throws Error for a window past its closing or its `pagehide`, where no view may be held: a
   *   broken invariant.
   */
  viewsIn(window: Window): WindowViews {
    if (this.#gone.has(window)) {
      throw new Error("a dock window past its closing holds no new view");
    }
    const known = this.#held.get(window);
    if (known !== undefined) {
      return known;
    }
    const views = windowViewsOf(window);
    this.#held.set(window, views);
    return views;
  }

  /**
   * Whether `window` may hold a view: not past its closing or its `pagehide` (W05.T3's surface asks
   * before it makes one).
   */
  stands(window: Window): boolean {
    return !this.#gone.has(window);
  }

  /**
   * The opener's close of `window`, before it (W03's `onWillClosePopoutWindow` handler, ahead of
   * main's close): drops every view held there, and every view held elsewhere whose canvas stands
   * in its document.
   */
  closing(window: Window): void {
    this.#held.get(window)?.closing();
    this.#leave(window, "close");
  }

  /**
   * Each dock document's setup (`addDockDocumentSetup`): its window's `pagehide`, for a close that
   * bypassed Dockview, drops every view held elsewhere whose canvas stands in its document; its own
   * views drop on their own `pagehide` listener.
   */
  readonly documentSetup: DockDocumentSetup = (document) => {
    const window = document.defaultView;
    if (window === null) {
      return () => undefined;
    }
    this.#windows.add(window);
    const onPagehide = (): void => {
      this.#leave(window, "pagehide");
    };
    window.addEventListener("pagehide", onPagehide);
    return () => {
      window.removeEventListener("pagehide", onPagehide);
      this.#windows.delete(window);
    };
  };

  /** `window` closing by `by`: its holds forgotten, and the others' canvases there released. */
  #leave(window: Window, by: ChildRelease): void {
    this.#gone.add(window);
    this.#held.delete(window);
    for (const other of this.#windows) {
      if (other !== window) {
        this.#held.get(other)?.releaseIn(window.document, by);
      }
    }
  }
}
