/**
 * The messages between the render thread's height-worker pool and its workers (plan R05, T10,
 * Design note 11; plan R10, T7, Design note 16).
 *
 * @remarks
 * The workers are our own same-origin module scripts, so a message's data is a structured clone of
 * one of these types, trusted rather than checked. A bake's typed arrays are transferred, not
 * copied. A body's coarse field travels as R09's payload blocks, each at most 1 MiB: its first
 * block in a `field-init`, every later one, a later payload's block 0 included, in a
 * `field-chunk`, each block cloned to every worker, and `field-release` drops the body. Messages
 * to one worker arrive in the order sent, so a bake posted after a block is made with it.
 *
 * A bake names its height source (R10.T6.b): the test planet with its ridges, which reads no field,
 * or a body, whose patches the worker bakes over the field it holds of it with the body's detail
 * seed. A worker answers each block of a payload with what it changed of the survey and the body's
 * level table after it, and a body's bake with R10's layers. A `class-map` query asks one worker for
 * a body's coarse class map over the field it holds (R10.T10.d), the disc's surface, with the field's
 * normal map over the same survey (R10.T10.g), and a
 * `ground-readout` query a view's whole terrain readout where its line of sight meets the ground
 * (R10.T12), whose answer's types live here with the readings', the worker's wrappers of the
 * module answering in them (`heightBake.ts`).
 *
 * A body's bake at double normals may be a draft (plan R10, R10.T6.a's progressive bake): its
 * normals between the vertices the vertices' mean, which a later `refine-normals` request makes,
 * bit for bit the whole bake's; the render thread puts them in the draft's place.
 */

import type { BodyIdHex, DetailSeedHex } from "@hyperion/protocol";

import type { OceanMask } from "../../ocean/oceanCells";
import type { TerrainNormals, TerrainVertexPath } from "../../quality/terrainKinds";
import type { RockLayer } from "../../surface/scatter/rockLayer";
import type { Face, PatchKey } from "../patchKey";
import type { BodyFixedVec3 } from "../planet";

/** A baked patch as the worker hands it to the render thread (Design note 5). */
export interface BakedPatch {
  readonly key: PatchKey;
  /** The generation of the request it answers. */
  readonly generation: number;
  /** The patch origin, body-fixed metres. */
  readonly originM: BodyFixedVec3;
  /** Own-level height and morph target per vertex, interleaved, metres above the datum. */
  readonly heights: Float32Array;
  /** On `baked-offsets` only: q₀ and q₁ per vertex from the origin, metres; else `null`. */
  readonly offsets: Float32Array | null;
  /**
   * Octahedral normals in the body-fixed frame, packed by the worker into half floats; empty where
   * the bake skipped them ({@link NormalsLayerSetting}, the wireframe's).
   */
  readonly normals: Float16Array;
  /** The baked heights' range above the datum, metres. */
  readonly heightRangeM: readonly [number, number];
  /** The bounding radius about the origin, metres. */
  readonly boundingRadiusM: number;
  /**
   * The origin's own height above the datum, metres: h₀ of the `face-differences` path
   * (`PatchTerms`' h₀ in `hyperion_surface::patch::vertex`).
   */
  readonly originHeightM: number;
  /** How far the skirts hang below the edge vertices along the datum's normal, metres. */
  readonly skirtDepthM: number;
  /** R10's layers, for a body's patch; `null` for the test planet's, which has none. */
  readonly layers: TerrainLayers | null;
  /**
   * Each cluster's e_s at strides 1, 2, 4 and 8, metres, rounded up, four a cluster in
   * `clusters/terrain.ts`' order (plan R14, R14.T3.b; `clusters/errors.ts`): what a slot's cluster
   * records hold as measured. Presentation only, never on the wire or in a golden; absent from a
   * bake no worker measured, whose records stay unmeasured.
   */
  readonly clusterErrors?: Float16Array;
  /**
   * Present where the bake drafted its normals ({@link NORMALS_BETWEEN} of them, plan R10,
   * R10.T6.a's progressive bake): each vertex's exact, and each between the vertices the mean of
   * theirs about it, the mesh's shading (R05 Design note 25's fallback), until the patch's
   * {@link RefinedNormals} replace them. Its layers' `complete` is then the draft's alone.
   */
  readonly drafted?: true;
}

/**
 * The samples of the double normals' 129 × 129 grid between the vertices, three in four: those a
 * draft's {@link RefinedNormals} make (`hyperion_surface::patch::normals::NORMALS_BETWEEN`).
 */
export const NORMALS_BETWEEN = 129 * 129 - 65 * 65;

/**
 * The normals a drafted bake left between its vertices, made after it (`refineNormals`), bit for bit
 * the whole bake's there.
 */
export interface RefinedNormals {
  readonly key: PatchKey;
  /** The generation of the request it answers. */
  readonly generation: number;
  /**
   * The octahedral pairs of the samples between the vertices, row by row over the 129 × 129 grid,
   * each skipping the vertices: {@link NORMALS_BETWEEN} pairs, as the module gives them, unpacked.
   */
  readonly normals: Float32Array;
  /**
   * Whether every height they read was the field's own: the drafted bake with them is complete
   * where both are.
   */
  readonly complete: boolean;
}

/** The palette byte of no entry, and of an empty slot's class and entry (`src/wasm.rs`). */
export const PALETTE_NONE = 255;

