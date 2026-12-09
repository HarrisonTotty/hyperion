/**
 * The presets' names (plan W02, Design note 7), which W06 extends with Station Layouts and moves
 * `CUSTOM_TITLE` from to `presetNames.ts`.
 */

/**
 * The built-in preset's name, the default layout's, and the station title while the dock stands as
 * it loaded.
 *
 * @remarks
 * The graphics mode `DEFAULT` shares the word: the UX decision of 2026-12-08 (val-w01-t4a) keeps
 * both, the graphics one becoming `GRAPHICS DEFAULT` should the two ever share a display
 * unlabelled. W06's Risks, which still call the clash open, carry that ruling.
 */
export const DEFAULT_PRESET = "DEFAULT";

/** The station title once the arrangement differs from the preset last applied. */
export const CUSTOM_TITLE = "CUSTOM";
