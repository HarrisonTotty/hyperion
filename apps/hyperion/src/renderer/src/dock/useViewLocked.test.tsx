import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { createViewLock, useViewLocked, type ViewLock, ViewLockContext } from "./viewLock";

/** A wrapper that gives `lock` by context. */
function givenLock(lock: ViewLock): (props: { readonly children: ReactNode }) => ReactNode {
  return ({ children }) => <ViewLockContext value={lock}>{children}</ViewLockContext>;
}

describe("useViewLocked", () => {
  it("reads unlocked where no lock is given", () => {
    const { result } = renderHook(() => useViewLocked());

    expect(result.current).toBe(false);
  });

  it("follows the given lock as it changes", () => {
    const lock = createViewLock(false);
    const { result } = renderHook(() => useViewLocked(), { wrapper: givenLock(lock) });
    const seen = [result.current];
    act(() => {
      lock.set(true);
    });
    seen.push(result.current);
    act(() => {
      lock.set(false);
    });
    seen.push(result.current);

    expect(seen).toEqual([false, true, false]);
  });
});
