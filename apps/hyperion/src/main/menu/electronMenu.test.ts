import { describe, expect, it, vi } from "vitest";

import {
  type ElectronMenuItem,
  electronTemplate,
  installApplicationMenu,
  type MenuApp,
  menuDispatch,
  type MenuWindow,
} from "./electronMenu";
import type { DockReport, MenuCommand } from "../../preload/api";
import type { FocusedWindow } from "./focusedWindow";
import { HELP_LINKS } from "./links";
import { type MenuAction, type MenuEntry, menuTemplate } from "./template";

/** The item reached by following `labels` down the template's submenus. */
function itemAt(
  template: readonly ElectronMenuItem[],
  labels: readonly string[],
): ElectronMenuItem {
  const [label, ...rest] = labels;
  const item = template.find((each) => each.label === label);
  if (item === undefined) {
    throw new Error(`no item ${String(label)}`);
  }
  return rest.length === 0 ? item : itemAt(item.submenu ?? [], rest);
}

describe("Electron's template of the menu", () => {
  it("dispatches an action item's action when clicked", () => {
    const dispatch = vi.fn<(action: MenuAction) => void>();
    const template = electronTemplate(
      menuTemplate(
        {
          developmentBuild: true,
          devConsoleOffered: true,
          fullScreen: false,
          dock: null,
          focusedWindow: { kind: "none" },
          locked: false,
          interfaceScale: 1,
        },
        "linux",
      ),
      dispatch,
    );
    itemAt(template, ["View", "Developer", "Development Console"]).click?.();
    itemAt(template, ["Help", "Report an Issue"]).click?.();

    expect(dispatch.mock.calls).toEqual([
      [{ kind: "open-dev-console" }],
      [{ kind: "open-link", link: "report-issue" }],
    ]);
  });

  it("dispatches a checkbox's command on its click", () => {
    const dispatch = vi.fn<(action: MenuAction) => void>();
    const command = { kind: "toggle-panel", panel: "list-test" } as const;
    const [item] = electronTemplate(
      [
        {
          kind: "checkbox",
          label: "LIST TEST",
          checked: true,
          enabled: true,
          action: { kind: "command", command },
        },
      ],
      dispatch,
    );
    item?.click?.();

    expect([item?.type, item?.checked, dispatch.mock.calls]).toEqual([
      "checkbox",
      true,
      [[{ kind: "command", command }]],
    ]);
  });

  it("doubles an ampersand, which Electron reads as a mnemonic's mark", () => {
    const [item] = electronTemplate(
      [{ kind: "submenu", label: "Tactical & Military", entries: [] }],
      () => {},
    );

    expect(item?.label).toBe("Tactical && Military");
  });

  it("keeps roles, labels, accelerators and enabled as given", () => {
    const entries: readonly MenuEntry[] = [
      {
        kind: "submenu",
        label: "Help",
        role: "help",
        entries: [
          { kind: "role", role: "about", label: "About HYPERION" },
          { kind: "separator" },
          {
            kind: "action",
            label: "Settings…",
            action: { kind: "open-settings" },
            accelerator: "CmdOrCtrl+,",
            enabled: false,
          },
        ],
      },
      { kind: "submenu", label: "Edit", entries: [{ kind: "role", role: "selectAll" }] },
      // Greyed, as Instrument Panels is before the dock's first report and in a built run.
      { kind: "submenu", label: "Instrument Panels", enabled: false, entries: [] },
    ];

    expect(electronTemplate(entries, () => {})).toEqual([
      {
        label: "Help",
        role: "help",
        submenu: [
          { role: "about", label: "About HYPERION" },
          { type: "separator" },
          {
            label: "Settings…",
            accelerator: "CmdOrCtrl+,",
            enabled: false,
            click: expect.any(Function),
          },
        ],
      },
      { label: "Edit", submenu: [{ role: "selectAll" }] },
      { label: "Instrument Panels", enabled: false, submenu: [] },
    ]);
  });

  it("hides an item whose accelerator it keeps working", () => {
    expect(electronTemplate([{ kind: "role", role: "minimize", hidden: true }], () => {})).toEqual([
      { role: "minimize", visible: false, acceleratorWorksWhenHidden: true },
    ]);
  });
});

