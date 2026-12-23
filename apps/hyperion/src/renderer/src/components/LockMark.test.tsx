import { act, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { createViewLock, ViewLockContext } from "../dock/viewLock";
import { LockMark } from "./LockMark";

describe("Lock View's mark", () => {
  it("reads VIEW LOCKED while locked", () => {
    render(
      <ViewLockContext value={createViewLock(true)}>
        <LockMark />
      </ViewLockContext>,
    );

    expect(screen.getByRole("status", { name: "View lock" }).textContent).toBe("VIEW LOCKED");
  });

  it("is empty while unlocked", () => {
    const lock = createViewLock(true);
    render(
      <ViewLockContext value={lock}>
        <LockMark />
      </ViewLockContext>,
    );
    act(() => {
      lock.set(false);
    });

    // Mounted still, so that the next lock is announced as it fills.
    expect(screen.getByRole("status", { name: "View lock" }).textContent).toBe("");
  });

  it("renders nothing without a lock", () => {
    render(<LockMark />);

    expect(screen.queryByRole("status", { name: "View lock" })).toBeNull();
  });
});
