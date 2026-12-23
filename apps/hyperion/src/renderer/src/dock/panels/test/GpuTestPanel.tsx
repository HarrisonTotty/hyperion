import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
  useState,
  useSyncExternalStore,
} from "react";

import type { DisplayReading, ScreenBox } from "../../../../../preload/api";
import { StaleSlot } from "../../../components/StaleSlot";
import { StatusLine } from "../../../components/StatusLine";
import { formatNumber } from "../../../lib/format";
import {
  type GraphicsAnnunciation,
  graphicsAnnunciation,
  type GraphicsStatus,
  useGraphicsStatus,
  VIEWS_NOT_MADE,
} from "../../../view/engine/status";
import type { RenderView } from "../../../view/engine/types";
import type { ViewRelease } from "../../../view/windowViews";
import { useDockEngine, useDockGpu } from "../../gpu/DockGpuProvider";
import type { HostWindow, PanelProps } from "../../panelHost";
import { useHostValue } from "../../panelHost";
import { createGpuViewStore, type GpuFrame, GpuSurface } from "../gpu/GpuSurface";
import { Dimensions } from "./Dimensions";
import { drawnText } from "./drawnText";
import {
  GPU_TEST_RATE_HZ,
  GpuTestKeeper,
  type GpuTestReadings,
  NO_READINGS,
  pacingOf,
} from "./gpuTestReadings";
import { gpuTestSceneOf } from "./gpuTestScene";

/** How often the readouts are published, ms: twice a second (Design note 9). */
const READOUT_MS = 500;

/** How often a shown panel asks main for its display again, ms (Design note 9). */
const DISPLAY_ASK_MS = 2000;

/** `WINDOW`'s words for each kind of window, as `TEST PATTERN`'s. */
const WINDOW_WORDS: Readonly<Record<HostWindow["kind"], string>> = {
  main: "MAIN",
  popout: "POPOUT",
};

/** `RELEASED`'s words for what dropped the last view. */
const RELEASE_WORDS: Readonly<Record<ViewRelease, string>> = {
  close: "CLOSE",
  pagehide: "PAGEHIDE",
  move: "MOVE",
  unmount: "UNMOUNT",
};

/**
 * The statement where the engine refused the panel's canvas a view: no view was made, and none is
 * until the panel mounts again, as `HIDE` and `SHOW` remount it (the guide's `GRAPHICS VIEW
 * REFUSED`, extended for a first view).
 */
const VIEW_REFUSED: GraphicsAnnunciation = {
  text: "GRAPHICS VIEW REFUSED: not created, not drawn, hide and show GPU TEST to retry",
  standing: "fault",
};

/**
 * The graphics annunciation a copy named `viewName` states: another view's refusal left out, which
 * only that view states (`faultFor`'s rule), the condition under it stated instead.
 */
function annunciationFor(graphics: GraphicsStatus, viewName: string): GraphicsAnnunciation | null {
  const otherView = graphics.fault?.kind === "view-refused" && graphics.fault.viewName !== viewName;
  return graphicsAnnunciation(otherView ? { ...graphics, fault: null } : graphics);
}
/** The box of `window` on the desktop, DIP (a CSS px is a DIP while the zoom is held). */
function boxOf(window: Window): ScreenBox {
  return {
    left: window.screenX,
    top: window.screenY,
    width: Math.max(1, window.innerWidth),
    height: Math.max(1, window.innerHeight),
  };
}

/** Main's reading of a window's display, with the window it was asked for. */
interface DisplayOf {
  readonly window: HostWindow;
  /** `null` where main read none, or the ask failed. */
  readonly reading: DisplayReading | null;
}

interface ReadoutProps {
  readonly label: string;
  /** The reading, or `null` for a missing one, which reads `—`. */
  readonly value: ReactNode;
  /** Whether the reading's source has stopped backing it: muted, with the guide's `S` after it. */
  readonly stale: boolean;
}

/** One reading of the panel's list. */
function Readout({ label, value, stale }: ReadoutProps) {
  return (
    <>
      <dt>{label}</dt>
      {value === null ? (
        <dd className="readout__missing">—</dd>
      ) : (
        <dd className={stale ? "stale" : undefined}>
          {/* Not announced: most change twice a second while the panel draws. */}
          <output aria-live="off">{value}</output>
          <StaleSlot stale={stale} />
        </dd>
      )}
    </>
  );
}

interface FigureProps {
  /** The number, formatted. */
  readonly text: string;
  /** The unit after it, `null` for a ratio or a count. */
  readonly unit: string | null;
}

