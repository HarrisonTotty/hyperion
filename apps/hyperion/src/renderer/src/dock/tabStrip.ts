/**
 * The dock's tab strips, read (plan W07, Design note 7): each group's need, whether its strip
 * overflows, and the focused or the shown tab kept in view, in every window.
 *
 * @remarks
 * A reading sets nothing on Dockview (the UX ruling val-w07-plan-d, 2026-12-10: no group minimums
 * from the tabs), so the groups' sizes and proportions stay Dockview's and the operator's. Its one
 * write is a strip's scroll.
 */

import type { DockviewApi, DockviewGroupPanel } from "dockview-react";

import type { HostValue } from "./panelHost";

/** Where a tab stands in its strip's content, CSS px from the content's start. */
export interface TabSpan {
  readonly startPx: number;
  readonly endPx: number;
}

/**
 * What {@link watchTabStrips} reads of the layout, and its one write, a strip's scroll: the DOM's
 * ({@link domStripMeasure}), or a test's (`test/fakeStripMeasure.ts`), since jsdom lays nothing out.
 */
export interface StripMeasure {
  /** An element's laid-out width, CSS px: a tab's or a header action's. */
  readonly widthPx: (element: HTMLElement) => number;
  /** A strip's content width, its tabs unclipped, CSS px: its `scrollWidth`. */
  readonly contentPx: (strip: HTMLElement) => number;
  /** A strip's room, the width it shows of its content, CSS px: its `clientWidth`. */
  readonly roomPx: (strip: HTMLElement) => number;
  /** Where `tab` stands in `strip`'s content. */
  readonly spanPx: (strip: HTMLElement, tab: HTMLElement) => TabSpan;
  /** How far `strip` is scrolled, CSS px: its `scrollLeft`. */
  readonly scrollPx: (strip: HTMLElement) => number;
  /** Scrolls `strip` to `px`: the watcher's one write. */
  readonly scrollTo: (strip: HTMLElement, px: number) => void;
  /**
   * The width `title` takes in `tab`'s type, CSS px: a 2D canvas's `measureText` at the tab's
   * computed font, letter spacing and case, in the tab's own document (W07.T2.b).
   */
  readonly titlePx: (tab: HTMLElement, title: string) => number;
  /** A header row's width for what it holds, CSS px: its `clientWidth`, inside its border. */
  readonly rowPx: (header: HTMLElement) => number;
  /**
   * Calls `changed` each time `element` changes size, once its window has laid it out, until the
   * returned function is called.
   *
   * @remarks
   * Through the element's own window's `ResizeObserver`, as the panel contract has it: a popout's
   * elements are its window's. The DOM's calls it at that window's next frame.
   */
  readonly watchSize: (element: HTMLElement, changed: () => void) => () => void;
}

/** The dock's tab strips as {@link watchTabStrips} last read them. */
export interface TabStrips {
  /**
   * What `group`'s header needs to show every tab whole, CSS px: its tabs' widths and its header
   * actions' (W03's `POP OUT`, a popout's status line), which share the header's row; 0 for a group
   * it doesn't watch. W07.T2.b's `full` adds a tab to it.
   */
  readonly needPx: (group: string) => number;
  /** Whether `group`'s strip is wider than its room; `false` for a group it doesn't watch. */
  readonly overflowing: (group: string) => HostValue<boolean>;
  /**
   * Whether `group`'s strip is full for tabs of the `adding` titles (W07.T2.b, Design note 8): its
   * need and a tab of each would exceed its header's width as it stands, or its strip already
   * clips; `false` for a group it doesn't watch.
   *
   * @remarks
   * A tab of a title is its width in the strip's tab type ({@link StripMeasure.titlePx}) and a shown
   * tab's fixed part: its padding, its gap and its `HIDE`, read from the shown tab, else the first.
   */
  readonly full: (group: DockviewGroupPanel, adding: ReadonlyArray<string>) => boolean;
  /** Stops watching. It sets nothing on Dockview: its one write is a strip's scroll. */
  readonly dispose: () => void;
}

