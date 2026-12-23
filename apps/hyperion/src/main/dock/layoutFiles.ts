/**
 * File > Import Layout… and Export Layout… (plan W06, W06.T6; Design note 11): a layout file read
 * as hostile input, and the layout written to the file the operator chose.
 *
 * @remarks
 * An imported file comes from anywhere, so it is read as a stranger's: at most
 * {@link MAX_LAYOUT_FILE_BYTES}, decoded as strict UTF-8, `JSON.parse`d, and then read by
 * `parseSavedLayout`, restore's own parser, so that a file passes exactly what a restored layout
 * does and nothing of it reaches the dock unchecked. The file's lock and previous layout are
 * ignored and W01's `mainWindow` is never read (note 2); its active preset, else its base preset,
 * becomes the base preset, and the title reads `CUSTOM`. An exported file is the `SavedLayout` with
 * no previous layout and no window bounds, so that any profile reads it, written atomically by main
 * itself, never through the profile store. The OS's dialogs and the files are reached through
 * {@link LayoutFileIo}, so that the rest is tested in Node.
 */

import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import { basename, dirname, join } from "node:path";

import type { LayoutExport, LayoutImport, SavedLayout } from "../../preload/api";
import { isDrawn } from "../../renderer/src/dock/panels/test/drawnText";
import { CUSTOM_TITLE } from "../../renderer/src/dock/presetNames";
import { type LayoutContext, parseSavedLayout } from "./parseSavedLayout";

/** The most a layout file may hold, bytes: 1 MiB, past which it is refused unread. */
export const MAX_LAYOUT_FILE_BYTES = 1024 * 1024;

/** The longest a file's name is shown, characters, before it is cut with `…`. */
const SHOWN_NAME_CHARS = 64;

/**
 * A file's name as the layout bar shows it (the UX review of W06.T6): its last part alone, in the
 * characters both B612 faces draw (`drawnText.ts`' `isDrawn`, and the space), any other, a control
 * or a bidirectional mark among them, a `?`, so that no name reads as another or falls back to
 * another face; cut to 64 characters with `…`.
 */
export function shownFileName(path: string): string {
  const characters = Array.from(basename(path), (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint === 0x20 || isDrawn(codePoint) ? character : "?";
  });
  return characters.length > SHOWN_NAME_CHARS
    ? `${characters.slice(0, SHOWN_NAME_CHARS - 1).join("")}…`
    : characters.join("");
}

/** A file read: its layout imported, or refused; a read is never canceled. */
type LayoutFileRead = Exclude<LayoutImport, { readonly kind: "canceled" }>;

/** Whether `value` is a plain object, as JSON makes one, whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads a layout file's bytes (Design note 11): refused over 1 MiB, as text that isn't UTF-8 or
 * JSON, or as JSON with no `dockview` member, since an import of nothing is a mistake to report,
 * though `parseSavedLayout` would read it as the default; else read by `parseSavedLayout`, its
 * previous layout stripped first, so that `leftOut` counts the panel IDs the file's own layout drops.
 *
 * @param name - The file's name as shown ({@link shownFileName}).
 * @param log - Takes the parser's reason for a layout out of shape, which quotes the file's own
 *   text and names the parser's fields, so that the bar shows neither (val-stack-2).
 * @returns The layout, unlocked, with no previous layout and no active preset, its base preset the
 *   file's active preset or else its base preset; or a refusal whose reason follows the file's name:
 *   `is not JSON`.
 */
export function readLayoutFile(
  name: string,
  bytes: Uint8Array,
  context: LayoutContext,
  log: (line: string) => void,
): LayoutFileRead {
  const refused = (reason: string): LayoutFileRead => ({ kind: "refused", fileName: name, reason });
  if (bytes.length > MAX_LAYOUT_FILE_BYTES) {
    // In words: the guide lists no binary unit (lean, 2026-12-23).
    return refused("is too large to be a layout file");
  }
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return refused("is not UTF-8 text");
  }
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return refused("is not JSON");
  }
  if (!isRecord(value) || value["dockview"] === undefined || value["dockview"] === null) {
    return refused("holds no layout");
  }
  // The file's own layout alone: its previous layout is never imported, and must count nothing.
  const read = parseSavedLayout({ ...value, previous: null }, context);
  if (read.kind === "refused") {
    log(`dock: ${name} holds a layout out of shape: ${read.reason}`);
    return refused("holds a layout out of shape");
  }
  if (read.kind !== "layout") {
    return refused("holds no layout");
  }
  const { layout } = read;
  return {
    kind: "imported",
    fileName: name,
    layout: {
      ...layout,
      activePreset: null,
      basePreset: layout.activePreset ?? layout.basePreset,
      locked: false,
      previous: null,
    },
    leftOut: read.dropped.length,
  };
}

/**
 * The text an exported file holds (Design note 11): the `SavedLayout`, its base preset included,
 * with `previous` as `null` and no window bounds, so that any profile reads it.
 */
export function layoutFileText(layout: SavedLayout): string {
  return `${JSON.stringify({ ...layout, previous: null }, null, 2)}\n`;
}

