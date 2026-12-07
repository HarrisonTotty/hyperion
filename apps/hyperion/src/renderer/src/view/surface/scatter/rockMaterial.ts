/**
 * The authoritative rocks' materials (plan R11, T4.b; plan R14, R14.T5.c): their lit draw on the
 * cluster path (`rock.wgsl`), lit as the terrain under each rock is, and their wireframe draw
 * (`rockWire.wgsl`), depth-writing geometry stroked at its silhouette; both over `rockPage.wgsl`'s
 * decode of the rocks' pages.
 *
 * @remarks
 * - **The lit draw** composes the lit terrain's source (`terrainMaterial.ts`' plain form, its
 *   `Draw` with `clusterBase` after the cascades' fields), its vertex and fragment stages made
 *   functions, then the rocks' decode and their own stages. It binds what the lit terrain's
 *   fragment stage binds, the slots' records and the survey mask beside them (the class sets and
 *   the horizon read them), and the rocks' four buffers past the terrain's
 *   ({@link ROCK_BINDINGS}): six storage buffers in the vertex stage and five in the fragment
 *   stage against WebGPU's eight; its textures are the lit terrain's.
 * - **The wireframe's draw** composes `frame.wgsl`, the decode and its own stages, its `Draw` the
 *   wireframe ground's with `clusterBase` after it, so that a draw takes the ground's uniforms.
 * - Both draw with the mesh shape's template (`clusters/templates.ts`' `meshClusterMesh`), cull
 *   back faces and write depth.
 * - **The casters** (plan R14, R14.T6.c; `rockCaster.wgsl`): the rocks into the high setting's
 *   shadow cascades, depth alone into a `depth-only` target, placed as the lit draw places them,
 *   with the terrain's casters' states but the bias: culling off, {@link ROCK_CASTER_DEPTH_BIAS}
 *   away from the light and the device's `unclippedDepth`. Its `Draw` is the cluster casters' body rotation with
 *   `clusterBase` after it, so that a draw takes the terrain casters' uniforms; its storage is the
 *   vertex stage's lists, pages and instances alone.
 * - **By the visibility buffer** (plan R14, R14.T5.e; Design note 9): the ID raster
 *   (`rockId.wgsl`), the lit draw's vertex function and an ID a pixel into `r32uint`, its `Draw`
 *   the lit draw's with `visibleFirst` after `clusterBase`; and the resolve (`rockResolve.wgsl`), a
 *   full-screen draw shading each of the rocks' pixels once by the lit draw's fragment function,
 *   its lights the view's resolve frame's rows, as terrain's resolve reads them. The resolve's
 *   fragment stage binds the lit fragment's four buffers but the lights and the rocks' four, eight
 *   against WebGPU's eight, and the lit textures with the IDs and the resolve frame.
 */

import { VISIBILITY_IDS_TEXTURE } from "../../clusters/resolve";
import resolveBarycentricsWgsl from "../../clusters/resolveBarycentrics.wgsl?raw";
import { VISIBLE_FIRST_UNIFORM } from "../../clusters/visibility";
import type { StorageBufferSpec, UniformSpec, WgslMaterialSpec } from "../../engine/types";
import frameWgsl from "../../shaders/frame.wgsl?raw";
import { CASCADE_SIZE_PX, type CascadeDepthBias } from "../../terrain/shadows/cascades";
import {
  RESOLVE_FRAME_TEXTURE,
  TERRAIN_LIT_BINDINGS,
  terrainLitMaterialSpec,
  withClusterBase,
  withLitStagesAsFunctions,
} from "../../terrain/terrainMaterial";
import {
  type DecorationMaterialKey,
  decoratedMaterialSpec,
  type DrawnDecorationMaterial,
  packDecorationMaterials,
  TERRAIN_DECORATION_WGSL,
} from "../decoration/terrainDecoration";
import { BEDROCK_CLASS_CODE } from "../decoration/detailTextureBake";
import rockWgsl from "./rock.wgsl?raw";
import rockBedrockWgsl from "./rockBedrock.wgsl?raw";
import rockCasterWgsl from "./rockCaster.wgsl?raw";
import rockForwardWgsl from "./rockForward.wgsl?raw";
import rockIdWgsl from "./rockId.wgsl?raw";
import rockPageWgsl from "./rockPage.wgsl?raw";
import rockResolveWgsl from "./rockResolve.wgsl?raw";
import rockWireWgsl from "./rockWire.wgsl?raw";