/**
 * R10's layers of a body's baked patch (R10.T6.a's `TerrainLayers`, as the worker hands them over;
 * `src/wasm.rs`'s `BakedTerrain`).
 */
export interface TerrainLayers {
  /**
   * The patch's palette, 8 slots of 2 bytes: each its material class's code then its palette
   * entry, {@link PALETTE_NONE} for no entry, and both {@link PALETTE_NONE} for an empty slot.
   */
  readonly palette: Uint8Array;
  /**
   * Each vertex's 8 weight bytes over the palette's slots, vertex (x, y) at `8 (65 y + x)`, summing
   * to 255 where it has weights; empty when the weights were skipped (the wireframe's).
   */
  readonly weights: Uint8Array;
  /** Each vertex's survey mask, 65 × 65: 255 surveyed, 0 not (Design note 12). */
  readonly surveyMask: Uint8Array;
  /**
   * The level, 5 to 8, of the coarse field the bake was made over, whose cells {@link surveyMask}
   * and {@link unsurveyedCells} are of: the terrain's discard finds each fragment's coarse cell by
   * it (R10.T10.c, `gpu/resources.ts`' `surveyCellCode`).
   */
  readonly fieldLevel: number;
  /**
   * The world's edge seed (lane fix-jagged-biome-edges; `bodies/classEdge.ts`' `edgeSeedOf` of the
   * body's detail seed), by which the terrain keys its palette's slots' edges as R07's class map
   * keys its classes'; absent, no slot is keyed and the edges are drawn as the weights leave them.
   */
  readonly edgeSeed?: number;
  /** The patch's hard bound, metres. */
  readonly boundM: number;
  /** The patch's σ, the largest omitted RMS over its surveyed cells, metres. */
  readonly sigmaM: number;
  /**
   * Whether every vertex was answered by the field: `false` where some vertex outside the survey
   * took the reference surface or has no weights, which a later block may change.
   */
  readonly complete: boolean;
  /**
   * The index of each cell of the field's level holding a vertex outside the survey, rising, each
   * once: a block that surveys one of them changes the mask (R10's rebake rule, `rebake.ts`).
   */
  readonly unsurveyedCells: Uint32Array;
  /**
   * The horizon map's near field (R10.T8.a's layout, `src/wasm.rs`'s `horizonNear`): four words a
   * vertex, vertex (x, y) at `4 (65 y + x)`, azimuth 2w in word w's low half and 2w + 1 in its
   * high half as `pack2x16snorm` packs e ÷ 90°; empty where the map was skipped.
   */
  readonly horizonNear: Uint32Array;
  /** The horizon map's far field, four words a point, point (a, b) at `4 (9 b + a)`; or empty. */
  readonly horizonFar: Uint32Array;
  /**
   * Whether the map's far field read only ground the field holds; `false` where it read the
   * reference surface for want of a cell (`HorizonMap::is_complete`).
   */
  readonly horizonComplete: boolean;
  /**
   * The index of each cell the map's far field was refused for, rising, each once: a block that
   * brings one, surveyed or margin, may change the map (R10's rebake rule, `rebake.ts`).
   */
  readonly horizonRefusedCells: Uint32Array;
  /**
   * The photometry the lit terrain draws each palette slot with (R10.T10.b; `src/wasm.rs`'s
   * `photometry`), 8 × {@link PHOTOMETRY_STRIDE}, slot k at `5 k`: its normal albedo in the
   * Johnson B, V and R bands under the field's albedo scale, its law's code (`PhaseLaw`, 1 to 3)
   * and the law's L(0); all 0, law code 0, for an empty slot or one whose palette names no
   * substance.
   */
  readonly photometry: Float32Array;
  /**
   * Each palette slot's rock abundance k at the patch's centre (plan R11, R11.T6.a; `src/wasm.rs`'s
   * `rockAbundances`, `WorkerFields::rock_abundance`), 8 values in [0, 0.40], 0 for an empty slot
   * or one that bears no rocks: the law the decorative scatter's pebbles take, the authoritative
   * rocks' own (`gpu/resources.ts` writes it into each slot's law). Absent where a bake carries
   * none, as a fixture's: its ground draws no pebbles.
   */
  readonly rockAbundances?: Float32Array;
  /**
   * The twelve monthly 10 m winds of the field's cell at the patch's centre (plan R11, R11.T2.b;
   * `src/wasm.rs`' `patchWinds`, `WorkerFields::patch_winds`), {@link OCEAN_MAP_WIND_BYTES} bytes
   * in {@link OceanMapAnswer.winds}' codes, month k's azimuth code at `2 k` and its speed code at
   * `2 k + 1`, which R11's ripples are oriented by. Absent where the bake carries none (a
   * fixture's) or the field holds no climate record there.
   */
  readonly winds?: Uint8Array;
  /**
   * The ground's maturity at the patch's band level and its parent's, with the albedo nodes it is
   * drawn through (R10.T1.c's client half); absent where the bake has no maturity layer: a body
   * whose header carries no maturity, or a bake without weights.
   */
  readonly maturity?: TerrainMaturity;
  /**
   * The patch's authoritative rocks (plan R11, T4.a; `surface/scatter/rockLayer.ts`): every rock
   * whose axis it holds that the field can make, a rock it cannot make left out and the bake then
   * not {@link TerrainLayers.complete}; present on a finest-level patch alone.
   */
  readonly rocks?: RockLayer;
}

