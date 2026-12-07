/**
 * The disc regime's per-body record and the TypeScript twin of `shaders/bodyDisc.wgsl` (plan R07,
 * T8.a, T8.b and T11; Design notes 2, 6, 7, 10, 19 and 24).
 *
 * @remarks
 * A disc is one screen rectangle whose fragments intersect their rays with the body's spheroid
 * (the polar axis scaled by a ÷ c makes it a sphere, the normal taken by the inverse transpose)
 * and shade each hit with the body's law: I/F = A f(α) [L(α) · 2h ÷ (μ₀ + μ) + (1 − L(α)) h], f
 * and L(α) from its phase row, where h, the horizon term (`sphereIrradianceFactor`), stands for the
 * law's μ₀ and equals it wherever the whole star is up; each star's light is cut by the eclipse term of up to two occluders and summed
 * over up to two stars, and up to two lit neighbours add their planetshine through the same law,
 * each a uniform sphere through `planetshineIrradiance` (T11, Design note 7), never eclipsed. The
 * law is its `DiscSurface`'s: one law, or under a class map each class's law weighted by the
 * class's share at the hit and the uniform law by what is left (`discSurface.ts`). Every length is divided before it reaches `f32`: the centre is a unit
 * direction with a ÷ D, and every light and occluder is relative to the body's centre over a.
 * A pixel's n × n cells are set by the disc's size ({@link discSamples}): {@link FINE_DISC_SAMPLES}
 * per axis on a disc under {@link FINE_DISC_PX}, so that its summed flux meets the point's at the
 * 3 px switch; {@link SMALL_DISC_SAMPLES} per axis from there to under {@link SMALL_DISC_PX}; on a
 * larger disc one inside and {@link LIMB_SAMPLES} per axis on the limb. A pixel whose four corners all
 * meet the body is drawn opaque with its meter class; one on the limb premultiplied by its
 * coverage, keeping the class beneath (decision-r07-t8a, item 3). Near the limb a cell's light is
 * integrated across its profile in √δ, the depth inside the limb (see {@link rasteriseDisc}).
 * Under {@link SMALL_DISC_PX} a pixel's cells are shaded at once by the `disc cells` pass, one
 * invocation a cell, and summed there in the draws' order ({@link discCellJobs}, R07.T8.d), and so
 * are a larger disc's limb pixels' (R07.T8.f) and its face's near-limb band's (R07.T8.g), whatever
 * the surface or the air (R07.T8.e); the draws read the pixel's sums through row 51. The arithmetic
 * is the draws' own.
 * {@link rasteriseDisc} runs the shader's arithmetic in `f64`.
 *
 * A class map that carries the field's normal map (plan R10, R10.T10.g; `discNormals.ts`) shades its
 * surveyed ground on the map's shading normal n′ (`normalMapNormalAt`) beside the datum's ν, as the
 * terrain does (`terrainLit.wgsl`'s `shade_terrain`): the law's μ and μ₀ on n′, μ floored at half
 * the datum's; each star's horizon term on n′ with the datum's tangent plane as the local horizon,
 * the star's disc cut at its true distance from that plane (η = φ_ν − φ′); R08's lookups on ν; the
 * sky by (1 + n′ · ν) ÷ 2; planetshine on n′. The record says so in row 24's w; the twins read the
 * map's texels from the record's surface. Without a normal map, or where it holds none, n′ = ν and
 * every value is as before, bit for bit.
 *
 * A class map that carries its texels' maturity (plan R10, R10.T1.c's client half;
 * decision-r10-t1c-client-scope §2.3) draws each class of a named substance with its A from its
 * albedo nodes: at a point of a surveyed texel, Σ b T_c(x) ÷ Σ b over the reconstruction's very
 * corners and bilinear weights, x each corner's code (`classMapAlbedoAt`), scaled for the figure as
 * the class's A is; the shares, L(0) and the rows stay as they are, and law 0 is `elsewhere`'s. The
 * record carries each class's nodes from row {@link FIRST_NODE_ROW} on, and says so in row 25's w;
 * without a maturity it packs what it packed before, its node rows 0, and every value is as before,
 * bit for bit.
 *
 * A record of a body above R08's visibility cut for its ground's thermal emission (plan R08,
 * R08.T18.a; `atmosphere/discReflectance.ts`) carries its {@link DiscRecord.emission}: its disc is
 * drawn by the kernels' emissive forms, each sample adding the light its surface emits there
 * (`discEmissionAt`), and its emission block lies past the records and the limbs' spans, row 46's y
 * its first. Every other record packs what it packed before, its row 46's y 0, and is drawn by the
 * plain kernels.
 */
import type { BodyIdHex } from "@hyperion/protocol";

import { cross, dot, norm, normalise, scale, sub, type Vec3, vec3 } from "../../geometry/vec3";
import type { ClassMapDiscSurface, UniformDiscSurface } from "../appearance/bodyAppearance";
import {
  DISC_AIR_ROWS,
  DISC_EMISSION_ROWS,
  type DiscAir,
  type DiscEmission,
  discEmissionAt,
  packDiscAir,
  packDiscEmission,
} from "../atmosphere/discReflectance";
import {
  AIRLESS_LIGHTING,
  surfaceLightingDrawTextures,
  type SurfaceLightingReader,
  type SurfaceLightingTables,
} from "../atmosphere/surfaceLighting";
import {
  limbShareFromTable,
  phaseFactorFromTable,
  type PhaseFactorTable,
  phaseFactorTableOf,
  type PhotometricLaw,
} from "../appearance/law";
import { type ProjectionCamera, toViewAxes, type Viewport } from "../camera/projection";
import type { AnnulusSet } from "../lighting/annuli";
import { MAX_BODY_LIGHTS } from "../lighting/hostLights";
import { annulusVisibleFraction } from "../lighting/annuli";
import { PLANETSHINE_SOURCES_HIGH, planetshineIrradiance } from "../lighting/planetshine";
import { sphereIrradianceFactor } from "../lighting/sphereIrradiance";
import type { Rgb } from "../photometry/toneCurve";
import { HALF_FLOAT_MAX } from "../photometry/toneCurve";
import { METER_CLASS, type MeterClass } from "../post/meter";
import { type Rotation3, rotateToBody } from "../coords/rotation";
import type { TextureHandle } from "../engine/types";
import type { CloudBodyGpu } from "../clouds/cloudLayer";
import type { ScreenRect } from "../wireframe/submit";
import { MATURITY_NODES } from "../terrain/maturityNodes";
import { type NormalMapTexels, normalMapNormalAt } from "./discNormals";
import { edgeFootprintRad, edgeLatticeRad, edgePixelRad, edgeShapedShares } from "./classEdge";
import {
  classMapAlbedoAt,
  classMapReconstructionAt,
  type ClassMapTexels,
  discSurfaceLaws,
  MAX_DISC_CLASSES,
} from "./discSurface";
import { oblateAlbedoScale } from "./oblate";
import { discAzimuthOf, discTableAt, discThermalAt } from "../atmosphere/discTable";
import { gravityRatio } from "../atmosphere/oblate";
import {
  packRingShadowRows,
  RING_SHADOW_ROWS,
  ringShadowOnBody,
  type RingShadowRecord,
} from "../rings/ringShadows";

/**
 * A sample is lit directly where a star's horizon and eclipse terms exceed this share of the
 * face-on irradiance, so that `f32` and `f64` agree at the terminator's edge.
 */
export const LIT_IRRADIANCE = 1e-5;

/**
 * The first of a record's maturity node rows (R10.T1.c's client half): class k's node j at row
 * {@link FIRST_NODE_ROW} + K k + j, past R07's and R10's 52 rows.
 */
export const FIRST_NODE_ROW = 52;

/**
 * The first of a record's ring rows (plan R11, R11.T9.a; `ringShadow.wgsl`'s `ring_shadow_row`),
 * past the maturity nodes: R11's ring as its shadow on the body reads it, all 0 for a body that
 * casts none ({@link DiscRecord.ring}).
 */
export const FIRST_RING_SHADOW_ROW = FIRST_NODE_ROW + MAX_DISC_CLASSES * MATURITY_NODES;

/**
 * The first of a record's edge key rows (lane fix-jagged-biome-edges): class k's key in channel
 * k mod 4 of row {@link FIRST_EDGE_KEY_ROW} + ⌊k ÷ 4⌋, past the ring rows.
 */
export const FIRST_EDGE_KEY_ROW = FIRST_RING_SHADOW_ROW + RING_SHADOW_ROWS;

/**
 * `vec4f` rows per disc in the shader's `discs` buffer: R07's and R10's 52, a maturity node row
 * for each of K nodes of each of {@link MAX_DISC_CLASSES} classes, R11's ring rows
 * (`RING_SHADOW_ROWS`) and the classes' edge keys' four rows: 322 rows, 5,152 bytes a disc (318
 * before the keys, 308 before R11.T9.a, 832 before R10.T1.c).
 */
export const DISC_ROWS = FIRST_EDGE_KEY_ROW + MAX_DISC_CLASSES / 4;

/** The stars that light one disc at most: the brightest two, `MAX_BODY_LIGHTS`. */
export const MAX_DISC_LIGHTS = MAX_BODY_LIGHTS;

/** The occluders one disc's light is cut by at most: the two largest seen from it. */
export const MAX_DISC_OCCLUDERS = 2;

/** The lit neighbours that light one disc by planetshine at most: the high setting's count. */
export const MAX_DISC_SECONDARIES = PLANETSHINE_SOURCES_HIGH;

/**
 * A disc under this diameter, px, is sampled {@link FINE_DISC_SAMPLES}² times in every pixel: the
 * discs that can meet their point at the 3 px switch, 0.7 px above its band's top, 3.3 px
 * (decision-r07-small-disc-cost).
 */
export const FINE_DISC_PX = 4;

/**
 * Samples per axis in every pixel of a disc under {@link FINE_DISC_PX}: of the counts measured (4,
 * 5, 6 and 8 per axis), the only one that meets the point there to 1% (6 × 6 errs by 1.15%, 4 × 4
 * by 1.38%).
 */
export const FINE_DISC_SAMPLES = 8;

/**
 * A disc under this diameter, px, is sampled in every pixel, {@link SMALL_DISC_SAMPLES}² times from
 * {@link FINE_DISC_PX} up.
 */
export const SMALL_DISC_PX = 32;

/**
 * Samples per axis in every pixel of a disc from {@link FINE_DISC_PX} to under
 * {@link SMALL_DISC_PX}: within T8.a's 1% of the exact flux there, as 8 × 8 is (worst 0.52%
 * against 0.49%), for a quarter of its serial shades.
 */
export const SMALL_DISC_SAMPLES = 4;

/** Samples per axis in a larger disc's limb pixels. */
export const LIMB_SAMPLES = 4;

/** Samples per axis in a disc's wholly covered pixels and in its limb pixels. */
export interface DiscSamples {
  readonly interior: number;
  readonly limb: number;
}

/**
 * The cells per axis a disc `diameterPx` across takes in its pixels (R07.T8.c,
 * decision-r07-small-disc-cost).
 *
 * @remarks
 * Two levels below {@link SMALL_DISC_PX}: {@link FINE_DISC_SAMPLES} in every pixel under
 * {@link FINE_DISC_PX}, {@link SMALL_DISC_SAMPLES} in every pixel from there; one inside and
 * {@link LIMB_SAMPLES} on the limb above. A pure function of the frame, with no hysteresis: a disc
 * crossing 4 px changes its flux by up to 0.41%, one crossing 32 px by up to 0.29%, under half an
 * 8-bit step at white. A diameter that is not a number takes the large disc's counts, as an
 * unbounded one does.
 *
 * @param diameterPx - The disc's angular diameter at the centre pixel's scale
 *   (`angularDiameterPx`), px.
 * @param limbSamples - The cells per axis a larger disc's limb pixels take: {@link LIMB_SAMPLES},
 *   or `PhotorealSettings.floorLimbSamples` while the view's frame-rate floor stands at its lowest
 *   step (R07.T8.i).
 */
export function discSamples(diameterPx: number, limbSamples: number = LIMB_SAMPLES): DiscSamples {
  if (diameterPx < FINE_DISC_PX) {
    return { interior: FINE_DISC_SAMPLES, limb: FINE_DISC_SAMPLES };
  }
  if (diameterPx < SMALL_DISC_PX) {
    return { interior: SMALL_DISC_SAMPLES, limb: SMALL_DISC_SAMPLES };
  }
  return { interior: 1, limb: limbSamples };
}

/** The display channels' indices, r, g, b. */
const CHANNELS = [0, 1, 2] as const;

const FIRST_LIGHT_ROW = 6;
const LIGHT_ROWS = 8;
const FIRST_OCCLUDER_ROW = 22;
const AXES_ROW = 24;
const FIRST_CLASS_ROW = 26;
const FIRST_CLASS_TABLE_ROW = FIRST_CLASS_ROW + MAX_DISC_CLASSES;
const SECONDARY_COUNT_ROW = 46;
const FIRST_SECONDARY_ROW = 47;
const SECONDARY_ROWS = 2;
const CELL_SUMS_ROW = 51;

/**
 * Whether a record is lean (perf-bodies-pass-2): it has no planetshine source, no occluder and no
 * ring's shadow, so that its shading takes no pass of the planetshine and eclipse loops and its
 * ring's shadow is 1, and the lit bodies' lean forms (`draw.ts`' `leanSource`), which compile those
 * out, draw its bytes.
 */
export function isLeanRecord(record: DiscRecord): boolean {
  return (
    record.secondaries.length === 0 &&
    record.occluders.length === 0 &&
    (record.ring?.bands.length ?? 0) === 0
  );
}

/**
 * Whether a record's classes' edges are never shaped (perf-bodies-pass-3): fewer than two of its
 * classes carry an edge key, so that no two keyed classes ever meet at a point, or its shaping is
 * held wholly out near the hand-over (`edgeWeight` 0), or it is uniform; so that `edge_shape_disc`
 * leaves its shares as they are everywhere, and the forms that compile it out (`draw.ts`'
 * `leanSource`, `bodyDisc.wgsl`'s `UNKEYED_FORM`) draw its bytes. The record as its rows pack it:
 * its keys past its classes, which no point reads, do not count.
 */
export function isUnkeyedRecord(record: DiscRecord): boolean {
  if (record.surface.kind !== "class-map" || record.edgeWeight === 0) {
    return true;
  }
  const keys = record.surface.edgeKeys ?? [];
  const classes = Math.min(record.surface.laws.length, MAX_DISC_CLASSES);
  let keyed = 0;
  for (let k = 0; k < classes; k += 1) {
    keyed += (keys[k] ?? 0) === 0 ? 0 : 1;
  }
  return keyed < 2;
}

/**
 * Whether a record carries no texels' maturity (perf-bodies-pass-3; R10.T1.c): uniform, or its
 * class map without one, so that its row 25 says none and the forms that compile the maturity out
 * (`bodyDisc.wgsl`'s `UNMATURED_FORM`) draw its bytes.
 */
export function isUnmaturedRecord(record: DiscRecord): boolean {
  return record.surface.kind !== "class-map" || record.surface.texels.maturity === undefined;
}

/**
 * The bits of what a lean form of the lit bodies compiles out (`draw.ts`' `leanSource`): the
 * planetshine and eclipse loops and the ring's shadow (perf-bodies-pass-2; {@link isLeanRecord}),
 * the classes' edges' shaping and the texels' maturity (perf-bodies-pass-3; {@link isUnkeyedRecord},
 * {@link isUnmaturedRecord}).
 */
export const LEAN_CUT = { loops: 1, edges: 2, maturity: 4 } as const;

/** A lean form's cuts: a non-empty set of {@link LEAN_CUT}'s bits. */
export type LeanCuts = 1 | 2 | 3 | 4 | 5 | 6 | 7;

