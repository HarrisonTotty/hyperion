/**
 * The smoke harness's frame check (plan R10, R10.T16.c, `R10.T16 the frame` in part 15 and
 * `R10.T16 the frame's symbology` in part 20): a photorealistic frame with the Moon-like fixture's
 * body handed over to its terrain, drawn as `VIEW` draws it, on the real device; the holder, for
 * the whole of R10.T16, of "no pixel drawn by both surfaces on the datum"
 * (decision-r10-t16-contracts §6).
 *
 * @remarks
 * The world is the Moon-like fixture's first survey, taken by a pool of two height workers made
 * without bake settings, as the terrain session's is; its blocks feed the body's survey, which
 * selection reads, and its GPU coverage mask. Two lit passes bake through lanes of the pool: one as
 * baked, and one whose every bake is laid on the datum (`onTheDatum`), so that the two surfaces
 * coincide and no relief stands one in front of the other. The camera is the survey-edge check's,
 * 30 km over the first survey's +i edge about 60° below the horizon (`poseOver`), the body
 * handed over by its relief at its limb. Each frame is made through the live path: the plan's body
 * gives each pass's view (`terrainViewOf`), its disc record the lights (`terrainLightingOf`), the
 * view's `LiveFrameTerrain` the draws and the mask, given only once the view's draw set leaves
 * nothing missing. It checks:
 *
 * - the frame's bodies pass, the reference surface then the terrain, as `PhotorealRenderer` draws
 *   it, into a scene target: every texel finite and every pixel drawn by one or the other;
 * - on the datum, each surface alone: no pixel drawn by both, and each drawing its part;
 * - the whole frame through `PhotorealRenderer` onto a canvas, its plan handing the body over, with
 *   two marks in its symbology: one 15 km under the surveyed ground, which the terrain's depth in
 *   the symbology's pass hides, and one 2 km over it, which stands; drawn again with no terrain
 *   depth, both stand;
 * - the whole frame again, its symbology the body's occluder sphere and two lines of its own on the
 *   datum, as its graticule is: the one over the surveyed ground gives way to the terrain, and the
 *   one beyond the survey's edge stands (R10.T16.f); drawn again with no datum giving way, as the
 *   overlay was built before R10.T16.f, both stand;
 * - R10.T16.c's grazing fix, over a third pass whose every bake lies wholly on the datum
 *   (`whollyOnTheDatum`), seen grazing it: from 10 km up at 2°, a mark 1 km behind the ground,
 *   which the terrain's depth hides (its old slope term, some 16 km there, showed it); and from
 *   2 km up at 2°, 10° and 60°, a line on the ground drawn as the survey edge is, pulled to the
 *   ground, which draws whole, where the same line not pulled loses its nearer half;
 * - and its per-fragment pull, over a fourth pass wholly on the datum but for a ridge across the
 *   view (`ridged`): from 10 km up at 2°, a line on the datum drawn as the survey edge is, behind
 *   the ridge by less than the 3 px of the datum's depth slope every fragment was once pulled by,
 *   draws no pixel.
 */

import { add, dot, norm, normalise, scale, sub, type Vec3, vec3 } from "../geometry/vec3";
import { PROVISIONAL_PHOTOMETRY } from "../view/appearance/fromWire";
import {
  type BodyFrameOptions,
  type BodyFramePlan,
  type LitBodyInput,
  LitBodyRenderer,
  planLitBodies,
} from "../view/bodies/draw";
import {
  NEAR_PLANE_M,
  perspectiveReversedInfinite,
  project,
  viewRotation4,
} from "../view/camera/projection";
import {
  DEPTH_PYRAMID_KERNEL,
  DepthPyramid,
  type FrameOcclusion,
  pyramidProjectionOf,
} from "../view/clusters/hzb";
import type { ClusterPassStats } from "../view/clusters/stats";
import { CLUSTER_BASE_UNIFORM } from "../view/clusters/buckets";
import { TERRAIN_CLUSTERS_PER_PAGE } from "../view/clusters/terrain";
import { withVisibilityIds } from "../view/clusters/resolve";
import {
  unpackVisibilityId,
  VISIBILITY_LATE_RASTER_LABEL,
  VISIBILITY_RASTER_LABEL,
  VISIBILITY_RESOLVE_LABEL,
  VisibilityBuffer,
} from "../view/clusters/visibility";
import {
  terrainLitClusterMaterialSpec,
  terrainResolveMaterialSpec,
} from "../view/terrain/terrainMaterial";
import { type PlaceAgreement, probePlaces } from "./resolveProbe";
import { lookAlong, rotate } from "../view/camera/quaternion";
import { viewId } from "../view/camera/state";
import { IDENTITY_ROTATION } from "../view/coords/rotation";
import { occluderRadius } from "../view/depth/depth";
import type { KernelPair } from "../view/engine/kernels";
import type {
  DrawItem,
  MaterialHandle,
  RenderEngine,
  RenderView,
  WgslMaterialSpec,
} from "../view/engine/types";
import { DISC_ANNULI_HIGH } from "../view/lighting/annuli";
import { sunLikeHostDisc } from "../view/lighting/hostDisc";
import { PLANETSHINE_SOURCES_HIGH } from "../view/lighting/planetshine";
import { overlaySubmission } from "../view/photoreal/overlay";
import { PHOTOREAL_PASS_LABELS } from "../view/photoreal/passes";
import { createSceneTarget } from "../view/photoreal/sceneTarget";
import { type PhotorealOverlay, PhotorealRenderer } from "../view/photoreal/renderer";
import {
  GEOMETRY_BEFORE_R14,
  type GeometrySettings,
  SETTINGS,
  TERRAIN_SETTINGS,
  type TerrainVertexPath,
} from "../view/quality/qualitySetting";
import type { CapturedImage } from "./atmosphere";
import {
  beyondThirdStop,
  captureOf,
  captureScale,
  isTerrain,
  maskOf,
  stopsApart,
} from "./leverCaptures";
import { AU_M } from "../view/scenes/kept";
import { CoverageMask } from "../view/terrain/coverage";
import {
  type FrameTerrainSource,
  LiveFrameTerrain,
  terrainViewOf,
} from "../view/terrain/frameTerrain";
import type { FrameTerrain, FrameVisibility } from "../view/photoreal/renderer";
import { handoverTauPx, limbDistanceM, pixelAngleRad } from "../view/terrain/handover";
import { uvToSt, vertexSpacing, xyzToFaceUv } from "../view/terrain/cube";
import { type PatchKey, sameKey } from "../view/terrain/patchKey";
import { SurveyedCells } from "../view/terrain/surveyLookup";
import {
  type RockSource,
  TerrainPass,
  type TerrainDrawnPatches,
  type TerrainGeometryCounts,
  type TerrainPool,
  type TerrainView,
  type TerrainViewFrame,
} from "../view/terrain/terrainPass";
import {
  CLUSTER_LIT_LATE_PASS,
  CLUSTER_LIT_PASS,
  LIT_INTERIOR_INDICES,
  LIT_PATCH_INDICES,
} from "../view/terrain/gpu/resources";
import { PATCH_VERTICES_PER_SIDE } from "../view/terrain/slotLayout";
import {
  finestPatchSizeM,
  type GroundContact,
  heldGroundUnder,
  heldRadiusM,
} from "../view/terrain/grounded";
import type { BakedPatch } from "../view/terrain/workers/messages";
import { HeightWorkerPool, type HeightWorkerLane } from "../view/terrain/workers/pool";
import {
  emptyDrawList,
  type LineBatch,
  viewStrokesAt,
  type WireframeDrawList,
} from "../view/wireframe/drawList";
import { WireframeRenderer, WIREFRAME_MATERIALS } from "../view/wireframe/submit";
import { moonLikeFixture } from "../test/moonLikeFixture";
import { rockLayerFrom, rocksAbout } from "../test/rockFixtures";
import type { RockFrameCounts } from "../view/surface/scatter/rockDraw";
import { InThreadRockPageBuilder } from "../view/clusters/meshPageProducer";
import { addCanvas } from "./frames";
import { bytesDigest, type Checks, halfTexels, pause } from "./harness";
import { MOON_LIKE } from "./litTerrain";
import { byAirlessTwins } from "./airlessPasses";
import { SourceTableEngine } from "../view/atmosphere/sourceTableEngine";
import {
  bodyAt,
  datumAt,
  drawn,
  EXPOSURE,
  onTheDatum,
  OVER,
  type Pose,
  poseOver,
  VIEWPORT,
} from "./surveyEdge";
import { BROKEN_CULL_KERNEL, type SmokeFixture } from "./catalogue";
import { smokeGeometry } from "./geometry";
import { type ScatterKernelSource, ScatterKernelSet } from "../view/surface/scatter/scatterKernels";
import {
  decorationLevel,
  decorationSeed,
  largestCellM,
  SCAR_LEVEL_OFFSET,
  scarDiametersM,
  scarSharesAt,
} from "../view/surface/decoration/decorationLattice";
import type { DecorationConditions } from "../view/surface/decoration/terrainDecoration";
import {
  type DetailSetSource,
  DetailKernelSet,
} from "../view/surface/decoration/detailTextureBake";
import { WGSL_CATALOGUE } from "../view/engine/catalogue";
import { stillMaterialSpec } from "../view/terrain/gpu/material";
import { bandLimitM, planetGeometry } from "../view/terrain/planet";
import { LaneHold, type LockstepStep, settleInLockstep } from "./lockstep";

/** The passes' cache budget, 32 MiB: a few hundred lit slots, as the survey-edge check takes. */
const CACHE_BYTES = 2 ** 25;

/**
 * The low setting's geometry with every cluster at stride 1 (R14.T3.c's `strides` off): the frames
 * the lit mesh and the way back draw byte for byte, and the stride-1 side of the strides' own
 * checks, whatever the setting draws.
 */
const LOW_AT_STRIDE_1: GeometrySettings = { ...SETTINGS.low.geometry, strides: "off" };

/** How long the workers may take over the field, and a pass over its streaming, milliseconds. */
const FIELD_TIMEOUT_MS = 60_000;

/**
 * How long the visibility buffer's ID form may take to compile once a frame asks it (plan R14,
 * R14.T2.c), ms: a lit vertex stage, compiled on SwiftShader in some seconds.
 */
const ID_FORM_TIMEOUT_MS = 60_000;

/** The share of the judged terrain pixels the resolve must draw within ⅓ stop of T2.a's (R14.T2.d). */
const RESOLVE_WITHIN_SHARE = 0.995;

/**
 * The most units in the last place the resolve's place may stand from the rasteriser's at the 99th
 * percentile of the pixels (plan R14, R14.T2.d's "a few ulps"): both formed from the corners
 * snapped to the device's sub-pixel grid, SwiftShader's 99th percentile 2 and its largest 5
 * (test-render part 18, 2026-11-05).
 */
const PLACE_P99_ULPS = 4;
const STREAM_TIMEOUT_MS = 90_000;

/**
 * The longest the occlusion's ridge check streams its pass on past its settle (plan R14, R14.T3.d),
 * until nothing stands in; on the pod it rests well within it.
 */
const RIDGE_STREAM_MS = 30_000;

/**
 * How long R14.T3.c's pass about a grounded craft may stream, milliseconds: its forced region to the
 * finest level, the part's alone (part 16).
 */
const CRAFT_TIMEOUT_MS = 150_000;

/** 70° and 8°, rad: R14.T3.c's view of a grounded craft, its depression and its field. */
const RAD_70 = (70 * Math.PI) / 180;
const RAD_8 = (8 * Math.PI) / 180;
const RAD_1 = Math.PI / 180;

/** The view's name, as the session knows `VIEW`'s primary. */
const VIEW = viewId("view");

/** The Moon-like figure with no pole known, as the passes' selection reads it. */
const MOON_LIKE_FIGURE = { ...MOON_LIKE, pole: null };

/** The colour of the check's marks, as `readTokens` would read a token: magenta, which no ground is. */
const MARK = "#ff00ff";

/** The tokens the overlay takes: the marks' casing colour. */
const TOKENS = { surface0: "#000000" };

/** The patch past the survey's +i edge from {@link OVER}: column 48, in its unsurveyed cell 24. */
const BEYOND: PatchKey = { ...OVER, i: OVER.i + 1 };

/**
 * A bake laid wholly on the datum (R10.T16.c's grazing checks): {@link onTheDatum}'s, its origin,
 * from which the face-differences path places each vertex, moved onto the datum's point at vertex
 * (32, 32), and its height range the datum's, by which the pass culls it, so that its ground is the
 * datum's to the millimetre. `onTheDatum`'s patches stand each at its origin's height, a few hundred
 * metres off the datum here, as its checks' poses are set for.
 */
function whollyOnTheDatum(bake: BakedPatch): BakedPatch {
  return { ...onTheDatum(bake), originM: datumAt(bake.key, 32, 32).p, heightRangeM: [0, 0] };
}

/** The ridge's height at its crest, m (R10.T16.c's ridge check, {@link ridged}). */
const RIDGE_HEIGHT_M = 1_500;

/** How far either side of its crest the ridge falls to the datum, m. */
const RIDGE_HALF_WIDTH_M = 2_500;

/** How much nearer the camera's foot than the edge behind it the ridge's crest stands, m. */
const RIDGE_LEAD_M = 11_700;

/**
 * Bakes laid wholly on the datum ({@link whollyOnTheDatum}) but for a ridge across `view`: its
 * crest {@link RIDGE_LEAD_M} nearer the camera's foot along the surface than the body-fixed point
 * `edgeM`, {@link RIDGE_HEIGHT_M} high there and falling as cos² to the datum
 * {@link RIDGE_HALF_WIDTH_M} either side, each vertex's own and morph heights alike. Their cluster
 * errors, measured on the bake's own ground, are dropped, so that no cluster of the ridge is drawn
 * coarser on them (unmeasured records are drawn whole).
 */
function ridged(view: Pose, edgeM: Vec3): (bake: BakedPatch) => BakedPatch {
  const foot = normalise(view.cameraM);
  const radiusM = norm(edgeM);
  const alongM = (p: Vec3): number => Math.acos(Math.min(1, dot(normalise(p), foot))) * radiusM;
  const crestM = alongM(edgeM) - RIDGE_LEAD_M;
  return (bake) => {
    const { clusterErrors: _clusterErrors, ...laid } = whollyOnTheDatum(bake);
    const heights = new Float32Array(bake.heights.length);
    let topM = 0;
    for (let y = 0; y < PATCH_VERTICES_PER_SIDE; y += 1) {
      for (let x = 0; x < PATCH_VERTICES_PER_SIDE; x += 1) {
        const offM = alongM(datumAt(bake.key, x, y).p) - crestM;
        const heightM =
          Math.abs(offM) < RIDGE_HALF_WIDTH_M
            ? RIDGE_HEIGHT_M * Math.cos(((Math.PI / 2) * offM) / RIDGE_HALF_WIDTH_M) ** 2
            : 0;
        const n = y * PATCH_VERTICES_PER_SIDE + x;
        heights[2 * n] = heightM;
        heights[2 * n + 1] = heightM;
        topM = Math.max(topM, heightM);
      }
    }
    return {
      ...laid,
      heights,
      heightRangeM: [0, topM],
      boundingRadiusM: bake.boundingRadiusM + topM,
    };
  };
}

/** A lane of the pool whose bakes are laid on the datum by `lay` before the pass takes them. */
function onTheDatumLane(
  lane: HeightWorkerLane,
  lay: (bake: BakedPatch) => BakedPatch,
): TerrainPool {
  return {
    reprioritise: (demand) => {
      lane.reprioritise(demand);
    },
    onBaked: (cb) =>
      lane.onBaked((bake) => {
        cb(lay(bake));
      }),
    onFailed: (cb) => lane.onFailed(cb),
    terminate: () => {
      lane.terminate();
    },
    get unavailable(): boolean {
      return lane.unavailable;
    },
  };
}

/** Waits for `done`, polling every 20 ms, up to `timeoutMs`; whether it came. */
async function until(done: () => boolean, timeoutMs: number): Promise<boolean> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) {
      return false;
    }
    // The workers and the engine answer on the event loop.
    // oxlint-disable-next-line no-await-in-loop
    await pause(20);
  }
  return true;
}

/** The body as the frame lights it: handed over by a relief of four times τ at its limb. */
function bodyOf(pose: Pose): LitBodyInput {
  const centreM = scale(pose.cameraM, -1);
  const limbM = limbDistanceM(
    Math.hypot(centreM.x, centreM.y, centreM.z),
    MOON_LIKE.equatorialRadiusM,
  );
  return {
    id: "5e5e000000000000.0003",
    centreM,
    figure: { ...MOON_LIKE, pole: { x: 0, y: 0, z: 1 } },
    photometry: PROVISIONAL_PHOTOMETRY,
    rotation: IDENTITY_ROTATION,
    handoverReliefM:
      4 * handoverTauPx("photorealistic", "low") * limbM * pixelAngleRad(pose.camera, VIEWPORT),
    lighting: undefined,
  };
}

/** A frame's lit bodies options, as the low setting's view takes them. */
function optionsOf(pose: Pose): BodyFrameOptions {
  return {
    camera: pose.camera,
    viewport: VIEWPORT,
    presentedPx: VIEWPORT,
    exposureScale: EXPOSURE,
    annuli: DISC_ANNULI_HIGH,
    planetshine: PLANETSHINE_SOURCES_HIGH,
    setting: "low",
  };
}

/** One frame of `pass`'s view through the live path: its plan, terrain draws and mask. */
interface LiveFrame {
  readonly plan: BodyFramePlan;
  readonly body: LitBodyInput;
  readonly terrain: LiveFrameTerrain;
  readonly terrainDraws: ReturnType<LiveFrameTerrain["draws"]>;
}

/** The patches the last frame of each pass drew (plan R14, R14.T1.a), by pass. */
const drawnPatches = new WeakMap<TerrainPass, TerrainDrawnPatches>();

/** The rocks the last frame of each pass drew (plan R11, R11.T4.b), by pass; `null` for none. */
const drawnRocks = new WeakMap<TerrainPass, RockFrameCounts | null>();

/** The hold on each pass's lanes, which {@link settled} releases and holds again (`lockstep.ts`). */
const laneHolds = new WeakMap<TerrainPass, LaneHold>();

/** The view's frame terrain over `pass` and the body's mask, `VIEW`'s session's seams. */
function sourceOf(pass: TerrainPass, mask: CoverageMask): FrameTerrainSource {
  return {
    drawTerrain: (view, _body, input) => {
      const frame = pass.drawFor(view, input);
      drawnPatches.set(pass, frame.patches);
      drawnRocks.set(pass, frame.rocks ?? null);
      return frame;
    },
    coverageMask: () => mask.texture,
    coverageWhole: () => mask.whole,
    drawLateTerrain: (view, _body, byIds) => pass.lateDrawFor(view, byIds),
    pass: () => pass,
  };
}

/** The pixels at which two frames' texels differ, and the largest difference of any channel. */
function differingTexels(
  a: Float32Array,
  b: Float32Array,
): { readonly pixels: number; readonly largest: number } {
  let pixels = 0;
  let largest = 0;
  for (let p = 0; p + 3 < Math.min(a.length, b.length); p += 4) {
    let differs = false;
    for (let c = 0; c < 4; c += 1) {
      const d = Math.abs((a[p + c] ?? 0) - (b[p + c] ?? 0));
      if (d > 0 || Number.isNaN(d)) {
        differs = true;
        largest = Math.max(largest, Number.isNaN(d) ? Infinity : d);
      }
    }
    pixels += differs ? 1 : 0;
  }
  return { pixels, largest };
}

/**
 * The pixels of a terrain-alone frame `before` draws inside its terrain, the pixel and its eight
 * neighbours drawn, that `after` leaves undrawn (plan R14, R14.T3.c): where a crack between its
 * clusters shows what lies behind.
 */
function cracksOf(before: Float32Array, after: Float32Array): number {
  const { widthPx, heightPx } = VIEWPORT;
  let cracks = 0;
  for (let y = 1; y + 1 < heightPx; y += 1) {
    for (let x = 1; x + 1 < widthPx; x += 1) {
      const p = y * widthPx + x;
      if (isTerrain(after, p)) {
        continue;
      }
      let inside = true;
      for (let dy = -1; dy <= 1 && inside; dy += 1) {
        for (let dx = -1; dx <= 1 && inside; dx += 1) {
          inside = isTerrain(before, p + dy * widthPx + dx);
        }
      }
      cracks += inside ? 1 : 0;
    }
  }
  return cracks;
}

