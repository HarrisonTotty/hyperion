import { describe, expect, it } from "vitest";

import { SETTINGS } from "../quality/qualitySetting";
import { oceanWorkOf } from "./oceanFloor";

describe("the sea's high-only work under the frame-rate floor (R11.T8.c)", () => {
  it("draws the setting's refraction and whitecaps while the floor is calm", () => {
    expect([
      oceanWorkOf("high", undefined, undefined),
      oceanWorkOf("high", "high", undefined),
      oceanWorkOf("low", undefined, undefined),
    ]).toEqual([
      { refraction: SETTINGS.high.oceanRefraction, whitecaps: SETTINGS.high.whitecaps },
      { refraction: SETTINGS.high.oceanRefraction, whitecaps: SETTINGS.high.whitecaps },
      { refraction: SETTINGS.low.oceanRefraction, whitecaps: SETTINGS.low.whitecaps },
    ]);
    expect(oceanWorkOf("high", undefined, undefined)).toEqual({
      refraction: true,
      whitecaps: true,
    });
  });

  it("sheds both while the floor stands stepped, its air at the low setting's sizes", () => {
    expect(oceanWorkOf("high", "low", undefined)).toEqual({ refraction: false, whitecaps: false });
  });

  it("takes a profile's levers in place of the floor's step and the setting's, each alone", () => {
    expect([
      oceanWorkOf("high", "low", { oceanRefraction: "on", oceanWhitecaps: "on" }),
      oceanWorkOf("high", undefined, { oceanRefraction: "off", oceanWhitecaps: "off" }),
      oceanWorkOf("high", undefined, { oceanWhitecaps: "off" }),
      oceanWorkOf("high", "low", { oceanRefraction: "on" }),
    ]).toEqual([
      { refraction: true, whitecaps: true },
      { refraction: false, whitecaps: false },
      { refraction: true, whitecaps: false },
      { refraction: true, whitecaps: false },
    ]);
  });
});
