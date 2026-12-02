import type {
  BodyIdHex,
  DetailLevelDto,
  DetailSeedHex,
  GalacticPosition,
  HostDiscDto,
  SystemIdHex,
  UniverseIdHex,
  UniverseTime,
} from "@hyperion/protocol";

import type { Vec3 } from "../../geometry/vec3";
import type { RingShape } from "../rings/ringProfile";
import type { KeplerOrbit } from "../../lib/orbit";
import type { SystemPlace } from "../../lib/scene/model";
import type { WireAppearance } from "../appearance/fromWire";
import type { KeptBodyAtmosphere } from "../atmosphere/AtmosphereCache";
import {
  BODY_MIN_SIZE_CLASS,
  CONTACT_SIZE_CLASS,
  MOON_SIZE_CLASS,
  PLANET_SIZE_CLASSES,
} from "../../lib/system/bodySymbols";
import type { SizeClass, SymbolShape } from "../../spatial/marks";
import type { CameraPose, CraftId, Quaternion } from "../camera/pose";
import type { CameraScene, CameraTarget } from "../camera/state";
import type { ViewPosition } from "../coords/position";
import type { CameraOrigins } from "../coords/relative";
import type { Rotation3 } from "../coords/rotation";
import type { HullOutline } from "./hull";

/**
 * What a body is, as the wireframe marks it below 3 px and the list names it: a planet, a dwarf
 * planet, a moon or a star, or an unresolved contact, whose kind the server withholds (R02.T17).
 */
export type ViewBodyKind = "star" | "planet" | "dwarf_planet" | "moon" | "unresolved";

/**
 * Where a body was when the light the camera sees left it: its retarded geometric centre in the
 * system frame, without aberration, which lighting takes where drawing takes the apparent place
 * (plan R07, T10.a; decision-r07-t8a, follow-up (a)).
 *
 * @remarks
 * The ship's local body is drawn at the present but lit at this retarded time too, as every
 * time-varying state is drawn (the brainstorm's "the local body's included"; ruled for T10.a).
 */
export interface RetardedCentre {
  /**
   * Where the body was when the light the camera sees left it, m from the barycentre, galactic
   * axes.
   */
  readonly centreM: Vec3;
  /** Its velocity relative to the barycentre then, m/s along the galactic axes. */
  readonly velocityMPerS: Vec3;
  /**
   * Light time from the body to the camera, s: the time it is lit at is the scene's less it. It is
   * 0 in a kept scene.
   */
  readonly lightTimeS: number;
}

/** A body at rest in a kept scene, where it is drawn: no light time and no motion (R07.T10.a). */
export function staticRetarded(centreM: Vec3): RetardedCentre {
  return { centreM, velocityMPerS: { x: 0, y: 0, z: 0 }, lightTimeS: 0 };
}

/**
 * A body of the view's scene at the scene's time.
 *
 * @remarks
 * Only planets and moons with a Hill radius are camera-frame candidates (Design note 6); a star, or
 * a body whose Hill radius is not known (`null`, below `mass_and_orbit` or placed by `seen`), is
 * not.
 */
