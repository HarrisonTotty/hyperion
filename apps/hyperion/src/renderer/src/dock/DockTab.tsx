import type { IDockviewPanelHeaderProps } from "dockview-react";
import { useCallback, useSyncExternalStore } from "react";

import { useViewLocked } from "./viewLock";

/** The panel's Dockview title, heard on its changes, or its ID where it has none. */
function useTitle(api: IDockviewPanelHeaderProps["api"]): string {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const disposable = api.onDidTitleChange(() => {
        onChange();
      });
      return () => {
        disposable.dispose();
      };
    },
    [api],
  );
  return useSyncExternalStore(subscribe, () => api.title ?? api.id);
}

/**
 * A dock panel's tab (plan W02, Design note 14): its title, a further copy's with its number
 * (`TEST PATTERN 2`), and its `HIDE` button.
 *
 * @remarks
 * The title is the panel's Dockview title, which also names Dockview's own tab around it, the `tab`
 * of the strip's `tablist`, so that what it reads and what it is called are one. The controller
 * sets it from the registry at each load and each panel it adds.
 *
 * `HIDE` hides the panel as Delete in its strip does, and the dock remembers its place (W02.T6). A
 * `tab`'s children are presentational, so the button takes no focus of its own (`tabIndex` -1):
 * Delete on the focused tab is the keyboard's and the screen reader's way to hide. The tab's menu
 * is the pointer's alone, since 8.11.1's menu takes no key: its items answer a click, and Enter
 * dismisses it.
 *
 * Under the lock (plan W04, Design note 4) the tab shows its title alone: no `HIDE`, and Delete on
 * it hides nothing either (`guardLockedTabKeys`), nor does its menu, which offers nothing. The tab
 * still switches, since a tab shown changes no layout (Decision 4).
 */
export function DockTab({ api }: IDockviewPanelHeaderProps) {
  const title = useTitle(api);
  const locked = useViewLocked();
  return (
    <span className="dock-tab">
      <span className="dock-tab__title">{title}</span>
      {locked ? null : <HideButton api={api} />}
    </span>
  );
}

interface HideButtonProps {
  readonly api: IDockviewPanelHeaderProps["api"];
}

/** A tab's `HIDE`, which hides its panel at its place. */
function HideButton({ api }: HideButtonProps) {
  return (
    <button
      type="button"
      className="dock-tab__hide"
      tabIndex={-1}
      // As Dockview's own close action does: no drag of the tab starts from it.
      onPointerDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        api.close();
      }}
    >
      HIDE
    </button>
  );
}
