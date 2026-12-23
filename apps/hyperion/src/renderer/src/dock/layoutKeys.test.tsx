import { describe, expect, it } from "vitest";

import { resizeChord } from "./layoutKeys";

/** A press of `key` with Ctrl and Shift held, and what else `rest` gives. */
function chord(key: string, rest: Partial<KeyboardEventInit> = {}): KeyboardEvent {
  return new KeyboardEvent("keydown", { key, ctrlKey: true, shiftKey: true, ...rest });
}

describe("the resize's chord", () => {
  it("takes each arrow, a held chord's repeats among them", () => {
    expect(
      [
        chord("ArrowLeft"),
        chord("ArrowRight", { repeat: true }),
        chord("ArrowUp"),
        chord("ArrowDown"),
      ].map(resizeChord),
    ).toEqual(["left", "right", "up", "down"]);
  });

  it("leaves it with Alt or Meta, without Shift, or in a composition alone", () => {
    expect(
      [
        chord("ArrowLeft", { altKey: true }),
        chord("ArrowLeft", { metaKey: true }),
        chord("ArrowLeft", { shiftKey: false }),
        chord("ArrowLeft", { isComposing: true }),
      ].map(resizeChord),
    ).toEqual([null, null, null, null]);
  });
});
