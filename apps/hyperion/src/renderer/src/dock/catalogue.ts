/**
 * The panel catalogue: every instrument panel's data, and the instance IDs of its copies (plan W02,
 * Design note 3; the brainstorm's Decisions 3 and 8).
 *
 * @remarks
 * Pure data and functions with no DOM or React types, so that the main process can import it
 * (`tsconfig.node.json` lists it) to build View > Instrument Panels and to check a saved layout.
 * `registry.ts` adds each panel's component, and a panel's Dockview component key is its ID.
 */

/**
 * Identifies one of the client's instrument panels. Saved layouts name panels by it, so an ID never
 * changes once released.
 */
export type PanelId = "test-pattern" | "gpu-test" | "list-test";

/**
 * The panel system's ten categories (`docs/frontend/panel-system.md`) in its own order, which View >
 * Instrument Panels keeps, one submenu each.
 *
 * @remarks
 * The labels are the brainstorm's ("The application menu"): the panel system's headings, but
 * `Debug` for its "Debug / Cheating". Three hold `&`, which Electron reads as a mnemonic on Windows
 * and Linux, so the menu's conversion must double it (W02.T7.b). They are in the OS's title case,
 * which W06's draft of the menu's labels puts to the UX ruling.
 */
export const PANEL_CATEGORIES = [
  { id: "photorealistic", label: "Photorealistic / Rendered" },
  { id: "navigation", label: "Navigation" },
  { id: "scientific", label: "Scientific" },
  { id: "flight-instruments", label: "Flight Instruments" },
  { id: "communications", label: "Communications & Diplomacy" },
  { id: "tactical", label: "Tactical & Military" },
  { id: "engineering", label: "Engineering" },
  { id: "operations", label: "Operations & Logistics" },
  { id: "miscellaneous", label: "Miscellaneous" },
  { id: "debug", label: "Debug" },
] as const satisfies ReadonlyArray<{ readonly id: string; readonly label: string }>;

/** One of the panel system's categories, each a submenu of View > Instrument Panels. */
export type PanelCategory = (typeof PANEL_CATEGORIES)[number]["id"];

/**
 * A panel's data: the brainstorm's `PanelDefinition` but its `component`, which `registry.ts`'s
 * `PanelDefinition` adds.
 */
export interface PanelCatalogueEntry {
  readonly id: PanelId;
  /**
   * The panel's tab title and menu entry: upper case and unique. A further copy's title adds its
   * number (`TEST PATTERN 2`).
   */
  readonly title: string;
  readonly category: PanelCategory;
  /**
   * The least size the panel lays out at, in rem, so that it scales with the interface scale; the
   * dock sets it as the panel's minimum in px at the document's rem.
   */
  readonly minimum: { readonly widthRem: number; readonly heightRem: number };
  /** How the panel draws: a GPU panel follows W05's extra rules. */
  readonly draws: "dom" | "gpu";
  /** The builds that offer the panel: every build, or development builds alone. */
  readonly build: "all" | "development";
  /**
   * How many copies a client may show at once (Decision 3): `one`, the default for every important
   * panel, or `several`, up to {@link MAX_PANEL_COPIES}.
   */
  readonly copies: "one" | "several";
}

/** The most copies of a panel shown at once, the first included, which bounds the menu. */
export const MAX_PANEL_COPIES = 9;

// One entry per panel ID, the key its own `id`, so that the type checker holds the catalogue
// complete and its IDs unique. The order within a category is the menu's.
const PANEL_ENTRIES: { readonly [P in PanelId]: PanelCatalogueEntry & { readonly id: P } } = {
  "test-pattern": {
    id: "test-pattern",
    title: "TEST PATTERN",
    category: "debug",
    // Its seven readings, the last eight keys on as many lines at B612's tallest line height, the
    // OS/2 metrics' 1.339 em (W02.T3).
    minimum: { widthRem: 24, heightRem: 22 },
    draws: "dom",
    build: "development",
    // Several, to exercise the copies' path while no real panel allows them (plan W02, Design note 3).
    copies: "several",
  },
  "gpu-test": {
    id: "gpu-test",
    title: "GPU TEST",
    category: "debug",
    // Its fifteen readings on their plate over the scene (plan W05, W05.T6), a display's name on two
    // lines: 16 lines of 0.875rem at B612's 1.339 em (W02.T3), 14 gaps of 0.25rem, 1rem of padding
    // and 1rem of insets, 24.25rem high; `INTERVAL MEDIAN`, 9.8rem, the 1.5rem gap and 27 ch of B612
    // Mono's 0.65 em figures, 15.4rem, with 1.5rem of padding, 28.2rem wide, leaving the graphics
    // statement beside it some 14rem.
    minimum: { widthRem: 44, heightRem: 25 },
    draws: "gpu",
    build: "development",
    // Several, so that two copies in two windows show one device (Design note 9).
    copies: "several",
  },
  "list-test": {
    id: "list-test",
    title: "LIST TEST",
    category: "debug",
    minimum: { widthRem: 16, heightRem: 12 },
    draws: "dom",
    build: "development",
    copies: "one",
  },
};

