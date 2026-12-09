import type { BrowserWindowConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";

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
  type MainWindowBounds,
  type MainWindowLaunch,
  mainWindowOptions,
  openMainWindow,
  windowPreferences,
} from "./mainWindow";
import type { GuardedContents } from "./navigation";
import type { DipRect, SavedWindowBounds } from "./windowBounds";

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

/** A main window as `openMainWindow` sees it, recording what was done to it in order. */
class FakeWindow implements MainBrowserWindow {
  readonly done: string[] = [];
  readonly #once = new Map<string, () => void>();
  readonly #bounds = new Map<BoundsEvent, (event: { preventDefault(): void }) => void>();
  readonly webContents: GuardedContents;
  /** Its normal bounds, its outer size less its content's, and its state, which a test sets. */
  normal: DipRect = BOX;
  frame = { width: 0, height: 25 };
  maximized = false;
  fullScreen = false;

  constructor(readonly options: BrowserWindowConstructorOptions) {
    this.webContents = {
      setWindowOpenHandler: () => {
        this.done.push("guarded window.open");
      },
      on: () => {
        this.done.push("guarded navigation");
        return this.webContents;
      },
      getURL: () => "file:///opt/hyperion/renderer/index.html",
    };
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
      this.#bounds.set(event, listener);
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
    this.#bounds.get(event)?.({ preventDefault: () => {} });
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

/** The main window `openMainWindow` opens over a fake, of `profile`, quitting through `quit`. */
function opened(
  profile = "default",
  quit: () => void = () => {},
  bounds: MainWindowBounds = boundsInto([]),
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
      "titled HYPERION — bridge",
      "held its title",
      "loaded",
    ]);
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
