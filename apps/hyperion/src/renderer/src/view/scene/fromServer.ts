/**
 * The server's scene as the view draws it (plan R02, R02.T17): R03's client scene at one frame
 * turned into an engine-agnostic {@link ViewScene}.
 *
 * @remarks
 * The positions are `sceneAt`'s (rendering plan R03, R03.T13): the ship's local body is drawn where
 * it is at the frame's time (`geometricM`), and every other body and star where the ship sees it
 * (`apparentM`), a free camera's own local body included (R03's design note 7); a contact stands at
 * the server's seen position. Lighting takes each body's retarded centre instead (plan R07,
 * T10.a): where it was when the light seen left it, without aberration, the local body's
 * included. The system's designation and galactic position come from a
 * {@link SystemPlace}: the scene's own (R03.T16), or, from a server that does not send it, one the
 * client already holds; the designations are composed here, at every frame, so that one learnt
 * after the arrival relabels the bodies at once.
 */
import {
  type BodyIdHex,
  formatBodyId,
  type SystemIdHex,
  type UniverseTime,
} from "@hyperion/protocol";

import { add, norm, scale, sub, vec3, type Vec3 } from "../../geometry/vec3";
import { KM_PER_RSUN } from "../../lib/format";
import {
  type SceneFrame,
  type SceneStarFrame,
  sceneAt,
  shipObserver,
  systemPlacements,
} from "../../lib/scene/apparent";
import { spanSeconds } from "../../lib/scene/lightTime";
import type {
  SceneCraft,
  SceneKinematics,
  SceneModel,
  SceneParts,
  ScenePosition,
  SystemPlace,
} from "../../lib/scene/model";
import { barycentreAt } from "../../lib/scene/place";
import { bodySymbol } from "../../lib/system/bodySymbols";
import { orbitNormal } from "../../lib/system/hierarchy";
import type { Section, SystemBody, SystemBodyRotation } from "../../lib/system/model";
import { bodyFixedAxesAt } from "../../lib/system/rotation";
import { EARTH_MASS_KG } from "../../lib/system/bodiesWire";
import { GRAVITATIONAL_CONSTANT_M3_PER_KG_S2 } from "../../lib/system/constants";
import { bodyDesignation } from "../../lib/system/wire";
import { heldAppearanceOf, reportBondRatioFinding } from "../appearance/fromWire";
import type { CameraPose, CraftId } from "../camera/pose";
import { IDENTITY_QUATERNION, lookAlong } from "../camera/quaternion";
import { type FrameOrigins, galacticTranslated, type ViewPosition } from "../coords/position";
import { frameOrigin } from "../coords/relative";
import {
  IDENTITY_ROTATION,
  type Rotation3,
  rotateToBody,
  rotation3FromRows,
} from "../coords/rotation";
import { TEST_HULL } from "./hull";
import {
  bodyKindSymbol,
  type BodyMarkSymbol,
  type CraftPose,
  type PathPose,
  sceneOrigins,
  type ViewBody,
  type ViewBodyKind,
  type ViewCraft,
  type RetardedCentre,
  type ViewOrbit,
  type ViewRing,
  type ViewScene,
} from "./model";

/** The own ship's craft in a server scene: R03's ship stand-in. */
export const SERVER_OWN_SHIP: CraftId = "ship";

/** The own ship's designation in the view while it is R03's stand-in, until sessions name it. */
export const SERVER_OWN_SHIP_DESIGNATION = "OWN SHIP";

/** Metres in the nominal solar radius (IAU 2015 Resolution B3), from `lib/format.ts`' kilometres. */
const SOLAR_RADIUS_M = KM_PER_RSUN * 1_000;

/** Galactic north, which stands for the own ship's dorsal side while its attitude is a guess. */
const GALACTIC_NORTH = vec3(0, 0, 1);

/**
 * GM⊕, m³ s⁻²: the simulation's Earth mass times G (`bodiesWire.ts`' EARTH_MASS_KG, itself GM⊕ ÷
 * G, 3.986 004 × 10¹⁴ m³ s⁻² ÷ G), by which a body's mass in Earth masses gives its GM.
 */
const EARTH_GM_M3S2 = EARTH_MASS_KG * GRAVITATIONAL_CONSTANT_M3_PER_KG_S2;

/** Why the server's scene cannot be drawn now, or `null` when it can. */
export type ServerSceneGap = "no_system" | "no_tidal_radius";

