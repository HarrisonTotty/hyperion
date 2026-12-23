/**
 * How the main process tells a window's preload which surface its page roots (plan W01, Design
 * note 13): the main window's or the development console's.
 *
 * @remarks
 * As `planetViewerLaunch.ts` does for the viewer's offer: the surface rides in the renderer's own
 * `argv` as an extra switch, `--hyperion-surface=<main|dev-console>`, in every window's
 * `additionalArguments`, and the preload gives it to `HyperionApi.surface`. A window without the
 * switch, or with another value, reads `dev-console`, today's root. It imports nothing at runtime,
 * so it is safe in either bundle.
 */

import type { Surface } from "./api";

/** The switch carrying the surface. */
const SURFACE_SWITCH = "--hyperion-surface=";

/** The extra renderer argument that names the window's surface. */
export function surfaceSwitch(surface: Surface): string {
  return `${SURFACE_SWITCH}${surface}`;
}

/** The surface `argv`, the renderer's arguments, names: `main` only where its switch says so. */
export function surfaceFromArgv(argv: readonly string[]): Surface {
  return argv.includes(`${SURFACE_SWITCH}main`) ? "main" : "dev-console";
}
