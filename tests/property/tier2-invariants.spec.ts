import fc from "fast-check";
import { describe, expect, it } from "vitest";
import valvesCatalog from "../../src/data/catalogs/valves.json";
import {
  computeNfpa22CisternDimensions,
  darcyWeisbachLossPsi,
  evaluateMunicipalLowerEnvelopeAtFlow,
  GAL_PER_FT3,
  lookupValveLossPsi,
  solve,
} from "../../src/engine";
import {
  type HazardClass,
  type KFactor,
  Nfpa20NominalPipeSizeSchema,
  type NominalPipeSize,
  type ProjectInput,
  ProjectInputSchema,
  type ValveAssemblyId,
  ValveAssemblyIdSchema,
} from "../../src/schema/afss.schema";

const VALID_HAZARDS: readonly Exclude<HazardClass, "STORAGE_OVER_12FT">[] = [
  "LH",
  "OH1",
  "OH2",
  "EH1",
  "EH2",
];

const K_FACTORS: readonly KFactor[] = [5.6, 8.0, 11.2, 14.0, 16.8];

interface ValveCurvePair {
  valveId: ValveAssemblyId;
  nominalIn: NominalPipeSize;
}

const ALL_VALVE_CURVE_PAIRS: ValveCurvePair[] = ValveAssemblyIdSchema.options.flatMap((valveId) => {
  const entry = valvesCatalog.assemblies[valveId];
  return Object.keys(entry.curvesByNominalIn).map((nominalIn) => ({
    valveId,
    nominalIn: nominalIn as NominalPipeSize,
  }));
});

