import { act, render, renderHook, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { describe, expect, it, onTestFinished } from "vitest";

import type { GraphicsLaunchMode } from "../../../../preload/api";
import type { ViewEngineSource } from "../../displays/view/useViewEngine";
import { type FakeViewEngine, fakeViewEngineSource } from "../../test/fakeViewEngine";
import { secondWindow } from "../../test/secondWindow";
import type { RenderView } from "../../view/engine/types";
import {
  GraphicsStatusContext,
  GraphicsStatusStore,
  initialGraphicsStatus,
} from "../../view/engine/status";
import { openDockDocument } from "../dockDocuments";
import { DockGpuProvider, useDockEngine, useDockGpu } from "./DockGpuProvider";
import { DockViews } from "./dockViews";

/** A source of fake engines that counts the adapters asked of it. */
function countingSource(): {
  readonly source: ViewEngineSource;
  readonly engines: FakeViewEngine[];
  readonly requests: () => number;
} {
  const fake = fakeViewEngineSource();
  let requests = 0;
  return {
    engines: fake.engines,
    requests: () => requests,
    source: {
      ...fake.source,
      requestAdapter: () => {
        requests += 1;
        return fake.source.requestAdapter();
      },
    },
  };
}

/** The dock's provider over `children`, its store, views and source the test's, made once. */
function dockOf(
  source: ViewEngineSource,
  mode: GraphicsLaunchMode = "vulkan",
): (children: ReactNode) => ReactNode {
  const store = new GraphicsStatusStore(initialGraphicsStatus(mode, false));
  const views = new DockViews();
  return (children) => (
    <GraphicsStatusContext value={store}>
      <DockGpuProvider views={views} framePacing="display" source={source}>
        {children}
      </DockGpuProvider>
    </GraphicsStatusContext>
  );
}

/** A GPU panel as the user reads it: its engine's state, under its name. */
function GpuPanel({ name }: { readonly name: string }) {
  const engine = useDockEngine();
  return <output aria-label={name}>{engine.kind.toUpperCase()}</output>;
}

/** A view that counts its disposals. */
function countingView(name: string): RenderView & { disposals: number } {
  return {
    name,
    disposals: 0,
    resize: () => {},
    render: () => {},
    readBack: () => Promise.resolve(new Uint8Array(0)),
    dispose() {
      this.disposals += 1;
    },
  };
}

/** A canvas standing in `doc`. */
function canvasIn(doc: Document): HTMLCanvasElement {
  const canvas = doc.createElement("canvas");
  doc.body.append(canvas);
  return canvas;
}

/** Opens `doc` as a dock document until the test ends, as `main.tsx` and the popouts' watch do. */
function openedAsDock(doc: Document): void {
  onTestFinished(openDockDocument(doc));
}

describe("the dock's one engine", () => {
  it("asks no adapter while no GPU panel demands one", async () => {
    const { source, requests } = countingSource();
    const dock = dockOf(source);
    const { rerender } = render(dock(<p>NO GPU PANEL</p>));
    await act(async () => {});
    const before = requests();
    rerender(dock(<GpuPanel name="GPU TEST" />));
    await screen.findByText("READY");

    expect([before, requests()]).toEqual([0, 1]);
  });

  it("gives two panels in two windows one engine", async () => {
    const { source, requests, engines } = countingSource();
    const dock = dockOf(source);
    const popout = secondWindow();
    render(
      dock(
        <>
          <GpuPanel name="MAIN" />
          {createPortal(<GpuPanel name="POPOUT" />, popout.document.body)}
        </>,
      ),
    );
    const inPopout = await within(popout.document.body).findByRole("status", { name: "POPOUT" });

    expect([
      screen.getByRole("status", { name: "MAIN" }).textContent,
      inPopout.textContent,
      requests(),
      engines.length,
    ]).toEqual(["READY", "READY", 1, 1]);
  });

  it("keeps the engine when the last panel goes, and disposes of it with the dock", async () => {
    const { source, engines } = countingSource();
    const dock = dockOf(source);
    const { rerender, unmount } = render(dock(<GpuPanel name="GPU TEST" />));
    await screen.findByText("READY");
    rerender(dock(<p>NO GPU PANEL</p>));
    await act(async () => {});
    const kept = engines.map((engine) => engine.disposed);
    unmount();

    expect([kept, engines.map((engine) => engine.disposed)]).toEqual([[false], [true]]);
  });

  it("asks nothing in the safe mode", async () => {
    const { source, requests } = countingSource();
    render(dockOf(source, "safe")(<GpuPanel name="GPU TEST" />));
    await act(async () => {});

    expect([screen.getByRole("status", { name: "GPU TEST" }).textContent, requests()]).toEqual([
      "UNAVAILABLE",
      0,
    ]);
  });
});

describe("the dock's display for its panels", () => {
  it("hands panels main's display of a box, and none in a dock with no bridge", async () => {
    const box = { left: 1920, top: 0, width: 640, height: 480 };
    const reading = { label: "DP-2", refreshHz: 75, scaleFactor: 1.5 };
    const asked: unknown[] = [];
    const store = new GraphicsStatusStore(initialGraphicsStatus("vulkan", false));
    const gpuOf = (bridge?: Parameters<typeof DockGpuProvider>[0]["bridge"]) =>
      renderHook(() => useDockGpu(), {
        wrapper: ({ children }) => (
          <GraphicsStatusContext value={store}>
            <DockGpuProvider
              views={new DockViews()}
              framePacing="display"
              source={countingSource().source}
              bridge={bridge}
            >
              {children}
            </DockGpuProvider>
          </GraphicsStatusContext>
        ),
      }).result.current;
    const withBridge = gpuOf({
      displayAt: (given) => {
        asked.push(given);
        return Promise.resolve(reading);
      },
    });

    expect([await withBridge.displayAt(box), asked, await gpuOf().displayAt(box)]).toEqual([
      reading,
      [box],
      null,
    ]);
  });
});

describe("the dock's views by window", () => {
  /** The dock's `DockGpu`, as a GPU panel's surface reads it. */
  function dockGpu(): ReturnType<typeof useDockGpu> {
    const dock = dockOf(countingSource().source);
    return renderHook(() => useDockGpu(), { wrapper: ({ children }) => dock(children) }).result
      .current;
  }

  it("a popout's closing drops its own views and leaves the main window's", () => {
    const gpu = dockGpu();
    const popout = secondWindow();
    const [mainView, popoutView] = [countingView("main"), countingView("popout")];
    const inMain = gpu.viewsIn(window).hold(mainView, canvasIn(document));
    const inPopout = gpu.viewsIn(popout.window).hold(popoutView, canvasIn(popout.document));
    gpu.closing(popout.window);

    expect([
      [inMain.releasedBy(), mainView.disposals],
      [inPopout.releasedBy(), popoutView.disposals],
    ]).toEqual([
      [null, 0],
      ["close", 1],
    ]);
  });

  it("a popout's closing or pagehide drops a view held elsewhere whose canvas stands in it", () => {
    const gpu = dockGpu();
    const [closed, hidden] = [secondWindow(), secondWindow()];
    for (const doc of [document, closed.document, hidden.document]) {
      openedAsDock(doc);
    }
    // Canvases moved into each popout before Dockview's report of the move: held in the main window.
    const inMain = gpu.viewsIn(window);
    const movedToClosed = canvasIn(document);
    closed.document.body.append(movedToClosed);
    const movedToHidden = canvasIn(document);
    hidden.document.body.append(movedToHidden);
    const toClosed = inMain.hold(countingView("to closed"), movedToClosed);
    const toHidden = inMain.hold(countingView("to hidden"), movedToHidden);
    const stayed = inMain.hold(countingView("stayed"), canvasIn(document));
    gpu.closing(closed.window);
    hidden.window.dispatchEvent(new hidden.window.Event("pagehide"));

    expect([toClosed.releasedBy(), toHidden.releasedBy(), stayed.releasedBy()]).toEqual([
      "close",
      "pagehide",
      null,
    ]);
  });
});
