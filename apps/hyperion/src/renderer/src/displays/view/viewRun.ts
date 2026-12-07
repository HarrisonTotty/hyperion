/**
 * The `VIEW` display's run of a scene: the scene at its time, the camera stepped through it, and
 * what the display shows of both (plan R02, R02.T15 and T17). Pure: the display calls it each frame
 * and on each command.
 */

import type { BodyIdHex } from "@hyperion/protocol";

import {
  type BodyDistanceUnit,
  formatBearingDeg,
  formatBodyDistance,
  formatNumber,
  formatSignedDeg,
  formatSignificant,
  formatTemperatureK,
  formatUniverseTimeDhms,
} from "../../lib/format";
import { norm, sub } from "../../geometry/vec3";
import { flightInput, type ViewKeyAction } from "../../view/camera/keys";
import {
  changeFreeRate,
  FREE_CLEARANCE_M,
  type FreeCameraInput,
  type FreeFloor,
  FREE_ROTATION_RATE_DEG_PER_S,
  freeRateMPerS,
  MAX_FREE_STEP_S,
  stepFreeCamera,
  turnFreeCamera,
} from "../../view/camera/freeCamera";
import {
  addTurns,
  hasLookOffset,
  type LookOffset,
  NO_TURN,
  type ViewTurn,
} from "../../view/camera/look";
import {
  coRotated,
  orbitDragged,
  orbitLooked,
  orbitRadiusM,
  orbitZoomed,
} from "../../view/camera/orbit";
import type { CameraFrame, CameraPose } from "../../view/camera/pose";
import {
  advanceEasedMove,
  type CameraPreset,
  type CameraScene,
  type CameraState,
  type CameraTarget,
  type CutDestination,
  type CutOptions,
  cutTo,
  type RenderStyle,
  displayPose,
  followPreset,
  newCameraState,
  nextTarget,
  onSystemChange,
  type OrbitBody,
  stepFov,
  targetPosition,
  turnLook,
} from "../../view/camera/state";
import type { AppearanceLabel } from "../../view/appearance/fromWire";
import {
  ATMOSPHERE_STATEMENTS,
  type AtmosphereNote,
  atmosphereNotes,
} from "../../view/atmosphere/labels";
import { relativeToCamera } from "../../view/coords/relative";
import { differenceM, type ViewPosition } from "../../view/coords/position";
import {
  controlEv100,
  type ExposureControl,
  exposureLevelReading,
} from "../../view/photometry/exposure";
import {
  cameraSceneOf,
  isLitKind,
  sceneOrigins,
  type ViewBody,
  type ViewBodyKind,
  type ViewScene,
  type ViewStar,
} from "../../view/scene/model";
import { ECLIPSE_SCENE_NAME, eclipseScene } from "../../view/scenes/eclipseScene";
import {
  ATMOSPHERE_SCENE_NAME,
  atmosphereScene,
  prepareAtmosphereScene,
} from "../../view/scenes/atmosphereScene";
import { FRAME_CHANGE_SCENE_NAME, frameChangeScene } from "../../view/scenes/frameChange";
import type { KeptScene } from "../../view/scenes/kept";
import { otherStyle, styleName, withStyle } from "../../view/photoreal/style";
import { type WhiteBalance, whiteBalanceName } from "../../view/post/whiteBalance";
import type { StyleAvailability } from "../../view/engine/platform";
import { PHASE_SCENE_NAME, phaseScene } from "../../view/scenes/phaseScene";
import { PRECISION_SCENE_NAME, precisionScene } from "../../view/scenes/precision";
import {
  TERRAIN_SCENE_NAME,
  terrainScene,
  terrainSceneFixture,
} from "../../view/scenes/terrainScene";
import type { TerrainAnnunciation } from "../../view/terrain/annunciation";
import type { BodyFixedVec3 } from "../../view/terrain/planet";
import { rotateToBodyFixed } from "../../view/coords/rotation";
import { DECORATION_ON } from "../../view/surface/decoration/decorationSetting";
import { type SurveyEdgeNote, surveyEdgeNote } from "../../view/terrain/surveyEdge";
import {
  CONTOUR_FIELD_CH,
  contourIntervalReading,
  contourLengthReading,
} from "../../view/terrain/terrainWire";
import { type LightingState, lightingStatement } from "../../view/lighting/hostLights";
import { ringProfileProvisional } from "../../view/rings/ringProfile";
import type { DrawnSurveyEdge } from "../../view/wireframe/drawList";
import { closureRateMPerS } from "../../view/wireframe/symbology";
import type { TerrainFixture } from "./useTerrainSession";
import { NO_ATMOSPHERE_SHOWN, type ViewAtmosphereShown } from "./viewAtmosphere";

/** A kept scene the `SCENE` selector offers, by the name it shows. */
export interface SceneOption {
  readonly name: string;
  readonly make: () => KeptScene;
  /**
   * Its terrain fixture, for which `VIEW` makes a terrain session over the fixture's link (plan R10,
   * R10.T16.a; `TERRAIN TEST`'s, R10.T16.d); absent, as for every kept scene before it, the scene
   * has no terrain session.
   */
  readonly terrain?: TerrainFixture;
  /**
   * Starts what the scene loads for itself, called from `VIEW`'s effect when the scene is chosen,
   * never as it is made, which is in render: `ATMOSPHERE TEST`'s media (plan R08, R08.T10.b;
   * `prepareAtmosphereScene`). Absent, the scene loads nothing.
   */
  readonly prepare?: () => void;
}

/**
 * The kept scenes: `PRECISION TEST`, `FRAME CHANGE TEST`, `PHASE TEST` (R07.T8.a),
 * `ECLIPSE TEST` (R07.T10.c), `TERRAIN TEST` (R10.T16.d), the one with a terrain fixture, and
 * `ATMOSPHERE TEST` (R08.T10.b), whose media load lazily once `VIEW` chooses it (`prepare`).
 */
export const SCENE_OPTIONS: ReadonlyArray<SceneOption> = [
  { name: PRECISION_SCENE_NAME, make: precisionScene },
  { name: FRAME_CHANGE_SCENE_NAME, make: frameChangeScene },
  { name: PHASE_SCENE_NAME, make: phaseScene },
  { name: ECLIPSE_SCENE_NAME, make: eclipseScene },
  { name: TERRAIN_SCENE_NAME, make: terrainScene, terrain: terrainSceneFixture() },
  {
    name: ATMOSPHERE_SCENE_NAME,
    make: () => atmosphereScene(),
    prepare: () => {
      prepareAtmosphereScene();
    },
  },
];

/** The `SCENE` selector's name for the server's scene of the open universe (R02.T17). */
export const SERVER_SCENE_NAME = "SERVER";

/**
 * Where a run's scene comes from: a kept scene's script, or the server's scene, which each frame
 * brings ({@link FrameInput.serverScene}).
 */
export type RunSource =
  { readonly kind: "kept"; readonly kept: KeptScene } | { readonly kind: "server" };

/** A view's run: its source, a script's time, the scene then and the camera in it. */
export interface ViewRun {
  readonly source: RunSource;
  /** Seconds into a kept scene's script, in [0, its duration); 0 for the server's scene. */
  readonly tS: number;
  readonly scene: ViewScene;
  readonly camera: CameraState;
  /**
   * The drawn ground under an `ORBIT` camera as its last frame had it ({@link FrameInput}'s), which
   * a wheel's zoom between frames holds its floor over; none for the datum.
   */
  readonly orbitGround?: OrbitGround | undefined;
  /**
   * Whether a perf run's script flies its camera (plan R12, R12.T4.c; `viewPerf.ts`'s
   * `scriptedRun`), so that its `CAMERA` reads {@link SCRIPTED_CAMERA}; absent for every other run.
   */
  readonly scripted?: true;
}

/** The camera's mode where a script flies it: the guide's `SCRIPTED`, never a preset's name. */
export const SCRIPTED_CAMERA = "SCRIPTED";

/**
 * The drawn ground an `ORBIT` camera's floor stands over (plan R15, T4), and a free camera's
 * clearance (`FreeFloor`; fix-black-edges-reverse), handed to the run each frame
 * (`orbitGround.ts`), so that the camera code reads no pass.
 */
