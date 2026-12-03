/**
 * The terrain pass's GPU resources (plan R05, R05.T11.a, Design notes 4, 5 and 10): the shared
 * index mesh, the slot layout's storage buffers and normals atlas, the per-slot records, and the
 * per-frame instance, contact and indirect buffers, all made through R01's adapter.
 *
 * @remarks
 * The slot count and every field's bytes come from T8's {@link SlotLayout}, never recomputed here
 * but for the count's clamp past a binding, below. What the device can hold is read from
 * `engine.capabilities`, the device's own limits
 * (decisions-r06-r07.md item 7): where a storage field of the setting's path at its own slot count
 * does not fit one storage binding, the layout keeps that slot count on `FaceDifferences`, clamped
 * to the binding's ceiling where it still does not fit (decision-r10-t14b-constants §4), and
 * {@link TerrainLayout.fallback} says so, for the results file and the label. After a device
 * loss the engine's restore makes every handle anew, so the layout is derived again from the
 * rebuilt device's limits and every slot's contents are gone; {@link TerrainResources.onRebuilt}
 * tells the owner of the cache to start again.
 *
 * A lit layout (R10.T10.b, `slotLayout.ts`' `TerrainShading`) adds each slot's class weights and
 * class laws, with its maturity codes and nodes where its bake has them (R10.T1.c), the frame's
 * lights (`terrainMaterial.ts`' `packTerrainLighting`) and the terrain's
 * phase table, whose rows (`TerrainPhaseRows`) the slots' class laws name: kept across a device
 * restore, so that a row's index never changes, and uploaded again whenever one is added. It also
 * holds each slot's survey mask and draws the lit material's own mesh, whose skirts and fins join
 * the terrain to the reference surface at the survey's edge (R10.T10.c, Design note 12).
 *
 * A wireframe layout (plan R10, R10.T11) holds each slot's heights, offsets on their path and
 * survey mask alone, with no normals atlas, and draws the lit material's mesh, whose skirts and fins
 * join the terrain's depth to the body's occluder at the survey's edge; each of its views has its
 * phases' buffer too (`WirePhaseRecords`), which its contours and graticule read.
 *
 * Each view that draws the terrain has its own frame buffers (plan R10, R10.T16.b): its instance,
 * contact and indirect buffers and, on a lit layout, its lights, made at its first frame and
 * released when it leaves ({@link TerrainResources.releaseView}); {@link DEFAULT_TERRAIN_VIEW}'s go
 * by R05's names and with the resources. On the high setting a view whose body takes its shadow
 * cascades also has four caster instance buffers (plan R10, R10.T9.b;
 * {@link TerrainResources.casterBuffers}), made at its first caster frame and released with its
 * other buffers. {@link TerrainResources.dispose} releases every handle the
 * resources made, so that a pass disposed while the engine lives leaves nothing behind
 * (decision-r10-t16-contracts §1); after a device loss the old handles are released first, which
 * `ResilientEngine` drops, as they went with the lost device.
 */

import { PHASE_TABLE_SAMPLES } from "../../appearance/law";
import { ClusterBuckets } from "../../clusters/buckets";
import { CLUSTER_RECORD_BYTES, type ClusterShape } from "../../clusters/record";
import { COMPACT_TEMPLATES } from "../../clusters/compact";
import {
  FIN_LINES,
  TERRAIN_BLOCKS,
  TERRAIN_CLUSTERS_PER_PAGE,
  TERRAIN_FIN_CLUSTERS,
  TERRAIN_HEAD_CLUSTERS,
  TERRAIN_PAGE_CLUSTERS,
  type TerrainOpaqueBlocks,
  writeTerrainClusterRecords,
} from "../../clusters/terrain";
import { terrainClusterMesh } from "../../clusters/templates";
import { RESOLVE_SCREEN_MESH } from "../../clusters/resolve";
import { deindexedClusterMesh } from "../../clusters/visibility";
import { packPhaseFactorRows } from "../../appearance/litBodyProbe";
import { BUFFER_USAGE, TEXTURE_USAGE } from "../../engine/gpuFlags";
import { type GpuCapabilities, MAX_TEXTURE_ARRAY_LAYERS } from "../../engine/platform";
import type {
  BufferHandle,
  MeshHandle,
  MeshSpec,
  RenderEngine,
  TextureHandle,
} from "../../engine/types";
import type { TerrainSettings, TerrainVertexPath } from "../../quality/qualitySetting";
import type { SpheroidFigure } from "../../atmosphere/hillaire";
import { bindingCeilingSlots } from "../cacheBudget";
import type { PatchKey } from "../patchKey";
import { type PlanetGeometry, planetGeometry } from "../planet";
import type { CascadeIndex } from "../shadows/cascadeShadow";
import {
  CLASS_LAWS_BYTES,
  CLASS_MATURITY_BYTES,
  CLASS_NODES_BYTES,
  CLASS_WEIGHTS_BYTES,
  DOUBLE_NORMALS_PER_SIDE,
  HORIZON_FAR_SIDE,
  HORIZON_MAP_BYTES,
  HORIZON_WORDS_PER_TEXEL,
  MIN_SLOTS,
  PATCH_VERTICES_PER_SIDE,
  type SlotFieldName,
  type SlotLayout,
  slotLayout,
  SURVEY_CELL_CODE_BYTE,
  SURVEY_MASK_BYTES,
  TERRAIN_SHADING_TRAITS,
  type TerrainShading,
  terrainSlotLayout,
  NORMALS_GUTTER_TEXELS,
} from "../slotLayout";
import {
  classRowLaw,
  PHASE_LAW,
  packClassLaws,
  packClassNodes,
  packTerrainLighting,
  paletteEdgeKeys,
  paletteMeltSlots,
  TERRAIN_LIGHT_BUFFER_ROWS,
  type TerrainLighting,
  TerrainPhaseRows,
} from "../terrainMaterial";
import type { TerrainLayers } from "../workers/messages";
import type { Vec3 } from "../../../geometry/vec3";
import {
  CONTACTS_HEADER_BYTES,
  CONTACT_RECORD_BYTES,
  type ContactRecords,
  INSTANCE_RECORD_BYTES,
  type InstanceRecords,
  MAX_CONTACTS,
  patchTerms,
  SLOT_PAD_OFFSET_BYTES,
  SLOT_RECORD_BYTES,
  WIRE_PHASE_RECORD_BYTES,
  type WirePhaseRecords,
  writeSlotRecord,
} from "./uniforms";

/** Quads along a patch's side. */
const QUADS = PATCH_VERTICES_PER_SIDE - 1;
/** The grid's vertices, (x, y) at `65 y + x`. */
export const GRID_VERTICES = PATCH_VERTICES_PER_SIDE * PATCH_VERTICES_PER_SIDE;
/** The skirts' vertices: 65 along each of the four edges, after the grid's. */
export const SKIRT_VERTICES = 4 * PATCH_VERTICES_PER_SIDE;

/** The staged scope's label of a bake's upload (`RenderEngine.stagedWrites`). */
export const TERRAIN_UPLOAD_LABEL = "terrain upload";

/** The staged scope's label of a refined normals tile's upload. */
export const TERRAIN_NORMALS_LABEL = "terrain normals upload";

/** Bytes of a horizon map's far field: 9 × 9 points of four `u32` words. */
const HORIZON_FAR_BYTES = HORIZON_FAR_SIDE * HORIZON_FAR_SIDE * HORIZON_WORDS_PER_TEXEL * 4;
/** Indices of the grid's triangles: 64 × 64 quads of two. */
export const GRID_INDICES = QUADS * QUADS * 6;
/** Indices of the shared mesh: the grid's and the skirts' 4 × 64 quads. */
export const PATCH_INDICES = GRID_INDICES + 4 * QUADS * 6;
/** Bytes of `drawIndexedIndirect`'s arguments: five `u32`. */
export const INDIRECT_ARGS_BYTES = 20;

/**
 * What each vertex of the lit material's mesh is ({@link litPatchMeshData}), carried in its
 * `position` attribute's z and, for the first vertex of each triangle, its draw's flat `kind`
 * (`terrainLit.wgsl`): a grid vertex; the foot of an edge's skirt, at min(h − f, 0), f the skirt
 * depth or 1 m where that is more (`skirtFoot.ts`), R05's skirt hung to the datum as well above
 * the datum; the head of an edge's skirt, at max(h, 0), which rises to the datum from ground below
 * it; and the datum's foot of a fin along a column (x constant) or a row (y constant) inside the
 * patch, at the datum (R10.T10.c, Design note 12).
 */
export const LIT_VERTEX_CODE = {
  grid: 0,
  skirtFoot: 1,
  skirtHead: 2,
  columnFin: 4,
  rowFin: 5,
} as const;

/**
 * The columns (x) and rows (y) inside a patch that carry a fin at the survey edge (R10.T10.c): every
 * sixteenth, so that a coarse cell's edge has its skirt in every patch down to two levels coarser
 * than the coarse field, where a cell spans 16 quads.
 */
export const SURVEY_FIN_LINES: ReadonlyArray<number> = FIN_LINES;

/** The fins' datum vertices: 65 along each fin line, columns then rows. */
const FIN_VERTICES = 2 * SURVEY_FIN_LINES.length * PATCH_VERTICES_PER_SIDE;

/**
 * Indices of the lit material's mesh: the shared mesh's, the skirts' heads' 4 × 64 quads, and the
 * fins' 6 × 64 quads, each in both windings.
 */
export const LIT_PATCH_INDICES =
  PATCH_INDICES + 4 * QUADS * 6 + 2 * SURVEY_FIN_LINES.length * QUADS * 12;

/**
 * Indices of an interior patch's mesh (plan R14, R14.T1.a; {@link litInteriorMeshData}): the lit
 * mesh's grid and its skirts' foot strips, 8,704 triangles of its 10,752, without the skirt heads
 * and fins that a patch with no unsurveyed vertex collapses or discards whole.
 */
export const LIT_INTERIOR_INDICES = GRID_INDICES + 4 * QUADS * 6;

/** Terrain's cluster mesh and its eight templates (plan R14, R14.T1.b), made once. */
export const TERRAIN_CLUSTER_MESH = terrainClusterMesh();

/**
 * Terrain's cluster mesh de-indexed (plan R14, R14.T2.c; `clusters/visibility.ts`'
 * `deindexedClusterMesh`), which the visibility buffer's ID raster draws the lit pass's buckets with
 * on a device without `primitive-index`, made once.
 */
export const TERRAIN_CLUSTER_ID_MESH = deindexedClusterMesh(
  TERRAIN_CLUSTER_MESH,
  "terrain cluster ids",
);

/**
 * The texel of a view's resolve frame (plan R14, R14.T2.d; {@link TerrainResources.resolveFrame})
 * that holds its contacts' count, after its lights' rows; two texels a contact follow it, its centre
 * and held radius, then its ramp (`resolveTerrain.wgsl`'s `RESOLVE_CONTACTS_TEXEL`).
 */
export const RESOLVE_CONTACTS_TEXEL = TERRAIN_LIGHT_BUFFER_ROWS;

/** A resolve frame's texels: the lights' rows, the contacts' count and {@link MAX_CONTACTS} contacts. */
export const RESOLVE_FRAME_TEXELS = RESOLVE_CONTACTS_TEXEL + 1 + 2 * MAX_CONTACTS;

/** The shadow cascades' passes of a view's cluster buckets (plan R14, R14.T1.b), the first four. */
export const CLUSTER_CASTER_PASSES = 4;

/** The overlay's terrain depth's pass of a view's cluster buckets (plan R14, R14.T1.e), the fifth. */
export const CLUSTER_OVERLAY_PASS = CLUSTER_CASTER_PASSES;

/**
 * The lit pass's pass of a view's cluster buckets (plan R14, R14.T2.a), the sixth: the cull's
 * ordered camera pass, its buckets written by the stable compaction (`clusters/compact.ts`).
 */
export const CLUSTER_LIT_PASS = CLUSTER_OVERLAY_PASS + 1;

/**
 * The two-pass occlusion's late pass of a view's cluster buckets (plan R14, R14.T3.d), the seventh:
 * the lit pass's clusters the early pass did not draw and the depth pyramid does not refuse, drawn
 * after the first raster, its buckets written by the stable compaction as the lit pass's are.
 */
export const CLUSTER_LIT_LATE_PASS = CLUSTER_LIT_PASS + 1;

/**
 * The passes a view's cluster buckets hold: the cascades', the overlay's, the lit pass's and the
 * occlusion's late pass's.
 */
export const CLUSTER_PASSES = CLUSTER_LIT_LATE_PASS + 1;

/**
 * Bytes of a slot's cluster visibility (plan R14, R14.T3.d): a bit a cluster, its last frame's in
 * the occlusion's late pass, in whole `u32`s, as `clusterCull.wgsl`'s `history` reads them.
 */
