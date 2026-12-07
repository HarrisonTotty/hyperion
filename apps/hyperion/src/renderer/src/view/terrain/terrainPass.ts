/**
 * A body's terrain pass (plan R05, R05.T11.c, Design notes 6, 7, 10, 17 and 23; shared by the
 * views from plan R10, R10.T16.b): selection (on its own cadence), the patch cache, the
 * height-worker pool and the draw set drive each view's instanced draw of T11.a's resources with
 * T11.b's material.
 *
 * @remarks
 * One pass draws one body, in one shading, for every view that hands the body over
 * (decision-r10-live-path, D3): {@link TerrainPass.step} selects once over all of them, each with
 * its own τ, presented size and weight (R05 Design notes 23 and 24), over one cache and one lane of
 * the pool, and {@link TerrainPass.drawFor} gives each view its own draw: its instance records (the
 * draw set's patches it sees, relative to its own camera, at its own morph bands), its own contact
 * records and lights, and its own annunciation's debounce. {@link TerrainPass.frame} is the descent
 * spike's single view, a step and a draw, as R05 built it.
 *
 * Selection is pure and costly, so the pass re-runs it only when its inputs move enough
 * (decision-r05-patch-demand.md, 4d): on a change of the views, setting, viewport, field of view,
 * contacts, baked height ranges, level table or survey; an orientation change of more than one
 * pixel's angle in any view; or a camera move of more than {@link RESELECT_MOVE_FRACTION} = m ÷
 * (1 + m), for m = `SELECTION_MARGIN`, of the box distance to the nearest selected patch the view
 * sees that is not at the finest level (with none, the view's own nearest surveyed ground,
 * `Selection.nearestSurveyByViewM`). It selects at τ ÷ (1 + m), so that the drawn error stays within
 * τ between runs, and with a budget of half the cache's slots (4b). Under
 * {@link TerrainPassOptions.frustumMargin}'s `motion`, the terrain session's, each view's frustum
 * is opened for selection by its motion ({@link frustumMarginRad}). The morph bands are computed at
 * τ, raised where the budget binds ({@link effectiveTauPx}). The draw set is resolved when
 * selection runs, in place by one `DrawSetResolver` per cache, with its morph holds at its
 * coarse–fine edges and corners (`CoarseFineHolds`, R10.T8.c), the same for every view, and each
 * view's instance and contact records are written every frame into buffers made once.
 *
 * A body's pass follows its field as it grows (R10 Design note 16, as T6.b and T8.b built the
 * rebake rule): {@link TerrainPass.setLevels} takes each block's level table, and
 * {@link TerrainPass.fieldChanged} each block's change, asking again, at its last priority, for each
 * resident patch the rule names while its old bake stays drawn, and telling the caller once those
 * bakes have landed, so that the body's GPU coverage mask takes the block's cells only then
 * (decision D7). Given the body's survey ({@link TerrainPassOptions.survey}), selection leaves the
 * bare ground to the reference surface (D6). Once every height worker is lost, the pass asks for
 * nothing more and draws nothing, and each view's frame carries the fault
 * ({@link TERRAIN_NOT_AVAILABLE}); likewise once its session halts it ({@link TerrainPass.halt}),
 * with the cause the session gives (plan R10, R10.T16.e).
 *
 * Positions follow R02's differencing: patch origins and contacts are body-fixed `f64`, rotated
 * into the body's non-rotating axes, less the camera in those axes, and narrowed once into the
 * records; the view's rotation is the camera's orientation in the body's axes.
 *
 * A body's patches baked with their class weights take R10's lit material (R10.T10.b,
 * `terrainMaterial.ts`), lit by the frame's {@link TerrainFrameInput.lighting}; a body's baked
 * without them take the wireframe's depth with its contours and graticule (R10.T11,
 * `terrainWire.ts`), drawn by each frame's {@link TerrainFrameInput.wire}; the test planet keeps
 * R05's material and its one sun.
 *
 * {@link TerrainPass.dispose} releases every handle the pass made on the current device: its
 * resources, every view's, its mesh, its materials and its tables of no air
 * (decision-r10-t16-contracts §1).
 *
 * For a view's frame (plan R10, R10.T16.c) a lit pass also gives the terrain as depth alone, for
 * the symbology's pass over the image ({@link TerrainPass.symbologyDepthMaterial}, drawn with a
 * view's draw's resources), whether a view's frame may give the body's coverage mask before its
 * draw ({@link TerrainPass.maskReadyFor}), and the heights of its resident bakes that the survey
 * edge's rim and its note's line of sight read ({@link TerrainPass.heights}).
 *
 * On the high setting a lit pass also draws each view's shadow cascades (plan R10, R10.T9.b;
 * Design note 11; decision-r10-t9b-design), for the body that takes them in the view's frame
 * ({@link TerrainFrameInput.takesCascades}): {@link TerrainPass.drawFor} fits the four cascades to
 * the view (R10.T9.a's `fitCascades`, the view's snapped centres carried from its frame before)
 * and to the top edge of star 0's disc (decision-r10-t9b-penumbra), so that their shadow begins
 * where the horizon map's share m reaches 0 and min(m, c′) is m across the penumbra (non-terrain
 * casters' shadows are short by about half a penumbra, ρL, 4.7 cm at 10 m), culls the view's own
 * records into each cascade by its light-space box and T9.a's caster reach,
 * and renders the four caster passes into the session's one set ({@link TerrainShadows}) before
 * it returns, so that they are submitted before the bodies pass its draw is drawn in; the lit draw
 * binds the set, or the placeholder where none exists, and receives the cascades through its
 * `Draw` ({@link CascadeUniforms}).
 */

import type { Quaternion } from "../camera/pose";
import { conjugate, multiply, quaternionFromRows, rotationRows } from "../camera/quaternion";
import type { ViewId } from "../camera/state";
import type { KernelPair } from "../engine/kernels";
import { EngineUnavailable } from "../engine/resilientEngine";
import type { BucketDrawBase, ClusterBuckets } from "../clusters/buckets";
import {
  CLUSTER_COMPACT,
  COMPACT_PHASES,
  compactWorkgroups,
  packCompactParams,
} from "../clusters/compact";
import {
  CLUSTER_CULL_KERNEL,
  CLUSTER_CULL_OCCLUSION_KERNEL,
  CULL_INPUT_WHOLE,
  receiversRefuse,
} from "../clusters/cull";
import { CLUSTER_SHAPE_CODE } from "../clusters/record";
import {
  cullHorizonOf,
  type CameraCullPass,
  type CascadeCullPass,
  type CullParams,
  type CullPass,
  CULL_PARAMS_BYTES,
  CULL_PASS_BYTES,
  MAX_CULL_PASSES,
  packCullParams,
  packCullPasses,
} from "../clusters/cullPass";
import {
  type DepthPyramid,
  type FrameOcclusion,
  HZB_PARAMS_BYTES,
  hzbAxesOf,
  packHzbParams,
} from "../clusters/hzb";
import { cascadeCullPasses } from "../clusters/receivers";
import {
  largestStrideErrorsM,
  NO_STRIDE_EDGE_BANDS,
  NO_STRIDE_SCALE,
  patchStrideScale,
  STRIDE_BAND_FRACTION,
  type StrideErrorsM,
  type StrideScale,
} from "../clusters/strides";
import { resolveUniforms } from "../clusters/resolve";
import { ClusterOverCounts } from "../clusters/overCount";
import { type ClusterPassStats, ClusterStats } from "../clusters/stats";
import {
  type EdgeMaskRecord,
  type EdgeStandInForm,
  edgeStandInForm,
  shareMaskRuns,
  TERRAIN_INPUT_EDGE_MASK,
  TERRAIN_INPUT_STAND_IN_BITS,
  TERRAIN_INPUT_SURVEYED,
  type TerrainOpaqueBlocks,
  TERRAIN_PAGE_CLUSTERS,
  TERRAIN_SUB_PATCH_MASK,
} from "../clusters/terrain";
import { type Stride, TERRAIN_DISCARD_TEMPLATES } from "../clusters/templates";
import { type Rotation3, rotateToBodyFixed } from "../coords/rotation";
import type {
  ComputeHandle,
  DepthLayerPass,
  DrawItem,
  MaterialHandle,
  MeshHandle,
  RenderEngine,
  TextureHandle,
  ViewSize,
} from "../engine/types";
import type { BufferHandle } from "../engine/types";
import {
  createAirlessTables,
  surfaceLightingDrawTextures,
  type SurfaceLightingTables,
} from "../atmosphere/surfaceLighting";
import {
  type GeometrySettings,
  type QualitySetting,
  SETTINGS,
  TERRAIN_SETTINGS,
  type TerrainSettings,
} from "../quality/qualitySetting";
import { norm, sub, type Vec3, vec3 } from "../../geometry/vec3";
import {
  TERRAIN_NOT_AVAILABLE,
  type TerrainAnnunciation,
  TerrainAnnunciationDebounce,
  type TerrainConditions,
  type TerrainFault,
} from "./annunciation";
import { distanceToBoxM, relativeBounds } from "./bounds";
import {
  type CacheInsert,
  type CachePressure,
  type DrawSet,
  DrawSetResolver,
  PatchCache,
} from "./cache";
import { CoarseFineHolds, TransitionFades } from "./coarseFineHolds";
import { frustumOf, horizonCone, inFrustum } from "./cull";
import { type StillTile, tileFrustum } from "../stills/stillPlan";
import { vertexSpacing } from "./cube";
import { drawsCells, pixelAngleRad } from "./handover";
import { TERRAIN_SHADOW_PASS_LABEL, terrainMaterialSpec } from "./gpu/material";
import {
  CLUSTER_HISTORY_SLOT_BYTES,
  CLUSTER_LIT_LATE_PASS,
  CLUSTER_LIT_PASS,
  CLUSTER_OVERLAY_PASS,
  DEFAULT_TERRAIN_VIEW,
  isInteriorBake,
  LIT_INTERIOR_INDICES,
  LIT_PATCH_INDICES,
  PATCH_INDICES,
  TERRAIN_CLUSTER_MESH,
  normalsAtlasOf,
  surveyCellCode,
  type TerrainLayout,
  TerrainResources,
  type TerrainViewBuffers,
} from "./gpu/resources";
import {
  CLASS_MORPH,
  cellAncestorPlace,
  MAX_CELL_ANCESTOR_LEVELS,
  ContactRecords,
  DATUM_SLOT,
  fadeWord,
  INSTANCE_FADES_WORD,
  INSTANCE_PARENT_SLOT_WORD,
  INSTANCE_RECORD_BYTES,
  INSTANCE_SLOT_WORD,
  MIX_STEPS,
  InstanceRecords,
  NO_PARENT_SLOT,
  PARENT_MIX_SLOT,
  parentQuadrant,
  clusterSubPatchOf,
  subPatchOf,
  WirePhaseRecords,
  withEdgeWeight,
} from "./gpu/uniforms";
import { MAX_LEVEL, type PatchKey, parentKey, patchKeyString } from "./patchKey";
import { type StrideEdgePatch, StrideEdges } from "./strideEdges";
import { StrideHoldFades } from "./strideHoldFades";
import {
  bandLimitM,
  lowestHeightM,
  type PlanetGeometry,
  planetGeometry,
  surfacePoint,
} from "./planet";
import { type MorphSpans, TimeMorph } from "./timeMorph";
import {
  finestPatchSizeM,
  forcedRadiusM,
  type GroundContact,
  heldGroundUnder,
  heldRadiusM,
  morphRampM,
} from "./grounded";
import {
  MAX_SELECTION_VIEWS,
  PATCH_LIT_TRIANGLES,
  type PatchRequest,
  type Selection,
  type SelectionInput,
  selectionErrorM,
  selectPatches,
  splitKeysOf,
  type SurveyLookup,
  type TriangleBudget,
  type ViewSelectionInput,
} from "./select";
import { PatchKeyTable } from "./patchKeyTable";
import {
  LOOKAHEAD_COST_STEPS,
  LOOKAHEAD_SAMPLES,
  LOOKAHEAD_SLOW_EVERY,
  lookaheadInput,
  lookaheadSeconds,
  type MovingCamera,
  moving,
  slowSelection,
  timeToNeedS,
  type ViewMotion,
} from "./lookahead";
import { joinDemand } from "./priority";
import { RESELECT_MOVE_FRACTION, selectionTolerancePx } from "./selectionTolerance";
import { PATCH_VERTICES_PER_SIDE, TERRAIN_SHADING_TRAITS, type TerrainShading } from "./slotLayout";
import { ResidentRocks, type ResidentRocksView } from "../surface/scatter/residentRocks";
import type { RockPageBuilder } from "../clusters/meshPageProducer";
import {
  ROCK_CASCADE_PASS,
  ROCK_CLUSTER_MESH,
  type RockCullInput,
  type RockFrameCounts,
  type RockIdsInput,
  type RockPack,
  RockView,
  type RockVisibility,
} from "../surface/scatter/rockDraw";
import {
  packRockBedrock,
  rockBedrockUniformArrays,
  type RockBedrockUniformArrays,
  rockCasterMaterialSpec,
  rockIdMaterialSpec,
  rockLitMaterialSpec,
  rockResolveMaterialSpec,
  rockWireMaterialSpec,
} from "../surface/scatter/rockMaterial";
import { RockMeshes, type RockPoolRegion } from "../surface/scatter/rockMeshes";
import {
  couldTouch,
  type RockDrawnPatch,
  ROCK_DETAIL_PX,
  rocksLimitDetail,
  rocksToDraw,
} from "../surface/scatter/rockSelection";
import { wireframeToleranceRad } from "../wireframe/meshOccluders";
import { ResidentHeights, type ResidentHeightsView } from "./residentHeights";
import { DrawnGround, type DrawnGroundView } from "./drawnGround";
import {
  type TerrainMaterialKind,
  type TerrainMaterialSource,
  terrainMaterialOf,
} from "./materialSet";
import {
  type CascadeIndex,
  cascadeUniforms,
  type CascadeUniforms,
  packCascadeUniforms,
} from "./shadows/cascadeShadow";
import {
  type CascadeInput,
  type CascadeSet,
  discTopDirection,
  FarCascadeHolds,
  type FarCascadePlan,
  fitCascades,
} from "./shadows/cascades";
import { CascadeReuse, TerrainShadows } from "./shadows/terrainShadows";
import { CLOUD_TEXTURES, type CloudBodyGpu } from "../clouds/cloudLayer";
import {
  DISC_NORMALS_TEXTURE,
  RESOLVE_FRAME_TEXTURE,
  SHADOW_CASCADES_TEXTURE,
  type TerrainLighting,
} from "./terrainMaterial";
import { CONTOUR_PX, contourPhase, type GraticulePatch, graticulePatch } from "./terrainWire";
import type {
  BakedPatch,
  BakeSettings,
  FieldBlockAnswer,
  HeightSourceSetting,
} from "./workers/messages";
import { draftVertexBits, mergeRefinedNormals } from "./workers/draftNormals";
import type { RefinedDraft, RefineRequest } from "./workers/pool";
import { needsRebake, type RebakeLayers } from "./workers/rebake";
import { DetailSetBake, type DetailSetSource } from "../surface/decoration/detailTextureBake";
import {
  decorationLevelOrNull,
  decorationPxPerRad,
  decorationSeed,
} from "../surface/decoration/decorationLattice";
import {
  type DecorationBodyInputs,
  type DecorationConditions,
  DECORATION_TEXTURE,
  decorationUniformArrays,
  type DecorationUniformArrays,
  PHASE_FACTOR_ROWS,
  TerrainDecoration,
} from "../surface/decoration/terrainDecoration";
import {
  PEBBLE_FADE_PX,
  PEBBLE_LARGEST_DIAMETER_M,
  pebbleLatticeLevels,
} from "../surface/scatter/pebbleLaw";
import type { ScatterPatchReach, ScatterPatchRecord } from "../surface/scatter/pebblePlace";
import type { ScatterBox } from "../surface/scatter/scatterCull";
import type { ScatterKernelSource } from "../surface/scatter/scatterKernels";
import { ScatterPass, scatterDrawn } from "../surface/scatter/scatterPass";

export { DEFAULT_TERRAIN_VIEW } from "./gpu/resources";

/**
 * A view of a pass: a `VIEW` view's own {@link ViewId}, or the descent spike's single view,
 * {@link DEFAULT_TERRAIN_VIEW}, which no `ViewId` can be (the batch review's C4).
 */
export type TerrainViewId = ViewId | typeof DEFAULT_TERRAIN_VIEW;

/**
 * How a pass opens each view's frustum for its selection (plan R10, R10.T16; the batch review's
 * S6): `none`, the camera's own frustum, as R05's spike selects; `motion`, opened by
 * {@link frustumMarginRad}, so that a view turning or moving between selections, or drawing a frame
 * after the step that selected for it, finds its leading edge selected, and with a step's clock
 * held at its widest a while ({@link heldFrustumMargin}).
 */
export type TerrainFrustumMargin = "none" | "motion";

/** A cluster path's refusal (Design note 16): what was refused, and why. */
function refusalOf(name: string, reason: unknown): string {
  return `${name} refused: ${reason instanceof Error ? reason.message : String(reason)}`;
}

/** The label of the cluster cull's dispatch in `PassTimes` (plan R14, R14.T1.b). */
export const TERRAIN_CLUSTER_CULL_LABEL = "terrain cluster cull";

/** The label of the lit pass's stable compaction's three dispatches (plan R14, R14.T2.a). */
export const TERRAIN_CLUSTER_COMPACT_LABEL = "terrain cluster compact";

/** The cascades' passes' names in the cluster counters (plan R14, R14.T1.b), nearest first. */
export const CASCADE_PASS_NAMES: readonly [string, string, string, string] = [
  "cascade 1",
  "cascade 2",
  "cascade 3",
  "cascade 4",
];

/**
 * The most a view's frustum is opened by under `motion`, rad (about 5.7°): a view that jumps between
 * two steps, as a scene's camera cut does, would otherwise select most of a hemisphere.
 */
export const MAX_FRUSTUM_MARGIN_RAD = 0.1;

/**
 * How far through a level's distance band the CDLOD morph to its parent begins (Design note 6): a
 * hand value, the morph taking the band's outer 30% (Strugar 2009 morphs over an outer part of
 * each range and leaves its size free). T18 may revisit it.
 */
export const MORPH_START_FRACTION = 0.7;

/**
 * The extra skirt margin the height workers bake with, metres: `heightBake.ts`'s `bakeKey` passes
 * none, so selection's inherited ranges reach the skirts' bottoms by the bound and the step alone.
 */
export const WORKER_SKIRT_MARGIN_M = 0;

/** The visual albedo the spike shades with, a hand value (Design note 17). */
export const SPIKE_ALBEDO = 0.15;

/**
 * How a source's patches are shaded: R10's lit material for a body baked with its class weights,
 * the wireframe's depth and contours for a body baked without them (R10.T11; decision D10), and
 * R05's spike shading for the test planet.
 */
export function terrainShadingOf(source: HeightSourceSetting): TerrainShading {
  let shading: TerrainShading;
  switch (source.kind) {
    case "test-planet":
      shading = "spike";
      break;
    case "body":
      switch (source.weights) {
        case "baked":
          shading = "lit";
          break;
        case "skipped":
          shading = "wire";
          break;
      }
      break;
  }
  return shading;
}

/**
 * A wireframe view's contours and graticule over a body's terrain this frame (plan R10, R10.T11;
 * Design note 14), which the wireframe's pass draws with its depth.
 */
export interface TerrainWireFrameInput {
  /** The view's contour interval, m (`terrainWire.ts`' `contourInterval`). */
  readonly intervalM: number;
  /**
   * The field's sea level, m above the datum, where the world has a sea, at which the coastline is
   * drawn; `null` where it has none.
   */
  readonly seaLevelM: number | null;
  /** The device px drawn for each CSS px of a line (`ViewStrokes.strokeScale`). */
  readonly strokeScale: number;
  /**
   * The body's graticule as the view's draw list draws it (R02's `graticule`): its step, rad, and
   * its thin and heavy widths and its casing's on each side, device px; `null` where it draws none.
   */
  readonly graticule: {
    readonly stepRad: number;
    readonly thinPx: number;
    readonly heavyPx: number;
    readonly casingPx: number;
  } | null;
  /** `--text-muted`, `--text` and `--surface-0` as linear colours, alpha 1 (`linearColour`). */
  readonly colours: {
    readonly muted: Float32Array;
    readonly text: Float32Array;
    readonly casing: Float32Array;
  };
  /**
   * The draw list's slope term, device px (`WireframeDrawList.occluderSlopePx`), carried and, since
   * R10.T16.c's grazing fix, unread by `terrainWire.wgsl`, whose depth is pushed by its constant
   * fraction alone.
   */
  readonly occluderSlopePx: number;
}

/** A frame's lights of a lit terrain, with its body's atmosphere tables where it has one. */
export interface TerrainFrameLighting extends TerrainLighting {
  /** The body's tables (`surfaceLightingTablesOf`); absent for a body without an atmosphere. */
  readonly atmosphere?: SurfaceLightingTables;
  /**
   * The body's clouds this frame (plan R11, R11.T7.b; `CloudLayers.frame`), whose light on the
   * ground the lit forms' cloudy forms take (`cloudLight.ts`), given where the setting's
   * `cloudShadows` is on; absent, the plain forms draw it, writing neither of R11's hooks.
   */
  readonly clouds?: CloudBodyGpu;
}

/**
 * The height pool the pass drives: a lane of T10's `HeightWorkerPool` (`HeightWorkerPool.lane`,
 * R10.T16.b), the descent spike's pool of one lane, or a test's fake.
 */
export interface TerrainPool {
  reprioritise(demand: ReadonlyArray<PatchRequest>): void;
  onBaked(cb: (bake: BakedPatch) => void): () => void;
  terminate(): void;
  /**
   * Listens for the requests given up because their bake failed (R10.T16.b: a rebake given up
   * leaves its old bake drawn); absent, none is told.
   */
  onFailed?(cb: (failure: { readonly keyString: string }) => void): () => void;
  /**
   * Whether the pool can bake nothing more, every worker lost (R10.T16.b's fault); absent, it is
   * never so, as for the descent spike's pool.
   */
  readonly unavailable?: boolean;
  /**
   * Asks for the normals a drafted bake left between its vertices ({@link BakedPatch.drafted};
   * R10.T6.a's progressive bake), at a lower priority than any bake; absent, a draft stays drawn.
   */
  refine?(r: RefineRequest): void;
  /** Drops a refinement asked, whose answer is then not told. */
  dropRefinement?(keyString: string): void;
  /** Listens for refined normals; returns the function that stops listening. */
  onRefined?(cb: (refined: RefinedDraft) => void): () => void;
  /** The refinements asked and not yet told; absent, none. */
  readonly refiningCount?: number;
}

/**
 * Makes the pass's pool for the layout's bake settings; called again after a device rebuild: the
 * terrain session's gives a new lane of its one pool (R10.T16.b), so that no field is posted again.
 */
export type TerrainPoolFactory = (bake: BakeSettings) => TerrainPool;

/** The view the pass draws, in the body's non-rotating axes. */
export interface TerrainView {
  /** The body's rotation, body-fixed axes into its non-rotating axes. */
  readonly rotation: Rotation3;
  /** The camera less the body's centre, in the body's non-rotating axes, metres (`f64`). */
  readonly cameraM: Vec3;
  /** The camera's orientation in the body's non-rotating axes. */
  readonly orientation: Quaternion;
  readonly fovXRad: number;
  /**
   * The size it selects at: the presented size, device px, ÷ max(1, the display's device-pixel
   * ratio), its CSS px (`selectionViewport`; R05 Design note 23).
   */
  readonly viewport: ViewSize;
}

/** One frame's inputs. */
export interface TerrainFrameInput {
  readonly view: TerrainView;
  /**
   * The view's class sets on a lit pass (lane fix-coast-class-map; `terrainLit.wgsl`'s
   * `class_sets`), its session's where the body's class map reads its refined texels at their
   * cells' corners (the worker's map from generator version 28): `cellFade`, 0 to 1, the fade to the class
   * weights of each patch's ancestor of the field's cells' level (`surveyedFloorLevel`) near the
   * hand-over range, and `morph`, whether a patch's class weights morph to its parent's by its morph
   * factor. Absent, neither: every texel shaded as before, bit for bit.
   */
  readonly classSets?: { readonly cellFade: number; readonly morph: boolean };
  /**
   * The weight, 0 to 1, of a lit pass's own and parent class sets' shaped edges (lane
   * fix-jagged-biome-edges, part 2; `handover.ts`' `terrainEdgeWeight` of the view's range ratio),
   * written into each record (`InstanceRecords.setEdgeWeight`) whether or not it takes class sets;
   * absent, 0, held out, as where the session knows no range.
   */
  readonly edgeWeight?: number;
  /** Grounded and descending bodies, body-fixed (Design note 9). */
  readonly grounded: ReadonlyArray<GroundContact>;
  /** The unit direction towards the sun, body-fixed. */
  readonly sunDirectionBodyFixed: Vec3;
  /** The sun's illuminance per Rec. 709 channel at the body, lux (`solar.ts`, scaled by 1 ÷ d²). */
  readonly sunIlluminanceLx: readonly [number, number, number];
  /** The frame's pre-exposure (R02's `exposureScale` of its EV100). */
  readonly exposureScale: number;
  /**
   * What lights a lit terrain (R10.T10.b): the body's stars, occluders and planetshine sources,
   * body-fixed, its uniform law and the frame's pre-exposure, with its atmosphere's tables where it
   * has one. R05's spike shading reads the sun above instead; a lit terrain given none draws its
   * patches unlit.
   */
  readonly lighting?: TerrainFrameLighting;
  /**
   * What the wireframe's terrain draws over its depth (R10.T11): its contours and graticule. A
   * wireframe pass given none draws nothing; the other shadings read none.
   */
  readonly wire?: TerrainWireFrameInput;
  /**
   * Whether this body takes the view's shadow cascades this frame (plan R10, R10.T9.b;
   * decision-r10-t9b-design D3): one set serves one body a view-frame, the handed-over body over
   * whose datum the camera stands lowest (`LiveFrameTerrain.draws`). Read by a lit pass on the high
   * setting alone; absent, it does not, and the body has the horizon map alone.
   */
  readonly takesCascades?: boolean;
  /**
   * Whether the frame may draw decoration (plan R11's `decorationAllowed`): `false` while its
   * view's frame-rate floor has stepped it down, which sheds the decorative scatter first; absent,
   * it may. A lit pass whose setting draws no scatter draws none whatever it says.
   */
  readonly decoration?: boolean;
  /** A monotonic time for the annunciation's debounce, milliseconds. */
  readonly nowMs: number;
  /**
   * The view-frame's two-pass occlusion (plan R14, R14.T3.d), where its renderer runs it: its lit
   * pass on the cluster path then draws only the clusters visible last frame, and the rest are
   * drawn by {@link TerrainPass.lateDrawFor}'s after the first raster; absent, it draws every
   * cluster its camera's tests keep. Read where `GeometrySettings.occlusion` is `hzb`.
   */
  readonly occlusion?: FrameOcclusion;
  /**
   * The tile of a still this frame draws (plan R11, R11.T10.e.2; `stills/stillPlan.ts`), its rect
   * on the still opened by `marginPx`: its lit pass on the cluster path culls by the tile's frustum
   * (`tileFrustum`) in place of its camera's, so that each tile draws its own clusters, its
   * {@link TerrainFrameInput.view} the whole still's. Absent, the camera's whole frustum.
   */
  readonly tile?: { readonly tile: StillTile; readonly marginPx: number };
}

/** One view-frame's shadow cascades (plan R10, R10.T9.b), as {@link TerrainPass.drawFor} drew them. */
export interface TerrainCascadeFrame {
  /** The view's four cascades this frame (R10.T9.a's `fitCascades`), with their weight w. */
  readonly set: CascadeSet;
  /**
   * The cascades the frame's receivers sample (plan R14, R14.T6.b): `set`, with each far cascade it
   * holds from an earlier frame as that frame drew it (`heldCascadeFor`); a receiver that is not
   * the terrain's samples the layers through these, not through `set`.
   */
  readonly received: CascadeSet;
  /**
   * The caster passes rendered into the set this frame, one a cascade rendered, nearest first, each
   * the terrain's draw of the view's records in that cascade (where it has any) and then the other
   * casters' ({@link TerrainShadows.casters}); none at w = 0, before the caster material is
   * compiled, or with no draw of the view's terrain, when the lit draw samples nothing. A far
   * cascade the frame holds from an earlier one has none (plan R14, R14.T6.b;
   * `GeometrySettings.farCascadeRate`), so that at a rate of 4 a held view's frames render 4, 2, 3,
   * 2, 3… passes; nor has a cascade it reuses ({@link TerrainCascadeFrame.reused}).
   */
  readonly passes: ReadonlyArray<DepthLayerPass>;
  /**
   * Each cascade's patches cast by the lit mesh this frame, nearest first (10,752 triangles each):
   * the edge patches', and the interior patches' off the cluster path, whose own counts are the
   * cluster counters' ({@link TerrainPass.clusterStats}; plan R14, R14.T1.b). 0 for a cascade the
   * frame holds or reuses, which draws none.
   */
  readonly litMeshCasters: readonly [number, number, number, number];
  /**
   * Each cascade's rock instances cast this frame, nearest first (plan R14, R14.T6.c): the resident
   * pages of the drawn finest patches' rock meshes that enter its caster pass, whose clusters and
   * triangles drawn are the rocks' counters' ({@link TerrainPass.rockClusterStats}). 0 for a cascade
   * the frame holds or reuses, and where no rock casts (`GeometrySettings.meshCasters` off, the
   * way back, the low setting).
   */
  readonly rockCasters: readonly [number, number, number, number];
  /** Whether the interior patches cast through the cluster path this frame (R14.T1.b). */
  readonly clustered: boolean;
  /**
   * The cascades this frame reused, nearest first (plan R14, R14.T6.a): every input of their
   * casters as at the view's last render of their layer, which it rendered last, so that they take
   * no pass and keep their layers.
   */
  readonly reused: readonly [boolean, boolean, boolean, boolean];
}

/** One frame's outcome. */
export interface TerrainFrame {
  /**
   * Its instanced draws, in order ({@link TerrainViewFrame.draws}); none before the material is
   * ready or with nothing to draw.
   */
  readonly draws: ReadonlyArray<DrawItem>;
  /**
   * The pass's one draw set, rewritten in place when selection next runs: read it before the next
   * {@link TerrainPass.frame} call, or copy it.
   */
  readonly drawSet: DrawSet;
  readonly selection: Selection;
  /** Whether this frame ran selection. */
  readonly reselected: boolean;
  readonly conditions: TerrainConditions;
  /** The debounced label line (Design note 23), for `labelStatements`. */
  readonly annunciation: TerrainAnnunciation | null;
}

/** How many patches a view's draws draw (plan R14, R14.T1.a; {@link TerrainViewFrame.patches}). */
export interface TerrainDrawnPatches {
  /** The interior patches, drawn by the lit pass's interior mesh. */
  readonly interior: number;
  /**
   * The others, drawn by the shading's own mesh, or {@link TerrainDrawnPatches.fins} and
   * {@link TerrainDrawnPatches.edgeStandIns}.
   */
  readonly edge: number;
  /**
   * Of the others, the edge patches drawn through the lit pass's cluster path beside the interior
   * patches (plan R14, R14.T1.g; `GeometrySettings.finClusters`), in every pass; not the stand-ins.
   */
  readonly fins: number;
  /**
   * Of the others, the edge bakes' stand-ins drawn through the cluster path (plan R14, R14.T3.c's
   * edge stand-ins; `GeometrySettings.edgeStandIns`), whole, on opaque blocks or as edge masks,
   * counted apart from {@link TerrainDrawnPatches.fins}.
   */
  readonly edgeStandIns: number;
}

/** No patches drawn. */
const NO_PATCHES: TerrainDrawnPatches = { interior: 0, edge: 0, fins: 0, edgeStandIns: 0 };

/** An instance's class sets where it takes none: no ancestor, no place, no fade, no flags. */
const NO_CELLS: readonly [number, number, number, number] = [NO_PARENT_SLOT, 0, 0, 0];

/**
 * The error unit an edge patch's record takes on the cluster path (plan R14, R14.T1.g), m: past any
 * cascade's texel, so that its clusters cast at stride 1, as its lit mesh does.
 */
const FIN_ERROR_UNIT_M = 1e30;

/**
 * A view's triangles at its last draw, by pass (plan R14, R14.T1.b; {@link TerrainPass.counts}):
 * what the terrain run's and the descent spike's results report beside their GPU times.
 */
export interface TerrainGeometryCounts {
  /** Its draws' patches, the interior patches' and the others'. */
  readonly patches: TerrainDrawnPatches;
  /**
   * Its draws' triangles: the interior patches' 8,704 each, the others' their mesh's, those on the
   * cluster path (plan R14, R14.T1.g) as their lit mesh's.
   */
  readonly drawnTriangles: number;
  /**
   * On the lit pass's cluster path (plan R14, R14.T2.a) its draws' triangles as drawn: the edge
   * patches' and the lit pass's counted clusters', from the last sample back; `null` off that path
   * and before a sample, where {@link TerrainGeometryCounts.drawnTriangles} is the interior mesh's.
   */
  readonly litClusterTriangles: number | null;
  /**
   * Each cascade's caster triangles, nearest first: the lit mesh's casters' 10,752 each, the
   * cluster path's counted triangles and the rocks' (plan R14, R14.T6.c), from the last samples to
   * have come back; `null` where the frame drew no cascades, or cast through the cluster path or
   * cast rocks with no sample back yet.
   */
  readonly casterTriangles: readonly [number, number, number, number] | null;
  /**
   * The overlay's terrain depth's triangles (plan R14, R14.T1.e): by the way back its draws', the
   * drawn triangles; on the cluster path the edge patches' and the counted clusters', from the last
   * sample back, `null` before one; none of them where the overlay takes the scene's depth, which
   * the photorealistic renderer decides.
   */
  readonly overlayTriangles: number | null;
}

/** One view that hands the pass's body over, as a step takes it (R10.T16.b). */
export interface TerrainPassView {
  /** The view's own name, which its draw ({@link TerrainPass.drawFor}) and its buffers go by. */
  readonly id: ViewId;
  /** Its camera, from the body, as it last drew. */
  readonly view: TerrainView;
  /**
   * Its tolerance τ, pixels: its style's on the setting (T10.e's `handoverTauPx`). Selection runs
   * at τ ÷ (1 + m), its morph bands at τ.
   */
  readonly tauPx: number;
  /**
   * Its streaming weight (R05 Design note 24): `PRIMARY_VIEW_WEIGHT` or `SECONDARY_VIEW_WEIGHT`,
   * from its budget's `streamPriority`; `BULK_VIEW_WEIGHT` for a still's own terrain view.
   */
  readonly weight: number;
  /**
   * Whether it streams at bulk priority (plan R11, R11.T10.e; `ViewSelectionInput.bulk`): a still's
   * own terrain view, whose demand comes after every other view's. Absent, `false`.
   */
  readonly bulk?: boolean;
}

/** A view as a step takes it: a {@link TerrainPassView}, or the spike's default view. */
type StepView = Omit<TerrainPassView, "id"> & { readonly id: TerrainViewId };

/** One step's inputs: the views that hand the body over, and the grounded bodies. */
export interface TerrainStepInput {
  /** At most {@link MAX_SELECTION_VIEWS}, in a stable order. */
  readonly views: ReadonlyArray<TerrainPassView>;
  /** Grounded and descending bodies, body-fixed (Design note 9). */
  readonly grounded: ReadonlyArray<GroundContact>;
  /**
   * The bodies whose bounding boxes come within 0.2 m of the ground, body-fixed, against which the
   * decorative scatter is culled (plan R11, R11.T6.a; Design note 7; `scatterCull.ts`'
   * `nearGround`); absent, none.
   */
  readonly scatterBodies?: ReadonlyArray<ScatterBox>;
  /**
   * The horizon the rocks' sweep covers, s (plan R11, R11.T4.d; `session.ts`' `SceneSweep`): R05's
   * `FORCED_REGION_RESIDENCY_S` where its cap does not bind, less where it does; `null` or absent
   * where no body is swept.
   */
  readonly sweepHorizonS?: number | null;
}

/** One step's outcome, which every view's draw of the frame reads. */
export interface TerrainStep {
  /** The pass's one draw set, rewritten in place when selection next runs. */
  readonly drawSet: DrawSet;
  readonly selection: Selection;
  /** Whether this step ran selection. */
  readonly reselected: boolean;
}

/** One view's frame of a step ({@link TerrainPass.drawFor}): a frame's inputs but its contacts. */
export type TerrainViewFrameInput = Omit<TerrainFrameInput, "grounded">;

/** One view's frame of the pass (R10.T16.b). */
export interface TerrainViewFrame {
  /**
   * Its instanced draws, drawn in order: on a lit pass the interior patches' (plan R14, R14.T1.a),
   * where it sees any and their material is made, then the other patches'; one draw on the other
   * shadings. None before the material is ready, with nothing it sees, or faulted.
   */
  readonly draws: ReadonlyArray<DrawItem>;
  /**
   * How many of {@link TerrainViewFrame.draws}, from the first, never discard (plan R14, R14.T2.e):
   * the interior patches' draw or their opaque buckets', which the bodies pass draws before the mesh
   * bodies' figures, which may discard, and the rest after them.
   */
  readonly opaqueDraws: number;
  /**
   * How many patches its draws draw (plan R14, R14.T1.a): the interior patches, by their own mesh,
   * and the others, by the shading's; none where it draws nothing.
   */
  readonly patches: TerrainDrawnPatches;
  /** Its conditions, before the debounce. */
  readonly conditions: TerrainConditions;
  /** Its debounced label line (Design note 23), for `labelStatements`; `null` under the fault. */
  readonly annunciation: TerrainAnnunciation | null;
  /**
   * The terrain's fault by the cause the pass was faulted for, every height worker lost
   * ({@link TERRAIN_NOT_AVAILABLE}) or the session's halt (R10.T16.e), for the view's label block's
   * fault line after any graphics fault (decision-r10-t16-contracts §7), or `null`.
   */
  readonly fault: TerrainFault | null;
  /** Whether a selected patch it sees has no resident ancestor, and is not drawn. */
  readonly missing: boolean;
  /** Whether a selected patch it sees is drawn by a coarser resident ancestor. */
  readonly standingIn: boolean;
  /**
   * Whether the body's coverage mask may discard the reference surface in this view (decision D7):
   * no fault, nothing it sees missing, and its draw made wherever it sees a patch, so that the
   * terrain draws all the surveyed ground the mask would discard.
   */
  readonly maskReady: boolean;
  /**
   * The view's shadow cascades this frame (plan R10, R10.T9.b), where its body took them on the
   * high setting under a star; `null` otherwise, when its lit draw takes w = 0.
   */
  readonly cascades: TerrainCascadeFrame | null;
  /**
   * The overlay's terrain depth on the cluster path (plan R14, R14.T1.e;
   * `GeometrySettings.overlayDepth`), where the pass takes it there; `null` where the overlay
   * redraws each of {@link TerrainViewFrame.draws} with the depth material.
   */
  readonly overlayDepth: TerrainOverlayDepth | null;
  /**
   * Its lit terrain by the visibility buffer (plan R14, R14.T2.c; `GeometrySettings.shading`
   * `visibility`), where the lit pass draws through the cluster path and the ID form is made, with
   * the two-pass occlusion or without (R14.T3.d); `null` otherwise, when
   * {@link TerrainViewFrame.draws} draws it forward.
   */
  readonly visibility: TerrainVisibility | null;
  /**
   * Whether its draws carry decoration (plan R11, R11.T1; Design note 2), for the view's
   * `DECORATION ON`: what was drawn, not what the setting allows: the decorative scatter's pebbles
   * where it placed them over a patch whose palette bears any (R11.T6.a).
   */
  readonly decorated: boolean;
  /**
   * Its authoritative rocks (plan R11, R11.T4.b): the finest patches, instances, rocks and
   * triangles its rock draws took, appended to {@link TerrainViewFrame.draws} (or, by the
   * visibility buffer, to its forward draws), and the rocks' sweep's horizon; absent where it drew
   * none.
   */
  readonly rocks?: TerrainRockCounts;
}

/** A view-frame's rocks as {@link TerrainViewFrame.rocks} reports them. */
export interface TerrainRockCounts extends RockFrameCounts {
  /**
   * The horizon the rocks' sweep covered at the last step, s (plan R11, R11.T4.d;
   * {@link TerrainStepInput.sweepHorizonS}), `null` where no body was swept.
   */
  readonly sweepHorizonS: number | null;
}

/**
 * A view-frame's terrain depth for the symbology's pass on the cluster path (plan R14, R14.T1.e):
 * the edge patches' draws, which take the depth material as every draw does by the way back, and
 * the interior patches' bucket draws at stride 1, culled to the camera's frustum, each with the
 * cluster depth (`terrainClusterDepthMaterialSpec`), which pushes its depth as the depth material
 * does; both but the overlay's `occluderSlopePx`, which its frame gives.
 */
export interface TerrainOverlayDepth {
  readonly edge: ReadonlyArray<DrawItem>;
  readonly clusters: ReadonlyArray<DrawItem>;
}

/**
 * A view-frame's lit terrain by the visibility buffer (plan R14, R14.T2.c; Design note 9), the same
 * triangles {@link TerrainViewFrame.draws} draws forward: the ID raster's draws, the lit pass's
 * opaque buckets by the ID form, into the view's visibility target with the scene's depth, then,
 * after the resolve shades its pixels, the draws the bodies pass draws forward over them,
 * depth-tested against the raster's depth: the may-discard buckets by the fin form, which keep the
 * survey's `discard`, and the edge patches' lit mesh.
 *
 * @remarks
 * With the two-pass occlusion (plan R14, R14.T3.d) the raster is the early pass's opaque buckets,
 * the late pass's are {@link TerrainPass.lateDrawFor}'s by IDs, drawn into the same IDs after the
 * pyramid's build, and the forward draws hold both passes' may-discard buckets; the one resolve
 * shades both rasters' pixels, since the late pass's entries lie in the pass's range too.
 */
export interface TerrainVisibility {
  readonly raster: ReadonlyArray<DrawItem>;
  /**
   * The resolve's draws (plan R14, R14.T2.d), the full-screen pass that shades the raster's pixels
   * once, but the view's IDs, which its renderer binds (`clusters/resolve.ts`' `withVisibilityIds`).
   */
  readonly resolve: ReadonlyArray<DrawItem>;
  readonly forward: ReadonlyArray<DrawItem>;
  /**
   * The entries of its range of the view's index space, every pass's of its lists, numbered from 0
   * in its raster's IDs and its resolve's uniforms, which its frame moves to the range it gives the
   * body (`clusters/visibility.ts`' `visibleConsumerRanges`).
   */
  readonly entries: number;
  /**
   * The body's rocks by the visibility buffer (plan R14, R14.T5.e): their ID raster and resolve,
   * their range numbered from 0 as the terrain's is, which its frame places just after the
   * terrain's; absent where they draw forward or none is drawn.
   */
  readonly meshes?: RockVisibility;
}

/** The survey a pass's selection reads, with a count of its changes (R10.T16.b). */
export interface TerrainSurveyLookup extends SurveyLookup {
  /** Rises with each change, so that the pass selects again. */
  readonly version: number;
}

/** The pass's options. */
export interface TerrainPassOptions {
  readonly engine: RenderEngine;
  readonly setting: QualitySetting;
  readonly planet: PlanetGeometry;
  /**
   * What the patches' heights come from: the test planet with its ridges, or a body over the
   * field its workers hold (R10.T6.b).
   */
  readonly source: HeightSourceSetting;
  readonly createPool: TerrainPoolFactory;
  /**
   * The terrain's settings, for the spike's variants (T13.c); defaults to
   * `TERRAIN_SETTINGS[setting]`. `setting` still decides the low setting's `DETAIL LIMITED`.
   */
  readonly terrain?: TerrainSettings;
  /**
   * The body's survey (R10.T16.b; `SurveyedCells`), which selection reads so that it never
   * refines, forces, asks for or draws ground with no surveyed cell; absent, every patch is
   * surveyed, as on the test planet.
   */
  readonly survey?: TerrainSurveyLookup;
  /**
   * Whether each selection is recorded as a `terrain.select` `performance.measure` span, for the
   * descent spike's trace (decision-r05-patch-demand.md, 4d). Off by default: each span is an
   * entry the browser keeps, so only the spike's measurement runs pay for it.
   */
  readonly measureSelection?: boolean;
  /** Called with each patch the cache stores and the GPU holds, for the spike's tallies. */
  readonly onResident?: (key: PatchKey) => void;
  /**
   * How each view's frustum is opened for selection ({@link TerrainFrustumMargin}); `none`, the
   * default, keeps R05's selection bit for bit, as the descent spike's `frame` takes it. The terrain
   * session's passes take `motion` (R10.T16; the batch review's S6).
   */
  readonly frustumMargin?: TerrainFrustumMargin;
  /**
   * The time a change of the drawn ground morphs in over, ms (plan R10, R10.T16.i; `timeMorph.ts`):
   * absent, `MORPH_IN_MS`.
   */
  readonly morphInMs?: number;
  /**
   * The budget's hold's margin (plan R10, R10.T16.i; `SelectionInput.budgetHold`): the share of the
   * patch budget the last selection's splits alone may take, so that a pair at the budget's margin
   * does not coarsen and refine by turns. Absent, {@link BUDGET_HOLD_MARGIN}; `null`, no hold, the
   * selection with no history, as before.
   */
  readonly budgetHoldMargin?: number | null;
  /**
   * The level its selection refines seen surveyed ground to at least (`SelectionInput.surveyedFloorLevel`;
   * lane fix-coast-class-map): the session gives a lit pass max(L − 6, 0) under `HANDOVER_AT_CELLS`.
   * Absent, 0: no floor, as before.
   */
  readonly surveyedFloorLevel?: number;
  /**
   * Called with each selection's input and result, right after `selectPatches` and outside the
   * `terrain.select` span, for the spike's second, calibrated pass (T13.c). Unset, it costs nothing.
   */
  readonly onSelect?: (input: SelectionInput, selection: Selection) => void;
  /**
   * The terrain session's materials, compiled when the session was made (plan R10, R10.T14.d;
   * `materialSet.ts`): a lit pass and the wireframe's draw with these, compile none of their own
   * and release none. Absent, as for R05's spike, whose shading never takes them, the pass compiles
   * its own in {@link TerrainPass.ready} and releases them.
   */
  readonly materials?: TerrainMaterialSource;
  /**
   * The terrain session's shadow cascades (plan R10, R10.T9.b; `TerrainShadows`): the one set for
   * the engine, which a lit pass draws each view's cascades into on the high setting, the
   * placeholder its draws bind where no set exists, and the other casters. The pass never lets it
   * go. Absent, a lit pass makes its own, with cascades on the high setting, and lets it go at its
   * disposal.
   */
  readonly shadows?: TerrainShadows;
  /**
   * The body's realised relief range, m (its field header's `realised_relief_m`, R09), read each
   * frame the cascades are fitted, for their caster reach (R10.T9.a's Δh); absent, or `null`, 0.
   */
  readonly reliefM?: () => number | null;
  /**
   * The clock the pass looks ahead of its views' motion by, monotonic milliseconds (plan R10,
   * R10.T14.b; `lookahead.ts`): at each selection it selects again for each view that moves, at its
   * pose L ahead, and asks for that selection's demand at half the view's weight, never drawing it.
   * It times each step's views' velocities and each bake's demand → resident time, L's samples,
   * and holds each view's widest frustum margin ({@link heldFrustumMargin}; R10.T16.i). Absent, the
   * pass looks ahead of nothing, holds no margin and asks for its selection's demand alone, as
   * R05's spike's `frame` does, bit for bit; the terrain session's passes take the session's.
   */
  readonly lookaheadClockMs?: () => number;
  /**
   * How the pass draws its geometry (plan R14): through the cluster path, with each of its levers,
   * or the way back; absent, its setting's (`SETTINGS[setting].geometry`).
   */
  readonly geometry?: GeometrySettings;
  /**
   * The cluster cull's kernel (plan R14, R14.T1.b): where absent, `CLUSTER_CULL_OCCLUSION_KERNEL` in
   * the lit style, whose pass may take the two-pass occlusion (R14.T3.d), and `CLUSTER_CULL_KERNEL`
   * in the others. The smoke's `--fixture=broken-wgsl` gives one that does not compile, whose
   * refusal the pass falls back from to today's path, stating it ({@link TerrainPass.clusterRefusal};
   * Design note 16).
   */
  readonly clusterCullKernel?: KernelPair;
  /**
   * What the body's generated detail sets are made from (plan R11, R11.T2.c; Design note 21): the
   * session's kernels and the body's conditions, on a lit pass whose setting draws decoration.
   * Absent, the pass generates none; the other shadings take none.
   */
  readonly detailSets?: DetailSetSource;
  /**
   * The body's conditions R11's decoration reads on a lit pass (plan R11, R11.T2.b): its surface
   * pressure and its year, by which its patches' ripples are made. Where the session's materials
   * draw decoration ({@link TerrainMaterialSource.decorated}) the pass decorates its ground, these
   * or, absent, an airless year of one month, with no ripples; where it compiles its own, given
   * these it compiles and draws the decorated forms, and absent the plain ones.
   */
  readonly decoration?: DecorationConditions;
  /**
   * The decorative scatter's density on a lit pass (plan R11, R11.T6.a; `R11Ladder.scatterDensity`),
   * [0, 1]; absent, its setting's (`SETTINGS[setting].scatterDensity`). At 0, and wherever the
   * setting draws no decoration, the pass makes no scatter, no kernel and no material of it.
   */
  readonly scatterDensity?: number;
  /**
   * The decorative scatter's compiled handles (plan R11, R11.T6.a): the session's
   * `ScatterKernelSet`, made only where its setting draws scatter, on a lit pass of a body. Absent,
   * the pass makes no scatter; it compiles none of its own (R10.T14.d's rule).
   */
  readonly scatter?: ScatterKernelSource;
  /**
   * Where the pass's finest patches' authoritative rocks are built (plan R11, R11.T4.b; plan R14,
   * R14.T5.c): the procedural builder, in its worker or on this thread. Absent, the pass draws no
   * rock; with it, a lit or wireframe pass on the cluster path with a page pool draws them.
   */
  readonly rocks?: RockSource;
}

/** What a terrain pass builds its rocks with ({@link TerrainPassOptions.rocks}). */
export interface RockSource {
  /** Makes the builder, once a device: the rocks' worker's (`createWorkerRockPageBuilder`). */
  readonly createBuilder: () => RockPageBuilder;
}

/**
 * A device's rocks (plan R11, R11.T4.b): their meshes in their pool, the template mesh their
 * buckets draw, their material for the pass's shading and the plain cluster cull's kernel, each
 * `null` until made.
 */
interface DeviceRocks {
  readonly meshes: RockMeshes;
  readonly mesh: MeshHandle;
  material: MaterialHandle | null;
  kernel: ComputeHandle | null;
  /** The rocks' draw base made of each lit or wireframe cluster base, the same while it is. */
  readonly bases: WeakMap<BucketDrawBase, BucketDrawBase>;
  /**
   * The visibility buffer's forms (plan R14, R14.T5.e), its ID raster's and its resolve's, asked at
   * the first frame by IDs that draws rocks; `null` until made, and for good where refused.
   */
  ids: { readonly raster: MaterialHandle; readonly resolve: MaterialHandle } | null;
  idsAsked: boolean;
  /** The rocks' draws by IDs made of each lit cluster base and resolve frame, the same while they are. */
  readonly idInputs: WeakMap<
    BucketDrawBase,
    { readonly frame: TextureHandle; readonly input: RockIdsInput }
  >;
  /**
   * Their casters' material into the shadow cascades (plan R14, R14.T6.c), made where the pass is
   * lit and draws cascades; `null` until made, and for good where refused or not made.
   */
  caster: MaterialHandle | null;
  /** The casters' draw base made of each view's caster uniforms, the same while they are. */
  readonly casterBases: WeakMap<object, BucketDrawBase>;
  /**
   * The rocks' table of their ground's `Bedrock` sets where their lit forms are the high forms (plan
   * R11, R11.T4.b; `rockMaterial.ts`' `packRockBedrock`), packed each frame; else `null`.
   */
  readonly bedrock: RockBedrockUniformArrays | null;
}

/**
 * A view-frame's rocks before their cull (plan R14, R14.T6.c): the device's rocks, whether the low
 * setting limits the frame's detail for rocks it leaves out, and, where the frame draws any, the
 * patches drawn and what their cull takes but the cascades; and whether the frame's caster passes
 * have culled them already, with the cascades they render ({@link TerrainPass}'s `#drawCasters`),
 * so that the camera's draws take that cull's buckets.
 */
interface RockPlan {
  readonly rocks: DeviceRocks;
  readonly limited: boolean;
  readonly draw: {
    readonly patches: ReadonlyArray<RockDrawnPatch>;
    readonly cameraBodyFixedM: Vec3;
    /** The frame's classes' edges' weight, which the rocks' fragments take (plan R11, R11.T4.b). */
    readonly edgeWeight: number;
    readonly cull: Omit<RockCullInput, "cascades">;
  } | null;
  culled: boolean;
}

/**
 * A view-frame's rocks: their draws, forward or by the visibility buffer, whether they limit its
 * detail, and their counts.
 */
interface RockFrame {
  readonly draws: ReadonlyArray<DrawItem>;
  readonly byIds: RockVisibility | null;
  readonly limited: boolean;
  readonly counts: RockFrameCounts | null;
}

/** No rock drawn. */
const NO_ROCKS: RockFrame = { draws: [], byIds: null, limited: false, counts: null };

/**
 * A listener of a pass's selections and residency beside its options' (plan R10, R10.T14.c): the
 * descent spike's metrics over a terrain session's pass, which the session makes without them
 * ({@link TerrainPass.observe}).
 */
export interface TerrainPassObserver {
  /** Called with each selection, as {@link TerrainPassOptions.onSelect} is. */
  readonly onSelect?: (input: SelectionInput, selection: Selection) => void;
  /** Called with each patch made resident, as {@link TerrainPassOptions.onResident} is. */
  readonly onResident?: (key: PatchKey) => void;
  /**
   * Called with each bake the cache refused a slot (`PatchCache.insert`'s `refused`), which the
   * pass asks for again at its next demand.
   */
  readonly onRefused?: (key: PatchKey) => void;
}

/** The pass's observers while it has none. */
const NO_OBSERVERS: ReadonlyArray<TerrainPassObserver> = [];

/** The `performance.measure` name of one selection, when the pass measures it. */
export const SELECT_MEASURE = "terrain.select";

/** What the pass keeps of a resident patch's bake, for R10's rebake rule (Design note 16). */
interface Resident {
  /** What `needsRebake` reads of its layers; `null` for the test planet's. */
  readonly layers: RebakeLayers | null;
  /** The request it was last asked for with, at whose priority a rebake asks again. */
  readonly request: PatchRequest;
  /**
   * Whether its bake is of survey cell code 0 (`surveyCellCode`: six or more levels coarser than the
   * field) and holds a vertex outside the survey, so that its vertices cannot hold its cells and a
   * view that draws it is given no coverage mask (decision-r10-t16-review §2).
   */
  readonly codeZeroOpen: boolean;
  /**
   * Its bake's origin height h₀ above the datum, m, as its slot record holds it narrowed, from
   * which the wireframe's contour phase is formed (R10.T11; `contourPhase`).
   */
  readonly originHeightM: number;
  /**
   * Whether a lit pass draws it as an interior patch (plan R14, R14.T1.a; `isInteriorBake`): its
   * every vertex surveyed, so that the interior patches' mesh and material, without the skirt
   * heads, the fins and the survey discard, draw what the lit mesh draws. A rebake classifies it
   * again.
   */
  readonly interior: boolean;
  /**
   * Its slot's opaque blocks as its cluster records class them (plan R14, R14.T3.c's edge stand-ins;
   * `writeTerrainClusterRecords`), by which an edge bake's stand-in on blocks all opaque draws as an
   * interior bake's (`standInOnOpaqueBlocks`); `null` on a layout without clusters.
   */
  readonly opaqueBlocks: TerrainOpaqueBlocks | null;
  /** Its bake's sizes, which the time morph's spans read (R10.T16.i). */
  readonly sizes: BakeSizes;
  /**
   * The largest rock abundance k of its bake's palette slots (`TerrainLayers.rockAbundances`; plan
   * R11, R11.T6.a), 0 where none bears pebbles: only a patch above 0 is scattered over, and the
   * scatter's budget bounds its pebbles by it (`expectedPebblesBound`).
   */
  readonly largestRockAbundance: number;
  /**
   * Each of its bake's palette slots' rock abundance k (`TerrainLayers.rockAbundances`; plan R11,
   * R11.T6.a), none where its bake has none: the scatter's patch record carries them to its laws
   * (`ScatterPatchRecord.abundances`).
   */
  readonly rockAbundances: ArrayLike<number>;
  /**
   * Its bake's clusters' measured errors (`BakedPatch.clusterErrors`, plan R14, R14.T3.b), which its
   * strides' shared bands take (T3.c), and their largest e₂, e₄ and e₈, m, which an edge beside a
   * patch that is not measured takes for its level; `null` for a bake without them, which no camera
   * pass strides.
   */
  readonly strideErrors: {
    readonly clusterErrors: Float16Array;
    readonly largestM: StrideErrorsM;
  } | null;
}

/**
 * A bake's sizes as the time morph's spans read them (R10.T16.i; `timeMorph.ts`' `MorphSpans`),
 * over its surveyed vertices, the reference surface's elsewhere.
 */
interface BakeSizes {
  /** The largest |h₀ − h₁|, m: how far its morph moves the ground, a refine's or a coarsen's. */
  readonly morphM: number;
  /** The largest |h₀|, m: how far a rise out of the datum moves it. */
  readonly reliefM: number;
  /** h₀ at every {@link SIZE_STRIDE}th vertex each way, m, 0 off the survey: a rebake's change. */
  readonly coarseM: Float32Array;
  /** h₁ there, the same way: the patch's own parent-level surface, which its parent's should be. */
  readonly coarseMorphM: Float32Array;
}

/**
 * An instance's fades word (`fadeWord`) from its own fade's byte and the time morph's heights word
 * for it (`TimeMorph.heightWords`: bits 8 to 31, its rebake's or rise's fade and older slot).
 */
function fadeWordOf(own: number, heights: number): number {
  return fadeWord(own, (heights >>> 8) & MIX_STEPS, heights >>> 20);
}

/** No area was seen at the last step: every patch drawn where nothing was appears at once. */
const NEVER_SEEN = (): boolean => false;

/** The vertices between the samples of {@link BakeSizes.coarseM}, each way. */
const SIZE_STRIDE = 4;

/** The samples of {@link BakeSizes.coarseM} along a side. */
const SIZE_SIDE = (PATCH_VERTICES_PER_SIDE - 1) / SIZE_STRIDE + 1;

/** `bake`'s {@link BakeSizes}. */
function bakeSizesOf(bake: BakedPatch): BakeSizes {
  const mask = bake.layers?.surveyMask;
  const h = bake.heights;
  let morphM = 0;
  let reliefM = 0;
  const coarseM = new Float32Array(SIZE_SIDE * SIZE_SIDE);
  const coarseMorphM = new Float32Array(SIZE_SIDE * SIZE_SIDE);
  for (let y = 0; y < PATCH_VERTICES_PER_SIDE; y += 1) {
    for (let x = 0; x < PATCH_VERTICES_PER_SIDE; x += 1) {
      const v = y * PATCH_VERTICES_PER_SIDE + x;
      if (mask !== undefined && mask[v] !== 255) {
        continue;
      }
      const own = h[2 * v] ?? 0;
      morphM = Math.max(morphM, Math.abs(own - (h[2 * v + 1] ?? 0)));
      reliefM = Math.max(reliefM, Math.abs(own));
      if (x % SIZE_STRIDE === 0 && y % SIZE_STRIDE === 0) {
        const at = (y / SIZE_STRIDE) * SIZE_SIDE + x / SIZE_STRIDE;
        coarseM[at] = own;
        coarseMorphM[at] = h[2 * v + 1] ?? 0;
      }
    }
  }
  return { morphM, reliefM, coarseM, coarseMorphM };
}

/**
 * How far a patch's parent-level surface stands from its parent's own, m (R10.T16.i): the largest
 * |h₁ − the parent's h₀| at the samples the two coarse grids share (every second of the patch's,
 * by its `quadrant` in the parent), each 0 off its own bake's survey. A refine's and a coarsen's
 * heights mix from the parent's surface, and move by this as well as by the patch's own morph
 * where the two bakes disagree (the survey's delta, its edge); 0 where they agree.
 */
function parentDisagreementM(patch: BakeSizes, parent: BakeSizes, quadrant: number): number {
  const half = (SIZE_SIDE - 1) / 2;
  const qx = (quadrant & 1) * half;
  const qy = ((quadrant >> 1) & 1) * half;
  let changeM = 0;
  for (let cy = 0; cy < SIZE_SIDE; cy += 2) {
    for (let cx = 0; cx < SIZE_SIDE; cx += 2) {
      const own = patch.coarseMorphM[cy * SIZE_SIDE + cx] ?? 0;
      const theirs = parent.coarseM[(qy + cy / 2) * SIZE_SIDE + qx + cx / 2] ?? 0;
      changeM = Math.max(changeM, Math.abs(own - theirs));
    }
  }
  return changeM;
}

/** The largest change between two bakes' {@link BakeSizes.coarseM}, m. */
function coarseChangeM(older: BakeSizes, newer: BakeSizes): number {
  let changeM = 0;
  for (let n = 0; n < newer.coarseM.length; n += 1) {
    changeM = Math.max(changeM, Math.abs((newer.coarseM[n] ?? 0) - (older.coarseM[n] ?? 0)));
  }
  return changeM;
}

/** A drafted bake waiting for its refined normals. */
interface Draft {
  /** Its vertices' packed normals, {@link draftVertexBits}' of its tile. */
  readonly vertexBits: Uint16Array;
  /** The refinement's {@link RefineRequest.ticket}. */
  readonly ticket: number;
}

/** A resident patch's place for the graticule at one step (R10.T11), kept until the step changes. */
interface HeldGraticule {
  readonly stepRad: number;
  readonly patch: GraticulePatch;
}

/** A block's rebakes still to land, and whom to tell once they have (decision D7). */
interface Gate {
  readonly keys: Set<string>;
  readonly settled: () => void;
}

/** The rocks' could-touch region as the pass holds it for a step: its contacts and cache. */
interface HeldRockRegion {
  readonly grounded: ReadonlyArray<GroundContact>;
  readonly cache: PatchCache;
  readonly region: RockPoolRegion;
}

/** The state made per device: resources, cache and pool. */
interface Device {
  readonly resources: TerrainResources;
  readonly cache: PatchCache;
  /** Resolves the cache's draw set in place, allocating nothing after warm-up (one per cache). */
  readonly resolver: DrawSetResolver;
  /**
   * The draw set's morph holds at its coarse–fine edges and corners, by drawn index, made with each
   * selection's draw set (R10.T8.c).
   */
  readonly holds: CoarseFineHolds;
  /**
   * The drawn ground's transitions (R10.T16.i), which present each resolved draw set with its
   * coarsens' finer patches held, and the instances' fades they give a frame.
   */
  readonly morph: TimeMorph;
  readonly fades: TransitionFades;
  /**
   * Each slot's uploads on the device (plan R14, R14.T6.a): a caster's heights, survey mask and slot
   * record are its slot's last upload's, so that a cascade reused names each slot's version.
   */
  readonly slotVersions: Uint32Array;
  /** The draw time {@link Device.fades} were last made at, ms; `null` before any. */
  fadesAtMs: number | null;
  /**
   * Whether the device has drawn its ground yet (R10.T16.i): until a draw set leaves no seen
   * selected patch without a resident patch to draw it, it draws none (`#present`).
   */
  firstDrawn: boolean;
  /**
   * The drawn patches' areas the holds are made from, a sub-patch's its missing patch's, and the
   * levels they are drawn at, a sub-patch's its patch's, reused from selection to selection.
   */
  readonly drawnKeys: PatchKey[];
  readonly drawnLevels: number[];
  readonly pool: TerrainPool;
  readonly offBaked: () => void;
  readonly offFailed: () => void;
  readonly offRefined: () => void;
  /**
   * The resident patches whose bakes are drafts (R10.T6.a's progressive bake), by key string: each
   * one's vertices' packed normals ({@link draftVertexBits}) and the ticket of the refinement
   * asked, until its refined normals land.
   */
  readonly drafts: Map<string, Draft>;
  /** A lit terrain's tables of no air, for a body without an atmosphere; `null` for the spike's. */
  readonly airless: SurfaceLightingTables | null;
  material: MaterialHandle | null;
  /**
   * A lit terrain's depth material for the symbology's pass (R10.T16.c), compiled for the canvas;
   * `null` before, and for the spike's.
   */
  depthMaterial: MaterialHandle | null;
  /**
   * A lit terrain's caster into the shadow cascades on the high setting (R10.T9.b), compiled for
   * `depth-only`; `null` before, on the low setting, and for the other shadings.
   */
  shadowMaterial: MaterialHandle | null;
  /**
   * A lit terrain's emissive form (R08.T18.a), compiled at the first frame whose lighting carries
   * the ground's emission, which the plain form draws until it is made; `null` before.
   */
  emissiveMaterial: MaterialHandle | null;
  /** Whether the emissive form has been asked for on this device. */
  emissiveAsked: boolean;
  /**
   * The cluster path's on the high setting (plan R14, R14.T1.b): the interior patches' caster into
   * the cascades and the cull's kernel; `null` before, elsewhere, and where either cannot be made,
   * when the interior patches cast by the lit mesh.
   */
  clusterShadowMaterial: MaterialHandle | null;
  /** The interior patches' depth for the overlay on the cluster path (plan R14, R14.T1.e). */
  clusterDepthMaterial: MaterialHandle | null;
  cullKernel: ComputeHandle | null;
  /**
   * A lit terrain's interior patches' material (plan R14, R14.T1.a), the lit material without its
   * survey discard, and its emissive form, asked for with the emissive form; `null` before, and
   * for the other shadings, when the interior patches are drawn with the others.
   */
  interiorMaterial: MaterialHandle | null;
  emissiveInteriorMaterial: MaterialHandle | null;
  /**
   * The interior patches' lit form on the cluster path and its emissive form (plan R14, R14.T2.a),
   * asked for as the interior forms are, and the stable compaction's kernel; `null` before, for the
   * other shadings, and where one cannot be made, when the interior patches draw by the interior
   * mesh.
   */
  litClusterMaterial: MaterialHandle | null;
  emissiveLitClusterMaterial: MaterialHandle | null;
  compactKernel: ComputeHandle | null;
  /**
   * The edge patches' may-discard clusters' forms on the cluster path (plan R14, R14.T1.g): the lit
   * form and its emissive form, asked for as the lit cluster forms are, their depth for the overlay,
   * and on the high setting their caster; `null` before, for the other shadings, and where one
   * cannot be made, when the edge patches draw by the lit mesh.
   */
  litFinMaterial: MaterialHandle | null;
  emissiveLitFinMaterial: MaterialHandle | null;
  finDepthMaterial: MaterialHandle | null;
  finShadowMaterial: MaterialHandle | null;
  /**
   * The wireframe's interior patches' form on the cluster path (plan R14, R14.T4.c), made with the
   * cull's and the compaction's kernels; `null` before, for the other shadings, and where one cannot
   * be made, when the wireframe draws every patch by the lit mesh.
   */
  wireClusterMaterial: MaterialHandle | null;
  /**
   * The visibility buffer's ID raster of the interior patches on the cluster path (plan R14,
   * R14.T2.c) and whether it is the `primitive_index` form, the device's where it has
   * `primitive-index`, else the de-indexed one; asked at the first frame whose geometry shades by
   * the visibility buffer (`visibilityAsked`); `null` before, for the other shadings, and where
   * neither can be made, when the lit pass draws forward.
   */
  idRaster: { readonly material: MaterialHandle; readonly primitive: boolean } | null;
  visibilityAsked: boolean;
  /**
   * The visibility buffer's resolve of the lit pass's pixels (plan R14, R14.T2.d) and its emissive
   * form, asked with the ID raster and, the emissive one, at the first frame that shades by IDs
   * with the ground's emission (`emissiveVisibilityAsked`); `null` before and where one cannot be
   * made, when the lit pass draws forward.
   */
  resolveMaterial: MaterialHandle | null;
  emissiveResolveMaterial: MaterialHandle | null;
  emissiveVisibilityAsked: boolean;
  /**
   * The cloudy forms of the lit material, its interior patches' form and both on the cluster path
   * (plan R11, R11.T7.b; `cloudLight.ts`), asked at the first frame whose lighting carries clouds
   * (`cloudyAsked`); each `null` before and where it cannot be made. A frame draws by them once the
   * lit material's is made, as by the emissive forms.
   */
  readonly cloudy: {
    edge: MaterialHandle | null;
    interior: MaterialHandle | null;
    cluster: MaterialHandle | null;
    fin: MaterialHandle | null;
  };
  cloudyAsked: boolean;
  /**
   * The still forms of its materials (plan R10, R10.T16.i; `stillMaterialSpec`), by the material:
   * a frame none of whose instances mixes its heights draws each draw's still form where it is made.
   */
  readonly stills: Map<MaterialHandle, MaterialHandle>;
  /** Each draw drawn by its still form, by the draw, so that a draw kept from frame to frame is too. */
  readonly stillDraws: WeakMap<DrawItem, DrawItem>;
  /** Each resident patch's layers' summary and request, by key string. */
  readonly residents: Map<string, Resident>;
  /**
   * Each resident measured interior patch's largest errors towards strides 2, 4 and 8
   * (`Resident.strideErrors`' `largestM`), by key, which the triangle budget's selection reads
   * (plan R14, R14.T3.e).
   */
  readonly largestStrideErrors: PatchKeyTable<StrideErrorsM>;
  /** The resident patches asked for again by the rebake rule, at their last requests. */
  readonly rebakes: Map<string, PatchRequest>;
  /** The blocks whose rebakes are still to land, oldest first. */
  readonly gates: Gate[];
  /** The last demand's requests, by key string, for the priority of a bake as it lands. */
  readonly asked: Map<string, PatchRequest>;
  /**
   * The resident patches whose rebake the pool gave up (its `onFailed`): the lane asks no more for
   * them, so no later block's gate waits on them (the batch review's S7); a new bake of one, or its
   * eviction, takes it off.
   */
  readonly givenUp: Set<string>;
  /** Each resident patch's place for the wireframe's graticule, by key string (R10.T11). */
  readonly graticules: Map<string, HeldGraticule>;
  /**
   * Its rocks (plan R11, R11.T4.b), made at the first frame that draws them; `null` before, and
   * where the pass draws none ({@link TerrainPassOptions.rocks}).
   */
  rocks: DeviceRocks | null;
  /** Each view's rock draw on this device, by view. */
  readonly rockViews: Map<TerrainViewId, RockView>;
  /** Each view's rocks' counters on this device while measured (plan R14, R14.T6.c), by view. */
  readonly rockStats: Map<TerrainViewId, ClusterStats>;
}

/** One view's own frame state: its records, bands, uniforms, draw and debounce. */
interface ViewState {
  readonly id: TerrainViewId;
  readonly debounce: TerrainAnnunciationDebounce;
  readonly instances: InstanceRecords;
  readonly contacts: ContactRecords;
  /**
   * Each level's morph band, start then end, at the view's slewed tolerance
   * ({@link ViewState.bandTauPx}).
   */
  readonly morph: Float64Array;
  /**
   * The tolerance the bands are at, pixels: the last selection's {@link effectiveTauPx}, reached at
   * most {@link BAND_SLEW_PER_STEP} a step ({@link slewedTauPx}; plan R10, R10.T16.i); `null` before
   * the view's first selection.
   */
  bandTauPx: number | null;
  /** The last selection's {@link effectiveTauPx} for the view, pixels, which the bands follow. */
  targetTauPx: number | null;
  /**
   * Its strides this frame (plan R14, R14.T3.c; the shared bands, `clusters/strides.ts`' remarks):
   * each patch it draws, by draw set index, its scale at its bands' τ′ ({@link
   * ViewState.bandTauPx}) or `null` for none, and its place among the view's patches in {@link
   * ViewState.strideEdges}, −1 for one it does not draw; its patches' edges' bands, shared with the
   * patches beside; and each patch's holds' onsets' shares word, by draw set index
   * ({@link StrideHoldFades}).
   */
  readonly strideScales: Array<StrideScale | null>;
  readonly strideAt: Int32Array;
  readonly strideEdges: StrideEdges;
  readonly strideHoldFades: StrideHoldFades;
  readonly strideHoldWords: Uint32Array;
  readonly uniforms: {
    readonly bodyRotation: Float32Array;
    readonly sunDirection: Float32Array;
    readonly sunRadiance: Float32Array;
    readonly atlas: Float32Array;
  };
  /**
   * The lit material's `Draw` (`terrainLit.wgsl`), rewritten in place each frame: its own fields,
   * then the shadow cascades' (R10.T9.b; `packCascadeUniforms`), w = 0 where none are drawn. The
   * cascades' are typed as a mapped type, not by `CascadeUniforms`' interface, which has no index
   * signature, so that the whole is a `DrawItem`'s uniforms.
   */
  readonly litUniforms: {
    readonly bodyRotation: Float32Array;
    readonly cameraBodyFixedM: Float32Array;
    readonly atlas: Float32Array;
  } & Readonly<Record<keyof CascadeUniforms, Float32Array>> &
    DecorationUniformArrays;
  /**
   * The casters' `Draw` (`terrainShadow.wgsl`, R10.T9.b): the lit `Draw`'s own three fields, the
   * same arrays, so that a caster places its vertices as the lit draw does.
   */
  readonly casterUniforms: {
    readonly bodyRotation: Float32Array;
    readonly cameraBodyFixedM: Float32Array;
    readonly atlas: Float32Array;
  };
  /**
   * The four cascades' snapped centres from the last frame its pass fitted them in, body-fixed, m,
   * handed back to the next fit (decision-r10-t9-split, ruling 7 amended); `null` in a view new to
   * the pass, after a rebuild, and after a frame in which this pass did not take the view's
   * cascades (decision-r10-t9b-design D6(d)).
   */
  centres: readonly [Vec3, Vec3, Vec3, Vec3] | null;
  /**
   * Its far cascades' holds (plan R14, R14.T6.b), cut wherever its centres are dropped, at a change
   * of the geometry settings and after a frame that renders no cascades; and this frame's plan of
   * them, `null` in a frame without cascades.
   */
  readonly farHolds: FarCascadeHolds;
  farPlan: FarCascadePlan | null;
  /**
   * The other casters as its last plan of the far cascades took them (plan R14, R14.T6.c): their
   * registry's version, 1 where every provider gives a revision and 0 where one does not, and each
   * provider's revision; `null` before a plan.
   */
  otherCasters: ReadonlyArray<number> | null;
  /** Its cascades' caster inputs as each was last rendered (plan R14, R14.T6.a). */
  readonly casterInputs: CascadeReuse;
  /** The draw set's index of each of this frame's instance records, in their order (R10.T9.b). */
  readonly drawn: number[];
  /** Its last frame's patches and casters, for its counts (plan R14; {@link TerrainPass.counts}). */
  lastPatches: TerrainDrawnPatches;
  lastCasters: CasterFrame | null;
  /**
   * The cluster pass its last frame's overlay took its depth from (plan R14, R14.T1.e; T2.a): its
   * own, the lit pass's by the redraw, or `null` for the redraw of its draws.
   */
  lastOverlayPass: number | null;
  /**
   * Whether its last frame drew its interior patches through the lit pass's camera pass on the
   * cluster path (plan R14, R14.T2.a), the wireframe's alike (R14.T4.c), whose counts then hold its
   * clusters' triangles.
   */
  lastLit: boolean;
  /** Its cluster path's state (plan R14), made at its first frame on it. */
  clusters: ViewClusters | null;
  /**
   * The two-pass occlusion's state (plan R14, R14.T3.d): the pyramid its last early pass was drawn
   * for, and that pyramid's builds when its late pass ran, by which a frame the view did not draw
   * drops its visibility; this frame's late pass, set by its early pass and taken by
   * {@link TerrainPass.lateDrawFor}, `null` otherwise; and whether its last frame drew one, whose
   * counts then join the lit pass's.
   */
  occlusionPyramid: Pick<DepthPyramid, "builds" | "frame"> | null;
  occlusionBuilds: number;
  late: LatePass | null;
  lastLate: boolean;
  /**
   * Whether this frame's draws took their materials' still forms (R10.T16.i;
   * `stillMaterialSpec`), which its late pass's take too.
   */
  lateStill: boolean;
  /**
   * The interior patches' records this frame (plan R14, R14.T1.a), apart from {@link
   * ViewState.instances}, which then hold the other patches', and the draw set's index of each; with
   * them, in the draw set's order, the edge patches the cluster path draws (plan R14, R14.T1.g),
   * whose places in it {@link ViewState.interiorFins} marks.
   */
  readonly interior: InstanceRecords;
  readonly interiorDrawn: number[];
  readonly interiorFins: boolean[];
  /**
   * Of the interior records, whether each one's slot's cluster records do not bound what it draws,
   * so that the cull keeps it whole (`CULL_INPUT_WHOLE`): its heights fade from another surface this
   * frame (plan R10, R10.T16.i: a rebake's older bake, a rise's datum, a refine's or a coarsen's
   * parent), or it is a sub-patch more than three levels down, its grid placed over a finer area
   * (`DrawnPatch.within`); one to three levels down it is a mask of its slot's patch's own blocks
   * (Design note 19), not whole.
   */
  readonly interiorWhole: boolean[];
  /**
   * Of the interior records, each one's cull input's bits of an edge bake's stand-in (plan R14,
   * R14.T3.c's edge stand-ins; `clusters/terrain.ts`' `TERRAIN_INPUT_STAND_IN_BITS`): on blocks all
   * opaque, an interior bake's classes; an edge mask, its strips and runs and the side runs its
   * siblings draw; 0 for any other record.
   */
  readonly interiorStandIns: number[];
  /** This frame's edge masks by their areas, for the side runs their siblings draw (`shareMaskRuns`). */
  readonly edgeMasks: Map<string, EdgeMaskRecord>;
  /**
   * The ground it drew at its last frame (plan R10, R10.T16.c after R10.T16.i), its instances as
   * the shader mixes their heights, which the survey edge's rim and ticks read.
   */
  readonly drawnGround: DrawnGround;
  /** The interior patches' draw, and the view's draw it was made beside; `null` before. */
  interiorDraw: DrawItem | null;
  interiorBeside: DrawItem | null;
  /** The cascades' caster records and draws, made at the view's first caster frame (R10.T9.b). */
  casters: ViewCasters | null;
  /** The shadow texture the lit draw binds: the set's layers or the placeholder (R10.T9.b). */
  drawnShadow: TextureHandle | null;
  /**
   * The disc's normal map the lit draw binds, or the normals atlas in its place (R10.T15.b.2's
   * `HandoverFade.discNormals`).
   */
  drawnDiscNormals: TextureHandle | null;
  /** The clouds the lit draw binds (plan R11, R11.T7.b), or `null` for none. */
  drawnClouds: CloudBodyGpu | null;
  /**
   * The detail sets the lit draw binds (plan R11, R11.T2.b), or the normals atlas in their place,
   * and the phase table's rows; `null` where its forms draw no decoration.
   */
  drawnDecoration: DecorationBinding | null;
  /** The wireframe's `Draw` (`terrainWire.wgsl`), rewritten in place each frame (R10.T11). */
  readonly wireUniforms: {
    readonly bodyRotation: Float32Array;
    /** Zeros: `terrainPatch.wgsl` names it, and the wireframe reads no normals. */
    readonly atlas: Float32Array;
    readonly contour: Float32Array;
    readonly contourWidthsPx: Float32Array;
    readonly graticule: Float32Array;
    readonly muted: Float32Array;
    readonly text: Float32Array;
    readonly casing: Float32Array;
    readonly occluderSlopePx: Float32Array;
  };
  /** The wireframe's phase records, one a drawn patch; `null` for the other shadings. */
  readonly phases: WirePhaseRecords | null;
  /**
   * The wireframe's interior patches' phase records on the cluster path (plan R14, R14.T4.c), one an
   * interior record in its order, {@link ViewState.phases} then the others'; `null` for the other
   * shadings.
   */
  readonly interiorPhases: WirePhaseRecords | null;
  /** Its draw, made once the material is ready on the device it was made for. */
  draw: DrawItem | null;
  drawDevice: Device | null;
  /** The phase table and atmosphere tables a lit draw binds, to make it again when they change. */
  drawnTable: TextureHandle | null;
  drawnAtmosphere: SurfaceLightingTables | null;
}

/** One view's casters into the four cascades (R10.T9.b; decision-r10-t9b-design D4). */
interface ViewCasters {
  /** Each cascade's records this frame, a byte-identical subset of the view's. */
  readonly records: readonly [InstanceRecords, InstanceRecords, InstanceRecords, InstanceRecords];
  /** Each cascade's caster draw but its count, on {@link ViewCasters.device}; `null` before. */
  items: readonly [DrawItem, DrawItem, DrawItem, DrawItem] | null;
  /** The device and material the draws were made for, to make them again when either changes. */
  device: Device | null;
  material: MaterialHandle | null;
}

/**
 * A lit view's cluster path (plan R14, R14.T1.b and T1.e): each interior record's cull input (its
 * passes' mask and its error unit's `f32` bits), the passes and the parameters as the cull reads
 * them, the bucket draws' shared parts of the casters and of the overlay's depth on
 * {@link ViewClusters.device}, and the counters, made when the view's measurement is on.
 */
interface ViewClusters {
  readonly inputs: Uint32Array;
  readonly passes: ArrayBuffer;
  readonly params: ArrayBuffer;
  /** The late pass's pyramid as the cull reads it (R14.T3.d; `hzb.ts`' `packHzbParams`). */
  readonly hzb: ArrayBuffer;
  /** A cleared visibility of every slot, written where the view's drops (R14.T3.d); `null` before. */
  clearedHistory: Uint8Array | null;
  casterBase: BucketDrawBase | null;
  overlayBase: BucketDrawBase | null;
  /**
   * The lit pass's bucket draws' shared part (plan R14, R14.T2.a): the interior draw's but its mesh,
   * indirect arguments and material, with the lists, and the interior draw and the form it was made
   * from; `null` before. On a wireframe pass the same camera pass's (`CLUSTER_LIT_PASS`), the
   * wireframe draw's (R14.T4.c).
   */
  litBase: BucketDrawBase | null;
  litBeside: DrawItem | null;
  /**
   * The may-discard buckets' draws' shared parts (plan R14, R14.T1.g): the lit pass's, the lit
   * base with the fin form, the casters' and the overlay's depth's; `null` before.
   */
  finLitBase: BucketDrawBase | null;
  finCasterBase: BucketDrawBase | null;
  finDepthBase: BucketDrawBase | null;
  /** The visibility buffer's ID raster's (plan R14, R14.T2.c): the lit base with the ID form. */
  idBase: BucketDrawBase | null;
  /**
   * The visibility buffer's resolve's draw (plan R14, R14.T2.d) and the lit base it was made from;
   * `null` before.
   */
  resolveDraw: DrawItem | null;
  resolveBeside: BucketDrawBase | null;
  device: Device | null;
  stats: ClusterStats | null;
  /**
   * The cull's counts of the lit pass's strides drawn past τ′, read every frame under the triangle
   * budget (plan R14, R14.T3.e); `null` before.
   */
  over: ClusterOverCounts | null;
}

/** No caster passes: a frame that draws no cascades. */
const NO_PASSES: ReadonlyArray<DepthLayerPass> = [];

/** No draws: a frame that draws no terrain. */
const NO_DRAWS: ReadonlyArray<DrawItem> = [];

/**
 * A view-frame's cluster path (plan R14, R14.T1.b and T1.e): its buckets, its cull inputs' buffer
 * and their staging, the cluster mesh, the bucket draws' shared parts of the casters (`null` before
 * the cluster caster is made) and of the overlay's depth (`null` where the overlay does not take
 * it from the cluster path), whether it does, and the cull's kernel.
 */
interface ClusterPath {
  readonly buckets: ClusterBuckets;
  readonly cullInputs: BufferHandle;
  readonly inputs: Uint32Array;
  readonly mesh: MeshHandle;
  readonly casterBase: BucketDrawBase | null;
  readonly overlayBase: BucketDrawBase | null;
  /** The interior patches' cluster depth's shared part, whatever the overlay takes; `null` before. */
  readonly depthBase: BucketDrawBase | null;
  readonly overlay: boolean;
  readonly kernel: ComputeHandle;
  /**
   * The lit pass's bucket draws' shared part where the interior patches draw through it (plan R14,
   * R14.T2.a), else `null`; its marks and tallies, and the stable compaction's kernel.
   */
  readonly litBase: BucketDrawBase | null;
  readonly marks: BufferHandle;
  readonly tallies: BufferHandle;
  readonly compact: ComputeHandle | null;
  /** The two-pass occlusion's visibility and the pyramid bound without one (R14.T3.d). */
  readonly history: BufferHandle;
  readonly noPyramid: BufferHandle;
  /**
   * The may-discard buckets' draws' shared parts where the edge patches draw through the path (plan
   * R14, R14.T1.g): the lit pass's, the casters' and the overlay's depth's; `null` where none does.
   */
  readonly finLitBase: BucketDrawBase | null;
  readonly finCasterBase: BucketDrawBase | null;
  readonly finDepthBase: BucketDrawBase | null;
  /**
   * The visibility buffer's ID raster's bucket draws' shared part where the lit pass draws through
   * the path and the ID form is made (plan R14, R14.T2.c); `null` otherwise.
   */
  readonly idBase: BucketDrawBase | null;
  /**
   * The visibility buffer's resolve's draw where the lit pass draws through the path and the
   * resolve is made (plan R14, R14.T2.d), but the view's IDs, which its renderer binds; `null`
   * otherwise.
   */
  readonly resolveDraw: DrawItem | null;
}

/** The overlay's pass of the cull (plan R14, R14.T1.e), after the four cascades', and its bit. */
const OVERLAY_PASS_BIT = 1 << CLUSTER_OVERLAY_PASS;

/** The lit pass's pass of the cull (plan R14, R14.T2.a), after the overlay's, and its bit. */
const LIT_PASS_BIT = 1 << CLUSTER_LIT_PASS;

/**
 * View `state`'s late pass as its frame's cull left it (plan R14, R14.T3.d), read after the cull's
 * dispatch, which sets it.
 */
function latePassOf(state: ViewState): LatePass | null {
  return state.late;
}

/**
 * The cull's passes' names for the counters: the cascades', the overlay's depth, the lit pass and
 * the two-pass occlusion's late pass.
 */
const CLUSTER_PASS_NAMES: ReadonlyArray<string> = [
  ...CASCADE_PASS_NAMES,
  "overlay depth",
  "lit",
  "lit late",
];

/**
 * A view-frame's late pass of the two-pass occlusion (plan R14, R14.T3.d), as its early pass left
 * it for {@link TerrainPass.lateDrawFor}: the cluster path and the device it was culled on, the lit
 * pass as the late pass, the dispatch's parameters and bindings, the records culled, the view's
 * axes, the occlusion it was drawn for and the lit pass's stride cap.
 */
interface LatePass {
  readonly device: Device;
  readonly clusters: ClusterPath;
  readonly pass: CameraCullPass;
  readonly params: CullParams;
  readonly buffers: Readonly<Record<string, BufferHandle>>;
  readonly count: number;
  readonly axes: ReturnType<typeof hzbAxesOf>;
  readonly occlusion: FrameOcclusion;
  readonly cap: Stride;
}

/**
 * How far each side of the overlay's frustum is opened for its cull, rad: past the `f32` rounding
 * of the planes and the scene's and the canvas's aspects, so that no cluster that draws is refused.
 */
const OVERLAY_CULL_MARGIN_RAD = 0.01;

/** A frame's caster passes and their counts, as {@link TerrainPass}'s `#drawCasters` drew them. */
type CasterFrame = Pick<
  TerrainCascadeFrame,
  "passes" | "litMeshCasters" | "rockCasters" | "clustered" | "reused"
>;

/**
 * A frame's rocks as its caster passes cast them (plan R14, R14.T6.c; {@link TerrainPass}'s
 * `#drawCasters`): the plan they were laid out from, the view's rock draw, the instances as laid
 * out and how many enter each cascade, their cull's camera passes, their caster's draw base and
 * template mesh, and the rocks' revision.
 */
interface RockCast {
  readonly plan: RockPlan;
  readonly view: RockView;
  readonly pack: RockPack;
  readonly into: readonly [number, number, number, number];
  readonly cull: Omit<RockCullInput, "cascades">;
  readonly base: BucketDrawBase;
  readonly mesh: MeshHandle;
  readonly revision: number;
}

/** An instance record's 32-bit words. */
const INSTANCE_WORDS = INSTANCE_RECORD_BYTES / 4;

/**
 * `draw` by its material's still form on `device` (plan R10, R10.T16.i; `stillMaterialSpec`),
 * where that is made, kept by the draw so that a draw kept from frame to frame is too; `draw`
 * itself otherwise.
 */
function stillDrawOf(device: Device, draw: DrawItem): DrawItem {
  const form = device.stills.get(draw.material);
  if (form === undefined) {
    return draw;
  }
  let kept = device.stillDraws.get(draw);
  if (kept?.material !== form) {
    kept = { ...draw, material: form };
    device.stillDraws.set(draw, kept);
  }
  return kept;
}

/** The overlay's depths, by their word in the cascades' caster inputs (plan R14, R14.T6.a). */
const OVERLAY_DEPTH_WORD = {
  redraw: 0,
  "scene-depth": 1,
  cluster: 2,
} as const satisfies Record<GeometrySettings["overlayDepth"], number>;

/**
 * Appends instance record `record` of `words` to `reuse`, as a cascade's caster input (plan R14,
 * R14.T6.a): its words as written, and the upload version, by `slotVersions`, of each slot its
 * caster reads: its own, and while its heights mix ({@link fadeWord}) the older bake's or, for a
 * refine's or a coarsen's ({@link PARENT_MIX_SLOT}), its parent's.
 */
export function appendCasterRecord(
  reuse: CascadeReuse,
  words: Uint32Array,
  record: number,
  slotVersions: Uint32Array,
): void {
  const base = record * INSTANCE_WORDS;
  reuse.words(words, base, base + INSTANCE_WORDS);
  reuse.word(slotVersions[words[base + INSTANCE_SLOT_WORD] ?? 0] ?? 0);
  const fades = words[base + INSTANCE_FADES_WORD] ?? 0;
  if (((fades >>> 8) & MIX_STEPS) === 0) {
    return;
  }
  const older = fades >>> 20;
  if (older === PARENT_MIX_SLOT) {
    const parent = words[base + INSTANCE_PARENT_SLOT_WORD] ?? NO_PARENT_SLOT;
    if (parent !== NO_PARENT_SLOT) {
      reuse.word(slotVersions[parent] ?? 0);
    }
  } else if (older !== DATUM_SLOT) {
    reuse.word(slotVersions[older] ?? 0);
  }
}

/** What the rocks' caster inputs read of a frame's {@link RockCast}. */
export type RockCastInputs = Pick<RockCast, "pack" | "into" | "revision">;

/**
 * Appends the rocks' caster inputs every cascade shares to `reuse` (plan R14, R14.T6.c): none
 * cast, or the rocks' revision, which rises wherever the pool's pages or records change, and their
 * instances as laid out, each about the camera with its pool slot, page and terrain slot.
 */
export function appendRockInputs(reuse: CascadeReuse, cast: RockCastInputs | null): void {
  if (cast === null) {
    reuse.word(0);
    return;
  }
  reuse.word(1);
  reuse.f64(cast.revision);
  reuse.word(cast.pack.count);
  reuse.words(new Uint32Array(cast.pack.instances));
}

/** Appends the rock instances that enter cascade `index` to `reuse`, each by its index, and their count. */
export function appendRockCascade(
  reuse: CascadeReuse,
  cast: RockCastInputs | null,
  index: CascadeIndex,
): void {
  if (cast === null) {
    reuse.word(0);
    return;
  }
  const bit = 1 << (ROCK_CASCADE_PASS + index);
  const { inputs, count } = cast.pack;
  for (let n = 0; n < count; n += 1) {
    if (((inputs[2 * n] ?? 0) & bit) !== 0) {
      reuse.word(n);
    }
  }
  reuse.word(cast.into[index]);
}

/**
 * `set`'s four cascades as the cull's passes in the non-rotating axes the instances' origins are in
 * (plan R14, R14.T1.b): its light basis turned by the body's rotation `rows`, R v = (r₀·v, r₁·v,
 * r₂·v), the receivers' cull taking `viewAxis` there (`receivers.ts`' `cascadeCullPasses`).
 */
function cascadePassesTurned(
  set: CascadeSet,
  rows: readonly [Vec3, Vec3, Vec3],
  viewAxis: Vec3,
  strideCap: Stride,
  depthCull: boolean,
): readonly [CascadeCullPass, CascadeCullPass, CascadeCullPass, CascadeCullPass] {
  const [r0, r1, r2] = rows;
  const turn = (v: Vec3): Vec3 => ({
    x: r0.x * v.x + r0.y * v.y + r0.z * v.z,
    y: r1.x * v.x + r1.y * v.y + r1.z * v.z,
    z: r2.x * v.x + r2.y * v.y + r2.z * v.z,
  });
  return cascadeCullPasses(
    set,
    [turn(set.basis.x), turn(set.basis.y), turn(set.basis.z)],
    viewAxis,
    strideCap,
    depthCull,
  );
}

/** No cascade reused (plan R14, R14.T6.a). */
const NONE_REUSED: readonly [boolean, boolean, boolean, boolean] = [false, false, false, false];

/** No casters: a frame that draws no cascades. */
const NO_CASTERS: CasterFrame = {
  passes: NO_PASSES,
  litMeshCasters: [0, 0, 0, 0],
  rockCasters: [0, 0, 0, 0],
  clustered: false,
  reused: NONE_REUSED,
};

/**
 * The lit materials a frame draws with (R08.T18.a; plan R14, R14.T1.a): the other patches' form
 * and the interior patches' form of the same, each `null` where it is not made.
 */
interface LitForms {
  readonly edge: MaterialHandle | null;
  readonly interior: MaterialHandle | null;
  /** The interior patches' form on the cluster path (plan R14, R14.T2.a), or `null`. */
  readonly cluster: MaterialHandle | null;
  /** The edge patches' may-discard clusters' form on it (plan R14, R14.T1.g), or `null`. */
  readonly fin: MaterialHandle | null;
  /** The visibility buffer's resolve of the interior patches (plan R14, R14.T2.d), or `null`. */
  readonly resolve: MaterialHandle | null;
}

/** No lit forms: the other shadings' frames. */
const NO_FORMS: LitForms = { edge: null, interior: null, cluster: null, fin: null, resolve: null };

/** The cascades' indices, nearest first. */
const CASCADES: readonly [CascadeIndex, CascadeIndex, CascadeIndex, CascadeIndex] = [0, 1, 2, 3];

/** Every cascade rendered, as a frame without a plan of its far cascades renders them. */
const ALL_CASCADES_RENDERED: readonly [boolean, boolean, boolean, boolean] = [
  true,
  true,
  true,
  true,
];

/**
 * The horizon map's texel at the camera's nadir, m, as the cascades' weight compares cascade 1's
 * against it (plan R10, R10.T9.b; decision-r10-t9b-design D6(a)): the vertex spacing of the level L
 * CDLOD draws at distance h in the view, × 2^k, k the level's morph factor at h.
 *
 * @remarks
 * L is the level selection's traversal reaches at h: from level 0 down, to each next level while h
 * lies inside that level's band end in `morph`, so that h falls in [end₍L+1₎, end_L) where the
 * ends fall with level, and the coarsest, level 0, beyond them all; k = clamp((h − start_L) ÷
 * (end_L − start_L), 0, 1), 0 at level 0, which morphs to nothing. The spacing is `vertexSpacing`'s
 * mean at the equatorial radius. Since a level's spacing is twice its child's, the texel is
 * continuous in h through each split as through each band, and is defined at every height, with no
 * drawn patch to look up: a lookup would step w whenever the nadir's patch changes level, stands
 * in or leaves the view's records (decision-r10-t9-split §5(d)).
 *
 * The walk descends from the root, as selection does, because the band ends need not fall with
 * level: a level's selection error, its bound plus its chord's sagitta, has bumps at fine levels.
 * Walked up from the finest level instead, a fine level's bump stopped it too fine: on `TERRAIN
 * TEST` at h = 6.6 km it gave 0.605 m, 19.35 m ÷ 32, five levels too fine, in 574 of 900 frames
 * over 190–205 s (the RTX 3080, hidden), so that w fell to 0 and the cascades switched on and off.
 *
 * @param morph - A view's morph bands, start then end a level (`ViewState.morph`, at its
 *   effective τ).
 * @param heightAboveGroundM - h, the camera's height above the drawn ground at its nadir, m; below
 *   0 it is taken as 0.
 */
export function cascadeHorizonTexelM(
  planet: PlanetGeometry,
  morph: Float64Array,
  heightAboveGroundM: number,
): number {
  const h = Math.max(heightAboveGroundM, 0);
  let level = 0;
  while (level < planet.finestLevel && h < (morph[2 * (level + 1) + 1] ?? 0)) {
    level += 1;
  }
  let k = 0;
  if (level > 0) {
    const start = morph[2 * level] ?? 0;
    const end = morph[2 * level + 1] ?? 0;
    k = end > start ? Math.min(1, Math.max(0, (h - start) / (end - start))) : 0;
  }
  return vertexSpacing(planet.figure.equatorialRadiusM, level).meanM * 2 ** k;
}

/**
 * A spheroid's mean radius, m: (2a + c) ÷ 3, the arithmetic mean of its three semi-axes (IUGG's
 * R₁, Moritz 1980, "Geodetic Reference System 1980", Bulletin Géodésique 54), the R the cascades'
 * caster reach takes (R10.T9.a's `casterReachM`).
 */
export function meanRadiusM(
  figure: Pick<PlanetGeometry["figure"], "equatorialRadiusM" | "polarRadiusM">,
): number {
  return (2 * figure.equatorialRadiusM + figure.polarRadiusM) / 3;
}

/**
 * Whether a patch casts into cascade `index` of `set` (plan R10, R10.T9.b;
 * decision-r10-t9b-design D4): whether its bounding sphere meets the cascade's light-space box,
 * the sphere's square on the light's axes, from the far plane, r behind the snapped centre, to the
 * caster reach towards the sun beyond the sphere.
 *
 * @remarks
 * With v the patch's centre less the cascade's snapped centre in the light's axes (x_L, y_L, and
 * z_L towards the sun), r the cascade's radius, ρ the patch's and ℓ the set's caster reach: kept
 * where |v·x_L| ≤ r + ρ, |v·y_L| ≤ r + ρ and −r − ρ ≤ v·z_L ≤ r + ℓ + ρ. On both capability paths
 * a caster up to ℓ nearer the sun than the sphere shadows it: pancaked onto the near plane by
 * `unclippedDepth`, or inside the pulled-back near plane.
 *
 * @param fromCameraBodyFixedM - The patch's centre less the camera, body-fixed, m (`f64`).
 * @param radiusM - ρ, the patch's bounding radius about that centre, m.
 */
export function castsInto(
  set: CascadeSet,
  index: CascadeIndex,
  fromCameraBodyFixedM: Vec3,
  radiusM: number,
): boolean {
  const { x: xL, y: yL, z: zL } = set.basis;
  const p = fromCameraBodyFixedM;
  const cascade = set.cascades[index];
  const o = cascade.centreFromCameraLightM;
  const reachM = cascade.radiusM + radiusM;
  const vx = xL.x * p.x + xL.y * p.y + xL.z * p.z - o.x;
  const vy = yL.x * p.x + yL.y * p.y + yL.z * p.z - o.y;
  const vz = zL.x * p.x + zL.y * p.y + zL.z * p.z - o.z;
  return (
    Math.abs(vx) <= reachM &&
    Math.abs(vy) <= reachM &&
    vz >= -reachM &&
    vz <= reachM + set.casterReachM
  );
}

/** A view as selection takes it, with the pass's name for it and the τ of its morph bands. */
interface PassSelectionView extends ViewSelectionInput {
  readonly id: TerrainViewId;
  /** The view's τ, pixels, at which its morph bands are made: selection's `tauPx` is τ ÷ (1 + m). */
  readonly bandTauPx: number;
}

/** One view as the last selection took it. */
interface SelectedView {
  readonly id: TerrainViewId;
  readonly cameraBodyFixedM: Vec3;
  readonly orientationBodyFixed: Quaternion;
  readonly fovXRad: number;
  readonly viewport: ViewSize;
  readonly tauPx: number;
  readonly weight: number;
  /**
   * The distance to the box of the nearest selected patch it sees not at the finest level, metres,
   * at least one finest patch: a box with a wide height range can contain the camera; `+∞` with
   * none.
   */
  readonly nearestM: number;
}

/** The inputs of the last selection, to decide whether to select again, and what it gave. */
interface Selected {
  readonly selection: Selection;
  /**
   * The demand the pass asks for: the selection's, joined by its lookahead's where it looked ahead
   * (`priority.ts`' `joinDemand`), the cache's demand pins with it.
   */
  readonly demand: ReadonlyArray<PatchRequest>;
  /** The draw set as the time morph presents it (R10.T16.i), which every draw reads. */
  readonly drawSet: DrawSet;
  /** The resolver's draw set for the selection, which a coarsen's end presents again. */
  readonly resolved: DrawSet;
  /** The contacts that reach a drawn patch, body-fixed. */
  readonly nearContacts: ReadonlyArray<GroundContact>;
  /** The views, in the selection's order: view k is bit k of the masks. */
  readonly views: ReadonlyArray<SelectedView>;
  /** A copy of the contacts given, so that a caller's array changed in place is still seen. */
  readonly grounded: ReadonlyArray<GroundContact>;
  readonly rangesVersion: number;
  readonly surveyVersion: number;
}

/** The body-fixed axes into the non-rotating ones as `mat4x4f`, column-major. */
function rotationMat4(rotation: Rotation3, out: Float32Array): void {
  const [r0, r1, r2] = rotation.rows;
  out.set([r0.x, r1.x, r2.x, 0, r0.y, r1.y, r2.y, 0, r0.z, r1.z, r2.z, 0, 0, 0, 0, 1]);
}

/** Appends `value` to `latest`, dropping the oldest beyond `most`. */
function pushLatest(latest: number[], value: number, most: number): void {
  latest.push(value);
  if (latest.length > most) {
    latest.shift();
  }
}

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function sameContacts(a: ReadonlyArray<GroundContact>, b: ReadonlyArray<GroundContact>): boolean {
  return (
    a.length === b.length &&
    a.every((c, i) => {
      const d = b[i];
      return (
        d !== undefined &&
        c.radiusM === d.radiusM &&
        c.positionM.x === d.positionM.x &&
        c.positionM.y === d.positionM.y &&
        c.positionM.z === d.positionM.z
      );
    })
  );
}

/** Whether two level tables hold the same numbers, or are both absent. */
function sameLevels(a: Float64Array | null, b: Float64Array | null): boolean {
  if (a === null || b === null) {
    return a === b;
  }
  return a.length === b.length && a.every((value, n) => Object.is(value, b[n]));
}

/** The conditions of a frame with nothing to say: no stand-in, nothing missing, nothing limited. */
const CLEAR: TerrainConditions = { streaming: false, detailLimited: false };

/**
 * The CDLOD morph band of `level` in a view, metres: the morph begins at {@link
 * MORPH_START_FRACTION} of the way from the distance where the level meets the view's τ to the
 * distance where its parent does, and is complete there. Level 0 has no parent and no band; the
 * finest level, whose own error is zero, has [0.7 d₍ₙ₋₁₎, d₍ₙ₋₁₎].
 */
export function morphRangeM(
  planet: PlanetGeometry,
  level: number,
  view: ViewSelectionInput,
): readonly [number, number] {
  if (level === 0) {
    return [0, 0];
  }
  // Metres of distance per metre of error at which the error subtends τ (Design note 7).
  const distancePerErrorM = view.viewport.widthPx / (2 * Math.tan(view.fovXRad / 2) * view.tauPx);
  const own = selectionErrorM(planet, level) * distancePerErrorM;
  const parent = selectionErrorM(planet, level - 1) * distancePerErrorM;
  return [own + MORPH_START_FRACTION * (parent - own), parent];
}

/**
 * The tolerance a view's morph bands are computed at, pixels: τ × max(1, `limitExcess` ÷ w) for
 * the setting's τ and a view of weight w (decision-r05-high-bound.md, F2).
 *
 * @remarks
 * Selection runs at τ_sel = τ ÷ (1 + m), for m = `SELECTION_MARGIN`, and measures `limitExcess`
 * against it, so every drawn baked leaf has ρ ≤ τ′ = τ_sel × max(1, `limitExcess` ÷ w), the
 * effective tolerance of `Selection.limitExcess` and T13.a's record. The bands, at (1 + m) τ′,
 * keep the margin over the leaves that they have at τ without a budget. A coarse leaf then lies
 * beyond its finer neighbour's band, and stays beyond it between selections, whose moves of at
 * most {@link RESELECT_MOVE_FRACTION} × d_min use up exactly that margin. Their shared edge stays
 * at morph 1 under the budget too, and a split's children start fully morphed. `limitExcess` is 0
 * when the budget does not bind, which makes the result exactly τ and the bands bit-identical to
 * an unbudgeted selection's.
 *
 * @param weight - The view's streaming weight, greater than 0.
 */
export function effectiveTauPx(tauPx: number, limitExcess: number, weight: number): number {
  return tauPx * Math.max(1, limitExcess / weight);
}

/**
 * The budget's hold's margin (plan R10, R10.T16.i; {@link TerrainPassOptions.budgetHoldMargin}): the
 * share of the patch budget the last selection's splits alone may take, a hand value (lean,
 * 2026-11-02), against seamless-1's finding of patches coarsening and refining by turns at the
 * budget's margin: the seamless probe's flip-flops on high at 8 workers with drafts at half fell
 * from 3.6 a second at 5% to 0.6 at 15% and none at 30%.
 */
export const BUDGET_HOLD_MARGIN = 0.15;

/**
 * Each setting's triangle budget (plan R14, R14.T3.e; `GeometrySettings.terrainBudget`
 * `triangles`): the most lit triangles the lit pass's selection may reckon the patches one view sees
 * to draw in it, each lit view held to it alone (research-leans-42), the stride-1 frame of the
 * setting's own patch budget at its held cache, half its slots (604 high of 1,208, 187 low of 375;
 * decision-r10-t14b-constants) at a whole patch's 8,704 each, its 64 blocks and 32 skirt strips
 * ({@link PATCH_LIT_TRIANGLES}). It is held when the cache is re-sized, so that a larger cache
 * selects more patches at no more lit triangles than that frame (a lean, 2026-11-05).
 */
export const TERRAIN_TRIANGLE_BUDGET: Readonly<Record<QualitySetting, number>> = {
  high: 604 * PATCH_LIT_TRIANGLES[0],
  low: 187 * PATCH_LIT_TRIANGLES[0],
};

/**
 * The most a view's morph bands' tolerance moves a step, as a fraction (plan R10, R10.T16.i; a
 * hand value): the budget's τ′ steps by up to 50 to 63 times between selections (TERRAIN TEST,
 * research-terrain-seamless), and a vertex in its band moves by about 6 Δτ′ ÷ τ′ in k, so that the
 * whole screen re-morphed at once.
 */
export const BAND_SLEW_PER_STEP = 0.02;

/**
 * The bands' tolerance a step on from `currentPx` towards `targetPx`, pixels: at most a factor of
 * 1 + {@link BAND_SLEW_PER_STEP} up or down; `targetPx` itself with no current one. Selection's τ
 * and `limitExcess` are not slewed: only {@link morphRangeM}'s input is.
 */
export function slewedTauPx(currentPx: number | null, targetPx: number): number {
  if (currentPx === null) {
    return targetPx;
  }
  const step = 1 + BAND_SLEW_PER_STEP;
  return Math.min(currentPx * step, Math.max(currentPx / step, targetPx));
}

/** A view's camera as a step took it, body-fixed: where it stood and how it looked. */
export interface SteppedCamera {
  /** Its position from the body's centre, body-fixed metres. */
  readonly positionM: Vec3;
  /** Its orientation in the body-fixed axes. */
  readonly orientation: Quaternion;
}

/**
 * The angle a view's frustum is opened by for its selection under `motion`
 * ({@link TerrainFrustumMargin}), rad (plan R10, R10.T16; the batch review's S6): one pixel's
 * angle, the turn the pass lets a view make before it selects again, plus the view's motion since
 * its previous step, the angle it turned and the angle its translation moved its nearest selected
 * ground by (|Δp| ÷ d), at most {@link MAX_FRUSTUM_MARGIN_RAD}.
 *
 * @remarks
 * Between selections a view turns by up to a pixel, and a view may draw a frame after the step that
 * selected for it (an instrument draws after the primary's step, so that its report reaches the
 * step after). A strip at its leading edge would then have no patch selected while its coverage
 * mask discards the reference surface there, and the sky would show through the body. Opened by
 * the reselection budget and one frame's motion, the selection holds that strip, and a patch of it
 * not yet baked withholds the view's mask as any missing patch does (decision D7).
 *
 * @param previous - The view's camera at its previous step, or `null` at its first.
 * @param nearestM - The distance to the view's nearest selected ground, metres (the move rule's
 *   d), or `+∞` where none is known, when its translation counts for nothing.
 */
export function frustumMarginRad(
  view: Pick<ViewSelectionInput, "camera" | "fovXRad" | "viewport">,
  previous: SteppedCamera | null,
  nearestM: number,
): number {
  const pixelRad = view.fovXRad / view.viewport.widthPx;
  if (previous === null) {
    return Math.min(pixelRad, MAX_FRUSTUM_MARGIN_RAD);
  }
  const q = view.camera.orientation;
  const p = previous.orientation;
  const dot = Math.abs(q.w * p.w + q.x * p.x + q.y * p.y + q.z * p.z);
  const turnedRad = 2 * Math.acos(Math.min(dot, 1));
  const movedRad =
    Number.isFinite(nearestM) && nearestM > 0
      ? distance(view.camera.positionM, previous.positionM) / nearestM
      : 0;
  return Math.min(pixelRad + turnedRad + movedRad, MAX_FRUSTUM_MARGIN_RAD);
}

/**
 * How long a view's frustum margin is held at its widest, ms (plan R10, R10.T16.i; lean,
 * 2026-11-02): a margin opened by one step's near ground and closed a few steps later (TERRAIN TEST
 * on high at 8 workers, drafts at half, 250–253 s at the survey's exit: 0.0047 to 0.0187 rad for
 * three selections) splits the ground it opens onto, which takes the budget's margin, and
 * coarsens it again within a second.
 */
export const FRUSTUM_MARGIN_HOLD_MS = 1_500;

/** A view's frustum margin as {@link heldFrustumMargin} holds it: rad, and since when, ms. */
export interface HeldFrustumMargin {
  readonly rad: number;
  readonly sinceMs: number;
}

/**
 * The frustum margin a view selects at, at `nowMs`, its motion's being `ruleRad`
 * ({@link frustumMarginRad}): `held`'s where it is wider and was set less than
 * {@link FRUSTUM_MARGIN_HOLD_MS} before, and otherwise the rule's, held from `nowMs`.
 *
 * @param held - The margin the view's last selection held, or `undefined` before one.
 */
export function heldFrustumMargin(
  held: HeldFrustumMargin | undefined,
  ruleRad: number,
  nowMs: number,
): HeldFrustumMargin {
  if (held !== undefined && held.rad > ruleRad && nowMs - held.sinceMs < FRUSTUM_MARGIN_HOLD_MS) {
    return held;
  }
  return { rad: ruleRad, sinceMs: nowMs };
}

/** The terrain pass of one body, shared by the views that hand it over. */
export class TerrainPass {
  readonly #engine: RenderEngine;
  readonly #setting: QualitySetting;
  /** The terrain's settings, resolved once: the setting's own, or the spike's variant. */
  readonly #terrain: TerrainSettings;
  readonly #source: HeightSourceSetting;
  readonly #createPool: TerrainPoolFactory;
  readonly #survey: TerrainSurveyLookup | null;
  readonly #measureSelection: boolean;
  readonly #onResident: ((key: PatchKey) => void) | null;
  /** The last draft's refinement ticket ({@link RefineRequest.ticket}), from 0. */
  #tickets = 0;
  readonly #onSelect: ((input: SelectionInput, selection: Selection) => void) | null;
  /** The observers ({@link TerrainPass.observe}), replaced whole on each change. */
  #observers = NO_OBSERVERS;
  readonly #frustumMargin: TerrainFrustumMargin;
  readonly #morphInMs: number | undefined;
  readonly #budgetHoldMargin: number | null;
  readonly #surveyedFloorLevel: number;
  /** Whether the drawn ground's changes cut ({@link TerrainPass.setReducedMotion}). */
  #reducedMotion = false;
  /** The pixels each change moves the ground by, from the resident patches' sizes (R10.T16.i). */
  readonly #morphSpans: MorphSpans;
  /** The lookahead's clock ({@link TerrainPassOptions.lookaheadClockMs}), or `null` for none. */
  readonly #lookaheadClockMs: (() => number) | null;
  /** The time of the last step on the lookahead's clock, ms; `null` before the first. */
  #steppedAtMs: number | null = null;
  /** When each key of the demand asked now was first asked, on the lookahead's clock, ms. */
  readonly #askedAtMs = new Map<string, number>();
  /** The latest {@link LOOKAHEAD_SAMPLES} demand → resident times, s, oldest first. */
  readonly #roundTripsS: number[] = [];
  /** The selection time of each of the latest {@link LOOKAHEAD_COST_STEPS} steps, ms, oldest first. */
  readonly #stepCostsMs: number[] = [];
  /** The selection time of the step under way, ms. */
  #stepCostMs = 0;
  /** Selections since the lookahead last selected, for its cadence while selection is slow. */
  #sinceAhead = LOOKAHEAD_SLOW_EVERY;
  /** The lookahead's last demand, or `null` where its views did not move. */
  #aheadDemand: ReadonlyArray<PatchRequest> | null = null;
  readonly #offRestored: () => void;
  readonly #shading: TerrainShading;
  /** The session's materials, which it draws with and never releases; `null` to compile its own. */
  readonly #materials: TerrainMaterialSource | null;
  /**
   * A lit pass's shadow cascades (R10.T9.b): the session's, or its own where none is given
   * ({@link TerrainPass}'s `#ownShadows`); `null` for the other shadings, which bind none.
   */
  readonly #shadows: TerrainShadows | null;
  /** Whether {@link TerrainPass}'s `#shadows` are the pass's own, to let go at its disposal. */
  readonly #ownShadows: boolean;
  /** The body's realised relief range, m, for the cascades' caster reach (R10.T9.b). */
  readonly #reliefM: () => number | null;
  /** How the pass draws its geometry (plan R14; {@link TerrainPass.setGeometry}). */
  #geometry: GeometrySettings;
  /** Whether each view's cluster counters are sampled ({@link TerrainPass.measureClusters}). */
  #measuring = false;
  /** The cluster cull's kernel ({@link TerrainPassOptions.clusterCullKernel}). */
  readonly #cullKernel: KernelPair;
  /** What the body's detail sets are made from ({@link TerrainPassOptions.detailSets}), or `null`. */
  readonly #detailSource: DetailSetSource | null;
  /** The body's detail sets on the current device (plan R11, R11.T2.c), or `null` for none. */
  #detailSets: DetailSetBake | null = null;
  /** The decorative scatter's density ({@link TerrainPassOptions.scatterDensity}). */
  readonly #scatterDensity: number;
  /** The decorative scatter's handles ({@link TerrainPassOptions.scatter}), or `null`. */
  readonly #scatterSource: ScatterKernelSource | null;
  /** The body's decorative scatter on the current device (plan R11, R11.T6.a), or `null` for none. */
  #scatter: ScatterPass | null = null;
  /** The bodies the last step's scatter is culled against, body-fixed ({@link TerrainStepInput}). */
  #scatterBodies: ReadonlyArray<ScatterBox> = [];
  /** The last step's rocks' sweep horizon ({@link TerrainStepInput.sweepHorizonS}). */
  #sweepHorizonS: number | null = null;
  /** A view-frame's patches the scatter takes, gathered by `#write`, and their nearest distances. */
  readonly #scatterPatches: ScatterPatchRecord[] = [];
  readonly #scatterReach: ScatterPatchReach[] = [];
  /** Whether the view-frame `#write` last wrote drew the scatter over a patch. */
  #scattered = false;
  /**
   * Whether its lit forms draw R11's decoration (plan R11, R11.T2.b): the session's materials',
   * or, compiling its own, whether it was given {@link TerrainPassOptions.decoration}.
   */
  readonly #decorates: boolean;
  /** The body's decoration (plan R11, R11.T2.b) where its lit forms draw it, or `null`. */
  readonly #decoration: TerrainDecoration | null;
  /** Whether the view-frame `#write` last wrote drew a patch within the decoration's reach. */
  #decoratedNear = false;
  /** Whether it is the occlusion's variant, which binds the pyramid and the visibility (R14.T3.d). */
  readonly #cullOccludes: boolean;
  /** Why the cluster path was refused on the current device, `null` while it stands. */
  #clusterRefusal: string | null = null;
  /** Each view's own frame state, by its name. */
  readonly #views = new Map<TerrainViewId, ViewState>();
  /** Each view's camera at the last step, for its motion ({@link frustumMarginRad}). */
  readonly #stepped = new Map<TerrainViewId, SteppedCamera>();
  /**
   * Each view's nearest selected ground at the last selection that gave it one
   * ({@link SelectedView}'s `nearestM`, finite), for its motion margin after a selection that gave
   * none.
   */
  readonly #nearestGround = new Map<TerrainViewId, number>();
  /** Each view's frustum margin as its last selection held it ({@link heldFrustumMargin}). */
  readonly #margins = new Map<TerrainViewId, HeldFrustumMargin>();
  /** What the render thread keeps of the resident bakes' heights (R10.T16.c), on the current device. */
  readonly #heights = new ResidentHeights();
  readonly #rocks = new ResidentRocks();
  readonly #rockSource: RockSource | null;
  /** The last step's grounded and descending bodies, whose region's rocks are drawn whole. */
  #grounded: ReadonlyArray<GroundContact> = [];
  /** The rocks' could-touch region of {@link TerrainPass.#grounded} on a device's cache, made once a step. */
  #rockRegionOf: HeldRockRegion | null = null;
  /** The planet as selection reads it: its figure and the field's level table, which grows. */
  #planet: PlanetGeometry;
  #rangesVersion = 0;
  /**
   * Whether the last lit frame drew the camera's strides on the cluster path (plan R14, R14.T3.e),
   * by which the triangle budget reckons them: none before the lit pass's cluster forms are made.
   */
  #stridesDrawn = false;
  #device: Device;
  #selected: Selected | null = null;
  /**
   * Whether the view's frame last drawn drew its materials' still forms (R10.T16.i), which
   * {@link TerrainPass.symbologyDepthMaterial} follows.
   */
  #lastStill = false;
  #demandDirty = true;
  /**
   * Every height worker is lost, or the session halted the pass ({@link TerrainPass.halt}): it asks
   * for and draws nothing more.
   */
  #faulted = false;
  /** The cause its frames carry once faulted: the first one, which stands. */
  #cause: TerrainFault = TERRAIN_NOT_AVAILABLE;
  #disposed = false;

  /**
   * @throws RangeError for a body's source that skips its normals where the pass's slots hold them
   *   (`TERRAIN_SHADING_TRAITS`' `normals`): only the wireframe's bakes may skip them (R10.T11).
   */
  constructor(options: TerrainPassOptions) {
    this.#engine = options.engine;
    this.#setting = options.setting;
    this.#terrain = options.terrain ?? TERRAIN_SETTINGS[options.setting];
    this.#planet = options.planet;
    this.#source = options.source;
    this.#shading = terrainShadingOf(options.source);
    if (
      options.source.kind === "body" &&
      options.source.normals === "skipped" &&
      TERRAIN_SHADING_TRAITS[this.#shading].normals
    ) {
      throw new RangeError(`the ${this.#shading} terrain's slots hold the normals its bakes skip`);
    }
    this.#materials = this.#shading === "spike" ? null : (options.materials ?? null);
    this.#createPool = options.createPool;
    this.#survey = options.survey ?? null;
    this.#measureSelection = options.measureSelection ?? false;
    this.#onResident = options.onResident ?? null;
    this.#onSelect = options.onSelect ?? null;
    this.#frustumMargin = options.frustumMargin ?? "none";
    this.#morphInMs = options.morphInMs;
    this.#budgetHoldMargin =
      options.budgetHoldMargin === undefined ? BUDGET_HOLD_MARGIN : options.budgetHoldMargin;
    this.#surveyedFloorLevel = options.surveyedFloorLevel ?? 0;
    this.#morphSpans = {
      morphPx: (keyString) => this.#screenPx(keyString, this.#morphSizeM(keyString)),
      risePx: (keyString) =>
        this.#screenPx(keyString, this.#device.residents.get(keyString)?.sizes.reliefM ?? 0),
      changePx: (keyString, changeM) => this.#screenPx(keyString, changeM),
    };
    this.#lookaheadClockMs = options.lookaheadClockMs ?? null;
    this.#reliefM = options.reliefM ?? ((): number | null => null);
    this.#geometry = options.geometry ?? SETTINGS[options.setting].geometry;
    this.#cullKernel =
      options.clusterCullKernel ??
      (this.#shading === "lit" ? CLUSTER_CULL_OCCLUSION_KERNEL : CLUSTER_CULL_KERNEL);
    this.#cullOccludes = this.#cullKernel === CLUSTER_CULL_OCCLUSION_KERNEL;
    this.#detailSource = this.#shading === "lit" ? (options.detailSets ?? null) : null;
    this.#decorates =
      this.#shading === "lit" && (this.#materials?.decorated ?? options.decoration !== undefined);
    this.#decoration = this.#decorates ? this.#makeDecoration(options.decoration) : null;
    this.#rockSource =
      this.#shading === "lit" || this.#shading === "wire" ? (options.rocks ?? null) : null;
    this.#scatterDensity = options.scatterDensity ?? SETTINGS[options.setting].scatterDensity;
    this.#scatterSource = options.scatter ?? null;
    if (this.#shading === "lit") {
      this.#ownShadows = options.shadows === undefined;
      this.#shadows =
        options.shadows ??
        new TerrainShadows(options.engine, { cascades: options.setting === "high" });
    } else {
      this.#ownShadows = false;
      this.#shadows = null;
    }
    let made = false;
    try {
      this.#device = this.#makeDevice();
      made = true;
    } finally {
      // A device not made (`EngineUnavailable` during a loss, or a disposed engine) leaves no pass
      // to dispose: its own cascades are let go here, so that their restore listener goes too.
      if (!made && this.#ownShadows) {
        this.#shadows?.dispose();
      }
    }
    this.#detailSets = this.#makeDetailSets();
    this.#scatter = this.#makeScatter();
    this.#offRestored = this.#device.resources.onRebuilt(() => {
      this.#rebuild();
    });
  }

  /**
   * The body's decorative scatter (plan R11, R11.T6.a) on the current device: on a lit pass of a
   * body given the session's handles, whose setting draws scatter at a density above 0 and whose
   * geometry does not turn it off (`scatterDrawn`); `null` elsewhere, when no buffer of it is made.
   */
  #makeScatter(): ScatterPass | null {
    const ladder = SETTINGS[this.#setting];
    const source = this.#scatterSource;
    if (
      source === null ||
      this.#shading !== "lit" ||
      this.#source.kind !== "body" ||
      !scatterDrawn(
        { decoration: ladder.decoration, scatterDensity: this.#scatterDensity },
        this.#geometry,
      )
    ) {
      return null;
    }
    return new ScatterPass(
      this.#engine,
      `terrain ${this.#source.body}`,
      source,
      this.#scatterDensity,
    );
  }

  /** The body's decorative scatter (plan R11, R11.T6.a), or `null` where the pass makes none. */
  get scatter(): ScatterPass | null {
    return this.#scatter;
  }

  /** A bake of the body's detail sets from {@link TerrainPassOptions.detailSets}, or `null`. */
  #makeDetailSets(): DetailSetBake | null {
    const source = this.#detailSource;
    if (source === null || this.#source.kind !== "body") {
      return null;
    }
    return new DetailSetBake(this.#engine, source.kernels, source.body, this.#source.body);
  }

  /**
   * The body's decoration (plan R11, R11.T2.b) on a lit pass of a body whose forms draw it, at its
   * `decorationLevel` of the band limit; `null` for a source that is not a body, or a body whose
   * lattice would pass its last level, whose decorated forms then draw nothing of it.
   */
  #makeDecoration(conditions: DecorationConditions | undefined): TerrainDecoration | null {
    if (this.#source.kind !== "body") {
      return null;
    }
    const radiusM = this.#planet.figure.equatorialRadiusM;
    const level = decorationLevelOrNull(radiusM, bandLimitM());
    if (level === null) {
      return null;
    }
    return new TerrainDecoration(
      decorationSeed(this.#source.detailSeed),
      level,
      radiusM,
      conditions ?? { surfacePressurePa: 0, months: 1, seasonEccentricity: 0 },
    );
  }

  /** The body's decoration (plan R11, R11.T2.b), or `null` where its lit forms draw none. */
  get decoration(): TerrainDecoration | null {
    return this.#decoration;
  }

  /**
   * Takes the workers' answer of the body for its decoration (plan R11, R11.T2.b): its scar shares
   * and the winds' speeds, from which its ripples are drawn; nothing where it draws none.
   */
  setDecorationBody(inputs: DecorationBodyInputs): void {
    this.#decoration?.setBody(inputs);
  }

  /**
   * Sets the scene's season for the decoration's ripples (plan R11, R11.T2.b): the body's seasonal
   * orbit's mean anomaly, rad, at the scene's time; nothing where it draws none.
   */
  setDecorationSeason(meanAnomalyRad: number): void {
    this.#decoration?.setSeason(meanAnomalyRad);
  }

  /**
   * The body's generated detail sets (plan R11, R11.T2.c), which its lit draw samples once a
   * material's layer is made (R11.T2.b); `null` where the pass generates none.
   */
  get detailSets(): DetailSetBake | null {
    return this.#detailSets;
  }

  /**
   * Generates the next layer of the body's detail sets that waits, where one does: the terrain
   * session calls it once a frame for one body at most (`DETAIL_LAYERS_PER_FRAME`), and not
   * while its view's frame-rate floor has stepped it down. None under the geometry's
   * `decorationSets` `off`, the Mac pair's B side.
   *
   * @returns Whether a layer was generated.
   */
  stepDetailSets(): boolean {
    if (this.#disposed || this.#faulted || this.#geometry.decorationSets === "off") {
      return false;
    }
    try {
      return this.#detailSets?.step() ?? false;
    } catch (error: unknown) {
      // A layer asked during a loss: the restore's rebuild makes the sets again.
      if (error instanceof EngineUnavailable) {
        return false;
      }
      throw error;
    }
  }

  /**
   * How the pass draws its geometry (plan R14): its options' `geometry`, its setting's
   * (`SETTINGS[setting].geometry`) unless given, until {@link TerrainPass.setGeometry}.
   */
  get geometry(): GeometrySettings {
    return this.#geometry;
  }

  /**
   * Switches how the pass draws its geometry from the next draw on (plan R14): with the cluster
   * path off (`GEOMETRY_BEFORE_R14`, the way back) or a lever off, it draws as it drew before
   * them, from the same selection, residents and records, so that a check draws one frame both
   * ways and holds them byte for byte, and a run measures both on one build.
   */
  setGeometry(geometry: GeometrySettings): void {
    const scattered = geometry.scatter !== this.#geometry.scatter;
    this.#geometry = geometry;
    this.#device.resources.setClassEdges(geometry.classEdges);
    if (scattered && !this.#disposed) {
      // The Mac pair's B side, `scatter` `off`, lets the scatter go; its A side makes it again.
      this.#scatter?.dispose();
      this.#scatter = this.#makeScatter();
    }
    // A change of the settings is a cut of the far cascades' holds (plan R14, R14.T6.b).
    for (const state of this.#views.values()) {
      state.farHolds.cut();
    }
  }

  /**
   * Why the cluster path was refused on the current device (plan R14, Design note 16): the cull's
   * kernel or a cluster material its compiler refused, named with the refusal; `null` while the
   * path stands or before it is made. While refused, the interior patches cast by the lit mesh and
   * the overlay redraws its depth, today's path, from the next frame on; a restore makes it again.
   */
  get clusterRefusal(): string | null {
    return this.#clusterRefusal;
  }

  /**
   * The measurement switch of the cluster path's counters (plan R14, R14.T1.b): on, each frame
   * that casts through it samples its buckets' counts into a read-back ring
   * ({@link TerrainPass.clusterStats}); off, the default, an ordinary frame reads nothing back.
   */
  measureClusters(on: boolean): void {
    this.#measuring = on;
  }

  /**
   * View `id`'s cluster counters (plan R14, R14.T1.b): each cascade's clusters and triangles cast
   * through the cluster path, from the last sample to have come back ({@link CASCADE_PASS_NAMES}'
   * order); `null` before any, and while {@link TerrainPass.measureClusters} is off.
   */
  clusterStats(id: TerrainViewId): ReadonlyArray<ClusterPassStats> | null {
    return this.#measuring ? (this.#views.get(id)?.clusters?.stats?.latest() ?? null) : null;
  }

  /**
   * View `id`'s rocks' counters (plan R14, R14.T6.c): each pass of the rocks' cull's clusters and
   * triangles drawn, from the last sample to have come back (`rockDraw.ts`' `ROCK_PASS_NAMES`'
   * order: the camera's two passes, then each cascade the rocks cast into, nearest first, up to
   * the farthest); `null` before any, and while {@link TerrainPass.measureClusters} is off.
   */
  rockClusterStats(id: TerrainViewId): ReadonlyArray<ClusterPassStats> | null {
    return this.#measuring ? (this.#device.rockStats.get(id)?.latest() ?? null) : null;
  }

  /**
   * View `id`'s triangles at its last draw (plan R14, R14.T1.b; {@link TerrainGeometryCounts}), its
   * cluster path's from its counters ({@link TerrainPass.clusterStats}); `null` for a view the
   * pass holds no state of.
   */
  counts(id: TerrainViewId): TerrainGeometryCounts | null {
    const state = this.#views.get(id);
    if (state === undefined) {
      return null;
    }
    const { interior, edge, fins, edgeStandIns } = state.lastPatches;
    const edgeIndices = TERRAIN_SHADING_TRAITS[this.#shading].litMesh
      ? LIT_PATCH_INDICES
      : PATCH_INDICES;
    const cast = state.lastCasters;
    const stats = this.clusterStats(id);
    // The rocks' casters among them, from their own counters (plan R14, R14.T6.c).
    const rocksCast = cast !== null && cast.rockCasters.some((n) => n > 0);
    const rockStats = rocksCast ? this.rockClusterStats(id) : null;
    let casterTriangles: TerrainGeometryCounts["casterTriangles"] = null;
    if (
      cast !== null &&
      (!cast.clustered || stats !== null) &&
      (!rocksCast || rockStats !== null)
    ) {
      const [a, b, c, d] = cast.litMeshCasters.map(
        (n, k) =>
          (n * LIT_PATCH_INDICES) / 3 +
          (cast.clustered ? (stats?.[k]?.triangles ?? 0) : 0) +
          (rockStats?.[ROCK_CASCADE_PASS + k]?.triangles ?? 0),
      );
      casterTriangles = [a ?? 0, b ?? 0, c ?? 0, d ?? 0];
    }
    const drawnTriangles = (interior * LIT_INTERIOR_INDICES + edge * edgeIndices) / 3;
    // The edge patches the lit mesh draws: those on the cluster path are its counts' (R14.T1.g),
    // the edge bakes' stand-ins there among them (R14.T3.c's edge stand-ins).
    const edgeTriangles = ((edge - fins - edgeStandIns) * edgeIndices) / 3;
    // With the two-pass occlusion the lit pass's triangles are its early and late passes' (R14.T3.d).
    const lateTriangles = state.lastLate ? (stats?.[CLUSTER_LIT_LATE_PASS]?.triangles ?? null) : 0;
    let overlayTriangles: number | null = drawnTriangles;
    if (state.lastOverlayPass !== null) {
      const overlayStats = stats?.[state.lastOverlayPass] ?? null;
      const late = state.lastOverlayPass === CLUSTER_LIT_PASS ? lateTriangles : 0;
      overlayTriangles =
        overlayStats === null || late === null
          ? null
          : edgeTriangles + overlayStats.triangles + late;
    }
    const litStats = state.lastLit ? (stats?.[CLUSTER_LIT_PASS] ?? null) : null;
    return {
      patches: state.lastPatches,
      drawnTriangles,
      litClusterTriangles:
        litStats === null || lateTriangles === null
          ? null
          : edgeTriangles + litStats.triangles + lateTriangles,
      casterTriangles,
      overlayTriangles,
    };
  }

  /** The current device's layout. */
  get layout(): TerrainLayout {
    return this.#device.resources.layout;
  }

  /** The selection budget: half the cache's slots (decision-r05-patch-demand.md, 4b). */
  get maxPatches(): number {
    return Math.floor(this.layout.slots.slotCount / 2);
  }

  /**
   * The current device's patch cache's pins against its slots ({@link PatchCache.pressure}): where
   * the selection, its ancestors and the draw set's held coarsens pin every slot, an arrival is
   * refused and refinement stalls (plan R10, R10.T16.i; the views check judges the whole body by it).
   */
  get cachePressure(): CachePressure {
    return this.#device.cache.pressure();
  }

  /**
   * The current device's patch cache's slots holding a patch or a rebaked patch's older bake
   * ({@link PatchCache.usedSlots}), of {@link TerrainPass.layout}'s slots.
   */
  get usedSlots(): number {
    return this.#device.cache.usedSlots;
  }

  /** How the pass shades its patches ({@link terrainShadingOf}). */
  get shading(): TerrainShading {
    return this.#shading;
  }

  /** The planet selection reads: the body's figure and its field's latest level table. */
  get planet(): PlanetGeometry {
    return this.#planet;
  }

  /**
   * R_occ, m: the horizon's sphere about the body's centre (`horizonCone`'s), its polar radius and
   * its field's lowest height, inside every surface the pass can draw, behind whose ground the
   * overlay's marks may lie hidden (`GeometrySettings`' `hiddenMarks`).
   */
  get innerRadiusM(): number {
    return this.#planet.figure.polarRadiusM + lowestHeightM(this.#planet);
  }

  /** Whether every block's rebakes have landed: the body's mask may take every cell given. */
  get settled(): boolean {
    return this.#device.gates.length === 0;
  }

  /**
   * Whether every height worker is lost (R10.T16.b's fault), or the session halted the pass
   * (R10.T16.e's): nothing is asked or drawn now.
   */
  get faulted(): boolean {
    return this.#faulted;
  }

  /** The views of the pass's current draws, by name. */
  get viewIds(): ReadonlySet<TerrainViewId> {
    return new Set(this.#views.keys());
  }

  /**
   * The last step's selection and draw set, the draw set rewritten in place at the next selection,
   * or `null` before any selection and while faulted (R10.T16.c's survey edge and the tests read
   * them between steps).
   */
  /**
   * The drafted bakes' refinements asked and not yet landed (R10.T6.a's progressive bake): 0 once
   * every resident patch's normals are its whole bake's, as they are always where its pool drafts
   * none. A frame drawn before they land may shade otherwise than one drawn after.
   */
  get refining(): number {
    return this.#device.pool.refiningCount ?? 0;
  }

  /**
   * Whether view `id`'s morph bands are at its last selection's τ′ (R10.T16.i;
   * {@link slewedTauPx}): until they are, each step moves them, and the view's frame with them,
   * though no bake lands. `true` for a view no selection has given a τ′ yet, whose bands stand at
   * its own τ.
   */
  bandsAtTarget(id: TerrainViewId): boolean {
    const state = this.#views.get(id);
    return (
      state === undefined || state.targetTauPx === null || state.bandTauPx === state.targetTauPx
    );
  }

  /**
   * Whether the operator asks for reduced motion (plan R10, R10.T16.i; the UX guide's "Motion and
   * sound"): the drawn ground's changes then cut at their first draw rather than morph in, its
   * distance's morph, which moves with the camera alone, kept. Off as the pass is made.
   */
  setReducedMotion(on: boolean): void {
    this.#reducedMotion = on;
  }

  get lastStep(): Pick<TerrainStep, "selection" | "drawSet"> | null {
    const selected = this.#selected;
    return selected === null || this.#faulted
      ? null
      : { selection: selected.selection, drawSet: selected.drawSet };
  }

  /**
   * The lookahead's L, s (plan R10, R10.T14.b; `lookahead.ts`' `lookaheadSeconds`): the median of
   * the pass's latest {@link LOOKAHEAD_SAMPLES} demand → resident times, each from the step that
   * first asked for a patch to its bake's landing, within [0.25, 2] s; 0.25 s before any has landed,
   * and always for a pass with no lookahead clock, which times none.
   */
  get lookaheadS(): number {
    return lookaheadSeconds(this.#roundTripsS);
  }

  /**
   * Listens to the pass's selections, to the patches it makes resident and to the bakes its cache
   * refuses, from the next of each on, called where its options' `onSelect` and `onResident` are
   * (plan R10, R10.T14.c: the descent spike's metrics over a terrain session's pass, which the
   * session makes without them; the seamless probe's).
   *
   * @remarks
   * A pass with no observer calls none: its loops over them are empty.
   *
   * @returns The observer's removal, which takes effect at once.
   */
  observe(observer: TerrainPassObserver): () => void {
    this.#observers = [...this.#observers, observer];
    return () => {
      this.#observers = this.#observers.filter((each) => each !== observer);
    };
  }

  /**
   * The cache's resident patch keyed by `keyString` (a `patchKeyString`), or `undefined`: R10.T16.c
   * reads the resident bakes under the survey's edge.
   */
  resident(keyString: string): ReturnType<PatchCache["get"]> {
    return this.#device.cache.get(keyString);
  }

  /**
   * The resident bakes' heights as the survey edge's rim and its note's line of sight read them
   * (R10.T16.c; `residentHeights.ts`): a body's bakes, on the current device, forgotten as they
   * leave the cache and at a restore.
   */
  get heights(): ResidentHeightsView {
    return this.#heights;
  }

  /**
   * The resident finest bakes' rocks (plan R11, T4.a; `surface/scatter/residentRocks.ts`): held
   * with each bake, on the current device, forgotten as it leaves the cache and at a restore.
   */
  get rocks(): ResidentRocksView {
    return this.#rocks;
  }

  /**
   * The ground view `id` drew at its last frame (plan R10, R10.T16.c after R10.T16.i), its heights
   * as the shader mixed them, or `null` before its first.
   */
  drawnGround(id: TerrainViewId): DrawnGroundView | null {
    return this.#views.get(id)?.drawnGround ?? null;
  }

  /**
   * A lit pass's terrain as depth alone, compiled for the canvas (`terrainDepthMaterialSpec`,
   * R10.T16.c): a view's draw with this material writes the drawn ground's depth, pushed by its
   * constant fraction, into the symbology's pass before its lines; `null` before it is compiled, and for R05's
   * spike shading, which no overlay draws over. Its still form where the view's frame last drawn
   * ({@link TerrainPass.drawFor}) drew its materials' (R10.T16.i; `stillMaterialSpec`).
   */
  get symbologyDepthMaterial(): MaterialHandle | null {
    const depth = this.#device.depthMaterial;
    return depth !== null && this.#lastStill ? (this.#device.stills.get(depth) ?? depth) : depth;
  }

  /**
   * Compiles the material ahead of the first frame, and beside it a lit pass's depth material for
   * the symbology's pass, or takes the session's, compiled when the session was made
   * ({@link TerrainPassOptions.materials}; R10.T14.d); frames draw nothing until the first
   * resolves, and give no depth until the second does. A depth material that cannot be made is
   * reported, and the pass draws on without it. On the high setting a lit pass also compiles, or
   * takes, its caster into the shadow cascades (R10.T9.b); until it is made, and where it cannot
   * be, the view's draws take w = 0.
   */
  async ready(): Promise<void> {
    const device = this.#device;
    const path = device.resources.layout.vertexPath;
    const lit = this.#shading === "lit";
    const cascades = lit && this.#shadows?.cascades === true;
    const depth = Promise.all([
      lit ? this.#readyDepth(device, path) : Promise.resolve(),
      cascades ? this.#readyShadow(device, path) : Promise.resolve(),
      lit ? this.#readyInterior(device, "lit-interior", path) : Promise.resolve(),
      lit ? this.#readyClusters(device, path) : Promise.resolve(),
      cascades ? this.#readyClusterCasters(device, path) : Promise.resolve(),
      lit ? this.#readyLitClusters(device, "lit-cluster", path) : Promise.resolve(),
      lit ? this.#readyFin(device, "lit-fin", path) : Promise.resolve(),
      lit ? this.#readyFin(device, "depth-fin", path) : Promise.resolve(),
      cascades ? this.#readyFin(device, "shadow-fin", path) : Promise.resolve(),
      this.#shading === "wire" ? this.#readyWireClusters(device, path) : Promise.resolve(),
    ]);
    let material: MaterialHandle;
    try {
      material = await this.#materialOf(this.#shading, device, path);
    } catch (error: unknown) {
      // Refused for a device a restore replaced, during a loss (whose restore compiles it again),
      // or for a pass let go meanwhile: not a failure of the material (the batch review's C9).
      if (this.#superseded(device) || error instanceof EngineUnavailable) {
        await depth;
        return;
      }
      throw error;
    }
    if (device === this.#device && !this.#disposed && device.material === null) {
      device.material = material;
    } else {
      // Made for a device a restore replaced, a pass let go meanwhile, or a second call: no frame
      // ever drew it.
      this.#releaseOwn(material);
    }
    await depth;
  }

  /**
   * `kind`'s material on `path` for `device`: the session's where it gives its materials (a lit
   * pass's material and depth material, and the wireframe's), else compiled for the pass's own mesh
   * as `terrainMaterialOf` says (R10's lit material into the scene target, its depth material and
   * the wireframe's into the canvas), and R05's spike shading into the scene target (`rgba16float`).
   */
  #materialOf(
    kind:
      | TerrainShading
      | "depth"
      | "depth-cluster"
      | "shadow"
      | "shadow-cluster"
      | "lit-emissive"
      | "lit-interior"
      | "lit-emissive-interior"
      | "lit-cluster"
      | "lit-emissive-cluster"
      | FinKind
      | CloudyKind
      | "wire-cluster"
      | "id-cluster"
      | "id-cluster-primitive"
      | "resolve"
      | "resolve-emissive",
    device: Device,
    path: TerrainLayout["vertexPath"],
    still = false,
  ): Promise<MaterialHandle> {
    if (kind === "spike") {
      return this.#engine.createMaterialAsync(
        terrainMaterialSpec(path),
        ["rgba16float"],
        [device.resources.mesh],
      );
    }
    let made: Promise<MaterialHandle>;
    if (this.#materials !== null) {
      made = this.#materials.material(kind, path, still);
    } else {
      // The device's capabilities at each making: a caster made again after a restore onto
      // another adapter takes that adapter's `depth-clip-control` (decision-r10-t9b-design D1).
      const { spec, targets } = terrainMaterialOf(
        kind,
        path,
        this.#engine.capabilities,
        still,
        this.#decorates,
      );
      made = this.#engine.createMaterialAsync(spec, targets, [device.resources.mesh]);
    }
    return still
      ? made
      : made.then((material) => {
          // Its still form after it, so that it delays no first frame (R10.T16.i).
          void this.#readyStill(kind, device, path, material);
          return material;
        });
  }

  /**
   * Compiles, or takes, the still form of `kind` on `path` (`stillMaterialSpec`), `material`'s, for
   * `device`'s frames that mix no heights ({@link Device.stills}); never rejects. Until it is made,
   * and where it cannot be, those frames draw `material`.
   */
  async #readyStill(
    kind: TerrainMaterialKind,
    device: Device,
    path: TerrainLayout["vertexPath"],
    material: MaterialHandle,
  ): Promise<void> {
    try {
      const still = await this.#materialOf(kind, device, path, true);
      if (device === this.#device && !this.#disposed && !device.stills.has(material)) {
        device.stills.set(material, still);
      } else {
        this.#releaseOwn(still);
      }
    } catch (error: unknown) {
      // A device replaced, a loss or a pass let go meanwhile is no failure (C9); otherwise its
      // frames draw the material, as before the still forms.
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        console.error(`the terrain's still ${kind} material failed:`, error);
      }
    }
  }

  /** Releases a material the pass compiled itself; the session's are the session's to release. */
  #releaseOwn(material: MaterialHandle): void {
    if (this.#materials === null) {
      this.#engine.releaseMaterial(material);
    }
  }

  /** Compiles, or takes, `device`'s depth material for the canvas (R10.T16.c); never rejects. */
  async #readyDepth(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    try {
      const depth = await this.#materialOf("depth", device, path);
      if (device === this.#device && !this.#disposed && device.depthMaterial === null) {
        device.depthMaterial = depth;
      } else {
        this.#releaseOwn(depth);
      }
    } catch (error: unknown) {
      // A device replaced, a loss or a pass let go meanwhile is no failure (C9); otherwise the
      // symbology has no terrain depth over the image, and the terrain itself still draws.
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        console.error("the terrain's depth material for the symbology failed:", error);
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s interior patches' lit material or its emissive form (plan R14,
   * R14.T1.a); never rejects. One that cannot be made is reported, and the interior patches are
   * drawn with the others, by the lit mesh and the material with the survey discard.
   */
  async #readyInterior(
    device: Device,
    kind: "lit-interior" | "lit-emissive-interior",
    path: TerrainLayout["vertexPath"],
  ): Promise<void> {
    try {
      const made = await this.#materialOf(kind, device, path);
      const held =
        kind === "lit-interior" ? device.interiorMaterial : device.emissiveInteriorMaterial;
      if (device !== this.#device || this.#disposed || held !== null) {
        this.#releaseOwn(made);
      } else if (kind === "lit-interior") {
        device.interiorMaterial = made;
      } else {
        device.emissiveInteriorMaterial = made;
      }
    } catch (error: unknown) {
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        console.error(
          "the terrain's interior form failed: its interior patches are drawn with the others",
          error,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s cluster path (plan R14, R14.T1.b and T1.e): the cull's kernel
   * and the interior patches' depth for the overlay; never rejects. Either that cannot be made is
   * reported, and the interior patches cast by the lit mesh and the overlay redraws its draws.
   */
  async #readyClusters(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    // A refusal thrown at the call, as a lost device's, settles as one rejected.
    const [kernel, depth] = await Promise.allSettled([
      (async () => this.#engine.createComputeAsync(this.#cullKernel))(),
      (async () => this.#materialOf("depth-cluster", device, path))(),
    ]);
    const taken =
      kernel.status === "fulfilled" &&
      depth.status === "fulfilled" &&
      device === this.#device &&
      !this.#disposed &&
      device.cullKernel === null &&
      device.clusterDepthMaterial === null;
    if (taken) {
      device.cullKernel = kernel.value;
      device.clusterDepthMaterial = depth.value;
      return;
    }
    // Neither is kept where either was refused: the one made is released.
    if (kernel.status === "fulfilled") {
      this.#engine.releaseCompute(kernel.value);
    }
    if (depth.status === "fulfilled") {
      this.#releaseOwn(depth.value);
    }
    for (const [outcome, name] of [
      [kernel, this.#cullKernel.name],
      [depth, "the cluster depth"],
    ] as const) {
      if (
        outcome.status === "rejected" &&
        !this.#superseded(device) &&
        !(outcome.reason instanceof EngineUnavailable)
      ) {
        this.#clusterRefusal ??= refusalOf(name, outcome.reason);
        console.error(
          "the terrain's cluster path failed: its interior patches cast by the lit mesh",
          outcome.reason,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s interior patches' lit form on the cluster path or its emissive
   * form (plan R14, R14.T2.a), and with the plain form the stable compaction's kernel; never
   * rejects. One that cannot be made is reported and its refusal stated
   * ({@link TerrainPass.clusterRefusal}), and the interior patches draw by the interior mesh.
   */
  async #readyLitClusters(
    device: Device,
    kind: "lit-cluster" | "lit-emissive-cluster",
    path: TerrainLayout["vertexPath"],
  ): Promise<void> {
    const plain = kind === "lit-cluster";
    // A refusal thrown at the call, as a lost device's, settles as one rejected.
    const [material, kernel] = await Promise.allSettled([
      (async () => this.#materialOf(kind, device, path))(),
      (async () => (plain ? this.#engine.createComputeAsync(CLUSTER_COMPACT) : null))(),
    ]);
    const current = device === this.#device && !this.#disposed;
    if (material.status === "fulfilled") {
      const held = plain ? device.litClusterMaterial : device.emissiveLitClusterMaterial;
      if (!current || held !== null) {
        this.#releaseOwn(material.value);
      } else if (plain) {
        device.litClusterMaterial = material.value;
      } else {
        device.emissiveLitClusterMaterial = material.value;
      }
    }
    if (kernel.status === "fulfilled" && kernel.value !== null) {
      if (!current || device.compactKernel !== null) {
        this.#engine.releaseCompute(kernel.value);
      } else {
        device.compactKernel = kernel.value;
      }
    }
    for (const [outcome, name] of [
      [material, `the ${kind} form`],
      [kernel, CLUSTER_COMPACT.name],
    ] as const) {
      if (
        outcome.status === "rejected" &&
        !this.#superseded(device) &&
        !(outcome.reason instanceof EngineUnavailable)
      ) {
        this.#clusterRefusal ??= refusalOf(name, outcome.reason);
        console.error(
          "the terrain's lit cluster path failed: its interior patches drawn by the interior mesh",
          outcome.reason,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s wireframe interior patches' form on the cluster path (plan R14,
   * R14.T4.c), with the cull's and the stable compaction's kernels; never rejects. Where any of
   * the three cannot be made, none is kept, the refusal is stated
   * ({@link TerrainPass.clusterRefusal}), and the wireframe draws every patch by the lit mesh.
   */
  async #readyWireClusters(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    // A refusal thrown at the call, as a lost device's, settles as one rejected.
    const [material, cull, compact] = await Promise.allSettled([
      (async () => this.#materialOf("wire-cluster", device, path))(),
      (async () => this.#engine.createComputeAsync(this.#cullKernel))(),
      (async () => this.#engine.createComputeAsync(CLUSTER_COMPACT))(),
    ]);
    const taken =
      material.status === "fulfilled" &&
      cull.status === "fulfilled" &&
      compact.status === "fulfilled" &&
      device === this.#device &&
      !this.#disposed &&
      device.wireClusterMaterial === null &&
      device.cullKernel === null &&
      device.compactKernel === null;
    if (taken) {
      device.wireClusterMaterial = material.value;
      device.cullKernel = cull.value;
      device.compactKernel = compact.value;
      return;
    }
    if (material.status === "fulfilled") {
      this.#releaseOwn(material.value);
    }
    for (const kernel of [cull, compact]) {
      if (kernel.status === "fulfilled") {
        this.#engine.releaseCompute(kernel.value);
      }
    }
    for (const [outcome, name] of [
      [material, "the wire-cluster form"],
      [cull, this.#cullKernel.name],
      [compact, CLUSTER_COMPACT.name],
    ] as const) {
      if (
        outcome.status === "rejected" &&
        !this.#superseded(device) &&
        !(outcome.reason instanceof EngineUnavailable)
      ) {
        this.#clusterRefusal ??= refusalOf(name, outcome.reason);
        console.error(
          "the wireframe's cluster path failed: its patches drawn by the lit mesh",
          outcome.reason,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s interior patches' caster on the cluster path (plan R14,
   * R14.T1.b); never rejects. One that cannot be made is reported, and they cast by the lit mesh.
   */
  async #readyClusterCasters(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    try {
      const caster = await this.#materialOf("shadow-cluster", device, path);
      if (device === this.#device && !this.#disposed && device.clusterShadowMaterial === null) {
        device.clusterShadowMaterial = caster;
      } else {
        this.#releaseOwn(caster);
      }
    } catch (error: unknown) {
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        this.#clusterRefusal ??= refusalOf("the cluster caster", error);
        console.error(
          "the terrain's cluster casters failed: its interior patches cast by the lit mesh",
          error,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s visibility buffer's forms (plan R14, R14.T2.c and T2.d): its ID
   * raster ({@link TerrainPass}'s `#readyRaster`) and its resolve; never rejects. One that cannot be
   * made is reported and its refusal stated ({@link TerrainPass.clusterRefusal}), and the lit pass
   * draws forward.
   */
  async #readyVisibility(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    const resolve = this.#readyResolve(device, "resolve", path);
    await this.#readyRaster(device, path);
    await resolve;
  }

  /**
   * Compiles, or takes, `device`'s resolve of `kind` (plan R14, R14.T2.d), the plain form or its
   * emissive one; never rejects. One that cannot be made is reported and its refusal stated
   * ({@link TerrainPass.clusterRefusal}), and the lit pass draws forward.
   */
  async #readyResolve(
    device: Device,
    kind: "resolve" | "resolve-emissive",
    path: TerrainLayout["vertexPath"],
  ): Promise<void> {
    const plain = kind === "resolve";
    try {
      const made = await this.#materialOf(kind, device, path);
      const held = plain ? device.resolveMaterial : device.emissiveResolveMaterial;
      if (device === this.#device && !this.#disposed && held === null) {
        if (plain) {
          device.resolveMaterial = made;
        } else {
          device.emissiveResolveMaterial = made;
        }
      } else {
        this.#releaseOwn(made);
      }
    } catch (error: unknown) {
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        this.#clusterRefusal ??= refusalOf(`the ${kind} form`, error);
        console.error("the terrain's resolve failed: its lit pass is drawn forward", error);
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s ID raster (plan R14, R14.T2.c), by `primitive_index` where the
   * device has `primitive-index` and the form is made, else de-indexed (Design note 6's fallback);
   * never rejects.
   */
  async #readyRaster(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    const forms = this.#engine.capabilities.primitiveIndex
      ? ([true, false] as const)
      : ([false] as const);
    for (const primitive of forms) {
      const kind = primitive ? "id-cluster-primitive" : "id-cluster";
      try {
        // One form at a time: the de-indexed one only where the first is refused.
        // oxlint-disable-next-line no-await-in-loop
        const made = await this.#materialOf(kind, device, path);
        if (device === this.#device && !this.#disposed && device.idRaster === null) {
          device.idRaster = { material: made, primitive };
        } else {
          this.#releaseOwn(made);
        }
        return;
      } catch (error: unknown) {
        if (this.#superseded(device) || error instanceof EngineUnavailable) {
          return;
        }
        console.error(
          primitive
            ? "the terrain's primitive_index ID raster failed: it is drawn de-indexed"
            : "the terrain's visibility buffer failed: its lit pass is drawn forward",
          error,
        );
        if (!primitive) {
          this.#clusterRefusal ??= refusalOf(`the ${kind} form`, error);
        }
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s fin form of `kind` (plan R14, R14.T1.g): the edge patches'
   * may-discard clusters' lit form or its emissive form, their depth for the overlay or their
   * caster; never rejects. One that cannot be made is reported and its refusal stated
   * ({@link TerrainPass.clusterRefusal}), and the edge patches draw by the lit mesh.
   */
  async #readyFin(device: Device, kind: FinKind, path: TerrainLayout["vertexPath"]): Promise<void> {
    try {
      const made = await this.#materialOf(kind, device, path);
      if (device === this.#device && !this.#disposed && finMaterialOf(device, kind) === null) {
        setFinMaterial(device, kind, made);
      } else {
        this.#releaseOwn(made);
      }
    } catch (error: unknown) {
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        this.#clusterRefusal ??= refusalOf(`the ${kind} form`, error);
        console.error(
          "the terrain's fin clusters failed: its edge patches are drawn by the lit mesh",
          error,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s caster into the shadow cascades (R10.T9.b), for `depth-only`
   * with the lit mesh; never rejects. One that cannot be made is reported, and the pass draws on
   * without cascades.
   */
  async #readyShadow(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    try {
      const caster = await this.#materialOf("shadow", device, path);
      if (device === this.#device && !this.#disposed && device.shadowMaterial === null) {
        device.shadowMaterial = caster;
      } else {
        this.#releaseOwn(caster);
      }
    } catch (error: unknown) {
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        console.error("the terrain's shadow caster failed: the cascades are not drawn", error);
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s lit material's emissive form (R08.T18.a), once a device; never
   * rejects. One that cannot be made is reported, and the plain form draws on, without the ground's
   * emission.
   */
  async #readyEmissive(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    try {
      const emissive = await this.#materialOf("lit-emissive", device, path);
      if (device === this.#device && !this.#disposed && device.emissiveMaterial === null) {
        device.emissiveMaterial = emissive;
      } else {
        this.#releaseOwn(emissive);
      }
    } catch (error: unknown) {
      if (!this.#superseded(device) && !(error instanceof EngineUnavailable)) {
        console.error(
          "the terrain's emissive form failed: its ground is drawn unlit by itself",
          error,
        );
      }
    }
  }

  /**
   * Compiles, or takes, `device`'s cloudy forms (plan R11, R11.T7.b; `cloudLight.ts`), once a
   * device; never rejects. One that cannot be made is reported, and its frames draw by the plain
   * form it stands for, the lit material's for all four until that one is made.
   */
  async #readyCloudy(device: Device, path: TerrainLayout["vertexPath"]): Promise<void> {
    const made = await Promise.allSettled(
      CLOUDY_FORMS.map(async (form) => this.#materialOf(CLOUDY_KINDS[form], device, path)),
    );
    for (const [index, outcome] of made.entries()) {
      const form = CLOUDY_FORMS[index];
      if (form === undefined) {
        continue;
      }
      if (outcome.status === "fulfilled") {
        if (device === this.#device && !this.#disposed && device.cloudy[form] === null) {
          device.cloudy[form] = outcome.value;
        } else {
          this.#releaseOwn(outcome.value);
        }
      } else if (!this.#superseded(device) && !(outcome.reason instanceof EngineUnavailable)) {
        console.error(
          `the terrain's ${CLOUDY_KINDS[form]} form failed: its ground is drawn without its clouds' light`,
          outcome.reason,
        );
      }
    }
  }

  /** Whether `device`'s materials are wanted no more: a restore replaced it, or the pass went. */
  #superseded(device: Device): boolean {
    return device !== this.#device || this.#disposed;
  }

  /**
   * The body's level table as its field's latest block gives it (`FieldChange.levels`, the pool's
   * `fieldLevels`; R10.T16.b), with its σ by level (`FieldChange.sigmaM`, the pool's
   * `fieldBounds`; R10.T4.b), which the selection bound reads under the statistical rule, and its
   * level charge (`FieldChange.chargeM`; R09.T8.d (b3)), which it reads under the hard rule:
   * selection reads its bounds from the next step on. A table, σ and charge equal to those held,
   * or no table, change nothing; no σ or charge is none.
   */
  setLevels(
    levels: Float64Array | null,
    sigmaM: Float64Array | null = null,
    chargeM: Float64Array | null = null,
  ): void {
    if (
      levels === null ||
      this.#disposed ||
      (sameLevels(this.#planet.levels, levels) &&
        sameLevels(this.#planet.sigmaM, sigmaM) &&
        sameLevels(this.#planet.chargeM, chargeM))
    ) {
      return;
    }
    this.#planet = planetGeometry(this.#planet.figure, levels, sigmaM, this.#planet.rule, chargeM);
    this.#rangesVersion += 1;
  }

  /**
   * Takes one block of the body's field (R10 Design note 16; decision D7): each resident patch
   * R10's rebake rule names (`needsRebake` of its bake's layers) is asked for again, at its last
   * request's priority, while its old bake stays drawn, and `settled` is called once every one of
   * them has landed in its slot, been evicted, or been given up; at once where the rule names none,
   * the pass draws none of the body's patches, or it is faulted or disposed.
   */
  fieldChanged(
    change: Pick<FieldBlockAnswer, "newlySurveyed" | "newlyHeld">,
    settled: () => void,
  ): void {
    const device = this.#device;
    if (this.#disposed || this.#faulted) {
      settled();
      return;
    }
    const keys = new Set<string>();
    for (const [keyString, resident] of device.residents) {
      // The lane asks no more for a key it gave up, so no gate may wait on one (S7).
      if (!device.givenUp.has(keyString) && needsRebake(resident.layers, change)) {
        keys.add(keyString);
        device.rebakes.set(keyString, resident.request);
      }
    }
    if (keys.size === 0) {
      settled();
      return;
    }
    device.gates.push({ keys, settled });
    this.#demandDirty = true;
  }

  /**
   * Halts the pass for good (plan R10, R10.T16.e; decision-r10-t16-leans §8): its session's terrain
   * computation kept failing, so, as when every height worker is lost, it asks for nothing more, its
   * demand withdrawn and every block's cells told, and draws nothing, each view's frame carrying
   * `cause`, its mask withheld ({@link TerrainPass.maskReadyFor}). Nothing for a pass already
   * faulted, whose first cause stands, or disposed.
   */
  halt(cause: TerrainFault): void {
    if (this.#disposed || this.#faulted) {
      return;
    }
    this.#fault(cause);
  }

  /**
   * One step, once a frame, over the views that hand the body over: selection when due (once for
   * them all), the demand and the rebakes to the pool, the draw set and the cache's pins. A view
   * that left since the last step releases its own draw resources, and the others keep theirs.
   *
   * @throws RangeError for more than {@link MAX_SELECTION_VIEWS} views.
   */
  step(input: TerrainStepInput): TerrainStep {
    this.#scatterBodies = input.scatterBodies ?? [];
    this.#sweepHorizonS = input.sweepHorizonS ?? null;
    return this.#step(input.views, input);
  }

  /** {@link TerrainPass.step} over `stepViews`, the spike's default view among them for `frame`. */
  #step(
    stepViews: ReadonlyArray<StepView>,
    input: Pick<TerrainStepInput, "grounded">,
  ): TerrainStep {
    if (stepViews.length > MAX_SELECTION_VIEWS) {
      throw new RangeError(
        `a terrain pass draws at most ${MAX_SELECTION_VIEWS} views, got ${stepViews.length}`,
      );
    }
    if (this.#disposed) {
      // Nothing is asked or drawn of a pass let go.
      return this.#faultedStep();
    }
    this.#leaveViews(stepViews);
    this.#grounded = input.grounded;
    const device = this.#device;
    if (!this.#faulted && device.pool.unavailable === true) {
      this.#fault(TERRAIN_NOT_AVAILABLE);
    }
    if (this.#faulted) {
      return this.#faultedStep();
    }
    const views = stepViews.map((view) => this.#selectionView(view));
    const clock = this.#lookaheadClockMs;
    const nowMs = clock === null ? 0 : clock();
    this.#stepCostMs = 0;
    let reselected = false;
    if (this.#due(views, input)) {
      this.#select(this.#withMargins(views, clock === null ? null : nowMs), input, nowMs);
      reselected = true;
    }
    for (const view of views) {
      this.#stepped.set(view.id, view.camera);
      const state = this.#views.get(view.id);
      if (state !== undefined && state.targetTauPx !== null) {
        const tauPx = slewedTauPx(state.bandTauPx, state.targetTauPx);
        if (tauPx !== state.bandTauPx || reselected) {
          state.bandTauPx = tauPx;
          this.#bandsOf(state, view);
        }
      }
    }
    if (clock !== null) {
      this.#steppedAtMs = nowMs;
      pushLatest(this.#stepCostsMs, this.#stepCostMs, LOOKAHEAD_COST_STEPS);
    }
    const selected = this.#selected;
    if (selected === null) {
      throw new Error("selection did not run");
    }
    if (!reselected && device.morph.swapDue) {
      // A coarsen's fade has reached 1: its patch takes its finer ones' place (R10.T16.i).
      const { selection, demand, resolved } = selected;
      this.#present(
        device,
        demand === selection.demand ? selection : { ...selection, demand },
        resolved,
      );
    }
    const { selection, drawSet } = selected;
    if (reselected || this.#demandDirty) {
      const demand = selected.demand.filter((r) => !device.cache.has(patchKeyString(r.key)));
      // The rebakes ask again for resident patches, which the selection's demand leaves out.
      const asked = [...demand, ...device.rebakes.values()];
      device.asked.clear();
      for (const request of asked) {
        device.asked.set(patchKeyString(request.key), request);
      }
      if (clock !== null) {
        this.#noteAsked(demand, device.asked, nowMs);
      }
      device.pool.reprioritise(asked);
      this.#demandDirty = false;
    }
    return { drawSet, selection, reselected };
  }

  /**
   * View `id`'s draw of the last step (R10.T16.b): its instance records, the drawn patches it sees
   * relative to its own camera at its own morph bands, its contact records and lights, its
   * conditions and debounced annunciation, and the fault where it stands. A view the last step did
   * not take draws nothing.
   *
   * @remarks
   * Where the view's body takes its shadow cascades on the high setting
   * ({@link TerrainFrameInput.takesCascades}; R10.T9.b), it fits them, and where their weight is
   * above 0 and its draw is made it renders their caster passes into the one set before it
   * returns, all four or, where it holds a far cascade from an earlier frame (plan R14, R14.T6.b),
   * those it does not hold: render this view's draw, in the bodies pass that follows, before
   * another view's `drawFor` draws its own cascades into the set.
   *
   * @throws RangeError if more contacts are given than the contact buffer holds.
   */
  drawFor(id: TerrainViewId, input: TerrainViewFrameInput): TerrainViewFrame {
    const selected = this.#selected;
    const state = this.#views.get(id);
    const bit = selected?.views.findIndex((view) => view.id === id) ?? -1;
    if (this.#faulted || this.#disposed || selected === null || state === undefined || bit < 0) {
      if (state !== undefined) {
        // This pass took no cascades of the view this frame (decision-r10-t9b-design D6(d)).
        state.centres = null;
        state.farHolds.cut();
        state.farPlan = null;
      }
      return {
        draws: NO_DRAWS,
        opaqueDraws: 0,
        patches: NO_PATCHES,
        conditions: CLEAR,
        annunciation: null,
        fault: this.#faulted ? this.#cause : null,
        missing: false,
        standingIn: false,
        maskReady: false,
        cascades: null,
        overlayDepth: null,
        visibility: null,
        decorated: false,
      };
    }
    const { selection, drawSet } = selected;
    const view = selected.views[bit];
    const mask = 1 << bit;
    const missing = (drawSet.missingViews & mask) !== 0;
    const standingIn = (drawSet.standingInViews & mask) !== 0;
    const set = this.#cascadesFor(state, input);
    // The rocks laid out before the casters, which cull them with the cascades they render.
    const rockPlan = this.#rockPlan(input, mask);
    this.#scattered = false;
    this.#decoratedNear = false;
    const {
      draws,
      patches,
      count,
      refused,
      cast,
      overlayDepth,
      overlayPass,
      visibility,
      opaqueDraws,
      lit,
      still,
    } = this.#writeOrNone(state, mask, selected.nearContacts, input, set, rockPlan);
    this.#lastStill = still;
    const rocks = this.#rockFrame(state, rockPlan, visibility !== null);
    const drawn =
      rocks.draws.length === 0 || visibility !== null ? draws : [...draws, ...rocks.draws];
    // By IDs, the rocks' own raster and resolve in a range after the terrain's (plan R14, R14.T5.e),
    // or forward over the resolve until their forms are made.
    let byIds = visibility;
    if (visibility !== null && rocks.byIds !== null) {
      byIds = { ...visibility, meshes: rocks.byIds };
    } else if (visibility !== null && rocks.draws.length > 0) {
      byIds = { ...visibility, forward: [...visibility.forward, ...rocks.draws] };
    }
    const conditions: TerrainConditions = {
      streaming: missing || standingIn,
      // A view of weight w is limited where its τ′ is above τ (decision-r10-t16-contracts §3); the
      // low setting is coarser than the high one wherever terrain is drawn (Design note 26), but
      // for the wireframe's, whose τ and depth are the same on both settings (R10.T11).
      detailLimited:
        (selection.limited && selection.limitExcess > (view?.weight ?? 1)) ||
        // Where the strides are on, a stride the cull drew past τ′ (plan R14, R14.T3.e).
        (this.#overCounting() && this.#overCount(state) > 0) ||
        (this.#setting === "low" &&
          TERRAIN_SHADING_TRAITS[this.#shading].coarserOnLow &&
          count > 0) ||
        // A finest patch in view whose rocks the low setting leaves out (plan R11, R11.T4.b).
        rocks.limited,
    };
    const annunciation = state.debounce.update(conditions, input.nowMs);
    if (cast.passes.length === 0 && !cast.reused.includes(true)) {
      // A frame that renders no cascades, and reuses none, is a cut of the far cascades' holds
      // (plan R14, R14.T6.b).
      state.farHolds.cut();
    }
    state.lastPatches = patches;
    state.lastCasters = set === null ? null : cast;
    state.lastOverlayPass = overlayPass;
    state.lastLit = lit;
    return {
      draws: drawn,
      opaqueDraws,
      patches,
      conditions,
      annunciation,
      fault: null,
      missing,
      standingIn,
      // A draw a loss refused at its making withholds the mask, whatever it would have drawn.
      maskReady:
        !missing && !refused && (draws.length > 0 || count === 0) && !this.#seesCodeZeroOpen(mask),
      cascades: set === null ? null : { set, received: state.farPlan?.received ?? set, ...cast },
      overlayDepth,
      visibility: byIds,
      // What was drawn: the pebbles, or the decorated forms over a patch within their reach
      // (R11.T2.b; a lean, 2026-11-26: the lattice is decoration, a set drawn or not).
      decorated: this.#drewDecoration(),
      ...(rocks.counts === null
        ? {}
        : { rocks: { ...rocks.counts, sweepHorizonS: this.#sweepHorizonS } }),
    };
  }

  /**
   * A view's authoritative rocks this frame before their cull, of view bit `mask` (plan R11,
   * R11.T4.b; plan R14, R14.T5.c and T6.c): the rock meshes of the finest patches its draw set draws
   * whole, each by its rule (`rockSelection.ts`'s `rockRule`, the region what the last step's
   * grounded and descending bodies could touch, `couldTouch`), and what their cull takes: the
   * camera's frustum and the body's horizon at the setting's mesh tolerance, a region's at 0; and
   * whether the low setting limits its detail for rocks it leaves out. `null` where the pass takes
   * no rocks or the cluster path or its pool is off; no patches where none is drawn or the rocks'
   * material or kernel is not made.
   */
  #rockPlan(input: TerrainViewFrameInput, mask: number): RockPlan | null {
    const device = this.#device;
    const geometry = this.#geometry;
    const source = this.#rockSource;
    const drawSet = this.#selected?.drawSet;
    if (
      source === null ||
      drawSet === undefined ||
      !geometry.clusterPath ||
      geometry.pageBytes <= 0
    ) {
      return null;
    }
    const rocks = (device.rocks ??= this.#makeRocks(device, source));
    // What the last step's bodies could touch, each footprint widened by the rocks' reach, whose
    // patches the rocks' pool holds first.
    const pooled = this.#rockRegion();
    rocks.meshes.sync(this.#rocks, pooled);
    const region = pooled.discs;
    const { view } = input;
    const cameraBodyFixedM = rotateToBodyFixed(view.rotation, view.cameraM);
    const { patches, inView, regionRefused } = rocksToDraw(
      drawSet,
      mask,
      this.#planet.finestLevel,
      rocks.meshes,
      region,
      this.#setting,
    );
    const pxPerRad = view.viewport.widthPx / (2 * Math.tan(view.fovXRad / 2));
    // On the low setting, where a rock left out would subtend a pixel; on either, where the pool
    // refused a region patch's mesh, whose rocks the body could touch.
    const limited =
      regionRefused ||
      rocksLimitDetail(inView, region, this.#setting, cameraBodyFixedM, pxPerRad, ROCK_DETAIL_PX);
    const { kernel } = rocks;
    if (patches.length === 0 || rocks.material === null || kernel === null) {
      return { rocks, limited, draw: null, culled: false };
    }
    const cull = this.#litCullPass(input, false, 0);
    return {
      rocks,
      limited,
      draw: {
        patches,
        cameraBodyFixedM,
        edgeWeight: this.#shading === "lit" ? Math.min(Math.max(input.edgeWeight ?? 0, 0), 1) : 0,
        cull: {
          meshes: rocks.meshes,
          rotationRows: view.rotation.rows,
          planes: cull.planes,
          horizon: cull.horizon,
          toleranceRad: wireframeToleranceRad(
            geometry.meshTolerancePx.camera,
            view.fovXRad,
            view.viewport,
          ),
          viewAxis: viewAxisOf(view.orientation),
          kernel,
        },
      },
      culled: false,
    };
  }

  /**
   * The rocks' could-touch region (plan R11, R11.T4.b; Design note 7): the last step's grounded and
   * descending bodies' contacts, each widened by the rocks' reach (`couldTouch`), and each resident
   * patch's bounding sphere from the patch cache, as the draw's rule reads them; the same object
   * through a step on one device.
   */
  #rockRegion(): RockPoolRegion {
    const { cache } = this.#device;
    const held = this.#rockRegionOf;
    if (held?.grounded === this.#grounded && held.cache === cache) {
      return held.region;
    }
    const region: RockPoolRegion = {
      discs: this.#grounded.map((contact) =>
        couldTouch({ groundPointM: contact.positionM, radiusM: contact.radiusM }),
      ),
      sphereOf: (keyString) => {
        const patch = cache.get(keyString);
        return patch === undefined
          ? undefined
          : { centreM: patch.originM, radiusM: patch.boundingRadiusM };
      },
    };
    this.#rockRegionOf = { grounded: this.#grounded, cache, region };
    return region;
  }

  /** View `state`'s rock draw on the device, made at its first need. */
  #rockViewOf(state: ViewState): RockView {
    const device = this.#device;
    let rockView = device.rockViews.get(state.id);
    if (rockView === undefined) {
      rockView = new RockView(this.#engine, `terrain ${String(state.id)}`);
      device.rockViews.set(state.id, rockView);
    }
    return rockView;
  }

  /**
   * View `state`'s authoritative rocks this frame, as `plan` lays them out (plan R11, R11.T4.b;
   * plan R14, R14.T5.c and T6.c): culled, where the frame's caster passes did not cull them with
   * their cascades, and drawn by the view's lit or wireframe cluster base with the rocks' material;
   * none where the plan draws none or the frame has no cluster base. Where the frame's terrain
   * draws by the visibility buffer (`byIds`), by their own ID raster and resolve once their forms
   * are made (plan R14, R14.T5.e), forward until then. With the measurement switch on, the cull's
   * counts are sampled ({@link TerrainPass.rockClusterStats}).
   */
  #rockFrame(state: ViewState, plan: RockPlan | null, byIds: boolean): RockFrame {
    if (plan === null) {
      return NO_ROCKS;
    }
    const { rocks, limited, draw } = plan;
    const base = state.clusters?.litBase ?? null;
    const material = rocks.material;
    if (draw === null || base === null || material === null) {
      return { draws: NO_DRAWS, byIds: null, limited, counts: null };
    }
    const device = this.#device;
    let rockBase = rocks.bases.get(base);
    if (rockBase?.material !== material) {
      rockBase =
        rocks.bedrock === null
          ? { ...base, material }
          : { ...base, material, uniforms: { ...base.uniforms, ...rocks.bedrock } };
      rocks.bases.set(base, rockBase);
    }
    if (rocks.bedrock !== null) {
      const sets = this.#detailSets;
      packRockBedrock(rocks.bedrock, this.#decoration?.materials.keys ?? [], (classCode, entry) =>
        sets === null ? null : sets.layerOf(classCode, entry),
      );
    }
    const ids = byIds ? this.#rockIdsInput(device, rocks, state, rockBase) : null;
    const rockView = this.#rockViewOf(state);
    if (!plan.culled) {
      const pack = rockView.pack({
        patches: draw.patches,
        meshes: rocks.meshes,
        cameraBodyFixedM: draw.cameraBodyFixedM,
        rotationRows: draw.cull.rotationRows,
        edgeWeight: draw.edgeWeight,
      });
      if (pack !== null) {
        rockView.cull(pack, draw.cull);
      }
    }
    const draws = rockView.draws({ mesh: rocks.mesh, base: rockBase, ids });
    if (this.#measuring && rockView.passes > 0) {
      let stats = device.rockStats.get(state.id);
      if (stats === undefined) {
        // Under the terrain's counters' prefix, whose budget row it takes (`PASS_ROW_PREFIXES`).
        stats = new ClusterStats(this.#engine, `terrain clusters (${state.id}) rocks`);
        device.rockStats.set(state.id, stats);
      }
      rockView.sample(stats);
    }
    return { draws: draws.forward, byIds: draws.byIds, limited, counts: rockView.counts };
  }

  /**
   * The rocks' draws by the visibility buffer over the lit cluster base `base` (plan R14,
   * R14.T5.e), the same object while the base and the view's resolve frame are; `null` until the
   * forms are made, which the first call asks for.
   */
  #rockIdsInput(
    device: Device,
    rocks: DeviceRocks,
    state: ViewState,
    base: BucketDrawBase,
  ): RockIdsInput | null {
    if (!rocks.idsAsked) {
      rocks.idsAsked = true;
      // Its specs are composed inside, and one that cannot be composed rejects.
      void this.#readyRockIds(device, rocks).catch((error: unknown) => {
        console.error("the terrain's rocks by the visibility buffer could not be made", error);
      });
    }
    const forms = rocks.ids;
    const screen = device.resources.screenMesh;
    const frame = device.resources.resolveFrame(state.id);
    if (forms === null || screen === null || frame === null) {
      return null;
    }
    const held = rocks.idInputs.get(base);
    if (held?.frame === frame) {
      return held.input;
    }
    const input: RockIdsInput = {
      idBase: { ...base, material: forms.raster },
      resolve: {
        ...base,
        mesh: screen,
        material: forms.resolve,
        textures: { ...base.textures, [RESOLVE_FRAME_TEXTURE]: frame },
      },
      subpixelBits: this.#engine.capabilities.subpixelBits,
    };
    rocks.idInputs.set(base, { frame, input });
    return input;
  }

  /**
   * Compiles the rocks' ID raster into `r32uint` and their resolve into the scene target (plan
   * R14, R14.T5.e). A form the device refuses is reported, and the rocks draw forward over the
   * terrain's resolve; it rejects only where a spec cannot be composed (a bug).
   */
  async #readyRockIds(device: Device, rocks: DeviceRocks): Promise<void> {
    const screen = device.resources.screenMesh;
    const meshes = screen === null ? [rocks.mesh] : [rocks.mesh, screen];
    const [raster, resolve] = await Promise.allSettled([
      this.#engine.createMaterialAsync(rockIdMaterialSpec(), ["r32uint"], [rocks.mesh]),
      this.#engine.createMaterialAsync(
        rockResolveMaterialSpec(rocks.bedrock !== null),
        ["rgba16float"],
        meshes,
      ),
    ]);
    const current = device === this.#device && !this.#disposed && device.rocks === rocks;
    if (current && raster.status === "fulfilled" && resolve.status === "fulfilled") {
      rocks.ids = { raster: raster.value, resolve: resolve.value };
      return;
    }
    for (const outcome of [raster, resolve]) {
      if (outcome.status === "fulfilled") {
        this.#releaseOwn(outcome.value);
      } else if (!this.#superseded(device) && !(outcome.reason instanceof EngineUnavailable)) {
        console.error(
          "the terrain's rocks by the visibility buffer could not be made: they draw forward",
          outcome.reason,
        );
      }
    }
  }

  /** `device`'s rocks, their material and kernel asked for (see {@link DeviceRocks}). */
  #makeRocks(device: Device, source: RockSource): DeviceRocks {
    const rocks: DeviceRocks = {
      meshes: new RockMeshes(this.#engine, source.createBuilder(), this.#geometry.pageBytes),
      mesh: this.#engine.createMesh(ROCK_CLUSTER_MESH.mesh),
      material: null,
      kernel: null,
      bases: new WeakMap(),
      ids: null,
      idsAsked: false,
      idInputs: new WeakMap(),
      caster: null,
      casterBases: new WeakMap(),
      // The high forms where the pass's lit forms draw decoration (R11 Design note 21).
      bedrock: this.#shading === "lit" && this.#decorates ? rockBedrockUniformArrays() : null,
    };
    // Its specs are composed inside, and one that cannot be composed rejects.
    void this.#readyRocks(device, rocks).catch((error: unknown) => {
      console.error("the terrain's rocks could not be made: none is drawn", error);
    });
    return rocks;
  }

  /**
   * Compiles `rocks`' material, the lit pass's into the scene target or the wireframe's into the
   * canvas, and the plain cluster cull's kernel; and where the pass is lit and draws cascades, the
   * rocks' caster into their `depth-only` layers (plan R14, R14.T6.c). One the device refuses is
   * reported, and no rock is drawn, or, the caster refused, none cast; it rejects only where a
   * spec cannot be composed (a bug).
   */
  async #readyRocks(device: Device, rocks: DeviceRocks): Promise<void> {
    const lit = this.#shading === "lit";
    const casts = lit && this.#shadows?.cascades === true;
    const [material, kernel, caster] = await Promise.allSettled([
      this.#engine.createMaterialAsync(
        lit ? rockLitMaterialSpec(rocks.bedrock !== null) : rockWireMaterialSpec(),
        [lit ? "rgba16float" : "canvas"],
        [rocks.mesh],
      ),
      this.#engine.createComputeAsync(CLUSTER_CULL_KERNEL),
      casts
        ? this.#engine.createMaterialAsync(
            rockCasterMaterialSpec(this.#engine.capabilities.depthClipControl),
            ["depth-only"],
            [rocks.mesh],
          )
        : Promise.resolve(null),
    ]);
    const current = device === this.#device && !this.#disposed && device.rocks === rocks;
    if (caster.status === "fulfilled" && caster.value !== null) {
      if (current) {
        rocks.caster = caster.value;
      } else {
        this.#releaseOwn(caster.value);
      }
    }
    if (material.status === "fulfilled") {
      if (current) {
        rocks.material = material.value;
      } else {
        this.#releaseOwn(material.value);
      }
    }
    if (kernel.status === "fulfilled") {
      if (current) {
        rocks.kernel = kernel.value;
      } else {
        this.#engine.releaseCompute(kernel.value);
      }
    }
    for (const outcome of [material, kernel, caster]) {
      if (
        outcome.status === "rejected" &&
        !this.#superseded(device) &&
        !(outcome.reason instanceof EngineUnavailable)
      ) {
        console.error(
          outcome === caster
            ? "the terrain's rocks' casters could not be made: none casts"
            : "the terrain's rocks could not be made: none is drawn",
          outcome.reason,
        );
      }
    }
  }

  /**
   * View `state`'s cascades this frame (plan R10, R10.T9.b; decision-r10-t9b-design D6), fitted
   * where its pass is lit, its setting draws cascades, its body takes them this frame and a star
   * lights it; `null` otherwise, and for a frame whose inputs cannot be fitted. The fit's snapped
   * centres are kept for the next frame's, and those of a frame with no fit are dropped.
   *
   * @remarks
   * The inputs, as the pass forms them: the camera's body-fixed place and orientation (as
   * selection takes them), the view's field and aspect; h, the camera's height above the datum
   * less the resident bakes' ground at its nadir (or less 0 where none is held, the reference
   * surface's datum: `heldGroundUnder`), and ν, the datum's normal there; the top edge of star 0's
   * disc, the lit rows' brightest, its body-fixed direction raised by its angular radius ρ towards
   * ν ({@link discTopDirection}; decision-r10-t9b-penumbra), so that the cascades' shadow begins
   * where the horizon map's share m reaches 0 and min(m, c′) is m across the penumbra; R, the
   * figure's mean radius; Δh, the body's realised relief, 0 where it is not finite; the horizon
   * texel from the view's morph bands ({@link cascadeHorizonTexelM}); and the device's
   * `depth-clip-control`. A frame at w = 0 still fits, so that its centres carry. The receiver's
   * N·L, its normal offset and the shading take star 0's own direction from the lights' rows, not
   * the fit's.
   *
   * A frame whose inputs cannot be fitted (a viewport of no area or not finite, a star of zero or
   * non-finite direction or angular radius, or any input `fitCascades` refuses) takes no cascades,
   * as a frame of no star does, rather than throwing out of {@link TerrainPass.drawFor}.
   */
  #cascadesFor(state: ViewState, input: TerrainViewFrameInput): CascadeSet | null {
    const previous = state.centres;
    state.centres = null;
    state.farPlan = null;
    const star = input.lighting?.lights[0];
    if (
      this.#shading !== "lit" ||
      this.#shadows?.cascades !== true ||
      input.takesCascades !== true ||
      star === undefined
    ) {
      return null;
    }
    const { rotation, cameraM, orientation, fovXRad, viewport } = input.view;
    const aspect = viewport.widthPx / viewport.heightPx;
    const sunLength = norm(star.direction);
    const rhoRad = Math.asin(Math.min(1, star.radius / star.distance));
    if (
      !(viewport.widthPx > 0 && viewport.heightPx > 0 && aspect > 0 && Number.isFinite(aspect)) ||
      !(sunLength > 0 && Number.isFinite(sunLength)) ||
      !(rhoRad >= 0)
    ) {
      return null;
    }
    const relief = this.#reliefM();
    const camera = rotateToBodyFixed(rotation, cameraM);
    const planet = this.#planet;
    const geometry = this.#geometry;
    let fit: CascadeInput;
    let set: CascadeSet;
    try {
      const under = heldGroundUnder(planet.figure, this.#heights)(camera);
      fit = {
        cameraBodyFixedM: camera,
        orientationBodyFixed: multiply(conjugate(quaternionFromRows(rotation.rows)), orientation),
        rotation,
        fovXRad,
        aspect,
        heightAboveGroundM: under.heightM,
        sunDirectionBodyFixed: discTopDirection(star.direction, under.normal, rhoRad),
        datumNormalBodyFixed: under.normal,
        bodyRadiusM: meanRadiusM(planet.figure),
        reliefRangeM: relief !== null && Number.isFinite(relief) ? Math.max(0, relief) : 0,
        horizonTexelM: cascadeHorizonTexelM(planet, state.morph, under.heightM),
        depthClipControl: this.#engine.capabilities.depthClipControl,
        ...(previous === null ? {} : { previousCentresBodyFixedM: previous }),
        // Unread by the way back, as every lever (plan R14, R14.T6.b).
        farCascadeRate: geometry.clusterPath ? geometry.farCascadeRate : 1,
      };
      set = fitCascades(fit);
    } catch (error: unknown) {
      // The fit refuses what it cannot fit, a camera not finite, say: no cascades this frame.
      if (error instanceof RangeError) {
        return null;
      }
      throw error;
    }
    const [c0, c1, c2, c3] = set.cascades;
    state.centres = [
      c0.centreBodyFixedM,
      c1.centreBodyFixedM,
      c2.centreBodyFixedM,
      c3.centreBodyFixedM,
    ];
    const shadows = this.#shadows;
    const owner = state.farHolds;
    // The other casters may be held where each gives a revision (plan R14, R14.T6.c); a provider
    // added or removed, or a revision changed, cuts the holds, which would keep their old casts.
    const revisions = shadows.casters.revisions();
    const others = [shadows.casters.version, revisions === null ? 0 : 1, ...(revisions ?? [])];
    const before = state.otherCasters;
    if (
      before !== null &&
      (others.length !== before.length || others.some((value, n) => value !== before[n]))
    ) {
      owner.cut();
    }
    state.otherCasters = others;
    state.farPlan = owner.plan({
      input: fit,
      set,
      sunAngularRadiusRad: rhoRad,
      depthCull: geometry.casterDepthCull,
      holdable: revisions !== null,
      kept: (index) => shadows.holds(owner, index),
    });
    return set;
  }

  /**
   * Whether view `id`'s frustum has streamed to the level its pixels warrant at the last step (plan
   * R11, R11.T10.e; Design note 17's streaming wait): no fault, the view taken by that step, nothing
   * it sees missing or stood in for by a coarser patch (its `TERRAIN: STREAMING` held off), every
   * block's rebakes landed ({@link TerrainPass.settled}), no drafted bake's refinement still asked
   * ({@link TerrainPass.refining}) and its morph bands at their τ′ ({@link TerrainPass.bandsAtTarget}).
   * A view whose patch budget binds may stand streamed at a coarser τ′, which its `DETAIL LIMITED`
   * says.
   */
  streamedFor(id: TerrainViewId): boolean {
    const selected = this.#selected;
    if (this.#faulted || this.#disposed || selected === null || !this.#views.has(id)) {
      return false;
    }
    const bit = selected.views.findIndex((view) => view.id === id);
    if (bit < 0) {
      return false;
    }
    const mask = 1 << bit;
    const { drawSet } = selected;
    return (
      (drawSet.missingViews & mask) === 0 &&
      (drawSet.standingInViews & mask) === 0 &&
      this.settled &&
      this.refining === 0 &&
      this.bandsAtTarget(id) &&
      this.#rocksBuiltFor(drawSet, mask)
    );
  }

  /**
   * Whether no rock mesh of a finest patch that view bit `mask` sees whole is still being built
   * (plan R11, R11.T4.b): each held, refused or failed, so that a still's samples, which wait for
   * {@link TerrainPass.streamedFor}, draw the same rocks (plan R11, R11.T10.e, its terrain frozen
   * at the request). It brings the meshes to the resident layers first, as a frame does; it holds
   * where the pass draws no rocks, and fails where a layer in view has rocks but no frame has made
   * the device's rocks yet.
   */
  #rocksBuiltFor(drawSet: DrawSet, mask: number): boolean {
    const geometry = this.#geometry;
    if (this.#rockSource === null || !geometry.clusterPath || geometry.pageBytes <= 0) {
      return true;
    }
    const meshes = this.#device.rocks?.meshes ?? null;
    meshes?.sync(this.#rocks, this.#rockRegion());
    for (let n = 0; n < drawSet.count; n += 1) {
      const drawn = drawSet.patches[n];
      if (
        drawn === undefined ||
        ((drawSet.views[n] ?? 0) & mask) === 0 ||
        drawn.patch.key.level !== this.#planet.finestLevel ||
        drawn.within !== null
      ) {
        continue;
      }
      const resident = this.#rocks.get(drawn.keyString);
      if (resident === undefined || resident.layer.count === 0) {
        continue;
      }
      if (meshes === null || meshes.isBuilding(drawn.keyString)) {
        return false;
      }
    }
    return true;
  }

  /**
   * Whether view `id` sees a drawn patch at the last step: no fault, the view taken by that step,
   * and some patch of the draw set in its view. Where it holds, the view's draw draws the terrain
   * once its material is made; where it does not, the view sees no surveyed ground the pass draws
   * (past the survey, or every patch it sees still missing). The views check's terrain run reads it
   * (R10.T16.d), so that a view past the survey's edge is not taken for one whose terrain failed.
   */
  seesPatch(id: TerrainViewId): boolean {
    const selected = this.#selected;
    if (this.#faulted || this.#disposed || selected === null || !this.#views.has(id)) {
      return false;
    }
    const bit = selected.views.findIndex((view) => view.id === id);
    if (bit < 0) {
      return false;
    }
    const mask = 1 << bit;
    const { drawSet } = selected;
    for (let n = 0; n < drawSet.count; n += 1) {
      if (((drawSet.views[n] ?? 0) & mask) !== 0) {
        return true;
      }
    }
    return false;
  }

  /**
   * Whether the last selection draws view `id`'s seen ground at the field's cells or finer, its
   * patches alone judged (the hand-over's `drawsCells` at `cellLevel` on the view's bit): the
   * reliefs by which the view hands the body over under `HANDOVER_AT_CELLS`. `false` for a view the
   * last step did not take, and once the pass is faulted or disposed.
   */
  drawsCellsFor(id: TerrainViewId, cellLevel: number): boolean {
    const selected = this.#selected;
    if (this.#faulted || this.#disposed || selected === null) {
      return false;
    }
    const bit = selected.views.findIndex((view) => view.id === id);
    return bit >= 0 && drawsCells(selected.drawSet, cellLevel, 1 << bit);
  }

  /**
   * Whether view `id`'s frame may give the body's coverage mask (decision D7), as the last step
   * leaves it, before the view's draw: no fault, the view taken by that step, nothing it sees
   * missing, no drawn patch it sees of survey cell code 0 whose bake holds a vertex outside the
   * survey (decision-r10-t16-review §2: its vertices cannot hold its cells), and its draw ready to
   * be made wherever it sees a patch (the material compiled, and a lit pass's phase table and
   * tables of no air made). {@link TerrainPass.drawFor}'s `maskReady` is this, but for a draw
   * refused at its making (a device lost meanwhile); a view's frame reads this one before its plan,
   * which takes the mask (R10.T16.c).
   */
  maskReadyFor(id: TerrainViewId): boolean {
    const selected = this.#selected;
    if (this.#faulted || this.#disposed || selected === null || !this.#views.has(id)) {
      return false;
    }
    const bit = selected.views.findIndex((view) => view.id === id);
    if (bit < 0) {
      return false;
    }
    const mask = 1 << bit;
    const { drawSet } = selected;
    if ((drawSet.missingViews & mask) !== 0 || this.#seesCodeZeroOpen(mask)) {
      return false;
    }
    let sees = false;
    for (let n = 0; n < drawSet.count && !sees; n += 1) {
      sees = ((drawSet.views[n] ?? 0) & mask) !== 0;
    }
    const device = this.#device;
    return (
      !sees ||
      (device.material !== null &&
        (this.#shading !== "lit" ||
          (device.resources.phaseTable !== null && device.airless !== null)))
    );
  }

  /**
   * Whether the views of `mask` see a drawn patch, selected or standing in, of survey cell code 0
   * whose last bake holds a vertex outside the survey (decision-r10-t16-review §2): one is drawn as
   * the stream's first bake and first stand-in at whatever range the camera holds, and where its
   * cells lie between its vertices neither surface would draw them, so the mask is withheld while
   * it is drawn; it raises no `TERRAIN: STREAMING` of its own.
   */
  #seesCodeZeroOpen(mask: number): boolean {
    const drawSet = this.#selected?.drawSet;
    if (drawSet === undefined) {
      return false;
    }
    const { residents } = this.#device;
    for (let n = 0; n < drawSet.count; n += 1) {
      const drawn = drawSet.patches[n];
      if (
        drawn !== undefined &&
        ((drawSet.views[n] ?? 0) & mask) !== 0 &&
        residents.get(drawn.keyString)?.codeZeroOpen === true
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Runs one frame of the descent spike's single view, {@link DEFAULT_TERRAIN_VIEW}: a step at the
   * terrain's τ and weight 1, then its draw, as R05 built it.
   *
   * @throws RangeError if more contacts are given than the contact buffer holds.
   */
  frame(input: TerrainFrameInput): TerrainFrame {
    const { drawSet, selection, reselected } = this.#step(
      [{ id: DEFAULT_TERRAIN_VIEW, view: input.view, tauPx: this.#terrain.tauPx, weight: 1 }],
      input,
    );
    const { draws, conditions, annunciation } = this.drawFor(DEFAULT_TERRAIN_VIEW, input);
    return { draws, drawSet, selection, reselected, conditions, annunciation };
  }

  /**
   * Releases view `id`'s own draw resources, as a view that no longer hands the body over; only a
   * step that leaves the view out does it, so that a view taken again always takes a selection,
   * and with it its morph bands (the batch review's C9).
   */
  #forgetView(id: TerrainViewId): void {
    this.#device.rockViews.get(id)?.dispose();
    this.#device.rockViews.delete(id);
    this.#device.rockStats.get(id)?.dispose();
    this.#device.rockStats.delete(id);
    this.#stepped.delete(id);
    this.#nearestGround.delete(id);
    this.#margins.delete(id);
    this.#views.get(id)?.clusters?.stats?.dispose();
    this.#views.get(id)?.clusters?.over?.dispose();
    if (this.#views.delete(id)) {
      this.#device.resources.releaseView(id);
    }
  }

  /**
   * Stops the pool and following restores, tells every block still waiting for its rebakes, and
   * releases every handle the pass made on the current device: its resources and every view's, its
   * mesh, the materials it compiled itself (not the session's, R10.T14.d), its tables of no air
   * (decision-r10-t16-contracts §1) and its own shadow cascades (not the session's, R10.T9.b). A
   * caller never disposes of a pass a frame not yet submitted draws.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    const device = this.#device;
    try {
      this.#settleAll(device);
    } finally {
      // Whatever a block's listener threw, the lane ends and every handle goes (S3, S4).
      this.#offRestored();
      device.offBaked();
      device.offFailed();
      device.pool.terminate();
      for (const state of this.#views.values()) {
        state.clusters?.stats?.dispose();
        state.clusters?.over?.dispose();
      }
      this.#views.clear();
      this.#stepped.clear();
      this.#nearestGround.clear();
      this.#margins.clear();
      this.#heights.clear();
      this.#rocks.clear();
      this.#detailSets?.dispose();
      this.#detailSets = null;
      this.#scatter?.dispose();
      this.#scatter = null;
      try {
        device.resources.dispose();
      } finally {
        try {
          this.#releaseDevice(device);
        } finally {
          if (this.#ownShadows) {
            this.#shadows?.dispose();
          }
        }
      }
    }
  }

  /** The materials the pass compiled itself and the tables of no air of `device`. */
  #releaseDevice(device: Device): void {
    for (const still of device.stills.values()) {
      this.#releaseOwn(still);
    }
    device.stills.clear();
    if (device.material !== null) {
      this.#releaseOwn(device.material);
      device.material = null;
    }
    if (device.depthMaterial !== null) {
      this.#releaseOwn(device.depthMaterial);
      device.depthMaterial = null;
    }
    if (device.shadowMaterial !== null) {
      this.#releaseOwn(device.shadowMaterial);
      device.shadowMaterial = null;
    }
    if (device.emissiveMaterial !== null) {
      this.#releaseOwn(device.emissiveMaterial);
      device.emissiveMaterial = null;
    }
    if (device.interiorMaterial !== null) {
      this.#releaseOwn(device.interiorMaterial);
      device.interiorMaterial = null;
    }
    if (device.emissiveInteriorMaterial !== null) {
      this.#releaseOwn(device.emissiveInteriorMaterial);
      device.emissiveInteriorMaterial = null;
    }
    if (device.clusterShadowMaterial !== null) {
      this.#releaseOwn(device.clusterShadowMaterial);
      device.clusterShadowMaterial = null;
    }
    if (device.clusterDepthMaterial !== null) {
      this.#releaseOwn(device.clusterDepthMaterial);
      device.clusterDepthMaterial = null;
    }
    if (device.cullKernel !== null) {
      this.#engine.releaseCompute(device.cullKernel);
      device.cullKernel = null;
    }
    if (device.litClusterMaterial !== null) {
      this.#releaseOwn(device.litClusterMaterial);
      device.litClusterMaterial = null;
    }
    if (device.emissiveLitClusterMaterial !== null) {
      this.#releaseOwn(device.emissiveLitClusterMaterial);
      device.emissiveLitClusterMaterial = null;
    }
    if (device.compactKernel !== null) {
      this.#engine.releaseCompute(device.compactKernel);
      device.compactKernel = null;
    }
    if (device.wireClusterMaterial !== null) {
      this.#releaseOwn(device.wireClusterMaterial);
      device.wireClusterMaterial = null;
    }
    if (device.idRaster !== null) {
      this.#releaseOwn(device.idRaster.material);
      device.idRaster = null;
    }
    for (const held of [device.resolveMaterial, device.emissiveResolveMaterial]) {
      if (held !== null) {
        this.#releaseOwn(held);
      }
    }
    device.resolveMaterial = null;
    device.emissiveResolveMaterial = null;
    for (const form of CLOUDY_FORMS) {
      const held = device.cloudy[form];
      if (held !== null) {
        this.#releaseOwn(held);
        device.cloudy[form] = null;
      }
    }
    for (const kind of FIN_KINDS) {
      const held = finMaterialOf(device, kind);
      if (held !== null) {
        this.#releaseOwn(held);
        setFinMaterial(device, kind, null);
      }
    }
    if (device.airless !== null) {
      this.#engine.releaseTexture(device.airless.body);
    }
    for (const view of device.rockViews.values()) {
      view.dispose();
    }
    device.rockViews.clear();
    for (const stats of device.rockStats.values()) {
      stats.dispose();
    }
    device.rockStats.clear();
    const rocks = device.rocks;
    if (rocks !== null) {
      rocks.meshes.dispose();
      this.#engine.releaseMesh(rocks.mesh);
      if (rocks.material !== null) {
        this.#releaseOwn(rocks.material);
      }
      if (rocks.caster !== null) {
        this.#releaseOwn(rocks.caster);
      }
      if (rocks.kernel !== null) {
        this.#engine.releaseCompute(rocks.kernel);
      }
      if (rocks.ids !== null) {
        this.#releaseOwn(rocks.ids.raster);
        this.#releaseOwn(rocks.ids.resolve);
      }
      device.rocks = null;
    }
  }

  #makeDevice(resources?: TerrainResources): Device {
    const made =
      resources ??
      new TerrainResources(
        this.#engine,
        this.#terrain,
        this.#planet.figure,
        this.#shading,
        // A lit pass's interior patches cast and give the overlay its depth on the cluster path, and
        // the wireframe's draw on it (plan R14, R14.T4.c).
        this.#shading === "lit" || this.#shading === "wire",
        // The phase table's rows in a buffer too, which its decorated cloudy forms read (R11.T2.b).
        this.#decorates,
      );
    made.setClassEdges(this.#geometry.classEdges);
    const { layout } = made;
    const cache = new PatchCache(layout.slots);
    const pool = this.#createPool({
      vertexPath: layout.vertexPath,
      normals: this.#terrain.normals,
      source: this.#source,
    });
    const device: Device = {
      resources: made,
      cache,
      resolver: new DrawSetResolver(cache),
      holds: new CoarseFineHolds(layout.slots.slotCount),
      morph: new TimeMorph(
        layout.slots.slotCount,
        this.#morphInMs,
        this.#morphSpans,
        this.#shading !== "wire",
      ),
      fades: new TransitionFades(layout.slots.slotCount),
      slotVersions: new Uint32Array(layout.slots.slotCount),
      fadesAtMs: null,
      firstDrawn: false,
      drawnKeys: [],
      drawnLevels: [],
      pool,
      offBaked: pool.onBaked((bake) => {
        this.#store(device, bake);
      }),
      offFailed:
        pool.onFailed?.((failure) => {
          this.#givenUp(device, failure.keyString);
        }) ?? ((): void => undefined),
      offRefined:
        pool.onRefined?.((refined) => {
          this.#refined(device, refined);
        }) ?? ((): void => undefined),
      drafts: new Map(),
      airless:
        this.#shading === "lit" ? createAirlessTables(this.#engine, "terrain: no air") : null,
      material: null,
      depthMaterial: null,
      shadowMaterial: null,
      emissiveMaterial: null,
      emissiveAsked: false,
      interiorMaterial: null,
      emissiveInteriorMaterial: null,
      litClusterMaterial: null,
      emissiveLitClusterMaterial: null,
      compactKernel: null,
      litFinMaterial: null,
      emissiveLitFinMaterial: null,
      finDepthMaterial: null,
      finShadowMaterial: null,
      wireClusterMaterial: null,
      idRaster: null,
      visibilityAsked: false,
      resolveMaterial: null,
      emissiveResolveMaterial: null,
      emissiveVisibilityAsked: false,
      cloudy: { edge: null, interior: null, cluster: null, fin: null },
      cloudyAsked: false,
      stills: new Map(),
      stillDraws: new WeakMap(),
      clusterShadowMaterial: null,
      clusterDepthMaterial: null,
      cullKernel: null,
      residents: new Map(),
      largestStrideErrors: new PatchKeyTable(),
      rebakes: new Map(),
      gates: [],
      asked: new Map(),
      givenUp: new Set(),
      graticules: new Map(),
      rocks: null,
      rockViews: new Map(),
      rockStats: new Map(),
    };
    return device;
  }

  /** After a device loss: the same resources object, re-made; a new cache, pool and material. */
  #rebuild(): void {
    const old = this.#device;
    old.offBaked();
    old.offFailed();
    old.offRefined();
    old.pool.terminate();
    // Nothing is resident now: every view's draw set misses its patches, so no mask is given.
    this.#settleAll(old);
    // The lost device's handles went with it: `ResilientEngine` drops their release.
    this.#releaseDevice(old);
    this.#heights.clear();
    this.#rocks.clear();
    // The lost device's sets went with it; the patches that land again name their materials again.
    this.#detailSets?.dispose();
    this.#detailSets = this.#makeDetailSets();
    // Its slots are written anew as their bakes land again (R11.T2.b).
    this.#decoration?.forgetAll();
    // The lost device's scatter went with it too; the new device's is made after it.
    this.#scatter?.dispose();
    this.#scatter = null;
    this.#device = this.#makeDevice(old.resources);
    this.#scatter = this.#makeScatter();
    // The new device's cluster path is made again, and refused again only if its compiler says so.
    this.#clusterRefusal = null;
    // Each view's records sized to the new layout's slots, its debounce kept; its cascades'
    // centres dropped, since the pass is remade (decision-r10-t9-split, ruling 7 amended).
    for (const [id, state] of this.#views) {
      // The lost device's counters went with it; the view's next measured frame makes its own.
      state.clusters?.stats?.dispose();
      state.clusters?.over?.dispose();
      this.#views.set(id, { ...this.#viewState(id), debounce: state.debounce });
    }
    this.#rangesVersion += 1;
    this.#selected = null;
    this.#demandDirty = true;
    // The new device's cache holds nothing yet: its demand is timed afresh.
    this.#askedAtMs.clear();
    this.#aheadDemand = null;
    void this.ready().catch((error: unknown) => {
      console.error("the terrain material failed after a restore", error);
    });
  }

  /**
   * Every height worker is lost, or the session halted the pass: no demand, no draw, and every
   * block's cells told; its frames carry `cause`.
   */
  #fault(cause: TerrainFault): void {
    this.#faulted = true;
    this.#cause = cause;
    const device = this.#device;
    device.pool.reprioritise([]);
    device.rebakes.clear();
    this.#settleAll(device);
  }

  /** A faulted or disposed pass's step: the draw set empty, the last selection kept. */
  #faultedStep(): TerrainStep {
    const selection = this.#selected?.selection ?? EMPTY_SELECTION;
    return {
      drawSet: this.#device.resolver.resolve(EMPTY_SELECTION),
      selection,
      reselected: false,
    };
  }

  #store(device: Device, bake: BakedPatch): void {
    if (device !== this.#device || this.#disposed) {
      return;
    }
    const keyString = patchKeyString(bake.key);
    // A rebake of a drawn patch takes a spare slot, where one is, so that the older bake fades out
    // from its own (R10.T16.i); the wireframe's replaces it in place, its contours stating the
    // elevations of one bake or the other, never a mix.
    const rebake = device.residents.has(keyString) && this.#shading !== "wire";
    const sizes = bakeSizesOf(bake);
    let retired: number | null = null;
    let stored: CacheInsert;
    if (rebake) {
      const replaced = device.cache.replace(bake);
      retired = replaced.kind === "stored" ? replaced.retired : null;
      stored = replaced;
    } else {
      stored = device.cache.insert(bake);
    }
    if (stored.kind !== "stored") {
      const observers = this.#observers;
      for (let n = 0; n < observers.length; n += 1) {
        observers[n]?.onRefused?.(bake.key);
      }
      return;
    }
    if (stored.evicted !== null) {
      this.#forget(device, stored.evicted);
    }
    if (rebake) {
      const older = device.residents.get(keyString)?.sizes;
      const changeM = older === undefined ? sizes.reliefM : coarseChangeM(older, sizes);
      device.morph.rebake(keyString, retired, changeM);
      this.#releaseRetired(device);
    }
    // Its materials' indices and its ripples in its record's pad words, written with it (R11.T2.b).
    const decoration = this.#decoration;
    const padWords =
      decoration === null || bake.layers === null
        ? undefined
        : decoration.slotWords(
            stored.slot,
            bake.key,
            bake.layers.palette,
            bake.layers.photometry,
            bake.layers.winds,
          );
    let upload: ReturnType<TerrainResources["upload"]>;
    try {
      upload = device.resources.upload({
        slot: stored.slot,
        ...bake,
        ...(padWords === undefined ? {} : { padWords }),
      });
    } catch (error: unknown) {
      if (!(error instanceof EngineUnavailable)) {
        throw error;
      }
      // A bake landing during a loss, whose phase table could not grow: the restore's rebuild
      // asks for it again.
      upload = { kind: "refused", reason: "slot-outside-layout" };
    }
    if (upload.kind !== "uploaded") {
      this.#decoration?.forget(stored.slot);
      device.cache.remove(keyString);
      this.#forget(device, keyString);
      return;
    }
    device.slotVersions[stored.slot] = ((device.slotVersions[stored.slot] ?? 0) + 1) >>> 0;
    // A rebake replaces its old bake in its slot (`PatchCache.insert` of a resident key).
    this.#heights.take(bake);
    this.#rocks.take(keyString, bake);
    const layers = bake.layers;
    if (layers !== null) {
      // The materials its layers name wait for their detail sets (plan R11, R11.T2.c).
      this.#detailSets?.note(layers, bake.key.level);
    }
    device.givenUp.delete(keyString);
    device.residents.set(keyString, {
      layers:
        layers === null
          ? null
          : {
              complete: layers.complete,
              unsurveyedCells: layers.unsurveyedCells,
              horizonRefusedCells: layers.horizonRefusedCells,
            },
      // The request it was last asked with: the last demand's, its rebake's, or, for a bake that
      // lands outside any, the one it was held with before.
      request: device.asked.get(keyString) ??
        device.rebakes.get(keyString) ??
        device.residents.get(keyString)?.request ?? { key: bake.key, priority: 0, forced: false },
      codeZeroOpen:
        layers !== null &&
        layers.unsurveyedCells.length > 0 &&
        surveyCellCode(bake.key.level, layers.fieldLevel) === 0,
      originHeightM: Math.fround(bake.originHeightM),
      interior: isInteriorBake(layers),
      opaqueBlocks: upload.opaqueBlocks,
      sizes,
      largestRockAbundance: Math.max(0, ...(layers?.rockAbundances ?? [])),
      rockAbundances: layers?.rockAbundances ?? [],
      strideErrors:
        bake.clusterErrors === undefined
          ? null
          : {
              clusterErrors: bake.clusterErrors,
              largestM: largestStrideErrorsM(bake.clusterErrors),
            },
    });
    // An interior bake's alone: an edge patch's may-discard clusters draw at stride 1 (R14.T3.e).
    const held = device.residents.get(keyString);
    const largestM = held?.interior === true ? held.strideErrors?.largestM : undefined;
    if (largestM === undefined) {
      device.largestStrideErrors.delete(bake.key);
    } else {
      device.largestStrideErrors.set(bake.key, largestM);
    }
    device.graticules.delete(keyString);
    device.rebakes.delete(keyString);
    this.#draft(device, bake, keyString);
    this.#landed(device, keyString);
    const askedAtMs = this.#askedAtMs.get(keyString);
    if (askedAtMs !== undefined && this.#lookaheadClockMs !== null) {
      this.#askedAtMs.delete(keyString);
      pushLatest(
        this.#roundTripsS,
        (this.#lookaheadClockMs() - askedAtMs) / 1000,
        LOOKAHEAD_SAMPLES,
      );
    }
    this.#rangesVersion += 1;
    this.#demandDirty = true;
    this.#onResident?.(bake.key);
    const observers = this.#observers;
    for (let n = 0; n < observers.length; n += 1) {
      observers[n]?.onResident?.(bake.key);
    }
  }

  /**
   * Keeps a drafted bake's vertices' normals and asks for its refinement, at its request's priority;
   * a whole bake drops any refinement of the draft it replaced.
   */
  #draft(device: Device, bake: BakedPatch, keyString: string): void {
    const { pool } = device;
    if (bake.drafted === true && pool.refine !== undefined) {
      this.#tickets += 1;
      const ticket = this.#tickets;
      device.drafts.set(keyString, { vertexBits: draftVertexBits(bake.normals), ticket });
      const priority = device.residents.get(keyString)?.request.priority ?? 0;
      pool.refine({ key: bake.key, priority, ticket });
    } else if (device.drafts.delete(keyString)) {
      pool.dropRefinement?.(keyString);
    }
  }

  /**
   * A draft's refined normals: its slot's normals made the whole bake's and written alone, and its
   * completeness the draft's and theirs, which R10's rebake rule reads; dropped unless the draft
   * they refine is still the one held.
   */
  #refined(device: Device, refined: RefinedDraft): void {
    if (device !== this.#device || this.#disposed) {
      return;
    }
    const keyString = patchKeyString(refined.key);
    const draft = device.drafts.get(keyString);
    const held = device.cache.get(keyString);
    if (draft === undefined || draft.ticket !== refined.ticket || held === undefined) {
      return;
    }
    device.drafts.delete(keyString);
    const normals = mergeRefinedNormals(draft.vertexBits, refined.normals);
    let written: ReturnType<TerrainResources["uploadNormals"]>;
    try {
      written = device.resources.uploadNormals(held.slot, normals);
    } catch (error: unknown) {
      if (!(error instanceof EngineUnavailable)) {
        throw error;
      }
      // Refined during a loss: the restore's rebuild bakes the patch again.
      return;
    }
    const resident = device.residents.get(keyString);
    const layers = resident?.layers ?? null;
    if (
      written.kind === "uploaded" &&
      !refined.complete &&
      resident !== undefined &&
      layers !== null
    ) {
      device.residents.set(keyString, { ...resident, layers: { ...layers, complete: false } });
    }
  }

  /** A patch no longer resident: evicted, or refused by its slot. */
  #forget(device: Device, keyString: string): void {
    if (device.drafts.delete(keyString)) {
      device.pool.dropRefinement?.(keyString);
    }
    const key = device.residents.get(keyString)?.request.key;
    if (key !== undefined) {
      device.largestStrideErrors.delete(key);
    }
    device.residents.delete(keyString);
    device.givenUp.delete(keyString);
    device.graticules.delete(keyString);
    this.#heights.forget(keyString);
    this.#rocks.forget(keyString);
    // A rebake fading from the older bake ends with its patch: a bake of the key stored again takes
    // no stale older slot.
    device.morph.forget(keyString);
    this.#releaseRetired(device);
    if (device.rebakes.delete(keyString)) {
      this.#demandDirty = true;
    }
    this.#landed(device, keyString);
  }

  /** A rebake the pool gave up: the old bake stays drawn, and its block is told. */
  #givenUp(device: Device, keyString: string): void {
    if (device !== this.#device) {
      return;
    }
    if (device.residents.has(keyString)) {
      device.givenUp.add(keyString);
    }
    if (device.rebakes.delete(keyString)) {
      this.#demandDirty = true;
    }
    this.#landed(device, keyString);
  }

  /** `keyString`'s rebake is settled: each block waiting on it alone is told, oldest first. */
  #landed(device: Device, keyString: string): void {
    const gates = device.gates;
    for (let n = 0; n < gates.length;) {
      const gate = gates[n];
      if (gate === undefined) {
        break;
      }
      gate.keys.delete(keyString);
      if (gate.keys.size === 0) {
        gates.splice(n, 1);
        gate.settled();
      } else {
        n += 1;
      }
    }
  }

  /** Tells every block still waiting on `device`'s rebakes, oldest first. */
  #settleAll(device: Device): void {
    const gates = device.gates.splice(0);
    for (const gate of gates) {
      gate.settled();
    }
  }

  /** Forgets the views that no longer hand the body over, and keeps a state for each that does. */
  #leaveViews(views: ReadonlyArray<StepView>): void {
    for (const id of this.#views.keys()) {
      if (!views.some((view) => view.id === id)) {
        this.#forgetView(id);
      }
    }
    for (const { id } of views) {
      if (!this.#views.has(id)) {
        this.#views.set(id, this.#viewState(id));
      }
    }
  }

  #viewState(id: TerrainViewId): ViewState {
    const bodyRotation = new Float32Array(16);
    const atlas = new Float32Array(4);
    const cameraBodyFixedM = new Float32Array(4);
    const { slotCount } = this.#device.resources.layout.slots;
    return {
      id,
      debounce: new TerrainAnnunciationDebounce(),
      instances: new InstanceRecords(slotCount),
      contacts: new ContactRecords(),
      morph: new Float64Array(2 * (MAX_LEVEL + 1)),
      bandTauPx: null,
      targetTauPx: null,
      strideScales: [],
      strideAt: new Int32Array(slotCount),
      strideEdges: new StrideEdges(slotCount),
      strideHoldFades: new StrideHoldFades(),
      strideHoldWords: new Uint32Array(slotCount),
      uniforms: {
        bodyRotation,
        sunDirection: new Float32Array(4),
        sunRadiance: new Float32Array(4),
        atlas,
      },
      litUniforms: {
        bodyRotation,
        cameraBodyFixedM,
        atlas,
        ...cascadeUniforms(),
        // The decorated forms' row and table (R11.T2.b), zeros where none is drawn.
        ...decorationUniformArrays(),
      },
      casterUniforms: { bodyRotation, cameraBodyFixedM, atlas },
      centres: null,
      farHolds: new FarCascadeHolds(),
      farPlan: null,
      otherCasters: null,
      casterInputs: new CascadeReuse(),
      drawn: [],
      lastPatches: NO_PATCHES,
      lastCasters: null,
      lastOverlayPass: null,
      lastLit: false,
      clusters: null,
      occlusionPyramid: null,
      occlusionBuilds: -1,
      late: null,
      lastLate: false,
      lateStill: false,
      interior: new InstanceRecords(slotCount),
      interiorDrawn: [],
      interiorFins: [],
      interiorWhole: [],
      interiorStandIns: [],
      edgeMasks: new Map(),
      drawnGround: new DrawnGround(this.#heights, this.#planet.figure),
      interiorDraw: null,
      interiorBeside: null,
      casters: null,
      drawnShadow: null,
      drawnDiscNormals: null,
      drawnClouds: null,
      drawnDecoration: null,
      wireUniforms: {
        bodyRotation,
        atlas: new Float32Array(4),
        contour: new Float32Array(4),
        contourWidthsPx: new Float32Array(4),
        graticule: new Float32Array(4),
        muted: new Float32Array(4),
        text: new Float32Array(4),
        casing: new Float32Array(4),
        occluderSlopePx: new Float32Array(1),
      },
      phases: TERRAIN_SHADING_TRAITS[this.#shading].phases ? new WirePhaseRecords(slotCount) : null,
      interiorPhases: TERRAIN_SHADING_TRAITS[this.#shading].phases
        ? new WirePhaseRecords(slotCount)
        : null,
      draw: null,
      drawDevice: null,
      drawnTable: null,
      drawnAtmosphere: null,
    };
  }

  /** Rewrites `state`'s morph bands for `view` at its slewed tolerance. */
  #bandsOf(state: ViewState, view: PassSelectionView): void {
    const morphView = { ...view, tauPx: state.bandTauPx ?? view.bandTauPx };
    for (let level = 0; level <= MAX_LEVEL; level += 1) {
      const [start, end] = morphRangeM(this.#planet, level, morphView);
      state.morph[2 * level] = start;
      state.morph[2 * level + 1] = end;
    }
  }

  /** A view as selection takes it: body-fixed, at τ_sel ({@link selectionTolerancePx}). */
  #selectionView(view: StepView): PassSelectionView {
    const { rotation, cameraM, orientation } = view.view;
    const qBody = quaternionFromRows(rotation.rows);
    return {
      id: view.id,
      bandTauPx: view.tauPx,
      camera: {
        positionM: rotateToBodyFixed(rotation, cameraM),
        orientation: multiply(conjugate(qBody), orientation),
      },
      fovXRad: view.view.fovXRad,
      viewport: view.view.viewport,
      weight: view.weight,
      ...(view.bulk === true ? { bulk: true } : {}),
      tauPx: selectionTolerancePx(view.tauPx),
    };
  }

  #due(
    views: ReadonlyArray<PassSelectionView>,
    input: Pick<TerrainStepInput, "grounded">,
  ): boolean {
    const last = this.#selected;
    if (last === null) {
      return true;
    }
    if (
      last.views.length !== views.length ||
      last.rangesVersion !== this.#rangesVersion ||
      last.surveyVersion !== (this.#survey?.version ?? 0) ||
      !sameContacts(last.grounded, input.grounded)
    ) {
      return true;
    }
    return views.some((view, n) => {
      const was = last.views[n];
      if (
        was === undefined ||
        was.id !== view.id ||
        was.fovXRad !== view.fovXRad ||
        was.viewport.widthPx !== view.viewport.widthPx ||
        was.viewport.heightPx !== view.viewport.heightPx ||
        was.tauPx !== view.tauPx ||
        was.weight !== view.weight
      ) {
        return true;
      }
      // The whole rotation, roll included: 2 acos |q · q′| is the angle between two orientations.
      const q = view.camera.orientation;
      const p = was.orientationBodyFixed;
      const dot = Math.abs(q.w * p.w + q.x * p.x + q.y * p.y + q.z * p.z);
      const pixelRad = view.fovXRad / view.viewport.widthPx;
      if (2 * Math.acos(Math.min(dot, 1)) > pixelRad) {
        return true;
      }
      // With no coarse patch in view, its own nearest surveyed ground (+∞ with no survey, as
      // R05's), not another view's (S9).
      const nearestM = Number.isFinite(was.nearestM)
        ? was.nearestM
        : (last.selection.nearestSurveyByViewM[n] ?? last.selection.nearestSurveyM);
      // m ÷ (1 + m) of d_min, not m, so that the drawn error stays within τ, not τ ÷ (1 − m²).
      return (
        distance(view.camera.positionM, was.cameraBodyFixedM) > RESELECT_MOVE_FRACTION * nearestM
      );
    });
  }

  /**
   * `views` with each one's frustum margin under `motion` ({@link frustumMarginRad}), from its
   * camera at the last step and its nearest ground: the nearest a selection last gave it, and no
   * nearer than the camera's height above the drawn ground beneath it; at a step's clock `nowMs`,
   * held at its widest a while ({@link heldFrustumMargin}); unchanged under `none`.
   *
   * @param nowMs - The step's clock, ms, or `null` with none, when no margin is held, as before.
   *
   * @remarks
   * The margin's ground was the last selection's, and so fed back into the next one's, which
   * cycled at TERRAIN TEST's survey edge (the seamless lane, the owner's priority, 2026-11-01).
   * After a selection that gave a view no ground, its survey's nearest stood in, a finest patch
   * with the camera over the survey and the survey out of view: that opened the margin to its most,
   * and the ground it then selected, far, closed it again, so that the selection gave nothing and
   * some 300 patches by turns, frame after frame (high, 253.7 to 254.5 s). A coarse patch whose box
   * holds the camera, its range spanning the camera's height, gave the same finest patch, and the
   * finer patches that replaced it under the opened margin a far ground (low, 252.55 to 252.8 s: 76
   * and 187 patches by turns). The last ground selected is carried past a selection that gives
   * none, and the drawn ground beneath the camera, from the resident bakes, floors it at a
   * distance no box makes, so that neither feeds back; the survey's nearest stands in only for a
   * view never given ground.
   */
  #withMargins(
    views: ReadonlyArray<PassSelectionView>,
    nowMs: number | null,
  ): ReadonlyArray<PassSelectionView> {
    if (this.#frustumMargin === "none") {
      return views;
    }
    const last = this.#selected;
    return views.map((view) => {
      const n = last?.views.findIndex((was) => was.id === view.id) ?? -1;
      const nearestM = Math.max(
        this.#nearestGround.get(view.id) ??
          last?.selection.nearestSurveyByViewM[n] ??
          Number.POSITIVE_INFINITY,
        this.#heightAboveGroundM(view.camera.positionM),
      );
      let marginRad = frustumMarginRad(view, this.#stepped.get(view.id) ?? null, nearestM);
      if (nowMs !== null) {
        const held = heldFrustumMargin(this.#margins.get(view.id), marginRad, nowMs);
        this.#margins.set(view.id, held);
        marginRad = held.rad;
      }
      return { ...view, frustumMarginRad: marginRad };
    });
  }

  /**
   * The camera's height above the drawn ground beneath it, metres, at `cameraM` from the body's
   * centre, body-fixed: along its direction to the finest resident bake's height there; 0 where no
   * bake is resident beneath it.
   */
  #heightAboveGroundM(cameraM: Vec3): number {
    const r = norm(cameraM);
    if (!(r > 0)) {
      return 0;
    }
    const direction = { x: cameraM.x / r, y: cameraM.y / r, z: cameraM.z / r };
    const groundHeightM = this.#heights.groundHeightAtM(direction);
    if (groundHeightM === null) {
      return 0;
    }
    const [x, y, z] = surfacePoint(
      this.#planet.figure,
      [direction.x, direction.y, direction.z],
      groundHeightM,
    );
    return r - Math.hypot(x, y, z);
  }

  #select(
    views: ReadonlyArray<PassSelectionView>,
    input: Pick<TerrainStepInput, "grounded">,
    nowMs: number,
  ): void {
    const planet = this.#planet;
    const last = this.#selected?.selection;
    const holdMargin = this.#budgetHoldMargin;
    const selectionInput: SelectionInput = {
      planet,
      // Selection's own view inputs, without the pass's names for them.
      views: views.map(
        ({
          camera,
          fovXRad,
          viewport,
          weight,
          bulk,
          tauPx,
          frustumMarginRad: margin,
        }): ViewSelectionInput => ({
          camera,
          fovXRad,
          viewport,
          weight,
          ...(bulk === true ? { bulk } : {}),
          tauPx,
          ...(margin === undefined ? {} : { frustumMarginRad: margin }),
        }),
      ),
      setting: this.#setting,
      grounded: input.grounded,
      maxPatches: this.maxPatches,
      ...(this.#triangleBudgetOn() ? { triangleBudget: this.#triangleBudget(views) } : {}),
      heightRanges: this.#device.cache,
      skirtMarginM: WORKER_SKIRT_MARGIN_M,
      ...(this.#survey === null ? {} : { survey: this.#survey }),
      ...(holdMargin === null || last === undefined
        ? {}
        : { budgetHold: { split: splitKeysOf(last.patches.values()), margin: holdMargin } }),
      ...(this.#surveyedFloorLevel > 0 ? { surveyedFloorLevel: this.#surveyedFloorLevel } : {}),
    };
    // The lookahead's cadence reads the selection's cost too.
    const timed = this.#measureSelection || this.#lookaheadClockMs !== null;
    const startMs = timed ? performance.now() : 0;
    const selection = selectPatches(selectionInput);
    if (timed) {
      const endMs = performance.now();
      if (this.#measureSelection) {
        performance.measure(SELECT_MEASURE, { start: startMs, end: endMs });
      }
      this.#stepCostMs += endMs - startMs;
    }
    this.#onSelect?.(selectionInput, selection);
    const observers = this.#observers;
    for (let n = 0; n < observers.length; n += 1) {
      observers[n]?.onSelect?.(selectionInput, selection);
    }
    const patchM = finestPatchSizeM(planet);
    const selectedViews = views.map((view, n): SelectedView => {
      const mask = 1 << n;
      let nearestM = Number.POSITIVE_INFINITY;
      for (const patch of selection.patches.values()) {
        if (patch.key.level < planet.finestLevel && (patch.views & mask) !== 0) {
          // The box, as selection measures a patch's distance: a coarse patch's bounding sphere
          // often holds the camera, which would clamp the rule to one finest patch (lane B).
          nearestM = Math.min(
            nearestM,
            distanceToBoxM(relativeBounds(patch.bounds, view.camera.positionM)),
          );
        }
      }
      if (Number.isFinite(nearestM)) {
        this.#nearestGround.set(view.id, Math.max(nearestM, patchM));
      }
      // At the view's τ, not the τ ÷ (1 + m) selection uses, raised where the budget binds, and
      // reached a step at a time ({@link slewedTauPx}).
      const state = this.#views.get(view.id);
      if (state !== undefined) {
        state.targetTauPx = effectiveTauPx(view.bandTauPx, selection.limitExcess, view.weight);
        if (state.bandTauPx === null) {
          state.bandTauPx = state.targetTauPx;
          this.#bandsOf(state, view);
        }
      }
      return {
        id: view.id,
        cameraBodyFixedM: view.camera.positionM,
        orientationBodyFixed: view.camera.orientation,
        fovXRad: view.fovXRad,
        viewport: view.viewport,
        tauPx: view.tauPx,
        weight: view.weight,
        nearestM: Number.isFinite(nearestM) ? Math.max(nearestM, patchM) : nearestM,
      };
    });
    const demand = this.#withLookahead(selectionInput, selection, selectedViews, nowMs);
    const device = this.#device;
    // The same object every selection, rewritten in place; unseen forced patches are pinned by
    // `retain` but not drawn. The lookahead's patches are pinned as demanded alone: as they land,
    // until the next retain finds them neither selected nor beneath the selection.
    const resolved = device.resolver.resolve(selection);
    const drawSet = this.#present(
      device,
      demand === selection.demand ? selection : { ...selection, demand },
      resolved,
    );
    const grounded = input.grounded.map((c) => ({
      positionM: { ...c.positionM },
      radiusM: c.radiusM,
    }));
    const nearContacts = grounded.filter((contact) => {
      const reach = heldRadiusM(contact, patchM) + morphRampM(patchM);
      return drawSet.patches.some(
        ({ patch }) => distance(contact.positionM, patch.originM) <= patch.boundingRadiusM + reach,
      );
    });
    this.#selected = {
      selection,
      demand,
      drawSet,
      resolved,
      nearContacts,
      views: selectedViews,
      grounded,
      rangesVersion: this.#rangesVersion,
      surveyVersion: this.#survey?.version ?? 0,
    };
  }

  /**
   * `selection`'s demand joined by its lookahead's (`lookahead.ts`; plan R10, R10.T14.b), or its
   * own: with no lookahead clock, at the pass's first step, and where no view moves. The
   * lookahead selects by `selectPatches` over `input` with each moving view at its pose L ahead, at
   * half its weight; while a step's selection time over the latest steps is above 2 ms at p95, at
   * most every fourth selection, the last lookahead's demand asked in between.
   */
  #withLookahead(
    input: SelectionInput,
    selection: Selection,
    views: ReadonlyArray<SelectedView>,
    nowMs: number,
  ): ReadonlyArray<PatchRequest> {
    const steppedAtMs = this.#steppedAtMs;
    if (this.#lookaheadClockMs === null || steppedAtMs === null || !(nowMs > steppedAtMs)) {
      this.#aheadDemand = null;
      return selection.demand;
    }
    const perS = 1 / ((nowMs - steppedAtMs) / 1000);
    const motions = views.map((view, n): ViewMotion | null => {
      const was = this.#stepped.get(view.id);
      if (was === undefined) {
        return null;
      }
      const moved = sub(view.cameraBodyFixedM, was.positionM);
      return {
        velocityMps: vec3(moved.x * perS, moved.y * perS, moved.z * perS),
        // The move rule's distance: with no coarse patch in view, its own nearest surveyed ground.
        nearestM: Number.isFinite(view.nearestM)
          ? view.nearestM
          : (selection.nearestSurveyByViewM[n] ?? selection.nearestSurveyM),
      };
    });
    const aheadS = this.lookaheadS;
    const aheadInput = lookaheadInput(input, motions, aheadS);
    this.#sinceAhead += 1;
    if (aheadInput === null) {
      this.#aheadDemand = null;
      return selection.demand;
    }
    if (
      this.#aheadDemand === null ||
      this.#sinceAhead >= LOOKAHEAD_SLOW_EVERY ||
      !slowSelection(this.#stepCostsMs)
    ) {
      const startMs = performance.now();
      this.#aheadDemand = selectPatches(aheadInput).demand;
      this.#stepCostMs += performance.now() - startMs;
      this.#sinceAhead = 0;
    }
    // The views it looked ahead for: a still one would make every patch needed now.
    const cameras: MovingCamera[] = [];
    for (let n = 0; n < views.length; n += 1) {
      const view = views[n];
      const motion = motions[n] ?? null;
      if (view !== undefined && motion !== null && moving(motion)) {
        cameras.push({ positionM: view.cameraBodyFixedM, velocityMps: motion.velocityMps });
      }
    }
    const planet = this.#planet;
    return joinDemand(selection.demand, this.#aheadDemand, (key) =>
      timeToNeedS(planet, key, cameras, aheadS),
    );
  }

  /**
   * Notes when each key of `demand`, the patches asked for now that are not resident, was first
   * asked, for L's samples; a key no longer asked (`asked`, the rebakes with them) is forgotten,
   * and timed afresh if asked again.
   */
  #noteAsked(
    demand: ReadonlyArray<PatchRequest>,
    asked: ReadonlyMap<string, PatchRequest>,
    nowMs: number,
  ): void {
    const askedAtMs = this.#askedAtMs;
    for (const keyString of askedAtMs.keys()) {
      if (!asked.has(keyString)) {
        askedAtMs.delete(keyString);
      }
    }
    for (const request of demand) {
      const keyString = patchKeyString(request.key);
      if (!askedAtMs.has(keyString)) {
        askedAtMs.set(keyString, nowMs);
      }
    }
  }

  /**
   * The draw set of `resolved` as the time morph presents it (R10.T16.i), its finer patches held
   * through each coarsen, with the cache's pins and the coarse–fine holds made from it.
   */
  #present(device: Device, selection: Selection, resolved: DrawSet): DrawSet {
    // The hand-over holds the reference surface until every seen selected patch has a resident
    // patch to draw it, so that its first draw has no hole: the roots a view sees can land frames
    // apart, one of them drafted (the look-ahead's re-measure, 40.58 s on high at half-cost drafts).
    const held = !device.firstDrawn && resolved.missing > 0;
    // The wireframe's ground appears at once where none was drawn: its contours state elevations,
    // and a rise would draw ones the survey does not hold (the UX guide's principle 5).
    const drawSet = device.morph.present(
      held ? { ...resolved, count: 0 } : resolved,
      device.cache,
      this.#shading === "wire" ? NEVER_SEEN : this.#seenAtLastStep(selection),
    );
    device.firstDrawn ||= drawSet.count > 0;
    device.cache.retain(selection, drawSet);
    // The holds at the drawn set's coarse–fine edges, stand-ins included, the same for every view:
    // each view's bands are its own, and need not leave the coarse side at k = 0 there, nor the
    // fine side at 1 (decision-r10-t16-leans §9).
    const keys = device.drawnKeys;
    const levels = device.drawnLevels;
    keys.length = 0;
    levels.length = 0;
    for (const { patch, within } of drawSet.patches) {
      keys.push(within ?? patch.key);
      levels.push(patch.key.level);
    }
    device.holds.update(keys, levels);
    device.fadesAtMs = null;
    return drawSet;
  }

  /**
   * Whether a view saw an area at the last step (R10.T16.i): the bounds `selection` gives it, in
   * a view's frustum from its camera then. A patch drawn where nothing was rises out of the
   * reference surface over such ground, newly surveyed, and appears at once on ground newly in
   * view, which nothing showed.
   */
  #seenAtLastStep(selection: Selection): (area: PatchKey) => boolean {
    const views = this.#selected?.views ?? [];
    const frustums = views.flatMap((view) => {
      const camera = this.#stepped.get(view.id);
      return camera === undefined
        ? []
        : [
            {
              positionM: camera.positionM,
              frustum: frustumOf({
                orientation: camera.orientation,
                fovXRad: view.fovXRad,
                viewport: view.viewport,
              }),
            },
          ];
    });
    return (area) => {
      const bounds = selection.patches.get(patchKeyString(area))?.bounds;
      return (
        bounds !== undefined &&
        frustums.some(({ positionM, frustum }) =>
          inFrustum(relativeBounds(bounds, positionM), frustum),
        )
      );
    };
  }

  /**
   * How far a refine or a coarsen over the resident patch keyed `keyString` moves its ground, m: its
   * own morph's |h₀ − h₁|, or its disagreement with its resident parent's surface, which its heights
   * mix from (`parentDisagreementM`), where that is more; 0 for a patch not resident.
   */
  #morphSizeM(keyString: string): number {
    const residents = this.#device.residents;
    const resident = residents.get(keyString);
    const key = this.#device.cache.get(keyString)?.key;
    if (resident === undefined || key === undefined) {
      return 0;
    }
    const parent = parentKey(key);
    const above = parent === null ? undefined : residents.get(patchKeyString(parent));
    return above === undefined
      ? resident.sizes.morphM
      : Math.max(
          resident.sizes.morphM,
          parentDisagreementM(resident.sizes, above.sizes, parentQuadrant(key)),
        );
  }

  /**
   * The most pixels `sizeM` metres of ground over the resident patch keyed `keyString` subtend in a
   * view of the last step (R10.T16.i): seen square on from the view's camera at the patch's nearest
   * (its origin's distance less its bounding radius), a centre pixel's angle each; 0 for a patch
   * not resident.
   */
  #screenPx(keyString: string, sizeM: number): number {
    const patch = this.#device.cache.get(keyString);
    if (patch === undefined || !(sizeM > 0)) {
      return 0;
    }
    let px = 0;
    for (const view of this.#selected?.views ?? []) {
      const camera = this.#stepped.get(view.id);
      if (camera === undefined) {
        continue;
      }
      const nearestM = Math.max(
        1,
        norm(sub(patch.originM, camera.positionM)) - patch.boundingRadiusM,
      );
      const radPerPx = pixelAngleRad(
        { orientation: camera.orientation, fovXRad: view.fovXRad },
        view.viewport,
      );
      px = Math.max(px, sizeM / nearestM / radPerPx);
    }
    return px;
  }

  /** The drawn instances' fades at the draw time `nowMs`, made once a time ({@link Device.fades}). */
  #fadesAt(device: Device, nowMs: number): TransitionFades {
    if (device.fadesAtMs !== nowMs) {
      device.fades.update(device.drawnKeys, device.morph.footprintsAt(nowMs, this.#reducedMotion));
      device.fadesAtMs = nowMs;
      this.#releaseRetired(device);
    }
    return device.fades;
  }

  /** Frees the slots of the older bakes whose fades have ended (R10.T16.i). */
  #releaseRetired(device: Device): void {
    for (const slot of device.morph.takeReleased()) {
      device.cache.releaseRetired(slot);
      // Its decoration's words are not written again (R11.T2.b).
      this.#decoration?.forget(slot);
    }
  }

  /**
   * The records written on the current device, or no draw while the device is lost (`refused`): a
   * view's frame buffers are made at its first frame, and nothing can be made then
   * (`EngineUnavailable`).
   */
  #writeOrNone(
    state: ViewState,
    mask: number,
    contacts: ReadonlyArray<GroundContact>,
    input: TerrainViewFrameInput,
    cascades: CascadeSet | null,
    rocks: RockPlan | null,
  ): {
    readonly draws: ReadonlyArray<DrawItem>;
    readonly patches: TerrainDrawnPatches;
    readonly count: number;
    readonly refused: boolean;
    readonly cast: CasterFrame;
    readonly overlayDepth: TerrainOverlayDepth | null;
    readonly overlayPass: number | null;
    readonly visibility: TerrainVisibility | null;
    readonly opaqueDraws: number;
    readonly lit: boolean;
    readonly still: boolean;
  } {
    try {
      return {
        ...this.#write(this.#device, state, mask, contacts, input, cascades, rocks),
        refused: false,
      };
    } catch (error: unknown) {
      if (error instanceof EngineUnavailable) {
        return {
          draws: NO_DRAWS,
          patches: NO_PATCHES,
          count: 0,
          refused: true,
          cast: NO_CASTERS,
          overlayDepth: null,
          overlayPass: null,
          visibility: null,
          opaqueDraws: 0,
          lit: false,
          still: false,
        };
      }
      throw error;
    }
  }

  /**
   * Writes view `state`'s records, the drawn patches in `mask`, relative to its camera, and returns
   * its draws, with how many patches it draws; and, where its lit draw receives `cascades`
   * (R10.T9.b), draws their caster passes, which it returns, the rocks of `rocks` among their
   * casters (plan R14, R14.T6.c).
   *
   * @remarks
   * On a lit pass whose interior form is made for the frame's lighting, the interior patches'
   * records (plan R14, R14.T1.a) are written apart from the others', each in the draw set's order,
   * and drawn first, by the interior patches' mesh; without it every patch is drawn by the lit
   * mesh, as before the split. A stand-in of an interior bake is an interior patch too, whole or a
   * sub-patch (seamless-1's, or the time morph's coarser patch over a finer area, R10.T16.i): one to
   * three levels down, where every pass draws the interior records from the buckets, it is a mask
   * of its slot's patch's own blocks over its area and its strips along their sides (plan R14,
   * Design note 19; `clusterSubPatchOf`); else it draws its own grid on its ancestor's triangles
   * (`terrainPatch.wgsl`'s `sourceGridOf`), which its slot's cluster records do not bound, so that
   * the cull keeps it whole ({@link ViewState.interiorWhole}), as the lit mesh drew it. A stand-in
   * of an edge bake takes the edge path in every pass, but where `GeometrySettings.edgeStandIns`
   * takes it onto the cluster path with the edge patches (R14.T3.c's edge stand-ins;
   * `edgeStandInForm`): a whole one as its edge patch, a sub-patch on blocks all opaque in its
   * slot's records as an interior bake's, its records' classes overridden by its cull input
   * (`TERRAIN_INPUT_SURVEYED`, {@link ViewState.interiorStandIns}), and under `masks` one a level
   * down across the survey's edge as an edge mask (`TERRAIN_INPUT_EDGE_MASK`), a side run its
   * sibling draws left to it (`shareMaskRuns`); there an edge bake's part held by the time morph
   * (R10.T16.i) takes the same forms, and its whole patch is an edge patch.
   *
   * On the lit pass's cluster path (plan R14, R14.T2.a; `GeometrySettings.litClusters`), the
   * interior patches draw from the lit pass's buckets at stride 1 in their interior draw's place,
   * each cluster kept by the cull's camera frustum and the body's horizon, and written in the draw
   * set's order by the stable compaction; the edge patches' draw follows, as before.
   *
   * Where every pass of the frame draws them there (`GeometrySettings.finClusters`, plan R14,
   * R14.T1.g; `#finsDrawn`), the edge patches but the stand-ins join the interior patches' records
   * in the draw set's order, marked in {@link ViewState.interiorFins}: their opaque clusters draw
   * from the strided buckets, their may-discard ones (the survey's edge, their skirt heads and
   * fins) from the may-discard buckets by the fin forms, in the lit pass, the casters and the
   * overlay's depth, and the lit mesh draws only the stand-ins. Each record whose heights fade
   * (R10.T16.i), and each sub-patch that is not a mask, is marked in {@link ViewState.interiorWhole}.
   */
  #write(
    device: Device,
    state: ViewState,
    mask: number,
    contacts: ReadonlyArray<GroundContact>,
    input: TerrainViewFrameInput,
    cascades: CascadeSet | null,
    rocks: RockPlan | null,
  ): {
    readonly draws: ReadonlyArray<DrawItem>;
    readonly patches: TerrainDrawnPatches;
    readonly count: number;
    readonly cast: CasterFrame;
    readonly overlayDepth: TerrainOverlayDepth | null;
    readonly overlayPass: number | null;
    readonly visibility: TerrainVisibility | null;
    readonly opaqueDraws: number;
    readonly lit: boolean;
    readonly still: boolean;
  } {
    const { resources, residents } = device;
    const { instances, morph, phases, interiorPhases, drawn: drawnIndices, interior } = state;
    const { cameraM } = input.view;
    const [r0, r1, r2] = input.view.rotation.rows;
    const drawSet = this.#selected?.drawSet;
    const wire = input.wire;
    const { holds } = device.holds;
    const lit = this.#shading === "lit";
    const forms = lit ? this.#litForms(device, input) : NO_FORMS;
    if (lit && this.#geometry.shading === "visibility") {
      // Made before the frame's lights and contacts are written, which it holds (plan R14, R14.T2.d).
      resources.resolveFrame(state.id);
    } else if (lit) {
      resources.releaseResolveFrame(state.id);
    }
    const wireSplit = this.#wireSplits(device, state);
    const split = (this.#geometry.clusterPath && forms.interior !== null) || wireSplit;
    const fades = this.#fadesAt(device, input.nowMs);
    // The edge patches join the interior patches' records only where every pass draws them there.
    const fins = lit && split && this.#finsDrawn(device, state, forms);
    // And an edge bake's stand-ins with them, in the forms `edgeStandIns` takes (R14.T3.c's edge
    // stand-ins): read only where the edge patches draw there.
    const edgeStandIns = fins ? this.#geometry.edgeStandIns : "off";
    // A stand-in's mask only where every pass that draws the interior records draws them from the
    // buckets, as `#finsDrawn` holds for the fins: today's instanced draws would place its slot's
    // patch whole (Design note 19).
    const masks =
      wireSplit ||
      (lit &&
        this.#litClustersReady(device, state, forms) &&
        device.clusterShadowMaterial !== null);
    // The camera's strides (plan R14, R14.T3.c): each patch's scale and its edges' shared bands.
    const strides = this.#stridesOn() && this.#litClustersReady(device, state, forms);
    if (lit) {
      // Whether the triangle budget reckons strides at the next selection (R14.T3.e).
      this.#stridesDrawn = strides;
    }
    // The stand-ins' strides (`GeometrySettings.standInStrides`): those on their own grids at the
    // camera passes' cap, and the masks by their slot's patch's scale (`#sharedStridesOf`).
    const subGridStrides = strides && this.#geometry.standInStrides !== "off";
    // The class sets a lit pass's patches take (lane fix-coast-class-map), none on another shading.
    const classSets = lit ? input.classSets : undefined;
    const edgeWeight = lit ? Math.min(Math.max(input.edgeWeight ?? 0, 0), 1) : 0;
    const patchM = finestPatchSizeM(this.#planet);
    const finestLevel = this.#planet.finestLevel;
    // The decorative scatter's reach (plan R11, R11.T6.a): where its largest pebble spans more than
    // its fade's footprint, on a lit pass that scatters and a frame that may draw decoration; 0
    // for none.
    this.#scatterPatches.length = 0;
    this.#scatterReach.length = 0;
    const scatterReachM =
      lit && this.#scatter?.ready === true && input.decoration !== false
        ? (PEBBLE_LARGEST_DIAMETER_M * decorationPxPerRad(input.view)) / PEBBLE_FADE_PX
        : 0;
    // The decoration's reach (plan R11, R11.T2.b): where its lattice's coarsest octave spans more
    // than a pixel, on a lit pass whose forms draw it and a frame that may; 0 for none.
    const decorationReachM =
      lit && this.#decoration !== null && input.decoration !== false
        ? this.#decoration.reachM(decorationPxPerRad(input.view))
        : 0;
    if (strides && drawSet !== undefined) {
      this.#sharedStridesOf(device, state, input, drawSet, mask, holds);
    }
    // A late pass is the frame's own: its early pass sets it (plan R14, R14.T3.d).
    state.late = null;
    state.lastLate = false;
    instances.clear();
    interior.clear();
    phases?.clear();
    interiorPhases?.clear();
    drawnIndices.length = 0;
    state.interiorDrawn.length = 0;
    state.interiorFins.length = 0;
    state.interiorWhole.length = 0;
    state.interiorStandIns.length = 0;
    let finCount = 0;
    let edgeStandInCount = 0;
    // This frame's edge masks by their areas, for the side runs their siblings draw (R14.T3.c's
    // edge stand-ins; `shareMaskRuns`).
    const edgeMasks = state.edgeMasks;
    edgeMasks.clear();
    // Whether an instance drawn mixes its heights towards another surface (R10.T16.i): a frame
    // where none does draws its materials' still forms (`stillMaterialSpec`).
    let mixes = false;
    const drawnGround = state.drawnGround;
    drawnGround.begin();
    if (drawSet !== undefined) {
      // `patches` holds exactly the `count` drawn patches (`DrawSetResolver`), and `holds` their
      // morph holds in the same order (`#select`).
      for (let n = 0; n < drawSet.count; n += 1) {
        const drawn = drawSet.patches[n];
        if (drawn === undefined || ((drawSet.views[n] ?? 0) & mask) === 0) {
          continue;
        }
        // R · origin − camera, component by component, so that a frame makes no vector a patch.
        const { patch, within } = drawn;
        const o = patch.originM;
        const level = patch.key.level;
        // Every patch of an interior bake, a stand-in whole or a sub-patch of its slot among them, is
        // an interior patch; an edge patch joins them where `fins` draws it by its records
        // (R14.T1.g), but a stand-in of an edge bake draws by the edge path in every pass. Where
        // `edgeStandIns` takes them (R14.T3.c's edge stand-ins), an edge bake's patch drawn whole
        // joins them, a stand-in or not, as its edge patch, and one drawn over a part of it, a
        // stand-in or the time morph's held patch (R10.T16.i), where its form is exact.
        const resident = residents.get(drawn.keyString);
        const interiorBake = resident?.interior === true;
        const edgeBake = resident !== undefined && !interiorBake;
        const edgeForm: EdgeStandInForm =
          edgeBake && (drawn.standIn || within !== null)
            ? edgeStandInForm(
                edgeStandIns,
                within === null ? 0 : subPatchOf(patch.key, within),
                resident.opaqueBlocks,
                masks,
              )
            : "lit-mesh";
        const inner =
          split &&
          (interiorBake ||
            (fins &&
              edgeBake &&
              (edgeStandIns === "off"
                ? !drawn.standIn
                : within === null || edgeForm !== "lit-mesh")));
        const heights = device.morph.heightWords[n] ?? 0;
        const parentSlot = this.#parentSlotOf(device, patch.key);
        const fadesWord = fadeWordOf(fades.own[n] ?? 0, heights);
        mixes ||= ((fadesWord >>> 8) & MIX_STEPS) !== 0;
        // A stand-in on the cluster path one to three levels below its slot's patch draws that
        // patch's own blocks over its area, its strips along their sides (Design note 19's mask),
        // its area's holds and edges' fades none of that grid's; a deeper one its own grid.
        const subWord =
          within === null
            ? 0
            : inner && masks
              ? clusterSubPatchOf(patch.key, within)
              : subPatchOf(patch.key, within);
        const masked = (subWord & TERRAIN_SUB_PATCH_MASK) !== 0;
        const instanceHolds = masked ? 0 : (holds[n] ?? 0);
        const edgeFades = masked ? 0 : (fades.edges[n] ?? 0);
        const cornerFades = masked ? 0 : (fades.corners[n] ?? 0);
        drawnGround.push({
          key: patch.key,
          area: within ?? patch.key,
          morphStartM: morph[2 * level] ?? 0,
          morphEndM: morph[2 * level + 1] ?? 0,
          hasParent: parentSlot !== NO_PARENT_SLOT,
          holds: instanceHolds,
          edgeFades,
          cornerFades,
          fades: fadesWord,
        });
        // Every measured patch takes its scale, whichever path draws it, and its edges' bands shared
        // with the patches beside, so that a vertex it shares is placed alike; a camera pass draws
        // the forced region's at stride 1. A sub-patch stand-in's edges are not its slot's patch's:
        // a mask takes that patch's scale where `standInStrides` is `all`, its set's sides in its
        // edges' place (`clusters/strides.ts`), else none, at stride 1; and one on its own grid
        // none, drawn at the camera passes' cap where `standInStrides` is not `off`, its triangles
        // nesting in its slot's patch's (`INSTANCE_SUB_GRID_STRIDES`), but where a hold or a fade
        // sets its edges' k apart from its CDLOD k, which a stride would spread inwards.
        const ownGrid = within !== null && !masked;
        const scale =
          strides && !ownGrid ? (state.strideScales[n] ?? NO_STRIDE_SCALE) : NO_STRIDE_SCALE;
        const at = strides ? (state.strideAt[n] ?? -1) : -1;
        const edgeBands = at < 0 ? NO_STRIDE_EDGE_BANDS : state.strideEdges.edgesOf(at);
        const holdFades = at < 0 ? 0 : (state.strideHoldWords[n] ?? 0);
        const finest = strides && this.#nearContact(patch, contacts, patchM);
        if (inner) {
          // An edge bake's stand-in on opaque blocks casts as an interior bake's (R14.T3.c's edge
          // stand-ins), its every other record at stride 1, as an edge patch.
          state.interiorFins.push(!interiorBake && edgeForm !== "surveyed");
          // A deeper sub-patch's grid, over its finer area, is not its slot's records'
          // (`sourceGridOf`).
          state.interiorWhole.push(
            ((heights >>> 8) & MIX_STEPS) !== 0 || (within !== null && !masked),
          );
          state.interiorStandIns.push(
            edgeForm === "surveyed"
              ? TERRAIN_INPUT_SURVEYED
              : edgeForm === "edge-mask"
                ? TERRAIN_INPUT_EDGE_MASK
                : 0,
          );
          if (edgeForm === "edge-mask" && within !== null) {
            edgeMasks.set(patchKeyString(within), {
              area: within,
              record: state.interiorStandIns.length - 1,
            });
          }
          // An edge bake's patch drawn whole, not a stand-in, is a fin record (R14.T1.g); the rest of
          // its records are its stand-ins and held parts, counted apart (R14.T3.c's edge stand-ins).
          const apart = edgeForm !== "lit-mesh";
          finCount += interiorBake || apart ? 0 : 1;
          edgeStandInCount += apart ? 1 : 0;
        }
        const target = inner ? interior : instances;
        target.pushXyz(
          patch.slot,
          r0.x * o.x + r0.y * o.y + r0.z * o.z - cameraM.x,
          r1.x * o.x + r1.y * o.y + r1.z * o.z - cameraM.y,
          r2.x * o.x + r2.y * o.y + r2.z * o.z - cameraM.z,
          morph[2 * level] ?? 0,
          morph[2 * level + 1] ?? 0,
          parentSlot,
          parentQuadrant(patch.key),
          instanceHolds,
          subWord,
          edgeFades,
          cornerFades,
          fadesWord,
          scale,
          finest,
          edgeBands,
          holdFades,
          subGridStrides &&
            inner &&
            ownGrid &&
            !finest &&
            instanceHolds === 0 &&
            edgeFades === 0 &&
            cornerFades === 0,
        );
        let cells: readonly [number, number, number, number] = NO_CELLS;
        if (classSets !== undefined) {
          // The ancestor of the field's cells' level: the patch itself at that level, none coarser.
          const cellsLevel = this.#surveyedFloorLevel;
          const levels = level - cellsLevel;
          const ancestor =
            cellsLevel > 0 && levels >= 0 && levels <= MAX_CELL_ANCESTOR_LEVELS
              ? device.cache.residentOver(patch.key, cellsLevel)
              : undefined;
          const ancestorSlot = ancestor?.slot ?? NO_PARENT_SLOT;
          const place =
            ancestor === undefined ? 0 : cellAncestorPlace(levels, patch.key.i, patch.key.j);
          const fade = Math.min(Math.max(classSets.cellFade, 0), 1);
          const flags = classSets.morph ? CLASS_MORPH : 0;
          target.setCells(ancestorSlot, place, fade, flags);
          cells = [ancestorSlot, place, f32Bits(fade), flags];
        }
        if (decorationReachM > 0 && !this.#decoratedNear) {
          const near =
            Math.hypot(
              r0.x * o.x + r0.y * o.y + r0.z * o.z - cameraM.x,
              r1.x * o.x + r1.y * o.y + r1.z * o.z - cameraM.y,
              r2.x * o.x + r2.y * o.y + r2.z * o.z - cameraM.z,
            ) - patch.boundingRadiusM;
          this.#decoratedNear = near < decorationReachM;
        }
        if (
          scatterReachM > 0 &&
          within === null &&
          !drawn.standIn &&
          level + 2 >= finestLevel &&
          resident !== undefined &&
          resident.largestRockAbundance > 0
        ) {
          // A whole patch of the finest levels near enough to show a pebble (plan R11, R11.T6.a).
          const originM = {
            x: r0.x * o.x + r0.y * o.y + r0.z * o.z - cameraM.x,
            y: r1.x * o.x + r1.y * o.y + r1.z * o.z - cameraM.y,
            z: r2.x * o.x + r2.y * o.y + r2.z * o.z - cameraM.z,
          };
          const nearestM = Math.max(
            Math.hypot(originM.x, originM.y, originM.z) - patch.boundingRadiusM,
            0,
          );
          if (nearestM < scatterReachM) {
            this.#scatterPatches.push({
              originM,
              slot: patch.slot,
              morphStartM: morph[2 * level] ?? 0,
              morphEndM: morph[2 * level + 1] ?? 0,
              parentSlot,
              parentQuadrant: parentQuadrant(patch.key),
              key: patch.key,
              // With the classes' edges' weight `setEdgeWeight` gives the instance below, so that
              // a pebble's ground is shaded as the terrain's (lane fix-jagged-biome-edges).
              cells:
                edgeWeight > 0
                  ? [cells[0], cells[1], cells[2], withEdgeWeight(cells[3], edgeWeight)]
                  : cells,
              abundances: resident.rockAbundances,
            });
            this.#scatterReach.push({
              nearestM,
              // A bound above its ground's area: its bounding sphere's disc.
              areaM2: Math.PI * patch.boundingRadiusM ** 2,
              abundance: resident.largestRockAbundance,
            });
          }
        }
        if (edgeWeight > 0) {
          target.setEdgeWeight(edgeWeight);
        }
        (inner ? state.interiorDrawn : drawnIndices).push(n);
        const phasesOf = inner ? interiorPhases : phases;
        if (phasesOf !== null && wire !== undefined) {
          this.#pushPhase(device, phasesOf, drawn.keyString, patch.originM, wire);
        }
      }
    }
    drawnGround.end(cameraM, input.view.rotation.rows);
    shareMaskRuns(edgeMasks, state.interiorStandIns);
    const records = state.contacts;
    records.clear();
    for (const contact of contacts) {
      const c = contact.positionM;
      records.pushXyz(
        r0.x * c.x + r0.y * c.y + r0.z * c.z - cameraM.x,
        r1.x * c.x + r1.y * c.y + r1.z * c.z - cameraM.y,
        r2.x * c.x + r2.y * c.y + r2.z * c.z - cameraM.z,
        heldRadiusM(contact, patchM),
        morphRampM(patchM),
      );
    }
    resources.writeFrame(instances, records, state.id);
    if (lit || wireSplit) {
      resources.writeInterior(interior, state.id);
    }
    if (phases !== null) {
      resources.writePhases(phases, state.id);
    }
    if (wireSplit && interiorPhases !== null) {
      resources.writePhases(interiorPhases, state.id, "interior");
    }
    const count = instances.count + interior.count;
    if (device.material === null || count === 0) {
      return {
        draws: NO_DRAWS,
        patches: NO_PATCHES,
        count,
        cast: NO_CASTERS,
        overlayDepth: null,
        overlayPass: null,
        visibility: null,
        opaqueDraws: 0,
        lit: false,
        still: false,
      };
    }
    rotationMat4(input.view.rotation, state.uniforms.bodyRotation);
    let draws: ReadonlyArray<DrawItem>;
    let live: CascadeSet | null = null;
    // Whether the wireframe's interior patches drew through the cluster path (plan R14, R14.T4.c).
    let wireLit = false;
    switch (this.#shading) {
      case "lit": {
        const made = this.#writeLit(device, state, input, cascades, forms);
        draws = made.draws;
        live = made.live;
        break;
      }
      case "wire": {
        // A wireframe view's frame with no contours to draw draws nothing (R10.T11).
        if (wire === undefined) {
          draws = NO_DRAWS;
          break;
        }
        const edgeDraw = this.#writeWire(device, state, device.material, wire);
        if (!wireSplit || interior.count === 0) {
          draws = [edgeDraw];
          break;
        }
        // The interior patches through the cull and the stable compaction at stride 1, before the
        // edge patches' draw (plan R14, R14.T4.c; Design note 13).
        const wireClusters = this.#wireClusterPath(device, state, edgeDraw);
        this.#cullClusters(device, state, wireClusters, input, null);
        const wireBase = wireClusters.litBase;
        if (wireBase === null) {
          throw new Error("the wireframe's cluster path has no draw base");
        }
        draws = [
          ...wireClusters.buckets.drawItems(CLUSTER_LIT_PASS, wireClusters.mesh, wireBase, 1),
          ...(instances.count > 0 ? [edgeDraw] : []),
        ];
        wireLit = true;
        break;
      }
      case "spike":
        draws = [this.#writeSpike(device, state, device.material, input)];
        break;
    }
    const clusters = draws.length > 0 && lit ? this.#clusterPath(device, state, forms) : null;
    const litBase = clusters?.litBase ?? null;
    if (finCount > 0 && litBase === null && draws.length > 0) {
      // `#finsDrawn` holds every part the lit pass's cluster path needs: none is missing.
      throw new Error(
        "a lit view's edge patches joined the cluster path, which does not draw them",
      );
    }
    // The edge patches' draws: every draw but the interior patches'.
    const edge = draws.filter((draw) => draw.mesh !== resources.interiorMesh);
    const finLitBase = clusters?.finLitBase ?? null;
    const cap = strides ? 8 : 1;
    const drawn =
      clusters !== null && litBase !== null
        ? [
            ...clusters.buckets.drawItems(
              CLUSTER_LIT_PASS,
              clusters.mesh,
              litBase,
              cap,
              finLitBase,
            ),
            ...edge,
          ]
        : draws;
    // The decorative scatter's pebbles over the lit draw's bindings (plan R11, R11.T6.a), placed and
    // culled now and drawn after every draw of the terrain's that never discards.
    const pebbles = lit && draws.length > 0 ? this.#scatterDraws(device, state, input) : NO_DRAWS;
    // The draws that never discard lead (plan R14, R14.T2.e): the lit pass's opaque buckets on the
    // cluster path, else the interior patches' draw.
    const opaqueDraws =
      clusters !== null && litBase !== null
        ? TERRAIN_CLUSTER_MESH.templates.filter((t) => !t.mayDiscard && t.stride <= cap).length
        : draws.filter((draw) => draw.mesh === resources.interiorMesh).length;
    const cast =
      draws.length > 0 && live !== null
        ? this.#drawCasters(device, state, input, live, clusters, rocks)
        : NO_CASTERS;
    // Without casters the overlay's and the lit pass's passes are culled alone (the low setting's,
    // and w = 0's).
    const alone = clusters !== null && (clusters.overlay || litBase !== null);
    const culled = cast !== NO_CASTERS && clusters !== null && (cast.clustered || alone);
    if (clusters !== null && alone && !culled) {
      this.#cullClusters(device, state, clusters, input, null);
    }
    // The same lit triangles by the visibility buffer (plan R14, R14.T2.c), where the geometry
    // shades by it and its form is made: the ID raster of the opaque buckets, by its own mesh on its
    // path, then forward the may-discard buckets and the edge patches; with the two-pass occlusion
    // (R14.T3.d), whose late pass the cull has just left, the early pass's raster, and forward the
    // late pass's may-discard buckets too, which its late cull fills before the resolve's pass.
    const idBase = clusters?.idBase ?? null;
    const resolveDraw = clusters?.resolveDraw ?? null;
    const idMesh = clusters === null ? null : this.#idMeshOf(device, clusters);
    const visibility: TerrainVisibility | null =
      this.#geometry.shading === "visibility" &&
      clusters !== null &&
      litBase !== null &&
      idBase !== null &&
      resolveDraw !== null &&
      idMesh !== null
        ? {
            raster: clusters.buckets.drawItems(CLUSTER_LIT_PASS, idMesh, idBase, cap, null),
            resolve: [resolveDraw],
            forward: [
              ...clusters.buckets.drawItems(CLUSTER_LIT_PASS, clusters.mesh, null, cap, finLitBase),
              ...(latePassOf(state) === null
                ? []
                : clusters.buckets.drawItems(
                    CLUSTER_LIT_LATE_PASS,
                    clusters.mesh,
                    null,
                    cap,
                    finLitBase,
                  )),
              ...edge,
              ...pebbles,
            ],
            entries: clusters.buckets.passes * clusters.buckets.passEntries,
          }
        : null;
    // The overlay's depth: on the cluster path its own pass's clusters, and by the redraw with the
    // lit pass's, the interior patches' drawn triangles with their own depth (plan R14, R14.T2.a).
    const overlayBase = clusters?.overlayBase ?? null;
    const depthBase = clusters?.depthBase ?? null;
    const finDepthBase = clusters?.finDepthBase ?? null;
    let overlayDepth: TerrainOverlayDepth | null = null;
    let overlayPass: number | null = null;
    if (clusters !== null && overlayBase !== null) {
      overlayPass = CLUSTER_OVERLAY_PASS;
      overlayDepth = {
        edge,
        clusters: clusters.buckets.drawItems(
          CLUSTER_OVERLAY_PASS,
          clusters.mesh,
          overlayBase,
          1,
          finDepthBase,
        ),
      };
    } else if (clusters !== null && litBase !== null && depthBase !== null) {
      overlayPass = CLUSTER_LIT_PASS;
      // With the two-pass occlusion, its late pass's clusters too, drawn by then (R14.T3.d).
      overlayDepth = {
        edge,
        clusters: [
          ...clusters.buckets.drawItems(
            CLUSTER_LIT_PASS,
            clusters.mesh,
            depthBase,
            1,
            finDepthBase,
          ),
          ...(latePassOf(state) === null
            ? []
            : clusters.buckets.drawItems(
                CLUSTER_LIT_LATE_PASS,
                clusters.mesh,
                depthBase,
                1,
                finDepthBase,
              )),
        ],
      };
    }
    const patches =
      draws.length > 0
        ? {
            interior: interior.count - finCount - edgeStandInCount,
            edge: instances.count + finCount + edgeStandInCount,
            fins: finCount,
            edgeStandIns: edgeStandInCount,
          }
        : NO_PATCHES;
    state.lateStill = !mixes && device.stills.size > 0;
    if (!state.lateStill) {
      return {
        draws: pebbles.length === 0 ? drawn : [...drawn, ...pebbles],
        patches,
        count,
        cast,
        overlayDepth,
        overlayPass,
        visibility,
        opaqueDraws,
        lit: litBase !== null || wireLit,
        still: false,
      };
    }
    // No instance mixes: each draw by its material's still form, where it is made, which draws the
    // same to the bit (the lane's settled frame).
    const still = (draw: DrawItem): DrawItem => stillDrawOf(device, draw);
    const passes: DepthLayerPass[] = [];
    for (const pass of cast.passes) {
      passes.push({ ...pass, draws: pass.draws.map(still) });
    }
    return {
      draws: [...drawn, ...pebbles].map(still),
      patches,
      count,
      cast: cast === NO_CASTERS ? cast : { ...cast, passes },
      overlayDepth:
        overlayDepth === null
          ? null
          : { edge: overlayDepth.edge.map(still), clusters: overlayDepth.clusters.map(still) },
      overlayPass,
      visibility:
        visibility === null
          ? null
          : {
              raster: visibility.raster.map(still),
              resolve: visibility.resolve.map(still),
              forward: visibility.forward.map(still),
              entries: visibility.entries,
            },
      opaqueDraws,
      lit: litBase !== null || wireLit,
      still: true,
    };
  }

  /**
   * Whether view `state`'s wireframe frame on `device` draws its interior patches through the
   * cluster path (plan R14, R14.T4.c): its geometry asks it, and its form, both kernels, the cluster
   * mesh and records and the view's interior buffers are made, so that every interior record the
   * frame writes apart is drawn.
   */
  #wireSplits(device: Device, state: ViewState): boolean {
    const { resources } = device;
    const view = resources.viewBuffers(state.id);
    return (
      this.#shading === "wire" &&
      this.#geometry.clusterPath &&
      this.#geometry.wireClusters &&
      device.wireClusterMaterial !== null &&
      device.cullKernel !== null &&
      device.compactKernel !== null &&
      resources.clusterMesh !== null &&
      resources.clusterRecords !== null &&
      view.interior !== null &&
      view.interiorPhases !== null
    );
  }

  /**
   * View `state`'s wireframe interior patches' cluster path (plan R14, R14.T4.c): its buckets, the
   * lit pass's ordered camera pass alone, and the bucket draws' shared part, the wireframe draw
   * `beside`'s but its mesh, indirect arguments and material, with the interior records, their
   * phases and the lists; each interior record's cull input the lit pass's bit, and
   * `CULL_INPUT_WHOLE` for a sub-patch ({@link ViewState.interiorWhole}).
   *
   * @throws Error where the frame splits its interior patches ({@link TerrainPass}'s `#wireSplits`)
   *   but a part is missing.
   */
  #wireClusterPath(device: Device, state: ViewState, beside: DrawItem): ClusterPath {
    const { resources } = device;
    const view = resources.viewBuffers(state.id);
    const buffers = resources.clusterBuffers(state.id);
    const mesh = resources.clusterMesh;
    const kernel = device.cullKernel;
    const material = device.wireClusterMaterial;
    const { interior, interiorPhases } = view;
    if (
      buffers === null ||
      mesh === null ||
      kernel === null ||
      material === null ||
      interior === null ||
      interiorPhases === null
    ) {
      throw new Error("a wireframe view's interior patches have no cluster path");
    }
    const slots = resources.layout.slots.slotCount;
    const clusters = (state.clusters ??= {
      inputs: new Uint32Array(2 * slots),
      passes: new ArrayBuffer(MAX_CULL_PASSES * CULL_PASS_BYTES),
      params: new ArrayBuffer(CULL_PARAMS_BYTES),
      hzb: new ArrayBuffer(HZB_PARAMS_BYTES),
      clearedHistory: null,
      casterBase: null,
      overlayBase: null,
      litBase: null,
      litBeside: null,
      finLitBase: null,
      finCasterBase: null,
      finDepthBase: null,
      idBase: null,
      resolveDraw: null,
      resolveBeside: null,
      device: null,
      stats: null,
      over: null,
    });
    if (clusters.device !== device) {
      clusters.litBase = null;
      clusters.litBeside = null;
      clusters.device = device;
    }
    if (clusters.litBeside !== beside || clusters.litBase?.material !== material) {
      const { mesh: _mesh, indirect: _indirect, instanceCount: _count, ...shared } = beside;
      clusters.litBase = {
        ...shared,
        material,
        storageBuffers: {
          ...beside.storageBuffers,
          instances: interior.instances,
          wirePhases: interiorPhases,
          clusterLists: buffers.buckets.lists,
        },
      };
      clusters.litBeside = beside;
    }
    const radiusM = this.#planet.figure.equatorialRadiusM;
    const drawSet = this.#selected?.drawSet;
    for (let record = 0; record < state.interiorDrawn.length; record += 1) {
      const drawnIndex = state.interiorDrawn[record];
      const patch = drawnIndex === undefined ? undefined : drawSet?.patches[drawnIndex]?.patch;
      // A record whose patch the draw set no longer holds enters no pass; a sub-patch is kept
      // whole (its grid is not its slot's records').
      const whole = state.interiorWhole[record] === true ? CULL_INPUT_WHOLE : 0;
      clusters.inputs[2 * record] = patch === undefined ? 0 : (LIT_PASS_BIT | whole) >>> 0;
      clusters.inputs[2 * record + 1] = f32Bits(
        patch === undefined ? 0 : vertexSpacing(radiusM, patch.key.level).maxM,
      );
    }
    return {
      buckets: buffers.buckets,
      cullInputs: buffers.cullInputs,
      inputs: clusters.inputs,
      mesh,
      casterBase: null,
      overlayBase: null,
      depthBase: null,
      overlay: false,
      kernel,
      litBase: clusters.litBase,
      marks: buffers.marks,
      tallies: buffers.tallies,
      compact: device.compactKernel,
      history: buffers.history,
      noPyramid: buffers.noPyramid,
      finLitBase: null,
      finCasterBase: null,
      finDepthBase: null,
      idBase: null,
      resolveDraw: null,
    };
  }

  /**
   * The lit materials a frame of `input`'s lighting draws with on `device`: the ground's emission's
   * form where the lighting carries it and it is made, the plain form until then (R08.T18.a), and
   * beside it the interior patches' form of the same (plan R14, R14.T1.a), or `null` where that is
   * not made, when the interior patches are drawn with the others. The first frame that carries the
   * emission asks for both emissive forms.
   */
  #litForms(device: Device, input: TerrainViewFrameInput): LitForms {
    const emission = input.lighting?.emission !== undefined;
    const byIds = this.#geometry.shading === "visibility";
    if (byIds && !device.visibilityAsked) {
      // The visibility buffer's forms at the first frame that shades by it (plan R14, R14.T2.c).
      device.visibilityAsked = true;
      void this.#readyVisibility(device, device.resources.layout.vertexPath).catch(
        (error: unknown) => {
          console.error("the terrain's visibility buffer could not be taken:", error);
        },
      );
    }
    if (byIds && emission && !device.emissiveVisibilityAsked) {
      // Its resolve's emissive form at the first such frame that carries the emission (R14.T2.d).
      device.emissiveVisibilityAsked = true;
      void this.#readyResolve(device, "resolve-emissive", device.resources.layout.vertexPath).catch(
        (error: unknown) => {
          console.error("the terrain's emissive resolve could not be taken:", error);
        },
      );
    }
    // The cloudy forms at the first frame whose lighting carries clouds (plan R11, R11.T7.b); a body
    // above the thermal cut draws its emission without them, and a frame by the visibility buffer,
    // whose resolve takes none, draws none, so that no seam parts its patches.
    const clouds = input.lighting?.clouds !== undefined && !emission && !byIds;
    if (clouds && !device.cloudyAsked) {
      device.cloudyAsked = true;
      void this.#readyCloudy(device, device.resources.layout.vertexPath).catch((error: unknown) => {
        console.error("the terrain's cloudy forms could not be taken:", error);
      });
    }
    if (emission && !device.emissiveAsked) {
      device.emissiveAsked = true;
      const path = device.resources.layout.vertexPath;
      void this.#readyEmissive(device, path).catch((error: unknown) => {
        console.error("the terrain's emissive form could not be taken:", error);
      });
      void this.#readyInterior(device, "lit-emissive-interior", path).catch((error: unknown) => {
        console.error("the terrain's interior emissive form could not be taken:", error);
      });
      void this.#readyLitClusters(device, "lit-emissive-cluster", path).catch((error: unknown) => {
        console.error("the terrain's emissive cluster form could not be taken:", error);
      });
      void this.#readyFin(device, "lit-emissive-fin", path).catch((error: unknown) => {
        console.error("the terrain's emissive fin form could not be taken:", error);
      });
    }
    if (clouds && device.cloudy.edge !== null) {
      return { ...device.cloudy, resolve: device.resolveMaterial };
    }
    return emission && device.emissiveMaterial !== null
      ? {
          edge: device.emissiveMaterial,
          interior: device.emissiveInteriorMaterial,
          cluster: device.emissiveLitClusterMaterial,
          fin: device.emissiveLitFinMaterial,
          resolve: device.emissiveResolveMaterial,
        }
      : {
          edge: device.material,
          interior: device.interiorMaterial,
          cluster: device.litClusterMaterial,
          fin: device.litFinMaterial,
          resolve: device.resolveMaterial,
        };
  }

  /** R05's spike shading's uniforms for this frame, and its draw item, made once a device. */
  #writeSpike(
    device: Device,
    state: ViewState,
    material: MaterialHandle,
    input: TerrainViewFrameInput,
  ): DrawItem {
    const u = state.uniforms;
    const sun = input.sunDirectionBodyFixed;
    u.sunDirection[0] = sun.x;
    u.sunDirection[1] = sun.y;
    u.sunDirection[2] = sun.z;
    const k = (SPIKE_ALBEDO / Math.PI) * input.exposureScale;
    const [red, green, blue] = input.sunIlluminanceLx;
    u.sunRadiance[0] = red * k;
    u.sunRadiance[1] = green * k;
    u.sunRadiance[2] = blue * k;
    if (state.draw === null || state.drawDevice !== device) {
      state.draw = this.#drawItem(device, state, material);
      state.drawDevice = device;
    }
    return state.draw;
  }

  /**
   * The slot of `key`'s parent whose horizon map and normals the patch's blend to by its morph
   * factor (R10.T8.b, T8.c; decision-r10-t8a §1), or {@link NO_PARENT_SLOT} where there is none to
   * blend to: a root, a parent not resident, or one whose slot holds no map (on the lit layout
   * every bake holds its normals and its map, so the map stands for both). R05's streaming gate
   * splits only baked patches and `PatchCache.retain` pins the drawn patches' ancestors, so outside
   * a forced region the parent is nearly always resident; inside one the grounded hold keeps the
   * morph at 0.
   */
  #parentSlotOf(device: Device, key: PatchKey): number {
    if (key.level === 0) {
      return NO_PARENT_SLOT;
    }
    const parent = device.cache.residentOver(key, key.level - 1);
    return parent !== undefined && device.resources.holdsHorizon(parent.slot)
      ? parent.slot
      : NO_PARENT_SLOT;
  }

  /**
   * A lit frame's uniforms and lights, its shadow cascades' fields (R10.T9.b), and its draws, made
   * again where its tables or its bound shadow texture changed: the interior patches' (plan R14,
   * R14.T1.a), where it has any, then the others', where it has any; with the cascades its draws
   * receive, `null` where they receive none.
   *
   * @remarks
   * The draws receive `cascades` where their weight is above 0 and the caster material is made, the
   * set then made at its first need; they bind the set's layers while the set lives, and the
   * placeholder before. Otherwise their cascades' fields take w = 0, so that they sample nothing.
   * The interior patches' draw is the other draw's but its mesh, its material (`forms`'), its
   * instance records and its indirect arguments.
   */
  #writeLit(
    device: Device,
    state: ViewState,
    input: TerrainViewFrameInput,
    cascades: CascadeSet | null,
    forms: LitForms,
  ): { readonly draws: ReadonlyArray<DrawItem>; readonly live: CascadeSet | null } {
    const { resources } = device;
    const shadows = this.#shadows;
    if (shadows === null) {
      throw new Error("a lit terrain pass has no shadow cascades to bind");
    }
    const lighting = input.lighting;
    if (lighting !== undefined) {
      // The brightest planetshine source alone where the geometry asks it (`terrainPlanetshine`):
      // the record's sources stand brightest first (`planetshineSources`).
      resources.setLighting(
        this.#geometry.terrainPlanetshine === "brightest" && lighting.secondaries.length > 1
          ? { ...lighting, secondaries: lighting.secondaries.slice(0, 1) }
          : lighting,
        state.id,
      );
    }
    const camera = rotateToBodyFixed(input.view.rotation, input.view.cameraM);
    const c = state.litUniforms.cameraBodyFixedM;
    c[0] = camera.x;
    c[1] = camera.y;
    c[2] = camera.z;
    c[3] = 1 / this.#planet.figure.equatorialRadiusM;
    const table = resources.phaseTable;
    const atmosphere = lighting?.atmosphere ?? device.airless;
    const material = forms.edge;
    const drawable = table !== null && atmosphere !== null && material !== null;
    const live =
      drawable &&
      cascades !== null &&
      cascades.weight > 0 &&
      device.shadowMaterial !== null &&
      shadows.cascadeTarget() !== null
        ? cascades
        : null;
    // The receivers sample each far cascade the frame holds as its own frame drew it (R14.T6.b).
    packCascadeUniforms(
      live === null ? null : (state.farPlan?.received ?? live),
      viewAxisOf(input.view.orientation),
      state.litUniforms,
    );
    if (table === null || atmosphere === null || material === null) {
      return { draws: NO_DRAWS, live: null };
    }
    const shadow = shadows.bound();
    // The disc's normal map of a fade under way (R10.T15.b.2), or the normals atlas, a 2D array of
    // the same kind, unread at a share of 1, in its place.
    const discNormals = lighting?.fade?.discNormals ?? resources.normals;
    // The body's clouds, bound where the frame gives them (plan R11, R11.T7.b), which the cloudy
    // forms read and the plain ones leave unread.
    const clouds = lighting?.clouds ?? null;
    // The decoration's sets, or the normals atlas, a 2D array of floats, unread before a layer is
    // drawn; its row and table packed for the view; and its slots' words where their ripples moved
    // (plan R11, R11.T2.b).
    const decoration = this.#decorates ? this.#decorationBinding(device) : null;
    const decorating = this.#decoration;
    if (decorating !== null) {
      decorating.refresh((slot, words) => {
        resources.writeSlotPad(slot, words);
      });
      const sets = this.#detailSets;
      decorating.pack(
        state.litUniforms,
        decorationPxPerRad(input.view),
        input.decoration !== false,
        (classCode, entry) => sets?.layerOf(classCode, entry) ?? null,
      );
    }
    if (
      state.draw === null ||
      state.drawDevice !== device ||
      state.drawnTable !== table ||
      state.drawnAtmosphere !== atmosphere ||
      state.drawnShadow !== shadow ||
      state.drawnDiscNormals !== discNormals ||
      !sameClouds(state.drawnClouds, clouds) ||
      !sameDecoration(state.drawnDecoration, decoration) ||
      state.draw.material !== material
    ) {
      state.draw = this.#drawItem(device, state, material, {
        table,
        atmosphere,
        shadow,
        discNormals,
        clouds,
        decoration,
      });
      state.drawDevice = device;
      state.drawnTable = table;
      state.drawnAtmosphere = atmosphere;
      state.drawnShadow = shadow;
      state.drawnDiscNormals = discNormals;
      state.drawnClouds = clouds;
      state.drawnDecoration = decoration;
    }
    const draw = state.draw;
    const interior = state.interior.count > 0 ? this.#interiorDrawOf(device, state, forms) : null;
    const draws =
      interior === null ? [draw] : state.instances.count > 0 ? [interior, draw] : [interior];
    return { draws, live };
  }

  /**
   * View `state`'s decorative scatter this frame (plan R11, R11.T6.a; `ScatterPass.frame`): the
   * patches `#write` gathered, nearest first, placed and culled over the lit draw's bindings, the
   * body's craft near the ground in the passes' frame culling them, and their draws; none without
   * a scatter, a lit draw or a patch near enough. Notes whether it drew (`#scattered`).
   */
  #scatterDraws(
    device: Device,
    state: ViewState,
    input: TerrainViewFrameInput,
  ): ReadonlyArray<DrawItem> {
    const scatter = this.#scatter;
    const lit = state.draw;
    const { resources } = device;
    const vertices = resources.field(
      resources.layout.vertexPath === "baked-offsets" ? "offsets" : "heights",
    );
    const classLayers = resources.field("class-layers");
    if (
      scatter === null ||
      lit === null ||
      // The session's handles are of its lit layout's path, which a pass's own resolves alike.
      this.#scatterSource?.kernels?.path !== resources.layout.vertexPath ||
      vertices === null ||
      classLayers === null ||
      this.#scatterPatches.length === 0 ||
      this.#source.kind !== "body"
    ) {
      return NO_DRAWS;
    }
    const { view } = input;
    const { cameraM } = view;
    const rows = view.rotation.rows;
    const order = this.#scatterReach
      .map((reach, n) => ({ reach, n }))
      .toSorted((a, b) => a.reach.nearestM - b.reach.nearestM);
    const patches = order.flatMap(({ n }) => this.#scatterPatches[n] ?? []);
    const [r0, r1, r2] = rows;
    const toPasses = (v: Vec3): Vec3 => ({
      x: r0.x * v.x + r0.y * v.y + r0.z * v.z,
      y: r1.x * v.x + r1.y * v.y + r1.z * v.z,
      z: r2.x * v.x + r2.y * v.y + r2.z * v.z,
    });
    const bodies = this.#scatterBodies
      .map((box): ScatterBox => {
        const c = toPasses(box.centreM);
        return {
          centreM: { x: c.x - cameraM.x, y: c.y - cameraM.y, z: c.z - cameraM.z },
          axes: [toPasses(box.axes[0]), toPasses(box.axes[1]), toPasses(box.axes[2])],
          halfExtentsM: box.halfExtentsM,
        };
      })
      .toSorted((a, b) => norm(a.centreM) - norm(b.centreM));
    const pxPerRad = decorationPxPerRad(view);
    const frustum = frustumOf(
      { orientation: view.orientation, fovXRad: view.fovXRad, viewport: view.viewport },
      OVERLAY_CULL_MARGIN_RAD,
    );
    const { occluderRadiusM } = horizonCone(
      this.#planet,
      rotateToBodyFixed(view.rotation, cameraM),
    );
    const frame = scatter.frame({
      patches,
      reach: order.map(({ reach }) => reach),
      levels: pebbleLatticeLevels(this.#planet.finestLevel, finestPatchSizeM(this.#planet)),
      rotationRows: [rows[0], rows[1], rows[2]],
      pxPerRad,
      seed: decorationSeed(this.#source.detailSeed),
      bodies,
      cull: {
        kind: "camera",
        planes: frustum.planes,
        horizon: cullHorizonOf(cameraM, occluderRadiusM),
        order: "appended",
        toleranceRad: this.#terrain.tauPx / pxPerRad,
        strideCap: 1,
      },
      viewAxis: viewAxisOf(view.orientation),
      ground: { vertices, slots: resources.slotRecords, classLayers },
      base: lit,
    });
    this.#scattered = frame.entries > 0;
    return frame.draws;
  }

  /**
   * View `state`'s interior patches' draw (plan R14, R14.T1.a): its lit draw with the interior
   * patches' mesh, their material (`forms`' interior), their instance records and their indirect
   * arguments, made again where the lit draw or the material changed.
   *
   * @throws Error where the frame has interior records but no interior form, or the layout no
   *   interior buffers: {@link TerrainPass}'s `#write` writes them apart only with both.
   */
  #interiorDrawOf(device: Device, state: ViewState, forms: LitForms): DrawItem {
    const beside = state.draw;
    const material = forms.interior;
    const mesh = device.resources.interiorMesh;
    const buffers = device.resources.viewBuffers(state.id).interior;
    if (beside === null || material === null || mesh === null || buffers === null) {
      throw new Error("a lit view's interior patches have no draw: its form, mesh or buffers");
    }
    if (
      state.interiorDraw === null ||
      state.interiorBeside !== beside ||
      state.interiorDraw.material !== material
    ) {
      state.interiorDraw = {
        ...beside,
        mesh,
        material,
        storageBuffers: { ...beside.storageBuffers, instances: buffers.instances },
        indirect: { buffer: buffers.indirect, offsetBytes: 0 },
      };
      state.interiorBeside = beside;
    }
    return state.interiorDraw;
  }

  /**
   * Draws view `state`'s casters into each of `set`'s cascades (plan R10, R10.T9.b;
   * decision-r10-t9b-design D4), one pass a cascade rendered, and returns the passes.
   *
   * @remarks
   * Each cascade's casters are the view's own records this frame whose patch's bounding sphere (the
   * resident bake's origin and bounding radius) meets the cascade's light-space box with the caster
   * reach ({@link castsInto}), so that a caster is drawn with the view's own morph bands, holds and
   * parents and stores the surface the view draws. The edge patches' records, and the interior
   * patches' off the cluster path, are copied as they stand into the view's caster buffer for the
   * cascade and drawn with a direct instance count, through the caster material, the lit mesh and
   * the view's storage and `Draw` values. Each pass, into the cascade's layer with its light
   * rotation and projection, draws the terrain's draws, where it has casters, and then the other
   * casters' ({@link TerrainShadows.casters}); every rendered pass is drawn, clearing its layer,
   * so that no other view's casts remain in it. The set renders them under the view's name, each a
   * submission of its own, before this returns.
   *
   * On the cluster path (plan R14, R14.T1.b; `GeometrySettings.clusterPath`), the interior
   * patches' records cast from the interior draw's own buffer: each takes, as its cull input, the
   * cascades `castsInto` admits its patch to and its level's largest vertex spacing; one dispatch of
   * the cull then tests each of its clusters against each such cascade's box at stride 1 and appends
   * it to that cascade's bucket, and each pass draws its buckets after the lit mesh's casters,
   * through the cluster caster. A layer's depth is its casters' nearest whatever their order, and a
   * cluster is refused only where it can write no texel of the layer, so the layers are those the
   * lit mesh draws.
   *
   * With `GeometrySettings.casterDepthCull` (plan R14, R14.T1.c; `clusters/receivers.ts`), a patch,
   * and on the cluster path each of its clusters, is also refused from a cascade where no receiver
   * that samples the cascade can read a texel it writes, by the view depths the receivers sample it
   * at and the next nearer cascade's cover. The layers then differ only where no receiver samples,
   * and the frame not at all. A stand-in casts by `castsInto` alone.
   *
   * With `GeometrySettings.casterStrideCap` above 1 (plan R14, R14.T1.d), each interior patch casts
   * into each cascade at the coarsest stride s, up to the cap, with s times its level's largest
   * vertex spacing within the cascade's texel, every cluster of the patch at the one stride, so
   * that no crack opens inside it; the skirts close the rest. The lit image moves by that bound.
   *
   * A far cascade the view's plan holds (plan R14, R14.T6.b; {@link FarCascadeHolds}) takes no
   * caster, no cull pass and no pass, and keeps its layer; the set records the view as each drawn
   * layer's owner, and the plan is committed. So does a cascade the view reuses (R14.T6.a;
   * {@link CascadeReuse}): every input of its casters as at its last render of the layer, which it
   * rendered last, on the cluster path.
   *
   * The view's authoritative rocks (plan R14, R14.T6.c; `rocks`, where `meshCasters` casts them and
   * the frame draws them) cast after the terrain in each pass. Each drawn patch's instances enter
   * the cascades its caster sphere is admitted to as a terrain patch is, by `castsInto` and, with
   * `casterDepthCull`, by its receivers; the rocks' one cull ({@link RockView.cull}) then tests each
   * of their clusters against each cascade it renders, as the terrain's, and draws a rock where it
   * is wider than the cascade's texel. Their instances as laid out, the cascades each enters and
   * the rocks' revision ({@link RockMeshes.revision}) are among each cascade's caster inputs, so
   * that a cascade they cast into is reused and held as one of terrain alone is.
   */
  #drawCasters(
    device: Device,
    state: ViewState,
    input: TerrainViewFrameInput,
    set: CascadeSet,
    clusters: ClusterPath | null,
    rocks: RockPlan | null,
  ): CasterFrame {
    const shadows = this.#shadows;
    const target = shadows?.target ?? null;
    const material = device.shadowMaterial;
    const drawSet = this.#selected?.drawSet;
    if (shadows === null || target === null || material === null || drawSet === undefined) {
      return NO_CASTERS;
    }
    const { resources } = device;
    const slots = resources.layout.slots.slotCount;
    const casters = (state.casters ??= {
      records: [
        new InstanceRecords(slots),
        new InstanceRecords(slots),
        new InstanceRecords(slots),
        new InstanceRecords(slots),
      ],
      items: null,
      device: null,
      material: null,
    });
    for (const records of casters.records) {
      records.clear();
    }
    // The interior patches cast through the cluster path where its caster is made.
    const clustered = clusters !== null && clusters.casterBase !== null;
    // A far cascade the frame holds casts nothing and is not drawn (plan R14, R14.T6.b).
    const plan = state.farPlan;
    const rendered = plan?.rendered ?? ALL_CASCADES_RENDERED;
    // Each patch's centre less the camera, body-fixed, in `f64`, as the fit placed the cascades.
    const camera = rotateToBodyFixed(input.view.rotation, input.view.cameraM);
    // T1.c's receivers' cull of each patch, in the same body-fixed frame: a stand-in's sub-patch is
    // left to `castsInto` alone, as its draw is left to the edge path.
    const viewAxis = rotateToBodyFixed(input.view.rotation, viewAxisOf(input.view.orientation));
    const receivers = this.#geometry.casterDepthCull
      ? cascadeCullPasses(set, [set.basis.x, set.basis.y, set.basis.z], viewAxis, 1, true)
      : null;
    for (const [records, drawn, interior] of [
      [state.instances, state.drawn, false],
      [state.interior, state.interiorDrawn, true],
    ] as const) {
      for (let record = 0; record < drawn.length; record += 1) {
        const drawnIndex = drawn[record];
        // A record whose patch the draw set no longer holds casts nothing.
        const entry = drawnIndex === undefined ? undefined : drawSet.patches[drawnIndex];
        const patch = entry?.patch;
        let mask = 0;
        if (patch !== undefined) {
          const o = patch.originM;
          const fromCamera = { x: o.x - camera.x, y: o.y - camera.y, z: o.z - camera.z };
          const culled = entry?.standIn === true ? null : receivers;
          for (const index of CASCADES) {
            if (
              rendered[index] &&
              castsInto(set, index, fromCamera, patch.boundingRadiusM) &&
              (culled === null ||
                !receiversRefuse(culled[index], viewAxis, fromCamera, patch.boundingRadiusM))
            ) {
              mask |= 1 << index;
            }
          }
        }
        if (interior && clustered) {
          clusters.inputs[2 * record] = ((clusters.inputs[2 * record] ?? 0) | mask) >>> 0;
          continue;
        }
        // The interior patches' records cast as the others' do: a layer's depth is its casters'
        // nearest, whatever their order.
        for (const index of CASCADES) {
          if ((mask & (1 << index)) !== 0) {
            casters.records[index].pushCopy(records, record);
          }
        }
      }
    }
    if (casters.items === null || casters.device !== device || casters.material !== material) {
      casters.items = this.#casterItems(device, state, material);
      casters.device = device;
      casters.material = material;
    }
    // The rocks laid out with the cascades each may cast into (plan R14, R14.T6.c).
    const rockCast = this.#rockCasting(
      state,
      set,
      clusters,
      rocks,
      camera,
      viewAxis,
      receivers,
      rendered,
    );
    // A cascade whose casters' inputs are all as at the view's last render of its layer, which it
    // rendered last, keeps its layer (plan R14, R14.T6.a); on the cluster path, as every R14 lever.
    const revisions = shadows.casters.revisions();
    const reuse = state.casterInputs;
    const reused: [boolean, boolean, boolean, boolean] = [false, false, false, false];
    if (this.#geometry.clusterPath) {
      reuse.start();
      this.#appendSharedInputs(reuse, state, input, set, camera, viewAxis, revisions);
      appendRockInputs(reuse, rockCast);
      const shared = reuse.shared();
      for (const index of CASCADES) {
        if (!rendered[index]) {
          continue;
        }
        reuse.start();
        reuse.word(shared);
        this.#appendCascadeCasters(reuse, device, state, index, clustered ? clusters : null);
        appendRockCascade(reuse, rockCast, index);
        if (revisions !== null && shadows.holds(state.farHolds, index) && reuse.unchanged(index)) {
          reused[index] = true;
        } else {
          reuse.rendered(index);
        }
      }
    } else {
      // The way back renders every cascade it draws, and the next frame on the path renders it too.
      reuse.forget();
    }
    // A reused cascade, as a held one, takes no cull pass and no pass.
    const dueOf = (index: CascadeIndex): boolean => rendered[index] && !reused[index];
    const due: readonly [boolean, boolean, boolean, boolean] = [
      dueOf(0),
      dueOf(1),
      dueOf(2),
      dueOf(3),
    ];
    if (clustered && reused.includes(true)) {
      const kept = due.reduce((bits, on, index) => (on ? bits : bits & ~(1 << index)), ~0);
      for (let record = 0; record < state.interior.count; record += 1) {
        clusters.inputs[2 * record] = (clusters.inputs[2 * record] ?? 0) & kept;
      }
    }
    if (clusters !== null && (clustered || clusters.overlay || clusters.litBase !== null)) {
      this.#cullClusters(device, state, clusters, input, clustered ? set : null, due);
    }
    // The rocks culled for the camera and into each cascade they cast into that the frame renders.
    if (rockCast !== null) {
      const cascadePasses = cascadePassesTurned(
        set,
        input.view.rotation.rows,
        rockCast.cull.viewAxis,
        1,
        this.#geometry.casterDepthCull,
      ).map((pass, index) =>
        due[index] === true && (rockCast.into[index] ?? 0) > 0 ? pass : null,
      );
      rockCast.view.cull(rockCast.pack, { ...rockCast.cull, cascades: cascadePasses });
      rockCast.plan.culled = true;
    }
    const items = casters.items;
    const casterBase = clustered ? clusters.casterBase : null;
    const passes = CASCADES.filter((index) => due[index]).map((index): DepthLayerPass => {
      const records = casters.records[index];
      resources.writeCasters(state.id, index, records);
      const cascade = set.cascades[index];
      const others = shadows.casters.draws(set, index, state.id);
      const count = records.count;
      const terrain: DrawItem[] = count > 0 ? [{ ...items[index], instanceCount: count }] : [];
      if (clusters !== null && casterBase !== null) {
        terrain.push(
          ...clusters.buckets.drawItems(
            index,
            clusters.mesh,
            casterBase,
            this.#geometry.casterStrideCap,
            clusters.finCasterBase,
          ),
        );
      }
      const rockDraws =
        rockCast === null ? [] : rockCast.view.casterDraws(index, rockCast.mesh, rockCast.base);
      return {
        label: TERRAIN_SHADOW_PASS_LABEL,
        layer: index,
        viewRotation: cascade.viewRotation,
        projection: cascade.projection,
        draws: [...terrain, ...rockDraws, ...others],
      };
    });
    shadows.renderCasters(state.farHolds, state.id, passes);
    if (plan !== null) {
      state.farHolds.commit(plan);
    }
    const drawn = (index: CascadeIndex): number => (due[index] ? casters.records[index].count : 0);
    const rocksIn = (index: CascadeIndex): number =>
      due[index] && rockCast !== null ? rockCast.into[index] : 0;
    return {
      passes,
      litMeshCasters: [drawn(0), drawn(1), drawn(2), drawn(3)],
      rockCasters: [rocksIn(0), rocksIn(1), rocksIn(2), rocksIn(3)],
      clustered,
      reused,
    };
  }

  /**
   * The rocks view `state` casts into `set` this frame (plan R14, R14.T6.c; `rocks`): each patch's
   * instances laid out with the cascades of those `rendered` its caster sphere is admitted to, as a
   * terrain patch's sphere is ({@link castsInto}, and T1.c's `receiversRefuse` where `receivers` is
   * given), in the body-fixed frame about `camera`; with their caster's draw base, of the view's
   * caster uniforms. `null` where `meshCasters` is off, the plan draws none, the frame draws no
   * cluster base (when no rock is drawn either), the rocks' caster is not made, or no instance is
   * laid out.
   */
  #rockCasting(
    state: ViewState,
    set: CascadeSet,
    clusters: ClusterPath | null,
    rocks: RockPlan | null,
    camera: Vec3,
    viewAxis: Vec3,
    receivers: ReadonlyArray<CascadeCullPass> | null,
    rendered: ReadonlyArray<boolean>,
  ): RockCast | null {
    const draw = rocks?.draw ?? null;
    const caster = rocks?.rocks.caster ?? null;
    if (
      rocks === null ||
      draw === null ||
      caster === null ||
      this.#geometry.meshCasters !== "cast" ||
      (clusters?.litBase ?? null) === null
    ) {
      return null;
    }
    const patches = draw.patches.map((patch) => {
      const { centreM, radiusM } = patch.casterSphere;
      const fromCamera = sub(centreM, camera);
      let cascades = 0;
      for (const index of CASCADES) {
        const culled = receivers?.[index] ?? null;
        if (
          rendered[index] === true &&
          castsInto(set, index, fromCamera, radiusM) &&
          (culled === null || !receiversRefuse(culled, viewAxis, fromCamera, radiusM))
        ) {
          cascades |= 1 << index;
        }
      }
      return { ...patch, cascades };
    });
    const view = this.#rockViewOf(state);
    const pack = view.pack({
      patches,
      meshes: rocks.rocks.meshes,
      cameraBodyFixedM: draw.cameraBodyFixedM,
      rotationRows: draw.cull.rotationRows,
      edgeWeight: draw.edgeWeight,
    });
    if (pack === null) {
      return null;
    }
    const into: [number, number, number, number] = [0, 0, 0, 0];
    for (let n = 0; n < pack.count; n += 1) {
      const passes = pack.inputs[2 * n] ?? 0;
      for (const index of CASCADES) {
        into[index] += (passes >>> (ROCK_CASCADE_PASS + index)) & 1;
      }
    }
    let base = rocks.rocks.casterBases.get(state.casterUniforms);
    if (base?.material !== caster) {
      base = {
        material: caster,
        offsetFromCameraM: ZERO_OFFSET,
        uniforms: state.casterUniforms,
        textures: {},
      };
      rocks.rocks.casterBases.set(state.casterUniforms, base);
    }
    return {
      plan: rocks,
      view,
      pack,
      into,
      cull: draw.cull,
      base,
      mesh: rocks.rocks.mesh,
      revision: rocks.rocks.meshes.revision,
    };
  }

  /**
   * Appends the caster inputs every cascade of view `state`'s frame shares to `reuse` (plan R14,
   * R14.T6.a): every cascade's matrices, splits, reach and slack and the light basis (T1.c's cull
   * of each reads its nearer one's), the caster uniforms, the body's rotation and the camera's place
   * and view axis in `f64`, the geometry settings, the contacts, and the other casters (their
   * registry's version and each one's revision).
   */
  #appendSharedInputs(
    reuse: CascadeReuse,
    state: ViewState,
    input: TerrainViewFrameInput,
    set: CascadeSet,
    camera: Vec3,
    viewAxis: Vec3,
    revisions: ReadonlyArray<number> | null,
  ): void {
    for (const cascade of set.cascades) {
      reuse.f32(cascade.viewRotation);
      reuse.f32(cascade.projection);
      reuse.f64(cascade.nearM);
      reuse.f64(cascade.farM);
      reuse.f64(cascade.fadeStartM);
      reuse.f64(cascade.radiusM);
      reuse.f64(cascade.texelM);
      reuse.f64(cascade.depthNearM);
      reuse.f64(cascade.depthFarM);
      reuse.f64(cascade.holdSlackM);
    }
    reuse.xyz(set.basis.x);
    reuse.xyz(set.basis.y);
    reuse.xyz(set.basis.z);
    reuse.xyz(camera);
    reuse.xyz(viewAxis);
    const [r0, r1, r2] = input.view.rotation.rows;
    reuse.xyz(r0);
    reuse.xyz(r1);
    reuse.xyz(r2);
    const uniforms = state.casterUniforms;
    reuse.f32(uniforms.bodyRotation);
    reuse.f32(uniforms.cameraBodyFixedM);
    reuse.f32(uniforms.atlas);
    const geometry = this.#geometry;
    reuse.word(geometry.casterStrideCap);
    reuse.word(geometry.farCascadeRate);
    reuse.word(OVERLAY_DEPTH_WORD[geometry.overlayDepth]);
    reuse.word(geometry.clusterPath ? 1 : 0);
    reuse.word(geometry.casterDepthCull ? 1 : 0);
    reuse.word(geometry.litClusters ? 1 : 0);
    reuse.word(geometry.figureClusters ? 1 : 0);
    reuse.word(geometry.hullClusters ? 1 : 0);
    reuse.word(geometry.wireClusters ? 1 : 0);
    reuse.word(geometry.finClusters ? 1 : 0);
    reuse.word(geometry.meshCasters === "cast" ? 1 : 0);
    reuse.f64(geometry.pageBytes);
    reuse.f64(geometry.meshTolerancePx.camera);
    reuse.f64(geometry.meshTolerancePx.wireframeOccluder);
    reuse.bytes(state.contacts.bytes());
    reuse.word(this.#shadows?.casters.version ?? 0);
    for (const revision of revisions ?? []) {
      reuse.f64(revision);
    }
  }

  /**
   * Appends cascade `index`'s casters this frame to `reuse` (plan R14, R14.T6.a): each of its
   * lit-mesh caster records ({@link appendCasterRecord}), and on `clusters`' path each interior
   * record its cull takes, by its index, with its cull input; each list after its count.
   */
  #appendCascadeCasters(
    reuse: CascadeReuse,
    device: Device,
    state: ViewState,
    index: CascadeIndex,
    clusters: ClusterPath | null,
  ): void {
    const versions = device.slotVersions;
    const records = state.casters?.records[index];
    reuse.word(records?.count ?? 0);
    if (records !== undefined) {
      const words = records.words;
      for (let record = 0; record < records.count; record += 1) {
        appendCasterRecord(reuse, words, record, versions);
      }
    }
    if (clusters === null) {
      return;
    }
    const interior = state.interior;
    const words = interior.words;
    const bit = 1 << index;
    reuse.word(interior.count);
    for (let record = 0; record < interior.count; record += 1) {
      if (((clusters.inputs[2 * record] ?? 0) & bit) !== 0) {
        reuse.word(record);
        appendCasterRecord(reuse, words, record, versions);
        reuse.word(clusters.inputs[2 * record + 1] ?? 0);
        // An edge bake's stand-in's classes, a side run left to its sibling among them (R14.T3.c's
        // edge stand-ins), which its words do not hold.
        reuse.word((clusters.inputs[2 * record] ?? 0) & TERRAIN_INPUT_STAND_IN_BITS);
      }
    }
  }

  /**
   * View `state`'s cluster path this frame (plan R14, R14.T1.b and T1.e): its buckets, cull inputs
   * and their staging, the cluster mesh, the bucket draws' shared parts of the casters, where the
   * cluster caster is made, and of the overlay's depth, where the cluster depth is made and the
   * overlay takes its depth from the cluster path, and the cull's kernel; `null` where the lever is
   * off, the kernel not made, the layout holds no clusters or the frame has no interior records,
   * when the interior patches cast by the lit mesh and the overlay redraws every draw. Each
   * interior record's cull input is its level's largest vertex spacing, its passes none until the
   * casters' or the overlay's mark them. An edge patch's record on the path (plan R14, R14.T1.g)
   * takes {@link FIN_ERROR_UNIT_M} as its unit, so that it casts at stride 1, and a record whose
   * heights fade (R10.T16.i), or a sub-patch, `CULL_INPUT_WHOLE`, so that the cull keeps its every
   * cluster ({@link ViewState.interiorWhole}); where
   * the frame holds an edge patch, the may-discard buckets' draws' shared parts come too.
   */
  #clusterPath(device: Device, state: ViewState, forms: LitForms): ClusterPath | null {
    const { resources } = device;
    const kernel = device.cullKernel;
    const mesh = resources.clusterMesh;
    const interior = resources.viewBuffers(state.id).interior;
    if (
      !this.#geometry.clusterPath ||
      kernel === null ||
      mesh === null ||
      interior === null ||
      state.interior.count === 0
    ) {
      return null;
    }
    const buffers = resources.clusterBuffers(state.id);
    const heights = resources.field("heights");
    const surveyMask = resources.field("survey-mask");
    if (buffers === null || heights === null || surveyMask === null) {
      return null;
    }
    const slots = resources.layout.slots.slotCount;
    const clusters = (state.clusters ??= {
      inputs: new Uint32Array(2 * slots),
      passes: new ArrayBuffer(MAX_CULL_PASSES * CULL_PASS_BYTES),
      params: new ArrayBuffer(CULL_PARAMS_BYTES),
      hzb: new ArrayBuffer(HZB_PARAMS_BYTES),
      clearedHistory: null,
      casterBase: null,
      overlayBase: null,
      litBase: null,
      litBeside: null,
      finLitBase: null,
      finCasterBase: null,
      finDepthBase: null,
      idBase: null,
      resolveDraw: null,
      resolveBeside: null,
      device: null,
      stats: null,
      over: null,
    });
    if (clusters.device !== device) {
      clusters.casterBase = null;
      clusters.overlayBase = null;
      clusters.litBase = null;
      clusters.litBeside = null;
      clusters.finLitBase = null;
      clusters.finCasterBase = null;
      clusters.finDepthBase = null;
      clusters.idBase = null;
      clusters.resolveDraw = null;
      clusters.resolveBeside = null;
      clusters.device = device;
    }
    const offsets = resources.field("offsets");
    const storageBuffers: Readonly<Record<string, BufferHandle>> = {
      heights,
      slots: resources.slotRecords,
      instances: interior.instances,
      contacts: resources.viewBuffers(state.id).contacts,
      surveyMask,
      clusterLists: buffers.buckets.lists,
      ...(offsets === null ? {} : { offsets }),
    };
    const baseOf = (
      material: MaterialHandle | null,
      held: BucketDrawBase | null,
    ): BucketDrawBase | null =>
      material === null
        ? null
        : held?.material === material
          ? held
          : {
              material,
              offsetFromCameraM: ZERO_OFFSET,
              uniforms: state.casterUniforms,
              textures: {},
              storageBuffers,
            };
    clusters.casterBase = baseOf(device.clusterShadowMaterial, clusters.casterBase);
    clusters.overlayBase = baseOf(device.clusterDepthMaterial, clusters.overlayBase);
    clusters.finCasterBase = baseOf(device.finShadowMaterial, clusters.finCasterBase);
    clusters.finDepthBase = baseOf(device.finDepthMaterial, clusters.finDepthBase);
    // With the camera's strides the overlay's depth takes its own pass at stride 1, whatever
    // `overlayDepth` says: the lit pass's strided clusters would move its marks (plan R14, R14.T3.c).
    const overlay =
      (this.#geometry.overlayDepth !== "redraw" || this.#stridesOn()) &&
      clusters.overlayBase !== null &&
      device.depthMaterial !== null;
    // The lit pass on the cluster path (plan R14, R14.T2.a): its form, the compaction and the cluster
    // depth made, and the interior draw it stands in for, of this frame's records.
    const beside = state.interiorDraw;
    const litForm = forms.cluster;
    const lit =
      this.#geometry.litClusters &&
      litForm !== null &&
      device.compactKernel !== null &&
      clusters.overlayBase !== null &&
      beside !== null &&
      beside.storageBuffers?.["instances"] === interior.instances;
    if (lit && (clusters.litBeside !== beside || clusters.litBase?.material !== litForm)) {
      const { mesh: _mesh, indirect: _indirect, instanceCount: _count, ...shared } = beside;
      clusters.litBase = {
        ...shared,
        material: litForm,
        storageBuffers: { ...beside.storageBuffers, clusterLists: buffers.buckets.lists },
      };
      clusters.litBeside = beside;
    }
    // The edge patches' may-discard buckets draw by the lit base with the fin form (R14.T1.g).
    const litBase = clusters.litBase;
    const finForm = forms.fin;
    if (
      litBase !== null &&
      finForm !== null &&
      (clusters.finLitBase?.material !== finForm ||
        clusters.finLitBase.storageBuffers !== litBase.storageBuffers)
    ) {
      clusters.finLitBase = { ...litBase, material: finForm };
    }
    // The visibility buffer's ID raster draws the lit pass's opaque buckets by the lit base with
    // its own form (plan R14, R14.T2.c).
    const idForm = device.idRaster?.material ?? null;
    if (
      litBase !== null &&
      idForm !== null &&
      (clusters.idBase?.material !== idForm ||
        clusters.idBase.storageBuffers !== litBase.storageBuffers)
    ) {
      clusters.idBase = { ...litBase, material: idForm };
    }
    // Its resolve of the lit pass's pixels (plan R14, R14.T2.d): the lit base's uniforms and
    // textures with the resolve's own beside them, over the full-screen triangle.
    const resolveForm = forms.resolve;
    const screen = resources.screenMesh;
    const frameTexture = resolveForm === null ? null : resources.resolveFrame(state.id);
    if (
      litBase !== null &&
      resolveForm !== null &&
      screen !== null &&
      frameTexture !== null &&
      (clusters.resolveDraw?.material !== resolveForm ||
        clusters.resolveBeside !== litBase ||
        clusters.resolveDraw.textures[RESOLVE_FRAME_TEXTURE] !== frameTexture)
    ) {
      clusters.resolveDraw = {
        ...litBase,
        mesh: screen,
        material: resolveForm,
        uniforms: {
          ...litBase.uniforms,
          ...resolveUniforms(buffers.buckets, this.#engine.capabilities.subpixelBits),
        },
        textures: { ...litBase.textures, [RESOLVE_FRAME_TEXTURE]: frameTexture },
      };
      clusters.resolveBeside = litBase;
    }
    const radiusM = this.#planet.figure.equatorialRadiusM;
    const drawSet = this.#selected?.drawSet;
    let fins = false;
    for (let record = 0; record < state.interiorDrawn.length; record += 1) {
      const drawnIndex = state.interiorDrawn[record];
      const patch = drawnIndex === undefined ? undefined : drawSet?.patches[drawnIndex]?.patch;
      // An edge patch casts at stride 1, as by its lit mesh (R14.T1.g).
      const fin = state.interiorFins[record] === true;
      fins ||= fin;
      // A record whose patch the draw set no longer holds enters no pass; one whose heights fade,
      // or a sub-patch, is kept whole by each it enters (R10.T16.i).
      const whole = state.interiorWhole[record] === true ? CULL_INPUT_WHOLE : 0;
      // An edge bake's stand-in's classes (R14.T3.c's edge stand-ins).
      const standIn = state.interiorStandIns[record] ?? 0;
      clusters.inputs[2 * record] =
        patch === undefined
          ? 0
          : ((overlay ? OVERLAY_PASS_BIT : 0) | (lit ? LIT_PASS_BIT : 0) | whole | standIn) >>> 0;
      clusters.inputs[2 * record + 1] = f32Bits(
        patch === undefined
          ? 0
          : fin
            ? FIN_ERROR_UNIT_M
            : vertexSpacing(radiusM, patch.key.level).maxM,
      );
    }
    return {
      buckets: buffers.buckets,
      cullInputs: buffers.cullInputs,
      inputs: clusters.inputs,
      mesh,
      casterBase: clusters.casterBase,
      overlayBase: overlay ? clusters.overlayBase : null,
      depthBase: clusters.overlayBase,
      overlay,
      kernel,
      litBase: lit ? clusters.litBase : null,
      marks: buffers.marks,
      tallies: buffers.tallies,
      compact: device.compactKernel,
      history: buffers.history,
      noPyramid: buffers.noPyramid,
      finLitBase: lit && fins ? clusters.finLitBase : null,
      finCasterBase: fins ? clusters.finCasterBase : null,
      finDepthBase: fins ? clusters.finDepthBase : null,
      idBase: lit && device.idRaster !== null ? clusters.idBase : null,
      resolveDraw: lit && forms.resolve !== null ? clusters.resolveDraw : null,
    };
  }

  /**
   * Whether the geometry asks the lit pass's triangle budget (plan R14, R14.T3.e): the cluster path,
   * its lit pass on it and `terrainBudget` `triangles`, in the lit style.
   */
  #triangleBudgetOn(): boolean {
    const geometry = this.#geometry;
    return (
      this.#shading === "lit" &&
      geometry.clusterPath &&
      geometry.litClusters &&
      geometry.terrainBudget === "triangles"
    );
  }

  /**
   * The lit pass's triangle budget for `views` (plan R14, R14.T3.e): its setting's
   * {@link TERRAIN_TRIANGLE_BUDGET}, its patches' strides reckoned from their bakes' largest errors
   * at each view's slewed τ′, as its strides are drawn this frame, its τ before a selection, where the
   * camera strides are on, and at stride 1 where they are off.
   */
  #triangleBudget(views: ReadonlyArray<PassSelectionView>): TriangleBudget {
    const device = this.#device;
    const table = device.largestStrideErrors;
    // Strided only where the lit pass last drew strides on the cluster path: before its forms are
    // made, or while one is made again, every patch and stand-in draws by the lit mesh, whole.
    const strides = this.#stridesOn() && this.#stridesDrawn;
    const morph = device.morph;
    return {
      maxTriangles: TERRAIN_TRIANGLE_BUDGET[this.#setting],
      bandFraction: STRIDE_BAND_FRACTION,
      // The camera closes at most this share of the nearest non-finest patch's distance, and so of
      // each one's, before the next selection (`#due`).
      moveFraction: RESELECT_MOVE_FRACTION,
      tolerancesPx: views.map((view) => this.#views.get(view.id)?.bandTauPx ?? view.bandTauPx),
      strideErrorsM: (key) => (strides ? table.get(key) : undefined),
      // A fade's record kept whole at stride 1, a whole patch's (R10.T16.i).
      fadingTriangles: (key, resident) =>
        morph.fadesOver(key, resident) ? PATCH_LIT_TRIANGLES[0] : 0,
    };
  }

  /**
   * Whether the geometry asks the lit pass's camera strides (plan R14, R14.T3.c): the cluster path,
   * its lit pass on it and `strides` measured, in the lit style.
   */
  #stridesOn(): boolean {
    const geometry = this.#geometry;
    return (
      this.#shading === "lit" &&
      geometry.clusterPath &&
      geometry.litClusters &&
      geometry.strides === "measured"
    );
  }

  /**
   * View `state`'s strides this frame (plan R14, R14.T3.c; the shared bands, `clusters/strides.ts`'
   * remarks): each patch of `drawSet` it draws (`mask`'s views) its scale at its bands' τ′ ({@link
   * ViewState.bandTauPx}, Design note 3's reached at most {@link BAND_SLEW_PER_STEP} a step, as the
   * morph bands are, so that a jump of the budget's τ′ re-morphs no stride at once; lean,
   * 2026-11-04) over its viewport's px per radian, W ÷ (2 tan(fov_h ÷
   * 2)) as `screenSpaceErrorPx` takes it, none for an unmeasured bake, nor for a sub-patch but where
   * the stand-ins' masks stride (`GeometrySettings.standInStrides` `all`), when it takes its slot's
   * patch's, a mask's (`#write`); and its patches' edges' shared bands over them, the area each
   * draws at the level it draws it, beside a patch that is not measured (a sub-patch among them)
   * the larger of its own need and its level's largest error's (`StrideEdges`); and the onsets of
   * its whole patches' holds at k = 0 (`holds`, the draw set's), faded (`StrideHoldFades`).
   */
  #sharedStridesOf(
    device: Device,
    state: ViewState,
    input: TerrainViewFrameInput,
    drawSet: DrawSet,
    mask: number,
    holds: ArrayLike<number>,
  ): void {
    const { viewport, fovXRad } = input.view;
    const pxPerRad = viewport.widthPx / (2 * Math.tan(fovXRad / 2));
    const toleranceRad = (state.bandTauPx ?? state.targetTauPx ?? 0) / pxPerRad;
    const scales = state.strideScales;
    scales.length = drawSet.count;
    const masks = this.#geometry.standInStrides === "all";
    const patches: StrideEdgePatch[] = [];
    const largest = new Map<number, [number, number, number]>();
    for (let n = 0; n < drawSet.count; n += 1) {
      const drawn = drawSet.patches[n];
      scales[n] = null;
      state.strideAt[n] = -1;
      if (drawn === undefined || ((drawSet.views[n] ?? 0) & mask) === 0) {
        continue;
      }
      const { patch, within } = drawn;
      const errors = device.residents.get(drawn.keyString)?.strideErrors ?? null;
      const level = patch.key.level;
      const scale =
        (within === null || masks) && errors !== null
          ? patchStrideScale(this.#planet, level, toleranceRad)
          : null;
      scales[n] = scale;
      state.strideAt[n] = patches.length;
      // A sub-patch shares no edge with the patches beside it, as one unmeasured.
      const measured = within === null ? scale : null;
      patches.push({
        key: within ?? patch.key,
        level,
        measured:
          measured === null || errors === null
            ? null
            : { scale: measured, clusterErrors: errors.clusterErrors },
      });
      if (measured !== null && errors !== null) {
        const most = largest.get(level) ?? [0, 0, 0];
        // Each of e₂, e₄ and e₈ in turn, with no closure made a patch (lane perf-long-tasks-5b).
        const largestM = errors.largestM;
        for (let l = 0; l < largestM.length; l += 1) {
          most[l] = Math.max(most[l] ?? 0, largestM[l] ?? 0);
        }
        largest.set(level, most);
      }
    }
    state.strideEdges.update(patches, (level) => largest.get(level) ?? null);
    // Each measured patch's holds at k = 0 switching on fade in (`StrideHoldFades`).
    for (let n = 0; n < drawSet.count; n += 1) {
      const at = state.strideAt[n] ?? -1;
      const drawn = drawSet.patches[n];
      state.strideHoldWords[n] =
        at < 0 || drawn === undefined || drawn.within !== null || scales[n] === null
          ? 0
          : state.strideHoldFades.fade(
              drawn.keyString,
              (holds[n] ?? 0) & 0xf,
              state.strideEdges.edgesOf(at),
              input.nowMs,
            );
    }
    state.strideHoldFades.sweep();
  }

  /**
   * Whether `patch` may lie in the forced region about `contacts` (Design note 10): its bounding
   * sphere within a contact's forced radius ({@link forcedRadiusM}) of it, which holds every patch
   * whose box is (`inForcedRegion`'s rule) and so every cluster within a contact's held
   * radius and its ramp.
   */
  #nearContact(
    patch: { readonly originM: Vec3; readonly boundingRadiusM: number },
    contacts: ReadonlyArray<GroundContact>,
    patchM: number,
  ): boolean {
    for (let n = 0; n < contacts.length; n += 1) {
      const contact = contacts[n];
      if (
        contact !== undefined &&
        distance(patch.originM, contact.positionM) - patch.boundingRadiusM <=
          forcedRadiusM(contact, patchM)
      ) {
        return true;
      }
    }
    return false;
  }

  /**
   * Whether view `state`'s lit frame on `device` would draw its interior patches through the lit
   * pass's cluster path with `forms` (plan R14, R14.T2.a): what `#clusterPath` and `#writeLit` need
   * of the geometry, the forms, the kernels, the cluster depth, the mesh, the records and the view's
   * buffers, but this frame's records and draw.
   */
  #litClustersReady(device: Device, state: ViewState, forms: LitForms): boolean {
    const { resources } = device;
    return (
      this.#geometry.clusterPath &&
      this.#geometry.litClusters &&
      forms.interior !== null &&
      forms.cluster !== null &&
      device.cullKernel !== null &&
      device.compactKernel !== null &&
      device.clusterDepthMaterial !== null &&
      resources.clusterMesh !== null &&
      resources.clusterRecords !== null &&
      resources.interiorMesh !== null &&
      resources.viewBuffers(state.id).interior !== null &&
      resources.field("heights") !== null &&
      resources.field("survey-mask") !== null
    );
  }

  /**
   * Whether view `state`'s lit frame on `device` draws its edge patches through the cluster path
   * beside the interior patches (plan R14, R14.T1.g; `GeometrySettings.finClusters`): the lit pass's
   * interior patches draw through it ({@link TerrainPass}'s `#litClustersReady`), and every fin
   * form a pass of the frame draws by is made, the lit form of `forms`, the overlay's depth, and,
   * where the interior patches cast by clusters, the caster; so that each record the frame writes to
   * the path is drawn by every pass it enters, as its lit mesh would be. Else they draw by the lit
   * mesh.
   */
  #finsDrawn(device: Device, state: ViewState, forms: LitForms): boolean {
    return (
      this.#geometry.finClusters &&
      this.#litClustersReady(device, state, forms) &&
      forms.fin !== null &&
      device.finDepthMaterial !== null &&
      (device.clusterShadowMaterial === null || device.finShadowMaterial !== null)
    );
  }

  /**
   * Culls view `state`'s interior patches' clusters into its buckets (plan R14, R14.T1.b–e): writes
   * each record's cull input, as the casters and the overlay marked them, `set`'s cascades as the
   * cull's first four passes, up to `casterStrideCap` and with their receivers' cull where
   * `casterDepthCull` is on, and where the overlay takes its depth from the cluster path its camera's
   * frustum as the fifth, at stride 1, and the dispatch's parameters; clears the buckets and
   * dispatches the cull, a workgroup a record, its submission before the caster passes' and the
   * overlay's; and, behind the measurement switch, samples the buckets' counts.
   *
   * @param set - The cascades the frame casts into on the cluster path, or `null` for none.
   * @param due - The cascades of `set` the frame renders: by default those the view's plan does
   *   not hold (plan R14, R14.T6.b), and less those it reuses (R14.T6.a).
   */
  #cullClusters(
    device: Device,
    state: ViewState,
    clusters: ClusterPath,
    input: TerrainViewFrameInput,
    set: CascadeSet | null,
    due: ReadonlyArray<boolean> = state.farPlan?.rendered ?? ALL_CASCADES_RENDERED,
  ): void {
    const { resources } = device;
    const held = state.clusters;
    const interior = resources.viewBuffers(state.id).interior;
    const records = resources.clusterRecords;
    if (held === null || interior === null || records === null) {
      return;
    }
    const engine = this.#engine;
    const count = state.interior.count;
    const [r0, r1, r2] = input.view.rotation.rows;
    const viewAxis = viewAxisOf(input.view.orientation);
    const { casterStrideCap, casterDepthCull } = this.#geometry;
    // A far cascade the frame holds (plan R14, R14.T6.b), or one it reuses (R14.T6.a), takes none.
    const cascades: ReadonlyArray<CullPass | null> =
      set === null
        ? [null, null, null, null]
        : cascadePassesTurned(
            set,
            input.view.rotation.rows,
            viewAxis,
            casterStrideCap,
            casterDepthCull,
          ).map((pass, index) => (due[index] === true ? pass : null));
    const strides = this.#stridesOn();
    const early = this.#earlyOcclusion(state, held, clusters, input);
    // Where the strides are on the lit pass counts its strides past the view's τ′ (R14.T3.e).
    const overRad = this.#overCounting() ? this.#overToleranceRad(state, input) : 0;
    const litPass = clusters.litBase !== null ? this.#litCullPass(input, strides, overRad) : null;
    const passes: Array<CullPass | null> = [
      ...cascades,
      clusters.overlay ? this.#overlayCullPass(input) : null,
      litPass === null || early === null ? litPass : { ...litPass, occlusion: "early" },
    ];
    while (passes.length > CASCADES.length && passes.at(-1) === null) {
      passes.pop();
    }
    const { buckets } = clusters;
    packCullPasses(
      passes,
      passes.map((_, index) => buckets.place(index)),
      held.passes,
    );
    const params: CullParams = {
      rotationColumns: [
        { x: r0.x, y: r1.x, z: r2.x },
        { x: r0.y, y: r1.y, z: r2.y },
        { x: r0.z, y: r1.z, z: r2.z },
      ],
      instances: count,
      instanceWords: INSTANCE_RECORD_BYTES / 4,
      clustersPerPage: TERRAIN_PAGE_CLUSTERS,
      passes: passes.length,
      templateOffsets: buckets.templateOffsets,
      templateCapacities: buckets.capacities,
      viewAxis,
      firstShape: CLUSTER_SHAPE_CODE["terrain-block"],
      discardTemplates: TERRAIN_DISCARD_TEMPLATES,
      ...(overRad > 0 ? { overWord: buckets.overWord } : {}),
    };
    packCullParams(params, held.params);
    // The first dispatch's pyramid is none: only a late pass reads it (R14.T3.d).
    packHzbParams(null, held.hzb);
    engine.writeBuffer(clusters.cullInputs, 0, clusters.inputs.subarray(0, 2 * count));
    buckets.clear();
    const buffers: Readonly<Record<string, BufferHandle>> = {
      instance_words: interior.instances,
      cull_inputs: clusters.cullInputs,
      records,
      lists: buckets.lists,
      args: buckets.args,
      marks: clusters.marks,
      // No terrain record is a DAG's: the plain kernel's LOD spheres are its records, unread, and
      // the occlusion's variant takes none (R14.T3.d).
      ...(this.#cullOccludes ? { history: clusters.history } : { lods: records }),
    };
    engine.dispatch(
      clusters.kernel,
      {
        uniforms: {
          params: new Uint32Array(held.params),
          passes: new Uint32Array(held.passes),
          ...(this.#cullOccludes ? { hzb: new Uint32Array(held.hzb) } : {}),
        },
        buffers: this.#cullOccludes ? { ...buffers, pyramid: clusters.noPyramid } : buffers,
        sampled: {},
        storage: {},
      },
      [count, 1, 1],
      TERRAIN_CLUSTER_CULL_LABEL,
    );
    if (clusters.litBase !== null && clusters.compact !== null) {
      this.#compactLitPass(clusters, clusters.compact, count, CLUSTER_LIT_PASS);
    }
    if (litPass !== null && early !== null) {
      // The rest of the lit pass's clusters wait for the first raster's depth (R14.T3.d).
      state.late = {
        device,
        clusters,
        pass: { ...litPass, occlusion: "late" },
        params,
        buffers,
        count,
        axes: hzbAxesOf(input.view.orientation),
        occlusion: early,
        cap: strides ? 8 : 1,
      };
      return;
    }
    this.#sampleClusters(state, buckets, overRad > 0);
  }

  /**
   * Samples view `state`'s buckets' counts into its counters, behind the measurement switch, and,
   * where the cull counted them (`over`), its strides past τ′ every frame (plan R14, R14.T3.e).
   */
  #sampleClusters(state: ViewState, buckets: ClusterBuckets, over: boolean): void {
    const held = state.clusters;
    if (held === null) {
      return;
    }
    if (over) {
      held.over ??= new ClusterOverCounts(this.#engine, `terrain clusters (${state.id})`);
      held.over.sample(buckets);
    }
    if (!this.#measuring) {
      return;
    }
    held.stats ??= new ClusterStats(this.#engine, `terrain clusters (${state.id})`);
    held.stats.sample(buckets, TERRAIN_CLUSTER_MESH.templates, CLUSTER_PASS_NAMES);
  }

  /**
   * Whether the lit pass's cull counts its strides drawn past τ′ (plan R14, R14.T3.e;
   * `clusters/overCount.ts`): wherever the camera strides are on, whatever `terrainBudget` says
   * (research-leans-42), but on the low setting, which states `TERRAIN: DETAIL LIMITED` wherever it
   * draws lit terrain (R05 Design note 26), so that its weakest target reads nothing back a frame
   * for a line it shows anyway.
   */
  #overCounting(): boolean {
    return (
      this.#stridesOn() &&
      !(this.#setting === "low" && TERRAIN_SHADING_TRAITS[this.#shading].coarserOnLow)
    );
  }

  /**
   * View `state`'s τ′ over its px per radian, the tolerance its strides past which the cull counts
   * (plan R14, R14.T3.e): Design note 3's, the unslewed `effectiveTauPx` of its last selection, which
   * its morph bands and strides reach a step at a time; 0 before one.
   */
  #overToleranceRad(state: ViewState, input: TerrainViewFrameInput): number {
    const { viewport, fovXRad } = input.view;
    const tauPx = state.targetTauPx ?? 0;
    return tauPx > 0 ? (2 * Math.tan(fovXRad / 2) * tauPx) / viewport.widthPx : 0;
  }

  /**
   * View `state`'s strides drawn past τ′ in its last counted frame, the lit pass's and its late
   * pass's together (plan R14, R14.T3.e), 0 before a count came back.
   */
  #overCount(state: ViewState): number {
    const latest = state.clusters?.over?.latest() ?? null;
    return latest === null
      ? 0
      : (latest[CLUSTER_LIT_PASS] ?? 0) + (latest[CLUSTER_LIT_LATE_PASS] ?? 0);
  }

  /**
   * The occlusion view `state`'s lit pass takes its early pass for this frame (plan R14, R14.T3.d):
   * `input`'s, where `GeometrySettings.occlusion` is `hzb` on the lit pass's cluster path; else
   * `null`. Where the view's last frame's visibility no longer holds (the renderer's word for it, a
   * pyramid the view did not draw its last early pass for, or one built since the view's last late
   * pass: a frame the view did not draw), it is cleared first, so that the early pass draws nothing.
   */
  #earlyOcclusion(
    state: ViewState,
    held: ViewClusters,
    clusters: ClusterPath,
    input: TerrainViewFrameInput,
  ): FrameOcclusion | null {
    const occlusion = input.occlusion;
    if (
      occlusion === undefined ||
      clusters.litBase === null ||
      clusters.compact === null ||
      !this.#cullOccludes ||
      !this.#occlusionOn()
    ) {
      return null;
    }
    if (
      occlusion.fresh ||
      state.occlusionPyramid !== occlusion.pyramid ||
      state.occlusionBuilds !== occlusion.pyramid.builds
    ) {
      const slots = this.#device.resources.layout.slots.slotCount;
      held.clearedHistory ??= new Uint8Array(slots * CLUSTER_HISTORY_SLOT_BYTES);
      this.#engine.writeBuffer(clusters.history, 0, held.clearedHistory);
    }
    state.occlusionPyramid = occlusion.pyramid;
    return occlusion;
  }

  /**
   * Whether the geometry asks the two-pass occlusion (plan R14, R14.T3.d): the cluster path, its lit
   * pass on it and `occlusion` `hzb`, in the lit style.
   */
  #occlusionOn(): boolean {
    const geometry = this.#geometry;
    return (
      this.#shading === "lit" &&
      geometry.clusterPath &&
      geometry.litClusters &&
      geometry.occlusion === "hzb"
    );
  }

  /**
   * View `id`'s late draws this frame (plan R14, R14.T3.d; `clusters/hzb.ts`): where its frame's
   * draws took the two-pass occlusion's early pass ({@link TerrainFrameInput.occlusion}), the cull's
   * late pass against the pyramid its renderer built from the first raster's depth (none, where it
   * built none: then nothing is refused), the stable compaction into the late pass's buckets, and
   * their draws, in the lit pass's order, which the renderer draws after the first raster, loading
   * its colour and depth; none otherwise. Call it once a view-frame, after the pyramid's build and
   * before the view's next {@link TerrainPass.drawFor}.
   *
   * @param byIds - Whether the frame draws the view's terrain by the visibility buffer, which its
   *   frame's {@link TerrainViewFrame.visibility} offered (plan R14, R14.T2.d): then its draws are
   *   the late pass's opaque buckets by the ID form, which the renderer draws into the view's IDs
   *   after the first raster, loading them and its depth, the late pass's may-discard buckets being
   *   among that frame's forward draws; none where the ID form is not made.
   */
  lateDrawFor(id: TerrainViewId, byIds = false): ReadonlyArray<DrawItem> {
    const state = this.#views.get(id);
    const late = state?.late ?? null;
    if (state === undefined || late === null) {
      return NO_DRAWS;
    }
    state.late = null;
    if (this.#faulted || this.#disposed || late.device !== this.#device) {
      return NO_DRAWS;
    }
    try {
      return this.#drawLate(state, late, byIds);
    } catch (error: unknown) {
      if (error instanceof EngineUnavailable) {
        return NO_DRAWS;
      }
      throw error;
    }
  }

  /**
   * {@link TerrainPass.lateDrawFor}'s dispatches and draws of view `state`'s late pass `late`, by
   * the ID form where `byIds`.
   */
  #drawLate(state: ViewState, late: LatePass, byIds: boolean): ReadonlyArray<DrawItem> {
    const held = state.clusters;
    const { clusters } = late;
    const { buckets } = clusters;
    const litBase = clusters.litBase;
    if (held === null || litBase === null || clusters.compact === null) {
      return NO_DRAWS;
    }
    const frame = late.occlusion.pyramid.frame;
    packHzbParams(
      frame === null
        ? null
        : { levels: frame.levels, size: frame.size, projection: frame.projection, axes: late.axes },
      held.hzb,
    );
    // In the lit pass's place of the dispatch, whose bit each record's cull input holds, its
    // buckets the late pass's.
    const passes: Array<CullPass | null> = Array.from({ length: CLUSTER_LIT_PASS + 1 }, (_, n) =>
      n === CLUSTER_LIT_PASS ? late.pass : null,
    );
    packCullPasses(
      passes,
      passes.map((_, index) =>
        buckets.place(index === CLUSTER_LIT_PASS ? CLUSTER_LIT_LATE_PASS : index),
      ),
      held.passes,
    );
    packCullParams({ ...late.params, passes: passes.length }, held.params);
    this.#engine.dispatch(
      clusters.kernel,
      {
        uniforms: {
          params: new Uint32Array(held.params),
          passes: new Uint32Array(held.passes),
          hzb: new Uint32Array(held.hzb),
        },
        buffers: { ...late.buffers, pyramid: frame?.buffer ?? clusters.noPyramid },
        sampled: {},
        storage: {},
      },
      [late.count, 1, 1],
      TERRAIN_CLUSTER_CULL_LABEL,
    );
    this.#compactLitPass(clusters, clusters.compact, late.count, CLUSTER_LIT_LATE_PASS);
    state.occlusionBuilds = late.occlusion.pyramid.builds;
    state.lastLate = true;
    this.#sampleClusters(state, buckets, (late.params.overWord ?? 0) > 0);
    let draws: ReadonlyArray<DrawItem>;
    if (byIds) {
      const idMesh = this.#idMeshOf(late.device, clusters);
      draws =
        idMesh === null || clusters.idBase === null
          ? NO_DRAWS
          : buckets.drawItems(CLUSTER_LIT_LATE_PASS, idMesh, clusters.idBase, late.cap, null);
    } else {
      draws = buckets.drawItems(
        CLUSTER_LIT_LATE_PASS,
        clusters.mesh,
        litBase,
        late.cap,
        clusters.finLitBase,
      );
    }
    // By the still forms where the frame's early draws took them (R10.T16.i).
    return state.lateStill ? draws.map((draw) => stillDrawOf(late.device, draw)) : draws;
  }

  /**
   * The mesh `device`'s ID raster draws `clusters`' buckets by (plan R14, R14.T2.c; Design note 6):
   * the cluster mesh on the `primitive_index` path, else its de-indexed form, `null` where it is not
   * made.
   */
  #idMeshOf(device: Device, clusters: ClusterPath): MeshHandle | null {
    return device.idRaster?.primitive === true ? clusters.mesh : device.resources.clusterIdMesh;
  }

  /**
   * Writes the lit pass's buckets, or the occlusion's late pass's (R14.T3.d), from the cull's marks
   * in the draw set's order (plan R14, R14.T2.a; `clusters/compact.ts`): the count, the scan and the
   * scatter, three dispatches over `count` interior records, each submitted after the cull's and
   * before the pass's draws.
   */
  #compactLitPass(clusters: ClusterPath, kernel: ComputeHandle, count: number, pass: number): void {
    const { buckets } = clusters;
    const place = buckets.place(pass);
    for (const phase of COMPACT_PHASES) {
      this.#engine.dispatch(
        kernel,
        {
          uniforms: {
            params: packCompactParams({
              instances: count,
              clustersPerPage: TERRAIN_PAGE_CLUSTERS,
              templates: TERRAIN_CLUSTER_MESH.templates.length,
              phase,
              bucketBase: place.bucketBase,
              listBase: place.listBase,
              templateOffsets: buckets.templateOffsets,
            }),
          },
          buffers: {
            marks: clusters.marks,
            tallies: clusters.tallies,
            lists: buckets.lists,
            args: buckets.args,
          },
          sampled: {},
          storage: {},
        },
        compactWorkgroups(phase, count),
        TERRAIN_CLUSTER_COMPACT_LABEL,
      );
    }
  }

  /**
   * The lit pass's camera as an ordered pass of the cull (plan R14, R14.T2.a): R05's frustum of the
   * view's camera in the instances' frame, each side opened by {@link OVERLAY_CULL_MARGIN_RAD}, and
   * R05's horizon occluder seen from it (`horizonCone`), its kept clusters marked for the stable
   * compaction; at stride 1, or with `strides` up to 8 by its instances' bands (plan R14, R14.T3.c).
   */
  #litCullPass(
    input: TerrainViewFrameInput,
    strides: boolean,
    overToleranceRad: number,
  ): CameraCullPass {
    const { view, tile } = input;
    const camera = {
      orientation: view.orientation,
      fovXRad: view.fovXRad,
      viewport: view.viewport,
    };
    // A still's tile culls by its own rect on the still (R11.T10.e.2), the view the whole still's.
    const frustum =
      tile === undefined
        ? frustumOf(camera, OVERLAY_CULL_MARGIN_RAD)
        : tileFrustum(camera, tile.tile, tile.marginPx);
    const { occluderRadiusM } = horizonCone(
      this.#planet,
      rotateToBodyFixed(view.rotation, view.cameraM),
    );
    return {
      kind: "camera",
      planes: frustum.planes,
      // The τ′ its strides past which the cull counts (R14.T3.e); no record of terrain's is a DAG's.
      toleranceRad: overToleranceRad,
      strideCap: strides ? 8 : 1,
      horizon: cullHorizonOf(view.cameraM, occluderRadiusM),
      order: "ordered",
    };
  }

  /**
   * The overlay's camera as a pass of the cull (plan R14, R14.T1.e): R05's frustum of the view's
   * camera in the instances' frame, each side opened by {@link OVERLAY_CULL_MARGIN_RAD}, at stride
   * 1.
   */
  #overlayCullPass(input: TerrainViewFrameInput): CameraCullPass {
    const { view } = input;
    const frustum = frustumOf(
      { orientation: view.orientation, fovXRad: view.fovXRad, viewport: view.viewport },
      OVERLAY_CULL_MARGIN_RAD,
    );
    return {
      kind: "camera",
      planes: frustum.planes,
      toleranceRad: 0,
      strideCap: 1,
      horizon: null,
      order: "appended",
    };
  }

  /**
   * View `state`'s caster draws of `device`'s resources with the caster `material`, one a
   * cascade, but their counts (R10.T9.b): the lit mesh, R05's vertex storage with the cascade's
   * caster records as its instances, the view's contacts and the survey mask, the lit `Draw`'s own
   * fields, and no texture.
   */
  #casterItems(
    device: Device,
    state: ViewState,
    material: MaterialHandle,
  ): readonly [DrawItem, DrawItem, DrawItem, DrawItem] {
    const { resources } = device;
    const buffers = resources.viewBuffers(state.id);
    const casters = resources.casterBuffers(state.id);
    const heights = resources.field("heights");
    const surveyMask = resources.field("survey-mask");
    if (heights === null || surveyMask === null) {
      throw new Error("a lit terrain's casters have no lit layout: its heights or survey masks");
    }
    const offsets = resources.field("offsets");
    const item = (instances: BufferHandle): DrawItem => ({
      mesh: resources.mesh,
      material,
      offsetFromCameraM: ZERO_OFFSET,
      uniforms: state.casterUniforms,
      textures: {},
      storageBuffers: {
        heights,
        slots: resources.slotRecords,
        instances,
        contacts: buffers.contacts,
        surveyMask,
        ...(offsets === null ? {} : { offsets }),
      },
    });
    return [item(casters[0]), item(casters[1]), item(casters[2]), item(casters[3])];
  }

  /**
   * Appends a drawn patch's wireframe phases (R10.T11): its contour phase at the view's interval
   * from its bake's origin height, its origin's height above the sea, and its place for the
   * graticule at the view's step, kept for the patch until the step changes.
   */
  #pushPhase(
    device: Device,
    phases: WirePhaseRecords,
    keyString: string,
    originM: Vec3,
    wire: TerrainWireFrameInput,
  ): void {
    const resident = device.residents.get(keyString);
    if (resident === undefined) {
      // The draw set is the device's cache's, made again at a restore, and a patch is cached
      // only once its upload has made its record.
      throw new Error(`the drawn patch ${keyString} has no resident record`);
    }
    const { originHeightM } = resident;
    const stepRad = wire.graticule?.stepRad ?? 0;
    let held = device.graticules.get(keyString);
    if (held?.stepRad !== stepRad) {
      held = { stepRad, patch: graticulePatch(originM, stepRad) };
      device.graticules.set(keyString, held);
    }
    phases.push(
      contourPhase(originHeightM, wire.intervalM),
      wire.seaLevelM === null ? 0 : originHeightM - wire.seaLevelM,
      held.patch,
    );
  }

  /**
   * A wireframe frame's uniforms (R10.T11; `terrainWire.wgsl`'s `Draw`): its interval, stroke
   * scale and coastline, the contours' widths at the scale, the graticule's step and widths, the
   * colours and the slope term; and its draw, made once a device.
   */
  #writeWire(
    device: Device,
    state: ViewState,
    material: MaterialHandle,
    wire: TerrainWireFrameInput,
  ): DrawItem {
    const u = state.wireUniforms;
    const scale = wire.strokeScale;
    u.contour[0] = wire.intervalM;
    u.contour[1] = scale;
    u.contour[2] = wire.seaLevelM === null ? 0 : 1;
    // 1 ÷ CI in f64, narrowed once: the shader multiplies by it, which WGSL rounds correctly.
    u.contour[3] = 1 / wire.intervalM;
    u.contourWidthsPx[0] = CONTOUR_PX.minor * scale;
    u.contourWidthsPx[1] = CONTOUR_PX.index * scale;
    u.contourWidthsPx[2] = CONTOUR_PX.coastline * scale;
    const graticule = wire.graticule;
    u.graticule[0] = graticule?.stepRad ?? 0;
    u.graticule[1] = graticule?.thinPx ?? 0;
    u.graticule[2] = graticule?.heavyPx ?? 0;
    u.graticule[3] = graticule?.casingPx ?? 0;
    u.muted.set(wire.colours.muted);
    u.text.set(wire.colours.text);
    u.casing.set(wire.colours.casing);
    u.occluderSlopePx[0] = wire.occluderSlopePx;
    if (state.draw === null || state.drawDevice !== device) {
      state.draw = this.#wireDrawItem(device, state, material);
      state.drawDevice = device;
    }
    return state.draw;
  }

  /**
   * View `state`'s wireframe draw of `device`'s resources (R10.T11): R05's vertex storage, the
   * survey mask and the view's phases, its `Draw` the view's wireframe uniforms.
   */
  #wireDrawItem(device: Device, state: ViewState, material: MaterialHandle): DrawItem {
    const { resources } = device;
    const buffers = resources.viewBuffers(state.id);
    const heights = resources.field("heights");
    const surveyMask = resources.field("survey-mask");
    if (heights === null || surveyMask === null || buffers.phases === null) {
      throw new Error(
        "a wireframe terrain's draw has no wireframe layout: its heights, masks or phases",
      );
    }
    const storageBuffers: Record<string, BufferHandle> = {
      heights,
      slots: resources.slotRecords,
      instances: buffers.instances,
      contacts: buffers.contacts,
      surveyMask,
      wirePhases: buffers.phases,
    };
    const offsets = resources.field("offsets");
    if (offsets !== null) {
      storageBuffers["offsets"] = offsets;
    }
    return {
      mesh: resources.mesh,
      material,
      offsetFromCameraM: ZERO_OFFSET,
      uniforms: state.wireUniforms,
      textures: {},
      storageBuffers,
      indirect: { buffer: buffers.indirect, offsetBytes: 0 },
    };
  }

  /**
   * Whether the view-frame `#write` last wrote drew decoration: the pebbles, or the decorated forms
   * over a patch within their reach (plan R11, R11.T2.b).
   */
  #drewDecoration(): boolean {
    return this.#scattered || this.#decoratedNear;
  }

  /**
   * What `device`'s lit draws bind of R11's decoration (R11.T2.b): the body's detail sets once
   * made, the normals atlas before, and the phase table's rows.
   */
  #decorationBinding(device: Device): DecorationBinding {
    const { resources } = device;
    return {
      sets: this.#detailSets?.texture ?? resources.normals,
      tableRows: resources.phaseTableRows,
    };
  }

  /**
   * View `state`'s draw of `device`'s resources with `material`, its uniforms the view's arrays and
   * its frame buffers the view's own; a lit terrain's binds its class weights, laws, the view's
   * lights, the `phase` table and atmosphere tables too.
   */
  #drawItem(
    device: Device,
    state: ViewState,
    material: MaterialHandle,
    phase: {
      readonly table: TextureHandle;
      readonly atmosphere: SurfaceLightingTables;
      /** The shadow cascades' layers, or the placeholder (R10.T9.b). */
      readonly shadow: TextureHandle;
      /** The disc's normal map, or a texture in its place (R10.T15.b.2). */
      readonly discNormals: TextureHandle;
      /** The body's clouds (plan R11, R11.T7.b), or `null` for none. */
      readonly clouds: CloudBodyGpu | null;
      /** The decoration's sets and rows (plan R11, R11.T2.b), or `null` where none is drawn. */
      readonly decoration: DecorationBinding | null;
    } | null = null,
  ): DrawItem {
    const { resources } = device;
    const buffers: TerrainViewBuffers = resources.viewBuffers(state.id);
    const heights = resources.field("heights");
    if (heights === null) {
      throw new Error("the terrain layout has no heights buffer");
    }
    const storageBuffers: Record<string, BufferHandle> = {
      heights,
      slots: resources.slotRecords,
      instances: buffers.instances,
      contacts: buffers.contacts,
    };
    const offsets = resources.field("offsets");
    if (offsets !== null) {
      storageBuffers["offsets"] = offsets;
    }
    const atlas = normalsAtlasOf(resources.layout);
    state.uniforms.atlas.set([
      atlas.columns,
      atlas.tilesPerLayer,
      atlas.tileTexels,
      atlas.samplesPerSide,
    ]);
    const classLayers = resources.field("class-layers");
    if (phase === null) {
      return {
        mesh: resources.mesh,
        material,
        offsetFromCameraM: ZERO_OFFSET,
        uniforms: state.uniforms,
        textures: { normals: resources.normals },
        storageBuffers,
        indirect: { buffer: buffers.indirect, offsetBytes: 0 },
      };
    }
    const horizonMap = resources.field("horizon-map");
    const surveyMask = resources.field("survey-mask");
    if (
      buffers.lights === null ||
      classLayers === null ||
      horizonMap === null ||
      surveyMask === null
    ) {
      throw new Error(
        "a lit terrain's draw has no lit layout: its class layers, horizon maps, survey masks or lights",
      );
    }
    storageBuffers["classLayers"] = classLayers;
    storageBuffers["terrainLights"] = buffers.lights;
    storageBuffers["horizonMap"] = horizonMap;
    storageBuffers["surveyMask"] = surveyMask;
    const { clouds, decoration } = phase;
    if (clouds !== null) {
      storageBuffers[CLOUD_TEXTURES.layer] = clouds.layer;
      storageBuffers[CLOUD_TEXTURES.shadowRows] = clouds.shadowRows;
    }
    if (decoration?.tableRows !== null && decoration?.tableRows !== undefined) {
      storageBuffers[PHASE_FACTOR_ROWS] = decoration.tableRows;
    }
    return {
      mesh: resources.mesh,
      material,
      offsetFromCameraM: ZERO_OFFSET,
      uniforms: state.litUniforms,
      textures: {
        normals: resources.normals,
        phaseFactorTable: phase.table,
        ...surfaceLightingDrawTextures(phase.atmosphere),
        [SHADOW_CASCADES_TEXTURE]: phase.shadow,
        [DISC_NORMALS_TEXTURE]: phase.discNormals,
        ...(clouds === null
          ? {}
          : {
              [CLOUD_TEXTURES.coverage]: clouds.coverage,
              [CLOUD_TEXTURES.noise]: clouds.noise,
              [CLOUD_TEXTURES.shadowMap]: clouds.shadowMap,
            }),
        ...(decoration === null ? {} : { [DECORATION_TEXTURE]: decoration.sets }),
      },
      storageBuffers,
      indirect: { buffer: buffers.indirect, offsetBytes: 0 },
    };
  }
}

/** The cloudy forms a device holds (plan R11, R11.T7.b), by the lit form each stands for. */
type CloudyForm = "edge" | "interior" | "cluster" | "fin";

/** Every cloudy form, for a device's release. */
const CLOUDY_FORMS: ReadonlyArray<CloudyForm> = ["edge", "interior", "cluster", "fin"];

/** The session's material kind of each cloudy form (`materialSet.ts`). */
const CLOUDY_KINDS = {
  edge: "lit-clouds",
  interior: "lit-interior-clouds",
  cluster: "lit-cluster-clouds",
  fin: "lit-fin-clouds",
} as const satisfies Readonly<Record<CloudyForm, TerrainMaterialKind>>;

/** The session's material kinds of the cloudy forms. */
type CloudyKind = (typeof CLOUDY_KINDS)[CloudyForm];

/** Whether two frames' clouds bind the same buffer and textures. */
function sameClouds(a: CloudBodyGpu | null, b: CloudBodyGpu | null): boolean {
  return (
    a === b ||
    (a !== null &&
      b !== null &&
      a.layer === b.layer &&
      a.coverage === b.coverage &&
      a.noise === b.noise &&
      a.shadowMap === b.shadowMap &&
      a.shadowRows === b.shadowRows)
  );
}

/** What a lit draw binds of R11's decoration (R11.T2.b). */
interface DecorationBinding {
  /** The body's detail sets, or the normals atlas, a 2D array of floats, before the first layer. */
  readonly sets: TextureHandle;
  /** The phase table's rows in a storage buffer, or `null` where the resources keep none. */
  readonly tableRows: BufferHandle | null;
}

/** Whether two frames' decoration binds the same texture and buffer. */
function sameDecoration(a: DecorationBinding | null, b: DecorationBinding | null): boolean {
  return a === b || (a !== null && b !== null && a.sets === b.sets && a.tableRows === b.tableRows);
}

/** The edge patches' fin forms (plan R14, R14.T1.g), as the session's material kinds name them. */
type FinKind = "lit-fin" | "lit-emissive-fin" | "depth-fin" | "shadow-fin";

/** Every fin form, for a device's release. */
const FIN_KINDS: ReadonlyArray<FinKind> = [
  "lit-fin",
  "lit-emissive-fin",
  "depth-fin",
  "shadow-fin",
];

/** `device`'s fin form of `kind`, `null` before it is made. */
function finMaterialOf(device: Device, kind: FinKind): MaterialHandle | null {
  let material: MaterialHandle | null;
  switch (kind) {
    case "lit-fin":
      material = device.litFinMaterial;
      break;
    case "lit-emissive-fin":
      material = device.emissiveLitFinMaterial;
      break;
    case "depth-fin":
      material = device.finDepthMaterial;
      break;
    case "shadow-fin":
      material = device.finShadowMaterial;
      break;
  }
  return material;
}

/** Sets `device`'s fin form of `kind`. */
function setFinMaterial(device: Device, kind: FinKind, material: MaterialHandle | null): void {
  switch (kind) {
    case "lit-fin":
      device.litFinMaterial = material;
      break;
    case "lit-emissive-fin":
      device.emissiveLitFinMaterial = material;
      break;
    case "depth-fin":
      device.finDepthMaterial = material;
      break;
    case "shadow-fin":
      device.finShadowMaterial = material;
      break;
  }
}

const ZERO_OFFSET = new Float32Array(3);

/** The bits of `value` narrowed to `f32`, as a `u32`. */
function f32Bits(value: number): number {
  F32_SCRATCH[0] = value;
  return U32_OF_F32[0] ?? 0;
}

const F32_SCRATCH = new Float32Array(1);
const U32_OF_F32 = new Uint32Array(F32_SCRATCH.buffer);

/** The camera's forward, its −z, in the axes its orientation is given in: the view axis. */
function viewAxisOf(orientation: Quaternion): Vec3 {
  const [r0, r1, r2] = rotationRows(orientation);
  return { x: -r0.z, y: -r1.z, z: -r2.z };
}

/** A selection of nothing: what a faulted pass draws. */
const EMPTY_SELECTION: Selection = {
  patches: new Map(),
  demand: [],
  limited: false,
  limitExcess: 0,
  hiddenBaked: [],
  nearestSurveyM: Number.POSITIVE_INFINITY,
  nearestSurveyByViewM: [],
};