/** Every lean form's cuts, in order. */
export const LEAN_CUTS: ReadonlyArray<LeanCuts> = [1, 2, 3, 4, 5, 6, 7];

/**
 * The cuts a record can be drawn under ({@link LEAN_CUT}), each a term it never takes, or `null`
 * for none; its edges' shaping cut too wherever the view shapes no edges (`edgesShaped` false,
 * `GeometrySettings.classEdges` `off`, which draws every record unkeyed).
 */
export function leanCutsOf(record: DiscRecord, edgesShaped: boolean): LeanCuts | null {
  const cuts =
    (isLeanRecord(record) ? LEAN_CUT.loops : 0) +
    (!edgesShaped || isUnkeyedRecord(record) ? LEAN_CUT.edges : 0) +
    (isUnmaturedRecord(record) ? LEAN_CUT.maturity : 0);
  return cuts === 0 ? null : (LEAN_CUTS[cuts - 1] ?? null);
}

/**
 * Whether every pixel of a record can take its sums from the `disc cells` pass (R07.T8.d–e): every
 * pixel of it takes the same cells, at most {@link FINE_DISC_SAMPLES} per axis, as
 * {@link discSamples} gives every disc under {@link SMALL_DISC_PX}.
 *
 * @remarks
 * Since R07.T8.e (`decision-r08-t11-frame.md` §2) any surface and any air: the pass binds a
 * record's class map and its body's atmosphere tables, one dispatch for each set of them
 * ({@link DiscCellJobs.sets}). Before, a class map's disc and a disc with air summed their own
 * cells in their draws, the serial chain T8.d removed from the rest.
 */
export function drawnThroughCells(record: DiscRecord): boolean {
  const n = record.interiorSamples;
  return n === record.limbSamples && cellsTaken(n);
}

/**
 * Whether a record's limb pixels can take their sums from the `disc cells` pass (R07.T8.f): a disc
 * whose interior takes other cells than its limb, the limb's a whole number from 1 to
 * {@link FINE_DISC_SAMPLES}, as {@link discSamples} gives every disc of {@link SMALL_DISC_PX} or
 * more.
 */
export function limbThroughCells(record: DiscRecord): boolean {
  return record.interiorSamples !== record.limbSamples && cellsTaken(record.limbSamples);
}

/** Whether the pass's workgroup holds a pixel of n × n cells: n a whole number from 1 to 8. */
function cellsTaken(n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= FINE_DISC_SAMPLES;
}