export const CLUSTER_HISTORY_SLOT_BYTES = 4 * Math.ceil(TERRAIN_PAGE_CLUSTERS / 32);

/** A slot's cleared visibility (plan R14, R14.T3.d). */
const NO_HISTORY = new Uint8Array(CLUSTER_HISTORY_SLOT_BYTES);

/**
 * Bytes of a slot's cluster records: its patch's 96 blocks and strips (plan R14, R14.T1.b) and its
 * 20 fin clusters (R14.T1.g).
 */
export const CLUSTER_RECORDS_SLOT_BYTES = TERRAIN_PAGE_CLUSTERS * CLUSTER_RECORD_BYTES;

/** Bytes of an interior record's cull input: its passes' mask and its error unit, two `u32`. */
export const CULL_INPUT_BYTES = 8;

/**
 * The rows a lit layout's phase table is first made with: row 0 and the three laws at L(0) = 1 and
 * 0, which most bodies' materials share; it doubles as rows are added.
 */
const LIT_TABLE_ROWS = 4;

/**
 * The view whose frame buffers go by R05's names (`terrain instances` and the rest): the descent
 * spike's one view, `TerrainPass.frame`'s (R10.T16.b). The empty string, which no `ViewId` is
 * (`viewId` refuses it), so that it never meets a view of `VIEW`'s; its buffers are made at its
 * first frame, as every other view's are (the batch review's C4).
 */
export const DEFAULT_TERRAIN_VIEW = "";

/** The texture format of the normals atlas: an octahedral pair as two half floats. */
export const NORMALS_FORMAT = "rg16float";

/** Where the normals of each slot sit in the layered atlas. */
export interface NormalsAtlasLayout {
  /** Normal samples along a tile's side: 65 at the mesh's resolution, 129 at twice it. */
  readonly samplesPerSide: number;
  /** Texels along a tile's side as stored, the gutter on both sides included. */
  readonly tileTexels: number;
  /** Tiles across a layer. */
  readonly columns: number;
  /** Tiles down a layer. */
  readonly rows: number;
  /** Array layers, each `widthTexels` × `heightTexels`. */
  readonly layers: number;
  /** Slots a layer holds: slot s is in layer ⌊s ÷ tilesPerLayer⌋. */
  readonly tilesPerLayer: number;
  readonly widthTexels: number;
  readonly heightTexels: number;
}

/** A tile's stored corner, its gutter included, in texels and its layer. */
export interface AtlasTile {
  readonly x: number;
  readonly y: number;
  readonly layer: number;
}

/**
 * The atlas for `slots` tiles of `samplesPerSide` normals with their gutter, within a device whose
 * 2D textures are at most `maxDimensionTexels` on a side and whose arrays hold at most
 * `maxLayers`.
 *
 * @remarks
 * Layers are made only when one layer cannot hold every tile, and the tiles are spread evenly over
 * them, so that the texels beyond the tiles' own bytes (the last row's spare tiles) stay under one
 * row a layer. The high setting's 1,962 spike slots of 131² fit one layer of 8,122 × 4,192, on
 * its `FaceDifferences` fallback too, which keeps their count; 3,904 tiles take two layers under
 * WebGPU's default 8,192.
 *
 * @throws Error if the tiles do not fit `maxLayers` layers.
 */
export function normalsAtlasLayout(
  samplesPerSide: number,
  slots: number,
  maxDimensionTexels: number,
  maxLayers: number,
): NormalsAtlasLayout {
  const refusal = atlasRefusal(samplesPerSide, slots, maxDimensionTexels, maxLayers);
  if (refusal !== null) {
    throw new Error(refusal);
  }
  const tileTexels = samplesPerSide + 2 * NORMALS_GUTTER_TEXELS;
  const perSide = Math.floor(maxDimensionTexels / tileTexels);
  const layers = Math.ceil(slots / (perSide * perSide));
  const tilesPerLayer = Math.ceil(slots / layers);
  const columns = Math.min(perSide, tilesPerLayer);
  const rows = Math.ceil(tilesPerLayer / columns);
  return {
    samplesPerSide,
    tileTexels,
    columns,
    rows,
    layers,
    tilesPerLayer,
    widthTexels: columns * tileTexels,
    heightTexels: rows * tileTexels,
  };
}

/** Why {@link normalsAtlasLayout} cannot place its tiles, or `null` where it can. */
function atlasRefusal(
  samplesPerSide: number,
  slots: number,
  maxDimensionTexels: number,
  maxLayers: number,
): string | null {
  const tileTexels = samplesPerSide + 2 * NORMALS_GUTTER_TEXELS;
  const perSide = Math.floor(maxDimensionTexels / tileTexels);
  const layers = Math.ceil(slots / (perSide * perSide));
  return perSide < 1 || layers > maxLayers
    ? `${slots} normal tiles of ${tileTexels}² texels do not fit ${maxLayers} layers of ${maxDimensionTexels}²`
    : null;
}

/** The stored corner of `slot`'s tile in `atlas`. */
export function atlasTile(atlas: NormalsAtlasLayout, slot: number): AtlasTile {
  const layer = Math.floor(slot / atlas.tilesPerLayer);
  const within = slot - layer * atlas.tilesPerLayer;
  const column = within % atlas.columns;
  const row = Math.floor(within / atlas.columns);
  return { x: column * atlas.tileTexels, y: row * atlas.tileTexels, layer };
}

/** The device limits the layout is fitted to: `GpuCapabilities`' own. */
export type TerrainLimits = Pick<
  GpuCapabilities,
  "maxStorageBufferBindingSize" | "maxBufferSize" | "maxTextureDimension2D"
>;

/** What every {@link TerrainLayout} holds, whatever its shading. */
export interface TerrainLayoutFields {
  /** The vertex path the device can hold: the setting's, or `face-differences` on a fallback. */
  readonly vertexPath: TerrainVertexPath;
  /**
   * `binding-limit` when a storage field of the setting's path at its own slot count exceeds the
   * device's storage-binding or buffer limit (decisions-r06-r07.md item 7), so that the layout
   * changed path to `face-differences`, clamped its slot count to the binding's ceiling, or both
   * (decision-r10-t14b-constants §4); else `none`.
   */
  readonly fallback: "none" | "binding-limit";
  /**
   * The setting's own slot count, over its cache budget on its own path, before any fallback:
   * {@link TerrainLayoutFields.slots}' count wherever the fallback is `none`, and at least it on a
   * fallback.
   */
  readonly requestedSlotCount: number;
  /**
   * T8's layout for {@link TerrainLayoutFields.vertexPath}: over the setting's cache budget, or on
   * a fallback over the bytes of the slots it keeps, the setting's own count or the binding's
   * ceiling, the fewer. Every reader of the layout's slots (the cache, the selection's budget, the
   * normals atlas, the per-slot and per-frame buffers) takes its count.
   */
  readonly slots: SlotLayout;
}

/** The layout of R05's spike shading or R10's lit material, whose slots hold normals. */
export interface NormalsTerrainLayout extends TerrainLayoutFields {
  /** R05's spike shading, or R10's lit material with its fields. */
  readonly shading: "spike" | "lit";
  /** Where each slot's normals sit. */
  readonly atlas: NormalsAtlasLayout;
}

/** The wireframe's layout (R10.T11): its heights, offsets and survey mask, and no normals. */
export interface WireTerrainLayout extends TerrainLayoutFields {
  /** The wireframe's depth with its contours. */
  readonly shading: "wire";
  /** No atlas: the wireframe's slots hold no normals. */
  readonly atlas: null;
}

/** A setting's terrain layout on one device, by how its patches are shaded. */
export type TerrainLayout = NormalsTerrainLayout | WireTerrainLayout;

/**
 * A layout's normals atlas, for the callers that draw with it: R05's spike shading and R10's lit
 * material, which never hold the wireframe's layout.
 *
 * @throws Error for the wireframe's layout, which holds no normals (R10.T11).
 */
export function normalsAtlasOf(layout: TerrainLayout): NormalsAtlasLayout {
  if (layout.shading === "wire") {
    throw new Error("the wireframe's terrain layout holds no normals atlas");
  }
  return layout.atlas;
}

/** The bytes a storage-buffer field takes over every slot. */
function fieldBufferBytes(layout: SlotLayout, bytesPerSlot: number): number {
  return bytesPerSlot * layout.slotCount;
}

/**
 * The bytes one storage buffer may take on the device, bound whole: the lesser of its
 * storage-binding and buffer limits.
 */
function storageBindingBytes(limits: TerrainLimits): number {
  return Math.min(limits.maxStorageBufferBindingSize, limits.maxBufferSize);
}

/**
 * The terrain layout of `terrain` on a device with `limits`.
 *
 * @remarks
 * The setting's path at its own slot count wherever every storage field binds; else
 * `face-differences` at that count, clamped to the binding's ceiling where a field still does not
 * bind (decision-r10-t14b-constants §4): {@link TerrainLayout.fallback} and
 * {@link TerrainLayout.requestedSlotCount} record it.
 *
 * @throws Error if fewer than {@link MIN_SLOTS} slots bind on `face-differences`, or the atlas
 * does not fit the device, which no adapter meeting WebGPU's default limits does at either
 * setting's budget.
 */
export function terrainLayout(
  terrain: TerrainSettings,
  limits: TerrainLimits,
  shading: TerrainShading = "spike",
): TerrainLayout {
  const fitted = fitLayout(terrain, limits, shading);
  if (typeof fitted === "string") {
    throw new Error(fitted);
  }
  return fitted;
}

/**
 * {@link terrainLayout}, or `null` where the device holds no layout of `terrain`, which is then
 * refused (R10.T14.d: the session compiles no material of a layout no pass can be made on).
 */
export function fittedTerrainLayout(
  terrain: TerrainSettings,
  limits: TerrainLimits,
  shading: TerrainShading = "spike",
): TerrainLayout | null {
  const fitted = fitLayout(terrain, limits, shading);
  return typeof fitted === "string" ? null : fitted;
}

/**
 * {@link terrainLayout}'s layout, or why the device refuses it: decision-r10-t14b-constants §4's
 * fit, the setting's path at its own slot count where it binds, else `face-differences` at that
 * count, clamped to that path's binding ceiling (`cacheBudget.ts`' {@link bindingCeilingSlots}).
 */
function fitLayout(
  terrain: TerrainSettings,
  limits: TerrainLimits,
  shading: TerrainShading,
): TerrainLayout | string {
  const own = terrainSlotLayout(terrain, shading);
  const requestedSlotCount = own.slotCount;
  const bindingBytes = storageBindingBytes(limits);
  let slots = own;
  let vertexPath = terrain.vertexPath;
  let fallback: TerrainLayout["fallback"] = "none";
  if (requestedSlotCount > bindingCeilingSlots(own.fields, bindingBytes)) {
    // Item 7's "keeping the slot budget": the fallback holds the setting's slots, and so its draw
    // budget, rather than as many as its bytes would give.
    vertexPath = "face-differences";
    fallback = "binding-limit";
    const path = terrainSlotLayout({ ...terrain, vertexPath }, shading);
    const slotCount = Math.min(requestedSlotCount, bindingCeilingSlots(path.fields, bindingBytes));
    if (slotCount < MIN_SLOTS) {
      return `the lesser of the device's storage-binding and buffer limits, ${bindingBytes} B, holds ${slotCount} of the terrain's slots on ${vertexPath}, fewer than ${MIN_SLOTS}`;
    }
    slots = slotLayout(path.fields, slotCount * path.bytesPerSlot);
  }
  if (shading === "wire") {
    return { shading, vertexPath, fallback, requestedSlotCount, slots, atlas: null };
  }
  let samplesPerSide: number;
  switch (terrain.normals) {
    case "double":
      samplesPerSide = DOUBLE_NORMALS_PER_SIDE;
      break;
    case "mesh":
      samplesPerSide = PATCH_VERTICES_PER_SIDE;
      break;
  }
  const refusal = atlasRefusal(
    samplesPerSide,
    slots.slotCount,
    limits.maxTextureDimension2D,
    MAX_TEXTURE_ARRAY_LAYERS,
  );
  if (refusal !== null) {
    return refusal;
  }
  const atlas = normalsAtlasLayout(
    samplesPerSide,
    slots.slotCount,
    limits.maxTextureDimension2D,
    MAX_TEXTURE_ARRAY_LAYERS,
  );
  return { shading, vertexPath, fallback, requestedSlotCount, slots, atlas };
}

/** A patch edge, anticlockwise from y = 0: 0 is y = 0, 1 is x = 64, 2 is y = 64, 3 is x = 0. */
type Edge = 0 | 1 | 2 | 3;

const EDGES: ReadonlyArray<Edge> = [0, 1, 2, 3];

/** The grid vertex (x, y) that is the `k`-th of each edge, taken anticlockwise. */
const EDGE_VERTEX: Readonly<Record<Edge, (k: number) => readonly [number, number]>> = {
  0: (k) => [k, 0],
  1: (k) => [QUADS, k],
  2: (k) => [QUADS - k, QUADS],
  3: (k) => [0, QUADS - k],
};

