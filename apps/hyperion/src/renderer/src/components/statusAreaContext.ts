import { createContext, useContext } from "react";

import type { StatusAreaState } from "./StatusArea";

/**
 * The main window's status area, as its header strip shows it, for every popout's status line
 * (plan W03, Design note 17).
 *
 * @remarks
 * `MainWindow` provides it around the dock, from the values it gives `HeaderStrip`. `null` outside
 * a provider, which {@link useStatusArea} reports.
 */
export const StatusAreaContext = createContext<StatusAreaState | null>(null);

/**
 * The status area from the nearest {@link StatusAreaContext}.
 *
 * @throws Error when no provider is above the caller, which is a wiring bug.
 */
export function useStatusArea(): StatusAreaState {
  const status = useContext(StatusAreaContext);
  if (status === null) {
    throw new Error(
      "useStatusArea needs a StatusAreaContext provider above it, as MainWindow gives",
    );
  }
  return status;
}
