import { type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";

import type { PresetsWrite, SavedPreset } from "../../../preload/api";
import { StatusLine } from "../components/StatusLine";
import { StatusText } from "../components/StatusText";
import type { DockController, DockOutcome, PresetsChange } from "../dock/dockController";
import { BUILT_IN_PRESETS, presetNameEntry } from "../dock/presets";
import { isEmptyEntry, showSelected } from "../lib/textEntry";

/**
 * What the layout bar holds (plan W06, Design note 10): Save Layout As…'s name, Delete Layout…'s
 * list, or an outcome's words with its standing (the dock's `DockOutcome`): plain, as a failed
 * apply's `LAYOUT NOT APPLIED: <why>` and an import's or an export's, or a fault, a failed write's
 * and a failed pop out's, `LIST TEST NOT POPPED OUT: its window did not open` (W07.T5.b).
 */
export type LayoutBarContent =
  { readonly kind: "save" | "delete" } | ({ readonly kind: "result" } & DockOutcome);

/** What the bar reads of the dock and asks of it: the presets, the base preset and the layout. */
export type LayoutBarDock = Pick<
  DockController,
  "presets" | "basePreset" | "savedOnceOpen" | "savedAs" | "writePresets"
>;

/** Where the bar's writes go: the preload's `writePresets` (plan W06, W06.T2). */
type WritePresets = (presets: ReadonlyArray<SavedPreset>) => Promise<PresetsWrite>;

interface LayoutBarProps {
  /** What the bar holds, or `null` while it is closed. */
  readonly content: LayoutBarContent | null;
  /** The dock's controller, which writes the presets one change at a time. */
  readonly dock: LayoutBarDock;
  readonly writePresets: WritePresets;
  /** Closes the bar; the focus goes back where it was as the bar opened. */
  readonly onClose: () => void;
  /**
   * Opens the bar on an outcome: a write answered after a later command replaced the bar that
   * asked for it states its outcome there.
   */
  readonly onOutcome: (content: LayoutBarContent) => void;
}

/** The name field's format, as the guide's data-entry rule has a field show it. */
const NAME_FORMAT = "A–Z 0–9 SPACE -, 1 to 24 CHARACTERS";

/** `text` with a–z upper-cased and nothing else changed, so that `ß` stays `ß` and is refused. */
function upperCased(text: string): string {
  return text.replaceAll(/[a-z]/gu, (letter) => letter.toUpperCase());
}

/** Whether `name` is a built-in preset's, which Save Layout As… never offers (Design note 8). */
function isBuiltIn(name: string): boolean {
  return BUILT_IN_PRESETS.some((preset) => preset.name === name);
}

/**
 * Whether the bar part still stands: a write's answer lands after it may have been replaced by a
 * later command, and then its outcome goes to the bar that replaced it.
 */
function useStanding(): { readonly current: boolean } {
  const standing = useRef(true);
  useEffect(() => {
    standing.current = true;
    return () => {
      standing.current = false;
    };
  }, []);
  return standing;
}

/**
 * The focus as the bar opens, given back as it closes (Design note 10: the focus isn't trapped,
 * and closing returns it).
 *
 * @remarks
 * Read in a layout effect, which runs before any of the bar's own effects, one of which moves the
 * focus into the bar.
 */
function useFocusReturn(): void {
  useLayoutEffect(() => {
    const back = document.activeElement;
    return () => {
      if (back instanceof HTMLElement && back.isConnected) {
        back.focus();
      }
    };
  }, []);
}

/** `Escape` from whichever of the part's controls has the focus calls `onEscape`. */
function useEscape(part: RefObject<HTMLElement | null>, onEscape: () => void): void {
  useEffect(() => {
    const element = part.current;
    if (element === null) {
      return undefined;
    }
    const listener = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onEscape();
      }
    };
    element.addEventListener("keydown", listener);
    return () => {
      element.removeEventListener("keydown", listener);
    };
  }, [part, onEscape]);
}

/** What each of the bar's parts takes. */
interface LayoutBarPartProps {
  readonly dock: LayoutBarDock;
  readonly writePresets: WritePresets;
  readonly onClose: () => void;
  readonly onOutcome: (content: LayoutBarContent) => void;
}

/** How a save stands: a name being typed, refused, being written, or the write failed. */
type SaveState =
  | { readonly kind: "typing" }
  | { readonly kind: "rejected"; readonly reason: string }
  | { readonly kind: "pending" }
  | { readonly kind: "failed"; readonly reason: string };

