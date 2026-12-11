/**
 * The profile's store (plan W01, Design note 6): `layout.json`, which holds the main window's
 * bounds and to which W02 adds the dock's members, and the profile's other files, in its
 * `userData`.
 *
 * @remarks
 * Each file is read once, when the store opens at `ready`. A missing file gives the defaults; one
 * that fails to read or parse, or has another version, gives them with a log line, never a crash,
 * and stays on disk until a value is written. `layout.json` has one writer, this store, which keeps
 * the one in-memory copy: every part writes its own members through `updateLayout`, so no part
 * wipes another's (the coordinator's ruling, 2026-12-08), and the members its parser doesn't know,
 * a newer build's, are kept as they were read and written back after its own. What the parser
 * takes as none or drops, it notes, and the store logs each note. Each file is written whole,
 * debounced 500 ms, to a temporary file beside it, synced, and renamed over it, as `stills.ts`'
 * writer does, and flushed synchronously at `will-quit`. W06 adds two operations on the profile's
 * other files: `writeNow`, written at once with its outcome, for a save that shows it; and
 * `keepAside`, which renames a file its reader refuses to `<file>.invalid`. A file the store couldn't
 * keep aside is never written over, so that no write loses what a newer client wrote. The files
 * are the client's own, not server data, so they are read with `JSON.parse`.
 */

