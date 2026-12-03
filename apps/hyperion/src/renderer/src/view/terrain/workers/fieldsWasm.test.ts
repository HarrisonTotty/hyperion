/**
 * The height worker's fields on the real module (plan R10, T6.b): a fixture field's payload blocks,
 * from `hyperion_surface`'s `tests/golden/worker/moon_like.golden`, posted through the worker's own
 * answers, and every entry point's answer over them held to what the native build pinned there
 * (`src/worker/golden.rs`), bit for bit.
 */

import { beforeAll, describe, expect, it } from "vitest";

import earthFixture from "../../../../../../../../crates/hyperion-surface/tests/golden/worker/earth_like.golden?raw";
import fixture from "../../../../../../../../crates/hyperion-surface/tests/golden/worker/moon_like.golden?raw";
import weatheredFixture from "../../../../../../../../crates/hyperion-surface/tests/golden/worker/terrain_test_weathered.golden?raw";
import {
  bakePatch,
  HorizonLayer,
  initSync,
  LineOfSightKind,
  maturityNodeCount,
  NormalsLayer,
  SigmaSurvey,
  SurfaceFields,
  testPlanetVersion,
  WeightsLayer,
} from "../../../generated/surface/hyperion_surface";
import wasmDataUrl from "../../../generated/surface/hyperion_surface_bg.wasm?inline";
import { add, cross, normalise, scale, vec3 } from "../../../geometry/vec3";
import { UNREAD_TEXTURES } from "../../../test/normalMapFixtures";
import type { PhotometricLaw } from "../../appearance/law";
import { classMapReflectionRatio } from "../../bodies/classMapPoint";
import { discReflectance } from "../../bodies/discShading";
import {
  classMapAlbedoAt,
  classMapSharesAt,
  classMapSurface,
  classWeightsAt,
  discSurfaceLaws,
} from "../../bodies/discSurface";
import { parseTerrainGolden } from "../../scenes/terrainGolden";
import { CLASS_MAP_LEVEL, classMapLawsOf, classMapTexelsOf } from "../classMap";
import { fieldCellAt, fieldCellIndex } from "../coverage";
import { faceUvToXyz, stToUv } from "../cube";
import { MATURITY_NODES } from "../maturityNodes";
import type { Face, PatchKey } from "../patchKey";
import type { BodyFigure } from "../planet";
import { decodeOctahedral } from "../shadingNormal";
import { classRowLaw, dominantSlot, PHASE_LAW } from "../terrainMaterial";
import { f32Digest, f64Digest } from "./f32Digest";
import {
  answerRequest,
  type HeightModule,
  packNormals,
  WASM_HORIZON_LAYER,
  WASM_LINE_OF_SIGHT,
  WASM_NORMAL_SCALE,
  WASM_NORMALS_DRAFTED,
  WASM_NORMALS_LAYER,
  WASM_SIGMA_SURVEY,
  WASM_VERTEX_PATH,
  WASM_WEIGHTS_LAYER,
  WorkerFields,
} from "./heightBake";
import {
  type BakedPatch,
  type BakeSettings,
  type ClassMapAnswer,
  type FacePoint,
  type FieldBlockAnswer,
  type HeightSourceSetting,
  type HeightWorkerRequest,
  OCEAN_MAP_WIND_BYTES,
  PALETTE_NONE,
  PHOTOMETRY_STRIDE,
  type SigmaSurveySetting,
  type SurfaceGroundReadout,
  type WeightsLayerSetting,
} from "./messages";
import { draftVertexBits, mergeRefinedNormals } from "./draftNormals";
import { needsRebake } from "./rebake";

/** The module's bytes, from the `data:` URL Vite inlines them as. */
function wasmBytes(): Uint8Array {
  const comma = wasmDataUrl.indexOf(",");
  return Uint8Array.from(atob(wasmDataUrl.slice(comma + 1)), (c) => c.charCodeAt(0));
}

const module: HeightModule = {
  bakePatch,
  testPlanetVersion,
  createFields: () => new SurfaceFields(),
};

/** The IEEE 754 bits of `value` as 16 hexadecimal digits, as the testkit prints them. */
function bitsHex(value: number): string {
  const view = new DataView(new ArrayBuffer(8));
  view.setFloat64(0, value);
  return view.getBigUint64(0).toString(16).padStart(16, "0");
}

/** The `f64` of 16 hexadecimal digits of bits. */
function fromBits(hex: string | undefined): number {
  const view = new DataView(new ArrayBuffer(8));
  view.setBigUint64(0, BigInt(`0x${hex ?? "nan"}`));
  return view.getFloat64(0);
}

/** The bytes of a hexadecimal string, in a buffer of their own. */
function bytesOf(hex: string): ArrayBuffer {
  const bytes = new Uint8Array(hex.length / 2);
  for (let n = 0; n < bytes.length; n += 1) {
    bytes[n] = Number.parseInt(hex.slice(2 * n, 2 * n + 2), 16);
  }
  return bytes.buffer;
}

/** The golden's digest of bytes: each as an `f64`, as `byte_digest` takes them. */
function byteDigest(bytes: Uint8Array): bigint {
  return f64Digest(Float64Array.from(bytes));
}

/** A digest as the golden prints it, 16 hexadecimal digits. */
function digestHex(digest: bigint): string {
  return digest.toString(16).padStart(16, "0");
}

function isFace(n: number): n is Face {
  return Number.isInteger(n) && n >= 0 && n <= 5;
}

/** A face index of the golden, checked. */
function faceOf(word: string | undefined): Face {
  const n = Number(word);
  if (!isFace(n)) {
    throw new Error(`the fixture names no face, ${String(word)}`);
  }
  return n;
}

/** One record of the fixture: its head line's words and the lines under it, by label. */
interface FixtureRecord {
  readonly head: ReadonlyArray<string>;
  /** The `label = 0x…` lines' bits, by label. */
  readonly bits: ReadonlyMap<string, string>;
  /** The other lines' words, by their first. */
  readonly lines: ReadonlyMap<string, ReadonlyArray<string>>;
}

/** The fixture's lines, parsed. */
interface Fixture {
  readonly body: string;
  readonly seed: string;
  readonly blocks: ReadonlyArray<ArrayBuffer>;
  /** Each block's payload, 1 or 2. */
  readonly payloads: ReadonlyArray<number>;
  /** Each block's change, as its runs' words, `-` for none. */
  readonly changes: ReadonlyArray<ReadonlyArray<string>>;
  /** Each block's newly held cells, as its runs' words, `-` for none (R10.T8.b). */
  readonly held: ReadonlyArray<ReadonlyArray<string>>;
  /** The level table's rows after the first block and after the last, as bits. */
  readonly levels: Readonly<Record<"first" | "last", ReadonlyArray<string>>>;
  /** The body's σ by level after the first block and after the last, as bits (R10.T4.b). */
  readonly sigma: Readonly<Record<"first" | "last", ReadonlyArray<string>>>;
  /** The body's level charge after the first block and after the last, as bits (R09.T8.d (b3)). */
  readonly charge: Readonly<Record<"first" | "last", ReadonlyArray<string>>>;
  readonly records: ReadonlyArray<FixtureRecord>;
}

/** The record heads: each starts a record of the lines under it. */
const HEADS = new Set(["patch", "horizon", "reading", "slant", "material"]);

function parseFixture(): Fixture {
  let body = "";
  let seed = "";
  const blocks: ArrayBuffer[] = [];
  const payloads: number[] = [];
  const changes: string[][] = [];
  const held: string[][] = [];
  const levels: Record<"first" | "last", string[]> = { first: [], last: [] };
  const sigma: Record<"first" | "last", string[]> = { first: [], last: [] };
  const charge: Record<"first" | "last", string[]> = { first: [], last: [] };
  const records: { head: string[]; bits: Map<string, string>; lines: Map<string, string[]> }[] = [];
  for (const line of fixture.split("\n").slice(1)) {
    const words = line.split(" ");
    const [head, ...rest] = words;
    if (head === undefined || head === "") {
      continue;
    }
    const current = records.at(-1);
    if (head === "body") {
      body = rest[0] ?? "";
    } else if (head === "seed") {
      seed = rest[0] ?? "";
    } else if (head === "block") {
      blocks.push(bytesOf(rest[2] ?? ""));
      payloads.push(Number(rest[0]));
    } else if (head === "change") {
      changes.push(rest.slice(1));
    } else if (head === "held") {
      held.push(rest.slice(1));
    } else if (head === "level") {
      const when = rest[0];
      if (when === "first" || when === "last") {
        levels[when].push(...rest.slice(2));
      }
    } else if (head === "level_sigma") {
      const when = rest[0];
      if (when === "first" || when === "last") {
        sigma[when].push(...rest.slice(1));
      }
    } else if (head === "level_charge") {
      const when = rest[0];
      if (when === "first" || when === "last") {
        charge[when].push(...rest.slice(1));
      }
    } else if (HEADS.has(head)) {
      records.push({ head: words, bits: new Map(), lines: new Map() });
    } else if (current !== undefined && words[1] === "=") {
      current.bits.set(head, (words[2] ?? "").slice(2));
    } else if (current !== undefined) {
      current.lines.set(head, rest);
    }
  }
  return { body, seed, blocks, payloads, changes, held, levels, sigma, charge, records };
}

const FIXTURE = parseFixture();

/** The fixture's records of `head`. */
function recordsOf(head: string): FixtureRecord[] {
  return FIXTURE.records.filter((r) => r.head[0] === head);
}

/** A record's bits of `label`. */
function bitsOf(record: FixtureRecord, label: string): string {
  const bits = record.bits.get(label);
  if (bits === undefined) {
    throw new Error(`the fixture's ${record.head.join(" ")} has no ${label}`);
  }
  return bits;
}

/** A worker's fields holding every block of the fixture, through the worker's answers. */
function heldFields(): WorkerFields {
  const fields = new WorkerFields(module);
  FIXTURE.blocks.forEach((block, n) => {
    const request: HeightWorkerRequest =
      n === 0
        ? {
            kind: "field-init",
            id: n,
            body: FIXTURE.body,
            block,
            form: "payload",
            sigma: "surveyed",
          }
        : { kind: "field-chunk", id: n, body: FIXTURE.body, block };
    const { reply } = answerRequest(module, request, fields);
    if (reply.kind !== "field-held") {
      throw new Error(`block ${String(n)} was refused: ${JSON.stringify(reply)}`);
    }
  });
  return fields;
}

/** The worker's `class-map` answer over every block of the fixture, and what it transfers. */
function fixtureClassMap(): {
  readonly map: ClassMapAnswer;
  readonly transfer: ReadonlyArray<Transferable>;
} {
  const { reply, transfer } = answerRequest(
    module,
    { kind: "class-map", id: 5, body: FIXTURE.body, detailSeed: FIXTURE.seed },
    heldFields(),
  );
  if (reply.kind !== "class-map" || reply.map === null) {
    throw new Error(`no class map: ${JSON.stringify(reply)}`);
  }
  return { map: reply.map, transfer };
}

