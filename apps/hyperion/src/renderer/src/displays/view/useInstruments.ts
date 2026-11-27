/**
 * `VIEW`'s instrument views (plan R07, T19; Design note 15): two fixed slots over the primary
 * view's right edge, each opened and closed by the operator, each with its own camera, style,
 * selection and canvas, drawn by the primary's loop in the frames its budget allows.
 *
 * @remarks
 * Each instrument follows the scene its primary drew in the same frame (`followRun`), at its own
 * rate: its budget's 30 Hz, in frames the primary draws (`FramePacer.draws`), so that its passes are
 * counted in the primary's frame, and it draws through the primary's own frame path
 * (`ViewFrameDrawer`) but for the histogram, which it does not take. It draws at the primary's
 * exposure, which its label block says (`SOURCE PRIMARY`, Design note 11), and culls the sky for
 * its own camera. Its camera is reported to the server's scene while it is open, as the primary's
 * is, and what it drew to the stage's terrain session each frame it draws, its lit bodies taking
 * the session's class maps and reliefs (plan R10, R10.T16.a), and its photorealistic frame the
 * terrain of the bodies it hands over, drawn from its own camera at its own τ and weight through
 * the same session, with the surveys' edges in either style and the terrain's annunciation on its
 * label block (R10.T16.c). Its readouts change at most four times a second. While its `GROUND`
 * page shows (plan R10, R10.T12.d) it asks its own terrain readout at its own `BASELINE`, its
 * `FRAME` body wanted by the session, and draws its tripod where the page states the readout.
 */
import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { type ElementSize, useElementSize } from "../../lib/useElementSize";
import { type ColourTokens, readTokens } from "../../spatial/paint";
import type { SceneKinematics } from "../../lib/scene/model";
import type { ViewBudget, ViewSpec } from "../../view/budget/viewBudget";
import {
  flightKey,
  flightKeyAction,
  flightKeyReleased,
  heldAfterModifier,
  type KeyPress,
  type ViewKeyAction,
} from "../../view/camera/keys";
import { addTurns, NO_TURN, type ViewTurn } from "../../view/camera/look";
import { DEFAULT_FOV_DEG } from "../../view/camera/projection";
import type { PrimaryModifier } from "../../lib/platform";
import type { CameraTarget, RenderStyle, ViewId } from "../../view/camera/state";
import type { StyleAvailability } from "../../view/engine/platform";
import { useGraphicsStatus } from "../../view/engine/status";
import type { RenderView } from "../../view/engine/types";
import type { ExposureControl } from "../../view/photometry/exposure";
import type { BalancedWhite } from "../../view/post/whiteBalance";
import type { PhotorealStatus } from "../../view/photoreal/renderer";
import type { GeometrySettings, QualitySetting } from "../../view/quality/qualitySetting";
import { cameraKinematics } from "../../view/scene/fromServer";
import type { ViewStar } from "../../view/scene/model";
import type { TerrainAnnunciation } from "../../view/terrain/annunciation";
import type { TerrainSession } from "../../view/terrain/session";
import type { PoseIntervals } from "../../view/terrain/poseInterval";
import type { DrawAnchor, DrawnSurveyEdge, LineOfSightPoint } from "../../view/wireframe/drawList";
import {
  GROUND_READOUT_OPTIONS,
  GroundReadouts,
  type GroundSnapshot,
  readoutBodyOf,
} from "./groundReadout";
import type { SlopeBaselineM } from "../../view/terrain/workers/messages";
import { orbitGroundOf } from "./orbitGround";
import { NONE_OPENED, toggledNote } from "./reasonFolds";
import { availabilityOf, GRID_AT_OPEN, gridAfterStyle, styleRefusals } from "./styleRefusals";
import type { SystemHostDiscs } from "../../view/lighting/hostLights";
import type { SkyModel } from "../../view/sky/model";
import {
  type CulledViewSky,
  cullViewSky,
  type DrawnSky,
  type SkyLineReading,
  viewSkyLabel,
} from "./useViewSky";
import type { ViewEngineState } from "./useViewEngine";
import { type DragKind, dragKindOf } from "./useViewDrag";
import {
  atmosphereShownOf,
  NO_ATMOSPHERE_SHOWN,
  ViewAtmosphereHandle,
  type ViewAtmosphereShown,
} from "./viewAtmosphere";
import type {
  AtmosphereCache,
  AtmosphereScene,
  AtmosphereViewReport,
} from "../../view/atmosphere/AtmosphereCache";
import {
  makeViewFrameDrawer,
  terrainReportOf,
  type ViewFrameDrawer,
  type ViewFrameInputs,
} from "./viewFrameDrawer";
import {
  INSTRUMENT_SLOTS,
  type InstrumentSlot,
  instrumentName,
  instrumentViewId,
} from "./viewNames";
import {
  commandRun,
  followRun,
  runPose,
  startInstrumentRun,
  type ViewRun,
  WIREFRAME_ONLY,
} from "./viewRun";

