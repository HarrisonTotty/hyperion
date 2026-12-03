/**
 * The decorated hook's GPU twin (plan R11, R11.T2.b): a kernel that runs `terrainDecoration.wgsl`'s
 * `terrain_decoration`, as a decorated form composes it, over texel cases whose answers
 * `terrainDecoration.ts`' `decorateTerrainTexel` gives, so that the smoke harness holds the hook's
 * composition (the slot's key from its record, the materials from its pad words and the table, the
 * sets' weights and shares, the ripples, the fade's reach, the albedo factor and the normal) to its
 * reference on SwiftShader, to `f32`'s rounding.
 *
 * @remarks
 * A kernel binds no sampler, so the twin stands each layer's set in by a constant deviation, which
 * every sample of it reads, through the triplanar projection's weights as `detail_projected` sums
 * them (`twin_detail_triplanar`); the reference samples the same constant through
 * `detailTextures.ts`' `detailProjected`. The sets' sampling on the device is the `decoration`
 * part's lit pass's. The hook's source is the forms' own, its two bindings made constants and its
 * one projection call the twin's; its declarations of the lit terrain's (`LitVertexOut`,
 * `ClassSets`, `SlotRecord`, `Draw`, `horizon_face`) are stubs of the fields it reads.
 */

import type { KernelPair } from "../../engine/kernels";
import { FACES, type PatchKey } from "../../terrain/patchKey";
import { bandLimitM } from "../../terrain/planet";
import horizonWgsl from "../../terrain/shadows/horizon.wgsl?raw";
import {
  DECORATION_CLASSES,
  decorationLevel,
  decorationPxPerRad,
  lowbias32,
  RIPPLE_LEVEL_OFFSET,
  RIPPLE_WAVELENGTH_M,
  rippleOf,
} from "./decorationLattice";
import { DECORATION_WGSL, DETAIL_TEXTURES_WGSL } from "./decorationTwin";
import {
  decorationOffsets,
  decorationSlotWords,
  type DrawnDecorationMaterial,
  NO_DECORATION_MATERIAL,
  packDecorationMaterials,
  TERRAIN_DECORATION_WGSL,
  type TerrainTexelInput,
} from "./terrainDecoration";

/** The twin's workgroup size. */
export const TERRAIN_DECORATION_TWIN_WORKGROUP = 64;

/** The texel cases the twin decorates. */
export const TERRAIN_DECORATION_TWIN_CASES = 1_024;

/** The 32-bit words of one case (`TwinCase`, 208 bytes). */
export const TWIN_CASE_WORDS = 52;

/** The 32-bit words of one slot record of the twin's (`SlotRecord`'s stub, 32 bytes). */
export const TWIN_SLOT_WORDS = 8;

/** The 32-bit words of a case's `Draw` (`DECORATION_UNIFORMS`' layout, 576 bytes). */
export const TWIN_DRAW_WORDS = 144;

/** The layers of the twin's sets, each a constant deviation (slope x, slope y, albedo, hue). */
export const TWIN_LAYER_DEVIATIONS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.08, -0.05, 0.06, 0.4],
  [-0.03, 0.11, -0.04, -0.25],
  [0.0, 0.0, 0.1, 0.0],
];

/** `horizon.wgsl`'s `HorizonFace` and `horizon_face`, the forms' own, cut from its source. */
function horizonFaceSource(): string {
  const start = horizonWgsl.indexOf("struct HorizonFace {");
  const head = "fn horizon_face(face : u32) -> HorizonFace {";
  const at = horizonWgsl.indexOf(head);
  const end = horizonWgsl.indexOf("\n}\n", at);
  if (start < 0 || at < 0 || end < 0) {
    throw new Error("horizon.wgsl declares no HorizonFace and horizon_face to twin");
  }
  const struct = horizonWgsl.slice(start, horizonWgsl.indexOf("}\n", start) + 2);
  return `${struct}\n${horizonWgsl.slice(at, end + 3)}`;
}

