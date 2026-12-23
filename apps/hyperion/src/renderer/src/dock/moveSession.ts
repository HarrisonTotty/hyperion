/**
 * The keyboard's move under way (plan W07, W07.T5.b; Design notes 2, 3 and 12): one at a time
 * across the dock's windows, started by Ctrl+M or a tab's `MOVE`, stepped by the arrows, Enter and
 * Escape, and spoken at each step and at its outcome.
 *
 * @remarks
 * T5.a's model ({@link moveOffer}, {@link stepMove}, {@link moveWords}) is pure: the session holds
 * the move and acts on what the model gives. A structural change the move didn't make ends it, so
 * the offer read as it starts holds while it runs.
 */

import type { DockviewApi } from "dockview-react";

import { type DockAnnouncer, VIEW_LOCKED_REFUSAL_SPOKEN } from "./announcer";
import { instanceId, type PanelInstanceId, parseInstanceId } from "./catalogue";
import type { MovePanelCommand } from "./dockCommands";
import type { DockController } from "./dockController";
import { contentHolds, focusedGroupIn } from "./groupFocus";
import {
  joinMoveWords,
  type MoveKey,
  moveOffer,
  type MoveState,
  type MoveStrips,
  moveWords,
  SIDE_SENTENCE_WORDS,
  startMove,
  stepMove,
} from "./keyboardMove";
import { isMoveChord, movePress } from "./layoutKeys";
import type { HostValue } from "./panelHost";
import type { ViewLock } from "./viewLock";

/** What a move acts through: the dock as it stands. */
export interface MoveDeps {
  readonly api: DockviewApi;
  /** Runs the move's command and answers once it has, the lock checked there too (plan W04). */
  readonly controller: Pick<DockController, "movePanel">;
  /** The dock's strips, which say what group is full (W07.T2.b). */
  readonly strips: MoveStrips;
  /** Lock View, under which no move starts, and which ends a move under way (Design note 11). */
  readonly lock: Pick<ViewLock, "get" | "watch">;
  /** Speaks each step and outcome in the window that has the focus (W07.T1). */
  readonly announcer: Pick<DockAnnouncer, "announce">;
  /** The platform the client runs on, `window.hyperion.platform`, for the keys `MOVE` shows. */
  readonly platform: string;
}

/**
 * A dock's move as its tabs' menus offer it (W07.T4's `tabMenuItems`): its start, why it can't
 * start, and its keys.
 */
export interface OfferedMove {
  /** Starts the move of `panel`, as {@link MoveSession.start} does. */
  readonly start: (panel: PanelInstanceId) => void;
  /**
   * Why `MOVE` is held back for `panel` (the val-stack-3 ruling 6): `NOT AVAILABLE: no group to
   * take LIST TEST` where no group takes it, as Ctrl+M's refusal says, or `null` where it can start.
   */
  readonly heldBack: (panel: PanelInstanceId) => string | null;
  /** The platform the client runs on, for `MOVE`'s keys (`MoveKeys`). */
  readonly platform: string;
}

/**
 * The moves offered, by their dock's id, each while its session is attached there: a tab's menu
 * is made from the tab's dock and panel alone (`DockTab`), and Dockview gives each panel's tab an
 * API of its own on the one dock, which shares the dock's `id` alone.
 */
const OFFERED = new Map<string, OfferedMove>();

/** The move a tab's menu offers in the dock of `api`, or none while no move is attached to it. */
export function offeredMove(api: Pick<DockviewApi, "id">): OfferedMove | null {
  return OFFERED.get(api.id) ?? null;
}

/** Why no move of the panel `title` starts: no group takes it, anywhere. */
function notAvailable(title: string): string {
  return `NOT AVAILABLE: no group to take ${title}`;
}

/** A move's hearing of one dock document's key presses, as a layout keys' chord. */
export interface MoveHearing {
  /** Whether the move takes `event`, which then goes no further. */
  readonly pressed: (event: KeyboardEvent) => boolean;
  /** Lets go of the document. */
  readonly stop: () => void;
}

/** The dock's keyboard move: the one under way, and its starts and keys. */
export interface MoveSession {
  /** The move under way, or none: for the preview and the moving tab's mark (Design note 5). */
  readonly state: HostValue<MoveState | null>;
  /**
   * Starts a move of `panel`, as Ctrl+M or its tab's `MOVE` does, at its first target, and says
   * so; under the lock it starts none and says why, and with no target, only says so.
   */
  readonly start: (panel: PanelInstanceId) => void;
  /**
   * Gives the session the dock as it stands, and offers it in the dock's tabs' menus
   * ({@link offeredMove}), until the returned function is called, which ends a move under way,
   * unsaid.
   */
  readonly attach: (deps: MoveDeps) => () => void;
  /**
   * The move's chord in `document` (Design note 2): Ctrl+M on a focused tab, or in a group's
   * content for its shown panel, starts a move; while one runs, it takes the arrows, Enter and
   * Escape, Ctrl+M cancels it, and any other key cancels it and goes on to its own handler. A
   * pointer down or the window's blur there ends it too.
   */
  readonly hear: (document: Document) => MoveHearing;
}

