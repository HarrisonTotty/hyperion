import { within } from "@testing-library/react";
import type { IDockviewPanel, LiveRegionEvent } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { announcements } from "../test/liveRegions";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { openerWindow, secondWindow } from "../test/secondWindow";
import { createDockAnnouncer, DOCK_ANNOUNCEMENTS_LABEL, type DockAnnouncer } from "./announcer";
import { addDockDocumentSetup, openDockDocument } from "./dockDocuments";
import { watchPopouts } from "./popouts";

/** The dock's one output in `document`, which must stand. */
function outputIn(document: Document): HTMLElement {
  return within(document.body).getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL });
}

/** Opens `document` as a dock document until the test ends, its canvases answering no context. */
function openedDocument(document: Document): () => void {
  const view = document.defaultView;
  if (view === null) {
    throw new Error("a dock document stands in a window");
  }
  vi.spyOn(view.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const close = openDockDocument(document);
  onTestFinished(close);
  return close;
}

/** An announcer whose output stands in the test's document until the test ends. */
function announcerHere(): DockAnnouncer {
  const announcer = createDockAnnouncer();
  onTestFinished(announcer.setup(document));
  return announcer;
}

/** A panel of a fixture's dock, titled `title`. */
function panelTitled(title: string): IDockviewPanel {
  return dockFixture().api.addPanel({ id: "list-test", component: "list-test", title });
}

describe("the dock's announcer (plan W07, Design note 12)", () => {
  it("puts one polite output in each dock document as it opens", () => {
    const announcer = createDockAnnouncer();
    onTestFinished(addDockDocumentSetup(announcer.setup));
    const second = secondWindow();
    openedDocument(document);
    openedDocument(second.document);

    // An `output` is a polite `status` region by itself; `getByRole` finds exactly one in each.
    expect([outputIn(document), outputIn(second.document)]).toEqual([
      expect.any(Object),
      expect.any(Object),
    ]);
  });

  it("takes its output away as a document closes", () => {
    const announcer = createDockAnnouncer();
    onTestFinished(addDockDocumentSetup(announcer.setup));
    const second = secondWindow();
    openedDocument(document);
    const close = openedDocument(second.document);
    close();

    expect([
      outputIn(document).isConnected,
      within(second.document.body).queryByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }),
    ]).toEqual([true, null]);
  });

  it("speaks in the document whose window has the focus", () => {
    const announcer = announcerHere();
    const second = secondWindow();
    onTestFinished(announcer.setup(second.document));
    const focused = vi.spyOn(second.document, "hasFocus").mockReturnValue(true);
    announcer.announce("LIST TEST HIDDEN");
    const inPopout = [outputIn(document).textContent, outputIn(second.document).textContent];
    focused.mockReturnValue(false);
    announcer.announce("TEST PATTERN HIDDEN");

    expect([
      inPopout,
      [outputIn(document).textContent, outputIn(second.document).textContent],
    ]).toEqual([
      ["", "LIST TEST HIDDEN"],
      ["TEST PATTERN HIDDEN", ""],
    ]);
  });

  it("speaks in the main window as a popout's last panel, hidden there, closes it", async () => {
    const { opened } = popoutWindows();
    const { api, announcer } = dockFixture();
    onTestFinished(addDockDocumentSetup(announcer.setup));
    openedDocument(document);
    // The popout's document opens as a dock document as Dockview tells its group (plan W03).
    onTestFinished(watchPopouts(api, null));
    const panel = api.addPanel({ id: "list-test", component: "list-test", title: "LIST TEST" });
    const popout = await poppedOut(api, panel, opened);
    vi.spyOn(popout.second.window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    vi.spyOn(popout.second.document, "hasFocus").mockReturnValue(true);
    const heard = await announcements(async () => {
      panel.api.close();
      await Promise.resolve();
    });

    expect([api.getPopouts().length, heard.map((region) => region.textContent)]).toEqual([
      0,
      ["LIST TEST HIDDEN"],
    ]);
  });

  it("keeps only the latest words, in the window that spoke them", () => {
    const announcer = announcerHere();
    const second = secondWindow();
    onTestFinished(announcer.setup(second.document));
    announcer.announce("LIST TEST HIDDEN");
    vi.spyOn(second.document, "hasFocus").mockReturnValue(true);
    announcer.announce("LIST TEST SHOWN");

    expect([outputIn(document).textContent, outputIn(second.document).textContent]).toEqual([
      "",
      "LIST TEST SHOWN",
    ]);
  });

  it("stands first in each document's body, out of the page's flow", () => {
    // The page's own root, as the main window's stands before the dock's setup runs.
    const root = document.createElement("div");
    document.body.append(root);
    onTestFinished(() => {
      root.remove();
    });
    announcerHere();

    expect(document.body.firstElementChild).toBe(outputIn(document));
  });

  it("speaks a repeated message again", async () => {
    const frames = openerWindow();
    const announcer = announcerHere();
    announcer.announce("LIST TEST HIDDEN");
    let cleared: string | null = null;
    const heard = await announcements(async () => {
      announcer.announce("LIST TEST HIDDEN");
      cleared = outputIn(document).textContent;
      await Promise.resolve();
      frames.runFrames(16);
      await Promise.resolve();
    });

    // Cleared at once, which says nothing, then set again in the next frame, which is heard.
    expect([cleared, heard.length, outputIn(document).textContent]).toEqual([
      "",
      1,
      "LIST TEST HIDDEN",
    ]);
  });

  it("gives a panel's close and open in W02's words", async () => {
    const { api, announcer } = dockFixture();
    onTestFinished(announcer.setup(document));
    const opened = await announcements(async () => {
      api.addPanel({ id: "list-test", component: "list-test", title: "LIST TEST" });
      await Promise.resolve();
    });
    const shown = outputIn(document).textContent;
    const closed = await announcements(async () => {
      api.getPanel("list-test")?.api.close();
      await Promise.resolve();
    });

    expect([opened.length, shown, closed.length, outputIn(document).textContent]).toEqual([
      1,
      "LIST TEST SHOWN",
      1,
      "LIST TEST HIDDEN",
    ]);
  });

  it("says nothing for any other event", () => {
    const { getAnnouncement } = createDockAnnouncer();
    const panel = panelTitled("LIST TEST");
    const kinds: ReadonlyArray<LiveRegionEvent["kind"]> = [
      "maximize",
      "restore",
      "float",
      "dock",
      "popout",
    ];

    expect(kinds.map((kind) => getAnnouncement({ kind, panel }))).toEqual(kinds.map(() => null));
  });

  it("says nothing of Dockview's while held", async () => {
    const { api, announcer } = dockFixture();
    onTestFinished(announcer.setup(document));
    announcer.hold();
    const held = await announcements(async () => {
      api.addPanel({ id: "list-test", component: "list-test", title: "LIST TEST" });
      await Promise.resolve();
    });

    expect(held).toEqual([]);
  });

  it("speaks its own words while held", () => {
    const announcer = announcerHere();
    announcer.hold();
    announcer.announce("LIST TEST MOVED: right of TEST PATTERN");

    expect(outputIn(document).textContent).toBe("LIST TEST MOVED: right of TEST PATTERN");
  });

  it("speaks Dockview's again once its holds are released, a release counting once", () => {
    const { api, announcer } = dockFixture();
    onTestFinished(announcer.setup(document));
    const first = announcer.hold();
    const second = announcer.hold();
    first();
    first();
    api.addPanel({ id: "list-test", component: "list-test", title: "LIST TEST" });
    const whileOneHeld = outputIn(document).textContent;
    second();
    api.getPanel("list-test")?.api.close();

    expect([whileOneHeld, outputIn(document).textContent]).toEqual(["", "LIST TEST HIDDEN"]);
  });
});
