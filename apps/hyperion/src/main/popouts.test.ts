import { describe, expect, it, vi } from "vitest";

import {
  type OpenDecision,
  type OpenDetails,
  openAnswer,
  parseScreenBox,
  type PopoutContext,
  popoutOpenDecision,
  PopoutWindows,
  type TrackedWindow,
} from "./popouts";
import type { DipRect } from "./windowBounds";

/** Dockview's name for a popout of the first dock: its counter, a hyphen, a group's UUID. */
const NAME = "1-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43";

/** The popout page, and a 1920 × 1080 primary display, 7, with a 40 DIP task bar. */
const CONTEXT: PopoutContext = {
  popoutUrl: "app://hyperion/popout.html",
  displays: [{ id: 7, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
  primaryId: 7,
};

/** Dockview's request for a popout under `frameName`, at a box on the primary display. */
function request(overrides: Partial<OpenDetails> = {}): OpenDetails {
  return {
    url: "app://hyperion/popout.html",
    frameName: NAME,
    features: "top=100,left=200,width=800,height=600",
    ...overrides,
  };
}

/** The options of a decision that must be a popout's. */
function popoutOptionsOf(decision: OpenDecision): Record<string, unknown> {
  if (decision.kind !== "popout") {
    throw new Error(`expected a popout, got ${decision.kind}`);
  }
  return { ...decision.options };
}

type NavigateListener = (event: { preventDefault(): void }, url: string) => void;

/** A popout window as the tracker sees it, recording what it was given. */
class FakePopout implements TrackedWindow {
  readonly zoomModes: string[] = [];
  readonly throttling: boolean[] = [];
  readonly setTo: DipRect[] = [];
  /** Each minimum it was given, `[width, height]`. */
  readonly minimums: Array<readonly [number, number]> = [];
  /** Its frame and menu bar: the outer size less the content's. */
  frame = { width: 0, height: 25 };
  openHandler: ((details: { readonly url: string }) => { action: "deny" }) | null = null;
  /** What was done to the window, in order: closes, restores, focuses, minimums and the lock's calls. */
  readonly done: string[] = [];
  minimized = false;
  destroyed = false;
  navigate: NavigateListener | null = null;
  #closed: (() => void) | null = null;
  readonly webContents: TrackedWindow["webContents"];

  constructor(
    readonly id: number,
    public bounds: DipRect = { x: 200, y: 100, width: 800, height: 625 },
  ) {
    this.webContents = {
      setZoomMode: (mode) => {
        this.zoomModes.push(mode);
      },
      setBackgroundThrottling: (allowed) => {
        this.throttling.push(allowed);
      },
      setWindowOpenHandler: (handler) => {
        this.openHandler = handler;
      },
      on: (_event, listener) => {
        this.navigate = listener;
        return this.webContents;
      },
    };
  }

  getBounds(): DipRect {
    return this.bounds;
  }

  setBounds(bounds: DipRect): void {
    this.setTo.push(bounds);
    this.done.push("bounds set");
    this.bounds = bounds;
  }

  getSize(): number[] {
    return [this.bounds.width, this.bounds.height];
  }

  getContentSize(): number[] {
    return [this.bounds.width - this.frame.width, this.bounds.height - this.frame.height];
  }

  setMinimumSize(width: number, height: number): void {
    this.minimums.push([width, height]);
    this.done.push(`minimum ${String(width)} x ${String(height)}`);
  }

  setMovable(movable: boolean): void {
    this.done.push(`movable ${String(movable)}`);
  }

  setResizable(resizable: boolean): void {
    this.done.push(`resizable ${String(resizable)}`);
  }

  setClosable(closable: boolean): void {
    this.done.push(`closable ${String(closable)}`);
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isMinimized(): boolean {
    return this.minimized;
  }

  restore(): void {
    this.minimized = false;
    this.done.push("restored");
  }

  show(): void {
    this.done.push("shown");
  }

  focus(): void {
    this.done.push("focused");
  }

  close(): void {
    this.done.push("closed");
  }

  once(_event: "closed", listener: () => void): this {
    this.#closed = listener;
    return this;
  }

  /** Emits `closed` as Electron would: the window destroyed, then the event. */
  closed(): void {
    this.destroyed = true;
    this.#closed?.();
  }
}

/**
 * A tracker over {@link CONTEXT} on `platform`, by default Linux, where the lock holds no window,
 * its popouts' web links recorded in `opened`.
 */
function tracker(opened: string[] = [], platform: NodeJS.Platform = "linux"): PopoutWindows {
  return new PopoutWindows({
    context: () => CONTEXT,
    openExternal: (url) => {
      opened.push(url);
      return Promise.resolve();
    },
    platform,
  });
}

describe("the popouts' window.open", () => {
  it("allows the popout page under a popout name", () => {
    expect([
      popoutOpenDecision(request(), CONTEXT).kind,
      popoutOpenDecision(request({ frameName: "12-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8" }), CONTEXT)
        .kind,
      // The dev server's page, under its own URL.
      popoutOpenDecision(request({ url: "http://localhost:5173/popout.html" }), {
        ...CONTEXT,
        popoutUrl: "http://localhost:5173/popout.html",
      }).kind,
    ]).toEqual(["popout", "popout", "popout"]);
  });

  it("denies the popout page under any other name", () => {
    expect(
      [
        "",
        "_blank",
        "popout",
        "1-not-a-uuid",
        "x-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43",
        "1-9B2E4F60-3C1D-4A8E-B5F7-0D6C2A1E8F43",
        `${NAME}-2`,
      ].map((frameName) => popoutOpenDecision(request({ frameName }), CONTEXT)),
    ).toEqual(Array.from({ length: 7 }, () => ({ kind: "deny" })));
    // Nor on the dev server, which serves it over http:, never handed to the browser.
    expect(
      popoutOpenDecision(request({ url: "http://localhost:5173/popout.html", frameName: "x" }), {
        ...CONTEXT,
        popoutUrl: "http://localhost:5173/popout.html",
      }),
    ).toEqual({ kind: "deny" });
  });

  it("denies another page under a popout name", () => {
    expect(
      [
        "app://hyperion/index.html",
        "app://hyperion/smoke.html",
        "app://hyperion/assets/popout.html",
        "file:///opt/hyperion/renderer/popout.html",
        "about:blank",
      ].map((url) => popoutOpenDecision(request({ url }), CONTEXT)),
    ).toEqual(Array.from({ length: 5 }, () => ({ kind: "deny" })));
  });

  it("hands a web link to the browser and opens no window", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const opened: string[] = [];
    const openExternal = (url: string): Promise<void> => {
      opened.push(url);
      return Promise.resolve();
    };
    const answers = ["https://example.com/docs", "javascript:alert(1)"].map((url) => {
      const details = request({ url, frameName: "" });
      return openAnswer(popoutOpenDecision(details, CONTEXT), details, openExternal);
    });

    expect([answers, opened]).toEqual([
      [{ action: "deny" }, { action: "deny" }],
      ["https://example.com/docs"],
    ]);
  });

  it("reads Dockview's features string, and refuses a request whose box it can't read", () => {
    expect([
      popoutOpenDecision(request({ features: "top=-20,left=-1900,width=640,height=480" }), {
        ...CONTEXT,
        displays: [
          ...CONTEXT.displays,
          { id: 8, workArea: { x: -1920, y: 0, width: 1920, height: 1080 } },
        ],
      }).kind,
      popoutOpenDecision(request({ features: "top=100,left=200,width=800" }), CONTEXT).kind,
      popoutOpenDecision(request({ features: "top=100,left=200,width=0,height=600" }), CONTEXT)
        .kind,
      popoutOpenDecision(request({ features: "" }), CONTEXT).kind,
    ]).toEqual(["popout", "deny", "deny", "deny"]);
  });

  it("keeps the opener's sandbox, isolation and node integration with no preload", () => {
    const preferences = popoutOptionsOf(popoutOpenDecision(request(), CONTEXT))["webPreferences"];

    expect(preferences).toMatchObject({
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    });
    expect(preferences).not.toHaveProperty("preload");
  });

  it("gives the content size, the console background and no throttling", () => {
    expect(popoutOptionsOf(popoutOpenDecision(request(), CONTEXT))).toMatchObject({
      x: 200,
      y: 100,
      width: 800,
      height: 600,
      useContentSize: true,
      backgroundColor: "#05080d",
      autoHideMenuBar: true,
      webPreferences: { backgroundThrottling: false },
    });
  });

  it("ignores every feature but the box", () => {
    // The whole options, every one main's own: nothing of the request's but its clamped box.
    expect(popoutOptionsOf(popoutOpenDecision(request(), CONTEXT))).toEqual({
      x: 200,
      y: 100,
      width: 800,
      height: 600,
      useContentSize: true,
      backgroundColor: "#05080d",
      autoHideMenuBar: true,
      show: true,
      frame: true,
      transparent: false,
      opacity: 1,
      focusable: true,
      alwaysOnTop: false,
      kiosk: false,
      skipTaskbar: false,
      closable: true,
      movable: true,
      resizable: true,
      minimizable: true,
      maximizable: true,
      fullscreenable: true,
      enableLargerThanScreen: false,
      minWidth: 0,
      minHeight: 0,
      maxWidth: 16_384,
      maxHeight: 16_384,
      webPreferences: {
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        nodeIntegrationInSubFrames: false,
        webviewTag: false,
        webSecurity: true,
        javascript: true,
        backgroundThrottling: false,
      },
    });
  });

  it("denies a request whose features ask for more than its box", () => {
    const box = "top=100,left=200,width=800,height=600";
    expect(
      [
        `${box},show=no`,
        `${box},opacity=0`,
        `${box},focusable=no`,
        `${box},minWidth=5000,minHeight=5000`,
        `${box},maxWidth=100,maxHeight=100`,
        `${box},alwaysOnTop=yes`,
        `${box},kiosk=yes`,
        `${box},fullscreen=yes`,
        `${box},frame=no`,
        `${box},transparent=yes`,
        `${box},webviewTag=yes`,
        `${box},popup`,
        `${box},`,
        "top=100,left=200,width=800,height=600,width=20000",
        "TOP=100,left=200,width=800,height=600",
        "top=100, left=200,width=800,height=600",
        "top=100,left=200,width=800,height=600px",
        "top=0x10,left=200,width=800,height=600",
      ].map((features) => popoutOpenDecision(request({ features }), CONTEXT)),
    ).toEqual(Array.from({ length: 18 }, () => ({ kind: "deny" })));
  });

  it("reads a box as Dockview writes a float", () => {
    expect(
      popoutOptionsOf(
        popoutOpenDecision(
          request({ features: "top=100.5,left=1e-7,width=800.25,height=6e2" }),
          CONTEXT,
        ),
      ),
    ).toMatchObject({ x: 0, y: 101, width: 800, height: 600 });
  });

  it("keeps a popout shown, whatever the page asks", () => {
    const shown = request({ features: "top=100,left=200,width=800,height=600,show=no" });
    expect([
      popoutOpenDecision(shown, CONTEXT),
      popoutOptionsOf(popoutOpenDecision(request(), CONTEXT))["show"],
    ]).toEqual([{ kind: "deny" }, true]);
  });

  it("keeps a popout opaque, whatever the page asks", () => {
    const clear = request({ features: "top=100,left=200,width=800,height=600,opacity=0" });
    const options = popoutOptionsOf(popoutOpenDecision(request(), CONTEXT));
    expect([
      popoutOpenDecision(clear, CONTEXT),
      options["opacity"],
      options["transparent"],
    ]).toEqual([{ kind: "deny" }, 1, false]);
  });

  it("keeps a popout focusable, whatever the page asks", () => {
    const unfocusable = request({
      features: "top=100,left=200,width=800,height=600,focusable=no",
    });
    expect([
      popoutOpenDecision(unfocusable, CONTEXT),
      popoutOptionsOf(popoutOpenDecision(request(), CONTEXT))["focusable"],
    ]).toEqual([{ kind: "deny" }, true]);
  });

  it("keeps a popout's size free of a minimum or maximum the page asks for", () => {
    const forced = request({
      features: "top=100,left=200,width=800,height=600,minWidth=5000,minHeight=5000",
    });
    const options = popoutOptionsOf(popoutOpenDecision(request(), CONTEXT));
    expect([
      popoutOpenDecision(forced, CONTEXT),
      [options["minWidth"], options["minHeight"], options["maxWidth"], options["maxHeight"]],
    ]).toEqual([{ kind: "deny" }, [0, 0, 16_384, 16_384]]);
  });

  it("denies the popout page with a query, which its guard would hold blank", () => {
    expect([
      popoutOpenDecision(request({ url: "app://hyperion/popout.html?x=1" }), CONTEXT).kind,
      popoutOpenDecision(request({ url: "app://hyperion/popout.html#y" }), CONTEXT).kind,
    ]).toEqual(["deny", "popout"]);
  });
});

describe("the popout windows", () => {
  it("denies a popout's window.open but web links", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const opened: string[] = [];
    const popout = new FakePopout(3);
    tracker(opened).track(popout, NAME);

    const answers = ["https://example.com/docs", "app://hyperion/popout.html", "about:blank"].map(
      (url) => popout.openHandler?.({ url }),
    );

    expect([answers, opened]).toEqual([
      [{ action: "deny" }, { action: "deny" }, { action: "deny" }],
      ["https://example.com/docs"],
    ]);
  });

  it("holds a popout to the popout page on will-navigate though its first URL was about:blank", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const popout = new FakePopout(3);
    tracker().track(popout, NAME);

    const blocked = [
      "app://hyperion/popout.html",
      "app://hyperion/popout.html#top",
      "app://hyperion/index.html",
      "about:blank",
      "https://example.com/",
    ].map((url) => {
      const preventDefault = vi.fn<() => void>();
      popout.navigate?.({ preventDefault }, url);
      return preventDefault.mock.calls.length > 0;
    });

    expect(blocked).toEqual([false, false, true, true, true]);
  });

  it("clamps the frame once the window exists", () => {
    // Its frame, now known, runs below the work area's bottom edge by its title bar.
    const below = new FakePopout(3, { x: 200, y: 440, width: 800, height: 625 });
    const inside = new FakePopout(4);
    const windows = tracker();
    windows.track(below, NAME);
    windows.track(inside, "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");

    expect([below.setTo, inside.setTo]).toEqual([
      [{ x: 200, y: 415, width: 800, height: 625 }],
      [],
    ]);
  });

  it("holds the zoom of each window it tracks", () => {
    const first = new FakePopout(3);
    const second = new FakePopout(4);
    const windows = tracker();
    windows.track(first, NAME);
    windows.track(second, "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");

    expect([first.zoomModes, second.zoomModes]).toEqual([["disabled"], ["disabled"]]);
  });

  it("turns off the throttling of each window it tracks, which window.open's options don't reach", () => {
    const popout = new FakePopout(3);
    tracker().track(popout, NAME);

    expect(popout.throttling).toEqual([false]);
  });

  it("forgets a window at its close", () => {
    const popout = new FakePopout(3);
    const windows = tracker();
    windows.track(popout, NAME);
    const before = [windows.get(NAME), windows.nameOf(3), windows.all().length];
    popout.closed();

    expect([before, [windows.get(NAME), windows.nameOf(3), windows.all().length]]).toEqual([
      [popout, NAME, 1],
      [undefined, undefined, 0],
    ]);
  });

  it("a late closed of an old window leaves a new one of the same name tracked", () => {
    const old = new FakePopout(3);
    const next = new FakePopout(9);
    const windows = tracker();
    windows.track(old, NAME);
    windows.track(next, NAME);
    old.closed();

    expect([windows.get(NAME), windows.nameOf(9), windows.nameOf(3)]).toEqual([
      next,
      NAME,
      undefined,
    ]);
  });
});

