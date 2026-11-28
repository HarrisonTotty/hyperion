/** `VIEW`'s `FREE` camera held above the drawn ground in a run (fix-black-edges-reverse). */
import { describe, expect, it } from "vitest";

import { normalise, scale, vec3 } from "../../geometry/vec3";
import { sliceEarthInspection } from "../../test/inspectionFixture";
import { FIXTURE_EARTH } from "../../test/planetaryFixture";
import { FREE_CLEARANCE_M } from "../../view/camera/freeCamera";
import { orbitRadiusM } from "../../view/camera/orbit";
import { lookAlong } from "../../view/camera/quaternion";
import { cameraSceneOf } from "../../view/scene/model";
import { inspectionScene } from "../../view/scenes/inspectionScene";
import { orbitGroundOf, orbitGroundOver, type TerrainGroundSource } from "./orbitGround";
import {
  commandRun,
  type FrameInput,
  freeFloorOf,
  type OrbitGround,
  startRun,
  stepRun,
  type ViewRun,
} from "./viewRun";

const CUT = { easedMoves: false, reducedMotion: true } as const;

/** The slice's Earth's datum as the camera scene gives it. */
function earthDatum(run: ViewRun): ReturnType<typeof cameraSceneOf>["orbitBodies"][number] {
  const datum = cameraSceneOf(run.scene).orbitBodies.find((body) => body.id === FIXTURE_EARTH);
  if (datum === undefined) {
    throw new Error("the slice's Earth is not among the scene's bodies");
  }
  return datum;
}

/**
 * The inspection's FREE camera `heightM` above the slice's Earth's datum along its own line, looking
 * straight down, at rate step `rateStep`.
 */
function freeLow(heightM: number, rateStep: number): ViewRun {
  const run = startRun(inspectionScene(sliceEarthInspection()));
  expect(run.camera.preset).toBe("free");
  expect(run.camera.pose.frame).toEqual({ kind: "body", body: FIXTURE_EARTH });
  const up = normalise(run.camera.pose.positionM);
  const radiusM = orbitRadiusM(earthDatum(run), run.camera.pose.positionM);
  const across = normalise({ x: -up.y, y: up.x, z: 0 });
  const pose = {
    ...run.camera.pose,
    positionM: scale(up, radiusM + heightM),
    orientation: lookAlong(scale(up, -1), across),
  };
  let at: ViewRun = { ...run, camera: { ...run.camera, pose } };
  while (at.camera.free.rateStep !== rateStep) {
    const step = rateStep > at.camera.free.rateStep ? 1 : -1;
    const next = commandRun(at, { kind: "rate", step }, CUT);
    if (next.kind !== "done") {
      throw new Error("the rate was refused");
    }
    at = next.run;
  }
  return at;
}

/** `run` flown `frames` frames of 1/60 s on with `keys` held, over `ground`. */
function flown(
  run: ViewRun,
  frames: number,
  keys: ReadonlyArray<string>,
  ground: OrbitGround | undefined,
): ViewRun[] {
  const runs: ViewRun[] = [];
  let at = run;
  const input: Omit<FrameInput, "serverScene"> = {
    dtS: 1 / 60,
    held: new Set(keys),
    reducedMotion: false,
    orbitGround: ground,
  };
  for (let frame = 0; frame < frames; frame += 1) {
    at = stepRun(at, { serverScene: null, ...input });
    runs.push(at);
  }
  return runs;
}

/** The camera's height above the datum along its line from the centre, m. */
function aboveDatumM(run: ViewRun): number {
  const { positionM } = run.camera.pose;
  return (
    Math.hypot(positionM.x, positionM.y, positionM.z) - orbitRadiusM(earthDatum(run), positionM)
  );
}

/** Ground drawn `groundM` above the slice's Earth's datum everywhere, under a sea at `seaM`. */
function groundOf(run: ViewRun, groundM: number, seaM: number | null = null): OrbitGround {
  return orbitGroundOver(
    FIXTURE_EARTH,
    earthDatum(run),
    { groundHeightAtM: () => groundM, ceilingM: Math.max(groundM, 0) },
    seaM,
  );
}

