import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { screen, within } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { renderOverlayOf } from "../test/renderOverlay";
import {
  type DragTransfer,
  type DropEvent,
  type DropSource,
  refuseFullDrops,
  TAB_STRIP_FULL,
} from "./fullDrops";

/** An event source the test fires, as Dockview's emitters are. */
function emitter<E>(): {
  readonly event: (listener: (event: E) => void) => { dispose(): void };
  readonly fire: (event: E) => void;
} {
  const listeners = new Set<(event: E) => void>();
  return {
    event: (listener) => {
      listeners.add(listener);
      return {
        dispose: () => {
          listeners.delete(listener);
        },
      };
    },
    fire: (event) => {
      for (const listener of listeners) {
        listener(event);
      }
    },
  };
}

/** A fake Dockview event, and whether it was prevented. */
interface FakeDropEvent extends DropEvent {
  readonly prevented: () => boolean;
}

/** A fake Dockview event of `kind` at `position` over `group`, its pointer over `target`. */
function dropEvent(
  kind: DropEvent["kind"],
  position: DropEvent["position"],
  group: DockviewGroupPanel | undefined,
  data: DragTransfer | undefined,
  target: EventTarget | null = null,
): FakeDropEvent {
  let prevented = false;
  return {
    kind,
    position,
    group,
    nativeEvent: { target },
    getData: () => data,
    preventDefault: () => {
      prevented = true;
    },
    prevented: () => prevented,
  };
}

/** The group a panel stands in. */
function groupOf(api: DockviewApi, panel: string): DockviewGroupPanel {
  const found = api.getPanel(panel)?.group;
  if (found === undefined) {
    throw new Error(`the dock shows ${panel}`);
  }
  return found;
}

/**
 * A dock of `A` beside `B`, the refusal installed over fake drag and drop events, `B`'s strip full
 * for any tab, and every title the strips were asked about.
 */
function refusing(): {
  readonly api: DockviewApi;
  readonly overlay: (event: DropEvent) => void;
  readonly drop: (event: DropEvent) => void;
  readonly dragStarts: () => void;
  readonly announce: ReturnType<typeof vi.fn<(text: string) => void>>;
  readonly asked: Array<ReadonlyArray<string>>;
  readonly full: Set<string>;
} {
  const { api } = dockFixture();
  const a = api.addPanel({ id: "a", component: "test-pattern", title: "A" });
  api.addPanel({
    id: "b",
    component: "test-pattern",
    title: "B",
    position: { referencePanel: a, direction: "right" },
  });
  const overlays = emitter<DropEvent>();
  const drops = emitter<DropEvent>();
  const panelDrags = emitter<undefined>();
  const groupDrags = emitter<undefined>();
  const source: DropSource = {
    id: api.id,
    onWillShowOverlay: overlays.event,
    onWillDrop: drops.event,
    onWillDragPanel: (listener) => panelDrags.event(listener),
    onWillDragGroup: (listener) => groupDrags.event(listener),
    getPanel: (id) => api.getPanel(id),
    get groups() {
      return api.groups;
    },
  };
  const full = new Set([groupOf(api, "b").id]);
  const asked: Array<ReadonlyArray<string>> = [];
  const announce = vi.fn<(text: string) => void>();
  const stop = refuseFullDrops(
    source,
    {
      full: (group, adding) => {
        asked.push(adding);
        return full.has(group.id);
      },
    },
    { announce },
  );
  onTestFinished(stop);
  return {
    api,
    overlay: overlays.fire,
    drop: drops.fire,
    dragStarts: () => {
      panelDrags.fire(undefined);
    },
    announce,
    asked,
    full,
  };
}

/** A drag of `panel` from the group it stands in, as Dockview's payload carries it. */
function dragOf(api: DockviewApi, panel: string): DragTransfer {
  return { viewId: api.id, groupId: groupOf(api, panel).id, panelId: panel };
}

/** The refusal's words as they stand, found by their state, or none. */
function refusalShown(): HTMLElement | null {
  return screen.queryByText("TAB STRIP FULL:");
}

/** Which of a refusing dock's events a case fires. */
type Fired = "overlay" | "drop";

/** Fires `event` as `fired`, an overlay about to show or a drop about to land. */
function fire(dock: ReturnType<typeof refusing>, fired: Fired, event: DropEvent): void {
  if (fired === "overlay") {
    dock.overlay(event);
  } else {
    dock.drop(event);
  }
}

