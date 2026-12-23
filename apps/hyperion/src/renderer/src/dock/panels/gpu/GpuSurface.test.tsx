import { act, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { fakePanelHost, type FakePanelHost } from "../../../test/fakePanelHost";
import { FakeRenderEngine, FakeView } from "../../../test/fakeRenderEngine";
import type { FramePacingName } from "../../../../../preload/api";
import type { ViewEngineSource } from "../../../displays/view/useViewEngine";
import { fakeViewEngineSource } from "../../../test/fakeViewEngine";
import { secondWindow, type TestWindow } from "../../../test/secondWindow";
import type { RenderView } from "../../../view/engine/types";
import {
  GraphicsStatusContext,
  GraphicsStatusStore,
  initialGraphicsStatus,
} from "../../../view/engine/status";
import { openDockDocument } from "../../dockDocuments";
import { DockGpuProvider } from "../../gpu/DockGpuProvider";
import { DockViews } from "../../gpu/dockViews";
import type { HostWindow } from "../../panelHost";
import {
  createGpuViewStore,
  type GpuFrame,
  GpuSurface,
  type GpuSurfaceProps,
  type GpuViewStore,
} from "./GpuSurface";

/** A frame a test's panel drew, on the view it drew on. */
interface Drawn {
  readonly view: RenderView;
  readonly frame: GpuFrame;
}

/** A GPU panel's surface in a dock of fakes: its host, engines, views, store and draws. */
interface Mounted {
  readonly fake: FakePanelHost;
  readonly views: DockViews;
  readonly engines: FakeRenderEngine[];
  readonly state: GpuViewStore;
  readonly drawn: Drawn[];
  /** The element the surface stands in, which a test moves between documents as Dockview does. */
  readonly container: HTMLElement;
  readonly unmount: () => void;
  /** Renders the surface again with `draw` and `rate`, as a panel's new callback and rate. */
  readonly rerender: (draw: GpuSurfaceProps["draw"], rate: 60 | 30) => void;
}

/** The host's window and document as Dockview gives them: the test's own, or a popout's. */
function hostWindowOf(popout?: TestWindow): HostWindow {
  return popout === undefined
    ? { window, document, kind: "main" }
    : { window: popout.window, document: popout.document, kind: "popout" };
}

/** How a test's surface is mounted. */
interface MountOptions {
  /** The popout it stands in; the test's own window unless given. */
  readonly popout?: TestWindow;
  /** Whether the engine refuses every canvas a view. */
  readonly viewless?: boolean;
  /** The launch's pacing: `display` unless given. */
  readonly framePacing?: FramePacingName;
  /** The view's design rate: 60 Hz unless given. */
  readonly rateHz?: 60 | 30;
  /** Whether the host is shown at the start: shown unless given. */
  readonly visible?: boolean;
}

/** Mounts a surface on a fake host, as `options` say, once its engine stands. */
async function mounted(options: MountOptions = {}): Promise<Mounted> {
  const {
    popout,
    viewless = false,
    framePacing = "display",
    rateHz = 60,
    visible = true,
  } = options;
  const fakeSource = fakeViewEngineSource();
  const engines: FakeRenderEngine[] = fakeSource.engines;
  const source: ViewEngineSource = viewless
    ? {
        requestAdapter: fakeSource.source.requestAdapter,
        load: async (outcome) => {
          const engine = new FakeRenderEngine(await outcome.adapter.requestDevice(), true);
          engines.push(engine);
          return engine;
        },
      }
    : fakeSource.source;
  const store = new GraphicsStatusStore(initialGraphicsStatus("vulkan", false));
  const views = new DockViews();
  const fake = fakePanelHost({
    window: hostWindowOf(popout),
    size: { widthPx: 320, heightPx: 200 },
    visible,
  });
  const state = createGpuViewStore();
  const drawn: Drawn[] = [];
  const doc = popout?.document ?? document;
  const container = doc.createElement("div");
  doc.body.append(container);
  const dock = (children: ReactNode): ReactNode => (
    <GraphicsStatusContext value={store}>
      <DockGpuProvider views={views} framePacing={framePacing} source={source}>
        {children}
      </DockGpuProvider>
    </GraphicsStatusContext>
  );
  const surface = (draw: GpuSurfaceProps["draw"], rate: 60 | 30): ReactNode =>
    dock(
      <GpuSurface
        host={fake.host}
        viewName="gpu-test"
        label="GPU test scene"
        rateHz={rate}
        draw={draw}
        state={state}
      />,
    );
  const { unmount, rerender } = render(
    surface((view, frame) => {
      drawn.push({ view, frame });
    }, rateHz),
    { container },
  );
  await vi.waitFor(() => {
    expect(engines).toHaveLength(1);
  });
  // The engine's state reaches the surface, which asks its first frame where shown.
  await act(async () => {});
  return {
    fake,
    views,
    engines,
    state,
    drawn,
    container,
    unmount,
    rerender: (draw, rate) => {
      rerender(surface(draw, rate));
    },
  };
}

/** Runs the host's frames at `timeMs`, as the window's next animation frame. */
function frameAt(mount: Mounted, timeMs: number): void {
  act(() => {
    mount.fake.runFrames(timeMs);
  });
}

/** The views the dock's engine has made, first first. */
function madeViews(mount: Mounted): ReadonlyArray<FakeView> {
  return mount.engines.flatMap((engine) => engine.views);
}

/** The view the engine made `index`th, which must have been made. */
function nthView(mount: Mounted, index: number): FakeView {
  const view = madeViews(mount)[index];
  if (view === undefined) {
    throw new Error(`no view ${String(index)} was made`);
  }
  return view;
}

/** Opens `doc` as a dock document until the test ends. */
function openedAsDock(doc: Document): void {
  onTestFinished(openDockDocument(doc));
}

describe("the GPU surface's view", () => {
  it("makes its view at its first frame, in its host's document", async () => {
    const mount = await mounted();
    const before = madeViews(mount).length;
    frameAt(mount, 16);

    expect([
      before,
      madeViews(mount).length,
      nthView(mount, 0).canvas.ownerDocument === document,
    ]).toEqual([0, 1, true]);
  });

  it("names its canvas a picture, by its label", async () => {
    await mounted();

    expect(screen.getByRole("img", { name: "GPU test scene" }).tagName).toBe("CANVAS");
  });

  it("a move drops the view before the next frame and makes one on a canvas in the new document", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf(popout));
    });
    const droppedBeforeFrame = nthView(mount, 0).disposed;
    frameAt(mount, 32);
    frameAt(mount, 48);

    expect([
      droppedBeforeFrame,
      madeViews(mount).length,
      nthView(mount, 1).canvas.ownerDocument === popout.document,
      nthView(mount, 1).canvas === nthView(mount, 0).canvas,
    ]).toEqual([true, 2, true, false]);
  });

  it("a move whose location change Dockview defers draws nothing until it comes, then releases once, by move", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    frameAt(mount, 32);
    const drawnBefore = mount.drawn.length;
    const popout = secondWindow();
    // Dockview moves the content first; the host's window, and its frames, stay the old one's.
    act(() => {
      popout.document.body.append(mount.container);
    });
    frameAt(mount, 48);
    frameAt(mount, 64);
    const drawnInGap = mount.drawn.length - drawnBefore;
    const madeInGap = madeViews(mount).length;
    act(() => {
      mount.fake.setWindow(hostWindowOf(popout));
    });
    frameAt(mount, 80);
    frameAt(mount, 96);

    expect([
      drawnInGap,
      madeInGap,
      mount.state.get(),
      madeViews(mount).map((view) => view.disposed),
      mount.drawn.at(-1)?.view === nthView(mount, 1),
    ]).toEqual([
      0,
      1,
      { generation: 2, lastRelease: "move", window: "popout", refused: false },
      [true, false],
      true,
    ]);
  });

  it("a popout's closing drops its view, and docked back it makes a new one", async () => {
    const popout = secondWindow();
    const mount = await mounted({ popout });
    frameAt(mount, 16);
    act(() => {
      mount.views.closing(popout.window);
    });
    // A frame of the closing window's makes no view there, which it may not hold.
    frameAt(mount, 32);
    frameAt(mount, 40);
    const madeWhileClosing = madeViews(mount).length;
    act(() => {
      document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf());
    });
    frameAt(mount, 48);
    frameAt(mount, 64);

    expect([
      madeWhileClosing,
      nthView(mount, 0).disposed,
      madeViews(mount).length,
      nthView(mount, 1).canvas.ownerDocument === document,
      mount.state.get(),
    ]).toEqual([
      1,
      true,
      2,
      true,
      { generation: 2, lastRelease: "close", window: "main", refused: false },
    ]);
  });

  it("a popout closed while its move's report is pending drops the moved view, and docked back it makes a new one", async () => {
    const mount = await mounted();
    const popout = secondWindow();
    openedAsDock(document);
    openedAsDock(popout.document);
    frameAt(mount, 16);
    const first = nthView(mount, 0);
    // Out to the popout and back, with no frame between: the popout closes in the gap.
    act(() => {
      popout.document.body.append(mount.container);
    });
    act(() => {
      mount.views.closing(popout.window);
      document.body.append(mount.container);
    });
    frameAt(mount, 32);
    frameAt(mount, 48);

    expect([
      first.disposed,
      madeViews(mount).length,
      nthView(mount, 1).canvas === first.canvas,
      nthView(mount, 1).canvas.ownerDocument === document,
      mount.state.get().lastRelease,
    ]).toEqual([true, 2, false, true, "close"]);
  });

  it("never submits once its window has closed", async () => {
    const popout = secondWindow();
    const mount = await mounted({ popout });
    frameAt(mount, 16);
    frameAt(mount, 32);
    const drawnOpen = mount.drawn.length;
    Object.defineProperty(popout.window, "closed", { configurable: true, value: true });
    frameAt(mount, 48);
    frameAt(mount, 64);

    expect([drawnOpen, mount.drawn.length]).toEqual([1, 1]);
  });

  it("disposes of its view once at unmount", async () => {
    const disposals = vi.spyOn(FakeView.prototype, "dispose");
    const mount = await mounted();
    frameAt(mount, 16);
    const view = nthView(mount, 0);
    mount.unmount();

    expect(disposals.mock.contexts.filter((context) => context === view)).toHaveLength(1);
  });

  it("unmounted after a move before its next frame, releases its view by move, once", async () => {
    const disposals = vi.spyOn(FakeView.prototype, "dispose");
    const mount = await mounted();
    frameAt(mount, 16);
    const view = nthView(mount, 0);
    secondWindow().document.body.append(mount.container);
    mount.unmount();

    expect([
      mount.state.get().lastRelease,
      disposals.mock.contexts.filter((context) => context === view).length,
    ]).toEqual(["move", 1]);
  });

  it("its store reads the generation and the last release", async () => {
    const mount = await mounted();
    const readings = [mount.state.get()];
    frameAt(mount, 16);
    readings.push(mount.state.get());
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf(popout));
    });
    readings.push(mount.state.get());
    frameAt(mount, 32);
    readings.push(mount.state.get());
    mount.unmount();
    readings.push(mount.state.get());

    expect(readings).toEqual([
      { generation: 0, lastRelease: null, window: null, refused: false },
      { generation: 1, lastRelease: null, window: "main", refused: false },
      { generation: 1, lastRelease: "move", window: null, refused: false },
      { generation: 2, lastRelease: "move", window: "popout", refused: false },
      { generation: 2, lastRelease: "unmount", window: null, refused: false },
    ]);
  });

  it("measures its period in its own window's frames alone, after a move", async () => {
    const mount = await mounted();
    let timeMs = 0;
    const frames = (count: number, stepMs: number): void => {
      for (let n = 0; n < count; n += 1) {
        timeMs += stepMs;
        frameAt(mount, timeMs);
      }
    };
    // 120 Hz in the main window, through the move's gap too, whose frames are still the main's.
    frames(40, 8);
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
    });
    frames(10, 8);
    act(() => {
      mount.fake.setWindow(hostWindowOf(popout));
    });
    // 60 Hz in the popout, once its report has come.
    frames(40, 16);

    expect([mount.drawn.at(-1)?.frame.periodMs, mount.state.get().window]).toEqual([16, "popout"]);
  });

  it("finds a move at a visibility change, before the next frame", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setVisible(false);
    });

    expect([nthView(mount, 0).disposed, mount.state.get().lastRelease]).toEqual([true, "move"]);
  });

  it("draws at its host's size times its ratio, rounded", async () => {
    const mount = await mounted();
    act(() => {
      mount.fake.setSize({ widthPx: 321, heightPx: 201 });
      mount.fake.setDevicePixelRatio(1.5);
    });
    frameAt(mount, 16);
    frameAt(mount, 32);

    expect(mount.drawn.map(({ frame }) => frame.sizePx)).toEqual([{ widthPx: 482, heightPx: 302 }]);
  });

  it("draws nothing while its host has no area", async () => {
    const mount = await mounted();
    act(() => {
      mount.fake.setSize(null);
    });
    frameAt(mount, 16);
    frameAt(mount, 32);

    expect([madeViews(mount).length, mount.drawn.length, nthView(mount, 0).sizes]).toEqual([
      1,
      0,
      [],
    ]);
  });

  it("logs a canvas the engine refuses a view, and asks no more frames", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const mount = await mounted({ viewless: true });
    frameAt(mount, 16);

    expect([
      errors.mock.calls.length,
      mount.state.get().refused,
      mount.fake.pendingFrames(),
    ]).toEqual([1, true, 0]);
  });
});

