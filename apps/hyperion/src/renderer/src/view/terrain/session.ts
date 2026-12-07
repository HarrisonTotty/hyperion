/**
 * The terrain session (plan R10, R10.T16.a; decision-r10-live-path, D1): for one universe, one
 * engine and one request client, the coarse fields every view of `VIEW` wants, held by one pool of
 * height workers, and for each wanted body its survey's GPU coverage mask, its class map and its
 * detail seed, with the reliefs by which a body hands over and the surveys the label block reads.
 *
 * @remarks
 * - **What it holds.** T7's {@link CoarseFieldStore} over one {@link HeightWorkerPool} of the default
 *   size ({@link defaultHeightWorkers}), one a session whatever the views and bodies;
 *   for each wanted body a {@link CoverageMask} (T10.c), fed from the pool's `onFieldChange` (each
 *   block's newly surveyed cells, at once) and from the store's coverage, and forgotten when the
 *   workers drop the body's field; T10.d's {@link ClassMapStore}, which asks for a body's map once
 *   its detail seed is held; the detail seed itself; and plan R11's {@link OceanMapStore}
 *   (R11.T8.b), which asks for the ocean map of a body whose header names a main liquid.
 * - **The views.** Each view's loop tells the session what it drew each frame it draws
 *   ({@link TerrainSession.noteView}: its scene, pose, field of view, presented size, style, the
 *   setting, its budget's streaming priority and its last plan's regimes), and the primary's frame
 *   steps it once ({@link TerrainSession.step}): T7's `follow` over every view's
 *   {@link FieldCandidate}s ({@link viewFieldCandidates}), each judged at its own style's τ, so that
 *   a wireframe view (4 px) and a photorealistic one (1 px) each have their own range.
 * - **The detail seed** of a server body is asked of its record, one `body_detail` a want; a kept
 *   scene's body carries its own (`ViewBody.detailSeed`). A body whose hooks are not modelled is
 *   wanted for its coverage alone: no class map. The atmosphere cache reads `body_detail` too:
 *   `VIEW` gives the session its requests through the `BodyDetailShare` it shares with the cache
 *   (plan R08, R08.T10.b), so that one request serves both ({@link TerrainSession}'s `#askSeed`).
 * - **The scene and the link.** {@link TerrainSession.noteSurfaceRevisions} takes a push's
 *   `surface_revisions`, {@link TerrainSession.resync} the scene topic opened again, and
 *   {@link TerrainSession.setLinkUp} the link's state: each asks the store for the new cells with the
 *   revision held.
 * - **What it gives the views**: {@link TerrainSession.classMaps} and {@link TerrainSession.reliefsFor},
 *   `PhotorealInputs`' `classMaps` and `reliefs`, and {@link TerrainSession.oceans}, its `oceans`
 *   (plan R11, R11.T8.b), for every view's frames.
 * - **The seas (plan R11, R11.T8.b).** Each wanted body whose header names a main liquid has its ocean
 *   map asked for, its winds blended at its seasonal orbit's mean anomaly at the scene's time, as the
 *   readout's season is found ({@link TerrainSession.readoutSeasonRad}; periapsis where no orbit is
 *   held), and packed in the frame's slice after the class maps' takes; it is released with the
 *   body. {@link TerrainSession.oceans} gives each body's sea with its header's liquid, air, datum
 *   and sea level and its class map's `Seabed` albedo.
 * - **Memory.** The masks and maps are under `coarse-field-gpu` (R12 Design note 6), the ocean maps
 *   under `ocean`; the
 *   session's report ({@link TerrainSession.memory}) gives the workers' copies of the fields, the
 *   pool's kept blocks and the session's own GPU bytes by category.
 * - **The shadow cascades (R10.T9.b; Design note 11; decision-r10-t9b-design D2, D3 and D9).** The
 *   session holds the engine's one set of cascades, on the high setting alone, made at the first
 *   view-frame that draws them and let go at its teardown; the placeholder every lit draw binds
 *   where no set exists; and the registry of casters that are not terrain
 *   ({@link TerrainSession.shadowCasters}), all in one {@link TerrainShadows} that every lit pass
 *   draws with. Each view's frame draws its cascades for the one body that takes them
 *   (`LiveFrameTerrain.draws`), through its pass's `drawFor`, before its bodies pass.
 * - **The materials (R10.T14.d; decision-r10-t14a §1, decision-r10-t14d-stall).** The lit
 *   material, its depth material, on the high setting its caster into the shadow cascades
 *   (R10.T9.b), and the wireframe's, on the vertex paths of the setting it is
 *   made for, are compiled as it is made and after each restore ({@link TerrainMaterialSet}),
 *   before any hand-over, so that a body's hand-over compiles nothing and the terrain draws on its
 *   frame; every pass draws with those handles, and the session releases them at its teardown.
 * - **The passes (R10.T16.b; decision-r10-live-path, D3 and D4).** One {@link TerrainPass} a body,
 *   lit, shared by every view that hands the body over (T10.e's `terrain` regime in a
 *   photorealistic view's last plan), made at the body's first hand-over in any view, on its field
 *   header's figure and the workers' level table, baking through a lane of the session's one pool
 *   (`HeightWorkerPool.lane`), and disposed where the workers drop the body's field
 *   (`#fieldReleased`), not at a hand-back, and first at the teardown. Each step steps every pass
 *   once over the views that hand its body over, each at its own style's τ, presented size and
 *   weight (`ViewBudget.streamPriority`), with the scene's craft over it as its contacts
 *   ({@link sceneContacts}) on the ground its resident bakes hold; each view draws its own through
 *   {@link TerrainSession.drawTerrain}. Under the hand-over's `HANDOVER_AT_CELLS` (lane
 *   fix-coast-class-map) a view whose plan draws a body as a disc in its hand-over range hands it
 *   to its pass too ({@link warmingDiscs}), the pass warmed while the disc is drawn, and the view's
 *   frames take the body's relief only once that pass draws the field's cells where the view sees
 *   it ({@link TerrainSession.reliefsFor}): wherever these remarks and the members' say a view hands a
 *   body over, its pass made, stepped and its fault shown, a warming disc's view is meant too.
 * - **The survey and the mask (D6 and D7).** Each wanted body's {@link SurveyedCells}, which its
 *   pass's selection reads, take every block's cells and the store's coverage at once. Its GPU
 *   mask takes a block's cells once the rebakes the block named have landed where a pass draws
 *   the body (`TerrainPass.fieldChanged`), and the store's coverage once the workers have taken
 *   the blocks posted before it and no rebake is due; at once where no pass draws it.
 * - **The fault.** Once every height worker is lost, the passes draw nothing more, and every view
 *   that hands a body over shows `TERRAIN_NOT_AVAILABLE` on its label block's fault line
 *   ({@link TerrainSession.terrainFaults}, which {@link TerrainSession.subscribeFaults} follows), until
 *   `VIEW` is shown again and the session made anew. Likewise once a guarded computation, the
 *   session's step or a view's survey edges, has kept failing for `ANNUNCIATION_ONSET_MS`
 *   ({@link TerrainSession.failComputation}; R10.T16.e): every pass halted and none made again, and
 *   `TERRAIN_COMPUTATION_FAILED` on the same line. The first cause raised stands for the session.
 * - **Each view's frame (R10.T16.c).** Its `LiveFrameTerrain` (`frameTerrain.ts`) calls
 *   {@link TerrainSession.drawTerrain} with the view's `TerrainView` and lighting from its plan, and
 *   gives {@link TerrainSession.coverageMask}'s texture as its `surveyCoverage` only while the
 *   view's draw set of the body leaves nothing missing (`TerrainPass.maskReadyFor`); its draw
 *   list's survey edges read {@link TerrainSession.survey} and each pass's resident heights
 *   (`surveyEdgeViewsOf`).
 * - **The wireframe's passes (R10.T11; decision D10).** A wireframe view hands a body over where
 *   its relief subtends the wireframe's 4 px (`WIREFRAME_TERRAIN_TAU_PX`) at its limb, with R07's
 *   hysteresis ({@link wireframeHandovers}), judged here at each step from the view's report, since
 *   a wireframe frame plans no regimes. Each body so handed over has a pass of its own shading,
 *   baked without the class weights and the horizon map (`HeightSourceSetting.weights`
 *   `"skipped"`) and without the normals (`normals` `"skipped"`), through a lane of the same pool, shared by every wireframe view that hands it
 *   over and made and disposed as the lit one is; each wireframe view draws its own
 *   ({@link TerrainSession.drawWireTerrain}). The body's mask waits for both passes' rebakes.
 * - **The terrain readout (R10.T12; decision-r10-live-path, D10).** A view's `GROUND AT LINE OF
 *   SIGHT` is asked of the pool, one query of a worker over its field
 *   ({@link TerrainSession.groundReadout}), at the guide's 4 Hz. Its season, for `PAD FRICTION`'s
 *   `AT`, is the mean anomaly of the body's seasonal orbit at the instant asked: the body's own orbit
 *   from the `body_detail` record its detail seed is read from, or for a moon its planet's, asked
 *   once (decision-r10-t12-leans §6); none for a kept scene's body, whose record is not asked.
 */

import {
  type BodyIdHex,
  type DetailSeedHex,
  parseBodyId,
  type PendingRequest,
  type RequestClient,
  type RequestOf,
  type SurfaceHeaderDto,
  type SurfaceRevisionDto,
  type SurveyScopeDto,
  type UniverseIdHex,
  type UniverseTime,
} from "@hyperion/protocol";

import { add, norm, scale, sub, type Vec3, vec3 } from "../../geometry/vec3";
import { type KeplerOrbit, meanAnomalyAt } from "../../lib/orbit";
import { secondsBetween } from "../../lib/scene/lightTime";
import {
  bodyDetailSeed,
  bodyRecordOrbit,
  bodyRecordSeasons,
  bodyRecordSpinRate,
  bodyRecordSurfaceGravity,
  type RecordSeasons,
  toBodyDetailRequest,
} from "../../lib/system/bodiesWire";
import { stepAirPoints } from "../bodies/airPoint";
import { CLASS_MAP_POINT_SLICE_MS, stepClassMapPoints } from "../bodies/classMapPoint";
import type { NormalMapTexels } from "../bodies/discNormals";
import type { LitRegime } from "../bodies/regime";
import type { ViewBudget } from "../budget/viewBudget";
import type { CameraPose } from "../camera/pose";
import type { Viewport } from "../camera/projection";
import { type RenderStyle, sceneFrameFor, type ViewId } from "../camera/state";
import { differenceM, type ViewPosition } from "../coords/position";
import { relativeToCamera } from "../coords/relative";
import { rotate } from "../camera/quaternion";
import { rotateToBodyFixed } from "../coords/rotation";
import { type MemoryCategory, textureBytes, type TextureSpec } from "../engine/memory";
import { EngineUnavailable } from "../engine/resilientEngine";
import type { DrawItem, RenderEngine, TextureHandle } from "../engine/types";
import { isLitBody } from "../lighting/retarded";
import {
  type GeometrySettings,
  type QualitySetting,
  SETTINGS,
  TERRAIN_SETTINGS,
  type TerrainSettings,
} from "../quality/qualitySetting";
import {
  decorationLevelOrNull,
  largestCellM,
  SCAR_LEVEL_OFFSET,
  scarDiametersM,
  scarSharesAt,
} from "../surface/decoration/decorationLattice";
import {
  DETAIL_LAYERS_PER_FRAME,
  detailBodyOf,
  DetailKernelSet,
  type DetailSetSource,
} from "../surface/decoration/detailTextureBake";
import {
  couldTouchSweep,
  finestPatchGridUnder,
  type PatchGrid,
  type SweptBody,
  type SweptPath,
} from "../surface/scatter/rockSelection";
import {
  cameraSceneOf,
  type PathPose,
  sceneOrigins,
  type ViewBody,
  type ViewCraft,
  type ViewScene,
} from "../scene/model";
import {
  TERRAIN_COMPUTATION_FAILED,
  TERRAIN_NOT_AVAILABLE,
  type TerrainFault,
} from "./annunciation";
import { type ClassMapSource, ClassMapStore } from "./classMap";
import { type OceanSea, oceanSeaOf, type OceanSource } from "../ocean/oceanBody";
import { OceanMapStore } from "../ocean/oceanMap";
import {
  CoarseFieldStore,
  type FieldCandidate,
  type FieldPool,
  type FieldStatus,
} from "./coarseFieldStore";
import { CoverageMask, type CoverageView } from "./coverage";
import { fittedTerrainLayout } from "./gpu/resources";
import { MAX_CONTACTS } from "./gpu/uniforms";
import {
  craftContact,
  FORCED_REGION_RESIDENCY_S,
  finestPatchSizeM,
  type GroundContact,
  type GroundUnderFunction,
  heldGroundUnder,
  isDescending,
} from "./grounded";
import {
  cellPatchLevel,
  HANDOVER_AT_CELLS,
  classCellFade,
  terrainEdgeWeight,
  handoverRangeRatio,
  type HandoverReliefSource,
  handoverTauPx,
  handsOver,
  limbDistanceM,
  pixelAngleRad,
  storeReliefSource,
} from "./handover";
import { SELECTION_RULE } from "./levelBounds";
import { TerrainMaterialSet } from "./materialSet";
import { unreachable } from "./patchKey";
import { bandLimitM, type BodyFigure, type BodyFixedVec3, planetGeometry } from "./planet";
import { BULK_VIEW_WEIGHT, PRIMARY_VIEW_WEIGHT, SECONDARY_VIEW_WEIGHT } from "./priority";
import { MAX_SELECTION_VIEWS } from "./select";
import { type ShadowCasters, TerrainShadows } from "./shadows/terrainShadows";
import { SurveyedCells } from "./surveyLookup";
import {
  TerrainPass,
  type TerrainPassView,
  type TerrainViewFrame,
  type TerrainViewFrameInput,
} from "./terrainPass";
import { wireframeTerrainSettings } from "./terrainWire";
import type { RockSource } from "./terrainPass";
import { hullBoundingRadiusM } from "../wireframe/hulls";
import { craftBox, hullBox, nearGround, type ScatterBox } from "../surface/scatter/scatterCull";
import { ScatterKernelSet } from "../surface/scatter/scatterKernels";
import type { BakeSettings, SlopeBaselineM, SurfaceGroundReadout } from "./workers/messages";
import {
  defaultHeightWorkers,
  type FieldChange,
  type HeightWorkerLane,
  HeightWorkerPool,
  type WorkerLike,
  type WorkerMemory,
} from "./workers/pool";
import type {
  HorizonLayerSetting,
  NormalsLayerSetting,
  WeightsLayerSetting,
} from "./workers/messages";

/**
 * What a session asks of its server: R09's `surface_field` for the fields and `body_detail` for
 * the detail seeds, through the link's request client or a kept scene's fixture (R10.T16.d).
 */
export interface TerrainRequests {
  /**
   * Asks a body's record (`body_detail`), the session's one request of its own kind: the link's
   * request client, or `VIEW`'s `BodyDetailShare` (plan R08, R08.T10.b).
   */
  request(body: RequestOf<"body_detail">): PendingRequest<"body_detail">;
  /** Asks a field in bulk (`surface_field`), through its coarse-field store. */
  readonly requestBulk: RequestClient["requestBulk"];
}

