import { describe, expect, it } from "vitest";

import type { DescentSpikeReport } from "../preload/api";
import { sizesReportOf } from "./fixtures/sizesReport";
import { smallReport } from "./fixtures/spikeReport";
import {
  readDescentSpikeReport,
  readSpikeCapture,
  readSpikeReport,
  readSpikeReportPart,
} from "./spikeReport";

describe("the spike report's check", () => {
  it("passes a valid report through unchanged", () => {
    expect(readDescentSpikeReport(smallReport())).toEqual(smallReport());
  });

  it("passes a report whose last trace window the renderer failed, with its reason", () => {
    const ended: DescentSpikeReport = {
      ...smallReport(),
      traceWindows: [
        { startedMs: 900, stopRequestedMs: 31_000, failure: null },
        { startedMs: 31_500, stopRequestedMs: 61_100, failure: "the trace's cycle at 30 s failed" },
      ],
    };
    expect(readDescentSpikeReport(ended)).toEqual(ended);
  });

  it("passes each frame's count of missing resolves through", () => {
    const report = smallReport();
    const incomplete: DescentSpikeReport = {
      ...report,
      frames: { ...report.frames, missingResolves: [0, 5, 1] },
    };
    expect(readDescentSpikeReport(incomplete)?.frames.missingResolves).toEqual([0, 5, 1]);
  });

  it("passes each frame's count of resolves still being read through", () => {
    const report = smallReport();
    const inFlight: DescentSpikeReport = {
      ...report,
      frames: { ...report.frames, missingResolves: [0, 5, 1], inFlightResolves: [0, 2, 1] },
    };
    expect(readDescentSpikeReport(inFlight)?.frames.inFlightResolves).toEqual([0, 2, 1]);
  });

  it("passes the device losses through, one before the script's first frame among them (plan R07, perf-bodies-pass)", () => {
    const lost: DescentSpikeReport = {
      ...smallReport(),
      deviceLosses: [
        { scriptTimeS: -0.4, kind: "device-lost", reason: "unknown", message: "before" },
        { scriptTimeS: 1163.2, kind: "device-lost", reason: "unknown", message: "VK_ERROR" },
      ],
    };
    expect(readDescentSpikeReport(lost)).toEqual(lost);
  });

  it.each<[string, (r: DescentSpikeReport) => unknown]>([
    ["a non-object", () => "report"],
    ["a series of another length", (r) => ({ ...r, frames: { ...r.frames, ourCodeMs: [4] } })],
    [
      "callback starts of another length",
      (r) => ({ ...r, frames: { ...r.frames, callbackStartsMs: [1000.1] } }),
    ],
    ["no callback starts", (r) => ({ ...r, frames: { ...r.frames, callbackStartsMs: undefined } })],
    [
      "missing resolves of another length",
      (r) => ({ ...r, frames: { ...r.frames, missingResolves: [0, 0] } }),
    ],
    ["no missing resolves", (r) => ({ ...r, frames: { ...r.frames, missingResolves: undefined } })],
    [
      "a missing-resolve count that is not whole",
      (r) => ({ ...r, frames: { ...r.frames, missingResolves: [0, 1.5, 0] } }),
    ],
    [
      "a negative missing-resolve count",
      (r) => ({ ...r, frames: { ...r.frames, missingResolves: [0, -1, 0] } }),
    ],
    [
      "no resolves in flight",
      (r) => ({ ...r, frames: { ...r.frames, inFlightResolves: undefined } }),
    ],
    [
      "resolves in flight of another length",
      (r) => ({ ...r, frames: { ...r.frames, inFlightResolves: [0, 0] } }),
    ],
    [
      "a count in flight that is not whole",
      (r) => ({ ...r, frames: { ...r.frames, inFlightResolves: [0, 0.5, 0] } }),
    ],
    [
      "more resolves in flight than missing",
      (r) => ({
        ...r,
        frames: { ...r.frames, missingResolves: [0, 1, 0], inFlightResolves: [0, 2, 0] },
      }),
    ],
    ["a non-finite figure", (r) => ({ ...r, uploadBytes: Number.NaN })],
    ["an unknown timer", (r) => ({ ...r, timer: "fast" })],
    [
      "a pass of an unknown row",
      (r) => ({
        ...r,
        frames: {
          ...r.frames,
          passes: [{ label: "t", row: "x", gpuMs: [1, 1, 1], ownMs: [1, 1, 1] }],
        },
      }),
    ],
    [
      "a pass without its own times",
      (r) => ({
        ...r,
        frames: { ...r.frames, passes: [{ label: "t", row: "terrain", gpuMs: [1, 1, 1] }] },
      }),
    ],
    [
      "a pass's own times of another length",
      (r) => ({
        ...r,
        frames: {
          ...r.frames,
          passes: [{ label: "t", row: "terrain", gpuMs: [1, 1, 1], ownMs: [1, 1] }],
        },
      }),
    ],
    [
      "a segment that ends before it starts",
      (r) => ({ ...r, segments: [{ name: "a", startS: 2, endS: 1 }] }),
    ],
    ["a streaming figure missing", (r) => ({ ...r, streaming: [{ segment: "a" }] })],
    ["a canvas of no size", (r) => ({ ...r, canvas: { widthPx: -1, heightPx: 1 } })],
    ["no script start", (r) => ({ ...r, scriptStartMs: undefined })],
    [
      "a trace window stopped before it started",
      (r) => ({ ...r, traceWindows: [{ startedMs: 10, stopRequestedMs: 5, failure: null }] }),
    ],
    [
      "trace windows that overlap",
      (r) => ({
        ...r,
        traceWindows: [
          { startedMs: 0, stopRequestedMs: 100, failure: null },
          { startedMs: 99, stopRequestedMs: 200, failure: null },
        ],
      }),
    ],
    [
      "a failed trace window before the last",
      (r) => ({
        ...r,
        traceWindows: [
          { startedMs: 0, stopRequestedMs: 100, failure: "the cycle failed" },
          { startedMs: 200, stopRequestedMs: 300, failure: null },
        ],
      }),
    ],
    [
      "an empty failure",
      (r) => ({ ...r, traceWindows: [{ startedMs: 0, stopRequestedMs: 100, failure: "" }] }),
    ],
    [
      "a failure that is not text",
      (r) => ({ ...r, traceWindows: [{ startedMs: 0, stopRequestedMs: 100, failure: 3 }] }),
    ],
    [
      "a trace window with no failure field",
      (r) => ({ ...r, traceWindows: [{ startedMs: 0, stopRequestedMs: 100 }] }),
    ],
    ["no device losses", (r) => ({ ...r, deviceLosses: undefined })],
    [
      "a device loss with no script time",
      (r) => ({ ...r, deviceLosses: [{ kind: "device-lost", reason: "unknown", message: "x" }] }),
    ],
    [
      "a fault of another kind among the device losses",
      (r) => ({
        ...r,
        deviceLosses: [
          { scriptTimeS: 1, kind: "gpu-process-gone", reason: "unknown", message: "x" },
        ],
      }),
    ],
    ["no guard", (r) => ({ ...r, traceGuardS: undefined })],
    ["a negative guard", (r) => ({ ...r, traceGuardS: -1 })],
    ["a guard that is not finite", (r) => ({ ...r, traceGuardS: Number.NaN })],
  ])("refuses %s", (_, broken) => {
    expect(readDescentSpikeReport(broken(smallReport()))).toBeNull();
  });

  it("passes a generated world's geometry through, and refuses a report whose geometry is malformed (plan R14, R14.T1.f)", () => {
    const geometry = {
      settings: {
        clusterPath: false,
        casterDepthCull: false,
        casterStrideCap: 1,
        overlayDepth: "redraw",
        litClusters: false,
        farCascadeRate: 1,
        figureClusters: false,
        hullClusters: false,
        wireClusters: false,
        pageBytes: 0,
        meshTolerancePx: { camera: 0, wireframeOccluder: 0 },
        finClusters: false,
        strides: "off",
        occlusion: "off",
        shading: "forward",
        terrainBudget: "patches",
        standInStrides: "off",
        hiddenMarks: "drawn",
        edgeStandIns: "off",
        discCells: "per-cell",
        figureShading: "forward",
        terrainPlanetshine: "record",
        decorationSets: "generated",
        scatter: "drawn",
        decoration: "on",
        selectionScale: "presented",
        classEdges: "shaped",
        meshCasters: "off",
      },
      segments: [
        {
          segment: "orbit coast",
          interiorPatches: { frames: 1, p50: 0, max: 0 },
          edgePatches: { frames: 1, p50: 40, max: 40 },
          finPatches: { frames: 1, p50: 0, max: 0 },
          drawnTriangles: { frames: 1, p50: 430_080, max: 430_080 },
          litClusterTriangles: null,
          casterTriangles: null,
          overlayTriangles: null,
        },
      ],
    } as const;
    const withGeometry = { ...smallReport(), geometry };
    // A report from before plan R14's T4 lacks its consumers' levers, which read as off, the page
    // pool's bytes (T5.b), which read as 0, the meshes' tolerance (T5.f), 0 px, the edge patches'
    // lever (T1.g), off, the camera's strides (T3.c), off, the occlusion (T3.d), off, the lit
    // selection's budget (T3.e), its patches, the stand-ins' strides (T3.c's stand-ins), off, and
    // the overlay's hidden marks (R10.T16.c), drawn, the edge bakes' stand-ins (T3.c's edge
    // stand-ins), off, plan R07's disc cells, per cell, its figure's shading, forward, the terrain's
    // planetshine, every source the record carries, the lit terrain's τ, at the presented CSS px,
    // the classes' edges (fix-jagged-biome-edges), shaped, and the meshes' casters (T6.c), off.
    const {
      figureClusters: _figureClusters,
      hullClusters: _hullClusters,
      wireClusters: _wireClusters,
      pageBytes: _pageBytes,
      meshTolerancePx: _meshTolerancePx,
      finClusters: _finClusters,
      strides: _strides,
      occlusion: _occlusion,
      terrainBudget: _terrainBudget,
      standInStrides: _standInStrides,
      hiddenMarks: _hiddenMarks,
      edgeStandIns: _edgeStandIns,
      discCells: _discCells,
      figureShading: _figureShading,
      terrainPlanetshine: _terrainPlanetshine,
      decorationSets: _decorationSets,
      selectionScale: _selectionScale,
      classEdges: _classEdges,
      meshCasters: _meshCasters,
      ...beforeT4
    } = geometry.settings;
    expect([
      readDescentSpikeReport(withGeometry),
      readDescentSpikeReport({ ...withGeometry, geometry: { ...geometry, segments: [{}] } }),
      readDescentSpikeReport({ ...withGeometry, geometry: { settings: geometry.settings } }),
      readDescentSpikeReport({ ...withGeometry, geometry: { ...geometry, settings: beforeT4 } }),
      readDescentSpikeReport({
        ...withGeometry,
        geometry: { ...geometry, settings: { ...geometry.settings, unknown: true } },
      }),
    ]).toEqual([withGeometry, null, null, withGeometry, null]);
  });

  it("passes a report with well-formed measured sizes through unchanged (R10.T14.b)", () => {
    const report: DescentSpikeReport = { ...smallReport(), sizes: sizesReportOf() };
    expect(readDescentSpikeReport(report)).toEqual(report);
  });

  it("reads a report whose measured sizes alone are malformed without them", () => {
    const sizes = sizesReportOf();
    expect(
      readDescentSpikeReport({
        ...smallReport(),
        sizes: { ...sizes, readouts: { ...sizes.readouts, publishes: -1 } },
      }),
    ).toEqual(smallReport());
    expect(readDescentSpikeReport({ ...smallReport(), sizes: null })).toEqual(smallReport());
  });

  it("gives a malformed sizes block beside the report, with its problems", () => {
    const sizes = sizesReportOf();
    const block = { ...sizes, readouts: { ...sizes.readouts, publishes: -1 } };
    expect(readSpikeReport({ ...smallReport(), sizes: block })).toEqual({
      report: smallReport(),
      rejectedSizes: { block, problems: ["sizes.readouts.publishes is not a whole count"] },
    });
  });

  it("gives no rejected block where the sizes are well formed or absent", () => {
    const report: DescentSpikeReport = { ...smallReport(), sizes: sizesReportOf() };
    expect([readSpikeReport(report), readSpikeReport(smallReport())]).toEqual([
      { report, rejectedSizes: null },
      { report: smallReport(), rejectedSizes: null },
    ]);
  });

  it("still refuses a report whose other parts are malformed, whatever its sizes", () => {
    expect(readSpikeReport({ ...smallReport(), uploadBytes: -1, sizes: null })).toBeNull();
  });
});