export interface ViewBody {
  /** The body. */
  readonly id: BodyIdHex;
  /** The body it orbits, or `null`. */
  readonly parent: BodyIdHex | null;
  /** What it is. */
  readonly kind: ViewBodyKind;
  /** Its designation as the view labels it. */
  readonly designation: string;
  /**
   * Its equatorial radius, m: a server body's figure's a where plan 14 sends a figure, its mean
   * radius where it sends only the bulk (a sphere), and 0 where no radius is granted.
   */
  readonly radiusM: number;
  /** Its Hill radius at pericentre, m, or `null` where it is not known. */
  readonly hillRadiusM: number | null;
  /** Its centre as drawn, m from the system's barycentre along the galactic axes. */
  readonly centreM: Vec3;
  /**
   * Its retarded centre, which lighting takes (R07.T10.a): a kept scene's is its drawn centre with
   * no light time, at rest ({@link staticRetarded}) or with its velocity where the scene moves it
   * (R07.T10.c's eclipse scene); `null` only for a contact, which never lights, occludes or is
   * eclipsed.
   */
  readonly retarded: RetardedCentre | null;
  /**
   * Its present velocity in the system frame, m/s from the barycentre along the galactic axes, for
   * a body drawn at the present: the ship's local body in a served scene alone
   * (`SceneFrame.localBodyVelocityMPerS`, which the own ship's velocity in its frame is held
   * against), absent for every other body, whose velocity is its retarded one (plan R10, R10.T14.c;
   * decision-r10-t14c-leans §5). The terrain session's contacts chain a craft's frame through it.
   */
  readonly presentVelocityMPerS?: Vec3;
  /**
   * Its rotation from body-fixed to body axes at the time it is drawn at, or `null` where rotation
   * is not modelled or not resolved (see {@link ViewBody.rotationNotResolved}): a server body's
   * from its rotation section (plan R07, T2.b), at the frame's time for the ship's local body,
   * drawn at the present, and at its light's emission for every other, drawn where it is seen.
   */
  readonly rotation: Rotation3 | null;
  /**
   * Whether the body's rotation is not resolved (rotation-not-resolved; the guide's "Data states"):
   * `true` exactly where a served body's rotation section is `not_resolved`, the detail level
   * granted to the console withholding it, when {@link ViewBody.rotation} is `null`; absent where
   * the rotation is given or not modelled (a `not_modelled` section, an older server's absent
   * section, a star, and every kept scene's body), so that a reader never infers the state.
   */
  readonly rotationNotResolved?: true;
  /**
   * How it is shaded where the photorealistic style lights it (plan R07, T2.b): a server body's
   * figure, photometry and labels from plan 14's sections (`heldAppearanceOf`), or `null`, as for
   * a star and a kept scene's body, when a lit body is a sphere of {@link ViewBody.radiusM} with the
   * provisional photometry, labelled (Design note 5).
   */
  readonly appearance: WireAppearance | null;
  /**
   * The unit normal of its orbit, along the galactic axes, which stands for its pole while its
   * rotation is not modelled or not resolved (Design note 14); `null` where it has no orbit drawn
   * from elements, when the frame's +z stands in.
   */
  readonly orbitNormal: Vec3 | null;
  /** Its mark from the ship-wide symbol set, drawn below 3 px (`lib/system/bodySymbols.ts`). */
  readonly symbol: BodyMarkSymbol;
  /**
   * A kept scene's body's own detail seed (`BodyHooksDto.detail_seed`'s form), the seed of its
   * terrain synthesis and class map, which the terrain session takes in place of asking
   * `body_detail` (plan R10, R10.T16.a; `TERRAIN TEST`'s body carries one, R10.T16.d). Absent for a
   * server body, whose seed the session asks of its record, and for a kept body with no terrain.
   */
  readonly detailSeed?: DetailSeedHex;
  /**
   * Whether the body has no surface for a view's survey line to speak of (plan R10, R10.T12;
   * decision-r10-t12-commit3 §5): `true` for a kept scene's giant and for a served body in the
   * gas-envelope state (a sub-Neptune, an ice giant or a gas giant by its bulk section's class), so
   * that a view whose `FRAME` is its states no terrain lines; absent for every other body.
   */
  readonly surfaceless?: true;
  /**
   * A kept scene's setting of the body's atmosphere (plan R08, R08.T10.b; `AtmosphereCache`'s
   * `KeptBodyAtmosphere`): airless, a medium the scene built, or one it is still building. Absent on
   * a kept scene's body, none is set, which the view states as `ATMOSPHERE: NOT YET MODELLED`, as
   * R07's `TEST GIANT` carries it (decision-r08-giant-label). A server body never carries one: its
   * record is asked of the server.
   */
  readonly atmosphere?: KeptBodyAtmosphere;
}

/** Whether a scene body is lit in the photorealistic style: a planet, dwarf planet or moon. */
export function isLitKind(kind: ViewBodyKind): boolean {
  let lit: boolean;
  switch (kind) {
    case "planet":
    case "dwarf_planet":
    case "moon":
      lit = true;
      break;
    case "star":
    case "unresolved":
      lit = false;
      break;
  }
  return lit;
}

/** A body's mark in the ship-wide symbol set: its shape and its size class. */
export interface BodyMarkSymbol {
  /** The shape, which encodes the kind. */
  readonly shape: SymbolShape;
  /** The size class. */
  readonly sizeClass: SizeClass;
}