/** The module's own `SurfaceFields` holding every block of the fixture, its body's arguments. */
function directFields(): {
  readonly direct: SurfaceFields;
  readonly args: readonly [bigint, number];
  readonly seed: bigint;
} {
  const direct = new SurfaceFields();
  const [system, index] = FIXTURE.body.split(".");
  const args = [BigInt(`0x${system ?? ""}`), Number.parseInt(index ?? "", 16)] as const;
  FIXTURE.blocks.forEach((block, n) => {
    const bytes = new Uint8Array(block);
    const taken =
      n === 0
        ? direct.fieldInit(...args, bytes, SigmaSurvey.Surveyed)
        : direct.fieldChunk(...args, bytes);
    taken.free();
  });
  return { direct, args, seed: BigInt(`0x${FIXTURE.seed}`) };
}

/** The module's own normal map of the fixture, read out and freed. */
function moduleNormalMap(): {
  readonly level: number;
  readonly complete: boolean;
  readonly cells: ReadonlyArray<number>;
  readonly pairs: Float32Array;
} {
  const { direct, args, seed } = directFields();
  const answer = direct.normalMap(...args, seed);
  if (answer === undefined) {
    direct.free();
    throw new Error("the module answered no normal map of a field it holds");
  }
  const read = {
    level: answer.level,
    complete: answer.complete,
    cells: [...answer.cells()],
    pairs: answer.pairs(),
  };
  answer.free();
  direct.free();
  return read;
}

/** The doubled normals (129 a side) of the root patch of the fixture's `face`, read out and freed. */
function rootDoubledNormals(face: Face): Float32Array {
  const { direct, args, seed } = directFields();
  const root = direct.bake(
    ...args,
    seed,
    face,
    0,
    0,
    0,
    WASM_VERTEX_PATH["face-differences"],
    WASM_NORMAL_SCALE.double,
    WASM_WEIGHTS_LAYER.skipped,
    WASM_HORIZON_LAYER.skipped,
    WASM_NORMALS_LAYER.baked,
    0,
  );
  if (root === undefined) {
    direct.free();
    throw new Error("the root of the survey's face does not bake");
  }
  const normals = root.normals();
  root.free();
  direct.free();
  return normals;
}

/** `bake` without its normals, whether they are a draft, and its completeness. */
function withoutNormals(bake: BakedPatch): unknown {
  const { layers } = bake;
  return {
    ...bake,
    normals: null,
    drafted: null,
    layers: layers === null ? null : { ...layers, complete: null },
  };
}

/** A half-float array's bits. */
function halfBitsOf(n: Float16Array): Uint16Array {
  return new Uint16Array(n.buffer, n.byteOffset, n.length);
}

/** The runs of a block's answer, in the fixture's words. */
function runWords(runs: Uint32Array): string[] {
  const words: string[] = [];
  for (let n = 0; n + 1 < runs.length; n += 2) {
    words.push(`${String(runs[n])}-${String(runs[n + 1])}`);
  }
  return words.length === 0 ? ["-"] : words;
}

/** The palette's bytes in the fixture's words. */
function paletteWords(palette: Uint8Array): string[] {
  const words: string[] = [];
  for (let n = 0; n + 1 < palette.length; n += 2) {
    const [code, entry] = [palette[n], palette[n + 1]];
    words.push(
      code === PALETTE_NONE
        ? "none"
        : `${String(code)}:${entry === PALETTE_NONE ? "-" : String(entry)}`,
    );
  }
  return words;
}

/**
 * Whether a named palette slot's photometry is one the lit terrain can draw (R10.T10.b): a law of
 * R10.T1.a's three, L(0) 0 for Lambert's and in [0.38, 1] for the particulate ones, and no band's
 * albedo negative.
 */
function lawfulPhotometry([
  b = Number.NaN,
  v = Number.NaN,
  r = Number.NaN,
  law,
  limb = Number.NaN,
]: ReadonlyArray<number>): boolean {
  const limbOfLaw =
    law === 3 ? limb === 0 : (law === 1 || law === 2) && limb >= Math.fround(0.38) && limb <= 1;
  return limbOfLaw && Math.min(b, v, r) >= 0;
}

const VERTEX_PATHS = {
  "baked-offsets": "baked-offsets",
  "face-differences": "face-differences",
} as const;
const NORMALS = { mesh: "mesh", double: "double" } as const;
const WEIGHTS = { baked: "baked", skipped: "skipped" } as const;

function isKeyOf<T extends object>(table: T, name: string): name is Extract<keyof T, string> {
  return Object.hasOwn(table, name);
}

/** A word of the fixture as one of `table`'s values. */
function lookup<T extends Record<string, string>>(table: T, word: string | undefined): T[keyof T] {
  if (word === undefined || !isKeyOf(table, word)) {
    throw new Error(`the fixture names an unknown setting ${String(word)}`);
  }
  return table[word];
}

/** The arrays of each bake of `bakes` the rule did not take, by `taken`, as a test compares them. */
function passedOver(bakes: readonly BakedPatch[], taken: readonly boolean[]): unknown[] {
  return bakes.flatMap((bake, n) =>
    taken[n] === true ? [] : [[bake.heights, bake.normals, bake.layers]],
  );
}

