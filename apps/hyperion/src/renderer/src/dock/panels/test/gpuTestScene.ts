/**
 * `GPU TEST`'s scene (plan W05, Design note 9): R07.T21's, a dark ground, a green marker in the
 * view's top-left quadrant and a one-pass tone, drawn by the dock's one engine for every copy.
 *
 * @remarks
 * One scene an engine, shared by every copy in every window, so that two copies show one device and
 * build no pipeline twice. It makes its handles at its first draw, in a frame, never in a render: a
 * device loss loses its meshes, material and tone pass, which the engine's restore does not make
 * again (R01: every handle but the views is the caller's), so the scene makes them again at the
 * draw after `onRestored`, and skips a draw while the engine has no device. Its one marker mesh is
 * scaled to the view's aspect by a uniform, so no draw makes a mesh. It imports nothing from
 * `smoke/`, a check page's code.
 */

import { EngineUnavailable } from "../../../view/engine/resilientEngine";
import frameWgsl from "../../../view/shaders/frame.wgsl?raw";
import type {
  DrawItem,
  FrameSubmission,
  MaterialHandle,
  MeshHandle,
  PostProcessHandle,
  RenderEngine,
  RenderView,
  WgslMaterialSpec,
} from "../../../view/engine/types";
import type { GpuFrame } from "../gpu/GpuSurface";

/** The near plane of the scene's projection, m: depth is `NEAR_M / distance`. */
const NEAR_M = 0.1;

/**
 * The scene's flat colour: the frame's uniforms, a draw's offset, tint and x scale, its tint drawn;
 * the x scale keeps a shape's proportions at any aspect under the projection's `1 / aspect`.
 */
const FLAT_WGSL = `${frameWgsl}
struct Draw {
  offsetFromCameraM : vec3f,
  tint : vec4f,
  xScale : f32,
}
@group(1) @binding(0) var<uniform> draw : Draw;

@vertex fn vertexMain(@location(0) position : vec3f) -> @builtin(position) vec4f {
  let scaled = vec3f(position.x * draw.xScale, position.y, position.z);
  let viewSpace = frame.viewRotation * vec4f(scaled + draw.offsetFromCameraM, 1.0);
  return frame.clipProjection * viewSpace;
}

@fragment fn fragmentMain() -> @location(0) vec4f {
  return draw.tint;
}
`;

/** The flat material, its tint and x scale set per draw. */
const FLAT_SPEC: WgslMaterialSpec = {
  name: "gpu test flat",
  displayName: "GPU TEST FLAT",
  vertexWgsl: FLAT_WGSL,
  fragmentWgsl: FLAT_WGSL,
  uniforms: [
    { name: "tint", type: "vec4f" },
    { name: "xScale", type: "f32" },
  ],
  samplers: [],
  cullMode: "none",
  depthWrite: true,
  colourWrites: true,
  blend: "none",
};

/** The tone pass: an exposure scale standing in for R07's tone mapping, as R07.T21's scene has. */
const TONE_WGSL = `
struct Draw { exposure : f32 }
@group(1) @binding(0) var<uniform> draw : Draw;
@group(2) @binding(0) var colour : texture_2d<f32>;
@group(2) @binding(1) var colourSampler : sampler;
@fragment fn fragmentMain(@location(0) uv : vec2f) -> @location(0) vec4f {
  let c = textureSample(colour, colourSampler, uv).rgb * draw.exposure;
  return vec4f(c / (1.0 + c), 1.0);
}`;

/** The identity view rotation. */
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);

/** The ground's tint, linear: a dark blue. */
const GROUND_TINT = [0.02, 0.02, 0.05, 1] as const;

/** The marker's tint, linear: green. */
const MARKER_TINT = [0, 1, 0, 1] as const;

/** The scene's projection at `aspect`, as R07.T21's: reversed-z, infinite far plane. */
function projectionAt(aspect: number): Float32Array {
  return new Float32Array([1 / aspect, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, 0, NEAR_M, 0]);
}

