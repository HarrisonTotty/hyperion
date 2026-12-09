import { describe, expect, it } from "vitest";

import INDEX_PAGE from "../index.html?raw";
import POPOUT_PAGE from "../public/popout.html?raw";

/** The content of a page's `Content-Security-Policy` meta tag, or `null` where it has none. */
function policyOf(page: string): string | null {
  const meta = /<meta\s+http-equiv="Content-Security-Policy"\s+content="([^"]*)"/u.exec(page);
  return meta?.[1] ?? null;
}

describe("the popout page", () => {
  it("has the main page's Content Security Policy", () => {
    const policy = policyOf(POPOUT_PAGE);

    expect([policy, policy === null ? null : policy === policyOf(INDEX_PAGE)]).toEqual([
      expect.stringContaining("script-src 'self'"),
      true,
    ]);
  });

  it("runs no script", () => {
    expect([
      /<script\b/iu.test(POPOUT_PAGE),
      /\son[a-z]+\s*=/iu.test(POPOUT_PAGE),
      /javascript:/iu.test(POPOUT_PAGE),
    ]).toEqual([false, false, false]);
  });
});
