import type { BodyIdHex } from "@hyperion/protocol";
import { describe, expect, it, vi } from "vitest";

import { add, cross, dot, norm, normalise, scale, sub, type Vec3, vec3 } from "../../geometry/vec3";
import {
  aHostDisc,
  aLitBody,
  photometryFor,
  planetPhotometry,
  SUN_RADIUS_M,
} from "../../test/litFixtures";
import { PROVISIONAL_PHOTOMETRY } from "../appearance/fromWire";
import { limbShareAt, phaseFactorFromTable, phaseFactorTableOf } from "../appearance/law";
import { brdf } from "../appearance/brdf";
import { lawFor } from "../appearance/phase";
import { IDENTITY_QUATERNION } from "../camera/quaternion";
import {
  NEAR_PLANE_M,
  perspectiveReversedInfinite,
  pixelSolidAngle,
  type ProjectionCamera,
  type Viewport,
  viewRotation4,
} from "../camera/projection";
import { DISC_ANNULI_HIGH } from "../lighting/annuli";
import {
  litNeighbours,
  PLANETSHINE_SOURCES_HIGH,
  PLANETSHINE_SOURCES_LOW,
  planetshineSources,
} from "../lighting/planetshine";
import { starIlluminance } from "../lighting/illuminance";
import { sphereIrradianceFactor } from "../lighting/sphereIrradiance";
import { oblateAlbedoScale } from "./oblate";
import type { Rgb } from "../photometry/toneCurve";
import { AU_M } from "../scenes/kept";
import { METER_CLASS } from "../post/meter";
import {
  compositeDiscPixels,
  discRadianceAlong,
  DISC_ROWS,
  type DiscRecord,
  drawnThroughCells,
  isLeanRecord,
  LEAN_CUTS,
  leanCutsOf,
  packDiscRecords,
  rasteriseDisc,
  viewRay,
} from "./discShading";
import { hostAnnuli, type PlacedLight } from "../lighting/hostLights";
import {
  BODY_DISC_CELLS_KERNEL,
  BODY_DISC_CELLS_LEAN_KERNEL,
  BODY_DISC_EMISSIVE_LEAN_MATERIALS,
  BODY_DISC_LEAN_MATERIALS,
  type BodyFrameOptions,
  type BodyFramePlan,
  bodyLightSources,
  type DiscCellFrame,
  insideFigure,
  leanCellKernel,
  leanFormSpecs,
  leanSource,
  LitBodyRenderer,
  type LitBodyInput,
  planLitBodies,
  pointFlux,
  SMOOTH_MESH_CLUSTER_MATERIAL,
  SMOOTH_MESH_LEAN_CLUSTER_MATERIAL,
  SMOOTH_MESH_LEAN_MATERIAL,
  SMOOTH_MESH_MATERIAL,
  BODY_DISC_MATERIALS,
  BODY_DISC_EMISSIVE_MATERIALS,
} from "./draw";
import { bindingStages } from "../../test/wgslStages";
import { datumNormalMap, UNREAD_TEXTURES, unreadNormalMap } from "../../test/normalMapFixtures";
import type { DiscSurface } from "../appearance/bodyAppearance";
import { IDENTITY_ROTATION, rotation3FromRows } from "../coords/rotation";
import { countingRenderEngine } from "../../test/countingRenderEngine";
import { microtasks } from "../../test/opticsFakes";
import { untilNextTask } from "../../lib/nextTask";
import { TEXTURE_USAGE } from "../engine/gpuFlags";
import { SETTINGS } from "../quality/qualitySetting";
import { WIREFRAME_MATERIALS } from "../wireframe/submit";
import type { DrawItem, TextureHandle } from "../engine/types";
import bodyDiscWgsl from "../shaders/bodyDisc.wgsl?raw";
import terrainPatchWgsl from "../terrain/shaders/terrainPatch.wgsl?raw";
import { classMapSurface, type ClassMapTexels, packClassMap } from "./discSurface";
import { airPointWork, stepAirPoints } from "./airPoint";
import {
  AIR_SWITCH_CASES,
  AIR_SWITCH_FIXTURES,
  type AirSwitchBody,
  airSwitchBodyOf,
  airSwitchFixtureOf,
} from "../../test/airSwitchCases";
import {
  surfaceLightingDrawTextures,
  type SurfaceLightingTables,
} from "../atmosphere/surfaceLighting";
import { type LitRegime, sphereFootprint } from "./regime";
import { limbDistanceM } from "../terrain/handover";
import { DISC_LIMB_DEPTHS, rotationColumns } from "./smoothMesh";
import type { DiscGround } from "../atmosphere/AtmosphereCache";
import type { SpheroidFigure } from "../atmosphere/oblate";
import type { DiscAir } from "../atmosphere/discReflectance";
import { DISC_LAYER_VALUES } from "../atmosphere/discTable";
import { type SurfaceTemperatureField, surfaceTemperatureFieldOf } from "../atmosphere/thermal";
import {
  lavaWorldSurface,
  magmaOceanSurface,
  warmAirlessSurface,
} from "../../test/thermalSurfaces";
import {
  bakedDiscTable,
  discAirOf,
  greyColumn,
  HOT_GIANT,
  HOT_GIANT_DAYSIDE_K,
  HOT_GIANT_RADIUS_M,
} from "../../test/glowingAirs";
import { aViewRing } from "../../test/ringFixtures";
import { ringProfile } from "../rings/ringProfile";
import { ringShadowRecordOf } from "../rings/ringShadows";

const VIEWPORT: Viewport = { widthPx: 1920, heightPx: 1080 };
const CAMERA: ProjectionCamera = { orientation: IDENTITY_QUATERNION, fovXRad: Math.PI / 3 };
const EXPOSURE = 1e-3;
const RAD = Math.PI / 180;

/** The centre pixel's scale, px per radian. */
const PX_PER_RAD = VIEWPORT.widthPx / (2 * Math.tan(CAMERA.fovXRad / 2));

/** A body straight ahead at `distanceM`, lit by a Sun 1 au away at phase `phaseDeg`. */
function scene(
  distanceM: number,
  phaseDeg: number,
  body: Partial<LitBodyInput> = {},
): { readonly body: LitBodyInput; readonly hosts: PlacedLight[] } {
  const centreM = vec3(0, 0, -distanceM);
  const towardsStar = vec3(Math.sin(phaseDeg * RAD), 0, Math.cos(phaseDeg * RAD));
  const lit = aLitBody();
  return {
    body: {
      id: lit.body,
      centreM,
      figure: lit.figure,
      photometry: lit.photometry,
      lighting: undefined,
      ...body,
    },
    hosts: [{ disc: aHostDisc(), centreM: add(centreM, scale(towardsStar, AU_M)) }],
  };
}

/** A plan's point sprites, in its steps' order. */
function pointSprites(plan: BodyFramePlan): ReadonlyArray<unknown> {
  return plan.steps.flatMap((step) => (step.kind === "points" ? step.sprites : []));
}

const OPTIONS = {
  camera: CAMERA,
  viewport: VIEWPORT,
  presentedPx: VIEWPORT,
  exposureScale: EXPOSURE,
  annuli: 4,
  planetshine: PLANETSHINE_SOURCES_HIGH,
  setting: "high" as const,
};

/**
 * The disc's flux at the camera per channel, lx: Σ L Ω over its pixels, as drawn, with `others`
 * in the scene (as occluders).
 */
function discFlux(
  body: LitBodyInput,
  hosts: ReadonlyArray<PlacedLight>,
  others: ReadonlyArray<LitBodyInput> = [],
  options: BodyFrameOptions = OPTIONS,
  classMap: ClassMapTexels | null = null,
): [number, number, number] {
  const plan = planLitBodies([body, ...others], hosts, options, new Map([[body.id, "disc"]]));
  const record = plan.discs.find((each) => each.body === body.id);
  if (record === undefined) {
    throw new Error("the body was not drawn as a disc");
  }
  const flux: [number, number, number] = [0, 0, 0];
  const drawn = rasteriseDisc(record, CAMERA, VIEWPORT, classMap);
  for (const pixel of compositeDiscPixels(drawn)) {
    const ray = viewRay(pixel.xPx + 0.5, pixel.yPx + 0.5, CAMERA, VIEWPORT);
    const omega = pixelSolidAngle(ray, CAMERA, VIEWPORT);
    for (const c of [0, 1, 2] as const) {
      flux[c] += (pixel.rgb[c] * omega) / EXPOSURE;
    }
  }
  return flux;
}

/** Midpoint intervals of the near-field oracle in the polar angle and in azimuth. */
const ORACLE_THETA = 400;
const ORACLE_PHI = 800;

/**
 * The body's exact flux at the camera per channel, lx, from a finite distance: the disc's own law
 * (its horizon term, the Lommel–Seeliger floor, its oblate albedo scale at L(0) and its L(α) at
 * each element's phase) integrated over the visible, lit spheroid in `f64`, each element weighted
 * by μ dA ÷ r² (decision-r07-t8a, follow-up (b)). No eclipses: the bodies tested have no
 * occluders.
 *
 * Each element's vectors are written out in scalars, each component by the very operations of
 * `vec3`'s `add`, `sub`, `scale`, `dot`, `norm` and `normalise`, in their order, and cos φ and
 * sin φ are tabulated once: the same sum, bit for bit, as through those functions, without a
 * dozen objects for each of the 320,000 elements.
 */
function nearFieldFlux(
  body: LitBodyInput,
  hosts: ReadonlyArray<PlacedLight>,
): [number, number, number] {
  const { equatorialRadiusM: a, polarRadiusM: c } = body.figure;
  const pole = body.figure.pole === null ? vec3(0, 0, 1) : normalise(body.figure.pole);
  const seed = Math.abs(pole.x) < 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0);
  const ex = normalise(cross(seed, pole));
  const ey = cross(pole, ex);
  const { law } = body.photometry;
  const table = phaseFactorTableOf(law);
  const scaleA = oblateAlbedoScale(law.lommelSeeligerShare, c / a);
  const flux: [number, number, number] = [0, 0, 0];
  const dTheta = Math.PI / ORACLE_THETA;
  const dPhi = (2 * Math.PI) / ORACLE_PHI;
  const cosPhi = new Float64Array(ORACLE_PHI);
  const sinPhi = new Float64Array(ORACLE_PHI);
  for (let j = 0; j < ORACLE_PHI; j += 1) {
    const phi = (j + 0.5) * dPhi;
    cosPhi[j] = Math.cos(phi);
    sinPhi[j] = Math.sin(phi);
  }
  const centre = body.centreM;
  for (const host of hosts) {
    const e = starIlluminance(host.disc, norm(sub(host.centreM, body.centreM)));
    const star = host.centreM;
    for (let i = 0; i < ORACLE_THETA; i += 1) {
      const theta = (i + 0.5) * dTheta;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      for (let j = 0; j < ORACLE_PHI; j += 1) {
        const sx = sinT * (cosPhi[j] ?? 0);
        const sy = sinT * (sinPhi[j] ?? 0);
        // The point x = centre + local(a sx, a sy, c cos θ).
        const pu = a * sx;
        const pv = a * sy;
        const pw = c * cosT;
        const xx = centre.x + (pu * ex.x + pv * ey.x + pw * pole.x);
        const xy = centre.y + (pu * ex.y + pv * ey.y + pw * pole.y);
        const xz = centre.z + (pu * ex.z + pv * ey.z + pw * pole.z);
        // The normal, local(sx ÷ a, sy ÷ a, cos θ ÷ c) normalised.
        const nu = sx / a;
        const nv = sy / a;
        const nw = cosT / c;
        const mx = nu * ex.x + nv * ey.x + nw * pole.x;
        const my = nu * ex.y + nv * ey.y + nw * pole.y;
        const mz = nu * ex.z + nv * ey.z + nw * pole.z;
        const length = Math.hypot(mx, my, mz);
        if (!(length > 0) || !Number.isFinite(length)) {
          throw new RangeError(`cannot normalise a normal of length ${String(length)}`);
        }
        const inverseLength = 1 / length;
        const nx = mx * inverseLength;
        const ny = my * inverseLength;
        const nz = mz * inverseLength;
        const area =
          a * sinT * Math.sqrt(c * c * sinT * sinT + a * a * cosT * cosT) * dTheta * dPhi;
        const r = Math.hypot(xx, xy, xz);
        // The unit vector to the camera, x × (−1 ÷ r).
        const toR = -1 / r;
        const cx = xx * toR;
        const cy = xy * toR;
        const cz = xz * toR;
        const mu = nx * cx + ny * cy + nz * cz;
        if (mu <= 0) {
          continue;
        }
        // The unit vector to the star, (star − x) × (1 ÷ d).
        const sxM = star.x - xx;
        const syM = star.y - xy;
        const szM = star.z - xz;
        const d = Math.hypot(sxM, syM, szM);
        const toD = 1 / d;
        const tx = sxM * toD;
        const ty = syM * toD;
        const tz = szM * toD;
        const mu0 = nx * tx + ny * ty + nz * tz;
        const horizon = sphereIrradianceFactor(
          d / host.disc.radius_m,
          Math.acos(Math.min(1, Math.max(-1, mu0))),
        );
        if (horizon <= 0) {
          continue;
        }
        const alpha = Math.acos(Math.min(1, Math.max(-1, tx * cx + ty * cy + tz * cz)));
        const f = phaseFactorFromTable(table, alpha);
        // L(α) at the element's own phase, the law's (R10.T10.b; decision-r07-t8b).
        const share = limbShareAt(law, alpha);
        const floor = Math.asin(Math.min(1, host.disc.radius_m / d));
        const discTerm =
          (share * 2 * horizon) / Math.max(Math.max(mu0, 0) + mu, floor) + (1 - share) * horizon;
        const weight = (mu * area) / (r * r) / Math.PI;
        for (const ch of [0, 1, 2] as const) {
          flux[ch] += e[ch] * law.a[ch] * scaleA * f[ch] * discTerm * weight;
        }
      }
    }
  }
  return flux;
}

describe("the disc and the point at the 3 px switch", () => {
  const radius = 6.371e6;
  /** The distance at which the body is `px` across at the centre pixel's scale. */
  const distanceFor = (px: number): number => radius / Math.sin(px / 2 / PX_PER_RAD);
  /**
   * The worst |disc ÷ reference − 1| per channel over 16 sub-pixel placements of the centre: the
   * point's flux across the switch's band (2.7–3.3 px), or the exact near-field surface integral
   * where no point is drawn (decision-r07-t8a, follow-up (b); from 4 px, decision-r07-small-disc-cost).
   */
  const worstOver = (
    px: number,
    phaseDeg: number,
    body: Partial<LitBodyInput>,
    reference: "point" | "near-field" = "point",
  ): number => {
    const distance = distanceFor(px);
    let worst = 0;
    // The near field at the centred placement, and the point's flux there.
    let centred: { readonly nearField: Rgb; readonly point: Rgb } | null = null;
    for (let i = 0; i < 4; i += 1) {
      for (let j = 0; j < 4; j += 1) {
        const offset = vec3(
          ((i / 4) * distance) / PX_PER_RAD,
          ((j / 4) * distance) / PX_PER_RAD,
          0,
        );
        const placed = scene(distance, phaseDeg, body);
        const moved: LitBodyInput = { ...placed.body, centreM: add(placed.body.centreM, offset) };
        const hosts = placed.hosts.map((host): PlacedLight => ({
          disc: host.disc,
          centreM: add(host.centreM, offset),
        }));
        const disc = discFlux(moved, hosts);
        const point = pointFlux(moved, hosts, [], DISC_ANNULI_HIGH);
        // A centre moved x px turns the phase by up to x ÷ 1,663 rad, which moves a crescent's flux
        // by up to 0.25% at 150°; the near field's ratio to the point moves by under 10⁻⁴. So the
        // near field is taken once, centred, and carried to each placement by the point's ratio
        // (to 3 × 10⁻⁵ of an integral at each placement).
        centred ??=
          reference === "point" ? null : { nearField: nearFieldFlux(moved, hosts), point };
        const truth: Rgb =
          centred === null
            ? point
            : [
                (centred.nearField[0] * point[0]) / centred.point[0],
                (centred.nearField[1] * point[1]) / centred.point[1],
                (centred.nearField[2] * point[2]) / centred.point[2],
              ];
        for (const c of [0, 1, 2] as const) {
          worst = Math.max(worst, Math.abs(disc[c] / truth[c] - 1));
        }
      }
    }
    return worst;
  };
  const figures = [
    ["a sphere", { equatorialRadiusM: radius, polarRadiusM: radius, pole: vec3(0, 1, 0) }],
    [
      "an f = 0.098 spheroid equator-on",
      { equatorialRadiusM: radius, polarRadiusM: radius * (1 - 0.098), pole: vec3(0, 1, 0) },
    ],
  ] as const;
  // Across the switch's band, 2.7–3.3 px, the disc (8 × 8 cells) meets the point it switches
  // with: the ruling's 2.75, 3 and 3.3 px, and 2.701 px, just above the 2.7 px where a disc
  // shrinking turns to a point (2.7 px itself puts the placements off the centre under it).
  // From 4 px (4 × 4 cells) to 32 px, where no point is drawn, it meets the exact near-field
  // integral of the same law, the far-field point being the less accurate there (decision-r07-t8a,
  // follow-up (b); decision-r07-small-disc-cost, G1 and G2). The ruling's 4 px row is taken at
  // 4.01 px: a placement off the centre stands a little farther off, which takes a disc 4 px
  // across at the centre pixel's scale just under 4 px, and so back to 8 × 8.
  const sizes = [
    ...[2.701, 2.75, 3, 3.3].map((px) => [px, "point"] as const),
    ...[4.01, 4.5, 5, 6, 7, 8, 9.6, 11, 12, 13, 16, 24, 31.5].map(
      (px) => [px, "near-field"] as const,
    ),
  ];
  for (const [name, figure] of figures) {
    for (const [px, reference] of sizes) {
      // 120° also at 6 and 13 px, the sizes where the 150° crescent (0.134 R deep) outgrows the
      // near-limb band of 8 × 8 (about 0.31 px) and of 4 × 4 (about 0.63 px).
      for (const phaseDeg of px === 6 || px === 13 ? [0, 90, 120, 150] : [0, 90, 150]) {
        it(`sums to the ${reference} flux within 1% for ${name} at ${String(px)} px and ${String(phaseDeg)}°`, () => {
          expect(worstOver(px, phaseDeg, { figure }, reference)).toBeLessThan(0.01);
        });
      }
    }
  }

  it("pins the far-field point's own near-field error at 6 px: −6.1 a ÷ D at 150°, −0.59 a ÷ D at 90°", () => {
    // From D the visible cap stops asin(a ÷ D) short of the hemisphere and each element's weight
    // μ ÷ r² changes by (a ÷ D)(3μ² − 1), which dims a Lambert crescent at the limb.
    const distance = distanceFor(6);
    const aOverD = radius / distance;
    for (const [phaseDeg, coefficient] of [
      [150, 6.1],
      [90, 0.59],
    ] as const) {
      const { body, hosts } = scene(distance, phaseDeg);
      const point = pointFlux(body, hosts, [], DISC_ANNULI_HIGH)[1];
      const exact = nearFieldFlux(body, hosts)[1];
      expect(Math.abs(1 - exact / point - coefficient * aOverD)).toBeLessThan(0.002);
    }
  });

  /**
   * The lunar law (L(0) = 1, under McEwen's L(α) since R10.T10.b) and the f = 0.098 spheroid seen
   * from 45° latitude.
   */
  const moon = {
    ...PROVISIONAL_PHOTOMETRY,
    law: lawFor([0.12, 0.12, 0.12], [0.6, 0.6, 0.6], "moon"),
  };
  const tilted = {
    equatorialRadiusM: radius,
    polarRadiusM: radius * (1 - 0.098),
    pole: vec3(0, Math.SQRT1_2, Math.SQRT1_2),
  };

  it("holds for a lunar law (L(0) = 1)", () => {
    for (const phaseDeg of [0, 90, 150]) {
      expect(worstOver(3, phaseDeg, { photometry: moon })).toBeLessThan(0.01);
    }
  });

  // R10.T10.b: McEwen's L(α) moves the Moon's limb profile, not its flux (decision-r07-t8b).
  it("holds for the Moon template under McEwen's L(α) at 30°, 90° and 120°", () => {
    expect(moon.law.lommelSeeligerCurve).toBe("mcewen-1996");
    for (const phaseDeg of [30, 90, 120]) {
      expect(worstOver(3, phaseDeg, { photometry: moon })).toBeLessThan(0.01);
    }
  });

  it("holds for a spheroid seen from 45° latitude", () => {
    for (const phaseDeg of [0, 90, 150]) {
      expect(worstOver(3, phaseDeg, { figure: tilted })).toBeLessThan(0.01);
    }
  });

  // From 4 to 32 px at 150°, against the near field (decision-r07-small-disc-cost, G2′).
  for (const px of [4.01, 8, 13, 24]) {
    it(`holds the near-field flux for a lunar law (L(0) = 1) to 1% at ${String(px)} px and 150°`, () => {
      expect(worstOver(px, 150, { photometry: moon }, "near-field")).toBeLessThan(0.01);
    });

    it(`holds the near-field flux for a spheroid seen from 45° latitude to 1% at ${String(px)} px and 150°`, () => {
      expect(worstOver(px, 150, { figure: tilted }, "near-field")).toBeLessThan(0.01);
    });
  }

  it("keeps the agreement off the view's centre at 40 px", () => {
    const distance = distanceFor(40);
    const { body, hosts } = scene(distance, 60, {
      centreM: vec3(0.2 * distance, 0.1 * distance, -distance),
    });
    const disc = discFlux(body, hosts);
    const point = pointFlux(body, hosts, [], DISC_ANNULI_HIGH);
    expect(Math.abs(disc[1] / point[1] - 1)).toBeLessThan(0.01);
  });
});