function edge(e: Edge, k: number): readonly [number, number] {
  return EDGE_VERTEX[e](k);
}

/** Grid vertex (x, y)'s index, the bake's own order. */
function gridIndex(x: number, y: number): number {
  return y * PATCH_VERTICES_PER_SIDE + x;
}

/**
 * The shared mesh's vertices and indices.
 *
 * @remarks
 * The terrain has no vertex data of its own beyond indices into the slot buffers, so the mesh's
 * `position` attribute carries each vertex's grid coordinates and whether it is a skirt's:
 * (x, y, 0) for grid vertex (x, y) at index `65 y + x`, which is the bake's own order
 * (`hyperion_surface::patch`, the `heights` layout), and (x, y, 1) for the skirt vertex under edge
 * vertex (x, y), at {@link GRID_VERTICES} + 65 e + k for the k-th vertex of edge e taken
 * anticlockwise (e 0 is y = 0, 1 is x = 64, 2 is y = 64, 3 is x = 0).
 *
 * Each quad (x, y) is split from its (0, 0) corner to its (1, 1) corner, as the bake's mesh and
 * the collision interpolant are: triangles (x, y), (x + 1, y), (x + 1, y + 1) and (x, y),
 * (x + 1, y + 1), (x, y + 1), anticlockwise seen from outside, since every face's e₁ × e₂ is its
 * outward axis a. A skirt quad under edge vertices p then q (anticlockwise) is (p, p′, q′) and
 * (p, q′, q), anticlockwise seen from outside the patch.
 */
export function patchMeshData(): {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
} {
  const positions = new Float32Array((GRID_VERTICES + SKIRT_VERTICES) * 3);
  for (let y = 0; y <= QUADS; y += 1) {
    for (let x = 0; x <= QUADS; x += 1) {
      const v = 3 * (y * PATCH_VERTICES_PER_SIDE + x);
      positions[v] = x;
      positions[v + 1] = y;
    }
  }
  for (const e of EDGES) {
    for (let k = 0; k <= QUADS; k += 1) {
      const [x, y] = edge(e, k);
      const v = 3 * (GRID_VERTICES + e * PATCH_VERTICES_PER_SIDE + k);
      positions[v] = x;
      positions[v + 1] = y;
      positions[v + 2] = 1;
    }
  }
  const indices = new Uint32Array(PATCH_INDICES);
  let n = 0;
  for (let y = 0; y < QUADS; y += 1) {
    for (let x = 0; x < QUADS; x += 1) {
      indices.set(
        [
          gridIndex(x, y),
          gridIndex(x + 1, y),
          gridIndex(x + 1, y + 1),
          gridIndex(x, y),
          gridIndex(x + 1, y + 1),
          gridIndex(x, y + 1),
        ],
        n,
      );
      n += 6;
    }
  }
  for (const e of EDGES) {
    for (let k = 0; k < QUADS; k += 1) {
      const [px, py] = edge(e, k);
      const [qx, qy] = edge(e, k + 1);
      const p = gridIndex(px, py);
      const q = gridIndex(qx, qy);
      const pSkirt = GRID_VERTICES + e * PATCH_VERTICES_PER_SIDE + k;
      const qSkirt = pSkirt + 1;
      indices.set([p, pSkirt, qSkirt, p, qSkirt, q], n);
      n += 6;
    }
  }
  return { positions, indices };
}

/**
 * The lit material's mesh (R10.T10.c, Design note 12): {@link patchMeshData}'s grid and skirts,
 * with what joins the terrain to the reference surface at the survey's edge.
 *
 * @remarks
 * Each vertex's `position` is (x, y, code), the code one of {@link LIT_VERTEX_CODE}. The vertices
 * are the shared mesh's, its skirts' now each edge skirt's foot, then each edge vertex's skirt head
 * at {@link GRID_VERTICES} + {@link SKIRT_VERTICES} + 65 e + k (edge e's k-th vertex,
 * anticlockwise, as the feet are), then the fins' datum vertices, 65 along each of
 * {@link SURVEY_FIN_LINES}' columns and then its rows, vertex k of a line at y = k (a column) or
 * x = k (a row).
 *
 * The first vertex of every triangle names its part, which the fragment reads flat: the grid's
 * triangles are the shared mesh's; each skirt quad under edge vertices p then q is (p′, q′, p) and
 * (q′, q, p), and its head's quad above them (p″, p, q) and (p″, q, q″), both anticlockwise seen
 * from outside the patch as R05's skirt is; each fin quad, between grid vertices p and q of its line
 * and their datum vertices p′ and q′, is drawn in both windings, (p′, q′, q) and (p′, q, p), then
 * (p′, q, q′) and (p′, p, q), since a fin is seen from the side whose ground lies lower, which the
 * survey decides.
 */
export function litPatchMeshData(): {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
} {
  const shared = patchMeshData();
  const heads = GRID_VERTICES + SKIRT_VERTICES;
  const fins = heads + SKIRT_VERTICES;
  const positions = new Float32Array((fins + FIN_VERTICES) * 3);
  positions.set(shared.positions);
  for (const e of EDGES) {
    for (let k = 0; k <= QUADS; k += 1) {
      const [x, y] = edge(e, k);
      positions.set(
        [x, y, LIT_VERTEX_CODE.skirtHead],
        3 * (heads + e * PATCH_VERTICES_PER_SIDE + k),
      );
    }
  }
  const finVertex = (axis: 0 | 1, line: number, k: number): number =>
    fins + (axis * SURVEY_FIN_LINES.length + line) * PATCH_VERTICES_PER_SIDE + k;
  SURVEY_FIN_LINES.forEach((c, line) => {
    for (let k = 0; k <= QUADS; k += 1) {
      positions.set([c, k, LIT_VERTEX_CODE.columnFin], 3 * finVertex(0, line, k));
      positions.set([k, c, LIT_VERTEX_CODE.rowFin], 3 * finVertex(1, line, k));
    }
  });
  const indices = new Uint32Array(LIT_PATCH_INDICES);
  indices.set(shared.indices.subarray(0, GRID_INDICES));
  let n = GRID_INDICES;
  for (const e of EDGES) {
    for (let k = 0; k < QUADS; k += 1) {
      const [px, py] = edge(e, k);
      const [qx, qy] = edge(e, k + 1);
      const p = gridIndex(px, py);
      const q = gridIndex(qx, qy);
      const pFoot = GRID_VERTICES + e * PATCH_VERTICES_PER_SIDE + k;
      const pHead = heads + e * PATCH_VERTICES_PER_SIDE + k;
      indices.set([pFoot, pFoot + 1, p, pFoot + 1, q, p], n);
      indices.set([pHead, p, q, pHead, q, pHead + 1], n + 6);
      n += 12;
    }
  }
  for (const axis of [0, 1] as const) {
    SURVEY_FIN_LINES.forEach((c, line) => {
      for (let k = 0; k < QUADS; k += 1) {
        const p = axis === 0 ? gridIndex(c, k) : gridIndex(k, c);
        const q = axis === 0 ? gridIndex(c, k + 1) : gridIndex(k + 1, c);
        const pDatum = finVertex(axis, line, k);
        const qDatum = pDatum + 1;
        indices.set([pDatum, qDatum, q, pDatum, q, p, pDatum, q, qDatum, pDatum, p, q], n);
        n += 12;
      }
    });
  }
  return { positions, indices };
}

/**
 * An interior patch's mesh (plan R14, R14.T1.a): {@link litPatchMeshData}'s vertices, in its
 * numbering, so that `lit_place` places each as the lit mesh's, and of its triangles the grid's and
 * the skirts' foot strips' alone, in its order and winding, without the heads interleaved with the
 * feet and without the fins.
 *
 * @remarks
 * A patch whose every vertex is surveyed (`isInteriorBake`) draws through it: its heads and fins
 * are collapsed or wholly discarded by the survey (`terrainSurvey.wgsl`'s `lit_place` and
 * `survey_kept_at`), and none of its grid's or feet's fragments is discarded, so it draws what the
 * lit mesh draws, with neither the triangles nor the discard (`terrainMaterial.ts`'
 * `withoutSurveyDiscard`).
 */
export function litInteriorMeshData(): {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
} {
  const lit = litPatchMeshData();
  const indices = new Uint32Array(LIT_INTERIOR_INDICES);
  indices.set(lit.indices.subarray(0, GRID_INDICES));
  // Each edge quad's twelve indices are its foot's six, then its head's.
  for (let quad = 0; quad < 4 * QUADS; quad += 1) {
    const from = GRID_INDICES + 12 * quad;
    indices.set(lit.indices.subarray(from, from + 6), GRID_INDICES + 6 * quad);
  }
  return { positions: lit.positions, indices };
}

/**
 * The clusters of a terrain page of `shape` (plan R14, R14.T1.b; T1.g), a bucket's room an
 * instance.
 *
 * @throws Error for the mesh and particle shapes, which no terrain page holds.
 */
function terrainClustersOf(shape: ClusterShape): number {
  let clusters: number;
  switch (shape) {
    case "terrain-block":
      clusters = TERRAIN_BLOCKS;
      break;
    case "terrain-skirt":
      clusters = TERRAIN_CLUSTERS_PER_PAGE - TERRAIN_BLOCKS;
      break;
    case "terrain-fin":
      clusters = TERRAIN_FIN_CLUSTERS - TERRAIN_HEAD_CLUSTERS;
      break;
    case "terrain-head":
      clusters = TERRAIN_HEAD_CLUSTERS;
      break;
    case "mesh":
      throw new Error("a terrain page holds no mesh cluster");
    case "particle":
      throw new Error("a terrain page holds no particle");
  }
  return clusters;
}

/**
 * Whether a bake draws as an interior patch (plan R14, R14.T1.a): a body's bake whose every vertex
 * is surveyed, its survey mask 255 throughout (so its `unsurveyedCells` are none), which the survey
 * discard never cuts and whose skirt heads and fins draw nothing ({@link litInteriorMeshData}).
 */
export function isInteriorBake(layers: Pick<TerrainLayers, "surveyMask"> | null): boolean {
  return layers !== null && layers.surveyMask.every((byte) => byte === 255);
}

/** The interior patches' mesh's spec (plan R14, R14.T1.a), of the lit mesh's vertex layout. */
export function terrainInteriorMeshSpec(): MeshSpec {
  const { positions, indices } = litInteriorMeshData();
  return {
    name: "terrain lit interior patch",
    positions,
    indices,
    topology: "triangle-list",
    attributes: {},
  };
}

/**
 * The mesh a pass of `shading` draws every patch with: R05's shared one ({@link patchMeshData})
 * for the spike's shading, and the lit mesh ({@link litPatchMeshData}) for R10's lit material and
 * the wireframe's (R10.T10.c, R10.T11).
 *
 * @remarks
 * Its vertex layout, one `position` of three floats a vertex in a triangle list, is what the
 * engine keys a material's pipelines by beside the target, so the terrain session compiles its
 * materials against a mesh of this one's layout (plan R10, R10.T14.d; `materialSet.ts`).
 */
export function terrainMeshSpec(shading: TerrainShading): MeshSpec {
  const lit = TERRAIN_SHADING_TRAITS[shading].litMesh;
  const { positions, indices } = lit ? litPatchMeshData() : patchMeshData();
  return {
    name: lit ? "terrain lit patch" : "terrain patch",
    positions,
    indices,
    topology: "triangle-list",
    attributes: {},
  };
}

/**
 * How many quads of a patch of `patchLevel` a coarse cell of a field of `fieldLevel` spans along a
 * side, as the code the survey mask carries ({@link SURVEY_CELL_CODE_BYTE}): log₂ of it, the patch
 * level plus 6 less the field's, clamped to [0, 6] (R10.T10.c).
 *
 * @remarks
 * A coarse cell is a quadtree node of the field's level, so its edges lie on a patch's vertex lines
 * every 2^code quads from the patch's corner, or, at 6, on no line inside the patch (the patch is
 * one cell or inside one). The terrain's discard then reads each fragment's cell's state at the
 * vertex at the cell's centre within the patch, which lies on none of its edges, wherever the code
 * is 1 or more; a vertex on a cell's edge is the bake's mask of either cell, as the rounding of its
 * direction falls (`hyperion_surface::bake`'s `PatchKey::containing`). At 0 a cell spans one quad
 * or less, a patch six or more levels coarser than the field, and the interpolated mask's half
 * stands in (Design note 12's).
 *
 * @throws RangeError for a level that is not an integer.
 */
export function surveyCellCode(patchLevel: number, fieldLevel: number): number {
  if (!Number.isInteger(patchLevel) || !Number.isInteger(fieldLevel)) {
    throw new RangeError(`levels ${String(patchLevel)} and ${String(fieldLevel)} are not integers`);
  }
  return Math.min(6, Math.max(0, patchLevel + 6 - fieldLevel));
}

