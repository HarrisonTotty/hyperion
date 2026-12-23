/**
 * The presets (plan W02, Design note 7; plan W06, Design notes 3 and 4): the built-ins, the name a
 * typed text enters, and the list Station Layouts shows.
 *
 * @remarks
 * The names' rule, `CUSTOM` and the built-ins' names live in the leaf `presetNames.ts`, which the
 * main process and the preload import too, and are re-exported here for the renderer.
 */

import type { PresetEntry, PresetLayout, SavedPreset } from "../../../preload/api";
import type { PanelId } from "./catalogue";
import { defaultLayout } from "./defaultLayout";
import {
  BUILT_IN_PRESET_NAMES,
  CUSTOM_TITLE,
  DEFAULT_PRESET,
  isPresetName,
  MAX_USER_PRESETS,
  PRESET_NAME_MAX_CHARS,
} from "./presetNames";

export { CUSTOM_TITLE, DEFAULT_PRESET, MAX_USER_PRESETS } from "./presetNames";

/** A preset the client ships: never written, replaced or deleted (Design note 4). */
export interface BuiltInPreset {
  readonly name: string;
  /**
   * Its arrangement, built from the panels this build offers and fresh group IDs.
   *
   * @param available - The panels this build offers (`panelAvailable`).
   * @param newId - A fresh group ID each call, the dock's `groupIdGenerator`.
   */
  layout(available: ReadonlyArray<PanelId>, newId: () => string): PresetLayout;
}

/**
 * The built-in presets, in Station Layouts' order: `DEFAULT`, W02's default layout with no hidden
 * places, which Reset to Default applies. The station presets join with their panels.
 */
export const BUILT_IN_PRESETS: ReadonlyArray<BuiltInPreset> = [
  {
    name: DEFAULT_PRESET,
    layout: (available, newId) => ({ dockview: defaultLayout(available, newId), hiddenPlaces: {} }),
  },
];

/**
 * What a typed name enters (Design notes 3 and 10): a new preset, one of the user's it replaces,
 * nothing for an emptied name, or a refusal with what is valid, for `NAME REJECTED: <reason>`.
 */
export type PresetNameEntry =
  | { readonly kind: "new" | "replaces"; readonly name: string }
  | { readonly kind: "empty" }
  | { readonly kind: "rejected"; readonly reason: string };

/** A typed name trimmed, and its runs of spaces made one, before it is upper-cased. */
function collapsed(text: string): string {
  return text.trim().replaceAll(/ {2,}/gu, " ");
}

/** The characters a name may be typed in: A–Z in either case, digits, spaces and hyphens. */
const TYPED_PATTERN = /^[A-Za-z0-9 -]*$/u;

/**
 * The name `text` enters beside the user's presets: trimmed, its spaces collapsed, then
 * upper-cased; `empty` once nothing is left, which is no refusal; refused where it breaks the
 * rule, is `CUSTOM` or a built-in's name, or would be a seventeenth preset; else one of the user's
 * it replaces, or a new one.
 *
 * @remarks
 * A character outside A–Z is refused as it is typed, before it is upper-cased, so that no letter
 * turns into others (`ß` would read as `SS`): the lean of 2026-12-10, W06's records.
 */
export function presetNameEntry(text: string, user: ReadonlyArray<SavedPreset>): PresetNameEntry {
  const typed = collapsed(text);
  if (typed.length === 0) {
    return { kind: "empty" };
  }
  // The characters first: once they are A–Z, digits, spaces and hyphens, each is one UTF-16
  // unit, so the length counts characters.
  if (!TYPED_PATTERN.test(typed)) {
    return { kind: "rejected", reason: "use A–Z, 0–9, spaces and hyphens" };
  }
  if (typed.length > PRESET_NAME_MAX_CHARS) {
    return {
      kind: "rejected",
      reason: `at most ${String(PRESET_NAME_MAX_CHARS)} characters, ${String(typed.length)} given`,
    };
  }
  const name = typed.toUpperCase();
  if (!isPresetName(name)) {
    return { kind: "rejected", reason: "use A–Z, 0–9, spaces and hyphens" };
  }
  if (name === CUSTOM_TITLE) {
    return { kind: "rejected", reason: `${CUSTOM_TITLE} names a changed layout; choose another` };
  }
  if (BUILT_IN_PRESET_NAMES.includes(name)) {
    return { kind: "rejected", reason: `${name} is a built-in layout; choose another` };
  }
  if (user.some((preset) => preset.name === name)) {
    return { kind: "replaces", name };
  }
  if (user.length >= MAX_USER_PRESETS) {
    return {
      kind: "rejected",
      reason: `a profile keeps ${String(MAX_USER_PRESETS)} layouts; delete one first`,
    };
  }
  return { kind: "new", name };
}

/** The presets Station Layouts lists: the built-ins in their order, then the user's by name. */
export function menuPresets(user: ReadonlyArray<SavedPreset>): ReadonlyArray<PresetEntry> {
  return [
    ...BUILT_IN_PRESETS.map(({ name }) => ({ name, builtIn: true })),
    ...user
      .map(({ name }) => name)
      .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0))
      .map((name) => ({ name, builtIn: false })),
  ];
}
