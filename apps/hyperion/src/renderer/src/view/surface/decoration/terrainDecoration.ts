/**
 * R11's decoration on the terrain (plan R11, R11.T2.b; Design notes 2, 3, 18 and 21): the lit
 * terrain's forms that draw it, and what their `Draw` and slot records carry for it.
 *
 * @remarks
 * - **The forms.** A decorated form is a lit form of R10's terrain with `terrainLit.wgsl`'s
 *   `terrain_decoration`, which returns its texel's own, replaced by `terrainDecoration.wgsl`'s,
 *   and the decoration library, the detail textures' projection and their bindings composed after
 *   it ({@link decoratedMaterialSpec}): the plain forms stay as they were, byte for byte, so that a
 *   pipeline of one holds no decoration code. The terrain session compiles the decorated forms in
 *   the plain ones' place where its setting draws decoration and `GeometrySettings.decoration` is
 *   `on` (`materialSet.ts`), at its making: a hand-over compiles none.
 * - **The texture budget** (plan R11's Risks, ruled 2026-11-13). The sets and their sampler take one
 *   sampled texture. Where that would pass WebGPU's 16 a stage (the cloudy forms, 16 already), the
 *   form reads its phase table from a storage buffer of the same rows ({@link PHASE_FACTOR_ROWS},
 *   `gpu/resources.ts`' `phaseRows`) in place of its texture, bit for bit: an `rgba32float` texel's
 *   `textureLoad` and an `array<vec4f>`'s element are the same four `f32`s. Its fragment stage then
 *   reads eight storage buffers, WebGPU's default. The resolve, at 15 of 16 and eight storage
 *   buffers already, keeps its table and takes the sets as its sixteenth texture.
 * - **The slot records' pad words** ({@link decorationSlotWords}): each palette slot's index in the
 *   body's materials' table, five bits a slot, and the patch's ripples, by which the hook finds each
 *   class set's materials and its ripples with no binding of its own. The slot records reach the
 *   fragment stage of a decorated form, as they reach the resolve's.
 * - **The body's row** ({@link DECORATION_UNIFORMS}): its decoration seed and level, the frame's
 *   leave to decorate (the frame-rate floor's step: `decorationAllowed`), its scar shares, the view's
 *   pixels per radian, the body's radius, the detail projection's offsets and the materials' table,
 *   each entry a material's class code, its detail set's layer where drawn and that layer's hue
 *   axis ({@link packDecorationMaterials}).
 */

import type {
  SamplerSpec,
  StorageBufferSpec,
  TextureBindingSpec,
  UniformSpec,
  WgslMaterialSpec,
} from "../../engine/types";
import { faceUvToXyz, stToUv } from "../../terrain/cube";
import type { PatchKey } from "../../terrain/patchKey";
import { TERRAIN_LIT_BINDINGS } from "../../terrain/terrainMaterial";
import { PALETTE_NONE, PHOTOMETRY_STRIDE } from "../../terrain/workers/messages";
import { blendedWindAt, OCEAN_WIND_WEIGHT_STEP } from "../../ocean/oceanMap";
import { type MonthBlend, monthBlend } from "../../ocean/monthBlend";
import { DECORATION_WGSL, DETAIL_TEXTURES_WGSL } from "./decorationTwin";
import {
  DECORATION_CLASSES,
  decorateTexel,
  largestCellM,
  latticeCellM,
  latticePlace,
  lowbias32,
  NO_DECORATION_MIX,
  octaveFade,
  perturbNormal,
  type RippleDirection,
  rippleOf,
  RIPPLE_LEVEL_OFFSET,
  RIPPLE_WAVELENGTH_M,
} from "./decorationLattice";
import {
  type DetailProjection,
  detailProjected,
  type DetailSample,
  triplanarWeights,
} from "./detailTextures";
import { AIRLESS_PRESSURE_PA } from "./detailTextureBake";
import terrainDecorationWgsl from "./terrainDecoration.wgsl?raw";

/** The decorated hook's source (`terrainDecoration.wgsl`), which replaces the plain one. */
export const TERRAIN_DECORATION_WGSL: string = terrainDecorationWgsl;

/** The `DrawItem.textures` name of the body's detail sets, or of a stand-in before they are made. */
export const DECORATION_TEXTURE = "decorationSets";

/** The sets' sampler: linear, its mips too, and repeating, as `detailTextures.wgsl` asks. */
export const DECORATION_SAMPLER = "decorationSampler";

/** The `DrawItem.storageBuffers` name of the phase table's rows, where a form reads them so. */
export const PHASE_FACTOR_ROWS = "phaseFactorRows";

/** WebGPU's default sampled textures a stage, which the engine never raises. */
const MAX_SAMPLED_TEXTURES = 16;

/** WebGPU's default storage buffers a stage. */
const MAX_STORAGE_BUFFERS = 8;

/** The materials' table's entries, as `mat4x4f`s of four (`decorationMaterials0` to `7`). */
const MATERIAL_MATRICES = 8;

/** The most materials a body's table holds: 31, its indices 0 to 30. */
export const DECORATION_MATERIALS = 31;

/** A palette slot's material index for none (`terrainDecoration.wgsl`'s `DECORATION_NO_MATERIAL`). */
export const NO_DECORATION_MATERIAL = 31;

