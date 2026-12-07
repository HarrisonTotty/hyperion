// The lit style on generated terrain (plan R10, R10.T10.b; Design notes 8, 9 and 11; R08 Design
// note 17): each texel of a body's patch reflects its palette's classes' `body_brdf` radiances
// summed by its class weights, each class through its own `LunarLambert` and its own row of the
// phase table, never one law of weighted parameters (decision-r07-t8b), lit as R07's disc lights
// a body (`bodyDisc.wgsl`'s `shade`): each star through the horizon term on the terrain's shading
// normal (its own tile's, morphed to its parent's by k as its height is: `terrainPatch.wgsl`'s
// `shadingNormalAt`, R10.T8.c), the eclipse term of up to two occluders and R08's
// `atmosphere_sun_transmittance`, the sky through `atmosphere_sky_irradiance`, and up to two lit
// neighbours' planetshine through `atmosphere_source_transmittance`. The aerial perspective is no
// part of this shader: the lit terrain is drawn into the `AtmosphereScene` that
// `HillaireAtmosphere.drawFrame` composites.
// The TypeScript twin of the blend is `terrainMaterial.ts`' `terrainReflectance`, and of a class's
// albedo drawn from its maturity nodes `texelClassAlbedo`.
//
// Composed after frame.wgsl, patchVertex.wgsl, R08's surface lighting (`SURFACE_LIGHTING_WGSL`:
// preciseTrig.wgsl, common.wgsl, oblate.wgsl, surfaceLighting.wgsl), R07's litBody.wgsl,
// terrainPatch.wgsl, the horizon map's lookup (`shadows/horizon.wgsl`, R10.T8.b), the survey's
// placement and discard (`terrainSurvey.wgsl`, which the wireframe's terrain shares, R10.T11), the
// stride morph (`terrainStrides.wgsl`, plan R14, R14.T3.c) and the maturity nodes' formula (`shaders/maturityNodes.wgsl`, R10.T1.c), then a `Draw` and a
// fragment stage: the lit material's own (`terrainLitShade.wgsl`, with the
// shadow cascades' receiver, `shadows/cascadeShadow.wgsl`, R10.T9.b), the terrain's depth alone for
// the symbology's pass over the image (`terrainDepth.wgsl`, R10.T16.c), or the terrain as a caster
// into the shadow cascades (`terrainShadow.wgsl`, R10.T9.b), each over this module's vertices and
// survey discard; and one of the two vertex paths (`terrainMaterial.ts`). This module reads only
// the `Draw` fields all three declare, so that each compiles with its own.
//
// Each star's horizon term takes its local horizon from the patch's horizon map (R10.T8.b; Design
// note 10): `terrain_horizon` looks the horizon up towards the star's grid azimuth, blends it to the
// parent's map by the morph factor, and carries it into the element's frame, as R07's
// `sphere_irradiance(h, phi, horizon)` takes it (used unchanged), whose visible fraction of the disc
// is then Design note 10's lit fraction about the horizon. R08 draws no refraction yet, so the star's
// direction is the geometric one. Planetshine is not shadowed by the map (R10's Risks).
//
// On the high setting the shadow cascades shadow star 0's direct light beside the map (R10.T9.b;
// Design note 11; decision-r10-t8b §2; decision-r10-t9b-design D5): the fragment stage forms the
// cascades' lit fraction c′ once (`cascadeShadow.wgsl`'s `cascade_lit_fraction`, 1 where no
// cascades were drawn) and `shade_terrain` takes it as `cascade_lit`. Star 0 is the brightest, the
// one whose disc the cascades are fitted to (`frameTerrain.ts`' `terrainLightingOf` puts it first).
// The map's share m is R07's visible share of the disc at the cut `sphere_irradiance` used,
// `disc_visible_fraction(H, φ + max(η, 0))`, and the cascades' term min(1, c′ ÷ m), 1 where m ≤ 0,
// multiplies the direct sun (`terrain_cascade_term`): R07's term at a lit share of min(m, c′), the
// minimum of the two, every caster cutting the disc from below. The cascades are fitted to the
// disc's top edge (decision-r10-t9b-penumbra), so their shadow begins where the horizon map's share
// m reaches 0, and min(m, c′) is m across the penumbra; non-terrain casters' shadows are short by
// about half a penumbra, ρL (4.7 cm at 10 m). So the cascades add what the map cannot, casters that
// are not terrain and sub-texel detail near the camera, and the map stands wherever they are off,
// with no seam where the last fades to lit. The receiver's N·L and normal offset, and the shading,
// keep star 0's own direction. A binary's second star has the map alone; the sky light and
// planetshine take no cascade; the meter's class (`out.lit`) does not change with the term, as with
// R11's factor or the ring's.
//
// Each lookup of R08's takes the texel's geodetic height above the datum (the baked heights,
// mixed by the morph factor, never |P| − R), its geodetic latitude from the datum's normal ν
// against the pole (body-fixed +z), and the source's cosine against ν, not against the terrain's
// normal, with its azimuth from local north (Design note 17), and the light's curve slot, 0 for a
// planetshine source.
//
// Every light and occluder reaches the GPU relative to the body's centre over its equatorial
// radius a, body-fixed, and the texel's place is formed from the camera's body-fixed place and the
// vertex's offset from the camera, both in f32: their metre-scale rounding moves only the lighting's
// geometry, never the drawn position (`terrainPatch.wgsl`'s rule).
//
// The ground's thermal emission (`Melt`'s, and any texel's above R08.T18's visibility cut) is not
// drawn: it waits on R08.T18's shared function (decision-composition).
//
// The survey's edge (R10.T10.c, Design note 12; `terrainSurvey.wgsl`): a fragment of the terrain
// outside the survey is discarded, so that R07's reference surface, drawn beneath with the inverse
// of the GPU's coverage mask (`smoothMesh.wgsl`), shows there, and each coarse cell is the
// terrain's or the reference surface's, never both. Where the two surfaces meet at different
// heights, the lit mesh's skirts and fins join them in the reference surface's appearance: the
// body's uniform law (law 0) under the datum's normal, without the horizon map's shadows, as R07's
// disc draws the reference surface. Every patch's edge has its skirt's foot strip, which inside
// the survey fills the cracks between patches; seen through one, it stands in for the terrain, so
// its lip, the strip within `skirt_lip_m` of its edge, shades as the grid at its edge vertex: its
// shading normal, its class weights and maturity and its horizon map (R10.T8.c). A crack's depth
// is under the lip (a T-junction's sagitta, a rounding), so a skirt seen through one is never lit
// inside the terrain's shadow; the survey edge's wall below the lip keeps the reference surface's
// appearance.

// Each slot's class layers, CLASS_LAYER_WORDS words (`slotLayout.ts`' `class-layers` field): first
// each vertex's eight class-weight bytes over its patch's palette, two words a vertex (the bake's
// `weights`, vertex (x, y) at 65 y + x; 0 where the vertex has no weights); then, from word
// CLASS_LAW_WORD, the palette as laws (`terrainMaterial.ts`' `packClassLaws`), TERRAIN_CLASSES of
// two `vec4f` as `f32` words: A = c A_N per display channel (r, g, b), scaled for the figure as
// law 0's is (R10.T10.e), and its L(0); its row of
// `phase_factor_table`, −1 for a slot with no law (empty, or of an unnamed substance), whose
// weight goes to law 0; then 1 where the slot is drawn from its maturity nodes, else 0; 1 where it
// is of the `Melt` form, else 0; and its edge key (lane fix-jagged-biome-edges; `classEdge.ts`'
// `edgeKey`), a 24-bit whole number, 0 for none. Then, from word CLASS_MATURITY_WORD, each vertex's
// maturity codes, one word a
// vertex, the unorm16 code at the patch's band level n in its low half and at its parent's, n − 1,
// in its high half (`TerrainLayers.maturity`, R10.T1.c); and from word CLASS_NODE_WORD the
// palette's albedo nodes (`terrainMaterial.ts`' `packClassNodes`), slot k's level ℓ (0 n, 1 n − 1)
// node j at 3 (MATURITY_NODES (2k + ℓ) + j), r, g, b, scaled for the figure as A is. Codes and nodes
// are written only for a patch with a maturity layer, and read only for a slot flagged as drawn
// from them. One buffer for all. Read by the fragment stage alone, as the lights and the horizon
// map are, the vertex stage reading R05's five (decision-r10-t10b-r09-t2e §5).
@group(2) @binding(6) var<storage, read> class_layers : array<u32>;