export interface OrbitGround {
  readonly body: BodyIdHex;
  /**
   * The highest the drawn surface stands above the datum anywhere, m, at least 0: the resident
   * ground's highest bake (`ResidentHeightsView.ceilingM`), or a sea's surface above it.
   */
  readonly ceilingAboveDatumM: number;
  /**
   * The drawn surface's height above `body`'s datum under a body-fixed point, m: the terrain pass's
   * resident ground there (`heldGroundUnder` of `TerrainPass.heights`), 0 where none is resident,
   * or a sea's surface where the ground lies under it. It is one along the point's line from the
   * centre, whose parametric direction is one.
   */
  readonly groundAboveDatumM: (positionM: BodyFixedVec3) => number;
}

/**
 * A run at the start of `kept`'s script, its camera at the seat (or free, with no own ship), in the
 * scene's start style (`KeptScene.startStyle`; the wireframe unless it gives one).
 *
 * @remarks
 * The camera is of R02's `camera` role: a console view is a ship's camera feed, not a window
 * (ux-calls-view, item 3a, the owner's delegated call).
 */
export function startRun(kept: KeptScene): ViewRun {
  const scene = kept.sceneAt(0);
  const fresh = newCameraState(cameraSceneOf(scene), "camera");
  const camera = kept.startStyle === undefined ? fresh : { ...fresh, style: kept.startStyle };
  const run: ViewRun = { source: { kind: "kept", kept }, tS: 0, scene, camera };
  if (kept.startPreset === undefined) {
    return run;
  }
  // A scene that opens in `ORBIT` (plan R15, T4) cuts to it at once, as its key would.
  const orbit = commandRun(
    run,
    { kind: "preset", preset: kept.startPreset },
    { easedMoves: false, reducedMotion: true },
  );
  return orbit.kind === "done" ? orbit.run : run;
}

/**
 * `run` with its free camera framed for its view's `aspect`, width over height, where its kept scene
 * frames one (`KeptScene.framedPoseFor`, `VIEW`'s body inspection's; the owner's request,
 * 2026-11-01); `run` itself for any other scene or camera.
 */
export function framedRun(run: ViewRun, aspect: number): ViewRun {
  const framed =
    run.source.kind === "kept" && (run.camera.preset === "free" || run.camera.preset === "orbit")
      ? run.source.kept.framedPoseFor?.(aspect)
      : undefined;
  // An `ORBIT` camera takes the framed pose only where it is about the framed body, in its frame.
  const pose =
    framed !== undefined &&
    run.camera.preset === "orbit" &&
    (framed.frame.kind !== run.camera.pose.frame.kind ||
      (framed.frame.kind === "body" &&
        run.camera.pose.frame.kind === "body" &&
        framed.frame.body !== run.camera.pose.frame.body))
      ? undefined
      : framed;
  return pose === undefined ? run : { ...run, camera: { ...run.camera, pose } };
}

/**
 * A run of the server's scene from `scene`, its first frame, the camera at the seat of the ship
 * stand-in, of the `camera` role as {@link startRun}'s; each step takes the scene its frame brings.
 */
export function startServerRun(scene: ViewScene): ViewRun {
  return {
    source: { kind: "server" },
    tS: 0,
    scene,
    camera: newCameraState(cameraSceneOf(scene), "camera"),
  };
}

/**
 * What one display frame brings: its duration, the flight keys held, the turn the drags asked for
 * and the server's scene.
 */
export interface FrameInput {
  /**
   * The server's scene at the frame's time (`useScene`'s `frameAt`), for a run of it; `null` for a
   * kept run, and while the server's cannot be drawn, when the run holds its last.
   */
  readonly serverScene: ViewScene | null;
  /** The frame's duration, s. */
  readonly dtS: number;
  /** The flight keys held on the focused canvas (`keys.ts`' binding names). */
  readonly held: ReadonlySet<string>;
  readonly reducedMotion: boolean;
  /**
   * The turn the drags on the view's canvas asked for since its last frame (plan R07, T19.f;
   * `dragTurn`), none where absent.
   */
  readonly turn?: ViewTurn;
  /**
   * The drawn ground under an `ORBIT` camera's body (plan R15, T4), and under a `FREE` camera's,
   * which it is held {@link FREE_CLEARANCE_M} above (fix-black-edges-reverse); none for the datum.
   */
  readonly orbitGround?: OrbitGround | undefined;
}

/** Whether every frame a camera's pose refers to is in `scene`: its system, body or craft. */
function frameHeld(camera: CameraState, scene: ViewScene): boolean {
  const frame = camera.pose.frame;
  let held: boolean;
  switch (frame.kind) {
    case "galactic":
      held = true;
      break;
    case "system":
      held = frame.system === scene.system;
      break;
    case "body":
      held = scene.bodies.some((body) => body.id === frame.body);
      break;
    case "craft":
      held = scene.craft.some((craft) => craft.id === frame.craft);
      break;
  }
  return held;
}

/**
 * The run one frame on: a kept scene's script advanced in real time and run again from its start
 * at its end, or the server's scene the frame brings; the seat or chase camera following
 * the own ship, the free camera flown by the held keys, and an eased move advanced.
 *
 * @remarks
 * When the server's scene is in another system, told by the system's ID and never by the scene
 * object's identity, or no longer holds the body or craft the camera is held to, the camera is
 * moved as on a jump (`onSystemChange`, Design note 7): a free camera returns to the chase preset,
 * a seat or chase camera stays with the ship. While the server's scene cannot be drawn the run
 * holds its last.
 */
export function stepRun(run: ViewRun, input: FrameInput): ViewRun {
  const dtS = Math.min(Math.max(input.dtS, 0), MAX_FREE_STEP_S);
  let tS = 0;
  let scene: ViewScene;
  let camera = run.camera;
  if (run.source.kind === "kept") {
    tS = (run.tS + dtS) % run.source.kept.durationS;
    scene = run.source.kept.sceneAt(tS);
  } else {
    scene = input.serverScene ?? run.scene;
    if (scene.system !== run.scene.system || !frameHeld(camera, scene)) {
      camera = onSystemChange(camera, cameraSceneOf(scene));
    }
  }
  camera = withGround(camera, run.scene, scene);
  return {
    ...run,
    tS,
    scene,
    camera: flyCamera(camera, scene, dtS, input),
    orbitGround: input.orbitGround,
  };
}

/**
 * `run` with its `ORBIT` camera zoomed `steps` steps about its body (plan R15, T4), or refused
 * outside `ORBIT`, so that a wheel never moves another camera unseen.
 */
function orbitZoomRun(run: ViewRun, steps: number, scene: CameraScene): CommandResult {
  const body = orbitHeldBody(run.camera, scene);
  if (body === null) {
    return { kind: "refused", reason: "not_orbit" };
  }
  const { pose } = run.camera;
  const surfaceM = groundAboveDatumM(pose, run.scene, run.orbitGround);
  return {
    kind: "done",
    run: {
      ...run,
      camera: {
        ...run.camera,
        pose: orbitZoomed(pose, steps, orbitRadiusM(body, pose.positionM), surfaceM),
      },
    },
  };
}

/**
 * The drawn ground's height above the datum under `pose`'s body-centred position, m, along its line
 * from the centre (plan R15, T4): `ground`'s there, in the body's fixed axes; 0, the datum, where
 * `ground` is none or another body's, or the scene gives the body no spin.
 */
function groundAboveDatumM(
  pose: CameraPose,
  scene: ViewScene,
  ground: OrbitGround | undefined,
): number {
  const frame = pose.frame;
  if (ground === undefined || frame.kind !== "body" || ground.body !== frame.body) {
    return 0;
  }
  const rotation = sceneOrigins(scene).bodyFixedRotation(frame.body);
  return rotation === null
    ? 0
    : ground.groundAboveDatumM(rotateToBodyFixed(rotation, pose.positionM));
}

/** The body an `ORBIT` camera is held about, its pose's frame's, or `null` outside `ORBIT`. */
function orbitHeldBody(camera: CameraState, scene: CameraScene): OrbitBody | null {
  const frame = camera.pose.frame;
  if (camera.preset !== "orbit" || frame.kind !== "body") {
    return null;
  }
  return scene.orbitBodies.find((body) => body.id === frame.body) ?? null;
}

/** An `ORBIT` camera's turn about its body under the arrows, rad/s before its altitude's share. */
const ORBIT_ARROW_RAD_PER_S = 0.5;

/** An `ORBIT` camera's zoom under `W` and `S`, steps a second. */
const ORBIT_ZOOM_STEPS_PER_S = 4;

/** An `ORBIT` camera's tilt under `R` and `F` and its heading under `Q` and `E`, rad/s. */
const ORBIT_LOOK_RAD_PER_S = Math.PI / 4;

