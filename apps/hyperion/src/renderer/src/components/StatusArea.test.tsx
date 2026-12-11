import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LINK_STATUS_LABEL } from "../lib/serverLink";
import {
  GraphicsStatusContext,
  GraphicsStatusStore,
  initialGraphicsStatus,
} from "../view/engine/status";
import { StatusArea } from "./StatusArea";

describe("the status area", () => {
  it("sizes the link status's slot by every label it can read, which only one reads", () => {
    const graphics = new GraphicsStatusStore(initialGraphicsStatus("vulkan", false));
    render(
      <GraphicsStatusContext value={graphics}>
        <StatusArea linkStatus="disconnected" modeBanner={null} />
      </GraphicsStatusContext>,
    );
    const link = screen.getByRole("status", { name: "Server link" });
    const slot = link.parentElement;
    const forms = slot?.querySelector("[aria-hidden='true']");

    expect([
      link.textContent,
      slot?.className,
      [...(forms?.children ?? [])].map((form) => form.textContent),
    ]).toEqual(["NO CARRIER", "link-slot", Object.values(LINK_STATUS_LABEL)]);
  });
});
