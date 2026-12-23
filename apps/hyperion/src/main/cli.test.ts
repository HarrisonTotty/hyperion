import { CommanderError } from "commander";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PERF_SCENE_IDS } from "@hyperion/perf";

import {
  type ClientArgs,
  DEFAULT_ADDRESS,
  DEFAULT_PERF_REPETITIONS,
  DEFAULT_PORT,
  ENV_PERF_CONTROL,
  ENV_PERF_FORCE,
  ENV_PERF_OUT,
  ENV_PERF_REPS,
  ENV_PERF_RUN,
  ENV_SERVER_ADDR,
  ENV_SERVER_PORT,
  isOrdinaryLaunch,
  PERF_ENV,
  parseClientArgs,
  quitsWithLastWindow,
  serverUrlOf,
  userArgs,
} from "./cli";
import { leverNamed } from "./macProfile";
import { DEFAULT_SPIKE_SEED } from "../preload/spikeLaunch";

const VERSION = "1.2.3";

/** Everything commander wrote to the terminal, which the tests capture instead of printing. */
const written: string[] = [];

function parse(args: readonly string[]): ClientArgs {
  return parseClientArgs(args, VERSION);
}

function url(args: readonly string[]): string {
  return serverUrlOf(parse(args));
}

/** The error `args` are refused with. */
function refusal(args: readonly string[]): CommanderError {
  try {
    parse(args);
  } catch (error) {
    if (error instanceof CommanderError) {
      return error;
    }
    throw error;
  }
  throw new Error(`${args.join(" ")} was accepted`);
}

/** A served world's universe and body, as place-ship's placement names them (R10.T15.b). */
const UNIVERSE = "3504954ff4feabf4";
const BODY = "61ffd967fe000023.0100";

