/**
 * Every material, post-process and compute kernel the engine can create, which the smoke harness
 * renders one by one, offline, on SwiftShader.
 *
 * @remarks
 * Later plans register theirs here, so that the offline test covers every shader (R01's Generator
 * version section reserves it). An entry may name the settings it renders at; R01 has one setting,
 * `default`, and R12.T7.a adds the ladder's (R01 Design note 18): {@link CatalogueSetting}.
 */

import {
  rockCasterMaterialSpec,
  rockIdMaterialSpec,
  rockLitMaterialSpec,
  rockResolveMaterialSpec,
  rockWireMaterialSpec,
} from "../surface/scatter/rockMaterial";
import {
  AERIAL_PERSPECTIVE_BELOW_DECK_KERNEL,
  AERIAL_PERSPECTIVE_BELOW_DECK_THERMAL_KERNEL,
  AERIAL_PERSPECTIVE_KERNEL,
  AERIAL_PERSPECTIVE_THERMAL_KERNEL,
  AERIAL_PERSPECTIVE_THICK_KERNEL,
  AERIAL_PERSPECTIVE_THICK_THERMAL_KERNEL,
  COMPOSITE_BEHIND_KERNEL,
  COMPOSITE_MATERIAL,
  LIMB_KERNELS,
  MARCH_TABLE_ONLY_KERNELS,
  RAY_MARCH_BELOW_DECK_KERNEL,
  RAY_MARCH_BELOW_DECK_THERMAL_KERNEL,
  RAY_MARCH_CENTRE_KERNEL,
  RAY_MARCH_CENTRE_ONE_BAND_KERNEL,
  RAY_MARCH_CENTRE_SPECIAL_KERNEL,
  RAY_MARCH_DECK_KERNEL,
  RAY_MARCH_DECK_SPECIAL_KERNEL,
  RAY_MARCH_DECK_THERMAL_KERNEL,
  RAY_MARCH_FILL_KERNEL,
  RAY_MARCH_KERNEL,
  RAY_MARCH_ONE_BAND_KERNEL,
  RAY_MARCH_SLOTS_CENTRE_KERNEL,
  RAY_MARCH_SLOTS_CENTRE_ONE_BAND_KERNEL,
  RAY_MARCH_SLOTS_CENTRE_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_DECK_KERNEL,
  RAY_MARCH_SLOTS_DECK_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_DECK_THERMAL_KERNEL,
  RAY_MARCH_SLOTS_KERNEL,
  RAY_MARCH_SLOTS_ONE_BAND_KERNEL,
  RAY_MARCH_SLOTS_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_THERMAL_KERNEL,
  RAY_MARCH_SLOTS_THICK_ROW_KERNEL,
  RAY_MARCH_SLOTS_THICK_ROW_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_THICK_THERMAL_KERNEL,
  RAY_MARCH_SPECIAL_KERNEL,
  RAY_MARCH_THERMAL_KERNEL,
  RAY_MARCH_THICK_ROW_KERNEL,
  RAY_MARCH_THICK_ROW_SPECIAL_KERNEL,
  RAY_MARCH_THICK_TABLE_KERNEL,
  RAY_MARCH_THICK_TABLE_SPECIAL_KERNEL,
  RAY_MARCH_THICK_THERMAL_KERNEL,
  SKY_VIEW_BELOW_DECK_KERNEL,
  SKY_VIEW_BELOW_DECK_THERMAL_KERNEL,
  SKY_VIEW_KERNEL,
  SKY_VIEW_THERMAL_KERNEL,
  SKY_VIEW_THICK_KERNEL,
  SKY_VIEW_THICK_THERMAL_KERNEL,
  THICK_LIMB_KERNELS,
} from "../atmosphere/hillaire";
import { COMPOSITE_CENSUS_KERNEL, MARCH_CENSUS_KERNEL } from "../atmosphere/marchProbe";
import { LIT_BODY_PROBE } from "../appearance/litBodyProbe";
import { CLOUD_LAYER_MATERIAL } from "../clouds/cloudLayer";
import { CLOUD_PROBE_MATERIAL } from "../clouds/cloudProbe";
import { CLOUD_VOLUME_MATERIALS } from "../clouds/cloudVolumePass";
import { TERRAIN_LIT_CLOUD_MATERIALS } from "../terrain/cloudLight";
import { OCEAN_FAR_PROBE } from "../ocean/oceanFarProbe";
import { OCEAN_FAR_CLOUD_PASS_MATERIAL, OCEAN_FAR_PASS_MATERIAL } from "../ocean/oceanPass";
import {
  OCEAN_DEPTH_COPY_MATERIAL,
  OCEAN_NEAR_CLOUD_PASS_MATERIAL,
  OCEAN_NEAR_PASS_MATERIAL,
} from "../ocean/oceanNearPass";
import { RING_PARTICLE_MATERIAL, RING_PARTICLE_PLACE_KERNEL } from "../rings/ringParticles";
import { RING_SLAB_MATERIALS } from "../rings/ringSlab";
import {
  BODY_DISC_AIR_MATERIALS,
  BODY_DISC_CELLS_AIR_KERNEL,
  BODY_DISC_CELLS_EMISSIVE_AIR_KERNEL,
  BODY_DISC_CELLS_EMISSIVE_KERNEL,
  BODY_DISC_CELLS_EMISSIVE_LEAN_KERNEL,
  BODY_DISC_CELLS_KERNEL,
  BODY_DISC_CELLS_LEAN_KERNEL,
  BODY_DISC_CELLS_PACKED_AIR_KERNEL,
  BODY_DISC_CELLS_PACKED_EMISSIVE_AIR_KERNEL,
  BODY_DISC_CELLS_PACKED_EMISSIVE_KERNEL,
  BODY_DISC_CELLS_PACKED_EMISSIVE_LEAN_KERNEL,
  BODY_DISC_CELLS_PACKED_KERNEL,
  BODY_DISC_CELLS_PACKED_LEAN_KERNEL,
  BODY_DISC_EMISSIVE_AIR_MATERIALS,
  BODY_DISC_EMISSIVE_LEAN_MATERIALS,
  BODY_DISC_EMISSIVE_MATERIALS,
  BODY_DISC_LEAN_MATERIALS,
  BODY_DISC_MATERIALS,
  FIGURE_RESOLVE_LEAN_MATERIALS,
  FIGURE_RESOLVE_MATERIALS,
  leanCellKernel,
  leanFormSpecs,
  SMOOTH_MESH_AIR_CLUSTER_MATERIAL,
  SMOOTH_MESH_AIR_MATERIAL,
  SMOOTH_MESH_CLUSTER_MATERIAL,
  SMOOTH_MESH_EMISSIVE_AIR_CLUSTER_MATERIAL,
  SMOOTH_MESH_EMISSIVE_AIR_MATERIAL,
  SMOOTH_MESH_EMISSIVE_CLUSTER_MATERIAL,
  SMOOTH_MESH_EMISSIVE_LEAN_CLUSTER_MATERIAL,
  SMOOTH_MESH_EMISSIVE_LEAN_MATERIAL,
  SMOOTH_MESH_EMISSIVE_MATERIAL,
  SMOOTH_MESH_IDS_CLUSTER_MATERIAL,
  SMOOTH_MESH_IDS_MATERIAL,
  SMOOTH_MESH_LEAN_CLUSTER_MATERIAL,
  SMOOTH_MESH_LEAN_MATERIAL,
  SMOOTH_MESH_MATERIAL,
} from "../bodies/draw";
import { LEAN_CUT, LEAN_CUTS } from "../bodies/discShading";
import {
  IRRADIANCE_KERNEL,
  IRRADIANCE_THICK_KERNEL,
  MULTI_SCATTERING_KERNEL,
  SLOT_DEPTHS_KERNEL,
  SOURCE_TRANSMITTANCE_KERNEL,
  TRANSMITTANCE_KERNEL,
} from "../atmosphere/tables";
import {
  airlessKernel,
  airlessMaterial,
  tableOnlyKernel,
  tableOnlyMaterial,
} from "../atmosphere/surfaceLighting";
import type { KernelPair } from "./kernels";
import { BLOOM_DOWN_MATERIAL, BLOOM_UP_MATERIAL } from "../post/bloomChain";
import { HISTOGRAM_KERNEL } from "../post/histogram";
import { DECORATION_TWIN_KERNEL } from "../surface/decoration/decorationTwin";
import { DETAIL_KERNELS } from "../surface/decoration/detailTextureBake";
import { decoratedMaterialSpec } from "../surface/decoration/terrainDecoration";
import { TERRAIN_DECORATION_TWIN_KERNEL } from "../surface/decoration/terrainDecorationTwin";
import { PEBBLE_MATERIALS } from "../surface/scatter/pebbleMaterial";
import { PEBBLE_KERNELS } from "../surface/scatter/pebblePlace";
import { SCATTER_CULL_TWIN_KERNEL } from "../surface/scatter/scatterCull";
import { OVERLAY_SCENE_DEPTH_MATERIAL } from "../photoreal/overlayDepth";
import { TONEMAP_MATERIAL } from "../post/tonemap";
import { STILL_TILE_FIRST_MATERIAL } from "../stills/stillAccumulate";
import { BAKE_KERNELS, BAKE_SPLAT } from "../sky/bake";
import { BAND_MATERIAL } from "../sky/band";
import { CUBE_DISPLAY_MATERIAL, CUBE_HDR_MATERIAL } from "../sky/cubeLayer";
import { DISC_MATERIAL } from "../sky/disc";
import { SKY_SPRITE_HDR_MATERIAL } from "../sky/spriteHdr";
import { LIT_AGX_MATERIAL } from "../spike/litView";
import { TERRAIN_MATERIALS } from "../terrain/gpu/material";
import { CLUSTER_COMPACT } from "../clusters/compact";
import { CLUSTER_CULL_KERNEL, CLUSTER_CULL_OCCLUSION_KERNEL } from "../clusters/cull";
import { DEPTH_PYRAMID_KERNEL } from "../clusters/hzb";
import {
  INSTANCE_COMPACT_KERNEL,
  INSTANCE_CULL_KERNEL,
  INSTANCE_FOLD_KERNEL,
} from "../clusters/instanceCull";
import { INSTANCE_TEST_PLACE_KERNEL, PARTICLE_TEST_MATERIAL } from "../clusters/instanceScene";
import { CLUSTER_STATS_KERNEL } from "../clusters/stats";
import {
  TERRAIN_CLUSTER_DEPTH_MATERIALS,
  TERRAIN_CLUSTER_ID_MATERIALS,
  TERRAIN_CLUSTER_SHADOW_MATERIALS,
  TERRAIN_DEPTH_MATERIALS,
  TERRAIN_FIN_DEPTH_MATERIALS,
  TERRAIN_FIN_SHADOW_MATERIALS,
  TERRAIN_LIT_CLUSTER_MATERIALS,
  TERRAIN_LIT_EMISSIVE_CLUSTER_MATERIALS,
  TERRAIN_LIT_EMISSIVE_FIN_MATERIALS,
  TERRAIN_LIT_EMISSIVE_INTERIOR_MATERIALS,
  TERRAIN_LIT_EMISSIVE_MATERIALS,
  TERRAIN_LIT_FIN_MATERIALS,
  TERRAIN_LIT_INTERIOR_MATERIALS,
  TERRAIN_LIT_MATERIALS,
  TERRAIN_RESOLVE_MATERIALS,
  TERRAIN_SHADOW_MATERIALS,
} from "../terrain/terrainMaterial";
import { TERRAIN_WIRE_CLUSTER_MATERIALS, TERRAIN_WIRE_MATERIALS } from "../terrain/terrainWire";
import {
  HULL_CLUSTER_MATERIALS,
  MESH_OCCLUDER_MATERIAL,
  WIREFRAME_MATERIALS,
} from "../wireframe/submit";
import { ID_READ_MATERIAL, ID_WRITE_MATERIAL } from "./idTarget";
import type { QualitySetting } from "../quality/qualitySetting";
import { SUBGROUP_TWINS } from "./twins";
import type {
  PointSplatSpec,
  RenderTargetFormat,
  WgslMaterialSpec,
  WgslPostProcessSpec,
} from "./types";

