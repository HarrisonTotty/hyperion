import type { DockviewApi, IWatermarkPanelProps } from "dockview-react";
import { useCallback, useSyncExternalStore } from "react";

import { StatusText } from "../components/StatusText";
import { useDockContext } from "./dockContext";

/** What the empty dock says where this build offers a panel to show. */
const NONE_SHOWN = "NO PANELS SHOWN: choose one under View > Instrument Panels";

/** What the empty dock says where this build offers no panel at all. */
const NONE_BUILT = "NO PANELS BUILT: this build has none yet";

/**
 * What the main grid says while every panel shown stands in a popout (plan W03, W03.T2's second
 * validation; the UX ruling val-w03-t2-second): the panels are shown, only elsewhere.
 */
const ALL_POPPED_OUT = "PANELS IN POPOUTS: choose DOCK BACK in one to bring its panels here";

/** Whether any popout holds a panel, heard at each change of the dock's layout. */
function usePanelsInPopouts(api: DockviewApi): boolean {
  const subscribe = useCallback(
    (onChange: () => void): (() => void) => {
      const disposable = api.onDidLayoutChange(() => {
        onChange();
      });
      return () => {
        disposable.dispose();
      };
    },
    [api],
  );
  return useSyncExternalStore(subscribe, () =>
    api.groups.some((group) => group.api.location.type === "popout" && group.panels.length > 0),
  );
}

/**
 * What the dock shows while it holds no panel (plan W02, Design note 14): the state, and in a
 * sentence what to do, or that there is nothing yet to do it with.
 *
 * @remarks
 * 8.11.1 mounts it in a group with no panel too, which stands only until Dockview closes the empty
 * group, as it does by default. While every panel shown stands in a popout, the main grid is empty
 * though its panels are shown, so it says where they are rather than `NO PANELS SHOWN` (plan W03).
 */
export function DockWatermark({ containerApi }: IWatermarkPanelProps) {
  const dock = useDockContext();
  const inPopouts = usePanelsInPopouts(containerApi);
  let text: string;
  if (inPopouts) {
    text = ALL_POPPED_OUT;
  } else if (dock.anyAvailable) {
    text = NONE_SHOWN;
  } else {
    text = NONE_BUILT;
  }
  return (
    <div className="dock-watermark">
      <p className="panel__empty">
        <StatusText text={text} />
      </p>
    </div>
  );
}
