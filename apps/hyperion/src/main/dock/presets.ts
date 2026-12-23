/**
 * The profile's presets in the main process (plan W06, W06.T2; Design notes 1, 2 and 4):
 * `presets.json`'s reading and text, and the presets main keeps for `loadPresets` and
 * `writePresets`.
 *
 * @remarks
 * The file is `{ "version": 1, "presets": [{ "name", "layout" }] }`, beside `layout.json` in the
 * profile's `userData`, and is written only on a save or a delete, whole and at once. A preset's
 * layout is read as a restored layout is (`parseDockview`, `parseHiddenPlaces`), so a panel the build
 * doesn't hold is dropped from it, and the log names it. A preset is dropped whole where its name breaks the rule, is
 * `CUSTOM` or a built-in's, or repeats one before it, where its layout is refused, or past the
 * sixteenth. A file of another version, or out of shape, is refused: the store keeps it aside as
 * `presets.json.invalid` and the profile starts with none, since the next save would overwrite
 * every preset a newer client wrote, unseen. Of the renderer's files it imports `presetNames.ts`
 * alone, a leaf.
 */

import type { PresetsWrite, SavedPreset } from "../../preload/api";
import {
  BUILT_IN_PRESET_NAMES,
  CUSTOM_TITLE,
  isPresetName,
  MAX_USER_PRESETS,
} from "../../renderer/src/dock/presetNames";
import type { ProfileStore } from "../profileStore";
import {
  describeLeftOut,
  type LayoutContext,
  MAX_LAYOUT_ENTRIES,
  parseDockview,
  parseHiddenPlaces,
} from "./parseSavedLayout";

/** The presets' file in the profile's directory. */
export const PRESETS_FILE = "presets.json";

/** The presets' file's version. */
const PRESETS_VERSION = 1;

/** The most dropped presets the log names one by one. */
const NAMED_DROPPED = 8;

/** A presets file read: the presets kept, each one dropped, and what the kept ones lost, for the log. */
export interface ParsedPresets {
  readonly presets: ReadonlyArray<SavedPreset>;
  /** A dropped preset's name, or `#<index>` for one with no name a preset may take. */
  readonly dropped: ReadonlyArray<string>;
  /**
   * The log's words for what a kept preset's layout left out, as `describeLeftOut` gives them for
   * a restored layout, each after its preset's name: `"HELM": the panel …`.
   */
  readonly leftOut: ReadonlyArray<string>;
}

/** Whether `value` is a plain object, as JSON makes one, whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * A user's preset read, with the log's words for what its layout left out; `null` where its layout
 * is out of shape and the preset dropped.
 */
function readPreset(
  name: string,
  value: unknown,
  context: LayoutContext,
): { readonly preset: SavedPreset; readonly leftOut: ReadonlyArray<string> } | null {
  if (!isRecord(value)) {
    return null;
  }
  const dockview = parseDockview(value["dockview"], context);
  if (dockview.kind === "refused") {
    return null;
  }
  const hidden = parseHiddenPlaces(value["hiddenPlaces"], context);
  if (hidden.kind === "refused") {
    return null;
  }
  const leftOut = describeLeftOut({
    dropped: [...new Set([...dockview.dropped, ...hidden.dropped])],
    leftOut: dockview.leftOut + hidden.leftOut,
  }).map((what) => `${JSON.stringify(name)}: ${what}`);
  return {
    preset: { name, layout: { dockview: dockview.dockview, hiddenPlaces: hidden.places } },
    leftOut,
  };
}

/**
 * Reads `presets.json`'s parsed text: the presets kept, each read as a restored layout is, and the
 * ones dropped; `null` for a file of another version, or out of shape, which is refused whole.
 */