/** The rocks' `@group(2)` bindings past the terrain's (`rockPage.wgsl`). */
export const ROCK_BINDINGS = {
  /** The bucket lists of the rocks' cull, at the terrain's own binding. */
  clusterLists: TERRAIN_LIT_BINDINGS.clusterLists,
  /**
   * The rocks' page pool's pages, word by word (`clusters/pages.ts`' `pages`), each cluster's
   * template read from its page's own records.
   */
  rockPages: 25,
  /** The view's rock instances (`rockDraw.ts`' ROCK_INSTANCE_BYTES). */
  rockInstances: 27,
  /** The view's rock records (`rockPages.ts`' ROCK_RECORD_WORDS). */
  rockRecords: 28,
  /** The resolve's view of the IDs and its resolve frame (`rockResolve.wgsl`). */
  visibilityIds: 29,
  resolveFrame: 30,
} as const;

/** The rocks' own storage, read by the vertex stage. */
const ROCK_STORAGE: ReadonlyArray<StorageBufferSpec> = [
  { name: "clusterLists", binding: ROCK_BINDINGS.clusterLists, stages: ["vertex"] },
  { name: "rockPages", binding: ROCK_BINDINGS.rockPages, stages: ["vertex"] },
  { name: "rockInstances", binding: ROCK_BINDINGS.rockInstances, stages: ["vertex"] },
  { name: "rockRecords", binding: ROCK_BINDINGS.rockRecords, stages: ["vertex"] },
];

/** The lit draw's material name, its `MaterialSet` key. */
export const ROCK_LIT_MATERIAL = "rock-lit";

/** The wireframe's draw's material name. */
export const ROCK_WIRE_MATERIAL = "rock-wire";

/** The ID raster's material name (plan R14, R14.T5.e). */
export const ROCK_ID_MATERIAL = "rock-id";

/** The resolve's material name (plan R14, R14.T5.e). */
export const ROCK_RESOLVE_MATERIAL = "rock-resolve";

/** The casters' material name (plan R14, R14.T6.c). */
export const ROCK_CASTER_MATERIAL = "rock-caster";

/** The self-shadow probe's material name (plan R11, R11.T4.b; the smoke's casters part alone). */
export const ROCK_PROBE_MATERIAL = "rock-probe";

/** The probe's mark in alpha, which no meter class takes, so that its texels are the rocks'. */
export const ROCK_PROBE_MARK = 1024;

/**
 * The probe's mark of a rock texel whose outward normal points below the datum's horizon, the
 * lower half a rock raised clear of the ground shows (exact in `rgba16float`).
 */
export const ROCK_PROBE_LOWER_MARK = 1025;

