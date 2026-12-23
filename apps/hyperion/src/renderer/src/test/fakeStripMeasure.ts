import type { StripMeasure, TabSpan } from "../dock/tabStrip";

/** A {@link StripMeasure} over the widths a test lays elements out at. */
export interface FakeStripMeasure extends StripMeasure {
  /**
   * Lays `element` out `px` wide, then tells the watchers of each element whose size that changed,
   * as their windows' observers would after layout.
   */
  readonly layOut: (element: HTMLElement, px: number) => void;
  /**
   * Whether `element`'s size is heard in `document`'s window: by default the one it now stands in.
   */
  readonly hears: (element: HTMLElement, document?: Document) => boolean;
}

/** The width a title's every character takes in a tab's type, CSS px, in the fake's measure. */
export const TITLE_CHARACTER_PX = 10;

/** The containers of a Dockview group header's actions, which share its row with the strip. */
const ACTION_CONTAINERS = [
  ".dv-pre-actions-container",
  ".dv-left-actions-container",
  ".dv-right-actions-container",
];

/** Everything those containers hold, Dockview's overflow dropdown among it. */
const IN_ACTIONS = ACTION_CONTAINERS.map((container) => `:scope > ${container} > *`).join(", ");

/** A strip's tabs, Dockview's `.dv-tab` elements, in strip order. */
const tabsOf = (strip: HTMLElement): HTMLElement[] => [
  ...strip.querySelectorAll<HTMLElement>(":scope > .dv-tab"),
];

/** One watcher of an element's size, and the document it was heard in. */
interface Watcher {
  readonly document: Document;
  readonly changed: () => void;
}

/**
 * A {@link StripMeasure} for jsdom, which lays nothing out (plan W07, W07.T2.a): Dockview's group
 * header laid out as its stylesheet has it, from the widths the test gives.
 *
 * @remarks
 * Each element is as wide as {@link FakeStripMeasure.layOut} last made it, 0 until then.
 *
 * - A strip's content is its tabs end to end, in strip order, each tab spanning its place there.
 * - Its room is its content, as wide as its tabs, while its header holds that beside everything
 *   its action containers hold, Dockview's void container taking the rest; else what the header
 *   holds beside them, the strip shrinking while its tabs keep their width (`flex-shrink: 0`).
 * - Its scroll stays between 0 and its content less its room, as the browser keeps it.
 * - A title takes {@link TITLE_CHARACTER_PX} a character in any tab's type, and a header row holds
 *   its whole width.
 * - A watcher hears its element only in the document it was heard in, as an observer of one
 *   window doesn't report an element moved into another.
 *
 * A strip's size, as an observer reports it, is its room: a change of its content alone is
 * reported by the tab that changed.
 */
export function fakeStripMeasure(): FakeStripMeasure {
  const widths = new WeakMap<Element, number>();
  const scrolls = new WeakMap<Element, number>();
  const watchers = new Map<HTMLElement, Watcher[]>();

  const widthOf = (element: Element): number => widths.get(element) ?? 0;
  const contentPx = (strip: HTMLElement): number =>
    tabsOf(strip).reduce((total, tab) => total + widthOf(tab), 0);
  const roomPx = (strip: HTMLElement): number => {
    const header = strip.closest(".dv-tabs-and-actions-container");
    if (header === null) {
      return widthOf(strip);
    }
    const actions = [...header.querySelectorAll(IN_ACTIONS)];
    const besidePx = widthOf(header) - actions.reduce((total, each) => total + widthOf(each), 0);
    return Math.max(0, Math.min(contentPx(strip), besidePx));
  };
  const clamped = (strip: HTMLElement, px: number): number =>
    Math.min(Math.max(0, px), Math.max(0, contentPx(strip) - roomPx(strip)));
  const strips = (): HTMLElement[] =>
    [...watchers.keys()].filter((element) => element.classList.contains("dv-tabs-container"));
  const heardIn = (element: HTMLElement, document = element.ownerDocument): Watcher[] =>
    (watchers.get(element) ?? []).filter((watcher) => watcher.document === document);

  return {
    widthPx: widthOf,
    contentPx,
    roomPx,
    spanPx: (strip, tab): TabSpan => {
      let startPx = 0;
      for (const each of tabsOf(strip)) {
        if (each === tab) {
          return { startPx, endPx: startPx + widthOf(each) };
        }
        startPx += widthOf(each);
      }
      throw new Error("a tab's span is read in the strip that holds it");
    },
    titlePx: (_tab, title) => title.length * TITLE_CHARACTER_PX,
    rowPx: widthOf,
    scrollPx: (strip) => clamped(strip, scrolls.get(strip) ?? 0),
    scrollTo: (strip, px) => {
      scrolls.set(strip, clamped(strip, px));
    },
    watchSize: (element, changed) => {
      const watcher = { document: element.ownerDocument, changed };
      watchers.set(element, [...(watchers.get(element) ?? []), watcher]);
      return () => {
        const left = (watchers.get(element) ?? []).filter((each) => each !== watcher);
        if (left.length === 0) {
          watchers.delete(element);
        } else {
          watchers.set(element, left);
        }
      };
    },
    layOut: (element, px) => {
      const roomsBefore = new Map(strips().map((strip) => [strip, roomPx(strip)]));
      const before = widthOf(element);
      widths.set(element, px);
      const resized = new Set<HTMLElement>();
      if (px !== before) {
        resized.add(element);
      }
      for (const [strip, room] of roomsBefore) {
        if (roomPx(strip) !== room) {
          resized.add(strip);
        }
      }
      const due = new Set([...resized].flatMap((each) => heardIn(each).map((w) => w.changed)));
      for (const changed of due) {
        changed();
      }
    },
    hears: (element, document) => heardIn(element, document).length > 0,
  };
}
