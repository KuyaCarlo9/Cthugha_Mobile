// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { solve } from "../../src/engine";
import {
  type Point2DFt,
  type ViewBoxRect,
  clientDeltaToWorldDelta,
  clientToSvgWorld,
  computePolygonAreaFt2,
  computePolygonBounds,
  computePolygonCentroid,
  computePolygonSignedAreaFt2,
  findDetachedZoneIds,
  isPointInPolygon2D,
  pointToSegmentDistance2DFt,
  polygonsOverlap,
  resolveSnappedPoint,
  rotatePolygonVertices,
  syncViewBoxToContainerAspect,
  translatePolygonVertices,
  worldToSvgClient,
  zoomViewBoxAtCursor,
} from "../../src/features/canvas/svgPointerMath";
import {
  evaluateFloorplanCoverage,
  extractSolvedHeadPressures,
  resolveNfpa13CoverageLimits,
} from "../../src/features/canvas/sprinklerCoverage";
import { type AFSSResult, type ProjectInput, ProjectInputSchema } from "../../src/schema/afss.schema";

function createMockSvgElement(options: {
  rect: { left: number; top: number; width: number; height: number };
  ctm?: { a: number; b: number; c: number; d: number; e: number; f: number } | null;
}): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg") as unknown as SVGSVGElement;
  Object.defineProperty(svg, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: options.rect.left,
      top: options.rect.top,
      width: options.rect.width,
      height: options.rect.height,
      right: options.rect.left + options.rect.width,
      bottom: options.rect.top + options.rect.height,
      x: options.rect.left,
      y: options.rect.top,
      toJSON: () => ({}),
    }),
  });
  if (options.ctm !== undefined) {
    Object.defineProperty(svg, "getScreenCTM", {
      configurable: true,
      value: () => options.ctm,
    });
  }
  return svg;
}

function makeBaseGraphInput(overrides: Partial<ProjectInput> = {}): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: 4,
    hazardClass: "LH",
    systemType: "wet",
    kFactor: 5.6,
    supply: {
      mode: "MUNICIPAL",
      staticPressurePsi: 85,
      residualPressurePsi: 65,
      testFlowGpm: 1000,
    },
    network: {
      kind: "graph",
      nodes: [
        { id: "SUPPLY_1", kind: "SUPPLY", xFt: -10, yFt: 0, zFt: 0 },
        { id: "RISER_BASE_1", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
        { id: "RISER_TOP_1", kind: "RISER_TOP", xFt: 0, yFt: 0, zFt: 12 },
        { id: "J1", kind: "JUNCTION", xFt: 10, yFt: 10, zFt: 12 },
        { id: "H1", kind: "SPRINKLER", xFt: 7.5, yFt: 7.5, zFt: 12 },
        { id: "H2", kind: "SPRINKLER", xFt: 22.5, yFt: 7.5, zFt: 12 },
      ],
      edges: [
        {
          id: "E_FEED",
          group: "FEED_MAIN",
          fromNodeId: "RISER_TOP_1",
          toNodeId: "RISER_BASE_1",
          lengthFt: 12,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH40",
        },
        {
          id: "E_RISER",
          group: "RISER",
          fromNodeId: "RISER_BASE_1",
          toNodeId: "SUPPLY_1",
          lengthFt: 10,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH40",
        },
        {
          id: "E_CM",
          group: "CROSS_MAIN",
          fromNodeId: "J1",
          toNodeId: "RISER_TOP_1",
          lengthFt: 14.14,
          nominalIn: "2",
          materialId: "BLACK_STEEL_SCH40",
        },
        {
          id: "E_B1",
          group: "BRANCH",
          fromNodeId: "H2",
          toNodeId: "H1",
          lengthFt: 15,
          nominalIn: "1",
          materialId: "BLACK_STEEL_SCH40",
        },
        {
          id: "E_B2",
          group: "BRANCH",
          fromNodeId: "H1",
          toNodeId: "J1",
          lengthFt: 3.54,
          nominalIn: "1-1/4",
          materialId: "BLACK_STEEL_SCH40",
        },
      ],
      boundaries: [
        {
          id: "ROOM_1",
          label: "Protected Room",
          ceilingHeightFt: 12,
          verticesFt: [
            { xFt: 0, yFt: 0 },
            { xFt: 30, yFt: 0 },
            { xFt: 30, yFt: 15 },
            { xFt: 0, yFt: 15 },
          ],
        },
      ],
    },
    ...overrides,
  });
}