describe("the height worker's fields on the real module", () => {
  beforeAll(() => {
    initSync({ module: wasmBytes() });
  });

  it("maps the bake's weights, its horizon map and the line of sight to the module's enum values", () => {
    expect(WASM_WEIGHTS_LAYER.baked).toBe(WeightsLayer.Baked);
    expect(WASM_WEIGHTS_LAYER.skipped).toBe(WeightsLayer.Skipped);
    expect(WASM_HORIZON_LAYER.baked).toBe(HorizonLayer.Baked);
    expect(WASM_HORIZON_LAYER.skipped).toBe(HorizonLayer.Skipped);
    expect(WASM_NORMALS_LAYER.baked).toBe(NormalsLayer.Baked);
    expect(WASM_NORMALS_LAYER.skipped).toBe(NormalsLayer.Skipped);
    expect(WASM_NORMALS_DRAFTED).toBe(NormalsLayer.Drafted);
    expect(WASM_LINE_OF_SIGHT.ground).toBe(LineOfSightKind.Ground);
    expect(WASM_LINE_OF_SIGHT["no-ground"]).toBe(LineOfSightKind.NoGround);
    expect(WASM_LINE_OF_SIGHT["not-surveyed"]).toBe(LineOfSightKind.NotSurveyed);
    expect(WASM_SIGMA_SURVEY.surveyed).toBe(SigmaSurvey.Surveyed);
    expect(WASM_SIGMA_SURVEY.skipped).toBe(SigmaSurvey.Skipped);
  });

  it("takes every block of the fixture, answering each with the native change, table, σ and charge", () => {
    expect(FIXTURE.blocks.length).toBeGreaterThanOrEqual(4);
    const fields = new WorkerFields(module);
    const answers = FIXTURE.blocks.map((block, n) => {
      const { reply, transfer } = answerRequest(
        module,
        n === 0
          ? {
              kind: "field-init",
              id: n,
              body: FIXTURE.body,
              block,
              form: "payload",
              sigma: "surveyed",
            }
          : { kind: "field-chunk", id: n, body: FIXTURE.body, block },
        fields,
      );
      if (reply.kind !== "field-held" || reply.block === null) {
        throw new Error(`block ${String(n)} was not taken: ${JSON.stringify(reply)}`);
      }
      return { body: reply.body, block: reply.block, transfer };
    });
    expect(answers.map((a) => a.body)).toEqual(FIXTURE.blocks.map(() => FIXTURE.body));
    expect(answers.map((a) => runWords(a.block.newlySurveyed))).toEqual(FIXTURE.changes);
    expect(answers.map((a) => runWords(a.block.newlyHeld))).toEqual(FIXTURE.held);
    expect(FIXTURE.held).toHaveLength(FIXTURE.blocks.length);
    expect(answers.map((a) => a.transfer)).toEqual(
      answers.map((a) => [
        a.block.newlySurveyed.buffer,
        a.block.newlyHeld.buffer,
        a.block.levels.buffer,
        a.block.sigmaM.buffer,
        a.block.chargeM.buffer,
      ]),
    );
    expect(answers.map((a) => a.block.fieldLevel)).toEqual(FIXTURE.blocks.map(() => 6));
    const tables = answers.map((a) => [...a.block.levels].map(bitsHex));
    expect(tables[0]).toEqual(FIXTURE.levels.first);
    expect(tables.at(-1)).toEqual(FIXTURE.levels.last);
    const sigmas = answers.map((a) => [...a.block.sigmaM].map(bitsHex));
    expect(FIXTURE.sigma.last).toHaveLength(25);
    expect(sigmas[0]).toEqual(FIXTURE.sigma.first);
    expect(sigmas.at(-1)).toEqual(FIXTURE.sigma.last);
    // The Moon-like world is airless: its charge is the table's bound, to the bit.
    const charges = answers.map((a) => [...a.block.chargeM].map(bitsHex));
    expect(FIXTURE.charge.last).toHaveLength(25);
    expect(charges[0]).toEqual(FIXTURE.charge.first);
    expect(charges.at(-1)).toEqual(FIXTURE.charge.last);
    expect(charges.at(-1)).toEqual(
      Array.from({ length: 25 }, (_, n) => FIXTURE.levels.last[4 * n]),
    );
    expect(fields.bodies).toEqual([FIXTURE.body]);
  });

  // The hard rule's fields (R10.T4.c; decision-r10-item30 §5.2): the same blocks taken with σ
  // skipped answer the same changes and tables bit for bit, and σ 0 at every level after each.
  it("answers σ 0 after every block of a field that skips it, and the rest as one that surveys it", () => {
    const answersOf = (sigma: SigmaSurveySetting): ReadonlyArray<FieldBlockAnswer> => {
      const fields = new WorkerFields(module);
      return FIXTURE.blocks.map((block, n) => {
        const { reply } = answerRequest(
          module,
          n === 0
            ? { kind: "field-init", id: n, body: FIXTURE.body, block, form: "payload", sigma }
            : { kind: "field-chunk", id: n, body: FIXTURE.body, block },
          fields,
        );
        if (reply.kind !== "field-held" || reply.block === null) {
          throw new Error(`block ${String(n)} was not taken: ${JSON.stringify(reply)}`);
        }
        return reply.block;
      });
    };
    const words = (a: FieldBlockAnswer): ReadonlyArray<ReadonlyArray<string>> => [
      runWords(a.newlySurveyed),
      runWords(a.newlyHeld),
      [...a.levels].map(bitsHex),
      [String(a.fieldLevel)],
    ];
    const surveyed = answersOf("surveyed");
    const skipped = answersOf("skipped");
    expect(skipped.map(words)).toEqual(surveyed.map(words));
    const zero = Array.from({ length: 25 }, () => bitsHex(0));
    expect(skipped.map((a) => [...a.sigmaM].map(bitsHex))).toEqual(skipped.map(() => zero));
    // The surveying field's σ is the golden's, positive at the coarse levels.
    expect([...(surveyed.at(-1)?.sigmaM ?? [])].map(bitsHex)).toEqual(FIXTURE.sigma.last);
    expect(surveyed.at(-1)?.sigmaM[0]).toBeGreaterThan(0);
  });

  it("holds no field after an init, two blocks and a release", () => {
    const fields = new WorkerFields(module);
    const [first, second, third] = FIXTURE.blocks;
    if (first === undefined || second === undefined || third === undefined) {
      throw new Error("the fixture has three blocks");
    }
    expect(fields.init(FIXTURE.body, first, "payload", "surveyed").kind).toBe("taken");
    expect(fields.chunk(FIXTURE.body, second).kind).toBe("taken");
    expect(fields.chunk(FIXTURE.body, third).kind).toBe("taken");
    // The field keeps a slot for every cell of its level whatever it holds (R09's PartialField).
    expect(fields.heldBytes).toBeGreaterThan(6 * 4 ** 6 * 20);
    const { reply } = answerRequest(
      module,
      { kind: "field-release", id: 9, body: FIXTURE.body },
      fields,
    );
    expect(reply).toEqual({
      kind: "field-held",
      id: 9,
      body: FIXTURE.body,
      heldBytes: 0,
      block: null,
    });
    expect(fields.bodies).toEqual([]);
  });

  it("refuses a block posted before its field_init, and a field started from a later block", () => {
    const fields = new WorkerFields(module);
    const [first, second] = FIXTURE.blocks;
    if (first === undefined || second === undefined) {
      throw new Error("the fixture has two blocks");
    }
    const { reply } = answerRequest(
      module,
      { kind: "field-chunk", id: 1, body: FIXTURE.body, block: second },
      fields,
    );
    expect(reply).toMatchObject({ kind: "field-refused", id: 1, body: FIXTURE.body, heldBytes: 0 });
    const late = fields.init(FIXTURE.body, second, "payload", "surveyed");
    expect(late).toMatchObject({ kind: "refused", message: expect.stringMatching(/block 0/u) });
    // A block posted for another body than its own.
    const other = `${FIXTURE.body.slice(0, -1)}${FIXTURE.body.endsWith("1") ? "2" : "1"}`;
    expect(fields.init(other, first, "payload", "surveyed").kind).toBe("refused");
    expect(fields.bodies).toEqual([]);
    expect(fields.heldBytes).toBe(0);
  });

  // R10.T11's lever: the wireframe's bakes skip the normals its slot drops, and nothing else moves.
  it.each([
    ["mesh", "face-differences"],
    ["double", "baked-offsets"],
  ] as const)(
    "bakes a patch without its %s normals where the source skips them, every other byte as with them",
    (normals, vertexPath) => {
      const fields = heldFields();
      const record = recordsOf("patch").find((r) => r.head[1] === "depth");
      if (record === undefined) {
        throw new Error("the fixture has its depth-only patch");
      }
      const [, , face, level, i, j] = record.head;
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const bakeWith = (
        skipped: boolean,
      ): { readonly bake: BakedPatch; readonly bytes: number } => {
        const source = {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: "skipped",
          ...(skipped ? { normals: "skipped" } : {}),
        } as const satisfies HeightSourceSetting;
        const { reply, transfer } = answerRequest(
          module,
          { kind: "bake", id: 4, key, generation: 1, settings: { vertexPath, normals, source } },
          fields,
        );
        if (reply.kind !== "baked") {
          throw new Error(`the patch was not baked: ${JSON.stringify(reply)}`);
        }
        const bytes = transfer.reduce<number>(
          (sum, buffer) => sum + (buffer instanceof ArrayBuffer ? buffer.byteLength : 0),
          0,
        );
        return { bake: reply.bake, bytes };
      };
      const baked = bakeWith(false);
      const skipped = bakeWith(true);
      const side = normals === "double" ? 129 : 65;
      expect([baked.bake.normals.length, skipped.bake.normals.length]).toEqual([
        side * side * 2,
        0,
      ]);
      expect({ ...skipped.bake, normals: null }).toEqual({ ...baked.bake, normals: null });
      expect(baked.bytes - skipped.bytes).toBe(side * side * 2 * 2);
    },
  );

  it("bakes the fixture's patches as the native bake does, layers and all", () => {
    const fields = heldFields();
    const direct = new SurfaceFields();
    const [system, index] = FIXTURE.body.split(".");
    const args = [BigInt(`0x${system ?? ""}`), Number.parseInt(index ?? "", 16)] as const;
    FIXTURE.blocks.forEach((block, n) => {
      const bytes = new Uint8Array(block);
      const taken =
        n === 0
          ? direct.fieldInit(...args, bytes, SigmaSurvey.Surveyed)
          : direct.fieldChunk(...args, bytes);
      taken.free();
    });
    const patches = recordsOf("patch");
    expect(patches).toHaveLength(6);
    for (const record of patches) {
      const [, name, face, level, i, j, path, normals, weights] = record.head;
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const settings: BakeSettings = {
        vertexPath: lookup(VERTEX_PATHS, path),
        normals: lookup(NORMALS, normals),
        source: {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: lookup(WEIGHTS, weights) satisfies WeightsLayerSetting,
        },
      };
      const { reply, transfer } = answerRequest(
        module,
        { kind: "bake", id: 3, key, generation: 5, settings },
        fields,
      );
      if (reply.kind !== "baked" || reply.bake.layers === null) {
        throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
      }
      const { bake } = reply;
      const layers = bake.layers;
      if (layers === null) {
        throw new Error(`${String(name)} has no layers`);
      }
      const raw = direct.bake(
        ...args,
        BigInt(`0x${FIXTURE.seed}`),
        key.face,
        key.level,
        key.i,
        key.j,
        WASM_VERTEX_PATH[settings.vertexPath],
        WASM_NORMAL_SCALE[settings.normals],
        WASM_WEIGHTS_LAYER[lookup(WEIGHTS, weights)],
        WASM_HORIZON_LAYER[lookup(WEIGHTS, weights)],
        WASM_NORMALS_LAYER.baked,
        0,
      );
      if (raw === undefined) {
        throw new Error(`${String(name)} was not baked directly`);
      }
      const rawNormals = raw.normals();
      raw.free();
      const digests = {
        heights: digestHex(f32Digest(bake.heights)),
        offsets: digestHex(f32Digest(bake.offsets ?? new Float32Array())),
        normals: digestHex(f32Digest(rawNormals)),
        weights: digestHex(byteDigest(layers.weights)),
        mask: digestHex(byteDigest(layers.surveyMask)),
      };
      expect({ name, ...digests }).toEqual({
        name,
        ...Object.fromEntries(Object.keys(digests).map((label) => [label, bitsOf(record, label)])),
      });
      expect(bake.normals).toEqual(packNormals(rawNormals));
      const scalars = {
        origin_x: bake.originM.x,
        origin_y: bake.originM.y,
        origin_z: bake.originM.z,
        origin_height: bake.originHeightM,
        lowest: bake.heightRangeM[0],
        highest: bake.heightRangeM[1],
        bounding_radius: bake.boundingRadiusM,
        skirt_depth: bake.skirtDepthM,
        bound: layers.boundM,
        sigma: layers.sigmaM,
      };
      expect(
        Object.fromEntries(Object.entries(scalars).map(([label, v]) => [label, bitsHex(v)])),
      ).toEqual(
        Object.fromEntries(Object.keys(scalars).map((label) => [label, bitsOf(record, label)])),
      );
      expect(paletteWords(layers.palette)).toEqual(record.lines.get("palette"));
      expect(String(layers.complete)).toBe(record.lines.get("complete")?.[0]);
      const unsurveyed = [...layers.unsurveyedCells].map(String);
      expect(unsurveyed.length === 0 ? ["-"] : unsurveyed).toEqual(record.lines.get("unsurveyed"));
      expect(transfer).toContain(layers.weights.buffer);
      expect(transfer).toContain(layers.unsurveyedCells.buffer);
      expect(transfer).toContain(layers.horizonNear.buffer);
      expect(transfer).toContain(layers.horizonRefusedCells.buffer);
      // The lit style's bakes make the horizon map with the weights; the wireframe's skip both.
      const mapped = layers.weights.length > 0;
      expect([layers.horizonNear.length, layers.horizonFar.length]).toEqual(
        mapped ? [65 * 65 * 4, 9 * 9 * 4] : [0, 0],
      );
    }
    direct.free();
  });

  it("drafts each fixture patch at double normals, its refined normals making it the whole bake, bit for bit (R10.T6.a)", () => {
    const fields = heldFields();
    const patches = recordsOf("patch");
    expect(patches).toHaveLength(6);
    let differing = 0;
    for (const record of patches) {
      const [, name, face, level, i, j, path, , weights] = record.head;
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const settings: BakeSettings = {
        vertexPath: lookup(VERTEX_PATHS, path),
        normals: "double",
        source: {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: lookup(WEIGHTS, weights) satisfies WeightsLayerSetting,
        },
      };
      const asked = (draft: boolean): BakedPatch => {
        const { reply } = answerRequest(
          module,
          { kind: "bake", id: 3, key, generation: 5, settings, ...(draft ? { draft: true } : {}) },
          fields,
        );
        if (reply.kind !== "baked") {
          throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
        }
        return reply.bake;
      };
      const whole = asked(false);
      const draft = asked(true);
      const { reply, transfer } = answerRequest(
        module,
        { kind: "refine-normals", id: 4, key, generation: 6, settings },
        fields,
      );
      if (reply.kind !== "normals-refined") {
        throw new Error(`${String(name)} was not refined: ${JSON.stringify(reply)}`);
      }
      const { refined } = reply;
      expect([whole.drafted, draft.drafted, refined.key, refined.generation]).toEqual([
        undefined,
        true,
        key,
        6,
      ]);
      expect(transfer).toEqual([refined.normals.buffer]);
      // Everything but the normals between the vertices is the whole bake's already.
      expect(withoutNormals(draft)).toEqual(withoutNormals(whole));
      const merged = mergeRefinedNormals(draftVertexBits(draft.normals), refined.normals);
      expect(halfBitsOf(merged)).toEqual(halfBitsOf(whole.normals));
      // A patch off the survey is the datum's, whose mean between the vertices is its own.
      differing += halfBitsOf(draft.normals).some((b, n) => b !== halfBitsOf(whole.normals)[n])
        ? 1
        : 0;
      expect((draft.layers?.complete ?? false) && refined.complete).toBe(
        whole.layers?.complete ?? false,
      );
    }
    expect(differing).toBeGreaterThanOrEqual(4);
  });

  it("bakes the horizon maps the native bake does, their words, completeness and refused cells", () => {
    const fields = heldFields();
    const maps = recordsOf("horizon");
    expect(maps).toHaveLength(2);
    for (const record of maps) {
      const [, name, face, level, i, j] = record.head;
      const patch = recordsOf("patch").find((p) => p.head[1] === name);
      if (patch === undefined) {
        throw new Error(`the fixture has no patch ${String(name)}`);
      }
      const [, , , , , , path, normals] = patch.head;
      const settings: BakeSettings = {
        vertexPath: lookup(VERTEX_PATHS, path),
        normals: lookup(NORMALS, normals),
        source: { kind: "body", body: FIXTURE.body, detailSeed: FIXTURE.seed, weights: "baked" },
      };
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const { reply } = answerRequest(
        module,
        { kind: "bake", id: 4, key, generation: 1, settings },
        fields,
      );
      if (reply.kind !== "baked" || reply.bake.layers === null) {
        throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
      }
      const layers = reply.bake.layers;
      const wordDigest = (words: Uint32Array): string =>
        digestHex(f64Digest(Float64Array.from(words)));
      expect({
        name,
        near: wordDigest(layers.horizonNear),
        far: wordDigest(layers.horizonFar),
      }).toEqual({
        name,
        near: bitsOf(record, "near"),
        far: bitsOf(record, "far"),
      });
      expect(String(layers.horizonComplete)).toBe(record.lines.get("horizon_complete")?.[0]);
      const refused = [...layers.horizonRefusedCells].map(String);
      expect(refused.length === 0 ? ["-"] : refused).toEqual(record.lines.get("refused"));
    }
  });

  it("gives each bake's palette the photometry of its materials, as the native materials name them", () => {
    const fields = heldFields();
    // Each material the fixture names with its properties, by its class and entry, as the module
    // draws it: the fixture's header holds no albedo scale, so c is 1 (R10.T10.b).
    const named = new Map<string, ReadonlyArray<number>>();
    for (const record of recordsOf("material")) {
      if (!record.bits.has("albedo_v")) {
        continue;
      }
      const [code, , entry] = record.lines.get("class") ?? [];
      named.set(`${String(code)}:${String(entry)}`, [
        ...["albedo_b", "albedo_v", "albedo_r"].map((l) =>
          Math.fround(fromBits(bitsOf(record, l))),
        ),
        Number(record.lines.get("phase_law")?.[0]),
        Math.fround(fromBits(bitsOf(record, "limb"))),
      ]);
    }
    /** Each slot's values: the empty and unnamed slots', the named slots', and the pinned pairs. */
    const empty: number[][] = [];
    const drawn: number[][] = [];
    const pinnedPairs: [number[], ReadonlyArray<number>][] = [];
    for (const record of recordsOf("patch")) {
      const [, name, face, level, i, j, path, normals, weights] = record.head;
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const settings: BakeSettings = {
        vertexPath: lookup(VERTEX_PATHS, path),
        normals: lookup(NORMALS, normals),
        source: {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: lookup(WEIGHTS, weights),
        },
      };
      const { reply, transfer } = answerRequest(
        module,
        { kind: "bake", id: 3, key, generation: 5, settings },
        fields,
      );
      if (reply.kind !== "baked" || reply.bake.layers === null) {
        throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
      }
      const { palette, photometry } = reply.bake.layers;
      expect(photometry).toHaveLength(8 * PHOTOMETRY_STRIDE);
      expect(transfer).toContain(photometry.buffer);
      for (let k = 0; k < 8; k += 1) {
        const code = palette[2 * k];
        const entry = palette[2 * k + 1];
        const values = [...photometry.subarray(PHOTOMETRY_STRIDE * k, PHOTOMETRY_STRIDE * (k + 1))];
        if (code === PALETTE_NONE || entry === PALETTE_NONE) {
          empty.push(values);
          continue;
        }
        drawn.push(values);
        const pinned = named.get(`${String(code)}:${String(entry)}`);
        if (pinned !== undefined) {
          pinnedPairs.push([values, pinned]);
        }
      }
    }
    expect(empty.every((values) => values.every((value) => value === 0))).toBe(true);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.filter((values) => !lawfulPhotometry(values))).toEqual([]);
    expect(pinnedPairs.length).toBeGreaterThan(0);
    for (const [values, pinned] of pinnedPairs) {
      expect(values).toEqual(pinned);
    }
  });

  it("gives each bake's palette its rocks' abundance at the patch's centre, as the module answers it alone (R11.T6.a)", () => {
    const fields = heldFields();
    const { direct, args } = directFields();
    const empty: number[] = [];
    const named: number[] = [];
    let palettes = 0;
    /** A palette that names a slot whose k is above 0. */
    let rockyPalette: Uint8Array | undefined;
    for (const record of recordsOf("patch")) {
      const [, name, face, level, i, j, path, normals, weights] = record.head;
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const settings: BakeSettings = {
        vertexPath: lookup(VERTEX_PATHS, path),
        normals: lookup(NORMALS, normals),
        source: {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: lookup(WEIGHTS, weights),
        },
      };
      const { reply, transfer } = answerRequest(
        module,
        { kind: "bake", id: 3, key, generation: 5, settings },
        fields,
      );
      if (reply.kind !== "baked" || reply.bake.layers === null) {
        throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
      }
      const { palette, rockAbundances } = reply.bake.layers;
      if (rockAbundances === undefined) {
        throw new Error(`${String(name)} was baked with no rock abundances`);
      }
      expect(transfer).toContain(rockAbundances.buffer);
      expect(rockAbundances).toEqual(
        direct.rockAbundances(...args, palette, key.face, key.level, key.i, key.j),
      );
      palettes += 1;
      for (let k = 0; k < 8; k += 1) {
        const k8 = rockAbundances[k] ?? Number.NaN;
        if (palette[2 * k] === PALETTE_NONE || palette[2 * k + 1] === PALETTE_NONE) {
          empty.push(k8);
        } else {
          named.push(k8);
          rockyPalette ??= k8 > 0 ? palette : undefined;
        }
      }
    }
    expect(empty.filter((k) => k !== 0)).toEqual([]);
    expect(named.filter((k) => !(k >= 0 && k <= Math.fround(0.4)))).toEqual([]);
    expect(palettes).toBeGreaterThan(0);
    // The Moon-like ground bears rocks: some named slot's k is above 0.
    expect(named.some((k) => k > 0)).toBe(true);
    expect(rockyPalette).toBeDefined();
    // The field's cell at the middle of a face the survey never reached, its coarse cell not held,
    // answers 0 for its named slots rather than a refusal.
    const unsurveyed = { face: 4, level: 6, i: 32, j: 32 } as const;
    const surveyed = new Set(
      FIXTURE.changes.flatMap((runs) =>
        runs.flatMap((run) => {
          if (run === "-") {
            return [];
          }
          const [first = 0, past = 0] = run.split("-").map(Number);
          return Array.from({ length: past - first }, (_, k) => first + k);
        }),
      ),
    );
    expect(surveyed.size).toBeGreaterThan(0);
    expect(surveyed.has((unsurveyed.face * 64 + unsurveyed.j) * 64 + unsurveyed.i)).toBe(false);
    expect(
      direct.rockAbundances(
        ...args,
        rockyPalette ?? new Uint8Array(16),
        unsurveyed.face,
        unsurveyed.level,
        unsurveyed.i,
        unsurveyed.j,
      ),
    ).toEqual(new Float32Array(8));
    direct.free();
  });

  it("gives each bake the winds of the field's cell at its patch's centre, the ocean map's there, as the module answers them alone (R11.T2.b)", () => {
    const fields = heldFields();
    const { direct, args } = directFields();
    const ocean = direct.oceanMap(...args);
    if (ocean === undefined) {
      direct.free();
      throw new Error("the module answered no ocean map of a field it holds");
    }
    const fieldLevel = ocean.level;
    const oceanCells = [...ocean.cells()];
    const oceanWinds = ocean.winds();
    ocean.free();
    /** Each bake's winds as posted and as the module answers them alone, and its cell's map's. */
    const baked: Array<{
      readonly name: string;
      readonly posted: ReadonlyArray<number> | null;
      readonly transferred: boolean;
      readonly alone: ReadonlyArray<number> | null;
      readonly mapped: ReadonlyArray<number> | null;
    }> = [];
    for (const record of recordsOf("patch")) {
      const [, name, face, level, i, j, path, normals, weights] = record.head;
      const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
      const settings: BakeSettings = {
        vertexPath: lookup(VERTEX_PATHS, path),
        normals: lookup(NORMALS, normals),
        source: {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: lookup(WEIGHTS, weights),
        },
      };
      const { reply, transfer } = answerRequest(
        module,
        { kind: "bake", id: 3, key, generation: 5, settings },
        fields,
      );
      if (reply.kind !== "baked" || reply.bake.layers === null) {
        throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
      }
      const { winds } = reply.bake.layers;
      const alone = direct.patchWinds(...args, key.face, key.level, key.i, key.j);
      // The ocean map's winds of the field's cell holding the patch, whose centre it holds too,
      // where the patch is no wider than a cell and the cell surveyed.
      const shift = 2 ** (key.level - fieldLevel);
      const at =
        key.level >= fieldLevel
          ? oceanCells.indexOf(
              fieldCellIndex({
                face: key.face,
                level: fieldLevel,
                i: Math.floor(key.i / shift),
                j: Math.floor(key.j / shift),
              }),
            )
          : -1;
      baked.push({
        name: String(name),
        posted: winds === undefined ? null : [...winds],
        transferred: winds === undefined || transfer.includes(winds.buffer),
        alone: alone === undefined ? null : [...alone],
        mapped:
          at < 0
            ? null
            : Array.from(
                oceanWinds.subarray(OCEAN_MAP_WIND_BYTES * at, OCEAN_MAP_WIND_BYTES * (at + 1)),
              ),
      });
    }
    // A bake posts the module's own answer, 24 bytes, or none where it answers none: a patch beyond
    // the survey, its centre's cell not held, as the fixture's `beyond` is.
    expect(baked.map(({ posted }) => posted ?? [])).toEqual(baked.map(({ alone }) => alone));
    expect(baked.filter(({ posted }) => posted !== null && posted.length !== 24)).toEqual([]);
    expect(baked.filter(({ transferred }) => !transferred)).toEqual([]);
    expect(baked.filter(({ posted }) => posted === null).length).toBeGreaterThan(0);
    // Each is the ocean map's winds of its cell.
    const onTheMap = baked.filter(({ mapped }) => mapped !== null);
    expect(onTheMap.length).toBeGreaterThan(0);
    expect(onTheMap.map(({ posted }) => posted)).toEqual(onTheMap.map(({ mapped }) => mapped));
    // The field's cell at the middle of a face the survey never reached holds no climate record:
    // no winds, rather than a refusal.
    expect(direct.patchWinds(...args, 4, 6, 32, 32)).toEqual(new Uint8Array());
    // None of a body not held, and the key checked as a bake's is.
    const [system, bodyIndex] = args;
    expect(direct.patchWinds(system, bodyIndex ^ 1, 1, 9, 0, 0)).toBeUndefined();
    expect(() => direct.patchWinds(...args, 1, 9, 600, 0)).toThrow(/outside level 9/u);
    direct.free();
  });

  it("answers the body's crater densities at each diameter asked, falling with diameter, with the module's speed table (R11.T2.b)", () => {
    const fields = heldFields();
    const diametersM = Float64Array.of(0.25, 1, 4, 16);
    const { reply, transfer } = answerRequest(
      module,
      { kind: "decoration-body", id: 7, body: FIXTURE.body, diametersM },
      fields,
    );
    if (reply.kind !== "decoration-body" || reply.answer === null) {
      throw new Error(`no decoration body: ${JSON.stringify(reply)}`);
    }
    const { cumulativePerKm2, windSpeedsMps } = reply.answer;
    expect(transfer).toEqual([cumulativePerKm2.buffer, windSpeedsMps.buffer]);
    expect(cumulativePerKm2).toHaveLength(diametersM.length);
    expect([...cumulativePerKm2].filter((n) => !(n > 0 && Number.isFinite(n)))).toEqual([]);
    const falls = [...cumulativePerKm2].slice(1).every((n, k) => n < (cumulativePerKm2[k] ?? 0));
    expect(falls).toBe(true);
    const { direct, args } = directFields();
    expect(direct.craterDensities(...args, diametersM)).toEqual(cumulativePerKm2);
    // The speed table is the ocean map's: code 0 calm, every later code faster.
    const ocean = direct.oceanMap(...args);
    expect(windSpeedsMps).toEqual(ocean?.windSpeedsMps());
    ocean?.free();
    expect(windSpeedsMps).toHaveLength(256);
    expect(windSpeedsMps[0]).toBe(0);
    expect([...windSpeedsMps].slice(1).every((v, c) => v > (windSpeedsMps[c] ?? 0))).toBe(true);
    // None of a body not held; a diameter that is not finite and positive refused whether or not
    // a field is held, and through the worker as a failure.
    const [system, bodyIndex] = args;
    expect(direct.craterDensities(system, bodyIndex ^ 1, diametersM)).toBeUndefined();
    const refusal = /a crater diameter must be finite and positive, got 0 m/u;
    expect(() => direct.craterDensities(...args, Float64Array.of(1, 0))).toThrow(refusal);
    expect(() => direct.craterDensities(system, bodyIndex ^ 1, Float64Array.of(0))).toThrow(
      refusal,
    );
    expect(() => direct.craterDensities(...args, Float64Array.of(Number.NaN))).toThrow(
      /finite and positive, got NaN m/u,
    );
    expect(
      answerRequest(
        module,
        { kind: "decoration-body", id: 8, body: FIXTURE.body, diametersM: Float64Array.of(0) },
        fields,
      ).reply,
    ).toEqual({
      kind: "decoration-body-failed",
      id: 8,
      body: FIXTURE.body,
      message: "a crater diameter must be finite and positive, got 0 m",
    });
    direct.free();
  });

  it("answers the fixture's class map, a texel for each surveyed cell, packed with none elsewhere (R10.T10.d)", () => {
    const fields = heldFields();
    const { reply, transfer } = answerRequest(
      module,
      { kind: "class-map", id: 4, body: FIXTURE.body, detailSeed: FIXTURE.seed },
      fields,
    );
    if (reply.kind !== "class-map" || reply.map === null) {
      throw new Error(`no class map: ${JSON.stringify(reply)}`);
    }
    const { map } = reply;
    expect(transfer).toContain(map.weights.buffer);
    // The Moon-like field is at the map's level: a texel is a field cell, surveyed whole or not.
    expect([map.level, map.fieldLevel, map.complete]).toEqual([CLASS_MAP_LEVEL, 6, true]);
    const surveyed = FIXTURE.changes.flatMap((runs) =>
      runs.flatMap((run) => {
        if (run === "-") {
          return [];
        }
        const [first = 0, past = 0] = run.split("-").map(Number);
        return Array.from({ length: past - first }, (_, k) => first + k);
      }),
    );
    expect([...map.texels]).toEqual([...new Set(surveyed)].toSorted((a, b) => a - b));
    expect([...map.fractions].every((share) => share === 1)).toBe(true);
    const classes = map.classes.length / 2;
    expect(classes).toBeGreaterThan(0);
    for (let t = 0; t < map.texels.length; t += 1) {
      const bytes = map.weights.subarray(t * classes, (t + 1) * classes);
      expect(bytes.reduce((sum, b) => sum + b, 0)).toBe(255);
    }
    // Each class named by the palette drawn as the lit terrain draws its slot, the rest all 0.
    const unnamed: number[][] = [];
    const named: number[][] = [];
    for (let k = 0; k < classes; k += 1) {
      const values = [
        ...map.photometry.subarray(PHOTOMETRY_STRIDE * k, PHOTOMETRY_STRIDE * (k + 1)),
      ];
      (map.classes[2 * k + 1] === PALETTE_NONE ? unnamed : named).push(values);
    }
    expect(unnamed.filter((values) => values.some((value) => value !== 0))).toEqual([]);
    expect(named.filter((values) => !lawfulPhotometry(values))).toEqual([]);
    const packed = classMapTexelsOf(map);
    if (packed === null) {
      throw new Error("the map has classes");
    }
    const held = new Set(map.texels);
    const totals: number[] = [];
    for (let index = 0; index < 6 * 4 ** CLASS_MAP_LEVEL; index += 1) {
      const cell = fieldCellAt(CLASS_MAP_LEVEL, index);
      const side = 2 ** CLASS_MAP_LEVEL;
      const centre = faceUvToXyz(
        cell.face,
        stToUv((cell.i + 0.5) / side),
        stToUv((cell.j + 0.5) / side),
      );
      const total = classWeightsAt(packed, centre).reduce((sum, w) => sum + w, 0);
      if (held.has(index)) {
        totals.push(total);
      } else if (total !== 0) {
        throw new Error(`cell ${String(index)}, not surveyed, holds weight ${String(total)}`);
      }
    }
    expect(totals).toHaveLength(map.texels.length);
    expect(totals.filter((total) => Math.abs(total - 1) > 1e-12)).toEqual([]);
  });

  describe("the fixture's normal map beside its class map (R10.T10.g)", () => {
    it("answers it at the field's level and complete, its arrays transferred", () => {
      const { map, transfer } = fixtureClassMap();
      expect([
        map.normalLevel,
        map.normalsComplete,
        transfer.some((buffer) => buffer === map.normalCells.buffer),
        transfer.some((buffer) => buffer === map.normalPairs.buffer),
      ]).toEqual([6, true, true, true]);
    });

    it("holds the eight surveyed cells, rising: the class map's texels, the field at its level", () => {
      const { map } = fixtureClassMap();
      expect([[...map.normalCells], map.normalCells.length, map.normalPairs.length]).toEqual([
        [...map.texels],
        8,
        16,
      ]);
    });

    it("holds the module's own answer, its pairs narrowed to half floats as a bake's", () => {
      const { map } = fixtureClassMap();
      const direct = moduleNormalMap();
      expect([direct.level, direct.complete, direct.cells]).toEqual([
        6,
        true,
        [...map.normalCells],
      ]);
      expect([...map.normalPairs]).toEqual([...packNormals(direct.pairs)]);
    });

    it("holds each cell's root doubled normal at its centre, the odd–odd sample, to the bit", () => {
      const { map } = fixtureClassMap();
      const { pairs } = moduleNormalMap();
      const faces = new Set([...map.normalCells].map((c) => fieldCellAt(6, c).face));
      expect(faces.size).toBe(1);
      const [face = 0] = faces;
      const doubled = rootDoubledNormals(face);
      const differing = [...map.normalCells].filter((c, k) => {
        const cell = fieldCellAt(6, c);
        const at = 2 * (129 * (2 * cell.j + 1) + (2 * cell.i + 1));
        return pairs[2 * k] !== doubled[at] || pairs[2 * k + 1] !== doubled[at + 1];
      });
      expect(differing).toEqual([]);
    });

    it("decodes each pair to a unit normal facing out, within 60° of the radial at its cell's centre", () => {
      const { map } = fixtureClassMap();
      const off = [...map.normalCells].filter((c, k) => {
        const cell = fieldCellAt(6, c);
        const n = decodeOctahedral(
          map.normalPairs[2 * k] ?? NaN,
          map.normalPairs[2 * k + 1] ?? NaN,
        );
        const [x, y, z] = faceUvToXyz(
          cell.face,
          stToUv((cell.i + 0.5) / 64),
          stToUv((cell.j + 0.5) / 64),
        );
        const outward = (n.x * x + n.y * y + n.z * z) / Math.hypot(x, y, z);
        return Math.abs(Math.hypot(n.x, n.y, n.z) - 1) > 1e-14 || !(outward > 0.5);
      });
      expect(off).toEqual([]);
    });
  });

  it("reads the fixture's points as the native readings do", () => {
    const fields = heldFields();
    const readings = recordsOf("reading");
    expect(readings).toHaveLength(8);
    const answered = readings.map((record) => {
      const [, face, u, v, baseline] = record.head;
      const at: FacePoint = { face: faceOf(face), u: fromBits(u), v: fromBits(v) };
      const reading = fields.reading(FIXTURE.body, FIXTURE.seed, at, fromBits(baseline));
      return reading === null
        ? null
        : {
            elevation: bitsHex(reading.elevationM),
            elevation_sigma: bitsHex(reading.elevationSigmaM),
            slope_rms: bitsHex(reading.slopeRmsRad),
            slope_sigma: bitsHex(reading.slopeSigmaRad),
            slope_baseline: bitsHex(reading.slopeBaselineM),
            resolution: bitsHex(reading.resolutionM),
            resolved: String(reading.resolved),
          };
    });
    const pinned = readings.map((record) =>
      record.lines.has("none")
        ? null
        : {
            elevation: bitsOf(record, "elevation"),
            elevation_sigma: bitsOf(record, "elevation_sigma"),
            slope_rms: bitsOf(record, "slope_rms"),
            slope_sigma: bitsOf(record, "slope_sigma"),
            slope_baseline: bitsOf(record, "slope_baseline"),
            resolution: bitsOf(record, "resolution"),
            resolved: record.lines.get("resolved")?.[0],
          },
    );
    expect(answered).toEqual(pinned);
    expect(pinned.filter((r) => r === null)).toHaveLength(4);
  });

  it("ranges the fixture's lines of sight as the native march does", () => {
    const fields = heldFields();
    const sights = recordsOf("slant");
    expect(sights.map((r) => [...r.lines.keys()][0])).toEqual([
      "ground",
      "not_surveyed",
      "no_ground",
    ]);
    const answered = sights.map((record) => {
      const [ox, oy, oz, dx, dy, dz, reach] = record.head.slice(1).map(fromBits);
      if (
        ox === undefined ||
        oy === undefined ||
        oz === undefined ||
        dx === undefined ||
        dy === undefined ||
        dz === undefined ||
        reach === undefined
      ) {
        throw new Error(`a malformed line of sight: ${record.head.join(" ")}`);
      }
      const sight = fields.slantRange(
        FIXTURE.body,
        FIXTURE.seed,
        [ox, oy, oz],
        [dx, dy, dz],
        reach,
      );
      return sight.kind === "ground"
        ? {
            kind: sight.kind,
            range: bitsHex(sight.rangeM),
            sigma: sight.sigmaM === null ? null : bitsHex(sight.sigmaM),
            resolved: String(sight.resolved),
            hit: sight.hitM.map(bitsHex),
            at: [String(sight.at.face), bitsHex(sight.at.u), bitsHex(sight.at.v)],
          }
        : { kind: sight.kind };
    });
    const pinned = sights.map((record) => {
      if (record.lines.has("no_ground")) {
        return { kind: "no-ground" };
      }
      if (record.lines.has("not_surveyed")) {
        return { kind: "not-surveyed" };
      }
      return {
        kind: "ground",
        range: bitsOf(record, "range"),
        sigma: record.lines.has("sigma") ? null : bitsOf(record, "sigma"),
        resolved: record.lines.get("resolved")?.[0],
        hit: ["hit_x", "hit_y", "hit_z"].map((label) => bitsOf(record, label)),
        at: record.lines.get("at"),
      };
    });
    expect(answered).toEqual(pinned);
  });

  /** The fixture's lines of sight: origin, direction and reach of each `slant` record. */
  function fixtureSights(): {
    readonly originM: { readonly x: number; readonly y: number; readonly z: number };
    readonly direction: { readonly x: number; readonly y: number; readonly z: number };
    readonly maxM: number;
  }[] {
    return recordsOf("slant").map((record) => {
      const [ox, oy, oz, dx, dy, dz, reach] = record.head.slice(1).map(fromBits);
      if (
        ox === undefined ||
        oy === undefined ||
        oz === undefined ||
        dx === undefined ||
        dy === undefined ||
        dz === undefined ||
        reach === undefined
      ) {
        throw new Error(`a malformed line of sight: ${record.head.join(" ")}`);
      }
      return {
        originM: { x: ox, y: oy, z: oz },
        direction: { x: dx, y: dy, z: dz },
        maxM: reach,
      };
    });
  }

  it("reads each line of sight's whole readout as the separate queries do, over each baseline (R10.T12)", () => {
    const fields = heldFields();
    const readouts: SurfaceGroundReadout[] = [];
    const separate: unknown[] = [];
    for (const { originM, direction, maxM } of fixtureSights()) {
      for (const slopeBaselineM of [2, 5, 100] as const) {
        readouts.push(
          fields.groundReadout(FIXTURE.body, FIXTURE.seed, {
            originM,
            direction,
            maxM,
            slopeBaselineM,
            padWidthM: 1,
            seasonMeanAnomalyRad: 1,
          }),
        );
        const line = fields.slantRange(
          FIXTURE.body,
          FIXTURE.seed,
          [originM.x, originM.y, originM.z],
          [direction.x, direction.y, direction.z],
          maxM,
        );
        if (line.kind !== "ground") {
          separate.push({ kind: line.kind });
          continue;
        }
        const { kind, ...sight } = line;
        const { at } = sight;
        const material = fields.material(FIXTURE.body, FIXTURE.seed, at);
        separate.push({
          kind,
          sight,
          reading: fields.reading(FIXTURE.body, FIXTURE.seed, at, slopeBaselineM),
          material: { classCode: material?.classCode, entry: material?.entry },
          properties: {
            // The Moon's regolith: a capacity, NAVFAC's constant friction, and the month's
            // temperature, which a constant does not read.
            bearingCapacityPa: expect.any(Number),
            // The capacity's slope is the 2 m reading's whatever the baseline.
            capacitySlopeRad: fields.reading(FIXTURE.body, FIXTURE.seed, at, 2)?.slopeRmsRad,
            padFriction: 0.2,
            frictionOnTemperature: false,
            temperatureK: expect.any(Number),
          },
        });
      }
    }
    expect(readouts).toEqual(separate);
    expect(
      readouts.every((r) => r.kind !== "ground" || (r.properties.bearingCapacityPa ?? 0) > 0),
    ).toBe(true);
    // The ground below, and low across the second survey to its margin, and up and away.
    expect(readouts.map((r) => r.kind)).toEqual([
      ...Array.from({ length: 3 }, () => "ground"),
      ...Array.from({ length: 3 }, () => "not-surveyed"),
      ...Array.from({ length: 3 }, () => "no-ground"),
    ]);
  });

  it("answers a readout of a body whose field is not held as not surveyed", () => {
    const fields = new WorkerFields(module);
    const [sight] = fixtureSights();
    if (sight === undefined) {
      throw new Error("the fixture has a line of sight");
    }
    expect(
      fields.groundReadout(FIXTURE.body, FIXTURE.seed, {
        ...sight,
        slopeBaselineM: 2,
        padWidthM: 1,
        seasonMeanAnomalyRad: undefined,
      }),
    ).toEqual({ kind: "not-surveyed" });
  });

  it("refuses a readout's setting out of its range, a season that is not finite among them, rather than trapping", () => {
    const fields = heldFields();
    const [sight] = fixtureSights();
    if (sight === undefined) {
      throw new Error("the fixture has a line of sight");
    }
    const read = (slopeBaselineM: number, padWidthM: number, season: number | undefined) => () =>
      fields.groundReadout(FIXTURE.body, FIXTURE.seed, {
        ...sight,
        // @ts-expect-error -- a baseline the type rules out, which the module refuses too.
        slopeBaselineM,
        padWidthM,
        seasonMeanAnomalyRad: season,
      });
    for (const baseline of [3, 0, -2, Number.NaN, 2 + 2 ** -50]) {
      expect(read(baseline, 1, undefined)).toThrow(/slope baseline .* none of the readout's/u);
    }
    for (const pad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(read(2, pad, undefined)).toThrow(/pad width .* not finite and positive/u);
    }
    for (const season of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(read(2, 1, season)).toThrow(/mean anomaly .* not finite/u);
    }
    expect(() =>
      fields.groundReadout(FIXTURE.body, FIXTURE.seed, {
        ...sight,
        originM: { x: 0, y: 0, z: 0.5 },
        slopeBaselineM: 2,
        padWidthM: 1,
        seasonMeanAnomalyRad: undefined,
      }),
    ).toThrow(/origin/u);
    // Still the module it was: the next readout is answered.
    expect(read(2, 1, -1e9)().kind).toBe("ground");
  });

  it("names the fixture's materials as the native classifier does", () => {
    const fields = heldFields();
    const materials = recordsOf("material");
    expect(materials).toHaveLength(4);
    const answered = materials.map((record) => {
      const [, face, u, v] = record.head;
      const at: FacePoint = { face: faceOf(face), u: fromBits(u), v: fromBits(v) };
      const material = fields.material(FIXTURE.body, FIXTURE.seed, at);
      if (material === null) {
        return null;
      }
      const p = material.properties;
      return {
        class: [
          String(material.classCode),
          "entry",
          material.entry === null ? "-" : String(material.entry),
        ],
        properties:
          p === null
            ? null
            : {
                albedo: p.normalAlbedoBvr.map(bitsHex),
                phase_law: String(p.phaseLaw),
                limb: bitsHex(p.limbParameter),
                grain_density: bitsHex(p.grainDensityKgM3),
                transition: bitsHex(p.transitionK),
                mechanics: String(p.mechanics),
              },
      };
    });
    const pinned = materials.map((record) =>
      record.lines.has("none")
        ? null
        : {
            class: record.lines.get("class"),
            properties: record.bits.has("albedo_v")
              ? {
                  albedo: ["albedo_b", "albedo_v", "albedo_r"].map((l) => bitsOf(record, l)),
                  phase_law: record.lines.get("phase_law")?.[0],
                  limb: bitsOf(record, "limb"),
                  grain_density: bitsOf(record, "grain_density"),
                  transition: bitsOf(record, "transition"),
                  mechanics: record.lines.get("mechanics")?.[0],
                }
              : null,
          },
    );
    expect(answered).toEqual(pinned);
    expect(pinned.filter((m) => m !== null)).toHaveLength(2);
  });

  it("bakes the same again every patch the rebake rule passes over at a block", () => {
    const fields = new WorkerFields(module);
    const firstPayload = FIXTURE.payloads.filter((p) => p === 1).length;
    FIXTURE.blocks.slice(0, firstPayload).forEach((block, n) => {
      const taken =
        n === 0
          ? fields.init(FIXTURE.body, block, "payload", "surveyed")
          : fields.chunk(FIXTURE.body, block);
      expect(taken.kind).toBe("taken");
    });
    const bakeAll = (): BakedPatch[] =>
      recordsOf("patch").map((record) => {
        const [, , face, level, i, j, path, normals, weights] = record.head;
        const source = {
          kind: "body",
          body: FIXTURE.body,
          detailSeed: FIXTURE.seed,
          weights: lookup(WEIGHTS, weights),
        } as const satisfies HeightSourceSetting;
        const bake = fields.bake(
          { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) },
          1,
          { vertexPath: lookup(VERTEX_PATHS, path), normals: lookup(NORMALS, normals), source },
          source,
        );
        if (bake === null) {
          throw new Error(`${record.head.join(" ")} was not baked`);
        }
        return bake;
      });
    const before = bakeAll();
    const flagged = before.map(() => false);
    for (const block of FIXTURE.blocks.slice(firstPayload)) {
      const taken = fields.chunk(FIXTURE.body, block);
      if (taken.kind !== "taken" || taken.block === null) {
        throw new Error("the second payload's block was not taken");
      }
      const { block: answer } = taken;
      before.forEach((bake, n) => {
        flagged[n] = (flagged[n] ?? false) || needsRebake(bake.layers, answer);
      });
    }
    const after = bakeAll();
    // The bakes passed over are the same bytes, their horizon maps' words and refused cells too.
    expect(passedOver(after, flagged)).toEqual(passedOver(before, flagged));
    // The second survey changes the masks of patches beside it and the incomplete ones, and, with
    // the lit bakes' maps on, a patch surveyed whole by the cells it brings that the patch's far
    // field was refused for (R10.T8.b's third case).
    expect(flagged.filter(Boolean).length).toBeGreaterThan(0);
    const byMapAlone = before.filter(
      (bake, n) =>
        flagged[n] === true &&
        bake.layers?.complete === true &&
        bake.layers.unsurveyedCells.length === 0 &&
        bake.layers.horizonRefusedCells.length > 0,
    );
    expect(byMapAlone.length).toBeGreaterThan(0);
    // A block sent again brings nothing: every complete bake is passed over, and bakes the same.
    const again = FIXTURE.blocks.at(-1);
    if (again === undefined) {
      throw new Error("the fixture has blocks");
    }
    const resent = fields.chunk(FIXTURE.body, again);
    if (resent.kind !== "taken" || resent.block === null) {
      throw new Error("the block sent again was not taken");
    }
    const { block: none } = resent;
    expect([none.newlySurveyed.length, none.newlyHeld.length]).toEqual([0, 0]);
    const kept = after.map((bake) => needsRebake(bake.layers, none));
    expect(kept.filter((k) => !k).length).toBeGreaterThan(0);
    expect(passedOver(bakeAll(), kept)).toEqual(passedOver(after, kept));
  });

  it("answers no reading, material or bake of a body whose field is not held", () => {
    const fields = new WorkerFields(module);
    const at: FacePoint = { face: 1, u: 0, v: 0 };
    expect(fields.reading(FIXTURE.body, FIXTURE.seed, at, 2)).toBeNull();
    expect(fields.material(FIXTURE.body, FIXTURE.seed, at)).toBeNull();
    expect(fields.slantRange(FIXTURE.body, FIXTURE.seed, [0, 2e6, 0], [0, -1, 0], 1e7)).toEqual({
      kind: "not-surveyed",
    });
    const bake = answerRequest(
      module,
      {
        kind: "bake",
        id: 1,
        key: { face: 1, level: 7, i: 47, j: 45 },
        generation: 1,
        settings: {
          vertexPath: "face-differences",
          normals: "mesh",
          source: { kind: "body", body: FIXTURE.body, detailSeed: FIXTURE.seed, weights: "baked" },
        },
      },
      fields,
    );
    expect(bake.reply.kind).toBe("bake-unsurveyed");
  });

  it("refuses every argument out of its range, rather than trapping", () => {
    const fields = heldFields();
    const read = (at: FacePoint, baselineM: number) => () =>
      fields.reading(FIXTURE.body, FIXTURE.seed, at, baselineM);
    const sight =
      (
        origin: readonly [number, number, number],
        direction: readonly [number, number, number],
        reach: number,
      ) =>
      () =>
        fields.slantRange(FIXTURE.body, FIXTURE.seed, origin, direction, reach);
    const at: FacePoint = { face: 1, u: 0, v: 0 };
    expect(read({ face: 1, u: 2, v: 0 }, 2)).toThrow(/not a point of a face/u);
    expect(read({ face: 1, u: Number.NaN, v: 0 }, 2)).toThrow(/not a point of a face/u);
    expect(read(at, 0)).toThrow(/baseline/u);
    expect(read(at, 1e-4)).toThrow(/baseline/u);
    expect(read(at, 1e8)).toThrow(/baseline/u);
    expect(sight([0, 0, 0.5], [0, 0, -1], 1e7)).toThrow(/origin/u);
    expect(sight([1e13, 0, 0], [-1, 0, 0], 1e7)).toThrow(/origin/u);
    expect(sight([0, 2e6, 0], [1e-200, 0, 0], 1e7)).toThrow(/direction/u);
    expect(sight([0, 2e6, 0], [0, -1e200, 0], 1e7)).toThrow(/direction/u);
    expect(sight([0, 2e6, 0], [0, -1, 0], 1e13)).toThrow(/reach/u);
    expect(sight([0, 2e6, 0], [0, -1, 0], -1)).toThrow(/reach/u);
    const direct = new SurfaceFields();
    const [system] = FIXTURE.body.split(".");
    const id = BigInt(`0x${system ?? ""}`);
    expect(() => direct.fieldRelease(id, 70_000)).toThrow(/body index/u);
    expect(() => direct.material(id, 3, 0n, 6, 0, 0)).toThrow(/face/u);
    expect(() => direct.material(id, 3, 0n, 263, 0, 0)).toThrow(/face/u);
    expect(() => direct.bake(id, 3, 0n, 1, 300, 0, 0, 0, 0, 0, 0, 0, 0)).toThrow(/level/u);
    expect(() => direct.bake(id, 3, 0n, 1, 5, 99, 0, 0, 0, 0, 0, 0, 0)).toThrow(/outside level 5/u);
    expect(() => direct.bake(id, 3, 0n, 1, 5, 0, 0, 0, 0, 0, 0, 0, -1)).toThrow(/skirt/u);
    // The palette's photometry (R10.T10.b): none without a field, and a palette refused whole.
    const empty = new Uint8Array(16).fill(PALETTE_NONE);
    expect(direct.photometry(id, 3, empty)).toBeUndefined();
    expect(() => direct.photometry(id, 3, new Uint8Array(15))).toThrow(/palette of 15 bytes/u);
    const [first] = FIXTURE.blocks;
    if (first === undefined) {
      throw new Error("the fixture has a block 0");
    }
    const [, index] = FIXTURE.body.split(".");
    const bodyIndex = Number.parseInt(index ?? "", 16);
    direct.fieldInit(id, bodyIndex, new Uint8Array(first), SigmaSurvey.Surveyed).free();
    const slot = (code: number, entry: number): Uint8Array =>
      Uint8Array.from([code, entry, ...empty.subarray(2)]);
    expect(direct.photometry(id, bodyIndex, empty)).toEqual(new Float32Array(40));
    expect(() => direct.photometry(id, bodyIndex, slot(200, 0))).toThrow(/class code 200/u);
    expect(() => direct.photometry(id, bodyIndex, slot(1, 20))).toThrow(/no palette holds/u);
    expect(() => direct.photometry(id, bodyIndex, slot(1, 14))).toThrow(/past a palette/u);
    // Each slot's rock abundance at a patch's centre (R11.T6.a): 0 for an empty slot, the key and
    // the palette checked as the photometry's is, `undefined` for a body not held.
    expect(direct.rockAbundances(id, bodyIndex, empty, 1, 9, 0, 0)).toEqual(new Float32Array(8));
    expect(direct.rockAbundances(id, bodyIndex ^ 1, empty, 1, 9, 0, 0)).toBeUndefined();
    expect(() => direct.rockAbundances(id, bodyIndex, new Uint8Array(15), 1, 9, 0, 0)).toThrow(
      /palette of 15 bytes/u,
    );
    expect(() => direct.rockAbundances(id, bodyIndex, slot(200, 0), 1, 9, 0, 0)).toThrow(
      /class code 200/u,
    );
    expect(() => direct.rockAbundances(id, bodyIndex, empty, 1, 9, 600, 0)).toThrow(
      /outside level 9/u,
    );
    expect(() => direct.rockAbundances(id, bodyIndex, slot(1, 20), 1, 9, 0, 0)).toThrow(
      /no palette holds/u,
    );
    expect(() => direct.rockAbundances(id, bodyIndex, slot(1, 14), 1, 9, 0, 0)).toThrow(
      /past a palette/u,
    );
    direct.free();
  });

  it("answers the Earth-like field's level charge as the native worker, below the stated bound where a level evaluates no channel (R09.T8.d (b3))", () => {
    const fields = new WorkerFields(module);
    const answers = EARTH.blocks.map((block, n) =>
      n === 0
        ? fields.init(EARTH.body, block, "payload", "skipped")
        : fields.chunk(EARTH.body, block),
    );
    const last = answers.at(-1);
    if (last?.kind !== "taken" || last.block === null) {
      throw new Error("the Earth-like fixture's last block was not taken");
    }
    const { levels, chargeM } = last.block;
    expect(EARTH.charge).toHaveLength(25);
    expect([...levels].map(bitsHex)).toEqual(EARTH.levels);
    expect([...chargeM].map(bitsHex)).toEqual(EARTH.charge);
    const stated = (n: number): number => levels[4 * n] ?? Number.NaN;
    expect([...chargeM].filter((charge, n) => charge < stated(n)).length).toBeGreaterThan(0);
    expect([...chargeM].every((charge, n) => charge <= stated(n))).toBe(true);
  });

  it("names at every vertex of a finest-level bake of three classes the slot of the worker's material there (R10.T12)", () => {
    const fields = new WorkerFields(module);
    const taken = EARTH.blocks.map(
      (block, n) =>
        (n === 0
          ? fields.init(EARTH.body, block, "payload", "surveyed")
          : fields.chunk(EARTH.body, block)
        ).kind,
    );
    expect(taken).toEqual(EARTH.blocks.map(() => "taken"));
    const source = {
      kind: "body",
      body: EARTH.body,
      detailSeed: EARTH.seed,
      weights: "baked",
    } as const satisfies HeightSourceSetting;
    const bake = fields.bake(
      EARTH.patch,
      1,
      { vertexPath: "face-differences", normals: "mesh", source },
      source,
    );
    if (bake?.layers === null || bake?.layers === undefined) {
      throw new Error("the Earth-like patch was not baked with its layers");
    }
    const { palette, weights } = bake.layers;
    // The module's bake is the native one's.
    expect([paletteWords(palette), digestHex(byteDigest(weights))]).toEqual([
      EARTH.palette,
      EARTH.weights,
    ]);
    const word = (slot: number | null): string => {
      if (slot === null) {
        return "none";
      }
      const entry = palette[2 * slot + 1];
      return `${String(palette[2 * slot])}:${entry === PALETTE_NONE ? "-" : String(entry)}`;
    };
    const named = EARTH.materials.map((_, v) =>
      dominantSlot([...weights.subarray(8 * v, 8 * v + 8)]),
    );
    // At every vertex, the dominant weight's slot is the worker's material there.
    expect(named.map(word)).toEqual(EARTH.materials);
    expect(new Set(named).size).toBe(3);
    // The module's own material query gives the native answers pinned: at the first vertex of
    // each class, and on a 5 × 5 grid of the patch.
    const side = 64 * 2 ** EARTH.patch.level;
    const pointOf = (v: number): FacePoint => ({
      face: EARTH.patch.face,
      u: stToUv((64 * EARTH.patch.i + (v % 65)) / side),
      v: stToUv((64 * EARTH.patch.j + Math.floor(v / 65)) / side),
    });
    const sample = [
      ...new Set([
        ...EARTH.materials.map((m) => EARTH.materials.indexOf(m)),
        ...[0, 16, 32, 48, 64].flatMap((y) => [0, 16, 32, 48, 64].map((x) => 65 * y + x)),
      ]),
    ];
    const asked = sample.map((v) => {
      const material = fields.material(EARTH.body, EARTH.seed, pointOf(v));
      return material === null
        ? "none"
        : `${String(material.classCode)}:${material.entry === null ? "-" : String(material.entry)}`;
    });
    expect(asked).toEqual(sample.map((v) => EARTH.materials[v]));
  });

  describe("the maturity layer and its nodes (R10.T1.c's client half)", () => {
    it("counts the module's nodes a level as the twin does", () => {
      expect(maturityNodeCount()).toBe(MATURITY_NODES);
    });

    it("bakes no layer where the header carries no maturity, posts none, and repeats each slot's photometry at every node (test 3)", () => {
      const fields = heldFields();
      const { direct, args, seed } = directFields();
      for (const record of recordsOf("patch")) {
        const [, name, face, level, i, j, path, normals, weights] = record.head;
        const key = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
        const weightsLayer = lookup(WEIGHTS, weights);
        const settings: BakeSettings = {
          vertexPath: lookup(VERTEX_PATHS, path),
          normals: lookup(NORMALS, normals),
          source: {
            kind: "body",
            body: FIXTURE.body,
            detailSeed: FIXTURE.seed,
            weights: weightsLayer,
          },
        };
        const { reply } = answerRequest(
          module,
          { kind: "bake", id: 3, key, generation: 5, settings },
          fields,
        );
        if (reply.kind !== "baked" || reply.bake.layers === null) {
          throw new Error(`${String(name)} was not baked: ${JSON.stringify(reply)}`);
        }
        const { layers } = reply.bake;
        expect([name, Object.hasOwn(layers, "maturity")]).toEqual([name, false]);
        const raw = direct.bake(
          ...args,
          seed,
          key.face,
          key.level,
          key.i,
          key.j,
          WASM_VERTEX_PATH[settings.vertexPath],
          WASM_NORMAL_SCALE[settings.normals],
          WASM_WEIGHTS_LAYER[weightsLayer],
          WASM_HORIZON_LAYER[weightsLayer],
          WASM_NORMALS_LAYER.baked,
          0,
        );
        expect([name, raw?.maturity().length]).toEqual([name, 0]);
        raw?.free();
        const nodes = direct.maturityNodes(...args, layers.palette, key.level);
        expect(nodes).toHaveLength(8 * 2 * MATURITY_NODES * 3);
        const misses: unknown[] = [];
        for (let k = 0; k < 8; k += 1) {
          for (let at = 0; at < 2 * MATURITY_NODES; at += 1) {
            for (let c = 0; c < 3; c += 1) {
              const node = nodes?.[6 * MATURITY_NODES * k + 3 * at + c];
              if (node !== layers.photometry[PHOTOMETRY_STRIDE * k + c]) {
                misses.push([name, k, at, c, node]);
              }
            }
          }
        }
        expect(misses).toEqual([]);
      }
      direct.free();
    });

    describe("on TEST MOON weathered (decision-r10-t1c-client-scope §2.5, test 10)", () => {
      const WEATHERED = parseTerrainGolden(weatheredFixture);
      /** The point's figure: a sphere, the ratio taken about the body-fixed pole. */
      const WEATHERED_SPHERE: BodyFigure = {
        equatorialRadiusM: 1.7374e6,
        polarRadiusM: 1.7374e6,
        pole: null,
      };

      /** A worker's fields holding payloads 1 and 2's blocks, posted in turn as the native writer. */
      function weatheredFields(): WorkerFields {
        const fields = new WorkerFields(module);
        const blocks = WEATHERED.payloads.slice(0, 2).flatMap(({ blocksHex }) => blocksHex);
        blocks.forEach((hex, n) => {
          const block = bytesOf(hex);
          const request: HeightWorkerRequest =
            n === 0
              ? {
                  kind: "field-init",
                  id: n,
                  body: WEATHERED.body,
                  block,
                  form: "payload",
                  sigma: "surveyed",
                }
              : { kind: "field-chunk", id: n, body: WEATHERED.body, block };
          const { reply } = answerRequest(module, request, fields);
          if (reply.kind !== "field-held") {
            throw new Error(`block ${String(n)} was refused: ${JSON.stringify(reply)}`);
          }
        });
        return fields;
      }

      it("bakes each pinned patch's codes and nodes as the native bake does, bit for bit, both transferred", () => {
        const patches = WEATHERED.maturity?.patches ?? [];
        expect(patches.map(({ key }) => key.level)).toEqual([8, 13, 17]);
        const fields = weatheredFields();
        const digests = patches.map(({ key }) => {
          const { reply, transfer } = answerRequest(
            module,
            {
              kind: "bake",
              id: 7,
              key,
              generation: 1,
              settings: {
                vertexPath: "face-differences",
                normals: "mesh",
                source: {
                  kind: "body",
                  body: WEATHERED.body,
                  detailSeed: WEATHERED.seed,
                  weights: "baked",
                },
              },
            },
            fields,
          );
          if (reply.kind !== "baked") {
            throw new Error(`level ${String(key.level)} was not baked: ${JSON.stringify(reply)}`);
          }
          const maturity = reply.bake.layers?.maturity;
          if (maturity === undefined) {
            throw new Error(`level ${String(key.level)} was baked without its maturity layer`);
          }
          expect([maturity.codes.length, maturity.nodes.length]).toEqual([
            2 * 65 * 65,
            8 * 2 * MATURITY_NODES * 3,
          ]);
          expect(transfer).toEqual(
            expect.arrayContaining([maturity.codes.buffer, maturity.nodes.buffer]),
          );
          return [
            digestHex(f64Digest(Float64Array.from(maturity.codes))),
            digestHex(f32Digest(maturity.nodes)),
          ];
        });
        expect(digests).toEqual(
          patches.map(({ codesDigest, nodesDigest }) => [
            digestHex(codesDigest),
            digestHex(nodesDigest),
          ]),
        );
      });

      /** The worker's class-map answer over payloads 1 and 2's blocks, and what it transfers. */
      function weatheredClassMap(): {
        readonly map: ClassMapAnswer;
        readonly transfer: ReadonlyArray<Transferable>;
      } {
        const { reply, transfer } = answerRequest(
          module,
          { kind: "class-map", id: 9, body: WEATHERED.body, detailSeed: WEATHERED.seed },
          weatheredFields(),
        );
        if (reply.kind !== "class-map" || reply.map === null) {
          throw new Error(`no class map: ${JSON.stringify(reply)}`);
        }
        return { map: reply.map, transfer };
      }

      it("answers its class map's codes and nodes as the native golden's, bit for bit, both transferred (test 10)", () => {
        const { map, transfer } = weatheredClassMap();
        const { maturity } = map;
        if (maturity === undefined) {
          throw new Error("the weathered class map was answered without its maturity");
        }
        const classes = map.classes.length / 2;
        expect([maturity.codes.length, maturity.nodes.length]).toEqual([
          map.texels.length,
          3 * MATURITY_NODES * classes,
        ]);
        expect(transfer).toEqual(
          expect.arrayContaining([maturity.codes.buffer, maturity.nodes.buffer]),
        );
        const pinned = WEATHERED.maturity?.classMap;
        expect([
          digestHex(f64Digest(Float64Array.from(maturity.codes))),
          digestHex(f32Digest(maturity.nodes)),
        ]).toEqual([digestHex(pinned?.codesDigest ?? 0n), digestHex(pinned?.nodesDigest ?? 0n)]);
      });

      it("draws its class map's point within 0.3% of the disc's f64 integral with each direction's albedos (test 11)", () => {
        const { map } = weatheredClassMap();
        const texels = classMapTexelsOf(map);
        const crust = WEATHERED.maturity?.crustAlbedoBvr;
        if (texels?.maturity === undefined || crust === undefined) {
          throw new Error("the weathered class map carries no maturity");
        }
        // Seen from over the survey: the surveyed texels' mean direction.
        const side = 2 ** CLASS_MAP_LEVEL;
        const sum = [...map.texels].reduce(
          (total, index) => {
            const cell = fieldCellAt(CLASS_MAP_LEVEL, index);
            const [x, y, z] = faceUvToXyz(
              cell.face,
              stToUv((cell.i + 0.5) / side),
              stToUv((cell.j + 0.5) / side),
            );
            return add(total, normalise(vec3(x, y, z)));
          },
          vec3(0, 0, 0),
        );
        const observer = normalise(sum);
        const across = normalise(
          cross(observer, Math.abs(observer.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0)),
        );
        // An f64 brute force over 2 × 10⁵ Fibonacci directions: the map's light by each
        // direction's shares and albedos over `elsewhere`'s alone, as the point's ratio is taken.
        const count = 200_000;
        const turn = Math.PI * (3 - Math.sqrt(5));
        const directions = Array.from(
          { length: count },
          (_, n): readonly [number, number, number] => {
            const z = 1 - (2 * (n + 0.5)) / count;
            const r = Math.sqrt(1 - z * z);
            return [r * Math.cos(n * turn), r * Math.sin(n * turn), z];
          },
        );
        const shares = directions.map((d) => classMapSharesAt(texels, d));
        const albedos = directions.map((d, n) => {
          const albedo = classMapAlbedoAt(texels, d, shares[n] ?? []);
          return albedo === null ? undefined : [null, ...albedo];
        });
        // `elsewhere` the crust's drawn albedo at the background, the scene's uniform law, and
        // half of it, against which the survey's own ground stands out.
        const misses = [1, 0.5].flatMap((darker) => {
          const elsewhere: PhotometricLaw = {
            ...classRowLaw(PHASE_LAW.regolith, 1),
            a: [darker * crust[2], darker * crust[1], darker * crust[0]],
          };
          const laws = classMapLawsOf(map, elsewhere).map((law) => law ?? elsewhere);
          const surface = classMapSurface(UNREAD_TEXTURES, "weathered", texels, laws, elsewhere);
          const allLaws = discSurfaceLaws(surface);
          return [0, 30, 60].map((phaseDeg) => {
            const alpha = phaseDeg * (Math.PI / 180);
            const light = add(scale(observer, Math.cos(alpha)), scale(across, Math.sin(alpha)));
            const mapped = [0, 0, 0];
            const alone = [0, 0, 0];
            directions.forEach(([x, y, z], n) => {
              const mu = x * observer.x + y * observer.y + z * observer.z;
              const mu0 = x * light.x + y * light.y + z * light.z;
              if (!(mu > 0 && mu0 > 0)) {
                return;
              }
              const withMap = discReflectance(
                allLaws,
                1,
                shares[n] ?? [],
                mu0,
                mu,
                alpha,
                albedos[n],
              );
              const uniform = discReflectance([elsewhere], 1, [1], mu0, mu, alpha);
              for (const c of [0, 1, 2] as const) {
                mapped[c] = (mapped[c] ?? 0) + withMap[c] * mu;
                alone[c] = (alone[c] ?? 0) + uniform[c] * mu;
              }
            });
            const ratio = classMapReflectionRatio(WEATHERED_SPHERE, surface, light, observer);
            return Math.max(
              ...[0, 1, 2].map((c) =>
                Math.abs((ratio[c] ?? Number.NaN) / ((mapped[c] ?? 0) / (alone[c] ?? 0)) - 1),
              ),
            );
          });
        });
        expect(Math.max(...misses)).toBeLessThan(0.003);
      }, 60_000);
    });
  });
});