/**
 * The rocks' casters' depth bias into the cascades (plan R11, R11.T4.b; research-leans-61's ruling):
 * the terrain's constant, one unit, at twice its slope scale, which the cascades' filter's reach of
 * two texels needs (by the ruling's model of `cascadeShadow.wgsl`'s four taps, c′ ≥ 0.88 at any
 * facet angle against 0.59 at a slope scale of 1), clamped at about a texel's depth, so that a
 * caster facet grazing the light does not detach the rocks' shadows from them (lean, 2026-12-04;
 * the clamp lowers the model's least c′ to 0.86, 60° to 80° from the sun).
 *
 * @remarks
 * One constant unit is 2⁻²⁴ to 2⁻²³ of the caster's distance from the far plane
 * (`CASCADE_DEPTH_BIAS`' remarks). With `depth-clip-control` a cascade's sphere of radius r spans
 * a depth of 2r and has a texel of 2r ÷ {@link CASCADE_SIZE_PX}, so a texel is 8,192 units in the
 * sphere's near half and 16,384 or more beyond its centre, doubling with each halving of the
 * distance to the far plane, and the clamp, 1 ÷ {@link CASCADE_SIZE_PX} of the map's [0, 1], is a
 * texel's depth; without it the depth is 2r plus the caster reach, and the clamp
 * (2r + reach) ÷ 2r texels, which binds nearly nowhere. A clamp is the rasterizer's limit for a
 * polygon seen at a sharp angle (Microsoft, "Depth Bias", Direct3D 11).
 *
 * The rocks' acne was not the bias's: their receivers' geometric normal was turned to the datum's
 * side, a heightfield's, which turned every facet below the datum's horizon inward and its
 * receiver offset into the rock (`rockForward.wgsl`). On the outward side, the smoke's casters
 * part (SwiftShader, 2026-12-04) halves none of the rocks' 224 sun-facing texels at { 1, 1 }, at
 * { 1, 2 } or at this bias; their shadows darken 78, 50 and 85 of the ground's texels, and 11 at the
 * four to eight texels of { 2²⁷ ÷ {@link CASCADE_SIZE_PX}, 2 } the rocks took before. A slope term
 * vanishes on a facet facing the sun, while a constant applies at every angle, so one large enough
 * to matter detaches every shadow (Isidoro 2006, GDC, slides 32–35; Microsoft, "Common Techniques
 * to Improve Shadow Depth Maps").
 */
export const ROCK_CASTER_DEPTH_BIAS: CascadeDepthBias = {
  constant: 1,
  slopeScale: 2,
  clamp: 1 / CASCADE_SIZE_PX,
};

/** The rocks' table's entries, as `mat4x4f`s of four, the body's table's (`decorationMaterials0` to `7`). */
const ROCK_BEDROCK_MATRICES = 8;

/** The name of the rocks' table's `mat4x4f` `k`. */
type RockBedrockUniformName = `rockBedrock${0 | 1 | 2 | 3 | 4 | 5 | 6 | 7}`;

/**
 * The `Draw` fields a rock's high form adds after the decoration's (`rockBedrock.wgsl` reads them):
 * the rocks' table, entry k the `Bedrock` layer of the body's table's entry k's palette entry
 * ({@link packRockBedrock}).
 */
export const ROCK_BEDROCK_UNIFORMS: ReadonlyArray<UniformSpec> = Array.from(
  { length: ROCK_BEDROCK_MATRICES },
  (_, k): UniformSpec => ({ name: `rockBedrock${String(k)}`, type: "mat4x4f" }),
);

/** A rock's high form's own `Draw` fields as a draw's uniforms hold them ({@link ROCK_BEDROCK_UNIFORMS}). */
export type RockBedrockUniformArrays = Readonly<Record<RockBedrockUniformName, Float32Array>>;

/** The rocks' table, zeros: a high form given it draws no Bedrock set. */
export function rockBedrockUniformArrays(): RockBedrockUniformArrays {
  return {
    rockBedrock0: new Float32Array(16),
    rockBedrock1: new Float32Array(16),
    rockBedrock2: new Float32Array(16),
    rockBedrock3: new Float32Array(16),
    rockBedrock4: new Float32Array(16),
    rockBedrock5: new Float32Array(16),
    rockBedrock6: new Float32Array(16),
    rockBedrock7: new Float32Array(16),
  };
}

/**
 * Packs the rocks' table into `arrays` (plan R11, R11.T4.b; Design note 21): for each entry of the
 * body's materials' table, `materials` in its order (`DecorationMaterials.keys`), the `Bedrock`
 * form of its palette entry, its layer and hue axis by `layerOf` (`DetailSetBake.layerOf`), `null`
 * where none is drawn yet; laid out as `packDecorationMaterials` lays the body's table.
 */