/**
 * A named rendering setting at which the harness renders an entry: R01's `default`, once, for an
 * entry whose WGSL and pipelines are the same at every setting, or one of the ladder's settings
 * (plan R12, R12.T7.a).
 *
 * @remarks
 * No entry declares a ladder setting: a setting decides which entries a frame makes, never an
 * entry's source, so each is compiled once at `default` in its part of the smoke page. What each
 * setting makes, the page's `ladder` part makes and draws at that setting, on both capability
 * paths (`smoke/ladder.ts`), and checks against this catalogue.
 */
export type CatalogueSetting = "default" | QualitySetting;

/** One shader the harness renders. */
export type CatalogueEntry = (
  | {
      readonly kind: "material";
      readonly spec: WgslMaterialSpec;
      /**
       * The targets its pipelines are compiled for; `rgba16float` alone when absent. A caster into
       * a depth-only target (R10.T9.b's shadow cascades) names `depth-only`, which has no colour.
       */
      readonly targets?: ReadonlyArray<RenderTargetFormat>;
    }
  | { readonly kind: "post-process"; readonly spec: WgslPostProcessSpec }
  | { readonly kind: "compute"; readonly spec: KernelPair }
  // R06.T13.h: R06's bake splat, compiled by the harness through `createPointSplatAsync`.
  | { readonly kind: "point-splat"; readonly spec: PointSplatSpec }
) & {
  /** The settings it renders at; `default` alone when absent. */
  readonly settings?: ReadonlyArray<CatalogueSetting>;
};

/** R01.T10's subgroup twins, run on both capability paths. */
const TWIN_ENTRIES: ReadonlyArray<CatalogueEntry> = SUBGROUP_TWINS.map((spec) => ({
  kind: "compute",
  spec,
}));

/**
 * R02's wireframe materials (plan R02, R02.T14.c): the lines, the two occluders and the star
 * sprites, with R10.T11's lines and occluder sphere over a body's surveyed terrain, each as
 * `WireframeRenderer` creates it.
 */
