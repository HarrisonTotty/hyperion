import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createProfileStore,
  DEFAULT_LAYOUT_FILE,
  type LayoutFile,
  type LayoutFileRead,
  openProfileStore,
  parseLayoutFile,
  type ProfileStoreIo,
  WRITE_DEBOUNCE_MS,
} from "./profileStore";
import type { SavedWindowBounds } from "./windowBounds";

/** The profile's directory. */
const DIR = join("/home", "pilot", ".config", "hyperion", "profiles", "bridge");
const LAYOUT = join(DIR, "layout.json");
const SETTINGS = join(DIR, "settings.json");

/** A main window's record. */
const BOUNDS: SavedWindowBounds = {
  normal: { x: 160, y: 106, width: 1600, height: 900 },
  maximized: false,
  fullScreen: false,
  displayId: 1,
};

/** W02's layout file, with a stand-in for the dock's members beside the main window's. */
interface DockedLayout extends LayoutFile {
  readonly dock: string | null;
}

/** Reads {@link DockedLayout}: W01's members, and the stand-in where it is a string. */
function parseDockedLayout(value: unknown): LayoutFileRead<DockedLayout> {
  const read = parseLayoutFile(value);
  if (read.kind === "refused") {
    return read;
  }
  const dock = typeof value === "object" && value !== null && "dock" in value ? value.dock : null;
  return {
    kind: "layout",
    layout: { ...read.layout, dock: typeof dock === "string" ? dock : null },
  };
}

/** An in-memory file system that records each write and rename, in order. */
function fakeIo(files: Readonly<Record<string, string>> = {}): {
  readonly io: ProfileStoreIo;
  readonly files: Map<string, string>;
  readonly done: string[];
} {
  const held = new Map(Object.entries(files));
  const done: string[] = [];
  const io: ProfileStoreIo = {
    readText: (path) => held.get(path),
    writeText: (path, text) => {
      done.push(`write ${path}`);
      held.set(path, text);
    },
    rename: (from, to) => {
      done.push(`rename ${from} ${to}`);
      const text = held.get(from);
      if (text === undefined) {
        throw new Error(`no file ${from}`);
      }
      held.delete(from);
      held.set(to, text);
    },
  };
  return { io, files: held, done };
}

/** The JSON a file holds, or `undefined` where it holds none. */
function jsonOf(files: Map<string, string>, path: string): unknown {
  const text = files.get(path);
  return text === undefined ? undefined : JSON.parse(text);
}

