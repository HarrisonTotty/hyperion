/**
 * The engine-agnostic interface: the only rendering types the rest of the renderer sees.
 *
 * @remarks
 * Only `view/engine/webgpu/` allocates on the device, which the boundary test enforces (R01
 * Design note 1). One `GPUDevice` drives any number of views, each through its own canvas context
 * at its own size. Every material is standard WGSL under {@link BIND_GROUPS}' convention (Design
 * note 23); depth is reversed and `depth32float`.
 */

import type { KernelPair } from "./kernels";
import type { AllocationEvent, BufferSpec, MemoryCategory, TextureSpec } from "./memory";
import type { AdapterOutcome, CapabilityOverrides, GpuCapabilities } from "./platform";
import type { GpuTimer, GraphicsFault, GraphicsStatusStore } from "./status";

/** The one depth convention: `depth32float`, cleared to 0, compared greater-or-equal. */
export type DepthPolicy = "reversed-z-float";

/**
 * The colour formats a render target may have. `rgba32float` is kept out: it would double the
 * bandwidth of a bandwidth-bound GPU for no visible gain (the brainstorm's Decision "Light").
 *
 * @remarks
 * `r32uint` is an ID target (plan R14, R14.T2.b; an ask of R01): a render attachment that is never
 * blended, has no mips and is never filtered, cleared to `0xffff_ffff`, none (Design note 9), and
 * written by a material's `u32` output; a later draw reads it as a `texture_2d<u32>` by `textureLoad` (a binding of
 * `sampleType` `uint`). It takes the scene's depth through {@link RenderTargetSpec.depthOf}.
 */
export type ColourTargetFormat = "rgba16float" | "rg11b10ufloat" | "rgba8unorm" | "r32uint";

/** A size in device pixels. */
export interface ViewSize {
  readonly widthPx: number;
  readonly heightPx: number;
}

/** A mesh the engine owns. */
export interface MeshHandle {
  readonly kind: "mesh";
  readonly name: string;
}

/** A material the engine owns. */
export interface MaterialHandle {
  readonly kind: "material";
  readonly name: string;
}

/** A post-process the engine owns. */
export interface PostProcessHandle {
  readonly kind: "post-process";
  readonly name: string;
}

/** A compute kernel the engine owns, with the variant it chose. */
export interface ComputeHandle {
  readonly kind: "compute";
  readonly name: string;
  readonly path: "reference" | "subgroup";
}

/** A GPU buffer the engine owns. */
export interface BufferHandle {
  readonly kind: "buffer";
  readonly name: string;
  readonly bytes: number;
}

/** A GPU texture the engine owns. */
export interface TextureHandle {
  readonly kind: "texture";
  readonly name: string;
}

/**
 * A render target's colour format, or a view's canvas: `canvas` through its `-srgb` view, and
 * `canvas-in-pass` through its own format, for a submission with `encoding` `"in-pass"` (R07.T15);
 * or `depth-only`, a {@link DepthLayerTarget}'s passes, which have a `depth32float` attachment and
 * no colour target at all (plan R10, R10.T9.b).
 */
export type RenderTargetFormat = ColourTargetFormat | "canvas" | "canvas-in-pass" | "depth-only";

/**
 * What a material's pipelines are prepared for ({@link RenderEngine.prepareMaterial}; plan R10,
 * R10.T14.d): a {@link RenderTargetFormat} as `createMaterialAsync` takes it, a colour format both
 * with and without depth (with depth alone for a material that writes `frag_depth`, plan R12,
 * R12.T7.a), or a colour format with depth or without it alone, as a pass that always draws one way
 * into it needs.
 */
export type PreparedTarget =
  RenderTargetFormat | { readonly colour: ColourTargetFormat; readonly depth: boolean };

/** An offscreen colour target to create. */
export interface RenderTargetSpec {
  readonly name: string;
  readonly size: ViewSize;
  readonly format: ColourTargetFormat;
  /** Sampled mips, generated after rendering. */
  readonly mips: number;
  /** Whether it has a `depth32float` of its own, with `COPY_SRC` and `TEXTURE_BINDING`. */
  readonly depth: boolean;
  /**
   * Drawn with another target's depth, loaded and stored, in place of a depth of its own (plan
   * R14, R14.T2.b): an ID target tested against, and writing, the scene target's depth. The other
   * target is of the same engine, has a depth and is this one's size at each render; `depth` is
   * then `false`.
   */
  readonly depthOf?: RenderTarget;
  /** `render-targets` unless a later plan names another. */
  readonly category: MemoryCategory;
}

/** An offscreen target: drawn like a view, sampled as a texture by later passes. */
export interface RenderTarget {
  readonly name: string;
  readonly colour: TextureHandle;
  /** The depth it draws with: its own, {@link RenderTargetSpec.depthOf}'s, or `null` for none. */
  readonly depth: TextureHandle | null;
  resize(size: ViewSize): void;
  /**
   * Renders into level 0; a chain of levels is one target per level.
   *
   * @throws {@link DepthSelfSample} when a draw samples the depth the target draws with, its own
   * or {@link RenderTargetSpec.depthOf}'s, and {@link ColourSelfSample} when the pass that writes
   * its colour (the draws', or the last post-process's) samples it.
   * @throws Error for an `r32uint` target's frame with post-processes, or a `depthOf` target whose
   *   depth is gone or of another size (plan R14, R14.T2.b).
   */
  render(frame: FrameSubmission): void;
  dispose(): void;
}

/** One render of {@link RenderEngine.renderTargets}: a target and the frame drawn into it. */
export interface TargetRender {
  readonly target: RenderTarget;
  readonly frame: FrameSubmission;
}

/** The GPU-side arguments of an indirect draw or dispatch, in WebGPU's layout. */
export interface IndirectArgs {
  /** Created with `GPUBufferUsage.INDIRECT`. */
  readonly buffer: BufferHandle;
  readonly offsetBytes: number;
}

/**
 * A depth-only target of square array layers to create (plan R10, R10.T9.b): the terrain's shadow
 * cascades, each layer drawn by a pass of its own and the whole sampled as one
 * `texture_depth_2d_array`.
 */
