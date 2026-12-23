import { describe, expect, it } from "vitest";

import type { InterfaceScale } from "../../preload/api";
import { INTERFACE_SCALES } from "../interfaceScale";
import { isSafeExternalUrl } from "../navigation";
import { HELP_LINKS } from "./links";
import {
  LOCK_VIEW_LABEL,
  type MenuActionItem,
  type MenuCheckboxItem,
  type MenuEntry,
  type MenuState,
  type MenuSubmenu,
  menuTemplate,
} from "./template";

/** A packaged build launched without `--dev-console`, its focused window not full screen. */
const PACKAGED: MenuState = {
  developmentBuild: false,
  devConsoleOffered: false,
  fullScreen: false,
  dock: null,
  focusedWindow: { kind: "none" },
  locked: false,
  interfaceScale: 1,
};

/** A development build, which offers the console. */
const DEVELOPMENT: MenuState = { ...PACKAGED, developmentBuild: true, devConsoleOffered: true };

/** The platforms the client runs on. */
const PLATFORMS = ["darwin", "win32", "linux"] as const;

/** File > Close Window for `state` on `platform`, or a failure where File has none. */
function closeWindow(state: MenuState, platform: NodeJS.Platform): MenuActionItem {
  const item = menu(menuTemplate(state, platform), "File").entries.find(
    (entry): entry is MenuActionItem => entry.kind === "action" && entry.label === "Close Window",
  );
  if (item === undefined) {
    throw new Error(`no Close Window in File on ${platform}`);
  }
  return item;
}

/** View > Lock View for `state` on `platform`, or a failure where View has none. */
function lockView(state: MenuState, platform: NodeJS.Platform): MenuCheckboxItem {
  const item = menu(menuTemplate(state, platform), "View").entries.find(
    (entry): entry is MenuCheckboxItem =>
      entry.kind === "checkbox" && entry.label === LOCK_VIEW_LABEL,
  );
  if (item === undefined) {
    throw new Error(`no Lock View in View on ${platform}`);
  }
  return item;
}

/** The platforms that share Windows' and Linux's menus. */
const NOT_MACOS = ["win32", "linux"] as const;

/** An entry as one line: its kind, and its role, label and action where it has them. */
function described(entry: MenuEntry): string {
  let line: string;
  switch (entry.kind) {
    case "submenu":
      line = `${entry.label} ▸`;
      break;
    case "role":
      line = entry.label === undefined ? `(${entry.role})` : `${entry.label} (${entry.role})`;
      line += entry.hidden === true ? " [hidden]" : "";
      break;
    case "action":
      line = `${entry.label} [${entry.action.kind}${entry.enabled ? "" : ", disabled"}]`;
      break;
    case "checkbox":
    case "radio":
      line = `${entry.checked ? "☑" : "☐"} ${entry.label} [${entry.action.kind}]`;
      break;
    case "separator":
      line = "—";
      break;
  }
  return line;
}

/** The bar's menus by label. */
function menus(entries: readonly MenuEntry[]): readonly MenuSubmenu[] {
  return entries.filter((entry): entry is MenuSubmenu => entry.kind === "submenu");
}

/** The menu labelled `label`, or a failure naming it. */
function menu(entries: readonly MenuEntry[], label: string): MenuSubmenu {
  const found = menus(entries).find((each) => each.label === label);
  if (found === undefined) {
    throw new Error(`no ${label} menu`);
  }
  return found;
}