/** Finds every queued air point's ratio at once. */
const drainAirPoints = (): void => {
  while (stepAirPoints(Number.POSITIVE_INFINITY, () => 0, "all")) {
    // Every queued ratio found.
  }
};
/** The point's flux once each star's ratio is found in the frames' slices, as at its first frame. */
const airPointFlux = (body: LitBodyInput, hosts: ReadonlyArray<PlacedLight>): Rgb => {
  // No other test's work left queued.
  drainAirPoints();
  pointFlux(body, hosts, [], DISC_ANNULI_HIGH);
  drainAirPoints();
  return pointFlux(body, hosts, [], DISC_ANNULI_HIGH);
};
/**
 * The tabled disc's own exact flux, Σ L Ω ÷ exposure over its record's figure at Gauss–Legendre
 * nodes in t = √(1 − ρ²), 64 of them by 128 azimuths, ρ the outline made a unit circle: within
 * 2 × 10⁻⁴ of 256 by 512 on TEST EARTH, TEST MARS and TEST VENUS at 90°, 150° and 165°
 * (2026-11-06), where the pixels' 8 × 8 cells are not (TEST VENUS's crescent).
 */
const exactDiscFlux = (record: DiscRecord, classMap: ClassMapTexels | null): Rgb => {
  const radiance = discRadianceAlong(record, CAMERA, classMap);
  const c = record.direction;
  const along = dot(record.pole, c);
  const v = normalise(sub(record.pole, scale(c, along)));
  const u = normalise(cross(v, c));
  const a = Math.tan(Math.asin(record.radiusOverDistance));
  const b = a * Math.hypot(along, record.polarOverEquatorial * Math.sqrt(1 - along * along));
  const rings = 64;
  const azimuths = 128;
  // Gauss–Legendre on [0, 1] by Newton's method from Chebyshev's guesses.
  const nodes: Array<readonly [number, number]> = [];
  for (let i = 0; i < rings; i += 1) {
    let x = Math.cos((Math.PI * (i + 0.75)) / (rings + 0.5));
    let slope = 1;
    for (let step = 0; step < 100; step += 1) {
      let p0 = 1;
      let p1 = x;
      for (let k = 2; k <= rings; k += 1) {
        [p0, p1] = [p1, ((2 * k - 1) * x * p1 - (k - 1) * p0) / k];
      }
      slope = (rings * (x * p1 - p0)) / (x * x - 1);
      x -= p1 / slope;
    }
    nodes.push([0.5 * (x + 1), 1 / ((1 - x * x) * slope * slope)]);
  }
  const flux: [number, number, number] = [0, 0, 0];
  for (const [t, weight] of nodes) {
    const rho = Math.sqrt(1 - t * t);
    for (let j = 0; j < azimuths; j += 1) {
      const phi = ((j + 0.5) / azimuths) * 2 * Math.PI;
      const x = a * rho * Math.cos(phi);
      const y = b * rho * Math.sin(phi);
      const light = radiance(normalise(add(c, add(scale(u, x), scale(v, y)))));
      if (light === null) {
        continue;
      }
      const omega = (a * b * t * weight * 2 * Math.PI) / azimuths / (1 + x * x + y * y) ** 1.5;
      for (const ch of [0, 1, 2] as const) {
        flux[ch] += (light[ch] * omega) / EXPOSURE;
      }
    }
  }
  return flux;
};
/**
 * The worst |disc ÷ point − 1| at 3 px a case allows: 1%, but TEST VENUS's at 150°, where the
 * disc's 8 × 8 cells and its limb's profile take 3.2% less than its own exact flux (its deck's
 * glow rising at the limb faster than the profile's √δ) and the point, a far field, 0.6% more:
 * pinned as measured (2026-11-06), a finding of the disc's.
 */
const boundOf = (name: string, phaseDeg: number): number =>
  name === "test-venus" && phaseDeg === 150 ? 0.04 : 0.01;
describe("an air body's disc drawn by its table and its point at the 3 px switch (R08.T16.b)", () => {
  /** A rotation whose body-fixed z, a class map's pole, is the view's +y. */
  const POLE_UP = rotation3FromRows([vec3(1, 0, 0), vec3(0, 0, 1), vec3(0, -1, 0)]);
  const options: BodyFrameOptions = { ...OPTIONS, drawsAir: true };
  /**
   * The case's body `px` across at the centre pixel's scale at phase `phaseDeg`, equator-on, its
   * centre and its star moved `offsetPx` across the view at its distance.
   */
  const sceneOf = (
    item: AirSwitchBody,
    px: number,
    phaseDeg: number,
    offsetPx: readonly [number, number],
  ): { readonly body: LitBodyInput; readonly hosts: PlacedLight[] } => {
    const distance = item.figure.equatorialRadiusM / Math.sin(px / 2 / PX_PER_RAD);
    const offset = vec3(
      (offsetPx[0] * distance) / PX_PER_RAD,
      (offsetPx[1] * distance) / PX_PER_RAD,
      0,
    );
    const placed = scene(distance, phaseDeg, {
      figure: { ...item.figure, pole: vec3(0, 1, 0) },
      photometry: item.photometry,
      air: item.air,
      ...(item.surface === undefined ? {} : { surface: item.surface, rotation: POLE_UP }),
    });
    return {
      body: { ...placed.body, centreM: add(placed.body.centreM, offset) },
      hosts: placed.hosts.map((host) => ({ disc: host.disc, centreM: add(host.centreM, offset) })),
    };
  };
  for (const name of AIR_SWITCH_CASES) {
    const fixture = airSwitchFixtureOf(AIR_SWITCH_FIXTURES[name].json);
    /** The case decoded anew, its table its own, so that no other test's held ratios are its. */
    const caseOf = (): { readonly item: AirSwitchBody; readonly map: ClassMapTexels | null } => {
      const item = airSwitchBodyOf(fixture);
      return { item, map: item.surface?.kind === "class-map" ? item.surface.texels : null };
    };
    for (const phaseDeg of [0, 45, 90, 150]) {
      it(`meets the tabled disc's own exact flux per channel with ${fixture.name}'s point, to 1%, at ${String(phaseDeg)}°`, () => {
        const { item, map } = caseOf();
        const disc = sceneOf(item, 3.01, phaseDeg, [0, 0]);
        const point = sceneOf(item, 2.99, phaseDeg, [0, 0]);
        const plan = planLitBodies(
          [disc.body],
          disc.hosts,
          options,
          new Map([[disc.body.id, "disc"]]),
        );
        const record = plan.discs[0];
        if (record?.air === undefined) {
          throw new Error("the disc is drawn by its table");
        }
        const exact = exactDiscFlux(record, map);
        const flux = airPointFlux(point.body, point.hosts);
        const k = (norm(point.body.centreM) / norm(disc.body.centreM)) ** 2;
        for (const c of [0, 1, 2] as const) {
          expect(Math.abs(exact[c] / (flux[c] * k) - 1)).toBeLessThan(0.01);
        }
      });
      it(`draws one flux per channel on ${fixture.name}'s tabled disc at 3.01 px and its point at 2.99 px, to ${String(100 * boundOf(name, phaseDeg))}%, at ${String(phaseDeg)}°`, () => {
        const { item, map } = caseOf();
        let worst = 0;
        for (const offsetPx of [
          [0, 0],
          [0.5, 0],
          [0, 0.5],
          [0.5, 0.5],
        ] as const) {
          const disc = sceneOf(item, 3.01, phaseDeg, offsetPx);
          const point = sceneOf(item, 2.99, phaseDeg, offsetPx);
          const plan = planLitBodies(
            [disc.body],
            disc.hosts,
            options,
            new Map([[disc.body.id, "disc"]]),
          );
          expect(plan.tabled.has(disc.body.id)).toBe(true);
          const drawn = discFlux(disc.body, disc.hosts, [], options, map);
          const flux = airPointFlux(point.body, point.hosts);
          // Both at one distance: F Δ².
          const k = (norm(point.body.centreM) / norm(disc.body.centreM)) ** 2;
          for (const c of [0, 1, 2] as const) {
            worst = Math.max(worst, Math.abs(drawn[c] / (flux[c] * k) - 1));
          }
        }
        expect(worst).toBeLessThan(boundOf(name, phaseDeg));
      });
    }
  }
});

/** A value made at its first use, once: a case's baked table. */
function once<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

/** An air with a table of its own identity, its values shared: a glow's holder of its own. */
function freshAir(given: DiscAir): DiscAir {
  return { ...given, table: { ...given.table } };
}

/**
 * The worst error a case's whole point allows, of the light in a channel: 1%, as the air switch's,
 * but the locked lava world's at 165°, whose light is its reflection, its glow some 2% of it: there
 * the airless point stands 1.3% over its disc's own exact flux and the disc's 8 × 8 cells 1.2% under
 * it (`exactDiscFlux`; R07.T8.a's tests stop at 150°): pinned as measured (2026-11-10), a finding
 * of the reflected point's.
 */
const wholeBoundOf = (name: string, phaseDeg: number): number =>
  name === "the locked lava world" && phaseDeg === 165 ? 0.03 : 0.01;

/**
 * The worst error a case's glow allows, of its brightest channel: 1%, but the locked lava world's at
 * 165°, where it glows from the sliver of its pool's cap past the limb, and the disc's 8 × 8 cells
 * take 3.3% under the point, which stands within 2 × 10⁻³ of the disc's own exact glow: pinned as
 * measured (2026-11-10), a finding of the disc's, as TEST VENUS's crescent.
 */
const glowBoundOf = (name: string, phaseDeg: number): number =>
  name === "the locked lava world" && phaseDeg === 165 ? 0.04 : 0.01;

/** A body without its glow: no ground field, its table without its thermal layers. */
const unlit = (body: LitBodyInput): LitBodyInput => {
  const { thermal: _thermal, air: given, ...rest } = body;
  if (given === undefined) {
    return rest;
  }
  const { thermalScale: _scale, ...table } = given.table;
  return { ...rest, air: { ...given, table } };
};

/** The air switch's synthetic class map, its land class made `Melt`. */
const meltMap = (): DiscSurface => {
  const surface = airSwitchBodyOf(
    airSwitchFixtureOf(AIR_SWITCH_FIXTURES["served-class-map"].json),
  ).surface;
  if (surface?.kind !== "class-map") {
    throw new Error("the served case is drawn under a class map");
  }
  return { ...surface, meltClasses: [false, true] };
};
const lava = (): SurfaceTemperatureField => surfaceTemperatureFieldOf(lavaWorldSurface());
const magma = (): SurfaceTemperatureField => surfaceTemperatureFieldOf(magmaOceanSurface());
/** A body's class map's texels, or `null`. */
const mapOf = (body: LitBodyInput): ClassMapTexels | null =>
  body.surface?.kind === "class-map" ? body.surface.texels : null;
describe("a glowing body's disc and its point at the 3 px switch (R08.T18)", () => {
  const options: BodyFrameOptions = { ...OPTIONS, drawsAir: true };
  const giantAir = once(() =>
    discAirOf(bakedDiscTable(HOT_GIANT, HOT_GIANT_RADIUS_M, HOT_GIANT_DAYSIDE_K)),
  );
  const thinAir = once(() => discAirOf(bakedDiscTable(greyColumn(0.5, 0.3), 6.371e6, null)));
  /** A rotation whose body-fixed z, a class map's pole, is the view's +y. */
  const POLE_UP = rotation3FromRows([vec3(1, 0, 0), vec3(0, 0, 1), vec3(0, -1, 0)]);
  /**
   * The cases, each lit by the scene's Sun at 1 au, so that the point's reflected light, which the
   * air switch's tests hold, is under its glow: the protocol fixture's locked lava world, its pool
   * on its dayside; that world as a young magma ocean, molten everywhere; the magma ocean under a
   * thin, cold grey air (τ 0.5), whose table dims its glow; the ultra-hot giant, its air isothermal
   * at 2,700 K and opaque, which glows through its table alone; and the lava world under a class
   * map whose land is `Melt`, whose point's reflection is the map's stand-in until the slices make
   * its elements, so that its glow alone is held. Each call gives its holders anew: a field and a
   * table of their own, so that no other test's held glows are its.
   */
  const CASES: ReadonlyArray<{
    readonly name: string;
    readonly radiusM: number;
    readonly body: () => Partial<LitBodyInput>;
    /** Whether its whole point is held, beside its glow. */
    readonly whole: boolean;
  }> = [
    {
      name: "the locked lava world",
      radiusM: 6.371e6,
      body: () => ({ thermal: lava() }),
      whole: true,
    },
    {
      name: "the young magma ocean",
      radiusM: 6.371e6,
      body: () => ({ thermal: magma() }),
      whole: true,
    },
    {
      name: "the magma ocean under a thin air",
      radiusM: 6.371e6,
      body: () => ({ thermal: magma(), air: freshAir(thinAir()) }),
      whole: true,
    },
    {
      name: "the ultra-hot giant",
      radiusM: HOT_GIANT_RADIUS_M,
      body: () => ({
        air: freshAir(giantAir()),
        photometry: photometryFor([0.05, 0.05, 0.05], [1.5, 1.5, 1.5], "lambert"),
      }),
      whole: true,
    },
    {
      name: "the lava world under a class map with a Melt class",
      radiusM: 6.371e6,
      body: () => ({ thermal: lava(), surface: meltMap(), rotation: POLE_UP }),
      whole: false,
    },
  ];
  /**
   * The case's body `px` across at the centre pixel's scale at phase `phaseDeg`, equator-on, its
   * centre and its star moved `offsetPx` across the view at its distance.
   */
  const sceneOf = (
    item: (typeof CASES)[number],
    px: number,
    phaseDeg: number,
    offsetPx: readonly [number, number],
  ): { readonly body: LitBodyInput; readonly hosts: PlacedLight[] } => {
    const distance = item.radiusM / Math.sin(px / 2 / PX_PER_RAD);
    const offset = vec3(
      (offsetPx[0] * distance) / PX_PER_RAD,
      (offsetPx[1] * distance) / PX_PER_RAD,
      0,
    );
    const placed = scene(distance, phaseDeg, {
      figure: { equatorialRadiusM: item.radiusM, polarRadiusM: item.radiusM, pole: vec3(0, 1, 0) },
      ...item.body(),
    });
    return {
      body: { ...placed.body, centreM: add(placed.body.centreM, offset) },
      hosts: placed.hosts.map((host) => ({ disc: host.disc, centreM: add(host.centreM, offset) })),
    };
  };
  /** The four offsets of the air switch's tests, px. */
  const OFFSETS = [
    [0, 0],
    [0.5, 0],
    [0, 0.5],
    [0.5, 0.5],
  ] as const;
  for (const item of CASES.filter((each) => each.whole)) {
    for (const phaseDeg of [0, 90, 165]) {
      it(`draws one flux per channel on ${item.name}'s disc at 3.01 px and its point at 2.99 px, to ${String(100 * wholeBoundOf(item.name, phaseDeg))}%, at ${String(phaseDeg)}°`, () => {
        let worst = 0;
        for (const offsetPx of OFFSETS) {
          const disc = sceneOf(item, 3.01, phaseDeg, offsetPx);
          const point = sceneOf(item, 2.99, phaseDeg, offsetPx);
          const drawn = discFlux(disc.body, disc.hosts, [], options);
          const flux = airPointFlux(point.body, point.hosts);
          const reflected = airPointFlux(unlit(point.body), point.hosts);
          // Both at one distance: F Δ².
          const k = (norm(point.body.centreM) / norm(disc.body.centreM)) ** 2;
          for (const c of [0, 1, 2] as const) {
            // A signed channel, a cool glow's negative blue under its reflected light, is held
            // to the light in it, |reflected| + |glow|, not to what is left of their sum.
            const light = Math.abs(reflected[c]) + Math.abs(flux[c] - reflected[c]);
            worst = Math.max(worst, Math.abs(drawn[c] - flux[c] * k) / (light * k));
          }
        }
        expect(worst).toBeLessThan(wholeBoundOf(item.name, phaseDeg));
      });
    }
  }
  for (const item of CASES) {
    for (const phaseDeg of [0, 90, 165]) {
      it(`draws one glow per channel on ${item.name}'s disc at 3.01 px and its point at 2.99 px, to ${String(100 * glowBoundOf(item.name, phaseDeg))}%, at ${String(phaseDeg)}°`, () => {
        let worst = 0;
        for (const offsetPx of OFFSETS) {
          const disc = sceneOf(item, 3.01, phaseDeg, offsetPx);
          const point = sceneOf(item, 2.99, phaseDeg, offsetPx);
          const map = mapOf(disc.body);
          // Each one's light less its reflected light: the disc's own pixels' and the point's own.
          const drawn = discFlux(disc.body, disc.hosts, [], options, map);
          const drawnReflected = discFlux(unlit(disc.body), disc.hosts, [], options, map);
          const flux = airPointFlux(point.body, point.hosts);
          const reflected = airPointFlux(unlit(point.body), point.hosts);
          const k = (norm(point.body.centreM) / norm(disc.body.centreM)) ** 2;
          const glow = [0, 1, 2].map((c) => ((flux[c] ?? 0) - (reflected[c] ?? 0)) * k);
          // Held to its brightest channel: a cool glow's green and blue are what is left of the
          // matching functions' lobes cancelling, a few thousandths of its red at 1,400 K.
          const brightest = Math.max(...glow.map((value) => Math.abs(value)));
          for (const c of [0, 1, 2] as const) {
            const own = drawn[c] - drawnReflected[c];
            worst = Math.max(worst, Math.abs(own - (glow[c] ?? 0)) / brightest);
          }
        }
        expect(worst).toBeLessThan(glowBoundOf(item.name, phaseDeg));
      });
    }
    it(`misses ${item.name}'s disc at 0° by more than 1% in red without its glow`, () => {
      const disc = sceneOf(item, 3.01, 0, [0, 0]);
      const point = sceneOf(item, 2.99, 0, [0, 0]);
      const map = mapOf(disc.body);
      const drawn = discFlux(disc.body, disc.hosts, [], options, map);
      const drawnReflected = discFlux(unlit(disc.body), disc.hosts, [], options, map);
      const reflected = airPointFlux(unlit(point.body), point.hosts);
      const k = (norm(point.body.centreM) / norm(disc.body.centreM)) ** 2;
      // The disc's glow, against what the point drew without one: the light it went dark by.
      expect((drawn[0] - drawnReflected[0]) / (reflected[0] * k)).toBeGreaterThan(0.01);
    });
  }

  /** A 300 K world's point, 2.99 px across at 90°, under the air `given`, where it is. */
  const coolOf = (
    given: DiscAir | null,
  ): { readonly body: LitBodyInput; readonly hosts: PlacedLight[] } =>
    sceneOf(
      {
        name: "a 300 K world",
        radiusM: 6.371e6,
        body: () => ({
          thermal: surfaceTemperatureFieldOf(warmAirlessSurface()),
          ...(given === null ? {} : { air: given }),
        }),
        whole: true,
      },
      2.99,
      90,
      [0, 0],
    );

  it("keeps the point's flux of an airless body under the thermal cut to the bit", () => {
    const { body, hosts } = coolOf(null);
    expect(pointFlux(body, hosts, [], DISC_ANNULI_HIGH)).toEqual(
      pointFlux(unlit(body), hosts, [], DISC_ANNULI_HIGH),
    );
  });

  it("queues no glow for an airless body under the thermal cut", () => {
    drainAirPoints();
    const { body, hosts } = coolOf(null);
    pointFlux(body, hosts, [], DISC_ANNULI_HIGH);
    expect(airPointWork().refreshes).toBe(0);
  });

  it("keeps the point's flux of a body under the cut whose table holds no thermal layer to the bit", () => {
    const { body, hosts } = coolOf(freshAir(thinAir()));
    expect(airPointFlux(body, hosts)).toEqual(airPointFlux(unlit(body), hosts));
  });
});