/** Every panel the client knows, built or offered or not, in the menu's order within a category. */
export const PANEL_CATALOGUE: ReadonlyArray<PanelCatalogueEntry> = Object.values(PANEL_ENTRIES);

/** A panel's catalogue entry. */
export function catalogueEntry(panel: PanelId): PanelCatalogueEntry {
  return PANEL_ENTRIES[panel];
}

/** Whether `text` is a panel's ID. */
export function isPanelId(text: string): text is PanelId {
  return Object.hasOwn(PANEL_ENTRIES, text);
}

/**
 * A panel's instance ID: its first copy's is the panel's own ID, so that a saved layout stays valid
 * if the panel's `copies` changes, and each further copy's is `<panel id>:<n>`, n from 2 to
 * {@link MAX_PANEL_COPIES}. Layouts and the state stores are keyed by it.
 */
export type PanelInstanceId = PanelId | `${PanelId}:${number}`;

/**
 * A copy's instance ID: the panel's own for copy 1, `<panel id>:<copy>` for any other.
 *
 * @param copy - A whole number from 1 to {@link MAX_PANEL_COPIES}.
 * @throws RangeError for any other copy, whose ID {@link parseInstanceId} would refuse.
 */
export function instanceId(panel: PanelId, copy: number): PanelInstanceId {
  if (!Number.isInteger(copy) || copy < 1 || copy > MAX_PANEL_COPIES) {
    throw new RangeError(`a copy is 1 to ${MAX_PANEL_COPIES}, got ${copy}`);
  }
  return copy === 1 ? panel : `${panel}:${copy}`;
}

/**
 * A copy's tab title: the panel's title for the first, `<TITLE> <copy>` for a further one
 * (`TEST PATTERN 2`).
 */
export function instanceTitle(panel: PanelId, copy: number): string {
  const title = catalogueEntry(panel).title;
  return copy === 1 ? title : `${title} ${copy}`;
}

const INSTANCE_ID = /^(?<panel>[a-z][a-z-]*)(?::(?<copy>[1-9][0-9]*))?$/u;

/**
 * Reads an instance ID: the panel and its copy, 1 for the first, or `null` for any text outside the
 * grammar (an unknown panel, `:1`, a copy past the cap, a leading zero).
 *
 * @remarks
 * It reads the grammar alone: a further copy of a one-copy panel parses, and the saved layout's
 * parser drops it.
 */
export function parseInstanceId(
  text: string,
): { readonly panel: PanelId; readonly copy: number } | null {
  const groups = INSTANCE_ID.exec(text)?.groups;
  const panel = groups?.["panel"];
  if (panel === undefined || !isPanelId(panel)) {
    return null;
  }
  const copyText = groups?.["copy"];
  if (copyText === undefined) {
    return { panel, copy: 1 };
  }
  const copy = Number(copyText);
  return copy >= 2 && copy <= MAX_PANEL_COPIES ? { panel, copy } : null;
}

/**
 * The copy New `<TITLE>` opens next: the lowest n from 2 whose instance is not in `shown`, or `null`
 * where every one to the cap is shown, or the panel allows one copy.
 *
 * @param shown - The instance IDs shown now, in any window.
 */
export function nextCopy(panel: PanelId, shown: ReadonlySet<string>): number | null {
  if (catalogueEntry(panel).copies === "one") {
    return null;
  }
  for (let copy = 2; copy <= MAX_PANEL_COPIES; copy += 1) {
    if (!shown.has(instanceId(panel, copy))) {
      return copy;
    }
  }
  return null;
}

/**
 * Whether this build offers the panel: every build offers an `all` panel, and only a development
 * build a `development` one.
 *
 * @param developmentBuild - `HyperionApi.developmentBuild` in the renderer, `MenuState`'s in main.
 */
export function panelAvailable(
  entry: Pick<PanelCatalogueEntry, "build">,
  developmentBuild: boolean,
): boolean {
  let available: boolean;
  switch (entry.build) {
    case "all":
      available = true;
      break;
    case "development":
      available = developmentBuild;
      break;
  }
  return available;
}
