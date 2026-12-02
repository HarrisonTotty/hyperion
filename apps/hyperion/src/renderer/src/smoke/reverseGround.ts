/**
 * The smoke harness's `reverse` part over the live pass (fix-seam-pinholes; the owner's black-edges
 * report, part 2): the free camera's reverse flown low over steep ground below the datum through
 * `VIEW`'s live terrain path on the low setting, with no pinhole through the terrain.
 *
 * @remarks
 * The site is the Moon-like fixture's first survey, which lies wholly below the datum (some 200 to
 * 2,100 m), at a vertex over ground about 460 m under it and some 30° steep. A pass of the low
 * setting streams it in lockstep with its two height workers (`lockstep.ts`), as the frame check's
 * passes do, first from 1.5 km over the site until nothing stands in, and then from each view of
 * the flight: 2 m over the ground there, looking 12° below the horizontal uphill, then backed away
 * along the look by 6 m and 40 m, as the reverse flies, and across the slope from 2 m and 40 m back.
 * Each view draws the frame of its first step, the patches the pass has streamed so far and their
 * stand-ins, as a frame of a flight does, into a scene target of the low setting's 1280 × 720 with
 * its depth, the body handed over, its plan's mesh draws and its terrain's, as `PhotorealRenderer`'s
 * bodies pass draws them. In lockstep each view draws the same patches whatever the workers' pace.
 *
 * A pinhole is a texel no draw reached (depth 0) with drawn texels either side of it, across or
 * down: the composite draws it black, a ray that meets the ground with no depth taking no
 * transmittance to space. The check fails on any. On 6f880cd8 the view 40 m back uphill drew 153 in
 * a line along the seam between a level-17 patch and its neighbour's stand-in, the strides having
 * moved the measured patch's edge by up to its level's stride error (`terrain/strideEdges.ts`): below
 * the datum a skirt's foot hung only its bake's depth under its edge, 0 at the finest level, which
 * closed nothing (above it the foot reaches the datum). Elsewhere in such a flight a frame may hold
 * a few pinholes inside a patch, where two of its blocks drawn at different strides meet in a
 * T-junction whose sliver the rasteriser's sub-pixel snap opens (SwiftShader's 4 bits), which no
 * skirt is under; none shows in these views (fix-seam-pinholes' results).
 */

import { add, cross, dot, normalise, scale, sub, type Vec3 } from "../geometry/vec3";
import { PROVISIONAL_PHOTOMETRY } from "../view/appearance/fromWire";
import {
  type BodyFrameOptions,
  type LitBodyInput,
  LitBodyRenderer,
  planLitBodies,
} from "../view/bodies/draw";
import {
  DEFAULT_FOV_DEG,
  NEAR_PLANE_M,
  perspectiveReversedInfinite,
  viewRotation4,
} from "../view/camera/projection";
import { lookAlong } from "../view/camera/quaternion";
import { viewId } from "../view/camera/state";
import { IDENTITY_ROTATION } from "../view/coords/rotation";
import type { DrawItem, RenderEngine } from "../view/engine/types";
import { DISC_ANNULI_LOW } from "../view/lighting/annuli";
import { sunLikeHostDisc } from "../view/lighting/hostDisc";
import { PLANETSHINE_SOURCES_LOW } from "../view/lighting/planetshine";
import { PHOTOREAL_PASS_LABELS } from "../view/photoreal/passes";
import { createSceneTarget } from "../view/photoreal/sceneTarget";
import { TERRAIN_SETTINGS } from "../view/quality/qualitySetting";
import { AU_M } from "../view/scenes/kept";
import { CoverageMask } from "../view/terrain/coverage";
import {
  type FrameTerrainSource,
  LiveFrameTerrain,
  terrainViewOf,
} from "../view/terrain/frameTerrain";
import { heldGroundUnder } from "../view/terrain/grounded";
import { handoverTauPx } from "../view/terrain/handover";
import type { PatchKey } from "../view/terrain/patchKey";
import { planetGeometry } from "../view/terrain/planet";
import { SurveyedCells } from "../view/terrain/surveyLookup";
import { TerrainPass } from "../view/terrain/terrainPass";
import { HeightWorkerPool } from "../view/terrain/workers/pool";
import { emptyDrawList, viewStrokesAt } from "../view/wireframe/drawList";
import { WIREFRAME_MATERIALS } from "../view/wireframe/submit";
import { moonLikeFixture } from "../test/moonLikeFixture";
import { smokeGeometry } from "./geometry";
import { type Checks, halfTexels, pause } from "./harness";
import { MOON_LIKE } from "./litTerrain";
import { LaneHold, type LockstepStep, settleInLockstep } from "./lockstep";
import { datumAt, type Pose } from "./surveyEdge";