/**
 * A slot's `survey-mask` field (R10.T10.c; `slotLayout.ts`' {@link SURVEY_MASK_BYTES}): the bake's
 * 65 × 65 mask bytes, vertex (x, y) at byte 65 y + x, four to a little-endian `u32`, then the cell
 * code ({@link surveyCellCode}) at byte {@link SURVEY_CELL_CODE_BYTE}, the rest zero.
 *
 * @throws RangeError for a mask of another size, or a code outside [0, 6].
 */
export function packSurveyMask(mask: Uint8Array, cellCode: number): Uint8Array {
  if (mask.length !== GRID_VERTICES) {
    throw new RangeError(
      `a survey mask of ${String(mask.length)} B, where a patch has ${String(GRID_VERTICES)}`,
    );
  }
  if (!Number.isInteger(cellCode) || cellCode < 0 || cellCode > 6) {
    throw new RangeError(`a survey cell code of ${String(cellCode)}, not 0 to 6`);
  }
  const packed = new Uint8Array(SURVEY_MASK_BYTES);
  packed.set(mask);
  packed[SURVEY_CELL_CODE_BYTE] = cellCode;
  return packed;
}

/**
 * Whether the fragment at (x, y) of a patch, in quads from its corner, lies on surveyed ground by
 * its slot's survey-mask field `packed` ({@link packSurveyMask}): the shader's `survey_surveyed`
 * (`terrainLit.wgsl`), its twin in `f64`.
 *
 * @remarks
 * With a cell code c of 1 or more, the state of the coarse cell holding the point, read at that
 * cell's centre vertex within the patch: 2^c quads a cell, the cell ⌊x ÷ 2^c⌋ clamped into the
 * patch, its centre vertex 2^(c − 1) further on. With 0, the mask interpolated bilinearly between
 * the quad's four vertices, at half or more (Design note 12's rule).
 */
export function surveyedAt(packed: Uint8Array, x: number, y: number): boolean {
  const code = packed[SURVEY_CELL_CODE_BYTE] ?? 0;
  const at = (vx: number, vy: number): number =>
    (packed[vy * PATCH_VERTICES_PER_SIDE + vx] ?? 0) / 255;
  if (code === 0) {
    const bx = Math.min(QUADS - 1, Math.max(0, Math.floor(x)));
    const by = Math.min(QUADS - 1, Math.max(0, Math.floor(y)));
    const fx = Math.min(1, Math.max(0, x - bx));
    const fy = Math.min(1, Math.max(0, y - by));
    const low = at(bx, by) + fx * (at(bx + 1, by) - at(bx, by));
    const high = at(bx, by + 1) + fx * (at(bx + 1, by + 1) - at(bx, by + 1));
    return low + fy * (high - low) >= 0.5;
  }
  const quads = 2 ** code;
  const cells = Math.max(1, QUADS / quads);
  const cell = (f: number): number => Math.min(cells - 1, Math.max(0, Math.floor(f / quads)));
  const centre = (f: number): number => Math.min(QUADS - 1, cell(f) * quads + quads / 2);
  return at(centre(x), centre(y)) >= 0.5;
}

/** One baked patch for a slot, as the pool hands it over (T10's `BakedPatch` with its slot). */
export interface SlotUpload {
  readonly slot: number;
  readonly key: PatchKey;
  /** Own height and morph target per vertex, interleaved, metres; 65 × 65 × 2. */
  readonly heights: Float32Array;
  /** q₀ and q₁ per vertex, metres, on the `baked-offsets` layout only; else `null`. */
  readonly offsets: Float32Array | null;
  /** Octahedral pairs as half floats, N × N × 2 at the setting's resolution. */
  readonly normals: Float16Array;
  /** h₀, the origin's height above the datum, metres. */
  readonly originHeightM: number;
  /** How far the skirts hang below the edge vertices, metres. */
  readonly skirtDepthM: number;
  /** R10's layers of a body's bake, which a lit layout draws; `null` for the test planet's. */
  readonly layers: TerrainLayers | null;
  /**
   * The bake's origin, body-fixed, m (`f64`), and its height range, both channels', m: what a
   * clustered layout's records are made from (plan R14, R14.T1.b); absent elsewhere.
   */
  readonly originM?: Vec3;
  readonly heightRangeM?: readonly [number, number];
  /**
   * The bake's clusters' measured errors (`BakedPatch.clusterErrors`, plan R14, R14.T3.b), which a
   * clustered layout's records and the slot record's blocks' errors hold (T3.c's shared bands);
   * absent, they stay unmeasured.
   */
  readonly clusterErrors?: Float16Array;
  /**
   * Its slot record's two pad words for R11's decoration (plan R11, R11.T2.b;
   * `terrainDecoration.ts`' `decorationSlotWords`), written with the record in its staged scope;
   * absent, 0, which a plain form never reads.
   */
  readonly padWords?: readonly [number, number];
}

/**
 * The slot fields kept in storage buffers: R05's, R10.T10.b's class weights and laws, R10.T8.b's
 * horizon map and R10.T10.c's survey mask.
 */
export type SlotBufferField = Extract<
  SlotFieldName,
  "heights" | "offsets" | "class-layers" | "horizon-map" | "survey-mask"
>;

/**
 * A horizon-map word of two codes of −32,767, −90° each (`hyperion_surface`'s `NO_HORIZON`): no
 * ground ahead, so a slot whose bake has no map shades as though nothing rose about it.
 */
export const NO_HORIZON_WORD = 0x8001_8001;

/** What {@link TerrainResources.upload} did. */
export type SlotUploadResult =
  | {
      readonly kind: "uploaded";
      /**
       * The slot's opaque blocks as its cluster records class them (plan R14, R14.T3.c's edge
       * stand-ins; `writeTerrainClusterRecords`), every block's for a bake with no survey mask;
       * `null` where no record was written: a layout without clusters, or normals alone.
       */
      readonly opaqueBlocks: TerrainOpaqueBlocks | null;
    }
  /**
   * Nothing was written: the bake predates the layout, or a lit layout was given a bake without
   * R10's layers (see {@link TerrainResources.upload}).
   */
  | {
      readonly kind: "refused";
      readonly reason: "slot-outside-layout" | "vertex-path-mismatch" | "layers-missing";
    };

const UPLOADED: SlotUploadResult = { kind: "uploaded", opaqueBlocks: null };

/** A lit layout's phase table (R10.T10.b), which every view's draw binds. */
interface LitMade {
  /** The phase table, `rgba32float`, `tableRows` rows of `PHASE_TABLE_SAMPLES`. */
  table: TextureHandle;
  /**
   * The same rows in a storage buffer, `vec4f` each, row r's sample i at r × `PHASE_TABLE_SAMPLES`
   * + i, for a decorated form at its texture budget (plan R11, R11.T2.b; `terrainDecoration.ts`'
   * `PHASE_FACTOR_ROWS`); `null` on resources made without them.
   */
  rows: BufferHandle | null;
  tableRows: number;
  /** The rows' version the table holds. */
  tableVersion: number;
}

/** One view's frame buffers (R10.T16.b). */
export interface TerrainViewBuffers {
  /** Its instance records ({@link INSTANCE_RECORD_BYTES} each), one per slot at most. */
  readonly instances: BufferHandle;
  /** Its contacts' header and records. */
  readonly contacts: BufferHandle;
  /** Its `drawIndexedIndirect` arguments, for `DrawItem.indirect` at offset 0. */
  readonly indirect: BufferHandle;
  /**
   * A lit layout's lights for it, `TERRAIN_LIGHT_BUFFER_ROWS` `vec4f`: the lights, then room for the
   * ground's emission's block (R08.T18.a); `null` for R05's spike shading.
   */
  readonly lights: BufferHandle | null;
  /**
   * A wireframe layout's phase records for it ({@link WIRE_PHASE_RECORD_BYTES} each), one per slot
   * at most (R10.T11); `null` on the other layouts.
   */
  readonly phases: BufferHandle | null;
  /**
   * A lit layout's interior patches' instance records and `drawIndexedIndirect` arguments for it
   * (plan R14, R14.T1.a; {@link litInteriorMeshData}), and a wireframe layout's made with its
   * clusters (R14.T4.c), drawn before its other patches; `null` on the other layouts.
   */
  readonly interior: TerrainInteriorBuffers | null;
  /**
   * A wireframe layout's interior patches' phase records for it on the cluster path, one an
   * interior record in their order (plan R14, R14.T4.c), beside {@link TerrainViewBuffers.phases},
   * which then holds the others'; `null` on the other layouts and a wireframe's made without
   * clusters.
   */
  readonly interiorPhases: BufferHandle | null;
}

/**
 * One view's cluster path buffers (plan R14, R14.T1.b): its buckets, one pass a shadow cascade, the
 * overlay's and the lit pass's, each interior record's cull input ({@link CULL_INPUT_BYTES}), one
 * per slot at most, and the lit pass's stable compaction's (plan R14, R14.T2.a): the cull's marks,
 * one `u32` a cluster of every slot, and each slot's tallies, one `u32` a template of the
 * compaction's `COMPACT_TEMPLATES`.
 */
export interface TerrainClusterBuffers {
  readonly buckets: ClusterBuckets;
  readonly cullInputs: BufferHandle;
  readonly marks: BufferHandle;
  readonly tallies: BufferHandle;
  /**
   * The two-pass occlusion's visibility (plan R14, R14.T3.d), {@link CLUSTER_HISTORY_SLOT_BYTES} a
   * slot, zero as made, each slot's cleared when it is filled.
   */
  readonly history: BufferHandle;
  /** The pyramid the cull binds where its dispatch has no late pass (R14.T3.d): one texel, unread. */
  readonly noPyramid: BufferHandle;
}

/** One view's interior patches' frame buffers (plan R14, R14.T1.a). */
export interface TerrainInteriorBuffers {
  /** Their instance records ({@link INSTANCE_RECORD_BYTES} each), one per slot at most. */
  readonly instances: BufferHandle;
  /** Their draw's `drawIndexedIndirect` arguments, at offset 0. */
  readonly indirect: BufferHandle;
}

/**
 * One view's caster instance buffers (plan R10, R10.T9.b): one a shadow cascade, nearest first,
 * each holding the view's own records that cast into that cascade ({@link INSTANCE_RECORD_BYTES}
 * each, one per slot at most).
 */
export type TerrainCasterBuffers = readonly [
  BufferHandle,
  BufferHandle,
  BufferHandle,
  BufferHandle,
];

/** The buffers and textures of one layout, made together, whatever its shading. */
interface MadeFields {
  /** The lit layout's phase table; `null` for R05's spike shading and the wireframe's. */
  readonly lit: LitMade | null;
  /** Each storage-buffer field of the layout with bytes, by its name. */
  readonly fields: ReadonlyMap<SlotFieldName, BufferHandle>;
  readonly slotRecords: BufferHandle;
  readonly mesh: MeshHandle;
  /** A lit layout's interior patches' mesh (plan R14, R14.T1.a); `null` on the other layouts. */
  readonly interiorMesh: MeshHandle | null;
  /**
   * The cluster path's (plan R14, R14.T1.b), on a lit layout whose resources draw it: terrain's
   * cluster mesh and each slot's cluster records ({@link CLUSTER_RECORDS_SLOT_BYTES}); `null`
   * otherwise.
   */
  readonly clusterMesh: MeshHandle | null;
  readonly clusterRecords: BufferHandle | null;
  /**
   * On a lit layout made with its clusters, terrain's cluster mesh de-indexed, which the
   * visibility buffer's ID raster draws without `primitive-index` (plan R14, R14.T2.c;
   * {@link TERRAIN_CLUSTER_ID_MESH}); `null` otherwise.
   */
  readonly clusterIdMesh: MeshHandle | null;
  /**
   * On a lit layout made with its clusters, the visibility buffer's resolve's full-screen triangle
   * (plan R14, R14.T2.d; `clusters/resolve.ts`' `RESOLVE_SCREEN_MESH`); `null` otherwise.
   */
  readonly screenMesh: MeshHandle | null;
  /** Each view's resolve frame, made at its first frame by the visibility buffer (R14.T2.d). */
  readonly resolveFrames: Map<string, TextureHandle>;
  /** Each view's cluster buffers, made at its first cluster frame on the device (R14.T1.b). */
  readonly clusters: Map<string, TerrainClusterBuffers>;
  /** Each view's frame buffers, made at its first frame on the device. */
  readonly views: Map<string, TerrainViewBuffers>;
  /** Each view's caster buffers, made at its first caster frame on the device (R10.T9.b). */
  readonly casters: Map<string, TerrainCasterBuffers>;
}

/** A layout with normals made, with its atlas's texture. */
interface NormalsMade extends MadeFields {
  readonly layout: NormalsTerrainLayout;
  readonly normals: TextureHandle;
}