/**
 * Whether a scene model can be drawn: it must hold a system, with its tidal radius, and the ship
 * stand-in in it.
 */
export function serverSceneGap(model: SceneModel): ServerSceneGap | null {
  if (model.system === null || shipObserver(model, model.clock.time) === null) {
    return "no_system";
  }
  return model.system.tidalRadiusM === null ? "no_tidal_radius" : null;
}

/**
 * The view's scene at the time the model's latest push states, with no frame before it: a pure
 * first frame for a view starting on the server's scene, before its drawing loop reads
 * `useScene`'s `frameAt`; `null` while the scene cannot be drawn.
 */
export function serverSceneAtPush(model: SceneParts, place: SystemPlace): ViewScene | null {
  const time = model.clock.time;
  const observer = shipObserver(model, time);
  const frame = observer === null ? null : sceneAt(model, observer, time, null);
  return frame === null ? null : viewSceneFromServer(model, frame, place);
}

/** What a view drawing the server's scene reads of `useScene` at each frame. */
export interface ServerSceneSource {
  /** The scene as the latest render holds it. */
  readonly model: SceneModel;
  readonly place: SystemPlace;
  /** `useScene`'s `frameAt`: the scene as the ship sees it at a frame's `performance.now()`. */
  readonly frameAt: (nowMs: number) => SceneFrame | null;
}

/**
 * The view's scene at a drawing frame's `performance.now()`: `useScene`'s `frameAt(nowMs)` turned
 * into a {@link ViewScene}, or `null` while it cannot be drawn.
 *
 * @remarks
 * The frame comes from the store's latest push, the model from the latest render. Between a push
 * into another system and the render that follows it the two disagree (the frame's stars are not
 * the model's hosts), and no scene is given, so that the run holds its last rather than mixing two
 * systems.
 */
export function serverSceneAtFrame(source: ServerSceneSource, nowMs: number): ViewScene | null {
  const frame = source.frameAt(nowMs);
  const system = source.model.system;
  if (frame === null || system === null) {
    return null;
  }
  const hosts = new Set<string>(system.model.hosts.map((host) => host.id));
  if (!frame.stars.every((star) => hosts.has(star.id))) {
    return null;
  }
  return viewSceneFromServer(source.model, frame, source.place);
}

/**
 * Reports each of the scene's bodies whose stated p_V q_V ÷ A_Bond departs from its law's by more
 * than 5%, once a body and finding (`reportBondRatioFinding`; R07 Design note 5).
 *
 * @remarks
 * A side effect, `console.warn`: the drawing loop calls it, never a render.
 */
export function reportBondRatioFindings(scene: ViewScene): void {
  for (const body of scene.bodies) {
    const finding = body.appearance?.bondRatioFinding ?? null;
    if (finding !== null) {
      reportBondRatioFinding(body.designation, finding);
    }
  }
}

/** The view's kind of a body of plan 14's, or `null` for a population, which is not a point. */
function viewKind(body: SystemBody): ViewBodyKind | null {
  let kind: ViewBodyKind | null;
  switch (body.kind.kind) {
    case "planet":
      kind = "planet";
      break;
    case "dwarf_planet":
      kind = "dwarf_planet";
      break;
    case "moon":
      kind = "moon";
      break;
    case "unresolved":
      kind = "unresolved";
      break;
    case "ring":
    case "belt":
    case "cometary_halo":
    case "protoplanetary_disc":
    case "debris_disc":
      kind = null;
      break;
  }
  return kind;
}

/**
 * Whether a served body has no solid surface for a view's survey line to speak of (plan R10,
 * R10.T12): its bulk section's class an envelope's, a sub-Neptune, an ice giant or a gas giant
 * (plan 14's `PlanetClass`), which is the gas-envelope state, whose record's `surface` section is
 * `not_applicable` and whose field the server refuses (P14.T35.e); a body whose bulk is not sent is
 * taken to have one, as its survey's state then says. The body inspection surveys no such body.
 */
export function surfaceless(body: SystemBody): boolean {
  if (body.bulk.state !== "ok") {
    return false;
  }
  let none: boolean;
  switch (body.bulk.value.planetClass) {
    case "sub_neptune":
    case "ice_giant":
    case "gas_giant":
      none = true;
      break;
    case "rocky":
    case "icy":
      none = false;
      break;
  }
  return none;
}

/** A body's own symbol from the ship-wide set: a giant's larger triangle, a dwarf's smaller one. */
function symbolOf(body: SystemBody, kind: ViewBodyKind): BodyMarkSymbol {
  return bodySymbol(body) ?? bodyKindSymbol(kind);
}

