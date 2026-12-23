import { describe, expect, it } from "vitest";

import type { PresetsWrite, SavedPreset } from "../../preload/api";
import { changed, DOCK_WROTE, GROUPS, PLACE } from "../fixtures/dockLayout";
import type { ProfileFile } from "../profileStore";
import { parsePresets, PresetStore, presetsFileText } from "./presets";

/** A development build, which offers the test panels. */
const DEVELOPMENT = { developmentBuild: true } as const;

/** A built run, which offers none of them. */
const BUILT = { developmentBuild: false } as const;

/** A preset of `name` holding the layout the dock wrote, `LIST TEST` hidden beside it. */
function preset(name: string): SavedPreset {
  return { name, layout: { dockview: DOCK_WROTE, hiddenPlaces: { "list-test": PLACE } } };
}

/** `presets.json`'s parsed text holding `presets`. */
function file(presets: ReadonlyArray<unknown>): unknown {
  return { version: 1, presets };
}

/** A profile store that holds `presets.json` as `value`, recording what is done to it. */
function fakeStore(
  value: unknown,
  answer: PresetsWrite = { kind: "written" },
): {
  readonly store: {
    read(file: ProfileFile): unknown;
    writeNow(file: ProfileFile, value: unknown): PresetsWrite;
    keepAside(file: ProfileFile): void;
  };
  readonly done: string[];
  readonly written: unknown[];
} {
  const done: string[] = [];
  const written: unknown[] = [];
  return {
    store: {
      read: (name) => (name === "presets.json" ? value : undefined),
      writeNow: (name, given) => {
        done.push(`write now ${name}`);
        written.push(given);
        return answer;
      },
      keepAside: (name) => {
        done.push(`keep aside ${name}`);
      },
    },
    done,
    written,
  };
}

describe("presets.json's reading", () => {
  it("reads back the file it writes", () => {
    const presets = [preset("HELM"), preset("NAV 2")];

    expect(parsePresets(JSON.parse(presetsFileText(presets)), DEVELOPMENT)).toEqual({
      presets,
      dropped: [],
      leftOut: [],
    });
  });

  it("drops a preset whose layout fails the layout parser", () => {
    const broken = { name: "HELM", layout: { dockview: { grid: "a grid" }, hiddenPlaces: {} } };

    expect(parsePresets(file([broken, preset("NAV")]), DEVELOPMENT)).toEqual({
      presets: [preset("NAV")],
      dropped: ["HELM"],
      leftOut: [],
    });
  });

  it("drops a panel the build doesn't have", () => {
    const read = parsePresets(file([preset("HELM")]), BUILT);

    expect(read).toEqual({
      presets: [
        {
          name: "HELM",
          layout: {
            dockview: {
              grid: { ...DOCK_WROTE.grid, root: { type: "branch", data: [], size: 800 } },
              panels: {},
            },
            hiddenPlaces: {},
          },
        },
      ],
      dropped: [],
      leftOut: [
        '"HELM": the panel "test-pattern", which this build doesn\'t hold',
        '"HELM": the panel "list-test", which this build doesn\'t hold',
        '"HELM": the panel "test-pattern:2", which this build doesn\'t hold',
      ],
    });
  });

  it("refuses a file of more than 512 presets", () => {
    expect(
      parsePresets(file(Array.from({ length: 513 }, () => preset("HELM"))), DEVELOPMENT),
    ).toBeNull();
  });

  it("refuses a file of another version", () => {
    for (const value of [
      { version: 2, presets: [] },
      { presets: [] },
      { version: 1, presets: "HELM" },
      [preset("HELM")],
      null,
    ]) {
      expect(parsePresets(value, DEVELOPMENT)).toBeNull();
    }
  });

  it("drops a preset named CUSTOM or after a built-in", () => {
    expect(
      parsePresets(file([preset("CUSTOM"), preset("DEFAULT"), preset("HELM")]), DEVELOPMENT),
    ).toEqual({ presets: [preset("HELM")], dropped: ["CUSTOM", "DEFAULT"], leftOut: [] });
  });

  it("names each preset it drops", () => {
    const seventeen = Array.from({ length: 17 }, (_, index) => preset(`STATION ${String(index)}`));
    const read = parsePresets(
      file([
        { name: "helm", layout: preset("HELM").layout },
        { layout: preset("HELM").layout },
        "HELM",
        preset("NAV"),
        preset("NAV"),
        ...seventeen,
      ]),
      DEVELOPMENT,
    );

    expect(read?.dropped).toEqual(["#0", "#1", "#2", "NAV", "STATION 15", "STATION 16"]);
    expect(read?.presets.length).toBe(16);
  });

  it("keeps a group's references as the layout parser does", () => {
    const read = parsePresets(file([preset("HELM")]), DEVELOPMENT);

    expect(read?.presets[0]?.layout.dockview.activeGroup).toBe(GROUPS.below);
  });
});