import {
  closeSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import type { DockviewLayoutJson, PanelPlace, PresetsWrite, PreviousLayout } from "../preload/api";
import { describeLeftOut, type LayoutContext, parseSavedLayout } from "./dock/parseSavedLayout";
import { parseSavedWindowBounds, type SavedWindowBounds } from "./windowBounds";

/** `layout.json`'s name in the profile's directory. */
export const LAYOUT_FILE_NAME = "layout.json";

/** Every file the store writes, by its name in the profile's directory. */
type StoreFile = typeof LAYOUT_FILE_NAME | ProfileFile;

/** How long a file waits after its last change before it is written, ms. */
export const WRITE_DEBOUNCE_MS = 500;

/** What every version of `layout.json` holds: its version. */
export interface LayoutBase {
  readonly version: 1;
}

/**
 * `layout.json`: the main window's bounds (W01), and the dock's members, `SavedLayout`'s, beside
 * them (plan W02, W02.T8.a); W04 and W06 add theirs.
 *
 * @remarks
 * Each of the dock's members is `null` where the file has none or its dock part is refused, never
 * left out, so that the store doesn't keep a refused part as a newer build's member: the dock then
 * opens on its default, and the next write replaces it.
 */
export interface LayoutFile extends LayoutBase {
  /** The main window's record, or `null` before the first is taken. */
  readonly mainWindow: SavedWindowBounds | null;
  /** The dock's kept Dockview layout, or `null` for none, the dock opening on its default. */
  readonly dockview: DockviewLayoutJson | null;
  /** Where each hidden first copy stood, by its panel's ID, or `null` beside no layout. */
  readonly hiddenPlaces: Readonly<Record<string, PanelPlace>> | null;
  /** The preset last applied, or `null` for `CUSTOM` or beside no layout. */
  readonly activePreset: string | null;
  /** Lock View (plan W04, Design note 12), `false` where the file has none or no dock layout. */
  readonly locked: boolean;
  /** The base preset (plan W06, Design note 8), or `null` for none or beside no layout. */
  readonly basePreset: string | null;
  /** The previous layout (plan W06, Design note 7), or `null` for none or beside no layout. */
  readonly previous: PreviousLayout | null;
}

/** `layout.json` where there is none, or none that reads. */
export const DEFAULT_LAYOUT_FILE: LayoutFile = {
  version: 1,
  mainWindow: null,
  dockview: null,
  hiddenPlaces: null,
  activePreset: null,
  locked: false,
  basePreset: null,
  previous: null,
};

/**
 * The profile's other files: W03's settings and W06's presets. `layout.json` is reached through
 * `layout` and `updateLayout` alone, so no other operation of the store can name it.
 */
export type ProfileFile = "settings.json" | "presets.json";

/** The profile's files other than `layout.json`, each read when the store opens. */
const PROFILE_FILES: ReadonlyArray<ProfileFile> = ["settings.json", "presets.json"];

/** The name a file is kept aside under (plan W06, Design note 1), over an older one. */
export function keptAsideName(file: ProfileFile): string {
  return `${file}.invalid`;
}

/**
 * A `layout.json` read: the file, with a note of each part the parser took as none or dropped, which
 * the store logs one line each; or why the whole file is taken as the defaults.
 *
 * @remarks
 * W02's parser adds its notes there: a refused dock part, and each panel it drops (its Design note
 * 11).
 */
export type LayoutFileRead<L extends LayoutBase = LayoutFile> =
  | { readonly kind: "layout"; readonly layout: L; readonly notes: ReadonlyArray<string> }
  | { readonly kind: "refused"; readonly reason: string };

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The dock's members where the file has none or its dock part is refused. */
const NO_DOCK = {
  dockview: null,
  hiddenPlaces: null,
  activePreset: null,
  locked: false,
  basePreset: null,
  previous: null,
} as const;

/** The dock's members of `layout.json`. */
type DockMembers = Pick<
  LayoutFile,
  "dockview" | "hiddenPlaces" | "activePreset" | "locked" | "basePreset" | "previous"
>;

/**
 * The dock's members of `layout.json`'s parsed text (plan W02, Design note 11), with a note of a
 * dock part refused or missing, which opens the dock on its default, and one of each panel dropped.
 */
function dockMembers(
  value: unknown,
  context: LayoutContext,
): {
  readonly members: DockMembers;
  readonly notes: ReadonlyArray<string>;
} {
  const read = parseSavedLayout(value, context);
  let dock: {
    readonly members: DockMembers;
    readonly notes: ReadonlyArray<string>;
  };
  switch (read.kind) {
    case "layout": {
      const { dockview, hiddenPlaces, activePreset, locked, basePreset, previous } = read.layout;
      dock = {
        members: { dockview, hiddenPlaces, activePreset, locked, basePreset, previous },
        notes: describeLeftOut(read).map((what) => `its dock layout leaves out ${what}`),
      };
      break;
    }
    case "none":
      dock = {
        members: NO_DOCK,
        notes: ["it has no dock layout, so the dock opens on its default"],
      };
      break;
    case "refused":
      dock = {
        members: NO_DOCK,
        notes: [`its dock layout is refused, so the dock opens on its default: ${read.reason}`],
      };
      break;
  }
  return dock;
}

/**
 * Reads `layout.json`'s parsed text: refused unless it is an object of version 1; a malformed
 * `mainWindow` reads as none, with a note, and so does a dock part refused or missing, panels this
 * build can't show dropped from it with a note each. Members it doesn't know are left out of its
 * layout, which the store keeps beside it.
 *
 * @param context - The build, which decides the panels the dock part may hold.
 */
export function parseLayoutFile(value: unknown, context: LayoutContext): LayoutFileRead {
  if (!isRecord(value)) {
    return { kind: "refused", reason: "it is not a JSON object" };
  }
  const version = value["version"];
  if (version !== 1) {
    return {
      kind: "refused",
      reason:
        typeof version === "number"
          ? `its version is ${String(version)}, not 1`
          : "it has no version number",
    };
  }
  const given = value["mainWindow"];
  const mainWindow = parseSavedWindowBounds(given);
  const dock = dockMembers(value, context);
  return {
    kind: "layout",
    layout: { version: 1, mainWindow, ...dock.members },
    notes: [
      ...(mainWindow === null && given !== undefined && given !== null
        ? ["its mainWindow record is malformed, so the window opens at its default box"]
        : []),
      ...dock.notes,
    ],
  };
}

/**
 * How the store reads a layout file: its defaults and its parser.
 *
 * @remarks
 * A member counts as known when it is a key of the layout `parse` returns: each member the parser
 * knows must stand there, `null` where it refuses the file's value, as `mainWindow` does. A member
 * left out is taken as a newer build's, and the file's value is kept and written back.
 */
export interface LayoutSchema<L extends LayoutBase> {
  readonly defaults: L;
  readonly parse: (value: unknown) => LayoutFileRead<L>;
}

/** `layout.json`'s schema for the build `context`. */
function layoutSchema(context: LayoutContext): LayoutSchema<LayoutFile> {
  return { defaults: DEFAULT_LAYOUT_FILE, parse: (value) => parseLayoutFile(value, context) };
}

/** The profile's store: `layout.json` and the profile's other files, read once and written whole. */
export interface ProfileStore<L extends LayoutBase = LayoutFile> {
  /** The one copy of `layout.json`, as read at `ready` and as updated since. */
  layout(): L;
  /** Replaces the patch's members of `layout.json`, keeping the rest, and writes it whole. */
  updateLayout(patch: Partial<L>): void;
  /** A file's parsed value, or `undefined` for a missing or unreadable file. */
  read(file: ProfileFile): unknown;
  /**
   * Replaces a file's value and writes it whole; a value JSON can't hold (`undefined`, a function,
   * a symbol, a BigInt or a cycle) is refused with a log line. The value kept is JSON's copy of
   * it, so that `read` gives what the file holds: a member JSON leaves out is gone there too.
   */
  write(file: ProfileFile, value: unknown): void;
  /**
   * Writes a file now, whole and atomic, and answers whether it was written (plan W06, Design note
   * 1), for a save that shows its outcome; a write of it still waiting is dropped. The value kept
   * is JSON's copy, once it is written, and the file's last value where the write fails.
   */
  writeNow(file: ProfileFile, value: unknown): PresetsWrite;
  /**
   * Renames a file that is there to `<file>.invalid`, over an older one, with a log line, and takes
   * its value as none (plan W06, Design note 1): a file its reader refuses, kept for a person to
   * look at and out of the way of the next write. A file that isn't there is left alone: one
   * missing when the store opened and not written since, or one kept aside already; one a write
   * made since the store opened is renamed. Where the rename fails, the file stays and is never
   * written over this session: `writeNow` answers `failed`, and `write` logs and writes nothing.
   */
  keepAside(file: ProfileFile): void;
  /** Writes every pending file now, synchronously: at `will-quit`, and the layout store's freeze. */
  flushSync(): void;
}

/** The file system as the store reaches it, synchronously, so that a test fakes it. */
export interface ProfileStoreIo {
  /**
   * A file's text, or `undefined` where it doesn't exist.
   *
   * @throws Error for any other failure to read it.
   */
  readonly readText: (path: string) => string | undefined;
  /**
   * Writes `text` to `path`, replacing it.
   *
   * @throws Error where it can't be written, which the store logs.
   */
  readonly writeText: (path: string, text: string) => void;
  /**
   * Renames `from` over `to`, replacing it.
   *
   * @throws Error where it can't be renamed, which the store logs.
   */
  readonly rename: (from: string, to: string) => void;
  /**
   * Removes `path` where it exists: a temporary file left by a failed write.
   *
   * @throws Error where it can't be removed, which the store passes over.
   */
  readonly remove: (path: string) => void;
}

/** Whether `error` is Node's error for a missing file. */
function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/**
 * The store's file system: Node's, synchronous. A file is written, then synced to the disk before
 * the store renames it over the old, so that a crash or a power cut leaves the old file or the new
 * one, whole.
 */
export const NODE_PROFILE_STORE_IO: ProfileStoreIo = {
  readText: (path) => {
    try {
      return readFileSync(path, "utf8");
    } catch (error: unknown) {
      if (isMissingFile(error)) {
        return undefined;
      }
      throw error;
    }
  },
  writeText: (path, text) => {
    const file = openSync(path, "w");
    try {
      writeFileSync(file, text, "utf8");
      fsyncSync(file);
    } finally {
      closeSync(file);
    }
  },
  rename: renameSync,
  remove: (path) => {
    rmSync(path, { force: true });
  },
};

/** `value`'s members whose names `known` doesn't have. */
function membersBeyond(value: unknown, known: object): Readonly<Record<string, unknown>> {
  return isRecord(value)
    ? Object.fromEntries(Object.entries(value).filter(([name]) => !Object.hasOwn(known, name)))
    : {};
}

/**
 * `value` as JSON's text, or `undefined` where JSON can't hold it: `undefined`, a function or a
 * symbol, which `JSON.stringify` answers with nothing, and a BigInt or a cycle, which it throws on.
 */
function jsonText(value: unknown): string | undefined {
  try {
    return JSON.stringify(value);
  } catch (error: unknown) {
    // A BigInt or a cycle; anything else, a `toJSON` or a getter that failed, is a bug.
    if (error instanceof TypeError) {
      return undefined;
    }
    throw error;
  }
}

/** A file's text as the store writes it: indented, for a person to read, with a final newline. */
function fileText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** A file as the store read it: missing, there and not read or not JSON, or its parsed text. */
type FileRead =
  | { readonly kind: "missing" }
  | { readonly kind: "unusable" }
  | { readonly kind: "json"; readonly value: unknown };

/**
 * A file's parsed text; `unusable`, with a log line, where it exists and doesn't read or parse;
 * `missing` alone where it isn't there.
 */
function readJson(
  io: ProfileStoreIo,
  path: string,
  name: string,
  log: (line: string) => void,
): FileRead {
  let text: string | undefined;
  try {
    text = io.readText(path);
  } catch (error: unknown) {
    log(`profile store: ${name} could not be read, so it is taken as none: ${String(error)}`);
    return { kind: "unusable" };
  }
  if (text === undefined) {
    return { kind: "missing" };
  }
  try {
    // The client's own file, not server data (Design note 6).
    const value: unknown = JSON.parse(text);
    return { kind: "json", value };
  } catch (error: unknown) {
    log(`profile store: ${name} is not JSON, so it is taken as none: ${String(error)}`);
    return { kind: "unusable" };
  }
}

/** A write of a file as the store made it: written, or failed with the error it met. */
type ValueWrite =
  { readonly kind: "written" } | { readonly kind: "failed"; readonly error: unknown };

/** A failure's code, as Node's `EACCES`, for a reason short enough to show; else its message. */
function failureCode(error: unknown): string {
  if (error instanceof Error) {
    return "code" in error && typeof error.code === "string" ? error.code : error.message;
  }
  return String(error);
}

/** A read's value, or `undefined` for a file missing or unusable. */
function valueRead(read: FileRead): unknown {
  return read.kind === "json" ? read.value : undefined;
}

/**
 * Opens the profile's store in `dir`, reading `layout.json` and the profile's other files.
 *
 * @param dir - The profile's directory, `app.getPath("userData")` at `ready`.
 * @param log - Where a file's failure to read or write is told, one line each.
 * @param context - The build, which decides the panels the dock's layout may hold.
 */
export function openProfileStore(
  dir: string,
  io: ProfileStoreIo,
  log: (line: string) => void,
  context: LayoutContext,
): ProfileStore {
  return createProfileStore(dir, io, log, layoutSchema(context));
}

/**
 * Opens a profile's store over a layout of its own schema: {@link openProfileStore}'s, which a test
 * gives a layout with a stand-in member beside W02's dock members.
 */
export function createProfileStore<L extends LayoutBase>(
  dir: string,
  io: ProfileStoreIo,
  log: (line: string) => void,
  schema: LayoutSchema<L>,
): ProfileStore<L> {
  const layoutPath = join(dir, LAYOUT_FILE_NAME);
  const parsed = valueRead(readJson(io, layoutPath, LAYOUT_FILE_NAME, log));
  let layout = schema.defaults;
  /** The members the parser doesn't know, a newer build's, as they were read. */
  let kept: Readonly<Record<string, unknown>> = {};
  if (parsed !== undefined) {
    const read = schema.parse(parsed);
    if (read.kind === "layout") {
      layout = read.layout;
      kept = membersBeyond(parsed, layout);
      for (const note of read.notes) {
        log(`profile store: ${LAYOUT_FILE_NAME}: ${note}`);
      }
    } else {
      log(`profile store: ${LAYOUT_FILE_NAME} is taken as the defaults: ${read.reason}`);
    }
  }
  const reads = new Map<ProfileFile, FileRead>(
    PROFILE_FILES.map((file) => [file, readJson(io, join(dir, file), file, log)]),
  );
  /** Each file's value, `undefined` where it is missing or unusable. */
  const values = new Map<ProfileFile, unknown>(
    PROFILE_FILES.map((file) => [file, valueRead(reads.get(file) ?? { kind: "missing" })]),
  );
  /** The files on disk, read or not: those `keepAside` may rename. */
  const there = new Set<ProfileFile>(
    PROFILE_FILES.filter((file) => reads.get(file)?.kind !== "missing"),
  );
  /** Each file waiting to be written, with its timer. */
  const pending = new Map<StoreFile, ReturnType<typeof setTimeout>>();

  // The known members first; a kept one never stands for a member the store's layout has.
  const valueOf = (name: StoreFile): unknown =>
    name === LAYOUT_FILE_NAME ? { ...layout, ...membersBeyond(kept, layout) } : values.get(name);
  /** The files a reader refused and the store couldn't keep aside: never written over. */
  const stuck = new Set<ProfileFile>();
  /** Writes `value` as the file `name`, atomic, logging a failure. */
  const writeValue = (name: StoreFile, value: unknown): ValueWrite => {
    const path = join(dir, name);
    const temporary = `${path}.tmp`;
    try {
      io.writeText(temporary, fileText(value));
      io.rename(temporary, path);
      return { kind: "written" };
    } catch (error: unknown) {
      try {
        io.remove(temporary);
      } catch {
        // The write's error is the one told; a leftover temporary file is overwritten next time.
      }
      log(`profile store: ${name} could not be written: ${String(error)}`);
      return { kind: "failed", error };
    }
  };
  const writeFile = (name: StoreFile): void => {
    if (name !== LAYOUT_FILE_NAME && stuck.has(name)) {
      log(`profile store: ${name} could not be kept aside, so it is not written over`);
      return;
    }
    if (writeValue(name, valueOf(name)).kind === "written" && name !== LAYOUT_FILE_NAME) {
      there.add(name);
    }
  };
  const unschedule = (name: StoreFile): void => {
    const waiting = pending.get(name);
    if (waiting !== undefined) {
      clearTimeout(waiting);
      pending.delete(name);
    }
  };
  const schedule = (name: StoreFile): void => {
    unschedule(name);
    pending.set(
      name,
      setTimeout(() => {
        pending.delete(name);
        writeFile(name);
      }, WRITE_DEBOUNCE_MS),
    );
  };

  return {
    layout: () => layout,
    updateLayout: (patch) => {
      layout = { ...layout, ...patch, version: 1 };
      schedule(LAYOUT_FILE_NAME);
    },
    read: (file) => values.get(file),
    write: (file, value) => {
      if (stuck.has(file)) {
        log(`profile store: ${file} could not be kept aside, so it is not written over`);
        return;
      }
      const text = jsonText(value);
      if (text === undefined) {
        log(`profile store: ${file} was given nothing JSON can hold, so it is kept as it was`);
        return;
      }
      // JSON's own copy, so that `read` answers what reaches the disk.
      const copy: unknown = JSON.parse(text);
      values.set(file, copy);
      schedule(file);
    },
    writeNow: (file, value) => {
      const text = jsonText(value);
      if (text === undefined) {
        log(`profile store: ${file} was given nothing JSON can hold, so it is kept as it was`);
        return { kind: "failed", reason: `${file} was given nothing JSON can hold` };
      }
      unschedule(file);
      if (stuck.has(file)) {
        log(`profile store: ${file} could not be kept aside, so it is not written over`);
        return {
          kind: "failed",
          reason: `${file} could not be kept aside, so it is not written over`,
        };
      }
      const copy: unknown = JSON.parse(text);
      const written = writeValue(file, copy);
      if (written.kind === "failed") {
        return {
          kind: "failed",
          reason: `${file} could not be written: ${failureCode(written.error)}`,
        };
      }
      values.set(file, copy);
      there.add(file);
      return { kind: "written" };
    },
    keepAside: (file) => {
      if (!there.has(file)) {
        return;
      }
      unschedule(file);
      const path = join(dir, file);
      try {
        io.rename(path, join(dir, keptAsideName(file)));
      } catch (error: unknown) {
        log(`profile store: ${file} could not be kept aside: ${String(error)}`);
        stuck.add(file);
        return;
      }
      log(`profile store: ${file} is kept aside as ${keptAsideName(file)}`);
      values.set(file, undefined);
      there.delete(file);
    },
    flushSync: () => {
      for (const [name, timer] of pending) {
        clearTimeout(timer);
        writeFile(name);
      }
      pending.clear();
    },
  };
}
