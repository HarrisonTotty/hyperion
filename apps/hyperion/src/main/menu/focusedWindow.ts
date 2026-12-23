/**
 * Which of the app's windows has the focus (plan W03, Design note 18), for File > Close Window:
 * the main window, a popout by its name, the development console, or none.
 *
 * @remarks
 * Pure: the windows are handed in and compared by identity, since `getFocusedWindow()` hands the
 * window itself and the main window and the console are held as windows, so that a test reads
 * them from stand-ins; a popout alone is looked up, by its ID, for its name. Main reads it at each
 * `browser-window-focus` and `browser-window-blur`, and at any window's `closed`, when it draws the
 * menu again.
 */

/** The window that has the focus, as the menu tells them apart. */
export type FocusedWindow =
  | { readonly kind: "main" }
  | {
      readonly kind: "popout";
      /** Its `window.open` name, by which main tracks it and the dock docks it back. */
      readonly name: string;
    }
  | { readonly kind: "dev-console" }
  | { readonly kind: "none" };

/** The app's windows `focusedWindowOf` tells apart. */
export interface AppWindows<W> {
  /** The main window, or `null` once it has closed. */
  readonly main: W | null;
  /** The development console's window while one stands, else `null`. */
  readonly devConsole: W | null;
  /** A tracked popout's name, or `undefined` for a window that is no popout (`PopoutWindows.nameOf`). */
  readonly popoutName: (window: W) => string | undefined;
}

/**
 * Which window `focused` is: the main window, a popout by its name, the development console, or
 * `none` where no window of the app has the focus, or one that is none of these (a check's).
 *
 * @param focused - `BrowserWindow.getFocusedWindow()`.
 */
export function focusedWindowOf<W>(focused: W | null, windows: AppWindows<W>): FocusedWindow {
  if (focused === null) {
    return { kind: "none" };
  }
  if (focused === windows.main) {
    return { kind: "main" };
  }
  if (focused === windows.devConsole) {
    return { kind: "dev-console" };
  }
  const name = windows.popoutName(focused);
  return name === undefined ? { kind: "none" } : { kind: "popout", name };
}

/** Whether two readings name the same window. */
export function sameFocusedWindow(a: FocusedWindow, b: FocusedWindow): boolean {
  return a.kind === b.kind && (a.kind !== "popout" || b.kind !== "popout" || a.name === b.name);
}

/**
 * Whether two readings draw the same menu: the same window, or the main window and none, on both
 * of which Close Window stands disabled, so that leaving the app and coming back to the main window
 * doesn't set the menu bar again on Windows and Linux (W01, Design note 11). A later item that tells
 * the two apart reads them here too.
 */
export function drawsAlike(a: FocusedWindow, b: FocusedWindow): boolean {
  return sameFocusedWindow(a, b) || (disablesClose(a) && disablesClose(b));
}

/** Whether Close Window stands disabled for `reading`: the main window's, or none's. */
function disablesClose(reading: FocusedWindow): boolean {
  return reading.kind === "main" || reading.kind === "none";
}