/** A strip's tabs, Dockview's `.dv-tab` elements, in strip order. */
const TABS = ":scope > .dv-tab";

/**
 * A header's actions: what Dockview's three action containers hold beside the strip, but its
 * overflow dropdown, which stands only while the tabs clip.
 */
const HEADER_ACTIONS = [
  ".dv-pre-actions-container",
  ".dv-left-actions-container",
  ".dv-right-actions-container",
]
  .map((container) => `:scope > ${container} > :not(.dv-tabs-overflow-dropdown-root)`)
  .join(", ");

/** The header row a strip stands in, Dockview's `.dv-tabs-and-actions-container`. */
const HEADER = ".dv-tabs-and-actions-container";

/** The least change of a strip's scroll worth making, CSS px. */
const SCROLL_STEP_PX = 0.5;

/** One group's overflow, as its {@link HostValue} gives it. */
interface Flag {
  value: boolean;
  readonly listeners: Set<() => void>;
  readonly host: HostValue<boolean>;
}

/** An element whose size the watcher hears, and the document it was heard in. */
interface Heard {
  readonly document: Document;
  readonly stop: () => void;
}

/** One group's strip as the watcher watches it. */
interface StripWatch {
  readonly group: DockviewGroupPanel;
  /** Each element whose size it hears: the strip, its tabs and the header's actions. */
  readonly heard: Map<HTMLElement, Heard>;
  needPx: number;
  /** A tab's width less its title's, as last read, and the tab whose type a title is measured in. */
  fixedPx: number;
  typeTab: HTMLElement | undefined;
  /** Its group's own events and the strip's `focusout` and `focusin`. */
  readonly stop: () => void;
}

/** Whether an event's target is a node, of whatever realm: a popout's is its own window's. */
export function isNode(target: EventTarget | null): target is Node {
  return target !== null && "nodeType" in target;
}

/** The sum of `values`. */
function sum(values: ReadonlyArray<number>): number {
  return values.reduce((total, value) => total + value, 0);
}

/** The tab of `group`'s shown panel among `tabs`, or none in an empty strip. */
function shownTab(
  group: DockviewGroupPanel,
  tabs: ReadonlyArray<HTMLElement>,
): HTMLElement | undefined {
  const shownId = group.activePanel?.id;
  return tabs.find(
    (tab) => shownId !== undefined && group.model.getPanelForTab(tab)?.id === shownId,
  );
}

/** The tabs a reading keeps in view: one kept whole, and one shown beside it where both fit. */
interface KeptTabs {
  readonly whole: HTMLElement;
  readonly beside: HTMLElement | undefined;
}

/**
 * The tabs a reading keeps in view, or none in an empty strip: the focused one while the focus is
 * in the strip and its window has the focus, with the shown one beside it; else the shown one.
 *
 * @remarks
 * A window without the focus draws no focus ring (`:focus-visible`), though its active element
 * stays: there the shown tab is the one to keep.
 */
function keptTabs(
  group: DockviewGroupPanel,
  strip: HTMLElement,
  tabs: ReadonlyArray<HTMLElement>,
): KeptTabs | undefined {
  const document = strip.ownerDocument;
  const focused = document.hasFocus() ? document.activeElement : null;
  const holding =
    focused !== null && strip.contains(focused)
      ? tabs.find((tab) => tab.contains(focused))
      : undefined;
  const shown = shownTab(group, tabs);
  if (holding === undefined) {
    return shown === undefined ? undefined : { whole: shown, beside: undefined };
  }
  return { whole: holding, beside: shown === holding ? undefined : shown };
}

/**
 * Where a strip scrolled to `scrollPx` with `roomPx` to show scrolls to keep `whole` whole in view:
 * the least move that shows it, and `beside` with it where both fit the room.
 *
 * @remarks
 * Where both don't fit, `whole` stands at the edge away from `beside`, so that as much of `beside`
 * shows as fits; where `whole` alone is wider than the room, its start shows.
 */