describe("the presets main keeps", () => {
  it("reads the file the store opened with, logging each preset it drops", () => {
    const lines: string[] = [];
    const { store, done } = fakeStore(file([preset("HELM"), preset("CUSTOM")]));
    const presets = new PresetStore(store, DEVELOPMENT, (line) => lines.push(line));

    expect([presets.load(), done, lines]).toEqual([
      [preset("HELM")],
      [],
      ['dock: presets.json drops the preset "CUSTOM"'],
    ]);
  });

  it("names eight dropped presets in the log, then counts the rest", () => {
    const lines: string[] = [];
    const tenRepeats = Array.from({ length: 11 }, () => preset("HELM"));
    const presets = new PresetStore(fakeStore(file(tenRepeats)).store, DEVELOPMENT, (line) =>
      lines.push(line),
    );

    expect([presets.load().length, lines.length, lines.at(-1)]).toEqual([
      1,
      9,
      "dock: presets.json drops 2 more presets",
    ]);
  });

  it("logs what a kept preset's layout leaves out", () => {
    const lines: string[] = [];
    const presets = new PresetStore(fakeStore(file([preset("HELM")])).store, BUILT, (line) =>
      lines.push(line),
    );

    expect(presets.load().map(({ name }) => name)).toEqual(["HELM"]);
    expect(lines).toEqual([
      'dock: presets.json\'s preset "HELM": the panel "test-pattern", which this build doesn\'t hold',
      'dock: presets.json\'s preset "HELM": the panel "list-test", which this build doesn\'t hold',
      'dock: presets.json\'s preset "HELM": the panel "test-pattern:2", which this build doesn\'t hold',
    ]);
  });

  it("keeps a refused file aside and starts with no presets", () => {
    const lines: string[] = [];
    const { store, done } = fakeStore({ version: 2, presets: [] });
    const presets = new PresetStore(store, DEVELOPMENT, (line) => lines.push(line));

    expect([presets.load(), done, lines]).toEqual([
      [],
      ["keep aside presets.json"],
      ["dock: presets.json is refused, so the profile starts with no presets"],
    ]);
  });

  it("asks the store to keep aside a file it holds no value of, which it leaves alone if missing", () => {
    const lines: string[] = [];
    const { store, done } = fakeStore(undefined);
    const presets = new PresetStore(store, DEVELOPMENT, (line) => lines.push(line));

    expect([presets.load(), done, lines]).toEqual([[], ["keep aside presets.json"], []]);
  });

  it("writes the renderer's list at once and keeps it once written", () => {
    const { store, written } = fakeStore(file([]));
    const presets = new PresetStore(store, DEVELOPMENT, () => {});

    expect(presets.write([preset("HELM")])).toEqual({ kind: "written" });
    expect([written, presets.load()]).toEqual([[file([preset("HELM")])], [preset("HELM")]]);
  });

  it("answers a failed write and keeps the presets it had", () => {
    const failed: PresetsWrite = {
      kind: "failed",
      reason: "presets.json could not be written: EROFS",
    };
    const { store } = fakeStore(file([preset("NAV")]), failed);
    const presets = new PresetStore(store, DEVELOPMENT, () => {});

    expect([presets.write([preset("HELM")]), presets.load()]).toEqual([failed, [preset("NAV")]]);
  });

  it("refuses a list out of shape, or one of whose presets it would drop, writing nothing", () => {
    const lines: string[] = [];
    const { store, done } = fakeStore(file([]));
    const presets = new PresetStore(store, DEVELOPMENT, (line) => lines.push(line));

    for (const value of [
      { presets: [] },
      [preset("CUSTOM")],
      [changed(preset("HELM"), ["name"], 7)],
    ]) {
      expect(presets.write(value)).toEqual({
        kind: "refused",
        reason: "the presets are out of shape",
      });
    }
    expect([done, lines.length]).toEqual([[], 3]);
  });
});
