import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  barPerMToPsiPerFt,
  barToPsi,
  convertSIToUS,
  convertUSToSI,
  darcyWeisbachLossPsi,
  fpsToMps,
  ft2ToM2,
  ftToM,
  galToM3,
  getActualPipeIdIn,
  gpmPerFt2ToMmPerMin,
  gpmToLpm,
  hazenWilliamsLossPerFt,
  inToMm,
  kMetricToKUs,
  kUsToKMetric,
  lpmToGpm,
  m2ToFt2,
  m3ToGal,
  mmPerMinToGpmPerFt2,
  mmToIn,
  mpsToFps,
  mToFt,
  psiPerFtToBarPerM,
  psiToBar,
  solve,
} from "../../src/engine";
import type {
  DurationMinutes,
  HazardClass,
  InsideHoseGpm,
  KFactor,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
  UnitCategory,
} from "../../src/schema/afss.schema";

const NOMINAL_SIZES: readonly NominalPipeSize[] = [
  "1",
  "1-1/4",
  "1-1/2",
  "2",
  "2-1/2",
  "3",
  "4",
  "6",
  "8",
  "10",
];

const CPVC_SIZES: readonly NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3"];

const VALID_HAZARDS: readonly Exclude<HazardClass, "STORAGE_OVER_12FT">[] = [
  "LH",
  "OH1",
  "OH2",
  "EH1",
  "EH2",
];

const K_FACTORS: readonly KFactor[] = [5.6, 8.0, 11.2, 14.0, 16.8];
const INSIDE_HOSES: readonly InsideHoseGpm[] = [0, 50, 100];
const DURATIONS: readonly DurationMinutes[] = [30, 60, 90, 120];
const MATERIALS: readonly PipeMaterialId[] = [
  "BLACK_STEEL_SCH40",
  "BLACK_STEEL_SCH10",
  "GALV_STEEL_SCH40",
  "CPVC_SDR13_5",
];