describe("closing and raising a popout", () => {
  it("closes a tracked popout by name", () => {
    const popout = new FakePopout(3);
    const other = new FakePopout(4);
    const windows = tracker();
    windows.track(popout, NAME);
    windows.track(other, "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");
    windows.close(NAME);
    // Destroyed, its closed not yet heard: a close then does nothing.
    popout.destroyed = true;
    windows.close(NAME);
    popout.closed();
    // Dockview's own close of the window may come after main's: a later close does nothing.
    windows.close(NAME);

    expect([popout.done, other.done]).toEqual([["closed"], []]);
  });

  it("ignores a name it does not track", () => {
    const popout = new FakePopout(3);
    const windows = tracker();
    windows.track(popout, NAME);
    windows.close("2-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");
    windows.raise("not a popout");

    expect(popout.done).toEqual([]);
  });

  it("restores and focuses a minimized popout it raises", () => {
    const minimized = new FakePopout(3);
    minimized.minimized = true;
    const shown = new FakePopout(4);
    const windows = tracker();
    windows.track(minimized, NAME);
    windows.track(shown, "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");
    windows.raise(NAME);
    windows.raise("1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");

    expect([minimized.done, shown.done]).toEqual([
      ["restored", "shown", "focused"],
      ["shown", "focused"],
    ]);
  });
});

