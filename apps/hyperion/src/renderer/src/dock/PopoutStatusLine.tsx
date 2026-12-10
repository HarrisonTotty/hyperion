import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { StatusArea, type StatusAreaPart } from "../components/StatusArea";
import { useStatusArea } from "../components/statusAreaContext";
import { graphicsModeAnnunciation, useGraphicsStatus } from "../view/engine/status";
import { GIVE_WAY_ORDER, partsGivingWay, type StatusLineRoom } from "./statusLineFit";

/** The element of each part in the line, by the accessible names the parts carry. */
function partElement(line: HTMLElement, part: StatusAreaPart): Element | null {
  let element: Element | null;
  switch (part) {
    case "mode":
      element = line.querySelector('[aria-label="Mode"]');
      break;
    case "graphics":
      element = line.querySelector('[aria-label="Graphics mode"]');
      break;
    case "utc":
      element = line.querySelector("time")?.closest(".field") ?? null;
      break;
    case "link":
      element = line.querySelector('[aria-label="Server link"]');
      break;
  }
  return element;
}

/** A length in CSS px from a computed style's value, 0 where it has none. */
function pxOf(value: string): number {
  const px = Number.parseFloat(value);
  return Number.isFinite(px) ? px : 0;
}

/**
 * The room the line stands in, read from Dockview's group header around it, or `null` where it
 * stands in none laid out: outside a dock, or in jsdom.
 */
function roomOf(line: HTMLElement, partPx: StatusLineRoom["partPx"]): StatusLineRoom | null {
  // The line stands in its popout's document, whose own window reads its styles.
  const view = line.ownerDocument.defaultView;
  const header = line.closest<HTMLElement>(".dv-tabs-and-actions-container");
  const actions = line.parentElement;
  if (view === null || header === null || actions === null || header.clientWidth === 0) {
    return null;
  }
  const style = view.getComputedStyle(line);
  return {
    headerPx: header.clientWidth,
    controlsPx: actions.getBoundingClientRect().width - line.getBoundingClientRect().width,
    tabsPx: header.querySelector(".dv-tabs-container")?.scrollWidth ?? 0,
    partPx,
    gapPx: pxOf(style.columnGap),
    paddingPx: pxOf(style.paddingLeft),
    remPx: pxOf(view.getComputedStyle(line.ownerDocument.documentElement).fontSize),
  };
}

/**
 * A popout's status line (plan W03, Design note 17): the main window's status area, for the
 * operator at another monitor, who may not see the main window.
 *
 * @remarks
 * A draft for the guide's "Layout". Dockview lays a popout's grid out at the window's inner size,
 * so the line stands in the group header that holds the window's top-right corner, before its
 * `DOCK BACK`, rather than in a strip of its own over the grid. It draws {@link StatusArea}, as
 * `HeaderStrip` does, with the values `HeaderStrip` shows, from `StatusAreaContext`, so that the two
 * can't differ. Its clock runs on the main window's timers, which a minimized main window doesn't
 * throttle (Design note 6). It is a region of its own, "Status area", apart from its group's.
 *
 * Where the header can't hold its tabs, the line and the controls whole, the line gives way (the UX
 * ruling val-w03-t10, {@link partsGivingWay}): the time, then the graphics mode banner, then the
 * tab strip's room, then the link status, never the mode banner. It reads the header at each
 * render and, through its own window's `ResizeObserver`, at each change of the header's size or
 * its own, since a popout's splitter drags fire no layout change. Each part counts at the widest it
 * has been, so that a shorter reading frees no room for another part to come back into. With every
 * part gone and no mode, the line holds nothing and names no region.
 */
export function PopoutStatusLine() {
  const status = useStatusArea();
  const graphicsShown = graphicsModeAnnunciation(useGraphicsStatus()) !== null;
  const lineRef = useRef<HTMLElement>(null);
  const widestPx = useRef<Record<StatusAreaPart, number>>({
    mode: 0,
    graphics: 0,
    utc: 0,
    link: 0,
  });
  // The padding as it stands with a part shown: an empty line has none.
  const paddingPx = useRef(0);
  const fitRef = useRef<() => void>(() => undefined);
  const [cutCount, setCutCount] = useState(0);
  const cut: ReadonlySet<StatusAreaPart> = new Set(GIVE_WAY_ORDER.slice(0, cutCount));
  // Every part given way, and no mode: the line holds nothing, so it names no region.
  const empty = cutCount === GIVE_WAY_ORDER.length && status.modeBanner === null;

  // Measures after each render, before paint, so that a part given way never shows for a frame.
  useLayoutEffect(() => {
    const present: Record<StatusAreaPart, boolean> = {
      mode: status.modeBanner !== null,
      graphics: graphicsShown,
      utc: true,
      link: true,
    };
    fitRef.current = () => {
      const line = lineRef.current;
      if (line === null) {
        return;
      }
      const partPx: Record<StatusAreaPart, number> = { mode: 0, graphics: 0, utc: 0, link: 0 };
      for (const part of ["mode", ...GIVE_WAY_ORDER] as const) {
        const shownPx = partElement(line, part)?.getBoundingClientRect().width ?? 0;
        widestPx.current[part] = Math.max(widestPx.current[part], shownPx);
        partPx[part] = present[part] ? widestPx.current[part] : 0;
      }
      const room = roomOf(line, partPx);
      if (room !== null) {
        paddingPx.current = Math.max(paddingPx.current, room.paddingPx);
        const fit = { ...room, paddingPx: paddingPx.current };
        setCutCount((previous) => partsGivingWay(fit, previous));
      }
    };
    fitRef.current();
  });
  useEffect(() => {
    const line = lineRef.current;
    const header = line?.closest<HTMLElement>(".dv-tabs-and-actions-container") ?? null;
    const view = line?.ownerDocument.defaultView ?? null;
    // jsdom, which the tests run in, has no ResizeObserver.
    if (line === null || header === null || view === null || !("ResizeObserver" in view)) {
      return undefined;
    }
    const observer = new view.ResizeObserver(() => {
      fitRef.current();
    });
    observer.observe(header);
    observer.observe(line);
    return () => {
      observer.disconnect();
    };
  }, []);
  return (
    <section ref={lineRef} className="popout-status" aria-label={empty ? undefined : "Status area"}>
      <StatusArea linkStatus={status.linkStatus} modeBanner={status.modeBanner} cut={cut} />
    </section>
  );
}
