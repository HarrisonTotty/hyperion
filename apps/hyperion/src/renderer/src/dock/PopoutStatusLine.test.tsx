import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { PopoutStatusLine } from "./PopoutStatusLine";

describe("a popout's status line", () => {
  it("shows the link state and the time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2350-03-04T14:08:33.500Z"));
    render(
      <StatusAreaHarness status={{ linkStatus: "disconnected", modeBanner: null }}>
        <PopoutStatusLine />
      </StatusAreaHarness>,
    );

    expect([
      screen.getByRole("status", { name: "Server link" }).textContent,
      screen.getByText("UTC").nextElementSibling?.textContent,
    ]).toEqual(["NO CARRIER", "14:08:33"]);
  });

  it("shows the mode banner while a mode holds", () => {
    const { rerender } = render(
      <StatusAreaHarness status={{ linkStatus: "connected", modeBanner: "TRAINING" }}>
        <PopoutStatusLine />
      </StatusAreaHarness>,
    );
    const during = screen.getByRole("status", { name: "Mode" }).textContent;
    rerender(
      <StatusAreaHarness status={{ linkStatus: "connected", modeBanner: null }}>
        <PopoutStatusLine />
      </StatusAreaHarness>,
    );

    expect([during, screen.queryByRole("status", { name: "Mode" })]).toEqual(["TRAINING", null]);
  });
});
