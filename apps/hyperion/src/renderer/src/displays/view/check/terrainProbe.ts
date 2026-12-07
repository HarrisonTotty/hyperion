/**
 * What the views check's terrain run measures of `VIEW` on `TERRAIN TEST` (plan R10, R10.T16.d;
 * decision-r10-t16-contracts §6), beside the views probe's frames, and the one act it does to the
 * GPU: the forced device loss.
 *
 * @remarks
 * The terrain run's own seam into `VIEW`, made only on a `--views-check --terrain` launch, which
 * `App` hands `VIEW` (decision-r10-t16d-part1: the paced fixture comes through the launch's own
 * path, and nothing an ordinary launch reaches):
 *
 * - **The engine** ({@link TerrainProbe.source}): the views probe's, its adapter's `requestDevice`
 *   wrapped so that the device the engine is made on is held, which {@link TerrainProbe.destroyDevice}
 *   destroys, as R01's loss tests and the smoke harness's `checkForcedLoss` do. No member of
 *   `RenderEngine` reaches the device. Its allocations named for the terrain (`terrain …`,
 *   `coverage mask …`, `class map …`) are tallied by category: the terrain's GPU bytes.
 * - **The height workers** ({@link TerrainProbe.heightWorkers}): the renderer's own, each message
 *   posted and answered counted (bakes, `field-init`, `field-chunk`, `field-release`), and each
 *   worker made and terminated.
 * - **The kept scenes** ({@link TerrainProbe.sceneOptions}): `VIEW`'s own, `TERRAIN TEST`'s scene
 *   and fixture replaced by the probe's on the launch's field ({@link TerrainProbeOptions.fixture}:
 *   `TEST MOON` weathered's on a `--weathered` launch, R10.T1.c), its blocks paced
 *   ({@link TerrainProbeOptions.paceMs}) so that
 *   blocks are still arriving when the device is destroyed, its traffic counted, and the script's
 *   time it is told read back; on a `--handover` launch the hand-over check's check-only looks
 *   follow them ({@link TerrainProbeOptions.checkScenes}; plan R10, R10.T10.g), and on no other.
 * - **The hand-over check's read-back** ({@link TerrainProbe.readSceneTarget}): a region of a scene
 *   target's colour, the check's one way to the frames it compares; no engine member is exposed.
 * - **The session** ({@link TerrainProbe.watchTerrain}): held while `VIEW` holds it, for its pass,
 *   its masks, its survey and its memory report, and followed for its terrain's fault: each time its
 *   `terrainFaults` holds a view or changes while it does, recorded with the time
 *   ({@link TerrainProbe.terrainFaults}; R10.T16.e), which fails the run; and the compile of its
 *   materials, which it starts as it is made, timed from its making with the longest time between
 *   animation frames meanwhile ({@link TerrainProbe.sessions}; R10.T14.d).
 * - **The submissions** (through the views probe's watch): each view's draws while it hands
 *   `TEST MOON` over (its pass drew for the view), and whether they held a draw of the terrain's
 *   lit material; and each photorealistic view's scene target read back every
 *   {@link TerrainProbeOptions.readBackMs}, its texels checked finite.
 */
import type { BodyIdHex } from "@hyperion/protocol";

import type {
  TerrainCheckBytes,
  TerrainCheckFault,
  TerrainCheckMemory,
  TerrainCheckPhaseName,
  TerrainCheckPhaseRecord,
  TerrainCheckSessionFault,
  TerrainCheckSessionRecord,
  TerrainCheckTeardownRecord,
  TerrainCheckViewRecord,
  ViewsCheckTerrainFixture,
} from "../../../../../preload/api";
import type { NormalMapTexels } from "../../../view/bodies/discNormals";
import type { ViewId } from "../../../view/camera/state";
import type { AllocationEvent, MemoryCategory } from "../../../view/engine/memory";
import type {
  FrameSubmission,
  RenderEngine,
  RenderTarget,
  RenderTargetSpec,
  TexelRect,
  TextureHandle,
} from "../../../view/engine/types";
import type {
  TerrainFixtureTraffic,
  TerrainTestFixture,
} from "../../../view/scenes/terrainFixture";
import {
  TERRAIN_SCENE_NAME,
  terrainMoon,
  terrainScene,
  terrainSceneFixture,
} from "../../../view/scenes/terrainScene";
import { EngineUnavailable } from "../../../view/engine/resilientEngine";
import type { TerrainFault } from "../../../view/terrain/annunciation";
import type { TerrainSessionMemory } from "../../../view/terrain/session";
import type {
  HeightWorkerReply,
  HeightWorkerRequest,
} from "../../../view/terrain/workers/messages";
import type { WorkerLike } from "../../../view/terrain/workers/pool";
import { browserHeightWorker, type TerrainFixture } from "../useTerrainSession";
import type { ViewEngineSource } from "../useViewEngine";
import { SCENE_OPTIONS, type SceneOption } from "../viewRun";
import {
  faultLine,
  type ShownView,
  type ViewsProbe,
  viewOf,
  type WindowFigures,
} from "./viewsProbe";

/** The terrain's lit material's names begin with this (`terrainLitMaterialSpec`, `terrain-lit-<path>`). */
export const TERRAIN_LIT_PREFIX = "terrain-lit-";

/**
 * The wireframe's terrain material's names begin with this (`terrainWireMaterialSpec`,
 * `terrain-wire-<path>`; plan R10, R10.T11).
 */
export const TERRAIN_WIRE_PREFIX = "terrain-wire-";

/** The allocations that are the terrain's: its passes' resources, and the session's masks and maps. */
const TERRAIN_ALLOCATION = /^(?:terrain |coverage mask |class map )/u;

/** The most spans of handed-over draws without the terrain a view's record lists. */
const MAX_GAP_SPANS = 8;