/** What makes a session. */
export interface TerrainSessionOptions {
  /** The engine every view of the session draws with, on which its masks and maps are made. */
  readonly engine: RenderEngine;
  /** The universe the bodies are in; a session serves one. */
  readonly universe: UniverseIdHex;
  /** Its request client. */
  readonly requests: TerrainRequests;
  /**
   * The quality setting its views draw at, the launch's (R07.T17), on whose vertex paths the
   * materials of its passes are compiled as it is made (R10.T14.d; `materialSet.ts`).
   */
  readonly setting: QualitySetting;
  /** Whether the link is up as it starts; {@link TerrainSession.setLinkUp} follows it. */
  readonly linkUp: boolean;
  /**
   * Whose survey passes gate its fields (`CoarseFieldStoreOptions.scope`): the universe's, `live`,
   * where absent; `training` for a training scene's session, `VIEW`'s body inspection's.
   */
  readonly scope?: SurveyScopeDto;
  /**
   * Starts one height worker: the module worker `height.worker.ts` in the app, a fake in a test
   * (`HeightWorkerPoolOptions.createWorker`).
   */
  readonly createWorker: () => WorkerLike;
  /**
   * How many height workers its pool runs to bake, at least one; the default
   * ({@link defaultHeightWorkers} of `navigator.hardwareConcurrency`) where absent. The pool runs a
   * readout worker beside them (`HeightWorkerPoolOptions.readoutWorker`; R10.T12.c).
   */
  readonly workers?: number;
  /**
   * The machine's performance cores' threads with a third of its efficiency cores',
   * `HyperionApi.performanceThreads`, which the default count reads where
   * {@link TerrainSessionOptions.workers} is absent; `null` where absent.
   */
  readonly performanceThreads?: number | null;
  /**
   * Whether its lit passes' bakes make the horizon map: `baked` where absent; `skipped` for the
   * descent spike's A/B (`--horizon off`, plan R10, R10.T15.b), whose run beside an ordinary one
   * gives the map's share of the workers' bake time. The wireframe's bakes skip it either way.
   */
  readonly horizonMap?: HorizonLayerSetting;
  /**
   * The clock its passes look ahead of their views' motion by, monotonic milliseconds (plan R10,
   * R10.T14.b; `TerrainPassOptions.lookaheadClockMs`), and hold their views' widest frustum margins
   * on (R10.T16.i): `performance.now()` in the app, a test's fake clock; absent, its passes look
   * ahead of nothing and hold no margin.
   */
  readonly lookaheadClockMs?: () => number;
  /**
   * How its passes draw their geometry (plan R14; `TerrainPassOptions.geometry`): a launch's
   * override over its setting's (`--geometry`, Design note 17); absent, its setting's.
   */
  readonly geometry?: GeometrySettings;
  /**
   * The time its passes morph a change of their drawn ground in over, ms (plan R10, R10.T16.i;
   * `TerrainPassOptions.morphInMs`): the seamless probe's to set; absent, `timeMorph.ts`'
   * `MORPH_IN_MS`.
   */
  readonly morphInMs?: number;
  /**
   * The budget's hold's margin its passes take (plan R10, R10.T16.i;
   * `TerrainPassOptions.budgetHoldMargin`): absent, the pass's own; `null`, no hold.
   */
  readonly budgetHoldMargin?: number | null;
  /**
   * Whether a body hands over disc → terrain only once its terrain draws the field's cells (the
   * hand-over's `HANDOVER_AT_CELLS`, lane fix-coast-class-map): absent, that rule's own; `false`,
   * the hand-over as R10.T10.e built it.
   */
  readonly handoverAtCells?: boolean;
  /**
   * Its lit passes' terrain settings over their setting's (`TerrainPassOptions.terrain`): the
   * seamless probe's larger caches, by which plan R14's T3.e counts the bakes a cache asks for at
   * one frame's cost; absent, the setting's.
   */
  readonly litTerrain?: TerrainSettings;
  /**
   * Where its passes build their finest patches' authoritative rocks (plan R11, R11.T4.b;
   * `TerrainPassOptions.rocks`): the app's the rocks' worker; absent, its passes draw no rock.
   */
  readonly rocks?: RockSource;
}

/**
 * What one view drew in one frame, as the session judges the fields it wants (Design note 16) and,
 * from R10.T16.b, the passes it draws.
 */
export interface TerrainViewReport {
  /** The scene it drew. */
  readonly scene: ViewScene;
  /** Its camera's pose in that scene (`runPose`). */
  readonly pose: CameraPose;
  /** Its horizontal field of view, rad, in (0, π). */
  readonly fovXRad: number;
  /** The size it was presented at, device px: its canvas's (`presentedViewport`). */
  readonly presentedPx: Viewport;
  /**
   * The size its terrain selects at and a body's hand-over range is reckoned at, for its fields and
   * its passes (R05 Design note 23), whatever its internal scale: the presented size ÷ max(1, the
   * display's device-pixel ratio), its CSS px (`selectionViewport`; lean 2026-11-01); absent,
   * `presentedPx`, as at a ratio of 1.
   */
  readonly selectionPx?: Viewport;
  /**
   * The factor its lit passes' τ takes, at least 1 (`GeometrySettings.selectionScale` `rendered`;
   * perf-terrain-selection-scale): {@link TerrainViewReport.selectionPx}'s width over the width its
   * photorealistic image is rendered at, at its held selection scale (`renderedTauScale`), so that
   * they select, band and stride at τ of the larger of a CSS and a rendered pixel. Its hand-over,
   * its fields' want and its wireframe passes take none. Absent, 1: τ at its CSS px, as before.
   */
  readonly litTauScale?: number;
  /** The style its budget draws (`ViewBudget.style`), whose τ judges its range (Design note 13). */
  readonly style: RenderStyle;
  /**
   * The style its last frame was drawn in (`ViewFrameDrawn.drawnStyle`): the wireframe while its
   * photorealistic pipelines compile, or stand in after a device loss. Only a view whose last frame
   * was photorealistic hands a body over to the lit pass (the batch review's S8), and only one
   * whose last frame and budget are the wireframe's to the wireframe's (R10.T11); its fields are
   * judged by {@link TerrainViewReport.style}, so that a loss releases none.
   */
  readonly drawnStyle: RenderStyle;
  /** The quality setting it draws at, whose τ the photorealistic style takes. */
  readonly setting: QualitySetting;
  /**
   * Its budget's terrain streaming priority (`ViewBudget.streamPriority`), for R10.T16.b's weights;
   * `bulk` for a still's own terrain view (plan R11, R11.T10.e), which streams after every other
   * view's demand.
   */
  readonly streamPriority: ViewBudget["streamPriority"] | "bulk";
  /**
   * Its last photorealistic plan's regimes (`ViewFrameDrawer.regimes`), by which R10.T16.b's passes
   * take the bodies it hands over (T10.e's `terrain`, and under `HANDOVER_AT_CELLS` the discs and
   * meshes in their range, {@link warmingDiscs}).
   */
  readonly regimes: ReadonlyMap<BodyIdHex, LitRegime>;
  /**
   * The centres from the camera of the bodies {@link TerrainViewReport.regimes} hand over, when they
   * were planned, m along the galactic axes (`ViewFrameDrawer.regimesFromM`): a body is handed
   * over at the report's own pose only where its centre stands near where it stood then
   * ({@link regimeHolds}); absent or `null`, the regimes stand as they are.
   */
  readonly regimesFromM?: ReadonlyMap<BodyIdHex, Vec3> | null;
  /**
   * The body whose terrain readout the view states, its `FRAME` body (plan R10, R10.T12; the
   * `PRIMARY` view's alone, decision-r10-t12-leans §3), or `null` or absent with none: wanted as the
   * view's local body is, so that its survey is asked wherever the camera is, and the view shows the
   * terrain's fault as a view that hands a body over does, unless the body's terrain is not
   * modelled ({@link TerrainSession.terrainFaults}; decision-r10-t12-commit3 §6).
   */
  readonly readoutBody?: BodyIdHex | null;
  /**
   * Whether its frame-rate floor has stepped it down (`BudgetedScale.airStepped`; the owner's
   * report, 2026-11-01): while any view's has, no body's detail sets are generated (plan R11,
   * R11.T2.c). Absent, `false`.
   */
  readonly floorStepped?: boolean;
}

/**
 * A wanted body's survey, as the label block's survey line and terrain readout read it (R10.T12;
 * `readouts.ts`): where its field stands, its coverage and its header.
 *
 * @remarks
 * "A survey held" is a held header, from the field's first answer on, `SURVEY COVERAGE NONE`
 * included (decision-r10-t12-leans §7). A failure that leaves the field held keeps it, stale, and
 * the survey line states the failure after it (decision-r10-t16-leans §12(c)); one that drops the
 * field leaves no header.
 */
export interface TerrainSurvey {
  /**
   * The store's standing of the field: pending, not modelled or failed, its failure typed
   * (`FieldFailure`: the server's refusal or failure, or the console's check that failed).
   */
  readonly status: FieldStatus;
  /** Its coverage, or `null` before a field is held and after it is dropped. */
  readonly coverage: CoverageView | null;
  /** Its field header, or `null` before one is held and after the field is dropped. */
  readonly header: SurfaceHeaderDto | null;
  /**
   * Whether it may be behind the server's, so that its values read stale with their `S`: the link
   * is down, or has not been back long enough for an answer since (`CoverageView.stale`), or a
   * failure stands while the field is held, which nothing asks past until the body is wanted
   * afresh.
   */
  readonly stale: boolean;
}

/**
 * The share of a body's distance from the camera, when its view's regimes were planned, by which
 * its centre may have moved from the camera since for its regime to stand at the report's pose (plan
 * R10, R10.T16.b; the owner's Mac A/B, lean 2026-11-03): a tenth. A view reports its last plan's
 * regimes with its camera now, before the frame plans again; across a cut, as TERRAIN TEST's loop
 * from 4 km over the ground to 80,000 km out, the last plan's `terrain` regime held for the far
 * camera, the pass selected for a view whose frame drew no terrain, and the views check read a
 * handed-over frame with none. An ordinary frame moves the camera thousandths of it at most.
 */
export const REGIME_HOLD_SHARE = 0.1;

/**
 * Whether `report`'s regime for `body` stands at its pose: the body's centre from the camera
 * within {@link REGIME_HOLD_SHARE} of its distance of where it stood when the regimes were planned,
 * or that not known.
 */
export function regimeHolds(
  report: Pick<TerrainViewReport, "pose" | "regimesFromM" | "scene">,
  body: Pick<ViewBody, "id">,
): boolean {
  const then = report.regimesFromM?.get(body.id);
  if (then === undefined) {
    return true;
  }
  const now = relativeToCamera(
    { kind: "body", body: body.id, m: vec3(0, 0, 0) },
    report.pose,
    sceneOrigins(report.scene),
  );
  return norm(sub(now, then)) <= REGIME_HOLD_SHARE * norm(then);
}

/** A session's memory report (R10.T14; R12 Design note 6's line for the coarse field). */
export interface TerrainSessionMemory {
  /** The height workers' copies of every field together, bytes (`fieldResidentBytes`). */
  readonly workerFieldBytes: number;
  /**
   * The pool's own copy of every field's blocks on the render thread, bytes (`keptFieldBytes`;
   * R10.T7's "The pool's own copy").
   */
  readonly keptFieldBytes: number;
  /**
   * The GPU bytes of the textures the session holds, by category, the engine's own texel sizes
   * (`textureBytes`): its masks and maps under `coarse-field-gpu`, and on the high setting its
   * shadow cascades under `shadows` while the set lives and their placeholder under `other`
   * (R10.T9.b).
   */
  readonly gpuBytes: ReadonlyMap<MemoryCategory, number>;
}

/** The line of sight a view's terrain readout reads along, in the body's body-fixed frame (R10.T12). */
export interface GroundSight {
  /** Its origin, body-fixed metres: the camera's, or the hull's. */
  readonly originM: BodyFixedVec3;
  /** Its direction, body-fixed, of any length but zero. */
  readonly direction: BodyFixedVec3;
  /** How far along it the ground is looked for, metres: past the body's far side for `NO GROUND`. */
  readonly maxM: number;
}

/** A terrain readout's settings (R10.T12). */
export interface GroundReadoutOptions {
  /**
   * The baseline `SLOPE` is read over, metres (the guide's `BASELINE`): the one the `STYLE` panel's
   * `BASELINE` row sets for the `PRIMARY` view's readout, 2 as the display mounts (R10.T12.a).
   */
  readonly slopeBaselineM: SlopeBaselineM;
  /** The width of the pad the bearing capacity is taken under, metres: the reference pad's 1.0. */
  readonly padWidthM: number;
}

/**
 * One view's {@link FieldCandidate}s for T7's `follow`: each lit body of its scene (a planet, dwarf
 * planet or moon with a radius, `isLitBody`), whether it is the view's local body, and its range
 * ratio at the view's style's τ.
 *
 * @remarks
 * - `local` is the body frame the view's camera belongs in by R02's rule (`sceneFrameFor`), and the
 *   body whose terrain readout the view states ({@link TerrainViewReport.readoutBody}; R10.T12).
 * - `rangeRatio` is T10.e's `handoverRangeRatio`: the camera's distance to the body's limb
 *   (`limbDistanceM` of its distance from the centre and the body's equatorial radius) over the
 *   range where `reliefM` subtends τ pixels, τ the view's style's on its setting
 *   (`handoverTauPx`) and the pixel the selection size's centre pixel (`pixelAngleRad` of
 *   {@link TerrainViewReport.selectionPx}). With no relief known (no header held) the ratio is
 *   infinite, so that a body with no header is wanted only as some view's local body (main's
 *   ruling for R10.T7).
 *
 * @param reliefM - A body's realised relief, m, from its held header, or `null` with none held.
 */
export function viewFieldCandidates(
  report: TerrainViewReport,
  reliefM: (body: BodyIdHex) => number | null,
): FieldCandidate[] {
  const { scene, pose } = report;
  const camera = cameraSceneOf(scene);
  const frame = sceneFrameFor(pose, camera);
  const local = frame.kind === "body" ? frame.body : null;
  const tauPx = handoverTauPx(report.style, report.setting);
  const radPerPx = pixelAngleRad(
    { orientation: pose.orientation, fovXRad: report.fovXRad },
    report.selectionPx ?? report.presentedPx,
  );
  return scene.bodies.filter(isLitBody).map((body): FieldCandidate => {
    const centreM = relativeToCamera(
      { kind: "body", body: body.id, m: vec3(0, 0, 0) },
      pose,
      camera.origins,
    );
    const limbM = limbDistanceM(norm(centreM), body.radiusM);
    return {
      body: body.id,
      local: body.id === local || body.id === report.readoutBody,
      rangeRatio: handoverRangeRatio(limbM, reliefM(body.id), tauPx, radPerPx),
    };
  });
}

/**
 * One view's part in a body's pass (R10.T16.b): its camera from the body's centre as it last drew,
 * in the body's non-rotating axes (the galactic axes, the body frame's), at its style's τ
 * (`handoverTauPx`), times its {@link TerrainViewReport.litTauScale} in a lit pass, its selection
 * size ({@link TerrainViewReport.selectionPx}) and its weight (`PRIMARY_VIEW_WEIGHT` or
 * `SECONDARY_VIEW_WEIGHT`, from its budget's `streamPriority`, or a still's `BULK_VIEW_WEIGHT` at
 * bulk priority, plan R11, R11.T10.e); `null` for a body whose rotation is
 * not known, which is never handed over.
 *
 * @param shading - The pass's: a lit pass's τ takes the view's lit τ scale, a wireframe pass's
 *   none.
 */
export function terrainPassViewOf(
  id: ViewId,
  report: TerrainViewReport,
  body: ViewBody,
  shading: PassShading,
): TerrainPassView | null {
  const rotation = body.rotation;
  if (rotation === null) {
    return null;
  }
  const centreM = relativeToCamera(
    { kind: "body", body: body.id, m: vec3(0, 0, 0) },
    report.pose,
    cameraSceneOf(report.scene).origins,
  );
  return {
    id,
    view: {
      rotation,
      cameraM: scale(centreM, -1),
      orientation: report.pose.orientation,
      fovXRad: report.fovXRad,
      viewport: report.selectionPx ?? report.presentedPx,
    },
    tauPx:
      shading === "lit" && report.litTauScale !== undefined
        ? handoverTauPx(report.style, report.setting) * report.litTauScale
        : handoverTauPx(report.style, report.setting),
    ...streamWeightOf(report.streamPriority),
  };
}

/** A view's streaming weight and tier by its stream priority (Design note 24; R11.T10.e). */
function streamWeightOf(
  priority: TerrainViewReport["streamPriority"],
): Pick<TerrainPassView, "weight" | "bulk"> {
  let weight: Pick<TerrainPassView, "weight" | "bulk">;
  switch (priority) {
    case "primary":
      weight = { weight: PRIMARY_VIEW_WEIGHT };
      break;
    case "secondary":
      weight = { weight: SECONDARY_VIEW_WEIGHT };
      break;
    case "bulk":
      weight = { weight: BULK_VIEW_WEIGHT, bulk: true };
      break;
  }
  return weight;
}

