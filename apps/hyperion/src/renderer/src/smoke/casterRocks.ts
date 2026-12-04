/**
 * The casters part's test rocks (plan R11, R11.T4.b; plan R14, R14.T6.c): a grid of rocks about
 * the craft's foot, each set on the floor under it, the bake's own ground at its axis, and laid so
 * that none can shadow another's sun side, so that the part's self-shadow check measures the rocks'
 * own acne and nothing else; one of them raised clear of the floor, so that its lower half shows.
 *
 * @remarks
 * - **The grid** is laid in the datum's tangent plane at the foot, its rows along the sun's azimuth
 *   {@link CASTER_ROCKS_ALONG_M} apart and across it {@link CASTER_ROCKS_ACROSS_M}, each rock's axis
 *   the unit direction d whose spheroid point M·d is under its place, M⁻¹ of the place normalised. A rock's shape is drawn from the part's seed and its place,
 *   so that every bake that holds its axis lays the same rock. The places beside the raised rock
 *   along the sun's azimuth stay empty, its shadow being the longest.
 * - **On the floor**: a rock's base centre is the datum's point at its axis raised along the datum's
 *   normal by the bake's own-level height there, bilinear between the patch's vertices, and its
 *   ground height that height ({@link layCasterRocks}). The raised rock's base is
 *   {@link RAISED_CLEARANCE_M} above its whole height over the floor, its ground height its base's.
 * - **Apart** ({@link sunSideShadowed}): two rocks closer across the sun's azimuth than their two
 *   reaches, their largest horizontal semi-axes, are along it farther than the two reaches and the
 *   taller's exposed height over the tangent of the sun's elevation, the length of its shadow on
 *   level ground.
 */

import { cross, dot, normalise, scale, sub, type Vec3, vec3 } from "../geometry/vec3";
import { rockOf } from "../test/rockFixtures";
import { seededRandom } from "../test/seededRandom";
import type { Rock } from "../view/surface/scatter/rockLayer";
import { uvToSt, xyzToFaceUv } from "../view/terrain/cube";
import type { PatchKey } from "../view/terrain/patchKey";
import { type BodyFigure, spheroidNormal, spheroidPoint } from "../view/terrain/planet";
import { PATCH_VERTICES_PER_SIDE } from "../view/terrain/slotLayout";

/** The rows' spacing along the sun's azimuth, m: above the reaches and a 3 m rock's shadow at 30°. */
export const CASTER_ROCKS_ALONG_M = 8;

/** The rows' spacing across the sun's azimuth, m: above the two reaches of 3 m rocks. */
export const CASTER_ROCKS_ACROSS_M = 5;

/** How far the raised rock's lowest point stands above the floor, m. */
export const RAISED_CLEARANCE_M = 0.25;

/** One of the casters part's rocks: the rock on the datum, and how far it stands above the floor. */
export interface CasterRock {
  /** Its shape and axis, its base on the datum (raised by {@link layCasterRocks}). */
  readonly rock: Rock;
  /** How far its base stands above the floor, m: 0 on it. */
  readonly raiseM: number;
}

/** What the grid is laid from. */
export interface CasterRockGrid {
  readonly figure: BodyFigure;
  /** The craft's ground point, body-fixed m, at the grid's centre. */
  readonly footM: Vec3;
  /** The sun's unit direction, body-fixed. */
  readonly sun: Vec3;
  /** How far from the foot rocks are laid, m. */
  readonly withinM: number;
  /** The least and largest diameters, m, drawn log-uniform. */
  readonly diametersM: readonly [number, number];
  readonly seed: number;
}

/** A vector's components, as the figure's functions take them. */
function xyz(v: Vec3): readonly [number, number, number] {
  return [v.x, v.y, v.z];
}

/** The unit direction d of the body-fixed point `p`, whose spheroid point M·d lies under it. */
function axisOf(figure: BodyFigure, p: Vec3): Vec3 {
  return normalise(
    vec3(p.x / figure.equatorialRadiusM, p.y / figure.equatorialRadiusM, p.z / figure.polarRadiusM),
  );
}

/** The tuple `[x, y, z]` as a vector. */
function vectorOf([x, y, z]: readonly [number, number, number]): Vec3 {
  return vec3(x, y, z);
}

/**
 * The casters part's rocks (see the module's remarks): the grid's rocks within `withinM` of the
 * foot, the one at the foot raised clear of the floor.
 */
