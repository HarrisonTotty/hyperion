import type { HostValue, HostWindow, PanelHost, PanelSize } from "../dock/panelHost";

/** What a fake host reads at its start; each part may be set later. */
export interface FakeHostState {
  readonly window: HostWindow;
  readonly devicePixelRatio: number;
  readonly remPx: number;
  readonly visible: boolean;
  readonly locked: boolean;
  readonly size: PanelSize | null;
}

/** A {@link PanelHost} whose values a test sets, and whose frames it runs. */
export interface FakePanelHost {
  readonly host: PanelHost;
  setWindow(window: HostWindow): void;
  setDevicePixelRatio(ratio: number): void;
  setRemPx(remPx: number): void;
  setVisible(visible: boolean): void;
  setLocked(locked: boolean): void;
  setSize(size: PanelSize | null): void;
  /**
   * Runs every frame requested so far at `timeMs`; one requested while they run waits for the
   * next call.
   *
   * @returns How many ran.
   */
  runFrames(timeMs: number): number;
  /** The frames requested and neither run nor cancelled. */
  pendingFrames(): number;
}

interface SettableValue<T> extends HostValue<T> {
  readonly set: (value: T) => void;
}

function settableValue<T>(initial: T): SettableValue<T> {
  let value = initial;
  const watchers = new Set<() => void>();
  return {
    get: () => value,
    watch: (onChange) => {
      const watcher = (): void => {
        onChange();
      };
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    set: (next) => {
      if (!Object.is(value, next)) {
        value = next;
        for (const watcher of watchers) {
          watcher();
        }
      }
    },
  };
}

/**
 * A fake panel host: by default in the test's own window, at a ratio of 1 and 16 px to the rem,
 * visible, unlocked and not yet laid out.
 */
export function fakePanelHost(initial: Partial<FakeHostState> = {}): FakePanelHost {
  const window = settableValue<HostWindow>(
    initial.window ?? { window: globalThis.window, document, kind: "main" },
  );
  const devicePixelRatio = settableValue(initial.devicePixelRatio ?? 1);
  const remPx = settableValue(initial.remPx ?? 16);
  const visible = settableValue(initial.visible ?? true);
  const locked = settableValue(initial.locked ?? false);
  const size = settableValue(initial.size ?? null);
  const frames = new Map<number, (timeMs: number) => void>();
  let nextHandle = 1;
  return {
    host: {
      window,
      devicePixelRatio,
      remPx,
      visible,
      locked,
      size,
      requestFrame: (callback) => {
        const handle = nextHandle;
        nextHandle += 1;
        frames.set(handle, callback);
        return () => {
          frames.delete(handle);
        };
      },
    },
    setWindow: window.set,
    setDevicePixelRatio: devicePixelRatio.set,
    setRemPx: remPx.set,
    setVisible: visible.set,
    setLocked: locked.set,
    setSize: size.set,
    runFrames(timeMs) {
      const due = [...frames.values()];
      frames.clear();
      for (const callback of due) {
        callback(timeMs);
      }
      return due.length;
    },
    pendingFrames: () => frames.size,
  };
}
