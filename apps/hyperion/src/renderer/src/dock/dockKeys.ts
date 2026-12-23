/**
 * The dock's own keys (plan W02, Design note 2), which the free Dockview lacks: F6 and Shift+F6 to
 * the next or previous group, Ctrl+] and Ctrl+[ to the next or previous tab of the focused group.
 *
 * @remarks
 * The tab strip's own keys stand: the arrows, Home and End move the focus along a strip, Enter and
 * Space show a tab, Delete and Backspace hide it. Keyboard docking is commercial in 8.11.1 and not
 * built (the plan's Risks).
 */

import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";

import { isTextEntry } from "../lib/textEntry";
import { focusedGroupIn } from "./groupFocus";

/**
 * The groups standing in `document`, the main window's grid's or a popout's (plan W03, W03.T3), in
 * F6's order, left to right and top to bottom, as its grid nests them: a split view places each
 * view's element at its index. A group holding no panel, as the place a popped-out group leaves in
 * the main grid, is passed over.
 */
export function groupsInOrder(
  api: DockviewApi,
  document: Document,
): ReadonlyArray<DockviewGroupPanel> {
  return api.groups
    .filter((group) => group.element.ownerDocument === document && group.activePanel !== undefined)
    .toSorted((a, b) =>
      (a.element.compareDocumentPosition(b.element) & a.element.DOCUMENT_POSITION_FOLLOWING) === 0
        ? 1
        : -1,
    );
}

/**
 * The group holding `document`'s focus, a GPU panel's content beside the grid included
 * (`groupFocus.ts`), else the dock's active group where it stands in `document`: a key pressed in
 * one window never steps another's tabs.
 */
function focusedGroup(api: DockviewApi, document: Document): DockviewGroupPanel | undefined {
  const active = api.activeGroup;
  return (
    focusedGroupIn(api, document) ??
    (active?.element.ownerDocument === document ? active : undefined)
  );
}

/** Shows `panel` and puts the focus on its tab, in its group's own document. */
export function focusTab(panel: IDockviewPanel): void {
  panel.api.setActive();
  const tab = panel.group.element.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  tab?.focus();
}

/**
 * The tab to take the focus as `item`, a tab or a group, leaves its window's document, read before
 * it goes (plan W07, W07.T4): for a tab, the next of its group, else the one before, as Delete
 * gives it in the strip; else the shown tab of the next group there, in F6's order, else of the one
 * before; `undefined` where no other group stands there.
 */
export function focusHeirOf(
  api: DockviewApi,
  item: IDockviewPanel | DockviewGroupPanel,
): IDockviewPanel | undefined {
  const group = "panels" in item ? item : item.group;
  if (!("panels" in item)) {
    const tabs = group.panels;
    const at = tabs.indexOf(item);
    const next = tabs[at + 1] ?? tabs[at - 1];
    if (next !== undefined) {
      return next;
    }
  }
  const groups = groupsInOrder(api, group.element.ownerDocument);
  const at = groups.indexOf(group);
  return (groups[at + 1] ?? groups[at - 1])?.activePanel;
}

/**
 * Runs `leave`, which takes `item`, a tab or a group, out of its window's document, and gives the
 * focus it drops there to the tab {@link focusHeirOf} read before it went (plan W07, W07.T4).
 *
 * @remarks
 * Chromium gives the focus of an element leaving its page to nothing, the body, while the window
 * keeps the system's focus, so that the strip's keys would do nothing until F6. A focus `leave`
 * doesn't drop, on another tab or in a panel's content, stays where it is.
 *
 * @example
 * handFocusOn(api, panel, () => {
 *   panel.api.moveTo({ group: api.addGroup({ direction: "right" }) });
 * });
 */
export function handFocusOn(
  api: DockviewApi,
  item: IDockviewPanel | DockviewGroupPanel,
  leave: () => void,
): void {
  const page = ("panels" in item ? item : item.group).element.ownerDocument;
  const heir = focusHeirOf(api, item);
  leave();
  const { activeElement, body } = page;
  if (heir !== undefined && (activeElement === null || activeElement === body)) {
    focusTab(heir);
  }
}

/** The entry `step` places from `current` in `entries`, wrapping. */
function stepped<T>(
  entries: ReadonlyArray<T>,
  current: T | undefined,
  step: 1 | -1,
): T | undefined {
  if (entries.length === 0) {
    return undefined;
  }
  const at = current === undefined ? -1 : entries.indexOf(current);
  const from = at < 0 ? (step === 1 ? -1 : 0) : at;
  return entries[(from + step + entries.length) % entries.length];
}

/** A step a key press asks of the dock: to the next or previous group, or tab of a group. */
interface DockStep {
  readonly of: "group" | "tab";
  readonly step: 1 | -1;
}

/** The step a key press asks of the groups or the tabs, or `null` for a press the dock leaves. */
function stepOf(event: KeyboardEvent): DockStep | null {
  if (event.altKey || event.metaKey) {
    return null;
  }
  if (event.key === "F6" && !event.ctrlKey) {
    return { of: "group", step: event.shiftKey ? -1 : 1 };
  }
  // By `key`, never by `code`: on German QWERTZ the `+` key stands at `BracketRight`, where Ctrl is
  // Zoom In (W03). Ctrl alone, on every platform.
  if (event.ctrlKey && !event.shiftKey && (event.key === "]" || event.key === "[")) {
    return { of: "tab", step: event.key === "]" ? 1 : -1 };
  }
  return null;
}

/**
 * Listens on `document` for the dock's keys until the returned function is called.
 *
 * @remarks
 * A press in a text field is left alone, the field's own. F6 steps through the groups of the
 * window it is pressed in. W03 runs it on every dock document.
 */
export function watchDockKeys(document: Document, api: DockviewApi): () => void {
  const pressed = (event: KeyboardEvent): void => {
    const step = stepOf(event);
    if (step === null || isTextEntry(event.target)) {
      return;
    }
    const current = focusedGroup(api, document);
    let target: IDockviewPanel | undefined;
    switch (step.of) {
      case "group":
        target = stepped(groupsInOrder(api, document), current, step.step)?.activePanel;
        break;
      case "tab":
        target =
          current === undefined
            ? undefined
            : stepped(current.panels, current.activePanel, step.step);
        break;
    }
    if (target !== undefined) {
      event.preventDefault();
      focusTab(target);
    }
  };
  document.addEventListener("keydown", pressed);
  return () => {
    document.removeEventListener("keydown", pressed);
  };
}