export function casterRockPlan(grid: CasterRockGrid): CasterRock[] {
  const up = vectorOf(spheroidNormal(grid.figure, xyz(axisOf(grid.figure, grid.footM))));
  const towardsSun = normalise(sub(grid.sun, scale(up, dot(grid.sun, up))));
  const across = cross(up, towardsSun);
  const [least, most] = grid.diametersM;
  const rows = Math.floor(grid.withinM / CASTER_ROCKS_ALONG_M);
  const columns = Math.floor(grid.withinM / CASTER_ROCKS_ACROSS_M);
  const rocks: CasterRock[] = [];
  for (let i = -rows; i <= rows; i += 1) {
    for (let j = -columns; j <= columns; j += 1) {
      const alongM = i * CASTER_ROCKS_ALONG_M;
      const acrossM = j * CASTER_ROCKS_ACROSS_M;
      // None beside the raised rock along the sun's azimuth, whose shadow is the longest.
      if (Math.hypot(alongM, acrossM) > grid.withinM || (Math.abs(i) === 1 && j === 0)) {
        continue;
      }
      const place = vec3(
        grid.footM.x + alongM * towardsSun.x + acrossM * across.x,
        grid.footM.y + alongM * towardsSun.y + acrossM * across.y,
        grid.footM.z + alongM * towardsSun.z + acrossM * across.z,
      );
      const dir = axisOf(grid.figure, place);
      const normal = vectorOf(spheroidNormal(grid.figure, xyz(dir)));
      const random = seededRandom(
        (grid.seed ^ Math.imul(i + 1_000, 7_919) ^ Math.imul(j + 1_000, 104_729)) >>> 0,
      );
      const diameterM = least * (most / least) ** random();
      const drawn = rockOf(
        random,
        diameterM,
        normal,
        vectorOf(spheroidPoint(grid.figure, xyz(dir))),
      );
      const rock: Rock = { ...drawn, dir };
      const raiseM = i === 0 && j === 0 ? rock.semiAxesM[2] + RAISED_CLEARANCE_M : 0;
      rocks.push({ rock, raiseM });
    }
  }
  return rocks;
}

/** The place of `dir` in `key`'s patch, (x, y) in quads, or `null` where the patch does not hold it. */
function placeInKey(key: PatchKey, dir: Vec3): readonly [number, number] | null {
  const { face, u, v } = xyzToFaceUv(xyz(dir));
  if (face !== key.face) {
    return null;
  }
  const side = 2 ** key.level;
  const x = uvToSt(u) * side - key.i;
  const y = uvToSt(v) * side - key.j;
  const quads = PATCH_VERTICES_PER_SIDE - 1;
  return x >= 0 && x < 1 && y >= 0 && y < 1 ? [x * quads, y * quads] : null;
}

/** A bake's own-level height at (x, y) in quads, bilinear between its vertices, m. */
function ownHeightAt(heights: Float32Array, x: number, y: number): number {
  const side = PATCH_VERTICES_PER_SIDE;
  const x0 = Math.min(side - 2, Math.floor(x));
  const y0 = Math.min(side - 2, Math.floor(y));
  const [tx, ty] = [x - x0, y - y0];
  const at = (a: number, b: number): number => heights[2 * (b * side + a)] ?? 0;
  const low = at(x0, y0) + tx * (at(x0 + 1, y0) - at(x0, y0));
  const high = at(x0, y0 + 1) + tx * (at(x0 + 1, y0 + 1) - at(x0, y0 + 1));
  return low + ty * (high - low);
}

/** The rocks a bake is laid with, and how many of them are raised. */
export interface LaidCasterRocks {
  readonly rocks: ReadonlyArray<Rock>;
  readonly raised: number;
}

/**
 * The rocks of `plan` whose axis the patch of `key` holds, each set on its floor (see the module's
 * remarks): `heights` the bake's, own-level height and morph target per vertex, interleaved.
 */
export function layCasterRocks(
  plan: ReadonlyArray<CasterRock>,
  key: PatchKey,
  heights: Float32Array,
): LaidCasterRocks {
  const rocks: Rock[] = [];
  let raised = 0;
  for (const { rock, raiseM } of plan) {
    const place = placeInKey(key, rock.dir);
    if (place === null) {
      continue;
    }
    raised += raiseM > 0 ? 1 : 0;
    const heightM = ownHeightAt(heights, place[0], place[1]) + raiseM;
    const up = rock.axes[2];
    rocks.push({
      ...rock,
      baseCentreM: vec3(
        rock.baseCentreM.x + heightM * up.x,
        rock.baseCentreM.y + heightM * up.y,
        rock.baseCentreM.z + heightM * up.z,
      ),
      groundHeightM: heightM,
    });
  }
  return { rocks, raised };
}

/** A rock's reach, its largest horizontal semi-axis, m. */
function reachOf(rock: Rock): number {
  return Math.max(rock.semiAxesM[0], rock.semiAxesM[1]);
}

/**
 * The first two rocks of `plan` of which one could shadow the other's sun side under the sun
 * `sun` (see the module's remarks), as their indices, or `null` where none could.
 */
export function sunSideShadowed(
  plan: ReadonlyArray<CasterRock>,
  sun: Vec3,
): readonly [number, number] | null {
  for (let a = 0; a < plan.length; a += 1) {
    const first = plan[a];
    if (first === undefined) {
      continue;
    }
    const up = first.rock.axes[2];
    const towardsSun = normalise(sub(sun, scale(up, dot(sun, up))));
    const across = cross(up, towardsSun);
    const elevationRad = Math.asin(Math.min(1, Math.max(-1, dot(sun, up))));
    for (let b = a + 1; b < plan.length; b += 1) {
      const second = plan[b];
      if (second === undefined) {
        continue;
      }
      const apart = sub(second.rock.baseCentreM, first.rock.baseCentreM);
      const reaches = reachOf(first.rock) + reachOf(second.rock);
      const tallestM = Math.max(
        first.rock.semiAxesM[2] + first.raiseM,
        second.rock.semiAxesM[2] + second.raiseM,
      );
      const shadowM =
        elevationRad > 0 ? tallestM / Math.tan(elevationRad) : Number.POSITIVE_INFINITY;
      if (
        Math.abs(dot(apart, across)) <= reaches &&
        Math.abs(dot(apart, towardsSun)) <= reaches + shadowM
      ) {
        return [a, b];
      }
    }
  }
  return null;
}
