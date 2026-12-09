import { describe, expect, it } from "vitest";

import { secondWindow } from "../test/secondWindow";
import { isTextEntry } from "./textEntry";

describe("isTextEntry", () => {
  it("takes a field in a second window's document for text entry", () => {
    const { document } = secondWindow();
    const field = (html: string): Element | null => {
      const holder = document.createElement("div");
      holder.innerHTML = html;
      return holder.firstElementChild;
    };

    expect([
      isTextEntry(field("<input>")),
      isTextEntry(field('<input type="search">')),
      isTextEntry(field("<textarea></textarea>")),
      isTextEntry(field("<select></select>")),
      isTextEntry(field('<input type="checkbox">')),
      isTextEntry(field("<button></button>")),
    ]).toEqual([true, true, true, true, false, false]);
  });
});
