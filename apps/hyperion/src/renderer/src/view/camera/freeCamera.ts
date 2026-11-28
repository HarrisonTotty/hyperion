import { type BodyIdHex, METRES_PER_LIGHT_YEAR } from "@hyperion/protocol";

import { add, dot, norm, scale, sub, type Vec3, vec3 } from "../../geometry/vec3";
import { clampToTidalRadius } from "./frames";
import { isTurn, NO_LOOK_OFFSET, type ViewTurn } from "./look";
import type { CameraPose } from "./pose";
import { conjugate, multiply, quaternionFromAxisAngle, rotate } from "./quaternion";
import { type FrameChange, rebase } from "./rebase";
import {
  type CameraScene,
  type CameraState,
  rebaseState,
  type RenderStyle,
  sceneFrameFor,
} from "./state";

/**
 * The operator's commands to a free camera at one moment, each component in [−1, 1] along the
 * camera's own axes.
 *
 * @remarks
 * `translate`: +x to the right, +y up, −z forward. `rotate`: about +x (pitch up), +y (yaw left) and
 * +z (roll left), right-handed.
 */
export interface FreeCameraInput {
  /** The commanded translation, a fraction of the commanded rate per axis. */
  readonly translate: Vec3;
  /** The commanded rotation, a fraction of {@link FREE_ROTATION_RATE_DEG_PER_S} per axis. */
  readonly rotate: Vec3;
}

/** No command: the camera coasts to a stop (or stops at once under reduced motion). */
export const NO_FREE_INPUT: FreeCameraInput = { translate: vec3(0, 0, 0), rotate: vec3(0, 0, 0) };

/**
 * The free camera's integration step, s: 1/1440.
 *
 * @remarks
 * Display frames are integrated as whole ticks, the remainder carried to the next frame, so that
 * one input sequence gives one path at any display rate: 1/1440 s divides both the 60 Hz and the
 * 144 Hz frame (24 and 10 ticks), and at any other rate the pose lags by less than a tick.
 */
export const FREE_CAMERA_TICK_S = 1 / 1440;

/**
 * The longest frame integrated, s: 0.25, so that a view resumed after a stall does not leap. A
 * choice of this plan: four frames at 15 fps, far beyond any frame the view should take.
 */
export const MAX_FREE_STEP_S = 0.25;

/**
 * The time constant of the acceleration ramp and damping, s: 0.25.
 *
 * @remarks
 * A choice of this plan. The rate approaches the command as 1 − e^(−t ÷ τ), which is the
 * non-physical smoothing that reduced motion removes (Design note 18).
 */
export const FREE_CAMERA_SMOOTHING_S = 0.25;

/**
 * The free camera's full rotation rate, degrees a second, about each axis: 45.
 *
 * @remarks
 * A choice of this plan: a quarter-turn in two seconds, slow enough to track a mark by key and fast
 * enough to look behind in four.
 */
export const FREE_ROTATION_RATE_DEG_PER_S = 45;

/**
 * The fraction of the commanded rate below which a coasting camera, with no command, is at rest.
 *
 * @remarks
 * Exponential damping never reaches zero; without this a camera left to coast would move by
 * ever-smaller amounts, and be re-clamped and re-selected, on every frame.
 */
export const FREE_REST_FRACTION = 1e-6;

/** The fraction of the system's diameter the fastest rate crosses in a second: a tenth. */
export const FREE_RATE_SYSTEM_FRACTION = 0.1;

/**
 * The fastest rate in a galactic scene, which has no tidal radius, m/s: a tenth of a light-year a
 * second. A choice of this plan.
 */
export const FREE_RATE_GALACTIC_MAX_M_PER_S = METRES_PER_LIGHT_YEAR / 10;

/**
 * The commanded translation rate at a step, m/s: 10^(step ÷ 2), two steps a decade.
 *
 * @remarks
 * From 1 m/s at step 0 to a tenth of the system across in a second at the top (R02.T9.b: one
 * control spans a metre a second to a tenth of the system across in seconds).
 */
export function freeRateMPerS(step: number): number {
  return 10 ** (step / 2);
}

/** The highest rate step a scene allows: a tenth of the system across in a second. */
export function maxFreeRateStep(scene: CameraScene): number {
  const maxMPerS =
    scene.tidalRadiusM === null
      ? FREE_RATE_GALACTIC_MAX_M_PER_S
      : FREE_RATE_SYSTEM_FRACTION * 2 * scene.tidalRadiusM;
  return Math.max(0, Math.floor(2 * Math.log10(maxMPerS)));
}

