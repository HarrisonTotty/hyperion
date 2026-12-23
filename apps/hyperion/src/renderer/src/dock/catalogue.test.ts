import { describe, expect, it } from "vitest";

import {
  MAX_PANEL_COPIES,
  PANEL_CATALOGUE,
  instanceId,
  nextCopy,
  panelAvailable,
  parseInstanceId,
} from "./catalogue";

describe("the panel catalogue", () => {
  it("gives every panel a unique ID and a unique upper-case title", () => {
    const ids = PANEL_CATALOGUE.map((entry) => entry.id);
    const titles = PANEL_CATALOGUE.map((entry) => entry.title);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(titles).size).toBe(titles.length);
    for (const title of titles) {
      expect(title).toBe(title.toUpperCase());
      expect(title).toBe(title.trim());
      // A further copy's title adds its number, so no panel's own title may end in one.
      expect(title).not.toMatch(/\d$/u);
    }
  });

  it("reads only the instance-ID grammar", () => {
    expect(parseInstanceId("test-pattern")).toEqual({ panel: "test-pattern", copy: 1 });
    expect(parseInstanceId("test-pattern:2")).toEqual({ panel: "test-pattern", copy: 2 });
    expect(parseInstanceId(`test-pattern:${MAX_PANEL_COPIES}`)).toEqual({
      panel: "test-pattern",
      copy: MAX_PANEL_COPIES,
    });
    expect(parseInstanceId(instanceId("test-pattern", 3))).toEqual({
      panel: "test-pattern",
      copy: 3,
    });
    for (const entry of PANEL_CATALOGUE) {
      expect(parseInstanceId(entry.id)).toEqual({ panel: entry.id, copy: 1 });
    }
    for (const text of [
      "",
      "test-pattern:1",
      `test-pattern:${MAX_PANEL_COPIES + 1}`,
      "test-pattern:02",
      "test-pattern:",
      "test-pattern:2:3",
      ":2",
      " test-pattern",
      "TEST-PATTERN",
      "unknown",
      "unknown:2",
      "constructor",
      "__proto__",
    ]) {
      expect({ text, parsed: parseInstanceId(text) }).toEqual({ text, parsed: null });
    }
  });

  it("refuses a copy outside 1 to 9", () => {
    for (const copy of [0, MAX_PANEL_COPIES + 1, 2.5]) {
      expect(() => instanceId("test-pattern", copy)).toThrow(RangeError);
    }
  });

  it("takes the lowest free copy from 2", () => {
    expect(nextCopy("test-pattern", new Set())).toBe(2);
    expect(nextCopy("test-pattern", new Set(["test-pattern"]))).toBe(2);
    expect(
      nextCopy("test-pattern", new Set(["test-pattern", "test-pattern:2", "test-pattern:4"])),
    ).toBe(3);
  });

  it("offers no copy past the cap", () => {
    const furtherCopies = Array.from({ length: MAX_PANEL_COPIES - 1 }, (_, index) =>
      instanceId("test-pattern", index + 2),
    );
    expect(nextCopy("test-pattern", new Set(["test-pattern", ...furtherCopies]))).toBeNull();
    expect(nextCopy("list-test", new Set())).toBeNull();
  });

  it("offers a development panel only in a development build", () => {
    expect(panelAvailable({ build: "development" }, true)).toBe(true);
    expect(panelAvailable({ build: "development" }, false)).toBe(false);
    expect(panelAvailable({ build: "all" }, false)).toBe(true);
    for (const entry of PANEL_CATALOGUE) {
      expect(panelAvailable(entry, false)).toBe(false);
      expect(panelAvailable(entry, true)).toBe(true);
    }
  });
});
