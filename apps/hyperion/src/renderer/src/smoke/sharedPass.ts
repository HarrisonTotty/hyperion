/**
 * The smoke harness's shared-pass check (plan R10, R10.T16.b, `R10.T16 the shared pass`): one lit
 * terrain pass over the Moon-like fixture's survey, shared by two views, on the real device, as
 * `VIEW`'s terrain session runs it.
 *
 * @remarks
 * The world is `hyperion_surface`'s Moon-like synthetic world, both its payloads' blocks
 * (`tests/golden/worker/moon_like.golden`), taken by a pool of two height workers made without
 * bake settings, as the session's is; each pass bakes through a lane of it, its selection reading
 * the survey the blocks brought. On an engine of its own, so that its forced device loss leaves the
 * page's other groups alone, it checks:
 *
 * - three passes made, drawn and disposed leave the engine's allocation tally, its bytes by
 *   category, where it stood before the first (decision-r10-t16-contracts §1);
 * - two views of one pass, from two poses over the survey, each draw a finite frame holding the
 *   terrain at its pose;
 * - after the device is destroyed while the pass streams, the terrain returns, baked through a new
 *   lane of the same pool: no worker is made again and no block is posted again.
 *
 * A buffer or texture beyond the device's limits, or a write outside one, raises an uncaptured
 * validation error, which the harness's main process counts against the run.
 *
 * Beside it, on the page's own engine, whose variant decides the capability path, the high
 * setting's shadow cascades (plan R10, R10.T9.b; decision-r10-t9b-design D2): one high-setting
 * pass with cascades of its own streams a view 40 m over the floor of a crater of the fixture's,
 * some 1.5 km across and 150 m deep, looking south-east 20° below the horizon, the sun 12° up in
 * the east behind its east rim, and draws one frame with its body taking the cascades. It checks
 * that the four caster passes are drawn at w > 0, the nearest with the terrain's draw, on the path
 * the device's `depth-clip-control` gives (logged: unclipped, or pulled back); that `shadows` holds
 * 67,108,864 B while the set lives and its figure from before once it is let go; and that the frame
 * is finite at every texel, darker than the same draw at w = 0 at some and nowhere brighter, since
 * the minimum never brightens. Fitted to the disc's top edge (decision-r10-t9b-penumbra), the
 * cascades darken only where the horizon map still sees part of the disc that they see hidden:
 * here a band along the edge of the rim's shadow across the floor, 119 of 2,294 terrain texels
 * darker, 29 of them by more than half, on SwiftShader, both variants (2026-11-04); over flat
 * ground, looking west away from the sun, none were. Then plan R14's levers against the way back
 * (T1–T1.d), and the far cascades at a rate of 4 against every frame over four frames flown at
 * R05's descent's 300 m/s under a setting sun (T6.b): the passes each frame renders, every
 * surface of every frame's far maps held within a texel, the frame within a third of a stop at
 * 99.5% of its terrain texels, and its acne unchanged; its caster triangles by frame logged. And the
 * cascades re-rendered only when they change (T6.a): a still camera's next frame with time paused
 * renders none, its frame and layers the frame before's byte for byte; and the passes each frame
 * renders over that flight and a hover at its end, with time stopped and running: the near cascades
 * every frame of the flight, and hovering with time stopped none, each far one at most once more.
 * And, in a named part of its own, R11's rocks cast into the cascades on the cluster cull
 * (R14.T6.c; {@link checkMeshCasters}).
 */

import { withTemplateCurve } from "../view/appearance/phase";
import type { Quaternion } from "../view/camera/pose";
import { viewRotation4 } from "../view/camera/projection";
import { quaternionFromRows } from "../view/camera/quaternion";
import { viewId } from "../view/camera/state";
import { IDENTITY_ROTATION } from "../view/coords/rotation";
import { BUFFER_USAGE } from "../view/engine/gpuFlags";
import type { KernelPair } from "../view/engine/kernels";
import type { DrawItem, MaterialHandle, RenderEngine, TextureHandle } from "../view/engine/types";
import { annulusEdges } from "../view/lighting/annuli";
import type { ClusterPassStats } from "../view/clusters/stats";
import { withVisibilityIds } from "../view/clusters/resolve";
import {
  VISIBILITY_RASTER_LABEL,
  VISIBILITY_RESOLVE_LABEL,
  VisibilityBuffer,
} from "../view/clusters/visibility";
import {
  GEOMETRY_BEFORE_R14,
  type GeometrySettings,
  SETTINGS,
  TERRAIN_SETTINGS,
} from "../view/quality/qualitySetting";
import { LIT_PATCH_INDICES } from "../view/terrain/gpu/resources";
import { vertexDir } from "../view/terrain/cube";
import { allocationTally } from "../view/terrain/gpu/allocationTally";
import type { PatchKey } from "../view/terrain/patchKey";
import { planetGeometry, spheroidNormal, surfacePoint } from "../view/terrain/planet";
import {
  CASCADE_BYTES,
  CASCADE_MEMORY_CATEGORY,
  FAR_CASCADE_SUN_SHARE,
} from "../view/terrain/shadows/cascades";
import { TerrainShadows } from "../view/terrain/shadows/terrainShadows";
import { SurveyedCells } from "../view/terrain/surveyLookup";
import type { TerrainLighting } from "../view/terrain/terrainMaterial";
import {
  TerrainPass,
  type TerrainPassView,
  type TerrainPool,
  type TerrainView,
  type TerrainVisibility,
  type TerrainViewFrame,
} from "../view/terrain/terrainPass";
import type { BakedPatch } from "../view/terrain/workers/messages";
import { HeightWorkerPool, type HeightWorkerLane } from "../view/terrain/workers/pool";
import type { GroundContact } from "../view/terrain/grounded";
import { InThreadRockPageBuilder } from "../view/clusters/meshPageProducer";
import { ROCK_CASCADE_PASS } from "../view/surface/scatter/rockDraw";
import {
  ROCK_LIT_MATERIAL,
  ROCK_PROBE_LOWER_MARK,
  ROCK_PROBE_MARK,
  rockProbeMaterialSpec,
} from "../view/surface/scatter/rockMaterial";
import { rockLayerFrom } from "../test/rockFixtures";
import { moonLikeFixture } from "../test/moonLikeFixture";
import type { CapturedImage } from "./atmosphere";
import { againstUnshadowed, NEVER_BRIGHTER } from "./cascadeDarkening";
import { type CasterRock, casterRockPlan, layCasterRocks, sunSideShadowed } from "./casterRocks";
import { bytesDigest, type Checks, halfTexels, pause, projection } from "./harness";
import {
  beyondThirdStop,
  captureOf,
  captureScale,
  isTerrain,
  luminanceAt,
  maskOf,
  stopsApart,
} from "./leverCaptures";
import { MOON_LIKE } from "./litTerrain";
import { smokeGeometry } from "./geometry";
import { LaneHold, settleInLockstep } from "./lockstep";
import { CATEGORIES } from "./tallyCategories";

/** Each view's frame, pixels. */
const FRAME = { widthPx: 64, heightPx: 48 } as const;

/** The horizontal field of view `projection` draws at: 2 atan(aspect), its x scale 1 ÷ aspect. */
const FOV_X_RAD = 2 * Math.atan(FRAME.widthPx / FRAME.heightPx);

/** The passes' cache budget, 32 MiB: a few hundred lit slots, as the lit-terrain check takes. */
const CACHE_BYTES = 2 ** 25;

/** How long the workers may take over the field, and a pass over its streaming, milliseconds. */
const FIELD_TIMEOUT_MS = 60_000;
const STREAM_TIMEOUT_MS = 90_000;

/** How long the engine may take to rebuild after its device is destroyed, milliseconds. */
const RESTORE_TIMEOUT_MS = 10_000;

/** The patch the views look at: level 7 over the first survey's cells of face +y. */
const CENTRE: PatchKey = { face: 1, level: 7, i: 45, j: 45 };