const WIREFRAME_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...Object.values(WIREFRAME_MATERIALS),
  // The hulls' faces on the cluster path (plan R14, R14.T4.b).
  ...Object.values(HULL_CLUSTER_MATERIALS),
  MESH_OCCLUDER_MATERIAL,
].map((spec) => ({ kind: "material", spec }));

/**
 * R05.T12.b's per-planet atmosphere tables: transmittance and multiple scattering, since plan
 * R08's R08.T9.b the sky's irradiance (`irradiance.wgsl`), since R08.T8.e each light slot's
 * optical depth (`slotDepths.wgsl`), and since R08.T9.b's lever the sources' transmittance
 * (`sourceTransmittance.wgsl`). R08's `surfaceLighting.wgsl`, a library, is catalogued inside the
 * lit-body probe, the disc materials and the sources' kernel, which compose it.
 */
const ATMOSPHERE_TABLE_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  TRANSMITTANCE_KERNEL,
  MULTI_SCATTERING_KERNEL,
  IRRADIANCE_KERNEL,
  SLOT_DEPTHS_KERNEL,
  SOURCE_TRANSMITTANCE_KERNEL,
].map((spec) => ({ kind: "compute", spec }));

/** R07's post-processing kernels and passes (plan R07, T12–T15). */
const POST_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "compute", spec: HISTOGRAM_KERNEL },
  { kind: "material", spec: BLOOM_DOWN_MATERIAL },
  { kind: "material", spec: BLOOM_UP_MATERIAL },
  { kind: "material", spec: TONEMAP_MATERIAL },
  // The scene's depth into the symbology's pass (plan R14, R14.T1.e).
  { kind: "material", spec: OVERLAY_SCENE_DEPTH_MATERIAL, targets: ["canvas"] },
  // A still's tiles into its assembled image (plan R11, R11.T10.e.2); its additive form is the same
  // WGSL.
  { kind: "material", spec: STILL_TILE_FIRST_MATERIAL },
];

/**
 * R05.T12.c's per-frame atmosphere: the sky view, the aerial perspective and the ray march, since
 * R08.T8.e in both its forms (the shared read, and by slot), since R08.T11.d each with its two entry
 * points (the centre ray's and the footprint's), the footprint's specialised for one band and no
 * layer edge, and the fill of its target outside the air's area,
 * and the composite that lays them over the terrain, with what lies behind its sky from above at the
 * march's resolution (the owner's priority, 2026-11-01).
 */
const ATMOSPHERE_VIEW_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...[
    SKY_VIEW_KERNEL,
    AERIAL_PERSPECTIVE_KERNEL,
    RAY_MARCH_KERNEL,
    RAY_MARCH_SLOTS_KERNEL,
    RAY_MARCH_CENTRE_KERNEL,
    RAY_MARCH_SLOTS_CENTRE_KERNEL,
    RAY_MARCH_FILL_KERNEL,
    RAY_MARCH_SPECIAL_KERNEL,
    RAY_MARCH_SLOTS_SPECIAL_KERNEL,
    COMPOSITE_BEHIND_KERNEL,
    // The inspection profile's census of the march's far limb (R08.T8.d), check-only.
    MARCH_CENSUS_KERNEL,
    // Its census of the composite's pixels (perf-composite-close), check-only.
    COMPOSITE_CENSUS_KERNEL,
  ].map((spec): CatalogueEntry => ({ kind: "compute", spec })),
  { kind: "material", spec: COMPOSITE_MATERIAL },
];

/**
 * R08.T11.g's ray march for one band, edged, over both reads (`hillaire.ts`'s `withMarchOneBand`).
 * The smoke page compiles them in a part of their own (`smoke/page.ts`), for the watchdog of the
 * part that compiles the rest.
 */
export const ATMOSPHERE_ONE_BAND_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  RAY_MARCH_ONE_BAND_KERNEL,
  RAY_MARCH_SLOTS_ONE_BAND_KERNEL,
].map((spec): CatalogueEntry => ({ kind: "compute", spec }));

/**
 * R08.T8.d's far limb's node rays packed (`hillaire.ts`'s `LIMB_KERNELS`: each read's packed entry
 * point and node pass in each form, the resolve and the dispatches) and the tile cull's centre ray
 * in the specialised forms. The smoke page compiles them in a part of their own (`smoke/page.ts`),
 * for the watchdog of the part that compiles the rest.
 */
export const ATMOSPHERE_LIMB_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...LIMB_KERNELS,
  RAY_MARCH_CENTRE_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_CENTRE_SPECIAL_KERNEL,
  RAY_MARCH_CENTRE_ONE_BAND_KERNEL,
  RAY_MARCH_SLOTS_CENTRE_ONE_BAND_KERNEL,
].map((spec): CatalogueEntry => ({ kind: "compute", spec }));

/**
 * R08.T14.c's per-frame atmosphere over the thick multiple-scattering table (`hillaire.ts`'s
 * `withThickRead`): the sky view, the aerial perspective and both marches' footprints, each with
 * its form specialised for one band and no layer edge, the marches with their altitude row once a
 * sample (perf-thick-march); and R08.T14.d.4's sky-irradiance build over
 * it (`tables.ts`'s `IRRADIANCE_THICK_KERNEL`). The smoke page compiles them in a part of their own
 * (`smoke/page.ts`), for the watchdog of the part that compiles the rest.
 */
export const ATMOSPHERE_THICK_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  SKY_VIEW_THICK_KERNEL,
  AERIAL_PERSPECTIVE_THICK_KERNEL,
  RAY_MARCH_THICK_ROW_KERNEL,
  RAY_MARCH_SLOTS_THICK_ROW_KERNEL,
  RAY_MARCH_THICK_ROW_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_THICK_ROW_SPECIAL_KERNEL,
  IRRADIANCE_THICK_KERNEL,
].map((spec): CatalogueEntry => ({ kind: "compute", spec }));

/**
 * The thick read's march levers (perf-thick-march; `hillaire.ts`'s `thickFromTable` and
 * `thickPerStep`): the shared read's footprints from the sources' table alone, general and
 * specialised, and the packed limb's kernels, each read's per step and the shared read's from the
 * table, in both forms
 * (`THICK_LIMB_KERNELS`; the resolve and the dispatches are {@link ATMOSPHERE_LIMB_ENTRIES}'). The
 * smoke page compiles them in a part of their own (`smoke/page.ts`), for the watchdog of the part
 * that compiles the rest.
 */
export const ATMOSPHERE_THICK_LEVER_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  RAY_MARCH_THICK_TABLE_KERNEL,
  RAY_MARCH_THICK_TABLE_SPECIAL_KERNEL,
  ...THICK_LIMB_KERNELS,
].map((spec): CatalogueEntry => ({ kind: "compute", spec }));

/**
 * R08.T18.b's per-frame atmosphere with the medium's own light (`hillaire.ts`' `withThermalSource`):
 * the sky view, the aerial perspective and both marches' footprints, of the thin read and of the
 * thick, made only for a self-luminous body. The smoke page compiles them in part 30, beside their
 * twins' group and R08.T11's (T) row (`smoke/page.ts`), for the watchdog of the part that compiles
 * the rest.
 */
