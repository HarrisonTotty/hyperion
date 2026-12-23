/**
 * Which root a window's page renders (plan W01, Design note 13), chosen from what the preload
 * hands it, so that `main.tsx` roots by it and the choice is tested apart from the page.
 */

import type { HyperionApi, PerfApi, SpikeApi } from "../../preload/api";

/**
 * A window's root: a perf run's scene, a descent spike, the main window's surface (`MainWindow`) or
 * the development console's (`App`).
 */
export type SurfaceRoot =
  | { readonly kind: "perf"; readonly perf: PerfApi }
  | { readonly kind: "spike"; readonly spike: SpikeApi }
  | { readonly kind: "main-window" }
  | { readonly kind: "app" };

/**
 * The root `api` asks for, in `main.tsx`'s order: a `--perf-run` launch's scene, then a
 * `--descent-spike` launch's spike, before either surface; then `MainWindow` for the `main`
 * surface, and `App` for any other.
 */
export function surfaceRoot(api: Pick<HyperionApi, "perf" | "spike" | "surface">): SurfaceRoot {
  if (api.perf !== undefined) {
    return { kind: "perf", perf: api.perf };
  }
  if (api.spike !== undefined) {
    return { kind: "spike", spike: api.spike };
  }
  let root: SurfaceRoot;
  switch (api.surface) {
    case "main":
      root = { kind: "main-window" };
      break;
    case "dev-console":
      root = { kind: "app" };
      break;
  }
  return root;
}
