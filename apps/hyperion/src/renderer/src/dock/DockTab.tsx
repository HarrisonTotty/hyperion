import type { IDockviewPanelHeaderProps } from "dockview-react";
import { useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";

import { VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import { DockContext } from "./dockContext";
import { DockMenu, type DockMenuItem } from "./DockMenu";
import { fixedValue } from "./panelHost";
import { tabMenuItems } from "./tabMenu";
import { useViewLocked, ViewLockContext } from "./viewLock";

/** The lock where none is given, as on a test's tab: never locked. */
const NO_LOCK = fixedValue(false);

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
 * Delete on the focused tab is the keyboard's and the screen reader's way to hide.
 *
 * The tab's menu is HYPERION's own (plan W07, Design note 10): a {@link DockMenu} under the tab, in
 * its own document, with the focus in it, at the tab's `contextmenu`, which a right click,
 * Shift+F10 and the menu key on the focused tab each send, and VoiceOver's VO+Shift+M. Its items
 * are {@link tabMenuItems}', each with its key; Escape gives the focus back to the tab.
 *
 * Under the lock (plan W04, Design note 4) the tab shows its title alone: no `HIDE`, and Delete on
 * it hides nothing either (`guardLockedTabKeys`). It opens no menu, and its `contextmenu` speaks
 * the refusal, `VIEW LOCKED` (plan W07, Design note 11); a menu open as the lock comes closes. The
 * tab still switches, since a tab shown changes no layout (Decision 4).
 */
export function DockTab({ api, containerApi }: IDockviewPanelHeaderProps) {
  const title = useTitle(api);
  const group = useGroup(api);
  const locked = useViewLocked();
  const lock = useContext(ViewLockContext) ?? NO_LOCK;
  const announcer = useContext(DockContext)?.announcer ?? null;
  const rootRef = useRef<HTMLSpanElement>(null);
  // The menu while it is open: the tab it stands under, Dockview's own tab element, which holds the
  // focus and takes the `contextmenu`; its items as they stood when it opened; and a count of its
  // openings, so that a second opens it afresh, its focus on its first item again.
  const [menu, setMenu] = useState<TabMenu | null>(null);

  // On the tab element Dockview made for the panel's group of the moment: each group makes its own,
  // and a move, a pop out or a dock back puts the tab in a new one, its menu closed.
  useEffect(() => {
    const tab = rootRef.current?.closest<HTMLElement>(".dv-tab") ?? null;
    const panel = containerApi.getPanel(api.id);
    if (tab === null || panel === undefined || !group.element.contains(tab)) {
      return undefined;
    }
    const contextMenu = (event: MouseEvent): void => {
      // Never the page's own menu, nor Dockview's, which the dock gives no items.
      event.preventDefault();
      if (lock.get()) {
        announcer?.announce(VIEW_LOCKED_REFUSAL_SPOKEN);
        return;
      }
      const items = tabMenuItems({ api: containerApi, panel }, lock);
      setMenu((open) => ({ anchor: tab, group, items, opening: (open?.opening ?? 0) + 1 }));
    };
    // A primary press on the tab shows it and closes its menu, which the menu leaves to its opener.
    const pointerDown = (event: PointerEvent): void => {
      if (event.button === 0) {
        setMenu(null);
      }
    };
    tab.addEventListener("contextmenu", contextMenu);
    tab.addEventListener("pointerdown", pointerDown);
    return () => {
      tab.removeEventListener("contextmenu", contextMenu);
      tab.removeEventListener("pointerdown", pointerDown);
    };
  }, [api, containerApi, group, lock, announcer]);

  // A menu open as the lock comes closes, nothing on it may change the layout then; the focus in it
  // goes back to its tab, as Escape gives it back.
  useEffect(
    () =>
      lock.watch(() => {
        if (!lock.get()) {
          return;
        }
        setMenu((open) => {
          const focused = open?.anchor.ownerDocument.activeElement ?? null;
          if (open !== null && (focused?.closest('[role="menu"]') ?? null) !== null) {
            open.anchor.focus();
          }
          return null;
        });
      }),
    [lock],
  );

  return (
    <span ref={rootRef} className="dock-tab">
      <span className="dock-tab__title">{title}</span>
      {locked ? null : <HideButton api={api} />}
      {/* A menu of the group the tab has left is gone with that group's tab element. */}
      {menu === null || menu.group !== group || locked ? null : (
        <DockMenu
          key={menu.opening}
          anchor={menu.anchor}
          label={title}
          items={menu.items}
          onClose={() => {
            setMenu(null);
          }}
        />
      )}
    </span>
  );
}

/** A tab's open menu: its anchor and the anchor's group, its items as it opened, and its opening. */
interface TabMenu {
  readonly anchor: HTMLElement;
  readonly group: IDockviewPanelHeaderProps["api"]["group"];
  readonly items: ReadonlyArray<DockMenuItem>;
  readonly opening: number;
}

/** The panel's group, heard as the panel moves to another, as Dockview gives the tab a new one. */
function useGroup(
  api: IDockviewPanelHeaderProps["api"],
): IDockviewPanelHeaderProps["api"]["group"] {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const disposables = [api.onDidGroupChange(onChange), api.onDidLocationChange(onChange)];
      return () => {
        for (const disposable of disposables) {
          disposable.dispose();
        }
      };
    },
    [api],
  );
  return useSyncExternalStore(subscribe, () => api.group);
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