/** A draw of `mesh` in `material` at `tint`, its x scaled by `xScale`. */
function drawOf(
  mesh: MeshHandle,
  material: MaterialHandle,
  tint: readonly [number, number, number, number],
  xScale: number,
): DrawItem {
  return {
    mesh,
    material,
    offsetFromCameraM: new Float32Array(3),
    uniforms: { tint: new Float32Array(tint), xScale: new Float32Array([xScale]) },
    textures: {},
  };
}

/** `GPU TEST`'s scene on one engine. */
export interface GpuTestScene {
  /**
   * Draws a frame of the scene on `view`, its pass labelled by the view's name; nothing while the
   * engine has no device, from its loss to its restore.
   *
   * @returns Whether a frame was submitted.
   */
  draw(view: RenderView, frame: GpuFrame): boolean;
}

/** The scene's handles on its engine, made again after a restore. */
interface Handles {
  readonly flat: MaterialHandle;
  readonly ground: MeshHandle;
  readonly marker: MeshHandle;
  readonly tone: PostProcessHandle;
}

/** The scene's handles, made on `engine`. */
function handlesOn(engine: RenderEngine): Handles {
  return {
    flat: engine.createMaterial(FLAT_SPEC),
    // A triangle past the view's every edge, at 3 m.
    ground: engine.createMesh({
      name: "gpu test ground",
      positions: new Float32Array([-15, -15, -3, 45, -15, -3, -15, 45, -3]),
      indices: null,
      topology: "triangle-list",
      attributes: {},
    }),
    // In the view's top-left quadrant at 1 m at an aspect of 1, scaled to the view's by `xScale`.
    marker: engine.createMesh({
      name: "gpu test marker",
      positions: new Float32Array([-0.8, 0.2, -1, -0.2, 0.2, -1, -0.8, 0.8, -1]),
      indices: null,
      topology: "triangle-list",
      attributes: {},
    }),
    tone: engine.createPostProcess({
      name: "tone",
      displayName: "GPU TEST TONE",
      uniforms: [{ name: "exposure", type: "f32" }],
      fragmentWgsl: TONE_WGSL,
    }),
  };
}

/** Each engine's one scene. */
const SCENES = new WeakMap<RenderEngine, GpuTestScene>();

/**
 * The scene on `engine`, made at its first copy's first draw and shared by every other; called in
 * a frame, since its first draw makes the scene's handles.
 */
export function gpuTestSceneOf(engine: RenderEngine): GpuTestScene {
  const known = SCENES.get(engine);
  if (known !== undefined) {
    return known;
  }
  let handles: Handles | null = null;
  // The scene lasts as long as its engine, and so do the listeners. The handles die with a lost
  // device: made again at the restore, and none is made before it, while a creation throws.
  engine.onFault((fault) => {
    if (fault.kind === "device-lost") {
      handles = null;
    }
  });
  engine.onRestored(() => {
    handles = null;
  });
  /** The scene's handles, made where none stand; `null` while the engine has no device. */
  const handlesNow = (): Handles | null => {
    if (handles === null) {
      try {
        handles = handlesOn(engine);
      } catch (error: unknown) {
        if (error instanceof EngineUnavailable) {
          return null;
        }
        throw error;
      }
    }
    return handles;
  };
  const scene: GpuTestScene = {
    draw: (view, frame) => {
      const made = handlesNow();
      if (made === null) {
        return false;
      }
      const aspect = frame.sizePx.widthPx / frame.sizePx.heightPx;
      const submission: FrameSubmission = {
        label: view.name,
        viewRotation: IDENTITY,
        projection: projectionAt(aspect),
        draws: [
          drawOf(made.ground, made.flat, GROUND_TINT, 1),
          drawOf(made.marker, made.flat, MARKER_TINT, aspect),
        ],
        postProcesses: [{ postProcess: made.tone, uniforms: { exposure: new Float32Array([1]) } }],
      };
      view.render(submission);
      return true;
    },
  };
  SCENES.set(engine, scene);
  return scene;
}