describe("the client's command line", () => {
  beforeEach(() => {
    written.length = 0;
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation((chunk) => {
        written.push(String(chunk));
        return true;
      });
    }
    // A variable set where the tests run must not change their outcome.
    vi.stubEnv(ENV_SERVER_ADDR, undefined);
    vi.stubEnv(ENV_SERVER_PORT, undefined);
    for (const name of PERF_ENV) {
      vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("links to a server on this machine when given nothing", () => {
    expect(parse([])).toEqual({
      address: DEFAULT_ADDRESS,
      port: DEFAULT_PORT,
      setting: "high",
      framePacing: "display",
    });
    expect(url([])).toBe("ws://127.0.0.1:7878/ws");
  });

  it("offers the planet viewer on a packaged client with --planet-viewer, and only then", () => {
    expect(parse(["--planet-viewer"]).planetViewer).toBe(true);
    expect(parse([])).not.toHaveProperty("planetViewer");
  });

  it.each([
    ["--address", "--port"],
    ["-a", "-p"],
  ])("reads the address and the port from %s and %s", (address, port) => {
    expect(url([address, "10.0.0.5", port, "9100"])).toBe("ws://10.0.0.5:9100/ws");
  });

  it("reads an option joined to its value by an equals sign", () => {
    expect(url(["--address=10.0.0.5", "--port=9100"])).toBe("ws://10.0.0.5:9100/ws");
  });

  it.each(["::1", "[::1]"])("accepts the IPv6 address %s", (address) => {
    expect(url([`--address=${address}`])).toBe("ws://[::1]:7878/ws");
  });

  it("accepts a host name, in the case a URL is written in", () => {
    expect(url(["--address=Bridge.Lan"])).toBe("ws://bridge.lan:7878/ws");
  });

  it("falls back to the variables", () => {
    vi.stubEnv(ENV_SERVER_ADDR, "10.0.0.5");
    vi.stubEnv(ENV_SERVER_PORT, "9100");

    expect(url([])).toBe("ws://10.0.0.5:9100/ws");
  });

  it("prefers an option given on the command line to its variable", () => {
    vi.stubEnv(ENV_SERVER_ADDR, "10.0.0.5");
    vi.stubEnv(ENV_SERVER_PORT, "9100");

    expect(url(["--address=192.168.1.2", "--port=7878"])).toBe("ws://192.168.1.2:7878/ws");
  });

  it.each(["ws://10.0.0.5", "10.0.0.5:7878", "10.0.0.5/ws", "127.1", "operator@10.0.0.5", ""])(
    "refuses the address %s, which is no bare address",
    (address) => {
      expect(refusal([`--address=${address}`]).code).toBe("commander.invalidArgument");
    },
  );

  it.each(["0", "65536", "-1", "1.5", "http"])("refuses the port %s", (port) => {
    expect(refusal([`--port=${port}`]).code).toBe("commander.invalidArgument");
  });

  it("names the variable a value it cannot use came from", () => {
    vi.stubEnv(ENV_SERVER_PORT, "http");

    expect(refusal([]).message).toContain(ENV_SERVER_PORT);
  });

  it("offers the help, which names every option, its default and its variable", () => {
    const help = refusal(["--help"]);

    expect([help.code, help.exitCode]).toEqual(["commander.helpDisplayed", 0]);
    const text = written.join("");
    for (const mention of [
      "--address",
      "--port",
      DEFAULT_ADDRESS,
      String(DEFAULT_PORT),
      ENV_SERVER_ADDR,
      ENV_SERVER_PORT,
      "--weathered",
      "--atmosphere",
      "--inspection",
    ]) {
      expect(text).toContain(mention);
    }
  });

  it("offers the version", () => {
    const version = refusal(["--version"]);

    expect([version.code, version.exitCode]).toEqual(["commander.version", 0]);
    expect(written.join("")).toContain(VERSION);
  });

  it("ignores the switches Chromium, Electron and electron-vite add", () => {
    expect(url(["--no-sandbox", "--inspect", "5858", "--port=9100", "."])).toBe(
      "ws://127.0.0.1:9100/ws",
    );
  });

  it("reports a usage error as an exit code of 1", () => {
    expect(refusal(["--port=0"]).exitCode).toBe(1);
  });
});

describe("the descent spike's options", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
  });

  it("gives no spike on an ordinary launch", () => {
    expect(parse([]).spike).toBeUndefined();
  });

  it("takes the flag alone with its defaults", () => {
    expect(parse(["--descent-spike"]).spike).toEqual({
      setting: "high",
      seed: DEFAULT_SPIKE_SEED,
      smoke: false,
      out: null,
      workers: null,
      vertexPath: null,
      normals: null,
      ridged: "off",
      dawnSafety: "on",
      capture: null,
      traceProfile: "off",
      world: "test-planet",
      style: null,
    });
  });

  it("takes every option", () => {
    expect(
      parse([
        "--descent-spike",
        "--setting",
        "low",
        "--seed",
        "18446744073709551615",
        "--smoke",
        "--out",
        "/data/out",
        "--workers",
        "3",
        "--vertex-path",
        "face-differences",
        "--normals",
        "mesh",
        "--ridged",
        "on",
        "--dawn-safety",
        "off",
        "--capture",
        "/data/capture",
        "--trace-profile",
        "on",
      ]).spike,
    ).toEqual({
      setting: "low",
      seed: "18446744073709551615",
      smoke: true,
      out: "/data/out",
      workers: 3,
      vertexPath: "face-differences",
      normals: "mesh",
      ridged: "on",
      dawnSafety: "off",
      capture: "/data/capture",
      traceProfile: "on",
      world: "test-planet",
      style: null,
    });
  });

  it("measures the terrain world's sizes with --sizes on", () => {
    expect(
      parse(["--descent-spike", "--world", "terrain-test", "--smoke", "--sizes", "on"]).spike,
    ).toMatchObject({ world: "terrain-test", sizes: "on" });
  });

  it.each([[[]], [["--sizes", "off"]]] as const)(
    "holds no sizes in the launch with %j, so that it is as before the option",
    (sizes) => {
      expect(
        parse(["--descent-spike", "--world", "terrain-test", "--smoke", ...sizes]).spike,
      ).not.toHaveProperty("sizes");
    },
  );

  it("skips the horizon map with --horizon off, the A/B's (R10.T15.b)", () => {
    expect(
      parse(["--descent-spike", "--world", "terrain-test", "--horizon", "off"]).spike,
    ).toMatchObject({ world: "terrain-test", style: "photorealistic", horizon: "off" });
  });

  it.each([[[]], [["--horizon", "on"]]] as const)(
    "holds no horizon in the launch with %j, so that it is as before the option",
    (horizon) => {
      expect(
        parse(["--descent-spike", "--world", "terrain-test", ...horizon]).spike,
      ).not.toHaveProperty("horizon");
    },
  );

  it("takes --sizes off over the test planet, which measures nothing", () => {
    const { spike } = parse(["--descent-spike", "--sizes", "off"]);
    expect(spike).toMatchObject({ world: "test-planet" });
    expect(spike).not.toHaveProperty("sizes");
  });

  it.each([
    [[], "photorealistic"],
    [["--style", "photorealistic"], "photorealistic"],
    [["--style", "wireframe"], "wireframe"],
  ] as const)("flies the terrain world with %j, in the style %s", (style, drawn) => {
    expect(
      parse(["--descent-spike", "--world", "terrain-test", "--ridged", "off", ...style]).spike,
    ).toMatchObject({ world: "terrain-test", style: drawn, ridged: "off" });
  });

  it("flies a served world named by its universe and body (R10.T15.b)", () => {
    const { spike } = parse([
      "--descent-spike",
      "--world",
      "served",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--style",
      "wireframe",
      "--sizes",
      "on",
    ]);
    expect(spike).toMatchObject({
      world: "served",
      served: { universe: UNIVERSE, body: BODY },
      style: "wireframe",
      sizes: "on",
    });
  });

  it("names no served world on any other world's launch", () => {
    expect(parse(["--descent-spike", "--world", "terrain-test"]).spike).not.toHaveProperty(
      "served",
    );
  });

  it("takes the test planet by its name, recording no style for its SPIKE LIT main view", () => {
    expect(parse(["--descent-spike", "--world", "test-planet"]).spike).toMatchObject({
      world: "test-planet",
      style: null,
    });
  });

  it.each([
    [["--style", "wireframe"], "--style is an option of a generated world"],
    [["--world", "test-planet", "--style", "photorealistic"], "SPIKE LIT"],
    [["--world", "terrain-test", "--ridged", "on"], "the ridges are the test planet's"],
    [
      ["--world", "terrain-test", "--vertex-path", "face-differences"],
      "--vertex-path does not fit",
    ],
    [["--world", "terrain-test", "--normals", "mesh"], "--normals does not fit"],
    [["--sizes", "on"], "--sizes on is an option of a generated world"],
    [["--world", "served", "--universe", UNIVERSE], "--world served needs --universe and --body"],
    [["--world", "served", "--body", BODY], "--world served needs --universe and --body"],
    [["--universe", UNIVERSE, "--body", BODY], "--universe is an option of --world served"],
    [["--world", "terrain-test", "--body", BODY], "--body is an option of --world served"],
    [
      ["--world", "served", "--universe", UNIVERSE, "--body", BODY, "--ridged", "on"],
      "--ridged on does not fit --world served",
    ],
    [
      ["--world", "served", "--universe", UNIVERSE, "--body", BODY, "--normals", "mesh"],
      "--normals does not fit --world served",
    ],
    [["--world", "test-planet", "--sizes", "on"], "the terrain session's caches"],
    [["--horizon", "off"], "the test planet's bakes make no horizon map"],
    [
      ["--world", "terrain-test", "--style", "wireframe", "--horizon", "off"],
      "the wireframe's bakes skip the horizon map already",
    ],
  ])("refuses %j on its world", (args, reason) => {
    const error = refusal(["--descent-spike", ...args]);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain(reason);
  });

  it.each([
    ["--setting", "medium"],
    ["--seed", "18446744073709551616"],
    ["--seed", "-1"],
    ["--seed", "07"],
    ["--workers", "0"],
    ["--workers", "65"],
    ["--vertex-path", "offsets"],
    ["--normals", "triple"],
    ["--ridged", "yes"],
    ["--dawn-safety", "maybe"],
    ["--trace-profile", "yes"],
    ["--world", "earth"],
    ["--style", "lit"],
    ["--sizes", "yes"],
    ["--horizon", "skipped"],
    ["--universe", "Dev Fixture"],
    ["--universe", "00000000000004D2"],
    ["--body", "61ffd967fe000023"],
  ])("refuses %s %s", (name, value) => {
    expect(refusal(["--descent-spike", name, value]).exitCode).toBe(1);
  });

  it("refuses baked offsets on the low setting, whose cache they do not fit", () => {
    const error = refusal([
      "--descent-spike",
      "--setting",
      "low",
      "--vertex-path",
      "baked-offsets",
    ]);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("low setting");
  });

  it.each([
    ["--seed", "7"],
    ["--smoke"],
    ["--out", "/data/out"],
    ["--workers", "2"],
    ["--vertex-path", "baked-offsets"],
    ["--normals", "mesh"],
    ["--ridged", "on"],
    ["--dawn-safety", "off"],
    ["--capture", "/data/capture"],
    ["--trace-profile", "on"],
    ["--world", "terrain-test"],
    ["--style", "wireframe"],
    ["--sizes", "on"],
    ["--horizon", "off"],
    ["--universe", "3504954ff4feabf4"],
    ["--body", "61ffd967fe000023.0100"],
  ])("refuses %s without --descent-spike", (...option) => {
    const error = refusal(option);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("--descent-spike");
  });
});

