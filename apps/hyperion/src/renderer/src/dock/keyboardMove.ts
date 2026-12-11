/**
 * The keyboard's move of a panel (plan W07, Design note 3; ruled 2026-12-10: the groups in grid
 * order): the targets it steps through, the sides of the group it chooses, and the words of each
 * step.
 *
 * @remarks
 * {@link groupOrder} and {@link moveOffer} read the live dock. {@link startMove}, {@link stepMove}
 * and {@link moveWords} are pure, over the offer read as the move starts: a structural change the
 * move didn't make ends it (W07.T5.b), so the offer holds for as long as the move does.
 */

import type { DockviewApi, DockviewGroupPanel, IDockviewPanel } from "dockview-react";

import type { PanelInstanceId } from "./catalogue";
import type { LayoutCommand, MoveSide } from "./dockCommands";
import { dockShapeOf } from "./placement";
import { canPopOut } from "./popouts";
import { keptLayout } from "./savedDockview";

/** What the move reads of the tab strips: W07.T2's `TabStrips.full`, which a `TabStrips` gives. */
export interface MoveStrips {
  /** Whether `group`'s strip can't take a tab for each of the titles `adding`, at its width. */
  full(group: DockviewGroupPanel, adding: ReadonlyArray<string>): boolean;
}

/** A group the move can put the panel into or beside. */
export interface MoveGroup {
  readonly id: string;
  /** Its shown tab's title, or, where the moving panel is that tab, its next tab's. */
  readonly title: string;
  /** Whether it is the panel's own group, which takes no `INTO`. */
  readonly own: boolean;
  /**
   * Whether its tab strip can't take the panel's tab (Design note 8), so that it takes no `INTO`;
   * never for the panel's own group, which holds the tab already.
   */
  readonly full: boolean;
}

/** What the move offers a panel, read from the dock as the move starts. */
export interface MoveOffer {
  /** Its target groups, in {@link groupOrder}: its own among them only while it holds another tab. */
  readonly groups: ReadonlyArray<MoveGroup>;
  /** Whether `POP OUT`, the last target, is offered: where W03 offers it for the tab. */
  readonly popOut: boolean;
  /**
   * The target the move starts at, an index into `groups`, `groups.length` standing for
   * `POP OUT`: the panel's own group while it holds another tab, else the next target after it.
   */
  readonly start: number;
}

/**
 * A move under way: among the targets, at the `at`th, or among the sides of the group chosen
 * there.
 */
export type MoveState =
  | {
      readonly kind: "targets";
      readonly panel: PanelInstanceId;
      readonly offer: MoveOffer;
      /** An index into the offer's groups, their length standing for `POP OUT`. */
      readonly at: number;
    }
  | {
      readonly kind: "sides";
      readonly panel: PanelInstanceId;
      readonly offer: MoveOffer;
      /** The target the group was chosen at, which Escape goes back to. */
      readonly at: number;
      readonly group: MoveGroup;
      readonly side: MoveSide;
    };

/** A key the move takes; every other key ends it and goes on to its own handler (W07.T5.b). */
export type MoveKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown" | "Enter" | "Escape";

/** What a key does to a move: steps it on, commits it as a command for `run`, or cancels it. */
export type MoveStep =
  | { readonly kind: "moving"; readonly state: MoveState }
  | { readonly kind: "commit"; readonly command: LayoutCommand }
  | { readonly kind: "cancel" };

/** The four arrows. */
type MoveArrow = Exclude<MoveKey, "Enter" | "Escape">;

/** The side each arrow chooses among the sides. */
const ARROW_SIDE: Readonly<Record<MoveArrow, Exclude<MoveSide, "center">>> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "top",
  ArrowDown: "bottom",
};

/** The side across the group from each side. */
const OPPOSITE: Readonly<Record<Exclude<MoveSide, "center">, Exclude<MoveSide, "center">>> = {
  left: "right",
  right: "left",
  top: "bottom",
  bottom: "top",
};

/** Each side's words, as a step names it (Design note 12). */
const SIDE_WORDS: Readonly<Record<MoveSide, string>> = {
  center: "INTO",
  left: "LEFT OF",
  right: "RIGHT OF",
  top: "ABOVE",
  bottom: "BELOW",
};

