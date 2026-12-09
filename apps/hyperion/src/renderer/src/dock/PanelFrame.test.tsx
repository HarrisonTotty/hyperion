import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Dock } from "./Dock";
import type { DockReady } from "./Dock";

/** A development build's dock, rendered and ready. */
async function readyDock(): Promise<DockReady> {
  const onReady = vi.fn<(dock: DockReady) => void>();
  render(<Dock developmentBuild onReady={onReady} />);
  await act(async () => undefined);
  const ready = onReady.mock.calls[0]?.[0];
  if (ready === undefined) {
    throw new Error("the dock is ready once it has rendered");
  }
  return ready;
}

describe("PanelFrame", () => {
  it("gives a further copy a store of its own", async () => {
    const user = userEvent.setup();
    const dock = await readyDock();
    act(() => {
      dock.api.addPanel({
        id: "test-pattern:2",
        component: "test-pattern",
        position: { referencePanel: "test-pattern", direction: "right" },
      });
    });
    // Left to right: TEST PATTERN, its copy 2, LIST TEST.
    const [first, copy] = screen.getAllByRole("region", { name: "Test pattern" });
    if (first === undefined || copy === undefined) {
      throw new Error("both copies stand in the dock");
    }

    await user.click(copy);
    await user.keyboard("q");

    expect([
      within(first).getByText("KEYS").nextElementSibling?.textContent,
      within(copy).getByText("KEYS").nextElementSibling?.textContent,
    ]).toEqual(["NONE", "q"]);
  });

  it("renders nothing for an ID outside the instance-ID grammar", async () => {
    const dock = await readyDock();

    act(() => {
      dock.api.addPanel({
        id: "TEST PATTERN",
        component: "test-pattern",
        position: { referencePanel: "list-test", direction: "right" },
      });
    });

    expect([
      dock.api.panels.map((panel) => panel.id),
      screen.getAllByRole("region", { name: "Test pattern" }),
    ]).toEqual([["test-pattern", "list-test", "TEST PATTERN"], [expect.anything()]]);
  });
});
