/**
 * Every dock document (plan W03, Design note 15): the main window's document and each popout's,
 * each running every setup the dock's parts add, from its opening to its closing.
 *
 * @remarks
 * Each document first takes its SVG strokes at its own window's ratio and warms its 2D canvas,
 * then runs every setup added, in the order added: W02's keys (the `Dock`'s), and W03's, W04's and
 * W05's own. The main window's document opens as the page starts (`main.tsx`), and a popout's when
 * Dockview tells its group once its window has loaded (`watchPopouts`). Dockview copies the
 * opener's stylesheets into a popout at its load alone, and not the root's inline style, so the
 * strokes are set on each document's root here, and every stylesheet loads at startup.
 */

import { warmCanvas2d } from "../lib/canvasWarmUp";
import { watchStrokeProperties } from "../lib/strokes";

/** A setup each open dock document runs: it starts what the document needs, and returns its end. */
export type DockDocumentSetup = (document: Document) => () => void;

/** What every dock document runs before the setups added: its strokes and its warmed canvas. */
const OWN_SETUPS: ReadonlyArray<DockDocumentSetup> = [
  (document) => watchStrokeProperties(document.documentElement),
  (document) => {
    warmCanvas2d(document);
    return () => undefined;
  },
];

/** The setups added, in the order added. */
const setups = new Set<DockDocumentSetup>();

/** Each open dock document, with each setup's end there, by setup. */
const openDocuments = new Map<Document, Map<DockDocumentSetup, () => void>>();

/**
 * Runs `setup` on every open dock document, and on each that opens later, until the returned
 * function is called, which ends it on each.
 *
 * @remarks
 * A setup added again while it stands runs once, and the second add's end does nothing: the first's
 * ends it.
 */
export function addDockDocumentSetup(setup: DockDocumentSetup): () => void {
  if (setups.has(setup)) {
    return () => undefined;
  }
  setups.add(setup);
  for (const [document, running] of openDocuments) {
    running.set(setup, setup(document));
  }
  return () => {
    setups.delete(setup);
    for (const running of openDocuments.values()) {
      running.get(setup)?.();
      running.delete(setup);
    }
  };
}

/**
 * Opens `document` as a dock document: it runs the dock's own setups and every setup added, now and
 * as each is added, until the returned function is called, which ends each there, the last first.
 *
 * @remarks
 * A document already open isn't opened again: the returned function then does nothing.
 */
export function openDockDocument(document: Document): () => void {
  if (openDocuments.has(document)) {
    return () => undefined;
  }
  const own = OWN_SETUPS.map((setup) => setup(document));
  const running = new Map<DockDocumentSetup, () => void>();
  openDocuments.set(document, running);
  for (const setup of setups) {
    running.set(setup, setup(document));
  }
  return () => {
    if (openDocuments.get(document) !== running) {
      return;
    }
    openDocuments.delete(document);
    for (const end of [...own, ...running.values()].toReversed()) {
      end();
    }
  };
}