/**
 * The dock's groups in the move's order (Design note 3): the main grid's, then each popout's in
 * `getPopouts()`'s order, each grid walked depth first in W02's kept form, as F6 steps within one
 * document; never a hidden group, such as the empty one a group popped out whole leaves in the main
 * grid for Dock Back (plan W03, Design note 11).
 *
 * @remarks
 * Through W02's `dockShapeOf`, which lists them so: Dockview saves its popouts in the order
 * `getPopouts()` gives them (`PopoutWindowService.serialize`, `entries`).
 */
export function groupOrder(api: DockviewApi): ReadonlyArray<string> {
  return [...dockShapeOf(keptLayout(api.toJSON())).groups.keys()];
}

/** A panel's title, or its ID where it has none. */
function titleOf(panel: IDockviewPanel): string {
  return panel.title ?? panel.id;
}

/**
 * The title a target group is named by: its shown tab's, or, where the moving panel is that tab,
 * the next tab's, else the one before it; `null` for a group with no tab.
 */
function groupTitle(group: DockviewGroupPanel, moving: IDockviewPanel): string | null {
  const shown = group.activePanel ?? group.panels[0];
  if (shown === undefined) {
    return null;
  }
  if (shown !== moving) {
    return titleOf(shown);
  }
  const at = group.panels.indexOf(moving);
  const next = group.panels[at + 1] ?? group.panels[at - 1];
  return next === undefined ? null : titleOf(next);
}

/** How many targets an offer holds: its groups, and `POP OUT` where it is offered. */
function targetCount(offer: MoveOffer): number {
  return offer.groups.length + (offer.popOut ? 1 : 0);
}

/**
 * What the move offers `panel` in the dock as it stands (Design note 3): every group of every
 * window in {@link groupOrder}, its own only while it holds another tab, each named and read for a
 * full strip, then `POP OUT` where W03's `canPopOut` offers it.
 *
 * @remarks
 * A group with no tab is no target, having nothing to be named by. A panel the dock doesn't hold is
 * offered nothing.
 */
export function moveOffer(api: DockviewApi, panel: PanelInstanceId, strips: MoveStrips): MoveOffer {
  const moving = api.getPanel(panel);
  if (moving === undefined) {
    return { groups: [], popOut: false, start: 0 };
  }
  const groups: MoveGroup[] = [];
  // Where the panel's own group stands among the targets, or would: the next one where it is none.
  let start = 0;
  // The groups as Dockview's panels, which `getGroup`'s interface is not.
  const byId = new Map(api.groups.map((group) => [group.id, group]));
  for (const id of groupOrder(api)) {
    const group = byId.get(id);
    const own = group === moving.group;
    if (own) {
      start = groups.length;
    }
    const title = group === undefined ? null : groupTitle(group, moving);
    if (group !== undefined && title !== null && (!own || group.panels.length > 1)) {
      groups.push({ id, title, own, full: !own && strips.full(group, [titleOf(moving)]) });
    }
  }
  const popOut = canPopOut(api, moving);
  const count = groups.length + (popOut ? 1 : 0);
  // Past the last group with no POP OUT, the next target wraps to the first.
  return { groups, popOut, start: count === 0 ? 0 : start % count };
}

/**
 * Starts the move of `panel` on `offer`, at its start (Design note 3).
 *
 * @returns The move among the targets, or `null` where there is no target at all, so that Ctrl+M
 *   only announces (W07.T5.b).
 */
export function startMove(panel: PanelInstanceId, offer: MoveOffer): MoveState | null {
  return targetCount(offer) === 0 ? null : { kind: "targets", panel, offer, at: offer.start };
}

/** Whether `group` takes the panel `INTO` its strip: another group, and not a full one. */
function intoOffered(group: MoveGroup): boolean {
  return !group.own && !group.full;
}

/** A move stepped on to `state`. */
function steppedTo(state: MoveState): MoveStep {
  return { kind: "moving", state };
}

