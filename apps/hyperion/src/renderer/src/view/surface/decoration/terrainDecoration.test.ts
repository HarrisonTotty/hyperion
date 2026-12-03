import { describe, expect, it } from "vitest";

import { TERRAIN_LIT_CLOUD_MATERIALS } from "../../terrain/cloudLight";
import {
  TERRAIN_LIT_BINDINGS,
  TERRAIN_LIT_CLUSTER_MATERIALS,
  TERRAIN_LIT_EMISSIVE_CLUSTER_MATERIALS,
  TERRAIN_LIT_EMISSIVE_FIN_MATERIALS,
  TERRAIN_LIT_EMISSIVE_INTERIOR_MATERIALS,
  TERRAIN_LIT_EMISSIVE_MATERIALS,
  TERRAIN_LIT_FIN_MATERIALS,
  TERRAIN_LIT_INTERIOR_MATERIALS,
  TERRAIN_LIT_MATERIALS,
  TERRAIN_RESOLVE_MATERIALS,
} from "../../terrain/terrainMaterial";
import { terrainMaterialOf, type TerrainMaterialKind } from "../../terrain/materialSet";
import { assertDrawStruct, uniformLayout } from "../../engine/webgpu/uniforms";
import { OFFSET_MEMBER } from "../../engine/webgpu/uniforms";
import type { WgslMaterialSpec } from "../../engine/types";
import { monthBlend } from "../../ocean/monthBlend";
import { PALETTE_NONE } from "../../terrain/workers/messages";
import {
  decoratedMaterialSpec,
  DECORATION_MATERIALS,
  DECORATION_SAMPLER,
  DECORATION_TEXTURE,
  DECORATION_UNIFORMS,
  decorateTerrainTexel,
  DecorationMaterials,
  decorationOffsets,
  decorationReachM,
  decorationSlotWords,
  decorationUniformArrays,
  materialIndexOfWords,
  NO_DECORATION_MATERIAL,
  packDecorationMaterials,
  patchRipple,
  PHASE_FACTOR_ROWS,
  rippleOfWords,
  TerrainDecoration,
  type TerrainTexelInput,
} from "./terrainDecoration";
import { largestCellM } from "./decorationLattice";

/** Every plain form that shades the lit terrain, on both vertex paths. */
const PLAIN_FORMS: ReadonlyArray<WgslMaterialSpec> = [
  ...TERRAIN_LIT_MATERIALS,
  ...TERRAIN_LIT_EMISSIVE_MATERIALS,
  ...TERRAIN_LIT_INTERIOR_MATERIALS,
  ...TERRAIN_LIT_EMISSIVE_INTERIOR_MATERIALS,
  ...TERRAIN_LIT_CLUSTER_MATERIALS,
  ...TERRAIN_LIT_EMISSIVE_CLUSTER_MATERIALS,
  ...TERRAIN_LIT_FIN_MATERIALS,
  ...TERRAIN_LIT_EMISSIVE_FIN_MATERIALS,
  ...TERRAIN_LIT_CLOUD_MATERIALS,
  ...TERRAIN_RESOLVE_MATERIALS,
];

/** A spec's storage buffers a stage reads. */
function storageIn(spec: WgslMaterialSpec, stage: "vertex" | "fragment"): number {
  return (spec.storageBuffers ?? []).filter(
    (buffer) => buffer.stages === undefined || buffer.stages.includes(stage),
  ).length;
}

