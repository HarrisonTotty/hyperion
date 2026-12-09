import { describe, expect, it } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { tabMenuItems } from "./tabMenu";

describe("tabMenuItems", () => {
  it("offers HIDE alone, which hides the tab's panel", () => {
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "list-test", component: "list-test", title: "LIST TEST" });

    const items = tabMenuItems({
      panel,
      group: panel.group,
      api,
      event: new MouseEvent("contextmenu"),
    });
    const [hide] = items;
    hide?.action?.();

    expect([items.length, hide?.label, api.getPanel("list-test")]).toEqual([1, "HIDE", undefined]);
  });
});