// The frame's phase table (`litBody.wgsl`): row 0 the body's uniform law, `elsewhere`, then one row
// per class law (template, s and L(0)).
@group(2) @binding(7) var phase_factor_table : texture_2d<f32>;

// The lights, TERRAIN_LIGHT_ROWS (`terrainMaterial.ts`' `packTerrainLighting`), body-fixed:
//   0  the stars, the occluders, the planetshine sources, the annuli in use;
//   1  law 0's A per channel (r, g, b), scaled for the figure; w, its L(0);
//   2  x law 0's row; y the exposure scale ÷ π; z the share of its own detail the terrain is
//      shaded with, 1 but near a hand-over that fades it (R10.T15.b.2; `terrainLitShade.wgsl`);
//   3 + 8j, star j: its unit direction from the body's centre, w its distance ÷ a; its illuminance
//      face-on at the body per channel (lx), w its radius ÷ a; then its annuli (`DiscAnnuli`'s
//      outer edges and fluxes) for r, g and b, two rows each;
//   19 + k, occluder k: its centre from the body's centre ÷ a; w, its radius ÷ a;
//   21 + 2j, source j: the neighbour's unit direction from the body's centre, w its distance ÷ a;
//      its illuminance face-on at the body's centre per channel (lx), w its radius ÷ a.
@group(2) @binding(8) var<storage, read> terrain_lights : array<vec4f>;

// The body's atmosphere, which `surfaceLighting.wgsl` reads (R08.T9.b), each by textureLoad;
// one-texel tables of zeros for a body without one, which read as no air.
@group(2) @binding(9) var atmosphere_body : texture_2d<f32>;
@group(2) @binding(10) var atmosphere_transmittance : texture_2d_array<f32>;
@group(2) @binding(11) var atmosphere_absorber_columns : texture_2d_array<f32>;
@group(2) @binding(12) var atmosphere_absorber_pressure_columns : texture_2d_array<f32>;
@group(2) @binding(13) var atmosphere_last_absorber_pressure_column : texture_2d_array<f32>;
@group(2) @binding(14) var atmosphere_absorber_curves : texture_2d<f32>;
@group(2) @binding(15) var atmosphere_irradiance : texture_2d_array<f32>;
// The table below a cloud deck over a surface (R08.T15.b.2), or a one-texel stub, past the shadows'.
@group(2) @binding(21) var atmosphere_below_deck : texture_2d_array<f32>;
// The sources' transmittance table (R08.T9.b's lever), or a one-texel stub, past the cluster lists'.
@group(2) @binding(23) var atmosphere_source_table : texture_2d_array<f32>;

// A palette's slots (`hyperion_surface`'s `MAX_CLASSES`), and the laws a texel shades with: law 0
// and one per slot.
const TERRAIN_CLASSES : u32 = 8u;
const TERRAIN_LAWS : u32 = 9u;
// A slot's class layers in words: 65 × 65 × 2 of weights, 8 × 2 × 4 of laws, 65 × 65 of maturity
// codes, then 8 × 2 × MATURITY_NODES × 3 of nodes.
const CLASS_LAW_WORD : u32 = 8450u;
const CLASS_MATURITY_WORD : u32 = 8514u;
const CLASS_NODE_WORD : u32 = 12739u;
const CLASS_LAYER_WORDS : u32 = 13507u;
const FIRST_TERRAIN_LIGHT_ROW : u32 = 3u;
const TERRAIN_LIGHT_ROWS_EACH : u32 = 8u;
const FIRST_TERRAIN_OCCLUDER_ROW : u32 = 19u;
const FIRST_TERRAIN_SECONDARY_ROW : u32 = 21u;
const TERRAIN_SECONDARY_ROWS_EACH : u32 = 2u;
const MAX_TERRAIN_LIGHTS : u32 = 2u;
const MAX_TERRAIN_OCCLUDERS : u32 = 2u;
const MAX_TERRAIN_SECONDARIES : u32 = 2u;

// `METER_CLASS.unlitBody` and `other` (`view/post/meter.ts`).
const METER_UNLIT_BODY : f32 = 3.0;
const METER_OTHER : f32 = 1.0;

// A texel is lit directly where a star's horizon and eclipse terms exceed this share of the face-on
// irradiance (`bodyDisc.wgsl`'s `LIT_IRRADIANCE`).
const TERRAIN_LIT_IRRADIANCE : f32 = 1e-5;

// The body-fixed pole.
const BODY_POLE : vec3f = vec3f(0.0, 0.0, 1.0);

// R11's hooks (plan R10, Provides; R11's Design notes 10, 11 and 14), each with no effect here.
// `p` is the texel's place from the body's centre ÷ a and `sun` the unit direction to the star,
// both body-fixed.

// R11's decoration (R11.T2.b): detail below the band limit, zero-mean about the class albedo, as a
// factor per channel on the texel's reflectance and its shading normal, of the texel `in` with its
// class sets `sets` and its shading normal `normal`; the texel's own here. A material that draws
// decoration takes `surface/decoration/terrainDecoration.wgsl`'s in its place
// (`terrainDecoration.ts`' `decoratedMaterialSpec`), so that a pipeline of this one holds no
// decoration code: the low setting's, the wireframe's, and the high setting's with
// `GeometrySettings.decoration` off.
struct TerrainDecoration {
  albedo : vec3f,
  normal : vec3f,
}

fn terrain_decoration(in : LitVertexOut, sets : ptr<function, ClassSets>, normal : vec3f) -> TerrainDecoration {
  return TerrainDecoration(vec3f(1.0), normal);
}

// The direct sun's lit fraction beyond the horizon map's, which enters each star's horizon term
// (R10.T8.b): R11's cloud shadows; 1 here. The cascades are a term of their own beside it
// (`terrain_cascade_term`; decision-r10-t9-split §5(h)), since a body-scaled f32 `p` places a point
// only to about 0.4 m on an Earth, coarser than cascade 1's texel.
fn terrain_shadow_factor(p : vec3f) -> f32 {
  return 1.0;
}

// The shadow cascades' term on star 0's direct light (R10.T9.b; decision-r10-t8b §2):
// min(1, c′ ÷ m), 1 where m ≤ 0, with m the horizon map's visible share of the disc and c′
// `cascade_lit`, the cascades' lit fraction; so that m times it is min(m, c′) (`cascadeShadow.ts`'
// `cascadeTerm`). It never brightens: at most 1. Where m ≤ 0 R07's term is already 0. The cascades
// are fitted to the disc's top edge (decision-r10-t9b-penumbra), so their shadow begins where m
// reaches 0, and min(m, c′) is m across the penumbra: for a caster the map resolves, the term is 1
// wherever m > 0, the map's own penumbra standing; non-terrain casters' shadows are short by about
// half a penumbra, ρL (4.7 cm at 10 m).
fn terrain_cascade_term(m : f32, cascade_lit : f32) -> f32 {
  if (!(m > 0.0)) {
    return 1.0;
  }
  return min(1.0, cascade_lit / m);
}

