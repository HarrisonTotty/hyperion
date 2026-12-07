import { describe, expect, it } from "vitest";

import { oceanMaskOf } from "../../ocean/oceanMask";
import { keptBody } from "../../scenes/kept";
import {
  answerRequest,
  type HeightModule,
  postedMessageOf,
  StandInFields,
  type WasmBakedTerrain,
  type WasmClassMap,
  type WasmFieldBlock,
  type WasmGroundReadout,
  type WasmNormalMap,
  type WasmOceanMap,
  type WasmSurfaceFields,
  WASM_SIGMA_SURVEY,
  WorkerFields,
} from "./heightBake";
import type { ClassMapAnswer, GroundReadoutRequest, HeightSourceSetting } from "./messages";

const MOON = keptBody(1);
const PLANET = keptBody(2);

/** A block answer of the fake module: no cell surveyed anew, a table, σ and charge of zeros. */
function emptyBlock(): WasmFieldBlock {
  return {
    newlySurveyed: () => new Uint32Array(),
    newlyHeld: () => new Uint32Array(),
    levelTable: () => new Float64Array(100),
    levelSigmaM: () => new Float64Array(25),
    levelChargeM: () => new Float64Array(25),
    fieldLevel: 6,
    free: () => {},
  };
}

/**
 * The fake module's class map: one texel of one class, wholly surveyed, with `codes` its maturity
 * (none by default) and then K × 3 nodes rising from 0.01; where `refined`, the texel refined to a
 * level-7 field's 2 × 2 cells, the second not surveyed, with codes under a maturity; where `corners`,
 * read as the module reads its refined texels at their cells' corners; `free` names it in `freed`.
 */
function oneTexelMap(
  freed: string[],
  codes: Uint16Array = new Uint16Array(),
  refined = false,
  corners = false,
): WasmClassMap {
  return {
    level: 6,
    fieldLevel: 6,
    classes: () => Uint8Array.from([1, 0]),
    photometry: () => Float32Array.from([0.1, 0.1, 0.1, 1, 1]),
    texels: () => Uint32Array.from([7]),
    fractions: () => Float32Array.from([1]),
    weights: () => Uint8Array.from([255]),
    maturity: () => codes.slice(),
    nodes: () => Float32Array.from({ length: 16 * 3 }, (_, k) => 0.01 * (k + 1)),
    fineSide: refined ? 2 : 1,
    refined: () => (refined ? Uint32Array.from([0]) : new Uint32Array()),
    fineCorners: corners,
    fineSurveyed: () => (refined ? Uint8Array.from([1, 0, 1, 1]) : new Uint8Array()),
    fineWeights: () => (refined ? Uint8Array.from([255, 0, 255, 255]) : new Uint8Array()),
    fineMaturity: () =>
      refined && codes.length > 0 ? Uint16Array.from([100, 0, 200, 300]) : new Uint16Array(),
    complete: true,
    free: () => {
      freed.push("class map");
    },
  };
}

/**
 * The fake module's normal map: the same cell, its pair (0.25, −0.5) with a tail a half float
 * rounds off, every surveyed cell answered; `free` names it in `freed`.
 */
function oneCellNormals(freed: string[]): WasmNormalMap {
  return {
    level: 6,
    cells: () => Uint32Array.from([7]),
    pairs: () => Float32Array.from([0.25 + 2 ** -20, -0.5]),
    complete: true,
    free: () => {
      freed.push("normal map");
    },
  };
}

/** The fake module's ocean map: two cells, one under 12.5 m of open water and one dry. */
function twoCellOcean(freed: string[]): WasmOceanMap {
  return {
    level: 6,
    seaLevelM: -2.5,
    months: 12,
    seasonEccentricity: 0.0167,
    cells: () => Uint32Array.from([7, 9]),
    depthM: () => Float32Array.from([12.5, 0]),
    levelM: () => Float32Array.from([0, 40]),
    ice: () => Uint8Array.from([3, 0]),
    winds: () => Uint8Array.from({ length: 48 }, (_, k) => k),
    windSpeedsMps: () =>
      Float64Array.from({ length: 256 }, (_, c) => (c === 0 ? 0 : 0.01 * 2 ** ((c - 1) / 16))),
    complete: true,
    free: () => {
      freed.push("ocean map");
    },
  };
}

/**
 * The fake module's readout: on the ground, its sight's, reading's and material's getters, a
 * capacity and a friction that depends on the temperature, at `temperatureK`; or, off the ground
 * (`kind` 1 or 2), every getter `undefined` or `false`, as the module answers.
 */
function readoutOf(kind: number, temperatureK: number | undefined): WasmGroundReadout {
  const on = kind === 0;
  const value = (x: number): number | undefined => (on ? x : undefined);
  return {
    kind,
    rangeM: value(41_200),
    rangeSigmaM: value(300),
    grazing: false,
    rangeResolved: false,
    hitM: () => (on ? Float64Array.of(1, 2, 3) : undefined),
    atFace: value(2),
    atU: value(0.25),
    atV: value(-0.5),
    elevationM: value(2_140),
    elevationSigmaM: value(180),
    slopeRmsRad: value(0.2),
    slopeSigmaRad: value(0.07),
    slopeBaselineM: value(2),
    resolutionM: value(410),
    readingResolved: false,
    classCode: value(7),
    entry: value(2),
    bearingCapacityPa: undefined,
    capacitySlopeRad: value(0.2),
    padFriction: value(0.08),
    frictionOnTemperature: on,
    temperatureK: on ? temperatureK : undefined,
    free: () => {},
  };
}

