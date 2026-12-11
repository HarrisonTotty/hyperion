/**
 * A fake engine module for tests: an engine that makes views, consumes its
 * adapter as a real one does, and whose device loss the test raises.
 *
 * @remarks
 * Only views, faults, allocation listeners, disposal, buffer, mesh, material and kernel handles
 * and releases, and depth-layer targets that record their renders, are faked; every other member
 * throws, naming itself.
 */

import type { KernelPair } from "../view/engine/kernels";
import type { AllocationEvent, BufferSpec } from "../view/engine/memory";
import { deviceCapabilities } from "../view/engine/platform";
import type { GraphicsFault } from "../view/engine/status";
import type {
  BufferHandle,
  CompileEvent,
  ComputeHandle,
  CreateWebGpuEngine,
  DepthLayerPass,
  DepthLayersSpec,
  DepthLayerTarget,
  FrameSubmission,
  MaterialHandle,
  MeshHandle,
  MeshSpec,
  PassTimes,
  PostProcessHandle,
  RenderEngine,
  RenderView,
  TargetRender,
  TextureHandle,
  ViewSize,
  WgslMaterialSpec,
  WgslPostProcessSpec,
} from "../view/engine/types";

/** The allocation every fake engine holds, and whose `destroyed` event its disposal raises. */
export const FAKE_ENGINE_MEMORY = {
  name: "fake engine memory",
  bytes: 64,
  category: "other",
} as const;

function notFaked(member: string): Error {
  return new Error(`FakeRenderEngine does not fake ${member}`);
}

/** A view that records its sizes and frames. */
export class FakeView implements RenderView {
  readonly name: string;
  readonly canvas: HTMLCanvasElement;
  readonly sizes: ViewSize[] = [];
  readonly frames: FrameSubmission[] = [];
  disposed = false;

  constructor(canvas: HTMLCanvasElement, name: string) {
    this.canvas = canvas;
    this.name = name;
  }

  resize(size: ViewSize): void {
    this.sizes.push(size);
  }
  render(frame: FrameSubmission): void {
    this.frames.push(frame);
  }
  readBack(): Promise<Uint8Array> {
    return Promise.resolve(new Uint8Array(0));
  }
  dispose(): void {
    this.disposed = true;
  }
}

/** A depth-layer target that records its renders' passes (plan R10, R10.T9.b). */
export class FakeDepthLayers implements DepthLayerTarget {
  readonly name: string;
  readonly sizePx: number;
  readonly layers: number;
  readonly depth: TextureHandle;
  /** Each render's owner and passes, first first. */
  readonly renders: Array<{
    readonly owner: string;
    readonly passes: ReadonlyArray<DepthLayerPass>;
  }> = [];
  disposed = false;

  constructor(spec: DepthLayersSpec) {
    this.name = spec.name;
    this.sizePx = spec.sizePx;
    this.layers = spec.layers;
    this.depth = Object.freeze({ kind: "texture", name: spec.name });
  }

  render(owner: string, passes: ReadonlyArray<DepthLayerPass>): void {
    this.renders.push({ owner, passes });
  }
  dispose(): void {
    this.disposed = true;
  }
}

/** An engine made on a device the test may lose. */
export class FakeRenderEngine implements RenderEngine {
  readonly capabilities: RenderEngine["capabilities"];
  readonly depthPolicy = "reversed-z-float" as const;
  readonly views: FakeView[] = [];
  /** The depth-layer targets made, first first (R10.T9.b). */
  readonly depthLayers: FakeDepthLayers[] = [];
  /** The buffers, textures, meshes, materials and kernels released, in order. */
  readonly released: Array<
    BufferHandle | TextureHandle | MeshHandle | MaterialHandle | ComputeHandle
  > = [];
  /** The materials asked of `prepareMaterial`, in order (R10.T14.d). */
  readonly prepared: MaterialHandle[] = [];
  disposed = false;
  readonly #faultListeners = new Set<(fault: GraphicsFault) => void>();
  readonly #allocationListeners = new Set<(event: AllocationEvent) => void>();
  readonly #compileListeners = new Set<(event: CompileEvent) => void>();
  readonly #passTimeListeners = new Set<(times: PassTimes) => void>();
  readonly #restoredListeners = new Set<() => void>();
  readonly #viewless: boolean;
  /** The timer's latest resolve number: 0, as without the feature, unless a test moves it. */
  passTimesFrame = 0;
  #lost: GraphicsFault | null = null;

  /**
   * Wraps `device`.
   *
   * @param viewless - Whether `createView` throws, as on a canvas that gives no WebGPU context.
   */
  constructor(device: GPUDevice, viewless = false) {
    this.capabilities = deviceCapabilities(device);
    this.#viewless = viewless;
  }