/**
 * An `ORBIT` camera one frame on (plan R15, T4): turned about its body by the frame's drag and by
 * the arrows, which move it over the ground the way they point; zoomed by `W` (in) and `S` (out);
 * tilted towards the horizon by `R` and back by `F`; turned in heading by `Q` and `E`. Each is the
 * operator's own motion, which reduced motion leaves as it is.
 */
function flyOrbit(
  camera: CameraState,
  scene: ViewScene,
  dtS: number,
  keys: FreeCameraInput,
  dragged: ViewTurn,
  ground: OrbitGround | undefined,
): CameraState {
  const body = orbitHeldBody(camera, cameraSceneOf(scene));
  if (body === null) {
    return camera;
  }
  const arrows: ViewTurn = {
    yawRad: -keys.rotate.y * ORBIT_ARROW_RAD_PER_S * dtS,
    pitchRad: -keys.rotate.x * ORBIT_ARROW_RAD_PER_S * dtS,
  };
  // The datum's radius along the camera's line, which a frame's turn moves by too little to matter.
  const radiusM = orbitRadiusM(body, camera.pose.positionM);
  let pose = orbitDragged(camera.pose, addTurns(dragged, arrows), radiusM);
  // The surface where the turn brought it, whose floor the zoom holds every frame, even at no step,
  // so that ground drawn since, or higher ground the turn came over, lifts the camera to it at once
  // along its line from the centre (plan R15, T4's lean: a jump, not a camera in rock).
  const surfaceM = groundAboveDatumM(pose, scene, ground);
  pose = orbitZoomed(pose, -keys.translate.z * ORBIT_ZOOM_STEPS_PER_S * dtS, radiusM, surfaceM);
  pose = orbitLooked(
    pose,
    keys.translate.y * ORBIT_LOOK_RAD_PER_S * dtS,
    keys.rotate.z * ORBIT_LOOK_RAD_PER_S * dtS,
  );
  return { ...camera, pose };
}

/**
 * `camera` turned with its body's spin from `before`'s scene to `after`'s, where it is an `ORBIT`
 * camera and both scenes give the body's rotation: it hovers over one place of the ground.
 */
function withGround(camera: CameraState, before: ViewScene, after: ViewScene): CameraState {
  const frame = camera.pose.frame;
  if (camera.preset !== "orbit" || frame.kind !== "body") {
    return camera;
  }
  const from = sceneOrigins(before).bodyFixedRotation(frame.body);
  const to = sceneOrigins(after).bodyFixedRotation(frame.body);
  return from === null || to === null
    ? camera
    : { ...camera, pose: coRotated(camera.pose, from, to) };
}

/** The free camera's full rotation rate, rad/s, at which the arrows turn a look offset too. */
const ARROW_TURN_RAD_PER_S = (FREE_ROTATION_RATE_DEG_PER_S * Math.PI) / 180;

/**
 * A camera one frame on in `scene`: turned by the frame's drag, following its preset, flown by the
 * held keys, eased.
 *
 * @remarks
 * A drag's turn turns a free camera about its own axes, and a `SEAT` or `CHASE` camera's look
 * offset, which the arrows also turn there at the free camera's full rate, without its ramp, so
 * that the drag has a keyboard path in every preset (plan R07, T19.f). Both are the operator's own
 * motion, which reduced motion leaves as it is. A free camera in a body's frame is held
 * {@link FREE_CLEARANCE_M} above its drawn surface along its path ({@link freeFloorOf}).
 */
function flyCamera(
  camera: CameraState,
  scene: ViewScene,
  dtS: number,
  input: Pick<FrameInput, "held" | "reducedMotion" | "turn" | "orbitGround">,
): CameraState {
  const cameraScene = cameraSceneOf(scene);
  const keys = flightInput(input.held);
  const dragged = input.turn ?? NO_TURN;
  const arrows: ViewTurn =
    camera.preset === "free"
      ? NO_TURN
      : {
          yawRad: keys.rotate.y * ARROW_TURN_RAD_PER_S * dtS,
          pitchRad: keys.rotate.x * ARROW_TURN_RAD_PER_S * dtS,
        };
  if (camera.preset === "orbit") {
    return advanceEasedMove(flyOrbit(camera, scene, dtS, keys, dragged, input.orbitGround), dtS);
  }
  const looked = turnLook(camera, addTurns(dragged, arrows), cameraScene);
  const following = turnFreeCamera(followPreset(looked, cameraScene), dragged);
  const floor = freeFloorOf(following, scene, input.orbitGround);
  const flown = stepFreeCamera(following, keys, dtS, input.reducedMotion, cameraScene, floor).state;
  return advanceEasedMove(flown, dtS);
}

/**
 * The surface a free camera is held {@link FREE_CLEARANCE_M} above (fix-black-edges-reverse): the
 * drawn surface of the body whose frame it is in, `ground`'s where it is that body's (its terrain's
 * resident ground, or a sea's surface over it), else its datum, the body's radius along the line
 * from its centre, which the view draws where no ground is resident; none outside `FREE`, in any
 * frame but a body's, or about a body drawn without a radius (`CameraScene.orbitBodies`).
 */
export function freeFloorOf(
  camera: CameraState,
  scene: ViewScene,
  ground: OrbitGround | undefined,
): FreeFloor | undefined {
  const frame = camera.pose.frame;
  if (camera.preset !== "free" || frame.kind !== "body") {
    return undefined;
  }
  const datum = cameraSceneOf(scene).orbitBodies.find((body) => body.id === frame.body);
  if (datum === undefined) {
    return undefined;
  }
  const rotation = sceneOrigins(scene).bodyFixedRotation(frame.body);
  const drawn = ground !== undefined && ground.body === frame.body && rotation !== null;
  const ceilingAboveDatumM = drawn ? Math.max(ground.ceilingAboveDatumM, 0) : 0;
  return {
    body: frame.body,
    ceilingRadiusM: datum.equatorialRadiusM + ceilingAboveDatumM + FREE_CLEARANCE_M,
    floorRadiusM: (positionM) =>
      orbitRadiusM(datum, positionM) +
      (drawn ? ground.groundAboveDatumM(rotateToBodyFixed(rotation, positionM)) : 0) +
      FREE_CLEARANCE_M,
  };
}

/**
 * An instrument view's run one frame on (plan R07, T19): the scene its primary view drew this
 * frame, at the primary's script time, and the instrument's own camera stepped through it as
 * {@link stepRun} steps one, flown by the keys held on the instrument's canvas.
 *
 * @remarks
 * Where the primary's scene is in another system than the instrument last drew, or no longer
 * holds the body or craft its camera is held to, the camera is moved as on a jump, as a server
 * scene's is.
 *
 * @param input - The instrument's own frame: its time since it last drew (it draws at its own
 *   rate), its held keys and the turn the drags on its canvas asked for since.
 */
export function followRun(
  run: ViewRun,
  primary: ViewRun,
  input: Pick<FrameInput, "dtS" | "held" | "reducedMotion" | "turn" | "orbitGround">,
): ViewRun {
  const dtS = Math.min(Math.max(input.dtS, 0), MAX_FREE_STEP_S);
  const { scene } = primary;
  let camera = run.camera;
  if (scene.system !== run.scene.system || !frameHeld(camera, scene)) {
    camera = onSystemChange(camera, cameraSceneOf(scene));
  }
  return {
    source: primary.source,
    tS: primary.tS,
    scene,
    camera: flyCamera(camera, scene, dtS, input),
    orbitGround: input.orbitGround,
  };
}

/**
 * An instrument view's run as it opens (plan R07, T19): the primary's scene, a camera of R02's
 * `camera` role, at the `CHASE` preset where the scene has an own ship (beside a primary at its
 * seat) and else as a new camera starts.
 */
export function startInstrumentRun(primary: ViewRun): ViewRun {
  const fresh: ViewRun = {
    source: primary.source,
    tS: primary.tS,
    scene: primary.scene,
    camera: newCameraState(cameraSceneOf(primary.scene), "camera"),
  };
  const chase = commandRun(
    fresh,
    { kind: "preset", preset: "chase" },
    { easedMoves: false, reducedMotion: true },
  );
  return chase.kind === "done" ? chase.run : fresh;
}

/** The styles a view offers before its adapter has answered: the wireframe alone. */
export const WIREFRAME_ONLY: StyleAvailability = { wireframe: true, photorealistic: false };

/**
 * A command's outcome: the run after it, or why it was refused: a preset that needs an own ship, or
 * a rate step outside `FREE` (R07.T19.b).
 */