export interface DepthLayersSpec {
  /** Its name, and its texture's in allocation events. */
  readonly name: string;
  /** Texels on a side of each layer, at most the device's `maxTextureDimension2D`. */
  readonly sizePx: number;
  /** Array layers, 1 to 256 (WebGPU's default `maxTextureArrayLayers`). */
  readonly layers: number;
  /** `shadows` for the cascades. */
  readonly category: MemoryCategory;
}

/**
 * One pass of a {@link DepthLayerTarget}'s render: its draws into one layer, depth only.
 *
 * @remarks
 * The layer is cleared to 0, reversed depth's far, before the draws, and stored. The `Frame` the
 * draws read is this pass's own, from its matrices and the layers' size, as a
 * {@link FrameSubmission}'s is: each pass is a submission of its own.
 */
export interface DepthLayerPass {
  /** The pass's label in {@link PassTimes}, stable across frames (R12 keys its records on it). */
  readonly label: string;
  /** The layer it draws into, 0 to `layers` − 1. */
  readonly layer: number;
  /** As {@link FrameSubmission.viewRotation}: the light's axes, for a cascade. */
  readonly viewRotation: Float32Array;
  /** As {@link FrameSubmission.projection}: reversed depth, WebGPU clip space, column-major. */
  readonly projection: Float32Array;
  /** Encoded in order, each through its material's pipeline for `depth-only`. */
  readonly draws: ReadonlyArray<DrawItem>;
}

/**
 * A depth-only target of array layers (plan R10, R10.T9.b): one `depth32float` 2D-array texture,
 * each layer rendered as its own attachment, sampled by later passes as a `texture_depth_2d_array`,
 * through a comparison sampler ({@link SamplerSpec.compare}) for shadows.
 */
export interface DepthLayerTarget {
  readonly name: string;
  /** Texels on a side of each layer. */
  readonly sizePx: number;
  readonly layers: number;
  /**
   * The layers, `depth32float`, with `RENDER_ATTACHMENT` and `TEXTURE_BINDING`, made through the
   * engine's one creation path under the spec's category. A material binds it with `sampleType`
   * `depth` and `viewDimension` `2d-array`; the target owns it and releases it at its disposal.
   */
  readonly depth: TextureHandle;
  /**
   * Encodes and submits every pass, in order, each a submission of its own, and each timed under
   * its label.
   *
   * @remarks
   * The passes take no resolve of their own: their times ride the engine's next one, as a
   * dispatch's do, which is the same view's next render's (decision-r10-t9b-design D1). A layer no
   * pass names keeps what it holds. A render of no passes submits nothing; a disposed target, or
   * one whose engine was lost or disposed, draws nothing.
   *
   * @param owner - The view drawing them, which names their command encoders, and through which the
   *   views check counts their main-thread time (`<owner>:shadows`).
   * @throws Error naming the target and the layer for a pass's layer outside 0 to `layers` − 1, or
   *   a layer two passes name, whose second clear would lose the first's draws.
   * @throws {@link DepthSelfSample} when a draw samples the target's own depth. Both are checked
   *   before any pass is encoded, so nothing is submitted.
   */
  render(owner: string, passes: ReadonlyArray<DepthLayerPass>): void;
  dispose(): void;
}

/** One frame's GPU time per labelled pass. */
export interface PassTimes {
  readonly frame: number;
  readonly timer: GpuTimer;
  /** The resolve's passes, in the order they were encoded. */
  readonly passes: ReadonlyArray<{
    readonly label: string;
    /** Its end's timestamp less its beginning's, ns: negative where the counter went back. */
    readonly ns: number;
    /**
     * Its beginning-of-pass timestamp, ns after the resolve's earliest valid stamp (lane
     * fix-mac-gpu-time): with `endNs`, its span, by which passes that overlap, as Metal's do, are
     * told apart (`passSpans.ts`). Both are 0 where either stamp was never written, which WebGPU
     * resolves to 0.
     */
    readonly beginNs: number;
    /** Its end-of-pass timestamp, ns after the resolve's earliest valid stamp. */
    readonly endNs: number;
    /** Always `false` now: every pass is the adapter's own and carries its timestamps. */
    readonly bracketed: boolean;
  }>;
}

/** What a dispatch binds, by the names its WGSL declares. */
export interface ComputeBindings {
  readonly uniforms: Readonly<Record<string, Float32Array | Uint32Array>>;
  /** Storage buffers, read or read-write. */
  readonly buffers: Readonly<Record<string, BufferHandle>>;
  readonly sampled: Readonly<Record<string, TextureHandle>>;
  readonly storage: Readonly<
    Record<string, { readonly texture: TextureHandle; readonly level: number }>
  >;
}

/** A vertex attribute's data and its components per vertex. */
export interface VertexAttribute {
  readonly data: Float32Array;
  readonly size: 1 | 2 | 3 | 4;
}

/** A mesh to create. */
export interface MeshSpec {
  readonly name: string;
  /** Metres, relative to the draw's offset. */
  readonly positions: Float32Array;
  readonly indices: Uint32Array | null;
  readonly topology: "triangle-list" | "line-list" | "point-list";
  readonly attributes: Readonly<Record<string, VertexAttribute>>;
  /** Per-instance attributes, stepped once per instance (R02's segment instances). */
  readonly instanceAttributes?: Readonly<Record<string, VertexAttribute>>;
}

/** A shader stage a `@group(2)` binding may be visible to. */
export type ShaderStageName = "vertex" | "fragment";

/**
 * A storage buffer a material reads, read-only, at `@group(2) @binding(binding)` (Design note 23).
 *
 * @remarks
 * Visible to both stages unless {@link stages} names fewer. WebGPU counts a storage buffer against
 * `maxStorageBuffersPerShaderStage` in each stage its entry is visible to, and the engine never
 * raises that limit from its default of eight (R10's decision-r10-t10b-r09-t2e §5), so a material
 * that reads more than eight across its two stages declares each binding's own stages.
 */
