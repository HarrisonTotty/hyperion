/**
 * The headless smoke harness's page (R01.T9, Design note 17): it acquires the adapter through
 * `platform.ts`, loads the engine through `loadEngine.ts`, runs every check against read-back
 * frames and reports once to the harness's main process, which prints and judges the run.
 *
 * @remarks
 * Its variant comes in the query string: `default` runs the device as the adapter offers it,
 * `no-subgroups` requests it with subgroups and `depth-clip-control` withheld (T9.c; R10.T9.b's
 * pulled-back cascades). A fixture adds a broken shader to the
 * catalogue or makes external requests, either of which must fail the run. The part does too: the
 * groups are in thirty-four parts, 1 to 34, each a run of its own under the harness's
 * watchdog (perf-smoke, 2026-10-13), parts 2 to 6, 8 to 14 and 30 the atmosphere's CPU-twin groups
 * (R08.T6, R08.T7,
 * R08.T9.b, R08.T8.a, R08.T8.b, R08.T8.c, R08.T8.e, R08.T11, R08.T14.c, R08.T14.f, R08.T15.a.2),
 * part 4 with R05.T12.e's marches before them and part 6 with R05.T12.c's frames, parts 7, 15, 20
 * and 21 R10's terrain groups and part 16 R14.T3.c's ground under a grounded craft, part 17 R08.T8.d's
 * packed far limb's kernels and their general forms' check, part 13 R08.T14.c's thick read and R08.T14.f's correction, part 14
 * R08.T15.a.2's deck, part 25 R11.T2.a's decoration library, part 26 R11.T7.b's clouds, part 30
 * R08.T18.b's thermal forms and R08.T11's (T) row, part 32 R11.T9.c's ring slab (its materials'
 * catalogue and its frames against their twin; its captures stay with part 1's) and R11.T9.d's
 * particles (their field's placement against its twin and their frames), parts 33 and 34 R11.T4's
 * rocks (with R14.T5.c, and by the visibility buffer, R14.T5.e), the `scatter` part R11.T6's
 * decorative scatter, and part 1 every other; with no part given the page runs them all, in its
 * order.
 * Each part checks its path (T9.c) itself. R08.T6.f's slices and bands run in two groups: the
 * Saturn-class figure's in part 5, with R08.T6.i's layer edges, and Earth's, which took R08.T6.g's
 * Earth, in part 8, with R07.T8.e–f's cell pass for every record (`cellPass.ts`) after it;
 * R08.T11.b's face count in part 12; R08.T11.e's unread tables in two, a giant's in part 9 after
 * R08.T8.a's march band and Earth's in part 12 after R08.T11.b's face count; R08.T11.d's march
 * area in part 8 after R07.T8.e–g's cell pass, and its specialised march over the shared read in
 * part 12 after R08.T11.e's Earth; R08.T11.g's march for one band, edged, in part 8 after
 * R08.T11.d's march area, and its kernels' catalogue in part 9, first; R08.T6.b's kernels
 * over N terms in two, its medium of four
 * absorbers in part 6 and the others in part 2; R08.T9.b's surface lighting in two, Earth's and the
 * Saturn-class figure's, in part 11 before R08.T8.c's footprint; R08.T8.a's march band in part 9 (in part 6 it took the part from
 * 94 s to 140 to 146 s at a load of 2 to 5, the group 64 to 73 s, mostly its four atmospheres'
 * tables and kernels, 2026-10-21); R08.T7's several suns in part 10 with R08.T8.e's slot layers on
 * its binary, and R10.T16.g's datum inside the figure over the image last, with R02.T19's on
 * `TEST SATURN`'s spheroid (`datumFrame.ts`); R08.T8.b's far limb, with the composite from above
 * the top, in part 4 after R05.T12.e's marches, and its low pick, which has no twin, in part 1;
 * R08.T8.c's far limb's footprint, its frames from 10⁸ m at the output's own pixel, in part 11;
 * R08.T11's routes' rows, each its twins and its row's frame drawn untimed, last in its part: (T)'s
 * in part 30, whose catalogue compiles its thermal forms, (R)'s in part 13, whose compiles its thick
 * read, and (S)'s and (U)'s, their deck's marches compiled in their groups, in parts 6 and 2;
 * R08.T14.c's thick read in part 13, its kernels' catalogue first, then its kernels against their
 * twins on Earth, R08.T14.f's correction alone against its twins on Earth and its specialised march, and its kernels against their twins on a Saturn-class
 * figure in part 3 after R08.T6.g's heights; and part 7 R10.T10.b's lit terrain, R10.T10.e's
 * classes' curve in the lit-body kernel, R10.T10.c's
 * survey edge, R10.T11's wireframe terrain and R10.T9.b's cascades, part 21 R10.T16.b's shared pass
 * (on an engine of its own, whose device it destroys), part 15 R10.T16.c's frame with relief and
 * R14's levers' frames on it, and part 20 its surfaces on the datum and its symbology; part 27
 * plan R11's far ocean (R11.T8.b), its kernels and its twin; part 28 R11.T10.c's PNG round trip
 * through the harness's main process and VIEW's still mount, whose R11.T10.b job draws a small
 * still of flat colours into render targets of its own; part 31 R11.T10.e's stills of a body handed
 * over to its terrain, at twice the view's size and 2 × 2-tiled. Three groups of part 1 run only
 * when asked:
 * R08.T8.c's far limb's timings and, after them, R08.T11's photorealistic frame's timings
 * (`frameTiming.ts`), after the low pick, when the run lifted timestamp quantization (`gpuTiming`,
 * the hardware runs of R01.T11), and R08.T8.c's far limb captures, after R07.T10.c's eclipse
 * captures and fix-view-light's of the view's light, with the other captures, and R02.T19.b's datum
 * captures after them; a plain
 * `just test-render` runs none of them.
 *
 * The `twins` part (plan R07, perf-bodies-pass) holds the airless twins' catalogue and the checks
 * that the lit modules drawn by them draw their modules' bytes on an airless body (`cellPass.ts`,
 * `litTerrain.ts`, `airlessPasses.ts`): named, as the ladder is, not numbered. The rocks' twins are
 * checked in part 34's frames, whose world the rocks need (`terrainFrame.ts`' `checkRocksByIds`).
 *
 * The `ladder` part (plan R12, R12.T7.a; `ladder.ts`) runs at the setting its query names, `high` or
 * `low`: what that setting's own code makes, made and drawn at it, and found in the catalogue, so
 * that a setting left to rot fails the run; with no part given the page runs it at both.
 *
 * The `reverse` part (fix-black-edges-reverse; `reverse.ts`) draws the lit terrain from low over the
 * ground backing away from it, as the free camera's reverse flies, and fails on a terrain texel
 * drawn black: named, as the casters' is. Then it flies the same reverse through the live pass over
 * steep ground below the datum (fix-seam-pinholes; `reverseGround.ts`), and fails on a pinhole
 * through a seam between patches.
 *
 * With `transfer` in its query (`--smoke-transfer`; plan R10, R10.T15.b) the page runs R03.T15's
 * transfer check instead of every group (`transfer.ts`): no adapter, only the server's socket.
 */