export const ATMOSPHERE_THERMAL_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  SKY_VIEW_THERMAL_KERNEL,
  AERIAL_PERSPECTIVE_THERMAL_KERNEL,
  RAY_MARCH_THERMAL_KERNEL,
  RAY_MARCH_SLOTS_THERMAL_KERNEL,
  SKY_VIEW_THICK_THERMAL_KERNEL,
  AERIAL_PERSPECTIVE_THICK_THERMAL_KERNEL,
  RAY_MARCH_THICK_THERMAL_KERNEL,
  RAY_MARCH_SLOTS_THICK_THERMAL_KERNEL,
].map((spec): CatalogueEntry => ({ kind: "compute", spec }));

/**
 * R08.T15.a.2's ray marches over a cloud deck (`hillaire.ts`'s `withDeckRead`), both reads'
 * footprints, each with its form specialised for one band and no layer edge, and their thermal
 * forms (`withThermalSource`, R08.T15.b.2's route), made only for a self-luminous body over a deck;
 * and R08.T15.b.2's kernels beneath a deck (`hillaire.ts`'s `belowDeckKernel`): the sky view, the
 * aerial perspective and the march, and their thermal forms (`withBelowDeckThermal`), likewise. The
 * smoke page compiles them in a part of their own (`smoke/page.ts`), beside the deck's twins.
 */
export const ATMOSPHERE_DECK_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  RAY_MARCH_DECK_KERNEL,
  RAY_MARCH_SLOTS_DECK_KERNEL,
  RAY_MARCH_DECK_SPECIAL_KERNEL,
  RAY_MARCH_SLOTS_DECK_SPECIAL_KERNEL,
  RAY_MARCH_DECK_THERMAL_KERNEL,
  RAY_MARCH_SLOTS_DECK_THERMAL_KERNEL,
  SKY_VIEW_BELOW_DECK_KERNEL,
  AERIAL_PERSPECTIVE_BELOW_DECK_KERNEL,
  RAY_MARCH_BELOW_DECK_KERNEL,
  SKY_VIEW_BELOW_DECK_THERMAL_KERNEL,
  AERIAL_PERSPECTIVE_BELOW_DECK_THERMAL_KERNEL,
  RAY_MARCH_BELOW_DECK_THERMAL_KERNEL,
].map((spec): CatalogueEntry => ({ kind: "compute", spec }));

/**
 * R05.T11.b's terrain pass, one material per vertex path, T11.c's lit view's display pass,
 * R10.T10.b's lit terrain, one material per vertex path, and its interior patches' form without the
 * survey discard (plan R14, R14.T1.a), R10.T16.c's lit terrain as depth alone for the symbology's
 * pass, one per vertex path, and its interior patches' on the cluster path (plan R14, R14.T1.e),
 * R10.T11's wireframe terrain, one per vertex path, and R10.T9.b's shadow casters, one per vertex
 * path, and plan R14's cluster casters (R14.T1.b), for the cascades' `depth-only` layers, and the
 * cluster path's cull and counters; the edge patches' fin forms of the lit terrain, its depth
 * and its caster on the cluster path (plan R14, R14.T1.g); and the visibility buffer's ID raster
 * and resolve (plan R14, R14.T2.c and T2.d).
 */
const TERRAIN_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...[
    ...TERRAIN_MATERIALS,
    LIT_AGX_MATERIAL,
    ...TERRAIN_LIT_MATERIALS,
    ...TERRAIN_LIT_INTERIOR_MATERIALS,
    ...TERRAIN_LIT_CLUSTER_MATERIALS,
    ...TERRAIN_LIT_FIN_MATERIALS,
    ...TERRAIN_DEPTH_MATERIALS,
    ...TERRAIN_CLUSTER_DEPTH_MATERIALS,
    ...TERRAIN_FIN_DEPTH_MATERIALS,
    ...TERRAIN_WIRE_MATERIALS,
    ...TERRAIN_WIRE_CLUSTER_MATERIALS,
  ].map((spec): CatalogueEntry => ({ kind: "material", spec })),
  ...[
    ...TERRAIN_SHADOW_MATERIALS,
    ...TERRAIN_CLUSTER_SHADOW_MATERIALS,
    ...TERRAIN_FIN_SHADOW_MATERIALS,
  ].map((spec): CatalogueEntry => ({
    kind: "material",
    spec,
    targets: ["depth-only"],
  })),
  // The visibility buffer's ID raster on the de-indexed path (plan R14, R14.T2.c), into its
  // `r32uint`; its `primitive_index` forms need a feature SwiftShader does not offer.
  ...TERRAIN_CLUSTER_ID_MATERIALS.map((spec): CatalogueEntry => ({
    kind: "material",
    spec,
    targets: ["r32uint"],
  })),
  // Its resolve and the resolve's emissive form (plan R14, R14.T2.d), into the scene target.
  ...TERRAIN_RESOLVE_MATERIALS.map((spec): CatalogueEntry => ({ kind: "material", spec })),
  // Plan R14's cluster path (R14.T1.b): its cull, the copy of its counters and its stable
  // compaction (R14.T2.a); the cull with the two-pass occlusion and the depth pyramid (R14.T3.d).
  { kind: "compute", spec: CLUSTER_CULL_KERNEL },
  { kind: "compute", spec: CLUSTER_CULL_OCCLUSION_KERNEL },
  { kind: "compute", spec: DEPTH_PYRAMID_KERNEL },
  { kind: "compute", spec: CLUSTER_STATS_KERNEL },
  { kind: "compute", spec: CLUSTER_COMPACT },
];

/**
 * R01's point splat as the harness's blending check draws it (R01.T9.i): the catalogue's one
 * `point-splat` entry until R06.T13.g registers the sky's bake splat beside it (R06.T13.h).
 */
export const ENGINE_CHECK_SPLAT: PointSplatSpec = {
  name: "smoke splat",
  format: "rgba32float",
  blend: "additive",
  vertexWgsl: `
@group(0) @binding(0) var<storage, read> points : array<vec2f>;
@vertex fn main(@builtin(vertex_index) index : u32) -> @builtin(position) vec4f {
  return vec4f(points[index], 0.5, 1.0);
}`,
  fragmentWgsl: `@fragment fn main() -> @location(0) vec4f { return vec4f(1.0, 0.0, 0.0, 1.0); }`,
};

/** The sky's passes (plan R06): the HDR twin of the star sprites (T13.c) and the band (T13.d). */
const SKY_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: SKY_SPRITE_HDR_MATERIAL },
  { kind: "material", spec: BAND_MATERIAL },
  { kind: "material", spec: DISC_MATERIAL },
  { kind: "material", spec: CUBE_DISPLAY_MATERIAL },
  { kind: "material", spec: CUBE_HDR_MATERIAL },
  ...BAKE_KERNELS.map((spec): CatalogueEntry => ({ kind: "compute", spec })),
];