describe("the disc's geometry", () => {
  it("draws a Saturn-like f = 0.098 disc's equatorial and polar extents to half a pixel at 100 px", () => {
    const a = 6.0268e7;
    const c = a * (1 - 0.098);
    const aOverD = Math.sin(50 / PX_PER_RAD);
    const distance = a / aOverD;
    const { body, hosts } = scene(distance, 0, {
      figure: { equatorialRadiusM: a, polarRadiusM: c, pole: vec3(0, 1, 0) },
    });
    const plan = planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    const record = plan.discs[0];
    if (record === undefined) {
      throw new Error("no disc");
    }
    const pixels = compositeDiscPixels(rasteriseDisc(record, CAMERA, VIEWPORT));
    const centreX = VIEWPORT.widthPx / 2;
    const centreY = VIEWPORT.heightPx / 2;
    // The rows and columns either side of the centre line, whose coverage sums give the extents.
    const across = pixels.filter((p) => p.yPx === centreY).reduce((sum, p) => sum + p.coverage, 0);
    const down = pixels.filter((p) => p.xPx === centreX).reduce((sum, p) => sum + p.coverage, 0);
    const s = 1 / Math.tan(CAMERA.fovXRad / 2);
    const halfWidthPx = (s * VIEWPORT.widthPx * Math.tan(Math.asin(aOverD))) / 2;
    // The scaled sphere's tangent ray, stretched back by c ÷ a.
    const halfHeightPx = (s * VIEWPORT.widthPx * (c / a) * Math.tan(Math.asin(aOverD))) / 2;
    expect(Math.abs(across - 2 * halfWidthPx)).toBeLessThan(0.5);
    expect(Math.abs(down - 2 * halfHeightPx)).toBeLessThan(0.5);
    expect(2 * halfWidthPx - 2 * halfHeightPx).toBeGreaterThan(9);
  });

  it("writes the lit class on the day side, the unlit on the night side and none on the limb", () => {
    // 20 px across, every pixel sampled 4 × 4 (T8.c); the terminator 1.7 px left of the centre.
    const { body, hosts } = scene(6.371e6 / Math.sin(10 / PX_PER_RAD), 80);
    const plan = planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    const record = plan.discs[0];
    if (record === undefined) {
      throw new Error("no disc");
    }
    const pixels = rasteriseDisc(record, CAMERA, VIEWPORT);
    const row = pixels.filter((p) => p.yPx === VIEWPORT.heightPx / 2);
    const cx = VIEWPORT.widthPx / 2;
    const at = (x: number) => row.find((p) => p.xPx === x);
    expect(at(cx + 5)?.meterClass).toBe(METER_CLASS.litBody);
    expect(at(cx - 7)?.meterClass).toBe(METER_CLASS.unlitBody);
    expect(at(cx - 7)?.rgb).toEqual([0, 0, 0]);
    const limb = row.filter((p) => p.draw === "limb");
    expect(limb.length).toBeGreaterThan(0);
    expect(limb.every((p) => p.meterClass === null && p.coverage <= 1)).toBe(true);
    // The terminator's pixels mix lit and unlit points, and meter as `other`.
    expect(row.some((p) => p.meterClass === METER_CLASS.other)).toBe(true);
  });
});

describe("a body no star lights", () => {
  it("draws black with the class `other`, so that LIT and DARK do not meter it", () => {
    const { body } = scene(6.371e6 / Math.sin(20 / PX_PER_RAD), 0);
    const plan = planLitBodies([body], [], OPTIONS, new Map([[body.id, "disc"]]));
    const record = plan.discs[0];
    if (record === undefined) {
      throw new Error("no disc");
    }
    const pixels = rasteriseDisc(record, CAMERA, VIEWPORT);
    const interior = pixels.filter((p) => p.draw === "interior");
    expect(interior.length).toBeGreaterThan(0);
    expect(interior.every((p) => p.meterClass === METER_CLASS.other)).toBe(true);
    expect(pixels.every((p) => p.rgb.every((v) => v === 0))).toBe(true);
  });

  it("draws no point sprite light", () => {
    const { body } = scene(1e12, 0);
    expect(pointFlux(body, [], [], DISC_ANNULI_HIGH)).toEqual([0, 0, 0]);
  });
});

describe("the plan", () => {
  it("draws a point behind a disc before it, and leaves the host undrawn in its place", () => {
    const near = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 30);
    const far: LitBodyInput = {
      ...near.body,
      id: "0200080020000000.0400",
      centreM: vec3(0, 0, -1e12),
    };
    const plan = planLitBodies([near.body, far], near.hosts, OPTIONS, new Map());
    expect(plan.regimes.get(far.id)).toBe("point");
    expect(plan.regimes.get(near.body.id)).toBe("disc");
    expect(plan.order.some((entry) => entry.kind === "host")).toBe(true);
    expect(plan.steps.map((step) => step.kind)).toEqual(["points", "host", "disc"]);
  });

  it("lights a body by its two brightest stars", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 30);
    const faint: PlacedLight = {
      disc: aHostDisc({ star: 1, absoluteV: 9 }),
      centreM: vec3(AU_M, 0, 0),
    };
    const brighter: PlacedLight = {
      disc: aHostDisc({ star: 2, absoluteV: 6 }),
      centreM: vec3(-AU_M, 0, 0),
    };
    const plan = planLitBodies(
      [body],
      [faint, ...hosts, brighter],
      OPTIONS,
      new Map([[body.id, "disc"]]),
    );
    const lights = plan.discs[0]?.lights ?? [];
    expect(lights).toHaveLength(2);
    expect(lights[0]?.radius).toBeCloseTo(SUN_RADIUS_M / 6.371e6, 6);
    const expected = starIlluminance(brighter.disc, norm(sub(brighter.centreM, body.centreM)));
    expect(lights[1]?.illuminance).toEqual(expected);
  });

  it("lists each law once in the phase table", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 30);
    const twin: LitBodyInput = {
      ...body,
      id: "0200080020000000.0500",
      centreM: vec3(1e8, 0, -1e9),
    };
    const other: LitBodyInput = {
      ...body,
      id: "0200080020000000.0600",
      centreM: vec3(-1e8, 0, -1e9),
      photometry: {
        ...PROVISIONAL_PHOTOMETRY,
        law: lawFor([0.12, 0.12, 0.12], [0.6, 0.6, 0.6], "moon"),
      },
    };
    const plan = planLitBodies(
      [body, twin, other],
      hosts,
      OPTIONS,
      new Map([
        [body.id, "disc"],
        [twin.id, "disc"],
        [other.id, "disc"],
      ]),
    );
    expect(plan.laws).toEqual([body.photometry.law, other.photometry.law]);
    expect(plan.discs.map((record) => record.tableRows[0] ?? -1).toSorted((x, y) => x - y)).toEqual(
      [0, 0, 1],
    );
  });

  it("takes a moon in front of the star as the planet's occluder", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 0);
    const star = hosts[0]?.centreM ?? vec3(0, 0, 0);
    const towards = scale(add(star, scale(body.centreM, -1)), 1 / AU_M);
    const moon: LitBodyInput = {
      ...body,
      id: "0200080020000000.0301",
      centreM: add(body.centreM, scale(towards, 3.844e8)),
      figure: { equatorialRadiusM: 1.737e6, polarRadiusM: 1.737e6, pole: null },
    };
    const plan = planLitBodies([body, moon], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    const planet = plan.discs.find((record) => record.radiusOverDistance > 1e-3);
    expect(planet?.occluders).toHaveLength(1);
    expect(planet?.occluders[0]?.radius).toBeCloseTo(1.737e6 / 6.371e6, 9);
  });

  it("gives each drawn body's stars and planetshine, the arrays its record shades with (R08.T10.b)", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 30);
    const star = hosts[0]?.centreM ?? vec3(0, 0, 0);
    const towards = scale(add(star, scale(body.centreM, -1)), 1 / AU_M);
    const moon: LitBodyInput = {
      ...body,
      id: "0200080020000000.0301",
      centreM: add(body.centreM, scale(towards, -3.844e8)),
      figure: { equatorialRadiusM: 1.737e6, polarRadiusM: 1.737e6, pole: null },
    };
    const plan = planLitBodies([body, moon], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    const sources = plan.sources.get(body.id);
    const record = plan.discs.find((each) => each.body === body.id);
    expect(sources?.stars.map((light) => light.illuminance)).toEqual(
      record?.lights.map((light) => light.illuminance),
    );
    expect(sources?.planetshine.map((source) => source.illuminance)).toEqual(
      record?.secondaries.map((source) => source.illuminance),
    );
    // A body the plan holds no record of takes its sources as the plan would.
    expect(bodyLightSources(body, [body, moon], hosts, OPTIONS)).toEqual(sources);
  });

  it("draws a disc whose air is drawn as a mesh, with depth (R08.T10.b)", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 0);
    const plan = planLitBodies(
      [body],
      hosts,
      { ...OPTIONS, depthBodyShellRadiiM: new Map([[body.id, body.figure.equatorialRadiusM]]) },
      new Map([[body.id, "disc"]]),
    );
    expect(plan.regimes.get(body.id)).toBe("mesh");
    expect(plan.meshes).toHaveLength(1);
  });

  describe("a body whose air is drawn (decision-r08-t10b-depth §6)", () => {
    /** A body of the frame at `centreM`, as `scene`'s. */
    function bodyAt(id: string, centreM: Vec3, radiusM = 6.371e6): LitBodyInput {
      const { body } = scene(1e8, 0);
      return {
        ...body,
        id,
        centreM,
        figure: { equatorialRadiusM: radiusM, polarRadiusM: radiusM, pole: null },
      };
    }
    /** The distance at which a body of `radiusM` spans `diameterPx` at the centre. */
    function atDiameterPx(diameterPx: number, radiusM = 6.371e6): number {
      return radiusM / Math.sin(diameterPx / 2 / PX_PER_RAD);
    }

    it("promotes an airless disc overlapping its footprint, and leaves one clear of it", () => {
      const { hosts } = scene(1e8, 0);
      const d = atDiameterPx(40);
      const airBody = bodyAt("0200080020000000.0300", vec3(0, 0, -d));
      const near = bodyAt("0200080020000000.0301", vec3(0, 0, -d / 2), 1.737e6);
      const clear = bodyAt("0200080020000000.0302", vec3(0.4 * d, 0, -d), 1.737e6);
      const plan = planLitBodies(
        [airBody, near, clear],
        hosts,
        {
          ...OPTIONS,
          depthBodyShellRadiiM: new Map([[airBody.id, airBody.figure.equatorialRadiusM]]),
        },
        new Map([
          [airBody.id, "disc"],
          [near.id, "disc"],
          [clear.id, "disc"],
        ]),
      );
      expect([airBody, near, clear].map((body) => plan.regimes.get(body.id))).toEqual([
        "mesh",
        "mesh",
        "disc",
      ]);
    });

    it("promotes a disc clear of its figure but over its air's shell (decision-r08-t10b-leans §3)", () => {
      const { hosts } = scene(1e8, 0);
      const d = atDiameterPx(40);
      const airBody = bodyAt("0200080020000000.0300", vec3(0, 0, -d));
      // 50 px off the air body's centre: clear of its figure's footprint, about 31 px, and the
      // moon's, about 11 px, but within its shell's at 1.5 a, about 45 px.
      const moon = bodyAt(
        "0200080020000000.0301",
        vec3(d * Math.tan(50 / PX_PER_RAD), 0, -d),
        1.737e6,
      );
      const regimeOf = (shellM: number): LitRegime | undefined =>
        planLitBodies(
          [airBody, moon],
          hosts,
          { ...OPTIONS, depthBodyShellRadiiM: new Map([[airBody.id, shellM]]) },
          new Map([
            [airBody.id, "disc"],
            [moon.id, "disc"],
          ]),
        ).regimes.get(moon.id);
      expect([regimeOf(airBody.figure.equatorialRadiusM), regimeOf(1.5 * 6.371e6)]).toEqual([
        "disc",
        "mesh",
      ]);
    });

    it("leaves one under the 3 px switch a point, with no sources", () => {
      const { hosts } = scene(1e8, 0);
      const airBody = bodyAt("0200080020000000.0300", vec3(0, 0, -atDiameterPx(2)));
      const plan = planLitBodies(
        [airBody],
        hosts,
        {
          ...OPTIONS,
          depthBodyShellRadiiM: new Map([[airBody.id, airBody.figure.equatorialRadiusM]]),
        },
        new Map(),
      );
      expect([plan.regimes.get(airBody.id), plan.sources.has(airBody.id)]).toEqual([
        "point",
        false,
      ]);
    });

    it("keeps the regimes independent of the bodies' order, and a mesh the disc side at 2.75 px", () => {
      const { hosts } = scene(1e8, 0);
      // Just above the 2.7 px the hysteresis holds a disc's side down to.
      const airBody = bodyAt("0200080020000000.0300", vec3(0, 0, -atDiameterPx(2.75)));
      const other = bodyAt("0200080020000000.0301", vec3(3e9, 0, -atDiameterPx(40)));
      const options = {
        ...OPTIONS,
        depthBodyShellRadiiM: new Map([[airBody.id, airBody.figure.equatorialRadiusM]]),
      };
      const previous = new Map<BodyIdHex, LitRegime>([
        [airBody.id, "mesh"],
        [other.id, "disc"],
      ]);
      const one = planLitBodies([airBody, other], hosts, options, previous);
      const two = planLitBodies([other, airBody], hosts, options, previous);
      expect(one.regimes.get(airBody.id)).toBe("mesh");
      expect(new Map(one.regimes)).toEqual(new Map(two.regimes));
    });

    it("changes nothing in a frame that draws no atmosphere", () => {
      const { body, hosts } = scene(atDiameterPx(40), 30);
      const previous = new Map<BodyIdHex, LitRegime>([[body.id, "disc"]]);
      const without = planLitBodies([body], hosts, OPTIONS, previous);
      const empty = planLitBodies(
        [body],
        hosts,
        { ...OPTIONS, depthBodyShellRadiiM: new Map() },
        previous,
      );
      expect(empty).toEqual(without);
    });
  });

  describe("a body drawn by its disc table beyond 10⁹ m (R08.T16.b)", () => {
    /** A body's disc air: a table of one band and slot, its texture a stand-in. */
    const AIR: DiscAir = {
      table: {
        bands: 1,
        slots: 1,
        sunFloor: -0.18,
        values: new Float32Array(DISC_LAYER_VALUES),
      },
      texture: { kind: "texture", name: "disc table" },
      lnBands: [0],
      gravity: null,
    };
    /** A body with air `distanceM` ahead, its air's shell given as a frame that draws its air does. */
    function airPlan(
      distanceM: number,
      options: Partial<BodyFrameOptions>,
      body: Partial<LitBodyInput> = {},
    ): { readonly plan: BodyFramePlan; readonly id: BodyIdHex } {
      const radiusM = 6e7;
      const { body: lit, hosts } = scene(distanceM, 30, {
        figure: { equatorialRadiusM: radiusM, polarRadiusM: radiusM, pole: null },
        air: AIR,
        ...body,
      });
      const plan = planLitBodies(
        [lit],
        hosts,
        { ...OPTIONS, depthBodyShellRadiiM: new Map([[lit.id, 1.01 * radiusM]]), ...options },
        new Map([[lit.id, "disc"]]),
      );
      return { plan, id: lit.id };
    }

    it("draws it as a disc whose record carries its air past 1.1 × 10⁹ m, and names it tabled", () => {
      const { plan, id } = airPlan(1.2e9, { drawsAir: true });
      expect([plan.regimes.get(id), plan.discs[0]?.air, [...plan.tabled]]).toEqual([
        "disc",
        AIR,
        [id],
      ]);
      // A body drawn by its table is not drawn as a mesh for its air: none of it is meshed.
      expect(plan.meshes).toHaveLength(0);
    });

    it("keeps its full passes inside 1.1 × 10⁹ m until it was tabled, and then to 0.9 × 10⁹ m", () => {
      const tabled = (distanceM: number, was: boolean): boolean =>
        airPlan(distanceM, {
          drawsAir: true,
          previousTabled: was ? new Set([aLitBody().body]) : new Set(),
        }).plan.tabled.size > 0;
      expect([tabled(1.05e9, false), tabled(1.15e9, false)]).toEqual([false, true]);
      expect([tabled(0.95e9, true), tabled(0.85e9, true)]).toEqual([true, false]);
      const inside = airPlan(1.05e9, { drawsAir: true });
      expect([inside.plan.regimes.get(inside.id), inside.plan.discs[0]?.air]).toEqual([
        "mesh",
        undefined,
      ]);
    });

    it("keeps its full passes while the air forms are not prepared", () => {
      const { plan, id } = airPlan(1.2e9, {});
      expect([plan.regimes.get(id), plan.discs[0]?.air, plan.tabled.size]).toEqual([
        "mesh",
        undefined,
        0,
      ]);
    });

    it("gives a record drawn by its table its emission beside its air (R08.T18.b)", () => {
      const field = surfaceTemperatureFieldOf(lavaWorldSurface());
      const { plan } = airPlan(1.2e9, { drawsAir: true }, { thermal: field });
      expect([plan.discs[0]?.air, plan.discs[0]?.emission === undefined]).toEqual([AIR, false]);
      // Inside the boundary the same body's record carries its emission and no air.
      const inside = airPlan(1.05e9, { drawsAir: true }, { thermal: field }).plan.discs[0];
      expect([inside?.air, inside?.emission === undefined]).toEqual([undefined, false]);
    });
  });

  describe("a disc beneath a gas envelope's air (R08.T16.a.2 and R08.T16.b.2)", () => {
    const RADIUS_M = 6e7;
    /** Its ground: the medium's datum under the full passes, its table's figure above it. */
    const GROUND: DiscGround = {
      figure: { equatorialRadiusM: 5.9e7, polarRadiusM: 5.5e7 },
      tableFigure: { equatorialRadiusM: 5.95e7, polarRadiusM: 5.6e7 },
    };
    /** Its disc air: a table of one band and slot, its texture a stand-in. */
    const AIR: DiscAir = {
      table: { bands: 1, slots: 1, sunFloor: -0.18, values: new Float32Array(DISC_LAYER_VALUES) },
      texture: { kind: "texture", name: "disc table" },
      lnBands: [0],
      gravity: null,
    };
    /**
     * The body `distanceM` ahead, its air and disc table drawn, with or without its ground, on its
     * own figure of {@link RADIUS_M} or `figure`, beside `others`.
     */
    function groundPlan(
      distanceM: number,
      ground: DiscGround | null,
      options: Partial<BodyFrameOptions> = {},
      figure: SpheroidFigure = { equatorialRadiusM: RADIUS_M, polarRadiusM: RADIUS_M },
      others: ReadonlyArray<LitBodyInput> = [],
    ): { readonly plan: BodyFramePlan; readonly body: LitBodyInput } {
      const { body, hosts } = scene(distanceM, 30, {
        figure: { ...figure, pole: null },
        air: AIR,
        ...(ground === null ? {} : { ground }),
      });
      const plan = planLitBodies(
        [body, ...others],
        hosts,
        { ...OPTIONS, depthBodyShellRadiiM: new Map([[body.id, 1.01 * RADIUS_M]]), ...options },
        new Map([[body.id, "disc"]]),
      );
      return { plan, body };
    }

    it("draws its disc and mesh black on its ground's figure under the full passes", () => {
      const distanceM = 5e8;
      const { plan } = groundPlan(distanceM, GROUND);
      const record = plan.discs[0];
      const law = plan.laws[record?.tableRows[0] ?? -1];
      expect([
        record?.radiusOverDistance,
        record?.polarOverEquatorial,
        record?.surface.kind,
        law?.a,
        plan.meshes[0]?.mesh.figure,
      ]).toEqual([
        5.9e7 / distanceM,
        5.5e7 / 5.9e7,
        "uniform",
        [0, 0, 0],
        { ...GROUND.figure, pole: null },
      ]);
      // Its mesh and its limb's depths are those of a body whose own figure the ground's is.
      expect(plan.meshes).toEqual(groundPlan(distanceM, null, {}, GROUND.figure).plan.meshes);
    });

    it("draws it by its table on the table's figure, past the boundary", () => {
      const distanceM = 1.2e9;
      const { plan } = groundPlan(distanceM, GROUND, { drawsAir: true });
      expect([plan.tabled.size, plan.discs[0]?.radiusOverDistance, plan.meshes]).toEqual([
        1,
        5.95e7 / distanceM,
        [],
      ]);
    });

    it("keeps its point's flux and its regime on its own figure and photometry", () => {
      const far = (ground: DiscGround | null): BodyFramePlan => groundPlan(2e12, ground).plan;
      expect(far(GROUND).regimes).toEqual(far(null).regimes);
      expect(pointSprites(far(GROUND))).toEqual(pointSprites(far(null)));
      expect(pointSprites(far(GROUND))).toHaveLength(1);
    });

    it("keeps the planetshine it gives and the eclipse it casts on a moon behind it", () => {
      const distanceM = 5e8;
      // A moon behind the giant from its star, a little off its shadow's axis, in the view.
      const moon: LitBodyInput = {
        ...scene(distanceM, 30).body,
        id: "0200080020000000.0402",
        centreM: vec3(-1e8, 2e7, -distanceM - 1.73e8),
        figure: { equatorialRadiusM: 2e6, polarRadiusM: 2e6, pole: null },
      };
      const moonRecord = (ground: DiscGround | null): DiscRecord | undefined =>
        groundPlan(distanceM, ground, {}, undefined, [moon]).plan.discs.find(
          (record) => record.body === moon.id,
        );
      const grounded = moonRecord(GROUND);
      const own = moonRecord(null);
      expect([grounded?.occluders, grounded?.secondaries]).toEqual([
        own?.occluders,
        own?.secondaries,
      ]);
      expect([grounded?.occluders.length, grounded?.secondaries.length]).toEqual([1, 1]);
    });
  });

  it("does not draw a body seen from inside it", () => {
    const { body, hosts } = scene(1e6, 0);
    const plan = planLitBodies([body], hosts, OPTIONS, new Map());
    expect(plan.discs).toHaveLength(0);
  });

  /** A Saturn-like f = 0.098 figure about +z, m. */
  const SATURN_LIKE = {
    equatorialRadiusM: 6.0268e7,
    polarRadiusM: 6.0268e7 * (1 - 0.098),
    pole: vec3(0, 0, 1),
  };

  it("draws an oblate body from 4 km over its pole, within its equatorial sphere, and none from 4 km beneath it (fix-mac-batch-tools)", () => {
    // 4 km over the pole stands 5,900 km within the equatorial sphere.
    const discsAt = (distanceM: number): number => {
      const { body, hosts } = scene(distanceM, 0, { figure: SATURN_LIKE });
      return planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]])).discs.length;
    };
    expect([
      discsAt(SATURN_LIKE.polarRadiusM + 4_000),
      discsAt(SATURN_LIKE.polarRadiusM - 4_000),
    ]).toEqual([1, 0]);
  });

  it("finds the camera within a figure by its spheroid, not its equatorial sphere", () => {
    const { polarRadiusM: c, equatorialRadiusM: a, pole } = SATURN_LIKE;
    expect([
      insideFigure(vec3(0, 0, -(c + 4_000)), SATURN_LIKE, pole),
      insideFigure(vec3(0, 0, -(c - 4_000)), SATURN_LIKE, pole),
      insideFigure(vec3(-(a + 4_000), 0, 0), SATURN_LIKE, pole),
      insideFigure(vec3(-(a - 4_000), 0, 0), SATURN_LIKE, pole),
    ]).toEqual([false, true, false, true]);
  });

  it("draws no disc wholly off the view, beside the camera or behind it, and keeps its regime", () => {
    // PHASE TEST's full planet stands 90° off the axis, across the camera's plane, where its
    // rectangle was the whole view: two draws over every pixel for none of its own.
    const { body, hosts } = scene(2e8, 0);
    const placed = (id: string, centreM: Vec3): LitBodyInput => ({
      ...body,
      id,
      centreM,
    });
    const beside = placed("0200080020000000.0401", vec3(2e8, 0, 0));
    const behind = placed("0200080020000000.0402", vec3(0, 3e7, 2e8));
    const plan = planLitBodies(
      [body, beside, behind],
      hosts,
      OPTIONS,
      new Map([body, beside, behind].map((each) => [each.id, "disc" as const])),
    );
    expect(plan.discs.map((record) => record.body)).toEqual([body.id]);
    expect(plan.steps.filter((step) => step.kind === "disc")).toHaveLength(1);
    expect(plan.regimes.get(beside.id)).toBe("disc");
    expect(plan.regimes.get(behind.id)).toBe("disc");
  });
});

