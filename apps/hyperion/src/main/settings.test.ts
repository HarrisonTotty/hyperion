import { describe, expect, it } from "vitest";

import {
  DEFAULT_SETTINGS,
  parseSettingsFile,
  readSettingsFile,
  type SettingsFileStore,
  SettingsStore,
} from "./settings";

describe("settings.json (plan W03, Design note 14)", () => {
  it("reads a saved scale", () => {
    expect(parseSettingsFile({ version: 1, interfaceScale: 1.25 })).toEqual({
      version: 1,
      interfaceScale: 1.25,
    });
  });

  it("reads another version or scale as the defaults", () => {
    const read = [
      { version: 2, interfaceScale: 1.25 },
      { version: 1, interfaceScale: 1.2 },
      { version: 1 },
      [1],
      "settings",
    ].map(readSettingsFile);

    expect(read).toEqual([
      { settings: DEFAULT_SETTINGS, fault: "its version is 2, not 1" },
      { settings: DEFAULT_SETTINGS, fault: "its interface scale, 1.2, is not one of the six" },
      { settings: DEFAULT_SETTINGS, fault: "its interface scale, none, is not one of the six" },
      { settings: DEFAULT_SETTINGS, fault: "it is not an object" },
      { settings: DEFAULT_SETTINGS, fault: "it is not an object" },
    ]);
  });
});

/** A profile store holding `settings.json` as `value`, recording each write. */
function storeHolding(value: unknown): {
  readonly store: SettingsFileStore;
  readonly written: unknown[];
} {
  const written: unknown[] = [];
  return {
    store: {
      read: () => value,
      write: (_file, next) => {
        written.push(next);
      },
    },
    written,
  };
}

describe("the settings' store in main (plan W03, Design note 14)", () => {
  it("reads the saved scale", () => {
    const { store } = storeHolding({ version: 1, interfaceScale: 0.9 });

    expect(new SettingsStore(store, () => {}).interfaceScale).toBe(0.9);
  });

  it("logs a file it can't read and stands at 100%", () => {
    const { store } = storeHolding({ version: 1, interfaceScale: "large" });
    const logged: string[] = [];

    const settings = new SettingsStore(store, (line) => {
      logged.push(line);
    });

    expect([settings.interfaceScale, logged]).toEqual([
      1,
      [
        'settings: settings.json gives the defaults: its interface scale, "large", is not one of the six',
      ],
    ]);
  });

  it("saves a new scale to settings.json, then tells its watches", () => {
    const { store, written } = storeHolding(undefined);
    const settings = new SettingsStore(store, () => {});
    const told: Array<readonly [number, number]> = [];
    settings.watch(() => {
      told.push([settings.interfaceScale, written.length]);
    });

    settings.setInterfaceScale(1.25);

    expect([written, told]).toEqual([[{ version: 1, interfaceScale: 1.25 }], [[1.25, 1]]]);
  });
});
