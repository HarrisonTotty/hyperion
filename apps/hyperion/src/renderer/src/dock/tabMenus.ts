/**
 * Who opens each tab's menu (plan W07, Design note 10): one `contextmenu` listener in each dock
 * document, which finds the tab at the event and hands it to its panel's opener.
 *
 * @remarks
 * Dockview builds a new tab element around a panel's tab part at each move between groups, a pop
 * out and a dock back among them, so a listener on the element found once would stay on a
 * discarded one. The document's listener reads the tab where the event lands, by the panel ID its
 * part carries (`data-tab-panel`, `DockTab`).
 */

/** Opens a panel's tab menu under `tab`, Dockview's tab element, as a `contextmenu` reaches it. */
export type TabMenuOpener = (tab: HTMLElement) => void;

/** The dock's tab-menu openers, by panel ID, and the dock document setup that hears them. */
export interface TabMenuOpeners {
  /**
   * Registers the opener of panel `panel`'s tab menu.
   *
   * @returns Its removal.
   */
  register(panel: string, open: TabMenuOpener): () => void;
  /** A dock document setup (plan W03, Design note 15): hears each `contextmenu` on a tab there. */
  readonly setup: (document: Document) => () => void;
}

/** The attribute `DockTab`'s part carries, naming its panel. */
export const TAB_PANEL_ATTRIBUTE = "data-tab-panel";

/** Whether an event's target is an element, of whatever realm: a popout's is its own window's. */
function isElement(target: EventTarget | null): target is Element {
  return target !== null && "nodeType" in target && target.nodeType === 1;
}

/** Makes the dock's openers, one map for every dock document. */
export function createTabMenuOpeners(): TabMenuOpeners {
  const openers = new Map<string, TabMenuOpener>();
  return {
    register: (panel, open) => {
      openers.set(panel, open);
      return () => {
        if (openers.get(panel) === open) {
          openers.delete(panel);
        }
      };
    },
    setup: (document) => {
      const contextMenu = (event: MouseEvent): void => {
        const tab = isElement(event.target) ? event.target.closest<HTMLElement>(".dv-tab") : null;
        const panel = tab
          ?.querySelector(`[${TAB_PANEL_ATTRIBUTE}]`)
          ?.getAttribute(TAB_PANEL_ATTRIBUTE);
        const open = panel === null || panel === undefined ? undefined : openers.get(panel);
        if (tab === null || open === undefined) {
          return;
        }
        // Never the page's own menu, nor Dockview's, which the dock gives no items.
        event.preventDefault();
        open(tab);
      };
      document.addEventListener("contextmenu", contextMenu);
      return () => {
        document.removeEventListener("contextmenu", contextMenu);
      };
    },
  };
}