export function packRockBedrock(
  arrays: RockBedrockUniformArrays,
  materials: ReadonlyArray<DecorationMaterialKey>,
  layerOf: (
    classCode: number,
    entry: number,
  ) => { readonly layer: number; readonly hueAxis: readonly [number, number, number] } | null,
): void {
  packDecorationMaterials(
    materials.map(({ entry }): DrawnDecorationMaterial => {
      const drawn = layerOf(BEDROCK_CLASS_CODE, entry);
      return drawn === null
        ? { classCode: BEDROCK_CLASS_CODE, layer: null, hueAxisBvr: [0, 0, 0] }
        : { classCode: BEDROCK_CLASS_CODE, layer: drawn.layer, hueAxisBvr: drawn.hueAxis };
    }),
    [
      arrays.rockBedrock0,
      arrays.rockBedrock1,
      arrays.rockBedrock2,
      arrays.rockBedrock3,
      arrays.rockBedrock4,
      arrays.rockBedrock5,
      arrays.rockBedrock6,
      arrays.rockBedrock7,
    ],
  );
}

/** `rock.wgsl`'s plain switch, which a high form replaces by `rockBedrock.wgsl`'s. */
const PLAIN_TAKES_BEDROCK =
  "fn rock_takes_bedrock(in : RockVertexOut) -> bool {\n  return false;\n}\n";

/**
 * The terrain's decoration hook in `terrainDecoration.wgsl`, from its head to its closing brace at
 * the line's start.
 */
const TERRAIN_DECORATION_HOOK = ((): string => {
  const start = TERRAIN_DECORATION_WGSL.indexOf("fn terrain_decoration(");
  const end = TERRAIN_DECORATION_WGSL.indexOf("\n}\n", start);
  if (start < 0 || end < 0) {
    throw new Error("terrainDecoration.wgsl holds no terrain_decoration hook");
  }
  return TERRAIN_DECORATION_WGSL.slice(start, end + 3);
})();

/** The decoration's last `Draw` field, after which the rocks' table goes. */
const DECORATION_DRAW_LAST = "  decorationMaterials7 : mat4x4f,\n";

/** The rocks' table's `Draw` fields' WGSL. */
const ROCK_BEDROCK_DRAW_FIELDS = [
  "  // The rocks' table (R11.T4.b; `rockMaterial.ts`' `ROCK_BEDROCK_UNIFORMS`): entry k the Bedrock",
  "  // layer of the body's table's entry k's palette entry.",
  ...ROCK_BEDROCK_UNIFORMS.map((u) => `  ${u.name} : ${u.type},`),
].join("\n");

/**
 * `plain`, a rock's lit or resolve form, as its high form (plan R11, R11.T4.b; `rockBedrock.wgsl`):
 * decorated as a terrain form is ({@link decoratedMaterialSpec}: the body's detail sets, their
 * sampler, its row and table, the slot records to the fragment stage), its decoration hook and its
 * switch `rockBedrock.wgsl`'s, the rocks' table after the decoration's fields; named `-bedrock`.
 *
 * @throws Error as {@link decoratedMaterialSpec}, or where the form lacks the hook, the switch or
 *   the decoration's last field.
 */
function withBedrock(plain: WgslMaterialSpec): WgslMaterialSpec {
  const decorated = decoratedMaterialSpec(plain);
  const form = `${plain.name}'s high form`;
  let source = once(form, decorated.fragmentWgsl, TERRAIN_DECORATION_HOOK, rockBedrockWgsl);
  source = once(form, source, PLAIN_TAKES_BEDROCK, "");
  source = once(
    form,
    source,
    DECORATION_DRAW_LAST,
    `${DECORATION_DRAW_LAST}${ROCK_BEDROCK_DRAW_FIELDS}\n`,
  );
  const last = decorated.uniforms.findIndex((u) => u.name === "decorationMaterials7");
  return {
    ...decorated,
    name: `${plain.name}-bedrock`,
    vertexWgsl: source,
    fragmentWgsl: source,
    uniforms: [
      ...decorated.uniforms.slice(0, last + 1),
      ...ROCK_BEDROCK_UNIFORMS,
      ...decorated.uniforms.slice(last + 1),
    ],
  };
}

