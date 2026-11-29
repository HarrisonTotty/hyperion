# Plan R02: Real-Scale Foundations and the Wireframe `VIEW`

- **Milestone:** Rendering milestone RM1 (R01–R04: a wireframe view at real scale, and the
  determinism checks).
- **Depends on:** [R01 Graphics platform and the engine adapter](01-graphics-platform-and-engine.md)
  for everything drawn; [R03 The scene subscription and bulk
  transport](03-scene-subscription-and-transport.md) for generated scenes (R02.T17 only). Built
  galaxy plans read: 01 (`coords`, `time`), 03 (`galaxy::frame`, the precedent of the body rule), 04
  (the request envelope), 05 (the general spatial view and its guide edits), 06 (the stellar brief
  on range rows, P06.T33–T34), 14 (bodies, orbits, `hill_radius`, `system_bodies`). Not yet built
  and asked for: galaxy plan 14's rotation and body-fixed frame
  ([P14.T14.c](../galaxy-generation/14-planetary-systems.md)).
- **Brainstorm sections covered** (by heading, in [the rendering
  brainstorm](../../brainstorming/rendering-and-planets.md)): [Real-scale
  foundations](../../brainstorming/rendering-and-planets.md#real-scale-foundations) in full — "The
  floating origin is already in the simulation" (the position types, differencing, per-patch
  origins, the rotation-only view matrix and frame changes, but not the retarded evaluation, which
  is R03's), "Depth: reversed-Z, and no logarithmic depth", and "Luminance in physical units, and an
  exposure model" up to the full-screen pass; [The view before the
  planets](../../brainstorming/rendering-and-planets.md#the-view-before-the-planets); the wireframe
  half of [Two styles of one
  renderer](../../brainstorming/rendering-and-planets.md#two-styles-of-one-renderer) (not terrain,
  which is R10's); [The free camera](../../brainstorming/rendering-and-planets.md#the-free-camera)
  for local views (the main screen's commanded camera is R07's); [What the guide must
  gain](../../brainstorming/rendering-and-planets.md#what-the-guide-must-gain), all nine items as
  drafts for the owner; [Accessibility, which a canvas
  threatens](../../brainstorming/rendering-and-planets.md#accessibility-which-a-canvas-threatens);
  the `view/` bullet of [Runtime and code
  shape](../../brainstorming/rendering-and-planets.md#runtime-and-code-shape); the "Projection and
  camera", "Precision, as arithmetic", "Exposure and photometry", "The precision scene" and "The
  frame-change scene" items of [Testing](../../brainstorming/rendering-and-planets.md#testing); the
  second half of step 1 of [Suggested order of
  attack](../../brainstorming/rendering-and-planets.md#suggested-order-of-attack). From the
  single-player brainstorm, [The view
  outside](../../brainstorming/single-player-experience.md#the-view-outside) and the "The view" item
  of its [Testing](../../brainstorming/single-player-experience.md#testing).

## Goal

When this plan is done, the bridge client has a `VIEW` display that draws the surroundings as a
wireframe, in perspective, at real scale, from a free camera with seat, chase and free presets.
Bodies are graticule spheres true to scale, rings are their ellipses, orbits are drawn on request,
craft are vector hulls with their hidden lines removed, and stars are sprites at their true apparent
magnitudes, exposed through a photometric exposure model shown as an instrument. Every position
reaches the GPU as an `f64` difference from the camera narrowed to `f32`, through a rotation-only
view matrix and a reversed-Z, `depth32float`, infinite-far projection; frame changes, the camera's
own body frames included, rebase in one operation and are continuous to a millimetre and a pixel.
Two kept scenes, the precision scene and the frame-change scene, prove this by test and by hand. The
simulation has a body-fixed position type and a body-frame selection rule that later plans reuse,
the shared vector and frame code has left `spatial/`, and the nine guide items are drafted for the
owner. Stars come from the range query's rows until R06's sky; bodies come from kept scenes, and
from R03's scene once it lands.

## Scope and non-goals

In scope:

- The simulation's `coords::BodyFixedPosition`, `BodyFixedVector` and `BodyFixedRotation`, and a
  body-frame selection rule beside `galaxy::frame`.
- An optional absolute V magnitude on the stellar brief of range rows, as a named ask of galaxy plan
  06, built here if it has not landed.
- The client's `view/` directory: position types mirroring the simulation's, camera-relative
  differencing and narrowing, the per-patch origin convention, the camera, its projection and
  rotation-only view matrix, the depth policy and transparent-layer ordering, frame selection and
  rebasing, the camera presets and free flight, photometry, exposure and the per-sprite tone curve,
  the engine-agnostic view scene, the wireframe style's geometry and draw list, and its WGSL shaders
  submitted through R01's adapter.
- The `VIEW` display: canvas, DOM list, label block, exposure instrument, camera controls,
  `prefers-reduced-motion`.
- The interim star field from range rows, labelled as such.
- The kept precision and frame-change scenes, their automatic tests and their by-hand records.
- Drafts of all nine items of "What the guide must gain" and their nomenclature entries.
- The move of `vec3`, `frame` and the direction conventions out of `spatial/`.
- The wireframe's own low setting and its benchmark at 1080p on the development machine (RTX 3080)
  and, by the owner, on the UHD 620.

Non-goals:

- The platform switches, the engine adapter, one canvas context per view, lazy loading, the
  WGSL-only guard and the SwiftShader harness: all R01's. This plan submits through them.
- The scene subscription, extrapolation by time and rate, camera reports, retarded and apparent
  positions within a system, and binary frames: R03's. This plan draws what it is given.
- The photorealistic style, the style switch, the full-screen AgX pass, histogram metering, bloom, a
  second view's budget and the main screen's commanded camera: R07's. The view's style type has only
  `wireframe` here and R07 adds its variant.
- Terrain of any kind, the wireframe's depth-only terrain and contours (R10), the `TERRAIN:`
  annunciations (R05), survey coverage (R09, R10).
- The sky request, the star cubemap, the galactic band and the local star as a limb-darkened disc
  (R06). Here the local star is a graticule sphere at its radius, as the single-player brainstorm's
  wireframe has it.
- A ship, sessions, ship state and the flight model. The seat and chase presets are defined against
  the scene's own ship: a kept scene's test craft, or R03's ship stand-in (`scene_ship`) until
  sessions give a real one.
- Hull definitions as ship data. This plan defines the outline format the wireframe draws and one
  hand-made hull for the kept scenes; the definitions themselves belong to the single-player plan
  that builds craft.
- Any change to the Content Security Policy: nothing here loads WebAssembly or a new origin.

## Provides

Client paths are under `apps/hyperion/src/renderer/src/` unless they start with `crates/` or
`docs/`. Signatures are sketches.

### Simulation (`hyperion_sim`)

```rust
// coords (new file coords/body_fixed.rs, re-exported from coords)
pub struct BodyFixedPosition([f64; 3]);   // m from the body's centre, along its rotating axes
pub struct BodyFixedVector([f64; 3]);     // a displacement along those axes
pub struct BodyFixedRotation { /* rows: [[f64; 3]; 3], orthonormal to 1e-12 */ }
impl BodyFixedRotation {
    pub fn from_rows(rows: [[f64; 3]; 3]) -> Result<Self, BuildRotationError>;
    pub const IDENTITY: Self;
    pub fn to_body(&self, p: &BodyFixedPosition) -> BodyPosition;        // R · p, fixed order
    pub fn to_body_fixed(&self, p: &BodyPosition) -> BodyFixedPosition;  // Rᵀ · p
    pub fn vector_to_body(&self, v: &BodyFixedVector) -> BodyVector;
}
pub struct BodyVector([f64; 3]);          // a displacement in the non-rotating body frame (new)

// planetary::body_frame (new): the body-frame rule, Design note 6
pub const BODY_FRAME_ENTRY: f64;          // 0.9: enter at ratio ≤ 0.9 of the Hill radius
                                          // (siblings: galaxy::frame::FRAME_HYSTERESIS)
pub struct BodyFrameCandidate { /* id: BodyId, parent: Option<BodyId>, distance: Metres,
    hill_radius: Metres */ }
pub fn select_body_frame(candidates: &[BodyFrameCandidate], current: Option<BodyId>)
    -> Option<BodyId>;
```

`BodyFixedRotation` maps **body-fixed to body** (non-rotating) axes: its columns are the body-fixed
axes expressed in the body frame, so `to_body` is R · p and `to_body_fixed` is Rᵀ · p. Galaxy plan
14 is asked to return `BodyFixedRotation` from `body_fixed_at(body, t)` (P14.T14.c) in this
direction. P14.T14.c's text describes "the rotation from the body's inertial frame … to its fixed
frame", the transpose, so the ask names the direction explicitly rather than leave a silent
transpose to spin every graticule backwards.

### Protocol

- `StellarBriefDto.absolute_v_mag?: number` (Rust `absolute_v_mag: Option<f32>` with
  `#[serde(default, skip_serializing_if = "Option::is_none")]` and `#[ts(optional)]`: absent where
  the primary is not a living star or plan 06's photometry has no value, so a brief without it keeps
  today's wire form), filled by the server's `brief_dto`
  (`crates/hyperion-server/src/convert/stellar.rs`).

### Shared geometry (moved out of `spatial/`)

- `geometry/vec3.ts` (`Vec3`, `vec3`, `add`, `sub`, `scale`, `dot`, `cross`, `norm`, `normalise`)
  and `geometry/frame.ts` (`LocalFrame`, `localFrameAt`, `planeFrame`, `toLocal`, `fromLocal`,
  `cylindrical`, `AXIS_TOLERANCE_LY`, `PARALLEL_TOLERANCE`), unchanged in content.

### `view/coords/`

```ts
type ViewPosition =
  | { readonly kind: "galactic"; readonly position: GalacticPosition }
  | { readonly kind: "system"; readonly system: SystemIdHex; readonly m: Vec3 }
  | { readonly kind: "body"; readonly body: BodyIdHex; readonly m: Vec3 }
  | { readonly kind: "body_fixed"; readonly body: BodyIdHex; readonly m: Vec3 };
interface FrameOrigins {
  // per frame time: where each frame's origin is
  systemBarycentre(system): GalacticPosition;
  bodyCentre(body): Vec3; // system-frame metres
  bodyFixedRotation(body): Rotation3 | null; // null: rotation not modelled
}
function galacticDeltaM(from, to): Vec3; // cells first, then offsets
function relativeToCamera(p: ViewPosition, camera: CameraPose, o: FrameOrigins): Vec3; // f64
function narrow(v: Vec3): Float32Array; // the only f64 → f32 step
interface OriginRelative {
  readonly origin: ViewPosition;
  readonly offsetsF32: Float32Array;
}
function originMinusCamera(o: OriginRelative, camera, origins): Float32Array;
```

### `view/camera/`

`CameraPose { frame: CameraFrame; positionM: Vec3; orientation: Quaternion }`, `CameraFrame`
(`system`, `body`, or `craft` for a pose held as an offset from a craft, Design note 22; `galactic`
when the scene is), `Quaternion` and its operations, `viewRotation(orientation): Mat3F32` (no
translation), `perspectiveReversedInfinite(fovXRad, aspect, nearM): Mat4F32`,
`project(v, camera, viewport)`, `pixelSolidAngle(dir, camera, viewport)`, `NEAR_PLANE_M`,
`FOV_STEPS_DEG`, `selectCameraFrame` (the TS twin of `select_body_frame`),
`rebase(pose, next, origins): { pose; change: FrameChange }`, `CameraPreset` (`seat`, `chase`,
`free`; a union left open to R07.T25's Phase C member `slaved`), `RenderStyle` (`"wireframe"`; R07
adds `"photorealistic"`), `ViewRole` (`"eye"` | `"camera"`, which R06's star limits read), `ViewId`,
`CameraState { preset; target; style; role; pose }`, `cutTo`, `EASED_MOVE_S = 0.4`,
`stepFreeCamera(state, input, dtS, reducedMotion)`.

### `view/depth/`

`DEPTH_FORMAT = "depth32float"`, `DEPTH_CLEAR = 0`, `DEPTH_COMPARE = "greater-equal"`,
`ORDERING_RELATIVE_SEPARATION = 1e-6`, `separable(aM, bM, distanceM): boolean`,
`occluderRadius(radiusM, distanceM)`, `transparentLayerOrder(layers, camera): layers`.

### `view/photometry/`

`type Rgb = readonly [number, number, number]` (the one per-channel triple R05, R07 and R08 share),
`V0_ILLUMINANCE_LX = 2.54e-6`, `illuminanceLx(apparentV)`, `apparentV(absoluteV, distanceM)`,
`pixelLuminance(illuminanceLx, psfWeight, pixelSolidAngleSr)`, `psfPixelWeights(subpixel, sigmaPx)`,
`ExposureTriple { aperture; shutterS; iso }` (named, since R06's `cameraLimitV` takes it),
`ev100FromTriple(triple: ExposureTriple)`, `ev100FromAverageLuminance(cdPerM2)`,
`exposureScale(ev100)`, `ExposureControl` (`auto` | `manual` | `inhibited`, Design note 11),
`preExpose(cdPerM2, previousExposure)` with its clamp at 65,504, `HDR_COLOUR_FORMAT = "rgba16float"`
(its alpha channel left to R07's meter weight), `toneCurve(rgbLinear: Rgb): Rgb` (the full AgX
function, Filament's port) and its WGSL twin `agx` in `toneCurve.wgsl`, `DEFAULT_MAN_EV100 = -1`.

### `view/scene/`, `view/scenes/`, `view/wireframe/`, `view/shaders/`

- `ViewScene` (bodies, rings, orbits, craft, stars, own ship, time and time rate, provenance),
  `HullOutline { vertices; edges; faces }`, `TEST_HULL`.
- `precisionScene()`, `frameChangeScene()`: the kept scenes.
- `graticule(body, camera, viewport)`, `bodyRegime(angularDiameterPx)`, `orbitPath`, `ringEllipse`,
  `hullEdges`, `symbologyMarks`, `buildWireframeDrawList(scene, camera, viewport, tokens)` returning
  engine-agnostic `WireframeDrawList` (line batches with width, casing, colour token and dash;
  depth-only occluders; star sprites).
- `lines.wgsl`, `occluder.wgsl`, `starSprite.wgsl`, `toneCurve.wgsl`.

### Display

`displays/view/ViewDisplay.tsx` with `ViewCanvas`, `ViewMarkList`, `ViewLabelBlock`,
`ExposureControl` panel, `CameraControls`; `DisplayId` gains `"view"` on `F4`;
`useInterimStars(requests, universe, centre, time)`.

### Test helpers

`test/viewFixtures.ts` (`aViewScene`, `aCameraPose`, `aBody`, `aStarRow`), and the sim golden
`crates/hyperion-sim/tests/golden/frame/body_frames.golden` read by the TS twin.

### Documentation

`docs/frontend/ux-guidelines.md`: drafts of the nine items and their nomenclature entries, each
awaiting the owner (R02.T2).

## Consumes

Names are the owning plans' as they stand; where a name has changed by the time this plan runs, only
the call sites here change.

- **R01:** `loadRenderEngine` (the dynamic import and the named `babylon` chunk) and its
  `RenderEngine`: `createView` (one `GPUCanvasContext` per canvas on the shared device),
  `createMesh`, `createMaterial` with `WgslMaterialSpec` (the GLSL guard),
  `RenderView.render(FrameSubmission)` whose `label` (required, stable across frames, the pass's
  name in `PassTimes`), `viewRotation` and `projection` this plan fills and whose
  `DrawItem.offsetFromCameraM` is this plan's `originMinusCamera`, `resize`, `onFault` with
  `GraphicsFault` and `graphicsAnnunciation`'s wording in its `refused` and `fault` standings (R01
  design note 10), which the view's label block carries; `engineBoundary.test.ts`, which holds every
  `@babylonjs/*` import to `view/engine/babylon/`; `DepthPolicy` `"reversed-z-float"`;
  `WGSL_CATALOGUE`, where this plan registers its materials; the SwiftShader harness
  (`just test-render`). Asked of R01, and met there (R01 Design notes 18 and 21): that the frozen
  projection is passed through unchanged, with no half-Z conversion and no Y flip on top of it, and
  that the scene is right-handed (`scene.useRightHandedSystem = true`) or every R02 pipeline
  two-sided, since this plan's matrix is right-handed (Design note 4); that the engine does not cull
  by its own frustum (Design note 8); that `WgslMaterialSpec` gains
  `depthBiasAway?: { constant; slopeScale }` (positive meaning away from the camera, mapped to
  Babylon's positive `zOffsetUnits` and `zOffset`, which Babylon negates under reversed depth) and
  `cullMode: "none" | "back"` (Design note 5); that `WgslMaterialSpec` also gains
  `depthWrite: boolean` (false for lines and sprites, Design note 9), `colourWrites: boolean` (false
  for the depth-only occluders, Design note 5) and `blend: "none" | "additive"` (sprites, Design
  note 12), and that `DrawItem` gains `instanceCount?: number` (default 1, the instance index
  reaching WGSL as `@builtin(instance_index)`, the same field R05 uses), with per-instance segment
  data in `MeshSpec.instanceAttributes` or `WgslMaterialSpec.storageBuffers`, since every stroke is
  a segment instance (Design note 9). R01 now provides all of these under these names (R01 Design
  note 21, built in R01.T8.a and T8.d and checked in R01.T9.i); its `blend` also offers
  `"premultiplied"`, which this plan does not use, and every mode keeps the destination alpha for
  R07's meter class. Also asked and met: that sprites blend in linear light through an sRGB view of
  the canvas (`viewFormats`). R01's nomenclature drafts (its T5.c) are consumed too, and R02.T2.f
  absorbs them into the single pass over the guide.
- **R03:** `useScene` and its scene model (`lib/scene/`): bodies as R03's wrapped records,
  `SceneSystemDto { system, grants }` on arrival and `SceneBodyDto { level, record, seen }` after,
  plan 14's `BodySummaryDto` inside each with its granted `level`, craft (`SceneCraftDto`, with
  `predictedPath(craft, untilS)` from `lib/scene/craft.ts` over its `planned_path`), the ship
  stand-in's `KinematicsDto`, the clock (`SceneClockDto`) and `renderTime`;
  `sceneAt(model, observer, time, previousLocal?)`, called each frame through `useScene`'s
  `frameAt(nowMs)`, which gives every body's and star's `geometricM`, `apparentM` and `emitted`,
  each body's `level`, `seen` and `hillRadiusM` (plan 14's a(1 − e)(m ÷ 3M)^⅓, which the camera's
  frame selection reads; `null` below `mass_and_orbit` and for a body placed by `seen`, and such a
  body is no frame candidate) and names the ship's local body, from which this plan draws the ship's
  local body geometrically at the present and every other body at its apparent position, a free
  camera's own local body included (R03's design note 7: drawn at the present, a free camera's body
  would sit tens of thousands of kilometres off its moons); `FramePositionDto`, which `ViewPosition`
  mirrors; and `CameraReporter`, to which each local view hands its pose. R03's apparent positions
  (its T13) land before `useScene` (its T14), so the view never draws present state as if seen. The
  system's tidal radius, asked of R03 and provided there as `tidal_radius_m: f64` on
  `SceneArrivalDto::System { system, tidal_radius_m }` (the system's `FrameCandidate::tidal_radius`
  at the arrival time, R03.T7.a), kept in the client model by R03.T12's `applySceneNotification`,
  which the free camera's clamp reads (Design note 7). Only R02.T17 waits on R03. R03 in turn
  consumes R02.T8.a's `selectCameraFrame`, by which its T13's `sceneAt` names the ship's local body,
  so R02.T8.a is the one task R03 waits on.
- **R06:** replaces the interim stars (R02.T16) with the sky request's sprites; it reuses this
  plan's photometry, sprite shader and `ViewRole`.
- **R07:** the photorealistic style's `ExposureReading`, which a wireframe view accompanying it
  takes as `AUTO`; the `photorealistic` variant of `RenderStyle`; the full-screen AgX pass, which
  includes `toneCurve.wgsl`'s `agx` so that an isolated star on black is identical in both styles
  (R07's design note 9), and which has answered whether it compensates the 0.79 stops by which the
  metered average sits below AgX's middle grey (Design note 11): it does not, and exposure
  compensation stays the operator's (R07's design note 9).
- **Galaxy plan 01:**
  `coords::{Frame, SystemPosition, BodyPosition, SystemVector, GalacticPosition}` and
  `coords/vec3.rs`; `hyperion-testkit`'s `golden!` and `float::assert_same_bits`.
- **Galaxy plan 03:** `galaxy::frame::{select_frame, FRAME_HYSTERESIS}`, the precedent the body rule
  follows.
- **Galaxy plan 04 and 05:** the request envelope, `useServerRequest`, `RequestStatus`,
  `lib/format.ts`, `lib/displays.ts`, `usePrefersReducedMotion`, `FakeWebSocket`, the guide's
  spatial display conventions, the symbol set (`spatial/symbols.ts`) and the casing rule over
  rasters.
- **Galaxy plan 06:** `systems_in_range` with `include_stellar` and `StellarBriefDto` (P06.T33–T34),
  `stellar::photometry::{absolute_bolometric_magnitude, bolometric_correction_v}`. Asked: the
  optional `absolute_v_mag` on the brief (R02.T5).
- **Galaxy plan 14:** `planetary::derive::limits::hill_radius`, `lib/orbit.ts` (the client's orbit
  propagation, P14.T39), `system_bodies` and `BodyOrbitDto`. Asked, not built:
  `body_fixed_at(body, t)` returning `BodyFixedRotation` (P14.T14.c). Until it lands, graticules do
  not turn and the view says `ROTATION NOT YET MODELLED` (Design note 14).

## Design notes

1. **One rule for where differencing happens.** Every position the view draws is a `ViewPosition`,
   tagged with its frame, and one function, `relativeToCamera`, turns it into an `f64` vector from
   the camera. `narrow` is the only place an `f64` becomes an `f32`, so a grep proves that nothing
   reaches the GPU in world coordinates (brainstorm, "The floating origin is already in the
   simulation"). JavaScript numbers are `f64`, so the client's differencing is the server's
   arithmetic; the cells-first `galacticDeltaM` is `galacticDeltaLy` of
   `packages/protocol/src/position.ts` in metres. The difference is not required to be small: an
   `f32`'s relative error, 6 × 10⁻⁸, is below the 5 × 10⁻⁴ rad of a pixel at every distance.
2. **Per-patch origins are the one convention for anything large.** A mesh whose vertices lie far
   from its owner's centre is an `OriginRelative`: an `f64` origin (for terrain, a `body_fixed`
   position) with `f32` offsets no larger than the mesh, and the shader receives `originMinusCamera`
   as one `f32` vector per draw. This plan uses it for graticule sphere meshes and hulls; R05 and
   R10 use it for patches. The origin is rotated into the body frame in `f64` by the body's
   `BodyFixedRotation` before it is differenced, one matrix per body per frame.
3. **The view matrix is rotation only.** `viewRotation` builds a 3 × 3 rotation from the camera's
   unit quaternion, and the 4 × 4 handed to the engine has a zero translation column. A test puts
   the camera 1 au from its frame's origin, composes that translation into a naive `f32` matrix and
   shows a point 1 km from the camera landing on the 16 km spacing, then shows the rotation-only
   path's error at the same point is below 0.1 px. (For a point 1 au from the camera the 16 km step
   is 1.1 × 10⁻⁷ rad, 2 × 10⁻⁴ px, so the hazard is only near the camera) (brainstorm, second bullet
   of "The floating origin").
4. **Reversed-Z, infinite far, one near plane.** In WebGPU's `[0, 1]` depth range, for a
   right-handed view space looking down −z, `perspectiveReversedInfinite` is

   ```text
   | s   0    0   0 |      s = 1 ÷ tan(fovX ÷ 2), a = width ÷ height,
   | 0   s·a  0   0 |      n = the near plane,
   | 0   0    0   n |      depth = n ÷ (−z_view): 1 at the near plane, → 0 at infinity.
   | 0   0   −1   0 |
   ```

   The field of view is stated horizontally, the brainstorm's convention (60° across). `n` is
   `NEAR_PLANE_M` = 0.1 m, which keeps a hull plate at 1 m well inside the frustum and costs nothing
   far away: at 1 au the depth is 6.7 × 10⁻¹³, a normal `f32`, spaced at about 1.2 × 10⁻⁷ of itself
   (Reed 2015). The depth buffer is `depth32float`, cleared to 0, compared `greater-equal`
   (Babylon's `GEQUAL`, R01's `DepthPolicy`). Babylon's own `PerspectiveFovReverseLHToRef` builds
   the same infinite reversed form (checked in `packages/dev/core/src/Maths/math.vector.pure.ts` on
   the Babylon.js main branch, 2026-09-29), but the matrix is ours, tested without a GPU, and handed
   to the engine frozen.

5. **Ordering without a global bias** (researched 2026-09-29). Two surfaces order reliably while
   their separation along the view exceeds `ORDERING_RELATIVE_SEPARATION` = 10⁻⁶ of the distance
   (brainstorm, "Depth"); the depth itself errs by one `f32` division, 6 × 10⁻⁸ relative, so the
   bound is conservative. The wireframe relies on it twice. A body is drawn as a depth-only occluder
   sphere of radius `occluderRadius` = r − 4 × 10⁻⁶ × d (never below r ÷ 2), so that the front
   hemisphere of its own graticule always lies in front of it by four times the bound, while other
   bodies, orbits and hulls behind it are hidden. Its own graticule's back half is removed
   analytically: a point is drawn only where its outward normal faces the camera, which is exact for
   a sphere and needs no depth. Shrinking is ill-defined for a hull (a 1 m plate has no interior),
   so a hull's hidden lines use its faces as a depth-only occluder in a pipeline of its own with a
   depth bias pushing the faces away: under reversed-Z away is smaller depth, so the raw WebGPU
   values are negative, `depthBias` = −128 and `depthBiasSlopeScale` = −(w_max ÷ 2 + 1), −2.0 for
   strokes up to 2 px, with no `depthBiasClamp` (it must be 0 in compatibility mode). For
   `depth32float` the constant's unit is 2^(e − 23) of the primitive's largest depth, so −128 moves
   a face by 7.6 × 10⁻⁶ to 1.5 × 10⁻⁵ of its distance, twice the 67 the 4 × 10⁻⁶ margin needs, since
   backends may differ by 2×. The price is the other end: a line up to 128 × 2⁻²³ = 1.5 × 10⁻⁵ of
   the distance behind a hull face, 2⁻¹⁵ ≈ 3.05 × 10⁻⁵ on a backend at twice the unit, may show
   through it, which at hull sizes reaches only the face's own edges. The slope term covers a
   stroke's half-width and its one-pixel antialiasing fringe. Bias is valid only on triangle
   topologies and is never set on a line pass. The adapter carries it as
   `depthBiasAway { constant: 128, slopeScale: 2 }` (raised to 3 by R07.T16.a; R07.T16.d moves the
   slope term into the hull's fragment as the sphere's, its magnitude at `occluderSlopePx`, with a
   constant of 2⁻¹⁶ of the depth and no hardware bias, decision-r07-t16a), positive meaning
   away, in one place, because
   Babylon's `zOffset` and `zOffsetUnits` are already negated under `useReverseDepthBuffer` and a
   double negation is the likely bug. The occluder is drawn two-sided, so that a winding flip
   between our right-handed matrix and a left-handed engine cannot unhide every hidden line. The
   bias is local to the occluder pass, not the global bias the brainstorm rejects. Sources: W3C
   WebGPU, "GPUDepthStencilState" and "biased fragment depth"; Babylon.js main,
   `Engines/WebGPU/webgpuCacheRenderPipeline.ts` and `Engines/abstractEngine.pure.ts` (`setZOffset`,
   `setZOffsetUnits`).

   A body's occluder sphere, which writes its own depth (`occluderSphere.wgsl`), takes the same
   slope term in the fragment: its exact ray-sphere depth is pushed away by `SLOPE_SCALE` = 3 px
   (`occluderSlopePx` since R07.T16.d, which follows the strokes' scale: 3 px at 1, 5 at 2, the
   scale being at least 2 by decision-thin-line-contrast)
   (w_max ÷ 2 + 1 for a 1.5 px stroke with 1 px casings, rounded up) of the depth's screen slope,
   taken from the tangent plane at the hit point, its magnitude (the gradient's length, not its larger
   component, which falls up to √2 short where the gradient runs diagonally; corrected in RM1
   validation). The 4 × 10⁻⁶ margin alone keeps only a graticule
   stroke's centreline in front. Near the limb the slope, and with it the push, grows without
   bound, but a line behind the body lies at least the sphere's chord 2R cos θ behind the front
   surface. The push exceeds that chord only within `SLOPE_SCALE` ÷ 4 = 0.75 px of the limb, in every
   direction, the bound being computed from the radial slope, which is the gradient's length (for
   small discs; less for large ones, 0.38 px for a disc filling the view), where a line passing
   behind the body may overrun the limb by less than a pixel. That is inside the antialiasing
   fringe, and is accepted (decided 2026-10-01, delegated decision).

6. **The body-frame rule** (researched 2026-09-29; a physics ruling). The frame boundary is a
   precision device, not a dynamical one: with every body's gravity integrated, the choice of frame
   changes only rounding, so the larger, already-computed Hill sphere is kept rather than the
   Laplace sphere of influence a(m ÷ M)^(2/5) of patched conics (Earth 1.47 × 10⁹ m against 9.2 ×
   10⁸ m; the Moon 5.8 × 10⁷ against 6.6 × 10⁷; Bate, Mueller and White 1971, its section number
   recalled). The radius is plan 14's pericentre form, a(1 − e)(m ÷ 3M)^⅓
   (`planetary/derive/limits.rs`), constant in time, so the boundary does not breathe with the
   orbit. The camera, and later a ship, is in the non-rotating frame of the **innermost** body whose
   sphere contains it, the system frame otherwise: smallest ratio across depths would keep a camera
   at 0.8 of the Moon's sphere, 0.3 of Earth's, in Earth's frame. Among **siblings** at the same
   depth, whose spheres can overlap (co-orbitals, Trojans, compact generated systems), the galaxy's
   own rank decides: smallest ratio, a rival taking over only at (1 − `FRAME_HYSTERESIS`) of the
   current ratio, the lower ID only on an exact tie. On each sphere's own boundary a Schmitt band:
   enter at a ratio of at most `BODY_FRAME_ENTRY` = 0.9, leave above 1, then re-run the whole rule
   with no current frame, as `select_frame` does; an ancestor's band is not carried through the
   exit: after leaving a moon's sphere the rule re-runs from no current frame, so a camera beyond
   its planet's entry ratio falls to the system frame, which only rounding distinguishes (decided
   2026-09-30, delegated decision); the band is 5.8 × 10⁶ m for the Moon and 1.5 × 10⁸ m for Earth.
   Distances are geometric and present, from system-frame positions at the frame time, never
   apparent ones, identically in Rust and TypeScript. This is the sim's rule, which the flight model
   and the choice of the ship's local body (`sceneAt`) follow. The view's camera, placed in the
   drawn scene where every body but the ship's local one is apparent, runs the same rule over the
   bodies' drawn centres, so that a free camera beside a drawn body is in that body's frame
   (decided 2026-10-02, delegated decision). The twin is the same function; only its inputs differ.
   Only planets, dwarf planets and moons are
   candidates; a wide multiple's stellar components are a note for the craft plan. The rule lives in
   the sim, so the flight model adopts it unchanged, and the client's camera runs a TypeScript twin
   tested against a golden the sim writes, as `lib/orbit.ts` is against `orbit/states.golden`. A
   body frame is non-rotating and **free-falling**, not inertial: it has no Coriolis or centrifugal
   terms, but a flight model that adopts the rule must integrate the other bodies' tidal residual
   (the indirect term −a_body) in every body frame, as Cowell and Encke propagation do.
7. **The camera's reach is the scene's system.** A free camera is clamped to the current system's
   sphere of influence, its tidal radius, which the scene states (a kept scene sets it; a server
   scene reads the arrival's `tidal_radius_m`, which R03.T7.a provides on `SceneArrivalDto::System`,
   and on which R02.T17 waits); it cannot cross into the galactic frame except where the scene
   itself is galactic, and when the scene's system changes (a jump) a free camera returns to the
   chase preset about the own ship, or to the scene's default pose where there is none; seat and
   chase, held in the own ship's frame, stay as they are (brainstorm, "The free camera"; decided
   2026-09-30, delegated decision).
8. **Culling is ours.** An infinite reversed matrix gives a degenerate far plane, and an engine's
   frustum extraction from it is not something to trust at 10¹² m. The draw list is culled by this
   plan's own predicates in `f64` (a sphere against the frustum's side planes, a horizon test for
   marks behind a body's limb), and the adapter is asked to submit every mesh it is given, as
   Babylon's `alwaysSelectAsActiveMesh` allows.
9. **Lines are our own instanced quads.** WebGPU draws only one-pixel lines with no width or smooth
   antialiasing. Every stroke is a segment instance expanded to a screen-space quad in `lines.wgsl`,
   with coverage computed analytically in the fragment shader over the stroke's width plus a pixel,
   depth-tested against the occluders and never writing depth. A cased mark is two strokes of one
   instance: the casing at the guide's width (the guide's CSS pixels, drawn at the larger of the
   ratio and 2 device pixels each since R07.T16.d, and a symbology outline at the larger of 1.5 ×
   the ratio and 2, widened outward; decision-r07-t16a, decision-thin-line-contrast) in
   `--surface-0`, then the coloured stroke, so that the casing is a solid outline, never a blur
   (guide, "Graphs, schematics and spatial displays").
   Babylon's GreasedLine has WGSL shaders (checked on its main branch, 2026-09-29), so it would not
   trigger the GLSL fetch, but its widths, casings and dashes would then be the engine's; ours keeps
   them engine-agnostic and testable on the CPU through the draw list. Dashes are reserved for
   predicted paths and are computed in screen space so that they do not crawl.
10. **Photometry, from magnitude to pixel.** Apparent V from the brief's absolute V and the
    distance, with no extinction until R06; illuminance E = 2.54 µlx × 10^(−0.4 V) (Cox 2000;
    Crumey 2014); the star's light spread by a pixel-integrated Gaussian point-spread function of σ
    = 0.64 px (a full width at half maximum of 1.5 px), whose per-pixel weights are differences of
    the error function so that their sum is 1 at any sub-pixel position and a turning camera cannot
    make a star flash; each pixel's luminance is E × weight ÷ Ω, with Ω the pixel's own solid angle,
    Ω_centre × cos³θ off the axis, so point sources brighten with resolution while discs do not
    (brainstorm, "Luminance in physical units"). The centre pixel of a 1920 px, 60° view subtends (2
    tan 30° ÷ 1920)² = 3.62 × 10⁻⁷ sr (the brainstorm's 3 × 10⁻⁷ is the angular mean, (60°
    ÷ 1920)²), and a 16:9 corner pixel, at θ = 33.5°, 0.580 of that; a mag 6.5 star wholly in the
    centre pixel is then 1.76 × 10⁻² cd/m², which a test reproduces. Researched 2026-09-29: at σ
    = 0.64 px the centred peak weight is 0.32 and the corner-placed one 0.19. Through Design note
    12's Filament AgX, the displayed total (the sum of `agx` over a 7 × 7 quad, for 100 sub-pixel
    offsets on a 10 × 10 grid) stays within 0.92–1.03 of the centred star's for every visible star
    from V 6.5 to −1.46 at EV100 −1 to +2, about ±0.08 mag. The widest spread, 1.12, is V 6.5 at
    EV100 +2, whose peak is 1.6 × 10⁻⁴ display-linear and invisible. So turning never flashes a star
    and a wider PSF would only soften them. (An earlier "0.98–1.14", through three.js's curve, did
    not reproduce: the same grid gives 0.91–1.13 there.)
11. **Exposure is a camera state with three automation levels** (researched 2026-09-29). EV100 =
    log₂(N² ÷ t) − log₂(S ÷ 100) for a triple under `MAN`; EV100 = log₂(L̄ × S ÷ K) with K = 12.5
    for a metered average under `AUTO`; the saturation-based maximum is L_max = (N² ÷ t) × 78 ÷ (q
    S) = 1.2 × 2^EV100 with q = 0.65 (78 is ISO 12232's saturation constant), and the scale that
    multiplies luminance is 1 ÷ L_max, which puts the white point at 9.6 × L̄ exactly (Filament,
    "Physically based camera": "Exposure value", "Exposure settings", "Exposure"; bruop.github.io
    /exposure; after Lagarde and de Rousiers, _Moving Frostbite to PBR_, SIGGRAPH 2014). Under this
    scale the metered average lands at 1 ÷ 9.6 = 0.104, 0.79 stops below AgX's 0.18 middle grey; a
    calibration, which R07 accepts without compensation (its design note 9). `INHIBITED` means the
    automatic function is prevented from acting: the exposure is held at its last metered value, and
    the display says who inhibited it and why, `INHIBITED · OPERATOR` or
    `INHIBITED · NO IMAGE TO METER` when the source view closed or faulted. A system-set inhibit
    returns to `AUTO` by itself when the source returns; an operator-set one does not. An operator's
    `INHIBIT` given during a system inhibit takes it over, and it then resumes only on `ENABLE`
    (decided 2026-09-30, delegated decision). The commands are the guide's congruent pair `INHIBIT`
    and `ENABLE`, not `AUTO`. A wireframe view has no image to meter, so `AUTO` is offered only when
    a photorealistic view it accompanies exists (R07); until then the control offers `MAN`, and
    `AUTO` is shown unavailable with `NO IMAGE TO METER`. The default `MAN` value,
    `DEFAULT_MAN_EV100`, is **−1**, computed through the full AgX of Design note 12 and the PSF
    above at 1080p and 60°: Sirius's peak pixel reaches display-linear 0.957 (+6.3 of AgX's +6.5
    stops, 99.5% of the curve's 0.961 ceiling, sRGB code 250) and a mag 6.5 star's 5.2 × 10⁻³ (sRGB
    code 16), visible, where +1 would leave the mag 6.5 star at 4.7 × 10⁻⁴ (code 1.6), invisible in
    a lit room, and −2 would push Sirius past the curve's log clamp at +6.5 stops, flattening its
    peak. Re-derived through Filament's curve on 2026-09-29 (researched): the default is unchanged
    from the value first computed through three.js's. At 4K the pixel is a quarter the size and
    point sources two stops brighter, so the default is stated for 1080p. The recorded run confirms
    it.
12. **The tone curve is the full AgX, applied per sprite** (researched 2026-09-29). A star sprite's
    fragment computes its pre-exposed linear-sRGB colour, from T_eff and normalised to its V
    luminance, applies `agx` and writes a display value, so the wireframe needs no HDR target and no
    full-screen pass (brainstorm, "Two styles of one renderer"). A luminance-only sigmoid would not
    do: AgX is per channel, so a coloured star through a curve on luminance alone would come out a
    different brightness and hue from R07's pass. Grey is not the reason: the inset and outset
    matrices, as applied to a colour vector, have rows summing to 1, so AgX maps grey to grey. (The
    1.106, 0.933 and 0.961 once quoted here are the matrices' column sums: both three.js's `mat3`
    and Filament's `mat3f` nine-number constructors take columns, `libs/math/include/math/mat3.h`.)
    `agx` is Filament's port, built once here and included by R07's full-screen pass (R07's design
    note 9), from `filament/src/ToneMapper.cpp` (`AgxToneMapper`, Apache-2.0, main branch fetched
    2026-09-29), with its header kept and a `NOTICE` entry: linear Rec. 709 to Rec. 2020,
    `max(0, v)`, the inset, `max(v, 1e-10)`, log₂ normalised between `AgxMinEv` −12.47393 and
    `AgxMaxEv` 4.026069 (log₂ 0.18 − 10 and log₂ 0.18 + 6.5) and clamped to [0, 1], the
    seventh-order sigmoid after iolite-engine's minimal AgX,
    `−17.86x⁷ + 78.01x⁶ − 126.7x⁵ + 92.06x⁴ − 28.72x³ + 4.361x² − 0.1718x + 0.002857`, no look, the
    outset (the inverse of Filament's `AgXOutsetMatrixInv`), `pow(max(0, v), 2.2)`, Rec. 2020 to 709
    and a clamp. Three properties of that curve bind the sprites. Its ceiling is 0.961, since the
    sigmoid reaches only 0.98206 at x = 1, so nothing displays at 1. Its constant term is positive,
    so `agx(0)` = 0.002857^2.2 = 2.53 × 10⁻⁶ per channel rather than 0; summed additively over every
    pixel of every overlapping quad that floor is visible (60 overlapping sprites reach half an
    8-bit code), so the sprite writes `max(agx(L) − agx(0), 0)`, which differs from R07's pass by
    2.5 × 10⁻⁶, below one code. And its toe is not monotonic: it dips to 1.9 × 10⁻⁷ at x = 0.025
    (input 2.35 × 10⁻⁴) and regains its x = 0 value at x = 0.057 (input 3.4 × 10⁻⁴), so inputs just
    above black display darker than black; the subtraction already clamps those to 0. Whether the
    encoding near black is Filament's `pow(v, 2.2)` followed by the sRGB view or the sigmoid's
    output written directly follows R07.T15's ruling against Blender's AgX Base sRGB, for the
    sprites as for R07's pass. R07 includes the same file, so an isolated star on black is identical
    in both styles; the differences left are overlapping sprites and any non-black background, where
    tone(sky + star) is not tone(sky) + tone(star), which is R07's reason to draw its stars before
    its full-screen pass. Sprites blend additively in linear light, through an sRGB view of the
    canvas (R01's to confirm), never on encoded values. `HDR_COLOUR_FORMAT`, `preExpose` and its
    clamp to 65,504 are defined and tested here for R07's targets, since the policy is this plan's;
    the target's alpha is left to R07's meter weight, as R07 asks.
13. **What a body looks like in the wireframe, by size.** At least 8 px across: its limb circle, its
    graticule at 15° (30° below 64 px), its equator and prime meridian a step heavier; 3 to 8 px:
    its limb circle only; below 3 px: its symbol from the ship-wide set (planet, moon or star),
    labelled as a mark. The 3 px boundary is the brainstorm's point regime; the 8 px one is where 12
    graticule lines stop being lines. _Since R07.T16.g the 8 and 64 px thresholds are multiplied by
    the view's line scale, 16 and 128 device px up to a ratio of 2, so that the gaps stand to the
    2 px lines as built; the 3 px one stays in device px, the image's point regime
    (decision-r07-t16d-followups)._ Graticule and limb are generated in `f64`, camera-relative,
    subdivided until each chord's sagitta is under 0.25 px, so a body 400 km below the camera has a
    true horizon rather than a polygon's. Rings are their ellipses, inner and outer edge with radial
    ticks every 10°, as the orbit map draws them. _Since R02.T19 a flattened body's limb and
    graticule are drawn on its spheroid, about the pole its figure is drawn about, its parallels at
    planetocentric latitudes (Risks, "Deviations in R02.T19, as built")._
14. **Rotation waits on plan 14, and says so.** A graticule turns with its body through
    `bodyFixedRotation`. Until P14.T14.c provides it, `FrameOrigins.bodyFixedRotation` is `null`,
    the graticule's pole is the orbit normal (the assumption `displays/system/bodyFrame.ts` already
    makes), it does not turn, and the view's list and label say `ROTATION NOT YET MODELLED`. Kept
    scenes carry hand-set rotations so that the rotating path and the grounded-craft test run now.
15. **Hulls are outlines from definitions, and there are none yet.** `HullOutline` holds vertices in
    the hull's own frame in metres, edges as index pairs, and triangulated faces for the occluder.
    `TEST_HULL` is a hand-made 20 m craft with a 1 m square hull plate at the seat's eye point,
    labelled `TEST HULL` wherever it appears, and it also stands for R03's ship stand-in and for any
    `SceneCraftDto` whose `hull` names no known outline. The real definitions are the flight model's
    data, and the plan that builds craft is asked to emit this outline from them.
16. **The label block states what the picture is.** Always: the display class `VIEW`, the frame
    (`SYSTEM BARYCENTRIC`, `BODY <designation>`, `GALACTIC`), the time with its time system, the
    style `WIREFRAME`, the camera preset, the field of view in degrees (item 5's substitute for a
    scale bar), the exposure with its automation level, and the star source
    (`STARS: RANGE QUERY · VOLUME-LIMITED · NO EXTINCTION` until R06). While the camera is off the
    hull: `POSITIONS AS SEEN FROM SHIP`. In a kept scene: the scene's name, under the guide's
    training banner. It is DOM, its readouts in `output` elements in B612 Mono positioned over the
    canvas, on a `--surface-0` plate, updated at 4 Hz (brainstorm, "Accessibility, which a canvas
    threatens").
17. **The DOM list is the canvas's partner.** Bodies, craft and the selection, windowed as plan 05's
    lists are, an ARIA `listbox` from which a mark is selected by keyboard, and the canvas focusable
    with an accessible name (`VIEW, WIREFRAME, SEAT`). Stars are not listed: they are not targets.
    Every target carries a range readout, from the own ship where there is one, else labelled
    `FROM CAMERA`.
18. **Motion.** The view redraws every frame while it is visible and stops when it is hidden (plan
    05's `Activity`). A preset change and a slew to a target are cuts. The 0.4 s eased move is a
    setting, `EASED CAMERA MOVES`, off by default, and not applied under `prefers-reduced-motion`,
    which also removes the free camera's acceleration ramp and damping: the camera then moves at the
    commanded rate from the first frame and stops when input stops (brainstorm, item 8). Readouts
    stay at 4 Hz.
19. **The interim stars** (researched 2026-09-29, measured on the Milky Way fixture at generator
    version 15, seed `0x0311_1000_0000_0000`, at the Sun-like point [0, 26,000, 0] ly). The census
    adds each layer's expected count from E down and drops a layer that would pass the request's
    `limit`, here 20,000 (the server's `MAX_CENSUS_LIMIT`, which every request sets), together with
    every finer one (`crates/hyperion-sim/src/galaxy/query/census.rs`), so a `d` floor includes E,
    and D with E exceed the limit beyond about 400 ly. The largest complete radii by bisection are E
    683 ly (19,992 systems, 264 ms native), D 401 ly (190 ms), C 235 ly (106 ms), B 202 ly and A 139
    ly (353 ms), with the cell budget never binding near the Sun. The counts are exact for the seed;
    the times are provisional, measured while other agents' tests shared the machine, and R02.T16.a
    re-measures them on a quiet one. The view sends four `systems_in_range` requests with
    `include_stellar` about the camera's system position at the scene time — `min_layer` `e` to 620
    ly, `d` to 360 ly, `c` to 210 ly and `a` to 60 ly, about a tenth under the measured limits, the
    last reaching layer B's K dwarfs (V 6.5 to about 41 ly) and young T Tauri stars (about 70 ly) —
    merged by ID. Density varies by orders of magnitude elsewhere, so a request answered
    `over_limit` at its floor is retried once at r × (0.9 × 20,000 ÷ Σ expected)^⅓, from the
    census's `LayerCensus.expected`, and the label states the radii used. A row whose brief has no
    `absolute_v_mag` (white dwarfs and other remnants, most of layer E) is not drawn, a companion's
    light is not added, and positions are present, not retarded; the label says the set is
    volume-limited with no extinction. Expect a thin sky: the bright giants and B stars beyond
    400–700 ly are missing, and R02.T16.a counts the rows at V ≤ 6.5. The requests are re-sent only
    on arrival in a new system, not as the camera moves: the parallax across a system is under a
    tenth of a pixel for every star farther than about 9 ly (brainstorm, "Baked once per arrival").
20. **The move out of `spatial/`.** `vec3.ts` and `frame.ts` move whole to `geometry/`, because both
    the orthographic spatial view and the perspective view use them and neither owns them; the
    orthographic `Camera` stays in `spatial/`, which is not generalised (brainstorm, "Runtime and
    code shape"). The move is a separate commit with no behaviour change, so that review sees only
    paths. `view/` and `displays/view/` may still import `spatial/`'s display utilities
    (`symbols.ts`, `useThrottledValue.ts`, `paint.ts`'s `readTokens`, `pick.ts`) where they are;
    they carry no orthographic assumption, and moving them is not this plan's.
21. **The wireframe's low setting.** The station target is 60 fps at 1080p on the UHD 620 with 4 to
    9 ms of GPU time once terrain arrives (brainstorm, "Two deployments, one scene"); without
    terrain this plan's wireframe must stay under 4 ms there, the lower end of the budget's "Station
    wireframe view" row (brainstorm, "Performance budget": under 3 ms at 1080p on the discrete GPU,
    4–9 ms on the UHD 620), and under 3 ms on a discrete GPU, measured on the development machine's
    RTX 3080. Its low setting
    caps star sprites at 2,000 by flux, draws graticules at 30° only, and analytic line coverage
    stays on, since MSAA would cost more than the lines. Both settings are measured and recorded
    (R02.T18).
22. **Near views are differenced craft-relative** (researched 2026-09-29). An `f64` at distance D
    from its frame's origin is quantised at ulp(D), and the own hull is a metre from the seat: at 1
    au the error is 3 × 10⁻⁵ m, 0.06 px at 1 m, but at 50 au it is 1 mm, about 2 px, at 1 ly 2 m,
    and at the Sun's tidal radius, some 2.7 × 10⁵ au (4.3 ly; R03's design note 7), 8 m, either of
    which makes the hull garbage; a chase camera 30 m from a
    craft 1,000 au out jitters by about 2 px. So the seat and chase poses, and a free camera about a
    target craft, are held in a `craft` `CameraFrame` as an offset from that craft, and
    `relativeToCamera` computes (p − craft) − offset, so that the hull's own offset is exact and
    only far objects carry ulp(D), where it is sub-pixel. The camera's frame selection (Design
    note 6) then applies to the craft's position (for the server's ship stand-in, `sceneAt`'s local
    body; R03 Design note 7), and to the camera's own only in `free`.

## Tasks

Order and parallelism: T1 first (a pure move). T2.a–e (the guide drafts) need nothing and can run at
any time; T2.f needs R01.T5.c, whose drafts it absorbs. T3 → T4 are Rust; T5 is Rust and protocol.
T6 → T7 → T8.a → T9 are pure TypeScript, and T8.a needs T4's golden. T10 needs T6 and T7's
`pixelSolidAngle`. T11 needs T6 and T7 (its scenes' scripted camera paths are `CameraPose`s). T8.b
needs T8.a and T11.c, whose frame-change scene and hand-set rotation its tests run on. T12 needs
T6–T11 and T13 needs T12. T14 needs R01's adapter. T15 needs T12–T14. T16 needs T5 and T15. T17
needs R03. T18 is last of RM1's; T19, added for RM4, follows R10.T16.g. Every task ends with `just ci` green; TypeScript tasks with
`pnpm typecheck`, `pnpm lint` and `pnpm test`, every export with TSDoc, and component tests by role
and name with `userEvent.setup()` and no snapshot. Every figure turned into a constant is re-checked
against the brainstorm's citation and cited in its doc comment.

### R02.T1 Move `vec3`, `frame` and the direction conventions out of `spatial/`

Move `spatial/vec3.ts` and `spatial/frame.ts` (with their tests) to `geometry/`, rewrite every
import (28 files outside `spatial/` today, among them `lib/orbit.ts`, `lib/system/*`, `lib/galaxy/*`
and `displays/*`, and 19 inside it), and leave no re-export behind.

- Files: `geometry/vec3.ts`, `geometry/frame.ts`, `geometry/frame.test.ts`, and the importers.
- Tests: the moved tests, unchanged.
- Acceptance: `grep -rn "spatial/vec3\"\|spatial/frame\"" apps/hyperion/src/renderer/src` and
  `grep -rn "from \"\./vec3\"\|from \"\./frame\"" apps/hyperion/src/renderer/src/spatial` find
  nothing, and `spatial/vec3.ts` and `spatial/frame.ts` no longer exist (`geometry/`'s own imports
  of `./vec3` are expected); `pnpm test` green with the same test count as before.

### R02.T2 The guide's nine items, drafted for the owner

Docs only, one commit whose message lists the nine items and the nomenclature entries, so that the
owner can accept or revert each; the code does not wait, since each is confined to a label, a
constant or a component. Every item ends in "the owner signs off". Each subtask is one section edit;
acceptance for each is `pnpm format:check` and the quoted strings found by `grep` in
`docs/frontend/ux-guidelines.md`.

- **R02.T2.a Items 1 and 5: the view as a class of display.** In "Graphs, schematics and spatial
  displays", a new "Views" entry: perspective, redrawn every frame, always labelled `VIEW`, **not a
  spatial display**, the list of what it keeps (the contact symbol set, the bracket reticle,
  `--target`, dashed predictions, the frame name, the time, the style and the camera mode, the
  light-time statement off the hull, the canvas paired with a DOM list), that it covers both styles,
  and that the wireframe style follows the ordinary rules for colour, stroke and contrast. Item 5:
  the field of view in degrees and the frame, with a range readout on every target, in place of the
  1-2-5 scale bar. Grep: `not a spatial display`, and `grep -i` for `field of view`.
- **R02.T2.b Items 2, 3 and 4: the image is data, outlines, glare.** In "Colour", the photometric
  image's exception with its honesty rule (decoration labelled beside coverage and setting) and the
  flash threshold binding the image; the casing rule extended to every mark over the image, never a
  blur or a glow, and the `--surface-0` plate for DOM text over it; glare and bloom allowed on the
  image, never on symbology or chrome. Grep: `rendered image is data`, `plate`.
- **R02.T2.c Items 6 and 7: exposure and limited detail.** In "Data states" and "Controls and
  commanding": the exposure as a value with its unit (`EV100`) and automation level (`AUTO`, `MAN`,
  `INHIBITED`, with Design note 11's meanings: who inhibited it and why, `ENABLE` and `INHIBIT` as
  the commands, a system inhibit resuming by itself and an operator's not); `TERRAIN: STREAMING` and
  `TERRAIN: DETAIL LIMITED` as steady annunciations in `--text` on the label block's plate, neither
  a data state nor an alert, with no status colour and never the word "degraded". Grep: `EV100`,
  `TERRAIN: DETAIL LIMITED`.
- **R02.T2.d Item 8: motion for a display that never stops.** In "Motion and sound": a view redraws
  continuously; preset changes and slews are cuts; single-player's optional 0.4 s eased move, off by
  default; the main screen always cuts; under `prefers-reduced-motion` every non-physical motion
  stops (eased moves, idle drift, camera smoothing and automatic camera motion) while camera flight
  itself is never suppressed; readouts stay at 4 Hz. Grep: `eased move`.
- **R02.T2.e Item 9: the main screen.** In "Layout": the main screen has no header strip, work area,
  navigation bar or input, and always shows the status line, the mode banner, the alert annunciator
  and the view's label block with who commands the camera; `NO CARRIER` and the stale `S` on loss of
  link. Its text is sized in minutes of arc at the furthest stated viewing distance, h = 2 d tan(θ
  ÷ 2), from MIL-STD-1472H (15 September 2020, the current revision; researched 2026-09-29): at
  least 20′ (5.8 mrad), because the main screen's text is colour-coded (§5.17.25.14, "when accurate
  color perception is required"), and never below the general 15′ (§5.17.18.2, which sets 10′ as the
  minimum and 15′ as the preferred value); the alert annunciator's warning and caution text 30′ to
  60′, the larger in adverse conditions (§5.7.3.6). The viewing distance is between 3 and 6 screen
  diagonals where it can be chosen (§5.2.2.12.3), and the guide's dark theme stands against
  §5.2.2.12.8.1's preference for dark-on-light, for a night-adapted bridge, which the draft says.
  Grep: `main screen`, `status line`, `MIL-STD-1472H`.
- **R02.T2.f The nomenclature list.** `VIEW` (display), `WIREFRAME` and `PHOTOREALISTIC` (styles),
  `SEAT`, `CHASE`, `FREE` (camera presets), `FOV` (abbreviation), `EV100` (unit),
  `NO IMAGE TO METER`, `POSITIONS AS SEEN FROM SHIP`, `ROTATION NOT YET MODELLED`,
  `EASED CAMERA MOVES` (setting), `TEST HULL`, `TERRAIN: STREAMING`, `TERRAIN: DETAIL LIMITED`,
  `DECORATION ON`, `FROM CAMERA` (range readouts, Design note 17), `SCENE` with `PRECISION TEST` and
  `FRAME CHANGE TEST` (R02.T15.a), `INHIBITED · OPERATOR` (Design note 11), the frame names
  `BODY <designation>` and `GALACTIC` as the view's `FRAME`, the star-source reading of Design note
  16 and the count line `STARS n DRAWN · m WITHOUT V · RADII e/d/c/a` (R02.T16.b). R01's drafts (its
  T5.c: the `GRAPHICS` fault and mode wording) are absorbed into the same pass and re-checked
  against this list. Grep: `SEAT`, `EV100`, `GRAPHICS DEVICE LOST`.
- Files: `docs/frontend/ux-guidelines.md`.

### R02.T3 Body-fixed position types in `coords`

Add `coords/body_fixed.rs` with `BodyFixedPosition`, `BodyFixedVector`, `BodyVector` and
`BodyFixedRotation`, re-exported from `coords`. `from_rows` refuses a matrix that is not orthonormal
to 10⁻¹² or has determinant below zero (`BuildRotationError`). Products are written out in a fixed
order, `r[0][0]*x + r[0][1]*y + r[0][2]*z`, with no `mul_add`. The module documentation says why it
is a position type and not a fourth frame: the camera and every craft stay in the non-rotating body
frame, which has no rotational fictitious forces (it is free-falling, not inertial, so the other
bodies' tidal term remains; Design note 6). `compile_fail` doctests show that a `BodyFixedPosition`
cannot be added to a `BodyPosition` nor converted without a rotation.

- Files: `crates/hyperion-sim/src/coords/body_fixed.rs`, `coords/mod.rs`,
  `crates/hyperion-sim/tests/golden/coords/body_fixed.golden`, and
  `crates/hyperion-sim/tests/body_fixed_golden.rs` for it (named `*_golden.rs` so that R04's
  `--test '*golden*'` narrowing, if it is taken, keeps it).
- Tests: identity round trip bit for bit; the direction: a body turned +90° about its pole (+z),
  whose rotation's columns are the fixed axes in the body frame, maps the body-fixed prime-meridian
  point x̂ by `to_body` to ŷ exactly, and `to_body_fixed` maps ŷ back to x̂; a rotation built from
  Earth's pole and a prime-meridian angle of 2.2 × 10⁵ rad (the brainstorm's century) reduced by
  the caller round-trips points at 6,371 km to 10⁻⁸ m per component (researched 2026-09-29: one
  `f64` ulp there is 9.3 × 10⁻¹⁰ m, the three-term dot products bound the round trip at 2√3 γ₃ ‖p‖
  = 7.4 × 10⁻⁹ m plus 1.2 × 10⁻⁹ m of orthonormality error, after Higham, _Accuracy and Stability of
  Numerical Algorithms_, 2nd ed., §3.1; 10⁵ simulated points erred by up to 2.8 × 10⁻⁹ m, and 16%
  exceeded 10⁻⁹ m, which stays the size of one rotation's error, not of a round trip; a per-ulp
  bound is wrong for components near zero); a non-orthonormal matrix and a reflection
  are refused; the golden pins ten conversions.
- Acceptance: `cargo test -p hyperion-sim coords::body_fixed` and the golden test pass; `just ci`
  green. `GENERATOR_VERSION` unchanged.

### R02.T4 The body-frame selection rule

**R02.T4.a The rule.** `planetary/body_frame.rs` (not `frame.rs`, beside P14.T14.c's
`planetary/frames.rs`):
`BodyFrameCandidate::new(id, parent, distance, hill_radius)` (refusing a distance that is not
finite and non-negative and a Hill radius that is not finite and positive, as `FrameCandidate::new`
does for its distance and tidal radius), `BODY_FRAME_ENTRY` = 0.9 and `select_body_frame` per Design
note 6: of the candidates whose ratio is within entry, or within 1 for the current frame and its
ancestors, the deepest in the parent chain wins; at equal depth, the smallest ratio, a rival taking
over only at (1 − `FRAME_HYSTERESIS`) of the current one; the lower ID on an exact tie; after
leaving a sphere the rule re-runs with no current frame. Distances are geometric and present. The
answer does not depend on the candidates' order. The doc comment cites the brainstorm, the galaxy
rule it follows, and says the boundary is a precision device and a body frame free-falling, not
inertial.

- Tests: Earth–Moon numbers (Earth's Hill radius 1.5 × 10⁹ m, the Moon's about 5.8 × 10⁷ m, both
  recomputed by `hill_radius`): a camera arriving from Earth's frame takes the Moon's at 0.9 of the
  Moon's Hill radius and not at 0.95; once in the Moon's frame it stays at 0.95 and returns to
  Earth's at 1.01; a camera outside every sphere is in the system frame; two co-orbital siblings
  with overlapping spheres hand over only at a tenth's advantage, and by ID only on an exact tie; a
  massive moon, Charon-like (sphere 6.7 × 10⁶ m against its planet's), nests as the Moon does; the
  answer does not depend on the candidates' order (`order::assert_order_independent`).
- Acceptance: `cargo test -p hyperion-sim planetary::body_frame`.

**R02.T4.b The golden for the TypeScript twin.** `tests/body_frame_golden.rs` writes
`tests/golden/frame/body_frames.golden`: 200 cases drawn from the testkit's `lcg` (so no domain tag
is registered) (candidate sets with nesting, the current
frame, the answer), one per line in a documented text form.

The TypeScript twin skips the golden's `# generator_version` header line.

- Acceptance: the golden test passes natively; `just test-wasm` passes it on wasip1 by hand, or
  `just ci` once R04.T7 has put the sim's fast goldens under wasip1 there.

### R02.T5 The absolute V magnitude on the stellar brief (a named ask of galaxy plan 06)

If plan 06 has not added it, add `absolute_v_mag: Option<f32>` to `StellarBriefDto`, skipped when
`None` (the form in Provides). `brief_dto` computes it from the brief's log L and T_eff, as plan
06's `absolute_magnitude_v` does from a state, and like it gates on the primary being a living star
first: `absolute_bolometric_magnitude` and `bolometric_correction_v` alone both return values for a
white dwarf (positive luminosity, tabulated T_eff; `stellar/photometry.rs`), and only
`absolute_magnitude_v`'s `phase().is_living()` check excludes it. So the field is absent for a brief
whose kind is not a living star (white dwarfs, neutron stars, black holes, nothing), and where
either function has no value (below 1,710 K). Run `just gen-protocol`. The field is optional, so
`PROTOCOL_VERSION` stays at 2 (`crates/hyperion-protocol/src/lib.rs`).

- Files: `crates/hyperion-protocol/src/stellar.rs`, `crates/hyperion-server/src/convert/stellar.rs`,
  `packages/protocol/src/generated/StellarBriefDto.ts`.
- Tests: the wire form with and without the field; the Sun-like brief gives 4.83 ± 0.01 (the
  photometry doctest's figure); a white dwarf's brief, whose log L and T_eff are both present, has
  no field; a range request with `include_stellar`
  carries it on every row with a brief.
- Acceptance: `cargo test -p hyperion-protocol stellar` and `cargo test -p hyperion-server convert`
  pass; `just gen-protocol-check` clean.

### R02.T6 Positions, differencing and narrowing (`view/coords/`)

**R02.T6.a Position types and the galactic delta.** `ViewPosition`, `FrameOrigins`, `Rotation3` (a
row-major `f64` triple of rows, built only from an orthonormal matrix), `galacticDeltaM` (cells
subtracted before offsets, `METRES_PER_LIGHT_YEAR` from `@hyperion/protocol`), and the conversions
between the four kinds given `FrameOrigins`.

- Tests: a point 60,000 ly from the centre and 1 m from the camera differences to 1 m within 2 m
  (the galactic frame's resolution); system ↔ body round trips to 10⁻⁶ m at 30 au; body-fixed ↔ body
  through a rotation matches the sim's `body_fixed.golden` to 10⁻⁹ relative.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/coords`.

**R02.T6.b Camera-relative differencing and the origin convention.** `relativeToCamera`, `narrow`,
`OriginRelative` and `originMinusCamera`, per Design notes 1 and 2, with the `craft` camera frame of
Design note 22 differenced as (p − craft) − offset.

- Tests (the brainstorm's "Precision, as arithmetic"): a camera at 6,371 km from a body's centre
  keeps two features 1 cm apart distinct after narrowing, and the naive path (narrow both, then
  subtract) merges them, since `f32` spacing there is 0.5 m; at 1 km from the camera the narrowed
  spacing is 0.06 mm and at 1,000 km 6 cm (IEEE `f32`, `Math.fround`); an `OriginRelative` patch 1
  km across at a planetary radius reproduces its vertices to 1 mm; with the ship 1 ly from the
  barycentre in the system frame, the own hull at 1 m from a seat camera in the `craft` frame stays
  within 0.1 px, while the same pose held in the system frame errs by metres.
- Acceptance: the vitest run above;
  `grep -rn --include=*.ts --exclude=*.test.ts --exclude-dir=engine "Math.fround" apps/hyperion/src/renderer/src/view`
  finds only `view/coords/narrow.ts`, and the same grep for `new Float32Array` finds only
  `narrow.ts`, the matrix builders in `view/camera/` (whose inputs are unit quaternions and angles,
  not positions) and GPU buffer packing under `view/wireframe/`, whose inputs are already narrowed.
  Tests and R01's `view/engine/` are excluded because they narrow no position.

### R02.T7 Projection, view rotation and the depth policy

**R02.T7.a Camera maths.** `Quaternion` (normalised on construction), `viewRotation`,
`perspectiveReversedInfinite`, `project`, `pixelSolidAngle`, `NEAR_PLANE_M` = 0.1, `FOV_STEPS_DEG` =
10, 20, 30, 45, 60, 90, 120 with 60 the default.

- Tests: the matrix of Design note 4 against hand values at 60° and 16:9; a point at the near plane
  projects to depth 1, one at 1 au to 6.7 × 10⁻¹³ within 10⁻⁶ relative; with the camera 1 au from
  its frame's origin, the rotation-only path keeps a point 1 km from the camera within 0.1 px while
  a naive translated matrix errs by more than 1 px (Design note 3: a 16 km step at 1 km, far off the
  screen); the centre pixel of a 1920 px, 60° view subtends 3.62 × 10⁻⁷ sr within 0.5% and a 16:9
  corner pixel, at θ = 33.5°, 0.580 of that (cos³θ); the view basis is right-handed.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/camera`.

**R02.T7.b Depth constants, ordering and transparent layers.** `view/depth/`: the constants,
`separable`, `occluderRadius` (Design note 5), and `transparentLayerOrder`: opaque first; then per
body, back to front by the distance of the body's centre; within a body, the shells above the camera
by descending altitude, then the planes (rings), then the shells below the camera by ascending
altitude; every transparent layer tests depth and writes none (brainstorm, "Depth"). Every shell
above the camera is farther along a shared ray than every shell below it, so the above group goes
first; the rings' place between the groups is a heuristic. (Corrected in RM1 validation: the text
first had the two groups the other way round.) R05, R07, R08 and R11 consume it.

- Tests: surfaces 1 m apart are separable to 10⁶ m and 1 km apart to 10⁹ m (Reed 2015 through the
  brainstorm); `occluderRadius` keeps a graticule point on the front hemisphere at least 4 × 10⁻⁶ d
  in front of the occluder at 400 km, 10⁸ m and 1 au; a camera between two cloud shells orders them
  as stated; the order is a function of the layers and the camera alone.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/depth`.

### R02.T8 The camera's frame selection and rebasing

**R02.T8.a The twin.** `selectCameraFrame`, the TypeScript twin of `select_body_frame`, and the
tidal-radius clamp of Design note 7; the camera feeds the twin the bodies' drawn centres, the sim
their geometric ones (Design note 6, as amended).

- Tests: every line of `body_frames.golden` (read with `?raw`, as `lib/orbit.test.ts` reads its
  golden) gives the sim's answer.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/camera/frames.test.ts`.

**R02.T8.b Rebasing as one event.** `rebase(pose, nextFrame, origins)` re-expresses the camera's
position in the new frame in `f64` and returns a `FrameChange` that invalidates every cached
camera-relative quantity at once; nothing is shifted incrementally in `f32`.

- Tests (the brainstorm's frame-change test): along a scripted path from the system frame into a
  planet's Hill sphere and out, with hysteresis, the `f64` vector from the camera to a fixed
  landmark on the body is continuous to 1 mm across each change and its projection to 1 px; the same
  for a free camera whose frame changes apart from the own ship's; a grounded craft's `body_fixed`
  position is constant while its body-frame position moves at ω × r, with ω from the kept scene's
  hand-set rotation.
- Acceptance: the vitest run above.

### R02.T9 Presets, cuts and the free camera

**R02.T9.a Camera state.** `CameraState { preset, target, style, role, pose }` with `style` a
`RenderStyle` of `"wireframe"` only and `role` a `ViewRole`, `"eye"` for the single-player cockpit
view and `"camera"` otherwise; `seat` (fixed to the own ship's hull at its eye point, looking
forward, aft or at the target), `chase` (an offset in the own ship's frame), both in the `craft`
camera frame (Design note 22), and `free` (detached, a pose in the scene's frames, or in the `craft`
frame while it orbits a target craft); `cutTo(state, preset | target)`; the `EASED CAMERA MOVES`
setting (0.4 s, off by default, never under reduced motion). `seat` is the default preset where
there is an own ship (both brainstorms: "The free camera", "The view outside"); with no own ship
only `free` is offered, and is the default. `ViewId`, a view's identity within the client, which
`CameraReporter` and R07 key on, is defined here.

- Tests: each preset's pose from a scene; a new view with an own ship starts in `seat`, one without
  in `free`; a cut changes the pose in one step; an eased move
  lasts 0.4 s and is a cut under reduced motion; `seat` and `chase` are refused with no own ship.

**R02.T9.b Free flight.** `stepFreeCamera(state, input, dtS, reducedMotion)`, integrated at display
rate: translation rate commanded in metres a second on a logarithmic scale (so one control spans a
metre a second to a tenth of the system across in seconds), rotation in degrees a second, an
acceleration ramp and damping that are removed under reduced motion (Design note 18); clamped to the
system's tidal radius; re-selecting the camera's frame each step.

- Tests: pose after a fixed input sequence at 60 Hz and 144 Hz agrees within 10⁻⁶ relative; with
  reduced motion, motion starts and stops on the frame input starts and stops; the clamp holds.

**R02.T9.c Keyboard bindings.** A pure map from keys to camera inputs, split as plan 05's design
note D3 splits the chart's: the single keys for presets, next and previous target and field of view
steps act while `VIEW` is visible, and the flight keys (translate, rotate, roll, rate up and down)
only while the view's canvas has focus, as the chart's arrows do; all ignore modified events and
text inputs.

- Files (all of T9): `view/camera/state.ts`, `view/camera/freeCamera.ts`, `view/camera/keys.ts` and
  their tests.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/camera`.

### R02.T10 Photometry, exposure and the tone curve

**R02.T10.a Magnitude to pixel.** `V0_ILLUMINANCE_LX`, `apparentV`, `illuminanceLx`,
`psfPixelWeights`, `pixelLuminance` (Design note 10). Re-check the 2.54 µlx zero point against the
brainstorm's citations (Cox 2000 §15; Crumey 2014; the Sun's V = −26.76 of Willmer 2018 giving
about 1.28 × 10⁵ lx) and cite them.

- Tests: V = 0 gives 2.54 × 10⁻⁶ lx; V = −26.76 gives 1.28 × 10⁵ lx within 1%; a mag 6.5 star wholly
  in the centre pixel of a 1080p 60° view is 1.76 × 10⁻² cd/m² within 1%; PSF weights sum to 1
  within 10⁻⁹ at 100 sub-pixel positions, and the brightest pixel's weight varies by less than a
  factor of 2.5 across them; and the stronger test, that the display value summed after the tone
  curve over a 7 × 7 quad stays within 0.90–1.05 of the centred star's across those 100 positions
  for every star from V 6.5 to −1.46 at EV100 −1 to +2 whose centred peak is at least 10⁻³
  display-linear (Design note 10's visible stars; the invisible ones, V 6 and fainter at EV100 +1
  and above, only within 0.8–1.25).

**R02.T10.b Exposure.** `ev100FromTriple`, `ev100FromAverageLuminance`, `exposureScale`, and
`ExposureControl` with its transitions (Design note 11): `MAN` from any state by the operator,
`AUTO` only with a metering source, `INHIBITED` by the operator's `INHIBIT` or on the loss of the
source, each carrying who set it and why, and `ENABLE` clearing it; `DEFAULT_MAN_EV100` = −1. Cite K
= 12.5, q = 0.65, the 78 and the 9.6 × average white point to Filament's "Physically based camera"
sections and bruop.github.io/exposure.

- Tests: f/1, 1 s, ISO 100 is EV100 0; f/16, 1/100 s, ISO 100 is about 14.6; a metered average
  of 12.5 cd/m² is EV100 6.64; the white point is 9.6 × the average within 1%; the state machine's
  transitions, including `AUTO` refused with `NO IMAGE TO METER`; a system inhibit resumes `AUTO`
  when the source returns and an operator inhibit does not; the reason is shown with the level.

**R02.T10.c Tone curve and pre-exposure.** `toneCurve` and `toneCurve.wgsl`'s `agx`, the full AgX
colour function of Design note 12, ported from Filament's `ToneMapper.cpp` (`AgxToneMapper`) with
its header and a `NOTICE` entry at the repository root holding the Apache-2.0 attribution, its
constants cited there, and the sprite path's `max(agx(L) − agx(0), 0)`;
`HDR_COLOUR_FORMAT` with its alpha left to R07, `preExpose` with its clamp to 65,504 (the
`rgba16float` maximum).

- Tests: grey inputs are monotone above the toe's recovery at input 3.4 × 10⁻⁴; `agx(0)` is
  2.53 × 10⁻⁶ per channel and the sprite path's value at 0 is 0; the output saturates at 0.961 for
  grey; the sigmoid alone maps the log-encoded 0.18 (x = 10 ÷ 16.5) to 0.4971 and display-linear
  0.2148; the full function maps linear grey 0.18 to 0.2148 per channel within 10⁻⁴ (Filament's
  rounded Rec. 709 ↔ 2020 constants split the channels by 1.4 × 10⁻⁵); the inset and outset rows as
  applied sum to 1 within 10⁻⁶ and the Rec. 709 ↔ 2020 rows within 2 × 10⁻⁴; the WGSL function and
  its twin agree at 64 points when the shader is run on SwiftShader in R02.T14.c; a Sun's disc at
  2 × 10⁹ cd/m² under a dark-sky exposure is clamped to 65,504 before storage; `DEFAULT_MAN_EV100`
  puts Sirius's centred peak at 0.957 ± 0.002 and a mag 6.5 star's at 5.2 × 10⁻³ ± 2% (Design
  note 11).
- Files (all of T10): `view/photometry/*.ts` and tests, `view/shaders/toneCurve.wgsl`.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/photometry`.

### R02.T11 The view scene, hull outlines and the kept scenes

**R02.T11.a The model.** `ViewScene` (bodies with radius, Hill radius, parent, rotation or `null`;
rings; orbits; craft with `HullOutline`, pose and predicted path as `CraftPose`s (R03's
`predictedPath`, or none); stars as direction, distance and absolute V; the own ship; the time, time
rate and provenance `kept` or `server`), `HullOutline`, `TEST_HULL`, and `test/viewFixtures.ts`.
Tests: `HullOutline` refuses an edge or face index out of range; `TEST_HULL` is 20 m long with its 1
m plate at the seat's eye point; the fixtures build a valid scene with no argument.

**R02.T11.b The precision scene.** `precisionScene()`: the test hull's plate 1 m from the seat's eye
point, a moon at 10⁸ m and a planet at 1 au in one frame, with a scripted camera path that
translates and rotates. Tests: along the path every mark's projection moves smoothly, with no step
larger than 0.1 px beyond the path's own motion between consecutive frames; the plate, the moon and
the planet are pairwise separable in depth by Design note 5; the plate's hidden edges are hidden by
its faces. _R07.T16.e makes the plate a window, which hides nothing; these tests move to the hull's
opaque faces (decision-r07-t16a, item 3)._

**R02.T11.c The frame-change scene.** `frameChangeScene()`: a planet with a hand-set rotation, a
moon inside its Hill sphere, a landmark on the planet and a grounded test craft, with a camera path
that crosses the moon's and the planet's Hill spheres both ways. Its tests are R02.T8.b's, run on
this scene.

- Files (all of T11): `view/scene/*.ts`, `view/scenes/precision.ts`, `view/scenes/frameChange.ts`
  and tests, `test/viewFixtures.ts`.
- Acceptance:
  `pnpm --filter hyperion exec vitest run src/renderer/src/view/scene src/renderer/src/view/scenes`.

### R02.T12 The wireframe's geometry

**R02.T12.a Bodies.** `bodyRegime`, `graticule` (Design note 13: adaptive subdivision to a 0.25 px
sagitta in `f64`, analytic hemisphere visibility, the limb), `ringEllipse`.

- Tests: a body 400 km below the camera has a limb within 0.25 px of the true horizon circle; no
  graticule point on the far hemisphere is emitted; the regime changes at 3 and 8 px (8 × the line
  scale since R07.T16.g); a rotated body's prime meridian follows its rotation.

**R02.T12.b Orbits, hulls and culling.** `orbitPath` from `lib/orbit.ts`'s propagation, sampled by
screen-space error rather than a fixed count; `hullEdges`; the frustum and limb culling predicates
of Design note 8. Tests: an orbit's sampled path stays within 0.25 px of the propagated curve with
fewer points far away than near; `hullEdges` returns every edge of `TEST_HULL` once; the culling
cases the brainstorm names ("Culling"): a mark larger than the frustum is kept, a camera inside a
body's Hill sphere and inside a body's bounding sphere keeps it, and the horizon test at grazing
altitude hides a mark just behind the limb and keeps one just above it.

**R02.T12.c Symbology.** The bracket reticle for the selection, the destination reticle in
`--target`, target brackets with range and closure rate, the own ship's flight path marker for its
velocity against the frame's reference where an own ship exists, and a mark per body below 3 px from
`spatial/symbols.ts`. Tests: the bracket reticle encloses the selected mark's projected position;
the destination reticle is in `--target`; the flight path marker projects the own ship's velocity
direction and is absent with no own ship; a body at 2 px is its symbol, one at 4 px is not.

- Files (all of T12): `view/wireframe/{bodies,orbits,hulls,cull,symbology}.ts` and tests.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/wireframe`.

### R02.T13 The draw list

`buildWireframeDrawList(scene, camera, viewport, tokens)`: line batches (width, casing width, colour
token, dash pattern for predicted paths only), depth-only occluders (spheres by `occluderRadius`,
hull faces with the occluder pass's `depthBiasAway`, two-sided), star sprites (pre-exposed linear
colour and sub-pixel position), in the order opaque occluders, lines, sprites, all `f32` and
camera-relative. It reads colours through plan 05's `readTokens` names, never literals.

- Tests: the list is a function of the scene, camera, viewport and tokens alone; orbits are
  `--text-muted` solid, the selected orbit `--text` 2 px; a mark over a star sprite is cased; no
  batch holds a coordinate larger than the scene's largest camera-relative distance narrowed; a
  craft's predicted path (in a server scene R03's `predictedPath(craft, untilS)`, the craft's
  `planned_path` or its extrapolated pose; in a test a fixture craft's), is the only dashed batch;
  the low setting caps sprites at 2,000 by flux.
- Files: `view/wireframe/drawList.ts` and its test.
- Acceptance:
  `pnpm --filter hyperion exec vitest run src/renderer/src/view/wireframe/drawList.test.ts`.

### R02.T14 WGSL shaders and their submission through R01's adapter

**R02.T14.a Lines.** `lines.wgsl` per Design note 9, registered through R01's WGSL pipeline API,
with the depth state of Design note 4 (`greater-equal`, no write).

**R02.T14.b Occluders and sprites.** `occluder.wgsl` (depth-only, colour writes off, two-sided; the
hull variant with `depthBiasAway { constant: 128, slopeScale: 2 }` of Design note 5 (raised to 3 by
R07.T16.a, then moved into the fragment by R07.T16.d), never on a line pass) and `starSprite.wgsl`
(PSF weights and `agx`, additive in linear light through the sRGB view R01 provides, depth-tested,
no write).

**R02.T14.c Smoke on SwiftShader.** In R01's headless harness, render the first frame of each kept
scene, the precision scene and the frame-change scene, and read each back: every texel finite; the
depth buffer holds 0 where nothing was drawn; the casing texels around a line are `--surface-0`; the
tone curve's WGSL output at 64 luminances equals its twin within 10⁻⁵; a texel at the near plane
reads depth 1 and +y is up on screen (no half-Z conversion or Y flip was added over the frozen
projection); a face with its own edge, and a second edge 4 × 10⁻⁵ of the distance behind it
(beyond the bias's worst case, 2 × 128 × 2⁻²³ = 2⁻¹⁵ ≈ 3.05 × 10⁻⁵, Design note 5), at 1 m and at
10⁸ m, shows the first edge and hides the second. Properties only, never a stored image.

- Files: `view/shaders/*.wgsl`, `view/wireframe/submit.ts` (the only file that calls R01's adapter),
  the smoke test in R01's harness directory.
- Acceptance: the smoke recipe R01 names passes, and R01's `view/engine/engineBoundary.test.ts`
  passes over the new files: no engine type crosses into `view/` outside R01's
  `view/engine/babylon/`.

### R02.T15 The `VIEW` display

**R02.T15.a Shell and wiring.** `DisplayId` gains `"view"` (`View`, `F4`); `ViewDisplay` loads the
engine lazily through R01, shows R01's fault state or `PENDING` in its place, and renders a kept
scene chosen from a `SCENE` selector (`PRECISION TEST`, `FRAME CHANGE TEST`) until R02.T17 adds the
server's, under the guide's training banner.

**R02.T15.b The canvas and its list.** `ViewCanvas` (focusable, named per Design note 17),
`ViewMarkList` (windowed `listbox` of bodies and craft with keyboard selection that moves the
bracket reticle, range readouts), and selection from the canvas by pointer through a pure pick over
the draw list's anchors, as plan 05's `pick` does.

**R02.T15.c The label block and the exposure instrument.** `ViewLabelBlock` with Design note 16's
lines at 4 Hz through `useThrottledValue`; the exposure panel showing `EV100 −1.0 MAN` with its
triple, `AUTO` unavailable with its reason, `ENABLE` and `INHIBIT` as its commands and the
`INHIBITED` reading with who set it; camera controls for preset, target and field of view, each a
button reachable by keyboard with its key shown.

**R02.T15.d Motion and settings.** The redraw loop runs only while visible; `EASED CAMERA MOVES` as
a setting; `prefers-reduced-motion` honoured per Design note 18, tested through `stubMatchMedia`.

- Files: `displays/view/*.tsx`, `lib/displays.ts`, `App.tsx`, and tests.
- Tests: the display switches on `F4`; the list and the canvas select the same mark; the label block
  shows each line of Design note 16 in its condition; keyboard-only operation reaches every camera
  control; reduced motion turns eased moves into cuts; no text is drawn into the canvas.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/displays/view`; the
  console-ux skill's lint, contrast and glyph scripts pass on the new components.

### R02.T16 The interim star field

**R02.T16.a The queries.** `useInterimStars`: Design note 19's four `systems_in_range` requests (`e`
620, `d` 360, `c` 210 and `a` 60 ly) with `include_stellar`, merged by ID, re-sent on a change of
system; a request answered `over_limit` at its floor retried once at r × (0.9 × 20,000 ÷ Σ
expected)^⅓; rows without `absolute_v_mag` dropped and counted. Every request sets `limit` to
20,000, the server's `MAX_CENSUS_LIMIT` (`crates/hyperion-server/src/limits.rs`): the field is
required on the wire, and the census's own default of 4,096 would void Design note 19's radii.
Re-measure the four queries' census counts and server times on the Milky Way fixture near the Sun,
the times on a quiet machine (Design note 19's are provisional, taken under shared load), the
brief-building time of the remnant-heavy `e` query included (`limits.rs` states about a second per
1,024 dead rows), and count the rows at V ≤ 6.5; record the figures in this plan's Verification.

**R02.T16.b Sprites and label.** Stars into the scene as direction and apparent V, drawn by the
sprite shader through the exposure; the label's star-source line; the count line
`STARS n DRAWN · m WITHOUT V · RADII e/d/c/a` with the radii used.

- Files: `view/stars/interim.ts`, `displays/view/useInterimStars.ts`, tests with `FakeWebSocket`.
- Tests: the four requests' shapes, each with `limit` 20,000; merging keeps one row per ID; a
  `FakeWebSocket` census answer of `over_limit` triggers one retry at the shrunk radius and no
  second; a row without a magnitude is not drawn and is counted; the label reads as stated, with the
  radii used.
- Acceptance:
  `pnpm --filter hyperion exec vitest run src/renderer/src/view/stars src/renderer/src/displays/view`;
  the measured counts are in Verification.

### R02.T17 Generated scenes from R03's subscription

Once R03's scene topic lands: `view/scene/fromServer.ts` turns R03's client scene into a `ViewScene`
(bodies from their orbital elements through `lib/orbit.ts` at R03's render time, each at its granted
`level`, a `seen` body at its server-given apparent position only; radii, Hill radii, rings;
`sceneAt`'s `hillRadiusM`, a `null` one leaving the body out of frame selection, which measures
to the drawn centres while `sceneAt` chooses the local body on geometric ones (Design note 6, as
amended); craft when they exist; the ship stand-in as the own ship), the ship's local body drawn from `sceneAt`'s `geometricM`
and every other body, a free camera's own local body included, from its `apparentM`, the `SCENE`
selector gains the server's scene for the open system, and each local view's pose is handed to
`CameraReporter`. Graticules stay still under `ROTATION NOT YET MODELLED` until P14.T14.c.

- Tests: a scene fixture this task builds by hand from R03's DTOs (`SceneStateDto` with a
  `SceneSystemDto`, then `SceneNotificationDto`s of `SceneBodyDto`s), since R03 provides no
  builders, yields geometric body positions equal to the `SYSTEM` display's orbit map at the same
  time to 10⁻⁹ relative; the ship's local body is drawn at its `geometricM` and a free camera's own
  local body, when it is another, at its `apparentM`; the camera report carries the pose on each
  frame change and at R03's stated rate; a body with a `null` `hillRadiusM` is never the camera's
  frame; the view draws at `frameAt(nowMs)` each frame.
- Acceptance: `pnpm --filter hyperion exec vitest run src/renderer/src/view/scene
src/renderer/src/displays/view src/renderer/src/App.test.tsx` (the `TRAINING` banner's three
  tests, delegated decision 3).

### R02.T18 Recorded runs, by hand

On the development machine (RTX 3080), and on the UHD 620 by the owner, with the settings recorded
(the 4 ms target of Design note 21 is the UHD 620's, the 3 ms the discrete GPU's):

- **The precision scene.** The camera translates and rotates along its path: no depth fighting
  between plate, moon and planet, no visible jitter at 1 m, 10⁸ m and 1 au. Recorded as pass or fail
  with the machine, driver and build.
- **The frame-change scene.** The landmark's projected position is watched across each boundary
  crossing: no visible jump.
- **The exposure.** The default `MAN` EV100 against the interim star field near the Sun: faint stars
  visible, Sirius-class stars unclipped; if the default is wrong, change it and record why.
- **Performance.** GPU time per frame of the precision scene and of a generated system with its star
  field, at 1080p, high and low settings, and frame intervals at the 50th, 95th and 99th
  percentiles, on a quiet machine with no other test run sharing it, against Design note 21's 4 ms.
- **The server's scene, for the runs that need it.** `just server`, then `just place-ship`, then
  `just client`, F2, `OPEN` the universe `place-ship` names (`Dev Fixture`), and F4: `VIEW` then
  draws the server's scene of FPF 1Z0P1Z D-35 with the system's first planet straight ahead from
  the seat, and no `TRAINING` (R03.T6's note; `docs/development/running.md`, "Seeing a generated
  system in `VIEW`"). Without `just place-ship` the stand-in is in no system and `VIEW` stays on its
  kept scene. Run it again after each server start; `--look-at barycentre` looks at the star of a
  single system.
- Files: this plan's Verification, "Recorded runs" table. R12 consolidates.
- Acceptance: the table has one row per run, and every failure is filed as a finding against the
  task that owns it.

### R02.T19 The datum on the body's spheroid

New, 2026-10-27, from this plan's open ask "An oblate graticule" (Risks), R07's Risks
("Oblateness beyond the image": off by up to 6,000 km on Saturn) and R10.T16.g's measurement on
`TEST SATURN` (`decision-r08-approximate-plate.md` §7, item 2). It blocks RM4's close. It is low in
severity, a visibly wrong picture: seen equator-on at 482 Mm, 1920 × 1080 at 60°, the sphere's
outline stands 20.53 px beyond the figure's at the poles (an apparent semi-axis of 209.55 px
against 189.02). Its limb's cased band, stroked inside the sphere since R10.T16.g, leaves the
figure from 33.7° of position angle to the poles, and so covers the air's glow again there (plan
10's Risks, "Deferred findings (2026-10-13 rule) (R10.T16.g)").

- **The scope.** A body's limb and graticule are drawn on its spheroid (R07's `BodyFigure`: its
  equatorial and polar radii and its pole), in both styles, in place of the sphere of its
  equatorial radius:
  - the limb is the spheroid's horizon from the camera;
  - the graticule's runs are faced by the spheroid's normal;
  - the occluder is the spheroid, with the stretch T16.f's surveyed datum already carries (a ÷ c
    along the pole).
- **Over the image**, R10.T16.g's inside rule and its small-body threshold
  (`DATUM_OVER_IMAGE_RADIUS_PER_REACH`) apply to the spheroid's outline.
- **A sphere's lines are unchanged**, as the tests show.
- **Tests:** on `TEST SATURN` (`SATURN_OBLATE_SPHEROID`, 60,268 by 54,364 km) equator-on and
  pole-on, the limb meets T16.g's tolerance inside the figure's outline at every point (δ_limb to
  δ_limb + 0.5 px), and every graticule point lies on the spheroid to 10⁻⁹ of its radius. Every
  graticule run's points stand at least their own reach inside the spheroid's outline, on its
  conic, at the field's centre, near a corner of a 60° field and in a 120° field, as T16.g's tests
  do: only the exact cut may end a run (`decision-r02-t19-leans.md`, "Plan 02's T19 entry").
- **Files:** `view/wireframe/{bodies,drawList,cull,submit}.ts`, `view/shaders/occluderSphereHit.wgsl`
  and its two users, `smoke/datumFrame.ts`, `smoke/page.ts`, `docs/frontend/ux-guidelines.md`, and
  their tests.
- **Acceptance:** `pnpm test` and `just test-render`, with T16.g's render check
  (`R10.T16.g the datum inside the figure`, moved to part 10) run on `TEST SATURN`.
- **Ruled** (`decision-r02-t19-leans.md`, 2026-10-27): the parallels planetocentric; the spheroid's
  axis the image's, `figurePole`, a flattened body with no rotation drawn about it; the cut on the
  outline's least semi-axis; the occluder's stride named and its altitude stretched; the smoke's
  `TEST SATURN` frames airless, in T16.g's group, which moves to part 10.

#### R02.T19.b The datum's captures

New, 2026-10-30, assigned by main from the research advice of 2026-10-29 on Electron in the cloud
pods (its brief B): T19's datum on `TEST SATURN`'s spheroid, saved as `VIEW` draws it, for main's
look, from the smoke harness, which runs in a pod where `VIEW` itself cannot.

- **The captures.** `just test-render --part=1 --captures=<dir>` also saves
  `datum-saturn-<style>-<framing>` for each variant: `TEST SATURN` (60,268 × 54,364 km) centred in
  a 1280 × 720 view at a 60° field from a range where its disc fills about half the view's height,
  equator-on (the pole up the view) and pole-on (looking down the pole), lit from behind the camera
  and to one side; through `PhotorealRenderer` with `overlaySubmission` (the datum inside the
  figure, `datumInsideAt`) and through `WireframeRenderer` (the limb centred). Eight PNGs: two
  styles × two framings × the two variants.
- **The captures' time.** If twice the capture groups' new total passes `CAPTURES_WATCHDOG_MS`,
  it and `testRender.sh`'s `captures_allowance_s` rise together.
- **Where.** `captureDatum(engine)` in `smoke/datumFrame.ts`, beside `checkDatumFrame`, and the
  group `R02.T19 the datum captures` in `smoke/page.ts`, part 1, under `captures`. Done when a run
  of part 1 with the captures saves the eight PNGs and `just test-render` passes.

_Built 2026-10-30._

## Verification

- `just ci` green after every task; the TypeScript and Rust tests above are the automatic proof of
  the foundations: precision as arithmetic, projection, rotation-only view, depth ordering,
  frame-change continuity to 1 mm and 1 px, body-fixed positions constant under rotation, photometry
  and exposure against hand values with citations.
- The TypeScript twin of the body-frame rule agrees with every line of the sim's golden, and the
  golden passes on wasip1 (`just test-wasm` by hand, or in `just ci` once R04.T7 lands).
- The SwiftShader smoke test (R02.T14.c) completes a frame of each kept scene with only finite
  texels. Since RM1 validation the harness also checks, on the run's adapter, that a sphere
  occluder's depth at a diagonal texel is pushed by its slope's magnitude (within a tenth of the
  difference from the old larger-component form), and that a star sprite at (32.3, 20.8) px peaks in
  its own pixel, lights nothing outside its 7 × 7 quad, and sums to `spriteToneCurve` of its
  PSF-weighted colour within 0.5 %: twelve R02 checks in all.
- The recorded runs of R02.T18, below. No golden image is stored anywhere.
- **R02.T16.a's census, measured 2026-10-02** (RM1 validation m4), at generator version 18, build
  e4c5cfc, now c18c3708, on the Milky Way fixture with Design note 19's seed `0x0311_1000_0000_0000`
  at the Sun-like point [0, 26,000, 0] ly and time 0, through the server's own `systems_in_range`
  path (`range_query`, `range_brief`, `systems_in_range`) with `limit` 20,000 and `include_stellar`,
  by a scratch test that was not committed. The counts are exact for the seed; the times were taken
  on the shared machine, a release build, and stay provisional.

  | Query         | Layers included (expected → returned)                           | Rows   | With V | Range query | Briefs   |
  | ------------- | --------------------------------------------------------------- | ------ | ------ | ----------- | -------- |
  | `e` to 620 ly | E 15,160 → 15,189                                               | 15,189 | 11     | 42 ms       | 2,730 ms |
  | `d` to 360 ly | D 11,349 → 11,411; E 3,138 → 3,126                              | 14,537 | 306    | 36 ms       | 2,218 ms |
  | `c` to 210 ly | C 11,260 → 11,131; D 2,310 → 2,318; E 639 → 628                 | 14,077 | 7,318  | 32 ms       | 923 ms   |
  | `a` to 60 ly  | A 1,074 → 1,013; B 190 → 198; C 267 → 260; D 55 → 54; E 15 → 22 | 1,547  | 1,387  | 7 ms        | 30 ms    |

  Merged by ID: 38,942 rows, 8,794 drawn (with `absolute_v_mag`) and 30,148 without, of which
  **1,371 are at V ≤ 6.5** (V = M_V + 5 log₁₀(d ÷ 10 pc), no extinction), against about 9,000 in
  the real sky: the thin sky Design note 19 expects. Every layer each query asks for is included,
  none `over_limit`, so no retry is made near the Sun. The `e` and `d` rows are mostly remnants,
  which have no V, and their briefs dominate the time (2.7 s for the `e` query's 15,189 rows,
  about 0.18 ms a row). Design note 19's measurement at version 15 agrees: its 19,992 E systems at 683 ly,
  scaled by r³ to 620 ly, give about 14,960, within 1.5 % of the 15,160 expected here.

- The owner has answered each of R02.T2's drafts; until then they stand as drafts and the client is
  built to them.

### Recorded runs

| Date       | Machine and driver                                                                         | Run                                                                            | Setting                   | Result                                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-10-02 | RTX 3080, NVIDIA 615.71.09, Electron 44.4.3, ANGLE Vulkan, hidden offscreen, build 5028cb7 | R02.T14.c smoke checks (`just test-render`'s page on the hardware adapter)     | default                   | Pass: all 75 checks, the nine of R02.T14.c among them; tone curve within 5.0 × 10⁻⁷, near face 0.99989 above and 0 below, both edges at 1 m and 10⁸ m as specified                                                  |
| 2026-10-02 | RTX 3080, NVIDIA 615.71.09, Electron 44.4.3, ANGLE Vulkan, hidden offscreen, build 5028cb7 | Performance: precision scene, GPU time of the wireframe pass                   | 1920 × 1080, high         | **Provisional** (shared machine, load 8–15, another lane's GPU soak running): GPU p50 135 µs, p95 368 µs, p99 429 µs over 1,203 frames; CPU build and submit p50 0.70 ms, p95 0.90 ms. Within Design note 21's 3 ms |
| 2026-10-02 | RTX 3080, NVIDIA 615.71.09, Electron 44.4.3, ANGLE Vulkan, hidden offscreen, build 5028cb7 | Performance: precision scene                                                   | 1920 × 1080, low          | **Provisional**, as above: GPU p50 142 µs, p95 178 µs, p99 208 µs; CPU p50 0.70 ms, p95 1.50 ms                                                                                                                     |
| 2026-10-02 | RTX 3080, NVIDIA 615.71.09, Electron 44.4.3, ANGLE Vulkan, hidden offscreen, build 5028cb7 | Performance: frame-change scene                                                | 1920 × 1080, high         | **Provisional**, as above: GPU p50 116 µs, p95 146 µs, p99 170 µs; CPU p50 0.40 ms, p95 1.50 ms                                                                                                                     |
| 2026-10-02 | RTX 3080, NVIDIA 615.71.09, Electron 44.4.3, ANGLE Vulkan, hidden offscreen, build 5028cb7 | Performance: frame-change scene                                                | 1920 × 1080, low          | **Provisional**, as above: GPU p50 115 µs, p95 145 µs, p99 150 µs; CPU p50 0.40 ms, p95 1.50 ms                                                                                                                     |
| 2026-10-02 | RTX 3080, NVIDIA 615.71.09, Electron 44.4.3, ANGLE Vulkan, hidden offscreen, build 5028cb7 | Frame intervals, all four runs above                                           | offscreen                 | **Provisional**: p50 16.7 ms, p95 16.7–16.8 ms, p99 16.8 ms, paced by offscreen rendering's 60 Hz, not the display's vsync; on-screen pacing pending by hand for the owner                                          |
| —          | RTX 3080                                                                                   | Performance: a generated system with its star field                            | 1920 × 1080, high and low | Pending: needs the server and `just place-ship` (R02.T18), and a quiet machine                                                                                                                                      |
| —          | RTX 3080                                                                                   | Precision scene by eye (no depth fighting, no jitter at 1 m, 10⁸ m, 1 au)      | —                         | Pending by hand for the owner (on screen)                                                                                                                                                                           |
| —          | RTX 3080                                                                                   | Frame-change scene by eye (no visible jump at each crossing)                   | —                         | Pending by hand for the owner (on screen)                                                                                                                                                                           |
| —          | RTX 3080                                                                                   | Exposure: default `MAN` EV100 −1.0 against the interim star field near the Sun | —                         | Pending by hand for the owner (on screen, needs the server and `just place-ship`, R02.T18)                                                                                                                          |
| —          | UHD 620                                                                                    | Every run above, against the 4 ms target                                       | high and low              | Pending: the owner                                                                                                                                                                                                  |

The performance rows were taken by a scratch variant of the smoke page (not committed) that steps
each kept scene in real time for 20 s, builds its draw list as the display does and renders it
through `WireframeRenderer` into a 1920 × 1080 `rgba16float` target, with Dawn's timestamp
quantization lifted (`GraphicsStatus.timer` `full`); the GPU time is the `view:wireframe` pass's.
No run failed, so no finding is filed. The rows dated 2026-10-02 name build 5028cb7, now 8168268f.

## Generator version

This plan changes no generated output. `BodyFixedPosition` and its siblings are types; the
body-frame rule reads plan 14's Hill radius and generates nothing; `absolute_v_mag` is computed from
the brief's existing figures on the server and carried on the wire. `GENERATOR_VERSION` is not
bumped. It reserves no stream or tag. It adds the golden files `coords/body_fixed.golden` and
`frame/body_frames.golden`, whose bodies move only if the conversion or the rule changes; their
`# generator_version` header line is re-blessed with every bump, as every golden's is.

## Risks and open points

- **Figures settled by research that the recorded run must still confirm** (researched 2026-09-29):
  the default `MAN` EV100 of −1 depends on the display and the room; the PSF's perceptual adequacy;
  and the depth
  bias's unit, which backends may implement to within a factor of 2, which the bias's doubled margin
  and R02.T14.c's smoke test cover. The satellite stability fractions behind Design note 6's nesting
  argument are recalled and not load-bearing.
- **R01's adapter must pass our projection through, with no half-Z conversion, no Y flip and a
  right-handed scene or two-sided pipelines, and must not cull.** If Babylon's frustum or its
  world-matrix path cannot be kept out of the way behind the adapter, R01 must say so before
  R02.T14; the fallback is raw WebGPU pipelines for the wireframe's three shaders, which the adapter
  already gives access to through the shared device.
- **No real ship exists.** Seat and chase run against a kept scene's craft or R03's ship stand-in,
  whose hull is `TEST_HULL`, until the single-player sessions exist.
- **No hull definitions exist.** `TEST_HULL` stands in and says so; the plan that builds craft owns
  the definitions and is asked to emit `HullOutline`.
- **Rotation is not modelled** until P14.T14.c, and plan 14 is asked to return this plan's
  `BodyFixedRotation` so that there is one rotation type.
- **The interim sky is poor.** Measured: at the radii that fit one census the bright giants and B
  stars beyond 400–700 ly are missing. Volume-limited, without extinction, companions or retarded
  time; it is labelled, and R06 replaces it.
- **Per-sprite tone mapping differs from a full-screen pass** where sprites overlap or the
  background is not black (the galactic band); with R07 including the same `agx`, an isolated star
  on black is identical in both styles, and R07 draws its stars before its full-screen pass.
- **Asked by R07, not yet a task here.** An oblate graticule for the giants R07 draws oblate from
  plan 14's flattening (R07 Design note 19, whose non-goals name it R02's). Until it exists a
  graticule is a sphere of the equatorial radius. The roadmap's asks table carries it. Taken up as
  R02.T19 (2026-10-27, `decision-r08-approximate-plate.md` §7).
- **Deviations in R02.T3, as built.** `BodyFixedRotation` also has `rows()` (the golden writes it
  and R02.T6.a reads it) and `vector_to_body_fixed`, the inverse of `vector_to_body`.
  `BuildRotationError` has a third variant, `NotFinite`, so that a NaN matrix is refused by name
  rather than slipping through the tolerance comparisons; the 10⁻¹² limit is the public
  `ROTATION_ORTHONORMAL_TOLERANCE`, applied to every entry of R Rᵀ. Following `SystemPosition` and
  `SystemVector`, `BodyFixedPosition` has `ORIGIN`, `translated`, `displacement_to` and
  `distance_from_origin`, both vector types `ZERO`, `length` and vector arithmetic, and all four
  types `Default`. The round-trip test samples 1,000 seeded points on the 6,371 km sphere about a
  pole tilted 23.44°. **Found:** P14.T14.c has landed as `planetary::frames::body_fixed_at`,
  returning its own `FrameRotation` in the transposed direction (rows are the fixed axes, inertial
  → fixed). The ask that it return `BodyFixedRotation` stays open; the module documentation names
  the conversion meanwhile (`from_rows` of the transpose), and Design note 14's
  `ROTATION NOT YET MODELLED` may be revisited when R02.T17 wires real bodies.
- **Deviations in R02.T4, as built.** The exit follows the text literally: while the camera is
  inside its current frame's sphere, that frame and its candidate ancestors form a chain whose
  members keep the exit at 1 and the incumbent's `FRAME_HYSTERESIS`; once it has left (ratio
  above 1), or the current frame is not among the candidates, the chain is empty and the whole
  rule re-runs with no current frame, so a camera leaving the Moon's sphere at 0.95 of the
  Earth's falls to the system frame. A review read Design note 6's "a Schmitt band on each
  sphere's own boundary" as keeping the ancestors' band; the difference matters only where a
  moon's sphere reaches its planet's band, which real nesting rules out, and is a question for
  the owner (the golden and the twin follow the literal rule). Decided 2026-09-30 (delegated
  decision): the literal rule stands, now stated in Design note 6. `BodyFrameCandidate::new` returns
  `BuildBodyFrameCandidateError` with a third variant, `OwnParent`; −0 is stored as +0; the
  candidate exposes `id`, `parent`, `distance`, `hill_radius` and `ratio`; a repeated ID keeps its
  smallest-ratio entry. Depth counts `parent` links among the candidates only and every body at one
  depth competes (cousins as well as siblings), so callers (R02.T17, R03's `sceneAt`) pass whole
  parent chains. The golden writes distances and Hill radii as Rust's shortest round-trip decimals,
  which `parseFloat` reads back exactly. `just test-wasm` is pending by hand: wasmtime is not
  installed on the lane's machine.
- **Deviations in R02.T8.a, as built.** Built before T6 and T7, because R03.T13 waits on it and
  it needs only T4's golden. `view/camera/frames.ts` exports `selectCameraFrame(candidates,
current)` over `CameraFrameCandidate { id, parent, distanceM, hillRadiusM }` (built by
  `cameraFrameCandidate`, which refuses what `BodyFrameCandidate::new` refuses and stores −0 as
  +0), `BODY_FRAME_ENTRY` and `FRAME_HYSTERESIS` mirrored as constants, and the tidal-radius clamp
  as `clampToTidalRadius(positionM, tidalRadiusM)`. Eligible candidates are taken in ID order, as
  the sim's `BTreeMap` iterates; the wire form's fixed-width hex sorts as `BodyId` does. The test
  also runs every golden case with the candidates reversed.
- **Deviations in R02.T6.a, as built.** `FrameOrigins.bodyCentre` is `bodyCentreM` (the unit in
  the name). `Rotation3` is a branded `{ rows: [Vec3, Vec3, Vec3] }` built only by
  `rotation3FromRows`, which refuses non-finite entries, departures from orthonormality above
  `ROTATION_ORTHONORMAL_TOLERANCE` (10⁻¹², the sim's) and reflections; `IDENTITY_ROTATION`,
  `rotateToBody` (R · p) and `rotateToBodyFixed` (Rᵀ · p) go with it, in `view/coords/rotation.ts`.
  The conversions between the four kinds are `expressIn(p, frame, origins)` over a `ViewFrame`
  union, built on `differenceM(a, b, origins)`, which differences in the innermost frame the two
  share (one body's frames, one system's, else through the galactic frame, barycentres differenced
  cells first); `frameOf`, `systemOfFrame` and `galacticTranslated` (which refuses a result
  outside the wire's `i32` cells) are exported too. A `null` rotation takes the body-fixed axes as
  the body frame's (Design note 14). The galactic delta's test tolerates the frame's 2 m spacing
  at a whole light-year's offset rather than asserting an exact cells-first sum.
- **Deviations in R02.T6.b, as built.** `relativeToCamera` and `originMinusCamera` take
  `CameraOrigins`, which extends `FrameOrigins` with `craftPosition(craft: CraftId)`, which the
  `craft` frame needs; `CraftId` is a plain string. `CameraPose`, `CameraFrame` (whose `galactic`
  variant carries its own `origin: GalacticPosition`) and the `Quaternion` interface are in
  `view/camera/pose.ts`; the quaternion's operations and constructor are R02.T7.a's. A `craft`
  pose's offset is along the galactic axes. The hull test's system-frame half asserts an error
  above 0.1 m (f64 at 1 ly is spaced at 2 m, so the rounding is up to a metre, 0.37 m in the
  test), where the plan says "by metres".
- **Deviations in R02.T5, as built.** Plan 06 had not added the field, so R02.T5 built it:
  `StellarBriefDto.absolute_v_mag` (`Option<f32>`, skipped when `None`), filled by `brief_dto`
  through `brief_absolute_v`, which gates on the brief's `ObjectKind` being a living star (the
  kinds `object_kind` gives only to remnant phases are refused, which is `phase().is_living()`)
  and then computes `absolute_v_from(log L, T_eff)` with plan 06's `absolute_bolometric_magnitude`
  and `bolometric_correction_v`. The Sun-like figure (4.83 ± 0.01) is tested on
  `absolute_v_from(0 dex, 5,772 K)`, since the server cannot build a `StellarBrief` by hand; a real
  1 M☉ brief is compared with its state's M_V and a white dwarf's brief has no key. "On every row
  with a brief" is checked per row against plan 06's formula in `assert_briefs_are_the_sims`,
  plus an `any`: most rows of the fixture are remnants (the briefs golden gained the field on 3
  of its rows). Beyond the task's files, `hyperion-protocol/src/galaxy.rs`'s test
  constructions, `hyperion-server/tests/systems_in_range.rs` and its
  `systems_in_range_briefs.golden` changed with the field. `PROTOCOL_VERSION` stays 2.
- **As built, R02.T2.a–e.** The nine items are drafted in one commit, each ending in a marker
  `_Draft (plan R02, R02.T2.x, item n): the owner signs off._` so that the owner can accept or
  revert each: items 1 and 5 as a "Views" entry and its scale substitute in "Graphs, schematics and
  spatial displays"; items 2, 3 and 4 as three bullets in "Colour"; item 6 in "Data states" with
  its `INHIBIT`/`ENABLE` pair in "Controls and commanding", and item 7 in "Data states"; item 8 in
  "Motion and sound"; item 9 in "Layout". R02.T2.f, the nomenclature list, waits on R01.T5.c's
  drafts and is not yet done.
- **As built, R02.T2.f; the drafts signed off 2026-09-30 (delegated decision).** The owner's
  delegated decision (the orchestrator's `decisions-ux.md`, items 1–3, 7, 10, 11 and 15) accepted
  items 1–5, 7 and 8 of the nine as drafted and items 6 and 9 with amendments, all applied here:
  item 6 gains the operator's `INHIBIT` taking over a system inhibit, and shows `AUTO` "not
  available"; item 9's main-screen mode banner also states a graphics safe or disabled mode. The
  ten `_Draft (plan R02, R02.T2.x, item n)…_` markers are removed. R01.T5.c's draft is applied in
  its decided form: the Layout sentence (every banner upper-case `--text` in a `1px`
  `--text-muted` rule, the main screen's banner included), the Alerts sentence (no component
  named; a fault in `--status-caution` text while it lasts), and rows for `GRAPHICS`,
  `GRAPHICS ACQUIRING ADAPTER`, the mixed-case clauses after the colon, `NOT AVAILABLE` (never
  `UNAVAILABLE`), `SAFE MODE` as the mode reading, `GRAPHICS SHADER REFUSED`, `GPU`, `WebGPU` and
  `WGSL`, with no draft markers; the status row is split into three so that no name cell widens
  the table (R01's code strings are lane B3's). `DETAIL SEED`'s row reads "surface detail and
  clouds", its two R04.T3.b markers removed (recorded in R04). The plan's own entries are new
  rows after the spatial view's presets, each still marked
  `_Draft (plan R02, R02.T2.f, nomenclature): the owner signs off._`, since the decision did not
  cover them: `VIEW`, `FRAME`, `WIREFRAME`/`PHOTOREALISTIC`, `SEAT`/`CHASE`/`FREE`, `FOV`, `EV100`,
  the automation levels `AUTO`/`MAN`/`INHIBITED` and the commands `INHIBIT`/`ENABLE` (the guide
  used them without listing them), `NO IMAGE TO METER`, `POSITIONS AS SEEN FROM SHIP`,
  `ROTATION NOT YET MODELLED`, `EASED CAMERA MOVES`, `TEST HULL`, the two `TERRAIN:`
  annunciations, `DECORATION ON`, `FROM CAMERA`, `TICKS TARGET` (decision 11's legend entry),
  `SCENE` with `PRECISION TEST` and `FRAME CHANGE TEST`, the star-source reading and the count
  line, written `STARS <n> DRAWN · <m> WITHOUT V · RADII <e>/<d>/<c>/<a>` with the list's
  placeholder convention; the `SYSTEM BARYCENTRIC`, `BODY` and `GALACTIC` frame rows gain the
  view's use, marked `(R02.T2.f draft)`. Design notes 6, 7 and 11 carry decisions 16, 13 and 15.
  These rows, with R02.T15's and R02.T17's, were signed off with amendments on 2026-10-05 under
  the owner's delegation (decision-r07-owner-ux-signoff; built by R07.T19.d). The amendments:
  `INHIBIT` held back under the operator's own inhibit, and `ENABLE` "sets" `AUTO`;
  `NO IMAGE TO METER`'s meaning since the instrument views, and "who inhibited it, or why";
  `ROTATION: NOT YET MODELLED`, in the composed form; `CAMERA REPORT REJECTED` and
  `CAMERA REPORT TIMED OUT`, the ship's request outcomes; the count line's `ly`; the scene rows'
  "the ship's system"; `STYLES`; and the test designations in one row.
- **Deviations in R02.T7.a, as built.** `Quaternion` operations are in `view/camera/quaternion.ts`
  (`quaternion`, `IDENTITY_QUATERNION`, `quaternionFromAxisAngle`, `multiply`, `conjugate`,
  `rotate`, `rotationRows`). Matrices are `Float32Array`s in WGSL's column-major order:
  `viewRotation` (3 × 3, Rᵀ) and `viewRotation4`, the 4 × 4 with a zero translation column that
  R01's `FrameSubmission.viewRotation` takes (its layout is assumed column-major, to be confirmed
  against R01's adapter in R02.T14). `project` and `pixelSolidAngle` take a
  `ProjectionCamera { orientation, fovXRad }` and a `Viewport { widthPx, heightPx }`; `project`
  returns `{ xPx, yPx, depth, inFront }` with y down; `toViewAxes` and `DEFAULT_FOV_DEG` = 60 are
  exported. The corner pixel's ratio is cos³ 33.5° = 0.5794, which the plan rounds to 0.580; the
  test holds it to 0.2%.
- **Deviations in R02.T7.b, as built.** `view/depth/depth.ts` also exports `OCCLUDER_MARGIN`
  (4 × 10⁻⁶), `DepthLayer` (`opaque`, `shell` with `radiusM`, `plane`, each with an `id`) and
  `LayerCamera { bodyDistanceM(body) }`. `separable` is `|a − b| ≥ 10⁻⁶ d`. Ties: bodies at equal
  distance go by the lower ID, a shell whose radius equals the camera's distance counts as above,
  and equal places go by `id`. The occluder test measures the gap along each ray as a fraction of
  the graticule point's own distance (at the sub-camera point it is 4 × 10⁻⁶ d exactly).
  "Transparent layers write no depth" stays a documented rule for the pipelines (R02.T14).
- **Deviations in R02.T9, as built.** `CameraState` also carries `look` (`SeatLook`: `forward`,
  `aft`, `target`), `fovDeg` (on `FOV_STEPS_DEG`, stepped by `stepFov`), `free` (`FreeFlight`: rates
  in camera axes, `rateStep`, the time left after the last whole tick) and `move` (`EasedMove`,
  blended by `displayPose`, run out by `advanceEasedMove`). `free` and `move` are a local view's
  integration state; whether R07's server-held main-screen camera should carry them, or they move
  to a local wrapper, is left to R07 (the brainstorm's "one shape in both deployments"). The camera
  reads the scene through `CameraScene` (`system`, `tidalRadiusM`, `origins`, `frameBodies`,
  `targets`, `ownShip: OwnShip | null`, `defaultPose`), which T11's `ViewScene` and T17 supply;
  `OwnShip` holds its hull in the camera's axes (+x starboard, +y dorsal, −z forward), and the chase
  offset is `CHASE_OFFSET_HULL_LENGTHS` (0, 0.5, 3) hull lengths. `cutTo(state, to, scene,
{ easedMoves, reducedMotion })` takes a `CutDestination` (`preset`, `target` or `look`) and
  returns a `CutResult` whose `refused` reason is `no_own_ship`; a target makes the seat look at it
  and turns a free camera in place, and a craft target holds a free camera in that craft's frame.
  `presetPose`, `followPreset` (seat and chase recomputed from the ship's attitude each frame),
  `sceneFrameFor`, `offeredPresets`, `nextTarget`, `targetPosition`, `rebaseState` and
  `onSystemChange` are exported. `onSystemChange` returns only a **free** camera to chase (or to the
  default pose), as the brainstorm has it; seat and chase, held in the ship's `craft` frame, stay,
  where Design note 7's shorter wording would move them too. Decided 2026-09-30 (delegated
  decision): as built, and Design note 7 now says so. `stepFreeCamera(state, input, dtS,
reducedMotion, scene)` returns `{ state, change }`: it integrates whole ticks of
  `FREE_CAMERA_TICK_S` = 1/1440 s (which divides the 60 Hz and 144 Hz frames, so the two paths are
  the same ticks), carries the remainder, caps a frame at 0.25 s, ramps and damps by one exponential
  approach with τ = 0.25 s (removed under reduced motion), rests below 10⁻⁶ of the rate, clamps once
  per frame in the system frame and re-selects the frame by `sceneFrameFor` (a camera held about a
  craft keeps that frame; detaching from a craft seeds the rule's hysteresis with the craft's body
  frame). The rate is 10^(step ÷ 2) m/s from step 0 (1 m/s), starting at step 6, up to a tenth of
  the tidal diameter a second (0.1 ly/s in a galactic scene); rotation is 45°/s per axis. These
  figures are choices of this plan. Keys (`keys.ts`): `1` `2` `3` seat, chase, free; `]` and `[`
  targets; `+`/`=` narrower and `-` wider; on the focused canvas W/S, A/D, R/F translate, the arrows
  pitch and yaw, Q/E roll, PageUp/PageDown step the rate; `flightKeyReleased` honours a release
  whatever the modifiers, and the display clears the held set on blur (T15). Beyond the task's
  files: `quaternion.ts` gains `quaternionFromRows`, `lookAlong` and `slerp`; `relative.ts` exports
  `frameOrigin`; `test/viewFixtures.ts` starts with the camera fixtures (`aCameraScene`,
  `aCameraPose`, `anOwnShip`); `vitest.config.mts` lists `keys.test.ts` as a DOM test.
- **R02.T8.b's `rebase` built early, with R02.T9.** T9.b re-selects the frame every step, so
  `view/camera/rebase.ts` (`rebase`, `FrameChange { from, to }`, `sameCameraFrame`) landed with T9;
  `change` is `null` where the frame is unchanged. T8.b adds its scene tests.
- **Deviations in R02.T10, as built.** `Rgb` (and `Rows3`, `applyRows`) live in
  `view/photometry/toneCurve.ts`. `magnitude.ts` also exports `PARSEC_M`, `PSF_SIGMA_PX` = 0.64,
  `PSF_QUAD_PX` = 7, `SubpixelOffset { xPx, yPx }` (offsets from the pixel's centre) and its own
  `erf` (series below 2.5, continued fraction above, about 10⁻¹⁴); `psfPixelWeights` returns a
  row-major `Float64Array` of 49, normalised over the quad (the tails beyond ±3.5 px hold up to
  2.8 × 10⁻⁶). `exposure.ts` also exports `METER_CALIBRATION_K`, `LENS_ATTENUATION_Q`,
  `SATURATION_CONSTANT`, `DEFAULT_MAN_TRIPLE` (f/1, 2 s, ISO 100: EV100 −1) and
  `DEFAULT_EXPOSURE`; `ExposureControl` is `manual { triple }` | `auto { ev100 }` |
  `inhibited { ev100, reason: "operator" | "no_image_to_meter" }`, discriminated on `kind`; the
  commands are functions returning `ExposureCommandResult` (`setManual`, refused with
  `invalid_triple`; `setAuto`, refused with `no_image_to_meter`; `inhibit`, refused under `MAN`
  with `not_automatic`; `enable`, refused outside `INHIBITED`), and `onMetering(control, ev100 |
null)` applies a source's report (_R07.T16.b changes these: a second system inhibit,
  `nothing_weighed` with its meter, `setAuto`'s refusal `not_metered`, and `onMetering` taking
  `number | SystemInhibitCause`; see R07's "Deviations in T16.b, as built"_). An operator's
  `INHIBIT` also takes over a system inhibit, which
  then no longer resumes by itself (Design note 11 does not cover the case; the lean is the
  operator's intent). Decided 2026-09-30 (delegated decision): as built, now in Design note 11 and
  the guide. `controlEv100` and `exposureLevelReading` go with them. `ExposureTriple` keeps the
  Provides' `aperture` (the f-number). `toneCurve.ts` also exports `spriteToneCurve` (the sprite
  path), `TONE_CURVE_BLACK`, `agxSigmoid`, `AGX_MIN_EV`, `AGX_MAX_EV`, the four matrices as rows
  (the Rec. 709 ↔ 2020 products multiplied out in `f64` from Filament's `ColorSpaceUtils.h`),
  `XYZ_TO_SRGB` and `HALF_FLOAT_MAX`; `preExpose`'s second parameter is `previousExposureScale`.
  `toneCurve.wgsl` carries the matrices as literals, held to the port within 10⁻⁹ by a test that
  reads the file, and adds `agxSprite`; no WGSL compiler runs in `just ci`, so the file is first
  compiled, and compared at 64 points, by R02.T14.c on SwiftShader. The flash test sums the sprite
  path (what is displayed) at V 6.5, 6, 5, …, −1, −1.46 and EV100 −1, 0, +1, +2, and passes the
  task's 0.90–1.05 (Design note 10's researched 0.92–1.03 is tighter; the task's bracket is the
  test's). Beyond Provides, `starColour.ts` (`starColour(tEffK | null)`, `planckianChromaticity`),
  because Design note 12 takes a sprite's colour from T_eff: Kang et al.'s (2002) Planckian-locus
  fit held to 1,667–25,000 K, Filament's `XYZ_to_sRGB`, normalised to unit luminance by the matrix's
  own Y row; no T_eff is white; R06's spectral colours replace it. `NOTICE` at the root is new,
  holding the Apache-2.0 attribution. A science check confirmed every figure; the Allen section
  number (§15) is as the plan cites it and was not seen at source.
- **Deviations in R02.T11, as built.** `HullOutline` also has `name` (the view's label), `eyePointM`
  and `lengthM` (which the camera's `OwnShip` reads), and is built by `hullOutline()`, which refuses
  a non-finite vertex or an index that is not an integer within the vertices. `TEST_HULL` (in
  `view/scene/hull.ts`) is a 20 m wedge with its eye point above the forward section, outside the
  faces as an open cockpit's is, so that the hull's occluder never encloses the seat camera; its
  1 m plate is a windscreen `TEST_PLATE_DISTANCE_M` = 1 m forward of the eye, facing it.
  _R07.T16.e makes the plate `TEST_HULL`'s one window (`HullOutline.windows`), left out of the
  occluder in both styles (decision-r07-t16a, item 3)._ In
  `view/scene/model.ts`: `ViewBody` also carries `kind` (`star`, `planet`, `moon`, for Design note
  13's symbol), `designation` and `centreM` (system-frame metres; _R07.T10.a adds `retarded`, its
  `RetardedCentre` for lighting, `staticRetarded(centreM)` in a kept scene, `null` for a
  contact_); `ViewRing` carries its plane's
  `normal`, so that a ring does not hang on a rotation that may be `null`; `ViewOrbit` is
  `{ body, parent, orbit: KeplerOrbit }`; `ViewCraft` has `designation`, `pose: CraftPose
{ position, attitude }`, `predictedPath` and `velocityMPerS` (the own ship's flight path marker,
  T12.c); `ViewStar` has `tEffK` for its colour (T10). `ViewScene` also has `system`,
  `barycentre`, `tidalRadiusM` and `defaultPose`, and its provenance is a union carrying a kept
  scene's name (`{ kind: "kept", name }` | `{ kind: "server" }`) in place of a separate `name`.
  `sceneOrigins(scene)` gives its `CameraOrigins` and `cameraSceneOf(scene)` T9's `CameraScene`
  (frame bodies: planets and moons with a Hill radius; targets: bodies, then craft but the own
  ship; it refuses an own ship not among the craft). The kept scenes are `KeptScene { name,
durationS, sceneAt(tS), cameraAt(tS) }` from `view/scenes/kept.ts` (not in the task's files),
  which also holds the kept system's ID, `keptBody`, `keptTime`, the barycentre (Design note 19's
  Sun-like point) and the tidal radius (2.7 × 10⁵ au). The precision scene's ship is some 2.4 au
  out; its bodies have no Hill radius, so everything is in the system frame; the seat camera
  sways by up to 0.3 m and turns by up to 6° in yaw and 3° in pitch; the smoothness test emulates
  the GPU's `f32` path (narrowing, the rotation-only matrix, the projection) at 60 Hz, and the
  separability test is taken at the path's start. "The plate's hidden edges are hidden by its
  faces" is read as: from the seat, sampled points of every other hull edge are hidden by the
  plate's faces, pushed back by either end of Design note 5's bias (7.6 × 10⁻⁶ and 1.5 × 10⁻⁵ of
  the distance), exactly where an analytic test puts them behind the plate, and the plate's own
  edges stay in front of their biased faces. The frame-change scene's planet has Earth's radius,
  Hill radius, sidereal rate and a 23.44° tilt; its moon the Moon's Hill radius; the own ship
  flies three corners (ratios 1.2, 0.34 of the moon's, 1.35) and the scripted free camera the same
  path displaced by (0, −3 × 10⁷, 1.5 × 10⁷) m; the lander stands upright (dorsal along the local
  vertical, nose east). The fixtures add `aBody`, `aViewCraft`, `aViewStar` and `aViewScene`;
  `aStarRow` is left to R02.T16, which uses it. T11.c's own tests (the paths cross both spheres
  both ways, the lander is upright) are in `view/scenes/frameChange.test.ts`; T8.b's run on it.
- **Deviations in R02.T8.b, as built.** `rebase` landed with T9 (above). The scene tests are in
  `view/camera/rebase.scene.test.ts`, stepped every 0.25 s over T11.c's scene; the acceptance
  command is `pnpm --filter hyperion exec vitest run src/renderer/src/view/camera/rebase`, since
  T8.a's `frames.test.ts` filter does not select them. A seat or chase camera is held in the own
  ship's `craft` frame (Design note 22), so on the ship's path it is the ship's position that
  changes frame: that half re-expresses the ship's position (`expressIn`) in its old and new body
  frames, chosen by the rule as the flight model will, and compares a chase camera's view of the
  landmark in each at the same instant; the free camera's half calls `sceneFrameFor` and `rebase`
  on the scripted camera, whose changes fall at other moments from the ship's. Continuity is the
  same-instant jump, below 1 mm and 1 px at every change (four each: planet, moon, planet,
  system). The hysteresis is asserted: each entry falls at a ratio of at most 0.9 and each exit
  above 1, within one step of its threshold. The ω × r check is a central difference over ±0.5 s at
  100 s, held to 10⁻⁶ relative (the task gives no tolerance). Beyond the task, `cutTo`'s `cut`
  result now carries `change: FrameChange | null` too, so that a cut that moves the camera to
  another frame (free to seat or chase) invalidates as a step's change does; `onSystemChange`
  resets the pose outright, and a consumer that caches camera-relative quantities compares frames
  with `sameCameraFrame` there.
- **Deviations in R02.T12, as built.** The subdivision is shared in `view/wireframe/curve.ts` (not
  in the task's files): `sampleCurve(spec, camera, viewport)` over a `CurveSpec { point, windows,
initialSpans }` returns `Polyline`s (camera-relative `f64` `Vec3`s); each window is cut into
  even spans and a span halved while its midpoint or quarter points project 0.25 px
  (`SAGITTA_TOLERANCE_PX`) or more from its projected chord, to a depth of 24; a span wholly 64 px
  beyond one edge is not refined; where the curve passes behind the near plane the run ends at a
  bisected boundary and starts again after it. A graticule line's facing arc is found in closed
  form by `cosineWindows` (the facing test −n · c > r is linear in cos u and sin u along a circle
  of the sphere), so a short arc near the limb from low altitude is never missed; a test at 400 km
  and 10 km draws every meridian that has one. `graticule(body, camera, viewport, lowSetting)`
  takes a camera-relative `GraticuleBody { centreM, radiusM, rotation, unmodelledPole }` and
  returns `BodyWireframe { regime, diameterPx, lines }` of `GraticuleLine { kind: limb | meridian
| parallel, major, runs }`; only the equator and prime meridian are `major`. A body whose
  rotation is not modelled is drawn about its orbit normal (`graticuleRotation`, Design note 14),
  for which `ViewBody` gains `orbitNormal: Vec3 | null` (the frame's +z where `null`) and, for its
  mark, `symbol: BodyMarkSymbol` (`bodyKindSymbol(kind)` gives the kind's default; R02.T17 gives a
  giant or a host its own). `angularDiameterPx`, `perpendicularPair`, `GRATICULE_STEP_DEG` and the
  regime thresholds are exported. `ringEllipse` takes `RingGeometry { centreM, innerRadiusM,
outerRadiusM, normal }`; its ticks go through the sampler so that one crossing the near plane is
  cut. `orbitPath(orbit, parentM, camera, viewport)` samples the eccentric anomaly of
  `ellipseOf(orbit)`, whose P and Q are taken from `orbitPolyline`'s points at E = 0 and π/2 (held
  to it within 10⁻¹² a). `hullEdges(hull, attitude)` returns `HullSegment` offsets from the craft
  (Design note 2); `hullFaces` goes with it. Culling: `sphereInFrustum` tests the four side planes
  and the near plane and keeps a sphere holding the camera; `behindLimb` is the horizon test, with
  `SURFACE_TOLERANCE` = 10⁻⁹ so that a mark on the near surface is not hidden. Symbology: every
  `ScreenMark` names its `target`; `symbologyMarks(input, camera, viewport)` composes the body
  symbols (a ringed circle with its disc), `bracketReticle` (`--accent`), `destinationReticle`
  (`--target`, a margin outside) and `flightPathMarker` (from the velocity's direction, so it shows
  at docking speeds); reticles are sized from the mark's radius plus 0.25 rem margins, as the
  spatial view's, and the marker in rem (`FLIGHT_PATH_MARKER_REM`, a choice); `targetMark` (first
  built as `targetBracket`) (`--text`, with `rangeM` and `closureMPerS`) is built and tested but
  drawn by T15 with its DOM label. **For the owner:** target brackets share the selection's
  corner-bracket shape, told apart by colour and size; should they take another shape so that the
  selection is not carried mainly by colour? Decided 2026-09-30 (delegated decision): other craft
  take four open cardinal ticks, and corner brackets mean the selection only (built under R02.T13).
- **Deviations in R02.T13, as built.** `buildWireframeDrawList(scene, camera, viewport, tokens,
options)`: `camera` is `DrawCamera { pose, fovXRad }`, and a fifth argument, `DrawOptions {
lowSetting, ev100, selection, destination, remPx }`, carries what the tests and the sprites need
  (the low setting, the exposure, the selection whose orbit, or planet's rings, is drawn at 2 px
  `--text`, the destination's `--target` reticle, the rem symbols follow); the list is a function
  of these five. `WireframeDrawList { occluderSpheres, occluderMeshes, lines, sprites, anchors }`
  in draw order, with `anchors` (`DrawAnchor { target, xPx, yPx, distanceM }`) for T15's pick and
  labels. A `LineBatch` has a stable `id`, a `space` and an `originF32`: `view` batches are `f32`
  metres from `originF32` (zero but for a hull's, whose origin is `originMinusCamera` of the
  craft's pose, Design notes 2 and 22), depth-tested; `screen` batches are the symbology in pixels
  (z 0), placed after the CPU's horizon test, with no view matrix and no depth test (their packing
  is of pixels, not positions). Segments are six `f32` per instance. Every batch is cased 1 px each
  side in `--surface-0` (`CASING_PX`) except hull edges: a casing would widen a 1.5 px edge past
  the 2 px the occluder's slope bias of Design note 5 covers, and the hull's own faces hide the
  stars behind it (**for the owner:** keep hull edges uncased, or raise the slope scale to about 3
  so that the casing is covered). Decided 2026-09-30 (delegated decision): uncased in the wireframe;
  R07 cases them over its image with a slope scale of 3. Graticules are `--text-muted`, the equator
  and prime meridian a step heavier (1.5 px, a choice); hull edges `--text` at 1.5 px; a predicted
  path `--text` at 1 px dashed 6 on and 4 off (a choice), the only dashed batch. Craft other than
  the own ship get `targetMark`s (from the own ship, or from the camera with none) through
  `symbologyMarks`, whose `SymbologyAnchor` gains `craft`; a craft behind a body's limb gets none. A
  sprite carries `directionF32`, its sub-pixel `xPx`/`yPx`, `exposedRgb` (E ÷ Ω ×
  `exposureScale(ev100)` × `starColour`, per unit of point-spread weight) and `illuminanceLx`;
  sprites are sorted by flux (ties by ID), culled half a quad outside the view and capped at 2,000
  at the low setting; `preExpose` is not used, the wireframe having no half-float target.
  `HULL_OCCLUDER_BIAS` (128, 2) lives in `drawList.ts` (raised to (128, 3) by R07.T16.a, which
  cases hull edges over the photorealistic image; replaced by `occluderSlopePx` and the shader's
  constant in R07.T16.d). Bodies are culled by `sphereInFrustum` on
  their radius, orbits on a(1 + e) about their focus, craft on their hull's length. A ring counts as
  selected when its planet is (`ViewRing` has no identity of its own).
- **R02.T13's follow-up, target marks (decided 2026-09-30, delegated decision 11).** Other craft's
  marks are four open cardinal ticks, above, below, left and right of the mark, from its radius
  outwards for a bracket's arm (two thirds of the radius), in `--text`; corner brackets now mean
  the selection alone. `targetBracket` and `TargetBracket` are renamed `targetMark` and
  `TargetMark`; range and closure are unchanged. The legend entry is `TICKS TARGET` (R02.T2.f).
- **Deviations in R02.T14, as built.** The shaders follow R01's Design note 23 (decided
  2026-09-30, standard WGSL, built as R01.T8.k): `frame.wgsl`'s `Frame` at `@group(0)` (R01's file;
  its `viewport` is a `vec4f`), each shader's own `Draw` at `@group(1)` (`offsetFromCameraM` then
  the spec's uniforms in order, held to the specs by a test that reads the sources), one read-only
  `array<vec4f>` storage buffer at `@group(2) @binding(0)`, entry points `vertexMain` and
  `fragmentMain`, and the meshes' positions used as corner parameters at `@location(0)`. Every
  per-frame quantity goes through four storage buffers that `WireframeRenderer`
  (`view/wireframe/submit.ts`) grows by doubling (the engine frees no buffer, so an outgrown one is
  kept until the engine goes); the pure `packWireframe` packs them and is what the tests read. Four
  materials, not three: the bodies' occluder spheres are `occluderSphere.wgsl`, each a screen
  rectangle the CPU bounds (`sphereScreenRect`: a 16-gon circumscribing the silhouette circle, the
  whole view where it reaches behind the near plane) in which each fragment intersects its ray with
  the sphere and writes that depth through `frag_depth`, exact where a tessellated sphere would fall
  inside its own limb; for that the draw list's `OccluderSphere` gains `altitudeM` (distance less
  the occluder radius, differenced in `f64`), and the intersection is t = altitude × (D + r) ÷ (b +
  √h²), free of cancellation near the body. Its written depth is then pushed away by three pixels'
  worth of its own screen slope, taken in closed form from the tangent plane at the hit point (a
  slope term like the hull faces', its magnitude since RM1 validation, `SLOPE_SCALE` = 3 for a
  1.5 px stroke with its 1 px casings and
  fringe): the 4 × 10⁻⁶ margin of Design note 5 holds a graticule's centreline in front of its
  occluder but not its width, and without the term the inner half of every obliquely seen graticule
  stroke failed the depth test (found by the plan-conformance review; checked on both adapters, the
  stroke's full value restored). Design note 5 now states the term and its bound (under 0.75 px at
  the limb; decided 2026-10-01, delegated decision). The hulls' faces are `occluder.wgsl`, with
  `firstTriangle` in its `Draw`. Provides' shader list and the Consumes' `none`/`additive` are thus
  stale: the shaders are `frame.wgsl` (R01's), `lines.wgsl`, `occluder.wgsl`, `occluderSphere.wgsl`,
  `starSprite.wgsl` and `toneCurve.wgsl`, and lines use `premultiplied`. Lines take R01's
  `premultiplied` blend (the Consumes said `none`/`additive`): a stroke's antialiased coverage must
  lie over what is beneath, and its casing must cover a star, so the submission draws occluders,
  then sprites, then each batch's casing (width + 2 × casing, `--surface-0`) and its stroke as two
  draws of one instance range, where T13's list has lines before sprites. Screen-space symbology is
  drawn at depth 1 (the near plane's), which passes every greater-equal test, since a material has
  no depth-test switch. A dashed batch's phase is the screen length before each segment, restarting
  where a polyline breaks. Sprites write alpha 1, since R01's `additive` is `src-alpha, one`; their
  erf is Abramowitz and Stegun 7.1.26. Token colours are decoded from sRGB to linear
  (`linearColour`), so that the canvas's sRGB view encodes them back. **`toneCurve.wgsl`'s sigmoid**
  is re-expanded exactly about x = 0.5 and evaluated by Horner's rule: the monomial form lost 1.2 ×
  10⁻⁵ in `f32` (its terms reach 100 and cancel), which put the 64-point comparison at 2.7 × 10⁻⁵ on
  SwiftShader and 5.4 × 10⁻⁵ on the RTX 3080; the new form loses 1.5 × 10⁻⁷, tested in `f32` by
  `Math.fround`.
- **R02.T14.c, checked by scratch pages (not committed); its registration waits.** B3's
  `just test-render` (R01.T9) is not on the branch, so the smoke checks ran from scratch pages:
  first on a raw-WebGPU host of the same convention, then through R01's own engine
  (`createWebGpuEngine`, `WireframeRenderer.frame` into a 640 × 360 `createRenderTarget`, read back
  by `readTexture`), on SwiftShader headless and on the RTX 3080 (`DISPLAY=:0`, NVIDIA 615.71.09),
  with identical results: every texel of the first frame of both kept scenes finite (an
  `rgba16float` target), the depth 0 at a corner where nothing was drawn; a cased 1 px stroke's
  neighbouring rows exactly `--surface-0` and its own row `--text`; a face at the near plane reads
  depth 0.99989 (its 1.0001 × n) in the upper half of the view and 0 in the lower (+y up, no
  half-Z or flip); the AgX WGSL at 64 luminances from 10⁻⁶ to 10³ within 5.1 × 10⁻⁷ (SwiftShader)
  and 4.5 × 10⁻⁷ (RTX 3080) of the TypeScript port, `agxSprite` likewise; a sprite at (320.3,
  180.7) peaks in its own pixel and lights nothing outside its 7 × 7 quad; the sphere occluder's
  depth equals the exact ray intersection to seven digits at 10⁷ m, 400 km altitude and 1 AU before
  its slope term and lies behind it after, hides a line behind the body, and shows a cased line on
  its near surface seen at an angle at full value with its casing on both sides. **Finding:** the
  edge check as written ("a second edge 10⁻⁵ of the distance behind … hidden") holds at 1 m (the
  bias moves the face by 9.5 × 10⁻⁶ there) but fails at 10⁸ m, where the face's depth, 10⁻⁹, sits
  low in its binade and the bias of 128 moves it by 1.42 × 10⁻⁵ of the distance, which Design note 5
  itself states as 7.6 × 10⁻⁶ to 1.5 × 10⁻⁵; both adapters agree. At 2 × 10⁻⁵ and 3 × 10⁻⁵ the
  second edge is hidden at both distances. Decided 2026-10-01 (delegated decision): the
  criterion was the plan's error; the check is at 4 × 10⁻⁵ and the bias stays 128. Re-run at
  4 × 10⁻⁵ on 2026-10-01 through the same scratch page on both adapters (SwiftShader headless;
  the RTX 3080, NVIDIA 615.71.09, in a hidden offscreen window): at 1 m and at 10⁸ m the own edge
  reads its full value (red 147) and the edge behind reads 0, and every other check above
  repeats. **Registered, 2026-10-02** (R01.T9 landed): `WGSL_CATALOGUE` gains the four
  `WIREFRAME_MATERIALS` (compiled offline by T9.b), and `smoke/wireframe.ts`'s `checkWireframe`
  runs these checks as the group `R02.T14.c the wireframe` of R01's smoke page, through
  `WireframeRenderer.frame` as the display submits: both kept scenes' first frames at 640 × 360
  (every texel finite, depth 0 at the corner), the cased stroke against the tokens read from
  `styles.css` (which the module imports so that `readTokens` has them), the near-plane face, the
  tone curve as a compute twin (`agx` of a grey, 64 luminances from 10⁻⁶ to 10³, read back and
  compared with `toneCurve`), and the edge check at 4 × 10⁻⁵ at 1 m and 10⁸ m with a control (the
  edge behind drawn with no face) so that it cannot pass vacuously. The sprite placement and the
  sphere occluder's ray depth were first checked by scratch pages; since RM1 validation (m2, m3) the
  harness checks both (below). `just
test-render` passes on SwiftShader, both variants: the tone curve within 4.6 × 10⁻⁷, the near face
  at depth 0.99989 above and 0 below.
- **Deviations in R02.T15, as built.** `DisplayId` gains `view` (`View`, `F4`). The display's
  logic is pure in `displays/view/viewRun.ts`: `ViewRun { kept, tS, scene, camera }`, `startRun`,
  `stepRun` (the script in real time, run again from its start at its end; `followPreset`,
  `stepFreeCamera` with the held flight keys, `advanceEasedMove`), `commandRun` (a key's or a
  control's action, as cuts by `cutTo`), `labelLines` and `labelStatements` (Design note 16:
  `FRAME`, `TIME` as `UT …`, `STYLE`, `CAMERA`, `FOV`, `EXPOSURE` as `EV100 -1.0 MAN`, `STARS`, and
  `SCENE` in a kept scene; `POSITIONS AS SEEN FROM SHIP` whenever the camera is not at the seat of
  an own ship, `ROTATION NOT YET MODELLED` while a body's rotation is `null`), `frameName` (a camera
  held to a craft names the frame the craft's position is in, a body-fixed position its body's)
  and `markRows` (bodies, then craft but the own ship, ranges by `formatBodyDistance` from the own
  ship or `FROM CAMERA`, each keeping its unit within the hysteresis from its last showing). The
  engine comes from `useViewEngine`, which asks a fresh adapter and R01's `loadRenderEngine` (the
  dynamic import that keeps the engine out of the entry chunk) when the display is shown, and
  nothing in the safe mode, a disabled session or without WebGPU or an adapter; until it is made,
  or where it cannot be, the view's place holds `GRAPHICS ACQUIRING ADAPTER` or R01's annunciation
  (else `GRAPHICS NOT AVAILABLE: views could not be made, relaunch to retry`), and no canvas.
  `Activity` tears the engine down with the loop when the display is hidden, so it is made again
  on each showing (the cost of a device and R01's rounding probe; keeping it across hides is an
  option for R07). The redraw loop is one `requestAnimationFrame` chain, reading the display's
  state through a ref, drawing at the device-pixel size, and publishing the run and the marks'
  anchors at most every 250 ms, which `useThrottledValue` holds to 4 Hz. The canvas (`ViewCanvas`)
  is `role="application"` named `VIEW, WIREFRAME, <preset>` and described by its key legend; a
  click picks through plan 05's `pick` over the anchors (within 1 rem). `ViewMarkList`, windowed as
  plan 05's lists are, sits in a `TARGETS` panel; the selection it and the canvas set is the draw
  list's `selection` (the bracket reticle); `]`/`[` (or `NEXT TARGET`/`PREVIOUS TARGET`) aim the
  camera and select the target. **T12's and T13's hand-over:** `DrawAnchor` gains `label`
  (`AnchorLabel`: `target` with `rangeM` and `closureMPerS`, or `symbol` for a body below 3 px), and
  `ViewMarkLabels` sets them as DOM labels on `--surface-0` plates beside the marks, the range as
  the list writes it and the closure signed in m/s. The exposure panel is `ExposurePanel` (not
  `ExposureControl`, the photometry's type): the reading, the `MAN` triple (`APERTURE`, `SHUTTER`,
  `ISO`) and the congruent pair `ENABLE`/`INHIBIT` (in that order since RM1 validation), each held back (`aria-disabled`, keeping focus)
  with its reason (`NOT AVAILABLE: the exposure is MAN`, …); there is no `AUTO` button (the guide's
  "Controls and commanding" commands automation by the pair), and `AUTO NOT AVAILABLE: NO IMAGE TO
METER` stands while there is no image to meter. The triple is not editable yet, so a change of
  the default (R02.T18) is a change of `DEFAULT_MAN_TRIPLE`. `CameraControls` holds `SEAT`/`CHASE`
  back with `NO OWN SHIP: SEAT and CHASE need one`, `NARROWER`/`WIDER` back at the ends of the
  steps, and shows `EASED CAMERA MOVES` as a pressed toggle with its `ON`/`OFF` and, under reduced
  motion, `NOT APPLIED: reduced motion`. The exposure and the setting belong to the display and
  outlive a change of `SCENE`. The `TRAINING` banner is in the header strip: `ConsoleFrame` gains
  `modeBanner`, which `App` sets while `VIEW` is the active display (it draws only kept scenes until
  R02.T17, which must make it follow the scene's provenance). The new words are nomenclature rows
  marked `_Draft (plan R02, R02.T15, nomenclature)…_`. `test/fakeViewEngine.ts` answers the
  renderer's creations on R01's `FakeRenderEngine`. The `F4` and banner tests are in `App.test.tsx`,
  so the acceptance command is `pnpm --filter hyperion exec vitest run
src/renderer/src/displays/view src/renderer/src/App.test.tsx`. By hand (scratch page, not
  committed): a canvas view made by R01's engine draws the precision scene's first frame through
  `WireframeRenderer` and reads back 1,499 lit pixels on both SwiftShader and the RTX 3080.
  **Pending by eye:** the display in the running client at 1920 × 1080 and 1280 × 720, including
  whether the side column fits 720 high and the banners side by side (not run, since `DISPLAY=:0`
  is the owner's own screen).
- **Deviations in R02.T16, as built.** `view/stars/interim.ts` holds the queries
  (`INTERIM_QUERIES`, `interimRequest` with `limit` = `INTERIM_LIMIT` = 20,000 and
  `include_stellar`), the retry (`retryRadiusLy`: only where the floor layer's census status is
  `over_limit`, at r × (0.9 × limit ÷ Σ expected)^⅓ with the expected counts summed from E down to
  the floor), the merge (`interimField`: one row per ID, the first answer's kept; the scene's own
  system left out; a row without `absolute_v_mag` counted in `withoutV` and not drawn; a star by its
  `galacticDeltaM` direction and distance from the barycentre, its colour from the brief's `teff_k`)
  and the count line (`interimCountLine`, `STARS 1 DRAWN · 0 WITHOUT V · RADII 620/360/210/60 ly`,
  the radii in whole light-years). `displays/view/useInterimStars.ts` runs four `useServerRequest`s
  for the open universe (none without one); the arrival (system, centre and time) is held in state
  and changes only with the system or the universe, so a camera moving or a scene's clock running
  asks nothing again; a retry is adjusted during render once, flagged per query so that no second
  one follows. The hook is called in `ViewPanels`, above the stage that a change of `SCENE`
  remounts, from the scene's start, so that another kept scene in the same system asks nothing
  again. The merged field is rebuilt at each render (4 Hz); memoising it on the four answers is left
  until a profile shows it. The display draws the field into every frame's scene and adds the count
  line under the label block's lines, the star-source reading staying in `STARS`. The plan's
  `aStarRow` fixture is not added: the tests build rows with galaxy plan 05's `aSystemsInRange` and
  `aStellarBrief`. The display's tests now render it inside `ServerLinkHarness`, `UniverseProvider`
  and the `UNIVERSE` panel (to open a universe), and one answers the four queries with a star
  straight ahead of the seat and finds a sprite draw and the count line. The four queries' census
  counts and the rows at V ≤ 6.5 were taken in RM1 validation (m4) and are in Verification.
  **Pending, on a quiet machine:** the server times, the `e` query's brief-building time included;
  those in Verification were taken under shared load and stay provisional.
- **Deviations in R02.T17, as built.** `view/scene/fromServer.ts` turns R03's client scene into a
  `ViewScene`: `viewSceneFromServer(model, frame, place)` over `sceneAt`'s `SceneFrame` (R03.T13's
  apparent positions: the ship's local body at its `geometricM`, every other body and star at its
  `apparentM`, a `seen` body with no Hill radius so never a frame), `serverSceneAtPush` for a
  stage's first frame, `serverSceneAtFrame(source, nowMs)` for each drawn frame through
  `useScene`'s `frameAt` (returning `null`, so that the run holds its last, for the moment a push
  into another system has reached the store but not the render), `serverSceneGap`, and
  `cameraKinematics`, the pose as R03's camera report states it (at rest in its frame, a craft
  frame stated in the frame of the craft's position). The body positions come from R03's
  `sceneAt`, which is built on `lib/orbit.ts`, rather than from `lib/orbit.ts` directly. The 10⁻⁹
  test holds `sceneAt`'s geometric positions to the `SYSTEM` display's orbit map; `fromServer`
  draws a geometric position only for the local body (its own test), every other body's drawn
  position being apparent. The tests reuse R03.T12's `test/sceneFixture.ts` and the populated
  wire fixture rather than a new hand-built fixture, building every model with `toSceneModel` from
  a state (a re-sent body folded into the state), so `SceneNotificationDto`s are applied only in
  `App.test.tsx`'s banner test. Rotation stays `null` although P14.T14.c has landed: the scene's
  messages carry no pole or rotation, so R02.T3's "may be revisited" stays open until the scene
  topic carries `body_fixed_at`. **How `designate` is supplied:** the scene's messages carry
  neither designation nor barycentre (R03.T12), so `App` hands the system last opened on `SYSTEM`
  (its `SystemTarget`'s designation of record and barycentre, as a `SystemPlace`) to
  `ViewSceneProvider`, whose `designate` names that system by its designation and any other by its
  ID; bodies are named at each frame, so a designation learnt later relabels them. **This was short
  of R03.T14's "must, by its chart's answers or a lookup"** until R03.T16 (no request answers a
  system's designation or position by its ID: `system_summary` carries neither), so a system not
  opened on `SYSTEM` read as its hex ID and was drawn without a barycentre: nothing is expressed in
  the galactic frame (`ViewScene.barycentre` is now `GalacticPosition | null`), the interim stars
  (`useInterimStars`, whose `centre` may now be `null`) ask nothing until it is known, and the
  label block's `STARS` reads `NOT AVAILABLE: the system's position is not known`. Settled by
  R03.T16 (delegated decision 2026-10-02): the scene carries the system's place
  (`SceneSystemDto.place`), and the `knownSystem` path remains only as a fallback for a server
  that does not send it. The free camera's clamp and rate read `ViewScene.tidalRadiusM`, which is
  the scene store's `tidal_radius_m` (`SceneSystem.tidalRadiusM`); a scene without it is not drawn
  (`SCENE NOT AVAILABLE: the system's tidal radius was not sent`). `ViewBodyKind` gains
  `unresolved` (the hexagon at the contact size class) for a body whose kind the server withholds;
  rings are drawn about their planet in its orbital plane; the ship stand-in is the own ship
  (`ship`, `OWN SHIP`, `TEST_HULL`), its attitude along its velocity with its dorsal side to
  galactic north until the flight model gives it one; other craft coast from their pushed pose.
  **The display.** `ViewSceneProvider` (`displays/view/ViewSceneProvider.tsx`), above the console
  frame in `App`, holds the subscription (`useScene(universe, { detail: "full", designate })`, open
  only while `VIEW` is shown) and the `SCENE` choice, and gives both to `ViewDisplay` through
  `ViewSceneContext`; `SCENE` gains `SERVER`, chosen by default. `ViewRun` gains a `source`
  (`kept` or `server`) and `startServerRun`; `stepRun`'s `FrameInput` gains a required
  `serverScene`; a server scene in another system (told by its ID), or no longer holding the
  camera's frame, moves the camera as a jump does (`onSystemChange`). While the server's scene
  cannot be drawn (no universe, pending, `NO CARRIER` before a scene, refused, timed out, the ship
  in no system) the last kept scene stands in and a status line beside the selector says why
  (`displays/view/serverScene.ts`, each annunciation three words or fewer before its colon: `SCENE
NOT AVAILABLE: …`, `SCENE PENDING`, `SCENE REJECTED: <reason>`, plain for a refusal and a fault
  otherwise, as `RequestStatus` splits them through its new `isRefusal`, and `SCENE TIMED OUT`, both
  with `RETRY`, which `useScene`'s new `retry` serves). A stale scene (the link down, the scene
  being reopened after `subscription_ended` or an unusable push, or nothing received for
  `SCENE_SILENCE_MS`) stays drawn with its time held; its `TIME` reading, each target's range in the
  list and each range and closure on the canvas labels are muted with their `S`, the list's rows
  are named stale, and the line reads `SCENE STALE: NO CARRIER`, `… reopening the scene` or
  `… nothing received for 2 s`. A camera report not accepted reads `CAMERA REPORT REFUSED: <reason>`
  (plain) or `CAMERA REPORT UNANSWERED` (a fault): `useScene`'s `cameraRefusal: string | null`
  became `cameraFault: CameraReportFault | null` to tell them apart. The view's camera is handed to
  `reportCamera` every frame (the reporter sends at 4 Hz and at once on a change of frame) and
  removed when the stage goes. **The banner** (delegated decision 3, 2026-10-01): `App` computes
  `TRAINING` during render from `viewProvenance(sceneName, scene)`, which `ViewSceneProvider` hands
  its children, so it stands only while `VIEW` draws a kept scene; the three tests (kept →
  `TRAINING`, server scene → none, server scene lost → `TRAINING` again) are in `App.test.tsx`, and
  the acceptance command includes it. Every push re-renders the provider's subtree, about once a
  second; the drawing loop reads positions through `frameAt` with no render. **Beyond the task's
  files:** `useScene` (`SceneView`'s functions are `readonly` properties so they pass unbound;
  `cameraFault`; `retry`), `RequestStatus` (`isRefusal`), `ViewLabelBlock`, `ViewMarkList` and
  `ViewMarkLabels` (stale readings with `StaleMark`), `styles.css` (`.view-display__status`), and
  the guide's nomenclature list, which gains draft rows for `SERVER`, `SCENE NOT AVAILABLE`,
  `SCENE PENDING`, `SCENE REJECTED`, `SCENE TIMED OUT`, `SCENE STALE`, `CAMERA REPORT REFUSED`,
  `CAMERA REPORT UNANSWERED` and `OWN SHIP`, marked `_Draft (plan R02, R02.T17, nomenclature)…_`
  for the owner. **Pending by eye:** the status line, `RETRY` and the muted stale readings in the
  running client, at 1920 × 1080 and 1280 × 720.
- **Fixed in R10.T12 (2026-10-20; decision-r10-ship-frame): the own ship held in its local body's
  frame.** R02.T17 held the server's ship stand-in in the system frame at the observer's present
  position, so that a `SEAT` or `CHASE` camera beside a body read `FRAME SYSTEM BARYCENTRIC`,
  against the guide's `BODY` row and Design notes 6 and 22. `viewSceneFromServer` now holds it in
  the frame of `sceneAt`'s local body (`m` the observer's position less the body's drawn, geometric
  centre), its velocity against that body's present velocity (`SceneFrame.localBodyVelocityMPerS`,
  the same `composedVelocity` that `shipObserver` adds), and in the system frame where the frame
  has no local body or the scene draws none for it; its attitude stays the barycentric velocity's.
  `frameName`, `frameBody`, `POSITION`, the free camera's detach and the camera report follow
  unchanged. `fromServer.test.ts`'s pin of the system-held ship is re-pinned to the rule.
- **Extended by R10.T14.c (2026-10-20; decision-r10-t14c-leans §5): the local body's present
  velocity**, `ViewBody.presentVelocityMPerS`, set by `viewSceneFromServer` for the local body
  alone, which the terrain session's contacts chain a craft's frame through.
- **Fixed in RM1 validation (2026-10-02): R02.T7.b's transparent-layer order (M1).** The text and
  `transparentLayerOrder` drew a body's shells below the camera first and its shells above it last,
  so a high cloud deck and the air were composited over the nearer low deck. Along any ray that meets
  both, a shell above the camera (R ≥ d) is left only after a shell below it (r < d) is met, since
  |p|² is convex along the ray, starts at d² and is r² < d² at the lower hit: every shell above is
  farther. The order is now the shells above the camera by descending altitude, then the planes
  (rings), then the shells below by ascending altitude; the rings' place between the groups is a
  heuristic, noted in R11's Consumes. The task text, R11's Consumes and the README's asks between
  plans say so; `depth.test.ts` pins the new order and checks it against each shell's crossing
  distance along a ray.
- **Fixed in RM1 validation (2026-10-02): the free camera's rate is shown (M2).** The rate was
  stepped (`PAGE UP`, `PAGE DOWN`) but shown nowhere, and `changeFreeRate` clamped silently at
  both ends, against the guide's "Elements with states or modes always show the current one". The
  camera panel now reads it in B612 Mono at the readouts' 4 Hz, `RATE 1.00 km/s` (`freeRateReading`:
  three significant figures, m/s below 1 km/s and km/s from there), and at either end of its steps
  says `NOT AVAILABLE: PAGE DOWN, RATE at its lowest step` or `NOT AVAILABLE: PAGE UP, RATE at its
highest step`, naming the key held back as the field of view's ends name theirs; the reading is
  17ch wide, for the galactic scene's top step, `RATE 3.16E11 km/s`.
  No `SLOWER`/`FASTER` buttons were added, since they would be new nomenclature; the guide's draft
  `RATE` row now also names the readout, for the owner with the rest of that row.
- **Fixed in RM1 validation (2026-10-02): the list's `KIND` names (M3).** The column showed code
  values: an unresolved contact read `UNRESOLVED`, overflowing its 7ch column, and a dwarf planet
  read `PLANET`, because `viewKind` folded `dwarf_planet` into `planet`. `ViewBodyKind` gains
  `dwarf_planet` (drawn as the planet's inverted triangle at the floor size class), and the list
  names each kind by `BODY_KIND_NAMES`, the guide's `KIND` row: `PLANET`, `DWARF PLANET`, `MOON`,
  `UNRESOLVED CONTACT` (and `STAR`, `CRAFT`). The column is 12ch, which holds `DWARF PLANET` (11.6ch in
  B612), and `UNRESOLVED CONTACT` alone breaks at its space onto a second line of the 2rem row (a
  choice of the fix, to keep the designation's column; pending by eye with the rest of T15, two such
  rows running together especially).
- **Fixed in RM1 validation (2026-10-02): frame selection measures from geometric centres (m1).**
  `sceneFrameFor` measured each candidate's distance from `origins.bodyCentreM`, which in a server
  scene is the body's apparent position for every body but the ship's local one, against Design
  note 6's "geometric and present … never apparent". `CameraScene` gains `selectionOrigins`, the
  scene's origins with every body at its geometric centre: `ViewBody` gains an optional
  `geometricCentreM`, which `viewSceneFromServer` sets to `sceneAt`'s `geometricM` for each placed
  body it draws apparent, and `cameraSceneOf` builds `selectionOrigins` from it
  (`sceneOrigins(scene, "geometric")`). The camera is placed where the view draws it, by the drawn
  origins, the same point whatever frame its pose is held in, and only the candidates' centres are
  geometric. (A first version placed the pose from its own frame's geometric origin; the review found
  that a camera then moved on entering a light-shifted moon's frame, by up to about four Hill radii
  for Io, and left and re-entered it every step.) A camera hovering at a drawn moon whose light-time
  shift passes its Hill radius is therefore not in that moon's frame: frame selection then follows
  where the moon is, not where it is seen, which costs no precision since positions are differenced
  in `f64`. Drawing, the rebase on a change of frame and the camera report use the drawn origins.
  Tested in `state.test.ts` (a moon drawn 10⁸ m from where it is: the same drawn point selects the
  planet whether its pose is held in the system frame or the moon's) and `fromServer.test.ts`.
  **For the owner:** this keeps Design note 6's "never apparent" literally; the other choice is to
  measure in drawn space and amend the note to say the camera's twin uses drawn positions.
  **Decided (2026-10-02, delegated decision):** the other choice. Selection measures to the drawn
  centres and `selectionOrigins` is removed (with `ViewBody.geometricCentreM` and `sceneOrigins`'s
  `"geometric"` mode); the camera keeps m1's placement by the drawn origins. Design note 6 is
  amended. The m1 tests are replaced: a camera 10⁷ m from a drawn moon is in the moon's frame
  whether its pose is held in the system frame or the moon's, and one turning at rest beside it for
  100 `stepFreeCamera` steps stays in that frame at a drawn position constant to 1 mm;
  `fromServer.test.ts` draws Jupiter 1.5 Hill radii from its geometric centre and a camera
  2 × 10⁸ m from the drawn Jupiter is in its frame (it fails under m1's selection).
- **Fixed in RM1 validation (2026-10-02): the no-tidal-radius branch is tested (m5).**
  `serverScene.test.ts` now has a live scene whose system's tidal radius was not sent: it is not
  drawn, reads `SCENE NOT AVAILABLE: the system's tidal radius was not sent` as a fault, and
  `viewProvenance` gives `kept`, so the kept scene stands in; `fromServer.test.ts` has the
  matching `serverSceneGap` case, `no_tidal_radius`.
- **Fixed in RM1 validation (2026-10-02): two citations (m11).** `body_frame.rs`'s Pluto and Charon
  test values now cite the NASA Pluto fact sheet (Pluto's heliocentric orbit) and Brozović et al.
  2015, Icarus 246, 317 (the masses and Charon's orbit), as the Earth and Moon helper cites its
  fact sheets; `PSF_QUAD_PX` states its reason, Design note 10's point-spread function: at σ =
  0.64 px, ±3.5 px about the star's pixel centre leaves out at most 2.8 × 10⁻⁶ of the light, with the
  star at its pixel's edge, 3 px (4.7 σ) from the quad's near side in each axis.
- **Fixed in RM1 validation (2026-10-02): `ENABLE` before `INHIBIT` (m9).** The exposure panel
  offered `INHIBIT` first, while the guide's general rule gives congruent pairs "in a consistent
  order", `ENABLE`/`INHIBIT`; the guide's own exposure bullet and its draft nomenclature row said
  `INHIBIT` and `ENABLE`, against that rule. Following the general rule, the panel now offers
  `ENABLE` then `INHIBIT` (tested in `ViewDisplay.test.tsx`), and the guide's exposure bullet and
  row, this plan's T15 text and the panel's TSDoc name the pair in that order. The row stays a draft
  for the owner. **For the owner:** the exposure bullet in "Controls and commanding" is not a draft,
  and was changed here only to agree with the guide's own pair rule; it awaits the owner's
  confirmation with the row.
- **Fixed in RM1 validation (2026-10-02): the marks' labels and the count line (m6, m7, m8, m10).**
  - **`FROM CAMERA` (m6).** The canvas labels read `row.range` and dropped the qualifier the list
    adds with no own ship; both now read `rangeText(row)`, so every range from the camera says so
    (Design note 17).
  - **A missing closure rate (m7).** With an own ship but an unknown velocity the label's closure
    rate disappeared. `MarkRow` gains `closure`, a `ClosureReading` (`none`, `unknown` or `known`), computed in `markRows` by the draw list's own rule
    (`closureRateMPerS`, now exported from `symbology.ts`): `+3.40 m/s`, `—` where a velocity is not
    known, shown in `--text-muted` (`.readout__missing`), and nothing for a body or with no own
    ship. The labels read it from the row, and the list's options carry it in their accessible names
    (`closure +3.40 m/s`, or `closure not known`), since the labels are hidden from assistive
    technology. The list shows no closure column: the 12ch `KIND` column already takes the side
    panel's width, so a sighted operator reads the closure rate on the canvas labels (a narrowing of
    the finding's fix, by choice). The kept scenes give their craft no velocity, so their labels now read `—`.
  - **The count line (m8).** `STARS n DRAWN · …` was set as a statement in proportional B612; it
    is now `ViewLabelBlock`'s `countLine`, an `output` in B612 Mono with tabular figures
    (`.view-label__count`).
  - **Labels follow their marks (m10).** The labels were placed from the 4 Hz published anchors,
    so they trailed a moving camera's marks by up to 250 ms. `ViewMarkLabels` places each label
    once as it mounts and hands it to the stage through `labelRef`; the drawing loop then moves
    every label with its mark each frame (`markLabelTransform`), and only the text changes at 4 Hz;
    a label whose mark that frame did not draw is hidden until the next readout removes it.
    `ViewDisplay.test.tsx` shows a label moving between two readouts. Pending by eye with the rest
    of T15.
- **Fixed in RM1 validation (2026-10-02): R02.T16.a's census counts are taken (m4).** The counts
  are exact and do not need a quiet machine, so the four queries' census, their rows with and
  without V, and the merged count at V ≤ 6.5 (1,371) are now in Verification; only the times stay
  pending on a quiet machine.
- **Fixed in RM1 validation (2026-10-02): the sphere occluder's slope push (m2).**
  `occluderSphere.wgsl` pushed by `max(slopeX, slopeY)`, which falls up to √2 short of the 2.75 px
  `SLOPE_SCALE` is sized for where the depth's gradient runs diagonally, so the outer part of a
  graticule stroke's inner casing could fail the depth test there. It now pushes by
  `length(vec2f(slopeX, slopeY))`; the shader's per-pixel scale is the same on both axes, so that is
  the magnitude in pixels. Design note 5's 0.75 px limb bound was computed from the radial slope,
  the gradient's length, so it is unchanged and now holds in every direction (the validator's
  estimate of 1.06 px does not apply: `max()` equalled the length only where the gradient lay along a
  screen axis, and fell short elsewhere). `checkWireframe`'s new `checkSphereSlope` reads a diagonal
  texel's depth and compares it with both forms computed in `f64`; on the RTX 3080 it read
  0.02107446, the magnitude's 0.02107446, against the old form's 0.02138445.
- **Fixed in RM1 validation (2026-10-02): a star sprite drawn on the GPU (m3).** No committed
  check drew a sprite: the kept scenes have no stars, and `starSprite.wgsl` was only compiled.
  `checkWireframe`'s new `checkStarSprite` draws one sprite at (32.3, 20.8) px, colour (2, 1.2, 0.8)
  per unit weight, and against a frame with none checks that its peak is in its own pixel, that no
  channel outside its 7 × 7 quad changes, and that the summed texels are within 0.5 % of
  `spriteToneCurve` of the colour times each pixel's PSF weight, computed in `f64` with the shader's
  pixel-centre convention. On the RTX 3080: summed (1.997, 1.313, 0.9607) against (1.998, 1.313,
  0.9609).
- **RM1 validation's GPU runs (2026-10-02), for m2 and m3.** `just test-render` on SwiftShader
  passes in both variants with the three new checks. The whole harness, run hidden and offscreen on
  the RTX 3080 under the client's switches, passes 78 of 78 checks in both variants (`default`,
  `no-subgroups`) at build 1394abb, now e6b42914. With the shader's old `max()` form
  put back, the slope check fails on the RTX 3080 (depth 0.02138445 against 0.02107446),
  so it is a real regression test.
- **Fixed in RM1 validation (2026-10-02, integration MINOR-2): no anchors outside the view.**
  `buildWireframeDrawList` culled only marks behind the camera, so a mark in front of it but outside
  the view still got a pickable anchor and a DOM label, laid out thousands of pixels off the stage.
  An anchor is now kept only within the view or `ANCHOR_MARGIN_REM` (2 rem, the guide's touch
  target) of its edge; the screen-space symbology is unchanged (the GPU clips it). Tested in
  `drawList.test.ts` with the camera turned 40° off the other craft, which fails without the cull.
- **Fixed in RM1 validation (2026-10-02, integration MINOR-1): the engine outlives the stage.**
  `ViewStage`, keyed by its scene so that a new scene starts afresh, owned `useViewEngine`, so the
  server's scene arriving (and a kept scene standing in again after a refusal or a timeout) asked
  for a new adapter and device and showed `GRAPHICS ACQUIRING ADAPTER` for 0.25–0.5 s on the RTX 3080. The engine is now made in `ViewPanels`, above the keyed stage, and handed to it; a new scene
  still remounts the stage, its canvas and its view, but on the same engine. Tested in
  `ViewDisplay.test.tsx` (one engine across a change of `SCENE`, no `GRAPHICS ACQUIRING ADAPTER`),
  which fails on the old code. Pending by eye: the switch on the live server scene.
- **RM1 validation (2026-10-02): the default seat framed none of the system's bodies.** The
  integration validation placed the stand-in at rest 1 au along galactic +x from the barycentre and
  saw only orbit lines and stars. Not a defect of the camera: `seat` is the default preset where
  there is an own ship (R02.T9.a), it looks along the hull's −z, and the stand-in's attitude,
  R02.T17's choice until the flight model, puts the nose along its velocity in the system frame
  or, at rest, along galactic −z, where that placement had nothing. The camera is unchanged.
  `just place-ship` (R03.T6's note) places the stand-in so that the nose has a body ahead: by
  default at rest in the first planet's frame, 0.01 au behind it along its orbital velocity, which
  live put planet `/256` of FPF 1Z0P1Z D-35 at 1.50 Gm in the centre of the frame.
- **Off-view occluder spheres, and the off-view test at R02's level (R07.T19.e, 2026-10-06; a
  pointer from R07).** `packWireframe` now packs no occluder sphere wholly beyond a side plane of
  the view widened by `OUTSIDE_VIEW_MARGIN_PX`, 8 px (`sphereOutsideView`), where
  `sphereScreenRect` gave a sphere behind the camera or across its plane the whole view, each
  fragment rejecting itself. The sphere writes depth only where a pixel centre's ray meets it, so
  nothing it wrote is lost. `sphereOutsideView` and `OUTSIDE_VIEW_MARGIN_PX` moved from R07's
  `bodies/regime.ts` into `wireframe/submit.ts`, beside `sphereScreenRect`, for R06's host discs
  and R07's lit bodies as well. Recorded in R07's Risks, "Deviations in T19.e, as built".
- **Deviations in R02.T19, as built** (2026-10-27; lane `r02-t19` from 1808146a;
  `decision-r08-approximate-plate.md` §7 item 2, and `decision-r02-t19-leans.md` on the lane's
  leans).
  - _The stretch._ A new module, `view/wireframe/spheroid.ts`: `DatumSpheroid { pole, stretch }`
    (a ÷ c above 1, the pole a unit vector along the camera frame's axes), `datumSpheroidOf`
    (`null` for a sphere, a prolate figure or radii that are not finite and positive), `stretched`
    and `unstretched` (L v = v + (s − 1)(v · p) p and its inverse, each returning its very argument
    for a sphere) and `angularDistortion` (s). Everything the wireframe asks of a body that is not
    about pixels (which side of a tangent plane the camera is on, where a line of sight meets or
    grazes the body) is kept by L, so it is answered on the sphere of radius a about L c with R02's
    closed forms and mapped back.
  - _The figure and its axis._ `GraticuleBody.spheroid` (optional); `datumSpheroidOfFigure(figure)`
    takes R07's `BodyFigure` from `ViewBody.appearance.figure` about `figurePole` (the leans'
    ruling, item 2), with `ViewBody.radiusM` as a. `graticuleRotation` draws a flattened body with
    no rotation about the spheroid's pole instead of the orbit normal; a sphere keeps the orbit
    normal. No wire or protocol change: the pole was on the client already.
  - _The lines._ The limb is the stretched sphere's circle of tangency mapped back, its points
    added to c after the map. The graticule's facing test is `cosineWindows` on −n · L c > a, and
    each point c + L⁻¹(a R n). The parallels stand at planetocentric (geocentric) latitudes φ, as
    R10's `graticulePatch` takes them, at the reduced latitude atan((a ÷ c) tan φ) on the stretched
    sphere; the meridians are the sphere's. Planetographic parallels would stand up to 5.90° of
    latitude off them on Saturn (5.87° at 45°; Earth 0.19°, Mars 0.34°, Jupiter 3.84°).
  - _Over the image._ `limbInside` and `outlineConicOf` take L u and L c in the cone's quadric, so
    the outline is the spheroid's conic and the inset is exact on it. `insideThresholdM`'s safe cut
    is the stretched sphere's with its angular inset s times as large: the stretch's map of
    directions turns two lines of sight apart by at most σ_max ÷ σ_min = s, and maps the grazing
    lines of sight to the spheroid's, so a line of sight s ε inside the stretched cone stands at
    least ε inside the real one; θ_min is the sphere of radius a's. The ruling's note that the
    sphere's argument does not carry through the stretch holds of the argument unscaled; with the
    factor it does (confirmed, `decision-r02-t19-leans.md` item 8), and the tests check every run
    point on the spheroid's conic all the same, at the centre, near a corner of a 60° field and in a
    120° field.
  - _A window with no safe cut._ On a spheroid, whose safe cut stands farther in, a facing window
    with none is searched beyond its middle, at its ends and its eight even steps
    (`windowsInside`'s `searchWhole`): the tilted `TEST SATURN`, centred at (1500, 330) while it
    was built, lost its 75° parallel's stretch across λ = 0 under the middle alone. In T19's own
    commit a sphere keeps T16.g's middle-only rule; the commit after it searches the whole window
    on every body (below, "Fixed in R10.T16.g's follow-up").
  - _The cut._ `outlineLeastDiameterPx`: twice the least angular semi-axis of the cone of lines of
    sight that graze the spheroid, from the eigenvalues of uᵀMu ≥ 0, M = L(sin²α′ I − [ĉ′]ₓᵀ[ĉ′]ₓ)L
    (the normal of the plane of the line of sight and the pole is one eigenvector), at the
    centre-pixel scale; a sphere's `angularDiameterPx` itself. The regimes and the graticule's step
    keep the equatorial measure, as the image sizes them. On `TEST SATURN` at 482 Mm it is 376.43 px
    equator-on and 416.30 pole-on, against 416.91 across the equator.
  - _The occluder._ `OccluderSphere.spheroid` (optional); a flattened body's occluder is its
    figure with both radii inset, a′ = `occluderRadius(a, d)` and c′ = `occluderRadius(c, d)`
    (the ruling's recommendation), its stretch a′ ÷ c′ and its `altitudeM` |L′ c| − a′ in `f64`.
    `occluderSphereHit.wgsl` intersects the stretched ray with the stretched sphere, divides the
    distance back by the stretched ray's length, and takes the slope term's normal along
    L′²(hit − c); a sphere takes the sphere's sums through `select`, the ray never renormalised.
    **Deviation from the ruling's "a fourth row"** (confirmed, `decision-r02-t19-leans.md` item 8):
    the axis rides in the third row's three spare lanes as q = √(s′ − 1) p (`spheroidAxis`),
    L v = v + (v · q) q, so the stride stays 3 and no sphere's row changes; the ruling's conditions
    are met: `OCCLUDER_SPHERE_ROWS` in TypeScript,
    `SPHERE_ROWS` in WGSL, and `submit.test.ts` reads the WGSL source for it and for every read of
    `spheres`. With the stride unchanged, `occluderSphere.wgsl` and `occluderSphereSurveyed.wgsl`
    read the spheroid through the library's two functions and are not among the changed files;
    `submit.test.ts`'s sphere rows, `sphereCentres` and `test/beyondView.ts` stand as they were,
    and the CPU twin `writtenPixelCount` stays a sphere's, for R07.T19.e's off-view test. The
    surveyed stand-in, min(a, the survey edge's polar radius), is kept for a sphere; a flattened
    body's survey edge, on its figure, stands outside its inset spheroid.
  - _`behindLimb`_ is unchanged in `cull.ts`: `drawList.ts`'s `shown` stretches the point and the
    centre along each limb's pole before it, so `cull.ts` is not among the changed files. A moon
    seen past `TEST SATURN`'s pole, outside the figure and inside its sphere, keeps its mark.
  - _The smoke._ `datumFrame.ts` draws `TEST SATURN` airless (the ruling's item 5) in five frames
    in T16.g's group: equator-on, the view straddling the north pole, with the datum, with none and
    with the sphere's datum as the control; pole-on with the datum and with none. The group moved
    from part 11 to part 10, last there (`page.ts`'s one line and its two passages, with
    1808146a's gate's figures). One more check, in part 1's wireframe group (`smoke/wireframe.ts`):
    `R02.T19 a body's occluder is its spheroid`, its depth on the GPU against the `f64` quadric at
    every texel clear of the limb, and the cleared depth where the ray misses the figure inside the
    sphere of its equatorial radius: added because no WGSL compiler runs in `just ci` and the CPU
    twin is a sphere's. Its spheroid, 6 by 4 m at 10 m with its pole off every axis, is flatter
    than the wire allows (f ≤ 0.2), so that the stretch runs obliquely across the view and along
    it. On the lane's tree before its gate (a load of 3 to 8), part 10 held 116 and 119 s, the
    group 36 and 34 s, and part 11 119 s on both variants (1808146a's gate: 81 and 85 s, 130 and
    135 s; e64fcb9b's part 11 153 to 154 s); the gate's figures are in the lane's report.
  - _The guide._ The ruled sentences: `ROTATION: NOT YET MODELLED`'s "A flattened body's is drawn
    about the pole its figure is drawn about instead, so that its equator lies on the figure's.",
    and the datum bullet's "on a flattened body its least,". §8.2 (a)'s "its label" went in its
    own commit under R10.T16.g's ID, first in the series.
  - _A sphere's lines are unchanged._ A scratch comparison (not committed) of 20,000 random
    spheres, in both styles, at both line scales, the low setting among them, with the
    implementation at 1808146a: every coordinate the same under `Object.is`. The committed tests
    hold a figure with a = c to a body with none, and the spheroid at a stretch of 1 + 10⁻¹² within
    (s − 1) d of the sphere's, half a millimetre at 482 Mm. Tilted, `TEST SATURN` is centred at
    T16.g's place near the corner, (1640, 280).
  - _`TEST SATURN`'s figures_ (482 Mm, 1920 × 1080 at 60°): equator-on, at a line scale of 2, the
    sphere's outline stood 20.53 px beyond the figure at the pole and its inside limb's centreline
    17.00 px (15.50 at 3); the spheroid's limb now stands δ_limb + 0.031 to + 0.278 px inside the
    figure's outline. Pole-on the sphere's outline stood 0.31 px beyond, its inside limb's
    centreline 3.22 px inside (δ_limb 3.5, so its casing 0.28 px beyond); now from δ_limb + 0.031
    to δ_limb + 0.279. Tilted 26.7° near the corner, at (1640, 280), the sphere's outline 25.40 px
    beyond the figure before, δ_limb + 0.031 to δ_limb + 0.281 after. Every point of every line is
    on the spheroid to 10⁻¹⁴ of a, and every meridian and parallel point at least its reach + 1/32
    px inside, its cut ends at it.
- **Fixed in R10.T16.g's follow-up (2026-10-27; `decision-r02-t19-leans.md` item 7, a blocker of
  low severity, a visibly wrong picture): a window with no safe cut keeps its far stretch, on every
  body.** R02.T19 found it. Over the image, T16.g's `windowsInside` kept only the stretch about the
  middle of a facing window that held no safe window, so a parallel's piece across λ = 0, or a
  meridian whose middle runs within its reach of the limb, was lost though it stood its reach
  inside: 114 of 20,000 random spheres in a scratch comparison (0.57%), never a line beyond the
  figure. The commit after T19's, R10.T16.g's "A window with no safe cut keeps its far stretch, on
  every body", removes `searchWhole`, so that every body's window is searched at its middle, its
  ends and its eight even steps, and drops the rounding test's limb-only filter over the image.
  The scratch comparison after it, against the code at 1808146a, both styles: the 114 spheres gain
  runs and lose none, and every other sphere's lines are the same.
  - _Tests_ (`bodies.test.ts`, each failing under the middle-only rule): a sphere whose 30°
    parallel's facing arc straddles λ = 0, its safe arc on one side, now runs across it, each cut
    end at its reach + 1/32 px; a sphere whose meridian at 150° runs its middle near the limb keeps
    its far stretch, its cut end the same. And a completeness property over 213 spheres (the 13
    poses of the 114 with a rotation, no orbit normal and the high setting, and 200 more from a
    fixed seed), in four tests of about 3 s each: every point of each facing arc, sampled at 1,024
    points, on the view and at least its reach + 1/32 + ε px inside the exact outline, with
    ε = 0.02 px, lies within 0.5 px of a drawn run of its line. Under the middle-only rule three
    of the four fail (59, 203 and 149 points undrawn), and at ε = 0.25 px one; with the fix none.
    The eight even steps needed no densifying.
- **Deferred findings (2026-10-13 rule) (R02.T19)** (recorded, not ruled; each leaves the
  algorithm and the contracts as built).
  - _The inside graticule's cost on a spheroid_ was not timed; the conic's sums and the reduced
    latitude add a few operations a point to T16.g's (about 2.0 ms for a 416 px Earth, Node on a
    laptop), for R12's budget.
- **Carried (R02.T19; `decision-r02-t19-leans.md` item 1), with no deadline.** The first latitude a
  console shows in words takes the graticule's convention, planetocentric, and names it in its
  glossary row; if it cannot, the guide then states the graticule's.
- **Deviations in R02.T19.b, as built** (2026-10-30).
  - _The range_ is 340 Mm, not the advice's 250 Mm: at a 60° horizontal field (`fovXRad`, as
    the view's) 250 Mm makes the disc some 550 px across of the view's 720; at 340 Mm the figure's
    polar diameter is 360 px equator-on, its disc 398 px pole-on (lean, 2026-10-30).
  - _The frames._ `TEST SATURN`'s own medium, `ATMOSPHERE TEST`'s `saturn-oblate` on Saturn's
    spheroid (`builtOfCase`), its disc a Lambert sphere of its ground albedo; the Sun-like disc at
    1 au, at 64° of phase; a fixed EV100 of 15, no meter (lean, 2026-10-30).
  - _The captures' time._ `CAPTURES_WATCHDOG_MS` stays 1,380 s: twice the capture groups' total
    with the datum's, measured in a pod, stays within it.
  - _What to look for:_ the limb on the figure's edge, inside it in the photorealistic style and
    centred on it in the wireframe, and the graticule's meridians ending at the poles.
  - _Found by the captures_, as built before them: a datum line that projects straight through
    the sub-camera point is never subdivided, and its chords sag some 100 km behind the occluder's
    4 × 10⁻⁶ d margin where the depth slope is near zero. At 340 Mm, equator-on in both styles, the
    equator is gone ±17 px about the disc's centre and the central meridian ±38 px; pole-on, in
    the wireframe, every meridian within 17 px of the pole. Not fixed here.
  - _Fixed_ (2026-10-30): `CurveSpec.depthSagWithin` (`DepthSagWithin`), set by `graticule` on its
    meridians and parallels, halves a span up to 8 times more until its chord sags within half the
    occluder's margin plus half a pixel of its least depth slope (lean, 2026-10-30: the margin alone
    cost 13 times the time). `projection.ts` gains `projector`.
- **The render thread's per-frame terms** (perf-main-thread, 2026-11-04; the owner's M5 profile and
  the pod's), each bit for bit.
  - R07's eclipse term keeps each law's annuli (`annuli.ts`' `keptAnnulusEdges`, at most
    `ANNULUS_SETS_KEPT`, read-only `AnnulusSetView`s), which `eclipseVisible` remade for every star
    and channel at every frame of the glare and the incident meter.
  - The graticule's cut over the image takes the camera's rotation and focal length once a body
    (`bodies.ts`' `OutlineView`), not at each of its bisections' points.
  - The star sprites take their projector and pixel solid angle once a frame
    (`projection.ts`' `pixelSolidAngleBy`).
- **The render thread's next cuts and React's renders** (perf-render-thread-2, 2026-11-05), each
  bit for bit.
  - The sky label's darkest band texel is kept a band (`viewSky.ts`), and the sky's sprites keep
    each selection's names, illuminances and places (`sprites.ts`); `StarSprite.directionF32` is
    gone.
  - `useScene` hands out one view a snapshot, and `ViewSceneProvider` makes its children again
    for their provenance alone; the stage is `memo`'d (`Stage`), so `ViewPanels`' props to it stay
    stable (`useMemo`, `useCallback`) and a new one must too.
  - The stage has no `useThrottledValue`: the loop sets `published` and `shown` at its 4 Hz turn;
    a command sets `published` at once and reaches `shown` at the loop's next turn, or with no loop
    at once and then at the interval's end.
  - The inspection timing file is version 5: each window's React commits (`react`, the
    check-only hook of `reactCommits.ts`) and each thread's `reactMs`.
- **A served giant's orbits and rings over the image** (R08.T17's fix lane, 2026-11-05).
  - The moons' orbits, seen nearly edge-on from inside them, drew across the planet they pass
    behind, in black casings. `curve.ts`' `sampleCurve` halves a span until its ends' reversed
    depths are within `DEPTH_RATIO_MAX`, 2 (a run cut at the near plane ends 0.1 m ahead and 10⁹ m
    aside); `Sample` gains `depth`. Orbits and ring edges take `distanceSagWithin`: a chord's
    nearest point within `CURVE_DEPTH_SAG_SHARE`, 10⁻³ of the curve's distance (lean,
    2026-11-05), where an edge-on chord cut across the orbit's inside.
  - `ringEllipse` returns `RingLines` (`edges`, `ticks`); the draw list draws the ticks as
    `ring:<body>:ticks` with `LineBatch.grid`, which `overlayDrawList` leaves out at GRID OFF, the
    edges kept as the ring's stand-in (Design note 17; lean, 2026-11-05).
  - _SwiftShader's alone_: from 243 Mm, one or two of those orbits' casings still cross the planet
    in black at some view sizes, their strokes hidden. An f64 check, 64 points a chord, finds no
    chord before the planet, and a casing and its stroke differ in depth by under 1% there. Pending
    the owner's GPU look.
- **The free camera held above the ground** (fix-black-edges-reverse, 2026-11-28).
  `stepFreeCamera` takes `floor?: FreeFloor`; `viewRun.ts`' `freeFloorOf` holds a `FREE` camera in a
  body's frame `FREE_CLEARANCE_M`, 1.7 m (lean, 2026-11-28), over the drawn surface per tick,
  sliding, from `orbitGroundOf` (now also for `FREE`; `OrbitGround.ceilingAboveDatumM`;
  `TerrainGroundSource`). Eased moves between presets and scripted poses are not held.
