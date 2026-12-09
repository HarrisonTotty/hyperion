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
 * wipes another's (the coordinator's ruling, 2026-12-08). Each file is written whole, debounced
 * 500 ms, to a temporary file beside it renamed over it, and flushed synchronously at `will-quit`.
 * The files are the client's own, not server data, so they are read with `JSON.parse`.
 */

import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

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

/** `layout.json`: in W01 the main window's bounds; W02 adds the dock's members. */
export interface LayoutFile extends LayoutBase {
  /** The main window's record, or `null` before the first is taken. */
  readonly mainWindow: SavedWindowBounds | null;
}

/** `layout.json` where there is none, or none that reads. */
export const DEFAULT_LAYOUT_FILE: LayoutFile = { version: 1, mainWindow: null };

/** The profile's other files; `layout.json` is reached through `layout` and `updateLayout` alone. */
export type ProfileFile = "settings.json"; // W06 adds "presets.json"

/** The profile's files other than `layout.json`, each read when the store opens. */
const PROFILE_FILES: ReadonlyArray<ProfileFile> = ["settings.json"];

/** A `layout.json` read: the file, or why it is taken as the defaults. */
export type LayoutFileRead<L extends LayoutBase = LayoutFile> =
  | { readonly kind: "layout"; readonly layout: L }
  | { readonly kind: "refused"; readonly reason: string };

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads `layout.json`'s parsed text: refused unless it is an object of version 1; a malformed
 * `mainWindow` reads as none, and members it doesn't know are dropped.
 */
export function parseLayoutFile(value: unknown): LayoutFileRead {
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
  return {
    kind: "layout",
    layout: { version: 1, mainWindow: parseSavedWindowBounds(value["mainWindow"]) },
  };
}

/** How the store reads a layout file: its defaults and its parser. */
export interface LayoutSchema<L extends LayoutBase> {
  readonly defaults: L;
  readonly parse: (value: unknown) => LayoutFileRead<L>;
}

/** W01's `layout.json`. */
const LAYOUT_SCHEMA: LayoutSchema<LayoutFile> = {
  defaults: DEFAULT_LAYOUT_FILE,
  parse: parseLayoutFile,
};

/** The profile's store: `layout.json` and the profile's other files, read once and written whole. */
export interface ProfileStore<L extends LayoutBase = LayoutFile> {
  /** The one copy of `layout.json`, as read at `ready` and as updated since. */
  layout(): L;
  /** Replaces the patch's members of `layout.json`, keeping the rest, and writes it whole. */
  updateLayout(patch: Partial<L>): void;
  /** A file's parsed value, or `undefined` for a missing or unreadable file. */
  read(file: ProfileFile): unknown;
  /** Replaces a file's value and writes it whole. */
  write(file: ProfileFile, value: unknown): void;
  /** Writes every pending file now, synchronously: at `will-quit`. */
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
}

/** Whether `error` is Node's error for a missing file. */
function isMissingFile(error: unknown): boolean {
  return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** The store's file system: Node's, synchronous. */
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
    writeFileSync(path, text, "utf8");
  },
  rename: renameSync,
};

/** A file's text as the store writes it: indented, for a person to read, with a final newline. */
function fileText(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/**
 * A file's parsed text, or `undefined`, with a log line, where it exists and doesn't read or
 * parse; `undefined` alone where it is missing.
 */
function readJson(
  io: ProfileStoreIo,
  path: string,
  name: string,
  log: (line: string) => void,
): unknown {
  let text: string | undefined;
  try {
    text = io.readText(path);
  } catch (error: unknown) {
    log(`profile store: ${name} could not be read, so it is taken as none: ${String(error)}`);
    return undefined;
  }
  if (text === undefined) {
    return undefined;
  }
  try {
    // The client's own file, not server data (Design note 6).
    const value: unknown = JSON.parse(text);
    return value;
  } catch (error: unknown) {
    log(`profile store: ${name} is not JSON, so it is taken as none: ${String(error)}`);
    return undefined;
  }
}

/**
 * Opens the profile's store in `dir`, reading `layout.json` and the profile's other files.
 *
 * @param dir - The profile's directory, `app.getPath("userData")` at `ready`.
 * @param log - Where a file's failure to read or write is told, one line each.
 */
export function openProfileStore(
  dir: string,
  io: ProfileStoreIo,
  log: (line: string) => void,
): ProfileStore {
  return createProfileStore(dir, io, log, LAYOUT_SCHEMA);
}

/**
 * Opens a profile's store over a layout of its own schema: {@link openProfileStore}'s, which a test
 * gives a layout with a stand-in member, as W02's dock members will be.
 */
export function createProfileStore<L extends LayoutBase>(
  dir: string,
  io: ProfileStoreIo,
  log: (line: string) => void,
  schema: LayoutSchema<L>,
): ProfileStore<L> {
  const layoutPath = join(dir, LAYOUT_FILE_NAME);
  const parsed = readJson(io, layoutPath, LAYOUT_FILE_NAME, log);
  let layout = schema.defaults;
  if (parsed !== undefined) {
    const read = schema.parse(parsed);
    if (read.kind === "layout") {
      layout = read.layout;
    } else {
      log(`profile store: ${LAYOUT_FILE_NAME} is taken as the defaults: ${read.reason}`);
    }
  }
  const values = new Map<ProfileFile, unknown>(
    PROFILE_FILES.map((file) => [file, readJson(io, join(dir, file), file, log)]),
  );
  /** Each file waiting to be written, with its timer. */
  const pending = new Map<StoreFile, ReturnType<typeof setTimeout>>();

  const valueOf = (name: StoreFile): unknown =>
    name === LAYOUT_FILE_NAME ? layout : values.get(name);
  const writeFile = (name: StoreFile): void => {
    const value = valueOf(name);
    const path = join(dir, name);
    const temporary = `${path}.tmp`;
    try {
      io.writeText(temporary, fileText(value));
      io.rename(temporary, path);
    } catch (error: unknown) {
      log(`profile store: ${name} could not be written: ${String(error)}`);
    }
  };
  const schedule = (name: StoreFile): void => {
    const waiting = pending.get(name);
    if (waiting !== undefined) {
      clearTimeout(waiting);
    }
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
      values.set(file, value);
      schedule(file);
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
