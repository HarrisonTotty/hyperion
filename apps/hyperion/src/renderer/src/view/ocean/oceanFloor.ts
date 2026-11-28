/**
 * The sea's high-only work under the view's frame-rate floor (plan R11, R11.T8.c; R11's floor rule:
 * every high-only R11 item takes the floor's gate, and the glint is never shed).
 *
 * @remarks
 * While the floor stands stepped, the frame's step a lower setting than the frame's
 * (`PhotorealFrame.atmosphereSetting`, the floor's frame step, as the cloud volume reads it), the
 * near sea draws without refraction, so with no copy of the scene's colour, and the seas without
 * whitecaps, the shore's foam with them, since the foam's light is the whitecaps' (`shoreline.ts`).
 * The floor's middle air step (lane perf-air-mac) keeps that step the low setting's, its air's own
 * sizes the middle step's (`PhotorealFrame.atmosphereMiddle`, the air's step, not read here), so it
 * sheds the sea's work as the low step does: R11's floor rule sheds R11's optional work before the
 * floor steps anything else, as decoration and the ring's shadow are shed there (a lean,
 * 2026-11-28). The glint, the
 * shoreline's depth limit and fade, and the setting's Gerstner components stay, so that a step
 * moves no wave. A frame profile's levers (`--ocean`, the owner's Mac pair `ocean`) name either in
 * place of the floor's step and the setting's.
 */

import type { OceanLevers } from "../../../../preload/api";
import { type QualitySetting, SETTINGS } from "../quality/qualitySetting";

/** What of the sea's high-only work a frame draws. */
export interface OceanWork {
  /** Whether the near sea refracts the scene's colour beneath it (`OceanNearView.refraction`). */
  readonly refraction: boolean;
  /** Whether the seas draw their whitecaps and the shore's foam (`OceanDrawView.whitecaps`). */
  readonly whitecaps: boolean;
}

/**
 * The sea's high-only work a frame at `setting` draws: the setting's `oceanRefraction` and
 * `whitecaps` while the floor is calm (`atmosphereSetting` absent or `setting`), neither while it
 * stands stepped, and each lever `levers` names in place of both.
 */
export function oceanWorkOf(
  setting: QualitySetting,
  atmosphereSetting: QualitySetting | undefined,
  levers: OceanLevers | undefined,
): OceanWork {
  const own = SETTINGS[setting];
  const calm = (atmosphereSetting ?? setting) === setting;
  return {
    refraction: switchedOn(levers?.oceanRefraction) ?? (own.oceanRefraction && calm),
    whitecaps: switchedOn(levers?.oceanWhitecaps) ?? (own.whitecaps && calm),
  };
}

/** A lever's `on` or `off` as a boolean, or `undefined` where it is not named. */
function switchedOn(lever: "on" | "off" | undefined): boolean | undefined {
  return lever === undefined ? undefined : lever === "on";
}
