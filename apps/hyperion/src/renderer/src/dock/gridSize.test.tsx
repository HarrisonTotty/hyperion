import { describe, expect, it, vi } from "vitest";

import { dockSizeOf } from "./gridSize";

describe("the dock element's size (plan W03, W03.T6; val-last2)", () => {
  it("is none where there is no element", () => {
    expect(dockSizeOf(null)).toBeNull();
  });

  it("is none where the element is not in its document", () => {
    expect(dockSizeOf(document.createElement("div"))).toBeNull();
  });

  it("is the element's own size where it stands in its document", () => {
    const element = document.createElement("div");
    document.body.append(element);
    vi.spyOn(element, "clientWidth", "get").mockReturnValue(1600);
    vi.spyOn(element, "clientHeight", "get").mockReturnValue(825);

    expect(dockSizeOf(element)).toEqual({ widthPx: 1600, heightPx: 825 });
    element.remove();
  });
});