/** Runs `count` frames `stepMs` apart from `startMs`, and gives the time of the last. */
function framesEvery(mount: Mounted, count: number, stepMs: number, startMs: number): number {
  let timeMs = startMs;
  for (let n = 0; n < count; n += 1) {
    timeMs += stepMs;
    frameAt(mount, timeMs);
  }
  return timeMs;
}

/** Of `count` frames `stepMs` apart from `startMs`, those the view drew in, by their order. */
function drawnFrames(mount: Mounted, count: number, stepMs: number, startMs: number): number[] {
  const drawn: number[] = [];
  let timeMs = startMs;
  for (let n = 0; n < count; n += 1) {
    timeMs += stepMs;
    const before = mount.drawn.length;
    frameAt(mount, timeMs);
    if (mount.drawn.length > before) {
      drawn.push(n);
    }
  }
  return drawn;
}

describe("the GPU surface's frames, pacing and size", () => {
  it("asks no frame while hidden and keeps its view", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    frameAt(mount, 32);
    act(() => {
      mount.fake.setVisible(false);
    });
    const whileHidden = [mount.fake.pendingFrames(), nthView(mount, 0).disposed];
    act(() => {
      mount.fake.setVisible(true);
    });
    const drawnBefore = mount.drawn.length;
    frameAt(mount, 48);

    expect([
      whileHidden,
      madeViews(mount).length,
      mount.drawn.length - drawnBefore,
      mount.drawn.at(-1)?.view === nthView(mount, 0),
    ]).toEqual([[0, false], 1, 1, true]);
  });

  it("restored as a background tab, configures once at its first visible frame", async () => {
    const mount = await mounted({ visible: false });
    const hidden = [mount.fake.pendingFrames(), madeViews(mount).length];
    act(() => {
      mount.fake.setVisible(true);
    });
    frameAt(mount, 16);
    const atFirstShownFrame = madeViews(mount).length;
    act(() => {
      mount.fake.setVisible(false);
    });
    act(() => {
      mount.fake.setVisible(true);
    });
    frameAt(mount, 32);

    expect([hidden, atFirstShownFrame, madeViews(mount).length, nthView(mount, 0).sizes]).toEqual([
      [0, 0],
      1,
      1,
      [{ widthPx: 320, heightPx: 200 }],
    ]);
  });

  it("under rate pacing a 30 Hz view draws in every second frame at 60 Hz and every fourth at 120 Hz", async () => {
    const at60 = await mounted({ framePacing: "rate", rateHz: 30 });
    // Past the frames the vsync clock takes to measure the period.
    const after60 = framesEvery(at60, 40, 1000 / 60, 0);
    const drawn60 = drawnFrames(at60, 12, 1000 / 60, after60);
    at60.unmount();
    const at120 = await mounted({ framePacing: "rate", rateHz: 30 });
    const after120 = framesEvery(at120, 40, 1000 / 120, 0);
    const drawn120 = drawnFrames(at120, 12, 1000 / 120, after120);

    expect([gapsOf(drawn60), gapsOf(drawn120)]).toEqual([
      [2, 2, 2, 2, 2],
      [4, 4],
    ]);
  });

  it("under display pacing it draws in every second frame at both", async () => {
    const at60 = await mounted({ framePacing: "display", rateHz: 30 });
    const after60 = framesEvery(at60, 40, 1000 / 60, 0);
    const drawn60 = drawnFrames(at60, 12, 1000 / 60, after60);
    at60.unmount();
    const at120 = await mounted({ framePacing: "display", rateHz: 30 });
    const after120 = framesEvery(at120, 40, 1000 / 120, 0);
    const drawn120 = drawnFrames(at120, 12, 1000 / 120, after120);

    expect([gapsOf(drawn60), gapsOf(drawn120)]).toEqual([
      [2, 2, 2, 2, 2],
      [2, 2, 2, 2, 2],
    ]);
  });

  it("makes a new pacer at a move", async () => {
    const mount = await mounted({ framePacing: "display", rateHz: 30 });
    // The first view's pacer: made at one frame, then three of its own, drawing in its first and third.
    const drawnFirst = drawnFrames(mount, 4, 16, 0);
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf(popout));
    });
    // The second view: made at one frame, then drawn in its pacer's first frame, as a new pacer does.
    const drawnSecond = drawnFrames(mount, 3, 16, 64);

    expect([drawnFirst, drawnSecond, mount.drawn.at(-1)?.view === nthView(mount, 1)]).toEqual([
      [1, 3],
      [1],
      true,
    ]);
  });

  it("a ratio change resizes the view to the new device pixels", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    act(() => {
      mount.fake.setDevicePixelRatio(2);
    });

    expect(nthView(mount, 0).sizes).toEqual([
      { widthPx: 320, heightPx: 200 },
      { widthPx: 640, heightPx: 400 },
    ]);
  });

  it("keeps a size that rounds to the same device pixels", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    act(() => {
      mount.fake.setSize({ widthPx: 320.2, heightPx: 200 });
    });

    expect(nthView(mount, 0).sizes).toEqual([{ widthPx: 320, heightPx: 200 }]);
  });

  it("asks no frame for a refused canvas when shown again", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const mount = await mounted({ viewless: true });
    frameAt(mount, 16);
    act(() => {
      mount.fake.setVisible(false);
    });
    act(() => {
      mount.fake.setVisible(true);
    });

    expect([mount.fake.pendingFrames(), errors.mock.calls.length]).toEqual([0, 1]);
  });

  it("a size change resizes it", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    act(() => {
      mount.fake.setSize({ widthPx: 400, heightPx: 300 });
    });

    expect(nthView(mount, 0).sizes).toEqual([
      { widthPx: 320, heightPx: 200 },
      { widthPx: 400, heightPx: 300 },
    ]);
  });

  it("a new draw and rate reach the next frames, on the view it holds", async () => {
    const mount = await mounted();
    frameAt(mount, 16);
    frameAt(mount, 32);
    const later: GpuFrame[] = [];
    act(() => {
      mount.rerender((_view, frame) => {
        later.push(frame);
      }, 30);
    });
    // Four more 60 Hz frames: a 30 Hz view draws in every second.
    framesEvery(mount, 4, 1000 / 60, 32);

    expect([madeViews(mount).length, mount.drawn.length, later.length]).toEqual([1, 1, 2]);
  });
});

/** The gaps between successive entries of `frames`. */
function gapsOf(frames: ReadonlyArray<number>): number[] {
  return frames.slice(1).map((frame, at) => frame - (frames[at] ?? frame));
}
