import { describe, expect, it } from "vitest";
import {
  solve,
  validateConnectedGraphTopology,
  validateSpatialLayout,
  validateTreeDagTopology,
} from "../../src/engine";
import { generateNfpa13AutoLayout } from "../../src/features/canvas/autoLayoutGenerator";
import {
  evaluateInstalledSpatialViolations,
  type HeadCoverageMetaInput,
  type ZoneCoverageMetaInput,
} from "../../src/features/canvas/sprinklerCoverage";
import { isPointInPolygon2D } from "../../src/features/canvas/svgPointerMath";
import {
  type GraphEdge,
  type GraphNode,
  type HazardClass,
  type ProjectInput,
  ProjectInputSchema,
  type RoomPolygon,
} from "../../src/schema/afss.schema";

function makeBaseGraphInput(params: {
  hazardClass: HazardClass;
  layout: "tree" | "gridded";
  boundaries: RoomPolygon[];
  nodes?: GraphNode[];
  edges?: GraphEdge[];
  kFactor?: ProjectInput["kFactor"];
}): ProjectInput {
  const defaultNodes: GraphNode[] = params.nodes ?? [
    { id: "R_BASE", kind: "RISER_BASE", xFt: -10, yFt: 0, zFt: 0 },
    { id: "R_TOP", kind: "RISER_TOP", xFt: -10, yFt: 0, zFt: params.boundaries[0]?.ceilingHeightFt ?? 12 },
  ];
  const defaultEdges: GraphEdge[] = params.edges ?? [
    {
      id: "E_INIT_RISER",
      group: "RISER",
      fromNodeId: "R_TOP",
      toNodeId: "R_BASE",
      lengthFt: Math.max(1, params.boundaries[0]?.ceilingHeightFt ?? 12),
      nominalIn: "6",
      materialId: "BLACK_STEEL_SCH40",
      isSizeLocked: false,
      autoDetectFittings: true,
      use3DGeometryLength: true,
      fittings: [],
    },
  ];

  return ProjectInputSchema.parse({
    schemaVersion: 4,
    hazardClass: params.hazardClass,
    systemType: "wet",
    layout: params.layout,
    kFactor: params.kFactor ?? 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0 },
    network: {
      kind: "graph",
      nodes: defaultNodes,
      edges: defaultEdges,
      boundaries: params.boundaries,
    },
  });
}

function applyGeneratedGraph(
  input: ProjectInput,
  generated: { nodes: GraphNode[]; edges: GraphEdge[] },
): ProjectInput {
  if (input.network.kind !== "graph") {
    throw new Error("Expected graph network");
  }
  return {
    ...input,
    network: {
      ...input.network,
      nodes: generated.nodes,
      edges: generated.edges,
    },
  };
}

/**
 * Mirrors store `isolateRemoteAreaByRadius(targetHeadCount)` so we can verify hydraulic solves
 * with active remote heads + standby heads on large multi-zone buildings.
 */
function isolateRemoteHeads(
  input: ProjectInput,
  keepN: number,
): { isolatedInput: ProjectInput; headMetaById: Record<string, HeadCoverageMetaInput> } {
  if (input.network.kind !== "graph") {
    throw new Error("Expected graph network");
  }
  const nodes = input.network.nodes;
  const heads = nodes.filter((n) => n.kind === "SPRINKLER");
  const riser =
    nodes.find((n) => n.kind === "RISER_TOP") ?? nodes.find((n) => n.kind === "RISER_BASE") ?? nodes[0];

  const sorted = [...heads].sort((a, b) => {
    const scoreA = a.zFt * 4 + Math.hypot(a.xFt - riser.xFt, a.yFt - riser.yFt);
    const scoreB = b.zFt * 4 + Math.hypot(b.xFt - riser.xFt, b.yFt - riser.yFt);
    return scoreB - scoreA;
  });

  const activeIds = new Set(sorted.slice(0, Math.min(keepN, sorted.length)).map((n) => n.id));
  const headMetaById: Record<string, HeadCoverageMetaInput> = {};
  const nextNodes = nodes.map((n) => {
    if (n.kind !== "SPRINKLER") return n;
    const isFlowing = activeIds.has(n.id);
    headMetaById[n.id] = { isStandbyHead: !isFlowing };
    return {
      ...n,
      kind: isFlowing ? ("SPRINKLER" as const) : ("JUNCTION" as const),
    };
  });

  return {
    isolatedInput: {
      ...input,
      network: {
        ...input.network,
        nodes: nextNodes,
      },
    },
    headMetaById,
  };
}

