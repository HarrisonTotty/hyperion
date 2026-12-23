/**
 * The preload's dock functions (plan W02, W02.T7.a; Design note 13): one narrow function an
 * operation, each on one fixed channel, which the main process checks (`main/dock/dockIpc.ts`).
 *
 * @remarks
 * The channel names are repeated from `main/dock/dockIpc.ts`'s `DOCK_CHANNELS`, since the preload
 * is bundled apart from the main process; `dockApi.test.ts` holds them equal. A command from main is
 * handed on only where {@link readMenuCommand} reads one of the closed set, so no other message
 * reaches the renderer. The development console gets no dock: its surface has none.
 */

import { isInterfaceScale } from "../main/interfaceScale";
import { isPanelId, parseInstanceId } from "../renderer/src/dock/catalogue";
import { isPresetName } from "../renderer/src/dock/presetNames";
import type {
  DisplayReading,
  DockApi,
  InterfaceScale,
  LayoutAnswer,
  LayoutExport,
  LayoutImport,
  MenuCommand,
  PresetsWrite,
  SavedLayout,
  SavedPreset,
  Surface,
} from "./api";
import type { TearOutAnswer } from "./api";
import type { RestoredBox } from "./api";

/** The dock's channels (`main/dock/dockIpc.ts`'s `DOCK_CHANNELS`). */
export const DOCK_CHANNEL_NAMES = {
  report: "hyperion:dock:report",
  menuCommand: "hyperion:dock:menu-command",
  loadLayout: "hyperion:dock:load-layout",
  saveLayout: "hyperion:dock:save-layout",
  loadPresets: "hyperion:dock:load-presets",
  writePresets: "hyperion:dock:write-presets",
  closePopout: "hyperion:dock:close-popout",
  raisePopout: "hyperion:dock:raise-popout",
  raiseMain: "hyperion:dock:raise-main",
  tearOut: "hyperion:dock:tear-out",
  restoredBox: "hyperion:dock:restored-box",
  interfaceScale: "hyperion:dock:interface-scale",
  displayAt: "hyperion:dock:display-at",
  importLayout: "hyperion:dock:import-layout",
  exportLayout: "hyperion:dock:export-layout",
} as const;

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads a command main sent: one of the closed set, its panel an instance ID (a panel's ID for
 * New `<TITLE>`), `close-popout` with a non-empty name (plan W03), `set-lock` with a boolean (plan
 * W04), `set-interface-scale` at one of the six scales (plan W03), `apply-preset` with a name of
 * the preset rule, `reset-layout` or `restore-previous` (plan W06, Design note 9), or
 * `save-preset`, `delete-preset`, `import-layout` or `export-layout` with no other member (Design
 * notes 10 and 11); `undefined` for anything else.
 */
export function readMenuCommand(value: unknown): MenuCommand | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const kind = value["kind"];
  // View > Lock View (plan W04, Design note 5) sets the lock or clears it.
  if (kind === "set-lock") {
    const locked = value["locked"];
    return typeof locked === "boolean" ? { kind, locked } : undefined;
  }
  // Station Layouts (plan W06, Design note 9): a preset by a name of the rule, Reset and Restore.
  if (kind === "apply-preset") {
    const name = value["name"];
    return typeof name === "string" && isPresetName(name) ? { kind, name } : undefined;
  }
  if (kind === "reset-layout" || kind === "restore-previous") {
    return { kind };
  }
  // Save Layout As… and Delete Layout… open the layout bar, and Import Layout… and Export Layout…
  // main's dialogs (plan W06, Design notes 10 and 11): none carries anything.
  if (
    kind === "save-preset" ||
    kind === "delete-preset" ||
    kind === "import-layout" ||
    kind === "export-layout"
  ) {
    return Object.keys(value).length === 1 ? { kind } : undefined;
  }
  // File > Close Window on a popout (plan W03, Design note 18) names the popout's window.
  if (kind === "close-popout") {
    const name = value["name"];
    return typeof name === "string" && name.length > 0 ? { kind, name } : undefined;
  }
  if (kind === "set-interface-scale") {
    const scale = value["scale"];
    return isInterfaceScale(scale) ? { kind, scale } : undefined;
  }
  const panel = value["panel"];
  if (typeof panel !== "string") {
    return undefined;
  }
  if (kind === "toggle-panel" || kind === "focus-panel") {
    return parseInstanceId(panel) === null ? undefined : { kind, panel };
  }
  if (kind === "new-copy") {
    return isPanelId(panel) ? { kind, panel } : undefined;
  }
  return undefined;
}

/**
 * Reads main's answer to `loadLayout`: a layout main's own parser checked (`parseSavedLayout`), so
 * only its kind is read again here; anything else reads as the default.
 */