/** Pass `pass`'s clusters drawn in `stats`, or `null` without them (plan R14, R14.T3.d). */
function litOf(stats: ReadonlyArray<ClusterPassStats> | null, pass: number): number | null {
  return stats?.[pass]?.clusters ?? null;
}

/** No patches drawn, where a frame gave no counts. */
const NO_DRAWN_PATCHES: TerrainDrawnPatches = { interior: 0, edge: 0, fins: 0, edgeStandIns: 0 };

/**
 * Steps `pass` from `pose`, with `grounded`'s contacts, and makes the frame, as `VIEW`'s loop and
 * drawer do, with `occlusion` where its renderer runs the two-pass occlusion (plan R14, R14.T3.d).
 */
function liveFrame(
  pass: TerrainPass,
  mask: CoverageMask,
  pose: Pose,
  nowMs: number,
  grounded: ReadonlyArray<GroundContact> = [],
  occlusion?: FrameOcclusion,
  floorStepped = false,
): LiveFrame {
  const frame = steppedFrame(pass, mask, pose, nowMs, grounded, floorStepped);
  return { ...frame, terrainDraws: frame.terrain.draws(frame.plan, [frame.body], occlusion) };
}

/**
 * {@link liveFrame}'s frame before its terrain draws, for a renderer that draws them itself with
 * its own occlusion (plan R14, R14.T3.d); with `floorStepped`, the view's frame-rate floor stepped
 * down, which sheds its decoration (plan R11, R11.T2.b).
 */
function steppedFrame(
  pass: TerrainPass,
  mask: CoverageMask,
  pose: Pose,
  nowMs: number,
  grounded: ReadonlyArray<GroundContact> = [],
  floorStepped = false,
): Omit<LiveFrame, "terrainDraws"> {
  const base = bodyOf(pose);
  const view = terrainViewOf(base, pose.camera, VIEWPORT);
  if (view === null) {
    throw new Error("the body turns");
  }
  pass.step({
    views: [{ id: VIEW, view, tauPx: handoverTauPx("photorealistic", "low"), weight: 1 }],
    grounded,
  });
  const terrain = new LiveFrameTerrain(sourceOf(pass, mask), {
    view: VIEW,
    camera: pose.camera,
    presentedPx: VIEWPORT,
    exposureScale: EXPOSURE,
    occluderSlopePx: emptyDrawList(viewStrokesAt(1)).occluderSlopePx,
    nowMs,
    floorStepped,
  });
  const coverage = terrain.surveyCoverage(base.id);
  const body: LitBodyInput =
    coverage === null
      ? base
      : {
          ...base,
          surveyCoverage: {
            mask: coverage,
            rotation: IDENTITY_ROTATION,
            whole: terrain.surveyedWhole(base.id),
          },
        };
  const plan = planLitBodies(
    [body],
    [{ disc: sunLikeHostDisc(), centreM: add(body.centreM, scale(pose.sun, AU_M)) }],
    optionsOf(pose),
    new Map([[body.id, "disc"]]),
  );
  return { plan, body, terrain };
}

/**
 * A frame drawn as the renderer draws it with the two-pass occlusion (plan R14, R14.T3.d): `early`,
 * then `pyramid` built from that raster's depth, then `late()`'s draws over it, loading its colour
 * and depth; read back.
 */
async function drawnOccluded(
  engine: RenderEngine,
  pose: Pose,
  early: ReadonlyArray<DrawItem>,
  pyramid: DepthPyramid,
  late: () => ReadonlyArray<DrawItem>,
): Promise<Float32Array> {
  const target = createSceneTarget(engine, "smoke occluded frame", VIEWPORT);
  try {
    const depth = target.depth;
    if (depth === null) {
      throw new Error("the scene target has no depth");
    }
    const frame = {
      viewRotation: viewRotation4(pose.camera.orientation),
      projection: perspectiveReversedInfinite(
        pose.camera.fovXRad,
        VIEWPORT.widthPx / VIEWPORT.heightPx,
        NEAR_PLANE_M,
      ),
      postProcesses: [],
    };
    target.render({ ...frame, label: PHOTOREAL_PASS_LABELS.bodies, draws: early });
    pyramid.build(depth, pyramidProjectionOf(pose.camera.fovXRad, VIEWPORT));
    target.render({
      ...frame,
      label: PHOTOREAL_PASS_LABELS.bodiesLate,
      draws: late(),
      colourLoad: "load",
    });
    return halfTexels(await engine.readTexture(target.colour));
  } finally {
    target.dispose();
  }
}

/** A frame's scene read back: its colour, its depth and, drawn by the visibility buffer, its IDs. */
interface DrawnScene {
  readonly colour: Float32Array;
  readonly depth: Float32Array;
  readonly ids: Uint32Array | null;
}

/** The frame's matrices from `pose`, as the renderer forms them. */
function poseFrame(pose: Pose): {
  readonly viewRotation: Float32Array;
  readonly projection: Float32Array;
  readonly postProcesses: [];
} {
  return {
    viewRotation: viewRotation4(pose.camera.orientation),
    projection: perspectiveReversedInfinite(
      pose.camera.fovXRad,
      VIEWPORT.widthPx / VIEWPORT.heightPx,
      NEAR_PLANE_M,
    ),
    postProcesses: [],
  };
}

/** `draws` drawn forward in the bodies pass of a fresh scene target from `pose`, read back. */
async function drawnScene(
  engine: RenderEngine,
  pose: Pose,
  draws: ReadonlyArray<DrawItem>,
): Promise<DrawnScene> {
  const target = createSceneTarget(engine, "smoke forward frame", VIEWPORT);
  try {
    const depth = target.depth;
    if (depth === null) {
      throw new Error("the scene target has no depth");
    }
    target.render({ ...poseFrame(pose), label: PHOTOREAL_PASS_LABELS.bodies, draws });
    const [colour, depthBytes] = await Promise.all([
      engine.readTexture(target.colour),
      engine.readTexture(depth),
    ]);
    return { colour: halfTexels(colour), depth: new Float32Array(depthBytes), ids: null };
  } finally {
    target.dispose();
  }
}

/**
 * A frame drawn as the renderer draws it by the visibility buffer (plan R14, R14.T2.c to T2.e):
 * `visibility`'s ID raster into a visibility target drawn with the scene's depth, then the resolve's
 * pass, loading the scene's colour and depth: its resolve over the IDs, then `figures`, then its
 * forward draws; read back, its IDs with it.
 */
async function drawnByIds(
  engine: RenderEngine,
  pose: Pose,
  figures: ReadonlyArray<DrawItem>,
  visibility: FrameVisibility,
): Promise<DrawnScene> {
  const target = createSceneTarget(engine, "smoke frame by IDs", VIEWPORT);
  let buffer: VisibilityBuffer | null = null;
  try {
    buffer = new VisibilityBuffer(engine, "smoke frame by IDs", target, VIEWPORT);
    const depth = target.depth;
    if (depth === null) {
      throw new Error("the scene target has no depth");
    }
    const frame = poseFrame(pose);
    // The sky's pass clears the scene's colour and depth before the raster, as the renderer's does.
    target.render({ ...frame, label: PHOTOREAL_PASS_LABELS.bodies, draws: [] });
    buffer.target.render({ ...frame, label: VISIBILITY_RASTER_LABEL, draws: visibility.raster });
    const ids = buffer.ids;
    target.render({
      ...frame,
      label: VISIBILITY_RESOLVE_LABEL,
      draws: [
        ...visibility.resolve.map((draw) => withVisibilityIds(draw, ids)),
        ...figures,
        ...visibility.forward,
      ],
      colourLoad: "load",
    });
    const [colour, depthBytes, idBytes] = await Promise.all([
      engine.readTexture(target.colour),
      engine.readTexture(depth),
      engine.readTexture(ids),
    ]);
    return {
      colour: halfTexels(colour),
      depth: new Float32Array(depthBytes),
      ids: new Uint32Array(idBytes),
    };
  } finally {
    buffer?.dispose();
    target.dispose();
  }
}

/**
 * How the IDs a raster wrote name its draws' triangles (plan R14, R14.T2.c): the pixels holding one,
 * and of them those naming none, an ID whose visible-cluster index lies in no bucket draw's entries
 * from its list's base, or whose triangle lies past that bucket's template's, or whose entry is no
 * block or strip of an instance the raster's records hold.
 */
async function idsNamed(
  engine: RenderEngine,
  raster: ReadonlyArray<DrawItem>,
  ids: Uint32Array,
): Promise<{ readonly pixels: number; readonly namingNone: number; readonly clusters: number }> {
  const first = raster[0];
  const lists = first?.storageBuffers?.["clusterLists"];
  const args = first?.indirect?.buffer;
  if (first === undefined || lists === undefined || args === undefined) {
    return { pixels: 0, namingNone: 0, clusters: 0 };
  }
  const [listWords, argWords] = await Promise.all([
    engine.readBuffer(lists, "tolerance").then((bytes) => new Uint32Array(bytes)),
    engine.readBuffer(args, "tolerance").then((bytes) => new Uint32Array(bytes)),
  ]);
  const buckets = raster.map((draw) => {
    const at = (draw.indirect?.offsetBytes ?? 0) / 4;
    return {
      base: draw.uniforms[CLUSTER_BASE_UNIFORM]?.[0] ?? -1,
      count: argWords[at + 1] ?? 0,
      triangles: (argWords[at] ?? 0) / 3,
    };
  });
  let pixels = 0;
  let namingNone = 0;
  const seen = new Set<number>();
  for (const id of ids) {
    const named = unpackVisibilityId(id);
    if (named === null) {
      continue;
    }
    pixels += 1;
    seen.add(named.visible);
    const bucket = buckets.find(
      ({ base, count }) => named.visible >= base && named.visible < base + count,
    );
    const entry = listWords[named.visible] ?? 0;
    if (
      bucket === undefined ||
      named.triangle >= bucket.triangles ||
      (entry & 0xff) >= TERRAIN_CLUSTERS_PER_PAGE
    ) {
      namingNone += 1;
    }
  }
  return { pixels, namingNone, clusters: seen.size };
}

/**
 * The resolve's place of each pixel against the rasteriser's (plan R14, R14.T2.d; `resolveProbe.ts`):
 * `visibility`'s raster drawn into a fresh visibility target, then both probes over the frame,
 * the rasteriser's by its `opaque` buckets, of the `path` the pass draws on.
 */
async function probedByIds(
  engine: RenderEngine,
  pose: Pose,
  visibility: FrameVisibility,
  opaque: ReadonlyArray<DrawItem>,
  path: TerrainVertexPath,
): Promise<PlaceAgreement> {
  const resolveDraw = visibility.resolve[0];
  if (resolveDraw === undefined) {
    throw new Error("the frame by IDs has no resolve");
  }
  const target = createSceneTarget(engine, "smoke place probe", VIEWPORT);
  let buffer: VisibilityBuffer | null = null;
  try {
    buffer = new VisibilityBuffer(engine, "smoke place probe", target, VIEWPORT);
    const frame = poseFrame(pose);
    buffer.target.render({ ...frame, label: VISIBILITY_RASTER_LABEL, draws: visibility.raster });
    return await probePlaces({
      engine,
      frame,
      size: VIEWPORT,
      opaque,
      lit: terrainLitClusterMaterialSpec(path, false),
      resolve: terrainResolveMaterialSpec(path, false),
      resolveDraw,
      ids: buffer.ids,
    });
  } finally {
    buffer?.dispose();
    target.dispose();
  }
}

/** The pixels outside `mask`'s bodies at which two frames' texels differ at all. */
function differingElsewhere(a: Float32Array, b: Float32Array, mask: Float32Array): number {
  let pixels = 0;
  for (let p = 0; 4 * p + 3 < Math.min(a.length, b.length); p += 1) {
    if (isTerrain(mask, p)) {
      continue;
    }
    for (let c = 0; c < 4; c += 1) {
      if (!Object.is(a[4 * p + c], b[4 * p + c])) {
        pixels += 1;
        break;
      }
    }
  }
  return pixels;
}

/** A frame through the photorealistic renderer (plan R14, R14.T3.d), its scene read back. */
interface SceneFrame {
  readonly colour: Float32Array;
  readonly depth: Float32Array;
  /** Whether its terrain drew a late raster. */
  readonly late: boolean;
  /** Whether its terrain gave the renderer its frame by the visibility buffer (R14.T2.c–d). */
  readonly byIds: boolean;
}

/** What a frame through the renderer is drawn with: its renderer and canvas, a pass and its view. */
interface SceneOf {
  readonly engine: RenderEngine;
  readonly photoreal: PhotorealRenderer;
  readonly canvas: RenderView;
  readonly pass: TerrainPass;
  readonly mask: CoverageMask;
  readonly view: Pose;
}

/**
 * One frame of `of`'s view through its renderer at `geometry`, as `VIEW` draws it, with no
 * symbology, held back where `present` is `false` (a cut), at `nowMs` (now by default): its scene's
 * colour and depth.
 */
async function sceneFrame(
  of: SceneOf,
  geometry: GeometrySettings,
  present: boolean,
  nowMs = performance.now(),
): Promise<SceneFrame> {
  const { engine, photoreal, canvas, pass, mask, view } = of;
  const frame = steppedFrame(pass, mask, view, nowMs);
  let late = false;
  let byIds = false;
  const terrain: FrameTerrain = {
    surveyCoverage: (body) => frame.terrain.surveyCoverage(body),
    surveyedWhole: (body) => frame.terrain.surveyedWhole(body),
    draws: (...args) => frame.terrain.draws(...args),
    symbologyDepth: () => frame.terrain.symbologyDepth(),
    sceneDepth: () => frame.terrain.sceneDepth(),
    visibility: () => {
      const visibility = frame.terrain.visibility();
      byIds = visibility !== null;
      return visibility;
    },
    opaqueDraws: () => frame.terrain.opaqueDraws(),
    lateDraws: () => {
      const draws = frame.terrain.lateDraws();
      late = draws.length > 0;
      return draws;
    },
  };
  photoreal.render(canvas, {
    camera: view.camera,
    viewport: VIEWPORT,
    presentedPx: VIEWPORT,
    role: "eye",
    setting: "low",
    geometry,
    exposureScale: EXPOSURE,
    sky: [],
    starSprites: [],
    hostDraws: new Map(),
    glareSources: [],
    lights: [{ disc: sunLikeHostDisc(), centreM: add(frame.body.centreM, scale(view.sun, AU_M)) }],
    bodies: [frame.body],
    depthWriters: [],
    previousRegimes: new Map([[frame.body.id, "terrain"]]),
    terrain,
    overlay: null,
    meter: null,
    present,
  });
  const colours = photoreal.frameColours;
  const depth = colours?.scene.depth ?? null;
  if (colours === null || depth === null) {
    throw new Error("the renderer drew no scene");
  }
  const [colour, depthBytes] = await Promise.all([
    engine.readTexture(colours.scene.colour),
    engine.readTexture(depth),
  ]);
  return { colour: halfTexels(colour), depth: new Float32Array(depthBytes), late, byIds };
}

/**
 * One frame of `of`'s view through its renderer at the low setting's geometry with `hiddenMarks`
 * over it (`GeometrySettings.hiddenMarks`), its symbology `marks` over the image, the body's mask
 * taken as holding every cell: the canvas's fingerprint and its marks' magenta pixels, whether the
 * body was handed over, and whether the overlay said a draw of it tests depth, where the pass draws
 * the terrain's.
 */
async function hiddenMarksFrame(
  of: SceneOf,
  wireframe: WireframeRenderer,
  marks: WireframeDrawList,
  hiddenMarks: GeometrySettings["hiddenMarks"],
): Promise<{
  readonly handedOver: boolean;
  readonly depthTested: boolean;
  readonly marked: number;
  readonly digest: string;
}> {
  const { photoreal, canvas, pass, mask, view } = of;
  const frame = steppedFrame(pass, mask, view, performance.now());
  const coverage = frame.body.surveyCoverage;
  if (coverage === undefined) {
    throw new Error("the view's body was given no coverage mask");
  }
  const camera = {
    pose: {
      frame: { kind: "body" as const, body: frame.body.id },
      positionM: view.cameraM,
      orientation: view.camera.orientation,
    },
    fovXRad: view.camera.fovXRad,
  };
  let depthTested = true;
  const overlay: PhotorealOverlay = (surveyed, hiders) => {
    const submission = overlaySubmission(
      wireframe,
      marks,
      TOKENS,
      camera,
      VIEWPORT,
      surveyed,
      true,
      hiders,
    );
    depthTested = submission.depthTested;
    return submission;
  };
  const plan = photoreal.render(canvas, {
    camera: view.camera,
    viewport: VIEWPORT,
    presentedPx: VIEWPORT,
    role: "eye",
    setting: "low",
    geometry: { ...SETTINGS.low.geometry, hiddenMarks },
    exposureScale: EXPOSURE,
    sky: [],
    starSprites: [],
    hostDraws: new Map(),
    glareSources: [],
    lights: [{ disc: sunLikeHostDisc(), centreM: add(frame.body.centreM, scale(view.sun, AU_M)) }],
    bodies: [{ ...frame.body, surveyCoverage: { ...coverage, whole: true } }],
    depthWriters: [],
    previousRegimes: new Map([[frame.body.id, "terrain"]]),
    terrain: frame.terrain,
    overlay,
    meter: null,
  });
  // Read in the task that drew it (`checkPhotorealFrame`'s note).
  const read = await canvas.readBack();
  return {
    handedOver: plan?.regimes.get(frame.body.id) === "terrain",
    depthTested,
    marked: markedRows(read).reduce((sum, count) => sum + count, 0),
    digest: bytesDigest(read),
  };
}

/** A frame and its pass's counters: the last of nine drawn alike. */
interface CountedFrame {
  readonly frame: SceneFrame;
  readonly stats: ReadonlyArray<ClusterPassStats> | null;
}

/**
 * A view's frames in one raster and with the two-pass occlusion (plan R14, R14.T3.d), where it drops
 * the visibility and where it keeps it, and whether they were asked by the visibility buffer
 * (R14.T2.d), which every frame then must be drawn by.
 */
interface OcclusionRun {
  readonly one: CountedFrame;
  readonly cut: CountedFrame;
  readonly kept: CountedFrame;
  readonly byIds: boolean;
}

/**
 * Draws `of`'s view at `geometry`, at `nowMs` (now by default), until its frame is by the
 * visibility buffer, its forms compiling meanwhile (plan R14, R14.T2.c), or
 * {@link ID_FORM_TIMEOUT_MS} passes: its last frame, which says whether it is.
 */
async function untilByIds(
  of: SceneOf,
  geometry: GeometrySettings,
  nowMs?: number,
): Promise<SceneFrame> {
  const started = performance.now();
  let frame = await sceneFrame(of, geometry, true, nowMs);
  while (!frame.byIds && performance.now() - started < ID_FORM_TIMEOUT_MS) {
    // Its forms compile meanwhile, the frames drawn forward until they are made.
    // oxlint-disable-next-line no-await-in-loop
    await pause(50);
    // Each frame is drawn after the pause that lets the forms compile.
    // oxlint-disable-next-line no-await-in-loop
    frame = await sceneFrame(of, geometry, true, nowMs);
  }
  return frame;
}

/**
 * `of`'s view through the renderer in one raster and with the two-pass occlusion (plan R14,
 * R14.T3.d), from the same selection and residents, at `geometry` but its `occlusion`, drawn
 * forward: with it, at frames that each drop the view's visibility (held back, a cut) and at
 * frames that keep it; each the last of nine, the counters on, so that its counts are its own. By
 * the visibility buffer, {@link occlusionByIdsRun}.
 */
async function occlusionRun(of: SceneOf, geometry: GeometrySettings): Promise<OcclusionRun> {
  const { pass } = of;
  const counted = async (at: GeometrySettings, present: boolean): Promise<CountedFrame> => {
    let frame = await sceneFrame(of, at, present);
    for (let round = 0; round < 8; round += 1) {
      // Each frame reads the counters that some frames before it answered: the last of nine.
      // oxlint-disable-next-line no-await-in-loop
      frame = await sceneFrame(of, at, present);
    }
    return { frame, stats: pass.clusterStats(VIEW) };
  };
  const oneRaster: GeometrySettings = { ...geometry, shading: "forward", occlusion: "off" };
  const occluded: GeometrySettings = { ...geometry, shading: "forward", occlusion: "hzb" };
  pass.measureClusters(true);
  try {
    pass.setGeometry(oneRaster);
    const one = await counted(oneRaster, true);
    pass.setGeometry(occluded);
    const cut = await counted(occluded, false);
    const kept = await counted(occluded, true);
    return { one, cut, kept, byIds: false };
  } finally {
    pass.setGeometry(geometry);
    pass.measureClusters(false);
  }
}