/** `Seabed`'s class code: the ocean's, which no decoration draws (`DECORATION_CLASSES`). */
const SEABED_CLASS_CODE = 12;

/**
 * The `Draw` fields a decorated form adds after the cascades' (`terrainDecoration.wgsl` reads
 * them): the body's row, then its materials' table, four entries a matrix.
 */
export const DECORATION_UNIFORMS: ReadonlyArray<UniformSpec> = [
  { name: "decorationBody", type: "vec4u" },
  { name: "decorationScars", type: "vec4f" },
  { name: "decorationView", type: "vec4f" },
  { name: "decorationOffsets", type: "vec4u" },
  ...Array.from({ length: MATERIAL_MATRICES }, (_, k): UniformSpec => ({
    name: `decorationMaterials${String(k)}`,
    type: "mat4x4f",
  })),
];

/** The decoration's `Draw` fields' WGSL, as {@link DECORATION_UNIFORMS} lays them. */
const DECORATION_DRAW_FIELDS = [
  "  // R11's decoration (R11.T2.b; `terrainDecoration.ts`' `DECORATION_UNIFORMS`): the body's seed's",
  "  // low and high halves, its decoration level and the frame's leave to decorate; its scar shares; the view's pixels",
  "  // per radian and the body's equatorial radius, m; the detail projection's offsets; its",
  "  // materials' table.",
  ...DECORATION_UNIFORMS.map((u) => `  ${u.name} : ${u.type},`),
].join("\n");

/** The lit `Draw`'s last cascade field, after which a decorated form's fields go. */
const CASCADE_DRAW_LAST = "  cascadeViewAxis : vec4f,\n";

/** The uniform after which {@link DECORATION_UNIFORMS} go. */
const CASCADE_UNIFORM_LAST = "cascadeViewAxis";

/** `terrainLit.wgsl`'s hook, which returns its texel's own. */
const PLAIN_HOOK =
  "fn terrain_decoration(in : LitVertexOut, sets : ptr<function, ClassSets>, normal : vec3f) -> TerrainDecoration {\n" +
  "  return TerrainDecoration(vec3f(1.0), normal);\n" +
  "}\n";

/** `terrainLit.wgsl`'s phase table, a texture. */
const PHASE_TABLE_DECLARATION = "@group(2) @binding(7) var phase_factor_table : texture_2d<f32>;";

/** The phase table's rows as a storage buffer, in a form at its texture budget. */
const PHASE_ROWS_DECLARATION = `// The phase table's rows (\`litBody.wgsl\`), row r's sample i at r × PHASE_TABLE_SAMPLES + i, in a
// storage buffer in its texture's place (R11.T2.b's texture budget; \`terrainDecoration.ts\`).
@group(2) @binding(${String(TERRAIN_LIT_BINDINGS.phaseFactorRows)}) var<storage, read> phase_factor_rows : array<vec4f>;`;

/** `litBody.wgsl`'s two reads of the phase table, and the rows' in their place. */
const PHASE_TABLE_READS: ReadonlyArray<readonly [string, string]> = [
  [
    "textureLoad(phase_factor_table, vec2u(i, row), 0)",
    "phase_factor_rows[row * PHASE_TABLE_SAMPLES + i]",
  ],
  [
    "textureLoad(phase_factor_table, vec2u(i + 1u, row), 0)",
    "phase_factor_rows[row * PHASE_TABLE_SAMPLES + i + 1u]",
  ],
];

/** `source` with `from` replaced by `to`, which it must hold exactly once. */
function replacedOnce(form: string, source: string, from: string, to: string): string {
  const parts = source.split(from);
  if (parts.length !== 2) {
    throw new Error(
      `${form}'s decorated form needs ${JSON.stringify(from.slice(0, 60))} once, found ${String(parts.length - 1)}`,
    );
  }
  return parts.join(to);
}

/**
 * A lit form's source decorated: its hook replaced by `terrainDecoration.wgsl`'s, the decoration's
 * `Draw` fields after the cascades', and the library, the projection and the hook composed after
 * it; with `phaseRows`, its phase table read from {@link PHASE_FACTOR_ROWS} in its texture's place.
 *
 * @throws Error unless the source holds the plain hook, the cascades' last field and, with
 *   `phaseRows`, the phase table's declaration and its two reads, each exactly once.
 */
export function decoratedSource(form: string, source: string, phaseRows: boolean): string {
  let out = replacedOnce(form, source, PLAIN_HOOK, "");
  out = replacedOnce(
    form,
    out,
    CASCADE_DRAW_LAST,
    `${CASCADE_DRAW_LAST}${DECORATION_DRAW_FIELDS}\n`,
  );
  if (phaseRows) {
    out = replacedOnce(form, out, PHASE_TABLE_DECLARATION, PHASE_ROWS_DECLARATION);
    for (const [from, to] of PHASE_TABLE_READS) {
      out = replacedOnce(form, out, from, to);
    }
  }
  return `${out}\n${DECORATION_WGSL}\n${DETAIL_TEXTURES_WGSL}\n${TERRAIN_DECORATION_WGSL}`;
}

/** Whether a lit form's source holds the plain hook, which {@link decoratedMaterialSpec} replaces. */
export function takesDecoration(spec: WgslMaterialSpec): boolean {
  return spec.fragmentWgsl.includes(PLAIN_HOOK);
}

