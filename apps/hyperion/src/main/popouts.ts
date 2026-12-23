/**
 * The popout windows in main (plan W03, Design notes 2 to 5): which of the main window's
 * `window.open` calls opens one, its options, and the OS windows main tracks by name.
 *
 * @remarks
 * Dockview opens a popout with `window.open(url, name, features)`: the popout page, a name of its
 * dock's counter, a hyphen and a group's UUID, and the box it saved, its frame's top left and its
 * content's size. Main allows that and nothing else: a web link goes to the browser, every other
 * request is denied. A popout runs no script of its own, so every call to main still comes from the
 * main window's top frame. Electron is reached through narrow interfaces, as `profileLaunch.ts`
 * reaches it, so that all of it is tested on fakes.
 */

import type { BrowserWindowConstructorOptions, HandlerDetails } from "electron";

import type { PopoutReport, ScreenBox } from "../preload/api";
import type { PageEntry } from "./appScheme";
import { pageOf } from "./ipcSender";
import {
  externalLinksOnly,
  type GuardedContents,
  isSafeExternalUrl,
  isSameDocument,
} from "./navigation";
import { raiseWindow } from "./profileLaunch";
import { clampOntoDisplays, type DipRect, type DisplayArea } from "./windowBounds";

/** The popout page's entry, which `pageUrl` turns into the URL a popout must ask for. */
export const POPOUT_PAGE: PageEntry = "popout";

/** The largest side a box may take, DIP: Chromium's largest window. */
const MAX_BOX_DIP = 16_384;

/** Dockview's popout name: its dock's counter, a hyphen, and a group ID, `crypto.randomUUID()`'s. */
const POPOUT_NAME = /^\d+-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/**
 * Whether `name`, a `window.open` target, is the form of Dockview's popout name (Design note 2):
 * its dock's page-wide counter, which no option sets, a hyphen and a group's UUID.
 */
export function isPopoutName(name: string): boolean {
  return POPOUT_NAME.test(name);
}

/** A finite number of `value`'s member `key`, or `null`. */
function finiteMember(value: object, key: string): number | null {
  const member: unknown = Reflect.get(value, key);
  return typeof member === "number" && Number.isFinite(member) ? member : null;
}

/**
 * A box from `unknown`: its four members finite, its size positive and at most 16,384 DIP, else
 * `null`. The renderer's boxes arrive through it, W05's among them.
 */
export function parseScreenBox(value: unknown): ScreenBox | null {
  if (typeof value !== "object" || value === null) {
    return null;
  }
  const left = finiteMember(value, "left");
  const top = finiteMember(value, "top");
  const width = finiteMember(value, "width");
  const height = finiteMember(value, "height");
  if (left === null || top === null || width === null || height === null) {
    return null;
  }
  if (width <= 0 || height <= 0 || width > MAX_BOX_DIP || height > MAX_BOX_DIP) {
    return null;
  }
  return { left, top, width, height };
}

/** The four features a popout's request may carry: its box, as Dockview 8.11.1 writes it. */
const BOX_FEATURES = ["top", "left", "width", "height"] as const;

/** One of {@link BOX_FEATURES}. */
type BoxFeature = (typeof BOX_FEATURES)[number];

/** A number as JavaScript writes one, Dockview's `${value}` of a float: `-12`, `0.5`, `1e-7`. */
const DECIMAL = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:e[-+]?\d+)?$/u;

function isBoxFeature(key: string): key is BoxFeature {
  return BOX_FEATURES.some((each) => each === key);
}

/**
 * The box a `window.open` features string asks for, or `null` unless the string is exactly
 * `top`, `left`, `width` and `height`, each once, each `key=number`, as Dockview writes it
 * (`top=…,left=…,width=…,height=…`).
 *
 * @remarks
 * Electron turns every other feature into a window option (`show=no`, `opacity=0`,
 * `minWidth=5000`), so a request that names one, or repeats one, is refused whole rather than
 * read in part: the page chooses its box and nothing else.
 */
function featuresBox(features: string): ScreenBox | null {
  const values = new Map<BoxFeature, number>();
  for (const part of features.split(",")) {
    const match = /^([a-z]+)=(.*)$/u.exec(part);
    const key = match?.[1];
    const value = match?.[2];
    if (
      key === undefined ||
      value === undefined ||
      !isBoxFeature(key) ||
      values.has(key) ||
      !DECIMAL.test(value)
    ) {
      return null;
    }
    values.set(key, Number(value));
  }
  if (values.size !== BOX_FEATURES.length) {
    return null;
  }
  return parseScreenBox({
    left: values.get("left"),
    top: values.get("top"),
    width: values.get("width"),
    height: values.get("height"),
  });
}

