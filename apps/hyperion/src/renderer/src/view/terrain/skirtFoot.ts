/**
 * How far below its edge a lit patch's skirt foot strip hangs at least (fix-seam-pinholes): the
 * TypeScript twin of `shaders/terrainSurvey.wgsl`'s `skirt_foot_m`, which `lit_place` hangs the foot
 * by, and which the cluster records' bounds (`clusters/terrain.ts`) and the strips' measured stride
 * errors (`clusters/errors.ts`) take.
 *
 * @remarks
 * A foot hangs to min(h − f, 0) along the datum's normal, h its edge vertex's height above the datum
 * and f {@link skirtFootM}. Above the datum it reaches the datum. Below it, it hung the bake's skirt
 * depth alone, R05's bound on the patch's finer levels, which is 0 at the finest level (and
 * `f32`'s step of its heights, some 30 µm), so that it closed no crack along a patch's edge there:
 * a T-junction between two clusters drawn at different strides, under the rasteriser's sub-pixel
 * snap, or a stand-in's edge, which never moves, beside a measured patch's that the strides move by
 * up to its level's stride error (plan R14, R14.T3.c; `strideEdges.ts`). Each was a pinhole through
 * to nothing, which the composite draws black (fix-seam-pinholes: 153 in one frame of the Moon-like
 * survey 460 m under its datum). So the foot hangs at least {@link MIN_SKIRT_FOOT_M}: every patch
 * whose bake's depth is that or more hangs it as before, bit for bit.
 */

/**
 * The least depth a skirt's foot hangs below its edge, m: the least lip (`skirtLip.ts`'
 * `MIN_SKIRT_LIP_M`), over which the foot stands in for the terrain; well above the stride errors at
 * the levels whose bake's depth is under it (e₈ at most 0.1 m on the finest levels of the Moon-like
 * and Earth-like fixtures, fix-seam-pinholes' results) and any rounding.
 */
export const MIN_SKIRT_FOOT_M = 1;

/** The depth below its edge to which a skirt's foot hangs at least, m, of a bake's `skirtDepthM`. */
export function skirtFootM(skirtDepthM: number): number {
  return Math.max(skirtDepthM, MIN_SKIRT_FOOT_M);
}