/**
 * A lit form of the terrain that draws R11's decoration (the module's remarks): `plain`'s source
 * decorated ({@link decoratedSource}), its uniforms with {@link DECORATION_UNIFORMS} after the
 * cascades', its textures with the body's detail sets ({@link DECORATION_TEXTURE}) and its sampler
 * ({@link DECORATION_SAMPLER}), the slot records read by its fragment stage too, and, where the sets
 * would pass WebGPU's 16 sampled textures, its phase table read from {@link PHASE_FACTOR_ROWS}. Its
 * name is the plain form's marked decorated; its display name the plain form's, since a refusal
 * names the same effect.
 *
 * @throws Error where a stage would read more than WebGPU's default eight storage buffers or 16
 *   sampled textures, or as {@link decoratedSource}.
 */
export function decoratedMaterialSpec(plain: WgslMaterialSpec): WgslMaterialSpec {
  const b = TERRAIN_LIT_BINDINGS;
  const plainTextures = plain.textures ?? [];
  const phaseRows = plainTextures.length + 1 > MAX_SAMPLED_TEXTURES;
  const vertexWgsl = decoratedSource(plain.name, plain.vertexWgsl, phaseRows);
  const fragmentWgsl =
    plain.fragmentWgsl === plain.vertexWgsl
      ? vertexWgsl
      : decoratedSource(plain.name, plain.fragmentWgsl, phaseRows);
  const cascadeAt = plain.uniforms.findIndex((u) => u.name === CASCADE_UNIFORM_LAST);
  if (cascadeAt < 0) {
    throw new Error(`${plain.name}'s decorated form needs the cascades' ${CASCADE_UNIFORM_LAST}`);
  }
  const uniforms = [
    ...plain.uniforms.slice(0, cascadeAt + 1),
    ...DECORATION_UNIFORMS,
    ...plain.uniforms.slice(cascadeAt + 1),
  ];
  const textures: TextureBindingSpec[] = [
    ...plainTextures.filter((t) => !phaseRows || t.name !== "phaseFactorTable"),
    { name: DECORATION_TEXTURE, binding: b.decorationSets, viewDimension: "2d-array" },
  ];
  const samplers: SamplerSpec[] = [
    ...plain.samplers,
    {
      name: DECORATION_SAMPLER,
      filter: "linear",
      address: "repeat",
      binding: b.decorationSampler,
    },
  ];
  const storageBuffers: StorageBufferSpec[] = [
    ...(plain.storageBuffers ?? []).map((buffer): StorageBufferSpec =>
      buffer.name === "slots" && buffer.stages !== undefined && !buffer.stages.includes("fragment")
        ? { name: buffer.name, binding: buffer.binding, stages: [...buffer.stages, "fragment"] }
        : buffer,
    ),
    ...(phaseRows
      ? [{ name: PHASE_FACTOR_ROWS, binding: b.phaseFactorRows, stages: ["fragment"] } as const]
      : []),
  ];
  if (!storageBuffers.some((buffer) => buffer.name === "slots")) {
    throw new Error(`${plain.name}'s decorated form needs the slot records`);
  }
  for (const stage of ["vertex", "fragment"] as const) {
    const count = storageBuffers.filter(
      (buffer) => buffer.stages === undefined || buffer.stages.includes(stage),
    ).length;
    if (count > MAX_STORAGE_BUFFERS) {
      throw new Error(
        `${plain.name}'s decorated form's ${stage} stage would read ${String(count)} storage buffers`,
      );
    }
  }
  if (textures.length > MAX_SAMPLED_TEXTURES) {
    throw new Error(
      `${plain.name}'s decorated form would bind ${String(textures.length)} sampled textures`,
    );
  }
  return {
    ...plain,
    name: `${plain.name}-decorated`,
    vertexWgsl,
    fragmentWgsl,
    uniforms,
    samplers,
    textures,
    storageBuffers,
  };
}

/** One material of a body's table: a form and its palette entry. */
export interface DecorationMaterialKey {
  readonly classCode: number;
  readonly entry: number;
}

/**
 * A body's materials' table (the module's remarks): each material its patches' palettes name, in
 * the order first seen, at most {@link DECORATION_MATERIALS}; a material past them draws no
 * decoration (a lean, 2026-11-26), as a material past the sets' 16 layers draws none of its own set.
 */
export class DecorationMaterials {
  readonly #index = new Map<number, number>();
  readonly #keys: DecorationMaterialKey[] = [];

  /** The materials in their table's order. */
  get keys(): ReadonlyArray<DecorationMaterialKey> {
    return this.#keys;
  }

  /**
   * The index of a form's (`classCode`) entry in the table, given it at once where new and there
   * is room; {@link NO_DECORATION_MATERIAL} for `Seabed`, which no decoration draws, and past the
   * table's room.
   */
  indexOf(classCode: number, entry: number): number {
    if (classCode === SEABED_CLASS_CODE) {
      return NO_DECORATION_MATERIAL;
    }
    const key = classCode * 256 + entry;
    const held = this.#index.get(key);
    if (held !== undefined) {
      return held;
    }
    if (this.#keys.length >= DECORATION_MATERIALS) {
      return NO_DECORATION_MATERIAL;
    }
    const index = this.#keys.length;
    this.#index.set(key, index);
    this.#keys.push({ classCode, entry });
    return index;
  }

