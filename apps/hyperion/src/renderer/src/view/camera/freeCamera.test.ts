import { describe, expect, it } from "vitest";

import { norm, sub, type Vec3, vec3 } from "../../geometry/vec3";
import {
  aCameraPose,
  aCameraScene,
  FIXTURE_MOON,
  FIXTURE_PLANET,
  FIXTURE_PLANET_CENTRE_M,
  FIXTURE_SHIP,
  FIXTURE_SYSTEM,
  FIXTURE_TIDAL_RADIUS_M,
} from "../../test/viewFixtures";
import type { ViewPosition } from "../coords/position";
import { relativeToCamera } from "../coords/relative";
import {
  changeFreeRate,
  FREE_CAMERA_TICK_S,
  FREE_CLEARANCE_M,
  type FreeCameraInput,
  type FreeFloor,
  freeRateMPerS,
  MAX_FREE_STEP_S,
  maxFreeRateStep,
  NO_FREE_INPUT,
  scriptedFreeCamera,
  stepFreeCamera,
} from "./freeCamera";
import type { Quaternion } from "./pose";
import { lookAlong } from "./quaternion";
import { rebase } from "./rebase";
import { type CameraState, cutTo, newCameraState } from "./state";

/** A free camera, no own ship, at `positionM` in the system frame. */
function freeAt(positionM = vec3(0, 1e8, 0)): {
  state: CameraState;
  scene: ReturnType<typeof aCameraScene>;
} {
  const scene = aCameraScene({ ownShip: null, defaultPose: aCameraPose({ positionM }) });
  return { state: newCameraState(scene, "camera"), scene };
}

/** The input at time `tS` of a fixed two-second sequence: forward and yaw, then roll and climb. */
function scripted(tS: number): FreeCameraInput {
  if (tS < 1) {
    return { translate: vec3(0, 0, -1), rotate: vec3(0, 0.5, 0) };
  }
  if (tS < 1.5) {
    return NO_FREE_INPUT;
  }
  return { translate: vec3(0.3, 1, 0), rotate: vec3(0.2, 0, 1) };
}

function fly(hz: number, seconds: number): CameraState {
  let { state, scene } = freeAt();
  const frames = Math.round(seconds * hz);
  for (let frame = 0; frame < frames; frame += 1) {
    state = stepFreeCamera(state, scripted(frame / hz), 1 / hz, false, scene).state;
  }
  return state;
}