/** Values as the shader reads them, rounded to `f32`. */
function f32(values: ReadonlyArray<number>): number[] {
  return values.map((v) => Math.fround(v));
}

describe("the records", () => {
  it("gives a ringed body's record its ring in units of its own a, and a body without none (R11.T9.a)", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 0);
    const a = body.figure.equatorialRadiusM;
    const ring = aViewRing(body.id, 1.2 * a, 2.3 * a, vec3(0, 0, 1));
    const ringed: LitBodyInput = {
      ...body,
      ring: { profile: ringProfile(ring), normal: ring.normal },
    };
    const [withRing] = planLitBodies([ringed], hosts, OPTIONS, new Map([[body.id, "disc"]])).discs;
    const [without] = planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]])).discs;
    expect(withRing?.ring).toEqual(ringShadowRecordOf(ringProfile(ring), ring.normal, a));
    expect(withRing?.ring?.innerOverA).toBeCloseTo(1.2, 12);
    expect(without?.ring).toBeUndefined();
  });

  it("packs DISC_ROWS rows per disc with the law, the lights, the annuli and the occluders where the shader reads them", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 0);
    const second: PlacedLight = {
      disc: aHostDisc({ star: 1, absoluteV: 6 }),
      centreM: vec3(-AU_M, 0, 0),
    };
    const star = hosts[0]?.centreM ?? vec3(0, 0, 0);
    const towards = normalise(sub(star, body.centreM));
    const moon: LitBodyInput = {
      ...body,
      id: "0200080020000000.0301",
      centreM: add(body.centreM, scale(towards, 3.844e8)),
      figure: { equatorialRadiusM: 1.737e6, polarRadiusM: 1.737e6, pole: null },
    };
    const plan = planLitBodies(
      [body, moon],
      [...hosts, second],
      OPTIONS,
      new Map([[body.id, "disc"]]),
    );
    const record = plan.discs.find((r) => r.radiusOverDistance > 1e-3);
    if (record === undefined) {
      throw new Error("no planet disc");
    }
    const packed = packDiscRecords([record]);
    expect(packed).toHaveLength(DISC_ROWS * 4);
    const row = (i: number): number[] => Array.from(packed.subarray(4 * i, 4 * i + 4));
    const law = body.photometry.law;
    // Row 3: samples, lights, occluders; row 4: A and L; row 5: table row, K, exposure ÷ π.
    expect(row(3)).toEqual([1, 4, 2, 1]);
    expect(row(4)).toEqual(f32([...law.a, law.lommelSeeligerShare]));
    expect(row(5)).toEqual(f32([0, 4, EXPOSURE / Math.PI, 0]));
    // Light 0 at row 6: its direction and distance ÷ a; its illuminance and radius ÷ a.
    const light = record.lights[0];
    expect(row(6)).toEqual(
      f32([
        light?.direction.x ?? 0,
        light?.direction.y ?? 0,
        light?.direction.z ?? 0,
        light?.distance ?? 0,
      ]),
    );
    expect(row(7)).toEqual(f32([...(light?.illuminance ?? [0, 0, 0]), light?.radius ?? 0]));
    // Light 1 at row 14; its red annuli's outer edges end at the limb.
    expect(row(14)[3]).toBe(Math.fround(record.lights[1]?.distance ?? 0));
    expect(row(16)[3]).toBe(1);
    // Occluder 0 at row 22: its centre from the body's ÷ a, and its radius ÷ a.
    const occluder = record.occluders[0];
    expect(row(22)).toEqual(
      f32([
        occluder?.centre.x ?? 0,
        occluder?.centre.y ?? 0,
        occluder?.centre.z ?? 0,
        1.737e6 / 6.371e6,
      ]),
    );
  });

  // The cells by size (T8.c, decision-r07-small-disc-cost): 8 × 8 under 4 px, 4 × 4 to 32 px.
  for (const [px, cells] of [
    [3.5, 8],
    [13, 4],
  ] as const) {
    it(`packs a ${String(px)} px disc's ${String(cells)} × ${String(cells)} cells in every pixel in row 3`, () => {
      const { body, hosts } = scene(6.371e6 / Math.sin(px / 2 / PX_PER_RAD), 0);
      const plan = planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]]));
      const record = plan.discs[0];
      if (record === undefined) {
        throw new Error("no disc");
      }
      // Row 3's x and y: the cells per axis inside and on the limb.
      expect(Array.from(packDiscRecords([record]).subarray(12, 14))).toEqual([cells, cells]);
    });
  }

  it("orders a host's annuli r, g, b from R06's B, V, R laws", () => {
    const disc = aHostDisc({
      limb: [
        { c: 0.846, alpha: 0.83 },
        // Maxted 2018's Sun in V, whose α only happens to resemble 1 ÷ √2.
        // oxlint-disable-next-line approx-constant
        { c: 0.771, alpha: 0.707 },
        { c: 0.712, alpha: 0.625 },
      ],
    });
    const [r, , b] = hostAnnuli(disc, 4);
    // The bluer law darkens more, so its innermost annulus is the brighter share of its flux.
    expect(b.flux[0] ?? 0).toBeGreaterThan(r.flux[0] ?? 0);
  });

  it("plans each frame of a scene that makes its host anew with the first frame's annuli", () => {
    // `scene` makes its host disc anew on each call, as a frame of such a scene does.
    const frameAnnuli = () => {
      const { body, hosts } = scene(6.371e6 / Math.sin(40 / PX_PER_RAD), 0);
      const plan = planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]]));
      const annuli = plan.discs[0]?.lights[0]?.annuli;
      if (annuli === undefined) {
        throw new Error("no lit disc");
      }
      return annuli;
    };
    expect(frameAnnuli()).toBe(frameAnnuli());
  });
});

describe("an eclipse", () => {
  // A Moon-sized body 3 px across, full, in the penumbra of an Earth-sized body 3.844 × 10⁸ m
  // towards the Sun and 6.5 × 10⁶ m to the side (umbra 4.6 × 10⁶ m, penumbra 8.2 × 10⁶ m there).
  const moonRadius = 1.737e6;
  const { body, hosts } = scene(moonRadius / Math.sin(1.5 / PX_PER_RAD), 0, {
    figure: { equatorialRadiusM: moonRadius, polarRadiusM: moonRadius, pole: null },
  });
  const star = hosts[0]?.centreM ?? vec3(0, 0, 0);
  const towards = normalise(sub(star, body.centreM));
  const earth: LitBodyInput = {
    ...body,
    id: "0200080020000000.0302",
    centreM: add(add(body.centreM, scale(towards, 3.844e8)), vec3(6.5e6, 0, 0)),
    figure: { equatorialRadiusM: 6.371e6, polarRadiusM: 6.371e6, pole: null },
  };
  const occluder = { id: earth.id, centreM: earth.centreM, radiusM: 6.371e6 };

  it("darkens the disc in the penumbra", () => {
    const shadowed = discFlux(body, hosts, [earth])[1];
    const free = discFlux(body, hosts)[1];
    expect(shadowed / free).toBeLessThan(0.9);
    expect(shadowed / free).toBeGreaterThan(0.05);
  });

  it("darkens the disc and the point alike, to 1%", () => {
    // The point takes the eclipse over its disc (T10.b); from its centre it was 2% off.
    const disc = discFlux(body, hosts, [earth])[1] / discFlux(body, hosts)[1];
    const point =
      pointFlux(body, hosts, [occluder], DISC_ANNULI_HIGH)[1] /
      pointFlux(body, hosts, [], DISC_ANNULI_HIGH)[1];
    expect(Math.abs(disc / point - 1)).toBeLessThan(0.01);
  });

  it("darkens a lunar law under McEwen's L(α) on the disc and the point alike at 60°, to 1%", () => {
    // R10.T10.b: the point's eclipse takes the law's L(α) at its phase, as the disc's pixels do.
    const moon = {
      ...PROVISIONAL_PHOTOMETRY,
      law: lawFor([0.12, 0.12, 0.12], [0.6, 0.6, 0.6], "moon"),
    };
    expect(moon.law.lommelSeeligerCurve).toBe("mcewen-1996");
    const lit = scene(moonRadius / Math.sin(1.5 / PX_PER_RAD), 60, {
      figure: body.figure,
      photometry: moon,
    });
    const sun = lit.hosts[0]?.centreM ?? vec3(0, 0, 0);
    const toSun = normalise(sub(sun, lit.body.centreM));
    const shadowing: LitBodyInput = {
      ...earth,
      centreM: add(add(lit.body.centreM, scale(toSun, 3.844e8)), vec3(0, 6.5e6, 0)),
    };
    const blocker = { id: shadowing.id, centreM: shadowing.centreM, radiusM: 6.371e6 };
    const disc = discFlux(lit.body, lit.hosts, [shadowing])[1] / discFlux(lit.body, lit.hosts)[1];
    const point =
      pointFlux(lit.body, lit.hosts, [blocker], DISC_ANNULI_HIGH)[1] /
      pointFlux(lit.body, lit.hosts, [], DISC_ANNULI_HIGH)[1];
    expect(disc).toBeLessThan(0.9);
    expect(Math.abs(disc / point - 1)).toBeLessThan(0.01);
  });

  it("leaves no light inside the umbra, and ignores an occluder beyond the star", () => {
    // The starlight only: the occluder's planetshine is its own term. Exactly at new phase it gives
    // about 10⁻²³ lx through the rounding of sin π (T11's own test bounds a neighbour at new
    // phase), and full beyond the star some 10⁻¹⁰ of the sunlight.
    const starlight = { ...OPTIONS, planetshine: 0 };
    const umbral: LitBodyInput = {
      ...earth,
      centreM: add(body.centreM, scale(towards, 3.844e8)),
    };
    expect(discFlux(body, hosts, [umbral], starlight)[1]).toBe(0);
    const beyond: LitBodyInput = {
      ...earth,
      centreM: add(body.centreM, scale(towards, 2 * AU_M)),
    };
    expect(discFlux(body, hosts, [beyond], starlight)[1]).toBeCloseTo(
      discFlux(body, hosts, [], starlight)[1],
      12,
    );
  });
});