describe("the decorated forms (plan R11, R11.T2.b)", () => {
  it("leave every plain form without decoration code, the low setting's and the lever's B side's", () => {
    for (const spec of PLAIN_FORMS) {
      expect(spec.fragmentWgsl).not.toContain("decorate(");
      expect(spec.fragmentWgsl).not.toContain("decoration_sets");
    }
  });

  it("are made by terrainMaterialOf only where decoration is asked, and leave every other kind as it was", () => {
    const caps = { depthClipControl: false };
    const kinds: ReadonlyArray<TerrainMaterialKind> = [
      "lit",
      "lit-cluster",
      "lit-clouds",
      "resolve",
      "depth",
      "shadow",
      "wire",
      "id-cluster",
    ];
    for (const kind of kinds) {
      for (const still of [false, true]) {
        expect(terrainMaterialOf(kind, "baked-offsets", caps, still, false)).toEqual(
          terrainMaterialOf(kind, "baked-offsets", caps, still),
        );
      }
      const decorated = terrainMaterialOf(kind, "baked-offsets", caps, false, true).spec;
      const lit = kind.startsWith("lit") || kind.startsWith("resolve");
      expect(decorated.name.endsWith("-decorated")).toBe(lit);
      expect(decorated.fragmentWgsl.includes("fn decorate(")).toBe(lit);
    }
  });

  it("replace the hook, compose the library and bind the sets, their sampler and the slot records to the fragment stage", () => {
    for (const plain of PLAIN_FORMS) {
      const spec = decoratedMaterialSpec(plain);
      expect(spec.name).toBe(`${plain.name}-decorated`);
      expect(spec.displayName).toBe(plain.displayName);
      expect(spec.fragmentWgsl.split("fn terrain_decoration(").length).toBe(2);
      expect(spec.fragmentWgsl).toContain("fn decorate(");
      expect(spec.fragmentWgsl).toContain("fn detail_triplanar(");
      expect(spec.textures).toContainEqual({
        name: DECORATION_TEXTURE,
        binding: TERRAIN_LIT_BINDINGS.decorationSets,
        viewDimension: "2d-array",
      });
      expect(spec.samplers).toContainEqual({
        name: DECORATION_SAMPLER,
        filter: "linear",
        address: "repeat",
        binding: TERRAIN_LIT_BINDINGS.decorationSampler,
      });
      const slots = spec.storageBuffers?.find((buffer) => buffer.name === "slots");
      expect(slots?.stages ?? ["vertex", "fragment"]).toContain("fragment");
      // WebGPU's defaults: 16 sampled textures and 8 storage buffers a stage.
      expect(spec.textures?.length ?? 0).toBeLessThanOrEqual(16);
      expect(storageIn(spec, "vertex")).toBeLessThanOrEqual(8);
      expect(storageIn(spec, "fragment")).toBeLessThanOrEqual(8);
    }
  });

  it("lay their Draw as the engine packs it: the decoration's fields after the cascades'", () => {
    for (const plain of PLAIN_FORMS) {
      const spec = decoratedMaterialSpec(plain);
      const at = spec.uniforms.findIndex((u) => u.name === "cascadeViewAxis");
      expect(spec.uniforms.slice(at + 1, at + 1 + DECORATION_UNIFORMS.length)).toEqual(
        DECORATION_UNIFORMS,
      );
      expect(() => {
        assertDrawStruct(
          spec.name,
          uniformLayout([OFFSET_MEMBER, ...spec.uniforms]),
          spec.vertexWgsl,
          spec.fragmentWgsl,
        );
      }).not.toThrow();
    }
  });

  it("read the phase table from its rows' buffer where the sets would pass 16 textures, the cloudy forms', and from its texture elsewhere", () => {
    for (const plain of PLAIN_FORMS) {
      const spec = decoratedMaterialSpec(plain);
      const cloudy = plain.name.endsWith("-clouds");
      const textures = (spec.textures ?? []).map((t) => t.name);
      expect(textures.includes("phaseFactorTable")).toBe(!cloudy);
      expect(spec.storageBuffers?.some((b) => b.name === PHASE_FACTOR_ROWS)).toBe(cloudy);
      expect(spec.fragmentWgsl.includes("textureLoad(phase_factor_table")).toBe(!cloudy);
      expect(spec.fragmentWgsl.includes("phase_factor_rows[")).toBe(cloudy);
    }
    // The cloudy forms at WebGPU's 16 textures and 8 fragment storage buffers.
    for (const plain of TERRAIN_LIT_CLOUD_MATERIALS) {
      const spec = decoratedMaterialSpec(plain);
      expect([spec.textures?.length, storageIn(spec, "fragment")]).toEqual([16, 8]);
    }
    // The resolve, at 15 of 16 before, takes the sets as its sixteenth.
    for (const plain of TERRAIN_RESOLVE_MATERIALS) {
      expect(decoratedMaterialSpec(plain).textures).toHaveLength(16);
    }
  });

  it("refuse a source without the plain hook", () => {
    const plain = TERRAIN_LIT_MATERIALS[0];
    if (plain === undefined) {
      throw new Error("no lit material");
    }
    expect(() => decoratedMaterialSpec(decoratedMaterialSpec(plain))).toThrow("decorated form");
  });
});

describe("a slot record's pad words (R11.T2.b)", () => {
  it("carry each palette slot's material index in five bits and the ripple's p, q and n", () => {
    const indices = [0, 1, 30, NO_DECORATION_MATERIAL, 7, 12, 29, 3];
    for (const ripple of [
      { p: -8, q: 8, n: 255 },
      { p: 5, q: -3, n: 1 },
      { p: 0, q: 8, n: 13 },
      null,
    ]) {
      const words = decorationSlotWords(indices, ripple);
      expect(indices.map((_, k) => materialIndexOfWords(words, k))).toEqual(indices);
      expect(rippleOfWords(words)).toEqual(ripple);
    }
  });

  it("draw no ripple whose n would pass eight bits", () => {
    expect(rippleOfWords(decorationSlotWords([], { p: 8, q: 0, n: 256 }))).toBeNull();
  });
});

