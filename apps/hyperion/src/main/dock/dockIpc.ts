/**
 * The dock's channels in the main process (plan W02, W02.T7.a; Design notes 9 and 13): the
 * renderer's report in, the menu's commands out, and main's copy of the lock (plan W04).
 *
 * @remarks
 * Every handler accepts the main window's main frame alone (`isOwnPage`), so that neither the
 * development console, which loads the same page, nor a frame inside the main window reaches it,
 * and reads its arguments as `unknown`. The preload repeats the channels' names
 * (`preload/dockApi.ts`'s `DOCK_CHANNEL_NAMES`), since it is bundled apart; `dockApi.test.ts`
 * holds them equal.
 */

import type {
  DockReport,
  InterfaceScale,
  LayoutAnswer,
  LayoutExport,
  LayoutImport,
  MenuCommand,
  SavedLayout,
  SavedPreset,
} from "../../preload/api";
import type {
  DisplayReading,
  RestoredBox,
  ScreenBox,
  TearOutAnswer,
  TearOutRequest,
} from "../../preload/api";
import type { FocusedWindow } from "../menu/focusedWindow";
import { parseScreenBox } from "../popouts";
import { type RaisedWindow, raiseWindow } from "../profileLaunch";
import { parseTearOutRequest } from "../tearOut";
import type { LayoutSaveAnswer } from "./layoutStore";
import { parseDockReport } from "./parseDockReport";
import { type LayoutContext, parseSavedLayout } from "./parseSavedLayout";
import type { PresetsWriteAnswer } from "./presets";

/** The dock's channels. */
export const DOCK_CHANNELS = {
  report: "hyperion:dock:report",
  menuCommand: "hyperion:dock:menu-command",
  loadLayout: "hyperion:dock:load-layout",
  saveLayout: "hyperion:dock:save-layout",
  loadPresets: "hyperion:dock:load-presets",
  writePresets: "hyperion:dock:write-presets",
  closePopout: "hyperion:dock:close-popout",
  raisePopout: "hyperion:dock:raise-popout",
  raiseMain: "hyperion:dock:raise-main",
  tearOut: "hyperion:dock:tear-out",
  restoredBox: "hyperion:dock:restored-box",
  interfaceScale: "hyperion:dock:interface-scale",
  displayAt: "hyperion:dock:display-at",
  importLayout: "hyperion:dock:import-layout",
  exportLayout: "hyperion:dock:export-layout",
} as const;

/**
 * The window a file dialog is parented on (plan W06, Design note 11): the focused popout, where
 * the window that has the focus is one main still tracks, and otherwise the main window, so that
 * on macOS the dialog is a sheet on the window its item was chosen from.
 */
export function dialogParentOf<W>(
  focused: FocusedWindow,
  popout: (name: string) => W | undefined,
  main: W,
): W {
  return focused.kind === "popout" ? (popout(focused.name) ?? main) : main;
}

/**
 * Main's copy of Lock View (plan W04, Design notes 1, 8 and 13), which the menu draws from: the
 * renderer owns the lock, and main keeps this copy for the menu and the popouts' windows.
 *
 * @remarks
 * It is seeded at `ready` from the layout the dock is answered, so that it matches the lock the
 * dock is built with before the first report, then takes each accepted report's.
 */
export class LockCopy {
  #locked: boolean;

  /** @param saved - What `loadLayout` answers at `ready`; a default layout is unlocked. */
  constructor(saved: LayoutAnswer) {
    this.#locked = saved.kind === "saved" && saved.layout.locked;
  }

  /** Whether the view is locked, as main last heard. */
  get locked(): boolean {
    return this.#locked;
  }

  /** Takes the lock of a report main has accepted. */
  take(report: DockReport): void {
    this.#locked = report.locked;
  }
}

/** A dock call refused: from another frame than the main window's, or out of shape. */
export class DockCallRefused extends Error {
  override readonly name = "DockCallRefused";
}

