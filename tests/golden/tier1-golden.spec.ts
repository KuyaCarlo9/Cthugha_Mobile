import { describe, expect, it } from "vitest";
import {
  barPerMToPsiPerFt,
  barToPsi,
  computeQuickResponseReductionPct,
  convertSIToUS,
  convertUSToSI,
  darcyWeisbachLossPsi,
  elevationLossPsi,
  fpsToMps,
  ft2ToM2,
  ftToM,
  galToM3,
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
  municipalSupplyPressureAtFlow,
  pipeVelocityFtPerSec,
  psiPerFtToBarPerM,
  psiToBar,
  roundTankVolumeGal,
  roundTankVolumeM3,
  solve,
  sprinklerDischargeFlowGpm,
  velocityPressurePsi,
} from "../../src/engine";
import { AFSSResultSchema, type ProjectInput, type UnitCategory } from "../../src/schema/afss.schema";

// ============================================================================
// Tolerance Assertion Helpers (§4.6.1 GM-17)
// ============================================================================

const TIER_A_FORMULA_REL_TOL = 1e-9;
const TIER_A_UNIT_ROUNDTRIP_REL_TOL = 1e-12;
const TIER_B_NODE_PRESSURE_ABS_TOL_PSI = 0.1;
const TIER_B_NODE_FLOW_ABS_TOL_GPM = 0.1;
const TIER_B_SYSTEM_DEMAND_REL_TOL = 0.005; // 0.50%
const TIER_C_FLOW_REL_TOL = 0.01; // 1.0%

function expectRelativeErrorWithin(actual: number, expected: number, maxRelError: number, label = "") {
  if (expected === 0) {
    expect(Math.abs(actual), label).toBeLessThanOrEqual(maxRelError);
    return;
  }
  const relErr = Math.abs(actual - expected) / Math.abs(expected);
  expect(relErr, `${label} (actual=${actual}, expected=${expected}, relErr=${relErr})`).toBeLessThanOrEqual(
    maxRelError,
  );
}

function expectAbsErrorWithin(actual: number, expected: number, maxAbsError: number, label = "") {
  const absErr = Math.abs(actual - expected);
  expect(absErr, `${label} (actual=${actual}, expected=${expected}, absErr=${absErr})`).toBeLessThanOrEqual(
    maxAbsError,
  );
}

function buildBaselineOh1Input(overrides: Partial<ProjectInput> = {}): ProjectInput {
  return {
    schemaVersion: 1,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "GLD-01 Baseline OH1 Wet Commercial Building",
      preparedByPme: "Engr. Juan Dela Cruz, PME",
      prcLicenseNo: "0012345",
    },
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: 45.0,
      mainRunFt: 180.0,
      pipeGroupOverrides: {},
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
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    heuristics: {
      fittingMultiplier: 1.2,
      riserValveLossPsi: 10.0,
      safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
      customSafetyMarginPsi: 10.0,
      velocityCautionFtPerSec: 20.0,
      velocityCriticalFtPerSec: 32.0,
    },
    ...overrides,
  };
}

// ============================================================================
// 1. Tier A: Closed-Form Elementary Formula Suite (Relative Error <= 1e-9)
// ============================================================================

describe("Tier A — Closed-Form Elementary Physics & Formula Suite (relError <= 1e-9)", () => {
  it("hazenWilliamsLossPerFt matches p = 4.52 * Q^1.85 / (C^1.85 * d^4.87) within 1e-9", () => {
    const q = 19.5;
    const c = 120;
    const d = 1.049;
    const expected = (4.52 * q ** 1.85) / (c ** 1.85 * d ** 4.87);
    const actual = hazenWilliamsLossPerFt(q, c, d);
    expectRelativeErrorWithin(
      actual,
      expected,
      TIER_A_FORMULA_REL_TOL,
      "hazenWilliamsLossPerFt(19.5, 120, 1.049)",
    );
    expect(hazenWilliamsLossPerFt(0, 120, 1.049)).toBe(0);
  });

  it("darcyWeisbachLossPsi matches laminar (Re < 2000) and Colebrook-White turbulent (Re >= 2000) within 1e-9", () => {
    // Laminar test case: Re = 50.6 * Q * rho / (d * mu) < 2000
    const qLam = 2.0;
    const lenFt = 50.0;
    const dIn = 2.067;
    const rho = 68.0;
    const mu = 25.0; // Re = 50.6 * 2 * 68 / (2.067 * 25) = 133.1785 < 2000
    const eps = 0.0018;
    const reLam = (50.6 * qLam * rho) / (dIn * mu);
    const fLam = 64.0 / reLam;
    const expectedLam = (0.000216 * fLam * rho * lenFt * qLam * qLam) / dIn ** 5;
    const actualLam = darcyWeisbachLossPsi(qLam, lenFt, dIn, rho, mu, eps);
    expectRelativeErrorWithin(actualLam, expectedLam, TIER_A_FORMULA_REL_TOL, "darcyWeisbachLossPsi laminar");

    // Turbulent test case: verify f satisfies Colebrook-White implicit equation
    const qTurb = 150.0;
    const muTurb = 1.0;
    const rhoTurb = 62.4;
    const reTurb = (50.6 * qTurb * rhoTurb) / (dIn * muTurb);
    const actualTurb = darcyWeisbachLossPsi(qTurb, lenFt, dIn, rhoTurb, muTurb, eps);
    const impliedF = (actualTurb * dIn ** 5) / (0.000216 * rhoTurb * lenFt * qTurb * qTurb);
    const lhs = 1.0 / Math.sqrt(impliedF);
    const rhs = -2.0 * Math.log10(eps / dIn / 3.7 + 2.51 / (reTurb * Math.sqrt(impliedF)));
    expectRelativeErrorWithin(lhs, rhs, TIER_A_FORMULA_REL_TOL, "Colebrook-White friction factor balance");
  });

  it("elevationLossPsi matches Pe = 0.433 * dh within 1e-9", () => {
    const h = 45.0;
    const expected = 0.433 * 45.0; // 19.485
    const actual = elevationLossPsi(h);
    expectRelativeErrorWithin(actual, expected, TIER_A_FORMULA_REL_TOL, "elevationLossPsi(45)");
  });

  it("pipeVelocityFtPerSec matches V = 0.4085 * Q / d^2 within 1e-9", () => {
    const q = 261.83653;
    const d = 4.026;
    const expected = (0.4085 * q) / (d * d);
    const actual = pipeVelocityFtPerSec(q, d);
    expectRelativeErrorWithin(actual, expected, TIER_A_FORMULA_REL_TOL, "pipeVelocityFtPerSec");
  });

  it("velocityPressurePsi matches Pv = 0.001123 * Q^2 / d^4 within 1e-9", () => {
    const q = 86.768434;
    const d = 1.61;
    const expected = (0.001123 * q * q) / d ** 4;
    const actual = velocityPressurePsi(q, d);
    expectRelativeErrorWithin(actual, expected, TIER_A_FORMULA_REL_TOL, "velocityPressurePsi");
  });

  it("sprinklerDischargeFlowGpm matches q = K * sqrt(P) within 1e-9", () => {
    const k = 5.6;
    const p = 14.062477;
    const expected = k * Math.sqrt(p);
    const actual = sprinklerDischargeFlowGpm(k, p);
    expectRelativeErrorWithin(actual, expected, TIER_A_FORMULA_REL_TOL, "sprinklerDischargeFlowGpm");
  });

  it("municipalSupplyPressureAtFlow matches P_S - (P_S - P_R)*(Q/Q_F)^1.85 within 1e-9", () => {
    const ps = 85.0;
    const pr = 65.0;
    const qf = 1000.0;
    const q = 511.83653;
    const expected = ps - (ps - pr) * (q / qf) ** 1.85;
    const actual = municipalSupplyPressureAtFlow(ps, pr, qf, q);
    expectRelativeErrorWithin(actual, expected, TIER_A_FORMULA_REL_TOL, "municipalSupplyPressureAtFlow");
  });

  it("computeQuickResponseReductionPct matches y = 55 - 1.5*h across ceiling heights within 1e-9", () => {
    for (const h of [10, 12, 14, 15, 16, 18, 20]) {
      const expected = 55.0 - 1.5 * h;
      const actual = computeQuickResponseReductionPct("wet", "OH1", true, h);
      expectRelativeErrorWithin(actual, expected, TIER_A_FORMULA_REL_TOL, `QR reduction at h=${h} ft`);
    }
    expect(computeQuickResponseReductionPct("wet", "OH1", true, 8)).toBe(40.0);
    expect(computeQuickResponseReductionPct("wet", "OH1", true, 22)).toBe(0.0);
  });
});

