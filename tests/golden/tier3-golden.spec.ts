import { describe, expect, it } from "vitest";
import nfpa13Data from "../../src/data/standards/nfpa13-2022.json";
import { recommendSprinkler, solve } from "../../src/engine";
import { AFSSResultSchema, type ProjectInput, ProjectInputSchema } from "../../src/schema/afss.schema";

function buildTier3GraphInput(
  nodes: NonNullable<Extract<ProjectInput["network"], { kind: "graph" }>["nodes"]>,
  edges: NonNullable<Extract<ProjectInput["network"], { kind: "graph" }>["edges"]>,
  overrides: Partial<ProjectInput> = {},
  boundaries?: NonNullable<Extract<ProjectInput["network"], { kind: "graph" }>["boundaries"]>,
): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: 3,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "Tier 3 Golden Spatial & Recommender Test",
      preparedByPme: "Engr. Juan Dela Cruz, PME",
      prcLicenseNo: "0012345",
    },
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "graph",
      nodes,
      edges,
      ...(boundaries ? { boundaries } : {}),
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    layout: "tree",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    kFactor: 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    ...overrides,
  });
}

describe("Tier 3 Golden Benchmarks (GLD-17 .. GLD-22 — L0-LOCKED)", () => {
  describe("GLD-17: 3D Euclidean Segment Length & Vertical Riser/Drop Elevation Head (GM-38)", () => {
    it("computes exact 3D Euclidean length sqrt(12^2 + 9^2 + 20^2) = 25 ft and 0.433*dz static head in Hazen-Williams", () => {
      const input = buildTier3GraphInput(
        [
          { id: "H_1", kind: "SPRINKLER", xFt: 12, yFt: 9, zFt: 35, kFactor: 5.6 },
          { id: "H_DROP", kind: "SPRINKLER", xFt: 0, yFt: 10, zFt: 13, kFactor: 5.6 },
          { id: "J_1", kind: "JUNCTION", xFt: 0, yFt: 0, zFt: 15 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
        ],
        [
          {
            id: "E_DIAG",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "J_1",
            lengthFt: 10, // Intentionally non-3D placeholder to assert use3DGeometryLength override
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            use3DGeometryLength: true,
            fittings: [],
          },
          {
            id: "E_DROP",
            group: "BRANCH",
            fromNodeId: "H_DROP",
            toNodeId: "J_1",
            lengthFt: 5,
            nominalIn: "1-1/4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            use3DGeometryLength: true,
            fittings: [],
          },
          {
            id: "E_RISER",
            group: "RISER",
            fromNodeId: "J_1",
            toNodeId: "R_BASE",
            lengthFt: 5,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            use3DGeometryLength: true,
            fittings: [],
          },
        ],
      );

      const res = solve(input);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload).not.toBeNull();
      AFSSResultSchema.parse(res);

      const diagStep = res.payload?.hydraulicSteps.find((s) => s.edgeId === "E_DIAG");
      const dropStep = res.payload?.hydraulicSteps.find((s) => s.edgeId === "E_DROP");
      const riserStep = res.payload?.hydraulicSteps.find((s) => s.edgeId === "E_RISER");

      expect(diagStep).toBeDefined();
      expect(Math.abs((diagStep?.straightLengthFt ?? 0) - 25.0)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs((diagStep?.elevationLossPsi ?? 0) - 0.433 * 20.0)).toBeLessThanOrEqual(1e-9);

      expect(dropStep).toBeDefined();
      const expectedDropLen = Math.hypot(0, -10, 2);
      expect(Math.abs((dropStep?.straightLengthFt ?? 0) - expectedDropLen)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs((dropStep?.elevationLossPsi ?? 0) - 0.433 * -2.0)).toBeLessThanOrEqual(1e-9);

      expect(riserStep).toBeDefined();
      expect(Math.abs((riserStep?.straightLengthFt ?? 0) - 15.0)).toBeLessThanOrEqual(1e-9);
      expect(Math.abs((riserStep?.elevationLossPsi ?? 0) - 0.433 * 15.0)).toBeLessThanOrEqual(1e-9);

      const riserDropEdges = res.payload?.canvasEquipmentSummary?.riserDropEdges ?? [];
      expect(riserDropEdges.map((e) => e.edgeId).sort()).toEqual(["E_DIAG", "E_DROP", "E_RISER"]);
      const diagSummary = riserDropEdges.find((e) => e.edgeId === "E_DIAG");
      expect(diagSummary?.deltaZFt).toBeCloseTo(20.0, 9);
      expect(diagSummary?.length3DFt).toBeCloseTo(25.0, 9);
    });

    it("uses fluid density static head (rho/144)*dz with 3D Euclidean length in Darcy-Weisbach mode", () => {
      const input = buildTier3GraphInput(
        [
          { id: "H_1", kind: "SPRINKLER", xFt: 12, yFt: 9, zFt: 35, kFactor: 5.6 },
          { id: "J_1", kind: "JUNCTION", xFt: 0, yFt: 0, zFt: 15 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
        ],
        [
          {
            id: "E_DIAG",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "J_1",
            lengthFt: 10,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            use3DGeometryLength: true,
            fittings: [],
          },
          {
            id: "E_RISER",
            group: "RISER",
            fromNodeId: "J_1",
            toNodeId: "R_BASE",
            lengthFt: 15,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            use3DGeometryLength: true,
            fittings: [],
          },
        ],
        {
          frictionModel: "darcy-weisbach",
          fluid: {
            presetId: "PROPYLENE_GLYCOL_38PCT_20F",
            fluidType: "PROPYLENE_GLYCOL",
            densityLbPerFt3: 64.8,
            dynamicViscosityCp: 8.5,
            antifreezeVolumeGal: 55,
          },
        },
      );

      const res = solve(input);
      expect(res.status).not.toBe("BLOCK");
      const diagStep = res.payload?.hydraulicSteps.find((s) => s.edgeId === "E_DIAG");
      expect(diagStep?.straightLengthFt).toBeCloseTo(25.0, 9);
      expect(diagStep?.elevationLossPsi).toBeCloseTo((64.8 / 144.0) * 20.0, 9);
    });
  });

  describe("GLD-18: Automatic Node-Angle Elbow & Tee Detector (GM-40)", () => {
    it("detects 90° elbow, 45° elbow, straight splice (<22.5°), TEE_THROUGH, and TEE_BRANCH into EXACT_TABLE Le", () => {
      const sqrtHalf = Math.SQRT1_2;
      const nodes = [
        // 45° -> straight -> 90° path into tee J_T
        { id: "H_1", kind: "SPRINKLER" as const, xFt: 0, yFt: 0, zFt: 15, kFactor: 5.6 },
        { id: "J_45", kind: "JUNCTION" as const, xFt: 10, yFt: 0, zFt: 15 },
        {
          id: "J_STR",
          kind: "JUNCTION" as const,
          xFt: 10 + 10 * sqrtHalf,
          yFt: 10 * sqrtHalf,
          zFt: 15,
        },
        {
          id: "J_T",
          kind: "JUNCTION" as const,
          xFt: 10 + 20 * sqrtHalf,
          yFt: 20 * sqrtHalf,
          zFt: 15,
        },
        // Side branch entering J_T at 90° perpendicular to outgoing +x/+y direction (dir from above is (+sqrtHalf, +sqrtHalf) -> wait let's align J_T -> R_BASE along (+sqrtHalf, +sqrtHalf))
        {
          id: "H_SIDE",
          kind: "SPRINKLER" as const,
          xFt: 10 + 20 * sqrtHalf - 10 * sqrtHalf,
          yFt: 20 * sqrtHalf + 10 * sqrtHalf,
          zFt: 15,
          kFactor: 5.6,
        },
        // Outgoing main along exact 45° NE (+sqrtHalf, +sqrtHalf), so H_1 path enters at 0° (TEE_THROUGH) and H_SIDE enters at 90° (TEE_BRANCH)
        {
          id: "J_90",
          kind: "JUNCTION" as const,
          xFt: 10 + 30 * sqrtHalf,
          yFt: 30 * sqrtHalf,
          zFt: 15,
        },
        // 90° vertical turn down into R_BASE
        {
          id: "R_BASE",
          kind: "RISER_BASE" as const,
          xFt: 10 + 30 * sqrtHalf,
          yFt: 30 * sqrtHalf,
          zFt: 0,
        },
      ];

      const makeEdges = (autoDetectFittings: boolean) => [
        {
          id: "E_1",
          group: "BRANCH" as const,
          fromNodeId: "H_1",
          toNodeId: "J_45",
          lengthFt: 10,
          nominalIn: "1-1/2" as const,
          materialId: "BLACK_STEEL_SCH40" as const,
          isSizeLocked: true,
          autoDetectFittings,
          use3DGeometryLength: true,
          fittings: [],
        },
        {
          id: "E_45_OUT",
          group: "BRANCH" as const,
          fromNodeId: "J_45",
          toNodeId: "J_STR",
          lengthFt: 10,
          nominalIn: "1-1/2" as const,
          materialId: "BLACK_STEEL_SCH40" as const,
          isSizeLocked: true,
          autoDetectFittings,
          use3DGeometryLength: true,
          fittings: [],
        },
        {
          id: "E_STR_OUT",
          group: "BRANCH" as const,
          fromNodeId: "J_STR",
          toNodeId: "J_T",
          lengthFt: 10,
          nominalIn: "1-1/2" as const,
          materialId: "BLACK_STEEL_SCH40" as const,
          isSizeLocked: true,
          autoDetectFittings,
          use3DGeometryLength: true,
          fittings: [],
        },
        {
          id: "E_SIDE",
          group: "BRANCH" as const,
          fromNodeId: "H_SIDE",
          toNodeId: "J_T",
          lengthFt: 10,
          nominalIn: "1-1/2" as const,
          materialId: "BLACK_STEEL_SCH40" as const,
          isSizeLocked: true,
          autoDetectFittings,
          use3DGeometryLength: true,
          fittings: [],
        },
        {
          id: "E_TEE_MAIN",
          group: "CROSS_MAIN" as const,
          fromNodeId: "J_T",
          toNodeId: "J_90",
          lengthFt: 10,
          nominalIn: "1-1/2" as const,
          materialId: "BLACK_STEEL_SCH40" as const,
          isSizeLocked: true,
          autoDetectFittings,
          use3DGeometryLength: true,
          fittings: [],
        },
        {
          id: "E_90_RISER",
          group: "RISER" as const,
          fromNodeId: "J_90",
          toNodeId: "R_BASE",
          lengthFt: 15,
          nominalIn: "1-1/2" as const,
          materialId: "BLACK_STEEL_SCH40" as const,
          isSizeLocked: true,
          autoDetectFittings,
          use3DGeometryLength: true,
          fittings: [],
        },
      ];

      const autoInput = buildTier3GraphInput(nodes, makeEdges(true), {
        heuristics: {
          fittingMultiplier: 1.0,
          riserValveLossPsi: 0,
          safetyMarginMode: "FIXED_PSI",
          customSafetyMarginPsi: 10,
          velocityCautionFtPerSec: 20,
          velocityCriticalFtPerSec: 32,
        },
      });
      const bareInput = buildTier3GraphInput(nodes, makeEdges(false), {
        heuristics: {
          fittingMultiplier: 1.0,
          riserValveLossPsi: 0,
          safetyMarginMode: "FIXED_PSI",
          customSafetyMarginPsi: 10,
          velocityCautionFtPerSec: 20,
          velocityCriticalFtPerSec: 32,
        },
      });

      const autoRes = solve(autoInput);
      const bareRes = solve(bareInput);
      expect(autoRes.status).not.toBe("BLOCK");
      expect(autoRes.payload).not.toBeNull();
      expect(bareRes.payload).not.toBeNull();

      const detected = autoRes.payload?.autoDetectedFittings ?? [];
      const e45 = detected.find((d) => d.edgeId === "E_45_OUT");
      const eStr = detected.find((d) => d.edgeId === "E_STR_OUT");
      const eTee = detected.find((d) => d.edgeId === "E_TEE_MAIN");
      const e90 = detected.find((d) => d.edgeId === "E_90_RISER");

      expect(e45?.fittings).toContainEqual({ type: "ELBOW_45", count: 1 });
      expect(eStr?.fittings ?? []).toEqual([]);
      expect(eTee?.fittings).toContainEqual({ type: "TEE_THROUGH", count: 1 });
      expect(eTee?.fittings).toContainEqual({ type: "TEE_BRANCH", count: 1 });
      expect(e90?.fittings).toContainEqual({ type: "ELBOW_90", count: 1 });

      const table150 = nfpa13Data.fittingEquivalentLengthsSch40C120Ft["1-1/2"];
      const step45 = autoRes.payload?.hydraulicSteps.find((s) => s.edgeId === "E_45_OUT");
      const stepTee = autoRes.payload?.hydraulicSteps.find((s) => s.edgeId === "E_TEE_MAIN");
      const step90 = autoRes.payload?.hydraulicSteps.find((s) => s.edgeId === "E_90_RISER");

      expect(step45?.fittingLengthSource).toBe("EXACT_TABLE");
      expect(step45?.fittingEquivLengthFt).toBeCloseTo(table150.ELBOW_45, 6);
      expect(stepTee?.fittingLengthSource).toBe("EXACT_TABLE");
      expect(stepTee?.fittingEquivLengthFt).toBeCloseTo(table150.TEE_THROUGH + table150.TEE_BRANCH, 6);
      expect(step90?.fittingLengthSource).toBe("EXACT_TABLE");
      expect(step90?.fittingEquivLengthFt).toBeCloseTo(table150.ELBOW_90, 6);

      expect(autoRes.payload!.demand.systemDemandPressurePsi).toBeGreaterThan(
        bareRes.payload!.demand.systemDemandPressurePsi,
      );
    });
  });

  describe("GLD-19: Diameter-Change Concentric & Eccentric Reducer Detector (GM-40)", () => {
    it("emits CONCENTRIC callout for horizontal branch diameter step and ECCENTRIC callout at z=0 supply suction transition", () => {
      const input = buildTier3GraphInput(
        [
          { id: "H_1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 15, kFactor: 5.6 },
          { id: "J_CON", kind: "JUNCTION", xFt: 10, yFt: 0, zFt: 15 },
          { id: "R_TOP", kind: "RISER_TOP", xFt: 20, yFt: 0, zFt: 15 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 20, yFt: 0, zFt: 0 },
          { id: "J_SUCT", kind: "JUNCTION", xFt: 30, yFt: 0, zFt: 0 },
          { id: "SUP_1", kind: "SUPPLY", xFt: 40, yFt: 0, zFt: 0 },
        ],
        [
          {
            id: "E_B1",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "J_CON",
            lengthFt: 10,
            nominalIn: "2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_B2",
            group: "BRANCH",
            fromNodeId: "J_CON",
            toNodeId: "R_TOP",
            lengthFt: 10,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_R1",
            group: "RISER",
            fromNodeId: "R_TOP",
            toNodeId: "R_BASE",
            lengthFt: 15,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_S1",
            group: "FEED_MAIN",
            fromNodeId: "R_BASE",
            toNodeId: "J_SUCT",
            lengthFt: 10,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_S2",
            group: "FEED_MAIN",
            fromNodeId: "J_SUCT",
            toNodeId: "SUP_1",
            lengthFt: 10,
            nominalIn: "3",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
        ],
      );

      const res = solve(input);
      expect(res.status).not.toBe("BLOCK");
      const callouts = res.payload?.reducerCallouts ?? [];

      const con = callouts.find((c) => c.nodeId === "J_CON");
      const ecc = callouts.find((c) => c.nodeId === "J_SUCT");

      expect(con).toBeDefined();
      expect(con?.kind).toBe("CONCENTRIC");
      expect(con?.fromNominalIn).toBe("2");
      expect(con?.toNominalIn).toBe("1-1/2");

      expect(ecc).toBeDefined();
      expect(ecc?.kind).toBe("ECCENTRIC");
      expect(ecc?.fromNominalIn).toBe("4");
      expect(ecc?.toNominalIn).toBe("3");

      const detectedB2 = res.payload?.autoDetectedFittings?.find((d) => d.edgeId === "E_B2");
      expect(detectedB2?.fittings.some((f) => f.type === "REDUCER" && f.count >= 1)).toBe(true);
    });
  });

  describe("GLD-20: Real-Time Spatial Red-Flag Engine", () => {
    const room40x30 = [
      {
        id: "ROOM_1",
        label: "Main Floor",
        verticesFt: [
          { xFt: 0, yFt: 0 },
          { xFt: 40, yFt: 0 },
          { xFt: 40, yFt: 30 },
          { xFt: 0, yFt: 30 },
        ],
        ceilingHeightFt: 12,
      },
    ];

    it("detects head-to-head spacing <6 ft and >S_max, wall clearance <4 in and >S_max/2, outside boundary, and ceiling height violations", () => {
      const input = buildTier3GraphInput(
        [
          { id: "H_CLOSE_1", kind: "SPRINKLER", xFt: 5, yFt: 5, zFt: 12, kFactor: 5.6 },
          { id: "H_CLOSE_2", kind: "SPRINKLER", xFt: 9.5, yFt: 5, zFt: 12, kFactor: 5.6 }, // 4.5 ft apart (<6 ft)
          { id: "H_WALL_NEAR", kind: "SPRINKLER", xFt: 0.2, yFt: 15, zFt: 12, kFactor: 5.6 }, // 0.2 ft (<4 in)
          { id: "H_WALL_FAR", kind: "SPRINKLER", xFt: 20, yFt: 15, zFt: 12, kFactor: 5.6 }, // 15 ft (>7.5 ft) & >15 ft? dist to (0.2,15)=19.8 ft (>15 ft)
          { id: "H_OUTSIDE", kind: "SPRINKLER", xFt: 45, yFt: 15, zFt: 12, kFactor: 5.6 }, // outside 40x30
          { id: "J_MAIN", kind: "JUNCTION", xFt: 15, yFt: 2, zFt: 12 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 15, yFt: 2, zFt: 0 },
        ],
        [
          {
            id: "E_1",
            group: "BRANCH",
            fromNodeId: "H_CLOSE_1",
            toNodeId: "H_CLOSE_2",
            lengthFt: 4.5,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_2",
            group: "BRANCH",
            fromNodeId: "H_CLOSE_2",
            toNodeId: "H_WALL_NEAR",
            lengthFt: 13.7,
            nominalIn: "1-1/4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_3",
            group: "BRANCH",
            fromNodeId: "H_WALL_NEAR",
            toNodeId: "H_WALL_FAR",
            lengthFt: 19.8,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_4",
            group: "BRANCH",
            fromNodeId: "H_WALL_FAR",
            toNodeId: "H_OUTSIDE",
            lengthFt: 25,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_5",
            group: "FEED_MAIN",
            fromNodeId: "H_OUTSIDE",
            toNodeId: "J_MAIN",
            lengthFt: 32,
            nominalIn: "2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_R",
            group: "RISER",
            fromNodeId: "J_MAIN",
            toNodeId: "R_BASE",
            lengthFt: 12,
            nominalIn: "3",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
        ],
        {},
        [
          {
            ...room40x30[0],
            ceilingHeightFt: 34,
          },
        ],
      );

      const res = solve(input);
      expect(res.status).toBe("WARN");
      expect(res.payload).not.toBeNull();
      expect(res.flags.some((f) => f.code === "WARN_SPATIAL_RED_FLAGS")).toBe(true);

      const codes = new Set((res.payload?.spatialViolations ?? []).map((v) => v.ruleCode));
      expect(codes.has("SPATIAL_HEAD_TOO_CLOSE")).toBe(true);
      expect(codes.has("SPATIAL_WALL_CLEARANCE_TOO_CLOSE")).toBe(true);
      expect(codes.has("SPATIAL_WALL_CLEARANCE_EXCEEDS_HALF_MAX")).toBe(true);
      expect(codes.has("SPATIAL_HEAD_OUTSIDE_BOUNDARY")).toBe(true);
      expect(codes.has("SPATIAL_CEILING_HEIGHT_EXCEEDS_CMDA")).toBe(true);
    });

    it("detects nearest-neighbor spacing exceeding S_max and QR ceiling >20 ft, while yielding 0 violations for a compliant OH1 grid", () => {
      const overSpaced = buildTier3GraphInput(
        [
          { id: "H_1", kind: "SPRINKLER", xFt: 5, yFt: 5, zFt: 24, kFactor: 5.6 },
          { id: "H_2", kind: "SPRINKLER", xFt: 23, yFt: 5, zFt: 24, kFactor: 5.6 }, // 18 ft apart (> 15 ft OH1 max)
          { id: "R_BASE", kind: "RISER_BASE", xFt: 23, yFt: 5, zFt: 0 },
        ],
        [
          {
            id: "E_1",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "H_2",
            lengthFt: 18,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_R",
            group: "RISER",
            fromNodeId: "H_2",
            toNodeId: "R_BASE",
            lengthFt: 24,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
        ],
        { isQuickResponse: true, ceilingHeightFt: 24 },
        [
          {
            id: "ROOM_QR",
            label: "QR Zone",
            verticesFt: [
              { xFt: 0, yFt: 0 },
              { xFt: 28, yFt: 0 },
              { xFt: 28, yFt: 10 },
              { xFt: 0, yFt: 10 },
            ],
            ceilingHeightFt: 24,
          },
        ],
      );

      const overRes = solve(overSpaced);
      const overCodes = new Set((overRes.payload?.spatialViolations ?? []).map((v) => v.ruleCode));
      expect(overCodes.has("SPATIAL_HEAD_SPACING_EXCEEDS_MAX")).toBe(true);
      expect(overCodes.has("SPATIAL_CEILING_HEIGHT_EXCEEDS_QR")).toBe(true);

      // Compliant 4x3 OH1 grid (10x10 ft spacing, 5 ft wall clearance) in 40x30 ft room (As = 100 <= 130 ft²)
      const compliantNodes: NonNullable<Extract<ProjectInput["network"], { kind: "graph" }>["nodes"]> = [];
      const compliantEdges: NonNullable<Extract<ProjectInput["network"], { kind: "graph" }>["edges"]> = [];
      for (let r = 0; r < 3; r++) {
        const yFt = 5 + r * 10;
        for (let c = 0; c < 4; c++) {
          const xFt = 5 + c * 10;
          compliantNodes.push({ id: `H_${r}_${c}`, kind: "SPRINKLER", xFt, yFt, zFt: 12, kFactor: 5.6 });
          if (c < 3) {
            compliantEdges.push({
              id: `EB_${r}_${c}`,
              group: "BRANCH",
              fromNodeId: `H_${r}_${c}`,
              toNodeId: `H_${r}_${c + 1}`,
              lengthFt: 10,
              nominalIn: "1-1/4",
              materialId: "BLACK_STEEL_SCH40",
              isSizeLocked: false,
              autoDetectFittings: true,
              fittings: [],
            });
          }
        }
        compliantNodes.push({ id: `J_${r}`, kind: "JUNCTION", xFt: 40, yFt, zFt: 12 });
        compliantEdges.push({
          id: `EBM_${r}`,
          group: "BRANCH",
          fromNodeId: `H_${r}_3`,
          toNodeId: `J_${r}`,
          lengthFt: 5,
          nominalIn: "1-1/2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: true,
          fittings: [],
        });
        if (r > 0) {
          compliantEdges.push({
            id: `ECM_${r}`,
            group: "CROSS_MAIN",
            fromNodeId: `J_${r - 1}`,
            toNodeId: `J_${r}`,
            lengthFt: 10,
            nominalIn: "3",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: true,
            fittings: [],
          });
        }
      }
      compliantNodes.push({ id: "R_BASE", kind: "RISER_BASE", xFt: 40, yFt: 25, zFt: 0 });
      compliantEdges.push({
        id: "ER_1",
        group: "RISER",
        fromNodeId: "J_2",
        toNodeId: "R_BASE",
        lengthFt: 12,
        nominalIn: "4",
        materialId: "BLACK_STEEL_SCH40",
        isSizeLocked: false,
        autoDetectFittings: true,
        fittings: [],
      });

      const cleanInput = buildTier3GraphInput(compliantNodes, compliantEdges, {}, room40x30);
      const cleanRes = solve(cleanInput);
      expect(cleanRes.status).toBe("OK");
      expect(cleanRes.payload?.spatialViolations ?? []).toHaveLength(0);
      expect(cleanRes.flags.some((f) => f.code === "WARN_SPATIAL_RED_FLAGS")).toBe(false);
    });
  });

  describe("GLD-21: Sprinkler Recommender Matrix (GM-41)", () => {
    const baseTreeInput = (overrides: Partial<ProjectInput> = {}): ProjectInput =>
      ProjectInputSchema.parse({
        schemaVersion: 3,
        hazardClass: "OH1",
        systemType: "wet",
        network: { kind: "idealized-tree", highestSprinklerElevFt: 20, mainRunFt: 100 },
        supply: { mode: "PUMP_AND_TANK" },
        ...overrides,
      });

    it("recommends QR / Standard / EC / Ambient Temperature Ratings / Orientations and Tier 4 ESFR/CMSA advisory", () => {
      const lhRes = solve(baseTreeInput({ hazardClass: "LH", ceilingConstruction: "FINISHED_SUSPENDED" }));
      expect(lhRes.payload?.sprinklerRecommendation).toMatchObject({
        recommendedType: "QUICK_RESPONSE",
        recommendedKFactor: 5.6,
        temperatureRatingF: 155,
        temperatureClass: "ORDINARY",
        orientation: "PENDENT",
        tier4Advisory: false,
      });

      const oh2Exposed = solve(
        baseTreeInput({
          hazardClass: "OH2",
          ceilingConstruction: "EXPOSED_UNOBSTRUCTED",
          maxAmbientCeilingTempF: 135,
        }),
      );
      expect(oh2Exposed.payload?.sprinklerRecommendation).toMatchObject({
        recommendedType: "STANDARD_SPRAY",
        recommendedKFactor: 8.0,
        temperatureRatingF: 200,
        temperatureClass: "INTERMEDIATE",
        orientation: "UPRIGHT",
      });

      const corridorOh1 = recommendSprinkler(
        baseTreeInput({
          hazardClass: "OH1",
          ceilingConstruction: "CORRIDOR_NARROW",
          maxAmbientCeilingTempF: 190,
        }),
      );
      expect(corridorOh1).toMatchObject({
        recommendedType: "STANDARD_SPRAY",
        recommendedKFactor: 5.6,
        temperatureRatingF: 286,
        temperatureClass: "HIGH",
        orientation: "SIDEWALL",
      });

      const dryEh2 = recommendSprinkler(
        baseTreeInput({
          hazardClass: "EH2",
          systemType: "dry",
          maxAmbientCeilingTempF: 260,
        }),
      );
      expect(dryEh2).toMatchObject({
        recommendedType: "STANDARD_SPRAY",
        recommendedKFactor: 11.2,
        temperatureRatingF: 360,
        temperatureClass: "EXTRA_HIGH",
        orientation: "UPRIGHT",
      });

      const ecOh1 = recommendSprinkler(
        baseTreeInput({
          hazardClass: "OH1",
          sprinklerCurveMode: "EXTENDED_COVERAGE",
          kFactor: 11.2,
        }),
      );
      expect(ecOh1.recommendedType).toBe("EXTENDED_COVERAGE");
      expect(ecOh1.recommendedKFactor).toBe(11.2);

      // Storage > 12 ft -> solve() MUST remain BLOCK with payload: null, while recommendSprinkler() advises ESFR Tier 4
      const storageInput = baseTreeInput({ hazardClass: "STORAGE_OVER_12FT" });
      const blockedSolve = solve(storageInput);
      expect(blockedSolve.status).toBe("BLOCK");
      expect(blockedSolve.payload).toBeNull();

      const storageRec = recommendSprinkler(storageInput);
      expect(storageRec.recommendedType).toBe("ESFR");
      expect(storageRec.tier4Advisory).toBe(true);
    });
  });

  describe("GLD-22: Visual Standpipe Landing Valve, Pump Room & Cistern Equipment Nodes (GM-42)", () => {
    it("accepts visual PUMP_ROOM, CISTERN, and STANDPIPE_OUTLET nodes alongside active pipe tree and syncs canvasEquipmentSummary", () => {
      const input = buildTier3GraphInput(
        [
          { id: "H_1", kind: "SPRINKLER", xFt: 10, yFt: 5, zFt: 55, kFactor: 5.6 },
          { id: "H_2", kind: "SPRINKLER", xFt: 20, yFt: 5, zFt: 55, kFactor: 5.6 },
          { id: "J_1", kind: "JUNCTION", xFt: 0, yFt: 5, zFt: 55 },
          {
            id: "SP_LV_1",
            kind: "STANDPIPE_OUTLET",
            label: '2-1/2" Landing Valve',
            xFt: 2,
            yFt: 0,
            zFt: 55,
            fixedFlowGpm: 250,
            minOperatingPressurePsi: 100,
          },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
          { id: "PUMP_RM_1", kind: "PUMP_ROOM", label: "NFPA 20 Pump Room", xFt: -8, yFt: 0, zFt: 0 },
          { id: "CISTERN_1", kind: "CISTERN", label: "NFPA 22 Cistern", xFt: -18, yFt: 0, zFt: 0 },
        ],
        [
          {
            id: "E_1",
            group: "BRANCH",
            fromNodeId: "H_2",
            toNodeId: "H_1",
            lengthFt: 10,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_2",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "J_1",
            lengthFt: 10,
            nominalIn: "1-1/4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_SP",
            group: "CROSS_MAIN",
            fromNodeId: "SP_LV_1",
            toNodeId: "J_1",
            lengthFt: 5.385,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_R",
            group: "RISER",
            fromNodeId: "J_1",
            toNodeId: "R_BASE",
            lengthFt: 55.2268,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: true,
            fittings: [],
          },
        ],
        {
          standpipe: {
            enabled: true,
            standpipeCount: 2,
            standpipeClass: "CLASS_I",
            fullySprinklered: true,
            topOutletResidualPsi: 100,
            standpipeRiserNominalIn: "4",
          },
        },
      );

      const res = solve(input);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload).not.toBeNull();
      expect(res.payload?.standpipeDemand?.standpipeCount).toBe(2);
      expect(res.payload?.cisternDimensions).toBeDefined();
      expect(res.payload?.canvasEquipmentSummary).toMatchObject({
        standpipeOutletIds: ["SP_LV_1"],
        pumpRoomNodeIds: ["PUMP_RM_1"],
        cisternNodeIds: ["CISTERN_1"],
      });
    });
  });
});
