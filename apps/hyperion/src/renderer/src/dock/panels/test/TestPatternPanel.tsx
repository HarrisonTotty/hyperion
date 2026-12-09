import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

import { formatNumber } from "../../../lib/format";
import type { HostWindow, PanelProps } from "../../panelHost";
import { useHostValue } from "../../panelHost";
import { PanelStateKey, usePanelState } from "../../panelState";

/** The keys `KEYS` shows, the latest last. */
const KEYS_SHOWN = 8;

/** The last keys typed in the panel, kept in its store so that a move or a hide keeps them. */
const TYPED_KEYS = new PanelStateKey<ReadonlyArray<string>>("typed keys", []);

/** Where the focus is, as `FOCUS` reads it. */
type FocusPlace = "IN PANEL" | "IN WINDOW" | "NOT IN WINDOW";

/**
 * Whether both B612 faces draw `codePoint` as a visible glyph: printable ASCII and Latin-1's upper
 * half (the guide's Typography), less the no-break space and the soft hyphen, which draw nothing.
 */
function drawn(codePoint: number): boolean {
  return (
    (codePoint >= 0x21 && codePoint <= 0x7e) ||
    (codePoint >= 0xa1 && codePoint <= 0xff && codePoint !== 0xad)
  );
}

/**
 * A key as `KEYS` shows it: its `key` value, `Space` for the space bar, and each code point the
 * B612 faces don't draw as `U+XXXX` (`U+0142`), so that no fallback glyph, and no gap, stands for a
 * key; a key of several code points keeps them together.
 */
function keyName(key: string): string {
  if (key === " ") {
    return "Space";
  }
  return Array.from(key, (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return drawn(codePoint)
      ? character
      : `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
  }).join("");
}

function focusPlace(host: HostWindow, root: HTMLElement | null): FocusPlace {
  if (!host.document.hasFocus()) {
    return "NOT IN WINDOW";
  }
  return root !== null && root.contains(host.document.activeElement) ? "IN PANEL" : "IN WINDOW";
}

/** Where the focus is, heard on the host's own document and window. */
function useFocusPlace(host: HostWindow, root: HTMLElement | null): FocusPlace {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      host.document.addEventListener("focusin", onChange);
      host.document.addEventListener("focusout", onChange);
      host.window.addEventListener("focus", onChange);
      host.window.addEventListener("blur", onChange);
      return () => {
        host.document.removeEventListener("focusin", onChange);
        host.document.removeEventListener("focusout", onChange);
        host.window.removeEventListener("focus", onChange);
        host.window.removeEventListener("blur", onChange);
      };
    },
    [host],
  );
  return useSyncExternalStore(subscribe, () => focusPlace(host, root));
}

/** Whether `value` takes listeners, read by its members, since TypeScript's `Screen` takes none. */
function isEventTarget(value: object): value is EventTarget {
  return (
    "addEventListener" in value &&
    typeof value.addEventListener === "function" &&
    "removeEventListener" in value &&
    typeof value.removeEventListener === "function"
  );
}

/** The host window's display, `W × H px`, as `DISPLAY` reads it. */
function displayReading(host: HostWindow): string {
  const { width, height } = host.window.screen;
  return `${formatNumber(width, 0)} × ${formatNumber(height, 0)} px`;
}

/**
 * The host window's display, heard on that window's `screen` and its `resize`.
 *
 * @remarks
 * Chromium fires `change` at a window's `screen` as its attributes change, as when the window moves
 * to another display (the Window Management API's `Screen.onchange`); TypeScript's DOM types don't
 * make `Screen` an event target, so it is listened to where it is one.
 */
function useDisplayReading(host: HostWindow): string {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const screen = host.window.screen;
      host.window.addEventListener("resize", onChange);
      if (isEventTarget(screen)) {
        screen.addEventListener("change", onChange);
      }
      return () => {
        host.window.removeEventListener("resize", onChange);
        if (isEventTarget(screen)) {
          screen.removeEventListener("change", onChange);
        }
      };
    },
    [host],
  );
  return useSyncExternalStore(subscribe, () => displayReading(host));
}

/**
 * `TEST PATTERN`, a development panel that shows what its host gives it, in whichever window it
 * stands, and echoes the keys typed in it (the brainstorm's "Where today's displays go").
 *
 * @remarks
 * It reads nothing from the global `window` or `document`: everything is its host's, so that it
 * checks the panel contract in every window.
 */
export function TestPatternPanel({ host, store }: PanelProps) {
  const hostWindow = useHostValue(host.window);
  const devicePixelRatio = useHostValue(host.devicePixelRatio);
  const remPx = useHostValue(host.remPx);
  const size = useHostValue(host.size);
  const [keys] = usePanelState(store, TYPED_KEYS);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const focus = useFocusPlace(hostWindow, root);
  const display = useDisplayReading(hostWindow);

  useEffect(() => {
    if (root === null) {
      return undefined;
    }
    const document = hostWindow.document;
    const typed = (event: KeyboardEvent): void => {
      if (event.composedPath().includes(root)) {
        store.write(TYPED_KEYS, [...store.read(TYPED_KEYS), keyName(event.key)].slice(-KEYS_SHOWN));
      }
    };
    document.addEventListener("keydown", typed);
    return () => {
      document.removeEventListener("keydown", typed);
    };
  }, [hostWindow, root, store]);

  return (
    <section
      ref={setRoot}
      className="test-pattern"
      aria-label="Test pattern"
      // The panel echoes the keys typed in it and holds nothing focusable, so it takes the focus
      // itself (WCAG 2.1.1); the rule allows tabIndex on interactive roles only.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
    >
      <dl className="readout">
        <dt>WINDOW</dt>
        <dd>
          <output>{hostWindow.kind === "main" ? "MAIN" : "POPOUT"}</output>
        </dd>
        <dt>DISPLAY</dt>
        <dd>
          <output>{display}</output>
        </dd>
        <dt>PIXEL RATIO</dt>
        <dd>
          <output>{formatNumber(devicePixelRatio, 5)}</output>
        </dd>
        <dt>REM</dt>
        <dd>
          <output>{`${formatNumber(remPx, 2)} px`}</output>
        </dd>
        <dt>SIZE</dt>
        {size === null ? (
          <dd className="readout__missing">—</dd>
        ) : (
          <dd>
            {/* Not announced: it changes at the frame rate while a splitter is dragged. */}
            <output aria-live="off">
              {`${formatNumber(size.widthPx, 0)} × ${formatNumber(size.heightPx, 0)} px`}
            </output>
          </dd>
        )}
        <dt>FOCUS</dt>
        <dd>
          <output>{focus}</output>
        </dd>
        <dt>KEYS</dt>
        {keys.length === 0 ? (
          <dd className="readout__missing">—</dd>
        ) : (
          <dd>
            <output>{keys.join(" ")}</output>
          </dd>
        )}
      </dl>
    </section>
  );
}
