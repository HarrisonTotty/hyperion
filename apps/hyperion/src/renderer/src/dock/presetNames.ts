/**
 * The presets' names (plan W06, Design note 3): the name rule, `CUSTOM` and the built-ins' names.
 *
 * @remarks
 * A leaf, importing nothing and holding no DOM or React types, since the main process and the
 * client preload import it, as `stillsApi.ts` imports `stillAnswers.ts`; it is listed in
 * `tsconfig.node.json`'s `include`, as `catalogue.ts` is. `presets.ts` re-exports what the
 * renderer takes from it. Names are the station titles they become, so they are upper case.
 */

/**
 * The built-in preset's name, the default layout's, and the station title while the dock stands as
 * it loaded.
 *
 * @remarks
 * The graphics mode `DEFAULT` shares the word: the UX decision of 2026-12-08 (val-w01-t4a) keeps
 * both, the graphics one becoming `GRAPHICS DEFAULT` should the two ever share a display
 * unlabelled.
 */
export const DEFAULT_PRESET = "DEFAULT";

/** The station title once the arrangement differs from the preset last applied. */
export const CUSTOM_TITLE = "CUSTOM";

/** The built-ins' names, in the order Station Layouts lists them; the station presets join it. */
export const BUILT_IN_PRESET_NAMES: ReadonlyArray<string> = [DEFAULT_PRESET];

/** The longest a preset's name may be, characters, once trimmed and its spaces collapsed. */
export const PRESET_NAME_MAX_CHARS = 24;

/** The most presets of a profile's own, so that the submenu stays one short list at 1280 × 720. */
export const MAX_USER_PRESETS = 16;

/** Words of letters `A`–`Z`, digits and hyphens, one space between each. */
const NAME_PATTERN = /^[A-Z0-9-]+(?: [A-Z0-9-]+)*$/u;

/**
 * Whether `text` is a preset's name as it is kept: letters `A`–`Z`, digits, spaces and hyphens, 1 to
 * 24 characters, with no space at either end and none doubled.
 *
 * @remarks
 * The rule alone, for the preload and main: a built-in's name and `CUSTOM` pass it, and which names
 * a user's preset may take is `presets.ts`' `presetNameEntry`.
 */
export function isPresetName(text: string): boolean {
  return text.length <= PRESET_NAME_MAX_CHARS && NAME_PATTERN.test(text);
}