/** The default name of a file exported under the station `title`: `HELM 2` as `helm-2.json`. */
export function layoutFileName(title: string): string {
  return `${title.toLowerCase().replaceAll(" ", "-")}.json`;
}

/** The OS's dialogs and the files, as the import and the export reach them. */
export interface LayoutFileIo<W> {
  /** The open dialog on `parent`, JSON files offered: the path chosen, or `null` for none. */
  chooseFileToOpen(parent: W): Promise<string | null>;
  /** The save dialog on `parent`, offering `defaultName`: the path chosen, or `null` for none. */
  chooseFileToSave(parent: W, defaultName: string): Promise<string | null>;
  /**
   * The file at `path`: at most `maxBytes` and one more read, so that one past the cap is told
   * apart without reading it whole; `null` where it is no regular file.
   *
   * @throws Error where the file can't be read.
   */
  readAtMost(path: string, maxBytes: number): Promise<Uint8Array | null>;
  /**
   * Writes `text` to `path` atomically: a reader finds the old file or the new one, never part.
   *
   * @throws Error where it can't be written.
   */
  writeAtomically(path: string, text: string): Promise<void>;
}

/**
 * A file system error's cause in words, such as `access denied` for `EACCES`, for a reason the
 * operator reads: the layout files' and the profile store's (the guide's causes in words).
 */
export function causeOf(error: unknown): string {
  const code = error instanceof Error && "code" in error ? error.code : undefined;
  // In words, never the error's own message, which may name the whole path (the UX review).
  switch (code) {
    case "EACCES":
    case "EPERM":
      return "access denied";
    case "ENOSPC":
    case "EDQUOT":
      return "disk full";
    case "EROFS":
      return "read-only volume";
    case "ENOENT":
      return "not found";
    default:
      return "the file system refused it";
  }
}

/**
 * Import Layout…: the open dialog on `parent`, then the file chosen read by {@link readLayoutFile},
 * which hands `log` its details; `canceled` where none was chosen.
 */
export async function importLayoutFile<W>(
  io: LayoutFileIo<W>,
  parent: W,
  context: LayoutContext,
  log: (line: string) => void,
): Promise<LayoutImport> {
  const path = await io.chooseFileToOpen(parent);
  if (path === null) {
    return { kind: "canceled" };
  }
  const name = shownFileName(path);
  let bytes: Uint8Array | null;
  try {
    bytes = await io.readAtMost(path, MAX_LAYOUT_FILE_BYTES);
  } catch (error: unknown) {
    return { kind: "refused", fileName: name, reason: `could not be read: ${causeOf(error)}` };
  }
  return bytes === null
    ? { kind: "refused", fileName: name, reason: "is not a file" }
    : readLayoutFile(name, bytes, context, log);
}

/**
 * Export Layout…: the save dialog on `parent`, offering the station title's name, then the layout
 * written there; `canceled` where no path was chosen.
 */
export async function exportLayoutFile<W>(
  io: LayoutFileIo<W>,
  parent: W,
  layout: SavedLayout,
): Promise<LayoutExport> {
  const path = await io.chooseFileToSave(
    parent,
    layoutFileName(layout.activePreset ?? CUSTOM_TITLE),
  );
  if (path === null) {
    return { kind: "canceled" };
  }
  const name = shownFileName(path);
  try {
    await io.writeAtomically(path, layoutFileText(layout));
  } catch (error: unknown) {
    return { kind: "failed", reason: `${name} could not be written: ${causeOf(error)}` };
  }
  return { kind: "exported", fileName: name };
}

/** The files through Node, the dialogs given: what main hands {@link importLayoutFile}. */
export const NODE_LAYOUT_FILES: Pick<LayoutFileIo<unknown>, "readAtMost" | "writeAtomically"> = {
  readAtMost: async (path, maxBytes) => {
    // Opened once, without blocking, and checked on that handle, so that no FIFO swapped in for
    // the file blocks the read; Windows has no O_NONBLOCK, and no FIFO a dialog can pick.
    const nonBlocking = "O_NONBLOCK" in constants ? constants.O_NONBLOCK : 0;
    const file = await open(path, constants.O_RDONLY | nonBlocking);
    try {
      if (!(await file.stat()).isFile()) {
        return null;
      }
      // Its first maxBytes + 1 bytes at most: `end` is inclusive.
      const chunks: Uint8Array[] = [];
      for await (const chunk of file.createReadStream({
        start: 0,
        end: maxBytes,
        autoClose: false,
      })) {
        if (chunk instanceof Uint8Array) {
          chunks.push(chunk);
        }
      }
      return Buffer.concat(chunks);
    } finally {
      await file.close();
    }
  },
  writeAtomically: async (path, text) => {
    // Beside the target, so that the rename never crosses a file system.
    const temporary = join(
      dirname(path),
      `.${basename(path)}.${randomBytes(6).toString("hex")}.tmp`,
    );
    try {
      const file = await open(temporary, "wx", 0o644);
      try {
        await file.writeFile(text, "utf8");
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, path);
    } catch (error: unknown) {
      await rm(temporary, { force: true });
      throw error;
    }
  },
};