/**
 * The ship-wide symbol of each kind with no more known of the body (`lib/system/bodySymbols.ts`): a
 * planet the inverted triangle at a smaller planet's size, a dwarf planet the same, its own class
 * raised to the floor, a moon the pentagon, a star the circle at size class 2, an unresolved
 * contact the hexagon. A server scene gives each body its own (R02.T17: a giant's larger triangle,
 * a host's own symbol).
 */
export function bodyKindSymbol(kind: ViewBodyKind): BodyMarkSymbol {
  let symbol: BodyMarkSymbol;
  switch (kind) {
    case "planet":
      symbol = { shape: "triangle-down", sizeClass: PLANET_SIZE_CLASSES.planet };
      break;
    case "dwarf_planet":
      // A dwarf planet's class, 0, is raised to the floor every body symbol is drawn at.
      symbol = { shape: "triangle-down", sizeClass: BODY_MIN_SIZE_CLASS };
      break;
    case "moon":
      symbol = { shape: "pentagon", sizeClass: MOON_SIZE_CLASS };
      break;
    case "star":
      symbol = { shape: "circle", sizeClass: 2 };
      break;
    case "unresolved":
      symbol = { shape: "hexagon", sizeClass: CONTACT_SIZE_CLASS };
      break;
  }
  return symbol;
}

/**
 * A body's ring: an annulus in its own plane, the one its normal gives: its planet's local
 * Laplace plane, the equatorial plane well inside the planet's Laplace radius (plan 14,
 * P14.T56.a), or the planet's orbital plane from a server that sends no ring normal. Its kind,
 * material, optical depth and gaps (plan 14's `RingDto`) are what its photometry and shadows read
 * (plan R11, R11.T9; `rings/ringProfile.ts`' {@link RingShape}).
 */
export interface ViewRing extends RingShape {
  /** The ringed body. */
  readonly body: BodyIdHex;
  /** The ring plane's unit normal, along the galactic axes. */
  readonly normal: Vec3;
  /**
   * The ringed body's GM, m³ s⁻², from its mass (plan R11, R11.T9.d), by which a ring's particles
   * close to turn and shear at the Keplerian rate; absent where its mass is not known, when they do
   * neither.
   */
  readonly gravitationalParameterM3S2?: number;
}

/** An orbit the view draws on request: a body's Kepler orbit about its parent. */
export interface ViewOrbit {
  /** The orbiting body. */
  readonly body: BodyIdHex;
  /** The body at the orbit's focus, or `null` for the barycentre. */
  readonly parent: BodyIdHex | null;
  /** The elements, propagated by `lib/orbit.ts`. */
  readonly orbit: KeplerOrbit;
}

/** A craft's pose at a moment: where it is and how it is turned. */
export interface CraftPose {
  /** Where the craft is. */
  readonly position: ViewPosition;
  /** The rotation from hull axes to the galactic axes. */
  readonly attitude: Quaternion;
}

/**
 * A pose of a craft's predicted path: a {@link CraftPose} and, where its plan says, the time it is
 * at (plan R11, R11.T4.d: the rocks' sweep turns it by its body's rotation then).
 */
export interface PathPose extends CraftPose {
  /** The time it is at; absent where the path does not say, as a kept scene's. */
  readonly time?: UniverseTime;
}

/** A craft of the scene with its hull and, where it has one, its predicted path. */
export interface ViewCraft {
  /** The craft. */
  readonly id: CraftId;
  /** Its designation as the view labels it. */
  readonly designation: string;
  /** Its hull outline: `TEST_HULL` where no outline is known. */
  readonly hull: HullOutline;
  /** Its pose now. */
  readonly pose: CraftPose;
  /** Its predicted path (R03's `predictedPath`), drawn dashed, or `null`. */
  readonly predictedPath: ReadonlyArray<PathPose> | null;
  /** Its velocity against its frame's reference, m/s along the galactic axes, or `null`. */
  readonly velocityMPerS: Vec3 | null;
}