/** A number in a field of the widest the readings take, right-aligned, then its unit if any. */
function Figure({ text, unit }: FigureProps) {
  return (
    <>
      <span className="gpu-test__figure">{text}</span>
      {unit === null ? null : ` ${unit}`}
    </>
  );
}

/** `16.67 ms`, or `null` for none. */
function msOf(ms: number | null): ReactNode {
  return ms === null ? null : <Figure text={formatNumber(ms, 2)} unit="ms" />;
}

/**
 * `GPU TEST`, a development panel that draws R07.T21's scene through the dock's one engine, in
 * whichever window it stands, and reads out its window, display, pacing and view (plan W05,
 * Design note 9; the brainstorm's "Where today's displays go").
 *
 * @remarks
 * The canvas fills the panel, its readings on a plate over it. Its draw keeps its frame intervals,
 * and its readouts are published twice a second while shown, on its host window's timer; the
 * readings drawn from its frames are stale once two publishes pass with no draw, and at a show
 * until a draw is published. It asks main for its window's display at its mount, at a move, a
 * ratio change or a change of visibility, and every 2 s while shown; an answer for an earlier ask's
 * window, or after the unmount, is dropped. The intervals leave out the one a show starts; every
 * reading drawn from the frames is dropped at a change of the view's standing. It states the
 * graphics condition in its body, since the header strip may stand on another monitor, and shows
 * its canvas only while a view can be had.
 */
