/**
 * HYPERION's application menu as data (plan W01, W01.T5; Design notes 11 and 12): the skeleton of
 * the brainstorm's menu table, which W02, W03, W04 and W06 extend.
 *
 * @remarks
 * {@link menuTemplate} is pure: it returns a tree of {@link MenuEntry} data holding no function,
 * so that the menu is tested as data, and `electronTemplate` alone turns it into Electron's
 * template, its clicks going to one `dispatch` of {@link MenuAction}s. Main draws it afresh from a
 * new {@link MenuState} as the focused window or its full screen changes. W01 builds the items that
 * need no later plan: macOS's HYPERION menu, File's Settings… and Exit on Windows and Linux, Edit's
 * roles, View's full-screen item and Developer ▸, and Help. W04 adds Lock View, and disables the
 * items that change the layout under it.
 */

import type { DockReport, InterfaceScale, MenuCommand } from "../../preload/api";
import { steppedScale } from "../interfaceScale";
import type { FocusedWindow } from "./focusedWindow";
import { instrumentPanelsMenu } from "./instrumentPanels";
import type { HelpLink } from "./links";
import { layoutFileItems, stationLayoutsMenu } from "./stationLayouts";

/** The application's name, which the labels give: the roles' own read `app.name`, `hyperion`. */
export const APP_NAME = "HYPERION";

/** What the menu is drawn from: main's state at the moment it draws. */
export interface MenuState {
  /** A development build: `!app.isPackaged`. */
  readonly developmentBuild: boolean;
  /** Whether the development console is offered: on a development build, or with `--dev-console`. */
  readonly devConsoleOffered: boolean;
  /** Whether the focused window is full screen; `false` while no window has the focus. */
  readonly fullScreen: boolean;
  /**
   * The dock's last report main accepted (plan W02, W02.T7.a), or `null` before the first, which
   * View > Instrument Panels is drawn from (W02.T7.b).
   */
  readonly dock: DockReport | null;
  /**
   * The window that has the focus (plan W03, Design note 18), which File > Close Window closes: a
   * popout or the development console; on the main window, or with none, it is disabled.
   */
  readonly focusedWindow: FocusedWindow;
  /**
   * Main's copy of Lock View (plan W04, Design note 13): seeded at `ready` from the layout main read,
   * then each accepted report's. Lock View is checked from it, and the layout's items are disabled
   * under it.
   */
  readonly locked: boolean;
  /** The interface scale main read and saves (plan W03, Design note 14), which View steps. */
  readonly interfaceScale: InterfaceScale;
}

/** What an item of HYPERION's own asks of main when it is clicked. */
export type MenuAction =
  | { readonly kind: "open-dev-console" }
  | { readonly kind: "open-settings" }
  | { readonly kind: "open-link"; readonly link: HelpLink }
  /** Closes the development console's window (plan W03, Design note 18): File > Close Window's. */
  | { readonly kind: "close-dev-console" }
  /** A command for the dock, which main sends to the main window (plan W02, W02.T7.b). */
  | { readonly kind: "command"; readonly command: MenuCommand };

/** The Electron roles the menu's items take. */
export type MenuRole =
  | "about"
  | "services"
  | "hide"
  | "hideOthers"
  | "unhide"
  | "minimize"
  | "quit"
  | "undo"
  | "redo"
  | "cut"
  | "copy"
  | "paste"
  | "delete"
  | "selectAll"
  | "togglefullscreen"
  | "reload"
  | "toggleDevTools";

/** A menu of the bar, or a submenu. */
export interface MenuSubmenu {
  readonly kind: "submenu";
  readonly label: string;
  /** `false` greys it with its items, as Instrument Panels before the first report; else shown. */
  readonly enabled?: boolean;
  /** `help` for Help, which macOS gives its search field. */
  readonly role?: "help";
  readonly entries: readonly MenuEntry[];
}

/** An item Electron's role performs. */
export interface MenuRoleItem {
  readonly kind: "role";
  readonly role: MenuRole;
  /** Given where the role's own would name `hyperion` or miss the state; else the role's. */
  readonly label?: string;
  /** Hidden, its accelerator still working: macOS's Minimize, which no Window menu shows. */
  readonly hidden?: true;
}

/** An item of HYPERION's own, which dispatches its action. */
export interface MenuActionItem {
  readonly kind: "action";
  readonly label: string;
  readonly action: MenuAction;
  /** In Electron's form, such as `CmdOrCtrl+,`. */
  readonly accelerator?: string;
  readonly enabled: boolean;
}

/** A line between groups of items. */
export interface MenuSeparator {
  readonly kind: "separator";
}

/**
 * An item checked or not, which dispatches its action (plan W02, W02.T7.b): a panel's, checked
 * while it is shown. Main draws it from the state, so its click asks and the next draw answers.
 */
