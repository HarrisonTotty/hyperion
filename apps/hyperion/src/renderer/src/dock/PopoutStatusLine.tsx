import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import { LockMark, VIEW_LOCKED } from "../components/LockMark";
import { StatusArea, type StatusAreaPart } from "../components/StatusArea";
import { useStatusArea } from "../components/statusAreaContext";
import { LINK_STATUS_LABEL } from "../lib/serverLink";
import { GRAPHICS_WORDS, graphicsModeAnnunciation, useGraphicsStatus } from "../view/engine/status";
import {
  GIVE_WAY_ORDER,
  partsGivingWay,
  type StatusLinePart,
  type StatusLineRoom,
} from "./statusLineFit";
import { useViewLocked } from "./viewLock";

/** Every form the link status takes, its widest among them. */
const LINK_FORMS: ReadonlyArray<string> = Object.values(LINK_STATUS_LABEL);

/** Every form the graphics mode banner takes, the words before the colon, as it shows them. */
const GRAPHICS_FORMS: ReadonlyArray<string> = [
  ...new Set(
    [GRAPHICS_WORDS.safeMode, GRAPHICS_WORDS.disabledByLosses(1), GRAPHICS_WORDS.disabledWithdrawn]
      // `split` always gives its first part.
      .map((text) => text.split(":", 1)[0] ?? text),
  ),
];

/** The clock's one form, its figures tabular. */
const UTC_FORM = "00:00:00";

/**
 * `<n> TABS` at its least, rem, until its form has been measured wider: `99 TABS` in a control's
 * type, with its padding, stands near 5.5rem (plan W07, W07.T3).
 */
const TABS_CONTROL_REM = 5;

/** `<n> TABS`' widest count, its form measured by the line's sizer. */
const TABS_COUNT_FORM = "99";

/** `<n> TABS` standing in a header's actions, beside the line. */
const TABS_CONTROL = ":scope > .dock-tabs";

/** The widest of the elements `selector` finds in `root`, CSS px, 0 for none. */
function widestPx(root: ParentNode, selector: string): number {
  return Math.max(
    0,
    ...[...root.querySelectorAll(selector)].map((element) => element.getBoundingClientRect().width),
  );
}

/** A length in CSS px from a computed style's value, 0 where it has none. */
function pxOf(value: string): number {
  const px = Number.parseFloat(value);
  return Number.isFinite(px) ? px : 0;
}

/** What a fit keeps from one reading to the next: the widest the padding and `<n> TABS` have been. */
interface Kept {
  paddingPx: number;
  tabsControlPx: number;
}

/**
 * The room the line stands in, read from Dockview's group header around it, or `null` where it
 * stands in none laid out: outside a dock, or in jsdom.
 */
function roomOf(
  line: HTMLElement,
  present: Readonly<Record<StatusLinePart, boolean>>,
  kept: Kept,
): StatusLineRoom | null {
  // The line stands in its popout's document, whose own window reads its styles.
  const view = line.ownerDocument.defaultView;
  const header = line.closest<HTMLElement>(".dv-tabs-and-actions-container");
  const actions = line.parentElement;
  if (view === null || header === null || actions === null || header.clientWidth === 0) {
    return null;
  }
  const style = view.getComputedStyle(line);
  const remPx = pxOf(view.getComputedStyle(line.ownerDocument.documentElement).fontSize);
  // An empty line has no padding, and `<n> TABS` stands only while the tabs clip: each counts at
  // the widest it has been, the control at its widest form, so that neither its going nor its
  // coming moves the fit.
  kept.paddingPx = Math.max(kept.paddingPx, pxOf(style.paddingLeft));
  kept.tabsControlPx = Math.max(
    kept.tabsControlPx,
    TABS_CONTROL_REM * remPx,
    widestPx(line, ".popout-status__sizer .dock-tabs"),
  );
  // The controls beside the line, `<n> TABS` left out where it stands: it is counted apart.
  const shownTabsControlPx = widestPx(actions, TABS_CONTROL);
  const sizer = (part: StatusLinePart): number =>
    present[part] ? widestPx(line, `.popout-status__sizer [data-part="${part}"]`) : 0;
  return {
    headerPx: header.clientWidth,
    controlsPx:
      actions.getBoundingClientRect().width -
      line.getBoundingClientRect().width -
      shownTabsControlPx,
    tabsPx: header.querySelector(".dv-tabs-container")?.scrollWidth ?? 0,
    tabsControlPx: kept.tabsControlPx,
    partPx: {
      lock: sizer("lock"),
      mode: present.mode ? widestPx(line, ':scope > [aria-label="Mode"]') : 0,
      graphics: sizer("graphics"),
      utc: sizer("utc"),
      link: sizer("link"),
    },
    gapPx: pxOf(style.columnGap),
    paddingPx: kept.paddingPx,
    remPx,
  };
}