describe("stepFreeCamera", () => {
  it("gives one pose for one input sequence at 60 Hz and at 144 Hz", () => {
    const at60 = fly(60, 2.5);
    const at144 = fly(144, 2.5);
    const { scene } = freeAt();
    const start = aCameraPose();
    const travelled = norm(
      sub(rebase(at60.pose, start.frame, scene.origins).pose.positionM, start.positionM),
    );
    expect(travelled).toBeGreaterThan(100);
    const apart = rebase(at144.pose, at60.pose.frame, scene.origins).pose.positionM;
    expect(norm(sub(apart, at60.pose.positionM))).toBeLessThan(1e-6 * travelled);
    const q = at60.pose.orientation;
    const r = at144.pose.orientation;
    expect(Math.abs(q.w * r.w + q.x * r.x + q.y * r.y + q.z * r.z)).toBeGreaterThan(1 - 1e-12);
  });

  it("under reduced motion moves at the commanded rate from the first frame and stops with the input", () => {
    const { state, scene } = freeAt();
    const forward: FreeCameraInput = { translate: vec3(0, 0, -1), rotate: vec3(0, 0, 0) };
    const first = stepFreeCamera(state, forward, 1 / 60, true, scene).state;
    const rate = freeRateMPerS(state.free.rateStep);
    expect(state.pose.positionM.z - first.pose.positionM.z).toBeCloseTo(rate / 60, 6);
    const stopped = stepFreeCamera(first, NO_FREE_INPUT, 1 / 60, true, scene).state;
    expect(stopped.pose.positionM).toEqual(first.pose.positionM);
  });

  it("ramps and damps the motion without reduced motion", () => {
    const { state, scene } = freeAt();
    const forward: FreeCameraInput = { translate: vec3(0, 0, -1), rotate: vec3(0, 0, 0) };
    const first = stepFreeCamera(state, forward, 1 / 60, false, scene).state;
    const rate = freeRateMPerS(state.free.rateStep);
    const moved = state.pose.positionM.z - first.pose.positionM.z;
    expect(moved).toBeGreaterThan(0);
    expect(moved).toBeLessThan((0.1 * rate) / 60);
    const coasting = stepFreeCamera(first, NO_FREE_INPUT, 1 / 60, false, scene).state;
    expect(coasting.pose.positionM.z).toBeLessThan(first.pose.positionM.z);
  });

  it("holds the camera within the system's tidal radius", () => {
    let { state, scene } = freeAt(vec3(0, 0, -0.95 * FIXTURE_TIDAL_RADIUS_M));
    state = changeFreeRate(state, 100, scene);
    for (let frame = 0; frame < 120; frame += 1) {
      state = stepFreeCamera(
        state,
        { translate: vec3(0, 0, -1), rotate: vec3(0, 0, 0) },
        1 / 60,
        true,
        scene,
      ).state;
    }
    const inSystem = rebase(
      state.pose,
      { kind: "system", system: FIXTURE_SYSTEM },
      scene.origins,
    ).pose;
    expect(norm(inSystem.positionM)).toBeLessThanOrEqual(FIXTURE_TIDAL_RADIUS_M * (1 + 1e-12));
    expect(norm(inSystem.positionM)).toBeGreaterThan(0.999 * FIXTURE_TIDAL_RADIUS_M);
  });

  it("re-selects its frame as it enters a body's Hill sphere, keeping the view of a landmark", () => {
    // 1.4 × 10⁹ m from the planet: inside its Hill sphere (1.5 × 10⁹) but outside the entry band.
    const startM = vec3(FIXTURE_PLANET_CENTRE_M.x - 1.4e9, 0, 0);
    let { state, scene } = freeAt(startM);
    expect(state.pose.frame.kind).toBe("system");
    const landmark: ViewPosition = { kind: "body", body: FIXTURE_PLANET, m: vec3(-6.371e6, 0, 0) };
    // Face +x, towards the planet, and fly at 10⁸ m/s.
    state = {
      ...state,
      pose: { ...state.pose, orientation: { w: Math.SQRT1_2, x: 0, y: -Math.SQRT1_2, z: 0 } },
    };
    state = changeFreeRate(state, 16 - state.free.rateStep, scene);
    const travelM = freeRateMPerS(state.free.rateStep) / 60;
    // How far the landmark's vector strays from the frame's own travel, on each frame change.
    const strays: number[] = [];
    for (let frame = 0; frame < 60; frame += 1) {
      const before = relativeToCamera(landmark, state.pose, scene.origins);
      const step = stepFreeCamera(
        state,
        { translate: vec3(0, 0, -1), rotate: vec3(0, 0, 0) },
        1 / 60,
        true,
        scene,
      );
      const after = relativeToCamera(landmark, step.state.pose, scene.origins);
      if (step.change !== null) {
        strays.push(Math.abs(norm(sub(after, before)) - travelM));
      }
      state = step.state;
    }
    expect(strays).toHaveLength(1);
    expect(Math.max(...strays)).toBeLessThan(1e-3);
    expect(state.pose.frame).toEqual({ kind: "body", body: FIXTURE_PLANET });
  });
});

