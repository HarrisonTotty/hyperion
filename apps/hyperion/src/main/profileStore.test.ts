import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createProfileStore,
  DEFAULT_LAYOUT_FILE,
  type LayoutFile,
  type LayoutFileRead,
  NODE_PROFILE_STORE_IO,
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
    notes: read.notes,
  };
}

/** W02's layout file with its dock part optional: left out of the layout where it is refused. */
interface OptionalDockLayout extends LayoutFile {
  readonly dock?: string;
}

/** Reads {@link OptionalDockLayout}: W01's members, and the dock part only where it is a string. */
function parseOptionalDockLayout(value: unknown): LayoutFileRead<OptionalDockLayout> {
  const read = parseLayoutFile(value);
  if (read.kind === "refused") {
    return read;
  }
  const dock = typeof value === "object" && value !== null && "dock" in value ? value.dock : null;
  return {
    kind: "layout",
    layout: typeof dock === "string" ? { ...read.layout, dock } : read.layout,
    notes: read.notes,
  };
}

/** An in-memory file system that records each write, rename and removal, in order. */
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
    remove: (path) => {
      done.push(`remove ${path}`);
      held.delete(path);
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

  it("logs a write that fails, removes its temporary file and carries on", () => {
    const lines: string[] = [];
    const { io, done } = fakeIo();
    const store = openProfileStore(
      DIR,
      {
        ...io,
        rename: () => {
          throw new Error("EACCES: permission denied");
        },
      },
      (line) => lines.push(line),
    );

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();

    expect([store.layout().mainWindow, done, lines]).toEqual([
      BOUNDS,
      [`write ${LAYOUT}.tmp`, `remove ${LAYOUT}.tmp`],
      ["profile store: layout.json could not be written: Error: EACCES: permission denied"],
    ]);
  });

  it("logs a malformed main window's record in a file that reads, one line, and opens without it", () => {
    const { normal: _dropped, ...broken } = BOUNDS;
    const lines: string[] = [];
    const store = openProfileStore(
      DIR,
      fakeIo({ [LAYOUT]: JSON.stringify({ version: 1, mainWindow: broken }) }).io,
      (line) => lines.push(line),
    );

    expect([store.layout(), lines]).toEqual([
      DEFAULT_LAYOUT_FILE,
      [
        "profile store: layout.json: its mainWindow record is malformed, so the window opens at its default box",
      ],
    ]);
  });

  it("keeps a newer build's members it doesn't know and writes them back after its own", () => {
    const newer = {
      locked: true,
      version: 1,
      dockview: { grid: { orientation: "HORIZONTAL" } },
      mainWindow: null,
    };
    const { io, files } = fakeIo({ [LAYOUT]: JSON.stringify(newer) });
    const store = openProfileStore(DIR, io, () => {});

    store.updateLayout({ mainWindow: BOUNDS });
    vi.advanceTimersByTime(WRITE_DEBOUNCE_MS);
    const written = jsonOf(files, LAYOUT);

    expect(store.layout()).toEqual({ version: 1, mainWindow: BOUNDS });
    expect(written).toEqual({ ...newer, mainWindow: BOUNDS });
    expect(Object.keys(written ?? {})).toEqual(["version", "mainWindow", "locked", "dockview"]);
  });

  it("refuses to write what JSON can't hold to a file, keeping it as it was", () => {
    const lines: string[] = [];
    const { io, done } = fakeIo({ [SETTINGS]: '{"interfaceScale": 110}' });
    const store = openProfileStore(DIR, io, (line) => lines.push(line));

    for (const nothing of [undefined, () => 110, Symbol("scale")]) {
      store.write("settings.json", nothing);
    }
    store.flushSync();

    expect([store.read("settings.json"), done, lines.length]).toEqual([
      { interfaceScale: 110 },
      [],
      3,
    ]);
    expect(lines[0]).toBe(
      "profile store: settings.json was given nothing JSON can hold, so it is kept as it was",
    );
  });

  it("writes a member the layout gains after the read over the file's own value", () => {
    const { io, files } = fakeIo({
      [LAYOUT]: JSON.stringify({ version: 1, mainWindow: null, dock: 7 }),
    });
    const store = createProfileStore<OptionalDockLayout>(DIR, io, () => {}, {
      defaults: DEFAULT_LAYOUT_FILE,
      parse: parseOptionalDockLayout,
    });

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();
    const kept = jsonOf(files, LAYOUT);
    store.updateLayout({ dock: "two groups" });
    store.flushSync();

    expect([kept, jsonOf(files, LAYOUT)]).toEqual([
      { version: 1, mainWindow: BOUNDS, dock: 7 },
      { version: 1, mainWindow: BOUNDS, dock: "two groups" },
    ]);
  });

  it("removes the temporary file when its write fails part-way", () => {
    const lines: string[] = [];
    const { io, files, done } = fakeIo();
    const store = openProfileStore(
      DIR,
      {
        ...io,
        writeText: (path, text) => {
          io.writeText(path, text.slice(0, 10));
          throw new Error("ENOSPC: no space left on device");
        },
      },
      (line) => lines.push(line),
    );

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();

    expect([done, files.has(`${LAYOUT}.tmp`), lines.length]).toEqual([
      [`write ${LAYOUT}.tmp`, `remove ${LAYOUT}.tmp`],
      false,
      1,
    ]);
  });

  it("writes the other pending files when a failed write's temporary file can't be removed", () => {
    const lines: string[] = [];
    const { io, files } = fakeIo();
    const store = openProfileStore(
      DIR,
      {
        ...io,
        rename: (from, to) => {
          if (to === LAYOUT) {
            throw new Error("EACCES: permission denied");
          }
          io.rename(from, to);
        },
        remove: () => {
          throw new Error("EBUSY: resource busy");
        },
      },
      (line) => lines.push(line),
    );

    store.updateLayout({ mainWindow: BOUNDS });
    store.write("settings.json", { interfaceScale: 125 });

    expect(() => {
      store.flushSync();
    }).not.toThrow();
    expect([jsonOf(files, SETTINGS), lines]).toEqual([
      { interfaceScale: 125 },
      ["profile store: layout.json could not be written: Error: EACCES: permission denied"],
    ]);
  });
});

