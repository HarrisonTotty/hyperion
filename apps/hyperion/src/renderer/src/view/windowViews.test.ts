import { describe, expect, it } from "vitest";

import type { FrameSubmission, RenderView } from "./engine/types";
import {
  type ClosingWindow,
  type HeldChildView,
  type HeldView,
  holdChildView,
  isChildRelease,
  type ViewRelease,
  type WindowViews,
  windowViewsOf,
} from "./windowViews";

/** A window whose `pagehide` comes only when the test fires it, as a late one does. */
class FakeWindow implements ClosingWindow {
  closes = 0;
  /** Runs inside `close()`, for a `pagehide` that comes at once. */
  onClose: () => void = () => {};
  /** Every listener added and not removed, a listener added twice twice. */
  readonly listeners: Array<() => void> = [];

  close(): void {
    this.closes += 1;
    this.onClose();
  }
  addEventListener(_type: "pagehide", listener: () => void): void {
    this.listeners.push(listener);
  }
  removeEventListener(_type: "pagehide", listener: () => void): void {
    const at = this.listeners.indexOf(listener);
    if (at >= 0) {
      this.listeners.splice(at, 1);
    }
  }
  firePagehide(): void {
    // Over a copy, since a listener removes itself.
    for (const listener of this.listeners.slice()) {
      listener();
    }
  }
}

/** A view that counts its disposals and the frames it was given. */
function countingView(name = "child instrument"): RenderView & {
  disposals: number;
  frames: number;
  /** Runs inside `dispose()`, for a release or a hold that a disposal raises. */
  onDispose: () => void;
} {
  return {
    name,
    disposals: 0,
    frames: 0,
    onDispose: () => {},
    resize: () => {},
    render() {
      this.frames += 1;
    },
    readBack: () => Promise.resolve(new Uint8Array(0)),
    dispose() {
      this.disposals += 1;
      this.onDispose();
    },
  };
}

const FRAME: FrameSubmission = {
  label: "child instrument",
  viewRotation: new Float32Array(16),
  projection: new Float32Array(16),
  draws: [],
  postProcesses: [],
};

/** One of the opener's frames: it draws the child's view while one is held. */
function openerFrame(held: HeldChildView): void {
  held.view()?.render(FRAME);
}

/** A canvas standing in `doc`, the main window's document by default. */
function canvasIn(doc: Document = document): HTMLCanvasElement {
  const canvas = doc.createElement("canvas");
  doc.body.append(canvas);
  return canvas;
}

describe("the child's view, dropped at the first of the opener's close and its pagehide", () => {
  it("is dropped at the opener's close, before a pagehide that comes after the next frame", () => {
    const child = new FakeWindow();
    const view = countingView();
    const held = holdChildView(child, view);
    openerFrame(held);
    held.close();
    expect([view.disposals, held.view(), held.releasedBy(), child.closes]).toEqual([
      1,
      null,
      "close",
      1,
    ]);
    openerFrame(held);
    child.firePagehide();
    expect([view.frames, view.disposals, held.releasedBy()]).toEqual([1, 1, "close"]);
  });

  it("is dropped before the window closes, so a pagehide inside close() drops nothing", () => {
    const child = new FakeWindow();
    const view = countingView();
    const held = holdChildView(child, view);
    let disposalsAtClose: number | null = null;
    child.onClose = () => {
      disposalsAtClose = view.disposals;
      child.firePagehide();
    };
    held.close();
    expect([disposalsAtClose, view.disposals, held.releasedBy()]).toEqual([1, 1, "close"]);
  });

  it("is dropped on the pagehide of a close the opener did not make, and once only", () => {
    const child = new FakeWindow();
    const view = countingView();
    const held = holdChildView(child, view);
    child.firePagehide();
    expect([view.disposals, held.view(), held.releasedBy()]).toEqual([1, null, "pagehide"]);
    held.close();
    child.firePagehide();
    expect([view.disposals, held.releasedBy()]).toEqual([1, "pagehide"]);
  });

  it("stops listening for the pagehide once the view is dropped", () => {
    const child = new FakeWindow();
    const held = holdChildView(child, countingView());
    expect(child.listeners).toHaveLength(1);
    held.close();
    expect(child.listeners).toHaveLength(0);
  });
});

