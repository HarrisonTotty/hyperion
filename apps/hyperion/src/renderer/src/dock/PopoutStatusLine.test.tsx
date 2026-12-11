import { act, render, screen } from "@testing-library/react";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import type { StatusAreaState } from "../components/StatusArea";
import { FakeResizeObserver } from "../test/FakeResizeObserver";
import { StatusAreaHarness } from "../test/StatusAreaHarness";
import { PopoutStatusLine } from "./PopoutStatusLine";
import { createViewLock, useViewLocked, type ViewLock, ViewLockContext } from "./viewLock";

/** Text as the line exposes it: not the hidden forms it measures its parts by. */
const EXPOSED = { ignore: "script, style, [aria-hidden='true'] *" } as const;

describe("a popout's status line", () => {
  it("shows the link state and the time", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2350-03-04T14:08:33.500Z"));
    render(
      <StatusAreaHarness status={{ linkStatus: "disconnected", modeBanner: null }}>
        <PopoutStatusLine />
      </StatusAreaHarness>,
    );

    expect([
      screen.getByRole("status", { name: "Server link" }).textContent,
      screen.getByText("UTC", EXPOSED).nextElementSibling?.textContent,
    ]).toEqual(["NO CARRIER", "14:08:33"]);
  });

  it("shows the mode banner while a mode holds", () => {
    const { rerender } = render(
      <StatusAreaHarness status={{ linkStatus: "connected", modeBanner: "TRAINING" }}>
        <PopoutStatusLine />
      </StatusAreaHarness>,
    );
    const during = screen.getByRole("status", { name: "Mode" }).textContent;
    rerender(
      <StatusAreaHarness status={{ linkStatus: "connected", modeBanner: null }}>
        <PopoutStatusLine />
      </StatusAreaHarness>,
    );

    expect([during, screen.queryByRole("status", { name: "Mode" })]).toEqual(["TRAINING", null]);
  });

  it("shows VIEW LOCKED while locked", () => {
    render(
      <ViewLockContext value={createViewLock(true)}>
        <StatusAreaHarness>
          <PopoutStatusLine />
        </StatusAreaHarness>
      </ViewLockContext>,
    );

    const mark = screen.getByRole("status", { name: "View lock" });

    // At the line's start, as the header strip carries it after its title.
    expect([
      mark.textContent,
      screen.getByRole("region", { name: "Status area" }).firstElementChild === mark,
    ]).toEqual(["VIEW LOCKED", true]);
  });
});

/**
 * A group header laid out at `header.px` CSS px, which the test may change: a tab strip of 160 px,
 * the controls 110 px while `DOCK BACK` stands and none without it, the time 110 px, the link status 100 px but `ESTABLISHING LINK` 167 px, the
 * mode banner 140 px and the lock's mark 120 px, under the line's own rule (1rem between parts, 0.75rem each side, a rem
 * 16 px), which jsdom reads from a stylesheet but lays out nothing by.
 */
function laidOutHeader(styled = true): {
  readonly header: { px: number };
  readonly styleLine: () => void;
} {
  const header = { px: 800 };
  const page = document.createElement("style");
  page.textContent = "html { font-size: 16px }";
  // The line's own rule, which a popout's window holds once Dockview has copied it in.
  const rule = document.createElement("style");
  rule.textContent = ".popout-status { display: flex; column-gap: 16px; padding-left: 12px }";
  const styleLine = (): void => {
    document.head.append(rule);
  };
  document.head.append(page);
  if (styled) {
    styleLine();
  }
  onTestFinished(() => {
    page.remove();
    rule.remove();
  });
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(function width(
    this: HTMLElement,
  ) {
    return this.classList.contains("dv-tabs-and-actions-container") ? header.px : 0;
  });
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(function width(
    this: HTMLElement,
  ) {
    return this.classList.contains("dv-tabs-container") ? 160 : 0;
  });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box(
    this: HTMLElement,
  ) {
    let width = 0;
    if (this.classList.contains("dock-actions")) {
      // The line measures 0 px here, so the actions measure their controls alone.
      width = [...this.children].some((child) => child.matches("button.control")) ? 110 : 0;
    } else if (this.classList.contains("field")) {
      width = 110;
    } else if (this.getAttribute("aria-label") === "Mode") {
      width = 140;
    } else if (this.classList.contains("lock-mark")) {
      width = 120;
    } else if (this.classList.contains("annunciator")) {
      width = this.textContent === "ESTABLISHING LINK" ? 167 : 100;
    }
    return DOMRect.fromRect({ width, height: 32 });
  });
  return { header, styleLine };
}

/**
 * The header's actions as `DockHeaderActions` gives them on a popout's corner group: the line,
 * then `DOCK BACK`, which the lock takes away (plan W04, Design note 4).
 */
function HeaderActions() {
  const locked = useViewLocked();
  return (
    <div className="dock-actions">
      <PopoutStatusLine />
      {locked ? null : (
        <button type="button" className="control">
          DOCK BACK
        </button>
      )}
    </div>
  );
}