/**
 * `of`'s view through the renderer drawn forward and by the visibility buffer (plan R14, R14.T2.c
 * to T2.e), from the same selection and residents, at `geometry` but its `shading`: the forward
 * frame, and the first frame by IDs once its forms are made, or `null` where they were not in time.
 * Every frame is drawn at the one time, so that the camera's strides' hold fades (R14.T3.c), which
 * follow the frame's time, stand alike in both.
 */
async function visibilityRun(
  of: SceneOf,
  geometry: GeometrySettings,
): Promise<{ readonly forward: SceneFrame; readonly byIds: SceneFrame | null }> {
  const { pass } = of;
  const forwardGeometry: GeometrySettings = { ...geometry, shading: "forward" };
  const visibleGeometry: GeometrySettings = { ...geometry, shading: "visibility" };
  try {
    const at = performance.now();
    pass.setGeometry(forwardGeometry);
    const forward = await sceneFrame(of, forwardGeometry, true, at);
    pass.setGeometry(visibleGeometry);
    const frame = await untilByIds(of, visibleGeometry, at);
    return { forward, byIds: frame.byIds ? frame : null };
  } finally {
    pass.setGeometry(geometry);
  }
}

/**
 * How {@link occlusionRun}'s frames with the occlusion compare with its one raster's (plan R14,
 * R14.T3.d): whether each one's colour differs at no pixel (no tie pixel) and its depth is the same
 * bytes, the held-back frames drawing a late raster, and, where the run shades by the visibility
 * buffer, every frame by it (R14.T2.d); the clusters the pyramid refused at the frames that keep
 * the visibility; and the lit pass's clusters by pass.
 */
function occlusionSummary(run: OcclusionRun): {
  readonly same: boolean;
  readonly refused: number | null;
  readonly text: string;
} {
  const { one, cut, kept, byIds } = run;
  const oneLit = litOf(one.stats, CLUSTER_LIT_PASS);
  const passes = (
    counted: CountedFrame,
  ): readonly [number | null, number | null, number | null] => {
    const early = litOf(counted.stats, CLUSTER_LIT_PASS);
    const late = litOf(counted.stats, CLUSTER_LIT_LATE_PASS);
    return [
      early,
      late,
      oneLit === null || early === null || late === null ? null : oneLit - early - late,
    ];
  };
  const compared = [cut, kept].map(({ frame }) => ({
    ties: differingTexels(one.frame.colour, frame.colour),
    depth: bytesDigest(frame.depth) === bytesDigest(one.frame.depth),
    late: frame.late,
  }));
  const [cutEarly, cutLate, cutRefused] = passes(cut);
  const [keptEarly, keptLate, refused] = passes(kept);
  const framesByIds = [one, cut, kept].map(({ frame }) => frame.byIds);
  const same =
    compared.every(({ ties, depth }) => ties.pixels === 0 && depth) &&
    compared[0]?.late === true &&
    framesByIds.every((each) => each === byIds);
  const text = `${byIds ? `by IDs: ${framesByIds.map(String).join(", ")} in one raster, dropped and kept; ` : ""}the lit pass's clusters ${String(oneLit)} in one raster; with the occlusion, the visibility dropped: ${String(cutEarly)} early, ${String(cutLate)} late, ${String(cutRefused)} refused; kept: ${String(keptEarly)} early, ${String(keptLate)} late, ${String(refused)} refused; ${compared
    .map(
      ({ ties, depth, late }, n) =>
        `${n === 0 ? "dropped" : "kept"}: a late raster ${String(late)}, tie pixels ${String(ties.pixels)}, the largest difference ${ties.largest.toExponential(3)}, the depth the same bytes ${String(depth)}`,
    )
    .join(
      "; ",
    )}; digests ${bytesDigest(one.frame.colour)} in one raster, ${bytesDigest(cut.frame.colour)} and ${bytesDigest(kept.frame.colour)} with the occlusion`;
  return { same, refused, text };
}

/** The patch of `level` whose square holds the body-fixed point `p` on or near the datum, p = M·d. */
function patchHolding(p: Vec3, level: number): PatchKey {
  const { face, u, v } = xyzToFaceUv([
    p.x / MOON_LIKE.equatorialRadiusM,
    p.y / MOON_LIKE.equatorialRadiusM,
    p.z / MOON_LIKE.polarRadiusM,
  ]);
  const n = 2 ** level;
  const index = (w: number): number => Math.min(n - 1, Math.max(0, Math.floor(uvToSt(w) * n)));
  return { face, level, i: index(u), j: index(v) };
}

/** The most a stand-in's chords may sag below the datum where a check reads it, m. */
const STAND_IN_SAG_M = 1;

/** The most a patch of `level`'s chords sag below the datum, m: its widest quad's s² ÷ 8R. */
function chordSagM(level: number): number {
  const { maxM } = vertexSpacing(MOON_LIKE.equatorialRadiusM, level);
  return (maxM * maxM) / (8 * MOON_LIKE.polarRadiusM);
}

/**
 * Streams `pass`, with `grounded`'s contacts, until its view's frame gives the mask and draws its
 * terrain whole, or time runs out: every patch its own bake; or, given the body-fixed points a check reads (`near`), every
 * patch drawn and none standing in whose square holds one of them and whose chords sag more than
 * {@link STAND_IN_SAG_M} below the datum (154 m at level 0, 0.6 m at level 4); and, either way, no
 * draft waiting for its refined normals (R10.T6.a), so that the frames a check compares shade alike.
 * The grazing views'
 * ground out to the horizon goes on standing in over the survey's margin, which the checks never
 * read, and their fine patches at the points stream for longer than the part allows.
 *
 * Each step waits for every bake `pool` was asked for to land, and the frame is the first that a
 * step leaves as it was, its bands resting (`lockstep.ts`), so that it is the same whatever the
 * workers' pace; and the pass's lanes are held from then until its next settle, so that the frames
 * a check draws after it draw what it settled on.
 */
async function settled(
  pass: TerrainPass,
  pool: HeightWorkerPool,
  mask: CoverageMask,
  pose: Pose,
  near: ReadonlyArray<Vec3> | null = null,
  grounded: ReadonlyArray<GroundContact> = [],
  timeoutMs = STREAM_TIMEOUT_MS,
): Promise<{ readonly done: boolean; readonly frame: LiveFrame; readonly state: string }> {
  let state = "";
  const step = (): LockstepStep<LiveFrame> => {
    const frame = liveFrame(pass, mask, pose, performance.now(), grounded);
    const drawSet = pass.lastStep?.drawSet;
    const role = frame.plan.meshes[0]?.role;
    const standsInNear = (): boolean =>
      (drawSet?.patches ?? []).some(
        ({ patch, standIn }) =>
          standIn &&
          chordSagM(patch.key.level) > STAND_IN_SAG_M &&
          (near ?? []).some((p) => sameKey(patchHolding(p, patch.key.level), patch.key)),
      );
    const done =
      role?.kind === "handed-over" &&
      role.coverage !== null &&
      frame.terrainDraws.length >= 1 &&
      drawSet !== undefined &&
      drawSet.missing === 0 &&
      pass.refining === 0 &&
      (near === null ? drawSet.standingIn === 0 : !standsInNear());
    state = `role ${String(role?.kind)}, ${String(frame.terrainDraws.length)} terrain draws, ${String(drawSet?.missing)} missing, ${String(drawSet?.standingIn)} standing in, ${String(pass.refining)} refining${near === null ? "" : `, near ${String(standsInNear())}`}`;
    return { done, frame, drawSet, resting: pass.bandsAtTarget(VIEW) };
  };
  const streamed = (): boolean =>
    pool.queuedCount === 0 &&
    pool.inFlightCount === 0 &&
    pool.waitingCount === 0 &&
    pass.refining === 0;
  const hold = laneHolds.get(pass);
  hold?.release();
  const { done, frame } = await settleInLockstep(step, streamed, timeoutMs);
  hold?.hold();
  return { done, frame, state };
}

/** Whether two frames show the same marks, mark by mark. */
function sameShown(a: ReadonlyArray<boolean>, b: ReadonlyArray<boolean>): boolean {
  return a.length === b.length && a.every((shown, n) => shown === b[n]);
}

/** The midpoint of a mark's two ends. */
function midpoint(pair: readonly [Vec3, Vec3]): Vec3 {
  return scale(add(pair[0], pair[1]), 0.5);
}

/** The number of `texels`' pixels drawn by a body. */
function bodyPixels(texels: Float32Array, pixels: number): number {
  let count = 0;
  for (let p = 0; p < pixels; p += 1) {
    count += bodyAt(texels, p) ? 1 : 0;
  }
  return count;
}

/** A view-space mark from `a` to `b`, m from the camera, in the check's colour. */
function markBatch(id: string, a: Vec3, b: Vec3): LineBatch {
  return {
    id,
    space: "view",
    originF32: new Float32Array(3),
    segments: Float32Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
    token: "text",
    colour: MARK,
    widthPx: 2,
    casingWidthPx: 2,
    casingColour: "#000000",
    dash: null,
  };
}

/**
 * Whether the canvas read-back's pixel at byte `n` is the marks' magenta: red and blue near full
 * and green near none, in either channel order and either encoding the canvas has.
 */
function isMarked(read: Float32Array | Uint8Array, n: number): boolean {
  const full = read instanceof Uint8Array ? 255 : 1;
  const [r = 0, g = full, b = 0] = [read[n], read[n + 1], read[n + 2]];
  return r > 0.8 * full && g < 0.3 * full && b > 0.8 * full;
}

/** Whether any pixel within one of `at` on the canvas read-back is the marks' magenta. */
function markedNear(
  read: Float32Array | Uint8Array,
  at: { readonly xPx: number; readonly yPx: number },
): boolean {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      const x = Math.floor(at.xPx) + dx;
      const y = Math.floor(at.yPx) + dy;
      if (x < 0 || y < 0 || x >= VIEWPORT.widthPx || y >= VIEWPORT.heightPx) {
        continue;
      }
      if (isMarked(read, 4 * (y * VIEWPORT.widthPx + x))) {
        return true;
      }
    }
  }
  return false;
}

/** How many pixels of each row of the canvas read-back, top first, are the marks' magenta. */
function markedRows(read: Float32Array | Uint8Array): number[] {
  return Array.from({ length: VIEWPORT.heightPx }, (_, y) => {
    let count = 0;
    for (let x = 0; x < VIEWPORT.widthPx; x += 1) {
      count += isMarked(read, 4 * (y * VIEWPORT.widthPx + x)) ? 1 : 0;
    }
    return count;
  });
}

/** The row the grazing checks read, just above the view's centre, where each pose's datum point is. */
const GRAZE_ROW = 23;

/**
 * Where the ray of `view` through pixel (`xPx`, `yPx`) meets the datum, from the camera, m: on the
 * sphere of the datum's radius at {@link OVER}'s centre, within metres of the spheroid near it; or
 * on the sphere of `radiusM`.
 */
function datumOnRay(
  view: Pose,
  xPx: number,
  yPx: number,
  radiusM = norm(datumAt(OVER, 32, 32).p),
): Vec3 {
  const s = 1 / Math.tan(view.camera.fovXRad / 2);
  const aspect = VIEWPORT.widthPx / VIEWPORT.heightPx;
  const ray = normalise(
    rotate(
      view.camera.orientation,
      vec3(
        ((2 * xPx) / VIEWPORT.widthPx - 1) / s,
        (1 - (2 * yPx) / VIEWPORT.heightPx) / (s * aspect),
        -1,
      ),
    ),
  );
  // |c + t r| = R for the camera c from the centre: the nearer root.
  const b = dot(view.cameraM, ray);
  const c = dot(view.cameraM, view.cameraM) - radiusM * radiusM;
  return scale(ray, -b - Math.sqrt(b * b - c));
}

/**
 * A grazing view of the datum at {@link OVER}'s centre (R10.T16.c's grazing fix): the camera
 * `heightM` over the datum, towards −j along the survey's rows, whose ray to the point meets the
 * datum there `elevationRad` below its horizontal, the body's curvature included, looking along it
 * with the datum's normal there up, its field `fovXRad` across; or at vertex (`x`, `y`) of OVER.
 */
function grazingPose(elevationRad: number, heightM: number, fovXRad: number, x = 32, y = 32): Pose {
  const { p, nu } = datumAt(OVER, x, y);
  const alongJ = sub(datumAt(OVER, 32, 64).p, datumAt(OVER, 32, 0).p);
  const j = normalise(sub(alongJ, scale(nu, dot(alongJ, nu))));
  const radiusM = norm(p);
  const sin = Math.sin(elevationRad);
  // The distance along the ray at which it stands `heightM` over a sphere of the point's radius.
  const rangeM =
    -radiusM * sin +
    Math.sqrt(radiusM * radiusM * sin * sin + heightM * heightM + 2 * radiusM * heightM);
  const fromPoint = add(scale(j, -Math.cos(elevationRad)), scale(nu, sin));
  return {
    cameraM: add(p, scale(fromPoint, rangeM)),
    camera: { orientation: lookAlong(scale(fromPoint, -1), nu), fovXRad },
    sun: poseOver().sun,
  };
}

/**
 * A view of the body-fixed point `target`, whose datum's normal is `nu`, from `rangeM` away along a
 * ray `elevationRad` below its horizontal towards −j of {@link OVER} (as {@link grazingPose} looks),
 * its field `fovXRad` across.
 */
function poseLookingAt(
  target: Vec3,
  nu: Vec3,
  elevationRad: number,
  rangeM: number,
  fovXRad: number,
): Pose {
  const alongJ = sub(datumAt(OVER, 32, 64).p, datumAt(OVER, 32, 0).p);
  const j = normalise(sub(alongJ, scale(nu, dot(alongJ, nu))));
  const fromPoint = add(scale(j, -Math.cos(elevationRad)), scale(nu, Math.sin(elevationRad)));
  return {
    cameraM: add(target, scale(fromPoint, rangeM)),
    camera: { orientation: lookAlong(scale(fromPoint, -1), nu), fovXRad },
    sun: poseOver().sun,
  };
}

/**
 * The frame checks' world (the module's remarks), the field's blocks taken by its workers, and what
 * draws over it; each part that checks the frame makes its own.
 */
interface FrameWorld {
  readonly pool: HeightWorkerPool;
  readonly mask: CoverageMask;
  /**
   * A lit pass on the low setting through lanes of the pool, each bake laid by `lay` where one is
   * given, its changes cut at their first draw; with `clusterCullKernel`, that kernel for its cull.
   */
  readonly makePass: (
    lay: ((bake: BakedPatch) => BakedPatch) | null,
    clusterCullKernel?: KernelPair,
  ) => Promise<TerrainPass>;
  readonly renderer: LitBodyRenderer;
  readonly photoreal: PhotorealRenderer;
  readonly wireframe: WireframeRenderer;
  readonly canvas: RenderView;
  /** Releases the world: its canvas, renderers, passes, workers and mask. */
  readonly dispose: () => void;
}

/**
 * The frame checks' world for a part, labelled `label`, once its workers hold the field's blocks.
 *
 * @throws Error when the workers do not take the blocks in {@link FIELD_TIMEOUT_MS}, the world
 * released.
 */
async function openFrameWorld(engine: RenderEngine, label: string): Promise<FrameWorld> {
  const field = moonLikeFixture("first");
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const mask = new CoverageMask(engine, `${label}: coverage mask`);
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
    mask.survey(change);
  });
  const passes: TerrainPass[] = [];
  const makePass = async (
    lay: ((bake: BakedPatch) => BakedPatch) | null,
    clusterCullKernel?: KernelPair,
  ): Promise<TerrainPass> => {
    const hold = new LaneHold();
    const pass = new TerrainPass({
      engine,
      setting: "low",
      terrain: { ...TERRAIN_SETTINGS.low, cacheBytes: CACHE_BYTES },
      geometry: smokeGeometry("low"),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) =>
        hold.wrap(lay === null ? pool.lane(bake) : onTheDatumLane(pool.lane(bake), lay)),
      survey,
      ...(clusterCullKernel === undefined ? {} : { clusterCullKernel }),
    });
    // The harness compares frames drawn at different times, byte for byte: the time morph's
    // changes cut at their first draw (R10.T16.i), as under reduced motion.
    pass.setReducedMotion(true);
    laneHolds.set(pass, hold);
    passes.push(pass);
    await pass.ready();
    return pass;
  };
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  const photoreal = new PhotorealRenderer(engine, label);
  const wireframe = new WireframeRenderer(engine);
  const canvas = engine.createView(addCanvas(), label);
  canvas.resize(VIEWPORT);
  const dispose = (): void => {
    canvas.dispose();
    wireframe.dispose();
    photoreal.dispose();
    renderer.dispose();
    for (const pass of passes) {
      pass.dispose();
    }
    offChange();
    pool.terminate();
    mask.release();
  };
  try {
    field.blocks.forEach((block, n) => {
      if (n === 0) {
        pool.fieldInit(field.body, block);
      } else {
        pool.fieldChunk(field.body, block);
      }
    });
    const held = await until(
      () => pool.fieldBlocks(field.body)?.reported === field.blocks.length,
      FIELD_TIMEOUT_MS,
    );
    if (!held) {
      throw new Error("the workers did not take the fixture's blocks in time");
    }
  } catch (error: unknown) {
    dispose();
    throw error;
  }
  return { pool, mask, makePass, renderer, photoreal, wireframe, canvas, dispose };
}

/**
 * R10.T16.c's frame, its first part (part 15): see the module's remarks; the frame with relief, the
 * R14 levers' frames against it and, under `--fixture=broken-wgsl`, R14.T1.f's fallback. With
 * `captures`, R14.T1.a's relief frame by the way back and on the cluster path, at one exposure, and
 * its terrain's mask, and R14.T2.a's, T1.g's, T3.c's and T3.d's frames, for a person to look at and
 * for `scripts/compareCaptures.mjs`.
 */