/**
 * Plan R11's clouds (R11.T7.b): the two-dimensional layer, the probe that runs the field, the
 * optics and the ground's tap against their twins in an `r32uint` target (`clouds/cloudProbe.ts`),
 * the lit terrain's cloudy forms on both vertex paths (`terrain/cloudLight.ts`), and the volume's
 * passes (R11.T7.c, `clouds/cloudVolumePass.ts`). The smoke
 * harness compiles them in part 26, with the clouds' checks.
 */
export const CLOUD_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: CLOUD_LAYER_MATERIAL },
  { kind: "material", spec: CLOUD_PROBE_MATERIAL, targets: ["r32uint"] },
  ...TERRAIN_LIT_CLOUD_MATERIALS.map((spec): CatalogueEntry => ({ kind: "material", spec })),
  // The volume's march, resolve and composite (R11.T7.c), into the scene's `rgba16float`.
  ...CLOUD_VOLUME_MATERIALS.map((spec): CatalogueEntry => ({ kind: "material", spec })),
];

/**
 * Plan R11's rings (R11.T9.c and T9.d): the slab drawn into the scene target, testing its depth,
 * and over an air's composite, reading the scene's depth (`rings/ringSlab.ts`); and the particles
 * close to, their field's placement and their material (`rings/ringParticles.ts`). The smoke
 * harness compiles them in part 32, beside its rings' groups.
 */
export const RING_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: RING_SLAB_MATERIALS.attached },
  { kind: "material", spec: RING_SLAB_MATERIALS.sampled },
  { kind: "compute", spec: RING_PARTICLE_PLACE_KERNEL },
  { kind: "material", spec: RING_PARTICLE_MATERIAL },
];

/** The point splats (R06.T13.h). */
const SPLAT_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "point-splat", spec: ENGINE_CHECK_SPLAT },
  // R06.T13.g: the sky's bake splat.
  { kind: "point-splat", spec: BAKE_SPLAT },
];

/**
 * R07's lit-body shading library (`shaders/litBody.wgsl`, R07.T4.c and T6.c), compiled and run
 * inside its probe kernel, since a library of functions is no material of its own, with R08's
 * surface lighting (`surfaceLighting.wgsl`, R08.T9.b) and R11's ring shadow
 * (`rings/shaders/ringShadow.wgsl`, R11.T9.a), which every one of these composes.
 */
const LIT_BODY_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "compute", spec: LIT_BODY_PROBE },
  // R07.T8.a's disc regime: its wholly covered pixels and its limb, one source.
  { kind: "material", spec: BODY_DISC_MATERIALS.interior },
  { kind: "material", spec: BODY_DISC_MATERIALS.limb },
  // R07.T9's mesh regime: a body's smooth figure on R05's patches, shaded as the disc is, and its
  // form on the cluster path (plan R14, R14.T4.a).
  { kind: "material", spec: SMOOTH_MESH_MATERIAL },
  { kind: "material", spec: SMOOTH_MESH_CLUSTER_MATERIAL },
  // Its figure shaded once a pixel (`GeometrySettings.figureShading` `screen`): its raster into the
  // view's `r32uint` figure IDs, instanced and on the cluster path, and its resolve.
  { kind: "material", spec: SMOOTH_MESH_IDS_MATERIAL, targets: ["r32uint"] },
  { kind: "material", spec: SMOOTH_MESH_IDS_CLUSTER_MATERIAL, targets: ["r32uint"] },
  { kind: "material", spec: FIGURE_RESOLVE_MATERIALS.plain },
  // R07.T8.d's cell pass: the small discs' cells shaded in parallel for both regimes' draws; its
  // packed kernel is `PACKED_CELL_ENTRIES`'.
  { kind: "compute", spec: BODY_DISC_CELLS_KERNEL },
];

/**
 * R08.T18.a's emissive forms of the lit bodies' kernels (`discReflectance.ts`' `withDiscEmission`):
 * the disc's interior and limb, the mesh regime's figure and the `disc cells` kernel, and the lit
 * terrain's on both vertex paths (`terrainMaterial.ts`' `withTerrainEmission`), each with the
 * ground's thermal emission, made only for a body above the visibility cut. The smoke page compiles
 * them in part 9, beside their twin's group (`smoke/page.ts`), not in part 1, which compiles the
 * rest, for its watchdog.
 */
export const THERMAL_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: BODY_DISC_EMISSIVE_MATERIALS.interior },
  { kind: "material", spec: BODY_DISC_EMISSIVE_MATERIALS.limb },
  { kind: "material", spec: SMOOTH_MESH_EMISSIVE_MATERIAL },
  { kind: "material", spec: SMOOTH_MESH_EMISSIVE_CLUSTER_MATERIAL },
  { kind: "material", spec: FIGURE_RESOLVE_MATERIALS.emissive },
  { kind: "compute", spec: BODY_DISC_CELLS_EMISSIVE_KERNEL },
  // R10.T10.b's lit terrain's emissive form, one material per vertex path, and its interior
  // patches' form (plan R14, R14.T1.a), on the cluster path (T2.a) and its fin form (T1.g).
  ...[
    ...TERRAIN_LIT_EMISSIVE_MATERIALS,
    ...TERRAIN_LIT_EMISSIVE_INTERIOR_MATERIALS,
    ...TERRAIN_LIT_EMISSIVE_CLUSTER_MATERIALS,
    ...TERRAIN_LIT_EMISSIVE_FIN_MATERIALS,
  ].map((spec): CatalogueEntry => ({ kind: "material", spec })),
];

/**
 * R08.T16.b's air forms of the lit bodies' kernels (`discReflectance.ts`' `withDiscAir`): the disc's
 * interior and limb, the mesh regime's figure and the `disc cells` kernel, each reading the body's
 * disc table beyond the 10⁹ m boundary, made only for a body drawn by it. The smoke page compiles
 * them in part 9, beside their twin's group (`smoke/page.ts`), after R08.T18.a's emissive forms.
 */
export const DISC_AIR_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: BODY_DISC_AIR_MATERIALS.interior },
  { kind: "material", spec: BODY_DISC_AIR_MATERIALS.limb },
  { kind: "material", spec: SMOOTH_MESH_AIR_MATERIAL },
  { kind: "material", spec: SMOOTH_MESH_AIR_CLUSTER_MATERIAL },
  { kind: "material", spec: FIGURE_RESOLVE_MATERIALS.air },
  { kind: "compute", spec: BODY_DISC_CELLS_AIR_KERNEL },
];

/**
 * R08.T18.b's forms of the lit bodies' kernels for emission and air together
 * (`discReflectance.ts`' `withDiscEmissionAndAir`): the disc's interior and limb, the mesh regime's
 * figure and the `disc cells` kernel, made only for a glowing body drawn by its disc table. The
 * smoke page compiles them in part 9, after the air forms.
 */
export const DISC_EMISSIVE_AIR_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: BODY_DISC_EMISSIVE_AIR_MATERIALS.interior },
  { kind: "material", spec: BODY_DISC_EMISSIVE_AIR_MATERIALS.limb },
  { kind: "material", spec: SMOOTH_MESH_EMISSIVE_AIR_MATERIAL },
  { kind: "material", spec: SMOOTH_MESH_EMISSIVE_AIR_CLUSTER_MATERIAL },
  { kind: "material", spec: FIGURE_RESOLVE_MATERIALS.emissiveAir },
  { kind: "compute", spec: BODY_DISC_CELLS_EMISSIVE_AIR_KERNEL },
];