/** Keys that change no key's meaning alone, so that pressing one ends no move. */
const MODIFIERS: ReadonlySet<string> = new Set([
  "Shift",
  "Control",
  "Alt",
  "AltGraph",
  "Meta",
  "CapsLock",
  "NumLock",
]);

/** The keys the move takes, unmodified. */
const MOVE_KEYS: ReadonlySet<string> = new Set<MoveKey>([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Enter",
  "Escape",
]);

/** Whether `key` is one the move takes. */
function isMoveKey(key: string): key is MoveKey {
  return MOVE_KEYS.has(key);
}

/** The move's key a press is, or `null`: an arrow, Enter or Escape with no modifier. */
function moveKeyOf(event: KeyboardEvent): MoveKey | null {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) {
    return null;
  }
  return isMoveKey(event.key) ? event.key : null;
}

/** A Dockview panel's ID as the instance it is, or `null` for one the catalogue doesn't know. */
export function instanceOf(id: string): PanelInstanceId | null {
  const parsed = parseInstanceId(id);
  return parsed === null ? null : instanceId(parsed.panel, parsed.copy);
}

/**
 * The panel a Ctrl+M in `document` moves (Design note 3): the one whose tab has the focus, or the
 * shown panel of the group whose content has it, a GPU panel's beside the grid among them
 * (`groupFocus.ts`); none for any other focus, a header's action's among them.
 */
function panelFocusedIn(api: DockviewApi, document: Document): PanelInstanceId | null {
  const focused = document.activeElement;
  const group = focusedGroupIn(api, document);
  if (focused === null || group === undefined) {
    return null;
  }
  const tab = focused.closest(".dv-tab");
  if (tab !== null && group.model.tabsListElement.contains(tab)) {
    const panel = group.model.getPanelForTab(tab);
    return panel === undefined ? null : instanceOf(panel.id);
  }
  const inContent =
    group.element.querySelector(".dv-content-container")?.contains(focused) === true ||
    group.panels.some((panel) => contentHolds(panel, focused));
  return inContent && group.activePanel !== undefined ? instanceOf(group.activePanel.id) : null;
}

/** What a move ends with, as it is said (Design note 12). */
export const MOVE_CANCELLED = "MOVE CANCELLED";

/** The dock's events that change its structure, any of which a move didn't make ends it. */
const STRUCTURAL = [
  "onDidAddPanel",
  "onDidRemovePanel",
  "onDidMovePanel",
  "onDidAddGroup",
  "onDidRemoveGroup",
  "onDidLayoutFromJSON",
  "onDidAddPopoutGroup",
  "onDidRemovePopoutGroup",
] as const;

/**
 * The dock's keyboard move (plan W07, W07.T5.b): made once for the dock's life, given the dock by
 * {@link MoveSession.attach}, and heard in each dock document through the layout keys.
 *
 * @remarks
 * The words are a draft for the UX review (Design note 12; the ruling of 2026-12-11,
 * val-w07-t5a): `MOVING TEST PATTERN: arrows choose the group, ENTER its side, ESCAPE cancels`
 * with the first step's words after a middle dot; each step's {@link joinMoveWords}; the outcome,
 * `TEST PATTERN MOVED: right of LIST TEST`, or `TEST PATTERN POPPED OUT` once its window has
 * opened, the layout bar stating `TEST PATTERN NOT POPPED OUT: its window did not open` where it
 * failed (`watchPopoutFailures`), which the move doesn't say again; `MOVE CANCELLED`,
 * with `: the layout changed` or `: the view is locked` where that ended it; and
 * `MOVE NOT AVAILABLE: no group to take TEST PATTERN`.
 */
