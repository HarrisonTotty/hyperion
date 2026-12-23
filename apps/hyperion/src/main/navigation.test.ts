import { describe, expect, it, vi } from "vitest";

import { type GuardedContents, guardWindow, isSafeExternalUrl, isSameDocument } from "./navigation";

describe("isSafeExternalUrl", () => {
  it.each(["https://example.com/docs", "http://example.com"])("allows the web link %s", (url) => {
    expect(isSafeExternalUrl(url)).toBe(true);
  });

  it.each(["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "not a url", ""])(
    "rejects %s",
    (url) => {
      expect(isSafeExternalUrl(url)).toBe(false);
    },
  );
});

describe("isSameDocument", () => {
  const page = "file:///opt/hyperion/renderer/index.html";

  it("allows a reload of the current page", () => {
    expect(isSameDocument(page, page)).toBe(true);
  });

  it("allows a fragment change", () => {
    expect(isSameDocument(`${page}#helm`, page)).toBe(true);
  });

  it("rejects another local file", () => {
    expect(isSameDocument("file:///etc/passwd", page)).toBe(false);
  });

  it("rejects a remote page", () => {
    expect(isSameDocument("https://example.com/", "http://localhost:5173/")).toBe(false);
  });

  it("allows a reload of the scheme's page and refuses another of its files", () => {
    const built = "app://hyperion/index.html";
    expect([
      isSameDocument(built, built),
      isSameDocument(`${built}#helm`, built),
      isSameDocument("app://hyperion/smoke.html", built),
      isSameDocument("app://hyperion/assets/index-abc.js", built),
    ]).toEqual([true, true, false, false]);
  });

  it("rejects an unparseable target", () => {
    expect(isSameDocument("not a url", page)).toBe(false);
  });
});

/** A window's contents as {@link guardWindow} sees them, its page `url`, keeping what it was given. */
class FakeContents implements GuardedContents {
  openHandler: ((details: { readonly url: string }) => { action: "deny" }) | null = null;
  navigate: ((event: { preventDefault(): void }, url: string) => void) | null = null;

  constructor(readonly url: string) {}

  setWindowOpenHandler(handler: (details: { readonly url: string }) => { action: "deny" }): void {
    this.openHandler = handler;
  }

  on(
    _event: "will-navigate",
    listener: (event: { preventDefault(): void }, url: string) => void,
  ): this {
    this.navigate = listener;
    return this;
  }

  getURL(): string {
    return this.url;
  }
}

describe("guardWindow", () => {
  it("denies window.open, handing https links to the browser, and blocks navigation off the page", () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const page = "file:///opt/hyperion/renderer/index.html";
    const contents = new FakeContents(page);
    const opened: string[] = [];
    guardWindow(contents, (url) => {
      opened.push(url);
      return Promise.resolve();
    });

    const answers = ["https://example.com/docs", "file:///etc/passwd", "javascript:alert(1)"].map(
      (url) => contents.openHandler?.({ url }),
    );
    const blocked = [page, `${page}#helm`, "file:///etc/passwd", "https://example.com/"].map(
      (url) => {
        const preventDefault = vi.fn<() => void>();
        contents.navigate?.({ preventDefault }, url);
        return preventDefault.mock.calls.length > 0;
      },
    );

    expect([answers, opened, blocked]).toEqual([
      [{ action: "deny" }, { action: "deny" }, { action: "deny" }],
      ["https://example.com/docs"],
      [false, false, true, true],
    ]);
  });
});
