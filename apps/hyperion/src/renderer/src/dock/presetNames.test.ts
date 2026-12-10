import { describe, expect, it } from "vitest";

import { BUILT_IN_PRESET_NAMES, CUSTOM_TITLE, isPresetName } from "./presetNames";

describe("a preset's name", () => {
  it("takes the built-ins' names as names", () => {
    for (const name of [
      ...BUILT_IN_PRESET_NAMES,
      CUSTOM_TITLE,
      "HELM 2",
      "NAV-A",
      "9",
      "A".repeat(24),
    ]) {
      expect(isPresetName(name)).toBe(true);
    }
  });

  it("refuses a lower-case letter, a character outside A–Z, digits, spaces and hyphens, and a 25th character", () => {
    for (const name of [
      "",
      "Helm",
      "HELM_2",
      "HELM.2",
      "HELM/2",
      "ÉTOILE",
      "HELM\t2",
      " HELM",
      "HELM ",
      "HELM  2",
      "A".repeat(25),
    ]) {
      expect(isPresetName(name)).toBe(false);
    }
  });
});
