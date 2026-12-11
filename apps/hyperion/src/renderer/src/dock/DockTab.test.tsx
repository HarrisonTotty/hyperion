import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { keptLayout } from "./savedDockview";
import { createViewLock, ViewLockContext } from "./viewLock";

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

describe("DockTab", () => {
  it("hides its panel by HIDE", async () => {
    const user = userEvent.setup();
    const dock = await readyDock();

    await user.click(
      within(screen.getByRole("tab", { name: "LIST TEST" })).getByRole("button", { name: "HIDE" }),
    );

    expect([
      screen.queryByRole("tab", { name: "LIST TEST" }),
      dock.controller.hiddenPlaces.has("list-test"),
    ]).toEqual([null, true]);
  });

  it("follows its panel's title as it changes", async () => {
    const dock = await readyDock();

    act(() => {
      dock.api.getPanel("list-test")?.api.setTitle("RENAMED");
    });

    expect(
      within(screen.getByRole("tab", { name: "RENAMED" })).getByText("RENAMED"),
    ).toBeInTheDocument();
  });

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
      ready.controller.restore({
        version: 1,
        dockview: keptLayout(ready.api.toJSON()),
        hiddenPlaces: {},
        activePreset: null,
        locked: false,
        basePreset: null,
        previous: null,
      });
    });

    expect(
      within(screen.getByRole("tab", { name: "TEST PATTERN 2" })).getByText("TEST PATTERN 2"),
    ).toBeInTheDocument();
  });

  it("shows no HIDE while locked", async () => {
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(
      <ViewLockContext value={createViewLock(true)}>
        <Dock developmentBuild onReady={onReady} />
      </ViewLockContext>,
    );
    await act(async () => undefined);

    expect(
      within(screen.getByRole("tab", { name: "LIST TEST" })).queryByRole("button", {
        name: "HIDE",
      }),
    ).toBeNull();
  });
});