/**
 * A popout's status line (plan W03, Design note 17): the main window's status area, for the
 * operator at another monitor, who may not see the main window.
 *
 * @remarks
 * A draft for the guide's "Layout". Dockview lays a popout's grid out at the window's inner size,
 * so the line stands in the group header that holds the window's top-right corner, before its
 * `DOCK BACK`, which the lock takes away (plan W04, Design note 4), rather than in a strip of its
 * own over the grid. It draws {@link StatusArea}, as
 * `HeaderStrip` does, with the values `HeaderStrip` shows, from `StatusAreaContext`, so that the two
 * can't differ. Its clock runs on the main window's timers, which a minimized main window doesn't
 * throttle (Design note 6). It is a region of its own, "Status area", apart from its group's. It
 * starts with Lock View's mark, `LockMark` (plan W04, Design note 14), as the strip carries it
 * after its title.
 *
 * Where the header can't hold its tabs, the line and the controls whole, the line gives way (the UX
 * ruling val-w03-t10, {@link partsGivingWay}): the time, then the graphics mode banner, then the
 * tab strip's room, then the link status, never the mode banner or the lock's mark, which the fit
 * counts all the same, so that neither pushes a control in the header out (the UX ruling
 * val-w04-t5). Once the tabs clip, `<n> TABS` (plan W07, W07.T3) is counted at its widest form
 * beside the controls, whether it stands yet or not, and never among them, so that neither its
 * coming nor its going moves the fit. Each part counts at the widest
 * form it can take, measured in the line's own styles from a hidden sizer of every form, so that
 * none comes and goes with its readings; the link status stands in `StatusArea`'s slot, as wide
 * as its widest label, as in the header strip (the UX ruling val-w03-t10). It measures at each
 * render and at each resize of the header or itself, through its own window's `ResizeObserver`,
 * since a popout's splitter drags fire no layout change; and only once the popout's stylesheets
 * hold. With every part gone, no mode and no lock, the line holds nothing and names no region.
 */
export function PopoutStatusLine() {
  const status = useStatusArea();
  const graphicsShown = graphicsModeAnnunciation(useGraphicsStatus()) !== null;
  const locked = useViewLocked();
  const lineRef = useRef<HTMLElement>(null);
  const kept = useRef<Kept>({ paddingPx: 0, tabsControlPx: 0 });
  const fitRef = useRef<() => void>(() => undefined);
  const [cutCount, setCutCount] = useState(0);
  const cut: ReadonlySet<StatusAreaPart> = new Set(GIVE_WAY_ORDER.slice(0, cutCount));
  // Every part given way, no mode and no lock: the line holds nothing, so it names no region.
  const empty = cutCount === GIVE_WAY_ORDER.length && status.modeBanner === null && !locked;

  // Measures after each render, before paint, so that a part given way never shows for a frame.
  useLayoutEffect(() => {
    const present: Record<StatusLinePart, boolean> = {
      lock: locked,
      mode: status.modeBanner !== null,
      graphics: graphicsShown,
      utc: true,
      link: true,
    };
    fitRef.current = () => {
      const line = lineRef.current;
      // A popout's first render comes before Dockview has copied the stylesheets into its window,
      // where nothing measures as it will stand: the line measures once its own rule holds, which
      // its resize then tells.
      const view = line?.ownerDocument.defaultView ?? null;
      if (line === null || view === null || view.getComputedStyle(line).display !== "flex") {
        return;
      }
      const room = roomOf(line, present, kept.current);
      if (room !== null) {
        setCutCount((previous) => partsGivingWay(room, previous));
      }
    };
    fitRef.current();
  });
  useEffect(() => {
    const line = lineRef.current;
    const header = line?.closest<HTMLElement>(".dv-tabs-and-actions-container") ?? null;
    const view = line?.ownerDocument.defaultView ?? null;
    // A window without one, such as a test's popout, re-fits at each render alone.
    if (line === null || header === null || view === null || !("ResizeObserver" in view)) {
      return undefined;
    }
    const observer = new view.ResizeObserver(() => {
      // At once, before the frame paints, so that a resize never shows the line uncut for a frame.
      flushSync(() => {
        fitRef.current();
      });
    });
    observer.observe(header);
    observer.observe(line);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <section
      ref={lineRef}
      className={empty ? "popout-status popout-status--empty" : "popout-status"}
      aria-label={empty ? undefined : "Status area"}
    >
      <LockMark />
      <StatusArea linkStatus={status.linkStatus} modeBanner={status.modeBanner} cut={cut} />
      <div className="popout-status__sizer" aria-hidden="true">
        <span className="lock-mark" data-part="lock">
          {VIEW_LOCKED}
        </span>
        <p className="field" data-part="utc">
          <span className="field__label">UTC</span>
          <span className="field__value">{UTC_FORM}</span>
        </p>
        {GRAPHICS_FORMS.map((form) => (
          <span key={form} className="console__banner" data-part="graphics">
            {form}
          </span>
        ))}
        {LINK_FORMS.map((form) => (
          <span key={form} className="annunciator" data-part="link">
            {form}
          </span>
        ))}
        <span className="control dock-tabs">
          <span className="dock-tabs__count">{TABS_COUNT_FORM}</span> TABS
        </span>
      </div>
    </section>
  );
}