// The ring's shadow on the direct sun per channel (R11's `ring_shadow_on_body`); 1 here.
fn terrain_ring_shadow(p : vec3f, sun : vec3f) -> vec3f {
  return vec3f(1.0);
}

// A factor on the ground's diffuse sky irradiance, into which R11 puts a cloud deck's diffuse
// transmittance; 1 here.
fn terrain_sky_factor(p : vec3f) -> vec3f {
  return vec3f(1.0);
}

fn terrain_row(i : u32) -> vec4f {
  return terrain_lights[i];
}

// This file's angles go through `preciseTrig.wgsl`'s `preciseAtan2`, never WGSL's `acos`, `asin` or
// `atan2` (R08's Design note 18, which this plan's Consumes adopts). The angle in [0, π] between
// unit `a` and unit `b`, from their cross and dot products, which keep small angles.
fn angle_between(a : vec3f, b : vec3f) -> f32 {
  return preciseAtan2(length(cross(a, b)), dot(a, b));
}

// The angular radius of a sphere of radius `radius` at `distance` from its centre, in one unit of
// length: asin(radius ÷ distance), π ÷ 2 from inside it.
fn angular_radius(radius : f32, distance : f32) -> f32 {
  return preciseAtan2(radius, sqrt(max(distance * distance - radius * radius, 0.0)));
}

struct LitVertexOut {
  // `@invariant` (W3C WGSL, the `invariant` attribute): every pipeline that places a patch's vertex
  // by `lit_place` (the lit mesh's, the interior patches' and the cluster path's, plan R14; the
  // casters', the depth's) computes its clip position to the same bits, so that their depths agree
  // where their triangles meet and a split of one draw into several moves no pixel.
  @builtin(position) @invariant clip : vec4f,
  // The vertex's place in its patch, (x, y) ÷ 64.
  @location(0) patchUv : vec2f,
  @location(1) @interpolate(flat) slot : u32,
  // The vertex less the camera, body-fixed, metres.
  @location(2) fromCameraBf : vec3f,
  // The datum's normal ν, body-fixed (renormalised in the fragment).
  @location(3) datumNormal : vec3f,
  // The geodetic height above the datum, metres.
  @location(4) heightM : f32,
  // The vertex's cell coordinates (s, t) on its patch's face, for the star's grid azimuth.
  @location(5) horizonSt : vec2f,
  // The vertex's morph factor, which blends the horizon and the shading normal to the parent's map
  // and tile as it mixes the heights.
  @location(6) morph : f32,
  @location(7) @interpolate(flat) horizonFace : u32,
  // The parent's slot (`NO_PARENT_SLOT` for none) and the patch's quadrant in it.
  @location(8) @interpolate(flat) parent : vec2u,
  // The triangle's part of the lit mesh, its first vertex's code (LIT_GRID to LIT_ROW_FIN).
  @location(9) @interpolate(flat) kind : u32,
  // The grid vertex's own height above the datum, metres (a skirt's or a fin's edge vertex's), from
  // which a skirt's depth is taken (R10.T8.c).
  @location(10) gridHeightM : f32,
  // The depth below its edge to which a skirt's foot strip shades as the grid, metres
  // (`skirt_lip_m`).
  @location(11) @interpolate(flat) lipM : f32,
  // The rebake its instance fades from (R10.T16.i; `rebakeOf`): the older bake's slot, and the fade
  // of the normals and maturity towards it, 0 with none.
  @location(12) @interpolate(flat) rebakeSlot : u32,
  @location(13) @interpolate(flat) rebakeFade : f32,
  // Its instance's class sets (lane fix-coast-class-map; `terrainPatch.wgsl`'s `Instance.cells`):
  // its ancestor of the field's cells' level and its place there, the fade to it, and its flags.
  @location(14) @interpolate(flat) cells : vec4u,
  // Its instance's sub-patch word (`terrainPatch.wgsl`'s `Instance.sub.x`), by which a stand-in's
  // mask's foot strips read the survey inside their set (`terrainSurvey.wgsl`'s `survey_kept_in`;
  // plan R14, R14.T3.c's edge stand-ins).
  @location(15) @interpolate(flat) sub : u32,
}

// The depth below its edge to which a skirt's foot strip of the patch of slot record `rec` stands
// in for the terrain, metres: 1 m, or twice the sagitta of the parent's quad where that is more, so
// that every crack between patches, a T-junction's sagitta at most once the coarse–fine holds have
// closed the morph's, lies above it. A quad spans at most (8 ÷ 3) a step, a the body's equatorial
// radius and step `rec.step` in s (the warp's du/ds is at most 8 ÷ 3, and a face's angle per unit
// of u at most 1), so the parent's, twice as long, has a sagitta ℓ² ÷ 8a of at most (32 ÷ 9) a
// step² (`skirtLip.ts`' `skirtLipM`).
fn skirt_lip_m(rec : SlotRecord) -> f32 {
  return max(1.0, (64.0 / 9.0) * rec.scale.x * rec.step * rec.step);
}

// Whether the fragment `in` of a skirt's foot strip lies within its lip, where it shades as the
// grid at its edge vertex (`skirtLip.ts`' `shadesAsGrid`).
fn skirt_lip(in : LitVertexOut) -> bool {
  return in.kind == LIT_SKIRT_FOOT && in.gridHeightM - in.heightM <= in.lipM;
}

// Whether the fragment `in` is drawn at the survey's edge (`terrainSurvey.wgsl`'s `survey_kept_in`).
fn survey_kept(in : LitVertexOut) -> bool {
  return survey_kept_in(in.slot, in.patchUv, in.kind, in.sub);
}

@vertex
fn vertexMain(@location(0) grid : vec3f, @builtin(instance_index) instance : u32) -> LitVertexOut {
  // Every vertex is its grid vertex's, moved along the datum's normal to the height its part
  // stands at (`terrainSurvey.wgsl`'s `lit_place`), then by the stride morph where the material
  // takes it (`terrainStrides.wgsl`, plan R14, R14.T3.c).
  let placed = stride_place(grid, instance);
  let v = placed.vertex;
  let inst = instances[instance];
  let rec = slots[inst.slot];
  let rotation = mat3x3f(draw.bodyRotation[0].xyz, draw.bodyRotation[1].xyz, draw.bodyRotation[2].xyz);
  var out : LitVertexOut;
  out.clip = frame.clipProjection * frame.viewRotation * vec4f(placed.fromCameraM, 1.0);
  out.patchUv = v.patchUv;
  out.slot = v.slot;
  out.fromCameraBf = transpose(rotation) * placed.fromCameraM;
  out.datumNormal = v.datumNormal;
  out.heightM = placed.heightM;
  // A skirt's or a fin's vertex takes its grid vertex's (x, y), so its shadows are the grid's; a
  // sub-patch's, its place in its slot's patch.
  out.horizonSt = horizon_face_st_at(rec, v.patchUv * 64.0);
  out.morph = v.morph;
  out.horizonFace = horizon_face_of(rec);
  // The quadrant alone, without the morph holds above its two bits (`terrainPatch.wgsl`'s `Instance`).
  out.parent = vec2u(inst.parentSlot, inst.parentQuadrant & 3u);
  out.kind = placed.kind;
  out.gridHeightM = v.heightM;
  out.lipM = skirt_lip_m(rec);
  out.rebakeSlot = v.rebakeSlot;
  out.rebakeFade = v.rebakeFade;
  out.cells = inst.cells;
  out.sub = inst.sub.x;
  return out;
}

