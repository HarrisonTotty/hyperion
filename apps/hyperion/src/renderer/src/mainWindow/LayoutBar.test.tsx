import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { PresetsWrite, SavedPreset } from "../../../preload/api";
import { VIEW_LOCKED_REFUSAL, VIEW_LOCKED_REFUSAL_SPOKEN } from "../dock/announcer";
import { DockController } from "../dock/dockController";
import { PanelStates } from "../dock/panelState";
import { dockFixture } from "../test/dockFixture";
import { helmPreset } from "../test/presetFixtures";
import { LayoutBar, type LayoutBarContent } from "./LayoutBar";

/** How a test answers a presets write: written at once unless it says otherwise. */
type Write = (presets: ReadonlyArray<SavedPreset>) => Promise<PresetsWrite>;

/**
 * A development build's dock, the profile holding `presets`, on `HELM` where `onHelm`, else on the
 * default layout, `DEFAULT`; disposed when the test ends.
 */
function dockOf(presets: ReadonlyArray<SavedPreset>, onHelm = false): DockController {
  const { api } = dockFixture();
  const controller = new DockController(api, {
    developmentBuild: true,
    remPx: () => 16,
    newGroupId: () => crypto.randomUUID(),
    states: new PanelStates(),
    bridge: null,
    presets,
  });
  onTestFinished(() => {
    controller.dispose();
  });
  controller.restore(
    onHelm
      ? {
          version: 1,
          dockview: helmPreset().layout.dockview,
          hiddenPlaces: {},
          activePreset: "HELM",
          locked: false,
          basePreset: "HELM",
          previous: null,
        }
      : controller.defaultSaved(),
  );
  return controller;
}

interface HarnessProps {
  readonly dock: DockController;
  readonly write: Write;
}

/**
 * The bar as the main window holds it: opened by the menu's two commands, and by an outcome a
 * replaced bar sends, and closed by itself.
 */
function Harness({ dock, write }: HarnessProps) {
  const [held, setHeld] = useState<{
    readonly content: LayoutBarContent;
    readonly key: number;
  } | null>(null);
  const open = (content: LayoutBarContent): void => {
    setHeld((previous) => ({ content, key: (previous?.key ?? 0) + 1 }));
  };
  return (
    <>
      <button
        type="button"
        onClick={() => {
          open({ kind: "save" });
        }}
      >
        OPEN SAVE
      </button>
      <button
        type="button"
        onClick={() => {
          open({ kind: "delete" });
        }}
      >
        OPEN DELETE
      </button>
      <LayoutBar
        key={held?.key ?? 0}
        content={held?.content ?? null}
        dock={dock}
        writePresets={write}
        onClose={() => {
          setHeld(null);
        }}
        onOutcome={open}
      />
    </>
  );
}

/**
 * The bar over `dock`, rendered, every write kept and answered by `write`, with the user's events
 * set up before the render.
 */
function harnessed(
  dock: DockController,
  write: Write = () => Promise.resolve({ kind: "written" }),
): { readonly user: ReturnType<typeof userEvent.setup>; readonly writes: SavedPreset[][] } {
  const user = userEvent.setup();
  const writes: SavedPreset[][] = [];
  render(
    <Harness
      dock={dock}
      write={(presets) => {
        writes.push([...presets]);
        return write(presets);
      }}
    />,
  );
  return { user, writes };
}

/** The save bar's name field. */
function nameField(): HTMLInputElement {
  const field = screen.getByRole("textbox", { name: "NAME" });
  if (!(field instanceof HTMLInputElement)) {
    throw new Error("NAME is a text input");
  }
  return field;
}

/** The save bar's note, a status that a screen reader speaks as it changes. */
function saveNote(): HTMLElement {
  return within(screen.getByRole("form", { name: "SAVE LAYOUT AS" })).getByRole("status");
}

/** Writes the test answers, the oldest first, the answer let through to the bar. */
function heldWrite(): {
  readonly write: Write;
  readonly answer: (outcome: PresetsWrite) => Promise<void>;
} {
  const pending: Array<(outcome: PresetsWrite) => void> = [];
  return {
    write: () =>
      new Promise<PresetsWrite>((resolve) => {
        pending.push(resolve);
      }),
    answer: async (outcome) => {
      await act(async () => {
        pending.shift()?.(outcome);
        await Promise.resolve();
      });
    },
  };
}

