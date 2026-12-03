// R11's decoration on the terrain (plan R11, R11.T2.b; Design notes 2, 3 and 21): R10's
// `terrain_decoration` hook filled, in place of `terrainLit.wgsl`'s, which returns its texel's own,
// by a lit form that draws decoration (`terrainDecoration.ts`' `decoratedMaterialSpec`). Composed
// with the decoration library (`decoration.wgsl`) and the detail textures' projection
// (`detailTextures.wgsl`) after the lit terrain's source, its `Draw` holding the body's row and its
// materials' table (`DECORATION_UNIFORMS`), its fragment stage reading the slot records.
//
// - **The texel's lattice.** Its patch's key (face, level, i, j) is its slot record's: the level from
//   the vertex step 2⁻⁽ⁿ⁺⁶⁾'s exponent, (i, j) from the centre (s₀, t₀) = ((i + ½), (j + ½)) ÷ 2ⁿ,
//   exact in `f32` to level 23, past every finest level (19 on an Earth); its place in it the
//   fragment's `patchUv`, never a world-space `f32` position (Design note 3). Its cells' widths are
//   `decoration_cell_m` at the fragment's face coordinates (s, t), which vary smoothly.
// - **Its materials.** Each class set's palette slot k names a material of the body's table, five
//   bits a slot in its slot record's two pad words (`decorationSlotWords`), 31 for none; each entry
//   of the table its form's class code, its detail set's layer where one is drawn, and that layer's
//   hue axis. The lattice's mix is each material's class's (`decoration_class`) by its set's weight
//   and its share; the detail sets' deviations are each drawn layer's, by the same weights.
// - **Its ripples** are its own slot's, the record's second pad word's high bits (`rippleOf`'s
//   (p, q, n)), none in a calm or on an airless body.
// - **Past the reach** of its coarsest octave, where it spans a pixel or less, the hook returns its
//   inputs, bit for bit, as it does where the frame may draw no decoration (`decorationBody.w` 0,
//   the frame-rate floor's step): orbit and disc frames are the plain module's, and the far ground
//   pays for nothing but the test.
// - **The detail sets** are sampled by the triplanar projection (`detail_triplanar`) of the body's
//   lattice at its decoration level, a tile a cell (`detailTileM`), each sample's mip the pixel's
//   footprint over a texel, its offsets the body's; their slopes add to the lattice's, their albedo
//   and hue deviations, by each layer's hue axis, multiply its albedo factor, both by the coarsest
//   octave's fade, so that the sets fade out with the lattice at its reach.
// - **The normal** is the shading normal perturbed by the summed slope along the face grid's axes
//   turned into its plane (`decoration_normal`), zero-mean about it.

// The decoration's bindings beside the lit material's (`terrainMaterial.ts`' `TERRAIN_LIT_BINDINGS`):
// the body's detail sets, every layer a material's, and their repeating, linear sampler.
@group(2) @binding(31) var decoration_sets : texture_2d_array<f32>;
@group(2) @binding(32) var decoration_sampler : sampler;

// A slot's material index for none (`terrainDecoration.ts`' `NO_DECORATION_MATERIAL`).
const DECORATION_NO_MATERIAL : u32 = 31u;

// A detail set's side, texels (`detailTextureBake.ts`' `DETAIL_TEXELS`).
const DECORATION_DETAIL_TEXELS : f32 = 256.0;

// One entry of the body's materials' table: its form's class code, its detail set's layer, −1 where
// none is drawn yet, and that layer's hue axis per display channel (r, g, b).
struct DecorationMaterial {
  code : u32,
  layer : i32,
  hue : vec3f,
}

// Entry `index` (below 32) of the table: xyz its hue axis, w the code plus 16 times the layer plus 1
// (`packDecorationMaterials`), each an `f32`'s whole number.
fn decoration_material(index : u32) -> DecorationMaterial {
  let column = index & 3u;
  var e : vec4f;
  switch (index >> 2u) {
    case 0u: { e = draw.decorationMaterials0[column]; }
    case 1u: { e = draw.decorationMaterials1[column]; }
    case 2u: { e = draw.decorationMaterials2[column]; }
    case 3u: { e = draw.decorationMaterials3[column]; }
    case 4u: { e = draw.decorationMaterials4[column]; }
    case 5u: { e = draw.decorationMaterials5[column]; }
    case 6u: { e = draw.decorationMaterials6[column]; }
    default: { e = draw.decorationMaterials7[column]; }
  }
  let word = u32(max(e.w, 0.0));
  return DecorationMaterial(word & 15u, i32(word >> 4u) - 1, e.xyz);
}

// Palette slot k's material index in a slot record's pad words: slots 0 to 5 in the first's bits
// 0 to 29, slots 6 and 7 in the second's bits 0 to 9, five bits each.
fn decoration_material_index(words : vec2u, k : u32) -> u32 {
  if (k < 6u) {
    return (words.x >> (5u * k)) & 31u;
  }
  return (words.y >> (5u * (k - 6u))) & 31u;
}