describe("the several-views check's options", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
  });

  it("gives no check on an ordinary launch", () => {
    expect(parse([]).viewsCheck).toBeUndefined();
  });

  it("takes the flag alone with its defaults, and no spike", () => {
    const args = parse(["--views-check"]);
    expect(args.viewsCheck).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "several-views",
      fixture: "terrain-test",
    });
    expect(args.spike).toBeUndefined();
  });

  it("takes the setting, the smoke and the directory it shares with the spike", () => {
    expect(
      parse(["--views-check", "--setting", "low", "--smoke", "--out", "/data/out"]).viewsCheck,
    ).toEqual({
      setting: "low",
      smoke: true,
      out: "/data/out",
      run: "several-views",
      fixture: "terrain-test",
    });
  });

  it("takes --terrain, the terrain run (R10.T16.d), at its setting", () => {
    expect(parse(["--views-check", "--terrain", "--setting", "low", "--smoke"]).viewsCheck).toEqual(
      { setting: "low", smoke: true, out: null, run: "terrain", fixture: "terrain-test" },
    );
  });

  it("takes --handover, the terrain run's hand-over check (R10.T10.g), beside --terrain", () => {
    expect(
      parse(["--views-check", "--terrain", "--handover", "--setting", "low"]).viewsCheck,
    ).toEqual({
      setting: "low",
      smoke: false,
      out: null,
      run: "handover",
      fixture: "terrain-test",
    });
  });

  it("checks the hand-over on a served world named by its universe and body (R10.T15.b)", () => {
    expect(
      parse(["--views-check", "--terrain", "--handover", "--universe", UNIVERSE, "--body", BODY])
        .viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "handover",
      fixture: "terrain-test",
      served: { universe: UNIVERSE, body: BODY },
    });
  });

  it.each([
    [["--terrain", "--universe", UNIVERSE, "--body", BODY], "options of --terrain --handover"],
    [["--universe", UNIVERSE, "--body", BODY], "options of --terrain --handover"],
    [["--terrain", "--handover", "--universe", UNIVERSE], "needs --universe and --body"],
    [["--terrain", "--handover", "--body", BODY], "needs --universe and --body"],
    [
      ["--terrain", "--handover", "--weathered", "--universe", UNIVERSE, "--body", BODY],
      "--weathered does not fit a served world",
    ],
  ])("refuses a served world on %j", (args, reason) => {
    const error = refusal(["--views-check", ...args]);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain(reason);
  });

  it.each([
    [["--views-check", "--terrain", "--weathered"], "terrain"],
    [["--views-check", "--terrain", "--handover", "--weathered"], "handover"],
  ] as const)(
    "takes --weathered, TEST MOON weathered's field (R10.T1.c), beside --terrain: %j",
    (args, run) => {
      expect(parse(args).viewsCheck).toEqual({
        setting: "high",
        smoke: false,
        out: null,
        run,
        fixture: "terrain-test-weathered",
      });
    },
  );

  it("takes --whole <FILE>, TEST MOON's whole body (R10.T14.c), beside --terrain", () => {
    expect(
      parse(["--views-check", "--terrain", "--whole", "/tmp/whole.golden"]).viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "terrain",
      fixture: "terrain-test-whole",
      wholeField: "/tmp/whole.golden",
    });
  });

  it.each([
    [
      ["--views-check", "--whole", "f"],
      "error: --whole is an option of --terrain, which was not given",
    ],
    [
      ["--views-check", "--terrain", "--weathered", "--whole", "f"],
      "error: --whole and --weathered are separate fields; give one",
    ],
    [
      ["--views-check", "--terrain", "--handover", "--whole", "f"],
      "error: --whole is an option of the terrain run, not its hand-over check: the whole body has no survey edge to hand over across",
    ],
  ] as const)("refuses --whole outside the plain terrain run: %j", (args, message) => {
    const error = refusal(args);
    expect([error.exitCode, error.message]).toEqual([1, message]);
  });

  it.each([
    [["--views-check", "--weathered"]],
    [["--views-check", "--weathered", "--smoke"]],
    [["--weathered"]],
    [["--descent-spike", "--weathered"]],
  ])("refuses --weathered without --terrain: %j", (args) => {
    const error = refusal(args);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --weathered is an option of --terrain, which was not given",
    ]);
  });

  it.each([
    [["--views-check", "--handover"]],
    [["--handover"]],
    [["--descent-spike", "--handover"]],
  ])("refuses --handover without --terrain: %j", (args) => {
    const error = refusal(args);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("--handover is an option of --terrain");
  });

  it.each([[["--terrain"]], [["--descent-spike", "--terrain"]], [["--terrain", "--smoke"]]])(
    "refuses --terrain without --views-check: %j",
    (args) => {
      const error = refusal(args);
      expect(error.exitCode).toBe(1);
      expect(error.message).toContain("--terrain is an option of --views-check");
    },
  );

  it("takes --atmosphere, the atmosphere run (R08.T10.b), at its setting", () => {
    expect(
      parse(["--views-check", "--atmosphere", "--setting", "low", "--smoke"]).viewsCheck,
    ).toEqual({
      setting: "low",
      smoke: true,
      out: null,
      run: "atmosphere",
      fixture: "terrain-test",
    });
  });

  it("gives an --atmosphere launch its own setting", () => {
    expect(parse(["--views-check", "--atmosphere", "--setting", "low"]).setting).toBe("low");
  });

  it.each([
    [["--atmosphere"]],
    [["--atmosphere", "--smoke"]],
    [["--descent-spike", "--atmosphere"]],
  ])("refuses --atmosphere without --views-check: %j", (args) => {
    const error = refusal(args);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --atmosphere is an option of --views-check, which was not given",
    ]);
  });

  it.each([
    [["--views-check", "--atmosphere", "--terrain"]],
    [["--views-check", "--atmosphere", "--terrain", "--handover"]],
    [["--views-check", "--atmosphere", "--terrain", "--weathered"]],
    [["--atmosphere", "--terrain"]],
  ])("refuses --atmosphere with --terrain, a separate run: %j", (args) => {
    const error = refusal(args);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --atmosphere and --terrain are separate runs; give one",
    ]);
  });

  it.each([
    [["--views-check", "--atmosphere", "--handover"], "--handover"],
    [["--views-check", "--atmosphere", "--weathered"], "--weathered"],
  ] as const)("refuses %j as an option of a --terrain that was not given", (args, option) => {
    const error = refusal(args);
    expect([error.exitCode, error.message]).toEqual([
      1,
      `error: ${option} is an option of --terrain, which was not given`,
    ]);
  });

  it("takes --inspection, the inspection run (the owner's request), with its body", () => {
    expect(
      parse(["--views-check", "--inspection", "--universe", UNIVERSE, "--body", BODY]).viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "inspection",
      fixture: "terrain-test",
      served: { universe: UNIVERSE, body: BODY },
    });
  });

  it("takes --planet-viewer beside --views-check as the planet viewer run (plan R15, T6)", () => {
    expect(parse(["--views-check", "--planet-viewer"]).viewsCheck).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "planet-viewer",
      fixture: "terrain-test",
    });
  });

  it("takes --randomize, the planet viewer run's RANDOMIZE draws, beside --planet-viewer alone", () => {
    expect(
      parse(["--views-check", "--planet-viewer", "--randomize", "8"]).viewsCheck,
    ).toMatchObject({ run: "planet-viewer", randomize: 8 });
    const without = refusal(["--views-check", "--randomize", "8"]);
    expect([without.exitCode, without.message]).toEqual([
      1,
      "error: --randomize is an option of --views-check --planet-viewer, which was not given",
    ]);
    expect(refusal(["--views-check", "--planet-viewer", "--randomize", "33"]).exitCode).toBe(1);
    expect(refusal(["--views-check", "--planet-viewer", "--randomize", "0"]).exitCode).toBe(1);
  });

  it("refuses the planet viewer run beside another run", () => {
    const error = refusal(["--views-check", "--planet-viewer", "--terrain"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --planet-viewer is a run of its own beside --views-check; give it alone",
    ]);
  });

  it("takes --look, the hand-over check's one look (R10.T15.b.2)", () => {
    expect(
      parse([
        "--views-check",
        "--terrain",
        "--handover",
        "--universe",
        UNIVERSE,
        "--body",
        BODY,
        "--look",
        "handover-terminator",
      ]).viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "handover",
      fixture: "terrain-test",
      served: { universe: UNIVERSE, body: BODY },
      look: "handover-terminator",
    });
  });

  it("takes --look handover-halo on a weathered launch, the halo's look no run takes unnamed (R10.T1.c)", () => {
    expect(
      parse(["--views-check", "--terrain", "--handover", "--weathered", "--look", "handover-halo"])
        .viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "handover",
      fixture: "terrain-test-weathered",
      look: "handover-halo",
    });
  });

  it("refuses --look handover-halo on a served world, whose crater it does not name", () => {
    const error = refusal([
      "--views-check",
      "--terrain",
      "--handover",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--look",
      "handover-halo",
    ]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --look handover-halo centres a crater of TERRAIN TEST's moon, not a served world's",
    ]);
  });

  it("refuses --look without --handover", () => {
    const error = refusal(["--views-check", "--terrain", "--look", "handover-30"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --look is an option of --handover, which was not given",
    ]);
  });

  it("refuses a look the hand-over check does not make", () => {
    const error = refusal(["--views-check", "--terrain", "--handover", "--look", "handover-45"]);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("handover-45");
  });

  it("has the terrain run record its GPU time by pass with --hyperion-gpu-timing (R14's Mac measurements)", () => {
    expect([
      parse(["--views-check", "--terrain", "--hyperion-gpu-timing"]).viewsCheck,
      parse(["--views-check", "--terrain"]).viewsCheck?.passTimes,
      parse(["--views-check", "--hyperion-gpu-timing"]).viewsCheck?.passTimes,
      parse(["--views-check", "--terrain", "--handover", "--hyperion-gpu-timing"]).viewsCheck
        ?.passTimes,
    ]).toEqual([
      {
        setting: "high",
        smoke: false,
        out: null,
        run: "terrain",
        fixture: "terrain-test",
        passTimes: true,
      },
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("takes --timing, the inspection run's frame profile (the owner's report)", () => {
    expect(
      parse(["--views-check", "--inspection", "--universe", UNIVERSE, "--body", BODY, "--timing"])
        .viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "inspection",
      fixture: "terrain-test",
      served: { universe: UNIVERSE, body: BODY },
      timing: true,
    });
  });

  it.each([
    "sky-off",
    "transmittance-off",
    "per-pixel",
    "surface-grey",
    "edge-off",
    "limb-off",
    "aerial-off",
    "discs-off",
    "scene-only",
  ] as const)(
    "takes --composite-probe %s, the frame profile's probe of the composite (the owner's priority)",
    (probe) => {
      expect(
        parse([
          "--views-check",
          "--inspection",
          "--universe",
          UNIVERSE,
          "--body",
          BODY,
          "--timing",
          "--composite-probe",
          probe,
        ]).viewsCheck,
      ).toEqual({
        setting: "high",
        smoke: false,
        out: null,
        run: "inspection",
        fixture: "terrain-test",
        served: { universe: UNIVERSE, body: BODY },
        timing: true,
        compositeProbe: probe,
      });
    },
  );

  it.each([
    [["--views-check", "--inspection", "--universe", UNIVERSE, "--body", BODY]],
    [["--composite-probe", "sky-off"]],
  ] as const)("refuses --composite-probe without the frame profile after %j", (args) => {
    const error = refusal([...args, "--composite-probe", "sky-off"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --composite-probe is an option of --timing, which was not given",
    ]);
  });

  it("takes --count-gpu-calls, the frame profile's count of WebGPU calls (plan R14)", () => {
    expect(
      parse([
        "--views-check",
        "--inspection",
        "--universe",
        UNIVERSE,
        "--body",
        BODY,
        "--timing",
        "--count-gpu-calls",
      ]).viewsCheck,
    ).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "inspection",
      fixture: "terrain-test",
      served: { universe: UNIVERSE, body: BODY },
      timing: true,
      countGpuCalls: true,
    });
  });

  it("refuses --count-gpu-calls without the frame profile", () => {
    const error = refusal([
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--count-gpu-calls",
    ]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --count-gpu-calls is an option of --timing, which was not given",
    ]);
  });

  it("takes --march-probe centre, beside --composite-probe or alone (R08.T8.d)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
      "--march-probe",
      "centre",
    ];
    expect(parse([...profile, "--count-gpu-calls"]).viewsCheck).toMatchObject({
      countGpuCalls: true,
      marchProbe: "centre",
    });
    expect([
      parse(profile).viewsCheck,
      parse([...profile, "--composite-probe", "per-pixel"]).viewsCheck,
    ]).toEqual([
      {
        setting: "high",
        smoke: false,
        out: null,
        run: "inspection",
        fixture: "terrain-test",
        served: { universe: UNIVERSE, body: BODY },
        timing: true,
        marchProbe: "centre",
      },
      {
        setting: "high",
        smoke: false,
        out: null,
        run: "inspection",
        fixture: "terrain-test",
        served: { universe: UNIVERSE, body: BODY },
        timing: true,
        compositeProbe: "per-pixel",
        marchProbe: "centre",
      },
    ]);
  });

  it("takes --march-cover, --limb-rays and --march-sources, the frame profile's levers over its setting's (R08.T8.d, R08.T8.e)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect([
      parse([...profile, "--march-cover", "tiles"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--limb-rays", "packed"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--march-cover", "area", "--limb-rays", "per-texel"]).viewsCheck
        ?.atmosphereLevers,
      parse([...profile, "--march-sources", "per-step"]).viewsCheck?.atmosphereLevers,
      parse(profile).viewsCheck?.atmosphereLevers,
    ]).toEqual([
      { marchCover: "tiles" },
      { limbRays: "packed" },
      { marchCover: "area", limbRays: "per-texel" },
      { marchSourceTransmittance: "per-step" },
      undefined,
    ]);
  });

  it("takes --surface-lobes and --decked-air-surface, the frame profile's lobe and decked-ground levers over its setting's (R08)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect([
      parse([...profile, "--surface-lobes", "extinguished"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--surface-lobes", "transmitted"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--decked-air-surface", "uniform"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--decked-air-surface", "departure", "--limb-rays", "packed"]).viewsCheck
        ?.atmosphereLevers,
    ]).toEqual([
      { surfaceLobes: "extinguished" },
      { surfaceLobes: "transmitted" },
      { deckedAirSurface: "uniform" },
      { limbRays: "packed", deckedAirSurface: "departure" },
    ]);
  });

  it("takes --cloud-volume, the frame profile's cloud volume's levers over the floor's step (R11.T7.c)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect([
      parse([...profile, "--cloud-volume", "stepped"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--cloud-volume", "full", "--limb-rays", "packed"]).viewsCheck
        ?.atmosphereLevers,
    ]).toEqual([{ cloudVolume: "stepped" }, { limbRays: "packed", cloudVolume: "full" }]);
  });

  it("takes --floor-air, how the frame profile's floor steps its air, or a probe that holds it (lane perf-air-mac)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect(
      [
        ["middle"],
        ["low"],
        ["held-own"],
        ["held-middle", "--limb-rays", "packed"],
        ["held-low"],
      ].map((rest) => parse([...profile, "--floor-air", ...rest]).viewsCheck?.atmosphereLevers),
    ).toEqual([
      { floorAir: "middle" },
      { floorAir: "low" },
      { floorAir: "held-own" },
      { limbRays: "packed", floorAir: "held-middle" },
      { floorAir: "held-low" },
    ]);
    const low = refusal([...profile, "--setting", "low", "--floor-air", "held-middle"]);
    expect([
      low.exitCode,
      low.message,
      parse([...profile, "--setting", "low", "--floor-air", "low"]).viewsCheck?.atmosphereLevers,
    ]).toEqual([
      1,
      "error: --floor-air steps or holds the high setting's air alone: the low setting has no frame-rate floor",
      { floorAir: "low" },
    ]);
  });

  it("takes --ocean, the frame profile's sea over the floor's step, either lever or both (R11.T8.c)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect([
      parse([...profile, "--ocean", "refraction=off,whitecaps=off"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--ocean", "whitecaps=on"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--ocean", "whitecaps=off,refraction=on", "--cloud-volume", "full"])
        .viewsCheck?.atmosphereLevers,
    ]).toEqual([
      { oceanRefraction: "off", oceanWhitecaps: "off" },
      { oceanWhitecaps: "on" },
      { cloudVolume: "full", oceanRefraction: "on", oceanWhitecaps: "off" },
    ]);
  });

  it.each([
    ["refraction", '"refraction" is not refraction=on|off or whitecaps=on|off'],
    ["refraction=half", '"refraction=half" is not refraction=on|off or whitecaps=on|off'],
    ["foam=off", '"foam=off" is not refraction=on|off or whitecaps=on|off'],
    ["refraction=on,refraction=off", "refraction is given twice"],
  ])("refuses --ocean %j, saying why (R11.T8.c)", (value, reason) => {
    const error = refusal([
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
      "--ocean",
      value,
    ]);
    expect([error.exitCode, error.message.includes(reason)]).toEqual([1, true]);
  });

  it("parses each side of the Mac pair ocean as the levers it names (R11.T8.c)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    const pair = leverNamed("ocean");
    expect([
      parse([...profile, ...(pair?.a ?? [])]).viewsCheck?.atmosphereLevers,
      parse([...profile, ...(pair?.b ?? [])]).viewsCheck?.atmosphereLevers,
    ]).toEqual([
      { oceanRefraction: "on", oceanWhitecaps: "on" },
      { oceanRefraction: "off", oceanWhitecaps: "off" },
    ]);
  });

  it("takes --cloud-volume-stepped and --cloud-march-reach, the cloud volume's floor form and its march's reach (perf-clouds-mac)", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect([
      parse([...profile, "--cloud-volume", "lowest", "--cloud-volume-stepped", "coarse"]).viewsCheck
        ?.atmosphereLevers,
      parse([...profile, "--cloud-march-reach", "near"]).viewsCheck?.atmosphereLevers,
      parse([...profile, "--cloud-volume-stepped", "levers", "--cloud-march-reach", "deck"])
        .viewsCheck?.atmosphereLevers,
    ]).toEqual([
      { cloudVolume: "lowest", cloudVolumeStepped: "coarse" },
      { cloudMarchReach: "near" },
      { cloudVolumeStepped: "levers", cloudMarchReach: "deck" },
    ]);
  });

  it.each([
    ["--march-cover", "tiles"],
    ["--limb-rays", "packed"],
    ["--march-sources", "table"],
    ["--surface-lobes", "extinguished"],
    ["--decked-air-surface", "uniform"],
    ["--cloud-volume", "lowest"],
    ["--floor-air", "middle"],
    ["--ocean", "refraction=off"],
    ["--cloud-volume-stepped", "coarse"],
    ["--cloud-march-reach", "near"],
  ] as const)(
    "refuses %s without the frame profile, or naming no value (R08.T8.d)",
    (flag, value) => {
      const inspection = ["--views-check", "--inspection", "--universe", UNIVERSE, "--body", BODY];
      const error = refusal([...inspection, flag, value]);
      expect([error.exitCode, error.message]).toEqual([
        1,
        `error: ${flag} is an option of --timing, which was not given`,
      ]);
      expect(refusal([...inspection, "--timing", flag, "whole"]).exitCode).toBe(1);
    },
  );

  it.each(["depth-zero", "one-source", "no-lobes"] as const)(
    "takes --march-probe %s, a probe of the step's sources (R08.T8.e)",
    (probe) => {
      const profile = [
        "--views-check",
        "--inspection",
        "--universe",
        UNIVERSE,
        "--body",
        BODY,
        "--timing",
        "--march-probe",
        probe,
      ];
      expect(parse(profile).viewsCheck?.marchProbe).toBe(probe);
    },
  );

  it("refuses --march-probe without the frame profile, or naming no probe (R08.T8.d)", () => {
    const inspection = ["--views-check", "--inspection", "--universe", UNIVERSE, "--body", BODY];
    const error = refusal([...inspection, "--march-probe", "centre"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --march-probe is an option of --timing, which was not given",
    ]);
    expect(refusal([...inspection, "--timing", "--march-probe", "nodes"]).exitCode).toBe(1);
  });

  it("refuses a --composite-probe that names no probe", () => {
    const error = refusal([
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
      "--composite-probe",
      "march-off",
    ]);
    expect(error.exitCode).toBe(1);
  });

  it.each([
    "transmittance-one",
    "planetshine-centre",
    "no-annuli",
    "per-fragment",
    "terrain-unshaded",
    "terrain-no-cascades",
    "terrain-no-horizon",
    "terrain-no-maturity",
    "no-ring-shadow",
  ] as const)(
    "takes --lit-probe %s, the frame profile's probe of the lit passes (R08.T9.b)",
    (probe) => {
      expect(
        parse([
          "--views-check",
          "--inspection",
          "--universe",
          UNIVERSE,
          "--body",
          BODY,
          "--timing",
          "--lit-probe",
          probe,
        ]).viewsCheck,
      ).toEqual({
        setting: "high",
        smoke: false,
        out: null,
        run: "inspection",
        fixture: "terrain-test",
        served: { universe: UNIVERSE, body: BODY },
        timing: true,
        litProbe: probe,
      });
    },
  );

  it.each([
    [["--views-check", "--inspection", "--universe", UNIVERSE, "--body", BODY]],
    [["--lit-probe", "no-annuli"]],
  ] as const)("refuses --lit-probe without the frame profile after %j", (args) => {
    const error = refusal([...args, "--lit-probe", "no-annuli"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --lit-probe is an option of --timing, which was not given",
    ]);
  });

  it("takes --instance-probe, the frame profile's test particles (R14.T5.d), and refuses it without the profile or past its most", () => {
    const profile = [
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
    ];
    expect(parse([...profile, "--instance-probe", "1000000"]).viewsCheck).toEqual({
      setting: "high",
      smoke: false,
      out: null,
      run: "inspection",
      fixture: "terrain-test",
      served: { universe: UNIVERSE, body: BODY },
      timing: true,
      instanceProbe: 1_000_000,
    });
    const without = refusal([...profile.slice(0, -1), "--instance-probe", "1000"]);
    expect([without.exitCode, without.message]).toEqual([
      1,
      "error: --instance-probe is an option of --timing, which was not given",
    ]);
    for (const count of ["0", "4194305", "1e6", "many"]) {
      expect(refusal([...profile, "--instance-probe", count]).exitCode).toBe(1);
    }
    const low = refusal([...profile, "--setting", "low", "--instance-probe", "1000"]);
    expect([low.exitCode, low.message]).toEqual([
      1,
      "error: --instance-probe draws on the high setting alone: the low setting makes no instance pipeline",
    ]);
  });

  it("refuses a --lit-probe that names no probe", () => {
    const error = refusal([
      "--views-check",
      "--inspection",
      "--universe",
      UNIVERSE,
      "--body",
      BODY,
      "--timing",
      "--lit-probe",
      "sky-off",
    ]);
    expect(error.exitCode).toBe(1);
  });

  it.each([
    [
      ["--views-check", "--timing"],
      "error: --timing is an option of --inspection, which was not given",
    ],
    [
      ["--views-check", "--atmosphere", "--timing"],
      "error: --timing is an option of --inspection, which was not given",
    ],
  ] as const)("refuses the frame profile without the inspection run %j", (args, message) => {
    const error = refusal([...args]);
    expect([error.exitCode, error.message]).toEqual([1, message]);
  });

  it.each([
    [["--views-check", "--inspection"], "error: the inspection run needs --universe and --body"],
    [
      ["--views-check", "--inspection", "--universe", UNIVERSE],
      "error: the inspection run needs --universe and --body",
    ],
    [
      ["--inspection", "--universe", UNIVERSE, "--body", BODY],
      "error: --inspection is an option of --views-check, which was not given",
    ],
    [
      ["--views-check", "--inspection", "--atmosphere"],
      "error: --inspection is a run of its own; give it alone",
    ],
    [
      ["--views-check", "--inspection", "--terrain", "--universe", UNIVERSE, "--body", BODY],
      "error: --inspection is a run of its own; give it alone",
    ],
  ] as const)("refuses the inspection run %j", (args, message) => {
    const error = refusal([...args]);
    expect([error.exitCode, error.message]).toEqual([1, message]);
  });

  it("draws the check's page at a device-pixel ratio of 1 unless --device-pixel-ratio is given", () => {
    expect([
      parse(["--views-check"]).viewsCheckPixelRatio,
      parse(["--views-check", "--device-pixel-ratio", "2"]).viewsCheckPixelRatio,
      parse([
        "--views-check",
        "--inspection",
        "--universe",
        UNIVERSE,
        "--body",
        BODY,
        "--device-pixel-ratio=3",
      ]).viewsCheckPixelRatio,
      parse([]).viewsCheckPixelRatio,
    ]).toEqual([1, 2, 3, undefined]);
  });

  it.each([["0"], ["1.5"], ["4"], ["two"]])("refuses a device-pixel ratio of %s", (ratio) => {
    expect(refusal(["--views-check", "--device-pixel-ratio", ratio]).exitCode).toBe(1);
  });

  it.each([[["--device-pixel-ratio", "2"]], [["--descent-spike", "--device-pixel-ratio", "2"]]])(
    "refuses --device-pixel-ratio without --views-check: %j",
    (args) => {
      expect(refusal(args).message).toBe(
        "error: --device-pixel-ratio is an option of --views-check, which was not given",
      );
    },
  );

  it("refuses --atmosphere with the descent spike as separate runs", () => {
    const error = refusal(["--views-check", "--atmosphere", "--descent-spike"]);
    expect(error.message).toBe(
      "error: --views-check and --descent-spike are separate runs; give one",
    );
  });

  it("refuses to run with the descent spike", () => {
    const error = refusal(["--views-check", "--descent-spike"]);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("separate runs");
  });

  it.each([
    ["--seed", "7"],
    ["--workers", "2"],
    ["--vertex-path", "face-differences"],
    ["--normals", "mesh"],
    ["--ridged", "on"],
    ["--dawn-safety", "off"],
    ["--capture", "/data/capture"],
    ["--world", "terrain-test"],
    ["--style", "wireframe"],
    ["--sizes", "on"],
    ["--horizon", "off"],
  ])("refuses the spike's %s", (...option) => {
    const error = refusal(["--views-check", ...option]);
    expect(error.exitCode).toBe(1);
    expect(error.message).toContain("not --views-check");
  });

  it("names both runs for a shared option given without either", () => {
    expect(refusal(["--smoke"]).message).toContain("--descent-spike or --views-check");
  });
});

