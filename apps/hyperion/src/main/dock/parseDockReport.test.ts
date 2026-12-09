import { describe, expect, it } from "vitest";

import { MAX_REPORTED_PANELS, parseDockReport } from "./parseDockReport";

/** A development build's report: both test panels shown, and copy 2 of TEST PATTERN. */
const REPORT = {
  panels: [
    { id: "test-pattern", shown: true, available: true },
    { id: "list-test", shown: false, available: true },
    { id: "test-pattern:2", shown: true, available: true },
  ],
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
