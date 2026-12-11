/**
 * How a popout's status line gives way in a narrow group header (plan W03, Design note 17; the UX
 * ruling val-w03-t10, 2026-12-10).
 */

import type { StatusAreaPart } from "../components/StatusArea";

/**
 * A part of a popout's status line: the status area's, and Lock View's mark at its start (plan W04,
 * W04.T5), which never gives way.
 */
export type StatusLinePart = StatusAreaPart | "lock";

/** The parts that give way, in the order they do; the mode banner and the lock's mark never do. */
export const GIVE_WAY_ORDER = ["utc", "graphics", "link"] as const satisfies ReadonlyArray<
  Exclude<StatusAreaPart, "mode">
>;

/**
 * How many parts have gone once the tab strip gives up its room: every part before the link
 * status, the last to go.
 */
const TABS_GIVE_WAY_AT = GIVE_WAY_ORDER.indexOf("link");

/** What the line's fit is reckoned from, every length in CSS px. */
export interface StatusLineRoom {
  /** The group header's width. */
  readonly headerPx: number;
  /** The controls beside the line, which never wrap, shrink or are cut for it. */
  readonly controlsPx: number;
  /** The tab strip's whole width, its tabs unclipped. */
  readonly tabsPx: number;
  /**
   * `<n> TABS` (plan W07, W07.T3), at its widest: it stands beside the controls once the tabs clip,
   * and is counted whether it stands yet or not, so that its coming and going moves no fit.
   */
  readonly tabsControlPx: number;
  /** Each part at its widest; 0 for a part that stands nowhere, such as no mode banner. */
  readonly partPx: Readonly<Record<StatusLinePart, number>>;
  /** The gap between two parts. */
  readonly gapPx: number;
  /** The line's padding on each side. */
  readonly paddingPx: number;
  /** One rem. */
  readonly remPx: number;
}

/**
 * The line's width with the first `cut` parts of {@link GIVE_WAY_ORDER} given way, each at its
 * widest.
 */
function lineWidthPx(room: StatusLineRoom, cut: number): number {
  const shown = [
    room.partPx.lock,
    room.partPx.mode,
    ...GIVE_WAY_ORDER.slice(cut).map((part) => room.partPx[part]),
  ];
  const widths = shown.filter((width) => width > 0);
  if (widths.length === 0) {
    return 0;
  }
  const parts = widths.reduce((sum, width) => sum + width, 0);
  return 2 * room.paddingPx + parts + room.gapPx * (widths.length - 1);
}

/**
 * Whether the line stands with the first `cut` parts given way and `sparePx` left over: while the
 * time or the graphics mode banner stands, beside the whole tab strip; once both have gone, the tab
 * strip giving up its room, beside the controls and, where the tabs then clip, `<n> TABS`.
 */
function stands(room: StatusLineRoom, cut: number, sparePx: number): boolean {
  const freePx = room.headerPx - room.controlsPx - sparePx;
  const linePx = lineWidthPx(room, cut);
  const tabsWhole = linePx + room.tabsPx <= freePx;
  return cut < TABS_GIVE_WAY_AT ? tabsWhole : tabsWhole || linePx + room.tabsControlPx <= freePx;
}

/**
 * How many parts of the line give way, in {@link GIVE_WAY_ORDER}: first the `UTC` time, then the
 * graphics mode banner; then the tab strip gives up its room, and last the link status.
 *
 * @remarks
 * Each part goes at once and as a cut, and comes back, as a cut, only once it would stand whole
 * with `1rem` to spare, so that none comes and goes at the edge. The widths are each part's
 * widest, so that a reading's length doesn't move it either.
 *
 * @param previous - How many had given way before, from 0 to 3.
 * @returns From 0, the whole line, to 3, only the parts that never give way (the mode banner and
 * Lock View's mark), or nothing.
 */
export function partsGivingWay(room: StatusLineRoom, previous: number): number {
  for (let cut = 0; cut < GIVE_WAY_ORDER.length; cut += 1) {
    if (stands(room, cut, cut < previous ? room.remPx : 0)) {
      return cut;
    }
  }
  return GIVE_WAY_ORDER.length;
}