/**
 * A baked patch's maturity layer and its palette's albedo nodes (R10.T1.c's client half;
 * `src/wasm.rs`'s `BakedTerrain.maturity` and `SurfaceFields.maturityNodes`).
 */
export interface TerrainMaturity {
  /**
   * Each vertex's two maturity codes, vertex (x, y) at `2 (65 y + x)`: the code at the patch's band
   * level n, then at its parent's, n − 1 (n itself at a root), each the unorm16 code of the deficit
   * ratio √(1 − m ÷ m_body) (`bake::encode_maturity`; 0 the body's background, 65,535 fresh
   * ground); 2 × 65 × 65.
   */
  readonly codes: Uint16Array;
  /**
   * The albedo nodes of each slot of the patch's palette at its band level and its parent's
   * (`SurfaceFields.maturityNodes`): 8 slots × 2 levels × K nodes × 3, slot k at `6 K k`, level n's
   * K nodes then n − 1's, each node's normal albedo in the Johnson B, V and R bands under the
   * field's albedo scale; all 0 for an empty slot or one whose palette names no substance.
   */
  readonly nodes: Float32Array;
}

/** The values a palette slot's photometry takes in {@link TerrainLayers.photometry}. */
export const PHOTOMETRY_STRIDE = 5;

/**
 * Whether the provisional test planet's octaves 8 to 12 are ridged (R05 Design note 12): the spike
 * runs with and without them, since sharp crests are the worst case for pops. R09's surface
 * generator replaces the test planet, and this with it.
 */
export type TestPlanetRidges = "off" | "on";

/**
 * Whether a body's bake makes R10's class weights: the lit style's do, the wireframe's do not. The
 * lit style's bakes make the horizon map with them (R10.T8.b), and the wireframe's skip both.
 */
export type WeightsLayerSetting = "baked" | "skipped";

/**
 * Whether a body's bake makes its horizon map where its weights would have it (plan R10,
 * R10.T15.b): `skipped` with the weights baked is the descent spike's A/B (`--horizon off`), whose
 * run beside an ordinary one gives the map's share of the workers' bake time, since the module bakes
 * the map in the patch's one call.
 */
export type HorizonLayerSetting = "baked" | "skipped";

/**
 * Whether a body's bake makes its normals (plan R10, R10.T11): the lit style's do, at the setting's
 * resolution; the wireframe's, whose slot holds none, do not, so that the module asks no height
 * for them (on the high setting, 129 × 129 normals, three in four between the vertices).
 */
export type NormalsLayerSetting = "baked" | "skipped";

/**
 * What a patch's heights come from (R10.T6.b): R05's provisional test planet, with or without its
 * ridges, which the descent spike keeps; or a body, over the field the workers hold of it, with
 * its detail seed (`BodyHooksDto.detail_seed`, R09.T1.b), whether its weights are baked, and,
 * where given, whether its horizon map is (as its weights are where absent) and whether its
 * normals are (`baked` where absent).
 */
export type HeightSourceSetting =
  | { readonly kind: "test-planet"; readonly ridges: TestPlanetRidges }
  | {
      readonly kind: "body";
      readonly body: BodyIdHex;
      readonly detailSeed: DetailSeedHex;
      readonly weights: WeightsLayerSetting;
      readonly horizon?: HorizonLayerSetting;
      readonly normals?: NormalsLayerSetting;
    };

/** How a patch is baked: the setting's vertex path and normal resolution, and its height source. */
export interface BakeSettings {
  readonly vertexPath: TerrainVertexPath;
  readonly normals: TerrainNormals;
  readonly source: HeightSourceSetting;
}

/**
 * What a `field-init` starts: R09's payload, whose blocks the worker decodes into the body's field,
 * or a stand-in, blocks of no payload that the worker holds undecoded, as the descent spike's
 * synthetic field stands in for a field's memory on the test planet, which reads none (R10.T7).
 */
export type FieldForm = "payload" | "stand-in";

/**
 * Whether a payload's field surveys the body's σ by level as it takes blocks (plan R10, R10.T4.c;
 * decision-r10-item30 §4; `src/wasm.rs`' `SigmaSurvey`): only the statistical selection rule
 * reads σ, so the pool sets it from `levelBounds.ts`' `SELECTION_RULE` (`sigmaSurveyOf`). A field
 * that skips it answers {@link FieldBlockAnswer.sigmaM} 0 at every level.
 */
export type SigmaSurveySetting = "surveyed" | "skipped";

/** What a block of a payload changed in a worker's field, and the body's level table after it. */
export interface FieldBlockAnswer {
  /** The field's level, 5 to 8, at which the indices of {@link newlySurveyed} are. */
  readonly fieldLevel: number;
  /**
   * The cells the block surveyed that the field did not hold as surveyed, as runs: each the first
   * cell index and the index past the last, flat, rising and disjoint.
   */
  readonly newlySurveyed: Uint32Array;
  /**
   * The cells the block brought, surveyed or margin, that the field did not hold at all, as runs
   * laid out as {@link newlySurveyed}'s (R10.T8.b's rebake rule).
   */
  readonly newlyHeld: Uint32Array;
  /**
   * The body's level table, 25 × 4 as the test planet's `levelTable` (bound, lowest and highest
   * height, largest vertex spacing, metres), as the field now holds it (`worker::level_table`).
   */
  readonly levels: Float64Array;
  /**
   * The body's σ by level, 25, level n at n, metres: the largest omitted RMS at the level over the
   * cells the field holds as surveyed, 0 before any, and 0 at every level where the field skips σ
   * ({@link SigmaSurveySetting}; `worker::level_sigma_m`; plan R10, R10.T4.b and T4.c). With
   * {@link levels}' hard bound it makes the body's level bounds (`levelBounds.ts`).
   */
  readonly sigmaM: Float64Array;
  /**
   * The body's level charge, 25, level n at n, metres: {@link levels}' bound ε_n with the channels'
   * share held by what the cells the field holds certify, never above it, which selection charges
   * under the hard rule (`worker::level_charge_m`; plan R09, R09.T8.d (b3)).
   */
  readonly chargeM: Float64Array;
}

