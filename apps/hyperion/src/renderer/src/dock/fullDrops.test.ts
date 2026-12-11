import type { DockviewApi, DockviewGroupPanel } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import {
  type DragTransfer,
  type DropEvent,
  type DropSource,
  dockviewLiveRegion,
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

function dropEvent(
  kind: DropEvent["kind"],
  position: DropEvent["position"],
  group: DockviewGroupPanel | undefined,
  data: DragTransfer | undefined,
): FakeDropEvent {
  let prevented = false;
  return {
    kind,
    position,
    group,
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

describe("a full group's drops (plan W07, W07.T2.b)", () => {
  it("refuses a full group's strip and centre", () => {
    const { api, overlay } = refusing();
    const target = groupOf(api, "b");
    const onTab = dropEvent("tab", "center", target, dragOf(api, "a"));
    const onCentre = dropEvent("content", "center", target, dragOf(api, "a"));
    overlay(onTab);
    overlay(onCentre);

    expect([onTab.prevented(), onCentre.prevented()]).toEqual([true, true]);
  });

  it("refuses a drop on its header's empty space", () => {
    const { api, overlay, drop } = refusing();
    const target = groupOf(api, "b");
    const over = dropEvent("header_space", "center", target, dragOf(api, "a"));
    // The drop itself arrives as a tab at the strip's end (`tabsContainer.ts`).
    const landed = dropEvent("tab", "center", target, dragOf(api, "a"));
    overlay(over);
    drop(landed);

    expect([over.prevented(), landed.prevented()]).toEqual([true, true]);
  });

  it("takes a drop on its edge", () => {
    const { api, overlay, drop } = refusing();
    const target = groupOf(api, "b");
    const over = dropEvent("content", "left", target, dragOf(api, "a"));
    const landed = dropEvent("content", "left", target, dragOf(api, "a"));
    const onLayoutEdge = dropEvent("edge", "right", undefined, dragOf(api, "a"));
    overlay(over);
    drop(landed);
    drop(onLayoutEdge);

    expect([over.prevented(), landed.prevented(), onLayoutEdge.prevented()]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("takes a reorder within it", () => {
    const { api, overlay, drop } = refusing();
    const target = groupOf(api, "b");
    const over = dropEvent("tab", "center", target, dragOf(api, "b"));
    const landed = dropEvent("tab", "center", target, dragOf(api, "b"));
    overlay(over);
    drop(landed);

    expect([over.prevented(), landed.prevented()]).toEqual([false, false]);
  });

  it("refuses the drop as well as the overlay", () => {
    const { api, drop } = refusing();
    const target = groupOf(api, "b");
    const onTab = dropEvent("tab", "center", target, dragOf(api, "a"));
    const onCentre = dropEvent("content", "center", target, dragOf(api, "a"));
    drop(onTab);
    drop(onCentre);

    expect([onTab.prevented(), onCentre.prevented()]).toEqual([true, true]);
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
    const header = target.model.tabsListElement.closest<HTMLElement>(
      ".dv-tabs-and-actions-container",
    );
    if (header === null) {
      throw new Error("a group's strip stands in its header row");
    }
    vi.spyOn(header, "getBoundingClientRect").mockReturnValue(new DOMRect(600, 0, 600, 32));
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));
    const reason = document.querySelector<HTMLElement>(".dock-drop-refusal");

    expect([
      reason?.textContent,
      reason?.style.left,
      reason?.style.top,
      reason?.style.width,
      reason?.style.height,
    ]).toEqual([TAB_STRIP_FULL, "600px", "0px", "600px", "32px"]);
  });

  it.each([
    [
      "leaves the group",
      (target: DockviewGroupPanel): void => {
        target.element.dispatchEvent(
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
  ])("takes the reason away when the drag leaves or ends: %s", (_case, end) => {
    const { api, overlay } = refusing();
    const target = groupOf(api, "b");
    overlay(dropEvent("content", "center", target, dragOf(api, "a")));
    const shown = document.querySelector(".dock-drop-refusal") !== null;
    end(target);

    expect([shown, document.querySelector(".dock-drop-refusal")]).toEqual([true, null]);
  });

  it("announces a refused drop once a drag", () => {
    const { api, overlay, drop, dragStarts, announce } = refusing();
    const target = groupOf(api, "b");
    dragStarts();
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));
    overlay(dropEvent("content", "center", target, dragOf(api, "a")));
    drop(dropEvent("tab", "center", target, dragOf(api, "a")));
    const firstDrag = announce.mock.calls.length;
    dragStarts();
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));

    expect([firstDrag, announce.mock.calls]).toEqual([1, [[TAB_STRIP_FULL], [TAB_STRIP_FULL]]]);
  });

  it("reads a drag in a second window's group", async () => {
    const { opened } = popoutWindows();
    const { api, overlay, full } = refusing();
    const popout = await poppedOut(api, groupOf(api, "b"), opened);
    const target = groupOf(api, "b");
    full.add(target.id);
    overlay(dropEvent("tab", "center", target, dragOf(api, "a")));

    expect([
      popout.second.document.querySelector(".dock-drop-refusal")?.textContent,
      document.querySelector(".dock-drop-refusal"),
    ]).toEqual([TAB_STRIP_FULL, null]);
  });
});

describe("the refusal's announcer until W07.T1's", () => {
  it("speaks in Dockview's polite live region of the main document", () => {
    const { api } = dockFixture();
    const region = document.querySelector(".dv-live-region");
    dockviewLiveRegion(api, document).announce(TAB_STRIP_FULL);

    expect(region?.textContent).toBe(TAB_STRIP_FULL);
  });
});