describe("L2-GUARDED Tier 2 Property-Based Engine Invariants (fast-check)", () => {
  describe("1. Valve Curve Monotonicity (GM-30)", () => {
    it("increasing flow never decreases lookupValveLossPsi for every assembly and size in valves.json", () => {
      expect(ALL_VALVE_CURVE_PAIRS.length).toBeGreaterThan(0);

      fc.assert(
        fc.property(
          fc.constantFrom(...ALL_VALVE_CURVE_PAIRS),
          fc.double({ min: 0, max: 6000, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 3000, noNaN: true, noDefaultInfinity: true }),
          ({ valveId, nominalIn }, qLow, qDelta) => {
            const qHigh = qLow + qDelta;
            const lossLow = lookupValveLossPsi(valveId, nominalIn, qLow);
            const lossHigh = lookupValveLossPsi(valveId, nominalIn, qHigh);
            expect(lossLow).toBeGreaterThanOrEqual(0);
            expect(lossHigh).toBeGreaterThanOrEqual(lossLow);
          },
        ),
        { numRuns: 300 },
      );
    });

    it("evaluates every assembly and size in valves.json deterministically at arbitrary non-decreasing flows", () => {
      fc.assert(
        fc.property(
          fc.double({ min: 0, max: 5000, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 2500, noNaN: true, noDefaultInfinity: true }),
          (qLow, qDelta) => {
            const qHigh = qLow + qDelta;
            for (const { valveId, nominalIn } of ALL_VALVE_CURVE_PAIRS) {
              const lossLow = lookupValveLossPsi(valveId, nominalIn, qLow);
              const lossHigh = lookupValveLossPsi(valveId, nominalIn, qHigh);
              expect(
                lossHigh,
                `${valveId}@${nominalIn} failed at q=${qLow}..${qHigh}`,
              ).toBeGreaterThanOrEqual(lossLow);
            }
          },
        ),
        { numRuns: 100 },
      );
    });
  });

  describe("2. Darcy-Weisbach Friction Loss Monotonicity (GM-32)", () => {
    it("increasing pipe length never decreases darcyWeisbachLossPsi", () => {
      fc.assert(
        fc.property(
          fc.double({ min: 0.5, max: 3000, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.5, max: 12, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 55, max: 90, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.5, max: 25, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.00005, max: 0.01, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1, max: 500, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 500, noNaN: true, noDefaultInfinity: true }),
          (flowGpm, actualIdIn, densityLbPerFt3, viscosityCp, roughnessIn, lengthLow, lengthDelta) => {
            const lossLow = darcyWeisbachLossPsi(
              flowGpm,
              lengthLow,
              actualIdIn,
              densityLbPerFt3,
              viscosityCp,
              roughnessIn,
            );
            const lossHigh = darcyWeisbachLossPsi(
              flowGpm,
              lengthLow + lengthDelta,
              actualIdIn,
              densityLbPerFt3,
              viscosityCp,
              roughnessIn,
            );
            expect(lossHigh).toBeGreaterThanOrEqual(lossLow - 1e-12);
          },
        ),
        { numRuns: 200 },
      );
    });

    it("increasing fluid viscosity mu never decreases darcyWeisbachLossPsi within turbulent (Re >= 2000) or laminar (Re < 2000) regimes", () => {
      // Turbulent regime: ensure Re_high >= 2000
      fc.assert(
        fc.property(
          fc.double({ min: 25, max: 2500, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 10, max: 300, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1, max: 6, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 60, max: 80, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.00005, max: 0.005, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.5, max: 10, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 10, noNaN: true, noDefaultInfinity: true }),
          (flowGpm, lengthFt, actualIdIn, densityLbPerFt3, roughnessIn, viscLow, viscDelta) => {
            const viscHigh = viscLow + viscDelta;
            const reHigh = (50.6 * flowGpm * densityLbPerFt3) / (actualIdIn * viscHigh);
            fc.pre(reHigh >= 2000);

            const lossLow = darcyWeisbachLossPsi(
              flowGpm,
              lengthFt,
              actualIdIn,
              densityLbPerFt3,
              viscLow,
              roughnessIn,
            );
            const lossHigh = darcyWeisbachLossPsi(
              flowGpm,
              lengthFt,
              actualIdIn,
              densityLbPerFt3,
              viscHigh,
              roughnessIn,
            );
            expect(lossHigh).toBeGreaterThanOrEqual(lossLow - 1e-12);
          },
        ),
        { numRuns: 200 },
      );

      // Laminar regime: ensure Re_low < 2000
      fc.assert(
        fc.property(
          fc.double({ min: 0.5, max: 20, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 10, max: 300, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 2, max: 10, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 60, max: 80, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0.00005, max: 0.005, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 5, max: 40, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 30, noNaN: true, noDefaultInfinity: true }),
          (flowGpm, lengthFt, actualIdIn, densityLbPerFt3, roughnessIn, viscLow, viscDelta) => {
            const reLow = (50.6 * flowGpm * densityLbPerFt3) / (actualIdIn * viscLow);
            fc.pre(reLow < 2000);

            const lossLow = darcyWeisbachLossPsi(
              flowGpm,
              lengthFt,
              actualIdIn,
              densityLbPerFt3,
              viscLow,
              roughnessIn,
            );
            const lossHigh = darcyWeisbachLossPsi(
              flowGpm,
              lengthFt,
              actualIdIn,
              densityLbPerFt3,
              viscLow + viscDelta,
              roughnessIn,
            );
            expect(lossHigh).toBeGreaterThanOrEqual(lossLow - 1e-12);
          },
        ),
        { numRuns: 150 },
      );
    });
  });

  describe("3. NFPA 22 Cistern Geometry Conservation (GM-34)", () => {
    it("conserves effectiveVolumeGal within 1e-6 relative error, aspect ratio L/W, and grossVolumeGal > effectiveVolumeGal", () => {
      fc.assert(
        fc.property(
          fc.double({ min: 100, max: 500000, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 1, max: 4, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 5, max: 25, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 0, max: 40, noNaN: true, noDefaultInfinity: true }),
          fc.constantFrom(...Nfpa20NominalPipeSizeSchema.options),
          (effectiveVolumeGal, aspectRatio, effectiveDepthFt, tankFreeboardPct, suctionNominalIn) => {
            const cistern = computeNfpa22CisternDimensions({
              effectiveVolumeGal,
              suctionNominalIn,
              suction: {
                suctionPipeLengthFt: 25,
                staticLiftFt: 4,
                vaporPressurePsi: 0.5,
                barometricPressurePsi: 14.7,
                tankFreeboardPct,
                tankAspectRatio: aspectRatio,
                tankEffectiveDepthFt: effectiveDepthFt,
              },
            });

            const reconstructedGal =
              cistern.lengthFt * cistern.widthFt * cistern.effectiveDepthFt * GAL_PER_FT3;
            const volumeRelErr = Math.abs(reconstructedGal - effectiveVolumeGal) / effectiveVolumeGal;
            expect(volumeRelErr).toBeLessThanOrEqual(1e-6);

            const ratioErr = Math.abs(cistern.lengthFt / cistern.widthFt - aspectRatio);
            expect(ratioErr).toBeLessThanOrEqual(1e-9);

            expect(cistern.grossVolumeGal).toBeGreaterThan(cistern.effectiveVolumeGal);
          },
        ),
        { numRuns: 250 },
      );
    });
  });

  describe("4. Multi-Test Municipal Lower-Envelope Invariant (GM-34)", () => {
    it("adding an extra flow test never increases availablePressureAtDemandPsi", () => {
      const flowTestArb = fc
        .record({
          staticPressurePsi: fc.double({ min: 40, max: 200, noNaN: true, noDefaultInfinity: true }),
          deltaPsi: fc.double({ min: 5, max: 35, noNaN: true, noDefaultInfinity: true }),
          testFlowGpm: fc.double({ min: 250, max: 3500, noNaN: true, noDefaultInfinity: true }),
        })
        .map((r) => ({
          staticPressurePsi: r.staticPressurePsi,
          residualPressurePsi: Math.max(5, r.staticPressurePsi - r.deltaPsi),
          testFlowGpm: r.testFlowGpm,
        }));

      fc.assert(
        fc.property(
          fc.constantFrom(...VALID_HAZARDS),
          fc.constantFrom(...K_FACTORS),
          flowTestArb,
          flowTestArb,
          (hazardClass, kFactor, primaryTest, extraTest) => {
            const baseInput: ProjectInput = ProjectInputSchema.parse({
              schemaVersion: 2,
              hazardClass,
              systemType: "wet",
              kFactor,
              network: {
                kind: "idealized-tree",
                highestSprinklerElevFt: 40,
                mainRunFt: 180,
                pipeGroupOverrides: {},
              },
              supply: {
                mode: "MUNICIPAL",
                staticPressurePsi: primaryTest.staticPressurePsi,
                residualPressurePsi: primaryTest.residualPressurePsi,
                testFlowGpm: primaryTest.testFlowGpm,
                allowableLeakageGalPer10Min: 10,
              },
            });

            const withExtraInput: ProjectInput = {
              ...baseInput,
              supply: {
                ...baseInput.supply,
                mode: "MUNICIPAL",
                staticPressurePsi: primaryTest.staticPressurePsi,
                residualPressurePsi: primaryTest.residualPressurePsi,
                testFlowGpm: primaryTest.testFlowGpm,
                allowableLeakageGalPer10Min: 10,
                additionalFlowTests: [extraTest],
              },
            };

            const resBase = solve(baseInput);
            const resExtra = solve(withExtraInput);

            if (
              resBase.payload?.equipment.municipalEvaluation &&
              resExtra.payload?.equipment.municipalEvaluation
            ) {
              expect(
                resExtra.payload.equipment.municipalEvaluation.availablePressureAtDemandPsi,
              ).toBeLessThanOrEqual(
                resBase.payload.equipment.municipalEvaluation.availablePressureAtDemandPsi + 1e-12,
              );
            }

            // Direct envelope check at arbitrary target flow
            const qDemand = resBase.payload?.demand.tankDemandFlowGpm ?? 500;
            const env1 = evaluateMunicipalLowerEnvelopeAtFlow([primaryTest], qDemand);
            const env2 = evaluateMunicipalLowerEnvelopeAtFlow([primaryTest, extraTest], qDemand);
            expect(env2.availablePressurePsi).toBeLessThanOrEqual(env1.availablePressurePsi + 1e-12);
          },
        ),
        { numRuns: 150 },
      );
    });
  });

  describe("5. Combined Standpipe Invariant (GM-31)", () => {
    it("enabling standpipe never decreases governing fire pump rated flow or demand pressure", () => {
      fc.assert(
        fc.property(
          fc.constantFrom(...VALID_HAZARDS),
          fc.constantFrom(...K_FACTORS),
          fc.double({ min: 0, max: 250, noNaN: true, noDefaultInfinity: true }),
          fc.double({ min: 30, max: 400, noNaN: true, noDefaultInfinity: true }),
          fc.integer({ min: 1, max: 8 }),
          fc.constantFrom("CLASS_I" as const, "CLASS_III" as const),
          fc.boolean(),
          fc.double({ min: 65, max: 125, noNaN: true, noDefaultInfinity: true }),
          (
            hazardClass,
            kFactor,
            highestSprinklerElevFt,
            mainRunFt,
            standpipeCount,
            standpipeClass,
            fullySprinklered,
            topOutletResidualPsi,
          ) => {
            const baseInput = ProjectInputSchema.parse({
              schemaVersion: 2,
              hazardClass,
              systemType: "wet",
              kFactor,
              network: {
                kind: "idealized-tree",
                highestSprinklerElevFt,
                mainRunFt,
                pipeGroupOverrides: {},
              },
              supply: {
                mode: "PUMP_AND_TANK",
                minSuctionPressurePsi: 0,
                allowableLeakageGalPer10Min: 10,
              },
            });

            const withStandpipeInput: ProjectInput = {
              ...baseInput,
              standpipe: {
                enabled: true,
                standpipeCount,
                standpipeClass,
                fullySprinklered,
                topOutletResidualPsi,
              },
            };

            const resBase = solve(baseInput);
            const resSp = solve(withStandpipeInput);

            if (resBase.payload && resSp.payload) {
              expect(resSp.payload.equipment.ratedFlowGpm).toBeGreaterThanOrEqual(
                resBase.payload.equipment.ratedFlowGpm,
              );
              expect(resSp.payload.demand.systemDemandPressurePsi).toBeGreaterThanOrEqual(
                resBase.payload.demand.systemDemandPressurePsi - 1e-12,
              );
            }
          },
        ),
        { numRuns: 150 },
      );
    });
  });
});
