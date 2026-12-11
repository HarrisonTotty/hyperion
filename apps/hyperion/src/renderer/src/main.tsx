// First, so that `react-dom` finds the frame profile's commit hook as it loads: a module run for
// its effect alone, before any other.
// oxlint-disable-next-line import/no-unassigned-import
import "./reactCommitHook";

import { lazy, type ReactElement, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App";
import { openDockDocument } from "./dock/dockDocuments";
import { savedInterfaceScale, setInterfaceScale } from "./dock/interfaceScale";
import { warmCanvas2d } from "./lib/canvasWarmUp";
import { watchStrokeProperties } from "./lib/strokes";
import { MainWindow } from "./mainWindow/MainWindow";
import { surfaceRoot } from "./surfaceRoot";
import { provideWholeTerrainField } from "./view/scenes/terrainScene";
import "@fontsource/b612/400.css";
import "@fontsource/b612/700.css";
import "@fontsource/b612-mono/400.css";
import "@fontsource/b612-mono/700.css";
// Dockview's own stylesheet before the client's, whose `.dock-theme` maps its variables onto the
// guide's tokens (plan W02, Design note 1).
import "dockview-react/dist/styles/dockview.css";
import "./styles.css";

const container = document.getElementById("root");
if (container === null) {
  throw new Error("missing #root element");
}

// The window's root (plan W01, Design note 13): a perf run, then a spike, then the main window's
// surface where the main process named it, else the development console's.
const root = surfaceRoot(window.hyperion);

if (root.kind === "main-window") {
  // The main window's document is the dock's first (plan W03, Design note 15), which takes its
  // strokes and its warmed canvas as each popout's does, and every setup the dock adds. It lasts as
  // long as the page does. Its root font size, every dock document's, is the interface scale main
  // read, awaited before the first render (plan W03, Design note 14).
  setInterfaceScale(await savedInterfaceScale(window.hyperion.dock));
  openDockDocument(document);
} else {
  // The SVG strokes' widths at the display's ratio, before the first render and on each change of
  // it, so that none is drawn under 2 device px (R07.T16.f). It lasts as long as the page does.
  watchStrokeProperties(document.documentElement);

  // The 2D canvases' GPU context made now, while the GPU process is idle, rather than at the first
  // map's paint, behind the engine's compiles (lane perf-page-long-tasks).
  warmCanvas2d(document);
}

// A `--descent-spike` launch draws the spike in place of the consoles (plan R05, T13.c). Its module
// loads only then, so that the consoles' bundle does not take its terrain and its atmosphere, whose
// reference Earth builds its ozone's curve of growth from the absorbers' cross-sections at load
// (plan R08, R08.T6.d).
const SpikeApp = lazy(async () => ({ default: (await import("./view/spike/SpikeApp")).SpikeApp }));

// A `--perf-run` launch draws its scene in place of the consoles (plan R12, R12.T4.c), its module
// loaded only then, as the spike's is.
const PerfApp = lazy(async () => ({ default: (await import("./view/perf/PerfApp")).PerfApp }));

// A `--terrain --whole` launch's field (plan R10, R10.T14.c), the native tool's file as the main
// process reads it, is provided before VIEW makes `TERRAIN TEST`'s scene on it; a field that cannot
// be had ends the run, naming why.
const viewsCheck = window.hyperion.viewsCheck;
if (viewsCheck?.launch.fixture === "terrain-test-whole") {
  try {
    provideWholeTerrainField(await viewsCheck.wholeField());
  } catch (error: unknown) {
    const reason = error instanceof Error ? error.message : String(error);
    console.error("views check: the whole body's field could not be had:", error);
    await viewsCheck.end({ status: "fail", reason });
  }
}

let element: ReactElement;
switch (root.kind) {
  case "perf":
    element = (
      <Suspense fallback={null}>
        <PerfApp perf={root.perf} graphics={window.hyperion.graphics} />
      </Suspense>
    );
    break;
  case "spike":
    element = (
      <Suspense fallback={null}>
        <SpikeApp
          spike={root.spike}
          graphics={window.hyperion.graphics}
          serverUrl={window.hyperion.serverUrl}
          geometry={window.hyperion.geometry}
        />
      </Suspense>
    );
    break;
  case "main-window":
    element = <MainWindow />;
    break;
  case "app":
    element = <App />;
    break;
}

createRoot(container).render(<StrictMode>{element}</StrictMode>);