import { checkPlacedRocks, checkRockBake } from "./rocks";
import {
  ATMOSPHERE_DECK_ENTRIES,
  ATMOSPHERE_LIMB_ENTRIES,
  ATMOSPHERE_THICK_LEVER_ENTRIES,
  ATMOSPHERE_ONE_BAND_ENTRIES,
  ATMOSPHERE_THERMAL_ENTRIES,
  ATMOSPHERE_THICK_ENTRIES,
  DISC_AIR_ENTRIES,
  DISC_EMISSIVE_AIR_ENTRIES,
  THERMAL_ENTRIES,
  TABLE_ONLY_ENTRIES,
  AIRLESS_ENTRIES,
  MARCH_TABLE_ONLY_ENTRIES,
  OCEAN_ENTRIES,
  RING_ENTRIES,
  PACKED_CELL_ENTRIES,
  CLOUD_ENTRIES,
  DECORATION_ENTRIES,
  INSTANCE_ENTRIES,
  LEAN_BODY_ENTRIES,
  LEANER_BODY_ENTRIES,
  LEANER_TWIN_ENTRIES,
  ROCK_ENTRIES,
  SCATTER_ENTRIES,
  TERRAIN_DECORATION_ENTRIES,
  WGSL_CATALOGUE,
} from "../view/engine/catalogue";
import { loadRenderEngine } from "../view/engine/loadEngine";
import {
  type CapabilityOverrides,
  type GpuCapabilities,
  requestAdapterOutcome,
  styleAvailability,
} from "../view/engine/platform";
import { GraphicsStatusStore, initialGraphicsStatus } from "../view/engine/status";
import {
  captureAscent,
  captureAtmosphere,
  type CapturedImage,
  captureFarLimb,
  checkAtmosphereFrames,
  checkAtmosphereHeights,
  checkAtmosphereLayerEdges,
  checkAtmosphereSlicesEarth,
  checkAtmosphereSlicesSaturn,
  checkAtmosphereSteps,
  checkAtmosphereTables,
  checkAtmosphereTwins,
  checkAtmosphereTwinsFourAbsorbers,
  checkBinarySlotLayers,
  checkFaceCount,
  checkFarLimb,
  checkFarLimbEdge,
  checkFarLimbFootprint,
  checkLowPick,
  checkCompositeArea,
  checkCompositeBehind,
  checkSurfaceTransmittance,
  checkMarchArea,
  checkMarchBand,
  checkMarchOneBand,
  checkMarchOverBody,
  checkMarchPackedGeneral,
  checkMarchTableBySlot,
  checkMarchTableShared,
  checkThickMarchLeversBySlot,
  checkThickMarchLeversShared,
  checkMarchSpecialised,
  checkCorrectionFrameTwinsEarth,
  checkRoutedTwins,
  checkThermalFrameTwins,
  checkBelowDeckFrameTwins,
  checkDeckFrameTwins,
  checkDeckThermalFrameTwins,
  checkThickFrameTwinsEarth,
  checkThickFrameTwinsSaturn,
  checkThickMarchSpecialised,
  checkSeveralSuns,
  checkSurfaceLightingEarth,
  checkSurfaceLightingBelowDeck,
  checkSurfaceLightingSaturn,
  checkSurfaceLightingThickEarth,
  checkSourceTableEarth,
  checkSourceTableSaturn,
  checkUnreadEarth,
  checkUnreadGiant,
  timeFarLimb,
} from "./atmosphere";
import { checkAtmosphereFrame } from "./atmosphereFrame";
import {
  checkAirlessTwins,
  checkCellPassEveryRecord,
  checkLeanCuts,
  checkLeanForms,
  checkLeanScreen,
  checkSourceTableFrames,
  checkSourceTableTwins,
} from "./cellPass";
import { checkDiscAir, checkJupiterDiscAir } from "./discAir";
import { checkThermalDiscs, checkThermalLeanForms } from "./thermal";
import { captureDatum, checkDatumFrame } from "./datumFrame";
import { checkRoutedRow, type RoutedRow, timeAtmosphereFrame } from "./frameTiming";
import {
  handJupiterDeckMedium,
  oneSheetOf,
  type RoutedMedium,
  selfLuminousEarthMedium,
  titanHazeMedium,
  venusDeckMedium,
  withoutOblateTwinMisses,
} from "./frameTimingScene";
import { checkBlendComputeCube, checkMaterialState, checkSplatRefused } from "./blending";
import { checkBloom } from "./bloom";
import {
  checkCloudCatalogue,
  checkCloudLayerDraw,
  checkCloudTwins,
  checkCloudVolumeDraw,
  captureClouds,
} from "./clouds";
import { captureCloudScenes } from "./cloudScenes";
import { BROKEN_ENTRY, checkCatalogue, makeExternalRequests, type SmokeFixture } from "./catalogue";
import { checkIdTarget } from "./idTarget";
import { checkInstanceCull, checkInstancesAboveClusters, checkParticleFaces } from "./instances";
import { captureRings, checkRingSlab } from "./rings";
import { checkRingParticles } from "./ringParticles";
import { checkPebbles, checkScatterCull } from "./scatter";
import { checkReverseEdges } from "./reverse";
import { checkReverseGround } from "./reverseGround";
import { checkDepthLayers } from "./depthLayers";
import { captureEclipse, checkEclipse } from "./eclipse";
import { captureViewLight } from "./viewLight";
import { captureViewLightAir } from "./viewLightAir";
import { addCanvas, checkClearAndTriangle, checkDepthCullBias, checkThreeCanvases } from "./frames";
import { Checks } from "./harness";
import { checkHeightWorker } from "./heightWorker";
import { checkHistogram } from "./histogram";
import {
  captureCoast,
  checkOceanCloudShadow,
  checkOceanFar,
  checkOceanNear,
  checkOceanPass,
  checkOceanShore,
} from "./ocean";
import { checkClassCurveSeam, checkLitBody } from "./litBody";
import { checkLitTerrain, checkLitTerrainAirlessTwins } from "./litTerrain";
import { checkAirlessPassTwins } from "./airlessPasses";
import { checkClusterCull } from "./clusterCull";
import { checkClusterGrid } from "./clusterGrid";
import { checkOcclusionCull } from "./occlusionCull";
import { captureSurveyLimb, checkSurveyEdge } from "./surveyEdge";
import { captureOccultation, checkMeshBodies } from "./meshBodies";
import { checkSkyBake, checkSkyBand, checkSkyDisc } from "./sky";
import { checkPhotoreal } from "./photoreal";
import {
  capturePlanetshineSlopes,
  checkBodies,
  checkClassMap,
  checkPhotorealFrame,
  checkSpriteDepth,
} from "./bodies";
import { runChildWindow } from "./childWindow";
import { checkTransfer } from "./transfer";
import { checkLadder } from "./ladder";
import { QUALITY_SETTINGS, type QualitySetting } from "../view/quality/qualitySetting";
import { runSoak } from "./soak";
import { captureSpike } from "./spike";
import { captureTerrain, checkTerrainFrames, checkTerrainResources } from "./terrain";
import { checkTonemap } from "./tonemap";
import { TwinPool, twinWorkerCount } from "./twinPool";
import { checkTwins } from "./twins";
import { checkDecorationTwin, checkTerrainDecorationTwin } from "./decoration";
import { checkDetailSets } from "./detailSets";
import { checkSpatialStrokeContrast } from "./spatial";
import { checkStrokeContrast } from "./strokeContrast";
import { checkStills, checkStillsAtSize, smokeStills } from "./stills";
import { checkWireframe } from "./wireframe";
import {
  checkMeshCasters,
  checkShadowCascades,
  checkSharedPass,
  checkVisibilityCascades,
} from "./sharedPass";
import {
  checkOcclusionByIds,
  checkRocksByIds,
  checkStridesUnderCraft,
  checkDecorationThroughPass,
  checkScatterThroughPass,
  checkTerrainFrame,
  checkTerrainFrameSymbology,
  checkVisibilityFrame,
  checkVisibilityThroughRenderer,
} from "./terrainFrame";
import { checkWireframeTerrain } from "./wireframeTerrain";
import { checkForcedLoss, checkOneLayerArrays, checkTargetsAsyncIndirectTiming } from "./work";

/** What the page reports, as `src/smoke/result.ts` reads it. */
interface Report {
  readonly variant: string;
  readonly adapter: string | null;
  readonly capabilities: string | null;
  readonly checks: Checks["list"];
  readonly setupError: string | null;
  /** R05.T12.c's comparison frames, when the run was asked for them. */
  readonly images?: ReadonlyArray<CapturedImage>;
}

/**
 * The page's variants and the capabilities each withholds.
 *
 * @remarks
 * `no-subgroups` also withholds `depth-clip-control` (plan R10, R10.T9.b): SwiftShader offers it
 * in `just test-render` (the depth-layers group logs "depth-clip-control yes"), as R01's record of
 * its engine task has it ("the rest present") and `platform.test.ts`' `SWIFTSHADER_FEATURES` now
 * does, so the default run takes the shadow cascades' unclipped path, `unclippedDepth` pancaking the
 * casters in front, and `no-subgroups` the pulled-back near plane that every adapter without the
 * feature takes (decision-r10-t9b-design D2). It withholds `primitive-index` too (plan R14,
 * R14.T2.c), so that on an adapter that offers it the default run's ID raster takes the triangle
 * from `primitive_index` and `no-subgroups`' draws de-indexed; SwiftShader offers neither run it
 * (Electron 45.1.0, 2026-11-04), so both draw de-indexed there.
 */
const VARIANTS: Readonly<Record<string, CapabilityOverrides | undefined>> = {
  default: undefined,
  "no-subgroups": {
    withholdSubgroups: true,
    withholdShaderF16: false,
    withholdDepthClipControl: true,
    withholdPrimitiveIndex: true,
  },
};