describe("the FREE camera over a body's ground", () => {
  it("stops a dive into drawn ground 1.7 m above it, at no frame under it", () => {
    const run = freeLow(3_000, 7);
    const ground = groundOf(run, 2_000);
    const heights = flown(run, 180, ["w"], ground).map(aboveDatumM);
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(2_000 + FREE_CLEARANCE_M - 1e-3);
    expect(heights.at(-1)).toBeCloseTo(2_000 + FREE_CLEARANCE_M, 3);
  });

  it("stands 1.7 m over a sea's surface where the ground lies under it", () => {
    const run = freeLow(800, 6);
    const sea = groundOf(run, -4_000, 136);
    expect(flown(run, 180, ["w"], sea).at(-1)).toSatisfy(
      (last: ViewRun) => Math.abs(aboveDatumM(last) - (136 + FREE_CLEARANCE_M)) < 1e-3,
    );
  });

  it("stands 1.7 m over the datum where no ground is drawn", () => {
    const run = freeLow(400, 6);
    const last = flown(run, 180, ["w"], undefined).at(-1);
    expect(last === undefined ? null : aboveDatumM(last)).toBeCloseTo(FREE_CLEARANCE_M, 3);
  });

  it("gives no floor to a camera outside FREE", () => {
    const run = freeLow(400, 6);
    const seat = { ...run.camera, preset: "seat" as const };
    expect(freeFloorOf(seat, run.scene, groundOf(run, 0))).toBeUndefined();
  });

  it("holds a camera over another body's ground at its own datum", () => {
    const run = freeLow(400, 6);
    const other: OrbitGround = { ...groundOf(run, 2_000), body: `${FIXTURE_EARTH.slice(0, -1)}9` };
    const position = run.camera.pose.positionM;
    expect(freeFloorOf(run.camera, run.scene, other)?.floorRadiusM(position)).toBe(
      orbitRadiusM(earthDatum(run), position) + FREE_CLEARANCE_M,
    );
  });
});

/** A terrain session's stand-in holding `groundM` over the slice's Earth, under a sea at `seaM`. */
function sessionOf(
  run: ViewRun,
  groundM: number,
  ceilingM: number,
  seaM: number | null,
): TerrainGroundSource {
  const figure = earthDatum(run);
  return {
    pass: (body) =>
      body === FIXTURE_EARTH
        ? { planet: { figure }, heights: { groundHeightAtM: () => groundM, ceilingM } }
        : null,
    survey: (body) =>
      body === FIXTURE_EARTH
        ? { header: { main_liquid: seaM === null ? null : 0, sea_level_m: seaM ?? -5_000 } }
        : null,
  };
}

describe("the drawn ground handed to the FREE camera (fix-black-edges-reverse)", () => {
  it("is the session's ground for a FREE camera in its body's frame", () => {
    const run = freeLow(400, 6);
    const ground = orbitGroundOf(run, sessionOf(run, 2_000, 2_000, null));
    expect(ground?.groundAboveDatumM(vec3(0, 0, 6.4e6))).toBeCloseTo(2_000, 6);
  });

  it("is none for a camera outside FREE and ORBIT", () => {
    const run = freeLow(400, 6);
    const seat = { ...run, camera: { ...run.camera, preset: "seat" as const } };
    expect(orbitGroundOf(seat, sessionOf(run, 2_000, 2_000, null))).toBeUndefined();
  });

  it("stands its ceiling at a sea's surface above the highest ground", () => {
    const run = freeLow(400, 6);
    const ground = orbitGroundOf(run, sessionOf(run, -4_000, 0, 136));
    expect(ground?.ceilingAboveDatumM).toBe(136);
  });

  it("stands its ceiling at the datum over ground and a sea wholly below it", () => {
    const run = freeLow(400, 6);
    const ground = orbitGroundOf(run, sessionOf(run, -4_000, -300, -1_200));
    expect(ground?.ceilingAboveDatumM).toBe(0);
  });
});