/** What an instrument's loop last published for the DOM. */
export interface InstrumentShown {
  readonly run: ViewRun;
  /** The marks where its frame drew them, device px. */
  readonly anchors: ReadonlyArray<DrawAnchor>;
  /** The style it was drawn in, which its label block states. */
  readonly drawnStyle: RenderStyle;
  /** Whether it drew the kept scene's own stars, its `STARS` line `SCENE TEST FIELD` (R08.T10.b). */
  readonly sceneStars: boolean;
  /** Its photorealistic renderer's standing. */
  readonly photoreal: PhotorealStatus;
  /**
   * The terrain's annunciation of the bodies its last frame handed over (plan R10, R10.T16.c), its
   * own, for its label block; `null` with none.
   */
  readonly terrain: TerrainAnnunciation | null;
  /**
   * Whether its last frame drew decoration (`ViewFrameDrawn.decoration`; plan R11, R11.T1), which
   * its label block states as `DECORATION ON`: its survey line stands on its `GROUND` page, which
   * may be closed.
   */
  readonly decoration: boolean;
  /**
   * The survey edges its last frame marked, for its list's notes (plan R10, R10.T16.c;
   * decision-r10-t16-review §1); none before it draws.
   */
  readonly surveyEdges: ReadonlyArray<DrawnSurveyEdge>;
  /**
   * The contour interval its last frame drew its wireframe terrain at, m, for its label block's
   * `CONTOUR INTERVAL` (plan R10, R10.T12.b); `null` while it draws none.
   */
  readonly contourIntervalM: number | null;
  /**
   * What its last frame said of its bodies' atmospheres (plan R08, R08.T10.b), its own, for its
   * label block's notes and fault lines.
   */
  readonly atmosphere: ViewAtmosphereShown;
  /**
   * What its `GROUND` page's terrain lines are made from (plan R10, R10.T12.d; `GroundReadouts`),
   * published only while the page shows; `null` otherwise.
   */
  readonly ground: GroundSnapshot | null;
}

/**
 * The instrument whose `GROUND` page shows, which the loop asks a terrain readout for (plan R10,
 * R10.T12.d), and its tripod's point as the page states the readout, or none.
 */
export interface InstrumentGround {
  readonly slot: InstrumentSlot;
  /** What the page's readout reads of its line of sight, absent while the page states none. */
  readonly lineOfSightPoint: LineOfSightPoint | undefined;
}

/** One slot's standing, as the display renders it. */
export interface Instrument {
  readonly slot: InstrumentSlot;
  readonly id: ViewId;
  readonly name: string;
  readonly open: boolean;
  /** The style its camera asks for. */
  readonly style: RenderStyle;
  readonly selection: CameraTarget | null;
  /**
   * Its `GRID` (the owner's requests, 2026-10-31 and 2026-11-05): whether its photorealistic image
   * takes the symbology over it, `OFF` as it opens and each time its style becomes
   * `PHOTOREALISTIC`.
   */
  readonly grid: boolean;
  /**
   * The baseline its terrain readout reads `SLOPE` over, m: its own, `2 m` as it opens (plan R10,
   * R10.T12.d), which the `BASELINE` row sets while `CONTROLS` names it.
   */
  readonly slopeBaselineM: SlopeBaselineM;
  /**
   * The notes whose reasons stand opened on its plate (`reasonFolds.ts`; the owner's request,
   * 2026-11-01): none as it opens, and kept while it is held for the stage's room, so that it
   * returns as it was.
   */
  readonly reasonsOpened: ReadonlySet<string>;
  /** What it last drew, or `null` while it is closed. */
  readonly shown: InstrumentShown | null;
  /** Whether the engine refused its canvas, so that it draws nothing until it is opened again. */
  readonly refused: boolean;
  /** Its stage as laid out, or `null` before it is. */
  readonly size: ElementSize | null;
  /**
   * Its `STARS` reading of its own cull of the sky, its limit in its field and stale with the sky
   * (R06.T13.j), or `null` while the interim field stands.
   */
  readonly skyLabel: SkyLineReading | null;
  /** Its canvas while mounted, by which a key pressed on it is told to act on it. */
  readonly canvas: HTMLCanvasElement | null;
  /** Receive its canvas and its stage, which the display measures. */
  readonly canvasRef: (canvas: HTMLCanvasElement | null) => void;
  readonly stageRef: (stage: HTMLElement | null) => void;
  /**
   * Its slot's panel as laid out while it is open, or `null` (closed, or before it is measured),
   * by which the room for one more slot is reckoned (R07.T19.b).
   */
  readonly panelSize: ElementSize | null;
  /** Receives its slot's panel, which the display measures. */
  readonly panelRef: (panel: HTMLElement | null) => void;
}

