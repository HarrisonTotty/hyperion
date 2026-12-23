/**
 * What an ordinary launch's profile does to Electron (plan W01, Design notes 4, 5 and 8): points
 * `userData` at it before `ready`, takes its single-instance lock, raises its window for a second
 * launch, and holds the window's title, which names it.
 *
 * @remarks
 * Electron is reached through the narrow interfaces below, which `app` and a `BrowserWindow` meet,
 * so that each step is tested on fakes. The check launches use none of it: their scripts give each
 * a fresh `--user-data-dir`, and they take no lock, so that they run beside a client.
 */

import { resolveProfile, DEFAULT_PROFILE, USER_DATA_DIR_SWITCH } from "./profile";

/** The part of Electron's `app` a launch's profile reaches. */
export interface ProfileApp {
  getPath(name: "userData"): string;
  setPath(name: "userData", path: string): void;
  readonly commandLine: { hasSwitch(name: string): boolean };
  requestSingleInstanceLock(): boolean;
  exit(exitCode: number): void;
}

/** Where a launch's profile writes outside Electron: its directory, and its lines to stderr. */
export interface ProfileIo {
  /** Creates a directory and its parents, as `mkdirSync`'s `recursive` does. */
  readonly makeDirectory: (path: string) => void;
  /** Writes one line to stderr; the line has no newline of its own. */
  readonly writeError: (line: string) => void;
}

/**
 * Points `userData` at an ordinary launch's profile, before `ready`: Electron's own for `default`,
 * else `profiles/<name>/` inside it, created first, since `setPath` throws on a missing directory.
 *
 * @param requested - The name `--profile` gave, or `undefined` without it.
 * @returns The profile's name, or `undefined` once a clash with `--user-data-dir` has ended the
 * launch with exit 2.
 */
export function applyProfile(
  app: ProfileApp,
  requested: string | undefined,
  io: ProfileIo,
): string | undefined {
  const resolved = resolveProfile({
    profile: requested,
    userData: app.getPath("userData"),
    userDataSwitch: app.commandLine.hasSwitch(USER_DATA_DIR_SWITCH),
  });
  if (resolved.kind === "refused") {
    io.writeError(`error: ${resolved.reason}`);
    app.exit(2);
    return undefined;
  }
  if (resolved.name !== DEFAULT_PROFILE) {
    io.makeDirectory(resolved.userData);
    app.setPath("userData", resolved.userData);
  }
  return resolved.name;
}

/**
 * Takes the profile's single-instance lock, which Electron holds on `userData`, so after
 * {@link applyProfile}, and after a relaunch through XWayland has exited.
 *
 * @returns Whether this launch holds it; where another does, the launch has written a line to
 * stderr and ends with exit 0, and the holder raises its window at `second-instance`.
 */
export function takeProfileLock(
  app: Pick<ProfileApp, "requestSingleInstanceLock" | "exit">,
  profile: string,
  io: Pick<ProfileIo, "writeError">,
): boolean {
  if (app.requestSingleInstanceLock()) {
    return true;
  }
  io.writeError(`hyperion: the profile ${profile} is running already; raising its window`);
  app.exit(0);
  return false;
}

/** The part of a `BrowserWindow` whose title {@link holdTitle} holds. */
export interface TitledWindow {
  setTitle(title: string): void;
  on(event: "page-title-updated", listener: (event: { preventDefault(): void }) => void): unknown;
}

/** Keeps `window`'s title at `title`, over its page's `<title>` (Design note 8). */
export function holdTitle(window: TitledWindow, title: string): void {
  window.setTitle(title);
  window.on("page-title-updated", (event) => {
    event.preventDefault();
  });
}

/** The part of a `BrowserWindow` that {@link raiseWindow} brings to the front. */
export interface RaisedWindow {
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
}

/** Brings `window` to the front for a second launch of its profile: restored, shown and focused. */
export function raiseWindow(window: RaisedWindow): void {
  if (window.isMinimized()) {
    window.restore();
  }
  window.show();
  window.focus();
}
