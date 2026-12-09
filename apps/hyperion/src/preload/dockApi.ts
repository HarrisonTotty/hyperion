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

import { isPanelId, parseInstanceId } from "../renderer/src/dock/catalogue";
import type { DockApi, LayoutAnswer, MenuCommand, SavedLayout, Surface } from "./api";

/** The dock's channels (`main/dock/dockIpc.ts`'s `DOCK_CHANNELS`). */
export const DOCK_CHANNEL_NAMES = {
  report: "hyperion:dock:report",
  menuCommand: "hyperion:dock:menu-command",
  loadLayout: "hyperion:dock:load-layout",
  saveLayout: "hyperion:dock:save-layout",
} as const;

/** Whether `value` is an object whose members can be read by name. */
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Reads a command main sent: one of the closed set, its panel an instance ID (a panel's ID for
 * New `<TITLE>`), or `undefined` for anything else.
 */
export function readMenuCommand(value: unknown): MenuCommand | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const kind = value["kind"];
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
  };
}

/** `HyperionApi`'s `dock` member: the dock functions on the main surface, none on the console's. */
export function dockMember(surface: Surface, deps: DockApiDeps): { readonly dock?: DockApi } {
  return surface === "main" ? { dock: dockApi(deps) } : {};
}