function scrollKeeping(
  whole: TabSpan,
  beside: TabSpan | undefined,
  scrollPx: number,
  roomPx: number,
): number {
  const both =
    beside === undefined
      ? whole
      : {
          startPx: Math.min(whole.startPx, beside.startPx),
          endPx: Math.max(whole.endPx, beside.endPx),
        };
  if (both.endPx - both.startPx <= roomPx) {
    return Math.min(Math.max(scrollPx, both.endPx - roomPx), both.startPx);
  }
  if (beside === undefined || whole.endPx - whole.startPx >= roomPx) {
    return whole.startPx;
  }
  return beside.startPx > whole.startPx ? whole.startPx : whole.endPx - roomPx;
}

/**
 * Watches every group's tab strip in every window (plan W07, Design note 7): its need, its tabs'
 * widths and its header actions', and whether it overflows, its content wider than its room.
 *
 * @remarks
 * It reads a strip at each tab added, removed or shown and at each group added, removed or moved
 * into another window; at each change of the strip's, a tab's or the header actions' size,
 * through the group's own window's `ResizeObserver` ({@link StripMeasure.watchSize}), which reports
 * after that window has laid them out; and at a `focusout` that leaves the strip or a `focusin`
 * from outside it.
 *
 * At each reading it keeps one tab whole in view, since Dockview brings a tab in only as it is
 * activated and a narrowing keeps the strip's scroll: the focused tab while the focus is in the
 * strip and its window has the focus, the shown one beside it where both fit; else the shown one.
 * It sets nothing on Dockview, no constraint and no size: its one write is a strip's scroll.
 */