export type CommandResult =
  | { readonly kind: "done"; readonly run: ViewRun }
  | {
      readonly kind: "refused";
      readonly reason: "no_own_ship" | "no_body" | "not_free" | "not_orbit";
    };

function cut(run: ViewRun, to: CutDestination, options: CutOptions): CommandResult {
  const result = cutTo(run.camera, to, cameraSceneOf(run.scene), options);
  return result.kind === "refused"
    ? result
    : { kind: "done", run: { ...run, camera: result.state } };
}

/**
 * The run after a camera command: a key's action or a control's (Design note 18's cuts).
 *
 * @remarks
 * `PAGE UP` and `PAGE DOWN` step the free camera's rate only in `FREE`, as the flight keys move
 * only the free camera, so that the rate never changes unseen (decision-r07-t19-layout, item 1b).
 *
 * @param availability - The styles the adapter offers (R01's `styleAvailability`); a refused
 *   style leaves the camera as it was (R07.T7's `withStyle`).
 */
export function commandRun(
  run: ViewRun,
  action: ViewKeyAction,
  options: CutOptions,
  availability: StyleAvailability = WIREFRAME_ONLY,
): CommandResult {
  const cameraScene = cameraSceneOf(run.scene);
  let result: CommandResult;
  switch (action.kind) {
    case "preset":
      result = cut(run, { kind: "preset", preset: action.preset }, options);
      break;
    case "target":
      result = cut(
        run,
        { kind: "target", target: nextTarget(run.camera, cameraScene, action.step) },
        options,
      );
      break;
    case "fov":
      result = {
        kind: "done",
        run: { ...run, camera: { ...run.camera, fovDeg: stepFov(run.camera.fovDeg, action.step) } },
      };
      break;
    case "rate":
      result =
        run.camera.preset === "free"
          ? {
              kind: "done",
              run: { ...run, camera: changeFreeRate(run.camera, action.step, cameraScene) },
            }
          : { kind: "refused", reason: "not_free" };
      break;
    case "zoom":
      result = orbitZoomRun(run, action.steps, cameraScene);
      break;
    case "style": {
      const style = action.style === "toggle" ? otherStyle(run.camera.style) : action.style;
      result = {
        kind: "done",
        run: { ...run, camera: withStyle(run.camera, style, availability) },
      };
      break;
    }
  }
  return result;
}

/**
 * Whether a camera command's outcome cuts the view's image, so that its exposure snaps to it
 * (fix-view-light, `AutoExposure.cut`): a preset's or a target's change that is not an eased move.
 */
export function commandCutsImage(action: ViewKeyAction, after: ViewRun): boolean {
  return (action.kind === "preset" || action.kind === "target") && after.camera.move === null;
}

/** The pose the run draws from: the camera's, blended through an eased move. */
export function runPose(run: ViewRun): CameraPose {
  return displayPose(run.camera, sceneOrigins(run.scene));
}

/** The preset's name as the view shows it. */
export const PRESET_NAMES: Readonly<Record<CameraPreset, string>> = {
  seat: "SEAT",
  chase: "CHASE",
  free: "FREE",
  orbit: "ORBIT",
};

/** A body's frame's name: `BODY <designation>`. */
function bodyFrameName(body: BodyIdHex, scene: ViewScene): string {
  return `BODY ${bodyDesignationIn(body, scene)}`;
}

/** A body's designation as the view labels it, or its ID where the scene draws no such body. */
function bodyDesignationIn(body: BodyIdHex, scene: ViewScene): string {
  return scene.bodies.find((b) => b.id === body)?.designation ?? body;
}

/** The name of the frame a position is in; a body-fixed position is in its body's frame. */
function positionFrameName(position: ViewPosition, scene: ViewScene): string {
  let name: string;
  switch (position.kind) {
    case "galactic":
      name = "GALACTIC";
      break;
    case "system":
      name = "SYSTEM BARYCENTRIC";
      break;
    case "body":
    case "body_fixed":
      name = bodyFrameName(position.body, scene);
      break;
  }
  return name;
}

/** The frame's name on the label block: `SYSTEM BARYCENTRIC`, `BODY <designation>`, `GALACTIC`. */
export function frameName(frame: CameraFrame, scene: ViewScene): string {
  let name: string;
  switch (frame.kind) {
    case "galactic":
      name = "GALACTIC";
      break;
    case "system":
      name = "SYSTEM BARYCENTRIC";
      break;
    case "body":
      name = bodyFrameName(frame.body, scene);
      break;
    case "craft": {
      // A camera held to a craft is in the frame the craft's position is in.
      const position = scene.craft.find((c) => c.id === frame.craft)?.pose.position;
      name = position === undefined ? "SYSTEM BARYCENTRIC" : positionFrameName(position, scene);
      break;
    }
  }
  return name;
}

/** The body a position is held to: a body frame's, or a body-fixed point's; else `null`. */
function positionBody(position: ViewPosition): BodyIdHex | null {
  let body: BodyIdHex | null;
  switch (position.kind) {
    case "body":
    case "body_fixed":
      body = position.body;
      break;
    case "system":
    case "galactic":
      body = null;
      break;
  }
  return body;
}

/**
 * The body whose `FRAME` the view names ({@link frameName}), whose survey line and terrain readout
 * its label block states (plan R10, R10.T12): a body frame's body, and for a camera held to a
 * craft, the body of the frame the craft's position is in, as {@link frameName} names it; `null`
 * for a system or galactic frame, or a body the scene does not hold.
 */
export function frameBody(frame: CameraFrame, scene: ViewScene): ViewBody | null {
  let id: BodyIdHex | null;
  switch (frame.kind) {
    case "galactic":
    case "system":
      id = null;
      break;
    case "body":
      id = frame.body;
      break;
    case "craft": {
      const position = scene.craft.find((c) => c.id === frame.craft)?.pose.position;
      id = position === undefined ? null : positionBody(position);
      break;
    }
  }
  return id === null ? null : (scene.bodies.find((b) => b.id === id) ?? null);
}

/**
 * Whether a view's `SLANT RANGE` reads `SLANT RANGE FROM CAMERA` (the guide's `FROM CAMERA` row):
 * the range is always the camera's, and is so labelled whenever the camera is off the hull, in
 * `CHASE` or `FREE`, or there is no own ship whose hull it could be on ({@link rangesFromCamera}).
 */
export function slantRangeFromCamera(camera: CameraState, scene: ViewScene): boolean {
  return camera.preset !== "seat" || rangesFromCamera(scene);
}

/** The star source's reading until R06's sky (Design note 16). */
export const STAR_SOURCE = "RANGE QUERY · VOLUME-LIMITED · NO EXTINCTION";

/**
 * The `STARS` line's reading while a kept scene's own star field is drawn in the interim field's
 * place, as `ATMOSPHERE TEST`'s is with no server: `STARS: SCENE TEST FIELD`, a fixed test pattern,
 * not a sky, with no count line (plan R08, R08.T10.b; `decision-r08-t10b-ux.md`, item 1; the
 * guide's row).
 */
export const SCENE_TEST_FIELD = "SCENE TEST FIELD";

/**
 * Whether a frame draws the kept scene's own stars in the interim field's place: where the scene
 * carries some, the interim field is empty (no server, or before its answer) and no sky is drawn
 * (plan R08, R08.T10.b; `decision-r08-t10b-ux.md`, item 1).
 */
export function sceneStarsStandIn(
  sceneStars: ReadonlyArray<ViewStar>,
  interim: ReadonlyArray<ViewStar>,
  skyDrawn: boolean,
): boolean {
  return sceneStars.length > 0 && interim.length === 0 && !skyDrawn;
}

/**
 * `lines` with the `STARS` line reading {@link SCENE_TEST_FIELD} where the frame drew the kept
 * scene's own stars ({@link sceneStarsStandIn}), in place of any other reading; as they are
 * otherwise.
 */
export function withSceneStarsLine(
  lines: ReadonlyArray<LabelLine>,
  sceneStars: boolean,
): ReadonlyArray<LabelLine> {
  return sceneStars
    ? lines.map((line) =>
        line.label === "STARS" ? { label: "STARS", value: SCENE_TEST_FIELD } : line,
      )
    : lines;
}

/**
 * `lines` with `GRID OFF` after `STYLE` while the view draws `PHOTOREALISTIC` with its `GRID` at
 * `OFF` (the owner's request, 2026-10-31), as the label block states the view's other settings; as
 * they are otherwise.
 */