describe("a popout's minimum (plan W03, W03.T6)", () => {
  it("sets each popout's minimum with its frame, capped at its work area", () => {
    // The primary, and a 1280 × 800 display to its right with a 40 DIP task bar.
    const context: PopoutContext = {
      ...CONTEXT,
      displays: [
        ...CONTEXT.displays,
        { id: 8, workArea: { x: 1920, y: 0, width: 1280, height: 760 } },
      ],
    };
    const windows = new PopoutWindows({
      context: () => context,
      openExternal: () => Promise.resolve(),
      platform: "linux",
    });
    const primary = new FakePopout(3);
    const right = new FakePopout(4, { x: 2000, y: 100, width: 800, height: 625 });
    right.frame = { width: 2, height: 31 };
    const gone = new FakePopout(5);
    windows.track(primary, NAME);
    windows.track(right, "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");
    windows.track(gone, "1-5e7a9c1b-3d2f-4a6e-8b0c-9f1e3d5a7b42");
    gone.destroyed = true;
    windows.setMinimumSizes([
      { name: NAME, minimumPx: { width: 384, height: 352.5 } },
      { name: "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8", minimumPx: { width: 1600, height: 900 } },
      { name: "1-5e7a9c1b-3d2f-4a6e-8b0c-9f1e3d5a7b42", minimumPx: { width: 384, height: 352 } },
      { name: "2-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43", minimumPx: { width: 384, height: 352 } },
    ]);

    // The content's minimum and the frame, in whole DIP; the right one capped at its display's
    // work area; nothing for a destroyed window or a name not tracked.
    expect([primary.minimums, right.minimums, gone.minimums]).toEqual([
      [[384, 378]],
      [[1280, 760]],
      [],
    ]);
  });
});