describe("a body's eclipse over its disc (T10.b)", () => {
  /**
   * Jupiter's semi-major axis, Io's about it and Io's radius, m (NASA GSFC, the Jupiter and Jovian
   * Satellite Fact Sheets).
   */
  const jupiterOrbitM = 7.78479e11;
  const ioOrbitM = 4.218e8;
  const ioRadiusM = 1.8215e6;
  const jupiterFigure = {
    equatorialRadiusM: 7.1492e7,
    polarRadiusM: 6.6854e7,
    pole: vec3(0, 1, 0),
  };

  it("keeps a point Jupiter 99.9% of its light in Io's central shadow transit, where its centre gave 0", () => {
    // Jupiter from Earth at opposition, 5° of phase, Io on the Sun's line to Jupiter's centre.
    const sunward = vec3(Math.sin(5 * RAD), 0, Math.cos(5 * RAD));
    const jupiter: LitBodyInput = {
      id: "0200080020000000.0005",
      centreM: vec3(0, 0, -(jupiterOrbitM - AU_M)),
      figure: jupiterFigure,
      photometry: planetPhotometry("Jupiter"),
      lighting: undefined,
    };
    const hosts: PlacedLight[] = [
      { disc: aHostDisc(), centreM: add(jupiter.centreM, scale(sunward, jupiterOrbitM)) },
    ];
    const io = {
      id: "0200080020000000.0501",
      centreM: add(jupiter.centreM, scale(sunward, ioOrbitM)),
      radiusM: ioRadiusM,
    };
    const clear = pointFlux(jupiter, hosts, [], DISC_ANNULI_HIGH);
    const eclipsed = pointFlux(jupiter, hosts, [io], DISC_ANNULI_HIGH);
    // The share Io's shadow takes, 1.5 (R_Io ÷ √(a c))² (1 + x ÷ d)², is 0.104%: the ruling's
    // "at most 0.10%" (decision-r07-earth-albedo, Q2), so 99.896% is kept.
    const share =
      1.5 *
      (ioRadiusM / Math.sqrt(7.1492e7 * 6.6854e7)) ** 2 *
      (1 + ioOrbitM / (jupiterOrbitM - ioOrbitM)) ** 2;
    for (const c of [0, 1, 2] as const) {
      expect(eclipsed[c] / clear[c]).toBeGreaterThan(0.9989);
      expect(eclipsed[c] / clear[c]).toBeLessThan(1);
      expect(Math.abs(1 - eclipsed[c] / clear[c] - share)).toBeLessThan(0.01 * share);
    }
  });

  /**
   * An Io-like moon `px` across, lit at phase `phaseDeg` by a Sun 5.2 au off, and a Jupiter-sized
   * occluder 4.218 × 10⁸ m sunward whose shadow axis passes `axisM` from its centre.
   */
  function ingress(
    px: number,
    phaseDeg: number,
    axisM: number,
    photometry: LitBodyInput["photometry"],
  ): {
    readonly body: LitBodyInput;
    readonly hosts: PlacedLight[];
    readonly jupiter: LitBodyInput;
  } {
    const distanceM = ioRadiusM / Math.sin(px / 2 / PX_PER_RAD);
    const centreM = vec3(0, 0, -distanceM);
    const sunward = vec3(Math.sin(phaseDeg * RAD), 0, Math.cos(phaseDeg * RAD));
    const across = vec3(0, 1, 0);
    const starM = add(centreM, scale(sunward, jupiterOrbitM + ioOrbitM));
    const body: LitBodyInput = {
      id: "0200080020000000.0501",
      centreM,
      figure: { equatorialRadiusM: ioRadiusM, polarRadiusM: ioRadiusM, pole: null },
      photometry,
      lighting: undefined,
    };
    const jupiter: LitBodyInput = {
      id: "0200080020000000.0005",
      centreM: add(
        add(centreM, scale(sunward, ioOrbitM)),
        scale(across, (axisM * jupiterOrbitM) / (jupiterOrbitM + ioOrbitM)),
      ),
      figure: jupiterFigure,
      photometry: planetPhotometry("Jupiter"),
      lighting: undefined,
    };
    return { body, hosts: [{ disc: aHostDisc(), centreM: starM }], jupiter };
  }

  const lunar = photometryFor([0.6, 0.6, 0.6], [0.626, 0.626, 0.626], "moon");
  const starlight = { ...OPTIONS, planetshine: 0 };
  for (const [lawName, photometry] of [
    ["the provisional Lambert law", PROVISIONAL_PHOTOMETRY],
    ["a lunar law", lunar],
  ] as const) {
    it(`draws one flux on the disc and the point at the 3 px switch through an Io-like ingress, to 1%, under ${lawName}`, () => {
      // Jupiter's umbra at Io is 71,154 km in radius and its penumbra 71,908 km: the axis from
      // the last limb's entering the umbra to first contact, at a quarter, half and three quarters.
      let worst = 0;
      for (const phaseDeg of [30, 90]) {
        for (const fraction of [0.25, 0.5, 0.75]) {
          const axisM = 6.9332e7 + fraction * 4.397e6;
          const { body, hosts, jupiter } = ingress(3, phaseDeg, axisM, photometry);
          const occluder = { id: jupiter.id, centreM: jupiter.centreM, radiusM: 7.1492e7 };
          const disc = discFlux(body, hosts, [jupiter], starlight);
          const point = pointFlux(body, hosts, [occluder], DISC_ANNULI_HIGH);
          const free = pointFlux(body, hosts, [], DISC_ANNULI_HIGH);
          // A real ingress: neither clear nor dark.
          expect(point[1] / free[1]).toBeGreaterThan(0.05);
          expect(point[1] / free[1]).toBeLessThan(0.95);
          for (const c of [0, 1, 2] as const) {
            worst = Math.max(worst, Math.abs(disc[c] / point[c] - 1));
          }
        }
      }
      expect(worst).toBeLessThan(0.01);
    });
  }

  // The disc's eclipsed share of its clear flux against the point's `discEclipseVisible`, at the
  // cells each size takes (T8.c, decision-r07-small-disc-cost, G6), 4.01 px standing for 4 px.
  for (const [lawName, photometry] of [
    ["the provisional Lambert law", PROVISIONAL_PHOTOMETRY],
    ["a lunar law", lunar],
  ] as const) {
    for (const px of [4.01, 6, 12, 24]) {
      it(`keeps the disc's eclipsed share within 0.005 of the point's through an Io-like ingress at ${String(px)} px, under ${lawName}`, () => {
        let worst = 0;
        for (const phaseDeg of [30, 90]) {
          for (const fraction of [0.25, 0.5, 0.75]) {
            const axisM = 6.9332e7 + fraction * 4.397e6;
            const { body, hosts, jupiter } = ingress(px, phaseDeg, axisM, photometry);
            const occluder = { id: jupiter.id, centreM: jupiter.centreM, radiusM: 7.1492e7 };
            const disc = discFlux(body, hosts, [jupiter], starlight);
            const clearDisc = discFlux(body, hosts, [], starlight);
            const point = pointFlux(body, hosts, [occluder], DISC_ANNULI_HIGH);
            const clearPoint = pointFlux(body, hosts, [], DISC_ANNULI_HIGH);
            for (const c of [0, 1, 2] as const) {
              worst = Math.max(worst, Math.abs(disc[c] / clearDisc[c] - point[c] / clearPoint[c]));
            }
          }
        }
        expect(worst).toBeLessThan(0.005);
      });
    }
  }
});

describe("a body's lighting frame (T10.a)", () => {
  // The eclipse's Moon, 3 px across, and an Earth drawn far clear of its light.
  const moonRadiusM = 1.737e6;
  const { body, hosts } = scene(moonRadiusM / Math.sin(1.5 / PX_PER_RAD), 0, {
    figure: { equatorialRadiusM: moonRadiusM, polarRadiusM: moonRadiusM, pole: null },
  });
  const star = hosts[0]?.centreM ?? vec3(0, 0, 0);
  const towards = normalise(sub(star, body.centreM));
  const earth: LitBodyInput = {
    ...body,
    id: "0200080020000000.0302",
    centreM: add(add(body.centreM, scale(towards, 3.844e8)), vec3(5e7, 0, 0)),
    figure: { equatorialRadiusM: 6.371e6, polarRadiusM: 6.371e6, pole: null },
  };
  const starlight = { ...OPTIONS, planetshine: 0 };

  /** The body lit at quarter phase by its frame, though the frame's hosts light it full. */
  const quarter = scene(norm(body.centreM), 90);
  const quarterLit: LitBodyInput = {
    ...body,
    lighting: { lights: quarter.hosts, occluders: [] },
  };

  it("lights a point by its frame's stars, not the frame's drawn hosts", () => {
    expect(pointFlux(quarterLit, hosts, [], DISC_ANNULI_HIGH)).toEqual(
      pointFlux(body, quarter.hosts, [], DISC_ANNULI_HIGH),
    );
  });

  it("lights a disc by its frame's stars, not the frame's drawn hosts", () => {
    expect(discFlux(quarterLit, hosts, [], starlight)).toEqual(
      discFlux(body, quarter.hosts, [], starlight),
    );
  });

  /** The light finds the Earth on the Moon's line to the Sun, in front of where it is drawn. */
  const umbral = {
    id: earth.id,
    centreM: add(body.centreM, scale(towards, 3.844e8)),
    radiusM: 6.371e6,
  };
  const shadowed: LitBodyInput = { ...body, lighting: { lights: hosts, occluders: [umbral] } };
  const previous = new Map([[body.id, "disc" as const]]);

  it("eclipses a body by its frame's occluders, not where they are drawn", () => {
    expect(discFlux(body, hosts, [earth], starlight)[1]).toBeGreaterThan(0);
    expect(discFlux(shadowed, hosts, [earth], starlight)[1]).toBe(0);
  });

  it("hands the disc record its frame's occluders, from the body's centre in its radii", () => {
    const plan = planLitBodies([shadowed, earth], hosts, starlight, previous);
    const record = plan.discs.find((each) => each.body === body.id);
    expect(record?.occluders).toEqual([
      {
        centre: scale(sub(umbral.centreM, body.centreM), 1 / moonRadiusM),
        radius: 6.371e6 / moonRadiusM,
      },
    ]);
  });

  it("keeps the painter's order the drawn centres give", () => {
    expect(planLitBodies([shadowed, earth], hosts, starlight, previous).order).toEqual(
      planLitBodies([body, earth], hosts, starlight, previous).order,
    );
  });

  it("keeps the regimes the drawn centres give", () => {
    expect(planLitBodies([shadowed, earth], hosts, starlight, previous).regimes).toEqual(
      planLitBodies([body, earth], hosts, starlight, previous).regimes,
    );
  });
});