interface Xyz {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function vector([x, y, z]: readonly [number, number, number]): Xyz {
  return { x, y, z };
}

function cross(a: Xyz, b: Xyz): Xyz {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}

function along(a: Xyz, ka: number, b: Xyz, kb: number): Xyz {
  return { x: a.x * ka + b.x * kb, y: a.y * ka + b.y * kb, z: a.z * ka + b.z * kb };
}

function unit(v: Xyz): Xyz {
  const n = Math.hypot(v.x, v.y, v.z);
  return { x: v.x / n, y: v.y / n, z: v.z / n };
}

/** The datum's normal and its east, over the centre patch. */
function frameOverCentre(): { readonly nu: Xyz; readonly east: Xyz; readonly north: Xyz } {
  const dir = vertexDir(CENTRE, 32, 32);
  const nu = vector(spheroidNormal(MOON_LIKE_FIGURE, dir));
  const reference = Math.abs(nu.z) > 0.9 ? { x: 1, y: 0, z: 0 } : { x: 0, y: 0, z: 1 };
  const east = unit(cross(reference, nu));
  return { nu, east, north: cross(nu, east) };
}

/** The Moon-like figure, with no pole known: selection reads none. */
const MOON_LIKE_FIGURE = { ...MOON_LIKE, pole: null };

/**
 * A view `heightM` above the centre patch, looking `depressionDeg` below the horizon towards a
 * heading `headingDeg` east of north; the body does not turn, so its axes are the view's.
 */
function viewOver(heightM: number, depressionDeg: number, headingDeg: number): TerrainView {
  const dir = vertexDir(CENTRE, 32, 32);
  return viewFrom(vector(surfacePoint(MOON_LIKE_FIGURE, dir, heightM)), depressionDeg, headingDeg);
}

/**
 * A view from `camera`, body-fixed, looking `depressionDeg` below the centre patch's horizon
 * towards a heading `headingDeg` east of north.
 */
function viewFrom(camera: Xyz, depressionDeg: number, headingDeg: number): TerrainView {
  const { nu, east, north } = frameOverCentre();
  const h = (headingDeg * Math.PI) / 180;
  const ahead = along(north, Math.cos(h), east, Math.sin(h));
  const d = (depressionDeg * Math.PI) / 180;
  const forward = along(ahead, Math.cos(d), nu, -Math.sin(d));
  const up = along(ahead, Math.sin(d), nu, Math.cos(d));
  const right = cross(forward, up);
  const orientation: Quaternion = quaternionFromRows([
    { x: right.x, y: up.x, z: -forward.x },
    { x: right.y, y: up.y, z: -forward.y },
    { x: right.z, y: up.z, z: -forward.z },
  ]);
  return {
    rotation: IDENTITY_ROTATION,
    cameraM: camera,
    orientation,
    fovXRad: FOV_X_RAD,
    viewport: FRAME,
  };
}

/**
 * The views' lights: a Sun-like star `elevationRad` above the centre patch's horizon towards the
 * east, 40° from the zenith by default, at 1 au (IAU 2012 B2's 1.495978707 × 10¹¹ m) with the
 * Sun's nominal radius (IAU 2015 B3's 6.957 × 10⁸ m) and about the Sun's illuminance at 1 au,
 * relative to the centre ÷ a, body-fixed, as the lit-terrain check's.
 */
function lighting(elevationRad = Math.PI / 2 - 0.7): TerrainLighting {
  const a = MOON_LIKE.equatorialRadiusM;
  const { nu, east } = frameOverCentre();
  const annuli = annulusEdges(0.6, 0.2, 2);
  return {
    lights: [
      {
        direction: unit(along(nu, Math.sin(elevationRad), east, Math.cos(elevationRad))),
        distance: 1.495978707e11 / a,
        radius: 6.957e8 / a,
        illuminance: [1.3e5, 1.25e5, 1.2e5],
        annuli: [annuli, annuli, annuli],
      },
    ],
    occluders: [],
    secondaries: [],
    elsewhere: withTemplateCurve({
      a: [0.11, 0.11, 0.11],
      lommelSeeligerShare: 1,
      template: "moon",
      phaseExponent: [1, 1, 1],
    }),
    exposureScale: 1e-4,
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

/** One view's frame drawn and read back. */
interface Drawn {
  readonly finite: boolean;
  /** The share of the frame the terrain covers. */
  readonly cover: number;
  /** Its texels' fingerprint ({@link bytesDigest}). */
  readonly digest: string;
}

/** Draws `frame`'s draw from `view` into a frame of its own and reads it back. */
async function drawView(
  engine: RenderEngine,
  name: string,
  view: TerrainView,
  frame: TerrainViewFrame,
): Promise<Drawn> {
  const target = engine.createRenderTarget({
    name,
    size: FRAME,
    format: "rgba16float",
    mips: 1,
    depth: true,
    category: "render-targets",
  });
  try {
    target.render({
      label: name,
      viewRotation: viewRotation4(view.orientation),
      projection: projection(FRAME.widthPx / FRAME.heightPx),
      draws: frame.draws,
      postProcesses: [],
    });
    const texels = halfTexels(await engine.readTexture(target.colour));
    let terrain = 0;
    for (let p = 0; p < FRAME.widthPx * FRAME.heightPx; p += 1) {
      // The meter class: 2 lit by a star, 3 unlit (R07's `METER_CLASS`).
      const meter = texels[4 * p + 3];
      if (meter === 2 || meter === 3) {
        terrain += 1;
      }
    }
    return {
      finite: texels.every(Number.isFinite),
      cover: terrain / (FRAME.widthPx * FRAME.heightPx),
      digest: bytesDigest(texels),
    };
  } finally {
    target.dispose();
  }
}

/**
 * Whether every bake `pool` was asked for has landed in `pass`: none queued, in flight or waiting
 * for its field, and no draft refining (`lockstep.ts`).
 */
function streamedAll(pool: HeightWorkerPool, pass: TerrainPass): boolean {
  return (
    pool.queuedCount === 0 &&
    pool.inFlightCount === 0 &&
    pool.waitingCount === 0 &&
    pass.refining === 0
  );
}

/**
 * Steps `pass` over `views` and draws each, in lockstep with `pool`'s workers (`lockstep.ts`),
 * until every view's draw set leaves nothing missing or standing in and no draft waits for its
 * refined normals (R10.T6.a), its frames the pass's last, or the time runs out; the last frames, by
 * view.
 */
async function stream(
  pass: TerrainPass,
  pool: HeightWorkerPool,
  views: ReadonlyArray<TerrainPassView>,
  timeoutMs: number,
): Promise<{ readonly settled: boolean; readonly frames: ReadonlyArray<TerrainViewFrame> }> {
  const light = lighting();
  const { done, frame } = await settleInLockstep(
    () => {
      const now = performance.now();
      pass.step({ views, grounded: [] });
      const frames = views.map(({ id, view }) =>
        pass.drawFor(id, {
          view,
          sunDirectionBodyFixed: { x: 0, y: 0, z: 1 },
          sunIlluminanceLx: [1.3e5, 1.3e5, 1.3e5],
          exposureScale: light.exposureScale,
          lighting: light,
          nowMs: now,
        }),
      );
      return {
        done:
          frames.every((f) => !f.missing && !f.standingIn && f.draws.length > 0) &&
          pass.refining === 0,
        frame: frames,
        drawSet: pass.lastStep?.drawSet,
        resting: views.every(({ id }) => pass.bandsAtTarget(id)),
      };
    },
    () => streamedAll(pool, pass),
    timeoutMs,
  );
  return { settled: done, frames: frame };
}

/** R10.T16's shared pass: see the module's remarks. */
export async function checkSharedPass(
  engine: RenderEngine,
  device: GPUDevice | undefined,
  checks: Checks,
): Promise<void> {
  const field = moonLikeFixture("all");
  const tally = allocationTally(engine);
  let workersMade = 0;
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () => {
      workersMade += 1;
      return new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      });
    },
  });
  const survey = new SurveyedCells();
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
  });
  const passes: TerrainPass[] = [];
  const makePass = (): TerrainPass => {
    const pass = new TerrainPass({
      engine,
      setting: "low",
      terrain: { ...TERRAIN_SETTINGS.low, cacheBytes: CACHE_BYTES },
      geometry: smokeGeometry("low"),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) => pool.lane(bake),
      survey,
    });
    // The harness compares frames drawn at different times, byte for byte: the time morph's
    // changes cut at their first draw (R10.T16.i), as under reduced motion.
    pass.setReducedMotion(true);
    passes.push(pass);
    return pass;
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
    const primary: TerrainPassView = {
      id: viewId("view"),
      view: viewOver(30_000, 60, 0),
      tauPx: TERRAIN_SETTINGS.low.tauPx,
      weight: 1,
    };
    const instrument: TerrainPassView = {
      id: viewId("instrument 1"),
      view: viewOver(60_000, 75, 90),
      tauPx: TERRAIN_SETTINGS.low.tauPx,
      weight: 0.25,
    };

    // Three passes made, drawn and disposed: the tally where it stood before the first, but for the
    // engine's own pass timer, which its first timed pass makes for the engine's life (the cluster
    // path's cull is one, plan R14).
    let timerBytes = 0;
    const offTimer = engine.onAllocation((event) => {
      if (event.kind !== "uploaded" && event.category === "other" && isPassTimer(event.name)) {
        timerBytes += event.kind === "created" ? event.bytes : -event.bytes;
      }
    });
    const before = CATEGORIES.map((c) => tally.liveBytes(c));
    for (let n = 0; n < 3; n += 1) {
      const pass = makePass();
      // oxlint-disable-next-line no-await-in-loop
      await pass.ready();
      // oxlint-disable-next-line no-await-in-loop
      await stream(pass, pool, [primary], 2_000);
      pass.dispose();
    }
    offTimer();
    const after = CATEGORIES.map((c) => tally.liveBytes(c) - (c === "other" ? timerBytes : 0));
    // The passes did hold their caches and frame buffers while they lived.
    const heldCache = tally.peakBytes("height-cache");
    const heldOther = tally.peakBytes("other");
    checks.check(
      "R10.T16.b a pass made, drawn and disposed three times leaves the allocation tally where it stood",
      after.every((bytes, n) => bytes === before[n]) && heldCache > 0 && heldOther > 0,
      `${CATEGORIES.map((c, n) => `${c} ${String(before[n])} → ${String(after[n])} B`).join(", ")}, the engine's pass timer's ${String(timerBytes)} B apart; peaks while they lived: height-cache ${String(heldCache)} B, other ${String(heldOther)} B`,
    );

    // Two views of one pass.
    const pass = makePass();
    await pass.ready();
    const twoViews = await stream(pass, pool, [primary, instrument], STREAM_TIMEOUT_MS);
    const drawn = [
      await drawView(engine, "shared pass: primary", primary.view, twoViews.frames[0] ?? fail()),
      await drawView(
        engine,
        "shared pass: instrument",
        instrument.view,
        twoViews.frames[1] ?? fail(),
      ),
    ];
    checks.check(
      "R10.T16.b two views of one lit pass each draw a finite frame of the terrain at its pose",
      twoViews.settled && drawn.every((d) => d.finite && d.cover >= 0.3),
      `settled ${String(twoViews.settled)}; ${drawn
        .map(
          (d, n) =>
            `view ${String(n)}: terrain ${(100 * d.cover).toFixed(1)}%, finite ${String(d.finite)}, digest ${d.digest}`,
        )
        .join("; ")}`,
    );

    // The device destroyed while the pass streams a new pose: the terrain returns, on a new lane.
    if (device === undefined) {
      throw new Error("the shared pass's engine's device was not recorded");
    }
    const closer: TerrainPassView = { ...primary, view: viewOver(8_000, 50, 45) };
    pass.step({ views: [closer], grounded: [] });
    const blocks = pool.fieldBlocks(field.body)?.posted ?? -1;
    const made = workersMade;
    let restored = 0;
    const stop = engine.onRestored(() => {
      restored += 1;
    });
    device.destroy();
    const back = await until(() => restored > 0, RESTORE_TIMEOUT_MS);
    stop();
    // The pass's rebuild compiles its material again; the stream waits for its draw.
    const returned = await stream(pass, pool, [closer], STREAM_TIMEOUT_MS);
    const afterLoss = await drawView(
      engine,
      "shared pass: after loss",
      closer.view,
      returned.frames[0] ?? fail(),
    );
    checks.check(
      "R10.T16.b after a device destroyed mid-stream the terrain returns, with no block posted again",
      back &&
        returned.settled &&
        afterLoss.finite &&
        afterLoss.cover >= 0.3 &&
        workersMade === made &&
        pool.fieldBlocks(field.body)?.posted === blocks &&
        pool.lostWorkers === 0,
      `restored ${String(restored)}, settled ${String(returned.settled)}, terrain ${(100 * afterLoss.cover).toFixed(1)}%, finite ${String(afterLoss.finite)}, workers made ${String(workersMade - made)} more, blocks posted ${String((pool.fieldBlocks(field.body)?.posted ?? 0) - blocks)} more`,
    );
  } finally {
    for (const pass of passes) {
      pass.dispose();
    }
    offChange();
    pool.terminate();
    tally.dispose();
  }
}

/** Fails the check where a frame it needs is missing. */
function fail(): never {
  throw new Error("a view's frame is missing");
}

/**
 * Where the cascades' camera stands, east and north of the centre patch's centre along its horizon,
 * m: over the floor of a crater of the fixture's, some 1.5 km across and 150 m deep below its rim,
 * centred about 2.5 km east and 0.75 km north, the ground there 149 m below the centre's (the
 * workers' ground readouts on a 250 m grid, 2026-11-04).
 */
const CASCADES_EAST_M = 2_400;
const CASCADES_NORTH_M = 1_000;

/** The cascades' camera's height above the fixture's ground under it, m (D2: a few to 100 m). */
const CASCADES_HEIGHT_M = 40;

/**
 * The cascades' view's depression below the horizon and heading, south-east, across the floor
 * that the crater's east rim shadows, °.
 */
const CASCADES_DEPRESSION_DEG = 20;
const CASCADES_HEADING_DEG = 135;

/** The sun's elevation in the cascades' frame, towards the east, rad: 12°, low, so shadows are long. */
const CASCADES_SUN_RAD = (12 * Math.PI) / 180;

/**
 * The direction of the place `eastM` east and `northM` north of the centre patch's centre, along
 * its horizon.
 */
function placeOverCentre(eastM: number, northM: number): readonly [number, number, number] {
  const a = MOON_LIKE.equatorialRadiusM;
  const { east, north } = frameOverCentre();
  const centre = vector(vertexDir(CENTRE, 32, 32));
  const place = unit(along(along(centre, 1, east, eastM / a), 1, north, northM / a));
  return [place.x, place.y, place.z];
}

/** How long the cascades' pass may stream before its frame is drawn, ms (part 7's watchdog). */
const CASCADES_STREAM_MS = 25_000;

/**
 * Streams `passView` in lockstep with `pool`'s workers (`lockstep.ts`) until its draw set holds
 * every selected patch and no draft waits for its normals (`TerrainPass.refining`), its frame the
 * pass's last, or for {@link CASCADES_STREAM_MS}, drawing without the cascades so that SwiftShader
 * rasterises their 2,048² layers only for the frames that need them; then holds `hold`, so that no
 * bake landing later moves the frames the checks draw from it, and steps it once more. Whether it
 * settled.
 *
 * @remarks
 * The budget binds here (50 patches, τ′ some 4 × 10⁵ times τ): stepped every 50 ms whatever had
 * landed, the pass settled on 43 patches in some runs and other sets in others under load, and
 * R14.T1.d's and R14.T6.b's frames with them; in lockstep, on one set in every run (50 patches
 * over the crater, 48 at the pose before it).
 */
async function streamedFor(
  made: TerrainPass,
  pool: HeightWorkerPool,
  hold: LaneHold,
  passView: TerrainPassView,
  light: TerrainLighting,
  grounded: ReadonlyArray<GroundContact> = [],
  timeoutMs = CASCADES_STREAM_MS,
): Promise<boolean> {
  const { done } = await settleInLockstep(
    () => {
      made.step({ views: [passView], grounded });
      const streaming = made.drawFor(
        passView.id,
        frameInput(passView.view, light, false, performance.now()),
      );
      // No draft waits for its normals either: the draws compared after read one slot's.
      return {
        done:
          !streaming.missing &&
          !streaming.standingIn &&
          streaming.draws.length > 0 &&
          made.refining === 0,
        frame: streaming,
        drawSet: made.lastStep?.drawSet,
        resting: made.bandsAtTarget(passView.id),
      };
    },
    () => streamedAll(pool, made),
    timeoutMs,
  );
  hold.hold();
  made.step({ views: [passView], grounded });
  return done;
}

/**
 * The fixture's realised relief, m: the worker golden's `realised_relief_m`, 14,921.5 m (plan 10,
 * R10.T9.a's figures, S6), for the cascades' caster reach.
 */
const MOON_LIKE_RELIEF_M = 14_921.5;

/** `view`'s frame inputs under `light`, its body taking the cascades or not. */
function frameInput(
  view: TerrainView,
  light: TerrainLighting,
  takesCascades: boolean,
  nowMs: number,
): Parameters<TerrainPass["drawFor"]>[1] {
  return {
    view,
    sunDirectionBodyFixed: light.lights[0]?.direction ?? { x: 0, y: 0, z: 1 },
    sunIlluminanceLx: [1.3e5, 1.3e5, 1.3e5],
    exposureScale: light.exposureScale,
    lighting: light,
    takesCascades,
    nowMs,
  };
}