export function createMoveSession(): MoveSession {
  let deps: MoveDeps | null = null;
  let current: MoveState | null = null;
  const watchers = new Set<() => void>();

  const set = (next: MoveState | null): void => {
    current = next;
    for (const watcher of watchers) {
      watcher();
    }
  };
  const say = (text: string): void => {
    deps?.announcer.announce(text);
  };
  const titleOf = (panel: PanelInstanceId): string => deps?.api.getPanel(panel)?.title ?? panel;
  const end = (words: string | null): void => {
    if (current === null) {
      return;
    }
    set(null);
    if (words !== null) {
      say(words);
    }
  };

  const start = (panel: PanelInstanceId): void => {
    if (deps === null) {
      return;
    }
    end(null);
    const title = titleOf(panel);
    if (deps.lock.get()) {
      say(VIEW_LOCKED_REFUSAL_SPOKEN);
      return;
    }
    const state = startMove(panel, moveOffer(deps.api, panel, deps.strips));
    if (state === null) {
      say(`MOVE ${notAvailable(title)}`);
      return;
    }
    set(state);
    say(
      `MOVING ${title}: arrows choose the group, ENTER its side, ESCAPE cancels · ` +
        joinMoveWords(moveWords(state, title)),
    );
  };

  // The move ends before its command runs, so that the change the command makes ends nothing.
  const commit = (command: MovePanelCommand): void => {
    const running = deps;
    const state = current;
    if (running === null || state === null) {
      return;
    }
    const title = titleOf(command.panel);
    const { target } = command;
    set(null);
    let words: (moved: boolean) => string | null;
    if (target.kind === "pop-out") {
      // A window that did not open is the layout bar's to state, and so to speak, once
      // (`watchPopoutFailures`, val-stack-3).
      words = (moved) => (moved ? `${title} POPPED OUT` : null);
    } else {
      // The target's title as the offer read it when the move started, which its steps named.
      const group =
        state.offer.groups.find((each) => each.id === target.group)?.title ?? target.group;
      words = (moved) =>
        moved
          ? `${title} MOVED: ${SIDE_SENTENCE_WORDS[target.side]} ${group}`
          : `${title} NOT MOVED: its target is gone`;
    }
    // Said once the command has run: a pop out once its window has opened or failed to.
    const answer = async (): Promise<void> => {
      let moved = false;
      try {
        moved = await running.controller.movePanel(command);
      } catch (error: unknown) {
        console.warn(`dock: ${command.panel} could not be moved`, error);
      }
      const said = words(moved);
      if (said !== null) {
        running.announcer.announce(said);
      }
    };
    void answer().catch((error: unknown) => {
      console.warn(`dock: the outcome of ${command.panel}'s move could not be said`, error);
    });
  };

  // What a key does to the move under way: whether the move took it.
  const press = (event: KeyboardEvent): boolean => {
    const state = current;
    if (state === null || deps === null || MODIFIERS.has(event.key)) {
      return false;
    }
    if (movePress(event)) {
      // Ctrl+M again cancels; its repeat, as the keys are held, does nothing.
      if (!event.repeat) {
        end(MOVE_CANCELLED);
      }
      return true;
    }
    const key = moveKeyOf(event);
    if (key === null) {
      end(MOVE_CANCELLED);
      return false;
    }
    // A held Enter or Escape chooses, goes back or ends once: its repeats would open the sides and
    // commit a move nobody saw previewed, as would those of the menu's Enter that chose MOVE. A held
    // arrow steps on.
    if (event.repeat && (key === "Enter" || key === "Escape")) {
      return true;
    }
    const step = stepMove(state, key);
    switch (step.kind) {
      case "moving":
        set(step.state);
        say(joinMoveWords(moveWords(step.state, titleOf(step.state.panel))));
        break;
      case "commit":
        commit(step.command);
        break;
      case "cancel":
        end(MOVE_CANCELLED);
        break;
    }
    return true;
  };

  return {
    state: {
      get: () => current,
      watch: (onChange) => {
        watchers.add(onChange);
        return () => {
          watchers.delete(onChange);
        };
      },
    },
    start,
    attach: (given) => {
      deps = given;
      const { api, lock } = given;
      const offer: OfferedMove = {
        start,
        heldBack: (panel) =>
          startMove(panel, moveOffer(api, panel, given.strips)) === null
            ? notAvailable(titleOf(panel))
            : null,
        platform: given.platform,
      };
      const dock = api.id;
      OFFERED.set(dock, offer);
      const changed = STRUCTURAL.map((name) =>
        api[name](() => {
          end(`${MOVE_CANCELLED}: the layout changed`);
        }),
      );
      const stopLock = lock.watch(() => {
        if (lock.get()) {
          end(`${MOVE_CANCELLED}: the view is locked`);
        }
      });
      return () => {
        for (const disposable of changed) {
          disposable.dispose();
        }
        stopLock();
        end(null);
        if (OFFERED.get(dock) === offer) {
          OFFERED.delete(dock);
        }
        if (deps === given) {
          deps = null;
        }
      };
    },
    hear: (document) => {
      const view = document.defaultView;
      const ended = (): void => {
        end(MOVE_CANCELLED);
      };
      document.addEventListener("pointerdown", ended, { capture: true });
      view?.addEventListener("blur", ended);
      return {
        pressed: (event) => {
          if (current !== null) {
            return press(event);
          }
          if (deps === null || !isMoveChord(event)) {
            return false;
          }
          const panel = panelFocusedIn(deps.api, document);
          if (panel === null) {
            return false;
          }
          start(panel);
          return true;
        },
        stop: () => {
          document.removeEventListener("pointerdown", ended, { capture: true });
          view?.removeEventListener("blur", ended);
        },
      };
    },
  };
}