/** The fake module's key of a body. */
function bodyKey(system: bigint, body: number): string {
  return `${system.toString(16)}.${String(body)}`;
}

/** What {@link fakeModule}'s bake gives (R10.T1.c), and what its fields were asked of it. */
interface FakeBake {
  /** The bake's maturity codes: two a vertex, or none. */
  readonly codes: Uint16Array;
  /** The levels and palettes `maturityNodes` was asked at, in order. */
  readonly nodesAsked: Array<{ readonly level: number; readonly palette: Uint8Array }>;
  /** The weights and horizon layers each bake was asked with, as the module's enum values. */
  readonly layersAsked: Array<{ readonly weights: number; readonly horizon: number }>;
  /**
   * The winds at the bake's centre as the module answers them (R11.T2.b): 24 bytes counting up by
   * default, or none, for a cell with no climate record.
   */
  readonly winds?: Uint8Array;
}

/** A body's bake of the fake module: zeros of a patch's sizes, a palette of one slot, `codes`. */
function fakeBaked(codes: Uint16Array): WasmBakedTerrain {
  return {
    heights: () => new Float32Array(65 * 65 * 2),
    offsets: () => undefined,
    normals: () => new Float32Array(67 * 67 * 2),
    origin: () => Float64Array.of(1, 2, 3),
    heightRangeM: () => Float32Array.of(-10, 10),
    boundingRadiusM: 100,
    originHeightM: 0,
    skirtDepthM: 1,
    palette: () =>
      Uint8Array.of(1, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255),
    weights: () => new Uint8Array(65 * 65 * 8),
    surveyMask: () => new Uint8Array(65 * 65),
    unsurveyedCells: () => new Uint32Array(),
    horizonNear: () => new Uint32Array(),
    horizonFar: () => new Uint32Array(),
    horizonRefusedCells: () => new Uint32Array(),
    maturity: () => codes,
    rocks: () => undefined,
    boundM: 1,
    sigmaM: 0,
    complete: true,
    horizonComplete: true,
    free: () => {},
  };
}

/**
 * A module whose fields take every block of 8 bytes or more, refuse a shorter one as the real
 * module refuses a block it cannot decode, and trap on a block whose first byte is 255; it bakes
 * nothing unless given `bake`, whose bake a held body's fields answer with its photometry and
 * nodes, the bake tests being otherwise `heightWasm.test.ts`'s and `fieldsWasm.test.ts`'s.
 */
