import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { fakePanelHost } from "../../../test/fakePanelHost";
import { secondWindow } from "../../../test/secondWindow";
import type { TestWindow } from "../../../test/secondWindow";
import { PanelStates } from "../../panelState";
import { TestPatternPanel } from "./TestPatternPanel";

/** The panel's readings, each label with its value. */
function readings(panel: HTMLElement): Record<string, string> {
  const labels = within(panel).getAllByRole("term");
  const values = within(panel).getAllByRole("definition");
  return Object.fromEntries(
    labels.map((label, index) => [label.textContent, values[index]?.textContent ?? ""]),
  );
}

/** Renders the panel into a second window's document, its host's window. */
function renderInPopout(popout: TestWindow): { readonly container: HTMLElement } {
  const fake = fakePanelHost({
    window: { window: popout.window, document: popout.document, kind: "popout" },
  });
  const container = popout.document.body.appendChild(popout.document.createElement("div"));
  render(
    <TestPatternPanel
      instance="test-pattern"
      copy={1}
      host={fake.host}
      store={new PanelStates().of("test-pattern")}
    />,
    { container },
  );
  return { container };
}

describe("TestPatternPanel", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads NONE before the first key", () => {
    const fake = fakePanelHost();
    render(
      <TestPatternPanel
        instance="test-pattern"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("test-pattern")}
      />,
    );

    expect(readings(screen.getByRole("region", { name: "Test pattern" }))["KEYS"]).toBe("NONE");
  });

  it("shows its size at about 4 Hz, coming to rest on the last", () => {
    vi.useFakeTimers();
    const fake = fakePanelHost({ size: { widthPx: 600, heightPx: 400 } });
    render(
      <TestPatternPanel
        instance="test-pattern"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("test-pattern")}
      />,
    );
    const panel = screen.getByRole("region", { name: "Test pattern" });
    const sizeNow = (): string | undefined => readings(panel)["SIZE"];

    act(() => {
      fake.setSize({ widthPx: 610, heightPx: 400 });
    });
    const first = sizeNow();
    act(() => {
      fake.setSize({ widthPx: 620, heightPx: 400 });
      fake.setSize({ widthPx: 630, heightPx: 400 });
    });
    const held = sizeNow();
    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect([first, held, sizeNow()]).toEqual(["610 × 400 px", "610 × 400 px", "630 × 400 px"]);
  });

  it("shows its window, ratio, rem and size from its host", () => {
    const fake = fakePanelHost({ devicePixelRatio: 0.78125, remPx: 20 });
    render(
      <TestPatternPanel
        instance="test-pattern"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("test-pattern")}
      />,
    );
    const panel = screen.getByRole("region", { name: "Test pattern" });
    const beforeLayout = readings(panel);

    const popout = secondWindow();
    act(() => {
      fake.setSize({ widthPx: 640, heightPx: 480 });
      fake.setDevicePixelRatio(1.5);
      fake.setWindow({ window: popout.window, document: popout.document, kind: "popout" });
    });

    expect([beforeLayout, readings(panel)]).toMatchObject([
      { WINDOW: "MAIN", "PIXEL RATIO": "0.78125", REM: "20.00 px", SIZE: "—" },
      { WINDOW: "POPOUT", "PIXEL RATIO": "1.50000", REM: "20.00 px", SIZE: "640 × 480 px" },
    ]);
  });

  it("echoes a key typed in its own window's document, not the opener's", async () => {
    const popout = secondWindow();
    const inPopout = userEvent.setup({ document: popout.document });
    const inOpener = userEvent.setup();
    const { container } = renderInPopout(popout);
    render(<button type="button">OPENER</button>);
    const panel = within(container).getByRole("region", { name: "Test pattern" });

    await inPopout.click(panel);
    await inPopout.keyboard("q");
    await inOpener.click(screen.getByRole("button", { name: "OPENER" }));
    await inOpener.keyboard("x");

    expect(readings(panel)["KEYS"]).toBe("q");
  });

  it("writes a key the B612 faces don't draw as its code point", async () => {
    const popout = secondWindow();
    const user = userEvent.setup({ document: popout.document });
    const { container } = renderInPopout(popout);
    const panel = within(container).getByRole("region", { name: "Test pattern" });

    await user.click(panel);
    await user.keyboard("\u0142\u00a0 é");

    expect(readings(panel)["KEYS"]).toBe("U+0142 U+00A0 Space é");
  });

  it("names a key that comes with no name", () => {
    const popout = secondWindow();
    const { container } = renderInPopout(popout);
    const panel = within(container).getByRole("region", { name: "Test pattern" });

    // user-event types no key without a value; an input method's can arrive so.
    fireEvent.keyDown(panel, { key: "" });

    expect(readings(panel)["KEYS"]).toBe("Unidentified");
  });

  it("reads where the focus is in its own window", async () => {
    const popout = secondWindow();
    const user = userEvent.setup({ document: popout.document });
    const { container } = renderInPopout(popout);
    const elsewhere = popout.document.body.appendChild(popout.document.createElement("button"));
    elsewhere.textContent = "ELSEWHERE";
    const panel = within(container).getByRole("region", { name: "Test pattern" });

    await user.click(panel);
    const inPanel = readings(panel)["FOCUS"];
    await user.click(elsewhere);

    expect([inPanel, readings(panel)["FOCUS"]]).toEqual(["IN PANEL", "IN WINDOW"]);
  });

  it("reads its window's display again as the display changes", () => {
    const popout = secondWindow();
    const display = Object.assign(new popout.window.EventTarget(), { width: 1920, height: 1080 });
    Object.defineProperty(popout.window, "screen", { configurable: true, value: display });
    const { container } = renderInPopout(popout);
    const panel = within(container).getByRole("region", { name: "Test pattern" });
    const before = readings(panel)["DISPLAY"];

    act(() => {
      Object.assign(display, { width: 2560, height: 1440 });
      display.dispatchEvent(new popout.window.Event("change"));
    });

    expect([before, readings(panel)["DISPLAY"]]).toEqual(["1920 × 1080 px", "2560 × 1440 px"]);
  });
});