/**
 * The presets change Save Layout As… writes for `preset` (plan W06, W06.T5), built from the presets
 * standing at the write's turn, which an earlier write may have changed: one more, the one of its
 * name replaced, or refused, at the cap.
 */
function changeTo(preset: SavedPreset): PresetsChange {
  return (presets) => {
    const atTurn = presetNameEntry(preset.name, presets);
    // Assigned in each case, so that a new kind of entry fails to compile here.
    let made: ReturnType<PresetsChange>;
    switch (atTurn.kind) {
      case "new":
        made = { kind: "write", presets: [...presets, preset] };
        break;
      case "replaces":
        made = {
          kind: "write",
          presets: presets.map((each) => (each.name === preset.name ? preset : each)),
        };
        break;
      case "rejected":
        made = { kind: "refused", reason: atTurn.reason };
        break;
      case "empty":
        throw new Error("layout bar: a name entered is never empty");
    }
    return made;
  };
}

/** Save Layout As…: the name, offered from the base preset, and its outcome. */
function SaveLayout({ dock, writePresets, onClose, onOutcome }: LayoutBarPartProps) {
  const titleId = useId();
  const fieldId = useId();
  const formatId = useId();
  const noteId = useId();
  const pendingId = useId();
  const form = useRef<HTMLFormElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const standing = useStanding();
  const base = dock.basePreset;
  const offered = base === null || isBuiltIn(base) ? "" : base;
  const [text, setText] = useState(offered);
  const [state, setState] = useState<SaveState>({ kind: "typing" });
  const pending = state.kind === "pending";
  // While main writes, nothing closes the bar: its outcome is shown where it was asked for.
  const close = (): void => {
    if (!pending) {
      onClose();
    }
  };
  useEscape(form, close);
  // The offered name selected, so that typing replaces it and Enter saves over it.
  useEffect(() => {
    const input = field.current;
    if (input !== null) {
      input.focus();
      showSelected(input, input.value);
    }
  }, []);
  const entry = presetNameEntry(text, dock.presets);
  const save = (): void => {
    if (pending) {
      return;
    }
    if (isEmptyEntry(text) || entry.kind === "empty") {
      // Enter in an emptied field enters nothing and is never refused: the bar closes.
      onClose();
      return;
    }
    if (entry.kind === "rejected") {
      setState({ kind: "rejected", reason: entry.reason });
      return;
    }
    const { name } = entry;
    setState({ kind: "pending" });
    const write = async (): Promise<void> => {
      // Read once the popouts a preset just applied is opening stand, so that none is lost.
      const layout = await dock.savedOnceOpen();
      const preset: SavedPreset = {
        name,
        layout: { dockview: layout.dockview, hiddenPlaces: layout.hiddenPlaces },
      };
      const outcome = await dock.writePresets(changeTo(preset), writePresets);
      switch (outcome.kind) {
        case "written":
          dock.savedAs(name, preset.layout.dockview);
          if (standing.current) {
            onClose();
          }
          break;
        case "refused":
          if (standing.current) {
            setState({ kind: "rejected", reason: outcome.reason });
          } else {
            onOutcome({
              kind: "result",
              text: `NAME REJECTED: ${outcome.reason}`,
              standing: "plain",
            });
          }
          break;
        case "failed":
          if (standing.current) {
            setState({ kind: "failed", reason: outcome.reason });
          } else {
            onOutcome({
              kind: "result",
              text: `LAYOUT NOT SAVED: ${outcome.reason}`,
              standing: "fault",
            });
          }
          break;
      }
    };
    void write().catch((error: unknown) => {
      console.error("dock: the preset could not be saved", error);
    });
  };
  const replaces = entry.kind === "replaces" ? entry.name : null;
  return (
    <form
      ref={form}
      className="layout-bar"
      aria-labelledby={titleId}
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h2 className="panel__title layout-bar__title" id={titleId}>
        SAVE LAYOUT AS
      </h2>
      <div className="form-field layout-bar__field">
        <div className="form-field__head">
          <label className="form-field__label" htmlFor={fieldId}>
            NAME
          </label>
          <span className="form-field__hint" id={formatId}>
            {NAME_FORMAT}
          </span>
        </div>
        <input
          ref={field}
          id={fieldId}
          className="form-field__input"
          type="text"
          autoComplete="off"
          spellCheck={false}
          value={text}
          readOnly={pending}
          aria-invalid={state.kind === "rejected" ? "true" : undefined}
          aria-describedby={`${formatId} ${noteId}`}
          onChange={(event) => {
            const input = event.target;
            const upper = upperCased(input.value);
            if (upper !== input.value) {
              // Written to the input with its selection, so that the caret stays where it was.
              const { selectionStart, selectionEnd } = input;
              input.value = upper;
              input.setSelectionRange(selectionStart, selectionEnd);
            }
            setText(upper);
            setState({ kind: "typing" });
          }}
        />
        {/* One line kept for the note, so that the bar keeps its height as a name is typed; a
            status, so that the preset a name replaces, or why it is refused, is spoken. */}
        <output className="layout-bar__note" id={noteId}>
          {state.kind === "rejected" ? (
            <StatusText text={`NAME REJECTED: ${state.reason}`} />
          ) : replaces === null ? null : (
            `REPLACES ${replaces}`
          )}
        </output>
      </div>
      <div className="layout-bar__actions">
        <button
          id={pendingId}
          type="submit"
          className="command"
          // Held back rather than disabled while main writes, so that it keeps the focus.
          aria-disabled={pending ? "true" : undefined}
        >
          {pending ? "PENDING" : replaces === null ? "SAVE" : "REPLACE"}
        </button>
        <button
          type="button"
          className="control"
          aria-disabled={pending ? "true" : undefined}
          aria-describedby={pending ? pendingId : undefined}
          onClick={close}
        >
          CANCEL
        </button>
        {state.kind === "failed" ? (
          <StatusLine text={`LAYOUT NOT SAVED: ${state.reason}`} standing="fault" />
        ) : null}
      </div>
    </form>
  );
}