export async function checkTerrainFrame(
  engine: RenderEngine,
  checks: Checks,
  captures = false,
  fixture: SmokeFixture = "none",
): Promise<CapturedImage[]> {
  const images: CapturedImage[] = [];
  const world = await openFrameWorld(engine, "terrain frame smoke");
  try {
    const { pool, mask, makePass, renderer } = world;
    const pose = poseOver();
    const pixels = VIEWPORT.widthPx * VIEWPORT.heightPx;
    const bodies = PHOTOREAL_PASS_LABELS.bodies;

    // With relief: the reference surface, then the terrain over it, as the bodies pass draws them.
    const relief = await makePass(null);
    const withRelief = await settled(relief, pool, mask, pose);
    const both = await drawn(engine, pose, [
      {
        label: bodies,
        draws: [...renderer.meshDraws(withRelief.frame.plan), ...withRelief.frame.terrainDraws],
      },
    ]);
    const covered = bodyPixels(both, pixels);
    const finite = both.every(Number.isFinite);
    checks.check(
      "R10.T16.c a photorealistic frame with the body handed over draws its terrain over the reference surface, finite, every pixel drawn",
      withRelief.done && finite && covered === pixels,
      `settled ${String(withRelief.done)}; finite ${String(finite)}, ${String(pixels - covered)} pixels undrawn of ${String(pixels)}; digest ${bytesDigest(both)}`,
    );

    // The same frame by the way back (`GEOMETRY_BEFORE_R14`), from the same selection and residents,
    // as the pass drew it before plan R14, and on its path again after it: byte for byte (R14.T1.a).
    const patches = drawnPatches.get(relief) ?? { interior: 0, edge: 0 };
    const reliefFrame = async (): Promise<Float32Array> => {
      const frame = liveFrame(relief, mask, pose, performance.now());
      return drawn(engine, pose, [
        { label: bodies, draws: [...renderer.meshDraws(frame.plan), ...frame.terrainDraws] },
      ]);
    };
    // At stride 1 (R14.T3.c's strides the setting may take draw coarser ground by design).
    relief.setGeometry(LOW_AT_STRIDE_1);
    const clusterPath = await reliefFrame();
    relief.setGeometry(GEOMETRY_BEFORE_R14);
    const unlevered = await reliefFrame();
    relief.setGeometry(LOW_AT_STRIDE_1);
    const levered = await reliefFrame();
    const digests = [clusterPath, unlevered, levered].map((texels) => bytesDigest(texels));
    if (captures) {
      // The terrain alone for its mask, and the exposure fixed by the way back's brightest terrain.
      const alone = await drawn(engine, pose, [
        {
          label: bodies,
          draws: liveFrame(relief, mask, pose, performance.now()).terrainDraws,
        },
      ]);
      const exposure = captureScale(unlevered, alone);
      images.push(
        captureOf("r14-t1a-frame-way-back", unlevered, VIEWPORT, exposure),
        captureOf("r14-t1a-frame-cluster-path", levered, VIEWPORT, exposure),
        maskOf("r14-t1a-terrain-mask", alone, VIEWPORT),
      );
    }
    const litTriangles =
      (patches.interior * LIT_INTERIOR_INDICES + patches.edge * LIT_PATCH_INDICES) / 3;
    const unleveredTriangles = ((patches.interior + patches.edge) * LIT_PATCH_INDICES) / 3;
    checks.check(
      "R14.T1.a the interior patches' draw, without fins, skirt heads or discard, draws the frame the lit mesh draws, byte for byte",
      withRelief.done && patches.interior > 0 && new Set(digests).size === 1,
      `${String(patches.interior)} interior and ${String(patches.edge)} edge patches: ${String(litTriangles)} lit triangles, ${(litTriangles / unleveredTriangles).toFixed(4)} of the lit mesh's ${String(unleveredTriangles)}; digests ${digests[0] ?? ""} on the cluster path at stride 1, ${digests[1] ?? ""} by the way back, ${digests[2] ?? ""} on the path again`,
    );

    // R14.T2.a: the lit pass's interior patches through the cull's ordered camera pass, the
    // body's horizon and the stable compaction, against T1.a's interior mesh, from the same
    // selection and residents, in one run; its counters on, so that its triangles are counted.
    relief.measureClusters(true);
    relief.setGeometry({ ...LOW_AT_STRIDE_1, litClusters: false });
    const byMesh = await reliefFrame();
    // The edge patches by their lit mesh, as T2.a drew them (R14.T1.g is checked apart below).
    relief.setGeometry({ ...LOW_AT_STRIDE_1, finClusters: false });
    const byClusters = await reliefFrame();
    let litClusterTriangles: number | null = null;
    for (let round = 0; round < 8 && litClusterTriangles === null; round += 1) {
      // Each frame samples the counters the last one's read answers into: one after the other.
      // oxlint-disable-next-line no-await-in-loop
      await reliefFrame();
      litClusterTriangles = relief.counts(VIEW)?.litClusterTriangles ?? null;
    }
    relief.measureClusters(false);
    const ties = differingTexels(byMesh, byClusters);
    if (captures) {
      const exposure = captureScale(byMesh, byMesh);
      images.push(
        captureOf("r14-t2a-frame-interior-mesh", byMesh, VIEWPORT, exposure),
        captureOf("r14-t2a-frame-lit-clusters", byClusters, VIEWPORT, exposure),
      );
    }
    checks.check(
      "R14.T2.a the lit pass's interior patches drawn through the cull and the stable compaction draw T1.a's frame, byte for byte, with fewer lit triangles",
      withRelief.done &&
        ties.pixels === 0 &&
        litClusterTriangles !== null &&
        litClusterTriangles < litTriangles,
      `${String(patches.interior)} interior and ${String(patches.edge)} edge patches: lit triangles ${String(litClusterTriangles)} by clusters, ${litClusterTriangles === null ? "—" : (litClusterTriangles / litTriangles).toFixed(4)} of T1.a's ${String(litTriangles)}; digests ${bytesDigest(byMesh)} by the interior mesh, ${bytesDigest(byClusters)} by clusters; tie pixels ${String(ties.pixels)}, the largest difference ${ties.largest.toExponential(3)}`,
    );

    // R14.T1.g: the edge patches through the cull and the stable compaction beside the interior
    // patches, their fins and skirt heads as `terrain-fin` clusters and every cluster the survey's
    // edge comes near by the fin forms, against their lit mesh's draw, from the same selection and
    // residents, in one run; the counters on, so that both frames' lit triangles are counted.
    const countedFrame = async (
      geometry: GeometrySettings,
    ): Promise<{
      readonly texels: Float32Array;
      readonly counts: TerrainGeometryCounts | null;
      readonly stats: ReadonlyArray<ClusterPassStats> | null;
    }> => {
      relief.setGeometry(geometry);
      const texels = await reliefFrame();
      for (let round = 0; round < 8; round += 1) {
        // Each frame samples the counters some frames' reads answer into: the last of eight.
        // oxlint-disable-next-line no-await-in-loop
        await reliefFrame();
      }
      return { texels, counts: relief.counts(VIEW), stats: relief.clusterStats(VIEW) };
    };
    relief.measureClusters(true);
    const byLitMesh = await countedFrame({ ...LOW_AT_STRIDE_1, finClusters: false });
    const byFins = await countedFrame(LOW_AT_STRIDE_1);
    relief.measureClusters(false);
    const finTies = differingTexels(byLitMesh.texels, byFins.texels);
    const finPatches = byFins.counts?.patches ?? NO_DRAWN_PATCHES;
    const meshPatches = byLitMesh.counts?.patches ?? NO_DRAWN_PATCHES;
    const beforeTriangles = byLitMesh.counts?.litClusterTriangles ?? null;
    const afterTriangles = byFins.counts?.litClusterTriangles ?? null;
    // The edge patches' own: the frame's less the interior patches' clusters, the same in both.
    const edgeBefore = (meshPatches.edge * LIT_PATCH_INDICES) / 3;
    const edgeAfter =
      beforeTriangles === null || afterTriangles === null
        ? null
        : afterTriangles - (beforeTriangles - edgeBefore);
    if (captures) {
      const exposure = captureScale(byLitMesh.texels, byLitMesh.texels);
      images.push(
        captureOf("r14-t1g-frame-lit-mesh", byLitMesh.texels, VIEWPORT, exposure),
        captureOf("r14-t1g-frame-fin-clusters", byFins.texels, VIEWPORT, exposure),
      );
    }
    checks.check(
      "R14.T1.g the edge patches drawn through the cull, their fins and skirt heads as clusters and the survey's edge by the fin forms, draw the lit mesh's frame, byte for byte, with fewer lit triangles",
      withRelief.done &&
        finPatches.fins > 0 &&
        meshPatches.fins === 0 &&
        finTies.pixels === 0 &&
        edgeAfter !== null &&
        edgeAfter < edgeBefore,
      `${String(finPatches.interior)} interior and ${String(finPatches.edge)} edge patches, ${String(finPatches.fins)} of them on the cluster path and ${String(finPatches.edgeStandIns)} edge bakes' stand-ins there (R14.T3.c's edge stand-ins); lit triangles ${String(beforeTriangles)} with the edge patches by the lit mesh, ${String(afterTriangles)} by clusters; the edge patches' ${String(edgeBefore)} by the lit mesh, ${String(edgeAfter)} by clusters, ${edgeAfter === null ? "—" : (edgeAfter / edgeBefore).toFixed(4)} of them; digests ${bytesDigest(byLitMesh.texels)} by the lit mesh, ${bytesDigest(byFins.texels)} by clusters; tie pixels ${String(finTies.pixels)}, the largest difference ${finTies.largest.toExponential(3)}`,
    );

    // R14.T3.c: the lit pass's camera strides, every cluster at the coarsest stride its level's
    // stated error and measured e_s allow at the view's τ′, each vertex they drop morphed onto the
    // coarser mesh, against stride 1 (T1.g's frame by clusters, just drawn), from the same
    // selection and residents, in one run; the counters on, so that its lit triangles are counted.
    // The frames differ where the strides draw coarser ground; the terrain alone, drawn both ways,
    // shows no crack.
    const STRIDED: GeometrySettings = { ...LOW_AT_STRIDE_1, strides: "measured" };
    const atStride1 = byFins;
    relief.measureClusters(true);
    const strided = await countedFrame(STRIDED);
    relief.measureClusters(false);
    const terrainAloneBy = async (geometry: GeometrySettings): Promise<Float32Array> => {
      relief.setGeometry(geometry);
      return drawn(engine, pose, [
        {
          label: bodies,
          draws: liveFrame(relief, mask, pose, performance.now()).terrainDraws,
        },
      ]);
    };
    const aloneAt1 = await terrainAloneBy(LOW_AT_STRIDE_1);
    const aloneStrided = await terrainAloneBy(STRIDED);
    relief.setGeometry(LOW_AT_STRIDE_1);
    const cracks = cracksOf(aloneAt1, aloneStrided);
    const strideChanges = differingTexels(atStride1.texels, strided.texels);
    const strideStops = stopsApart(atStride1.texels, strided.texels, aloneAt1);
    const trianglesAt1 = atStride1.counts?.litClusterTriangles ?? null;
    const trianglesStrided = strided.counts?.litClusterTriangles ?? null;
    if (captures) {
      const exposure = captureScale(atStride1.texels, aloneAt1);
      images.push(
        captureOf("r14-t3c-frame-stride-1", atStride1.texels, VIEWPORT, exposure),
        captureOf("r14-t3c-frame-strides", strided.texels, VIEWPORT, exposure),
        maskOf("r14-t3c-terrain-mask", aloneAt1, VIEWPORT),
      );
    }
    checks.check(
      "R14.T3.c the lit pass's camera strides draw the frame with fewer lit triangles and no crack, their changed pixels listed",
      withRelief.done &&
        cracks === 0 &&
        trianglesAt1 !== null &&
        trianglesStrided !== null &&
        trianglesStrided < trianglesAt1,
      `lit triangles ${String(trianglesAt1)} at stride 1, ${String(trianglesStrided)} with strides, ${trianglesAt1 === null || trianglesStrided === null ? "—" : (trianglesStrided / trianglesAt1).toFixed(4)} of them; ${String(strideChanges.pixels)} pixels changed of ${String(pixels)}, the largest difference ${strideChanges.largest.toExponential(3)}; of ${String(strideStops.terrain)} terrain pixels ${String(strideStops.differing)} differ, ${String(strideStops.within)} within 1/3 stop, the largest ${strideStops.largestStops.toFixed(3)} stops; cracks ${String(cracks)}; digests ${bytesDigest(atStride1.texels)} at stride 1, ${bytesDigest(strided.texels)} with strides`,
    );

    // R14.T3.d: the two-pass occlusion, the lit pass's clusters visible last frame drawn first, the
    // depth pyramid built from that raster, and the rest the pyramid does not refuse drawn over it,
    // against the one raster (T1.g's frame by clusters), from the same selection and residents, in
    // one run: from a frame whose visibility is dropped, whose first raster draws no terrain, and
    // from the next, which draws first what the one before saw; the counters on, so that each pass's
    // clusters are counted, and those the pyramid refused with them.
    const OCCLUDED: GeometrySettings = { ...LOW_AT_STRIDE_1, occlusion: "hzb" };
    relief.measureClusters(true);
    const oneRaster = await countedFrame(LOW_AT_STRIDE_1);
    relief.setGeometry(OCCLUDED);
    const pyramidKernel = await engine.createComputeAsync(DEPTH_PYRAMID_KERNEL);
    const pyramid = new DepthPyramid(engine, pyramidKernel, "terrain frame smoke");
    const occludedFrame = async (cut: boolean): Promise<Float32Array> => {
      const fresh = pyramid.begin(VIEWPORT, cut);
      const frame = liveFrame(relief, mask, pose, performance.now(), [], { pyramid, fresh });
      return drawnOccluded(
        engine,
        pose,
        [...renderer.meshDraws(frame.plan), ...frame.terrainDraws],
        pyramid,
        () => frame.terrain.lateDraws(),
      );
    };
    let occludedStats: ReadonlyArray<ClusterPassStats> | null = null;
    let occludedCounts: TerrainGeometryCounts | null = null;
    let firstOccluded: Float32Array;
    let nextOccluded: Float32Array;
    try {
      firstOccluded = await occludedFrame(true);
      nextOccluded = await occludedFrame(false);
      for (let round = 0; round < 8; round += 1) {
        // oxlint-disable-next-line no-await-in-loop
        await occludedFrame(false);
      }
      occludedStats = relief.clusterStats(VIEW);
      occludedCounts = relief.counts(VIEW);
    } finally {
      pyramid.dispose();
      engine.releaseCompute(pyramidKernel);
      relief.measureClusters(false);
      relief.setGeometry(LOW_AT_STRIDE_1);
    }
    const firstTies = differingTexels(oneRaster.texels, firstOccluded);
    const nextTies = differingTexels(oneRaster.texels, nextOccluded);
    const oneRasterClusters = litOf(oneRaster.stats, CLUSTER_LIT_PASS);
    const earlyClusters = litOf(occludedStats, CLUSTER_LIT_PASS);
    const lateClusters = litOf(occludedStats, CLUSTER_LIT_LATE_PASS);
    const refusedClusters =
      oneRasterClusters === null || earlyClusters === null || lateClusters === null
        ? null
        : oneRasterClusters - earlyClusters - lateClusters;
    if (captures) {
      const exposure = captureScale(oneRaster.texels, oneRaster.texels);
      images.push(
        captureOf("r14-t3d-frame-one-raster", oneRaster.texels, VIEWPORT, exposure),
        captureOf("r14-t3d-frame-occlusion-dropped", firstOccluded, VIEWPORT, exposure),
        captureOf("r14-t3d-frame-occlusion", nextOccluded, VIEWPORT, exposure),
      );
    }
    checks.check(
      "R14.T3.d the two-pass occlusion draws the one raster's frame byte for byte, from a frame whose visibility is dropped and from the next, its refused clusters counted",
      withRelief.done &&
        firstTies.pixels === 0 &&
        nextTies.pixels === 0 &&
        refusedClusters !== null &&
        refusedClusters >= 0 &&
        earlyClusters !== null &&
        earlyClusters > 0,
      `the lit pass's clusters ${String(oneRasterClusters)} in one raster; with the occlusion ${String(earlyClusters)} early and ${String(lateClusters)} late, ${String(refusedClusters)} refused by the pyramid; lit triangles ${String(oneRaster.counts?.litClusterTriangles ?? null)} and ${String(occludedCounts?.litClusterTriangles ?? null)}; tie pixels ${String(firstTies.pixels)} from the dropped frame and ${String(nextTies.pixels)} from the next, the largest difference ${Math.max(firstTies.largest, nextTies.largest).toExponential(3)}; digests ${bytesDigest(oneRaster.texels)} in one raster, ${bytesDigest(firstOccluded)} and ${bytesDigest(nextOccluded)} with the occlusion`,
    );

    // The fallback (plan R14, Design notes 16 and 17), under `--fixture=broken-wgsl` alone: a pass
    // whose cull kernel its compiler refuses draws today's path, the frame the way back draws, and
    // states the refusal.
    if (fixture === "broken-wgsl") {
      const refused = await makePass(null, BROKEN_CULL_KERNEL);
      const settledRefused = await settled(refused, pool, mask, pose);
      const frameBy = async (geometry: GeometrySettings): Promise<Float32Array> => {
        refused.setGeometry(geometry);
        const frame = liveFrame(refused, mask, pose, performance.now());
        return drawn(engine, pose, [
          { label: bodies, draws: [...renderer.meshDraws(frame.plan), ...frame.terrainDraws] },
        ]);
      };
      const asked = bytesDigest(await frameBy(LOW_AT_STRIDE_1));
      const back = bytesDigest(await frameBy(GEOMETRY_BEFORE_R14));
      const refusal = refused.clusterRefusal ?? "none";
      checks.check(
        "R14.T1.f a refused cull kernel draws today's path, the way back's frame byte for byte, and states its refusal",
        settledRefused.done && asked === back && refusal.startsWith(BROKEN_CULL_KERNEL.name),
        `the cluster path asked ${asked}, the way back ${back}, the first pass's way back ${digests[1] ?? ""}; ${refusal}`,
      );
    }
  } finally {
    world.dispose();
  }
  return images;
}

/**
 * R10.T16.c's frame, its second part (part 20): see the module's remarks; each surface alone on the
 * datum, and the symbology over the whole frame through `PhotorealRenderer`: the marks under and over
 * the ground, the datum's lines, both with the camera's strides, R10.T16.c's grazing fix and its
 * per-fragment pull, R14.T3.d over the ridge, and R14.T1.e's overlay depths. Its relief pass is
 * settled over the place as the first part's is, at stride 1 as that part leaves it.
 *
 * @remarks
 * Beside the first part's frames it took part 15 to 347 s of its 360 s on a pod, some 180 s of it
 * its own, against plan R14's 70% (2026-11-06), so it is a part of its own.
 */
