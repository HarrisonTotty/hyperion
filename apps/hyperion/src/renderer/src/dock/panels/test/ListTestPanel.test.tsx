import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { fakePanelHost } from "../../../test/fakePanelHost";
import { PanelStates } from "../../panelState";
import { ListTestPanel } from "./ListTestPanel";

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

  it("comes back on its selected row after an unmount", async () => {
    const user = userEvent.setup();
    const fake = fakePanelHost();
    const store = new PanelStates().of("list-test");
    const first = render(
      <ListTestPanel instance="list-test" copy={1} host={fake.host} store={store} />,
    );
    await user.click(screen.getByRole("option", { name: "ROW 1" }));
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");

    first.unmount();
    render(<ListTestPanel instance="list-test" copy={1} host={fake.host} store={store} />);

    const row = screen.getByRole("option", { name: "ROW 4" });
    expect([
      row.getAttribute("aria-selected"),
      screen.getByRole("listbox", { name: "Rows" }).getAttribute("aria-activedescendant"),
    ]).toEqual(["true", row.id]);
  });
});
