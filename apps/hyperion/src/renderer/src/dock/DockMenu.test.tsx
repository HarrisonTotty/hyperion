import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { secondWindow } from "../test/secondWindow";
import { blurWindow } from "../test/windowBlur";
import { DockMenu, type DockMenuItem } from "./DockMenu";

/** An anchor for the menu in `document`'s body, removed as the test ends. */
function anchorIn(document: Document): HTMLButtonElement {
  const anchor = document.createElement("button");
  anchor.textContent = "3 TABS";
  document.body.append(anchor);
  onTestFinished(() => {
    anchor.remove();
  });
  return anchor;
}

/** Items titled `labels`, each recording its runs in `ran`. */
function itemsOf(labels: ReadonlyArray<string>, ran: string[] = []): ReadonlyArray<DockMenuItem> {
  return labels.map((label) => ({
    label,
    keys: null,
    run: () => {
      ran.push(label);
    },
  }));
}

interface MenuHarnessProps {
  readonly anchor: HTMLElement;
  readonly items: ReadonlyArray<DockMenuItem>;
  /** Whether the anchor toggles the menu, as `<n> TABS` does. */
  readonly toggles?: boolean;
}

/** The menu open over `anchor` until it closes, as its opener renders it. */
function MenuHarness({ anchor, items, toggles = false }: MenuHarnessProps) {
  const [open, setOpen] = useState(true);
  return open ? (
    <DockMenu
      anchor={anchor}
      anchorToggles={toggles}
      label="Tabs"
      items={items}
      onClose={() => {
        setOpen(false);
      }}
    />
  ) : null;
}

/** The menu open over an anchor in the test's document, its items `labels`. */
function opened(
  labels: ReadonlyArray<string>,
  ran: string[] = [],
): { readonly anchor: HTMLButtonElement; readonly unmount: () => void } {
  const anchor = anchorIn(document);
  const { unmount } = render(<MenuHarness anchor={anchor} items={itemsOf(labels, ran)} />);
  return { anchor, unmount };
}

/** The accessible name of the element with the focus in the test's document. */
function focusedName(): string | null {
  return document.activeElement?.textContent ?? null;
}

