import DOCKVIEW_STYLES from "dockview-react/dist/styles/dockview.css?raw";
import { describe, expect, it } from "vitest";

import STYLES from "../styles.css?raw";
import {
  compareSpecificity,
  type CssDeclaration,
  cssRules,
  propertiesSet,
  specificity,
  subjectOf,
} from "../test/cssCascade";
import { dockFixture } from "../test/dockFixture";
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

/**
 * Dockview's selectors for what the dock never uses, by a class in them: its own themes, a strip at
 * a group's foot or side, tab groups and a lone tab across its strip; and a dragged tab's padding,
 * which Dockview sets `!important` to win while the drag lasts.
 */
const NOT_THE_DOCKS = [
  "dockview-theme-",
  "dv-groupview-header-bottom",
  "dv-tabs-container-vertical",
  "dv-tab--group-collapsed",
  "dv-tab--grouped",
  "dv-full-width-single-tab",
  "dv-tab--dragging",
];

/** A declaration's value as the cascade compares it, a zero length as `0`. */
function comparable({ value }: CssDeclaration): string {
  return value.replace(/\b0px\b/gu, "0");
}

/** Whether `ours` beats `theirs` whatever their order: on importance, else on specificity. */
function outranks(
  ours: { readonly selector: string; readonly declaration: CssDeclaration },
  theirs: { readonly selector: string; readonly declaration: CssDeclaration },
): boolean {
  if (ours.declaration.important !== theirs.declaration.important) {
    return ours.declaration.important;
  }
  return compareSpecificity(specificity(ours.selector), specificity(theirs.selector)) > 0;
}

/**
 * Each of the theme's `.dock-theme` declarations that a Dockview rule for the same element (a class
 * of its subject shared, the same pseudo-element) sets otherwise, and that wins only by coming
 * later, or loses: as `<ours> <property> | <theirs>`.
 */
function tiedOrLost(): string[] {
  const theirs = cssRules(DOCKVIEW_STYLES).flatMap((rule) =>
    rule.selectors
      .filter((selector) => !NOT_THE_DOCKS.some((name) => selector.includes(name)))
      .map((selector) => ({ selector, subject: subjectOf(selector), rule })),
  );
  const found = new Set<string>();
  for (const rule of cssRules(STYLES)) {
    for (const selector of rule.selectors.filter((each) => each.startsWith(".dock-theme "))) {
      const subject = subjectOf(selector);
      const rivals = theirs.filter(
        (rival) =>
          rival.subject.pseudoElement === subject.pseudoElement &&
          [...subject.classes].some(
            (name) => name !== "dock-theme" && rival.subject.classes.has(name),
          ),
      );
      for (const [property, declaration] of rule.declarations) {
        const set = propertiesSet(property);
        for (const rival of rivals) {
          for (const [theirProperty, theirDeclaration] of rival.rule.declarations) {
            const overlaps = [...propertiesSet(theirProperty)].some((each) => set.has(each));
            if (
              overlaps &&
              comparable(declaration) !== comparable(theirDeclaration) &&
              !outranks(
                { selector, declaration },
                { selector: rival.selector, declaration: theirDeclaration },
              )
            ) {
              found.add(`${selector} ${property} | ${rival.selector}`);
            }
          }
        }
      }
    }
  }
  return [...found];
}

/**
 * Whether a declaration makes its element a stacking context (CSS Positioned Layout, "stacking
 * context"), by property: a `z-index` counts even unpositioned, as a flex item's does.
 */
const STACKS: Readonly<Record<string, (value: string) => boolean>> = {
  "z-index": (value) => value !== "auto",
  opacity: (value) => Number.parseFloat(value) < 1,
  isolation: (value) => value === "isolate",
  "mix-blend-mode": (value) => value !== "normal",
  "will-change": (value) =>
    /transform|translate|rotate|scale|opacity|filter|perspective|clip-path|mask|isolation|z-index/u.test(
      value,
    ),
  contain: (value) => /paint|layout|strict|content/u.test(value),
  position: (value) => value === "fixed" || value === "sticky",
  transform: (value) => value !== "none",
  translate: (value) => value !== "none",
  rotate: (value) => value !== "none",
  scale: (value) => value !== "none",
  filter: (value) => value !== "none",
  "backdrop-filter": (value) => value !== "none",
  perspective: (value) => value !== "none",
  "clip-path": (value) => value !== "none",
  mask: (value) => value !== "none",
};

/** Every style rule of Dockview's stylesheet and the theme's, each selector apart. */
const EVERY_SELECTOR = [...cssRules(DOCKVIEW_STYLES), ...cssRules(STYLES)].flatMap((rule) =>
  rule.selectors.map((selector) => ({ selector, rule })),
);

/**
 * Whether `selector` could select `element` in any state: the pointer's and the focus's states
 * taken as held, since jsdom holds none.
 */
function couldSelect(element: Element, selector: string): boolean {
  const anyState = selector.replace(/:(?:hover|active|focus-visible|focus-within|focus)\b/gu, "");
  try {
    return element.matches(anyState.length > 0 ? anyState : "*");
  } catch {
    // A selector jsdom can't read (`:has(:focus-visible)`) is a tab's or a pane's, never one of
    // the grid's own containers.
    return false;
  }
}

