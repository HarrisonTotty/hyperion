import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { Dock } from "./Dock";
import type { DockReady } from "./Dock";

describe("a tab's menu", () => {
  it("offers HIDE, which hides the panel at its place", async () => {
    const user = userEvent.setup();
    const onReady = vi.fn<(dock: DockReady) => void>();
    render(<Dock developmentBuild onReady={onReady} />);
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }

    await user.pointer({
      keys: "[MouseRight]",
      target: screen.getByRole("tab", { name: "LIST TEST" }),
    });
    await user.click(screen.getByRole("menuitem", { name: "HIDE" }));

    expect([
      screen.queryByRole("tab", { name: "LIST TEST" }),
      ready.controller.hiddenPlaces.has("list-test"),
    ]).toEqual([null, true]);
  });
});