export interface StorageBufferSpec {
  readonly name: string;
  readonly binding: number;
  /** The stages that read it, both by default; the composed WGSL must read it in no other. */
  readonly stages?: ReadonlyArray<ShaderStageName>;
}

/**
 * A sampled texture a material or post-process declares at `@group(2) @binding(binding)`, bound
 * per draw from `DrawItem.textures` (or `PostProcessItem.textures`) by `name` (Design note 23).
 */
export interface TextureBindingSpec {
  readonly name: string;
  readonly binding: number;
  /**
   * `float` by default; `depth` for a `RenderTarget.depth` read as `texture_depth_2d` with
   * `textureLoad` (R05); `unfilterable-float` for an `rgba32float` read without
   * `float32-filterable`; `uint` for an ID target's `r32uint` read as `texture_2d<u32>` with
   * `textureLoad` (plan R14, R14.T2.b), which takes no other format and no other takes it.
   */
  readonly sampleType?: "float" | "unfilterable-float" | "depth" | "uint" | "sint";
  /**
   * `2d` by default; `2d-array` for layers, `3d` or `cube`. It must be the bound texture's own
   * dimension, which the adapter checks at each bind, except that a `2d-array` binding also takes
   * a single-layer 2D texture as a one-layer array (R05.T11.a).
   */
  readonly viewDimension?: "2d" | "2d-array" | "3d" | "cube";
}

/** The pass's input of a post-process: the colour the chain has drawn so far. */
export type PostProcessInput = "hdr-colour";

/**
 * The bind groups of the shader convention (Design note 23): every material and post-process is
 * standard WGSL with these groups, under explicit pipeline layouts.
 *
 * @remarks
 * - `@group(0) @binding(0) var<uniform> frame : Frame;`, the pass's {@link FrameSubmission}
 *   matrices and viewport, declared once in `view/shaders/frame.wgsl`.
 * - `@group(1) @binding(0) var<uniform> draw : Draw;`, the draw's uniforms: for a material,
 *   `offsetFromCameraM : vec3f` first, then its {@link UniformSpec}s in order; for a post-process,
 *   its uniforms alone. Laid out by WGSL's uniform rules, from a per-frame ring with dynamic
 *   offsets. A source that declares `struct Draw` is checked against that layout at creation.
 * - `@group(2)`: the textures, samplers and storage buffers at the bindings their specifications
 *   declare. A post-process's input colour is fixed at {@link POST_PROCESS_BINDINGS}.
 *
 * Vertex attributes are `@location(n)` in the mesh's order: `position` 0, then
 * `MeshSpec.attributes` in insertion order, then `instanceAttributes`. Entry points are
 * `vertexMain` and `fragmentMain`.
 */
export const BIND_GROUPS = { frame: 0, draw: 1, resources: 2 } as const;

/**
 * The fixed `@group(2)` bindings of a post-process's input: the colour drawn so far as
 * `texture_2d<f32>`, and a linear, clamped sampler for it. A specification's own textures and
 * samplers take other bindings.
 */
export const POST_PROCESS_BINDINGS = { "hdr-colour": 0, "hdr-colour-sampler": 1 } as const;

/**
 * The full-screen vertex stage's output a post-process's `fragmentMain` reads: `@location(0) uv`,
 * (0, 0) at the top left of the output.
 */
export const POST_PROCESS_VARYING = "uv";

/** An additive `point-list` pass into a 2D `rgba32float` bake target (R06's sky splat). */
export interface PointSplatSpec {
  readonly name: string;
  readonly vertexWgsl: string;
  readonly fragmentWgsl: string;
  /** A bake scratch, never a frame's colour target (R01 Design note 21). */
  readonly format: "rgba32float";
  readonly blend: "additive";
}

/** A point splat the engine owns. */
export interface PointSplatHandle {
  draw(target: TextureHandle, points: BufferHandle, count: number): void;
  dispose(): void;
}

/** A uniform a material or post-process declares. */
export interface UniformSpec {
  readonly name: string;
  readonly type: "f32" | "vec2f" | "vec3f" | "vec4f" | "mat4x4f" | "u32" | "vec4u";
}

/** A sampler a material or post-process declares. */
export interface SamplerSpec {
  readonly name: string;
  /**
   * `linear` binds as a filtering sampler, `nearest` as a non-filtering one; a comparison sampler
   * binds as `comparison` either way.
   */
  readonly filter: "nearest" | "linear";
  readonly address: "clamp-to-edge" | "repeat";
  /** Its `@group(2)` binding (Design note 23). */
  readonly binding: number;
  /**
   * `greater-equal` makes it a comparison sampler (plan R10, R10.T9.b), declared
   * `sampler_comparison` and read by `textureSampleCompare` or `textureSampleCompareLevel` from a
   * texture bound with `sampleType` `depth`: a texel's comparison gives 1 where the reference is at
   * least the stored depth (under reversed depth, a receiver as near the light as the nearest
   * caster, or nearer) and 0 elsewhere. With `filter` `linear` the four nearest texels' results
   * are filtered bilinearly: 2 × 2 PCF.
   */
  readonly compare?: "greater-equal";
}

/** One view: a canvas with its own context and depth, drawn by the engine's one device. */
export interface RenderView {
  readonly name: string;
  /** Resizes this view's attachments only. */
  resize(size: ViewSize): void;
  render(frame: FrameSubmission): void;
  /**
   * The harness's copy of the canvas texture, by `copyTextureToBuffer`.
   *
   * @remarks
   * Call it in the task that drew the canvas: after `render`, before any `await` that lets the
   * task end, such as a timer or another read-back's mapping. WebGPU destroys a canvas's current
   * texture at the next rendering update, when the canvas is presented, and refuses a copy of it
   * after that. SwiftShader keeps the texture, so only a hardware run shows a late read
   * (R07.T8.a's canvas check on the RTX 3080).
   *
   * @throws {@link CanvasReadBackRefused} (the promise rejects) when the device refuses the copy,
   *   as it does a late read's.
   */
  readBack(): Promise<Float32Array | Uint8Array>;
  dispose(): void;
}

