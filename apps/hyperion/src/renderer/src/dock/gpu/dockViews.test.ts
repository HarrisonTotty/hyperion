import { describe, expect, it, onTestFinished } from "vitest";

import { secondWindow } from "../../test/secondWindow";
import type { RenderView } from "../../view/engine/types";
import { addDockDocumentSetup, openDockDocument } from "../dockDocuments";
import { DockViews } from "./dockViews";

/** A view that does nothing. */
function idleView(name: string): RenderView {
  return {
    name,
    resize: () => {},
    render: () => {},
    readBack: () => Promise.resolve(new Uint8Array(0)),
    dispose: () => {},
  };
}

/** A canvas standing in `doc`. */
function canvasIn(doc: Document): HTMLCanvasElement {
  const canvas = doc.createElement("canvas");
  doc.body.append(canvas);
  return canvas;
}

/** The dock's views, their setup running on every dock document until the test ends. */
function dockViews(): DockViews {
  const views = new DockViews();
  onTestFinished(addDockDocumentSetup(views.documentSetup));
  return views;
}

/** Opens `doc` as a dock document; the returned call closes it, as does the test's end. */
function openedAsDock(doc: Document): () => void {
  const close = openDockDocument(doc);
  onTestFinished(close);
  return close;
}

describe("the dock's views by window", () => {
  it("holds nothing in a window after its closing or pagehide", () => {
    const views = dockViews();
    const [closed, hidden] = [secondWindow(), secondWindow()];
    openedAsDock(hidden.document);
    views.viewsIn(closed.window).hold(idleView("closed"), canvasIn(closed.document));
    views.viewsIn(hidden.window).hold(idleView("hidden"), canvasIn(hidden.document));
    const before = [views.stands(closed.window), views.stands(hidden.window)];
    views.closing(closed.window);
    hidden.window.dispatchEvent(new hidden.window.Event("pagehide"));

    expect([before, views.stands(closed.window), views.stands(hidden.window)]).toEqual([
      [true, true],
      false,
      false,
    ]);
    expect(() => views.viewsIn(closed.window)).toThrow(/past its closing/);
    expect(() => views.viewsIn(hidden.window)).toThrow(/past its closing/);
  });

  it("stops hearing a window's pagehide once its dock document closes", () => {
    const views = dockViews();
    const popout = secondWindow();
    openedAsDock(document);
    const close = openedAsDock(popout.document);
    const moved = canvasIn(document);
    popout.document.body.append(moved);
    const held = views.viewsIn(window).hold(idleView("moved"), moved);
    close();
    popout.window.dispatchEvent(new popout.window.Event("pagehide"));

    expect(held.releasedBy()).toBeNull();
  });

  it("releases only in the open dock documents' windows", () => {
    const views = dockViews();
    const [open, notDock, closing] = [secondWindow(), secondWindow(), secondWindow()];
    openedAsDock(open.document);
    // Canvases moved into the closing window, held in a dock document's window and in another's.
    const movedFromOpen = canvasIn(open.document);
    closing.document.body.append(movedFromOpen);
    const movedFromOther = canvasIn(notDock.document);
    closing.document.body.append(movedFromOther);
    const inOpen = views.viewsIn(open.window).hold(idleView("open"), movedFromOpen);
    const inOther = views.viewsIn(notDock.window).hold(idleView("other"), movedFromOther);
    views.closing(closing.window);

    expect([inOpen.releasedBy(), inOther.releasedBy()]).toEqual(["close", null]);
  });

  it("lets a document with no window be", () => {
    const views = new DockViews();
    const end = views.documentSetup(document.implementation.createHTMLDocument("no window"));

    expect(end).not.toThrow();
  });
});