/** What the main window's window-open handler reads of a request. */
export type OpenDetails = Pick<HandlerDetails, "url" | "frameName" | "features">;

/** What a popout's decision and its clamp read of the launch and the desktop, at the request. */
export interface PopoutContext {
  /** `pageUrl("popout")`. */
  readonly popoutUrl: string;
  readonly displays: ReadonlyArray<DisplayArea>;
  readonly primaryId: number;
}

/** How the main window answers a `window.open`. */
export type OpenDecision =
  | { readonly kind: "popout"; readonly options: BrowserWindowConstructorOptions }
  | { readonly kind: "external"; readonly url: string }
  | { readonly kind: "deny" };

/** `box` put onto the connected displays (Design note 4), as W01's clamp puts the main window. */
function clampBox(box: DipRect, context: Pick<PopoutContext, "displays" | "primaryId">): DipRect {
  return clampOntoDisplays(box, null, context.displays, context.primaryId);
}

/**
 * A popout's options (Design note 3): its box clamped, its content that size, the console's
 * background, the menu bar hidden, and the opener's sandbox, isolation and Node integration with no
 * preload and no background throttling; every other option a page could choose pinned.
 *
 * @remarks
 * Electron maps a size to the frame unless `useContentSize` is set, while Dockview saves the
 * content's, so a popout would shrink by its frame at each restart. A sandbox unlike the opener's
 * would put the popout in a process of its own, where `window.open` returns `null`. No `parent`,
 * since a child window stays above its parent.
 *
 * Electron spreads these over the options it parses from the request's features, so each window
 * option a features string can name is set here too, behind {@link featuresBox}'s refusal of any
 * feature but the box: shown, framed, opaque, focusable, in the task bar, closable, movable and
 * resizable, never above other windows or in kiosk mode, with no minimum or maximum of the page's.
 * `fullscreen` alone is left unset, since an explicit `false` hides the full-screen button on
 * macOS; `fullscreenable` keeps it.
 */
function popoutOptions(box: ScreenBox, context: PopoutContext): BrowserWindowConstructorOptions {
  const clamped = clampBox(
    { x: box.left, y: box.top, width: box.width, height: box.height },
    context,
  );
  return {
    x: clamped.x,
    y: clamped.y,
    width: clamped.width,
    height: clamped.height,
    useContentSize: true,
    backgroundColor: "#05080d",
    autoHideMenuBar: true,
    show: true,
    frame: true,
    transparent: false,
    opacity: 1,
    focusable: true,
    alwaysOnTop: false,
    kiosk: false,
    skipTaskbar: false,
    closable: true,
    movable: true,
    resizable: true,
    minimizable: true,
    maximizable: true,
    fullscreenable: true,
    enableLargerThanScreen: false,
    minWidth: 0,
    minHeight: 0,
    maxWidth: MAX_BOX_DIP,
    maxHeight: MAX_BOX_DIP,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      webSecurity: true,
      javascript: true,
      backgroundThrottling: false,
    },
  };
}

/**
 * How the main window answers a `window.open` (Design note 2): a popout where the URL is the popout
 * page (a fragment aside), the name a popout's and the features its box alone; the browser for a
 * web link; else a denial.
 *
 * @remarks
 * Any request for the popout page that fails, under another name, with a query or with another
 * feature, is denied, never handed to the browser, though the dev server serves it over `http:`.
 */
export function popoutOpenDecision(details: OpenDetails, context: PopoutContext): OpenDecision {
  if (pageOf(details.url) === pageOf(context.popoutUrl)) {
    // As the popout's will-navigate guard compares it, so that no allowed window's first load is
    // blocked: a fragment may differ, a query may not.
    const box =
      isSameDocument(details.url, context.popoutUrl) && isPopoutName(details.frameName)
        ? featuresBox(details.features)
        : null;
    return box === null
      ? { kind: "deny" }
      : { kind: "popout", options: popoutOptions(box, context) };
  }
  if (isSafeExternalUrl(details.url)) {
    return { kind: "external", url: details.url };
  }
  return { kind: "deny" };
}

/** Electron's answer to a `window.open`: `setWindowOpenHandler`'s response. */
export type OpenAnswer =
  | { readonly action: "deny" }
  | {
      readonly action: "allow";
      readonly overrideBrowserWindowOptions: BrowserWindowConstructorOptions;
    };