/**
 * A body's coarse class map for R07's disc, as a worker answers it (plan R10, T10.d; `src/wasm.rs`'s
 * `ClassMapAnswer`, the crate's `WorkerFields::class_map`): each texel the survey touches, a cell
 * of {@link ClassMapAnswer.level}, with its surveyed share and its weights over the body's classes;
 * and the field's normal map over the same survey (R10.T10.g; `src/wasm.rs`'s `NormalMapAnswer`,
 * the crate's `WorkerFields::normal_map`): each surveyed cell of the field's level with the shading
 * normal the coarsest terrain gives its centre.
 */
export interface ClassMapAnswer {
  /** The map's quadtree level, 6: 2^level texels along a face's side. */
  readonly level: number;
  /** The level, 5 to 8, of the field the map was made from. */
  readonly fieldLevel: number;
  /**
   * Its classes, at most 16, two bytes each: the form's class code, then the palette entry,
   * {@link PALETTE_NONE} where the palette names no substance.
   */
  readonly classes: Uint8Array;
  /**
   * Each class's photometry, {@link PHOTOMETRY_STRIDE} values a class as
   * {@link TerrainLayers.photometry}'s: law code 0 where the palette names no substance.
   */
  readonly photometry: Float32Array;
  /** The cell index at {@link ClassMapAnswer.level} (`fieldCellIndex`'s) of each texel, rising. */
  readonly texels: Uint32Array;
  /** Each texel's surveyed share, (0, 1]: its field cells surveyed over its cells. */
  readonly fractions: Float32Array;
  /**
   * Each texel's weight bytes over the classes, texel t's at `classes · t`, summing to 255 but where
   * a class past the 16 was left out.
   */
  readonly weights: Uint8Array;
  /** Whether every texel the survey touches was answered; `false` where a read lacked a cell. */
  readonly complete: boolean;
  /**
   * The normal map's level, 5 to 8: the field's, 2^level cells along a face's side, at which
   * {@link ClassMapAnswer.normalCells}' indices are.
   */
  readonly normalLevel: number;
  /**
   * The cell index at {@link ClassMapAnswer.normalLevel} (`fieldCellIndex`'s) of each surveyed cell
   * whose normal was answered, rising.
   */
  readonly normalCells: Uint32Array;
  /**
   * Each of those cells' shading normal at its centre, two values a cell, cell c's at `2 c`: the
   * octahedral pair of a unit vector in the body-fixed axes, each coordinate in [−1, 1], rounded to
   * half floats from the module's `f32` as a bake's normals are (`packNormals`), so that the disc
   * decodes the same pairs the terrain's coarsest patches do.
   */
  readonly normalPairs: Float16Array;
  /**
   * Whether every surveyed cell's normal was answered; `false` where a cell's height read a cell
   * the field does not hold yet, which leaves that cell out until a later block.
   */
  readonly normalsComplete: boolean;
  /**
   * Each texel's maturity and each class's albedo nodes at band level 0 (R10.T1.c's client half);
   * absent where the body's header carries no maturity.
   */
  readonly maturity?: ClassMapMaturityAnswer;
  /**
   * The texels refined to the field's level (lane fix-coast-class-map; the crate's
   * `ClassMap::refined`); absent where none is.
   */
  readonly refinement?: ClassMapRefinementAnswer;
  /**
   * Whether the module reads a map's refined texels at their cells' corners (lane
   * fix-coast-class-map; `src/wasm.rs`'s `ClassMapAnswer.fineCorners`, the worker's map from
   * generator version 28), whether or not this map refines any: the terrain then draws the field's
   * cells near the hand-over range as the disc does (`TerrainFrameInput.classSets`); absent where it
   * reads them at their centres.
   */
  readonly cellCorners?: true;
}

/**
 * A class map's texels refined to the field's level, as a worker answers them (lane
 * fix-coast-class-map; `src/wasm.rs`'s `ClassMapAnswer.refined`, `fineCorners`, `fineSurveyed`,
 * `fineWeights` and `fineMaturity`): those whose field cells' classes the disc would draw apart,
 * each with its cells' own readings, or, as the worker answers from generator version 28, the readings at
 * their corners, the terrain's lattice of level L − 6 (`RefinedTexel::corners`).
 */