/** The camera with its commanded rate moved `steps` steps up or down, held within the scene's range. */
export function changeFreeRate(state: CameraState, steps: number, scene: CameraScene): CameraState {
  const rateStep = Math.min(maxFreeRateStep(scene), Math.max(0, state.free.rateStep + steps));
  return { ...state, free: { ...state.free, rateStep } };
}

const CAMERA_UP = vec3(0, 1, 0);
const CAMERA_RIGHT = vec3(1, 0, 0);

/**
 * A free camera turned about its own axes by a drag's turn (plan R07, T19.f): a yaw about its +y,
 * then a pitch about its +x, as the arrows turn it, with no roll; a camera not in `free`, or no
 * turn, is returned unchanged.
 *
 * @remarks
 * The turn is the operator's own motion, applied at once: it does not ramp, coast or change the
 * camera's rates, and reduced motion leaves it as it is. A turn moves nothing, so the camera's
 * frame and its clamp to the tidal radius stand.
 */
export function turnFreeCamera(state: CameraState, turn: ViewTurn): CameraState {
  if (state.preset !== "free" || !isTurn(turn)) {
    return state;
  }
  const orientation = multiply(
    multiply(state.pose.orientation, quaternionFromAxisAngle(CAMERA_UP, turn.yawRad)),
    quaternionFromAxisAngle(CAMERA_RIGHT, turn.pitchRad),
  );
  return { ...state, pose: { ...state.pose, orientation } };
}

/**
 * A free camera set at `pose` in `style` and at rest (plan R12, R12.T4.c): a perf run's scripted
 * camera, whose pose its script gives at every frame, so that it neither coasts, eases nor keeps a
 * look offset; its target, role, field of view and rate step stand.
 *
 * @remarks
 * The script is a display control, not a flight (`view/perf/scripts.ts`): the pose is set, not
 * integrated, and nothing clamps it to the scene's tidal radius or moves it to another frame.
 */
export function scriptedFreeCamera(
  state: CameraState,
  pose: CameraPose,
  style: RenderStyle,
): CameraState {
  return {
    ...state,
    preset: "free",
    style,
    pose,
    free: {
      ...state.free,
      velocityMPerS: vec3(0, 0, 0),
      angularRateRadPerS: vec3(0, 0, 0),
      pendingS: 0,
    },
    offset: NO_LOOK_OFFSET,
    move: null,
  };
}

/**
 * The free camera's least height above the drawn surface under it, m: 1.7, about a standing
 * observer's eye (fix-black-edges-reverse, the lane's lean).
 *
 * @remarks
 * Without it the eye passed below the ground freely (`clampPose` held it within the tidal radius
 * alone), and frames drawn from inside a body are wrong. At about a standing eye the camera can
 * stand at the surface and look up at the clouds, and it stays well clear of the near plane
 * (`NEAR_PLANE_M`, 0.1 m): at the widest field of view, 120° across a 16:9 view, the near plane's
 * corners stand 0.1 × √(1 + tan² 60° + (tan 60° × 9 ÷ 16)²) ≈ 0.22 m from the eye, so the ground
 * under the camera is not cut: the clearance is along the line from the centre, so that over a
 * slope β the ground stands 1.7 cos β from the eye, above 0.22 m on slopes under about 82°. The
 * `ORBIT` camera's floor, 10 m (`ORBIT_FLOOR_M`), is the guided
 * look at the ground; this one is the free flight's own. A choice, not a measured figure: the
 * lane's UX call, made without the web (the pod reached none), which a later call may move.
 */
export const FREE_CLEARANCE_M = 1.7;

/**
 * The surface a free camera is held above along its path (fix-black-edges-reverse): a body's drawn
 * surface, its terrain's resident ground, a sea's surface where the ground lies under it, or the
 * datum where none is drawn, {@link FREE_CLEARANCE_M} over it, in the body's frame.
 */
export interface FreeFloor {
  /** The body whose frame the floor holds in; a camera in any other frame is not held. */
  readonly body: BodyIdHex;
  /**
   * The farthest the floor stands from the centre anywhere, m: a path that stays beyond it reads no
   * ground ({@link FreeFloor.floorRadiusM}), which a fast flight far from the ground would read at
   * every tick otherwise.
   */
  readonly ceilingRadiusM: number;
  /**
   * The floor's distance from the centre along the line through `positionM`, m, the clearance
   * included; `positionM` is m from the body's centre along the body frame's axes.
   */
  floorRadiusM(positionM: Vec3): number;
}

/** A path's lift onto a floor: where it stands, and the outward line it was lifted along. */
interface FloorLift {
  readonly positionM: Vec3;
  readonly up: Vec3;
}