export function watchTabStrips(api: DockviewApi, measure: StripMeasure): TabStrips {
  const watches = new Map<string, StripWatch>();
  const flags = new Map<string, Flag>();

  const flagOf = (group: string): Flag => {
    const kept = flags.get(group);
    if (kept !== undefined) {
      return kept;
    }
    const listeners = new Set<() => void>();
    const flag: Flag = {
      value: false,
      listeners,
      host: {
        get: () => flag.value,
        watch: (onChange) => {
          listeners.add(onChange);
          return () => {
            listeners.delete(onChange);
            // A group gone, and no one left watching it, is forgotten.
            if (listeners.size === 0 && !watches.has(group)) {
              flags.delete(group);
            }
          };
        },
      },
    };
    flags.set(group, flag);
    return flag;
  };

  const setOverflowing = (group: string, value: boolean): void => {
    const flag = flags.get(group);
    if (flag === undefined && !value) {
      return;
    }
    const held = flag ?? flagOf(group);
    if (held.value === value) {
      return;
    }
    held.value = value;
    for (const listener of held.listeners) {
      listener();
    }
  };

  // Reads one group's strip: its need, its overflow, and the kept tab brought into view.
  const read = (watch: StripWatch): void => {
    const { group } = watch;
    const strip = group.model.tabsListElement;
    const header = strip.closest<HTMLElement>(HEADER);
    const tabs = [...strip.querySelectorAll<HTMLElement>(TABS)];
    const actions =
      header === null ? [] : [...header.querySelectorAll<HTMLElement>(HEADER_ACTIONS)];
    watch.needPx =
      sum(tabs.map((tab) => measure.widthPx(tab))) +
      sum(actions.map((action) => measure.widthPx(action)));
    const kept = keptTabs(group, strip, tabs);
    // A tab's fixed part, its width less its title's, from the shown tab, else the first.
    const typeTab = shownTab(group, tabs) ?? tabs[0];
    const typePanel = typeTab === undefined ? undefined : group.model.getPanelForTab(typeTab);
    watch.typeTab = typeTab;
    watch.fixedPx =
      typeTab === undefined || typePanel === undefined
        ? 0
        : measure.widthPx(typeTab) - measure.titlePx(typeTab, typePanel.title ?? typePanel.id);
    const roomPx = measure.roomPx(strip);
    if (kept !== undefined && roomPx > 0) {
      const scrollPx = measure.scrollPx(strip);
      const wanted = scrollKeeping(
        measure.spanPx(strip, kept.whole),
        kept.beside === undefined ? undefined : measure.spanPx(strip, kept.beside),
        scrollPx,
        roomPx,
      );
      // The browser snaps a scroll to its own steps: a part of a pixel is no move to make.
      if (Math.abs(wanted - scrollPx) >= SCROLL_STEP_PX) {
        measure.scrollTo(strip, wanted);
      }
    }
    setOverflowing(group.id, measure.contentPx(strip) > roomPx);
  };

  // Hears the size of each element of a group's strip in the document it now stands in, and no
  // other: a group moved into a popout is heard through the popout's window.
  const hear = (watch: StripWatch): void => {
    const strip = watch.group.model.tabsListElement;
    const header = strip.closest<HTMLElement>(HEADER);
    const elements = new Set<HTMLElement>([
      strip,
      ...strip.querySelectorAll<HTMLElement>(TABS),
      ...(header === null ? [] : header.querySelectorAll<HTMLElement>(HEADER_ACTIONS)),
    ]);
    for (const [element, heard] of watch.heard) {
      if (!elements.has(element) || element.ownerDocument !== heard.document) {
        heard.stop();
        watch.heard.delete(element);
      }
    }
    for (const element of elements) {
      if (!watch.heard.has(element)) {
        watch.heard.set(element, {
          document: element.ownerDocument,
          stop: measure.watchSize(element, () => {
            read(watch);
          }),
        });
      }
    }
  };

  const start = (group: DockviewGroupPanel): StripWatch => {
    const strip = group.model.tabsListElement;
    const heard = new Map<HTMLElement, Heard>();
    const own = [
      group.api.onDidActivePanelChange(() => {
        sync();
      }),
      group.api.onDidLocationChange(() => {
        sync();
      }),
    ];
    // The focus leaving the strip hands the kept tab from the focused one to the shown one, and its
    // coming in from outside, or back with its window, hands it back: the browser brings a tab it
    // focuses into view, but not one whose window gets the focus back. A move from tab to tab is
    // the browser's to scroll.
    const crossed = (event: FocusEvent): void => {
      if (isNode(event.relatedTarget) && strip.contains(event.relatedTarget)) {
        return;
      }
      const watch = watches.get(group.id);
      if (watch?.group === group) {
        read(watch);
      }
    };
    strip.addEventListener("focusout", crossed);
    strip.addEventListener("focusin", crossed);
    return {
      group,
      heard,
      needPx: 0,
      fixedPx: 0,
      typeTab: undefined,
      stop: () => {
        for (const disposable of own) {
          disposable.dispose();
        }
        strip.removeEventListener("focusout", crossed);
        strip.removeEventListener("focusin", crossed);
        for (const each of heard.values()) {
          each.stop();
        }
        heard.clear();
      },
    };
  };

  // Brings the watches into line with the dock's groups, in every window, then reads each strip.
  const sync = (): void => {
    const groups = new Map(api.groups.map((group) => [group.id, group]));
    for (const [id, watch] of watches) {
      if (groups.get(id) !== watch.group) {
        watch.stop();
        watches.delete(id);
        // Dockview empties a group before it goes, which a reading already finds not overflowing;
        // this holds for any group taken with its tabs.
        setOverflowing(id, false);
        if (flags.get(id)?.listeners.size === 0) {
          flags.delete(id);
        }
      }
    }
    for (const [id, group] of groups) {
      const watch = watches.get(id) ?? start(group);
      watches.set(id, watch);
      hear(watch);
      read(watch);
    }
  };

  const events = [
    api.onDidAddGroup,
    api.onDidRemoveGroup,
    api.onDidAddPanel,
    api.onDidRemovePanel,
    api.onDidMovePanel,
    api.onDidAddPopoutGroup,
    api.onDidRemovePopoutGroup,
    api.onDidLayoutFromJSON,
  ].map((event) =>
    event(() => {
      sync();
    }),
  );
  sync();

  return {
    needPx: (group) => watches.get(group)?.needPx ?? 0,
    overflowing: (group) => flagOf(group).host,
    full: (group, adding) => {
      const watch = watches.get(group.id);
      if (watch?.group !== group) {
        return false;
      }
      if (flags.get(group.id)?.value === true) {
        return true;
      }
      const { typeTab } = watch;
      const addingPx = sum(
        adding.map(
          (title) => watch.fixedPx + (typeTab === undefined ? 0 : measure.titlePx(typeTab, title)),
        ),
      );
      // The row's width as it stands, read now: while the tabs fit, Dockview's void container takes
      // a change of the header's width, which no element heard reports (the review).
      const header = group.model.tabsListElement.closest<HTMLElement>(HEADER);
      return watch.needPx + addingPx > (header === null ? 0 : measure.rowPx(header));
    },
    dispose: () => {
      for (const disposable of events) {
        disposable.dispose();
      }
      for (const watch of watches.values()) {
        watch.stop();
      }
      watches.clear();
    },
  };
}