/**
 * The bodies a wireframe view hands over to terrain (plan R10, R10.T11; Design note 13): each lit
 * body of its scene whose rotation is known and whose relief (`reliefM`) subtends the wireframe's
 * τ (`handoverTauPx`, 4 px on both settings) at its limb from the view's camera, at the selection
 * size's centre pixel ({@link TerrainViewReport.selectionPx}), with R07's hysteresis (`handsOver`)
 * from the bodies it handed over last (`previous`). A view whose budget does not draw the
 * wireframe, or whose last frame was not drawn in it, hands nothing over in it: a photorealistic
 * view standing in with the wireframe draws no terrain, as before (the batch review's S8).
 *
 * @param reliefM - A body's relief by which it hands over (`HandoverReliefSource.reliefM`), or
 *   `null` where it never does.
 */
export function wireframeHandovers(
  report: TerrainViewReport,
  reliefM: (body: BodyIdHex) => number | null,
  previous: ReadonlySet<BodyIdHex>,
): Set<BodyIdHex> {
  const handed = new Set<BodyIdHex>();
  if (report.style !== "wireframe" || report.drawnStyle !== "wireframe") {
    return handed;
  }
  const { scene, pose } = report;
  const origins = cameraSceneOf(scene).origins;
  const tauPx = handoverTauPx("wireframe", report.setting);
  const radPerPx = pixelAngleRad(
    { orientation: pose.orientation, fovXRad: report.fovXRad },
    report.selectionPx ?? report.presentedPx,
  );
  for (const body of scene.bodies) {
    if (!isLitBody(body) || body.rotation === null) {
      continue;
    }
    const centreM = relativeToCamera(
      { kind: "body", body: body.id, m: vec3(0, 0, 0) },
      pose,
      origins,
    );
    const limbM = limbDistanceM(norm(centreM), body.radiusM);
    if (handsOver(limbM, reliefM(body.id), tauPx, radPerPx, previous.has(body.id))) {
      handed.add(body.id);
    }
  }
  return handed;
}

/**
 * The discs a photorealistic view's last plan drew in their hand-over range (Design note 13; the
 * hand-over's `HANDOVER_AT_CELLS`): each lit body of its scene whose rotation is known, drawn as a
 * disc or as the mesh a disc whose air is drawn, or that overlaps a mesh, becomes (`planLitBodies`),
 * whose relief (`reliefM`) subtends the photorealistic τ (`handoverTauPx`) at its limb, at the
 * selection size's centre pixel, as `handsOver` judges a body not yet handed over. Their passes are
 * warmed while the discs are drawn, so that each hands over once its terrain is settled.
 *
 * @param reliefM - A body's relief by which it hands over (the store's), or `null` where it never
 *   does.
 */
export function warmingDiscs(
  report: TerrainViewReport,
  reliefM: (body: BodyIdHex) => number | null,
): Set<BodyIdHex> {
  const warming = new Set<BodyIdHex>();
  if (report.style !== "photorealistic" || report.drawnStyle !== "photorealistic") {
    return warming;
  }
  const { scene, pose } = report;
  const origins = cameraSceneOf(scene).origins;
  const tauPx = handoverTauPx("photorealistic", report.setting);
  const radPerPx = pixelAngleRad(
    { orientation: pose.orientation, fovXRad: report.fovXRad },
    report.selectionPx ?? report.presentedPx,
  );
  for (const body of scene.bodies) {
    // The regimes `handOverRegimes` hands over from: a point is out of range, a terrain is handed.
    const regime = report.regimes.get(body.id);
    if (!isLitBody(body) || body.rotation === null || (regime !== "disc" && regime !== "mesh")) {
      continue;
    }
    const centreM = relativeToCamera(
      { kind: "body", body: body.id, m: vec3(0, 0, 0) },
      pose,
      origins,
    );
    const limbM = limbDistanceM(norm(centreM), body.radiusM);
    if (handsOver(limbM, reliefM(body.id), tauPx, radPerPx, false)) {
      warming.add(body.id);
    }
  }
  return warming;
}

/**
 * A photorealistic view's range ratio for `body` of relief `reliefM` (`handoverRangeRatio`, lane
 * fix-coast-class-map): the camera's limb distance over the body's hand-over range at the
 * photorealistic τ (`handoverTauPx`) and the selection size's centre pixel, as {@link warmingDiscs}
 * judges it; `Infinity` for a body not in the view's scene.
 */
export function photorealRangeRatio(
  report: TerrainViewReport,
  body: BodyIdHex,
  reliefM: number,
): number {
  const seen = report.scene.bodies.find((each) => each.id === body);
  if (seen === undefined) {
    return Number.POSITIVE_INFINITY;
  }
  const { pose } = report;
  const centreM = relativeToCamera(
    { kind: "body", body, m: vec3(0, 0, 0) },
    pose,
    cameraSceneOf(report.scene).origins,
  );
  const radPerPx = pixelAngleRad(
    { orientation: pose.orientation, fovXRad: report.fovXRad },
    report.selectionPx ?? report.presentedPx,
  );
  return handoverRangeRatio(
    limbDistanceM(norm(centreM), seen.radiusM),
    reliefM,
    handoverTauPx("photorealistic", report.setting),
    radPerPx,
  );
}

/**
 * Whether `scene` can place `position` against `body`, its centre (`differenceM` answers rather than
 * throws): every frame the two meet in is one the scene holds, its barycentre known where they meet
 * in the galactic frame (the batch review's S10).
 */
function placeableAgainst(position: ViewPosition, body: ViewBody, scene: ViewScene): boolean {
  const system = parseBodyId(body.id).system;
  let placeable: boolean;
  switch (position.kind) {
    case "body":
    case "body_fixed":
      placeable =
        scene.bodies.some((each) => each.id === position.body) &&
        (position.body === body.id || parseBodyId(position.body).system === system);
      break;
    case "system":
      placeable = position.system === system;
      break;
    case "galactic":
      placeable = scene.system === system && scene.barycentre !== null;
      break;
  }
  return placeable;
}

/**
 * A body's velocity at the epoch it is drawn at, m/s from the system's barycentre along the
 * galactic axes (decision-r10-t14c-leans §5): its present one where the scene holds it, as for the
 * ship's local body in a served scene (`ViewBody.presentVelocityMPerS`), and its retarded one
 * (`ViewBody.retarded`) otherwise; `null` where neither is known.
 */
function drawnVelocityOf(body: ViewBody): Vec3 | null {
  return body.presentVelocityMPerS ?? body.retarded?.velocityMPerS ?? null;
}

/**
 * A craft's velocity against `body` M, m/s along the galactic axes, chained through the system's
 * frame where the craft is held in another body's frame (plan R10, R10.T14.c; decision-r10-t16-leans
 * §13, Q3; decision-r10-t14c-leans §5): what {@link sceneContacts} judges its descent by. `null`
 * where it is not known or cannot be chained.
 *
 * @remarks
 * - **The rule.** Each body's velocity is taken at the epoch it is drawn at, V^drawn: the present
 *   one for the ship's local body, which a served scene draws at the present
 *   (`ViewBody.presentVelocityMPerS`, the `SceneFrame.localBodyVelocityMPerS` that the own ship's
 *   velocity in its frame is held against, decision-r10-ship-frame §2), and the retarded one for
 *   every other body, drawn where it is seen. In a kept scene no body carries a present velocity
 *   and every light time is 0, so the retarded velocity is the present one.
 *   - In M's own frames (its `body` or `body_fixed`), v, the craft's own.
 *   - In another body F's non-rotating frame, v + V_F^drawn − V_M^drawn: Galilean addition through
 *     the system's frame, so that a craft in the band of a small moon's Hill sphere, still held in
 *     its planet's frame, is judged against the moon. `null` where either body's is not known.
 *   - In another body's fixed frame, `null`: its velocity is against a frame turning at a rate the
 *     scene does not hold, so ω_F × r, 664.5 m/s at Phobos's distance from Mars, cannot be added
 *     back. Such a craft is a contact only while grounded.
 *   - In the system's frame, v − V_M^drawn; in the galactic frame, `null`.
 * - **Its error.** The contact's position is differenced through the drawn centres (in a served
 *   scene the local body's at the present, every other body's at its `apparentM`, which carries
 *   light time and aberration), and its velocity is of the same epochs: for the own ship held in
 *   its local body F's frame, v + V_F gives back its barycentric velocity, and the chain is exact
 *   against the picture to first order in v ÷ c. Against the physical present, a body M drawn at
 *   its emission errs by |a_M| τ_M to first order, a_M its acceleration in the system's frame and
 *   τ_M its light time to the scene's observer, the own ship in a served scene and 0 in a kept one.
 *   For a Phobos-like moon, GM_Mars ÷ a² = 0.4873 m/s² at a = 9,375 km:
 *   - the own ship in the band of its Hill sphere, 15.5 km from its centre and still held in the
 *     planet's frame: 0.4873 m/s² × 51.70 µs ≈ 2.5 × 10⁻⁵ m/s;
 *   - another craft at the moon, seen from the planet: 0.4873 m/s² × 31.27 ms ≈ 0.0152 m/s.
 *
 *   Nearer the moon than 0.9 of its Hill radius, 14.68 km at pericentre, the own ship is held in
 *   its frame: the moon is then the local body, drawn at the present, and τ_M is 0. F's retarded
 *   velocity in place of its present one would add |a_F| τ_F, 8.0 × 10⁻⁵ m/s at Phobos but 1.4 m/s
 *   for a moon 2.5 radii from a Jupiter-size planet 0.05 au from a Sun-like star.
 * - **Deferred: craft at the present against bodies at their emission.** A craft other than the
 *   own ship is placed at the scene's time, while every body but the local one is drawn where it is
 *   seen, so a contact against a moon seen across light time τ stands off by about |V_M − V_obs| τ,
 *   V_obs the observer's velocity: 66.8 m for a craft at a Phobos-like moon seen by an observer
 *   co-moving with its Mars-like planet, 2,137 m/s over 31.27 ms, beyond the held radius. No scene
 *   reaches it today: the server's craft source is `NoCraft`, and a kept scene has no light time
 *   (decision-r10-t14c-leans, deferred finding 1).
 * - This resolves decision-r10-ship-frame's finding 4 as it was worded: for the local body, which
 *   is drawn at the present, the present velocity is the reference.
 */
export function craftVelocityAgainst(
  craft: ViewCraft,
  body: ViewBody,
  scene: ViewScene,
): Vec3 | null {
  const v = craft.velocityMPerS;
  if (v === null) {
    return null;
  }
  const position = craft.pose.position;
  let against: Vec3 | null;
  switch (position.kind) {
    case "body":
      if (position.body === body.id) {
        against = v;
      } else {
        const frame = scene.bodies.find((each) => each.id === position.body);
        const frameVelocity = frame === undefined ? null : drawnVelocityOf(frame);
        const bodyVelocity = drawnVelocityOf(body);
        against =
          frameVelocity === null || bodyVelocity === null
            ? null
            : add(v, sub(frameVelocity, bodyVelocity));
      }
      break;
    case "body_fixed":
      against = position.body === body.id ? v : null;
      break;
    case "system": {
      const bodyVelocity = drawnVelocityOf(body);
      against = bodyVelocity === null ? null : sub(v, bodyVelocity);
      break;
    }
    case "galactic":
      against = null;
      break;
  }
  return against;
}

/**
 * The scene's craft over `body` as its pass's contacts (plan R10, R10.T16.b; R05 Design note 9):
 * each grounded or descending (`isDescending`) over the ground `ground` gives, at its hull's
 * bounding radius (`TEST HULL`'s until hulls are defined), passed at the ground beneath it
 * (`craftContact`), at most `MAX_CONTACTS` of them; none for a body whose rotation is not known. A
 * craft the scene cannot place against the body is passed over; one held in another body's frame
 * is judged against this one, its velocity chained through each body's at the epoch it is drawn at
 * ({@link craftVelocityAgainst}, R10.T14.c).
 *
 * @param ground - The ground under a body-fixed point: the workers' where the pass holds it
 *   (`heldGroundUnder` of its resident heights, R10.T14.c), the datum's elsewhere
 *   (decision-r10-t16-contracts §2).
 * @param patchSizeM - The finest patch's edge on the body, metres (`finestPatchSizeM`).
 */
export function sceneContacts(
  scene: ViewScene,
  body: ViewBody,
  ground: GroundUnderFunction,
  patchSizeM: number,
): GroundContact[] {
  const rotation = body.rotation;
  if (rotation === null) {
    return [];
  }
  const origins = cameraSceneOf(scene).origins;
  const contacts: GroundContact[] = [];
  for (const craft of scene.craft) {
    if (!placeableAgainst(craft.pose.position, body, scene)) {
      // A frame the scene does not hold: nothing to place the craft by.
      continue;
    }
    const fromCentreM = differenceM(
      craft.pose.position,
      { kind: "body", body: body.id, m: vec3(0, 0, 0) },
      origins,
    );
    const v = craftVelocityAgainst(craft, body, scene);
    const contact = craftContact(
      rotateToBodyFixed(rotation, fromCentreM),
      v === null ? null : rotateToBodyFixed(rotation, v),
      hullBoundingRadiusM(craft.hull),
      ground,
      patchSizeM,
    );
    if (contact !== null && contacts.length < MAX_CONTACTS) {
      contacts.push(contact);
    }
  }
  return contacts;
}

/**
 * The velocity of the body-fixed point `positionM` in the body's non-rotating frame, along the
 * body-fixed axes, m/s: ω × r, ω the rotation along the body-fixed pole, +z, at `spinRadPerS`.
 *
 * @remarks
 * The rotation law turns the prime meridian about the pole in the positive sense at its rate
 * (`bodyFixedAxesAt`: meridian cos W x̂ + sin W ŷ and east −sin W x̂ + cos W ŷ, so their rate is W′
 * ẑ × each), and the simulation's rates are never negative (`RotationLaw`'s 2π ÷ period, and p n
 * ÷ q locked): a retrograde spin is an obliquity past 90°. So ω_bf = W′ ẑ, and a velocity v in the
 * non-rotating frame is v − ω × r in the turning one (the transport theorem; Goldstein, Poole and
 * Safko 2002, _Classical Mechanics_, 3rd ed., §4.9).
 */
export function groundTurningMps(spinRadPerS: number, positionM: Vec3): Vec3 {
  return vec3(-spinRadPerS * positionM.y, spinRadPerS * positionM.x, 0);
}

/** `p` turned by `angleRad` about the body-fixed pole, +z. */
function turnedAboutPole(p: Vec3, angleRad: number): Vec3 {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  return vec3(cos * p.x - sin * p.y, sin * p.x + cos * p.y, p.z);
}

/**
 * The scene's descending craft over `body` as the rocks' sweep takes them (plan R11, T4.d): each
 * craft {@link sceneContacts} passes as descending (`isDescending` over `ground`), at its hull's
 * bounding radius, along its predicted path, R03's `predictedPath`: the planned path's poses where
 * it has one, else the straight line of its pose at its velocity against the body, body-fixed.
 *
 * @remarks
 * - **The pull.** The line is widened by `pull`'s gravity, the body's bulk surface gravity from
 *   its record ({@link TerrainSession.sweepPull}), the most the arc's pull reaches near the
 *   ground; `null`, before the record or for a kept scene's body, leaves it unwidened.
 * - **The turning frame.** Where `pull`'s spin is known, a craft's velocity against the body's
 *   non-rotating frame ({@link craftVelocityAgainst}), every frame but the body's fixed one, is
 *   taken against the turning ground, Rᵀv − ω × r ({@link groundTurningMps}); its descent is judged
 *   as {@link sceneContacts} judges it, ω × r having no part along the normal of a figure of
 *   revolution. A planned pose with its time is turned by the body's rotation at that time,
 *   R(t) = R(t₀) R_z(ω (t − t₀)) for the rotation R(t₀) the body is drawn at, t₀ the scene's time,
 *   over a horizon its rate does not measurably change in. Where the spin is not known, as before
 *   (lean, 2026-11-18).
 */