export function parsePresets(value: unknown, context: LayoutContext): ParsedPresets | null {
  if (!isRecord(value) || value["version"] !== PRESETS_VERSION) {
    return null;
  }
  const given = value["presets"];
  if (!Array.isArray(given) || given.length > MAX_LAYOUT_ENTRIES) {
    return null;
  }
  // Each entry is the file's or the renderer's, of no shape yet.
  const entries: ReadonlyArray<unknown> = given;
  const presets: SavedPreset[] = [];
  const dropped: string[] = [];
  const leftOut: string[] = [];
  for (const [index, entry] of entries.entries()) {
    const name: unknown = isRecord(entry) ? entry["name"] : undefined;
    if (typeof name !== "string" || !isPresetName(name)) {
      dropped.push(`#${String(index)}`);
      continue;
    }
    const read =
      name === CUSTOM_TITLE ||
      BUILT_IN_PRESET_NAMES.includes(name) ||
      presets.some((kept) => kept.name === name) ||
      presets.length >= MAX_USER_PRESETS
        ? null
        : readPreset(name, isRecord(entry) ? entry["layout"] : undefined, context);
    if (read === null) {
      dropped.push(name);
    } else {
      presets.push(read.preset);
      leftOut.push(...read.leftOut);
    }
  }
  return { presets, dropped, leftOut };
}

/** The presets file's value: its version and the presets. */
function presetsFile(presets: ReadonlyArray<SavedPreset>): unknown {
  return { version: PRESETS_VERSION, presets };
}

/** `presets.json`'s text for `presets`, as the profile store writes it. */
export function presetsFileText(presets: ReadonlyArray<SavedPreset>): string {
  return `${JSON.stringify(presetsFile(presets), null, 2)}\n`;
}

/** What `writePresets` is answered: refused as out of shape, or the write's outcome. */
export type PresetsWriteAnswer =
  { readonly kind: "refused"; readonly reason: string } | PresetsWrite;

/** The log's words for the presets a read dropped: the first eight by name, then a count. */
function describeDropped(dropped: ReadonlyArray<string>): ReadonlyArray<string> {
  const named = dropped.slice(0, NAMED_DROPPED).map((name) => `the preset ${JSON.stringify(name)}`);
  const rest = dropped.length - named.length;
  return rest > 0 ? [...named, `${String(rest)} more presets`] : named;
}

/** The profile's presets main keeps: read at `ready`, and replaced by each write it makes. */
export class PresetStore {
  readonly #file: Pick<ProfileStore, "writeNow">;
  readonly #context: LayoutContext;
  readonly #log: (line: string) => void;
  #presets: ReadonlyArray<SavedPreset>;

  /**
   * Reads `presets.json` from the profile store: a refused file is kept aside, and the profile
   * starts with no presets.
   *
   * @param file - The profile store, which read the profile's files when it opened.
   * @param context - The build, which decides the panels a preset may hold.
   * @param log - Where a refused file, a preset dropped and what a kept one lost are told, one line
   * each, the presets dropped named to the eighth and then counted.
   */
  constructor(
    file: Pick<ProfileStore, "read" | "writeNow" | "keepAside">,
    context: LayoutContext,
    log: (line: string) => void,
  ) {
    this.#file = file;
    this.#context = context;
    this.#log = log;
    const value = file.read(PRESETS_FILE);
    const read = value === undefined ? null : parsePresets(value, context);
    if (read === null) {
      // Missing, unusable (the store logged it) or refused; the store leaves a missing one alone.
      if (value !== undefined) {
        log(`dock: ${PRESETS_FILE} is refused, so the profile starts with no presets`);
      }
      file.keepAside(PRESETS_FILE);
      this.#presets = [];
      return;
    }
    for (const what of describeDropped(read.dropped)) {
      log(`dock: ${PRESETS_FILE} drops ${what}`);
    }
    for (const what of read.leftOut) {
      log(`dock: ${PRESETS_FILE}'s preset ${what}`);
    }
    this.#presets = read.presets;
  }

  /** What `loadPresets` answers: the presets as last read or written. */
  load(): ReadonlyArray<SavedPreset> {
    return this.#presets;
  }

  /**
   * Checks the renderer's list, from `unknown`, as the file is read, and writes it at once: refused
   * where it is out of shape or a preset of it would be dropped; else the write's outcome, the list
   * kept once it is written.
   */
  write(value: unknown): PresetsWriteAnswer {
    // The renderer's value, wrapped as the file is and read as the file is, of no shape until then.
    const read = parsePresets({ version: PRESETS_VERSION, presets: value }, this.#context);
    if (read === null || read.dropped.length > 0) {
      const reason = "the presets are out of shape";
      this.#log(`dock: a presets write is refused: ${reason}`);
      return { kind: "refused", reason };
    }
    const outcome = this.#file.writeNow(PRESETS_FILE, presetsFile(read.presets));
    if (outcome.kind === "written") {
      this.#presets = read.presets;
    }
    return outcome;
  }
}
