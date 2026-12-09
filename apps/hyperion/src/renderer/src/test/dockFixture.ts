import { createDockview } from "dockview-react";
import type { DockviewApi } from "dockview-react";
import { onTestFinished } from "vitest";

import { DOCK_OPTIONS } from "../dock/dockOptions";

/** Dockview's vanilla dock in jsdom, made with the dock's own options. */
export interface DockFixture {
  readonly api: DockviewApi;
  /** The element the dock stands in, in the test's document. */
  readonly element: HTMLElement;
}

/** The size the fixture's dock is laid out at, CSS px, which jsdom gives no element. */
export const FIXTURE_SIZE_PX = { width: 1200, height: 800 } as const;

/**
 * A dock in jsdom (plan W02, W02.T4.a): Dockview's vanilla component, every panel's content an
 * empty element whatever its component, laid out at {@link FIXTURE_SIZE_PX} and disposed when the
 * test ends.
 *
 * @remarks
 * Dockview's own behaviour is not re-tested on it: it carries the dock's logic, the controller's,
 * over Dockview's real API.
 */
export function dockFixture(): DockFixture {
  const element = document.createElement("div");
  document.body.append(element);
  const api = createDockview(element, {
    ...DOCK_OPTIONS,
    createComponent: () => ({
      element: document.createElement("div"),
      init: () => undefined,
    }),
  });
  api.layout(FIXTURE_SIZE_PX.width, FIXTURE_SIZE_PX.height);
  onTestFinished(() => {
    api.dispose();
    element.remove();
  });
  return { api, element };
}
