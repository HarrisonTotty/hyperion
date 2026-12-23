import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, onTestFinished } from "vitest";

import type { SavedLayout } from "../../preload/api";
import { changed, SAVED } from "../fixtures/dockLayout";
import {
  exportLayoutFile,
  importLayoutFile,
  type LayoutFileIo,
  layoutFileName,
  layoutFileText,
  MAX_LAYOUT_FILE_BYTES,
  NODE_LAYOUT_FILES,
  readLayoutFile,
  shownFileName,
} from "./layoutFiles";
import type { LayoutContext } from "./parseSavedLayout";

/** A development build, which offers the test panels. */
const DEVELOPMENT = { developmentBuild: true } as const;

/** A built run, which offers no test panel. */
const BUILT = { developmentBuild: false } as const;

/** `value` as a file's bytes, its JSON's text in UTF-8. */
function fileOf(value: unknown): Uint8Array {
  return new TextEncoder().encode(JSON.stringify(value));
}

/** A log that keeps nothing, for a read whose log no test reads. */
function unlogged(): void {
  // Nothing: the test reads the answer alone.
}

/** Why `bytes` is refused as a layout file, or `imported`. */
function verdict(bytes: Uint8Array): string {
  const read = readLayoutFile("helm.json", bytes, DEVELOPMENT, unlogged);
  return read.kind === "refused" ? read.reason : read.kind;
}

/** Why `value` is refused as a layout file, with the lines it logged. */
function refusedWithLog(value: unknown): { reason: string; logged: string[] } {
  const logged: string[] = [];
  const read = readLayoutFile("helm.json", fileOf(value), DEVELOPMENT, (line) => {
    logged.push(line);
  });
  return { reason: read.kind === "refused" ? read.reason : read.kind, logged };
}

/** The layout `value` imports as, or a failure naming why it didn't. */
function imported(
  value: unknown,
  context: LayoutContext = DEVELOPMENT,
): { layout: SavedLayout; leftOut: number } {
  const read = readLayoutFile("helm.json", fileOf(value), context, unlogged);
  if (read.kind !== "imported") {
    throw new Error(`the file is refused: ${read.reason}`);
  }
  return read;
}

/** A layout file's I/O over no OS: dialogs that answer `opened` and `saved`, files in a map. */
function fakeIo(
  options: {
    readonly opened?: string | null;
    readonly saved?: string | null;
    readonly files?: ReadonlyMap<string, Uint8Array | null>;
    readonly failWrite?: string;
  } = {},
): LayoutFileIo<string> & { readonly asked: string[]; readonly written: Map<string, string> } {
  const asked: string[] = [];
  const written = new Map<string, string>();
  return {
    asked,
    written,
    chooseFileToOpen: (parent) => {
      asked.push(`open on ${parent}`);
      return Promise.resolve(options.opened ?? null);
    },
    chooseFileToSave: (parent, defaultName) => {
      asked.push(`save ${defaultName} on ${parent}`);
      return Promise.resolve(options.saved ?? null);
    },
    readAtMost: (path) => {
      const bytes = options.files?.get(path);
      return bytes === undefined
        ? Promise.reject(Object.assign(new Error("no such file"), { code: "ENOENT" }))
        : Promise.resolve(bytes);
    },
    writeAtomically: (path, text) => {
      if (options.failWrite !== undefined) {
        return Promise.reject(Object.assign(new Error("denied"), { code: options.failWrite }));
      }
      written.set(path, text);
      return Promise.resolve();
    },
  };
}