export async function checkTerrainFrameSymbology(
  engine: RenderEngine,
  checks: Checks,
): Promise<void> {
  const world = await openFrameWorld(engine, "terrain frame symbology smoke");
  try {
    const { pool, mask, makePass, renderer, photoreal, wireframe, canvas } = world;
    const pose = poseOver();
    const pixels = VIEWPORT.widthPx * VIEWPORT.heightPx;
    const bodies = PHOTOREAL_PASS_LABELS.bodies;
    const relief = await makePass(null);
    const withRelief = await settled(relief, pool, mask, pose);
    if (!withRelief.done) {
      throw new Error(`the relief did not settle over the place: ${withRelief.state}`);
    }
    relief.setGeometry(LOW_AT_STRIDE_1);

    // On the datum: each surface alone, through the same live path.
    const datum = await makePass(onTheDatum);
    const onDatum = await settled(datum, pool, mask, pose);
    const terrainAlone = await drawn(engine, pose, [
      { label: "terrain", draws: onDatum.frame.terrainDraws },
    ]);
    const referenceAlone = await drawn(engine, pose, [
      { label: bodies, draws: renderer.meshDraws(onDatum.frame.plan) },
    ]);
    let doubles = 0;
    let terrainPixels = 0;
    let referencePixels = 0;
    for (let p = 0; p < pixels; p += 1) {
      const t = bodyAt(terrainAlone, p);
      const r = bodyAt(referenceAlone, p);
      terrainPixels += t ? 1 : 0;
      referencePixels += r ? 1 : 0;
      doubles += t && r ? 1 : 0;
    }
    checks.check(
      "R10.T16.c on the datum no pixel of the frame is drawn by both the terrain and the reference surface",
      onDatum.done &&
        doubles === 0 &&
        terrainPixels >= 0.1 * pixels &&
        referencePixels >= 0.1 * pixels &&
        terrainAlone.every(Number.isFinite),
      `settled ${String(onDatum.done)}; terrain ${String(terrainPixels)}, reference ${String(referencePixels)}, both ${String(doubles)} of ${String(pixels)}; digests ${bytesDigest(terrainAlone)} terrain, ${bytesDigest(referenceAlone)} reference`,
    );

    // The whole frame through the renderer, the marks under and over the surveyed ground.
    await photoreal.prepare(VIEWPORT, "low", "eye", pose.camera);
    // Each mark along the survey's rows over the surveyed column, apart from the other. The one
    // under the ground stands 15 km beneath the datum: the terrain's depth there is pushed away by
    // the slope term, `occluderSlopePx` pixels of its slope, as the occluders' is: about 1.4 km
    // along the ray at the marks (1.38 to 1.62 km) at this view's pixels (1.8° at its centre, 1.4°
    // the mean), 1.2 to 10 km down its centre column, more where the ground slopes away, and a
    // few tens of metres in a steep view at 1080p. A mark 2 km under the datum stands only 1.5 to
    // 1.7 km under the fixture's ground here (266 m and 495 m below the datum at the marks'
    // ends), within that push over its cased pixels, and showed through (the batch review's S20).
    const fromCamera = (x: number, y: number, upM: number): Vec3 => {
      const { p, nu } = datumAt(OVER, x, y);
      return sub(add(p, scale(nu, upM)), pose.cameraM);
    };
    const under = [fromCamera(48, 0, -15_000), fromCamera(48, 12, -15_000)] as const;
    const over = [fromCamera(48, 30, 2_000), fromCamera(48, 42, 2_000)] as const;
    const list = {
      ...emptyDrawList(viewStrokesAt(1)),
      lines: [markBatch("under the ground", ...under), markBatch("over the ground", ...over)],
    };
    // The frame drawn with `marks` in its symbology, read at the pixels of `at`, from the camera:
    // with or without the terrain's depth in the symbology's pass, and with or without the datum
    // of the body the plan hands over giving way (R10.T16.f), the control as the overlay was built
    // before it, its datum whole; through `relief` from `pose` unless another pass or view is given.
    const drawFrame = async (
      marks: WireframeDrawList,
      options: {
        readonly withDepth: boolean;
        readonly giveWay: boolean;
        readonly pass?: TerrainPass;
        readonly view?: Pose;
      },
      at: ReadonlyArray<Vec3>,
    ): Promise<{
      readonly handedOver: boolean;
      readonly depthDraws: number;
      readonly datums: number;
      readonly shown: ReadonlyArray<boolean>;
      /** How many of the canvas's pixels are the marks' magenta. */
      readonly marked: number;
      /** How many of each row's pixels are, top first. */
      readonly markedRows: ReadonlyArray<number>;
      /** The canvas's fingerprint ({@link bytesDigest}). */
      readonly digest: string;
    }> => {
      const { withDepth, giveWay } = options;
      const view = options.view ?? pose;
      // The marks' camera: only its orientation and field reach their segments, given from it.
      const camera = {
        pose: {
          frame: { kind: "body" as const, body: bodyOf(view).id },
          positionM: view.cameraM,
          orientation: view.camera.orientation,
        },
        fovXRad: view.camera.fovXRad,
      };
      const frame = liveFrame(options.pass ?? relief, mask, view, performance.now());
      const terrain = withDepth
        ? frame.terrain
        : {
            surveyCoverage: (body: string) => frame.terrain.surveyCoverage(body),
            surveyedWhole: (body: string) => frame.terrain.surveyedWhole(body),
            draws: (...args: Parameters<LiveFrameTerrain["draws"]>) => frame.terrain.draws(...args),
            symbologyDepth: () => [],
            sceneDepth: () => false,
            lateDraws: () => [],
            visibility: () => null,
            opaqueDraws: () => [],
          };
      // The datums the renderer packs the overlay with, from its plan.
      let datums = 0;
      const overlay: PhotorealOverlay = (surveyed) => {
        datums = surveyed.size;
        return giveWay
          ? overlaySubmission(wireframe, marks, TOKENS, camera, VIEWPORT, surveyed)
          : overlaySubmission(wireframe, marks, TOKENS, camera, VIEWPORT, new Map());
      };
      const plan = photoreal.render(canvas, {
        camera: view.camera,
        viewport: VIEWPORT,
        presentedPx: VIEWPORT,
        role: "eye",
        setting: "low",
        exposureScale: EXPOSURE,
        sky: [],
        starSprites: [],
        hostDraws: new Map(),
        glareSources: [],
        lights: [
          { disc: sunLikeHostDisc(), centreM: add(frame.body.centreM, scale(view.sun, AU_M)) },
        ],
        bodies: [frame.body],
        depthWriters: [],
        previousRegimes: new Map([[frame.body.id, "terrain"]]),
        terrain,
        overlay,
        meter: null,
      });
      // Read in the task that drew it (`checkPhotorealFrame`'s note).
      const read = await canvas.readBack();
      const rows = markedRows(read);
      return {
        handedOver: plan?.regimes.get(frame.body.id) === "terrain",
        depthDraws: terrain.symbologyDepth().length,
        datums,
        shown: at.map((point) => markedNear(read, project(point, view.camera, VIEWPORT))),
        marked: rows.reduce((sum, count) => sum + count, 0),
        markedRows: rows,
        digest: bytesDigest(read),
      };
    };
    // R14.T1.e: a frame's symbology under each of the overlay's terrain depths, from the same
    // selection and residents: its canvas's fingerprint by the redraw, the cluster path and the
    // scene's depth, then by the redraw again, so that a frame still streaming between them, whose
    // two redraws differ, is told apart.
    const modes: ReadonlyArray<GeometrySettings["overlayDepth"]> = [
      "redraw",
      "cluster",
      "scene-depth",
      "redraw",
    ];
    const overlays: Array<readonly [string, ReadonlyArray<string>]> = [];
    const underEachOverlay = async (
      name: string,
      pass: TerrainPass,
      draw: () => ReturnType<typeof drawFrame>,
    ): Promise<void> => {
      const prints: string[] = [];
      try {
        for (const overlayDepth of modes) {
          pass.setGeometry({ ...LOW_AT_STRIDE_1, overlayDepth });
          // Each mode's frame is read back before the next is drawn.
          // oxlint-disable-next-line no-await-in-loop
          prints.push((await draw()).digest);
        }
      } finally {
        pass.setGeometry(LOW_AT_STRIDE_1);
      }
      overlays.push([name, prints]);
    };
    const marksAt = [midpoint(under), midpoint(over)];
    const withDepth = await drawFrame(list, { withDepth: true, giveWay: true }, marksAt);
    await underEachOverlay("the marks under and over the ground", relief, () =>
      drawFrame(list, { withDepth: true, giveWay: true }, marksAt),
    );
    const without = await drawFrame(list, { withDepth: false, giveWay: true }, marksAt);
    const [underShown, overShown] = withDepth.shown;
    const [underBare, overBare] = without.shown;
    checks.check(
      "R10.T16.c over the image the terrain's depth hides a mark under the surveyed ground, and one over it stands",
      withDepth.handedOver &&
        withDepth.depthDraws >= 1 &&
        underShown === false &&
        overShown === true &&
        underBare === true &&
        overBare === true,
      `handed over ${String(withDepth.handedOver)}; with the terrain's ${String(withDepth.depthDraws)} depth draws: the mark under the ground shown ${String(underShown)}, the mark over it ${String(overShown)}; with none: under ${String(underBare)}, over ${String(overBare)}; digests ${withDepth.digest} with depth, ${without.digest} without`,
    );

    // R10.T16.f: two lines of the body's own on the datum, as its graticule is, each along the
    // survey's rows: one over the surveyed column (i 47.75), whose ground stands a few hundred
    // metres under the datum about there, so that its depth leaves the line in sight, and one
    // beyond the survey's +i edge (i 48.25), over the reference surface; with the body's occluder
    // sphere, of its polar radius as the draw list makes it, whose centre places the lines' reads
    // of the mask.
    const datumFromCamera = (key: PatchKey, x: number, y: number): Vec3 =>
      sub(datumAt(key, x, y).p, pose.cameraM);
    const surveyedLine = [datumFromCamera(OVER, 48, 15), datumFromCamera(OVER, 48, 27)] as const;
    const beyondLine = [datumFromCamera(BEYOND, 16, 15), datumFromCamera(BEYOND, 16, 27)] as const;
    const moon = bodyOf(pose);
    const distanceM = norm(moon.centreM);
    const sphereM = occluderRadius(MOON_LIKE.polarRadiusM, distanceM);
    const datumList: WireframeDrawList = {
      ...emptyDrawList(viewStrokesAt(1)),
      occluderSpheres: [
        {
          id: moon.id,
          centreF32: Float32Array.from([moon.centreM.x, moon.centreM.y, moon.centreM.z]),
          radiusM: sphereM,
          altitudeM: distanceM - sphereM,
        },
      ],
      lines: [
        { ...markBatch(`body:${moon.id}:surveyed`, ...surveyedLine), body: moon.id },
        { ...markBatch(`body:${moon.id}:beyond`, ...beyondLine), body: moon.id },
      ],
    };
    const linesAt = [midpoint(surveyedLine), midpoint(beyondLine)];
    const givingWay = await drawFrame(datumList, { withDepth: true, giveWay: true }, linesAt);
    await underEachOverlay("the datum's lines", relief, () =>
      drawFrame(datumList, { withDepth: true, giveWay: true }, linesAt),
    );
    const whole = await drawFrame(datumList, { withDepth: true, giveWay: false }, linesAt);
    const [surveyedShown, beyondShown] = givingWay.shown;
    const [surveyedWhole, beyondWhole] = whole.shown;
    const pixelOf = (point: Vec3): string => {
      const p = project(point, pose.camera, VIEWPORT);
      return `(${p.xPx.toFixed(1)}, ${p.yPx.toFixed(1)})`;
    };
    checks.check(
      "R10.T16.f over the image the datum's line gives way over surveyed ground, and stands beyond the survey's edge",
      givingWay.handedOver &&
        givingWay.datums === 1 &&
        surveyedShown === false &&
        beyondShown === true &&
        surveyedWhole === true &&
        beyondWhole === true,
      `handed over ${String(givingWay.handedOver)}, ${String(givingWay.datums)} datum giving way: the lines over the surveyed ground and beyond its edge, at ${linesAt.map(pixelOf).join(" and ")} px, shown ${String(surveyedShown)} and ${String(beyondShown)}; with no datum giving way, ${String(surveyedWhole)} and ${String(beyondWhole)}; digests ${givingWay.digest} giving way, ${whole.digest} whole`,
    );

    // R14.T3.c: no mark's visibility changes with the camera's strides, the overlay's depth its own
    // pass at stride 1: the marks under and over the ground, and the datum's lines, as at stride 1.
    relief.setGeometry({ ...LOW_AT_STRIDE_1, strides: "measured" });
    const stridedMarks = await drawFrame(list, { withDepth: true, giveWay: true }, marksAt);
    const stridedLines = await drawFrame(datumList, { withDepth: true, giveWay: true }, linesAt);
    relief.setGeometry(LOW_AT_STRIDE_1);
    checks.check(
      "R14.T3.c over the image every mark is shown or hidden with the camera's strides as at stride 1",
      sameShown(stridedMarks.shown, withDepth.shown) &&
        sameShown(stridedLines.shown, givingWay.shown),
      `the marks under and over the ground shown ${stridedMarks.shown.join(", ")} with strides, ${withDepth.shown.join(", ")} at stride 1, ${String(stridedMarks.marked)} and ${String(withDepth.marked)} marked pixels; the datum's lines ${stridedLines.shown.join(", ")} and ${givingWay.shown.join(", ")}, ${String(stridedLines.marked)} and ${String(givingWay.marked)} marked pixels`,
    );

    // R10.T16.c's grazing fix, over the flat ground of a pass wholly on the datum, from 10 km up
    // grazing 2° (136 km out over the body's curve), where a row of this view's 5° across 64 px
    // spans some 5.3 km of ground. A mark 1 km behind the ground along the rays through row 23's
    // pixel centres: there the ground those rays meet is the ground the mark stands behind, and the
    // slope term's 3 px pushed it some 16 km behind itself and showed the mark; pushed by 2^-16 of
    // its depth, 2 m, it hides it. (A narrower field streams the finest levels 136 km out, past the
    // part's watchdog.) (The stroke's upper half, over the farther ground of row 22, stands
    // in front of it, as it should.)
    const flat = await makePass(whollyOnTheDatum);
    const graze = grazingPose((2 * Math.PI) / 180, 10_000, (5 * Math.PI) / 180);
    const behind = [20, 44].map((x) => {
      const ground = datumOnRay(graze, x + 0.5, GRAZE_ROW + 0.5);
      return add(ground, scale(normalise(ground), 1_000));
    });
    const [behindStart, behindEnd] = behind;
    if (behindStart === undefined || behindEnd === undefined) {
      throw new Error("the mark has two ends");
    }
    const behindList = {
      ...emptyDrawList(viewStrokesAt(1)),
      lines: [markBatch("behind the ground", behindStart, behindEnd)],
    };
    const grazed = await settled(
      flat,
      pool,
      mask,
      graze,
      [20, 44].map((x) => add(graze.cameraM, datumOnRay(graze, x + 0.5, GRAZE_ROW + 0.5))),
    );
    await photoreal.prepare(VIEWPORT, "low", "eye", graze.camera);
    const behindDrawn = await drawFrame(
      behindList,
      { withDepth: true, giveWay: true, pass: flat, view: graze },
      [],
    );
    const behindBare = await drawFrame(
      behindList,
      { withDepth: false, giveWay: true, pass: flat, view: graze },
      [],
    );
    await underEachOverlay("the mark behind grazing ground", flat, () =>
      drawFrame(behindList, { withDepth: true, giveWay: true, pass: flat, view: graze }, []),
    );
    const markRow = (marked: ReadonlyArray<number>): number => marked[GRAZE_ROW] ?? 0;
    checks.check(
      "R10.T16.c over grazing ground the terrain's depth hides a mark 1 km behind it, seen from 10 km up at 2°",
      grazed.done &&
        behindDrawn.handedOver &&
        behindDrawn.depthDraws >= 1 &&
        markRow(behindDrawn.markedRows) === 0 &&
        markRow(behindBare.markedRows) >= 20,
      `settled ${String(grazed.done)} (${grazed.state}), handed over ${String(behindDrawn.handedOver)}, ${String(behindDrawn.depthDraws)} depth draws: the mark's pixels on its ground's row ${String(markRow(behindDrawn.markedRows))}; with no terrain depth, ${String(markRow(behindBare.markedRows))}; digests ${behindDrawn.digest} with depth, ${behindBare.digest} without`,
    );

    // A line on the ground across the view along row 23's pixel centres, as the survey edge is
    // drawn (its batch's `groundCentreF32`), from 2 km up at 2°, 10° and 60°: drawn whole, every
    // pixel it draws with no terrain depth, where the same line off the ground loses its nearer
    // half to the ground. Its 6 px are wider than the edge's cased 1 px: each fragment of its
    // nearer half is pulled to the datum's plane at its own pixel.
    /** The line's look at `deg`: whether it holds, and what it read. */
    const lineAt = async (
      deg: number,
    ): Promise<{ readonly ok: boolean; readonly read: string }> => {
      const view = grazingPose((deg * Math.PI) / 180, 2_000, (2 * Math.PI) / 180);
      // Three points, so that the chord stands within millimetres of the datum.
      const points = [8, 32, 56].map((x) => datumOnRay(view, x + 0.5, GRAZE_ROW + 0.5));
      const [start, middle, end] = points;
      if (start === undefined || middle === undefined || end === undefined) {
        throw new Error("the line has three points");
      }
      // 6 px wide and uncased, so that its nearer half's rows are counted, wholly covered.
      const line: LineBatch = {
        ...markBatch("on the ground", start, middle),
        segments: Float32Array.from([start, middle, middle, end].flatMap((v) => [v.x, v.y, v.z])),
        widthPx: 6,
        casingWidthPx: 0,
      };
      const onGround: LineBatch = {
        ...line,
        groundCentreF32: Float32Array.from([-view.cameraM.x, -view.cameraM.y, -view.cameraM.z]),
      };
      const viewSettled = await settled(
        flat,
        pool,
        mask,
        view,
        points.map((p) => add(view.cameraM, p)),
      );
      await photoreal.prepare(VIEWPORT, "low", "eye", view.camera);
      const frameOf = (batch: LineBatch, depth: boolean): ReturnType<typeof drawFrame> =>
        drawFrame(
          { ...emptyDrawList(viewStrokesAt(1)), lines: [batch] },
          { withDepth: depth, giveWay: true, pass: flat, view },
          [],
        );
      const grounded = await frameOf(onGround, true);
      await underEachOverlay(`the line on the ground at ${String(deg)}°`, flat, () =>
        frameOf(onGround, true),
      );
      const bare = await frameOf(onGround, false);
      const offGround = await frameOf(line, true);
      return {
        ok:
          viewSettled.done &&
          grounded.depthDraws >= 1 &&
          bare.marked >= 40 &&
          grounded.marked >= 0.98 * bare.marked &&
          offGround.marked <= 0.8 * bare.marked,
        read: `${String(deg)}°: settled ${String(viewSettled.done)} (${viewSettled.state}), on the ground ${String(grounded.marked)} of ${String(bare.marked)} px, off it ${String(offGround.marked)}; digests ${grounded.digest}, ${bare.digest}, ${offGround.digest}`,
      };
    };
    const looks: { readonly ok: boolean; readonly read: string }[] = [];
    for (const deg of [2, 10, 60]) {
      // Each look streams the one pass to its view and draws on the one canvas, so in turn.
      // oxlint-disable-next-line no-await-in-loop
      looks.push(await lineAt(deg));
    }
    checks.check(
      "R10.T16.c a line on the ground, as the survey edge is drawn, draws whole over grazing ground at 2°, 10° and 60°, where one off it loses its nearer half",
      looks.every(({ ok }) => ok),
      looks.map(({ read }) => read).join("; "),
    );

    // R10.T16.c's per-fragment pull: an edge on the ground behind a nearer ridge draws no pixel.
    // From 10 km up at 2°, over a pass wholly on the datum but for a ridge across the view
    // (`ridged`), its crest 11.7 km nearer than a line on the datum along row 23's pixel centres,
    // drawn as the survey edge is at the views' stroke scale of 2: on the ground, 2 px with a 2 px
    // casing. The rays through its marked pixels meet the ridge's face some 13 km in front of it,
    // about 2.5 px of the datum's depth slope there (5.3 km): beyond the 1.7 px they are pulled by,
    // a pixel's and their own offset's, and within the 3 px every fragment was pulled by before
    // (this list's `occluderSlopePx`, at a stroke scale of 1; 5 in the views).
    const ridgeEdge = [8, 32, 56].map((x) => datumOnRay(graze, x + 0.5, GRAZE_ROW + 0.5));
    const [edgeStart, edgeMiddle, edgeEnd] = ridgeEdge;
    if (edgeStart === undefined || edgeMiddle === undefined || edgeEnd === undefined) {
      throw new Error("the edge has three points");
    }
    const ridgePass = await makePass(ridged(graze, add(graze.cameraM, edgeMiddle)));
    const ridgeLine: LineBatch = {
      ...markBatch("behind the ridge", edgeStart, edgeMiddle),
      segments: Float32Array.from(
        [edgeStart, edgeMiddle, edgeMiddle, edgeEnd].flatMap((v) => [v.x, v.y, v.z]),
      ),
      widthPx: 2,
      casingWidthPx: 2,
      groundCentreF32: Float32Array.from([-graze.cameraM.x, -graze.cameraM.y, -graze.cameraM.z]),
    };
    // The edge's points and the ridge's crest on the rays to them, body-fixed.
    const ridgeNear = ridgeEdge.flatMap((p) => [
      add(graze.cameraM, p),
      add(graze.cameraM, scale(p, 1 - RIDGE_LEAD_M / norm(p))),
    ]);
    const ridgeSettled = await settled(ridgePass, pool, mask, graze, ridgeNear);
    await photoreal.prepare(VIEWPORT, "low", "eye", graze.camera);
    const ridgeList = { ...emptyDrawList(viewStrokesAt(1)), lines: [ridgeLine] };
    const behindRidge = await drawFrame(
      ridgeList,
      { withDepth: true, giveWay: true, pass: ridgePass, view: graze },
      [],
    );
    const ridgeBare = await drawFrame(
      ridgeList,
      { withDepth: false, giveWay: true, pass: ridgePass, view: graze },
      [],
    );
    checks.check(
      "R10.T16.c an edge on the ground behind a nearer ridge, by less than the 3 px of slope it was once pulled by, draws no pixel, seen from 10 km up at 2°",
      ridgeSettled.done &&
        behindRidge.handedOver &&
        behindRidge.depthDraws >= 1 &&
        behindRidge.marked === 0 &&
        ridgeBare.marked >= 40,
      `settled ${String(ridgeSettled.done)} (${ridgeSettled.state}), handed over ${String(behindRidge.handedOver)}, ${String(behindRidge.depthDraws)} depth draws: the edge's pixels ${String(behindRidge.marked)} (by row ${behindRidge.markedRows.slice(GRAZE_ROW - 3, GRAZE_ROW + 4).join(" ")} about its row); with no terrain depth, ${String(ridgeBare.marked)}; digests ${behindRidge.digest} with depth, ${ridgeBare.digest} without`,
    );
    // R14.T3.d over the ridge, through the renderer, as `VIEW` draws: the ground behind the ridge
    // is hidden, so the pyramid refuses clusters, and the frame is still the one raster's. The
    // ridge's settle holds its lanes at its first resting frame, whose ground is the survey edge's
    // stand-ins, drawn by the lit mesh alone; this one streams it on, until nothing stands in, to
    // the interior patches the cluster path draws.
    const ridgeStreamed = await settled(ridgePass, pool, mask, graze, null, [], RIDGE_STREAM_MS);
    const overRidge = occlusionSummary(
      await occlusionRun(
        { engine, photoreal, canvas, pass: ridgePass, mask, view: graze },
        SETTINGS.low.geometry,
      ),
    );
    checks.check(
      "R14.T3.d over a ridge the renderer's two-pass occlusion refuses the clusters the ridge hides and draws the one raster's frame, its colour and depth byte for byte, where it drops the visibility and where it keeps it",
      ridgeSettled.done && overRidge.same && overRidge.refused !== null && overRidge.refused > 0,
      `streamed on: ${ridgeStreamed.state}; ${overRidge.text}`,
    );
    // The cluster path is the setting's (plan R14, R14.T1.e's choice); the scene's depth is recorded
    // where it differs, its reference surfaces' depth hiding marks on their datum.
    const steady = overlays.filter(([, [first, , , again]]) => first === again);
    const sceneDiffers = steady.filter(([, [first, , scene]]) => scene !== first);
    checks.check(
      "R14.T1.e every mark over the image is kept or hidden as the redraw keeps or hides it: on the cluster path the symbology draws the redraw's canvas, byte for byte, wherever the frame held still",
      overlays.length === 6 &&
        steady.length >= 2 &&
        steady.every(([, [first, cluster]]) => cluster === first),
      `${String(steady.length)} of ${String(overlays.length)} frames held still; the scene's depth differs at ${sceneDiffers.map(([name]) => name).join(", ") || "none"}; ${overlays
        .map(([name, prints]) => `${name}: ${prints.join(", ")}`)
        .join("; ")} (redraw, cluster, scene depth, redraw)`,
    );
  } finally {
    world.dispose();
  }
}