/** A photorealistic view's scene target (`sceneTarget.ts`'s `<view>:hdr`). */
const SCENE_TARGET = /^[^: ]+:hdr$/u;

/** What the probe reads of one of a body's passes. */
export interface WatchedPass {
  readonly viewIds: ReadonlySet<string>;
  readonly lastStep: {
    readonly drawSet: { readonly count: number };
    readonly selection: { readonly patches: { readonly size: number } };
  } | null;
  /** The selection budget, half the cache's slots (`TerrainPass.maxPatches`). */
  readonly maxPatches: number;
  /**
   * Whether its cache's pins passed the slots at its last step, or it refused an arrival since
   * (`TerrainPass.cachePressure`; plan R10, R10.T16.i).
   */
  readonly cachePressure: { readonly exceeded: boolean };
  seesPatch(id: string): boolean;
  /**
   * The view's triangles at its last draw (plan R14, R14.T1.b; `TerrainPass.counts`); absent on a
   * fake that draws none.
   */
  counts?(id: string): {
    readonly drawnTriangles: number;
    readonly casterTriangles: ReadonlyArray<number> | null;
  } | null;
  /** The cluster path's measurement switch (`TerrainPass.measureClusters`), which the run turns on. */
  measureClusters?(on: boolean): void;
}

/**
 * What the probe reads of a terrain session (`TerrainSession`'s members of these names): its body's
 * passes, the lit one and the wireframe's (R10.T11), its mask and survey, its memory report, its
 * worker count, and its terrain's fault and the fault's changes.
 */
export interface WatchedSession {
  pass(body: BodyIdHex): WatchedPass | null;
  wirePass(body: BodyIdHex): WatchedPass | null;
  coverageMask(body: BodyIdHex): TextureHandle | null;
  survey(body: BodyIdHex): { readonly coverage: { maskTexels(): Uint8Array } | null } | null;
  /** The normal map a body's disc shades with, or `null` (`TerrainSession.normalMap`, R10.T15.b). */
  normalMap(body: BodyIdHex): NormalMapTexels | null;
  memory(): TerrainSessionMemory;
  readonly workerCount: number;
  /** The views that show the terrain's fault, each with its text (`TerrainSession.terrainFaults`). */
  readonly terrainFaults: ReadonlyMap<ViewId, TerrainFault>;
  /** Listens for a change of `terrainFaults`; returns the unsubscribe. */
  subscribeFaults(listener: () => void): () => void;
  /**
   * Settles once its materials, compiled as it is made, have compiled or failed to, with how many
   * compiled (`TerrainSession.compiled`, R10.T14.d).
   */
  readonly compiled: Promise<number>;
  /** When that compile began, as it was made, `performance.now()` ms (`TerrainSession`'s). */
  readonly compileStartedAtMs: number;
}

/** A session the probe saw made, and its materials' compile's end, once it has ended. */
interface WatchedMaking {
  readonly madeAtMs: number;
  ended: { readonly atMs: number; readonly compiled: number } | null;
}

/** The height workers' traffic, over every worker the probe made. */
export interface WorkerTraffic {
  readonly made: number;
  /** Made and not terminated. */
  readonly live: number;
  readonly bakesPosted: number;
  readonly baked: number;
  /** Bakes answered `bake-failed` or `bake-unsurveyed`. */
  readonly refused: number;
  readonly inits: number;
  readonly chunks: number;
  readonly releases: number;
}

/** {@link WorkerTraffic} as the workers count it. */
interface MutableWorkerTraffic {
  made: number;
  live: number;
  bakesPosted: number;
  baked: number;
  refused: number;
  inits: number;
  chunks: number;
  releases: number;
}

/** Bakes posted and not answered. */
export function bakesInFlight(traffic: WorkerTraffic): number {
  return Math.max(0, traffic.bakesPosted - traffic.baked - traffic.refused);
}

/** `inner`, each message it is posted and answers counted into `traffic`; everything else forwarded. */
export function countedWorker(inner: WorkerLike, traffic: MutableWorkerTraffic): WorkerLike {
  traffic.made += 1;
  traffic.live += 1;
  let live = true;
  // A drafted bake's refinements (R10.T6.a), which are answered `bake-failed` and
  // `bake-unsurveyed` as bakes are, by request ID: none is a bake.
  const refining = new Set<number>();
  inner.addEventListener("message", (event: MessageEvent<HeightWorkerReply>) => {
    switch (event.data.kind) {
      case "baked":
        traffic.baked += 1;
        break;
      case "bake-failed":
      case "bake-unsurveyed":
        if (!refining.delete(event.data.id)) {
          traffic.refused += 1;
        }
        break;
      case "normals-refined":
        refining.delete(event.data.id);
        break;
      case "field-held":
      case "field-refused":
      case "class-map":
      case "class-map-failed":
      case "ocean-map":
      case "ocean-map-failed":
      case "decoration-body":
      case "decoration-body-failed":
      case "ground-readout":
      case "ground-readout-failed":
        break;
    }
  });
  return {
    addEventListener: inner.addEventListener.bind(inner),
    removeEventListener: inner.removeEventListener.bind(inner),
    postMessage: (message: HeightWorkerRequest, transfer: Transferable[]): void => {
      switch (message.kind) {
        case "bake":
          traffic.bakesPosted += 1;
          break;
        case "field-init":
          traffic.inits += 1;
          break;
        case "field-chunk":
          traffic.chunks += 1;
          break;
        case "field-release":
          traffic.releases += 1;
          break;
        case "refine-normals":
          refining.add(message.id);
          break;
        case "class-map":
        case "ocean-map":
        case "decoration-body":
        case "ground-readout":
          break;
      }
      inner.postMessage(message, transfer);
    },
    terminate: (): void => {
      if (live) {
        live = false;
        traffic.live -= 1;
      }
      inner.terminate();
    },
  };
}