/** What the primary's loop gives the instruments each animation frame. */
export interface InstrumentsFrame {
  /** The animation frame's timestamp, ms. */
  readonly nowMs: number;
  /**
   * Whether the views at a rate draw in this frame, by the primary's loop's pacing (R07.T19;
   * `FramePacer.draws`): asked only in frames the primary draws, every instrument at one rate in
   * the same frames.
   */
  readonly draws: (rateHz: 60 | 30) => boolean;
  /** Whether the readouts change in this frame (4 Hz), the primary's with them. */
  readonly publish: boolean;
  /** The primary's run as it drew this frame. */
  readonly primary: ViewRun;
  readonly budgets: ReadonlyMap<ViewId, ViewBudget>;
  /** The quality setting `VIEW` is given, at which each instrument draws (R07.T17). */
  readonly setting: QualitySetting;
  /**
   * How each instrument draws its geometry (plan R14, Design note 17): a launch's `--geometry` over
   * the setting's; the setting's where absent.
   */
  readonly geometry: GeometrySettings | undefined;
  /** The primary view's exposure, which each instrument draws at. */
  readonly exposure: ExposureControl;
  /**
   * The display's white, found from the primary view's lights (`frameWhiteBalance`), which each
   * instrument's photorealistic frames take as they take its exposure; `null` under `D65`.
   */
  readonly white: BalancedWhite | null;
  /**
   * Whether the primary's frame is presented: an instrument holds its photorealistic frames back
   * while the primary's exposure awaits a cut's reading (`AutoExposure.holds`; fix-view-light).
   */
  readonly present: boolean;
  readonly stars: ReadonlyArray<ViewStar>;
  /**
   * The scene's system's discs on their own (`host_discs`; plans R06 and R07), as the primary's frame
   * reads them, which light a served scene until a sky that names its system is held; or `null`.
   */
  readonly hostDiscs: SystemHostDiscs | null;
  /** Reports each instrument's camera to the server's scene, or `null` for a kept scene. */
  readonly reportCamera: ((view: ViewId, pose: SceneKinematics) => void) | null;
  /**
   * The stage's terrain session as the primary's frame stepped it (plan R10, R10.T16.a), or `null`
   * with none: each instrument tells it what it drew, its lit bodies take its class maps and
   * reliefs, and its photorealistic frame its terrain; with none every disc is uniform and none
   * hands over. Given with the frame, as the class maps and reliefs were, so that an instrument
   * reads the session the primary stepped (the batch review's C3).
   */
  readonly terrain: TerrainSession | null;
  /**
   * The stage's holder of the contour interval each pose states (plan R10, R10.T12.b), through
   * which an instrument at a pose another view has stated this frame states the same interval.
   */
  readonly intervals: PoseIntervals;
  /**
   * The stage's atmosphere cache and the server's scene as its requests take it, `null` for a kept
   * scene's (plan R08, R08.T10.b): each instrument notes its own frame with it through its own
   * handle and draws the air of the bodies it holds tables for.
   */
  readonly atmosphere: {
    readonly cache: AtmosphereCache | null;
    readonly scene: AtmosphereScene | null;
  };
}

/** What `useInstruments` reads. */
export interface InstrumentsInput {
  readonly engineState: ViewEngineState;
  /** The primary's run, as its loop last stepped it, from which an instrument opens. */
  readonly primaryRun: () => ViewRun;
  /** Removes a view's camera from the server's scene, or `null` for a kept scene. */
  readonly removeCamera: ((view: ViewId) => void) | null;
  readonly easedMoves: boolean;
  readonly reducedMotion: boolean;
  /**
   * The sky the primary draws (R06), or `null` while the interim field stands: each instrument
   * culls it for its own camera (R06 Design note 20).
   */
  readonly sky: SkyModel | null;
  /**
   * The primary's exposure as its readout shows it, at which each instrument's `STARS` states its
   * camera's limit (R07.T13.e).
   */
  readonly exposure: ExposureControl;
  /** The quality setting `VIEW` is given, whose sprite budget each slot's cull keeps (R07.T17). */
  readonly setting: QualitySetting;
  /** The platform's primary modifier, whose chord with the arrows steps the rate (R07.T19.f). */
  readonly modifier: PrimaryModifier;
  /**
   * The instrument whose `GROUND` page shows, or `null` (plan R10, R10.T12.d), read by the loop each
   * frame: the display sets it after each commit, as the page stands.
   */
  readonly ground: RefObject<InstrumentGround | null>;
}