/** A part's own world (plan R14, R14.T2): part 15's frame check's, made again in a part of its own. */
interface PartWorld {
  readonly pool: HeightWorkerPool;
  readonly mask: CoverageMask;
  /** One lit pass on the low setting, its changes cut at their first draw, as part 15's are. */
  readonly pass: TerrainPass;
  /** Lets go of the pass, the workers and the mask. */
  release(): void;
}

/**
 * Part 15's frame check's world, workers and coverage mask made again for a part of its own (plan
 * R14, R14.T2): the Moon-like fixture's first survey, taken by a pool of two height workers, and one
 * lit pass on `setting`, the low one by default, over it, its bakes laid by `lay` (as baked where
 * `null`), building its rocks with `rocks` where given (plan R11, R11.T4) and with the decorative
 * scatter's handles `scatter` where given (plan R11, R11.T6.a), made once the field's levels are
 * held, as the frame check's passes are.
 */
async function partWorld(
  engine: RenderEngine,
  name: string,
  lay: ((bake: BakedPatch) => BakedPatch) | null = null,
  rocks: RockSource | null = null,
  setting: "high" | "low" = "low",
  scatter?: ScatterKernelSource,
  decoration?: DecorationConditions,
  detailSets?: DetailSetSource,
): Promise<PartWorld> {
  const field = moonLikeFixture("first");
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const mask = new CoverageMask(engine, `${name}: coverage mask`);
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
    mask.survey(change);
  });
  let made: TerrainPass | null = null;
  const release = (): void => {
    made?.dispose();
    offChange();
    pool.terminate();
    mask.release();
  };
  try {
    field.blocks.forEach((block, n) => {
      if (n === 0) {
        pool.fieldInit(field.body, block);
      } else {
        pool.fieldChunk(field.body, block);
      }
    });
    const held = await until(
      () => pool.fieldBlocks(field.body)?.reported === field.blocks.length,
      FIELD_TIMEOUT_MS,
    );
    if (!held) {
      throw new Error("the workers did not take the fixture's blocks in time");
    }
    const hold = new LaneHold();
    const pass = new TerrainPass({
      engine,
      setting,
      terrain: { ...TERRAIN_SETTINGS[setting], cacheBytes: CACHE_BYTES },
      geometry: smokeGeometry(setting),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) =>
        hold.wrap(lay === null ? pool.lane(bake) : onTheDatumLane(pool.lane(bake), lay)),
      survey,
      ...(rocks === null ? {} : { rocks }),
      ...(scatter === undefined ? {} : { scatter }),
      // Its own decorated forms where given its body's conditions (plan R11, R11.T2.b), and its
      // detail sets where given their kernels (R11.T2.c).
      ...(decoration === undefined ? {} : { decoration }),
      ...(detailSets === undefined ? {} : { detailSets }),
    });
    made = pass;
    pass.setReducedMotion(true);
    laneHolds.set(pass, hold);
    await pass.ready();
    return { pool, mask, pass, release };
  } catch (error: unknown) {
    release();
    throw error;
  }
}

/**
 * Plan R14, R14.T2.c to T2.e's checks on the device (`R14.T2 the frame by the visibility buffer`),
 * in a part of their own (part 18): part 15's frame check's world made again ({@link partWorld})
 * over the place. Its frame by the visibility buffer, composed as the renderer draws it, against the
 * forward frame (T2.a's), from the same selection and residents, at stride 1; and the resolve's
 * place of each pixel against the rasteriser's. The renderer's own frames by IDs are
 * {@link checkVisibilityThroughRenderer}'s (part 23).
 */
export async function checkVisibilityFrame(
  engine: RenderEngine,
  checks: Checks,
  captures = false,
): Promise<CapturedImage[]> {
  const images: CapturedImage[] = [];
  const world = await partWorld(engine, "visibility frame smoke");
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  try {
    const { pool, mask, pass } = world;
    const pose = poseOver();
    const withRelief = await settled(pass, pool, mask, pose);

    // R14.T2.c: the lit pass's interior patches by the visibility buffer's ID raster, into the
    // scene's depth and an r32uint ID a pixel, then its edge patches forward over them, against the
    // forward pass's frame (T2.a's), from the same selection and residents, in one run; the ID form
    // asked at the first frame that shades by IDs, and compiled meanwhile.
    pass.setGeometry(LOW_AT_STRIDE_1);
    const forwardFrame = liveFrame(pass, mask, pose, performance.now());
    const forwardScene = await drawnScene(engine, pose, [
      ...renderer.meshDraws(forwardFrame.plan),
      ...forwardFrame.terrainDraws,
    ]);
    pass.setGeometry({ ...LOW_AT_STRIDE_1, shading: "visibility" });
    let idFrame = liveFrame(pass, mask, pose, performance.now());
    await until(() => {
      idFrame = liveFrame(pass, mask, pose, performance.now());
      return idFrame.terrain.visibility() !== null;
    }, ID_FORM_TIMEOUT_MS);
    const byIds = idFrame.terrain.visibility();
    const idScene =
      byIds === null
        ? null
        : await drawnByIds(engine, pose, renderer.meshDraws(idFrame.plan), byIds);
    const placed =
      byIds === null
        ? null
        : await probedByIds(
            engine,
            pose,
            byIds,
            idFrame.terrain.opaqueDraws(),
            pass.layout.vertexPath,
          );
    const named =
      byIds === null || idScene?.ids === null || idScene === null
        ? null
        : await idsNamed(engine, byIds.raster, idScene.ids);
    pass.setGeometry(LOW_AT_STRIDE_1);
    const depthSame =
      idScene !== null && bytesDigest(idScene.depth) === bytesDigest(forwardScene.depth);
    const idPath = engine.capabilities.primitiveIndex ? "primitive_index" : "de-indexed";
    checks.check(
      "R14.T2.c the lit pass's interior patches by the visibility buffer's ID raster, its edge patches forward after it, leave the scene's depth T2.a's, byte for byte, an ID at their pixels naming each one's cluster and triangle",
      withRelief.done && depthSame && named !== null && named.pixels > 0 && named.namingNone === 0,
      byIds === null
        ? `the ID form was not made in ${String(ID_FORM_TIMEOUT_MS)} ms`
        : `${String(byIds.raster.length)} raster and ${String(byIds.forward.length)} forward draws, the raster ${idPath}; the depth ${depthSame ? "the same bytes" : "differs"}, digests ${bytesDigest(forwardScene.depth)} forward, ${idScene === null ? "—" : bytesDigest(idScene.depth)} by IDs; ${String(named?.pixels)} pixels of ${String(VIEWPORT.widthPx * VIEWPORT.heightPx)} hold an ID, of ${String(named?.clusters)} clusters, ${String(named?.namingNone)} naming none; IDs digest ${idScene?.ids === null || idScene === null ? "—" : bytesDigest(idScene.ids)}`,
    );

    // R14.T2.d: the same frame by IDs with its resolve, the figures and the rest of the terrain
    // after it, against T2.a's: its terrain, judged by the terrain alone, within ⅓ stop, every other
    // pixel the same bytes (the reference surface at the survey's edge among them); and the
    // resolve's place of each pixel, from its triangle's refetched vertices and its barycentrics,
    // against the rasteriser's interpolant there.
    const judged = await drawnScene(engine, pose, forwardFrame.terrainDraws);
    const apart =
      idScene === null ? null : stopsApart(forwardScene.colour, idScene.colour, judged.colour);
    const elsewhere =
      idScene === null
        ? null
        : differingElsewhere(forwardScene.colour, idScene.colour, judged.colour);
    if (captures && idScene !== null) {
      const exposure = captureScale(forwardScene.colour, judged.colour);
      images.push(
        captureOf("r14-t2d-frame-forward", forwardScene.colour, VIEWPORT, exposure),
        captureOf("r14-t2d-frame-by-ids", idScene.colour, VIEWPORT, exposure),
        maskOf("r14-t2d-terrain-mask", judged.colour, VIEWPORT),
      );
    }
    checks.check(
      "R14.T2.d the frame by the visibility buffer, each raster pixel shaded once by the resolve, draws T2.a's: at least 99.5% of its terrain within ⅓ stop, the rest listed, every other pixel byte for byte",
      withRelief.done &&
        apart !== null &&
        apart.terrain > 0 &&
        apart.within >= RESOLVE_WITHIN_SHARE * apart.terrain &&
        elsewhere === 0 &&
        depthSame,
      apart === null
        ? "no frame by IDs"
        : `terrain ${String(apart.terrain)} px: ${String(apart.within)} within ⅓ stop (${((100 * apart.within) / apart.terrain).toFixed(3)}%), ${String(apart.terrain - apart.within)} beyond it, ${String(apart.differing)} differing at all, the largest ${apart.largestStops.toFixed(4)} stops; beyond it, forward → by IDs of the brightest: ${idScene === null ? "—" : beyondThirdStop(forwardScene.colour, idScene.colour, VIEWPORT.widthPx, judged.colour)}; ${String(elsewhere)} other pixels differ; digests ${bytesDigest(forwardScene.colour)} forward, ${idScene === null ? "—" : bytesDigest(idScene.colour)} by IDs`,
    );
    checks.check(
      "R14.T2.d the resolve's place of each pixel, its triangle's three vertices refetched by the lit vertex function and its barycentrics from their clip positions snapped to the device's sub-pixel grid, is the rasteriser's interpolant's within a few ulps",
      placed !== null &&
        placed.compared > 0 &&
        placed.unmatched === 0 &&
        placed.p99Ulps <= PLACE_P99_ULPS,
      placed === null
        ? "no frame by IDs"
        : `${String(placed.compared)} axis values compared, ${String(placed.unmatched)} pixels drawn by one probe alone; units in the last place apart: median ${placed.medianUlps.toFixed(2)}, 99th percentile ${placed.p99Ulps.toFixed(2)}, the largest ${placed.largestUlps.toFixed(1)}, ${placed.largestRelative.toExponential(2)} of the distance`,
    );
    // R14.T2.e: the bodies pass opaque first, as the renderer draws it: the terrain that never
    // discards, then the mesh bodies' figures, which may, then the rest of the terrain; against
    // T2.a's order, the figures first, byte for byte, depth deciding (ties listed).
    const opaqueFirst = forwardFrame.terrain.opaqueDraws();
    const ordered = await drawnScene(engine, pose, [
      ...opaqueFirst,
      ...renderer.meshDraws(forwardFrame.plan),
      ...forwardFrame.terrainDraws.filter((draw) => !opaqueFirst.includes(draw)),
    ]);
    const orderTies = differingTexels(forwardScene.colour, ordered.colour);
    const orderDepth = bytesDigest(ordered.depth) === bytesDigest(forwardScene.depth);
    checks.check(
      "R14.T2.e the bodies pass drawn opaque first, the terrain that never discards before the figures and the rest of the terrain after them, draws T2.a's frame, byte for byte",
      withRelief.done && opaqueFirst.length > 0 && orderTies.pixels === 0 && orderDepth,
      `${String(opaqueFirst.length)} opaque terrain draws of ${String(forwardFrame.terrainDraws.length)}, then ${String(renderer.meshDraws(forwardFrame.plan).length)} figures; tie pixels ${String(orderTies.pixels)}, the largest difference ${orderTies.largest.toExponential(3)}; the depth ${orderDepth ? "the same bytes" : "differs"}; digests ${bytesDigest(forwardScene.colour)} in T2.a's order, ${bytesDigest(ordered.colour)} opaque first`,
    );
  } finally {
    renderer.dispose();
    world.release();
  }
  return images;
}

/**
 * R14.T2.d through the renderer (`R14.T2.d the frame by the visibility buffer through the renderer`),
 * in a part of its own (part 23, split from part 18, which stood at 272 s of its 360 s on a pod,
 * 2026-11-05): part 15's frame check's world made again ({@link partWorld}), as `VIEW` draws at the
 * low setting's geometry (its camera's strides among it), over the place and at a 2° graze from
 * 10 km up, where the triangles graze: the frame by the visibility buffer, its ID raster, resolve
 * and forward draws in the renderer's passes, against its forward frame, in one raster and with the
 * two-pass occlusion (R14.T3.d), its late ID raster drawn into the same IDs before the one resolve:
 * its bodies' pixels within ⅓ stop, at least 99.5% of them, its depth the same bytes; and, over
 * its pass, R10.T16.c's marks a whole survey's ground hides, culled and drawn
 * (`GeometrySettings.hiddenMarks`).
 */
export async function checkVisibilityThroughRenderer(
  engine: RenderEngine,
  checks: Checks,
): Promise<void> {
  const world = await partWorld(engine, "visibility through the renderer smoke");
  let photoreal: PhotorealRenderer | null = null;
  let wireframe: WireframeRenderer | null = null;
  let canvas: RenderView | null = null;
  try {
    photoreal = new PhotorealRenderer(engine, "visibility through the renderer smoke");
    wireframe = new WireframeRenderer(engine);
    canvas = engine.createView(addCanvas(), "visibility through the renderer smoke");
    canvas.resize(VIEWPORT);
    const { pool, mask, pass } = world;
    const pose = poseOver();
    const withRelief = await settled(pass, pool, mask, pose);
    // The shading's forms, asked as part 18 asks them, compile beside the renderer's pipelines,
    // before any frame through it.
    pass.setGeometry({ ...SETTINGS.low.geometry, shading: "visibility" });
    await Promise.all([
      until(
        () => liveFrame(pass, mask, pose, performance.now()).terrain.visibility() !== null,
        ID_FORM_TIMEOUT_MS,
      ),
      photoreal.prepare(VIEWPORT, "low", "eye", pose.camera),
    ]);
    pass.setGeometry(smokeGeometry("low"));
    const graze = grazingPose((2 * Math.PI) / 180, 10_000, (5 * Math.PI) / 180);
    for (const [name, view] of [
      ["over the place", pose],
      ["at a 2° graze", graze],
    ] as const) {
      // Each view streams the one pass and draws on the one canvas, so in turn.
      // oxlint-disable-next-line no-await-in-loop
      const settledThere = view === pose ? withRelief : await settled(pass, pool, mask, view);
      // The pass's frames by IDs over the view the pass has just settled on, in one raster and with
      // the two-pass occlusion (R14.T3.d), each against the forward frame of its own occlusion.
      for (const occlusion of ["off", "hzb"] as const) {
        // Each run draws on the one canvas and reads back before the next draws.
        // oxlint-disable-next-line no-await-in-loop
        const run = await visibilityRun(
          { engine, photoreal, canvas, pass, mask, view },
          { ...SETTINGS.low.geometry, occlusion },
        );
        const runApart =
          run.byIds === null ? null : stopsApart(run.forward.colour, run.byIds.colour);
        const runDepth =
          run.byIds !== null && bytesDigest(run.byIds.depth) === bytesDigest(run.forward.depth);
        const late = occlusion === "off" || (run.byIds?.late === true && run.forward.late);
        const both = occlusion === "hzb" ? " with the two-pass occlusion," : "";
        checks.check(
          `R14.T2.d through the renderer, ${name},${both} the frame by the visibility buffer draws the forward frame: at least 99.5% of its bodies' pixels within ⅓ stop, its depth byte for byte`,
          settledThere.done &&
            runApart !== null &&
            runApart.terrain > 0 &&
            runApart.within >= RESOLVE_WITHIN_SHARE * runApart.terrain &&
            runDepth &&
            late,
          runApart === null
            ? `the forms were not made in ${String(ID_FORM_TIMEOUT_MS)} ms`
            : `settled ${String(settledThere.done)}; ${occlusion === "hzb" ? `a late raster forward ${String(run.forward.late)}, by IDs ${String(run.byIds?.late)}; ` : ""}bodies ${String(runApart.terrain)} px: ${String(runApart.within)} within ⅓ stop (${((100 * runApart.within) / runApart.terrain).toFixed(3)}%), ${String(runApart.differing)} differing at all, the largest ${runApart.largestStops.toFixed(4)} stops; beyond ⅓ stop, forward → by IDs of the brightest: ${run.byIds === null ? "—" : beyondThirdStop(run.forward.colour, run.byIds.colour, VIEWPORT.widthPx)}; the depth ${runDepth ? "the same bytes" : "differs"}; digests ${bytesDigest(run.forward.colour)} forward, ${run.byIds === null ? "—" : bytesDigest(run.byIds.colour)} by IDs`,
        );
      }
    }

    // The marks a whole survey's ground hides (R10.T16.c; perf-ground-gpu's
    // `GeometrySettings.hiddenMarks`), here beside the pass part 15's frame check, which stood at 347
    // s of its 360 s on a pod (2026-11-05), takes: a mark 10,000 km out along two of the view's rays
    // to the surveyed ground, far behind the moon, over the mask taken as whole. Culled, the
    // overlay leaves it out and says no draw tests depth, so that the symbology's pass draws none
    // of the terrain's depth; drawn, the ground hides it: the same canvas, byte for byte.
    const moon = bodyOf(pose);
    const distanceM = norm(moon.centreM);
    const sphereM = occluderRadius(MOON_LIKE.polarRadiusM, distanceM);
    const farAlong = (y: number): Vec3 =>
      scale(normalise(sub(datumAt(OVER, 48, y).p, pose.cameraM)), 1e7);
    const farList: WireframeDrawList = {
      ...emptyDrawList(viewStrokesAt(1)),
      occluderSpheres: [
        {
          id: moon.id,
          centreF32: Float32Array.from([moon.centreM.x, moon.centreM.y, moon.centreM.z]),
          radiusM: sphereM,
          altitudeM: distanceM - sphereM,
        },
      ],
      lines: [markBatch("far behind the ground", farAlong(15), farAlong(27))],
    };
    // At stride 1, as part 15's marks are drawn, whose frames hold still; drawn, culled and drawn
    // again, so that a frame still moving between them, whose two drawn frames differ, is told apart.
    pass.setGeometry(LOW_AT_STRIDE_1);
    const farSettled = await settled(pass, pool, mask, pose);
    const of = { engine, photoreal, canvas, pass, mask, view: pose };
    const drawnFar = await hiddenMarksFrame(of, wireframe, farList, "drawn");
    const culledFar = await hiddenMarksFrame(of, wireframe, farList, "culled");
    const drawnAgain = await hiddenMarksFrame(of, wireframe, farList, "drawn");
    checks.check(
      "R10.T16.c over the image the marks a whole survey's ground hides, culled, draw the canvas they draw drawn, byte for byte, with none of the terrain's depth",
      farSettled.done &&
        culledFar.handedOver &&
        !culledFar.depthTested &&
        drawnFar.depthTested &&
        culledFar.marked === 0 &&
        drawnFar.marked === 0 &&
        drawnAgain.digest === drawnFar.digest &&
        culledFar.digest === drawnFar.digest,
      `settled ${String(farSettled.done)}; handed over ${String(culledFar.handedOver)}; culled: depth tested ${String(culledFar.depthTested)}, marked ${String(culledFar.marked)} px; drawn: depth tested ${String(drawnFar.depthTested)}, marked ${String(drawnFar.marked)} px; digests ${drawnFar.digest} drawn, ${culledFar.digest} culled, ${drawnAgain.digest} drawn again`,
    );
  } finally {
    canvas?.dispose();
    wireframe?.dispose();
    photoreal?.dispose();
    world.release();
  }
}

/**
 * A frame drawn as the renderer draws it by the visibility buffer with the two-pass occlusion (plan
 * R14, R14.T2.d and T3.d): `visibility`'s early ID raster into a visibility target drawn with the
 * scene's depth, `pyramid` built from that depth, then `late()`'s ID raster into the same IDs,
 * loading them and the depth, then the resolve's pass, loading the scene's colour and depth: its
 * resolve over the IDs, then `figures`, then its forward draws; read back, with whether a late
 * raster drew.
 */