/** The lit `Draw`'s end, which `terrainMaterial.ts`' `withClusterBase` extends. */
const CLUSTER_BASE_END = "  clusterBase : u32,\n}";

/** The lit library under every rock draw but the wireframe's: its stages functions. */
function litLibrary(): { readonly plain: WgslMaterialSpec; readonly source: string } {
  const plain = terrainLitMaterialSpec("face-differences");
  return { plain, source: withClusterBase(withLitStagesAsFunctions(plain.fragmentWgsl)) };
}

/**
 * `source` with `from` replaced by `to`, which it holds exactly once.
 *
 * @throws Error naming the form where it does not.
 */
function once(form: string, source: string, from: string, to: string): string {
  const parts = source.split(from);
  if (parts.length !== 2) {
    throw new Error(
      `${form} needs ${JSON.stringify(from)} once, found ${String(parts.length - 1)}`,
    );
  }
  return parts.join(to);
}

/**
 * The lit draw's material (see the module's remarks); with `bedrock`, its high form, which samples
 * its ground's `Bedrock` set (plan R11, R11.T4.b; `rockBedrock.wgsl`).
 */
export function rockLitMaterialSpec(bedrock = false): WgslMaterialSpec {
  return bedrock ? withBedrock(rockLitMaterial()) : rockLitMaterial();
}

/** The lit draw's plain material. */
function rockLitMaterial(): WgslMaterialSpec {
  const { plain, source: library } = litLibrary();
  const source = library + rockPageWgsl + rockWgsl + rockForwardWgsl;
  const b = TERRAIN_LIT_BINDINGS;
  const fragment = ["fragment"] as const;
  return {
    ...plain,
    name: ROCK_LIT_MATERIAL,
    displayName: "ROCKS",
    vertexWgsl: source,
    fragmentWgsl: source,
    uniforms: [...plain.uniforms, { name: "clusterBase", type: "u32" }],
    storageBuffers: [
      { name: "slots", binding: b.slots, stages: ["vertex", "fragment"] },
      { name: "classLayers", binding: b.classLayers, stages: fragment },
      { name: "terrainLights", binding: b.terrainLights, stages: fragment },
      { name: "horizonMap", binding: b.horizonMap, stages: fragment },
      { name: "surveyMask", binding: b.surveyMask, stages: fragment },
      ...ROCK_STORAGE,
    ],
    cullMode: "back",
    depthWrite: true,
  };
}

/**
 * The rocks' self-shadow probe (plan R11, R11.T4.b; r14-t6c-mesh-casters' finding): the lit draw
 * with its fragment's light replaced by what the smoke's casters part compares, the cascades' lit
 * fraction c′ at the fragment's receiver (its geometric normal's offset, as the lit draw's), the
 * sun's cosine at that normal, that normal's cosine with the rock's outward normal and
 * {@link ROCK_PROBE_MARK}, or {@link ROCK_PROBE_LOWER_MARK} where the outward normal points below
 * the datum's horizon, as (c′, N·L, dot(geometric, n), mark).
 *
 * @remarks
 * Never a player's picture: only the casters part makes it, beside the frames it compares, so it
 * is not in the catalogue, whose lit materials the engine twins (lean, 2026-11-26).
 */
