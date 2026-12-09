import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Dock } from "./Dock";
import type { DockReady } from "./Dock";

describe("DockWatermark", () => {
  it("says none is built in a built run", () => {
    render(<Dock developmentBuild={false} onReady={vi.fn<(dock: DockReady) => void>()} />);

    expect(screen.getByText(/^NO PANELS BUILT:/u).closest("p")?.textContent).toBe(
      "NO PANELS BUILT: this build has none yet",
    );
  });
});