// ============================================================================
// 2. Tier A: Unit Round-Trip Tests (US -> SI -> US Relative Error <= 1e-12)
// ============================================================================

describe("Tier A — Canonical Unit Round-Trip Suite across all 10 Physical Categories (relError <= 1e-12)", () => {
  const physicalTestCases: Array<{
    name: string;
    category?: UnitCategory;
    sampleValuesUS: number[];
    toSI: (v: number) => number;
    toUS: (v: number) => number;
  }> = [
    {
      name: "1. Length / Elevation (ft <-> m)",
      category: "LENGTH_FT",
      sampleValuesUS: [6.0, 13.0, 39.37007874, 45.0, 180.44619],
      toSI: ftToM,
      toUS: mToFt,
    },
    {
      name: "2. Pipe Internal Diameter (in <-> mm)",
      category: "DIAMETER_IN",
      sampleValuesUS: [1.049, 1.38, 1.61, 2.067, 3.068, 4.026, 6.065],
      toSI: inToMm,
      toUS: mmToIn,
    },
    {
      name: "3. Area (ft² <-> m²)",
      category: "AREA_FT2",
      sampleValuesUS: [100.0, 130.0, 225.0, 900.0, 1125.0, 1500.0, 2535.0],
      toSI: ft2ToM2,
      toUS: m2ToFt2,
    },
    {
      name: "4. Volumetric Flow Rate (gpm <-> L/min)",
      category: "FLOW_GPM",
      sampleValuesUS: [1.0, 14.8162, 19.5, 86.7684, 261.8365, 511.8365, 750.0],
      toSI: gpmToLpm,
      toUS: lpmToGpm,
    },
    {
      name: "5. Pressure (psi <-> bar)",
      category: "PRESSURE_PSI",
      sampleValuesUS: [7.0, 12.1253, 20.0357, 55.4414, 70.0, 84.0, 175.0],
      toSI: psiToBar,
      toUS: barToPsi,
    },
    {
      name: "6. Friction Gradient (psi/ft <-> bar/m)",
      sampleValuesUS: [0.010559, 0.021691, 0.038178, 0.124177, 0.243995],
      toSI: psiPerFtToBarPerM,
      toUS: barPerMToPsiPerFt,
    },
    {
      name: "7. Application Density (gpm/ft² <-> mm/min)",
      category: "DENSITY_GPM_FT2",
      sampleValuesUS: [0.1, 0.15, 0.2, 0.3, 0.4],
      toSI: gpmPerFt2ToMmPerMin,
      toUS: mmPerMinToGpmPerFt2,
    },
    {
      name: "8. Sprinkler K-Factor (gpm/psi^0.5 <-> L/min/bar^0.5)",
      category: "K_FACTOR_US",
      sampleValuesUS: [5.6, 8.0, 11.2, 14.0, 16.8, 19.38474],
      toSI: kUsToKMetric,
      toUS: kMetricToKUs,
    },
    {
      name: "9. Fluid Velocity (ft/s <-> m/s)",
      category: "VELOCITY_FPS",
      sampleValuesUS: [4.5, 6.597, 8.85, 13.71, 20.0, 32.0],
      toSI: fpsToMps,
      toUS: mpsToFps,
    },
    {
      name: "10. Tank Volume (US Gal <-> m³)",
      category: "VOLUME_GAL",
      sampleValuesUS: [5000.0, 15000.0, 46065.2877, 46250.0, 120000.0],
      toSI: galToM3,
      toUS: m3ToGal,
    },
  ];

  for (const tc of physicalTestCases) {
    it(`round-trips ${tc.name} (US -> SI -> US) within 1e-12 relative error`, () => {
      for (const valUS of tc.sampleValuesUS) {
        const valSI = tc.toSI(valUS);
        const roundTripUS = tc.toUS(valSI);
        expectRelativeErrorWithin(
          roundTripUS,
          valUS,
          TIER_A_UNIT_ROUNDTRIP_REL_TOL,
          `${tc.name} direct helper`,
        );

        if (tc.category) {
          const catSI = convertUSToSI(valUS, tc.category);
          const catRoundTripUS = convertSIToUS(catSI, tc.category);
          expectRelativeErrorWithin(
            catRoundTripUS,
            valUS,
            TIER_A_UNIT_ROUNDTRIP_REL_TOL,
            `${tc.name} convertUSToSI/convertSIToUS`,
          );
        }
      }
    });
  }
});