export function withGridLine(
  lines: ReadonlyArray<LabelLine>,
  grid: boolean,
  drawn: RenderStyle,
): ReadonlyArray<LabelLine> {
  return grid || drawn !== "photorealistic"
    ? lines
    : lines.flatMap((line) =>
        line.label === "STYLE" ? [line, { label: "GRID", value: "OFF" }] : [line],
      );
}

/** The label of the photorealistic style's white balance line, and its control's. */
export const WHITE_BALANCE_LABEL = "WHITE BALANCE";

/**
 * The white balance's reading (the owner's report, 2026-11-05; the UX ruling, 2026-11-06): `D65`,
 * or `HOST` with the effective temperature of the star whose white the display adapts to after a
 * middle dot, `HOST · T EFF 3444 K` (the star's, never a black body's colour temperature), missing
 * (`HOST · —`) while no host light is drawn and nothing is adapted.
 *
 * @param balancedTeffK - The star's effective temperature, K (`BalancedWhite.teffK`), or `null`
 *   where nothing is adapted.
 */
export function whiteBalanceReading(balance: WhiteBalance, balancedTeffK: number | null): string {
  const name = whiteBalanceName(balance);
  let reading: string;
  switch (balance) {
    case "d65":
      reading = name;
      break;
    case "host":
      reading =
        balancedTeffK === null
          ? `${name} · ${MISSING_READING}`
          : `${name} · T EFF ${formatTemperatureK(balancedTeffK)} K`;
      break;
  }
  return reading;
}

/**
 * `lines` with `WHITE BALANCE` after `METER` (or after `EXPOSURE` where no `METER` stands) while
 * it `stands`: while any view of the display draws `PHOTOREALISTIC`, whose tone step it sets
 * ({@link whiteBalanceReading}); as they are while every view draws the wireframe, which takes none.
 */
export function withWhiteBalanceLine(
  lines: ReadonlyArray<LabelLine>,
  balance: WhiteBalance,
  balancedTeffK: number | null,
  stands: boolean,
): ReadonlyArray<LabelLine> {
  if (!stands) {
    return lines;
  }
  const after = lines.some((line) => line.label === "METER") ? "METER" : "EXPOSURE";
  const line: LabelLine = {
    label: WHITE_BALANCE_LABEL,
    value: whiteBalanceReading(balance, balancedTeffK),
  };
  return lines.flatMap((each) => (each.label === after ? [each, line] : [each]));
}

/**
 * The star source's reading where the scene's system has no known position (a server scene's
 * system the client was not told of, R02.T17): no range query can be centred, so none is drawn.
 */
export const STARS_WITHOUT_POSITION = "NOT AVAILABLE: the system's position is not known";

/**
 * A value within a reading that is set in a field of its own: right-aligned in a fixed width, and
 * stale apart from the rest of the reading. The sky's limit before its kind, `V 9.5 mag` in
 * `V 9.5 mag CAM` (R06.T13.j), and its edge in the stars-arriving note,
 * `BEYOND 2000 ly: STREAMING` (R06.T11.f), are two.
 */
export interface LabelField {
  /**
   * Its text as it stands in the reading: a run that never breaks, `2000 ly`, or the start of one
   * before a space, `V 9.5 mag`, whose rest stays on its line after the field.
   */
  readonly text: string;
  /** Its width, ch: its longest reading's with its stale mark, so that the line never moves. */
  readonly widthCh: number;
  /** Whether it is stale: muted, with its trailing `S`, while the rest of the reading is not. */
  readonly stale: boolean;
}

/** One line of the label block: its label and its reading. */
export interface LabelLine {
  readonly label: string;
  readonly value: string;
  /** Set on a reading of the server's scene while the scene is stale: muted, with its `S`. */
  readonly stale?: true;
  /** The values of the reading set in fields of their own, in the reading's order, or none. */
  readonly fields?: ReadonlyArray<LabelField>;
  /**
   * Set where each middle dot of the reading leads the part after it rather than standing between
   * the parts (`readingParts`' `dotsLead`): on the sky's `STARS` readings (R06.T13.j) and the
   * wireframe's `CONTOUR INTERVAL` (R10.T11).
   */
  readonly dotsLead?: true;
}

/**
 * The free camera's translation rate, the speed its flight keys fly it at, as the view reads it, three significant figures:
 * `RATE 316 m/s`, then in km/s from 1 km/s, `RATE 1.00 km/s` (the guide's "Numbers").
 *
 * @param rateStep - The camera's rate step, {@link freeRateMPerS}'s argument.
 */
export function freeRateReading(rateStep: number): string {
  const rateMPerS = freeRateMPerS(rateStep);
  return rateMPerS < 1000
    ? `RATE ${formatSignificant(rateMPerS)} m/s`
    : `RATE ${formatSignificant(rateMPerS / 1000)} km/s`;
}

/** The exposure's reading: `EV100 -1.0 MAN`. */
export function exposureReading(exposure: ExposureControl): string {
  return `EV100 ${formatNumber(controlEv100(exposure), 1)} ${exposureLevelReading(exposure)}`;
}

/**
 * A look offset as the view reads it (plan R07, T19.f): the line of sight's relative bearing,
 * clockwise from the preset's own, `000°` to `359°`, and its signed elevation from it, in whole
 * degrees, `345° +05°`.
 */
export function lookReading(offset: LookOffset): string {
  const toDeg = 180 / Math.PI;
  const bearing = formatBearingDeg(-offset.azimuthRad * toDeg);
  return `${bearing} ${formatSignedDeg(offset.elevationRad * toDeg)}`;
}

/**
 * A camera's preset as the label block reads it: `SEAT`, `CHASE`, or in `FREE` the free camera's
 * rate after a middle dot, `FREE · RATE 1.00 km/s`, so that the rate is on show while the camera
 * panel is folded (decision-r07-t19-layout, item 1b); and in `SEAT` or `CHASE`, while a drag or
 * the arrows have turned the camera from its preset, the offset after a middle dot,
 * `SEAT · LOOK 345° +05°` (plan R07, T19.f), which the preset's key pressed again clears.
 */
export function cameraReading(camera: CameraState): string {
  const name = PRESET_NAMES[camera.preset];
  if (camera.preset === "free") {
    return `${name} · ${freeRateReading(camera.free.rateStep)}`;
  }
  return hasLookOffset(camera.offset) ? `${name} · LOOK ${lookReading(camera.offset)}` : name;
}

/**
 * A kept scene's clock rate as the label block reads it (R07.T16.k; the guide's `SCENE CLOCK`
 * row): its seconds a second as a whole number with the unit `s/s`, `100 s/s`, a unit rate as the
 * display time's `RUN 1 d/s` is, grouped in threes from five digits as any number is.
 *
 * @remarks
 * Every kept scene's rate is a whole number of seconds a second (`ECLIPSE TEST`'s 100, the rest
 * 1), so the reading is exact; the label block's tests hold every scene of {@link SCENE_OPTIONS}
 * to it, so that a kept scene at 2.5 never reads `3 s/s`.
 *
 * @param secondsPerSecond - The scene's simulation seconds a real second,
 *   {@link ViewScene.timeRate}.
 */
export function sceneClockReading(secondsPerSecond: number): string {
  return `${formatNumber(secondsPerSecond, 0)} s/s`;
}

/**
 * The label block's lines (Design note 16): always the frame, the time with its time system, the
 * style, the camera preset ({@link cameraReading}), the field of view and the exposure with its
 * level, and the star source;
 * the scene's name in a kept scene, and after it, while that scene's clock runs at other than one
 * second a second, its rate, `SCENE CLOCK 100 s/s` ({@link sceneClockReading}, R07.T16.k), so
 * that a `TIME` that runs fast says so. Where its positions are seen from
 * ({@link positionsStatement}), `ROTATION: NOT YET MODELLED` while a body other than a star, with a radius, has no
 * rotation (decision-r07-rotation-note), and `ROTATION: NOT RESOLVED` while the granted detail
 * level withholds one's (rotation-not-resolved) are statements ({@link labelStatements}).
 *
 * @remarks
 * `SCENE` and `SCENE CLOCK` describe the display's scene, not one view's picture, so an
 * instrument's block leaves both out (`InstrumentView`'s lines), as the guide's Views bullet has
 * them stand on the `PRIMARY` view's block alone. The server's scene names neither: its time is
 * the simulation's own, not a kept scene's script.
 *
 * While the view draws a body's surveyed terrain in the wireframe, the contour interval it draws it
 * at stands directly after `FOV`, `CONTOUR INTERVAL 200 m · INDEX 1 km` (plan R10, R10.T11; the
 * guide's Views; decision-r10-view-block-room §5), the wireframe's statement of vertical scale
 * beside `FOV`'s angular one; it is a statement of the picture drawn, not of the server's data, so
 * it does not go stale. An instrument's block states its own after its `FOV` (R10.T12.b;
 * decision-r10-view-block-room §6), the stage's views at one pose stating one interval.
 *
 * @param stale - Whether the server's scene is stale (`useScene`'s `stale`): its time, held where
 *   the scene went stale, then reads as the guide's stale value.
 * @param contourIntervalM - The contour interval the view's last frame drew its wireframe terrain
 *   at, m (`ViewFrameDrawn.contourIntervalM`), or `null` while it draws none.
 */