/**
 * Perf-bodies-pass-2's lean forms of the lit bodies (`draw.ts`' `leanSource`): the disc's interior and
 * limb, the mesh regime's figure, instanced and on the cluster path, its resolve on the screen path
 * (perf-bodies-pass-3; `figureShading` `screen`), and the `disc cells` kernel, per cell and packed,
 * of the plain and the emissive forms, each with its planetshine and eclipse loops and its ring's
 * shadow compiled out, drawn for a record of none (`isLeanRecord`). The smoke page compiles them in
 * part 29, beside their check, not in part 1 or 9, for their watchdogs.
 */
export const LEAN_BODY_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: BODY_DISC_LEAN_MATERIALS.interior },
  { kind: "material", spec: BODY_DISC_LEAN_MATERIALS.limb },
  { kind: "material", spec: SMOOTH_MESH_LEAN_MATERIAL },
  { kind: "material", spec: SMOOTH_MESH_LEAN_CLUSTER_MATERIAL },
  { kind: "material", spec: FIGURE_RESOLVE_LEAN_MATERIALS.plain },
  { kind: "compute", spec: BODY_DISC_CELLS_LEAN_KERNEL },
  { kind: "compute", spec: BODY_DISC_CELLS_PACKED_LEAN_KERNEL },
  { kind: "material", spec: BODY_DISC_EMISSIVE_LEAN_MATERIALS.interior },
  { kind: "material", spec: BODY_DISC_EMISSIVE_LEAN_MATERIALS.limb },
  { kind: "material", spec: SMOOTH_MESH_EMISSIVE_LEAN_MATERIAL },
  { kind: "material", spec: SMOOTH_MESH_EMISSIVE_LEAN_CLUSTER_MATERIAL },
  { kind: "material", spec: FIGURE_RESOLVE_LEAN_MATERIALS.emissive },
  { kind: "compute", spec: BODY_DISC_CELLS_EMISSIVE_LEAN_KERNEL },
  { kind: "compute", spec: BODY_DISC_CELLS_PACKED_EMISSIVE_LEAN_KERNEL },
];

/**
 * Perf-bodies-pass-3's lean forms of the lit bodies under every cut but the loops' alone
 * (`draw.ts`' `leanFormSpecs` and `leanCellKernel`): the classes' edges' shaping, the texels'
 * maturity, or both, compiled out, with or without the loops, each form's seven modules as
 * {@link LEAN_BODY_ENTRIES}' are, of the plain and the emissive forms. The smoke page compiles them
 * in part 26, alone, and their twins ({@link LEANER_TWIN_ENTRIES}) in parts 25 and 33, so that
 * parts 16, 29 and `twins` keep their watchdogs.
 */
export const LEANER_BODY_ENTRIES: ReadonlyArray<CatalogueEntry> = LEAN_CUTS.filter(
  (cuts) => cuts !== LEAN_CUT.loops,
).flatMap((cuts) =>
  (["plain", "emissive"] as const).flatMap((base): ReadonlyArray<CatalogueEntry> => {
    const specs = leanFormSpecs(base, cuts);
    return [
      { kind: "material", spec: specs.interior },
      { kind: "material", spec: specs.limb },
      { kind: "material", spec: specs.mesh },
      { kind: "material", spec: specs.meshCluster },
      { kind: "material", spec: specs.resolve },
      { kind: "compute", spec: leanCellKernel("per-cell", base, cuts) },
      { kind: "compute", spec: leanCellKernel("packed", base, cuts) },
    ];
  }),
);

/**
 * {@link LEANER_BODY_ENTRIES}' twins (perf-bodies-pass-3; `sourceTableEngine.ts`): their airless
 * twins, which an airless record of their cuts is drawn by, and their table-only twins, a body of
 * one band's. Apart from {@link AIRLESS_ENTRIES} and {@link TABLE_ONLY_ENTRIES}, whose parts
 * (`twins` and 16) stand near their watchdogs.
 */
export const LEANER_TWIN_ENTRIES: Readonly<
  Record<"airless" | "tableOnly", ReadonlyArray<CatalogueEntry>>
> = {
  airless: LEANER_BODY_ENTRIES.flatMap((entry): ReadonlyArray<CatalogueEntry> => {
    if (entry.kind === "material") {
      const spec = airlessMaterial(entry.spec);
      return spec === null ? [] : [{ ...entry, spec }];
    }
    if (entry.kind === "compute") {
      const spec = airlessKernel(entry.spec);
      return spec === null ? [] : [{ kind: "compute", spec }];
    }
    return [];
  }),
  tableOnly: LEANER_BODY_ENTRIES.flatMap((entry): ReadonlyArray<CatalogueEntry> => {
    if (entry.kind === "material") {
      const spec = tableOnlyMaterial(entry.spec);
      return spec === null ? [] : [{ ...entry, spec }];
    }
    if (entry.kind === "compute") {
      const spec = tableOnlyKernel(entry.spec);
      return spec === null ? [] : [{ kind: "compute", spec }];
    }
    return [];
  }),
};

/**
 * Plan R07's packed `disc cells` kernels (`GeometrySettings.discCells` `packed`), the plain one and
 * R08.T18.a's emissive, R08.T16.b's air and R08.T18.b's emissive-with-air forms, each with its
 * table-only twin (R08.T9.b's lever, `sourceTableEngine.ts`). The smoke page compiles them in part
 * 20, alone: the per-cell kernels' parts 1, 9 and 16 had no room for them, nor had part 17.
 */
export const PACKED_CELL_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  BODY_DISC_CELLS_PACKED_KERNEL,
  BODY_DISC_CELLS_PACKED_EMISSIVE_KERNEL,
  BODY_DISC_CELLS_PACKED_AIR_KERNEL,
  BODY_DISC_CELLS_PACKED_EMISSIVE_AIR_KERNEL,
].flatMap((spec): ReadonlyArray<CatalogueEntry> => {
  const twin = tableOnlyKernel(spec);
  const own: CatalogueEntry = { kind: "compute", spec };
  return twin === null ? [own] : [own, { kind: "compute", spec: twin }];
});

/**
 * Plan R11's decoration (R11.T2): its library and the detail textures' projection in their twin
 * (R11.T2.a), and the detail sets' four generator kernels (R11.T2.c). The smoke page compiles them
 * in part 25, beside their checks, so that no part near its watchdog grows.
 */
export const DECORATION_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "compute", spec: DECORATION_TWIN_KERNEL },
  ...DETAIL_KERNELS.map((spec): CatalogueEntry => ({ kind: "compute", spec })),
];

/**
 * Plan R11's decoration on the terrain (R11.T2.b; `terrainDecoration.ts`' `decoratedMaterialSpec`):
 * each form that shades the lit terrain on both vertex paths, decorated, which a session compiles
 * in the plain forms' place where its setting draws decoration: R10's lit material and its emissive
 * form, their interior patches' forms, both on the cluster path (plan R14, R14.T1.a, T2.a) and as
 * the edge patches' fins (R14.T1.g), the cloudy forms (R11.T7.b–c) and the visibility buffer's
 * resolve and its emissive form (R14.T2.d). Each draws its plain form's effect, its display name the
 * plain form's. The smoke page compiles them in its `decoration` part, alone, beside their checks.
 */