/** The instruments, their commands and their loop. */
export interface Instruments {
  /** The slots in order, open or not. */
  readonly slots: ReadonlyArray<Instrument>;
  /** The open instruments as the budget reads them, in slot order. */
  readonly specs: ReadonlyArray<ViewSpec>;
  readonly open: (slot: InstrumentSlot) => void;
  readonly close: (slot: InstrumentSlot) => void;
  /**
   * A camera command for a slot, as a key or its controls ask (R02's `commandRun`); a style its
   * `availability` refuses leaves the camera as it was.
   */
  readonly command: (
    slot: InstrumentSlot,
    action: ViewKeyAction,
    availability: StyleAvailability,
  ) => void;
  /** Selects a mark of a slot, from its list or a pick on its canvas. */
  readonly select: (slot: InstrumentSlot, target: CameraTarget) => void;
  /** Sets a slot's `GRID`, which its next frame draws by (the owner's request, 2026-10-31). */
  readonly setGrid: (slot: InstrumentSlot, on: boolean) => void;
  /** Sets a slot's `BASELINE`, which its next readout asks at once (plan R10, R10.T12.d). */
  readonly setBaseline: (slot: InstrumentSlot, baselineM: SlopeBaselineM) => void;
  /** Opens a note's reasons on a slot's plate, or folds them where they stand opened. */
  readonly foldReasons: (slot: InstrumentSlot, note: string) => void;
  /**
   * A key pressed on a slot's canvas: a flight key held, or its rate stepped.
   *
   * @returns Whether it was one of the view's keys, acted on.
   */
  readonly keyDown: (slot: InstrumentSlot, press: KeyPress & { preventDefault(): void }) => boolean;
  readonly keyUp: (slot: InstrumentSlot, press: KeyPress) => void;
  /** A slot's canvas lost focus: no flight key stays held. */
  readonly releaseKeys: (slot: InstrumentSlot) => void;
  /** Gathers a drag's turn of a slot's camera for the slot's next frame (R07.T19.f). */
  readonly turn: (slot: InstrumentSlot, turn: ViewTurn) => void;
  /** A slot's horizontal field of view as it is drawn now, degrees, by which a drag is turned. */
  readonly fovDeg: (slot: InstrumentSlot) => number;
  /** How a drag turns a slot's camera now: an orbit in `CHASE`, else a look. */
  readonly dragKind: (slot: InstrumentSlot) => DragKind;
  /** Draws each open instrument whose budget's rate falls in this frame; the primary calls it. */
  readonly frame: (input: InstrumentsFrame) => void;
}

interface SlotState {
  readonly open: boolean;
  readonly style: RenderStyle;
  readonly selection: CameraTarget | null;
  readonly grid: boolean;
  readonly slopeBaselineM: SlopeBaselineM;
  readonly reasonsOpened: ReadonlySet<string>;
  readonly shown: InstrumentShown | null;
  readonly refused: boolean;
}

const CLOSED: SlotState = {
  open: false,
  style: "wireframe",
  selection: null,
  grid: GRID_AT_OPEN,
  slopeBaselineM: GROUND_READOUT_OPTIONS.slopeBaselineM,
  reasonsOpened: NONE_OPENED,
  shown: null,
  refused: false,
};

type Slots = readonly [SlotState, SlotState];

function stateOf(slots: Slots, slot: InstrumentSlot): SlotState {
  return slots[slot - 1] ?? CLOSED;
}

function withSlot(
  slots: Slots,
  slot: InstrumentSlot,
  change: (state: SlotState) => SlotState,
): Slots {
  return slot === 1 ? [change(slots[0]), slots[1]] : [slots[0], change(slots[1])];
}

/** What the loop reads of a slot, kept current after every commit. */
interface SlotInputs {
  readonly open: boolean;
  readonly selection: CameraTarget | null;
  readonly size: ElementSize | null;
  readonly tokens: ColourTokens | null;
  readonly availability: StyleAvailability;
  /** Its own cull of the sky, or `null`. */
  readonly sky: DrawnSky | null;
  /** Its `GRID`, which its photorealistic frame draws by. */
  readonly grid: boolean;
  /** Its `BASELINE`, which its terrain readout asks (R10.T12.d). */
  readonly slopeBaselineM: SlopeBaselineM;
}

/** A slot's drawer and its loop's clock, while its canvas is mounted. */
interface SlotLoop {
  readonly drawer: ViewFrameDrawer;
  lastMs: number | null;
  anchors: ReadonlyArray<DrawAnchor>;
  drawnStyle: RenderStyle;
  /** Whether its last frame drew the kept scene's own stars (R08.T10.b). */
  sceneStars: boolean;
  /** The terrain's annunciation of its last frame drawn (R10.T16.c). */
  terrain: TerrainAnnunciation | null;
  /** Whether its last frame drawn drew decoration (plan R11, R11.T1). */
  decoration: boolean;
  /** The survey edges its last frame drawn marked (R10.T16.c). */
  surveyEdges: ReadonlyArray<DrawnSurveyEdge>;
  /** The terrain session it last told what it drew, which forgets it when it goes; or `null`. */
  reportedTo: TerrainSession | null;
  /** The contour interval of its last frame drawn (R10.T12.b). */
  contourIntervalM: number | null;
  /** The interval holder it last stated its interval through, which forgets it when it goes. */
  intervals: PoseIntervals | null;
  /** Its handle on the stage's atmosphere cache (R08.T10.b), closed when it goes. */
  readonly air: ViewAtmosphereHandle;
  /** What the cache said of its last frame drawn (R08.T10.b), or `null`. */
  atmosphere: AtmosphereViewReport | null;
  /**
   * Its terrain readout's asks while its `GROUND` page shows (R10.T12.d), made afresh each time the
   * page shows again, so that whatever was asked before is let go; `null` otherwise.
   */
  grounds: GroundReadouts | null;
}

/** Has the terrain session and the interval holder `loop` last told of slot `slot`'s view forget it. */
function forgetSlot(loop: SlotLoop | undefined, slot: InstrumentSlot): void {
  if (loop === undefined) {
    return;
  }
  loop.reportedTo?.forgetView(instrumentViewId(slot));
  loop.reportedTo = null;
  loop.intervals?.forget(instrumentViewId(slot));
  loop.intervals = null;
  loop.air.close();
  loop.atmosphere = null;
}