describe("Phase 1: svgPointerMath.ts", () => {
  it("projects pillarbox 1440x820 xMidYMid meet coordinates identically in jsdom fallback", () => {
    // 100x100 square world inside 1440x820 viewport -> scale = 8.2, pillarbox offsetX = (1440 - 820)/2 = 310
    const viewBox: ViewBoxRect = { minX: 0, minY: 0, width: 100, height: 100 };
    const svg = createMockSvgElement({
      rect: { left: 0, top: 0, width: 1440, height: 820 },
      ctm: null,
    });

    const topLeftWorld = clientToSvgWorld(svg, 310, 0, viewBox);
    expect(topLeftWorld.xFt).toBeCloseTo(0, 9);
    expect(topLeftWorld.yFt).toBeCloseTo(0, 9);

    const centerWorld = clientToSvgWorld(svg, 720, 410, viewBox);
    expect(centerWorld.xFt).toBeCloseTo(50, 9);
    expect(centerWorld.yFt).toBeCloseTo(50, 9);

    const bottomRightWorld = clientToSvgWorld(svg, 1130, 820, viewBox);
    expect(bottomRightWorld.xFt).toBeCloseTo(100, 9);
    expect(bottomRightWorld.yFt).toBeCloseTo(100, 9);

    // Round-trip world -> client
    const rt = worldToSvgClient(svg, { xFt: 25, yFt: 75 }, viewBox);
    expect(rt.clientX).toBeCloseTo(310 + 25 * 8.2, 9);
    expect(rt.clientY).toBeCloseTo(75 * 8.2, 9);

    // Client delta -> world delta
    const delta = clientDeltaToWorldDelta(svg, 82, -41, viewBox);
    expect(delta.dxFt).toBeCloseTo(10, 9);
    expect(delta.dyFt).toBeCloseTo(-5, 9);
  });

  it("projects letterbox 800x1000 xMidYMid meet coordinates accurately", () => {
    // 100x50 world inside 800x1000 viewport -> scale = min(8, 20) = 8, letterbox offsetY = (1000 - 400)/2 = 300
    const viewBox: ViewBoxRect = { minX: -10, minY: -5, width: 100, height: 50 };
    const svg = createMockSvgElement({
      rect: { left: 20, top: 10, width: 800, height: 1000 },
      ctm: null,
    });

    const originClient = worldToSvgClient(svg, { xFt: -10, yFt: -5 }, viewBox);
    expect(originClient.clientX).toBeCloseTo(20, 9);
    expect(originClient.clientY).toBeCloseTo(310, 9);

    const recovered = clientToSvgWorld(svg, originClient.clientX, originClient.clientY, viewBox);
    expect(recovered.xFt).toBeCloseTo(-10, 9);
    expect(recovered.yFt).toBeCloseTo(-5, 9);
  });

  it("inverts live getScreenCTM() affine matrix analytically (including rotation & shear)", () => {
    const viewBox: ViewBoxRect = { minX: 0, minY: 0, width: 100, height: 100 };
    const ctm = { a: 4, b: 1.5, c: -1.5, d: 4, e: 220, f: 140 };
    const svg = createMockSvgElement({
      rect: { left: 0, top: 0, width: 1000, height: 800 },
      ctm,
    });

    const world: Point2DFt = { xFt: 18.25, yFt: -7.5 };
    const client = worldToSvgClient(svg, world, viewBox);
    expect(client.clientX).toBeCloseTo(4 * 18.25 - 1.5 * -7.5 + 220, 9);
    expect(client.clientY).toBeCloseTo(1.5 * 18.25 + 4 * -7.5 + 140, 9);

    const inverted = clientToSvgWorld(svg, client.clientX, client.clientY, viewBox);
    expect(inverted.xFt).toBeCloseTo(world.xFt, 9);
    expect(inverted.yFt).toBeCloseTo(world.yFt, 9);

    const c2 = worldToSvgClient(svg, { xFt: world.xFt + 6, yFt: world.yFt - 3 }, viewBox);
    const delta = clientDeltaToWorldDelta(
      svg,
      c2.clientX - client.clientX,
      c2.clientY - client.clientY,
      viewBox,
    );
    expect(delta.dxFt).toBeCloseTo(6, 9);
    expect(delta.dyFt).toBeCloseTo(-3, 9);
  });

  it("syncViewBoxToContainerAspect expands shorter axis symmetrically without shrinking", () => {
    const base: ViewBoxRect = { minX: 0, minY: 0, width: 100, height: 100 };
    const wide = syncViewBoxToContainerAspect(base, 1440, 820);
    expect(wide.height).toBeCloseTo(100, 9);
    expect(wide.width).toBeCloseTo((100 * 1440) / 820, 9);
    expect(wide.width / wide.height).toBeCloseTo(1440 / 820, 9);
    expect(wide.minX + wide.width / 2).toBeCloseTo(50, 9);
    expect(wide.minY + wide.height / 2).toBeCloseTo(50, 9);

    const tall = syncViewBoxToContainerAspect(base, 600, 1200);
    expect(tall.width).toBeCloseTo(100, 9);
    expect(tall.height).toBeCloseTo(200, 9);
    expect(tall.minX + tall.width / 2).toBeCloseTo(50, 9);
    expect(tall.minY + tall.height / 2).toBeCloseTo(50, 9);
  });

  it("zoomViewBoxAtCursor keeps cursorWorld pinned at identical relative viewport fraction", () => {
    const vb: ViewBoxRect = { minX: -20, minY: -10, width: 120, height: 80 };
    const cursor: Point2DFt = { xFt: 34, yFt: 26 };

    const relXBefore = (cursor.xFt - vb.minX) / vb.width;
    const relYBefore = (cursor.yFt - vb.minY) / vb.height;

    const zoomedIn = zoomViewBoxAtCursor(vb, cursor, 0.5, 8, 1200);
    expect(zoomedIn.width).toBeCloseTo(60, 9);
    expect(zoomedIn.height).toBeCloseTo(40, 9);
    expect((cursor.xFt - zoomedIn.minX) / zoomedIn.width).toBeCloseTo(relXBefore, 9);
    expect((cursor.yFt - zoomedIn.minY) / zoomedIn.height).toBeCloseTo(relYBefore, 9);

    const clampedMin = zoomViewBoxAtCursor(vb, cursor, 0.001, 8, 1200);
    expect(clampedMin.width).toBe(8);
    expect((cursor.xFt - clampedMin.minX) / clampedMin.width).toBeCloseTo(relXBefore, 9);

    const clampedMax = zoomViewBoxAtCursor(vb, cursor, 100, 8, 1200);
    expect(clampedMax.width).toBe(1200);
  });

  it("resolveSnappedPoint handles Alt free-snap bypass, vertex snap, polar angle snap, and grid snap", () => {
    const anchor: Point2DFt = { xFt: 10, yFt: 10 };

    // Alt bypasses everything and sets isOffsetFromRaw: false
    const altRes = resolveSnappedPoint({
      rawWorld: { xFt: 14.1236, yFt: 12.9874 },
      anchorWorld: anchor,
      snapStepFt: 1.0,
      angleSnapMode: "DEG_90",
      altKeyPressed: true,
      snapVertices: [{ xFt: 14, yFt: 13 }],
    });
    expect(altRes.snapKind).toBe("ALT_FREE");
    expect(altRes.isOffsetFromRaw).toBe(false);
    expect(altRes.snappedWorld).toEqual({ xFt: 14.124, yFt: 12.987 });

    // Magnetic vertex snap within default 0.75 ft radius
    const vertexRes = resolveSnappedPoint({
      rawWorld: { xFt: 20.4, yFt: 10.3 },
      anchorWorld: anchor,
      snapStepFt: 1.0,
      angleSnapMode: "DEG_90",
      snapVertices: [{ xFt: 20, yFt: 10 }],
    });
    expect(vertexRes.snapKind).toBe("VERTEX");
    expect(vertexRes.snappedWorld).toEqual({ xFt: 20, yFt: 10 });
    expect(vertexRes.isOffsetFromRaw).toBe(true);
    expect(vertexRes.distanceFt).toBeCloseTo(10, 6);
    expect(vertexRes.angleDeg).toBeCloseTo(0, 6);

    // Polar 45-deg snap with 1.0 ft radial step
    const polar45 = resolveSnappedPoint({
      rawWorld: { xFt: 17.2, yFt: 17.0 }, // ~44 deg, dist ~10.04 ft -> snaps to 45 deg, 10 ft
      anchorWorld: anchor,
      snapStepFt: 1.0,
      angleSnapMode: "DEG_45",
    });
    expect(polar45.snapKind).toBe("POLAR");
    expect(polar45.angleDeg).toBeCloseTo(45, 5);
    expect(polar45.distanceFt).toBeCloseTo(10, 5);

    // Polar 15-deg snap
    const polar15 = resolveSnappedPoint({
      rawWorld: { xFt: 19.5, yFt: 12.7 }, // ~15.8 deg, dist ~9.88 -> snaps to 15 deg, 10 ft
      anchorWorld: anchor,
      snapStepFt: 1.0,
      angleSnapMode: "DEG_15",
    });
    expect(polar15.snapKind).toBe("POLAR");
    expect(polar15.angleDeg).toBeCloseTo(15, 5);
    expect(polar15.distanceFt).toBeCloseTo(10, 5);

    // Grid snap without anchor
    const gridRes = resolveSnappedPoint({
      rawWorld: { xFt: 3.3, yFt: 7.8 },
      snapStepFt: 0.5,
    });
    expect(gridRes.snapKind).toBe("GRID");
    expect(gridRes.snappedWorld).toEqual({ xFt: 3.5, yFt: 8 });

    // Free snap when snapStepFt <= 0
    const freeRes = resolveSnappedPoint({
      rawWorld: { xFt: 3.3456, yFt: 7.8123 },
      snapStepFt: 0,
    });
    expect(freeRes.snapKind).toBe("FREE");
    expect(freeRes.snappedWorld).toEqual({ xFt: 3.346, yFt: 7.812 });
  });

  it("evaluates polygon area, centroid, transforms, strict interior overlap, and detached zones", () => {
    const ccwSquare: Point2DFt[] = [
      { xFt: 0, yFt: 0 },
      { xFt: 10, yFt: 0 },
      { xFt: 10, yFt: 10 },
      { xFt: 0, yFt: 10 },
    ];
    expect(computePolygonSignedAreaFt2(ccwSquare)).toBeCloseTo(100, 9);
    expect(computePolygonSignedAreaFt2([...ccwSquare].reverse())).toBeCloseTo(-100, 9);
    expect(computePolygonAreaFt2(ccwSquare)).toBeCloseTo(100, 9);
    expect(computePolygonCentroid(ccwSquare)).toEqual({ xFt: 5, yFt: 5 });
    expect(computePolygonBounds(ccwSquare)).toEqual({
      minX: 0,
      minY: 0,
      maxX: 10,
      maxY: 10,
      width: 10,
      height: 10,
    });

    const translated = translatePolygonVertices(ccwSquare, 10, 0);
    expect(translated[0]).toEqual({ xFt: 10, yFt: 0 });
    expect(
      pointToSegmentDistance2DFt({ xFt: 5, yFt: 3 }, { xFt: 0, yFt: 0 }, { xFt: 10, yFt: 0 }),
    ).toBeCloseTo(3, 9);
    expect(isPointInPolygon2D({ xFt: 5, yFt: 5 }, ccwSquare)).toBe(true);
    expect(isPointInPolygon2D({ xFt: 10, yFt: 5 }, ccwSquare)).toBe(true);
    expect(isPointInPolygon2D({ xFt: 12, yFt: 5 }, ccwSquare)).toBe(false);

    const rotated = rotatePolygonVertices(ccwSquare, 90);
    expect(rotated[0].xFt).toBeCloseTo(10, 9);
    expect(rotated[0].yFt).toBeCloseTo(0, 9);

    // Strict interior overlap: shared collinear edge MUST NOT return true
    expect(polygonsOverlap(ccwSquare, translated)).toBe(false);

    // Touching corner MUST NOT return true
    const cornerTouch = translatePolygonVertices(ccwSquare, 10, 10);
    expect(polygonsOverlap(ccwSquare, cornerTouch)).toBe(false);

    // Identical or interior-overlapping polygons MUST return true
    expect(polygonsOverlap(ccwSquare, ccwSquare)).toBe(true);
    const halfInside: Point2DFt[] = [
      { xFt: 0, yFt: 0 },
      { xFt: 10, yFt: 0 },
      { xFt: 10, yFt: 5 },
      { xFt: 0, yFt: 5 },
    ];
    expect(polygonsOverlap(ccwSquare, halfInside)).toBe(true);
    expect(polygonsOverlap(ccwSquare, translatePolygonVertices(ccwSquare, 5, 5))).toBe(true);

    // Detached zone BFS
    const connected = findDetachedZoneIds(
      [
        { id: "Z1", verticesFt: ccwSquare },
        { id: "Z2", verticesFt: translatePolygonVertices(ccwSquare, 11, 0) }, // 1 ft gap <= 1.5
      ],
      1.5,
    );
    expect(connected).toEqual([]);

    const detached = findDetachedZoneIds(
      [
        { id: "Z1", verticesFt: ccwSquare },
        { id: "Z2", verticesFt: translatePolygonVertices(ccwSquare, 11, 0) },
        { id: "Z3", verticesFt: translatePolygonVertices(ccwSquare, 25, 0) }, // 4 ft gap > 1.5
      ],
      1.5,
    );
    expect(detached).toEqual(["Z3"]);
  });
});

