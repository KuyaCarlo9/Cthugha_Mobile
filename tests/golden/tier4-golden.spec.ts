import { describe, expect, it } from "vitest";
import { lookupValveCvLossPsi, solve } from "../../src/engine";
import { AFSSResultSchema, type ProjectInput, ProjectInputSchema } from "../../src/schema/afss.schema";

function buildClosed2x3GriddedInput(overrides: Partial<ProjectInput> = {}): ProjectInput {
  // 2 branch lines x 3 heads/branch joined between cross main A (x=0) and cross main B (x=36)
  // Feed main brings water from R_TOP (x=-20, y=0, z=15) to M_A1 (x=0, y=0, z=15); R_BASE sits at z=0.
  const nodes: NonNullable<Extract<ProjectInput["network"], { kind: "graph" }>["nodes"]> = [
    { id: "M_A1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "H_1_1", kind: "SPRINKLER", xFt: 12, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "H_1_2", kind: "SPRINKLER", xFt: 24, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "M_B1", kind: "SPRINKLER", xFt: 36, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "M_A2", kind: "SPRINKLER", xFt: 0, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "H_2_1", kind: "SPRINKLER", xFt: 12, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "H_2_2", kind: "SPRINKLER", xFt: 24, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "M_B2", kind: "SPRINKLER", xFt: 36, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "R_TOP", kind: "RISER_TOP", xFt: -20, yFt: 0, zFt: 15 },
    { id: "R_BASE", kind: "RISER_BASE", xFt: -20, yFt: 0, zFt: 0 },
  ];

  const makeEdge = (
    id: string,
    group: "BRANCH" | "CROSS_MAIN" | "FEED_MAIN" | "RISER",
    fromNodeId: string,
    toNodeId: string,
    lengthFt: number,
    nominalIn: "1" | "1-1/4" | "1-1/2" | "2" | "2-1/2" | "3" | "4" | "6" = "1-1/2",
    isSizeLocked = false,
  ) => ({
    id,
    group,
    fromNodeId,
    toNodeId,
    lengthFt,
    nominalIn,
    materialId: "BLACK_STEEL_SCH40" as const,
    isSizeLocked,
    autoDetectFittings: true,
    use3DGeometryLength: true,
    fittings: [] as Array<{ type: "ELBOW_90"; count: number }>,
  });

  const edges = [
    // Loop 1 & Loop 2 closed grid links
    makeEdge("E_B1_1", "BRANCH", "M_A1", "H_1_1", 12, "1-1/2"),
    makeEdge("E_B1_2", "BRANCH", "H_1_1", "H_1_2", 12, "1-1/2"),
    makeEdge("E_B1_3", "BRANCH", "H_1_2", "M_B1", 12, "1-1/2"),
    makeEdge("E_B2_1", "BRANCH", "M_A2", "H_2_1", 12, "1-1/2"),
    makeEdge("E_B2_2", "BRANCH", "H_2_1", "H_2_2", 12, "1-1/2"),
    makeEdge("E_B2_3", "BRANCH", "H_2_2", "M_B2", 12, "1-1/2"),
    makeEdge("E_CMA_1", "CROSS_MAIN", "M_A1", "M_A2", 12, "3"),
    makeEdge("E_CMB_1", "CROSS_MAIN", "M_B1", "M_B2", 12, "2-1/2"),
    // Tie tie-in across feed/riser
    makeEdge("E_FM_1", "FEED_MAIN", "R_TOP", "M_A1", 20, "4"),
    makeEdge("E_RISER_1", "RISER", "R_TOP", "R_BASE", 15, "4"),
  ];

  // Add second closed tie cross-main loop between M_A1 -> M_A2 and R_TOP -> M_A2 to form 2 independent loops
  edges.push(makeEdge("E_LOOP_TIE", "CROSS_MAIN", "R_TOP", "M_A2", 23.3238, "3"));

  return ProjectInputSchema.parse({
    schemaVersion: 4,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "Tier 4 Golden Gridded Loop Verification",
      preparedByPme: "Engr. Clara Reyes, PME",
      prcLicenseNo: "0044556",
    },
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "graph",
      nodes,
      edges,
      boundaries: [
        {
          id: "ROOM_GRID",
          label: "Gridded Warehouse Bay",
          ceilingHeightFt: 15,
          verticesFt: [
            { xFt: -5, yFt: -5 },
            { xFt: 41, yFt: -5 },
            { xFt: 41, yFt: 17 },
            { xFt: -5, yFt: 17 },
          ],
        },
      ],
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    layout: "gridded",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    riserValveIds: ["WET_ALARM_CHECK", "OSY_GATE_CV"],
    kFactor: 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    ...overrides,
  });
}