/** A body's parent as the view names it: its body, its star, or `null` for a pair or barycentre. */
function parentOf(
  body: SystemBody,
  system: SystemIdHex,
  records: ReadonlyMap<BodyIdHex, SystemBody>,
): BodyIdHex | null {
  let parent = body.parent;
  // A belt's member orbits what its belt orbits, as the `SYSTEM` display places it; the walk is
  // bounded by the bodies, since `toSystemBodiesModel` accepted a chain that ends at a host.
  for (let steps = 0; steps <= records.size; steps += 1) {
    if (parent === null) {
      return null;
    }
    switch (parent.kind) {
      case "body": {
        const record = records.get(parent.id);
        if (record === undefined || viewKind(record) !== null) {
          return parent.id;
        }
        parent = record.parent;
        break;
      }
      case "star":
        return formatBodyId({ system, bodyIndex: parent.bodyIndex });
      case "pair":
      case "barycentre":
        return null;
    }
  }
  return null;
}

/**
 * A body's rotation from body-fixed to body axes at `time` from its rotation section, through
 * `rotation3FromRows` (decision-p14-phase-j), or `null` where the section is not `ok`: where the
 * rotation is not modelled or not resolved, which `ViewBody.rotationNotResolved` tells apart.
 * Exported for the served worlds that turn a body at times of their own (plan R10, R10.T15.b;
 * `servedBody.ts`).
 *
 * @remarks
 * The rows are the transpose of the simulation's `FrameRotation` rows (meridian, east, pole): the
 * body-fixed axes are R's columns, as R02's `BodyFixedRotation` holds them. `toSystemBodiesModel`
 * accepted only axes whose turn by any W passes the check.
 */
export function bodyRotationAt(
  section: Section<SystemBodyRotation>,
  time: UniverseTime,
): Rotation3 | null {
  if (section.state !== "ok") {
    return null;
  }
  const { meridian: x, east: y, pole: z } = bodyFixedAxesAt(section.value, time);
  return rotation3FromRows([vec3(x.x, y.x, z.x), vec3(x.y, y.y, z.y), vec3(x.z, y.z, z.z)]);
}

/**
 * A star's or a placed body's retarded centre, the local body's included: where it was when the
 * light seen left it.
 */
function seenRetarded(
  seen: Pick<SceneStarFrame, "emittedM" | "emittedVelocityMPerS" | "lightTime">,
): RetardedCentre {
  return {
    centreM: seen.emittedM,
    velocityMPerS: seen.emittedVelocityMPerS,
    lightTimeS: spanSeconds(seen.lightTime),
  };
}

/** A scene position as the view's {@link ViewPosition}, carried `seconds` ahead at `velocity`. */
function coasted(position: ScenePosition, velocity: Vec3, seconds: number): ViewPosition {
  const delta = scale(velocity, seconds);
  let result: ViewPosition;
  switch (position.kind) {
    case "galactic":
      // A craft in the galactic frame is not in the scene's system; it is not drawn (below).
      result = { kind: "galactic", position: position.position };
      break;
    case "system":
      result = { kind: "system", system: position.system, m: add(position.offsetM, delta) };
      break;
    case "body":
      result = { kind: "body", body: position.body, m: add(position.offsetM, delta) };
      break;
  }
  return result;
}

/** Scene seconds from `from` to `to`. */
function secondsFrom(from: UniverseTime, to: UniverseTime): number {
  return to.seconds - from.seconds + (to.nanos - from.nanos) / 1e9;
}

/** A pose of a craft's planned path as the view draws it, with the craft's attitude and its time. */
function pathPose(pose: SceneKinematics, craft: SceneCraft): PathPose {
  return {
    position: coasted(pose.position, pose.velocityMPerS, 0),
    attitude: craft.attitude,
    time: pose.time,
  };
}

/**
 * A contact craft at the frame's time, coasted from its pushed pose at its velocity (the same
 * straight line R03's `predictedPath` draws for a craft without a plan); its hull is `TEST_HULL`
 * while no outline is known (Design note 15). Only a planned path is drawn as its predicted path:
 * the straight line is not a flight computer's prediction.
 */