/**
 * One frame of one view or target.
 *
 * @remarks
 * Its draws are encoded in submission order, indirect ones among them, into one pass over the
 * view's or target's colour and depth; with post-processes, that pass draws into an `rgba16float`
 * intermediate of the same size, and each post-process is a full-screen pass reading the colour
 * before it, the last writing the view's or target's colour.
 */
export interface FrameSubmission {
  /** The pass's label in {@link PassTimes}, stable across frames (R12 keys its records on it). */
  readonly label: string;
  /**
   * 4 × 4, translation zero, right-handed (R02 fills it), column-major: sixteen `f32` in WGSL's
   * `mat4x4f` order, as R02's `viewRotation4` gives them. Reaches the shaders unchanged as
   * `frame.viewRotation` ({@link BIND_GROUPS}).
   */
  readonly viewRotation: Float32Array;
  /**
   * 4 × 4, reversed-Z, WebGPU clip space, column-major like {@link FrameSubmission.viewRotation};
   * reaches the shaders unchanged as `frame.clipProjection`.
   */
  readonly projection: Float32Array;
  readonly draws: ReadonlyArray<DrawItem>;
  readonly postProcesses: ReadonlyArray<PostProcessItem>;
  /**
   * How a view's canvas is written: `srgb-view`, the default, through its `-srgb` view, so that
   * the store encodes; `in-pass` through the canvas's own format, the pass writing encoded values
   * itself (R07's tone-mapping pass, which dithers after encoding; R07.T15, decision 2026-10-02,
   * item 6). Offscreen targets ignore it.
   */
  readonly encoding?: "srgb-view" | "in-pass";
  /**
   * `clear`, the default, clears colour and depth before the draws; `load` keeps the colour and
   * depth an earlier submission to the same output drew, so that cased symbology follows the
   * tone-mapping pass (R07.T16). Ignored where the frame has post-processes, whose chain always
   * starts clear. On a view, the earlier submission must be in the same task: a canvas's texture
   * expires once the task yields.
   */
  readonly colourLoad?: "clear" | "load";
  /**
   * A texture of the output's size and format whose level 0 is copied into the output's colour
   * before the draws, whose pass then loads colour and depth as `colourLoad: "load"` does: with
   * {@link FrameSubmission.scissor}, a pass over part of a frame whose rest keeps an earlier pass's
   * colour (R08.T16.a.2's composite over the air's area). A target's only: a view refuses it.
   * Ignored where the frame has post-processes.
   */
  readonly colourFrom?: TextureHandle;
  /**
   * The output's pixels the draws may write, from its top left; the whole output where absent.
   * Ignored where the frame has post-processes.
   */
  readonly scissor?: TexelRect;
  /**
   * The image's pixel, x and y, at the output's top left (plan R11, R11.T10.e.2): a still's tile's
   * origin in the still, its sample's sub-pixel offset with it, drawn through
   * {@link FrameSubmission.projection} the tile's off-axis M · P; reaches the shaders as
   * `frame.tile.xy`. Absent, (0, 0), as for every view's frame.
   */
  readonly tileOriginPx?: readonly [number, number];
}

/** One post-process in a frame, with its per-frame values, shaped like a {@link DrawItem}. */
export interface PostProcessItem {
  readonly postProcess: PostProcessHandle;
  /** By {@link WgslPostProcessSpec.uniforms} name; they fill its `@group(1)` `Draw`. */
  readonly uniforms: Readonly<Record<string, Float32Array>>;
  /** By {@link WgslPostProcessSpec.textures} name (R07's bloom levels). */
  readonly textures?: Readonly<Record<string, TextureHandle>>;
}

/** One draw of a mesh with a material. */
export interface DrawItem {
  readonly mesh: MeshHandle;
  readonly material: MaterialHandle;
  /** Metres, differenced in `f64` on the CPU and narrowed (R02). */
  readonly offsetFromCameraM: Float32Array;
  readonly uniforms: Readonly<Record<string, Float32Array>>;
  /** Per-draw sampled textures; a `RenderTarget.depth` binds as `texture_depth_2d` (R05). */
  readonly textures: Readonly<Record<string, TextureHandle>>;
  /** Default 1; the index reaches WGSL as `@builtin(instance_index)` (R02, R05). */
  readonly instanceCount?: number;
  /** Buffers bound to the material's `storageBuffers`, by name (R05). */
  readonly storageBuffers?: Readonly<Record<string, BufferHandle>>;
  /** Instance and vertex counts written on the GPU (R05's and R11's culling); Design note 19. */
  readonly indirect?: IndirectArgs;
}

/**
 * A WGSL material to create.
 *
 * @remarks
 * The sources are standard WGSL under {@link BIND_GROUPS}' convention (Design note 23): the vertex
 * stage is `@vertex fn vertexMain`, the fragment stage `@fragment fn fragmentMain` writing
 * `@location(0)`, each declaring the groups it reads with explicit `@group`/`@binding`, the
 * `Frame` from `view/shaders/frame.wgsl` included by string concatenation. The two sources may be
 * the same module. A texture bound per draw is a `DrawItem.textures` entry named in
 * {@link WgslMaterialSpec.textures}.
 *
 * The one exception to `@location(0)` is a material drawn into a `depth-only` target, a
 * {@link DepthLayerTarget}'s passes (plan R10, R10.T9.b): its `fragmentMain` writes no location.
 * Its pipelines have no colour target and keep the fragment stage, so that it may `discard`.
 */
