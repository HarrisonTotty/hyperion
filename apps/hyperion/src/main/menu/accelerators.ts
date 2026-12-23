/**
 * The menu's keys against the page's (plan W06, W06.T7; Design notes 12 and 13): the page's
 * chords, which no accelerator may bind, the accelerators the menu's roles carry on each platform,
 * and an accelerator as one platform reads it, so that the two sets are compared as the keyboard
 * meets them.
 *
 * @remarks
 * Every accelerator holds the primary modifier, `CmdOrCtrl` (⌘ on macOS, Ctrl elsewhere), or is the
 * full-screen role's F11 on Windows and Linux; none is a bare key, and none is F1 to F10. The page's
 * chords take Ctrl on every platform where they are written `Ctrl` (the dock's tabs), `CmdOrCtrl`
 * where they follow the platform (`VIEW`'s rate), or Shift with the dock's F6, so that on macOS
 * Ctrl+M and ⌘M are different chords. {@link PAGE_CHORDS} holds the keyboard path's chords too
 * (W07.T7): the move's Ctrl+M and the resize's Ctrl+Shift with each arrow.
 */

import type { MenuEntry, MenuRole } from "./template";

/**
 * The page's chords (Design note 13): the keys the page takes with a modifier or a function key, in
 * Electron's accelerator syntax, which no menu accelerator may bind on any platform. One entry a
 * chord, with what binds it, the keyboard path's among them (plan W07, W07.T7).
 */
export const PAGE_CHORDS: ReadonlyArray<string> = [
  // `VIEW`'s rate, on its focused canvas.
  "CmdOrCtrl+Up",
  "CmdOrCtrl+Down",
  // The dock's next and previous tab (W02): `key` with Ctrl alone, on every platform.
  "Ctrl+]",
  "Ctrl+[",
  // The dock's group focus (W02).
  "F6",
  "Shift+F6",
  // The dock's keyboard move (W07.T5.b): Ctrl on every platform, so that ⌘M stays Minimize.
  "Ctrl+M",
  // The dock's keyboard resize (W07.T6), its arrows by `key`.
  "Ctrl+Shift+Left",
  "Ctrl+Shift+Right",
  "Ctrl+Shift+Up",
  "Ctrl+Shift+Down",
];

/** An accelerator on each platform, or none there. */
interface RoleAccelerator {
  readonly darwin: string | null;
  readonly win32: string | null;
  readonly linux: string | null;
}

/** One accelerator on every platform. */
function everywhere(accelerator: string): RoleAccelerator {
  return { darwin: accelerator, win32: accelerator, linux: accelerator };
}

/**
 * The accelerators Electron 45 gives the roles the menu uses (`lib/browser/api/menu-item-roles.ts`),
 * which "Roles keep their own accelerators" (Design note 12) leaves as they are.
 *
 * @remarks
 * Linux's were read from Electron 45.1.0 at run time (`MenuItem.getDefaultRoleAccelerator`,
 * 2026-12-23); macOS's and Windows' branches follow the source, unrun on those platforms: the
 * owner's check by hand reads them.
 */
const ROLE_ACCELERATORS: Readonly<Record<MenuRole, RoleAccelerator | null>> = {
  about: null,
  services: null,
  hide: everywhere("Command+H"),
  hideOthers: everywhere("Command+Alt+H"),
  unhide: null,
  minimize: everywhere("CommandOrControl+M"),
  quit: { darwin: "CommandOrControl+Q", win32: null, linux: "CommandOrControl+Q" },
  undo: everywhere("CommandOrControl+Z"),
  redo: {
    darwin: "Shift+CommandOrControl+Z",
    win32: "Control+Y",
    linux: "Shift+CommandOrControl+Z",
  },
  cut: everywhere("CommandOrControl+X"),
  copy: everywhere("CommandOrControl+C"),
  paste: everywhere("CommandOrControl+V"),
  delete: null,
  selectAll: everywhere("CommandOrControl+A"),
  togglefullscreen: { darwin: "Control+Command+F", win32: "F11", linux: "F11" },
  reload: everywhere("CmdOrCtrl+R"),
  toggleDevTools: { darwin: "Alt+Command+I", win32: "Ctrl+Shift+I", linux: "Ctrl+Shift+I" },
};