export function labelLines(
  run: ViewRun,
  exposure: ExposureControl,
  stale = false,
  contourIntervalM: number | null = null,
): ReadonlyArray<LabelLine> {
  const { scene, camera } = run;
  const time = `UT ${formatUniverseTimeDhms(scene.time)}`;
  const lines: LabelLine[] = [
    { label: "FRAME", value: frameName(camera.pose.frame, scene) },
    stale ? { label: "TIME", value: time, stale: true } : { label: "TIME", value: time },
    { label: "STYLE", value: styleName(camera.style) },
    { label: "CAMERA", value: run.scripted === true ? SCRIPTED_CAMERA : cameraReading(camera) },
    { label: "FOV", value: `${String(camera.fovDeg)}°` },
    ...(contourIntervalM === null ? [] : [contourIntervalLine(contourIntervalM)]),
    { label: "EXPOSURE", value: exposureReading(exposure) },
    {
      label: "STARS",
      value: scene.barycentre === null ? STARS_WITHOUT_POSITION : STAR_SOURCE,
    },
  ];
  if (scene.provenance.kind === "kept") {
    lines.push({ label: "SCENE", value: scene.provenance.name });
    if (scene.timeRate !== 1) {
      lines.push({ label: "SCENE CLOCK", value: sceneClockReading(scene.timeRate) });
    }
  }
  return lines;
}

/** The label of the wireframe's contour interval's line (plan R10, R10.T11; the guide's row). */
export const CONTOUR_INTERVAL_LABEL = "CONTOUR INTERVAL";

/**
 * The wireframe's `CONTOUR INTERVAL` line at `intervalM`, m: `200 m · INDEX 1 km`, the interval in
 * a field of {@link CONTOUR_FIELD_CH}, so that `· INDEX` never moves as the interval steps (the
 * guide's "Numbers"), and its middle dot leading the index's part, as the sky's `STARS` line's
 * lead theirs (decision-r10-view-block-room §5).
 *
 * @remarks
 * The index ends the line with no field: nothing follows it for it to move, and where this line is
 * its plate's widest the plate is a character narrower or wider as the index changes unit. Beside
 * an open slot at 1280 × 720 the block sets the line on three rows, `500 m`, `· INDEX` and
 * `2.5 km` (seen in R10.T11's look), the index's part breaking where its column, about 114 px, is
 * narrower than its 128: the leading dot keeps `INTERVAL` and `INDEX`, side by side on the second
 * row, from reading as one label.
 */
export function contourIntervalLine(intervalM: number): LabelLine {
  const interval: LabelField = {
    text: contourLengthReading(intervalM),
    widthCh: CONTOUR_FIELD_CH,
    stale: false,
  };
  return {
    label: CONTOUR_INTERVAL_LABEL,
    value: contourIntervalReading(intervalM),
    fields: [interval],
    dotsLead: true,
  };
}

/** The head of the statement of where a view's positions are seen from (the guide's Views). */
const POSITIONS_SEEN_FROM = "POSITIONS AS SEEN FROM";

/** The statement of a view whose camera is off the hull: positions are as the ship sees them. */
export const POSITIONS_FROM_SHIP = `${POSITIONS_SEEN_FROM} SHIP`;

/**
 * The statement of where the view's positions are seen from, while that is not its camera, or
 * `null`: {@link POSITIONS_FROM_SHIP} while the camera is off the hull; and in the body inspection,
 * a kept scene of served bodies seen from one body's centre ({@link ViewScene.served}), that body
 * by its designation as the view labels it, `POSITIONS AS SEEN FROM GPF 001B3Z C-17 /1024`, in its
 * place, on the same line and set the same way (the owner's delegated call, 2026-11-01).
 */
export function positionsStatement(run: ViewRun): string | null {
  const { scene, camera } = run;
  if (scene.served !== undefined) {
    return `${POSITIONS_SEEN_FROM} ${bodyDesignationIn(scene.served.seenFrom, scene)}`;
  }
  return camera.preset !== "seat" && scene.ownShip !== null ? POSITIONS_FROM_SHIP : null;
}

/**
 * The statement the `PRIMARY` view's block carries while the `EASED CAMERA MOVES` setting is on
 * and applied, not under reduced motion (decision-r07-t19-layout, item 1b): display-wide, so on
 * the primary's block alone, and stated only while it is on, as `DECORATION ON` is.
 */
export const EASED_MOVES_STATEMENT = "EASED CAMERA MOVES";

/**
 * The statement while the rotation of a body other than a star, with a radius, is not modelled:
 * this generator version does not compute it, or a kept scene sets none
 * (decision-r07-rotation-note).
 */
export const ROTATION_NOT_MODELLED = "ROTATION: NOT YET MODELLED";

/**
 * The statement while the detail level granted to the console withholds the rotation of a body
 * other than a star, with a radius (`ViewBody.rotationNotResolved`; rotation-not-resolved): never
 * read as "none" or as not modelled.
 */
export const ROTATION_NOT_RESOLVED = "ROTATION: NOT RESOLVED";

/**
 * The steady statements under the label block's lines, each while its condition holds, as
 * {@link labelLines} states them.
 *
 * @remarks
 * {@link ROTATION_NOT_RESOLVED} stands directly after {@link ROTATION_NOT_MODELLED} where both
 * hold, from two bodies, as the guide's "Data states" places a `NOT RESOLVED` note after its
 * `NOT YET MODELLED` one, and both before the terrain annunciation. `DECORATION ON` stands after
 * the terrain's annunciation where the view drew decoration and no survey line of its states it
 * (plan R11, R11.T1; `decorationStatement`).
 *
 * @param terrain - The view's debounced terrain annunciation (plan R05, T9), or `null` while
 *   neither condition holds or the view draws no terrain.
 * @param decoration - Whether `DECORATION ON` stands among the statements; not unless given.
 */
export function labelStatements(
  run: ViewRun,
  terrain: TerrainAnnunciation | null = null,
  decoration = false,
): ReadonlyArray<string> {
  const statements: string[] = [];
  const positions = positionsStatement(run);
  if (positions !== null) {
    statements.push(positions);
  }
  // The bodies whose graticule turns with their rotation: a star's is a reference grid, and a body
  // with no radius is its symbol at any range.
  const drawn = run.scene.bodies.filter((body) => body.kind !== "star" && body.radiusM > 0);
  if (drawn.some((body) => body.rotation === null && body.rotationNotResolved !== true)) {
    statements.push(ROTATION_NOT_MODELLED);
  }
  if (drawn.some((body) => body.rotationNotResolved === true)) {
    statements.push(ROTATION_NOT_RESOLVED);
  }
  if (terrain !== null) {
    statements.push(terrain);
  }
  if (decoration) {
    statements.push(DECORATION_ON);
  }
  return statements;
}

/**
 * A statement of the label block that is a request's status, set as every request's `REJECTED` is
 * (the guide's survey line; `StatusLine`): `refused` in `--text` where the server refused what
 * was asked, `fault` in `--status-caution` for its own failure (`ATMOSPHERE REJECTED`'s, plan R08,
 * R08.T10.b).
 */
export interface StatusStatement {
  readonly text: string;
  readonly standing: "refused" | "fault";
}

/**
 * A statement of the label block that is a description, not a state: one of `ATMOSPHERE:
 * APPROXIMATE`'s reasons.
 *
 * @remarks
 * It is set whole as a sentence in its own case with no letter spacing, its head included, and is
 * never tracked as an annunciation, colon or not (`decision-r08-approximate-plate.md` §6,
 * 2026-10-27; plan R08, R08.T10.d): `Multiple scattering: drawn by the thin-atmosphere method
 * beyond its checked range, for KX 4417 /2`, `e− scattering: left out, …`.
 */
