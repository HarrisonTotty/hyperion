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

/**
 * A dock in jsdom in the theme, its groups nested both ways in each column:
 * `(a over (a2 | a3)) | (b over (c | d))`, a panel to a group, each named by its panel.
 */
function nestedDock(): { readonly element: HTMLElement; readonly strips: Map<string, Element> } {
  const { api, element } = dockFixture();
  element.classList.add("dock-theme");
  const places = [
    ["a", undefined],
    ["b", { referencePanel: "a", direction: "right" }],
    ["a2", { referencePanel: "a", direction: "below" }],
    ["a3", { referencePanel: "a2", direction: "right" }],
    ["c", { referencePanel: "b", direction: "below" }],
    ["d", { referencePanel: "c", direction: "right" }],
  ] as const;
  for (const [id, position] of places) {
    api.addPanel({ id, component: "panel", ...(position === undefined ? {} : { position }) });
  }
  const strips = new Map<string, Element>();
  for (const [id] of places) {
    const strip = api.getPanel(id)?.group.element.querySelector(".dv-tabs-and-actions-container");
    if (strip === null || strip === undefined) {
      throw new Error(`the nested dock shows ${id} in a group of its own`);
    }
    strips.set(id, strip);
  }
  return { element, strips };
}

/** The side-by-side separator's rule, which each strip of a split's later view carries. */
const SEPARATOR =
  ".dock-theme\n  .dv-split-view-container.dv-horizontal\n  > .dv-view-container\n  > .dv-view:not(:first-child)\n  .dv-groupview\n  > .dv-tabs-and-actions-container";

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
    // Side by side, 1rem each side of the 4px sash; stacked, up into the group above from the
    // band's foot, since a tab strip always stands below.
    expect([hitArea("horizontal"), hitArea("vertical")]).toEqual([
      expect.stringMatching(/left: calc\(2px - 1rem\);\s*right: calc\(2px - 1rem\);/u),
      expect.stringMatching(/top: calc\(4px - 2rem\);\s*bottom: 0;/u),
    ]);
  });

  it("stands a stacked splitter's 4px band wholly above the tab strip below it", () => {
    // Dockview centres the sash on the groups' edge, where the lifted strip would cover its lower
    // half.
    expect(
      stylesheetRule(
        ".dock-theme .dv-split-view-container.dv-vertical > .dv-sash-container > .dv-sash",
      ),
    ).toContain("margin-top: -2px;");
  });

  it("draws the side-by-side separator inside the strip, as its left border (val-w02-final)", () => {
    expect(stylesheetRule(SEPARATOR)).toMatch(
      /border-left: 1px solid var\(--line\);\s*box-sizing: border-box;/u,
    );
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
    // The dock's own menu (plan W07, W07.T4), Dockview's given no items.
    expect([
      stylesheetRule(".dock-menu"),
      stylesheetRule(".dock-menu__item:hover"),
      stylesheetRule(".dock-menu__item:active"),
    ]).toEqual([
      expect.stringContaining("background: var(--surface-1);"),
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

  it("keeps every tab strip and every splitter in one stacking context, however the groups nest", () => {
    const { element, strips } = nestedDock();
    const sashes = [...element.querySelectorAll(".dv-sash")];

    // Every strip lifted, and no element between any strip or sash and the dock's own stacking
    // context that makes one of its own: so the strips' z-index orders them against every sash's.
    expect({
      sashes: sashes.length,
      lifted: [...strips.values()].every((strip) =>
        strip.matches(".dock-theme .dv-groupview > .dv-tabs-and-actions-container"),
      ),
      stackingContexts: [...strips.values(), ...sashes].flatMap((each) =>
        containersOf(each).flatMap(stackingOf),
      ),
    }).toEqual({ sashes: 5, lifted: true, stackingContexts: [] });
  });

  it("stands the tab strips over the splitters and under the overlays", () => {
    // The overlays: the tab's menu, the overflow list and the drop targets.
    const sash = Number(
      declared(DOCKVIEW_STYLES, ".dv-split-view-container .dv-sash-container .dv-sash", "z-index"),
    );
    const strip = Number(
      declared(STYLES, ".dock-theme .dv-groupview > .dv-tabs-and-actions-container", "z-index"),
    );
    const overlay = Number(Object.fromEntries(declarations())["--dv-overlay-z-index"]);

    expect({ overSashes: sash < strip, underOverlays: strip < overlay }).toEqual({
      overSashes: true,
      underOverlays: true,
    });
  });

  it("draws the separator on every strip off the dock's left edge, however the groups nest", () => {
    const { strips } = nestedDock();

    expect(
      Object.fromEntries(
        [...strips].map(([panel, strip]) => [
          panel,
          strip.matches(SEPARATOR.replace(/\s+/gu, " ")),
        ]),
      ),
    ).toEqual({ a: false, a2: false, a3: true, b: true, c: true, d: true });
  });
});
