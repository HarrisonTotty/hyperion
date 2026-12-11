/**
 * Reads the dock's report from `unknown` (plan W02, W02.T7.a; Design notes 9 and 13): the renderer's
 * word on which panels are shown and which can be, from which main draws View > Instrument Panels.
 *
 * @remarks
 * Pure, importing only the catalogue and the popout name's form, so that it is tested in Node. The
 * report crosses the bridge from a less trusted process, so every member is checked: a panel is an
 * instance ID of the catalogue's grammar, never twice, and never a further copy of a one-copy panel;
 * the list is no longer than every panel's first copy and each further copy to the cap. A popout
 * (plan W03, W03.T6) has a popout's name, never twice, and a minimum of two finite lengths of 0 to
 * 16,384 px; there are no more popouts than panels. Members it doesn't know, a later plan's, are
 * left out.
 */

import type { DockReport, DockReportPanel, PopoutReport } from "../../preload/api";
import {
  catalogueEntry,
  MAX_PANEL_COPIES,
  PANEL_CATALOGUE,
  parseInstanceId,
} from "../../renderer/src/dock/catalogue";
import { isPopoutName } from "../popouts";

/** The most panels a report can hold: every panel's copies to the cap. */
export const MAX_REPORTED_PANELS = PANEL_CATALOGUE.length * MAX_PANEL_COPIES;

/** The longest side a popout's minimum may take, px: Chromium's largest window. */
const MAX_MINIMUM_PX = 16_384;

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

/** Whether `value` is a minimum's length: finite, 0 to {@link MAX_MINIMUM_PX}. */
function isMinimumLength(value: unknown): value is number {
  return (
    typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= MAX_MINIMUM_PX
  );
}

/** One popout of the report, or why it is refused. */
function parsePopout(
  value: unknown,
  index: number,
):
  | { readonly kind: "popout"; readonly popout: PopoutReport }
  | { readonly kind: "refused"; readonly reason: string } {
  if (!isRecord(value)) {
    return { kind: "refused", reason: `popout ${String(index)} is not an object` };
  }
  const name = value["name"];
  const minimum = value["minimumPx"];
  if (typeof name !== "string" || !isPopoutName(name)) {
    return { kind: "refused", reason: `popout ${String(index)} has no popout's name` };
  }
  if (!isRecord(minimum)) {
    return { kind: "refused", reason: `popout ${quoted(name)} has no minimum` };
  }
  const width = minimum["width"];
  const height = minimum["height"];
  if (!isMinimumLength(width) || !isMinimumLength(height)) {
    return {
      kind: "refused",
      reason: `popout ${quoted(name)}'s minimum is not two lengths of 0 to ${String(MAX_MINIMUM_PX)} px`,
    };
  }
  return { kind: "popout", popout: { name, minimumPx: { width, height } } };
}

/** The report's popouts, or why they are refused. */
function parsePopouts(
  value: unknown,
):
  | { readonly kind: "popouts"; readonly popouts: ReadonlyArray<PopoutReport> }
  | { readonly kind: "refused"; readonly reason: string } {
  if (!Array.isArray(value)) {
    return { kind: "refused", reason: "it has no list of popouts" };
  }
  const popouts: ReadonlyArray<unknown> = value;
  // Every popout holds a panel.
  if (popouts.length > MAX_REPORTED_PANELS) {
    return {
      kind: "refused",
      reason: `it lists ${String(popouts.length)} popouts, more than the ${String(MAX_REPORTED_PANELS)} there can be`,
    };
  }
  const read: PopoutReport[] = [];
  const seen = new Set<string>();
  for (const [index, each] of popouts.entries()) {
    const parsed = parsePopout(each, index);
    if (parsed.kind === "refused") {
      return parsed;
    }
    if (seen.has(parsed.popout.name)) {
      return { kind: "refused", reason: `it lists the popout ${parsed.popout.name} twice` };
    }
    seen.add(parsed.popout.name);
    read.push(parsed.popout);
  }
  return { kind: "popouts", popouts: read };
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
  const popouts = parsePopouts(value["popouts"]);
  if (popouts.kind === "refused") {
    return popouts;
  }
  // Main's copy of Lock View (plan W04, Design note 1), which every report carries.
  const locked = value["locked"];
  if (typeof locked !== "boolean") {
    return { kind: "refused", reason: "it has no lock, true or false" };
  }
  return { kind: "report", report: { panels: read, popouts: popouts.popouts, locked } };
}
