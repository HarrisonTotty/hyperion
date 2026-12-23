/**
 * A stylesheet's rules and their selectors' specificity, for the tests that check what wins the
 * cascade where jsdom applies no stylesheet: the dock's theme over Dockview's own rules (plan W02,
 * W02.T4.c), whose order differs between the dev server and the built bundle.
 */

/** A declaration's value, without `!important`, and whether it was important. */
export interface CssDeclaration {
  readonly value: string;
  readonly important: boolean;
}

/** A style rule: its selectors, its declarations by property, and the at-rules it stands in. */
export interface CssRule {
  readonly selectors: readonly string[];
  readonly declarations: ReadonlyMap<string, CssDeclaration>;
  /** The `@media` and `@supports` preludes it stands in, outermost first; empty at the top. */
  readonly conditions: readonly string[];
}

/** A selector's specificity: its IDs, its classes, attributes and pseudo-classes, its types. */
export type Specificity = readonly [number, number, number];

/** The at-rules whose rules apply where their condition holds, and so are read. */
const CONDITIONAL = /^@(?:media|supports|container|layer)\b/u;

/** The index just past the block whose opening brace is just before `from`. */
function blockEnd(text: string, from: number): number {
  let depth = 1;
  let at = from;
  while (depth > 0 && at < text.length) {
    if (text[at] === "{") {
      depth += 1;
    } else if (text[at] === "}") {
      depth -= 1;
    }
    at += 1;
  }
  return at;
}

function declarationsOf(body: string): Map<string, CssDeclaration> {
  const declarations = new Map<string, CssDeclaration>();
  for (const part of body.split(";")) {
    const colon = part.indexOf(":");
    const property = part.slice(0, colon).trim();
    if (colon < 0 || property.length === 0) {
      continue;
    }
    const raw = part.slice(colon + 1).trim();
    const important = /!\s*important$/u.test(raw);
    declarations.set(property, {
      value: raw.replace(/\s*!\s*important$/u, ""),
      important,
    });
  }
  return declarations;
}

/** Reads the rules of the block from `from` to its closing brace, or to the text's end. */
function readBlock(
  text: string,
  from: number,
  conditions: readonly string[],
  rules: CssRule[],
): number {
  let at = from;
  while (at < text.length) {
    const open = text.indexOf("{", at);
    const close = text.indexOf("}", at);
    if (close >= 0 && (open < 0 || close < open)) {
      return close + 1;
    }
    if (open < 0) {
      return text.length;
    }
    // A statement such as `@import …;` before the block ends at its semicolon.
    const prelude = text.slice(at, open);
    const head = prelude.slice(prelude.lastIndexOf(";") + 1).trim();
    if (CONDITIONAL.test(head)) {
      at = readBlock(text, open + 1, [...conditions, head], rules);
    } else if (head.startsWith("@")) {
      at = blockEnd(text, open + 1);
    } else {
      const end = blockEnd(text, open + 1);
      rules.push({
        selectors: splitSelectorList(head),
        declarations: declarationsOf(text.slice(open + 1, end - 1)),
        conditions,
      });
      at = end;
    }
  }
  return at;
}