/** The hook's source as the twin composes it: its bindings constants, its projection the twin's. */
function hookSource(): string {
  const parts: ReadonlyArray<readonly [string, string]> = [
    [
      "@group(2) @binding(31) var decoration_sets : texture_2d_array<f32>;",
      "const decoration_sets : u32 = 0u;",
    ],
    [
      "@group(2) @binding(32) var decoration_sampler : sampler;",
      "const decoration_sampler : u32 = 0u;",
    ],
    ["detail_triplanar(", "twin_detail_triplanar("],
  ];
  let out = TERRAIN_DECORATION_WGSL;
  for (const [from, to] of parts) {
    if (out.split(from).length !== 2) {
      throw new Error(`the decorated hook's twin needs ${from} once`);
    }
    out = out.replace(from, to);
  }
  return out;
}

const TWIN_ENTRY = `
const TERRAIN_CLASSES : u32 = 8u;
const TERRAIN_LAWS : u32 = 9u;
const MAX_CLASS_SETS : u32 = 3u;

struct SlotRecord {
  s0 : f32,
  t0 : f32,
  step : f32,
  unused : f32,
  pad : vec2u,
  unused2 : vec2u,
}

struct LitVertexOut {
  patchUv : vec2f,
  horizonSt : vec2f,
  fromCameraBf : vec3f,
  heightM : f32,
  datumNormal : vec3f,
  slot : u32,
  horizonFace : u32,
}

struct ClassSets {
  count : u32,
  weight : array<f32, MAX_CLASS_SETS>,
  slot : array<u32, MAX_CLASS_SETS>,
  shares : array<array<f32, TERRAIN_LAWS>, MAX_CLASS_SETS>,
}

struct TerrainDecoration {
  albedo : vec3f,
  normal : vec3f,
}

struct Draw {
  decorationBody : vec4u,
  decorationScars : vec4f,
  decorationView : vec4f,
  decorationOffsets : vec4u,
  decorationMaterials0 : mat4x4f,
  decorationMaterials1 : mat4x4f,
  decorationMaterials2 : mat4x4f,
  decorationMaterials3 : mat4x4f,
  decorationMaterials4 : mat4x4f,
  decorationMaterials5 : mat4x4f,
  decorationMaterials6 : mat4x4f,
  decorationMaterials7 : mat4x4f,
}

struct TwinCase {
  uv : vec2f,
  st : vec2f,
  // xyz the texel less the camera, body-fixed, m; w its height above the datum, m.
  from_camera : vec4f,
  normal : vec4f,
  datum : vec4f,
  // The face, the own slot, the sets' count, 0.
  words : vec4u,
  weights : vec4f,
  slots : vec4u,
  // The two sets' nine shares, laws 0 to 8, at 4 a vec4f.
  shares : array<vec4f, 6>,
}

// Each case's \`Draw\`, which its invocation takes as the hook's \`draw\`: a body's row and table each.
@group(0) @binding(0) var<storage, read> draws : array<Draw>;
var<private> draw : Draw;
@group(0) @binding(1) var<storage, read> slots : array<SlotRecord>;
@group(0) @binding(2) var<storage, read> cases : array<TwinCase>;
@group(0) @binding(3) var<storage, read> layer_deviations : array<vec4f>;
@group(0) @binding(4) var<storage, read_write> results : array<vec4f>;

// The triplanar projection of a set whose every texel holds its layer's constant deviation: each
// plane's two scales, the second's slopes turned back, summed ÷ √2, by the triplanar weights, as
// \`detail_projected\` sums the texture's samples.
fn twin_detail_triplanar(
  detail_set : u32,
  samp : u32,
  layer : i32,
  place : DecorationPlace,
  projection : DetailProjection,
  along : vec3f,
) -> vec4f {
  let c = layer_deviations[u32(layer)];
  let p = DETAIL_INV_SQRT_TWO * (c + vec4f(detail_unturn(c.xy), c.zw));
  let w = detail_triplanar_weights(along);
  var out = vec4f(0.0);
  if (w.z > 0.0) {
    out = out + w.z * p;
  }
  if (w.y > 0.0) {
    out = out + vec4f(w.y * p.x, 0.0, w.y * p.zw);
  }
  if (w.x > 0.0) {
    out = out + vec4f(0.0, w.x * p.x, w.x * p.zw);
  }
  return out;
}

@compute @workgroup_size(${String(TERRAIN_DECORATION_TWIN_WORKGROUP)})
fn main(@builtin(global_invocation_id) id : vec3u) {
  let i = id.x;
  if (i >= arrayLength(&cases)) {
    return;
  }
  let k = cases[i];
  draw = draws[i];
  var in : LitVertexOut;
  in.patchUv = k.uv;
  in.horizonSt = k.st;
  in.fromCameraBf = k.from_camera.xyz;
  in.heightM = k.from_camera.w;
  in.datumNormal = k.datum.xyz;
  in.horizonFace = k.words.x;
  in.slot = k.words.y;
  var sets : ClassSets;
  sets.count = k.words.z;
  for (var s = 0u; s < 2u; s = s + 1u) {
    sets.weight[s] = k.weights[s];
    sets.slot[s] = k.slots[s];
    for (var m = 0u; m < TERRAIN_LAWS; m = m + 1u) {
      let at = 9u * s + m;
      sets.shares[s][m] = k.shares[at / 4u][at % 4u];
    }
  }
  let decorated = terrain_decoration(in, &sets, k.normal.xyz);
  results[2u * i] = vec4f(decorated.albedo, 0.0);
  results[2u * i + 1u] = vec4f(decorated.normal, 0.0);
}
`;