/** Where the `disc cells` pass leaves the sums of every pixel of a record's rectangle (T8.d). */
export interface DiscCellRectangle {
  readonly kind: "rectangle";
  /** The index in `cell_sums` of its first pixel's sums, two `vec4f` a pixel. */
  readonly first: number;
  /** The rectangle summed, ⌊left⌋ and ⌊top⌋, px. */
  readonly leftPx: number;
  readonly topPx: number;
  /** Its width and height, ⌈right⌉ − ⌊left⌋ and ⌈bottom⌉ − ⌊top⌋, px. */
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * Where the `disc cells` pass leaves the sums of a large disc's limb pixels (T8.f), and of its
 * face's near-limb band (T8.g): the limb's at its limb cells from {@link DiscCellLimb.first}, then
 * the band's at its interior's one cell.
 */
export interface DiscCellLimb {
  readonly kind: "limb";
  /** The index in `cell_sums` of its first limb pixel's sums; its band's follow its limb's. */
  readonly first: number;
  /** Its spans' first row past the frame's records in `discs`, {@link LIMB_SPAN_ROWS} a pixel row. */
  readonly spanRow: number;
  /** Its pixel rows and their limb's spans. */
  readonly spans: LimbSpans;
  /**
   * Its face's near-limb band (T8.g, {@link faceBandSpans}) by the same rows, or `null` where the
   * face sums its own cells.
   */
  readonly band: LimbSpans | null;
}

/**
 * The rows of `discs` a large disc's pixel row takes past the records (T8.f–g): its limb's two
 * spans, then its face's near-limb band's two.
 */
export const LIMB_SPAN_ROWS = 4;

/** The `disc cells` kernel's invocations a workgroup (`bodyDiscCells.wgsl`'s CELL_INVOCATIONS). */
export const CELL_INVOCATIONS = 64;

/**
 * The pixels of n × n cells one workgroup of the `disc cells` kernel takes (R07.T8.g): ⌊64 ÷ n²⌋,
 * so that 64 one-cell pixels of a face's band share one, four pixels of 4 × 4, and one of 8 × 8.
 */
export function pixelsPerGroup(n: number): number {
  return Math.max(1, Math.floor(CELL_INVOCATIONS / (n * n)));
}

/** Where the `disc cells` pass leaves one record's pixels' sums. */
export type DiscCellRange = DiscCellRectangle | DiscCellLimb;

/**
 * One dispatch of the `disc cells` pass (R07.T8.e): the run of jobs whose records bind the same
 * textures, a body's atmosphere tables and a class map with its normal map, or none of them.
 */
export interface DiscCellSet {
  /** Its first job. */
  readonly first: number;
  /** Its jobs. */
  readonly count: number;
  /** One of its records, by index, whose textures the dispatch binds. */
  readonly record: number;
  /** Its first workgroup in {@link DiscCellJobs.groups} (R07.T8.g). */
  readonly firstGroup: number;
  /** Its workgroups, the dispatch's. */
  readonly groups: number;
  /**
   * Whether its records carry their ground's emission (R08.T18.a), which the `disc cells` kernel's
   * emissive form shades: a set's records all do, or none.
   */
  readonly emissive: boolean;
  /**
   * Whether its records carry their air beyond the boundary (R08.T16.b), which the kernel's air
   * form shades: a set's records all do, or none.
   */
  readonly air: boolean;
  /**
   * The cuts of the kernel's lean form its records are shaded by (perf-bodies-pass-2 and -3;
   * {@link leanCutsOf}), or `null` for its full form: a set's records all take the same.
   */
  readonly cuts: LeanCuts | null;
}

/**
 * A frame's jobs for the `disc cells` pass: one a pixel of each small disc, and of each large
 * disc's limb and its face's near-limb band.
 */
export interface DiscCellJobs {
  /**
   * Four `i32` a job, the shader's `vec4i`: the record's index, the pixel's x and y, px, and 0; laid
   * out by set ({@link DiscCellJobs.sets}), each set's records in their order, each rectangle's
   * pixels in row order, and each limb's spans and then its face band's, each in row order.
   */
  readonly jobs: Int32Array;
  /** The jobs J, the pixels whose sums the pass leaves, in the jobs' order. */
  readonly count: number;
  /** Each record's sums, by index; `null` for a record whose draws sum their own cells. */
  readonly ranges: ReadonlyArray<DiscCellRange | null>;
  /** The dispatches, in the jobs' order, each over its run of jobs. */
  readonly sets: ReadonlyArray<DiscCellSet>;
  /**
   * The limb spans' rows the records' buffer holds past the records, {@link LIMB_SPAN_ROWS} a
   * limb's pixel row.
   */
  readonly spanRows: number;
  /**
   * Four `u32` a workgroup, the shader's `vec4u` (R07.T8.g): its first job, its jobs, their cells
   * per axis n, and 0. Each range's runs of one n (a rectangle's; a limb's, then its face band's)
   * are cut into workgroups of {@link pixelsPerGroup} jobs, the last the rest, in the jobs' order,
   * so that each set's workgroups are a run from its {@link DiscCellSet.firstGroup}.
   */
  readonly groups: Uint32Array;
}

/** The jobs a frame takes at most: 2²⁴, past which row 51's `f32` would lose a first index. */
export const MAX_CELL_JOBS = 2 ** 24;

/**
 * The frame the `disc cells` pass shades in, the `discs` pass's own (`draw.ts`' `DiscCellFrame`):
 * its view rotation and projection as the engine packs them (`frame.wgsl`), and its output's size.
 */
export interface DiscLimbFrame {
  readonly viewRotation: ArrayLike<number>;
  readonly projection: ArrayLike<number>;
  readonly size: { readonly widthPx: number; readonly heightPx: number };
}

/**
 * A large disc's limb pixels (R07.T8.f), or its face's near-limb band (R07.T8.g), row by row: from
 * {@link LimbSpans.topPx}, each pixel row's two spans of pixels, the first [s₀, e₀) and the second
 * [s₁, e₁), px, an empty one's start its end.
 */
export interface LimbSpans {
  /** The first row's y, ⌊top⌋ of the rectangle, px. */
  readonly topPx: number;
  /** Four a row: s₀, e₀, s₁ and e₁. */
  readonly spans: Int32Array;
  /** The rows. */
  readonly rows: number;
  /** The pixels the spans hold. */
  readonly pixels: number;
}

/**
 * How far past the bound of the limb draw's pixels the spans take each edge, px of the limb angle's
 * largest gradient ({@link limbSpans}): about 10⁻⁴ rad at 60° across 1080p, and 6 × 10⁻⁶ rad at
 * the narrowest field (10°) across 4K, against the `f32` shader's error in the angle, about 10⁻⁷ rad
 * where its `atan2` and `asin` are near correctly rounded. WGSL allows those 4,096 ULP, which could
 * pass it; a pixel the spans then miss costs its own chain, not its light.
 */
const LIMB_SPAN_MARGIN_PX = 0.1;

/** An interval of a line, px, its ends possibly infinite. */
type LineInterval = readonly [number, number];

/**
 * The x interval, px, on which a line of the view r(x) = A + x B (view space, unnormalised; `sa`
 * and `sb` its S A and S B in the scaled space) points within `cosAngle`'s angle of the unit axis
 * û: S r · û ≥ cos θ |S r|, so (S r · û)² − cos² θ |S r|² ≥ 0 on the cone's nappe ahead, a quadratic
 * in x. With θ under π ÷ 2 the cone is convex, so the set is one interval, unbounded where the line
 * runs into the cone; `null` where the line misses it.
 */
function coneInterval(sa: Vec3, sb: Vec3, axis: Vec3, cosAngle: number): LineInterval | null {
  const l0 = dot(sa, axis);
  const l1 = dot(sb, axis);
  const n0 = dot(sa, sa);
  const n1 = dot(sa, sb);
  const n2 = dot(sb, sb);
  const c2 = cosAngle * cosAngle;
  const a2 = l1 * l1 - c2 * n2;
  const a1 = 2 * (l0 * l1 - c2 * n1);
  const a0 = l0 * l0 - c2 * n0;
  const inside = (x: number): boolean =>
    l0 + l1 * x >= cosAngle * Math.sqrt(n0 + 2 * n1 * x + n2 * x * x);
  if (a2 === 0) {
    // The line parallel to a side of the cone: a linear condition, one half-line at most.
    if (a1 === 0) {
      return null;
    }
    const root = -a0 / a1;
    if (a1 > 0) {
      return inside(root + 1) ? [root, Number.POSITIVE_INFINITY] : null;
    }
    return inside(root - 1) ? [Number.NEGATIVE_INFINITY, root] : null;
  }
  const discriminant = a1 * a1 - 4 * a2 * a0;
  if (discriminant < 0) {
    // No root: in the cone everywhere or nowhere, and a whole line lies in a cone only where the
    // cone is wider than a half-space.
    return null;
  }
  // The roots without cancellation (Press et al. 2007, Numerical Recipes, 3rd ed., §5.6).
  const q = -0.5 * (a1 + (a1 < 0 ? -1 : 1) * Math.sqrt(discriminant));
  const r1 = q / a2;
  const r2 = q === 0 ? r1 : a0 / q;
  const lo = Math.min(r1, r2);
  const hi = Math.max(r1, r2);
  if (a2 < 0) {
    return inside((lo + hi) / 2) ? [lo, hi] : null;
  }
  if (inside(lo - 1)) {
    return [Number.NEGATIVE_INFINITY, lo];
  }
  return inside(hi + 1) ? [hi, Number.POSITIVE_INFINITY] : null;
}

/** The smallest interval holding both, or the one there is. */
function hullOf(a: LineInterval | null, b: LineInterval | null): LineInterval | null {
  if (a === null || b === null) {
    return a ?? b;
  }
  return [Math.min(a[0], b[0]), Math.max(a[1], b[1])];
}

/**
 * A large disc's limb pixels as the limb draw (`edge_pass` 1, `bodyDisc.wgsl`'s `disc_pixel`)
 * shades them, conservatively, row by row (R07.T8.f; decision-r08-t11-frame §2), in the `disc
 * cells` pass's frame; `null` where its limb is too near a right angle from the camera's ray for
 * the bound, when the draw sums its own cells.
 *
 * @remarks
 * The draw shades a pixel whose four corners' mean limb angle is at most {@link OUTSIDE_PX} times
 * their gradient g and one of whose corners lies outside the limb or within
 * {@link LIMB_OVERLAP_PX} of g inside it. g is at most G = s √(k_x² + k_y²): k the most a pixel
 * turns the view's ray along each axis, 2 ÷ (W P₀₀) and 2 ÷ (H P₁₁) rad (the unnormalised ray's
 * step, at least its turn, its z being −1), and s = max(a ÷ c, c ÷ a) the most the scaled space
 * turns it more, its stretch's singular values' ratio. So each such pixel has a corner within the
 * cone of half-angle λ + (0.75 + m) G about the scaled centre, λ the limb's, and is not wholly
 * within the one of λ − (10⁻³ + m) G, m {@link LIMB_SPAN_MARGIN_PX}. Both cones are convex and meet
 * each line of corners in one interval (`coneInterval`), so a row's pixels are one span of the
 * pixels with a corner in the outer cone on either of its lines, its corners at whole x, less one
 * of the pixels wholly in the inner's, two spans at most. Every value is taken as the shader takes
 * it: the view's ray (`view_ray`) from the frame's projection, the body's axes through its rotation
 * (`to_view`). Each span is then trimmed at its ends to the pixels the draw's own tests may read,
 * in f64 ({@link trimLimbSpans}, R07.T8.h). A pixel the spans miss still draws the same light: its
 * draw sums its own cells (`pixel_cells`).
 */
export function limbSpans(record: DiscRecord, frame: DiscLimbFrame): LimbSpans | null {
  const view = limbViewOf(record, frame);
  const { limbRad, axis, stretch, stepXRad, stepYRad } = view;
  const boundRad = Math.max(stretch, 1 / stretch) * Math.hypot(stepXRad, stepYRad);
  const outerRad = limbRad + (OUTSIDE_PX + LIMB_SPAN_MARGIN_PX) * boundRad;
  const innerRad = limbRad - (LIMB_OVERLAP_PX + LIMB_SPAN_MARGIN_PX) * boundRad;
  if (!(outerRad < Math.PI / 2) || !(innerRad > 0)) {
    return null;
  }
  const cosOuter = Math.cos(outerRad);
  const cosInner = Math.cos(innerRad);
  // A line of pixel corners y: the outer cone's interval and the inner's.
  const lineAt = (y: number): readonly [LineInterval | null, LineInterval | null] => {
    const sa = view.lineStart(y);
    return [
      coneInterval(sa, view.lineStep, axis, cosOuter),
      coneInterval(sa, view.lineStep, axis, cosInner),
    ];
  };
  const { rect } = record;
  const left = Math.floor(rect.leftPx);
  const right = Math.ceil(rect.rightPx);
  const top = Math.floor(rect.topPx);
  const rows = Math.max(0, Math.ceil(rect.bottomPx) - top);
  const spans = new Int32Array(rows * 4);
  let above = lineAt(top);
  for (let row = 0; row < rows; row += 1) {
    const below = lineAt(top + row + 1);
    const hull = hullOf(above[0], below[0]);
    // Each pixel with a corner, at a whole x, in either line's interval of the outer cone.
    const start = hull === null ? left : Math.max(left, Math.ceil(hull[0]) - 1);
    const end = hull === null ? left : Math.max(start, Math.min(right, Math.floor(hull[1]) + 1));
    // The pixels whose four corners all lie in the inner cone, [cutStart, cutEnd): none by default.
    let cutStart = end;
    let cutEnd = end;
    const [upper, lower] = [above[1], below[1]];
    if (upper !== null && lower !== null) {
      const first = Math.ceil(Math.max(upper[0], lower[0]));
      const last = Math.floor(Math.min(upper[1], lower[1]));
      if (first < last) {
        cutStart = Math.min(end, Math.max(start, first));
        cutEnd = Math.min(end, Math.max(start, last));
      }
    }
    spans.set([start, cutStart, cutEnd, end], row * 4);
    above = below;
  }
  const pixels = trimLimbSpans(spans, rows, top, view);
  return { topPx: top, spans, rows, pixels };
}

/**
 * A large disc's limb as the `disc cells` pass's frame sees it, in the scaled space: the limb's
 * cone, the view's turn a pixel, and the lines of the view at a pixel row's y, each
 * r(x) = A + x B scaled (`coneInterval`'s `sa` and `sb`).
 */
interface LimbView {
  /** The scaled centre's unit direction, the cones' axis. */
  readonly axis: Vec3;
  /** The limb's half-angle λ about it, rad. */
  readonly limbRad: number;
  /** a ÷ c, the scaled space's stretch along the pole. */
  readonly stretch: number;
  /** The most a pixel turns the view's unnormalised ray along x and along y, rad. */
  readonly stepXRad: number;
  readonly stepYRad: number;
  /** The scaled S B of every line of the view. */
  readonly lineStep: Vec3;
  /** The scaled S A of the line at y, px. */
  readonly lineStart: (yPx: number) => Vec3;
  /**
   * The limb angle along the line at y, px, as `limb_angle` takes it at a point x of it, rad,
   * positive outside: the angle of S r(x) from the axis, less λ.
   */
  readonly angleRadAlong: (yPx: number) => (xPx: number) => number;
}

/**
 * A record's {@link LimbView} in a frame, every value taken as the shader takes it: the view's ray
 * (`view_ray`) from the frame's projection, the body's axes through its rotation (`to_view`).
 */
function limbViewOf(record: DiscRecord, frame: DiscLimbFrame): LimbView {
  const m = frame.viewRotation;
  const at = (i: number): number => m[i] ?? Number.NaN;
  const toView = (v: Vec3): Vec3 =>
    vec3(
      at(0) * v.x + at(4) * v.y + at(8) * v.z,
      at(1) * v.x + at(5) * v.y + at(9) * v.z,
      at(2) * v.x + at(6) * v.y + at(10) * v.z,
    );
  const { widthPx, heightPx } = frame.size;
  const p00 = frame.projection[0] ?? Number.NaN;
  const p11 = frame.projection[5] ?? Number.NaN;
  const pole = normalise(toView(record.pole));
  const stretch = 1 / record.polarOverEquatorial;
  const scaledCentre = stretchAlong(pole, stretch, toView(record.direction));
  const reach = norm(scaledCentre);
  const stepXRad = 2 / (widthPx * p00);
  const axis = scale(scaledCentre, 1 / reach);
  const limbRad = Math.asin(record.radiusOverDistance / reach);
  const lineStep = stretchAlong(pole, stretch, vec3(stepXRad, 0, 0));
  const lineStart = (yPx: number): Vec3 =>
    stretchAlong(pole, stretch, vec3(-1 / p00, (1 - (2 * yPx) / heightPx) / p11, -1));
  return {
    axis,
    limbRad,
    stretch,
    stepXRad,
    stepYRad: 2 / (heightPx * p11),
    lineStep,
    lineStart,
    angleRadAlong: (yPx) => {
      // Componentwise, with no vector made: the trim takes thousands a frame.
      const { x: ax, y: ay, z: az } = lineStart(yPx);
      const { x: bx, y: by, z: bz } = lineStep;
      const { x: ux, y: uy, z: uz } = axis;
      return (xPx) => {
        const sx = ax + xPx * bx;
        const sy = ay + xPx * by;
        const sz = az + xPx * bz;
        const cx = sy * uz - sz * uy;
        const cy = sz * ux - sx * uz;
        const cz = sx * uy - sy * ux;
        const across = Math.sqrt(cx * cx + cy * cy + cz * cz);
        return Math.atan2(across, sx * ux + sy * uy + sz * uz) - limbRad;
      };
    },
  };
}

/**
 * How far past the limb draw's own tests a pixel of its spans is kept ({@link trimLimbSpans}), px
 * of its corners' gradient: as {@link LIMB_SPAN_MARGIN_PX}, against the `f32` shader's error in
 * the angles, about 10⁻⁷ rad where its `atan2` and `asin` are near correctly rounded, some 10⁻⁴ px
 * at 1080p. A pixel trimmed that the draw reads after all sums its own cells: the same light, only
 * slower.
 */
const READ_MARGIN_PX = LIMB_SPAN_MARGIN_PX;

/**
 * The limb draw's (`edge_pass` 1, `disc_pixel`) test's f64 twin, by {@link READ_MARGIN_PX}: whether
 * it surely never reads a pixel, from its corners' limb angles, rad, in `disc_pixel`'s order, (x, y),
 * (x + 1, y), (x, y + 1) and (x + 1, y + 1): their mean over {@link OUTSIDE_PX} + m of their
 * gradient outside the limb, or every one over {@link LIMB_OVERLAP_PX} + m of it inside.
 */
function limbUnread(c00Rad: number, c10Rad: number, c01Rad: number, c11Rad: number): boolean {
  const gRadPerPx = Math.hypot(
    (c10Rad + c11Rad - c00Rad - c01Rad) / 2,
    (c01Rad + c11Rad - c00Rad - c10Rad) / 2,
  );
  if (!(gRadPerPx > 0)) {
    return false;
  }
  const insideRad = -(LIMB_OVERLAP_PX + READ_MARGIN_PX) * gRadPerPx;
  return (
    (c00Rad + c10Rad + c01Rad + c11Rad) / 4 > (OUTSIDE_PX + READ_MARGIN_PX) * gRadPerPx ||
    (c00Rad < insideRad && c10Rad < insideRad && c01Rad < insideRad && c11Rad < insideRad)
  );
}

/**
 * Trims each of a row's two limb spans (`spans`' [s₀, e₀) and [s₁, e₁), from row `topPx`) at both
 * ends of the pixels the limb draw surely never reads ({@link limbUnread}), in place, and gives the
 * pixels left (R07.T8.h).
 *
 * @remarks
 * The cones' bound holds every pixel the draw reads, and about twice as many: it takes a pixel a
 * corner of which, not its centre, lies within the bound, and the bound takes the limb's largest
 * gradient G, not the pixel's own. Their sums were shaded and never read: those outside the limb
 * shade nothing, but those inside it up to nine points a cell. The pixels the draw does not read
 * lie at a span's ends, outside the limb or wholly within it, so each end is trimmed to the first
 * pixel it may read, which leaves one run and the shader's lookup as it was. A row whose two spans
 * met keeps the pixels within it the draw does not read, at the top and bottom of the limb.
 */
function trimLimbSpans(spans: Int32Array, rows: number, topPx: number, view: LimbView): number {
  let pixels = 0;
  let upper = view.angleRadAlong(topPx);
  for (let row = 0; row < rows; row += 1) {
    const lower = view.angleRadAlong(topPx + row + 1);
    for (const span of [0, 1]) {
      const at = row * 4 + 2 * span;
      let from = spans[at] ?? 0;
      let to = spans[at + 1] ?? 0;
      // Inwards from each end, each step's two new corners beside the last pixel's two.
      if (from < to) {
        let up = upper(from);
        let down = lower(from);
        while (from < to) {
          const nextUp = upper(from + 1);
          const nextDown = lower(from + 1);
          if (!limbUnread(up, nextUp, down, nextDown)) {
            break;
          }
          from += 1;
          up = nextUp;
          down = nextDown;
        }
      }
      if (from < to) {
        let up = upper(to);
        let down = lower(to);
        while (to > from) {
          const lastUp = upper(to - 1);
          const lastDown = lower(to - 1);
          if (!limbUnread(lastUp, up, lastDown, down)) {
            break;
          }
          to -= 1;
          up = lastUp;
          down = lastDown;
        }
      }
      spans[at] = from;
      spans[at + 1] = to;
      pixels += to - from;
    }
    upper = lower;
  }
  return pixels;
}

/**
 * How far past the face band's bound its spans take each edge ({@link faceBandSpans}), px of the
 * limb angle's largest gradient: a quarter of a pixel, against the `f32` shader's error in that
 * gradient. That is its forward difference over {@link GRADIENT_STEP_PX} of two angles from the
 * scaled centre, each good to about 10⁻⁷ of itself where `atan2` is near correctly rounded, so
 * about 1.5 × 10⁻⁵ θ rad a pixel at the limb's angle θ: 2% of the gradient for Earth's limb from
 * 400 km at 60° across 1080p, and more at a narrower field or a wider view (23% at 10° across 4K
 * there). The band's reach of 2.71 px takes up to 9% of it; a pixel the spans miss past that costs
 * its own nine shades, not its light.
 */
const BAND_SPAN_MARGIN_PX = 0.25;

/**
 * A large disc's face pixels that `cell_samples` shades at more than one point, conservatively,
 * row by row (R07.T8.g; decision-r08-t11-frame §2): the interior draw's (`edge_pass` 0) pixels of
 * one cell within {@link NEAR_LIMB_CELLS} of the limb, in the `disc cells` pass's frame, by the rows
 * of the limb's ({@link limbSpans}); `null` for a record whose interior takes other than one cell,
 * or whose cones fail the bound as the limb's do, when the face sums its own cells.
 *
 * @remarks
 * The interior draw takes a pixel whose four corners lie inside the limb. Its one cell, the pixel,
 * is shaded at one point where its centre's depth δ = −angle ÷ slope, less its half extent
 * (|n_x| + |n_y|) ÷ 2 ≤ √2 ÷ 2 across the limb's normal, is over {@link NEAR_LIMB_CELLS}; otherwise
 * at up to nine, the band whose serial chain the fragment pays in every warp it crosses. The slope
 * is at most G′ = s max(k_x, k_y): the view's unit ray turns at most max(k_x, k_y) a pixel (its
 * unnormalised step, at least its turn, along two orthogonal axes), and the scaled space at most
 * s = max(a ÷ c, c ÷ a) more; `limbSpans`' √(k_x² + k_y²) bounds the corners' gradient, at most √2
 * looser. So each band pixel has its four corners within the cone of half-angle λ + m G′ about the
 * scaled centre, and its centre outside the one of λ − (2 + √2 ÷ 2 + m) G′, m
 * {@link BAND_SPAN_MARGIN_PX}. A row's pixels with every corner in the outer cone are one interval
 * of both its lines of corners, and those whose centre is in the inner cone one interval of its line
 * of centres, so the band is two spans at most. A pixel the spans miss still draws the same light:
 * it sums its own cell (`pixel_cells`).
 */
export function faceBandSpans(record: DiscRecord, frame: DiscLimbFrame): LimbSpans | null {
  if (record.interiorSamples !== 1) {
    return null;
  }
  const view = limbViewOf(record, frame);
  const { limbRad, axis, stretch, stepXRad, stepYRad, lineStep } = view;
  const gradientRad = Math.max(stretch, 1 / stretch) * Math.max(stepXRad, stepYRad);
  const outerRad = limbRad + BAND_SPAN_MARGIN_PX * gradientRad;
  const innerRad = limbRad - (NEAR_LIMB_CELLS + Math.SQRT1_2 + BAND_SPAN_MARGIN_PX) * gradientRad;
  if (!(outerRad < Math.PI / 2) || !(innerRad > 0)) {
    return null;
  }
  const cosOuter = Math.cos(outerRad);
  const cosInner = Math.cos(innerRad);
  const outerAt = (y: number): LineInterval | null =>
    coneInterval(view.lineStart(y), lineStep, axis, cosOuter);
  const { rect } = record;
  const left = Math.floor(rect.leftPx);
  const right = Math.ceil(rect.rightPx);
  const top = Math.floor(rect.topPx);
  const rows = Math.max(0, Math.ceil(rect.bottomPx) - top);
  const spans = new Int32Array(rows * 4);
  let pixels = 0;
  let above = outerAt(top);
  for (let row = 0; row < rows; row += 1) {
    const y = top + row;
    const below = outerAt(y + 1);
    // The pixels [x, x + 1) whose corners on both lines lie in the outer cone.
    let start = left;
    let end = left;
    if (above !== null && below !== null) {
      start = Math.max(left, Math.ceil(Math.max(above[0], below[0])));
      end = Math.max(start, Math.min(right, Math.floor(Math.min(above[1], below[1]))));
    }
    // Less the pixels whose centre, at x + ½ on the line y + ½, lies in the inner cone.
    let cutStart = end;
    let cutEnd = end;
    const centres = coneInterval(view.lineStart(y + 0.5), lineStep, axis, cosInner);
    if (centres !== null) {
      const first = Math.ceil(centres[0] - 0.5);
      const last = Math.floor(centres[1] - 0.5) + 1;
      if (first < last) {
        cutStart = Math.min(end, Math.max(start, first));
        cutEnd = Math.min(end, Math.max(start, last));
      }
    }
    spans.set([start, cutStart, cutEnd, end], row * 4);
    pixels += cutStart - start + (end - cutEnd);
    above = below;
  }
  return { topPx: top, spans, rows, pixels };
}

/**
 * The textures a record's draws and dispatch bind beyond the frame's, as `draw.ts`'
 * `LitBodyRenderer` chooses them: its class map, and its normal map where it carries one, and its
 * atmosphere's tables, each `null` where the renderer binds its own default (the texel of no
 * weight, the one-texel airless tables).
 */
function boundTexturesOf(record: DiscRecord): ReadonlyArray<TextureHandle | null> {
  const { surface, atmosphere, air } = record;
  const mapped = surface.kind === "class-map";
  return [
    mapped ? surface.weights : null,
    mapped ? (surface.normals?.texture ?? null) : null,
    air?.texture ?? null,
    ...(atmosphere === undefined ? [null] : Object.values(surfaceLightingDrawTextures(atmosphere))),
  ];
}

/** Whether two records' bound textures (`boundTexturesOf`) are the same, so that they may share a dispatch. */
function sameTextures(
  a: ReadonlyArray<TextureHandle | null>,
  b: ReadonlyArray<TextureHandle | null>,
): boolean {
  return a.length === b.length && a.every((texture, i) => texture === b[i]);
}

/**
 * A record's pixels for the pass before they are laid out: its rectangle's, its limb's with its
 * face band's, or none.
 */
type PlannedCells =
  | { readonly kind: "rectangle"; readonly pixels: number }
  | {
      readonly kind: "limb";
      readonly pixels: number;
      readonly spans: LimbSpans;
      readonly band: LimbSpans | null;
    };

function plannedCellsOf(record: DiscRecord, frame: DiscLimbFrame | null): PlannedCells | null {
  if (drawnThroughCells(record)) {
    const { rect } = record;
    const widthPx = Math.max(0, Math.ceil(rect.rightPx) - Math.floor(rect.leftPx));
    const heightPx = Math.max(0, Math.ceil(rect.bottomPx) - Math.floor(rect.topPx));
    return { kind: "rectangle", pixels: widthPx * heightPx };
  }
  if (frame === null || !limbThroughCells(record)) {
    return null;
  }
  const spans = limbSpans(record, frame);
  if (spans === null) {
    return null;
  }
  const band = faceBandSpans(record, frame);
  return { kind: "limb", pixels: spans.pixels + (band?.pixels ?? 0), spans, band };
}

/**
 * The records that may share a dispatch (R07.T8.e), each set's by index, in the order of its first
 * record, each record's textures taken once: those that bind the same textures, either all carry
 * their ground's emission or none do (R08.T18.a), either all carry their air or none do
 * (R08.T16.b), and all are shaded by the kernel's lean form of the same cuts or none by a lean one
 * (perf-bodies-pass-2 and -3; `cutsOf`), which the kernel's forms shade.
 */
function boundSets(
  records: ReadonlyArray<DiscRecord>,
  planned: ReadonlyArray<PlannedCells | null>,
  cutsOf: (record: DiscRecord) => LeanCuts | null,
): number[][] {
  const sets: Array<{
    readonly textures: ReadonlyArray<TextureHandle | null>;
    readonly emissive: boolean;
    readonly air: boolean;
    readonly cuts: LeanCuts | null;
    readonly indices: number[];
  }> = [];
  records.forEach((record, index) => {
    if (planned[index] === null) {
      return;
    }
    const textures = boundTexturesOf(record);
    const emissive = record.emission !== undefined;
    const air = record.air !== undefined;
    const cuts = cutsOf(record);
    const set = sets.find(
      (each) =>
        each.emissive === emissive &&
        each.air === air &&
        each.cuts === cuts &&
        sameTextures(each.textures, textures),
    );
    if (set === undefined) {
      sets.push({ textures, emissive, air, cuts, indices: [index] });
    } else {
      set.indices.push(index);
    }
  });
  return sets.map(({ indices }) => indices);
}

/** A range's jobs into `jobs` from its first: (record, x, y, 0) a pixel, in row order. */
function layJobs(jobs: Int32Array, index: number, range: DiscCellRange): void {
  if (range.kind === "rectangle") {
    for (let row = 0; row < range.heightPx; row += 1) {
      for (let column = 0; column < range.widthPx; column += 1) {
        jobs.set(
          [index, range.leftPx + column, range.topPx + row, 0],
          (range.first + row * range.widthPx + column) * 4,
        );
      }
    }
    return;
  }
  let job = range.first;
  // The limb's spans, then the face band's, each in row order.
  for (const { spans, topPx, rows } of range.band === null
    ? [range.spans]
    : [range.spans, range.band]) {
    for (let row = 0; row < rows; row += 1) {
      for (const span of [0, 1]) {
        const from = spans[row * 4 + 2 * span] ?? 0;
        const to = spans[row * 4 + 2 * span + 1] ?? 0;
        for (let x = from; x < to; x += 1) {
          jobs.set([index, x, topPx + row, 0], job * 4);
          job += 1;
        }
      }
    }
  }
}

/** A range's runs of jobs of one cell count: (first job, jobs, n) each, in the jobs' order. */
function runsOf(
  record: DiscRecord,
  range: DiscCellRange,
): ReadonlyArray<readonly [number, number, number]> {
  if (range.kind === "rectangle") {
    return [[range.first, range.widthPx * range.heightPx, record.limbSamples]];
  }
  const limb = [range.first, range.spans.pixels, record.limbSamples] as const;
  if (range.band === null || range.band.pixels === 0) {
    return [limb];
  }
  return [limb, [range.first + range.spans.pixels, range.band.pixels, record.interiorSamples]];
}

/**
 * The `disc cells` pass's jobs for a frame's records (R07.T8.d–g; decision-r07-small-disc-cost
 * §1.2, decision-r08-t11-frame §2).
 *
 * @remarks
 * Each record {@link drawnThroughCells} takes one job a pixel of [⌊left⌋, ⌈right⌉) ×
 * [⌊top⌋, ⌈bottom⌉), the rectangle {@link rasteriseDisc} walks: a superset of the pixels either of
 * its draws shades. Its pixel (x, y) finds its sums at first + (y − top) w + (x − left), which row
 * 51 carries. Given the pass's frame, each record {@link limbThroughCells}, a disc of 32 px or more,
 * takes one job a pixel of its limb's spans ({@link limbSpans}) at its limb's cells, then one a
 * pixel of its face's near-limb band ({@link faceBandSpans}) at its interior's one cell (R07.T8.g),
 * which the records' buffer holds past the records for its draws to find their sums by. The jobs
 * are laid out by the textures their records bind, one {@link DiscCellSet} a set in the order of
 * its first record, each set's records in their order (R07.T8.e), and cut into workgroups of
 * {@link pixelsPerGroup} pixels of one cell count ({@link DiscCellJobs.groups}, R07.T8.g). A record
 * whose pixels would take the jobs past `maxJobs`
 * takes none, and its draws sum their own cells, as before the pass; so does a limb whose span rows
 * would end past row 2²⁴ of the records' buffer, which row 51's `f32` could not index.
 *
 * @param maxJobs - The jobs at most: {@link MAX_CELL_JOBS}, or fewer where the device's buffers
 *   hold fewer pixels' sums.
 * @param frame - The `discs` pass's frame, in which a large disc's limb is found; `null` takes no
 *   limb.
 * @param emissiveCells - Whether the kernel's emissive form is there to shade the records that
 *   carry their ground's emission (R08.T18.a); without it they take no jobs, and their draws sum
 *   their own cells.
 * @param airCells - Whether the kernel's air form is there to shade the records that carry their
 *   air (R08.T16.b); without it they take no jobs, as without the emissive form.
 * @param emissiveAirCells - Whether its form for emission and air together is there to shade the
 *   records that carry both (R08.T18.b); without it they take no jobs.
 * @param discarded - The records, by index, whose draws discard every pixel they would read the
 *   sums of (R07.T8.h): a body handed over to its terrain under a coverage mask of every cell
 *   surveyed, whose figure and limb leave all its ground to the terrain. They take no jobs; a pixel
 *   their draws shade after all sums its own cells.
 * @param cutsOf - The cuts of the kernel's lean form that shades a record of the plain or the
 *   emissive form (perf-bodies-pass-2 and -3; {@link leanCutsOf}), where it is there, or `null`
 *   for its full form; a record of no lean kernel is shaded by its full one, the same bits.
 */
export function discCellJobs(
  records: ReadonlyArray<DiscRecord>,
  maxJobs: number = MAX_CELL_JOBS,
  frame: DiscLimbFrame | null = null,
  emissiveCells = false,
  airCells = false,
  emissiveAirCells = false,
  discarded: ReadonlySet<number> = new Set(),
  cutsOf: (record: DiscRecord) => LeanCuts | null = () => null,
): DiscCellJobs {
  const most = Math.min(maxJobs, MAX_CELL_JOBS);
  // A record takes cells where the kernel of its form is made: its emission's, its air's, or both's
  // (R08.T18.b).
  const formMade = (record: DiscRecord): boolean => {
    const emits = record.emission !== undefined;
    const aired = record.air !== undefined;
    return emits && aired ? emissiveAirCells : emits ? emissiveCells : aired ? airCells : true;
  };
  const planned = records.map((record, index) =>
    formMade(record) && !discarded.has(index) ? plannedCellsOf(record, frame) : null,
  );
  // A record of the plain or the emissive form is shaded by its cuts' lean form where it is made.
  const leanCutsFor = (record: DiscRecord): LeanCuts | null =>
    record.air === undefined ? cutsOf(record) : null;
  let count = 0;
  let spanRows = 0;
  const ranges: Array<DiscCellRange | null> = records.map(() => null);
  const sets: DiscCellSet[] = [];
  const groups: number[] = [];
  for (const indices of boundSets(records, planned, leanCutsFor)) {
    const first = count;
    const firstGroup = groups.length / 4;
    let head: number | null = null;
    for (const index of indices) {
      const plan = planned[index] ?? null;
      const record = records[index];
      if (plan === null || record === undefined || count + plan.pixels > most) {
        continue;
      }
      // A limb's span rows follow the records, where row 51's `f32` must still index them.
      if (
        plan.kind === "limb" &&
        records.length * DISC_ROWS + spanRows + LIMB_SPAN_ROWS * plan.spans.rows > MAX_CELL_JOBS
      ) {
        continue;
      }
      let range: DiscCellRange;
      if (plan.kind === "rectangle") {
        const { rect } = record;
        const leftPx = Math.floor(rect.leftPx);
        const topPx = Math.floor(rect.topPx);
        const widthPx = Math.max(0, Math.ceil(rect.rightPx) - leftPx);
        const heightPx = Math.max(0, Math.ceil(rect.bottomPx) - topPx);
        range = { kind: "rectangle", first: count, leftPx, topPx, widthPx, heightPx };
      } else {
        range = {
          kind: "limb",
          first: count,
          spanRow: spanRows,
          spans: plan.spans,
          band: plan.band,
        };
        spanRows += LIMB_SPAN_ROWS * plan.spans.rows;
      }
      ranges[index] = range;
      for (const [from, jobs, n] of runsOf(record, range)) {
        const per = pixelsPerGroup(n);
        for (let job = 0; job < jobs; job += per) {
          groups.push(from + job, Math.min(per, jobs - job), n, 0);
        }
      }
      count += plan.pixels;
      head ??= index;
    }
    const headRecord = head === null ? undefined : records[head];
    if (head !== null && headRecord !== undefined && count > first) {
      const groupCount = groups.length / 4;
      sets.push({
        first,
        count: count - first,
        record: head,
        firstGroup,
        groups: groupCount - firstGroup,
        emissive: headRecord.emission !== undefined,
        air: headRecord.air !== undefined,
        cuts: leanCutsFor(headRecord),
      });
    }
  }
  const jobs = new Int32Array(count * 4);
  ranges.forEach((range, index) => {
    if (range !== null) {
      layJobs(jobs, index, range);
    }
  });
  return { jobs, count, ranges, sets, spanRows, groups: Uint32Array.from(groups) };
}

/** One star lighting a disc, relative to the body's centre. */
export interface DiscLight {
  /** The star's unit direction from the body's centre, along the galactic axes. */
  readonly direction: Vec3;
  /** Its distance from the body's centre ÷ a. */
  readonly distance: number;
  /** Its radius ÷ a. */
  readonly radius: number;
  /** Its illuminance face-on at the body, lx, per display channel (r, g, b). */
  readonly illuminance: Rgb;
  /** Its annuli per display channel (r, g, b), each of the frame's K. */
  readonly annuli: readonly [AnnulusSet, AnnulusSet, AnnulusSet];
}

/** One lit neighbour lighting a disc by planetshine, relative to the body's centre (Design note 7). */
export interface DiscSecondary {
  /** The neighbour's unit direction from the body's centre, along the galactic axes. */
  readonly direction: Vec3;
  /** Its distance from the body's centre ÷ a. */
  readonly distance: number;
  /** Its radius ÷ a. */
  readonly radius: number;
  /** Its illuminance face-on at the body's centre, lx, per display channel (r, g, b). */
  readonly illuminance: Rgb;
}

/** One body that may eclipse a disc's stars, relative to the body's centre ÷ a. */
export interface DiscOccluder {
  readonly centre: Vec3;
  readonly radius: number;
}

/** A class map oriented by its body's rotation, as a disc draws it. */
export interface OrientedClassMap extends ClassMapDiscSurface {
  /** The rotation from the body-fixed axes to the galactic axes. */
  readonly rotation: Rotation3;
}

/** A disc's surface as it is drawn: one law, or a class map oriented on the body. */
export type DrawnDiscSurface = UniformDiscSurface | OrientedClassMap;

/** Everything one disc draw reads, before it is packed into `f32`. */
export interface DiscRecord {
  /** The body drawn. */
  readonly body: BodyIdHex;
  readonly rect: ScreenRect;
  /** The centre's unit direction from the camera, along the galactic axes. */
  readonly direction: Vec3;
  /** a ÷ D. */
  readonly radiusOverDistance: number;
  /** The pole's unit direction, along the galactic axes. */
  readonly pole: Vec3;
  /** c ÷ a, 1 for a sphere. */
  readonly polarOverEquatorial: number;
  /** Samples per axis in a wholly covered pixel and in a limb pixel. */
  readonly interiorSamples: number;
  readonly limbSamples: number;
  /**
   * What the disc shades with: one law, or a class map with a law per class (Design note 24).
   * Each law's A takes the factor that makes an oblate disc reach p equator-on at zero phase
   * (`oblateAlbedoScale` of its L), 1 for a sphere.
   */
  readonly surface: DrawnDiscSurface;
  /** The rows of the frame's phase table holding `discSurfaceLaws(surface)`, in its order. */
  readonly tableRows: ReadonlyArray<number>;
  /** The exposure scale over π, so that each pixel holds pre-exposed luminance. */
  readonly exposureOverPi: number;
  readonly lights: ReadonlyArray<DiscLight>;
  readonly occluders: ReadonlyArray<DiscOccluder>;
  /** Its planetshine sources (`planetshineSources`), the brightest first. */
  readonly secondaries: ReadonlyArray<DiscSecondary>;
  /**
   * Its body's atmosphere tables, which its draws bind (plan R08, R08.T9.b); absent for a body
   * without one, whose draws bind the defaults. The twin reads a body's lighting through a
   * {@link SurfaceLightingReader} given beside the record, as it reads a class map's texels.
   */
  readonly atmosphere?: SurfaceLightingTables;
  /**
   * Its ground's thermal emission, for a body above R08's visibility cut (plan R08, R08.T18.a;
   * `discReflectance.ts`' `discEmissionOf`), which the kernels' emissive forms draw; absent below
   * it, when the plain kernels draw it as before.
   */
  readonly emission?: DiscEmission;
  /**
   * Its body's air drawn by its reflectance table beyond the 10⁹ m boundary (plan R08, R08.T16.b;
   * `discReflectance.ts`' `DiscAir`), which the kernels' air forms draw; absent for a body drawn
   * airless, or by the full passes inside the boundary, when the plain kernels draw it as before.
   */
  readonly air?: DiscAir;
  /**
   * Its ring as the ring's shadow on it reads it (plan R11, R11.T9.a; `ringShadows.ts`), along the
   * galactic axes and in units of a, which the record's ring rows carry; absent for a body that
   * casts none, and for every body where R11's `ringShadowOnBody` is off.
   */
  readonly ring?: RingShadowRecord;
  /**
   * Its body's clouds this frame (plan R11, R11.T7.b; `LitBodyInput.clouds`), which its terrain's
   * cloudy forms bind (`terrain/frameTerrain.ts`' `terrainLightingOf`); the disc and mesh regimes
   * read none. Absent, its terrain draws by the plain forms.
   */
  readonly clouds?: CloudBodyGpu;
  /**
   * The weight, 0 to 1, of its class map's edges' shaping (lane fix-jagged-biome-edges, part 2;
   * `handover.ts`' `classEdgeWeight`): 0 near the hand-over, where the terrain draws its cells
   * unshaped; absent, 1.
   */
  readonly edgeWeight?: number;
}

/** The pole's stretch M x = x + (a ÷ c − 1)(x · p) p. */
function stretchAlong(pole: Vec3, stretch: number, x: Vec3): Vec3 {
  const along = (stretch - 1) * dot(x, pole);
  return vec3(x.x + along * pole.x, x.y + along * pole.y, x.z + along * pole.z);
}

/** The annuli in use, shared by every light of a frame: the first light's count. */
function annulusCount(record: DiscRecord): number {
  return record.lights[0]?.annuli[0].flux.length ?? 0;
}

/**
 * One of a record's laws as the shader holds it: A scaled per channel, L(0) and its phase table,
 * whose alpha holds its L(α).
 */
interface ScaledLaw {
  readonly a: Rgb;
  /** L(0). */
  readonly share: number;
  readonly table: PhaseFactorTable;
  readonly tableRow: number;
  /** The figure's factor on A, `oblateAlbedoScale` of L(0); a class's nodes take it too. */
  readonly albedoScale: number;
}

/**
 * A record's laws in `discSurfaceLaws`' order, each A scaled for the figure.
 *
 * @throws Error if the surface has more than `MAX_DISC_CLASSES` classes, or a table row is missing.
 */
function scaledLaws(record: DiscRecord): ScaledLaw[] {
  const laws = discSurfaceLaws(record.surface);
  if (laws.length > MAX_DISC_CLASSES + 1) {
    throw new Error(
      `a disc shades with at most ${MAX_DISC_CLASSES} classes, got ${laws.length - 1}`,
    );
  }
  return laws.map((law, m) => {
    const tableRow = record.tableRows[m];
    if (tableRow === undefined) {
      throw new Error(`law ${m} of disc ${record.body} has no row of the phase table`);
    }
    return scaledLawOf(law, record.polarOverEquatorial, tableRow);
  });
}

/** A law as the shader holds it, its A scaled for a figure of c ÷ a `polarOverEquatorial`. */
function scaledLawOf(
  law: PhotometricLaw,
  polarOverEquatorial: number,
  tableRow: number,
): ScaledLaw {
  const k = oblateAlbedoScale(law.lommelSeeligerShare, polarOverEquatorial);
  return {
    a: [law.a[0] * k, law.a[1] * k, law.a[2] * k],
    share: law.lommelSeeligerShare,
    table: phaseFactorTableOf(law),
    tableRow,
    albedoScale: k,
  };
}

/** `law` with its A an albedo `a` drawn from its nodes, unscaled, scaled as its own A is. */
function withAlbedo(law: ScaledLaw, a: Rgb): ScaledLaw {
  const k = law.albedoScale;
  return { ...law, a: [a[0] * k, a[1] * k, a[2] * k] };
}

/** The body-fixed x and y axes along the galactic axes: the rotation's first two columns. */
function bodyAxesOf(rotation: Rotation3): readonly [Vec3, Vec3] {
  return [rotateToBody(rotation, vec3(1, 0, 0)), rotateToBody(rotation, vec3(0, 1, 0))];
}

/**
 * Packs the frame's discs as the shader's `array<vec4f>`, {@link DISC_ROWS} rows each.
 *
 * @remarks
 * A class map that carries its texels' maturity (R10.T1.c's client half) sets row 25's w and fills
 * the node rows of each class drawn from its nodes, from {@link FIRST_NODE_ROW}: class k's node j at
 * row {@link FIRST_NODE_ROW} + K k + j, its r, g and b times the figure's factor on the class's A,
 * node 0's w 1. Every other disc writes the rows it wrote before, its node rows 0.
 *
 * Row 51 says where the `disc cells` pass leaves a record's sums: a rectangle's first sum, ⌊left⌋,
 * ⌊top⌋ and width (T8.d); a large disc's limb's first span row, its rows, ⌊top⌋ and −1 (T8.f); or
 * −1 in x where its draws sum their own cells. The limbs' spans follow the records,
 * {@link LIMB_SPAN_ROWS} rows a pixel row, the limb's two spans and then its face band's two
 * (T8.g; empty without a band), each one span's first sum, its first pixel's x and its end's, px,
 * and 0, so that the buffer is {@link DISC_ROWS} rows a record and `cells.spanRows` more.
 *
 * Past the spans, each record that carries its ground's emission (R08.T18.a) has its block,
 * `DISC_EMISSION_ROWS` rows in the records' order (`packDiscEmission`, at the record's exposure
 * scale), whose first row its row 46's y holds; 0 there for every other record, as before. Past
 * those, each record that carries its air (R08.T16.b) has its block, `DISC_AIR_ROWS` rows in the
 * records' order (`packDiscAir`), whose first row its row 46's z holds; 0 for every other record.
 *
 * @param cells - The `disc cells` pass's jobs for these records, whose ranges row 51 carries; `null`
 *   where no pass runs, when every record's row 51 says its draws sum their own cells.
 * @throws Error if `cells` was made for another number of records.
 */
export function packDiscRecords(
  records: ReadonlyArray<DiscRecord>,
  cells: DiscCellJobs | null = null,
): Float32Array {
  if (cells !== null && cells.ranges.length !== records.length) {
    throw new Error(
      `the cell pass's jobs are for ${cells.ranges.length} records, not ${records.length}`,
    );
  }
  const recordRows = records.length * DISC_ROWS;
  // The emission blocks past the spans, each record's first row by its index (R08.T18.a), then the
  // air blocks (R08.T16.b).
  const firstBlockRow = recordRows + (cells?.spanRows ?? 0);
  const blockRows = new Map<number, number>();
  records.forEach((record, index) => {
    if (record.emission !== undefined) {
      blockRows.set(index, firstBlockRow + blockRows.size * DISC_EMISSION_ROWS);
    }
  });
  const firstAirRow = firstBlockRow + blockRows.size * DISC_EMISSION_ROWS;
  const airRows = new Map<number, number>();
  records.forEach((record, index) => {
    if (record.air !== undefined) {
      airRows.set(index, firstAirRow + airRows.size * DISC_AIR_ROWS);
    }
  });
  const out = new Float32Array((firstAirRow + airRows.size * DISC_AIR_ROWS) * 4);
  records.forEach((record, index) => {
    const base = index * DISC_ROWS * 4;
    const put = (rowIndex: number, values: ReadonlyArray<number>): void => {
      out.set(values, base + rowIndex * 4);
    };
    const { rect, direction: u, pole } = record;
    put(0, [rect.leftPx, rect.topPx, rect.rightPx, rect.bottomPx]);
    put(1, [u.x, u.y, u.z, record.radiusOverDistance]);
    put(2, [pole.x, pole.y, pole.z, record.polarOverEquatorial]);
    put(3, [
      record.interiorSamples,
      record.limbSamples,
      Math.min(record.lights.length, MAX_DISC_LIGHTS),
      Math.min(record.occluders.length, MAX_DISC_OCCLUDERS),
    ]);
    const [uniform, ...classes] = scaledLaws(record);
    if (uniform !== undefined) {
      put(4, [...uniform.a, uniform.share]);
    }
    put(5, [uniform?.tableRow ?? 0, annulusCount(record), record.exposureOverPi, classes.length]);
    const maturity =
      record.surface.kind === "class-map" ? record.surface.texels.maturity : undefined;
    if (record.surface.kind === "class-map") {
      const [x, y] = bodyAxesOf(record.surface.rotation);
      // w: whether the map carries the field's normal map, which binding 14 holds (R10.T10.g).
      put(AXES_ROW, [x.x, x.y, x.z, record.surface.normals === null ? 0 : 1]);
      // w: whether it carries its texels' maturity, past its weights' layers (R10.T1.c).
      put(AXES_ROW + 1, [y.x, y.y, y.z, maturity === undefined ? 0 : 1]);
    }
    classes.forEach((law, k) => {
      put(FIRST_CLASS_ROW + k, [...law.a, law.share]);
      out[base + FIRST_CLASS_TABLE_ROW * 4 + k] = law.tableRow;
    });
    if (record.surface.kind === "class-map") {
      // Each class's edge key, 0 where it has none (lane fix-jagged-biome-edges).
      const keys = record.surface.edgeKeys ?? [];
      for (let k = 0; k < Math.min(classes.length, MAX_DISC_CLASSES); k += 1) {
        out[base + FIRST_EDGE_KEY_ROW * 4 + k] = keys[k] ?? 0;
      }
    }
    if (maturity !== undefined) {
      // Each drawn class's nodes, scaled for the figure as its A is, node 0's w its flag; an
      // undrawn class's rows stay 0 and are never read.
      classes.forEach((law, k) => {
        if (maturity.drawn[k] !== true) {
          return;
        }
        for (let j = 0; j < MATURITY_NODES; j += 1) {
          const at = 3 * (MATURITY_NODES * k + j);
          const factor = law.albedoScale;
          put(FIRST_NODE_ROW + MATURITY_NODES * k + j, [
            (maturity.nodes[at] ?? 0) * factor,
            (maturity.nodes[at + 1] ?? 0) * factor,
            (maturity.nodes[at + 2] ?? 0) * factor,
            j === 0 ? 1 : 0,
          ]);
        }
      });
    }
    record.lights.slice(0, MAX_DISC_LIGHTS).forEach((light, j) => {
      const first = FIRST_LIGHT_ROW + j * LIGHT_ROWS;
      put(first, [light.direction.x, light.direction.y, light.direction.z, light.distance]);
      put(first + 1, [...light.illuminance, light.radius]);
      light.annuli.forEach((set, c) => {
        // DiscAnnuli: the outer edge of each annulus and its flux, at most four.
        put(
          first + 2 + 2 * c,
          [1, 2, 3, 4].map((edge) => set.edges[edge] ?? 1),
        );
        put(
          first + 3 + 2 * c,
          [0, 1, 2, 3].map((annulus) => set.flux[annulus] ?? 0),
        );
      });
    });
    record.occluders.slice(0, MAX_DISC_OCCLUDERS).forEach((occluder, slot) => {
      const c = occluder.centre;
      put(FIRST_OCCLUDER_ROW + slot, [c.x, c.y, c.z, occluder.radius]);
    });
    if (record.ring !== undefined) {
      out.set(packRingShadowRows(record.ring), base + FIRST_RING_SHADOW_ROW * 4);
    }
    const secondaries = record.secondaries.slice(0, MAX_DISC_SECONDARIES);
    // y: the first row of its emission block, 0 for none (R08.T18.a); z: of its air block, 0 for
    // none (R08.T16.b); w: the share of its classes' edges' shaping held out near the hand-over,
    // 0 for none (lane fix-jagged-biome-edges).
    put(SECONDARY_COUNT_ROW, [
      secondaries.length,
      blockRows.get(index) ?? 0,
      airRows.get(index) ?? 0,
      1 - (record.edgeWeight ?? 1),
    ]);
    const blockRow = blockRows.get(index);
    if (record.emission !== undefined && blockRow !== undefined) {
      out.set(packDiscEmission(record.emission, record.exposureOverPi * Math.PI), blockRow * 4);
    }
    const airRow = airRows.get(index);
    if (record.air !== undefined && airRow !== undefined) {
      out.set(packDiscAir(record.air), airRow * 4);
    }
    secondaries.forEach((source, j) => {
      const first = FIRST_SECONDARY_ROW + j * SECONDARY_ROWS;
      const d = source.direction;
      put(first, [d.x, d.y, d.z, source.distance]);
      put(first + 1, [...source.illuminance, source.radius]);
    });
    const range = cells?.ranges[index] ?? null;
    if (range === null) {
      put(CELL_SUMS_ROW, [-1, 0, 0, 0]);
    } else if (range.kind === "rectangle") {
      put(CELL_SUMS_ROW, [range.first, range.leftPx, range.topPx, range.widthPx]);
    } else {
      const { rows, topPx } = range.spans;
      put(CELL_SUMS_ROW, [recordRows + range.spanRow, rows, topPx, -1]);
      // The limb's spans in each row's first two rows, then the face band's (empty without one),
      // each band's sums after the limb's.
      const lists = [range.spans.spans, range.band?.spans ?? null] as const;
      let first = range.first;
      lists.forEach((spans, list) => {
        for (let row = 0; row < rows; row += 1) {
          for (const span of [0, 1]) {
            const from = spans?.[row * 4 + 2 * span] ?? 0;
            const to = spans?.[row * 4 + 2 * span + 1] ?? 0;
            const at = recordRows + range.spanRow + LIMB_SPAN_ROWS * row + 2 * list + span;
            out.set([first, from, to, 0], at * 4);
            first += to - from;
          }
        }
      });
    }
  });
  return out;
}

/**
 * A class map as one camera sees it: its texels, its normal map's (R10.T10.g) or `null`, and the
 * body-fixed axes in the view's axes.
 */
interface ViewClassMap {
  readonly texels: ClassMapTexels;
  readonly normals: NormalMapTexels | null;
  readonly axes: readonly [Vec3, Vec3, Vec3];
  /** Each class's edge key, 0 for none (lane fix-jagged-biome-edges). */
  readonly edgeKeys: ReadonlyArray<number>;
  /** The weight of its classes' edges' shaping (`DiscRecord.edgeWeight`), 1 where none is given. */
  readonly edgeWeight: number;
}

/** The record seen from one camera: everything in the view's axes. */
interface ViewBody {
  readonly centre: Vec3;
  readonly pole: Vec3;
  readonly stretch: number;
  readonly radius: number;
  readonly scaledCentre: Vec3;
  readonly lights: ReadonlyArray<{ readonly place: Vec3; readonly light: DiscLight }>;
  readonly occluders: ReadonlyArray<DiscOccluder>;
  readonly secondaries: ReadonlyArray<{ readonly place: Vec3; readonly source: DiscSecondary }>;
  readonly laws: ReadonlyArray<ScaledLaw>;
  /** `null` for a uniform surface. */
  readonly classMap: ViewClassMap | null;
  /** Its atmosphere's lookups (R08.T9.b), or a body's without one. */
  readonly lighting: SurfaceLightingReader;
  /** Its emission's star in the view's axes (R08.T18.a); `null` for a record with no emission. */
  readonly emissionStar: Vec3 | null;
  /** Its ring's shadow record in the view's axes (R11.T9.a); `null` for a record with no ring. */
  readonly ring: RingShadowRecord | null;
  /**
   * A pixel's angle at the camera, rad, 2 ÷ (H P₁₁) as the shader takes it (lane
   * fix-jagged-biome-edges); `Infinity` where no viewport is given, under which no edge is shaped.
   */
  readonly pixelRad: number;
}

function viewBodyOf(
  record: DiscRecord,
  camera: ProjectionCamera,
  texels: ClassMapTexels | null,
  lighting: SurfaceLightingReader,
  viewport: Viewport | null = null,
): ViewBody {
  const toView = (v: Vec3): Vec3 => toViewAxes(v, camera.orientation);
  const centre = toView(record.direction);
  const pole = normalise(toView(record.pole));
  const stretch = 1 / record.polarOverEquatorial;
  const laws = scaledLaws(record);
  let classMap: ViewClassMap | null = null;
  if (record.surface.kind === "class-map") {
    if (texels === null || texels.classes !== record.surface.laws.length) {
      throw new Error(`the twin of class-map disc ${record.body} needs its map's texels`);
    }
    const [bodyX, bodyY] = bodyAxesOf(record.surface.rotation);
    const x = toView(bodyX);
    const y = toView(bodyY);
    classMap = {
      texels,
      normals: record.surface.normals?.texels ?? null,
      axes: [x, y, cross(x, y)],
      edgeKeys: record.surface.edgeKeys ?? [],
      edgeWeight: record.edgeWeight ?? 1,
    };
  }
  // The shader's P₁₁ is the projection's y scale, s × aspect (`rayThrough`).
  const pixelRad =
    viewport === null
      ? Infinity
      : edgePixelRad(
          viewport.heightPx,
          (1 / Math.tan(camera.fovXRad / 2)) * (viewport.widthPx / viewport.heightPx),
        );
  return {
    centre,
    pole,
    stretch,
    radius: record.radiusOverDistance,
    scaledCentre: stretchAlong(pole, stretch, centre),
    laws,
    classMap,
    lighting,
    emissionStar: record.emission === undefined ? null : toView(record.emission.star),
    ring: record.ring === undefined ? null : { ...record.ring, normal: toView(record.ring.normal) },
    pixelRad,
    lights: record.lights
      .slice(0, MAX_DISC_LIGHTS)
      .map((light) => ({ place: scale(toView(light.direction), light.distance), light })),
    occluders: record.occluders
      .slice(0, MAX_DISC_OCCLUDERS)
      .map((occluder) => ({ centre: toView(occluder.centre), radius: occluder.radius })),
    secondaries: record.secondaries
      .slice(0, MAX_DISC_SECONDARIES)
      .map((source) => ({ place: scale(toView(source.direction), source.distance), source })),
  };
}

/** The ray through a point of the view, px, in view space, as `view_ray` builds it. */
export function viewRay(
  xPx: number,
  yPx: number,
  camera: ProjectionCamera,
  viewport: Viewport,
): Vec3 {
  const s = 1 / Math.tan(camera.fovXRad / 2);
  return rayThrough(xPx, yPx, viewport, s, s * (viewport.widthPx / viewport.heightPx));
}

/**
 * {@link viewRay} for one camera and viewport, its projection's scales taken once: the rasterisers
 * cast millions of rays through one view, and the tangent is the same for each.
 */
function viewRays(
  camera: ProjectionCamera,
  viewport: Viewport,
): (xPx: number, yPx: number) => Vec3 {
  const s = 1 / Math.tan(camera.fovXRad / 2);
  const sAspect = s * (viewport.widthPx / viewport.heightPx);
  return (xPx, yPx) => rayThrough(xPx, yPx, viewport, s, sAspect);
}

/** The ray through a point of the view, px, from the projection's scales s and s × aspect. */
function rayThrough(
  xPx: number,
  yPx: number,
  viewport: Viewport,
  s: number,
  sAspect: number,
): Vec3 {
  const ndcX = (xPx / viewport.widthPx) * 2 - 1;
  const ndcY = 1 - (yPx / viewport.heightPx) * 2;
  return normalise(vec3(ndcX / s, ndcY / sAspect, -1));
}

/**
 * Where a ray meets the spheroid, from the body's centre ÷ a, or `null`: by cross products in the
 * scaled space, as `hit_spheroid` does to keep a small body's limb in `f32`.
 */
function hitSpheroid(body: ViewBody, ray: Vec3): Vec3 | null {
  const scaled = normalise(stretchAlong(body.pole, body.stretch, ray));
  if (dot(scaled, body.scaledCentre) <= 0) {
    return null;
  }
  const across = cross(scaled, body.scaledCentre);
  const h2 = body.radius * body.radius - dot(across, across);
  if (h2 < 0) {
    return null;
  }
  const scaledHit = sub(scale(cross(across, scaled), -1), scale(scaled, Math.sqrt(h2)));
  const hit = stretchAlong(body.pole, 1 / body.stretch, scaledHit);
  return scale(hit, 1 / body.radius);
}

/** One sample's light, pre-exposed, and whether a star lights it directly. */
interface Shaded {
  readonly radiance: Rgb;
  readonly lit: boolean;
}

/**
 * The share of each of the body's laws at the point `q` (from the centre ÷ a): the uniform law's
 * alone, or under a class map the shares the survey-masked bilinear reconstruction gives at the
 * point's cube-sphere direction (`classMapSharesAt`, R10.T10.d), their classes' edges shaped at the
 * pixel's footprint, of the datum's μ `muDatum`, as `surface_at` shapes them (lane
 * fix-jagged-biome-edges; none where the body was seen through no viewport). R05's spheroid point
 * of the unit direction d is M d (`spheroidPoint`), so d is q stretched along the pole by a ÷ c,
 * taken along the body-fixed axes.
 */
function sharesAt(body: ViewBody, q: Vec3, muDatum: number): number[] {
  if (body.classMap === null) {
    return [1];
  }
  const d = normalise(stretchAlong(body.pole, body.stretch, q));
  const [x, y, z] = body.classMap.axes;
  const direction = [dot(d, x), dot(d, y), dot(d, z)] as const;
  const reconstruction = classMapReconstructionAt(body.classMap.texels, direction);
  if (reconstruction.meanPurity === null || !Number.isFinite(body.pixelRad)) {
    return [...reconstruction.shares];
  }
  // The pixel's footprint on the unit sphere, as `shade` takes it (lane fix-jagged-biome-edges).
  const distanceOverRadius = norm(
    vec3(
      q.x + body.centre.x / body.radius,
      q.y + body.centre.y / body.radius,
      q.z + body.centre.z / body.radius,
    ),
  );
  return edgeShapedShares(reconstruction.shares, body.classMap.edgeKeys, {
    direction: normaliseXyz(direction),
    footprintRad: edgeFootprintRad(distanceOverRadius, body.pixelRad, muDatum),
    latticeRad: edgeLatticeRad(reconstruction.latticeSt),
    meanPurity: reconstruction.meanPurity,
    weight: body.classMap.edgeWeight,
  });
}

/** `v` scaled to unit length. */
function normaliseXyz(v: readonly [number, number, number]): readonly [number, number, number] {
  const length = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / length, v[1] / length, v[2] / length];
}