/**
 * Electron's answer to `decision`: a popout allowed with its options; a web link handed to the
 * browser through `openExternal` by {@link externalLinksOnly}, which checks it again, and the window
 * denied; anything else denied and logged.
 */
export function openAnswer(
  decision: OpenDecision,
  details: Pick<OpenDetails, "url" | "frameName">,
  openExternal: (url: string) => Promise<void>,
): OpenAnswer {
  let answer: OpenAnswer;
  switch (decision.kind) {
    case "popout":
      answer = { action: "allow", overrideBrowserWindowOptions: decision.options };
      break;
    case "external":
      answer = externalLinksOnly(openExternal)({ url: decision.url });
      break;
    case "deny":
      console.warn(`blocked window.open of ${details.url} under "${details.frameName}"`);
      answer = { action: "deny" };
      break;
  }
  return answer;
}

/** The part of a window's `webContents` that zoom is held on. */
export interface ZoomedContents {
  setZoomMode(mode: "default" | "disabled"): void;
}

/**
 * Holds a window's zoom at 100% (Design note 5): its webContents ignores every zoom change, so
 * another same-origin window's zoom, the development console's, can't reach it.
 */
export function holdZoom(contents: ZoomedContents): void {
  contents.setZoomMode("disabled");
}

/**
 * Takes the hold again after a load of the page (plan W03, W03.T4's validation): a reload drops it
 * (View > Developer > Reload, the dev server's full reloads), and `disabled` again changes nothing,
 * since the mode reads unchanged, so it goes through `default`.
 */
export function holdZoomAgain(contents: ZoomedContents): void {
  contents.setZoomMode("default");
  contents.setZoomMode("disabled");
}

/**
 * The part of a popout's `webContents` the tracker reaches, which Electron's `WebContents` meets:
 * no `getURL`, since a popout is held to the popout page itself.
 */
export interface TrackedContents
  extends ZoomedContents, Pick<GuardedContents, "setWindowOpenHandler" | "on"> {
  setBackgroundThrottling(allowed: boolean): void;
}

/**
 * The `BrowserWindow` calls the tracker makes, which a popout's `BrowserWindow` meets (T1's, T2's
 * and T6's, and plan W04's lock, W04.T4).
 */
export interface TrackedWindow {
  /** The window's identity, by which `closed` forgets it. */
  readonly id: number;
  readonly webContents: TrackedContents;
  getBounds(): DipRect;
  setBounds(bounds: DipRect): void;
  /** Its outer size, DIP: `[width, height]`. */
  getSize(): number[];
  /** Its content's size, DIP: `[width, height]`. */
  getContentSize(): number[];
  /** Bounds its outer size from below, DIP. */
  setMinimumSize(width: number, height: number): void;
  /** Whether the user can move it: the lock's, on macOS and Windows. */
  setMovable(movable: boolean): void;
  /** Whether the user can resize it: the lock's, on macOS and Windows. */
  setResizable(resizable: boolean): void;
  /** Whether the user can close it: the lock's, on macOS and Windows. */
  setClosable(closable: boolean): void;
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
  close(): void;
  once(event: "closed", listener: () => void): unknown;
}

/**
 * Whether the lock holds a popout's OS window on `platform`: on macOS and Windows, never on Linux
 * (plan W04, Design note 11).
 */
function holdsWindows(platform: NodeJS.Platform): boolean {
  return platform === "darwin" || platform === "win32";
}

/**
 * The lock's three user calls on a popout's OS window (plan W04, Design note 9): on macOS and
 * Windows, not movable, resizable or closable while locked, and each back as it unlocks; on Linux,
 * none.
 *
 * @remarks
 * On Linux it touches no window property. `setMovable` and `setClosable` do nothing there, and
 * `setResizable(false)` pins the window's minimum and maximum to its size, which GNOME's mutter then
 * refuses full screen, which the lock must leave (Design note 11). So there the window manager can
 * still move, resize and close a locked popout: Dockview's lock holds inside it, its close docks
 * the panels back, and the lock stays set.
 */
export function applyPopoutLock(
  window: Pick<TrackedWindow, "setMovable" | "setResizable" | "setClosable">,
  locked: boolean,
  platform: NodeJS.Platform,
): void {
  if (!holdsWindows(platform)) {
    return;
  }
  window.setMovable(!locked);
  window.setResizable(!locked);
  window.setClosable(!locked);
}

