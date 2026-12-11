import { describe, expect, it, onTestFinished, vi } from "vitest";

import { openerWindow, secondWindow } from "../test/secondWindow";
import { openDockDocument } from "./dockDocuments";
import { setInterfaceScale } from "./interfaceScale";
import type { HostDisposable, HostEvent, HostSource } from "./panelHost";
import { createPanelHost, fixedValue } from "./panelHost";

type Location = HostSource["location"]["type"];

/** A panel's Dockview API as the host reads it, moved, shown and resized by the test. */
class FakeSource implements HostSource {
  #window: Window;
  #location: Location;
  readonly #moved = new Set<(event: unknown) => void>();
  readonly #shown = new Set<(event: { readonly isVisible: boolean }) => void>();
  readonly #resized = new Set<
    (event: { readonly width: number; readonly height: number }) => void
  >();
  isVisible = true;
  width = 0;
  height = 0;

  constructor(window: Window, location: Location) {
    this.#window = window;
    this.#location = location;
  }

  get location(): { readonly type: Location } {
    return { type: this.#location };
  }

  getWindow(): Window {
    return this.#window;
  }

  readonly onDidLocationChange: HostEvent<unknown> = (listener) => listen(this.#moved, listener);
  readonly onDidVisibilityChange: HostEvent<{ readonly isVisible: boolean }> = (listener) =>
    listen(this.#shown, listener);
  readonly onDidDimensionsChange: HostEvent<{ readonly width: number; readonly height: number }> = (
    listener,
  ) => listen(this.#resized, listener);

  /** Moves the panel's group to `window`, as Dockview does when it pops out or docks back. */
  moveTo(window: Window, location: Location): void {
    this.#window = window;
    this.#location = location;
    for (const listener of this.#moved) {
      listener({ location: { type: location } });
    }
  }

  /** Shows or hides the panel's tab, as Dockview does when its group's active tab changes. */
  setVisible(isVisible: boolean): void {
    this.isVisible = isVisible;
    for (const listener of this.#shown) {
      listener({ isVisible });
    }
  }

  /** Lays the panel out at `width` × `height`, CSS px, as Dockview does. */
  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    for (const listener of this.#resized) {
      listener({ width, height });
    }
  }

  /** The listeners registered and not yet disposed. */
  listening(): number {
    return this.#moved.size + this.#shown.size + this.#resized.size;
  }
}

function listen<E>(
  listeners: Set<(event: E) => void>,
  listener: (event: E) => void,
): HostDisposable {
  listeners.add(listener);
  return {
    dispose: () => {
      listeners.delete(listener);
    },
  };
}

const UNLOCKED = { locked: fixedValue(false) };

describe("createPanelHost", () => {
  it("schedules frames on its own window", () => {
    const opener = openerWindow();
    const popout = secondWindow();
    const host = createPanelHost(new FakeSource(popout.window, "popout"), UNLOCKED);
    const times: number[] = [];

    host.requestFrame((timeMs) => {
      times.push(timeMs);
    });

    expect([opener.runFrames(10), popout.runFrames(16), times]).toEqual([0, 1, [16]]);
  });

  it("moves a pending frame to the window its panel moves to", () => {
    const opener = openerWindow();
    const popout = secondWindow();
    const source = new FakeSource(opener.window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    const times: number[] = [];
    host.requestFrame((timeMs) => {
      times.push(timeMs);
    });

    source.moveTo(popout.window, "popout");

    expect([opener.pendingFrames(), popout.runFrames(16), times]).toEqual([0, 1, [16]]);
  });

  it("keeps a frame chain across a move", () => {
    const opener = openerWindow();
    const popout = secondWindow();
    const source = new FakeSource(opener.window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    const times: number[] = [];
    const frame = (timeMs: number): void => {
      times.push(timeMs);
      host.requestFrame(frame);
    };
    host.requestFrame(frame);
    opener.runFrames(16);

    source.moveTo(popout.window, "popout");

    expect([opener.runFrames(32), popout.runFrames(33), times]).toEqual([0, 1, [16, 33]]);
  });

  it("hears its own window's ratio change", () => {
    const opener = openerWindow();
    const popout = secondWindow();
    const host = createPanelHost(new FakeSource(popout.window, "popout"), UNLOCKED);
    const changed = vi.fn<() => void>();
    const stop = host.devicePixelRatio.watch(changed);

    opener.setDevicePixelRatio(2);
    const afterOpener = changed.mock.calls.length;
    popout.setDevicePixelRatio(1.5);

    expect([afterOpener, changed.mock.calls.length, host.devicePixelRatio.get()]).toEqual([
      0, 1, 1.5,
    ]);
    stop();
  });

  it("hears the ratio of the window it moves to", () => {
    const opener = openerWindow();
    const popout = secondWindow();
    const source = new FakeSource(opener.window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    popout.setDevicePixelRatio(2);
    const changed = vi.fn<() => void>();
    const stop = host.devicePixelRatio.watch(changed);

    source.moveTo(popout.window, "popout");
    const onMove = [changed.mock.calls.length, host.devicePixelRatio.get()];
    opener.setDevicePixelRatio(1.25);
    popout.setDevicePixelRatio(1.5);

    expect([onMove, changed.mock.calls.length, host.devicePixelRatio.get()]).toEqual([
      [1, 2],
      2,
      1.5,
    ]);
    stop();
  });

  it("reads no size before it is laid out", () => {
    const host = createPanelHost(new FakeSource(openerWindow().window, "grid"), UNLOCKED);

    expect(host.size.get()).toBeNull();
  });

  it("reads its window's kind from its group's location", () => {
    const opener = openerWindow();
    const popout = secondWindow();
    const source = new FakeSource(opener.window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    const inGrid = host.window.get().kind;

    source.moveTo(popout.window, "popout");

    expect([inGrid, host.window.get().kind]).toEqual(["main", "popout"]);
  });

  it("hears its visibility change", () => {
    const source = new FakeSource(openerWindow().window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    const shown = vi.fn<() => void>();
    const stop = host.visible.watch(shown);

    source.setVisible(false);

    expect([host.visible.get(), shown.mock.calls.length]).toEqual([false, 1]);
    stop();
  });

  it("hears its size change", () => {
    const source = new FakeSource(openerWindow().window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    const resized = vi.fn<() => void>();
    const stop = host.size.watch(resized);

    source.resize(640, 480);

    expect([host.size.get(), resized.mock.calls.length]).toEqual([
      { widthPx: 640, heightPx: 480 },
      1,
    ]);
    stop();
  });

  it("keeps one snapshot for an unchanged size", () => {
    const source = new FakeSource(openerWindow().window, "grid");
    const host = createPanelHost(source, UNLOCKED);
    const resized = vi.fn<() => void>();
    const stop = host.size.watch(resized);
    source.resize(640, 480);
    const laidOut = host.size.get();

    source.resize(640, 480);

    // The same object, as `useSyncExternalStore` needs, and no watcher told twice.
    expect([host.size.get() === laidOut, resized.mock.calls.length]).toEqual([true, 1]);
    stop();
  });

  it("hears a root font-size change with no resize", async () => {
    const popout = secondWindow();
    const host = createPanelHost(new FakeSource(popout.window, "popout"), UNLOCKED);
    const changed = vi.fn<() => void>();
    const resized = vi.fn<() => void>();
    popout.window.addEventListener("resize", resized);
    const stop = host.remPx.watch(changed);

    popout.document.documentElement.style.fontSize = "20px";

    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
    });
    expect([host.remPx.get(), resized.mock.calls.length]).toEqual([20, 0]);
    stop();
  });

  it("hears a change of scale with no resize", async () => {
    const popout = secondWindow();
    // Its dock document's canvas warm-up gets no context, as jsdom draws none.
    vi.spyOn(popout.window.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
    onTestFinished(openDockDocument(popout.document));
    const host = createPanelHost(new FakeSource(popout.window, "popout"), UNLOCKED);
    const changed = vi.fn<() => void>();
    const resized = vi.fn<() => void>();
    popout.window.addEventListener("resize", resized);
    onTestFinished(host.remPx.watch(changed));

    onTestFinished(setInterfaceScale(1.25));

    await vi.waitFor(() => {
      expect(changed).toHaveBeenCalledTimes(1);
    });
    expect([host.remPx.get(), resized.mock.calls.length]).toEqual([20, 0]);
  });

  it("stops listening once no watch is left", () => {
    const popout = secondWindow();
    const source = new FakeSource(popout.window, "popout");
    const host = createPanelHost(source, UNLOCKED);
    const disconnect = vi.spyOn(popout.window.MutationObserver.prototype, "disconnect");
    const stops = [
      host.window.watch(vi.fn<() => void>()),
      host.devicePixelRatio.watch(vi.fn<() => void>()),
      host.remPx.watch(vi.fn<() => void>()),
      host.visible.watch(vi.fn<() => void>()),
      host.size.watch(vi.fn<() => void>()),
      host.requestFrame(vi.fn<(timeMs: number) => void>()),
    ];
    const whileWatched = [source.listening(), popout.armedRatioQueries()];

    for (const stop of stops) {
      stop();
    }

    expect({
      whileWatched,
      listening: source.listening(),
      armed: popout.armedRatioQueries(),
      pendingFrames: popout.pendingFrames(),
      disconnected: disconnect.mock.calls.length,
    }).toEqual({
      whileWatched: [3, 1],
      listening: 0,
      armed: 0,
      pendingFrames: 0,
      disconnected: 1,
    });
  });
});