describe("NFPA 13 Auto-Layout Generator (Phase 2A)", () => {
  const hazards: HazardClass[] = ["LH", "OH1", "EH1"];
  const layouts: Array<"tree" | "gridded"> = ["tree", "gridded"];

  describe("Single rectangular zone across LH, OH1, EH1 in tree & gridded modes", () => {
    for (const hazardClass of hazards) {
      for (const layout of layouts) {
        it(`generates compliant ${layout} layout for ${hazardClass} rectangular zone`, () => {
          const rectZone: RoomPolygon = {
            id: "ROOM_1",
            label: "Main Rectangular Bay",
            ceilingHeightFt: 14,
            verticesFt: [
              { xFt: 0, yFt: 0 },
              { xFt: 50, yFt: 0 },
              { xFt: 50, yFt: 36 },
              { xFt: 0, yFt: 36 },
            ],
          };

          const baseInput = makeBaseGraphInput({
            hazardClass,
            layout,
            boundaries: [rectZone],
            kFactor: hazardClass === "EH1" ? 8.0 : 5.6,
          });

          const generated = generateNfpa13AutoLayout({
            projectInput: baseInput,
            mode: "ALL_ZONES",
          });

          expect(generated.headCount).toBeGreaterThanOrEqual(4);
          expect(generated.edgeCount).toBe(generated.edges.length);

          // Verify edge metadata & classification contract (including hazard-aware high-flow sizing)
          const isHighFlow = hazardClass === "EH1";
          for (const edge of generated.edges) {
            expect(edge.isSizeLocked).toBe(false);
            expect(edge.autoDetectFittings).toBe(true);
            expect(edge.use3DGeometryLength).toBe(true);
            expect(edge.materialId).toBe(baseInput.pipeMaterialId);
            expect(edge.lengthFt).toBeGreaterThan(0);
            if (edge.group === "RISER") {
              expect(isHighFlow ? ["8"] : ["6", "8"]).toContain(edge.nominalIn);
            } else if (edge.group === "FEED_MAIN") {
              expect(edge.nominalIn).toBe("6");
            } else if (edge.group === "CROSS_MAIN") {
              expect(edge.nominalIn).toBe(isHighFlow ? "6" : "4");
            } else {
              expect(isHighFlow ? ["2", "2-1/2"] : ["1-1/2", "2"]).toContain(edge.nominalIn);
            }
          }

          const updatedInput = applyGeneratedGraph(baseInput, generated);
          const result = solve(updatedInput);

          // 0 spatial violations via direct validator AND evaluateInstalledSpatialViolations
          const directSpatial = validateSpatialLayout(updatedInput, generated.nodes, generated.edges, [
            rectZone,
          ]);
          expect(directSpatial).toEqual([]);

          const installedSpatial = evaluateInstalledSpatialViolations(
            updatedInput,
            undefined,
            result.payload?.spatialViolations ?? [],
          );
          expect(installedSpatial).toEqual([]);

          if (layout === "tree") {
            const topo = validateTreeDagTopology(generated.nodes, generated.edges);
            expect(topo.ok).toBe(true);
            expect(result.flags.some((f) => f.code === "BLOCK_GRAPH_NOT_A_TREE")).toBe(false);
            expect(result.flags.filter((f) => f.severity === "BLOCK")).toEqual([]);
          } else {
            const gridTopo = validateConnectedGraphTopology(generated.nodes, generated.edges);
            expect(gridTopo.ok).toBe(true);
            expect(gridTopo.loopCount).toBeGreaterThanOrEqual(1);
            expect(result.flags.filter((f) => f.severity === "BLOCK")).toEqual([]);
          }
        });
      }
    }
  });

  it("auto-orients branch lines North-South when zone height exceeds width", () => {
    const tallZone: RoomPolygon = {
      id: "TALL_BAY",
      label: "North-South Corridor Bay",
      ceilingHeightFt: 12,
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 24, yFt: 0 },
        { xFt: 24, yFt: 60 },
        { xFt: 0, yFt: 60 },
      ],
    };

    const baseInput = makeBaseGraphInput({
      hazardClass: "OH1",
      layout: "tree",
      boundaries: [tallZone],
    });

    const generated = generateNfpa13AutoLayout({
      projectInput: baseInput,
      mode: "ALL_ZONES",
    });

    const nodeById = new Map(generated.nodes.map((n) => [n.id, n]));
    const sprinklerToSprinklerBranches = generated.edges.filter((e) => {
      if (e.group !== "BRANCH") return false;
      const a = nodeById.get(e.fromNodeId);
      const b = nodeById.get(e.toNodeId);
      return a?.kind === "SPRINKLER" && b?.kind === "SPRINKLER";
    });

    expect(sprinklerToSprinklerBranches.length).toBeGreaterThan(0);
    for (const edge of sprinklerToSprinklerBranches) {
      const a = nodeById.get(edge.fromNodeId)!;
      const b = nodeById.get(edge.toNodeId)!;
      // Parallel to Y axis (North-South)
      expect(Math.abs(a.xFt - b.xFt)).toBeLessThan(0.05);
      expect(Math.abs(a.yFt - b.yFt)).toBeGreaterThan(5.9);
    }

    const updatedInput = applyGeneratedGraph(baseInput, generated);
    const result = solve(updatedInput);
    expect(
      evaluateInstalledSpatialViolations(updatedInput, undefined, result.payload?.spatialViolations ?? []),
    ).toEqual([]);
    expect(result.flags.filter((f) => f.severity === "BLOCK")).toEqual([]);
  });

  it("handles concave L-shaped 6-vertex RoomPolygon with all heads strictly inside and 0 spatial violations", () => {
    const lShapeZone: RoomPolygon = {
      id: "L_SHAPE_1",
      label: "L-Shaped Retail Wing",
      ceilingHeightFt: 12,
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 42, yFt: 0 },
        { xFt: 42, yFt: 18 },
        { xFt: 20, yFt: 18 },
        { xFt: 20, yFt: 40 },
        { xFt: 0, yFt: 40 },
      ],
    };

    for (const hazardClass of ["LH", "OH1", "EH1"] as HazardClass[]) {
      for (const layout of ["tree", "gridded"] as const) {
        const baseInput = makeBaseGraphInput({
          hazardClass,
          layout,
          boundaries: [lShapeZone],
          kFactor: hazardClass === "EH1" ? 8.0 : 5.6,
        });

        const generated = generateNfpa13AutoLayout({
          projectInput: baseInput,
          mode: "ALL_ZONES",
        });

        const sprinklers = generated.nodes.filter((n) => n.kind === "SPRINKLER");
        expect(sprinklers.length).toBeGreaterThanOrEqual(6);

        // Every generated sprinkler lies strictly inside the L-shaped polygon
        for (const h of sprinklers) {
          expect(isPointInPolygon2D({ xFt: h.xFt, yFt: h.yFt }, lShapeZone.verticesFt)).toBe(true);
        }

        const updatedInput = applyGeneratedGraph(baseInput, generated);
        const directSpatial = validateSpatialLayout(updatedInput, generated.nodes, generated.edges, [
          lShapeZone,
        ]);
        expect(directSpatial).toEqual([]);

        const result = solve(updatedInput);
        const installedSpatial = evaluateInstalledSpatialViolations(
          updatedInput,
          undefined,
          result.payload?.spatialViolations ?? [],
        );
        expect(installedSpatial).toEqual([]);

        if (layout === "tree") {
          expect(validateTreeDagTopology(generated.nodes, generated.edges).ok).toBe(true);
        } else {
          const gridTopo = validateConnectedGraphTopology(generated.nodes, generated.edges);
          expect(gridTopo.ok).toBe(true);
          expect(gridTopo.loopCount).toBeGreaterThanOrEqual(1);
        }
        expect(result.flags.filter((f) => f.severity === "BLOCK")).toEqual([]);
      }
    }
  });

  it("handles 4-zone hangar + 3m Mezzanine (5 zones, 2 elevation planes) in tree & gridded modes with 0 violations and 0 BLOCKs after isolating 33 remote heads", () => {
    const nineMetersFt = 29.5276; // 9.0 m
    const threeMetersFt = 9.8425; // 3.0 m

    const boundaries: RoomPolygon[] = [
      {
        id: "Z_LOBBY",
        label: "Lobby (9m)",
        ceilingHeightFt: nineMetersFt,
        verticesFt: [
          { xFt: 0, yFt: 0 },
          { xFt: 60, yFt: 0 },
          { xFt: 60, yFt: 50 },
          { xFt: 0, yFt: 50 },
        ],
      },
      {
        id: "Z_BAY_A",
        label: "Hangar Bay A (9m)",
        ceilingHeightFt: nineMetersFt,
        verticesFt: [
          { xFt: 60, yFt: 0 },
          { xFt: 130, yFt: 0 },
          { xFt: 130, yFt: 50 },
          { xFt: 60, yFt: 50 },
        ],
      },
      {
        id: "Z_BAY_B",
        label: "Hangar Bay B (9m)",
        ceilingHeightFt: nineMetersFt,
        verticesFt: [
          { xFt: 0, yFt: 50 },
          { xFt: 60, yFt: 50 },
          { xFt: 60, yFt: 100 },
          { xFt: 0, yFt: 100 },
        ],
      },
      {
        id: "Z_WORKSHOP",
        label: "Workshop (9m)",
        ceilingHeightFt: nineMetersFt,
        verticesFt: [
          { xFt: 60, yFt: 50 },
          { xFt: 130, yFt: 50 },
          { xFt: 130, yFt: 100 },
          { xFt: 60, yFt: 100 },
        ],
      },
      {
        id: "Z_MEZZ",
        label: "Under-Mezzanine (3m)",
        ceilingHeightFt: threeMetersFt,
        verticesFt: [
          { xFt: 6, yFt: 6 },
          { xFt: 48, yFt: 6 },
          { xFt: 48, yFt: 36 },
          { xFt: 6, yFt: 36 },
        ],
      },
    ];

    const zoneCadMetaById: Record<string, ZoneCoverageMetaInput> = {
      Z_LOBBY: { floorElevFt: 0 },
      Z_BAY_A: { floorElevFt: 0 },
      Z_BAY_B: { floorElevFt: 0 },
      Z_WORKSHOP: { floorElevFt: 0 },
      Z_MEZZ: { floorElevFt: 0 },
    };

    const existingEquipNodes: GraphNode[] = [
      { id: "R_BASE", kind: "RISER_BASE", label: "Main Riser Base", xFt: -10, yFt: 0, zFt: 0 },
      { id: "R_TOP", kind: "RISER_TOP", label: "Main Riser Top", xFt: -10, yFt: 0, zFt: nineMetersFt },
      { id: "PUMP_1", kind: "PUMP_ROOM", label: "Fire Pump Room", xFt: -22, yFt: 0, zFt: 0 },
      { id: "CISTERN_1", kind: "CISTERN", label: "Fire Water Cistern", xFt: -38, yFt: 0, zFt: 0 },
    ];

    for (const layout of ["tree", "gridded"] as const) {
      const baseInput = makeBaseGraphInput({
        hazardClass: "OH1",
        layout,
        boundaries,
        nodes: existingEquipNodes,
        kFactor: 8.0,
      });

      const generated = generateNfpa13AutoLayout({
        projectInput: baseInput,
        zoneCadMetaById,
        mode: "ALL_ZONES",
      });

      // Preserves R_BASE, PUMP_ROOM, and CISTERN
      expect(generated.nodes.some((n) => n.id === "R_BASE" && n.kind === "RISER_BASE")).toBe(true);
      expect(generated.nodes.some((n) => n.id === "PUMP_1" && n.kind === "PUMP_ROOM")).toBe(true);
      expect(generated.nodes.some((n) => n.id === "CISTERN_1" && n.kind === "CISTERN")).toBe(true);

      // Produces heads on BOTH elevation planes (~3m and ~9m)
      const sprinklers = generated.nodes.filter((n) => n.kind === "SPRINKLER");
      const lowPlaneHeads = sprinklers.filter((h) => Math.abs(h.zFt - threeMetersFt) < 1.0);
      const highPlaneHeads = sprinklers.filter((h) => Math.abs(h.zFt - nineMetersFt) < 1.0);
      expect(lowPlaneHeads.length).toBeGreaterThanOrEqual(8);
      expect(highPlaneHeads.length).toBeGreaterThanOrEqual(80);

      // Multi-elevation riser edges present
      const riserEdges = generated.edges.filter((e) => e.group === "RISER");
      expect(riserEdges.length).toBeGreaterThanOrEqual(2);

      const fullInput = applyGeneratedGraph(baseInput, generated);

      // 0 installed spatial violations on full multi-elevation building
      expect(evaluateInstalledSpatialViolations(fullInput, undefined)).toEqual([]);

      // Validate graph topology on full network
      if (layout === "tree") {
        expect(validateTreeDagTopology(generated.nodes, generated.edges).ok).toBe(true);
      } else {
        const gridTopo = validateConnectedGraphTopology(generated.nodes, generated.edges);
        expect(gridTopo.ok).toBe(true);
        expect(gridTopo.loopCount).toBeGreaterThanOrEqual(1);
      }

      // Isolate 33 remote heads and run full hydraulic solve() -> 0 BLOCK errors & 0 installed spatial violations
      const { isolatedInput, headMetaById } = isolateRemoteHeads(fullInput, 33);
      const activeSprinklers =
        isolatedInput.network.kind === "graph"
          ? isolatedInput.network.nodes.filter((n) => n.kind === "SPRINKLER")
          : [];
      expect(activeSprinklers).toHaveLength(33);

      const solved = solve(isolatedInput);
      expect(solved.flags.filter((f) => f.severity === "BLOCK")).toEqual([]);
      expect(solved.status).not.toBe("BLOCK");
      expect(solved.payload).not.toBeNull();
      expect(evaluateInstalledSpatialViolations(isolatedInput, headMetaById)).toEqual([]);
    }
  });

  it("SINGLE_ZONE mode replaces only the targeted zone and stays connected to R_BASE in tree and gridded modes", () => {
    const boundaries: RoomPolygon[] = [
      {
        id: "ZONE_A",
        label: "Zone A",
        ceilingHeightFt: 12,
        verticesFt: [
          { xFt: 0, yFt: 0 },
          { xFt: 40, yFt: 0 },
          { xFt: 40, yFt: 30 },
          { xFt: 0, yFt: 30 },
        ],
      },
      {
        id: "ZONE_B",
        label: "Zone B",
        ceilingHeightFt: 12,
        verticesFt: [
          { xFt: 40, yFt: 0 },
          { xFt: 80, yFt: 0 },
          { xFt: 80, yFt: 30 },
          { xFt: 40, yFt: 30 },
        ],
      },
    ];

    for (const layout of ["tree", "gridded"] as const) {
      const baseInput = makeBaseGraphInput({
        hazardClass: "OH1",
        layout,
        boundaries,
      });

      const initial = generateNfpa13AutoLayout({
        projectInput: baseInput,
        mode: "ALL_ZONES",
      });
      const seededInput = applyGeneratedGraph(baseInput, initial);

      const zoneAInitialHeadIds = initial.nodes
        .filter(
          (n) =>
            n.kind === "SPRINKLER" &&
            isPointInPolygon2D({ xFt: n.xFt, yFt: n.yFt }, boundaries[0].verticesFt),
        )
        .map((n) => n.id)
        .sort();

      // Now expand Zone B geometry and regenerate ONLY Zone B
      const expandedBoundaries: RoomPolygon[] = [
        boundaries[0],
        {
          id: "ZONE_B",
          label: "Zone B Expanded",
          ceilingHeightFt: 12,
          verticesFt: [
            { xFt: 40, yFt: 0 },
            { xFt: 96, yFt: 0 },
            { xFt: 96, yFt: 36 },
            { xFt: 40, yFt: 36 },
          ],
        },
      ];

      const inputWithExpandedZoneB: ProjectInput = {
        ...seededInput,
        network: {
          ...(seededInput.network as Extract<ProjectInput["network"], { kind: "graph" }>),
          boundaries: expandedBoundaries,
        },
      };

      const singleZoneResult = generateNfpa13AutoLayout({
        projectInput: inputWithExpandedZoneB,
        mode: "SINGLE_ZONE",
        targetBoundaryId: "ZONE_B",
      });

      // All Zone A heads are untouched (exact same IDs preserved)
      const zoneAAfterHeadIds = singleZoneResult.nodes
        .filter(
          (n) =>
            n.kind === "SPRINKLER" &&
            isPointInPolygon2D({ xFt: n.xFt, yFt: n.yFt }, expandedBoundaries[0].verticesFt),
        )
        .map((n) => n.id)
        .sort();
      expect(zoneAAfterHeadIds).toEqual(zoneAInitialHeadIds);

      // Zone B received fresh heads covering the expanded footprint
      const zoneBAfterHeads = singleZoneResult.nodes.filter(
        (n) =>
          n.kind === "SPRINKLER" &&
          isPointInPolygon2D({ xFt: n.xFt, yFt: n.yFt }, expandedBoundaries[1].verticesFt),
      );
      expect(zoneBAfterHeads.length).toBeGreaterThan(zoneAInitialHeadIds.length);

      // Connected to R_BASE and passes full topology + spatial validation + solve()
      const finalInput = applyGeneratedGraph(inputWithExpandedZoneB, singleZoneResult);
      if (layout === "tree") {
        const topo = validateTreeDagTopology(singleZoneResult.nodes, singleZoneResult.edges);
        expect(topo.ok).toBe(true);
        if (topo.ok) {
          expect(topo.rootNodeId).toBe("R_BASE");
        }
      } else {
        const gridTopo = validateConnectedGraphTopology(singleZoneResult.nodes, singleZoneResult.edges);
        expect(gridTopo.ok).toBe(true);
        expect(gridTopo.rootNodeId).toBe("R_BASE");
        expect(gridTopo.loopCount).toBeGreaterThanOrEqual(1);
      }

      const solved = solve(finalInput);
      expect(solved.flags.filter((f) => f.severity === "BLOCK")).toEqual([]);
      expect(
        evaluateInstalledSpatialViolations(finalInput, undefined, solved.payload?.spatialViolations ?? []),
      ).toEqual([]);
    }
  });

  it("preserves STANDPIPE_OUTLET and isolates SINGLE_ZONE replacement to target elevation band on overlapping zones", () => {
    const boundaries: RoomPolygon[] = [
      {
        id: "LOBBY_9M",
        label: "Main Lobby (9m)",
        ceilingHeightFt: 29.53,
        verticesFt: [
          { xFt: 0, yFt: 0 },
          { xFt: 60, yFt: 0 },
          { xFt: 60, yFt: 50 },
          { xFt: 0, yFt: 50 },
        ],
      },
      {
        id: "MEZZ_3M",
        label: "Mezzanine (3m)",
        ceilingHeightFt: 9.84,
        verticesFt: [
          { xFt: 8, yFt: 8 },
          { xFt: 42, yFt: 8 },
          { xFt: 42, yFt: 32 },
          { xFt: 8, yFt: 32 },
        ],
      },
    ];

    const zoneCadMetaById: Record<string, ZoneCoverageMetaInput> = {
      LOBBY_9M: { floorElevFt: 0 },
      MEZZ_3M: { floorElevFt: 0 },
    };

    const existingNodes: GraphNode[] = [
      { id: "R_BASE", kind: "RISER_BASE", xFt: -10, yFt: 0, zFt: 0 },
      { id: "R_TOP", kind: "RISER_TOP", xFt: -10, yFt: 0, zFt: 29.53 },
      { id: "SP_1", kind: "STANDPIPE_OUTLET", label: "Stairwell Standpipe", xFt: -6, yFt: 25, zFt: 29.53 },
    ];

    for (const layout of ["tree", "gridded"] as const) {
      const baseInput = makeBaseGraphInput({
        hazardClass: "OH1",
        layout,
        boundaries,
        nodes: existingNodes,
      });

      const full = generateNfpa13AutoLayout({
        projectInput: baseInput,
        zoneCadMetaById,
        mode: "ALL_ZONES",
      });

      expect(full.nodes.some((n) => n.id === "SP_1" && n.kind === "STANDPIPE_OUTLET")).toBe(true);

      const lobbyHeadIdsBefore = full.nodes
        .filter((n) => n.kind === "SPRINKLER" && Math.abs(n.zFt - 29.53) < 1.0)
        .map((n) => n.id)
        .sort();

      const afterSingle = generateNfpa13AutoLayout({
        projectInput: applyGeneratedGraph(baseInput, full),
        zoneCadMetaById,
        mode: "SINGLE_ZONE",
        targetBoundaryId: "MEZZ_3M",
      });

      // 9m Lobby heads overlapping in XY above the 3m Mezzanine remain untouched
      const lobbyHeadIdsAfter = afterSingle.nodes
        .filter((n) => n.kind === "SPRINKLER" && Math.abs(n.zFt - 29.53) < 1.0)
        .map((n) => n.id)
        .sort();
      expect(lobbyHeadIdsAfter).toEqual(lobbyHeadIdsBefore);
      expect(afterSingle.nodes.some((n) => n.id === "SP_1" && n.kind === "STANDPIPE_OUTLET")).toBe(true);

      const finalInput = applyGeneratedGraph(baseInput, afterSingle);
      expect(evaluateInstalledSpatialViolations(finalInput, undefined)).toEqual([]);
      if (layout === "tree") {
        expect(validateTreeDagTopology(afterSingle.nodes, afterSingle.edges).ok).toBe(true);
      } else {
        const gridTopo = validateConnectedGraphTopology(afterSingle.nodes, afterSingle.edges);
        expect(gridTopo.ok).toBe(true);
        expect(gridTopo.loopCount).toBeGreaterThanOrEqual(1);
      }
    }
  });
});