/**
 * The twin kernel: the decoration library, the projection, the forms' hook and the twin's stubs and
 * entry; registered in R01's `WGSL_CATALOGUE`.
 */
export const TERRAIN_DECORATION_TWIN_KERNEL: KernelPair = {
  name: "R11 terrain decoration twin",
  reference: `${DECORATION_WGSL}\n${DETAIL_TEXTURES_WGSL}\n${horizonFaceSource()}\n${hookSource()}\n${TWIN_ENTRY}`,
  subgroup: null,
  readback: "bit-exact",
};

/** A body of the cases: its radius and its finest patches' level. */
interface TwinBody {
  readonly radiusM: number;
  readonly patchLevel: number;
}

/** A Moon-like and an Earth-like body, at their finest patches' levels. */
const TWIN_BODIES: ReadonlyArray<TwinBody> = [
  { radiusM: 1_737_400, patchLevel: 17 },
  { radiusM: 6_378_137, patchLevel: 19 },
];

/** The cases' distances, m: within every octave, faded, and past the reach. */
const TWIN_DISTANCES_M: ReadonlyArray<number> = [0.6, 2, 8, 40, 200, 900, 5_000];

/**
 * The twin's materials' table: each class with no layer, and three with a layer of
 * {@link TWIN_LAYER_DEVIATIONS}; a hue axis each.
 */
export const TWIN_MATERIALS: ReadonlyArray<DrawnDecorationMaterial> = [
  ...DECORATION_CLASSES.map((_, classCode): DrawnDecorationMaterial => ({
    classCode,
    layer: null,
    hueAxisBvr: [0, 0, 0],
  })),
  { classCode: 1, layer: 0, hueAxisBvr: [-0.3, 0, 0.4] },
  { classCode: 3, layer: 1, hueAxisBvr: [0.2, 0, -0.1] },
  { classCode: 0, layer: 2, hueAxisBvr: [0, 0, 0] },
];

/** A stream of `u32`s from `seed`, each the hash of the last. */
function stream(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = lowbias32((state + 0x9e37_79b9) >>> 0);
    return state;
  };
}