/**
 * A part of the page's groups: 2 to 6, 8 to 14 and 30 the atmosphere's CPU-twin groups (R08.T6,
 * R08.T7, R08.T9.b, R08.T8.a, R08.T8.b, R08.T8.c, R08.T8.e, R08.T11), whose twins outweigh their
 * GPU work (2 R08.T6.b's but its medium of four absorbers, 3 R08.T6.g's, 4 R08.T8.b's far limb, with the
 * composite from above the top, 5 R08.T6.f's Saturn-class figure and R08.T6.i's layer edges, 6
 * R08.T6.b's medium of four absorbers, 8 R08.T6.f's Earth, R08.T11.d's march area and R08.T11.g's
 * march for one band, edged, 9 R08.T11.g's kernels' catalogue, R08.T8.a's march band, R08.T18.a's
 * thermal emission with its emissive forms' catalogue and R08.T16.b's disc air with its air forms'
 * catalogue, 10 R08.T7's several suns, R08.T8.e's slot
 * layers on its binary and R10.T16.g's datum over the image, 11
 * R08.T9.b's Earth and Saturn-class figure and R08.T8.c's far limb's footprint, 12 R08.T11.b's
 * face count, R08.T11.e's Earth and R08.T11.d's specialised march over the shared read), 7, 15, 20
 * and 21 R10's terrain groups (R10.T10.b, T10.c, T11, T16 and T9.b; 15 and 20 R10.T16's frame, 21
 * its shared pass), which took part 6
 * to 163 s at a load of 2 once R10.T9.b's cascades joined them (2026-10-21), and 1 every other
 * group but R05.T12.e's and
 * R05.T12.c's frames, which
 * parts 4 and 6 run first, before their twins start, to even the parts out (R08.T9.b's lit
 * materials, larger, took part 1 past 150 s under load), R08.T8.b's low pick, which has no twin,
 * among them; part 1 also takes the captures, R08.T8.c's far limb's among them, when asked, under
 * the same watchdog, and R08.T8.c's far limb's timings and R08.T11's photorealistic frame's
 * timings when the run lifted timestamp quantization (`gpuTiming`), under an allowance of their
 * own (`result.ts`' `GPU_TIMING_WATCHDOG_MS`).
 *
 * @remarks
 * R08.T8.c's footprints, whose nodes the twins and SwiftShader march on every limb from above the
 * top, took part 4 past its 180 s watchdog (R05.T12.e 89 s, R08.T7 54 s, R08.T8.b's far limb
 * about 40 s) and parts 2, 3, 5 and 6 to 149 to 159 s (2026-10-22), so parts 8 and 9 joined, and
 * R08.T6.i, R08.T6.f's Earth, R08.T8.a's march band and R08.T7 moved to them and to part 5: at
 * those figures part 3 holds 122 s, part 4 129, part 5 117, part 6 80, part 9 130 and part 8 68
 * with R08.T8.c's footprint beside it, every part about 130 s at most but part 2, R08.T6.b's alone
 * at 149 s. R08.T8.e's slot layers and the ray march's kernel by slot then took part 2 past the
 * watchdog (175 s at 100bee27's gate), so R08.T6.b's medium of four absorbers moved to part 6 in a
 * group of its own (59 to 67 s) and R08.T9.b's Saturn-class figure to part 2 (19 s): on SwiftShader
 * at a load of 7 to 12 part 2 holds 140 s (R08.T6.b's group 116 s) and part 6 122 to 124 s
 * (2026-10-23). With the slot layers' texel checks (R08.T6.b's absorbing media and R08.T7's binary)
 * part 2 holds 141 s, part 5 119, part 6 133 to 137 and part 9 158 to 160 at a load of 7 to 14, so
 * the binary's, with its kernel arm, left R08.T7's group for a group of its own (13 s), and with it
 * in part 1 part 9 held 152 to 154 s (R08.T8.a's march band 79 to 81 s, R08.T7's 71 s) and part 1
 * 122 to 123 s at a load of 8 to 11 (2026-10-23). No group of part 9 fitted another part whole, so
 * part 10 joined, with R08.T7's several suns and the binary's slot layers beside it: on the whole
 * render at a load of 9 to 20 (median 14) part 1 holds 131 s, part 9 88 s and part 10 98 s
 * (R08.T7's 79 s, the binary's slot layers 15 s), its runs 3 s outside their groups, Electron's
 * start, the adapter and the page's load (2026-10-23). Part 8 then
 * stood at 151 to 153 s at a load of 8 to 13 (R08.T6.f's Earth 86 to 87 s, R08.T8.c's footprint
 * 64 s), so part 11 joined too, with R08.T8.c's footprint alone. On the whole render at a load of
 * 9 to 20 (median 14), each part's longer variant: part 1 131 s, 2 149, 3 121, 4 138, 5 131, 6 154,
 * 7 126, 8 93 (R08.T6.f's Earth 91 s), 9 88, 10 98 and 11 51 (the footprint 50 s), each run 1 to
 * 7 s outside its groups; the whole render 1,281 s, parts 9 and 10 together 186 s and parts 8 and
 * 11 144 s against 152 to 154 s and 151 to 153 s as one part each at a load of 8 to 13, so the two
 * parts' starts and their twins set up again cost about 30 s of the render's wall clock
 * (2026-10-23). R08.T11.b's face count (49 to 69 s) took part 8 past the watchdog beside
 * R07.T8.e–f's cell pass (185 s at a load of 13, R08.T6.f's Earth 79 s), so part 12 joined, with
 * it (2026-10-27), and R08.T11.e's Earth (60 s), which took part 10 to 164 s, after it.
 * R10.T16.g's datum group then moved from part 11 to part 10, last there, as R02.T19 added its five
 * airless `TEST SATURN` frames (decision-r02-t19-leans, item 5): at 1808146a's gate, at a load of 5
 * to 7, part 10 held 81 and 85 s and part 11 130 and 135 s, the group 27 and 31 s of it (part 11
 * 153 to 154 s at e64fcb9b's). With the move, on R02.T19's tree before its gate at a load of 3 to
 * 8, part 10 held 116 and 119 s (the group 36 and 34 s) and part 11 119 s on both variants
 * (2026-10-27). R08.T14.c's thick read then brought its kernels' catalogue (some 33 s at part 1's
 * pace, which took part 1 past the watchdog), its twins on Earth and on a Saturn-class figure and
 * its specialised march. At the last four gates parts 9, 11 and 12 had run 51 to 131 s, 86 to
 * 133 s and 46 to 135 s, which the catalogue, the Earth's twins and the specialised march would
 * take to some 160 to 166 s at their slowest, so part 13 joined, with those three; the
 * Saturn-class figure's twins, the smallest, went to part 3 (67 to 126 s) (2026-10-27). The datum
 * group moved again, to part 24 (49 s) after plan R07's packed cells, when the airless twins'
 * compiles beside part 10 took it past its watchdog (346 s of 360 at BASE alone at a pod's load of
 * 36 to 49; 2026-11-19): part 10 then held 251 s and part 24 218 s (in the twins' part beside their
 * checks it took that part to 320 s).
 * R08.T15.a.2's deck brought its marches' catalogue and its twins on Earth and on a Saturn-class
 * figure, which part 13 (156 s on a pod at R08.T14.d.1's gate) and part 9 (112 s) could not take
 * whole, so part 14 joined, with both (2026-10-30). R14's levers took part 7 to 238 to 242 s of
 * its 360 s scaled watchdog on a pod, R10.T16's frame 124 to 127 s of it, so part 15 joined, with
 * that frame alone (2026-11-02). R14.T3.c's ground under a grounded craft streams a pass of its own
 * to the finest level about the craft, some 90 s on a pod, which took part 15 to 262 s, so part 16
 * joined, with that check alone (2026-11-03). R08.T8.d's packed far limb brought eighteen march
 * kernels' catalogue (some 120 s on a pod) and its general forms' frames on the Saturn-class
 * figure (some 45 s), so part 17 joined, with those two, and part 16 keeps its check alone
 * (2026-11-03). Part 15 stood at 317 s of its 360 s on a 32-CPU pod (2026-11-05), so plan R14's
 * frame by the visibility buffer (R14.T2.c to T2.e), which streams a pass of its own and compiles
 * the shading's forms, took part 18, alone, and its frame under the high setting's cascades, which
 * streams R10.T9.b's pose's pass of its own, part 19 (part 7 stood at 293 s of its 360 s). Part 15
 * still stood at 347 s of its 360 s on a pod (2026-11-06), so the frame's surfaces on the datum
 * and its symbology over the image, with R14.T3.d over the ridge and R14.T1.e's overlay depths
 * (some 180 s of it), took part 20, its relief settled again; and part 7 at 323 s, so R10.T16.b's
 * shared pass (157 s) took part 21.
 * Part 15's ridge check by the visibility buffer with the two-pass occlusion (R14.T2.d), which
 * streams the ridge's pass again and compiles the shading's forms, took part 22, alone
 * (2026-11-05). Part 18 stood at 272 s of its 360 s on a pod, part 22 at 239 s, the renderer's
 * preparation some 130 s of each: the frames by IDs through the renderer took part 23, alone, and
 * part 22 composes its frames as the renderer does (2026-11-06; parts 20 and 21 on their lane).
 * Plan R07's packed `disc cells` kernels, every form with its table-only twin (some 63 s on a pod),
 * took parts 9, 16 and 17 past their watchdogs under a pod's load (2026-11-05), so they took part
 * 24, alone (their lane's part 20). Plan R11's decoration library against its reference (R11.T2.a),
 * its kernels' catalogue and the generated detail sets (R11.T2.c) took part 25, alone, so that no
 * part near its watchdog grows (2026-11-13). Plan R11's clouds (R11.T7.b), their kernels'
 * catalogue, their field, optics and ground's tap against their twins and their layer's draw, took
 * part 26, alone (2026-11-13). Plan R11's far ocean (R11.T8.b), its kernels and its twin, took part
 * 27, its own (2026-11-14). Part 12 stood at 324 to 336 s of its 360 s under a pod's load and ended
 * gates on its watchdog, so R08.T18.b's thermal forms, their twins and R08.T11's (T) row, which
 * draws by them, took part 30 (2026-11-14; parts 28 and 29 then other lanes'). Plan R11's still
 * mount and its PNG round trip through the harness's main process (R11.T10.c) and its job's small
 * still of flat colours (R11.T10.b) took part 28, alone (2026-11-14). Plan R14's instance path
 * (R14.T5.d) took part 29, alone: its kernels' catalogue, the instance cull against its twin over
 * 10⁶ instances and their SwiftShader frame, a particle's faces, and the instances above the
 * cluster cull folded past 65,535 (2026-11-13; parts 25 to 28 are the lanes' beside it). Plan
 * R11's authoritative rocks (R11.T4, with R14.T5.c) took part 33, alone: their materials'
 * catalogue, the height worker's bake of finest patches with their rocks and its cost, the
 * procedural builder's worker against the render thread, and placed rocks drawn (2026-11-18). Their
 * frame by the visibility buffer against the forward one (R14.T5.e), which streams a world of its
 * own about a grounded craft, took part 34, alone (2026-11-18). Plan R11's decorative scatter
 * (R11.T6.a–b) took a part of its own by name, `scatter`, alone: its kernels' and materials'
 * catalogue, the cull against its twin, and the pass over a generated world on each vertex path
 * (2026-11-18; landed beside the rocks as a named part, its lane's part 31 being the stills').
 * Plan R14's rocks cast into the cascades (R14.T6.c), which streams a high pass and a low one of
 * its own about a grounded craft, took a named part, `casters`, alone (2026-11-25): named, so that
 * the lanes landing beside it, which add numbered parts, take none of the same number. The free
 * camera's reverse over the lit terrain (fix-black-edges-reverse) took one too, `reverse`.
 * Plan R11's
 * decoration on the terrain (R11.T2.b) took a named part, `decoration`, alone (2026-11-26): its
 * decorated forms', their twins' and its hook's twin's catalogue, the hook against its reference,
 * and a decorated pass over a generated world with its sets, drawn against itself with decoration
 * withheld, by the plain forms and by its airless twins.
 */
type PagePart =
  | 1
  | 2
  | 3
  | 4
  | 5
  | 6
  | 7
  | 8
  | 9
  | 10
  | 11
  | 12
  | 13
  | 14
  | 15
  | 16
  | 17
  | 18
  | 19
  | 20
  | 21
  | 22
  | 23
  | 24
  | 25
  | 26
  | 27
  | 28
  | 29
  | 30
  | 31
  | 32
  | 33
  | 34
  // Plan R07's airless twins (perf-bodies-pass), a part of their own by name.
  | "twins"
  // Plan R12's ladder (R12.T7.a): a run per setting, which its query names (`ladder.ts`).
  | "ladder"
  // Plan R11's decorative scatter (R11.T6.a–b): a part of its own, by name, beside the ladder.
  | "scatter"
  // Plan R14's rocks cast into the cascades (R14.T6.c).
  | "casters"
  // The free camera's reverse over the lit terrain (fix-black-edges-reverse).
  | "reverse"
  // Plan R11's decoration on the terrain (R11.T2.b).
  | "decoration";

/** The part a run's query names, `all` for none, or `null` for one that is not a part. */
function partOf(value: string | null): PagePart | "all" | null {
  switch (value) {
    case null:
    case "all":
      return "all";
    case "1":
      return 1;
    case "2":
      return 2;
    case "3":
      return 3;
    case "4":
      return 4;
    case "5":
      return 5;
    case "6":
      return 6;
    case "7":
      return 7;
    case "8":
      return 8;
    case "9":
      return 9;
    case "10":
      return 10;
    case "11":
      return 11;
    case "12":
      return 12;
    case "13":
      return 13;
    case "14":
      return 14;
    case "15":
      return 15;
    case "16":
      return 16;
    case "17":
      return 17;
    case "18":
      return 18;
    case "19":
      return 19;
    case "20":
      return 20;
    case "21":
      return 21;
    case "22":
      return 22;
    case "23":
      return 23;
    case "24":
      return 24;
    case "25":
      return 25;
    case "26":
      return 26;
    case "27":
      return 27;
    case "28":
      return 28;
    case "29":
      return 29;
    case "30":
      return 30;
    case "31":
      return 31;
    case "32":
      return 32;
    case "33":
      return 33;
    case "34":
      return 34;
    case "twins":
      return "twins";
    case "ladder":
      return "ladder";
    case "scatter":
      return "scatter";
    case "casters":
      return "casters";
    case "reverse":
      return "reverse";
    case "decoration":
      return "decoration";
    default:
      return null;
  }
}

/** The setting a `ladder` run's query names, or `null` for none or one that is not a setting. */
function settingOf(value: string | null): QualitySetting | null {
  return value === "high" || value === "low" ? value : null;
}