describe("planetshine", () => {
  const moonRadius = 1.7374e6;
  const moonFigure = { equatorialRadiusM: moonRadius, polarRadiusM: moonRadius, pole: null };
  /**
   * A body `px` across at solar phase `phaseDeg`, and a neighbour `distanceM` from it on its
   * anti-solar side, so that the neighbour is full from it and lights its night side.
   */
  function shineScene(
    px: number,
    phaseDeg: number,
    neighbourRadiusM: number,
    distanceM: number,
    body: Partial<LitBodyInput> = {},
  ): {
    readonly body: LitBodyInput;
    readonly neighbour: LitBodyInput;
    readonly hosts: PlacedLight[];
  } {
    const radius = body.figure?.equatorialRadiusM ?? moonRadius;
    const placed = scene(radius / Math.sin(px / 2 / PX_PER_RAD), phaseDeg, {
      figure: moonFigure,
      ...body,
    });
    const star = placed.hosts[0]?.centreM ?? vec3(0, 0, 0);
    const towards = normalise(sub(star, placed.body.centreM));
    const neighbour: LitBodyInput = {
      id: "0200080020000000.0003",
      centreM: add(placed.body.centreM, scale(towards, -distanceM)),
      figure: {
        equatorialRadiusM: neighbourRadiusM,
        polarRadiusM: neighbourRadiusM,
        pole: null,
      },
      photometry: planetPhotometry("Earth"),
      lighting: undefined,
    };
    return { ...placed, neighbour };
  }

  const lunar = photometryFor([0.12, 0.12, 0.12], [0.626, 0.626, 0.626], "moon");
  const pairs = [
    ["Earth from the Moon", 6.371e6, 3.844e8],
    ["Jupiter from Io", 6.9911e7, 4.218e8],
  ] as const;
  for (const [pair, neighbourRadiusM, distanceM] of pairs) {
    for (const [lawName, photometry] of [
      ["the provisional Lambert law", PROVISIONAL_PHOTOMETRY],
      ["a lunar law", lunar],
    ] as const) {
      it(`draws one flux on the disc and the point at the 3 px switch, to 1%, for ${pair} under ${lawName}`, () => {
        let worst = 0;
        for (const phaseDeg of [90, 150]) {
          const { body, neighbour, hosts } = shineScene(3, phaseDeg, neighbourRadiusM, distanceM, {
            photometry,
          });
          const secondaries = planetshineSources(
            body,
            litNeighbours([body, neighbour], hosts, DISC_ANNULI_HIGH),
            2,
          );
          expect(secondaries).toHaveLength(1);
          const disc = discFlux(body, hosts, [neighbour]);
          const point = pointFlux(body, hosts, [], DISC_ANNULI_HIGH, secondaries);
          for (const c of [0, 1, 2] as const) {
            worst = Math.max(worst, Math.abs(disc[c] / point[c] - 1));
          }
        }
        expect(worst).toBeLessThan(0.01);
      });
    }
  }

  it("lights the night side, which the meter keeps unlit", () => {
    const { body, neighbour, hosts } = shineScene(40, 150, 6.371e6, 3.844e8);
    const nightOf = (others: ReadonlyArray<LitBodyInput>) => {
      const plan = planLitBodies([body, ...others], hosts, OPTIONS, new Map([[body.id, "disc"]]));
      const record = plan.discs.find((each) => each.body === body.id);
      if (record === undefined) {
        throw new Error("no disc");
      }
      return rasteriseDisc(record, CAMERA, VIEWPORT).filter(
        (p) => p.draw === "interior" && p.meterClass === METER_CLASS.unlitBody,
      );
    };
    const dark = nightOf([]);
    const shone = nightOf([neighbour]);
    expect(dark.length).toBeGreaterThan(100);
    expect(dark.every((p) => p.rgb.every((v) => v === 0))).toBe(true);
    // The same pixels stay unlit for the meter, and earthshine lights every one of them.
    expect(shone.map((p) => [p.xPx, p.yPx])).toEqual(dark.map((p) => [p.xPx, p.yPx]));
    expect(shone.every((p) => p.rgb.every((v) => v > 0))).toBe(true);
  });

  it("matches the law at a night-side point lit by the neighbour alone", () => {
    // 40 px across at 150° under a lunar law: the pixel at the disc's centre sees only earthshine,
    // near full Earth.
    const { body, neighbour, hosts } = shineScene(40, 150, 6.371e6, 3.844e8, {
      photometry: lunar,
    });
    const plan = planLitBodies([body, neighbour], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    const record = plan.discs.find((each) => each.body === body.id);
    const source = planetshineSources(
      body,
      litNeighbours([body, neighbour], hosts, DISC_ANNULI_HIGH),
      2,
    )[0];
    if (record === undefined || source === undefined) {
      throw new Error("no disc or no source");
    }
    const x = VIEWPORT.widthPx / 2;
    const y = VIEWPORT.heightPx / 2;
    const pixel = rasteriseDisc(record, CAMERA, VIEWPORT).find(
      (p) => p.xPx === x && p.yPx === y && p.draw === "interior",
    );
    // The point the centre ray meets, its normal, and the law at it in f64.
    const ray = viewRay(x + 0.5, y + 0.5, CAMERA, VIEWPORT);
    const centre = body.centreM;
    const along = dot(ray, centre);
    const hit = scale(
      ray,
      along - Math.sqrt(along * along - dot(centre, centre) + moonRadius ** 2),
    );
    const normal = normalise(sub(hit, centre));
    const toSource = sub(add(centre, scale(source.direction, source.distanceM)), hit);
    const towards = normalise(toSource);
    const mu0 = dot(normal, towards);
    const mu = -dot(normal, ray);
    const alpha = Math.acos(-dot(towards, ray));
    const near = source.distanceM / norm(toSource);
    // Earth wholly above the point's horizon, so its irradiance factor is μ₀.
    expect(mu0).toBeGreaterThan(Math.sin(source.angularRadiusRad) * 2);
    const reflectance = brdf(body.photometry.law, mu0, mu, alpha);
    for (const c of [0, 1, 2] as const) {
      const expected = source.illuminance[c] * near * near * (EXPOSURE / Math.PI) * reflectance[c];
      expect(Math.abs((pixel?.rgb[c] ?? 0) / expected - 1)).toBeLessThan(1e-6);
    }
  });

  it("takes two neighbours on the high setting and one on the low", () => {
    const { body, neighbour, hosts } = shineScene(40, 150, 6.371e6, 3.844e8);
    const second: LitBodyInput = {
      ...neighbour,
      id: "0200080020000000.0004",
      centreM: add(neighbour.centreM, vec3(0, 2e8, 0)),
    };
    const third: LitBodyInput = {
      ...neighbour,
      id: "0200080020000000.0005",
      centreM: add(neighbour.centreM, vec3(0, -4e8, 0)),
    };
    const count = (planetshine: number): number => {
      const plan = planLitBodies(
        [body, neighbour, second, third],
        hosts,
        { ...OPTIONS, planetshine },
        new Map([[body.id, "disc"]]),
      );
      return plan.discs.find((each) => each.body === body.id)?.secondaries.length ?? -1;
    };
    expect(count(PLANETSHINE_SOURCES_HIGH)).toBe(2);
    expect(count(PLANETSHINE_SOURCES_LOW)).toBe(1);
  });

  it("packs its sources after the classes, where the shader reads them", () => {
    const { body, neighbour, hosts } = shineScene(40, 150, 6.371e6, 3.844e8);
    const plan = planLitBodies([body, neighbour], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    const record = plan.discs.find((each) => each.body === body.id);
    const source = record?.secondaries[0];
    if (record === undefined || source === undefined) {
      throw new Error("no disc or no source");
    }
    expect(source.distance).toBeCloseTo(3.844e8 / moonRadius, 6);
    expect(source.radius).toBeCloseTo(6.371e6 / moonRadius, 9);
    const packed = packDiscRecords([record]);
    expect(packed).toHaveLength(DISC_ROWS * 4);
    const row = (i: number): number[] => Array.from(packed.subarray(4 * i, 4 * i + 4));
    expect(row(46)).toEqual([1, 0, 0, 0]);
    expect(row(47)).toEqual(
      f32([source.direction.x, source.direction.y, source.direction.z, source.distance]),
    );
    expect(row(48)).toEqual(f32([...source.illuminance, source.radius]));
    expect(row(49)).toEqual([0, 0, 0, 0]);
    expect(row(50)).toEqual([0, 0, 0, 0]);
  });
});

/** A stand-in for one of a body's atmosphere tables (R08.T9.b). */
function air(name: string): TextureHandle {
  return { kind: "texture", name: `air ${name}` };
}

describe("the renderer", () => {
  /** A plan of two discs and a point between them, and another point after. */
  function planOf(count = 2): ReturnType<typeof planLitBodies> {
    const { body, hosts } = scene(6.371e6 / Math.sin(20 / PX_PER_RAD), 30);
    const bodies: LitBodyInput[] = [];
    for (let i = 0; i < count; i += 1) {
      bodies.push({
        ...body,
        id: `0200080020000000.${(0x100 + i).toString(16).padStart(4, "0")}`,
        centreM: vec3((i - count / 2) * 2e7, 0, body.centreM.z * (1 + i * 0.5)),
      });
    }
    // Two small bodies as points: one beyond every disc, one nearer than all of them.
    const point = (z: number, id: string): LitBodyInput => ({
      ...body,
      id,
      centreM: vec3(0, 0, z),
      figure: { equatorialRadiusM: 1e3, polarRadiusM: 1e3, pole: null },
    });
    return planLitBodies(
      [...bodies, point(-1e13, "0200080020000000.0900"), point(-5e8, "0200080020000000.0901")],
      hosts,
      OPTIONS,
      new Map(bodies.map((b) => [b.id, "disc" as const])),
    );
  }

  it("draws each disc as its interior then its limb, and each run of points once", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = planOf();
    const hostDraw = renderer.draws(planOf())[0];
    if (hostDraw === undefined) {
      throw new Error("no draw");
    }
    const host: DrawItem = { ...hostDraw, material: { kind: "material", name: "sky:hostDisc" } };
    const draws = renderer.draws(plan, new Map([[0, [host]]]));
    const kinds = draws.map((draw) =>
      draw.material.name.startsWith("bodies:disc")
        ? `${draw.material.name} ${String(draw.uniforms["edgePass"]?.[0])}`
        : draw.material.name === "sky:hostDisc"
          ? "host"
          : `points ${String(draw.instanceCount)}`,
    );
    const expected = plan.steps.flatMap((step) => {
      let names: string[];
      switch (step.kind) {
        case "disc":
          names = ["bodies:disc 0", "bodies:discLimb 1"];
          break;
        case "host":
          names = ["host"];
          break;
        case "points":
          names = [`points ${String(step.sprites.length)}`];
          break;
        case "limb":
          names = ["bodies:discLimb 1"];
          break;
      }
      return names;
    });
    expect(kinds).toEqual(expected);
    expect(plan.steps.map((step) => step.kind)).toEqual([
      "points",
      "host",
      "disc",
      "disc",
      "points",
    ]);
    renderer.dispose();
  });

  it("binds a body's atmosphere tables to its disc draws, and the defaults to a body without one (R08.T9.b)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const tables: SurfaceLightingTables = {
      body: air("body"),
      transmittance: air("transmittance"),
      absorberColumns: air("columns"),
      absorberPressureColumns: air("pressure columns"),
      lastAbsorberPressureColumn: air("last pressure column"),
      absorberCurves: air("curves"),
      irradiance: air("irradiance"),
      belowDeck: air("below deck"),
      sourceTransmittance: air("sources' transmittance"),
    };
    const plain = planOf();
    const first = plain.discs[0];
    if (first === undefined) {
      throw new Error("the plan has discs");
    }
    // The first disc's body has an atmosphere, the second none.
    const plan = { ...plain, discs: [{ ...first, atmosphere: tables }, ...plain.discs.slice(1)] };
    const discDraws = renderer.draws(plan).filter((d) => d.material.name.startsWith("bodies:disc"));
    const withAir = discDraws.filter((d) => d.uniforms["disc"]?.[0] === 0);
    const without = discDraws.filter((d) => d.uniforms["disc"]?.[0] === 1);
    expect(withAir).toHaveLength(2);
    expect(without).toHaveLength(2);
    for (const draw of withAir) {
      expect(draw.textures).toMatchObject(surfaceLightingDrawTextures(tables));
    }
    const defaults = without[0]?.textures["atmosphereBody"];
    expect(defaults?.name).toBe("bodies:no atmosphere");
    for (const draw of without) {
      for (const name of Object.keys(surfaceLightingDrawTextures(tables))) {
        expect(draw.textures[name]).toBe(defaults);
      }
    }
    renderer.dispose();
  });

  it("carries a body's atmosphere into its record, whose cells the pass takes since R07.T8.e (R08.T9.b)", () => {
    const { body, hosts } = scene(6.371e6 / Math.sin(10 / PX_PER_RAD), 30);
    const table = air("any");
    const tables: SurfaceLightingTables = {
      body: table,
      transmittance: table,
      absorberColumns: table,
      absorberPressureColumns: table,
      lastAbsorberPressureColumn: table,
      absorberCurves: table,
      irradiance: table,
      belowDeck: table,
      sourceTransmittance: table,
    };
    const regimes = new Map([[body.id, "disc" as const]]);
    const [withAir] = planLitBodies(
      [{ ...body, atmosphere: tables }],
      hosts,
      OPTIONS,
      regimes,
    ).discs;
    const [without] = planLitBodies([body], hosts, OPTIONS, regimes).discs;
    if (withAir === undefined || without === undefined) {
      throw new Error("each plan has its disc");
    }
    expect(withAir.atmosphere).toBe(tables);
    expect("atmosphere" in without).toBe(false);
    // A disc under 32 px: its cells through the pass, with an atmosphere or without, the pass
    // binding its tables (R07.T8.e).
    expect(drawnThroughCells(without)).toBe(true);
    expect(drawnThroughCells(withAir)).toBe(true);
  });

  it("writes the phase table once for the same laws, and grows the disc buffer by doubling", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    renderer.draws(planOf());
    renderer.draws(planOf());
    expect(engine.textureWritten.filter((w) => w.texture === "bodies:phase table")).toHaveLength(1);
    const released: string[] = [];
    engine.onAllocation((event) => {
      if (event.kind === "destroyed") {
        released.push(event.name);
      }
    });
    // Sixteen discs need 16 × 5,088 bytes (DISC_ROWS rows of 16), past the 16,384 two took.
    const many = planOf(16);
    expect(many.discs).toHaveLength(16);
    renderer.draws(many);
    expect(released).toContain("bodies:discs");
    renderer.dispose();
  });

  it("releases the buffers, textures, meshes and materials it made when disposed", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    renderer.draws(planOf());
    const released: string[] = [];
    engine.onAllocation((event) => {
      if (event.kind === "destroyed") {
        released.push(event.name);
      }
    });
    renderer.dispose();
    expect(engine.live.materials).toBe(0);
    expect(released.toSorted()).toEqual(
      [
        "bodies:discs",
        "bodies:sprites 0",
        "bodies:sprites 1",
        "bodies:mesh slots",
        "bodies:mesh instances",
        "bodies:disc cell jobs",
        // R07.T8.g's workgroups' runs of the jobs.
        "bodies:disc cell groups",
        "bodies:disc cell sums",
        "bodies:phase table",
        "bodies:no class map",
        "bodies:no atmosphere",
        // R10.T10.c's mask of no surveyed cell, bound where a mesh body has no survey.
        "bodies:no coverage",
        // R08.T16.b's disc table of zeros, bound where a record carries no air.
        "bodies:no disc table",
        // Plan R14's figures' cluster records (R14.T4.a); their buckets are made at a first cull.
        "bodies:figure cluster records",
        // Its meshes' buffers (plan R11, R11.T10.b): the disc's quad, the figures' patch and their
        // cluster template.
        "bodies:quad:position",
        "bodies:smooth patch:indices",
        "bodies:smooth patch:position",
        "figure clusters:indices",
        "figure clusters:position",
      ].toSorted(),
    );
  });

  it("makes its resources again after a device loss and rewrites the table", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    // One plan before and after the loss: its records must be written again to the new buffers.
    const plan = planOf();
    renderer.draws(plan);
    const materials = engine.counts.materials;
    engine.restore();
    // The disc's two, the sprite's and the mesh regime's, instanced and on the cluster path, and its
    // figure's raster, likewise, and resolve (`figureShading` `screen`).
    expect(engine.counts.materials).toBe(materials + 8);
    const writes = engine.writes.length;
    renderer.draws(plan);
    expect(engine.textureWritten.filter((w) => w.texture === "bodies:phase table")).toHaveLength(2);
    expect(engine.writes.slice(writes).map((w) => w.buffer)).toContain("bodies:discs");
    renderer.dispose();
  });
});

/** A disc draw's corner depths. */
function depthsOf(draw: DrawItem): number[] {
  return Array.from(draw.uniforms["depths"] ?? []);
}

describe("the lean forms (perf-bodies-pass-2)", () => {
  const LEAN = "const LEAN_FORM : bool = true;";
  const FULL = "const LEAN_FORM : bool = false;";

  it("sets bodyDisc.wgsl's lean flag once in a module, and refuses one without it", () => {
    expect(bodyDiscWgsl.split(FULL)).toHaveLength(2);
    const lean = leanSource(BODY_DISC_MATERIALS.interior.fragmentWgsl);
    expect(lean.split(LEAN)).toHaveLength(2);
    expect(lean.split(LEAN).join(FULL)).toBe(BODY_DISC_MATERIALS.interior.fragmentWgsl);
    expect(() => leanSource("fn main() {}")).toThrow(/LEAN_FORM once, found 0/u);
  });

  it("compiles the planetshine and eclipse loops and the ring's shadow out by the flag alone", () => {
    const shade = bodyDiscWgsl.slice(bodyDiscWgsl.indexOf("fn shade("));
    expect(shade).toContain(
      "let occluders = select(min(u32(counts.w), MAX_DISC_OCCLUDERS), 0u, LEAN_FORM);",
    );
    expect(shade).toContain(
      "let secondaries = select(min(u32(disc_row(SECONDARY_COUNT_ROW).x), MAX_DISC_SECONDARIES), 0u, LEAN_FORM);",
    );
    expect(shade).toContain(
      "var ring = vec3f(1.0);\n    if (!LEAN_FORM) {\n      ring = ring_shadow_on_body(q, towards);\n    }",
    );
    expect(shade.match(/ring_shadow_on_body\(/gu)).toHaveLength(1);
  });

  it("makes each lean form from its full form's every binding, uniform and state, its source by the flag", () => {
    const pairs = [
      [BODY_DISC_MATERIALS.interior, BODY_DISC_LEAN_MATERIALS.interior],
      [BODY_DISC_MATERIALS.limb, BODY_DISC_LEAN_MATERIALS.limb],
      [BODY_DISC_EMISSIVE_MATERIALS.interior, BODY_DISC_EMISSIVE_LEAN_MATERIALS.interior],
      [SMOOTH_MESH_MATERIAL, SMOOTH_MESH_LEAN_MATERIAL],
      [SMOOTH_MESH_CLUSTER_MATERIAL, SMOOTH_MESH_LEAN_CLUSTER_MATERIAL],
    ] as const;
    for (const [full, lean] of pairs) {
      const { name: _f, displayName: _fd, vertexWgsl: fv, fragmentWgsl: ff, ...fullRest } = full;
      const { name: _l, displayName: _ld, vertexWgsl: lv, fragmentWgsl: lf, ...leanRest } = lean;
      expect(leanRest).toEqual(fullRest);
      expect([lv, lf]).toEqual([leanSource(fv), leanSource(ff)]);
      expect(lean.name).toContain("Lean");
    }
    expect(BODY_DISC_CELLS_LEAN_KERNEL.reference).toBe(
      leanSource(BODY_DISC_CELLS_KERNEL.reference),
    );
  });

  it("sets each cut's lines alone, and refuses a module without them (perf-bodies-pass-3)", () => {
    const full = BODY_DISC_MATERIALS.interior.fragmentWgsl;
    const lines = [
      ["const UNKEYED_FORM : bool = false;", "const UNKEYED_FORM : bool = true;"],
      ["const UNMATURED_FORM : bool = false;", "const UNMATURED_FORM : bool = true;"],
      ["const MATURITY_TERMS : u32 = 16u;", "const MATURITY_TERMS : u32 = 1u;"],
      ["const MATURED_LAWS : u32 = SURFACE_LAWS;", "const MATURED_LAWS : u32 = 1u;"],
    ] as const;
    for (const [line] of [[FULL], ...lines]) {
      expect(bodyDiscWgsl.split(line)).toHaveLength(2);
    }
    const leanest = leanSource(full, 7);
    // Every line set, and nothing else: setting them back gives the full form.
    let restored = leanest.split(LEAN).join(FULL);
    for (const [fullLine, leanLine] of lines) {
      expect(leanest.split(leanLine)).toHaveLength(2);
      restored = restored.split(leanLine).join(fullLine);
    }
    expect(restored).toBe(full);
    // The edges' cut alone sets its flag alone.
    expect(leanSource(full, 2).split(LEAN)).toHaveLength(1);
    expect(leanSource(full, 2).split(lines[1][0])).toHaveLength(2);
    expect(() => leanSource("fn main() {}", 2)).toThrow(/UNKEYED_FORM once, found 0/u);
    expect(() => leanSource("fn main() {}", 4)).toThrow(/UNMATURED_FORM once, found 0/u);
  });

  it("compiles the edges' shaping and the maturity out by their flags alone (perf-bodies-pass-3)", () => {
    const surfaceAt = bodyDiscWgsl.slice(
      bodyDiscWgsl.indexOf("fn surface_at("),
      bodyDiscWgsl.indexOf("// A normal-map texel holds no normal"),
    );
    expect(surfaceAt).toContain(
      "if (!UNKEYED_FORM) {\n    let edge_weight = 1.0 - disc_row(SECONDARY_COUNT_ROW).w;",
    );
    expect(surfaceAt).toContain("if (UNMATURED_FORM || !body.maturity) {\n    return out;\n  }");
    expect(bodyDiscWgsl.match(/edge_shape_disc\(&out/gu)).toHaveLength(1);
    expect(bodyDiscWgsl).toContain("body.maturity = !UNMATURED_FORM && y_row.w > 0.5;");
    expect(bodyDiscWgsl).toContain("if (!UNKEYED_FORM && classes > 0.0) {");
    expect(bodyDiscWgsl).toContain("b : array<f32, MATURITY_TERMS>,");
    expect(bodyDiscWgsl).toContain("albedo : array<vec3f, MATURED_LAWS>,");
    const shade = bodyDiscWgsl.slice(bodyDiscWgsl.indexOf("fn shade("));
    expect(shade).toContain("var footprint = 0.0;\n  if (!UNKEYED_FORM) {");
  });

  it("names each lean form by its full form and its cuts, and makes it once (perf-bodies-pass-3)", () => {
    expect(
      LEAN_CUTS.map((cuts) => [
        leanFormSpecs("plain", cuts).mesh.name,
        leanFormSpecs("emissive", cuts).resolve.name,
        leanCellKernel("packed", "plain", cuts).name,
      ]),
    ).toEqual([
      [
        "bodies:smoothMeshLean",
        "bodies:figureResolveEmissiveLean",
        "BODY DISC CELLS, packed, lean",
      ],
      [
        "bodies:smoothMeshUnkeyed",
        "bodies:figureResolveEmissiveUnkeyed",
        "BODY DISC CELLS, packed, unkeyed",
      ],
      [
        "bodies:smoothMeshLeanUnkeyed",
        "bodies:figureResolveEmissiveLeanUnkeyed",
        "BODY DISC CELLS, packed, lean, unkeyed",
      ],
      [
        "bodies:smoothMeshUnmatured",
        "bodies:figureResolveEmissiveUnmatured",
        "BODY DISC CELLS, packed, unmatured",
      ],
      [
        "bodies:smoothMeshLeanUnmatured",
        "bodies:figureResolveEmissiveLeanUnmatured",
        "BODY DISC CELLS, packed, lean, unmatured",
      ],
      [
        "bodies:smoothMeshUnkeyedUnmatured",
        "bodies:figureResolveEmissiveUnkeyedUnmatured",
        "BODY DISC CELLS, packed, unkeyed, unmatured",
      ],
      [
        "bodies:smoothMeshLeanUnkeyedUnmatured",
        "bodies:figureResolveEmissiveLeanUnkeyedUnmatured",
        "BODY DISC CELLS, packed, lean, unkeyed, unmatured",
      ],
    ]);
    // perf-bodies-pass-2's forms are the loops' cut's, and each form is made once.
    expect(leanFormSpecs("plain", 1).mesh).toBe(SMOOTH_MESH_LEAN_MATERIAL);
    expect(leanCellKernel("per-cell", "plain", 1)).toBe(BODY_DISC_CELLS_LEAN_KERNEL);
    expect(leanFormSpecs("emissive", 6)).toBe(leanFormSpecs("emissive", 6));
    const { name: _n, vertexWgsl, fragmentWgsl, ...rest } = leanFormSpecs("plain", 6).meshCluster;
    const {
      name: _f,
      vertexWgsl: fv,
      fragmentWgsl: ff,
      ...fullRest
    } = SMOOTH_MESH_CLUSTER_MATERIAL;
    expect(rest).toEqual(fullRest);
    expect([vertexWgsl, fragmentWgsl]).toEqual([leanSource(fv, 6), leanSource(ff, 6)]);
  });

  /** A plan of two 20 px discs, the second given an occluder, so that only the first is lean. */
  function planOfTwo(): BodyFramePlan {
    const { body, hosts } = scene(6.371e6 / Math.sin(20 / PX_PER_RAD), 30);
    const bodies: LitBodyInput[] = [];
    for (const i of [0, 1]) {
      bodies.push({
        ...body,
        id: `0200080020000000.${(0x100 + i).toString(16).padStart(4, "0")}`,
        centreM: vec3((i - 1) * 2e7, 0, body.centreM.z * (1 + i * 0.5)),
      });
    }
    const plan = planLitBodies(
      bodies,
      hosts,
      OPTIONS,
      new Map(bodies.map((b) => [b.id, "disc" as const])),
    );
    const [first, second] = plan.discs;
    if (first === undefined || second === undefined) {
      throw new Error("the plan has two discs");
    }
    // The first alone, the second under an occluder.
    const alone = { ...first, secondaries: [], occluders: [] };
    const occluded = { ...second, occluders: [{ centre: vec3(0, 0, 40), radius: 0.5 }] };
    return { ...plan, discs: [alone, occluded] };
  }

  it("draws a lean record by the lean forms once they are prepared, and the rest by the full forms", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const names = (plan: BodyFramePlan): string[] =>
      renderer
        .draws(plan)
        .map((draw) => `${draw.material.name} ${String(draw.uniforms["disc"]?.[0])}`);
    const first = planOfTwo();
    expect(first.discs.map(isLeanRecord)).toEqual([true, false]);
    // Its first plan asks for them, drawn by the full forms meanwhile: the same bytes.
    expect(names(first).some((name) => name.includes("Lean"))).toBe(false);
    // Both uniform, so unkeyed and unmatured (perf-bodies-pass-3): the lone one's all three cuts,
    // the occluded one's the edges' and the maturity's, each drawn by its full forms until its own
    // cuts' are prepared.
    expect(first.discs.map((record) => leanCutsOf(record, true))).toEqual([7, 6]);
    await renderer.prepareLean([7]);
    const drawn = names(planOfTwo());
    expect(drawn.filter((name) => name.endsWith(" 0"))).toEqual([
      "bodies:discLeanUnkeyedUnmatured 0",
      "bodies:discLimbLeanUnkeyedUnmatured 0",
    ]);
    expect(drawn.filter((name) => name.endsWith(" 1"))).toEqual([
      "bodies:disc 1",
      "bodies:discLimb 1",
    ]);
    await renderer.prepareLean([6]);
    expect(names(planOfTwo()).filter((name) => name.endsWith(" 1"))).toEqual([
      "bodies:discUnkeyedUnmatured 1",
      "bodies:discLimbUnkeyedUnmatured 1",
    ]);
    renderer.dispose();
  });

  it("makes the lean forms in a task after the plan that asks for them, none in its own", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const before = engine.counts.materials;
    renderer.draws(planOfTwo());
    renderer.draws(planOfTwo());
    expect(engine.counts.materials).toBe(before);
    await untilNextTask();
    // The disc's interior and limb, the figure's two and its resolve (perf-bodies-pass-3), once for
    // each record's cuts' form: the lone one's and the occluded one's.
    expect(engine.counts.materials).toBe(before + 10);
    renderer.dispose();
  });

  it("draws a keyed record by a form keeping its edges' shaping where the geometry shapes them, and by the edges' cut's where it shapes none (perf-bodies-pass-3)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const law = PROVISIONAL_PHOTOMETRY.law;
    const map = classMapSurface(
      engine,
      "test keyed map",
      packClassMap(1, 2, () => [0.5, 0.5]),
      [law, law],
      law,
    );
    const keyedPlan = (): BodyFramePlan => {
      const plan = planOfTwo();
      const [alone, ...rest] = plan.discs;
      if (alone === undefined) {
        throw new Error("the plan has its lone disc");
      }
      // Its classes on the uniform law's row of the phase table.
      const row = alone.tableRows[0] ?? 0;
      const keyed: DiscRecord = {
        ...alone,
        surface: { ...map, edgeKeys: [0x51f00d, 0x2c0ffe], rotation: IDENTITY_ROTATION },
        tableRows: [row, row, row],
      };
      return { ...plan, discs: [keyed, ...rest] };
    };
    const [keyed] = keyedPlan().discs;
    if (keyed === undefined) {
      throw new Error("the plan has its keyed disc");
    }
    await renderer.prepareLean([5, 7]);
    // The keyed record's draws, the first disc's.
    const namesOf = (plan: BodyFramePlan): string[] =>
      renderer
        .draws(plan)
        .filter((draw) => draw.uniforms["disc"]?.[0] === 0)
        .map((draw) => draw.material.name);
    const shaped = namesOf(keyedPlan());
    renderer.setGeometry({ ...SETTINGS.high.geometry, classEdges: "off" });
    const off = namesOf(keyedPlan());
    expect([leanCutsOf(keyed, true), leanCutsOf(keyed, false), shaped, off]).toEqual([
      5,
      7,
      ["bodies:discLeanUnmatured", "bodies:discLimbLeanUnmatured"],
      ["bodies:discLeanUnkeyedUnmatured", "bodies:discLimbLeanUnkeyedUnmatured"],
    ]);
    renderer.dispose();
    engine.releaseTexture(map.weights);
  });

  it("draws every record by the full forms where made without its lean forms", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite, {
      leanForms: false,
    });
    await renderer.prepareLean();
    const drawn = renderer.draws(planOfTwo()).map((draw) => draw.material.name);
    expect(drawn.some((name) => name.includes("Lean"))).toBe(false);
    expect(drawn.filter((name) => name.startsWith("bodies:disc"))).toHaveLength(4);
    renderer.dispose();
  });
});