describe("a body's materials' table (R11.T2.b)", () => {
  it("gives each material an index once, Seabed none, and none past its 31", () => {
    const table = new DecorationMaterials();
    expect(table.indexOf(3, 0)).toBe(0);
    expect(table.indexOf(1, 2)).toBe(1);
    expect(table.indexOf(3, 0)).toBe(0);
    expect(table.indexOf(12, 0)).toBe(NO_DECORATION_MATERIAL);
    for (let k = 2; k < DECORATION_MATERIALS; k += 1) {
      expect(table.indexOf(0, k)).toBe(k);
    }
    expect(table.indexOf(0, 200)).toBe(NO_DECORATION_MATERIAL);
    expect(table.keys).toHaveLength(DECORATION_MATERIALS);
  });

  it("indexes a bake's palette slots with a class, a named entry and a law, as its materials are named", () => {
    const palette = new Uint8Array(16).fill(PALETTE_NONE);
    palette.set([3, 0, 1, 2, 5, PALETTE_NONE, 0, 4]);
    const photometry = new Float32Array(40);
    photometry.set([0.1, 0.1, 0.1, 1, 1], 0);
    photometry.set([0.1, 0.1, 0.1, 1, 1], 5);
    photometry.set([0.1, 0.1, 0.1, 1, 1], 10);
    const table = new DecorationMaterials();
    expect(table.paletteIndices(palette, photometry)).toEqual([
      0,
      1,
      NO_DECORATION_MATERIAL,
      NO_DECORATION_MATERIAL,
      ...Array(4).fill(NO_DECORATION_MATERIAL),
    ]);
  });

  it("packs each entry's hue axis in display order and its class code and layer as one whole number", () => {
    const matrices = Array.from({ length: 8 }, () => new Float32Array(16));
    packDecorationMaterials(
      [
        { classCode: 3, layer: null, hueAxisBvr: [0.1, 0.2, 0.3] },
        { classCode: 14, layer: 15, hueAxisBvr: [-1, 0, 1] },
      ],
      matrices,
    );
    expect(Array.from(matrices[0]?.subarray(0, 8) ?? [])).toEqual(
      [0.3, 0.2, 0.1, 3, 1, 0, -1, 14 + 16 * 16].map(Math.fround),
    );
    expect(Array.from(matrices[0]?.subarray(8) ?? []).every((x) => x === 0)).toBe(true);
  });
});

describe("a patch's ripples (R11.T2.b)", () => {
  const easterly = Uint8Array.from({ length: 24 }, (_, k) => (k % 2 === 0 ? 64 : 40));
  const speeds = Float64Array.from({ length: 256 }, (_, k) => k / 8);
  const input = {
    key: { face: 0 as const, level: 18, i: 131_072, j: 140_000 },
    winds: easterly,
    windSpeedsMps: speeds,
    blend: monthBlend(12, 0.0167, 1),
    airless: false,
    radiusM: 3_389_500,
    level: 23,
  };

  it("lie across the wind, which on face +x at the equator blows along +y, the face's s", () => {
    const ripple = patchRipple(input);
    expect(ripple).not.toBeNull();
    expect(ripple?.p).toBe(8);
    expect(Math.abs(ripple?.q ?? 99)).toBeLessThanOrEqual(1);
    expect(ripple?.n).toBeGreaterThan(0);
  });

  it("are none on an airless body, in a calm, with no winds, speeds or season", () => {
    expect(patchRipple({ ...input, airless: true })).toBeNull();
    expect(patchRipple({ ...input, winds: new Uint8Array(24) })).toBeNull();
    expect(patchRipple({ ...input, winds: undefined })).toBeNull();
    expect(patchRipple({ ...input, windSpeedsMps: null })).toBeNull();
    expect(patchRipple({ ...input, blend: null })).toBeNull();
  });
});

