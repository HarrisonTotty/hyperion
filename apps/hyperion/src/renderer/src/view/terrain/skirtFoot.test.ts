import { describe, expect, it } from "vitest";

import terrainSurveyWgsl from "./shaders/terrainSurvey.wgsl?raw";
import { MIN_SKIRT_FOOT_M, skirtFootM } from "./skirtFoot";
import { MIN_SKIRT_LIP_M } from "./skirtLip";

describe("a skirt's foot (fix-seam-pinholes)", () => {
  it("hangs a metre below its edge where its bake's skirt depth is less, as at the finest level", () => {
    expect(skirtFootM(0)).toBe(1);
    expect(skirtFootM(3e-5)).toBe(1);
  });

  it("hangs its bake's skirt depth where that is a metre or more, as before", () => {
    for (const depthM of [1, 6.35, 3214.6]) {
      expect(skirtFootM(depthM)).toBe(depthM);
    }
  });

  it("hangs no shallower than the least lip, within which it shades as the grid", () => {
    expect(MIN_SKIRT_FOOT_M).toBeGreaterThanOrEqual(MIN_SKIRT_LIP_M);
  });
});

describe("the shader's foot, as the twin takes it", () => {
  it("hangs to the same depth, and to the datum where that is lower", () => {
    expect(terrainSurveyWgsl).toContain(
      `const MIN_SKIRT_FOOT_M : f32 = ${MIN_SKIRT_FOOT_M.toFixed(1)};`,
    );
    expect(terrainSurveyWgsl).toContain("return max(rec.skirtDepthM, MIN_SKIRT_FOOT_M);");
    expect(terrainSurveyWgsl).toContain("height = min(v.heightM - skirt_foot_m(rec), 0.0);");
  });
});
