import { describe, expect, it } from "vitest";

import { MAX_REPORTED_PANELS, MAX_REPORTED_PRESETS, parseDockReport } from "./parseDockReport";

/**
 * A development build's report: both test panels shown, and copy 2 of TEST PATTERN; `DEFAULT` and a
 * preset of the profile's own, `DEFAULT` active, and no previous layout.
 */
const REPORT = {
  panels: [
    { id: "test-pattern", shown: true, available: true },
    { id: "list-test", shown: false, available: true },
    { id: "test-pattern:2", shown: true, available: true },
  ],
  popouts: [],
  locked: false,
  presets: [
    { name: "DEFAULT", builtIn: true },
    { name: "HELM", builtIn: false },
  ],
  activePreset: "DEFAULT",
  hasPrevious: false,
};

/** The report with its panels replaced by `panels`. */
function withPanels(panels: unknown): unknown {
  return { ...REPORT, panels };
}

/** Why a report is refused, or `accepted`. */
function verdict(value: unknown): string {
  const read = parseDockReport(value);
  return read.kind === "refused" ? read.reason : "accepted";
}

describe("the dock's report", () => {
  it("reads a report the dock sends, leaving out the members it doesn't know", () => {
    expect(parseDockReport({ ...REPORT, lockedLater: true })).toEqual({
      kind: "report",
      report: REPORT,
    });
  });

  it("refuses an unknown panel, a malformed ID, a duplicate and an over-long list", () => {
    const first = REPORT.panels[0];
    const many = Array.from({ length: MAX_REPORTED_PANELS + 1 }, (_, n) => ({
      id: `test-pattern:${String((n % 8) + 2)}`,
      shown: true,
      available: true,
    }));

    expect([
      verdict(
        withPanels([...REPORT.panels, { id: "no-such-panel", shown: false, available: false }]),
      ),
      verdict(withPanels([{ id: "test-pattern:1", shown: true, available: true }])),
      verdict(withPanels([{ id: "test-pattern:10", shown: true, available: true }])),
      verdict(withPanels([{ id: "list-test:2", shown: true, available: true }])),
      verdict(withPanels([first, first])),
      verdict(withPanels(many)),
    ]).toEqual([
      "panel 3's ID \"no-such-panel\" names no panel's copy",
      "panel 0's ID \"test-pattern:1\" names no panel's copy",
      "panel 0's ID \"test-pattern:10\" names no panel's copy",
      "list-test:2 is a further copy of a panel that allows one",
      "it lists test-pattern twice",
      `it lists ${String(MAX_REPORTED_PANELS + 1)} panels, more than the ${String(MAX_REPORTED_PANELS)} there can be`,
    ]);
  });

  it("reads the report's lock", () => {
    expect(parseDockReport({ ...REPORT, locked: true })).toEqual({
      kind: "report",
      report: { ...REPORT, locked: true },
    });
  });

  it("refuses a report without its lock", () => {
    const { locked: _locked, ...unlocked } = REPORT;
    for (const report of [unlocked, { ...REPORT, locked: "false" }]) {
      expect(parseDockReport(report)).toEqual({
        kind: "refused",
        reason: "it has no lock, true or false",
      });
    }
  });

  it("refuses a report out of shape", () => {
    expect([
      verdict(null),
      verdict([]),
      verdict({}),
      verdict(withPanels([{ id: "list-test", shown: "yes", available: true }])),
      verdict(withPanels(["list-test"])),
      verdict(withPanels([{ id: 4, shown: true, available: true }])),
    ]).toEqual([
      "it is not an object",
      "it is not an object",
      "it has no list of panels",
      "list-test's shown and available are not both true or false",
      "panel 0 is not an object",
      "panel 0 has no ID",
    ]);
  });
});

