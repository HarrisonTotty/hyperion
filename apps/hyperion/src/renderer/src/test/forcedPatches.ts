/**
 * The finest patches R05's forced rule holds about a set of contacts, counted exactly (plan R11,
 * R11.T4.d): what the rocks' sweep's bound (`rockSelection.ts`' `forcedPatchesAdded`) is held
 * against.
 */

import type { Vec3 } from "../geometry/vec3";
import { patchBounds } from "../view/terrain/bounds";
import { uvToSt, xyzToFaceUv } from "../view/terrain/cube";
import { type GroundContact, inForcedRegion } from "../view/terrain/grounded";
import {
  type CellOut,
  type PatchKey,
  patchKeyString,
  stepCellInto,
} from "../view/terrain/patchKey";
import type { PlanetGeometry } from "../view/terrain/planet";

/** The finest patch of `planet` that holds the datum direction of the body-fixed point `p`. */
export function finestKeyUnder(planet: PlanetGeometry, p: Vec3): PatchKey {
  const { equatorialRadiusM: a, polarRadiusM: c } = planet.figure;
  const { face, u, v } = xyzToFaceUv([p.x / a, p.y / a, p.z / c]);
  const side = 2 ** planet.finestLevel;
  const cell = (w: number): number => Math.min(side - 1, Math.max(0, Math.floor(uvToSt(w) * side)));
  return { face, level: planet.finestLevel, i: cell(u), j: cell(v) };
}

/** The steps to a patch's four edge neighbours. */
const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

/**
 * The keys of the finest patches of `planet` the forced rule (`inForcedRegion`) holds about
 * `contacts`: a flood from the patch under each contact over its edge neighbours, across the cube's
 * faces, through the patches the rule holds; the patches a contact forces are edge-connected to
 * the one under it, as the cells a disc meets are.
 */
export function forcedPatchKeys(
  planet: PlanetGeometry,
  contacts: ReadonlyArray<GroundContact>,
  patchSizeM: number,
): Set<string> {
  const forced = new Set<string>();
  const tried = new Set<string>();
  const out: CellOut = { face: 0, i: 0, j: 0 };
  const queue: PatchKey[] = [];
  const visit = (key: PatchKey): void => {
    const keyString = patchKeyString(key);
    if (tried.has(keyString)) {
      return;
    }
    tried.add(keyString);
    if (inForcedRegion(patchBounds(planet, key), contacts, patchSizeM)) {
      forced.add(keyString);
      queue.push(key);
    }
  };
  for (const contact of contacts) {
    visit(finestKeyUnder(planet, contact.positionM));
  }
  for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
    for (const [di, dj] of NEIGHBOURS) {
      if (stepCellInto(out, next, di, dj)) {
        visit({ face: out.face, level: next.level, i: out.i, j: out.j });
      }
    }
  }
  return forced;
}

/** How many finest patches of `planet` the forced rule holds about `contacts` ({@link forcedPatchKeys}). */
export function forcedPatchCount(
  planet: PlanetGeometry,
  contacts: ReadonlyArray<GroundContact>,
  patchSizeM: number,
): number {
  return forcedPatchKeys(planet, contacts, patchSizeM).size;
}