function viewCraft(craft: SceneCraft, time: UniverseTime): ViewCraft {
  const elapsedS = secondsFrom(craft.state.time, time);
  return {
    id: craft.craft,
    designation: craft.craft,
    hull: TEST_HULL,
    pose: {
      position: coasted(craft.state.position, craft.state.velocityMPerS, elapsedS),
      attitude: craft.attitude,
    },
    predictedPath:
      craft.plannedPath === null ? null : craft.plannedPath.map((pose) => pathPose(pose, craft)),
    velocityMPerS: craft.state.velocityMPerS,
  };
}

/** Whether a craft's position can be placed in the scene's system. */
function inScene(
  position: ViewPosition,
  system: SystemIdHex,
  bodies: ReadonlySet<string>,
): boolean {
  let placed: boolean;
  switch (position.kind) {
    case "galactic":
      placed = false;
      break;
    case "system":
      placed = position.system === system;
      break;
    case "body":
    case "body_fixed":
      placed = bodies.has(position.body);
      break;
  }
  return placed;
}

/**
 * The own ship's attitude while it is R03's stand-in, which has none: its nose along its velocity
 * in the system frame, its dorsal side towards galactic north, or the galactic axes at rest. A
 * choice of this task, until the flight model gives the ship an attitude.
 */
function standInAttitude(velocityMPerS: Vec3): CraftPose["attitude"] {
  return norm(velocityMPerS) > 0 ? lookAlong(velocityMPerS, GALACTIC_NORTH) : IDENTITY_QUATERNION;
}

/**
 * The view's scene from the server's scene at one frame (R02.T17), or `null` while it cannot be
 * drawn ({@link serverSceneGap}).
 *
 * @remarks
 * Bodies come from the frame, each from its record at its own grant: a radius only from a `bulk`
 * section (a body without one is drawn as its symbol at any range), a Hill radius only where
 * `sceneAt` gives one, so that a body below `mass_and_orbit` or placed by `seen` is never the
 * camera's frame. The ship's local body is drawn at its `geometricM`, every other body and star at
 * its `apparentM`; each is lit from its retarded centre (`ViewBody.retarded`), its `emittedM` with
 * its velocity then and its light time, the local body's included, and a contact from none. The
 * camera's frame selection measures to these drawn centres (Design note 6, as amended), while `sceneAt` chooses the local body on geometric positions. A body's rotation
 * is its rotation section's law at the time it is drawn at (R07.T2.b), the frame's for the local
 * body and its light's emission for every other, and `null` without the section, when its pole
 * stands as its orbit's normal (Design note 14), with `rotationNotResolved` where the granted
 * detail level withholds the section; its figure and photometry are its sections'
 * (`heldAppearanceOf`, made once a record), and its radius its figure's equatorial one. Rings are drawn
 * about their planet, each in the plane its normal gives, its planet's local Laplace plane (plan
 * 14, P14.T56.a and T56.b), or in the planet's orbital plane where an older server sends no normal;
 * orbits are every placed planet's and moon's about the body or star it orbits, or about the barycentre for the root, and one about a pair below the root is not drawn.
 * The ship stand-in is the own ship, at the observer's present position, held in the frame of
 * `sceneAt`'s local body, the sim's body-frame rule over geometric present positions with its
 * hysteresis (R02 Design notes 6 and 22, R03 Design note 7; decision-r10-ship-frame), and its
 * velocity against that body's present velocity, so that a stand-in at rest in its body's frame
 * reads exactly zero; in the system frame where the frame has no local body, or the scene draws
 * none for it. Its attitude stays the barycentric velocity's ({@link standInAttitude}), so that its
 * nose does not swing as its frame changes.
 */