/** What {@link PopoutWindows} is given. */
export interface PopoutWindowsDeps {
  /** The popout page and the desktop now: read at each window it tracks. */
  readonly context: () => PopoutContext;
  /** `shell.openExternal`, for a popout's web links. */
  readonly openExternal: (url: string) => Promise<void>;
  /** The OS, which decides whether the lock holds a popout's window (plan W04, Design note 11). */
  readonly platform: NodeJS.Platform;
}

/**
 * Keeps a popout on the popout page (Design note 2): every `window.open` denied but web links, which
 * go to the browser, and every navigation off the page blocked, compared with the page itself,
 * since a child's first URL may be `about:blank`.
 */
function guardPopout(
  contents: Pick<GuardedContents, "setWindowOpenHandler" | "on">,
  popoutUrl: string,
  openExternal: (url: string) => Promise<void>,
): void {
  contents.setWindowOpenHandler(externalLinksOnly(openExternal));
  contents.on("will-navigate", (event, url) => {
    if (!isSameDocument(url, popoutUrl)) {
      event.preventDefault();
      console.warn("blocked a popout's navigation to:", url);
    }
  });
}

/** The area two boxes share, DIP², 0 where they don't meet. */
function overlapArea(a: DipRect, b: DipRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/**
 * The work area of the display `box` overlaps most, else the primary's, as the clamp chooses one;
 * `null` with no display connected.
 */
function workAreaOf(
  box: DipRect,
  context: Pick<PopoutContext, "displays" | "primaryId">,
): DipRect | null {
  let area =
    (context.displays.find((display) => display.id === context.primaryId) ?? context.displays[0])
      ?.workArea ?? null;
  let most = 0;
  for (const display of context.displays) {
    const overlap = overlapArea(box, display.workArea);
    if (overlap > most) {
      most = overlap;
      area = display.workArea;
    }
  }
  return area;
}

/** Whether two boxes are the same. */
function sameBox(a: DipRect, b: DipRect): boolean {
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

/**
 * The popouts' OS windows by name (Design notes 2, 4 and 5): each clamped onto the connected
 * displays once its frame is known, guarded, its zoom held, and forgotten at its `closed` while its
 * name still holds it.
 */
export class PopoutWindows {
  readonly #deps: PopoutWindowsDeps;
  readonly #windows = new Map<string, TrackedWindow>();
  // Main's copy of Lock View (plan W04), which every popout takes, each tracked later among them.
  #locked = false;
  // Each popout's last reported minimum, by name, which the lock holds back (W04, Design note 9).
  readonly #minimums = new Map<string, PopoutReport["minimumPx"]>();

  constructor(deps: PopoutWindowsDeps) {
    this.#deps = deps;
  }

  /**
   * Tracks a window the main window's page opened under `name` (`did-create-window`): its frame,
   * its title bar now known, clamped again; then its page guarded, its zoom held and its throttling
   * off.
   *
   * @remarks
   * Electron 45 doesn't apply `window.open` options' `backgroundThrottling` to the child (a built
   * run's popout read `getBackgroundThrottling()` `true`), so it is turned off here.
   *
   * A later window under the same name takes its place, and the earlier one's late `closed` leaves
   * it: the window is forgotten by its `id`.
   */
  track(window: TrackedWindow, name: string): void {
    const context = this.#deps.context();
    const frame = window.getBounds();
    const clamped = clampBox(frame, context);
    if (!sameBox(frame, clamped)) {
      window.setBounds(clamped);
    }
    guardPopout(window.webContents, context.popoutUrl, this.#deps.openExternal);
    holdZoom(window.webContents);
    window.webContents.setBackgroundThrottling(false);
    // A popout tracked while the view is locked comes up locked (plan W04, Design notes 8 and 9).
    if (this.#locked) {
      applyPopoutLock(window, true, this.#deps.platform);
    }
    this.#windows.set(name, window);
    window.once("closed", () => {
      if (this.#windows.get(name)?.id === window.id) {
        this.#windows.delete(name);
        this.#minimums.delete(name);
      }
    });
  }

  /** The window tracked under `name`, if one is. */
  get(name: string): TrackedWindow | undefined {
    return this.#windows.get(name);
  }

  /** The name a tracked window stands under, by its `id`. */
  nameOf(id: number): string | undefined {
    for (const [name, window] of this.#windows) {
      if (window.id === id) {
        return name;
      }
    }
    return undefined;
  }

  /** Every tracked window. */
  all(): ReadonlyArray<TrackedWindow> {
    return [...this.#windows.values()];
  }

  /**
   * Closes the window tracked under `name` (Design note 7), as its close button would: the dock's
   * `onWillClosePopoutWindow`, or Dock Back of all it holds.
   *
   * @remarks
   * Every close is idempotent: a name it doesn't track, or a window already destroyed, is let be,
   * since Dockview's own close of the window may have gone first. On macOS and Windows the window is
   * made closable first, since Electron cancels the close of one that isn't, as the lock leaves it
   * (plan W04, Design note 10).
   */
  close(name: string): void {
    const window = this.#windows.get(name);
    if (window !== undefined && !window.isDestroyed()) {
      if (holdsWindows(this.#deps.platform)) {
        window.setClosable(true);
      }
      window.close();
    }
  }

  /**
   * Sets main's copy of Lock View (plan W04, Design note 9): every popout takes it now, through
   * {@link applyPopoutLock}, and each one tracked later as it is tracked.
   *
   * @remarks
   * While the lock holds a window, on macOS and Windows, {@link setMinimumSizes} keeps each
   * popout's minimum and applies none, since Electron's `setResizable(false)` sets the window's
   * limits to its size on Windows and restores the earlier ones on `true`. As the lock clears, each
   * popout takes its last minimum after `setResizable(true)`.
   */
  setLocked(locked: boolean): void {
    if (locked === this.#locked) {
      return;
    }
    this.#locked = locked;
    for (const [name, window] of this.#windows) {
      if (!window.isDestroyed()) {
        applyPopoutLock(window, locked, this.#deps.platform);
        const minimumPx = this.#minimums.get(name);
        if (!locked && minimumPx !== undefined && holdsWindows(this.#deps.platform)) {
          this.#applyMinimum(window, minimumPx);
        }
      }
    }
  }

  /**
   * Makes every popout closable as the quit begins (plan W04, Design note 10), at `before-quit`,
   * which Electron emits before it closes the windows: on macOS and Windows it cancels the close of a
   * window that isn't closable, and the quit with it. The lock stays set, and the layout, frozen at
   * the same signal (W03's freeze), keeps it.
   */
  unlockForQuit(): void {
    if (!holdsWindows(this.#deps.platform)) {
      return;
    }
    for (const window of this.#windows.values()) {
      if (!window.isDestroyed()) {
        window.setClosable(true);
      }
    }
  }

  /**
   * Sets each reported popout's minimum (Design note 10): its content's minimum and its frame
   * (`getSize()` less `getContentSize()`, as W01's floor takes it), capped at the work area of the
   * display it stands on most. A name it doesn't track, or a window destroyed, is let be.
   *
   * @remarks
   * Main can't know a popout's panels as it opens, so the minimum comes from the dock's report after
   * the window stands, and again at each report that changes it: a panel moved in or out, or the
   * interface scale (W03.T4). CSS px are DIP while the zoom is held (Design note 5). Each is kept,
   * and while the lock holds the windows, on macOS and Windows, none is applied: the lock applies the
   * last ones as it clears (plan W04, Design note 9).
   */
  setMinimumSizes(popouts: ReadonlyArray<PopoutReport>): void {
    const held = this.#locked && holdsWindows(this.#deps.platform);
    for (const { name, minimumPx } of popouts) {
      const window = this.#windows.get(name);
      // A late report of a window gone keeps nothing, so that no later window under its name,
      // which a restored popout may reuse, takes its minimum.
      if (window !== undefined && !window.isDestroyed()) {
        this.#minimums.set(name, minimumPx);
        if (!held) {
          this.#applyMinimum(window, minimumPx);
        }
      }
    }
  }

  /** Sets `window`'s minimum for its content's `minimumPx`, with its frame, capped at its display. */
  #applyMinimum(window: TrackedWindow, minimumPx: PopoutReport["minimumPx"]): void {
    const [outerWidth = 0, outerHeight = 0] = window.getSize();
    const [contentWidth = 0, contentHeight = 0] = window.getContentSize();
    const width = Math.ceil(minimumPx.width + Math.max(0, outerWidth - contentWidth));
    const height = Math.ceil(minimumPx.height + Math.max(0, outerHeight - contentHeight));
    const area = workAreaOf(window.getBounds(), this.#deps.context());
    window.setMinimumSize(
      area === null ? width : Math.min(width, area.width),
      area === null ? height : Math.min(height, area.height),
    );
  }

  /**
   * Raises the window tracked under `name` for a panel the dock focuses in it (Design note 7):
   * restored if it is minimized, shown and focused, as `raiseWindow` raises the main window, which
   * its page can't do for itself.
   */
  raise(name: string): void {
    const window = this.#windows.get(name);
    if (window !== undefined && !window.isDestroyed()) {
      raiseWindow(window);
    }
  }
}
