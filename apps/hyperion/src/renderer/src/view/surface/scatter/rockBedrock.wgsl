// The authoritative rocks' Bedrock set on the high setting (plan R11, R11.T4.b; Design notes 3 and
// 21): `rock.wgsl`'s `rock_takes_bedrock` and the lit terrain's decoration hook, filled in a rock's
// high forms (`rockMaterial.ts`' `rockLitMaterialSpec(true)` and `rockResolveMaterialSpec(true)`),
// composed with the decoration library and the detail textures' projection after the lit terrain's
// source, as a decorated terrain form is (`terrainDecoration.ts`' `decoratedMaterialSpec`), its
// `Draw` holding the body's row and table and the rocks' own table (`ROCK_BEDROCK_UNIFORMS`).
//
// - **Its set.** A rock takes the (`Bedrock`, entry) layer of its axis's dominant palette slot's
//   entry: the slot of the largest share among its class sets at its axis (the ground's own, shaped
//   at its edges as the ground is), its material's index in the body's table, and the rocks' table's
//   entry at that index, the layer of `Bedrock` of that material's entry and its hue axis
//   (`packRockBedrock`). A slot of no material, or an entry of no Bedrock layer yet, draws none: the
//   rock as on low.
// - **Its own decoration stays off** (Design note 3): no lattice octave, no scar and no ripple; the
//   set alone, faded out with the lattice's coarsest octave at its reach, as the ground's sets are,
//   and none where the frame may draw no decoration (`decorationBody.w` 0).
// - **Where it is sampled**: on the body's lattice at its decoration level, as the ground's sets
//   are, at the fragment's place in its patch: its rock's axis's place there and its offset from
//   the rock's base along the face's axes in the patch's cells, never a world-space `f32` position;
//   its height above the datum in the level's cells, by which the side planes are read; its planes
//   weighed by the rock's shading normal against the face's axes and the datum's normal.
// - **The normal** is the rock's shading normal less the set's slopes along the face's axes, each
//   axis turned into the facet's plane by its projection, unnormalised, so that a facet facing a
//   face axis takes no slope along it.

// The fragment's offset from its rock's base centre, body-fixed m, held by `rock_takes_bedrock` for
// the hook, which the lit terrain's shading calls with the lit input alone.
var<private> rock_bedrock_from_base : vec3f;

// `Bedrock`'s class code (`MaterialClass`).
const ROCK_BEDROCK_CODE : u32 = 0u;

fn rock_takes_bedrock(in : RockVertexOut) -> bool {
  rock_bedrock_from_base = in.fromBaseM;
  return true;
}

// Entry `index` (below 32) of the rocks' table (`packRockBedrock`): the `Bedrock` layer of the body's
// table's entry `index`'s palette entry, as `decoration_material` reads the body's table.
fn rock_bedrock_material(index : u32) -> DecorationMaterial {
  let column = index & 3u;
  var e : vec4f;
  switch (index >> 2u) {
    case 0u: { e = draw.rockBedrock0[column]; }
    case 1u: { e = draw.rockBedrock1[column]; }
    case 2u: { e = draw.rockBedrock2[column]; }
    case 3u: { e = draw.rockBedrock3[column]; }
    case 4u: { e = draw.rockBedrock4[column]; }
    case 5u: { e = draw.rockBedrock5[column]; }
    case 6u: { e = draw.rockBedrock6[column]; }
    default: { e = draw.rockBedrock7[column]; }
  }
  let word = u32(max(e.w, 0.0));
  return DecorationMaterial(word & 15u, i32(word >> 4u) - 1, e.xyz);
}

// `axis` less its part along the unit `n`: its projection into the plane of `n`, unnormalised.
fn rock_bedrock_projected(axis : vec3f, n : vec3f) -> vec3f {
  return axis - n * dot(axis, n);
}

fn terrain_decoration(in : LitVertexOut, sets : ptr<function, ClassSets>, normal : vec3f) -> TerrainDecoration {
  let undecorated = TerrainDecoration(vec3f(1.0), normal);
  // The dominant palette slot at the rock's axis, over its class sets.
  var best = 0.0;
  var index = DECORATION_NO_MATERIAL;
  for (var s = 0u; s < (*sets).count; s = s + 1u) {
    let words = slots[(*sets).slot[s]].pad;
    for (var k = 0u; k < TERRAIN_CLASSES; k = k + 1u) {
      let share = (*sets).weight[s] * (*sets).shares[s][k + 1u];
      if (share > best) {
        best = share;
        index = decoration_material_index(words, k);
      }
    }
  }
  if (draw.decorationBody.w == 0u || index == DECORATION_NO_MATERIAL) {
    return undecorated;
  }
  let material = rock_bedrock_material(index);
  if (material.layer < 0 || material.code != ROCK_BEDROCK_CODE) {
    return undecorated;
  }
  let level = draw.decorationBody.z;
  let px_per_rad = draw.decorationView.x;
  let distance_m = length(in.fromCameraBf);
  let cell_m = decoration_cell_m(in.horizonSt, draw.decorationView.y, level);
  let mean_cell = sqrt(cell_m.x * cell_m.y);
  let reach = decoration_fade(mean_cell, distance_m, px_per_rad);
  if (!(reach > 0.0)) {
    return undecorated;
  }
  let key = decoration_key(slots[in.slot], in.horizonFace);
  let axes = horizon_face(in.horizonFace);
  let datum = normalize(in.datumNormal);
  let face_x = decoration_in_plane(axes.u, datum);
  let face_y = decoration_in_plane(axes.v, datum);
  // The fragment's place in its patch: its rock's axis's, and its offset along the face's axes in
  // the patch's cells, the patch's side its level's cell.
  let patch_m = decoration_cell_m(in.horizonSt, draw.decorationView.y, key.y);
  let uv = in.patchUv + vec2f(
    dot(rock_bedrock_from_base, face_x) / patch_m.x, dot(rock_bedrock_from_base, face_y) / patch_m.y
  );
  let along = vec3f(dot(normal, face_x), dot(normal, face_y), dot(normal, datum));
  // A place off the patch's low edges is taken from the cell below, in signed whole cells.
  let shift = select(0u, level - key.y, level >= key.y);
  let scaled = uv * f32(1u << shift);
  let whole = floor(scaled);
  var place : DecorationPlace;
  if (level >= key.y) {
    place.cell = vec2u(
      u32(i32(key.z << shift) + i32(whole.x)), u32(i32(key.w << shift) + i32(whole.y))
    );
    place.frac = scaled - whole;
  } else {
    place = decoration_place(key, clamp(uv, vec2f(0.0), vec2f(1.0)), level);
  }
  let projection = DetailProjection(
    1u,
    draw.decorationOffsets,
    in.heightM / mean_cell,
    log2(distance_m * DECORATION_DETAIL_TEXELS / (px_per_rad * mean_cell)),
  );
  let deviation = detail_triplanar(
    decoration_sets, decoration_sampler, material.layer, place, projection, along
  );
  let slope = reach * deviation.xy;
  let albedo = max(vec3f(1.0) + reach * (vec3f(deviation.z) + deviation.w * material.hue), vec3f(0.0));
  let perturbed = normalize(
    normal - slope.x * rock_bedrock_projected(face_x, normal) - slope.y * rock_bedrock_projected(face_y, normal)
  );
  return TerrainDecoration(albedo, perturbed);
}
