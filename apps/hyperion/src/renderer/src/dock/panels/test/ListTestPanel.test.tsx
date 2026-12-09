import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { fakePanelHost } from "../../../test/fakePanelHost";
import { PanelStates } from "../../panelState";
import { ListTestPanel } from "./ListTestPanel";

/** The list's position and total, as its readout shows them. */
function position(): string | null {
  return screen.getByText(/ of 200$/u).textContent;
}

/** The selected row's name. */
function selectedRow(): string | null {
  return screen.getByRole("option", { selected: true }).textContent;
}

describe("ListTestPanel", () => {
  it("shows the rows in view and the total", () => {
    // Five 2rem rows in view at the host's 20 px rem, which jsdom otherwise lays out at no height.
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const fake = fakePanelHost({ remPx: 20 });
    render(
      <ListTestPanel
        instance="list-test"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("list-test")}
      />,
    );
    const list = screen.getByRole("listbox", { name: "Rows" });
    // jsdom keeps no scroll offset of its own.
    Object.defineProperty(list, "scrollTop", { configurable: true, writable: true, value: 0 });

    list.scrollTop = 400;
    fireEvent.scroll(list);

    expect(screen.getByText("11-15 of 200")).toBeInTheDocument();
  });

  it("moves by the page keys, Home and End, held at the first and last rows", async () => {
    // Five 2rem rows in view at the host's 20 px rem: a page is the rows in view less one, four.
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const user = userEvent.setup();
    const fake = fakePanelHost({ remPx: 20 });
    render(
      <ListTestPanel
        instance="list-test"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("list-test")}
      />,
    );
    const list = screen.getByRole("listbox", { name: "Rows" });
    // jsdom keeps no scroll offset of its own.
    Object.defineProperty(list, "scrollTop", { configurable: true, writable: true, value: 0 });
    list.focus();
    const rows: Array<string | null> = [];

    for (const key of [
      "{PageDown}",
      "{PageDown}",
      "{PageUp}",
      "{End}",
      "{PageDown}",
      "{Home}",
      "{PageUp}",
      "{ArrowUp}",
    ]) {
      // Each key lands before the next, as an operator's presses do.
      // oxlint-disable-next-line no-await-in-loop
      await user.keyboard(key);
      rows.push(selectedRow());
    }

    expect(rows).toEqual([
      "ROW 5",
      "ROW 9",
      "ROW 5",
      "ROW 200",
      "ROW 200",
      "ROW 1",
      "ROW 1",
      "ROW 1",
    ]);
  });

  it("leaves a key with Ctrl, Alt or Meta alone", async () => {
    const user = userEvent.setup();
    const fake = fakePanelHost();
    render(
      <ListTestPanel
        instance="list-test"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("list-test")}
      />,
    );
    screen.getByRole("listbox", { name: "Rows" }).focus();

    await user.keyboard(
      "{Control>}{ArrowDown}{/Control}{Alt>}{End}{/Alt}{Meta>}{ArrowDown}{/Meta}",
    );

    expect(selectedRow()).toBe("ROW 1");
  });

  it("measures again as its host's size or rem changes", () => {
    let viewportPx = 200;
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => viewportPx);
    const fake = fakePanelHost({ remPx: 20 });
    render(
      <ListTestPanel
        instance="list-test"
        copy={1}
        host={fake.host}
        store={new PanelStates().of("list-test")}
      />,
    );
    const before = position();

    act(() => {
      viewportPx = 400;
      fake.setSize({ widthPx: 300, heightPx: 450 });
    });
    const taller = position();
    act(() => {
      fake.setRemPx(40);
    });

    expect([before, taller, position()]).toEqual(["1-5 of 200", "1-10 of 200", "1-5 of 200"]);
  });

  it("comes back scrolled to its selected row", async () => {
    // jsdom keeps no scroll offset: each list's is kept here, as a browser keeps it.
    const offsets = new WeakMap<Element, number>();
    vi.spyOn(Element.prototype, "scrollTop", "get").mockImplementation(function (this: Element) {
      return offsets.get(this) ?? 0;
    });
    vi.spyOn(Element.prototype, "scrollTop", "set").mockImplementation(function (
      this: Element,
      value: number,
    ) {
      offsets.set(this, value);
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(200);
    const user = userEvent.setup();
    const fake = fakePanelHost({ remPx: 20 });
    const store = new PanelStates().of("list-test");
    const first = render(
      <ListTestPanel instance="list-test" copy={1} host={fake.host} store={store} />,
    );
    screen.getByRole("listbox", { name: "Rows" }).focus();
    await user.keyboard("{End}");

    first.unmount();
    render(<ListTestPanel instance="list-test" copy={1} host={fake.host} store={store} />);

    expect(position()).toBe("196-200 of 200");
  });

  it("comes back on its selected row after an unmount", async () => {
    const user = userEvent.setup();
    const fake = fakePanelHost();
    const store = new PanelStates().of("list-test");
    const first = render(
      <ListTestPanel instance="list-test" copy={1} host={fake.host} store={store} />,
    );
    await user.click(screen.getByRole("option", { name: "ROW 5" }));
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");

    first.unmount();
    render(<ListTestPanel instance="list-test" copy={1} host={fake.host} store={store} />);

    const row = screen.getByRole("option", { name: "ROW 8" });
    expect([
      row.getAttribute("aria-selected"),
      screen.getByRole("listbox", { name: "Rows" }).getAttribute("aria-activedescendant"),
    ]).toEqual(["true", row.id]);
  });
});