// The two words of vertex (x, y) of `slot` as eight weights in [0, 1], byte ÷ 255.
struct VertexWeights {
  low : vec4f,
  high : vec4f,
}

fn vertex_weights(slot : u32, x : u32, y : u32) -> VertexWeights {
  let at = slot * CLASS_LAYER_WORDS + 2u * (y * VERTICES_PER_SIDE + x);
  return VertexWeights(unpack4x8unorm(class_layers[at]), unpack4x8unorm(class_layers[at + 1u]));
}

// The `vec4f` of four `f32` words from word `at` of the class layers.
fn class_layer_vec4(at : u32) -> vec4f {
  return bitcast<vec4f>(vec4u(class_layers[at], class_layers[at + 1u], class_layers[at + 2u], class_layers[at + 3u]));
}

// The class law of palette slot k of `slot`, and whether it has one.
struct ClassLaw {
  law : LunarLambert,
  named : bool,
}

fn class_law(slot : u32, k : u32) -> ClassLaw {
  let at = slot * CLASS_LAYER_WORDS + CLASS_LAW_WORD + 8u * k;
  let albedo = class_layer_vec4(at);
  let row = bitcast<f32>(class_layers[at + 4u]);
  var out : ClassLaw;
  out.law = LunarLambert(albedo.xyz, albedo.w, vec3f(1.0), u32(max(row, 0.0)));
  out.named = row >= 0.0;
  return out;
}

// Law m of a texel of `slot`: 0, the body's uniform law (`elsewhere`), from the lights' rows 1 and
// 2; m ≥ 1 palette slot m − 1's.
fn terrain_law(slot : u32, m : u32) -> LunarLambert {
  if (m == 0u) {
    let albedo = terrain_row(1u);
    return LunarLambert(albedo.xyz, albedo.w, vec3f(1.0), u32(terrain_row(2u).x));
  }
  return class_law(slot, m - 1u).law;
}

// Palette slot k's edge key of `slot` (word 7 of its law), 0 for none (lane fix-jagged-biome-edges).
fn class_edge_key(slot : u32, k : u32) -> u32 {
  return u32(bitcast<f32>(class_layers[slot * CLASS_LAYER_WORDS + CLASS_LAW_WORD + 8u * k + 7u]));
}

// A texel's laws' shares (`terrain_shares`) with what its classes' edges are shaped by (lane
// fix-jagged-biome-edges; `bodyDisc.wgsl`'s `SurfaceSums`): the mean of its quad's vertices' purity
// of their eight slots' weights by their bilinear weights, over those vertices holding a weight,
// with those weights' sum, and the purity of their interpolated weights.
struct TerrainShares {
  shares : array<f32, TERRAIN_LAWS>,
  purity : f32,
  purity_norm : f32,
  mix_purity : f32,
}

// The purity Σ (w ÷ Σ w)² of a vertex's eight weights, and their sum.
fn vertex_purity(w : VertexWeights) -> vec2f {
  let total = dot(w.low, vec4f(1.0)) + dot(w.high, vec4f(1.0));
  let squares = dot(w.low, w.low) + dot(w.high, w.high);
  return vec2f(select(0.0, squares / (total * total), total > 0.0), total);
}

// The share of each of a texel's laws at `patch_uv` of `slot` (`terrainShares`): each slot's weight
// interpolated bilinearly between the quad's four vertices, the slots with a law kept, scaled down
// to sum to 1 where they sum to more, and law 0 (`elsewhere`) what they leave: the share of an
// unnamed substance's slot and of the vertices with no weights, outside the survey, as R07's disc
// gives `elsewhere` what its class map leaves (`surface_at`); with the purities its edges are
// shaped by (`TerrainShares`).
fn terrain_shares(slot : u32, patch_uv : vec2f) -> TerrainShares {
  let s = patch_uv * 64.0;
  let base = min(vec2u(floor(max(s, vec2f(0.0)))), vec2u(63u));
  let f = clamp(s - vec2f(base), vec2f(0.0), vec2f(1.0));
  let w00 = vertex_weights(slot, base.x, base.y);
  let w10 = vertex_weights(slot, base.x + 1u, base.y);
  let w01 = vertex_weights(slot, base.x, base.y + 1u);
  let w11 = vertex_weights(slot, base.x + 1u, base.y + 1u);
  let low = mix(mix(w00.low, w10.low, f.x), mix(w01.low, w11.low, f.x), f.y);
  let high = mix(mix(w00.high, w10.high, f.x), mix(w01.high, w11.high, f.x), f.y);
  var out : TerrainShares;
  let b = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let p00 = vertex_purity(w00);
  let p10 = vertex_purity(w10);
  let p01 = vertex_purity(w01);
  let p11 = vertex_purity(w11);
  let held = vec4f(
    select(0.0, b.x, p00.y > 0.0),
    select(0.0, b.y, p10.y > 0.0),
    select(0.0, b.z, p01.y > 0.0),
    select(0.0, b.w, p11.y > 0.0),
  );
  out.purity = dot(held, vec4f(p00.x, p10.x, p01.x, p11.x));
  out.purity_norm = dot(held, vec4f(1.0));
  out.mix_purity = vertex_purity(VertexWeights(low, high)).x;
  var shares : array<f32, TERRAIN_LAWS>;
  var total = 0.0;
  for (var k = 0u; k < TERRAIN_CLASSES; k = k + 1u) {
    var w : f32;
    if (k < 4u) {
      w = low[k];
    } else {
      w = high[k - 4u];
    }
    if (class_law(slot, k).named) {
      shares[k + 1u] = w;
      total = total + w;
    }
  }
  if (total > 1.0) {
    for (var m = 1u; m < TERRAIN_LAWS; m = m + 1u) {
      shares[m] = shares[m] / total;
    }
  }
  shares[0] = select(1.0 - total, 0.0, total >= 1.0);
  out.shares = shares;
  return out;
}

// A class set's shares of `slot` with their classes' edges shaped (lane fix-jagged-biome-edges;
// `bodyDisc.wgsl`'s `edge_shape_disc`, whose rule it is, operation for operation): where two or
// more named slots of an edge key hold a share at the unit body-fixed direction `d`, each one's
// share of their sum sharpened about the others' by its own noise, under the gate of `at`'s
// purities scaled by `weight` (the hand-over's hold, part 2), at the footprint `footprint_rad`
// against the lattice's spacing `lattice_rad`, both on the unit sphere; law 0 keeps its share, and
// the keyed slots' sum is kept.
fn edge_shape_terrain(
  at : ptr<function, TerrainShares>,
  slot : u32,
  d : vec3f,
  footprint_rad : f32,
  lattice_rad : f32,
  weight : f32,
) {
  if (!((*at).purity_norm > 0.0)) {
    return;
  }
  var keyed = 0u;
  var kept = 0.0;
  for (var m = 1u; m < TERRAIN_LAWS; m = m + 1u) {
    if ((*at).shares[m] > 0.0 && class_edge_key(slot, m - 1u) != 0u) {
      keyed = keyed + 1u;
      kept = kept + (*at).shares[m];
    }
  }
  if (keyed < 2u) {
    return;
  }
  let gate = edge_gate((*at).purity / (*at).purity_norm, (*at).mix_purity) * weight;
  if (!(gate > 0.0)) {
    return;
  }
  let plan = edge_plan(footprint_rad);
  let q = edge_sharpness(lattice_rad / footprint_rad, plan);
  var logits : array<f32, TERRAIN_LAWS>;
  var largest = -3.4e38;
  for (var m = 1u; m < TERRAIN_LAWS; m = m + 1u) {
    let s = (*at).shares[m];
    let key = class_edge_key(slot, m - 1u);
    if (!(s > 0.0) || key == 0u) {
      continue;
    }
    logits[m] = edge_logit(s / kept, gate, q, edge_noise(d, key, plan));
    largest = max(largest, logits[m]);
  }
  var sum = 0.0;
  for (var m = 1u; m < TERRAIN_LAWS; m = m + 1u) {
    if ((*at).shares[m] > 0.0 && class_edge_key(slot, m - 1u) != 0u) {
      logits[m] = exp(logits[m] - largest);
      sum = sum + logits[m];
    }
  }
  for (var m = 1u; m < TERRAIN_LAWS; m = m + 1u) {
    if ((*at).shares[m] > 0.0 && class_edge_key(slot, m - 1u) != 0u) {
      (*at).shares[m] = kept * logits[m] / sum;
    }
  }
}

