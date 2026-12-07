import { describe, expect, it } from "vitest";

import { METER_CLASS } from "../view/post/meter";
import { reverseFrameOf } from "./reverse";

/** A frame of `texels`, each its colour and its meter class. */
function frameOf(texels: ReadonlyArray<readonly [number, number, number, number]>): Float32Array {
  return Float32Array.from(texels.flat());
}

const LIT = METER_CLASS.litBody;
const UNLIT = METER_CLASS.unlitBody;
const OTHER = METER_CLASS.other;

describe("reverseFrameOf", () => {
  it("counts the texels drawn as a lit or an unlit body as terrain", () => {
    const frame = frameOf([
      [0.2, 0.2, 0.2, LIT],
      [0.1, 0.1, 0.1, UNLIT],
      [0.3, 0.3, 0.3, OTHER],
    ]);
    expect(reverseFrameOf(frame).terrain).toBe(2);
  });

  it("counts a terrain texel of no light at all as black", () => {
    const frame = frameOf([
      [0, 0, 0, UNLIT],
      [0, 0, 1e-6, LIT],
    ]);
    expect(reverseFrameOf(frame).black).toBe(1);
  });

  it("leaves a black texel of the sky uncounted", () => {
    expect(reverseFrameOf(frameOf([[0, 0, 0, OTHER]])).black).toBe(0);
  });

  it("finds a frame with a texel not finite", () => {
    expect(reverseFrameOf(frameOf([[Number.NaN, 0, 0, LIT]])).finite).toBe(false);
  });
});