export interface WgslMaterialSpec {
  readonly name: string;
  /**
   * The effect's name on the console (`GRAPHICS SHADER REFUSED: <displayName> …`): upper case, at
   * most three words, what it draws; checked by `catalogue.test.ts`. The log keeps {@link name}.
   */
  readonly displayName: string;
  readonly vertexWgsl: string;
  readonly fragmentWgsl: string;
  /** The `Draw` struct's members after `offsetFromCameraM`, in order. */
  readonly uniforms: ReadonlyArray<UniformSpec>;
  readonly samplers: ReadonlyArray<SamplerSpec>;
  /** The sampled textures it declares in `@group(2)`. */
  readonly textures?: ReadonlyArray<TextureBindingSpec>;
  readonly cullMode: "none" | "back";
  /** `false` for R02's lines and sprites. */
  readonly depthWrite: boolean;
  /** `false` for R02's depth-only occluders. */
  readonly colourWrites: boolean;
  /**
   * Every mode keeps the destination alpha, R07's meter class (R01 Design note 21); `additive` is
   * R02's sprites, in linear light. Nothing is reordered by it: draws are encoded in submission
   * order, so the caller submits its blended draws after its opaque ones.
   */
  readonly blend: "none" | "additive" | "premultiplied";
  readonly storageBuffers?: ReadonlyArray<StorageBufferSpec>;
  /**
   * Positive is away from the camera, whatever the depth direction (R02's hull occluder faces;
   * never set on a line pass; the shadow cascades' casters, plan R10, R10.T9.b).
   *
   * @remarks
   * WebGPU's `depthBias` (a whole number of the depth format's least resolvable differences),
   * `depthBiasSlopeScale` and `depthBiasClamp`, each negated for reversed depth. `clamp`, in depth
   * units and positive, bounds the bias's size; 0 or absent bounds it not at all.
   */
  readonly depthBiasAway?: {
    readonly constant: number;
    readonly slopeScale: number;
    readonly clamp?: number;
  };
  /**
   * `primitive.unclippedDepth` (plan R10, R10.T9.b): a fragment's depth outside [0, 1] is clamped
   * to the range rather than the primitive clipped there, so that a caster nearer the light than a
   * cascade's near plane is still stored, at the near plane ("pancaking").
   *
   * @remarks
   * Only on a device with `depth-clip-control` ({@link GpuCapabilities.depthClipControl});
   * creating a material with it on any other throws, since there the cascades pull their near
   * plane back instead (decision-r10-t9-split §5(e) and (g)).
   */
  readonly unclippedDepth?: boolean;
}

/**
 * A WGSL post-process to create: a full-screen pass over the colour drawn before it.
 *
 * @remarks
 * The fragment source is standard WGSL under {@link BIND_GROUPS}' convention, with
 * `@fragment fn fragmentMain(@location(0) uv : vec2f) -> @location(0) vec4f`; the adapter supplies
 * the full-screen vertex stage. The colour drawn so far is at {@link POST_PROCESS_BINDINGS}; a
 * target's depth is read by a full-screen draw instead (R05), not here.
 */
export interface WgslPostProcessSpec {
  readonly name: string;
  /**
   * The effect's name on the console (`GRAPHICS SHADER REFUSED: <displayName> …`): upper case, at
   * most three words, what it draws; checked by `catalogue.test.ts`. The log keeps {@link name}.
   */
  readonly displayName: string;
  readonly fragmentWgsl: string;
  /** The `Draw` struct's members, in order, set per frame by `PostProcessItem.uniforms`. */
  readonly uniforms: ReadonlyArray<UniformSpec>;
  /** `hdr-colour` is always bound; listing it changes nothing. */
  readonly inputs?: ReadonlyArray<PostProcessInput>;
  readonly samplers?: ReadonlyArray<SamplerSpec>;
  /** Further textures, bound per frame from `PostProcessItem.textures`. */
  readonly textures?: ReadonlyArray<TextureBindingSpec>;
}

