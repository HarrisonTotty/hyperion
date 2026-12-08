/**
 * The launch's profile (`--profile <NAME>`), which gives it a `userData` directory of its own.
 *
 * @remarks
 * Plan W01, Design note 4. Each profile keeps its own layout, presets, lock and window bounds, and
 * its own Chromium stores, since `sessionData`, where Chromium keeps them and its GPU caches,
 * follows `userData` unless set itself. `default`, or no `--profile`, keeps Electron's `userData`;
 * another name takes `profiles/<name>/` inside it. Chromium's `--user-data-dir`, which Electron
 * applies before the main script runs, wins: alone it is the `default` profile's directory, beside
 * `--profile` a clash. Electron holds the single-instance lock on `userData`, so the lock is a
 * profile's (Design note 5). Pure: `index.ts` creates the directory and sets the path.
 */

import { join } from "node:path";

/** The profile of a launch without `--profile`, which keeps Electron's own `userData`. */
export const DEFAULT_PROFILE = "default";

/** The directory inside Electron's `userData` that holds each other profile's own. */
export const PROFILES_DIR_NAME = "profiles";

/** Chromium's switch naming its user data directory, which Electron takes as `userData`. */
export const USER_DATA_DIR_SWITCH = "user-data-dir";

/** The longest profile name, in characters. */
const MAX_NAME_LENGTH = 32;

/** Lower-case letters, digits and hyphens, starting and ending with a letter or digit. */
const NAME_PATTERN = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/**
 * The names Windows reserves for its devices, which no file or directory may take whatever its
 * case (Microsoft's "Naming Files, Paths, and Namespaces"), in the letters a name may hold.
 */
const WINDOWS_DEVICE_NAMES: ReadonlySet<string> = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  ...Array.from({ length: 10 }, (_, digit) => `com${String(digit)}`),
  ...Array.from({ length: 10 }, (_, digit) => `lpt${String(digit)}`),
]);

/** A `--profile` name read: the name, or why it is refused. */
export type ProfileNameRead =
  | { readonly kind: "name"; readonly name: string }
  | { readonly kind: "refused"; readonly reason: string };

/**
 * Reads a profile's name, as `--profile` gives it.
 *
 * @remarks
 * Lower case alone, since macOS's and Windows' file systems ignore case, so that two names never
 * share one directory.
 */
export function parseProfileName(text: string): ProfileNameRead {
  if (text.length > MAX_NAME_LENGTH || !NAME_PATTERN.test(text)) {
    return {
      kind: "refused",
      reason: `a profile's name is 1 to ${String(MAX_NAME_LENGTH)} lower-case letters, digits and hyphens, starting and ending with a letter or digit`,
    };
  }
  if (WINDOWS_DEVICE_NAMES.has(text)) {
    return {
      kind: "refused",
      reason: `${text} names a Windows device, which no directory may be called`,
    };
  }
  return { kind: "name", name: text };
}

/** What a launch's profile is resolved from, read before `ready`. */
export interface ProfileLaunch {
  /** The name `--profile` gave, or `undefined` without it. */
  readonly profile: string | undefined;
  /** Electron's `userData` before any `setPath`: its own, or `--user-data-dir`'s. */
  readonly userData: string;
  /** Whether Chromium's `--user-data-dir` was given. */
  readonly userDataSwitch: boolean;
}

/** A launch's profile, or why the launch is refused. */
export type ProfileResolution =
  | {
      readonly kind: "profile";
      readonly name: string;
      /** The profile's `userData` directory, which a profile other than `default` must create. */
      readonly userData: string;
    }
  | { readonly kind: "refused"; readonly reason: string };

/** The launch's profile and its `userData` directory, or the refusal of a clash or a bad name. */
export function resolveProfile(launch: ProfileLaunch): ProfileResolution {
  if (launch.profile === undefined) {
    return { kind: "profile", name: DEFAULT_PROFILE, userData: launch.userData };
  }
  if (launch.userDataSwitch) {
    return {
      kind: "refused",
      reason: `--profile and --${USER_DATA_DIR_SWITCH} both name the launch's directory; give one`,
    };
  }
  const read = parseProfileName(launch.profile);
  if (read.kind === "refused") {
    return { kind: "refused", reason: `--profile ${launch.profile}: ${read.reason}` };
  }
  return read.name === DEFAULT_PROFILE
    ? { kind: "profile", name: DEFAULT_PROFILE, userData: launch.userData }
    : {
        kind: "profile",
        name: read.name,
        userData: join(launch.userData, PROFILES_DIR_NAME, read.name),
      };
}

/**
 * A window's title for `profile`: `title` alone for `default`, else `title — <profile>`, so that
 * two clients on one screen can be told apart.
 */
export function profileTitle(title: string, profile: string): string {
  return profile === DEFAULT_PROFILE ? title : `${title} — ${profile}`;
}
