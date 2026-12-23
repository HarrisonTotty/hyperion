import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { changed, DOCK_WROTE, POPPED_OUT, SAVED } from "../fixtures/dockLayout";
import { LAYOUT_FILE_NAME, openProfileStore, type ProfileStoreIo } from "../profileStore";
import type { SavedWindowBounds } from "../windowBounds";
import { freezeAtQuit, layoutAnswerOf, LayoutStore, type QuitSignals } from "./layoutStore";
import type { LayoutContext } from "./parseSavedLayout";

/** The profile's directory, and its layout file there. */
const DIR = "/profiles/bridge";
const LAYOUT = `${DIR}/${LAYOUT_FILE_NAME}`;

/** A development build. */
const DEVELOPMENT = { developmentBuild: true } as const;

/** A main window's record. */
const BOUNDS: SavedWindowBounds = {
  normal: { x: 160, y: 106, width: 1600, height: 900 },
  maximized: false,
  fullScreen: false,
  displayId: 1,
};

/**
 * W01's store over a memory file system holding `file` as `layout.json`, and a layout store on it,
 * for a development build unless `context` says otherwise.
 */
function stores(
  file: unknown,
  context: LayoutContext = DEVELOPMENT,
): {
  readonly profile: ReturnType<typeof openProfileStore>;
  readonly layouts: LayoutStore;
  readonly onDisk: () => unknown;
  readonly logged: string[];
} {
  const files = new Map([[LAYOUT, JSON.stringify(file)]]);
  const io: ProfileStoreIo = {
    readText: (path) => files.get(path),
    writeText: (path, text) => {
      files.set(path, text);
    },
    rename: (from, to) => {
      const text = files.get(from);
      if (text !== undefined) {
        files.set(to, text);
        files.delete(from);
      }
    },
    remove: (path) => {
      files.delete(path);
    },
  };
  const logged: string[] = [];
  const log = (line: string): void => {
    logged.push(line);
  };
  const profile = openProfileStore(DIR, io, log, context);
  return {
    profile,
    layouts: new LayoutStore(profile, context, log),
    onDisk: () => {
      const text = files.get(LAYOUT);
      const value: unknown = text === undefined ? undefined : JSON.parse(text);
      return value;
    },
    logged,
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("the layout store", () => {
  it("keeps the bounds through a dock write", () => {
    const { profile, layouts, onDisk } = stores({ version: 1, mainWindow: BOUNDS });
    layouts.save(SAVED);
    profile.flushSync();

    expect(onDisk()).toEqual({
      version: 1,
      mainWindow: BOUNDS,
      dockview: DOCK_WROTE,
      hiddenPlaces: {},
      activePreset: "DEFAULT",
      locked: false,
      basePreset: "DEFAULT",
      previous: null,
    });
  });

  it("writes the lock with the dock's layout and answers it at the next launch", () => {
    const first = stores({ version: 1, mainWindow: BOUNDS });
    first.layouts.save({ ...SAVED, locked: true });
    first.profile.flushSync();
    const onDisk = first.onDisk();
    const relaunched = stores(onDisk);

    expect([
      typeof onDisk === "object" && onDisk !== null && "locked" in onDisk ? onDisk.locked : null,
      relaunched.layouts.load(),
    ]).toEqual([true, { kind: "saved", layout: { ...SAVED, locked: true } }]);
  });

  it("writes the base preset and the previous layout and answers both at the next launch", () => {
    // HELM applied over a custom layout based on DEFAULT (plan W06, W06.T3).
    const { previous: _none, ...behind } = { ...SAVED, activePreset: null };
    const applied = { ...SAVED, activePreset: "HELM", basePreset: "HELM", previous: behind };
    const first = stores({ version: 1, mainWindow: BOUNDS });
    first.layouts.save(applied);
    first.profile.flushSync();
    const relaunched = stores(first.onDisk());

    expect(relaunched.layouts.load()).toEqual({ kind: "saved", layout: applied });
  });

  it("keeps the dock's part through a bounds write", () => {
    const { profile, onDisk } = stores({ ...SAVED, mainWindow: null });
    profile.updateLayout({ mainWindow: BOUNDS });
    profile.flushSync();

    expect(onDisk()).toEqual({ ...SAVED, mainWindow: BOUNDS });
  });

  it("answers the layout last accepted", () => {
    const { layouts } = stores({ ...SAVED, mainWindow: null });
    const opened = layouts.load();
    const customised = { ...SAVED, activePreset: null };
    layouts.save(customised);

    expect([opened, layouts.load()]).toEqual([
      { kind: "saved", layout: SAVED },
      { kind: "saved", layout: customised },
    ]);
  });

  it("answers at ready from the file what a store made over it answers", () => {
    const locked = stores({ ...SAVED, locked: true, mainWindow: null });
    const none = stores({ version: 1, mainWindow: BOUNDS });

    expect([
      layoutAnswerOf(locked.profile.layout()),
      layoutAnswerOf(none.profile.layout()),
    ]).toEqual([locked.layouts.load(), { kind: "default" }]);
    expect(locked.layouts.load()).toEqual({ kind: "saved", layout: { ...SAVED, locked: true } });
  });

  it("keeps the last layout over a save it refuses, with a log line", () => {
    const { layouts, logged } = stores({ ...SAVED, mainWindow: null });
    const answer = layouts.save(changed(SAVED, ["dockview", "grid", "width"], 0));

    expect([answer, layouts.load(), logged]).toEqual([
      { kind: "refused", reason: "its grid's size is not finite and more than 0" },
      { kind: "saved", layout: SAVED },
      ["dock: a layout to save is refused: its grid's size is not finite and more than 0"],
    ]);
  });

  it("notes a refused dock part with its reason, and opens on the default", () => {
    const { layouts, logged } = stores({
      version: 1,
      mainWindow: null,
      dockview: { grid: { orientation: "HORIZONTAL" } },
    });

    expect([layouts.load(), logged]).toEqual([
      { kind: "default" },
      [
        "profile store: layout.json: its dock layout is refused, so the dock opens on its default: its grid's size is not finite and more than 0",
      ],
    ]);
  });

  it("writes a refused dock part back as none at the next write", () => {
    const { profile, onDisk } = stores({
      version: 1,
      mainWindow: null,
      dockview: { grid: { orientation: "HORIZONTAL" } },
    });
    profile.updateLayout({ mainWindow: BOUNDS });
    profile.flushSync();

    expect(onDisk()).toEqual({
      version: 1,
      mainWindow: BOUNDS,
      dockview: null,
      hiddenPlaces: null,
      activePreset: null,
      locked: false,
      basePreset: null,
      previous: null,
    });
  });

  it("notes each panel a built run drops from the file", () => {
    const { logged } = stores({ ...SAVED, mainWindow: null }, { developmentBuild: false });

    expect(logged).toEqual([
      'profile store: layout.json: its dock layout leaves out the panel "test-pattern", which this build doesn\'t hold',
      'profile store: layout.json: its dock layout leaves out the panel "list-test", which this build doesn\'t hold',
      'profile store: layout.json: its dock layout leaves out the panel "test-pattern:2", which this build doesn\'t hold',
    ]);
  });
});

/** The app and the main window as the freeze hears them, each event fired by the test. */
function quitSignals(): QuitSignals & {
  readonly quit: () => void;
  readonly closeMainWindow: () => void;
} {
  const listeners = new Map<string, () => void>();
  return {
    app: {
      once: (event, listener) => {
        listeners.set(event, listener);
      },
    },
    mainWindow: {
      once: (event, listener) => {
        listeners.set(event, listener);
      },
    },
    quit: () => {
      listeners.get("before-quit")?.();
    },
    closeMainWindow: () => {
      listeners.get("close")?.();
    },
  };
}

describe("the layout store's freeze at the quit (plan W03, W03.T6)", () => {
  /** The layout with its popouts, then the one Dockview leaves once they dock back. */
  const WITH_POPOUTS = { ...SAVED, dockview: POPPED_OUT, activePreset: null };

  it("takes no save after the quit begins", () => {
    const { layouts, onDisk } = stores({ version: 1, mainWindow: BOUNDS });
    const signals = quitSignals();
    freezeAtQuit(layouts, signals);
    layouts.save(WITH_POPOUTS);
    signals.quit();
    // The popouts docked back, and the page's pagehide save after it.
    const answer = layouts.save(SAVED);

    expect([answer, onDisk()]).toMatchObject([
      { kind: "frozen" },
      { dockview: { popoutGroups: [{}, {}] } },
    ]);
  });

  it("takes no save once the main window is closing", () => {
    const { layouts, onDisk } = stores({ version: 1, mainWindow: BOUNDS });
    const signals = quitSignals();
    freezeAtQuit(layouts, signals);
    layouts.save(WITH_POPOUTS);
    signals.closeMainWindow();
    const answer = layouts.save(SAVED);

    expect([answer, onDisk()]).toMatchObject([
      { kind: "frozen" },
      { dockview: { popoutGroups: [{}, {}] } },
    ]);
  });

  it("tells the first save it lets go, once", () => {
    const { layouts, logged } = stores({ ...SAVED, mainWindow: BOUNDS });
    layouts.freeze();
    layouts.save(SAVED);
    layouts.save(SAVED);

    expect(logged).toEqual([
      "dock: a layout saved after the quit began is let go: the one before it stays",
    ]);
  });
});