/**
 * The body's laws at the point `q` (from the centre ÷ a) of laws' shares `shares`, as `surface_at`
 * takes their A (R10.T1.c's client half): the body's own, unless its class map carries its texels'
 * maturity, when each class drawn from its nodes there (`classMapAlbedoAt`, at the point's
 * cube-sphere direction as {@link sharesAt} takes it) has that A, scaled for the figure as its own.
 */
function lawsAt(body: ViewBody, q: Vec3, shares: ReadonlyArray<number>): ReadonlyArray<ScaledLaw> {
  if (body.classMap?.texels.maturity === undefined) {
    return body.laws;
  }
  const d = normalise(stretchAlong(body.pole, body.stretch, q));
  const [x, y, z] = body.classMap.axes;
  const albedos = classMapAlbedoAt(body.classMap.texels, [dot(d, x), dot(d, y), dot(d, z)], shares);
  if (albedos === null) {
    return body.laws;
  }
  return body.laws.map((law, m) => {
    const a = m === 0 ? null : (albedos[m - 1] ?? null);
    return a === null ? law : withAlbedo(law, a);
  });
}

/** The shading normal n′ at a point, in the view's axes, and whether it is the normal map's. */
interface ShadingNormal {
  readonly normal: Vec3;
  readonly mapped: boolean;
}

