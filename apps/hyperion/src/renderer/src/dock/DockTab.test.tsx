import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dock } from "./Dock";
import type { DockReady } from "./Dock";

describe("DockTab", () => {
  it("shows its title with its copy's number", async () => {
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }

    act(() => {
      ready.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { referencePanel: "test-pattern" },
      });
    });

    // A further copy added with no title of Dockview's own still reads its number.
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual([
      "TEST PATTERN",
      "TEST PATTERN 2",
      "LIST TEST",
    ]);
  });
});