export interface MenuCheckboxItem {
  readonly kind: "checkbox";
  readonly label: string;
  readonly checked: boolean;
  readonly enabled: boolean;
  readonly action: MenuAction;
}

/** One of a group of items of which one is checked (W06's presets), which dispatches its action. */
export interface MenuRadioItem {
  readonly kind: "radio";
  readonly label: string;
  readonly checked: boolean;
  readonly enabled: boolean;
  readonly action: MenuAction;
}

/** One entry of the menu. */
export type MenuEntry =
  MenuSubmenu | MenuRoleItem | MenuActionItem | MenuCheckboxItem | MenuRadioItem | MenuSeparator;

const SEPARATOR: MenuSeparator = { kind: "separator" };

/** A role's item, with its label where one is given. */
function roleItem(role: MenuRole, label?: string): MenuRoleItem {
  return label === undefined ? { kind: "role", role } : { kind: "role", role, label };
}

/** An action's item. */
function actionItem(
  label: string,
  action: MenuAction,
  options: { readonly accelerator?: string; readonly enabled?: boolean } = {},
): MenuActionItem {
  return {
    kind: "action",
    label,
    action,
    ...(options.accelerator === undefined ? {} : { accelerator: options.accelerator }),
    enabled: options.enabled ?? true,
  };
}

/** Settings…, which stands disabled until the settings dialog exists (W03 writes its file). */
const SETTINGS = actionItem(
  "Settings…",
  { kind: "open-settings" },
  {
    accelerator: "CmdOrCtrl+,",
    enabled: false,
  },
);

/** About HYPERION, the role `about` on every platform (the about panel's options name it). */
const ABOUT = roleItem("about", `About ${APP_NAME}`);

/** macOS's application menu, first, in the brainstorm's order, Minimize hidden at its end. */
function hyperionMenu(): MenuSubmenu {
  return {
    kind: "submenu",
    label: APP_NAME,
    entries: [
      ABOUT,
      SEPARATOR,
      SETTINGS,
      SEPARATOR,
      roleItem("services"),
      SEPARATOR,
      roleItem("hide", `Hide ${APP_NAME}`),
      roleItem("hideOthers"),
      roleItem("unhide"),
      SEPARATOR,
      roleItem("quit", `Quit ${APP_NAME}`),
      // ⌘M, which macOS takes from a menu's item alone: there is no Window menu to hold it (plan
      // W06, W06.T7's validation).
      { kind: "role", role: "minimize", hidden: true },
    ],
  };
}

/** File > Close Window's accelerator (plan W03, Design note 18): ⌘W on macOS, Ctrl+W elsewhere. */
export const CLOSE_WINDOW_ACCELERATOR = "CmdOrCtrl+W";

/**
 * Close Window for the focused window (plan W03, Design note 18): a popout's docks it back through
 * the dock (`close-popout` with its name), the development console's closes that window, and on the
 * main window, or with none focused, it is disabled, so that a stray ⌘W or Ctrl+W never quits.
 *
 * @remarks
 * Under the lock a popout's is disabled too (plan W04, Design note 13), since closing it docks its
 * panels back; the console's stays enabled, that window being no part of the layout.
 */
function closeWindowItem(focused: FocusedWindow, locked: boolean): MenuActionItem {
  const accelerator = CLOSE_WINDOW_ACCELERATOR;
  // Assigned in each case, so that a new kind of window fails to compile here.
  let item: MenuActionItem;
  switch (focused.kind) {
    case "popout":
      item = actionItem(
        "Close Window",
        { kind: "command", command: { kind: "close-popout", name: focused.name } },
        { accelerator, enabled: !locked },
      );
      break;
    case "dev-console":
      item = actionItem("Close Window", { kind: "close-dev-console" }, { accelerator });
      break;
    case "main":
    case "none":
      // Disabled, so Electron neither clicks it nor takes its accelerator; its action closes only
      // a console that stands.
      item = actionItem(
        "Close Window",
        { kind: "close-dev-console" },
        { accelerator, enabled: false },
      );
      break;
  }
  return item;
}

/**
 * File: Import Layout… and Export Layout… (plan W06, W06.T6), then Close Window on every platform
 * (plan W03, Design note 18), then Settings… and Exit on Windows and Linux.
 */
function fileMenu(state: MenuState, macOS: boolean): MenuSubmenu {
  const closeWindow = closeWindowItem(state.focusedWindow, state.locked);
  const head = [...layoutFileItems(state.dock, state.locked), SEPARATOR, closeWindow];
  return {
    kind: "submenu",
    label: "File",
    entries: macOS ? head : [...head, SEPARATOR, SETTINGS, SEPARATOR, roleItem("quit", "Exit")],
  };
}

