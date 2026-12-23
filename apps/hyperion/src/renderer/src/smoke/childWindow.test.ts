import { describe, expect, it, vi } from "vitest";

import { GraphicsStatusStore, initialGraphicsStatus } from "../view/engine/status";
import {
  childPacing,
  closeRelease,
  moveDue,
  moveReading,
  type OpenerSpell,
  resizeDue,
  resizedFrom,
  runChildWindow,
  spellReading,
} from "./childWindow";
import { Checks } from "./harness";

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

describe("the moved instrument", () => {
  it("moves once, at 0.8", () => {
    expect([moveDue(false, 4_799, 6), moveDue(false, 4_800, 6), moveDue(true, 5_000, 6)]).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("passes a view released by the move, then drawn in the child's frames", () => {
    expect(moveReading("move", 42)).toEqual({
      pass: true,
      detail: "released by the move, then drawn in 42 of the child's frames",
    });
  });

  it("fails a view released by the move that the child never drew", () => {
    expect(moveReading("move", 0).pass).toBe(false);
  });

  it("fails a view never released", () => {
    expect(moveReading(null, 0)).toEqual({
      pass: false,
      detail: "never released: the move was not found",
    });
  });

  it("fails a view released otherwise than by the move", () => {
    expect([moveReading("close", 10), moveReading("unmount", 10)]).toEqual([
      { pass: false, detail: "released by close, not by the move" },
      { pass: false, detail: "released by unmount, not by the move" },
    ]);
  });
});

describe("the opener's minimized spell", () => {
  const spell: OpenerSpell = {
    kind: "seen",
    ended: true,
    ms: 6_000,
    openerFrames: 0,
    childFrames: 450,
  };

  it("passes where the child drew in it, with both windows' frames", () => {
    expect(spellReading(spell, false)).toEqual({
      pass: true,
      detail: "450 of the child's frames and 0 of the opener's in the opener's 6000 ms hidden",
    });
  });

  it("fails where the child drew no frame in it", () => {
    expect(spellReading({ ...spell, childFrames: 0 }, false).pass).toBe(false);
  });

  it("passes a spell the page never saw as not measured, with its reason", () => {
    const never = spellReading({ kind: "unseen" }, false);
    expect([never.pass, never.detail]).toEqual([
      true,
      "not measured: the opener's page never went hidden, as where the window manager ignores the minimize (i3); another machine's run owes the reading",
    ]);
  });

  it("reads a hidden run as not measured, since it never minimizes its opener", () => {
    expect(spellReading({ kind: "unseen" }, true)).toEqual({
      pass: true,
      detail: "not measured: a hidden run never minimizes its opener",
    });
  });
});

describe("a run with no adapter", () => {
  it("reads both W05 checks as not measured with its reason, and returns it as the setup error", async () => {
    vi.stubGlobal("navigator", { gpu: { requestAdapter: () => Promise.resolve(null) } });
    const checks = new Checks();
    const status = new GraphicsStatusStore(initialGraphicsStatus("vulkan", false));
    const rates = { frameName: "child", mainHz: 60, childHz: 60, hidden: true };

    const reason = await runChildWindow(status, checks, 8, rates);

    expect([reason, checks.list]).toEqual([
      "no adapter: no-adapter",
      [
        {
          name: "W05 the moved view was released at the move and drew in the child",
          pass: true,
          detail: "not measured: no adapter: no-adapter",
        },
        {
          name: "W05 the child drew on while the opener was minimized",
          pass: true,
          detail: "not measured: no adapter: no-adapter",
        },
      ],
    ]);
  });
});