async function drawnOccludedByIds(
  engine: RenderEngine,
  pose: Pose,
  figures: ReadonlyArray<DrawItem>,
  visibility: FrameVisibility,
  pyramid: DepthPyramid,
  late: () => ReadonlyArray<DrawItem>,
): Promise<SceneFrame> {
  const target = createSceneTarget(engine, "smoke occluded frame by IDs", VIEWPORT);
  let buffer: VisibilityBuffer | null = null;
  try {
    buffer = new VisibilityBuffer(engine, "smoke occluded frame by IDs", target, VIEWPORT);
    const depth = target.depth;
    if (depth === null) {
      throw new Error("the scene target has no depth");
    }
    const frame = poseFrame(pose);
    // The sky's pass clears the scene's colour and depth before the raster, as the renderer's does.
    target.render({ ...frame, label: PHOTOREAL_PASS_LABELS.bodies, draws: [] });
    buffer.target.render({ ...frame, label: VISIBILITY_RASTER_LABEL, draws: visibility.raster });
    pyramid.build(depth, pyramidProjectionOf(pose.camera.fovXRad, VIEWPORT));
    const lateDraws = late();
    if (lateDraws.length > 0) {
      buffer.target.render({
        ...frame,
        label: VISIBILITY_LATE_RASTER_LABEL,
        draws: lateDraws,
        colourLoad: "load",
      });
    }
    const ids = buffer.ids;
    target.render({
      ...frame,
      label: VISIBILITY_RESOLVE_LABEL,
      draws: [
        ...visibility.resolve.map((draw) => withVisibilityIds(draw, ids)),
        ...figures,
        ...visibility.forward,
      ],
      colourLoad: "load",
    });
    const [colour, depthBytes] = await Promise.all([
      engine.readTexture(target.colour),
      engine.readTexture(depth),
    ]);
    return {
      colour: halfTexels(colour),
      depth: new Float32Array(depthBytes),
      late: lateDraws.length > 0,
      byIds: true,
    };
  } finally {
    buffer?.dispose();
    target.dispose();
  }
}

/**
 * `pass`'s view `pose` by the visibility buffer in one ID raster and with the two-pass occlusion
 * (plan R14, R14.T2.d), each frame composed as the renderer composes it ({@link drawnByIds},
 * {@link drawnOccludedByIds}), from the same selection and residents, at the low setting's
 * geometry: in one raster, then with the occlusion at frames that each drop the view's visibility
 * and at frames that keep it; each the last of nine, the counters on, its forms made first. A frame
 * the pass gives no visibility for is drawn forward and says so.
 */
async function occlusionByIdsRun(
  engine: RenderEngine,
  figures: LitBodyRenderer,
  pass: TerrainPass,
  mask: CoverageMask,
  pose: Pose,
): Promise<OcclusionRun> {
  const geometry: GeometrySettings = { ...SETTINGS.low.geometry, shading: "visibility" };
  const kernel = await engine.createComputeAsync(DEPTH_PYRAMID_KERNEL);
  const pyramid = new DepthPyramid(engine, kernel, "occlusion by IDs smoke");
  const frameAt = async (occlusion: FrameOcclusion | null): Promise<SceneFrame> => {
    const frame = liveFrame(pass, mask, pose, performance.now(), [], occlusion ?? undefined);
    const visibility = frame.terrain.visibility();
    const meshes = figures.meshDraws(frame.plan);
    if (visibility === null) {
      const forward = await drawnScene(engine, pose, [...meshes, ...frame.terrainDraws]);
      return { colour: forward.colour, depth: forward.depth, late: false, byIds: false };
    }
    if (occlusion === null) {
      const scene = await drawnByIds(engine, pose, meshes, visibility);
      return { colour: scene.colour, depth: scene.depth, late: false, byIds: true };
    }
    return drawnOccludedByIds(engine, pose, meshes, visibility, pyramid, () =>
      frame.terrain.lateDraws(),
    );
  };
  const counted = async (cut: boolean | null): Promise<CountedFrame> => {
    const occlusionOf = (): FrameOcclusion | null =>
      cut === null ? null : { pyramid, fresh: pyramid.begin(VIEWPORT, cut) };
    let frame = await frameAt(occlusionOf());
    for (let round = 0; round < 8; round += 1) {
      // Each frame reads the counters that some frames before it answered: the last of nine.
      // oxlint-disable-next-line no-await-in-loop
      frame = await frameAt(occlusionOf());
    }
    return { frame, stats: pass.clusterStats(VIEW) };
  };
  pass.measureClusters(true);
  try {
    pass.setGeometry({ ...geometry, occlusion: "off" });
    // The shading's forms compile at the first frame that asks them, drawn forward meanwhile.
    await until(
      () => liveFrame(pass, mask, pose, performance.now()).terrain.visibility() !== null,
      ID_FORM_TIMEOUT_MS,
    );
    const one = await counted(null);
    pass.setGeometry({ ...geometry, occlusion: "hzb" });
    const cut = await counted(true);
    const kept = await counted(false);
    return { one, cut, kept, byIds: true };
  } finally {
    pyramid.dispose();
    engine.releaseCompute(kernel);
    pass.measureClusters(false);
    pass.setGeometry(LOW_AT_STRIDE_1);
  }
}

/**
 * Part 15's ridge check by the visibility buffer with the two-pass occlusion, both on (plan R14,
 * R14.T2.d; `R14.T2.d the two-pass occlusion by the visibility buffer over a ridge`), in a part of
 * its own (part 22): part 15's world made again ({@link partWorld}) and its ridge's pass on the low
 * setting (`ridged`), seen from 10 km up at 2° as part 15 sees it, streamed until nothing stands in;
 * then by IDs in one raster and with the occlusion, where it drops the visibility and where it keeps
 * it, byte for byte, each frame composed as the renderer composes it, whose own frames with both on
 * are part 23's ({@link checkVisibilityThroughRenderer}): the renderer's preparation took this part
 * to 239 s of its 360 s on a pod (2026-11-05).
 */
export async function checkOcclusionByIds(engine: RenderEngine, checks: Checks): Promise<void> {
  // Part 15's ridge across the view, its crest 11.7 km nearer than the datum along row 23.
  const graze = grazingPose((2 * Math.PI) / 180, 10_000, (5 * Math.PI) / 180);
  const ridgeEdge = [8, 32, 56].map((x) => datumOnRay(graze, x + 0.5, GRAZE_ROW + 0.5));
  const edgeMiddle = ridgeEdge[1];
  if (edgeMiddle === undefined) {
    throw new Error("the edge has three points");
  }
  const world = await partWorld(
    engine,
    "occlusion by IDs smoke",
    ridged(graze, add(graze.cameraM, edgeMiddle)),
  );
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  try {
    const { pool, mask, pass } = world;
    const ridgeNear = ridgeEdge.flatMap((p) => [
      add(graze.cameraM, p),
      add(graze.cameraM, scale(p, 1 - RIDGE_LEAD_M / norm(p))),
    ]);
    const ridgeSettled = await settled(pass, pool, mask, graze, ridgeNear);
    const ridgeStreamed = await settled(pass, pool, mask, graze, null, [], RIDGE_STREAM_MS);
    const overRidge = occlusionSummary(
      await occlusionByIdsRun(engine, renderer, pass, mask, graze),
    );
    checks.check(
      "R14.T2.d over a ridge the two-pass occlusion by the visibility buffer, composed as the renderer composes it, refuses the clusters the ridge hides and draws its one ID raster's frame, its colour and depth byte for byte, where it drops the visibility and where it keeps it",
      ridgeSettled.done && overRidge.same && overRidge.refused !== null && overRidge.refused > 0,
      `settled ${String(ridgeSettled.done)}, streamed on: ${ridgeStreamed.state}; ${overRidge.text}`,
    );
  } finally {
    renderer.dispose();
    world.release();
  }
}

/**
 * R14.T3.c's grounded craft (Design note 10; `R14.T3.c the ground under a grounded craft`), in a
 * part of its own: the frame check's world, workers and coverage mask made again, and one lit
 * pass on the low setting, its changes cut at their first draw, as the frame check's are.
 */
export async function checkStridesUnderCraft(engine: RenderEngine, checks: Checks): Promise<void> {
  const field = moonLikeFixture("first");
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const mask = new CoverageMask(engine, "strides under a craft smoke: coverage mask");
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
    mask.survey(change);
  });
  const passes: TerrainPass[] = [];
  const makePass = async (): Promise<TerrainPass> => {
    const hold = new LaneHold();
    const pass = new TerrainPass({
      engine,
      setting: "low",
      terrain: { ...TERRAIN_SETTINGS.low, cacheBytes: CACHE_BYTES },
      geometry: smokeGeometry("low"),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) => hold.wrap(pool.lane(bake)),
      survey,
    });
    pass.setReducedMotion(true);
    laneHolds.set(pass, hold);
    passes.push(pass);
    await pass.ready();
    return pass;
  };
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  try {
    field.blocks.forEach((block, n) => {
      if (n === 0) {
        pool.fieldInit(field.body, block);
      } else {
        pool.fieldChunk(field.body, block);
      }
    });
    const held = await until(
      () => pool.fieldBlocks(field.body)?.reported === field.blocks.length,
      FIELD_TIMEOUT_MS,
    );
    if (!held) {
      throw new Error("the workers did not take the fixture's blocks in time");
    }
    const bodies = PHOTOREAL_PASS_LABELS.bodies;
    const STRIDED: GeometrySettings = { ...LOW_AT_STRIDE_1, strides: "measured" };
    // R14.T3.c (Design note 10): a craft of 20 m grounded on the surveyed column, seen from 1.5 km
    // over it at 70° below the horizon through a field of 8°, every patch it sees its own bake.
    // Its ground with the camera's strides is the stride-1 ground, byte for byte, at every pixel
    // whose ground lies within half its held radius: the forced region at stride 1, and its
    // vertices' stride morph held at 0 there as the CDLOD morph is. Elsewhere the strides move
    // pixels.
    const foot = datumAt(OVER, 48, 20);
    const groundPass = await makePass();
    await settled(groundPass, pool, mask, grazingPose(RAD_70, 1_500, RAD_8, 48, 20), [foot.p]);
    const groundUnder = heldGroundUnder(MOON_LIKE_FIGURE, groundPass.heights);
    const craft: GroundContact = { positionM: groundUnder(foot.p).groundPointM, radiusM: 20 };
    // From 1.5 km over the craft's ground, looking at it, through a field of 8°.
    const overhead = poseLookingAt(craft.positionM, foot.nu, RAD_70, 1_500, RAD_8);
    const groundSettled = await settled(
      groundPass,
      pool,
      mask,
      overhead,
      null,
      [craft],
      CRAFT_TIMEOUT_MS,
    );
    const groundFrameBy = async (geometry: GeometrySettings): Promise<Float32Array> => {
      groundPass.setGeometry(geometry);
      const frame = liveFrame(groundPass, mask, overhead, performance.now(), [craft]);
      return drawn(engine, overhead, [
        { label: bodies, draws: [...renderer.meshDraws(frame.plan), ...frame.terrainDraws] },
      ]);
    };
    const groundAt1 = await groundFrameBy(LOW_AT_STRIDE_1);
    const groundStrided = await groundFrameBy(STRIDED);
    const heldM = heldRadiusM(craft, finestPatchSizeM(groundPass.planet));
    const craftRadiusM = norm(craft.positionM);
    let underCraft = 0;
    let underDiffering = 0;
    for (let y = 0; y < VIEWPORT.heightPx; y += 1) {
      for (let x = 0; x < VIEWPORT.widthPx; x += 1) {
        const ground = add(overhead.cameraM, datumOnRay(overhead, x + 0.5, y + 0.5, craftRadiusM));
        if (norm(sub(ground, craft.positionM)) > 0.5 * heldM) {
          continue;
        }
        underCraft += 1;
        const p = 4 * (y * VIEWPORT.widthPx + x);
        for (let c = 0; c < 4; c += 1) {
          if (groundAt1[p + c] !== groundStrided[p + c]) {
            underDiffering += 1;
            break;
          }
        }
      }
    }
    const groundChanges = differingTexels(groundAt1, groundStrided);
    checks.check(
      "R14.T3.c under a grounded craft the ground with the camera's strides is the stride-1 ground, byte for byte (Design note 10)",
      groundSettled.done && underCraft >= 16 && underDiffering === 0 && groundChanges.pixels > 0,
      `settled ${String(groundSettled.done)} (${groundSettled.state}); held radius ${heldM.toFixed(1)} m: ${String(underCraft)} pixels under half of it, ${String(underDiffering)} of them differing; ${String(groundChanges.pixels)} pixels of the frame changed; digests ${bytesDigest(groundAt1)} at stride 1, ${bytesDigest(groundStrided)} with strides`,
    );
  } finally {
    renderer.dispose();
    for (const pass of passes) {
      pass.dispose();
    }
    offChange();
    pool.terminate();
    mask.release();
  }
}

/** The rocks' pixels by IDs that must be within ⅓ stop of the forward frame's: T2.d's share. */
const ROCKS_WITHIN_SHARE = RESOLVE_WITHIN_SHARE;

/** The polls, 20 ms apart, over which the frame's rocks must hold their count: a second. */
const ROCKS_HELD_POLLS = 50;

/** How far from the craft's ground a finest bake takes the test mesh's rocks, m. */
const TEST_ROCKS_WITHIN_M = 40;

/** How far the test mesh's rocks stand above their patch's origin, m: clear of the patch's relief, so that the whole mesh is in view. */
const TEST_ROCKS_LIFT_M = 4;

/**
 * A lane's laying of each bake with a test mesh of rocks in place of a finest patch's own (plan
 * R14, R14.T5.e's "lit test mesh"): within {@link TEST_ROCKS_WITHIN_M} of `near` along the
 * ground, 12 rocks of 1 to 3 m over a 24 m square about the patch's origin, {@link TEST_ROCKS_LIFT_M} past the
 * origin's distance from the body's centre, seeded by its key, so that they cover far more of the view than the fixture's few small
 * rocks (some 0.02% of it); farther, none, so that the meshes the rocks' pool holds are the
 * view's (a patch's mesh of these is some 0.5 MB); any other bake as it is.
 */
function withTestRocks(near: Vec3): (bake: BakedPatch) => BakedPatch {
  return (bake) => {
    const layers = bake.layers;
    if (layers?.rocks === undefined) {
      return bake;
    }
    const { key, originM } = bake;
    const seed = (key.face * 7_919 + key.i * 104_729 + key.j) >>> 0;
    const rocks =
      // Apart along the ground, whatever the relief over the datum.
      norm(sub(normalise(originM), normalise(near))) * norm(near) <= TEST_ROCKS_WITHIN_M
        ? rocksAbout(seed, 12, normalise(originM), 24, norm(originM) + TEST_ROCKS_LIFT_M, [1, 3])
        : [];
    return { ...bake, layers: { ...layers, rocks: rockLayerFrom(rocks) } };
  };
}

/** `words`' bits, a word apiece; none for none. */
function bitsOf(words: Float32Array | Uint32Array | null): Uint32Array {
  return words === null
    ? new Uint32Array()
    : new Uint32Array(words.buffer, words.byteOffset, words.length);
}

/** Of two frames, how many of their colour, depth and ID words differ in any bit. */
function wordsApart(a: DrawnScene, b: DrawnScene): number {
  let apart = 0;
  for (const [x, y] of [
    [a.colour, b.colour],
    [a.depth, b.depth],
    [a.ids, b.ids],
  ] as const) {
    const [p, q] = [bitsOf(x), bitsOf(y)];
    apart += Math.abs(p.length - q.length);
    for (let k = 0; k < Math.min(p.length, q.length); k += 1) {
      apart += p[k] === q[k] ? 0 : 1;
    }
  }
  return apart;
}

/** A frame against its draws by their airless twins ({@link framesByTwins}). */
interface TwinFrames {
  readonly apart: number;
  readonly twinned: number;
  readonly names: ReadonlyArray<string>;
}

/** {@link TwinFrames} in words, for `what`'s frame; `null` for none drawn. */
function twinWords(what: string, twins: TwinFrames | null): string {
  return twins === null
    ? `${what}: no frame`
    : `${what}: ${String(twins.apart)} words apart, ${String(twins.twinned)} draws by ${twins.names.join(", ")}`;
}

/**
 * Plan R07's airless twins (perf-bodies-pass) of a frame's draws: drawn by `drawn` as written, and
 * again with each draw over the body's airless tables by its module's twin (`byAirlessTwins`), on
 * `engine`, the engine the page's wraps; the words apart, the draws a twin took, and the twins.
 */
async function framesByTwins(
  engine: RenderEngine,
  draws: ReadonlyArray<DrawItem>,
  drawFrame: (draws: ReadonlyArray<DrawItem>) => Promise<DrawnScene>,
): Promise<TwinFrames> {
  const twins = await byAirlessTwins(engine, draws);
  try {
    const written = await drawFrame(draws);
    const byTwins = await drawFrame(twins.draws);
    return { apart: wordsApart(written, byTwins), twinned: twins.twinned, names: twins.names };
  } finally {
    twins.release();
  }
}

/** Whether `draw` is a rock draw: the one kind that binds the rocks' pages. */
function isRockDraw(draw: DrawItem): boolean {
  return draw.storageBuffers?.["rockPages"] !== undefined;
}

/**
 * Plan R14, R14.T5.e's acceptance on the device (`R14.T5.e the rocks by the visibility buffer`), in
 * a part of its own (part 34): part 15's frame check's world made again ({@link partWorld}) with
 * the rocks, each finest bake's near the craft a test mesh of them ({@link withTestRocks}), a 20 m craft grounded
 * on the surveyed column and the camera 1.5 km from it, 70° above its horizon through a field of
 * half a degree, so that the rocks of its could-touch region, which holds the view, are drawn at
 * their finest cut on the low setting, some 0.2 m a pixel. Its frame by the visibility buffer, the rocks by their own ID raster and resolve in
 * their range after the terrain's, against the forward frame, from the same selection and
 * residents, at stride 1: the rocks' pixels within ⅓ stop, at least {@link ROCKS_WITHIN_SHARE} of
 * them, and the depth the same bytes.
 */