  /** Raises `fault` to every listener, as the engine reports one (plan R11, R11.T10.b). */
  raiseFault(fault: GraphicsFault): void {
    for (const listener of this.#faultListeners) {
      listener(fault);
    }
  }

  /** Raises a device loss, as the WebGPU engine reports one. */
  loseDevice(reason: GPUDeviceLostReason = "unknown"): void {
    const fault: GraphicsFault = { kind: "device-lost", reason, message: "fake loss" };
    this.#lost = fault;
    for (const listener of this.#faultListeners) {
      listener(fault);
    }
  }

  createView(canvas: HTMLCanvasElement, name: string): RenderView {
    if (this.#viewless) {
      throw new Error(`${name}'s canvas gives no WebGPU context`);
    }
    const view = new FakeView(canvas, name);
    this.views.push(view);
    return view;
  }
  /** Replays a loss raised before the listener came, as the WebGPU engine does. */
  onFault(listener: (fault: GraphicsFault) => void): () => void {
    this.#faultListeners.add(listener);
    const lost = this.#lost;
    if (lost !== null) {
      queueMicrotask(() => {
        listener(lost);
      });
    }
    return () => {
      this.#faultListeners.delete(listener);
    };
  }
  onAllocation(listener: (event: AllocationEvent) => void): () => void {
    this.#allocationListeners.add(listener);
    return () => {
      this.#allocationListeners.delete(listener);
    };
  }
  onPassTimes(listener: (times: PassTimes) => void): () => void {
    this.#passTimeListeners.add(listener);
    return () => {
      this.#passTimeListeners.delete(listener);
    };
  }
  onCompile(listener: (event: CompileEvent) => void): () => void {
    this.#compileListeners.add(listener);
    return () => {
      this.#compileListeners.delete(listener);
    };
  }
  /** Reports a settled compile, as the WebGPU engine's budget does. */
  reportCompile(event: CompileEvent): void {
    for (const listener of this.#compileListeners) {
      listener(event);
    }
  }
  /** Reports an allocation, a release or a write, as the WebGPU engine does as it makes them. */
  reportAllocation(event: AllocationEvent): void {
    for (const listener of this.#allocationListeners) {
      listener(event);
    }
  }
  /** Reports a resolve's times, as the WebGPU engine does once their read settles. */
  reportPassTimes(times: PassTimes): void {
    for (const listener of this.#passTimeListeners) {
      listener(times);
    }
  }
  onRestored(listener: () => void): () => void {
    this.#restoredListeners.add(listener);
    return () => {
      this.#restoredListeners.delete(listener);
    };
  }
  /** Raises a restore, as the resilient engine does once it has rebuilt after a loss. */
  raiseRestored(): void {
    for (const listener of this.#restoredListeners) {
      listener();
    }
  }
  /** Releases its one fake allocation, {@link FAKE_ENGINE_MEMORY}, as the WebGPU engine does its own. */
  dispose(): void {
    this.disposed = true;
    for (const listener of this.#allocationListeners) {
      listener({ kind: "destroyed", ...FAKE_ENGINE_MEMORY });
    }
    this.#allocationListeners.clear();
  }
  createRenderTarget(): never {
    throw notFaked("createRenderTarget");
  }
  /** Each target's own `render`, in order, as the engine's one submission draws them (plan R14). */
  renderTargets(renders: ReadonlyArray<TargetRender>): void {
    for (const { target, frame } of renders) {
      target.render(frame);
    }
  }
  /**
   * A depth-layer target with nothing behind it (plan R10, R10.T9.b), its depth a handle as
   * {@link FakeRenderEngine.createMesh} gives one, which records its renders' passes and whether it
   * was disposed.
   */
  createDepthLayers(spec: DepthLayersSpec): FakeDepthLayers {
    const target = new FakeDepthLayers(spec);
    this.depthLayers.push(target);
    return target;
  }
  /** A handle with nothing behind it, for tests of what is done with handles (R10.T16.b). */
  createMesh(spec: MeshSpec): MeshHandle {
    return Object.freeze({ kind: "mesh", name: spec.name });
  }
  /** A handle with nothing behind it, as {@link FakeRenderEngine.createMesh} gives. */
  createMaterial(spec: WgslMaterialSpec): MaterialHandle {
    return Object.freeze({ kind: "material", name: spec.name });
  }
  /** {@link FakeRenderEngine.createMaterial}'s handle, at once. */
  createMaterialAsync(spec: WgslMaterialSpec): Promise<MaterialHandle> {
    return Promise.resolve(this.createMaterial(spec));
  }
  /** Nothing to make: records the material and resolves at once (R10.T14.d). */
  prepareMaterial(material: MaterialHandle): Promise<void> {
    this.prepared.push(material);
    return Promise.resolve();
  }
  /** A post-process's handle with no pipeline behind it, as {@link FakeRenderEngine.createMaterial} gives. */
  createPostProcess(spec: WgslPostProcessSpec): PostProcessHandle {
    return Object.freeze({ kind: "post-process", name: spec.name });
  }
  /** A kernel's handle with no pipeline behind it, for tests of what is done with handles (R01.T15). */
  createCompute(pair: KernelPair): ComputeHandle {
    return Object.freeze({ kind: "compute", name: pair.name, path: "reference" });
  }
  /** A handle as {@link FakeRenderEngine.createCompute} makes one, at once. */
  createComputeAsync(pair: KernelPair): Promise<ComputeHandle> {
    return Promise.resolve(this.createCompute(pair));
  }
  /** A handle with no GPU memory behind it, for tests of what is done with handles. */
  createBuffer(spec: BufferSpec): BufferHandle {
    return Object.freeze({ kind: "buffer", name: spec.name, bytes: spec.bytes });
  }
  createTexture(): never {
    throw notFaked("createTexture");
  }
  createPackedCube(): never {
    throw notFaked("createPackedCube");
  }
  writePackedCubeLevel(): never {
    throw notFaked("writePackedCubeLevel");
  }
  writePackedCubeLevelFromBuffer(): never {
    throw notFaked("writePackedCubeLevelFromBuffer");
  }
  createPointSplat(): never {
    throw notFaked("createPointSplat");
  }
  createPointSplatAsync(): Promise<never> {
    return Promise.reject(notFaked("createPointSplatAsync"));
  }
  /** Records a release, so a test sees what the resilient engine forwarded. */
  releaseBuffer(buffer: BufferHandle): void {
    this.released.push(buffer);
  }
  /** Records a release, as {@link FakeRenderEngine.releaseBuffer} does. */
  releaseTexture(texture: TextureHandle): void {
    this.released.push(texture);
  }
  /** Records a release, as {@link FakeRenderEngine.releaseBuffer} does (R10.T16.b). */
  releaseMesh(mesh: MeshHandle): void {
    this.released.push(mesh);
  }
  /** Records a release, as {@link FakeRenderEngine.releaseBuffer} does (R10.T16.b). */
  releaseMaterial(material: MaterialHandle): void {
    this.released.push(material);
  }
  /** Records a release, as {@link FakeRenderEngine.releaseBuffer} does (R01.T15). */
  releaseCompute(kernel: ComputeHandle): void {
    this.released.push(kernel);
  }
  dispatch(): never {
    throw notFaked("dispatch");
  }
  stagedWrites<T>(_label: string, write: () => T): T {
    return write();
  }
  writeBuffer(): never {
    throw notFaked("writeBuffer");
  }
  writeTexture(): never {
    throw notFaked("writeTexture");
  }
  readBuffer(): Promise<never> {
    return Promise.reject(notFaked("readBuffer"));
  }
  readTexture(): Promise<never> {
    return Promise.reject(notFaked("readTexture"));
  }
  /** Empty submits made, for a still's baseline (plan R11, R11.T10.b). */
  emptySubmits = 0;
  submittedWorkDone(): Promise<void> {
    return Promise.resolve();
  }
  submitEmpty(): void {
    this.emptySubmits += 1;
  }
}