/** The lock's calls in what was done to `popout`, in order. */
function lockCalls(popout: FakePopout): string[] {
  return popout.done.filter((call) => /^(?:movable|resizable|closable) /u.test(call));
}

/** A second popout name, Dockview's `window.open` target. */
const OTHER = "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8";

describe("a popout under the lock (plan W04, W04.T4)", () => {
  it("locks every tracked popout when the lock is set", () => {
    const windows = tracker([], "darwin");
    const [first, second] = [new FakePopout(3), new FakePopout(4)];
    windows.track(first, NAME);
    windows.track(second, OTHER);
    windows.setLocked(true);

    expect([lockCalls(first), lockCalls(second)]).toEqual([
      ["movable false", "resizable false", "closable false"],
      ["movable false", "resizable false", "closable false"],
    ]);
  });

  it("locks a popout tracked while the lock is set", () => {
    const windows = tracker([], "win32");
    windows.setLocked(true);
    // Off the display's right edge, so that W03's clamp moves it first: `setResizable(false)`
    // pins a Windows window to its size, which the clamp must have set before.
    const popout = new FakePopout(3, { x: 1700, y: 100, width: 800, height: 625 });
    windows.track(popout, NAME);

    expect(popout.done).toEqual([
      "bounds set",
      "movable false",
      "resizable false",
      "closable false",
    ]);
  });

  it("unlocks every popout when the lock clears", () => {
    const windows = tracker([], "darwin");
    const popout = new FakePopout(3);
    windows.track(popout, NAME);
    windows.setLocked(true);
    windows.setLocked(false);

    expect(lockCalls(popout)).toEqual([
      "movable false",
      "resizable false",
      "closable false",
      "movable true",
      "resizable true",
      "closable true",
    ]);
  });

  it("ignores a lock that hasn't changed", () => {
    const windows = tracker([], "darwin");
    const popout = new FakePopout(3);
    windows.track(popout, NAME);
    // Each report sets the lock again, mostly as it stood.
    windows.setLocked(false);
    windows.setLocked(true);
    windows.setLocked(true);

    expect(lockCalls(popout)).toEqual(["movable false", "resizable false", "closable false"]);
  });

  it("holds no window property of a popout on Linux", () => {
    const windows = tracker([], "linux");
    windows.setLocked(true);
    const popout = new FakePopout(3);
    windows.track(popout, NAME);
    windows.setMinimumSizes([{ name: NAME, minimumPx: { width: 400, height: 300 } }]);
    windows.unlockForQuit();
    windows.close(NAME);
    windows.setLocked(false);

    // The minimum still applies: no lock holds the window there.
    expect(popout.done).toEqual(["minimum 400 x 325", "closed"]);
  });

  it("holds the minimums while locked and applies the last ones as it unlocks", () => {
    const windows = tracker([], "win32");
    const popout = new FakePopout(3);
    windows.track(popout, NAME);
    windows.setLocked(true);
    windows.setMinimumSizes([{ name: NAME, minimumPx: { width: 400, height: 300 } }]);
    windows.setMinimumSizes([{ name: NAME, minimumPx: { width: 500, height: 350 } }]);
    const whileLocked = [...popout.minimums];
    windows.setLocked(false);

    // After `setResizable(true)`, which restores the limits the lock set aside on Windows.
    expect([whileLocked, popout.done.slice(-4)]).toEqual([
      [],
      ["movable true", "resizable true", "closable true", "minimum 500 x 375"],
    ]);
  });

  it("makes every popout closable at the quit", () => {
    const windows = tracker([], "darwin");
    const [first, second, gone] = [new FakePopout(3), new FakePopout(4), new FakePopout(5)];
    windows.track(first, NAME);
    windows.track(second, OTHER);
    windows.track(gone, "2-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8");
    windows.setLocked(true);
    gone.closed();
    windows.unlockForQuit();

    // Closable alone: the lock stays set, and a window gone is let be.
    const locked = ["movable false", "resizable false", "closable false"];
    expect([lockCalls(first), lockCalls(second), lockCalls(gone)]).toEqual([
      [...locked, "closable true"],
      [...locked, "closable true"],
      locked,
    ]);
  });

  it("forgets a closed popout's minimum", () => {
    const windows = tracker([], "win32");
    const first = new FakePopout(3);
    windows.track(first, NAME);
    windows.setLocked(true);
    windows.setMinimumSizes([{ name: NAME, minimumPx: { width: 400, height: 300 } }]);
    first.closed();
    // A report late after the close, then a popout restored under the same name.
    windows.setMinimumSizes([{ name: NAME, minimumPx: { width: 400, height: 300 } }]);
    const next = new FakePopout(4);
    windows.track(next, NAME);
    windows.setLocked(false);

    expect(next.minimums).toEqual([]);
  });

  it("makes a popout closable before closing it", () => {
    const windows = tracker([], "darwin");
    const popout = new FakePopout(3);
    windows.track(popout, NAME);
    windows.setLocked(true);
    windows.close(NAME);

    expect(popout.done.slice(-2)).toEqual(["closable true", "closed"]);
  });
});

describe("a screen box", () => {
  it("parses a finite box and refuses any other", () => {
    expect([
      parseScreenBox({ left: -1200, top: 40, width: 800, height: 600 }),
      parseScreenBox({ left: 0.5, top: 0, width: 16_384, height: 1 }),
      parseScreenBox({ left: 0, top: 0, width: 0, height: 600 }),
      parseScreenBox({ left: 0, top: 0, width: 800, height: -1 }),
      parseScreenBox({ left: 0, top: 0, width: 16_385, height: 600 }),
      parseScreenBox({ left: Number.NaN, top: 0, width: 800, height: 600 }),
      parseScreenBox({ left: 0, top: Number.POSITIVE_INFINITY, width: 800, height: 600 }),
      parseScreenBox({ left: "0", top: 0, width: 800, height: 600 }),
      parseScreenBox({ top: 0, width: 800, height: 600 }),
      parseScreenBox(null),
      parseScreenBox([0, 0, 800, 600]),
    ]).toEqual([
      { left: -1200, top: 40, width: 800, height: 600 },
      { left: 0.5, top: 0, width: 16_384, height: 1 },
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
  });
});
