import { describe, expect, it } from "vitest";

import { surfaceFromArgv, surfaceSwitch } from "./surfaceLaunch";

describe("the surface's launch switch", () => {
  it("reads main only from its switch, and the development console otherwise", () => {
    expect(surfaceFromArgv(["electron", surfaceSwitch("main")])).toBe("main");
    expect(surfaceFromArgv(["electron", surfaceSwitch("dev-console")])).toBe("dev-console");
    expect(surfaceFromArgv(["electron"])).toBe("dev-console");
    expect(surfaceFromArgv(["electron", "--hyperion-surface=popout"])).toBe("dev-console");
    expect(surfaceFromArgv(["electron", "--hyperion-surface=main-window"])).toBe("dev-console");
  });
});