/** A unit 3-vector. */
function unit(v: readonly [number, number, number]): [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

/** One twin case: the hook's input, and its own and second set's slot records' places. */
export interface TwinCase {
  readonly input: TerrainTexelInput;
  /** The case's own slot's record and its second set's: its key's centre and step, its words. */
  readonly slots: ReadonlyArray<{
    readonly key: PatchKey;
    readonly words: readonly [number, number];
  }>;
}

/** The face coordinate of place `u` in patch index `i` at `level`. */
function faceCoordinate(i: number, u: number, level: number): number {
  return (i + u) / 2 ** level;
}

/**
 * `count` twin cases over {@link TWIN_BODIES} at 1080p's pixel scale and a 60° field: each class
 * alone and two blended, materials with layers and without, ripples along each direction and none,
 * each distance, one set and two, normals tilted every way; the frame's leave withheld at some.
 */
export function terrainDecorationTwinCases(count: number): TwinCase[] {
  const next = stream(0x7e11_0d2b);
  const pxPerRad = decorationPxPerRad({ viewport: { widthPx: 1920 }, fovXRad: Math.PI / 3 });
  const unitFraction = (): number => (next() % 65_537) / 65_536;
  return Array.from({ length: count }, (_, n): TwinCase => {
    const body = TWIN_BODIES[n % TWIN_BODIES.length] ?? { radiusM: 1_737_400, patchLevel: 17 };
    const level = decorationLevel(body.radiusM, bandLimitM());
    const side = 2 ** body.patchLevel;
    const seed = next();
    const key: PatchKey = {
      face: FACES[n % 6] ?? 0,
      level: body.patchLevel,
      i: next() % side,
      j: next() % side,
    };
    const u = (next() % 1025) / 1024;
    const v = (next() % 1025) / 1024;
    const material = (k: number): number => k % TWIN_MATERIALS.length;
    const first = n % TWIN_MATERIALS.length;
    const second = material(first + 1 + (n % 5));
    const own = [first, second, NO_DECORATION_MATERIAL, 3, 4, 5, 6, NO_DECORATION_MATERIAL];
    const angle = ((n % 9) * Math.PI) / 4;
    const rippleCells = RIPPLE_WAVELENGTH_M / (body.radiusM / 2 ** (level + RIPPLE_LEVEL_OFFSET));
    const ripple = n % 9 === 8 ? null : rippleOf(Math.cos(angle), Math.sin(angle), rippleCells);
    const ownWords = decorationSlotWords(own, ripple);
    const parentWords = decorationSlotWords(
      [second, first, 2, NO_DECORATION_MATERIAL, 8, 9, 10, 11],
      null,
    );
    const shareA = unitFraction();
    const shares = [0.1 * unitFraction(), shareA, 0.9 - shareA * 0.9, 0, 0, 0, 0, 0, 0];
    const two = n % 3 === 0;
    const weight = two ? 0.25 + 0.5 * unitFraction() : 1;
    const datum = unit([unitFraction() - 0.5, unitFraction() - 0.5, 1 + unitFraction()]);
    const normal = unit([
      datum[0] + 0.4 * (unitFraction() - 0.5),
      datum[1] + 0.4 * (unitFraction() - 0.5),
      datum[2],
    ]);
    const distanceM = TWIN_DISTANCES_M[n % TWIN_DISTANCES_M.length] ?? 1;
    return {
      input: {
        seed,
        level,
        scarShares: [1, 0.5, 0.25, (n % 4) / 4],
        radiusM: body.radiusM,
        pxPerRad,
        allowed: n % 17 !== 16,
        offsets: decorationOffsets(seed),
        key,
        u,
        v,
        s: faceCoordinate(key.i, u, key.level),
        t: faceCoordinate(key.j, v, key.level),
        ownWords,
        distanceM,
        heightM: 1_000 * (unitFraction() - 0.5),
        normal,
        datum,
        sets: [
          { weight, words: ownWords, shares },
          ...(two ? [{ weight: 1 - weight, words: parentWords, shares: shares.toReversed() }] : []),
        ],
        materials: TWIN_MATERIALS,
        sample: (layer) => {
          const deviation = TWIN_LAYER_DEVIATIONS[layer] ?? [0, 0, 0, 0];
          return () => deviation;
        },
      },
      slots: [
        { key, words: ownWords },
        {
          key: { ...key, level: key.level - 1, i: key.i >>> 1, j: key.j >>> 1 },
          words: parentWords,
        },
      ],
    };
  });
}

/**
 * The cases' buffers as the kernel reads them: each case's `Draw` ({@link TWIN_DRAW_WORDS} each), the
 * cases ({@link TWIN_CASE_WORDS} each), the slot records ({@link TWIN_SLOT_WORDS} each, case n's own
 * at 2n and its second set's at 2n + 1), and the layers' deviations.
 */
export function packTwinCases(cases: ReadonlyArray<TwinCase>): {
  readonly draws: ArrayBuffer;
  readonly cases: ArrayBuffer;
  readonly slots: ArrayBuffer;
  readonly layers: Float32Array;
} {
  const drawBuffer = new ArrayBuffer(cases.length * TWIN_DRAW_WORDS * 4);
  const df = new Float32Array(drawBuffer);
  const dw = new Uint32Array(drawBuffer);
  const caseBuffer = new ArrayBuffer(cases.length * TWIN_CASE_WORDS * 4);
  const f = new Float32Array(caseBuffer);
  const w = new Uint32Array(caseBuffer);
  const slotBuffer = new ArrayBuffer(cases.length * 2 * TWIN_SLOT_WORDS * 4);
  const sf = new Float32Array(slotBuffer);
  const sw = new Uint32Array(slotBuffer);
  cases.forEach((c, n) => {
    const at = n * TWIN_CASE_WORDS;
    const { input } = c;
    const d = n * TWIN_DRAW_WORDS;
    dw.set([input.seed & 0xffff, input.seed >>> 16, input.level, input.allowed ? 1 : 0], d);
    df.set(input.scarShares.slice(0, 4), d + 4);
    df.set([input.pxPerRad, input.radiusM, 0, 0], d + 8);
    dw.set(input.offsets, d + 12);
    packDecorationMaterials(
      input.materials,
      Array.from({ length: 8 }, (_, m) => df.subarray(d + 16 + 16 * m, d + 32 + 16 * m)),
    );
    // The texel along the datum's normal at its distance, which the hook reads as a length alone.
    f.set([input.u, input.v, input.s, input.t], at);
    f.set([0, 0, input.distanceM, input.heightM], at + 4);
    f.set([...input.normal, 0], at + 8);
    f.set([...input.datum, 0], at + 12);
    w.set([input.key.face, 2 * n, input.sets.length, 0], at + 16);
    f.set([input.sets[0]?.weight ?? 0, input.sets[1]?.weight ?? 0, 0, 0], at + 20);
    w.set([2 * n, 2 * n + 1, 0, 0], at + 24);
    for (let s = 0; s < 2; s += 1) {
      const shares = input.sets[s]?.shares ?? [];
      for (let m = 0; m < 9; m += 1) {
        f[at + 28 + 9 * s + m] = shares[m] ?? 0;
      }
    }
    c.slots.forEach((slot, k) => {
      const base = (2 * n + k) * TWIN_SLOT_WORDS;
      const cells = 2 ** slot.key.level;
      sf.set(
        [(slot.key.i + 0.5) / cells, (slot.key.j + 0.5) / cells, 2 ** -(slot.key.level + 6)],
        base,
      );
      sw.set([slot.words[0], slot.words[1]], base + 4);
    });
  });
  return {
    draws: drawBuffer,
    cases: caseBuffer,
    slots: slotBuffer,
    layers: Float32Array.from(TWIN_LAYER_DEVIATIONS.flat()),
  };
}
