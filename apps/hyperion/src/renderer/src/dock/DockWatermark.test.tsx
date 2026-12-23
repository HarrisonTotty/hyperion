import { act, render, screen, within } from "@testing-library/react";
import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, vi } from "vitest";

import { nthPopout, type OpenedPopout, popoutWindows } from "../test/popoutWindows";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { statusLine } from "../test/statusLine";
import { Dock } from "./Dock";
import type { DockReady } from "./Dock";
import { popOut } from "./popouts";

/** Pops each of `groups` out in turn, each window loading before the next opens. */
async function popOutEach(
  api: DockviewApi,
  groups: ReadonlyArray<DockviewGroupPanel>,
  opened: ReadonlyArray<OpenedPopout>,
): Promise<void> {
  const [group, ...rest] = groups;
  if (group === undefined) {
    return;
  }
  const done = popOut(api, group);
  nthPopout(opened, opened.length - 1).second.window.dispatchEvent(new Event("load"));
  await done;
  await popOutEach(api, rest, opened);
}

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

  it("says the panels stand in popouts once every one is popped out", async () => {
    const { opened } = popoutWindows();
    const onReady = vi.fn<(dock: DockReady) => void>();
    // A popout's corner group carries the status line, which reads what MainWindow provides.
    render(
      <StatusAreaHarness>
        <Dock developmentBuild onReady={onReady} />
      </StatusAreaHarness>,
    );
    await act(async () => undefined);
    const ready = onReady.mock.calls[0]?.[0];
    if (ready === undefined) {
      throw new Error("the dock is ready once it has rendered");
    }
    const shown = ready.api.groups.filter(
      (group) => group.api.location.type === "grid" && group.panels.length > 0,
    );

    await act(async () => {
      await popOutEach(ready.api, shown, opened);
    });

    // The main grid's own watermark; each hidden, empty source group mounts one alike.
    const grid = document.querySelector<HTMLElement>(".dv-watermark-container");
    if (grid === null) {
      throw new Error("the empty main grid shows its watermark");
    }

    expect([
      shown.length,
      screen.queryAllByText(
        statusLine("NO PANELS SHOWN: choose one under View > Instrument Panels"),
      ).length,
      within(grid).getByText(
        statusLine("PANELS IN POPOUTS: choose DOCK BACK in one to bring its panels here"),
      ).tagName,
    ]).toEqual([2, 0, "P"]);
  });
});