describe("the layout bar's Save Layout As (plan W06, W06.T5)", () => {
  it("upper-cases a name as it is typed", async () => {
    const { user } = harnessed(dockOf([]));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "helm 2");

    expect(nameField().value).toBe("HELM 2");
  });

  it("keeps a letter outside A-Z as typed, so that it is refused, not turned into others", async () => {
    const { user, writes } = harnessed(dockOf([]));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "maße{Enter}");

    expect([nameField().value, saveNote().textContent, writes]).toEqual([
      "MAßE",
      "NAME REJECTED: use A–Z, 0–9, spaces and hyphens",
      [],
    ]);
  });

  it("saves the layout under the name on Enter", async () => {
    const dock = dockOf([helmPreset()]);
    const { user, writes } = harnessed(dock);
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");

    expect([
      writes.map((presets) => presets.map(({ name }) => name)),
      screen.queryByRole("form", { name: "SAVE LAYOUT AS" }),
      dock.station.get(),
      dock.presets.map(({ name }) => name),
    ]).toEqual([[["HELM", "SCIENCE"]], null, "SCIENCE", ["HELM", "SCIENCE"]]);
  });

  it("writes the layout as it stands, its hidden places with it", async () => {
    const dock = dockOf([]);
    dock.hide("list-test");
    const standing = dock.saved();
    const { user, writes } = harnessed(dock);
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "solo{Enter}");

    expect([writes, Object.keys(standing.hiddenPlaces)]).toEqual([
      [
        [
          {
            name: "SOLO",
            layout: { dockview: standing.dockview, hiddenPlaces: standing.hiddenPlaces },
          },
        ],
      ],
      ["list-test"],
    ]);
  });

  it("writes the layout as it stands over the preset it replaces", async () => {
    const dock = dockOf([helmPreset()]);
    const standing = dock.saved();
    const { user, writes } = harnessed(dock);
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "helm");
    await user.click(screen.getByRole("button", { name: "REPLACE" }));

    expect(writes).toEqual([
      [
        {
          name: "HELM",
          layout: { dockview: standing.dockview, hiddenPlaces: standing.hiddenPlaces },
        },
      ],
    ]);
  });

  it("closes on Escape and saves nothing", async () => {
    const { user, writes } = harnessed(dockOf([]));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "helm{Escape}");

    expect([screen.queryByRole("form", { name: "SAVE LAYOUT AS" }), writes]).toEqual([null, []]);
  });

  it("closes on Enter in an emptied field and saves nothing", async () => {
    const { user, writes } = harnessed(dockOf([helmPreset()], true));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.clear(nameField());
    await user.keyboard("{Enter}");

    expect([screen.queryByRole("form", { name: "SAVE LAYOUT AS" }), writes]).toEqual([null, []]);
  });

  it("states the preset a name replaces and offers REPLACE", async () => {
    const { user } = harnessed(dockOf([helmPreset()]));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "helm");

    expect([
      saveNote().textContent,
      screen.getByRole("button", { name: "REPLACE" }).getAttribute("type"),
    ]).toEqual(["REPLACES HELM", "submit"]);
  });

  it("states why a name is rejected", async () => {
    const { user, writes } = harnessed(dockOf([]));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "custom{Enter}");

    expect([saveNote().textContent, nameField().getAttribute("aria-invalid"), writes]).toEqual([
      "NAME REJECTED: CUSTOM names a changed layout; choose another",
      "true",
      [],
    ]);
  });

  it("shows PENDING until the write is answered", async () => {
    const held = heldWrite();
    const { user } = harnessed(dockOf([]), held.write);
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");
    const pending = screen.getByRole("button", { name: "PENDING" }).getAttribute("aria-disabled");
    await held.answer({ kind: "written" });

    expect([pending, screen.queryByRole("button", { name: "PENDING" })]).toEqual(["true", null]);
  });

  it("states LAYOUT NOT SAVED when the write fails", async () => {
    const dock = dockOf([]);
    const { user } = harnessed(dock, () =>
      Promise.resolve({ kind: "failed", reason: "presets.json could not be written: disk full" }),
    );
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");

    expect([
      (await screen.findByText(/^LAYOUT NOT SAVED:/u)).closest("output")?.textContent,
      dock.station.get(),
      screen.getByRole("button", { name: "SAVE" }).getAttribute("aria-disabled"),
    ]).toEqual([
      "LAYOUT NOT SAVED: the profile's layouts could not be written: disk full",
      "DEFAULT",
      null,
    ]);
  });

  it("offers the base preset's name", async () => {
    const { user } = harnessed(dockOf([helmPreset()], true));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    const field = nameField();

    expect([field.value, field.selectionStart, field.selectionEnd]).toEqual(["HELM", 0, 4]);
  });

  it("describes the name it offers by the preset it replaces", async () => {
    const { user } = harnessed(dockOf([helmPreset()], true));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));

    // The note's status speaks no text it opened with, so the field's description carries it.
    expect(nameField()).toHaveAccessibleDescription(/REPLACES HELM/u);
  });
});