/** A texture level's region, in texels. */
export interface TexelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The engine: one device, any number of views, and the one path by which GPU memory is made. */
export interface RenderEngine {
  /** The device's features, after the harness's overrides. */
  readonly capabilities: GpuCapabilities;
  readonly depthPolicy: DepthPolicy;
  /**
   * A view drawing into `canvas`, under `name` (the name a `view-refused` fault carries).
   *
   * @throws Error when the canvas gives no WebGPU context or the context cannot be configured;
   *   the caller reports it (`ViewDisplay` shows `NOT_MADE`; a restore reports `view-refused`).
   * @remarks
   * `ResilientEngine` makes a view while there is no device too: it draws from the restore on.
   */
  createView(canvas: HTMLCanvasElement, name: string): RenderView;
  /**
   * An offscreen colour target with its own depth or another's: HDR, bloom chains, stills, the
   * harness, an ID target.
   *
   * @throws Error naming the target when it does not fit the device, or its
   *   {@link RenderTargetSpec.depthOf} has no depth or is not this engine's live target's.
   */
  createRenderTarget(spec: RenderTargetSpec): RenderTarget;
  /**
   * Renders each frame into its target, in order, in one submission (plan R14, the owner's Mac): a
   * chain of targets, each sampling the ones before, such as bloom's levels, draws exactly as each
   * target's own `render` in turn would, in one command buffer and one write of its uniforms
   * rather than one a target; a disposed target's render is left out, as its `render` draws
   * nothing.
   *
   * @throws as each target's `render` does, before anything is encoded, so that nothing of the
   *   chain is submitted; Error for a target another engine made.
   */
  renderTargets(renders: ReadonlyArray<TargetRender>): void;
  /**
   * A depth-only target of array layers (plan R10, R10.T9.b): the terrain's shadow cascades, one
   * set for the engine, drawn again for each view.
   *
   * @remarks
   * As a render target's, its texture belongs to the lost device after a loss, and its owner makes
   * it again at {@link RenderEngine.onRestored}; `releaseTexture` refuses its depth, which its
   * disposal releases.
   *
   * @throws Error naming the target for a size that is not a whole number of texels from 1 to the
   *   device's `maxTextureDimension2D`, or a layer count that is not a whole number from 1 to 256.
   */
  createDepthLayers(spec: DepthLayersSpec): DepthLayerTarget;
  createMesh(spec: MeshSpec): MeshHandle;
  /**
   * A material, its pipelines made as its draws need them.
   *
   * @throws Error naming the material and `depth-clip-control` for a material with
   *   {@link WgslMaterialSpec.unclippedDepth} on a device without that feature.
   */
  createMaterial(spec: WgslMaterialSpec): MaterialHandle;
  /**
   * Resolves once the material's shaders are compiled and its pipelines for `meshes` into
   * `targets` are made, by `createRenderPipelineAsync`, so that no frame waits on a compile.
   *
   * @remarks
   * A pipeline depends on the mesh's vertex layout as well; a mesh not named here has its pipeline
   * made asynchronously at its first draw, which is left out until it is ready.
   *
   * @throws Error, as a rejection, naming the material and the compiler's messages; naming the
   *   material and `depth-clip-control`, as {@link RenderEngine.createMaterial} throws it; or naming
   *   the material, a target's format and the two types, for a fragment output the format does not
   *   take, `meshes` or none (plan R14, R14.T2.b's finding).
   */
  createMaterialAsync(
    spec: WgslMaterialSpec,
    targets: ReadonlyArray<RenderTargetFormat>,
    meshes?: ReadonlyArray<MeshHandle>,
  ): Promise<MaterialHandle>;
  /**
   * Makes a material's pipelines for `meshes` into `targets` ahead of their first draws, by
   * `createRenderPipelineAsync`, and resolves once they are made (plan R10, R10.T14.d).
   *
   * @remarks
   * A material of {@link RenderEngine.createMaterial} makes a missing pipeline synchronously at the
   * draw that needs it, on the GPU process's main thread, which stops every view of the page for
   * as long as the driver compiles it (R07's smooth mesh 1.5 s on a cold shader cache, at a body's
   * hand-over to the terrain). Prepared, its draws find their pipelines made. A draw before one is
   * made still makes it synchronously, as without the preparation, so that nothing is left
   * undrawn, and a pipeline already made is kept. For a material of `createMaterialAsync`, whose
   * draws wait for their pipelines, it makes them as that does. A material whose shaders failed to
   * compile, already reported, is not prepared.
   *
   * @throws Error, as a rejection, where a pipeline could not be made, or the material or a mesh
   *   was released; a draw then makes the pipeline itself. A fragment output a target's format
   *   does not take is refused by name, the material, the format and the two types (plan R14,
   *   R14.T2.b's finding), and again by a draw that would make the pipeline; so is a target without
   *   depth asked of a material that writes `frag_depth`, which WebGPU cannot make (plan R12,
   *   R12.T7.a).
   */
  prepareMaterial(
    material: MaterialHandle,
    targets: ReadonlyArray<PreparedTarget>,
    meshes: ReadonlyArray<MeshHandle>,
  ): Promise<void>;
  createPostProcess(spec: WgslPostProcessSpec): PostProcessHandle;
  /** The variant is chosen by `selectKernel` against {@link RenderEngine.capabilities}. */
  createCompute(pair: KernelPair): ComputeHandle;
  createComputeAsync(pair: KernelPair): Promise<ComputeHandle>;
  /** Every GPU buffer and texture is created here, and nowhere else, with its memory category. */
  createBuffer(spec: BufferSpec): BufferHandle;
  /** 2D, 3D or a cube; sampled and/or storage. */
  createTexture(spec: TextureSpec): TextureHandle;
  /**
   * R06's packed star cube: `rgb9e5ufloat`, every mip written by `copyBufferToTexture`.
   *
   * @param name - Its name in allocation events and faults; `packed star cube` when absent, so that
   *   several views' cubes (R06.T14) report their own (R06.T13.h).
   */
  createPackedCube(
    sizePx: number,
    mips: number,
    category: MemoryCategory,
    name?: string,
  ): TextureHandle;
  writePackedCubeLevel(cube: TextureHandle, level: number, packed: Uint32Array): void;
  /**
   * The same level written from a GPU buffer a kernel filled, with no readback (R06's bake).
   *
   * @param face - One face, 0–5, which the buffer then holds alone (R06.T13.g, so that the bake's
   *   staging is one face of one level); all six, face after face, when absent.
   * @param region - Texels of that face's level, which the buffer then holds alone, its rows
   *   padded to its width (R06's tiled bake, the owner's priority of 2026-11-01); the whole level
   *   when absent.
   * @throws Error for a region without a face, or outside the level.
   */
  writePackedCubeLevelFromBuffer(
    cube: TextureHandle,
    level: number,
    packed: BufferHandle,
    face?: number,
    region?: TexelRect,
  ): void;
  /**
   * An additive `point-list` pass into a 2D `rgba32float` bake target (R06's sky splat).
   *
   * @throws {@link Float32BlendUnavailable} without `float32-blendable`; the caller falls back to a
   * compute splat (R01 Design note 21).
   */
  createPointSplat(spec: PointSplatSpec): PointSplatHandle;
  /**
   * The same splat, resolving once its pipeline is compiled, so that the harness's catalogue check
   * sees a WGSL error as a rejection (R06.T13.h).
   *
   * @throws {@link Float32BlendUnavailable} without `float32-blendable`; Error, as a rejection,
   *   naming the splat when its WGSL does not compile.
   */
  createPointSplatAsync(spec: PointSplatSpec): Promise<PointSplatHandle>;
  /**
   * Destroys a buffer this engine made, at once, raising its `destroyed` allocation event with the
   * bytes it was made with (R06.T13.h: the bake's transient scratch, Design note 21).
   *
   * @remarks
   * The handle is refused by every later call. A caller must not release a buffer a submitted
   * frame still reads; WebGPU defers the destruction until the queue's work that uses it is done.
   * `ResilientEngine` drops the release of a handle made by a lost engine, which died with it.
   * @throws Error for a handle this engine did not make or has released.
   */
  releaseBuffer(buffer: BufferHandle): void;
  /**
   * Destroys a texture this engine made through `createTexture` or `createPackedCube`, as
   * {@link RenderEngine.releaseBuffer} does a buffer (R06.T14: a view's cube).
   *
   * @throws Error for a handle this engine did not make or has released.
   */
  releaseTexture(texture: TextureHandle): void;
  /**
   * Destroys a mesh this engine made, at once: its vertex and index buffers, each raising its
   * `destroyed` allocation event with the bytes it was made with (plan R10, R10.T16.b;
   * decision-r10-t16-contracts §1).
   *
   * @remarks
   * The handle is refused by every later call: a draw of it, `createMaterialAsync`'s `meshes`, and a
   * second release. As {@link RenderEngine.releaseBuffer}'s, a caller never releases a mesh a frame
   * not yet submitted holds. `ResilientEngine` drops the release of a mesh a lost engine made.
   * @throws Error for a handle this engine did not make or has released.
   */
  releaseMesh(mesh: MeshHandle): void;
  /**
   * Forgets a material this engine made (R10.T16.b): its record, with its shader modules, layouts
   * and pipelines, which WebGPU cannot destroy and which go with their last reference, and every
   * bind group the draw path keeps, so that none of the material's is held.
   *
   * @remarks
   * The handle is refused by every later call: a draw of it and a second release. A caller never
   * releases a material a frame not yet submitted draws. `ResilientEngine` drops the release of a
   * material a lost engine made.
   * @throws Error for a handle this engine did not make or has released.
   */
  releaseMaterial(material: MaterialHandle): void;
  /**
   * Lets a kernel's handle go (plan R01, R01.T15).
   *
   * @remarks
   * Each `createCompute` or `createComputeAsync` returns a new handle over the device's one record
   * of its kernel, by name, readback class, sources, entry point, constants and layout. The last
   * handle released over a record destroys its uniform buffers, each raising its `destroyed`
   * allocation event with the bytes it was made with, and the engine forgets the record, with its
   * pipeline, which WebGPU cannot destroy and which goes with its last reference. A handle dropped
   * unreleased keeps its record until the device is lost or the engine disposed, so the records
   * held are bounded by the distinct kernels made. The handle is refused by every later call: a
   * dispatch of it and a second release. A caller never releases a kernel a dispatch not yet made
   * needs. `ResilientEngine` drops the release of a kernel a lost engine made.
   * @throws Error for a handle this engine did not make or has released.
   */
  releaseCompute(kernel: ComputeHandle): void;
  /**
   * Dispatches a kernel.
   *
   * @param workgroups - Workgroup counts, or GPU-written ones (an indirect dispatch).
   * @param pass - The timed pass it belongs to; `compute` when absent.
   */
  dispatch(
    kernel: ComputeHandle,
    bindings: ComputeBindings,
    workgroups: readonly [number, number, number] | IndirectArgs,
    pass?: string,
  ): void;
  /**
   * Runs `write` with its buffer and texture writes staged (lane perf-page-long-tasks): their
   * bytes copied, as each is made, into one buffer mapped at its creation, and copied from it on
   * the GPU in the order made, submitted with the engine's next submission (a frame's) or before
   * its next destruction or write outside a scope, so that each takes effect before anything that
   * could read it, as a queue write does; a scope inside another joins it.
   *
   * @remarks
   * A queue write passes its bytes through the GPU process's command stream, which the page's
   * thread waits on once it is full, until a GPU frame of the GPU process's ends: behind frames of
   * seconds, a patch's uploads stopped the page's thread for up to 48 s (`stagedWrites.ts`). A
   * mapped buffer's bytes go through shared memory, so a staged write never waits. It is for the
   * bulk uploads outside the frame (a baked patch, a coverage mask, an atmosphere's tables).
   */
  stagedWrites<T>(label: string, write: () => T): T;
  writeBuffer(buffer: BufferHandle, offsetBytes: number, data: ArrayBufferView): void;
  /** Each write raises an `uploaded` event. */
  writeTexture(
    texture: TextureHandle,
    origin: GPUOrigin3D,
    size: GPUExtent3D,
    data: ArrayBufferView,
  ): void;
  /**
   * CPU readback.
   *
   * @param access - `tolerance` lifts the refusal for the smoke harness's tolerance checks; the
   * boundary test fails on it anywhere else.
   * @throws {@link PresentationOnlyReadback} for a buffer last written by a `presentation-only` kernel.
   */
  readBuffer(buffer: BufferHandle, access?: "cpu" | "tolerance"): Promise<ArrayBuffer>;
  /**
   * CPU readback of a texture level or a region of it, colour or depth.
   *
   * @param access - `tolerance` lifts the refusal for the smoke harness's tolerance checks, as
   * {@link RenderEngine.readBuffer}'s does (R05.T12.b's transmittance table).
   * @throws {@link PresentationOnlyReadback} as {@link RenderEngine.readBuffer} does.
   */
  readTexture(
    texture: TextureHandle,
    level?: number,
    rect?: TexelRect,
    access?: "cpu" | "tolerance",
  ): Promise<ArrayBuffer>;
  /**
   * Resolves once every submission made so far is done on the GPU: the queue's
   * `onSubmittedWorkDone()` (plan R11, R11.T10.b), by which a still's job keeps one batch in
   * flight.
   *
   * @throws `EngineUnavailable`, as a rejection, while `ResilientEngine` has no device.
   */
  submittedWorkDone(): Promise<void>;
  /**
   * Submits an empty list of command buffers (plan R11, R11.T10.b): a still's job times five such
   * round trips, with {@link RenderEngine.submittedWorkDone}, as its baseline without timestamps.
   * Dropped while `ResilientEngine` has no device.
   */
  submitEmpty(): void;
  /** Per-pass GPU time for each frame, once its query set resolves; silent without the feature. */
  onPassTimes(listener: (times: PassTimes) => void): () => void;
  /**
   * The `PassTimes.frame` of the timer's latest resolve, 0 before any and without the feature
   * (plan R07, T19).
   *
   * @remarks
   * Each submission resolves its own timestamps, numbered from 1, as it is made; a caller that
   * reads this between its submissions knows which of the times reported later are its own (VIEW
   * groups every view's by the primary view's frame). A resolve dropped while every buffer is
   * still being read takes its number too, and is never reported: a gap. `ResilientEngine`
   * reports the current engine's, and 0 while it has none, so the count starts again from 0 at a
   * restore.
   */
  readonly passTimesFrame: number;
  /** Every creation, destruction and upload, with its byte size and category. */
  onAllocation(listener: (event: AllocationEvent) => void): () => void;
  /**
   * Every asynchronous pipeline compile the device's budget ran (`webgpu/compileBudget.ts`), as it
   * settles: an inspection profile's create-to-ready times (plan R08, fix-r08-decked-air-route).
   * `ResilientEngine` reports the current engine's, a restored device's among them.
   */
  onCompile(listener: (event: CompileEvent) => void): () => void;
  /**
   * Every fault, as it happens. The engine `loadRenderEngine` returns has already told the status
   * store of a lost device; a listener does not dispatch it again.
   */
  onFault(listener: (fault: GraphicsFault) => void): () => void;
  /**
   * Called once the device is re-created after a loss (R01 Design note 9).
   *
   * @remarks
   * Views survive a rebuild, re-created at their sizes; every other handle belonged to the lost
   * device and is made again by the caller here. Only the engine `loadRenderEngine` returns fires
   * it, calling its listeners in the order they were added, each once a restore: so an owner of
   * handles others take from it (the terrain session's materials, R10.T14.d) makes them again before
   * any of those added after it asks. Between the loss and the restore, a creation throws `EngineUnavailable`
   * (`resilientEngine.ts`), a view draws nothing, and writes and dispatches are dropped.
   */
  onRestored(listener: () => void): () => void;
  dispose(): void;
}