export interface ClassMapRefinementAnswer {
  /** r, the field cells along a texel's side: 2 or 4. */
  readonly side: number;
  /** Whether its texels are read at their cells' corners rather than at their centres. */
  readonly corners: boolean;
  /** The place in {@link ClassMapAnswer.texels} of each refined texel, rising. */
  readonly texels: Uint32Array;
  /** Each refined texel's r² cells in rising (j, i), 1 for a surveyed cell and 0 for another. */
  readonly surveyed: Uint8Array;
  /**
   * Each refined texel's r² cells in rising (j, i), or under {@link ClassMapRefinementAnswer.corners}
   * the (r + 1)² corners of those cells, each its weight bytes over the classes as
   * {@link ClassMapAnswer.weights}' texels; all 0 for one not surveyed.
   */
  readonly weights: Uint8Array;
  /**
   * Each of those cells' or corners' maturity code, one a value in
   * {@link ClassMapRefinementAnswer.weights}' order, 0 for one not surveyed; empty where the header
   * carries no maturity.
   */
  readonly codes: Uint16Array;
}

/**
 * A class map's maturity, as a worker answers it (R10.T1.c's client half; `src/wasm.rs`'s
 * `ClassMapAnswer.maturity` and `nodes`, the crate's `ClassMapTexel::maturity` and
 * `ClassMapClass::nodes`).
 */
export interface ClassMapMaturityAnswer {
  /**
   * Each texel's maturity code at the map's band level, one a texel in
   * {@link ClassMapAnswer.texels}' order: the unorm16 code of the deficit ratio √(1 − m ÷ m_body)
   * (`bake::encode_maturity`; 0 the body's background, 65,535 fresh ground), the point rule's at
   * the points the texel's weights are read at.
   */
  readonly codes: Uint16Array;
  /**
   * Each class's albedo nodes at band level 0, K × 3 values a class in its order, class c's node j
   * at `3 (K c + j)`: its normal albedo in the Johnson B, V and R bands under the field's albedo
   * scale (`maturityNodes.ts`' grading); all 0 for a class whose palette names no substance.
   */
  readonly nodes: Float32Array;
}

/** The months a climate record carries 10 m winds for, from periapsis (R09's `ClimateCell::wind`). */
export const OCEAN_MAP_MONTHS = 12;

/** The bytes of one cell's winds in {@link OceanMapAnswer.winds}: an azimuth and a speed code a month. */
export const OCEAN_MAP_WIND_BYTES = 2 * OCEAN_MAP_MONTHS;

/**
 * A body's sea for R11's ocean, as a worker answers it (plan R11, R11.T8.b; `src/wasm.rs`'s
 * `OceanMapAnswer`, the crate's `WorkerFields::ocean_map`): each surveyed cell of the field's
 * level with its water, its ice and its climate's winds, read from the field's records with no
 * synthesis.
 */
export interface OceanMapAnswer {
  /** The level, 5 to 8, of the field it was made from, whose cells it holds. */
  readonly level: number;
  /** The sea level above the datum, m (`FieldHeader::sea_level`). */
  readonly seaLevelM: number;
  /** The months of the body's year, 1 or 12, which the winds are blended over (`monthBlend`). */
  readonly months: number;
  /** The seasonal orbit's eccentricity, 0 to below 1. */
  readonly seasonEccentricity: number;
  /** The cell index at {@link OceanMapAnswer.level} (`fieldCellIndex`'s) of each cell, rising. */
  readonly cells: Uint32Array;
  /**
   * Each cell's water depth, its water surface less its ground, m: above 0 exactly where the cell
   * is under water (`SynthesisCell::is_under_water`), 0 on dry ground.
   */
  readonly depthM: Float32Array;
  /**
   * Each cell's water surface less the sea level, m: 0 to the millimetre over the sea, a closed
   * basin's own level over a lake, the ground's height above the sea where it is dry.
   */
  readonly levelM: Float32Array;
  /** Each cell's ice code, its share under ice in 255ths (`SynthesisCell::ice`). */
  readonly ice: Uint8Array;
  /**
   * Each cell's climate's 10 m winds, {@link OCEAN_MAP_WIND_BYTES} bytes a cell, cell c's month k
   * at `24 c + 2 k`: the azimuth code (256ths of a turn clockwise from local north, towards which
   * the air moves), then the speed code, which {@link OceanMapAnswer.windSpeedsMps} decodes.
   */
  readonly winds: Uint8Array;
  /** Each speed code's speed, m/s, code c's at c: 256 values (`Wind::speed`, the module's table). */
  readonly windSpeedsMps: Float64Array;
  /** Whether every surveyed cell was answered: `false` where a climate record is still to come. */
  readonly complete: boolean;
}

/**
 * A body's sea as the pool hands it out: a worker's answer and its open water decided beside it, in
 * the worker, by `oceanMaskOf` (perf-long-tasks-5), so that the page's thread decides none of its
 * 6 · 4ᴸ cells.
 */
export interface OceanMapReplied {
  readonly map: OceanMapAnswer;
  readonly mask: OceanMask;
}

/**
 * What R11's decoration takes of a body once, as a worker answers it (plan R11, R11.T2.b;
 * `src/wasm.rs`' `craterDensities` and `windSpeedsMps`): the crater densities its scar shares are
 * made from (`decorationLattice.ts`' `scarShares`), from the field header's crater contract, which
 * the page's thread does not hold, and the table its bakes' winds are decoded by.
 */
export interface DecorationBodyAnswer {
  /**
   * N(>D), the cumulative crater density, km⁻², at each diameter the query asked, in its order
   * (`WorkerFields::crater_densities`).
   */
  readonly cumulativePerKm2: Float64Array;
  /**
   * Each wind speed code's speed, m/s, code c's at c: 256 values (`Wind::speed`, the module's
   * table), which decodes {@link TerrainLayers.winds}' speed codes on the page's thread, which runs
   * no WebAssembly.
   */
  readonly windSpeedsMps: Float64Array;
}