function fakeModule(
  bake?: FakeBake,
  classMapCodes: Uint16Array = new Uint16Array(),
  classMapRefined = false,
  classMapCorners = false,
): {
  module: HeightModule;
  held: Map<string, number>;
  /** The module's class and normal maps freed, in order. */
  freed: string[];
  /** The σ survey of each `fieldInit` the module was asked, in order. */
  surveys: number[];
} {
  const held = new Map<string, number>();
  const freed: string[] = [];
  const surveys: number[] = [];
  const key = bodyKey;
  const take = (
    system: bigint,
    body: number,
    block: Uint8Array,
    start: boolean,
  ): WasmFieldBlock => {
    if (block[0] === 255) {
      throw new WebAssembly.RuntimeError("unreachable");
    }
    if (block.length < 8) {
      throw new Error("the block does not decode");
    }
    const at = key(system, body);
    if (!start && !held.has(at)) {
      throw new Error("not started");
    }
    held.set(at, (start ? 0 : (held.get(at) ?? 0)) + block.length);
    return emptyBlock();
  };
  const fields: WasmSurfaceFields = {
    fieldInit: (system, body, block, sigma) => {
      surveys.push(sigma);
      return take(system, body, block, true);
    },
    fieldChunk: (system, body, block) => take(system, body, block, false),
    fieldRelease: (system, body) => held.delete(key(system, body)),
    rocksNear: () => undefined,
    surfaceHeightWithRocksM: () => undefined,
    // A held body's datum: the Moon's sphere.
    figureM: (system, body) =>
      held.has(key(system, body)) ? Float64Array.of(1_737_400, 1_737_400) : undefined,
    get heldBytes() {
      return [...held.values()].reduce((a, b) => a + b, 0);
    },
    refineNormals: () => undefined,
    bake: (system, body, _seed, _face, _level, _i, _j, _vertexPath, _normals, weights, horizon) => {
      bake?.layersAsked.push({ weights, horizon });
      return bake !== undefined && held.has(key(system, body)) ? fakeBaked(bake.codes) : undefined;
    },
    reading: () => undefined,
    slantRange: () => {
      throw new Error("a field test drew a line of sight");
    },
    material: () => undefined,
    photometry: (system, body) =>
      bake !== undefined && held.has(key(system, body)) ? new Float32Array(40) : undefined,
    rockAbundances: (system, body) =>
      bake !== undefined && held.has(key(system, body)) ? new Float32Array(8) : undefined,
    patchWinds: (system, body) =>
      bake !== undefined && held.has(key(system, body))
        ? (bake.winds ?? Uint8Array.from({ length: 24 }, (_, k) => k)).slice()
        : undefined,
    // A held body's N(>D) on the inverse square of a lunar 0.018 km⁻² at 1 km; body 3 the module's
    // refusal, body 4 a trap.
    craterDensities: (system, body, diametersM) => {
      if (body === 3) {
        throw new Error("a crater diameter must be finite and positive, got 0 m");
      }
      if (body === 4) {
        throw new WebAssembly.RuntimeError("unreachable");
      }
      return held.has(key(system, body))
        ? diametersM.map((d) => 0.018 / (d / 1000) ** 2)
        : undefined;
    },
    windSpeedsMps: () =>
      Float64Array.from({ length: 256 }, (_, c) => (c === 0 ? 0 : 0.01 * 2 ** ((c - 1) / 16))),
    maturityNodes: (system, body, palette, level) => {
      bake?.nodesAsked.push({ level, palette });
      return held.has(key(system, body)) ? new Float32Array(8 * 2 * 16 * 3) : undefined;
    },
    // A held body's map of one texel; seed 0xdead the module's refusal, 0xffff a trap.
    classMap: (system, body, seed) => {
      if (seed === 0xdeadn) {
        throw new Error("a body index above 65,535");
      }
      if (seed === 0xffffn) {
        throw new WebAssembly.RuntimeError("unreachable");
      }
      return held.has(key(system, body))
        ? oneTexelMap(freed, classMapCodes, classMapRefined, classMapCorners)
        : undefined;
    },
    // A held body's normal map of the class map's cell; seed 0xbeef, a broken module's, none.
    normalMap: (system, body, seed) =>
      held.has(key(system, body)) && seed !== 0xbeefn ? oneCellNormals(freed) : undefined,
    // A held body's sea of two cells; body 3 the module's refusal, body 4 a trap, body 5 a broken
    // module's map at a level R09 does not serve.
    oceanMap: (system, body) => {
      if (body === 3) {
        throw new Error("a body index above 65,535");
      }
      if (body === 4) {
        throw new WebAssembly.RuntimeError("unreachable");
      }
      if (body === 5) {
        return { ...twoCellOcean(freed), level: 4 };
      }
      return held.has(key(system, body)) ? twoCellOcean(freed) : undefined;
    },
    // A held body's readout on the ground at the season's anomaly as its temperature, kelvin, and
    // `not-surveyed` with none held; seed 0xdead the module's refusal, 0xffff a trap.
    groundReadout: (system, body, seed, ...rest) => {
      if (seed === 0xdeadn) {
        throw new Error("a slope baseline of 3 m is none of the readout's 2 m, 5 m and 100 m");
      }
      if (seed === 0xffffn) {
        throw new WebAssembly.RuntimeError("unreachable");
      }
      return held.has(key(system, body)) ? readoutOf(0, rest[9]) : readoutOf(2, undefined);
    },
    free: () => {},
  };
  return {
    module: {
      bakePatch: () => {
        throw new Error("a field message baked");
      },
      testPlanetVersion: () => 2,
      createFields: () => fields,
    },
    held,
    freed,
    surveys,
  };
}

/**
 * A class-map query's answer from {@link fakeModule} holding a field, its map's maturity `codes`
 * (none by default), and what it freed.
 */
function classMapAnswered(
  codes: Uint16Array = new Uint16Array(),
  refined = false,
  corners = false,
): {
  readonly map: ClassMapAnswer;
  readonly transfer: ReadonlyArray<Transferable>;
  readonly freed: ReadonlyArray<string>;
} {
  const { module, freed } = fakeModule(undefined, codes, refined, corners);
  const fields = new WorkerFields(module);
  answerRequest(
    module,
    {
      kind: "field-init",
      id: 1,
      body: MOON,
      block: new ArrayBuffer(8),
      form: "payload",
      sigma: "skipped",
    },
    fields,
  );
  const answer = answerRequest(
    module,
    { kind: "class-map", id: 2, body: MOON, detailSeed: "00000000000000a5" },
    fields,
  );
  if (answer.reply.kind !== "class-map" || answer.reply.map === null) {
    throw new Error(`no map: ${JSON.stringify(answer.reply)}`);
  }
  return { map: answer.reply.map, transfer: answer.transfer, freed };
}

describe("a height worker's stand-in fields", () => {
  it("holds each body's blocks from its field-init and drops them at its release", () => {
    const fields = new StandInFields();
    fields.init(MOON, new ArrayBuffer(8));
    expect(fields.chunk(MOON, new ArrayBuffer(4))).toBe(true);
    fields.init(PLANET, new ArrayBuffer(2));
    expect(fields.heldBytes).toBe(14);
    expect(fields.bodies).toEqual([MOON, PLANET]);
    fields.init(MOON, new ArrayBuffer(3));
    expect(fields.heldBytes).toBe(5);
    fields.release(MOON);
    expect(fields.bodies).toEqual([PLANET]);
    expect(fields.chunk(MOON, new ArrayBuffer(1))).toBe(false);
    expect(fields.heldBytes).toBe(2);
  });
});

