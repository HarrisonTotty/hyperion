import type { IDockviewHeaderActionsProps } from "dockview-react";
import { useCallback, useSyncExternalStore } from "react";

import { dockBack, isPopoutOpening, onPopoutOpening, popOut } from "./popouts";

/** Where the group stands, heard on its moves between windows. */
function useLocationType(
  api: IDockviewHeaderActionsProps["api"],
): IDockviewHeaderActionsProps["api"]["location"]["type"] {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const disposable = api.onDidLocationChange(() => {
        onChange();
      });
      return () => {
        disposable.dispose();
      };
    },
    [api],
  );
  return useSyncExternalStore(subscribe, () => api.location.type);
}

/** Whether the group is shown, heard as Dockview shows or hides it. */
function useVisible(api: IDockviewHeaderActionsProps["api"]): boolean {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const disposable = api.onDidVisibilityChange(() => {
        onChange();
      });
      return () => {
        disposable.dispose();
      };
    },
    [api],
  );
  return useSyncExternalStore(subscribe, () => api.isVisible);
}

/**
 * The actions in a group's header (plan W03, Design note 9), the dock's
 * `rightHeaderActionsComponent`: `POP OUT` on a group of the main grid, which takes the group into
 * a window of its own, and `DOCK BACK` on a popout's, which puts it back in the main window.
 *
 * @remarks
 * Each is a control, at least 2rem square: it changes only what the console shows. Dockview 8.11.1's
 * tab menu takes no key, so these are the keyboard's way to pop out and dock back, Tab reaching
 * them from the group's tab strip. While a popout from the group opens, its action reads
 * `PENDING`, held back: `POP OUT` on a group of the main grid, so that a second press, or the tab's
 * menu, opens no second window, and `DOCK BACK` on a popout's group while one of its tabs pops
 * out, so that nothing docks back meanwhile (the UX ruling val-w03-t2-second). `aria-disabled`
 * holds it back rather than `disabled`, which would drop the focus mid-press. A group with no
 * panels, or hidden, such as the one a popped-out group leaves in the main grid, offers nothing,
 * so no control stands out of sight in the Tab order.
 */
export function DockHeaderActions({
  api,
  containerApi,
  group,
  panels,
}: IDockviewHeaderActionsProps) {
  const location = useLocationType(api);
  const visible = useVisible(api);
  const pending = useSyncExternalStore(onPopoutOpening, () => isPopoutOpening(group));
  let action: { readonly label: string; readonly act: () => void } | null;
  switch (location) {
    case "grid":
      action = {
        label: pending ? "PENDING" : "POP OUT",
        act: () => {
          void popOut(containerApi, group).catch((error: unknown) => {
            console.error("dock: the group could not be popped out", error);
          });
        },
      };
      break;
    case "popout":
      action = {
        label: pending ? "PENDING" : "DOCK BACK",
        act: () => {
          dockBack(containerApi, group);
        },
      };
      break;
    case "floating":
    case "edge":
      action = null;
      break;
  }
  return action === null || panels.length === 0 || !visible ? null : (
    <span className="dock-actions">
      <button
        type="button"
        className="control"
        aria-disabled={pending ? "true" : undefined}
        onClick={action.act}
      >
        {action.label}
      </button>
    </span>
  );
}