export function viewSceneFromServer(
  model: SceneParts,
  frame: SceneFrame,
  place: SystemPlace,
): ViewScene | null {
  const system = model.system;
  if (system === null || system.tidalRadiusM === null) {
    return null;
  }
  const systemId = system.model.system;
  const records = new Map(system.bodies.bodies.map((body) => [body.id, body]));
  const placements = systemPlacements(system);

  const bodies: ViewBody[] = [];
  for (const host of system.model.hosts) {
    const seen = frame.stars.find((star) => star.id === host.id);
    if (seen === undefined) {
      continue;
    }
    bodies.push({
      id: host.id,
      parent: null,
      kind: "star",
      designation: bodyDesignation(place.designation, host.bodyIndex),
      radiusM: host.radiusRsun * SOLAR_RADIUS_M,
      hillRadiusM: null,
      centreM: seen.apparentM,
      retarded: seenRetarded(seen),
      rotation: null,
      appearance: null,
      orbitNormal: null,
      symbol: bodyKindSymbol("star"),
    });
  }
  for (const seen of frame.bodies) {
    const record = records.get(seen.id);
    const kind = record === undefined ? null : viewKind(record);
    if (record === undefined || kind === null) {
      continue;
    }
    let centreM: Vec3;
    let retarded: RetardedCentre | null;
    // The time it is drawn at, which its rotation is taken at: the present for the local body, the
    // light's emission for every other body, drawn where it is seen. The local body's surface the
    // camera sees left it a light time before, which turns it by about v_eq ÷ c as seen, whatever
    // the distance: 1.6 µrad for an Earth, 42 µrad for a Jupiter, under a pixel but in a field
    // narrower than about 4.6° across 1,920 px on a fast giant.
    let drawnAt: UniverseTime;
    // The present velocity of the body drawn at the present, the local body alone, which the
    // terrain session's contacts chain a craft's frame through (R10.T14.c;
    // decision-r10-t14c-leans §5): the velocity the own ship's is held against below.
    let presentVelocityMPerS: Vec3 | null = null;
    switch (seen.kind) {
      case "placed":
        // The local body is drawn at the present, but lit, like every body, at its retarded time:
        // its eclipse contacts are the light the camera sees (the brainstorm's "the local body's
        // included"; R07.T10.a, ruled by the orchestrator).
        centreM = seen.id === frame.localBody ? seen.geometricM : seen.apparentM;
        retarded = seenRetarded(seen);
        drawnAt = seen.id === frame.localBody ? frame.time : seen.emitted;
        presentVelocityMPerS = seen.id === frame.localBody ? frame.localBodyVelocityMPerS : null;
        break;
      case "contact":
        centreM = seen.apparentM;
        retarded = null;
        drawnAt = seen.emitted;
        break;
    }
    const appearance = heldAppearanceOf(record);
    bodies.push({
      id: seen.id,
      parent: parentOf(record, systemId, records),
      kind,
      designation: bodyDesignation(place.designation, record.bodyIndex),
      radiusM: appearance.figure?.equatorialRadiusM ?? 0,
      hillRadiusM: seen.kind === "placed" ? seen.hillRadiusM : null,
      centreM,
      retarded,
      ...(presentVelocityMPerS === null ? {} : { presentVelocityMPerS }),
      rotation: bodyRotationAt(record.rotation, drawnAt),
      // A rotation the granted detail level withholds, which the view states as such rather than
      // as one not modelled (rotation-not-resolved).
      ...(record.rotation.state === "not_resolved" ? { rotationNotResolved: true as const } : {}),
      appearance,
      orbitNormal: record.orbit.state === "ok" ? orbitNormal(record.orbit.value.orbit) : null,
      symbol: symbolOf(record, kind),
      // A giant's or a sub-Neptune's FRAME states no survey line (R10.T12).
      ...(surfaceless(record) ? { surfaceless: true as const } : {}),
    });
  }
  const drawn = new Set<string>(bodies.map((body) => body.id));
  const byId = new Map(bodies.map((body) => [body.id, body]));

  const rings: ViewRing[] = [];
  const recordOf = new Map(system.bodies.bodies.map((record) => [record.id, record]));
  for (const record of system.bodies.bodies) {
    if (
      record.population.state !== "ok" ||
      record.population.value.kind !== "ring" ||
      record.state.kind !== "present" ||
      record.parent?.kind !== "body"
    ) {
      continue;
    }
    const planet = byId.get(record.parent.id);
    if (planet === undefined) {
      continue;
    }
    const ring = record.population.value;
    const mass = recordOf.get(planet.id)?.massMearth;
    rings.push({
      body: planet.id,
      ringKind: ring.ringKind,
      material: ring.material,
      innerRadiusM: ring.innerEdgeM,
      outerRadiusM: ring.outerEdgeM,
      opticalDepth: ring.opticalDepth,
      gapRadiiM: ring.gaps.map((gap) => gap.radiusM),
      normal: ring.normal ?? planet.orbitNormal ?? GALACTIC_NORTH,
      // GM⊕ times its mass in Earth masses (`bodiesWire.ts`' EARTH_MASS_KG is GM⊕ ÷ G).
      ...(mass?.state === "ok" ? { gravitationalParameterM3S2: mass.value * EARTH_GM_M3S2 } : {}),
    });
  }

  const orbits: ViewOrbit[] = [];
  for (const body of bodies) {
    const placement = placements.placements.get(body.id);
    if (body.kind === "star" || placement?.kind !== "orbit") {
      continue;
    }
    const focus = placements.placements.get(placement.parentId);
    if (drawn.has(placement.parentId)) {
      orbits.push({ body: body.id, parent: placement.parentId, orbit: placement.orbit });
    } else if (focus?.kind === "origin") {
      orbits.push({ body: body.id, parent: null, orbit: placement.orbit });
    }
  }

  // The own ship in its local body's frame (decision-r10-ship-frame §2): the body is drawn at its
  // geometric centre, so the ship resolves to the observer's position.
  const local = frame.localBody === null ? undefined : byId.get(frame.localBody);
  const localVelocity = frame.localBodyVelocityMPerS;
  const held = local !== undefined && localVelocity !== null;
  const ownShip: ViewCraft = {
    id: SERVER_OWN_SHIP,
    designation: SERVER_OWN_SHIP_DESIGNATION,
    hull: TEST_HULL,
    pose: {
      position: held
        ? { kind: "body", body: local.id, m: sub(frame.observer.positionM, local.centreM) }
        : { kind: "system", system: systemId, m: frame.observer.positionM },
      attitude: standInAttitude(frame.observer.velocityMPerS),
    },
    predictedPath: null,
    velocityMPerS: held
      ? sub(frame.observer.velocityMPerS, localVelocity)
      : frame.observer.velocityMPerS,
  };
  const craft = [
    ownShip,
    ...model.craft
      .filter((each) => each.craft !== SERVER_OWN_SHIP)
      .map((each) => viewCraft(each, frame.time))
      .filter((each) => inScene(each.pose.position, systemId, drawn)),
  ];

  const running = model.clock.state === "running";
  return {
    provenance: { kind: "server" },
    time: frame.time,
    timeRate: running ? model.clock.rate : 0,
    system: systemId,
    barycentre: barycentreAt(place, frame.time),
    tidalRadiusM: system.tidalRadiusM,
    bodies,
    rings,
    orbits,
    craft,
    stars: [],
    ownShip: SERVER_OWN_SHIP,
    defaultPose: {
      frame: { kind: "system", system: systemId },
      positionM: frame.observer.positionM,
      orientation: IDENTITY_QUATERNION,
    },
  };
}