/** `draws` drawn from `view` into a frame of their own, read back four channels a texel. */
async function texelsOf(
  engine: RenderEngine,
  name: string,
  view: TerrainView,
  draws: ReadonlyArray<DrawItem>,
  size: { readonly widthPx: number; readonly heightPx: number } = FRAME,
): Promise<Float32Array> {
  const target = engine.createRenderTarget({
    name,
    size,
    format: "rgba16float",
    mips: 1,
    depth: true,
    category: "render-targets",
  });
  try {
    target.render({
      label: name,
      viewRotation: viewRotation4(view.orientation),
      projection: projection(size.widthPx / size.heightPx),
      draws,
      postProcesses: [],
    });
    return halfTexels(await engine.readTexture(target.colour));
  } finally {
    target.dispose();
  }
}

/**
 * Whether an allocation is the engine's pass timer's (`webgpu/timing.ts`): its query set and its
 * resolve and read-back pairs, made at the first timed pass and kept for the engine's life.
 */
export function isPassTimer(name: string): boolean {
  return name === "pass times" || name.startsWith("pass times ");
}

/** The sum of `values`. */
function sum(values: ReadonlyArray<number>): number {
  return values.reduce((a, b) => a + b, 0);
}

/** A lit mesh patch's triangles, as a caster draws it. */
const LIT_PATCH_TRIANGLES = LIT_PATCH_INDICES / 3;

/** Each cascade's caster triangles: the lit mesh's patches' and the cluster path's counts. */
function casterTriangles(
  litMesh: ReadonlyArray<number>,
  clusters: ReadonlyArray<ClusterPassStats> | null,
): number[] {
  return litMesh.map((n, k) => n * LIT_PATCH_TRIANGLES + (clusters?.[k]?.triangles ?? 0));
}

/** Each pass's clusters, for the log. */
function clustersOf(stats: ReadonlyArray<ClusterPassStats> | null): string {
  return (stats ?? []).map((each) => String(each.clusters)).join(", ");
}

/** a's sum as a share of b's, to three places. */
function shareOf(a: ReadonlyArray<number>, b: ReadonlyArray<number>): string {
  return (sum(a) / Math.max(1, sum(b))).toFixed(3);
}

/** R14.T1.d's comparison frames: large enough that 0.5% of their terrain is some hundreds. */
const COMPARISON = { widthPx: 320, heightPx: 180 } as const;

/** Each stride's clusters of each pass, blocks and strips together, for the log. */
function stridesOf(stats: ReadonlyArray<ClusterPassStats> | null): string {
  return (stats ?? []).map((each) => each.byStride.join("/")).join(", ");
}

/**
 * The high setting's geometry with every cluster at stride 1 (R14.T3.c's `strides` off): the
 * frames the lit mesh and the way back draw byte for byte, and the cascades' checks, which the
 * camera's strides would move apart.
 */
const HIGH_AT_STRIDE_1: GeometrySettings = { ...SETTINGS.high.geometry, strides: "off" };

/**
 * The high setting's geometry at stride 1, every cascade rendered every frame, the edge patches by
 * their lit mesh: its exact levers alone (plan R14, R14.T1.c), R14.T1.g's checked apart.
 */
const RECEIVERS_CULLED: GeometrySettings = {
  ...HIGH_AT_STRIDE_1,
  casterStrideCap: 1,
  farCascadeRate: 1,
  finClusters: false,
};

/**
 * The high setting's geometry with every cascade rendered every frame (plan R14, R14.T6.b): T1.d's
 * casters at their texel alone, and the far cascades' every-frame flight.
 */
const EVERY_FRAME: GeometrySettings = { ...HIGH_AT_STRIDE_1, farCascadeRate: 1 };

/** R14.T6.b's flight: its frames, and the camera's step a frame, m: 300 m/s at 60 Hz. */
const FLIGHT_FRAMES = 4;
const FLIGHT_STEP_M = 300 / 60;

/** R14.T6.a's time running: the sun's turn a frame at 60 Hz under a day of 24 h, rad. */
const DAY_STEP_RAD = (2 * Math.PI) / 86_400 / 60;

/**
 * How far the flight's last frame at a rate of 4 may stand from every frame's in its terrain's mean
 * lit fraction, the acne's measure (plan R14, R14.T6.b): 2.5 × 10⁻⁴, against the 1.2 × 10⁻⁴ between
 * them, 0.987927 at 4 and 0.987809 every frame, over the comparison's 43,689 terrain texels (both
 * variants, SwiftShader, 2026-11-04).
 */
const ACNE_SHARE_TOLERANCE = 2.5e-4;

/**
 * How far the flight's last frame at a rate of 4 may stand from every frame's in the share of its
 * terrain's texels darker than at w = 0 (plan R14, R14.T6.b): 2.5 × 10⁻³, some 110 texels, against
 * the 68 between them, 1,937 at 4 and 1,869 every frame (both variants, SwiftShader, 2026-11-04).
 * The share counts the crater rim's shadow, whose edge the held maps cast under the sun as it stood
 * up to three frames before; over flat ground, with only acne to count, 6 and 7 texels stood within
 * 2.5 × 10⁻⁴ (2026-11-02).
 */
const DARKER_SHARE_TOLERANCE = 2.5e-3;

/**
 * The share of every frame's drawn far-map texels the held maps must hold within a texel, and the
 * fewest that must be compared, for each of cascades 2 and 3 (plan R14, R14.T6.b): 99.980% and more
 * held, of 0.92 to 3.2 million compared (both variants, SwiftShader, 2026-11-04).
 */
const FAR_MAP_WITHIN_SHARE = 0.999;
const FAR_MAP_COMPARED_LEAST = 100_000;

/** How long a flight's frame may wait for its cluster counters to come back, ms. */
const STATS_TIMEOUT_MS = 2_000;

/** The cluster path alone, at stride 1 and without the receivers' cull (plan R14, R14.T1.b). */
const CLUSTERS_ALONE: GeometrySettings = {
  ...RECEIVERS_CULLED,
  casterDepthCull: false,
};

/**
 * A smoke kernel that copies one layer of the cascades' depth into a buffer as its bits, row by
 * row, so that the layers can be fingerprinted (plan R14, R14.T1.b): a caster change that leaves
 * the frame alone still shows in them.
 */
const LAYER_COPY_KERNEL: KernelPair = {
  name: "smoke cascade layer copy",
  reference: `
@group(0) @binding(0) var layers : texture_depth_2d_array;
@group(0) @binding(1) var<storage, read_write> bits : array<u32>;
@group(0) @binding(2) var<uniform> params : vec4u;
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) id : vec3u) {
  let size = params.y;
  if (id.x >= size || id.y >= size) {
    return;
  }
  bits[id.y * size + id.x] = bitcast<u32>(textureLoad(layers, vec2u(id.xy), params.x, 0));
}
`,
  subgroup: null,
  readback: "bit-exact",
};

/** Each of `depth`'s `layers` layers of `sizePx`² texels, fingerprinted ({@link bytesDigest}). */
async function layerDigests(
  engine: RenderEngine,
  depth: TextureHandle,
  layers: number,
  sizePx: number,
): Promise<string[]> {
  const indices = Array.from({ length: layers }, (_, layer) => layer);
  return (await layerBits(engine, depth, indices, sizePx)).map((bits) => bytesDigest(bits));
}

/** Layers `layers` of `depth`, of `sizePx`² texels, each read back as its bits, row by row. */
async function layerBits(
  engine: RenderEngine,
  depth: TextureHandle,
  layers: ReadonlyArray<number>,
  sizePx: number,
): Promise<ArrayBuffer[]> {
  const kernel = engine.createCompute(LAYER_COPY_KERNEL);
  const bits = engine.createBuffer({
    name: "smoke cascade layer bits",
    bytes: sizePx * sizePx * 4,
    usage: BUFFER_USAGE.STORAGE | BUFFER_USAGE.COPY_SRC,
    category: "other",
  });
  try {
    const read: ArrayBuffer[] = [];
    for (const layer of layers) {
      engine.dispatch(
        kernel,
        {
          uniforms: { params: Uint32Array.of(layer, sizePx, 0, 0) },
          buffers: { bits },
          sampled: { layers: depth },
          storage: {},
        },
        [Math.ceil(sizePx / 8), Math.ceil(sizePx / 8), 1],
      );
      // One layer read at a time, so that the buffer is reused.
      // oxlint-disable-next-line no-await-in-loop
      read.push(await engine.readBuffer(bits));
    }
    return read;
  } finally {
    engine.releaseBuffer(bits);
    engine.releaseCompute(kernel);
  }
}

/** A cascade's map as the frame's receivers sample it: its `lightFromCamera` and its depths. */
interface FarMap {
  readonly light: Float32Array;
  readonly depth: Float32Array;
}

/** A column-major affine 4 × 4's inverse applied to (c, 1), in `f64`. */
function unprojected(m: Float32Array, c: Xyz): Xyz {
  const at = (i: number): number => m[i] ?? Number.NaN;
  const [a, b, d, e, f, g, h, k, l] = [
    at(0),
    at(4),
    at(8),
    at(1),
    at(5),
    at(9),
    at(2),
    at(6),
    at(10),
  ];
  const x = c.x - at(12);
  const y = c.y - at(13);
  const z = c.z - at(14);
  const det = a * (f * l - g * k) - b * (e * l - g * h) + d * (e * k - f * h);
  return {
    x: ((f * l - g * k) * x - (b * l - d * k) * y + (b * g - d * f) * z) / det,
    y: (-(e * l - g * h) * x + (a * l - d * h) * y - (a * g - d * e) * z) / det,
    z: ((e * k - f * h) * x - (a * k - b * h) * y + (a * f - b * e) * z) / det,
  };
}

/** A column-major 4 × 4 applied to (p, 1), in `f64`. */
function projected(m: Float32Array, p: Xyz): Xyz {
  const at = (i: number): number => m[i] ?? Number.NaN;
  return {
    x: at(0) * p.x + at(4) * p.y + at(8) * p.z + at(12),
    y: at(1) * p.x + at(5) * p.y + at(9) * p.z + at(13),
    z: at(2) * p.x + at(6) * p.y + at(10) * p.z + at(14),
  };
}

/** The length of row `k` of a column-major 4 × 4's upper 3 × 3. */
function rowLength(m: Float32Array, k: number): number {
  return Math.hypot(m[k] ?? 0, m[k + 4] ?? 0, m[k + 8] ?? 0);
}

/**
 * How many of `fresh`'s drawn texels `held` holds within one of its texels (plan R14, R14.T6.b):
 * each drawn texel's surface point, through `fresh`'s matrix back to the camera's frame and through
 * `held`'s into its map, lies within the depths of the 3 × 3 texels about it there, widened by one
 * texel's world size in depth. So every edge `fresh` draws, a caster's against what lies behind it,
 * stands in `held` within a texel, across the light and along it. Texels within two of `held`'s
 * edge are not compared, nor a caster pancaked onto `fresh`'s near plane by `unclippedDepth`
 * (depth 1), whose place is not held: each map's near plane stands apart, and a receiver behind
 * it is shadowed in both.
 */
function heldWithinTexel(
  fresh: FarMap,
  held: FarMap,
  sizePx: number,
): { readonly compared: number; readonly found: number } {
  // One held texel, 2r ÷ N, in the held map's depth units, 1 ÷ its span.
  const slack = (2 / (sizePx * rowLength(held.light, 0))) * rowLength(held.light, 2);
  let compared = 0;
  let found = 0;
  for (let j = 0; j < sizePx; j += 1) {
    for (let i = 0; i < sizePx; i += 1) {
      const depth = fresh.depth[j * sizePx + i] ?? 0;
      if (!(depth > 0 && depth < 1)) {
        continue;
      }
      const point = unprojected(fresh.light, {
        x: (2 * (i + 0.5)) / sizePx - 1,
        y: 1 - (2 * (j + 0.5)) / sizePx,
        z: depth,
      });
      const there = projected(held.light, point);
      const hi = Math.round((0.5 + 0.5 * there.x) * sizePx - 0.5);
      const hj = Math.round((0.5 - 0.5 * there.y) * sizePx - 0.5);
      if (hi < 2 || hj < 2 || hi > sizePx - 3 || hj > sizePx - 3) {
        continue;
      }
      compared += 1;
      let low = Infinity;
      let high = -Infinity;
      for (let dj = -1; dj <= 1; dj += 1) {
        for (let di = -1; di <= 1; di += 1) {
          const near = held.depth[(hj + dj) * sizePx + hi + di] ?? 0;
          low = Math.min(low, near);
          high = Math.max(high, near);
        }
      }
      found += there.z >= low - slack && there.z <= high + slack ? 1 : 0;
    }
  }
  return { compared, found };
}

/** Whether every frame rendered the two near cascades. */
function nearEvery(frames: ReadonlyArray<ReadonlyArray<number>>): boolean {
  return frames.every((frame) => frame.includes(0) && frame.includes(1));
}

/** Each frame's rendered layers, as digits, frame by frame: "0123 01 -" for 4, 2 and none. */
function layersAt(frames: ReadonlyArray<ReadonlyArray<number>>): string {
  return frames.map((each) => (each.length === 0 ? "-" : each.join(""))).join(" ");
}