/**
 * The shading normal at the point `q` (from the centre ÷ a) whose datum normal is `datum`
 * (R10.T10.g; `bodyDisc.wgsl`'s `shading_normal`): `datum` where the body's class map carries no
 * normal map or the map holds none at the point's cube-sphere direction; otherwise the map's
 * reconstruction there (`normalMapNormalAt`), body-fixed, turned into the view's axes and
 * renormalised.
 */
function shadingNormalAt(body: ViewBody, q: Vec3, datum: Vec3): ShadingNormal {
  const normals = body.classMap?.normals ?? null;
  if (body.classMap === null || normals === null) {
    return { normal: datum, mapped: false };
  }
  const d = normalise(stretchAlong(body.pole, body.stretch, q));
  const [x, y, z] = body.classMap.axes;
  const fixed = normalMapNormalAt(normals, [dot(d, x), dot(d, y), dot(d, z)]);
  if (fixed === null) {
    return { normal: datum, mapped: false };
  }
  return {
    normal: normalise(
      vec3(
        fixed.x * x.x + fixed.y * y.x + fixed.z * z.x,
        fixed.x * x.y + fixed.y * y.y + fixed.z * z.y,
        fixed.x * x.z + fixed.y * y.z + fixed.z * z.z,
      ),
    ),
    mapped: true,
  };
}

