import { describe, expect, it } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { defaultLayout } from "./defaultLayout";
import { dockviewLayout, keptLayout } from "./savedDockview";

/** A layout the dock wrote: the default, copy 2 of TEST PATTERN split below LIST TEST. */
function written(): ReturnType<ReturnType<typeof dockFixture>["api"]["toJSON"]> {
  const { api } = dockFixture();
  let next = 0;
  api.fromJSON(
    dockviewLayout(
      defaultLayout(["test-pattern", "list-test"], () => {
        next += 1;
        return `group-${String(next)}`;
      }),
    ),
  );
  api.addPanel({
    id: "test-pattern:2",
    component: "test-pattern",
    title: "TEST PATTERN 2",
    position: { referencePanel: "list-test", direction: "below" },
  });
  return api.toJSON();
}

describe("the kept form of Dockview's layout", () => {
  it("carries a layout through the kept form unchanged", () => {
    const layout = written();

    expect(dockviewLayout(keptLayout(layout))).toEqual(layout);
  });

  it("keeps only the members the file holds", () => {
    const layout = written();
    const extra = {
      ...layout,
      panels: Object.fromEntries(
        Object.entries(layout.panels).map(([id, panel]) => [id, { ...panel, minimumWidth: 480 }]),
      ),
      floatingGroups: [],
    };

    expect(keptLayout(extra)).toEqual(keptLayout(layout));
  });
});