describe("stepFreeCamera's other cases", () => {
  const RIGHT: FreeCameraInput = { translate: vec3(1, 0, 0), rotate: vec3(0, 0, 0) };

  it("leaves a camera in a preset other than free unchanged", () => {
    const scene = aCameraScene();
    const seat = newCameraState(scene, "eye");
    expect(stepFreeCamera(seat, RIGHT, 1 / 60, false, scene).state).toBe(seat);
  });

  it("keeps a camera orbiting a target craft in that craft's frame as it flies", () => {
    const scene = aCameraScene();
    const orbiting = cutTo(
      newCameraState(scene, "camera"),
      { kind: "target", target: { kind: "craft", craft: FIXTURE_SHIP } },
      scene,
      { easedMoves: false, reducedMotion: false },
    );
    if (orbiting.kind !== "cut") {
      throw new Error("expected a cut");
    }
    const free = cutTo(orbiting.state, { kind: "preset", preset: "free" }, scene, {
      easedMoves: false,
      reducedMotion: false,
    });
    if (free.kind !== "cut") {
      throw new Error("expected a cut");
    }
    const flown = stepFreeCamera(free.state, RIGHT, 1, true, scene).state;
    expect(flown.pose.frame).toEqual({ kind: "craft", craft: FIXTURE_SHIP });
  });

  it("stops rotating on the frame the input stops under reduced motion", () => {
    const { state, scene } = freeAt();
    const yaw: FreeCameraInput = { translate: vec3(0, 0, 0), rotate: vec3(0, 1, 0) };
    const turned = stepFreeCamera(state, yaw, 1 / 60, true, scene).state;
    const stopped = stepFreeCamera(turned, NO_FREE_INPUT, 1 / 60, true, scene).state;
    expect(stopped.pose.orientation).toEqual(turned.pose.orientation);
  });

  it("comes to rest after coasting", () => {
    const { state, scene } = freeAt();
    let coasting = stepFreeCamera(state, RIGHT, 0.25, false, scene).state;
    for (let frame = 0; frame < 600; frame += 1) {
      coasting = stepFreeCamera(coasting, NO_FREE_INPUT, 1 / 60, false, scene).state;
    }
    const rested = stepFreeCamera(coasting, NO_FREE_INPUT, 1 / 60, false, scene).state;
    expect(rested.pose).toBe(coasting.pose);
  });
});

describe("the commanded rate", () => {
  it("steps on a logarithmic scale from 1 m/s to a tenth of the system across in a second", () => {
    const { state, scene } = freeAt();
    expect(freeRateMPerS(0)).toBe(1);
    expect(freeRateMPerS(2)).toBe(10);
    expect(changeFreeRate(state, -100, scene).free.rateStep).toBe(0);
    const top = changeFreeRate(state, 100, scene).free.rateStep;
    expect(top).toBe(maxFreeRateStep(scene));
    expect(freeRateMPerS(top)).toBeLessThanOrEqual(0.2 * FIXTURE_TIDAL_RADIUS_M);
    expect(freeRateMPerS(top + 1)).toBeGreaterThan(0.2 * FIXTURE_TIDAL_RADIUS_M);
  });
});

describe("a scripted free camera", () => {
  it("stands free at the script's pose at rest in its style, its offset and ease dropped", () => {
    const scene = aCameraScene();
    const seat = newCameraState(scene, "camera");
    const turned: CameraState = {
      ...seat,
      offset: { azimuthRad: 0.3, elevationRad: -0.1 },
      move: { from: seat.pose, elapsedS: 0.1 },
      free: {
        ...seat.free,
        rateStep: 9,
        velocityMPerS: vec3(5, 0, 0),
        angularRateRadPerS: vec3(0, 1, 0),
        pendingS: 1e-4,
      },
    };
    const pose = aCameraPose({ positionM: vec3(0, 0, 7e11) });
    expect(seat.preset).toBe("seat");
    expect(scriptedFreeCamera(turned, pose, "photorealistic")).toEqual({
      ...turned,
      preset: "free",
      style: "photorealistic",
      pose,
      free: {
        ...turned.free,
        velocityMPerS: vec3(0, 0, 0),
        angularRateRadPerS: vec3(0, 0, 0),
        pendingS: 0,
      },
      offset: { azimuthRad: 0, elevationRad: 0 },
      move: null,
    });
  });
});

