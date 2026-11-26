import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  computeHangerSeismicSchedule,
  evaluateHighPiledStorage,
  evaluateHighRisePrvZones,
  evaluateMultiPumpAndDrivers,
  evaluatePermitSubmittalGate,
  lookupValveCvLossPsi,
  solve,
} from "../../src/engine";
import { AFSSResultSchema, type ProjectInput, ProjectInputSchema } from "../../src/schema/afss.schema";

function makeBasePermitInput(): ProjectInput {
  const nodes = [
    { id: "M_A1", kind: "SPRINKLER" as const, xFt: 0, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "H_1_1", kind: "SPRINKLER" as const, xFt: 12, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "H_1_2", kind: "SPRINKLER" as const, xFt: 24, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "M_B1", kind: "SPRINKLER" as const, xFt: 36, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "M_A2", kind: "SPRINKLER" as const, xFt: 0, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "H_2_1", kind: "SPRINKLER" as const, xFt: 12, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "H_2_2", kind: "SPRINKLER" as const, xFt: 24, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "M_B2", kind: "SPRINKLER" as const, xFt: 36, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "R_TOP", kind: "RISER_TOP" as const, xFt: -20, yFt: 0, zFt: 15 },
    { id: "R_BASE", kind: "RISER_BASE" as const, xFt: -20, yFt: 0, zFt: 0 },
  ];
  const e = (
    id: string,
    group: "BRANCH" | "CROSS_MAIN" | "FEED_MAIN" | "RISER",
    fromNodeId: string,
    toNodeId: string,
    lengthFt: number,
    nominalIn: "1-1/2" | "2-1/2" | "3" | "4",
  ) => ({
    id,
    group,
    fromNodeId,
    toNodeId,
    lengthFt,
    nominalIn,
    materialId: "BLACK_STEEL_SCH40" as const,
    isSizeLocked: false,
    autoDetectFittings: true,
    use3DGeometryLength: true,
    fittings: [],
  });
  return ProjectInputSchema.parse({
    schemaVersion: 4,
    projectMeta: {
      title: "Property Test Permit Baseline",
      preparedByPme: "Engr. Test, PME",
      prcLicenseNo: "009911",
    },
    hazardClass: "OH1",
    systemType: "wet",
    layout: "gridded",
    riserValveIds: ["WET_ALARM_CHECK", "OSY_GATE_CV"],
    network: {
      kind: "graph",
      nodes,
      edges: [
        e("E_B1_1", "BRANCH", "M_A1", "H_1_1", 12, "1-1/2"),
        e("E_B1_2", "BRANCH", "H_1_1", "H_1_2", 12, "1-1/2"),
        e("E_B1_3", "BRANCH", "H_1_2", "M_B1", 12, "1-1/2"),
        e("E_B2_1", "BRANCH", "M_A2", "H_2_1", 12, "1-1/2"),
        e("E_B2_2", "BRANCH", "H_2_1", "H_2_2", 12, "1-1/2"),
        e("E_B2_3", "BRANCH", "H_2_2", "M_B2", 12, "1-1/2"),
        e("E_CMA_1", "CROSS_MAIN", "M_A1", "M_A2", 12, "3"),
        e("E_CMB_1", "CROSS_MAIN", "M_B1", "M_B2", 12, "2-1/2"),
        e("E_FM_1", "FEED_MAIN", "R_TOP", "M_A1", 20, "4"),
        e("E_LOOP_TIE", "CROSS_MAIN", "R_TOP", "M_A2", 23.3238, "3"),
        e("E_RISER_1", "RISER", "R_TOP", "R_BASE", 15, "4"),
      ],
      boundaries: [
        {
          id: "ROOM_1",
          label: "Bay",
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
    supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
    permitSubmittal: { ra9514ClausesVerifiedByPme: true },
  });
}

describe("Tier 4 Property & Mathematical Invariants (GM-43..GM-48)", () => {
  it("1. Valve Cv orifice law ΔP = (Q/Cv)^2 * SG is strictly monotonic in Q and SG and inverse in Cv", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 50, max: 5000, noNaN: true }),
        fc.double({ min: 10, max: 3000, noNaN: true }),
        fc.double({ min: 0.9, max: 1.3, noNaN: true }),
        (cv, flowGpm, sg) => {
          const dp1 = lookupValveCvLossPsi(cv, flowGpm, sg);
          const dp2 = lookupValveCvLossPsi(cv, flowGpm * 1.5, sg);
          const dpHigherCv = lookupValveCvLossPsi(cv * 1.5, flowGpm, sg);
          expect(dp1).toBeGreaterThanOrEqual(0);
          expect(dp2).toBeGreaterThan(dp1);
          expect(dpHigherCv).toBeLessThan(dp1);
        },
      ),
      { numRuns: 50 },
    );
  });

  it("2. High-piled storage demand scales non-decreasingly with ceiling & storage height", () => {
    const modes = ["CMDA", "CMSA", "ESFR"] as const;
    const commodities = ["CLASS_I_II", "CLASS_III", "CLASS_IV", "GROUP_A_PLASTIC"] as const;
    const base = makeBasePermitInput();
    fc.assert(
      fc.property(
        fc.constantFrom(...modes),
        fc.constantFrom(...commodities),
        fc.double({ min: 14, max: 30, noNaN: true }),
        (mode, commodity, storageFt) => {
          const ceilLow = Math.max(storageFt + 3, 20);
          const ceilHigh = 45;
          const resLow = evaluateHighPiledStorage({
            ...base,
            hazardClass: "STORAGE_OVER_12FT",
            storageConfig: {
              enabled: true,
              protectionMode: mode,
              commodityClass: commodity,
              arrangement: "SINGLE_DOUBLE_ROW_RACK",
              storageHeightFt: storageFt,
              ceilingHeightFt: ceilLow,
            },
          });
          const resHigh = evaluateHighPiledStorage({
            ...base,
            hazardClass: "STORAGE_OVER_12FT",
            storageConfig: {
              enabled: true,
              protectionMode: mode,
              commodityClass: commodity,
              arrangement: "SINGLE_DOUBLE_ROW_RACK",
              storageHeightFt: storageFt,
              ceilingHeightFt: ceilHigh,
            },
          });
          expect(resLow).toBeDefined();
          expect(resHigh).toBeDefined();
          const lowFlow =
            resLow!.operatingHeadsN * resLow!.recommendedKFactor * Math.sqrt(resLow!.minOperatingPressurePsi);
          const highFlow =
            resHigh!.operatingHeadsN *
            resHigh!.recommendedKFactor *
            Math.sqrt(resHigh!.minOperatingPressurePsi);
          expect(lowFlow).toBeGreaterThan(0);
          expect(highFlow).toBeGreaterThanOrEqual(lowFlow - 1e-6);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("3. Multi-pump sizing conserves total rated flow (totalRatedFlow >= demandFlow within 5000 gpm/pump NFPA 20 ceiling) and diesel fuel scales with BHP", () => {
    const base = makeBasePermitInput();
    fc.assert(
      fc.property(
        fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4),
        fc.double({ min: 500, max: 9500, noNaN: true }),
        fc.double({ min: 60, max: 220, noNaN: true }),
        (rawDutyCount, demandGpm, netPsi) => {
          const dutyCount = (
            demandGpm > rawDutyCount * 5000 ? Math.min(4, Math.ceil(demandGpm / 5000)) : rawDutyCount
          ) as 1 | 2 | 3 | 4;
          const mp = evaluateMultiPumpAndDrivers({
            input: {
              ...base,
              multiPumpConfig: {
                enabled: true,
                dutyPumpCount: dutyCount,
                includeStandbyPump: true,
                driverType: "DIESEL",
              },
            },
            firePumpRequired: true,
            pumpDemandFlowGpm: demandGpm,
            ratedNetPressurePsi: netPsi,
          });
          expect(mp).toBeDefined();
          expect(mp!.summary.totalRatedFlowGpm).toBeGreaterThanOrEqual(demandGpm);
          expect(mp!.driverSizing.brakeHorsepowerPerPump).toBeGreaterThan(0);
          expect(mp!.driverSizing.totalDieselFuelTankGal ?? 0).toBeGreaterThan(0);
        },
      ),
      { numRuns: 40 },
    );
  });

  it("4. High-rise PRV zone schedule keeps every zone maxZoneWorkingPsi <= targetWorkingPsi", () => {
    const base = makeBasePermitInput();
    fc.assert(
      fc.property(
        fc.double({ min: 80, max: 450, noNaN: true }),
        fc.double({ min: 80, max: 260, noNaN: true }),
        (buildingHtFt, pumpDischargePsi) => {
          const zones = evaluateHighRisePrvZones({
            input: {
              ...base,
              highRisePrvConfig: {
                enabled: true,
                maxZoneWorkingPressurePsi: 175,
                zoneHeightFt: 150,
              },
            },
            highestElevFt: buildingHtFt,
            churnTotalDischargePressurePsi: pumpDischargePsi,
            systemDemandPressurePsi: Math.max(40, pumpDischargePsi - 20),
          });
          expect(zones).toBeDefined();
          expect(zones!.length).toBeGreaterThanOrEqual(1);
          for (const z of zones!) {
            expect(z.maxZoneWorkingPsi).toBeLessThanOrEqual(175.01);
          }
        },
      ),
      { numRuns: 40 },
    );
  });

  it("5. Hanger & seismic schedule obeys Fpw = Cp * Wp exactly for every non-empty pipe line", () => {
    fc.assert(
      fc.property(
        fc.double({ min: 5, max: 250, noNaN: true }),
        fc.constantFrom("1-1/2" as const, "2-1/2" as const, "4" as const, "6" as const),
        (lenFt, nomIn) => {
          const sched = computeHangerSeismicSchedule({
            totalSprinklerHeads: 8,
            sprinklerLines: [],
            pipeLines: [
              {
                materialId: "BLACK_STEEL_SCH40",
                nominalIn: nomIn,
                totalLengthFt: lenFt,
                estimatedCostIndex: lenFt * 5,
              },
            ],
            fittingLines: [],
            reducerLines: [],
            valveLines: [],
            totalPipeLengthFt: lenFt,
            totalEstimatedCostIndex: lenFt * 5,
          });
          expect(sched.totalHangers).toBeGreaterThanOrEqual(1);
          const expectedLateral = sched.totalWaterFilledWeightLb * sched.seismicFactorCp;
          expect(sched.totalSeismicLateralLoadLb).toBeCloseTo(expectedLateral, 0);
        },
      ),
      { numRuns: 30 },
    );
  });

  it("6. Permit gate strictly blocks unlock unless all 6 prerequisites pass simultaneously", () => {
    const clean = makeBasePermitInput();
    const resClean = solve(clean);
    expect(AFSSResultSchema.safeParse(resClean).success).toBe(true);
    expect(resClean.positioningBanner).toBe("PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT");

    const missingPme = solve({
      ...clean,
      projectMeta: { ...clean.projectMeta, preparedByPme: "" },
    });
    expect(missingPme.positioningBanner).toBe("PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL");

    const unverifiedRa = solve({
      ...clean,
      permitSubmittal: { ra9514ClausesVerifiedByPme: false },
    });
    expect(unverifiedRa.positioningBanner).toBe(
      "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    );

    const gateDirect = evaluatePermitSubmittalGate({
      input: clean,
      assumptions: resClean.assumptions,
      hydraulicSteps: resClean.payload!.hydraulicSteps,
      flags: resClean.flags,
      spatialViolations: [],
      griddedSolverSummary: resClean.payload?.griddedSolverSummary,
    });
    expect(gateDirect.eligible).toBe(true);
    expect(gateDirect.checks).toHaveLength(6);
  });
});