/** Whether `value` is a known fixture. */
function isFixture(value: string): value is SmokeFixture {
  return value === "none" || value === "broken-wgsl" || value === "external-fetch";
}

/** The capability line: the path each feature puts the run on. */
function capabilityLine(capabilities: GpuCapabilities): string {
  return [
    `subgroups ${capabilities.subgroups ? `yes (min ${capabilities.subgroupMinSize ?? "?"})` : "no"}`,
    `shader-f16 ${capabilities.shaderF16 ? "yes" : "no"}`,
    `timestamp-query ${capabilities.timestampQuery ? "yes" : "no"}`,
    `float32-blendable ${capabilities.float32Blendable ? "yes" : "no"}`,
    `rg11b10 ${capabilities.rg11b10Renderable ? "yes" : "no"}`,
    `primitive-index ${capabilities.primitiveIndex ? "yes" : "no"}`,
    `sub-pixel bits ${String(capabilities.subpixelBits)}`,
  ].join(", ");
}

/** Every device the page's adapters hand out, so that the loss check can destroy the engine's. */
const devices: GPUDevice[] = [];

/** Wraps `navigator.gpu.requestAdapter` so that each adapter's devices are recorded. */
function recordDevices(gpu: GPU): void {
  const request = gpu.requestAdapter.bind(gpu);
  gpu.requestAdapter = async (options?: GPURequestAdapterOptions): Promise<GPUAdapter | null> => {
    const adapter = await request(options);
    if (adapter !== null) {
      const requestDevice = adapter.requestDevice.bind(adapter);
      adapter.requestDevice = async (descriptor?: GPUDeviceDescriptor): Promise<GPUDevice> => {
        const device = await requestDevice(descriptor);
        devices.push(device);
        return device;
      };
    }
    return adapter;
  };
}