export function rockProbeMaterialSpec(): WgslMaterialSpec {
  const lit = rockLitMaterialSpec();
  const source = once(
    "the rocks' probe",
    lit.fragmentWgsl,
    "  return rock_fragment(in, geometric);",
    [
      "  let rotation = mat3x3f(draw.bodyRotation[0].xyz, draw.bodyRotation[1].xyz, draw.bodyRotation[2].xyz);",
      "  let sun = normalize(terrain_row(FIRST_TERRAIN_LIGHT_ROW).xyz);",
      "  let lit = cascade_lit_fraction(rotation * in.fromCameraBf, rotation * geometric, rotation * sun);",
      "  let below = dot(normalize(in.normal), normalize(in.datum)) < 0.0;",
      `  let mark = select(${ROCK_PROBE_MARK.toFixed(1)}, ${ROCK_PROBE_LOWER_MARK.toFixed(1)}, below);`,
      "  return vec4f(lit, dot(geometric, sun), dot(geometric, normalize(in.normal)), mark);",
    ].join("\n"),
  );
  return {
    ...lit,
    name: ROCK_PROBE_MATERIAL,
    displayName: "ROCK PROBE",
    vertexWgsl: source,
    fragmentWgsl: source,
  };
}

/**
 * The ID raster's material (see the module's remarks): into `r32uint`, the scene's depth tested
 * and written, its storage the vertex stage's alone (the slots' records and the rocks' four).
 */
export function rockIdMaterialSpec(): WgslMaterialSpec {
  const { plain, source: library } = litLibrary();
  const source =
    once(
      "the rocks' ID raster",
      library,
      CLUSTER_BASE_END,
      "  clusterBase : u32,\n  // The first index of the rocks' range of the view's index space (`clusters/visibility.ts`).\n  visibleFirst : u32,\n}",
    ) +
    rockPageWgsl +
    rockWgsl +
    rockIdWgsl;
  return {
    ...plain,
    name: ROCK_ID_MATERIAL,
    displayName: "ROCK IDS",
    vertexWgsl: source,
    fragmentWgsl: source,
    uniforms: [
      ...plain.uniforms,
      { name: "clusterBase", type: "u32" },
      { name: VISIBLE_FIRST_UNIFORM, type: "u32" },
    ],
    samplers: [],
    textures: [],
    storageBuffers: [
      { name: "slots", binding: TERRAIN_LIT_BINDINGS.slots, stages: ["vertex"] },
      ...ROCK_STORAGE,
    ],
    cullMode: "back",
    depthWrite: true,
    colourWrites: true,
    blend: "none",
  };
}

/**
 * The resolve's material (see the module's remarks): a full-screen draw at reversed depth's near
 * end that writes no depth, its `Draw` the lit draw's with `resolveLists` (`clusters/resolve.ts`'
 * `resolveUniforms`) before `clusterBase`, which it leaves 0; with `bedrock`, its high form (plan
 * R11, R11.T4.b; `rockBedrock.wgsl`), at 16 sampled textures and eight fragment storage buffers.
 */
export function rockResolveMaterialSpec(bedrock = false): WgslMaterialSpec {
  return bedrock ? withBedrock(rockResolveMaterial()) : rockResolveMaterial();
}

