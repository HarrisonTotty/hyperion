import { describe, expect, it } from "vitest";

import { secondWindow } from "../../../test/secondWindow";
import type { RenderView } from "../../../view/engine/types";
import { type HeldView, windowViewsOf } from "../../../view/windowViews";
import type { HostWindow } from "../../panelHost";
import { maySubmit } from "./maySubmit";

/** A view that does nothing. */
function idleView(): RenderView {
  return {
    name: "gpu-test",
    resize: () => {},
    render: () => {},
    readBack: () => Promise.resolve(new Uint8Array(0)),
    dispose: () => {},
  };
}

/** A view held in the test's own window on a canvas in its document, and that window as a host's. */
function standing(): {
  readonly held: HeldView;
  readonly canvas: HTMLCanvasElement;
  readonly host: HostWindow;
} {
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  return {
    held: windowViewsOf(window).hold(idleView(), canvas),
    canvas,
    host: { window, document, kind: "main" },
  };
}

describe("the guard on a GPU panel's draw", () => {
  it("lets a held view draw on its canvas where it was made, in its host's open window", () => {
    const { held, canvas, host } = standing();
    expect(maySubmit(held, canvas, document, host)).toBe(true);
  });

  it("refuses a view that was dropped", () => {
    const { held, canvas, host } = standing();
    held.release("move");
    expect(maySubmit(held, canvas, document, host)).toBe(false);
  });

  it("refuses a canvas no longer connected", () => {
    const { held, canvas, host } = standing();
    canvas.remove();
    expect(maySubmit(held, canvas, document, host)).toBe(false);
  });

  it("refuses a canvas that left the document its view was made in", () => {
    const { held, canvas, host } = standing();
    secondWindow().document.body.append(canvas);
    expect(maySubmit(held, canvas, document, host)).toBe(false);
  });

  it("refuses a view made in another document than its host's", () => {
    const { held, canvas } = standing();
    const popout = secondWindow();
    const host: HostWindow = { window: popout.window, document: popout.document, kind: "popout" };
    expect(maySubmit(held, canvas, document, host)).toBe(false);
  });

  it("refuses a host whose window has closed", () => {
    const { held, canvas } = standing();
    const closed = secondWindow();
    Object.defineProperty(closed.window, "closed", { configurable: true, value: true });
    const host: HostWindow = { window: closed.window, document, kind: "popout" };
    expect(maySubmit(held, canvas, document, host)).toBe(false);
  });
});
