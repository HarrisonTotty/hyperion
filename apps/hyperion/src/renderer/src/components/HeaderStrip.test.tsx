import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createViewLock, ViewLockContext } from "../dock/viewLock";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { HeaderStrip } from "./HeaderStrip";

describe("the header strip", () => {
  it("puts VIEW LOCKED after the station title", () => {
    render(
      <StatusAreaHarness>
        <ViewLockContext value={createViewLock(true)}>
          <HeaderStrip title="DEFAULT" linkStatus="connected" modeBanner={null} />
        </ViewLockContext>
      </StatusAreaHarness>,
    );
    const mark = screen.getByRole("status", { name: "View lock" });

    expect([
      screen.getByRole("heading", { name: "DEFAULT" }).nextElementSibling === mark,
      mark.textContent,
    ]).toEqual([true, "VIEW LOCKED"]);
  });
});
