import { describe, expect, it } from "vitest";

import type { DockReport } from "../../preload/api";
import { INSTRUMENT_PANELS_LABEL, instrumentPanelsMenu } from "./instrumentPanels";
import type { MenuEntry, MenuSubmenu } from "./template";

/** A development build's dock: both test panels shown, and copies 2 and 4 of TEST PATTERN. */
const REPORT: DockReport = {
  panels: [
    { id: "test-pattern", shown: true, available: true },
    { id: "list-test", shown: true, available: true },
    { id: "test-pattern:4", shown: true, available: true },
    { id: "test-pattern:2", shown: true, available: true },
  ],
  popouts: [],
  locked: false,
  presets: [],
  activePreset: null,
  hasPrevious: false,
};

/** A built run's dock: neither test panel offered. */
const NONE_AVAILABLE: DockReport = {
  panels: [
    { id: "test-pattern", shown: false, available: false },
    { id: "list-test", shown: false, available: false },
  ],
  popouts: [],
  locked: false,
  presets: [],
  activePreset: null,
  hasPrevious: false,
};

/** An entry as one line: a submenu's label, or a checkbox's mark, label and command. */
function line(entry: MenuEntry): string {
  let text: string;
  switch (entry.kind) {
    case "submenu":
      text = `${entry.label} ▸`;
      break;
    case "checkbox":
    case "radio":
      text = `${entry.checked ? "☑" : "☐"} ${entry.label} ${JSON.stringify(entry.action)}`;
      break;
    case "action":
      text = `${entry.label}${entry.enabled ? "" : " (disabled)"} ${JSON.stringify(entry.action)}`;
      break;
    case "role":
    case "separator":
      text = entry.kind;
      break;
  }
  return text;
}

/** The submenus of a menu. */
function submenus(menu: MenuSubmenu): ReadonlyArray<MenuSubmenu> {
  return menu.entries.filter((entry): entry is MenuSubmenu => entry.kind === "submenu");
}

describe("View > Instrument Panels", () => {
  it("shows Debug only in a development build", () => {
    expect([
      submenus(instrumentPanelsMenu(REPORT, true, false)).map((each) => each.label),
      submenus(instrumentPanelsMenu(REPORT, false, false)).map((each) => each.label),
    ]).toEqual([["Debug"], []]);
  });

  it("puts a shown further copy's checkbox below its panel's, then New TEST PATTERN", () => {
    const debug = submenus(instrumentPanelsMenu(REPORT, true, false))[0];

    expect(debug?.entries.map(line)).toEqual([
      '☑ TEST PATTERN {"kind":"command","command":{"kind":"toggle-panel","panel":"test-pattern"}}',
      '☑ TEST PATTERN 2 {"kind":"command","command":{"kind":"toggle-panel","panel":"test-pattern:2"}}',
      '☑ TEST PATTERN 4 {"kind":"command","command":{"kind":"toggle-panel","panel":"test-pattern:4"}}',
      'New TEST PATTERN {"kind":"command","command":{"kind":"new-copy","panel":"test-pattern"}}',
      '☑ LIST TEST {"kind":"command","command":{"kind":"toggle-panel","panel":"list-test"}}',
    ]);
  });

  it("disables Instrument Panels before the first report", () => {
    expect(instrumentPanelsMenu(null, true, false)).toEqual({
      kind: "submenu",
      label: INSTRUMENT_PANELS_LABEL,
      enabled: false,
      entries: [],
    });
  });

  it("unchecks a hidden panel", () => {
    const hidden: DockReport = {
      panels: [
        { id: "test-pattern", shown: false, available: true },
        { id: "list-test", shown: true, available: true },
      ],
      popouts: [],
      locked: false,
      presets: [],
      activePreset: null,
      hasPrevious: false,
    };
    const debug = submenus(instrumentPanelsMenu(hidden, true, false))[0];

    expect(debug?.entries.map(line)[0]).toMatch(/^☐ TEST PATTERN \{/u);
  });

  it("disables New at the cap", () => {
    const full: DockReport = {
      panels: [
        { id: "test-pattern", shown: true, available: true },
        { id: "list-test", shown: true, available: true },
        ...[2, 3, 4, 5, 6, 7, 8, 9].map((copy) => ({
          id: `test-pattern:${String(copy)}`,
          shown: true,
          available: true,
        })),
      ],
      popouts: [],
      locked: false,
      presets: [],
      activePreset: null,
      hasPrevious: false,
    };
    const debug = submenus(instrumentPanelsMenu(full, true, false))[0];

    expect(debug?.entries.map(line).find((each) => each.startsWith("New"))).toMatch(
      /^New TEST PATTERN \(disabled\)/u,
    );
  });

  it("leaves out a category with no available panel", () => {
    expect(instrumentPanelsMenu(NONE_AVAILABLE, true, false).entries).toEqual([]);
  });

  it("disables every panel's item while locked, New included", () => {
    const debug = submenus(instrumentPanelsMenu(REPORT, true, true))[0];

    expect(
      debug?.entries.map((entry) => [line(entry), "enabled" in entry && entry.enabled]),
    ).toEqual([
      [
        '☑ TEST PATTERN {"kind":"command","command":{"kind":"toggle-panel","panel":"test-pattern"}}',
        false,
      ],
      [
        '☑ TEST PATTERN 2 {"kind":"command","command":{"kind":"toggle-panel","panel":"test-pattern:2"}}',
        false,
      ],
      [
        '☑ TEST PATTERN 4 {"kind":"command","command":{"kind":"toggle-panel","panel":"test-pattern:4"}}',
        false,
      ],
      [
        'New TEST PATTERN (disabled) {"kind":"command","command":{"kind":"new-copy","panel":"test-pattern"}}',
        false,
      ],
      [
        '☑ LIST TEST {"kind":"command","command":{"kind":"toggle-panel","panel":"list-test"}}',
        false,
      ],
    ]);
  });

  it("keeps its submenus open while locked, so that the checks still say what is shown", () => {
    const locked = instrumentPanelsMenu(REPORT, true, true);

    expect([locked.enabled, submenus(locked).map((each) => each.enabled)]).toEqual([
      true,
      [undefined],
    ]);
  });

  it("stands disabled where no panel can be shown", () => {
    expect(instrumentPanelsMenu(NONE_AVAILABLE, true, false).enabled).toBe(false);
  });
});