/** A star of the sky as the view draws it: a sprite by its apparent magnitude. */
export interface ViewStar {
  /** The star's system. */
  readonly id: SystemIdHex;
  /** The unit direction from the scene's barycentre, along the galactic axes. */
  readonly direction: Vec3;
  /** Its distance, m. */
  readonly distanceM: number;
  /** Its absolute V magnitude. */
  readonly absoluteV: number;
  /** Its effective temperature, K, for its colour, or `null`. */
  readonly tEffK: number | null;
}

/**
 * Where a kept scene's bodies are a served universe's, as `VIEW`'s body inspection draws them (the
 * owner's request, 2026-11-01): the universe, the system's place and each body's granted detail
 * level. Its bodies are the server's records drawn by the server scene's own path, so they are
 * served bodies wherever the view reads one: their atmospheres and detail seeds are asked of the
 * server, and the view is lit by its sky's host discs, never by settings of the scene's own.
 */
export interface ServedSceneSource {
  readonly universe: UniverseIdHex;
  /** The system's designation of record and its barycentre, from which its sky is asked. */
  readonly place: SystemPlace;
  /** Each body's granted detail level, by which its record is asked. */
  readonly grants: ReadonlyMap<BodyIdHex, DetailLevelDto>;
  /**
   * The body from whose centre its positions are seen, at its light-time: the inspected body, which
   * the label block names (`POSITIONS AS SEEN FROM <designation>`).
   */
  readonly seenFrom: BodyIdHex;
  /** Whose sky the view asks ({@link ServedSky}); absent, the system's own. */
  readonly sky?: ServedSky;
}

/**
 * Whose sky a served scene is seen against: `system`, its own system's, whose stars the census leaves
 * out, as every galaxy system's is; or `shared`, the `PLANET VIEWER`'s one sky for every generated
 * planet (plan R15), asked with no system left out. A viewer system is no record of the galaxy, so
 * leaving it out leaves no star out, and every viewer system stands at one point: one sky then
 * serves every generated planet within the client's hold, its discs asked on their own.
 */
export type ServedSky = "system" | "shared";

/**
 * Where a scene came from: a kept test scene, with its name (`PRECISION TEST`,
 * `FRAME CHANGE TEST`), or the server's scene (R02.T17).
 */
export type SceneProvenance =
  { readonly kind: "kept"; readonly name: string } | { readonly kind: "server" };

/**
 * The engine-agnostic scene a view draws, at one time (plan R02, R02.T11.a).
 *
 * @remarks
 * Every position is `f64`; nothing here is camera-relative. A kept scene builds one per frame from
 * its script; R02.T17 builds one from R03's scene.
 */
export interface ViewScene {
  /** Where the scene came from, and a kept scene's name. */
  readonly provenance: SceneProvenance;
  /** The scene's time. */
  readonly time: UniverseTime;
  /** Simulation seconds per real second. */
  readonly timeRate: number;
  /** The scene's system. */
  readonly system: SystemIdHex;
  /**
   * The system's barycentre in the galactic frame, or `null` where the client does not know it:
   * a server scene's messages do not carry it (R02.T17), so it is known only for a system the
   * client has been told of. Without it nothing is expressed in the galactic frame.
   */
  readonly barycentre: GalacticPosition | null;
  /** The system's tidal radius, m, which bounds a free camera (Design note 7). */
  readonly tidalRadiusM: number;
  /** The bodies. */
  readonly bodies: ReadonlyArray<ViewBody>;
  /** The rings. */
  readonly rings: ReadonlyArray<ViewRing>;
  /** The orbits drawn. */
  readonly orbits: ReadonlyArray<ViewOrbit>;
  /** The craft, the own ship among them. */
  readonly craft: ReadonlyArray<ViewCraft>;
  /** The stars. */
  readonly stars: ReadonlyArray<ViewStar>;
  /** The own ship's craft, or `null` where there is none. */
  readonly ownShip: CraftId | null;
  /** The pose a camera with no own ship starts at. */
  readonly defaultPose: CameraPose;
  /**
   * A kept scene's host discs, standing in for the sky's (R07.T8.a, decision-r07-t8a); a server
   * scene leaves it unset and is lit by its held sky's `hosts`.
   */
  readonly hostDiscs?: ReadonlyArray<HostDiscDto>;
  /**
   * A kept scene's served bodies (`VIEW`'s body inspection; {@link ServedSceneSource}), which the
   * view reads as a server scene's; absent for every other kept scene and for the server's.
   */
  readonly served?: ServedSceneSource;
  /**
   * The body an `ORBIT` camera is offered about (plan R15, T4): the `PLANET VIEWER`'s planet;
   * absent for every other scene, which offers no `ORBIT`.
   */
  readonly orbitHome?: BodyIdHex;
}

