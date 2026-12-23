import { describe, expect, it } from "vitest";

import { type ConsoleWindow, DevConsole, devConsoleOffer } from "./devConsole";

/** A console window as `DevConsole` sees it: its title, whether it was raised, and its closing. */
class FakeConsoleWindow implements ConsoleWindow {
  title = "";
  raised = 0;
  destroyed = false;
  #closed: (() => void) | null = null;

  setTitle(title: string): void {
    this.title = title;
  }

  on(): this {
    return this;
  }

  isMinimized(): boolean {
    return false;
  }

  restore(): void {}

  show(): void {}

  focus(): void {
    this.raised += 1;
  }

  isDestroyed(): boolean {
    return this.destroyed;
  }

  once(_event: "closed", listener: () => void): this {
    this.#closed = listener;
    return this;
  }

  /** Closes the window as Electron would: destroyed, then `closed`. */
  close(): void {
    this.destroyed = true;
    this.#closed?.();
  }
}

/** A console of the `profile` profile over fake windows, and the windows it has opened. */
function consoleOf(profile = "default"): {
  readonly devConsole: DevConsole<FakeConsoleWindow>;
  readonly opened: FakeConsoleWindow[];
} {
  const opened: FakeConsoleWindow[] = [];
  const devConsole = new DevConsole(() => {
    const window = new FakeConsoleWindow();
    opened.push(window);
    return window;
  }, profile);
  return { devConsole, opened };
}

describe("the development console", () => {
  it("offers the console on a development build, and opens it at launch only with --dev-console", () => {
    expect([devConsoleOffer({}, false), devConsoleOffer({ devConsole: true }, false)]).toEqual([
      { offered: true, openAtLaunch: false },
      { offered: true, openAtLaunch: true },
    ]);
  });

  it("offers it on a packaged build only with --dev-console", () => {
    expect([devConsoleOffer({}, true), devConsoleOffer({ devConsole: true }, true)]).toEqual([
      { offered: false, openAtLaunch: false },
      { offered: true, openAtLaunch: true },
    ]);
  });

  it("opens one console, and focuses it when asked again", () => {
    const { devConsole, opened } = consoleOf();

    devConsole.show();
    devConsole.show();

    expect([opened.length, opened[0]?.raised, devConsole.window === opened[0]]).toEqual([
      1,
      1,
      true,
    ]);
  });

  it("opens a new one once the first has closed", () => {
    const { devConsole, opened } = consoleOf();
    devConsole.show();
    opened[0]?.close();
    const afterClose = devConsole.window;

    devConsole.show();

    expect([afterClose, opened.length, devConsole.window === opened[1], opened[1]?.raised]).toEqual(
      [null, 2, true, 0],
    );
  });

  it("closes the console that stands", () => {
    const { devConsole, opened } = consoleOf();
    devConsole.show();
    devConsole.close();

    expect([opened[0]?.destroyed, devConsole.window]).toEqual([true, null]);
  });

  it("does nothing on close when no console stands", () => {
    const { devConsole, opened } = consoleOf();
    devConsole.close();

    expect([opened.length, devConsole.window]).toEqual([0, null]);
  });

  it("titles the console HYPERION DEVELOPMENT CONSOLE, with its profile", () => {
    const titles = ["default", "bridge"].map((profile) => {
      const { devConsole, opened } = consoleOf(profile);
      devConsole.show();
      return opened[0]?.title;
    });

    expect(titles).toEqual([
      "HYPERION DEVELOPMENT CONSOLE",
      "HYPERION DEVELOPMENT CONSOLE — bridge",
    ]);
  });
});
