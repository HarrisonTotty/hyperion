import { describe, expect, it } from "vitest";

import { developmentBuildFromArgv, developmentBuildSwitch } from "./developmentBuildLaunch";

describe("the development build's launch switch", () => {
  it("reads the switch main sets", () => {
    expect(developmentBuildFromArgv(["electron", developmentBuildSwitch(true)])).toBe(true);
    expect(developmentBuildFromArgv(["electron", developmentBuildSwitch(false)])).toBe(false);
    expect(developmentBuildFromArgv(["electron", "--hyperion-development-build=yes"])).toBe(false);
  });

  it("reads a launch without it as a built run", () => {
    expect(developmentBuildFromArgv(["electron"])).toBe(false);
  });
});
