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

/** The main grid's groups in its order, left to right and top to bottom, as its layout nests them. */
function groupsInGridOrder(api: DockviewApi): ReadonlyArray<DockviewGroupPanel> {
  const ids: string[] = [];
  const visit = (node: ReturnType<DockviewApi["toJSON"]>["grid"]["root"]): void => {
    if (Array.isArray(node.data)) {
      for (const child of node.data) {
        visit(child);
      }
    } else {
      ids.push(node.data.id);
    }
  };
  visit(api.toJSON().grid.root);
  return ids.flatMap((id) => api.groups.filter((group) => group.id === id));
}

/** The group holding `document`'s focus, else the dock's active group. */
function focusedGroup(api: DockviewApi, document: Document): DockviewGroupPanel | undefined {
  const focused = document.activeElement;
  return api.groups.find((group) => group.element.contains(focused)) ?? api.activeGroup;
}

/** Shows `panel` and puts the focus on its tab, in its group's own document. */
export function focusTab(panel: IDockviewPanel): void {
  panel.api.setActive();
  const tab = panel.group.element.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
  tab?.focus();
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
 * A press in a text field is left alone, the field's own. W03 runs it on every dock document.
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
        target = stepped(groupsInGridOrder(api), current, step.step)?.activePanel;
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
