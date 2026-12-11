import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LINK_STATUS_LABEL } from "../lib/serverLink";
import { stylesheetRule } from "../test/stylesheet";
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

  it("stacks every label in the slot's one cell, its width the widest's, the others unseen", () => {
    expect([
      stylesheetRule(".link-slot,\n.link-slot__forms"),
      stylesheetRule(".link-slot > *,\n.link-slot__forms > *"),
      stylesheetRule(".link-slot > .link-slot__forms"),
    ]).toEqual([
      expect.stringMatching(/display: inline-grid;[\s\S]*justify-items: start;/u),
      expect.stringContaining("grid-area: 1 / 1;"),
      expect.stringContaining("visibility: hidden;"),
    ]);
  });
});