/** `positionM` moved out along its line from the centre to the floor there. */
function liftedTo(positionM: Vec3, floor: FreeFloor, towards: Vec3): FloorLift {
  const distanceM = norm(positionM);
  // At the very centre the line is the one the path came along.
  const line = distanceM > 0 ? positionM : towards;
  const lineM = norm(line);
  const up = lineM > 0 ? scale(line, 1 / lineM) : vec3(0, 0, 1);
  return { positionM: scale(up, floor.floorRadiusM(line)), up };
}

/**
 * The free camera's tick from `fromM` to `toM` held above `floor`: `null` where it stays above the
 * floor all along; else where it is lifted to, along the line from the centre, at the end or at
 * the point the path first went under the floor, where it passed through the floor between ticks
 * (a fast flight's tick can be longer than a body is wide).
 */
function heldAbove(fromM: Vec3, toM: Vec3, floor: FreeFloor): FloorLift | null {
  const pathM = sub(toM, fromM);
  const lengthSquared = dot(pathM, pathM);
  const nearestShare =
    lengthSquared > 0 ? Math.min(Math.max(-dot(fromM, pathM) / lengthSquared, 0), 1) : 1;
  const nearestM = add(fromM, scale(pathM, nearestShare));
  if (norm(nearestM) >= floor.ceilingRadiusM) {
    return null;
  }
  if (nearestShare > 0 && nearestShare < 1) {
    const nearFloorM = floor.floorRadiusM(nearestM);
    if (norm(nearestM) < nearFloorM) {
      // The path's first meeting with the sphere of the floor's radius at its nearest approach:
      // its start, lifted, where it starts on or within that sphere, as a camera on the floor does.
      const b = dot(fromM, pathM);
      const c = dot(fromM, fromM) - nearFloorM * nearFloorM;
      const root = Math.sqrt(Math.max(b * b - lengthSquared * c, 0));
      const share = Math.min(Math.max((-b - root) / lengthSquared, 0), nearestShare);
      return liftedTo(add(fromM, scale(pathM, share)), floor, pathM);
    }
  }
  if (norm(toM) < floor.floorRadiusM(toM)) {
    return liftedTo(toM, floor, pathM);
  }
  return null;
}

/**
 * `velocity`, in camera axes, less its share into the floor along `up`: the camera slides along
 * the surface it was lifted onto rather than pressing into it.
 */
function slid(velocity: Vec3, orientation: CameraPose["orientation"], up: Vec3): Vec3 {
  const world = rotate(orientation, velocity);
  const into = dot(world, up);
  return into < 0 ? rotate(conjugate(orientation), sub(world, scale(up, into))) : velocity;
}

/** `pose` lifted onto `floor` where it stands in the floor's body's frame under it, else itself. */
function poseAboveFloor(pose: CameraPose, floor: FreeFloor | undefined): CameraPose {
  if (floor === undefined || pose.frame.kind !== "body" || pose.frame.body !== floor.body) {
    return pose;
  }
  const { positionM } = pose;
  if (norm(positionM) >= floor.ceilingRadiusM || norm(positionM) >= floor.floorRadiusM(positionM)) {
    return pose;
  }
  return { ...pose, positionM: liftedTo(positionM, floor, positionM).positionM };
}

/** One free camera tick's result. */
export interface FreeStep {
  /** The camera after the step. */
  readonly state: CameraState;
  /** The frame change the step made, or `null`; every cached camera-relative quantity is dropped. */
  readonly change: FrameChange | null;
}

/** `current` moved towards `commanded`: at once under reduced motion, else by the ramp's factor. */
function approach(current: Vec3, commanded: Vec3, factor: number): Vec3 {
  return add(current, scale(sub(commanded, current), factor));
}

/**
 * The camera held within the system's tidal radius: re-expressed in the system frame and pulled
 * back where it is outside (Design note 7), in its own frame otherwise.
 */
function clampPose(pose: CameraPose, scene: CameraScene): CameraPose {
  if (scene.system === null || scene.tidalRadiusM === null) {
    return pose;
  }
  const inSystem = rebase(pose, { kind: "system", system: scene.system }, scene.origins).pose;
  const clampedM = clampToTidalRadius(inSystem.positionM, scene.tidalRadiusM);
  if (clampedM === inSystem.positionM) {
    return pose;
  }
  return rebase({ ...inSystem, positionM: clampedM }, pose.frame, scene.origins).pose;
}