/** A point of a face, in the cube's face coordinates (`hyperion_surface::cube::FaceUv`). */
export interface FacePoint {
  readonly face: Face;
  /** In [−1, 1]. */
  readonly u: number;
  /** In [−1, 1]. */
  readonly v: number;
}

/** What a readout may quote of the ground at a point (R10.T5's `SurveyedReading`). */
export interface SurfaceReading {
  readonly elevationM: number;
  /** The elevation's standard uncertainty, metres; 0 where resolved. */
  readonly elevationSigmaM: number;
  readonly slopeRmsRad: number;
  readonly slopeSigmaRad: number;
  readonly slopeBaselineM: number;
  /** The cell code's resolution the reading was taken at, metres. */
  readonly resolutionM: number;
  /** Whether the survey reaches the band limit, so that the uncertainties are zero. */
  readonly resolved: boolean;
}

/** The distance along a line of sight to the ground it meets, and where (R10.T5's `SlantRange`). */
export interface SurfaceSlantRange {
  readonly rangeM: number;
  /** The range's standard uncertainty, metres; `null` where the line of sight grazes. */
  readonly sigmaM: number | null;
  readonly resolved: boolean;
  /** The hit, body-fixed metres. */
  readonly hitM: readonly [number, number, number];
  /** The hit's foot on the datum. */
  readonly at: FacePoint;
}

/** Where a line of sight meets the ground, as far as the survey can say (R10.T5's `LineOfSight`). */
export type SurfaceLineOfSight =
  | ({ readonly kind: "ground" } & SurfaceSlantRange)
  | { readonly kind: "no-ground" }
  | { readonly kind: "not-surveyed" };

/** The properties of a material whose substance the palette names (R10.T1.a's). */
export interface SurfaceMaterialProperties {
  /** The normal albedo in the Johnson B, V and R bands. */
  readonly normalAlbedoBvr: readonly [number, number, number];
  /** The photometric law's code (`PhaseLaw`). */
  readonly phaseLaw: number;
  /** The law's L(0) at the material's albedo in V. */
  readonly limbParameter: number;
  readonly grainDensityKgM3: number;
  /** The temperature above which the substance is melt or liquid, kelvin. */
  readonly transitionK: number;
  /** The substance's mechanics family's code (`MechanicsFamily`). */
  readonly mechanics: number;
}

/** The ground's material at a point, by its form and its substance (R10.T1.b's `GroundMaterial`). */
export interface SurfaceGroundMaterial {
  /** The form's class code (`MaterialClass`). */
  readonly classCode: number;
  /** The palette entry, `null` where the palette names no substance. */
  readonly entry: number | null;
}

/** The ground's material at a surveyed point, with its properties where its substance is named. */
export interface SurfaceMaterial extends SurfaceGroundMaterial {
  /** `null` where the palette names no substance. */
  readonly properties: SurfaceMaterialProperties | null;
}

/**
 * A baseline a terrain readout's `SLOPE` may be read over, metres: the guide's `BASELINE` choices,
 * the crate's `SLOPE_BASELINES` (R10.T12), and nothing else, which the module refuses.
 */
export type SlopeBaselineM = 2 | 5 | 100;

/**
 * What a view's terrain readout asks where its line of sight meets the ground (R10.T12; the crate's
 * `GroundReadoutQuery`): the line of sight, body-fixed, and the readout's settings.
 */
export interface GroundReadoutQuery {
  /** The line of sight's origin, body-fixed metres. */
  readonly originM: BodyFixedVec3;
  /** Its direction, body-fixed, of any length but zero. */
  readonly direction: BodyFixedVec3;
  /** How far along it the ground is looked for, metres; past the body's far side for `NO GROUND`. */
  readonly maxM: number;
  /**
   * The baseline `SLOPE` is read over, metres (the guide's `BASELINE`), as the `STYLE` panel's
   * `BASELINE` row sets it (R10.T12.a), 2 as the display mounts; the capacity takes 2 m whatever
   * this is.
   */
  readonly slopeBaselineM: SlopeBaselineM;
  /** The width of the pad the bearing capacity is taken under, metres: the reference pad's 1.0. */
  readonly padWidthM: number;
  /**
   * The seasonal orbit's mean anomaly at the instant the view lights the body at, radians from
   * periapsis, finite (`meanAnomalyAt`); `undefined` where no orbit is known (a kept scene's body).
   */
  readonly seasonMeanAnomalyRad: number | undefined;
}

/**
 * The ground's two properties a terrain readout states after `MATERIAL` (R10.T12; the crate's
 * `GroundProperties`), each `null` where it is not computed: the guide's em dash, never 0.
 */
export interface SurfaceGroundProperties {
  /**
   * The ultimate bearing capacity under the query's pad at the body's surface gravity, Pa (the
   * guide's `ULTIMATE BEARING CAPACITY`).
   */
  readonly bearingCapacityPa: number | null;
  /** The RMS slope over the fixed 2 m baseline the capacity was taken on, rad. */
  readonly capacitySlopeRad: number;
  /** The pad's interface friction coefficient, dimensionless (the guide's `PAD FRICTION`). */
  readonly padFriction: number | null;
  /** Whether the friction depends on the temperature, so that the line states its `· AT`. */
  readonly frictionOnTemperature: boolean;
  /**
   * The month's mean surface temperature at the point, kelvin (the guide's `AT`): `null` in a year of
   * twelve months with no season known.
   */
  readonly temperatureK: number | null;
}