/** Live and peak bytes by category, over the allocations `TERRAIN_ALLOCATION` names. */
class TerrainTally {
  readonly #live = new Map<MemoryCategory, number>();
  readonly #peak = new Map<MemoryCategory, number>();

  take(event: AllocationEvent): void {
    if (event.kind === "uploaded" || !TERRAIN_ALLOCATION.test(event.name)) {
      return;
    }
    const now =
      (this.#live.get(event.category) ?? 0) + (event.kind === "created" ? 1 : -1) * event.bytes;
    this.#live.set(event.category, now);
    this.#peak.set(event.category, Math.max(this.#peak.get(event.category) ?? 0, now));
  }

  /** Lowers every peak to its live bytes. */
  resetPeaks(): void {
    this.#peak.clear();
    for (const [category, bytes] of this.#live) {
      this.#peak.set(category, bytes);
    }
  }

  live(): TerrainCheckBytes[] {
    return bytesOf(this.#live);
  }

  peak(): TerrainCheckBytes[] {
    return bytesOf(this.#peak);
  }
}

function bytesOf(map: ReadonlyMap<string, number>): TerrainCheckBytes[] {
  return [...map]
    .map(([category, bytes]) => ({ category, bytes }))
    .toSorted((a, b) => (a.category < b.category ? -1 : 1));
}

/**
 * How many texels of a scene target's read-back are not finite in some channel, for its
 * `rgba16float` or `rgba32float`; `null` for another format, which holds no float.
 */
export function nonFiniteTexels(bytes: ArrayBuffer, format: string): number | null {
  let count = 0;
  if (format === "rgba16float") {
    const halves = new Uint16Array(bytes);
    for (let at = 0; at + 3 < halves.length; at += 4) {
      // A half is not finite where its exponent's five bits are all set (an infinity or a NaN).
      if (
        ((halves[at] ?? 0) & 0x7c00) === 0x7c00 ||
        ((halves[at + 1] ?? 0) & 0x7c00) === 0x7c00 ||
        ((halves[at + 2] ?? 0) & 0x7c00) === 0x7c00 ||
        ((halves[at + 3] ?? 0) & 0x7c00) === 0x7c00
      ) {
        count += 1;
      }
    }
    return count;
  }
  if (format === "rgba32float") {
    const floats = new Float32Array(bytes);
    for (let at = 0; at + 3 < floats.length; at += 4) {
      if (
        !Number.isFinite(floats[at] ?? 0) ||
        !Number.isFinite(floats[at + 1] ?? 0) ||
        !Number.isFinite(floats[at + 2] ?? 0) ||
        !Number.isFinite(floats[at + 3] ?? 0)
      ) {
        count += 1;
      }
    }
    return count;
  }
  return null;
}

/** A view's part of an animation frame, as its submissions showed it. */
interface TerrainFrameView {
  /** `TEST MOON`'s pass drew for the view, with a drawn patch in its view, this frame. */
  handedOver: boolean;
  /** The pass drew for the view with no drawn patch in its view (past the survey). */
  offSurvey: boolean;
  /** One of its submissions held a draw of the terrain's lit material. */
  terrain: boolean;
}

/** An animation frame as the probe saw it. */
interface TerrainFrame {
  /** The script's time the stage last told the fixture, s. */
  readonly scriptS: number | null;
  /** The sessions made by its time: the ordinal of the session it drew on. */
  readonly session: number;
  readonly views: Map<string, TerrainFrameView>;
  /** The patches the pass drew, at the primary's scene target's submission, if it had a pass. */
  patches: number | null;
  /** The patches its selection held then (`Selection.patches`). */
  selected: number | null;
  /** Whether the pass's cache's pins then passed its slots or refused an arrival (R10.T16.i). */
  pressure: boolean | null;
  /** Its triangles then, the lit draws' and the casters' (`null` where not known; plan R14). */
  triangles: number | null;
  casterTriangles: number | null;
}

/** A read-back of a view's scene target. */
interface ReadBack {
  readonly view: string;
  /** When it was asked, the page's clock, ms. */
  readonly atMs: number;
  readonly nonFinite: number;
}

/** A mask read back: its texture and the texel indices it holds surveyed. */
export interface MaskReading {
  readonly texture: TextureHandle;
  readonly cells: ReadonlySet<number>;
}

/** The counters at one moment, from which a phase's are differences. */
export interface TerrainMark {
  /** The page's clock, ms. */
  readonly atMs: number;
  readonly scriptS: number | null;
  readonly workers: WorkerTraffic;
  readonly fixture: TerrainFixtureTraffic;
}

/** A span the run's verdicts leave out: from the device's destruction to the restore's first draw. */
export interface QuietSpan {
  readonly fromMs: number;
  readonly toMs: number;
}

/** What makes a {@link TerrainProbe}. */
export interface TerrainProbeOptions {
  /** The fixture's wait before each block and before the answer, ms. */
  readonly paceMs: number;
  /** How often a photorealistic view's scene target is read back, ms. */
  readonly readBackMs: number;
  /** Starts a height worker: the renderer's own module worker, outside a test. */
  readonly createWorker?: () => WorkerLike;
  /** The page's clock, `performance.now()`, on which the views probe stamps frames. */
  readonly nowMs?: () => number;
  /**
   * Check-only kept scenes `VIEW` offers after its own on this launch alone: the hand-over check's
   * looks on a `--handover` launch (plan R10, R10.T10.g), none otherwise.
   */
  readonly checkScenes?: ReadonlyArray<SceneOption>;
  /**
   * The field `TERRAIN TEST`'s scene and fixture are made on: the launch's
   * (`ViewsCheckLaunch.fixture`; `TEST MOON` weathered's on a `--weathered` launch, plan R10,
   * R10.T1.c's client half), `TERRAIN TEST`'s own by default.
   */
  readonly fixture?: ViewsCheckTerrainFixture;
}

/** The terrain run's probe: see the module's remarks. */
export class TerrainProbe {
  /** `VIEW`'s engine source: the views probe's, its device held. */
  readonly source: ViewEngineSource;
  /** Starts one of the session's height workers, counted; stable in identity. */
  readonly heightWorkers: () => WorkerLike;
  /** `VIEW`'s kept scenes, `TERRAIN TEST`'s scene and fixture the probe's, on its field. */
  readonly sceneOptions: ReadonlyArray<SceneOption>;
  /** `TERRAIN TEST`'s fixture as the probe serves it: paced, counted, its script's time read. */
  readonly fixture: TerrainFixture;
  readonly #views: ViewsProbe;
  readonly #inner: TerrainTestFixture;
  readonly #moon: BodyIdHex;
  readonly #nowMs: () => number;
  readonly #readBackMs: number;
  readonly #workers: MutableWorkerTraffic = {
    made: 0,
    live: 0,
    bakesPosted: 0,
    baked: 0,
    refused: 0,
    inits: 0,
    chunks: 0,
    releases: 0,
  };
  readonly #devices: GPUDevice[] = [];
  readonly #tally = new TerrainTally();
  readonly #frames = new Map<number, TerrainFrame>();
  readonly #targets = new Map<
    string,
    { readonly spec: RenderTargetSpec; readonly target: RenderTarget }
  >();
  readonly #readBacks: ReadBack[] = [];
  /** Each time a session's `terrainFaults` held a view or changed while it did (R10.T16.e). */
  readonly #terrainFaults: TerrainCheckSessionFault[] = [];
  /** Each session made, in order, and its materials' compile (R10.T14.d). */
  readonly #makings: WatchedMaking[] = [];
  readonly #readBackAt = new Map<string, number>();
  readonly #reading = new Set<string>();
  #engine: RenderEngine | null = null;
  #session: WatchedSession | null = null;
  #lastSession: WatchedSession | null = null;
  #sessionsMade = 0;
  #sessionsEnded = 0;
  #scriptS: number | null = null;
  #unwatch: (() => void) | null = null;
  /** When the harness destroyed the device ({@link TerrainProbe.destroyDevice}), ms; `null` before. */
  #destroyedAtMs: number | null = null;

  constructor(views: ViewsProbe, options: TerrainProbeOptions) {
    this.#views = views;
    this.#nowMs = options.nowMs ?? (() => performance.now());
    this.#readBackMs = options.readBackMs;
    const field = options.fixture ?? "terrain-test";
    this.#moon = terrainMoon(field);
    this.#inner = terrainSceneFixture(options.paceMs, field);
    const inner = this.#inner;
    this.fixture = {
      universe: inner.universe,
      open: () => inner.open(),
      notePlayed: (scriptS) => {
        this.#scriptS = scriptS;
        inner.notePlayed(scriptS);
      },
    };
    this.sceneOptions = [
      ...SCENE_OPTIONS.map((option) =>
        option.name === TERRAIN_SCENE_NAME
          ? Object.assign({}, option, { make: () => terrainScene(field), terrain: this.fixture })
          : option,
      ),
      ...(options.checkScenes ?? []),
    ];
    const create = options.createWorker ?? browserHeightWorker;
    this.heightWorkers = () => countedWorker(create(), this.#workers);
    const devices = this.#devices;
    this.source = {
      requestAdapter: async () => {
        const outcome = await views.source.requestAdapter();
        if (outcome.kind === "adapter") {
          const adapter = outcome.adapter;
          const requestDevice = adapter.requestDevice.bind(adapter);
          // The check's own hook on the device the engine is made on (decision-r10-t16-contracts
          // §6): nothing else holds it, and no engine member reaches it.
          adapter.requestDevice = async (descriptor?: GPUDeviceDescriptor): Promise<GPUDevice> => {
            const device = await requestDevice(descriptor);
            devices.push(device);
            return device;
          };
        }
        return outcome;
      },
      load: async (outcome, status) => {
        const engine = await views.source.load(outcome, status);
        this.#engine = engine;
        engine.onAllocation((event) => {
          this.#tally.take(event);
        });
        return engine;
      },
    };
  }

  /** Starts watching the views probe's submissions; returns the stop. */
  start(): () => void {
    this.#unwatch?.();
    const unwatch = this.#views.watch({
      submitted: (owner, frame, frameMs) => {
        this.#submitted(owner, frame, frameMs);
      },
      madeTarget: (spec, target) => {
        this.#targets.set(spec.name, { spec, target });
      },
    });
    this.#unwatch = unwatch;
    return () => {
      unwatch();
      if (this.#unwatch === unwatch) {
        this.#unwatch = null;
      }
    };
  }

  /**
   * Holds `session` while `VIEW` holds it (`ViewDisplay`'s terrain watch), and follows its terrain's
   * fault; returns the release, called when `VIEW` lets it go.
   */
  readonly watchTerrain = (session: WatchedSession): (() => void) => {
    this.#session = session;
    this.#lastSession = session;
    this.#sessionsMade += 1;
    // Timed from the session's own making: the watch comes a commit after it.
    const making: WatchedMaking = { madeAtMs: session.compileStartedAtMs, ended: null };
    this.#makings.push(making);
    void session.compiled
      .then((compiled) => {
        making.ended = { atMs: this.#nowMs(), compiled };
        return undefined;
      })
      .catch((error: unknown) => {
        console.error("views check: the terrain session's compile could not be followed:", error);
      });
    const unsubscribe = session.subscribeFaults(() => {
      this.#takeFaults(session);
    });
    this.#takeFaults(session);
    return () => {
      unsubscribe();
      if (this.#session === session) {
        this.#session = null;
      }
      this.#sessionsEnded += 1;
    };
  };

  /**
   * Each time a session's `terrainFaults` held a view or changed while it did, timed (R10.T16.e;
   * decision-r10-t16-leans §8): the run fails on any.
   */
  terrainFaults(): TerrainCheckSessionFault[] {
    return this.#terrainFaults.map((fault) => ({ ...fault, views: [...fault.views] }));
  }

  /** The session `VIEW` holds, or `null`. */
  get session(): WatchedSession | null {
    return this.#session;
  }

  /**
   * Whether the session `VIEW` holds has ended its materials' compile, which it starts as it is made
   * (R10.T14.d): the run starts a phase on a session only after it.
   */
  get compiled(): boolean {
    // Sessions are made one at a time: the last making is the held session's.
    const making = this.#makings.at(-1);
    return this.#session !== null && making !== undefined && making.ended !== null;
  }

  /**
   * Each session made so far and its materials' compile, with the longest time between animation
   * frames from its making to the first frame after the compile ended (R10.T14.d).
   */
  sessions(): TerrainCheckSessionRecord[] {
    return this.#makings.map(({ madeAtMs, ended }) => ({
      madeAtMs,
      compile:
        ended === null
          ? { kind: "pending" }
          : {
              kind: "ended",
              compileMs: ended.atMs - madeAtMs,
              compiled: ended.compiled,
              longestFrameGapMs: longestGapThrough(
                this.#views.frameTimes(madeAtMs, Infinity),
                madeAtMs,
                ended.atMs,
              ),
            },
    }));
  }

  /** `TEST MOON`, the body the run watches. */
  get moon(): BodyIdHex {
    return this.#moon;
  }

  /** The script's time the stage last told the fixture, s, or `null` before any. */
  get scriptS(): number | null {
    return this.#scriptS;
  }

  /**
   * The script's time as the animation frame at `atMs` drew, s; `null` for a frame of no
   * submission, or before any script time was told (R10.T14.d).
   */
  scriptSAt(atMs: number): number | null {
    return this.#frames.get(atMs)?.scriptS ?? null;
  }

  /** The height workers' traffic so far. */
  workers(): WorkerTraffic {
    return { ...this.#workers };
  }

  /** The counters now. */
  mark(): TerrainMark {
    return {
      atMs: this.#nowMs(),
      scriptS: this.#scriptS,
      workers: this.workers(),
      fixture: this.#inner.traffic(),
    };
  }

  /** Lowers the tally's peaks to its live bytes, as a phase starts. */
  resetPeaks(): void {
    this.#tally.resetPeaks();
  }

  /**
   * Destroys the device the engine was last made on, the harness's one act on the GPU; `false`
   * where none is held.
   */
  destroyDevice(): boolean {
    const device = this.#devices.at(-1);
    if (device === undefined) {
      return false;
    }
    this.#destroyedAtMs = this.#nowMs();
    device.destroy();
    return true;
  }

  /** The first time from `sinceMs` at which `view` drew the terrain, ms; `null` for none yet. */
  firstTerrainSince(view: string, sinceMs: number): number | null {
    let first: number | null = null;
    for (const [atMs, frame] of this.#frames) {
      if (atMs >= sinceMs && frame.views.get(view)?.terrain === true) {
        first = first === null ? atMs : Math.min(first, atMs);
      }
    }
    return first;
  }

  /** `TEST MOON`'s coverage mask, read back; `null` where there is none or it cannot be read. */
  async readMask(): Promise<MaskReading | null> {
    const engine = this.#engine;
    const texture = this.#session?.coverageMask(this.#moon) ?? null;
    if (engine === null || texture === null) {
      return null;
    }
    try {
      const bytes = new Uint8Array(await engine.readTexture(texture));
      return { texture, cells: surveyedCells(bytes) };
    } catch (error: unknown) {
      console.warn("views check: the coverage mask could not be read back:", error);
      return null;
    }
  }

  /**
   * The cells a body's store's coverage holds surveyed, `TEST MOON`'s unless `body` is given (the
   * hand-over check's world's, R10.T10.g), as mask texel indices; empty with none.
   */
  coverageCells(body: BodyIdHex = this.#moon): ReadonlySet<number> {
    const coverage = this.#session?.survey(body)?.coverage ?? null;
    return coverage === null ? new Set() : surveyedCells(coverage.maskTexels());
  }

  /**
   * The normal map a body's disc shades with in the session `VIEW` holds, the hand-over check's
   * world's (plan R10, R10.T15.b: its μ floor), as the class map's surface carries it; `null` with
   * no session or none.
   */
  normalMap(body: BodyIdHex): NormalMapTexels | null {
    return this.#session?.normalMap(body) ?? null;
  }

  /**
   * Reads back a region of a scene target's colour (`<view>:hdr`, `rgba16float`), rows tightly
   * packed: the hand-over check's narrow seam onto the frames it compares (plan R10, R10.T10.g),
   * asked in the submission of the frame it reads, so that the copy follows that frame's draws.
   *
   * @throws Error where the probe holds no engine or no such target, or its format holds no halves;
   *   and whatever the engine's read-back throws (a device lost, a region outside the target).
   */
  readSceneTarget(owner: string, rect: TexelRect): Promise<ArrayBuffer> {
    const engine = this.#engine;
    const made = this.#targets.get(owner);
    if (engine === null || made === undefined || !SCENE_TARGET.test(owner)) {
      return Promise.reject(new Error(`views check: no scene target ${owner} to read back`));
    }
    if (made.spec.format !== "rgba16float") {
      return Promise.reject(
        new Error(`views check: ${owner} is ${made.spec.format}, not rgba16float`),
      );
    }
    return engine.readTexture(made.target.colour, 0, rect);
  }

  /** The session's memory report and the terrain's GPU bytes, or `null` with no session. */
  memory(): TerrainCheckMemory | null {
    const session = this.#session;
    if (session === null) {
      return null;
    }
    const memory = session.memory();
    return {
      workerFieldBytes: memory.workerFieldBytes,
      keptFieldBytes: memory.keptFieldBytes,
      sessionGpuBytes: bytesOf(memory.gpuBytes),
      liveBytes: this.#tally.live(),
      peakBytes: this.#tally.peak(),
    };
  }

  /** The engine's faults so far, timed, as the record holds them. */
  faults(): TerrainCheckFault[] {
    return this.#views.timedFaults().map(({ atMs, fault }) => ({
      atMs,
      kind: fault.kind,
      reason: fault.kind === "device-lost" ? fault.reason : null,
      line: faultLine(fault),
    }));
  }

  /** The teardown as it stands: the last session's report and the workers and bytes left. */
  teardown(): TerrainCheckTeardownRecord {
    const gpu = this.#lastSession?.memory().gpuBytes ?? new Map<string, number>();
    return {
      disposed:
        this.#session === null &&
        this.#sessionsMade > 0 &&
        this.#sessionsEnded === this.#sessionsMade,
      workersMade: this.#workers.made,
      workersLive: this.#workers.live,
      sessionGpuBytes: [...gpu.values()].reduce((sum, bytes) => sum + bytes, 0),
      liveBytes: this.#tally.live(),
    };
  }

  /**
   * The phase `name` from `start` to `end`, whose views were `shown`, leaving out `quiet` (the
   * loss's restore) where it judges a view's draws.
   *
   * @param passTimes - Whether the record carries each pass label's GPU time in each frame timed
   *   in full (`ViewsCheckLaunch.passTimes`; R14's Mac measurements), else `null`.
   */
  phase(
    name: TerrainCheckPhaseName,
    start: TerrainMark,
    end: TerrainMark,
    shown: ReadonlyArray<ShownView>,
    quiet: QuietSpan | null,
    passTimes: boolean,
  ): TerrainCheckPhaseRecord {
    const window: WindowFigures = this.#views.window(start.atMs, end.atMs, shown);
    const inQuiet = (atMs: number): boolean =>
      quiet !== null && atMs >= quiet.fromMs && atMs <= quiet.toMs;
    const frames = this.#views.frameTimes(start.atMs, end.atMs);
    const frameIndex = new Map(frames.map((atMs, i) => [atMs, i]));
    const views = window.views.map((figures): TerrainCheckViewRecord => {
      const draws = this.#views.drawTimes(figures.name, start.atMs, end.atMs);
      const missedFrames = missedAtCadence(draws, frameIndex, quiet);
      const moments = [start.atMs, ...draws, end.atMs];
      let longestGapMs = 0;
      let longestGapEndScriptS: number | null = null;
      for (let i = 1; i < moments.length; i += 1) {
        const from = moments[i - 1] ?? 0;
        const to = moments[i] ?? 0;
        const crossesQuiet = quiet !== null && from <= quiet.toMs && to >= quiet.fromMs;
        if (!crossesQuiet && to - from > longestGapMs) {
          longestGapMs = to - from;
          longestGapEndScriptS =
            i === moments.length - 1 ? end.scriptS : (this.#frames.get(to)?.scriptS ?? null);
        }
      }
      let handedOverDraws = 0;
      let offSurveyDraws = 0;
      let terrainDraws = 0;
      let terrainGaps = 0;
      const gapSpans: Array<[number, number]> = [];
      let current: [number, number] | null = null;
      let firstHandoverMs: number | null = null;
      let firstHandoverScriptS: number | null = null;
      let firstTerrainMs: number | null = null;
      // The first of the handed-over draws running unbroken to the one being read, and that run's
      // first at the first terrain draw: the hand-over the terrain was first drawn in (R10.T14.d).
      let runStartMs: number | null = null;
      let terrainHandoverMs: number | null = null;
      // A view that drew the terrain on this session before the phase: its gaps count from the
      // phase's first frame, not from the phase's first terrain draw (the owner's Mac A/B).
      const firstDraw = draws[0] === undefined ? undefined : this.#frames.get(draws[0]);
      const continuing =
        firstDraw !== undefined &&
        this.#drewTerrainBefore(figures.name, firstDraw.session, start.atMs);
      for (const atMs of draws) {
        const frame = this.#frames.get(atMs);
        const seen = frame?.views.get(figures.name);
        if (seen === undefined) {
          continue;
        }
        runStartMs = seen.handedOver ? (runStartMs ?? atMs) : null;
        if (seen.terrain && firstTerrainMs === null) {
          firstTerrainMs = atMs;
          terrainHandoverMs = runStartMs ?? atMs;
        }
        if (seen.offSurvey && !seen.handedOver) {
          offSurveyDraws += 1;
        }
        if (!seen.handedOver) {
          continue;
        }
        handedOverDraws += 1;
        if (firstHandoverMs === null) {
          firstHandoverMs = atMs;
          firstHandoverScriptS = frame?.scriptS ?? null;
        }
        if (seen.terrain) {
          terrainDraws += 1;
          current = null;
        } else if ((firstTerrainMs !== null || continuing) && !inQuiet(atMs)) {
          terrainGaps += 1;
          const scriptS = frame?.scriptS ?? 0;
          if (current === null) {
            current = [scriptS, scriptS];
            if (gapSpans.length < MAX_GAP_SPANS) {
              gapSpans.push(current);
            }
          } else {
            current[1] = scriptS;
          }
        }
      }
      const readBacks = this.#readBacks.filter(
        (each) => each.view === figures.name && each.atMs >= start.atMs && each.atMs < end.atMs,
      );
      return {
        name: figures.name,
        style: figures.style,
        canvas: figures.canvas,
        draws: figures.draws,
        gpuMs: figures.gpuMs,
        submitMs: figures.submitMs,
        missedFrames,
        longestGapMs,
        longestGapEndScriptS,
        handedOverDraws,
        offSurveyDraws,
        terrainDraws,
        terrainGaps,
        terrainGapSpansS: gapSpans,
        firstHandoverMs,
        firstHandoverScriptS,
        firstTerrainMs,
        terrainHandoverMs,
        readBacks: readBacks.length,
        nonFiniteTexels: readBacks.reduce((sum, each) => sum + each.nonFinite, 0),
      };
    });
    const inWindow = [...this.#frames]
      .filter(([atMs]) => atMs >= start.atMs && atMs < end.atMs)
      .toSorted(([a], [b]) => a - b)
      .map(([, frame]) => frame);
    const patchesDrawn = inWindow.flatMap((frame) =>
      frame.patches === null ? [] : [frame.patches],
    );
    const patchesSelected = inWindow.flatMap((frame) =>
      frame.selected === null ? [] : [frame.selected],
    );
    const trianglesDrawn = inWindow.flatMap((frame) =>
      frame.triangles === null ? [] : [frame.triangles],
    );
    const casterTriangles = inWindow.flatMap((frame) =>
      frame.casterTriangles === null ? [] : [frame.casterTriangles],
    );
    const pressed = inWindow.filter((frame) => frame.pressure === true);
    return {
      name,
      startMs: start.atMs,
      endMs: end.atMs,
      scriptStartS: start.scriptS ?? 0,
      scriptEndS: end.scriptS ?? 0,
      views,
      frameIntervalsMs: window.frameIntervalsMs,
      mainThreadMs: window.mainThreadMs,
      frameGpuMs: window.frameGpuMs,
      patchesDrawn,
      patchesSelected,
      cachePressure: { draws: pressed.length, firstScriptS: pressed[0]?.scriptS ?? null },
      trianglesDrawn,
      casterTriangles,
      bakes: {
        posted: end.workers.bakesPosted - start.workers.bakesPosted,
        baked: end.workers.baked - start.workers.baked,
        refused: end.workers.refused - start.workers.refused,
      },
      fieldPosts: {
        inits: end.workers.inits - start.workers.inits,
        chunks: end.workers.chunks - start.workers.chunks,
        releases: end.workers.releases - start.workers.releases,
      },
      fieldAsks: end.fixture.fieldAsks - start.fixture.fieldAsks,
      blocksSent: end.fixture.blocksSent - start.fixture.blocksSent,
      memory: this.memory(),
      passes: passTimes ? this.#views.passTimes(start.atMs, end.atMs) : null,
    };
  }

  #submitted(owner: string, frame: FrameSubmission, frameMs: number | null): void {
    const view = viewOf(owner);
    if (frameMs !== null) {
      const seen = this.#frameAt(frameMs);
      const part = seen.views.get(view) ?? { handedOver: false, offSurvey: false, terrain: false };
      // The lit terrain's material, or the wireframe's (R10.T11).
      if (
        frame.draws.some(
          (draw) =>
            draw.material.name.startsWith(TERRAIN_LIT_PREFIX) ||
            draw.material.name.startsWith(TERRAIN_WIRE_PREFIX),
        )
      ) {
        part.terrain = true;
      }
      const pass = this.#session?.pass(this.#moon) ?? null;
      // A view hands the body over to its lit pass or, in the wireframe, to its wireframe pass.
      for (const each of [pass, this.#session?.wirePass(this.#moon) ?? null]) {
        if (each?.viewIds.has(view) === true) {
          if (each.seesPatch(view)) {
            part.handedOver = true;
          } else {
            part.offSurvey = true;
          }
        }
      }
      seen.views.set(view, part);
      if (pass !== null && owner === `${view}:hdr` && view === "view") {
        seen.patches = pass.lastStep?.drawSet.count ?? 0;
        seen.selected = pass.lastStep?.selection.patches.size ?? 0;
        seen.pressure = pass.cachePressure.exceeded;
        // The run measures: the cluster path's counters are read back from here on (plan R14).
        pass.measureClusters?.(true);
        const counts = pass.counts?.(view) ?? null;
        seen.triangles = counts?.drawnTriangles ?? null;
        seen.casterTriangles =
          counts?.casterTriangles === null || counts?.casterTriangles === undefined
            ? null
            : counts.casterTriangles.reduce((sum, n) => sum + n, 0);
      }
    }
    if (SCENE_TARGET.test(owner)) {
      this.#readBackIfDue(owner, view);
    }
  }

  /** Records `session`'s terrain's fault as it stands, where it holds a view. */
  #takeFaults(session: WatchedSession): void {
    const faults = session.terrainFaults;
    if (faults.size === 0) {
      return;
    }
    this.#terrainFaults.push({
      atMs: this.#nowMs(),
      // The session's one cause, which every view shows alike.
      text: [...new Set(faults.values())].join("; "),
      views: [...faults.keys()],
    });
  }

  /** Whether `view` drew the terrain on session `session` in a frame before `beforeMs`. */
  #drewTerrainBefore(view: string, session: number, beforeMs: number): boolean {
    for (const [atMs, frame] of this.#frames) {
      if (atMs < beforeMs && frame.session === session && frame.views.get(view)?.terrain === true) {
        return true;
      }
    }
    return false;
  }

  #frameAt(frameMs: number): TerrainFrame {
    const known = this.#frames.get(frameMs);
    if (known !== undefined) {
      return known;
    }
    const frame: TerrainFrame = {
      scriptS: this.#scriptS,
      session: this.#sessionsMade,
      views: new Map(),
      patches: null,
      selected: null,
      pressure: null,
      triangles: null,
      casterTriangles: null,
    };
    this.#frames.set(frameMs, frame);
    return frame;
  }

  /** Reads `owner`'s colour back, its texels checked finite, at most once every interval. */
  #readBackIfDue(owner: string, view: string): void {
    const engine = this.#engine;
    const made = this.#targets.get(owner);
    const atMs = this.#nowMs();
    if (
      engine === null ||
      made === undefined ||
      this.#reading.has(owner) ||
      atMs < (this.#readBackAt.get(owner) ?? Number.NEGATIVE_INFINITY) + this.#readBackMs
    ) {
      return;
    }
    this.#readBackAt.set(owner, atMs);
    this.#reading.add(owner);
    void this.#readBack(engine, made.target, made.spec.format, view, atMs)
      .catch((error: unknown) => {
        console.warn(`views check: the read-back of ${owner} failed:`, error);
      })
      .finally(() => {
        this.#reading.delete(owner);
      });
  }

  /**
   * Reads `target`'s colour back and keeps how many of its texels are not finite. A read-back across
   * the device's loss is refused, the frame it would have read gone with it, and is left uncounted:
   * one the engine refuses for the loss (`EngineUnavailable`), or one in flight when the harness
   * destroyed the device. Any other refusal is the check's failure, and is reported.
   */
  async #readBack(
    engine: RenderEngine,
    target: RenderTarget,
    format: string,
    view: string,
    atMs: number,
  ): Promise<void> {
    let bytes: ArrayBuffer;
    try {
      bytes = await engine.readTexture(target.colour);
    } catch (error: unknown) {
      const destroyed = this.#destroyedAtMs;
      if (error instanceof EngineUnavailable || (destroyed !== null && atMs <= destroyed)) {
        return;
      }
      console.warn(`views check: the read-back of ${view}'s scene target was refused:`, error);
      return;
    }
    const nonFinite = nonFiniteTexels(bytes, format);
    if (nonFinite !== null) {
      this.#readBacks.push({ view, atMs, nonFinite });
    }
  }
}