describe("the quality setting VIEW draws at (R07.T17)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
  });

  it.each(["high", "low"] as const)("takes --setting %s on an ordinary launch", (setting) => {
    expect(parse(["--setting", setting])).toEqual({
      address: DEFAULT_ADDRESS,
      port: DEFAULT_PORT,
      setting,
      framePacing: "display",
    });
  });

  it.each([["--descent-spike"], ["--views-check"]])(
    "gives a %s launch the run's own setting",
    (flag) => {
      expect(parse([flag, "--setting", "low"]).setting).toBe("low");
    },
  );

  it("refuses a setting that is neither high nor low", () => {
    expect(refusal(["--setting", "medium"]).exitCode).toBe(1);
  });
});

describe("the frame pacing and a hidden check's frame clock (R07.T19)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
  });

  it("paces by counting frames unless --frame-pacing rate is given, on every launch", () => {
    expect([
      parse([]).framePacing,
      parse(["--frame-pacing", "rate"]).framePacing,
      parse(["--descent-spike", "--frame-pacing=rate"]).framePacing,
      parse(["--views-check", "--frame-pacing", "display"]).framePacing,
      parse(["--views-check", "--frame-pacing", "rate"]).framePacing,
    ]).toEqual(["display", "rate", "rate", "display", "rate"]);
  });

  it("refuses a pacing that is neither rate nor display", () => {
    expect(refusal(["--frame-pacing", "vsync"]).exitCode).toBe(1);
  });

  it("gives a check's offscreen clock 60 Hz unless --frame-rate is given", () => {
    expect([
      parse(["--views-check"]).viewsCheckFrameRateHz,
      parse(["--views-check", "--frame-rate", "120"]).viewsCheckFrameRateHz,
      parse([
        "--views-check",
        "--inspection",
        "--timing",
        "--universe",
        UNIVERSE,
        "--body",
        BODY,
        "--frame-rate=240",
      ]).viewsCheckFrameRateHz,
      parse(["--views-check", "--frame-rate", "1"]).viewsCheckFrameRateHz,
      parse([]).viewsCheckFrameRateHz,
    ]).toEqual([60, 120, 240, 1, undefined]);
  });

  it.each([["0"], ["241"], ["119.88"], ["fast"]])("refuses a frame rate of %s", (hz) => {
    expect(refusal(["--views-check", "--frame-rate", hz]).message).toContain(
      "expected a frame rate from 1 to 240 Hz",
    );
  });

  it.each([[["--frame-rate", "120"]], [["--descent-spike", "--frame-rate", "120"]]])(
    "refuses --frame-rate without --views-check: %j",
    (args) => {
      expect(refusal(args).message).toBe(
        "error: --frame-rate is an option of --views-check, which was not given",
      );
    },
  );
});