/** The style rules of a stylesheet's text, in order, those in `@media` and `@supports` among them. */
export function cssRules(text: string): CssRule[] {
  const rules: CssRule[] = [];
  readBlock(text.replace(/\/\*[\s\S]*?\*\//gu, ""), 0, [], rules);
  return rules;
}

/** A selector list's selectors, split at its top-level commas, each one's white space one space. */
export function splitSelectorList(list: string): string[] {
  const selectors: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of list) {
    if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    }
    if (character === "," && depth === 0) {
      selectors.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  selectors.push(current);
  return selectors
    .map((selector) => selector.trim().replace(/\s+/gu, " "))
    .filter((selector) => selector.length > 0);
}

/** Orders two specificities: negative where `a` is lower, zero where they tie. */
export function compareSpecificity(a: Specificity, b: Specificity): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** The pseudo-elements CSS 2 wrote with one colon, which count as elements. */
const LEGACY_PSEUDO_ELEMENTS = new Set(["before", "after", "first-line", "first-letter"]);

const NAME = /[\w-]/u;

/** The index just past the name that starts at `from`. */
function nameEnd(selector: string, from: number): number {
  let at = from;
  while (at < selector.length && NAME.test(selector.charAt(at))) {
    at += 1;
  }
  return at;
}

/** The index of the parenthesis that closes the one at `open`. */
function closingParenthesis(selector: string, open: number): number {
  let depth = 0;
  for (let at = open; at < selector.length; at += 1) {
    if (selector[at] === "(") {
      depth += 1;
    } else if (selector[at] === ")") {
      depth -= 1;
      if (depth === 0) {
        return at;
      }
    }
  }
  return selector.length;
}

/** The highest specificity in a selector list, as `:is()`, `:not()` and `:has()` count theirs. */
function highest(list: string): Specificity {
  return splitSelectorList(list)
    .map(specificity)
    .reduce<Specificity>(
      (best, next) => (compareSpecificity(next, best) > 0 ? next : best),
      [0, 0, 0],
    );
}

/**
 * A selector's specificity, as Selectors Level 4 counts it: `:where()` counts nothing, and `:is()`,
 * `:not()` and `:has()` count their most specific argument.
 */
export function specificity(selector: string): Specificity {
  let ids = 0;
  let classes = 0;
  let types = 0;
  let at = 0;
  while (at < selector.length) {
    const character = selector.charAt(at);
    if (character === "#" || character === ".") {
      if (character === "#") {
        ids += 1;
      } else {
        classes += 1;
      }
      at = nameEnd(selector, at + 1);
    } else if (character === "[") {
      classes += 1;
      at = selector.indexOf("]", at) + 1;
    } else if (character === ":") {
      const element = selector[at + 1] === ":";
      const start = at + (element ? 2 : 1);
      at = nameEnd(selector, start);
      const name = selector.slice(start, at);
      let argument = "";
      if (selector[at] === "(") {
        const close = closingParenthesis(selector, at);
        argument = selector.slice(at + 1, close);
        at = close + 1;
      }
      if (element || LEGACY_PSEUDO_ELEMENTS.has(name)) {
        types += 1;
      } else if (name === "is" || name === "not" || name === "has") {
        const [a, b, c] = highest(argument);
        ids += a;
        classes += b;
        types += c;
      } else if (name !== "where") {
        classes += 1;
      }
    } else if (NAME.test(character)) {
      types += 1;
      at = nameEnd(selector, at);
    } else {
      at += 1;
    }
  }
  return [ids, classes, types];
}

/** What a selector's last compound selects: its classes, outside any `:is()` or `:not()`. */
export interface SelectorSubject {
  readonly classes: ReadonlySet<string>;
  /** `before`, `after` or another pseudo-element's name, or `null` for the element itself. */
  readonly pseudoElement: string | null;
}

/** The subject of a selector, its last compound. */
export function subjectOf(selector: string): SelectorSubject {
  let depth = 0;
  let start = 0;
  for (let at = 0; at < selector.length; at += 1) {
    const character = selector.charAt(at);
    if (character === "(") {
      depth += 1;
    } else if (character === ")") {
      depth -= 1;
    } else if (depth === 0 && " >+~".includes(character)) {
      start = at + 1;
    }
  }
  let compound = selector.slice(start).trim();
  for (let open = compound.indexOf("("); open >= 0; open = compound.indexOf("(")) {
    compound = compound.slice(0, open) + compound.slice(closingParenthesis(compound, open) + 1);
  }
  const element = /::?([\w-]+)$/u.exec(compound)?.[1];
  const pseudoElement =
    element !== undefined &&
    (compound.includes(`::${element}`) || LEGACY_PSEUDO_ELEMENTS.has(element))
      ? element
      : null;
  return {
    classes: new Set([...compound.matchAll(/\.([\w-]+)/gu)].map(([, name]) => name ?? "")),
    pseudoElement,
  };
}

/** The longhands a shorthand sets that the dock's rules and Dockview's both use. */
const LONGHANDS: Readonly<Record<string, readonly string[]>> = {
  background: ["background-color", "background-image", "background-position", "background-size"],
  border: ["border-top", "border-right", "border-bottom", "border-left", "border-color"],
  "border-top": ["border-top-width", "border-top-style", "border-top-color"],
  "border-color": ["border-top-color", "border-right-color", "border-bottom-color"],
  inset: ["top", "right", "bottom", "left"],
  margin: ["margin-top", "margin-right", "margin-bottom", "margin-left"],
  outline: ["outline-color", "outline-style", "outline-width"],
  padding: ["padding-top", "padding-right", "padding-bottom", "padding-left"],
  transition: [
    "transition-property",
    "transition-duration",
    "transition-timing-function",
    "transition-delay",
  ],
};

/** A property with every longhand it sets, its longhands' own among them. */
export function propertiesSet(property: string): ReadonlySet<string> {
  const found = new Set([property]);
  for (const longhand of LONGHANDS[property] ?? []) {
    for (const each of propertiesSet(longhand)) {
      found.add(each);
    }
  }
  return found;
}