/** How a deletion stands: a preset being chosen, one being written, or the write failed. */
type DeleteState =
  | { readonly kind: "choosing" }
  | { readonly kind: "pending"; readonly name: string }
  | { readonly kind: "failed"; readonly reason: string };

/**
 * Delete Layout…: a `DELETE <NAME>` for each of the user's presets, by name, as the submenu lists
 * them, and its outcome.
 */
function DeleteLayout({ dock, writePresets, onClose, onOutcome }: LayoutBarPartProps) {
  const titleId = useId();
  const consequenceId = useId();
  const buttonId = useId();
  const section = useRef<HTMLElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const standing = useStanding();
  const [state, setState] = useState<DeleteState>({ kind: "choosing" });
  const pending = state.kind === "pending";
  const close = (): void => {
    if (!pending) {
      onClose();
    }
  };
  useEscape(section, close);
  // On CANCEL, so that an Enter still held from the menu item deletes nothing: each deletion is
  // its own choice (the UX ruling of 2026-12-23).
  useEffect(() => {
    cancel.current?.focus();
  }, []);
  const names = dock.presets
    .map(({ name }) => name)
    .toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const idOf = (name: string): string => `${buttonId}-${String(names.indexOf(name))}`;
  const pendingId = state.kind === "pending" ? idOf(state.name) : undefined;
  const remove = (name: string): void => {
    if (pending) {
      return;
    }
    setState({ kind: "pending", name });
    const write = async (): Promise<void> => {
      // A deleted active preset leaves the layout CUSTOM, its name kept as the base (setPresets).
      const outcome = await dock.writePresets(
        (presets) => ({ kind: "write", presets: presets.filter((each) => each.name !== name) }),
        writePresets,
      );
      if (outcome.kind === "written") {
        if (standing.current) {
          onClose();
        }
        return;
      }
      if (standing.current) {
        setState({ kind: "failed", reason: outcome.reason });
      } else {
        onOutcome({
          kind: "result",
          text: `LAYOUT NOT DELETED: ${outcome.reason}`,
          standing: "fault",
        });
      }
    };
    void write().catch((error: unknown) => {
      console.error("dock: the preset could not be deleted", error);
    });
  };
  return (
    <section ref={section} className="layout-bar" aria-labelledby={titleId}>
      <h2 className="panel__title layout-bar__title" id={titleId}>
        DELETE LAYOUT
      </h2>
      <p className="layout-bar__consequence" id={consequenceId}>
        Deletes the layout from this profile; not undone
      </p>
      <div className="layout-bar__actions">
        {names.map((name) => {
          const chosen = state.kind === "pending" && state.name === name;
          return (
            <button
              key={name}
              id={idOf(name)}
              type="button"
              className="command"
              aria-disabled={pending ? "true" : undefined}
              // Held back while one is written, each says so by the one that reads PENDING.
              aria-describedby={
                pending && !chosen && pendingId !== undefined
                  ? `${consequenceId} ${pendingId}`
                  : consequenceId
              }
              onClick={() => {
                remove(name);
              }}
            >
              {chosen ? "PENDING" : `DELETE ${name}`}
            </button>
          );
        })}
        <button
          ref={cancel}
          type="button"
          className="control"
          aria-disabled={pending ? "true" : undefined}
          aria-describedby={pendingId}
          onClick={close}
        >
          CANCEL
        </button>
        {state.kind === "failed" ? (
          <StatusLine text={`LAYOUT NOT DELETED: ${state.reason}`} standing="fault" />
        ) : null}
      </div>
    </section>
  );
}

