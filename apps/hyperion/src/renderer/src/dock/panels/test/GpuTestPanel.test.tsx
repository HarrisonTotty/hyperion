import { act, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";

import type {
  DisplayReading,
  DockApi,
  FramePacingName,
  GraphicsLaunchMode,
  ScreenBox,
} from "../../../../../preload/api";
import type { ViewEngineSource } from "../../../displays/view/useViewEngine";
import { fakeDock, type FakeDock } from "../../../test/fakeDock";
import { FakeGpu } from "../../../test/fakeGpu";
import { fakePanelHost, type FakePanelHost } from "../../../test/fakePanelHost";
import { fakeEngineModule, FakeRenderEngine } from "../../../test/fakeRenderEngine";
import { fakeViewEngineSource } from "../../../test/fakeViewEngine";
import { secondWindow, type TestWindow } from "../../../test/secondWindow";
import { statusLine } from "../../../test/statusLine";
import { loadRenderEngine } from "../../../view/engine/loadEngine";
import { EngineUnavailable } from "../../../view/engine/resilientEngine";
import {
  GraphicsStatusContext,
  GraphicsStatusStore,
  graphicsAnnunciation,
  initialGraphicsStatus,
} from "../../../view/engine/status";
import { DockGpuProvider } from "../../gpu/DockGpuProvider";
import { DockViews } from "../../gpu/dockViews";
import type { HostWindow } from "../../panelHost";
import { PanelStates } from "../../panelState";
import { GpuTestPanel } from "./GpuTestPanel";

/** The canvas's accessible name. */
const SCENE = "GPU test scene: a green marker on a dark ground";

/**
 * A source of fake engines that counts the adapters asked of it, and the engines it made; each
 * refuses every canvas a view where `viewless`, and no adapter is had where `noAdapter`.
 */
function countingSource(
  viewless = false,
  noAdapter = false,
): {
  readonly source: ViewEngineSource;
  readonly engines: FakeRenderEngine[];
  readonly requests: () => number;
} {
  const fake = fakeViewEngineSource();
  const engines: FakeRenderEngine[] = [];
  let requests = 0;
  return {
    engines,
    requests: () => requests,
    source: {
      requestAdapter: () => {
        requests += 1;
        return noAdapter ? Promise.resolve({ kind: "no-adapter" }) : fake.source.requestAdapter();
      },
      load: async (outcome, status) => {
        if (viewless) {
          const engine = new FakeRenderEngine(await outcome.adapter.requestDevice(), true);
          engines.push(engine);
          return engine;
        }
        const engine = await fake.source.load(outcome, status);
        engines.push(...fake.engines.slice(engines.length));
        return engine;
      },
    },
  };
}

/** The host's window and document as Dockview gives them: the test's own, or a popout's. */
function hostWindowOf(popout?: TestWindow): HostWindow {
  return popout === undefined
    ? { window, document, kind: "main" }
    : { window: popout.window, document: popout.document, kind: "popout" };
}

/** How the dock around a test's panels is made. */
interface DockOptions {
  readonly mode?: GraphicsLaunchMode;
  /** Main's answer to `displayAt`: fakeDock's 60 Hz display with no name unless given. */
  readonly display?: DisplayReading;
  /** The bridge's `displayAt`, in place of fakeDock's. */
  readonly displayAt?: DockApi["displayAt"];
  /** The launch's frame pacing: `display`, the default launch's, unless given. */
  readonly framePacing?: FramePacingName;
}

/** The dock around a test's panels: a status store, the provider, the bridge to main. */
function dockAround(
  source: ViewEngineSource,
  options: DockOptions = {},
): {
  readonly wrap: (children: ReactNode) => ReactNode;
  readonly dock: FakeDock;
  readonly store: GraphicsStatusStore;
} {
  const store = new GraphicsStatusStore(initialGraphicsStatus(options.mode ?? "vulkan", false));
  const views = new DockViews();
  const dock = fakeDock(options.display === undefined ? {} : { display: options.display });
  const bridge: Pick<DockApi, "displayAt"> =
    options.displayAt === undefined ? dock.api : { displayAt: options.displayAt };
  return {
    dock,
    store,
    wrap: (children) => (
      <GraphicsStatusContext value={store}>
        <DockGpuProvider
          views={views}
          framePacing={options.framePacing ?? "display"}
          source={source}
          bridge={bridge}
        >
          {children}
        </DockGpuProvider>
      </GraphicsStatusContext>
    ),
  };
}

/** A copy of `GPU TEST` on `fake`'s host. */
function panelOn(fake: FakePanelHost, instance: "gpu-test" | "gpu-test:2" = "gpu-test") {
  return (
    <GpuTestPanel
      instance={instance}
      copy={instance === "gpu-test" ? 1 : 2}
      host={fake.host}
      store={new PanelStates().of(instance)}
    />
  );
}

/** A mounted `GPU TEST` in the test's own window. */
interface Mounted {
  readonly fake: FakePanelHost;
  readonly engines: FakeRenderEngine[];
  readonly requests: () => number;
  readonly dock: FakeDock;
  readonly store: GraphicsStatusStore;
  readonly container: HTMLElement;
  readonly unmount: () => void;
}

/** How a test's panel is mounted. */
interface MountOptions extends DockOptions {
  /** Whether the host is shown at the start: shown unless given. */
  readonly visible?: boolean;
  /** Whether the engine refuses every canvas a view. */
  readonly viewless?: boolean;
  /** Whether the source has no adapter, so that no engine is had. */
  readonly noAdapter?: boolean;
}

/** Mounts `GPU TEST` on a fake host, as `options` say, once its engine stands where one can. */
async function mounted(options: MountOptions = {}): Promise<Mounted> {
  const { source, engines, requests } = countingSource(options.viewless, options.noAdapter);
  const { wrap, dock, store } = dockAround(source, options);
  const fake = fakePanelHost({
    size: { widthPx: 320, heightPx: 200 },
    visible: options.visible ?? true,
  });
  const container = document.body.appendChild(document.createElement("div"));
  const { unmount } = render(wrap(panelOn(fake)), { container });
  if (options.mode !== "safe" && options.noAdapter !== true) {
    await vi.waitUntil(() => engines.length === 1);
  }
  await act(async () => {});
  return { fake, engines, requests, dock, store, container, unmount };
}

/** Runs the host's frames at `timeMs`. */
function frameAt(fake: FakePanelHost, timeMs: number): void {
  act(() => {
    fake.runFrames(timeMs);
  });
}

/** Runs the host's frames `count` times at `hz` (60 unless given) after `fromMs`; the time of the last. */
function framesAfter(fake: FakePanelHost, fromMs: number, count: number, hz = 60): number {
  let timeMs = fromMs;
  for (let n = 0; n < count; n += 1) {
    timeMs += 1000 / hz;
    frameAt(fake, timeMs);
  }
  return timeMs;
}

/** Runs the main window's faked timers `ms` on. */
function timersOn(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

/** The panel's readings, each label with its value, as `TEST PATTERN`'s tests read them. */
function readings(root: HTMLElement = document.body): Record<string, string> {
  const panel = within(root).getByRole("region", { name: "GPU test" });
  const labels = within(panel).getAllByRole("term");
  const values = within(panel).getAllByRole("definition");
  return Object.fromEntries(
    labels.map((label, index) => [label.textContent, values[index]?.textContent ?? ""]),
  );
}

/** The words of the panel's status outputs, its statement's among them, each across its parts. */
function statusWords(): string[] {
  return within(screen.getByRole("region", { name: "GPU test" }))
    .getAllByRole("status")
    .map((status) => status.textContent);
}

/** A `displayAt` whose answers wait to be given, and the boxes it was asked. */
function heldDisplays(): {
  readonly displayAt: DockApi["displayAt"];
  readonly answer: (index: number, reading: DisplayReading) => Promise<void>;
} {
  const pending: Array<(reading: DisplayReading) => void> = [];
  return {
    displayAt: (_box: ScreenBox) =>
      new Promise<DisplayReading | null>((resolve) => {
        pending.push(resolve);
      }),
    answer: async (index, reading) => {
      await act(async () => {
        pending[index]?.(reading);
      });
    },
  };
}

describe("GPU TEST", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("draws its scene through the dock's engine", async () => {
    const mount = await mounted();
    frameAt(mount.fake, 16);
    frameAt(mount.fake, 32);
    const frames = mount.engines[0]?.views[0]?.frames ?? [];

    expect([
      mount.engines.length,
      frames.map((frame) => [
        frame.label,
        frame.draws.length,
        frame.postProcesses.map(({ postProcess }) => postProcess.name),
      ]),
    ]).toEqual([1, [["gpu-test", 2, ["tone"]]]]);
  });

  it("states the safe mode and asks no adapter", async () => {
    const mount = await mounted({ mode: "safe" });
    const said = graphicsAnnunciation(initialGraphicsStatus("safe", false))?.text;

    expect([
      statusWords().includes(said ?? "none said"),
      mount.requests(),
      mount.fake.pendingFrames(),
    ]).toEqual([true, 0, 0]);
  });

  it("names its canvas for the scene, and shows none where no view can be had", async () => {
    const drawing = await mounted();
    const named = screen.getByRole("img", { name: SCENE }).tagName;
    drawing.unmount();
    await mounted({ mode: "safe" });

    expect([named, screen.queryByRole("img")]).toEqual(["CANVAS", null]);
  });

  it("states a canvas the engine refuses, and takes the canvas away", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const mount = await mounted({ viewless: true });
    frameAt(mount.fake, 16);

    expect([
      statusWords().includes(
        "GRAPHICS VIEW REFUSED: not created, not drawn, hide and show GPU TEST to retry",
      ),
      screen.queryByRole("img"),
      mount.fake.pendingFrames(),
    ]).toEqual([true, null, 0]);
  });

  it("reads NOT VISIBLE and draws nothing as a background tab", async () => {
    const mount = await mounted({ visible: false });
    frameAt(mount.fake, 16);

    expect([
      readings()["TAB"],
      mount.fake.pendingFrames(),
      mount.engines.flatMap((engine) => engine.views).length,
    ]).toEqual(["NOT VISIBLE", 0, 0]);
  });

  it("reads VIEW 2, released by a move, after a move", async () => {
    const mount = await mounted();
    const unmade = readings()["VIEW"];
    frameAt(mount.fake, 16);
    const before = [readings()["VIEW"], readings()["RELEASED"]];
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf(popout));
    });
    frameAt(mount.fake, 32);
    const after = readings(popout.document.body);

    expect([unmade, before, [after["VIEW"], after["RELEASED"], after["WINDOW"]]]).toEqual([
      "0",
      ["1", "NONE"],
      ["2", "MOVE", "POPOUT"],
    ]);
  });

  it("two copies in two windows draw on one engine", async () => {
    const { source, engines, requests } = countingSource();
    const { wrap } = dockAround(source);
    const popout = secondWindow();
    const inMain = fakePanelHost({ size: { widthPx: 320, heightPx: 200 } });
    const inPopout = fakePanelHost({
      window: hostWindowOf(popout),
      size: { widthPx: 320, heightPx: 200 },
    });
    render(
      wrap(
        <>
          {panelOn(inMain)}
          {createPortal(panelOn(inPopout, "gpu-test:2"), popout.document.body)}
        </>,
      ),
    );
    await vi.waitFor(() => {
      expect(engines).toHaveLength(1);
    });
    await act(async () => {});
    for (const timeMs of [16, 32]) {
      frameAt(inMain, timeMs);
      frameAt(inPopout, timeMs);
    }

    expect([
      requests(),
      engines.length,
      engines[0]?.views.map((view) => [
        view.name,
        view.canvas.ownerDocument === popout.document,
        view.frames.length,
      ]),
    ]).toEqual([
      1,
      1,
      [
        ["gpu-test", false, 1],
        ["gpu-test:2", true, 1],
      ],
    ]);
  });

  it("asks for its display again after a move and stops asking at unmount", async () => {
    // The main window's timers, its 2 s ask's among them, the test's to run.
    vi.useFakeTimers();
    const mount = await mounted();
    await vi.waitFor(() => {
      expect(mount.dock.displayBoxes).toHaveLength(1);
    });
    // A ratio change asks again, and the main window's own timer every 2 s while shown.
    act(() => {
      mount.fake.setDevicePixelRatio(2);
    });
    timersOn(2000);
    const beforeMove = mount.dock.displayBoxes.length;
    // The popout's timers are its own, which fake timers leave real: each it sets must be cleared.
    const popout = secondWindow();
    const set = vi.spyOn(popout.window, "setInterval");
    const cleared = vi.spyOn(popout.window, "clearInterval");
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf(popout));
    });
    const afterMove = mount.dock.displayBoxes.length;
    mount.unmount();
    timersOn(10_000);
    act(() => {
      mount.fake.setDevicePixelRatio(1);
    });
    const timers = set.mock.results.map((result) => result.value);
    const clearedTimers = new Set(cleared.mock.calls.map(([timer]) => timer));

    expect([
      beforeMove,
      afterMove,
      mount.dock.displayBoxes.length,
      timers.length,
      timers.every((timer) => clearedTimers.has(timer)),
    ]).toEqual([3, 4, 4, 2, true]);
  });

  it("drops a display answer that comes after a move", async () => {
    const held = heldDisplays();
    const mount = await mounted({ displayAt: held.displayAt });
    const popout = secondWindow();
    act(() => {
      popout.document.body.append(mount.container);
      mount.fake.setWindow(hostWindowOf(popout));
    });
    await held.answer(1, { label: "SECOND", refreshHz: 120, scaleFactor: 2 });
    await held.answer(0, { label: "FIRST", refreshHz: 60, scaleFactor: 1 });
    const shown = readings(popout.document.body);

    expect([shown["DISPLAY"], shown["DISPLAY RATE"]]).toEqual(["SECOND", "120.00 Hz"]);
  });

  it("reads its display's name in characters B612 draws, and — where the OS gives none", async () => {
    const named = await mounted({ display: { label: "Łódź 1", refreshHz: 60, scaleFactor: 1 } });
    const drawn = readings()["DISPLAY"];
    named.unmount();
    await mounted();

    expect([drawn, readings()["DISPLAY"]]).toEqual(["U+0141ódU+017A 1", "—"]);
  });

  it("reads its canvas in device px, and its view's GPU time", async () => {
    vi.useFakeTimers();
    const mount = await mounted();
    act(() => {
      mount.fake.setDevicePixelRatio(2);
    });
    framesAfter(mount.fake, 0, 2);
    act(() => {
      mount.engines[0]?.reportPassTimes({
        frame: 1,
        timer: "full",
        passes: [
          { label: "gpu-test", ns: 200_000, beginNs: 0, endNs: 200_000, bracketed: false },
          {
            label: "gpu-test tone",
            ns: 70_000,
            beginNs: 180_000,
            endNs: 250_000,
            bracketed: false,
          },
        ],
      });
    });
    timersOn(500);
    const shown = readings();

    expect([shown["CANVAS"], shown["GPU TIME"]]).toEqual(["640 × 400 device px", "0.25 ms"]);
  });

  it("reads its window's period once measured, and marks what its frames gave stale once they stop", async () => {
    vi.useFakeTimers();
    const mount = await mounted();
    framesAfter(mount.fake, 0, 3);
    timersOn(500);
    const unmeasured = readings()["WINDOW PERIOD"];
    framesAfter(mount.fake, 100, 40);
    timersOn(500);
    const measured = readings();
    // The frames stop while the tab stays shown: two publishes later, the readings are stale.
    timersOn(1000);
    const stopped = readings();

    expect([
      unmeasured,
      [measured["WINDOW PERIOD"], measured["PACING"]],
      [stopped["WINDOW PERIOD"], stopped["CANVAS"], stopped["PACING"], stopped["TAB"]],
    ]).toEqual([
      "—",
      ["16.67 ms", "PACED"],
      ["16.67 ms Sstale", "320 × 200 device px Sstale", "—", "VISIBLE"],
    ]);
  });

  it("is paced at each frame of a 120 Hz display under the default launch's display pacing", async () => {
    vi.useFakeTimers();
    const mount = await mounted({ display: { label: "", refreshHz: 120, scaleFactor: 1 } });
    framesAfter(mount.fake, 0, 200, 120);
    timersOn(500);
    const shown = readings();

    expect([shown["INTERVAL MEDIAN"], shown["PACING"]]).toEqual(["8.33 ms", "PACED"]);
  });

  it("is not paced under rate pacing where its window keeps another display's rate", async () => {
    vi.useFakeTimers();
    // A window at 120 Hz on a 60 Hz display: its 60 Hz draws fall every 16.67 ms all the same.
    const mount = await mounted({
      framePacing: "rate",
      display: { label: "", refreshHz: 60, scaleFactor: 1 },
    });
    framesAfter(mount.fake, 0, 400, 120);
    timersOn(500);
    const shown = readings();

    expect([shown["INTERVAL MEDIAN"], shown["WINDOW PERIOD"], shown["PACING"]]).toEqual([
      "16.67 ms",
      "8.33 ms",
      "NOT PACED",
    ]);
  });

  it("keeps no reading from frames it submitted nothing in, as from a device loss", async () => {
    vi.useFakeTimers();
    const mount = await mounted();
    const timeMs = framesAfter(mount.fake, 0, 40);
    timersOn(500);
    const before = readings()["PACING"];
    const engine = mount.engines[0];
    if (engine === undefined) {
      throw new Error("the dock made no engine");
    }
    // From the loss a creation throws, as the resilient engine's does until its restore.
    vi.spyOn(engine, "createMaterial").mockImplementation(() => {
      throw new EngineUnavailable("createMaterial");
    });
    act(() => {
      engine.loseDevice();
    });
    framesAfter(mount.fake, timeMs, 60);
    timersOn(1000);
    const lost = readings();

    expect([before, lost["PACING"], lost["INTERVAL MEDIAN"]]).toEqual([
      "PACED",
      "—",
      "16.67 ms Sstale",
    ]);
  });

  it("keeps no reading from frames drawn while its own view stands refused", async () => {
    vi.useFakeTimers();
    const mount = await mounted();
    const timeMs = framesAfter(mount.fake, 0, 40);
    timersOn(500);
    const before = readings()["PACING"];
    act(() => {
      mount.store.dispatch({ kind: "view-refused", viewName: "gpu-test" });
    });
    framesAfter(mount.fake, timeMs, 60);
    timersOn(1000);

    expect([before, readings()["PACING"]]).toEqual(["PACED", "—"]);
  });

  it("leaves another copy's refused view out of its statement", async () => {
    const mount = await mounted();
    act(() => {
      mount.store.dispatch({ kind: "view-refused", viewName: "gpu-test:2" });
    });

    expect(statusWords().filter((words) => words.startsWith("GRAPHICS VIEW REFUSED"))).toEqual([]);
  });

  it("states views not made as a fault, as VIEW does, where no engine was had and the status still reads acquiring", async () => {
    await mounted({ noAdapter: true });

    expect(
      await screen.findByText(
        statusLine("GRAPHICS NOT AVAILABLE: views could not be made, relaunch to retry"),
      ),
    ).toHaveClass("request-status__text--fault");
  });

  it("leaves the interval a show starts out of its readings", async () => {
    vi.useFakeTimers();
    const mount = await mounted();
    await vi.waitFor(() => {
      expect(mount.dock.displayBoxes).toHaveLength(1);
    });
    // The view made, then 30 intervals; then four spells hidden for 5 s, each shown for 3 draws:
    // counted, the four gaps would stand in the top 5% of the intervals.
    let timeMs = framesAfter(mount.fake, 0, 32);
    for (let spell = 0; spell < 4; spell += 1) {
      act(() => {
        mount.fake.setVisible(false);
      });
      act(() => {
        mount.fake.setVisible(true);
      });
      timeMs = framesAfter(mount.fake, timeMs + 5000, 3);
    }
    timersOn(500);
    const shown = readings();

    expect([shown["INTERVAL P95"], shown["PACING"], shown["DISPLAY PERIOD"]]).toEqual([
      "16.67 ms",
      "PACED",
      "16.67 ms",
    ]);
  });

  it("disposes of its view harmlessly after the dock's engine, as the dock's unmount does", async () => {
    const module = fakeEngineModule();
    const fake = fakeViewEngineSource();
    const source: ViewEngineSource = {
      requestAdapter: fake.source.requestAdapter,
      load: (outcome, status) =>
        loadRenderEngine(outcome, status, {
          importEngine: () => Promise.resolve(module),
          gpu: new FakeGpu([]),
        }),
    };
    const { wrap } = dockAround(source);
    const host = fakePanelHost({ size: { widthPx: 320, heightPx: 200 } });
    const { unmount } = render(wrap(panelOn(host)));
    await vi.waitFor(() => {
      expect(module.engines).toHaveLength(1);
    });
    await act(async () => {});
    frameAt(host, 16);

    expect(() => {
      unmount();
    }).not.toThrow();
    expect([module.engines[0]?.disposed, module.engines[0]?.views[0]?.disposed]).toEqual([
      true,
      true,
    ]);
  });
});
