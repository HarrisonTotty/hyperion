/**
 * Electron's side of the application menu (plan W01, W01.T5; Design note 11): the one place that
 * turns HYPERION's {@link MenuEntry} data into Electron's template, the dispatch of its actions,
 * and its drawing as the focused window and its full screen change.
 *
 * @remarks
 * Electron is reached through narrow interfaces that `app` and a `BrowserWindow` meet, as
 * `profileLaunch.ts` reaches it, and this module imports Electron's types alone, so that it is
 * tested without Electron.
 */

import type { MenuItemConstructorOptions } from "electron";

import type { DockReport, InterfaceScale, MenuCommand } from "../../preload/api";

import { isSafeExternalUrl } from "../navigation";
import { drawsAlike, type FocusedWindow } from "./focusedWindow";
import { HELP_LINKS, type HelpLink } from "./links";
import { type MenuAction, type MenuEntry, type MenuState, menuTemplate } from "./template";

/**
 * An item of Electron's template as this module makes it: Electron's own options, with a click
 * that takes nothing, since every click goes to the one dispatch.
 */
export interface ElectronMenuItem extends Omit<MenuItemConstructorOptions, "click" | "submenu"> {
  readonly click?: () => void;
  readonly submenu?: ElectronMenuItem[];
}

/**
 * A label as Electron shows it: `&` doubled, since Electron reads one as a mnemonic's mark on
 * Windows and Linux and takes `&&` for the character itself everywhere (three of the panel
 * system's categories hold one).
 */
function shownLabel(label: string): string {
  return label.replaceAll("&", "&&");
}

/** One entry in Electron's form. */
function electronItem(entry: MenuEntry, dispatch: (action: MenuAction) => void): ElectronMenuItem {
  let item: ElectronMenuItem;
  switch (entry.kind) {
    case "submenu":
      item = {
        label: shownLabel(entry.label),
        ...(entry.role === undefined ? {} : { role: entry.role }),
        ...(entry.enabled === undefined ? {} : { enabled: entry.enabled }),
        submenu: electronTemplate(entry.entries, dispatch),
      };
      break;
    case "role":
      item = {
        role: entry.role,
        ...(entry.label === undefined ? {} : { label: shownLabel(entry.label) }),
        // Electron's default on macOS, given so that a hidden item's key is never lost.
        ...(entry.hidden === true ? { visible: false, acceleratorWorksWhenHidden: true } : {}),
      };
      break;
    case "action": {
      const { action } = entry;
      item = {
        label: shownLabel(entry.label),
        ...(entry.accelerator === undefined ? {} : { accelerator: entry.accelerator }),
        enabled: entry.enabled,
        click: () => {
          dispatch(action);
        },
      };
      break;
    }
    case "checkbox":
    case "radio": {
      const { action } = entry;
      item = {
        type: entry.kind,
        label: shownLabel(entry.label),
        checked: entry.checked,
        enabled: entry.enabled,
        // Electron flips the mark on the click; main draws the menu again from its state after.
        click: () => {
          dispatch(action);
        },
      };
      break;
    }
    case "separator":
      item = { type: "separator" };
      break;
  }
  return item;
}

/**
 * Electron's template for `entries`: roles, accelerators, `enabled` and `checked` as given, each
 * label with its `&` doubled, and each action, checkbox and radio item's click dispatching its
 * action.
 */
export function electronTemplate(
  entries: readonly MenuEntry[],
  dispatch: (action: MenuAction) => void,
): ElectronMenuItem[] {
  return entries.map((entry) => electronItem(entry, dispatch));
}

/** What main does for the menu's actions. */
export interface MenuActionHandlers {
  /** Opens the development console, or raises the one that stands (`DevConsole.show`). */
  readonly showDevConsole: () => void;
  /** Closes the development console's window where one stands (`DevConsole.close`, plan W03). */
  readonly closeDevConsole: () => void;
  /** `shell.openExternal`. */
  readonly openExternal: (url: string) => Promise<void>;
  /**
   * Sends the dock a command, then draws the menu again from the last report (plan W02, W02.T7.b):
   * `dockIpc.ts`'s `dispatchMenuCommand`.
   */
  readonly sendCommand: (command: MenuCommand) => void;
  /** Reports a link the browser could not be given, with the link or the error. */
  readonly logError: (message: string, detail: unknown) => void;
}

/**
 * The menu's dispatch: the console's `show()`, and Help's pages through the external-link check
 * and the browser.
 *
 * @remarks
 * Settings… stands disabled until the settings dialog exists, so its action does nothing.
 *
 * @param links - Help's pages: {@link HELP_LINKS}, or a test's.
 */
export function menuDispatch(
  handlers: MenuActionHandlers,
  links: Readonly<Record<HelpLink, string>> = HELP_LINKS,
): (action: MenuAction) => void {
  return (action) => {
    switch (action.kind) {
      case "open-dev-console":
        handlers.showDevConsole();
        return;
      case "close-dev-console":
        handlers.closeDevConsole();
        return;
      case "open-settings":
        return;
      case "command":
        handlers.sendCommand(action.command);
        return;
      case "open-link": {
        const url = links[action.link];
        if (!isSafeExternalUrl(url)) {
          handlers.logError("menu: refused to open a link that is not a web page:", url);
          return;
        }
        void handlers.openExternal(url).catch((error: unknown) => {
          handlers.logError(`menu: failed to open ${url}:`, error);
        });
        return;
      }
    }
  };
}

