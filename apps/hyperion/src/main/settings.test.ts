import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, parseSettingsFile, readSettingsFile } from "./settings";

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
