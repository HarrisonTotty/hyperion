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

    // A layout holding copy 2 under a stale title, which the load titles from the registry.
    await act(async () => {
      ready.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        title: "OLD NAME",
        position: { referencePanel: "test-pattern" },
      });
      ready.controller.restore(ready.api.toJSON(), null);
    });

    expect(screen.getByRole("tab", { name: "TEST PATTERN 2" })).toHaveTextContent(
      /^TEST PATTERN 2$/u,
    );
  });
});