describe("a report's part's check (R14's Mac measurements)", () => {
  it("passes a part through unchanged, and refuses one with no count before it, a report or a time", () => {
    const part = { fromFrame: 120, throughS: 61.5, report: smallReport() };
    expect([
      readSpikeReportPart(structuredClone(part)),
      readSpikeReportPart({ ...part, fromFrame: -1 }),
      readSpikeReportPart({ ...part, fromFrame: 1.5 }),
      readSpikeReportPart({ ...part, throughS: Number.NaN }),
      readSpikeReportPart({ ...part, report: { frames: 1 } }),
    ]).toEqual([part, null, null, null, null]);
  });

  it("refuses a part with the sizes block, which only the whole report carries", () => {
    const report = { ...smallReport(), sizes: sizesReportOf() };
    expect(readSpikeReportPart({ fromFrame: 0, throughS: 1, report })).toBeNull();
  });
});

describe("the capture's check", () => {
  it("passes JSON text and bytes", () => {
    const capture = { json: '{"version":1}', bin: new Uint8Array([1, 2]) };
    expect(readSpikeCapture(capture)).toEqual(capture);
  });

  it("refuses text that is not a JSON object, and bytes of another type", () => {
    expect(readSpikeCapture({ json: "{", bin: new Uint8Array() })).toBeNull();
    expect(readSpikeCapture({ json: "[1]", bin: new Uint8Array() })).toBeNull();
    expect(readSpikeCapture({ json: "{}", bin: [1, 2] })).toBeNull();
    expect(readSpikeCapture(null)).toBeNull();
  });
});