describe("the layout bar's Delete Layout (plan W06, W06.T5)", () => {
  it("opens with the focus on CANCEL, so that a repeated Enter deletes nothing", async () => {
    const dock = dockOf([helmPreset()]);
    const { user, writes } = harnessed(dock);
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    const focused = document.activeElement?.textContent;
    // An Enter still held from the menu item.
    await user.keyboard("{Enter}");

    expect([focused, writes, dock.presets.map(({ name }) => name)]).toEqual([
      "CANCEL",
      [],
      ["HELM"],
    ]);
  });

  it("offers a DELETE button for each of the user's presets", async () => {
    const alpha: SavedPreset = { ...helmPreset(), name: "ALPHA" };
    const { user } = harnessed(dockOf([helmPreset(), alpha]));
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    const region = within(screen.getByRole("region", { name: "DELETE LAYOUT" }));

    expect([
      region.getAllByRole("button").map((button) => button.textContent),
      region.getByText("Deletes the layout from this profile; not undone").tagName,
    ]).toEqual([["DELETE ALPHA", "DELETE HELM", "CANCEL"], "P"]);
  });

  it("titles the layout CUSTOM when its preset is deleted and still offers its name", async () => {
    const dock = dockOf([helmPreset()], true);
    const { user, writes } = harnessed(dock);
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    await user.click(screen.getByRole("button", { name: "DELETE HELM" }));
    const title = dock.station.get();
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));

    expect([writes, title, dock.basePreset, nameField().value]).toEqual([
      [[]],
      "CUSTOM",
      "HELM",
      "HELM",
    ]);
  });
});

