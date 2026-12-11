import { describe, expect, it, onTestFinished, vi } from "vitest";

import { dockFixture } from "../test/dockFixture";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { secondWindow } from "../test/secondWindow";
import { DockController } from "./dockController";
import { openDockDocument } from "./dockDocuments";
import { rootFontSizePx, savedInterfaceScale, setInterfaceScale } from "./interfaceScale";
import { PanelStates } from "./panelState";
import { watchPopouts } from "./popouts";

/** Opens `document` as a dock document until the test ends, its canvases answering no context. */
function opened(document: Document): void {
  const view = document.defaultView;
  if (view === null) {
    throw new Error("a dock document stands in a window");
  }
  vi.spyOn(view.HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  onTestFinished(openDockDocument(document));
}

/** The root font size `document`'s root carries inline. */
function rootFontSize(document: Document): string {
  return document.documentElement.style.fontSize;
}

describe("the interface scale in the renderer (plan W03, Design note 14)", () => {
  it("sets 16 px times the scale on each dock document's root", () => {
    const popout = secondWindow();
    opened(document);
    opened(popout.document);

    setInterfaceScale(1.25);
    const at125 = [rootFontSize(document), rootFontSize(popout.document)];
    setInterfaceScale(0.8);

    expect([at125, [rootFontSize(document), rootFontSize(popout.document)]]).toEqual([
      ["20px", "20px"],
      ["12.8px", "12.8px"],
    ]);
  });

  it("sets it on a popout's document as it opens", async () => {
    const { opened: windows } = popoutWindows();
    const { api } = dockFixture();
    const panel = api.addPanel({ id: "test-pattern", component: "test-pattern" });
    onTestFinished(watchPopouts(api, null));
    setInterfaceScale(1.5);

    const popout = await poppedOut(api, panel.group, windows);

    expect(rootFontSize(popout.second.document)).toBe("24px");
  });

  it("resets the panels' minimums", async () => {
    opened(document);
    const { api } = dockFixture();
    const controller = new DockController(api, {
      developmentBuild: true,
      remPx: () => Number.parseFloat(rootFontSize(document)),
      newGroupId: () => crypto.randomUUID(),
      states: new PanelStates(),
      bridge: null,
    });
    onTestFinished(() => {
      controller.dispose();
    });
    setInterfaceScale(1);
    controller.restore(controller.defaultSaved());
    await Promise.resolve();

    controller.run({ kind: "set-interface-scale", scale: 1.5 });

    // TEST PATTERN's 24 × 22 rem and LIST TEST's 16 × 12 rem, at 24 px to the rem.
    const minimums = ["test-pattern", "list-test"].map((id) => {
      const state = api.getPanel(id)?.toJSON();
      return [state?.minimumWidth, state?.minimumHeight];
    });
    expect(minimums).toEqual([
      [576, 528],
      [384, 288],
    ]);
  });
});

describe("rootFontSizePx and savedInterfaceScale", () => {
  it("gives 16 px times the scale", () => {
    expect(([0.8, 0.9, 1, 1.1, 1.25, 1.5] as const).map(rootFontSizePx)).toEqual([
      12.8, 14.4, 16, 17.6, 20, 24,
    ]);
  });

  it("takes 100% where there is no bridge, or main gives no scale", async () => {
    const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const scales = await Promise.all([
      savedInterfaceScale(undefined),
      savedInterfaceScale({ interfaceScale: () => Promise.reject(new Error("refused")) }),
      savedInterfaceScale({ interfaceScale: () => Promise.resolve(1.25) }),
    ]);

    expect([scales, warned.mock.calls.length]).toEqual([[1, 1, 1.25], 1]);
  });
});