describe("the dock's menu (plan W07, Design note 10)", () => {
  it("opens in its anchor's document with the focus on its first item", () => {
    opened(["TEST PATTERN", "LIST TEST"]);

    expect(screen.getByRole("menuitem", { name: "TEST PATTERN" })).toHaveFocus();
  });

  it("moves by the arrows, Home and End, wrapping", async () => {
    const user = userEvent.setup();
    opened(["TEST PATTERN", "LIST TEST", "NAVIGATION"]);
    const seen: Array<string | null> = [];
    const press = async (key: string): Promise<void> => {
      await user.keyboard(key);
      seen.push(focusedName());
    };
    await press("{ArrowDown}");
    await press("{ArrowDown}");
    await press("{ArrowDown}");
    await press("{ArrowUp}");
    await press("{End}");
    await press("{Home}");

    expect(seen).toEqual([
      "LIST TEST",
      "NAVIGATION",
      "TEST PATTERN",
      "NAVIGATION",
      "NAVIGATION",
      "TEST PATTERN",
    ]);
  });

  it("runs an item on Enter, Space or a click, then closes", async () => {
    const user = userEvent.setup();
    const ran: string[] = [];
    const first = opened(["TEST PATTERN", "LIST TEST"], ran);
    await user.keyboard("{Enter}");
    const afterEnter = screen.queryByRole("menu");
    first.unmount();
    const second = opened(["TEST PATTERN", "LIST TEST"], ran);
    await user.keyboard("{ArrowDown}");
    await user.keyboard(" ");
    const afterSpace = screen.queryByRole("menu");
    second.unmount();
    opened(["TEST PATTERN", "LIST TEST"], ran);
    await user.click(screen.getByRole("menuitem", { name: "LIST TEST" }));

    expect([ran, afterEnter, afterSpace, screen.queryByRole("menu")]).toEqual([
      ["TEST PATTERN", "LIST TEST", "LIST TEST"],
      null,
      null,
      null,
    ]);
  });

  it("closes on Escape and on Tab, giving the focus back", async () => {
    const user = userEvent.setup();
    const escaped = opened(["TEST PATTERN"]);
    await user.keyboard("{Escape}");
    const afterEscape = [screen.queryByRole("menu"), document.activeElement === escaped.anchor];
    escaped.unmount();
    const tabbed = opened(["TEST PATTERN"]);
    await user.keyboard("{Tab}");

    expect([
      afterEscape,
      [screen.queryByRole("menu"), document.activeElement === tabbed.anchor],
    ]).toEqual([
      [null, true],
      [null, true],
    ]);
  });

  it("closes at a pointer down outside it", async () => {
    const user = userEvent.setup();
    opened(["TEST PATTERN"]);
    const elsewhere = document.createElement("p");
    elsewhere.textContent = "elsewhere";
    document.body.append(elsewhere);
    onTestFinished(() => {
      elsewhere.remove();
    });
    await user.pointer({ keys: "[MouseLeft>]", target: elsewhere });

    // The pointer takes the focus where it lands.
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("closes as its window loses the focus", () => {
    const { anchor } = opened(["TEST PATTERN"]);
    act(() => {
      window.dispatchEvent(new Event("blur"));
    });

    expect([screen.queryByRole("menu"), document.activeElement === anchor]).toEqual([null, true]);
  });

  it("opens in a second window's document", () => {
    const second = secondWindow();
    const anchor = anchorIn(second.document);
    render(<MenuHarness anchor={anchor} items={itemsOf(["TEST PATTERN", "LIST TEST"])} />);
    const menu = within(second.document.body).getByRole("menu", { name: "Tabs" });

    expect([
      screen.queryByRole("menu"),
      second.document.activeElement ===
        within(menu).getByRole("menuitem", { name: "TEST PATTERN" }),
    ]).toEqual([null, true]);
  });

  it("shows each item's keys", () => {
    const anchor = anchorIn(document);
    const items: ReadonlyArray<DockMenuItem> = [
      { label: "HIDE", keys: "DELETE", run: vi.fn<() => void>() },
      { label: "POP OUT", keys: null, run: vi.fn<() => void>() },
    ];
    render(<MenuHarness anchor={anchor} items={items} />);

    expect([
      screen.getByRole("menuitem", { name: "HIDE", description: "DELETE" }),
      screen.getByText("DELETE"),
      screen.getByRole("menuitem", { name: "POP OUT", description: "" }),
    ]).toEqual([expect.any(Object), expect.any(Object), expect.any(Object)]);
  });

  it("holds back an item with why, reached by the arrows, and does nothing as it is chosen", async () => {
    const user = userEvent.setup();
    const anchor = anchorIn(document);
    const ran: string[] = [];
    const items: ReadonlyArray<DockMenuItem> = [
      { label: "POP OUT", keys: null, run: vi.fn<() => void>() },
      {
        label: "MOVE",
        keys: "CTRL+M",
        heldBack: "NOT AVAILABLE: no group to take LIST TEST",
        run: () => {
          ran.push("MOVE");
        },
      },
    ];
    render(<MenuHarness anchor={anchor} items={items} />);
    await user.keyboard("{ArrowDown}");
    const move = screen.getByRole("menuitem", { name: "MOVE" });
    const reached = document.activeElement === move;
    // Read by reference: testing-library's description drops the space StatusText's sentence
    // part starts with.
    const why = document.getElementById(move.getAttribute("aria-describedby") ?? "")?.textContent;

    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    await user.click(move);

    expect([
      reached,
      move.getAttribute("aria-disabled"),
      why,
      screen.queryByText("CTRL+M"),
      ran,
      screen.queryByRole("menu") === null,
    ]).toEqual([true, "true", "NOT AVAILABLE: no group to take LIST TEST", null, [], false]);
  });

  it("stands under its anchor, clamped into its window, above it where it can't fit below", () => {
    // The window 800 px by 600 px, set on the window the menu reads, its anchor's document's.
    for (const [name, value] of [
      ["innerWidth", 800],
      ["innerHeight", 600],
    ] as const) {
      const was = Object.getOwnPropertyDescriptor(window, name);
      Object.defineProperty(window, name, { configurable: true, value });
      onTestFinished(() => {
        if (was !== undefined) {
          Object.defineProperty(window, name, was);
        }
      });
    }
    // The menu 200 px by 100 px, and its anchor 80 px by 32 px where it is placed, as jsdom lays
    // nothing out.
    let anchorBox = DOMRect.fromRect();
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.getAttribute("role") === "menu") {
        return DOMRect.fromRect({ width: 200, height: 100 });
      }
      return this.textContent === "3 TABS" ? anchorBox : DOMRect.fromRect();
    });
    const placeAt = (x: number, y: number): readonly [string, string] => {
      anchorBox = DOMRect.fromRect({ x, y, width: 80, height: 32 });
      const anchor = anchorIn(document);
      const { unmount } = render(<MenuHarness anchor={anchor} items={itemsOf(["TEST PATTERN"])} />);
      const menu = screen.getByRole("menu");
      const place = [menu.style.left, menu.style.top] as const;
      unmount();
      anchor.remove();
      return place;
    };

    expect([placeAt(100, 50), placeAt(700, 50), placeAt(100, 540)]).toEqual([
      ["100px", "82px"],
      ["600px", "82px"],
      ["100px", "440px"],
    ]);
  });

  it("scrolls a list taller than its window, showing the items in view and their total", () => {
    // Eleven items of 32 px in a list 96 px high, as a short popout leaves it: three in view.
    const labels = Array.from({ length: 11 }, (_, at) => `TEST PATTERN ${String(at + 1)}`);
    let scrollPx = 0;
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      const siblings = [...(this.parentElement?.children ?? [])];
      return siblings.indexOf(this) * 32;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(32);
    vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("dock-menu__items") ? 11 * 32 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.classList.contains("dock-menu__items") ? 96 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "scrollTop", "get").mockImplementation(() => scrollPx);
    opened(labels);
    act(() => {
      FakeResizeObserver.resizeObserved();
    });
    const atTop = screen.getByText(/ of 11$/u).textContent;
    scrollPx = 8 * 32;
    act(() => {
      screen
        .getByRole("menu")
        .querySelector(".dock-menu__items")
        ?.dispatchEvent(new Event("scroll"));
    });

    expect([atTop, screen.getByText(/ of 11$/u).textContent]).toEqual(["1-3 of 11", "9-11 of 11"]);
  });

  it("closes as the focus leaves it by another way", async () => {
    const user = userEvent.setup();
    opened(["TEST PATTERN", "LIST TEST"]);
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "elsewhere";
    document.body.append(elsewhere);
    onTestFinished(() => {
      elsewhere.remove();
    });
    // As F6 or Ctrl+] take the focus to a tab: a key the menu leaves to the dock.
    act(() => {
      elsewhere.focus();
    });
    await user.keyboard("{Escape}");

    expect([screen.queryByRole("menu"), document.activeElement === elsewhere]).toEqual([
      null,
      true,
    ]);
  });

  it("closes at a press on its anchor, unless the anchor toggles it", async () => {
    const user = userEvent.setup();
    // An anchor the press doesn't focus, so that the press alone closes the menu, not the focus.
    const tab = document.createElement("span");
    tab.textContent = "TEST PATTERN";
    document.body.append(tab);
    onTestFinished(() => {
      tab.remove();
    });
    const first = render(<MenuHarness anchor={tab} items={itemsOf(["TEST PATTERN"])} />);
    await user.pointer({ keys: "[MouseLeft>]", target: tab });
    const closed = screen.queryByRole("menu");
    first.unmount();
    // A control that toggles its menu, as `<n> TABS` is, takes the focus at its press.
    const control = anchorIn(document);
    render(<MenuHarness anchor={control} items={itemsOf(["TEST PATTERN"])} toggles />);
    await user.pointer({ keys: "[MouseLeft>]", target: control });

    // A toggling anchor's press is its opener's: the menu stands until the opener closes it.
    expect([closed, screen.getByRole("menu").isConnected]).toEqual([null, true]);
  });

  it("gives the focus back to its anchor as its window blurs, in Chromium's order", () => {
    const { anchor } = opened(["TEST PATTERN", "LIST TEST"]);
    const inMenu = screen.getByRole("menu").contains(document.activeElement);
    blurWindow(window);

    expect(inMenu).toBe(true);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(anchor).toHaveFocus();
  });

  it("gives the focus back to its anchor as a second window blurs, in Chromium's order", () => {
    const second = secondWindow();
    const anchor = anchorIn(second.document);
    render(<MenuHarness anchor={anchor} items={itemsOf(["TEST PATTERN"])} />);
    blurWindow(second.window);

    expect([
      within(second.document.body).queryByRole("menu"),
      second.document.activeElement === anchor,
    ]).toEqual([null, true]);
  });
});
