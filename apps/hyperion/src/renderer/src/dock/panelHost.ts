/**
 * The host a dock panel is written against (plan W02, Design note 4; the brainstorm's "The panel
 * contract"): its own window and document, device-pixel ratio, rem, frames, visibility and size.
 *
 * @remarks
 * A panel can be moved into another window at any time, so it reads none of these from the global
 * `window` or `document`. Each is a {@link HostValue}: one snapshot kept until it changes, for
 * `useSyncExternalStore`, and listened for only while watched, its last watcher releasing the
 * listeners, so a host needs no disposal.
 */

import { useSyncExternalStore } from "react";

import type { PanelInstanceId } from "./catalogue";
import type { PanelStore } from "./panelState";

/** A value of the host's that a panel reads and watches. */
export interface HostValue<T> {
  /** The value now: the same object until it changes. */
  readonly get: () => T;
  /**
   * Calls `onChange` each time the value changes, until the returned function is called.
   *
   * @remarks
   * Its shape is `useSyncExternalStore`'s `subscribe`, and `get` its `getSnapshot`; neither reads
   * `this`, so both pass as they are.
   */
  readonly watch: (onChange: () => void) => () => void;
}

/** The window a panel stands in, and its document. */
export interface HostWindow {
  readonly window: Window;
  readonly document: Document;
  /** `main` in the main window, `popout` in a popout window (W03). */
  readonly kind: "main" | "popout";
}

/** A panel's laid-out size, CSS px. */
export interface PanelSize {
  readonly widthPx: number;
  readonly heightPx: number;
}

/**
 * What a dock panel is given of the window it stands in, each part following it into any window.
 *
 * @remarks
 * The panel contract (the brainstorm's "The panel contract"; plan W03, Design note 16): a panel
 * can be moved into a popout at any time, so its code reads its window from here and never from
 * the opener's globals.
 *
 * - Its window and document are `window`'s, its frames `requestFrame`'s, its device-pixel ratio,
 *   rem and size `devicePixelRatio`, `remPx` and `size`, each watched for changes.
 * - Listeners go on `window.get().document` and its window, and portals and overlays into that
 *   document; focus, key handling and pointer capture follow it. Frame times count from that
 *   window's own `performance`.
 * - An object of a popout belongs to its own realm, so no `instanceof` tests it against the
 *   opener's `HTMLElement` or `Event`: it is tested by its members. An observer follows its maker's
 *   window, so a `ResizeObserver` or `IntersectionObserver` is that window's.
 * - `lib/useElementSize` and `lib/strokes`' `useStrokeMetrics` are bound to the opener's window:
 *   a panel reads `size`, `remPx` and `devicePixelRatio` here.
 * - Its state lives in its {@link PanelProps.store}, outside its component.
 *
 * `.oxlintrc.json`'s override holds `dock/panels/**`, tests aside, to it: the opener's globals are
 * `no-restricted-globals` there (a type-only reference such as `useState<HTMLElement | null>`
 * passes), and the two bound helpers `no-restricted-imports` (a type-only import passes). A helper
 * bound to the opener that a panel comes to import needs its line there.
 */
export interface PanelHost {
  /** The panel's window, rebound when the panel moves to another. */
  readonly window: HostValue<HostWindow>;
  /** Device px in one CSS px, its window's, which changes as that window moves between displays. */
  readonly devicePixelRatio: HostValue<number>;
  /**
   * CSS px in one rem in the panel's document, the root's computed font size: the interface scale
   * (Decision 9), which changes it with no `resize`.
   */
  readonly remPx: HostValue<number>;
  /** Whether the panel is shown and the active tab of its group. */
  readonly visible: HostValue<boolean>;
  /** Whether the layout is locked: Lock View's `ViewLock`, which the dock feeds (plan W04). */
  readonly locked: HostValue<boolean>;
  /** The panel's size, or `null` before it is laid out or while it has no area. */
  readonly size: HostValue<PanelSize | null>;
  /**
   * Calls `callback` at the next animation frame of the panel's own window, with that frame's
   * time, ms; a frame pending when the panel moves is taken to its new window.
   *
   * @returns Its cancellation, which does nothing once the frame has run.
   */
  requestFrame(callback: (timeMs: number) => void): () => void;
}

/** What a dock panel's component is given. */
export interface PanelProps {
  /** Its instance ID: the panel's own for the first copy, `<panel id>:<n>` for a further one. */
  readonly instance: PanelInstanceId;
  /** Its copy's number, 1 for the first. */
  readonly copy: number;
  readonly host: PanelHost;
  /** This instance's state, which outlives the component (Design note 5). */
  readonly store: PanelStore;
}

