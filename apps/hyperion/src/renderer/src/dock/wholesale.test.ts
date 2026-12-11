import type { DockviewApi } from "dockview-react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { DockviewLayoutJson, SavedPreset } from "../../../preload/api";
import { dockFixture } from "../test/dockFixture";
import { fakeDock } from "../test/fakeDock";
import { nthPopout, poppedOut, popoutWindows } from "../test/popoutWindows";
import { helmPreset } from "../test/presetFixtures";
import { sameArrangement } from "./arrangement";
import { DockController } from "./dockController";
import { PanelStates } from "./panelState";
import { keptLayout } from "./savedDockview";
import { createViewLock, type ViewLock } from "./viewLock";
import { createWholesale, type WholesaleOutcome, type WholesaleTarget } from "./wholesale";

/** A promise and its resolution, for a `popoutRestorationPromise` the test settles. */
function deferred(): { readonly promise: Promise<void>; readonly resolve: () => void } {
  let settle: (() => void) | null = null;
  const promise = new Promise<void>((resolve) => {
    settle = resolve;
  });
  return {
    promise,
    resolve: () => {
      settle?.();
    },
  };
}

/**
 * A `popoutRestorationPromise` the test settles, which tells the test once a change waits on it:
 * a change starts a microtask after it is asked.
 */
function heldRestoration(): {
  readonly restoration: Pick<DockviewApi, "popoutRestorationPromise">;
  readonly waiting: Promise<void>;
  readonly resolve: () => void;
} {
  const held = deferred();
  const asked = deferred();
  return {
    restoration: {
      get popoutRestorationPromise(): Promise<void> {
        asked.resolve();
        return held.promise;
      },
    },
    waiting: asked.promise,
    resolve: held.resolve,
  };
}

/** The main grid's groups in reading order, each its panels in tab order. */
function columns(api: DockviewApi): ReadonlyArray<ReadonlyArray<string>> {
  const groups: Array<ReadonlyArray<string>> = [];
  const visit = (node: DockviewLayoutJson["grid"]["root"]["data"][number]): void => {
    if (node.type === "leaf") {
      groups.push(node.data.views);
    } else {
      node.data.forEach(visit);
    }
  };
  keptLayout(api.toJSON()).grid.root.data.forEach(visit);
  return groups;
}

/** The `HELM` preset's main grid, as {@link columns} reads it. */
const HELM_COLUMNS = [["list-test"], ["test-pattern"]];

/** The default layout's main grid. */
const DEFAULT_COLUMNS = [["test-pattern"], ["list-test"]];

/**
 * A development build's dock on the default layout, `HELM` among the profile's presets, with its
 * wholesale change over `restoration`, the real dock's `popoutRestorationPromise` unless given.
 */
function wholesaleDock(
  options: {
    readonly restoration?: Pick<DockviewApi, "popoutRestorationPromise">;
    readonly lock?: ViewLock;
    readonly presets?: ReadonlyArray<SavedPreset>;
  } = {},
): {
  readonly api: DockviewApi;
  readonly controller: DockController;
  readonly bridge: ReturnType<typeof fakeDock>;
  readonly apply: (target: WholesaleTarget) => Promise<WholesaleOutcome>;
} {
  const { api } = dockFixture();
  const bridge = fakeDock();
  const controller = new DockController(api, {
    developmentBuild: true,
    remPx: () => 16,
    newGroupId: () => crypto.randomUUID(),
    states: new PanelStates(),
    bridge: bridge.api,
    ...(options.lock === undefined ? {} : { lock: options.lock }),
  });
  onTestFinished(() => {
    controller.dispose();
  });
  controller.restore(controller.defaultSaved());
  controller.setPresets(options.presets ?? [helmPreset()]);
  return {
    api,
    controller,
    bridge,
    apply: createWholesale(controller, options.restoration ?? api),
  };
}

/**
 * `HELM` with `LIST TEST`'s group 100 px of the fixture's 1,200, under its 16 rem minimum (256 px
 * at 16 px to the rem), which moves the split as it loads.
 */
