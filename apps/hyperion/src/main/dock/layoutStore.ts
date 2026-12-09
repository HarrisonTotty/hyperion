/**
 * The layout store (plan W02, W02.T8.a; Design note 10): the dock's last layout main accepted, read
 * from `layout.json` at `ready` and replaced by each `saveLayout` it accepts.
 *
 * @remarks
 * It writes through the profile store's `updateLayout`, which keeps the one `LayoutFile` and writes
 * it whole, debounced and atomic, so W01's bounds and the dock's members never overwrite each
 * other. W03 freezes it at the quit.
 */

import type { LayoutAnswer, SavedLayout } from "../../preload/api";
import type { LayoutFile, ProfileStore } from "../profileStore";
import { describeDropped, type LayoutContext, parseSavedLayout } from "./parseSavedLayout";

/** What a save is answered: kept, or refused with its reason. */
export type LayoutSaveAnswer =
  { readonly kind: "saved" } | { readonly kind: "refused"; readonly reason: string };

/** The dock's layout in `file`'s members, or `null` where it has none. */
function savedLayoutOf(file: LayoutFile): SavedLayout | null {
  return file.dockview === null
    ? null
    : {
        version: 1,
        dockview: file.dockview,
        hiddenPlaces: file.hiddenPlaces ?? {},
        activePreset: file.activePreset,
      };
}

/** The dock's last layout accepted, kept and written through the profile store. */
export class LayoutStore {
  readonly #file: Pick<ProfileStore, "updateLayout">;
  readonly #context: LayoutContext;
  readonly #log: (line: string) => void;
  #accepted: SavedLayout | null;

  /**
   * @param file - The profile store, whose `layout.json` was read and checked when it opened.
   * @param context - The build, which decides the panels a layout may hold.
   * @param log - Where a save refused, or a panel it drops, is told, one line each.
   */
  constructor(
    file: Pick<ProfileStore, "layout" | "updateLayout">,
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
    return this.#accepted === null
      ? { kind: "default" }
      : { kind: "saved", layout: this.#accepted };
  }

  /**
   * Checks the renderer's layout, from `unknown`, and keeps it and writes its members where it
   * reads; a panel this build can't show is dropped with a log line, as on reading the file.
   */
  save(value: unknown): LayoutSaveAnswer {
    const read = parseSavedLayout(value, this.#context);
    if (read.kind !== "layout") {
      const reason = read.kind === "none" ? "it has no dock layout" : read.reason;
      this.#log(`dock: a layout to save is refused: ${reason}`);
      return { kind: "refused", reason };
    }
    for (const panel of describeDropped(read.dropped)) {
      this.#log(`dock: a layout to save leaves out ${panel}`);
    }
    const { dockview, hiddenPlaces, activePreset } = read.layout;
    this.#accepted = read.layout;
    this.#file.updateLayout({ dockview, hiddenPlaces, activePreset });
    return { kind: "saved" };
  }
}