/** Edit: the brainstorm's seven roles, on which text fields depend (macOS's ⌘C and ⌘V). */
function editMenu(): MenuSubmenu {
  return {
    kind: "submenu",
    label: "Edit",
    entries: [
      roleItem("undo"),
      roleItem("redo"),
      SEPARATOR,
      roleItem("cut"),
      roleItem("copy"),
      roleItem("paste"),
      roleItem("delete"),
      SEPARATOR,
      roleItem("selectAll"),
    ],
  };
}

/**
 * Developer ▸'s items (Design note 10): the console where it is offered, and Reload and Toggle
 * Developer Tools on a development build alone.
 */
function developerEntries(state: MenuState): readonly MenuEntry[] {
  return [
    ...(state.devConsoleOffered
      ? [actionItem("Development Console", { kind: "open-dev-console" })]
      : []),
    ...(state.developmentBuild
      ? [roleItem("reload", "Reload"), roleItem("toggleDevTools", "Toggle Developer Tools")]
      : []),
  ];
}

/** View > Lock View's label (plan W04, Design note 13). */
export const LOCK_VIEW_LABEL = "Lock View";

/**
 * Lock View (plan W04, Design note 13), checked while locked. Its click sends `set-lock` with the
 * opposite of `locked`, the lock the menu was drawn from, not the item's own toggle, so that a
 * stale menu can't invert it.
 */
function lockViewItem(locked: boolean): MenuCheckboxItem {
  return {
    kind: "checkbox",
    label: LOCK_VIEW_LABEL,
    checked: locked,
    enabled: true,
    action: { kind: "command", command: { kind: "set-lock", locked: !locked } },
  };
}

/**
 * Actual Size, Zoom In and Zoom Out (plan W03, Design note 14): HYPERION's own items, not Electron's
 * zoom roles, each the command to set the scale it names, disabled where that is the scale already.
 */
function interfaceScaleEntries(scale: InterfaceScale): readonly MenuEntry[] {
  const item = (label: string, accelerator: string, to: InterfaceScale): MenuActionItem =>
    actionItem(
      label,
      { kind: "command", command: { kind: "set-interface-scale", scale: to } },
      { accelerator, enabled: to !== scale },
    );
  return [
    item("Actual Size", "CmdOrCtrl+0", 1),
    item("Zoom In", "CmdOrCtrl+=", steppedScale(scale, 1)),
    item("Zoom Out", "CmdOrCtrl+-", steppedScale(scale, -1)),
  ];
}

/**
 * View: Instrument Panels ▸ (plan W02, W02.T7.b), Station Layouts ▸ (plan W06, W06.T4) and Lock
 * View (plan W04), as the brainstorm's menu table orders them, then the interface scale's items
 * (plan W03), then the full-screen item, labelled by the focused window's state, then Developer ▸.
 */
function viewMenu(state: MenuState): MenuSubmenu {
  const developer: MenuSubmenu = {
    kind: "submenu",
    label: "Developer",
    entries: developerEntries(state),
  };
  return {
    kind: "submenu",
    label: "View",
    entries: [
      instrumentPanelsMenu(state.dock, state.developmentBuild, state.locked),
      stationLayoutsMenu(state.dock, state.locked),
      lockViewItem(state.locked),
      SEPARATOR,
      ...interfaceScaleEntries(state.interfaceScale),
      SEPARATOR,
      roleItem("togglefullscreen", state.fullScreen ? "Exit Full Screen" : "Enter Full Screen"),
      ...(developer.entries.length > 0 ? [SEPARATOR, developer] : []),
    ],
  };
}

/** Help's links, in their order. */
const HELP_ITEMS: ReadonlyArray<readonly [label: string, link: HelpLink]> = [
  [`${APP_NAME} Help`, "help"],
  ["Keyboard Shortcuts", "keyboard-shortcuts"],
  ["Report an Issue", "report-issue"],
];

/** Help: the repository's pages, then About on Windows and Linux. */
function helpMenu(macOS: boolean): MenuSubmenu {
  return {
    kind: "submenu",
    label: "Help",
    role: "help",
    entries: [
      ...HELP_ITEMS.map(([label, link]) => actionItem(label, { kind: "open-link", link })),
      ...(macOS ? [] : [SEPARATOR, ABOUT]),
    ],
  };
}

/**
 * The application menu for `state` on `platform`: HYPERION (macOS alone), File, Edit, View and
 * Help.
 */
export function menuTemplate(state: MenuState, platform: NodeJS.Platform): readonly MenuEntry[] {
  const macOS = platform === "darwin";
  return [
    ...(macOS ? [hyperionMenu()] : []),
    fileMenu(state, macOS),
    editMenu(),
    viewMenu(state),
    helpMenu(macOS),
  ];
}