  /**
   * The table's index of each of a bake's eight palette slots (`TerrainLayers.palette`, two bytes a
   * slot, and its `photometry`): a slot with a class, a named entry and a law takes its material's,
   * as `detailMaterialsOf` names a slot's material; every other {@link NO_DECORATION_MATERIAL}.
   */
  paletteIndices(palette: Uint8Array, photometry: Float32Array): number[] {
    return Array.from({ length: palette.length / 2 }, (_, slot) => {
      const classCode = palette[2 * slot] ?? PALETTE_NONE;
      const entry = palette[2 * slot + 1] ?? PALETTE_NONE;
      const law = photometry[PHOTOMETRY_STRIDE * slot + 3] ?? 0;
      return classCode === PALETTE_NONE || entry === PALETTE_NONE || !(law > 0)
        ? NO_DECORATION_MATERIAL
        : this.indexOf(classCode, entry);
    });
  }
}

/** The `p` and `q` of a ripple's direction from −8 to 8, stored as 0 to 16 in five bits. */
const RIPPLE_COMPONENT_BIAS = 8;

/** The largest `n` a slot's words carry, in eight bits. */
const RIPPLE_N_MAX = 255;

/**
 * A slot record's two pad words for decoration (`terrainDecoration.wgsl`'s
 * `decoration_material_index` and `decoration_ripple_words`): palette slots 0 to 5's material
 * indices in the first's bits 0 to 29 and 6 and 7's in the second's bits 0 to 9, five bits each, then
 * in the second's bits 10 to 14 and 15 to 19 the ripple's p + 8 and q + 8 and in bits 20 to 27 its
 * n, all 0 for no ripple (one whose n passes 255 among them).
 *
 * @param indices - Eight indices, each below 32 ({@link DecorationMaterials.paletteIndices}).
 */
export function decorationSlotWords(
  indices: ArrayLike<number>,
  ripple: RippleDirection | null,
): readonly [number, number] {
  const index = (k: number): number => (indices[k] ?? NO_DECORATION_MATERIAL) & 31;
  let first = 0;
  for (let k = 0; k < 6; k += 1) {
    first |= index(k) << (5 * k);
  }
  let second = index(6) | (index(7) << 5);
  if (
    ripple !== null &&
    ripple.n > 0 &&
    ripple.n <= RIPPLE_N_MAX &&
    Math.abs(ripple.p) <= RIPPLE_COMPONENT_BIAS &&
    Math.abs(ripple.q) <= RIPPLE_COMPONENT_BIAS
  ) {
    second |=
      ((ripple.p + RIPPLE_COMPONENT_BIAS) << 10) |
      ((ripple.q + RIPPLE_COMPONENT_BIAS) << 15) |
      (ripple.n << 20);
  }
  return [first >>> 0, second >>> 0];
}

/** One entry of a body's table as drawn: its material, its layer where drawn, and its hue axis. */
export interface DrawnDecorationMaterial {
  readonly classCode: number;
  /** Its detail set's layer, or `null` where none is drawn yet. */
  readonly layer: number | null;
  /** Its layer's hue axis: the relative change of B, V and R per unit of the hue channel. */
  readonly hueAxisBvr: readonly [number, number, number];
}

/**
 * The materials' table's `mat4x4f`s (`decorationMaterials0` to `7`), each of four entries, entry k
 * column k mod 4 of matrix ⌊k ÷ 4⌋: xyz its hue axis per display channel, r, g and b being R, V and B
 * (R07's `modelledPhotometry`), w its class code plus 16 times its layer plus 1, 0 where no layer
 * is drawn, each an `f32`'s whole number; an entry past `materials` zeros.
 */
export function packDecorationMaterials(
  materials: ReadonlyArray<DrawnDecorationMaterial>,
  into: ReadonlyArray<Float32Array>,
): void {
  for (let m = 0; m < MATERIAL_MATRICES; m += 1) {
    const matrix = into[m];
    if (matrix === undefined) {
      throw new Error(`the materials' table has no matrix ${String(m)}`);
    }
    matrix.fill(0);
    for (let c = 0; c < 4; c += 1) {
      const material = materials[4 * m + c];
      if (material === undefined) {
        continue;
      }
      const [b, v, r] = material.hueAxisBvr;
      matrix.set(
        [r, v, b, material.classCode + 16 * (material.layer === null ? 0 : material.layer + 1)],
        4 * c,
      );
    }
  }
}

/** The salt the detail projection's offsets are drawn from the body's seed with. */
const OFFSET_SALT = 0x6f66_6673;

/**
 * The detail projection's offsets, whole cells along x and y of its first and second scales
 * (`DetailProjection.offsets`), drawn from the body's decoration seed: the body's, never a patch's,
 * so that no patch's edge cuts the detail (R11.T2.a's records); 24 bits each, exact in the `f32`s
 * a draw's uniforms hold.
 */
export function decorationOffsets(seed: number): readonly [number, number, number, number] {
  const at = (k: number): number =>
    lowbias32((seed ^ lowbias32((OFFSET_SALT + k) >>> 0)) >>> 0) >>> 8;
  return [at(0), at(1), at(2), at(3)];
}

/**
 * The distance, m, past which a body's decoration draws nothing: where its lattice's largest cell
 * at its decoration level spans a pixel, the coarsest octave's fade there 0
 * (`decoration_fade`), every texel's cell being as wide or narrower.
 */