/** A removable listener, as Dockview's events give one. */
export interface HostDisposable {
  dispose(): void;
}

/** An event in Dockview's form: registering a listener gives its removal. */
export type HostEvent<E> = (listener: (event: E) => void) => HostDisposable;

/**
 * The part of a panel's Dockview API (`DockviewPanelApi`, 8.11.1) the host reads, so that a test
 * can give a fake.
 */
export interface HostSource {
  /** The window the panel's group stands in: a popout's, or the opener's. */
  getWindow(): Window;
  /** Where its group stands: the grid's, a floating or an edge group stand in the opener too. */
  readonly location: { readonly type: "grid" | "floating" | "popout" | "edge" };
  readonly onDidLocationChange: HostEvent<unknown>;
  readonly isVisible: boolean;
  readonly onDidVisibilityChange: HostEvent<{ readonly isVisible: boolean }>;
  /** CSS px. */
  readonly width: number;
  /** CSS px. */
  readonly height: number;
  readonly onDidDimensionsChange: HostEvent<{ readonly width: number; readonly height: number }>;
}

/** What the dock feeds every host from outside the panel's own API. */
export interface HostFeeds {
  /** The layout's lock: `MainWindow`'s `ViewLock`, or the dock's own where none is given (W04). */
  readonly locked: HostValue<boolean>;
}

/** Reads a host value in a component, re-rendering it each time the value changes. */
export function useHostValue<T>(value: HostValue<T>): T {
  return useSyncExternalStore(value.watch, value.get);
}

/** A {@link HostValue} that never changes. */
export function fixedValue<T>(value: T): HostValue<T> {
  return {
    get: () => value,
    watch: () => () => undefined,
  };
}

/**
 * A {@link HostValue} over a source read by `read` and heard by `listen`, which it calls on its
 * first watch and whose release it calls at its last.
 *
 * @param same - Whether two reads are the same value, so that an unchanged one keeps its snapshot.
 */
function watchedValue<T>(
  read: () => T,
  listen: (changed: () => void) => () => void,
  same: (a: T, b: T) => boolean,
): HostValue<T> {
  let snapshot = read();
  const watchers = new Set<() => void>();
  let release: (() => void) | null = null;
  const refresh = (): boolean => {
    const next = read();
    if (same(snapshot, next)) {
      return false;
    }
    snapshot = next;
    return true;
  };
  const changed = (): void => {
    if (refresh()) {
      for (const watcher of watchers) {
        watcher();
      }
    }
  };
  return {
    get: () => {
      // Unwatched, no listener keeps the snapshot current, so each read checks the source.
      if (release === null) {
        refresh();
      }
      return snapshot;
    },
    watch: (onChange) => {
      // A fresh function for each watch, so that one watcher given twice is released twice.
      const watcher = (): void => {
        onChange();
      };
      if (watchers.size === 0) {
        refresh();
        release = listen(changed);
      }
      watchers.add(watcher);
      return () => {
        if (watchers.delete(watcher) && watchers.size === 0) {
          release?.();
          release = null;
        }
      };
    },
  };
}

function sameWindow(a: HostWindow, b: HostWindow): boolean {
  return a.window === b.window && a.document === b.document && a.kind === b.kind;
}

function sameSize(a: PanelSize | null, b: PanelSize | null): boolean {
  return a === null || b === null ? a === b : a.widthPx === b.widthPx && a.heightPx === b.heightPx;
}

// CSS's `medium`, the root font size a document has with none set.
const DEFAULT_REM_PX = 16;

function rootRemPx(host: HostWindow): number {
  const remPx = Number.parseFloat(
    host.window.getComputedStyle(host.document.documentElement).fontSize,
  );
  return Number.isFinite(remPx) && remPx > 0 ? remPx : DEFAULT_REM_PX;
}

/**
 * Hears a change of `win`'s device-pixel ratio: a `matchMedia` query for the ratio in force fires
 * once when the ratio leaves it, so each change arms one for the new ratio, as `lib/strokes.ts`
 * does for the main document.
 */
function listenRatio(win: Window, changed: () => void): () => void {
  let disarm: (() => void) | null = null;
  const arm = (): void => {
    const list = win.matchMedia(`(resolution: ${String(win.devicePixelRatio)}dppx)`);
    const left = (): void => {
      list.removeEventListener("change", left);
      arm();
      changed();
    };
    list.addEventListener("change", left);
    disarm = () => {
      list.removeEventListener("change", left);
    };
  };
  arm();
  return () => {
    disarm?.();
  };
}