function buildValidInputArb(): fc.Arbitrary<ProjectInput> {
  return fc
    .record({
      hazardClass: fc.constantFrom(...VALID_HAZARDS),
      systemType: fc.constantFrom("wet" as const, "dry" as const),
      isQuickResponse: fc.boolean(),
      isSlopedCeilingOver2In12: fc.boolean(),
      ceilingHeightFt: fc.double({ min: 8, max: 30, noNaN: true, noDefaultInfinity: true }),
      highestSprinklerElevFt: fc.double({ min: 0, max: 300, noNaN: true, noDefaultInfinity: true }),
      mainRunFt: fc.double({ min: 20, max: 1500, noNaN: true, noDefaultInfinity: true }),
      kFactor: fc.constantFrom(...K_FACTORS),
      pipeMaterialId: fc.constantFrom(...MATERIALS),
      insideHoseAllowanceGpm: fc.constantFrom(...INSIDE_HOSES),
      pumpFeedsOutsideHose: fc.boolean(),
      durationMinutesOverride: fc.option(fc.constantFrom(...DURATIONS), { nil: undefined }),
      fittingMultiplier: fc.double({ min: 1.0, max: 1.5, noNaN: true, noDefaultInfinity: true }),
      riserValveLossPsi: fc.double({ min: 0, max: 25, noNaN: true, noDefaultInfinity: true }),
      useMunicipal: fc.boolean(),
      staticPressurePsi: fc.double({ min: 40, max: 180, noNaN: true, noDefaultInfinity: true }),
      deltaPressurePsi: fc.double({ min: 5, max: 40, noNaN: true, noDefaultInfinity: true }),
      testFlowGpm: fc.double({ min: 250, max: 3000, noNaN: true, noDefaultInfinity: true }),
    })
    .map((cfg) => {
      // Avoid CPVC + Dry or EH combinations when sampling non-blocked valid inputs
      const safeMaterial: PipeMaterialId =
        cfg.pipeMaterialId === "CPVC_SDR13_5" &&
        (cfg.systemType === "dry" || cfg.hazardClass === "EH1" || cfg.hazardClass === "EH2")
          ? "BLACK_STEEL_SCH40"
          : cfg.pipeMaterialId;

      const residualPressurePsi = Math.max(5, cfg.staticPressurePsi - cfg.deltaPressurePsi);

      return {
        schemaVersion: 1,
        standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
        projectMeta: {
          title: "Property Invariant Test Case",
          preparedByPme: "Engr. Property Tester",
          prcLicenseNo: "0099999",
        },
        hazardClass: cfg.hazardClass,
        systemType: cfg.systemType,
        isQuickResponse: cfg.isQuickResponse,
        isSlopedCeilingOver2In12: cfg.isSlopedCeilingOver2In12,
        ceilingHeightFt: cfg.isQuickResponse ? cfg.ceilingHeightFt : undefined,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: cfg.highestSprinklerElevFt,
          mainRunFt: cfg.mainRunFt,
          pipeGroupOverrides: {},
        },
        supply: cfg.useMunicipal
          ? {
              mode: "MUNICIPAL",
              staticPressurePsi: cfg.staticPressurePsi,
              residualPressurePsi,
              testFlowGpm: cfg.testFlowGpm,
              allowableLeakageGalPer10Min: 10,
            }
          : {
              mode: "PUMP_AND_TANK",
              minSuctionPressurePsi: 0,
              allowableLeakageGalPer10Min: 10,
            },
        layout: "tree",
        frictionModel: "hazen-williams",
        includeVelocityPressure: false,
        hasUnsprinkleredCombustibleConcealedSpace: false,
        hasListedNitrogenGenerator98Pct: false,
        kFactor: cfg.kFactor,
        pipeMaterialId: safeMaterial,
        insideHoseAllowanceGpm: cfg.insideHoseAllowanceGpm,
        pumpFeedsOutsideHose: cfg.pumpFeedsOutsideHose,
        durationMinutesOverride: cfg.durationMinutesOverride,
        heuristics: {
          fittingMultiplier: cfg.fittingMultiplier,
          riserValveLossPsi: cfg.riserValveLossPsi,
          safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
          customSafetyMarginPsi: 10,
          velocityCautionFtPerSec: 20,
          velocityCriticalFtPerSec: 32,
        },
      };
    });
}

