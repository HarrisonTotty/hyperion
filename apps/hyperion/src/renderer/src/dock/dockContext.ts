/**
 * What the dock hands the parts Dockview renders for it (plan W02, W02.T4.a): its panel frames and
 * its watermark, through a context, since Dockview renders them itself.
 */

import { createContext, useContext } from "react";

import type { HostFeeds } from "./panelHost";
import type { PanelStates } from "./panelState";

/** The dock's part in what Dockview renders: each panel's store and host feeds, and the watermark's word. */
export interface DockFrameContext {
  readonly states: PanelStates;
  readonly feeds: HostFeeds;
  /** Whether this build offers any panel to show, which the empty dock's watermark says. */
  readonly anyAvailable: boolean;
}

/** The dock's {@link DockFrameContext}, which `Dock` provides. */
export const DockContext = createContext<DockFrameContext | null>(null);

/**
 * The dock's context, for a part Dockview renders.
 *
 * @throws Error where no dock provides it, a part rendered outside `Dock`.
 */
export function useDockContext(): DockFrameContext {
  const context = useContext(DockContext);
  if (context === null) {
    throw new Error("a dock's part is rendered inside the dock, which provides its context");
  }
  return context;
}