// Whether palette slot k of `slot` is drawn from its maturity nodes (R10.T1.c; word 5 of its law,
// `packClassLaws`' flag): set for each named slot of a patch with a maturity layer, clear otherwise,
// where the slot's A is its law's.
fn class_drawn_from_nodes(slot : u32, k : u32) -> bool {
  return bitcast<f32>(class_layers[slot * CLASS_LAYER_WORDS + CLASS_LAW_WORD + 8u * k + 5u]) > 0.5;
}

// The deficit ratios r of vertex (x, y) of `slot`'s maturity codes, at the patch's band level n
// (x) and at its parent's, n − 1 (y): code ÷ 65,535.
fn vertex_maturity(slot : u32, x : u32, y : u32) -> vec2f {
  return unpack2x16unorm(class_layers[slot * CLASS_LAYER_WORDS + CLASS_MATURITY_WORD + y * VERTICES_PER_SIDE + x]);
}

// Node j of palette slot k of `slot` at `level` (0 the patch's band level n, 1 its parent's), per
// display channel (r, g, b), scaled for the figure.
fn class_node(slot : u32, k : u32, level : u32, j : u32) -> vec3f {
  let at = slot * CLASS_LAYER_WORDS + CLASS_NODE_WORD + 3u * (MATURITY_NODES * (2u * k + level) + j);
  return bitcast<vec3f>(vec3u(class_layers[at], class_layers[at + 1u], class_layers[at + 2u]));
}

// One level's quad of a texel's maturity: each corner's segment of the node table, corners (0, 0),
// (1, 0), (0, 1) and (1, 1) in that order, and the texel's bilinear fractions within the quad.
struct MaturityQuad {
  nodes : vec4u,
  fractions : vec4f,
  at : vec2f,
}

// The quad of corner `corner` and side `span` vertices of `slot` (1 the patch's own quad, 2 the
// parent's on the even vertices), each corner's code at `level` (0 n, 1 n − 1) as its segment.
fn maturity_quad(slot : u32, corner : vec2u, span : u32, level : u32, at : vec2f) -> MaturityQuad {
  var quad : MaturityQuad;
  quad.at = at;
  for (var c = 0u; c < 4u; c = c + 1u) {
    let ratios = vertex_maturity(slot, corner.x + span * (c & 1u), corner.y + span * (c >> 1u));
    let segment = maturity_segment(ratios[level]);
    quad.nodes[c] = segment.node;
    quad.fractions[c] = segment.fraction;
  }
  return quad;
}

// A texel's maturity quads at `patch_uv` of `slot` (R10.T1.c): its own quad's four vertices at n,
// and the parent's quad, the even vertices about it, at n − 1, so that a bilinear field on the
// parent's grid is the parent's own on the child's; each only where the morph factor `morph` draws
// it (`terrain_class_albedo`'s ends). The node table's grading is every slot's, so a fragment
// takes its segments once for all its slots.
struct TexelMaturity {
  own : MaturityQuad,
  parent : MaturityQuad,
}

fn texel_maturity(slot : u32, patch_uv : vec2f, morph : f32) -> TexelMaturity {
  let s = patch_uv * 64.0;
  var out : TexelMaturity;
  if (!(morph >= 1.0)) {
    let base = min(vec2u(floor(max(s, vec2f(0.0)))), vec2u(63u));
    let f = clamp(s - vec2f(base), vec2f(0.0), vec2f(1.0));
    out.own = maturity_quad(slot, base, 1u, 0u, f);
  }
  if (morph > 0.0) {
    let base = min(2u * vec2u(floor(max(s, vec2f(0.0)) / 2.0)), vec2u(62u));
    let f = clamp((s - vec2f(base)) / 2.0, vec2f(0.0), vec2f(1.0));
    out.parent = maturity_quad(slot, base, 2u, 1u, f);
  }
  return out;
}

// Palette slot k's albedo over `quad` at `level`: each corner's two nodes mixed by its segment
// (`maturity_mix`), then the corners bilinearly.
fn maturity_quad_albedo(slot : u32, k : u32, level : u32, quad : MaturityQuad) -> vec3f {
  var corners : array<vec3f, 4>;
  for (var c = 0u; c < 4u; c = c + 1u) {
    let j = quad.nodes[c];
    corners[c] = maturity_mix(class_node(slot, k, level, j), class_node(slot, k, level, j + 1u), quad.fractions[c]);
  }
  return mix(mix(corners[0], corners[1], quad.at.x), mix(corners[2], corners[3], quad.at.x), quad.at.y);
}

// Palette slot k's A at the texel of maturity `maturity` and morph factor `morph`, drawn from its
// nodes (R10.T1.c; decision-r10-t1c-client-scope §1.4): (1 − μ) times its own quad's bilinear mean
// of T_n at its vertices' maturities at n, plus μ times the parent's quad's of T_{n−1} at n − 1,
// with explicit ends, so that μ ≤ 0 draws the patch's field and μ ≥ 1 the parent's exactly, as the
// height, the shading normal and the horizon blend to the parent's (`texelClassAlbedo`). Each end
// reads its own quad's nodes alone; one call of each quad's albedo, so that a compiler that inlines
// every call takes one copy of each.
fn terrain_class_albedo(slot : u32, k : u32, maturity : TexelMaturity, morph : f32) -> vec3f {
  var own = vec3f(0.0);
  var parent = vec3f(0.0);
  if (!(morph >= 1.0)) {
    own = maturity_quad_albedo(slot, k, 0u, maturity.own);
  }
  if (morph > 0.0) {
    parent = maturity_quad_albedo(slot, k, 1u, maturity.parent);
  }
  if (!(morph > 0.0)) {
    return own;
  }
  if (morph >= 1.0) {
    return parent;
  }
  return (1.0 - morph) * own + morph * parent;
}