/**
 * The longest time between two moments of `fromMs`, `frames` (in order, ms) from it and before
 * `toMs`, and `toMs`, leaving out a gap that crosses any of `quiet` (the forced loss's restore, and
 * the run's own computations), with the moment it ended, ms (R10.T14.d's judged span); a gap of 0
 * ending at `fromMs` where every gap crosses one.
 */
export function longestGapOutside(
  frames: ReadonlyArray<number>,
  fromMs: number,
  toMs: number,
  quiet: ReadonlyArray<QuietSpan>,
): { readonly gapMs: number; readonly endMs: number } {
  const moments = [fromMs, ...frames.filter((atMs) => atMs >= fromMs && atMs < toMs), toMs];
  let longest = { gapMs: 0, endMs: fromMs };
  for (let i = 1; i < moments.length; i += 1) {
    const from = moments[i - 1] ?? fromMs;
    const to = moments[i] ?? toMs;
    const crossesQuiet = quiet.some((span) => from <= span.toMs && to >= span.fromMs);
    if (!crossesQuiet && to - from > longest.gapMs) {
      longest = { gapMs: to - from, endMs: to };
    }
  }
  return longest;
}

/**
 * The longest time between two of `frames` (in order, ms) from `fromMs`, which counts as a frame, to
 * the first frame after `throughMs`, ms; `null` where no frame follows `throughMs`.
 */