/** `draws` with their cascades' weight w at 0, so that they sample none. */
function atNoWeight(draws: ReadonlyArray<DrawItem>): DrawItem[] {
  return draws.map((draw) => {
    const axis = draw.uniforms["cascadeViewAxis"] ?? new Float32Array(4);
    return {
      ...draw,
      uniforms: {
        ...draw.uniforms,
        cascadeViewAxis: Float32Array.of(axis[0] ?? 0, axis[1] ?? 0, axis[2] ?? 0, 0),
      },
    };
  });
}

/**
 * The cascades' darkening of a frame against the same draws at w = 0, over its terrain by
 * luminance (plan R14, R14.T6.b): the share of its terrain's texels darker by more than
 * {@link NEVER_BRIGHTER}, and its terrain's mean lit fraction, each texel's luminance over w = 0's,
 * at most 1.
 */
function shadowShare(
  shadowed: Float32Array,
  open: Float32Array,
): { readonly darker: number; readonly darkerTexels: number; readonly litMean: number } {
  let terrain = 0;
  let darker = 0;
  let lit = 0;
  for (let p = 0; p < Math.floor(open.length / 4); p += 1) {
    if (!isTerrain(open, p)) {
      continue;
    }
    terrain += 1;
    const unlit = luminanceAt(open, p);
    const ratio = unlit > 0 ? Math.min(1, luminanceAt(shadowed, p) / unlit) : 1;
    darker += ratio < 1 - NEVER_BRIGHTER ? 1 : 0;
    lit += ratio;
  }
  return {
    darker: darker / Math.max(1, terrain),
    darkerTexels: darker,
    litMean: lit / Math.max(1, terrain),
  };
}

/**
 * R10.T9.b's cascades on the high setting: see the module's remarks. With `captures`, R14.T1.d's
 * frames at stride 1 and at the casters' texel and their terrain's mask, for a person to look at
 * and for `scripts/compareCaptures.mjs`.
 */