/** What makes `element` a stacking context, as `<selector or style> <property>: <value>`. */
function stackingOf(element: HTMLElement): string[] {
  const found: string[] = [];
  for (const { selector, rule } of EVERY_SELECTOR) {
    if (subjectOf(selector).pseudoElement !== null || !couldSelect(element, selector)) {
      continue;
    }
    for (const [property, { value }] of rule.declarations) {
      if (STACKS[property]?.(value) === true) {
        found.push(`${selector} ${property}: ${value}`);
      }
    }
  }
  for (const property of Object.keys(STACKS)) {
    const value = element.style.getPropertyValue(property);
    if (value.length > 0 && STACKS[property]?.(value) === true) {
      found.push(`style ${property}: ${value}`);
    }
  }
  return found;
}

/** The elements from `element`'s parent up to the dock's own element, which holds every group. */
function containersOf(element: Element): HTMLElement[] {
  const chain: HTMLElement[] = [];
  for (let at = element.parentElement; at !== null; at = at.parentElement) {
    if (at.classList.contains("dv-dockview")) {
      return chain;
    }
    chain.push(at);
  }
  throw new Error("an element of the dock stands in its .dv-dockview");
}

/** A declaration's value in the one rule of a stylesheet's text for exactly `selector`. */
function declared(text: string, selector: string, property: string): string | undefined {
  return cssRules(text)
    .find((rule) => rule.selectors.includes(selector))
    ?.declarations.get(property)?.value;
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

  it("takes a splitter's 2rem hit area from the groups' content", () => {
    // Side by side, 1rem each side of the 4px sash; stacked, up into the group above, since a tab
    // strip always stands below.
    expect([hitArea("horizontal"), hitArea("vertical")]).toEqual([
      expect.stringMatching(/left: calc\(2px - 1rem\);\s*right: calc\(2px - 1rem\);/u),
      expect.stringMatching(/top: calc\(2px - 2rem\);\s*bottom: 0;/u),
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

  it("draws the visible tab's rule over the tab, so that HIDE stands its full height", () => {
    expect([
      stylesheetRule(".dock-theme .dv-tab"),
      stylesheetRule(".dock-theme .dv-tab.dv-active-tab::after"),
    ]).toEqual([
      expect.not.stringContaining("border"),
      expect.stringMatching(/border-top: 2px solid var\(--accent\);\s*pointer-events: none;/u),
    ]);
  });

  it("sets the tab's menu on --surface-1, apart from its items' hovered and pressed surfaces", () => {
    expect([
      Object.fromEntries(declarations())["--dv-context-menu-background-color"],
      stylesheetRule(".dock-theme .dv-context-menu-item:hover"),
      stylesheetRule(".dock-theme .dv-context-menu-item:active"),
    ]).toEqual([
      "var(--surface-1)",
      expect.stringContaining("background: var(--surface-2);"),
      expect.stringContaining("background: var(--surface-0);"),
    ]);
  });
});

describe("the dock's theme over Dockview's own rules (val-w02-rest)", () => {
  // The dev server keeps the entry's import order, Dockview's stylesheet first; the built bundle
  // links the client's shared stylesheet before it. So a rule that ties wins in one and not the
  // other.
  it("outranks every Dockview rule it overrides, on importance or specificity, not order", () => {
    expect(tiedOrLost()).toEqual([]);
  });

  it("lifts every tab strip over every splitter, however the groups nest", () => {
    const { api, element } = dockFixture();
    element.classList.add("dock-theme");
    // A | (B over (C | D)): splits three deep, both ways.
    api.addPanel({ id: "a", component: "panel" });
    api.addPanel({
      id: "b",
      component: "panel",
      position: { referencePanel: "a", direction: "right" },
    });
    api.addPanel({
      id: "c",
      component: "panel",
      position: { referencePanel: "b", direction: "below" },
    });
    api.addPanel({
      id: "d",
      component: "panel",
      position: { referencePanel: "c", direction: "right" },
    });
    const strips = [...element.querySelectorAll(".dv-tabs-and-actions-container")];
    const sashes = [...element.querySelectorAll(".dv-sash")];

    // One stacking context holds every strip and every sash, whatever their nesting, so the
    // strips' z-index stands them over every sash's, and under the overlays' (the tab's menu, the
    // overflow list, the drop targets).
    expect({
      strips: strips.length,
      sashes: sashes.length >= 3,
      lifted: strips.every((strip) =>
        strip.matches(".dock-theme .dv-groupview > .dv-tabs-and-actions-container"),
      ),
      stackingContexts: [...strips, ...sashes].flatMap((each) =>
        containersOf(each).flatMap(stackingOf),
      ),
    }).toEqual({ strips: 4, sashes: true, lifted: true, stackingContexts: [] });
    const sash = Number(
      declared(DOCKVIEW_STYLES, ".dv-split-view-container .dv-sash-container .dv-sash", "z-index"),
    );
    const strip = Number(
      declared(STYLES, ".dock-theme .dv-groupview > .dv-tabs-and-actions-container", "z-index"),
    );
    const overlay = Number(Object.fromEntries(declarations())["--dv-overlay-z-index"]);
    expect([sash < strip, strip < overlay]).toEqual([true, true]);
  });
});
