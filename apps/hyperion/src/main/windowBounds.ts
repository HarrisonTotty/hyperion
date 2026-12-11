/**
 * The main window's bounds (plan W01, Design notes 7 and 8): the record kept in `layout.json`, its
 * reading, the clamp that puts a box back on a connected display, and the console floor.
 *
 * @remarks
 * Pure: every box is in DIP, Electron's `Rectangle`, and the displays are handed in, so that a box
 * is placed the same way whichever displays are connected. W03's popouts and interface scale and
 * W06's presets take the clamp and the floor too.
 */

/** A rectangle in DIP, as Electron's `Rectangle`: its top-left corner and its size. */
export interface DipRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A size in DIP. */
export interface DipSize {
  readonly width: number;
  readonly height: number;
}

/** A size in rem, the root font size's unit, which {@link minimumWindowDip} turns into DIP. */
export interface RemSize {
  readonly widthRem: number;
  readonly heightRem: number;
}

/** A connected display, as the clamp reads it: Electron's `Display` ID and its work area, DIP. */
export interface DisplayArea {
  readonly id: number;
  readonly workArea: DipRect;
}

/** The main window's bounds as recorded (Design note 7). */
export interface SavedWindowBounds {
  /** Its normal bounds (`getNormalBounds()`), whatever its state. */
  readonly normal: DipRect;
  readonly maximized: boolean;
  readonly fullScreen: boolean;
  /**
   * The display its normal bounds match most (`screen.getDisplayMatching`'s ID): a whole number,
   * which on Linux can pass 2^53 (Chromium builds it from the monitor's EDID, its maker's code
   * shifted 40 bits), and is then the same double on every launch.
   */
  readonly displayId: number;
}

/** The main window's size with no record: today's 1600 × 900, centred on the primary display. */
export const DEFAULT_WINDOW_SIZE_DIP: DipSize = { width: 1600, height: 900 };

/** The guide's console floor, 80 × 45 rem: a 1280 × 720 content area at 16 px to the rem. */
export const CONSOLE_FLOOR_REM: RemSize = { widthRem: 80, heightRem: 45 };

/** The root font size, px to the rem, until W03's interface scale sets another. */
export const DEFAULT_ROOT_FONT_PX = 16;

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A box out of a record's member, or `null` for anything but finite numbers and a positive size. */
function parseRect(value: unknown): DipRect | null {
  if (!isRecord(value)) {
    return null;
  }
  const { x, y, width, height } = value;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    typeof width !== "number" ||
    typeof height !== "number" ||
    ![x, y, width, height].every(Number.isFinite) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  return { x, y, width, height };
}

/**
 * Reads the main window's record out of `layout.json`'s member: the record, or `null` for a
 * missing or malformed one, which the window takes as none.
 */
export function parseSavedWindowBounds(value: unknown): SavedWindowBounds | null {
  if (!isRecord(value)) {
    return null;
  }
  const normal = parseRect(value["normal"]);
  const { maximized, fullScreen, displayId } = value;
  if (
    normal === null ||
    typeof maximized !== "boolean" ||
    typeof fullScreen !== "boolean" ||
    typeof displayId !== "number" ||
    !Number.isInteger(displayId)
  ) {
    return null;
  }
  return { normal, maximized, fullScreen, displayId };
}

/** The area two boxes share, DIP², 0 where they don't meet: the clamp's choice of display. */
export function overlapArea(a: DipRect, b: DipRect): number {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > 0 && height > 0 ? width * height : 0;
}

/** `value` held to `low` to `high`; `low` where the range is empty. */
function clamp(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, high));
}

/** A box of `size`, capped at `area`, centred in it. */
function centredIn(size: DipSize, area: DipRect): DipRect {
  const width = Math.min(Math.round(size.width), area.width);
  const height = Math.min(Math.round(size.height), area.height);
  return {
    x: area.x + Math.round((area.width - width) / 2),
    y: area.y + Math.round((area.height - height) / 2),
    width,
    height,
  };
}

/**
 * Puts `box` back on a connected display (Design note 7): on its own display while that is
 * connected, else on the one whose work area it overlaps most, else centred in the primary's; capped
 * at that display's work area and moved the least distance inside it.
 *
 * @param displayId - The display the box was recorded on, or `null` where none was.
 * @param primaryId - The primary display's ID; the first display stands in where it isn't listed.
 * @returns The box, in whole DIP; `box` as it is where no display is connected.
 */
export function clampOntoDisplays(
  box: DipRect,
  displayId: number | null,
  displays: ReadonlyArray<DisplayArea>,
  primaryId: number,
): DipRect {
  const primary = displays.find((display) => display.id === primaryId) ?? displays[0];
  if (primary === undefined) {
    return box;
  }
  let target = displays.find((display) => display.id === displayId);
  if (target === undefined) {
    let most = 0;
    for (const display of displays) {
      const area = overlapArea(box, display.workArea);
      if (area > most) {
        most = area;
        target = display;
      }
    }
  }
  if (target === undefined) {
    return centredIn(box, primary.workArea);
  }
  const area = target.workArea;
  const width = Math.min(Math.round(box.width), area.width);
  const height = Math.min(Math.round(box.height), area.height);
  return {
    x: clamp(Math.round(box.x), area.x, area.x + area.width - width),
    y: clamp(Math.round(box.y), area.y, area.y + area.height - height),
    width,
    height,
  };
}

/**
 * The box the main window opens at: its record's, put back on a connected display, or with none
 * {@link DEFAULT_WINDOW_SIZE_DIP} centred in the primary display's work area.
 */
export function openingBox(
  saved: SavedWindowBounds | null,
  displays: ReadonlyArray<DisplayArea>,
  primaryId: number,
): DipRect {
  if (saved !== null) {
    return clampOntoDisplays(saved.normal, saved.displayId, displays, primaryId);
  }
  const primary = displays.find((display) => display.id === primaryId) ?? displays[0];
  return primary === undefined
    ? { x: 0, y: 0, ...DEFAULT_WINDOW_SIZE_DIP }
    : centredIn(DEFAULT_WINDOW_SIZE_DIP, primary.workArea);
}

/**
 * The window's minimum size for the console floor at `rootFontPx` (Design note 8).
 *
 * @remarks
 * `minWidth` and `minHeight` bound the outer window, so the floor's content area takes the frame and
 * the menu bar on top: `getSize()` less `getContentSize()`. W03 calls it again as the interface
 * scale changes the root font size.
 *
 * @param rootFontPx - The root font size, px to the rem.
 * @param frame - The window's outer size less its content's, DIP.
 */
export function minimumWindowDip(rootFontPx: number, frame: DipSize): DipSize {
  return {
    width: Math.ceil(remDip(CONSOLE_FLOOR_REM.widthRem, rootFontPx) + Math.max(0, frame.width)),
    height: Math.ceil(remDip(CONSOLE_FLOOR_REM.heightRem, rootFontPx) + Math.max(0, frame.height)),
  };
}

/**
 * `rem` at `rootFontPx`, DIP, to a millionth: a scale's root font size carries a binary fraction's
 * error, so that 45 rem at 110%'s 17.6 px is 792.0000000000001, which the floor's ceiling would
 * take to 793 (plan W03, W03.T4).
 */
function remDip(rem: number, rootFontPx: number): number {
  return Math.round(rem * rootFontPx * 1e6) / 1e6;
}
