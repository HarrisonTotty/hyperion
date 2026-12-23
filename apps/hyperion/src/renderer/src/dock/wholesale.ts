/**
 * The wholesale change (plan W06, W06.T3; Design notes 5 to 8): a preset, Reset to Default, Import
 * Layout or Restore Previous Layout, each replacing the whole layout, one at a time.
 *
 * @remarks
 * Each waits for Dockview's popouts to open, since a load cancels those still pending and a
 * snapshot taken meanwhile would lose them; snapshots the layout with the controller's `saved`;
 * gives the target fresh group IDs, so that no popout reopens under the name of a window still
 * closing and no hidden place finds a group it never stood in; loads it through the controller's
 * `restore`, W02's one wholesale path, which keeps the client's lock (plan W04, Design note 12);
 * waits for its popouts; and saves at once. The layout it replaced becomes the previous layout,
 * one deep, unless the target has the current arrangement. Where Dockview refuses the target, the
 * snapshot is loaded back, under fresh IDs too, with its previous layout, and the change fails.
 */

import type { DockviewApi } from "dockview-react";

import type { PreviousLayout, SavedLayout } from "../../../preload/api";
import { sameArrangement } from "./arrangement";
import type { DockController } from "./dockController";
import { freshGroupIds } from "./groupIds";
import { BUILT_IN_PRESETS, DEFAULT_PRESET } from "./presets";

/** What a wholesale change loads: a preset by name, the default, the previous layout or a file. */
export type WholesaleTarget =
  | { readonly kind: "preset"; readonly name: string }
  | { readonly kind: "reset" | "restore-previous" }
  | { readonly kind: "import"; readonly layout: SavedLayout };

/** How a wholesale change went: applied, or failed with the reason the layout bar states. */
export type WholesaleOutcome =
  { readonly kind: "applied" } | { readonly kind: "failed"; readonly reason: string };

/** A target's layout as loaded: its arrangement and the presets it is titled and based on. */
type TargetLayout = Pick<SavedLayout, "dockview" | "hiddenPlaces" | "activePreset" | "basePreset">;

/** Why a change fails where the lock holds at its turn (plan W04), which the dock states its way. */
export const LOCKED = "the view is locked";

/** Why a change fails where Dockview refuses its target, the snapshot loaded back (note 6). */
export const UNBUILT = "the layout could not be built";

/** A failure for `reason`. */
function failed(reason: string): WholesaleOutcome {
  return { kind: "failed", reason };
}

/** `layout` without its previous layout, as it becomes one. */
function behind(layout: SavedLayout): PreviousLayout {
  const { previous: _previous, ...rest } = layout;
  return rest;
}

/** The layout of the preset named `name`, titled and based on it, or `null` for none so named. */
function presetLayout(controller: DockController, name: string): TargetLayout | null {
  const builtIn = BUILT_IN_PRESETS.find((preset) => preset.name === name);
  const layout =
    builtIn?.layout(controller.available, () => controller.newGroupId()) ??
    controller.presets.find((preset) => preset.name === name)?.layout;
  return layout === undefined ? null : { ...layout, activePreset: name, basePreset: name };
}

/**
 * A target read: the layout it loads, and whether its name alone says it's the current
 * arrangement, or why there is none.
 */
type TargetRead =
  | { readonly kind: "layout"; readonly layout: TargetLayout; readonly byName: boolean }
  | { readonly kind: "failed"; readonly reason: string };

/**
 * The layout `target` loads, or why there is none.
 *
 * @remarks
 * A preset or the default re-applied is the current arrangement by its name alone, its shares as
 * read back being a point off maybe. A previous layout or an import is compared by its arrangement
 * alone: it may carry a preset's name over another arrangement, which a save under that name
 * leaves (W06.T3's validation).
 *
 * @throws Error where the built-in `DEFAULT` is missing, a broken invariant.
 */
function targetLayout(controller: DockController, target: WholesaleTarget): TargetRead {
  let read: TargetRead;
  switch (target.kind) {
    case "preset": {
      const layout = presetLayout(controller, target.name);
      read =
        layout === null
          ? { kind: "failed", reason: `no layout is named ${target.name}` }
          : { kind: "layout", layout, byName: true };
      break;
    }
    case "reset": {
      const layout = presetLayout(controller, DEFAULT_PRESET);
      if (layout === null) {
        throw new Error(`dock: the built-in ${DEFAULT_PRESET} layout is missing`);
      }
      read = { kind: "layout", layout, byName: true };
      break;
    }
    case "restore-previous":
      read =
        controller.previous === null
          ? { kind: "failed", reason: "there is no previous layout" }
          : { kind: "layout", layout: controller.previous, byName: false };
      break;
    case "import":
      read = { kind: "layout", layout: target.layout, byName: false };
      break;
  }
  return read;
}

/** Why a change stops where it waited, or `null` where it goes on: the dock gone, or the lock. */
function stopped(controller: DockController): WholesaleOutcome | null {
  if (controller.disposed) {
    return failed("the dock has closed");
  }
  // The lock's wholesale row (plan W04): W06.T4 disables the items and `lockRefuses` drops their
  // commands, and the change reads the same flag, at its turn and again once the popouts stand.
  return controller.locked ? failed(LOCKED) : null;
}

/** Runs one wholesale change to its end. */
async function change(
  controller: DockController,
  dock: Pick<DockviewApi, "popoutRestorationPromise">,
  target: WholesaleTarget,
): Promise<WholesaleOutcome> {
  const before = stopped(controller);
  if (before !== null) {
    return before;
  }
  const chosen = targetLayout(controller, target);
  if (chosen.kind === "failed") {
    return failed(chosen.reason);
  }
  await dock.popoutRestorationPromise;
  const waited = stopped(controller);
  if (waited !== null) {
    return waited;
  }
  const snapshot = controller.saved();
  const newId = (): string => controller.newGroupId();
  const goal = chosen.layout;
  // A second Reset to Default would otherwise discard the custom layout the first one kept.
  const same =
    (chosen.byName &&
      snapshot.activePreset !== null &&
      snapshot.activePreset === goal.activePreset) ||
    sameArrangement(goal.dockview, snapshot.dockview);
  const answer = controller.restore({
    ...snapshot,
    ...goal,
    ...freshGroupIds(goal, newId),
    locked: snapshot.locked,
    previous: same ? snapshot.previous : behind(snapshot),
  });
  if (answer === "defaulted") {
    // Every target has passed the parser, so this is Dockview's own refusal (Design note 6).
    controller.restore({ ...snapshot, ...freshGroupIds(snapshot, newId) });
  }
  await dock.popoutRestorationPromise;
  if (controller.disposed) {
    return failed("the dock has closed");
  }
  controller.flush();
  return answer === "defaulted" ? failed(UNBUILT) : { kind: "applied" };
}

/**
 * The dock's wholesale change (Design note 5): a function that runs each change it is given after
 * the one before has ended, one at a time, and answers how it went.
 *
 * @remarks
 * A change rejects only on a broken invariant (Dockview refusing the default layout, or the
 * built-in `DEFAULT` missing), which its caller logs; the next change still runs.
 *
 * @param dock - Dockview's API, whose `popoutRestorationPromise` tells when a load's popouts stand.
 */
export function createWholesale(
  controller: DockController,
  dock: Pick<DockviewApi, "popoutRestorationPromise">,
): (target: WholesaleTarget) => Promise<WholesaleOutcome> {
  let last: Promise<unknown> = Promise.resolve();
  return (target) => {
    const next = last.then(() => change(controller, dock, target));
    last = next.catch(() => undefined);
    return next;
  };
}