function squeezedHelm(): SavedPreset {
  const helm = helmPreset();
  const { grid } = helm.layout.dockview;
  const [left, right] = grid.root.data;
  if (left === undefined || right === undefined) {
    throw new Error("HELM holds two groups side by side");
  }
  return {
    ...helm,
    layout: {
      ...helm.layout,
      dockview: {
        ...helm.layout.dockview,
        grid: {
          ...grid,
          root: {
            ...grid.root,
            data: [
              { ...left, size: 100 },
              { ...right, size: 1100 },
            ],
          },
        },
      },
    },
  };
}

/** The dock's main grid made custom: `LIST TEST` moved into `TEST PATTERN`'s group. */
function customise(api: DockviewApi): DockviewLayoutJson {
  const pattern = api.getPanel("test-pattern");
  if (pattern === undefined) {
    throw new Error("the default layout holds TEST PATTERN");
  }
  api.getPanel("list-test")?.api.moveTo({ group: pattern.group });
  return keptLayout(api.toJSON());
}

describe("the wholesale change (plan W06, W06.T3)", () => {
  it("keeps the layout it replaces as the previous layout", async () => {
    const { api, controller, apply } = wholesaleDock();
    const custom = customise(api);
    await Promise.resolve();
    await apply({ kind: "preset", name: "HELM" });
    const previous = controller.previous;

    expect([
      previous === null ? null : sameArrangement(previous.dockview, custom),
      previous?.activePreset,
    ]).toEqual([true, null]);
  });

  it("keeps one previous layout, not two", async () => {
    const { controller, apply } = wholesaleDock();
    await apply({ kind: "preset", name: "HELM" });
    await apply({ kind: "reset" });

    expect([controller.previous?.activePreset, Object.keys(controller.previous ?? {})]).toEqual([
      "HELM",
      ["version", "dockview", "hiddenPlaces", "activePreset", "locked", "basePreset"],
    ]);
  });

  it("waits for the popouts to open before it snapshots", async () => {
    const restoring = heldRestoration();
    const { api, controller, apply } = wholesaleDock({ restoration: restoring.restoration });
    const applied = apply({ kind: "preset", name: "HELM" });
    await restoring.waiting;
    // Changed while the change waits on the popouts: its snapshot, taken after, holds the change.
    const custom = customise(api);
    restoring.resolve();
    await applied;
    const previous = controller.previous;

    expect(previous === null ? null : sameArrangement(previous.dockview, custom)).toBe(true);
  });

  it("opens a re-applied preset's popouts under new names", async () => {
    // A preset whose LIST TEST stands in a popout of its own.
    const { opened } = popoutWindows();
    const source = dockFixture();
    source.api.addPanel({ id: "test-pattern", component: "test-pattern" });
    const list = source.api.addPanel({
      id: "list-test",
      component: "list-test",
      position: { direction: "right" },
    });
    await poppedOut(source.api, list.group, opened);
    const lookout: SavedPreset = {
      name: "LOOKOUT",
      layout: { dockview: keptLayout(source.api.toJSON()), hiddenPlaces: {} },
    };
    const { apply } = wholesaleDock({ presets: [lookout] });
    vi.useFakeTimers();
    /** Applies LOOKOUT, its popout opening as the `turn`th window, and answers that window's name. */
    const applied = async (turn: number): Promise<string> => {
      const change = apply({ kind: "preset", name: "LOOKOUT" });
      await vi.advanceTimersByTimeAsync(0);
      const popout = nthPopout(opened, turn);
      popout.second.window.dispatchEvent(new Event("load"));
      await vi.advanceTimersByTimeAsync(0);
      await change;
      return popout.name;
    };
    const names = [await applied(1), await applied(2)];
    vi.useRealTimers();

    expect(new Set([nthPopout(opened, 0).name, ...names]).size).toBe(3);
  });

  it("keeps the previous layout when the target has the current arrangement", async () => {
    const { api, controller, apply } = wholesaleDock();
    const custom = customise(api);
    await Promise.resolve();
    await apply({ kind: "reset" });
    // Reset again, from the default arrangement: the custom layout stays the one to go back to.
    await apply({ kind: "reset" });
    const previous = controller.previous;

    expect(previous === null ? null : sameArrangement(previous.dockview, custom)).toBe(true);
  });

  it("restores the snapshot when the target is refused", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { api, controller, apply } = wholesaleDock();
    customise(api);
    await Promise.resolve();
    const custom = columns(api);
    // Dockview's own check refuses the target, which main's parser passed (Design note 6).
    const fromJSON = api.fromJSON.bind(api);
    vi.spyOn(api, "fromJSON")
      .mockImplementationOnce(() => {
        throw new Error("dockview: a check of its own");
      })
      .mockImplementation(fromJSON);
    const outcome = await apply({ kind: "preset", name: "HELM" });

    expect([outcome, columns(api), controller.previous, controller.basePreset]).toEqual([
      { kind: "failed", reason: "the layout could not be built" },
      custom,
      null,
      "DEFAULT",
    ]);
  });

  it("keeps the client's lock", async () => {
    const lock = createViewLock(false);
    const { controller, apply } = wholesaleDock({ lock });
    await apply({ kind: "import", layout: { ...controller.saved(), locked: true } });

    expect([lock.get(), controller.saved().locked]).toEqual([false, false]);
  });

  it("refuses a change while the view is locked", async () => {
    const { api, apply } = wholesaleDock({ lock: createViewLock(true) });
    const outcome = await apply({ kind: "preset", name: "HELM" });

    expect([outcome, columns(api)]).toEqual([
      { kind: "failed", reason: "the view is locked" },
      DEFAULT_COLUMNS,
    ]);
  });

  it("refuses a preset it doesn't hold", async () => {
    const { apply } = wholesaleDock();

    expect(await apply({ kind: "preset", name: "NAVIGATION" })).toEqual({
      kind: "failed",
      reason: "no layout is named NAVIGATION",
    });
  });

  it("refuses a restore with no previous layout", async () => {
    const { apply } = wholesaleDock();

    expect(await apply({ kind: "restore-previous" })).toEqual({
      kind: "failed",
      reason: "there is no previous layout",
    });
  });

  it("bases the layout on the preset it applies", async () => {
    const { controller, apply } = wholesaleDock();
    await apply({ kind: "preset", name: "HELM" });
    const helm = controller.basePreset;
    await apply({ kind: "reset" });

    expect([helm, controller.basePreset]).toEqual(["HELM", "DEFAULT"]);
  });

  it("fails a change locked while it waited for the popouts", async () => {
    const restoring = heldRestoration();
    const { api, controller, apply } = wholesaleDock({ restoration: restoring.restoration });
    const applied = apply({ kind: "preset", name: "HELM" });
    await restoring.waiting;
    controller.run({ kind: "set-lock", locked: true });
    restoring.resolve();

    expect([await applied, columns(api)]).toEqual([
      { kind: "failed", reason: "the view is locked" },
      DEFAULT_COLUMNS,
    ]);
  });

  it("saves nothing once the dock has closed while a change waited", async () => {
    const restoring = heldRestoration();
    const { controller, bridge, apply } = wholesaleDock({ restoration: restoring.restoration });
    const applied = apply({ kind: "preset", name: "HELM" });
    await restoring.waiting;
    const savesBefore = bridge.saved.length;
    controller.dispose();
    restoring.resolve();

    expect([await applied, bridge.saved.length - savesBefore]).toEqual([
      { kind: "failed", reason: "the dock has closed" },
      0,
    ]);
  });

  it("rejects a change that throws, and runs the next", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { api, apply } = wholesaleDock();
    // Dockview refuses the target and the default after it: a broken invariant.
    const fromJSON = api.fromJSON.bind(api);
    const refusing = vi.spyOn(api, "fromJSON").mockImplementation(() => {
      throw new Error("dockview: a check of its own");
    });
    const broken = apply({ kind: "preset", name: "HELM" });
    await expect(broken).rejects.toThrow("Dockview refused the default layout");
    refusing.mockImplementation(fromJSON);

    expect(await apply({ kind: "preset", name: "HELM" })).toEqual({ kind: "applied" });
  });

  it("goes back on a second restore where both layouts carry one preset's name", async () => {
    const { api, controller, apply } = wholesaleDock();
    await apply({ kind: "preset", name: "HELM" });
    await apply({ kind: "restore-previous" });
    const custom = customise(api);
    await Promise.resolve();
    // As W06.T5's Save Layout As… HELM leaves it: the custom arrangement under HELM's name, HELM's
    // own layout the previous one, under the same name.
    controller.restore({ ...controller.saved(), activePreset: "HELM", basePreset: "HELM" });
    await apply({ kind: "restore-previous" });
    const back = columns(api);
    await apply({ kind: "restore-previous" });
    const previous = controller.previous;

    expect([
      back,
      sameArrangement(keptLayout(api.toJSON()), custom),
      previous === null ? null : sameArrangement(previous.dockview, custom),
    ]).toEqual([HELM_COLUMNS, true, false]);
  });

  it("keeps the previous layout on re-applying a preset whose split the panels' minimums move as it loads", async () => {
    const squeezed = squeezedHelm();
    const { api, controller, apply } = wholesaleDock({ presets: [squeezed] });
    const custom = customise(api);
    await Promise.resolve();
    await apply({ kind: "preset", name: "HELM" });
    // Read back, the split is more than a point off the stored one: only the name says it's HELM.
    const moved = !sameArrangement(squeezed.layout.dockview, controller.saved().dockview);
    await apply({ kind: "preset", name: "HELM" });
    const previous = controller.previous;

    expect([moved, previous === null ? null : sameArrangement(previous.dockview, custom)]).toEqual([
      true,
      true,
    ]);
  });

  it("keeps the layout an import replaces under the active preset's name as the previous one", async () => {
    const { api, controller, apply } = wholesaleDock();
    await apply({ kind: "preset", name: "HELM" });
    const helm = keptLayout(api.toJSON());
    // A file under HELM's name over another arrangement: the default's.
    await apply({
      kind: "import",
      layout: {
        ...controller.saved(),
        dockview: controller.defaultLayout(),
        hiddenPlaces: {},
        activePreset: "HELM",
        basePreset: "HELM",
      },
    });
    const previous = controller.previous;

    expect(previous === null ? null : sameArrangement(previous.dockview, helm)).toBe(true);
  });

  it("goes back on a second restore", async () => {
    const { api, apply } = wholesaleDock();
    await apply({ kind: "preset", name: "HELM" });
    await apply({ kind: "restore-previous" });
    const back = columns(api);
    await apply({ kind: "restore-previous" });

    expect([back, columns(api)]).toEqual([DEFAULT_COLUMNS, HELM_COLUMNS]);
  });

  it("runs one change at a time", async () => {
    // Each wait on the popouts its own, settled by the test: a change waits twice, once before
    // its snapshot and once after its load.
    const waits: Array<() => void> = [];
    let told: (() => void) | null = null;
    const restoration = {
      get popoutRestorationPromise(): Promise<void> {
        const wait = deferred();
        waits.push(wait.resolve);
        told?.();
        told = null;
        return wait.promise;
      },
    };
    /** Resolves once a change waits on the popouts, at once where one already does. */
    const waiting = (): Promise<void> =>
      new Promise<void>((resolve) => {
        if (waits.length > 0) {
          resolve();
        } else {
          told = resolve;
        }
      });
    /** Settles the waits standing, once one does. */
    const settleNext = async (): Promise<void> => {
      await waiting();
      for (const settle of waits.splice(0)) {
        settle();
      }
    };
    const { controller, apply } = wholesaleDock({ restoration });
    const both = Promise.all([apply({ kind: "preset", name: "HELM" }), apply({ kind: "reset" })]);
    await waiting();
    // Reset waits for HELM's change to end before it so much as waits on the popouts.
    const waitingAtOnce = waits.length;
    // HELM's two waits, then Reset's.
    await settleNext();
    await settleNext();
    await settleNext();
    await settleNext();
    await both;

    expect([waitingAtOnce, controller.station.get(), controller.previous?.activePreset]).toEqual([
      1,
      "DEFAULT",
      "HELM",
    ]);
  });
});
