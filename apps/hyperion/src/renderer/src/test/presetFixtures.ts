/**
 * Presets of the profile's own for the dock's tests (plan W06, W06.T3), made on Dockview's dock in
 * jsdom so that each is a layout Dockview itself wrote.
 */

import type { SavedPreset } from "../../../preload/api";
import { keptLayout } from "../dock/savedDockview";
import { dockFixture } from "./dockFixture";

/** `HELM`: `LIST TEST` beside `TEST PATTERN`, the default layout's two groups the other way round. */
export function helmPreset(): SavedPreset {
  const { api } = dockFixture();
  api.addPanel({ id: "list-test", component: "list-test", title: "LIST TEST" });
  api.addPanel({
    id: "test-pattern",
    component: "test-pattern",
    title: "TEST PATTERN",
    position: { direction: "right" },
  });
  return { name: "HELM", layout: { dockview: keptLayout(api.toJSON()), hiddenPlaces: {} } };
}