/**
 * Integrates a free camera over one display frame (plan R02, R02.T9.b).
 *
 * @remarks
 * Translation is commanded at the camera's rate on its logarithmic scale and rotation at
 * {@link FREE_ROTATION_RATE_DEG_PER_S}, both along the camera's axes, in whole ticks of
 * {@link FREE_CAMERA_TICK_S}. Without reduced motion the rates ramp towards the command and damp
 * to rest when it stops; under reduced motion they are the command from the first tick and zero on
 * the frame the input stops (Design note 18). After the frame the camera is held within the
 * system's tidal radius and its frame re-selected by the body-frame rule, rebased in one operation
 * when it changes; a camera orbiting a target craft stays in that craft's frame. A camera not in
 * `free` is returned unchanged.
 *
 * @param dtS - The frame's duration, s, not negative; at most {@link MAX_FREE_STEP_S} is integrated.
 * @param floor - The surface the camera is held above while it is in its body's frame
 *   ({@link FreeFloor}): at every tick, where a tick ends under it or passes through it, the camera
 *   is lifted along its line from the centre and slides on with its rate into the floor taken
 *   away; at rest, a camera that stands under it (ground drawn since) is lifted at once. `undefined`
 *   holds it above nothing.
 */
export function stepFreeCamera(
  state: CameraState,
  input: FreeCameraInput,
  dtS: number,
  reducedMotion: boolean,
  scene: CameraScene,
  floor?: FreeFloor,
): FreeStep {
  if (state.preset !== "free") {
    return { state, change: null };
  }
  const totalS = state.free.pendingS + Math.min(Math.max(dtS, 0), MAX_FREE_STEP_S);
  // The small allowance keeps a frame of exactly 24 or 10 ticks from losing one to rounding.
  const ticks = Math.floor(totalS / FREE_CAMERA_TICK_S + 1e-6);
  const pendingS = Math.max(0, totalS - ticks * FREE_CAMERA_TICK_S);
  const rateMPerS = freeRateMPerS(state.free.rateStep);
  const commandedV = scale(input.translate, rateMPerS);
  const rotationRateRadPerS = (FREE_ROTATION_RATE_DEG_PER_S * Math.PI) / 180;
  const commandedW = scale(input.rotate, rotationRateRadPerS);
  const factor = reducedMotion ? 1 : 1 - Math.exp(-FREE_CAMERA_TICK_S / FREE_CAMERA_SMOOTHING_S);
  let velocity = state.free.velocityMPerS;
  let angular = state.free.angularRateRadPerS;
  let { positionM, orientation } = state.pose;
  const frame = state.pose.frame;
  const held = floor !== undefined && frame.kind === "body" && frame.body === floor.body;
  for (let tick = 0; tick < ticks; tick += 1) {
    velocity = approach(velocity, commandedV, factor);
    angular = approach(angular, commandedW, factor);
    const angleRad = norm(angular) * FREE_CAMERA_TICK_S;
    if (angleRad > 0) {
      orientation = multiply(orientation, quaternionFromAxisAngle(angular, angleRad));
    }
    if (norm(velocity) > 0) {
      const nextM = add(positionM, scale(rotate(orientation, velocity), FREE_CAMERA_TICK_S));
      const lift = held ? heldAbove(positionM, nextM, floor) : null;
      if (lift === null) {
        positionM = nextM;
      } else {
        positionM = lift.positionM;
        velocity = slid(velocity, orientation, lift.up);
      }
    }
  }
  if (norm(commandedV) === 0 && norm(velocity) < FREE_REST_FRACTION * rateMPerS) {
    velocity = vec3(0, 0, 0);
  }
  if (norm(commandedW) === 0 && norm(angular) < FREE_REST_FRACTION * rotationRateRadPerS) {
    angular = vec3(0, 0, 0);
  }
  if (positionM === state.pose.positionM && orientation === state.pose.orientation) {
    // At rest: nothing moved, so there is nothing to clamp and no frame to re-select, but ground
    // drawn since may stand over the camera, which is lifted out of it in its own frame.
    const free = { ...state.free, velocityMPerS: velocity, angularRateRadPerS: angular, pendingS };
    return { state: { ...state, free, pose: poseAboveFloor(state.pose, floor) }, change: null };
  }
  const moved = clampPose({ frame, positionM, orientation }, scene);
  const selected = moved.frame.kind === "craft" ? moved.frame : sceneFrameFor(moved, scene);
  const rebased = rebase(moved, selected, scene.origins);
  // Held once more as it stands, for a camera that only turned this frame under ground drawn since.
  const pose = poseAboveFloor(rebased.pose, floor);
  const { change } = rebased;
  const stepped: CameraState = {
    ...state,
    free: { ...state.free, velocityMPerS: velocity, angularRateRadPerS: angular, pendingS },
  };
  return { state: rebaseState(stepped, pose, change, scene.origins), change };
}
