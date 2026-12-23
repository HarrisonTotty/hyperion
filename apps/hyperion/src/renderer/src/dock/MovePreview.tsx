import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";

import { StatusText } from "../components/StatusText";
import type { MoveSide } from "./dockCommands";
import { type MoveState, type MoveWords, moveWords } from "./keyboardMove";
import type { MoveSession } from "./moveSession";
import { useHostValue } from "./panelHost";

/** The props of {@link MovePreview}. */
export interface MovePreviewProps {
  /** The dock's keyboard move, whose step the preview shows. */
  readonly move: MoveSession;
  readonly api: DockviewApi;
}

/** A box in a window, CSS px from its viewport's top left. */
interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * What the preview of a step stands over: a group, in its own document, and the part of it the
 * step chooses; outlined, but for `POP OUT`'s words alone over the moving panel's own group.
 */
interface PreviewTarget {
  readonly group: DockviewGroupPanel;
  readonly side: MoveSide;
  readonly outlined: boolean;
}

/** The accessible description of the moving tab (Design note 5). */
const MOVING_DESCRIPTION = "MOVING";

/** An element's box in its window, as a plain {@link Box}: a `DOMRect`'s parts are its getters. */
function boxOfElement(element: Element): Box {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { left, top, width, height };
}

/** The tab of `panel` in its group's strip, or none. */
function tabOf(api: DockviewApi, panel: string): HTMLElement | undefined {
  const group = api.getPanel(panel)?.group;
  if (group === undefined) {
    return undefined;
  }
  return [...group.model.tabsListElement.querySelectorAll<HTMLElement>(".dv-tab")].find(
    (tab) => group.model.getPanelForTab(tab)?.id === panel,
  );
}

/** The part of `box` a side chooses: its half on that side, or the whole for `INTO`. */
function sideOf(box: Box, side: MoveSide): Box {
  const halfWidth = box.width / 2;
  const halfHeight = box.height / 2;
  let part: Box;
  switch (side) {
    case "center":
      part = box;
      break;
    case "left":
      part = { ...box, width: halfWidth };
      break;
    case "right":
      part = { ...box, left: box.left + halfWidth, width: halfWidth };
      break;
    case "top":
      part = { ...box, height: halfHeight };
      break;
    case "bottom":
      part = { ...box, top: box.top + halfHeight, height: halfHeight };
      break;
  }
  return part;
}

/**
 * What the preview of `state` stands over (Design note 5): the target group, the chosen side's
 * half of it, or the whole for `INTO`; for `POP OUT`, which has no group, the moving panel's own
 * group, unoutlined. `null` where the group no longer stands.
 */
function targetOf(api: DockviewApi, state: MoveState): PreviewTarget | null {
  const targetId = state.kind === "sides" ? state.group.id : state.offer.groups[state.at]?.id;
  if (targetId === undefined) {
    const own = api.getPanel(state.panel)?.group;
    return own === undefined ? null : { group: own, side: "center", outlined: false };
  }
  const group = api.groups.find((each) => each.id === targetId);
  if (group === undefined) {
    return null;
  }
  return { group, side: state.kind === "sides" ? state.side : "center", outlined: true };
}

/** The props of {@link PreviewWords}. */
interface PreviewWordsProps {
  readonly words: MoveWords;
}

/**
 * A step's words on the preview's plate, their text `joinMoveWords`': the head and its place an
 * annunciation, the count's figures in B612 Mono as every number is (the guide's Typography,
 * `TRACKS PENDING 12 OF 261`), and the reason after a middle dot as `StatusText` sets a status.
 */
function PreviewWords({ words }: PreviewWordsProps) {
  const { head, place, reason } = words;
  return (
    <>
      <span className="status-text__state">
        {head}
        {place === null ? null : (
          <>
            {": "}
            <span className="status-text__figures">{String(place.at)}</span>
            {" OF "}
            <span className="status-text__figures">{String(place.total)}</span>
          </>
        )}
      </span>
      {reason === null ? null : (
        <>
          {" · "}
          <StatusText text={reason} />
        </>
      )}
    </>
  );
}

/**
 * The keyboard move's preview (plan W07, Design note 5): the drop overlay's look, a `0.125rem`
 * `--accent` outline with no fill, portalled into the target group's own document at its box,
 * around the group among the targets and around the chosen half, or the whole for `INTO`, among
 * the sides, its words centred on a panel's plate as the full group's refusal sets its own. The
 * moving tab takes a dashed `--accent` outline inside its focus ring and `MOVING` as its
 * accessible description, its width held.
 *
 * @remarks
 * The box is read from the group's own window after each step renders and at each of the group's
 * resizes there, and written to the preview's style: a box read as it renders would stand stale
 * after a resize. The preview and the tab's mark go as the move ends.
 */
export function MovePreview({ move, api }: MovePreviewProps) {
  const state = useHostValue(move.state);
  const preview = useRef<HTMLDivElement>(null);
  const moving = state?.panel ?? null;
  // On Dockview's own tab element, for as long as the move runs.
  useEffect(() => {
    const tab = moving === null ? undefined : tabOf(api, moving);
    if (tab === undefined) {
      return undefined;
    }
    tab.classList.add("dock-move-source");
    tab.setAttribute("aria-description", MOVING_DESCRIPTION);
    return () => {
      tab.classList.remove("dock-move-source");
      tab.removeAttribute("aria-description");
    };
  }, [api, moving]);
  useLayoutEffect(() => {
    const element = preview.current;
    const target = state === null ? null : targetOf(api, state);
    if (element === null || target === null) {
      return undefined;
    }
    const { group, side } = target;
    const place = (): void => {
      const box = sideOf(boxOfElement(group.element), side);
      element.style.left = `${String(box.left)}px`;
      element.style.top = `${String(box.top)}px`;
      element.style.width = `${String(box.width)}px`;
      element.style.height = `${String(box.height)}px`;
    };
    place();
    const view = group.element.ownerDocument.defaultView;
    // A window without one, such as a test's popout, places it at each step alone.
    if (view === null || !("ResizeObserver" in view)) {
      return undefined;
    }
    const observer = new view.ResizeObserver(place);
    observer.observe(group.element);
    return () => {
      observer.disconnect();
    };
  }, [api, state]);
  const target = state === null ? null : targetOf(api, state);
  if (state === null || target === null) {
    return null;
  }
  const words = moveWords(state, api.getPanel(state.panel)?.title ?? state.panel);
  return createPortal(
    <div
      ref={preview}
      className={
        target.outlined ? "dock-move-preview" : "dock-move-preview dock-move-preview--words"
      }
    >
      <p className="dock-move-preview__words">
        <PreviewWords words={words} />
      </p>
    </div>,
    target.group.element.ownerDocument.body,
  );
}