export const DECORATED_TERRAIN_ENTRIES: ReadonlyArray<CatalogueEntry> = [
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
].map((spec): CatalogueEntry => ({ kind: "material", spec: decoratedMaterialSpec(spec) }));

/**
 * Plan R11's authoritative rocks' high forms (R11.T4.b; Design note 21; `rockBedrock.wgsl`): their
 * lit draw and their resolve by the visibility buffer, decorated as the terrain's forms are, which
 * sample their ground's `Bedrock` set; each its plain form's effect. The smoke page compiles them in
 * its `decoration` part, beside the terrain's decorated forms.
 */
export const ROCK_BEDROCK_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  rockLitMaterialSpec(true),
  rockResolveMaterialSpec(true),
].map((spec): CatalogueEntry => ({ kind: "material", spec }));

/**
 * The decorated forms' twins (R11.T2.b), the rocks' high forms' among them (R11.T4.b): each one's
 * airless twin (plan R07, perf-bodies-pass) and table-only twin (R08.T9.b's lever), which
 * `SourceTableEngine` makes beside it as it does beside a plain form, catalogued apart from
 * {@link AIRLESS_ENTRIES} and {@link TABLE_ONLY_ENTRIES} so that the smoke page compiles them in
 * the `decoration` part, not in the twins' part or part 16.
 */
export const DECORATED_TWIN_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...DECORATED_TERRAIN_ENTRIES,
  ...ROCK_BEDROCK_ENTRIES,
].flatMap((entry): ReadonlyArray<CatalogueEntry> => {
  if (entry.kind !== "material") {
    return [];
  }
  return [airlessMaterial(entry.spec), tableOnlyMaterial(entry.spec)].flatMap(
    (spec): ReadonlyArray<CatalogueEntry> => (spec === null ? [] : [{ kind: "material", spec }]),
  );
});

/**
 * Plan R11's decoration on the terrain (R11.T2.b) as the smoke page's `decoration` part compiles it:
 * the decorated forms, the rocks' high forms (R11.T4.b), their twins, and the decorated hook's twin kernel
 * (`terrainDecorationTwin.ts`), which holds the hook to its reference.
 */
export const TERRAIN_DECORATION_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...DECORATED_TERRAIN_ENTRIES,
  ...ROCK_BEDROCK_ENTRIES,
  ...DECORATED_TWIN_ENTRIES,
  { kind: "compute", spec: TERRAIN_DECORATION_TWIN_KERNEL },
];

/**
 * The engine's ID target's own forms (plan R14, R14.T2.b; `idTarget.ts`): the writer into
 * `r32uint`, and the reader of a `texture_2d<u32>` into the scene's `rgba16float`.
 */
const ID_TARGET_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: ID_WRITE_MATERIAL, targets: ["r32uint"] },
  { kind: "material", spec: ID_READ_MATERIAL },
];

/**
 * R08.T9.b's lever's table-only twins (`sourceTableEngine.ts`): each lit material and `disc cells`
 * kernel of the entries before them with `surfaceLighting.wgsl`'s `SOURCE_TABLE_ONLY` set, which a
 * lit body of one band is drawn by. The smoke page compiles them in part 16, the lightest.
 */
export const TABLE_ONLY_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...TERRAIN_ENTRIES,
  ...LIT_BODY_ENTRIES,
  ...THERMAL_ENTRIES,
  ...DISC_AIR_ENTRIES,
  ...DISC_EMISSIVE_AIR_ENTRIES,
  ...LEAN_BODY_ENTRIES,
].flatMap((entry): ReadonlyArray<CatalogueEntry> => {
  if (entry.kind === "material") {
    const spec = tableOnlyMaterial(entry.spec);
    return spec === null ? [] : [{ ...entry, spec }];
  }
  // The table's own build and the lit-body probe bind no body's table where a twin would stand in.
  if (entry.kind === "compute" && entry.spec.name.startsWith("BODY DISC CELLS")) {
    const spec = tableOnlyKernel(entry.spec);
    return spec === null ? [] : [{ kind: "compute", spec }];
  }
  return [];
});

/**
 * The entries plan R07's airless twins are made of (perf-bodies-pass; `sourceTableEngine.ts`):
 * each lit material and `disc cells` kernel, per cell and packed, of the plain and emissive forms,
 * which a lit body without an atmosphere is drawn by; the air forms' records carry their air. And
 * plan R11's lit passes, each of which binds a body's tables and is drawn by its twin wherever those
 * are `createAirlessTables`' zeros: the clouds' layer and volume and the lit terrain's cloudy forms
 * (R11.T7.b–c), the far and near seas (R11.T8.b–c), which a sea whose air the frame does not draw
 * is lit through, and their cloudy forms (R11.T7.c), the rocks' lit draw and their resolve by the
 * visibility buffer (R11.T4.b, R14.T5.e), which an airless body's ground carries, and the decorative
 * scatter's pebbles on each vertex path (R11.T6.a), which the lit terrain's `shade_terrain` shades
 * over that ground.
 */
const AIRLESS_SOURCES: ReadonlyArray<CatalogueEntry> = [
  ...TERRAIN_ENTRIES,
  ...LIT_BODY_ENTRIES,
  ...THERMAL_ENTRIES,
  { kind: "compute", spec: BODY_DISC_CELLS_PACKED_KERNEL },
  { kind: "compute", spec: BODY_DISC_CELLS_PACKED_EMISSIVE_KERNEL },
  // Perf-bodies-pass-2's lean forms, which an airless lean record is drawn by.
  ...LEAN_BODY_ENTRIES,
  ...CLOUD_ENTRIES,
  { kind: "material", spec: OCEAN_FAR_PASS_MATERIAL },
  { kind: "material", spec: OCEAN_NEAR_PASS_MATERIAL },
  // Both seas' cloudy forms (R11.T7.c), which bind the same tables.
  { kind: "material", spec: OCEAN_FAR_CLOUD_PASS_MATERIAL },
  { kind: "material", spec: OCEAN_NEAR_CLOUD_PASS_MATERIAL },
  { kind: "material", spec: rockLitMaterialSpec() },
  { kind: "material", spec: rockResolveMaterialSpec() },
  ...Object.values(PEBBLE_MATERIALS).map((spec): CatalogueEntry => ({ kind: "material", spec })),
];

/**
 * Plan R07's airless twins (perf-bodies-pass; `sourceTableEngine.ts`): each of
 * {@link AIRLESS_SOURCES}' lit materials and `disc cells` kernels with `surfaceLighting.wgsl`'s
 * `AIRLESS_ONLY` set. The smoke page compiles them in its `twins` part, beside their checks.
 */
