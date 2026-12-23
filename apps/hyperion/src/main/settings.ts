/**
 * `settings.json` (plan W03, Design note 14): the client's settings, saved in its profile, which W03
 * writes first, through W01's profile store, with the interface scale alone.
 *
 * @remarks
 * A file of another version, or out of shape, reads as {@link DEFAULT_SETTINGS}, with the reason
 * for main's log line; {@link SettingsStore} keeps the settings in main and saves them.
 */

import type { InterfaceScale } from "../preload/api";
import { isInterfaceScale } from "./interfaceScale";
import type { ProfileStore } from "./profileStore";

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

/** What the settings' store needs of the profile store: `settings.json`'s read and its write. */
export type SettingsFileStore = Pick<ProfileStore, "read" | "write">;

/**
 * The client's settings in main (plan W03, Design note 14): `settings.json` read once, its fault
 * logged, and written through the profile store at each change of the interface scale.
 */
export class SettingsStore {
  readonly #store: SettingsFileStore;
  readonly #watches = new Set<() => void>();
  #settings: SettingsFile;

  /** Reads `settings.json` from `store`, logging through `log` why a file there gives the defaults. */
  constructor(store: SettingsFileStore, log: (line: string) => void) {
    this.#store = store;
    const read = readSettingsFile(store.read("settings.json"));
    if (read.fault !== null) {
      log(`settings: settings.json gives the defaults: ${read.fault}`);
    }
    this.#settings = read.settings;
  }

  /** The interface scale in force. */
  get interfaceScale(): InterfaceScale {
    return this.#settings.interfaceScale;
  }

  /**
   * Keeps `scale` and saves it, then tells each watch, as main's dispatch of View's items does
   * before it sends the command on: the main window's floor is set again at it.
   */
  setInterfaceScale(scale: InterfaceScale): void {
    this.#settings = { ...this.#settings, interfaceScale: scale };
    this.#store.write("settings.json", this.#settings);
    for (const changed of this.#watches) {
      changed();
    }
  }

  /**
   * Calls `changed` after each change of the interface scale.
   *
   * @returns The call that stops it.
   */
  watch(changed: () => void): () => void {
    const watch = (): void => {
      changed();
    };
    this.#watches.add(watch);
    return () => {
      this.#watches.delete(watch);
    };
  }
}