describe("userArgs", () => {
  it("drops the entry Electron is launched with in development", () => {
    expect(userArgs(["/usr/bin/electron", ".", "--port", "9100"], false)).toEqual([
      "--port",
      "9100",
    ]);
  });

  it("drops only the executable of a packaged app", () => {
    expect(userArgs(["/opt/hyperion/hyperion", "--port", "9100"], true)).toEqual([
      "--port",
      "9100",
    ]);
  });
});

describe("the compile budget (plan R14)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
  });

  it("takes --compile-budget on a spike's and a check's launch, a count or unlimited", () => {
    expect([
      parse(["--descent-spike", "--compile-budget", "2"]).compileBudget,
      parse(["--views-check", "--terrain", "--compile-budget=unlimited"]).compileBudget,
      parse(["--descent-spike"]).compileBudget,
      parse(["--views-check"]).compileBudget,
    ]).toEqual([2, "unlimited", undefined, undefined]);
  });

  it("refuses --compile-budget on an ordinary launch, as an option of the spike and the check", () => {
    const error = refusal(["--compile-budget", "2"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --compile-budget is an option of --descent-spike or --views-check, neither of which was given",
    ]);
  });

  it.each(["0", "65", "two"])("refuses --compile-budget %j as a usage error", (value) => {
    const error = refusal(["--views-check", "--compile-budget", value]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      `error: option '--compile-budget <N>' argument '${value}' is invalid. a compile budget is unlimited or 1 to 64 compiles, not ${value}`,
    ]);
  });
});

