/**
 * The lean forms' checks' frames on the screen path (perf-bodies-pass-3; plan R07,
 * `GeometrySettings.figureShading` `screen`): a plan's figures rasterised into figure IDs on the
 * scene's depth and resolved, then its discs, as the photorealistic frame draws them, once the
 * renderer's screen pipelines are prepared, and the resolves wanted where any are.
 */

import type { BodyFramePlan, LitBodyRenderer } from "../view/bodies/draw";
import {
  NEAR_PLANE_M,
  perspectiveReversedInfinite,
  type ProjectionCamera,
  type Viewport,
  viewRotation4,
} from "../view/camera/projection";
import { VisibilityBuffer } from "../view/clusters/visibility";
import type { DrawItem, RenderEngine } from "../view/engine/types";
import { PHOTOREAL_PASS_LABELS } from "../view/photoreal/passes";
import { createSceneTarget } from "../view/photoreal/sceneTarget";
import { pause } from "./harness";

/** The longest a frame waits for its screen pipelines, in rounds of {@link ROUND_MS}. */
const ROUNDS = 600;
const ROUND_MS = 50;

/** A frame on the screen path, read back, and the materials its figures were resolved by. */
export interface ScreenFrame {
  readonly colour: ArrayBuffer;
  readonly depth: ArrayBuffer;
  readonly resolves: ReadonlyArray<string>;
  /** Whether its screen pipelines were prepared, and the resolves wanted, in time. */
  readonly prepared: boolean;
}

/**
 * A plan drawn on the screen path into a scene target, as the photorealistic frame draws it: the
 * target cleared, the figures' raster into figure IDs on its depth, their resolve, then the discs;
 * its colour and depth read back. It waits first for the renderer's screen pipelines, which
 * compile off the frame, and where `wanted` is given until every resolve is one of its names: a lean
 * form's, which stands in once prepared.
 */
export async function drawScreenFrame(
  engine: RenderEngine,
  renderer: LitBodyRenderer,
  plan: BodyFramePlan,
  camera: ProjectionCamera,
  viewport: Viewport,
  wanted: ReadonlySet<string> | null,
): Promise<ScreenFrame> {
  const target = createSceneTarget(engine, "smoke lean screen", viewport);
  const ids = new VisibilityBuffer(engine, "smoke lean screen", target, viewport);
  try {
    let resolves: DrawItem[] | null = null;
    let prepared = false;
    for (let round = 0; round < ROUNDS && !prepared; round += 1) {
      if (renderer.screenReady(plan)) {
        resolves = renderer.figureResolveDraws(plan, ids.ids);
        prepared = wanted === null || resolves.every((draw) => wanted.has(draw.material.name));
      }
      if (!prepared) {
        // Its pipelines compile off the frame, as the renderer's wait for them.
        // oxlint-disable-next-line no-await-in-loop
        await pause(ROUND_MS);
      }
    }
    resolves ??= renderer.figureResolveDraws(plan, ids.ids);
    const viewRotation = viewRotation4(camera.orientation);
    const projection = perspectiveReversedInfinite(
      camera.fovXRad,
      viewport.widthPx / viewport.heightPx,
      NEAR_PLANE_M,
    );
    const frame = { viewRotation, projection, postProcesses: [] };
    // Cleared as the forward frame's bodies pass clears it, which draws first.
    target.render({ ...frame, label: PHOTOREAL_PASS_LABELS.bodies, draws: [] });
    ids.target.render({
      ...frame,
      label: PHOTOREAL_PASS_LABELS.figureIds,
      draws: renderer.meshDraws(plan, "ids"),
    });
    target.render({
      ...frame,
      label: PHOTOREAL_PASS_LABELS.figureResolve,
      draws: resolves,
      colourLoad: "load",
    });
    target.render({
      ...frame,
      label: PHOTOREAL_PASS_LABELS.discs,
      draws: renderer.draws(plan),
      colourLoad: "load",
    });
    const [colour, depth] = await Promise.all([
      engine.readTexture(target.colour),
      engine.readTexture(target.depth ?? target.colour),
    ]);
    return { colour, depth, resolves: resolves.map((draw) => draw.material.name), prepared };
  } finally {
    ids.dispose();
    target.dispose();
  }
}
