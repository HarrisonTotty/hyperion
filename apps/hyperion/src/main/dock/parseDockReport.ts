/**
 * Reads the dock's report from `unknown` (plan W02, W02.T7.a; Design notes 9 and 13): the renderer's
 * word on which panels are shown and which can be, from which main draws View > Instrument Panels.
 *
 * @remarks
 * Pure, importing only the catalogue, so that it is tested in Node. The report crosses the bridge
 * from a less trusted process, so every member is checked: a panel is an instance ID of the
 * catalogue's grammar, never twice, and never a further copy of a one-copy panel; the list is no
 * longer than every panel's first copy and each further copy to the cap. Members it doesn't know,
 * a later plan's, are left out.
 */

import type { DockReport, DockReportPanel } from "../../preload/api";
import {
  catalogueEntry,
  MAX_PANEL_COPIES,
  PANEL_CATALOGUE,
  parseInstanceId,
} from "../../renderer/src/dock/catalogue";

/** The most panels a report can hold: every panel's copies to the cap. */
export const MAX_REPORTED_PANELS = PANEL_CATALOGUE.length * MAX_PANEL_COPIES;

/** A report read: the report, or why it is refused. */
export type DockReportRead =
  | { readonly kind: "report"; readonly report: DockReport }
  | { readonly kind: "refused"; readonly reason: string };

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Text from the report as a log line quotes it: at most 64 characters, in JSON's quotes. */
function quoted(text: string): string {
  return JSON.stringify(text.length > 64 ? `${text.slice(0, 64)}…` : text);
}

/** One panel of the report, or why it is refused. */
function parsePanel(
  value: unknown,
  index: number,
):
  | { readonly kind: "panel"; readonly panel: DockReportPanel }
  | { readonly kind: "refused"; readonly reason: string } {
  if (!isRecord(value)) {
    return { kind: "refused", reason: `panel ${String(index)} is not an object` };
  }
  const id = value["id"];
  const shown = value["shown"];
  const available = value["available"];
  if (typeof id !== "string") {
    return { kind: "refused", reason: `panel ${String(index)} has no ID` };
  }
  const instance = parseInstanceId(id);
  if (instance === null) {
    return {
      kind: "refused",
      reason: `panel ${String(index)}'s ID ${quoted(id)} names no panel's copy`,
    };
  }
  if (instance.copy > 1 && catalogueEntry(instance.panel).copies === "one") {
    return { kind: "refused", reason: `${id} is a further copy of a panel that allows one` };
  }
  if (typeof shown !== "boolean" || typeof available !== "boolean") {
    return { kind: "refused", reason: `${id}'s shown and available are not both true or false` };
  }
  return { kind: "panel", panel: { id, shown, available } };
}

/** Reads the dock's report, refusing it whole at the first member out of shape. */
export function parseDockReport(value: unknown): DockReportRead {
  if (!isRecord(value)) {
    return { kind: "refused", reason: "it is not an object" };
  }
  const given = value["panels"];
  if (!Array.isArray(given)) {
    return { kind: "refused", reason: "it has no list of panels" };
  }
  const panels: ReadonlyArray<unknown> = given;
  if (panels.length > MAX_REPORTED_PANELS) {
    return {
      kind: "refused",
      reason: `it lists ${String(panels.length)} panels, more than the ${String(MAX_REPORTED_PANELS)} there can be`,
    };
  }
  const read: DockReportPanel[] = [];
  const seen = new Set<string>();
  for (const [index, each] of panels.entries()) {
    const parsed = parsePanel(each, index);
    if (parsed.kind === "refused") {
      return parsed;
    }
    if (seen.has(parsed.panel.id)) {
      return { kind: "refused", reason: `it lists ${parsed.panel.id} twice` };
    }
    seen.add(parsed.panel.id);
    read.push(parsed.panel);
  }
  return { kind: "report", report: { panels: read } };
}
