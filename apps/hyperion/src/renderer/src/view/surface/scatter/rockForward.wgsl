// The authoritative rocks' forward entry points (plan R11, T4.b; `rock.wgsl`): each vertex placed by
// `rock_vertex`, each fragment shaded by `rock_fragment` with its geometric normal from its place's
// fine screen derivatives, oriented to the side of the rock's own outward normal: a rock is a closed
// body, whose facets below the datum's horizon face down, so that the datum's side, a heightfield's,
// would turn them inward and the receiver's offset into the rock (R11.T4.b).

@vertex
fn vertexMain(@location(0) local : vec3f, @builtin(instance_index) entry : u32) -> RockVertexOut {
  return rock_vertex(local, entry);
}

@fragment
fn fragmentMain(in : RockVertexOut) -> @location(0) vec4f {
  let geometric = cascade_geometric_normal(
    dpdxFine(in.fromCameraBf), dpdyFine(in.fromCameraBf), normalize(in.normal)
  );
  return rock_fragment(in, geometric);
}
