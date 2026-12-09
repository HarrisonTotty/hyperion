import { describe, expect, it } from "vitest";

import { childPacing, closeRelease, resizeDue, resizedFrom } from "./childWindow";

const at = (ms: number, n = 100): number[] => Array.from({ length: n }, () => ms);

describe("the child's pacing", () => {
  it("is its own display's where the displays' rates differ", () => {
    const pacing = childPacing(at(1000 / 75), at(1000 / 60), {
      frameName: "child",
      mainHz: 60,
      childHz: 75,
      hidden: false,
    });
    expect(pacing.pass).toBe(true);
    expect(pacing.detail).toContain("the displays' rates differ");
  });

  it("fails a child paced by the opener's display instead of its own", () => {
    expect(
      childPacing(at(1000 / 60), at(1000 / 60), {
        frameName: "child",
        mainHz: 60,
        childHz: 75,
        hidden: false,
      }).pass,
    ).toBe(false);
  });

  it("says when one rate on both displays cannot tell them apart", () => {
    expect(
      childPacing(at(1000 / 60), at(1000 / 60), {
        frameName: "child",
        mainHz: 60,
        childHz: 60,
        hidden: false,
      }).detail,
    ).toContain("cannot tell");
  });

  it("cannot tell displays whose periods lie within the band apart", () => {
    expect(
      childPacing(at(1000 / 60), at(1000 / 60), {
        frameName: "child",
        mainHz: 60,
        childHz: 61.5,
        hidden: false,
      }).detail,
    ).toContain("cannot tell");
  });

  it("reads a hidden child as offscreen pacing", () => {
    const pacing = childPacing(at(16.7), at(16.7), {
      frameName: "child",
      mainHz: 60,
      childHz: 60,
      hidden: true,
    });
    expect(pacing.pass).toBe(true);
    expect(pacing.detail).toContain("offscreen pacing");
  });

  it("fails a child that drew no frame", () => {
    expect(
      childPacing([], at(16.7), { frameName: "child", mainHz: 60, childHz: 75, hidden: false })
        .pass,
    ).toBe(false);
  });
});

describe("the record of the child's release", () => {
  it("passes a drop at the close whose pagehide came before the opener's next frame", () => {
    expect(closeRelease("close", 120, 120)).toEqual({
      pass: true,
      detail: "at the close; the pagehide came before the opener's next frame and dropped nothing",
    });
  });

  it("passes a drop at the close whose pagehide came frames later, counting them", () => {
    expect(closeRelease("close", 120, 121)).toEqual({
      pass: true,
      detail: "at the close; the pagehide came 1 of the opener's frames later and dropped nothing",
    });
  });

  it("fails where no pagehide came", () => {
    expect(closeRelease("close", 120, null).pass).toBe(false);
  });

  it("fails where the pagehide dropped the view before the opener closed the child", () => {
    expect(closeRelease("pagehide", 120, 90).pass).toBe(false);
  });

  it("fails where the view was never dropped", () => {
    expect(closeRelease(null, 120, 120).pass).toBe(false);
  });
});

describe("the child's resize", () => {
  it("is due once, halfway through a shown child's time", () => {
    expect([
      resizeDue(false, false, 2_999, 6),
      resizeDue(false, false, 3_000, 6),
      resizeDue(false, true, 3_500, 6),
    ]).toEqual([false, true, false]);
  });

  it("is never due for a hidden child", () => {
    expect(resizeDue(true, false, 3_000, 6)).toBe(false);
  });

  it("shows where a size after the resize differs from the last before it", () => {
    expect(resizedFrom(["640 × 480", "800 × 600"], 1)).toBe(true);
  });

  it("does not show where only sizes before the resize differ", () => {
    expect(resizedFrom(["1 × 1", "640 × 480"], 2)).toBe(false);
  });

  it("does not show before any size was drawn", () => {
    expect(resizedFrom(["800 × 600"], 0)).toBe(false);
  });
});
