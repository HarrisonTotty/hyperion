import { describe, expect, it } from "vitest";

import { stylesheetRule, stylesheetRuleIn } from "../test/stylesheet";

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

/** A splitter's hit-area rule, side by side (`horizontal`) or stacked (`vertical`). */
function hitArea(orientation: "horizontal" | "vertical"): string {
  return stylesheetRule(
    `.dock-theme\n  .dv-split-view-container.dv-${orientation}\n  > .dv-sash-container\n  > .dv-sash:not(.dv-disabled)::before`,
  );
}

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

  it("times the drop and the strip's scrollbar at 100 ms, none under reduced motion", () => {
    const reduced = "@media (prefers-reduced-motion: reduce)";

    expect([
      stylesheetRule(".dock-theme .dv-drop-target-container"),
      stylesheetRule(".dock-theme .dv-scrollable .dv-scrollbar"),
      stylesheetRuleIn(reduced, ".dock-theme .dv-drop-target-container"),
      stylesheetRuleIn(reduced, ".dock-theme .dv-scrollable .dv-scrollbar-horizontal"),
    ]).toEqual([
      expect.stringContaining("--dv-transition-duration: 100ms;"),
      expect.stringContaining("transition-duration: 100ms;"),
      expect.stringContaining("--dv-transition-duration: 0ms;"),
      expect.stringContaining("transition: none;"),
    ]);
  });

  it("keeps a splitter's hit area off the tab strips", () => {
    // Side by side, it starts below the strips; stacked, it reaches up into the group above alone.
    expect([hitArea("horizontal"), hitArea("vertical")]).toEqual([
      expect.stringContaining("top: 2rem;"),
      expect.stringMatching(/top: -1\.75rem;\s*bottom: 0;/u),
    ]);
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