export function readLayoutAnswer(value: unknown): LayoutAnswer {
  if (!isRecord(value) || value["kind"] !== "saved" || !isRecord(value["layout"])) {
    return { kind: "default" };
  }
  const layout: unknown = value["layout"];
  // A documented cast at the trust boundary: the main process built this layout with
  // `parseSavedLayout`, which checked every member, and the bridge only cloned it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return { kind: "saved", layout: layout as SavedLayout };
}

/**
 * Reads main's answer to `loadPresets` (plan W06): presets main's own parser checked
 * (`main/dock/presets.ts`), so each is read again only for a name of the rule and a layout that is
 * an object; anything else reads as none.
 */
export function readPresetsAnswer(value: unknown): ReadonlyArray<SavedPreset> {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.flatMap((entry: unknown): ReadonlyArray<SavedPreset> => {
    if (!isRecord(entry) || typeof entry["name"] !== "string" || !isRecord(entry["layout"])) {
      return [];
    }
    if (!isPresetName(entry["name"])) {
      return [];
    }
    // A documented cast at the trust boundary: the main process built each preset with
    // `parsePresets`, which checked every member, and the bridge only cloned it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return [entry as unknown as SavedPreset];
  });
}

/**
 * Reads main's answer to `importLayout` (plan W06, W06.T6): a layout main's own parser checked
 * (`readLayoutFile`), so only its shape is read again here; anything else reads as a refusal.
 */
export function readLayoutImport(value: unknown): LayoutImport {
  if (isRecord(value) && value["kind"] === "canceled") {
    return { kind: "canceled" };
  }
  const fileName =
    isRecord(value) && typeof value["fileName"] === "string" ? value["fileName"] : "";
  if (
    isRecord(value) &&
    value["kind"] === "imported" &&
    isRecord(value["layout"]) &&
    typeof value["leftOut"] === "number" &&
    Number.isInteger(value["leftOut"]) &&
    value["leftOut"] >= 0
  ) {
    const layout: unknown = value["layout"];
    // A documented cast at the trust boundary: the main process built this layout with
    // `parseSavedLayout`, which checked every member, and the bridge only cloned it.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return { kind: "imported", fileName, layout: layout as SavedLayout, leftOut: value["leftOut"] };
  }
  if (isRecord(value) && value["kind"] === "refused" && typeof value["reason"] === "string") {
    return { kind: "refused", fileName, reason: value["reason"] };
  }
  return { kind: "refused", fileName, reason: "was answered out of shape" };
}

/** Reads main's answer to `exportLayout`; anything out of shape reads as a failure. */
export function readLayoutExport(value: unknown): LayoutExport {
  if (isRecord(value) && value["kind"] === "canceled") {
    return { kind: "canceled" };
  }
  if (isRecord(value) && value["kind"] === "exported" && typeof value["fileName"] === "string") {
    return { kind: "exported", fileName: value["fileName"] };
  }
  if (isRecord(value) && value["kind"] === "failed" && typeof value["reason"] === "string") {
    return { kind: "failed", reason: value["reason"] };
  }
  return { kind: "failed", reason: "main's answer is out of shape" };
}

/** Reads main's answer to `writePresets`: written, or failed with its reason; else failed. */
export function readPresetsWrite(value: unknown): PresetsWrite {
  if (isRecord(value) && value["kind"] === "written") {
    return { kind: "written" };
  }
  if (isRecord(value) && value["kind"] === "failed" && typeof value["reason"] === "string") {
    return { kind: "failed", reason: value["reason"] };
  }
  return { kind: "failed", reason: "main's answer is out of shape" };
}

/** A finite number of `value`'s member `key`, or `null`. */
function finiteMember(value: Readonly<Record<string, unknown>>, key: string): number | null {
  const member = value[key];
  return typeof member === "number" && Number.isFinite(member) ? member : null;
}

/**
 * Reads main's answer to `tearOut` (plan W03, Design note 12): `outside` with a box of four finite
 * numbers, its size positive, or else `inside`, where the drop is cancelled and nothing opens.
 */
export function readTearOutAnswer(value: unknown): TearOutAnswer {
  if (!isRecord(value) || value["kind"] !== "outside" || !isRecord(value["box"])) {
    return { kind: "inside" };
  }
  const box = value["box"];
  const left = finiteMember(box, "left");
  const top = finiteMember(box, "top");
  const width = finiteMember(box, "width");
  const height = finiteMember(box, "height");
  if (left === null || top === null || width === null || height === null) {
    return { kind: "inside" };
  }
  return width > 0 && height > 0
    ? { kind: "outside", box: { left, top, width, height } }
    : { kind: "inside" };
}

/**
 * Reads main's answer to `restoredBox` (plan W03, Design note 13): `connected` with a box of four
 * finite numbers, its size positive, or else `gone`, where the panel stays in the main window.
 */
