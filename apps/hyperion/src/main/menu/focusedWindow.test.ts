import { describe, expect, it } from "vitest";

import { type AppWindows, drawsAlike, focusedWindowOf, sameFocusedWindow } from "./focusedWindow";

/** A window as main tells it apart: by identity, its ID for the popouts' lookup. */
interface StandIn {
  readonly id: number;
}

const MAIN: StandIn = { id: 1 };
const CONSOLE: StandIn = { id: 2 };
const POPOUT: StandIn = { id: 3 };
const CHECK_WINDOW: StandIn = { id: 4 };

/** The app's windows: the main window, the console, and one tracked popout. */
const WINDOWS: AppWindows<StandIn> = {
  main: MAIN,
  devConsole: CONSOLE,
  popoutName: (window) => (window.id === POPOUT.id ? "popout-6f1c3e2a" : undefined),
};

describe("the focused window", () => {
  it("reads the main window", () => {
    expect(focusedWindowOf(MAIN, WINDOWS)).toEqual({ kind: "main" });
  });

  it("reads a popout by its name", () => {
    expect(focusedWindowOf(POPOUT, WINDOWS)).toEqual({ kind: "popout", name: "popout-6f1c3e2a" });
  });

  it("reads the development console", () => {
    expect(focusedWindowOf(CONSOLE, WINDOWS)).toEqual({ kind: "dev-console" });
  });

  it("reads none with no window focused", () => {
    expect(focusedWindowOf(null, WINDOWS)).toEqual({ kind: "none" });
  });

  it("reads none for a window that is neither main, the console nor a popout", () => {
    expect(focusedWindowOf(CHECK_WINDOW, { ...WINDOWS, devConsole: null })).toEqual({
      kind: "none",
    });
  });
});

describe("comparing two readings", () => {
  it("tells two popouts apart by their names", () => {
    expect([
      sameFocusedWindow({ kind: "popout", name: "popout-a" }, { kind: "popout", name: "popout-b" }),
      sameFocusedWindow({ kind: "popout", name: "popout-a" }, { kind: "popout", name: "popout-a" }),
      sameFocusedWindow({ kind: "main" }, { kind: "dev-console" }),
    ]).toEqual([false, true, false]);
  });

  it("draws the main window and none alike, both disabling Close Window", () => {
    expect([
      drawsAlike({ kind: "main" }, { kind: "none" }),
      drawsAlike({ kind: "main" }, { kind: "dev-console" }),
      drawsAlike({ kind: "none" }, { kind: "popout", name: "popout-a" }),
    ]).toEqual([true, false, false]);
  });
});