export function sceneSweeps(
  scene: ViewScene,
  body: ViewBody,
  ground: GroundUnderFunction,
  pull: SweepPull,
): SweptBody[] {
  const rotation = body.rotation;
  if (rotation === null) {
    return [];
  }
  const origins = cameraSceneOf(scene).origins;
  const centre = { kind: "body", body: body.id, m: vec3(0, 0, 0) } as const;
  const bodyFixed = (position: ViewPosition): Vec3 =>
    rotateToBodyFixed(rotation, differenceM(position, centre, origins));
  const spin = pull.spinRadPerS;
  const swept: SweptBody[] = [];
  for (const craft of scene.craft) {
    if (!placeableAgainst(craft.pose.position, body, scene)) {
      continue;
    }
    const positionM = bodyFixed(craft.pose.position);
    const against = craftVelocityAgainst(craft, body, scene);
    if (against === null) {
      continue;
    }
    const velocityMps = rotateToBodyFixed(rotation, against);
    const under = ground(positionM);
    const n = under.normal;
    const vertical = velocityMps.x * n.x + velocityMps.y * n.y + velocityMps.z * n.z;
    if (!isDescending(under.heightM, vertical)) {
      continue;
    }
    const turning = spin !== null && craft.pose.position.kind !== "body_fixed";
    const planned = craft.predictedPath;
    swept.push({
      radiusM: hullBoundingRadiusM(craft.hull),
      ownGroundM: under.groundPointM,
      path:
        planned === null
          ? {
              kind: "extrapolated",
              positionM,
              velocityMps: turning
                ? sub(velocityMps, groundTurningMps(spin, positionM))
                : velocityMps,
              gravityMps2: pull.gravityMps2,
            }
          : plannedSweep(planned, scene.time, bodyFixed, spin),
    });
  }
  return swept;
}

/**
 * A planned path as the sweep takes it ({@link sceneSweeps}): its poses body-fixed, each turned by
 * the body's rotation at its time where `spinRadPerS` is known and the pose is not already in the
 * body's fixed frame, with their times from `now` where every pose has one.
 */
function plannedSweep(
  poses: ReadonlyArray<PathPose>,
  now: UniverseTime,
  bodyFixed: (position: ViewPosition) => Vec3,
  spinRadPerS: number | null,
): SweptPath {
  const timesS: number[] = [];
  for (const { time } of poses) {
    if (time === undefined) {
      break;
    }
    timesS.push(secondsBetween(time, now));
  }
  const timed = timesS.length === poses.length;
  return {
    kind: "planned",
    positionsM: poses.map(({ position }, k) => {
      const at = bodyFixed(position);
      const tS = timesS[k];
      return spinRadPerS === null || position.kind === "body_fixed" || !timed || tS === undefined
        ? at
        : turnedAboutPole(at, -spinRadPerS * tS);
    }),
    timesS: timed ? timesS : null,
  };
}

/** The ground a body's pass lays the rocks' sweep on ({@link sceneSweepContacts}). */
export interface SweepGround {
  readonly figure: Pick<BodyFigure, "equatorialRadiusM" | "polarRadiusM">;
  /** The ground under a body-fixed point, as {@link sceneContacts} takes it. */
  readonly ground: GroundUnderFunction;
  /** The finest patch's edge on the body, metres (`finestPatchSizeM`). */
  readonly patchSizeM: number;
  /** The finest patch under a ground point, as the chain counts by it (`finestPatchGridUnder`). */
  readonly patchGrid: (groundM: Vec3) => PatchGrid;
  /** The pass's selection budget, patches (`TerrainPass.maxPatches`). */
  readonly maxPatches: number;
}

/** The rocks' sweep over a body ({@link sceneSweepContacts}). */
export interface SceneSweep {
  /** The chain, beside the craft's own contacts. */
  readonly contacts: ReadonlyArray<GroundContact>;
  /**
   * The horizon t* it covers, s: R05's `FORCED_REGION_RESIDENCY_S` where the cap does not bind,
   * less where it does (`couldTouchSweep`); `null` where no craft is swept.
   */
  readonly horizonS: number | null;
}

/**
 * The rocks' sweep over `body` as its pass's contacts beside the craft's own (plan R11, T4.d): the
 * chain `couldTouchSweep` lays over R05's `FORCED_REGION_RESIDENCY_S` along {@link sceneSweeps}'
 * paths, widened by `pull`'s gravity and, in the body's turning frame, its spin, the patches it
 * forces beyond the craft's own held to half the budget's by the horizon it covers.
 */
export function sceneSweepContacts(
  scene: ViewScene,
  body: ViewBody,
  on: SweepGround,
  pull: SweepPull,
): SceneSweep {
  const bodies = sceneSweeps(scene, body, on.ground, pull);
  const { contacts, horizonS } = couldTouchSweep(bodies, FORCED_REGION_RESIDENCY_S, {
    figure: on.figure,
    ground: on.ground,
    patchSizeM: on.patchSizeM,
    patchGrid: on.patchGrid,
    maxForcedPatches: Math.floor(on.maxPatches / 2),
    ...(pull.spinRadPerS === null ? {} : { spinRadPerS: pull.spinRadPerS }),
  });
  return { contacts, horizonS: bodies.length === 0 ? null : horizonS };
}

/**
 * The scene's craft over `body` whose boxes come within 0.2 m of the ground (plan R11, R11.T6.a;
 * Design note 7), body-fixed, against which the body's decorative scatter is culled
 * (`scatterCull.ts`): each craft's hull box (`hullBox`) placed at its position against the body and
 * turned by its attitude into the body's fixed axes, kept where `nearGround` over `ground` holds;
 * none for a body whose rotation is not known, and none for a craft the scene cannot place against
 * it.
 *
 * @param ground - The ground under a body-fixed point, as {@link sceneContacts} takes it.
 */
export function sceneScatterBoxes(
  scene: ViewScene,
  body: ViewBody,
  ground: GroundUnderFunction,
): ScatterBox[] {
  const rotation = body.rotation;
  if (rotation === null) {
    return [];
  }
  const origins = cameraSceneOf(scene).origins;
  const boxes: ScatterBox[] = [];
  for (const craft of scene.craft) {
    if (!placeableAgainst(craft.pose.position, body, scene)) {
      continue;
    }
    const fromCentreM = differenceM(
      craft.pose.position,
      { kind: "body", body: body.id, m: vec3(0, 0, 0) },
      origins,
    );
    const { attitude } = craft.pose;
    const box = craftBox(
      rotateToBodyFixed(rotation, fromCentreM),
      (v) => rotateToBodyFixed(rotation, rotate(attitude, v)),
      hullBox(craft.hull),
    );
    if (nearGround(box, ground)) {
      boxes.push(box);
    }
  }
  return boxes;
}

/** What the session's masks and maps make on its engine. */
type TextureEngine = Pick<
  RenderEngine,
  "createTexture" | "writeTexture" | "releaseTexture" | "onRestored" | "stagedWrites"
>;

/**
 * The session's textures, made and released through its engine, each held with its bytes and
 * category for the memory report.
 */
class SessionTextures implements TextureEngine {
  readonly #engine: TextureEngine;
  readonly #held = new Map<
    TextureHandle,
    { readonly bytes: number; readonly category: MemoryCategory }
  >();

  constructor(engine: TextureEngine) {
    this.#engine = engine;
  }

  createTexture(spec: TextureSpec): TextureHandle {
    const texture = this.#engine.createTexture(spec);
    this.#held.set(texture, { bytes: textureBytes(spec), category: spec.category });
    return texture;
  }

  writeTexture(
    texture: TextureHandle,
    origin: GPUOrigin3D,
    size: GPUExtent3D,
    data: ArrayBufferView,
  ): void {
    this.#engine.writeTexture(texture, origin, size, data);
  }

  releaseTexture(texture: TextureHandle): void {
    this.#held.delete(texture);
    this.#engine.releaseTexture(texture);
  }

  stagedWrites<T>(label: string, write: () => T): T {
    return this.#engine.stagedWrites(label, write);
  }

  onRestored(listener: () => void): () => void {
    return this.#engine.onRestored(listener);
  }

  /** The bytes of the textures held, by category. */
  bytesByCategory(): ReadonlyMap<MemoryCategory, number> {
    const bytes = new Map<MemoryCategory, number>();
    for (const { bytes: each, category } of this.#held.values()) {
      bytes.set(category, (bytes.get(category) ?? 0) + each);
    }
    return bytes;
  }
}

/** Where a wanted body's detail seed stands. */
type SeedState =
  /** Held: its class map is wanted with it. */
  | { readonly kind: "held"; readonly seed: DetailSeedHex }
  /** Asked of `body_detail` at `time`, the answer awaited. */
  | { readonly kind: "asking"; readonly time: UniverseTime; readonly cancel: () => void }
  /** To be asked at `time` once the link returns. */
  | { readonly kind: "waiting"; readonly time: UniverseTime }
  /** None: its hooks are not modelled, or the record was refused; its coverage alone is wanted. */
  | { readonly kind: "none" };

/** Where the orbit that sets a wanted body's seasons stands (R10.T12's readout). */
type SeasonState =
  /** Held: the body's own orbit, or its planet's for a moon. */
  | { readonly kind: "held"; readonly orbit: KeplerOrbit }
  /** A moon's planet's record asked of `body_detail` at `time`, the answer awaited. */
  | {
      readonly kind: "asking";
      readonly planet: BodyIdHex;
      readonly time: UniverseTime;
      readonly cancel: () => void;
    }
  /** A moon's planet's record to be asked at `time` once the link returns. */
  | { readonly kind: "waiting"; readonly planet: BodyIdHex; readonly time: UniverseTime }
  /**
   * None known: the record not yet answered, a kept scene's body, whose record is not asked, or no
   * orbit the client can propagate on the record.
   */
  | { readonly kind: "none" };

/** What the rocks' sweep over a body takes of its record ({@link TerrainSession.sweepPull}). */
export interface SweepPull {
  /** Its bulk surface gravity, m/s², or `null` where not known. */
  readonly gravityMps2: number | null;
  /**
   * Its spin rate, rad/s, about the body-fixed pole in the rotation law's positive sense
   * ({@link groundTurningMps}), or `null` where not known.
   */
  readonly spinRadPerS: number | null;
}

/** A wanted body as the session holds it. */
interface SessionBody {
  /** Its survey's GPU coverage mask. */
  readonly mask: CoverageMask;
  /** Its survey as its pass's selection reads it, at once (R10.T16.b). */
  readonly survey: SurveyedCells;
  seed: SeedState;
  /** The orbit that sets its seasons, from the record its seed is read from (R10.T12). */
  season: SeasonState;
  /**
   * Its bulk surface gravity, m/s², from the same record (plan R11, R11.T8.b), its sea's where its
   * air is not drawn, and the rocks' sweep's (R11.T4.d); `null` before the record, or for a kept
   * scene's body.
   */
  surfaceGravityMps2: number | null;
  /**
   * Its spin rate, rad/s, from the same record at its time (plan R11, R11.T4.d), the rocks' sweep's
   * turning frame; `null` before the record, for a kept scene's body, or where it holds no rotation.
   */
  spinRadPerS: number | null;
  /**
   * The store's latest coverage held back from the mask while its pass's rebakes are due, with the
   * blocks posted when it came, which the workers must take first.
   */
  pendingCoverage: { readonly coverage: CoverageView; readonly posted: number } | null;
  /** Rises when its field is dropped, so that a block's rebakes landing after reach no mask. */
  epoch: number;
}

/** A view that hands a body over, with the report and the body as it drew them. */
interface HandingView {
  readonly id: ViewId;
  readonly report: TerrainViewReport;
  readonly body: ViewBody;
}

/**
 * A body's passes by their shading (R10.T11): the photorealistic style's, lit, and the
 * wireframe's.
 */
export type PassShading = "lit" | "wire";

/** No view shows the terrain's fault. */
const NO_FAULTS: ReadonlyMap<ViewId, TerrainFault> = new Map();

/** The views of `handing`, each once. */
function handingIds(
  ...handing: ReadonlyArray<ReadonlyMap<BodyIdHex, ReadonlyArray<HandingView>>>
): ViewId[] {
  return [
    ...new Set(
      handing.flatMap((each) => [...each.values()].flatMap((views) => views.map(({ id }) => id))),
    ),
  ];
}

/** No body handed over. */
const NO_BODIES: ReadonlySet<BodyIdHex> = new Set();

/** Whether a request ended because the client cancelled it (the protocol's own codes). */
function cancelled(code: string): boolean {
  return code === "aborted" || code === "superseded";
}

/** The frame's slice's clock, ms: the render thread's monotonic one. */
function sliceClock(): number {
  return globalThis.performance.now();
}

/**
 * One source's terrain for every view of `VIEW` (plan R10, R10.T16.a; see the module's remarks):
 * made by `useTerrainSession` for the server's scene of the open universe, or a kept scene's
 * terrain fixture, and disposed with the engine, the universe or a change of source.
 *
 * @remarks
 * Every method but the getters does nothing once the session is disposed, since a view's loop may
 * run a frame on a session its source has just let go.
 */
export class TerrainSession {
  readonly #universe: UniverseIdHex;
  readonly #requests: TerrainRequests;
  readonly #textures: SessionTextures;
  readonly #pool: HeightWorkerPool;
  readonly #store: CoarseFieldStore;
  readonly #classMaps: ClassMapStore;
  /** The bodies' ocean maps (plan R11, R11.T8.b), asked for where a header names a main liquid. */
  readonly #oceanMaps: OceanMapStore;
  /** Each body's sea as last handed out, with what it was made from (R11.T8.b). */
  readonly #seas = new Map<
    BodyIdHex,
    {
      readonly from: readonly [unknown, unknown, unknown, unknown, unknown];
      readonly sea: OceanSea | null;
    }
  >();
  readonly #oceanSource: OceanSource = { oceanOf: (body) => this.#oceanOf(body) };
  /** The bodies whose sea's season could not be found, reported once each (R11.T8.b). */
  readonly #seasonReported = new Set<BodyIdHex>();
  readonly #reliefs: HandoverReliefSource;
  readonly #engine: RenderEngine;
  /** The materials every pass draws with, compiled at its making on its setting (R10.T14.d). */
  readonly #materials: TerrainMaterialSet;
  /**
   * The detail sets' kernels (plan R11, R11.T2.c), compiled when the session is made on a setting
   * that draws decoration, so that a hand-over compiles none; `null` on the others.
   */
  readonly #detailKernels: DetailKernelSet | null;
  /** The decorative scatter's handles (plan R11, R11.T6.a), on a setting that draws it, or `null`. */
  readonly #scatterKernels: ScatterKernelSet | null;
  /** The shadow cascades every lit pass draws with, on the high setting (R10.T9.b). */
  readonly #shadows: TerrainShadows;
  readonly #bodies = new Map<BodyIdHex, SessionBody>();
  readonly #reports = new Map<ViewId, TerrainViewReport>();
  /**
   * The bodies whose survey a still holds as it stood at its request ({@link
   * TerrainSession.holdSurvey}; plan R11, R11.T10.e): the holds on each, and the field's blocks and
   * the store's coverage kept back meanwhile, in the order they came.
   */
  readonly #heldSurvey = new Map<
    BodyIdHex,
    {
      holds: number;
      readonly kept: Array<
        | { readonly kind: "block"; readonly block: ArrayBuffer }
        | { readonly kind: "coverage"; readonly coverage: CoverageView }
      >;
    }
  >();
  /** Each handed-over body's pass (R10.T16.b), from its first hand-over to its field's release. */
  readonly #passes = new Map<BodyIdHex, TerrainPass>();
  /** The lit passes whose decoration's body the workers have been asked for (plan R11, R11.T2.b). */
  readonly #decorationAsked = new WeakSet<TerrainPass>();
  /** The bodies whose decoration's answer was none or failed, asked again at their next block. */
  readonly #decorationWaiting = new Set<BodyIdHex>();
  /**
   * Each body handed over in the wireframe's pass (R10.T11), from its first hand-over in a
   * wireframe view to its field's release.
   */
  readonly #wirePasses = new Map<BodyIdHex, TerrainPass>();
  /** The bodies each wireframe view handed over at the last step, its hysteresis's (R10.T11). */
  readonly #wireHanded = new Map<ViewId, ReadonlySet<BodyIdHex>>();
  readonly #faultListeners = new Set<() => void>();
  readonly #unsubscribe: ReadonlyArray<() => void>;
  readonly #horizonMap: HorizonLayerSetting;
  readonly #lookaheadClockMs: (() => number) | null;
  readonly #rockSource: RockSource | null;
  /** Its passes' geometry (plan R14), `null` for their setting's. */
  readonly #geometry: GeometrySettings | null;
  readonly #morphInMs: number | undefined;
  /** Whether the passes' changes cut ({@link TerrainSession.setReducedMotion}). */
  #reducedMotion = false;
  readonly #budgetHoldMargin: number | null | undefined;
  readonly #handoverAtCells: boolean;
  /** Its lit passes' terrain settings, `null` for their setting's. */
  readonly #litTerrain: TerrainSettings | null;
  /** Each view's reliefs its frames hand over by ({@link TerrainSession.reliefsFor}). */
  readonly #frameReliefs = new Map<ViewId, HandoverReliefSource>();
  #faults: ReadonlyMap<ViewId, TerrainFault> = NO_FAULTS;
  /** The terrain's fault by its first cause raised, which stands for the session; `null` before. */
  #cause: TerrainFault | null = null;
  /** A guarded computation kept failing (R10.T16.e): no pass is stepped or made again. */
  #computationFailed = false;
  #linkUp: boolean;
  #disposed = false;

