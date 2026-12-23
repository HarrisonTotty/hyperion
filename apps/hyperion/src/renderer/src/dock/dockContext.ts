/**
 * What the dock hands the parts Dockview renders for it (plan W02, W02.T4.a): its panel frames and
 * its watermark, through a context, since Dockview renders them itself.
 */

import { createContext, useContext } from "react";

import type { DockAnnouncer } from "./announcer";
import { fixedValue, type HostFeeds, useHostValue } from "./panelHost";
import type { PanelStates } from "./panelState";
import type { TabMenuOpeners } from "./tabMenus";
import type { TabStrips } from "./tabStrip";

/**
 * The dock's part in what Dockview renders: each panel's store and host feeds, the watermark's word,
 * and the dock's announcer, which a tab's refusal speaks through.
 */
export interface DockFrameContext {
  readonly states: PanelStates;
  readonly feeds: HostFeeds;
  /** Whether this build offers any panel to show, which the empty dock's watermark says. */
  readonly anyAvailable: boolean;
  /** The dock's announcer (plan W07, W07.T1): its words in the window that has the focus. */
  readonly announcer: Pick<DockAnnouncer, "announce">;
  /** Who opens each tab's menu, heard in every dock document (plan W07, W07.T4). */
  readonly tabMenus: Pick<TabMenuOpeners, "register">;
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

/**
 * The dock's tab strips (plan W07, Design note 7), which `Dock` provides for the parts Dockview
 * renders, `<n> TABS` among them: W07.T2.b's hand-off, which forwards to the watcher of the moment,
 * each group's overflow a value that follows it. No context, `null`, is no dock.
 */
export const TabStripsContext = createContext<TabStrips | null>(null);

/** A strip no watcher reads, as outside a dock: never overflowing. */
const NOT_READ = fixedValue(false);

/**
 * Whether `group`'s tab strip is wider than its room, re-rendering as that changes and as the dock's
 * watcher is made again, as StrictMode's second effect makes it: the one place a part Dockview
 * renders reads the strips.
 */
export function useStripOverflowing(group: string): boolean {
  return useHostValue(useContext(TabStripsContext)?.overflowing(group) ?? NOT_READ);
}
