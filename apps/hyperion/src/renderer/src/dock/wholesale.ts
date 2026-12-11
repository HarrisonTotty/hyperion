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

/** The layout `target` loads, or the reason there is none. */
function targetLayout(
  controller: DockController,
  target: WholesaleTarget,
): TargetLayout | { readonly reason: string } {
  let layout: TargetLayout | { readonly reason: string };
  switch (target.kind) {
    case "preset":
      layout = presetLayout(controller, target.name) ?? {
        reason: `no layout is named ${target.name}`,
      };
      break;
    case "reset":
      layout = presetLayout(controller, DEFAULT_PRESET) ?? { reason: "there is no default layout" };
      break;
    case "restore-previous":
      layout = controller.previous ?? { reason: "there is no previous layout" };
      break;
    case "import":
      layout = target.layout;
      break;
  }
  return layout;
}

/** Runs one wholesale change to its end. */
async function change(
  controller: DockController,
  dock: Pick<DockviewApi, "popoutRestorationPromise">,
  target: WholesaleTarget,
): Promise<WholesaleOutcome> {
  // The lock's wholesale row (plan W04): W06.T4 disables the items and `lockRefuses` drops their
  // commands, and the change reads the same flag.
  if (controller.report().locked) {
    return failed("the view is locked");
  }
  const chosen = targetLayout(controller, target);
  if ("reason" in chosen) {
    return failed(chosen.reason);
  }
  await dock.popoutRestorationPromise;
  const snapshot = controller.saved();
  const newId = (): string => controller.newGroupId();
  // A second Reset to Default would otherwise discard the custom layout the first one kept.
  const previous = sameArrangement(chosen.dockview, snapshot.dockview)
    ? snapshot.previous
    : behind(snapshot);
  const answer = controller.restore({
    ...snapshot,
    ...chosen,
    ...freshGroupIds(chosen, newId),
    locked: snapshot.locked,
    previous,
  });
  if (answer === "defaulted") {
    // Every target has passed the parser, so this is Dockview's own refusal (Design note 6).
    controller.restore({ ...snapshot, ...freshGroupIds(snapshot, newId) });
    await dock.popoutRestorationPromise;
    controller.flush();
    return failed("the layout could not be built");
  }
  await dock.popoutRestorationPromise;
  controller.flush();
  return { kind: "applied" };
}

/**
 * The dock's wholesale change (Design note 5): a function that runs each change it is given after
 * the one before has ended, one at a time, and answers how it went.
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