/**
 * How many of a device's pipeline compiles run at once (`webgpu/compileBudget.ts`): a whole number
 * from 1, or `unlimited`, each asked at once, as before the budget.
 */
export type CompileBudgetSize = number | "unlimited";

/**
 * Where a compile waits in the device's budget: `draw`, a pipeline a draw is waiting for now, ahead
 * of every other; `ahead`, one made ahead of its first draw, in the order asked.
 */
export type CompileLane = "draw" | "ahead";

/**
 * One asynchronous pipeline compile the device's budget ran, as it settled
 * ({@link RenderEngine.onCompile}; plan R08, fix-r08-decked-air-route).
 */
export interface CompileEvent {
  /** The pipeline's owner: its kernel's, material's, post pass's or splat's name. */
  readonly name: string;
  readonly lane: CompileLane;
  /** Its wait for a place in the budget, from its asking to its create call, ms. */
  readonly waitedMs: number;
  /** From its create call to its pipeline's being ready, or its failure, wall-clock ms. */
  readonly ms: number;
}

/** The WebGPU module's one export, `createWebGpuEngine`, which only `loadEngine.ts` imports. */
export type CreateWebGpuEngine = (
  outcome: AdapterOutcome & { readonly kind: "adapter" },
  status: GraphicsStatusStore,
  overrides: CapabilityOverrides | undefined,
  compileBudget?: CompileBudgetSize,
) => Promise<RenderEngine>;

