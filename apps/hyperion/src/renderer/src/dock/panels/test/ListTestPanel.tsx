import { useId, useLayoutEffect, useState } from "react";
import type { KeyboardEvent, MouseEvent } from "react";

import { formatListPosition, formatNumber } from "../../../lib/format";
import { windowRange } from "../../../lib/windowRange";
import type { PanelProps } from "../../panelHost";
import { useHostValue } from "../../panelHost";
import { PanelStateKey, usePanelState } from "../../panelState";

/** The rows the list holds. */
const ROWS = 200;

/** Each row's height, rem, as `.list-test__row` sets it. */
const ROW_REM = 2;

/** The rows' 0-based indexes, each row's identity. */
const ROW_INDEXES = Array.from({ length: ROWS }, (_, index) => index);

/** The selected row's 0-based index, kept in the panel's store across a move or a hide. */
const SELECTED_ROW = new PanelStateKey("selected row", 0);

/** Where the list stands, as measured from its own element. */
interface ListView {
  readonly scrollTopPx: number;
  readonly viewportPx: number;
}

/** Whether an event's target is an element, read by its node type, not `instanceof`, since a popout's elements are its own realm's. */
function isElement(target: EventTarget | null): target is Element {
  return target !== null && "nodeType" in target && target.nodeType === 1;
}

/** Scrolls `list` the least that brings row `index` into view. */
function scrollToRow(list: HTMLElement, index: number, rowPx: number): void {
  const topPx = index * rowPx;
  const bottomPx = topPx + rowPx;
  if (topPx < list.scrollTop) {
    list.scrollTop = topPx;
  } else if (bottomPx > list.scrollTop + list.clientHeight) {
    list.scrollTop = bottomPx - list.clientHeight;
  }
}

/**
 * `LIST TEST`, a development panel: a long list with the guide's position and total
 * (`12-24 of 87`), for scrolling and the keyboard's focus in any window (the brainstorm's "Where
 * today's displays go").
 *
 * @remarks
 * A `listbox` of 200 rows of 2rem, moved by the arrows, Home, End, Page Up and Page Down; its
 * position is read at its host's rem and its selected row kept in its store. It reads nothing from
 * the global `window` or `document`.
 */
export function ListTestPanel({ host, store }: PanelProps) {
  const remPx = useHostValue(host.remPx);
  const [selected, setSelected] = usePanelState(store, SELECTED_ROW);
  const [list, setList] = useState<HTMLElement | null>(null);
  const [view, setView] = useState<ListView>({ scrollTopPx: 0, viewportPx: 0 });
  const baseId = useId();
  const rowPx = ROW_REM * remPx;

  // Measured at mount, at each scroll, and as the host's size or rem moves the list, neither of
  // which fires an event on the list itself; the selected row is brought into view first, so that
  // the list comes back on it.
  useLayoutEffect(() => {
    if (list === null) {
      return undefined;
    }
    scrollToRow(list, store.read(SELECTED_ROW), ROW_REM * host.remPx.get());
    const measure = (): void => {
      setView((previous) =>
        previous.scrollTopPx === list.scrollTop && previous.viewportPx === list.clientHeight
          ? previous
          : { scrollTopPx: list.scrollTop, viewportPx: list.clientHeight },
      );
    };
    measure();
    list.addEventListener("scroll", measure, { passive: true });
    const stops = [host.size.watch(measure), host.remPx.watch(measure)];
    return () => {
      list.removeEventListener("scroll", measure);
      for (const stop of stops) {
        stop();
      }
    };
  }, [list, host, store]);

  const range = windowRange(view.scrollTopPx, rowPx, view.viewportPx, ROWS, 0);
  const pageRows = range === null ? 1 : Math.max(1, range.lastVisible - range.firstVisible);

  const select = (index: number): void => {
    const row = Math.min(ROWS - 1, Math.max(0, index));
    setSelected(row);
    if (list !== null) {
      scrollToRow(list, row, rowPx);
      setView({ scrollTopPx: list.scrollTop, viewportPx: list.clientHeight });
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const moves: Readonly<Record<string, number>> = {
      ArrowDown: selected + 1,
      ArrowUp: selected - 1,
      PageDown: selected + pageRows,
      PageUp: selected - pageRows,
      Home: 0,
      End: ROWS - 1,
    };
    const next = moves[event.key];
    if (next === undefined || event.altKey || event.ctrlKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    select(next);
  };

  // One handler for the list, so that a row is an option chosen through it.
  const onClick = (event: MouseEvent<HTMLDivElement>): void => {
    const row = isElement(event.target) ? event.target.closest("[data-row]") : null;
    const index = row === null ? null : row.getAttribute("data-row");
    if (index !== null) {
      select(Number(index));
    }
  };

  return (
    <section className="list-test" aria-label="List test">
      <div
        ref={setList}
        className="list-test__rows"
        // A list laid out, scrolled and counted as the guide's lists are (`12-24 of 87`), which a
        // `select` can't be.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="listbox"
        aria-label="Rows"
        tabIndex={0}
        aria-activedescendant={`${baseId}-${selected}`}
        onKeyDown={onKeyDown}
        onClick={onClick}
      >
        {ROW_INDEXES.map((index) => (
          <div
            key={index}
            id={`${baseId}-${index}`}
            // An option of the listbox above, which no native element is.
            // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
            role="option"
            aria-selected={index === selected}
            className="list-test__row"
            data-row={index}
          >
            ROW <span className="list-test__number">{formatNumber(index + 1, 0)}</span>
          </div>
        ))}
      </div>
      {range === null ? null : (
        <p className="list-position">
          {formatListPosition(range.firstVisible, range.lastVisible, ROWS)}
        </p>
      )}
    </section>
  );
}
