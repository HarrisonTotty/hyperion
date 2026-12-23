import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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
const PRESETS = join(DIR, "presets.json");

/** A development build, whose dock may hold the development panels. */
const CONTEXT = { developmentBuild: true } as const;

/** An empty dock's layout, which a built run with no panel saves. */
const EMPTY_DOCK = {
  grid: {
    root: { type: "branch", data: [], size: 1000 },
    width: 1000,
    height: 1000,
    orientation: "HORIZONTAL",
  },
  panels: {},
} as const;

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
  const read = parseLayoutFile(value, CONTEXT);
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
  const read = parseLayoutFile(value, CONTEXT);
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
    const store = openProfileStore(DIR, fakeIo().io, (line) => lines.push(line), CONTEXT);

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
      const store = openProfileStore(DIR, io, (line) => lines.push(line), CONTEXT);
      vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

      expect([store.layout(), lines.length, files.get(LAYOUT), done]).toEqual([
        DEFAULT_LAYOUT_FILE,
        1,
        broken,
        [],
      ]);
      store.updateLayout({ mainWindow: BOUNDS });
      store.flushSync();

      expect(jsonOf(files, LAYOUT)).toEqual({ ...DEFAULT_LAYOUT_FILE, mainWindow: BOUNDS });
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
      CONTEXT,
    );
    vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

    expect([store.layout(), lines.length, done]).toEqual([DEFAULT_LAYOUT_FILE, 1, []]);
  });

  it("reads the lock beside the dock's layout", () => {
    const store = openProfileStore(
      DIR,
      fakeIo({ [LAYOUT]: JSON.stringify({ version: 1, dockview: EMPTY_DOCK, locked: true }) }).io,
      () => {},
      CONTEXT,
    );

    expect(store.layout().locked).toBe(true);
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

    expect(jsonOf(files, LAYOUT)).toEqual({
      ...DEFAULT_LAYOUT_FILE,
      mainWindow: BOUNDS,
      dock: "two groups",
    });
  });

  it("writes the whole file once a debounce, through a temporary file renamed over the old", () => {
    const { io, files, done } = fakeIo({ [LAYOUT]: JSON.stringify(DEFAULT_LAYOUT_FILE) });
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);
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
      { ...DEFAULT_LAYOUT_FILE, mainWindow: moved },
      false,
    ]);
  });

  it("flushes a pending write at quit", () => {
    const { io, files, done } = fakeIo();
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    store.updateLayout({ mainWindow: BOUNDS });
    store.write("settings.json", { interfaceScale: 125 });
    store.flushSync();
    const flushed = done.length;
    vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

    expect([jsonOf(files, LAYOUT), jsonOf(files, SETTINGS)]).toEqual([
      { ...DEFAULT_LAYOUT_FILE, mainWindow: BOUNDS },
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
      CONTEXT,
    );
    const broken = openProfileStore(
      DIR,
      fakeIo({ [SETTINGS]: "{" }).io,
      (line) => lines.push(line),
      CONTEXT,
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
      CONTEXT,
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
      fakeIo({ [LAYOUT]: JSON.stringify({ version: 1, mainWindow: broken, dockview: EMPTY_DOCK }) })
        .io,
      (line) => lines.push(line),
      CONTEXT,
    );

    expect([store.layout(), lines]).toEqual([
      { ...DEFAULT_LAYOUT_FILE, dockview: EMPTY_DOCK, hiddenPlaces: {} },
      [
        "profile store: layout.json: its mainWindow record is malformed, so the window opens at its default box",
      ],
    ]);
  });

  it("keeps a newer build's members it doesn't know and writes them back after its own", () => {
    const newer = {
      stations: ["HELM"],
      version: 1,
      popoutBoxes: { a: { x: 0 } },
      mainWindow: null,
    };
    const { io, files } = fakeIo({ [LAYOUT]: JSON.stringify(newer) });
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    store.updateLayout({ mainWindow: BOUNDS });
    vi.advanceTimersByTime(WRITE_DEBOUNCE_MS);
    const written = jsonOf(files, LAYOUT);

    expect(store.layout()).toEqual({ ...DEFAULT_LAYOUT_FILE, mainWindow: BOUNDS });
    expect(written).toEqual({ ...DEFAULT_LAYOUT_FILE, ...newer, mainWindow: BOUNDS });
    expect(Object.keys(written ?? {})).toEqual([
      "version",
      "mainWindow",
      "dockview",
      "hiddenPlaces",
      "activePreset",
      "locked",
      "basePreset",
      "previous",
      "stations",
      "popoutBoxes",
    ]);
  });

  it("refuses to write what JSON can't hold to a file, keeping it as it was", () => {
    const lines: string[] = [];
    const { io, done } = fakeIo({ [SETTINGS]: '{"interfaceScale": 110}' });
    const store = openProfileStore(DIR, io, (line) => lines.push(line), CONTEXT);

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

  it("refuses a BigInt and a cycle as it refuses what JSON can't hold", () => {
    const lines: string[] = [];
    const { io, done } = fakeIo({ [SETTINGS]: '{"interfaceScale": 110}' });
    const store = openProfileStore(DIR, io, (line) => lines.push(line), CONTEXT);
    const cycle: Record<string, unknown> = { interfaceScale: 125 };
    cycle["self"] = cycle;

    for (const nothing of [110n, { interfaceScale: 125n }, cycle]) {
      store.write("settings.json", nothing);
    }
    store.flushSync();

    expect([store.read("settings.json"), done, lines.length]).toEqual([
      { interfaceScale: 110 },
      [],
      3,
    ]);
  });

  it("lets a value's own failure to give its JSON throw, as the bug it is", () => {
    const store = openProfileStore(DIR, fakeIo().io, () => {}, CONTEXT);
    const failing = {
      toJSON: () => {
        throw new RangeError("a broken toJSON");
      },
    };

    expect(() => {
      store.write("settings.json", failing);
    }).toThrow("a broken toJSON");
  });

  it("reads back a written value as the file holds it", () => {
    const { io, files } = fakeIo();
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);
    store.write("settings.json", {
      interfaceScale: 125,
      onChange: () => 125,
      left: undefined,
      at: new Date("2026-12-09T12:00:00Z"),
    });
    store.flushSync();

    expect([store.read("settings.json"), jsonOf(files, SETTINGS)]).toEqual([
      { interfaceScale: 125, at: "2026-12-09T12:00:00.000Z" },
      { interfaceScale: 125, at: "2026-12-09T12:00:00.000Z" },
    ]);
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
      { ...DEFAULT_LAYOUT_FILE, mainWindow: BOUNDS, dock: 7 },
      { ...DEFAULT_LAYOUT_FILE, mainWindow: BOUNDS, dock: "two groups" },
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
      CONTEXT,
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
      CONTEXT,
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

describe("writing at once and keeping a file aside (plan W06, W06.T2)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("writes a file at once, answering written, and drops its write still waiting", () => {
    const { io, files, done } = fakeIo();
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    store.write("presets.json", { version: 1, presets: ["stale"] });
    const answer = store.writeNow("presets.json", { version: 1, presets: [] });
    vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

    expect([answer, jsonOf(files, PRESETS), store.read("presets.json"), done]).toEqual([
      { kind: "written" },
      { version: 1, presets: [] },
      { version: 1, presets: [] },
      [`write ${PRESETS}.tmp`, `rename ${PRESETS}.tmp ${PRESETS}`],
    ]);
  });

  it("answers failed when a write now cannot be made", () => {
    const lines: string[] = [];
    const { io } = fakeIo({ [PRESETS]: '{"version": 1, "presets": []}' });
    const store = openProfileStore(
      DIR,
      {
        ...io,
        rename: () => {
          throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" });
        },
      },
      (line) => lines.push(line),
      CONTEXT,
    );

    const answer = store.writeNow("presets.json", { version: 1, presets: ["new"] });

    expect([answer, store.read("presets.json"), lines.length]).toEqual([
      { kind: "failed", reason: "presets.json could not be written: access denied" },
      { version: 1, presets: [] },
      1,
    ]);
  });

  it("answers failed for a value JSON can't hold, keeping the file as it was", () => {
    const { io, done } = fakeIo({ [PRESETS]: '{"version": 1, "presets": []}' });
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    expect([store.writeNow("presets.json", undefined), done]).toEqual([
      { kind: "failed", reason: "presets.json was given nothing JSON can hold" },
      [],
    ]);
  });

  it("keeps a refused file aside as .invalid, over an older one", () => {
    const lines: string[] = [];
    const { io, files } = fakeIo({
      [PRESETS]: '{"version": 2, "presets": []}',
      [`${PRESETS}.invalid`]: "an older one",
    });
    const store = openProfileStore(DIR, io, (line) => lines.push(line), CONTEXT);

    store.keepAside("presets.json");

    expect([
      files.get(PRESETS),
      files.get(`${PRESETS}.invalid`),
      store.read("presets.json"),
    ]).toEqual([undefined, '{"version": 2, "presets": []}', undefined]);
    expect(lines).toEqual(["profile store: presets.json is kept aside as presets.json.invalid"]);
  });

  it("keeps a file that isn't JSON aside too", () => {
    const { io, files } = fakeIo({ [PRESETS]: "{" });
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    store.keepAside("presets.json");

    expect([files.has(PRESETS), files.get(`${PRESETS}.invalid`)]).toEqual([false, "{"]);
  });

  it("leaves a missing file alone when asked to keep it aside", () => {
    const lines: string[] = [];
    const { io, done } = fakeIo();
    const store = openProfileStore(DIR, io, (line) => lines.push(line), CONTEXT);

    store.keepAside("presets.json");

    expect([done, lines]).toEqual([[], []]);
  });

  it("never writes over a file it couldn't keep aside", () => {
    const lines: string[] = [];
    const { io, files } = fakeIo({ [PRESETS]: '{"version": 2, "presets": ["newer"]}' });
    const store = openProfileStore(
      DIR,
      {
        ...io,
        rename: (from, to) => {
          if (from === PRESETS) {
            throw new Error("EBUSY: resource busy");
          }
          io.rename(from, to);
        },
      },
      (line) => lines.push(line),
      CONTEXT,
    );

    store.keepAside("presets.json");
    const now = store.writeNow("presets.json", { version: 1, presets: [] });
    store.write("presets.json", { version: 1, presets: [] });
    store.flushSync();

    expect([now, files.get(PRESETS), files.has(`${PRESETS}.tmp`)]).toEqual([
      {
        kind: "failed",
        reason: "presets.json could not be kept aside, so it is not written over",
      },
      '{"version": 2, "presets": ["newer"]}',
      false,
    ]);
    expect(lines.slice(1)).toEqual([
      "profile store: presets.json could not be kept aside, so it is not written over",
      "profile store: presets.json could not be kept aside, so it is not written over",
    ]);
  });

  it("drops a write still waiting when it keeps a file aside", () => {
    const { io, files } = fakeIo({ [PRESETS]: '{"version": 2}' });
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    store.write("presets.json", { version: 1, presets: [] });
    store.keepAside("presets.json");
    vi.advanceTimersByTime(10 * WRITE_DEBOUNCE_MS);

    expect([files.has(PRESETS), files.get(`${PRESETS}.invalid`)]).toEqual([
      false,
      '{"version": 2}',
    ]);
  });

  it("keeps aside a file a write made after the store opened on none", () => {
    const { io, files } = fakeIo();
    const store = openProfileStore(DIR, io, () => {}, CONTEXT);

    store.write("presets.json", { version: 1, presets: [] });
    store.flushSync();
    store.keepAside("presets.json");

    expect([files.has(PRESETS), files.has(`${PRESETS}.invalid`)]).toEqual([false, true]);
  });

  it("logs a file that can't be kept aside, and leaves it as it was", () => {
    const lines: string[] = [];
    const { io } = fakeIo({ [PRESETS]: "[]" });
    const store = openProfileStore(
      DIR,
      {
        ...io,
        rename: () => {
          throw new Error("EBUSY: resource busy");
        },
      },
      (line) => lines.push(line),
      CONTEXT,
    );

    store.keepAside("presets.json");

    expect([store.read("presets.json"), lines]).toEqual([
      [],
      ["profile store: presets.json could not be kept aside: Error: EBUSY: resource busy"],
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
    const store = openProfileStore(dir, NODE_PROFILE_STORE_IO, () => {}, CONTEXT);

    store.updateLayout({ mainWindow: BOUNDS });
    store.flushSync();

    expect(JSON.parse(readFileSync(join(dir, "layout.json"), "utf8"))).toEqual({
      ...DEFAULT_LAYOUT_FILE,
      mainWindow: BOUNDS,
    });
    expect(readdirSync(dir)).toEqual(["layout.json"]);
  });

  it("keeps a file aside on the disk, over an older one", () => {
    writeFileSync(join(dir, "presets.json"), '{"version": 2}');
    writeFileSync(join(dir, "presets.json.invalid"), "an older one");
    const store = openProfileStore(dir, NODE_PROFILE_STORE_IO, () => {}, CONTEXT);

    store.keepAside("presets.json");

    expect(readdirSync(dir)).toEqual(["presets.json.invalid"]);
    expect(readFileSync(join(dir, "presets.json.invalid"), "utf8")).toBe('{"version": 2}');
  });

  it("removes the temporary file when the rename fails", () => {
    // A directory where the file should be: the rename over it fails.
    mkdirSync(join(dir, "layout.json"));
    const lines: string[] = [];
    const store = openProfileStore(dir, NODE_PROFILE_STORE_IO, (line) => lines.push(line), CONTEXT);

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
    expect(
      parseLayoutFile(
        { version: 1, mainWindow: { normal: "x" }, dockview: EMPTY_DOCK, dock: {} },
        CONTEXT,
      ),
    ).toEqual({
      kind: "layout",
      layout: { ...DEFAULT_LAYOUT_FILE, dockview: EMPTY_DOCK, hiddenPlaces: {} },
      notes: ["its mainWindow record is malformed, so the window opens at its default box"],
    });
  });

  it("notes nothing for a main window with no record yet", () => {
    for (const value of [
      { version: 1, mainWindow: null, dockview: EMPTY_DOCK },
      { version: 1, dockview: EMPTY_DOCK },
    ]) {
      expect(parseLayoutFile(value, CONTEXT)).toEqual({
        kind: "layout",
        layout: { ...DEFAULT_LAYOUT_FILE, dockview: EMPTY_DOCK, hiddenPlaces: {} },
        notes: [],
      });
    }
  });

  it("refuses anything but an object of version 1", () => {
    for (const value of [null, [], "layout", { mainWindow: null }, { version: "1" }]) {
      expect(parseLayoutFile(value, CONTEXT)).toMatchObject({ kind: "refused" });
    }
  });
});
