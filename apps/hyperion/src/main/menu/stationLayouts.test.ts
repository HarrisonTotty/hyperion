import { describe, expect, it } from "vitest";

import type { DockReport } from "../../preload/api";
import { layoutFileItems, STATION_LAYOUTS_LABEL, stationLayoutsMenu } from "./stationLayouts";
import type { MenuEntry, MenuRadioItem } from "./template";

/** A dock on `DEFAULT`, the profile holding `HELM` and `SCIENCE`, a previous layout kept. */
const REPORT: DockReport = {
  panels: [
    { id: "test-pattern", shown: true, available: true },
    { id: "list-test", shown: true, available: true },
  ],
  popouts: [],
  locked: false,
  presets: [
    { name: "DEFAULT", builtIn: true },
    { name: "HELM", builtIn: false },
    { name: "SCIENCE", builtIn: false },
  ],
  activePreset: "DEFAULT",
  hasPrevious: true,
};

/** An entry as one line: its kind's mark, its label, its command, and `(disabled)` where it is. */
function line(entry: MenuEntry): string {
  let text: string;
  switch (entry.kind) {
    case "radio":
    case "checkbox":
      text = `${entry.checked ? "◉" : "○"} ${entry.label} ${JSON.stringify(entry.action)}`;
      break;
    case "action":
      text = `${entry.label} ${JSON.stringify(entry.action)}`;
      break;
    case "submenu":
      text = `${entry.label} ▸`;
      break;
    case "role":
    case "separator":
      text = entry.kind;
      break;
  }
  return "enabled" in entry && !entry.enabled ? `${text} (disabled)` : text;
}

/** The submenu's radio items. */
function radios(entries: ReadonlyArray<MenuEntry>): ReadonlyArray<MenuRadioItem> {
  return entries.filter((entry): entry is MenuRadioItem => entry.kind === "radio");
}

describe("View > Station Layouts", () => {
  it("lists the presets as one group of adjacent radio items", () => {
    expect(stationLayoutsMenu(REPORT, false).entries.map(line)).toEqual([
      '◉ DEFAULT {"kind":"command","command":{"kind":"apply-preset","name":"DEFAULT"}}',
      '○ HELM {"kind":"command","command":{"kind":"apply-preset","name":"HELM"}}',
      '○ SCIENCE {"kind":"command","command":{"kind":"apply-preset","name":"SCIENCE"}}',
      "separator",
      'Save Layout As… {"kind":"command","command":{"kind":"save-preset"}}',
      'Delete Layout… {"kind":"command","command":{"kind":"delete-preset"}}',
      "separator",
      'Reset to Default {"kind":"command","command":{"kind":"reset-layout"}}',
      'Restore Previous Layout {"kind":"command","command":{"kind":"restore-previous"}}',
    ]);
  });

  it("checks the active preset", () => {
    const helm = stationLayoutsMenu({ ...REPORT, activePreset: "HELM" }, false);

    expect(radios(helm.entries).map((each) => [each.label, each.checked])).toEqual([
      ["DEFAULT", false],
      ["HELM", true],
      ["SCIENCE", false],
    ]);
  });

  it("checks none while the layout is CUSTOM", () => {
    const custom = stationLayoutsMenu({ ...REPORT, activePreset: null }, false);

    expect(radios(custom.entries).some((each) => each.checked)).toBe(false);
  });

  it("disables the submenu before the first report", () => {
    expect(stationLayoutsMenu(null, false)).toEqual({
      kind: "submenu",
      label: STATION_LAYOUTS_LABEL,
      enabled: false,
      entries: [],
    });
  });

  it("disables Restore Previous Layout while none is kept", () => {
    const none = stationLayoutsMenu({ ...REPORT, hasPrevious: false }, false);

    expect(none.entries.map(line).at(-1)).toBe(
      'Restore Previous Layout {"kind":"command","command":{"kind":"restore-previous"}} (disabled)',
    );
  });

  it("disables Delete Layout while the user has no preset", () => {
    const builtInsAlone = stationLayoutsMenu(
      { ...REPORT, presets: [{ name: "DEFAULT", builtIn: true }] },
      false,
    );

    expect(builtInsAlone.entries.map(line)).toContain(
      'Delete Layout… {"kind":"command","command":{"kind":"delete-preset"}} (disabled)',
    );
  });

  it("keeps Save Layout As and Delete Layout offered while locked", () => {
    const entries = new Set(stationLayoutsMenu(REPORT, true).entries.map(line));

    expect([
      entries.has('Save Layout As… {"kind":"command","command":{"kind":"save-preset"}}'),
      entries.has('Delete Layout… {"kind":"command","command":{"kind":"delete-preset"}}'),
    ]).toEqual([true, true]);
  });

  it("disables the presets, Reset and Restore Previous while locked", () => {
    const locked = stationLayoutsMenu(REPORT, true);

    // The submenu stays open (the README's correction): W06.T5's saving and deleting stay offered.
    expect([locked.enabled, locked.entries.map(line)]).toEqual([
      undefined,
      [
        '◉ DEFAULT {"kind":"command","command":{"kind":"apply-preset","name":"DEFAULT"}} (disabled)',
        '○ HELM {"kind":"command","command":{"kind":"apply-preset","name":"HELM"}} (disabled)',
        '○ SCIENCE {"kind":"command","command":{"kind":"apply-preset","name":"SCIENCE"}} (disabled)',
        "separator",
        'Save Layout As… {"kind":"command","command":{"kind":"save-preset"}}',
        'Delete Layout… {"kind":"command","command":{"kind":"delete-preset"}}',
        "separator",
        'Reset to Default {"kind":"command","command":{"kind":"reset-layout"}} (disabled)',
        'Restore Previous Layout {"kind":"command","command":{"kind":"restore-previous"}} (disabled)',
      ],
    ]);
  });
});

describe("File > Import Layout and Export Layout (plan W06, W06.T6)", () => {
  it("sends import-layout and export-layout", () => {
    expect(layoutFileItems(REPORT, false).map(line)).toEqual([
      'Import Layout… {"kind":"command","command":{"kind":"import-layout"}}',
      'Export Layout… {"kind":"command","command":{"kind":"export-layout"}}',
    ]);
  });

  it("disables Import Layout while locked and keeps Export Layout offered", () => {
    expect(layoutFileItems(REPORT, true).map(line)).toEqual([
      'Import Layout… {"kind":"command","command":{"kind":"import-layout"}} (disabled)',
      'Export Layout… {"kind":"command","command":{"kind":"export-layout"}}',
    ]);
  });

  it("disables both before the first report", () => {
    expect(
      layoutFileItems(null, false)
        .map(line)
        .every((each) => each.endsWith("(disabled)")),
    ).toBe(true);
  });
});