/** The angle between two unit vectors from their dot product `cosine`, rad, 0 to π. */
function angleFrom(cosine: number): number {
  return Math.acos(Math.min(1, Math.max(-1, cosine)));
}

/** R08's sky irradiance on the datum times a tilted surface's share of it, per channel. */
function tiltedSky(sky: Rgb, tilt: number): Rgb {
  return [sky[0] * tilt, sky[1] * tilt, sky[2] * tilt];
}

/**
 * The reflectance I/F of the body's laws by their shares at a point lit by one source:
 * A f(α) [L(α) · 2h ÷ (μ₀ + μ) + (1 − L(α)) h], f and L(α) from each law's row, with h the source's
 * irradiance factor in place of μ₀
 * (it equals μ₀ wherever the whole source is up, and lights the soft band past the terminator) and
 * the Lommel–Seeliger term's μ₀ + μ floored at the source's angular radius, so that it stays
 * bounded at the limb in that band; `surface_reflectance` and `lit_disc_term` in the shader.
 */
function surfaceReflectance(
  laws: ReadonlyArray<ScaledLaw>,
  shares: ReadonlyArray<number>,
  h: number,
  mu0: number,
  mu: number,
  alpha: number,
  sourceRadius: number,
): Rgb {
  const lsDenominator = Math.max(Math.max(mu0, 0) + mu, sourceRadius);
  const reflectance: [number, number, number] = [0, 0, 0];
  laws.forEach((law, m) => {
    const weight = shares[m] ?? 0;
    if (!(weight > 0)) {
      return;
    }
    const share = limbShareFromTable(law.table, alpha);
    const discTerm = (share * 2 * h) / lsDenominator + (1 - share) * h;
    const f = phaseFactorFromTable(law.table, alpha);
    for (const c of CHANNELS) {
      reflectance[c] += weight * law.a[c] * f[c] * discTerm;
    }
  });
  return reflectance;
}

/**
 * The I/F of a disc's laws by their shares at a point lit by one point source wholly above its
 * horizon, by the disc's own arithmetic (`surface_reflectance` with h = μ₀ and no source radius),
 * each law's A scaled for the figure as a record's laws are: the twin R10's hand-over holds the
 * terrain's to (plan R10, R10.T10.e). Nothing where μ₀ or μ is not positive.
 *
 * @param laws - The surface's laws in their order (`discSurfaceLaws`).
 * @param polarOverEquatorial - The figure's c ÷ a, 1 for a sphere.
 * @param shares - Each law's share at the point.
 * @param alphaRad - The phase angle, rad.
 * @param albedos - Each law's A at the point where it is not the law's own, unscaled for the
 *   figure, `null` (or absent) keeping the law's: a class drawn from its maturity nodes there
 *   (`classMapAlbedoAt`, R10.T1.c's client half), scaled as the law's A is.
 */
export function discReflectance(
  laws: ReadonlyArray<PhotometricLaw>,
  polarOverEquatorial: number,
  shares: ReadonlyArray<number>,
  mu0: number,
  mu: number,
  alphaRad: number,
  albedos?: ReadonlyArray<Rgb | null>,
): Rgb {
  if (!(mu0 > 0 && mu > 0)) {
    return [0, 0, 0];
  }
  const scaled = laws.map((law, m) => {
    const own = scaledLawOf(law, polarOverEquatorial, m);
    const a = albedos?.[m] ?? null;
    return a === null ? own : withAlbedo(own, a);
  });
  return surfaceReflectance(scaled, shares, mu0, mu0, mu, alphaRad, 0);
}

/**
 * One of a disc's laws at a phase, per channel, split by the two terms of its disc factor: a law's
 * I/F at a point lit by one point source wholly above its horizon is
 * `lommelSeeliger` · 2μ₀ ÷ (μ₀ + μ) + `lambert` · μ₀.
 */
export interface DiscLawTerms {
  /** A′ f(α) L(α), A′ the law's A scaled for the figure. */
  readonly lommelSeeliger: Rgb;
  /** A′ f(α) (1 − L(α)). */
  readonly lambert: Rgb;
}

/**
 * Each of a disc's laws at phase α split by its two terms, by the disc's own arithmetic
 * ({@link discReflectance}'s: each A scaled for the figure, f and L(α) read from the law's row as
 * `surface_reflectance` reads them), so that Σ_m share_m [`lommelSeeliger`_m · 2μ₀ ÷ (μ₀ + μ) +
 * `lambert`_m · μ₀] is {@link discReflectance} at any point: the point regime's integral under a
 * class map (plan R10, R10.T10.f) sums each law's geometry over the surface and multiplies by these
 * once.
 *
 * @param laws - The surface's laws in their order (`discSurfaceLaws`).
 * @param polarOverEquatorial - The figure's c ÷ a, 1 for a sphere.
 * @param alphaRad - The phase angle, rad.
 */
export function discLawTerms(
  laws: ReadonlyArray<PhotometricLaw>,
  polarOverEquatorial: number,
  alphaRad: number,
): DiscLawTerms[] {
  return laws.map((law, m) => {
    const scaled = scaledLawOf(law, polarOverEquatorial, m);
    const share = limbShareFromTable(scaled.table, alphaRad);
    const f = phaseFactorFromTable(scaled.table, alphaRad);
    const term = (weight: number): Rgb => [
      scaled.a[0] * f[0] * weight,
      scaled.a[1] * f[1] * weight,
      scaled.a[2] * f[2] * weight,
    ];
    return { lommelSeeliger: term(share), lambert: term(1 - share) };
  });
}

/**
 * A lit point's frame for R08's lookups (plan R08, R08.T9.b; `litBody.wgsl`'s `local_frame`): its
 * geodetic latitude from its spheroid normal against the pole, and its north and east, in the
 * view's axes; at a pole any horizontal east.
 */
interface LocalFrame {
  readonly latitudeRad: number;
  readonly north: Vec3;
  readonly east: Vec3;
}

/** Below this cosine of its latitude a point is taken as at a pole (`litBody.wgsl`'s `AT_POLE`). */
const AT_POLE = 1e-6;

function localFrameOf(normal: Vec3, pole: Vec3): LocalFrame {
  const sinLatitude = Math.min(Math.max(dot(normal, pole), -1), 1);
  const towardsEast = cross(pole, normal);
  const cosLatitude = norm(towardsEast);
  const east =
    cosLatitude > AT_POLE
      ? scale(towardsEast, 1 / cosLatitude)
      : normalise(cross(Math.abs(normal.x) > 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0), normal));
  return { latitudeRad: Math.atan2(sinLatitude, cosLatitude), north: cross(normal, east), east };
}

/** A unit direction's azimuth from north towards east, rad; 0 at the zenith or the nadir. */
function localAzimuthOf(frame: LocalFrame, d: Vec3): number {
  const towardsNorth = dot(d, frame.north);
  const towardsEast = dot(d, frame.east);
  return towardsNorth === 0 && towardsEast === 0 ? 0 : Math.atan2(towardsEast, towardsNorth);
}

/**
 * A star's light at `q` towards it, `distanceOverA` off in units of a and of angular radius
 * `starAngularRadiusRad`, through the record's occluders per channel (`eclipseVisible`): each
 * occluder's hidden fraction taken off, held at 0.
 */
function eclipseVisibleAt(
  body: ViewBody,
  light: DiscLight,
  q: Vec3,
  towards: Vec3,
  distanceOverA: number,
  starAngularRadiusRad: number,
): Rgb {
  const visible: [number, number, number] = [1, 1, 1];
  for (const occluder of body.occluders) {
    const toOccluder = sub(occluder.centre, q);
    const occluderDistance = norm(toOccluder);
    if (occluderDistance >= distanceOverA) {
      continue;
    }
    if (occluderDistance <= occluder.radius) {
      return [0, 0, 0];
    }
    const occluderRadius = Math.asin(occluder.radius / occluderDistance);
    const along = scale(toOccluder, 1 / occluderDistance);
    const separation = Math.atan2(norm(cross(along, towards)), dot(along, towards));
    for (const c of CHANNELS) {
      visible[c] -=
        1 -
        annulusVisibleFraction(
          light.annuli[c],
          occluderRadius / starAngularRadiusRad,
          separation / starAngularRadiusRad,
        );
    }
  }
  return [Math.max(visible[0], 0), Math.max(visible[1], 0), Math.max(visible[2], 0)];
}

/**
 * The ring's shadow on the body at `q` towards a star (plan R11, R11.T9.a; `ringShadow.wgsl`'s
 * `ring_shadow_on_body`), 1 for a body that carries no ring, in the view's axes as the shader takes
 * it (`ring_shadow_axes`).
 */