// The ripples of a slot record's pad words: the second's bits 10 to 14 p + 8, 15 to 19 q + 8, and
// 20 to 27 n, 0 for none.
fn decoration_ripple_words(words : vec2u) -> vec3i {
  let w = words.y >> 10u;
  return vec3i(i32(w & 31u) - 8, i32((w >> 5u) & 31u) - 8, i32((w >> 10u) & 255u));
}

// The patch key (face, level, i, j) of slot record `rec` on `face`: the level from the vertex step's
// exponent, (i, j) from its centre, each exact (the module's remarks).
fn decoration_key(rec : SlotRecord, face : u32) -> vec4u {
  let level = 121u - ((bitcast<u32>(rec.step) >> 23u) & 0xffu);
  let side = f32(1u << level);
  return vec4u(face, level, u32(rec.s0 * side), u32(rec.t0 * side));
}

// `axis` turned into the plane of unit `n`, unit length.
fn decoration_in_plane(axis : vec3f, n : vec3f) -> vec3f {
  return normalize(axis - n * dot(axis, n));
}

fn terrain_decoration(in : LitVertexOut, sets : ptr<function, ClassSets>, normal : vec3f) -> TerrainDecoration {
  let undecorated = TerrainDecoration(vec3f(1.0), normal);
  let body = DecorationBody(
    draw.decorationBody.x | (draw.decorationBody.y << 16u), draw.decorationBody.z, draw.decorationScars
  );
  let px_per_rad = draw.decorationView.x;
  let distance_m = length(in.fromCameraBf);
  let cell_m = decoration_cell_m(in.horizonSt, draw.decorationView.y, body.level);
  let mean_cell = sqrt(cell_m.x * cell_m.y);
  // The coarsest octave's fade, the last to fade out: past it, the inputs, bit for bit.
  let reach = decoration_fade(mean_cell, distance_m, px_per_rad);
  if (draw.decorationBody.w == 0u || !(reach > 0.0)) {
    return undecorated;
  }
  let key = decoration_key(slots[in.slot], in.horizonFace);
  let axes = horizon_face(in.horizonFace);
  let datum = normalize(in.datumNormal);
  // The shading normal's parts along the face's x and y and the ground's up, by which the detail
  // sets' planes are weighed.
  let along = vec3f(
    dot(normal, decoration_in_plane(axes.u, datum)),
    dot(normal, decoration_in_plane(axes.v, datum)),
    dot(normal, datum),
  );
  let place = decoration_place(key, in.patchUv, body.level);
  let projection = DetailProjection(
    1u,
    draw.decorationOffsets,
    in.heightM / mean_cell,
    log2(distance_m * DECORATION_DETAIL_TEXELS / (px_per_rad * mean_cell)),
  );
  var blend = DecorationMix(0.0, 0.0, 0.0, 0.0);
  var detail_slope = vec2f(0.0);
  var detail_albedo = vec3f(0.0);
  for (var s = 0u; s < (*sets).count; s = s + 1u) {
    let words = slots[(*sets).slot[s]].pad;
    for (var k = 0u; k < TERRAIN_CLASSES; k = k + 1u) {
      let share = (*sets).weight[s] * (*sets).shares[s][k + 1u];
      if (!(share > 0.0)) {
        continue;
      }
      let index = decoration_material_index(words, k);
      if (index == DECORATION_NO_MATERIAL) {
        continue;
      }
      let material = decoration_material(index);
      let class_mix = decoration_class(material.code);
      blend.roughness = blend.roughness + share * class_mix.roughness;
      blend.albedo = blend.albedo + share * class_mix.albedo;
      blend.ripples = blend.ripples + share * class_mix.ripples;
      blend.scars = blend.scars + share * class_mix.scars;
      if (material.layer >= 0) {
        let deviation = detail_triplanar(
          decoration_sets, decoration_sampler, material.layer, place, projection, along
        );
        detail_slope = detail_slope + share * deviation.xy;
        detail_albedo = detail_albedo + share * (vec3f(deviation.z) + deviation.w * material.hue);
      }
    }
  }
  let ripple = decoration_ripple_words(slots[in.slot].pad);
  let texel = decorate(body, key, in.patchUv, cell_m, distance_m, px_per_rad, blend, ripple);
  let slope = texel.slope + reach * detail_slope;
  let albedo = max(texel.albedo * (vec3f(1.0) + reach * detail_albedo), vec3f(0.0));
  let perturbed = decoration_normal(
    normal, decoration_in_plane(axes.u, normal), decoration_in_plane(axes.v, normal), slope
  );
  return TerrainDecoration(albedo, perturbed);
}
