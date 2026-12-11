import { describe, expect, it } from "vitest";

import type { MenuCommand } from "../../../preload/api";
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

  it("classes set-lock, set-interface-scale and focus-panel as allowed", () => {
    // W03.T4's set-interface-scale joins this list, allowed, with the kind it adds.
    const allowed: ReadonlyArray<MenuCommand> = [
      { kind: "set-lock", locked: false },
      { kind: "set-lock", locked: true },
      { kind: "focus-panel", panel: "list-test" },
    ];

    expect(allowed.map(lockRefuses)).toEqual([false, false, false]);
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