describe("reading a layout file (plan W06, W06.T6)", () => {
  it("refuses a file over 1 MiB", () => {
    expect(verdict(new Uint8Array(MAX_LAYOUT_FILE_BYTES + 1))).toBe(
      "is too large to be a layout file",
    );
  });

  it("refuses a file that is not JSON", () => {
    expect(verdict(new TextEncoder().encode('{"version": 1, "dockview": '))).toBe("is not JSON");
  });

  it("refuses a file that is not UTF-8 text", () => {
    expect(verdict(new Uint8Array([0x7b, 0xff, 0xfe, 0x7d]))).toBe("is not UTF-8 text");
  });

  it("refuses JSON with no layout in it", () => {
    expect([
      verdict(fileOf({ version: 1, mainWindow: null })),
      verdict(fileOf({ ...SAVED, dockview: null })),
      verdict(fileOf([SAVED])),
      verdict(fileOf("layout")),
    ]).toEqual(["holds no layout", "holds no layout", "holds no layout", "holds no layout"]);
  });

  it("refuses a layout of an unknown version", () => {
    expect(refusedWithLog({ ...SAVED, version: 2 })).toEqual({
      reason: "holds a layout out of shape",
      logged: ["dock: helm.json holds a layout out of shape: its version is 2, not 1"],
    });
  });

  it("shows none of a file's own text where its layout is out of shape", () => {
    // A right-to-left override in a group's ID, which stands twice: quoted, it would turn the
    // bar's words around it (val-stack-2).
    const id = "\u202Eeciwt sdnats";
    const twice = changed(
      changed(SAVED, ["dockview", "grid", "root", "data", 0, "data", "id"], id),
      ["dockview", "grid", "root", "data", 1, "data", 0, "data", "id"],
      id,
    );

    expect(refusedWithLog(twice)).toEqual({
      reason: "holds a layout out of shape",
      logged: [`dock: helm.json holds a layout out of shape: its group "${id}" stands twice`],
    });
  });

  it("counts the panels it leaves out", () => {
    // A built run offers neither test panel: the three instances the file holds are dropped.
    expect(imported(SAVED, BUILT).leftOut).toBe(3);
  });

  it("ignores the file's lock, previous layout and window bounds", () => {
    const { layout, leftOut } = imported(
      {
        ...SAVED,
        locked: true,
        // A copy this build lacks, which the count would take were the previous layout read.
        previous: {
          ...SAVED,
          dockview: {
            ...SAVED.dockview,
            panels: {
              ...SAVED.dockview.panels,
              "test-pattern:3": {
                id: "test-pattern:3",
                contentComponent: "test-pattern",
                title: "TEST PATTERN 3",
              },
            },
          },
        },
        mainWindow: { normal: { x: 0, y: 0, width: 1, height: 1 } },
      },
      BUILT,
    );

    expect([layout.locked, layout.previous, "mainWindow" in layout, leftOut]).toEqual([
      false,
      null,
      false,
      3,
    ]);
  });

  it("takes the file's active preset as the base preset", () => {
    const { layout } = imported({ ...SAVED, activePreset: "HELM", basePreset: "SCIENCE" });

    expect([layout.activePreset, layout.basePreset]).toEqual([null, "HELM"]);
  });

  it("takes the file's base preset when it names no active one", () => {
    const { layout } = imported({ ...SAVED, activePreset: null, basePreset: "SCIENCE" });

    expect([layout.activePreset, layout.basePreset]).toEqual([null, "SCIENCE"]);
  });

  it("takes no member from a file's __proto__ key", () => {
    // No preset of its own: one read through a prototype the key had set would become the base.
    const { activePreset: _active, basePreset: _base, ...bare } = SAVED;
    const file = new TextEncoder().encode(
      `{"__proto__": {"activePreset": "HELM"}, ${JSON.stringify(bare).slice(1)}`,
    );
    const read = readLayoutFile("helm.json", file, DEVELOPMENT, unlogged);

    expect(read.kind === "imported" ? read.layout.basePreset : read.reason).toBeNull();
  });
});

describe("writing a layout file (plan W06, W06.T6)", () => {
  it("writes the previous layout as null and no window bounds", () => {
    const written: unknown = JSON.parse(
      layoutFileText({ ...SAVED, previous: { ...SAVED, activePreset: null } }),
    );

    expect(written).toEqual({ ...SAVED, previous: null });
  });

  it("names the file after the station title", () => {
    expect([layoutFileName("HELM 2"), layoutFileName("CUSTOM"), layoutFileName("A-B C")]).toEqual([
      "helm-2.json",
      "custom.json",
      "a-b-c.json",
    ]);
  });
});

