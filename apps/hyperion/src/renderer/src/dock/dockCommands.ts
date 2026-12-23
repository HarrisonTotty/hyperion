/**
 * The dock's own commands (plan W07, Design notes 3, 4, 6 and 11): what the renderer itself asks of
 * the dock's layout, beside the commands main's menu sends, all run by `DockController.run`, so that
 * the lock is checked in one place.
 *
 * @remarks
 * A layout command is never bridged: main's menu sends {@link MenuCommand}s alone, which the
 * preload reads from a closed set (`preload/dockApi.ts`), and the keyboard's move and resize are the
 * renderer's.
 */

import type { MenuCommand } from "../../../preload/api";
import type { PanelInstanceId } from "./catalogue";

/**
 * Where a panel moves in a group: Dockview's `Position`, `center` into the group's tab strip
 * (`INTO`), any other side split beside it.
 */
export type MoveSide = "center" | "left" | "right" | "top" | "bottom";

/** Where the keyboard's move puts a panel: a side of a group, or a window of its own (`POP OUT`). */
export type MoveTarget =
  | {
      readonly kind: "group";
      /** The group's ID. */
      readonly group: string;
      readonly side: MoveSide;
    }
  | { readonly kind: "pop-out" };

/** The keyboard's move (Design note 4): `panel` to `target`. */
export interface MovePanelCommand {
  readonly kind: "move-panel";
  readonly panel: PanelInstanceId;
  readonly target: MoveTarget;
}

/** Which way the keyboard's resize moves an edge of a group (Design note 6): the chord's arrow. */
export type ResizeDirection = "left" | "right" | "up" | "down";

/** The keyboard's resize (Design note 6): an edge of the group `group` moved one step `direction`. */
export interface ResizeGroupCommand {
  readonly kind: "resize-group";
  /** The group's ID. */
  readonly group: string;
  readonly direction: ResizeDirection;
}

/** A command of the renderer's own on the dock's layout: the keyboard's move and resize. */
export type LayoutCommand = MovePanelCommand | ResizeGroupCommand;

/** Every command `DockController.run` takes: main's menu's, and the renderer's own. */
export type DockCommand = MenuCommand | LayoutCommand;