export const AIRLESS_ENTRIES: ReadonlyArray<CatalogueEntry> = AIRLESS_SOURCES.flatMap(
  (entry): ReadonlyArray<CatalogueEntry> => {
    if (entry.kind === "material") {
      const spec = airlessMaterial(entry.spec);
      return spec === null ? [] : [{ ...entry, spec }];
    }
    // The lit-body probe binds no body's table where a twin would stand in.
    if (entry.kind === "compute" && entry.spec.name.startsWith("BODY DISC CELLS")) {
      const spec = airlessKernel(entry.spec);
      return spec === null ? [] : [{ kind: "compute", spec }];
    }
    return [];
  },
);

/**
 * R08.T8.e's table's table-only twins of the thin read's marches (`hillaire.ts`'s
 * `MARCH_TABLE_ONLY_KERNELS`): each march a view's frame dispatches with a body of one band's
 * sources' table bound, its sliced lookup a step compiled out (`sourceTableEngine.ts`). The smoke
 * page compiles them in a part of their own (`smoke/page.ts`), for the watchdog of the part that
 * compiles the rest.
 */
export const MARCH_TABLE_ONLY_ENTRIES: ReadonlyArray<CatalogueEntry> = MARCH_TABLE_ONLY_KERNELS.map(
  (spec): CatalogueEntry => ({ kind: "compute", spec }),
);

/**
 * Plan R11's ocean (R11.T8.b to T8.d): `oceanFar.wgsl`, the far ocean's library, inside its probe
 * kernel, as R07's lit-body library is held, the `ocean` pass's far sea (`oceanPass.wgsl`), which
 * draws it, its near sea (`oceanNear.wgsl`, with the shoreline's library, `shoreline.wgsl`), the
 * scene's depth copy the near sea reads, and both seas' cloudy forms (R11.T7.c). The smoke page
 * compiles them in part 27 with their checks (`smoke/ocean.ts`), not in part 1, for that part's
 * watchdog.
 */
export const OCEAN_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "compute", spec: OCEAN_FAR_PROBE },
  { kind: "material", spec: OCEAN_FAR_PASS_MATERIAL },
  // R11.T8.c's near sea and the copy of the scene's depth it reads.
  { kind: "material", spec: OCEAN_NEAR_PASS_MATERIAL },
  { kind: "material", spec: OCEAN_DEPTH_COPY_MATERIAL, targets: ["r32uint"] },
  // Both seas' cloudy forms, lit beneath their body's clouds (R11.T7.c, `ocean/oceanClouds.ts`).
  { kind: "material", spec: OCEAN_FAR_CLOUD_PASS_MATERIAL },
  { kind: "material", spec: OCEAN_NEAR_CLOUD_PASS_MATERIAL },
];

/**
 * Plan R14's instance path (R14.T5.d): the instance cull of the particles, the instances' cull
 * above the cluster cull and the survivors' fold, and the test scene's placement and particles
 * (`clusters/instanceScene.ts`). The smoke page compiles them in part 29, alone, beside their
 * group's checks.
 */
export const INSTANCE_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...[
    INSTANCE_CULL_KERNEL,
    INSTANCE_COMPACT_KERNEL,
    INSTANCE_FOLD_KERNEL,
    INSTANCE_TEST_PLACE_KERNEL,
  ].map((spec): CatalogueEntry => ({ kind: "compute", spec })),
  { kind: "material", spec: PARTICLE_TEST_MATERIAL },
];

/**
 * Plan R11's authoritative rocks (R11.T4.b; plan R14, R14.T5.c, T5.e and T6.c): their lit draw and
 * their wireframe's on the cluster path, their ID raster and resolve by the visibility buffer, and
 * their casters into the shadow cascades, without `unclippedDepth` as the terrain's casters here
 * (`surface/scatter/rockMaterial.ts`). Their high forms are {@link ROCK_BEDROCK_ENTRIES}. The smoke page compiles them in part 33, alone, beside their
 * group's checks.
 */
export const ROCK_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  { kind: "material", spec: rockLitMaterialSpec() },
  { kind: "material", spec: rockWireMaterialSpec() },
  { kind: "material", spec: rockIdMaterialSpec(), targets: ["r32uint"] },
  { kind: "material", spec: rockResolveMaterialSpec() },
  { kind: "material", spec: rockCasterMaterialSpec(false), targets: ["depth-only"] },
];

/**
 * Plan R11's decorative scatter (R11.T6.a): the pebbles' placement on each vertex path, the cull's
 * twin, and the pebbles' materials with their table-only twins (R08.T9.b's lever, which
 * `SourceTableEngine` makes beside a lit material at its first one-band draw). The smoke page
 * compiles them in its `scatter` part, alone, beside their group's checks.
 */
export const SCATTER_ENTRIES: ReadonlyArray<CatalogueEntry> = [
  ...[...Object.values(PEBBLE_KERNELS), SCATTER_CULL_TWIN_KERNEL].map((spec): CatalogueEntry => ({
    kind: "compute",
    spec,
  })),
  ...Object.values(PEBBLE_MATERIALS).flatMap((spec): ReadonlyArray<CatalogueEntry> => {
    const tableOnly = tableOnlyMaterial(spec);
    return tableOnly === null
      ? [{ kind: "material", spec }]
      : [
          { kind: "material", spec },
          { kind: "material", spec: { ...tableOnly, displayName: `${spec.displayName} TABLE` } },
        ];
  }),
];

/** Every shader the engine can create; later plans add theirs here. */
export const WGSL_CATALOGUE: ReadonlyArray<CatalogueEntry> = [
  ...TWIN_ENTRIES,
  ...ID_TARGET_ENTRIES,
  ...WIREFRAME_ENTRIES,
  ...ATMOSPHERE_TABLE_ENTRIES,
  ...POST_ENTRIES,
  ...ATMOSPHERE_VIEW_ENTRIES,
  ...ATMOSPHERE_ONE_BAND_ENTRIES,
  ...ATMOSPHERE_LIMB_ENTRIES,
  ...ATMOSPHERE_THICK_ENTRIES,
  ...ATMOSPHERE_THICK_LEVER_ENTRIES,
  ...ATMOSPHERE_THERMAL_ENTRIES,
  ...ATMOSPHERE_DECK_ENTRIES,
  ...TERRAIN_ENTRIES,
  ...DECORATION_ENTRIES,
  ...SPLAT_ENTRIES,
  ...LIT_BODY_ENTRIES,
  ...THERMAL_ENTRIES,
  ...DISC_AIR_ENTRIES,
  ...DISC_EMISSIVE_AIR_ENTRIES,
  ...PACKED_CELL_ENTRIES,
  ...LEAN_BODY_ENTRIES,
  ...LEANER_BODY_ENTRIES,
  ...SKY_ENTRIES,
  ...TABLE_ONLY_ENTRIES,
  ...AIRLESS_ENTRIES,
  ...LEANER_TWIN_ENTRIES.airless,
  ...LEANER_TWIN_ENTRIES.tableOnly,
  ...MARCH_TABLE_ONLY_ENTRIES,
  ...CLOUD_ENTRIES,
  ...RING_ENTRIES,
  ...OCEAN_ENTRIES,
  ...INSTANCE_ENTRIES,
  ...ROCK_ENTRIES,
  ...SCATTER_ENTRIES,
  ...TERRAIN_DECORATION_ENTRIES,
];