export function GpuTestPanel({ instance, host }: PanelProps) {
  const gpu = useDockGpu();
  // Demanded by the panel, not only its canvas, which stands only while a view can be had.
  const engine = useDockEngine();
  const graphics = useGraphicsStatus();
  const hostWindow = useHostValue(host.window);
  const ratio = useHostValue(host.devicePixelRatio);
  const visible = useHostValue(host.visible);
  const [viewStore] = useState(createGpuViewStore);
  const view = useSyncExternalStore(viewStore.watch, viewStore.get);
  const [keeper] = useState(() => new GpuTestKeeper(instance));
  const [readings, setReadings] = useState<GpuTestReadings>(NO_READINGS);
  const [displayOf, setDisplayOf] = useState<DisplayOf | null>(null);

  // The scene is the engine's, found in the frame, where its first draw makes its handles. Only a
  // frame submitted is kept: none while the device is lost, or this copy's view refused.
  const ownRefusal =
    graphics.fault?.kind === "view-refused" && graphics.fault.viewName === instance;
  const draw = useCallback(
    (drawn: RenderView, frame: GpuFrame): void => {
      if (
        engine.kind === "ready" &&
        !ownRefusal &&
        gpuTestSceneOf(engine.engine).draw(drawn, frame)
      ) {
        keeper.drew(frame);
      }
    },
    [engine, keeper, ownRefusal],
  );
  // The view's GPU time, from the engine's pass times, by the view's name.
  useEffect(
    () =>
      engine.kind === "ready"
        ? engine.engine.onPassTimes((times) => {
            keeper.passTimes(times);
          })
        : undefined,
    [engine, keeper],
  );
  // A show leaves out the interval spanning the hidden spell; a change of the view's standing
  // drops the readings, the old window's.
  useEffect(
    () =>
      host.visible.watch(() => {
        if (host.visible.get()) {
          keeper.resume();
          setReadings(keeper.readings());
        }
      }),
    [host, keeper],
  );
  useEffect(
    () =>
      viewStore.watch(() => {
        keeper.restart();
        setReadings(keeper.readings());
      }),
    [viewStore, keeper],
  );
  // The readouts, twice a second while shown, on the host window's own timer.
  useEffect(() => {
    if (!visible) {
      return undefined;
    }
    const timer = hostWindow.window.setInterval(() => {
      setReadings(keeper.publish());
    }, READOUT_MS);
    return () => {
      hostWindow.window.clearInterval(timer);
    };
  }, [hostWindow, keeper, visible]);
  // Main's reading of the window's display, kept with the window it was asked for.
  const askDisplay = useEffectEvent((ignore: { readonly ended: boolean }): void => {
    const asked = hostWindow;
    const read = async (): Promise<void> => {
      const reading = await gpu.displayAt(boxOf(asked.window));
      if (!ignore.ended) {
        setDisplayOf({ window: asked, reading });
      }
    };
    void read().catch((error: unknown) => {
      console.warn("GPU TEST could not read its display", error);
      if (!ignore.ended) {
        setDisplayOf({ window: asked, reading: null });
      }
    });
  });
  useEffect(() => {
    const ignore = { ended: false };
    askDisplay(ignore);
    // A popout reaching a display of another scale changes the ratio first.
    const stopRatio = host.devicePixelRatio.watch(() => {
      askDisplay(ignore);
    });
    const timer = visible
      ? hostWindow.window.setInterval(() => {
          askDisplay(ignore);
        }, DISPLAY_ASK_MS)
      : null;
    return () => {
      ignore.ended = true;
      stopRatio();
      if (timer !== null) {
        hostWindow.window.clearInterval(timer);
      }
    };
  }, [host, hostWindow, visible]);

  const annunciation = annunciationFor(graphics, instance);
  const refused = engine.kind === "ready" && view.refused;
  const statement = refused
    ? VIEW_REFUSED
    : engine.kind === "unavailable"
      ? annunciation === null || graphics.condition.kind === "acquiring"
        ? VIEWS_NOT_MADE
        : annunciation
      : annunciation;
  // A move's window reads `—` until main reads its display.
  const display = displayOf?.window === hostWindow ? displayOf.reading : null;
  const displayHz = display?.refreshHz ?? null;
  const pacing = pacingOf(readings, displayHz, gpu.framePacing);

  return (
    <section className="gpu-test" aria-label="GPU test">
      {engine.kind === "ready" && !refused ? (
        <GpuSurface
          host={host}
          viewName={instance}
          label="GPU test scene: a green marker on a dark ground"
          rateHz={GPU_TEST_RATE_HZ}
          draw={draw}
          state={viewStore}
        />
      ) : null}
      <div className="gpu-test__over">
        {statement === null ? null : (
          <div className="gpu-test__statement">
            <StatusLine text={statement.text} standing={statement.standing} />
          </div>
        )}
        <dl className="readout gpu-test__readouts">
          <Readout label="WINDOW" value={WINDOW_WORDS[hostWindow.kind]} stale={false} />
          <Readout
            label="DISPLAY"
            value={display === null || display.label.length === 0 ? null : drawnText(display.label)}
            stale={false}
          />
          <Readout
            label="DISPLAY RATE"
            value={
              displayHz === null ? null : <Figure text={formatNumber(displayHz, 2)} unit="Hz" />
            }
            stale={false}
          />
          <Readout
            label="DISPLAY SCALE"
            value={
              display === null ? null : (
                <Figure text={formatNumber(display.scaleFactor, 5)} unit={null} />
              )
            }
            stale={false}
          />
          <Readout
            label="PIXEL RATIO"
            value={<Figure text={formatNumber(ratio, 5)} unit={null} />}
            stale={false}
          />
          <Readout
            label="CANVAS"
            value={
              readings.canvasPx === null ? null : (
                <Dimensions
                  widthPx={readings.canvasPx.widthPx}
                  heightPx={readings.canvasPx.heightPx}
                  unit="device px"
                />
              )
            }
            stale={readings.stale}
          />
          <Readout label="TAB" value={visible ? "VISIBLE" : "NOT VISIBLE"} stale={false} />
          <Readout
            label="VIEW"
            value={<Figure text={formatNumber(view.generation, 0)} unit={null} />}
            stale={false}
          />
          <Readout
            label="RELEASED"
            value={view.lastRelease === null ? "NONE" : RELEASE_WORDS[view.lastRelease]}
            stale={false}
          />
          <Readout
            label="INTERVAL MEDIAN"
            value={msOf(pacing.kind === "none" ? null : pacing.medianMs)}
            stale={readings.stale}
          />
          <Readout
            label="INTERVAL P95"
            value={msOf(pacing.kind === "none" ? null : pacing.p95Ms)}
            stale={readings.stale}
          />
          <Readout
            label="WINDOW PERIOD"
            value={msOf(readings.windowPeriodMs)}
            stale={readings.stale}
          />
          <Readout
            label="DISPLAY PERIOD"
            value={msOf(displayHz === null ? null : 1000 / displayHz)}
            stale={false}
          />
          {/* A status, not a value: stale, it reads `—`. */}
          <Readout
            label="PACING"
            value={
              pacing.kind === "none" || readings.stale ? null : pacing.paced ? "PACED" : "NOT PACED"
            }
            stale={false}
          />
          <Readout label="GPU TIME" value={msOf(readings.gpuTimeMs)} stale={readings.stale} />
        </dl>
      </div>
    </section>
  );
}