describe("the store on the disk", () => {
  let dir = "";

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "hyperion-profile-store-"));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it("writes a file whole and leaves no temporary file beside it", () => {
    const store = openProfileStore(dir, NODE_PROFILE_STORE_IO, () => {});

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();

    expect(JSON.parse(readFileSync(join(dir, "layout.json"), "utf8"))).toEqual({
      version: 1,
      mainWindow: BOUNDS,
    });
    expect(readdirSync(dir)).toEqual(["layout.json"]);
  });

  it("removes the temporary file when the rename fails", () => {
    // A directory where the file should be: the rename over it fails.
    mkdirSync(join(dir, "layout.json"));
    const lines: string[] = [];
    const store = openProfileStore(dir, NODE_PROFILE_STORE_IO, (line) => lines.push(line));

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();

    expect(readdirSync(dir)).toEqual(["layout.json"]);
    // Its read at the store's opening, and its write.
    expect(lines).toEqual([
      expect.stringContaining("profile store: layout.json could not be read"),
      expect.stringContaining("profile store: layout.json could not be written"),
    ]);
  });
});

describe("layout.json's reading", () => {
  it("notes a malformed main window's record and leaves out the members it doesn't know", () => {
    expect(parseLayoutFile({ version: 1, mainWindow: { normal: "x" }, dock: {} })).toEqual({
      kind: "layout",
      layout: { version: 1, mainWindow: null },
      notes: ["its mainWindow record is malformed, so the window opens at its default box"],
    });
  });

  it("notes nothing for a main window with no record yet", () => {
    for (const value of [{ version: 1, mainWindow: null }, { version: 1 }]) {
      expect(parseLayoutFile(value)).toEqual({
        kind: "layout",
        layout: { version: 1, mainWindow: null },
        notes: [],
      });
    }
  });

  it("refuses anything but an object of version 1", () => {
    for (const value of [null, [], "layout", { mainWindow: null }, { version: "1" }]) {
      expect(parseLayoutFile(value)).toMatchObject({ kind: "refused" });
    }
  });
});
