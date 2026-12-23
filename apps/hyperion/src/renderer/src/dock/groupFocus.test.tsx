import type { IDockviewPanel } from "dockview-react";
import { describe, expect, it } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { renderOverlayOf } from "../test/renderOverlay";
import { focusedGroupIn, groupHolds } from "./groupFocus";

/** A dock of two groups, `A` and `B`, `B` rendered `"always"`, as a GPU panel is. */
function twoGroups(): {
  readonly api: ReturnType<typeof dockFixture>["api"];
  readonly a: IDockviewPanel;
  readonly b: IDockviewPanel;
} {
  const { api } = dockFixture();
  const a = api.addPanel({ id: "a", component: "test-pattern", title: "A" });
  const b = api.addPanel({
    id: "b",
    component: "test-pattern",
    title: "B",
    renderer: "always",
    position: { referencePanel: a, direction: "right" },
  });
  return { api, a, b };
}

describe("the group holding a node (plan W07, the validation of stack 3)", () => {
  it("finds the group whose tab or content holds the focus", () => {
    const { api, a } = twoGroups();
    const tab = a.group.element.querySelector<HTMLElement>('[role="tab"]');
    tab?.focus();

    expect(focusedGroupIn(api, document)).toBe(a.group);
  });

  it("finds the group of a panel rendered always, its content beside the grid", () => {
    const { api, b } = twoGroups();
    const overlay = renderOverlayOf(b);
    const inside = document.createElement("button");
    b.view.content.element.append(inside);
    // A click in content with no focusable element of its own focuses Dockview's overlay.
    overlay.focus();
    const atOverlay = focusedGroupIn(api, document);
    inside.focus();

    expect([b.group.element.contains(overlay), atOverlay, focusedGroupIn(api, document)]).toEqual([
      false,
      b.group,
      b.group,
    ]);
  });

  it("finds none where no group holds the focus", () => {
    const { api } = twoGroups();
    const outside = document.createElement("button");
    document.body.append(outside);
    outside.focus();

    expect(focusedGroupIn(api, document)).toBeUndefined();
    outside.remove();
  });

  it("holds a node of its panel's overlay, and no other group's", () => {
    const { a, b } = twoGroups();
    const overlay = renderOverlayOf(b);

    expect([groupHolds(b.group, overlay), groupHolds(a.group, overlay)]).toEqual([true, false]);
  });
});