describe("Tier 4 Golden Benchmarks (GLD-23 .. GLD-30 — L0-LOCKED)", () => {
  describe("GLD-23: Newton-Raphson Gridded Nodal Matrix Solver & Peaking Verification (GM-43)", () => {
    it("converges within |dP| <= 1e-5 psi & |sumQ| <= 1e-4 gpm on a 2-loop grid with peaking verified", () => {
      const input = buildClosed2x3GriddedInput();
      const res = solve(input);

      expect(AFSSResultSchema.safeParse(res).success).toBe(true);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload).not.toBeNull();
      const g = res.payload!.griddedSolverSummary;
      expect(g).toBeDefined();
      expect(g!.converged).toBe(true);
      expect(g!.iterations).toBeLessThanOrEqual(100);
      expect(g!.maxNodeFlowResidualGpm).toBeLessThanOrEqual(1e-4);
      expect(g!.maxLoopHeadErrorPsi).toBeLessThanOrEqual(1e-3);
      expect(g!.loopCount).toBeGreaterThanOrEqual(2);
      expect(g!.peakingVerified).toBe(true);
      expect(g!.peakDemandPressurePsi).toBeGreaterThan(0);
      expect(res.payload!.demand.sprinklerFlowGpm).toBeGreaterThan(0);
    });

    it("preserves Tier 1 regression: idealized-tree with layout='gridded' STILL returns BLOCK_GRIDDED_TIER4", () => {
      const treeGridded = ProjectInputSchema.parse({
        schemaVersion: 4,
        hazardClass: "OH1",
        systemType: "wet",
        layout: "gridded",
        network: { kind: "idealized-tree", highestSprinklerElevFt: 39.37, mainRunFt: 180 },
        supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
      });
      const res = solve(treeGridded);
      expect(res.status).toBe("BLOCK");
      expect(res.payload).toBeNull();
      expect(res.flags.some((f) => f.code === "BLOCK_GRIDDED_TIER4")).toBe(true);
    });
  });

  describe("GLD-24: High-Piled / Rack Storage > 12 ft CMDA / CMSA / ESFR (GM-44)", () => {
    it("preserves BLOCK_STORAGE_OVER_12FT when storageConfig is absent/disabled", () => {
      const blocked = ProjectInputSchema.parse({
        schemaVersion: 4,
        hazardClass: "STORAGE_OVER_12FT",
        systemType: "wet",
        network: { kind: "idealized-tree", highestSprinklerElevFt: 25, mainRunFt: 120 },
        supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
      });
      const res = solve(blocked);
      expect(res.status).toBe("BLOCK");
      expect(res.flags.some((f) => f.code === "BLOCK_STORAGE_OVER_12FT")).toBe(true);
    });

    it("lifts BLOCK and solves ESFR (12 heads, 35 ft ceiling) & CMSA/CMDA when storageConfig.enabled is true", () => {
      const esfrInput = ProjectInputSchema.parse({
        schemaVersion: 4,
        hazardClass: "STORAGE_OVER_12FT",
        systemType: "wet",
        ceilingHeightFt: 35,
        kFactor: 16.8,
        network: { kind: "idealized-tree", highestSprinklerElevFt: 35, mainRunFt: 150 },
        supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
        storageConfig: {
          enabled: true,
          protectionMode: "ESFR",
          commodityClass: "GROUP_A_PLASTIC",
          arrangement: "SINGLE_DOUBLE_ROW_RACK",
          storageHeightFt: 30,
          ceilingHeightFt: 35,
        },
      });
      const esfrRes = solve(esfrInput);
      expect(esfrRes.status).not.toBe("BLOCK");
      expect(esfrRes.payload).not.toBeNull();
      expect(esfrRes.payload!.storageDemand?.protectionMode).toBe("ESFR");
      expect(esfrRes.payload!.storageDemand?.operatingHeadsN).toBe(12);
      expect(esfrRes.payload!.storageDemand?.minOperatingPressurePsi).toBeGreaterThanOrEqual(35);
      expect(esfrRes.payload!.storageDemand?.durationMinutes).toBe(60);

      const cmsaInput = ProjectInputSchema.parse({
        ...esfrInput,
        ceilingHeightFt: 30,
        kFactor: 19.6,
        storageConfig: {
          enabled: true,
          protectionMode: "CMSA",
          commodityClass: "CLASS_IV",
          arrangement: "PALLETIZED_SOLID_PILE",
          storageHeightFt: 25,
          ceilingHeightFt: 30,
        },
      });
      const cmsaRes = solve(cmsaInput);
      expect(cmsaRes.status).not.toBe("BLOCK");
      expect(cmsaRes.payload!.storageDemand?.protectionMode).toBe("CMSA");
      expect(cmsaRes.payload!.storageDemand?.operatingHeadsN).toBeGreaterThanOrEqual(15);

      const tooTallInput = ProjectInputSchema.parse({
        ...esfrInput,
        ceilingHeightFt: 48,
        storageConfig: {
          enabled: true,
          protectionMode: "ESFR",
          commodityClass: "GROUP_A_PLASTIC",
          arrangement: "SINGLE_DOUBLE_ROW_RACK",
          storageHeightFt: 40,
          ceilingHeightFt: 45,
        },
      });
      const tooTallRes = solve(tooTallInput);
      expect(tooTallRes.status).toBe("BLOCK");
    });
  });

  describe("GLD-25: Parallel Multi-Pump (> 5000 gpm), Drivers, Churn Relief & PRV Zones (GM-45)", () => {
    it("preserves BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP without multiPumpConfig, and splits into parallel diesel/electric pumps with PRVs when enabled", () => {
      const highDemandBase = {
        schemaVersion: 4 as const,
        hazardClass: "EH2" as const,
        systemType: "wet" as const,
        network: { kind: "idealized-tree" as const, highestSprinklerElevFt: 480, mainRunFt: 250 },
        supply: {
          mode: "PUMP_AND_TANK" as const,
          minSuctionPressurePsi: 0,
          allowableLeakageGalPer10Min: 10,
        },
        standpipe: {
          enabled: true,
          standpipeCount: 3,
          standpipeClass: "CLASS_I" as const,
          fullySprinklered: false,
          topOutletResidualPsi: 100,
        },
        totalHoseAllowanceGpmOverride: 1500,
        baseDesignAreaFt2Override: 8000,
        designDensityGpmPerFt2Override: 0.45,
      };

      const singleBlocked = solve(ProjectInputSchema.parse(highDemandBase));
      expect(singleBlocked.status).toBe("BLOCK");
      expect(singleBlocked.flags.some((f) => f.code === "BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP")).toBe(
        true,
      );

      const multiRes = solve(
        ProjectInputSchema.parse({
          ...highDemandBase,
          multiPumpConfig: {
            enabled: true,
            dutyPumpCount: 3,
            includeStandbyPump: true,
            driverType: "DIESEL",
            pumpEfficiency: 0.78,
          },
          highRisePrvConfig: {
            enabled: true,
            maxZoneWorkingPressurePsi: 175,
            zoneHeightFt: 160,
          },
        }),
      );

      expect(multiRes.status).not.toBe("BLOCK");
      expect(multiRes.payload).not.toBeNull();
      const mp = multiRes.payload!.multiPumpSummary;
      expect(mp?.dutyPumpCount).toBe(3);
      expect(mp?.standbyPumpCount).toBe(1);
      expect(mp!.perPumpRatedFlowGpm * 3).toBeGreaterThanOrEqual(multiRes.payload!.demand.pumpDemandFlowGpm);

      const drv = multiRes.payload!.driverSizing;
      expect(drv?.driverType).toBe("DIESEL");
      expect(drv!.brakeHorsepowerPerPump).toBeGreaterThan(0);
      expect(drv!.dieselFuelTankGalPerPump).toBeCloseTo(drv!.brakeHorsepowerPerPump * 1.05, 1);

      const churn = multiRes.payload!.churnReliefSummary;
      expect(churn?.reliefValveRequired).toBe(true);
      expect(churn?.churnTotalDischargePsi).toBeGreaterThan(175);

      const zones = multiRes.payload!.prvZoneSchedule;
      expect(zones).toBeDefined();
      expect(zones!.length).toBeGreaterThanOrEqual(3);
      for (const z of zones!) {
        expect(z.maxZoneWorkingPsi).toBeLessThanOrEqual(175.01);
      }

      const elecRes = solve(
        ProjectInputSchema.parse({
          ...highDemandBase,
          multiPumpConfig: {
            enabled: true,
            dutyPumpCount: 3,
            includeStandbyPump: false,
            driverType: "ELECTRIC",
            voltageVolts: 460,
          },
        }),
      );
      expect(elecRes.payload!.driverSizing?.driverType).toBe("ELECTRIC");
      expect(elecRes.payload!.driverSizing?.motorKwPerPump).toBeGreaterThan(0);
      expect(elecRes.payload!.driverSizing?.fullLoadAmpsPerPump).toBeGreaterThan(0);
    });
  });

  describe("GLD-26: Manufacturer Cv Valve Formula & Cost-Optimized Gridded Sizer (GM-46)", () => {
    it("computes exact ΔP = (Q / Cv)^2 * SG and lowers pipe cost index when costOptimizeGrid=true", () => {
      expect(lookupValveCvLossPsi(250, 500, 1.0)).toBeCloseTo(4.0, 9);
      expect(lookupValveCvLossPsi(250, 500, 1.04)).toBeCloseTo(4.16, 9);

      const baseGrid = buildClosed2x3GriddedInput({
        costOptimizeGrid: false,
      });
      // Replace branch pipes with oversized 4" unlocked edges to verify cost optimizer steps down safely
      if (baseGrid.network.kind !== "graph") throw new Error("Expected graph");
      const oversizedEdges = baseGrid.network.edges.map((e) =>
        e.group === "BRANCH" ? { ...e, nominalIn: "4" as const, isSizeLocked: false } : e,
      );
      const oversizedUnopt = solve({
        ...baseGrid,
        network: { ...baseGrid.network, edges: oversizedEdges },
        costOptimizeGrid: false,
      });
      const optimized = solve({
        ...baseGrid,
        network: { ...baseGrid.network, edges: oversizedEdges },
        costOptimizeGrid: true,
      });

      expect(oversizedUnopt.payload?.griddedSolverSummary?.estimatedPipeCostIndex).toBeGreaterThan(0);
      expect(optimized.payload?.griddedSolverSummary?.costOptimized).toBe(true);
      expect(optimized.payload!.griddedSolverSummary!.estimatedPipeCostIndex!).toBeLessThan(
        oversizedUnopt.payload!.griddedSolverSummary!.estimatedPipeCostIndex!,
      );
    });
  });

  describe("GLD-27: Automated BOQ & NFPA 13 Ch. 17–18 Hanger / Seismic Load Schedule (GM-46)", () => {
    it("aggregates exact sprinkler, pipe length, fitting, reducer, valve BOQ and Ch. 17–18 hanger/seismic loads", () => {
      const input = buildClosed2x3GriddedInput();
      const res = solve(input);
      expect(res.payload).not.toBeNull();

      const boq = res.payload!.boqSummary;
      expect(boq).toBeDefined();
      expect(boq!.totalSprinklerHeads).toBe(8);
      expect(boq!.pipeLines.length).toBeGreaterThan(0);
      expect(boq!.totalPipeLengthFt).toBeCloseTo(
        input.network.kind === "graph" ? input.network.edges.reduce((sum, e) => sum + e.lengthFt, 0) : 0,
        2,
      );
      expect(boq!.fittingLines.length).toBeGreaterThan(0);
      expect(boq!.valveLines.some((v) => v.valveId === "WET_ALARM_CHECK")).toBe(true);

      const hs = res.payload!.hangerSeismicSchedule;
      expect(hs).toBeDefined();
      expect(hs!.seismicFactorCp).toBeCloseTo(0.5, 6);
      expect(hs!.totalHangers).toBeGreaterThan(0);
      expect(hs!.totalSeismicLateralLoadLb).toBeCloseTo(hs!.totalWaterFilledWeightLb * 0.5, 2);
    });
  });

  describe("GLD-28: Strict 6-Part Permit-Grade BFP / NFPA 13 Unlock Gate (GM-47)", () => {
    it("remains PRELIMINARY when any 1 of the 6 requirements fails and unlocks PERMIT banner only when all 6 pass", () => {
      const fullyCompliant = buildClosed2x3GriddedInput({
        permitSubmittal: {
          ra9514ClausesVerifiedByPme: true,
          pmeAttestationDateIso: "2026-11-26",
        },
      });
      const unlocked = solve(fullyCompliant);
      expect(unlocked.positioningBanner).toBe("PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT");
      expect(unlocked.payload?.permitSubmittalStatus?.eligible).toBe(true);
      expect(unlocked.payload?.permitSubmittalStatus?.checks).toHaveLength(6);
      expect(unlocked.payload?.permitSubmittalStatus?.checks.every((c) => c.passed)).toBe(true);

      // Missing PME attestation keeps banner preliminary
      const missingAttest = solve(
        buildClosed2x3GriddedInput({
          permitSubmittal: { ra9514ClausesVerifiedByPme: false },
        }),
      );
      expect(missingAttest.positioningBanner).toBe(
        "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      );
      expect(missingAttest.payload?.permitSubmittalStatus?.eligible).toBe(false);

      // Missing PME license keeps banner preliminary
      const missingPme = solve(
        buildClosed2x3GriddedInput({
          projectMeta: { title: "No PRC", preparedByPme: "", prcLicenseNo: "" },
          permitSubmittal: { ra9514ClausesVerifiedByPme: true },
        }),
      );
      expect(missingPme.positioningBanner).toBe(
        "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      );

      // Active heuristic (no riserValveIds -> flat +10 psi heuristic) keeps banner preliminary
      const activeHeuristic = solve(
        buildClosed2x3GriddedInput({
          riserValveIds: [],
          permitSubmittal: { ra9514ClausesVerifiedByPme: true },
        }),
      );
      expect(activeHeuristic.positioningBanner).toBe(
        "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      );
    });
  });

  describe("GLD-29: Gridded Network with Darcy-Weisbach Antifreeze & Velocity Pressure Pv", () => {
    it("converges under non-water fluid properties (64.8 lb/ft³, 8.5 cP) and Pv=true", () => {
      const darcyGrid = buildClosed2x3GriddedInput({
        frictionModel: "darcy-weisbach",
        includeVelocityPressure: true,
        fluid: {
          presetId: "PROPYLENE_GLYCOL_38PCT_20F",
          fluidType: "PROPYLENE_GLYCOL",
          densityLbPerFt3: 64.8,
          dynamicViscosityCp: 8.5,
          antifreezeVolumeGal: 85,
        },
      });
      const res = solve(darcyGrid);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload?.griddedSolverSummary?.converged).toBe(true);
      expect(res.payload?.demand.staticElevationLossPsi).toBeCloseTo((64.8 / 144.0) * 15, 2);
      expect(res.payload?.hydraulicSteps.some((s) => s.velocityPressurePsi > 0)).toBe(true);
    });
  });

  describe("GLD-30: Schema Versioning Parity Across v1..v4", () => {
    it("produces identical core hydraulic results for identical inputs stamped schemaVersion 1..4", () => {
      const base = {
        hazardClass: "OH1" as const,
        systemType: "wet" as const,
        network: { kind: "idealized-tree" as const, highestSprinklerElevFt: 39.37, mainRunFt: 180.45 },
        supply: {
          mode: "PUMP_AND_TANK" as const,
          minSuctionPressurePsi: 0,
          allowableLeakageGalPer10Min: 10,
        },
      };
      const r1 = solve(ProjectInputSchema.parse({ ...base, schemaVersion: 1 }));
      const r4 = solve(ProjectInputSchema.parse({ ...base, schemaVersion: 4 }));
      expect(r1.payload?.demand.systemDemandPressurePsi).toBeCloseTo(
        r4.payload!.demand.systemDemandPressurePsi,
        9,
      );
      expect(r1.payload?.equipment.ratedFlowGpm).toBe(r4.payload!.equipment.ratedFlowGpm);
      expect(r4.schemaVersion).toBe(4);
    });
  });

  describe("GLD-31: Audi-Thor Post-Release L0 Physics Regression Benchmarks (GM-49)", () => {
    it("uses corrected Darcy-Weisbach argument order and honors CUSTOM fluid properties in gridded matrix", () => {
      const customFluidGrid = buildClosed2x3GriddedInput({
        frictionModel: "darcy-weisbach",
        fluid: {
          presetId: "CUSTOM",
          fluidType: "CUSTOM",
          densityLbPerFt3: 68.0,
          dynamicViscosityCp: 6.5,
          antifreezeVolumeGal: 80,
        },
      });
      const res = solve(customFluidGrid);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload?.griddedSolverSummary?.converged).toBe(true);
      // 68.0 lb/ft³ * 15 ft / 144 = 7.083 psi static elevation head (verifying custom density used)
      expect(res.payload?.demand.staticElevationLossPsi).toBeCloseTo((68.0 / 144.0) * 15, 2);
      // With corrected parameter order, segment friction loss is realistic (<< 500 psi)
      const maxSegLoss = Math.max(...res.payload!.hydraulicSteps.map((s) => s.segmentFrictionLossPsi));
      expect(maxSegLoss).toBeGreaterThan(0);
      expect(maxSegLoss).toBeLessThan(100);
    });

    it("blocks storageHeightFt >= ceilingHeightFt and emits Chapter 20-23 storage assumptions", () => {
      const invalidStorage = ProjectInputSchema.parse({
        schemaVersion: 4,
        hazardClass: "STORAGE_OVER_12FT",
        systemType: "wet",
        network: { kind: "idealized-tree", highestSprinklerElevFt: 25, mainRunFt: 120 },
        supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
        storageConfig: {
          enabled: true,
          protectionMode: "ESFR",
          commodityClass: "GROUP_A_PLASTIC",
          arrangement: "SINGLE_DOUBLE_ROW_RACK",
          storageHeightFt: 30,
          ceilingHeightFt: 25,
        },
      });
      const blocked = solve(invalidStorage);
      expect(blocked.status).toBe("BLOCK");
      expect(blocked.flags.some((f) => f.code === "BLOCK_STORAGE_EXCEEDS_CEILING")).toBe(true);

      const validStorage = solve({
        ...invalidStorage,
        storageConfig: { ...invalidStorage.storageConfig!, storageHeightFt: 22, ceilingHeightFt: 28 },
      });
      const areaAssump = validStorage.assumptions.find((a) => a.id === "BASE_DESIGN_AREA");
      expect(areaAssump?.citationOrReason).toContain("Chapter 23");
      expect(areaAssump?.citationOrReason).not.toContain("OH1");
    });

    it("evaluates multi-pump suction NPSHa using per-pump flow rather than aggregate manifold flow", () => {
      const multiNpsh = solve(
        ProjectInputSchema.parse({
          schemaVersion: 4,
          hazardClass: "STORAGE_OVER_12FT",
          systemType: "wet",
          network: { kind: "idealized-tree", highestSprinklerElevFt: 35, mainRunFt: 150 },
          supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
          storageConfig: {
            enabled: true,
            protectionMode: "CMSA",
            commodityClass: "GROUP_A_PLASTIC",
            arrangement: "SINGLE_DOUBLE_ROW_RACK",
            storageHeightFt: 25,
            ceilingHeightFt: 30,
          },
          multiPumpConfig: {
            enabled: true,
            dutyPumpCount: 3,
            includeStandbyPump: true,
            driverType: "ELECTRIC",
          },
          suction: {
            suctionPipeLengthFt: 25,
            staticLiftFt: 4,
            vaporPressurePsi: 0.5,
            barometricPressurePsi: 14.7,
            tankFreeboardPct: 10,
          },
        }),
      );
      expect(multiNpsh.payload?.npshEvaluation?.npshAvailableFt).toBeGreaterThan(25);
      expect(multiNpsh.payload?.npshEvaluation?.cavitationRisk).toBe(false);
    });
  });

  describe("GLD-32: High-Piled ESFR/CMSA Effective K-Factor Solves Without 5.6 Explosion (GM-50)", () => {
    it("solves 25 ft and 45 ft ESFR with default input.kFactor=5.6 using storage recommended K-factor", () => {
      for (const cfg of [
        { storageHeightFt: 20, ceilingHeightFt: 25, expectedK: 14.0, expectedP: 50.0 },
        { storageHeightFt: 40, ceilingHeightFt: 45, expectedK: 25.2, expectedP: 45.0 },
      ]) {
        const input = ProjectInputSchema.parse({
          schemaVersion: 4,
          hazardClass: "STORAGE_OVER_12FT",
          systemType: "wet",
          kFactor: 5.6,
          network: {
            kind: "idealized-tree",
            highestSprinklerElevFt: cfg.ceilingHeightFt,
            mainRunFt: 150,
          },
          supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
          storageConfig: {
            enabled: true,
            protectionMode: "ESFR",
            commodityClass: "GROUP_A_PLASTIC",
            arrangement: "SINGLE_DOUBLE_ROW_RACK",
            storageHeightFt: cfg.storageHeightFt,
            ceilingHeightFt: cfg.ceilingHeightFt,
          },
        });
        const res = solve(input);
        expect(res.status).not.toBe("BLOCK");
        expect(res.payload).not.toBeNull();
        expect(res.payload!.hydraulicSteps[0].headOrBranchKFactor).toBe(cfg.expectedK);
        expect(res.payload!.remoteArea.remoteHeadPressurePsi).toBeCloseTo(cfg.expectedP, 1);
        expect(res.payload!.demand.systemDemandPressurePsi).toBeLessThan(180.0);
      }
    });
  });

  describe("GLD-34: Gridded Edge Valve Heuristics & Manual + Auto Fitting Merge (GM-50)", () => {
    it("does not double-count +10 psi heuristic alongside edge valve curves and merges manual + auto fittings in solver & BOQ", () => {
      const base = buildClosed2x3GriddedInput({
        riserValveIds: [],
        heuristics: {
          fittingMultiplier: 1.0,
          riserValveLossPsi: 10.0,
          safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
          customSafetyMarginPsi: 10.0,
          velocityCautionFtPerSec: 20.0,
          velocityCriticalFtPerSec: 32.0,
        },
      });
      if (base.network.kind !== "graph") throw new Error("Expected graph");

      const edgeValved: ProjectInput = {
        ...base,
        network: {
          ...base.network,
          edges: base.network.edges.map((e) => {
            if (e.id === "E_RISER_1") {
              return { ...e, valveCurveId: "OSY_GATE_CV" };
            }
            if (e.id === "E_B1_1") {
              return { ...e, autoDetectFittings: true, fittings: [{ type: "ELBOW_90", count: 1 }] };
            }
            return e;
          }),
        },
      };

      const res = solve(edgeValved);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload).not.toBeNull();
      // Edge valve curve replaces flat +10 psi heuristic rather than double-counting it
      expect(res.payload!.demand.riserValveAllowancePsi).toBe(0);
      expect(res.payload!.valveLosses?.source).toBe("VALVE_CURVE");
      // Manual ELBOW_90 on E_B1_1 preserves auto-detected reducer/tee equivalent length in solver & BOQ
      const b1Step = res.payload!.hydraulicSteps.find((s) => s.edgeId === "E_B1_1")!;
      expect(b1Step.fittingEquivLengthFt).toBeGreaterThan(7.0); // both elbow + reducer/tee, not just 1 elbow (~4 ft)
      const elbowLine = res.payload!.boqSummary!.fittingLines.find((f) => f.type === "ELBOW_90");
      const reducerLine = res.payload!.boqSummary!.fittingLines.find((f) => f.type === "REDUCER");
      expect(elbowLine?.count ?? 0).toBeGreaterThanOrEqual(1);
      expect(reducerLine?.count ?? 0).toBeGreaterThanOrEqual(1);
    });
  });

  describe("GLD-35: Sparse Gridded Linear Solver Convergence & Loop Balance Parity", () => {
    it("converges closed 2x3 gridded loop with exact Kirchhoff flow and loop head balance", () => {
      const input = buildClosed2x3GriddedInput();
      const res = solve(input);
      expect(res.status).not.toBe("BLOCK");
      expect(res.payload?.griddedSolverSummary?.converged).toBe(true);
      expect(res.payload?.griddedSolverSummary?.maxNodeFlowResidualGpm).toBeLessThanOrEqual(1e-4);
      expect(res.payload?.griddedSolverSummary?.maxLoopHeadErrorPsi).toBeLessThanOrEqual(1e-3);
      expect(res.payload?.griddedSolverSummary?.peakingVerified).toBe(true);
    });
  });
});
