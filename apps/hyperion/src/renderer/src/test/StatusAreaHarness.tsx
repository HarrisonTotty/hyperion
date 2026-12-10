import { type ReactNode, useState } from "react";

import type { StatusAreaState } from "../components/StatusArea";
import { StatusAreaContext } from "../components/statusAreaContext";
import {
  GraphicsStatusContext,
  GraphicsStatusStore,
  initialGraphicsStatus,
} from "../view/engine/status";

interface StatusAreaHarnessProps {
  /** The status area's values, as `MainWindow` gives them; by default the link up, no mode. */
  readonly status?: StatusAreaState;
  readonly children: ReactNode;
}

const LINK_UP: StatusAreaState = { linkStatus: "connected", modeBanner: null };

/**
 * Provides what the status area reads to `children` as `MainWindow` does: its values, through
 * `StatusAreaContext`, and a graphics status store of a launch in no graphics mode.
 */
export function StatusAreaHarness({ status = LINK_UP, children }: StatusAreaHarnessProps) {
  const [graphics] = useState(
    () => new GraphicsStatusStore(initialGraphicsStatus("vulkan", false)),
  );
  return (
    <GraphicsStatusContext value={graphics}>
      <StatusAreaContext value={status}>{children}</StatusAreaContext>
    </GraphicsStatusContext>
  );
}