/** How the fake module's creations go, by their index from 0. */
export interface FakeEngineScript {
  /** Creations that reject, as one on a GPU that has just crashed does. */
  readonly failing?: ReadonlySet<number>;
  /** Creations whose device is lost before the engine is handed over. */
  readonly lostAtBirth?: ReadonlySet<number>;
  /** Creations whose `createView` throws. */
  readonly viewless?: ReadonlySet<number>;
}

/** A fake engine module and the engines it has made, first first. */
export interface FakeEngineModule {
  readonly createWebGpuEngine: CreateWebGpuEngine;
  readonly engines: FakeRenderEngine[];
  /** The adapter each creation was handed. */
  readonly adapters: GPUAdapter[];
}

/** A module whose `createWebGpuEngine` requests a device from the handed adapter, as the real one does. */
export function fakeEngineModule(script: FakeEngineScript = {}): FakeEngineModule {
  const engines: FakeRenderEngine[] = [];
  const adapters: GPUAdapter[] = [];
  const createWebGpuEngine: CreateWebGpuEngine = async (outcome) => {
    const index = adapters.length;
    adapters.push(outcome.adapter);
    const device = await outcome.adapter.requestDevice();
    if (script.failing?.has(index) === true) {
      throw new Error(`creation ${index} failed`);
    }
    const engine = new FakeRenderEngine(device, script.viewless?.has(index) === true);
    engines.push(engine);
    if (script.lostAtBirth?.has(index) === true) {
      engine.loseDevice();
    }
    return engine;
  };
  return { createWebGpuEngine, engines, adapters };
}
