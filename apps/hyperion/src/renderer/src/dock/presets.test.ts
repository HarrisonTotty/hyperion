import { describe, expect, it } from "vitest";

import type { DockviewNodeJson, PresetLayout, SavedPreset } from "../../../preload/api";
import { PANEL_CATALOGUE, parseInstanceId } from "./catalogue";
import { BUILT_IN_PRESET_NAMES } from "./presetNames";
import {
  BUILT_IN_PRESETS,
  CUSTOM_TITLE,
  DEFAULT_PRESET,
  MAX_USER_PRESETS,
  menuPresets,
  presetNameEntry,
} from "./presets";

/** A user's preset of `name`, its layout an empty dock. */
function preset(name: string): SavedPreset {
  return {
    name,
    layout: {
      dockview: {
        grid: {
          root: { type: "branch", data: [], size: 1000 },
          width: 1000,
          height: 1000,
          orientation: "HORIZONTAL",
        },
        panels: {},
      },
      hiddenPlaces: {},
    },
  };
}

/** Group IDs `g1`, `g2`, … in the order asked. */
function countingIds(): () => string {
  let next = 0;
  return () => {
    next += 1;
    return `g${String(next)}`;
  };
}

/** Every view the grid's groups hold, as instance IDs. */
function viewsOf(node: DockviewNodeJson): ReadonlyArray<string> {
  return node.type === "leaf" ? node.data.views : node.data.flatMap(viewsOf);
}

/** Every panel a layout names: its grid's views, its panels and its hidden places. */
function panelsNamed(layout: PresetLayout): ReadonlyArray<string> {
  return [
    ...viewsOf(layout.dockview.grid.root),
    ...Object.keys(layout.dockview.panels),
    ...Object.keys(layout.hiddenPlaces),
  ];
}

describe("the name a typed text enters", () => {
  it("upper-cases and trims a typed name", () => {
    expect(presetNameEntry("  helm   two ", [])).toEqual({ kind: "new", name: "HELM TWO" });
  });

  it("answers empty for an emptied name, not a refusal", () => {
    for (const text of ["", "   "]) {
      expect(presetNameEntry(text, [])).toEqual({ kind: "empty" });
    }
  });

  it("rejects CUSTOM and a built-in's name", () => {
    for (const text of ["custom", CUSTOM_TITLE, "default", DEFAULT_PRESET]) {
      expect(presetNameEntry(text, [])).toMatchObject({ kind: "rejected" });
    }
  });

  it("rejects a name past 24 characters or outside A–Z, digits, spaces and hyphens", () => {
    expect([presetNameEntry("a".repeat(25), []), presetNameEntry("helm_2", [])]).toEqual([
      { kind: "rejected", reason: "at most 24 characters, 25 given" },
      { kind: "rejected", reason: "use A–Z, 0–9, spaces and hyphens" },
    ]);
  });

  it("rejects a seventeenth preset", () => {
    const user = Array.from({ length: MAX_USER_PRESETS }, (_, index) =>
      preset(`HELM ${String(index)}`),
    );

    expect(presetNameEntry("navigation", user)).toEqual({
      kind: "rejected",
      reason: "a profile keeps 16 layouts; delete one first",
    });
  });

  it("still lets a name replace one of sixteen presets", () => {
    const user = Array.from({ length: MAX_USER_PRESETS }, (_, index) =>
      preset(`HELM ${String(index)}`),
    );

    expect(presetNameEntry("helm 3", user)).toEqual({ kind: "replaces", name: "HELM 3" });
  });

  it("refuses characters outside A–Z for their characters, not their length", () => {
    // Thirteen emoji, 26 UTF-16 units: the fault is the characters.
    expect(presetNameEntry("\u{1F680}".repeat(13), [])).toEqual({
      kind: "rejected",
      reason: "use A–Z, 0–9, spaces and hyphens",
    });
  });

  it("refuses a letter outside A–Z as it is typed, before it is upper-cased", () => {
    for (const text of ["straße", "\uFB01le", "\u017Fun"]) {
      expect(presetNameEntry(text, [])).toEqual({
        kind: "rejected",
        reason: "use A–Z, 0–9, spaces and hyphens",
      });
    }
  });

  it("names the preset a name replaces", () => {
    expect(presetNameEntry("helm", [preset("NAV"), preset("HELM")])).toEqual({
      kind: "replaces",
      name: "HELM",
    });
  });
});

describe("the presets Station Layouts lists", () => {
  it("lists the built-ins first, then the user's alphabetically", () => {
    expect(menuPresets([preset("TACTICAL"), preset("HELM 2"), preset("ENGINEERING")])).toEqual([
      { name: DEFAULT_PRESET, builtIn: true },
      { name: "ENGINEERING", builtIn: false },
      { name: "HELM 2", builtIn: false },
      { name: "TACTICAL", builtIn: false },
    ]);
  });
});

describe("the built-in presets", () => {
  it("holds every built-in to the catalogue's panels", () => {
    const every = PANEL_CATALOGUE.map(({ id }) => id);
    for (const builtIn of BUILT_IN_PRESETS) {
      for (const named of panelsNamed(builtIn.layout(every, countingIds()))) {
        expect(parseInstanceId(named)).not.toBeNull();
      }
      // A build that offers no panel gets an empty dock from it, never a panel it doesn't hold.
      expect(panelsNamed(builtIn.layout([], countingIds()))).toEqual([]);
    }
  });

  it("names the built-ins as BUILT_IN_PRESET_NAMES does", () => {
    expect(BUILT_IN_PRESETS.map(({ name }) => name)).toEqual(BUILT_IN_PRESET_NAMES);
  });

  it("builds DEFAULT as the default layout with no hidden places", () => {
    const [builtIn] = BUILT_IN_PRESETS;
    const layout = builtIn?.layout(["test-pattern", "list-test"], countingIds());

    expect([
      builtIn?.name,
      layout?.hiddenPlaces,
      Object.keys(layout?.dockview.panels ?? {}),
    ]).toEqual([DEFAULT_PRESET, {}, ["test-pattern", "list-test"]]);
  });
});