/** A window whose full screen and closing the menu follows: a `BrowserWindow` meets it. */
export interface MenuWindow {
  isFullScreen(): boolean;
  on(event: "enter-full-screen", listener: () => void): unknown;
  on(event: "leave-full-screen", listener: () => void): unknown;
  on(event: "closed", listener: () => void): unknown;
}

/** The app's events the menu follows: Electron's `app` meets it. */
export interface MenuApp {
  on(
    event: "browser-window-created",
    listener: (event: unknown, window: MenuWindow) => void,
  ): unknown;
  on(event: "browser-window-focus", listener: () => void): unknown;
  on(event: "browser-window-blur", listener: () => void): unknown;
}

/** What the application menu is installed on: Electron's steps, and the launch's offer. */
export interface ApplicationMenuHost {
  readonly app: MenuApp;
  /** `BrowserWindow.getAllWindows()`: the windows made before the menu. */
  readonly windows: () => readonly MenuWindow[];
  /** `BrowserWindow.getFocusedWindow()`. */
  readonly focusedWindow: () => MenuWindow | null;
  readonly platform: NodeJS.Platform;
  /** `!app.isPackaged`. */
  readonly developmentBuild: boolean;
  /** `devConsoleOffer`'s `offered`. */
  readonly devConsoleOffered: boolean;
  /** The dock's last report main accepted, or `null` before the first (plan W02, W02.T7.a). */
  readonly dock: () => DockReport | null;
  /** Which window has the focus now (`focusedWindowOf`, plan W03, Design note 18). */
  readonly focused: () => FocusedWindow;
  /** Main's copy of Lock View now (`dockIpc.ts`' `LockCopy`, plan W04, Design note 13). */
  readonly locked: () => boolean;
  /** The interface scale main read and saves (plan W03, Design note 14). */
  readonly interfaceScale: () => InterfaceScale;
  /** Sets the menu: `Menu.setApplicationMenu(Menu.buildFromTemplate(template))`. */
  readonly setMenu: (template: ElectronMenuItem[]) => void;
  /** {@link menuDispatch}'s. */
  readonly dispatch: (action: MenuAction) => void;
}

/** The installed application menu. */
export interface ApplicationMenu {
  /** Draws the menu again from a new state, whether or not it has changed. */
  redraw(): void;
}

/** Whether two states draw the same menu. */
function sameMenuState(a: MenuState, b: MenuState): boolean {
  return (
    a.developmentBuild === b.developmentBuild &&
    a.devConsoleOffered === b.devConsoleOffered &&
    a.fullScreen === b.fullScreen &&
    // A report main accepts is a new object, so it redraws; the same one doesn't.
    a.dock === b.dock &&
    drawsAlike(a.focusedWindow, b.focusedWindow) &&
    a.locked === b.locked &&
    a.interfaceScale === b.interfaceScale
  );
}

/**
 * Sets the application menu, and draws it again from a new {@link MenuState} as a window gains or
 * loses the focus or any window, made before or after, enters or leaves full screen (Design note
 * 11) or closes (plan W03, Design note 18).
 *
 * @remarks
 * A state that draws the menu already drawn is skipped, so that a focus change alone does not
 * reset the menu bar on Windows and Linux, where `setApplicationMenu` sets every window's. The
 * listeners last as long as the app: the menu is an ordinary launch's, for its whole life.
 */
export function installApplicationMenu(host: ApplicationMenuHost): ApplicationMenu {
  let drawn: MenuState | null = null;
  const stateNow = (): MenuState => ({
    developmentBuild: host.developmentBuild,
    devConsoleOffered: host.devConsoleOffered,
    fullScreen: host.focusedWindow()?.isFullScreen() === true,
    dock: host.dock(),
    focusedWindow: host.focused(),
    locked: host.locked(),
    interfaceScale: host.interfaceScale(),
  });
  const draw = (state: MenuState): void => {
    drawn = state;
    host.setMenu(electronTemplate(menuTemplate(state, host.platform), host.dispatch));
  };
  const follow = (): void => {
    const state = stateNow();
    if (drawn === null || !sameMenuState(drawn, state)) {
      draw(state);
    }
  };
  const watch = (window: MenuWindow): void => {
    window.on("enter-full-screen", follow);
    window.on("leave-full-screen", follow);
    // A window closed, a focused popout among them, may hand the focus on with no focus event
    // (plan W03, Design note 18): Close Window then follows the window that has it.
    window.on("closed", follow);
  };
  for (const window of host.windows()) {
    watch(window);
  }
  host.app.on("browser-window-created", (_event, window) => {
    watch(window);
  });
  host.app.on("browser-window-focus", follow);
  host.app.on("browser-window-blur", follow);
  draw(stateNow());
  return {
    redraw: () => {
      draw(stateNow());
    },
  };
}