describe("the geometry override (plan R14, Design note 17)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
  });

  it("takes --geometry on a spike's and a check's launch, its fields over the setting's", () => {
    expect([
      parse(["--descent-spike", "--geometry", "clusterPath=false"]).geometry,
      parse([
        "--views-check",
        "--terrain",
        "--geometry=casterStrideCap=1,overlayDepth=redraw,casterDepthCull=false",
      ]).geometry,
      parse(["--descent-spike", "--geometry", "farCascadeRate=1"]).geometry,
      parse(["--descent-spike"]).geometry,
      parse(["--views-check"]).geometry,
    ]).toEqual([
      { clusterPath: false },
      { casterStrideCap: 1, overlayDepth: "redraw", casterDepthCull: false },
      { farCascadeRate: 1 },
      undefined,
      undefined,
    ]);
  });

  it("refuses --geometry on an ordinary launch, as an option of the spike and the check", () => {
    const error = refusal(["--geometry", "clusterPath=false"]);
    expect([error.exitCode, error.message]).toEqual([
      1,
      "error: --geometry is an option of --descent-spike or --views-check, neither of which was given",
    ]);
  });

  it.each([
    ["clusterpath=false", "is not <field>=<value>"],
    ["clusterPath", "is not <field>=<value>"],
    ["clusterPath=no", 'clusterPath is true or false, not "no"'],
    ["casterStrideCap=3", 'casterStrideCap is 1, 2, 4 or 8, not "3"'],
    ["overlayDepth=scene", "overlayDepth is redraw, scene-depth or cluster"],
    ["clusterPath=true,clusterPath=false", "clusterPath is given twice"],
    ["", "is not <field>=<value>"],
  ])("refuses --geometry %j as a usage error", (value, reason) => {
    const error = refusal(["--descent-spike", "--geometry", value]);
    expect([error.code, error.message.includes(reason)]).toEqual([
      "commander.invalidArgument",
      true,
    ]);
  });
});