/** What the dock's handlers need: `ipcMain.handle`, the sender check, and main's side. */
export interface DockHandlerDeps<E, W = unknown> {
  readonly handle: (channel: string, listener: (event: E, ...args: unknown[]) => unknown) => void;
  /** Whether `event` comes from the main window's main frame, at its page (`isOwnPage`). */
  readonly isSender: (event: E) => boolean;
  /** Takes a report main has accepted: kept as the menu's, and the menu drawn again. */
  readonly onReport: (report: DockReport) => void;
  /** Main's copy of the lock (plan W04), which takes each accepted report's before `onReport`. */
  readonly lock: Pick<LockCopy, "take">;
  /** The layout store's (`layoutStore.ts`): the last layout accepted, and a save checked. */
  readonly layouts: {
    load(): LayoutAnswer;
    save(value: unknown): LayoutSaveAnswer;
  };
  /** The presets' store (`presets.ts`' `PresetStore`, plan W06): the presets kept, and a write. */
  readonly presets: {
    load(): ReadonlyArray<SavedPreset>;
    write(value: unknown): PresetsWriteAnswer;
  };
  /**
   * The popouts' windows (`popouts.ts`'s `PopoutWindows`, plan W03, Design note 7): the window under
   * a name closed or raised, a name it doesn't track let be.
   */
  readonly popouts: {
    close(name: string): void;
    raise(name: string): void;
  };
  /**
   * The main window, raised after the keyboard's move takes a panel into it out of a popout (plan
   * W07, Design note 4), as a second launch raises it; a call that stands accepted comes from it.
   */
  readonly mainWindow: RaisedWindow;
  /**
   * Where a drag that nothing took ended, for a request main has read (`tearOut.ts`'s
   * `tearOutAnswer`, plan W03, Design note 12): the cursor's place as main reads it now.
   */
  readonly tearOut: (request: TearOutRequest) => TearOutAnswer;
  /**
   * Where a closed popout's box stands now, for a box main has read (`tearOut.ts`'s
   * `restoredBoxAnswer`, plan W03, Design note 13): on a connected display, clamped, or gone.
   */
  readonly restoredBox: (box: ScreenBox) => RestoredBox;
  /** The interface scale main read and saves (plan W03, Design note 14). */
  readonly interfaceScale: () => InterfaceScale;
  /**
   * The display holding most of a box main has read (plan W05, Design note 6):
   * `displayReadingOf(screen.getDisplayMatching(rectangleOf(box)))`.
   */
  readonly displayAt: (box: ScreenBox) => DisplayReading;
  /**
   * Import Layout… and Export Layout… (plan W06, Design note 11): main's dialog on `parent`, then
   * the file it chose read or written (`layoutFiles.ts`' `importLayoutFile` and `exportLayoutFile`).
   */
  readonly layoutFiles: {
    importFrom(parent: W): Promise<LayoutImport>;
    exportTo(parent: W, layout: SavedLayout): Promise<LayoutExport>;
  };
  /**
   * What a file dialog is parented on ({@link dialogParentOf}): the window that has the focus now
   * (`MenuState.focusedWindow`'s), a popout's own window by its name (main finds it through
   * `PopoutWindows.nameOf`), and the main window.
   */
  readonly dialogs: {
    focused(): FocusedWindow;
    popout(name: string): W | undefined;
    main(): W;
  };
  /** The build, which decides the panels an exported layout may hold. */
  readonly layoutContext: LayoutContext;
  /** Tells a refused call, one line, in the main process, where its details stay. */
  readonly log: (line: string) => void;
}

/**
 * Registers the dock's handlers, once a process: each refuses a call from any frame but the main
 * window's main frame, and a report or a layout out of shape, with a log line here and a refusal
 * there that names the channel alone.
 */