// Each of a texel's laws' A by their shares, the texel at `patch_uv` of `base` at the morph factor
// `morph`: law 0's, then each slot's, its law's or, where the slot is drawn from its maturity nodes,
// `terrain_class_albedo`'s (R10.T1.c); a slot of no share skipped before its flag or nodes are read,
// its A left 0. The texel's maturity quads are read once, at the first slot drawn from its nodes. A
// rebake's fade, `rebake_fade` from the bake in `rebake_slot`, mixes in its older bake's maturity
// (R10.T16.i): a second pass over its slot's classes drawn from their nodes, one call of each
// function in the source all the same.
fn terrain_albedos(
  base : u32,
  patch_uv : vec2f,
  morph : f32,
  rebake_slot : u32,
  rebake_fade : f32,
  shares : array<f32, TERRAIN_LAWS>,
) -> array<vec3f, TERRAIN_LAWS> {
  var albedos : array<vec3f, TERRAIN_LAWS>;
  albedos[0] = terrain_row(1u).xyz;
  // A rebake's fade mixes in its older bake's maturity (R10.T16.i): a second pass over its slot's
  // classes drawn from their nodes, one call of each function in the source all the same.
  let bakes = select(1u, 2u, TERRAIN_MIXES && rebake_fade > 0.0 && older_drawn_at(rebake_slot, patch_uv));
  for (var bake = 0u; bake < bakes; bake = bake + 1u) {
    let slot = select(base, rebake_slot, bake == 1u);
    var maturity : TexelMaturity;
    var gathered = false;
    for (var k = 0u; k < TERRAIN_CLASSES; k = k + 1u) {
      if (!(shares[k + 1u] > 0.0)) { continue; }
      // Every slot's A its law's under the lit probe's `terrain-no-maturity` form (`LIT_PROBE`).
      if (LIT_PROBE != 8u && class_drawn_from_nodes(slot, k)) {
        if (!gathered) {
          maturity = texel_maturity(slot, patch_uv, morph);
          gathered = true;
        }
        let albedo = terrain_class_albedo(slot, k, maturity, morph);
        albedos[k + 1u] = select(albedo, mix(albedos[k + 1u], albedo, rebake_fade), bake == 1u);
      } else if (bake == 0u) {
        albedos[k + 1u] = class_law(base, k).law.a;
      }
    }
  }
  return albedos;
}

// The most class sets a texel is shaded with: its own slot's, its parent's and its cells' ancestor's.
const MAX_CLASS_SETS : u32 = 3u;

// The class sets a lit texel is shaded with (lane fix-coast-class-map; `Instance.cells`), each of
// weight above 0, the weights summing to 1: its own slot's; its parent's by the morph factor μ where
// its instance takes `CLASS_MORPH` and the parent holds the ground there, as its heights, normals
// and maturity morph, so that a coast does not pop where the patch splits or merges; and its
// ancestor's of the field's cells' level, L − 6, by its fade c near the hand-over range where that
// ancestor holds the ground there, so that on either side of the switch the terrain draws the
// field's cells as the disc's class map does. The weights are (1 − c)(1 − μ), (1 − c) μ and c; one
// set of weight 1 where the instance takes neither, the texel then shaded as before, bit for bit.
struct ClassSets {
  count : u32,
  weight : array<f32, MAX_CLASS_SETS>,
  slot : array<u32, MAX_CLASS_SETS>,
  uv : array<vec2f, MAX_CLASS_SETS>,
  // Its patch's quad in cell coordinates (lane fix-jagged-biome-edges), 0 for none known.
  lattice : array<f32, MAX_CLASS_SETS>,
  shares : array<array<f32, TERRAIN_LAWS>, MAX_CLASS_SETS>,
  albedos : array<array<vec3f, TERRAIN_LAWS>, MAX_CLASS_SETS>,
}

// The class sets of the texel `in`, with `reference` law 0 alone (`shade_terrain`'s): their slots,
// places and weights, then each set's shares and A (`terrain_shares`, `terrain_albedos`), the own
// set's at its morph factor and rebake, another's at its own field. The own and the parent set's
// classes' edges are shaped on their patch's lattice (lane fix-jagged-biome-edges;
// `edge_shape_terrain`), the own patch's quad `quad_st` in cell coordinates and its parent's twice
// it; none where `quad_st` is 0, and never the ancestor's, the cells' set of the switch's fade.
fn class_sets(in : LitVertexOut, reference : bool, quad_st : f32) -> ClassSets {
  var sets : ClassSets;
  // The texel's body-fixed unit direction on R05's cube sphere, from its cell coordinates on its
  // face (`disc_place`'s), and a pixel's footprint there on the unit sphere, rad, as R07's disc takes
  // it (`bodyDisc.wgsl`'s `shade`): its angle at the camera times the texel's distance over a, over
  // the datum's μ held at EDGE_GRAZING_MU. From the fragment stage's own bindings alone: the slot
  // records are the vertex stage's.
  let axes = horizon_face(in.horizonFace);
  let edge_d =
    normalize(axes.centre + stToUv(in.horizonSt.x) * axes.u + stToUv(in.horizonSt.y) * axes.v);
  let pixel_rad = edge_pixel_rad(frame.viewport.y, frame.clipProjection[1][1]);
  let edge_mu = dot(normalize(in.datumNormal), -normalize(in.fromCameraBf));
  let footprint = edge_footprint(length(in.fromCameraBf) * draw.cameraBodyFixedM.w, pixel_rad, edge_mu);
  // The weight of its own and its parent's sets' shaped edges, the high half of its class sets'
  // flags (`terrainEdgeWeight`): 0, held out, for an instance given no class sets.
  let edge_weight = f32(in.cells.w >> 16u) / 65535.0;
  var c = 0.0;
  var mu = 0.0;
  var ancestor_uv = in.patchUv;
  if (!reference) {
    let fade = clamp(bitcast<f32>(in.cells.z), 0.0, 1.0);
    ancestor_uv = ancestorPatchUv(in.cells.y, in.patchUv);
    if (fade > 0.0 && in.cells.x != NO_PARENT_SLOT && survey_surveyed(in.cells.x, ancestor_uv * 64.0)) {
      c = fade;
    }
    if ((in.cells.w & CLASS_MORPH) != 0u && in.morph > 0.0 && parent_drawn_at(in.parent, in.patchUv)) {
      mu = min(in.morph, 1.0);
    }
  }
  let own = (1.0 - c) * (1.0 - mu);
  if (own > 0.0) {
    sets.weight[sets.count] = own;
    sets.slot[sets.count] = in.slot;
    sets.uv[sets.count] = in.patchUv;
    sets.lattice[sets.count] = quad_st;
    sets.count = sets.count + 1u;
  }
  if (mu > 0.0 && c < 1.0) {
    sets.weight[sets.count] = (1.0 - c) * mu;
    sets.slot[sets.count] = in.parent.x;
    sets.uv[sets.count] = parentPatchUv(in.parent.y, in.patchUv);
    sets.lattice[sets.count] = 2.0 * quad_st;
    sets.count = sets.count + 1u;
  }
  if (c > 0.0) {
    sets.weight[sets.count] = c;
    sets.slot[sets.count] = in.cells.x;
    sets.uv[sets.count] = ancestor_uv;
    // Unshaped: within the switch's fade the terrain draws the field's cells as R07's disc draws
    // them there, its edges held out (lane fix-jagged-biome-edges, part 2; `classEdgeWeight`).
    sets.lattice[sets.count] = 0.0;
    sets.count = sets.count + 1u;
  }
  for (var s = 0u; s < sets.count; s = s + 1u) {
    let own_set = sets.slot[s] == in.slot && all(sets.uv[s] == in.patchUv);
    if (reference) {
      sets.shares[s][0] = 1.0;
    } else {
      var at = terrain_shares(sets.slot[s], sets.uv[s]);
      // Each set on its own patch's lattice, a cell coordinate's step about π ÷ 2 rad.
      if (sets.lattice[s] > 0.0 && edge_weight > 0.0) {
        edge_shape_terrain(&at, sets.slot[s], edge_d, footprint, edge_lattice_rad(sets.lattice[s]), edge_weight);
      }
      sets.shares[s] = at.shares;
    }
    // Each law's A at the texel, its maturity's where a slot is drawn from its nodes (R10.T1.c); a
    // reference fragment's law 0 alone, its slots' shares being 0.
    sets.albedos[s] = terrain_albedos(
      sets.slot[s],
      sets.uv[s],
      select(0.0, in.morph, own_set),
      in.rebakeSlot,
      select(0.0, in.rebakeFade, own_set),
      sets.shares[s],
    );
  }
  return sets;
}