export async function checkShadowCascades(
  engine: RenderEngine,
  checks: Checks,
  captures = false,
): Promise<CapturedImage[]> {
  const images: CapturedImage[] = [];
  const unclipped = engine.capabilities.depthClipControl;
  const path = unclipped
    ? "unclipped: depth-clip-control, the casters pancaked"
    : "pulled back: no depth-clip-control, the near plane at the caster reach";
  const field = moonLikeFixture("first");
  const tally = allocationTally(engine);
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
  });
  const before = tally.liveBytes(CASCADE_MEMORY_CATEGORY);
  const shadows = new TerrainShadows(engine, { cascades: true });
  let pass: TerrainPass | null = null;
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
    // The field's own ground under the place, along the datum's normal there, which the drawn
    // ground converges on as the finer bakes land.
    const place = placeOverCentre(CASCADES_EAST_M, CASCADES_NORTH_M);
    const nu = vector(spheroidNormal(MOON_LIKE_FIGURE, place));
    const ground = await pool.groundReadout(field.body, field.seed, {
      originM: vector(surfacePoint(MOON_LIKE_FIGURE, place, 20_000)),
      direction: { x: -nu.x, y: -nu.y, z: -nu.z },
      maxM: 40_000,
      slopeBaselineM: 2,
      padWidthM: 1,
      seasonMeanAnomalyRad: undefined,
    });
    if (ground?.kind !== "ground") {
      throw new Error(`the cascades' pose has no ground under it: ${ground?.kind ?? "no field"}`);
    }
    const view = viewFrom(
      along(vector(ground.sight.hitM), 1, nu, CASCADES_HEIGHT_M),
      CASCADES_DEPRESSION_DEG,
      CASCADES_HEADING_DEG,
    );
    const hold = new LaneHold();
    const made = new TerrainPass({
      engine,
      setting: "high",
      terrain: { ...TERRAIN_SETTINGS.high, cacheBytes: CACHE_BYTES },
      geometry: smokeGeometry("high"),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) => hold.wrap(pool.lane(bake)),
      survey,
      shadows,
      reliefM: () => MOON_LIKE_RELIEF_M,
    });
    // The harness compares frames drawn at different times, byte for byte: the time morph's
    // changes cut at their first draw (R10.T16.i), as under reduced motion.
    made.setReducedMotion(true);
    pass = made;
    await made.ready();
    const passView: TerrainPassView = {
      id: viewId("cascades"),
      view,
      tauPx: TERRAIN_SETTINGS.high.tauPx,
      weight: 1,
    };
    const light = lighting(CASCADES_SUN_RAD);
    const started = performance.now();
    const settled = await streamedFor(made, pool, hold, passView, light);
    // The cluster path's counters sampled (plan R14, R14.T1.b), for the casters' triangles; the
    // casters culled by their receivers' depths (R14.T1.c) at stride 1.
    made.measureClusters(true);
    made.setGeometry(RECEIVERS_CULLED);
    const frame = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const living = tally.liveBytes(CASCADE_MEMORY_CATEGORY) - before;
    const cascades = frame.cascades;
    const passes = cascades?.passes ?? [];
    const draws = passes.map((each) => each.draws.length);
    const weight = cascades?.set.weight ?? 0;
    checks.check(
      "R10.T9.b on the high setting near the ground the four caster passes are drawn at w > 0, the nearest with the terrain",
      frame.draws.length > 0 &&
        weight > 0 &&
        passes.length === 4 &&
        passes.every((each, n) => each.layer === n) &&
        (draws[0] ?? 0) >= 1 &&
        cascades?.set.unclippedDepth === unclipped,
      `${path}; settled ${String(settled)} in ${((performance.now() - started) / 1_000).toFixed(1)} s; w ${weight.toFixed(3)}, shadowed range ${(cascades?.set.rangeM ?? 0).toFixed(0)} m, cascade 1's texel ${((cascades?.set.cascades[0].texelM ?? 0) * 100).toFixed(2)} cm, caster reach ${((cascades?.set.casterReachM ?? 0) / 1_000).toFixed(1)} km; draws per cascade ${draws.join(", ")}`,
    );
    if (frame.draws.length === 0) {
      throw new Error("the cascades' view drew no terrain");
    }
    // The receiver's read as drawn, then the same draws at w = 0, before any other draws the set.
    const shadowed = await texelsOf(engine, "cascades: shadowed", view, frame.draws);
    const open = await texelsOf(engine, "cascades: w = 0", view, atNoWeight(frame.draws));
    const finite = shadowed.every(Number.isFinite) && open.every(Number.isFinite);
    const seen = againstUnshadowed(shadowed, open);
    const target = shadows.target;
    const layers =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, target.layers, target.sizePx);
    checks.check(
      "R10.T9.b the frame with cascades is finite at every texel, darker at some and nowhere brighter than at w = 0",
      finite &&
        seen.terrain >= 0.3 * FRAME.widthPx * FRAME.heightPx &&
        seen.darker > 0 &&
        seen.brighter <= NEVER_BRIGHTER,
      `${path}; finite ${String(finite)}; terrain ${String(seen.terrain)} texels, ${String(seen.darker)} darker under the cascades, ${String(seen.halved)} of them by more than half, the most brighter ${seen.brighter.toExponential(2)} (at most ${String(NEVER_BRIGHTER)}); digests ${bytesDigest(shadowed)} shadowed, ${bytesDigest(open)} at w = 0, layers ${layers.join(", ")}`,
    );
    // R14.T6.a: the same frame again, of a still camera with time paused: no cascade rendered,
    // and the frame and the layers the frame before's, byte for byte.
    const again = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const shadowedAgain = await texelsOf(engine, "cascades: reused", view, again.draws);
    const layersAgain =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, target.layers, target.sizePx);
    const reusedAgain = again.cascades?.reused ?? [];
    checks.check(
      "R14.T6.a a still camera's next frame with time paused renders none of the 4 cascades, and shadows the frame and keeps the layers of the frame before, byte for byte",
      again.cascades?.passes.length === 0 &&
        reusedAgain.every(Boolean) &&
        bytesDigest(shadowedAgain) === bytesDigest(shadowed) &&
        layersAgain.join() === layers.join(),
      `${path}; passes ${String(again.cascades?.passes.length)}, reused ${reusedAgain.map((each) => (each ? 1 : 0)).join("")}; digests ${bytesDigest(shadowedAgain)}, ${bytesDigest(shadowed)} the frame before; layers ${layersAgain.join(", ")}`,
    );
    // Each read waits on the device, and so on the counters' read of the frame before it.
    const culledStats = made.clusterStats(passView.id);
    // The same frame by the cluster path alone (R14.T1.b), and by the way back
    // (`GEOMETRY_BEFORE_R14`), as the pass drew it before plan R14: from the same selection and
    // residents, the cluster path's cascades' layers and frame byte for byte the way back's, and the
    // receivers' cull's frame too.
    made.setGeometry(CLUSTERS_ALONE);
    const alone = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const shadowedAlone = await texelsOf(engine, "cascades: clusters alone", view, alone.draws);
    const layersAlone =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, target.layers, target.sizePx);
    const aloneStats = made.clusterStats(passView.id);
    made.setGeometry(GEOMETRY_BEFORE_R14);
    const unlevered = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const shadowedBefore = await texelsOf(engine, "cascades: before R14", view, unlevered.draws);
    const layersBefore =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, target.layers, target.sizePx);
    made.setGeometry(HIGH_AT_STRIDE_1);
    const casting = casterTriangles(alone.cascades?.litMeshCasters ?? [], aloneStats);
    const culled = casterTriangles(cascades?.litMeshCasters ?? [], culledStats);
    const prior = casterTriangles(unlevered.cascades?.litMeshCasters ?? [], null);
    checks.check(
      "R14.T1 the cascades' layers and the frame they shadow are those the pass drew before plan R14, byte for byte",
      bytesDigest(shadowedBefore) === bytesDigest(shadowedAlone) &&
        layersBefore.join() === layersAlone.join() &&
        alone.cascades?.clustered === true &&
        aloneStats !== null,
      `${path}; ${String(alone.patches.interior)} interior and ${String(alone.patches.edge)} edge patches, the interior cast by clusters ${String(alone.cascades?.clustered)}; caster triangles by cascade ${casting.join(", ")} (clusters ${clustersOf(aloneStats)}), ${prior.join(", ")} before, ${shareOf(casting, prior)} of them; digests ${bytesDigest(shadowedAlone)}, ${bytesDigest(shadowedBefore)} before; layers ${layersAlone.join(", ")}; before ${layersBefore.join(", ")}`,
    );
    checks.check(
      "R14.T1.c the casters culled by their receivers' depths shadow the frame the pass drew before plan R14, byte for byte, with fewer caster triangles",
      bytesDigest(shadowedBefore) === bytesDigest(shadowed) &&
        cascades?.clustered === true &&
        culledStats !== null &&
        culled.every((n, k) => n <= (casting[k] ?? 0)) &&
        sum(culled) < sum(casting),
      `${path}; caster triangles by cascade ${culled.join(", ")} (clusters ${clustersOf(culledStats)}), ${shareOf(culled, casting)} of the cluster path's alone, ${shareOf(culled, prior)} of before R14's; digests ${bytesDigest(shadowed)}, ${bytesDigest(shadowedBefore)} before; layers ${layers.join(", ")}, ${layers.filter((d, k) => d !== layersBefore[k]).length} of them differing where no receiver samples`,
    );
    // R14.T1.g: the edge patches cast through the cull beside the interior patches, their fins and
    // skirt heads as clusters and every cluster the survey's edge comes near by the fin caster, at
    // stride 1, against their lit mesh's casters, from the same selection and residents: the layers
    // byte for byte without the receivers' cull, and the frame they shadow with it.
    made.setGeometry({ ...CLUSTERS_ALONE, finClusters: true });
    const finAlone = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const shadowedFinAlone = await texelsOf(engine, "cascades: fins alone", view, finAlone.draws);
    const layersFinAlone =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, target.layers, target.sizePx);
    const finAloneStats = made.clusterStats(passView.id);
    made.setGeometry({ ...RECEIVERS_CULLED, finClusters: true });
    const finned = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const shadowedFins = await texelsOf(engine, "cascades: fins", view, finned.draws);
    made.setGeometry(HIGH_AT_STRIDE_1);
    const withFins = casterTriangles(finAlone.cascades?.litMeshCasters ?? [], finAloneStats);
    // The edge patches' own casters without the receivers' cull: the lit mesh's before, and after
    // the frame's less the interior patches' clusters, the same in both.
    const edgeBefore = (alone.cascades?.litMeshCasters ?? []).map((n) => n * LIT_PATCH_TRIANGLES);
    const edgeAfter = withFins.map((n, k) => n - ((casting[k] ?? 0) - (edgeBefore[k] ?? 0)));
    checks.check(
      "R14.T1.g the edge patches cast through the cull, their fins and skirt heads as clusters, the layers and the frame they shadow the lit mesh's, byte for byte, with no more caster triangles",
      bytesDigest(shadowedFinAlone) === bytesDigest(shadowedAlone) &&
        layersFinAlone.join() === layersAlone.join() &&
        bytesDigest(shadowedFins) === bytesDigest(shadowed) &&
        finned.patches.fins > 0 &&
        finAloneStats !== null &&
        edgeAfter.every((n, k) => n <= (edgeBefore[k] ?? 0)),
      `${path}; ${String(finned.patches.interior)} interior and ${String(finned.patches.edge)} edge patches, ${String(finned.patches.fins)} of them on the cluster path; caster triangles without the receivers' cull by cascade ${withFins.join(", ")} (clusters ${clustersOf(finAloneStats)}), ${casting.join(", ")} with the edge patches by the lit mesh; the edge patches' ${edgeAfter.join(", ")}, ${edgeBefore.join(", ")} by the lit mesh, ${shareOf(edgeAfter, edgeBefore)} of them; digests ${bytesDigest(shadowedFins)}, ${bytesDigest(shadowed)} by the lit mesh, alone ${bytesDigest(shadowedFinAlone)}, ${bytesDigest(shadowedAlone)}; layers alone ${layersFinAlone.join(", ")}; by the lit mesh ${layersAlone.join(", ")}`,
    );
    // R14.T1.d: the casters at their cascade's texel against T1.c's at stride 1, from the same
    // selection and residents at the same exposure, at the comparison's size: bounded, not exact.
    made.setGeometry(RECEIVERS_CULLED);
    const exact = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const exactTexels = await texelsOf(engine, "cascades: stride 1", view, exact.draws, COMPARISON);
    const exactStats = made.clusterStats(passView.id);
    made.setGeometry(EVERY_FRAME);
    const strided = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const stridedTexels = await texelsOf(
      engine,
      "cascades: at the texel",
      view,
      strided.draws,
      COMPARISON,
    );
    const stridedStats = made.clusterStats(passView.id);
    const exactTriangles = casterTriangles(exact.cascades?.litMeshCasters ?? [], exactStats);
    const stridedTriangles = casterTriangles(strided.cascades?.litMeshCasters ?? [], stridedStats);
    const apart = stopsApart(exactTexels, stridedTexels);
    const share = apart.within / Math.max(1, apart.terrain);
    // Where no cluster qualifies for a stride (each patch's spacing above half of every texel it
    // casts into, as the fixture's smooth fine levels leave its selection), the frame is stride 1's.
    const anyStrided = (stridedStats ?? []).some((each) =>
      each.byStride.some((n, l) => l > 0 && n > 0),
    );
    const unmoved = bytesDigest(exactTexels) === bytesDigest(stridedTexels);
    checks.check(
      "R14.T1.d the casters at their cascade's texel shadow the frame within a third of a stop of stride 1's at 99.5% of its terrain texels, with fewer caster triangles where any cluster strides",
      apart.terrain > 0.3 * COMPARISON.widthPx * COMPARISON.heightPx &&
        share >= 0.995 &&
        stridedStats !== null &&
        (anyStrided ? sum(stridedTriangles) < sum(exactTriangles) : unmoved),
      `${path}; ${anyStrided ? "clusters strided" : "no cluster qualifies for a stride, and the frame is stride 1's"}; ${String(strided.patches.interior)} interior and ${String(strided.patches.edge)} edge patches; ${String(apart.terrain)} terrain texels, ${String(apart.differing)} differing, ${(100 * share).toFixed(2)}% within a third of a stop, the rest ${String(apart.terrain - apart.within)}, the largest ${apart.largestStops.toFixed(3)} stops; caster triangles by cascade ${stridedTriangles.join(", ")}, ${shareOf(stridedTriangles, exactTriangles)} of stride 1's ${exactTriangles.join(", ")}, ${shareOf(stridedTriangles, prior)} of before R14's; clusters by stride 1/2/4/8 ${stridesOf(stridedStats)}; digests ${bytesDigest(exactTexels)}, ${bytesDigest(stridedTexels)}`,
    );
    if (captures) {
      // The exposure fixed by stride 1's brightest terrain, so that the two compare as they are.
      const scale = captureScale(exactTexels);
      images.push(
        captureOf("r14-t1d-casters-stride-1", exactTexels, COMPARISON, scale),
        captureOf("r14-t1d-casters-at-texel", stridedTexels, COMPARISON, scale),
        maskOf("r14-t1d-terrain-mask", exactTexels, COMPARISON),
      );
    }
    // R14.T6.b: the far cascades at the high setting's rate of 4 against every frame, over the same
    // frames from the same selection and residents: the camera flown on along its heading at R05's
    // descent's 300 m/s, and the sun setting a quarter of the holds' share of its disc a frame, so
    // that the last frame samples cascade 2 as the first drew it, 15 m back under a sun three
    // quarters of the share higher, and cascade 3 as the third did. Its frame at the comparison's
    // size, with T1.c's cull as the setting has it; and its far maps against every frame's, texel
    // by texel, with the cull off in both, which otherwise leaves the layers apart where no
    // receiver samples them.
    const star = light.lights[0];
    const discRad =
      star === undefined ? 0 : 2 * Math.asin(Math.min(1, star.radius / star.distance));
    const stepRad = (FAR_CASCADE_SUN_SHARE * discRad) / 4;
    const { east, north } = frameOverCentre();
    const headingRad = (CASCADES_HEADING_DEG * Math.PI) / 180;
    const ahead = along(north, Math.cos(headingRad), east, Math.sin(headingRad));
    const fly = async (
      geometry: GeometrySettings,
      read: "frame" | "far maps",
    ): Promise<{
      readonly layers: number[][];
      readonly triangles: number[];
      readonly shadowed: Float32Array | null;
      readonly open: Float32Array | null;
      readonly far: readonly [FarMap, FarMap] | null;
    }> => {
      made.setGeometry(geometry);
      const flownLayers: number[][] = [];
      const triangles: number[] = [];
      let at = view;
      let lastDraws: ReadonlyArray<DrawItem> = [];
      for (let k = 0; k < FLIGHT_FRAMES; k += 1) {
        at = viewFrom(
          along(view.cameraM, 1, ahead, FLIGHT_STEP_M * k),
          CASCADES_DEPRESSION_DEG,
          CASCADES_HEADING_DEG,
        );
        const sampled = made.clusterStats(passView.id);
        const flown = made.drawFor(
          passView.id,
          frameInput(at, lighting(CASCADES_SUN_RAD - k * stepRad), true, performance.now()),
        );
        flownLayers.push((flown.cascades?.passes ?? []).map((each) => each.layer));
        // The frame's own counters, read back before the next frame.
        // oxlint-disable-next-line no-await-in-loop
        await until(() => made.clusterStats(passView.id) !== sampled, STATS_TIMEOUT_MS);
        const stats = made.clusterStats(passView.id);
        triangles.push(sum(casterTriangles(flown.cascades?.litMeshCasters ?? [], stats)));
        lastDraws = flown.draws;
      }
      const name = `cascades: flown at ${String(geometry.farCascadeRate)}`;
      if (read === "frame") {
        // The receiver's read as drawn, and then at w = 0, before the next frame writes its fields.
        return {
          layers: flownLayers,
          triangles,
          shadowed: await texelsOf(engine, name, at, lastDraws, COMPARISON),
          open: await texelsOf(engine, `${name}, w = 0`, at, atNoWeight(lastDraws), COMPARISON),
          far: null,
        };
      }
      const uniforms = lastDraws.at(-1)?.uniforms ?? {};
      const bits =
        target === null ? [] : await layerBits(engine, target.depth, [2, 3], target.sizePx);
      const mapOf = (n: 0 | 1): FarMap => ({
        light: Float32Array.from(uniforms[`cascadeLight${String(n + 2)}`] ?? []),
        depth: new Float32Array(bits[n] ?? new ArrayBuffer(0)),
      });
      return {
        layers: flownLayers,
        triangles,
        shadowed: null,
        open: null,
        far: [mapOf(0), mapOf(1)],
      };
    };
    const everyFrame = await fly(EVERY_FRAME, "frame");
    const atFour = await fly(HIGH_AT_STRIDE_1, "frame");
    const everyFrameMaps = await fly({ ...EVERY_FRAME, casterDepthCull: false }, "far maps");
    const atFourMaps = await fly({ ...HIGH_AT_STRIDE_1, casterDepthCull: false }, "far maps");
    made.setGeometry(HIGH_AT_STRIDE_1);
    const everyShadowed = everyFrame.shadowed ?? new Float32Array(0);
    const fourShadowed = atFour.shadowed ?? new Float32Array(0);
    const edges = stopsApart(everyShadowed, fourShadowed);
    const edgeShare = edges.within / Math.max(1, edges.terrain);
    const acneEvery = shadowShare(everyShadowed, everyFrame.open ?? new Float32Array(0));
    const acneAtFour = shadowShare(fourShadowed, atFour.open ?? new Float32Array(0));
    const cascadeSize = shadows.target?.sizePx ?? 0;
    const within = ([0, 1] as const).map((n) => {
      const fresh = everyFrameMaps.far?.[n];
      const kept = atFourMaps.far?.[n];
      return fresh === undefined || kept === undefined
        ? { compared: 0, found: 0 }
        : heldWithinTexel(fresh, kept, cascadeSize);
    });
    const withinShare = within.map(({ compared, found }) => found / Math.max(1, compared));
    const trianglesOf = (triangles: ReadonlyArray<number>): string =>
      `${triangles.join(", ")} (${String(sum(triangles))})`;
    checks.check(
      "R14.T6.b the far cascades at a rate of 4 render 4, 2, 3 and 2 passes over the descent's speed and a setting sun, hold every surface of every frame's far maps within one of their texels, and shadow the frame within a third of a stop of every frame's at 99.5% of its terrain texels, its acne unchanged",
      // The every-frame flight's first frame is T1.d's last again, which it reuses (T6.a).
      layersAt(everyFrame.layers) === "- 0123 0123 0123" &&
        layersAt(atFour.layers) === "0123 01 013 01" &&
        layersAt(atFourMaps.layers) === "0123 01 013 01" &&
        within.every(({ compared }) => compared > FAR_MAP_COMPARED_LEAST) &&
        withinShare.every((each) => each >= FAR_MAP_WITHIN_SHARE) &&
        edges.terrain > 0.3 * COMPARISON.widthPx * COMPARISON.heightPx &&
        edgeShare >= 0.995 &&
        Math.abs(acneAtFour.darker - acneEvery.darker) <= DARKER_SHARE_TOLERANCE &&
        Math.abs(acneAtFour.litMean - acneEvery.litMean) <= ACNE_SHARE_TOLERANCE,
      `${path}; layers by frame ${layersAt(atFour.layers)} at 4, ${layersAt(everyFrame.layers)} every frame; the camera ${String(FLIGHT_STEP_M)} m a frame, the sun ${(stepRad * 1e6).toFixed(1)} µrad a frame; far maps held within a texel: cascade 2 ${String(within[0]?.found)} of ${String(within[0]?.compared)} texels, cascade 3 ${String(within[1]?.found)} of ${String(within[1]?.compared)}; caster triangles by frame ${trianglesOf(atFour.triangles)} at 4, ${trianglesOf(everyFrame.triangles)} every frame; ${String(edges.terrain)} terrain texels, ${String(edges.differing)} differing, ${(100 * edgeShare).toFixed(2)}% within a third of a stop, the largest ${edges.largestStops.toFixed(3)} stops; darker than at w = 0 ${String(acneAtFour.darkerTexels)} texels at 4 and ${String(acneEvery.darkerTexels)} every frame, mean lit fraction ${acneAtFour.litMean.toFixed(6)} and ${acneEvery.litMean.toFixed(6)}; digests ${bytesDigest(everyShadowed)}, ${bytesDigest(fourShadowed)}`,
    );
    // R14.T6.a: the passes each frame renders at the setting's geometry over the same flight and
    // then as many frames hovering at its end, with time stopped (the sun still) and running (the
    // sun setting at a day's rate).
    const passesOver = (sunStepRad: number): number[][] => {
      made.setGeometry(HIGH_AT_STRIDE_1);
      const flown: number[][] = [];
      for (let k = 0; k < 2 * FLIGHT_FRAMES; k += 1) {
        const at = viewFrom(
          along(view.cameraM, 1, ahead, FLIGHT_STEP_M * Math.min(k, FLIGHT_FRAMES - 1)),
          CASCADES_DEPRESSION_DEG,
          CASCADES_HEADING_DEG,
        );
        const sun = lighting(CASCADES_SUN_RAD - k * sunStepRad);
        const drawn = made.drawFor(passView.id, frameInput(at, sun, true, performance.now()));
        flown.push((drawn.cascades?.passes ?? []).map((each) => each.layer));
      }
      return flown;
    };
    const stopped = passesOver(0);
    const running = passesOver(DAY_STEP_RAD);
    // Hovering with time stopped, a far cascade the flight's last frames held renders once, at its
    // turn (T6.b), and then none.
    const hovered = stopped.slice(FLIGHT_FRAMES).flat();
    checks.check(
      "R14.T6.a over the descent's speed the near cascades render every frame, time stopped or running; hovering with time stopped they render no more, each far one at most once more, and the last frame none",
      nearEvery(stopped.slice(0, FLIGHT_FRAMES)) &&
        nearEvery(running) &&
        hovered.every((layer) => layer >= 2) &&
        new Set(hovered).size === hovered.length &&
        stopped.at(-1)?.length === 0,
      `${path}; layers by frame, flown then hovering: time stopped ${layersAt(stopped)} (${String(sum(stopped.map((each) => each.length)))} passes); running ${layersAt(running)} (${String(sum(running.map((each) => each.length)))}); the sun ${(DAY_STEP_RAD * 1e6).toFixed(2)} µrad a frame`,
    );
    if (captures) {
      const scale = captureScale(everyShadowed);
      images.push(
        captureOf("r14-t6b-every-frame", everyShadowed, COMPARISON, scale),
        captureOf("r14-t6b-far-at-4", fourShadowed, COMPARISON, scale),
        maskOf("r14-t6b-terrain-mask", everyShadowed, COMPARISON),
      );
    }
    made.dispose();
    pass = null;
    shadows.dispose();
    const after = tally.liveBytes(CASCADE_MEMORY_CATEGORY);
    checks.check(
      "R10.T9.b the cascades' 67,108,864 B are counted under shadows while they live, and released after",
      living === CASCADE_BYTES && after === before,
      `${path}; shadows ${String(before)} B before, ${String(before + living)} B while the set lived (${String(living)} B, expected ${String(CASCADE_BYTES)} B), ${String(after)} B after`,
    );
  } finally {
    pass?.dispose();
    shadows.dispose();
    offChange();
    pool.terminate();
    tally.dispose();
  }
  return images;
}

