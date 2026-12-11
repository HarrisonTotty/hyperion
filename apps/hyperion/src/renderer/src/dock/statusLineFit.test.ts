import { describe, expect, it } from "vitest";

import { partsGivingWay, type StatusLineRoom } from "./statusLineFit";

/**
 * A corner group's header at `headerPx`: `DOCK BACK` 110 px, a tab strip of 160 px, Dockview's
 * overflow dropdown 48 px, and every part at a width of its own, the gaps and the padding 16 px and
 * 12 px, a rem 16 px.
 */
function room(headerPx: number, partPx: Partial<StatusLineRoom["partPx"]> = {}): StatusLineRoom {
  return {
    headerPx,
    controlsPx: 110,
    tabsPx: 160,
    dropdownPx: 48,
    partPx: { lock: 0, mode: 0, graphics: 180, utc: 110, link: 100, ...partPx },
    gapPx: 16,
    paddingPx: 12,
    remPx: 16,
  };
}

// The whole line, 12 + 180 + 16 + 110 + 16 + 100 + 12 = 446 px, stands beside the tabs and the
// controls at 446 + 160 + 110 = 716 px.
describe("a popout's status line in a narrow header", () => {
  it("keeps every part where the header holds them all with the tabs whole", () => {
    expect([partsGivingWay(room(716), 0), partsGivingWay(room(715), 0)]).toEqual([0, 1]);
  });

  it("gives way the time first, then the graphics mode banner, then the link status", () => {
    // Without the time the line is 320 px, which stands with the tabs whole at 590 px; without the
    // graphics mode banner too, 124 px, which stands beside the controls and Dockview's dropdown
    // once the tab strip gives up its room, down to 282 px.
    expect([590, 589, 282, 281].map((headerPx) => partsGivingWay(room(headerPx), 0))).toEqual([
      1, 2, 2, 3,
    ]);
  });

  it("lets the tab strip give up its room before the link status goes", () => {
    // At 300 px the tabs, the line of 124 px and the controls want 394 px: the tabs clip, and the
    // link status stays beside the dropdown.
    expect(partsGivingWay(room(300), 0)).toBe(2);
  });

  it("counts the overflow dropdown once the tab strip gives up its room", () => {
    // The link at ESTABLISHING LINK's 166.7 px: its line, 190.7 px, would stand beside the controls
    // alone at 320 px, but not with the dropdown, which the clipped tabs bring.
    expect(partsGivingWay(room(320, { link: 166.7 }), 0)).toBe(3);
  });

  it("brings a part back only once it would stand whole with 1rem to spare", () => {
    expect([
      partsGivingWay(room(716), 1),
      partsGivingWay(room(731), 1),
      partsGivingWay(room(732), 1),
      partsGivingWay(room(297), 3),
      partsGivingWay(room(298), 3),
    ]).toEqual([1, 1, 0, 3, 2]);
  });

  it("never gives the mode banner way", () => {
    expect(partsGivingWay(room(120, { mode: 140 }), 0)).toBe(3);
  });

  it("reckons a part that stands nowhere at nothing", () => {
    // No graphics mode: the time, the link and the gap between them, 12 + 110 + 16 + 100 + 12.
    expect(partsGivingWay(room(250 + 160 + 110, { graphics: 0 }), 0)).toBe(0);
  });

  it("counts the lock's mark, which never gives way", () => {
    // 12 + 120 + 16 + 100 + 12 = 260 px of mark and link, beside the dropdown and the controls,
    // down to 418 px; at 120 px everything else has gone, the mark still counted.
    const locked = (headerPx: number): StatusLineRoom => room(headerPx, { lock: 120 });
    expect([
      partsGivingWay(locked(418), 0),
      partsGivingWay(locked(417), 0),
      partsGivingWay(locked(120), 0),
    ]).toEqual([2, 3, 3]);
  });
});
