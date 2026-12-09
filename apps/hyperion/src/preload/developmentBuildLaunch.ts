/**
 * How the main process tells the preload whether the client is a development build (plan W02,
 * W02.T1), which offers the development panels under View > Instrument Panels > Debug.
 *
 * @remarks
 * As `planetViewerLaunch.ts` does for the viewer's offer: the answer rides in the renderer's own
 * `argv` as an extra switch, `--hyperion-development-build=<on|off>`, and the preload gives it to
 * `HyperionApi.developmentBuild`. W01's `mainWindowOptions` is to pass `!app.isPackaged`, a line
 * that lands with `src/main/mainWindow.ts` (W01.T4.b). A window without the switch reads a built
 * run, which offers no development panel. It imports nothing, so it is safe in either bundle.
 */

/** The switch carrying the answer. */
const DEVELOPMENT_BUILD_SWITCH = "--hyperion-development-build=";

/** The extra renderer argument that carries whether the client is a development build. */
export function developmentBuildSwitch(developmentBuild: boolean): string {
  return `${DEVELOPMENT_BUILD_SWITCH}${developmentBuild ? "on" : "off"}`;
}

/** Whether `argv`, the renderer's arguments, names a development build: only where its switch says `on`. */
export function developmentBuildFromArgv(argv: readonly string[]): boolean {
  return argv.includes(`${DEVELOPMENT_BUILD_SWITCH}on`);
}
