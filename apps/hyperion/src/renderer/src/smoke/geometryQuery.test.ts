import { describe, expect, it } from "vitest";

import { queryOverride } from "./geometryQuery";

describe("the smoke page's geometry override (plan R14, Design note 17)", () => {
  it("reads each field's values from the query, the far cascades' rate (R14.T6.b), the consumers' levers (R14.T4), the page pool's bytes (R14.T5.b) the edge patches' lever (R14.T1.g), the camera's strides (R14.T3.c), the occlusion (R14.T3.d), the shading (R14.T2.c), the lit selection's budget (R14.T3.e), the stand-ins' strides (R14.T3.c's stand-ins) the overlay's hidden marks (R10.T16.c), the edge bakes' stand-ins (R14.T3.c's edge stand-ins) the disc cells and the figure's shading (plan R07), the terrain's planetshine, the detail sets' lever (R11.T2.c), the decorative scatter's (R11.T6.a) and the lit terrain's selection scale among them", () => {
    expect(
      queryOverride(
        new URLSearchParams(
          "geometry-clusterPath=false&geometry-casterStrideCap=4&geometry-overlayDepth=redraw&geometry-litClusters=false&geometry-farCascadeRate=2&geometry-figureClusters=false&geometry-hullClusters=true&geometry-wireClusters=false&geometry-pageBytes=1048576&geometry-meshTolerancePx=2:0.5&geometry-finClusters=false&geometry-strides=measured&geometry-occlusion=hzb&geometry-shading=visibility&geometry-terrainBudget=triangles&geometry-standInStrides=own-grids&geometry-hiddenMarks=drawn&geometry-edgeStandIns=surveyed&geometry-discCells=per-cell&geometry-figureShading=screen&geometry-terrainPlanetshine=brightest&geometry-decorationSets=off&geometry-scatter=off&geometry-selectionScale=rendered",
        ),
      ),
    ).toEqual({
      clusterPath: false,
      casterStrideCap: 4,
      overlayDepth: "redraw",
      litClusters: false,
      farCascadeRate: 2,
      figureClusters: false,
      hullClusters: true,
      wireClusters: false,
      pageBytes: 1_048_576,
      meshTolerancePx: { camera: 2, wireframeOccluder: 0.5 },
      finClusters: false,
      strides: "measured",
      occlusion: "hzb",
      shading: "visibility",
      terrainBudget: "triangles",
      standInStrides: "own-grids",
      hiddenMarks: "drawn",
      edgeStandIns: "surveyed",
      discCells: "per-cell",
      figureShading: "screen",
      terrainPlanetshine: "brightest",
      decorationSets: "off",
      scatter: "off",
      selectionScale: "rendered",
    });
  });

  it("reads the decoration's lever from the query (plan R11, R11.T2.b)", () => {
    expect([
      queryOverride(new URLSearchParams("geometry-decoration=off")),
      queryOverride(new URLSearchParams("geometry-decoration=on")),
      queryOverride(new URLSearchParams("geometry-decoration=drawn")),
    ]).toEqual([{ decoration: "off" }, { decoration: "on" }, {}]);
  });

  it("reads the classes' edges from the query (fix-jagged-biome-edges)", () => {
    expect([
      queryOverride(new URLSearchParams("geometry-classEdges=off")),
      queryOverride(new URLSearchParams("geometry-classEdges=drawn")),
      queryOverride(new URLSearchParams("geometry-classEdges=noise")),
    ]).toEqual([{ classEdges: "off" }, { classEdges: "drawn" }, {}]);
  });

  it("reads the meshes' casters from the query (plan R14, R14.T6.c)", () => {
    expect([
      queryOverride(new URLSearchParams("geometry-meshCasters=off")),
      queryOverride(new URLSearchParams("geometry-meshCasters=on")),
    ]).toEqual([{ meshCasters: "off" }, {}]);
  });

  it("leaves out a value that is not its field's, and a field the query does not give", () => {
    expect([
      queryOverride(
        new URLSearchParams(
          "geometry-farCascadeRate=3&geometry-casterDepthCull=1&geometry-pageBytes=1MiB&geometry-meshTolerancePx=1&geometry-strides=on&geometry-occlusion=none&geometry-shading=deferred&geometry-terrainBudget=frames&geometry-standInStrides=masks&geometry-hiddenMarks=on&geometry-edgeStandIns=all&geometry-discCells=pooled&geometry-figureShading=deferred&geometry-scatter=on",
        ),
      ),
      queryOverride(new URLSearchParams("")),
    ]).toEqual([{}, {}]);
  });
});