export function readRestoredBox(value: unknown): RestoredBox {
  if (!isRecord(value) || value["kind"] !== "connected" || !isRecord(value["box"])) {
    return { kind: "gone" };
  }
  const box = value["box"];
  const left = finiteMember(box, "left");
  const top = finiteMember(box, "top");
  const width = finiteMember(box, "width");
  const height = finiteMember(box, "height");
  return left !== null &&
    top !== null &&
    width !== null &&
    height !== null &&
    width > 0 &&
    height > 0
    ? { kind: "connected", box: { left, top, width, height } }
    : { kind: "gone" };
}

/**
 * Reads main's answer to `displayAt` (plan W05, Design note 6): a string label, a rate that is a
 * positive finite number or `null`, and a positive finite scale; else `null`.
 */
export function readDisplayReading(value: unknown): DisplayReading | null {
  if (!isRecord(value) || typeof value["label"] !== "string") {
    return null;
  }
  const refreshHz = value["refreshHz"];
  const scaleFactor = value["scaleFactor"];
  const rateRead =
    refreshHz === null ||
    (typeof refreshHz === "number" && Number.isFinite(refreshHz) && refreshHz > 0);
  if (
    !rateRead ||
    typeof scaleFactor !== "number" ||
    !Number.isFinite(scaleFactor) ||
    scaleFactor <= 0
  ) {
    return null;
  }
  return { label: value["label"], refreshHz, scaleFactor };
}

/** Reads main's answer to `interfaceScale`: one of the six, else 100%. */
export function readInterfaceScale(value: unknown): InterfaceScale {
  return isInterfaceScale(value) ? value : 1;
}

/** A listener on one of `ipcRenderer`'s channels. */
type ChannelListener = (event: unknown, message: unknown) => void;

/** What the functions need of the preload's world: `ipcRenderer`'s `invoke`, `on` and its undoing. */
export interface DockApiDeps {
  readonly invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  readonly on: (channel: string, listener: ChannelListener) => void;
  readonly removeListener: (channel: string, listener: ChannelListener) => void;
}

/** The dock functions over `deps`. */
export function dockApi(deps: DockApiDeps): DockApi {
  return {
    reportDock: async (report) => {
      await deps.invoke(DOCK_CHANNEL_NAMES.report, report);
    },
    onMenuCommand: (listener) => {
      const handler: ChannelListener = (_event, message) => {
        const command = readMenuCommand(message);
        if (command !== undefined) {
          listener(command);
        }
      };
      deps.on(DOCK_CHANNEL_NAMES.menuCommand, handler);
      return () => {
        deps.removeListener(DOCK_CHANNEL_NAMES.menuCommand, handler);
      };
    },
    loadLayout: async () => readLayoutAnswer(await deps.invoke(DOCK_CHANNEL_NAMES.loadLayout)),
    saveLayout: async (layout) => {
      await deps.invoke(DOCK_CHANNEL_NAMES.saveLayout, layout);
    },
    loadPresets: async () => readPresetsAnswer(await deps.invoke(DOCK_CHANNEL_NAMES.loadPresets)),
    writePresets: async (presets) =>
      readPresetsWrite(await deps.invoke(DOCK_CHANNEL_NAMES.writePresets, presets)),
    importLayout: async () => readLayoutImport(await deps.invoke(DOCK_CHANNEL_NAMES.importLayout)),
    exportLayout: async (layout) =>
      readLayoutExport(await deps.invoke(DOCK_CHANNEL_NAMES.exportLayout, layout)),
    closePopout: async (name) => {
      await deps.invoke(DOCK_CHANNEL_NAMES.closePopout, name);
    },
    raisePopout: async (name) => {
      await deps.invoke(DOCK_CHANNEL_NAMES.raisePopout, name);
    },
    raiseMainWindow: async () => {
      await deps.invoke(DOCK_CHANNEL_NAMES.raiseMain);
    },
    tearOut: async (request) =>
      readTearOutAnswer(await deps.invoke(DOCK_CHANNEL_NAMES.tearOut, request)),
    restoredBox: async (box) =>
      readRestoredBox(await deps.invoke(DOCK_CHANNEL_NAMES.restoredBox, box)),
    interfaceScale: async () =>
      readInterfaceScale(await deps.invoke(DOCK_CHANNEL_NAMES.interfaceScale)),
    displayAt: async (box) =>
      readDisplayReading(await deps.invoke(DOCK_CHANNEL_NAMES.displayAt, box)),
  };
}

/** `HyperionApi`'s `dock` member: the dock functions on the main surface, none on the console's. */
export function dockMember(surface: Surface, deps: DockApiDeps): { readonly dock?: DockApi } {
  return surface === "main" ? { dock: dockApi(deps) } : {};
}