export function registerDockHandlers<E, W = unknown>(deps: DockHandlerDeps<E, W>): void {
  const guarded = (
    channel: (typeof DOCK_CHANNELS)[keyof typeof DOCK_CHANNELS],
    run: (args: ReadonlyArray<unknown>) => unknown,
  ): void => {
    deps.handle(channel, (event, ...args) => {
      if (!deps.isSender(event)) {
        deps.log(`dock: ${channel} refused: not the main window's page`);
        throw new DockCallRefused(`${channel} refused: not the main window's page`);
      }
      return run(args);
    });
  };
  guarded(DOCK_CHANNELS.report, ([report]) => {
    const read = parseDockReport(report);
    if (read.kind === "refused") {
      deps.log(`dock: a report is refused: ${read.reason}`);
      throw new DockCallRefused(`${DOCK_CHANNELS.report} refused: the report is out of shape`);
    }
    deps.lock.take(read.report);
    deps.onReport(read.report);
    return undefined;
  });
  guarded(DOCK_CHANNELS.loadLayout, () => deps.layouts.load());
  // A popout's window, by the name the dock read off it; the tracker lets an untracked name be.
  for (const [channel, act] of [
    [DOCK_CHANNELS.closePopout, (name: string) => deps.popouts.close(name)],
    [DOCK_CHANNELS.raisePopout, (name: string) => deps.popouts.raise(name)],
  ] as const) {
    guarded(channel, ([name]) => {
      if (typeof name !== "string") {
        deps.log(`dock: ${channel} refused: the name is not a string`);
        throw new DockCallRefused(`${channel} refused: the name is out of shape`);
      }
      act(name);
      return undefined;
    });
  }
  guarded(DOCK_CHANNELS.raiseMain, () => {
    raiseWindow(deps.mainWindow);
    return undefined;
  });
  guarded(DOCK_CHANNELS.tearOut, ([request]) => {
    const read = parseTearOutRequest(request);
    if (read === null) {
      deps.log(`dock: ${DOCK_CHANNELS.tearOut} refused: the request is out of shape`);
      throw new DockCallRefused(`${DOCK_CHANNELS.tearOut} refused: the request is out of shape`);
    }
    return deps.tearOut(read);
  });
  guarded(DOCK_CHANNELS.restoredBox, ([box]) => {
    const read = parseScreenBox(box);
    if (read === null) {
      deps.log(`dock: ${DOCK_CHANNELS.restoredBox} refused: the box is out of shape`);
      throw new DockCallRefused(`${DOCK_CHANNELS.restoredBox} refused: the box is out of shape`);
    }
    return deps.restoredBox(read);
  });
  guarded(DOCK_CHANNELS.saveLayout, ([layout]) => {
    // The store logs why it refused one.
    if (deps.layouts.save(layout).kind === "refused") {
      throw new DockCallRefused(`${DOCK_CHANNELS.saveLayout} refused: the layout is out of shape`);
    }
    return undefined;
  });
  guarded(DOCK_CHANNELS.loadPresets, () => deps.presets.load());
  guarded(DOCK_CHANNELS.interfaceScale, () => deps.interfaceScale());
  // A window's display (plan W05, Design note 6), by a box W03's parser takes.
  guarded(DOCK_CHANNELS.displayAt, ([box]) => {
    const read = parseScreenBox(box);
    if (read === null) {
      deps.log(`dock: ${DOCK_CHANNELS.displayAt} refused: the box is out of shape`);
      throw new DockCallRefused(`${DOCK_CHANNELS.displayAt} refused: the box is out of shape`);
    }
    return deps.displayAt(read);
  });
  // File > Import Layout… and Export Layout… (plan W06, Design note 11), each dialog parented on the
  // window that has the focus as the call comes, the popout the item was chosen from among them.
  const parent = (): W =>
    dialogParentOf(
      deps.dialogs.focused(),
      (name) => deps.dialogs.popout(name),
      deps.dialogs.main(),
    );
  guarded(DOCK_CHANNELS.importLayout, () => deps.layoutFiles.importFrom(parent()));
  guarded(DOCK_CHANNELS.exportLayout, ([layout]) => {
    // Read as a restored layout is, so that main writes only a layout it would load.
    const read = parseSavedLayout(layout, deps.layoutContext);
    if (read.kind !== "layout") {
      deps.log(
        `dock: ${DOCK_CHANNELS.exportLayout} refused: ${read.kind === "refused" ? read.reason : "it holds no layout"}`,
      );
      throw new DockCallRefused(
        `${DOCK_CHANNELS.exportLayout} refused: the layout is out of shape`,
      );
    }
    return deps.layoutFiles.exportTo(parent(), read.layout);
  });
  guarded(DOCK_CHANNELS.writePresets, ([presets]) => {
    // The store logs why it refused one; a write that failed is answered, for the layout bar.
    const answer = deps.presets.write(presets);
    if (answer.kind === "refused") {
      throw new DockCallRefused(
        `${DOCK_CHANNELS.writePresets} refused: the presets are out of shape`,
      );
    }
    return answer;
  });
}

/** The part of the main window's `webContents` a command is sent through. */
export interface MenuCommandTarget {
  isDestroyed(): boolean;
  send(channel: string, ...args: unknown[]): void;
}

/** Sends the dock a command from the menu, while its window stands. */
export function sendMenuCommand(contents: MenuCommandTarget, command: MenuCommand): void {
  if (!contents.isDestroyed()) {
    contents.send(DOCK_CHANNELS.menuCommand, command);
  }
}

/**
 * Sends the dock a command from the menu, then has the menu drawn again from the last report
 * (Design note 9): Electron flips a checkbox's mark on its click, and a command that changes
 * nothing, one W04's lock refuses, sends no new report to draw it back.
 *
 * @remarks
 * Save Layout As… and Delete Layout… open the main window's layout bar (plan W06, Design note 10),
 * and a popout's menu or macOS's can send them, so the main window is raised first.
 *
 * @param redraw - The application menu's `redraw`, from the dock's last report.
 * @param raise - Raises the main window (`profileLaunch.ts`' `raiseWindow`).
 */
export function dispatchMenuCommand(
  contents: MenuCommandTarget,
  command: MenuCommand,
  redraw: () => void,
  raise: () => void,
): void {
  if (command.kind === "save-preset" || command.kind === "delete-preset") {
    raise();
  }
  sendMenuCommand(contents, command);
  redraw();
}