export interface SentenceStatement {
  readonly text: string;
  readonly standing: "sentence";
}

/**
 * A statement of the label block: a steady note's text, a request's {@link StatusStatement}, or a
 * {@link SentenceStatement}.
 */
export type LabelStatement = string | StatusStatement | SentenceStatement;

/** A statement's text. */
export function statementText(statement: LabelStatement): string {
  return typeof statement === "string" ? statement : statement.text;
}

/** Whether a statement is a {@link SentenceStatement}, one of a note's reasons. */
function isSentence(statement: LabelStatement): statement is SentenceStatement {
  return typeof statement !== "string" && statement.standing === "sentence";
}

/** The statement while the photorealistic style is chosen and its image is not yet drawn. */
export const PHOTOREAL_PREPARING = "PHOTOREALISTIC: PREPARING";

/**
 * The note while the photorealistic frame is drawn and its scene has a craft, the own ship
 * included (R07.T16.e; decision-r07-t16a, item 3): no craft's light is computed, so each is drawn
 * as its cased hull outline on a `--surface-0` silhouette, never read as its own.
 */
export const CRAFT_PHOTOMETRY_STATEMENT = "CRAFT PHOTOMETRY: NOT YET MODELLED";

/**
 * The note while the photorealistic frame is drawn and its scene has a ring whose profile is the
 * provisional one (plan R11, R11.T9.c; Design note 13; the UX ruling, 2026-11-18): the gaps' widths
 * and depths, and the even optical depth across the rest, are the console's, drawn in the ring and
 * in its shadow, never read as the ring's own. Scene-level, as the bodies' photometry note is.
 */
export const RING_PROFILE_STATEMENT = "RING PROFILE: NOT YET MODELLED";

/**
 * {@link CRAFT_PHOTOMETRY_STATEMENT} composed with `BODY PHOTOMETRY: NOT YET MODELLED` into one
 * note, in that note's place, while both hold, as the guide composes its pairs of notes.
 */
export const BODY_AND_CRAFT_PHOTOMETRY_STATEMENT = "BODY AND CRAFT PHOTOMETRY: NOT YET MODELLED";

/** The body note that {@link BODY_AND_CRAFT_PHOTOMETRY_STATEMENT} takes the place of. */
const BODY_PHOTOMETRY_LABEL: AppearanceLabel = "BODY PHOTOMETRY: NOT YET MODELLED";

/**
 * The photorealistic style's statements under the label block (R07.T8.a), none in the wireframe:
 * {@link PHOTOREAL_PREPARING} while the view still draws its wireframe in its place (its pipelines
 * compiling); then, while the scene has a body to light, the lighting line while no star lights it
 * (decision-r07-t8a, item 1) and each label the drawn bodies carry (`BODY PHOTOMETRY: NOT YET
 * MODELLED` for the provisional photometry, Design note 5); and, while the scene has a craft,
 * {@link CRAFT_PHOTOMETRY_STATEMENT}, composed with the body note into
 * {@link BODY_AND_CRAFT_PHOTOMETRY_STATEMENT} where both hold (R07.T16.e); then, while the scene has
 * a ring of the provisional profile, {@link RING_PROFILE_STATEMENT} (R11.T9.c).
 *
 * @remarks
 * Scene-level, as the bodies' labels are (`litLabelsOf`): a craft's note stands with the scene's
 * craft, whether or not one is in the picture, and with no lit body as well.
 *
 * The atmosphere's notes come after the others, the lit bodies' labels among them (plan R08,
 * R08.T10.b; `labels.ts`'s `atmosphereNotes`), so that `ATMOSPHERE: NOT RESOLVED` stands after
 * every `NOT YET MODELLED` note: its bodies' labels in their order, with each `ATMOSPHERE REJECTED`
 * line after `ATMOSPHERE: NOT RESOLVED` and before the annunciations, a {@link StatusStatement}
 * standing as every request's `REJECTED` does, and each of `ATMOSPHERE: APPROXIMATE`'s reasons
 * straight after it, naming its bodies (R08.T10.c), a {@link SentenceStatement} (R08.T10.d).
 *
 * @param drawn - The style the view's last frame was drawn in.
 * @param labels - The appearance labels of the bodies the photorealistic frame lights.
 * @param atmosphere - What the view's last frame said of its bodies' atmospheres
 *   (`atmosphereShownOf`); none where absent.
 */
export function photorealStatements(
  run: ViewRun,
  lighting: LightingState,
  drawn: RenderStyle,
  labels: ReadonlyArray<AppearanceLabel>,
  atmosphere: ViewAtmosphereShown = NO_ATMOSPHERE_SHOWN,
): ReadonlyArray<LabelStatement> {
  if (run.camera.style !== "photorealistic") {
    return [];
  }
  if (drawn !== "photorealistic") {
    return [PHOTOREAL_PREPARING];
  }
  const hasCraft = run.scene.craft.length > 0;
  if (!run.scene.bodies.some((body) => isLitKind(body.kind))) {
    return hasCraft ? [CRAFT_PHOTOMETRY_STATEMENT] : [];
  }
  const line = lightingStatement(lighting);
  const bodyNotes: ReadonlyArray<string> = [...new Set(labels)];
  let notes = bodyNotes;
  if (hasCraft) {
    notes = bodyNotes.includes(BODY_PHOTOMETRY_LABEL)
      ? bodyNotes.map((note) =>
          note === BODY_PHOTOMETRY_LABEL ? BODY_AND_CRAFT_PHOTOMETRY_STATEMENT : note,
        )
      : [...bodyNotes, CRAFT_PHOTOMETRY_STATEMENT];
  }
  const air: ReadonlyArray<LabelStatement> = atmosphereNotes(
    atmosphere.labels,
    atmosphere.plate,
    atmosphere.approximate,
  ).map(atmosphereNoteStatement);
  // On its own line after the photometry notes and before every atmosphere note (R11.T9.c).
  const rings = run.scene.rings.some(ringProfileProvisional) ? [RING_PROFILE_STATEMENT] : [];
  return [...(line === null ? [] : [line]), ...notes, ...rings, ...air];
}

/**
 * An atmosphere note as the label block sets it: a `note` as its text, a `reason` as a
 * {@link SentenceStatement} (plan R08, R08.T10.d), and a `refused` or `fault` line as a
 * {@link StatusStatement} (R08.T10.b).
 */
export function atmosphereNoteStatement(note: AtmosphereNote): LabelStatement {
  let statement: LabelStatement;
  switch (note.standing) {
    case "note":
      statement = note.statement;
      break;
    case "reason":
      statement = { text: note.statement, standing: "sentence" };
      break;
    case "refused":
    case "fault":
      statement = { text: note.statement, standing: note.standing };
      break;
  }
  return statement;
}

/**
 * An instrument view's photorealistic statements, less those the `PRIMARY` view's block shows
 * already.
 *
 * @remarks
 * Each statement the primary's block shows is dropped (decision-r07-t19-layout, item 5), save
 * `PHOTOREAL_PREPARING`, the instrument's own, and save `ATMOSPHERE: APPROXIMATE` where one of the
 * instrument's own reasons stands, since a reason line never stands without its note
 * (`decision-r08-approximate-plate.md` §6, item 4, 2026-10-27; plan R08, R08.T10.d). The note's
 * reasons are the sentences straight after it, so it stays straight above the first that stands.
 * Where none of its reasons stands, the note is dropped as any statement is, where the primary
 * shows it.
 *
 * @param own - {@link photorealStatements} of the instrument's own picture.
 * @param primary - The photorealistic statements the primary's block shows.
 */
export function instrumentPhotorealStatements(
  own: ReadonlyArray<LabelStatement>,
  primary: ReadonlyArray<LabelStatement>,
): ReadonlyArray<LabelStatement> {
  const shown = new Set(primary.map(statementText));
  const fresh = (statement: LabelStatement): boolean => !shown.has(statementText(statement));
  // The note's reasons are the sentences straight after it (`atmosphereNotes`' order).
  const note = own.indexOf(ATMOSPHERE_STATEMENTS.atmosphereApproximate);
  const after = note < 0 ? [] : own.slice(note + 1);
  const firstOther = after.findIndex((statement) => !isSentence(statement));
  const reasons = firstOther < 0 ? after : after.slice(0, firstOther);
  const reasonStands = reasons.some(fresh);
  return own.filter(
    (statement, i) =>
      statement === PHOTOREAL_PREPARING || fresh(statement) || (i === note && reasonStands),
  );
}