/**
 * Makes a slot's view and drawer while its canvas is mounted and the engine is ready, and records
 * a refusal of its canvas.
 */
function useSlotDrawer(
  slot: InstrumentSlot,
  engineState: ViewEngineState,
  canvas: HTMLCanvasElement | null,
  loopsRef: RefObject<Map<InstrumentSlot, SlotLoop>>,
  onRefused: (slot: InstrumentSlot) => void,
): void {
  useEffect(() => {
    if (engineState.kind !== "ready" || canvas === null) {
      return undefined;
    }
    const { engine } = engineState;
    const loops = loopsRef.current;
    const name = instrumentViewId(slot);
    let view: RenderView;
    try {
      view = engine.createView(canvas, name);
    } catch (error: unknown) {
      // Not a loss: the canvas gave no context. The slot stays unmade until it is opened again.
      console.error(`view ${name} could not be made:`, error);
      onRefused(slot);
      return undefined;
    }
    // Opened during a device loss, the view waits and its drawer is made at the restore.
    const release = makeViewFrameDrawer(engine, view, name, (drawer) => {
      loops.set(slot, {
        drawer,
        lastMs: null,
        anchors: [],
        drawnStyle: "wireframe",
        sceneStars: false,
        terrain: null,
        decoration: false,
        surveyEdges: [],
        reportedTo: null,
        contourIntervalM: null,
        intervals: null,
        air: new ViewAtmosphereHandle(),
        atmosphere: null,
        grounds: null,
      });
    });
    return () => {
      forgetSlot(loops.get(slot), slot);
      loops.delete(slot);
      release();
    };
  }, [slot, engineState, canvas, loopsRef, onRefused]);
}

/**
 * A slot's own cull of the primary's sky, at its camera's role, field of view and canvas width and
 * the setting's sprite budget, remade only when one of them or the sky changes, and its `STARS` reading at the primary's
 * exposure (R07.T13.e): its limit and what the sky leaves out, never the stars-arriving note, which
 * stands on the primary's line alone (decision-r06-t11f-stars-line).
 */
function useSlotSky(
  sky: SkyModel | null,
  exposure: ExposureControl,
  state: SlotState,
  size: ElementSize | null,
  setting: QualitySetting,
): CulledViewSky | null {
  const camera = state.open ? (state.shown?.run.camera ?? null) : null;
  const role = camera?.role ?? null;
  const fovDeg = camera?.fovDeg ?? null;
  const widthPx = size === null ? null : Math.round(size.widthPx * size.devicePixelRatio);
  const drawn = useMemo(
    () =>
      sky === null || role === null || fovDeg === null || widthPx === null
        ? null
        : cullViewSky(sky, role, fovDeg, widthPx, setting),
    [sky, role, fovDeg, widthPx, setting],
  );
  return drawn === null || role === null || fovDeg === null
    ? null
    : { drawn, label: viewSkyLabel(drawn.model, role, exposure, fovDeg, "instrument") };
}

