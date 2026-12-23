import { onTestFinished, vi } from "vitest";

/**
 * A window under test with its own animation frames and display, which a test drives: the test's
 * own window ({@link openerWindow}), or a second one ({@link secondWindow}).
 */
export interface TestWindow {
  /** The window, typed with its realm's globals, as a document's `defaultView` is. */
  readonly window: Window & typeof globalThis;
  readonly document: Document;
  /**
   * Runs every animation frame requested so far at `timeMs`; one requested while they run waits for
   * the next call, as in a browser.
   *
   * @returns How many ran.
   */
  runFrames(timeMs: number): number;
  /** The frames requested and neither run nor cancelled. */
  pendingFrames(): number;
  /**
   * Moves the window to a display of `ratio`: its `devicePixelRatio` changes, and the resolution
   * query of the ratio it leaves fires `change`, as Chromium's does.
   */
  setDevicePixelRatio(ratio: number): void;
  /** The `change` listeners armed on resolution queries. */
  armedRatioQueries(): number;
}

type Define = (name: string, value: unknown) => void;

function resolution(ratio: number): string {
  return `(resolution: ${String(ratio)}dppx)`;
}

/** Installs the frames and the display on a window through `define`. */
function fakeWindowParts(window: Window & typeof globalThis, define: Define): TestWindow {
  const frames = new Map<number, FrameRequestCallback>();
  let nextHandle = 1;
  define("requestAnimationFrame", (callback: FrameRequestCallback): number => {
    const handle = nextHandle;
    nextHandle += 1;
    frames.set(handle, callback);
    return handle;
  });
  define("cancelAnimationFrame", (handle: number): void => {
    frames.delete(handle);
  });

  let ratio = 1;
  define("devicePixelRatio", ratio);
  const listeners = new Map<string, Set<() => void>>();
  const listenersOf = (query: string): Set<() => void> => {
    const found = listeners.get(query) ?? new Set<() => void>();
    listeners.set(query, found);
    return found;
  };
  define("matchMedia", (query: string) => {
    const list = {
      media: query,
      get matches(): boolean {
        return query === resolution(ratio);
      },
      onchange: null,
      addEventListener: (type: string, listener: () => void): void => {
        if (type === "change") {
          listenersOf(query).add(listener);
        }
      },
      removeEventListener: (type: string, listener: () => void): void => {
        if (type === "change") {
          listenersOf(query).delete(listener);
        }
      },
      addListener: (): void => undefined,
      removeListener: (): void => undefined,
      dispatchEvent: (): boolean => true,
    };
    // A stand-in for the browser's list, which jsdom lacks, with every member the code under test
    // reads.
    return list;
  });

  return {
    window,
    document: window.document,
    runFrames(timeMs) {
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) {
        callback(timeMs);
      }
      return due.length;
    },
    pendingFrames: () => frames.size,
    setDevicePixelRatio(next) {
      // A ratio that stays fires no query, as in Chromium.
      if (next === ratio) {
        return;
      }
      const left = resolution(ratio);
      ratio = next;
      define("devicePixelRatio", next);
      // Each listener takes itself off the query it leaves, which a set's iteration allows.
      for (const listener of listenersOf(left)) {
        listener();
      }
    },
    armedRatioQueries: () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0),
  };
}

/**
 * The test's own window, the opener's in a dock test, with frames and a display the test drives,
 * at a ratio of 1.
 *
 * @remarks
 * Its stubs are globals, which `unstubGlobals` restores after the test.
 */
export function openerWindow(): TestWindow {
  return fakeWindowParts(window, (name, value) => {
    vi.stubGlobal(name, value);
  });
}

/**
 * A second window, as a popout is: a document of its own in a realm of its own (an `iframe`'s,
 * jsdom's nearest), with frames and a display the test drives, at a ratio of 1.
 *
 * @remarks
 * Its elements are that realm's, so an `instanceof` against the test's own classes fails on them,
 * as on a popout's. It is removed when the test ends.
 */
export function secondWindow(): TestWindow {
  const frame = document.createElement("iframe");
  document.body.append(frame);
  onTestFinished(() => {
    frame.remove();
  });
  const window = frame.contentDocument?.defaultView ?? null;
  if (window === null) {
    throw new Error("an iframe in the document has a window");
  }
  return fakeWindowParts(window, (name, value) => {
    Object.defineProperty(window, name, { configurable: true, writable: true, value });
  });
}