interface OutcomeProps extends DockOutcome {
  readonly onClose: () => void;
}

/** An outcome's words, which take no focus, and `DISMISS`. */
function Outcome({ text, standing, spoken, onClose }: OutcomeProps) {
  const section = useRef<HTMLElement>(null);
  const wordsId = useId();
  useEscape(section, onClose);
  return (
    <section ref={section} className="layout-bar" aria-label="Layout bar">
      {spoken === undefined ? (
        <StatusLine
          text={text}
          standing={standing === "fault" ? "fault" : "refused"}
          action={{ label: "DISMISS", onAction: onClose }}
        />
      ) : (
        // The shown words kept from the screen reader, which says the spoken ones in the same
        // output: the lock's refusal reads no `>` aloud (the UX ruling of 2026-12-11).
        <div className="request-status">
          <output
            id={wordsId}
            className={
              standing === "fault"
                ? "request-status__text request-status__text--fault"
                : "request-status__text"
            }
          >
            <span aria-hidden="true">
              <StatusText text={text} />
            </span>
            <span className="visually-hidden">{spoken}</span>
          </output>
          <button type="button" className="control" aria-describedby={wordsId} onClick={onClose}>
            DISMISS
          </button>
        </div>
      )}
    </section>
  );
}

interface OpenBarProps extends LayoutBarPartProps {
  readonly content: LayoutBarContent;
}

/** The bar while it holds something, the focus given back as it closes. */
function OpenBar({ content, dock, writePresets, onClose, onOutcome }: OpenBarProps) {
  useFocusReturn();
  let held;
  switch (content.kind) {
    case "save":
      held = (
        <SaveLayout
          dock={dock}
          writePresets={writePresets}
          onClose={onClose}
          onOutcome={onOutcome}
        />
      );
      break;
    case "delete":
      held = (
        <DeleteLayout
          dock={dock}
          writePresets={writePresets}
          onClose={onClose}
          onOutcome={onOutcome}
        />
      );
      break;
    case "result":
      held = (
        <Outcome
          text={content.text}
          standing={content.standing}
          {...(content.spoken === undefined ? {} : { spoken: content.spoken })}
          onClose={onClose}
        />
      );
      break;
  }
  return <div className="layout-bar__frame">{held}</div>;
}

/**
 * The layout bar (plan W06, W06.T5; Design note 10): Save Layout As… and Delete Layout…, and the
 * outcome of a change, in a bar under the main window's header strip in place of a dialog, the
 * guide allowing no modal dialog short of `ARM`/`EXECUTE`.
 *
 * @remarks
 * The dock gives up its height, the panels keep running and the focus isn't trapped. A later
 * command replaces what the bar holds, its caller giving each a new key, and `Escape`, `CANCEL` or
 * `DISMISS` closes it, the focus going back where it was; while main writes, `CANCEL` is held back
 * and `Escape` does nothing, and a write answered after a later command replaced the bar states
 * its outcome there (the UX ruling of 2026-12-11). Save Layout As… offers the base preset's name,
 * a built-in's aside (Design note 8), and upper-cases a–z as they are typed, nothing else, so that
 * a letter outside A–Z is refused rather than turned into others (`ß` into `SS`; the ruling of
 * 2026-12-10). `Enter` enters the name: an emptied field enters nothing and closes the bar, a name
 * the rule refuses states `NAME REJECTED: <why>`, and one of the user's presets is replaced,
 * stated as `REPLACES <NAME>` beside a `REPLACE` button. The button reads `PENDING` while main
 * writes; then the bar closes and the dock is titled with the name, or it states
 * `LAYOUT NOT SAVED: <why>`. Delete Layout… offers a `DELETE <NAME>` for each of the user's
 * presets, and deleting the active one leaves the layout `CUSTOM`, its name still offered by Save
 * Layout As… (the val-w06-t3b ruling). Every write goes through the controller's `writePresets`,
 * one at a time, each built from the presets standing at its turn.
 */
export function LayoutBar({ content, dock, writePresets, onClose, onOutcome }: LayoutBarProps) {
  return content === null ? null : (
    <OpenBar
      content={content}
      dock={dock}
      writePresets={writePresets}
      onClose={onClose}
      onOutcome={onOutcome}
    />
  );
}