/** A modifier's one name, as {@link chordOf} writes it, for each of Electron's spellings. */
function modifierOf(part: string, platform: NodeJS.Platform): string | null {
  switch (part.toLowerCase()) {
    case "cmdorctrl":
    case "commandorcontrol":
      return platform === "darwin" ? "Cmd" : "Ctrl";
    case "cmd":
    case "command":
      return "Cmd";
    case "ctrl":
    case "control":
      return "Ctrl";
    case "alt":
    case "option":
    case "altgr":
      return "Alt";
    case "shift":
      return "Shift";
    case "super":
    case "meta":
      // Electron reads both as ⌘ on macOS, and as the Windows or Super key elsewhere.
      return platform === "darwin" ? "Cmd" : "Super";
    default:
      return null;
  }
}

/**
 * A key's one name, as Electron reads it, whatever its case: `Plus` is `=`, the one key Electron
 * maps both to (`VKEY_OEM_PLUS`), and a named key takes its first letter upper (`Up`, `F6`).
 */
function keyOf(part: string): string {
  const lower = part.toLowerCase();
  if (lower === "plus" || lower === "=") {
    return "=";
  }
  return part.length === 1
    ? part.toUpperCase()
    : `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
}

/**
 * `accelerator` as the keyboard meets it on `platform`: its modifiers in one order, `CmdOrCtrl`
 * read as ⌘ on macOS and Ctrl elsewhere, then its key (`Ctrl+Shift+F6`, `Cmd+=`).
 */
export function chordOf(accelerator: string, platform: NodeJS.Platform): string {
  // A key that is `+` itself would split as an empty part: Electron names it `Plus`.
  const parts = accelerator.split("+");
  const key = parts.at(-1) ?? "";
  const order = ["Cmd", "Ctrl", "Alt", "Shift", "Super"];
  const modifiers = parts
    .slice(0, -1)
    .map((part) => modifierOf(part, platform) ?? part)
    .toSorted((a, b) => order.indexOf(a) - order.indexOf(b));
  return [...modifiers, keyOf(key)].join("+");
}

/**
 * Whether `chord`, as {@link chordOf} writes it, holds the platform's primary modifier: ⌘ on
 * macOS, Ctrl elsewhere. The full-screen role's F11 on Windows and Linux is the rule's one other
 * accelerator, which its callers allow by the role.
 */
export function holdsCommandKey(chord: string, platform: NodeJS.Platform): boolean {
  return chord
    .split("+")
    .slice(0, -1)
    .includes(platform === "darwin" ? "Cmd" : "Ctrl");
}

/** A role's own accelerator, Electron's: its item's label, or else its role, and the accelerator. */
export interface MenuRoleAccelerator {
  readonly source: "role";
  readonly role: MenuRole;
  readonly item: string;
  readonly accelerator: string;
}

/** The accelerator of one of HYPERION's own items, with the item's label. */
export interface MenuOwnAccelerator {
  readonly source: "own";
  readonly item: string;
  readonly accelerator: string;
}

/** One accelerator of the menu: a role's own, or one of HYPERION's own items'. */
export type MenuAccelerator = MenuRoleAccelerator | MenuOwnAccelerator;

/**
 * Every accelerator `entries` bind on `platform`: each of HYPERION's own items', and each role's
 * own (Electron's defaults), in the menu's order.
 */
export function menuAccelerators(
  entries: readonly MenuEntry[],
  platform: NodeJS.Platform,
): ReadonlyArray<MenuAccelerator> {
  return entries.flatMap((entry): ReadonlyArray<MenuAccelerator> => {
    // Assigned in each case, so that a new kind of entry fails to compile here.
    let bound: ReadonlyArray<MenuAccelerator>;
    switch (entry.kind) {
      case "submenu":
        bound = menuAccelerators(entry.entries, platform);
        break;
      case "role": {
        const byPlatform = ROLE_ACCELERATORS[entry.role];
        const accelerator =
          platform === "darwin" || platform === "win32"
            ? byPlatform?.[platform]
            : byPlatform?.linux;
        bound =
          accelerator === null || accelerator === undefined
            ? []
            : [{ source: "role", role: entry.role, item: entry.label ?? entry.role, accelerator }];
        break;
      }
      case "action":
        bound =
          entry.accelerator === undefined
            ? []
            : [{ source: "own", item: entry.label, accelerator: entry.accelerator }];
        break;
      case "checkbox":
      case "radio":
      case "separator":
        bound = [];
        break;
    }
    return bound;
  });
}