/** A view's terrain readout where its line of sight meets the ground (R10.T12's `GroundReadout`). */
export type SurfaceGroundReadout =
  | {
      readonly kind: "ground";
      readonly sight: SurfaceSlantRange;
      /** The reading at the sight's foot, its slope over the query's baseline. */
      readonly reading: SurfaceReading;
      readonly material: SurfaceGroundMaterial;
      readonly properties: SurfaceGroundProperties;
    }
  /** The line of sight meets no ground within its reach: `NO GROUND`. */
  | { readonly kind: "no-ground" }
  /** It meets ground the ship has not surveyed, or no field is held: `NOT SURVEYED`. */
  | { readonly kind: "not-surveyed" };

/**
 * Answer a view's terrain readout of `body` along the query's line of sight over the field the
 * worker holds of it, with its detail seed (R10.T12).
 */
export interface GroundReadoutRequest extends GroundReadoutQuery {
  readonly kind: "ground-readout";
  readonly id: number;
  readonly body: BodyIdHex;
  readonly detailSeed: DetailSeedHex;
}

/** A message from the pool to a height worker. */
export type HeightWorkerRequest =
  /** Bake a patch; the answer carries the same `id`. */
  | {
      readonly kind: "bake";
      readonly id: number;
      readonly key: PatchKey;
      readonly generation: number;
      readonly settings: BakeSettings;
      /**
       * Present to draft the normals ({@link BakedPatch.drafted}): taken by a body's bake at double
       * normals that are baked, and ignored by any other.
       */
      readonly draft?: true;
    }
  /**
   * Make the normals a drafted bake of `key` left between its vertices ({@link RefinedNormals});
   * the answer carries the same `id`, `bake-unsurveyed` or `bake-failed` as a bake's would.
   */
  | {
      readonly kind: "refine-normals";
      readonly id: number;
      readonly key: PatchKey;
      readonly generation: number;
      readonly settings: BakeSettings;
    }
  /**
   * Start `body`'s field from its first block, R09's block 0, which carries the whole header,
   * replacing any field of `body` the worker holds, surveying its σ by level or not by `sigma`; or,
   * for a stand-in, hold the blocks undecoded.
   */
  | {
      readonly kind: "field-init";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly block: ArrayBuffer;
      readonly form: FieldForm;
      readonly sigma: SigmaSurveySetting;
    }
  /** Add one more block to `body`'s field, which a `field-init` must have started. */
  | {
      readonly kind: "field-chunk";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly block: ArrayBuffer;
    }
  /** Drop `body`'s field; one not held is no error. */
  | { readonly kind: "field-release"; readonly id: number; readonly body: BodyIdHex }
  /**
   * Answer `body`'s class map for R07's disc over the field the worker holds of it, with its detail
   * seed (R10.T10.d).
   */
  | {
      readonly kind: "class-map";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly detailSeed: DetailSeedHex;
    }
  /** Answer `body`'s sea for R11's ocean over the field the worker holds of it (R11.T8.b). */
  | { readonly kind: "ocean-map"; readonly id: number; readonly body: BodyIdHex }
  /**
   * Answer what R11's decoration takes of `body` over the field the worker holds of it: N(>D) at
   * each of `diametersM`, metres, and the wind speeds' table (R11.T2.b).
   */
  | {
      readonly kind: "decoration-body";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly diametersM: Float64Array;
    }
  | GroundReadoutRequest;

/** A message from a height worker to the pool. */
export type HeightWorkerReply =
  /** The bake of request `id`. */
  | { readonly kind: "baked"; readonly id: number; readonly bake: BakedPatch }
  /** The normals between the vertices of `refine-normals` request `id`. */
  | { readonly kind: "normals-refined"; readonly id: number; readonly refined: RefinedNormals }
  /** Request `id` could not be baked. */
  | { readonly kind: "bake-failed"; readonly id: number; readonly message: string }
  /**
   * Request `id`, a body's patch, cannot be baked yet: the worker holds no field of the body, or a
   * surveyed vertex reads a cell still to come, a survey's margin in a later block (R10.T6.b). The
   * pool asks again after the body's next block.
   */
  | { readonly kind: "bake-unsurveyed"; readonly id: number; readonly message: string }
  /**
   * Field message `id`, of `body`, is done: `heldBytes` is what the worker now holds of every
   * body's field, its coarse-field copy (R12 Design note 6), and `block` what a payload's block
   * changed, `null` for a release or a stand-in.
   */
  | {
      readonly kind: "field-held";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly heldBytes: number;
      readonly block: FieldBlockAnswer | null;
    }
  /**
   * Field message `id` was refused: a block of a body with no `field-init` before it, or one the
   * worker cannot read. The worker's field of `body` is as it was before the message.
   */
  | {
      readonly kind: "field-refused";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly message: string;
      readonly heldBytes: number;
    }
  /**
   * Class-map query `id`'s answer: `body`'s map, or `null` where the worker holds no payload field
   * of it.
   */
  | {
      readonly kind: "class-map";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly map: ClassMapAnswer | null;
    }
  /** Class-map query `id` was refused by the module, which names why. */
  | {
      readonly kind: "class-map-failed";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly message: string;
    }
  /**
   * Ocean-map query `id`'s answer: `body`'s sea with its mask, made beside it (`oceanMaskOf`), or
   * `null` where the worker holds no payload field of it.
   */
  | {
      readonly kind: "ocean-map";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly sea: OceanMapReplied | null;
    }
  /** Ocean-map query `id` was refused by the module, which names why. */
  | {
      readonly kind: "ocean-map-failed";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly message: string;
    }
  /**
   * Decoration-body query `id`'s answer: what R11's decoration takes of `body`, or `null` where the
   * worker holds no payload field of it.
   */
  | {
      readonly kind: "decoration-body";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly answer: DecorationBodyAnswer | null;
    }
  /** Decoration-body query `id` was refused by the module, which names why. */
  | {
      readonly kind: "decoration-body-failed";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly message: string;
    }
  /** Ground-readout query `id`'s answer, `body`'s readout. */
  | {
      readonly kind: "ground-readout";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly readout: SurfaceGroundReadout;
    }
  /** Ground-readout query `id` was refused by the module, which names why. */
  | {
      readonly kind: "ground-readout-failed";
      readonly id: number;
      readonly body: BodyIdHex;
      readonly message: string;
    };