/**
 * Renders the line as Dockview holds it, in a group header beside its `DOCK BACK` while unlocked,
 * under Lock View `locked`, unlocked by default.
 *
 * @returns The lock, which the test may set.
 */
function renderInHeader(status?: StatusAreaState, locked = false): ViewLock {
  const lock = createViewLock(locked);
  render(
    <ViewLockContext value={lock}>
      <StatusAreaHarness {...(status === undefined ? {} : { status })}>
        <div className="dv-tabs-and-actions-container">
          <div className="dv-tabs-container" />
          <HeaderActions />
        </div>
      </StatusAreaHarness>
    </ViewLockContext>,
  );
  return lock;
}

/** Lays the header out at `px` and tells the line, as its window's `ResizeObserver` does. */
function resizedTo(header: { px: number }, px: number): void {
  header.px = px;
  act(() => {
    FakeResizeObserver.resizeAll();
  });
}

// The link counts at its widest label, 167 px, whatever it reads. The whole line is 12 + 110 + 16 +
// 167 + 12 = 317 px, and stands beside the tab strip and the controls from 317 + 160 + 110 = 587
// px; its link status alone, 191 px, stands beside the controls and Dockview's 3rem dropdown, the
// tabs clipped, down to 191 + 48 + 110 = 349 px.
describe("a popout's status line in a narrow group header", () => {
  it("gives the time way first, and brings it back only with 1rem to spare", () => {
    const { header } = laidOutHeader();
    renderInHeader();
    const whole = screen.queryByText("UTC", EXPOSED) !== null;
    resizedTo(header, 586);
    const narrow = [
      screen.queryByText("UTC", EXPOSED),
      screen.getByRole("status", { name: "Server link" }),
    ];
    resizedTo(header, 602);
    const short = screen.queryByText("UTC", EXPOSED);
    resizedTo(header, 603);

    expect([
      whole,
      narrow[0],
      narrow[1] !== null,
      short,
      screen.queryByText("UTC", EXPOSED) !== null,
    ]).toEqual([true, null, true, null, true]);
  });

  it("gives the link status way last, and then names no region", () => {
    const { header } = laidOutHeader();
    renderInHeader();
    resizedTo(header, 349);
    const link = screen.getByRole("status", { name: "Server link" }).textContent;
    resizedTo(header, 348);

    expect([
      link,
      screen.queryByRole("status", { name: "Server link" }),
      screen.queryByRole("region", { name: "Status area" }),
    ]).toEqual(["LINK NOMINAL", null, null]);
  });

  it("keeps the mode banner, and its region, in the narrowest header", () => {
    const { header } = laidOutHeader();
    renderInHeader({ linkStatus: "connected", modeBanner: "TRAINING" });
    resizedTo(header, 120);

    expect([
      screen.getByRole("status", { name: "Mode" }).textContent,
      screen.queryByRole("status", { name: "Server link" }),
      screen.getByRole("region", { name: "Status area" }).getAttribute("aria-label"),
    ]).toEqual(["TRAINING", null, "Status area"]);
  });

  it("measures nothing until the popout's stylesheets hold", () => {
    const { header, styleLine } = laidOutHeader(false);
    renderInHeader();
    // Too narrow for the time, but the line stands unstyled, as before Dockview copies the
    // stylesheets into a popout's window, and an unstyled part measures as it won't stand.
    resizedTo(header, 300);
    const unstyled = screen.queryByText("UTC", EXPOSED) !== null;
    styleLine();
    resizedTo(header, 300);

    expect([unstyled, screen.queryByText("UTC", EXPOSED)]).toEqual([true, null]);
  });

  it("counts VIEW LOCKED in DOCK BACK's stead, giving the link way sooner", () => {
    // The mark and the link, 12 + 120 + 16 + 167 + 12 = 327 px, beside the 48 px dropdown and no
    // control, `DOCK BACK` gone under the lock: the link stands down to 375 px, where unlocked,
    // without the mark and beside `DOCK BACK`, it stood down to 349 px.
    const { header } = laidOutHeader();
    renderInHeader(undefined, true);
    resizedTo(header, 375);
    const at375 = screen.queryByRole("status", { name: "Server link" }) !== null;
    resizedTo(header, 374);

    expect([
      at375,
      screen.queryByRole("status", { name: "Server link" }),
      screen.getByRole("status", { name: "View lock" }).textContent,
      screen.getByRole("region", { name: "Status area" }).getAttribute("aria-label"),
    ]).toEqual([true, null, "VIEW LOCKED", "Status area"]);
  });

  it("gives the link way as the view locks in a narrow header", () => {
    const { header } = laidOutHeader();
    // Between the unlocked line's 349 px and the locked one's 375 px.
    const lock = renderInHeader();
    resizedTo(header, 374);
    const unlocked = screen.queryByRole("status", { name: "Server link" }) !== null;
    act(() => {
      lock.set(true);
    });

    expect([unlocked, screen.queryByRole("status", { name: "Server link" })]).toEqual([true, null]);
  });
});
