import { describe, expect, it } from "vitest";

import { cross, dot, normalise, norm, scale, sub, vec3, type Vec3 } from "../geometry/vec3";
import { uvToSt, xyzToFaceUv } from "../view/terrain/cube";
import type { PatchKey } from "../view/terrain/patchKey";
import { spheroidNormal, spheroidPoint } from "../view/terrain/planet";
import { PATCH_VERTICES_PER_SIDE } from "../view/terrain/slotLayout";
import {
  type CasterRock,
  casterRockPlan,
  type CasterRockGrid,
  layCasterRocks,
  sunSideShadowed,
} from "./casterRocks";

/** A Moon-like spheroid, flattened 1 in 870 as the smoke's fixture is about, so that M⁻¹ matters. */
const FIGURE = { equatorialRadiusM: 1_737_400, polarRadiusM: 1_735_400, pole: null };

/** The finest level of the patches the test lays, about 26 m a side at this radius. */
const LEVEL = 16;

/** A foot on face 1, as the casters part's, far from its centre and its equator. */
const FOOT_DIR = normalise(vec3(0.2092, 0.955, -0.21));

/** The sun 30° above the foot's horizon towards the east. */
function sunAt(elevationRad: number): Vec3 {
  const [x, y, z] = spheroidNormal(FIGURE, [FOOT_DIR.x, FOOT_DIR.y, FOOT_DIR.z]);
  const up = vec3(x, y, z);
  const east = normalise(cross(vec3(0, 0, 1), up));
  return normalise(
    vec3(
      Math.sin(elevationRad) * up.x + Math.cos(elevationRad) * east.x,
      Math.sin(elevationRad) * up.y + Math.cos(elevationRad) * east.y,
      Math.sin(elevationRad) * up.z + Math.cos(elevationRad) * east.z,
    ),
  );
}

function gridAt(elevationRad: number): CasterRockGrid {
  const [x, y, z] = spheroidPoint(FIGURE, [FOOT_DIR.x, FOOT_DIR.y, FOOT_DIR.z]);
  return {
    figure: FIGURE,
    footM: vec3(x, y, z),
    sun: sunAt(elevationRad),
    withinM: 40,
    diametersM: [1, 3],
    seed: 0x7265_636b,
  };
}

/** The finest patch holding the unit direction `dir`. */
function keyOf(dir: Vec3): PatchKey {
  const { face, u, v } = xyzToFaceUv([dir.x, dir.y, dir.z]);
  const side = 2 ** LEVEL;
  return { face, level: LEVEL, i: Math.floor(uvToSt(u) * side), j: Math.floor(uvToSt(v) * side) };
}

/** A bake's heights, own and morph per vertex, every own height `heightM`. */
function flatHeights(heightM: number): Float32Array {
  const heights = new Float32Array(2 * PATCH_VERTICES_PER_SIDE * PATCH_VERTICES_PER_SIDE);
  for (let n = 0; n < heights.length; n += 2) {
    heights[n] = heightM;
  }
  return heights;
}

describe("the casters part's test rocks", () => {
  it("lays rocks none of which can shadow another's sun side", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    const plan = casterRockPlan(grid);
    expect(plan.length).toBeGreaterThan(40);
    expect(sunSideShadowed(plan, grid.sun)).toBeNull();
  });

  it("raises the one rock at the foot clear of the floor, and only that one", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    const raised = casterRockPlan(grid).filter((each) => each.raiseM > 0);
    expect(raised).toHaveLength(1);
    const [only] = raised;
    if (only === undefined) {
      throw new Error("one rock is raised");
    }
    expect(only.raiseM).toBeGreaterThan(only.rock.semiAxesM[2]);
    expect(norm(sub(only.rock.baseCentreM, grid.footM))).toBeLessThan(1e-6);
  });

  it("keeps every rock within its reach of the foot", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    for (const { rock } of casterRockPlan(grid)) {
      expect(norm(sub(rock.baseCentreM, grid.footM))).toBeLessThanOrEqual(grid.withinM + 0.01);
    }
  });

  it("finds a rock in another's shadow along the sun's azimuth", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    const [first] = casterRockPlan(grid);
    expect(first).toBeDefined();
    if (first === undefined) {
      return;
    }
    const up = first.rock.axes[2];
    const along = normalise(sub(grid.sun, scale(up, dot(grid.sun, up))));
    // 3 m from the first away from the sun: inside its reach and its shadow.
    const behind: CasterRock = {
      rock: {
        ...first.rock,
        baseCentreM: vec3(
          first.rock.baseCentreM.x - 3 * along.x,
          first.rock.baseCentreM.y - 3 * along.y,
          first.rock.baseCentreM.z - 3 * along.z,
        ),
      },
      raiseM: 0,
    };
    expect(sunSideShadowed([first, behind], grid.sun)).toEqual([0, 1]);
  });

  it("sets each rock a patch holds on the floor at its axis, and leaves the rest out", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    const plan = casterRockPlan(grid);
    const [first] = plan;
    expect(first).toBeDefined();
    if (first === undefined) {
      return;
    }
    const key = keyOf(first.rock.dir);
    const held = plan.filter(({ rock }) => {
      const other = keyOf(rock.dir);
      return other.face === key.face && other.i === key.i && other.j === key.j;
    });
    const laid = layCasterRocks(plan, key, flatHeights(-12.5));
    expect(laid.rocks).toHaveLength(held.length);
    expect(laid.raised).toBe(held.filter((each) => each.raiseM > 0).length);
    laid.rocks.forEach((rock, n) => {
      const planned = held[n];
      expect(planned).toBeDefined();
      if (planned === undefined) {
        return;
      }
      const heightM = -12.5 + planned.raiseM;
      expect(rock.groundHeightM).toBeCloseTo(heightM, 9);
      const lift = sub(rock.baseCentreM, planned.rock.baseCentreM);
      expect(dot(lift, rock.axes[2])).toBeCloseTo(heightM, 6);
    });
  });

  it("reads the floor at each rock's own place in its patch, bilinear between the vertices", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    const plan = casterRockPlan(grid);
    const [first] = plan;
    if (first === undefined) {
      throw new Error("the plan lays rocks");
    }
    const key = keyOf(first.rock.dir);
    const side = PATCH_VERTICES_PER_SIDE;
    // A sloped floor, 0.3 m a quad along x and −0.7 m along y.
    const heights = new Float32Array(2 * side * side);
    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        heights[2 * (y * side + x)] = 0.3 * x - 0.7 * y;
      }
    }
    const laid = layCasterRocks(plan, key, heights);
    expect(laid.rocks.length).toBeGreaterThan(0);
    for (const rock of laid.rocks) {
      const planned = plan.find((each) => each.rock.dir === rock.dir);
      const { u, v } = xyzToFaceUv([rock.dir.x, rock.dir.y, rock.dir.z]);
      const x = (uvToSt(u) * 2 ** LEVEL - key.i) * (side - 1);
      const y = (uvToSt(v) * 2 ** LEVEL - key.j) * (side - 1);
      expect(rock.groundHeightM).toBeCloseTo(
        0.3 * x - 0.7 * y + (planned?.raiseM ?? Number.NaN),
        4,
      );
    }
  });

  it("lays the raised rock in the patch that holds the foot", () => {
    const grid = gridAt((30 * Math.PI) / 180);
    const laid = layCasterRocks(casterRockPlan(grid), keyOf(FOOT_DIR), flatHeights(0));
    expect(laid.raised).toBe(1);
  });
});