/**
 * `byIds` drawn from `view` into a frame of its own as the renderer draws a frame by the visibility
 * buffer (plan R14, R14.T2.c to T2.e): its ID raster into a visibility target drawn with the frame's
 * depth, then its resolve over the IDs and its forward draws, loading the frame's colour and depth;
 * read back four channels a texel.
 */
async function texelsByIds(
  engine: RenderEngine,
  name: string,
  view: TerrainView,
  byIds: TerrainVisibility,
  size: { readonly widthPx: number; readonly heightPx: number },
): Promise<Float32Array> {
  const target = engine.createRenderTarget({
    name,
    size,
    format: "rgba16float",
    mips: 1,
    depth: true,
    category: "render-targets",
  });
  let buffer: VisibilityBuffer | null = null;
  try {
    buffer = new VisibilityBuffer(engine, name, target, size);
    const frame = {
      viewRotation: viewRotation4(view.orientation),
      projection: projection(size.widthPx / size.heightPx),
      postProcesses: [],
    };
    // A pass of no draws clears the frame's colour and depth before the raster, as the sky's does.
    target.render({ ...frame, label: name, draws: [] });
    buffer.target.render({ ...frame, label: VISIBILITY_RASTER_LABEL, draws: byIds.raster });
    const ids = buffer.ids;
    target.render({
      ...frame,
      label: VISIBILITY_RESOLVE_LABEL,
      draws: [...byIds.resolve.map((draw) => withVisibilityIds(draw, ids)), ...byIds.forward],
      colourLoad: "load",
    });
    return halfTexels(await engine.readTexture(target.colour));
  } finally {
    buffer?.dispose();
    target.dispose();
  }
}

/** How long the visibility buffer's forms may take to compile on the high setting's path, ms. */
const VISIBILITY_FORMS_TIMEOUT_MS = 60_000;

/**
 * R14.T2.d's frame by the visibility buffer on the high setting under its shadow cascades (`R14.T2.d
 * the cascades' frame by the visibility buffer`), in a part of its own: R10.T9.b's world and pose made
 * again, its pass streamed there, then R14.T1.d's frame, its casters at their cascade's texel,
 * forward and by IDs, from the same selection and residents at the same exposure, at the
 * comparison's size: the resolve's cascades' receiver takes the face's normal from the triangle's
 * edges where the forward fragment takes its place's screen derivatives. With `captures`, both.
 */
export async function checkVisibilityCascades(
  engine: RenderEngine,
  checks: Checks,
  captures = false,
): Promise<CapturedImage[]> {
  const images: CapturedImage[] = [];
  const field = moonLikeFixture("first");
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
  });
  const shadows = new TerrainShadows(engine, { cascades: true });
  let pass: TerrainPass | null = null;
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
    const place = placeOverCentre(CASCADES_EAST_M, CASCADES_NORTH_M);
    const nu = vector(spheroidNormal(MOON_LIKE_FIGURE, place));
    const ground = await pool.groundReadout(field.body, field.seed, {
      originM: vector(surfacePoint(MOON_LIKE_FIGURE, place, 20_000)),
      direction: { x: -nu.x, y: -nu.y, z: -nu.z },
      maxM: 40_000,
      slopeBaselineM: 2,
      padWidthM: 1,
      seasonMeanAnomalyRad: undefined,
    });
    if (ground?.kind !== "ground") {
      throw new Error(`the cascades' pose has no ground under it: ${ground?.kind ?? "no field"}`);
    }
    const view = viewFrom(
      along(vector(ground.sight.hitM), 1, nu, CASCADES_HEIGHT_M),
      CASCADES_DEPRESSION_DEG,
      CASCADES_HEADING_DEG,
    );
    const hold = new LaneHold();
    const made = new TerrainPass({
      engine,
      setting: "high",
      terrain: { ...TERRAIN_SETTINGS.high, cacheBytes: CACHE_BYTES },
      geometry: smokeGeometry("high"),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) => hold.wrap(pool.lane(bake)),
      survey,
      shadows,
      reliefM: () => MOON_LIKE_RELIEF_M,
    });
    made.setReducedMotion(true);
    pass = made;
    await made.ready();
    const passView: TerrainPassView = {
      id: viewId("cascades by IDs"),
      view,
      tauPx: TERRAIN_SETTINGS.high.tauPx,
      weight: 1,
    };
    const light = lighting(CASCADES_SUN_RAD);
    const streamed = await streamedFor(made, pool, hold, passView, light);
    made.setGeometry(EVERY_FRAME);
    const forward = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const forwardTexels = await texelsOf(
      engine,
      "cascades: forward",
      view,
      forward.draws,
      COMPARISON,
    );
    // The visibility buffer's forms asked at the first frame that shades by IDs, made meanwhile.
    made.setGeometry({ ...EVERY_FRAME, shading: "visibility" });
    let byIds = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    await until(() => {
      byIds = made.drawFor(passView.id, frameInput(view, light, true, performance.now()));
      return byIds.visibility !== null;
    }, VISIBILITY_FORMS_TIMEOUT_MS);
    const visibility = byIds.visibility;
    const idTexels =
      visibility === null
        ? null
        : await texelsByIds(engine, "cascades: by IDs", view, visibility, COMPARISON);
    made.setGeometry(HIGH_AT_STRIDE_1);
    const apart = idTexels === null ? null : stopsApart(forwardTexels, idTexels);
    const weight = byIds.cascades?.set.weight ?? 0;
    if (captures && idTexels !== null) {
      const scale = captureScale(forwardTexels);
      images.push(
        captureOf("r14-t2d-cascades-forward", forwardTexels, COMPARISON, scale),
        captureOf("r14-t2d-cascades-by-ids", idTexels, COMPARISON, scale),
      );
    }
    checks.check(
      "R14.T2.d on the high setting under its shadow cascades, the frame by the visibility buffer, its receiver's normal the face's, draws the forward frame: at least 99.5% of its terrain texels within a third of a stop, the rest listed",
      streamed &&
        weight > 0 &&
        apart !== null &&
        apart.terrain > 0.3 * COMPARISON.widthPx * COMPARISON.heightPx &&
        apart.within >= 0.995 * apart.terrain,
      apart === null
        ? `the forms were not made in ${String(VISIBILITY_FORMS_TIMEOUT_MS)} ms`
        : `streamed ${String(streamed)}; the cascades' weight ${weight.toFixed(3)}; ${String(byIds.patches.interior)} interior and ${String(byIds.patches.edge)} edge patches; ${String(visibility?.raster.length)} raster, ${String(visibility?.forward.length)} forward draws; ${String(apart.terrain)} terrain texels, ${String(apart.differing)} differing, ${((100 * apart.within) / apart.terrain).toFixed(3)}% within a third of a stop, the rest ${String(apart.terrain - apart.within)}, the largest ${apart.largestStops.toFixed(3)} stops, forward → by IDs of the brightest: ${idTexels === null ? "—" : beyondThirdStop(forwardTexels, idTexels, COMPARISON.widthPx)}; digests ${bytesDigest(forwardTexels)} forward, ${idTexels === null ? "—" : bytesDigest(idTexels)} by IDs`,
    );
  } finally {
    pass?.dispose();
    shadows.dispose();
    offChange();
    pool.terminate();
  }
  return images;
}

/**
 * The sun's elevation in R14.T6.c's frame, towards the east, rad: 30°, high enough that the
 * crater's east rim leaves the floor about the craft lit (its shadow some 260 m from the rim), low
 * enough that a rock of 2 m casts some 3.5 m of shadow.
 */
const CASTERS_SUN_RAD = (30 * Math.PI) / 180;

/** R14.T6.c's grounded craft's radius, m, whose could-touch region forces the finest bakes about it. */
const CASTERS_CRAFT_RADIUS_M = 10;

/** How far from the craft's ground the test rocks are laid, m. */
const CASTERS_ROCKS_WITHIN_M = 40;

/** The polls, 20 ms apart, over which the frame's rocks must hold their count: a second. */
const CASTERS_HELD_POLLS = 50;

/** How long the rocks may take to be built, compiled and drawn after the streaming, ms. */
const CASTERS_ROCKS_MS = 30_000;

/** How long each of R14.T6.c's passes may stream before its frames are drawn, ms. */
const CASTERS_STREAM_MS = 90_000;

/**
 * R14.T6.c's passes' cache budget, 256 MiB: the craft's forced region holds some 320 patches of the
 * high setting's selection, which the other checks' 32 MiB, some hundred lit slots, cannot.
 */
const CASTERS_CACHE_BYTES = 2 ** 28;

/** The fewest terrain texels the rocks' shadows must darken in R14.T6.c's comparison frame. */
const CASTERS_DARKER_LEAST = 20;

/** The test rocks' least and largest diameters, m (R14.T6.c's 1 to 3 m). */
const CASTERS_ROCK_DIAMETERS_M: readonly [number, number] = [1, 3];

/** The seed of the test rocks' shapes. */
const CASTERS_ROCK_SEED = 0x7265_636b;

/**
 * A lane's laying of each bake with the test rocks of `plan` (plan R14, R14.T6.c; plan R11,
 * R11.T4.b; `casterRocks.ts`): a finest bake with the rocks whose axis its patch holds, each set on
 * its floor; any other bake as it is. `tally` counts the rocks laid and the raised among them.
 */
function withCasterRocks(
  plan: ReadonlyArray<CasterRock>,
  tally: { rocks: number; raised: number },
): (bake: BakedPatch) => BakedPatch {
  return (bake) => {
    const layers = bake.layers;
    if (layers?.rocks === undefined) {
      return bake;
    }
    const laid = layCasterRocks(plan, bake.key, bake.heights);
    tally.rocks += laid.rocks.length;
    tally.raised += laid.raised;
    return { ...bake, layers: { ...layers, rocks: rockLayerFrom(laid.rocks) } };
  };
}

/**
 * `lane` with each bake laid by `lay` before the pass takes it, its drafts' refinement passed on
 * as the lane gives it (R10.T6.a's progressive bake, which the high setting takes).
 */
function layingLane(lane: HeightWorkerLane, lay: (bake: BakedPatch) => BakedPatch): TerrainPool {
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
    refine: (request) => {
      lane.refine(request);
    },
    dropRefinement: (keyString) => {
      lane.dropRefinement(keyString);
    },
    onRefined: (cb) => lane.onRefined(cb),
    get refiningCount(): number {
      return lane.refiningCount;
    },
  };
}

/** Each cascade's rock caster draws of `frame`'s passes, by layer. */
function rockCastsOf(frame: TerrainViewFrame): number[] {
  const byLayer = [0, 0, 0, 0];
  for (const pass of frame.cascades?.passes ?? []) {
    byLayer[pass.layer] = pass.draws.filter((draw) => draw.material.name === "rock-caster").length;
  }
  return byLayer;
}

/** Whether `frame` draws a rock anywhere: in the camera's draws or its caster passes. */
function drawsRocks(frame: TerrainViewFrame): boolean {
  const passes = frame.cascades?.passes ?? [];
  return [...frame.draws, ...passes.flatMap((pass) => pass.draws)].some(
    (draw) => draw.storageBuffers?.["rockPages"] !== undefined,
  );
}

