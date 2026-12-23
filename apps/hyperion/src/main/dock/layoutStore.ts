/**
 * The layout store (plan W02, W02.T8.a; Design note 10): the dock's last layout main accepted, read
 * from `layout.json` at `ready` and replaced by each `saveLayout` it accepts.
 *
 * @remarks
 * It writes through the profile store's `updateLayout`, which keeps the one `LayoutFile` and writes
 * it whole, debounced and atomic, so W01's bounds and the dock's members never overwrite each
 * other. It freezes as the quit begins or the main window closes (plan W03, Design note 11), since
 * Dockview's `beforeunload` then docks every popout back and a quit closes them: the saves that
 * follow, the `pagehide` one among them, would write a layout without its popouts.
 */

import type { LayoutAnswer, SavedLayout } from "../../preload/api";
import type { LayoutFile, ProfileStore } from "../profileStore";
import { describeLeftOut, type LayoutContext, parseSavedLayout } from "./parseSavedLayout";

/** What a save is answered: kept, refused with its reason, or let go once the store is frozen. */
export type LayoutSaveAnswer =
  | { readonly kind: "saved" }
  | { readonly kind: "refused"; readonly reason: string }
  | { readonly kind: "frozen" };

/** The dock's layout in `file`'s members, or `null` where it has none. */
function savedLayoutOf(file: LayoutFile): SavedLayout | null {
  return file.dockview === null
    ? null
    : {
        version: 1,
        dockview: file.dockview,
        hiddenPlaces: file.hiddenPlaces ?? {},
        activePreset: file.activePreset,
        locked: file.locked,
        basePreset: file.basePreset,
        previous: file.previous,
      };
}

/** What `loadLayout` answers for `saved`: the layout, or word to open on the default. */
function answerOf(saved: SavedLayout | null): LayoutAnswer {
  return saved === null ? { kind: "default" } : { kind: "saved", layout: saved };
}

/**
 * What `loadLayout` answers at `ready` for `file`, the profile store's: what a {@link LayoutStore}
 * made over it answers until it accepts a save.
 *
 * @remarks
 * Main seeds its copy of the lock from it (plan W04, Design note 8) before the menu, which draws
 * at once, and so before the store.
 */
export function layoutAnswerOf(file: LayoutFile): LayoutAnswer {
  return answerOf(savedLayoutOf(file));
}

/** The dock's last layout accepted, kept and written through the profile store. */
export class LayoutStore {
  readonly #file: Pick<ProfileStore, "updateLayout" | "flushSync">;
  readonly #context: LayoutContext;
  readonly #log: (line: string) => void;
  #accepted: SavedLayout | null;
  // Set at the quit's start or the main window's close: no save is taken after (W03.T6).
  #frozen = false;
  // Whether a save let go since the freeze has been told, so that the log has one line a quit.
  #toldFrozen = false;

  /**
   * @param file - The profile store, whose `layout.json` was read and checked when it opened.
   * @param context - The build, which decides the panels a layout may hold.
   * @param log - Where a save refused, or a panel it drops, is told, one line each.
   */
  constructor(
    file: Pick<ProfileStore, "layout" | "updateLayout" | "flushSync">,
    context: LayoutContext,
    log: (line: string) => void,
  ) {
    this.#file = file;
    this.#context = context;
    this.#log = log;
    this.#accepted = savedLayoutOf(file.layout());
  }

  /** What `loadLayout` answers: the last layout accepted, or word to open on the default. */
  load(): LayoutAnswer {
    return answerOf(this.#accepted);
  }

  /**
   * Checks the renderer's layout, from `unknown`, and keeps it and writes its members where it
   * reads; a panel this build can't show is dropped with a log line, as on reading the file. Once
   * frozen it takes none, telling the first it lets go.
   */
  save(value: unknown): LayoutSaveAnswer {
    if (this.#frozen) {
      if (!this.#toldFrozen) {
        this.#toldFrozen = true;
        this.#log("dock: a layout saved after the quit began is let go: the one before it stays");
      }
      return { kind: "frozen" };
    }
    const read = parseSavedLayout(value, this.#context);
    if (read.kind !== "layout") {
      const reason = read.kind === "none" ? "it has no dock layout" : read.reason;
      this.#log(`dock: a layout to save is refused: ${reason}`);
      return { kind: "refused", reason };
    }
    for (const what of describeLeftOut(read)) {
      this.#log(`dock: a layout to save leaves out ${what}`);
    }
    const { dockview, hiddenPlaces, activePreset, locked, basePreset, previous } = read.layout;
    this.#accepted = read.layout;
    this.#file.updateLayout({ dockview, hiddenPlaces, activePreset, locked, basePreset, previous });
    return { kind: "saved" };
  }

  /**
   * Takes no save from now on, and writes the last layout accepted at once (Design note 11): the
   * quit's start, or the main window's close, before the popouts dock back or close.
   *
   * @remarks
   * A change in the 250 ms before it, whose save the renderer still holds, is lost (the plan's
   * Risks). It is never lifted: nothing cancels the main window's close or the quit today.
   */
  freeze(): void {
    if (!this.#frozen) {
      this.#frozen = true;
      this.#file.flushSync();
    }
  }
}

/** The quit's signals the freeze waits on: the app's `before-quit` and the main window's `close`. */
export interface QuitSignals {
  readonly app: { once(event: "before-quit", listener: () => void): unknown };
  readonly mainWindow: { once(event: "close", listener: () => void): unknown };
}

/**
 * Freezes `store` at the first of the quit's start and the main window's close (Design note 11),
 * once a process: `before-quit` comes before any window closes on a quit, and `close` before the
 * page's `beforeunload` and `pagehide`.
 */
export function freezeAtQuit(store: Pick<LayoutStore, "freeze">, signals: QuitSignals): void {
  signals.app.once("before-quit", () => {
    store.freeze();
  });
  signals.mainWindow.once("close", () => {
    store.freeze();
  });
}