describe("the layout bar's writes and outcomes (plan W06, W06.T5)", () => {
  it("states LAYOUT NOT DELETED when the write fails", async () => {
    const dock = dockOf([helmPreset()]);
    const { user } = harnessed(dock, () =>
      Promise.resolve({
        kind: "failed",
        reason: "presets.json could not be written: access denied",
      }),
    );
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    await user.click(screen.getByRole("button", { name: "DELETE HELM" }));

    expect([
      (await screen.findByText(/^LAYOUT NOT DELETED:/u)).closest("output")?.textContent,
      dock.presets.map(({ name }) => name),
    ]).toEqual([
      "LAYOUT NOT DELETED: the profile's layouts could not be written: access denied",
      ["HELM"],
    ]);
  });

  it("states a write main refuses in the profile's words", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { user } = harnessed(dockOf([]), () => Promise.reject(new Error("refused")));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");

    expect([
      (await screen.findByText(/^LAYOUT NOT SAVED:/u)).closest("output")?.textContent,
      warn.mock.calls.length,
    ]).toEqual(["LAYOUT NOT SAVED: the profile's layouts were not written", 1]);
  });

  it("shows PENDING on the DELETE chosen, the others and CANCEL held back saying why", async () => {
    const alpha: SavedPreset = { ...helmPreset(), name: "ALPHA" };
    const held = heldWrite();
    const { user } = harnessed(dockOf([helmPreset(), alpha]), held.write);
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    await user.click(screen.getByRole("button", { name: "DELETE HELM" }));
    const pending = screen.getByRole("button", { name: "PENDING" });

    expect(
      [
        screen.getByRole("button", { name: "DELETE ALPHA" }),
        screen.getByRole("button", { name: "CANCEL" }),
      ].map((button) => [
        button.getAttribute("aria-disabled"),
        button.getAttribute("aria-describedby")?.split(" ").includes(pending.id),
      ]),
    ).toEqual([
      ["true", true],
      ["true", true],
    ]);
  });

  it("closes on CANCEL and writes nothing", async () => {
    const { user, writes } = harnessed(dockOf([helmPreset()]));
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    await user.click(screen.getByRole("button", { name: "CANCEL" }));

    expect([screen.queryByRole("region", { name: "DELETE LAYOUT" }), writes]).toEqual([null, []]);
  });

  it("holds CANCEL and Escape back while the write is pending", async () => {
    const held = heldWrite();
    const { user } = harnessed(dockOf([]), held.write);
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");
    await user.click(screen.getByRole("button", { name: "CANCEL" }));
    await user.keyboard("{Escape}");
    const standing = screen.getByRole("form", { name: "SAVE LAYOUT AS" }).tagName;
    await held.answer({ kind: "written" });

    expect([standing, screen.queryByRole("form", { name: "SAVE LAYOUT AS" })]).toEqual([
      "FORM",
      null,
    ]);
  });

  it("replaces what it holds on a later command", async () => {
    const { user } = harnessed(dockOf([helmPreset()]));
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));

    expect([
      screen.queryByRole("form", { name: "SAVE LAYOUT AS" }),
      screen.getByRole("region", { name: "DELETE LAYOUT" }).tagName,
    ]).toEqual([null, "SECTION"]);
  });

  it("states a write's failure after a later command replaced the bar that asked", async () => {
    const held = heldWrite();
    const { user } = harnessed(dockOf([helmPreset()]), held.write);
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    await held.answer({ kind: "failed", reason: "presets.json could not be written: disk full" });

    expect(screen.getByText(/^LAYOUT NOT SAVED:/u).closest("output")?.textContent).toBe(
      "LAYOUT NOT SAVED: the profile's layouts could not be written: disk full",
    );
  });

  it("says the lock's refusal in its spoken words, showing its own", () => {
    render(
      <LayoutBar
        content={{
          kind: "result",
          text: VIEW_LOCKED_REFUSAL,
          standing: "plain",
          spoken: VIEW_LOCKED_REFUSAL_SPOKEN,
        }}
        dock={dockOf([])}
        writePresets={() => Promise.resolve({ kind: "written" })}
        onClose={() => undefined}
        onOutcome={() => undefined}
      />,
    );
    const output = within(screen.getByRole("region", { name: "Layout bar" })).getByRole("status");

    expect([
      output.querySelector('[aria-hidden="true"]')?.textContent,
      within(output).getByText(VIEW_LOCKED_REFUSAL_SPOKEN).className,
      screen.getByRole("button", { name: "DISMISS" }).getAttribute("aria-describedby"),
    ]).toEqual([VIEW_LOCKED_REFUSAL, "visually-hidden", output.id]);
  });

  it("closes an outcome on DISMISS", async () => {
    const user = userEvent.setup();
    const onClose = vi.fn<() => void>();
    render(
      <LayoutBar
        content={{
          kind: "result",
          text: "LAYOUT NOT APPLIED: the view is locked",
          standing: "plain",
        }}
        dock={dockOf([])}
        writePresets={() => Promise.resolve({ kind: "written" })}
        onClose={onClose}
        onOutcome={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button", { name: "DISMISS" }));

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("builds each write from the presets the write before it left", async () => {
    const dock = dockOf([helmPreset()]);
    const held = heldWrite();
    const { user, writes } = harnessed(dock, held.write);
    await user.click(screen.getByRole("button", { name: "OPEN DELETE" }));
    await user.click(screen.getByRole("button", { name: "DELETE HELM" }));
    // SCIENCE saved while HELM's deletion waits: its write must not bring HELM back.
    await user.click(screen.getByRole("button", { name: "OPEN SAVE" }));
    await user.type(nameField(), "science{Enter}");
    await held.answer({ kind: "written" });
    await held.answer({ kind: "written" });

    expect([
      writes.map((presets) => presets.map(({ name }) => name)),
      dock.presets.map(({ name }) => name),
    ]).toEqual([[[], ["SCIENCE"]], ["SCIENCE"]]);
  });
});

describe("the layout bar's focus (plan W06, W06.T5)", () => {
  it("puts the focus back when it closes", async () => {
    const { user } = harnessed(dockOf([]));
    const opener = screen.getByRole("button", { name: "OPEN SAVE" });
    await user.click(opener);
    const inField = document.activeElement === nameField();
    await user.keyboard("{Escape}");

    expect([inField, document.activeElement]).toEqual([true, opener]);
  });
});