/** The frames' size, px: the low setting's 720p window, at which `VIEW` selects. */
const FRAME = { widthPx: 1280, heightPx: 720 } as const;

/** The pre-exposure the frames are drawn at. */
const EXPOSURE = 1e-4;

/** How long the workers may take over the field, ms. */
const FIELD_TIMEOUT_MS = 60_000;

/** How long the pass may stream the overhead view, and a flight's step wait for its bakes, ms. */
const STREAM_TIMEOUT_MS = 120_000;

/** The view's name, as the session knows `VIEW`'s primary. */
const VIEW = viewId("view");

/** The Moon-like figure with no pole known, as the passes' selection reads it. */
const MOON_LIKE_FIGURE = { ...MOON_LIKE, pole: null };

/**
 * The relief the hand-over reads, m: the survey's own some kilometres, so that the body stays handed
 * over from under its datum, where `limbDistanceM` is 0.
 */
const RELIEF_M = 5_000;

/** The site: a vertex of a level-8 patch of the first survey, over ground 460 m under the datum. */
const SITE: { readonly key: PatchKey; readonly x: number; readonly y: number } = {
  key: { face: 1, level: 8, i: 92, j: 89 },
  x: 54,
  y: 22,
};

/** The height the pass is first streamed from over the site, m. */
const OVERHEAD_M = 1_500;

/** The flight's first height over the ground, m, and its look's depression, degrees. */
const START_HEIGHT_M = 2;
const DEPRESSION_DEG = 12;

/** The distance the ground's slope is taken across, m: a few quads of the finest level. */
const SLOPE_BASE_M = 2;

/**
 * The flight's views: the look's azimuth from uphill about the site's normal, degrees, and how far
 * the view stands back along its look from its first, m.
 */
const VIEWS: ReadonlyArray<{ readonly azimuthDeg: number; readonly backM: number }> = [
  { azimuthDeg: 0, backM: 0 },
  { azimuthDeg: 0, backM: 6 },
  { azimuthDeg: 0, backM: 40 },
  { azimuthDeg: 90, backM: 0 },
  { azimuthDeg: 90, backM: 40 },
];

/** The least share of a frame's texels its terrain must draw. */
const DRAWN_SHARE = 0.5;

/** The body as the low setting's view lights it, handed over. */
function bodyOf(pose: Pose): LitBodyInput {
  return {
    id: "5e5e000000000000.0003",
    centreM: scale(pose.cameraM, -1),
    figure: { ...MOON_LIKE, pole: { x: 0, y: 0, z: 1 } },
    photometry: PROVISIONAL_PHOTOMETRY,
    rotation: IDENTITY_ROTATION,
    handoverReliefM: RELIEF_M,
    lighting: undefined,
  };
}

/** A frame's lit bodies options, as the low setting's view takes them. */
function optionsOf(pose: Pose): BodyFrameOptions {
  return {
    camera: pose.camera,
    viewport: FRAME,
    presentedPx: FRAME,
    exposureScale: EXPOSURE,
    annuli: DISC_ANNULI_LOW,
    planetshine: PLANETSHINE_SOURCES_LOW,
    setting: "low",
  };
}

/** The view's frame terrain over `pass` and the body's mask, `VIEW`'s session's seams. */
function sourceOf(pass: TerrainPass, mask: CoverageMask): FrameTerrainSource {
  return {
    drawTerrain: (view, _body, input) => pass.drawFor(view, input),
    coverageMask: () => mask.texture,
    coverageWhole: () => mask.whole,
    drawLateTerrain: (view, _body, byIds) => pass.lateDrawFor(view, byIds),
    pass: () => pass,
  };
}

/** One step of the pass from a pose: its bodies pass's draws, and whether the body was handed over. */
interface GroundFrame {
  readonly draws: ReadonlyArray<DrawItem>;
  readonly handedOver: boolean;
}

/**
 * Steps `pass` from `pose` and makes the frame's bodies pass, as `VIEW`'s loop and drawer do, the body
 * handed over the frame before.
 */