describe("the application menu's template", () => {
  it("puts the HYPERION menu first on macOS alone, in the brainstorm's order", () => {
    const macOS = menuTemplate(PACKAGED, "darwin");
    const others = NOT_MACOS.map((platform) => menus(menuTemplate(PACKAGED, platform)));

    expect(menus(macOS).map((each) => each.label)).toEqual([
      "HYPERION",
      "File",
      "Edit",
      "View",
      "Help",
    ]);
    expect(menu(macOS, "HYPERION").entries.map(described)).toEqual([
      "About HYPERION (about)",
      "—",
      "Settings… [open-settings, disabled]",
      "—",
      "(services)",
      "—",
      "Hide HYPERION (hide)",
      "(hideOthers)",
      "(unhide)",
      "—",
      "Quit HYPERION (quit)",
      "(minimize) [hidden]",
    ]);
    expect(others.map((bar) => bar.map((each) => each.label))).toEqual([
      ["File", "Edit", "View", "Help"],
      ["File", "Edit", "View", "Help"],
    ]);
  });

  it("holds Settings… disabled, in File beside Exit on Windows and Linux", () => {
    const files = NOT_MACOS.map((platform) => menu(menuTemplate(DEVELOPMENT, platform), "File"));
    const settings = menu(menuTemplate(PACKAGED, "darwin"), "HYPERION").entries.find(
      (entry): entry is MenuActionItem => entry.kind === "action",
    );

    const fileEntries = [
      "Import Layout… [command, disabled]",
      "Export Layout… [command, disabled]",
      "—",
      "Close Window [close-dev-console, disabled]",
      "—",
      "Settings… [open-settings, disabled]",
      "—",
      "Exit (quit)",
    ];
    expect(files.map((file) => file.entries.map(described))).toEqual([fileEntries, fileEntries]);
    expect(settings?.accelerator).toBe("CmdOrCtrl+,");
    expect(files[0]?.entries[5]).toEqual(settings);
  });

  it("gives Edit its seven roles", () => {
    const edits = (["darwin", ...NOT_MACOS] as const).map((platform) =>
      menu(menuTemplate(PACKAGED, platform), "Edit").entries.flatMap((entry) =>
        entry.kind === "role" ? [entry.role] : [],
      ),
    );

    expect(edits).toEqual([
      ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"],
      ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"],
      ["undo", "redo", "cut", "copy", "paste", "delete", "selectAll"],
    ]);
  });

  it("offers Developer's three items on a development build, the console alone with --dev-console on a packaged one, and nothing otherwise", () => {
    const developer = (state: MenuState): readonly string[] | null => {
      const view = menu(menuTemplate(state, "linux"), "View");
      const found = menus(view.entries).find((each) => each.label === "Developer");
      return found === undefined ? null : found.entries.map(described);
    };

    expect([
      developer(DEVELOPMENT),
      developer({ ...PACKAGED, devConsoleOffered: true }),
      developer(PACKAGED),
    ]).toEqual([
      [
        "Development Console [open-dev-console]",
        "Reload (reload)",
        "Toggle Developer Tools (toggleDevTools)",
      ],
      ["Development Console [open-dev-console]"],
      null,
    ]);
    expect(menu(menuTemplate(PACKAGED, "linux"), "View").entries.map(described)).toEqual([
      "Instrument Panels ▸",
      "Station Layouts ▸",
      "☐ Lock View [command]",
      "—",
      "Actual Size [command, disabled]",
      "Zoom In [command]",
      "Zoom Out [command]",
      "—",
      "Enter Full Screen (togglefullscreen)",
    ]);
  });

  it("gives Zoom In and Zoom Out the next and previous steps", () => {
    const steps = INTERFACE_SCALES.map((interfaceScale) =>
      ["Zoom In", "Zoom Out"].map((label) => {
        const entry = menu(
          menuTemplate({ ...PACKAGED, interfaceScale }, "linux"),
          "View",
        ).entries.find((each) => each.kind === "action" && each.label === label);
        return entry?.kind === "action" && entry.action.kind === "command"
          ? `${entry.accelerator ?? ""} ${JSON.stringify(entry.action.command)}`
          : null;
      }),
    );

    expect(steps).toEqual([
      [
        'CmdOrCtrl+= {"kind":"set-interface-scale","scale":0.9}',
        'CmdOrCtrl+- {"kind":"set-interface-scale","scale":0.8}',
      ],
      [
        'CmdOrCtrl+= {"kind":"set-interface-scale","scale":1}',
        'CmdOrCtrl+- {"kind":"set-interface-scale","scale":0.8}',
      ],
      [
        'CmdOrCtrl+= {"kind":"set-interface-scale","scale":1.1}',
        'CmdOrCtrl+- {"kind":"set-interface-scale","scale":0.9}',
      ],
      [
        'CmdOrCtrl+= {"kind":"set-interface-scale","scale":1.25}',
        'CmdOrCtrl+- {"kind":"set-interface-scale","scale":1}',
      ],
      [
        'CmdOrCtrl+= {"kind":"set-interface-scale","scale":1.5}',
        'CmdOrCtrl+- {"kind":"set-interface-scale","scale":1.1}',
      ],
      [
        'CmdOrCtrl+= {"kind":"set-interface-scale","scale":1.5}',
        'CmdOrCtrl+- {"kind":"set-interface-scale","scale":1.25}',
      ],
    ]);
  });

  it("disables Zoom In at 150%, Zoom Out at 80% and Actual Size at 100%", () => {
    const disabled = (interfaceScale: InterfaceScale): readonly string[] =>
      menu(menuTemplate({ ...PACKAGED, interfaceScale }, "linux"), "View")
        .entries.filter((each) => each.kind === "action" && !each.enabled)
        .map(described);

    expect([disabled(0.8), disabled(1), disabled(1.5), disabled(1.1)]).toEqual([
      ["Zoom Out [command, disabled]"],
      ["Actual Size [command, disabled]"],
      ["Zoom In [command, disabled]"],
      [],
    ]);
  });

  it("labels the full-screen item by the focused window's state", () => {
    const item = (fullScreen: boolean): string | undefined =>
      menu(menuTemplate({ ...DEVELOPMENT, fullScreen }, "darwin"), "View")
        .entries.map(described)
        .find((each) => each.includes("Full Screen"));

    expect([item(false), item(true)]).toEqual([
      "Enter Full Screen (togglefullscreen)",
      "Exit Full Screen (togglefullscreen)",
    ]);
  });

  it("puts About in Help on Windows and Linux", () => {
    const helps = (["darwin", ...NOT_MACOS] as const).map((platform) =>
      menu(menuTemplate(PACKAGED, platform), "Help"),
    );

    expect(helps.map((help) => [help.role, help.entries.map(described)])).toEqual([
      [
        "help",
        [
          "HYPERION Help [open-link]",
          "Keyboard Shortcuts [open-link]",
          "Report an Issue [open-link]",
        ],
      ],
      [
        "help",
        [
          "HYPERION Help [open-link]",
          "Keyboard Shortcuts [open-link]",
          "Report an Issue [open-link]",
          "—",
          "About HYPERION (about)",
        ],
      ],
      [
        "help",
        [
          "HYPERION Help [open-link]",
          "Keyboard Shortcuts [open-link]",
          "Report an Issue [open-link]",
          "—",
          "About HYPERION (about)",
        ],
      ],
    ]);
  });

  it("links Help's items to https pages that pass the external-link check", () => {
    const links = menu(menuTemplate(PACKAGED, "linux"), "Help").entries.flatMap((entry) =>
      entry.kind === "action" && entry.action.kind === "open-link" ? [entry.action.link] : [],
    );
    const urls = links.map((link) => HELP_LINKS[link]);

    expect(links).toEqual(["help", "keyboard-shortcuts", "report-issue"]);
    expect(urls.map((url) => [new URL(url).protocol, isSafeExternalUrl(url)])).toEqual([
      ["https:", true],
      ["https:", true],
      ["https:", true],
    ]);
    expect(HELP_LINKS["keyboard-shortcuts"]).toMatch(/ux-guidelines\.md#controls-and-commanding$/u);
  });

  it("gives Close Window CmdOrCtrl+W in File on every platform", () => {
    expect(PLATFORMS.map((platform) => closeWindow(PACKAGED, platform).accelerator)).toEqual([
      "CmdOrCtrl+W",
      "CmdOrCtrl+W",
      "CmdOrCtrl+W",
    ]);
  });

  it("gives macOS a File menu holding the layout's files and Close Window", () => {
    expect(menu(menuTemplate(PACKAGED, "darwin"), "File").entries.map(described)).toEqual([
      "Import Layout… [command, disabled]",
      "Export Layout… [command, disabled]",
      "—",
      "Close Window [close-dev-console, disabled]",
    ]);
  });

  it("sends close-popout for a focused popout", () => {
    const state: MenuState = { ...PACKAGED, focusedWindow: { kind: "popout", name: "popout-g1" } };

    expect(PLATFORMS.map((platform) => closeWindow(state, platform))).toEqual(
      PLATFORMS.map(() => ({
        kind: "action",
        label: "Close Window",
        action: { kind: "command", command: { kind: "close-popout", name: "popout-g1" } },
        accelerator: "CmdOrCtrl+W",
        enabled: true,
      })),
    );
  });

  it("closes a focused development console", () => {
    const state: MenuState = { ...DEVELOPMENT, focusedWindow: { kind: "dev-console" } };

    expect([closeWindow(state, "linux").action, closeWindow(state, "linux").enabled]).toEqual([
      { kind: "close-dev-console" },
      true,
    ]);
  });

  it("disables Close Window on the main window", () => {
    const state: MenuState = { ...DEVELOPMENT, focusedWindow: { kind: "main" } };

    expect(PLATFORMS.map((platform) => closeWindow(state, platform).enabled)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("disables Close Window with no window focused", () => {
    expect(PLATFORMS.map((platform) => closeWindow(PACKAGED, platform).enabled)).toEqual([
      false,
      false,
      false,
    ]);
  });
});

describe("Lock View in the menu (plan W04)", () => {
  /** A packaged build's menu under the lock. */
  const LOCKED: MenuState = { ...PACKAGED, locked: true };

  it("checks Lock View while locked", () => {
    expect(
      PLATFORMS.map((platform) => [
        lockView(PACKAGED, platform).checked,
        lockView(LOCKED, platform).checked,
      ]),
    ).toEqual([
      [false, true],
      [false, true],
      [false, true],
    ]);
  });

  it("keeps Lock View enabled, locked or not", () => {
    expect([lockView(PACKAGED, "linux").enabled, lockView(LOCKED, "linux").enabled]).toEqual([
      true,
      true,
    ]);
  });

  it("sends set-lock with the opposite of the lock", () => {
    expect([lockView(PACKAGED, "darwin").action, lockView(LOCKED, "darwin").action]).toEqual([
      { kind: "command", command: { kind: "set-lock", locked: true } },
      { kind: "command", command: { kind: "set-lock", locked: false } },
    ]);
  });

  it("disables Close Window on a focused popout while locked", () => {
    const state: MenuState = { ...LOCKED, focusedWindow: { kind: "popout", name: "popout-g1" } };

    expect(PLATFORMS.map((platform) => closeWindow(state, platform).enabled)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("keeps Close Window enabled on the development console while locked", () => {
    const state: MenuState = {
      ...DEVELOPMENT,
      locked: true,
      focusedWindow: { kind: "dev-console" },
    };

    expect(
      PLATFORMS.map((platform) => [
        closeWindow(state, platform).action,
        closeWindow(state, platform).enabled,
      ]),
    ).toEqual(PLATFORMS.map(() => [{ kind: "close-dev-console" }, true]));
  });
});
