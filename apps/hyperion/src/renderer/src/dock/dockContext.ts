/**
 * What the dock hands every panel frame it renders (plan W02, W02.T4.a), through a context, since
 * Dockview renders the frames itself.
 */

import { createContext, useContext } from "react";

import type { HostFeeds } from "./panelHost";
import type { PanelStates } from "./panelState";

/** The dock's part of every panel: its instance's store, and the host's feeds. */
export interface DockFrameContext {
  readonly states: PanelStates;
  readonly feeds: HostFeeds;
  /** Whether this build offers any panel to show, which the empty dock's watermark says. */
  readonly anyAvailable: boolean;
}

/** The dock's {@link DockFrameContext}, which `Dock` provides. */
export const DockContext = createContext<DockFrameContext | null>(null);

/**
 * The dock's context, for a panel frame.
 *
 * @throws Error where no dock provides it, a frame rendered outside `Dock`.
 */
export function useDockContext(): DockFrameContext {
  const context = useContext(DockContext);
  if (context === null) {
    throw new Error("a panel frame is rendered inside the dock, which provides its context");
  }
  return context;
}