describe("the profile's store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads a missing file as none", () => {
    const lines: string[] = [];
    const store = openProfileStore(DIR, fakeIo().io, (line) => lines.push(line));

    expect([store.layout(), store.read("settings.json"), lines]).toEqual([
      DEFAULT_LAYOUT_FILE,
      undefined,
      [],
    ]);
  });

  it("reads an unparsable file or another version as the defaults, logs it and keeps it until a write", () => {
    for (const broken of ['{"version": 1, "mainWindow": ', '{"version": 2, "mainWindow": null}']) {
      const { io, files, done } = fakeIo({ [LAYOUT]: broken });
      const lines: string[] = [];
      const store = openProfileStore(DIR, io, (line) => lines.push(line));
      vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

      expect([store.layout(), lines.length, files.get(LAYOUT), done]).toEqual([
        DEFAULT_LAYOUT_FILE,
        1,
        broken,
        [],
      ]);
      store.updateLayout({ mainWindow: BOUNDS });
      store.flushSync();

      expect(jsonOf(files, LAYOUT)).toEqual({ version: 1, mainWindow: BOUNDS });
    }
  });

  it("reads a file that fails to read as the defaults, with a log line, writing nothing", () => {
    const lines: string[] = [];
    const { io, done } = fakeIo();
    const store = openProfileStore(
      DIR,
      {
        ...io,
        readText: (path) => {
          if (path === LAYOUT) {
            throw new Error("EACCES: permission denied");
          }
          return io.readText(path);
        },
      },
      (line) => lines.push(line),
    );
    vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

    expect([store.layout(), lines.length, done]).toEqual([DEFAULT_LAYOUT_FILE, 1, []]);
  });

  it("keeps the dock's part when the bounds are written", () => {
    const { io, files } = fakeIo({
      [LAYOUT]: JSON.stringify({ version: 1, mainWindow: null, dock: "two groups" }),
    });
    const store = createProfileStore(DIR, io, () => {}, {
      defaults: { ...DEFAULT_LAYOUT_FILE, dock: null },
      parse: parseDockedLayout,
    });

    store.updateLayout({ mainWindow: BOUNDS });
    vi.advanceTimersByTime(WRITE_DEBOUNCE_MS);

    expect(jsonOf(files, LAYOUT)).toEqual({ version: 1, mainWindow: BOUNDS, dock: "two groups" });
  });

  it("writes the whole file once a debounce, through a temporary file renamed over the old", () => {
    const { io, files, done } = fakeIo({ [LAYOUT]: JSON.stringify(DEFAULT_LAYOUT_FILE) });
    const store = openProfileStore(DIR, io, () => {});
    const moved = { ...BOUNDS, normal: { ...BOUNDS.normal, x: 400 } };

    store.updateLayout({ mainWindow: BOUNDS });
    vi.advanceTimersByTime(WRITE_DEBOUNCE_MS - 1);
    store.updateLayout({ mainWindow: moved });
    vi.advanceTimersByTime(WRITE_DEBOUNCE_MS - 1);
    const early = [...done];
    vi.advanceTimersByTime(1);

    expect(early).toEqual([]);
    expect(done).toEqual([`write ${LAYOUT}.tmp`, `rename ${LAYOUT}.tmp ${LAYOUT}`]);
    expect([jsonOf(files, LAYOUT), files.has(`${LAYOUT}.tmp`)]).toEqual([
      { version: 1, mainWindow: moved },
      false,
    ]);
  });

  it("flushes a pending write at quit", () => {
    const { io, files, done } = fakeIo();
    const store = openProfileStore(DIR, io, () => {});

    store.updateLayout({ mainWindow: BOUNDS });
    store.write("settings.json", { interfaceScale: 125 });
    store.flushSync();
    const flushed = done.length;
    vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

    expect([jsonOf(files, LAYOUT), jsonOf(files, SETTINGS)]).toEqual([
      { version: 1, mainWindow: BOUNDS },
      { interfaceScale: 125 },
    ]);
    expect([flushed, done.length]).toEqual([4, 4]);
  });

  it("reads the profile's other files once, and an unparsable one as none with a log line", () => {
    const lines: string[] = [];
    const good = openProfileStore(
      DIR,
      fakeIo({ [SETTINGS]: '{"interfaceScale": 110}' }).io,
      () => {},
    );
    const broken = openProfileStore(DIR, fakeIo({ [SETTINGS]: "{" }).io, (line) =>
      lines.push(line),
    );

    expect([good.read("settings.json"), broken.read("settings.json"), lines.length]).toEqual([
      { interfaceScale: 110 },
      undefined,
      1,
    ]);
  });

  it("logs a write that fails, and carries on", () => {
    const lines: string[] = [];
    const { io } = fakeIo();
    const store = openProfileStore(
      DIR,
      {
        ...io,
        writeText: () => {
          throw new Error("EACCES: permission denied");
        },
      },
      (line) => lines.push(line),
    );

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();

    expect([store.layout().mainWindow, lines]).toEqual([
      BOUNDS,
      ["profile store: layout.json could not be written: Error: EACCES: permission denied"],
    ]);
  });
});

describe("layout.json's reading", () => {
  it("drops a malformed main window's record and the members it doesn't know", () => {
    expect(parseLayoutFile({ version: 1, mainWindow: { normal: "x" }, dock: {} })).toEqual({
      kind: "layout",
      layout: { version: 1, mainWindow: null },
    });
  });

  it("refuses anything but an object of version 1", () => {
    for (const value of [null, [], "layout", { mainWindow: null }, { version: "1" }]) {
      expect(parseLayoutFile(value)).toMatchObject({ kind: "refused" });
    }
  });
});