/** The resolve's plain material. */
function rockResolveMaterial(): WgslMaterialSpec {
  const plain = terrainLitMaterialSpec("face-differences");
  const form = "the rocks' resolve";
  let shaded = once(
    form,
    plain.fragmentWgsl,
    "  cascadeViewAxis : vec4f,\n}",
    "  cascadeViewAxis : vec4f,\n  // The resolve's lists (`clusters/resolve.ts`' `resolveUniforms`).\n  resolveLists : vec4f,\n}",
  );
  shaded = once(
    form,
    shaded,
    "@group(2) @binding(8) var<storage, read> terrain_lights : array<vec4f>;",
    "// The lights are the resolve frame's rows (`rockResolve.wgsl`).",
  );
  shaded = once(
    form,
    shaded,
    "  return terrain_lights[i];",
    "  return textureLoad(rock_resolve_frame, vec2u(i, 0u), 0);",
  );
  const library = once(
    form,
    withLitStagesAsFunctions(shaded),
    "  resolveLists : vec4f,\n}",
    "  resolveLists : vec4f,\n  // 0: an ID's index is its entry's in the rocks' whole lists.\n  clusterBase : u32,\n}",
  );
  const source = `${library}${rockPageWgsl}${rockWgsl}\n${resolveBarycentricsWgsl}\n${rockResolveWgsl}`;
  const b = TERRAIN_LIT_BINDINGS;
  const fragment = ["fragment"] as const;
  return {
    ...plain,
    name: ROCK_RESOLVE_MATERIAL,
    displayName: "ROCK RESOLVE",
    vertexWgsl: source,
    fragmentWgsl: source,
    uniforms: [
      ...plain.uniforms,
      { name: "resolveLists", type: "vec4f" },
      { name: "clusterBase", type: "u32" },
    ],
    textures: [
      ...(plain.textures ?? []),
      { name: VISIBILITY_IDS_TEXTURE, binding: ROCK_BINDINGS.visibilityIds, sampleType: "uint" },
      {
        name: RESOLVE_FRAME_TEXTURE,
        binding: ROCK_BINDINGS.resolveFrame,
        sampleType: "unfilterable-float",
      },
    ],
    storageBuffers: [
      { name: "slots", binding: b.slots, stages: fragment },
      { name: "classLayers", binding: b.classLayers, stages: fragment },
      { name: "horizonMap", binding: b.horizonMap, stages: fragment },
      { name: "surveyMask", binding: b.surveyMask, stages: fragment },
      ...ROCK_STORAGE.map((buffer) => ({ ...buffer, stages: fragment })),
    ],
    cullMode: "none",
    depthWrite: false,
    colourWrites: true,
    blend: "none",
  };
}

/** The wireframe's draw's material (see the module's remarks). */
export function rockWireMaterialSpec(): WgslMaterialSpec {
  const source = frameWgsl + rockPageWgsl + rockWireWgsl;
  return {
    name: ROCK_WIRE_MATERIAL,
    displayName: "ROCKS WIREFRAME",
    vertexWgsl: source,
    fragmentWgsl: source,
    uniforms: [
      { name: "bodyRotation", type: "mat4x4f" },
      { name: "atlas", type: "vec4f" },
      { name: "contour", type: "vec4f" },
      { name: "contourWidthsPx", type: "vec4f" },
      { name: "graticule", type: "vec4f" },
      { name: "muted", type: "vec4f" },
      { name: "text", type: "vec4f" },
      { name: "casing", type: "vec4f" },
      { name: "occluderSlopePx", type: "f32" },
      { name: "clusterBase", type: "u32" },
    ],
    samplers: [],
    textures: [],
    cullMode: "back",
    depthWrite: true,
    colourWrites: true,
    blend: "none",
    storageBuffers: ROCK_STORAGE,
  };
}

/**
 * The casters' material (see the module's remarks), for a device with `depth-clip-control` or
 * without (`unclippedDepth`, as `terrainClusterShadowMaterialSpec` takes it).
 */
export function rockCasterMaterialSpec(unclippedDepth: boolean): WgslMaterialSpec {
  const source = frameWgsl + rockPageWgsl + rockCasterWgsl;
  const vertex = ["vertex"] as const;
  return {
    name: ROCK_CASTER_MATERIAL,
    displayName: "ROCK SHADOWS",
    vertexWgsl: source,
    fragmentWgsl: source,
    uniforms: [
      { name: "bodyRotation", type: "mat4x4f" },
      { name: "clusterBase", type: "u32" },
    ],
    samplers: [],
    textures: [],
    cullMode: "none",
    depthWrite: true,
    colourWrites: false,
    blend: "none",
    storageBuffers: [
      { name: "clusterLists", binding: ROCK_BINDINGS.clusterLists, stages: vertex },
      { name: "rockPages", binding: ROCK_BINDINGS.rockPages, stages: vertex },
      { name: "rockInstances", binding: ROCK_BINDINGS.rockInstances, stages: vertex },
    ],
    depthBiasAway: {
      constant: ROCK_CASTER_DEPTH_BIAS.constant,
      slopeScale: ROCK_CASTER_DEPTH_BIAS.slopeScale,
      clamp: ROCK_CASTER_DEPTH_BIAS.clamp,
    },
    unclippedDepth,
  };
}