/** The Earth-like fixture's lines (`tests/golden/worker/earth_like.golden`), parsed. */
interface EarthFixture {
  readonly body: string;
  readonly seed: string;
  readonly blocks: ReadonlyArray<ArrayBuffer>;
  /** The finest-level patch of three classes. */
  readonly patch: PatchKey;
  /** Its native bake's palette, in `paletteWords`' words. */
  readonly palette: ReadonlyArray<string>;
  /** Its native bake's weights' digest, as the golden prints it. */
  readonly weights: string;
  /** The worker's material at each vertex, in order of 65 y + x, as `<code>:<entry or ->`. */
  readonly materials: ReadonlyArray<string>;
  /** The level table's rows after the last block, as bits (R09.T8.d (b2)). */
  readonly levels: ReadonlyArray<string>;
  /** The level charge after the last block, as bits (R09.T8.d (b3)). */
  readonly charge: ReadonlyArray<string>;
}

function parseEarthFixture(): EarthFixture {
  let body = "";
  let seed = "";
  let patch: PatchKey | null = null;
  let palette: string[] = [];
  let weights = "";
  const blocks: ArrayBuffer[] = [];
  const materials: string[] = [];
  const levels: string[] = [];
  let charge: string[] = [];
  for (const line of earthFixture.split("\n").slice(1)) {
    const [head = "", ...rest] = line.split(" ");
    switch (head) {
      case "body":
        body = rest[0] ?? "";
        break;
      case "seed":
        seed = rest[0] ?? "";
        break;
      case "block":
        blocks.push(bytesOf(rest[2] ?? ""));
        break;
      case "patch": {
        const [, face, level, i, j] = rest;
        patch = { face: faceOf(face), level: Number(level), i: Number(i), j: Number(j) };
        break;
      }
      case "palette":
        palette = rest;
        break;
      case "weights":
        weights = (rest[1] ?? "").slice(2);
        break;
      case "materials":
        for (const run of rest) {
          const [material = "", count = "0"] = run.split("*");
          materials.push(...Array.from({ length: Number(count) }, () => material));
        }
        break;
      case "level":
        levels.push(...rest.slice(2));
        break;
      case "level_charge":
        charge = rest.slice(1);
        break;
      default:
        break;
    }
  }
  if (patch === null) {
    throw new Error("the Earth-like fixture names no patch");
  }
  return { body, seed, blocks, patch, palette, weights, materials, levels, charge };
}

const EARTH = parseEarthFixture();