/** A record lit by no planetshine source and shadowed by no occluder. */
function withoutNeighbours(record: DiscRecord): DiscRecord {
  return { ...record, secondaries: [], occluders: [] };
}

describe("mesh bodies (T9)", () => {
  /** A planet 40 px across lit at 30°, a moon beyond it, and a third body clear of both. */
  function sceneOfThree(): {
    readonly bodies: LitBodyInput[];
    readonly hosts: PlacedLight[];
  } {
    const { body, hosts } = scene(6.371e6 / Math.sin(20 / PX_PER_RAD), 30);
    const moon: LitBodyInput = {
      ...body,
      id: "0200080020000000.0302",
      centreM: add(body.centreM, vec3(5e6, 0, -3e7)),
      figure: { equatorialRadiusM: 1.7e6, polarRadiusM: 1.7e6, pole: null },
    };
    const clear: LitBodyInput = {
      ...body,
      id: "0200080020000000.0303",
      centreM: add(body.centreM, vec3(-8e7, 0, 0)),
    };
    return { bodies: [body, moon, clear], hosts };
  }

  /** The three bodies' plan with a depth writer over the planet, standing for R10's terrain. */
  function promotedPlan(): ReturnType<typeof planLitBodies> {
    const { bodies, hosts } = sceneOfThree();
    const [planet] = bodies;
    const writer =
      planet === undefined ? null : sphereFootprint(planet.centreM, 6.371e6, CAMERA, VIEWPORT);
    return planLitBodies(
      bodies,
      hosts,
      { ...OPTIONS, depthWriters: writer === null ? [] : [writer] },
      new Map(bodies.map((b) => [b.id, "disc" as const])),
    );
  }

  const [PLANET, MOON, CLEAR] = sceneOfThree().bodies.map((b) => b.id);

  it("readies the figure's screen path once its raster and resolve are prepared, and keeps it unready where they are refused, reporting each refusal once (plan R07)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const prepare = engine.prepareMaterial.bind(engine);
    let refuse = false;
    const asks = vi
      .spyOn(engine, "prepareMaterial")
      .mockImplementation(async (material, targets, meshes) =>
        refuse && material.name.startsWith("bodies:smoothMeshIds")
          ? Promise.reject(new Error("refused"))
          : prepare(material, targets, meshes),
      );
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plan = promotedPlan();
    const first = renderer.screenReady(plan);
    await microtasks();
    const ready = renderer.screenReady(plan);
    // A refusal on the next device leaves the path unready, asked and reported once a material.
    refuse = true;
    engine.restore();
    renderer.screenReady(plan);
    await microtasks();
    const refused = [renderer.screenReady(plan), renderer.screenReady(plan)];
    // Each raster asked once a device, the refused ones not again.
    const idsAsked = asks.mock.calls.filter(([material]) =>
      material.name.startsWith("bodies:smoothMeshIds"),
    );
    expect([
      first,
      ready,
      engine.prepares.some(({ name }) => name === "bodies:figureResolve"),
      refused,
      idsAsked.length,
      reported.mock.calls.filter(([text]) => String(text).includes("could not be prepared")).length,
    ]).toEqual([false, true, true, [false, false], 4, 2]);
    renderer.dispose();
  });

  it("resolves a lean mesh body on the screen path by its full form's resolve until its lean form's is prepared, then by that (perf-bodies-pass-3)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const ids = engine.createTexture({
      name: "test figure ids",
      size: { width: VIEWPORT.widthPx, height: VIEWPORT.heightPx, depthOrArrayLayers: 1 },
      dimension: "2d",
      format: "r32uint",
      mips: 1,
      usage: TEXTURE_USAGE.TEXTURE_BINDING,
      category: "other",
    });
    // Every record lean: no planetshine source and no occluder.
    const leanPlan = (): BodyFramePlan => {
      const plan = promotedPlan();
      return { ...plan, discs: plan.discs.map(withoutNeighbours) };
    };
    const resolves = (): string[] => {
      const plan = leanPlan();
      return renderer.screenReady(plan)
        ? renderer.figureResolveDraws(plan, ids).map((draw) => draw.material.name)
        : [];
    };
    expect(leanPlan().discs.every(isLeanRecord)).toBe(true);
    // The full form's resolve first, the lean forms not yet made; the records uniform, so that they
    // take all three cuts (perf-bodies-pass-3).
    resolves();
    await microtasks();
    const full = resolves();
    await renderer.prepareLean([7]);
    // The lean form's resolve asked at the next plan, and drawn once prepared.
    const meanwhile = resolves();
    await microtasks();
    expect([full, meanwhile, resolves()]).toEqual([
      ["bodies:figureResolve", "bodies:figureResolve"],
      ["bodies:figureResolve", "bodies:figureResolve"],
      ["bodies:figureResolveLeanUnkeyedUnmatured", "bodies:figureResolveLeanUnkeyedUnmatured"],
    ]);
    renderer.dispose();
  });

  it("reports no loss of the figure's screen pipelines, and prepares them again on the restored device (plan R07)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const reported = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const plan = promotedPlan();
    engine.loseDevice();
    renderer.screenReady(plan);
    await microtasks();
    engine.restore();
    renderer.screenReady(plan);
    await microtasks();
    expect([
      renderer.screenReady(plan),
      reported.mock.calls.filter(([text]) => String(text).includes("could not be prepared")).length,
    ]).toEqual([true, 0]);
    renderer.dispose();
  });

  it("promotes a disc over a depth writer, and a disc overlapping it, but not one clear of both", () => {
    const plan = promotedPlan();
    expect(
      [PLANET, MOON, CLEAR].map((id) => (id === undefined ? id : plan.regimes.get(id))),
    ).toEqual(["mesh", "mesh", "disc"]);
  });

  it("gives each mesh body its record and its smooth figure", () => {
    const plan = promotedPlan();
    expect(new Set(plan.meshes.map((m) => plan.discs[m.index]?.body))).toEqual(
      new Set([PLANET, MOON]),
    );
    expect(plan.meshes.every((m) => m.mesh.patches.length > 0)).toBe(true);
  });

  it("places each mesh body's limb in the painter's sequence, the farther first", () => {
    const plan = promotedPlan();
    const limbs = plan.steps.flatMap((step) =>
      step.kind === "limb" ? [plan.discs[plan.meshes[step.mesh]?.index ?? -1]?.body] : [],
    );
    expect(limbs).toEqual([MOON, PLANET]);
    expect(plan.steps.filter((step) => step.kind === "disc")).toHaveLength(1);
  });

  it("neither promotes a body wholly off the view nor promotes through it the body clear of both (T19.e)", () => {
    const { bodies, hosts } = sceneOfThree();
    const planet = bodies[0];
    if (planet === undefined) {
      throw new Error("the scene has no planet");
    }
    // Beside the camera, across its plane, over the planet's writer: its footprint, which
    // `sphereScreenRect` made the whole view's, is none since T19.e.
    const beside: LitBodyInput = {
      ...planet,
      id: "0200080020000000.0304",
      centreM: vec3(2e8, 0, 0),
    };
    const writer = sphereFootprint(planet.centreM, 6.371e6, CAMERA, VIEWPORT);
    const all = [...bodies, beside];
    const plan = planLitBodies(
      all,
      hosts,
      { ...OPTIONS, depthWriters: writer === null ? [] : [writer] },
      new Map(all.map((b) => [b.id, "disc" as const])),
    );
    expect([beside.id, CLEAR].map((id) => (id === undefined ? id : plan.regimes.get(id)))).toEqual([
      "disc",
      "disc",
    ]);
  });

  it("promotes nothing without a depth writer", () => {
    const { bodies, hosts } = sceneOfThree();
    const plan = planLitBodies(bodies, hosts, OPTIONS, new Map());
    expect([plan.meshes, [...plan.regimes.values()].filter((r) => r === "mesh")]).toEqual([[], []]);
  });

  it("draws each mesh body's figure in one instanced draw of its patches", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = promotedPlan();
    const draws = renderer.meshDraws(plan);
    let first = 0;
    const expected = plan.meshes.map((body) => {
      const shape = {
        material: "bodies:smoothMesh",
        instances: body.mesh.patches.length,
        disc: body.index,
        firstInstance: first,
        rotation: Array.from(rotationColumns(body.mesh.axes)),
        buffers: ["discs", "slots", "instances", "cellSums"],
      };
      first += body.mesh.patches.length;
      return shape;
    });
    expect(
      draws.map((draw) => ({
        material: draw.material.name,
        instances: draw.instanceCount,
        disc: draw.uniforms["disc"]?.[0],
        firstInstance: draw.uniforms["firstInstance"]?.[0],
        rotation: Array.from(draw.uniforms["bodyRotation"] ?? []),
        buffers: Object.keys(draw.storageBuffers ?? {}),
      })),
    ).toEqual(expected);
    expect(engine.writes.map((w) => w.buffer)).toEqual(
      expect.arrayContaining(["bodies:mesh slots", "bodies:mesh instances"]),
    );
    renderer.dispose();
  });

  it("draws each mesh body's limb in the sequence at its limb plane's depths, and a disc's at 0", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = promotedPlan();
    const sequence = renderer.draws(plan);
    const limbs = sequence.filter(
      (draw) => draw.material.name === "bodies:discLimb" && depthsOf(draw).some((d) => d !== 0),
    );
    expect(limbs.map(depthsOf)).toEqual(
      plan.steps.flatMap((step) =>
        step.kind === "limb"
          ? [Array.from(new Float32Array(plan.meshes[step.mesh]?.limbDepths ?? []))]
          : [],
      ),
    );
    expect(sequence.filter((draw) => draw.material.name === "bodies:disc").map(depthsOf)).toEqual([
      Array.from(DISC_LIMB_DEPTHS),
    ]);
    renderer.dispose();
  });

  const SURVEY_MASK: TextureHandle = { kind: "texture", name: "coverage mask" };
  const SURVEY_ROTATION = rotation3FromRows([vec3(0, 1, 0), vec3(-1, 0, 0), vec3(0, 0, 1)]);

  /**
   * The three bodies with the planet handed over to its terrain (R10.T10.e: a relief of 2 px from
   * here) and the moon a mesh by its overlap alone, each with its survey's mask and rotation, the
   * mask `whole` or not.
   */
  function surveyedPlan(whole = false): BodyFramePlan {
    const { bodies, hosts } = sceneOfThree();
    const surveyed: LitBodyInput[] = bodies.map((body) =>
      body.id === PLANET || body.id === MOON
        ? {
            ...body,
            rotation: SURVEY_ROTATION,
            surveyCoverage: { mask: SURVEY_MASK, rotation: SURVEY_ROTATION, whole },
            ...(body.id === PLANET
              ? { handoverReliefM: (2 * norm(body.centreM)) / PX_PER_RAD }
              : {}),
          }
        : body,
    );
    return planLitBodies(
      surveyed,
      hosts,
      OPTIONS,
      new Map(bodies.map((b) => [b.id, "disc" as const])),
    );
  }

  /** The figures' draws of {@link surveyedPlan}, by body, and the engine that took them. */
  async function surveyedDraws(): Promise<{
    readonly byBody: ReadonlyMap<string | undefined, DrawItem>;
    readonly engine: Awaited<ReturnType<typeof countingRenderEngine>>;
  }> {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = surveyedPlan();
    const draws = renderer.meshDraws(plan);
    renderer.dispose();
    return {
      byBody: new Map(
        draws.map((draw) => [plan.discs[draw.uniforms["disc"]?.[0] ?? -1]?.body, draw]),
      ),
      engine,
    };
  }

  it("hands the surveyed planet over to its terrain and draws the overlapped moon as a mesh (R10.T10.c)", () => {
    const plan = surveyedPlan();
    expect(
      [PLANET, MOON, CLEAR].map((id) => (id === undefined ? id : plan.regimes.get(id))),
    ).toEqual(["terrain", "mesh", "disc"]);
  });

  it("shades none of the cells of a body handed over under a mask of every cell surveyed, and a promoted one's as before (R07.T8.h)", async () => {
    const frame: DiscCellFrame = {
      viewRotation: viewRotation4(CAMERA.orientation),
      projection: perspectiveReversedInfinite(
        CAMERA.fovXRad,
        VIEWPORT.widthPx / VIEWPORT.heightPx,
        NEAR_PLANE_M,
      ),
      size: VIEWPORT,
    };
    const shaded = async (whole: boolean): Promise<readonly [string[], number[]]> => {
      const engine = await countingRenderEngine();
      const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
      const plan = surveyedPlan(whole);
      renderer.dispatchCells(plan, engine.createCompute(BODY_DISC_CELLS_KERNEL), frame);
      const jobs = engine.writes.findLast((w) => w.buffer === "bodies:disc cell jobs")?.data;
      const records = new Set<number>();
      const values = jobs === undefined ? new Int32Array() : new Int32Array(jobs.buffer);
      for (let at = 0; at < values.length; at += 4) {
        records.add(values[at] ?? -1);
      }
      const discs = engine.writes.findLast((w) => w.buffer === "bodies:discs")?.data;
      const packed = discs === undefined ? new Float32Array() : new Float32Array(discs.buffer);
      renderer.dispose();
      return [
        [...records].map((index) => plan.discs[index]?.body ?? "none").toSorted(),
        plan.discs.map((_, index) => packed[(index * DISC_ROWS + 51) * 4] ?? Number.NaN),
      ];
    };
    const [partly, whole] = [await shaded(false), await shaded(true)];
    const planet = surveyedPlan().discs.findIndex((record) => record.body === PLANET);
    expect([partly[0].includes(PLANET ?? ""), whole[0], whole[1][planet]]).toEqual([
      true,
      partly[0].filter((body) => body !== PLANET),
      -1,
    ]);
  });

  it("gives the coverage mask to a mesh body handed over, and none to one promoted (R10.T10.c)", () => {
    const plan = surveyedPlan();
    expect(plan.meshes.map((m) => [plan.discs[m.index]?.body, m.role])).toEqual(
      expect.arrayContaining([
        [
          PLANET,
          {
            kind: "handed-over",
            coverage: { mask: SURVEY_MASK, rotation: SURVEY_ROTATION, whole: false },
            detailShare: 1,
          },
        ],
        [MOON, { kind: "promoted" }],
      ]),
    );
  });

  it("draws a surveyed body's figure as the reference surface beneath its terrain, with the coverage mask in its axes (R10.T10.c)", async () => {
    const planetDraw = (await surveyedDraws()).byBody.get(PLANET);
    expect([
      planetDraw?.textures["coverageMask"]?.name,
      Array.from(planetDraw?.uniforms["coverageAxes"] ?? []),
    ]).toEqual(["coverage mask", Array.from(rotationColumns(SURVEY_ROTATION))]);
  });

  it("binds the mask of no surveyed cell for a body not handed over, which draws its figure whole (R10.T10.c)", async () => {
    const { byBody, engine } = await surveyedDraws();
    expect([
      byBody.get(MOON)?.textures["coverageMask"]?.name,
      engine.textureWritten.find((w) => w.texture === "bodies:no coverage")?.data,
    ]).toEqual(["bodies:no coverage", new Uint8Array(6)]);
  });

  it("reads the coverage mask in the mesh material's fragment stage alone", () => {
    expect(SMOOTH_MESH_MATERIAL.textures?.find((t) => t.name === "coverageMask")).toEqual({
      name: "coverageMask",
      binding: 13,
      viewDimension: "2d-array",
    });
    expect([...(bindingStages(SMOOTH_MESH_MATERIAL.vertexWgsl).get(13) ?? [])]).toEqual([
      "fragment",
    ]);
    expect(SMOOTH_MESH_MATERIAL.uniforms.map((u) => u.name)).toEqual([
      "disc",
      "firstInstance",
      "bodyRotation",
      "coverageAxes",
    ]);
  });

  it("gives a surveyed body's limb its coverage mask in its axes, and every other disc draw the mask of no surveyed cell (R10.T10.c)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = surveyedPlan();
    const sequence = renderer.draws(plan);
    renderer.dispose();
    const bound = sequence
      .filter((draw) => draw.material.name.startsWith("bodies:disc"))
      .map((draw) => [
        plan.discs[draw.uniforms["disc"]?.[0] ?? -1]?.body,
        draw.uniforms["edgePass"]?.[0],
        draw.textures["coverageMask"]?.name,
        Array.from(draw.uniforms["coverageAxes"] ?? []),
      ]);
    const identity = Array.from(rotationColumns(IDENTITY_ROTATION));
    expect(bound).toEqual(
      expect.arrayContaining([
        [PLANET, 1, "coverage mask", Array.from(rotationColumns(SURVEY_ROTATION))],
        [MOON, 1, "bodies:no coverage", identity],
        [CLEAR, 0, "bodies:no coverage", identity],
        [CLEAR, 1, "bodies:no coverage", identity],
      ]),
    );
    expect(bound).toHaveLength(4);
  });

  it("reads the coverage mask in the disc draws' fragment stage alone, at the mesh's binding", () => {
    for (const material of [BODY_DISC_MATERIALS.interior, BODY_DISC_MATERIALS.limb]) {
      expect([
        material.textures?.find((t) => t.name === "coverageMask"),
        [...(bindingStages(material.vertexWgsl).get(13) ?? [])],
        material.uniforms.map((u) => u.name),
      ]).toEqual([
        { name: "coverageMask", binding: 13, viewDimension: "2d-array" },
        ["fragment"],
        ["disc", "edgePass", "depths", "coverageAxes"],
      ]);
    }
  });

  it("writes a plan's records once for its figures and its sequence", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = promotedPlan();
    renderer.meshDraws(plan);
    const writes = engine.writes.length;
    renderer.draws(plan);
    expect(engine.writes.length).toBe(writes);
    renderer.dispose();
  });

  it("prepares its regime materials for the scene target as it is made, and after a restore (R10.T14.d; plan R14, R14.T4.a)", async () => {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const made = [...engine.prepares];
    engine.loseDevice();
    engine.restore();
    const targets = [{ colour: "rgba16float", depth: true }];
    const prepared = [
      { name: SMOOTH_MESH_MATERIAL.name, targets, meshes: ["bodies:smooth patch"] },
      { name: SMOOTH_MESH_CLUSTER_MATERIAL.name, targets, meshes: ["figure clusters"] },
      { name: BODY_DISC_MATERIALS.interior.name, targets, meshes: ["bodies:quad"] },
      { name: BODY_DISC_MATERIALS.limb.name, targets, meshes: ["bodies:quad"] },
    ];
    expect([made, engine.prepares]).toEqual([prepared, [...prepared, ...prepared]]);
    renderer.dispose();
  });
});