function frameOf(
  pass: TerrainPass,
  mask: CoverageMask,
  renderer: LitBodyRenderer,
  pose: Pose,
): GroundFrame {
  const base = bodyOf(pose);
  const view = terrainViewOf(base, pose.camera, FRAME);
  if (view === null) {
    throw new Error("the body turns");
  }
  pass.step({
    views: [{ id: VIEW, view, tauPx: handoverTauPx("photorealistic", "low"), weight: 1 }],
    grounded: [],
  });
  const terrain = new LiveFrameTerrain(sourceOf(pass, mask), {
    view: VIEW,
    camera: pose.camera,
    presentedPx: FRAME,
    exposureScale: EXPOSURE,
    occluderSlopePx: emptyDrawList(viewStrokesAt(1)).occluderSlopePx,
    nowMs: performance.now(),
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
    new Map([[body.id, "terrain"]]),
  );
  const terrainDraws = terrain.draws(plan, [body]);
  return {
    draws: [...renderer.meshDraws(plan), ...terrainDraws],
    handedOver: plan.meshes[0]?.role.kind === "handed-over" && terrainDraws.length >= 1,
  };
}

/** Waits for `done`, polling every 20 ms, up to `timeoutMs`; whether it came. */
async function until(done: () => boolean, timeoutMs: number): Promise<boolean> {
  const started = performance.now();
  while (!done()) {
    if (performance.now() - started > timeoutMs) {
      return false;
    }
    // The workers answer on the event loop.
    // oxlint-disable-next-line no-await-in-loop
    await pause(20);
  }
  return true;
}

/** A frame's depth read back, reversed-Z: 0 where no draw reached. */
async function drawnDepth(
  engine: RenderEngine,
  pose: Pose,
  draws: ReadonlyArray<DrawItem>,
): Promise<Float32Array> {
  const target = createSceneTarget(engine, "smoke reverse ground frame", FRAME);
  try {
    const depth = target.depth;
    if (depth === null) {
      throw new Error("the scene target has no depth");
    }
    target.render({
      viewRotation: viewRotation4(pose.camera.orientation),
      projection: perspectiveReversedInfinite(
        pose.camera.fovXRad,
        FRAME.widthPx / FRAME.heightPx,
        NEAR_PLANE_M,
      ),
      postProcesses: [],
      label: PHOTOREAL_PASS_LABELS.bodies,
      draws,
    });
    const [colour, depthBytes] = await Promise.all([
      engine.readTexture(target.colour),
      engine.readTexture(depth),
    ]);
    if (!halfTexels(colour).every(Number.isFinite)) {
      throw new Error("the frame is not finite");
    }
    return new Float32Array(depthBytes);
  } finally {
    target.dispose();
  }
}

/** A frame's pinholes (see the module's remarks), and its terrain's texels: those any draw reached. */
interface Pinholes {
  readonly pinholes: number;
  readonly drawn: number;
}

/**
 * The pinholes of a frame whose depth is `depth`: below the first drawn texel of their column, so
 * that a notch in the skyline is none.
 */
function pinholesOf(depth: Float32Array): Pinholes {
  const { widthPx, heightPx } = FRAME;
  const drawnAt = (x: number, y: number): boolean => (depth[y * widthPx + x] ?? 0) > 0;
  const top = Array.from({ length: widthPx }, (_, x) => {
    let y = 0;
    while (y < heightPx && !drawnAt(x, y)) {
      y += 1;
    }
    return y;
  });
  let pinholes = 0;
  let drawn = 0;
  for (let y = 0; y < heightPx; y += 1) {
    for (let x = 0; x < widthPx; x += 1) {
      if (drawnAt(x, y)) {
        drawn += 1;
      } else if (
        x > 0 &&
        y > (top[x] ?? heightPx) &&
        x + 1 < widthPx &&
        y + 1 < heightPx &&
        ((drawnAt(x - 1, y) && drawnAt(x + 1, y)) || (drawnAt(x, y - 1) && drawnAt(x, y + 1)))
      ) {
        pinholes += 1;
      }
    }
  }
  return { pinholes, drawn };
}

/** The `reverse` part's flight over the live pass (the module's remarks). */
export async function checkReverseGround(engine: RenderEngine, checks: Checks): Promise<void> {
  const field = moonLikeFixture("first");
  const pool = new HeightWorkerPool({
    workers: 2,
    createWorker: () =>
      new Worker(new URL("../view/terrain/workers/height.worker.ts", import.meta.url), {
        type: "module",
      }),
  });
  const survey = new SurveyedCells();
  const mask = new CoverageMask(engine, "reverse ground smoke: coverage mask");
  const offChange = pool.onFieldChange((change) => {
    survey.add(change);
    mask.survey(change);
  });
  const hold = new LaneHold();
  const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
  let made: TerrainPass | null = null;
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
    made = new TerrainPass({
      engine,
      setting: "low",
      terrain: TERRAIN_SETTINGS.low,
      geometry: smokeGeometry("low"),
      planet: planetGeometry(MOON_LIKE_FIGURE, pool.fieldLevels(field.body)),
      source: { kind: "body", body: field.body, detailSeed: field.seed, weights: "baked" },
      createPool: (bake) => hold.wrap(pool.lane(bake)),
      survey,
    });
    const pass = made;
    // Frames of one pose drawn at different times draw alike: the time morph's changes cut at their
    // first draw, as under reduced motion.
    pass.setReducedMotion(true);
    await pass.ready();
    const streamed = (): boolean =>
      pool.queuedCount === 0 &&
      pool.inFlightCount === 0 &&
      pool.waitingCount === 0 &&
      pass.refining === 0;
    const site = datumAt(SITE.key, SITE.x, SITE.y);
    const nu = site.nu;
    const camera = (forward: Vec3): Pose["camera"] => ({
      orientation: lookAlong(forward, nu),
      fovXRad: (DEFAULT_FOV_DEG * Math.PI) / 180,
    });
    // The star at the site's zenith, and the pass streamed from over the site until nothing stands
    // in, so that its resident heights hold the ground there.
    const overhead: Pose = {
      cameraM: add(site.p, scale(nu, OVERHEAD_M)),
      camera: camera(scale(nu, -1)),
      sun: nu,
    };
    hold.release();
    const settled = await settleInLockstep(
      (): LockstepStep<GroundFrame> => {
        const frame = frameOf(pass, mask, renderer, overhead);
        const drawSet = pass.lastStep?.drawSet;
        return {
          done:
            frame.handedOver &&
            drawSet !== undefined &&
            drawSet.missing === 0 &&
            drawSet.standingIn === 0 &&
            pass.refining === 0,
          frame,
          drawSet,
          resting: pass.bandsAtTarget(VIEW),
        };
      },
      streamed,
      STREAM_TIMEOUT_MS,
    );
    const groundUnder = heldGroundUnder(MOON_LIKE_FIGURE, pass.heights);
    const ground = groundUnder(site.p).groundPointM;
    const heightOf = (p: Vec3): number => dot(sub(groundUnder(p).groundPointM, site.p), nu);
    const east = normalise(cross({ x: 0, y: 0, z: 1 }, nu));
    const north = cross(nu, east);
    const slope = (along: Vec3): number =>
      (heightOf(add(site.p, scale(along, SLOPE_BASE_M))) -
        heightOf(add(site.p, scale(along, -SLOPE_BASE_M)))) /
      (2 * SLOPE_BASE_M);
    const [gx, gy] = [slope(east), slope(north)];
    const uphill = normalise(add(scale(east, gx), scale(north, gy)));
    const groundM = heightOf(site.p);
    const slopeDeg = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
    const lines: string[] = [];
    let pinholes = 0;
    let framesPass = true;
    for (const { azimuthDeg, backM } of VIEWS) {
      const a = (azimuthDeg * Math.PI) / 180;
      const level = normalise(
        add(scale(uphill, Math.cos(a)), scale(cross(uphill, nu), Math.sin(a))),
      );
      const d = (DEPRESSION_DEG * Math.PI) / 180;
      const forward = normalise(add(scale(level, Math.cos(d)), scale(nu, -Math.sin(d))));
      const cameraM = add(add(ground, scale(nu, START_HEIGHT_M)), scale(forward, -backM));
      const pose: Pose = { cameraM, camera: camera(forward), sun: nu };
      // The view's first step, once the bakes the last view's step asked for have landed; the
      // pass's lanes held from then, so that nothing lands while it is drawn.
      hold.release();
      // The views are flown in order, each once the last one's bakes have landed.
      // oxlint-disable-next-line no-await-in-loop
      const landed = await until(streamed, STREAM_TIMEOUT_MS);
      hold.hold();
      const frame = frameOf(pass, mask, renderer, pose);
      const drawSet = pass.lastStep?.drawSet;
      if (drawSet === undefined) {
        throw new Error("the pass drew no set");
      }
      const standingIn = drawSet.standingIn;
      const patches = drawSet.count;
      // One frame read back at a time, its target released before the next view's is made.
      // oxlint-disable-next-line no-await-in-loop
      const depth = await drawnDepth(engine, pose, frame.draws);
      const found = pinholesOf(depth);
      pinholes += found.pinholes;
      framesPass &&=
        landed && frame.handedOver && found.drawn >= DRAWN_SHARE * FRAME.widthPx * FRAME.heightPx;
      const overM = dot(sub(cameraM, groundUnder(cameraM).groundPointM), nu);
      lines.push(
        `${String(azimuthDeg)}° from uphill, ${String(backM)} m back, ${overM.toFixed(1)} m over the ground: ${String(found.pinholes)} pinholes, ${String(found.drawn)} texels drawn, ${String(patches)} patches, ${String(standingIn)} standing in${landed ? "" : ", its bakes not landed"}${frame.handedOver ? "" : ", not handed over"}`,
      );
    }
    checks.check(
      "fix-seam-pinholes the live pass low over steep ground below the datum, backing away, draws no pinhole",
      settled.done && groundM < 0 && framesPass && pinholes === 0,
      `the site's ground ${groundM.toFixed(1)} m on the datum, ${slopeDeg.toFixed(1)}° steep, streamed ${String(settled.done)}; ${String(pinholes)} pinholes; ${lines.join("; ")}`,
    );
  } finally {
    renderer.dispose();
    made?.dispose();
    offChange();
    pool.terminate();
    mask.release();
  }
}