describe("a file's name on screen (plan W06, W06.T6)", () => {
  it("shows its last part, each control character a ?", () => {
    expect([
      shownFileName("/layouts/helm.json"),
      shownFileName("/layouts/he\nlm\u202e.json"),
      shownFileName("/layouts/helm 2.json"),
    ]).toEqual(["helm.json", "he?lm?.json", "helm 2.json"]);
  });

  it("shows a character B612 doesn't draw as ?", () => {
    expect(shownFileName("/layouts/łódź-\u4e2d-\u{1f600}-é.json")).toBe("?ód?-?-?-é.json");
  });

  it("cuts a long name at 64 characters", () => {
    expect([
      shownFileName("x".repeat(80)).length,
      shownFileName(`${"a".repeat(62)}\u{1f6f8}.json`),
    ]).toEqual([64, `${"a".repeat(62)}?…`]);
  });
});

describe("Import Layout… and Export Layout… through their dialogs (plan W06, W06.T6)", () => {
  it("imports nothing where no file is chosen", async () => {
    const io = fakeIo();

    expect([await importLayoutFile(io, "popout p", DEVELOPMENT, unlogged), io.asked]).toEqual([
      { kind: "canceled" },
      ["open on popout p"],
    ]);
  });

  it("refuses a file it can't read, or one that is no file, with the cause", async () => {
    const io = fakeIo({ opened: "/layouts/dir", files: new Map([["/layouts/dir", null]]) });
    const missing = fakeIo({ opened: "/layouts/gone.json" });

    expect([
      await importLayoutFile(io, "main", DEVELOPMENT, unlogged),
      await importLayoutFile(missing, "main", DEVELOPMENT, unlogged),
    ]).toEqual([
      { kind: "refused", fileName: "dir", reason: "is not a file" },
      { kind: "refused", fileName: "gone.json", reason: "could not be read: not found" },
    ]);
  });

  it("exports to the file chosen, offering the station title's name", async () => {
    const io = fakeIo({ saved: "/layouts/helm.json" });
    const answer = await exportLayoutFile(io, "main", { ...SAVED, activePreset: "HELM" });

    expect([answer, io.asked, io.written.has("/layouts/helm.json")]).toEqual([
      { kind: "exported", fileName: "helm.json" },
      ["save helm.json on main"],
      true,
    ]);
  });

  it("states a write that failed with its cause", async () => {
    const io = fakeIo({ saved: "/layouts/helm.json", failWrite: "EACCES" });

    expect(await exportLayoutFile(io, "main", { ...SAVED, activePreset: null })).toEqual({
      kind: "failed",
      reason: "helm.json could not be written: access denied",
    });
  });
});

/** A fresh directory, removed when the test ends. */
async function scratchDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "hyperion-layout-files-"));
  onTestFinished(async () => {
    await rm(dir, { recursive: true, force: true });
  });
  return dir;
}

describe("the layout files on disk (plan W06, W06.T6)", () => {
  it("reads at most 1 MiB and one byte more of a file", async () => {
    const dir = await scratchDir();
    const path = join(dir, "big.json");
    await writeFile(path, new Uint8Array(MAX_LAYOUT_FILE_BYTES * 2));

    expect((await NODE_LAYOUT_FILES.readAtMost(path, MAX_LAYOUT_FILE_BYTES))?.length).toBe(
      MAX_LAYOUT_FILE_BYTES + 1,
    );
  });

  it("reads nothing of a directory", async () => {
    const dir = await scratchDir();
    await mkdir(join(dir, "layout.json"));

    expect(await NODE_LAYOUT_FILES.readAtMost(join(dir, "layout.json"), 16)).toBeNull();
  });

  it("leaves no temporary file where the write fails", async () => {
    const dir = await scratchDir();
    // A folder holding a file: the rename over it fails once the temporary file is written.
    await mkdir(join(dir, "helm.json"));
    await writeFile(join(dir, "helm.json", "kept"), "kept");

    await expect(NODE_LAYOUT_FILES.writeAtomically(join(dir, "helm.json"), "new")).rejects.toThrow(
      /rename/u,
    );
    expect(await readdir(dir)).toEqual(["helm.json"]);
  });

  it("writes a file over the old one, leaving nothing else beside it", async () => {
    const dir = await scratchDir();
    const path = join(dir, "helm.json");
    await writeFile(path, "old");
    await NODE_LAYOUT_FILES.writeAtomically(path, "new");

    expect([await readFile(path, "utf8"), await readdir(dir)]).toEqual(["new", ["helm.json"]]);
  });
});