/** The detail share of the plan's first mesh body where it is handed over (R10.T15.b.2), else `null`. */
function detailShareOf(plan: BodyFramePlan): number | null {
  const role = plan.meshes[0]?.role;
  return role?.kind === "handed-over" ? role.detailShare : null;
}

describe("the hand-over to terrain (R10.T10.e)", () => {
  /** A body 10⁸ m ahead, 212 px across, whose relief subtends `reliefPx` at its limb. */
  function bodyWithRelief(reliefPx: number | null): ReturnType<typeof scene> {
    const distanceM = 1e8;
    const limbM = limbDistanceM(distanceM, 6.371e6);
    return scene(
      distanceM,
      30,
      reliefPx === null ? {} : { handoverReliefM: (reliefPx * limbM) / PX_PER_RAD },
    );
  }

  function regimeOf(
    reliefPx: number | null,
    setting: "high" | "low",
    previous: LitRegime = "disc",
  ): LitRegime | undefined {
    const { body, hosts } = bodyWithRelief(reliefPx);
    return planLitBodies(
      [body],
      hosts,
      { ...OPTIONS, setting },
      new Map([[body.id, previous]]),
    ).regimes.get(body.id);
  }

  it("hands a disc over once its relief subtends the setting's τ, 1 px high and 2 px low", () => {
    expect(regimeOf(1.5, "high")).toBe("terrain");
    expect(regimeOf(1.5, "low")).toBe("disc");
    expect(regimeOf(2.5, "low")).toBe("terrain");
    expect(regimeOf(null, "high")).toBe("disc");
  });

  it("keeps a body handed over, or not, within R07's 10% about τ", () => {
    expect(regimeOf(1, "high", "disc")).toBe("disc");
    expect(regimeOf(1, "high", "terrain")).toBe("terrain");
    expect(regimeOf(0.89, "high", "terrain")).toBe("disc");
    expect(regimeOf(1.11, "high", "disc")).toBe("terrain");
  });

  /** The frame's internal viewport at half the presented 1920 × 1080. */
  const HALF: Viewport = { widthPx: 960, heightPx: 540 };

  it("measures the relief in the presented pixels, whatever the frame's internal scale (R10.T10.g)", () => {
    // 1.5 presented px on high, which the internal pixel alone would see as 0.75 px.
    const { body, hosts } = bodyWithRelief(1.5);
    const regime = (options: BodyFrameOptions): LitRegime | undefined =>
      planLitBodies([body], hosts, options, new Map([[body.id, "disc"]])).regimes.get(body.id);
    expect([
      regime({ ...OPTIONS, viewport: HALF, presentedPx: VIEWPORT }),
      regime(OPTIONS),
      regime({ ...OPTIONS, viewport: HALF, presentedPx: HALF }),
    ]).toEqual(["terrain", "terrain", "disc"]);
  });

  it("keeps R07's 3 px switch on the frame's own pixels (R10.T10.g)", () => {
    // 4 presented px across, 2 of the internal pixels, in which the disc's flux meets the point's.
    const { body, hosts } = scene(6.371e6 / Math.sin(2 / PX_PER_RAD), 30);
    const regime = (options: BodyFrameOptions): LitRegime | undefined =>
      planLitBodies([body], hosts, options, new Map([[body.id, "disc"]])).regimes.get(body.id);
    expect([
      regime({ ...OPTIONS, viewport: HALF, presentedPx: VIEWPORT }),
      regime(OPTIONS),
    ]).toEqual(["point", "disc"]);
  });

  it("draws the terrain almost as the disc at the switch on high, its own detail whole by τ (1 + 3h), on low and without a normal map (R10.T15.b.2)", () => {
    const shareOf = (reliefPx: number, setting: "high" | "low", normals = true): number | null => {
      const { body, hosts } = bodyWithRelief(reliefPx);
      const mapped: LitBodyInput = {
        ...body,
        rotation: IDENTITY_ROTATION,
        surface: surfaceWith(normals),
      };
      const plan = planLitBodies(
        [mapped],
        hosts,
        { ...OPTIONS, setting },
        new Map([[body.id, "disc"]]),
      );
      const role = plan.meshes[0]?.role;
      return role?.kind === "handed-over" ? role.detailShare : null;
    };
    expect(shareOf(1.11, "high")).toBeCloseTo(0.05, 9);
    expect(shareOf(1.2, "high")).toBeCloseTo(0.5, 9);
    expect(shareOf(1.31, "high")).toBe(1);
    // The low setting's τ of 2 px: handed over by 2.3 px, its detail whole there.
    expect(shareOf(2.3, "low")).toBe(1);
    // A disc with no normal map gives the terrain none to fade from.
    expect(shareOf(1.2, "high", false)).toBe(1);
  });

  it("fades the terrain's own detail in from the subtense where the body handed over, which it carries frame to frame (R10.T15.b.2)", () => {
    const planAt = (
      reliefPx: number,
      previousHandedOver: ReadonlyMap<string, number>,
      previous: LitRegime,
    ): BodyFramePlan => {
      const { body, hosts } = bodyWithRelief(reliefPx);
      const mapped: LitBodyInput = {
        ...body,
        rotation: IDENTITY_ROTATION,
        surface: surfaceWith(true),
      };
      return planLitBodies(
        [mapped],
        hosts,
        { ...OPTIONS, previousHandedOver },
        new Map([[body.id, previous]]),
      );
    };
    // First handed over at 1.25 τ, as a hand-over at the field's cells may be: none there.
    const first = planAt(1.25, new Map(), "disc");
    const [[id, start] = ["", 0]] = [...first.handedOver];
    expect([detailShareOf(first), start]).toEqual([0, expect.closeTo(1.25, 9)]);
    // Half a span on, from the start it carries.
    expect(detailShareOf(planAt(1.35, first.handedOver, "terrain"))).toBeCloseTo(0.5, 9);
    expect(planAt(1.35, first.handedOver, "terrain").handedOver.get(id)).toBe(start);
    // A disc keeps no start.
    expect(planAt(0.5, first.handedOver, "terrain").handedOver.size).toBe(0);
  });

  /** The body handed over to terrain, the camera 50 m under its datum, as over a basin below it. */
  function planBelowDatum(): BodyFramePlan {
    const { body, hosts } = scene(6.371e6 - 50, 30, { handoverReliefM: 2_000 });
    return planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "terrain"]]));
  }

  it("keeps a body handed over in its plan with the camera under its datum (fix-black-edges-reverse)", () => {
    expect(planBelowDatum().meshes.map(({ role }) => role.kind)).toEqual(["handed-over"]);
  });

  it("marks a handed-over body seen from under its datum as seen from inside", () => {
    expect(planBelowDatum().meshes[0]?.inside).toBe(true);
  });

  it("keeps a handed-over body's record for its terrain with the camera under its datum", () => {
    expect(planBelowDatum().discs).toHaveLength(1);
  });

  it("draws no figure of a handed-over body seen from under its datum", () => {
    expect(planBelowDatum().meshes[0]?.mesh.patches).toEqual([]);
  });

  it("puts no limb of a handed-over body seen from under its datum in the sequence", () => {
    expect(planBelowDatum().steps.filter((step) => step.kind === "limb")).toEqual([]);
  });

  it("shades none of the cells of a handed-over body seen from under its datum", async () => {
    const frame: DiscCellFrame = {
      viewRotation: viewRotation4(CAMERA.orientation),
      projection: perspectiveReversedInfinite(
        CAMERA.fovXRad,
        VIEWPORT.widthPx / VIEWPORT.heightPx,
        NEAR_PLANE_M,
      ),
      size: VIEWPORT,
    };
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    renderer.dispatchCells(planBelowDatum(), engine.createCompute(BODY_DISC_CELLS_KERNEL), frame);
    const jobs = engine.writes.findLast((w) => w.buffer === "bodies:disc cell jobs")?.data;
    renderer.dispose();
    const values = jobs === undefined ? new Int32Array() : new Int32Array(jobs.buffer);
    expect(values.filter((_, at) => at % 4 === 0 && values[at] === 0)).toHaveLength(0);
  });

  it("draws a body handed over as a mesh body, its limb in the sequence and its figure the reference surface", () => {
    const { body, hosts } = bodyWithRelief(4);
    const plan = planLitBodies([body], hosts, OPTIONS, new Map([[body.id, "disc"]]));
    expect(plan.meshes).toHaveLength(1);
    expect(plan.meshes[0]?.role.kind).toBe("handed-over");
    expect(plan.steps.filter((step) => step.kind === "limb")).toEqual([{ kind: "limb", mesh: 0 }]);
    expect(plan.steps.filter((step) => step.kind === "disc")).toEqual([]);
    expect(plan.discs.map((record) => record.body)).toEqual([body.id]);
  });

  it("draws the figure of a body promoted but not handed over whole, its survey's mask unread", () => {
    const { body, hosts } = bodyWithRelief(null);
    const surveyed: LitBodyInput = {
      ...body,
      rotation: rotation3FromRows([vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)]),
      surveyCoverage: {
        mask: { kind: "texture", name: "coverage mask" },
        rotation: rotation3FromRows([vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)]),
        whole: false,
      },
    };
    const writer = sphereFootprint(body.centreM, 6.371e6, CAMERA, VIEWPORT);
    const plan = planLitBodies(
      [surveyed],
      hosts,
      { ...OPTIONS, depthWriters: writer === null ? [] : [writer] },
      new Map([[body.id, "disc"]]),
    );
    expect(plan.regimes.get(body.id)).toBe("mesh");
    expect(plan.meshes.map((m) => m.role)).toEqual([{ kind: "promoted" }]);
  });
});

/** A one-class map surveyed whole, with the field's normal map (R10.T10.g) or none. */
function surfaceWith(normals: boolean): DiscSurface {
  return classMapSurface(
    UNREAD_TEXTURES,
    normals ? "with normals" : "without",
    packClassMap(64, 1, () => [1]),
    [lawFor([0.12, 0.12, 0.12], [0.6, 0.6, 0.6], "moon")],
    PROVISIONAL_PHOTOMETRY.law,
    normals ? unreadNormalMap(datumNormalMap(5), "class map normals") : null,
  );
}

describe("a class map's normal map in the draws (R10.T10.g)", () => {
  /** Three discs abreast: a class map with normals (…0200), one without (…0201), and a uniform body. */
  function planOfThree(): BodyFramePlan {
    const { body, hosts } = scene(6.371e6 / Math.sin(20 / PX_PER_RAD), 30);
    const rotation = rotation3FromRows([vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1)]);
    const surfaces = [surfaceWith(true), surfaceWith(false), undefined];
    const bodies: LitBodyInput[] = [];
    for (const [i, surface] of surfaces.entries()) {
      const drawn: LitBodyInput = {
        id: `0200080020000000.${(0x200 + i).toString(16).padStart(4, "0")}`,
        centreM: vec3((i - 1) * 4e7, 0, body.centreM.z),
        figure: body.figure,
        photometry: body.photometry,
        rotation,
        lighting: undefined,
      };
      bodies.push(surface === undefined ? drawn : { ...drawn, surface });
    }
    return planLitBodies(
      bodies,
      hosts,
      OPTIONS,
      new Map(bodies.map((b) => [b.id, "disc" as const])),
    );
  }

  /** The normal map each of the three discs' two draws binds, by the body's last four digits. */
  async function boundNormals(): Promise<ReadonlyArray<readonly [string, string]>> {
    const engine = await countingRenderEngine();
    const renderer = new LitBodyRenderer(engine, WIREFRAME_MATERIALS.starSprite);
    const plan = planOfThree();
    const draws = renderer.draws(plan).filter((d) => d.material.name.startsWith("bodies:disc"));
    renderer.dispose();
    return draws.map((d) => [
      plan.discs[d.uniforms["disc"]?.[0] ?? -1]?.body.slice(-4) ?? "",
      d.textures["surfaceNormals"]?.name ?? "",
    ]);
  }

  it("binds a class map's normal map to both its draws", async () => {
    const bound = await boundNormals();
    expect(bound.filter(([body]) => body === "0200")).toEqual([
      ["0200", "class map normals"],
      ["0200", "class map normals"],
    ]);
  });

  it("binds the texel of no weight where a disc carries no normal map, a class map's or a uniform one's", async () => {
    const bound = await boundNormals();
    expect(
      bound.filter(([body]) => body !== "0200").toSorted(([a], [b]) => a.localeCompare(b)),
    ).toEqual([
      ["0201", "bodies:no class map"],
      ["0201", "bodies:no class map"],
      ["0202", "bodies:no class map"],
      ["0202", "bodies:no class map"],
    ]);
  });

  it("declares it at group 2 binding 14 in the disc's materials and the mesh's, read in their fragment stages alone", () => {
    expect(bodyDiscWgsl).toMatch(
      /@group\(2\) @binding\(14\) var surface_normals : texture_2d_array<f32>;/u,
    );
    for (const spec of [
      BODY_DISC_MATERIALS.interior,
      BODY_DISC_MATERIALS.limb,
      SMOOTH_MESH_MATERIAL,
    ]) {
      expect(spec.textures?.find((t) => t.name === "surfaceNormals")).toEqual({
        name: "surfaceNormals",
        binding: 14,
        viewDimension: "2d-array",
      });
      expect([...(bindingStages(spec.vertexWgsl).get(14) ?? [])]).toEqual(["fragment"]);
    }
  });

  it("decodes the map's pairs by the terrain's own decode, operation for operation", () => {
    expect(wgslBody(bodyDiscWgsl, "disc_sign_not_zero")).toBe(
      wgslBody(terrainPatchWgsl, "signNotZero"),
    );
    expect(wgslBody(bodyDiscWgsl, "disc_decode_octahedral")).toBe(
      wgslBody(terrainPatchWgsl, "decodeOctahedral").replace("signNotZero", "disc_sign_not_zero"),
    );
  });
});

/** A WGSL function's body, braces and all, its whitespace collapsed. */
function wgslBody(source: string, name: string): string {
  const start = source.indexOf(`fn ${name}(`);
  if (start < 0) {
    throw new Error(`no function ${name}`);
  }
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let end = open; end < source.length; end += 1) {
    depth += source[end] === "{" ? 1 : source[end] === "}" ? -1 : 0;
    if (depth === 0) {
      return source.slice(open, end + 1).replaceAll(/\s+/gu, " ");
    }
  }
  throw new Error(`function ${name} is not closed`);
}