  /** @throws Error for a worker count that is not a whole number of at least one. */
  constructor(options: TerrainSessionOptions) {
    this.#universe = options.universe;
    this.#requests = options.requests;
    this.#linkUp = options.linkUp;
    this.#engine = options.engine;
    this.#textures = new SessionTextures(options.engine);
    const workers =
      options.workers ??
      defaultHeightWorkers(
        globalThis.navigator.hardwareConcurrency,
        options.performanceThreads ?? null,
      );
    this.#horizonMap = options.horizonMap ?? "baked";
    this.#lookaheadClockMs = options.lookaheadClockMs ?? null;
    this.#rockSource = options.rocks ?? null;
    this.#geometry = options.geometry ?? null;
    this.#morphInMs = options.morphInMs;
    this.#budgetHoldMargin = options.budgetHoldMargin;
    this.#handoverAtCells = options.handoverAtCells ?? HANDOVER_AT_CELLS;
    this.#litTerrain = options.litTerrain ?? null;
    // A readout worker beside the bake workers, so that the readout, which a choice of BASELINE
    // asks at once, never waits behind their bakes (R10.T12.c).
    const pool = new HeightWorkerPool({
      workers,
      createWorker: options.createWorker,
      readoutWorker: true,
    });
    this.#pool = pool;
    // The store posts through the session, so that the workers' dropping a field reaches it.
    const fields: FieldPool = {
      fieldInit: (body, block) => {
        pool.fieldInit(body, block);
      },
      fieldChunk: (body, block) => {
        const held = this.#heldSurvey.get(body);
        if (held === undefined) {
          pool.fieldChunk(body, block);
        } else {
          held.kept.push({ kind: "block", block });
        }
      },
      fieldRelease: (body) => {
        // A field let go is not held: what was kept back of it is for a field that is gone.
        this.#heldSurvey.delete(body);
        this.#fieldReleased(body);
        pool.fieldRelease(body);
      },
      onFieldRefused: (listener) => pool.onFieldRefused(listener),
    };
    this.#store = new CoarseFieldStore({
      universe: options.universe,
      requests: options.requests,
      pool: fields,
      linkUp: options.linkUp,
      ...(options.scope === undefined ? {} : { scope: options.scope }),
    });
    this.#classMaps = new ClassMapStore(this.#textures, pool);
    this.#oceanMaps = new OceanMapStore(this.#textures, pool);
    this.#reliefs = storeReliefSource(this.#store);
    this.#unsubscribe = [
      pool.onFieldChange((change) => {
        this.#blockTaken(change);
      }),
      this.#store.onRevision((body, coverage) => {
        const held = this.#heldSurvey.get(body);
        if (held === undefined) {
          this.#coverageTaken(body, coverage);
        } else {
          held.kept.push({ kind: "coverage", coverage });
        }
      }),
      this.#textures.onRestored(() => {
        this.#restored();
      }),
    ];
    // Makes nothing until a frame needs it and cannot throw; before any pass, so that its restore
    // listener forgets the lost device's set before any pass's resources are made again.
    this.#shadows = new TerrainShadows(options.engine, { cascades: options.setting === "high" });
    // Last, so that nothing before it can throw and leave it compiling, and before any pass, so that
    // its restore listener runs before any pass's resources' (`materialSet.ts`).
    // Its lit forms decorated where the setting draws decoration and the geometry's lever leaves it
    // on (plan R11, R11.T2.b): the low setting's, and the lever's B side's, hold none.
    this.#materials = new TerrainMaterialSet(
      options.engine,
      options.setting,
      SETTINGS[options.setting].decoration &&
        (this.#geometry ?? SETTINGS[options.setting].geometry).decoration === "on",
    );
    // Cannot throw: its compile is asynchronous, and none is made on the low setting (R11.T2.c).
    this.#detailKernels = DetailKernelSet.forSetting(SETTINGS[options.setting], options.engine);
    // The decorative scatter's, on the lit layout's path, compiled after the terrain's materials,
    // which a hand-over's first frame waits for; none on the low setting (R11.T6.a–b).
    const litPath = fittedTerrainLayout(
      TERRAIN_SETTINGS[options.setting],
      options.engine.capabilities,
      "lit",
    )?.vertexPath;
    this.#scatterKernels =
      litPath === undefined
        ? null
        : ScatterKernelSet.forSetting(
            SETTINGS[options.setting],
            this.#geometry ?? SETTINGS[options.setting].geometry,
            litPath,
            options.engine,
            this.#materials.compiled,
          );
  }

  /**
   * The registry of the shadow cascades' casters that are not terrain (plan R10, R10.T9.b;
   * decision-r10-t9b-design D9): craft and R11's rocks add a provider of each cascade's draws, which
   * every view's caster passes draw after the terrain's. Nothing in the app fills it yet.
   */
  get shadowCasters(): ShadowCasters {
    return this.#shadows.casters;
  }

  /**
   * The class maps every view's lit bodies' discs shade with (T10.d's `PhotorealInputs.classMaps`):
   * a wanted body's once its detail seed is held and its field answers one.
   */
  get classMaps(): ClassMapSource {
    return this.#classMaps;
  }

  /**
   * The seas every view's photorealistic frames draw (plan R11, R11.T8.b; `PhotorealInputs.oceans`):
   * a wanted body's once its header names a main liquid whose record it carries and its ocean map
   * holds open water.
   */
  get oceans(): OceanSource {
    return this.#oceanSource;
  }

  /**
   * The normal map a wanted body's disc shades with (R10.T10.g; `ClassMapStore.normalMapOf`), or
   * `null` for none: the hand-over check's μ floor reads it (plan R10, R10.T15.b).
   */
  normalMap(body: BodyIdHex): NormalMapTexels | null {
    return this.#classMaps.normalMapOf(body);
  }

  /**
   * The reliefs by which `view`'s lit bodies hand over (T10.e's `PhotorealInputs.reliefs`,
   * `storeReliefSource` over the session's store), each view its own. Under `HANDOVER_AT_CELLS` a
   * body the view's last plan did not draw as terrain reads none, so that it stays a disc, until its
   * warmed pass's last selection draws the field's cells where that view sees it
   * (`TerrainPass.drawsCellsFor`): the view's first terrain frame then draws them as its settled one
   * does, whatever another view has handed over. Without the rule every view reads the store's.
   * Its edges' relief (`edgeReliefM`) is the store's header's whatever the rule, so that a disc's
   * class edges are held out by its range before it hands over.
   */
  reliefsFor(view: ViewId): HandoverReliefSource {
    let reliefs = this.#frameReliefs.get(view);
    if (reliefs === undefined) {
      reliefs = {
        reliefM: (body) => this.#frameReliefM(body, view),
        // The header's alone, which no hand-over rule withholds (lane fix-jagged-biome-edges).
        edgeReliefM: (body) => this.#reliefs.edgeReliefM?.(body) ?? null,
      };
      this.#frameReliefs.set(view, reliefs);
    }
    return reliefs;
  }

  /** `body`'s relief as `view`'s frames hand over by ({@link TerrainSession.reliefsFor}). */
  #frameReliefM(body: BodyIdHex, view: ViewId): number | null {
    const reliefM = this.#reliefs.reliefM(body);
    if (reliefM === null || !this.#handoverAtCells) {
      return reliefM;
    }
    // The view's own hand-over keeps its relief, and with it R07's hysteresis on the way out.
    const report = this.#reports.get(view);
    if (report?.drawnStyle === "photorealistic" && report.regimes.get(body) === "terrain") {
      return reliefM;
    }
    const level = this.#store.header(body)?.level;
    const pass = this.#passes.get(body);
    return level !== undefined && pass?.drawsCellsFor(view, cellPatchLevel(level)) === true
      ? reliefM
      : null;
  }

  /** The bodies whose fields are wanted, in the order first wanted. */
  get wanted(): ReadonlySet<BodyIdHex> {
    return this.#store.wanted;
  }

  /**
   * How many height workers its one pool runs, each posted every field: its bake workers (Design
   * note 11's count by default) and its readout worker (R10.T12.c).
   */
  get workerCount(): number {
    return this.#pool.slotCount;
  }

  /**
   * Settles once the materials its passes draw with on its setting have compiled on the device it
   * was made on, or failed to, with how many compiled (R10.T14.d; `TerrainMaterialSet.compiled`):
   * the views check's terrain run starts its phases after it.
   */
  get compiled(): Promise<number> {
    return this.#materials.compiled;
  }

  /**
   * The decorative scatter's handles (plan R11, R11.T6.a), compiled after its materials on a
   * setting that draws scatter, or `null`: none on the low setting.
   */
  get scatterKernels(): ScatterKernelSet | null {
    return this.#scatterKernels;
  }

  /** When its materials' compile began, as it was made, `performance.now()` ms (R10.T14.d). */
  get compileStartedAtMs(): number {
    return this.#materials.startedAtMs;
  }

  /**
   * How its passes draw their geometry (plan R14): a launch's override over its setting's, or `null`
   * for the setting's; the views that draw beside its passes take the same (`ViewFrameInputs`).
   */
  get geometry(): GeometrySettings | null {
    return this.#geometry;
  }

  /** The bodies with a terrain pass: each handed over since its field was last taken (R10.T16.b). */
  get passBodies(): ReadonlySet<BodyIdHex> {
    return new Set(this.#passes.keys());
  }

  /**
   * The bodies with a wireframe pass: each handed over in a wireframe view since its field was last
   * taken (R10.T11).
   */
  get wirePassBodies(): ReadonlySet<BodyIdHex> {
    return new Set(this.#wirePasses.keys());
  }

  /**
   * The views whose label blocks show the terrain's fault after any graphics fault
   * (decision-r10-t16-contracts §7; decision-r10-t16-leans §8), each with its text, the session's
   * first cause: every view that hands a body over, in either style, and every view whose report
   * names a body whose terrain readout it states (`TerrainViewReport.readoutBody`, R10.T12) unless
   * that body's terrain is not modelled (decision-r10-t12-commit3 §6), once
   * every bake worker is lost (`TERRAIN_NOT_AVAILABLE`) or a guarded computation has kept failing
   * (`TERRAIN_COMPUTATION_FAILED`, {@link TerrainSession.failComputation}); the same object until
   * it changes, for `useSyncExternalStore`.
   */
  get terrainFaults(): ReadonlyMap<ViewId, TerrainFault> {
    return this.#faults;
  }

  /**
   * The session's terrain fault, its first cause, whichever views show it, or `null` while none is
   * raised (R10.T12): under it no view states a terrain readout (decision-r10-t12-leans §5).
   */
  get terrainFault(): TerrainFault | null {
    if (this.#cause !== null) {
      return this.#cause;
    }
    return this.#pool.lostWorkers === this.#pool.workerCount ? TERRAIN_NOT_AVAILABLE : null;
  }

  /**
   * Listens for a change of {@link TerrainSession.terrainFaults}; returns the unsubscribe. Stable in
   * identity, for `useSyncExternalStore`.
   */
  readonly subscribeFaults = (listener: () => void): (() => void) => {
    this.#faultListeners.add(listener);
    return () => {
      this.#faultListeners.delete(listener);
    };
  };

  /** `body`'s terrain pass, from its first hand-over to its field's release, or `null`. */
  pass(body: BodyIdHex): TerrainPass | null {
    return this.#passes.get(body) ?? null;
  }

  /**
   * View `view`'s draw of `body`'s terrain this frame (R10.T16.b; R10.T16.c's `FrameTerrain`
   * calls it): its pass's `drawFor` with the view's `TerrainView` and lighting from its plan, or
   * `null` where no pass draws the body, or once the session is disposed. Call it after the
   * frame's {@link TerrainSession.step}, once a view frame. On the high setting, for the body that
   * takes the view's cascades (`input.takesCascades`, R10.T9.b), it draws them into the session's
   * one set before it returns, so the view's bodies pass is drawn next.
   *
   * @throws RangeError if more contacts are given than the contact buffer holds.
   */
  drawTerrain(
    view: ViewId,
    body: BodyIdHex,
    input: TerrainViewFrameInput,
  ): TerrainViewFrame | null {
    if (this.#disposed) {
      return null;
    }
    return this.#passes.get(body)?.drawFor(view, this.#withClassSets(view, body, input)) ?? null;
  }

  /**
   * `input` with its classes' edges' weight (`TerrainFrameInput.edgeWeight`, lane
   * fix-jagged-biome-edges) where the view's range is known, and the class sets `view`'s lit
   * terrain of `body` takes (`TerrainFrameInput.classSets`;
   * lane fix-coast-class-map): under `HANDOVER_AT_CELLS`, where the body's class map was read at its
   * refined texels' cells' corners (the worker's map from generator version 28), its fade to its patches'
   * ancestors of the field's cells' level at the view's range ratio ({@link classCellFade}) and its
   * class weights' morph to their parents'; `input` itself otherwise.
   */
  #withClassSets(
    view: ViewId,
    body: BodyIdHex,
    input: TerrainViewFrameInput,
  ): TerrainViewFrameInput {
    const report = this.#reports.get(view);
    const reliefM = this.#reliefs.reliefM(body);
    // The classes' edges' weight wherever the view's range is known, by the header's relief, so
    // that the terrain holds them out near the switch whether or not it takes class sets (lane
    // fix-jagged-biome-edges, part 2); held out where it is not.
    const edgeReliefM = this.#reliefs.edgeReliefM?.(body) ?? reliefM;
    const weighted: TerrainViewFrameInput =
      report === undefined || edgeReliefM === null
        ? input
        : {
            ...input,
            edgeWeight: terrainEdgeWeight(photorealRangeRatio(report, body, edgeReliefM)),
          };
    if (
      !this.#handoverAtCells ||
      report === undefined ||
      reliefM === null ||
      !this.#classMaps.readsCellCorners(body)
    ) {
      return weighted;
    }
    const ratio = photorealRangeRatio(report, body, reliefM);
    return { ...weighted, classSets: { cellFade: classCellFade(ratio), morph: true } };
  }

  /**
   * View `view`'s late draws of `body`'s terrain this frame (plan R14, R14.T3.d): its pass's
   * `lateDrawFor`, where the frame's {@link TerrainSession.drawTerrain} took the two-pass
   * occlusion's early pass; none where no pass draws the body, or once the session is disposed.
   * Call it after the view's first raster and its pyramid's build.
   *
   * @param byIds - Whether the frame draws the body's terrain by the visibility buffer (plan R14,
   *   R14.T2.d): then the late pass's ID raster (`TerrainPass.lateDrawFor`).
   */
  drawLateTerrain(view: ViewId, body: BodyIdHex, byIds = false): ReadonlyArray<DrawItem> {
    if (this.#disposed) {
      return [];
    }
    return this.#passes.get(body)?.lateDrawFor(view, byIds) ?? [];
  }

  /** `body`'s wireframe pass (R10.T11), from its first hand-over in a wireframe view, or `null`. */
  wirePass(body: BodyIdHex): TerrainPass | null {
    return this.#wirePasses.get(body) ?? null;
  }

  /**
   * Wireframe view `view`'s draw of `body`'s terrain this frame (R10.T11; the wireframe's frame
   * terrain calls it): its wireframe pass's `drawFor` with the view's `TerrainView` and its
   * contours' and graticule's input (`TerrainFrameInput.wire`), or `null` where no wireframe pass
   * draws the body, or once the session is disposed. Call it after the frame's
   * {@link TerrainSession.step}, once a view frame.
   *
   * @throws RangeError if more contacts are given than the contact buffer holds.
   */
  drawWireTerrain(
    view: ViewId,
    body: BodyIdHex,
    input: TerrainViewFrameInput,
  ): TerrainViewFrame | null {
    if (this.#disposed) {
      return null;
    }
    return this.#wirePasses.get(body)?.drawFor(view, input) ?? null;
  }

  /**
   * Takes what view `id` drew this frame; it judges the fields from the next
   * {@link TerrainSession.step} on, until the view draws again or is forgotten.
   */
  noteView(id: ViewId, report: TerrainViewReport): void {
    if (this.#disposed) {
      return;
    }
    this.#reports.set(id, report);
  }

  /** Forgets view `id`, closed or unmounted: its fields are judged without it from the next step. */
  forgetView(id: ViewId): void {
    this.#reports.delete(id);
    this.#wireHanded.delete(id);
    this.#frameReliefs.delete(id);
  }

  /**
   * Holds the survey of `bodies` as it stands (plan R11, R11.T10.e; ruling 4a of decision-leans-54:
   * a still's cells frozen at its request): each block of their fields the store posts from now on,
   * and each coverage it revises them to, is kept back from the workers, the survey and the masks
   * until the hold's release, when they are given in the order they came. So no bake, selection or
   * mask meets a cell surveyed after the hold, in the still or in any view meanwhile, the price of a
   * still that draws only the cells surveyed at its request. Blocks posted before the hold reach the
   * workers as ever. A field let go meanwhile is held no more.
   *
   * @returns The release, which a second call does nothing for.
   */
  holdSurvey(bodies: Iterable<BodyIdHex>): () => void {
    const held = [...new Set(bodies)];
    for (const body of held) {
      const was = this.#heldSurvey.get(body);
      if (was === undefined) {
        this.#heldSurvey.set(body, { holds: 1, kept: [] });
      } else {
        was.holds += 1;
      }
    }
    let released = false;
    return () => {
      if (released) {
        return;
      }
      released = true;
      for (const body of held) {
        this.#releaseSurvey(body);
      }
    };
  }

  /** Lets go of one hold of `body`'s survey, giving what was kept back once none holds it. */
  #releaseSurvey(body: BodyIdHex): void {
    const held = this.#heldSurvey.get(body);
    if (held === undefined) {
      return;
    }
    held.holds -= 1;
    if (held.holds > 0) {
      return;
    }
    this.#heldSurvey.delete(body);
    if (this.#disposed) {
      return;
    }
    for (const each of held.kept) {
      if (each.kind === "block") {
        this.#pool.fieldChunk(body, each.block);
      } else {
        this.#coverageTaken(body, each.coverage);
      }
    }
  }

  /**
   * Whether view `id`'s frustum has streamed to the level its pixels warrant over each of `bodies`
   * at the last step (plan R11, R11.T10.e; `TerrainPass.streamedFor`): `false` where a body has no
   * lit pass, which draws none of its terrain yet.
   */
  streamedFor(id: ViewId, bodies: Iterable<BodyIdHex>): boolean {
    for (const body of bodies) {
      const pass = this.#passes.get(body);
      if (pass === undefined || !pass.streamedFor(id)) {
        return false;
      }
    }
    return true;
  }

  /**
   * One step, once a primary frame before it draws: wants and releases the bodies' fields as every
   * view's last report judges them (T7's `follow` over {@link viewFieldCandidates}), makes or
   * releases each body's mask, detail seed and class map with its want, and steps each body's
   * pass (R10.T16.b) once over the views that hand its body over, making the pass at its first
   * hand-over. First it runs the frame's slice, at most 2 ms: the class maps' takes
   * (`ClassMapStore.step`; lane perf-main-thread), then in what is left the class-mapped points'
   * work (R10.T14.f, `stepClassMapPoints`), the elements' builds and the ratios' refreshes of the
   * maps whose bodies a frame drew near the 3 px switch lately (`nearClassMapPointSwitch`), none
   * for a body drawn larger in every view, and then the air points' ratios of such bodies with air
   * (R08.T16.b, `stepAirPoints`).
   *
   * @remarks
   * The views' debounces take their time from their own draws (`TerrainViewFrameInput.nowMs`), so
   * the step takes none.
   */
  step(): void {
    if (this.#disposed) {
      return;
    }
    // The frame's slice: first the class maps' takes (lane perf-main-thread), each answer packed a
    // few rows a step and uploaded at its last, then in what is left of it the class-mapped
    // points' builds and refreshes (R10.T14.f), which the store queues as it takes each map, so
    // that no frame's point makes them itself: only theirs whose bodies a frame drew near the
    // switch.
    const sliceStartMs = sliceClock();
    this.#classMaps.step(CLASS_MAP_POINT_SLICE_MS, sliceClock);
    // The seas' winds at the scene's season, then their packing in what is left (plan R11, R11.T8.b).
    this.#seasonOceans();
    // The decorated passes' ripples at it too (R11.T2.b).
    this.#seasonDecoration();
    this.#oceanMaps.step(
      Math.max(0, CLASS_MAP_POINT_SLICE_MS - (sliceClock() - sliceStartMs)),
      sliceClock,
    );
    stepClassMapPoints(
      Math.max(0, CLASS_MAP_POINT_SLICE_MS - (sliceClock() - sliceStartMs)),
      sliceClock,
      "near",
    );
    // Then the air points' ratios (R08.T16.b; `airPoint.ts`), of bodies a frame drew near it too.
    stepAirPoints(
      Math.max(0, CLASS_MAP_POINT_SLICE_MS - (sliceClock() - sliceStartMs)),
      sliceClock,
      "near",
    );
    // With no view's report there is nothing to judge the fields by: a loop that starts again on
    // a living session, before its first report, keeps every field (D1; the batch review's S2).
    if (this.#reports.size > 0) {
      const reliefM = (body: BodyIdHex): number | null =>
        this.#store.header(body)?.realised_relief_m ?? null;
      const candidates = [...this.#reports.values()].flatMap((report) =>
        viewFieldCandidates(report, reliefM),
      );
      this.#store.follow(candidates);
      this.#followWants();
    }
    this.#followOceans();
    if (this.#computationFailed) {
      // Halted for good (R10.T16.e): no pass is stepped or made, and the fault follows the views.
      this.#followFaults(handingIds(this.#handingViews(), this.#wireHandingViews()));
      return;
    }
    this.#stepPasses();
    this.#stepDetailSets();
  }

  /**
   * Asks for the ocean map of each held body whose header names a main liquid, and lets go of the
   * map of one whose header no longer does (plan R11, R11.T8.b); a body dropped lets its map go with
   * it ({@link TerrainSession}'s `#drop`).
   */
  #followOceans(): void {
    for (const body of this.#bodies.keys()) {
      const liquid = this.#store.header(body)?.main_liquid ?? null;
      if (liquid === null) {
        this.#oceanMaps.release(body);
        this.#seas.delete(body);
      } else {
        this.#oceanMaps.want(body);
      }
    }
  }

  /**
   * Sets each sea's winds at its seasonal orbit's mean anomaly at its scene's time (plan R11,
   * R11.T8.b; Design note 19), periapsis where no orbit of it is held.
   */
  #seasonOceans(): void {
    for (const body of this.#oceanMaps.bodies) {
      const seen = this.#sceneBody(body);
      if (seen === null) {
        continue;
      }
      let meanAnomalyRad: number | undefined;
      try {
        meanAnomalyRad = this.readoutSeasonRad(body, seen.time);
      } catch (error: unknown) {
        if (!(error instanceof RangeError)) {
          throw error;
        }
        if (!this.#seasonReported.has(body)) {
          this.#seasonReported.add(body);
          console.warn(
            `the season of ${body}'s sea could not be found; it is taken at periapsis:`,
            error,
          );
        }
      }
      this.#oceanMaps.season(body, meanAnomalyRad ?? 0);
    }
  }

  /**
   * Sets each lit pass's decoration's season at its body's scene's time (plan R11, R11.T2.b), as the
   * seas' ({@link TerrainSession}'s `#seasonOceans`), periapsis where no orbit of it is held; and
   * asks the workers, once a body, for what its decoration reads of it ({@link TerrainSession}'s
   * `#askDecoration`).
   */
  #seasonDecoration(): void {
    for (const [body, pass] of this.#passes) {
      if (pass.decoration === null) {
        continue;
      }
      this.#askDecoration(body, pass);
      const seen = this.#sceneBody(body);
      if (seen === null) {
        continue;
      }
      let meanAnomalyRad = 0;
      try {
        meanAnomalyRad = this.readoutSeasonRad(body, seen.time) ?? 0;
      } catch (error: unknown) {
        // Reported once by the seas' where the body has one; taken at periapsis here.
        if (!(error instanceof RangeError)) {
          throw error;
        }
      }
      pass.setDecorationSeason(meanAnomalyRad);
    }
  }

  /**
   * Asks the workers once for what `pass`'s decoration reads of `body` (plan R11, R11.T2.b): its
   * N(>D) at its scar octaves' diameters (`scarDiametersM` of its coarsest scar lattice's largest
   * cell) and the winds' speeds, which the pass takes while it is still `body`'s; asked again once
   * a block of the body lands where no field answered or the query failed ({@link TerrainSession}'s
   * `#blockTaken`), not at every step.
   */
  #askDecoration(body: BodyIdHex, pass: TerrainPass): void {
    if (this.#decorationAsked.has(pass)) {
      return;
    }
    const header = this.#store.header(body);
    const level =
      header === null ? null : decorationLevelOrNull(header.equatorial_radius_m, bandLimitM());
    if (header === null || level === null) {
      return;
    }
    const coarsestCellM = largestCellM(header.equatorial_radius_m, level - SCAR_LEVEL_OFFSET);
    this.#decorationAsked.add(pass);
    void this.#takeDecoration(body, pass, coarsestCellM);
  }

  /**
   * Asks the workers for `body`'s N(>D) at the scar octaves' diameters of a coarsest cell of
   * `coarsestCellM` and the winds' speeds, and gives `pass` them while it is still `body`'s; never
   * rejects: where no field answers, or the query fails (reported), `body` waits for its next block
   * to be asked again.
   */
  async #takeDecoration(body: BodyIdHex, pass: TerrainPass, coarsestCellM: number): Promise<void> {
    try {
      const answer = await this.#pool.decorationBody(body, scarDiametersM(coarsestCellM));
      if (answer === null) {
        this.#decorationWaiting.add(body);
      } else if (!this.#disposed && this.#passes.get(body) === pass) {
        pass.setDecorationBody({
          scarShares: scarSharesAt(answer.cumulativePerKm2, coarsestCellM),
          windSpeedsMps: answer.windSpeedsMps,
        });
      }
    } catch (error: unknown) {
      this.#decorationWaiting.add(body);
      console.error(`the decoration of ${body} could not be asked for:`, error);
    }
  }

  /**
   * `body`'s sea (plan R11, R11.T8.b; {@link TerrainSession.oceans}): the same object frame after
   * frame until its map, texture, header or bed's albedo changes; `null` where it has none, and for
   * a record the module cannot read, reported once.
   */
  #oceanOf(body: BodyIdHex): OceanSea | null {
    if (this.#disposed) {
      return null;
    }
    const map = this.#oceanMaps.oceanMapOf(body);
    const header = this.#store.header(body);
    if (map === null || header === null) {
      return null;
    }
    const bed = this.#classMaps.seabedAlbedoOf(body);
    const gravity = this.#bodies.get(body)?.surfaceGravityMps2 ?? null;
    const from = [map.texels, map.texture, header, bed, gravity] as const;
    const held = this.#seas.get(body);
    if (held !== undefined && held.from.every((each, k) => each === from[k])) {
      return held.sea;
    }
    let sea: OceanSea | null = null;
    try {
      sea = oceanSeaOf(header, map, bed, gravity);
    } catch (error: unknown) {
      if (!(error instanceof RangeError)) {
        throw error;
      }
      console.error(`the sea of ${body} could not be drawn:`, error);
    }
    this.#seas.set(body, { from, sea });
    return sea;
  }

  /**
   * Generates the bodies' detail sets a layer a step (plan R11, R11.T2.c; `DETAIL_LAYERS_PER_FRAME`),
   * of the first pass in order whose body has one waiting, unless a view's frame-rate floor has
   * stepped it down ({@link TerrainViewReport.floorStepped}), when the frame's time is the floor's.
   */
  #stepDetailSets(): void {
    if (this.#detailKernels === null) {
      return;
    }
    for (const report of this.#reports.values()) {
      if (report.floorStepped === true) {
        return;
      }
    }
    let made = 0;
    for (const pass of this.#passes.values()) {
      if (made >= DETAIL_LAYERS_PER_FRAME) {
        return;
      }
      if (pass.stepDetailSets()) {
        made += 1;
      }
    }
  }

  /**
   * What `body`'s detail sets are made from on a lit pass (plan R11, R11.T2.c), its `header`'s and
   * its record's bulk surface gravity's (R11.T2.b), or `null` where the session draws no decoration
   * or the body's lattice would pass its last level.
   */
  #detailSetsOf(
    body: BodyIdHex,
    header: SurfaceHeaderDto,
    detailSeed: DetailSeedHex,
  ): DetailSetSource | null {
    const kernels = this.#detailKernels;
    if (kernels === null) {
      return null;
    }
    const level = decorationLevelOrNull(header.equatorial_radius_m, bandLimitM());
    if (level === null) {
      return null;
    }
    const gravity = this.#bodies.get(body)?.surfaceGravityMps2 ?? null;
    return { kernels, body: detailBodyOf(header, detailSeed, level, gravity) };
  }

  /**
   * Faults the session's terrain for a computation that keeps failing (plan R10, R10.T16.e;
   * decision-r10-t16-leans §8): the guard of the session's step, or of a view's survey edges, calls
   * it once their failures have lasted `ANNUNCIATION_ONSET_MS` (`TerrainFailureGuard`).
   *
   * @remarks
   * As lost workers do, and sticky until the session is made anew (`VIEW` shown again): every pass
   * is halted (`TerrainPass.halt`) and none is made again, so that the passes ask for and draw
   * nothing, each body is drawn by its figure and every mask is withheld; and every view that hands
   * a body over shows the fault at once, by the session's first cause
   * (`TERRAIN_COMPUTATION_FAILED`, or `TERRAIN_NOT_AVAILABLE` where every height worker was lost
   * first). Its steps follow the fields and the fault as before, and step no pass.
   */
  failComputation(): void {
    if (this.#disposed || this.#computationFailed) {
      return;
    }
    this.#computationFailed = true;
    this.#noteLostWorkers();
    this.#cause ??= TERRAIN_COMPUTATION_FAILED;
    const cause = this.#cause;
    for (const pass of [...this.#passes.values(), ...this.#wirePasses.values()]) {
      pass.halt(cause);
    }
    // Raised now, not at the next step, which may be what throws; where the views that hand a
    // body over cannot be told either, every view that has reported shows it.
    let views: ReadonlyArray<ViewId>;
    try {
      views = handingIds(this.#handingViews(), this.#wireHandingViews());
    } catch (error: unknown) {
      console.error("the views that hand a body over could not be told:", error);
      views = [...this.#reports.keys()];
    }
    this.#followFaults(views);
  }

  /**
   * Whether the operator asks for reduced motion (plan R10, R10.T16.i; the UX guide's "Motion and
   * sound": under `prefers-reduced-motion` every non-physical motion stops): every pass's changes
   * of the drawn ground then cut at their first draw rather than morph in
   * (`TerrainPass.setReducedMotion`), the passes made later's too.
   */
  setReducedMotion(on: boolean): void {
    if (this.#disposed) {
      return;
    }
    this.#reducedMotion = on;
    for (const pass of [...this.#passes.values(), ...this.#wirePasses.values()]) {
      pass.setReducedMotion(on);
    }
  }

  /**
   * Follows the link: down marks every survey stale, and up asks again for every field kept with
   * the revision held, and for every detail seed the link cut off.
   */
  setLinkUp(up: boolean): void {
    if (this.#disposed) {
      return;
    }
    this.#linkUp = up;
    this.#store.setLinkUp(up);
    if (!up) {
      return;
    }
    for (const [body, held] of this.#bodies) {
      if (held.seed.kind === "waiting") {
        this.#askSeed(body, held, held.seed.time);
      }
      if (held.season.kind === "waiting") {
        this.#askSeason(body, held, held.season.planet, held.season.time);
      }
    }
  }

  /** Takes a scene push's `surface_revisions`: a wanted body whose revision rose is asked the delta. */
  noteSurfaceRevisions(revisions: ReadonlyArray<SurfaceRevisionDto>): void {
    if (this.#disposed) {
      return;
    }
    this.#store.noteSurfaceRevisions(revisions);
  }

  /**
   * The scene topic was opened again after it could not go on (a resubscription after a sequence
   * fault, an unusable push or the server's ending it): every kept field is asked again with the
   * revision held (`CoarseFieldStore.resync`), as the link's return asks.
   */
  resync(): void {
    if (this.#disposed) {
      return;
    }
    this.#store.resync();
  }

  /**
   * A wanted body's survey for R10.T12's survey line and readout: the store's status, coverage and
   * header, stale while the link is down or a failure stands; `null` for a body not wanted.
   */
  survey(body: BodyIdHex): TerrainSurvey | null {
    const status = this.#store.status(body);
    if (status === null) {
      return null;
    }
    const coverage = this.#store.coverage(body);
    return {
      status,
      coverage,
      header: this.#store.header(body),
      stale: (coverage?.stale ?? !this.#linkUp) || status.failure !== null,
    };
  }

  /**
   * A wanted body's GPU coverage mask (T10.c, Design note 12): every cell surveyed by the blocks the
   * workers took and the store's answers, or `null` before any and for a body not wanted. R10.T16.c's
   * `FrameTerrain.surveyCoverage` gives it.
   */
  coverageMask(body: BodyIdHex): TextureHandle | null {
    return this.#bodies.get(body)?.mask.texture ?? null;
  }

  /**
   * Whether a wanted body's GPU coverage mask ({@link TerrainSession.coverageMask}) holds every
   * cell surveyed (`CoverageMask.whole`); `false` without one.
   */
  coverageWhole(body: BodyIdHex): boolean {
    return this.#bodies.get(body)?.mask.whole ?? false;
  }

  /**
   * What the rocks' sweep over a wanted body takes of its record (plan R11, R11.T4.d): its bulk
   * surface gravity, which widens a descent's straight line by its arc's fall, and its spin rate,
   * by its turning frame's Coriolis and centrifugal drift (`rockSelection.ts`' `sweptWideningM`);
   * each `null` before the record, for a kept scene's body or one not wanted, or where the record
   * holds none.
   */
  sweepPull(body: BodyIdHex): SweepPull {
    const held = this.#bodies.get(body);
    return {
      gravityMps2: held?.surfaceGravityMps2 ?? null,
      spinRadPerS: held?.spinRadPerS ?? null,
    };
  }

  /** A wanted body's detail seed, once held; `null` before, for a body without hooks or not wanted. */
  detailSeed(body: BodyIdHex): DetailSeedHex | null {
    const seed = this.#bodies.get(body)?.seed;
    return seed?.kind === "held" ? seed.seed : null;
  }

  /**
   * The level table of `body`'s field as the workers hold it, settled (R10.T14.c): 25 × 4, as
   * `planetGeometry` takes it, the pool's `fieldLevels` once the workers have reported every block
   * posted so far of the field.
   *
   * @remarks
   * - It is `null` while a posted block is still unreported, so that a measurement made over it,
   *   the descent spike's floors (R10.T14.c), reads every block posted; and `null` once disposed,
   *   for a body whose field the pool does not keep (a body not wanted), and before any block's
   *   report.
   * - Its lowest and highest columns bound only the cells held, not the whole body: the held
   *   cells' elevations plus the most the level's and its parent's contributions can add,
   *   stretched to the datum, and exactly 0 and 0 before any cell
   *   (`crates/hyperion-surface/src/worker.rs`' `level_table`).
   *   Ground beyond the cells held is bounded by the body-wide ceiling instead (`reading.rs`'
   *   `ceiling_m`; decision-r10-t14c-leans §4).
   * - Its bound column is R09's `level_bound_m`, whatever is held.
   */
  levels(body: BodyIdHex): Float64Array | null {
    if (this.#disposed) {
      return null;
    }
    const blocks = this.#pool.fieldBlocks(body);
    return blocks !== null && blocks.reported === blocks.posted
      ? this.#pool.fieldLevels(body)
      : null;
  }

  /**
   * A lane of bakes of `bake`'s settings over the session's one pool (`HeightWorkerPool.lane`), its
   * queue, workers and fields, for a one-off measurement such as the descent spike's floors
   * (R10.T14.c); `null` once disposed. Its caller terminates it (`HeightWorkerLane.terminate`),
   * and the session's teardown, which terminates the pool, ends it too.
   */
  lane(bake: BakeSettings): HeightWorkerLane | null {
    return this.#disposed ? null : this.#pool.lane(bake);
  }

  /**
   * View `view`'s terrain readout of `body` where `sight` meets its ground (plan R10, T12;
   * decision-r10-live-path, D10): the slant range, the reading at its foot, the material there and
   * the ground's two properties, from one worker's query over the body's field
   * (`HeightWorkerPool.groundReadout`).
   *
   * @remarks
   * The season's mean anomaly is the body's seasonal orbit's at `time` (`meanAnomalyAt`), by which
   * the module takes the month of `PAD FRICTION`'s `AT`; none where no orbit is known, a kept
   * scene's body among them, so that a year of twelve months states no temperature then, and a
   * one-month year its one month.
   *
   * @param view - The view whose line of sight it is: only the primary asks in T12
   *   (decision-r10-t12-leans §3). A view the session holds no report of draws no terrain, so it
   *   reads none.
   * @param time - The instant the view lights the body at: its light's emission, the scene's time
   *   less the body's `retarded.lightTimeS` (`apparent.ts`' `emitted`), the scene's time in a kept
   *   scene (decision-r10-t12-leans §6 (c)).
   * @returns The readout; `null` once the session is disposed, for a view it holds no report of, a
   *   body not wanted, one whose detail seed is not held, or one whose field the pool does not keep
   *   (and where no worker runs). Every failure is a rejection, never a throw: with a `RangeError`
   *   for a malformed time (`fractionOfPeriod`), and with the module's message for a setting out of
   *   its range.
   */
  async groundReadout(
    view: ViewId,
    body: BodyIdHex,
    sight: GroundSight,
    time: UniverseTime,
    options: GroundReadoutOptions,
  ): Promise<SurfaceGroundReadout | null> {
    const held = this.#bodies.get(body);
    if (this.#disposed || !this.#reports.has(view) || held?.seed.kind !== "held") {
      return null;
    }
    return this.#pool.groundReadout(body, held.seed.seed, {
      originM: sight.originM,
      direction: sight.direction,
      maxM: sight.maxM,
      slopeBaselineM: options.slopeBaselineM,
      padWidthM: options.padWidthM,
      seasonMeanAnomalyRad: this.readoutSeasonRad(body, time),
    });
  }

  /**
   * The season a terrain readout of `body` at `time` is asked at ({@link TerrainSession.groundReadout}):
   * its seasonal orbit's mean anomaly at `time`, radians from periapsis (`meanAnomalyAt`), or
   * `undefined` where no orbit of it is held, a kept scene's body or one not wanted among them. The
   * view's readout keeps an answer only while this stands (R10.T12.d).
   *
   * @throws RangeError for a malformed time (`fractionOfPeriod`).
   */
  readoutSeasonRad(body: BodyIdHex, time: UniverseTime): number | undefined {
    const held = this.#bodies.get(body);
    return held?.season.kind === "held" ? meanAnomalyAt(held.season.orbit, time) : undefined;
  }

  /**
   * Each running height worker's own report, its coarse-field copy and its WebAssembly memory's
   * byte length (the pool's `workerMemory`; plan R12, R12.T3.b), which a perf record lists worker
   * by worker beside {@link TerrainSession.memory}'s sums.
   */
  get workerMemory(): ReadonlyArray<WorkerMemory> {
    return this.#pool.workerMemory;
  }

  /** The session's memory report: the fields' copies and its GPU bytes. */
  memory(): TerrainSessionMemory {
    const gpuBytes = new Map(this.#textures.bytesByCategory());
    for (const [category, bytes] of this.#shadows.bytesByCategory()) {
      gpuBytes.set(category, (gpuBytes.get(category) ?? 0) + bytes);
    }
    return {
      workerFieldBytes: this.#pool.fieldResidentBytes,
      keptFieldBytes: this.#pool.keptFieldBytes,
      gpuBytes,
    };
  }

  /**
   * Tears the session down, in order: its passes (their resources and meshes released, their lanes
   * ended), the terrain's materials (R10.T14.d), the shadow cascades and their placeholder
   * (R10.T9.b), the class-map and ocean-map stores, the masks (with the detail
   * seeds' requests and the session's listeners), the store (its requests cancelled and its fields
   * released) and the pool (its workers terminated). Nothing is left: no worker, request, timer,
   * listener or GPU handle.
   */
  dispose(): void {
    if (this.#disposed) {
      return;
    }
    this.#disposed = true;
    for (const pass of [...this.#passes.values(), ...this.#wirePasses.values()]) {
      pass.dispose();
    }
    this.#passes.clear();
    this.#wirePasses.clear();
    this.#materials.dispose();
    this.#detailKernels?.dispose();
    this.#scatterKernels?.dispose();
    this.#shadows.dispose();
    this.#wireHanded.clear();
    this.#faultListeners.clear();
    this.#classMaps.dispose();
    this.#oceanMaps.dispose();
    this.#seas.clear();
    for (const unsubscribe of this.#unsubscribe) {
      unsubscribe();
    }
    for (const held of this.#bodies.values()) {
      if (held.seed.kind === "asking") {
        held.seed.cancel();
      }
      if (held.season.kind === "asking") {
        held.season.cancel();
      }
      held.mask.release();
    }
    this.#bodies.clear();
    this.#reports.clear();
    this.#store.dispose();
    this.#pool.terminate();
  }

  /**
   * A block the workers took: its newly surveyed cells reach the body's survey at once, which its
   * pass's selection reads, and its GPU mask, the masks' one feed from the workers, at once where no
   * pass draws the body, and otherwise once the rebakes the block names have landed (decision D7;
   * `TerrainPass.fieldChanged`), with the block's level table to the pass.
   */
  #blockTaken(change: FieldChange): void {
    // A body whose decoration found no field, or failed, is asked again now (plan R11, R11.T2.b).
    if (this.#decorationWaiting.delete(change.body)) {
      const pass = this.#passes.get(change.body);
      if (pass !== undefined) {
        this.#decorationAsked.delete(pass);
      }
    }
    const held = this.#bodies.get(change.body);
    if (held === undefined) {
      return;
    }
    held.survey.add(change);
    const passes = this.#passesOf(change.body);
    if (passes.length === 0) {
      held.mask.survey(change);
      return;
    }
    const epoch = held.epoch;
    // The mask takes the block once every pass that draws the body has its rebakes (R10.T11: the
    // lit one and the wireframe's alike).
    let unsettled = passes.length;
    for (const pass of passes) {
      pass.setLevels(change.levels, change.sigmaM, change.chargeM);
      pass.fieldChanged(change, () => {
        unsettled -= 1;
        if (
          unsettled === 0 &&
          !this.#disposed &&
          this.#bodies.get(change.body) === held &&
          held.epoch === epoch
        ) {
          held.mask.survey(change);
          this.#flushCoverage(change.body, held);
        }
      });
    }
    this.#flushCoverage(change.body, held);
  }

  /** The passes that draw `body`: its lit pass and its wireframe pass, each where it has one. */
  #passesOf(body: BodyIdHex): TerrainPass[] {
    const passes: TerrainPass[] = [];
    for (const pass of [this.#passes.get(body), this.#wirePasses.get(body)]) {
      if (pass !== undefined) {
        passes.push(pass);
      }
    }
    return passes;
  }

  /**
   * The store's new coverage of a body: its cells reach the body's survey at once, and its GPU mask
   * at once where no pass draws the body, and otherwise once the workers have taken every block
   * posted before it and no rebake is due (decision D7), so that the mask never runs ahead of the
   * bakes drawn.
   */
  #coverageTaken(body: BodyIdHex, coverage: CoverageView): void {
    const held = this.#bodies.get(body);
    if (held === undefined) {
      return;
    }
    held.survey.merge(coverage);
    if (this.#passesOf(body).length === 0) {
      held.mask.update(coverage);
      return;
    }
    held.pendingCoverage = { coverage, posted: this.#pool.fieldBlocks(body)?.posted ?? 0 };
    this.#flushCoverage(body, held);
  }

  /**
   * Gives a body's mask the coverage held back, once every pass that draws it is settled and the
   * blocks taken.
   */
  #flushCoverage(body: BodyIdHex, held: SessionBody): void {
    const pending = held.pendingCoverage;
    if (pending === null || this.#passesOf(body).some((pass) => !pass.settled)) {
      return;
    }
    const blocks = this.#pool.fieldBlocks(body);
    if (blocks !== null && blocks.reported < pending.posted) {
      return;
    }
    held.pendingCoverage = null;
    held.mask.update(pending.coverage);
  }

  /**
   * The workers drop a body's field (released, refused, or held no longer for another history):
   * its pass is disposed (decision D4), and its survey and mask forget the cells, which no field
   * holds now.
   */
  #fieldReleased(body: BodyIdHex): void {
    const held = this.#bodies.get(body);
    if (held !== undefined) {
      held.epoch += 1;
      held.pendingCoverage = null;
      held.survey.clear();
    }
    this.#disposePasses(body);
    held?.mask.release();
  }

  /** Disposes of `body`'s passes, the lit one and the wireframe's, where it has them. */
  #disposePasses(body: BodyIdHex): void {
    for (const passes of [this.#passes, this.#wirePasses]) {
      const pass = passes.get(body);
      if (pass !== undefined) {
        passes.delete(body);
        pass.dispose();
      }
    }
  }

  /**
   * Steps each body's pass over the views that hand it over, making a pass at a body's first
   * hand-over, and follows the fault: every view that hands a body over shows it once every height
   * worker is lost.
   */
  #stepPasses(): void {
    const handing = this.#handingViews();
    const wireHanding = this.#wireHandingViews();
    for (const [shading, passes, views] of [
      ["lit", this.#passes, handing],
      ["wire", this.#wirePasses, wireHanding],
    ] as const) {
      for (const [body, each] of views) {
        const first = each[0];
        if (!passes.has(body) && first !== undefined) {
          this.#makePass(body, first, shading, passes);
        }
      }
      for (const [body, pass] of passes) {
        this.#stepPass(body, pass, views.get(body) ?? [], shading);
      }
    }
    this.#followFaults(handingIds(handing, wireHanding));
  }

  /** Raises the lost workers' cause once every height worker is lost, unless a cause stands. */
  #noteLostWorkers(): void {
    if (this.#cause === null && this.#pool.lostWorkers === this.#pool.workerCount) {
      this.#cause = TERRAIN_NOT_AVAILABLE;
    }
  }

  /**
   * Follows the fault over `views`, the views that hand a body over, and the views whose label
   * blocks carry the survey of a body whose terrain is modelled, their reports' readout bodies
   * (R10.T12; decision-r10-t12-commit3 §6): each shows the session's cause once one is raised, and
   * none before; the listeners are told of a change.
   */
  #followFaults(views: ReadonlyArray<ViewId>): void {
    this.#noteLostWorkers();
    const cause = this.#cause;
    const showing = new Set(views);
    for (const [id, report] of this.#reports) {
      const body = report.readoutBody ?? null;
      // Not on the survey of a body whose terrain is not modelled (decision-r10-t12-commit3 §6).
      if (body !== null && (this.#store.status(body)?.notModelled ?? null) === null) {
        showing.add(id);
      }
    }
    const faults: ReadonlyMap<ViewId, TerrainFault> =
      cause === null || showing.size === 0
        ? NO_FAULTS
        : new Map([...showing].map((id) => [id, cause] as const));
    if (
      faults.size !== this.#faults.size ||
      [...faults].some(([id, text]) => this.#faults.get(id) !== text)
    ) {
      this.#faults = faults;
      for (const listener of this.#faultListeners) {
        listener();
      }
    }
  }

  /**
   * Steps `body`'s pass, of `shading`, over the views that hand it over, with the scene's craft as
   * its contacts.
   */
  #stepPass(
    body: BodyIdHex,
    pass: TerrainPass,
    views: ReadonlyArray<HandingView>,
    shading: PassShading,
  ): void {
    const passViews = views
      .flatMap(({ id, report, body: seen }) => terrainPassViewOf(id, report, seen, shading) ?? [])
      .slice(0, MAX_SELECTION_VIEWS);
    const seen = this.#sceneWith(body);
    let grounded: GroundContact[] = [];
    let scatterBodies: ScatterBox[] = [];
    let sweepHorizonS: number | null = null;
    if (seen !== null) {
      const ground = heldGroundUnder(pass.planet.figure, pass.heights);
      const patchSizeM = finestPatchSizeM(pass.planet);
      const own = sceneContacts(seen.scene, seen.body, ground, patchSizeM);
      // The rocks' sweep beside them (R11.T4.d), widened by the record's gravity and spin.
      const swept = sceneSweepContacts(
        seen.scene,
        seen.body,
        {
          figure: pass.planet.figure,
          ground,
          patchSizeM,
          patchGrid: finestPatchGridUnder(pass.planet),
          maxPatches: pass.maxPatches,
        },
        this.sweepPull(body),
      );
      grounded = [...own, ...swept.contacts].slice(0, MAX_CONTACTS);
      sweepHorizonS = swept.horizonS;
      // The decorative scatter's culling bodies, those at the ground (R11.T6.a), beside them.
      if (pass.scatter !== null) {
        scatterBodies = sceneScatterBoxes(seen.scene, seen.body, ground);
      }
    }
    pass.step({ views: passViews, grounded, scatterBodies, sweepHorizonS });
  }

  /**
   * The wireframe views that hand each wanted body over (R10.T11), in the order they first
   * reported: {@link wireframeHandovers} of each report, from the bodies it handed over at the last
   * step, which it keeps for the next.
   */
  #wireHandingViews(): Map<BodyIdHex, HandingView[]> {
    const handing = new Map<BodyIdHex, HandingView[]>();
    for (const [id, report] of this.#reports) {
      const handed = wireframeHandovers(
        report,
        (body) => (this.#bodies.has(body) ? this.#reliefs.reliefM(body) : null),
        this.#wireHanded.get(id) ?? NO_BODIES,
      );
      if (handed.size === 0) {
        this.#wireHanded.delete(id);
        continue;
      }
      this.#wireHanded.set(id, handed);
      for (const body of handed) {
        const seen = report.scene.bodies.find((each) => each.id === body);
        if (seen === undefined) {
          continue;
        }
        const views = handing.get(body) ?? [];
        views.push({ id, report, body: seen });
        handing.set(body, views);
      }
    }
    return handing;
  }

  /** A scene of the views' last reports holding `body`, with the body as it holds it; `null` where none does. */
  #sceneWith(body: BodyIdHex): { readonly scene: ViewScene; readonly body: ViewBody } | null {
    for (const { scene } of this.#reports.values()) {
      const found = scene.bodies.find((each) => each.id === body);
      if (found !== undefined) {
        return { scene, body: found };
      }
    }
    return null;
  }

  /**
   * The views that hand each wanted body over, in the order they first reported: T10.e's `terrain`
   * regime in a photorealistic view's last plan, for a body whose rotation is known (R10.T16.b;
   * the wireframe's are {@link TerrainSession}'s `#wireHandingViews`, R10.T11); and under
   * `HANDOVER_AT_CELLS` each disc of its plan in its hand-over range, whose pass is warmed while
   * the disc is drawn ({@link warmingDiscs}).
   */
  #handingViews(): Map<BodyIdHex, HandingView[]> {
    const handing = new Map<BodyIdHex, HandingView[]>();
    for (const [id, report] of this.#reports) {
      // The style the view drew, not the one it is to draw: a view standing in with the wireframe
      // after a device loss hands nothing over (S8).
      if (report.drawnStyle !== "photorealistic") {
        continue;
      }
      const warming = this.#handoverAtCells
        ? warmingDiscs(report, (body) =>
            this.#bodies.has(body) ? this.#reliefs.reliefM(body) : null,
          )
        : NO_BODIES;
      for (const [body, regime] of report.regimes) {
        if ((regime !== "terrain" && !warming.has(body)) || !this.#bodies.has(body)) {
          continue;
        }
        const seen = report.scene.bodies.find((each) => each.id === body);
        if (seen === undefined || seen.rotation === null || !regimeHolds(report, seen)) {
          continue;
        }
        const views = handing.get(body) ?? [];
        views.push({ id, report, body: seen });
        handing.set(body, views);
      }
    }
    return handing;
  }

  /**
   * Makes `body`'s pass of `shading` into `passes` at its first hand-over in a view of its style,
   * on its field header's figure and the workers' level table, through a lane of the pool, once its
   * detail seed and header are held; nothing while the device is lost (the next step tries again).
   * The wireframe's bakes skip the class weights and the horizon map (decision D10).
   */
  #makePass(
    body: BodyIdHex,
    first: HandingView,
    shading: PassShading,
    passes: Map<BodyIdHex, TerrainPass>,
  ): void {
    const held = this.#bodies.get(body);
    const header = this.#store.header(body);
    const detailSeed = this.detailSeed(body);
    if (held === undefined || header === null || detailSeed === null) {
      return;
    }
    const figure: BodyFigure = {
      equatorialRadiusM: header.equatorial_radius_m,
      polarRadiusM: header.polar_radius_m,
      pole: null,
    };
    if (!(figure.polarRadiusM > 0 && figure.polarRadiusM <= figure.equatorialRadiusM)) {
      return;
    }
    let terrain: TerrainSettings | null;
    let weights: WeightsLayerSetting;
    let normals: NormalsLayerSetting;
    let material: string;
    switch (shading) {
      case "lit":
        terrain = this.#litTerrain;
        weights = "baked";
        normals = "baked";
        material = "terrain material";
        break;
      case "wire":
        // The wireframe's cache, sized by its slots (`WIREFRAME_TERRAIN_SLOTS`, R10.T11), which
        // hold no normals, so that its bakes make none.
        terrain = wireframeTerrainSettings(first.report.setting);
        weights = "skipped";
        normals = "skipped";
        material = "wireframe's terrain material";
        break;
    }
    // The workers' latest level bounds: the table, σ by level (R10.T4.b) and the level charge
    // (R09.T8.d (b3)).
    const bounds = this.#pool.fieldBounds(body);
    const detailSets = shading === "lit" ? this.#detailSetsOf(body, header, detailSeed) : null;
    let pass: TerrainPass;
    try {
      pass = new TerrainPass({
        engine: this.#engine,
        setting: first.report.setting,
        ...(terrain === null ? {} : { terrain }),
        planet: planetGeometry(
          figure,
          bounds?.table ?? null,
          bounds?.sigmaM ?? null,
          SELECTION_RULE,
          bounds?.chargeM ?? null,
        ),
        source: {
          kind: "body",
          body,
          detailSeed,
          weights,
          // The A/B's lit bakes skip the map alone (R10.T15.b); the wireframe's skip it with the weights.
          ...(shading === "lit" && this.#horizonMap === "skipped" ? { horizon: "skipped" } : {}),
          ...(normals === "skipped" ? { normals } : {}),
        },
        createPool: (bake) => this.#pool.lane(bake),
        survey: held.survey,
        // Compiled when the session was made, so that the hand-over compiles none (R10.T14.d).
        materials: this.#materials,
        // The engine's one set of cascades, which every view draws into in turn (R10.T9.b), and
        // the body's relief for their caster reach.
        ...(shading === "lit" ? { shadows: this.#shadows } : {}),
        reliefM: () => this.#store.header(body)?.realised_relief_m ?? null,
        // Each view's selection opened by its motion, so that no strip at its leading edge is
        // left unselected while its mask discards the reference surface there (S6).
        frustumMargin: "motion",
        // Its bakes asked ahead of each view's motion too (R10.T14.b).
        ...(this.#lookaheadClockMs === null ? {} : { lookaheadClockMs: this.#lookaheadClockMs }),
        ...(this.#geometry === null ? {} : { geometry: this.#geometry }),
        ...(this.#morphInMs === undefined ? {} : { morphInMs: this.#morphInMs }),
        ...(this.#budgetHoldMargin === undefined
          ? {}
          : { budgetHoldMargin: this.#budgetHoldMargin }),
        // The field's cells drawn before the hand-over, and kept after it (`HANDOVER_AT_CELLS`).
        ...(shading === "lit" && this.#handoverAtCells
          ? { surveyedFloorLevel: cellPatchLevel(header.level) }
          : {}),
        // Its body's generated detail sets, on a setting that draws decoration (R11.T2.c).
        ...(detailSets === null ? {} : { detailSets }),
        // Its body's conditions for its decoration's ripples, where its forms draw it (R11.T2.b).
        ...(shading === "lit" && this.#materials.decorated
          ? {
              decoration: {
                surfacePressurePa: header.surface_pressure_pa,
                months: header.months,
                seasonEccentricity: header.season_eccentricity,
              },
            }
          : {}),
        // The finest patches' rocks, lit or in the wireframe (plan R11, R11.T4.b).
        ...(this.#rockSource === null ? {} : { rocks: this.#rockSource }),
        // The decorative scatter's handles, compiled with the session's, where it draws scatter
        // (R11.T6.a): only a lit pass takes them.
        ...(shading === "lit" && this.#scatterKernels !== null
          ? { scatter: this.#scatterKernels }
          : {}),
      });
    } catch (error: unknown) {
      if (error instanceof EngineUnavailable) {
        return;
      }
      throw error;
    }
    pass.setReducedMotion(this.#reducedMotion);
    passes.set(body, pass);
    void pass.ready().catch((error: unknown) => {
      console.error(`the ${material} of ${body} failed:`, error);
    });
  }

  /** After a device loss: every mask made again from the cells it holds; nothing fetched or posted. */
  #restored(): void {
    for (const held of this.#bodies.values()) {
      held.mask.restore();
    }
  }

  /** Makes each newly wanted body's mask and detail seed, and releases each body no longer wanted. */
  #followWants(): void {
    const wanted = this.#store.wanted;
    for (const [body, held] of this.#bodies) {
      if (!wanted.has(body)) {
        this.#drop(body, held);
      }
    }
    for (const body of wanted) {
      if (!this.#bodies.has(body)) {
        this.#take(body);
      }
    }
  }

  /** Holds a newly wanted body: its mask, and its detail seed, its scene's own or asked for. */
  #take(body: BodyIdHex): void {
    const held: SessionBody = {
      mask: new CoverageMask(this.#textures, `coverage mask ${body}`),
      survey: new SurveyedCells(),
      seed: { kind: "none" },
      season: { kind: "none" },
      surfaceGravityMps2: null,
      spinRadPerS: null,
      pendingCoverage: null,
      epoch: 0,
    };
    this.#bodies.set(body, held);
    const seen = this.#sceneBody(body);
    if (seen === null) {
      return;
    }
    const own = seen.body.detailSeed;
    if (own === undefined) {
      this.#askSeed(body, held, seen.time);
    } else {
      this.#seedHeld(body, held, own);
    }
  }

  /**
   * Releases a body no longer wanted: its pass (released with its field already, as a rule), its
   * detail seed's and its planet's record's requests, its class map and its mask.
   */
  #drop(body: BodyIdHex, held: SessionBody): void {
    this.#disposePasses(body);
    this.#decorationWaiting.delete(body);
    this.#bodies.delete(body);
    if (held.seed.kind === "asking") {
      held.seed.cancel();
    }
    if (held.season.kind === "asking") {
      held.season.cancel();
    }
    this.#classMaps.release(body);
    this.#oceanMaps.release(body);
    this.#seas.delete(body);
    this.#seasonReported.delete(body);
    held.mask.release();
  }

  /** `body` as some view's scene holds it, with that scene's time; `null` where none does. */
  #sceneBody(body: BodyIdHex): { readonly body: ViewBody; readonly time: UniverseTime } | null {
    for (const { scene } of this.#reports.values()) {
      const found = scene.bodies.find((each) => each.id === body);
      if (found !== undefined) {
        return { body: found, time: scene.time };
      }
    }
    return null;
  }

  /** Holds `body`'s detail seed and wants its class map with it. */
  #seedHeld(body: BodyIdHex, held: SessionBody, seed: DetailSeedHex): void {
    held.seed = { kind: "held", seed };
    this.#classMaps.want(body, seed);
  }

  /**
   * Asks `body`'s record for its detail seed, one `body_detail` at the scene's time, or waits for
   * the link: the session's one fetch of the hooks, which `VIEW`'s `BodyDetailShare` joins with the
   * atmosphere cache's, answering it from the cache's reply where it holds one (plan R08,
   * R08.T10.b). The same record gives
   * the orbit that sets the body's seasons (R10.T12), or names a moon's planet, whose record is then
   * asked once ({@link TerrainSession}'s `#askSeason`).
   */
  #askSeed(body: BodyIdHex, held: SessionBody, time: UniverseTime): void {
    if (!this.#linkUp) {
      held.seed = { kind: "waiting", time };
      return;
    }
    const pending = this.#requests.request(toBodyDetailRequest(this.#universe, body, time));
    const asking: SeedState = {
      kind: "asking",
      time,
      cancel: () => {
        pending.cancel();
      },
    };
    held.seed = asking;
    const take = async (): Promise<void> => {
      const outcome = await pending.outcome;
      if (this.#bodies.get(body) !== held || held.seed !== asking) {
        return;
      }
      if (outcome.ok) {
        const { record } = outcome.response;
        held.surfaceGravityMps2 = bodyRecordSurfaceGravity(record);
        held.spinRadPerS = bodyRecordSpinRate(record, outcome.response.time);
        const seed = bodyDetailSeed(record);
        if (seed === null) {
          held.seed = { kind: "none" };
        } else {
          this.#seedHeld(body, held, seed);
        }
        this.#takeSeasons(body, held, bodyRecordSeasons(record), time);
      } else if (outcome.error.code === "link_lost") {
        held.seed = { kind: "waiting", time };
      } else if (!cancelled(outcome.error.code)) {
        // Held until the body is wanted afresh, as the store holds a refused field.
        held.seed = { kind: "none" };
      }
    };
    void take().catch((error: unknown) => {
      console.error(`the detail seed of ${body} could not be taken:`, error);
    });
  }

  /**
   * Holds the orbit `body`'s record says sets its seasons: its own, or for a moon its planet's,
   * whose record is asked at `time`; none where the record holds none.
   */
  #takeSeasons(
    body: BodyIdHex,
    held: SessionBody,
    seasons: RecordSeasons,
    time: UniverseTime,
  ): void {
    switch (seasons.kind) {
      case "own":
        held.season = { kind: "held", orbit: seasons.orbit };
        return;
      case "planet":
        this.#askSeason(body, held, seasons.planet, time);
        return;
      case "none":
        held.season = { kind: "none" };
        return;
    }
    unreachable(seasons);
  }

  /**
   * Asks the record of `planet`, the planet of the moon `body`, for the orbit that sets the moon's
   * seasons (R10.T12; decision-r10-t12-leans §6 (b)), one `body_detail` at `time`, or waits for the
   * link; the season is none where the record is refused or holds no orbit the client propagates.
   */
  #askSeason(body: BodyIdHex, held: SessionBody, planet: BodyIdHex, time: UniverseTime): void {
    if (held.season.kind === "asking") {
      held.season.cancel();
    }
    if (!this.#linkUp) {
      held.season = { kind: "waiting", planet, time };
      return;
    }
    const pending = this.#requests.request(toBodyDetailRequest(this.#universe, planet, time));
    const asking: SeasonState = {
      kind: "asking",
      planet,
      time,
      cancel: () => {
        pending.cancel();
      },
    };
    held.season = asking;
    const take = async (): Promise<void> => {
      const outcome = await pending.outcome;
      if (this.#bodies.get(body) !== held || held.season !== asking) {
        return;
      }
      if (outcome.ok) {
        const orbit = bodyRecordOrbit(outcome.response.record);
        held.season = orbit === null ? { kind: "none" } : { kind: "held", orbit };
      } else if (outcome.error.code === "link_lost") {
        held.season = { kind: "waiting", planet, time };
      } else if (!cancelled(outcome.error.code)) {
        held.season = { kind: "none" };
      }
    };
    void take().catch((error: unknown) => {
      console.error(`the seasonal orbit of ${body}'s planet ${planet} could not be taken:`, error);
    });
  }
}