/**
 * Hears a change of the root's inline style in `host`'s document, where the interface scale sets
 * the root font size, by an observer of that document's own realm, which a closed window's lacks.
 */
function listenRootStyle(host: HostWindow, changed: () => void): () => void {
  const realm = host.document.defaultView;
  if (realm === null) {
    return () => undefined;
  }
  const observer = new realm.MutationObserver(changed);
  observer.observe(host.document.documentElement, {
    attributes: true,
    attributeFilter: ["style"],
  });
  return () => {
    observer.disconnect();
  };
}

/** Listens on the host's window by `listen`, moving the listener whenever the window changes. */
function onHostWindow(
  windowValue: HostValue<HostWindow>,
  listen: (host: HostWindow, changed: () => void) => () => void,
  changed: () => void,
): () => void {
  let release = listen(windowValue.get(), changed);
  const unwatch = windowValue.watch(() => {
    release();
    release = listen(windowValue.get(), changed);
    changed();
  });
  return () => {
    unwatch();
    release();
  };
}

function listenTo(event: HostEvent<unknown>, changed: () => void): () => void {
  const disposable = event(() => {
    changed();
  });
  return () => {
    disposable.dispose();
  };
}

/** The window kind a group's location stands in: a popout's own, else the opener's. */
function windowKind(location: HostSource["location"]["type"]): HostWindow["kind"] {
  let kind: HostWindow["kind"];
  switch (location) {
    case "popout":
      kind = "popout";
      break;
    case "grid":
    case "floating":
    case "edge":
      kind = "main";
      break;
  }
  return kind;
}

interface PendingFrame {
  readonly callback: (timeMs: number) => void;
  window: Window;
  handle: number;
}

/**
 * Makes a panel's host over its Dockview API.
 *
 * @remarks
 * The host reads `source` live, for as long as the panel stands, and needs no disposal: each value
 * lets its listeners go with its last watcher, and the frames' watch of the window goes with the
 * last frame pending.
 */
export function createPanelHost(source: HostSource, feeds: HostFeeds): PanelHost {
  const readWindow = (): HostWindow => {
    const window = source.getWindow();
    return {
      window,
      document: window.document,
      kind: windowKind(source.location.type),
    };
  };
  const windowValue = watchedValue(
    readWindow,
    (changed) => listenTo(source.onDidLocationChange, changed),
    sameWindow,
  );
  const devicePixelRatio = watchedValue(
    () => windowValue.get().window.devicePixelRatio,
    (changed) => onHostWindow(windowValue, (host, c) => listenRatio(host.window, c), changed),
    Object.is,
  );
  const remPx = watchedValue(
    () => rootRemPx(windowValue.get()),
    (changed) => onHostWindow(windowValue, listenRootStyle, changed),
    Object.is,
  );
  const visible = watchedValue(
    () => source.isVisible,
    (changed) => listenTo(source.onDidVisibilityChange, changed),
    Object.is,
  );
  const size = watchedValue(
    (): PanelSize | null =>
      source.width > 0 && source.height > 0
        ? { widthPx: source.width, heightPx: source.height }
        : null,
    (changed) => listenTo(source.onDidDimensionsChange, changed),
    sameSize,
  );

  const pending = new Set<PendingFrame>();
  let unwatchWindow: (() => void) | null = null;
  const releaseIfIdle = (): void => {
    if (pending.size === 0) {
      unwatchWindow?.();
      unwatchWindow = null;
    }
  };
  const schedule = (frame: PendingFrame): void => {
    frame.window = windowValue.get().window;
    frame.handle = frame.window.requestAnimationFrame((timeMs) => {
      pending.delete(frame);
      try {
        frame.callback(timeMs);
      } finally {
        // After the callback, so that a panel asking its next frame there keeps the watch.
        releaseIfIdle();
      }
    });
  };
  const movePending = (): void => {
    const now = windowValue.get().window;
    for (const frame of pending) {
      if (frame.window !== now) {
        frame.window.cancelAnimationFrame(frame.handle);
        schedule(frame);
      }
    }
  };

  return {
    window: windowValue,
    devicePixelRatio,
    remPx,
    visible,
    locked: feeds.locked,
    size,
    requestFrame: (callback) => {
      // Asked from a frame's own callback, the watch is still held, its release coming after.
      unwatchWindow ??= windowValue.watch(movePending);
      const frame: PendingFrame = { callback, window: windowValue.get().window, handle: 0 };
      pending.add(frame);
      schedule(frame);
      return () => {
        if (pending.delete(frame)) {
          frame.window.cancelAnimationFrame(frame.handle);
          releaseIfIdle();
        }
      };
    },
  };
}