/** The wireframe's layout made (R10.T11), with no atlas. */
interface WireMade extends MadeFields {
  readonly layout: WireTerrainLayout;
  readonly normals: null;
}

/** One layout's buffers and textures, by whether it holds normals. */
type Made = NormalsMade | WireMade;

/**
 * The terrain's GPU resources for one setting and figure, made at once and written slot by slot.
 *
 * @remarks
 * Every slot buffer and the atlas are made once at the layout's size and written in place, so a
 * freed slot is overwritten with no new allocation. The slot buffers, records and atlas are the
 * `height-cache` category; the per-frame instance, contact and indirect buffers are `other`, as
 * are the casters' (R10.T9.b).
 */
export class TerrainResources {
  readonly #engine: RenderEngine;
  readonly #terrain: TerrainSettings;
  readonly #figure: SpheroidFigure;
  readonly #shading: TerrainShading;
  /**
   * The lit layout's phase rows, row 0 the body's uniform law (Lambert's row until the first
   * {@link TerrainResources.setLighting}): kept across restores, so that the slots' rows hold.
   */
  readonly #rows = new TerrainPhaseRows(classRowLaw(PHASE_LAW.lambert, 0));
  readonly #rebuilt = new Set<(layout: TerrainLayout) => void>();
  readonly #offRestored: () => void;
  readonly #slotRecord = new ArrayBuffer(SLOT_RECORD_BYTES);
  readonly #padWords = new Uint32Array(2);
  readonly #slotRecordBytes = new Uint8Array(this.#slotRecord);
  readonly #instanceCount = new Uint32Array(1);
  /** A resolve frame's contacts' count texel, as written (plan R14, R14.T2.d). */
  readonly #resolveCount = new Float32Array(4);
  #made: Made;
  #normalsScratch: Uint16Array;
  /** Whether each slot holds a bake's horizon map (R10.T8.b), cleared with the slots on a restore. */
  #horizonHeld: Uint8Array;
  /** A slot's horizon map of {@link NO_HORIZON_WORD}s, made once a slot is written without one. */
  #noHorizon: Uint32Array | null = null;
  /** Every handle released ({@link TerrainResources.dispose}): nothing more is made. */
  #disposed = false;
  /** Whether a lit layout's slots hold the cluster path's records (plan R14, R14.T1.b). */
  readonly #clustered: boolean;
  /** The figure as the cluster records' bounds read it, with no level table. */
  readonly #planet: PlanetGeometry;
  /** Whether a lit layout keeps its phase table's rows in a storage buffer too (R11.T2.b). */
  readonly #tableRows: boolean;
  /** One slot's cluster records, written whole at each upload. */
  readonly #clusterRecord = new ArrayBuffer(CLUSTER_RECORDS_SLOT_BYTES);
  /**
   * Whether a slot's laws carry its classes' edge keys (lane fix-jagged-biome-edges;
   * `GeometrySettings.classEdges`), from the next slot written.
   */
  #classEdges = true;