// The reflectance I/F of the class sets `sets` lit by one source (`terrain_reflectance`'s
// arguments): each set's by its weight.
fn class_sets_reflectance(
  sets : ptr<function, ClassSets>,
  h : f32,
  mu0 : f32,
  mu : f32,
  alpha : f32,
  source_radius : f32,
) -> vec3f {
  var reflectance = vec3f(0.0);
  for (var s = 0u; s < (*sets).count; s = s + 1u) {
    reflectance = reflectance + (*sets).weight[s] * terrain_reflectance(
      (*sets).shares[s], (*sets).albedos[s], (*sets).slot[s], h, mu0, mu, alpha, source_radius
    );
  }
  return reflectance;
}

// The reflectance I/F of a texel's laws by their shares lit by one source of irradiance factor
// `h` (`litBody.wgsl`'s `lit_disc_term`), each law's A from `albedos` (`terrain_albedos`) and its f
// and L(α) from its own row, a zero share skipped (`bodyDisc.wgsl`'s `surface_reflectance`).
fn terrain_reflectance(
  shares : array<f32, TERRAIN_LAWS>,
  albedos : array<vec3f, TERRAIN_LAWS>,
  slot : u32,
  h : f32,
  mu0 : f32,
  mu : f32,
  alpha : f32,
  source_radius : f32,
) -> vec3f {
  var reflectance = vec3f(0.0);
  for (var m = 0u; m < TERRAIN_LAWS; m = m + 1u) {
    let share = shares[m];
    if (!(share > 0.0)) {
      continue;
    }
    let law = terrain_law(slot, m);
    let row = phase_row(law.table_row, alpha);
    let disc_term = lit_disc_term(row.a, h, mu0, mu, source_radius);
    reflectance = reflectance + share * albedos[m] * row.rgb * disc_term;
  }
  return reflectance;
}

// One annulus set of star j and channel c (0 r, 1 g, 2 b).
fn terrain_annuli(j : u32, c : u32, count : u32) -> DiscAnnuli {
  let first = FIRST_TERRAIN_LIGHT_ROW + j * TERRAIN_LIGHT_ROWS_EACH + 2u + 2u * c;
  var annuli : DiscAnnuli;
  annuli.outer = terrain_row(first);
  annuli.flux = terrain_row(first + 1u);
  annuli.count = count;
  return annuli;
}

// The light a texel reflects towards the camera, pre-exposed, and whether any star lights it.
struct TerrainShaded {
  radiance : vec3f,
  lit : bool,
}

// Where a texel is lit (R10.T15.b.2): its place from the body's centre ÷ a, its datum's unit normal
// ν, both body-fixed, and its geodetic height, metres; its own (`own_shade_place`), or, near a
// hand-over that fades the terrain's own detail, mixed from the disc's point along its ray
// (`terrainLitShade.wgsl`'s `disc_place`).
struct ShadePlace {
  place : vec3f,
  datum : vec3f,
  heightM : f32,
}

// The texel's own place to be lit at: its place, its datum's normal and its height.
fn own_shade_place(in : LitVertexOut) -> ShadePlace {
  return ShadePlace(
    (in.fromCameraBf + draw.cameraBodyFixedM.xyz) * draw.cameraBodyFixedM.w,
    normalize(in.datumNormal),
    in.heightM,
  );
}

