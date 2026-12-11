/**
 * `settings.json` (plan W03, Design note 14): the client's settings, saved in its profile, which W03
 * writes first, through W01's profile store, with the interface scale alone.
 *
 * @remarks
 * Pure. A file of another version, or out of shape, reads as {@link DEFAULT_SETTINGS}, with the
 * reason for main's log line.
 */

import type { InterfaceScale } from "../preload/api";
import { isInterfaceScale } from "./interfaceScale";

/** `settings.json` as this version keeps it. */
export interface SettingsFile {
  readonly version: 1;
  readonly interfaceScale: InterfaceScale;
}

/** The settings of a profile with none: the interface scale at 100%. */
export const DEFAULT_SETTINGS: SettingsFile = { version: 1, interfaceScale: 1 };

/** `settings.json` read: the settings, and why the defaults stand in for a file that is there. */
export interface SettingsRead {
  readonly settings: SettingsFile;
  /** Why the file's value gave the defaults, or `null` where it read, or there was none. */
  readonly fault: string | null;
}

/** A member's value as the log names it: in JSON, or `none` where it is missing. */
function shown(value: unknown): string {
  return value === undefined ? "none" : JSON.stringify(value);
}

/** Reads `settings.json`'s parsed value, `undefined` for a missing file, as {@link SettingsRead}. */
export function readSettingsFile(value: unknown): SettingsRead {
  if (value === undefined) {
    return { settings: DEFAULT_SETTINGS, fault: null };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { settings: DEFAULT_SETTINGS, fault: "it is not an object" };
  }
  const version: unknown = Reflect.get(value, "version");
  if (version !== 1) {
    return {
      settings: DEFAULT_SETTINGS,
      fault: `its version is ${shown(version)}, not 1`,
    };
  }
  const interfaceScale: unknown = Reflect.get(value, "interfaceScale");
  if (!isInterfaceScale(interfaceScale)) {
    return {
      settings: DEFAULT_SETTINGS,
      fault: `its interface scale, ${shown(interfaceScale)}, is not one of the six`,
    };
  }
  return { settings: { version: 1, interfaceScale }, fault: null };
}

/** Reads `settings.json`'s parsed value: the defaults on any fault. */
export function parseSettingsFile(value: unknown): SettingsFile {
  return readSettingsFile(value).settings;
}
