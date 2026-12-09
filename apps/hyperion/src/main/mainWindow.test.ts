import type { BrowserWindowConstructorOptions } from "electron";
import { describe, expect, it, vi } from "vitest";

import { framePacingSwitch } from "../preload/framePacingLaunch";
import { graphicsArguments } from "../preload/graphicsLaunch";
import { performanceThreadsSwitch } from "../preload/machineLaunch";
import { planetViewerSwitch } from "../preload/planetViewerLaunch";
import { qualitySwitch } from "../preload/qualityLaunch";
import { serverUrlSwitch } from "../preload/serverUrl";
import { surfaceSwitch } from "../preload/surfaceLaunch";
import {
  type MainBrowserWindow,
  mainWindowOptions,
  openMainWindow,
  type WindowLaunch,
  windowPreferences,
} from "./mainWindow";
import type { GuardedContents } from "./navigation";

/** A launch on the safe mode at the low setting, with the PLANET VIEWER offered. */
const LAUNCH: WindowLaunch = {
  preloadPath: "/opt/hyperion/out/preload/index.js",
  serverUrl: "ws://10.0.0.5:9100/ws",
  graphics: { launchMode: "safe", gpuTiming: false },
  setting: "low",
  framePacing: "rate",
  performanceThreads: 10,
  planetViewer: true,
};

/** A main window as `openMainWindow` sees it, recording what was done to it in order. */
class FakeWindow implements MainBrowserWindow {
  readonly done: string[] = [];
  readonly #once = new Map<string, () => void>();
  readonly webContents: GuardedContents;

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

  on(): this {
    this.done.push("held its title");
    return this;
  }

  show(): void {
    this.done.push("shown");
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

/** The main window `openMainWindow` opens over a fake, of `profile`, quitting through `quit`. */
function opened(profile = "default", quit: () => void = () => {}): FakeWindow {
  return openMainWindow({
    options: mainWindowOptions(LAUNCH),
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
      mainWindowOptions(LAUNCH).webPreferences,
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
    expect(mainWindowOptions(LAUNCH).webPreferences?.additionalArguments).toEqual([
      serverUrlSwitch("ws://10.0.0.5:9100/ws"),
      ...graphicsArguments("safe", false),
      qualitySwitch("low"),
      framePacingSwitch("rate"),
      performanceThreadsSwitch(10),
      planetViewerSwitch(true),
      surfaceSwitch("main"),
    ]);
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

  it("hands the preload the script index.ts resolves", () => {
    expect(mainWindowOptions(LAUNCH).webPreferences?.preload).toBe(
      "/opt/hyperion/out/preload/index.js",
    );
  });
});
