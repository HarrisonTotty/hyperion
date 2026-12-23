import { describe, expect, it } from "vitest";

import type { DockReport } from "../../preload/api";
import {
  chordOf,
  holdsCommandKey,
  type MenuAccelerator,
  menuAccelerators,
  PAGE_CHORDS,
} from "./accelerators";
import { type MenuState, menuTemplate } from "./template";

/** A dock with both test panels shown, a profile's preset, and a previous layout kept. */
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
  ],
  activePreset: "DEFAULT",
  hasPrevious: true,
};

/**
 * The fullest menu: a development build offering the console, after the first report, a popout
 * focused, so that every item of every menu stands.
 */
const FULL: MenuState = {
  developmentBuild: true,
  devConsoleOffered: true,
  fullScreen: false,
  dock: REPORT,
  focusedWindow: { kind: "popout", name: "popout-g1" },
  locked: false,
  interfaceScale: 1,
};

/** The platforms the client runs on. */
const PLATFORMS = ["darwin", "win32", "linux"] as const;

/** Every accelerator of each platform's fullest menu, each with its chord as that platform reads it. */
function accelerators(): ReadonlyArray<{
  readonly found: MenuAccelerator;
  readonly platform: NodeJS.Platform;
  readonly chord: string;
}> {
  return PLATFORMS.flatMap((platform) =>
    menuAccelerators(menuTemplate(FULL, platform), platform).map((found) => ({
      found,
      platform,
      chord: chordOf(found.accelerator, platform),
    })),
  );
}

describe("the menu's accelerators (plan W06, W06.T7)", () => {
  it("gives every accelerator CmdOrCtrl or F11", () => {
    // F11 is the full-screen role's alone, on Windows and Linux.
    const astray = accelerators().filter(
      ({ platform, chord, found }) =>
        !holdsCommandKey(chord, platform) &&
        !(
          chord === "F11" &&
          found.source === "role" &&
          found.role === "togglefullscreen" &&
          platform !== "darwin"
        ),
    );

    expect([accelerators().length > 0, astray]).toEqual([true, []]);
  });

  it("binds no bare key and none of F1 to F10", () => {
    const astray = accelerators().filter(({ chord }) => {
      const [key = "", ...modifiers] = chord.split("+").toReversed();
      return (modifiers.length === 0 && chord !== "F11") || /^F(?:[1-9]|10)$/u.test(key);
    });

    expect(astray).toEqual([]);
  });

  it("binds none of the page's chords", () => {
    const astray = PLATFORMS.flatMap((platform) => {
      const page = new Set(PAGE_CHORDS.map((chord) => chordOf(chord, platform)));
      return accelerators().filter((each) => each.platform === platform && page.has(each.chord));
    });

    expect(astray).toEqual([]);
  });

  it("counts the keyboard path's chords among the page's", () => {
    // The move's and the resize's (plan W07, W07.T7), which "binds none of the page's chords" then
    // meets on each platform's template.
    expect(PAGE_CHORDS).toEqual(
      expect.arrayContaining([
        "Ctrl+M",
        "Ctrl+Shift+Left",
        "Ctrl+Shift+Right",
        "Ctrl+Shift+Up",
        "Ctrl+Shift+Down",
      ]),
    );
  });

  it("gives HYPERION's own items exactly Settings, Close Window and the scale's three", () => {
    const own = PLATFORMS.map((platform) =>
      menuAccelerators(menuTemplate(FULL, platform), platform)
        .filter(({ source }) => source === "own")
        .map(({ accelerator }) => accelerator)
        .toSorted(),
    );
    const expected = ["CmdOrCtrl+,", "CmdOrCtrl+-", "CmdOrCtrl+0", "CmdOrCtrl+=", "CmdOrCtrl+W"];

    expect(own).toEqual(PLATFORMS.map(() => expected.toSorted()));
  });
});

describe("the roles' own accelerators (plan W06, W06.T7)", () => {
  it("reads each role's own accelerator on its platform", () => {
    const roleChords = (platform: NodeJS.Platform): Readonly<Record<string, string>> =>
      Object.fromEntries(
        menuAccelerators(menuTemplate(FULL, platform), platform).flatMap((each) =>
          each.source === "role" ? [[each.role, chordOf(each.accelerator, platform)]] : [],
        ),
      );
    const [darwin, win32, linux] = PLATFORMS.map(roleChords);

    expect([
      darwin?.["redo"],
      win32?.["redo"],
      win32?.["quit"],
      linux?.["togglefullscreen"],
      darwin?.["togglefullscreen"],
    ]).toEqual(["Cmd+Shift+Z", "Ctrl+Y", undefined, "F11", "Cmd+Ctrl+F"]);
  });

  it("keeps macOS's ⌘M on a hidden Minimize, and binds it on no other platform", () => {
    // No Window menu holds Minimize, and macOS takes ⌘M from a menu's item alone.
    const minimize = PLATFORMS.map((platform) =>
      menuAccelerators(menuTemplate(FULL, platform), platform)
        .filter((each) => each.source === "role" && each.role === "minimize")
        .map((each) => chordOf(each.accelerator, platform)),
    );

    expect(minimize).toEqual([["Cmd+M"], [], []]);
  });
});

describe("a chord as each platform reads it (plan W06, W06.T7)", () => {
  it("refuses a chord without the platform's primary modifier", () => {
    expect([
      holdsCommandKey("Ctrl+M", "darwin"),
      holdsCommandKey("Cmd+W", "win32"),
      holdsCommandKey("Shift+F6", "linux"),
      holdsCommandKey("Ctrl", "linux"),
    ]).toEqual([false, false, false, false]);
  });

  it("reads Super and Meta as ⌘ on macOS, and a key's name whatever its case", () => {
    expect([
      chordOf("Meta+X", "darwin"),
      chordOf("Super+X", "linux"),
      chordOf("Ctrl+Shift+left", "linux"),
      chordOf("CmdOrCtrl+plus", "win32"),
    ]).toEqual(["Cmd+X", "Super+X", "Ctrl+Shift+Left", "Ctrl+="]);
  });

  it("reads CmdOrCtrl as ⌘ on macOS and Ctrl elsewhere, Ctrl as Ctrl everywhere", () => {
    expect([
      chordOf("CmdOrCtrl+M", "darwin"),
      chordOf("CmdOrCtrl+M", "linux"),
      chordOf("Ctrl+M", "darwin"),
      chordOf("Shift+CommandOrControl+Z", "win32"),
      chordOf("Control+Command+F", "darwin"),
    ]).toEqual(["Cmd+M", "Ctrl+M", "Ctrl+M", "Ctrl+Shift+Z", "Cmd+Ctrl+F"]);
  });

  it("reads Plus and = as the one key", () => {
    expect([chordOf("CmdOrCtrl+Plus", "linux"), chordOf("CmdOrCtrl+=", "linux")]).toEqual([
      "Ctrl+=",
      "Ctrl+=",
    ]);
  });
});
