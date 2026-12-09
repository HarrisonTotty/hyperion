import { describe, expect, it } from "vitest";

import { stylesheetRule } from "../test/stylesheet";

/** `.dock-theme`'s declarations, each name with its value. */
function declarations(): ReadonlyArray<readonly [string, string]> {
  return stylesheetRule(".dock-theme")
    .split(";")
    .map((declaration) => declaration.trim())
    .filter((declaration) => declaration.length > 0)
    .map((declaration) => {
      const colon = declaration.indexOf(":");
      return [declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim()] as const;
    });
}

// A number with a unit of length, which the theme gives in rem alone (Decision 9).
const LENGTH = /\d(?:px|em|ex|ch|vh|vw|vmin|vmax|pt|pc|cm|mm|in|%)(?![a-z])/u;

describe("the dock's theme", () => {
  it("gives every length in rem", () => {
    const lengths = declarations().filter(
      ([, value]) => LENGTH.test(value) || /\drem/u.test(value),
    );

    expect({
      inRem: lengths.length > 0,
      notInRem: lengths.filter(([, value]) => LENGTH.test(value)),
    }).toEqual({ inRem: true, notInRem: [] });
  });

  it("gives the drop overlay no fill and no status colour", () => {
    const theme = Object.fromEntries(declarations());

    expect({
      fill: theme["--dv-drag-over-background-color"],
      border: theme["--dv-drag-over-border"],
      statusColours: Object.entries(theme).filter(([, value]) => value.includes("--status-")),
    }).toEqual({ fill: "transparent", border: "0.125rem solid var(--accent)", statusColours: [] });
  });
});