/** The rocks' counters' triangles in each cascade's pass, nearest first. */
function rockCasterTriangles(stats: ReadonlyArray<ClusterPassStats> | null): number[] {
  return [0, 1, 2, 3].map((k) => stats?.[ROCK_CASCADE_PASS + k]?.triangles ?? 0);
}

/** Whether `draw` is a rock's lit draw in a camera's frame. */
function isRockLit(draw: DrawItem): boolean {
  return draw.material.name.startsWith(ROCK_LIT_MATERIAL);
}

/**
 * The rocks' probe frames' size: the comparison's aspect at three times its side, so that a rock
 * some pixels wide in the comparison is mostly interior texels, whose geometric normal its own
 * facet's derivatives give, not a silhouette's (plan R11, R11.T4.b).
 */
const ROCK_PROBE_FRAME = { widthPx: 3 * COMPARISON.widthPx, heightPx: 3 * COMPARISON.heightPx };

/**
 * `draws` drawn from `view` into a probe frame ({@link ROCK_PROBE_FRAME}) with each rock's lit draw
 * by the rocks' self-shadow probe `probe` (`rockProbeMaterialSpec`; plan R11, R11.T4.b): each rock
 * texel (c′, N·L, dot(geometric, n), {@link ROCK_PROBE_MARK} or {@link ROCK_PROBE_LOWER_MARK}),
 * every other texel its own light.
 */
async function rockProbeTexels(
  engine: RenderEngine,
  name: string,
  view: TerrainView,
  draws: ReadonlyArray<DrawItem>,
  probe: MaterialHandle,
): Promise<Float32Array> {
  const probed = draws.map((draw) => (isRockLit(draw) ? { ...draw, material: probe } : draw));
  return texelsOf(engine, name, view, probed, ROCK_PROBE_FRAME);
}

/** The cosine above which a rock texel faces the sun, at its geometric normal (plan R11, R11.T4.b). */
const SUN_FACING_COSINE = 0.5;

/** The rocks' own sun-facing texels against their own casts (plan R11, R11.T4.b). */
interface RockSelfShadow {
  /** The texels both probe frames draw as a rock's. */
  readonly rock: number;
  /** Those facing the sun, N·L above {@link SUN_FACING_COSINE} at their geometric normal. */
  readonly sunFacing: number;
  /** Those of them whose c′ the rocks' casts lower by more than {@link NEVER_BRIGHTER}, relative. */
  readonly darker: number;
  /** Those of them whose c′ the rocks' casts lower by more than half. */
  readonly halved: number;
  /** Their mean c′ with the rocks cast and with no mesh caster. */
  readonly litMeanCast: number;
  readonly litMeanNone: number;
  /** The first halved texels, (x, y) in the probe frame, with their N·L and c′ cast, for the log. */
  readonly halvedAt: ReadonlyArray<readonly [number, number, number, number]>;
  /**
   * The rock texels of either frame whose geometric normal is not on the side of their outward
   * normal, dot(geometric, n) ≤ 0 (the probe's z): turned into the rock.
   */
  readonly inward: number;
  /** The rock texels of the frame with no mesh caster whose outward normal points below the datum's horizon. */
  readonly lower: number;
}

/** Whether a probe texel's alpha is a rock's mark, its outward normal above or below the horizon. */
function isRockMark(alpha: number | undefined): boolean {
  return alpha === ROCK_PROBE_MARK || alpha === ROCK_PROBE_LOWER_MARK;
}

/**
 * The rocks' self-shadow (plan R11, R11.T4.b; r14-t6c-mesh-casters' finding): each sun-facing rock
 * texel's c′ in the probe frame with the rocks cast, `cast`, against the same frame with no mesh
 * caster, `none`.
 */
function rockSelfShadow(cast: Float32Array, none: Float32Array): RockSelfShadow {
  let rock = 0;
  let sunFacing = 0;
  let darker = 0;
  let halved = 0;
  let inward = 0;
  let lower = 0;
  let litCast = 0;
  let litNone = 0;
  const halvedAt: Array<readonly [number, number, number, number]> = [];
  for (let p = 0; p < Math.floor(none.length / 4); p += 1) {
    const mark = none[4 * p + 3];
    if (!isRockMark(cast[4 * p + 3]) || !isRockMark(mark)) {
      continue;
    }
    rock += 1;
    lower += mark === ROCK_PROBE_LOWER_MARK ? 1 : 0;
    inward += (cast[4 * p + 2] ?? 0) > 0 && (none[4 * p + 2] ?? 0) > 0 ? 0 : 1;
    if (!((none[4 * p + 1] ?? 0) > SUN_FACING_COSINE)) {
      continue;
    }
    sunFacing += 1;
    const withCasts = cast[4 * p] ?? Number.NaN;
    const without = none[4 * p] ?? Number.NaN;
    litCast += withCasts;
    litNone += without;
    darker += withCasts < without * (1 - NEVER_BRIGHTER) ? 1 : 0;
    if (withCasts < without / 2) {
      halved += 1;
      if (halvedAt.length < 12) {
        halvedAt.push([
          p % ROCK_PROBE_FRAME.widthPx,
          Math.floor(p / ROCK_PROBE_FRAME.widthPx),
          none[4 * p + 1] ?? Number.NaN,
          withCasts,
        ]);
      }
    }
  }
  return {
    rock,
    sunFacing,
    darker,
    halved,
    litMeanCast: litCast / Math.max(1, sunFacing),
    litMeanNone: litNone / Math.max(1, sunFacing),
    halvedAt,
    inward,
    lower,
  };
}

/**
 * Plan R14, R14.T6.c's acceptance on the run's adapter (`R14.T6.c the rocks' casters on the
 * cluster cull`), in a named part of its own (`--part=casters`): the rocks cast into the high
 * setting's shadow cascades through their consumer's cascade passes, against the same frame with
 * no mesh caster (`meshCasters` off, the Mac pair `mesh-casters`' B side), and by the way back.
 *
 * @remarks
 * A high pass with cascades of its own, streamed to R10.T9.b's view over the crater's floor (40 m
 * up, looking south-east 20° down), a 10 m craft grounded where the view's axis meets the floor,
 * some 110 m ahead (its could-touch region forcing the finest bakes about it), and the finest bakes
 * within 40 m of it laid with test rocks of 1 to 3 m on the floor under them, none able to shadow
 * another's sun side, the one at the craft's foot raised clear of it ({@link withCasterRocks}),
 * the sun 30° up in the east, its frames drawn at the comparison's 320 × 180, its cache
 * {@link CASTERS_CACHE_BYTES}. Once the rocks are built, compiled and drawn and their count has
 * held for a second, it checks:
 *
 * - the rocks cast into each cascade their patches are admitted to, by their caster after the
 *   terrain's casters, and their counters count their clusters in the nearest;
 * - their shadows darken some of the ground and brighten no texel against the same frame with no
 *   mesh caster, and move the nearest layer;
 * - their own sun-facing texels (N·L above {@link SUN_FACING_COSINE} at their geometric normal),
 *   drawn by the rocks' self-shadow probe, are darkened by more than half by the rocks' casts in no
 *   larger a share than R14.T6.b's {@link ACNE_SHARE_TOLERANCE} (plan R11, R11.T4.b: their acne
 *   under the terrain's receiver offset and their own caster bias, `ROCK_CASTER_DEPTH_BIAS`);
 * - the test rocks are laid so (on the CPU), and every rock texel's geometric normal, the receiver
 *   offset's, faces out of its rock (plan R11, R11.T4.b);
 * - with them cast, a still camera's next frame with time paused renders none of the four
 *   cascades, its frame and layers the frame before's, byte for byte (R14.T6.a);
 * - the way back (`GEOMETRY_BEFORE_R14`) casts no rock and draws none, as before plan R14;
 * - and a low pass of its own over the same place draws no cascade and casts no rock, its rocks
 *   drawn by the camera's passes alone.
 *
 * Each check logs the caster triangles by cascade, the terrain's and the rocks', with the rocks
 * cast and without.
 */