/** The instruments of a `VIEW` stage. */
export function useInstruments(input: InstrumentsInput): Instruments {
  const {
    engineState,
    primaryRun,
    removeCamera,
    easedMoves,
    reducedMotion,
    sky,
    exposure,
    setting,
    modifier,
    ground,
  } = input;
  const graphics = useGraphicsStatus();
  const [slots, setSlots] = useState<Slots>([CLOSED, CLOSED]);
  const [canvasOne, setCanvasOne] = useState<HTMLCanvasElement | null>(null);
  const [canvasTwo, setCanvasTwo] = useState<HTMLCanvasElement | null>(null);
  const stageOne = useElementSize();
  const stageTwo = useElementSize();
  const panelOne = useElementSize();
  const panelTwo = useElementSize();
  const skyOne = useSlotSky(sky, exposure, stateOf(slots, 1), stageOne.size, setting);
  const skyTwo = useSlotSky(sky, exposure, stateOf(slots, 2), stageTwo.size, setting);
  // The loops read the drawn skies, which keep their identity while only the label moves.
  const drawnOne = skyOne?.drawn ?? null;
  const drawnTwo = skyTwo?.drawn ?? null;
  const runs = useRef(new Map<InstrumentSlot, ViewRun>());
  const held = useRef(new Map<InstrumentSlot, Set<string>>());
  // Each slot's drags' turn since it last drew (R07.T19.f).
  const turns = useRef(new Map<InstrumentSlot, ViewTurn>());
  const loopsRef = useRef(new Map<InstrumentSlot, SlotLoop>());
  const inputsRef = useRef<ReadonlyMap<InstrumentSlot, SlotInputs>>(new Map());
  const reducedMotionRef = useRef(reducedMotion);

  const availability = useCallback(
    (slot: InstrumentSlot): StyleAvailability =>
      availabilityOf(styleRefusals(graphics, stateOf(slots, slot).shown?.photoreal ?? "idle")),
    [graphics, slots],
  );

  useLayoutEffect(() => {
    const canvases = [canvasOne, canvasTwo];
    const sizes = [stageOne.size, stageTwo.size];
    const skies = [drawnOne, drawnTwo];
    inputsRef.current = new Map(
      INSTRUMENT_SLOTS.map((slot) => {
        const state = stateOf(slots, slot);
        const canvas = canvases[slot - 1] ?? null;
        return [
          slot,
          {
            open: state.open,
            selection: state.selection,
            size: sizes[slot - 1] ?? null,
            // A canvas just unmounted is still held until its ref's update lands.
            tokens: canvas === null || !canvas.isConnected ? null : readTokens(canvas),
            availability: availability(slot),
            sky: skies[slot - 1] ?? null,
            grid: state.grid,
            slopeBaselineM: state.slopeBaselineM,
          },
        ];
      }),
    );
    reducedMotionRef.current = reducedMotion;
  }, [
    slots,
    canvasOne,
    canvasTwo,
    stageOne.size,
    stageTwo.size,
    drawnOne,
    drawnTwo,
    availability,
    reducedMotion,
  ]);

  const onRefused = useCallback((slot: InstrumentSlot): void => {
    setSlots((previous) => withSlot(previous, slot, (state) => ({ ...state, refused: true })));
  }, []);
  useSlotDrawer(1, engineState, canvasOne, loopsRef, onRefused);
  useSlotDrawer(2, engineState, canvasTwo, loopsRef, onRefused);

  // An open instrument's camera leaves the server's scene with the stage, as the primary's does.
  useEffect(() => {
    if (removeCamera === null) {
      return undefined;
    }
    // One map for the hook's life, so the cleanup reads the runs open at the time.
    const open = runs.current;
    return () => {
      for (const slot of open.keys()) {
        removeCamera(instrumentViewId(slot));
      }
    };
  }, [removeCamera]);

  const open = useCallback(
    (slot: InstrumentSlot): void => {
      if (runs.current.has(slot)) {
        return;
      }
      const run = startInstrumentRun(primaryRun());
      runs.current.set(slot, run);
      held.current.set(slot, new Set());
      setSlots((previous) =>
        withSlot(previous, slot, () => ({
          open: true,
          style: run.camera.style,
          selection: null,
          // Its own GRID, OFF as it opens (the owner's request, 2026-11-05).
          grid: GRID_AT_OPEN,
          // Its own BASELINE, 2 m as it opens (R10.T12.d).
          slopeBaselineM: GROUND_READOUT_OPTIONS.slopeBaselineM,
          // Every note's reasons folded as it opens (the owner's request, 2026-11-01).
          reasonsOpened: NONE_OPENED,
          shown: {
            run,
            anchors: [],
            drawnStyle: "wireframe",
            sceneStars: false,
            photoreal: "idle",
            terrain: null,
            decoration: false,
            surveyEdges: [],
            contourIntervalM: null,
            atmosphere: NO_ATMOSPHERE_SHOWN,
            ground: null,
          },
          refused: false,
        })),
      );
    },
    [primaryRun],
  );

  const close = useCallback(
    (slot: InstrumentSlot): void => {
      runs.current.delete(slot);
      held.current.delete(slot);
      turns.current.delete(slot);
      forgetSlot(loopsRef.current.get(slot), slot);
      removeCamera?.(instrumentViewId(slot));
      setSlots((previous) => withSlot(previous, slot, () => CLOSED));
    },
    [removeCamera],
  );

  const command = useCallback(
    (slot: InstrumentSlot, action: ViewKeyAction, styles: StyleAvailability): void => {
      const run = runs.current.get(slot);
      if (run === undefined) {
        return;
      }
      const result = commandRun(run, action, { easedMoves, reducedMotion }, styles);
      if (result.kind === "refused") {
        return;
      }
      runs.current.set(slot, result.run);
      setSlots((previous) =>
        withSlot(previous, slot, (state) => ({
          ...state,
          style: result.run.camera.style,
          grid: gridAfterStyle(run.camera.style, result.run.camera.style, state.grid),
          selection: action.kind === "target" ? result.run.camera.target : state.selection,
          shown: state.shown === null ? null : { ...state.shown, run: result.run },
        })),
      );
    },
    [easedMoves, reducedMotion],
  );

  const select = useCallback((slot: InstrumentSlot, target: CameraTarget): void => {
    setSlots((previous) => withSlot(previous, slot, (state) => ({ ...state, selection: target })));
  }, []);

  const setGrid = useCallback((slot: InstrumentSlot, on: boolean): void => {
    setSlots((previous) => withSlot(previous, slot, (state) => ({ ...state, grid: on })));
  }, []);

  const setBaseline = useCallback((slot: InstrumentSlot, baselineM: SlopeBaselineM): void => {
    setSlots((previous) =>
      withSlot(previous, slot, (state) => ({ ...state, slopeBaselineM: baselineM })),
    );
  }, []);

  const foldReasons = useCallback((slot: InstrumentSlot, note: string): void => {
    setSlots((previous) =>
      withSlot(previous, slot, (state) => ({
        ...state,
        reasonsOpened: toggledNote(state.reasonsOpened, note),
      })),
    );
  }, []);

  const keyDown = useCallback(
    (slot: InstrumentSlot, press: KeyPress & { preventDefault(): void }): boolean => {
      // The modifier's own press releases the held arrows (all held keys on macOS), so that they
      // never turn while the rate's chord is held (R07.T19.f).
      const released = heldAfterModifier(held.current.get(slot) ?? new Set(), press, modifier);
      if (released !== null) {
        held.current.set(slot, new Set(released));
        return false;
      }
      const key = flightKey(press);
      if (key !== null) {
        press.preventDefault();
        held.current.get(slot)?.add(key);
        return true;
      }
      const action = flightKeyAction(press, modifier);
      if (action === null) {
        return false;
      }
      press.preventDefault();
      // A flight action steps the rate, which no style refusal touches.
      command(slot, action, WIREFRAME_ONLY);
      return true;
    },
    [command, modifier],
  );

  const keyUp = useCallback((slot: InstrumentSlot, press: KeyPress): void => {
    const released = flightKeyReleased(press);
    if (released !== null) {
      held.current.get(slot)?.delete(released);
    }
  }, []);

  const releaseKeys = useCallback((slot: InstrumentSlot): void => {
    held.current.get(slot)?.clear();
  }, []);

  const turn = useCallback((slot: InstrumentSlot, each: ViewTurn): void => {
    if (runs.current.has(slot)) {
      turns.current.set(slot, addTurns(turns.current.get(slot) ?? NO_TURN, each));
    }
  }, []);

  const fovDeg = useCallback(
    (slot: InstrumentSlot): number => runs.current.get(slot)?.camera.fovDeg ?? DEFAULT_FOV_DEG,
    [],
  );

  const dragKind = useCallback(
    (slot: InstrumentSlot): DragKind => dragKindOf(runs.current.get(slot)?.camera.preset ?? "free"),
    [],
  );

  const frame = useCallback(
    (each: InstrumentsFrame): void => {
      for (const slot of INSTRUMENT_SLOTS) {
        const loop = loopsRef.current.get(slot);
        const run = runs.current.get(slot);
        const inputs = inputsRef.current.get(slot);
        const budget = each.budgets.get(instrumentViewId(slot));
        if (
          loop === undefined ||
          run === undefined ||
          inputs?.open !== true ||
          budget === undefined ||
          !each.draws(budget.rateHz)
        ) {
          continue;
        }
        const dtS = loop.lastMs === null ? 0 : (each.nowMs - loop.lastMs) / 1000;
        loop.lastMs = each.nowMs;
        let next = followRun(run, each.primary, {
          dtS,
          held: held.current.get(slot) ?? new Set(),
          reducedMotion: reducedMotionRef.current,
          turn: turns.current.get(slot) ?? NO_TURN,
          // The ground drawn under an ORBIT camera, its floor (plan R15, T4), and under a FREE one, its
          // clearance (fix-black-edges-reverse).
          orbitGround: orbitGroundOf(run, each.terrain),
        });
        turns.current.delete(slot);
        // Where its pipelines could not be made, the view returns to the wireframe and its control
        // holds the style back with the reason.
        const failed =
          next.camera.style === "photorealistic" && loop.drawer.photorealStatus === "failed";
        if (failed) {
          next = { ...next, camera: { ...next.camera, style: "wireframe" } };
        }
        runs.current.set(slot, next);
        if (next.source.kind === "server") {
          each.reportCamera?.(instrumentViewId(slot), cameraKinematics(runPose(next), next.scene));
        }
        const session = each.terrain;
        // Its terrain readout is asked only while its GROUND page shows; a page shown again asks
        // afresh, whatever was out before let go (R10.T12.d).
        const paged = ground.current?.slot === slot ? ground.current : null;
        if (paged === null) {
          loop.grounds = null;
        } else {
          loop.grounds ??= new GroundReadouts(instrumentViewId(slot));
        }
        const frameInputs: ViewFrameInputs = {
          run: next,
          size: inputs.size,
          tokens: inputs.tokens,
          exposure: each.exposure,
          white: each.white,
          stars: each.stars,
          sky: inputs.sky,
          hostDiscs: each.hostDiscs,
          selection: inputs.selection,
          style: budget.style,
          setting: each.setting,
          geometry: each.geometry,
          renderScale: budget.renderScale,
          availability: inputs.availability,
          // The primary is the exposure's source: an instrument meters nothing (Design note 11).
          meter: null,
          present: each.present,
          // The terrain session's class maps, as the primary's frame reads them (R10.T16.a), and
          // the instrument's own reliefs, by which it hands its bodies over (HANDOVER_AT_CELLS).
          classMaps: session?.classMaps,
          // The session's seas, as the primary's frame draws them (plan R11, R11.T8.b).
          oceans: session?.oceans,
          reliefs: session?.reliefsFor(instrumentViewId(slot)),
          // Its own terrain of the session's passes, from its own camera, and its survey edges
          // (R10.T16.c).
          terrain:
            session === null
              ? undefined
              : {
                  source: session,
                  view: instrumentViewId(slot),
                  nowMs: each.nowMs,
                  intervals: each.intervals,
                },
          // Its own handle on the stage's atmosphere cache (R08.T10.b).
          atmosphere: loop.air.inputFor(each.atmosphere.cache, each.atmosphere.scene, each.nowMs),
          // Its own symbology over its photorealistic image, or none (the owner's requests).
          grid: inputs.grid,
          // Its tripod, while its page states the readout with its point (R10.T12.d).
          lineOfSightPoint: paged?.lineOfSightPoint,
        };
        loop.intervals = each.intervals;
        const drawn = loop.drawer.draw(frameInputs);
        loop.atmosphere = drawn?.atmosphere ?? null;
        loop.terrain = drawn?.terrain ?? null;
        loop.decoration = drawn?.decoration ?? false;
        loop.contourIntervalM = drawn?.contourIntervalM ?? null;
        if (drawn !== null) {
          // A frame held back leaves the slot showing the last one presented, with its marks.
          if (!(drawn.drawnStyle === "photorealistic" && !each.present)) {
            loop.anchors = drawn.anchors;
            loop.drawnStyle = drawn.drawnStyle;
            loop.sceneStars = drawn.sceneStars;
          }
          loop.surveyEdges = drawn.surveyEdges;
          // What it drew, for the terrain session's next step (R10.T16.a).
          if (loop.reportedTo !== session) {
            forgetSlot(loop, slot);
            loop.reportedTo = session;
          }
          const report =
            session === null
              ? null
              : terrainReportOf(
                  frameInputs,
                  loop.drawer.regimes,
                  budget.streamPriority,
                  drawn.drawnStyle,
                  loop.drawer.regimesFromM,
                );
          if (session !== null && report !== null) {
            // Its FRAME body, whose readout its page states, is wanted wherever its camera is
            // (R10.T12.d), as the primary's is.
            session.noteView(
              instrumentViewId(slot),
              paged === null ? report : { ...report, readoutBody: readoutBodyOf(next) },
            );
          }
        }
        const baselineM = inputs.slopeBaselineM;
        if (failed || each.publish) {
          const shown: InstrumentShown = {
            run: next,
            anchors: loop.anchors,
            drawnStyle: loop.drawnStyle,
            sceneStars: loop.sceneStars,
            photoreal: loop.drawer.photorealStatus,
            terrain: loop.terrain,
            decoration: loop.decoration,
            surveyEdges: loop.surveyEdges,
            contourIntervalM: loop.contourIntervalM,
            atmosphere:
              loop.atmosphere === null
                ? NO_ATMOSPHERE_SHOWN
                : atmosphereShownOf(loop.atmosphere, next.scene),
            ground: loop.grounds?.publish(session, next, each.nowMs, baselineM) ?? null,
          };
          setSlots((previous) =>
            withSlot(previous, slot, (state) =>
              state.open ? { ...state, style: next.camera.style, shown } : state,
            ),
          );
        } else if (loop.grounds?.due(baselineM) === true) {
          // A choice of its BASELINE is asked at once, and its answer stands as it comes, out of the
          // readouts' turn (R10.T12.c's rule, per view).
          const groundShown = loop.grounds.publish(session, next, each.nowMs, baselineM);
          setSlots((previous) =>
            withSlot(previous, slot, (state) =>
              state.open && state.shown !== null
                ? { ...state, shown: { ...state.shown, ground: groundShown } }
                : state,
            ),
          );
        }
      }
    },
    [ground],
  );

  return {
    slots: INSTRUMENT_SLOTS.map((slot) => {
      const state = stateOf(slots, slot);
      return {
        slot,
        id: instrumentViewId(slot),
        name: instrumentName(slot),
        open: state.open,
        style: state.style,
        selection: state.selection,
        grid: state.grid,
        slopeBaselineM: state.slopeBaselineM,
        reasonsOpened: state.reasonsOpened,
        shown: state.shown,
        refused: state.refused,
        size: slot === 1 ? stageOne.size : stageTwo.size,
        skyLabel: (slot === 1 ? skyOne : skyTwo)?.label ?? null,
        canvas: slot === 1 ? canvasOne : canvasTwo,
        canvasRef: slot === 1 ? setCanvasOne : setCanvasTwo,
        stageRef: slot === 1 ? stageOne.ref : stageTwo.ref,
        // A closed slot's panel keeps the size it last had: it takes no room.
        panelSize: state.open ? (slot === 1 ? panelOne.size : panelTwo.size) : null,
        panelRef: slot === 1 ? panelOne.ref : panelTwo.ref,
      };
    }),
    specs: INSTRUMENT_SLOTS.filter((slot) => stateOf(slots, slot).open).map((slot) => ({
      id: instrumentViewId(slot),
      slot: "instrument",
      style: stateOf(slots, slot).style,
    })),
    open,
    close,
    command,
    select,
    setGrid,
    setBaseline,
    foldReasons,
    keyDown,
    keyUp,
    releaseKeys,
    turn,
    fovDeg,
    dragKind,
    frame,
  };
}
