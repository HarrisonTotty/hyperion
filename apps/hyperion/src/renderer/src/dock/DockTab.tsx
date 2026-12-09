import type { IDockviewPanelHeaderProps } from "dockview-react";
import { useCallback, useSyncExternalStore } from "react";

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
 * (`TEST PATTERN 2`).
 *
 * @remarks
 * The title is the panel's Dockview title, which also names Dockview's own tab around it, the `tab`
 * of the strip's `tablist`, so that what it reads and what it is called are one. The controller
 * sets it from the registry at each load and each panel it adds. T6 adds the tab's `HIDE`.
 */
export function DockTab({ api }: IDockviewPanelHeaderProps) {
  const title = useTitle(api);
  return (
    <span className="dock-tab">
      <span className="dock-tab__title">{title}</span>
    </span>
  );
}