describe("a height worker's fields", () => {
  it("hands the module each payload's σ survey as its enum value, and a stand-in's none", () => {
    const { module, surveys } = fakeModule();
    const fields = new WorkerFields(module);
    const block = new ArrayBuffer(8);
    for (const [id, sigma] of [
      [1, "skipped"],
      [2, "surveyed"],
    ] as const) {
      answerRequest(
        module,
        { kind: "field-init", id, body: MOON, block, form: "payload", sigma },
        fields,
      );
    }
    answerRequest(
      module,
      { kind: "field-init", id: 3, body: PLANET, block, form: "stand-in", sigma: "surveyed" },
      fields,
    );
    expect(surveys).toEqual([WASM_SIGMA_SURVEY.skipped, WASM_SIGMA_SURVEY.surveyed]);
  });

  it("decodes a payload's blocks in the module and answers with what it holds", () => {
    const { module, held } = fakeModule();
    const fields = new WorkerFields(module);
    const init = answerRequest(
      module,
      {
        kind: "field-init",
        id: 1,
        body: MOON,
        block: new ArrayBuffer(8),
        form: "payload",
        sigma: "skipped",
      },
      fields,
    );
    expect(init.reply).toMatchObject({ kind: "field-held", id: 1, body: MOON, heldBytes: 8 });
    const chunk = answerRequest(
      module,
      { kind: "field-chunk", id: 2, body: MOON, block: new ArrayBuffer(16) },
      fields,
    );
    expect(chunk.reply).toMatchObject({ kind: "field-held", id: 2, heldBytes: 24 });
    if (chunk.reply.kind !== "field-held" || chunk.reply.block === null) {
      throw new Error("a payload's block has its change");
    }
    expect(chunk.reply.block.fieldLevel).toBe(6);
    expect(chunk.transfer).toEqual([
      chunk.reply.block.newlySurveyed.buffer,
      chunk.reply.block.newlyHeld.buffer,
      chunk.reply.block.levels.buffer,
      chunk.reply.block.sigmaM.buffer,
      chunk.reply.block.chargeM.buffer,
    ]);
    expect(held.size).toBe(1);
    expect(fields.bodies).toEqual([MOON]);
  });

  it("holds a stand-in's blocks undecoded, with no change to answer", () => {
    const { module, held } = fakeModule();
    const fields = new WorkerFields(module);
    answerRequest(
      module,
      {
        kind: "field-init",
        id: 1,
        body: MOON,
        block: new ArrayBuffer(3),
        form: "stand-in",
        sigma: "skipped",
      },
      fields,
    );
    const chunk = answerRequest(
      module,
      { kind: "field-chunk", id: 2, body: MOON, block: new ArrayBuffer(2) },
      fields,
    );
    expect(chunk.reply).toEqual({
      kind: "field-held",
      id: 2,
      body: MOON,
      heldBytes: 5,
      block: null,
    });
    expect(held.size).toBe(0);
    // A payload's start replaces the stand-in.
    answerRequest(
      module,
      {
        kind: "field-init",
        id: 3,
        body: MOON,
        block: new ArrayBuffer(8),
        form: "payload",
        sigma: "skipped",
      },
      fields,
    );
    expect(fields.heldBytes).toBe(8);
  });

  it("refuses a block of a body with no field-init, holding nothing more", () => {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    const answer = answerRequest(
      module,
      { kind: "field-chunk", id: 4, body: MOON, block: new ArrayBuffer(8) },
      fields,
    );
    expect(answer.reply).toMatchObject({
      kind: "field-refused",
      id: 4,
      body: MOON,
      heldBytes: 0,
    });
    expect(fields.bodies).toEqual([]);
  });

  it("answers a block the module refuses as refused, the field as it was", () => {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    fields.init(MOON, new ArrayBuffer(8), "payload", "skipped");
    const answer = answerRequest(
      module,
      { kind: "field-chunk", id: 5, body: MOON, block: new ArrayBuffer(2) },
      fields,
    );
    expect(answer.reply).toMatchObject({
      kind: "field-refused",
      body: MOON,
      message: "the block does not decode",
      heldBytes: 8,
    });
    expect(fields.init(PLANET, new ArrayBuffer(1), "payload", "skipped")).toEqual({
      kind: "refused",
      message: "the block does not decode",
    });
    expect(fields.bodies).toEqual([MOON]);
  });

  it("rethrows a trap of the module, so that the worker is replaced", () => {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    expect(() =>
      answerRequest(
        module,
        {
          kind: "field-init",
          id: 6,
          body: MOON,
          block: new Uint8Array(8).fill(255).buffer,
          form: "payload",
          sigma: "skipped",
        },
        fields,
      ),
    ).toThrow(WebAssembly.RuntimeError);
  });

  it("leaves no field held after a release", () => {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    fields.init(MOON, new ArrayBuffer(8), "payload", "skipped");
    fields.init(PLANET, new ArrayBuffer(4), "stand-in", "skipped");
    answerRequest(module, { kind: "field-release", id: 7, body: MOON }, fields);
    const answer = answerRequest(module, { kind: "field-release", id: 8, body: PLANET }, fields);
    expect(answer.reply).toEqual({
      kind: "field-held",
      id: 8,
      body: PLANET,
      heldBytes: 0,
      block: null,
    });
    expect(fields.bodies).toEqual([]);
  });

  describe("a class-map query (R10.T10.d, R10.T10.g)", () => {
    it("answers with the module's class map and normal map, each at its level and complete", () => {
      const { map } = classMapAnswered();
      expect(map).toMatchObject({
        level: 6,
        fieldLevel: 6,
        complete: true,
        normalLevel: 6,
        normalsComplete: true,
      });
    });

    it("answers the class map's texels and weights as the module's", () => {
      const { map } = classMapAnswered();
      expect([...map.texels, ...map.weights]).toEqual([7, 255]);
    });

    it("answers the normal map's cells and pairs, the pairs as half floats, rounded as a bake's", () => {
      const { map } = classMapAnswered();
      expect([
        map.normalPairs instanceof Float16Array,
        ...map.normalCells,
        ...map.normalPairs,
      ]).toEqual([true, 7, 0.25, -0.5]);
    });

    it("transfers every array of both maps", () => {
      const { map, transfer } = classMapAnswered();
      expect(transfer).toEqual([
        map.classes.buffer,
        map.photometry.buffer,
        map.texels.buffer,
        map.fractions.buffer,
        map.weights.buffer,
        map.normalCells.buffer,
        map.normalPairs.buffer,
      ]);
    });

    it("frees both of the module's answers", () => {
      expect(classMapAnswered().freed).toEqual(["class map", "normal map"]);
    });

    it("answers no maturity where the module's map carries none (R10.T1.c)", () => {
      const { map } = classMapAnswered();
      expect(Object.hasOwn(map, "maturity")).toBe(false);
    });

    it("answers each texel's maturity code and each class's nodes where the module's map carries them, both transferred (R10.T1.c)", () => {
      const { map, transfer } = classMapAnswered(Uint16Array.from([40_000]));
      const { maturity } = map;
      if (maturity === undefined) {
        throw new Error("the map was answered without its maturity");
      }
      expect([
        [...maturity.codes],
        maturity.nodes.length,
        maturity.nodes[0],
        maturity.nodes[47],
      ]).toEqual([[40_000], 48, Math.fround(0.01), Math.fround(0.01 * 48)]);
      expect(transfer.slice(-2)).toEqual([maturity.codes.buffer, maturity.nodes.buffer]);
    });

    it("answers no refinement where the module's map refines no texel (lane fix-coast-class-map)", () => {
      const { map } = classMapAnswered();
      expect(Object.hasOwn(map, "refinement")).toBe(false);
    });

    it("answers whether the module reads its refined texels at their cells' corners, whether or not it refines any (lane fix-coast-class-map)", () => {
      expect([
        Object.hasOwn(classMapAnswered().map, "cellCorners"),
        classMapAnswered(undefined, false, true).map.cellCorners,
      ]).toEqual([false, true]);
    });

    it("answers each refined texel's cells, their survey and codes, and their lattice as the module's, all transferred (lane fix-coast-class-map)", () => {
      const { map, transfer } = classMapAnswered(Uint16Array.from([40_000]), true);
      const { refinement } = map;
      if (refinement === undefined) {
        throw new Error("the map was answered without its refinement");
      }
      expect([
        refinement.side,
        refinement.corners,
        [...refinement.texels],
        [...refinement.surveyed],
        [...refinement.weights],
        [...refinement.codes],
      ]).toEqual([2, false, [0], [1, 0, 1, 1], [255, 0, 255, 255], [100, 0, 200, 300]]);
      expect(transfer.slice(-4)).toEqual([
        refinement.texels.buffer,
        refinement.surveyed.buffer,
        refinement.weights.buffer,
        refinement.codes.buffer,
      ]);
    });
  });

  it("answers a module's class map without its normal map as class-map-failed, the class map freed", () => {
    const { module, freed } = fakeModule();
    const fields = new WorkerFields(module);
    answerRequest(
      module,
      {
        kind: "field-init",
        id: 1,
        body: MOON,
        block: new ArrayBuffer(8),
        form: "payload",
        sigma: "skipped",
      },
      fields,
    );
    const answer = answerRequest(
      module,
      { kind: "class-map", id: 2, body: MOON, detailSeed: "000000000000beef" },
      fields,
    );
    expect(answer.reply).toEqual({
      kind: "class-map-failed",
      id: 2,
      body: MOON,
      message: `the module answered ${MOON}'s class map but no normal map`,
    });
    expect(freed).toEqual(["class map"]);
  });

  /** A class-map query of `body` by `detailSeed`, the worker holding `held`'s fields. */
  function askClassMap(
    held: ReadonlyArray<readonly [string, "stand-in" | "payload"]>,
    body: string,
    detailSeed: string,
  ): ReturnType<typeof answerRequest> {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    held.forEach(([each, form], n) => {
      answerRequest(
        module,
        {
          kind: "field-init",
          id: n + 1,
          body: each,
          block: new ArrayBuffer(8),
          form,
          sigma: "skipped",
        },
        fields,
      );
    });
    return answerRequest(module, { kind: "class-map", id: 3, body, detailSeed }, fields);
  }

  it("answers no class map of a body with no field", () => {
    expect(askClassMap([], MOON, "00000000000000a5").reply).toEqual({
      kind: "class-map",
      id: 3,
      body: MOON,
      map: null,
    });
  });

  it("answers no class map of a body whose field is a stand-in's", () => {
    expect(askClassMap([[PLANET, "stand-in"]], PLANET, "00000000000000a5").reply).toMatchObject({
      kind: "class-map",
      map: null,
    });
  });

  it("answers the module's refusal of a class map as class-map-failed", () => {
    expect(askClassMap([[MOON, "payload"]], MOON, "000000000000dead").reply).toEqual({
      kind: "class-map-failed",
      id: 3,
      body: MOON,
      message: "a body index above 65,535",
    });
  });

  it("rethrows a trap in the module's class map", () => {
    expect(() => askClassMap([[MOON, "payload"]], MOON, "000000000000ffff")).toThrow(
      WebAssembly.RuntimeError,
    );
  });

  describe("an ocean-map query (R11.T8.b)", () => {
    /** An ocean-map query of `body`, the worker holding `held`'s fields. */
    function askOceanMap(
      held: ReadonlyArray<readonly [string, "stand-in" | "payload"]>,
      body: string,
    ): ReturnType<typeof answerRequest> & { readonly freed: ReadonlyArray<string> } {
      const { module, freed } = fakeModule();
      const fields = new WorkerFields(module);
      held.forEach(([each, form], n) => {
        answerRequest(
          module,
          {
            kind: "field-init",
            id: n + 1,
            body: each,
            block: new ArrayBuffer(8),
            form,
            sigma: "skipped",
          },
          fields,
        );
      });
      return { ...answerRequest(module, { kind: "ocean-map", id: 5, body }, fields), freed };
    }

    it("answers the module's map, copied out, its arrays transferred and the answer freed", () => {
      const { reply, transfer, freed } = askOceanMap([[MOON, "payload"]], MOON);
      if (reply.kind !== "ocean-map" || reply.sea === null) {
        throw new Error(`no ocean map: ${JSON.stringify(reply)}`);
      }
      const { map, mask } = reply.sea;
      expect([map.level, map.seaLevelM, map.months, map.seasonEccentricity, map.complete]).toEqual([
        6,
        -2.5,
        12,
        0.0167,
        true,
      ]);
      expect([[...map.cells], [...map.depthM], [...map.levelM], [...map.ice]]).toEqual([
        [7, 9],
        [12.5, 0],
        [0, 40],
        [3, 0],
      ]);
      expect(map.winds.length).toBe(48);
      expect(map.windSpeedsMps.length).toBe(256);
      // Its mask decided beside it, as the page decided it before (perf-long-tasks-5).
      expect(mask).toEqual(oceanMaskOf(map));
      expect(transfer).toEqual([
        map.cells.buffer,
        map.depthM.buffer,
        map.levelM.buffer,
        map.ice.buffer,
        map.winds.buffer,
        map.windSpeedsMps.buffer,
        mask.places.buffer,
        mask.open.buffer,
      ]);
      expect(freed).toEqual(["ocean map"]);
    });

    it("answers no map of a body with no field, or a stand-in's", () => {
      expect(askOceanMap([], MOON).reply).toEqual({
        kind: "ocean-map",
        id: 5,
        body: MOON,
        sea: null,
      });
      expect(askOceanMap([[PLANET, "stand-in"]], PLANET).reply).toMatchObject({
        kind: "ocean-map",
        sea: null,
      });
    });

    it("answers the module's refusal as ocean-map-failed, and rethrows a trap", () => {
      const refused = keptBody(3);
      expect(askOceanMap([[refused, "payload"]], refused).reply).toEqual({
        kind: "ocean-map-failed",
        id: 5,
        body: refused,
        message: "a body index above 65,535",
      });
      const trapped = keptBody(4);
      expect(() => askOceanMap([[trapped, "payload"]], trapped)).toThrow(WebAssembly.RuntimeError);
    });

    it("answers a map whose mask cannot be decided as ocean-map-failed (perf-long-tasks-5)", () => {
      const broken = keptBody(5);
      expect(askOceanMap([[broken, "payload"]], broken).reply).toEqual({
        kind: "ocean-map-failed",
        id: 5,
        body: broken,
        message: "a coarse field is at level 5 to 8, not 4",
      });
    });
  });

  describe("a decoration-body query (R11.T2.b)", () => {
    /** A decoration-body query of `body` at `diametersM`, the worker holding `held`'s fields. */
    function askDecorationBody(
      held: ReadonlyArray<readonly [string, "stand-in" | "payload"]>,
      body: string,
      diametersM: Float64Array = Float64Array.of(1, 2, 4, 8),
    ): ReturnType<typeof answerRequest> {
      const { module } = fakeModule();
      const fields = new WorkerFields(module);
      held.forEach(([each, form], n) => {
        answerRequest(
          module,
          {
            kind: "field-init",
            id: n + 1,
            body: each,
            block: new ArrayBuffer(8),
            form,
            sigma: "skipped",
          },
          fields,
        );
      });
      return answerRequest(module, { kind: "decoration-body", id: 6, body, diametersM }, fields);
    }

    it("answers the module's N(>D) at each diameter asked, in order, and its speed table, both transferred", () => {
      const { reply, transfer } = askDecorationBody([[MOON, "payload"]], MOON);
      if (reply.kind !== "decoration-body" || reply.answer === null) {
        throw new Error(`no decoration body: ${JSON.stringify(reply)}`);
      }
      const { cumulativePerKm2, windSpeedsMps } = reply.answer;
      expect([...cumulativePerKm2]).toEqual([18_000, 4_500, 1_125, 281.25]);
      expect(windSpeedsMps).toHaveLength(256);
      expect(transfer).toEqual([cumulativePerKm2.buffer, windSpeedsMps.buffer]);
    });

    it("answers none of a body with no field, or a stand-in's", () => {
      expect(askDecorationBody([], MOON)).toEqual({
        reply: { kind: "decoration-body", id: 6, body: MOON, answer: null },
        transfer: [],
      });
      expect(askDecorationBody([[PLANET, "stand-in"]], PLANET).reply).toMatchObject({
        kind: "decoration-body",
        answer: null,
      });
    });

    it("answers the module's refusal as decoration-body-failed, and rethrows a trap", () => {
      const refused = keptBody(3);
      expect(askDecorationBody([[refused, "payload"]], refused).reply).toEqual({
        kind: "decoration-body-failed",
        id: 6,
        body: refused,
        message: "a crater diameter must be finite and positive, got 0 m",
      });
      const trapped = keptBody(4);
      expect(() => askDecorationBody([[trapped, "payload"]], trapped)).toThrow(
        WebAssembly.RuntimeError,
      );
    });
  });

  /** A ground-readout query of `body` by `detailSeed`, the worker holding `held`'s fields. */
  function askReadout(
    held: ReadonlyArray<readonly [string, "stand-in" | "payload"]>,
    body: string,
    detailSeed: string,
    seasonMeanAnomalyRad: number | undefined,
  ): ReturnType<typeof answerRequest> {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    held.forEach(([each, form], n) => {
      answerRequest(
        module,
        {
          kind: "field-init",
          id: n + 1,
          body: each,
          block: new ArrayBuffer(8),
          form,
          sigma: "skipped",
        },
        fields,
      );
    });
    const request: GroundReadoutRequest = {
      kind: "ground-readout",
      id: 4,
      body,
      detailSeed,
      originM: { x: 0, y: 2e6, z: 0 },
      direction: { x: 0, y: -1, z: 0 },
      maxM: 1e7,
      slopeBaselineM: 2,
      padWidthM: 1,
      seasonMeanAnomalyRad,
    };
    return answerRequest(module, request, fields);
  }

  it("answers a ground-readout query with the module's readout, copied out (R10.T12)", () => {
    const answer = askReadout([[MOON, "payload"]], MOON, "00000000000000a5", 243);
    expect(answer.reply).toEqual({
      kind: "ground-readout",
      id: 4,
      body: MOON,
      readout: {
        kind: "ground",
        sight: {
          rangeM: 41_200,
          sigmaM: 300,
          resolved: false,
          hitM: [1, 2, 3],
          at: { face: 2, u: 0.25, v: -0.5 },
        },
        reading: {
          elevationM: 2_140,
          elevationSigmaM: 180,
          slopeRmsRad: 0.2,
          slopeSigmaRad: 0.07,
          slopeBaselineM: 2,
          resolutionM: 410,
          resolved: false,
        },
        material: { classCode: 7, entry: 2 },
        properties: {
          bearingCapacityPa: null,
          capacitySlopeRad: 0.2,
          padFriction: 0.08,
          frictionOnTemperature: true,
          temperatureK: 243,
        },
      },
    });
    expect(answer.transfer).toEqual([]);
  });

  it("hands the module no season where none is known, and reads no temperature back", () => {
    const answer = askReadout([[MOON, "payload"]], MOON, "00000000000000a5", undefined);
    expect(answer.reply).toMatchObject({
      kind: "ground-readout",
      readout: { properties: { temperatureK: null, frictionOnTemperature: true } },
    });
  });

  it("answers not-surveyed where the module holds no field of the body", () => {
    expect(askReadout([[PLANET, "stand-in"]], PLANET, "00000000000000a5", 1).reply).toEqual({
      kind: "ground-readout",
      id: 4,
      body: PLANET,
      readout: { kind: "not-surveyed" },
    });
  });

  it("answers the module's refusal of a readout as ground-readout-failed", () => {
    expect(askReadout([[MOON, "payload"]], MOON, "000000000000dead", 1).reply).toEqual({
      kind: "ground-readout-failed",
      id: 4,
      body: MOON,
      message: "a slope baseline of 3 m is none of the readout's 2 m, 5 m and 100 m",
    });
  });

  it("rethrows a trap in the module's readout", () => {
    expect(() => askReadout([[MOON, "payload"]], MOON, "000000000000ffff", 1)).toThrow(
      WebAssembly.RuntimeError,
    );
  });

  it("answers a body's bake the field cannot make yet as bake-unsurveyed", () => {
    const { module } = fakeModule();
    const fields = new WorkerFields(module);
    const answer = answerRequest(
      module,
      {
        kind: "bake",
        id: 9,
        key: { face: 2, level: 8, i: 1, j: 2 },
        generation: 1,
        settings: {
          vertexPath: "face-differences",
          normals: "mesh",
          source: {
            kind: "body",
            body: MOON,
            detailSeed: "6173736d626c7900",
            weights: "baked",
          },
        },
      },
      fields,
    );
    expect(answer.reply).toMatchObject({ kind: "bake-unsurveyed", id: 9 });
    expect(answer.transfer).toEqual([]);
  });

  it("answers a body's lit bake as bake-failed where the module holds no datum to measure its clusters on (R14.T3.b)", () => {
    const { module } = fakeModule({ codes: new Uint16Array(), nodesAsked: [], layersAsked: [] });
    const lost: HeightModule = {
      ...module,
      createFields: () => ({ ...module.createFields(), figureM: () => undefined }),
    };
    const fields = new WorkerFields(lost);
    answerRequest(
      lost,
      {
        kind: "field-init",
        id: 1,
        body: MOON,
        block: new ArrayBuffer(8),
        form: "payload",
        sigma: "skipped",
      },
      fields,
    );
    const answer = answerRequest(
      lost,
      {
        kind: "bake",
        id: 2,
        key: { face: 2, level: 8, i: 1, j: 2 },
        generation: 1,
        settings: {
          vertexPath: "face-differences",
          normals: "mesh",
          source: { kind: "body", body: MOON, detailSeed: "6173736d626c7900", weights: "baked" },
        },
      },
      fields,
    );
    expect(answer.reply).toMatchObject({ kind: "bake-failed", id: 2 });
  });

  describe("a bake's maturity layer (R10.T1.c's client half) and horizon map (R10.T15.b)", () => {
    /**
     * A held body's bake at level 13 by {@link fakeModule} baking `codes`, from the body's source
     * changed by `source`, and what it asked.
     */
    function bakedWith(
      codes: Uint16Array,
      source: Partial<Extract<HeightSourceSetting, { kind: "body" }>> = {},
      winds?: Uint8Array,
    ): {
      readonly answer: ReturnType<typeof answerRequest>;
      readonly asked: FakeBake["nodesAsked"];
      readonly layers: FakeBake["layersAsked"];
    } {
      const bake: FakeBake = {
        codes,
        nodesAsked: [],
        layersAsked: [],
        ...(winds === undefined ? {} : { winds }),
      };
      const { module } = fakeModule(bake);
      const fields = new WorkerFields(module);
      answerRequest(
        module,
        {
          kind: "field-init",
          id: 1,
          body: MOON,
          block: new ArrayBuffer(8),
          form: "payload",
          sigma: "skipped",
        },
        fields,
      );
      const answer = answerRequest(
        module,
        {
          kind: "bake",
          id: 2,
          key: { face: 1, level: 13, i: 8_161, j: 6_926 },
          generation: 4,
          settings: {
            vertexPath: "face-differences",
            normals: "mesh",
            source: {
              kind: "body",
              body: MOON,
              detailSeed: "617373656d626c79",
              weights: "baked",
              ...source,
            },
          },
        },
        fields,
      );
      return { answer, asked: bake.nodesAsked, layers: bake.layersAsked };
    }

    it("posts the bake's codes with its palette's nodes at the patch's level, both transferred", () => {
      const codes = Uint16Array.from({ length: 2 * 65 * 65 }, (_, n) => n % 65_536);
      const { answer, asked } = bakedWith(codes);
      if (answer.reply.kind !== "baked") {
        throw new Error(`not baked: ${JSON.stringify(answer.reply)}`);
      }
      const maturity = answer.reply.bake.layers?.maturity;
      expect(maturity?.codes).toBe(codes);
      expect(maturity?.nodes).toHaveLength(8 * 2 * 16 * 3);
      expect(asked.map(({ level, palette }) => [level, palette])).toEqual([
        [13, answer.reply.bake.layers?.palette],
      ]);
      expect(answer.transfer).toEqual(
        expect.arrayContaining([maturity?.codes.buffer, maturity?.nodes.buffer]),
      );
    });

    it.each([
      ["the lit style's, the horizon map with the weights", {}, { weights: 0, horizon: 0 }],
      [
        "the A/B's, the weights alone (R10.T15.b)",
        { horizon: "skipped" } as const,
        { weights: 0, horizon: 1 },
      ],
      ["the wireframe's, neither", { weights: "skipped" } as const, { weights: 1, horizon: 1 }],
    ])("bakes %s", (_name, source, layers) => {
      expect(bakedWith(new Uint16Array(), source).layers).toEqual([layers]);
    });

    it("posts no maturity, and asks for no nodes, where the bake made no layer", () => {
      const { answer, asked } = bakedWith(new Uint16Array());
      if (answer.reply.kind !== "baked") {
        throw new Error(`not baked: ${JSON.stringify(answer.reply)}`);
      }
      expect(Object.hasOwn(answer.reply.bake.layers ?? {}, "maturity")).toBe(false);
      expect(asked).toEqual([]);
    });

    it("posts the winds of the field's cell at the patch's centre, transferred (R11.T2.b)", () => {
      const { answer } = bakedWith(new Uint16Array());
      if (answer.reply.kind !== "baked") {
        throw new Error(`not baked: ${JSON.stringify(answer.reply)}`);
      }
      const winds = answer.reply.bake.layers?.winds;
      expect([...(winds ?? [])]).toEqual(Array.from({ length: 24 }, (_, k) => k));
      expect(answer.transfer).toContain(winds?.buffer);
    });

    it("posts no winds where the field holds no climate record at the patch's centre (R11.T2.b)", () => {
      const { answer } = bakedWith(new Uint16Array(), {}, new Uint8Array());
      if (answer.reply.kind !== "baked") {
        throw new Error(`not baked: ${JSON.stringify(answer.reply)}`);
      }
      expect(Object.hasOwn(answer.reply.bake.layers ?? {}, "winds")).toBe(false);
    });
  });
});

describe("a worker's message", () => {
  const reply = { kind: "bake-failed", id: 7, message: "out of range" } as const;

  it("carries the module's memory's byte length once it has loaded (R12.T3.b)", () => {
    expect(postedMessageOf(reply, { buffer: { byteLength: 17 * 65_536 } })).toEqual({
      ...reply,
      wasmBytes: 17 * 65_536,
    });
  });

  it("is the reply as it is before the module has loaded", () => {
    expect(postedMessageOf(reply, null)).toBe(reply);
  });
});