describe("perf mode (plan R12, R12.T4.a)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
    for (const name of [ENV_SERVER_ADDR, ENV_SERVER_PORT, ...PERF_ENV]) {
      vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("runs a scene of the catalogue at its setting, five repetitions by default", () => {
    expect(parse(["--perf-run", "cockpit-descent", "--setting", "low"])).toEqual({
      address: DEFAULT_ADDRESS,
      port: DEFAULT_PORT,
      setting: "low",
      framePacing: "display",
      perf: {
        scene: "cockpit-descent",
        setting: "low",
        out: null,
        repetitions: DEFAULT_PERF_REPETITIONS,
        control: false,
        force: false,
      },
    });
    expect(DEFAULT_PERF_REPETITIONS).toBe(5);
  });

  it.each(PERF_SCENE_IDS)("takes the catalogue's scene %s", (scene) => {
    expect(parse([`--perf-run=${scene}`]).perf?.scene).toBe(scene);
  });

  it("takes its record's file, its repetitions, the control run and --force", () => {
    expect(
      parse([
        "--perf-run",
        "nuclear-disc-sky",
        "--perf-out",
        "target/perf-run/sky.jsonl",
        "--perf-reps",
        "10",
        "--perf-control",
        "--force",
      ]).perf,
    ).toEqual({
      scene: "nuclear-disc-sky",
      setting: "high",
      out: "target/perf-run/sky.jsonl",
      repetitions: 10,
      control: true,
      force: true,
    });
  });

  it("reads every option from its variable, the command line winning", () => {
    vi.stubEnv(ENV_PERF_RUN, "arrival-memory");
    vi.stubEnv(ENV_PERF_OUT, "elsewhere.jsonl");
    vi.stubEnv(ENV_PERF_REPS, "3");
    vi.stubEnv(ENV_PERF_CONTROL, "1");
    vi.stubEnv(ENV_PERF_FORCE, "1");
    expect(parse([]).perf).toEqual({
      scene: "arrival-memory",
      setting: "high",
      out: "elsewhere.jsonl",
      repetitions: 3,
      control: true,
      force: true,
    });
    expect(parse(["--perf-run", "ringed-giant-approach", "--perf-reps", "2"]).perf).toMatchObject({
      scene: "ringed-giant-approach",
      repetitions: 2,
    });
  });

  it("is absent from an ordinary launch", () => {
    expect(parse([])).not.toHaveProperty("perf");
  });

  it.each([["cockpit"], ["main-screen-4k"], [""]])(
    "refuses a scene %j not in the catalogue",
    (scene) => {
      const error = refusal(["--perf-run", scene]);
      expect([error.exitCode, error.code]).toEqual([1, "commander.invalidArgument"]);
      expect(error.message).toContain(PERF_SCENE_IDS.join(", "));
    },
  );

  it.each([["0"], ["51"], ["five"], ["2.5"]])("refuses %j repetitions", (reps) => {
    const error = refusal(["--perf-run", "cockpit-descent", "--perf-reps", reps]);
    expect([error.exitCode, error.code]).toEqual([1, "commander.invalidArgument"]);
  });

  it.each([
    [["--perf-out", "x.jsonl"], "--perf-out"],
    [["--perf-reps", "5"], "--perf-reps"],
    [["--perf-control"], "--perf-control"],
    [["--force"], "--force"],
  ])("refuses %j without --perf-run", (args, flag) => {
    expect(refusal(args).message).toBe(
      `error: ${flag} is an option of --perf-run, which was not given`,
    );
  });

  it.each([[["--descent-spike"]], [["--views-check"]]])("refuses --perf-run beside %j", (args) => {
    expect(refusal(["--perf-run", "cockpit-descent", ...args]).message).toBe(
      "error: --perf-run, --descent-spike and --views-check are separate runs; give one",
    );
  });

  it("refuses the control run beside the timing switch it omits", () => {
    expect(
      refusal(["--perf-run", "cockpit-descent", "--perf-control", "--hyperion-gpu-timing"]).message,
    ).toBe("error: --perf-control is the run without --hyperion-gpu-timing; give one");
  });

  it("refuses the spike's own options with --perf-run, as on the consoles", () => {
    expect(refusal(["--perf-run", "cockpit-descent", "--seed", "7"]).message).toBe(
      "error: --seed is an option of --descent-spike, which was not given",
    );
  });
});