export function decorationReachM(radiusM: number, level: number, pxPerRad: number): number {
  return largestCellM(radiusM, level) * pxPerRad;
}

/** a × b. */
function cross(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
): [number, number, number] {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** a · b. */
function dot(a: readonly [number, number, number], b: readonly [number, number, number]): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

/** `v` at unit length, or `null` where it has none. */
function unit(v: readonly [number, number, number]): [number, number, number] | null {
  const length = Math.hypot(v[0], v[1], v[2]);
  return length > 0 && Number.isFinite(length)
    ? [v[0] / length, v[1] / length, v[2] / length]
    : null;
}

/** `axis` turned into the plane of unit `n`, unit length, or `null`. */
function inPlane(
  axis: readonly [number, number, number],
  n: readonly [number, number, number],
): [number, number, number] | null {
  const along = dot(axis, n);
  return unit([axis[0] - along * n[0], axis[1] - along * n[1], axis[2] - along * n[2]]);
}

/** What a patch's ripples are made from. */
export interface PatchRippleInput {
  readonly key: PatchKey;
  /**
   * The twelve monthly 10 m winds of the field's cell at its centre in the ocean map's codes
   * (`TerrainLayers.winds`), or none.
   */
  readonly winds: Uint8Array | undefined;
  /** The speed codes' speeds, m/s (`DecorationBodyAnswer.windSpeedsMps`), or `null` before they come. */
  readonly windSpeedsMps: Float64Array | null;
  /** The months the winds are blended between at the scene's time, or `null` where none is known. */
  readonly blend: MonthBlend | null;
  /** Whether the body is airless, below `AIRLESS_PRESSURE_PA`: its ground takes no ripples. */
  readonly airless: boolean;
  /** The body's equatorial radius, m. */
  readonly radiusM: number;
  /** The body's `decorationLevel`. */
  readonly level: number;
}

/**
 * A patch's ripples (plan R11, R11.T2.b; `rippleOf`): its centre's 10 m wind blended between the
 * months (`blendedWindAt`, the ocean's own blend), towards which the air moves, east and north at
 * the centre turned onto the face grid's axes there, at a wavelength of `RIPPLE_WAVELENGTH_M` in the
 * ripples' lattice's cells at the centre; none on an airless body, in a calm, with no winds, speeds
 * or blend, or at a pole, where east has no direction.
 */
export function patchRipple(input: PatchRippleInput): RippleDirection | null {
  const { winds, windSpeedsMps, blend, key } = input;
  if (input.airless || winds === undefined || windSpeedsMps === null || blend === null) {
    return null;
  }
  const wind = blendedWindAt({ winds, windSpeedsMps }, 0, blend);
  if (!(wind.speedMps > 0)) {
    return null;
  }
  const cells = 2 ** key.level;
  const s0 = (key.i + 0.5) / cells;
  const t0 = (key.j + 0.5) / cells;
  const origin = faceUvToXyz(key.face, 0, 0);
  const e1 = faceUvToXyz(key.face, 1, 0).map((x, k) => x - (origin[k] ?? 0));
  const e2 = faceUvToXyz(key.face, 0, 1).map((x, k) => x - (origin[k] ?? 0));
  const up = unit(faceUvToXyz(key.face, stToUv(s0), stToUv(t0)));
  if (up === null) {
    return null;
  }
  const east = unit(cross([0, 0, 1], up));
  const alongS = inPlane([e1[0] ?? 0, e1[1] ?? 0, e1[2] ?? 0], up);
  const alongT = inPlane([e2[0] ?? 0, e2[1] ?? 0, e2[2] ?? 0], up);
  if (east === null || alongS === null || alongT === null) {
    return null;
  }
  const north = cross(up, east);
  const w: [number, number, number] = [
    wind.eastMps * east[0] + wind.northMps * north[0],
    wind.eastMps * east[1] + wind.northMps * north[1],
    wind.eastMps * east[2] + wind.northMps * north[2],
  ];
  const [cx, cy] = latticeCellM(s0, t0, input.radiusM, input.level + RIPPLE_LEVEL_OFFSET);
  return rippleOf(dot(w, alongS), dot(w, alongT), RIPPLE_WAVELENGTH_M / Math.sqrt(cx * cy));
}

/** The names of a decorated form's `Draw` fields ({@link DECORATION_UNIFORMS}). */
type DecorationUniformName =
  | "decorationBody"
  | "decorationScars"
  | "decorationView"
  | "decorationOffsets"
  | `decorationMaterials${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;

/**
 * A decorated form's `Draw` fields as a draw's uniforms hold them ({@link DECORATION_UNIFORMS}),
 * every one `f32`s, its unsigned members' whole numbers below 2²⁴, which the engine packs exact.
 */
export type DecorationUniformArrays = Readonly<Record<DecorationUniformName, Float32Array>>;

/** A view's {@link DecorationUniformArrays}, zeros: a form given them draws no decoration. */
export function decorationUniformArrays(): DecorationUniformArrays {
  return {
    decorationBody: new Float32Array(4),
    decorationScars: new Float32Array(4),
    decorationView: new Float32Array(4),
    decorationOffsets: new Float32Array(4),
    decorationMaterials0: new Float32Array(16),
    decorationMaterials1: new Float32Array(16),
    decorationMaterials2: new Float32Array(16),
    decorationMaterials3: new Float32Array(16),
    decorationMaterials4: new Float32Array(16),
    decorationMaterials5: new Float32Array(16),
    decorationMaterials6: new Float32Array(16),
    decorationMaterials7: new Float32Array(16),
  };
}

/** The table's matrices of `arrays`, in order. */
function materialMatrices(arrays: DecorationUniformArrays): ReadonlyArray<Float32Array> {
  return [
    arrays.decorationMaterials0,
    arrays.decorationMaterials1,
    arrays.decorationMaterials2,
    arrays.decorationMaterials3,
    arrays.decorationMaterials4,
    arrays.decorationMaterials5,
    arrays.decorationMaterials6,
    arrays.decorationMaterials7,
  ];
}

/** A body's conditions its decoration reads, beside its figure and seed (the field header's). */
export interface DecorationConditions {
  /** Its surface pressure, Pa: below `AIRLESS_PRESSURE_PA` its ground takes no ripples. */
  readonly surfacePressurePa: number;
  /** The months of its year, 1 or 12, which its winds are blended over (`monthBlend`). */
  readonly months: number;
  /** Its seasonal orbit's eccentricity. */
  readonly seasonEccentricity: number;
}

/** What the workers answer of a body for its decoration, once ({@link TerrainDecoration.setBody}). */
export interface DecorationBodyInputs {
  /** Each scar octave's share of saturation, coarsest first (`scarShares`). */
  readonly scarShares: readonly [number, number, number, number];
  /** The winds' speed codes' speeds, m/s, 256 (`DecorationBodyAnswer.windSpeedsMps`). */
  readonly windSpeedsMps: Float64Array;
}

/** A slot's decoration as last written, to write again where its ripples change. */
interface SlotDecoration {
  readonly key: PatchKey;
  readonly indices: ReadonlyArray<number>;
  readonly winds: Uint8Array | undefined;
  words: readonly [number, number];
}

/**
 * A lit pass's decoration of one body (the module's remarks): its materials' table, each slot's pad
 * words, and its row; owned by the pass, which writes what it gives.
 *
 * @remarks
 * Until the workers answer the body ({@link TerrainDecoration.setBody}) it draws no scars and no
 * ripples, and until the scene's season is set ({@link TerrainDecoration.setSeason}) no ripples:
 * its lattice's octaves and its detail sets draw from the first frame. Its ripples are made again
 * where the blend's months change or its weight moves by {@link OCEAN_WIND_WEIGHT_STEP}, as the
 * ocean's winds are, and each slot's words written again where they change.
 */
export class TerrainDecoration {
  readonly #seed: number;
  readonly #level: number;
  readonly #radiusM: number;
  readonly #conditions: DecorationConditions;
  readonly #offsets: readonly [number, number, number, number];
  readonly #materials = new DecorationMaterials();
  readonly #slots = new Map<number, SlotDecoration>();
  #scarShares: readonly [number, number, number, number] = [0, 0, 0, 0];
  #windSpeedsMps: Float64Array | null = null;
  #blend: MonthBlend | null = null;
  /** Whether the ripples changed since the slots' words were last written. */
  #ripplesMoved = false;

  /**
   * @param seed - The body's decoration seed (`decorationSeed`).
   * @param level - Its `decorationLevel`.
   * @param radiusM - Its equatorial radius, m.
   */
  constructor(seed: number, level: number, radiusM: number, conditions: DecorationConditions) {
    this.#seed = seed >>> 0;
    this.#level = level;
    this.#radiusM = radiusM;
    this.#conditions = conditions;
    this.#offsets = decorationOffsets(seed);
  }

  /** The body's materials' table. */
  get materials(): DecorationMaterials {
    return this.#materials;
  }

  /** Its scar shares, coarsest first; zeros until the workers answer. */
  get scarShares(): readonly [number, number, number, number] {
    return this.#scarShares;
  }

  /** The distance, m, past which it draws nothing in a view of `pxPerRad` ({@link decorationReachM}). */
  reachM(pxPerRad: number): number {
    return decorationReachM(this.#radiusM, this.#level, pxPerRad);
  }

  /** Takes the workers' answer of the body: its scar shares and the winds' speeds. */
  setBody(inputs: DecorationBodyInputs): void {
    this.#scarShares = inputs.scarShares;
    this.#windSpeedsMps = inputs.windSpeedsMps;
    this.#ripplesMoved = true;
  }

  /**
   * Sets the scene's season, the seasonal orbit's mean anomaly (rad): the ripples are made again
   * where the months blended change or the weight moves by {@link OCEAN_WIND_WEIGHT_STEP}; a
   * year it cannot blend draws none.
   */
  setSeason(meanAnomalyRad: number): void {
    const blend = monthBlend(
      this.#conditions.months,
      this.#conditions.seasonEccentricity,
      meanAnomalyRad,
    );
    const held = this.#blend;
    if (
      (blend === null) !== (held === null) ||
      (blend !== null &&
        held !== null &&
        (blend.from !== held.from ||
          blend.to !== held.to ||
          Math.abs(blend.weight - held.weight) >= OCEAN_WIND_WEIGHT_STEP))
    ) {
      this.#blend = blend;
      this.#ripplesMoved = true;
    }
  }

  /** The ripples of a patch of `key` whose bake carries `winds`, at the season held. */
  #rippleOf(key: PatchKey, winds: Uint8Array | undefined): RippleDirection | null {
    return patchRipple({
      key,
      winds,
      windSpeedsMps: this.#windSpeedsMps,
      blend: this.#blend,
      airless: this.#conditions.surfacePressurePa < AIRLESS_PRESSURE_PA,
      radiusM: this.#radiusM,
      level: this.#level,
    });
  }

  /**
   * The pad words of slot `slot` for a bake of `key` whose layers name `palette` and `photometry`
   * and carry `winds` ({@link decorationSlotWords}), its materials entered into the table; held,
   * to be written again where its ripples change.
   */
  slotWords(
    slot: number,
    key: PatchKey,
    palette: Uint8Array,
    photometry: Float32Array,
    winds: Uint8Array | undefined,
  ): readonly [number, number] {
    const indices = this.#materials.paletteIndices(palette, photometry);
    const words = decorationSlotWords(indices, this.#rippleOf(key, winds));
    this.#slots.set(slot, { key, indices, winds, words });
    return words;
  }

  /** Forgets slot `slot`, freed or made again, whose words are no more written. */
  forget(slot: number): void {
    this.#slots.delete(slot);
  }

  /** Forgets every slot: a device made again, whose slots are written anew. */
  forgetAll(): void {
    this.#slots.clear();
  }

  /**
   * Gives `write` each held slot whose words changed with its ripples since they were last given;
   * nothing where the ripples did not move.
   */
  refresh(write: (slot: number, words: readonly [number, number]) => void): void {
    if (!this.#ripplesMoved) {
      return;
    }
    this.#ripplesMoved = false;
    for (const [slot, held] of this.#slots) {
      const words = decorationSlotWords(held.indices, this.#rippleOf(held.key, held.winds));
      if (words[0] !== held.words[0] || words[1] !== held.words[1]) {
        held.words = words;
        write(slot, words);
      }
    }
  }

  /**
   * Packs its row into a view's `arrays` for a frame of `pxPerRad` that may draw decoration where
   * `allowed` (the frame-rate floor's step: `decorationAllowed`), each table entry's layer and hue
   * axis by `layerOf` (`DetailSetBake.layerOf`), `null` where none is drawn.
   */
  pack(
    arrays: DecorationUniformArrays,
    pxPerRad: number,
    allowed: boolean,
    layerOf: (
      classCode: number,
      entry: number,
    ) => { readonly layer: number; readonly hueAxis: readonly [number, number, number] } | null,
  ): void {
    // The seed's halves, each exact in an `f32`, joined again by the hook.
    arrays.decorationBody.set([
      this.#seed & 0xffff,
      this.#seed >>> 16,
      this.#level,
      allowed ? 1 : 0,
    ]);
    arrays.decorationScars.set(this.#scarShares);
    arrays.decorationView.set([pxPerRad, this.#radiusM, 0, 0]);
    arrays.decorationOffsets.set(this.#offsets);
    packDecorationMaterials(
      this.#materials.keys.map(({ classCode, entry }): DrawnDecorationMaterial => {
        const drawn = layerOf(classCode, entry);
        return drawn === null
          ? { classCode, layer: null, hueAxisBvr: [0, 0, 0] }
          : { classCode, layer: drawn.layer, hueAxisBvr: drawn.hueAxis };
      }),
      materialMatrices(arrays),
    );
  }
}

/** One class set of a texel, as the hook reads it (`terrainLit.wgsl`'s `ClassSets`). */
export interface DecorationSetInput {
  /** Its weight among the texel's sets. */
  readonly weight: number;
  /** Its slot record's pad words ({@link decorationSlotWords}). */
  readonly words: readonly [number, number];
  /** Its laws' shares, law 0 first, then palette slots 0 to 7. */
  readonly shares: ArrayLike<number>;
}

/** What the decorated hook takes of one texel and its body, as `terrainDecoration.wgsl` reads it. */
export interface TerrainTexelInput {
  /** The body's decoration seed and level, and its scar shares. */
  readonly seed: number;
  readonly level: number;
  readonly scarShares: ReadonlyArray<number>;
  /** The body's equatorial radius, m. */
  readonly radiusM: number;
  /** The view's pixels per radian. */
  readonly pxPerRad: number;
  /** Whether the frame may draw decoration. */
  readonly allowed: boolean;
  /** The detail projection's offsets ({@link decorationOffsets}). */
  readonly offsets: readonly [number, number, number, number];
  /** The texel's own slot's patch key, its place in it and its face coordinates (s, t). */
  readonly key: PatchKey;
  readonly u: number;
  readonly v: number;
  readonly s: number;
  readonly t: number;
  /** Its own slot's pad words, which carry its ripples. */
  readonly ownWords: readonly [number, number];
  /** Its distance from the camera, m, and its height above the datum, m. */
  readonly distanceM: number;
  readonly heightM: number;
  /** Its shading normal and its datum's normal, body-fixed, unit length. */
  readonly normal: readonly [number, number, number];
  readonly datum: readonly [number, number, number];
  readonly sets: ReadonlyArray<DecorationSetInput>;
  /** The body's materials' table as drawn. */
  readonly materials: ReadonlyArray<DrawnDecorationMaterial>;
  /** Each drawn layer's set, sampled at tile coordinates. */
  readonly sample: (layer: number) => DetailSample;
}

/** The decorated hook's answer: a factor per display channel on the albedo, and the normal. */
export interface TerrainTexelDecoration {
  readonly albedo: readonly [number, number, number];
  readonly normal: readonly [number, number, number];
}

/** The ripples of a slot's pad words: p, q and n, n 0 for none (`decoration_ripple_words`). */
export function rippleOfWords(words: readonly [number, number]): RippleDirection | null {
  const w = words[1] >>> 10;
  const n = (w >>> 10) & 255;
  return n === 0 ? null : { p: (w & 31) - 8, q: ((w >>> 5) & 31) - 8, n };
}

/** Palette slot k's material index in a slot's pad words (`decoration_material_index`). */
export function materialIndexOfWords(words: readonly [number, number], k: number): number {
  return k < 6 ? (words[0] >>> (5 * k)) & 31 : (words[1] >>> (5 * (k - 6))) & 31;
}

/**
 * The decorated hook's reference (`terrainDecoration.wgsl`'s `terrain_decoration`): the lattice's
 * decoration of the texel by its sets' materials' mix (`decorateTexel`), the drawn layers' detail
 * by the triplanar projection (`detailProjected`), both by each set's weight and share, the albedo
 * factor and the normal perturbed by the summed slope; the texel's own past the reach or where the
 * frame may draw none.
 */
export function decorateTerrainTexel(input: TerrainTexelInput): TerrainTexelDecoration {
  const undecorated: TerrainTexelDecoration = { albedo: [1, 1, 1], normal: input.normal };
  const cellM = latticeCellM(input.s, input.t, input.radiusM, input.level);
  const meanCell = Math.sqrt(cellM[0] * cellM[1]);
  const reach = octaveFade(meanCell, input.distanceM, input.pxPerRad);
  if (!input.allowed || !(reach > 0)) {
    return undecorated;
  }
  const origin = faceUvToXyz(input.key.face, 0, 0);
  const axisU = faceUvToXyz(input.key.face, 1, 0).map((x, k) => x - (origin[k] ?? 0));
  const axisV = faceUvToXyz(input.key.face, 0, 1).map((x, k) => x - (origin[k] ?? 0));
  const u3: [number, number, number] = [axisU[0] ?? 0, axisU[1] ?? 0, axisU[2] ?? 0];
  const v3: [number, number, number] = [axisV[0] ?? 0, axisV[1] ?? 0, axisV[2] ?? 0];
  const { normal, datum } = input;
  const along = [
    dot(normal, inPlane(u3, datum) ?? [0, 0, 0]),
    dot(normal, inPlane(v3, datum) ?? [0, 0, 0]),
    dot(normal, datum),
  ] as const;
  const place = latticePlace(input.key, input.u, input.v, input.level);
  const projection: DetailProjection = {
    period: 1,
    offsets: input.offsets,
    heightCells: input.heightM / meanCell,
  };
  let roughness = 0;
  let albedoMix = 0;
  let ripples = 0;
  let scars = 0;
  let slopeX = 0;
  let slopeY = 0;
  const detailAlbedo = [0, 0, 0];
  for (const set of input.sets) {
    for (let k = 0; k < 8; k += 1) {
      const share = set.weight * (set.shares[k + 1] ?? 0);
      if (!(share > 0)) {
        continue;
      }
      const index = materialIndexOfWords(set.words, k);
      const material = index === NO_DECORATION_MATERIAL ? undefined : input.materials[index];
      const classMix =
        material === undefined
          ? null
          : (DECORATION_CLASSES[material.classCode] ?? NO_DECORATION_MIX);
      if (material === undefined || classMix === null) {
        continue;
      }
      roughness += share * classMix.roughness;
      albedoMix += share * classMix.albedo;
      ripples += share * classMix.ripples;
      scars += share * classMix.scars;
      if (material.layer !== null) {
        const [b, v, r] = material.hueAxisBvr;
        const deviation = detailProjected(
          input.sample(material.layer),
          place,
          projection,
          triplanarWeights(along),
        );
        slopeX += share * deviation[0];
        slopeY += share * deviation[1];
        const hue = [r, v, b];
        for (let c = 0; c < 3; c += 1) {
          detailAlbedo[c] =
            (detailAlbedo[c] ?? 0) + share * (deviation[2] + deviation[3] * (hue[c] ?? 0));
        }
      }
    }
  }
  const texel = decorateTexel({
    seed: input.seed,
    level: input.level,
    key: input.key,
    u: input.u,
    v: input.v,
    cellM,
    distanceM: input.distanceM,
    pxPerRad: input.pxPerRad,
    mix: { roughness, albedo: albedoMix, ripples, scars },
    ripple: rippleOfWords(input.ownWords),
    scarShares: input.scarShares,
  });
  const slope: readonly [number, number] = [
    texel.slope[0] + reach * slopeX,
    texel.slope[1] + reach * slopeY,
  ];
  const albedo = [0, 1, 2].map((c) =>
    Math.max(texel.albedo * (1 + reach * (detailAlbedo[c] ?? 0)), 0),
  );
  return {
    albedo: [albedo[0] ?? 0, albedo[1] ?? 0, albedo[2] ?? 0],
    normal: perturbNormal(
      normal,
      inPlane(u3, normal) ?? [0, 0, 0],
      inPlane(v3, normal) ?? [0, 0, 0],
      slope,
    ),
  };
}