describe("a window's views, each dropped at the first of its releases", () => {
  it("drops every view of a window at its closing", () => {
    const popout = new FakeWindow();
    const views = windowViewsOf(popout);
    const [a, b] = [countingView("a"), countingView("b")];
    const held = [views.hold(a, canvasIn()), views.hold(b, null)];
    views.closing();
    expect([
      a.disposals,
      b.disposals,
      held.map((one) => [one.view(), one.releasedBy()]),
      popout.closes,
    ]).toEqual([
      1,
      1,
      [
        [null, "close"],
        [null, "close"],
      ],
      0,
    ]);
  });

  it("a move drops one view and the pagehide the rest", () => {
    const popout = new FakeWindow();
    const views = windowViewsOf(popout);
    const [a, b, c] = [countingView("a"), countingView("b"), countingView("c")];
    const heldA = views.hold(a, canvasIn());
    const heldB = views.hold(b, canvasIn());
    const heldC = views.hold(c, canvasIn());
    heldA.release("move");
    expect([a.disposals, b.disposals, heldA.releasedBy(), heldB.view()]).toEqual([1, 0, "move", b]);
    popout.firePagehide();
    expect([
      [a.disposals, b.disposals, c.disposals],
      [heldA.releasedBy(), heldB.releasedBy(), heldC.releasedBy()],
    ]).toEqual([
      [1, 1, 1],
      ["move", "pagehide", "pagehide"],
    ]);
  });

  it("releases in a document only the views whose canvas stands there", () => {
    const main = windowViewsOf(new FakeWindow());
    const popoutDocument = document.implementation.createHTMLDocument("popout");
    const moved = canvasIn();
    // Dockview's move of an `always` panel: its content appended in the popout's document.
    popoutDocument.body.append(moved);
    const detached = popoutDocument.createElement("canvas");
    const held = [
      main.hold(countingView("moved"), moved),
      main.hold(countingView("detached"), detached),
      main.hold(countingView("home"), canvasIn()),
      main.hold(countingView("untracked"), null),
    ];
    main.releaseIn(popoutDocument, "pagehide");
    expect(held.map((one) => one.releasedBy())).toEqual(["pagehide", "pagehide", null, null]);
  });

  it("disposes of each view once, in any order", () => {
    const popoutDocument = document.implementation.createHTMLDocument("popout");
    interface Held {
      readonly views: WindowViews;
      readonly popout: FakeWindow;
      readonly moving: HeldView;
      readonly unmounting: HeldView;
    }
    /** Each release: the first two reach one view each, the rest both, whose canvases stand in the popout. */
    const steps: ReadonlyArray<{
      readonly name: string;
      readonly by: ViewRelease;
      readonly reaches: "moving" | "unmounting" | "both";
      readonly run: (held: Held) => void;
    }> = [
      { name: "move", by: "move", reaches: "moving", run: (held) => held.moving.release("move") },
      {
        name: "unmount",
        by: "unmount",
        reaches: "unmounting",
        run: (held) => held.unmounting.release("unmount"),
      },
      { name: "closing", by: "close", reaches: "both", run: (held) => held.views.closing() },
      {
        name: "pagehide",
        by: "pagehide",
        reaches: "both",
        run: (held) => held.popout.firePagehide(),
      },
      {
        name: "releaseIn",
        by: "close",
        reaches: "both",
        run: (held) => held.views.releaseIn(popoutDocument, "close"),
      },
    ];
    for (const order of permutations(steps)) {
      const popout = new FakeWindow();
      const views = windowViewsOf(popout);
      const [moved, unmounted] = [countingView("moved"), countingView("unmounted")];
      const held: Held = {
        views,
        popout,
        moving: views.hold(moved, canvasIn(popoutDocument)),
        unmounting: views.hold(unmounted, canvasIn(popoutDocument)),
      };
      for (const step of order) {
        step.run(held);
      }
      const firstFor = (view: "moving" | "unmounting"): ViewRelease | undefined =>
        order.find((step) => step.reaches === view || step.reaches === "both")?.by;
      // The order rides with the figures, so that a failure names it.
      const named = order.map((step) => step.name).join(" → ");
      expect([
        named,
        moved.disposals,
        unmounted.disposals,
        held.moving.releasedBy(),
        held.unmounting.releasedBy(),
      ]).toEqual([named, 1, 1, firstFor("moving"), firstFor("unmounting")]);
    }
  });

  it("drops nothing more when a view's disposal releases it again", () => {
    const popout = new FakeWindow();
    const views = windowViewsOf(popout);
    const view = countingView();
    const held = views.hold(view, canvasIn());
    view.onDispose = () => {
      held.release("unmount");
      popout.firePagehide();
      views.closing();
    };
    views.closing();
    expect([view.disposals, held.releasedBy()]).toEqual([1, "close"]);
  });

  it("keeps a view held as another is disposed of", () => {
    const popout = new FakeWindow();
    const views = windowViewsOf(popout);
    const first = countingView("first");
    const later = countingView("later");
    views.hold(first, canvasIn());
    const heldLater: HeldView[] = [];
    first.onDispose = () => {
      heldLater.push(views.hold(later, canvasIn()));
    };
    views.closing();
    expect([
      first.disposals,
      later.disposals,
      heldLater[0]?.view(),
      popout.listeners.length,
    ]).toEqual([1, 0, later, 1]);
  });

  it("stops listening with its last view", () => {
    const popout = new FakeWindow();
    const views = windowViewsOf(popout);
    const a = views.hold(countingView("a"), canvasIn());
    const b = views.hold(countingView("b"), canvasIn());
    const counts = [popout.listeners.length];
    a.release("move");
    counts.push(popout.listeners.length);
    b.release("unmount");
    counts.push(popout.listeners.length);
    views.hold(countingView("c"), canvasIn());
    counts.push(popout.listeners.length);
    expect(counts).toEqual([1, 1, 0, 1]);
  });

  it("stops listening at its disposal and drops nothing", () => {
    const popout = new FakeWindow();
    const views = windowViewsOf(popout);
    const view = countingView();
    const held = views.hold(view, canvasIn());
    views.dispose();
    popout.firePagehide();
    expect([popout.listeners.length, view.disposals, held.view()]).toEqual([0, 0, view]);
  });

  it("still drops its views by closing, releaseIn and release once disposed of", () => {
    const popoutDocument = document.implementation.createHTMLDocument("popout");
    const releases: ReadonlyArray<{
      readonly by: ViewRelease;
      readonly run: (views: WindowViews, held: HeldView) => void;
    }> = [
      { by: "close", run: (views) => views.closing() },
      { by: "pagehide", run: (views) => views.releaseIn(popoutDocument, "pagehide") },
      { by: "move", run: (_views, held) => held.release("move") },
      { by: "unmount", run: (_views, held) => held.release("unmount") },
    ];
    const results = releases.map((release) => {
      const views = windowViewsOf(new FakeWindow());
      const view = countingView(release.by);
      const held = views.hold(view, canvasIn(popoutDocument));
      views.dispose();
      release.run(views, held);
      return [view.disposals, held.view(), held.releasedBy()];
    });
    expect(results).toEqual(releases.map((release) => [1, null, release.by]));
  });

  it("holds no view once disposed of", () => {
    const views = windowViewsOf(new FakeWindow());
    views.dispose();
    expect(() => views.hold(countingView(), null)).toThrow(/disposed of/);
  });
});

describe("a child's releases", () => {
  it("are its window's close and pagehide, never a panel's move or unmount", () => {
    const releases: ReadonlyArray<ViewRelease> = ["close", "pagehide", "move", "unmount"];
    expect(releases.filter((release) => isChildRelease(release))).toEqual(["close", "pagehide"]);
  });
});

/** Every order of `items`. */
function permutations<T>(items: ReadonlyArray<T>): ReadonlyArray<ReadonlyArray<T>> {
  if (items.length <= 1) {
    return [items];
  }
  return items.flatMap((item, at) =>
    permutations(items.toSpliced(at, 1)).map((rest) => [item].concat(rest)),
  );
}
