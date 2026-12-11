import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";

import { fakeViewEngineSource } from "../../test/fakeViewEngine";
import {
  GraphicsStatusContext,
  GraphicsStatusStore,
  initialGraphicsStatus,
} from "../../view/engine/status";
import { useViewEngine, type ViewEngineSource } from "./useViewEngine";

/** A source of fake engines that counts the adapters asked of it. */
function countingSource(): { readonly source: ViewEngineSource; readonly requests: () => number } {
  const fake = fakeViewEngineSource();
  let requests = 0;
  return {
    requests: () => requests,
    source: {
      ...fake.source,
      requestAdapter: () => {
        requests += 1;
        return fake.source.requestAdapter();
      },
    },
  };
}

describe("the view's engine", () => {
  it("asks no adapter until wanted", async () => {
    const { source, requests } = countingSource();
    const store = new GraphicsStatusStore(initialGraphicsStatus("vulkan", false));
    const { result, rerender } = renderHook(
      ({ wanted }: { readonly wanted: boolean }) => useViewEngine(source, wanted),
      {
        initialProps: { wanted: false },
        wrapper: ({ children }: { readonly children: ReactNode }) => (
          <GraphicsStatusContext value={store}>{children}</GraphicsStatusContext>
        ),
      },
    );
    await act(async () => {});
    const before = [result.current.kind, requests()];
    rerender({ wanted: true });
    await waitFor(() => {
      expect(result.current.kind).toBe("ready");
    });

    expect([before, requests()]).toEqual([["pending", 0], 1]);
  });

  it("answers unavailable before it is wanted where the status rules a view out", () => {
    const { source, requests } = countingSource();
    const store = new GraphicsStatusStore(initialGraphicsStatus("safe", false));
    const { result } = renderHook(() => useViewEngine(source, false), {
      wrapper: ({ children }: { readonly children: ReactNode }) => (
        <GraphicsStatusContext value={store}>{children}</GraphicsStatusContext>
      ),
    });

    expect([result.current.kind, requests()]).toEqual(["unavailable", 0]);
  });

  it("needs no graphics status until wanted", () => {
    const { source, requests } = countingSource();
    const { result } = renderHook(() => useViewEngine(source, false));

    expect([result.current.kind, requests()]).toEqual(["pending", 0]);
  });

  it("needs the graphics status once wanted", () => {
    const { source } = countingSource();

    expect(() => renderHook(() => useViewEngine(source, true))).toThrow(
      /GraphicsStatusContext provider/,
    );
  });
});
