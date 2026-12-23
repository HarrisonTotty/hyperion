import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

import { StatusText } from "../components/StatusText";
import { formatListPosition } from "../lib/format";

/** One item of a {@link DockMenu}. */
export interface DockMenuItem {
  /** What it does, upper case. */
  readonly label: string;
  /** Its key, shown on it and read as its description: `DELETE`, `CTRL+M` or `⌃M`; none, `null`. */
  readonly keys: ReactNode | null;
  /** Where given, it is a `menuitemradio` (the TABS list), checked or not. */
  readonly checked?: boolean;
  /**
   * Where given, why it can't be done now (`NOT AVAILABLE: no group to take LIST TEST`): it keeps
   * its place and the arrows reach it, held back, showing this in place of its keys and read as its
   * description, and choosing it does nothing (the guide's rule for a disabled control).
   */
  readonly heldBack?: string;
  /** Does it, once the menu has closed and given the focus back to its anchor. */
  readonly run: () => void;
}

/** What a {@link DockMenu} opens with. */
export interface DockMenuProps {
  /** The control or tab the menu opens from: it stands under it, in its document. */
  readonly anchor: HTMLElement;
  /** The menu's accessible name. */
  readonly label: string;
  readonly items: ReadonlyArray<DockMenuItem>;
  /** Called as the menu closes, so that its opener stops rendering it. */
  readonly onClose: () => void;
  /**
   * Whether a press on the anchor, and the focus going to it, are its opener's, which toggles the
   * menu there (`<n> TABS`); else they close the menu, as a press outside it does (a tab's). False
   * unless given.
   */
  readonly anchorToggles?: boolean;
}

/** The items' selector: a menu's `menuitem`s and `menuitemradio`s. */
const ITEMS = '[role="menuitem"], [role="menuitemradio"]';

/** Whether an event's target is a node, of whatever realm: a popout's is its own window's. */
function isNode(target: EventTarget | null): target is Node {
  return target !== null && "nodeType" in target;
}

/** The menu's items in order, and the index of the one with the focus, or -1. */
function itemsOf(menu: HTMLElement): { readonly items: HTMLElement[]; readonly at: number } {
  const items = [...menu.querySelectorAll<HTMLElement>(ITEMS)];
  return { items, at: items.findIndex((item) => item === menu.ownerDocument.activeElement) };
}

/** The items wholly or partly in view of a list that scrolls, 0-based, inclusive. */
interface InView {
  readonly first: number;
  readonly last: number;
  readonly total: number;
}

/** The items in view of `list`, or `null` while every item stands in it. */
function inViewOf(list: HTMLElement): InView | null {
  if (list.scrollHeight <= list.clientHeight) {
    return null;
  }
  const items = [...list.children].filter(
    (child): child is HTMLElement => "offsetTop" in child && typeof child.offsetTop === "number",
  );
  const top = list.scrollTop;
  const bottom = top + list.clientHeight;
  const first = items.findIndex((item) => item.offsetTop + item.offsetHeight > top);
  const last = items.findLastIndex((item) => item.offsetTop < bottom);
  return first < 0 || last < first ? null : { first, last, total: items.length };
}

/** Whether two readings of the items in view are one. */
function sameInView(a: InView | null, b: InView | null): boolean {
  return a === b || (a !== null && b !== null && a.first === b.first && a.last === b.last);
}

interface DockMenuEntryProps {
  readonly item: DockMenuItem;
  readonly onChoose: (item: DockMenuItem) => void;
}

/** One item, its keys its description, or, held back, why. */
function DockMenuEntry({ item, onChoose }: DockMenuEntryProps) {
  const keysId = useId();
  const radio = item.checked !== undefined;
  const { heldBack } = item;
  let described: ReactNode = null;
  if (heldBack !== undefined) {
    described = (
      <span id={keysId} className="dock-menu__reason" aria-hidden="true">
        <StatusText text={heldBack} />
      </span>
    );
  } else if (item.keys !== null) {
    // Out of the item's name, and its description by reference.
    described = (
      <span id={keysId} className="dock-menu__keys control__key" aria-hidden="true">
        {item.keys}
      </span>
    );
  }
  return (
    <button
      type="button"
      role={radio ? "menuitemradio" : "menuitem"}
      aria-checked={item.checked}
      // Held back rather than disabled, so that the arrows reach it and it can say why.
      aria-disabled={heldBack === undefined ? undefined : "true"}
      aria-describedby={described === null ? undefined : keysId}
      tabIndex={-1}
      className="dock-menu__item"
      onClick={() => {
        if (heldBack === undefined) {
          onChoose(item);
        }
      }}
    >
      {radio ? (
        <span className="dock-menu__mark" aria-hidden="true">
          {item.checked ? "•" : ""}
        </span>
      ) : null}
      <span className="dock-menu__label">{item.label}</span>
      {described}
    </button>
  );
}

/**
 * The dock's menu (plan W07, Design note 10): WAI-ARIA's menu, portalled into its anchor's own
 * document under the anchor and clamped into its window, the tab's menu and `<n> TABS`' list.
 *
 * @remarks
 * The focus goes to its first item. ↑ and ↓ move along its items, wrapping, Home and End go to its
 * ends, and Enter, Space or a click chooses one: the menu closes, the focus goes back to the anchor,
 * and the item runs, which may take the focus on. Escape, Tab and its window's blur close it, the
 * focus going back to the anchor; a pointer down outside it, on the anchor too unless the anchor
 * toggles it, and the focus leaving it by any other way (F6, Ctrl+]) close it, the focus going where
 * that puts it. Each item is a button at least 2rem high, its keys shown on it and read as its
 * description, out of its name; one held back keeps its place, says why in place of its keys, and
 * choosing it does nothing, the menu staying open. A list taller than its window, which it never runs past, scrolls,
 * the focused item kept in view, and shows the items in view and their total, `1-8 of 11`, as
 * every scrolling list does (`docs/frontend/ux-guidelines.md`, Layout).
 */
