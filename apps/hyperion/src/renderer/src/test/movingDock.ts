import { screen } from "@testing-library/react";
import type { DockviewApi } from "dockview-react";
import { onTestFinished } from "vitest";

import { DOCK_ANNOUNCEMENTS_LABEL } from "../dock/announcer";
import { DockController, type DockControllerOptions } from "../dock/dockController";
import { type LayoutKeysDeps, watchLayoutKeys } from "../dock/layoutKeys";
import { createMoveSession, type MoveSession } from "../dock/moveSession";
import { PanelStates } from "../dock/panelState";
import { stripsHandOff } from "../dock/tabStrip";
import { createViewLock, type ViewLock } from "../dock/viewLock";
import { dockFixture } from "./dockFixture";

/** A dock of the default layout, TEST PATTERN beside LIST TEST, with the keyboard's move. */
export interface MovingDock {
  readonly api: DockviewApi;
  readonly controller: DockController;
  readonly move: MoveSession;
  readonly lock: ViewLock;
  /** The layout keys' deps, for a second window's setup. */
  readonly deps: LayoutKeysDeps;
  /** What the dock's output in the test's document says now. */
  readonly spoken: () => string | null;
}

/** What a test may give {@link movingDock}. */
export interface MovingDockOptions {
  /** The controller's pop out, W03's over the dock's API where absent. */
  readonly popOut?: DockControllerOptions["popOut"];
}

/**
 * A development build's dock on its default layout (plan W07, W07.T5.b): its controller, its
 * announcer's output and its layout keys in the test's document, and the keyboard's move attached
 * to it, all let go as the test ends.
 */
export async function movingDock(options: MovingDockOptions = {}): Promise<MovingDock> {
  const { api, announcer } = dockFixture();
  const lock = createViewLock(false);
  const controller = new DockController(api, {
    developmentBuild: true,
    remPx: () => 16,
    newGroupId: () => crypto.randomUUID(),
    states: new PanelStates(),
    bridge: null,
    lock,
    announcer,
    ...(options.popOut === undefined ? {} : { popOut: options.popOut }),
  });
  onTestFinished(() => {
    controller.dispose();
  });
  controller.restore(controller.defaultSaved());
  await Promise.resolve();
  const move = createMoveSession();
  const strips = stripsHandOff().strips;
  const deps: LayoutKeysDeps = { api, controller, strips, lock, announcer, move };
  onTestFinished(move.attach({ api, controller, strips, lock, announcer, platform: "linux" }));
  onTestFinished(announcer.setup(document));
  onTestFinished(watchLayoutKeys(deps)(document));
  return {
    api,
    controller,
    move,
    lock,
    deps,
    spoken: () => screen.getByRole("status", { name: DOCK_ANNOUNCEMENTS_LABEL }).textContent,
  };
}

/** The tab of `panel` in its group's strip, in whichever window it stands. */
export function tabOf(api: DockviewApi, panel: string): HTMLElement {
  const group = api.getPanel(panel)?.group;
  const tab =
    group === undefined
      ? undefined
      : [...group.model.tabsListElement.querySelectorAll<HTMLElement>(".dv-tab")].find(
          (each) => group.model.getPanelForTab(each)?.id === panel,
        );
  if (tab === undefined) {
    throw new Error(`the dock shows a tab of ${panel}`);
  }
  return tab;
}