// ============================================================================
// 3. GLD-01: Baseline OH1 Wet Commercial Building (§4.6.2 #1)
// ============================================================================

describe("GLD-01 — Baseline OH1 Wet Commercial Building (Exact IEEE-754 Reference Case)", () => {
  it("matches every node pressure, flow, segment friction loss, K_branch, demand, pump, jockey, and rounded tank volume", () => {
    const input = buildBaselineOh1Input();
    const result = solve(input);

    // Schema & envelope assertions
    expect(() => AFSSResultSchema.parse(result)).not.toThrow();
    expect(result.status).toBe("OK");
    expect(result.flags).toHaveLength(0);
    expect(result.inputHash).toMatch(/^[0-9a-f]{16}$/);
    expect(result.standardsEditionHash).toMatch(/^[0-9a-f]{16}$/);
    expect(result.payload).not.toBeNull();

    const payload = result.payload!;

    // 1. Remote Area Geometry
    expect(payload.remoteArea.baseAreaFt2).toBe(1500);
    expect(payload.remoteArea.finalAreaFt2).toBe(1500);
    expect(payload.remoteArea.designDensityGpmPerFt2).toBe(0.15);
    expect(payload.remoteArea.spacingAlongBranchFt).toBe(13);
    expect(payload.remoteArea.spacingBetweenBranchesFt).toBe(10);
    expect(payload.remoteArea.coveragePerHeadFt2).toBe(130);
    expect(payload.remoteArea.totalOperatingHeadsN).toBe(12);
    expect(payload.remoteArea.headsPerBranchNb).toBe(4);
    expect(payload.remoteArea.activeBranchLines).toBe(3);

    // 2. Controlling Hydraulic Steps (4 branch + 2 cross main + 1 feed main + 1 riser = 8 steps)
    const steps = payload.hydraulicSteps;
    expect(steps).toHaveLength(8);

    // Step 1: H_1_1 -> H_1_2 (1" Sch 40, d=1.049 in, Lt=15.6 ft)
    const s1 = steps[0];
    expect(s1.fromNodeId).toBe("H_1_1");
    expect(s1.toNodeId).toBe("H_1_2");
    expect(s1.nominalIn).toBe("1");
    expect(s1.actualIdIn).toBeCloseTo(1.049, 4);
    expectAbsErrorWithin(s1.upstreamTotalPressurePsi, 12.1253, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,1}");
    expectAbsErrorWithin(s1.flowAddedGpm, 19.5, TIER_B_NODE_FLOW_ABS_TOL_GPM, "q_{1,1}");
    expectAbsErrorWithin(s1.cumulativeFlowGpm, 19.5, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_1");
    expectAbsErrorWithin(s1.frictionLossPerFtPsi, 0.124177, 1e-4, "p_1");
    expectAbsErrorWithin(s1.segmentFrictionLossPsi, 1.9372, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{f,1}");
    expectAbsErrorWithin(s1.downstreamTotalPressurePsi, 14.0625, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,2}");

    // Step 2: H_1_2 -> H_1_3 (1-1/4" Sch 40, d=1.380 in, Lt=15.6 ft)
    const s2 = steps[1];
    expect(s2.fromNodeId).toBe("H_1_2");
    expect(s2.toNodeId).toBe("H_1_3");
    expect(s2.nominalIn).toBe("1-1/4");
    expect(s2.actualIdIn).toBeCloseTo(1.38, 4);
    expectAbsErrorWithin(s2.upstreamTotalPressurePsi, 14.0625, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,2}");
    expectAbsErrorWithin(s2.flowAddedGpm, 21.0, TIER_B_NODE_FLOW_ABS_TOL_GPM, "q_{1,2}");
    expectAbsErrorWithin(s2.cumulativeFlowGpm, 40.5, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_2");
    expectAbsErrorWithin(s2.frictionLossPerFtPsi, 0.126251, 1e-4, "p_2");
    expectAbsErrorWithin(s2.segmentFrictionLossPsi, 1.9695, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{f,2}");
    expectAbsErrorWithin(s2.downstreamTotalPressurePsi, 16.032, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,3}");

    // Step 3: H_1_3 -> H_1_4 (1-1/2" Sch 40, d=1.610 in, Lt=15.6 ft)
    const s3 = steps[2];
    expect(s3.fromNodeId).toBe("H_1_3");
    expect(s3.toNodeId).toBe("H_1_4");
    expect(s3.nominalIn).toBe("1-1/2");
    expect(s3.actualIdIn).toBeCloseTo(1.61, 4);
    expectAbsErrorWithin(s3.upstreamTotalPressurePsi, 16.032, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,3}");
    expectAbsErrorWithin(s3.flowAddedGpm, 22.4224, TIER_B_NODE_FLOW_ABS_TOL_GPM, "q_{1,3}");
    expectAbsErrorWithin(s3.cumulativeFlowGpm, 62.9224, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_3");
    expectAbsErrorWithin(s3.frictionLossPerFtPsi, 0.134648, 1e-4, "p_3");
    expectAbsErrorWithin(s3.segmentFrictionLossPsi, 2.1005, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{f,3}");
    expectAbsErrorWithin(s3.downstreamTotalPressurePsi, 18.1325, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,4}");

    // Step 4: H_1_4 -> J_1 (1-1/2" Sch 40, L=6.5 ft, Lt=7.8 ft)
    const s4 = steps[3];
    expect(s4.fromNodeId).toBe("H_1_4");
    expect(s4.toNodeId).toBe("J_1");
    expect(s4.nominalIn).toBe("1-1/2");
    expectAbsErrorWithin(s4.upstreamTotalPressurePsi, 18.1325, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{1,4}");
    expectAbsErrorWithin(s4.flowAddedGpm, 23.8461, TIER_B_NODE_FLOW_ABS_TOL_GPM, "q_{1,4}");
    expectAbsErrorWithin(s4.cumulativeFlowGpm, 86.7684, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_{b,1}");
    expectAbsErrorWithin(s4.frictionLossPerFtPsi, 0.243995, 1e-4, "p_4");
    expectAbsErrorWithin(s4.segmentFrictionLossPsi, 1.9032, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{f,4}");
    expectAbsErrorWithin(s4.downstreamTotalPressurePsi, 20.0357, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{J_1}");

    // Branch K-factor K_branch(4) = 86.768434 / sqrt(20.035656) = 19.3847
    const s5 = steps[4];
    expect(s5.fromNodeId).toBe("J_1");
    expect(s5.toNodeId).toBe("J_2");
    expect(s5.nominalIn).toBe("3");
    expectAbsErrorWithin(s5.headOrBranchKFactor ?? 0, 19.3847, 1e-3, "K_branch(4)");
    expectAbsErrorWithin(s5.upstreamTotalPressurePsi, 20.0357, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{J_1}");
    expectAbsErrorWithin(s5.cumulativeFlowGpm, 86.7684, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_{cm,1}");
    expectAbsErrorWithin(s5.frictionLossPerFtPsi, 0.010559, 1e-4, "p_{cm,1}");
    expectAbsErrorWithin(s5.segmentFrictionLossPsi, 0.1267, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{f,cm1}");
    expectAbsErrorWithin(s5.downstreamTotalPressurePsi, 20.1624, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{J_2}");

    // Step 6: Cross Main J_2 -> J_3 (3" Sch 40, L=10 ft, Lt=12.0 ft)
    const s6 = steps[5];
    expect(s6.fromNodeId).toBe("J_2");
    expect(s6.toNodeId).toBe("J_3");
    expect(s6.nominalIn).toBe("3");
    expectAbsErrorWithin(s6.upstreamTotalPressurePsi, 20.1624, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{J_2}");
    expectAbsErrorWithin(s6.flowAddedGpm, 87.0424, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_{b,2}");
    expectAbsErrorWithin(s6.cumulativeFlowGpm, 173.8108, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_{cm,2}");
    expectAbsErrorWithin(s6.frictionLossPerFtPsi, 0.038178, 1e-4, "p_{cm,2}");
    expectAbsErrorWithin(s6.segmentFrictionLossPsi, 0.4581, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{f,cm2}");
    expectAbsErrorWithin(s6.downstreamTotalPressurePsi, 20.6205, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{J_3}");

    // Step 7: Feed Main J_3 -> R_TOP (4" Sch 40, L_fm = 160 ft, Lt = 192 ft)
    const s7 = steps[6];
    expect(s7.group).toBe("FEED_MAIN");
    expect(s7.fromNodeId).toBe("J_3");
    expect(s7.toNodeId).toBe("R_TOP");
    expect(s7.nominalIn).toBe("4");
    expectAbsErrorWithin(s7.upstreamTotalPressurePsi, 20.6205, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_{J_3}");
    expectAbsErrorWithin(s7.flowAddedGpm, 88.0257, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_{b,3}");
    expectAbsErrorWithin(s7.cumulativeFlowGpm, 261.8365, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_sprinkler");
    expectAbsErrorWithin(s7.frictionLossPerFtPsi, 0.021691, 1e-4, "p_fm");
    expectAbsErrorWithin(s7.segmentFrictionLossPsi, 4.1646, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "dP_fm");
    expectAbsErrorWithin(
      s7.downstreamTotalPressurePsi,
      24.7851,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "P_{R_top}",
    );

    // Step 8: Vertical Riser R_TOP -> R_BASE (4" Sch 40, h_max = 45 ft, Lt = 54 ft)
    const s8 = steps[7];
    expect(s8.group).toBe("RISER");
    expect(s8.fromNodeId).toBe("R_TOP");
    expect(s8.toNodeId).toBe("R_BASE");
    expect(s8.nominalIn).toBe("4");
    expectAbsErrorWithin(s8.segmentFrictionLossPsi, 1.1713, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "dP_{riser,f}");
    expectAbsErrorWithin(s8.elevationLossPsi, 19.485, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_elev");

    // 3. System Demand Totals (within Tier B tolerances)
    expectAbsErrorWithin(
      payload.demand.sprinklerFlowGpm,
      261.8365,
      TIER_B_NODE_FLOW_ABS_TOL_GPM,
      "Q_sprinkler",
    );
    expectRelativeErrorWithin(
      payload.demand.sprinklerFlowGpm,
      261.8365,
      TIER_B_SYSTEM_DEMAND_REL_TOL,
      "Q_sprinkler rel",
    );
    expectAbsErrorWithin(
      payload.demand.staticElevationLossPsi,
      19.485,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "P_elev",
    );
    expectAbsErrorWithin(
      payload.demand.systemDemandPressurePsi,
      55.4414,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "P_demand",
    );
    expectRelativeErrorWithin(
      payload.demand.systemDemandPressurePsi,
      55.4414,
      TIER_B_SYSTEM_DEMAND_REL_TOL,
      "P_demand rel",
    );
    expectAbsErrorWithin(
      payload.demand.pumpDemandFlowGpm,
      511.8365,
      TIER_B_NODE_FLOW_ABS_TOL_GPM,
      "Q_pump_demand",
    );
    expectRelativeErrorWithin(
      payload.demand.pumpDemandFlowGpm,
      511.8365,
      TIER_B_SYSTEM_DEMAND_REL_TOL,
      "Q_pump_demand rel",
    );
    expect(payload.demand.safetyMarginPsi).toBeCloseTo(10.0, 4);
    expect(payload.demand.durationMinutes).toBe(90);

    // 4. Equipment Verdicts (Exact match required per GM-17)
    expect(payload.equipment.firePumpRequired).toBe(true);
    expect(payload.equipment.ratedFlowGpm).toBe(750);
    expect(payload.equipment.ratedNetPressurePsi).toBe(70);
    expect(payload.equipment.jockeyFlowGpm).toBe(1.0);
    expect(payload.equipment.jockeyStopPsi).toBe(84);
    expect(payload.equipment.jockeyStartPsi).toBe(74);
    expect(payload.equipment.firePumpStartPsi).toBe(69);
    expect(payload.equipment.jockeyAdvisory1PctGpm).toBe(7.5);
    expect(payload.equipment.recommendedCrossMainNominalIn).toBe("3");
    expect(payload.equipment.recommendedFeedMainNominalIn).toBe("4");
    expect(payload.equipment.recommendedRiserNominalIn).toBe("4");

    // 5. Rounded Cistern Volume (175 m³ and 46,250 US Gal exact)
    expect(roundTankVolumeM3(payload.equipment.tankEffectiveVolumeGal)).toBe(175);
    expect(roundTankVolumeGal(payload.equipment.tankEffectiveVolumeGal)).toBe(46250);
  });
});

// ============================================================================
// 4. GLD-02: Errata Guard ERR-01 (QR Ceiling Height Reduction Formula)
// ============================================================================

describe("GLD-02 — Errata Guard ERR-01: Quick-Response Ceiling-Height Reduction", () => {
  it("yields 25% reduction (Ad = 1125 ft²) at 20 ft ceiling and 40% (Ad = 900 ft²) at 10 ft ceiling, NEVER transcript's -(2/3)x + 55 = 41.67%", () => {
    // Case A: 20 ft ceiling on wet OH1 -> y = 55 - 1.5(20) = 25% -> Ad = 1500 * 0.75 = 1125 ft²
    const res20 = solve(
      buildBaselineOh1Input({
        isQuickResponse: true,
        ceilingHeightFt: 20.0,
      }),
    );
    expect(res20.status).not.toBe("BLOCK");
    const ra20 = res20.payload!.remoteArea;
    expect(ra20.qrReductionPct).toBeCloseTo(25.0, 9);
    expect(ra20.finalAreaFt2).toBeCloseTo(1125.0, 9);

    // Explicitly assert transcript's flawed formula -(2/3)*20 + 55 = 41.6667% (Ad = 875 ft²) is NOT produced
    const flawedReduction20 = (-2.0 / 3.0) * 20.0 + 55.0; // 41.6666667%
    expect(Math.abs(ra20.qrReductionPct - flawedReduction20)).toBeGreaterThan(15.0);
    expect(ra20.finalAreaFt2).not.toBeCloseTo(1500 * (1 - flawedReduction20 / 100), 1);

    // Case B: 10 ft ceiling on wet OH1 -> y = 40% -> Ad = 1500 * 0.60 = 900 ft²
    const res10 = solve(
      buildBaselineOh1Input({
        isQuickResponse: true,
        ceilingHeightFt: 10.0,
      }),
    );
    expect(res10.status).not.toBe("BLOCK");
    const ra10 = res10.payload!.remoteArea;
    expect(ra10.qrReductionPct).toBeCloseTo(40.0, 9);
    expect(ra10.finalAreaFt2).toBeCloseTo(900.0, 9);
  });
});

// ============================================================================
// 5. GLD-03: Errata Guard ERR-05 (Compounded Dry Pipe + Sloped Ceiling > 2:12)
// ============================================================================

describe("GLD-03 — Errata Guard ERR-05: Compounded Dry Pipe + Sloped Ceiling > 2:12 on OH2", () => {
  it("compounds Ad = 1500 * 1.30 * 1.30 = 2535 ft², uses C = 100, and ignores QR reduction on dry systems", () => {
    const res = solve(
      buildBaselineOh1Input({
        hazardClass: "OH2",
        systemType: "dry",
        isSlopedCeilingOver2In12: true,
        isQuickResponse: true, // Must be ignored on dry systems per NFPA 13 §19.2.3.2.3.1
        ceilingHeightFt: 15.0,
      }),
    );

    expect(res.status).not.toBe("BLOCK");
    const payload = res.payload!;
    expect(payload.remoteArea.baseAreaFt2).toBe(1500);
    expect(payload.remoteArea.dryMultiplier).toBeCloseTo(1.3, 9);
    expect(payload.remoteArea.slopeMultiplier).toBeCloseTo(1.3, 9);
    expect(payload.remoteArea.qrReductionPct).toBe(0);
    expect(payload.remoteArea.finalAreaFt2).toBeCloseTo(2535.0, 9);

    // C-factor on dry steel without nitrogen generator must be 100
    for (const step of payload.hydraulicSteps) {
      expect(step.cFactor).toBe(100);
    }
  });
});

// ============================================================================
// 6. GLD-04: Errata Guard ERR-03 (Intermediate 300 GPM NFPA 20 Fire Pump)
// ============================================================================

describe("GLD-04 — Errata Guard ERR-03: Small Light Hazard System & Intermediate 300 GPM NFPA 20 Pump", () => {
  it("selects intermediate 300 GPM NFPA 20 pump (NOT 500 GPM) when Light Hazard total pump demand is ~272 gpm", () => {
    // Light Hazard: d=0.10, Ad=1500, S=15, L=15 (As=225) -> N=7 heads, q1=22.5 gpm -> Q_sprinkler ~ 172 gpm + 100 gpm hose = ~272 gpm
    const res = solve(
      buildBaselineOh1Input({
        hazardClass: "LH",
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 35.0,
          mainRunFt: 120.0,
          spacingAlongBranchFt: 15.0,
          spacingBetweenBranchesFt: 15.0,
          pipeGroupOverrides: {},
        },
      }),
    );

    expect(res.status).not.toBe("BLOCK");
    const payload = res.payload!;
    expect(payload.demand.totalHoseGpm).toBe(100);
    expect(payload.demand.pumpDemandFlowGpm).toBeGreaterThan(250);
    expect(payload.demand.pumpDemandFlowGpm).toBeLessThanOrEqual(300);

    // Must select 300 GPM pump per NFPA 20 Table 4.22(a), NOT jump from 250 to 500 GPM
    expect(payload.equipment.ratedFlowGpm).toBe(300);
    expect(payload.equipment.ratedFlowGpm).not.toBe(500);
    expect(payload.equipment.minSuctionPipeNominalIn).toBe("4");
    expect(payload.equipment.minDischargePipeNominalIn).toBe("4");
  });
});

// ============================================================================
// 7. GLD-05: Minimum 7 psi Head Clamp (NFPA 13 §28.2.4.9.1)
// ============================================================================

describe("GLD-05 — Minimum 7 psi Operating Head Pressure Clamp (NFPA 13 §28.2.4.9.1)", () => {
  it("clamps LH with S=10, L=10 (d*As = 10.0 gpm) up to q_{1,1} = 5.6*sqrt(7) = 14.8162 gpm at P_{1,1} = 7.0000 psi", () => {
    const res = solve(
      buildBaselineOh1Input({
        hazardClass: "LH",
        kFactor: 5.6,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 30.0,
          mainRunFt: 100.0,
          spacingAlongBranchFt: 10.0,
          spacingBetweenBranchesFt: 10.0,
          pipeGroupOverrides: {},
        },
      }),
    );

    expect(res.status).not.toBe("BLOCK");
    const payload = res.payload!;
    const expectedMinFlow = 5.6 * Math.sqrt(7.0); // 14.81620734196164

    expect(payload.remoteArea.coveragePerHeadFt2).toBe(100);
    expectRelativeErrorWithin(
      payload.remoteArea.remoteHeadFlowGpm,
      expectedMinFlow,
      TIER_A_FORMULA_REL_TOL,
      "remoteHeadFlowGpm clamped to 5.6*sqrt(7)",
    );
    expectRelativeErrorWithin(
      payload.remoteArea.remoteHeadPressurePsi,
      7.0,
      TIER_A_FORMULA_REL_TOL,
      "remoteHeadPressurePsi clamped to 7.0 psi",
    );

    const step1 = payload.hydraulicSteps[0];
    expectRelativeErrorWithin(
      step1.flowAddedGpm,
      expectedMinFlow,
      TIER_A_FORMULA_REL_TOL,
      "step1 flowAddedGpm",
    );
    expectRelativeErrorWithin(
      step1.upstreamTotalPressurePsi,
      7.0,
      TIER_A_FORMULA_REL_TOL,
      "step1 upstreamTotalPressurePsi",
    );
  });
});

// ============================================================================
// 8. GLD-06: Municipal Supply Pass (6A), Fail-to-Booster (6B), Invalid P_R >= P_S BLOCK (6C)
// ============================================================================

describe("GLD-06 — Municipal Supply Pass vs. Fail-to-Booster vs. Invalid P_R >= P_S BLOCK", () => {
  it("Case 6A (P_S=85, P_R=65, Q_F=1000): passes with margin and requires no fire pump", () => {
    const res = solve(
      buildBaselineOh1Input({
        supply: {
          mode: "MUNICIPAL",
          staticPressurePsi: 85.0,
          residualPressurePsi: 65.0,
          testFlowGpm: 1000.0,
          allowableLeakageGalPer10Min: 10.0,
        },
      }),
    );

    expect(res.status).toBe("OK");
    const equip = res.payload!.equipment;
    expect(equip.municipalEvaluation).not.toBeNull();
    expect(equip.municipalEvaluation!.passesWithMargin).toBe(true);
    expect(equip.municipalEvaluation!.cushionPsi).toBeGreaterThanOrEqual(res.payload!.demand.safetyMarginPsi);
    expect(equip.firePumpRequired).toBe(false);
    expect(equip.isBoosterOnMunicipal).toBe(false);
    expect(equip.ratedFlowGpm).toBe(0);
  });

  it("Case 6B (P_S=55, P_R=35, Q_F=600): fails margin, triggers WARN_MUN_BOOSTER_FALLBACK, and sizes booster pump", () => {
    const res = solve(
      buildBaselineOh1Input({
        supply: {
          mode: "MUNICIPAL",
          staticPressurePsi: 55.0,
          residualPressurePsi: 35.0,
          testFlowGpm: 600.0,
          allowableLeakageGalPer10Min: 10.0,
        },
      }),
    );

    expect(res.status).toBe("WARN");
    expect(res.flags.some((f) => f.code === "WARN_MUN_BOOSTER_FALLBACK")).toBe(true);

    const equip = res.payload!.equipment;
    expect(equip.municipalEvaluation).not.toBeNull();
    expect(equip.municipalEvaluation!.passesWithMargin).toBe(false);
    expect(equip.firePumpRequired).toBe(true);
    expect(equip.isBoosterOnMunicipal).toBe(true);
    expect(equip.ratedFlowGpm).toBe(750);
    // Available municipal pressure at ~511.84 gpm is 55 - 20*(511.8365/600)^1.85 = 40.1066 psi
    // Net required = 55.4414 + 10 - 40.1066 = 25.3348 psi -> clamped to min 40 psi NFPA 20 rated net pressure
    expect(equip.ratedNetPressurePsi).toBe(40);
  });

  it("Case 6C (P_S=50, P_R=55, Q_F=500): returns status === 'BLOCK' and payload === null for P_R >= P_S", () => {
    const res = solve(
      buildBaselineOh1Input({
        supply: {
          mode: "MUNICIPAL",
          staticPressurePsi: 50.0,
          residualPressurePsi: 55.0,
          testFlowGpm: 500.0,
          allowableLeakageGalPer10Min: 10.0,
        },
      }),
    );

    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_MUNICIPAL_PR_GTE_PS" && f.severity === "BLOCK")).toBe(
      true,
    );
  });
});

// ============================================================================
// 9. GLD-07: Hard-Boundary BLOCK Matrix (All 7 BLOCK Triggers)
// ============================================================================

describe("GLD-07 — Hard-Boundary BLOCK Matrix (all 7 triggers return status === 'BLOCK' and payload === null)", () => {
  it("(a) STORAGE_OVER_12FT triggers BLOCK_STORAGE_OVER_12FT", () => {
    const res = solve(buildBaselineOh1Input({ hazardClass: "STORAGE_OVER_12FT" }));
    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_STORAGE_OVER_12FT")).toBe(true);
  });

  it("(b) ceilingHeightFt = 32 (> 30 ft) triggers BLOCK_CEILING_OVER_30FT", () => {
    const res = solve(buildBaselineOh1Input({ ceilingHeightFt: 32.0 }));
    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_CEILING_OVER_30FT")).toBe(true);
  });

  it("(c) layout = 'gridded' triggers BLOCK_GRIDDED_TIER4", () => {
    const res = solve(buildBaselineOh1Input({ layout: "gridded" }));
    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_GRIDDED_TIER4")).toBe(true);
  });

  it("(d) antifreeze > 40 gal with frictionModel = 'hazen-williams' triggers BLOCK_ANTIFREEZE_REQUIRES_DARCY", () => {
    const res = solve(
      buildBaselineOh1Input({
        frictionModel: "hazen-williams",
        fluid: {
          presetId: "PROPYLENE_GLYCOL_38PCT_20F",
          fluidType: "PROPYLENE_GLYCOL",
          densityLbPerFt3: 64.8,
          dynamicViscosityCp: 8.5,
          antifreezeVolumeGal: 65,
        },
      }),
    );
    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_ANTIFREEZE_REQUIRES_DARCY")).toBe(true);
  });

  it("(e) hasUnsprinkleredCombustibleConcealedSpace = true triggers BLOCK_CONCEALED_SPACE_3000FT2", () => {
    const res = solve(buildBaselineOh1Input({ hasUnsprinkleredCombustibleConcealedSpace: true }));
    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_CONCEALED_SPACE_3000FT2")).toBe(true);
  });

  it("(f) pipeMaterialId = 'CPVC_SDR13_5' with systemType = 'dry' or hazardClass = 'EH1' triggers BLOCK_CPVC_PROHIBITED_DRY_OR_EH", () => {
    const resDry = solve(buildBaselineOh1Input({ pipeMaterialId: "CPVC_SDR13_5", systemType: "dry" }));
    expect(resDry.status).toBe("BLOCK");
    expect(resDry.payload).toBeNull();
    expect(resDry.flags.some((f) => f.code === "BLOCK_CPVC_PROHIBITED_DRY_OR_EH")).toBe(true);

    const resEh1 = solve(buildBaselineOh1Input({ pipeMaterialId: "CPVC_SDR13_5", hazardClass: "EH1" }));
    expect(resEh1.status).toBe("BLOCK");
    expect(resEh1.payload).toBeNull();
    expect(resEh1.flags.some((f) => f.code === "BLOCK_CPVC_PROHIBITED_DRY_OR_EH")).toBe(true);
  });

  it("(g) Q_pump_demand > 5000 gpm triggers BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP", () => {
    const res = solve(
      buildBaselineOh1Input({
        hazardClass: "EH2",
        systemType: "dry",
        isSlopedCeilingOver2In12: true,
        designDensityGpmPerFt2Override: 0.6,
        baseDesignAreaFt2Override: 6000,
        totalHoseAllowanceGpmOverride: 1000,
      }),
    );
    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP")).toBe(true);
  });
});

// ============================================================================
// 10. GLD-08: Published Textbook Benchmark (Tier C Tolerance with Exact Graph & Table 28.2.3.1.1 Fittings)
// ============================================================================

describe("GLD-08 — Published Textbook Benchmark (Pat Brock / NFPA 13 Handbook Tree with Exact Table 28.2.3.1.1 Fittings)", () => {
  it("matches published textbook tree total flow within +-1.0%, total demand pressure within max(+-2.0%, +-1.0 psi), and exact NFPA 20 pump capacity", () => {
    // Textbook Worked Tree Example (OH1, 1500 ft², S=13 ft, L=10 ft, 12 heads on 3 branch lines of 4 heads each,
    // Black Steel Sch 40 C=120, K=5.6, f_fit=1.00 with exact per-segment fittings from NFPA 13 Table 28.2.3.1.1):
    // - Branch 1:
    //   * E_BR_1_1 (H_1_1 -> H_1_2): 1" Sch 40, L=13 ft, 1x ELBOW_90 (Le = 2 ft) -> Lt = 15 ft
    //   * E_BR_1_2 (H_1_2 -> H_1_3): 1-1/4" Sch 40, L=13 ft, no extra fitting (straight run through tee) -> Lt = 13 ft
    //   * E_BR_1_3 (H_1_3 -> H_1_4): 1-1/2" Sch 40, L=13 ft, no extra fitting -> Lt = 13 ft
    //   * E_BR_1_4 (H_1_4 -> J_1): 1-1/2" Sch 40, L=6.5 ft, 1x TEE_BRANCH (Le = 8 ft) -> Lt = 14.5 ft
    // - Cross Main:
    //   * E_CM_1 (J_1 -> J_2): 3" Sch 40, L=10 ft, no extra fitting -> Lt = 10 ft
    //   * E_CM_2 (J_2 -> J_3): 3" Sch 40, L=10 ft, 1x TEE_THROUGH (Le = 7 ft) -> Lt = 17 ft
    // - Feed Main:
    //   * E_FM_1 (J_3 -> R_TOP): 4" Sch 40, L=100 ft, 2x ELBOW_90 (2*10=20 ft) + 1x TEE_BRANCH (20 ft) -> Le = 40 ft, Lt = 140 ft
    // - Vertical System Riser:
    //   * E_RISER_1 (R_TOP -> R_BASE): 4" Sch 40, L=30 ft (z: 30 -> 0 ft), 1x ALARM_VALVE (Le = 22 ft) + 1x GATE_VALVE (Le = 2 ft) -> Le = 24 ft, Lt = 54 ft
    // Independent Textbook Reference Values:
    //   * H_1_1: q = 19.50 gpm, P = 12.1253 psi
    //   * E_BR_1_1: p = 0.124177 psi/ft, Lt = 15.0 ft -> dP = 1.8627 psi -> P_{1,2} = 13.9880 psi, q_{1,2} = 20.9443 gpm, Q_2 = 40.4443 gpm
    //   * E_BR_1_2: p = 0.125930 psi/ft, Lt = 13.0 ft -> dP = 1.6371 psi -> P_{1,3} = 15.6251 psi, q_{1,3} = 22.1361 gpm, Q_3 = 62.5804 gpm
    //   * E_BR_1_3: p = 0.133296 psi/ft, Lt = 13.0 ft -> dP = 1.7328 psi -> P_{1,4} = 17.3579 psi, q_{1,4} = 23.3313 gpm, Q_{b,1} = 85.9116 gpm
    //   * E_BR_1_4: p = 0.239562 psi/ft, Lt = 14.5 ft -> dP = 3.4736 psi -> P_{J_1} = 20.8315 psi, K_branch = 85.9116 / sqrt(20.8315) = 18.8232
    //   * E_CM_1: p = 0.010367 psi/ft, Lt = 10.0 ft -> dP = 0.1037 psi -> P_{J_2} = 20.9352 psi, Q_{b,2} = 86.1252 gpm, Q_{cm,2} = 172.0369 gpm
    //   * E_CM_2: p = 0.037459 psi/ft, Lt = 17.0 ft -> dP = 0.6368 psi -> P_{J_3} = 21.5720 psi, Q_{b,3} = 87.4252 gpm, Q_sprinkler = 259.4621 gpm
    //   * E_FM_1: p = 0.021329 psi/ft, Lt = 140.0 ft -> dP = 2.9860 psi -> P_{R_top} = 24.5581 psi
    //   * E_RISER_1: p = 0.021329 psi/ft, Lt = 54.0 ft -> dP_f = 1.1518 psi, P_elev = 0.433 * 30 = 12.9900 psi -> P_{R_base} = 38.6998 psi
    //   * Total sprinkler flow = 259.5 gpm, Total demand pressure (with 0 extra heuristic valve loss since alarm/gate valves are in table) = 38.7 psi
    //   * With 250 gpm hose allowance -> Q_pump_demand = 509.5 gpm -> NFPA 20 750 GPM Fire Pump

    const graphInput: ProjectInput = buildBaselineOh1Input({
      network: {
        kind: "graph",
        nodes: [
          {
            id: "H_1_1",
            kind: "SPRINKLER",
            xFt: 45.5,
            yFt: 0,
            zFt: 30,
            kFactor: 5.6,
            minOperatingPressurePsi: 7,
          },
          {
            id: "H_1_2",
            kind: "SPRINKLER",
            xFt: 32.5,
            yFt: 0,
            zFt: 30,
            kFactor: 5.6,
            minOperatingPressurePsi: 7,
          },
          {
            id: "H_1_3",
            kind: "SPRINKLER",
            xFt: 19.5,
            yFt: 0,
            zFt: 30,
            kFactor: 5.6,
            minOperatingPressurePsi: 7,
          },
          {
            id: "H_1_4",
            kind: "SPRINKLER",
            xFt: 6.5,
            yFt: 0,
            zFt: 30,
            kFactor: 5.6,
            minOperatingPressurePsi: 7,
          },
          { id: "J_1", kind: "JUNCTION", xFt: 0, yFt: 0, zFt: 30 },
          { id: "J_2", kind: "JUNCTION", xFt: 0, yFt: 10, zFt: 30 },
          { id: "J_3", kind: "JUNCTION", xFt: 0, yFt: 20, zFt: 30 },
          { id: "R_TOP", kind: "RISER_TOP", xFt: 0, yFt: 120, zFt: 30 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 120, zFt: 0 },
        ],
        edges: [
          {
            id: "E_BR_1_1",
            group: "BRANCH",
            fromNodeId: "H_1_1",
            toNodeId: "H_1_2",
            lengthFt: 13,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [{ type: "ELBOW_90", count: 1 }],
          },
          {
            id: "E_BR_1_2",
            group: "BRANCH",
            fromNodeId: "H_1_2",
            toNodeId: "H_1_3",
            lengthFt: 13,
            nominalIn: "1-1/4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_1_3",
            group: "BRANCH",
            fromNodeId: "H_1_3",
            toNodeId: "H_1_4",
            lengthFt: 13,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_1_4",
            group: "BRANCH",
            fromNodeId: "H_1_4",
            toNodeId: "J_1",
            lengthFt: 6.5,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [{ type: "TEE_BRANCH", count: 1 }],
          },
          {
            id: "E_CM_1",
            group: "CROSS_MAIN",
            fromNodeId: "J_1",
            toNodeId: "J_2",
            lengthFt: 10,
            nominalIn: "3",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_CM_2",
            group: "CROSS_MAIN",
            fromNodeId: "J_2",
            toNodeId: "J_3",
            lengthFt: 10,
            nominalIn: "3",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [{ type: "TEE_THROUGH", count: 1 }],
          },
          {
            id: "E_FM_1",
            group: "FEED_MAIN",
            fromNodeId: "J_3",
            toNodeId: "R_TOP",
            lengthFt: 100,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [
              { type: "ELBOW_90", count: 2 },
              { type: "TEE_BRANCH", count: 1 },
            ],
          },
          {
            id: "E_RISER_1",
            group: "RISER",
            fromNodeId: "R_TOP",
            toNodeId: "R_BASE",
            lengthFt: 30,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [
              { type: "ALARM_VALVE", count: 1 },
              { type: "GATE_VALVE", count: 1 },
            ],
          },
        ],
      },
      heuristics: {
        fittingMultiplier: 1.0,
        riserValveLossPsi: 0.0,
        safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
        customSafetyMarginPsi: 10.0,
        velocityCautionFtPerSec: 20.0,
        velocityCriticalFtPerSec: 32.0,
      },
    });

    const res = solve(graphInput);
    expect(res.status).toBe("OK");
    const payload = res.payload!;

    // Verify exact Table 28.2.3.1.1 fitting equivalent lengths were applied
    const stepMap = new Map(payload.hydraulicSteps.map((s) => [s.edgeId, s]));
    expect(stepMap.get("E_BR_1_1")?.fittingEquivLengthFt).toBe(2);
    expect(stepMap.get("E_BR_1_1")?.fittingLengthSource).toBe("EXACT_TABLE");
    expect(stepMap.get("E_BR_1_2")?.fittingEquivLengthFt).toBe(0);
    expect(stepMap.get("E_BR_1_2")?.fittingLengthSource).toBe("NONE");
    expect(stepMap.get("E_BR_1_4")?.fittingEquivLengthFt).toBe(8);
    expect(stepMap.get("E_BR_1_4")?.fittingLengthSource).toBe("EXACT_TABLE");
    expect(stepMap.get("E_CM_2")?.fittingEquivLengthFt).toBe(7);
    expect(stepMap.get("E_FM_1")?.fittingEquivLengthFt).toBe(40);
    expect(stepMap.get("E_RISER_1")?.fittingEquivLengthFt).toBe(24);

    // Tier C Tolerances:
    // Total sprinkler demand flow within +-1.0% of published benchmark 259.5 gpm
    const publishedSprinklerFlowGpm = 259.5;
    expectRelativeErrorWithin(
      payload.demand.sprinklerFlowGpm,
      publishedSprinklerFlowGpm,
      TIER_C_FLOW_REL_TOL,
      "GLD-08 total sprinkler demand flow (Tier C +-1.0%)",
    );

    // Total demand pressure at riser base within max(+-2.0%, +-1.0 psi) of published benchmark 38.7 psi
    const publishedDemandPressurePsi = 38.7;
    const maxAllowedPressureErrPsi = Math.max(0.02 * publishedDemandPressurePsi, 1.0);
    expectAbsErrorWithin(
      payload.demand.systemDemandPressurePsi,
      publishedDemandPressurePsi,
      maxAllowedPressureErrPsi,
      "GLD-08 total demand pressure at riser base (Tier C max(+-2%, +-1.0 psi))",
    );

    // Selected NFPA 20 fire pump capacity: exact match (750 GPM)
    expect(payload.equipment.ratedFlowGpm).toBe(750);
  });
});