/**
 * Whether a scene's bodies bring settings of the scene's own, its host discs, atmospheres and detail
 * seeds, as a kept test scene's do, where every other scene's are the server's: a server scene's,
 * and a kept scene of served bodies ({@link ViewScene.served}, `VIEW`'s body inspection).
 */
export function bringsOwnSettings(scene: ViewScene): boolean {
  return scene.provenance.kind === "kept" && scene.served === undefined;
}

/**
 * Where every frame's origin and every craft of a scene is: the scene's {@link CameraOrigins}.
 * @throws Error from a lookup, when asked for a body or craft the scene does not have, or for the
 *   barycentre of a scene that does not know it.
 */
export function sceneOrigins(scene: ViewScene): CameraOrigins {
  const bodies = new Map(scene.bodies.map((body) => [body.id, body]));
  const craft = new Map(scene.craft.map((c) => [c.id, c]));
  const bodyOf = (id: BodyIdHex): ViewBody => {
    const body = bodies.get(id);
    if (body === undefined) {
      throw new Error(`the scene has no body ${id}`);
    }
    return body;
  };
  return {
    systemBarycentre: (system) => {
      if (system !== scene.system) {
        throw new Error(`the scene holds system ${scene.system}, not ${system}`);
      }
      if (scene.barycentre === null) {
        throw new Error(`the position of system ${system} is not known`);
      }
      return scene.barycentre;
    },
    bodyCentreM: (id) => bodyOf(id).centreM,
    bodyFixedRotation: (id) => bodyOf(id).rotation,
    craftPosition: (id) => {
      const found = craft.get(id);
      if (found === undefined) {
        throw new Error(`the scene has no craft ${id}`);
      }
      return found.pose.position;
    },
  };
}

/**
 * The scene as the camera sees it (R02.T9's {@link CameraScene}): its frames, its targets (bodies,
 * then craft other than the own ship) and its own ship with its hull's eye point.
 *
 * @throws Error if the scene's own ship is not among its craft.
 */
export function cameraSceneOf(scene: ViewScene): CameraScene {
  const own = scene.craft.find((c) => c.id === scene.ownShip);
  if (scene.ownShip !== null && own === undefined) {
    throw new Error(`the scene's own ship ${scene.ownShip} is not among its craft`);
  }
  const targets: CameraTarget[] = [
    ...scene.bodies.map((body): CameraTarget => ({ kind: "body", body: body.id })),
    ...scene.craft
      .filter((c) => c.id !== scene.ownShip)
      .map((c): CameraTarget => ({ kind: "craft", craft: c.id })),
  ];
  return {
    system: scene.system,
    tidalRadiusM: scene.tidalRadiusM,
    origins: sceneOrigins(scene),
    frameBodies: scene.bodies.flatMap((body) =>
      body.kind !== "star" && body.hillRadiusM !== null
        ? [{ id: body.id, parent: body.parent, hillRadiusM: body.hillRadiusM }]
        : [],
    ),
    targets,
    ownShip:
      own === undefined
        ? null
        : {
            craft: own.id,
            attitude: own.pose.attitude,
            eyePointM: own.hull.eyePointM,
            lengthM: own.hull.lengthM,
          },
    defaultPose: scene.defaultPose,
    // Each with its reference spheroid where its figure is granted, else a sphere of its radius.
    orbitBodies: scene.bodies.flatMap((body) =>
      body.kind !== "star" && body.radiusM > 0
        ? [
            {
              id: body.id,
              equatorialRadiusM: body.radiusM,
              polarRadiusM: body.appearance?.figure?.polarRadiusM ?? body.radiusM,
              pole: body.appearance?.figure?.pole ?? null,
            },
          ]
        : [],
    ),
    // Only the PLANET VIEWER's scene offers ORBIT, about its planet (plan R15, T4).
    orbitHome: scene.orbitHome ?? null,
  };
}