/** A {@link TabStrips} made once, and the hand that gives it the watcher to forward to. */
export interface StripsHandOff {
  readonly strips: TabStrips;
  /**
   * Gives {@link StripsHandOff.strips} the watcher to forward to, or none: while none is, no group
   * is full or overflowing, and none has a need. Each watch of an overflow follows the hand.
   */
  readonly hand: (watcher: TabStrips | null) => void;
}

/**
 * The strips for what outlives a watcher (plan W07, W07.T2.b): `Dock` makes its watcher in an
 * effect, which `StrictMode` runs twice, while Dockview calls its `ready` once, so the controller
 * made there takes these, which forward to the effect's watcher of the moment.
 */
export function stripsHandOff(): StripsHandOff {
  let current: TabStrips | null = null;
  // Each forwarded watch's move to the watcher handed next.
  const following = new Set<() => void>();
  const values = new Map<string, HostValue<boolean>>();
  const watchIn = (group: string, onChange: () => void): (() => void) =>
    current?.overflowing(group).watch(onChange) ?? ((): void => undefined);
  const overflowing = (group: string): HostValue<boolean> => {
    const kept = values.get(group);
    if (kept !== undefined) {
      return kept;
    }
    const value: HostValue<boolean> = {
      get: () => current?.overflowing(group).get() ?? false,
      watch: (onChange) => {
        let stop = watchIn(group, onChange);
        const follow = (): void => {
          stop();
          stop = watchIn(group, onChange);
          onChange();
        };
        following.add(follow);
        return () => {
          following.delete(follow);
          stop();
        };
      },
    };
    values.set(group, value);
    return value;
  };
  const hand = (watcher: TabStrips | null): void => {
    current = watcher;
    for (const follow of following) {
      follow();
    }
  };
  return {
    strips: {
      needPx: (group) => current?.needPx(group) ?? 0,
      overflowing,
      full: (group, adding) => current?.full(group, adding) ?? false,
      // The watcher handed is its effect's to dispose: these only let it go.
      dispose: () => {
        hand(null);
      },
    },
    hand,
  };
}

/** One window's `ResizeObserver`, shared by every element the measure hears in that window. */
interface WindowSizes {
  readonly observer: ResizeObserver;
  readonly heard: Map<Element, Set<() => void>>;
  /** The listeners to tell at the window's next frame, and that frame's request, or none. */
  readonly due: Set<() => void>;
  readonly frame: { handle: number | null };
}

/**
 * The DOM's {@link StripMeasure}: widths from each element's box, a strip's content and room from its
 * `scrollWidth` and `clientWidth`, a tab's span from the two boxes and the strip's scroll, and the
 * sizes heard through one `ResizeObserver` per window, that window's own, and told at that window's
 * next frame.
 *
 * @remarks
 * Its scroll tells the strip's `scroll` listeners at once, Dockview's custom scrollbar among them.
 */
