import { act, render, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { movingDock, tabOf } from "../test/movingDock";
import { poppedOut, popoutWindows } from "../test/popoutWindows";
import { stylesheetRule } from "../test/stylesheet";
import { MovePreview } from "./MovePreview";

/** The preview's plate whose words are `words`, in `body`, its parts set apart in spans. */
function plateOf(words: string, body: HTMLElement = document.body): HTMLElement {
  return within(body).getByText(
    (_, element) =>
      element?.classList.contains("dock-move-preview__words") === true &&
      element.textContent === words,
  );
}

/** The preview around the plate of `words`, in `body`. */
function previewOf(words: string, body: HTMLElement = document.body): HTMLElement {
  const preview = plateOf(words, body).closest<HTMLElement>(".dock-move-preview");
  if (preview === null) {
    throw new Error(`the plate of ${words} stands in a preview`);
  }
  return preview;
}

/** The preview's box around the words `words`, as its style places it. */
function boxOf(words: string): readonly [string, string, string, string] {
  const { style } = previewOf(words);
  return [style.left, style.top, style.width, style.height];
}

describe("the keyboard move's preview (plan W07, W07.T5.b)", () => {
  it("outlines the target group in its own document", async () => {
    const { opened } = popoutWindows();
    const dock = await movingDock();
    const listTest = dock.api.getPanel("list-test");
    if (listTest === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    const popout = await poppedOut(dock.api, listTest.group, opened);
    render(<MovePreview move={dock.move} api={dock.api} />);

    act(() => {
      dock.move.start("test-pattern");
    });

    // Outlined, as a group's target is, where POP OUT's words stand alone.
    expect(previewOf("GROUP LIST TEST: 1 OF 2", popout.second.document.body).className).toBe(
      "dock-move-preview",
    );
  });

  it.each([
    ["the whole for INTO", "{Enter}", "INTO LIST TEST", ["600px", "0px", "600px", "800px"]],
    [
      "its left half",
      "{Enter}{ArrowLeft}",
      "LEFT OF LIST TEST",
      ["600px", "0px", "300px", "800px"],
    ],
    [
      "its right half",
      "{Enter}{ArrowRight}",
      "RIGHT OF LIST TEST",
      ["900px", "0px", "300px", "800px"],
    ],
    ["its top half", "{Enter}{ArrowUp}", "ABOVE LIST TEST", ["600px", "0px", "600px", "400px"]],
    [
      "its bottom half",
      "{Enter}{ArrowDown}",
      "BELOW LIST TEST",
      ["600px", "400px", "600px", "400px"],
    ],
  ] as const)(
    "outlines the half on the side chosen, and the whole for INTO: %s",
    async (_case, keys, words, box) => {
      const user = userEvent.setup();
      const dock = await movingDock();
      const group = dock.api.getPanel("list-test")?.group;
      if (group === undefined) {
        throw new Error("the default layout shows LIST TEST");
      }
      vi.spyOn(group.element, "getBoundingClientRect").mockReturnValue(
        new DOMRect(600, 0, 600, 800),
      );
      render(<MovePreview move={dock.move} api={dock.api} />);
      tabOf(dock.api, "test-pattern").focus();
      await user.keyboard("{Control>}m{/Control}");

      await user.keyboard(keys);

      expect(boxOf(words)).toEqual(box);
    },
  );

  it("labels the target as the words say", async () => {
    const dock = await movingDock();
    render(<MovePreview move={dock.move} api={dock.api} />);

    act(() => {
      dock.move.start("test-pattern");
    });

    // The count's figures in B612 Mono, as every number is; the rest an annunciation.
    expect(
      [...plateOf("GROUP LIST TEST: 1 OF 2").querySelectorAll("span")].map((span) => [
        span.className,
        span.textContent,
      ]),
    ).toEqual([
      ["status-text__state", "GROUP LIST TEST: 1 OF 2"],
      ["status-text__figures", "1"],
      ["status-text__figures", "2"],
    ]);
  });

  it("follows the target group's resize", async () => {
    const dock = await movingDock();
    const group = dock.api.getPanel("list-test")?.group;
    if (group === undefined) {
      throw new Error("the default layout shows LIST TEST");
    }
    const box = vi.spyOn(group.element, "getBoundingClientRect");
    box.mockReturnValue(new DOMRect(600, 0, 600, 800));
    render(<MovePreview move={dock.move} api={dock.api} />);
    act(() => {
      dock.move.start("test-pattern");
    });

    box.mockReturnValue(new DOMRect(500, 0, 700, 800));
    act(() => {
      FakeResizeObserver.resizeAll();
    });

    expect(boxOf("GROUP LIST TEST: 1 OF 2")).toEqual(["500px", "0px", "700px", "800px"]);
  });

  it("marks the source tab by its outline, its width unchanged", async () => {
    const dock = await movingDock();
    render(<MovePreview move={dock.move} api={dock.api} />);

    act(() => {
      dock.move.start("test-pattern");
    });

    // An outline takes no room, where a border, a padding or a width would move the strip.
    const tab = tabOf(dock.api, "test-pattern");
    expect([
      tab.classList.contains("dock-move-source"),
      tab.getAttribute("aria-description"),
      stylesheetRule(".dv-tab.dock-move-source").replaceAll(/\s+/gu, " ").trim(),
    ]).toEqual([
      true,
      "MOVING",
      "outline: 0.125rem dashed var(--accent); outline-offset: -0.3125rem;",
    ]);
  });

  it("goes when the move ends", async () => {
    const user = userEvent.setup();
    const dock = await movingDock();
    render(<MovePreview move={dock.move} api={dock.api} />);
    tabOf(dock.api, "test-pattern").focus();
    await user.keyboard("{Control>}m{/Control}");

    await user.keyboard("{Escape}");

    expect([
      document.querySelector(".dock-move-preview"),
      tabOf(dock.api, "test-pattern").getAttribute("aria-description"),
    ]).toEqual([null, null]);
  });
});