describe("the profile (plan W01, Design note 4)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
    for (const name of [ENV_SERVER_ADDR, ENV_SERVER_PORT, ...PERF_ENV]) {
      vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("takes --profile on an ordinary launch", () => {
    expect(parse(["--profile", "bridge"]).profile).toBe("bridge");
    expect(parse(["--profile=helm-2", "--planet-viewer"]).profile).toBe("helm-2");
  });

  it("leaves the profile out without --profile", () => {
    expect(parse([])).not.toHaveProperty("profile");
  });

  it("refuses a name a profile may not take as a usage error", () => {
    const error = refusal(["--profile", "Bridge"]);

    expect([error.code, error.exitCode]).toEqual(["commander.invalidArgument", 1]);
  });

  it("names a launch with none of the check runs ordinary, which alone takes the lock", () => {
    expect(isOrdinaryLaunch(parse(["--profile", "bridge", "--planet-viewer"]))).toBe(true);
    for (const args of [
      ["--views-check", "--smoke"],
      ["--descent-spike"],
      ["--perf-run", "cockpit-descent"],
    ]) {
      expect(isOrdinaryLaunch(parse(args))).toBe(false);
    }
  });

  it("refuses --profile beside a check launch", () => {
    for (const [args, flag] of [
      [["--views-check", "--smoke"], "--views-check"],
      [["--views-check", "--planet-viewer"], "--views-check"],
      [["--descent-spike"], "--descent-spike"],
      [["--perf-run", "cockpit-descent"], "--perf-run"],
    ] as const) {
      expect(refusal([...args, "--profile", "bridge"]).message).toBe(
        `error: --profile is an option of an ordinary launch, not ${flag}, which keeps its script's directory`,
      );
    }
  });
});

describe("the development console (plan W01, Design note 10)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
    for (const name of [ENV_SERVER_ADDR, ENV_SERVER_PORT, ...PERF_ENV]) {
      vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("takes --dev-console on an ordinary launch", () => {
    expect([
      parse(["--dev-console"]).devConsole,
      parse(["--dev-console", "--profile", "bridge", "--planet-viewer"]).devConsole,
      parse([]).devConsole,
    ]).toEqual([true, true, undefined]);
  });

  it("refuses it beside a check launch", () => {
    for (const [args, flag] of [
      [["--views-check", "--smoke"], "--views-check"],
      [["--views-check", "--planet-viewer"], "--views-check"],
      [["--descent-spike"], "--descent-spike"],
      [["--perf-run", "cockpit-descent"], "--perf-run"],
    ] as const) {
      expect(refusal([...args, "--dev-console"]).message).toBe(
        `error: --dev-console is an option of an ordinary launch, not ${flag}, which opens the console alone`,
      );
    }
  });
});

describe("quitting (plan W01, Design note 9)", () => {
  beforeEach(() => {
    for (const stream of [process.stdout, process.stderr]) {
      vi.spyOn(stream, "write").mockImplementation(() => true);
    }
    for (const name of [ENV_SERVER_ADDR, ENV_SERVER_PORT, ...PERF_ENV]) {
      vi.stubEnv(name, undefined);
    }
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("quits with the last window but on a perf run, whose runner ends it once its record is written", () => {
    expect(
      [
        [],
        ["--dev-console"],
        ["--views-check", "--smoke"],
        ["--descent-spike"],
        ["--perf-run", "cockpit-descent"],
      ].map((args) => quitsWithLastWindow(parse(args))),
    ).toEqual([true, true, true, true, false]);
  });
});