export function domStripMeasure(): StripMeasure {
  const windows = new Map<Window, WindowSizes>();
  const sizesIn = (view: Window & typeof globalThis): WindowSizes => {
    const kept = windows.get(view);
    if (kept !== undefined) {
      return kept;
    }
    const heard = new Map<Element, Set<() => void>>();
    const due = new Set<() => void>();
    const frame: { handle: number | null } = { handle: null };
    // Its listeners are told at the window's next frame, not during the observer's delivery: a
    // reading may scroll a strip, which Dockview's overflow dropdown answers by changing the header
    // row, a resize the browser could not deliver ("ResizeObserver loop completed with undelivered
    // notifications", seen in a popout's first layout). Dockview defers its own resizes so.
    const observer = new view.ResizeObserver((entries) => {
      for (const entry of entries) {
        for (const changed of heard.get(entry.target) ?? []) {
          due.add(changed);
        }
      }
      if (frame.handle !== null || due.size === 0) {
        return;
      }
      frame.handle = view.requestAnimationFrame(() => {
        frame.handle = null;
        const told = [...due];
        due.clear();
        for (const changed of told) {
          changed();
        }
      });
    });
    const sizes = { observer, heard, due, frame };
    windows.set(view, sizes);
    return sizes;
  };
  // One canvas a document, whose context measures a title in that document's fonts.
  const contexts = new WeakMap<Document, CanvasRenderingContext2D | null>();
  const contextIn = (document: Document): CanvasRenderingContext2D | null => {
    if (!contexts.has(document)) {
      contexts.set(document, document.createElement("canvas").getContext("2d"));
    }
    return contexts.get(document) ?? null;
  };
  return {
    widthPx: (element) => element.getBoundingClientRect().width,
    contentPx: (strip) => strip.scrollWidth,
    roomPx: (strip) => strip.clientWidth,
    spanPx: (strip, tab) => {
      const startPx =
        tab.getBoundingClientRect().left -
        strip.getBoundingClientRect().left -
        strip.clientLeft +
        strip.scrollLeft;
      return { startPx, endPx: startPx + tab.getBoundingClientRect().width };
    },
    titlePx: (tab, title) => {
      const view = tab.ownerDocument.defaultView;
      const context = contextIn(tab.ownerDocument);
      if (view === null || context === null) {
        return 0;
      }
      const style = view.getComputedStyle(tab);
      context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
      const text = style.textTransform === "uppercase" ? title.toUpperCase() : title;
      return context.measureText(text).width;
    },
    rowPx: (header) => header.clientWidth,
    scrollPx: (strip) => strip.scrollLeft,
    scrollTo: (strip, px) => {
      strip.scrollLeft = px;
      // Dockview's custom scrollbar (`scrollbars: "custom"`, its default) learns a strip's scroll
      // only from its `scroll` event, which comes a frame late, and a frame after a resize puts
      // back the scroll it last learned: told at once, it keeps this one (seen in a popout's first
      // layout). W07.T3's `scrollbars: "native"` drops it.
      strip.dispatchEvent(new Event("scroll"));
    },
    watchSize: (element, changed) => {
      const view = element.ownerDocument.defaultView;
      // A window with none, such as a test's second one, reports no size.
      if (view === null || !("ResizeObserver" in view)) {
        return () => undefined;
      }
      const sizes = sizesIn(view);
      const listeners = sizes.heard.get(element) ?? new Set<() => void>();
      if (listeners.size === 0) {
        sizes.heard.set(element, listeners);
        sizes.observer.observe(element);
      }
      listeners.add(changed);
      return () => {
        listeners.delete(changed);
        sizes.due.delete(changed);
        if (listeners.size > 0 || sizes.heard.get(element) !== listeners) {
          return;
        }
        sizes.heard.delete(element);
        sizes.observer.unobserve(element);
        if (sizes.heard.size === 0) {
          sizes.observer.disconnect();
          if (sizes.frame.handle !== null) {
            view.cancelAnimationFrame(sizes.frame.handle);
          }
          windows.delete(view);
        }
      };
    },
  };
}
