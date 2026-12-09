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

import type { ScreenBox } from "../preload/api";
import type { PageEntry } from "./appScheme";
import { pageOf } from "./ipcSender";
import {
  externalLinksOnly,
  type GuardedContents,
  isSafeExternalUrl,
  isSameDocument,
} from "./navigation";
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

/**
 * The box a `window.open` features string asks for (`top=…,left=…,width=…,height=…`, as Dockview
 * writes it), each value a decimal number, or `null` where one is missing or malformed.
 */
function featuresBox(features: string): ScreenBox | null {
  const values = new Map<string, number>();
  for (const part of features.split(",")) {
    const [key = "", value = ""] = part.split("=").map((each) => each.trim());
    if (/^-?\d+(?:\.\d+)?$/u.test(value)) {
      values.set(key.toLowerCase(), Number(value));
    }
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
 * preload and no background throttling.
 *
 * @remarks
 * Electron maps a size to the frame unless `useContentSize` is set, while Dockview saves the
 * content's, so a popout would shrink by its frame at each restart. A sandbox unlike the opener's
 * would put the popout in a process of its own, where `window.open` returns `null`. No `parent`,
 * since a child window stays above its parent.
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
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  };
}

/**
 * How the main window answers a `window.open` (Design note 2): a popout where the URL, cut by
 * `pageOf`, is the popout page and the name is a popout's; the browser for a web link; else a
 * denial.
 *
 * @remarks
 * The popout page under another name is denied, never handed to the browser, though the dev
 * server serves it over `http:`.
 */
export function popoutOpenDecision(details: OpenDetails, context: PopoutContext): OpenDecision {
  if (pageOf(details.url) === pageOf(context.popoutUrl)) {
    const box = isPopoutName(details.frameName) ? featuresBox(details.features) : null;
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
  setZoomMode(mode: "disabled"): void;
}

/**
 * Holds a window's zoom at 100% (Design note 5): its webContents ignores every zoom change, so
 * another same-origin window's zoom, the development console's, can't reach it.
 */
export function holdZoom(contents: ZoomedContents): void {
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
 * The `BrowserWindow` calls the tracker makes, which a popout's `BrowserWindow` meets (T1's; T2 and
 * W04 add theirs).
 */
export interface TrackedWindow {
  /** The window's identity, by which `closed` forgets it. */
  readonly id: number;
  readonly webContents: TrackedContents;
  getBounds(): DipRect;
  setBounds(bounds: DipRect): void;
  once(event: "closed", listener: () => void): unknown;
}

/** What {@link PopoutWindows} is given. */
export interface PopoutWindowsDeps {
  /** The popout page and the desktop now: read at each window it tracks. */
  readonly context: () => PopoutContext;
  /** `shell.openExternal`, for a popout's web links. */
  readonly openExternal: (url: string) => Promise<void>;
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
    this.#windows.set(name, window);
    window.once("closed", () => {
      if (this.#windows.get(name)?.id === window.id) {
        this.#windows.delete(name);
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
}
