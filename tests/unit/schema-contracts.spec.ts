import { describe, expect, it } from "vitest";
import heuristicsCatalog from "../../src/data/catalogs/heuristics.json";
import pipesCatalog from "../../src/data/catalogs/pipes.json";
import { solve } from "../../src/engine/index";
import {
  AFSSResultSchema,
  DurationMinutesSchema,
  InsideHoseGpmSchema,
  KFactorSchema,
  NetworkSpecSchema,
  Nfpa20NominalPipeSizeSchema,
  NominalPipeSizeSchema,
  type NominalPipeSize,
  PipeMaterialIdSchema,
  type PipeMaterialId,
  type ProjectInput,
  ProjectInputSchema,
  WaterSupplySpecSchema,
} from "../../src/schema/afss.schema";
import {
  CURRENT_SCHEMA_VERSION,
  migrateV1ToV2Preview,
  parseAndMigrateProjectInput,
  SCHEMA_VERSION_DISPATCH_TABLE,
} from "../../src/schema/migrations/index";

function buildMinimalValidV1Input(): Record<string, unknown> {
  return {
    schemaVersion: 1,
    hazardClass: "OH1",
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: 45,
      mainRunFt: 180,
    },
    supply: {
      mode: "PUMP_AND_TANK",
    },
  };
}

