import { act, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { nthPopout, popoutWindows } from "../test/popoutWindows";
import { secondWindow } from "../test/secondWindow";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { addDockDocumentSetup, type DockDocumentSetup, openDockDocument } from "./dockDocuments";
import { popOut } from "./popouts";

/** A setup that records the documents it starts and ends on. */
function recordedSetup(): {
  readonly setup: DockDocumentSetup;
  readonly started: Document[];
  readonly ended: Document[];
} {
  const started: Document[] = [];
  const ended: Document[] = [];
  return {
    setup: (document) => {
      started.push(document);
      return () => {
        ended.push(document);
      };
    },
    started,
    ended,
  };
}

/** Adds `setup` to every dock document until the test ends. */
function added(setup: DockDocumentSetup): void {
  onTestFinished(addDockDocumentSetup(setup));
}

/**
 * Opens `document` as a dock document until the test ends, its window's 2D canvases standing in
 * for Chromium's, which jsdom lacks.
 *
 * @returns Its close, and the canvases' context requests there.
 */
function opened(document: Document): {
  readonly close: () => void;
  readonly contexts: () => ReadonlyArray<ReadonlyArray<unknown>>;
} {
  const contexts = canvasesOf(document);
  const close = openDockDocument(document);
  onTestFinished(close);
  return { close, contexts };
}

/**
 * The context requests of `document`'s window's canvases, each answered with none, as a page with no
 * 2D context answers the warm-up: jsdom draws no canvas.
 */
function canvasesOf(document: Document): () => ReadonlyArray<ReadonlyArray<unknown>> {
  const view = document.defaultView;
  if (view === null) {
    throw new Error("a dock document stands in a window");
  }
  const requests = vi.spyOn(view.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  return () => requests.mock.calls;
}

/**
 * A development build's dock, rendered, once Dockview is ready, under the status area a popout's
 * status line reads (W03.T10), as `MainWindow` gives it.
 */
async function readyDock(): Promise<DockReady> {
  const onReady = vi.fn<(dock: DockReady) => void>();
  render(
    <StatusAreaHarness>
      <Dock developmentBuild onReady={onReady} />
    </StatusAreaHarness>,
  );
  await act(async () => undefined);
  const ready = onReady.mock.calls[0]?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return ready;
}

/** The tab of `title` in `document`. */
function tabIn(document: Document, title: string): HTMLElement {
  return within(document.body).getByRole("tab", { name: title });
}

describe("every dock document (plan W03, Design note 15)", () => {
  it("runs every setup on a document that opens", () => {
    const first = recordedSetup();
    const second = recordedSetup();
    added(first.setup);
    added(second.setup);
    const popout = secondWindow();

    opened(popout.document);

    expect([first.started, second.started]).toEqual([[popout.document], [popout.document]]);
  });

  it("runs a setup added later on the open documents", () => {
    const popout = secondWindow();
    opened(document);
    opened(popout.document);
    const later = recordedSetup();

    added(later.setup);

    expect(later.started).toEqual([document, popout.document]);
  });

  it("cleans each setup up as its document closes", () => {
    const setup = recordedSetup();
    added(setup.setup);
    const popout = secondWindow();
    const { close } = opened(popout.document);
    const root = popout.document.documentElement;

    close();
    close();
    popout.setDevicePixelRatio(2);

    // Its strokes no longer follow its window's ratio either: they stay at the ratio of 1's.
    expect({
      ended: setup.ended,
      armedRatioQueries: popout.armedRatioQueries(),
      strokes: root.style.getPropertyValue("--mark-stroke"),
    }).toEqual({ ended: [popout.document], armedRatioQueries: 0, strokes: "2px" });
  });

  it("ends its setups the last first as its document closes, its own strokes last", () => {
    const popout = secondWindow();
    const ended: Array<readonly [string, number]> = [];
    for (const name of ["first", "second"]) {
      // Each records, as it ends, whether the document's own stroke watch is still armed.
      added(() => () => {
        ended.push([name, popout.armedRatioQueries()]);
      });
    }
    const { close } = opened(popout.document);

    close();

    expect([ended, popout.armedRatioQueries()]).toEqual([
      [
        ["second", 1],
        ["first", 1],
      ],
      0,
    ]);
  });

  it("warms a 2D canvas in each document", () => {
    const popout = secondWindow();
    const main = opened(document);
    const second = opened(popout.document);

    expect([main.contexts(), second.contexts()]).toEqual([[["2d"]], [["2d"]]]);
  });

  it("watches the dock's keys in a popout's document, F6 stepping through its own groups", async () => {
    const { opened: windows } = popoutWindows();
    const dock = await readyDock();
    // TEST PATTERN's group in a popout, then LIST TEST beside it there: two groups in its window,
    // and TEST PATTERN 2 left in the main grid.
    act(() => {
      dock.controller.newCopy("test-pattern");
    });
    const testPattern = dock.api.getPanel("test-pattern");
    const listTest = dock.api.getPanel("list-test");
    if (testPattern === undefined || listTest === undefined) {
      throw new Error("the default layout shows TEST PATTERN and LIST TEST");
    }
    let done: Promise<boolean> = Promise.resolve(false);
    act(() => {
      done = popOut(dock.api, testPattern.group);
    });
    const popout = nthPopout(windows, 0);
    const user = userEvent.setup({ document: popout.second.document });
    await act(async () => {
      popout.second.window.dispatchEvent(new Event("load"));
      await done;
    });
    act(() => {
      listTest.api.moveTo({ group: testPattern.group, position: "right" });
    });
    const focused = (): string | null | undefined =>
      popout.second.document.activeElement?.getAttribute("aria-label");
    tabIn(popout.second.document, "TEST PATTERN").focus();

    await user.keyboard("{F6}");
    const first = focused();
    await user.keyboard("{F6}");

    // Within the popout, wrapping there, never to TEST PATTERN 2 in the main window.
    expect([first, focused()]).toEqual(["LIST TEST", "TEST PATTERN"]);
  });
});