describe("a pass's decoration of a body (R11.T2.b)", () => {
  const easterly = Uint8Array.from({ length: 24 }, (_, k) => (k % 2 === 0 ? 64 : 40));
  const palette = new Uint8Array(16).fill(PALETTE_NONE);
  palette.set([3, 0]);
  const photometry = new Float32Array(40);
  photometry.set([0.1, 0.1, 0.1, 1, 1]);
  const key = { face: 0 as const, level: 18, i: 131_072, j: 140_000 };

  it("writes a slot's words again only where its ripples change with the season", () => {
    const decoration = new TerrainDecoration(0x1234_5678, 23, 3_389_500, {
      surfacePressurePa: 600,
      months: 12,
      seasonEccentricity: 0.0167,
    });
    const first = decoration.slotWords(4, key, palette, photometry, easterly);
    expect(rippleOfWords(first)).toBeNull();
    const writes: Array<readonly [number, readonly [number, number]]> = [];
    const write = (slot: number, words: readonly [number, number]): void => {
      writes.push([slot, words]);
    };
    decoration.refresh(write);
    expect(writes).toEqual([]);
    decoration.setBody({
      scarShares: [1, 0.5, 0, 0],
      windSpeedsMps: Float64Array.from({ length: 256 }, (_, k) => k / 8),
    });
    decoration.setSeason(1);
    decoration.refresh(write);
    expect(writes.map(([slot]) => slot)).toEqual([4]);
    expect(rippleOfWords(writes[0]?.[1] ?? [0, 0])).not.toBeNull();
    // A step of the season under the re-blend's leaves the words as they were.
    decoration.setSeason(1 + 1e-6);
    decoration.refresh(write);
    expect(writes).toHaveLength(1);
  });

  it("packs its row: the seed's halves, its level, the frame's leave, its scars, the view and its table", () => {
    const decoration = new TerrainDecoration(0xdead_beef, 22, 1_737_400, {
      surfacePressurePa: 0,
      months: 1,
      seasonEccentricity: 0,
    });
    decoration.slotWords(0, key, palette, photometry, undefined);
    const arrays = decorationUniformArrays();
    decoration.pack(arrays, 1_000, false, () => ({ layer: 2, hueAxis: [0.1, 0, -0.1] }));
    expect(Array.from(arrays.decorationBody)).toEqual([0xbeef, 0xdead, 22, 0]);
    expect(Array.from(arrays.decorationView)).toEqual([1_000, 1_737_400, 0, 0]);
    expect(Array.from(arrays.decorationOffsets)).toEqual(
      Array.from(decorationOffsets(0xdead_beef)),
    );
    expect(decorationOffsets(0xdead_beef).every((x) => x < 2 ** 24)).toBe(true);
    expect(arrays.decorationMaterials0[3]).toBe(3 + 16 * 3);
    expect(decoration.reachM(1_000)).toBe(decorationReachM(1_737_400, 22, 1_000));
    expect(decorationReachM(1_737_400, 22, 1_000)).toBe(largestCellM(1_737_400, 22) * 1_000);
  });
});

describe("the decorated hook's reference (R11.T2.b)", () => {
  const base: TerrainTexelInput = {
    seed: 7,
    level: 22,
    scarShares: [1, 1, 1, 1],
    radiusM: 1_737_400,
    pxPerRad: 1_663,
    allowed: true,
    offsets: [1, 2, 3, 4],
    key: { face: 2, level: 17, i: 60_000, j: 70_000 },
    u: 0.3,
    v: 0.6,
    s: (60_000 + 0.3) / 2 ** 17,
    t: (70_000 + 0.6) / 2 ** 17,
    ownWords: decorationSlotWords([0], null),
    distanceM: 2,
    heightM: 10,
    normal: [0, 0, 1],
    datum: [0, 0, 1],
    sets: [
      { weight: 1, words: decorationSlotWords([0], null), shares: [0, 1, 0, 0, 0, 0, 0, 0, 0] },
    ],
    materials: [{ classCode: 1, layer: 0, hueAxisBvr: [-0.3, 0, 0.3] }],
    sample: () => () => [0.05, -0.02, 0.1, 0.5],
  };

  it("returns the texel's own past its reach and where the frame withholds decoration", () => {
    for (const input of [
      { ...base, distanceM: 10 * decorationReachM(base.radiusM, base.level, base.pxPerRad) },
      { ...base, allowed: false },
    ]) {
      expect(decorateTerrainTexel(input)).toEqual({ albedo: [1, 1, 1], normal: base.normal });
    }
  });

  it("decorates a texel near the camera, its albedo by the layer's hue axis and its normal turned", () => {
    const decorated = decorateTerrainTexel(base);
    expect(decorated.albedo[0]).not.toBe(decorated.albedo[2]);
    expect(decorated.normal).not.toEqual(base.normal);
    expect(Math.hypot(...decorated.normal)).toBeCloseTo(1, 12);
  });

  it("draws the lattice alone for a material with no layer yet", () => {
    const lattice = decorateTerrainTexel({
      ...base,
      materials: [{ classCode: 1, layer: null, hueAxisBvr: [0, 0, 0] }],
    });
    expect(lattice.albedo[0]).toBe(lattice.albedo[2]);
    expect(lattice.normal).not.toEqual(base.normal);
  });
});
