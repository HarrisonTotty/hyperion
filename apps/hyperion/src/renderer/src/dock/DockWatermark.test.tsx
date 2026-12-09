import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { statusLine } from "../test/statusLine";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";

describe("DockWatermark", () => {
  it("says none is built in a built run", () => {
    render(<Dock developmentBuild={false} onReady={vi.fn<(dock: DockReady) => void>()} />);

    expect(
      screen.getByText(statusLine("NO PANELS BUILT: this build has none yet")),
    ).toBeInTheDocument();
  });

  it("says where to show one once none is shown", async () => {
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }

    await act(async () => {
      for (const id of ready.api.panels.map((panel) => panel.id)) {
        const panel = ready.api.getPanel(id);
        if (panel !== undefined) {
          ready.api.removePanel(panel);
        }
      }
    });

    expect(
      screen.getByText(statusLine("NO PANELS SHOWN: choose one under View > Instrument Panels")),
    ).toBeInTheDocument();
  });
});