describe("Phase 1: sprinklerCoverage.ts", () => {
  it("resolves NFPA 13 coverage limits across LH, OH, EH, EC, Residential, and Storage ESFR/CMSA", () => {
    const lh = resolveNfpa13CoverageLimits(makeBaseGraphInput({ hazardClass: "LH" }));
    expect(lh.maxAreaFt2).toBe(225);
    expect(lh.maxSpacingFt).toBe(15);
    expect(lh.minSpacingFt).toBe(6);
    expect(lh.minWallDistFt).toBeCloseTo(1 / 3, 6);
    expect(lh.minClearanceFt).toBe(1.5);
    expect(lh.maxCeilingHeightFt).toBe(30);

    const ehReduced = resolveNfpa13CoverageLimits(
      makeBaseGraphInput({ hazardClass: "EH1", designDensityGpmPerFt2Override: 0.2 }),
    );
    expect(ehReduced.maxAreaFt2).toBe(130);
    expect(ehReduced.maxSpacingFt).toBe(15);

    const ec = resolveNfpa13CoverageLimits(
      makeBaseGraphInput({ hazardClass: "OH1", sprinklerCurveMode: "EXTENDED_COVERAGE" }),
    );
    expect(ec.maxAreaFt2).toBe(400);
    expect(ec.maxSpacingFt).toBe(20);

    const esfr = resolveNfpa13CoverageLimits(
      makeBaseGraphInput({
        hazardClass: "STORAGE_OVER_12FT",
        storageConfig: {
          enabled: true,
          protectionMode: "ESFR",
          commodityClass: "CLASS_IV",
          arrangement: "SINGLE_DOUBLE_ROW_RACK",
          storageHeightFt: 30,
          ceilingHeightFt: 42,
        },
      }),
    );
    expect(esfr.minClearanceFt).toBe(3.0);
    expect(esfr.maxCeilingHeightFt).toBe(45);
    expect(esfr.listedMinPressurePsi).toBe(40);

    const cmsa = resolveNfpa13CoverageLimits(
      makeBaseGraphInput({
        hazardClass: "STORAGE_OVER_12FT",
        storageConfig: {
          enabled: true,
          protectionMode: "CMSA",
          commodityClass: "CLASS_IV",
          arrangement: "PALLETIZED_SOLID_PILE",
          storageHeightFt: 25,
          ceilingHeightFt: 35,
        },
      }),
    );
    expect(cmsa.minClearanceFt).toBe(1.5);
    expect(cmsa.maxCeilingHeightFt).toBe(40);
    expect(cmsa.listedMinPressurePsi).toBe(35);
  });

  it("extracts solved normal pressures and falls back cleanly when blocked or unpiped", () => {
    const input = makeBaseGraphInput({ includeVelocityPressure: true });
    const solvedResult = solve(input);
    expect(solvedResult.status).not.toBe("BLOCK");

    if (input.network.kind !== "graph") throw new Error("Expected graph");
    const unpipedNode = { id: "UNPIPED_H", kind: "SPRINKLER" as const, xFt: 5, yFt: 5, zFt: 12 };
    const pressures = extractSolvedHeadPressures([...input.network.nodes, unpipedNode], input, solvedResult);

    expect(pressures.H1.isSolvedPressure).toBe(true);
    expect(pressures.H2.isSolvedPressure).toBe(true);
    expect(pressures.H2.pressurePsi).toBeGreaterThanOrEqual(7.0);
    expect(pressures.UNPIPED_H.isSolvedPressure).toBe(false);
    expect(pressures.UNPIPED_H.pressurePsi).toBe(7.0);

    const blockedResult: AFSSResult = { ...solvedResult, status: "BLOCK" };
    const blockedPressures = extractSolvedHeadPressures(input.network.nodes, input, blockedResult);
    expect(blockedPressures.H1.isSolvedPressure).toBe(false);
    expect(blockedPressures.H1.pressurePsi).toBe(7.0);
  });

  it("handles P_i = 0, sqrt(P/Pmin) pressure scaling, and OBSTRUCTED_CLEARANCE attenuation", () => {
    const input = makeBaseGraphInput();
    if (input.network.kind !== "graph") throw new Error("Expected graph");

    const baseResult = solve(input);
    const baseSteps = baseResult.payload!.hydraulicSteps;

    const makeResultWithHeadPressures = (pH1: number, pH2: number): AFSSResult => ({
      ...baseResult,
      status: "OK",
      payload: {
        ...baseResult.payload!,
        hydraulicSteps: baseSteps.map((step) => {
          if (step.fromNodeId === "H1") return { ...step, upstreamNormalPressurePsi: pH1 };
          if (step.fromNodeId === "H2") return { ...step, upstreamNormalPressurePsi: pH2 };
          return step;
        }),
      },
    });

    // P_i = 0 -> zero reach & wettedAreaFt2 = 0, LOW_PRESSURE
    const zeroEval = evaluateFloorplanCoverage({
      projectInput: input,
      lastResult: makeResultWithHeadPressures(0, 7),
    });
    expect(zeroEval.headById.H1.pressurePsi).toBe(0);
    expect(zeroEval.headById.H1.effectiveReachFt).toBe(0);
    expect(zeroEval.headById.H1.wettedAreaFt2).toBe(0);
    expect(zeroEval.headById.H1.flowGpm).toBe(0);
    expect(zeroEval.headById.H1.complianceStatus).toBe("LOW_PRESSURE");

    // Pressure scaling: 28 psi vs 7 psi -> sqrt(28/7) = 2x effective reach
    const scaledEval = evaluateFloorplanCoverage({
      projectInput: input,
      lastResult: makeResultWithHeadPressures(7, 28),
    });
    expect(scaledEval.headById.H2.effectiveReachFt / scaledEval.headById.H1.effectiveReachFt).toBeCloseTo(
      2.0,
      6,
    );
    expect(scaledEval.headById.H1.wettedAreaFt2).toBeLessThanOrEqual(225);
    expect(scaledEval.headById.H2.wettedAreaFt2).toBe(225);

    // OBSTRUCTED_CLEARANCE: 0 < H_clear < 1.5 ft attenuates reach; H_clear <= 0 drops to 0
    const partialObstruction = evaluateFloorplanCoverage({
      projectInput: input,
      lastResult: makeResultWithHeadPressures(7, 7),
      zoneMetaById: {
        ROOM_1: { floorElevFt: 0, storageHeightFt: 11.25 }, // H_clear = 12 - 0 - 11.25 = 0.75 ft (< 1.5)
      },
    });
    expect(partialObstruction.headById.H1.clearDropFt).toBeCloseTo(0.75, 6);
    expect(partialObstruction.headById.H1.isObstructedClearance).toBe(true);
    expect(partialObstruction.headById.H1.complianceStatus).toBe("OBSTRUCTED_CLEARANCE");
    expect(partialObstruction.headById.H1.effectiveReachFt).toBeCloseTo(
      scaledEval.headById.H1.effectiveReachFt * 0.5,
      6,
    );
    expect(
      partialObstruction.interferenceRings.some(
        (r) => r.kind === "OBSTRUCTED_CLEARANCE" && r.headIds.includes("H1"),
      ),
    ).toBe(true);

    const zeroClearance = evaluateFloorplanCoverage({
      projectInput: input,
      lastResult: makeResultWithHeadPressures(7, 7),
      zoneMetaById: {
        ROOM_1: { floorElevFt: 0, storageHeightFt: 12.5 }, // H_clear = -0.5 <= 0
      },
    });
    expect(zeroClearance.headById.H1.effectiveReachFt).toBe(0);
    expect(zeroClearance.headById.H1.complianceStatus).toBe("OBSTRUCTED_CLEARANCE");
  });

  it("supports SIDEWALL directional sectors, L-shaped dry corners, high-ceiling flags, and <6ft cold-soldering rings", () => {
    const lShapedInput = makeBaseGraphInput({
      isQuickResponse: true,
      network: {
        kind: "graph",
        nodes: [
          { id: "SUPPLY_1", kind: "SUPPLY", xFt: -10, yFt: 0, zFt: 0 },
          { id: "RISER_BASE_1", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
          { id: "RISER_TOP_1", kind: "RISER_TOP", xFt: 0, yFt: 0, zFt: 24 },
          { id: "J1", kind: "JUNCTION", xFt: 2, yFt: 7.5, zFt: 24 },
          { id: "H1", kind: "SPRINKLER", xFt: 1, yFt: 7.5, zFt: 24 },
          { id: "H2", kind: "SPRINKLER", xFt: 5, yFt: 7.5, zFt: 24 }, // 4 ft apart -> < 6 ft cold soldering!
        ],
        edges: [
          {
            id: "E_FEED",
            group: "FEED_MAIN",
            fromNodeId: "RISER_TOP_1",
            toNodeId: "RISER_BASE_1",
            lengthFt: 24,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_RISER",
            group: "RISER",
            fromNodeId: "RISER_BASE_1",
            toNodeId: "SUPPLY_1",
            lengthFt: 10,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_CM",
            group: "CROSS_MAIN",
            fromNodeId: "J1",
            toNodeId: "RISER_TOP_1",
            lengthFt: 7.76,
            nominalIn: "2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_B1",
            group: "BRANCH",
            fromNodeId: "H2",
            toNodeId: "H1",
            lengthFt: 4,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_B2",
            group: "BRANCH",
            fromNodeId: "H1",
            toNodeId: "J1",
            lengthFt: 1,
            nominalIn: "1-1/4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
        ],
        boundaries: [
          {
            id: "L_ROOM",
            label: "L-Shaped Corridor",
            ceilingHeightFt: 24,
            verticesFt: [
              { xFt: 0, yFt: 0 },
              { xFt: 30, yFt: 0 },
              { xFt: 30, yFt: 15 },
              { xFt: 15, yFt: 15 },
              { xFt: 15, yFt: 30 },
              { xFt: 0, yFt: 30 },
            ],
          },
        ],
      },
    });

    const evalRes = evaluateFloorplanCoverage({
      projectInput: lShapedInput,
      lastResult: null,
      headMetaById: {
        H1: { orientationOverride: "SIDEWALL", sidewallAzimuthDeg: 0 },
      },
    });

    // Sidewall directional sector throws forward (+X) and NOT backward (-X)
    const h1 = evalRes.headById.H1;
    expect(h1.orientation).toBe("SIDEWALL");
    expect(h1.footprintPolygonFt).toBeDefined();
    expect(isPointInPolygon2D({ xFt: 6, yFt: 7.5 }, h1.footprintPolygonFt!)).toBe(true);
    expect(isPointInPolygon2D({ xFt: -4, yFt: 7.5 }, h1.footprintPolygonFt!)).toBe(false);

    // Quick-Response > 20 ft ceiling triggers HIGH_CEILING
    expect(h1.exceedsQrCeiling20Ft).toBe(true);
    expect(h1.complianceStatus).toBe("HIGH_CEILING");

    // L-shaped room has partial coverage & dry corners/wing
    const lZone = evalRes.zoneById.L_ROOM;
    expect(lZone.zoneAreaFt2).toBeCloseTo(675, 6);
    expect(lZone.protectedPct).toBeGreaterThan(0);
    expect(lZone.protectedPct).toBeLessThan(100);
    expect(lZone.dryCellCount).toBeGreaterThan(0);
    expect(lZone.overlapPct).toBeGreaterThan(0);

    // Cold-soldering ring emitted for H1 <-> H2 (4 ft < 6 ft)
    expect(
      evalRes.interferenceRings.some(
        (r) => r.kind === "COLD_SOLDERING" && r.headIds.includes("H1") && r.headIds.includes("H2"),
      ),
    ).toBe(true);
  });

  it("matches overlapping Mezzanine vs Lobby zones by elevation and includes Standby heads in coverage", () => {
    const overlapInput = makeBaseGraphInput({
      network: {
        kind: "graph",
        nodes: [
          { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
          { id: "H_LOBBY", kind: "SPRINKLER", xFt: 10, yFt: 10, zFt: 30, kFactor: 11.2 },
          { id: "H_MEZZ", kind: "JUNCTION", xFt: 10, yFt: 10, zFt: 10, kFactor: 11.2 },
        ],
        edges: [
          {
            id: "E1",
            fromNodeId: "H_LOBBY",
            toNodeId: "R_BASE",
            group: "RISER",
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            lengthFt: 30,
            isSizeLocked: false,
            autoDetectFittings: true,
            use3DGeometryLength: true,
            fittings: [],
          },
        ],
        boundaries: [
          {
            id: "LOBBY",
            label: "Airport Lobby",
            ceilingHeightFt: 30,
            verticesFt: [
              { xFt: 0, yFt: 0 },
              { xFt: 40, yFt: 0 },
              { xFt: 40, yFt: 40 },
              { xFt: 0, yFt: 40 },
            ],
          },
          {
            id: "MEZZ",
            label: "Mezzanine",
            ceilingHeightFt: 10,
            verticesFt: [
              { xFt: 5, yFt: 5 },
              { xFt: 25, yFt: 5 },
              { xFt: 25, yFt: 25 },
              { xFt: 5, yFt: 25 },
            ],
          },
        ],
      },
    });

    const res = evaluateFloorplanCoverage({
      projectInput: overlapInput,
      lastResult: null,
      headMetaById: {
        H_MEZZ: { isStandbyHead: true },
      },
    });

    expect(res.headById.H_LOBBY.zoneId).toBe("LOBBY");
    expect(res.headById.H_MEZZ.zoneId).toBe("MEZZ");
    expect(res.zoneById.MEZZ.headCount).toBe(1);
    expect(res.zoneById.MEZZ.protectedPct).toBeGreaterThan(0);
  });
});