/**
 * A position in its body's non-rotating frame where it is held in the body's fixed one: turned by
 * the body's rotation as the scene holds it (none, where the rotation is not modelled or not
 * resolved).
 */
function inBodyFrame(position: ViewPosition, origins: FrameOrigins): ViewPosition {
  if (position.kind !== "body_fixed") {
    return position;
  }
  const rotation = origins.bodyFixedRotation(position.body) ?? IDENTITY_ROTATION;
  return { kind: "body", body: position.body, m: rotateToBody(rotation, position.m) };
}

/** A view's position as the scene's camera report states it. */
function scenePositionOf(position: ViewPosition, origins: FrameOrigins): ScenePosition {
  const held = inBodyFrame(position, origins);
  let result: ScenePosition;
  switch (held.kind) {
    case "galactic":
      result = { kind: "galactic", position: held.position };
      break;
    case "system":
      result = { kind: "system", system: held.system, offsetM: held.m };
      break;
    case "body":
    case "body_fixed":
      result = { kind: "body", body: held.body, offsetM: held.m };
      break;
  }
  return result;
}

/**
 * A view's camera pose as R03's camera report states it (`SceneView.reportCamera`): in the system
 * or body frame the camera is held in, a camera held about a craft in the frame of the craft's own
 * position, at the scene's time.
 *
 * @remarks
 * The view does not track its camera's velocity, so the report states it at rest in its frame. A
 * body frame's origin is the body as the view draws it, which for a body other than the ship's
 * local one is its apparent position, a light time's travel from where the server puts it; the
 * difference is far below the scene's reach, which is all the server checks.
 */
export function cameraKinematics(pose: CameraPose, scene: ViewScene): SceneKinematics {
  const origins = sceneOrigins(scene);
  // The camera's offset is along the galactic axes, so a craft held in a body's fixed frame is
  // first put in the body's non-rotating one.
  const origin = inBodyFrame(frameOrigin(pose.frame, origins), origins);
  const position: ViewPosition =
    origin.kind === "galactic"
      ? { kind: "galactic", position: galacticTranslated(origin.position, pose.positionM) }
      : { ...origin, m: add(origin.m, pose.positionM) };
  return {
    position: scenePositionOf(position, origins),
    velocityMPerS: vec3(0, 0, 0),
    time: scene.time,
  };
}
