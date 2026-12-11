import type { IDockviewPanel } from "dockview-react";
import { useState } from "react";

import { useStripOverflowing } from "./dockContext";
import { focusTab } from "./dockKeys";
import { DockMenu, type DockMenuItem } from "./DockMenu";

/** The menu's accessible name. */
const MENU_LABEL = "Tabs";

interface DockTabsControlProps {
  /** The group's ID, by which the strips' watcher knows it. */
  readonly group: string;
  /** Its tabs' panels, in strip order, as Dockview gives the header's actions. */
  readonly panels: ReadonlyArray<IDockviewPanel>;
  /** Its shown panel. */
  readonly activePanel: IDockviewPanel | undefined;
}

interface TabsListProps {
  readonly panels: ReadonlyArray<IDockviewPanel>;
  readonly activePanel: IDockviewPanel | undefined;
}

/** The control and its list, while the strip overflows: its open state goes with it. */
function TabsList({ panels, activePanel }: TabsListProps) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const count = panels.length;
  const items: ReadonlyArray<DockMenuItem> = panels.map((panel) => ({
    label: panel.title ?? panel.id,
    keys: null,
    checked: panel === activePanel,
    run: () => {
      focusTab(panel);
    },
  }));
  return (
    <>
      <button
        type="button"
        className="control dock-tabs"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          const button = event.currentTarget;
          setAnchor((open) => (open === null ? button : null));
        }}
      >
        <span className="dock-tabs__count">{count}</span> {count === 1 ? "TAB" : "TABS"}
      </button>
      {anchor === null ? null : (
        <DockMenu
          anchor={anchor}
          label={MENU_LABEL}
          items={items}
          onClose={() => {
            setAnchor(null);
          }}
        />
      )}
    </>
  );
}

/**
 * `<n> TABS` (plan W07, Design note 9), in a group's header while its tab strip is wider than its
 * room: a control that lists the group's tabs in a {@link DockMenu}, in strip order, and shows and
 * focuses the one chosen.
 *
 * @remarks
 * It reads `<n> TABS`, or `1 TAB`, its count in B612 Mono. Each tab is a `menuitemradio`, the shown
 * one checked and marked `•`, which both B612 faces hold, so that the state is not told by colour
 * alone. It switches tabs alone, so it stands under the lock too (Decision 4; plan W04's reading of
 * "no header actions" as "no Pop Out or Dock Back").
 */
export function DockTabsControl({ group, panels, activePanel }: DockTabsControlProps) {
  return useStripOverflowing(group) ? <TabsList panels={panels} activePanel={activePanel} /> : null;
}