describe("L2-GUARDED Property-Based Engine Invariants (fast-check)", () => {
  describe("1. Demand Pressure Monotonicity in Density, Main Run, and Elevation", () => {
    it("increasing design density d never decreases systemDemandPressurePsi (for fixed pipe geometry)", () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...VALID_HAZARDS),
          fc.constantFrom(...K_FACTORS),
          fc.double({ min: 0.08, max: 0.45, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.005, max: 0.15, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 120, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 30, max: 400, noNaN: true, noDefaultInfinity: true }),
          (hazardClass, kFactor, dLow, dDelta, elevFt, mainRunFt) => {
            const dHigh = Math.min(0.6, dLow + dDelta);
            const base: ProjectInput = {
              schemaVersion: 1,
              standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
              projectMeta: { title: "Density Monotonicity", preparedByPme: "", prcLicenseNo: "" },
              hazardClass,
              systemType: "wet",
              isQuickResponse: false,
              isSlopedCeilingOver2In12: false,
              network: {
                kind: "idealized-tree",
                highestSprinklerElevFt: elevFt,
                mainRunFt,
                pipeGroupOverrides: {
                  branchNominalIn: "1-1/2",
                  crossMainNominalIn: "3",
                  feedMainNominalIn: "4",
                  riserNominalIn: "4",
                },
              },
              supply: {
                mode: "PUMP_AND_TANK",
                minSuctionPressurePsi: 0,
                allowableLeakageGalPer10Min: 10,
              },
              layout: "tree",
              frictionModel: "hazen-williams",
              includeVelocityPressure: false,
              hasUnsprinkleredCombustibleConcealedSpace: false,
              hasListedNitrogenGenerator98Pct: false,
              kFactor,
              pipeMaterialId: "BLACK_STEEL_SCH40",
              insideHoseAllowanceGpm: 0,
              pumpFeedsOutsideHose: true,
              heuristics: {
                fittingMultiplier: 1.2,
                riserValveLossPsi: 10,
                safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
                customSafetyMarginPsi: 10,
                velocityCautionFtPerSec: 20,
                velocityCriticalFtPerSec: 32,
              },
            };

            const resLow = solve({ ...base, designDensityGpmPerFt2Override: dLow });
            const resHigh = solve({ ...base, designDensityGpmPerFt2Override: dHigh });

            if (resLow.payload && resHigh.payload) {
              expect(resHigh.payload.demand.systemDemandPressurePsi).toBeGreaterThanOrEqual(
                resLow.payload.demand.systemDemandPressurePsi - 1e-12,
              );
              expect(resHigh.payload.demand.sprinklerFlowGpm).toBeGreaterThanOrEqual(
                resLow.payload.demand.sprinklerFlowGpm - 1e-12,
              );
            }
          },
        ),
        { numRuns: 150 },
      );
    });

    it("increasing main run L_run never decreases systemDemandPressurePsi", () => {
      fc.assert(
        fc.property(
          buildValidInputArb(),
          fc.double({ min: 20, max: 1000, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1, max: 500, noNaN: true, noDefaultInfinity: true }),
          (baseInput, runLow, runDelta) => {
            if (baseInput.network.kind !== "idealized-tree") return;
            const resLow = solve({
              ...baseInput,
              network: { ...baseInput.network, mainRunFt: runLow },
            });
            const resHigh = solve({
              ...baseInput,
              network: { ...baseInput.network, mainRunFt: runLow + runDelta },
            });

            if (resLow.payload && resHigh.payload) {
              expect(resHigh.payload.demand.systemDemandPressurePsi).toBeGreaterThanOrEqual(
                resLow.payload.demand.systemDemandPressurePsi - 1e-12,
              );
            }
          },
        ),
        { numRuns: 150 },
      );
    });

    it("increasing elevation h_max never decreases systemDemandPressurePsi", () => {
      fc.assert(
        fc.property(
          buildValidInputArb(),
          fc.double({ min: 0, max: 300, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.5, max: 200, noNaN: true, noDefaultInfinity: true }),
          (baseInput, elevLow, elevDelta) => {
            if (baseInput.network.kind !== "idealized-tree") return;
            const resLow = solve({
              ...baseInput,
              network: { ...baseInput.network, highestSprinklerElevFt: elevLow },
            });
            const resHigh = solve({
              ...baseInput,
              network: { ...baseInput.network, highestSprinklerElevFt: elevLow + elevDelta },
            });

            if (resLow.payload && resHigh.payload) {
              expect(resHigh.payload.demand.systemDemandPressurePsi).toBeGreaterThanOrEqual(
                resLow.payload.demand.systemDemandPressurePsi - 1e-12,
              );
            }
          },
        ),
        { numRuns: 150 },
      );
    });
  });

  describe("2. Friction Loss Monotonicity in Internal Diameter d and Hazen-Williams C-Factor", () => {
    it("increasing pipe internal diameter d or C-factor never increases Hazen-Williams or Darcy-Weisbach friction loss", () => {
      fc.assert(
        fc.property(
          fc.double({ min: 1, max: 2500, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 60, max: 150, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1, max: 40, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.5, max: 8, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.1, max: 4, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1, max: 200, noNaN: true, noDefaultInfinity: true }),
          (flowGpm, cLow, cDelta, dLow, dDelta, lengthFt) => {
            const cHigh = Math.min(200, cLow + cDelta);
            const dHigh = dLow + dDelta;

            const pBase = hazenWilliamsLossPerFt(flowGpm, cLow, dLow);
            const pLargerD = hazenWilliamsLossPerFt(flowGpm, cLow, dHigh);
            const pHigherC = hazenWilliamsLossPerFt(flowGpm, cHigh, dLow);

            expect(pLargerD).toBeLessThanOrEqual(pBase);
            expect(pHigherC).toBeLessThanOrEqual(pBase);

            const dwBase = darcyWeisbachLossPsi(flowGpm, lengthFt, dLow, 62.4, 1.0, 0.0018);
            const dwLargerD = darcyWeisbachLossPsi(flowGpm, lengthFt, dHigh, 62.4, 1.0, 0.0018);
            expect(dwLargerD).toBeLessThanOrEqual(dwBase);
          },
        ),
        { numRuns: 200 },
      );
    });

    it("increasing nominal pipe size or C-factor in full solve() never increases systemDemandPressurePsi", () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...VALID_HAZARDS),
          fc.constantFrom(...MATERIALS),
          fc.integer({ min: 0, max: 4 }),
          fc.integer({ min: 1, max: 4 }),
          fc.integer({ min: 60, max: 130 }),
          fc.integer({ min: 1, max: 30 }),
          (hazard, material, idxLow, idxStep, cLow, cStep) => {
            const safeMat: PipeMaterialId =
              material === "CPVC_SDR13_5" && (hazard === "EH1" || hazard === "EH2")
                ? "BLACK_STEEL_SCH40"
                : material;
            const sizes = safeMat === "CPVC_SDR13_5" ? CPVC_SIZES : NOMINAL_SIZES;
            const iLow = Math.min(idxLow, sizes.length - 1);
            const iHigh = Math.min(iLow + idxStep, sizes.length - 1);
            const nomLow = sizes[iLow];
            const nomHigh = sizes[iHigh];

            expect(getActualPipeIdIn(safeMat, nomHigh)).toBeGreaterThanOrEqual(
              getActualPipeIdIn(safeMat, nomLow),
            );

            const makeInput = (nom: NominalPipeSize, cFactor: number): ProjectInput => ({
              schemaVersion: 1,
              standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
              projectMeta: { title: "Pipe & C Monotonicity", preparedByPme: "", prcLicenseNo: "" },
              hazardClass: hazard,
              systemType: "wet",
              isQuickResponse: false,
              isSlopedCeilingOver2In12: false,
              network: {
                kind: "idealized-tree",
                highestSprinklerElevFt: 40,
                mainRunFt: 180,
                pipeGroupOverrides: {
                  branchNominalIn: nom,
                  crossMainNominalIn: nom,
                  feedMainNominalIn: nom,
                  riserNominalIn: nom,
                },
              },
              supply: {
                mode: "PUMP_AND_TANK",
                minSuctionPressurePsi: 0,
                allowableLeakageGalPer10Min: 10,
              },
              layout: "tree",
              frictionModel: "hazen-williams",
              includeVelocityPressure: false,
              hasUnsprinkleredCombustibleConcealedSpace: false,
              hasListedNitrogenGenerator98Pct: false,
              kFactor: 5.6,
              pipeMaterialId: safeMat,
              cFactorOverride: cFactor,
              insideHoseAllowanceGpm: 0,
              pumpFeedsOutsideHose: true,
              heuristics: {
                fittingMultiplier: 1.2,
                riserValveLossPsi: 10,
                safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
                customSafetyMarginPsi: 10,
                velocityCautionFtPerSec: 20,
                velocityCriticalFtPerSec: 32,
              },
            });

            const resBase = solve(makeInput(nomLow, cLow));
            const resLargerPipe = solve(makeInput(nomHigh, cLow));
            const resHigherC = solve(makeInput(nomLow, Math.min(160, cLow + cStep)));

            if (resBase.payload && resLargerPipe.payload) {
              expect(resLargerPipe.payload.demand.systemDemandPressurePsi).toBeLessThanOrEqual(
                resBase.payload.demand.systemDemandPressurePsi + 1e-12,
              );
            }
            if (resBase.payload && resHigherC.payload) {
              expect(resHigherC.payload.demand.systemDemandPressurePsi).toBeLessThanOrEqual(
                resBase.payload.demand.systemDemandPressurePsi + 1e-12,
              );
            }
          },
        ),
        { numRuns: 150 },
      );
    });
  });

  describe("3. Unit Conversion Round-Trip Accuracy (US -> SI -> US <= 1e-12)", () => {
    const NUMERIC_UNIT_CATEGORIES: readonly UnitCategory[] = [
      "LENGTH_FT",
      "DIAMETER_IN",
      "AREA_FT2",
      "FLOW_GPM",
      "PRESSURE_PSI",
      "DENSITY_GPM_FT2",
      "K_FACTOR_US",
      "VELOCITY_FPS",
      "VOLUME_GAL",
      "DURATION_MIN",
      "MULTIPLIER",
    ];

    it("preserves US -> SI -> US round-trip within relative error <= 1e-12 across all direct helpers", () => {
      const pairs: Array<[string, (us: number) => number, (si: number) => number]> = [
        ["ft <-> m", ftToM, mToFt],
        ["in <-> mm", inToMm, mmToIn],
        ["ft2 <-> m2", ft2ToM2, m2ToFt2],
        ["gpm <-> L/min", gpmToLpm, lpmToGpm],
        ["psi <-> bar", psiToBar, barToPsi],
        ["psi/ft <-> bar/m", psiPerFtToBarPerM, barPerMToPsiPerFt],
        ["gpm/ft2 <-> mm/min", gpmPerFt2ToMmPerMin, mmPerMinToGpmPerFt2],
        ["K_US <-> K_metric", kUsToKMetric, kMetricToKUs],
        ["ft/s <-> m/s", fpsToMps, mpsToFps],
        ["gal <-> m3", galToM3, m3ToGal],
      ];

      fc.assert(
        fc.property(fc.double({ min: 1e-6, max: 1e6, noNaN: true, noDefaultInfinity: true }), (val) => {
          for (const [label, toSi, toUs] of pairs) {
            const roundTrip = toUs(toSi(val));
            const relErr = Math.abs(roundTrip - val) / val;
            expect(relErr, `${label} failed for val=${val}`).toBeLessThanOrEqual(1e-12);
          }
        }),
        { numRuns: 250 },
      );
    });

    it("preserves US -> SI -> US round-trip within relative error <= 1e-12 via convertUSToSI / convertSIToUS", () => {
      fc.assert(
        fc.property(
          fc.double({ min: 1e-6, max: 1e6, noNaN: true, noDefaultInfinity: true }),
          fc.constantFrom(...NUMERIC_UNIT_CATEGORIES),
          (val, category) => {
            const roundTrip = convertSIToUS(convertUSToSI(val, category), category);
            const relErr = Math.abs(roundTrip - val) / val;
            expect(relErr, `Category ${category} failed for val=${val}`).toBeLessThanOrEqual(1e-12);
          },
        ),
        { numRuns: 300 },
      );
    });
  });

  describe("4. Pure Deterministic Execution of solve(input)", () => {
    it("produces deeply equal AFSSResult and identical inputHash across repeated calls", () => {
      fc.assert(
        fc.property(buildValidInputArb(), (input) => {
          const clonedInput: ProjectInput = JSON.parse(JSON.stringify(input));
          const resultA = solve(input);
          const resultB = solve(clonedInput);

          expect(resultA.inputHash).toBe(resultB.inputHash);
          expect(resultA.standardsEditionHash).toBe(resultB.standardsEditionHash);
          expect(resultA.engineVersion).toBe(resultB.engineVersion);
          expect(resultA).toEqual(resultB);
        }),
        { numRuns: 150 },
      );
    });
  });
});
