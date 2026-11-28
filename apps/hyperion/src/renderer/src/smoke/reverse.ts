/**
 * The smoke harness's `reverse` part (fix-black-edges-reverse; the owner's report, 2026-11-27):
 * the lit terrain seen low over the ground and backing away from it, as the free camera's reverse
 * flies, with no terrain texel drawn black.
 *
 * @remarks
 * The owner saw black at the edges of the terrain's geometry after flying the camera close to the
 * ground and backing up. The cause was the lit material's own: `shade_terrain` drew a texel black
 * wherever its shading normal faced away from the eye (`μ ≤ 0`), though the triangle under it faced
 * the eye. A normal tile is finer than the mesh it shades, and a morph blends a patch's normal and
 * its mesh towards its parent's apart, so that at a grazing look over relief (a ridge's far slope,
 * the ground towards the horizon) some visible texels' shading normals face away; low over the
 * ground and backing up, a frame holds many such texels along every silhouette.
 *
 * The world is the lit-terrain check's (`litTerrain.ts`): the Moon-like fixture's first survey,
 * its 3 × 3 block of level-7 patches blended to their parents, without air, under one Sun-like star
 * at the centre patch's zenith (within about 2° of every texel's) and nothing else, so that every
 * texel of the block is lit and a texel drawn as terrain at no light at all is the shading's black,
 * not a shadow's. The views stand 300 m over the centre
 * patch's origin looking 3° below the horizon across the block, then back away along their look to
 * 4 km behind it, rising as they go, as the reverse does; each is read back, at both settings'
 * vertex paths. Each frame must be finite at every texel, draw the block over a quarter of its
 * texels or more, and draw no terrain texel black.
 */

import { moonLikeFixture } from "../test/moonLikeFixture";
import { METER_CLASS } from "../view/post/meter";
import type { RenderEngine } from "../view/engine/types";
import type { Checks } from "./harness";
import { type BlockView, drawLitBlockViews } from "./litTerrain";

/** The views' height over the centre patch's origin, m, and their depression, degrees. */
const LOW_HEIGHT_M = 300;
const DEPRESSION_DEG = 3;

/** How far each view stands back along its look from the first, m: the reverse's path. */
const BACK_M = [0, 10, 40, 150, 500, 1_500, 4_000] as const;

/** The frames' scale over the lit-terrain check's 64 × 48, on each side. */
const FRAME_SCALE = 4;

/** The views: low over the ground, then backing away from it. */
export const REVERSE_VIEWS: ReadonlyArray<BlockView> = BACK_M.map((backM) => ({
  heightM: LOW_HEIGHT_M,
  depressionDeg: DEPRESSION_DEG,
  backM,
}));

/** What one frame of the part found: its terrain texels and those drawn black. */
export interface ReverseFrame {
  readonly terrain: number;
  readonly black: number;
  readonly finite: boolean;
}

/** A frame's terrain texels (its meter class a lit or an unlit body's) and those drawn black. */
export function reverseFrameOf(texels: Float32Array): ReverseFrame {
  let terrain = 0;
  let black = 0;
  for (let p = 0; 4 * p + 3 < texels.length; p += 1) {
    const meter = texels[4 * p + 3];
    if (meter !== METER_CLASS.litBody && meter !== METER_CLASS.unlitBody) {
      continue;
    }
    terrain += 1;
    if (texels[4 * p] === 0 && texels[4 * p + 1] === 0 && texels[4 * p + 2] === 0) {
      black += 1;
    }
  }
  return { terrain, black, finite: texels.every(Number.isFinite) };
}

/** The `reverse` part's check (the module's remarks), at both settings' vertex paths. */
export async function checkReverseEdges(engine: RenderEngine, checks: Checks): Promise<void> {
  const field = moonLikeFixture("first");
  for (const setting of ["high", "low"] as const) {
    // The settings run in order: each bakes, draws and reads back before the next allocates.
    // oxlint-disable-next-line no-await-in-loop
    const { frames, size } = await drawLitBlockViews(
      engine,
      setting,
      field,
      REVERSE_VIEWS,
      FRAME_SCALE,
    );
    const found = frames.map(reverseFrameOf);
    const texels = size.widthPx * size.heightPx;
    const pass =
      found.length === REVERSE_VIEWS.length &&
      found.every((frame) => frame.finite && frame.terrain >= 0.25 * texels && frame.black === 0);
    checks.check(
      `fix-black-edges-reverse the lit terrain backing away from the ground draws no texel black (${setting})`,
      pass,
      found
        .map(
          (frame, n) =>
            `${String(BACK_M[n] ?? 0)} m back: ${String(frame.black)} black of ${String(frame.terrain)} terrain texels${frame.finite ? "" : ", not finite"}`,
        )
        .join("; "),
    );
  }
}