describe("the menu's dispatch", () => {
  it("sends a command for the dock", () => {
    const sendCommand = vi.fn<(command: MenuCommand) => void>();
    menuDispatch({
      showDevConsole: () => {},
      closeDevConsole: () => {},
      openExternal: () => Promise.resolve(),
      sendCommand,
      logError: () => {},
    })({ kind: "command", command: { kind: "new-copy", panel: "test-pattern" } });

    expect(sendCommand.mock.calls).toEqual([[{ kind: "new-copy", panel: "test-pattern" }]]);
  });

  it("opens the console, Help's pages in the browser, and nothing for Settings…", () => {
    const showDevConsole = vi.fn<() => void>();
    const openExternal = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve());
    const dispatch = menuDispatch({
      showDevConsole,
      closeDevConsole: () => {},
      openExternal,
      sendCommand: () => {},
      logError: () => {},
    });
    dispatch({ kind: "open-dev-console" });
    dispatch({ kind: "open-settings" });
    dispatch({ kind: "open-link", link: "help" });

    expect([showDevConsole.mock.calls.length, openExternal.mock.calls]).toEqual([
      1,
      [[HELP_LINKS.help]],
    ]);
  });

  it("closes the development console on close-dev-console", () => {
    const showDevConsole = vi.fn<() => void>();
    const closeDevConsole = vi.fn<() => void>();
    const dispatch = menuDispatch({
      showDevConsole,
      closeDevConsole,
      openExternal: () => Promise.resolve(),
      sendCommand: () => {},
      logError: () => {},
    });
    dispatch({ kind: "close-dev-console" });

    expect([closeDevConsole.mock.calls.length, showDevConsole.mock.calls.length]).toEqual([1, 0]);
  });

  it("reports a page the browser could not be given", async () => {
    const logError = vi.fn<(message: string, detail: unknown) => void>();
    const failure = new Error("no browser");
    menuDispatch({
      showDevConsole: () => {},
      closeDevConsole: () => {},
      openExternal: () => Promise.reject(failure),
      sendCommand: () => {},
      logError,
    })({ kind: "open-link", link: "keyboard-shortcuts" });
    await vi.waitFor(() => {
      expect(logError).toHaveBeenCalled();
    });

    expect(logError.mock.calls).toEqual([
      [`menu: failed to open ${HELP_LINKS["keyboard-shortcuts"]}:`, failure],
    ]);
  });
});

describe("the menu's dispatch, refusing", () => {
  it("refuses a link that is not a web page", () => {
    const logError = vi.fn<(message: string, detail: unknown) => void>();
    const openExternal = vi.fn<(url: string) => Promise<void>>(() => Promise.resolve());
    menuDispatch(
      {
        showDevConsole: () => {},
        closeDevConsole: () => {},
        openExternal,
        sendCommand: () => {},
        logError,
      },
      { ...HELP_LINKS, help: "file:///etc/passwd" },
    )({ kind: "open-link", link: "help" });

    expect([openExternal.mock.calls.length, logError.mock.calls]).toEqual([
      0,
      [["menu: refused to open a link that is not a web page:", "file:///etc/passwd"]],
    ]);
  });
});

/** A window as the menu follows it, entering and leaving full screen, and closing, on demand. */
class FakeWindow implements MenuWindow {
  #fullScreen = false;
  readonly #listeners: Array<() => void> = [];
  readonly #closed: Array<() => void> = [];

  isFullScreen(): boolean {
    return this.#fullScreen;
  }

  on(event: "enter-full-screen" | "leave-full-screen" | "closed", listener: () => void): this {
    (event === "closed" ? this.#closed : this.#listeners).push(listener);
    return this;
  }

  /** Enters or leaves full screen, as Electron reports it. */
  setFullScreen(fullScreen: boolean): void {
    this.#fullScreen = fullScreen;
    for (const listener of this.#listeners) {
      listener();
    }
  }

  /** Closes, as Electron reports it, with no focus event of its own. */
  close(): void {
    for (const listener of this.#closed) {
      listener();
    }
  }
}

/** The app's events, emitted on demand. */
class FakeApp implements MenuApp {
  readonly #created: Array<(event: unknown, window: MenuWindow) => void> = [];
  readonly #focus: Array<(event: unknown, window: MenuWindow) => void> = [];

