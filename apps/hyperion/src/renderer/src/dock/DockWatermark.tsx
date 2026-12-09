import type { IWatermarkPanelProps } from "dockview-react";

import { StatusText } from "../components/StatusText";
import { useDockContext } from "./dockContext";

/** What the empty dock says where this build offers a panel to show. */
const NONE_SHOWN = "NO PANELS SHOWN: choose one under View > Instrument Panels";

/** What the empty dock says where this build offers no panel at all. */
const NONE_BUILT = "NO PANELS BUILT: this build has none yet";

/**
 * What the dock shows while it holds no panel (plan W02, Design note 14): the state, and in a
 * sentence what to do, or that there is nothing yet to do it with.
 *
 * @remarks
 * 8.11.1 mounts it in a group with no panel too, which stands only until Dockview closes the empty
 * group, as it does by default.
 */
export function DockWatermark(_props: IWatermarkPanelProps) {
  const dock = useDockContext();
  return (
    <div className="dock-watermark">
      <p className="panel__empty">
        <StatusText text={dock.anyAvailable ? NONE_SHOWN : NONE_BUILT} />
      </p>
    </div>
  );
}