describe("the report's presets (plan W06, W06.T4)", () => {
  it("refuses a report whose active preset is not among its presets", () => {
    expect([
      verdict({ ...REPORT, activePreset: "SCIENCE" }),
      verdict({ ...REPORT, activePreset: 4 }),
      verdict({ ...REPORT, activePreset: null }),
    ]).toEqual([
      "its active preset is not among its presets",
      "its active preset is not among its presets",
      "accepted",
    ]);
  });

  it("refuses a preset without a name of the rule or its built-in mark, a duplicate and an over-long list", () => {
    const many = Array.from({ length: MAX_REPORTED_PRESETS + 1 }, (_, n) => ({
      name: `LAYOUT ${String(n)}`,
      builtIn: false,
    }));
    const presets = (list: unknown): unknown => ({ ...REPORT, presets: list, activePreset: null });

    expect([
      verdict(presets([{ name: "helm", builtIn: false }])),
      verdict(presets([{ builtIn: false }])),
      verdict(presets([{ name: "HELM", builtIn: "no" }])),
      verdict(presets([REPORT.presets[1], REPORT.presets[1]])),
      verdict(presets(many)),
      verdict(presets("HELM")),
    ]).toEqual([
      "preset 0 has no name of the preset rule",
      "preset 0 has no name of the preset rule",
      "preset HELM is not built in, true or false",
      "it lists the preset HELM twice",
      `it lists ${String(MAX_REPORTED_PRESETS + 1)} presets, more than the ${String(MAX_REPORTED_PRESETS)} there can be`,
      "it has no list of presets",
    ]);
  });

  it("refuses a report that doesn't say whether a previous layout is kept", () => {
    expect(verdict({ ...REPORT, hasPrevious: "yes" })).toBe(
      "it doesn't say whether a previous layout is kept",
    );
  });
});

describe("the report's popouts (plan W03, W03.T6)", () => {
  /** Two popouts of the first dock, by their windows' names. */
  const POPOUTS = [
    {
      name: "1-9b2e4f60-3c1d-4a8e-b5f7-0d6c2a1e8f43",
      minimumPx: { width: 384, height: 352 },
    },
    { name: "1-0f2c3b4a-5d6e-4f70-8192-a3b4c5d6e7f8", minimumPx: { width: 256, height: 192 } },
  ];

  it("reads each popout's name and minimum", () => {
    expect(parseDockReport({ ...REPORT, popouts: POPOUTS })).toEqual({
      kind: "report",
      report: { ...REPORT, popouts: POPOUTS },
    });
  });

  it("refuses a popout without a popout's name or a minimum of two lengths, a duplicate and an over-long list", () => {
    const [first] = POPOUTS;
    const withPopouts = (popouts: unknown): unknown => ({ ...REPORT, popouts });

    expect([
      verdict({ panels: REPORT.panels }),
      verdict(withPopouts([{ ...first, name: "main" }])),
      verdict(withPopouts([{ ...first, minimumPx: { width: Number.NaN, height: 352 } }])),
      verdict(withPopouts([{ ...first, minimumPx: { width: 384, height: -1 } }])),
      verdict(withPopouts([{ ...first, minimumPx: { width: 16_385, height: 352 } }])),
      verdict(withPopouts([{ name: first?.name }])),
      verdict(withPopouts([first, first])),
      verdict(withPopouts([null])),
      verdict(withPopouts(Array.from({ length: MAX_REPORTED_PANELS + 1 }, () => first))),
    ]).toEqual([
      "it has no list of popouts",
      "popout 0 has no popout's name",
      `popout "${first?.name ?? ""}"'s minimum is not two lengths of 0 to 16384 px`,
      `popout "${first?.name ?? ""}"'s minimum is not two lengths of 0 to 16384 px`,
      `popout "${first?.name ?? ""}"'s minimum is not two lengths of 0 to 16384 px`,
      `popout "${first?.name ?? ""}" has no minimum`,
      `it lists the popout ${first?.name ?? ""} twice`,
      "popout 0 is not an object",
      `it lists ${String(MAX_REPORTED_PANELS + 1)} popouts, more than the ${String(MAX_REPORTED_PANELS)} there can be`,
    ]);
  });
});