export function DockMenu({ anchor, label, items, onClose, anchorToggles = false }: DockMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const document = anchor.ownerDocument;
  // Where a list taller than its window stands, scrolled: the items in view and their total.
  const [inView, setInView] = useState<InView | null>(null);
  const readInView = useCallback(() => {
    const list = listRef.current;
    if (list !== null) {
      const next = inViewOf(list);
      setInView((was) => (sameInView(was, next) ? was : next));
    }
  }, []);
  // The latest close, so that the document's listeners stand for the menu's life.
  const closeRef = useRef(onClose);
  useLayoutEffect(() => {
    closeRef.current = onClose;
  });

  // Under the anchor, clamped into its window, before the menu paints; above it where it can't fit
  // below.
  useLayoutEffect(() => {
    const menu = menuRef.current;
    const view = document.defaultView;
    if (menu === null || view === null) {
      return;
    }
    const at = anchor.getBoundingClientRect();
    const size = menu.getBoundingClientRect();
    const left = Math.max(0, Math.min(at.left, view.innerWidth - size.width));
    const top =
      at.bottom + size.height <= view.innerHeight ? at.bottom : Math.max(0, at.top - size.height);
    menu.style.left = `${String(left)}px`;
    menu.style.top = `${String(top)}px`;
  }, [anchor, document]);

  useEffect(() => {
    menuRef.current?.querySelector<HTMLElement>(ITEMS)?.focus();
  }, []);

  // The list read again at each change of its size, through its own window's `ResizeObserver`,
  // which reads it first as it starts to watch.
  useEffect(() => {
    const list = listRef.current;
    const view = document.defaultView;
    if (list === null || view === null || !("ResizeObserver" in view)) {
      return undefined;
    }
    const observer = new view.ResizeObserver(readInView);
    observer.observe(list);
    return () => {
      observer.disconnect();
    };
  }, [document, readInView]);

  useEffect(() => {
    const view = document.defaultView;
    const closeBack = (): void => {
      anchor.focus();
      closeRef.current();
    };
    // The pointer's press moves the focus itself, to where it lands; put back on a tab anchor
    // first (W07.T4), it would have the strip's watcher scroll toward that tab meanwhile.
    const pointerDown = (event: PointerEvent): void => {
      const target = event.target;
      // The anchor's own press is its opener's to handle where it toggles the menu.
      if (
        isNode(target) &&
        (menuRef.current?.contains(target) === true || (anchorToggles && anchor.contains(target)))
      ) {
        return;
      }
      closeRef.current();
    };
    document.addEventListener("pointerdown", pointerDown, true);
    view?.addEventListener("blur", closeBack);
    return () => {
      document.removeEventListener("pointerdown", pointerDown, true);
      view?.removeEventListener("blur", closeBack);
    };
  }, [anchor, document, anchorToggles]);

  // The menu closes as the focus leaves it, wherever a key or the pointer takes it (F6, Ctrl+], a
  // tab's press): it is no menu the keyboard can reach once the focus has gone. The focus going to
  // an anchor that toggles is that anchor's to handle. A focus going nowhere is the window's blur,
  // which Chromium sends the focused item as a `focusout` before it sends the window its `blur`,
  // and which gives the focus back to the anchor there; or a press on what takes no focus, which
  // the press itself has closed the menu at.
  const focusOut = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;
    if (!isNode(next)) {
      return;
    }
    if (event.currentTarget.contains(next) || (anchorToggles && anchor.contains(next))) {
      return;
    }
    closeRef.current();
  };

  const choose = (item: DockMenuItem): void => {
    anchor.focus();
    onClose();
    item.run();
  };

  const keyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const menu = menuRef.current;
    if (menu === null) {
      return;
    }
    const { items: entries, at } = itemsOf(menu);
    let next: number | null = null;
    switch (event.key) {
      case "ArrowDown":
        next = (at + 1) % entries.length;
        break;
      case "ArrowUp":
        next = (at - 1 + entries.length) % entries.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = entries.length - 1;
        break;
      case "Escape":
      case "Tab":
        event.preventDefault();
        event.stopPropagation();
        anchor.focus();
        onClose();
        return;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
    entries[next]?.focus();
  };

  return createPortal(
    <div
      ref={menuRef}
      role="menu"
      aria-label={label}
      tabIndex={-1}
      className="dock-menu"
      onKeyDown={keyDown}
      onBlur={focusOut}
    >
      {/* Its items scroll where they can't all stand in the window, the focused one kept in view. */}
      <div ref={listRef} role="none" className="dock-menu__items" onScroll={readInView}>
        {items.map((item) => (
          <DockMenuEntry key={item.label} item={item} onChoose={choose} />
        ))}
      </div>
      {inView === null ? null : (
        // Seen, not read: a screen reader gives each item's place in the menu itself.
        <p className="list-position dock-menu__position" aria-hidden="true">
          {formatListPosition(inView.first, inView.last, inView.total)}
        </p>
      )}
    </div>,
    document.body,
  );
}
