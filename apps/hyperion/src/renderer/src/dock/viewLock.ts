/**
 * Lock View in the renderer (plan W04, Design notes 1, 2 and 5): the one lock, which the dock, the
 * header strip and every panel's host read, Dockview's options for it, and the commands it refuses.
 *
 * @remarks
 * The renderer owns the layout, so it owns the lock: `MainWindow` makes it from the layout main
 * answered and gives it by {@link ViewLockContext}, and main keeps only a copy, from the dock's
 * report. Whatever reads it in a popout runs in the opener's React tree, portalled there, so no
 * popout needs a message of its own. The lock is the client's preference (Decision 6): no layout
 * the dock restores sets it.
 */

import { createContext, useContext } from "react";

import type { DockCommand } from "./dockCommands";
import { fixedValue, type HostValue, useHostValue } from "./panelHost";

/** Lock View in the renderer: a watched value, as a panel's host reads it, which the dock sets. */
export interface ViewLock extends HostValue<boolean> {
  /** Sets the lock, telling the watchers where it changes. */
  set(locked: boolean): void;
}

/** A lock that starts at `locked`, and tells its watchers once for each change. */
export function createViewLock(locked: boolean): ViewLock {
  let current = locked;
  const watchers = new Set<() => void>();
  return {
    get: () => current,
    watch: (onChange) => {
      // A fresh wrapper, so that one function watching twice is two watches, each undone alone.
      const watcher = (): void => {
        onChange();
      };
      watchers.add(watcher);
      return () => {
        watchers.delete(watcher);
      };
    },
    set: (next) => {
      if (next === current) {
        return;
      }
      current = next;
      for (const watcher of watchers) {
        watcher();
      }
    },
  };
}

/** Given by `MainWindow` around the header strip and the dock; `null` on the development console. */
export const ViewLockContext = createContext<ViewLock | null>(null);

/** The lock where none is given: never locked. */
const NO_LOCK: HostValue<boolean> = fixedValue(false);

/** Whether the view is locked, re-rendering as it changes; `false` where no lock is given. */
export function useViewLocked(): boolean {
  return useHostValue(useContext(ViewLockContext) ?? NO_LOCK);
}

/** Dockview's two options for the lock, which `Dock` passes as props (Design note 2). */
export interface LockOptions {
  /** Disables every sash, in the main grid and every popout's. */
  readonly locked: boolean;
  /** Turns both drag backends off on every tab and group header, and refuses the drop overlays. */
  readonly disableDnd: boolean;
}

/** Dockview's options for `locked`: both, always together. */
export function lockOptions(locked: boolean): LockOptions {
  return { locked, disableDnd: locked };
}

/**
 * Whether the lock refuses `command` (Design note 5): a show, a hide, a new copy, a popout's
 * docking back, the keyboard's move and resize (plan W07, Design note 11) and W06's wholesale
 * changes (applying a preset, Reset to Default, Restore Previous Layout and Import Layout…) change
 * the layout and are refused; the lock itself, a focus, the interface scale (W03.T4), saving and
 * deleting a preset (W06.T5) and Export Layout… (W06.T6), which move no panel, are not.
 *
 * @remarks
 * An exhaustive switch with no default, so that a command kind a later plan adds fails to compile
 * until it is classed here, as each of W03's, W04's, W06's and W07's kinds is.
 */
export function lockRefuses(command: DockCommand): boolean {
  let refused: boolean;
  switch (command.kind) {
    case "toggle-panel":
    case "new-copy":
    case "close-popout":
    case "move-panel":
    case "apply-preset":
    case "reset-layout":
    case "restore-previous":
    case "import-layout":
    case "resize-group":
      refused = true;
      break;
    case "focus-panel":
    case "set-lock":
    case "set-interface-scale":
    case "save-preset":
    case "delete-preset":
    case "export-layout":
      refused = false;
      break;
  }
  return refused;
}
