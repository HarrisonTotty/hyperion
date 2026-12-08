import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { USER_DATA_DIR_SWITCH } from "./profile";
import {
  applyProfile,
  holdTitle,
  type ProfileApp,
  type ProfileIo,
  raiseWindow,
  type RaisedWindow,
  takeProfileLock,
  type TitledWindow,
} from "./profileLaunch";

/** Electron's own `userData`, as `app.getPath` gives it before any `setPath`. */
const USER_DATA = join("/home", "pilot", ".config", "hyperion");

/** A stand-in for Electron's `app` that records what is done to it, in order, with `io`'s calls. */
function fakeLaunch(options: { readonly userDataSwitch: boolean; readonly lockFree: boolean }): {
  readonly app: ProfileApp;
  readonly io: ProfileIo;
  readonly calls: string[];
} {
  const calls: string[] = [];
  const app: ProfileApp = {
    getPath: () => USER_DATA,
    setPath: (name, path) => {
      calls.push(`setPath ${name} ${path}`);
    },
    commandLine: { hasSwitch: (name) => options.userDataSwitch && name === USER_DATA_DIR_SWITCH },
    requestSingleInstanceLock: () => options.lockFree,
    exit: (code) => {
      calls.push(`exit ${String(code)}`);
    },
  };
  const io: ProfileIo = {
    makeDirectory: (path) => {
      calls.push(`mkdir ${path}`);
    },
    writeError: (line) => {
      calls.push(`stderr ${line}`);
    },
  };
  return { app, io, calls };
}

describe("applying the launch's profile", () => {
  it("creates a named profile's directory before pointing userData at it", () => {
    const { app, io, calls } = fakeLaunch({ userDataSwitch: false, lockFree: true });
    const dir = join(USER_DATA, "profiles", "bridge");

    expect(applyProfile(app, "bridge", io)).toBe("bridge");
    expect(calls).toEqual([`mkdir ${dir}`, `setPath userData ${dir}`]);
  });

  it("leaves userData as it is for the default profile", () => {
    const { app, io, calls } = fakeLaunch({ userDataSwitch: false, lockFree: true });

    expect(applyProfile(app, undefined, io)).toBe("default");
    expect(calls).toEqual([]);
  });

  it("refuses --profile beside --user-data-dir with exit 2, setting no path", () => {
    const { app, io, calls } = fakeLaunch({ userDataSwitch: true, lockFree: true });

    expect(applyProfile(app, "bridge", io)).toBeUndefined();
    expect(calls).toEqual([
      "stderr error: --profile and --user-data-dir both name the launch's directory; give one",
      "exit 2",
    ]);
  });
});

describe("the profile's single-instance lock", () => {
  it("carries on where the lock is free", () => {
    const { app, io, calls } = fakeLaunch({ userDataSwitch: false, lockFree: true });

    expect(takeProfileLock(app, "bridge", io)).toBe(true);
    expect(calls).toEqual([]);
  });

  it("writes a line to stderr and exits 0 where another launch holds it", () => {
    const { app, io, calls } = fakeLaunch({ userDataSwitch: false, lockFree: false });

    expect(takeProfileLock(app, "bridge", io)).toBe(false);
    expect(calls).toEqual([
      "stderr hyperion: the profile bridge is running already; raising its window",
      "exit 0",
    ]);
  });
});

describe("the profile's window", () => {
  it("holds its title over the page's", () => {
    let title = "";
    let guard: ((event: { preventDefault(): void }) => void) | undefined;
    const window: TitledWindow = {
      setTitle: (text) => {
        title = text;
      },
      on: (_event, listener) => {
        guard = listener;
      },
    };
    let prevented = 0;

    holdTitle(window, "HYPERION — bridge");
    guard?.({
      preventDefault: () => {
        prevented += 1;
      },
    });

    expect([title, prevented]).toEqual(["HYPERION — bridge", 1]);
  });

  it.each([
    [true, ["restore", "show", "focus"]],
    [false, ["show", "focus"]],
  ])("raises it for a second launch, restored first if minimized (%s)", (minimized, expected) => {
    const calls: string[] = [];
    const window: RaisedWindow = {
      isMinimized: () => minimized,
      restore: () => {
        calls.push("restore");
      },
      show: () => {
        calls.push("show");
      },
      focus: () => {
        calls.push("focus");
      },
    };

    raiseWindow(window);

    expect(calls).toEqual(expected);
  });
});
