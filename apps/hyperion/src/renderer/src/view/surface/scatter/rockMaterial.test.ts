import { describe, expect, it } from "vitest";

import type { WgslMaterialSpec } from "../../engine/types";
import { DECORATION_TEXTURE } from "../decoration/terrainDecoration";
import { BEDROCK_CLASS_CODE } from "../decoration/detailTextureBake";
import {
  packRockBedrock,
  ROCK_BEDROCK_UNIFORMS,
  rockBedrockUniformArrays,
  rockLitMaterialSpec,
  rockResolveMaterialSpec,
} from "./rockMaterial";
import rockBedrockWgsl from "./rockBedrock.wgsl?raw";

/** The storage buffers a stage of `spec` reads. */
function stageStorage(spec: WgslMaterialSpec, stage: "vertex" | "fragment"): number {
  return (spec.storageBuffers ?? []).filter(
    (buffer) => buffer.stages === undefined || buffer.stages.includes(stage),
  ).length;
}

/** The detail sets' sampling, which only a high form's source holds. */
const DETAIL_SAMPLING = ["detail_triplanar", "decoration_sets", "rockBedrock0"];

describe("the rocks' forms on the low setting", () => {
  it("hold no detail sampling and bind no detail set", () => {
    for (const spec of [rockLitMaterialSpec(), rockResolveMaterialSpec()]) {
      for (const marker of DETAIL_SAMPLING) {
        expect(spec.fragmentWgsl).not.toContain(marker);
      }
      expect((spec.textures ?? []).map((t) => t.name)).not.toContain(DECORATION_TEXTURE);
      expect(spec.uniforms.map((u) => u.name)).not.toContain("rockBedrock0");
    }
  });
});

describe("the rocks' high forms (plan R11, R11.T4.b; Design note 21)", () => {
  const forms = [rockLitMaterialSpec(true), rockResolveMaterialSpec(true)];

  it("sample the Bedrock set by the rocks' hook, not the ground's lattice", () => {
    for (const spec of forms) {
      expect(spec.fragmentWgsl).toContain(rockBedrockWgsl);
      expect(spec.fragmentWgsl.split("fn terrain_decoration(")).toHaveLength(2);
      expect(spec.fragmentWgsl.split("fn rock_takes_bedrock(")).toHaveLength(2);
      // The lattice's octaves are the ground's own decoration, which a rock never draws.
      expect(spec.fragmentWgsl).not.toContain("decorate(body, key");
      expect(spec.name.endsWith("-bedrock")).toBe(true);
    }
  });

  it("bind the body's detail sets within WebGPU's 16 sampled textures and eight storage buffers a stage", () => {
    const [lit, resolve] = forms;
    for (const spec of forms) {
      expect((spec.textures ?? []).map((t) => t.name)).toContain(DECORATION_TEXTURE);
      expect((spec.textures ?? []).length).toBeLessThanOrEqual(16);
      expect(stageStorage(spec, "fragment")).toBeLessThanOrEqual(8);
      expect(stageStorage(spec, "vertex")).toBeLessThanOrEqual(8);
    }
    // The resolve at the limits, as the terrain's decorated resolve is.
    expect((resolve?.textures ?? []).length).toBe(16);
    expect(stageStorage(resolve ?? rockResolveMaterialSpec(true), "fragment")).toBe(8);
    expect((lit?.textures ?? []).length).toBeLessThan(16);
  });

  it("declare the rocks' table after the decoration's fields, in the uniforms' order", () => {
    for (const spec of forms) {
      const names = spec.uniforms.map((u) => u.name);
      const at = names.indexOf("decorationMaterials7");
      expect(names.slice(at + 1, at + 1 + ROCK_BEDROCK_UNIFORMS.length)).toEqual(
        ROCK_BEDROCK_UNIFORMS.map((u) => u.name),
      );
      const fields = [...spec.fragmentWgsl.matchAll(/^ {2}(\w+) : [\w<>]+,$/gmu)].map((m) => m[1]);
      const drawn = fields.filter((name) => name !== undefined && names.includes(name));
      expect(drawn.slice(drawn.indexOf("decorationMaterials7"))).toEqual(
        names.slice(names.indexOf("decorationMaterials7")),
      );
    }
  });
});

describe("the rocks' table", () => {
  it("gives each entry of the body's table the (Bedrock, entry) layer of its palette entry", () => {
    const arrays = rockBedrockUniformArrays();
    const layers = new Map([
      [`${String(BEDROCK_CLASS_CODE)}/5`, { layer: 3, hueAxis: [0.1, 0, -0.2] as const }],
      [`1/7`, { layer: 9, hueAxis: [0, 0, 0] as const }],
    ]);
    packRockBedrock(
      arrays,
      [
        { classCode: 1, entry: 5 },
        { classCode: 1, entry: 7 },
        { classCode: BEDROCK_CLASS_CODE, entry: 5 },
      ],
      (classCode, entry) => layers.get(`${String(classCode)}/${String(entry)}`) ?? null,
    );
    const column = (k: number): number[] =>
      Array.from(arrays.rockBedrock0.subarray(4 * k, 4 * k + 4));
    // Regolith of 5 takes Bedrock of 5's layer 3: w = code + 16 (layer + 1); xyz its hue (R, V, B).
    expect(column(0)).toEqual([
      expect.closeTo(-0.2, 6),
      0,
      expect.closeTo(0.1, 6),
      BEDROCK_CLASS_CODE + 16 * 4,
    ]);
    // Regolith of 7 has no Bedrock layer of 7, though Regolith of 7 has its own.
    expect(column(1)).toEqual([0, 0, 0, BEDROCK_CLASS_CODE]);
    expect(column(2)).toEqual(column(0));
    expect(column(3)).toEqual([0, 0, 0, 0]);
    expect(Array.from(arrays.rockBedrock1).every((x) => x === 0)).toBe(true);
  });
});