/**
 * A height worker's message as it posts it: a reply with the byte length of its WebAssembly
 * module's memory beside it once the module has loaded (plan R12, R12.T3.b; R12 Design note 6's
 * line for each worker's memory), absent from a fake worker's. The memory only grows, so the
 * latest is the worker's peak.
 */
export type HeightWorkerMessage = HeightWorkerReply & { readonly wasmBytes?: number };

/** The buffers a worker transfers with a bake, so that none is copied twice. */
export function bakeTransferables(bake: BakedPatch): Transferable[] {
  const buffers: Transferable[] = [bake.heights.buffer, bake.normals.buffer];
  if (bake.offsets !== null) {
    buffers.push(bake.offsets.buffer);
  }
  if (bake.clusterErrors !== undefined) {
    buffers.push(bake.clusterErrors.buffer);
  }
  if (bake.layers !== null) {
    const {
      palette,
      weights,
      surveyMask,
      unsurveyedCells,
      photometry,
      horizonNear,
      horizonFar,
      horizonRefusedCells,
    } = bake.layers;
    buffers.push(
      palette.buffer,
      weights.buffer,
      surveyMask.buffer,
      unsurveyedCells.buffer,
      photometry.buffer,
      horizonNear.buffer,
      horizonFar.buffer,
      horizonRefusedCells.buffer,
    );
    const { maturity, rockAbundances } = bake.layers;
    if (maturity !== undefined) {
      buffers.push(maturity.codes.buffer, maturity.nodes.buffer);
    }
    const { rocks } = bake.layers;
    if (rocks !== undefined) {
      buffers.push(rocks.words.buffer);
    }
    if (rockAbundances !== undefined) {
      buffers.push(rockAbundances.buffer);
    }
    const { winds } = bake.layers;
    if (winds !== undefined) {
      buffers.push(winds.buffer);
    }
  }
  return buffers;
}

/** The buffer a worker transfers with refined normals. */
export function refinedTransferables(refined: RefinedNormals): Transferable[] {
  return [refined.normals.buffer];
}

/** The buffers a worker transfers with a block's answer. */
export function blockTransferables(block: FieldBlockAnswer | null): Transferable[] {
  return block === null
    ? []
    : [
        block.newlySurveyed.buffer,
        block.newlyHeld.buffer,
        block.levels.buffer,
        block.sigmaM.buffer,
        block.chargeM.buffer,
      ];
}

/**
 * The buffers a worker transfers with a class map and its normal map, its maturity's and its
 * refinement's with them.
 */
export function classMapTransferables(map: ClassMapAnswer | null): Transferable[] {
  if (map === null) {
    return [];
  }
  const buffers: Transferable[] = [
    map.classes.buffer,
    map.photometry.buffer,
    map.texels.buffer,
    map.fractions.buffer,
    map.weights.buffer,
    map.normalCells.buffer,
    map.normalPairs.buffer,
  ];
  const { maturity, refinement } = map;
  if (maturity !== undefined) {
    buffers.push(maturity.codes.buffer, maturity.nodes.buffer);
  }
  if (refinement !== undefined) {
    buffers.push(
      refinement.texels.buffer,
      refinement.surveyed.buffer,
      refinement.weights.buffer,
      refinement.codes.buffer,
    );
  }
  return buffers;
}

/** The buffers a worker transfers with an ocean map and its mask. */
export function oceanMapTransferables(sea: OceanMapReplied | null): Transferable[] {
  if (sea === null) {
    return [];
  }
  const { map, mask } = sea;
  return [
    map.cells.buffer,
    map.depthM.buffer,
    map.levelM.buffer,
    map.ice.buffer,
    map.winds.buffer,
    map.windSpeedsMps.buffer,
    mask.places.buffer,
    mask.open.buffer,
  ];
}

/** The buffers a worker transfers with what R11's decoration takes of a body. */
export function decorationBodyTransferables(answer: DecorationBodyAnswer | null): Transferable[] {
  return answer === null ? [] : [answer.cumulativePerKm2.buffer, answer.windSpeedsMps.buffer];
}