export function longestGapThrough(
  frames: ReadonlyArray<number>,
  fromMs: number,
  throughMs: number,
): number | null {
  let last = fromMs;
  let longest = 0;
  for (const atMs of frames) {
    if (atMs < fromMs) {
      continue;
    }
    longest = Math.max(longest, atMs - last);
    last = atMs;
    if (atMs > throughMs) {
      return longest;
    }
  }
  return null;
}

/**
 * The draws a view missed at its own cadence: for each two draws in a row (their frames' indices
 * in `frameIndex`) more frames apart than its most common gap, the cadence's draws that fit between
 * them (a gap of 3 at 60 Hz misses 2, one of 6 at 30 Hz misses 2); gaps that cross `quiet` are left
 * out.
 */
export function missedAtCadence(
  draws: ReadonlyArray<number>,
  frameIndex: ReadonlyMap<number, number>,
  quiet: QuietSpan | null,
): number {
  const gaps: Array<{ readonly frames: number; readonly fromMs: number; readonly toMs: number }> =
    [];
  for (let i = 1; i < draws.length; i += 1) {
    const fromMs = draws[i - 1] ?? 0;
    const toMs = draws[i] ?? 0;
    const from = frameIndex.get(fromMs);
    const to = frameIndex.get(toMs);
    if (from !== undefined && to !== undefined) {
      gaps.push({ frames: to - from, fromMs, toMs });
    }
  }
  const counts = new Map<number, number>();
  for (const gap of gaps) {
    counts.set(gap.frames, (counts.get(gap.frames) ?? 0) + 1);
  }
  let cadence = 1;
  let most = 0;
  for (const [frames, count] of counts) {
    if (count > most || (count === most && frames < cadence)) {
      cadence = frames;
      most = count;
    }
  }
  return gaps
    .filter((gap) => quiet === null || gap.fromMs > quiet.toMs || gap.toMs < quiet.fromMs)
    .reduce((sum, gap) => sum + Math.max(0, Math.round(gap.frames / cadence) - 1), 0);
}

/** The texel indices whose byte is not zero. */
function surveyedCells(bytes: Uint8Array): Set<number> {
  const cells = new Set<number>();
  for (let at = 0; at < bytes.length; at += 1) {
    if ((bytes[at] ?? 0) !== 0) {
      cells.add(at);
    }
  }
  return cells;
}