export async function checkMeshCasters(engine: RenderEngine, checks: Checks): Promise<void> {
  const unclipped = engine.capabilities.depthClipControl;
  const path = unclipped
    ? "unclipped: depth-clip-control, the casters pancaked"
    : "pulled back: no depth-clip-control, the near plane at the caster reach";
  const field = moonLikeFixture("first");
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
  });
  const shadows = new TerrainShadows(engine, { cascades: true });
  const lowShadows = new TerrainShadows(engine, { cascades: false });
  const made: TerrainPass[] = [];
  const madeMaterials: MaterialHandle[] = [];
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
    /** The field's own ground under the place `eastM` east and `northM` north of the centre's. */
    const groundAt = async (eastM: number, northM: number): Promise<Xyz> => {
      const place = placeOverCentre(eastM, northM);
      const down = vector(spheroidNormal(MOON_LIKE_FIGURE, place));
      const ground = await pool.groundReadout(field.body, field.seed, {
        originM: vector(surfacePoint(MOON_LIKE_FIGURE, place, 20_000)),
        direction: { x: -down.x, y: -down.y, z: -down.z },
        maxM: 40_000,
        slopeBaselineM: 2,
        padWidthM: 1,
        seasonMeanAnomalyRad: undefined,
      });
      if (ground?.kind !== "ground") {
        throw new Error(`the casters' place has no ground under it: ${ground?.kind ?? "no field"}`);
      }
      return vector(ground.sight.hitM);
    };
    // R10.T9.b's view over the crater's floor, which settles, and the craft on the floor where its
    // view's axis meets it, some 110 m ahead.
    const nu = vector(
      spheroidNormal(MOON_LIKE_FIGURE, placeOverCentre(CASCADES_EAST_M, CASCADES_NORTH_M)),
    );
    const view = viewFrom(
      along(await groundAt(CASCADES_EAST_M, CASCADES_NORTH_M), 1, nu, CASCADES_HEIGHT_M),
      CASCADES_DEPRESSION_DEG,
      CASCADES_HEADING_DEG,
    );
    const aheadM = CASCADES_HEIGHT_M / Math.tan((CASCADES_DEPRESSION_DEG * Math.PI) / 180);
    const headingRad = (CASCADES_HEADING_DEG * Math.PI) / 180;
    const foot = await groundAt(
      CASCADES_EAST_M + aheadM * Math.sin(headingRad),
      CASCADES_NORTH_M + aheadM * Math.cos(headingRad),
    );
    const craft: GroundContact = { positionM: foot, radiusM: CASTERS_CRAFT_RADIUS_M };
    const light = lighting(CASTERS_SUN_RAD);
    const sun = light.lights[0]?.direction;
    if (sun === undefined) {
      throw new Error("the casters part's lighting has its sun");
    }
    // The test rocks: on the floor about the craft, none shadowing another's sun side, the one at
    // the craft's foot raised clear of the floor (plan R11, R11.T4.b).
    const plan = casterRockPlan({
      figure: MOON_LIKE_FIGURE,
      footM: foot,
      sun,
      withinM: CASTERS_ROCKS_WITHIN_M,
      diametersM: CASTERS_ROCK_DIAMETERS_M,
      seed: CASTERS_ROCK_SEED,
    });
    const apart = sunSideShadowed(plan, sun);
    const laidRocks = { rocks: 0, raised: 0 };
    const laying = withCasterRocks(plan, laidRocks);
    // The bakes landed and those laid with rocks, for the log.
    const tally = { landed: 0, laid: 0 };
    const lay = (bake: BakedPatch): BakedPatch => {
      const laid = laying(bake);
      tally.landed += 1;
      tally.laid += laid === bake ? 0 : 1;
      return laid;
    };
    /** A pass on `setting` over the place, its bakes laid with the test rocks, streamed. */
    const passOn = async (
      setting: "high" | "low",
    ): Promise<{
      readonly pass: TerrainPass;
      readonly passView: TerrainPassView;
      readonly settled: boolean;
      readonly streaming: string;
    }> => {
      const hold = new LaneHold();
      const pass = new TerrainPass({
        engine,
        setting,
        terrain: { ...TERRAIN_SETTINGS[setting], cacheBytes: CASTERS_CACHE_BYTES },
        geometry: smokeGeometry(setting),
        planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
        source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
        createPool: (bake) => hold.wrap(layingLane(pool.lane(bake), lay)),
        survey,
        shadows: setting === "high" ? shadows : lowShadows,
        reliefM: () => MOON_LIKE_RELIEF_M,
        rocks: { createBuilder: () => new InThreadRockPageBuilder() },
      });
      made.push(pass);
      // The frames compared byte for byte: the time morph's changes cut at their first draw.
      pass.setReducedMotion(true);
      await pass.ready();
      const passView: TerrainPassView = {
        id: viewId(`casters ${setting}`),
        view,
        tauPx: TERRAIN_SETTINGS[setting].tauPx,
        weight: 1,
      };
      const started = performance.now();
      const settled = await streamedFor(
        pass,
        pool,
        hold,
        passView,
        light,
        [craft],
        CASTERS_STREAM_MS,
      );
      const frame = pass.drawFor(passView.id, frameInput(view, light, false, performance.now()));
      const selection = pass.lastStep?.selection;
      const streaming = `${setting} settled ${String(settled)} in ${((performance.now() - started) / 1_000).toFixed(1)} s, ${String(frame.patches.interior)} interior and ${String(frame.patches.edge)} edge patches, missing ${String(frame.missing)}, standing in ${String(frame.standingIn)}; ${String(tally.laid)} of ${String(tally.landed)} bakes laid with rocks; selection ${String(selection?.patches.size)} patches, limited ${String(selection?.limited)}`;
      return { pass, passView, settled, streaming };
    };
    /**
     * Draws `pass`'s view, without its cascades, until its rocks draw and hold their count: the
     * count, and whether it held.
     */
    const rocksDrawn = async (
      pass: TerrainPass,
      passView: TerrainPassView,
    ): Promise<{ readonly count: number; readonly held: boolean }> => {
      let count = 0;
      let polls = 0;
      const steady = await until(() => {
        pass.step({ views: [passView], grounded: [craft] });
        const frame = pass.drawFor(passView.id, frameInput(view, light, false, performance.now()));
        const now = frame.rocks?.rocks ?? 0;
        polls = now > 0 && now === count ? polls + 1 : 0;
        count = now;
        return polls >= CASTERS_HELD_POLLS;
      }, CASTERS_ROCKS_MS);
      return { count, held: steady };
    };
    const high = await passOn("high");
    const { pass, passView } = high;
    // At stride 1, every cascade rendered every frame: the casters' checks alone.
    pass.setGeometry(EVERY_FRAME);
    const rocks = await rocksDrawn(pass, passView);
    pass.measureClusters(true);
    const cast = pass.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const castTexels = await texelsOf(engine, "casters: rocks cast", view, cast.draws, COMPARISON);
    // The rocks' self-shadow probe, compiled for their draws' mesh, drawn over the maps as cast.
    const rockMeshes = [...new Set(cast.draws.filter(isRockLit).map((draw) => draw.mesh))];
    const probe = await engine
      .createMaterialAsync(rockProbeMaterialSpec(), ["rgba16float"], rockMeshes)
      .catch((error: unknown) => (error instanceof Error ? error.message : String(error)));
    if (typeof probe !== "string") {
      madeMaterials.push(probe);
    }
    const castProbe =
      typeof probe === "string"
        ? null
        : await rockProbeTexels(engine, "casters: rocks' probe, cast", view, cast.draws, probe);
    const target = shadows.target;
    const layerCount = target?.layers ?? 0;
    const layersCast =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, layerCount, target.sizePx);
    // Each read waits on the device, and so on the counters' read of the frame before it.
    const castStats = pass.clusterStats(passView.id);
    const castRockStats = pass.rockClusterStats(passView.id);
    const castCascades = cast.cascades;
    const rockCasters = castCascades?.rockCasters ?? [0, 0, 0, 0];
    const rockDraws = rockCastsOf(cast);
    const terrainCast = casterTriangles(castCascades?.litMeshCasters ?? [], castStats);
    const rocksCast = rockCasterTriangles(castRockStats);
    const afterTerrain = (castCascades?.passes ?? []).every((each) => {
      const first = each.draws.findIndex((draw) => draw.material.name === "rock-caster");
      return (
        first < 0 || each.draws.slice(first).every((draw) => draw.material.name === "rock-caster")
      );
    });
    checks.check(
      "R14.T6.c the rocks cast into each cascade their patches are admitted to through their consumer's cascade passes, by their caster after the terrain's casters, counted in the nearest",
      high.settled &&
        rocks.held &&
        rocks.count > 0 &&
        (castCascades?.passes.length ?? 0) === 4 &&
        rockCasters[0] > 0 &&
        (rockDraws[0] ?? 0) > 0 &&
        rockDraws.every((n, k) => n > 0 === (rockCasters[k] ?? 0) > 0) &&
        afterTerrain &&
        castRockStats !== null &&
        (castRockStats[ROCK_CASCADE_PASS]?.clusters ?? 0) > 0,
      `${path}; ${high.streaming}; ${String(rocks.count)} rocks drawn${rocks.held ? "" : ", their count not held"} in ${JSON.stringify(cast.rocks ?? null)}; rock instances cast by cascade ${rockCasters.join(", ")}, their caster draws ${rockDraws.join(", ")}; caster triangles by cascade, the terrain's ${terrainCast.join(", ")}, the rocks' ${rocksCast.join(", ")} (clusters ${clustersOf(castRockStats)})`,
    );
    // R14.T6.a with the rocks cast: the same frame again, of a still camera with time paused.
    const again = pass.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const againTexels = await texelsOf(engine, "casters: reused", view, again.draws, COMPARISON);
    const layersAgain =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, layerCount, target.sizePx);
    const reused = again.cascades?.reused ?? [];
    checks.check(
      "R14.T6.c with the rocks cast, a still camera's next frame with time paused renders none of the 4 cascades, and shadows the frame and keeps the layers of the frame before, byte for byte (R14.T6.a)",
      again.cascades?.passes.length === 0 &&
        reused.length === 4 &&
        reused.every(Boolean) &&
        bytesDigest(againTexels) === bytesDigest(castTexels) &&
        layersAgain.join() === layersCast.join(),
      `${path}; passes ${String(again.cascades?.passes.length)}, reused ${reused.map((each) => (each ? 1 : 0)).join("")}; digests ${bytesDigest(againTexels)}, ${bytesDigest(castTexels)} the frame before; layers ${layersAgain.join(", ")}`,
    );
    // The same frame with no mesh caster (the Mac pair's B side), from the same selection and
    // residents: the rocks drawn as before, casting none.
    pass.setGeometry({ ...EVERY_FRAME, meshCasters: "off" });
    const none = pass.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const noneTexels = await texelsOf(
      engine,
      "casters: no rock cast",
      view,
      none.draws,
      COMPARISON,
    );
    const noneProbe =
      typeof probe === "string"
        ? null
        : await rockProbeTexels(engine, "casters: rocks' probe, none", view, none.draws, probe);
    const layersNone =
      target === null
        ? ["none"]
        : await layerDigests(engine, target.depth, layerCount, target.sizePx);
    const noneStats = pass.clusterStats(passView.id);
    const terrainNone = casterTriangles(none.cascades?.litMeshCasters ?? [], noneStats);
    const seen = againstUnshadowed(castTexels, noneTexels);
    const finite = castTexels.every(Number.isFinite) && noneTexels.every(Number.isFinite);
    checks.check(
      "R14.T6.c the rocks' shadows darken the ground and brighten no texel against the same frame with no mesh caster, and move the nearest layer",
      finite &&
        rockCastsOf(none).every((n) => n === 0) &&
        (none.cascades?.rockCasters ?? []).every((n) => n === 0) &&
        none.draws.length === cast.draws.length &&
        seen.darker >= CASTERS_DARKER_LEAST &&
        seen.brighter <= NEVER_BRIGHTER &&
        layersNone[0] !== layersCast[0],
      `${path}; finite ${String(finite)}; terrain ${String(seen.terrain)} texels, ${String(seen.darker)} darker with the rocks cast, ${String(seen.halved)} of them by more than half, the most brighter ${seen.brighter.toExponential(2)} (at most ${String(NEVER_BRIGHTER)}); caster triangles by cascade, the terrain's ${terrainNone.join(", ")} without the rocks' casts, ${terrainCast.join(", ")} and the rocks' ${rocksCast.join(", ")} with them; digests ${bytesDigest(castTexels)} cast, ${bytesDigest(noneTexels)} none; layers ${layersCast.join(", ")} cast, ${layersNone.join(", ")} none`,
    );
    // Plan R11, R11.T4.b: the rocks' own acne under their casts, a check and not a fix.
    const self =
      castProbe === null || noneProbe === null ? null : rockSelfShadow(castProbe, noneProbe);
    checks.check(
      "R11.T4.b the rocks' own sun-facing texels (N·L > 0.5 at their geometric normal) are darkened by more than half by the rocks' casts in no more than ACNE_SHARE_TOLERANCE's 2.5 × 10⁻⁴ of them, under the terrain's receiver offset and the rocks' own caster bias",
      self !== null &&
        self.sunFacing > 0 &&
        self.halved / self.sunFacing <= ACNE_SHARE_TOLERANCE &&
        self.litMeanCast <= self.litMeanNone,
      self === null
        ? `${path}; the probe was not made: ${typeof probe === "string" ? probe : "no frame"}`
        : `${path}; ${String(cast.draws.filter(isRockLit).length)} rock draws; ${String(self.rock)} rock texels, ${String(self.sunFacing)} sun-facing; ${String(self.darker)} of those darker with the rocks cast, ${String(self.halved)} by more than half (share ${(self.halved / Math.max(1, self.sunFacing)).toExponential(2)}, at most ${String(ACNE_SHARE_TOLERANCE)})${self.halvedAt.length > 0 ? ` at ${self.halvedAt.map(([x, y, nl, c]) => `(${String(x)}, ${String(y)}: N·L ${nl.toFixed(2)}, c′ ${c.toFixed(2)})`).join(" ")}` : ""}; their mean c′ ${self.litMeanCast.toFixed(6)} cast, ${self.litMeanNone.toFixed(6)} none`,
    );
    // Plan R11, R11.T4.b: the check measures acne alone, and the rocks' normals face out.
    checks.check(
      "R11.T4.b the casters part's test rocks stand on the floor under them, none able to shadow another's sun side (on the CPU), one raised clear of the floor, and every rock texel's geometric normal faces out of its rock (dot(geometric, n) > 0)",
      apart === null &&
        laidRocks.raised > 0 &&
        self !== null &&
        self.rock > 0 &&
        self.lower > 0 &&
        self.inward === 0,
      `${path}; ${String(plan.length)} rocks planned, ${String(laidRocks.rocks)} laid, ${String(laidRocks.raised)} of them the raised; ${apart === null ? "none can shadow another's sun side" : `rocks ${String(apart[0])} and ${String(apart[1])} could shadow one another's sun side`}; ${self === null ? "no probe" : `${String(self.rock)} rock texels, ${String(self.lower)} of them below their datum's horizon, ${String(self.inward)} turned into their rock`}`,
    );
    // The way back: as before plan R14, no rock drawn or cast.
    pass.setGeometry(GEOMETRY_BEFORE_R14);
    const back = pass.drawFor(passView.id, frameInput(view, light, true, performance.now()));
    const backTriangles = casterTriangles(back.cascades?.litMeshCasters ?? [], null);
    checks.check(
      "R14.T6.c the way back casts no rock and draws none, as before plan R14",
      !drawsRocks(back) &&
        (back.cascades?.rockCasters ?? []).every((n) => n === 0) &&
        (back.cascades?.passes.length ?? 0) === 4,
      `${path}; rocks ${JSON.stringify(back.rocks ?? null)}; caster passes ${String(back.cascades?.passes.length)}, rock instances cast ${(back.cascades?.rockCasters ?? []).join(", ")}; the lit mesh's caster triangles by cascade ${backTriangles.join(", ")}`,
    );
    pass.measureClusters(false);
    pass.dispose();
    made.splice(made.indexOf(pass), 1);
    // The low setting: no cascades, its rocks the craft's region's, drawn by the camera alone.
    const low = await passOn("low");
    const lowRocks = await rocksDrawn(low.pass, low.passView);
    low.pass.measureClusters(true);
    const lowFrame = low.pass.drawFor(
      low.passView.id,
      frameInput(view, light, true, performance.now()),
    );
    await texelsOf(engine, "casters: low", view, lowFrame.draws, COMPARISON);
    const lowRockStats = low.pass.rockClusterStats(low.passView.id);
    checks.check(
      "R14.T6.c the low setting draws no cascade and casts no rock, its rocks drawn by the camera's passes alone",
      low.settled &&
        lowRocks.held &&
        lowRocks.count > 0 &&
        lowFrame.cascades === null &&
        low.pass.counts(low.passView.id)?.casterTriangles === null &&
        (lowRockStats === null || lowRockStats.length === ROCK_CASCADE_PASS),
      `${low.streaming}; ${String(lowRocks.count)} rocks drawn${lowRocks.held ? "" : ", their count not held"} in ${JSON.stringify(lowFrame.rocks ?? null)}; cascades ${lowFrame.cascades === null ? "none" : "drawn"}; the rocks' counters' passes ${lowRockStats === null ? "not back" : lowRockStats.map((each) => `${each.label} ${String(each.clusters)}`).join(", ")}`,
    );
  } finally {
    for (const each of made) {
      each.dispose();
    }
    for (const material of madeMaterials) {
      engine.releaseMaterial(material);
    }
    shadows.dispose();
    lowShadows.dispose();
    offChange();
    pool.terminate();
  }
}