/** How `loadRenderEngine` loads the engine. */
export interface LoadEngineOptions {
  /** The harness's withheld-feature runs. */
  readonly overrides?: CapabilityOverrides;
  /** The dynamic import, injectable so that a test fakes it without `vi.mock` of our module. */
  readonly importEngine?: () => Promise<{ readonly createWebGpuEngine: CreateWebGpuEngine }>;
  /** `navigator.gpu`, from which a rebuild asks for a fresh adapter; a test passes a fake. */
  readonly gpu?: GPU;
  /**
   * The device's compiles in flight, the default (`DEFAULT_COMPILE_BUDGET`) where absent; the
   * launch's `--compile-budget` (`HyperionApi.compileBudget`), for an A/B.
   */
  readonly compileBudget?: CompileBudgetSize;
}

/** Thrown by `createPointSplat` when the device lacks `float32-blendable` (Design note 21). */
export class Float32BlendUnavailable extends Error {
  constructor() {
    super("the device lacks float32-blendable, which an additive rgba32float splat needs");
    this.name = "Float32BlendUnavailable";
  }
}

/** Thrown when a draw samples the depth of the target it renders into (Design note 21). */
export class DepthSelfSample extends Error {
  readonly targetName: string;
  readonly materialName: string;

  constructor(targetName: string, materialName: string) {
    super(`material ${materialName} samples the depth of ${targetName}, which it renders into`);
    this.name = "DepthSelfSample";
    this.targetName = targetName;
    this.materialName = materialName;
  }
}

/**
 * Thrown when a draw or a post-process samples the colour of the target it renders into: WebGPU
 * forbids a texture as an attachment and a binding in one pass, and would drop the frame.
 */
export class ColourSelfSample extends Error {
  readonly targetName: string;
  /** The draw's material, or the post-process. */
  readonly ownerName: string;

  constructor(targetName: string, ownerName: string) {
    super(`${ownerName} samples the colour of ${targetName}, which it renders into`);
    this.name = "ColourSelfSample";
    this.targetName = targetName;
    this.ownerName = ownerName;
  }
}

/**
 * Thrown by {@link RenderView.readBack} when the device refused the copy of the canvas, as it refuses a
 * read made after the rendering update that destroyed the canvas's texture. Without it the read
 * would give the staging buffer's zeros, a black canvas (R07.T8.a's canvas check on the RTX 3080).
 */
export class CanvasReadBackRefused extends Error {
  readonly viewName: string;

  /** @param refusal - The device's validation error, kept as the `cause`. */
  constructor(viewName: string, refusal: GPUError) {
    super(
      `the copy of view ${viewName}'s canvas was refused (read after the rendering update?): ${refusal.message}`,
      { cause: refusal },
    );
    this.name = "CanvasReadBackRefused";
    this.viewName = viewName;
  }
}

/** Thrown by `readBuffer` and `readTexture` for a presentation-only result (Design note 16). */
export class PresentationOnlyReadback extends Error {
  readonly kernelName: string;

  constructor(kernelName: string) {
    super(`the result of presentation-only kernel ${kernelName} may not be read back`);
    this.name = "PresentationOnlyReadback";
    this.kernelName = kernelName;
  }
}