function ringShadowAt(body: ViewBody, q: Vec3, towards: Vec3): number {
  return body.ring === null ? 1 : ringShadowOnBody(body.ring, q, towards);
}

/**
 * The sample's light beyond the boundary (plan R08, R08.T16.b; `discAir.wgsl`'s `disc_air`): its
 * ground's light `ground` dimmed by the march's mean transmittance (the table's alpha at light slot
 * 0), and each light's air: a star's under its eclipse, at its light slot; a planetshine source's at
 * slot 0 by the inverse square from the body's centre. A light under the table's floor lights none.
 */
function airAt(
  body: ViewBody,
  record: DiscRecord,
  air: DiscAir,
  q: Vec3,
  ray: Vec3,
  normal: Vec3,
  ground: Rgb,
): Rgb {
  const { table, lnBands, gravity } = air;
  const toCamera = scale(ray, -1);
  const sinLatitude = Math.min(Math.max(dot(normal, body.pole), -1), 1);
  const s = gravity === null ? 1 : gravityRatio(gravity, Math.asin(sinLatitude));
  const muView = dot(normal, toCamera);
  const through = discTableAt(table, lnBands, s, 0, muView, 1, 0)[3];
  const out: [number, number, number] = [
    ground[0] * through,
    ground[1] * through,
    ground[2] * through,
  ];
  for (const [j, { place, light }] of body.lights.entries()) {
    const toStar = sub(place, q);
    const distance = norm(toStar);
    const towards = scale(toStar, 1 / distance);
    const mu0 = dot(normal, towards);
    if (mu0 < table.sunFloor) {
      continue;
    }
    const starAngularRadiusRad = Math.asin(Math.min(1, light.radius / distance));
    const visible = eclipseVisibleAt(body, light, q, towards, distance, starAngularRadiusRad);
    const ring = ringShadowAt(body, q, towards);
    const lit = discTableAt(
      table,
      lnBands,
      s,
      j,
      muView,
      mu0,
      discAzimuthOf(normal, toCamera, towards),
    );
    for (const c of CHANNELS) {
      out[c] += light.illuminance[c] * record.exposureOverPi * lit[c] * visible[c] * ring;
    }
  }
  for (const { place, source } of body.secondaries) {
    const toSource = sub(place, q);
    const distance = norm(toSource);
    const towards = scale(toSource, 1 / distance);
    const mu0 = dot(normal, towards);
    if (mu0 < table.sunFloor) {
      continue;
    }
    const near = source.distance / distance;
    const lit = discTableAt(
      table,
      lnBands,
      s,
      0,
      muView,
      mu0,
      discAzimuthOf(normal, toCamera, towards),
    );
    for (const c of CHANNELS) {
      out[c] += source.illuminance[c] * near * near * record.exposureOverPi * lit[c];
    }
  }
  // A self-luminous medium's own light (R08.T18.b; `disc_air_thermal_at`): π L_th times the
  // exposure over π, no star's.
  if (table.thermalScale !== undefined) {
    const glow = discThermalAt(table, lnBands, s, muView);
    for (const c of CHANNELS) {
      out[c] += glow[c] * record.exposureOverPi;
    }
  }
  return out;
}

function shade(body: ViewBody, record: DiscRecord, q: Vec3, ray: Vec3): Shaded {
  const stretch2 = body.stretch * body.stretch;
  // The datum's normal ν, the spheroid's.
  const normal = normalise(stretchAlong(body.pole, stretch2, q));
  const muDatum = -dot(normal, ray);
  if (muDatum <= 0) {
    return { radiance: [0, 0, 0], lit: false };
  }
  const shading = shadingNormalAt(body, q, normal);
  const tilted = shading.normal;
  // The law's μ on n′, floored at half the datum's (R10.T10.g); the datum's own without a map.
  const mu = Math.max(-dot(tilted, ray), 0.5 * muDatum);
  // The sky on a surface tilted from the datum, (1 + n′ · ν) ÷ 2 of it (Bruneton 2017,
  // `GetSunAndSkyIrradiance`'s `(1 + dot(normal, point) / r) × 0.5`: an isotropic sky seen by a
  // tilted plane), as the terrain's.
  const skyTilt = shading.mapped ? 0.5 * (1 + dot(tilted, normal)) : 1;
  const shares = sharesAt(body, q, muDatum);
  // Each law's A at the point: a class's from its nodes under a map's maturity (R10.T1.c).
  const laws = lawsAt(body, q, shares);
  const radiance: [number, number, number] = [0, 0, 0];
  let lit = false;
  // The surface's mean A, which R08's sky light reflects on the Lambert share's flat term, and the
  // point's frame for R08's lookups, its geodetic height 0 on the figure (R08.T9.b).
  const meanA: [number, number, number] = [0, 0, 0];
  laws.forEach((law, m) => {
    const weight = shares[m] ?? 0;
    if (weight > 0) {
      for (const c of CHANNELS) {
        meanA[c] += weight * law.a[c];
      }
    }
  });
  const local = localFrameOf(normal, body.pole);
  const lighting = body.lighting;
  for (const [j, { place, light }] of body.lights.entries()) {
    const toStar = sub(place, q);
    const distance = norm(toStar);
    const towards = scale(toStar, 1 / distance);
    // The star's cosine against the datum, R08's lookups', and against n′, the law's.
    const mu0Datum = dot(normal, towards);
    const mu0 = shading.mapped ? dot(tilted, towards) : mu0Datum;
    // R08's sky light at the star's own μ₀ against the datum and light slot, by the tilt's factor,
    // before the horizon's `continue`.
    const sky = tiltedSky(lighting.skyIrradiance(0, mu0Datum, local.latitudeRad, j), skyTilt);
    // On n′ the datum's tangent plane is the local horizon (R10.T10.g): η = φ_ν − φ′ cuts the star's
    // disc at its true distance from the datum's plane, π ÷ 2 − φ_ν; the share cut off is exact and
    // the light through it weighed about n′, an error of at most (2 ÷ 3π) ρ sin φ (1 − cos β) of
    // face-on (decision-r10-t8b §1). n′'s own plane (η 0) where it hides more.
    const phiDatum = angleFrom(mu0Datum);
    const phi = shading.mapped ? angleFrom(mu0) : phiDatum;
    const horizon = sphereIrradianceFactor(
      distance / light.radius,
      phi,
      Math.max(phiDatum - phi, 0),
    );
    if (horizon <= 0 && !sky.some((value) => value > 0)) {
      continue;
    }
    const starRadius = Math.asin(Math.min(1, light.radius / distance));
    const visible = eclipseVisibleAt(body, light, q, towards, distance, starRadius);
    const ring = ringShadowAt(body, q, towards);
    // The sky light shares the point's eclipse and ring shadow: the air above the point lies in the
    // shadow with it.
    for (const c of CHANNELS) {
      radiance[c] +=
        light.illuminance[c] * record.exposureOverPi * meanA[c] * sky[c] * visible[c] * ring;
    }
    if (horizon <= 0) {
      continue;
    }
    const alpha = Math.acos(Math.min(1, Math.max(-1, -dot(towards, ray))));
    const reflectance = surfaceReflectance(laws, shares, horizon, mu0, mu, alpha, starRadius);
    // R08's transmittance to the star's centre, its light slot's.
    const transmitted = lighting.sunTransmittance(
      0,
      mu0Datum,
      local.latitudeRad,
      localAzimuthOf(local, towards),
      j,
    );
    for (const c of CHANNELS) {
      const v = visible[c];
      radiance[c] +=
        light.illuminance[c] * record.exposureOverPi * reflectance[c] * v * transmitted[c] * ring;
      lit ||= horizon > LIT_IRRADIANCE && v > LIT_IRRADIANCE;
    }
  }
  // Planetshine (Design note 7): it lights the night side, which stays unlit for the meter. Through
  // the air (R08.T9.b): its sky term at its illuminance at the point and its own μ₀, before the
  // horizon's `continue`, and its direct term by the three-node rule, both at light slot 0.
  // On n′ as the terrain takes it (R10.T10.g): its direct term and the law's μ₀, its source's disc
  // cut by the datum's tangent plane as a star's is; the sky's and the air's on ν.
  for (const { place, source } of body.secondaries) {
    const toSource = sub(place, q);
    const distance = norm(toSource);
    const towards = scale(toSource, 1 / distance);
    const mu0Datum = dot(normal, towards);
    const mu0 = shading.mapped ? dot(tilted, towards) : mu0Datum;
    const near = source.distance / distance;
    const sky = tiltedSky(lighting.skyIrradiance(0, mu0Datum, local.latitudeRad, 0), skyTilt);
    for (const c of CHANNELS) {
      radiance[c] +=
        source.illuminance[c] * near * near * record.exposureOverPi * meanA[c] * sky[c];
    }
    // The cut η = φ_ν − φ′ at the datum's plane, 0 off the map, as the shader's.
    const cut = shading.mapped ? Math.max(angleFrom(mu0Datum) - angleFrom(mu0), 0) : 0;
    const irradiance = planetshineIrradiance(toSource, source.radius, source.distance, tilted, cut);
    if (irradiance <= 0) {
      continue;
    }
    const alpha = Math.acos(Math.min(1, Math.max(-1, -dot(towards, ray))));
    const sourceRadius = Math.asin(Math.min(1, source.radius / distance));
    const reflectance = surfaceReflectance(laws, shares, irradiance, mu0, mu, alpha, sourceRadius);
    const transmitted = lighting.sourceTransmittance(
      0,
      mu0Datum,
      local.latitudeRad,
      localAzimuthOf(local, towards),
      sourceRadius,
      0,
    );
    for (const c of CHANNELS) {
      radiance[c] +=
        source.illuminance[c] * record.exposureOverPi * reflectance[c] * transmitted[c];
    }
  }
  // The ground's thermal emission, its last step (R08.T18.a; `disc_emission`): no star's, so cut
  // by no horizon, eclipse or ring, and the meter's class stays the starlight's.
  if (record.emission !== undefined && body.emissionStar !== null) {
    const emitted = discEmissionAt(
      record.emission,
      record.exposureOverPi * Math.PI,
      normal,
      body.emissionStar,
      body.pole,
      shares,
      laws.map((law) => law.a),
    );
    for (const c of CHANNELS) {
      radiance[c] += emitted[c];
    }
  }
  // Beyond the boundary the air's, its last step (R08.T16.b; `disc_air`).
  if (record.air !== undefined) {
    return { radiance: airAt(body, record, record.air, q, ray, normal, radiance), lit };
  }
  return { radiance, lit };
}

/**
 * The light the twin shades one point of a record with, and whether a star lights it directly:
 * `bodyDisc.wgsl`'s `shade` in `f64` at the point `q`, from the body's centre ÷ a in the view's
 * axes, seen along the unit view-space `ray` (R08.T9.b's tests of the lighting through the air).
 *
 * @param lighting - The body's atmosphere's lookups ({@link AIRLESS_LIGHTING} for a body without
 *   one, R07's).
 * @param classMap - The texels of the record's class map; `null` for a uniform surface. Its normal
 *   map's texels, where it carries one (R10.T10.g), are read from the record's surface.
 * @throws Error as {@link rasteriseDisc}.
 */
export function shadeDiscPoint(
  record: DiscRecord,
  camera: ProjectionCamera,
  q: Vec3,
  ray: Vec3,
  lighting: SurfaceLightingReader = AIRLESS_LIGHTING,
  classMap: ClassMapTexels | null = null,
): { readonly radiance: Rgb; readonly lit: boolean } {
  return shade(viewBodyOf(record, camera, classMap, lighting), record, q, ray);
}

/**
 * The light the twin shades a record's figure with along a view ray, in `f64`, or `null` where the
 * ray misses the spheroid: {@link shadeDiscPoint} at the ray's hit, the record seen from `camera`
 * once for every ray, for the point regime's sum over a disc's samples (plan R07, R07.T8.a;
 * `airPoint.ts`).
 *
 * @param classMap - As {@link shadeDiscPoint}'s.
 * @param lighting - As {@link shadeDiscPoint}'s.
 * @throws Error as {@link rasteriseDisc}.
 */
export function discRadianceAlong(
  record: DiscRecord,
  camera: ProjectionCamera,
  classMap: ClassMapTexels | null = null,
  lighting: SurfaceLightingReader = AIRLESS_LIGHTING,
): (ray: Vec3) => Rgb | null {
  const body = viewBodyOf(record, camera, classMap, lighting);
  return (ray) => {
    const q = hitSpheroid(body, ray);
    return q === null ? null : shade(body, record, q, ray).radiance;
  };
}

/** One pixel of a rasterised disc: its stored colour and alpha as the two draws leave them. */
export interface DiscPixel {
  readonly xPx: number;
  readonly yPx: number;
  /** Pre-exposed luminance per channel, premultiplied by the coverage on the limb. */
  readonly rgb: Rgb;
  /** The covered share of the pixel. */
  readonly coverage: number;
  /** Which of the two draws wrote it: the opaque interior, or the premultiplied limb. */
  readonly draw: "interior" | "limb";
  /** The meter class the interior writes; `null` on the limb, which keeps the one beneath. */
  readonly meterClass: MeterClass | null;
}

/** A sample's offset from its pixel's centre, px: k-th of an n × n grid, row by row. */
export function sampleOffset(k: number, n: number): readonly [number, number] {
  return [(Math.floor(k / n) + 0.5) / n - 0.5, ((k % n) + 0.5) / n - 0.5];
}

/**
 * The signed angle of a ray from the limb in the scaled space, rad: positive outside the body.
 *
 * @remarks
 * In the space where the spheroid is a sphere of radius a ÷ D about M u, the silhouette is the cone
 * of half-angle asin((a ÷ D) ÷ |M u|) about M u; the ray's angle from M u less that half-angle.
 */
function limbAngle(body: ViewBody, ray: Vec3): number {
  const scaled = stretchAlong(body.pole, body.stretch, ray);
  const along = dot(scaled, body.scaledCentre);
  const across = norm(cross(scaled, body.scaledCentre));
  return Math.atan2(across, along) - Math.asin(body.radius / norm(body.scaledCentre));
}

/** A limb pixel's corners within this many pixels inside the limb still count as on it. */
export const LIMB_OVERLAP_PX = 1e-3;

/** The step of the limb angle's gradient at a sample, px. */
const GRADIENT_STEP_PX = 1 / 64;

/** A pixel whose centre is further than this outside the limb, px, holds none of the body. */
const OUTSIDE_PX = 0.75;

/** A cell whose inner side is deeper than this many cell widths inside the limb is shaded once. */
const NEAR_LIMB_CELLS = 2;

/** Three-point Gauss–Legendre nodes on [0, 1] and their weights, exact to degree 5. */
const GAUSS_NODES = [0.5 - 0.5 * Math.sqrt(0.6), 0.5, 0.5 + 0.5 * Math.sqrt(0.6)] as const;
const GAUSS_WEIGHTS = [5 / 18, 8 / 18, 5 / 18] as const;

/**
 * A square cell's profile across a line of normal (n_x, n_y): the length of its chord at offset t
 * from its centre along the normal, in pieces linear in t, for a cell of side h. It is the
 * convolution of boxes of widths h|n_x| and h|n_y|: rising, flat, falling; its integral is h².
 */
export function cellProfile(
  normalX: number,
  normalY: number,
  h: number,
): ReadonlyArray<readonly [number, number, number, number]> {
  const a = h * Math.max(Math.abs(normalX), Math.abs(normalY));
  const b = h * Math.min(Math.abs(normalX), Math.abs(normalY));
  const top = (h * h) / a;
  const outer = (a + b) / 2;
  const inner = (a - b) / 2;
  // [t₀, t₁, p(t₀), p(t₁)] for each piece of non-zero width.
  const pieces: Array<readonly [number, number, number, number]> = [
    [-outer, -inner, 0, top],
    [-inner, inner, top, top],
    [inner, outer, top, 0],
  ];
  return pieces.filter(([t0, t1]) => t1 > t0);
}