describe("L1-GRILL-ME Schema Contracts, Catalogs & Migrations (GM-21, GM-25, ZOD-01..04, HOOK-01..05)", () => {
  describe("1. ProjectInputSchema default expansion & numeric literal constraints", () => {
    it("expands all nested defaults on minimal valid ProjectInput payload", () => {
      const parsed = ProjectInputSchema.parse(buildMinimalValidV1Input());

      expect(parsed.schemaVersion).toBe(1);
      expect(parsed.standardsEdition).toBe("NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019");
      expect(parsed.projectMeta).toEqual({
        title: "Untitled AFSS Feasibility Study",
        preparedByPme: "",
        prcLicenseNo: "",
      });
      expect(parsed.systemType).toBe("wet");
      expect(parsed.isQuickResponse).toBe(false);
      expect(parsed.isSlopedCeilingOver2In12).toBe(false);
      expect(parsed.layout).toBe("tree");
      expect(parsed.frictionModel).toBe("hazen-williams");
      expect(parsed.includeVelocityPressure).toBe(false);
      expect(parsed.hasUnsprinkleredCombustibleConcealedSpace).toBe(false);
      expect(parsed.hasListedNitrogenGenerator98Pct).toBe(false);
      expect(parsed.kFactor).toBe(5.6);
      expect(parsed.pipeMaterialId).toBe("BLACK_STEEL_SCH40");
      expect(parsed.insideHoseAllowanceGpm).toBe(0);
      expect(parsed.pumpFeedsOutsideHose).toBe(true);
      expect(parsed.heuristics).toEqual({
        fittingMultiplier: 1.2,
        riserValveLossPsi: 10.0,
        safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
        customSafetyMarginPsi: 10.0,
        velocityCautionFtPerSec: 20.0,
        velocityCriticalFtPerSec: 32.0,
      });

      if (parsed.network.kind === "idealized-tree") {
        expect(parsed.network.pipeGroupOverrides).toEqual({});
      } else {
        expect.unreachable("Expected idealized-tree network");
      }

      if (parsed.supply.mode === "PUMP_AND_TANK") {
        expect(parsed.supply.minSuctionPressurePsi).toBe(0);
        expect(parsed.supply.allowableLeakageGalPer10Min).toBe(10);
      } else {
        expect.unreachable("Expected PUMP_AND_TANK supply");
      }
    });

    it("enforces exact numeric literal unions for kFactor, insideHoseAllowanceGpm, and durationMinutesOverride", () => {
      // Valid numeric literals
      for (const k of [5.6, 8.0, 11.2, 14.0, 16.8] as const) {
        expect(KFactorSchema.parse(k)).toBe(k);
      }
      for (const hose of [0, 50, 100] as const) {
        expect(InsideHoseGpmSchema.parse(hose)).toBe(hose);
      }
      for (const dur of [30, 60, 90, 120] as const) {
        expect(DurationMinutesSchema.parse(dur)).toBe(dur);
      }

      // Reject stringified numbers and non-standard numbers
      expect(() => KFactorSchema.parse("5.6")).toThrow();
      expect(() => KFactorSchema.parse(6.5)).toThrow();
      expect(() => InsideHoseGpmSchema.parse("50")).toThrow();
      expect(() => InsideHoseGpmSchema.parse(75)).toThrow();
      expect(() => DurationMinutesSchema.parse("90")).toThrow();
      expect(() => DurationMinutesSchema.parse(45)).toThrow();

      // Verify inside ProjectInputSchema
      const validWithLiterals = ProjectInputSchema.parse({
        ...buildMinimalValidV1Input(),
        kFactor: 11.2,
        insideHoseAllowanceGpm: 50,
        durationMinutesOverride: 60,
      });
      expect(validWithLiterals.kFactor).toBe(11.2);
      expect(validWithLiterals.insideHoseAllowanceGpm).toBe(50);
      expect(validWithLiterals.durationMinutesOverride).toBe(60);

      expect(() =>
        ProjectInputSchema.parse({
          ...buildMinimalValidV1Input(),
          kFactor: 7.5,
        }),
      ).toThrow();
    });
  });

  describe("2. Discriminated unions & Tier 2–4 optional forward-hook sub-schemas", () => {
    it("parses idealized-tree vs graph networks including boundaries, fittings, and STANDPIPE_OUTLET nodes", () => {
      const treeNet = NetworkSpecSchema.parse({
        kind: "idealized-tree",
        highestSprinklerElevFt: 39.37,
        mainRunFt: 180.45,
        spacingAlongBranchFt: 13,
        spacingBetweenBranchesFt: 10,
        pipeGroupOverrides: {
          branchNominalIn: "1-1/2",
          crossMainNominalIn: "3",
          feedMainNominalIn: "4",
          riserNominalIn: "4",
        },
      });
      expect(treeNet.kind).toBe("idealized-tree");

      const graphNet = NetworkSpecSchema.parse({
        kind: "graph",
        nodes: [
          {
            id: "H_1_1",
            kind: "SPRINKLER",
            xFt: 13,
            yFt: 0,
            zFt: 30,
            kFactor: 5.6,
            minOperatingPressurePsi: 7,
            wallClearanceFt: 6,
          },
          {
            id: "SP_OUT_1",
            kind: "STANDPIPE_OUTLET",
            xFt: 0,
            yFt: 0,
            zFt: 30,
            fixedFlowGpm: 250,
            minOperatingPressurePsi: 100,
          },
          {
            id: "R_BASE",
            kind: "RISER_BASE",
            xFt: 0,
            yFt: 0,
            zFt: 0,
          },
        ],
        edges: [
          {
            id: "E_1",
            group: "BRANCH",
            fromNodeId: "H_1_1",
            toNodeId: "SP_OUT_1",
            lengthFt: 13,
            nominalIn: "1-1/4",
            materialId: "BLACK_STEEL_SCH40",
            fittings: [
              { type: "ELBOW_90", count: 2 },
              { type: "TEE_BRANCH", count: 1 },
            ],
            valveCurveId: "VALVE_ALARM_4IN_GENERIC",
          },
        ],
        boundaries: [
          {
            id: "ROOM_1",
            verticesFt: [
              { xFt: 0, yFt: 0 },
              { xFt: 50, yFt: 0 },
              { xFt: 50, yFt: 40 },
              { xFt: 0, yFt: 40 },
            ],
            ceilingHeightFt: 12,
          },
        ],
      });

      expect(graphNet.kind).toBe("graph");
      if (graphNet.kind === "graph") {
        expect(graphNet.nodes).toHaveLength(3);
        expect(graphNet.edges[0].isSizeLocked).toBe(false);
        expect(graphNet.edges[0].autoDetectFittings).toBe(false);
        expect(graphNet.edges[0].fittings).toHaveLength(2);
        expect(graphNet.boundaries?.[0].label).toBe("Protected Zone");
      }

      // Reject graph with fewer than 2 nodes or 0 edges
      expect(() =>
        NetworkSpecSchema.parse({
          kind: "graph",
          nodes: [{ id: "N1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 10 }],
          edges: [],
        }),
      ).toThrow();
    });

    it("parses PUMP_AND_TANK vs MUNICIPAL water supplies including Tier 2 additionalFlowTests hook", () => {
      const pumpSupply = WaterSupplySpecSchema.parse({
        mode: "PUMP_AND_TANK",
        minSuctionPressurePsi: 5,
      });
      expect(pumpSupply.mode).toBe("PUMP_AND_TANK");
      if (pumpSupply.mode === "PUMP_AND_TANK") {
        expect(pumpSupply.minSuctionPressurePsi).toBe(5);
        expect(pumpSupply.allowableLeakageGalPer10Min).toBe(10);
      }

      const munSupply = WaterSupplySpecSchema.parse({
        mode: "MUNICIPAL",
        staticPressurePsi: 85,
        residualPressurePsi: 60,
        testFlowGpm: 1000,
        additionalFlowTests: [
          {
            staticPressurePsi: 85,
            residualPressurePsi: 48,
            testFlowGpm: 1500,
          },
        ],
      });
      expect(munSupply.mode).toBe("MUNICIPAL");
      if (munSupply.mode === "MUNICIPAL") {
        expect(munSupply.allowableLeakageGalPer10Min).toBe(10);
        expect(munSupply.additionalFlowTests).toHaveLength(1);
        expect(munSupply.additionalFlowTests?.[0].testFlowGpm).toBe(1500);
      }

      // Missing required municipal test fields must fail
      expect(() =>
        WaterSupplySpecSchema.parse({
          mode: "MUNICIPAL",
          staticPressurePsi: 85,
        }),
      ).toThrow();
    });

    it("parses Tier 2–4 optional forward-hook sub-schemas (standpipe, suction, fluid) with defaults", () => {
      const parsed = ProjectInputSchema.parse({
        ...buildMinimalValidV1Input(),
        standpipe: {
          enabled: true,
          standpipeCount: 2,
        },
        suction: {
          suctionPipeLengthFt: 25,
          suctionNominalIn: "5",
          staticLiftFt: -4,
        },
        fluid: {
          fluidType: "GLYCERIN",
          antifreezeVolumeGal: 55,
        },
      });

      expect(parsed.standpipe).toEqual({
        enabled: true,
        standpipeCount: 2,
        topOutletResidualPsi: 100,
      });
      expect(parsed.suction).toEqual({
        suctionPipeLengthFt: 25,
        suctionNominalIn: "5",
        staticLiftFt: -4,
        vaporPressurePsi: 0.5,
        barometricPressurePsi: 14.7,
        tankFreeboardPct: 10,
      });
      expect(parsed.fluid).toEqual({
        fluidType: "GLYCERIN",
        densityLbPerFt3: 62.4,
        dynamicViscosityCp: 1.0,
        antifreezeVolumeGal: 55,
      });

      // Verify NFPA 20 special pipe sizes ('3-1/2', '5', '12', '14', '16') are accepted by Nfpa20NominalPipeSizeSchema
      for (const sz of ["3-1/2", "5", "12", "14", "16"] as const) {
        expect(Nfpa20NominalPipeSizeSchema.parse(sz)).toBe(sz);
      }
    });
  });

  describe("3. AFSSResultSchema validation on live solve() outputs across OK, WARN, and BLOCK scenarios", () => {
    it("validates live solve() output in an OK scenario", () => {
      const okInput = ProjectInputSchema.parse(buildMinimalValidV1Input());
      const result = solve(okInput);
      const parsedResult = AFSSResultSchema.parse(result);

      expect(parsedResult.status).toBe("OK");
      expect(parsedResult.flags).toHaveLength(0);
      expect(parsedResult.payload).not.toBeNull();
      expect(parsedResult.payload?.equipment.ratedFlowGpm).toBe(750);
      expect(parsedResult.payload?.equipment.ratedNetPressurePsi).toBe(70);
      expect(parsedResult.positioningBanner).toBe(
        "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      );
    });

    it("validates live solve() output in a WARN scenario (high-rise standpipe & duration step-down)", () => {
      const warnInput = ProjectInputSchema.parse({
        ...buildMinimalValidV1Input(),
        durationMinutesOverride: 60,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 60, // >= 49.21 ft (15 m) triggers standpipe WARN
          mainRunFt: 180,
        },
      });
      const result = solve(warnInput);
      const parsedResult = AFSSResultSchema.parse(result);

      expect(parsedResult.status).toBe("WARN");
      expect(parsedResult.flags.some((f) => f.severity === "WARN")).toBe(true);
      expect(parsedResult.payload).not.toBeNull();
    });

    it("validates live solve() output in a BLOCK scenario (STORAGE_OVER_12FT and CPVC + Dry)", () => {
      const blockStorageInput = ProjectInputSchema.parse({
        ...buildMinimalValidV1Input(),
        hazardClass: "STORAGE_OVER_12FT",
      });
      const storageResult = solve(blockStorageInput);
      const parsedStorage = AFSSResultSchema.parse(storageResult);

      expect(parsedStorage.status).toBe("BLOCK");
      expect(parsedStorage.payload).toBeNull();
      expect(parsedStorage.flags.some((f) => f.severity === "BLOCK")).toBe(true);

      const blockCpvcDryInput = ProjectInputSchema.parse({
        ...buildMinimalValidV1Input(),
        systemType: "dry",
        pipeMaterialId: "CPVC_SDR13_5",
      });
      const cpvcResult = solve(blockCpvcDryInput);
      const parsedCpvc = AFSSResultSchema.parse(cpvcResult);

      expect(parsedCpvc.status).toBe("BLOCK");
      expect(parsedCpvc.payload).toBeNull();
      expect(parsedCpvc.flags.some((f) => f.severity === "BLOCK")).toBe(true);
    });
  });

  describe("4. pipes.json and heuristics.json catalog completeness against Zod schemas", () => {
    it("verifies pipes.json covers every PipeMaterialIdSchema and NominalPipeSizeSchema entry", () => {
      const expectedMaterials = PipeMaterialIdSchema.options;
      const expectedSizes = NominalPipeSizeSchema.options;

      expect(pipesCatalog.nominalSizeOrder).toEqual(expectedSizes);

      for (const materialId of expectedMaterials) {
        const matSpec = pipesCatalog.materials[materialId as PipeMaterialId];
        expect(matSpec).toBeDefined();
        expect(matSpec.id).toBe(materialId);
        expect(matSpec.roughnessIn).toBeGreaterThan(0);

        const maxSizeIdx = expectedSizes.indexOf(matSpec.maxNominalIn as NominalPipeSize);
        expect(maxSizeIdx).toBeGreaterThanOrEqual(0);

        const allowedSizesForMaterial = expectedSizes.slice(0, maxSizeIdx + 1);
        for (const nomSize of allowedSizesForMaterial) {
          const idIn = (matSpec.internalDiametersIn as Record<string, number>)[nomSize];
          const dnMm = (matSpec.dnMm as Record<string, number>)[nomSize];
          expect(typeof idIn).toBe("number");
          expect(idIn).toBeGreaterThan(0);
          expect(typeof dnMm).toBe("number");
          expect(dnMm).toBeGreaterThan(0);
        }
      }
    });

    it("verifies heuristics.json matches ProjectInputSchema.shape.heuristics default values and bounds", () => {
      const defaultHeuristics = ProjectInputSchema.parse(buildMinimalValidV1Input()).heuristics;

      expect(heuristicsCatalog.source).toBe("heuristic");
      expect(heuristicsCatalog.defaults.fittingMultiplier.value).toBe(defaultHeuristics.fittingMultiplier);
      expect(heuristicsCatalog.defaults.riserValveLossPsi.value).toBe(defaultHeuristics.riserValveLossPsi);
      expect(heuristicsCatalog.defaults.safetyMargin.mode).toBe(defaultHeuristics.safetyMarginMode);
      expect(heuristicsCatalog.defaults.safetyMargin.minFixedPsi).toBe(
        defaultHeuristics.customSafetyMarginPsi,
      );
      expect(heuristicsCatalog.defaults.velocityLimitsFtPerSec.cautionAdvisory).toBe(
        defaultHeuristics.velocityCautionFtPerSec,
      );
      expect(heuristicsCatalog.defaults.velocityLimitsFtPerSec.criticalAdvisory).toBe(
        defaultHeuristics.velocityCriticalFtPerSec,
      );
    });
  });

  describe("5. parseAndMigrateProjectInput & migrateV1ToV2Preview round-trip determinism", () => {
    it("maintains round-trip determinism across raw objects and serialized JSON strings", () => {
      expect(CURRENT_SCHEMA_VERSION).toBe(1);
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[1]).toBe("function");

      const raw = {
        ...buildMinimalValidV1Input(),
        isQuickResponse: true,
        ceilingHeightFt: 16,
        insideHoseAllowanceGpm: 50,
        supply: {
          mode: "MUNICIPAL",
          staticPressurePsi: 80,
          residualPressurePsi: 55,
          testFlowGpm: 1200,
        },
      };

      const pass1 = parseAndMigrateProjectInput(raw);
      const serialized = JSON.stringify(pass1);
      const pass2 = parseAndMigrateProjectInput(serialized);
      const pass3 = parseAndMigrateProjectInput(pass2);

      expect(pass2).toEqual(pass1);
      expect(pass3).toEqual(pass1);

      const res1 = solve(pass1);
      const res2 = solve(pass2);
      expect(res1.inputHash).toBe(res2.inputHash);
      expect(res1).toEqual(res2);
    });

    it("rejects unsupported schemaVersion or malformed JSON payloads deterministically", () => {
      expect(() =>
        parseAndMigrateProjectInput({
          ...buildMinimalValidV1Input(),
          schemaVersion: 99,
        }),
      ).toThrow(/Unsupported schemaVersion 99/);

      expect(() => parseAndMigrateProjectInput("{ bad json")).toThrow(
        /Invalid JSON string passed to parseAndMigrateProjectInput/,
      );

      expect(() => parseAndMigrateProjectInput(null)).toThrow(/expected a non-null JSON object/);
    });

    it("upgrades an idealized-tree v1 ProjectInput into a lossless v2 graph-ready preview structure", () => {
      const v1Input: ProjectInput = parseAndMigrateProjectInput({
        ...buildMinimalValidV1Input(),
        projectMeta: {
          title: "Makati Commercial Tower",
          preparedByPme: "Engr. Juan Dela Cruz",
          prcLicenseNo: "0012345",
          buildingStoreys: 5,
        },
        kFactor: 8.0,
        insideHoseAllowanceGpm: 100,
      });

      const v2PreviewA = migrateV1ToV2Preview(v1Input);
      const v2PreviewB = migrateV1ToV2Preview(v1Input);

      // Deterministic across repeated calls
      expect(v2PreviewA).toEqual(v2PreviewB);
      expect(v2PreviewA.schemaVersion).toBe(2);
      expect(v2PreviewA.network.kind).toBe("graph");

      // Preserves all canonical US Customary fields losslessly
      expect(v2PreviewA.hazardClass).toBe(v1Input.hazardClass);
      expect(v2PreviewA.kFactor).toBe(8.0);
      expect(v2PreviewA.insideHoseAllowanceGpm).toBe(100);
      expect(v2PreviewA.projectMeta).toEqual(v1Input.projectMeta);
      expect(v2PreviewA.heuristics).toEqual(v1Input.heuristics);
      expect(v2PreviewA.v1MigrationMetadata).toEqual({
        migratedFromSchemaVersion: 1,
        sourceNetworkKind: "idealized-tree",
        preservedHighestSprinklerElevFt: 45,
        preservedMainRunFt: 180,
      });

      // Graph structure validates against NetworkSpecSchema and solves cleanly when wrapped in v1 graph mode
      const validatedGraphNet = NetworkSpecSchema.parse(v2PreviewA.network);
      expect(validatedGraphNet.kind).toBe("graph");
      if (validatedGraphNet.kind === "graph") {
        expect(validatedGraphNet.nodes.filter((n) => n.kind === "SPRINKLER")).toHaveLength(12);
        expect(validatedGraphNet.nodes.some((n) => n.kind === "RISER_TOP")).toBe(true);
        expect(validatedGraphNet.nodes.some((n) => n.kind === "RISER_BASE")).toBe(true);
        expect(validatedGraphNet.edges.length).toBeGreaterThan(0);
      }

      const v1WithUpgradedGraph: ProjectInput = {
        ...v1Input,
        network: v2PreviewA.network,
      };
      const resultFromIdealized = solve(v1Input);
      const resultFromMigratedGraph = solve(v1WithUpgradedGraph);

      expect(resultFromMigratedGraph.status).toBe(resultFromIdealized.status);
      expect(resultFromMigratedGraph.payload?.demand.sprinklerFlowGpm).toBeCloseTo(
        resultFromIdealized.payload?.demand.sprinklerFlowGpm ?? 0,
        9,
      );
      expect(resultFromMigratedGraph.payload?.demand.systemDemandPressurePsi).toBeCloseTo(
        resultFromIdealized.payload?.demand.systemDemandPressurePsi ?? 0,
        9,
      );
    });
  });
});
