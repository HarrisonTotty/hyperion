import type { IDockviewHeaderActionsProps } from "dockview-react";
import { useCallback, useState, useSyncExternalStore } from "react";

import { dockBack, popOut } from "./popouts";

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

/**
 * The actions in a group's header (plan W03, Design note 9), the dock's
 * `rightHeaderActionsComponent`: `POP OUT` on a group of the main grid, which takes the group into
 * a window of its own, and `DOCK BACK` on a popout's, which puts it back in the main window.
 *
 * @remarks
 * Each is a control, at least 2rem square: it changes only what the console shows. Dockview 8.11.1's
 * tab menu takes no key, so these are the keyboard's way to pop out and dock back, Tab reaching
 * them from the group's tab strip. While its window opens, `POP OUT` reads `PENDING`, held back,
 * so that a second press opens no second window.
 */
export function DockHeaderActions({ api, containerApi, group }: IDockviewHeaderActionsProps) {
  const location = useLocationType(api);
  const [pending, setPending] = useState(false);
  let action: { readonly label: string; readonly act: () => void } | null;
  switch (location) {
    case "grid":
      action = {
        label: pending ? "PENDING" : "POP OUT",
        act: () => {
          if (pending) {
            return;
          }
          setPending(true);
          void popOut(containerApi, group)
            .catch((error: unknown) => {
              console.error("dock: the group could not be popped out", error);
            })
            .finally(() => {
              setPending(false);
            });
        },
      };
      break;
    case "popout":
      action = {
        label: "DOCK BACK",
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
  return action === null ? null : (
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
