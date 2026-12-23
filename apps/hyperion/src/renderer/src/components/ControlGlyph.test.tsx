import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ControlGlyph } from "./ControlGlyph";

describe("the Control key's sign (plan W07, Design note 2)", () => {
  it("draws the sign in currentColor and reads Control+", () => {
    const { container } = render(<ControlGlyph />);

    expect([
      container.querySelector("svg path")?.getAttribute("stroke"),
      screen.getByText("Control+").className,
    ]).toEqual(["currentColor", "visually-hidden"]);
  });

  it("types no U+2303", () => {
    const { container } = render(<ControlGlyph />);

    expect(container.textContent).not.toContain("\u2303");
  });
});
