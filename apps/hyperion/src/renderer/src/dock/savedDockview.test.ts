import { describe, expect, it } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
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

describe("the kept form's popouts (plan W03, W03.T6)", () => {
  it("carries a popout of one group and a split popout through the kept form, each on the popout page", async () => {
    const { opened } = popoutWindows();
    const { api } = dockFixture();
    api.fromJSON(written());
    const list = api.getPanel("list-test");
    const pattern = api.getPanel("test-pattern");
    const copy = api.getPanel("test-pattern:2");
    if (list === undefined || pattern === undefined || copy === undefined) {
      throw new Error("the written layout holds its three panels");
    }
    // TEST PATTERN's group whole, then LIST TEST's, copy 2 split to its right in that popout.
    await poppedOut(api, pattern.group, opened);
    await poppedOut(api, list.group, opened);
    copy.api.moveTo({ group: list.group, position: "right" });
    const layout = api.toJSON();

    expect(dockviewLayout(keptLayout(layout))).toEqual(layout);
  });

  it("keeps no page a layout names", () => {
    const layout = {
      ...written(),
      popoutGroups: [
        {
          data: { id: "group-9", views: ["test-pattern"], activeView: "test-pattern" },
          position: null,
          url: "https://example.com/",
        },
      ],
    };

    expect(dockviewLayout(keptLayout(layout)).popoutGroups?.map(({ url }) => url)).toEqual([
      "/popout.html",
    ]);
  });
});