/** What `key` does among the targets. */
function stepTargets(state: Extract<MoveState, { kind: "targets" }>, key: MoveKey): MoveStep {
  const count = targetCount(state.offer);
  let step: MoveStep;
  switch (key) {
    case "ArrowRight":
    case "ArrowDown":
      step = steppedTo({ ...state, at: (state.at + 1) % count });
      break;
    case "ArrowLeft":
    case "ArrowUp":
      step = steppedTo({ ...state, at: (state.at - 1 + count) % count });
      break;
    case "Enter": {
      const group = state.offer.groups[state.at];
      step =
        group === undefined
          ? {
              kind: "commit",
              command: { kind: "move-panel", panel: state.panel, target: { kind: "pop-out" } },
            }
          : steppedTo({
              kind: "sides",
              panel: state.panel,
              offer: state.offer,
              at: state.at,
              group,
              side: intoOffered(group) ? "center" : "bottom",
            });
      break;
    }
    case "Escape":
      step = { kind: "cancel" };
      break;
  }
  return step;
}

/**
 * The side `arrow` chooses from `state`'s: its own, or `INTO` where the arrow is the opposite of the
 * side chosen and the group takes it.
 */
function sideOf(state: Extract<MoveState, { kind: "sides" }>, arrow: MoveArrow): MoveSide {
  const side = ARROW_SIDE[arrow];
  return OPPOSITE[side] === state.side && intoOffered(state.group) ? "center" : side;
}

/** What `key` does among the sides. */
function stepSides(state: Extract<MoveState, { kind: "sides" }>, key: MoveKey): MoveStep {
  let step: MoveStep;
  switch (key) {
    case "ArrowLeft":
    case "ArrowRight":
    case "ArrowUp":
    case "ArrowDown":
      step = steppedTo({ ...state, side: sideOf(state, key) });
      break;
    case "Enter":
      step = {
        kind: "commit",
        command: {
          kind: "move-panel",
          panel: state.panel,
          target: { kind: "group", group: state.group.id, side: state.side },
        },
      };
      break;
    case "Escape":
      step = steppedTo({ kind: "targets", panel: state.panel, offer: state.offer, at: state.at });
      break;
  }
  return step;
}

/**
 * What `key` does to the move (Design note 3).
 *
 * @remarks
 * Among the targets, → and ↓ step on and ← and ↑ back, wrapping, `POP OUT` last; Enter opens a
 * group's sides, or commits the pop out; Escape cancels. Among the sides, which start at `INTO`
 * where the group takes it, else at `BELOW`, which keeps the group's width, ←, →, ↑ and ↓ choose
 * `LEFT OF`, `RIGHT OF`, `ABOVE` and `BELOW`, and the opposite arrow goes back to `INTO` where it is
 * offered; Enter commits the move; Escape goes back to the targets, at the group.
 */
export function stepMove(state: MoveState, key: MoveKey): MoveStep {
  let step: MoveStep;
  switch (state.kind) {
    case "targets":
      step = stepTargets(state, key);
      break;
    case "sides":
      step = stepSides(state, key);
      break;
  }
  return step;
}

/**
 * The words naming the move's step (Design note 12), a draft for the UX ruling.
 *
 * @remarks
 * Among the targets, `GROUP LIST TEST: 2 OF 4` or `POP OUT: 4 OF 4`, the count upper case as one
 * annunciation with its head, as the guide's `TRACKS PENDING 12 OF 261` is. Among the sides,
 * `INTO LIST TEST`, `LEFT OF LIST TEST`, `RIGHT OF`, `ABOVE` or `BELOW`, with
 * `: its tab strip is full` after `BELOW` of a full group, where its sides start.
 */
export function moveWords(state: MoveState): string {
  let words: string;
  switch (state.kind) {
    case "targets": {
      const place = `${String(state.at + 1)} OF ${String(targetCount(state.offer))}`;
      const group = state.offer.groups[state.at];
      words = group === undefined ? `POP OUT: ${place}` : `GROUP ${group.title}: ${place}`;
      break;
    }
    case "sides": {
      const side = `${SIDE_WORDS[state.side]} ${state.group.title}`;
      words = state.side === "bottom" && state.group.full ? `${side}: its tab strip is full` : side;
      break;
    }
  }
  return words;
}