/**
 * A note with the reasons that follow it, `ATMOSPHERE: APPROXIMATE` and its sentences, which the
 * plate folds behind the note (`LabelStatements`); any other statement with none.
 */
export interface StatementGroup {
  readonly statement: LabelStatement;
  readonly reasons: ReadonlyArray<SentenceStatement>;
}

/**
 * The statements in order as the plate sets them, each sentence with the note before it, whose
 * reasons the plate folds behind it (`LabelStatements`; the owner's request, 2026-11-01).
 */
export function statementGroups(
  statements: ReadonlyArray<LabelStatement>,
): ReadonlyArray<StatementGroup> {
  const groups: StatementGroup[] = [];
  for (const statement of statements) {
    const last = groups.at(-1);
    if (isSentence(statement) && last !== undefined && typeof last.statement === "string") {
      groups[groups.length - 1] = { ...last, reasons: [...last.reasons, statement] };
    } else {
      groups.push({ statement, reasons: [] });
    }
  }
  return groups;
}

/**
 * Each body kind's name in the list's `KIND` column, as the guide's nomenclature names it (its
 * `KIND` row): `PLANET`, `DWARF PLANET`, `MOON`, `UNRESOLVED CONTACT`, and `STAR`.
 */
export const BODY_KIND_NAMES: Readonly<Record<ViewBodyKind, string>> = {
  star: "STAR",
  planet: "PLANET",
  dwarf_planet: "DWARF PLANET",
  moon: "MOON",
  unresolved: "UNRESOLVED CONTACT",
};

/** A row of the view's list: a target with its range. */
export interface MarkRow {
  /** The row's key: the target's kind and ID. */
  readonly key: string;
  readonly target: CameraTarget;
  /** Its designation, `TEST HULL` for a craft drawn by the test hull. */
  readonly name: string;
  /** What it is: one of {@link BODY_KIND_NAMES}, or `CRAFT`. */
  readonly kind: string;
  /** Its range, with its unit: `384 Mm`. */
  readonly range: string;
  /** The unit the range is in, which the next update keeps within its hysteresis. */
  readonly unit: BodyDistanceUnit;
  /** Whether the range is from the camera, there being no own ship (Design note 17). */
  readonly fromCamera: boolean;
  /**
   * A craft's closure rate on the own ship: `known`, with its sign, `+3.40 m/s`; `unknown`
   * where its or the own ship's velocity is not known; `none` for a body, or with no own ship.
   */
  readonly closure: ClosureReading;
}

/**
 * A list row's closure rate: `none` for a body or with no own ship to close on, `unknown` where its
 * or the own ship's velocity is not known (shown as {@link MISSING_READING}), else `known`.
 */
export type ClosureReading =
  | { readonly kind: "none" }
  | { readonly kind: "unknown" }
  | { readonly kind: "known"; readonly text: string };

/** A reading the scene does not have: an em dash, shown in `--text-muted` (the guide's "Missing"). */
export const MISSING_READING = "—";

/** A closure rate with its sign, since direction matters (the guide's "Numbers"): `+3.40 m/s`. */
function closureText(closureMPerS: number): string {
  const sign = closureMPerS < 0 ? "-" : "+";
  return `${sign}${formatSignificant(Math.abs(closureMPerS))} m/s`;
}

/**
 * A row's range as the canvas labels and the list's accessible names read it, `FROM CAMERA` with
 * no own ship; the list's rows show the bare range under its `RANGE FROM CAMERA` head
 * (R07.T19.b).
 */
export function rangeText(row: MarkRow): string {
  return row.fromCamera ? `${row.range} FROM CAMERA` : row.range;
}

/** Whether a scene's ranges are from the camera: it has no own ship to measure from. */
export function rangesFromCamera(scene: ViewScene): boolean {
  return !scene.craft.some((craft) => craft.id === scene.ownShip);
}

/**
 * A note of a view's list (plan R10, R10.T16.c; decision-r10-t16-review §1): a body's survey edge
 * in the view's picture, with its range, set after the list's options and never one of them.
 */
export interface SurveyEdgeListNote extends SurveyEdgeNote {
  /** The note's key, its body's: the next showing keeps its unit within its hysteresis by it. */
  readonly key: string;
  /** The body's designation, as the list's option for it names it (`MarkRow.name`). */
  readonly designation: string;
  /** The range to the edge's nearest point seen, m, by which the notes are ordered. */
  readonly rangeM: number;
  /** Whether the range is from the camera, there being no own ship: `FROM CAMERA` follows it. */
  readonly fromCamera: boolean;
}

/**
 * The view list's survey-edge notes (the guide's Views; decision-r10-t16-review §1): one for each
 * body whose edge has a point seen in the frame's picture, nearest first by its range, ties by its
 * designation, each range from the own ship where there is one, else from the camera
 * (`FROM CAMERA`), its unit kept within its hysteresis from the note `previous` gave it.
 *
 * @param edges - The frame's survey edges (`WireframeDrawList.surveyEdges`); one with no point seen
 *   has no note, and a body's unit is dropped while it has none.
 * @param previous - The notes last shown in this view, whose units the new ones keep.
 */
export function surveyEdgeNotes(
  scene: ViewScene,
  edges: ReadonlyArray<DrawnSurveyEdge>,
  previous: ReadonlyArray<SurveyEdgeListNote> = [],
): ReadonlyArray<SurveyEdgeListNote> {
  const fromCamera = rangesFromCamera(scene);
  const notes: SurveyEdgeListNote[] = [];
  for (const edge of edges) {
    const body = scene.bodies.find((each) => each.id === edge.body);
    if (edge.nearestRangeM === null || body === undefined) {
      continue;
    }
    const key = `survey-edge:${edge.body}`;
    const unit = previous.find((note) => note.key === key)?.unit ?? null;
    notes.push({
      ...surveyEdgeNote(body.designation, edge.nearestRangeM, fromCamera, unit),
      key,
      designation: body.designation,
      rangeM: edge.nearestRangeM,
      fromCamera,
    });
  }
  return notes.toSorted((a, b) => {
    if (a.rangeM !== b.rangeM) {
      return a.rangeM - b.rangeM;
    }
    if (a.designation === b.designation) {
      return 0;
    }
    return a.designation < b.designation ? -1 : 1;
  });
}

/** A target's key, stable from frame to frame. */
export function targetKey(target: CameraTarget): string {
  return target.kind === "body" ? `body:${target.body}` : `craft:${target.craft}`;
}

/**
 * The list's rows (Design note 17): the bodies, then the craft but the own ship, each with its
 * range from the own ship where there is one, else from the camera, its unit switching with
 * hysteresis from the one it was last shown in.
 */
export function markRows(
  run: ViewRun,
  previousUnits: ReadonlyMap<string, BodyDistanceUnit> = new Map(),
): ReadonlyArray<MarkRow> {
  const { scene } = run;
  const origins = sceneOrigins(scene);
  const pose = runPose(run);
  const own = scene.craft.find((c) => c.id === scene.ownShip);
  const fromCamera = rangesFromCamera(scene);
  return cameraSceneOf(scene).targets.map((target) => {
    const position = targetPosition(target, origins);
    const rangeM =
      own === undefined
        ? norm(relativeToCamera(position, pose, origins))
        : norm(differenceM(position, own.pose.position, origins));
    const body =
      target.kind === "body" ? scene.bodies.find((b) => b.id === target.body) : undefined;
    const craft =
      target.kind === "craft" ? scene.craft.find((c) => c.id === target.craft) : undefined;
    const key = targetKey(target);
    const distance = formatBodyDistance(rangeM / 1000, previousUnits.get(key) ?? null);
    let closure: ClosureReading = { kind: "none" };
    if (craft !== undefined && own !== undefined) {
      const closureMPerS = closureRateMPerS(
        differenceM(craft.pose.position, own.pose.position, origins),
        own.velocityMPerS === null || craft.velocityMPerS === null
          ? null
          : sub(craft.velocityMPerS, own.velocityMPerS),
      );
      closure =
        closureMPerS === null
          ? { kind: "unknown" }
          : { kind: "known", text: closureText(closureMPerS) };
    }
    return {
      key,
      target,
      name:
        body?.designation ??
        (craft === undefined ? "" : `${craft.designation} · ${craft.hull.name}`),
      kind: body === undefined ? "CRAFT" : BODY_KIND_NAMES[body.kind],
      range: `${distance.value} ${distance.unit}`,
      unit: distance.unit,
      fromCamera,
      closure,
    };
  });
}