  on(
    event: "browser-window-created" | "browser-window-focus" | "browser-window-blur",
    listener: (event: unknown, window: MenuWindow) => void,
  ): this {
    (event === "browser-window-created" ? this.#created : this.#focus).push(listener);
    return this;
  }

  /** A window is made. */
  create(window: MenuWindow): void {
    for (const listener of this.#created) {
      listener({}, window);
    }
  }

  /** A window gains or loses the focus. */
  focusChange(): void {
    for (const listener of this.#focus) {
      listener({}, new FakeWindow());
    }
  }
}

/**
 * The menu installed over fakes, recording at each draw the full-screen item's label and, by a
 * click on it, Close Window's dispatched action, or `disabled`; the focused window read by
 * `focusedOf`.
 */
function installed(
  focusedOf: (window: FakeWindow | null, main: FakeWindow) => FocusedWindow = () => ({
    kind: "none",
  }),
): {
  readonly app: FakeApp;
  readonly main: FakeWindow;
  readonly focus: (window: FakeWindow | null) => void;
  /** Moves the focus with no focus event, as a window manager may when a window closes. */
  readonly handFocus: (window: FakeWindow | null) => void;
  readonly drawn: string[];
  readonly closing: string[];
  readonly menu: ReturnType<typeof installApplicationMenu>;
  /** Stands a new report as the dock's last, as main's report handler keeps it. */
  readonly report: (report: DockReport) => void;
  /** Sets main's copy of the lock, as its report handler does. */
  readonly lock: (locked: boolean) => void;
  /** Lock View's check at each draw. */
  readonly lockChecks: boolean[];
} {
  const app = new FakeApp();
  const main = new FakeWindow();
  let focused: FakeWindow | null = main;
  let dock: DockReport | null = null;
  let locked = false;
  const drawn: string[] = [];
  const closing: string[] = [];
  const lockChecks: boolean[] = [];
  const menu = installApplicationMenu({
    app,
    windows: () => [main],
    focusedWindow: () => focused,
    platform: "linux",
    developmentBuild: false,
    devConsoleOffered: true,
    dock: () => dock,
    focused: () => focusedOf(focused, main),
    locked: () => locked,
    interfaceScale: () => 1,
    setMenu: (template) => {
      const view = itemAt(template, ["View"]).submenu ?? [];
      drawn.push(String(view.find((item) => item.role === "togglefullscreen")?.label));
      lockChecks.push(itemAt(view, ["Lock View"]).checked === true);
      const close = itemAt(template, ["File", "Close Window"]);
      if (close.enabled === false) {
        closing.push("disabled");
      } else {
        close.click?.();
      }
    },
    dispatch: (action) => {
      closing.push(JSON.stringify(action));
    },
  });
  return {
    app,
    main,
    focus: (window) => {
      focused = window;
      app.focusChange();
    },
    handFocus: (window) => {
      focused = window;
    },
    drawn,
    closing,
    menu,
    report: (report) => {
      dock = report;
    },
    lock: (next) => {
      locked = next;
    },
    lockChecks,
  };
}

describe("the installed application menu", () => {
  it("draws the menu at once, and again as a window made later enters full screen", () => {
    const { app, main, focus, drawn } = installed();
    const devConsole = new FakeWindow();
    app.create(devConsole);
    focus(devConsole);
    devConsole.setFullScreen(true);
    focus(main);
    main.setFullScreen(true);
    main.setFullScreen(false);

    expect(drawn).toEqual([
      "Enter Full Screen",
      "Exit Full Screen",
      "Enter Full Screen",
      "Exit Full Screen",
      "Enter Full Screen",
    ]);
  });

  it("draws again once a new report stands, and not for the same one", () => {
    const { focus, main, drawn, report } = installed();
    focus(main);
    report({
      panels: [{ id: "test-pattern", shown: true, available: true }],
      popouts: [],
      locked: false,
      presets: [],
      activePreset: null,
      hasPrevious: false,
    });
    focus(main);
    focus(main);

    expect(drawn).toHaveLength(2);
  });

  it("draws Lock View again as main's copy of the lock changes", () => {
    const { focus, main, lock, lockChecks } = installed();
    lock(true);
    focus(main);
    focus(main);
    lock(false);
    focus(main);

    expect(lockChecks).toEqual([false, true, false]);
  });

  it("skips a redraw that changes nothing, unless asked for one", () => {
    const { focus, main, drawn, menu } = installed();
    focus(null);
    focus(main);
    menu.redraw();

    expect(drawn).toEqual(["Enter Full Screen", "Enter Full Screen"]);
  });

  it("draws Close Window again as the focus moves between the main window and a popout", () => {
    const popout = new FakeWindow();
    const { focus, main, closing } = installed((window, mainWindow) =>
      window === null
        ? { kind: "none" }
        : window === mainWindow
          ? { kind: "main" }
          : { kind: "popout", name: "popout-g1" },
    );
    focus(popout);
    focus(popout);
    focus(main);
    focus(null);

    // A second focus on the popout, and the main window to none, draw nothing new.
    expect(closing).toEqual([
      "disabled",
      '{"kind":"command","command":{"kind":"close-popout","name":"popout-g1"}}',
      "disabled",
    ]);
  });

  it("draws Close Window again as the focus moves from one popout to another", () => {
    const first = new FakeWindow();
    const second = new FakeWindow();
    const { focus, closing } = installed((window) =>
      window === first
        ? { kind: "popout", name: "popout-a" }
        : window === second
          ? { kind: "popout", name: "popout-b" }
          : { kind: "none" },
    );
    focus(first);
    focus(second);

    expect(closing.slice(1)).toEqual([
      '{"kind":"command","command":{"kind":"close-popout","name":"popout-a"}}',
      '{"kind":"command","command":{"kind":"close-popout","name":"popout-b"}}',
    ]);
  });

  it("draws Close Window again when the focused popout closes with no focus event", () => {
    const popout = new FakeWindow();
    const { app, focus, handFocus, main, closing } = installed((window, mainWindow) =>
      window === null
        ? { kind: "none" }
        : window === mainWindow
          ? { kind: "main" }
          : { kind: "popout", name: "popout-g1" },
    );
    app.create(popout);
    focus(popout);
    handFocus(main);
    popout.close();

    expect(closing).toEqual([
      "disabled",
      '{"kind":"command","command":{"kind":"close-popout","name":"popout-g1"}}',
      "disabled",
    ]);
  });
});