/** The camera's distance from the planet's centre, m, in the planet's frame. */
function fromCentreM(state: CameraState): number {
  expect(state.pose.frame).toEqual({ kind: "body", body: FIXTURE_PLANET });
  return norm(state.pose.positionM);
}

describe("a free camera held above the ground (fix-black-edges-reverse)", () => {
  /** The fixture planet's radius here, m: a sphere, as the floor reads it. */
  const RADIUS_M = 6.371e6;
  /** A floor over a sphere of {@link RADIUS_M} with ground `groundM` above it along `x`'s side. */
  function floorOver(groundM: (positionM: Vec3) => number, ceilingM = 0): FreeFloor {
    return {
      body: FIXTURE_PLANET,
      ceilingRadiusM: RADIUS_M + ceilingM + FREE_CLEARANCE_M,
      floorRadiusM: (positionM) => RADIUS_M + groundM(positionM) + FREE_CLEARANCE_M,
    };
  }
  const LEVEL = floorOver(() => 0);
  /** Facing −x, at `heightM` above the sphere on its −x side, so that forward is straight down… */
  const DOWN: Quaternion = { w: Math.SQRT1_2, x: 0, y: -Math.SQRT1_2, z: 0 };
  /** …and facing +x there, straight up. */
  const UP: Quaternion = { w: Math.SQRT1_2, x: 0, y: Math.SQRT1_2, z: 0 };
  const FORWARD: FreeCameraInput = { translate: vec3(0, 0, -1), rotate: vec3(0, 0, 0) };

  /** A free camera in the planet's frame at `positionM`, facing `orientation`, at `rateStep`. */
  function freeOver(
    positionM: Vec3,
    orientation: Quaternion,
    rateStep: number,
  ): {
    state: CameraState;
    scene: ReturnType<typeof aCameraScene>;
  } {
    const { state, scene } = freeAt();
    const pose = { frame: { kind: "body", body: FIXTURE_PLANET } as const, positionM, orientation };
    return {
      state: changeFreeRate({ ...state, pose }, rateStep - state.free.rateStep, scene),
      scene,
    };
  }

  it("stops a dive 1.7 m above the ground and is drawn under it at no frame", () => {
    let { state, scene } = freeOver(vec3(-(RADIUS_M + 500), 0, 0), DOWN, 6);
    const heights: number[] = [];
    for (let frame = 0; frame < 120; frame += 1) {
      state = stepFreeCamera(state, FORWARD, 1 / 60, false, scene, LEVEL).state;
      heights.push(fromCentreM(state) - RADIUS_M);
    }
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(FREE_CLEARANCE_M - 1e-6);
    expect(heights.at(-1)).toBeCloseTo(FREE_CLEARANCE_M, 6);
  });

  it("slides along the ground at the clearance, its rate into the ground taken away", () => {
    // Pitched 45° down from the horizon, along +y.
    const slant = lookAlong(vec3(1, 1, 0), vec3(-1, 1, 0));
    let { state, scene } = freeOver(vec3(-(RADIUS_M + 3), 0, 0), slant, 4);
    for (let frame = 0; frame < 60; frame += 1) {
      state = stepFreeCamera(state, FORWARD, 1 / 60, true, scene, LEVEL).state;
    }
    expect(fromCentreM(state) - RADIUS_M).toBeCloseTo(FREE_CLEARANCE_M, 6);
    // 100 m/s for a second, slid along the surface at its horizontal share, √½ of it.
    expect(state.pose.positionM.y).toBeGreaterThan(60);
  });

  it("keeps a camera looking up from the ground free to climb away", () => {
    let { state, scene } = freeOver(vec3(-(RADIUS_M + FREE_CLEARANCE_M), 0, 0), UP, 2);
    const back: FreeCameraInput = { translate: vec3(0, 0, 1), rotate: vec3(0, 0, 0) };
    for (let frame = 0; frame < 4; frame += 1) {
      state = stepFreeCamera(state, back, MAX_FREE_STEP_S, true, scene, LEVEL).state;
    }
    expect(fromCentreM(state) - RADIUS_M).toBeCloseTo(FREE_CLEARANCE_M, 6);
    // 10 m/s for a second, straight up.
    for (let frame = 0; frame < 4; frame += 1) {
      state = stepFreeCamera(state, FORWARD, MAX_FREE_STEP_S, true, scene, LEVEL).state;
    }
    expect(fromCentreM(state) - RADIUS_M).toBeCloseTo(FREE_CLEARANCE_M + 10, 4);
  });

  it("stands on the near side of a body a tick at the top rate would pass through", () => {
    const { state, scene } = freeOver(vec3(-3 * RADIUS_M, 0, 0), DOWN, 0);
    const fastest = changeFreeRate(state, 100, scene);
    // A tick's flight is far longer than the body is wide.
    expect(freeRateMPerS(fastest.free.rateStep) * FREE_CAMERA_TICK_S).toBeGreaterThan(4 * RADIUS_M);
    const flown = stepFreeCamera(fastest, FORWARD, 1 / 60, true, scene, LEVEL).state;
    expect(flown.pose.positionM.x).toBeLessThan(0);
    expect(fromCentreM(flown) - RADIUS_M).toBeCloseTo(FREE_CLEARANCE_M, 3);
  });

  it("stands the clearance over ground drawn above the datum", () => {
    const plateau = floorOver(() => 2_000, 2_000);
    let { state, scene } = freeOver(vec3(-(RADIUS_M + 5_000), 0, 0), DOWN, 8);
    for (let frame = 0; frame < 60; frame += 1) {
      state = stepFreeCamera(state, FORWARD, 1 / 60, true, scene, plateau).state;
    }
    expect(fromCentreM(state) - RADIUS_M).toBeCloseTo(2_000 + FREE_CLEARANCE_M, 6);
  });

  it("lifts a camera at rest that ground drawn since stands over", () => {
    const { state, scene } = freeOver(vec3(-(RADIUS_M + 10), 0, 0), DOWN, 0);
    const risen = floorOver(() => 50, 50);
    const lifted = stepFreeCamera(state, NO_FREE_INPUT, 1 / 60, false, scene, risen).state;
    expect(fromCentreM(lifted) - RADIUS_M).toBeCloseTo(50 + FREE_CLEARANCE_M, 6);
  });

  it("leaves a camera at rest on the floor where it stands", () => {
    const { state, scene } = freeOver(vec3(-(RADIUS_M + 10), 0, 0), DOWN, 0);
    const risen = floorOver(() => 50, 50);
    const lifted = stepFreeCamera(state, NO_FREE_INPUT, 1 / 60, false, scene, risen).state;
    expect(stepFreeCamera(lifted, NO_FREE_INPUT, 1 / 60, false, scene, risen).state.pose).toBe(
      lifted.pose,
    );
  });

  it("holds nothing in another body's frame", () => {
    const { state, scene } = freeOver(vec3(-(RADIUS_M + 10), 0, 0), DOWN, 4);
    const elsewhere: FreeFloor = { ...LEVEL, body: FIXTURE_MOON };
    expect(stepFreeCamera(state, FORWARD, 1, true, scene, elsewhere).state.pose).toEqual(
      stepFreeCamera(state, FORWARD, 1, true, scene).state.pose,
    );
  });

  it("passes under the ground where no floor is given", () => {
    const { state, scene } = freeOver(vec3(-(RADIUS_M + 10), 0, 0), DOWN, 4);
    expect(fromCentreM(stepFreeCamera(state, FORWARD, 1, true, scene).state)).toBeLessThan(
      RADIUS_M,
    );
  });
});
