import { describe, expect, it } from "vitest";

import type { MenuCommand } from "../../../preload/api";
import type { DockCommand } from "./dockCommands";
import { createViewLock, lockOptions, lockRefuses } from "./viewLock";

describe("the lock's classes of command", () => {
  it("classes toggle-panel, new-copy and close-popout as refused", () => {
    const refused: ReadonlyArray<MenuCommand> = [
      { kind: "toggle-panel", panel: "test-pattern" },
      { kind: "new-copy", panel: "test-pattern" },
      { kind: "close-popout", name: "1-6f1c3e2a-5b7d-4e19-9a2c-1d8e4f6b7a01" },
    ];

    expect(refused.map(lockRefuses)).toEqual([true, true, true]);
  });

  it("classes applying, resetting and restoring as refused", () => {
    const refused: ReadonlyArray<MenuCommand> = [
      { kind: "apply-preset", name: "HELM" },
      { kind: "reset-layout" },
      { kind: "restore-previous" },
    ];

    expect(refused.map(lockRefuses)).toEqual([true, true, true]);
  });

  it("classes importing as refused and exporting as allowed", () => {
    const files: ReadonlyArray<MenuCommand> = [
      { kind: "import-layout" },
      { kind: "export-layout" },
    ];

    expect(files.map(lockRefuses)).toEqual([true, false]);
  });

  it("classes saving and deleting a preset as allowed", () => {
    const allowed: ReadonlyArray<MenuCommand> = [
      { kind: "save-preset" },
      { kind: "delete-preset" },
    ];

    expect(allowed.map(lockRefuses)).toEqual([false, false]);
  });

  it("classes set-lock, set-interface-scale and focus-panel as allowed", () => {
    const allowed: ReadonlyArray<MenuCommand> = [
      { kind: "set-lock", locked: false },
      { kind: "set-lock", locked: true },
      { kind: "set-interface-scale", scale: 1.25 },
      { kind: "focus-panel", panel: "list-test" },
    ];

    expect(allowed.map(lockRefuses)).toEqual([false, false, false, false]);
  });

  it("classes move-panel as refused", () => {
    // The keyboard's move (plan W07, Design note 11), to a group's side and out to a popout.
    const moves: ReadonlyArray<DockCommand> = [
      {
        kind: "move-panel",
        panel: "test-pattern",
        target: { kind: "group", group: "6f1c3e2a-5b7d-4e19-9a2c-1d8e4f6b7a01", side: "center" },
      },
      { kind: "move-panel", panel: "list-test:2", target: { kind: "pop-out" } },
    ];

    expect(moves.map(lockRefuses)).toEqual([true, true]);
  });

  it("classes resize-group as refused", () => {
    // The keyboard's resize (plan W07, Design note 11), each way.
    const resizes = (["left", "right", "up", "down"] as const).map((direction): DockCommand => ({
      kind: "resize-group",
      group: "6f1c3e2a-5b7d-4e19-9a2c-1d8e4f6b7a01",
      direction,
    }));

    expect(resizes.map(lockRefuses)).toEqual([true, true, true, true]);
  });
});

describe("the view's lock", () => {
  it("tells its watchers once for each change", () => {
    const lock = createViewLock(false);
    const seen: boolean[] = [];
    const stop = lock.watch(() => {
      seen.push(lock.get());
    });
    lock.set(true);
    lock.set(true);
    lock.set(false);
    stop();
    lock.set(true);

    expect(seen).toEqual([true, false]);
  });

  it("starts at the lock it is given", () => {
    expect([createViewLock(true).get(), createViewLock(false).get()]).toEqual([true, false]);
  });

  it("gives Dockview both of its options together", () => {
    expect([lockOptions(true), lockOptions(false)]).toEqual([
      { locked: true, disableDnd: true },
      { locked: false, disableDnd: false },
    ]);
  });
});