  /**
   * @param clustered - Whether a lit or wireframe layout's slots hold the cluster path's records
   *   and its views its buckets (plan R14, R14.T1.b; the wireframe's from R14.T4.c); `false` by
   *   default, when every upload is as before.
   */
  constructor(
    engine: RenderEngine,
    terrain: TerrainSettings,
    figure: SpheroidFigure,
    shading: TerrainShading = "spike",
    clustered = false,
    tableRows = false,
  ) {
    this.#tableRows = tableRows;
    this.#engine = engine;
    this.#terrain = terrain;
    this.#figure = figure;
    this.#shading = shading;
    this.#clustered =
      clustered && (TERRAIN_SHADING_TRAITS[shading].lit || TERRAIN_SHADING_TRAITS[shading].phases);
    this.#planet = planetGeometry({ ...figure, pole: null }, null);
    this.#made = this.#make();
    this.#normalsScratch = this.#scratchFor(this.#made.layout);
    this.#horizonHeld = new Uint8Array(this.#made.layout.slots.slotCount);
    this.#offRestored = engine.onRestored(() => {
      // The lost device's handles went with it: `ResilientEngine` drops their release. A release
      // that throws is reported, and the restore goes on to make the resources and tell their
      // owners (the batch review's S3).
      this.#release(this.#made);
      this.#made = this.#make();
      this.#normalsScratch = this.#scratchFor(this.#made.layout);
      this.#horizonHeld = new Uint8Array(this.#made.layout.slots.slotCount);
      for (const listener of this.#rebuilt) {
        listener(this.#made.layout);
      }
    });
  }

  /**
   * Keys the classes' edges of each slot written from now on, so that the lit terrain shapes them
   * (`shaped`, as made, and `drawn`, which leaves the disc's `disc cells` pass alone unshaped), or
   * keys none (`off`), the owner's Mac pair `biome-edges`.
   */
  setClassEdges(classEdges: "shaped" | "off" | "drawn"): void {
    this.#classEdges = classEdges !== "off";
  }

  /** The layout on the current device. */
  get layout(): TerrainLayout {
    return this.#made.layout;
  }

  /**
   * The 65 × 65 mesh with skirts the layout draws: R05's shared one ({@link patchMeshData}) on
   * R05's spike shading, and the lit material's ({@link litPatchMeshData}), with the survey edge's
   * skirt heads and fins, on a lit or wireframe layout.
   */
  get mesh(): MeshHandle {
    return this.#made.mesh;
  }

  /**
   * A lit layout's interior patches' mesh (plan R14, R14.T1.a; {@link litInteriorMeshData}): the lit
   * mesh's vertices, its grid and its skirts' feet; `null` on the other layouts.
   */
  get interiorMesh(): MeshHandle | null {
    return this.#made.interiorMesh;
  }

  /**
   * Terrain's cluster mesh (plan R14, R14.T1.b; {@link TERRAIN_CLUSTER_MESH}), on a lit or wireframe layout
   * made with its clusters; `null` otherwise.
   */
  get clusterMesh(): MeshHandle | null {
    return this.#made.clusterMesh;
  }

  /**
   * Terrain's cluster mesh de-indexed (plan R14, R14.T2.c; {@link TERRAIN_CLUSTER_ID_MESH}), on a lit
   * layout made with its clusters; `null` otherwise.
   */
  get clusterIdMesh(): MeshHandle | null {
    return this.#made.clusterIdMesh;
  }

  /**
   * The visibility buffer's resolve's full-screen triangle (plan R14, R14.T2.d), on a lit layout made
   * with its clusters; `null` otherwise.
   */
  get screenMesh(): MeshHandle | null {
    return this.#made.screenMesh;
  }

  /**
   * Each slot's cluster records, {@link CLUSTER_RECORDS_SLOT_BYTES} a slot, written at its upload
   * (plan R14, R14.T1.b), on a lit or wireframe layout made with its clusters; `null` otherwise.
   */
  get clusterRecords(): BufferHandle | null {
    return this.#made.clusterRecords;
  }

  /**
   * `view`'s cluster path buffers (plan R14, R14.T1.b), made at its first call on the current
   * device: its buckets for {@link CLUSTER_PASSES} passes of terrain's templates, each with
   * room for every cluster of its shape of every slot, named `terrain clusters (view)`, its cull
   * inputs, and the lit pass's marks and tallies (plan R14, R14.T2.a); released with its other
   * buffers. `null` on a layout made without clusters.
   *
   * @throws Error once the resources are disposed.
   */
  clusterBuffers(view: string): TerrainClusterBuffers | null {
    if (this.#disposed) {
      throw new Error("the terrain's resources were disposed: they make nothing more");
    }
    const made = this.#made;
    if (made.clusterRecords === null) {
      return null;
    }
    let buffers = made.clusters.get(view);
    if (buffers === undefined) {
      const slots = made.layout.slots.slotCount;
      const named =
        view === DEFAULT_TERRAIN_VIEW ? "terrain clusters" : `terrain clusters (${view})`;
      const { templates } = TERRAIN_CLUSTER_MESH;
      // The wireframe draws its interior patches alone on the path (R14.T4.c), none of whose
      // clusters may discard: its may-discard buckets (R14.T1.g) hold nothing.
      const discarding = made.layout.shading !== "wire";
      buffers = {
        buckets: new ClusterBuckets(
          this.#engine,
          named,
          CLUSTER_PASSES,
          templates,
          templates.map((t) =>
            t.mayDiscard && !discarding ? 0 : slots * terrainClustersOf(t.shape),
          ),
        ),
        cullInputs: this.#engine.createBuffer({
          name: `${named} cull inputs`,
          bytes: slots * CULL_INPUT_BYTES,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
          category: "geometry-clusters",
        }),
        // COPY_SRC for the smoke harness's twin check, which reads them back (`smoke/clusterCull.ts`).
        marks: this.#engine.createBuffer({
          name: `${named} marks`,
          bytes: slots * TERRAIN_PAGE_CLUSTERS * 4,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC,
          category: "geometry-clusters",
        }),
        tallies: this.#engine.createBuffer({
          name: `${named} tallies`,
          bytes: slots * COMPACT_TEMPLATES * 4,
          usage: BUFFER_USAGE.STORAGE,
          category: "geometry-clusters",
        }),
        // COPY_SRC for the smoke harness's twin check, which reads it back (`smoke/clusterCull.ts`).
        history: this.#engine.createBuffer({
          name: `${named} visibility`,
          bytes: slots * CLUSTER_HISTORY_SLOT_BYTES,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST | BUFFER_USAGE.COPY_SRC,
          category: "geometry-clusters",
        }),
        noPyramid: this.#engine.createBuffer({
          name: `${named} no pyramid`,
          bytes: 16,
          usage: BUFFER_USAGE.STORAGE,
          category: "geometry-clusters",
        }),
      };
      made.clusters.set(view, buffers);
    }
    return buffers;
  }

  /**
   * The normals atlas, `rg16float`, a 2D texture of {@link NormalsAtlasLayout.layers} layers.
   *
   * @throws Error on the wireframe's layout, which holds no normals (R10.T11).
   */
  get normals(): TextureHandle {
    const normals = this.#made.normals;
    if (normals === null) {
      throw new Error("the wireframe's terrain layout holds no normals");
    }
    return normals;
  }

  /** The per-slot records ({@link SLOT_RECORD_BYTES} each). */
  get slotRecords(): BufferHandle {
    return this.#made.slotRecords;
  }

  /** {@link DEFAULT_TERRAIN_VIEW}'s instance records ({@link INSTANCE_RECORD_BYTES} each). */
  get instances(): BufferHandle {
    return this.viewBuffers(DEFAULT_TERRAIN_VIEW).instances;
  }

  /** {@link DEFAULT_TERRAIN_VIEW}'s contacts' header and records. */
  get contacts(): BufferHandle {
    return this.viewBuffers(DEFAULT_TERRAIN_VIEW).contacts;
  }

  /** {@link DEFAULT_TERRAIN_VIEW}'s `drawIndexedIndirect` arguments, at offset 0. */
  get indirect(): BufferHandle {
    return this.viewBuffers(DEFAULT_TERRAIN_VIEW).indirect;
  }

  /**
   * `view`'s frame buffers (R10.T16.b), made at its first call on the current device: named after
   * the view, as `terrain instances (view)`, all but {@link DEFAULT_TERRAIN_VIEW}'s, which take
   * R05's names.
   */
  viewBuffers(view: string): TerrainViewBuffers {
    if (this.#disposed) {
      throw new Error("the terrain's resources were disposed: they make nothing more");
    }
    const made = this.#made;
    let buffers = made.views.get(view);
    if (buffers === undefined) {
      buffers = this.#makeView(made.layout, view);
      made.views.set(view, buffers);
    }
    return buffers;
  }

  /**
   * `view`'s resolve frame (plan R14, R14.T2.d): its lights' rows and its contacts as one row of
   * {@link RESOLVE_FRAME_TEXELS} `rgba32float` texels, which the visibility buffer's resolve reads by
   * `textureLoad` in place of the lights' and the contacts' storage buffers, so that it reads eight
   * at most; made at its first call on the current device, on a lit layout, and written from then on
   * with each of the view's lights ({@link TerrainResources.setLighting}) and frames
   * ({@link TerrainResources.writeFrame}); released with the view's other buffers. `null` on the
   * other layouts.
   *
   * @throws Error once the resources are disposed.
   */
  resolveFrame(view: string): TextureHandle | null {
    if (this.#disposed) {
      throw new Error("the terrain's resources were disposed: they make nothing more");
    }
    const made = this.#made;
    if (made.lit === null) {
      return null;
    }
    let frame = made.resolveFrames.get(view);
    if (frame === undefined) {
      frame = this.#engine.createTexture({
        name:
          view === DEFAULT_TERRAIN_VIEW
            ? "terrain resolve frame"
            : `terrain resolve frame (${view})`,
        size: { width: RESOLVE_FRAME_TEXELS, height: 1 },
        dimension: "2d",
        format: "rgba32float",
        mips: 1,
        usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST,
        category: "other",
      });
      // No star and no contact until the view's next lights and frame are written into it.
      this.#engine.writeTexture(
        frame,
        { x: 0, y: 0 },
        { width: RESOLVE_FRAME_TEXELS, height: 1 },
        new Float32Array(4 * RESOLVE_FRAME_TEXELS),
      );
      made.resolveFrames.set(view, frame);
    }
    return frame;
  }

  /**
   * Releases `view`'s resolve frame (plan R14, R14.T2.d), where it has one: at a frame of a setting
   * that shades forward, so that a frame by IDs makes it again.
   */
  releaseResolveFrame(view: string): void {
    const frame = this.#made.resolveFrames.get(view);
    if (frame !== undefined) {
      this.#made.resolveFrames.delete(view);
      this.#engine.releaseTexture(frame);
    }
  }

  /** Writes `contacts` into a view's resolve frame: their count, then each one's two texels. */
  #writeResolveContacts(frame: TextureHandle, contacts: ContactRecords): void {
    this.#resolveCount[0] = contacts.count;
    this.#engine.writeTexture(
      frame,
      { x: RESOLVE_CONTACTS_TEXEL, y: 0 },
      { width: 1, height: 1 },
      this.#resolveCount,
    );
    if (contacts.count > 0) {
      this.#engine.writeTexture(
        frame,
        { x: RESOLVE_CONTACTS_TEXEL + 1, y: 0 },
        { width: 2 * contacts.count, height: 1 },
        new Uint8Array(
          contacts.buffer,
          CONTACTS_HEADER_BYTES,
          contacts.count * CONTACT_RECORD_BYTES,
        ),
      );
    }
  }

  /**
   * Releases `view`'s frame buffers, once it no longer draws the terrain (R10.T16.b); nothing for
   * a view with none made, or for {@link DEFAULT_TERRAIN_VIEW}, whose go with the resources. A
   * caller never releases a view a frame not yet submitted draws.
   */
  releaseView(view: string): void {
    if (view === DEFAULT_TERRAIN_VIEW) {
      return;
    }
    const buffers = this.#made.views.get(view);
    if (buffers !== undefined) {
      this.#made.views.delete(view);
      this.#releaseView(buffers);
    }
    const casters = this.#made.casters.get(view);
    if (casters !== undefined) {
      this.#made.casters.delete(view);
      this.#releaseCasters(casters);
    }
    const clusters = this.#made.clusters.get(view);
    if (clusters !== undefined) {
      this.#made.clusters.delete(view);
      this.#releaseClusters(clusters);
    }
    this.releaseResolveFrame(view);
  }

  /**
   * `view`'s four caster instance buffers (plan R10, R10.T9.b; decision-r10-t9b-design D4), made at
   * its first call on the current device: one a shadow cascade, nearest first, named
   * `terrain casters (view) 1` to `4` (`terrain casters 1` to `4` for
   * {@link DEFAULT_TERRAIN_VIEW}), each the size of the view's instance buffer, since a cascade's
   * casters are a subset of the view's records, and filed under `other`, as that buffer is.
   * Released with the view's other buffers ({@link TerrainResources.releaseView}) and at disposal.
   *
   * @throws Error once the resources are disposed.
   */
  casterBuffers(view: string): TerrainCasterBuffers {
    if (this.#disposed) {
      throw new Error("the terrain's resources were disposed: they make nothing more");
    }
    const made = this.#made;
    let casters = made.casters.get(view);
    if (casters === undefined) {
      const engine = this.#engine;
      const bytes = made.layout.slots.slotCount * INSTANCE_RECORD_BYTES;
      const named = (n: number): string =>
        view === DEFAULT_TERRAIN_VIEW
          ? `terrain casters ${String(n)}`
          : `terrain casters (${view}) ${String(n)}`;
      const make = (n: number): BufferHandle =>
        engine.createBuffer({
          name: named(n),
          bytes,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
          category: "other",
        });
      casters = [make(1), make(2), make(3), make(4)];
      made.casters.set(view, casters);
    }
    return casters;
  }

  /**
   * Writes one shadow cascade's caster records into `view`'s caster buffer for it (R10.T9.b);
   * nothing for a cascade with none this frame, whose pass draws no terrain.
   *
   * @param cascade - The cascade, the nearest first.
   * @throws RangeError for more records than the buffer holds.
   */
  writeCasters(view: string, cascade: CascadeIndex, records: InstanceRecords): void {
    const made = this.#made;
    if (records.count > made.layout.slots.slotCount) {
      throw new RangeError(
        `${records.count} casters exceed the ${made.layout.slots.slotCount} slots`,
      );
    }
    const buffer = this.casterBuffers(view)[cascade];
    if (records.count > 0) {
      this.#engine.writeBuffer(buffer, 0, records.bytes());
    }
  }

  /**
   * The storage buffer of a slot field (`heights`, `offsets`, and a lit layout's `class-layers`,
   * `horizon-map` and `survey-mask`), or `null` where the layout has none.
   */
  field(name: SlotBufferField): BufferHandle | null {
    return this.#made.fields.get(name) ?? null;
  }

  /**
   * Whether `slot` holds a bake's horizon map, which a child's may blend to (R10.T8.b): `false`
   * on a layout without the field, for a slot not written since the layout was made, and for one
   * whose bake had no map.
   */
  holdsHorizon(slot: number): boolean {
    return this.#horizonHeld[slot] === 1;
  }

  /**
   * A lit layout's lights buffer, {@link DEFAULT_TERRAIN_VIEW}'s, and its phase table, or `null`
   * for R05's spike shading.
   */
  get lit(): { readonly lights: BufferHandle; readonly phaseTable: TextureHandle } | null {
    const lit = this.#made.lit;
    const lights = this.viewBuffers(DEFAULT_TERRAIN_VIEW).lights;
    return lit === null || lights === null ? null : { lights, phaseTable: lit.table };
  }

  /** A lit layout's phase table, which every view's draw binds, or `null` for R05's spike shading. */
  get phaseTable(): TextureHandle | null {
    return this.#made.lit?.table ?? null;
  }

  /**
   * A lit layout's phase table's rows in a storage buffer, which a decorated form at its texture
   * budget reads in the table's place (plan R11, R11.T2.b), or `null`: on R05's spike shading, the
   * wireframe's, and resources made without them.
   */
  get phaseTableRows(): BufferHandle | null {
    return this.#made.lit?.rows ?? null;
  }

  /**
   * Writes slot `slot`'s record's two pad words (`SlotRecord.pad`, words 26 and 27), which R11's
   * decoration reads (plan R11, R11.T2.b; `terrainDecoration.ts`' `decorationSlotWords`), in a
   * staged scope, as an upload writes the record, so that it lands after the record of any upload
   * staged before it ({@link SlotUpload.padWords} writes them with the record).
   *
   * @throws RangeError for a slot outside the layout.
   */
  writeSlotPad(slot: number, words: readonly [number, number]): void {
    const { slotCount } = this.#made.layout.slots;
    if (!Number.isInteger(slot) || slot < 0 || slot >= slotCount) {
      throw new RangeError(`slot ${String(slot)} lies outside the layout's ${String(slotCount)}`);
    }
    this.#padWords[0] = words[0] >>> 0;
    this.#padWords[1] = words[1] >>> 0;
    const records = this.#made.slotRecords;
    this.#engine.stagedWrites(TERRAIN_UPLOAD_LABEL, () => {
      this.#engine.writeBuffer(
        records,
        slot * SLOT_RECORD_BYTES + SLOT_PAD_OFFSET_BYTES,
        this.#padWords,
      );
    });
  }

  /** The lit layout's phase rows, row 0 the body's uniform law. */
  get phaseRows(): TerrainPhaseRows {
    return this.#rows;
  }

  /**
   * Writes a frame's lights into `view`'s lights buffer of a lit layout, and the body's uniform law
   * into row 0 of its phase table where it changed; nothing on R05's spike shading.
   */
  setLighting(lighting: TerrainLighting, view: string = DEFAULT_TERRAIN_VIEW): void {
    const lit = this.#made.lit;
    const lights = this.viewBuffers(view).lights;
    if (lit === null || lights === null) {
      return;
    }
    this.#rows.setElsewhere(lighting.elsewhere);
    this.#writeTable(lit);
    const { equatorialRadiusM: a, polarRadiusM: c } = this.#figure;
    const rows = packTerrainLighting(lighting, c / a);
    this.#engine.writeBuffer(lights, 0, rows);
    const frame = this.#made.resolveFrames.get(view);
    if (frame !== undefined) {
      this.#engine.writeTexture(frame, { x: 0, y: 0 }, { width: rows.length / 4, height: 1 }, rows);
    }
  }

  /**
   * Calls `listener` with the new layout once the resources are made again after a device loss;
   * every slot is then empty. Returns its unsubscribe.
   */
  onRebuilt(listener: (layout: TerrainLayout) => void): () => void {
    this.#rebuilt.add(listener);
    return () => {
      this.#rebuilt.delete(listener);
    };
  }

  /**
   * Writes a baked patch into its slot: heights, offsets where the layout has them, the slot's
   * record and its normals tile with the gutter filled from the tile's edge.
   *
   * On a lit layout it also writes the slot's class layers, its class weights (zeros where the
   * bake skipped them) then its class laws, adding their rows to the phase table, and, where the
   * bake carries a maturity layer (R10.T1.c's client half), its codes and its nodes
   * (`packClassNodes`), with each named slot's law flagged as drawn from them; a bake without one
   * writes exactly its weights and laws, unflagged. Then its horizon
   * map, the near field's words then the far field's (R10.T8.b), or words of no horizon where the
   * bake skipped it, and its survey mask with the code of its survey's cell size
   * ({@link packSurveyMask}, R10.T10.c). On the wireframe's layout (R10.T11) it writes the heights,
   * the offsets on their path, the record and the survey mask alone: the bake's normals are not
   * kept. On a clustered layout (plan R14, R14.T1.b) it writes the slot's cluster records last,
   * from the bake's key, origin, height range and skirt depth (`clusters/terrain.ts`), each
   * classified by the slot's survey mask (R14.T1.g). Every write is made in one staged scope
   * ({@link TERRAIN_UPLOAD_LABEL}; `RenderEngine.stagedWrites`, lane perf-page-long-tasks).
   *
   * @returns `refused` with nothing written for a bake that no longer fits the layout: one baked
   * before a restore re-derived it ({@link TerrainResources.onRebuilt}), whose slot is past the new
   * count or whose offsets the new vertex path does not take; or, on a lit or wireframe layout, a
   * bake without R10's layers; else `uploaded`.
   * @throws RangeError also for class weights, a maturity layer's codes or nodes, a horizon map or
   * a survey mask of another size than a slot's, a field level that is not an integer, or, on a
   * clustered layout, a bake without its origin or height range, before any write.
   * @throws RangeError if an array's length is not the layout's, which no bake of the setting gives.
   */
  upload(patch: SlotUpload): SlotUploadResult {
    const { layout, fields } = this.#made;
    const { slot } = patch;
    if (!Number.isInteger(slot) || slot < 0 || slot >= layout.slots.slotCount) {
      return { kind: "refused", reason: "slot-outside-layout" };
    }
    if (fields.has("offsets") === (patch.offsets === null)) {
      return { kind: "refused", reason: "vertex-path-mismatch" };
    }
    const { layers } = patch;
    const masked = TERRAIN_SHADING_TRAITS[layout.shading].surveyMask;
    if (masked && layers === null) {
      return { kind: "refused", reason: "layers-missing" };
    }
    const weightsBytes = layers?.weights.length ?? 0;
    if (this.#made.lit !== null && weightsBytes !== 0 && weightsBytes !== CLASS_WEIGHTS_BYTES) {
      throw new RangeError(
        `class weights of ${String(weightsBytes)} B, where a slot holds ${String(CLASS_WEIGHTS_BYTES)} B`,
      );
    }
    const maturity = layers?.maturity;
    if (
      this.#made.lit !== null &&
      maturity !== undefined &&
      (maturity.codes.byteLength !== CLASS_MATURITY_BYTES ||
        maturity.nodes.byteLength !== CLASS_NODES_BYTES)
    ) {
      throw new RangeError(
        `a maturity layer of ${String(maturity.codes.byteLength)} B of codes and ` +
          `${String(maturity.nodes.byteLength)} B of nodes, where a slot holds ` +
          `${String(CLASS_MATURITY_BYTES)} B and ${String(CLASS_NODES_BYTES)} B`,
      );
    }
    const horizonBytes =
      (layers?.horizonNear.byteLength ?? 0) + (layers?.horizonFar.byteLength ?? 0);
    if (
      this.#made.lit !== null &&
      horizonBytes !== 0 &&
      (horizonBytes !== HORIZON_MAP_BYTES || layers?.horizonFar.byteLength !== HORIZON_FAR_BYTES)
    ) {
      throw new RangeError(
        `a horizon map of ${String(horizonBytes)} B, where a slot holds ${String(HORIZON_MAP_BYTES)} B`,
      );
    }
    if (
      this.#made.clusterRecords !== null &&
      (patch.originM === undefined || patch.heightRangeM === undefined)
    ) {
      throw new RangeError(
        "a clustered layout's upload needs its bake's origin and height range for its cluster records",
      );
    }
    const surveyMask =
      masked && layers !== null
        ? packSurveyMask(layers.surveyMask, surveyCellCode(patch.key.level, layers.fieldLevel))
        : null;
    this.#checkLength("heights", patch.heights.byteLength);
    if (patch.offsets !== null) {
      this.#checkLength("offsets", patch.offsets.byteLength);
    }
    const { atlas } = layout;
    if (atlas !== null) {
      const n = atlas.samplesPerSide;
      if (patch.normals.length !== n * n * 2) {
        throw new RangeError(`${patch.normals.length / 2} normals, where a tile holds ${n} × ${n}`);
      }
    }
    // In one staged scope, so that a bake's bytes never wait on the GPU process's command stream
    // (lane perf-page-long-tasks): they reach the slot before any later submission, as before.
    const opaqueBlocks = this.#engine.stagedWrites(TERRAIN_UPLOAD_LABEL, () => {
      let blocks: TerrainOpaqueBlocks | null = null;
      this.#writeField("heights", slot, patch.heights);
      if (patch.offsets !== null) {
        this.#writeField("offsets", slot, patch.offsets);
      }
      writeSlotRecord(
        this.#slotRecord,
        0,
        patchTerms(patch.key, this.#figure, patch.originHeightM),
        patch.skirtDepthM,
        patch.clusterErrors ?? null,
      );
      if (patch.padWords !== undefined) {
        const pad = new Uint32Array(this.#slotRecord, SLOT_PAD_OFFSET_BYTES, 2);
        pad[0] = patch.padWords[0] >>> 0;
        pad[1] = patch.padWords[1] >>> 0;
      }
      this.#engine.writeBuffer(
        this.#made.slotRecords,
        slot * SLOT_RECORD_BYTES,
        this.#slotRecordBytes,
      );
      const made = this.#made;
      if (made.normals !== null) {
        this.#writeNormals(slot, made, patch.normals);
      }
      const lit = this.#made.lit;
      if (lit !== null && layers !== null) {
        const { weights } = layers;
        // The slot's class layers: its weights (zeros where the bake skipped them), then its laws,
        // then, with a maturity layer, its codes and its nodes. Without one nothing more is written:
        // the laws' flags are clear, so a reused slot's stale codes and nodes are never read.
        this.#writeField(
          "class-layers",
          slot,
          weights.length === 0 ? new Uint8Array(CLASS_WEIGHTS_BYTES) : weights,
        );
        const { equatorialRadiusM: a, polarRadiusM: c } = this.#figure;
        this.#writeField(
          "class-layers",
          slot,
          packClassLaws(
            layers.photometry,
            this.#rows,
            c / a,
            maturity !== undefined,
            paletteMeltSlots(layers.palette),
            // A bake of no edge seed keys no slot, nor does the lever off: its edges are drawn as
            // its weights leave them.
            layers.edgeSeed === undefined || !this.#classEdges
              ? []
              : paletteEdgeKeys(layers.palette, layers.edgeSeed),
          ),
          CLASS_WEIGHTS_BYTES,
        );
        if (maturity !== undefined) {
          // Little-endian, as every target of the client is: vertex v's word holds its code at n in
          // its low half and at n − 1 in its high half, as `unpack2x16unorm` reads them.
          this.#writeField(
            "class-layers",
            slot,
            maturity.codes,
            CLASS_WEIGHTS_BYTES + CLASS_LAWS_BYTES,
          );
          this.#writeField(
            "class-layers",
            slot,
            packClassNodes(maturity.nodes, layers.photometry, c / a),
            CLASS_WEIGHTS_BYTES + CLASS_LAWS_BYTES + CLASS_MATURITY_BYTES,
          );
        }
        this.#writeTable(lit);
        this.#writeHorizon(slot, layers);
      }
      if (surveyMask !== null) {
        this.#writeField("survey-mask", slot, surveyMask);
      }
      const clusterRecords = this.#made.clusterRecords;
      if (
        clusterRecords !== null &&
        patch.originM !== undefined &&
        patch.heightRangeM !== undefined
      ) {
        blocks = writeTerrainClusterRecords(
          this.#planet,
          {
            key: patch.key,
            originM: patch.originM,
            heightRangeM: patch.heightRangeM,
            skirtDepthM: patch.skirtDepthM,
            ...(patch.clusterErrors === undefined ? {} : { clusterErrors: patch.clusterErrors }),
            ...(surveyMask === null ? {} : { surveyMask }),
          },
          new DataView(this.#clusterRecord),
          0,
        );
        this.#engine.writeBuffer(
          clusterRecords,
          slot * CLUSTER_RECORDS_SLOT_BYTES,
          new Uint8Array(this.#clusterRecord),
        );
        // The slot's new clusters were seen in no view's last frame (plan R14, R14.T3.d).
        for (const buffers of made.clusters.values()) {
          this.#engine.writeBuffer(buffers.history, slot * CLUSTER_HISTORY_SLOT_BYTES, NO_HISTORY);
        }
      }
      return blocks;
    });
    return opaqueBlocks === null ? UPLOADED : { kind: "uploaded", opaqueBlocks };
  }

  /**
   * Writes the normals tile of the bake `slot` holds, and nothing else: a drafted bake made whole by
   * its refined normals (plan R10, R10.T6.a's progressive bake), its slot's other fields as its
   * {@link TerrainResources.upload} wrote them.
   *
   * @returns `refused` with nothing written for a slot past the layout's count, as `upload`'s.
   * @throws RangeError for a layout that holds no normals (the wireframe's), or normals of another
   *   count than a tile's.
   */
  uploadNormals(slot: number, normals: Float16Array): SlotUploadResult {
    const made = this.#made;
    if (!Number.isInteger(slot) || slot < 0 || slot >= made.layout.slots.slotCount) {
      return { kind: "refused", reason: "slot-outside-layout" };
    }
    const { atlas } = made.layout;
    if (made.normals === null || atlas === null) {
      throw new RangeError("the layout holds no normals to write");
    }
    const n = atlas.samplesPerSide;
    if (normals.length !== n * n * 2) {
      throw new RangeError(`${normals.length / 2} normals, where a tile holds ${n} × ${n}`);
    }
    this.#engine.stagedWrites(TERRAIN_NORMALS_LABEL, () => {
      this.#writeNormals(slot, made, normals);
    });
    return UPLOADED;
  }

  /**
   * Writes a frame's instances and contacts into `view`'s buffers and sets its indirect draw's
   * instance count.
   *
   * @throws RangeError if `instances` holds more records than the buffer, whose capacity is the
   * slot count.
   */
  writeFrame(
    instances: InstanceRecords,
    contacts: ContactRecords,
    view: string = DEFAULT_TERRAIN_VIEW,
  ): void {
    const made = this.#made;
    if (instances.count > made.layout.slots.slotCount) {
      throw new RangeError(
        `${instances.count} instances exceed the ${made.layout.slots.slotCount} slots`,
      );
    }
    const buffers = this.viewBuffers(view);
    if (instances.count > 0) {
      this.#engine.writeBuffer(buffers.instances, 0, instances.bytes());
    }
    this.#engine.writeBuffer(buffers.contacts, 0, contacts.bytes());
    const frame = this.#made.resolveFrames.get(view);
    if (frame !== undefined) {
      this.#writeResolveContacts(frame, contacts);
    }
    this.#instanceCount[0] = instances.count;
    // `instanceCount` is the second of drawIndexedIndirect's five words.
    this.#engine.writeBuffer(buffers.indirect, 4, this.#instanceCount);
  }

  /**
   * Writes a frame's interior patches' records into `view`'s interior buffers and sets their
   * indirect draw's instance count (plan R14, R14.T1.a); nothing on a layout without them.
   *
   * @throws RangeError if `instances` holds more records than the buffer, whose capacity is the
   * slot count.
   */
  writeInterior(instances: InstanceRecords, view: string = DEFAULT_TERRAIN_VIEW): void {
    const made = this.#made;
    if (instances.count > made.layout.slots.slotCount) {
      throw new RangeError(
        `${instances.count} interior instances exceed the ${made.layout.slots.slotCount} slots`,
      );
    }
    const interior = this.viewBuffers(view).interior;
    if (interior === null) {
      return;
    }
    if (instances.count > 0) {
      this.#engine.writeBuffer(interior.instances, 0, instances.bytes());
    }
    this.#instanceCount[0] = instances.count;
    this.#engine.writeBuffer(interior.indirect, 4, this.#instanceCount);
  }

  /**
   * Writes a frame's phase records into `view`'s phases buffer, one a drawn patch in its instances'
   * order (R10.T11), or with `records` `interior` into its interior patches' (plan R14,
   * R14.T4.c); nothing on a layout other than the wireframe's, or with none this frame.
   *
   * @throws RangeError if `phases` holds more records than the buffer, whose capacity is the slot
   * count.
   */
  writePhases(
    phases: WirePhaseRecords,
    view: string = DEFAULT_TERRAIN_VIEW,
    records: "drawn" | "interior" = "drawn",
  ): void {
    const made = this.#made;
    if (phases.count > made.layout.slots.slotCount) {
      throw new RangeError(
        `${phases.count} phase records exceed the ${made.layout.slots.slotCount} slots`,
      );
    }
    const buffers = this.viewBuffers(view);
    const buffer = records === "interior" ? buffers.interiorPhases : buffers.phases;
    if (buffer !== null && phases.count > 0) {
      this.#engine.writeBuffer(buffer, 0, phases.bytes());
    }
  }

  /**
   * Releases every handle the resources made on the current device, every view's buffers with
   * them, and stops following restores (decision-r10-t16-contracts §1). A caller never disposes of
   * resources a frame not yet submitted draws.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    this.#offRestored();
    this.#rebuilt.clear();
    this.#release(this.#made);
  }

  /**
   * Releases every handle of `made`: the slot buffers, records and atlas, the meshes, the table and
   * the views'. Each release is tried whatever the one before did; one that throws, a bug (a handle
   * released twice), is reported, so that a restore always goes on to make the resources again
   * and a disposal releases the rest (the batch review's S3).
   */
  #release(made: Made): void {
    const { lit, normals, interiorMesh, clusterMesh, clusterIdMesh, screenMesh, clusterRecords } =
      made;
    const releases: Array<() => void> = [
      ...[...made.fields.values()].map((buffer) => () => {
        this.#engine.releaseBuffer(buffer);
      }),
      () => {
        this.#engine.releaseBuffer(made.slotRecords);
      },
      ...(normals === null
        ? []
        : [
            (): void => {
              this.#engine.releaseTexture(normals);
            },
          ]),
      () => {
        this.#engine.releaseMesh(made.mesh);
      },
      ...(interiorMesh === null
        ? []
        : [
            (): void => {
              this.#engine.releaseMesh(interiorMesh);
            },
          ]),
      ...(clusterMesh === null
        ? []
        : [
            (): void => {
              this.#engine.releaseMesh(clusterMesh);
            },
          ]),
      ...(clusterIdMesh === null
        ? []
        : [
            (): void => {
              this.#engine.releaseMesh(clusterIdMesh);
            },
          ]),
      ...(screenMesh === null
        ? []
        : [
            (): void => {
              this.#engine.releaseMesh(screenMesh);
            },
          ]),
      ...(clusterRecords === null
        ? []
        : [
            (): void => {
              this.#engine.releaseBuffer(clusterRecords);
            },
          ]),
      ...(lit === null
        ? []
        : [
            (): void => {
              this.#engine.releaseTexture(lit.table);
            },
            ...(lit.rows === null
              ? []
              : [
                  (): void => {
                    if (lit.rows !== null) {
                      this.#engine.releaseBuffer(lit.rows);
                    }
                  },
                ]),
          ]),
      ...[...made.views.values()].map((buffers) => () => {
        this.#releaseView(buffers);
      }),
      ...[...made.casters.values()].map((casters) => () => {
        this.#releaseCasters(casters);
      }),
      ...[...made.clusters.values()].map((clusters) => () => {
        this.#releaseClusters(clusters);
      }),
      ...[...made.resolveFrames.values()].map((frame) => () => {
        this.#engine.releaseTexture(frame);
      }),
    ];
    made.views.clear();
    made.casters.clear();
    made.clusters.clear();
    made.resolveFrames.clear();
    for (const release of releases) {
      try {
        release();
      } catch (error: unknown) {
        console.error("a terrain resource could not be released:", error);
      }
    }
  }

  #releaseClusters(clusters: TerrainClusterBuffers): void {
    clusters.buckets.dispose();
    this.#engine.releaseBuffer(clusters.cullInputs);
    this.#engine.releaseBuffer(clusters.marks);
    this.#engine.releaseBuffer(clusters.tallies);
    this.#engine.releaseBuffer(clusters.history);
    this.#engine.releaseBuffer(clusters.noPyramid);
  }

  #releaseCasters(casters: TerrainCasterBuffers): void {
    for (const buffer of casters) {
      this.#engine.releaseBuffer(buffer);
    }
  }

  #releaseView(buffers: TerrainViewBuffers): void {
    this.#engine.releaseBuffer(buffers.instances);
    this.#engine.releaseBuffer(buffers.contacts);
    this.#engine.releaseBuffer(buffers.indirect);
    if (buffers.lights !== null) {
      this.#engine.releaseBuffer(buffers.lights);
    }
    if (buffers.phases !== null) {
      this.#engine.releaseBuffer(buffers.phases);
    }
    if (buffers.interior !== null) {
      this.#engine.releaseBuffer(buffers.interior.instances);
      this.#engine.releaseBuffer(buffers.interior.indirect);
    }
    if (buffers.interiorPhases !== null) {
      this.#engine.releaseBuffer(buffers.interiorPhases);
    }
  }

  /** The bytes a slot of `name` holds. */
  #slotBytes(name: SlotBufferField): number {
    const field = this.#made.layout.slots.fields.find((f) => f.name === name);
    if (field === undefined) {
      throw new RangeError(`the layout has no ${name} field`);
    }
    return field.bytes;
  }

  #checkLength(name: SlotBufferField, bytes: number): void {
    const expected = this.#slotBytes(name);
    if (bytes !== expected) {
      throw new RangeError(`${name} of ${bytes} B, where a slot holds ${expected} B`);
    }
  }

  /** Writes `data` into `slot`'s part of field `name`, `withinBytes` into the slot. */
  #writeField(name: SlotBufferField, slot: number, data: ArrayBufferView, withinBytes = 0): void {
    const buffer = this.#made.fields.get(name);
    if (buffer === undefined) {
      throw new RangeError(`the layout has no ${name} buffer`);
    }
    this.#engine.writeBuffer(buffer, slot * this.#slotBytes(name) + withinBytes, data);
  }

  /**
   * Writes `slot`'s horizon map from `layers`, the near field's words then the far field's, or
   * words of no horizon where the bake skipped it, and notes whether the slot holds one.
   */
  #writeHorizon(slot: number, layers: TerrainLayers): void {
    const { horizonNear, horizonFar } = layers;
    if (horizonNear.length === 0) {
      this.#noHorizon ??= new Uint32Array(HORIZON_MAP_BYTES / 4).fill(NO_HORIZON_WORD);
      this.#writeField("horizon-map", slot, this.#noHorizon);
      this.#horizonHeld[slot] = 0;
      return;
    }
    this.#writeField("horizon-map", slot, horizonNear);
    this.#writeField("horizon-map", slot, horizonFar, horizonNear.byteLength);
    this.#horizonHeld[slot] = 1;
  }

  #writeNormals(slot: number, made: NormalsMade, normals: Float16Array): void {
    const { atlas } = made.layout;
    const n = atlas.samplesPerSide;
    const source = new Uint16Array(normals.buffer, normals.byteOffset, normals.length);
    const stored = atlas.tileTexels;
    const gutter = NORMALS_GUTTER_TEXELS;
    const out = this.#normalsScratch;
    // Every stored texel takes the nearest sample, so the gutter repeats the tile's edge and a
    // filtered read at the edge never reaches the neighbouring tile.
    for (let y = 0; y < stored; y += 1) {
      const sy = Math.min(n - 1, Math.max(0, y - gutter));
      for (let x = 0; x < stored; x += 1) {
        const sx = Math.min(n - 1, Math.max(0, x - gutter));
        const from = 2 * (sy * n + sx);
        const to = 2 * (y * stored + x);
        out[to] = source[from] ?? 0;
        out[to + 1] = source[from + 1] ?? 0;
      }
    }
    const tile = atlasTile(atlas, slot);
    this.#engine.writeTexture(
      made.normals,
      { x: tile.x, y: tile.y, z: tile.layer },
      { width: stored, height: stored, depthOrArrayLayers: 1 },
      out,
    );
  }

  /** Uploads the phase table if its rows changed, in a larger texture where they outgrew it. */
  #writeTable(lit: LitMade): void {
    const rows = this.#rows;
    if (lit.tableVersion === rows.version) {
      return;
    }
    const laws = rows.laws;
    if (laws.length > lit.tableRows) {
      // The larger table first: one refused during a device loss (`EngineUnavailable`) leaves the
      // table held, never a released handle (the batch review's S3).
      const tableRows = Math.max(2 * lit.tableRows, laws.length);
      const table = this.#table(tableRows);
      const buffer = lit.rows === null ? null : this.#tableBuffer(tableRows);
      this.#engine.releaseTexture(lit.table);
      if (lit.rows !== null) {
        this.#engine.releaseBuffer(lit.rows);
      }
      lit.table = table;
      lit.rows = buffer;
      lit.tableRows = tableRows;
    }
    const packed = packPhaseFactorRows(laws);
    this.#engine.writeTexture(
      lit.table,
      { x: 0, y: 0 },
      { width: PHASE_TABLE_SAMPLES, height: laws.length },
      packed,
    );
    if (lit.rows !== null) {
      // The same texels, row by row, as a decorated form at its texture budget reads them.
      this.#engine.writeBuffer(lit.rows, 0, packed);
    }
    lit.tableVersion = rows.version;
  }

  #table(rows: number): TextureHandle {
    return this.#engine.createTexture({
      name: "terrain phase table",
      size: { width: PHASE_TABLE_SAMPLES, height: rows },
      dimension: "2d",
      format: "rgba32float",
      mips: 1,
      usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST,
      category: "other",
    });
  }

  /** A phase table's rows of `rows` rows as a storage buffer (R11.T2.b). */
  #tableBuffer(rows: number): BufferHandle {
    return this.#engine.createBuffer({
      name: "terrain phase table rows",
      bytes: rows * PHASE_TABLE_SAMPLES * 16,
      usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
      category: "other",
    });
  }

  /** A lit layout's phase table, holding the rows kept. */
  #makeLit(): LitMade {
    const tableRows = Math.max(LIT_TABLE_ROWS, this.#rows.laws.length);
    const lit: LitMade = {
      table: this.#table(tableRows),
      rows: this.#tableRows ? this.#tableBuffer(tableRows) : null,
      tableRows,
      tableVersion: -1,
    };
    this.#writeTable(lit);
    return lit;
  }

  /**
   * `view`'s frame buffers on `layout`: its instances, contacts and indirect arguments, on a lit
   * layout its lights, with no star until its first frame's, and on the wireframe's its phases.
   */
  #makeView(layout: TerrainLayout, view: string): TerrainViewBuffers {
    const engine = this.#engine;
    const named = (name: string): string =>
      view === DEFAULT_TERRAIN_VIEW ? `terrain ${name}` : `terrain ${name} (${view})`;
    const instances = engine.createBuffer({
      name: named("instances"),
      bytes: layout.slots.slotCount * INSTANCE_RECORD_BYTES,
      usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
      category: "other",
    });
    const contacts = engine.createBuffer({
      name: named("contacts"),
      bytes: CONTACTS_HEADER_BYTES + MAX_CONTACTS * CONTACT_RECORD_BYTES,
      usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
      category: "other",
    });
    const indirect = engine.createBuffer({
      name: named("indirect"),
      bytes: INDIRECT_ARGS_BYTES,
      usage: BUFFER_USAGE.INDIRECT | BUFFER_USAGE.COPY_DST,
      category: "other",
    });
    const traits = TERRAIN_SHADING_TRAITS[layout.shading];
    // indexCount, instanceCount, firstIndex, baseVertex, firstInstance: only the count changes.
    engine.writeBuffer(
      indirect,
      0,
      new Uint32Array([traits.litMesh ? LIT_PATCH_INDICES : PATCH_INDICES, 0, 0, 0, 0]),
    );
    let lights: BufferHandle | null = null;
    if (traits.lit) {
      lights = engine.createBuffer({
        name: named("lights"),
        bytes: TERRAIN_LIGHT_BUFFER_ROWS * 16,
        usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
        category: "other",
      });
      // No star until the view's first frame's lights: nothing is lit.
      engine.writeBuffer(lights, 0, new Float32Array(TERRAIN_LIGHT_BUFFER_ROWS * 4));
    }
    const phases = traits.phases
      ? engine.createBuffer({
          name: named("phases"),
          bytes: layout.slots.slotCount * WIRE_PHASE_RECORD_BYTES,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
          category: "other",
        })
      : null;
    // A wireframe layout's interior patches only on the cluster path (plan R14, R14.T4.c).
    const wireInterior = traits.phases && this.#clustered;
    let interior: TerrainInteriorBuffers | null = null;
    if (traits.lit || wireInterior) {
      interior = {
        instances: engine.createBuffer({
          name: named("interior instances"),
          bytes: layout.slots.slotCount * INSTANCE_RECORD_BYTES,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
          category: "other",
        }),
        indirect: engine.createBuffer({
          name: named("interior indirect"),
          bytes: INDIRECT_ARGS_BYTES,
          usage: BUFFER_USAGE.INDIRECT | BUFFER_USAGE.COPY_DST,
          category: "other",
        }),
      };
      engine.writeBuffer(interior.indirect, 0, new Uint32Array([LIT_INTERIOR_INDICES, 0, 0, 0, 0]));
    }
    const interiorPhases = wireInterior
      ? engine.createBuffer({
          name: named("interior phases"),
          bytes: layout.slots.slotCount * WIRE_PHASE_RECORD_BYTES,
          usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
          category: "other",
        })
      : null;
    return { instances, contacts, indirect, lights, phases, interior, interiorPhases };
  }

  #scratchFor(layout: TerrainLayout): Uint16Array {
    const tile = layout.shading === "wire" ? 0 : layout.atlas.tileTexels;
    return new Uint16Array(tile * tile * 2);
  }

  #make(): Made {
    const engine = this.#engine;
    const layout = terrainLayout(this.#terrain, engine.capabilities, this.#shading);
    const { slotCount } = layout.slots;
    const fields = new Map<SlotFieldName, BufferHandle>();
    for (const field of layout.slots.fields) {
      if (field.storage === "storage-buffer" && field.bytes > 0) {
        fields.set(
          field.name,
          engine.createBuffer({
            name: `terrain ${field.name}`,
            bytes: fieldBufferBytes(layout.slots, field.bytes),
            usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
            category: "height-cache",
          }),
        );
      }
    }
    const slotRecords = engine.createBuffer({
      name: "terrain slot records",
      bytes: slotCount * SLOT_RECORD_BYTES,
      usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
      category: "height-cache",
    });
    const traits = TERRAIN_SHADING_TRAITS[layout.shading];
    const rest = (): MadeFields => {
      const mesh = engine.createMesh(terrainMeshSpec(layout.shading));
      const interiorMesh = traits.lit ? engine.createMesh(terrainInteriorMeshSpec()) : null;
      const clustered = this.#clustered;
      // Every view's buffers, the default view's included, are made at its first frame.
      const views = new Map<string, TerrainViewBuffers>();
      const casters = new Map<string, TerrainCasterBuffers>();
      return {
        lit: traits.lit ? this.#makeLit() : null,
        fields,
        slotRecords,
        mesh,
        interiorMesh,
        clusterMesh: clustered ? engine.createMesh(TERRAIN_CLUSTER_MESH.mesh) : null,
        clusterIdMesh: clustered && traits.lit ? engine.createMesh(TERRAIN_CLUSTER_ID_MESH) : null,
        screenMesh: clustered && traits.lit ? engine.createMesh(RESOLVE_SCREEN_MESH) : null,
        clusterRecords: clustered
          ? engine.createBuffer({
              name: "terrain cluster records",
              bytes: slotCount * CLUSTER_RECORDS_SLOT_BYTES,
              usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_DST,
              category: "geometry-clusters",
            })
          : null,
        clusters: new Map(),
        resolveFrames: new Map(),
        views,
        casters,
      };
    };
    if (layout.shading === "wire") {
      return { ...rest(), layout, normals: null };
    }
    const { atlas } = layout;
    const normals = engine.createTexture({
      name: "terrain normals",
      size: {
        width: atlas.widthTexels,
        height: atlas.heightTexels,
        depthOrArrayLayers: atlas.layers,
      },
      dimension: "2d",
      format: NORMALS_FORMAT,
      mips: 1,
      usage: TEXTURE_USAGE.TEXTURE_BINDING | TEXTURE_USAGE.COPY_DST,
      category: "height-cache",
    });
    return { ...rest(), layout, normals };
  }
}
