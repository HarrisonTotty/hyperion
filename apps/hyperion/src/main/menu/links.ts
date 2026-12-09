/**
 * The pages Help's items open in the browser (plan W01, W01.T5; Design note 12): the repository's,
 * until a player's help exists.
 *
 * @remarks
 * Each is an `https:` page, opened through `isSafeExternalUrl` and `shell.openExternal`. They name
 * the default branch as `HEAD`, which GitHub resolves, so no branch's name is pinned here.
 */

/** The public repository's page. */
export const REPOSITORY_URL = "https://github.com/HarrisonTotty/hyperion";

/** A page Help links to. */
export type HelpLink = "help" | "keyboard-shortcuts" | "report-issue";

/** Each Help link's page. */
export const HELP_LINKS: Readonly<Record<HelpLink, string>> = {
  // The repository's README, until a player's help exists.
  help: `${REPOSITORY_URL}#readme`,
  // The guide's "Controls and commanding", where the keys are listed.
  "keyboard-shortcuts": `${REPOSITORY_URL}/blob/HEAD/docs/frontend/ux-guidelines.md#controls-and-commanding`,
  "report-issue": `${REPOSITORY_URL}/issues/new`,
};
