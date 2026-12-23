import type { IDockviewHeaderActionsProps } from "dockview-react";
import { useCallback, useContext, useEffect, useRef, useSyncExternalStore } from "react";

import { focusTab } from "./dockKeys";
import { DockTabsControl } from "./DockTabsControl";
import { PopoutStatusLine } from "./PopoutStatusLine";
import { holdsPopoutCorner } from "./popoutCorner";
import { dockBack, isPopoutOpening, onPopoutOpening, popOut } from "./popouts";
import { useViewLocked, ViewLockContext } from "./viewLock";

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
 * Whether the group holds its popout window's top-right corner (Design note 17), heard at each
 * change of the dock's layout, a popout window's resize among them, so that a grid laid out before
 * its window had a size finds its corner then, and of the group's place.
 */
function useHoldsPopoutCorner(
  containerApi: IDockviewHeaderActionsProps["containerApi"],
  group: IDockviewHeaderActionsProps["group"],
): boolean {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const disposables = [
        containerApi.onDidLayoutChange(() => {
          onChange();
        }),
        group.api.onDidLocationChange(() => {
          onChange();
        }),
      ];
      return () => {
        for (const disposable of disposables) {
          disposable.dispose();
        }
      };
    },
    [containerApi, group],
  );
  return useSyncExternalStore(subscribe, () => holdsPopoutCorner(containerApi, group));
}

/**
 * Gives the focus to `group`'s shown tab where it is on `control` as the lock takes the control
 * away: as the lock comes, or, under it, as a pending popout ends, opened or not. An element
 * removed with the focus drops it to the page's body.
 *
 * @remarks
 * The lock's watchers and the openings' listeners are told as each changes, before React renders
 * the change, so the focus moves while the control still stands. A pending control stays under
 * the lock, and keeps the focus. A popout that opens has taken the focus to its own shown tab by
 * then, so the control no longer holds it.
 */
function useFocusOutAsLocked(
  control: { readonly current: HTMLButtonElement | null },
  group: IDockviewHeaderActionsProps["group"],
): void {
  const lock = useContext(ViewLockContext);
  useEffect(() => {
    if (lock === null) {
      return undefined;
    }
    const handOff = (): void => {
      const element = control.current;
      const shown = group.activePanel;
      if (
        lock.get() &&
        !isPopoutOpening(group) &&
        element !== null &&
        element.ownerDocument.activeElement === element &&
        shown !== undefined
      ) {
        focusTab(shown);
      }
    };
    const stops = [lock.watch(handOff), onPopoutOpening(handOff)];
    return () => {
      for (const stop of stops) {
        stop();
      }
    };
  }, [lock, control, group]);
}

/**
 * The actions in a group's header (plan W03, Design note 9), the dock's
 * `rightHeaderActionsComponent`: `POP OUT` on a group of the main grid, which takes the group into
 * a window of its own, and `DOCK BACK` on a popout's, which puts it back in the main window.
 *
 * @remarks
 * Each is a control, at least 2rem square: it changes only what the console shows. These are the
 * keyboard's way to pop out and dock back a whole group, Tab reaching them from the group's tab
 * strip; the tab's own menu (plan W07, W07.T4) pops out or docks back one tab. While a popout from the group opens, its action reads
 * `PENDING`, held back: `POP OUT` on a group of the main grid, so that a second press, or the tab's
 * menu, opens no second window, and `DOCK BACK` on a popout's group while one of its tabs pops
 * out, so that nothing docks back meanwhile (the UX ruling val-w03-t2-second). `aria-disabled`
 * holds it back rather than `disabled`, which would drop the focus mid-press. A group with no
 * panels, or hidden, such as the one a popped-out group leaves in the main grid, offers nothing,
 * so no control stands out of sight in the Tab order.
 *
 * The popout group that holds its window's top-right corner carries the popout's status line
 * before its `DOCK BACK` (Design note 17), so that the control keeps its place at the right of
 * every group. While the group's tab strip is wider than its room, `<n> TABS` stands first, by the
 * strip, and lists its tabs (plan W07, Design note 9).
 *
 * Under the lock (plan W04, Design note 4) neither `POP OUT` nor `DOCK BACK` is offered, and the
 * popout's status line and `<n> TABS`, which switches tabs alone, stay. A `PENDING` action stays,
 * held back as ever, so that a window on its way is still shown to be; and a focused action the
 * lock takes away, as it comes or as a pending popout ends under it, gives the focus to its
 * group's shown tab first.
 */
export function DockHeaderActions({
  api,
  containerApi,
  group,
  panels,
  activePanel,
}: IDockviewHeaderActionsProps) {
  const location = useLocationType(api);
  const visible = useVisible(api);
  const pending = useSyncExternalStore(onPopoutOpening, () => isPopoutOpening(group));
  const holdsCorner = useHoldsPopoutCorner(containerApi, group);
  const locked = useViewLocked();
  const control = useRef<HTMLButtonElement>(null);
  useFocusOutAsLocked(control, group);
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
  if (panels.length === 0 || !visible) {
    return null;
  }
  // Under the lock neither action is offered, though a pending one still shows its window on the
  // way; the popout's status line, in the same slot, and `<n> TABS` (plan W07) stand.
  const shown = action !== null && (!locked || pending) ? action : null;
  return (
    <div className="dock-actions">
      <DockTabsControl group={group.id} panels={panels} activePanel={activePanel} />
      {holdsCorner ? <PopoutStatusLine /> : null}
      {shown === null ? null : (
        <button
          ref={control}
          type="button"
          className="control"
          aria-disabled={pending ? "true" : undefined}
          onClick={shown.act}
        >
          {shown.label}
        </button>
      )}
    </div>
  );
}
