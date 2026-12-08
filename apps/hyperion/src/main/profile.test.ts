import { join } from "node:path";

import { describe, expect, it } from "vitest";

import {
  DEFAULT_PROFILE,
  parseProfileName,
  profileTitle,
  resolveProfile,
  USER_DATA_DIR_SWITCH,
} from "./profile";

/** Electron's own `userData`, as `app.getPath` gives it before any `setPath`. */
const USER_DATA = join("/home", "pilot", ".config", "hyperion");

describe("the launch's profile", () => {
  it("keeps Electron's directory for the default profile", () => {
    for (const profile of [undefined, DEFAULT_PROFILE]) {
      expect(resolveProfile({ profile, userData: USER_DATA, userDataSwitch: false })).toEqual({
        kind: "profile",
        name: DEFAULT_PROFILE,
        userData: USER_DATA,
      });
    }
  });

  it("puts a named profile in profiles/<name>/", () => {
    expect(
      resolveProfile({ profile: "bridge", userData: USER_DATA, userDataSwitch: false }),
    ).toEqual({ kind: "profile", name: "bridge", userData: join(USER_DATA, "profiles", "bridge") });
  });

  it("takes --user-data-dir as the default profile's directory, and refuses --profile beside it", () => {
    const given = join("/tmp", "check-profile");

    expect(resolveProfile({ profile: undefined, userData: given, userDataSwitch: true })).toEqual({
      kind: "profile",
      name: DEFAULT_PROFILE,
      userData: given,
    });
    for (const profile of ["bridge", DEFAULT_PROFILE]) {
      expect(resolveProfile({ profile, userData: given, userDataSwitch: true })).toEqual({
        kind: "refused",
        reason: `--profile and --${USER_DATA_DIR_SWITCH} both name the launch's directory; give one`,
      });
    }
  });

  it("names --profile and its name in a refused name's reason", () => {
    expect(
      resolveProfile({ profile: "Bridge", userData: USER_DATA, userDataSwitch: false }),
    ).toEqual({
      kind: "refused",
      reason:
        "--profile Bridge: a profile's name is 1 to 32 lower-case letters, digits and hyphens, starting and ending with a letter or digit",
    });
  });

  it("names a profile other than default in the title", () => {
    expect(profileTitle("HYPERION", DEFAULT_PROFILE)).toBe("HYPERION");
    expect(profileTitle("HYPERION", "bridge")).toBe("HYPERION — bridge");
    expect(profileTitle("HYPERION DEVELOPMENT CONSOLE", "helm-2")).toBe(
      "HYPERION DEVELOPMENT CONSOLE — helm-2",
    );
  });
});

describe("a profile's name", () => {
  it.each(["a", "9", "helm-2", "a".repeat(32), "con-1", "com10", "console"])(
    "takes %j, lower-case letters, digits and hyphens",
    (name) => {
      expect(parseProfileName(name)).toEqual({ kind: "name", name });
    },
  );

  it("refuses a name that is not lower-case letters, digits and hyphens, or that names a Windows device", () => {
    const shape =
      "a profile's name is 1 to 32 lower-case letters, digits and hyphens, starting and ending with a letter or digit";
    for (const name of [
      "",
      "Bridge",
      "a".repeat(33),
      "-helm",
      "helm-",
      "helm_2",
      "helm.2",
      "../x",
      "a/b",
      "a\\b",
      "helm 2",
      "étoile",
    ]) {
      expect(parseProfileName(name)).toEqual({ kind: "refused", reason: shape });
    }
    for (const name of ["con", "prn", "aux", "nul", "com0", "com1", "com9", "lpt0", "lpt9"]) {
      expect(parseProfileName(name)).toEqual({
        kind: "refused",
        reason: `${name} names a Windows device, which no directory may be called`,
      });
    }
  });
});
