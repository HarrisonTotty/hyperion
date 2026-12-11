import type { BrowserWindowConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";

import type { InterfaceScale } from "../preload/api";
import { developmentBuildSwitch } from "../preload/developmentBuildLaunch";
import { framePacingSwitch } from "../preload/framePacingLaunch";
import { graphicsArguments } from "../preload/graphicsLaunch";
import { performanceThreadsSwitch } from "../preload/machineLaunch";
import { planetViewerSwitch } from "../preload/planetViewerLaunch";
import { qualitySwitch } from "../preload/qualityLaunch";
import { serverUrlSwitch } from "../preload/serverUrl";
import { surfaceSwitch } from "../preload/surfaceLaunch";
import {
  type BoundsEvent,
  type MainBrowserWindow,
  type MainContents,
  type MainWindowBounds,
  type MainWindowFloor,
  type MainWindowLaunch,
  mainWindowOptions,
  openMainWindow,
  windowPreferences,
} from "./mainWindow";
import type { OpenAnswer, OpenDetails, PopoutContext, TrackedWindow } from "./popouts";
import type { DipRect, DipSize, SavedWindowBounds } from "./windowBounds";

/** A development build's launch on the safe mode at the low setting, with the PLANET VIEWER offered. */
const LAUNCH: MainWindowLaunch = {
  preloadPath: "/opt/hyperion/out/preload/index.js",
  serverUrl: "ws://10.0.0.5:9100/ws",
  graphics: { launchMode: "safe", gpuTiming: false },
  setting: "low",
  framePacing: "rate",
  performanceThreads: 10,
  planetViewer: true,
  developmentBuild: true,
};

/** The box a launch with no record opens at: 1600 × 900, centred on a 1920 × 1080 primary. */
const BOX: DipRect = { x: 160, y: 106, width: 1600, height: 900 };

/** The popout page and a 1920 × 1080 primary display, 7, with a 40 DIP task bar. */
const CONTEXT: PopoutContext = {
  popoutUrl: "app://hyperion/popout.html",
  displays: [{ id: 7, workArea: { x: 0, y: 0, width: 1920, height: 1040 } }],
  primaryId: 7,
};

/** Dockview's request for a popout under its name, at a box on the primary display. */
const POPOUT_REQUEST: OpenDetails = {
  url: "app://hyperion/popout.html",
  frameName: "1-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43",
  features: "top=100,left=200,width=800,height=600",
};

type NavigateListener = (event: { preventDefault(): void }, url: string) => void;
type CreatedListener = (window: TrackedWindow, details: { readonly frameName: string }) => void;

/** The main window's `webContents`, recording each step on its window's list. */
class FakeContents implements MainContents {
  /** Each window-open handler set, the latest last: Electron answers by the latest. */
  readonly openHandlers: Array<(details: OpenDetails) => OpenAnswer> = [];
  #created: CreatedListener | null = null;
  #navigated: (() => void) | null = null;

  constructor(readonly done: string[]) {}

  setWindowOpenHandler(handler: (details: OpenDetails) => OpenAnswer): void {
    this.openHandlers.push(handler);
    this.done.push(this.openHandlers.length === 1 ? "guarded window.open" : "decides popouts");
  }

  on(event: "will-navigate", listener: NavigateListener): this;
  on(event: "did-create-window", listener: CreatedListener): this;
  on(event: "did-navigate", listener: () => void): this;
  on(
    event: "will-navigate" | "did-create-window" | "did-navigate",
    listener: NavigateListener & CreatedListener & (() => void),
  ): this {
    if (event === "did-navigate") {
      this.#navigated = listener;
    } else if (event === "did-create-window") {
      this.#created = listener;
      this.done.push("tracks its page's windows");
    } else {
      this.done.push("guarded navigation");
    }
    return this;
  }

  getURL(): string {
    return "app://hyperion/index.html";
  }

  setZoomMode(mode: "default" | "disabled"): void {
    this.done.push(`zoom ${mode}`);
  }

  /** Emits `did-navigate` as Electron does at each load of the main frame, a reload among them. */
  navigated(): void {
    this.#navigated?.();
  }

  /** Emits `did-create-window` as Electron would for a window the page opened under `name`. */
  created(window: TrackedWindow, name: string): void {
    this.#created?.(window, { frameName: name });
  }
}

/** A main window as `openMainWindow` sees it, recording what was done to it in order. */
class FakeWindow implements MainBrowserWindow {
  readonly done: string[] = [];
  readonly #once = new Map<string, () => void>();
  readonly #bounds = new Map<BoundsEvent, Array<(event: { preventDefault(): void }) => void>>();
  readonly webContents: FakeContents;
  /** Its normal bounds, its outer size less its content's, and its state, which a test sets. */
  normal: DipRect = BOX;
  frame = { width: 0, height: 25 };
  maximized = false;
  fullScreen = false;

  constructor(readonly options: BrowserWindowConstructorOptions) {
    this.webContents = new FakeContents(this.done);
  }

  setTitle(title: string): void {
    this.done.push(`titled ${title}`);
  }

  on(
    event: "page-title-updated" | BoundsEvent,
    listener: (event: { preventDefault(): void }) => void,
  ): this {
    if (event === "page-title-updated") {
      this.done.push("held its title");
    } else {
      this.#bounds.set(event, [...(this.#bounds.get(event) ?? []), listener]);
    }
    return this;
  }

  show(): void {
    this.done.push("shown");
  }

  focus(): void {
    this.done.push("focused");
  }

  maximize(): void {
    this.done.push("maximized");
  }

  setFullScreen(flag: boolean): void {
    this.done.push(`full screen ${String(flag)}`);
  }

  setMinimumSize(width: number, height: number): void {
    this.done.push(`minimum ${String(width)} × ${String(height)}`);
  }

  getSize(): number[] {
    return [this.normal.width, this.normal.height];
  }

  getContentSize(): number[] {
    return [this.normal.width - this.frame.width, this.normal.height - this.frame.height];
  }

  getNormalBounds(): DipRect {
    return this.normal;
  }

  isMaximized(): boolean {
    return this.maximized;
  }

  isFullScreen(): boolean {
    return this.fullScreen;
  }

  /** Emits a change of its bounds or state as Electron would. */
  change(event: BoundsEvent): void {
    for (const listener of this.#bounds.get(event) ?? []) {
      listener({ preventDefault: () => {} });
    }
  }

  once(event: "ready-to-show" | "closed", listener: () => void): this {
    this.#once.set(event, listener);
    return this;
  }

  /** Emits `event` as Electron would, once. */
  emit(event: "ready-to-show" | "closed"): void {
    const listener = this.#once.get(event);
    this.#once.delete(event);
    listener?.();
  }
}

/** The bounds a window with no record keeps, recording into `records`, all on display 7. */
function boundsInto(
  records: SavedWindowBounds[],
  saved: SavedWindowBounds | null = null,
): MainWindowBounds {
  return {
    saved,
    displayIdOf: () => 7,
    record: (bounds) => {
      records.push(bounds);
    },
  };
}

/** A floor at 100% on a display whose work area no floor passes, which tells no change. */
const FLOOR: MainWindowFloor = {
  scale: () => 1,
  workAreaOf: () => ({ width: 3840, height: 2160 }),
  watch: () => () => {},
};

/** A floor whose scale and work area a test sets, and whose watches it tells. */
interface MovableFloor {
  scale: InterfaceScale;
  workArea: DipSize;
  readonly watches: Set<() => void>;
  readonly floor: MainWindowFloor;
}

/** A {@link MovableFloor} at `scale` on a display of `workArea`. */
function movableFloor(scale: InterfaceScale, workArea: DipSize): MovableFloor {
  const moving: Omit<MovableFloor, "floor"> = { scale, workArea, watches: new Set() };
  return Object.assign(moving, {
    floor: {
      scale: () => moving.scale,
      workAreaOf: () => moving.workArea,
      watch: (changed: () => void) => {
        moving.watches.add(changed);
        return () => {
          moving.watches.delete(changed);
        };
      },
    },
  });
}

/** The main window over `floor`, its frame 4 × 29 DIP, shown. */
function shownOver(floor: MovableFloor): FakeWindow {
  const window = opened(
    "default",
    () => {},
    boundsInto([]),
    () => {},
    floor.floor,
  );
  window.frame = { width: 4, height: 29 };
  window.emit("ready-to-show");
  return window;
}

/**
 * The main window `openMainWindow` opens over a fake, of `profile`, quitting through `quit`, its
 * popouts tracked by `track`, its floor read from `floor`.
 */
function opened(
  profile = "default",
  quit: () => void = () => {},
  bounds: MainWindowBounds = boundsInto([]),
  track: (window: TrackedWindow, name: string) => void = () => {},
  floor: MainWindowFloor = FLOOR,
): FakeWindow {
  return openMainWindow({
    options: mainWindowOptions(LAUNCH, BOX),
    bounds,
    create: (options) => new FakeWindow(options),
    load: (window) => {
      window.done.push("loaded");
    },
    profile,
    openExternal: () => Promise.resolve(),
    quit,
    popouts: { track },
    popoutContext: () => CONTEXT,
    floor,
  });
}

describe("the main window", () => {
  it("keeps the sandbox, context isolation and no Node integration", () => {
    const secured = { sandbox: true, contextIsolation: true, nodeIntegration: false };
    const preferences = [
      mainWindowOptions(LAUNCH, BOX).webPreferences,
      // The development console's, which the same preferences make.
      windowPreferences(LAUNCH, "dev-console", ["--hyperion-views-check=x"]),
    ];

    expect(preferences).toEqual([
      expect.objectContaining(secured),
      expect.objectContaining(secured),
    ]);
    for (const each of preferences) {
      expect(each).not.toHaveProperty("webSecurity");
      expect(each).not.toHaveProperty("allowRunningInsecureContent");
      expect(each).not.toHaveProperty("experimentalFeatures");
      expect(each).not.toHaveProperty("enableBlinkFeatures");
      expect(each).not.toHaveProperty("webviewTag");
    }
  });

  it("hands the preload the main surface and the launch's switches", () => {
    expect(mainWindowOptions(LAUNCH, BOX).webPreferences?.additionalArguments).toEqual([
      serverUrlSwitch("ws://10.0.0.5:9100/ws"),
      ...graphicsArguments("safe", false),
      qualitySwitch("low"),
      framePacingSwitch("rate"),
      performanceThreadsSwitch(10),
      planetViewerSwitch(true),
      surfaceSwitch("main"),
      developmentBuildSwitch(true),
    ]);
  });

  it("hands a packaged client's preload a built run", () => {
    expect(
      mainWindowOptions(
        {
          ...LAUNCH,
          developmentBuild: false,
        },
        BOX,
      ).webPreferences?.additionalArguments?.at(-1),
    ).toBe(developmentBuildSwitch(false));
  });

  it("shows itself at its first frame, not before", () => {
    const window = opened();
    const beforeFrame = window.done.includes("shown");
    window.emit("ready-to-show");

    expect([window.options.show, beforeFrame, window.done.at(-1)]).toEqual([false, false, "shown"]);
  });

  it("guards and titles the window with its profile before its page loads", () => {
    expect(opened("bridge").done).toEqual([
      "guarded window.open",
      "guarded navigation",
      "decides popouts",
      "tracks its page's windows",
      "zoom disabled",
      "titled HYPERION — bridge",
      "held its title",
      "loaded",
    ]);
  });

  it("holds the main window's zoom", () => {
    expect(opened().done).toContain("zoom disabled");
  });

  it("holds its zoom again after each load of its page, a reload among them", () => {
    const window = opened();

    window.webContents.navigated();

    expect(window.done.slice(-2)).toEqual(["zoom default", "zoom disabled"]);
  });

  it("does not throttle the main window in the background", () => {
    expect(mainWindowOptions(LAUNCH, BOX).webPreferences?.backgroundThrottling).toBe(false);
  });

  it("answers window.open by the popout decision, not guardWindow's", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const handlers = opened().webContents.openHandlers;
    const answer = handlers.at(-1);
    const main = { ...POPOUT_REQUEST, url: "app://hyperion/index.html" };

    expect([handlers.length, answer?.(POPOUT_REQUEST).action, answer?.(main).action]).toEqual([
      2,
      "allow",
      "deny",
    ]);
    // guardWindow's, set first, would have denied the popout.
    expect(handlers[0]?.(POPOUT_REQUEST).action).toBe("deny");
  });

  it("tracks each window its page opens, under the name it was opened with", () => {
    const tracked: Array<[number, string]> = [];
    const window = opened(
      "default",
      () => {},
      boundsInto([]),
      (child, name) => {
        tracked.push([child.id, name]);
      },
    );
    const child: TrackedWindow = {
      id: 12,
      webContents: {
        setZoomMode: () => {},
        setBackgroundThrottling: () => {},
        setWindowOpenHandler: () => {},
        on: () => child,
      },
      getBounds: () => ({ x: 200, y: 100, width: 800, height: 625 }),
      setBounds: () => {},
      getSize: () => [800, 625],
      getContentSize: () => [800, 600],
      setMinimumSize: () => {},
      setMovable: () => {},
      setResizable: () => {},
      setClosable: () => {},
      isDestroyed: () => false,
      isMinimized: () => false,
      restore: () => {},
      show: () => {},
      focus: () => {},
      close: () => {},
      once: () => child,
    };
    window.webContents.created(child, POPOUT_REQUEST.frameName);

    expect(tracked).toEqual([[12, POPOUT_REQUEST.frameName]]);
  });

  it("quits the app when it closes, and not before", () => {
    const quit = vi.fn<() => void>();
    const window = opened("default", quit);
    window.emit("ready-to-show");
    const beforeClose = quit.mock.calls.length;
    window.emit("closed");

    expect([beforeClose, quit.mock.calls.length]).toEqual([0, 1]);
  });

  it("makes the window hidden, on the console background, at its restored box", () => {
    expect(mainWindowOptions(LAUNCH, { x: -1200, y: 40, width: 1280, height: 800 })).toMatchObject({
      show: false,
      backgroundColor: "#05080d",
      x: -1200,
      y: 40,
      width: 1280,
      height: 800,
    });
  });

  it("sets its minimum to the console floor and its frame before it shows", () => {
    const window = opened();
    window.frame = { width: 4, height: 29 };
    window.emit("ready-to-show");

    expect(window.done.slice(-2)).toEqual(["minimum 1284 × 749", "shown"]);
  });

  it("caps its floor at its display's work area as it shows", () => {
    // 80 × 45 rem at 150%'s 24 px is 1924 × 1109 DIP with the frame: past a laptop's work area.
    const window = shownOver(movableFloor(1.5, { width: 1440, height: 860 }));

    expect(window.done.slice(-2)).toEqual(["minimum 1440 × 860", "shown"]);
  });

  it("sets its floor again at a new scale", () => {
    const floor = movableFloor(1.5, { width: 1440, height: 860 });
    const window = shownOver(floor);

    floor.scale = 1;
    for (const changed of floor.watches) {
      changed();
    }

    expect(window.done.at(-1)).toBe("minimum 1284 × 749");
  });

  it("sets its floor again as it moves onto another display", () => {
    const floor = movableFloor(1, { width: 3840, height: 2160 });
    const window = shownOver(floor);

    floor.workArea = { width: 1000, height: 700 };
    window.change("move");

    expect(window.done.at(-1)).toBe("minimum 1000 × 700");
  });

  it("stops watching the scale and the displays as it closes", () => {
    const floor = movableFloor(1, { width: 3840, height: 2160 });
    const window = shownOver(floor);
    const watching = floor.watches.size;

    window.emit("closed");

    expect([watching, floor.watches.size]).toEqual([1, 0]);
  });

  it("comes back maximized and focused when it was closed maximized", () => {
    const record = { normal: BOX, maximized: true, fullScreen: false, displayId: 7 };
    const window = opened("default", () => {}, boundsInto([], record));
    window.emit("ready-to-show");

    expect(window.done.slice(-2)).toEqual(["maximized", "focused"]);
  });

  it("comes back shown, then in full screen, when it was closed in full screen", () => {
    const record = { normal: BOX, maximized: false, fullScreen: true, displayId: 7 };
    const window = opened("default", () => {}, boundsInto([], record));
    window.emit("ready-to-show");

    expect(window.done.slice(-2)).toEqual(["shown", "full screen true"]);
  });

  it("records its bounds at each move, resize and change of state, and as it closes", () => {
    const records: SavedWindowBounds[] = [];
    const window = opened("default", () => {}, boundsInto(records));
    window.normal = { x: 300, y: 200, width: 1400, height: 800 };
    window.change("move");
    window.change("resize");
    window.maximized = true;
    window.change("maximize");
    window.fullScreen = true;
    window.change("enter-full-screen");
    window.change("close");

    const normal = { x: 300, y: 200, width: 1400, height: 800 };
    expect(records).toEqual([
      { normal, maximized: false, fullScreen: false, displayId: 7 },
      { normal, maximized: false, fullScreen: false, displayId: 7 },
      { normal, maximized: true, fullScreen: false, displayId: 7 },
      { normal, maximized: true, fullScreen: true, displayId: 7 },
      { normal, maximized: true, fullScreen: true, displayId: 7 },
    ]);
  });

  it("shows the main window's menu bar", () => {
    expect(mainWindowOptions(LAUNCH, BOX).autoHideMenuBar).toBe(false);
  });

  it("hands the preload the script index.ts resolves", () => {
    expect(mainWindowOptions(LAUNCH, BOX).webPreferences?.preload).toBe(
      "/opt/hyperion/out/preload/index.js",
    );
  });
});