describe("a full group's drops (plan W07, W07.T2.b)", () => {
  it.each([
    ["the strip", "tab", "center"],
    ["the centre", "content", "center"],
  ] as const)("refuses a full group's strip and centre: %s", (_case, kind, position) => {
    const { api, overlay } = refusing();
    const over = dropEvent(kind, position, groupOf(api, "b"), dragOf(api, "a"));
    overlay(over);

    expect(over.prevented()).toBe(true);
  });

  it.each([
    ["the overlay over it", "overlay", "header_space"],
    // The drop itself arrives as a tab at the strip's end (`tabsContainer.ts`).
    ["the drop, as a tab at the end", "drop", "tab"],
  ] as const)("refuses a drop on its header's empty space: %s", (_case, fired, kind) => {
    const dock = refusing();
    const event = dropEvent(kind, "center", groupOf(dock.api, "b"), dragOf(dock.api, "a"));
    fire(dock, fired, event);

    expect(event.prevented()).toBe(true);
  });

  it.each(["overlay", "drop"] as const)("takes a drop on its edge: the %s", (fired) => {
    const dock = refusing();
    const event = dropEvent("content", "left", groupOf(dock.api, "b"), dragOf(dock.api, "a"));
    fire(dock, fired, event);

    expect(event.prevented()).toBe(false);
  });

  it("takes a drop on the dock's own edge away from a strip", () => {
    const { api, drop } = refusing();
    const content = groupOf(api, "b").element.querySelector(".dv-content-container");
    const onEdge = dropEvent("edge", "right", undefined, dragOf(api, "a"), content);
    drop(onEdge);

    expect(onEdge.prevented()).toBe(false);
  });

  it("refuses a drop on the dock's own edge where it stands over a full strip", () => {
    const { api, overlay } = refusing();
    // Dockview's root target, which hears every drag first in the capture phase, takes the band
    // along the dock's top edge, over the top row's strips.
    const tab = groupOf(api, "b").model.tabsListElement.querySelector(".dv-tab");
    const onEdge = dropEvent("edge", "top", undefined, dragOf(api, "a"), tab);
    overlay(onEdge);

    expect(onEdge.prevented()).toBe(true);
  });

  it.each(["overlay", "drop"] as const)("takes a reorder within it: the %s", (fired) => {
    const dock = refusing();
    const event = dropEvent("tab", "center", groupOf(dock.api, "b"), dragOf(dock.api, "b"));
    fire(dock, fired, event);

    expect(event.prevented()).toBe(false);
  });

  it("takes a drag of another dock's", () => {
    const { api, overlay } = refusing();
    // Its panel and group IDs as this dock's own, so that only the dock it comes from tells it.
    const elsewhere = { ...dragOf(api, "a"), viewId: "another dock" };
    const over = dropEvent("tab", "center", groupOf(api, "b"), elsewhere);
    overlay(over);

    expect(over.prevented()).toBe(false);
  });

  it.each([
    ["on the strip", "tab", "center"],
    ["in the centre", "content", "center"],
  ] as const)("refuses the drop as well as the overlay: %s", (_case, kind, position) => {
    const { api, drop } = refusing();
    const landed = dropEvent(kind, position, groupOf(api, "b"), dragOf(api, "a"));
    drop(landed);

    expect(landed.prevented()).toBe(true);
  });

  it("asks the strips with every title of a dragged group", () => {
    const { api, overlay, asked } = refusing();
    const source = groupOf(api, "a");
    api.addPanel({
      id: "a2",
      component: "test-pattern",
      title: "A 2",
      position: { referenceGroup: source },
    });
    overlay(
      dropEvent("tab", "center", groupOf(api, "b"), {
        viewId: api.id,
        groupId: source.id,
        panelId: null,
      }),
    );

    expect(asked).toEqual([["A", "A 2"]]);
  });

  it("shows the refusal's reason over the full group", () => {
    const { api, overlay } = refusing();
    const target = groupOf(api, "b");
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));

    expect(screen.getByText("TAB STRIP FULL:").parentElement?.textContent).toBe(TAB_STRIP_FULL);
  });

  it("stands over the strip's tabs and empty space, from the row's top down", () => {
    const { api, overlay } = refusing();
    const target = groupOf(api, "b");
    const header = target.model.tabsListElement.closest(".dv-tabs-and-actions-container");
    const space = header?.querySelector(":scope > .dv-void-container") ?? null;
    if (header === null || space === null) {
      throw new Error("a group's strip stands in its header row, beside its empty space");
    }
    vi.spyOn(header, "getBoundingClientRect").mockReturnValue(new DOMRect(600, 0, 600, 32));
    vi.spyOn(target.model.tabsListElement, "getBoundingClientRect").mockReturnValue(
      new DOMRect(600, 0, 200, 32),
    );
    vi.spyOn(space, "getBoundingClientRect").mockReturnValue(new DOMRect(800, 0, 300, 32));
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));
    const style = screen
      .getByText("TAB STRIP FULL:")
      .closest<HTMLElement>(".dock-drop-refusal")?.style;

    expect([style?.left, style?.top, style?.width, style?.minHeight, style?.height]).toEqual([
      "600px",
      "0px",
      "500px",
      "32px",
      "",
    ]);
  });

  it("sets its state tracked and its sentence untracked, as a status", () => {
    const { api, overlay } = refusing();
    overlay(dropEvent("tab", "center", groupOf(api, "b"), dragOf(api, "a")));

    expect([
      screen.getByText("TAB STRIP FULL:").className,
      screen.getByText("drop on an edge to split the group").className,
    ]).toEqual(["status-text__state", "status-text__sentence"]);
  });

  it.each([
    [
      "leaves the group",
      (dock: ReturnType<typeof refusing>): void => {
        groupOf(dock.api, "b").element.dispatchEvent(
          new MouseEvent("dragleave", { bubbles: true, relatedTarget: document.body }),
        );
      },
    ],
    [
      "ends",
      (): void => {
        document.dispatchEvent(new Event("dragend"));
      },
    ],
    [
      "is dropped",
      (): void => {
        document.body.dispatchEvent(new Event("drop", { bubbles: true }));
      },
    ],
    [
      "moves where it is taken",
      (dock: ReturnType<typeof refusing>): void => {
        dock.overlay(dropEvent("content", "left", groupOf(dock.api, "b"), dragOf(dock.api, "a")));
      },
    ],
  ])("takes the reason away when the drag leaves or ends: it %s", (_case, end) => {
    const dock = refusing();
    dock.overlay(dropEvent("content", "center", groupOf(dock.api, "b"), dragOf(dock.api, "a")));
    end(dock);

    expect(refusalShown()).toBeNull();
  });

  it("keeps the reason as the drag goes into a panel rendered always, beside the grid", () => {
    const dock = refusing();
    const b = dock.api.getPanel("b");
    if (b === undefined) {
      throw new Error("the dock shows B");
    }
    // As a GPU panel renders, its content in Dockview's overlay, whose drags its group's target hears.
    b.api.setRenderer("always");
    dock.overlay(dropEvent("content", "center", groupOf(dock.api, "b"), dragOf(dock.api, "a")));
    groupOf(dock.api, "b").element.dispatchEvent(
      new MouseEvent("dragleave", { bubbles: true, relatedTarget: renderOverlayOf(b) }),
    );

    expect(screen.getByText("TAB STRIP FULL:").parentElement?.textContent).toBe(TAB_STRIP_FULL);
  });

  it("announces a refused drop once a drag", () => {
    const { api, overlay, drop, dragStarts, announce } = refusing();
    const target = groupOf(api, "b");
    dragStarts();
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));
    overlay(dropEvent("content", "center", target, dragOf(api, "a")));
    drop(dropEvent("tab", "center", target, dragOf(api, "a")));
    dragStarts();
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));

    expect(announce.mock.calls).toEqual([[TAB_STRIP_FULL], [TAB_STRIP_FULL]]);
  });

  it("reads a drag in a second window's group", async () => {
    const { opened } = popoutWindows();
    const { api, overlay, full } = refusing();
    const popout = await poppedOut(api, groupOf(api, "b"), opened);
    const target = groupOf(api, "b");
    full.add(target.id);
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));

    expect([
      within(popout.second.document.body).getByText("TAB STRIP FULL:").textContent,
      refusalShown(),
    ]).toEqual(["TAB STRIP FULL:", null]);
  });
});