export async function checkRocksByIds(engine: RenderEngine, checks: Checks): Promise<void> {
  const foot = datumAt(OVER, 48, 20);
  const world = await partWorld(engine, "rocks by IDs smoke", withTestRocks(foot.p), {
    createBuilder: () => new InThreadRockPageBuilder(),
  });
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  try {
    const { pool, mask, pass } = world;
    pass.setGeometry(LOW_AT_STRIDE_1);
    const first = await settled(pass, pool, mask, grazingPose(RAD_70, 1_500, RAD_8, 48, 20), [
      foot.p,
    ]);
    const craft: GroundContact = {
      positionM: heldGroundUnder(MOON_LIKE_FIGURE, pass.heights)(foot.p).groundPointM,
      radiusM: 20,
    };
    // From 1.5 km, 70° above the craft's horizon, as R14.T3.c's check looks, through a field of
    // half a degree: some 0.2 m a pixel of the 64 × 48 frame there, its view within the craft's
    // region.
    const pose = poseLookingAt(craft.positionM, foot.nu, RAD_70, 1_500, RAD_1 / 2);
    const near = await settled(pass, pool, mask, pose, null, [craft], CRAFT_TIMEOUT_MS);
    // The rocks' meshes are built one by one after their patches land, and their forms compiled
    // at their first frame: the forward frame is taken once they draw and their count has held
    // for a second.
    let forwardFrame = liveFrame(pass, mask, pose, performance.now(), [craft]);
    let drawnCount = 0;
    let heldPolls = 0;
    await until(() => {
      forwardFrame = liveFrame(pass, mask, pose, performance.now(), [craft]);
      const count = drawnRocks.get(pass)?.rocks ?? 0;
      heldPolls = count > 0 && count === drawnCount ? heldPolls + 1 : 0;
      drawnCount = count;
      return forwardFrame.terrainDraws.some(isRockDraw) && heldPolls >= ROCKS_HELD_POLLS;
    }, ID_FORM_TIMEOUT_MS);
    const rockDraws = forwardFrame.terrainDraws.filter(isRockDraw);
    const forwardScene = await drawnScene(engine, pose, [
      ...renderer.meshDraws(forwardFrame.plan),
      ...forwardFrame.terrainDraws,
    ]);
    // The rocks alone, for the pixels judged: those a rock draws, by its meter class.
    const judged = await drawnScene(engine, pose, rockDraws);
    // Plan R07's airless twins (perf-bodies-pass): the forward frame's ground and rocks drawn again
    // on the engine the page's wraps, as written and by their modules' airless twins over the
    // Moon-like body's airless tables; the same bytes. The frame by IDs after it, as so.
    const inner = engine instanceof SourceTableEngine ? engine.inner : engine;
    const forwardTwins = await framesByTwins(inner, forwardFrame.terrainDraws, (draws) =>
      drawnScene(inner, pose, draws),
    );
    pass.setGeometry({ ...LOW_AT_STRIDE_1, shading: "visibility" });
    let idFrame = liveFrame(pass, mask, pose, performance.now(), [craft]);
    const rocksByIds = (): boolean =>
      idFrame.terrain.visibility()?.raster.some(isRockDraw) === true;
    await until(() => {
      idFrame = liveFrame(pass, mask, pose, performance.now(), [craft]);
      return rocksByIds();
    }, ID_FORM_TIMEOUT_MS);
    const byIds = idFrame.terrain.visibility();
    const idScene =
      byIds === null || !rocksByIds()
        ? null
        : await drawnByIds(engine, pose, renderer.meshDraws(idFrame.plan), byIds);
    const idTwins =
      byIds === null || idScene === null
        ? null
        : await framesByTwins(inner, [...byIds.resolve, ...byIds.forward], (draws) =>
            drawnByIds(inner, pose, [], {
              ...byIds,
              resolve: draws.slice(0, byIds.resolve.length),
              forward: draws.slice(byIds.resolve.length),
            }),
          );
    pass.setGeometry(LOW_AT_STRIDE_1);
    const apart =
      idScene === null ? null : stopsApart(forwardScene.colour, idScene.colour, judged.colour);
    const depthSame =
      idScene !== null && bytesDigest(idScene.depth) === bytesDigest(forwardScene.depth);
    const rockRaster = byIds?.raster.filter(isRockDraw).length ?? 0;
    const rockResolves = byIds?.resolve.filter(isRockDraw).length ?? 0;
    const forwardRocks = byIds?.forward.filter(isRockDraw).length ?? 0;
    checks.check(
      "R14.T5.e the rocks by the visibility buffer, their own ID raster and resolve in their range after the terrain's, draw their forward frame: at least 99.5% of their pixels within ⅓ stop, the depth byte for byte",
      near.done &&
        rockDraws.length > 0 &&
        apart !== null &&
        apart.terrain > 100 &&
        apart.within >= ROCKS_WITHIN_SHARE * apart.terrain &&
        depthSame &&
        rockResolves === 1 &&
        forwardRocks === 0,
      apart === null
        ? `no frame of rocks by IDs (settled ${String(near.done)}: ${near.state}; ${String(rockDraws.length)} rock draws forward, the last frame's rocks ${JSON.stringify(drawnRocks.get(pass) ?? null)}; the ground first ${first.state})`
        : `settled ${String(near.done)}; ${String(drawnCount)} rocks in ${JSON.stringify(drawnRocks.get(pass) ?? null)}; ${String(rockDraws.length)} rock draws forward, by IDs ${String(rockRaster)} raster, ${String(rockResolves)} resolve, ${String(forwardRocks)} forward; rocks ${String(apart.terrain)} px: ${String(apart.within)} within ⅓ stop (${((100 * apart.within) / apart.terrain).toFixed(3)}%), ${String(apart.differing)} differing at all, the largest ${apart.largestStops.toFixed(4)} stops; the depth ${depthSame ? "the same bytes" : "differs"}; digests ${bytesDigest(forwardScene.colour)} forward, ${idScene === null ? "—" : bytesDigest(idScene.colour)} by IDs`,
    );
    checks.check(
      "plan R07: the ground and the rocks drawn by their airless twins draw their modules' bytes, forward and by the visibility buffer",
      forwardTwins.apart === 0 &&
        forwardTwins.names.includes("rock-lit (airless)") &&
        idTwins !== null &&
        idTwins.apart === 0 &&
        idTwins.names.includes("rock-resolve (airless)"),
      `${twinWords("forward", forwardTwins)}; ${twinWords("by IDs", idTwins)}`,
    );
  } finally {
    renderer.dispose();
    world.release();
  }
}

/** What {@link checkScatterThroughPass} found of one setting's pass. */
interface ScatterRun {
  readonly done: boolean;
  readonly made: boolean;
  readonly draws: number;
  readonly pebbles: number;
  readonly last: boolean;
  readonly placed: number;
  readonly decorated: boolean;
  /**
   * The frame against its draws by their airless twins (plan R07, perf-bodies-pass), where it drew
   * pebbles; `null` where it drew none.
   */
  readonly twins: TwinFrames | null;
}

/** A {@link ScatterRun} as the check's details state it. */
function scatterRunText(name: string, r: ScatterRun): string {
  return `${name}: settled ${String(r.done)}, ${String(r.draws)} draws, scatter ${r.made ? "made" : "none"}, ${String(r.pebbles)} pebble draws${r.last ? " last" : ""}, ${String(r.placed)} placed, decorated ${String(r.decorated)}`;
}

/**
 * Plan R11's decorative scatter through a lit pass (R11.T6.a; test-render's `scatter` part): part 15's
 * world on the high setting, its bakes wholly on the datum, the camera 1.5 m over a surveyed point
 * of it looking 30° down, 0.6 rad across, its view stepped and drawn by the pass itself (no plan
 * hands a body over from 1.5 m: the frame checks' bodies stand on the equatorial sphere's limb).
 * Once its selection has streamed with nothing missing, the pass's view-frame draws the pebbles
 * after its own draws, has placed some, and states its decoration (`TerrainViewFrame.decorated`);
 * the low setting's pass, given the same handles and settled, makes no scatter and states none.
 * The high frame's ground and pebbles are drawn again on the engine the page's wraps, as written
 * and by their modules' airless twins over the Moon-like body's airless tables (plan R07,
 * perf-bodies-pass): the same bytes, the pebbles' twin among those drawn.
 */
export async function checkScatterThroughPass(engine: RenderEngine, checks: Checks): Promise<void> {
  const kernels = new ScatterKernelSet(engine, TERRAIN_SETTINGS.high.vertexPath);
  const { p, nu } = datumAt(OVER, 32, 32);
  const pose = poseLookingAt(p, nu, Math.PI / 6, 3, 0.6);
  const view: TerrainView = {
    rotation: IDENTITY_ROTATION,
    cameraM: pose.cameraM,
    orientation: pose.camera.orientation,
    fovXRad: pose.camera.fovXRad,
    viewport: VIEWPORT,
  };
  const run = async (setting: "high" | "low"): Promise<ScatterRun> => {
    const world = await partWorld(
      engine,
      `scatter ${setting}`,
      whollyOnTheDatum,
      null,
      setting,
      kernels,
    );
    const { pass, pool } = world;
    try {
      const step = (): LockstepStep<TerrainViewFrame> => {
        pass.step({
          views: [{ id: VIEW, view, tauPx: handoverTauPx("photorealistic", setting), weight: 1 }],
          grounded: [],
        });
        const frame = pass.drawFor(VIEW, {
          view,
          sunDirectionBodyFixed: pose.sun,
          sunIlluminanceLx: [1.3e5, 1.3e5, 1.3e5],
          exposureScale: EXPOSURE,
          nowMs: performance.now(),
          // The classes' edges shaped, so that the pebbles' ground takes them on the device as the
          // terrain's does (lane fix-jagged-biome-edges).
          edgeWeight: 1,
        });
        const drawSet = pass.lastStep?.drawSet;
        const material = kernels.kernels?.material;
        // Streamed far enough: on high once the pebbles draw over a selection with nothing
        // missing (its far stand-ins may stream on past the check's time), on low once settled.
        const far =
          setting === "high"
            ? frame.draws.some((draw) => draw.material === material)
            : drawSet?.standingIn === 0 && pass.refining === 0;
        return {
          done: frame.draws.length > 0 && drawSet !== undefined && drawSet.missing === 0 && far,
          frame,
          drawSet,
          resting: pass.bandsAtTarget(VIEW),
        };
      };
      const streamed = (): boolean =>
        pool.queuedCount === 0 &&
        pool.inFlightCount === 0 &&
        pool.waitingCount === 0 &&
        pass.refining === 0;
      const hold = laneHolds.get(pass);
      hold?.release();
      const { done, frame } = await settleInLockstep(step, streamed, STREAM_TIMEOUT_MS);
      hold?.hold();
      const material = kernels.kernels?.material;
      const scatter = pass.scatter;
      const pebbles = frame.draws.filter((draw) => draw.material === material).length;
      // Plan R07's airless twins: the frame drawn again as written and by its modules' twins.
      const inner = engine instanceof SourceTableEngine ? engine.inner : engine;
      const twins =
        pebbles === 0
          ? null
          : await framesByTwins(inner, frame.draws, (draws) => drawnScene(inner, pose, draws));
      const placed =
        scatter === null
          ? 0
          : Math.min(
              new Uint32Array(await engine.readBuffer(scatter.path.count, "tolerance"))[0] ?? 0,
              scatter.path.capacity,
            );
      return {
        done,
        made: scatter !== null,
        draws: frame.draws.length,
        pebbles,
        last: frame.draws.at(-1)?.material === material,
        placed,
        decorated: frame.decorated,
        twins,
      };
    } finally {
      world.release();
    }
  };
  try {
    if (!(await kernels.ready)) {
      checks.check("R11.T6.a a lit pass's decorative scatter", false, "its handles were refused");
      return;
    }
    // In order: each world streams and is let go before the next's workers start.
    const high = await run("high");
    const low = await run("low");
    checks.check(
      "R11.T6.a a lit pass on high scatters pebbles over its finest patches at the surface, drawn after the terrain's draws, and states its decoration; on low none",
      high.done &&
        high.made &&
        high.pebbles > 0 &&
        high.last &&
        high.placed > 0 &&
        high.decorated &&
        low.done &&
        !low.made &&
        low.pebbles === 0 &&
        !low.decorated,
      `${scatterRunText("high", high)}; ${scatterRunText("low", low)}`,
    );
    const twin = `${kernels.kernels?.material.name ?? "scatter-pebbles"} (airless)`;
    checks.check(
      "plan R07: a lit pass's ground and pebbles drawn by their airless twins draw their modules' bytes",
      high.twins !== null && high.twins.apart === 0 && high.twins.names.includes(twin),
      twinWords("high", high.twins),
    );
  } finally {
    kernels.dispose();
  }
}

/** The catalogue's specs by name, the still forms' by the material they stand for. */
const DECORATION_CATALOGUE: ReadonlyMap<string, WgslMaterialSpec> = new Map(
  WGSL_CATALOGUE.flatMap((entry) =>
    entry.kind === "material" ? [[entry.spec.name, entry.spec] as const] : [],
  ),
);

/** The spec of a drawn material `name`, a still form's by its material's (`stillMaterialSpec`). */
function drawnSpecOf(name: string): WgslMaterialSpec | undefined {
  const still = name.endsWith("-still");
  const spec = DECORATION_CATALOGUE.get(still ? name.slice(0, -"-still".length) : name);
  return spec === undefined ? undefined : still ? stillMaterialSpec(spec) : spec;
}

/** How many of two frames' colour texels differ in any bit. */
function colourApart(a: DrawnScene, b: DrawnScene): number {
  const [p, q] = [bitsOf(a.colour), bitsOf(b.colour)];
  let apart = Math.abs(p.length - q.length);
  for (let k = 0; k < Math.min(p.length, q.length); k += 1) {
    apart += p[k] === q[k] ? 0 : 1;
  }
  return apart;
}

/** Whether two frames' depths are the same bits. */
function sameDepth(a: DrawnScene | null, b: DrawnScene | null): boolean {
  if (a === null || b === null) {
    return false;
  }
  const [p, q] = [bitsOf(a.depth), bitsOf(b.depth)];
  return p.length === q.length && p.every((x, k) => x === q[k]);
}

/**
 * `draws` with each decorated form's draw drawn by its plain form, made once on `engine` (the engine
 * the page's wraps) for the scene's target: the frame with its decoration withheld, to draw against
 * the plain module's (plan R11, R11.T2.b).
 */
async function byPlainForms(
  engine: RenderEngine,
  draws: ReadonlyArray<DrawItem>,
): Promise<{ readonly draws: ReadonlyArray<DrawItem>; readonly release: () => void }> {
  const made = new Map<string, MaterialHandle>();
  const swapped: DrawItem[] = [];
  for (const draw of draws) {
    const name = draw.material.name.replace("-decorated", "");
    const spec = name === draw.material.name ? undefined : drawnSpecOf(name);
    if (spec === undefined) {
      swapped.push(draw);
      continue;
    }
    let material = made.get(spec.name);
    if (material === undefined) {
      // Each plain form once, in the draws' order.
      // oxlint-disable-next-line no-await-in-loop
      material = await engine.createMaterialAsync(spec, ["rgba16float"], [draw.mesh]);
      made.set(spec.name, material);
    }
    swapped.push({ ...draw, material });
  }
  return {
    draws: swapped,
    release: () => {
      for (const material of made.values()) {
        engine.releaseMaterial(material);
      }
    },
  };
}

/** Whether a drawn material is a form of the lit terrain. */
function isLitForm(form: string): boolean {
  return form.startsWith("terrain-lit");
}

/**
 * Plan R11's decoration on the terrain through a lit pass (R11.T2.b; test-render's `decoration`
 * part): part 15's world on the high setting, its bakes wholly on the datum, by a pass that
 * compiles its decorated forms, the workers asked for the body's scars and winds as the session
 * asks them, streamed as the rocks' frame is ({@link checkRocksByIds}: from 1.5 km over a surveyed
 * point through a field of 8°, then of half a degree), drawn through the frame's terrain as the
 * renderer draws it. Its frame's ground by its decorated forms, stating its decoration, every
 * texel finite and some moved by it; its depth the same bits with decoration withheld (the
 * frame-rate floor's step) and by the plain forms (decoration never moves a vertex); withheld, the
 * plain forms' bytes; drawn again by its airless twins, the same bytes. The plain forms and the low
 * setting draw none, which the unit tests hold (`terrainDecoration.test.ts`, `sessionPasses.test.ts`).
 */
export async function checkDecorationThroughPass(
  engine: RenderEngine,
  checks: Checks,
): Promise<void> {
  // The world's generated detail sets (R11.T2.c), from its first patch on: a lunar body's.
  const kernels = DetailKernelSet.forSetting(SETTINGS.high, engine);
  if (kernels === null) {
    checks.check("R11.T2.b the decoration through a lit pass", false, "no detail kernels");
    return;
  }
  try {
    if (!(await kernels.ready)) {
      checks.check("R11.T2.b the decoration through a lit pass", false, "no detail kernels");
      return;
    }
    await decorationThroughPass(engine, checks, kernels);
  } finally {
    kernels.dispose();
  }
}

/** {@link checkDecorationThroughPass}'s world and checks, over the detail sets' `kernels`. */
async function decorationThroughPass(
  engine: RenderEngine,
  checks: Checks,
  kernels: DetailKernelSet,
): Promise<void> {
  const inner = engine instanceof SourceTableEngine ? engine.inner : engine;
  // From 1.5 km, 70° above the ground's horizon, through a field of half a degree, as the rocks'
  // frame looks (`checkRocksByIds`): some 0.2 m a pixel of the 64 × 48 frame, within the lattice's
  // reach, its cells spanning two pixels and more.
  const target = datumAt(OVER, 32, 32);
  const pose = poseLookingAt(target.p, target.nu, RAD_70, 1_500, RAD_1 / 2);
  const fixture = moonLikeFixture("first");
  const radiusM = MOON_LIKE.equatorialRadiusM;
  const level = decorationLevel(radiusM, bandLimitM());
  const world = await partWorld(
    engine,
    "decoration high",
    whollyOnTheDatum,
    null,
    "high",
    undefined,
    { surfacePressurePa: 0, months: 1, seasonEccentricity: 0 },
    {
      kernels,
      body: {
        seed: decorationSeed(fixture.seed),
        radiusM,
        level,
        startLevel: 0,
        surfacePressurePa: 0,
        surfaceAgeGyr: 3.8,
        maturity: 0.7,
        feoByEntry: [],
        surfaceGravityMps2: 1.62,
      },
    },
  );
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  const started = performance.now();
  try {
    const { pass, pool, mask } = world;
    // The body's scars and winds, as the session asks the workers for them (R11.T2.b).
    const coarsestCellM = largestCellM(radiusM, level - SCAR_LEVEL_OFFSET);
    const answer = await pool.decorationBody(fixture.body, scarDiametersM(coarsestCellM));
    if (answer !== null) {
      pass.setDecorationBody({
        scarShares: scarSharesAt(answer.cumulativePerKm2, coarsestCellM),
        windSpeedsMps: answer.windSpeedsMps,
      });
    }
    pass.setDecorationSeason(0);
    await settled(pass, pool, mask, grazingPose(RAD_70, 1_500, RAD_8, 32, 32), [target.p]);
    const near = await settled(pass, pool, mask, pose, null, [], CRAFT_TIMEOUT_MS);
    const drawFrame = (draws: ReadonlyArray<DrawItem>): Promise<DrawnScene> =>
      drawnScene(inner, pose, draws);
    const frameAt = (floorStepped: boolean): LiveFrame =>
      liveFrame(pass, mask, pose, performance.now(), [], undefined, floorStepped);
    // The lattice alone first, then the sets generated, a layer a step, and drawn with it.
    const latticeFrame = frameAt(false);
    const lattice = await drawFrame([
      ...renderer.meshDraws(latticeFrame.plan),
      ...latticeFrame.terrainDraws,
    ]);
    for (let k = 0; k < 16; k += 1) {
      if (!pass.stepDetailSets()) {
        break;
      }
    }
    const layers = pass.detailSets?.layers.length ?? 0;
    const lit = frameAt(false);
    const decorated = lit.terrain.decorated;
    const forms = lit.terrainDraws.map((draw) => draw.material.name);
    const meshes = renderer.meshDraws(lit.plan);
    const scene = await drawFrame([...meshes, ...lit.terrainDraws]);
    const shed = frameAt(true);
    const withheld = await drawFrame([...renderer.meshDraws(shed.plan), ...shed.terrainDraws]);
    const swapped = await byPlainForms(inner, shed.terrainDraws);
    let plain: DrawnScene;
    try {
      plain = await drawFrame([...renderer.meshDraws(shed.plan), ...swapped.draws]);
    } finally {
      swapped.release();
    }
    const twins = await framesByTwins(inner, lit.terrainDraws, drawFrame);
    const bySets = colourApart(scene, lattice);
    const litForms = forms.filter(isLitForm);
    const decorationCode = forms.some(
      (form) => drawnSpecOf(form)?.fragmentWgsl.includes("fn decorate(") === true,
    );
    checks.check(
      "R11.T2.b a lit pass on high draws its ground by its decorated forms at the surface and states its decoration",
      near.done &&
        pass.decoration !== null &&
        litForms.length > 0 &&
        litForms.every((form) => form.includes("-decorated")) &&
        decorated &&
        decorationCode &&
        !shed.terrain.decorated,
      `settled ${String(near.done)} (${near.state}); forms ${[...new Set(forms)].join(", ")}; decorated ${String(decorated)}, with the floor's step ${String(shed.terrain.decorated)}; ${((performance.now() - started) / 1_000).toFixed(1)} s`,
    );
    const finite = scene.colour.every(Number.isFinite);
    const moved = colourApart(scene, withheld);
    const litValues = scene.colour.filter((x, k) => k % 4 !== 3 && x > 0).length;
    checks.check(
      "R11.T2.b every texel of the decorated frame is finite, and its decoration moves some",
      finite && moved > 0 && litValues > 0,
      `finite ${String(finite)}; ${String(litValues)} lit colour values; ${String(moved)} colour words moved by the decoration; digests ${bytesDigest(scene.colour)} decorated, ${bytesDigest(withheld.colour)} withheld`,
    );
    checks.check(
      "R11.T2.b the world's detail sets drawn on the lattice move the ground's texels, every one finite",
      layers > 0 && bySets > 0 && finite,
      `${String(layers)} layers generated; ${String(bySets)} colour words moved by them`,
    );
    checks.check(
      "R11.T2.b decoration never moves a vertex: the decorated frame's depth, its depth with decoration withheld and by the plain forms, bit for bit",
      sameDepth(scene, withheld) &&
        sameDepth(withheld, plain) &&
        sameDepth(scene, lattice) &&
        new Set(scene.depth).size > 1,
      `with decoration withheld ${String(sameDepth(scene, withheld))}, by the plain forms ${String(sameDepth(withheld, plain))}; ${String(new Set(scene.depth).size)} depths`,
    );
    const plainApart = wordsApart(withheld, plain);
    checks.check(
      "R11.T2.b the decorated forms with decoration withheld (the frame-rate floor's step) draw the plain forms' bytes",
      plainApart === 0,
      `${String(plainApart)} words apart`,
    );
    checks.check(
      "plan R07: a lit pass's decorated ground drawn by its airless twins draws its modules' bytes",
      twins.apart === 0 && twins.names.some((name) => name.includes("-decorated")),
      twinWords("high", twins),
    );
  } finally {
    renderer.dispose();
    world.release();
  }
}
