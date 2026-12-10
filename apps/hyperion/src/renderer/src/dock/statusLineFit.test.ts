import { describe, expect, it } from "vitest";

import { partsGivingWay, type StatusLineRoom } from "./statusLineFit";

/**
 * A corner group's header at `headerPx`: `DOCK BACK` 110 px, a tab strip of 160 px, and every part
 * at a width of its own, the gaps and the padding 16 px and 12 px, a rem 16 px.
 */
function room(headerPx: number, partPx: Partial<StatusLineRoom["partPx"]> = {}): StatusLineRoom {
  return {
    headerPx,
    controlsPx: 110,
    tabsPx: 160,
    partPx: { mode: 0, graphics: 180, utc: 110, link: 100, ...partPx },
    gapPx: 16,
    paddingPx: 12,
    remPx: 16,
  };
}

// The whole line, 12 + 180 + 16 + 110 + 16 + 100 + 12 = 446 px: it stands beside the tabs, the
// controls and 2rem of empty header at 446 + 160 + 110 + 32 = 748 px.
describe("a popout's status line in a narrow header", () => {
  it("keeps every part where the header holds them all with 2rem to spare", () => {
    expect([partsGivingWay(room(748), 0), partsGivingWay(room(747), 0)]).toEqual([0, 1]);
  });

  it("gives way the time first, then the graphics mode banner, then the link status", () => {
    // Without the time the line is 320 px (622 px with the tabs, the controls and 2rem); without
    // the graphics mode banner too, 124 px, which stands beside the controls alone, the tab strip
    // giving up its room, down to 234 px.
    expect([622, 621, 234, 233].map((headerPx) => partsGivingWay(room(headerPx), 0))).toEqual([
      1, 2, 2, 3,
    ]);
  });

  it("lets the tab strip give up its room before the link status goes", () => {
    // At 300 px the tabs, the line without the time and the banner, and the controls want 394 px:
    // the tabs clip, and the link status stays.
    expect(partsGivingWay(room(300), 0)).toBe(2);
  });

  it("brings a part back only once it would stand whole with 1rem to spare", () => {
    expect([
      partsGivingWay(room(748), 1),
      partsGivingWay(room(763), 1),
      partsGivingWay(room(764), 1),
      partsGivingWay(room(250), 3),
    ]).toEqual([1, 1, 0, 2]);
  });

  it("never gives the mode banner way", () => {
    const narrow = room(120, { mode: 140 });

    expect(partsGivingWay(narrow, 0)).toBe(3);
  });

  it("reckons a part that stands nowhere at nothing", () => {
    // No graphics mode: the time, the link and the gap between them, 12 + 110 + 16 + 100 + 12.
    expect(partsGivingWay(room(250 + 160 + 110 + 32, { graphics: 0 }), 0)).toBe(0);
  });
});
