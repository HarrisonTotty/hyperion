import { describe, expect, it, vi } from "vitest";

import { FakeAdapter, SWIFTSHADER_INFO } from "../../../test/fakeGpu";
import { FakeRenderEngine } from "../../../test/fakeRenderEngine";
import { EngineUnavailable } from "../../../view/engine/resilientEngine";
import type { FrameSubmission, RenderView } from "../../../view/engine/types";
import { gpuTestSceneOf } from "./gpuTestScene";

/** A fake engine on a fake SwiftShader device. */
async function engine(): Promise<FakeRenderEngine> {
  const adapter = new FakeAdapter({ info: SWIFTSHADER_INFO, features: [] });
  return new FakeRenderEngine(await adapter.requestDevice());
}

/** A view that keeps the frames it is given. */
function keepingView(name: string): RenderView & { readonly frames: FrameSubmission[] } {
  const frames: FrameSubmission[] = [];
  return {
    name,
    frames,
    resize: () => {},
    render: (frame) => {
      frames.push(frame);
    },
    readBack: () => Promise.resolve(new Uint8Array(0)),
    dispose: () => {},
  };
}

const FRAME = { nowMs: 1000, periodMs: 1000 / 60, sizePx: { widthPx: 640, heightPx: 400 } };

describe("GPU TEST's scene", () => {
  it("gives every copy one scene an engine", async () => {
    const [first, second] = [await engine(), await engine()];
    const materials = vi.spyOn(first, "createMaterial");
    const scene = gpuTestSceneOf(first);
    const [a, b] = [keepingView("gpu-test"), keepingView("gpu-test:2")];
    scene.draw(a, FRAME);
    gpuTestSceneOf(first).draw(b, FRAME);

    expect([
      gpuTestSceneOf(first) === scene,
      gpuTestSceneOf(second) === scene,
      materials.mock.calls.length,
      [a.frames.map((frame) => frame.label), b.frames.map((frame) => frame.label)],
      a.frames[0]?.draws.length,
      a.frames[0]?.postProcesses.map(({ postProcess }) => postProcess.name),
    ]).toEqual([true, false, 1, [["gpu-test"], ["gpu-test:2"]], 2, ["tone"]]);
  });

  it("remakes its meshes, materials and tone pass when the engine is restored", async () => {
    const restored = await engine();
    const meshes = vi.spyOn(restored, "createMesh");
    const materials = vi.spyOn(restored, "createMaterial");
    const tones = vi.spyOn(restored, "createPostProcess");
    const scene = gpuTestSceneOf(restored);
    const view = keepingView("gpu-test");
    scene.draw(view, FRAME);
    const before = [meshes.mock.calls.length, materials.mock.calls.length, tones.mock.calls.length];
    restored.raiseRestored();
    scene.draw(view, FRAME);

    expect([
      before,
      [meshes.mock.calls.length, materials.mock.calls.length, tones.mock.calls.length],
    ]).toEqual([
      // The ground and the marker; the flat material; the tone pass.
      [2, 1, 1],
      [4, 2, 2],
    ]);
  });

  it("skips a draw while the engine has no device, and draws once it has one", async () => {
    const lost = await engine();
    const materials = vi.spyOn(lost, "createMaterial").mockImplementationOnce(() => {
      throw new EngineUnavailable("createMaterial");
    });
    const view = keepingView("gpu-test");
    const scene = gpuTestSceneOf(lost);
    scene.draw(view, FRAME);
    const skipped = view.frames.length;
    scene.draw(view, FRAME);

    expect([skipped, view.frames.length, materials.mock.calls.length]).toEqual([0, 1, 2]);
  });
});