/** A value held to what the rgba16float target can store. */
function clampHdr(v: number): number {
  return Math.min(v, HALF_FLOAT_MAX);
}

/** One cell's light, its covered share and whether its shaded points were lit. */
export interface DiscCellSum {
  readonly radiance: Rgb;
  readonly coverage: number;
  readonly lit: number;
  readonly shaded: number;
}

/**
 * A view body's pixel sums as `pixel_sum` forms them, in `f64`: each of a pixel's n × n cells by
 * `cell_sum` (`rasteriseDisc`'s remarks), its light and covered share as means over the cells, and
 * its lit and shaded points counted.
 */
function pixelSummer(
  body: ViewBody,
  record: DiscRecord,
  rayAt: (xPx: number, yPx: number) => Vec3,
): (x: number, y: number, n: number) => DiscCellSum {
  const angleAt = (x: number, y: number): number => limbAngle(body, rayAt(x, y));
  const shadeAt = (x: number, y: number): Shaded | null => {
    const ray = rayAt(x, y);
    const q = hitSpheroid(body, ray);
    return q === null ? null : shade(body, record, q, ray);
  };
  const cell = (px: number, py: number, n: number): DiscCellSum => {
    const angle = angleAt(px, py);
    const sx = (angleAt(px + GRADIENT_STEP_PX, py) - angle) / GRADIENT_STEP_PX;
    const sy = (angleAt(px, py + GRADIENT_STEP_PX) - angle) / GRADIENT_STEP_PX;
    const slope = Math.hypot(sx, sy);
    const normalX = slope > 0 ? sx / slope : 0;
    const normalY = slope > 0 ? sy / slope : 0;
    const h = 1 / n;
    // The cell's half-extent along the normal.
    const half = (h * (Math.abs(normalX) + Math.abs(normalY))) / 2;
    const depth = slope > 0 ? -angle / slope : Number.POSITIVE_INFINITY;
    const radiance: [number, number, number] = [0, 0, 0];
    let lit = 0;
    let shaded = 0;
    const add = (sample: Shaded | null, weight: number): void => {
      if (sample === null) {
        return;
      }
      for (const c of CHANNELS) {
        radiance[c] += weight * sample.radiance[c];
      }
      lit += sample.lit ? 1 : 0;
      shaded += 1;
    };
    if (depth - half > NEAR_LIMB_CELLS * h) {
      add(shadeAt(px, py), 1);
      return { radiance, coverage: 1, lit, shaded };
    }
    // Over each piece of the cell's profile inside the limb (t ≤ depth, t outward from the centre),
    // ∫ g(δ) p(depth − δ) dδ ÷ h² with δ = u², by three Gauss points in u.
    let covered = 0;
    for (const [t0, t1, p0, p1] of cellProfile(normalX, normalY, h)) {
      if (t0 >= depth) {
        continue;
      }
      const end = Math.min(t1, depth);
      const profile = (t: number): number => p0 + ((p1 - p0) * (t - t0)) / (t1 - t0);
      covered += ((end - t0) * (profile(t0) + profile(end))) / 2;
      const ua = Math.sqrt(depth - end);
      const ub = Math.sqrt(depth - t0);
      GAUSS_NODES.forEach((node, i) => {
        const u = ua + node * (ub - ua);
        const t = depth - u * u;
        const weight = ((GAUSS_WEIGHTS[i] ?? 0) * (ub - ua) * 2 * u * profile(t)) / (h * h);
        add(shadeAt(px + t * normalX, py + t * normalY), weight);
      });
    }
    return { radiance, coverage: Math.min(1, covered / (h * h)), lit, shaded };
  };
  const pixelSum = (x: number, y: number, n: number): DiscCellSum => {
    const radiance: [number, number, number] = [0, 0, 0];
    let coverage = 0;
    let lit = 0;
    let shaded = 0;
    for (let k = 0; k < n * n; k += 1) {
      const [dx, dy] = sampleOffset(k, n);
      const one = cell(x + 0.5 + dx, y + 0.5 + dy, n);
      for (const c of CHANNELS) {
        radiance[c] += one.radiance[c];
      }
      coverage += one.coverage;
      lit += one.lit;
      shaded += one.shaded;
    }
    const cells = n * n;
    return {
      radiance: [radiance[0] / cells, radiance[1] / cells, radiance[2] / cells],
      coverage: coverage / cells,
      lit,
      shaded,
    };
  };
  return pixelSum;
}

/**
 * The `disc cells` pass's sums of the given pixels at n × n cells each, in `f64` (R07.T8.d; the
 * twin of `bodyDiscCells.wgsl`'s two `vec4f` a pixel): each one's light and covered share as means
 * over its cells, and its lit and shaded points, by {@link rasteriseDisc}'s own arithmetic.
 *
 * @param pixels - Each pixel's top-left corner, px, and its cells per axis.
 * @param classMap - As {@link rasteriseDisc}'s.
 * @param lighting - As {@link rasteriseDisc}'s.
 */
export function discCellSums(
  record: DiscRecord,
  camera: ProjectionCamera,
  viewport: Viewport,
  pixels: ReadonlyArray<readonly [number, number, number]>,
  classMap: ClassMapTexels | null = null,
  lighting: SurfaceLightingReader = AIRLESS_LIGHTING,
): ReadonlyArray<DiscCellSum> {
  const body = viewBodyOf(record, camera, classMap, lighting, viewport);
  const pixelSum = pixelSummer(body, record, viewRays(camera, viewport));
  return pixels.map(([x, y, n]) => pixelSum(x, y, n));
}

/**
 * The disc's pixels as the shader's two draws leave them, in `f64`: the CPU rasteriser the flux and
 * geometry tests read.
 *
 * @remarks
 * A pixel is the interior draw's where its four corner rays all meet the body, which then covers it
 * wholly, the silhouette being convex; the limb draw's where any corner lies outside or within
 * {@link LIMB_OVERLAP_PX} inside the limb, so that a pixel at the threshold is drawn by both and
 * never by neither. Each of a pixel's n × n samples stands for its cell of side h = 1 ÷ n. Near the
 * limb a cell's profile across the limb's local normal n̂ (the gradient of the limb angle at the
 * sample) is a trapezoid, the convolution of boxes of widths h|n̂_x| and h|n̂_y|; its covered share
 * is the profile's integral inside the limb over h², and its light the profile-weighted integral
 * over its depth δ inside the limb by three Gauss points in u = √δ per linear piece, exact where
 * the light goes as A + B√δ + Cδ: μ, and μ₀ on a crescent, go as √δ at the limb, which a point
 * sample of a thin crescent cannot follow. Deeper cells are shaded at their centre. The interior's
 * class is pure: `litBody` where every shaded point is lit directly (above
 * {@link LIT_IRRADIANCE}), `unlitBody` where none is, `other` where they are mixed (at the
 * terminator) or no star lights the body.
 *
 * @param classMap - The texels of the record's class map, which its surface holds only as a
 *   texture; `null` for a uniform surface. Its normal map's texels, where it carries one
 *   (R10.T10.g), are read from the record's surface, which holds them beside the texture.
 * @param lighting - The body's atmosphere's lookups (plan R08, R08.T9.b), which its record's
 *   tables hold only as textures: `tablesCpu.ts`'s `surfaceLightingTwin`, or
 *   {@link AIRLESS_LIGHTING} for a body without one.
 * @throws Error for a class-map record without its texels, or with another map's class count.
 */
export function rasteriseDisc(
  record: DiscRecord,
  camera: ProjectionCamera,
  viewport: Viewport,
  classMap: ClassMapTexels | null = null,
  lighting: SurfaceLightingReader = AIRLESS_LIGHTING,
): DiscPixel[] {
  const body = viewBodyOf(record, camera, classMap, lighting, viewport);
  const pixels: DiscPixel[] = [];
  const { rect } = record;
  const rayAt = viewRays(camera, viewport);
  const angleAt = (x: number, y: number): number => limbAngle(body, rayAt(x, y));
  const pixelSum = pixelSummer(body, record, rayAt);
  // Each pixel corner's limb angle, taken once: four pixels share a corner.
  const left = Math.floor(rect.leftPx);
  const top = Math.floor(rect.topPx);
  const cornersAcross = Math.ceil(rect.rightPx) - left + 1;
  const cornersDown = Math.ceil(rect.bottomPx) - top + 1;
  const cornerAngles = new Float64Array(Math.max(cornersAcross * cornersDown, 0));
  const cornerKnown = new Uint8Array(cornerAngles.length);
  const cornerAt = (x: number, y: number): number => {
    const index = (y - top) * cornersAcross + (x - left);
    if (cornerKnown[index] === 1) {
      return cornerAngles[index] ?? Number.NaN;
    }
    const angle = angleAt(x, y);
    cornerAngles[index] = angle;
    cornerKnown[index] = 1;
    return angle;
  };
  for (let y = top; y < Math.ceil(rect.bottomPx); y += 1) {
    for (let x = left; x < Math.ceil(rect.rightPx); x += 1) {
      if (dot(body.centre, rayAt(x + 0.5, y + 0.5)) <= 0) {
        continue;
      }
      const corners = [
        cornerAt(x, y),
        cornerAt(x + 1, y),
        cornerAt(x, y + 1),
        cornerAt(x + 1, y + 1),
      ];
      const [c00 = 0, c10 = 0, c01 = 0, c11 = 0] = corners;
      // The angle's gradient across the pixel, rad per px, from its corners.
      const gradient = Math.hypot((c10 + c11 - c00 - c01) / 2, (c01 + c11 - c00 - c10) / 2);
      const centre = (c00 + c10 + c01 + c11) / 4;
      if (!(gradient > 0) || centre / gradient > OUTSIDE_PX) {
        continue;
      }
      const interior = corners.every((angle) => angle < 0);
      const limb = !corners.every((angle) => angle / gradient < -LIMB_OVERLAP_PX);
      if (interior) {
        const sum = pixelSum(x, y, record.interiorSamples);
        // A wholly covered pixel's light is its mean over its cells.
        const mean = sum.coverage > 0 ? 1 / sum.coverage : 0;
        const meterClass =
          record.lights.length === 0 || sum.shaded === 0 || (sum.lit > 0 && sum.lit < sum.shaded)
            ? METER_CLASS.other
            : sum.lit === sum.shaded
              ? METER_CLASS.litBody
              : METER_CLASS.unlitBody;
        pixels.push({
          xPx: x,
          yPx: y,
          rgb: [
            clampHdr(sum.radiance[0] * mean),
            clampHdr(sum.radiance[1] * mean),
            clampHdr(sum.radiance[2] * mean),
          ],
          coverage: 1,
          draw: "interior",
          meterClass,
        });
      }
      if (!limb) {
        continue;
      }
      const sum = pixelSum(x, y, record.limbSamples);
      if (sum.coverage <= 0) {
        continue;
      }
      pixels.push({
        xPx: x,
        yPx: y,
        rgb: [clampHdr(sum.radiance[0]), clampHdr(sum.radiance[1]), clampHdr(sum.radiance[2])],
        coverage: Math.min(1, sum.coverage),
        draw: "limb",
        meterClass: null,
      });
    }
  }
  return pixels;
}

/** One pixel as both draws leave it over a black background. */
export interface CompositePixel {
  readonly xPx: number;
  readonly yPx: number;
  readonly rgb: Rgb;
  readonly coverage: number;
  /** The alpha left: the interior's class, or `null` where only the limb drew (the class beneath). */
  readonly meterClass: MeterClass | null;
}

/**
 * The rasterised draws composited in their order over black: the interior's opaque write, then
 * the limb's premultiplied colour over it.
 */
export function compositeDiscPixels(pixels: ReadonlyArray<DiscPixel>): CompositePixel[] {
  const byPixel = new Map<string, CompositePixel>();
  for (const pixel of pixels) {
    const key = `${String(pixel.xPx)},${String(pixel.yPx)}`;
    const beneath = byPixel.get(key);
    if (pixel.draw === "interior" || beneath === undefined) {
      byPixel.set(key, { ...pixel });
      continue;
    }
    const keep = 1 - pixel.coverage;
    byPixel.set(key, {
      xPx: pixel.xPx,
      yPx: pixel.yPx,
      rgb: [
        pixel.rgb[0] + keep * beneath.rgb[0],
        pixel.rgb[1] + keep * beneath.rgb[1],
        pixel.rgb[2] + keep * beneath.rgb[2],
      ],
      coverage: Math.min(1, pixel.coverage + keep * beneath.coverage),
      meterClass: beneath.meterClass,
    });
  }
  return [...byPixel.values()];
}

/** One pixel's mean light over its point samples, and the share of them that meet the body. */
export interface SampledPixel {
  readonly xPx: number;
  readonly yPx: number;
  readonly rgb: Rgb;
  readonly coverage: number;
}

/**
 * The record's pixels point-sampled m × m times each with the disc's own light, in `f64`: the
 * brute force that the twin's cells are held to (R07.T8.c, decision-r07-small-disc-cost, G5′).
 *
 * @remarks
 * Each sample is the ray through its point of the pixel, on the cells' grid of centres
 * ({@link sampleOffset}), shaded where it meets the spheroid and black where it misses: no cell
 * profile and no Gauss points. Every pixel of the record's rectangle that a sample meets is
 * returned, in row order. The cost grows as m², so a test keeps the disc to a few pixels.
 *
 * @param samplesPerAxis - m, a positive integer.
 * @param classMap - The texels of the record's class map; `null` for a uniform surface. Its normal
 *   map's, as {@link rasteriseDisc} reads them, from the record's surface.
 * @param lighting - The body's atmosphere's lookups, as {@link rasteriseDisc}'s.
 * @throws Error if `samplesPerAxis` is not a positive integer; for a class-map record without its
 *   texels, or with another map's class count.
 */
export function pointSampleDisc(
  record: DiscRecord,
  camera: ProjectionCamera,
  viewport: Viewport,
  samplesPerAxis: number,
  classMap: ClassMapTexels | null = null,
  lighting: SurfaceLightingReader = AIRLESS_LIGHTING,
): SampledPixel[] {
  if (!Number.isInteger(samplesPerAxis) || samplesPerAxis < 1) {
    throw new Error(
      `a pixel takes a positive whole number of samples per axis, got ${samplesPerAxis}`,
    );
  }
  const body = viewBodyOf(record, camera, classMap, lighting, viewport);
  const m = samplesPerAxis;
  const share = 1 / (m * m);
  const pixels: SampledPixel[] = [];
  const { rect } = record;
  const rayAt = viewRays(camera, viewport);
  for (let y = Math.floor(rect.topPx); y < Math.ceil(rect.bottomPx); y += 1) {
    for (let x = Math.floor(rect.leftPx); x < Math.ceil(rect.rightPx); x += 1) {
      const sum: [number, number, number] = [0, 0, 0];
      let hits = 0;
      for (let i = 0; i < m; i += 1) {
        for (let j = 0; j < m; j += 1) {
          const ray = rayAt(x + (i + 0.5) / m, y + (j + 0.5) / m);
          const q = hitSpheroid(body, ray);
          if (q === null) {
            continue;
          }
          hits += 1;
          const { radiance } = shade(body, record, q, ray);
          for (const c of CHANNELS) {
            sum[c] += radiance[c];
          }
        }
      }
      if (hits > 0) {
        pixels.push({
          xPx: x,
          yPx: y,
          rgb: [sum[0] * share, sum[1] * share, sum[2] * share],
          coverage: hits * share,
        });
      }
    }
  }
  return pixels;
}