// The radiance of the texel `in` with the terrain's normal `terrain_normal`, both body-fixed, lit at
// `at`; with `reference`, a skirt's or a fin's in the reference surface's appearance (R10.T10.c):
// law 0 alone under `terrain_normal`, the datum's, seen from either side, with no decoration and no
// horizon map. A skirt's lip (`skirt_lip`) is shaded as the grid, with `reference` false.
// `decorated` takes R11's decoration (`terrain_decoration`; R11.T2.b) where `reference` is false:
// the terrain's own fragments; a rock and a pebble, shaded by their material alone (R11 Design note
// 3), take none, by this identity path rather than the reference's. `cascade_lit` is the shadow
// cascades' lit fraction c′ of star 0's direct light (R10.T9.b), 1 for a reference fragment and
// where no cascades were drawn.
fn shade_terrain(
  in : LitVertexOut,
  terrain_normal : vec3f,
  reference : bool,
  decorated : bool,
  cascade_lit : f32,
  at : ShadePlace,
  quad_st : f32,
) -> TerrainShaded {
  var out : TerrainShaded;
  out.radiance = vec3f(0.0);
  out.lit = false;
  // The texel from the body's centre ÷ a.
  let q = at.place;
  let ray = normalize(in.fromCameraBf);
  let facing = dot(terrain_normal, -ray);
  // A texel the eye sees on a shading normal that faces away from it takes μ at its grazing limit,
  // 0, where it drew black (fix-black-edges-reverse, the owner's black at the terrain's edges as
  // the camera backed away from the ground): a normal tile is finer than the mesh it shades, and a
  // morph blends a patch's normal and its mesh towards its parent's apart, so that at a grazing look
  // along a silhouette a texel the triangle shows can face away on its normal. Every texel whose
  // normal faces the eye is as before, bit for bit, and the reference surface's skirts and fins take
  // |μ| as before (μ below, after the decoration's normal).
  if (reference && abs(facing) <= 0.0) {
    return out;
  }
  let counts = terrain_row(0u);
  let misc = terrain_row(2u);
  // No annuli under the lit probe's eclipse form (`surfaceLighting.wgsl`'s `LIT_PROBE`).
  let annulus_count = select(u32(counts.w), 0u, LIT_PROBE == 3u);
  var sets = class_sets(in, reference, quad_st);
  // R11's decoration (R11.T2.b), its one call, over the texel's class sets; its own texel where it
  // draws none, the plain module's and the reference's, whose μ is then the terrain normal's, bit
  // for bit.
  var decoration = TerrainDecoration(vec3f(1.0), terrain_normal);
  if (decorated && !reference) {
    decoration = terrain_decoration(in, &sets, terrain_normal);
    // A decorated normal turned from the camera, at a grazing view, is shaded by the terrain's,
    // so that its detail takes no texel the terrain's normal shows to the grazing limit.
    if (!(dot(decoration.normal, -ray) > 0.0)) {
      decoration.normal = terrain_normal;
    }
  }
  let normal = decoration.normal;
  let decorated_facing = dot(normal, -ray);
  let mu = select(max(decorated_facing, 0.0), abs(decorated_facing), reference);
  // The texel's mean A, for R08's sky light on the Lambert share's flat term: each set's by its
  // weight.
  var mean_a = vec3f(0.0);
  for (var s = 0u; s < sets.count; s = s + 1u) {
    var set_a = vec3f(0.0);
    for (var m = 0u; m < TERRAIN_LAWS; m = m + 1u) {
      if (sets.shares[s][m] > 0.0) {
        set_a = set_a + sets.shares[s][m] * sets.albedos[s][m];
      }
    }
    mean_a = mean_a + sets.weight[s] * set_a;
  }
  mean_a = mean_a * decoration.albedo;
  // R08's lookups: the texel's geodetic latitude and north from the datum's normal, its height.
  let nu = at.datum;
  let local = local_frame(nu, BODY_POLE);
  let height = at.heightM;
  // R08's sky irradiance is a horizontal surface's; a texel tilted by β from the datum sees
  // (1 + cos β) ÷ 2 of an isotropic sky (Bruneton 2017's `GetSunAndSkyIrradiance`, its
  // `(1 + dot(normal, point) ÷ r) ÷ 2`; R08's note on a tilted surface makes it the caller's),
  // and R11's clouds multiply into the hook.
  let sky_factor = terrain_sky_factor(q) * (0.5 * (1.0 + dot(normal, nu)));
  let lights = min(u32(counts.x), MAX_TERRAIN_LIGHTS);
  let occluders = min(u32(counts.y), MAX_TERRAIN_OCCLUDERS);
  for (var j = 0u; j < lights; j = j + 1u) {
    let place = terrain_row(FIRST_TERRAIN_LIGHT_ROW + j * TERRAIN_LIGHT_ROWS_EACH);
    let light = terrain_row(FIRST_TERRAIN_LIGHT_ROW + j * TERRAIN_LIGHT_ROWS_EACH + 1u);
    let to_star = place.xyz * place.w - q;
    let distance = length(to_star);
    let towards = to_star / distance;
    let mu0 = dot(normal, towards);
    let mu_datum = dot(nu, towards);
    // The sky's light at the star's cosine against the datum, before the horizon's `continue`, so
    // that a star just set still lights the twilight ground (`bodyDisc.wgsl`).
    let sky = atmosphere_sky_irradiance(height, mu_datum, local.latitude, j) * sky_factor;
    // The horizon term on the terrain's normal, above the local horizon of the patch's horizon map
    // towards the star (R10.T8.b), its elevations by the share of the terrain's own detail
    // (R10.T15.b.2).
    let phi = angle_between(normal, towards);
    var local_horizon = 0.0;
    // Not under the lit probe's `terrain-no-horizon` form (`surfaceLighting.wgsl`'s `LIT_PROBE`).
    if (!reference && LIT_PROBE != 7u) {
      local_horizon = terrain_horizon(
        in.slot, in.parent, in.horizonFace, in.horizonSt, in.patchUv, in.morph, nu, towards, phi,
        misc.z
      );
    }
    let star_distance_radii = terrain_star_distance_radii(distance, light.w);
    let horizon = sphere_irradiance(star_distance_radii, phi, local_horizon);
    if (horizon <= 0.0 && !any(sky > vec3f(0.0))) {
      continue;
    }
    let star_radius = angular_radius(light.w, distance);
    var visible = vec3f(1.0);
    for (var k = 0u; k < occluders; k = k + 1u) {
      let occluder = terrain_row(FIRST_TERRAIN_OCCLUDER_ROW + k);
      let to_occluder = occluder.xyz - q;
      let occluder_distance = length(to_occluder);
      if (occluder_distance >= distance) {
        continue;
      }
      if (occluder_distance <= occluder.w) {
        visible = vec3f(0.0);
        break;
      }
      let occluder_radius = angular_radius(occluder.w, occluder_distance);
      let along = to_occluder / occluder_distance;
      let separation = angle_between(along, towards);
      for (var c = 0u; c < 3u; c = c + 1u) {
        let kept = eclipse_visible(
          star_radius,
          terrain_annuli(j, c, annulus_count),
          occluder_radius,
          separation,
        );
        visible[c] = visible[c] - (1.0 - kept);
      }
    }
    visible = max(visible, vec3f(0.0));
    // The sky light shares the texel's eclipse, as an umbra's air does; the terrain's and the
    // ring's shadows fall on the direct sun alone (Design note 11).
    out.radiance = out.radiance + light.xyz * misc.y * mean_a * sky * visible;
    if (horizon <= 0.0) {
      continue;
    }
    var shadowed = terrain_shadow_factor(q) * terrain_ring_shadow(q, towards);
    if (j == 0u) {
      // The map's share at the cut R07's term used, the nearer of the horizon and the element's
      // own plane (decision-r10-t8b §2), and the cascades by the minimum beside it.
      let m = disc_visible_fraction(star_distance_radii, clamp(phi + max(local_horizon, 0.0), 0.0, LIT_PI));
      shadowed = shadowed * terrain_cascade_term(m, cascade_lit);
    }
    // The direct term only where some channel is neither eclipsed nor shadowed (R08.T9.b's exact
    // cut): elsewhere its product is 0 and the reflectance and the air's lookup are not formed, the
    // sum unchanged to the bit. A loop of at most one pass, not an `if`, as the composite's reads
    // are (`composite.wgsl`): SwiftShader, the checks' adapter, runs both sides of a branch under
    // its lanes' mask, and a loop only while a lane is in it.
    for (var direct = any((visible > vec3f(0.0)) & (shadowed > vec3f(0.0))); direct; direct = false) {
      let alpha = angle_between(towards, -ray);
      let reflectance =
        class_sets_reflectance(&sets, horizon, mu0, mu, alpha, star_radius) * decoration.albedo;
      let transmitted = atmosphere_sun_transmittance(
        height, mu_datum, local.latitude, local_azimuth(local, towards), j
      );
      out.radiance = out.radiance + light.xyz * misc.y * reflectance * visible * transmitted * shadowed;
    }
    out.lit = out.lit || (horizon > TERRAIN_LIT_IRRADIANCE && any(visible > vec3f(TERRAIN_LIT_IRRADIANCE)));
  }
  // Planetshine (R07's Design note 7), as R07's disc takes it: each lit neighbour a uniform sphere,
  // its direct term through R08's three-node rule over its disc and its sky term at its own
  // cosine, both at light slot 0, never shadowed; it lights the night side, which stays unlit for
  // the meter. Its disc is cut by the datum's tangent plane as a star's is on the smooth figure
  // (`element_horizon` at a horizon of 0, η = φ_ν − φ, the texel's own plane where it hides more),
  // so that the body's curvature sets its terminator; the disc takes the same cut (R10.T10.g).
  let secondaries = min(u32(counts.z), MAX_TERRAIN_SECONDARIES);
  for (var j = 0u; j < secondaries; j = j + 1u) {
    let place = terrain_row(FIRST_TERRAIN_SECONDARY_ROW + j * TERRAIN_SECONDARY_ROWS_EACH);
    let source = terrain_row(FIRST_TERRAIN_SECONDARY_ROW + j * TERRAIN_SECONDARY_ROWS_EACH + 1u);
    let to_source = place.xyz * place.w - q;
    let distance = length(to_source);
    let towards = to_source / distance;
    let mu0 = dot(normal, towards);
    let mu_datum = dot(nu, towards);
    let near = place.w / distance;
    let sky = atmosphere_sky_irradiance(height, mu_datum, local.latitude, 0u) * sky_factor;
    out.radiance = out.radiance + source.xyz * (near * near) * misc.y * mean_a * sky;
    let cut = max(angle_between(nu, towards) - angle_between(normal, towards), 0.0);
    let irradiance = planetshine_irradiance(to_source, source.w, place.w, normal, cut);
    if (irradiance <= 0.0) {
      continue;
    }
    let alpha = angle_between(towards, -ray);
    let source_radius = angular_radius(source.w, distance);
    let reflectance =
      class_sets_reflectance(&sets, irradiance, mu0, mu, alpha, source_radius) * decoration.albedo;
    let transmitted = atmosphere_source_transmittance(
      height, mu_datum, local.latitude, local_azimuth(local, towards), source_radius, 0u
    );
    out.radiance = out.radiance + source.xyz * misc.y * reflectance * transmitted;
  }
  return out;
}