async function run(
  variant: string,
  fixture: SmokeFixture,
  part: PagePart | "all" | null,
  ladderSetting: QualitySetting | null,
): Promise<Report> {
  const failed = (setupError: string): Report => ({
    variant,
    adapter: null,
    capabilities: null,
    checks: [],
    setupError,
  });
  if (part === null) {
    return failed(
      "the part asked for is not 1 to 34, twins, scatter, ladder, casters, reverse, decoration or all",
    );
  }
  if (part === "ladder" && ladderSetting === null) {
    return failed("the ladder's part runs at a setting, high or low, and none was given");
  }
  const gpu: unknown = Reflect.get(navigator, "gpu");
  if (gpu === undefined) {
    return failed("navigator.gpu is absent: no WebGPU");
  }
  recordDevices(navigator.gpu);
  const outcome = await requestAdapterOutcome(navigator.gpu);
  if (outcome.kind !== "adapter") {
    return failed(`no adapter: ${outcome.kind}`);
  }
  const { summary } = outcome;
  const checks = new Checks();
  const status = new GraphicsStatusStore(initialGraphicsStatus("vulkan", gpuTiming));
  const engine = await loadRenderEngine(
    outcome,
    status,
    VARIANTS[variant] === undefined ? {} : { overrides: VARIANTS[variant] },
  );
  const device = devices.at(-1);
  const capabilities = capabilityLine(engine.capabilities);
  if (fixture === "external-fetch") {
    await makeExternalRequests();
  }

  // T9.c: the adapter summary, and the path the run is on.
  checks.check(
    "T9.c SwiftShader is a fallback adapter",
    summary.architecture !== "swiftshader" || summary.fallback,
    `${summary.vendor}/${summary.architecture}, fallback ${String(summary.fallback)}`,
  );
  // The harness's own launch mode, under which the client refuses the style (R01.T16 alone lifts it).
  const styles = styleAvailability(summary, status.getSnapshot().launchMode);
  checks.check(
    "T9.c the photorealistic style is refused on a fallback adapter",
    !summary.fallback || !styles.photorealistic,
    `photorealistic ${String(styles.photorealistic)}`,
  );
  // The default run takes the subgroup path wherever the adapter offers subgroups, so that T10's
  // twins run on both paths across the two variants; the no-subgroups run never does.
  checks.check(
    `T9.c the ${variant} run is on its path`,
    variant === "no-subgroups"
      ? !engine.capabilities.subgroups
      : engine.capabilities.subgroups === outcome.capabilities.subgroups,
    `${capabilities}; the adapter offers subgroups: ${outcome.capabilities.subgroups ? "yes" : "no"}`,
  );
  const rounding = status.getSnapshot().targetRounding;
  checks.check(
    "T9.i the rounding probe settles rgba16float",
    rounding.rgba16float !== "unknown",
    `targetRounding ${JSON.stringify(rounding)}`,
  );

  // The atmosphere's CPU twins, computed beside the GPU's work; its workers start with its first job.
  const twins = new TwinPool(twinWorkerCount(navigator.hardwareConcurrency, twinWorkersAsked));
  /** Runs a group of `of`, the part of the page it belongs to, if this run runs that part. */
  const group = async (of: PagePart, name: string, work: () => Promise<void>): Promise<void> => {
    if (part === "all" || part === of) {
      await checks.group(name, work);
    }
  };

  // R08.T14.c's thick read's kernels are compiled in part 13, first: with them part 1's catalogue
  // took 33 s more under load, the part past its watchdog. R08.T11.g's one-band march's two are
  // compiled in part 9, first: with them part 1 went from 170 s to past its watchdog on one variant
  // on a slower machine (4 vCPU, 2026-10-29). R08.T18.a's emissive forms are compiled in part 9 too,
  // the lightest, beside their twin's group, and R08.T16.b's air forms after them, and R08.T18.b's
  // forms with both after those. R08.T18.b's thermal forms of the per-frame kernels are compiled in
  // part 30, beside their twins' group.
  const thin = WGSL_CATALOGUE.filter(
    (entry) =>
      !ATMOSPHERE_LIMB_ENTRIES.includes(entry) &&
      !ATMOSPHERE_THICK_ENTRIES.includes(entry) &&
      !ATMOSPHERE_DECK_ENTRIES.includes(entry) &&
      !ATMOSPHERE_ONE_BAND_ENTRIES.includes(entry) &&
      !ATMOSPHERE_THERMAL_ENTRIES.includes(entry) &&
      !THERMAL_ENTRIES.includes(entry) &&
      !DISC_AIR_ENTRIES.includes(entry) &&
      !DISC_EMISSIVE_AIR_ENTRIES.includes(entry) &&
      !TABLE_ONLY_ENTRIES.includes(entry) &&
      !AIRLESS_ENTRIES.includes(entry) &&
      !MARCH_TABLE_ONLY_ENTRIES.includes(entry) &&
      !PACKED_CELL_ENTRIES.includes(entry) &&
      !CLOUD_ENTRIES.includes(entry) &&
      !DECORATION_ENTRIES.includes(entry) &&
      !INSTANCE_ENTRIES.includes(entry) &&
      !LEAN_BODY_ENTRIES.includes(entry) &&
      !LEANER_BODY_ENTRIES.includes(entry) &&
      !LEANER_TWIN_ENTRIES.airless.includes(entry) &&
      !LEANER_TWIN_ENTRIES.tableOnly.includes(entry) &&
      !ROCK_ENTRIES.includes(entry) &&
      !SCATTER_ENTRIES.includes(entry) &&
      !TERRAIN_DECORATION_ENTRIES.includes(entry) &&
      !ATMOSPHERE_THICK_LEVER_ENTRIES.includes(entry) &&
      !RING_ENTRIES.includes(entry) &&
      !OCEAN_ENTRIES.includes(entry),
  );
  const entries = fixture === "broken-wgsl" ? [...thin, BROKEN_ENTRY] : thin;
  await group(1, "T9.b catalogue", () => checkCatalogue(engine, status, entries, checks));
  await group(13, "T9.b catalogue: the thick read's kernels", () =>
    checkCatalogue(engine, status, ATMOSPHERE_THICK_ENTRIES, checks),
  );
  await group(9, "T9.b catalogue: the one-band march's kernels", () =>
    checkCatalogue(engine, status, ATMOSPHERE_ONE_BAND_ENTRIES, checks),
  );
  // R08.T9.b's lever's table-only twins, in part 16, the lightest (36 s at 0e466e0's gate).
  await group(16, "T9.b catalogue: the table-only twins", () =>
    checkCatalogue(engine, status, TABLE_ONLY_ENTRIES, checks),
  );
  // Plan R07's airless twins, in their own part, beside their checks (perf-bodies-pass).
  await group("twins", "T9.b catalogue: the airless twins", () =>
    checkCatalogue(engine, status, AIRLESS_ENTRIES, checks),
  );
  await group("twins", "plan R07: airless bodies drawn by their airless twins", () =>
    checkAirlessTwins(engine, checks),
  );
  await group("twins", "plan R07: the lit terrain drawn by its airless twins", () =>
    checkLitTerrainAirlessTwins(engine, checks),
  );
  await group("twins", "plan R07: the clouds and the seas drawn by their airless twins", () =>
    checkAirlessPassTwins(engine, checks),
  );
  // R08.T8.e's table's march twins, in part 16 after R08.T9.b's.
  await group(16, "T9.b catalogue: the march's table-only twins", () =>
    checkCatalogue(engine, status, MARCH_TABLE_ONLY_ENTRIES, checks),
  );
  // R11.T9.c's ring slab, in part 32 with its frames' checks (plan R11's own part, as part 1 stood
  // near its watchdog).
  await group(32, "T9.b catalogue: the rings' slabs", () =>
    checkCatalogue(engine, status, RING_ENTRIES, checks),
  );
  await group(32, "R11.T9.c the ring slab", () => checkRingSlab(engine, checks));
  await group(32, "R11.T9.d the ring particles", () => checkRingParticles(engine, checks));
  // R11.T8.b's far ocean, in part 27 with its twin's check (plan R11's own part).
  await group(27, "T9.b catalogue: the ocean's kernels", () =>
    checkCatalogue(engine, status, OCEAN_ENTRIES, checks),
  );
  await group(27, "R11.T8.b the far ocean against its twin", () => checkOceanFar(engine, checks));
  await group(27, "R11.T8.b the ocean pass against its twin", () => checkOceanPass(engine, checks));
  await group(27, "R11.T7.c the sea beneath the clouds' shadow map against its twin", () =>
    checkOceanCloudShadow(engine, checks),
  );
  await group(27, "R11.T8.c the near sea against its twin", () => checkOceanNear(engine, checks));
  await group(27, "R11.T8.d the shoreline against its twin", () => checkOceanShore(engine, checks));
  // The emissive lean forms' check and perf-bodies-pass-3's lone bodies of the other cuts in part 27
  // after the ocean's (3 s at perf-bodies-pass-2's gate): part 29, with the lean forms' catalogue
  // and their checks, took 331 s of its 360 s with them on a loaded pod (2026-11-26), and the lean
  // forms' checks are spread over parts 25 to 33.
  await group(27, "perf-bodies-pass-2: lean emitting bodies drawn by the emissive lean forms", () =>
    checkThermalLeanForms(engine, checks),
  );
  await group(27, "perf-bodies-pass-3: lone bodies drawn by the lean forms of their cuts", () =>
    checkLeanCuts(engine, checks, "lone"),
  );
  // R08.T15.a.2's deck's marches, in part 14 with its twins, first.
  await group(14, "T9.b catalogue: the deck's marches", () =>
    checkCatalogue(engine, status, ATMOSPHERE_DECK_ENTRIES, checks),
  );
  await group(1, "T9.a clear and triangle", () => checkClearAndTriangle(engine, checks));
  await group(1, "T9.d three canvases", () => checkThreeCanvases(engine, checks));
  await group(1, "T9.f depth, culling and bias", () => checkDepthCullBias(engine, checks));
  await group(1, "R10.T9.b depth layers and a comparison sampler", () =>
    checkDepthLayers(engine, checks),
  );
  await group(1, "R14.T2.b the engine's ID target", () => checkIdTarget(engine, checks));
  await group(1, "T9.g blending, compute and the packed cube", () =>
    checkBlendComputeCube(engine, checks),
  );
  await group(1, "T9.h targets, asynchronous pipelines, indirect work and timing", () =>
    checkTargetsAsyncIndirectTiming(engine, checks),
  );
  await group(1, "T9.i material state and the splat", () => checkMaterialState(engine, checks));
  await group(1, "R08.T0 one-layer arrays in compute", () => checkOneLayerArrays(engine, checks));

  await group(1, "T10 subgroup twins", () => checkTwins(engine, checks));

  await group(1, "R02.T14.c the wireframe", () => checkWireframe(engine, checks));
  await group(1, "R07.T16.d the view's strokes as drawn", () =>
    checkStrokeContrast(engine, checks),
  );
  // A 2D canvas's, which draws and reads back at once.
  await group(1, "R07.T16.f spatial strokes", () => {
    checkSpatialStrokeContrast(checks);
    return Promise.resolve();
  });

  await group(1, "R05.T10.b the height worker", () => checkHeightWorker(checks));

  await group(1, "R05.T12.b the atmosphere's tables", () => checkAtmosphereTables(engine, checks));
  // Its surface's writes are held under the probed rounding (`decision-r08-t8-leans.md` §8).
  await group(1, "R08.T8.b low's half-resolution pick", () =>
    checkLowPick(engine, status.getSnapshot().targetRounding.rgba16float, checks),
  );
  // The hardware runs' measurement (R08.T11's rows): pass times are figures only where the run
  // lifted their quantization.
  if (gpuTiming) {
    await group(1, "R08.T8.c the far limb's timings", () => timeFarLimb(engine, checks));
    await group(1, "R08.T11 the photorealistic frame's timings", () =>
      timeAtmosphereFrame(engine, checks, { thickRead }),
    );
  }
  await group(1, "R07.T12 the exposure histogram", () => checkHistogram(engine, checks));
  await group(1, "R07.T14.b bloom and glare", () =>
    checkBloom(engine, status.getSnapshot().targetRounding.rgba16float, checks),
  );
  await group(1, "R07.T15 tone mapping and output", () => checkTonemap(engine, checks));
  await group(1, "R07.T4.c the lit-body BRDF", () => checkLitBody(engine, checks));
  await group(1, "R07.T7 the photorealistic style", () => checkPhotoreal(engine, checks));
  await group(1, "R07.T8.a point and disc bodies", () => checkBodies(engine, checks));
  await group(1, "R07.T8.a sprite depth", () => checkSpriteDepth(engine, checks));
  await group(1, "R07.T8.b the class-map hook", () => checkClassMap(engine, checks));
  await group(1, "R07.T9 mesh bodies", () => checkMeshBodies(engine, checks));
  await group(1, "R07.T10.c the eclipse scene", () => checkEclipse(engine, checks));
  await group(1, "R07.T8.a the photorealistic frame", () => checkPhotorealFrame(engine, checks));

  await group(6, "R05.T12.c the atmosphere's frames", () => checkAtmosphereFrames(engine, checks));
  await group(4, "R05.T12.e the marches' steps", () => checkAtmosphereSteps(engine, checks));
  await group(2, "R08.T6.b the kernels over N terms", () =>
    checkAtmosphereTwins(engine, checks, twins),
  );
  await group(6, "R08.T6.b the kernels over four absorbers", () =>
    checkAtmosphereTwinsFourAbsorbers(engine, checks, twins),
  );
  await group(5, "R08.T6.f slices and bands on a Saturn-class figure", () =>
    checkAtmosphereSlicesSaturn(engine, checks, twins),
  );
  await group(3, "R08.T6.g heights and angles in f32", () =>
    checkAtmosphereHeights(engine, checks, twins),
  );
  await group(
    3,
    "R08.T14.c the thick read's kernels against their twins on a Saturn-class figure",
    () => checkThickFrameTwinsSaturn(engine, checks, twins),
  );
  await group(8, "R08.T6.f slices and bands on Earth", () =>
    checkAtmosphereSlicesEarth(engine, checks, twins),
  );
  // In part 8, which had room (66 s at 6f4463c4's gate), with R05's Earth's tables of its own.
  await group(8, "R07.T8.e–g the cell pass for every record", () =>
    checkCellPassEveryRecord(engine, checks),
  );
  // In part 8 after R07.T8.e–g's cell pass (the part 85 s at e64fcb9b's gate; part 12 took it to
  // 149 to 177 s at a CPU quota of 400%, and part 10 takes R10.T16.g's group).
  await group(8, "R08.T11.d the march over the air's area and the tile cull", () =>
    checkMarchArea(engine, checks, summary.fallback),
  );
  // In part 8 after R08.T11.d's march area, which compiles the march by slot that the slab Earth
  // takes too, so that no part's GPU process compiles both reads' marches.
  await group(8, "R08.T11.g the one-band march with layer edges", () =>
    checkMarchOneBand(engine, checks, summary.fallback),
  );
  // In part 8 after R08.T11.g's, over the march by slot that R08.T11.d's group compiled.
  await group(8, "R08.T16.a.2 the composite over the air's area", () =>
    checkCompositeArea(engine, checks),
  );
  // In part 8 after R08.T16.a.2's, over the march by slot that R08.T11.d's group compiled.
  await group(8, "the owner's priority: what lies behind the sky at the march's resolution", () =>
    checkCompositeBehind(engine, checks),
  );
  // In part 8 after the composite's, over the march by slot that R08.T11.d's group compiled.
  await group(8, "R08.T8.e's table: the march by slot's sources from the sources' table", () =>
    checkMarchTableBySlot(engine, checks, summary.fallback),
  );
  // perf-thick-march's thick read's march by slot, in part 9: with it part 8 took 292 s of its
  // 360 s on a pod (32 vCPU), and part 9 takes 210 s with it.
  await group(9, "perf-thick-march the thick read's march levers by slot", () =>
    checkThickMarchLeversBySlot(engine, checks, summary.fallback),
  );
  await group(12, "R08.T11.b the face's count on a drawn surface", () =>
    checkFaceCount(engine, checks, twins),
  );
  await group(5, "R08.T6.i the marches cut at layer edges", () =>
    checkAtmosphereLayerEdges(engine, checks, twins),
  );
  await group(11, "R08.T9.b surface lighting on Earth", () =>
    checkSurfaceLightingEarth(engine, checks, twins),
  );
  await group(11, "R08.T9.b surface lighting on a Saturn-class figure", () =>
    checkSurfaceLightingSaturn(engine, checks, twins),
  );
  await group(11, "R08.T9.b's lever: the sources' table on Earth", () =>
    checkSourceTableEarth(engine, checks),
  );
  await group(11, "R08.T9.b's lever: the sources' table on a Saturn-class figure", () =>
    checkSourceTableSaturn(engine, checks),
  );
  await group(11, "R08.T9.b's lever: bodies drawn with the sources' table", () =>
    checkSourceTableFrames(engine, checks),
  );
  await group(11, "R08.T9.b's lever: bodies of one band drawn by their table-only twins", () =>
    checkSourceTableTwins(engine, checks),
  );
  await group(9, "R08.T8.a the march band", () => checkMarchBand(engine, checks, twins));
  // In part 13 after the thick read's catalogue; the Saturn-class figure's in part 3, for the
  // watchdog: both in part 9 took it to 165 s under load.
  await group(13, "R08.T14.c the thick read's kernels against their twins on Earth", () =>
    checkThickFrameTwinsEarth(engine, checks, twins),
  );
  // In part 13 after the thick table's Earth, whose kernels it draws by, compiled by the part's
  // catalogue: in part 9, the lightest other part, it would compile them again.
  await group(13, "R08.T14.f the correction's kernels against their twins on Earth", () =>
    checkCorrectionFrameTwinsEarth(engine, checks, twins),
  );
  // In part 13, whose catalogue compiles the thick irradiance kernel.
  await group(13, "R08.T14.d.4 the sky's irradiance over the thick table on Earth", () =>
    checkSurfaceLightingThickEarth(engine, checks, twins),
  );
  await group(9, "R08.T11.e the unread column tables at one texel on a giant", () =>
    checkUnreadGiant(engine, checks),
  );
  // R08.T18.a's emissive forms of the lit bodies' kernels, compiled and held to their twin.
  await group(9, "T9.b catalogue: the emissive forms", () =>
    checkCatalogue(engine, status, THERMAL_ENTRIES, checks),
  );
  await group(9, "R08.T18.a the ground's thermal emission against its twin", () =>
    checkThermalDiscs(engine, checks),
  );
  // R08.T16.b's air forms of the lit bodies' kernels, compiled and held to their twin.
  await group(9, "T9.b catalogue: the air forms", () =>
    checkCatalogue(engine, status, DISC_AIR_ENTRIES, checks),
  );
  await group(9, "R08.T16.b the disc's air beyond 10⁹ m against its twin", () =>
    checkDiscAir(engine, checks),
  );
  await group(9, "R08.T16.b.2 the hand Jupiter's disc air beyond 10⁹ m against its twin", () =>
    checkJupiterDiscAir(engine, checks),
  );
  // R08.T18.b's forms with emission and air together, compiled after the air forms.
  await group(9, "T9.b catalogue: the emissive forms with air", () =>
    checkCatalogue(engine, status, DISC_EMISSIVE_AIR_ENTRIES, checks),
  );
  await group(7, "R10.T10.b the lit terrain", () => checkLitTerrain(engine, checks));
  await group(7, "R10.T10.e the classes' curve in the kernel", () =>
    checkClassCurveSeam(engine, checks),
  );
  await group(7, "R10.T10.c the survey edge", () => checkSurveyEdge(engine, checks));
  // In part 15, alone: beside R10's other terrain groups it took part 7 to 242 s of 360 s on a pod
  // (2026-11-02). With the captures, R14's levers' frames: R14.T1.a's here, R14.T1.d's with the
  // cascades; under `--fixture=broken-wgsl`, R14.T1.f's fallback from a refused cull kernel too.
  let images: CapturedImage[] = [];
  await group(15, "R10.T16 the frame", async () => {
    images = [...images, ...(await checkTerrainFrame(engine, checks, captures, fixture))];
  });
  // In part 20, alone: the frame's surfaces on the datum and its symbology, which beside the frame's
  // R14 levers took part 15 to 347 s of 360 s on a pod (2026-11-06).
  await group(20, "R10.T16 the frame's symbology", () =>
    checkTerrainFrameSymbology(engine, checks),
  );
  // In part 16, alone: its own pass streams to the finest level about the craft (R14.T3.c).
  // R08.T8.d's packed far limb's kernels and the cull's specialised centre rays, in part 17 beside
  // the general forms' check, first: parts 8 and 12 hold the specialised forms' checks.
  await group(17, "T9.b catalogue: the far limb's packed kernels", () =>
    checkCatalogue(engine, status, ATMOSPHERE_LIMB_ENTRIES, checks),
  );
  // perf-thick-march's thick read's marches from the table and its packed limb's, in part 17 beside
  // the thin read's packed kernels: parts 9 and 10 hold their checks.
  await group(17, "T9.b catalogue: the thick read's march levers' kernels", () =>
    checkCatalogue(engine, status, ATMOSPHERE_THICK_LEVER_ENTRIES, checks),
  );
  // Plan R07's packed `disc cells` kernels, every form with its table-only twin, in part 24, alone:
  // beside the per-cell kernels' they took parts 9, 16 and 17 past their watchdogs (2026-11-05).
  await group(24, "T9.b catalogue: the packed disc cells' kernels", () =>
    checkCatalogue(engine, status, PACKED_CELL_ENTRIES, checks),
  );
  // Plan R11's clouds (R11.T7.b), in part 26, alone: their kernels compiled, then their field,
  // optics and ground's tap against their twins, and their layer drawn from above and below.
  await group(26, "T9.b catalogue: the clouds' kernels", () =>
    checkCloudCatalogue(engine, status, checks),
  );
  await group(
    26,
    "R11.T7.b–c the clouds' field, optics, ground light and volume against their twins",
    () => checkCloudTwins(engine, checks),
  );
  await group(26, "R11.T7.b the cloud layer drawn", () => checkCloudLayerDraw(engine, checks));
  await group(26, "R11.T7.c the cloud volume drawn", () => checkCloudVolumeDraw(engine, checks));
  // Perf-bodies-pass-3's lean forms of the cuts but the loops' alone, in part 26 after the clouds'
  // (12 s at perf-bodies-pass-2's gate): 84 modules, their twins in parts 25 and 33.
  await group(26, "T9.b catalogue: the lean forms of the other cuts", () =>
    checkCatalogue(engine, status, LEANER_BODY_ENTRIES, checks),
  );
  // Perf-bodies-pass-3's lean resolves on the screen path (`figureShading` `screen`), after them.
  await group(26, "perf-bodies-pass-3: lean mesh bodies resolved by the lean resolves", () =>
    checkLeanScreen(engine, checks),
  );
  // R11.T7.d's clouds by hand, both settings, for the zonal check against ISCCP's pattern.
  if (captures) {
    await group(26, "R11.T7.d the clouds' captures", async () => {
      const frames = await captureClouds(engine);
      images = [...images, ...frames];
      checks.check(
        "R11.T7.d the clouds' captures",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }
  // In part 28, alone: R11.T10.c's PNG round trip through the harness's main process and VIEW's
  // still mount, whose R11.T10.b job draws a small still of flat colours into targets of its own,
  // then a small still of a lit body through the photorealistic renderer's hook (R11.T10.b), each
  // into targets of its own, so that no other part's frame moves (parts 25 to 27 are other lanes').
  await group(28, "R11.T10.c the still mount, the job, the hook and the PNG round trip", () =>
    checkStills(checks, smokeStills(), engine, device),
  );
  // Plan R11's stills of R11.T10.e in part 31, alone, for part 28's watchdog: a still of a body
  // handed over to its terrain, its own terrain view streamed, whole and 2 × 2-tiled, then a still
  // at twice its view's size on T10.a's pixels, and that still tiled.
  await group(31, "R11.T10.e a still's terrain, its size and its tiles", () =>
    checkStillsAtSize(checks, engine),
  );
  // Plan R14's instance path (R14.T5.d) in part 29, alone: its kernels' catalogue, the instance
  // cull against its twin over 10⁶ instances and their SwiftShader frame, a particle's faces, and
  // the instances above the cluster cull folded past 65,535.
  await group(29, "T9.b catalogue: the instance path's kernels", () =>
    checkCatalogue(engine, status, INSTANCE_ENTRIES, checks),
  );
  await group(29, "R14.T5.d the instance cull against its twin over 10⁶ instances", () =>
    checkInstanceCull(engine, checks),
  );
  await group(29, "R14.T5.d a particle's faces", () => checkParticleFaces(engine, checks));
  await group(29, "R14.T5.d instances above the cluster cull, folded past 65,535", () =>
    checkInstancesAboveClusters(engine, checks),
  );
  // Perf-bodies-pass-2's lean forms of the lit bodies in part 29 after the instance path's (15 s at
  // the last gate), not in part 1 or 9, for their watchdogs: their catalogue, and their bytes against
  // the full forms' and their airless and table-only twins' against theirs.
  await group(29, "T9.b catalogue: the lit bodies' lean forms", () =>
    checkCatalogue(engine, status, LEAN_BODY_ENTRIES, checks),
  );
  // Their bytes with the Sun 80° off the line of sight here, and at 120° in part 33.
  await group(29, "perf-bodies-pass-2: lean bodies drawn by the lean forms and their twins", () =>
    checkLeanForms(engine, checks, 80),
  );
  // Plan R11's authoritative rocks (R11.T4; plan R14, R14.T5.c) in part 33, alone: their
  // materials' catalogue, the height worker's bake of finest patches with their rocks and its cost,
  // the procedural builder's worker against the render thread, and placed rocks drawn through the
  // cluster path.
  await group(33, "T9.b catalogue: the rocks' materials", () =>
    checkCatalogue(engine, status, ROCK_ENTRIES, checks),
  );
  await group(33, "R11.T4.a the rocks baked with their patch, and R14.T5.c their builder", () =>
    checkRockBake(checks),
  );
  await group(33, "R11.T4.b placed rocks drawn through the cluster path", () =>
    checkPlacedRocks(engine, checks),
  );
  // Perf-bodies-pass-3's lean forms of the other cuts' airless twins in part 33 after the rocks'
  // (8 s at perf-bodies-pass-2's gate), their table-only twins in part 25 and the forms in part 26,
  // apart from parts 16, 29 and `twins`, which stand near their watchdogs.
  await group(33, "T9.b catalogue: the lean forms of the other cuts' airless twins", () =>
    checkCatalogue(engine, status, LEANER_TWIN_ENTRIES.airless, checks),
  );
  await group(
    33,
    "perf-bodies-pass-2: lean bodies at 120° drawn by the lean forms and their twins",
    () => checkLeanForms(engine, checks, 120),
  );
  // In part 34, alone: the rocks of a grounded craft's region by the visibility buffer against
  // their forward frame (plan R14, R14.T5.e), its own pass streamed about the craft.
  await group(34, "R14.T5.e the rocks by the visibility buffer", () =>
    checkRocksByIds(engine, checks),
  );
  // Plan R11's decorative scatter (R11.T6.a–b) in the `scatter` part, alone: its kernels' and
  // materials' catalogue, the cull against its twin, and the pass over a generated world's finest
  // patches on each vertex path, its placement against its twin, its density and its frame.
  await group("scatter", "T9.b catalogue: the decorative scatter's kernels and materials", () =>
    checkCatalogue(engine, status, SCATTER_ENTRIES, checks),
  );
  await group("scatter", "R11.T6.b the scatter's cull against its twin", () =>
    checkScatterCull(engine, checks),
  );
  await group("scatter", "R11.T6.a–b the pebbles over a generated world", async () => {
    images = [...images, ...(await checkPebbles(engine, checks, captures))];
  });
  await group("scatter", "R11.T6.a the scatter through a lit pass at the surface", () =>
    checkScatterThroughPass(engine, checks),
  );
  // Plan R11's decoration on the terrain (R11.T2.b) in the `decoration` part, alone: its forms',
  // their twins' and its hook's twin's catalogue, the hook against its reference, and the passes.
  await group("decoration", "T9.b catalogue: the terrain's decorated forms and their twins", () =>
    checkCatalogue(engine, status, TERRAIN_DECORATION_ENTRIES, checks),
  );
  await group("decoration", "R11.T2.b the decorated hook against its reference", () =>
    checkTerrainDecorationTwin(engine, checks),
  );
  await group("decoration", "R11.T2.b the decoration through a lit pass at the surface", () =>
    checkDecorationThroughPass(engine, checks),
  );
  await group(17, "R08.T8.d the far limb's node rays packed in the general forms", () =>
    checkMarchPackedGeneral(engine, checks, summary.fallback),
  );
  await group(16, "R14.T3.c the ground under a grounded craft", () =>
    checkStridesUnderCraft(engine, checks),
  );
  // In part 18, alone: its own pass's frame by the visibility buffer against the forward frame
  // (plan R14, R14.T2.c to T2.e), the shading's forms compiled at its first frame by IDs; beside
  // part 15's frame check, which stood at 317 s of its 360 s on a pod (2026-11-05), it would pass
  // its watchdog. With the captures, the frame drawn both ways.
  await group(18, "R14.T2 the frame by the visibility buffer", async () => {
    images = [...images, ...(await checkVisibilityFrame(engine, checks, captures))];
  });
  // In part 19, alone: the high setting's cascades' frame by the visibility buffer (plan R14,
  // R14.T2.d), its own pass streamed to R10.T9.b's pose; beside part 7's cascades, which stood at
  // 293 s of 360 s on a pod (2026-11-05), it would pass that part's two thirds.
  await group(19, "R14.T2.d the cascades' frame by the visibility buffer", async () => {
    images = [...images, ...(await checkVisibilityCascades(engine, checks, captures))];
  });
  // In part 22, alone: part 15's ridge by the visibility buffer with the two-pass occlusion (plan
  // R14, R14.T2.d), its own pass streamed to the ridge, the shading's forms compiled at its first
  // frame by IDs; beside part 15's frame check, at 317 s of its 360 s on a pod, it would pass its
  // watchdog.
  await group(22, "R14.T2.d the two-pass occlusion by the visibility buffer over a ridge", () =>
    checkOcclusionByIds(engine, checks),
  );
  // In part 23, alone: the frames by the visibility buffer through the renderer, in one raster and
  // with the two-pass occlusion (plan R14, R14.T2.d), its own pass streamed to the place and the
  // graze; beside part 18's composed frames, both past 70% of their watchdog on a pod.
  await group(23, "R14.T2.d the frame by the visibility buffer through the renderer", () =>
    checkVisibilityThroughRenderer(engine, checks),
  );
  await group(7, "R14.T1.b the cluster cull against its twin", () =>
    checkClusterCull(engine, checks),
  );
  await group(7, "R14.T3.d the depth pyramid and the occlusion's passes against their twins", () =>
    checkOcclusionCull(engine, checks),
  );
  await group(7, "R14.T2.a the cluster decode against its twin", () =>
    checkClusterGrid(engine, checks),
  );
  await group(7, "R10.T11 the wireframe's terrain", () => checkWireframeTerrain(engine, checks));
  // On the page's engine, whose variant decides the cascades' capability path (R10.T9.b); with the
  // captures, R14.T1.d's casters at stride 1 and at their texel.
  await group(7, "R10.T9.b the high setting's cascades", async () => {
    images = [...images, ...(await checkShadowCascades(engine, checks, captures))];
  });
  // On an engine of its own, whose device it destroys mid-stream (R10.T16.b), in part 21, alone:
  // beside R10's other terrain groups it took part 7 to 323 s of 360 s on a pod (2026-11-06).
  await group(21, "R10.T16 the shared pass", async () => {
    const second = await requestAdapterOutcome(navigator.gpu);
    if (second.kind !== "adapter") {
      throw new Error(`no second adapter: ${second.kind}`);
    }
    const shared = await loadRenderEngine(
      second,
      new GraphicsStatusStore(initialGraphicsStatus("vulkan", false)),
    );
    try {
      await checkSharedPass(shared, devices.at(-1), checks);
    } finally {
      shared.dispose();
    }
  });
  // In its own named part, on the page's engine, whose variant decides the cascades' capability
  // path: the rocks cast into the cascades (plan R14, R14.T6.c), a high pass and a low one streamed
  // about a grounded craft.
  await group("casters", "R14.T6.c the rocks' casters on the cluster cull", () =>
    checkMeshCasters(engine, checks),
  );
  // In its own named part (fix-black-edges-reverse): the lit terrain from low over the ground and
  // backing away, as the free camera's reverse flies, no terrain texel drawn black; then the same
  // through the live pass over steep ground below the datum, no pinhole through a seam
  // (fix-seam-pinholes).
  await group(
    "reverse",
    "fix-black-edges-reverse the lit terrain backing away from the ground",
    () => checkReverseEdges(engine, checks),
  );
  await group(
    "reverse",
    "fix-seam-pinholes the live pass low over steep ground below the datum, backing away",
    () => checkReverseGround(engine, checks),
  );
  await group(10, "R08.T7 several suns, and the sky through the air", () =>
    checkSeveralSuns(engine, checks, twins),
  );
  await group(10, "R08.T8.e the binary's slot layers", () => checkBinarySlotLayers(engine, checks));
  await group(12, "R08.T11.e the unread column table at one texel on Earth", () =>
    checkUnreadEarth(engine, checks),
  );
  // In part 12 after R08.T11.e's Earth (the part 92 s at 415a7f82's gate), apart from part 8's
  // march by slot, so that neither part's GPU process compiles both reads' marches.
  await group(12, "R08.T11.d the specialised march over the shared read", () =>
    checkMarchSpecialised(engine, checks, summary.fallback),
  );
  // fix-disc-air-rows: low's half-resolution march over a body drawn with its own depth, R05's
  // Earth's shared read as the specialised march's, in the same part.
  await group(12, "fix-disc-air-rows the half-resolution march over a drawn body", () =>
    checkMarchOverBody(engine, checks),
  );
  // R08.T17's far limb, in part 12 beside fix-disc-air-rows' frame, whose Earth and sizes it takes;
  // with it the part ran 250 to 280 s of its 360 s on a pod (16 vCPU, 2026-11-06).
  await group(12, "R08.T17 the half-resolution march about a far limb", () =>
    checkFarLimbEdge(engine, checks),
  );
  // In part 12 after the specialised march's, over the shared read that its group compiled.
  await group(12, "R08.T8.e's table: the shared read's sources from the sources' table", () =>
    checkMarchTableShared(engine, checks, summary.fallback),
  );
  // perf-thick-march's thick read's shared read, in part 10: with it part 12 took 330 s of its
  // 360 s on a pod (32 vCPU), and part 10 takes 223 s with it.
  await group(10, "perf-thick-march the thick read's march levers over the shared read", () =>
    checkThickMarchLeversShared(engine, checks, summary.fallback),
  );
  // R08.T18.b's thermal forms of the per-frame kernels, compiled and held to their twins, in part 30
  // with (T)'s row, which draws by them: with the three, part 12 stood at 324 to 336 s of its 360 s
  // under a pod's load (2026-11-14).
  await group(30, "T9.b catalogue: the thermal forms", () =>
    checkCatalogue(engine, status, ATMOSPHERE_THERMAL_ENTRIES, checks),
  );
  await group(30, "R08.T18.b the medium's own light against its twins", () =>
    checkThermalFrameTwins(engine, checks, twins),
  );
  // R08.T11's routes' rows on SwiftShader, each its twins and its row's frame, untimed: (T)'s here,
  // whose catalogue compiles its thermal forms, (R)'s in part 13, whose compiles its thick read, and
  // (S)'s and (U)'s in parts 6 and 2, the lightest. (S)'s twins take its whole medium but its NH₃
  // haze, its aerosol decks among them (`OBLATE_TWIN_MISSES`: the haze, 2026-11-05).
  const routedRow = async (row: RoutedRow, made: () => Promise<RoutedMedium>): Promise<void> => {
    const routed = await made();
    await checkRoutedTwins(engine, checks, twins, [withoutOblateTwinMisses(routed)]);
    await checkRoutedRow(engine, checks, routed, row);
  };
  // (S) and (U), whose deck's marches compile in their groups: part 14, which compiles them first,
  // took 229 s of its 360 s on a pod with (S) and before R08.T15.b.2's thermal twins joined it.
  await group(6, "R08.T11 (S) the hand Jupiter's deck route's row and its twins", () =>
    routedRow("(S)", handJupiterDeckMedium),
  );
  // The fit's least rise (`medium.ts`'s `fitLeastRiseM`, 2026-11-03): (S)'s gas and one tabulated
  // crystal's sheet alone on its oblate figure against its twins, after (S), whose group compiles
  // the deck's marches it draws by.
  await group(
    6,
    "R08.T16.a.2 one crystal sheet on a giant's oblate figure against its twins",
    async () =>
      checkRoutedTwins(engine, checks, twins, [oneSheetOf(await handJupiterDeckMedium())]),
  );
  await group(2, "R08.T11 (U) venus-92bar's deck route's row and its twins", () =>
    routedRow("(U)", venusDeckMedium),
  );
  await group(30, "R08.T11 (T) a self-luminous medium's row and its twins", () =>
    routedRow("(T)", () => Promise.resolve(selfLuminousEarthMedium())),
  );
  // R11.T2.a's decoration library against its reference, one dispatch, in part 25, alone (part 7,
  // the terrain's, stands near its watchdog, and part 12 holds the atmosphere's twins).
  await group(25, "R11.T2.a the decoration library against its reference", () =>
    checkDecorationTwin(engine, checks),
  );
  // Plan R11's decoration kernels (R11.T2.a's twin, R11.T2.c's generator), in part 25 beside their
  // checks, and the world's generated detail sets on the device (R11.T2.c).
  await group(25, "T9.b catalogue: the decoration's kernels", () =>
    checkCatalogue(engine, status, DECORATION_ENTRIES, checks),
  );
  await group(25, "R11.T2.c the world's generated detail sets", () =>
    checkDetailSets(engine, checks),
  );
  await group(25, "T9.b catalogue: the lean forms of the other cuts' table-only twins", () =>
    checkCatalogue(engine, status, LEANER_TWIN_ENTRIES.tableOnly, checks),
  );
  await group(25, "perf-bodies-pass-3: ringed bodies drawn by the lean forms of their cuts", () =>
    checkLeanCuts(engine, checks, "ringed"),
  );
  // In part 13, last: in part 6 it took the part to its watchdog (180 s), and beside the thin one
  // in part 12 to 166 to 172 s under load.
  await group(13, "R08.T14.c the thick read's specialised march", () =>
    checkThickMarchSpecialised(engine, checks, summary.fallback),
  );
  await group(13, "R08.T11 (R) titan-class's haze route's row and its twins", () =>
    routedRow("(R)", titanHazeMedium),
  );
  // In part 14 after the deck's catalogue, whose marches it draws by.
  await group(14, "R08.T15.a.2 the deck's march against its twins", () =>
    checkDeckFrameTwins(engine, checks, twins),
  );
  // In part 14 after the deck's catalogue, which compiles its marches' thermal forms.
  await group(14, "R08.T15.b.2 the deck's thermal march against its twins", () =>
    checkDeckThermalFrameTwins(engine, checks, twins),
  );
  await group(14, "R08.T15.b.2 the kernels beneath a deck against their twins", () =>
    checkBelowDeckFrameTwins(engine, checks),
  );
  await group(14, "R08.T15.b.2 the surface's lighting beneath a deck", () =>
    checkSurfaceLightingBelowDeck(engine, checks, twins),
  );
  await group(4, "R08.T8.b the far limb", () => checkFarLimb(engine, checks, twins));
  await group(11, "R08.T8.c the far limb's footprint", () =>
    checkFarLimbFootprint(engine, checks, twins),
  );
  await group(11, "R08.T10.b the air over a drawn ground", () =>
    checkAtmosphereFrame(engine, checks),
  );
  await group(11, "R08.T9.c a drawn surface's transmittance per channel", () =>
    checkSurfaceTransmittance(engine, checks),
  );
  await group(24, "R10.T16.g the datum inside the figure", () => checkDatumFrame(engine, checks));
  await group(1, "R05.T11.a the terrain's resources", () => checkTerrainResources(engine, checks));
  await group(1, "R05.T11.b the terrain's frames", () => checkTerrainFrames(engine, checks));
  await group(1, "R06.T13.d the sky's band", () => checkSkyBand(engine, checks));
  await group(1, "R06.T13.e the host discs", () => checkSkyDisc(engine, checks));
  await group(1, "R06.T13.g the sky's bake", () => checkSkyBake(engine, checks));
  if (captures) {
    await group(1, "R05.T12.c the comparison captures", async () => {
      images = await captureAtmosphere(engine);
      checks.check(
        "R05.T12.c the comparison captures",
        images.length > 0,
        `${images.length} frames`,
      );
    });
  }

  if (captures) {
    await group(1, "R08.T8.b the ascent captures", async () => {
      const frames = await captureAscent(engine, checks);
      images = [...images, ...frames];
      checks.check(
        "R08.T8.b the ascent captures",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }

  if (captures) {
    await group(1, "R05.T11.c the terrain captures", async () => {
      images = [...images, ...(await captureTerrain(engine, checks))];
    });
  }

  if (captures) {
    await group(1, "R05.T13.b the spike captures", async () => {
      images = [...images, ...(await captureSpike(engine, checks))];
    });
  }

  if (captures) {
    await group(1, "R07.T9 the occultation captures", async () => {
      const frames = await captureOccultation(engine);
      images = [...images, ...frames];
      checks.check(
        "R07.T9 the occultation captures",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }

  if (captures) {
    await group(1, "R07.T10.c the eclipse captures", async () => {
      const frames = await captureEclipse(engine);
      images = [...images, ...frames];
      checks.check(
        "R07.T10.c the eclipse captures",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }

  if (captures) {
    await group(1, "R11.T9.c the ring captures", async () => {
      const frames = await captureRings(engine);
      images = [...images, ...frames];
      checks.check(
        "R11.T9.c the ring captures",
        frames.length === 6,
        `${String(frames.length)} frames`,
      );
    });
  }

  if (captures) {
    await group(1, "fix-view-light the view's light with the Sun in frame", async () => {
      images = [...images, ...(await captureViewLight(engine, checks))];
    });
  }

  if (captures) {
    await group(1, "fix-view-light the Sun's glare through the air", async () => {
      images = [...images, ...(await captureViewLightAir(engine, checks))];
    });
  }

  if (captures) {
    await group(1, "R08.T8.c the far limb captures", async () => {
      images = [...images, ...(await captureFarLimb(engine, checks))];
    });
  }

  // R11.T7.c's 3D clouds through the photorealistic renderer under R05's air, at the owner's views
  // from the ground to orbit, for the eye check (2026-11-19): in part 1, whose watchdog grows with
  // the captures, where part 26's does not (some 270 s on a pod took it past its watchdog).
  if (captures) {
    await group(1, "R11.T7.c the clouds' scenes", async () => {
      const frames = await captureCloudScenes(engine);
      images = [...images, ...frames];
      checks.check(
        "R11.T7.c the clouds' scenes",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }

  if (captures) {
    await group(1, "R02.T19 the datum captures", async () => {
      const frames = await captureDatum(engine);
      images = [...images, ...frames];
      checks.check(
        "R02.T19 the datum captures",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }
  // R11.T8.d's coast from 1 km, 100 m and 2 m, in part 27 with the ocean's groups, so that
  // `--part=27` takes it without part 1's captures.
  if (captures) {
    await group(27, "R11.T8.d the coast captures", async () => {
      images = [...images, ...(await captureCoast(engine, checks))];
    });
  }
  // R10.T10.g's planetshine on slopes and R10.T10.c's limb over the survey, in part 7 with the
  // terrain's groups, so that `--part=7` takes them without part 1's captures.
  if (captures) {
    await group(7, "R10.T10.g and R10.T10.c the terrain light's captures", async () => {
      const frames = [
        ...(await capturePlanetshineSlopes(engine)),
        ...(await captureSurveyLimb(engine)),
      ];
      images = [...images, ...frames];
      checks.check(
        "R10.T10.g and R10.T10.c the terrain light's captures",
        frames.length > 0,
        `${String(frames.length)} frames`,
      );
    });
  }

  // Plan R12's ladder (R12.T7.a): what each setting makes, made and drawn at it, in a part of its
  // own, a run per setting; a run of every part takes both.
  const ladderSettings: ReadonlyArray<QualitySetting> =
    part === "ladder" && ladderSetting !== null
      ? [ladderSetting]
      : part === "all"
        ? QUALITY_SETTINGS
        : [];
  for (const setting of ladderSettings) {
    // The settings run in turn: each reads its frame back before the next makes its own.
    // oxlint-disable-next-line no-await-in-loop
    await checkLadder(engine, setting, checks, (name, work) => checks.group(name, work));
  }

  // T9.i's refusal, on a second engine with float32-blendable withheld.
  await group(1, "T9.i splat refused", async () => {
    const second = await requestAdapterOutcome(navigator.gpu);
    if (second.kind !== "adapter") {
      throw new Error(`no second adapter: ${second.kind}`);
    }
    const withheld = await loadRenderEngine(
      second,
      new GraphicsStatusStore(initialGraphicsStatus("vulkan", false)),
      {
        overrides: {
          withholdSubgroups: false,
          withholdShaderF16: false,
          withholdFloat32Blendable: true,
        },
      },
    );
    checkSplatRefused(withheld, checks);
    withheld.dispose();
  });

  // Last, since it rebuilds the engine: T9.f's forced loss.
  await group(1, "T9.f forced loss", async () => {
    if (device === undefined) {
      throw new Error("the engine's device was not recorded");
    }
    await checkForcedLoss(engine, status, device, checks, addCanvas());
  });
  twins.dispose();
  engine.dispose();
  checks.recordTimes();
  return {
    variant,
    adapter: `${summary.vendor}/${summary.architecture}, fallback ${String(summary.fallback)}`,
    capabilities,
    checks: checks.list,
    setupError: null,
    images,
  };
}

/** The bridge's one call, narrowed from the window. */
function smokeReport(): ((result: unknown) => Promise<void>) | null {
  const smoke: unknown = Reflect.get(window, "smoke");
  if (typeof smoke !== "object" || smoke === null) {
    return null;
  }
  const report: unknown = Reflect.get(smoke, "report");
  return typeof report === "function"
    ? (result: unknown) => Promise.resolve(Reflect.apply(report, smoke, [result]))
    : null;
}

const parameters = new URLSearchParams(window.location.search);
const variant = parameters.get("variant") ?? "default";
const fixtureName = parameters.get("fixture") ?? "none";
/** Whether the run lifted timestamp quantization, so that pass times read `full`. */
const gpuTiming = parameters.get("gpuTiming") === "1";
/**
 * Whether the frame's timings also draw the measured Earth through the thick read, its bake forced
 * on with its correction summed into it, and with its polarisation correction alone
 * (`--smoke-thick-read=1`; R08.T14.c's and R08.T14.f's frame records): the smoke's override alone.
 */
const thickRead = parameters.get("thickRead") === "1";
/** Whether the run renders R05.T12.c's comparison frames for the main process to save. */
const captures = parameters.get("captures") === "1";
/** The twin workers the run asked for (`--smoke-twin-workers`), or `null` for the default. */
const twinWorkersAsked = parameters.has("twinWorkers")
  ? Number(parameters.get("twinWorkers"))
  : null;
const report = smokeReport();
const fixture: SmokeFixture = isFixture(fixtureName) ? fixtureName : "none";
/** The by-hand soak of T11 and T12 instead of the checks, for `seconds`. */
const soakSeconds = Number(parameters.get("soak") ?? "0");

/** Runs the soak and reports its figures. */
async function soak(): Promise<Report> {
  const checks = new Checks();
  const status = new GraphicsStatusStore(initialGraphicsStatus("vulkan", gpuTiming));
  await runSoak(status, checks, soakSeconds, parameters.get("video"));
  return {
    variant: "soak",
    adapter: null,
    capabilities: null,
    checks: checks.list,
    setupError: null,
  };
}

/** R07.T21's child window instead of the checks, for `seconds`. */
const childSeconds = Number(parameters.get("child") ?? "0");

/** Main's minimize of a shown opener, ms, from its `childMinimizeMs`; `null` where it gives none. */
function minimizeAtOf(text: string | null): number | null {
  const ms = text === null || text.length === 0 ? Number.NaN : Number(text);
  return Number.isFinite(ms) ? ms : null;
}

/** Runs the child-window scene and reports its figures. */
async function childWindow(): Promise<Report> {
  const checks = new Checks();
  const status = new GraphicsStatusStore(initialGraphicsStatus("vulkan", gpuTiming));
  const setupError = await runChildWindow(status, checks, childSeconds, {
    frameName: parameters.get("childFrame") ?? "",
    mainHz: Number(parameters.get("mainHz") ?? "0"),
    childHz: Number(parameters.get("childHz") ?? "0"),
    hidden: parameters.get("childHidden") === "1",
    minimizeAtMs: minimizeAtOf(parameters.get("childMinimizeMs")),
  });
  return {
    variant: "child-window",
    adapter: null,
    capabilities: null,
    checks: checks.list,
    setupError,
  };
}

/** R03.T15's transfer check's server, instead of the checks (plan R10, R10.T15.b), or `null`. */
const transferUrl = parameters.get("transfer");

/** Runs the transfer check, which asks the GPU nothing, and reports its checks. */
async function transfer(url: string): Promise<Report> {
  const checks = new Checks();
  await checkTransfer(
    { url, universe: parameters.get("universe") ?? "", body: parameters.get("body") ?? "" },
    checks,
  );
  return {
    variant: "transfer",
    adapter: null,
    capabilities: null,
    checks: checks.list,
    setupError: null,
  };
}

void (
  transferUrl !== null
    ? transfer(transferUrl)
    : soakSeconds > 0
      ? soak()
      : childSeconds > 0
        ? childWindow()
        : run(
            variant,
            fixture,
            partOf(parameters.get("part")),
            settingOf(parameters.get("setting")),
          )
)
  .catch((error: unknown): Report => ({
    variant,
    adapter: null,
    capabilities: null,
    checks: [],
    setupError: `the page threw: ${error instanceof Error ? `${error.message}\n${error.stack ?? ""}` : String(error)}`,
  }))
  .then((result) => report?.(result))
  .catch((error: unknown) => {
    console.error("the smoke page could not report:", error);
  });
