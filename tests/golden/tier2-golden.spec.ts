import { describe, expect, it } from "vitest";
import pipesCatalog from "../../src/data/catalogs/pipes.json";
import valvesCatalog from "../../src/data/catalogs/valves.json";
import { darcyWeisbachLossPsi, municipalSupplyPressureAtFlow, solve } from "../../src/engine";
import {
  AFSSResultSchema,
  type NominalPipeSize,
  type ProjectInput,
  ProjectInputSchema,
  type ValveAssemblyId,
} from "../../src/schema/afss.schema";

// ============================================================================
// Tier 2 Golden Tolerance Helpers (GM-17 & MASTER_PLAN.md §6.2)
// ============================================================================

const TIER_B_NODE_PRESSURE_ABS_TOL_PSI = 0.1;
const TIER_B_NODE_FLOW_ABS_TOL_GPM = 0.1;
const FITTING_LE_ABS_TOL_FT = 1e-4;
const VALVE_CURVE_ABS_TOL_PSI = 0.05;
const EXACT_FORMULA_ABS_TOL = 1e-4;

function expectAbsErrorWithin(actual: number, expected: number, maxAbsError: number, label = "") {
  const absErr = Math.abs(actual - expected);
  expect(absErr, `${label} (actual=${actual}, expected=${expected}, absErr=${absErr})`).toBeLessThanOrEqual(
    maxAbsError,
  );
}

function interpolateValveLossPsi(
  valveId: ValveAssemblyId,
  nominalIn: NominalPipeSize,
  flowGpm: number,
): number {
  if (flowGpm <= 0) {
    return 0;
  }
  const assembly = valvesCatalog.assemblies[valveId];
  const curves = assembly.curvesByNominalIn as Record<
    string,
    Array<{ flowGpm: number; lossPsi: number }> | undefined
  >;
  const points = curves[nominalIn];
  if (!points || points.length < 2) {
    throw new Error(`Missing valve curve for ${valveId} at nominal size ${nominalIn}`);
  }
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (flowGpm >= p0.flowGpm && flowGpm <= p1.flowGpm) {
      const t = (flowGpm - p0.flowGpm) / (p1.flowGpm - p0.flowGpm);
      return p0.lossPsi + t * (p1.lossPsi - p0.lossPsi);
    }
  }
  const last0 = points[points.length - 2];
  const last1 = points[points.length - 1];
  const slope = (last1.lossPsi - last0.lossPsi) / (last1.flowGpm - last0.flowGpm);
  return last1.lossPsi + slope * (flowGpm - last1.flowGpm);
}

function buildTier2BaselineOh1Input(overrides: Partial<ProjectInput> = {}): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: 2,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "Tier 2 Golden Baseline OH1 Wet Commercial Building",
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
  });
}

function buildAsymmetricTreeGraphInput(overrides: Partial<ProjectInput> = {}): ProjectInput {
  // Asymmetric 2-branch tree DAG (OH1, K=5.6, q1=19.5 gpm -> P1=(19.5/5.6)^2 = 12.1253188776 psi):
  // - Branch 1 (3 heads, COPPER_TYPE_L, C=150): H_1_1 -> H_1_2 -> H_1_3 -> J_1
  // - Branch 2 (2 heads, BLACK_STEEL_SCH10, C=120): H_2_1 -> H_2_2 -> J_2
  // - Cross Main (BLACK_STEEL_SCH10, C=120): J_1 -> J_2
  // - Feed Main (BLACK_STEEL_SCH10, C=120): J_2 -> R_TOP
  // - Riser (BLACK_STEEL_SCH10, C=120): R_TOP -> R_BASE (z: 30 -> 0 ft)
  const oh1MinHeadPressurePsi = (19.5 / 5.6) ** 2;

  return buildTier2BaselineOh1Input({
    pipeMaterialId: "BLACK_STEEL_SCH10",
    network: {
      kind: "graph",
      nodes: [
        {
          id: "H_1_1",
          kind: "SPRINKLER",
          xFt: 32.5,
          yFt: 0,
          zFt: 30,
          kFactor: 5.6,
          minOperatingPressurePsi: oh1MinHeadPressurePsi,
        },
        {
          id: "H_1_2",
          kind: "SPRINKLER",
          xFt: 19.5,
          yFt: 0,
          zFt: 30,
          kFactor: 5.6,
          minOperatingPressurePsi: 7,
        },
        {
          id: "H_1_3",
          kind: "SPRINKLER",
          xFt: 6.5,
          yFt: 0,
          zFt: 30,
          kFactor: 5.6,
          minOperatingPressurePsi: 7,
        },
        { id: "J_1", kind: "JUNCTION", xFt: 0, yFt: 0, zFt: 30 },
        {
          id: "H_2_1",
          kind: "SPRINKLER",
          xFt: 19.5,
          yFt: 10,
          zFt: 30,
          kFactor: 5.6,
          minOperatingPressurePsi: oh1MinHeadPressurePsi,
        },
        {
          id: "H_2_2",
          kind: "SPRINKLER",
          xFt: 6.5,
          yFt: 10,
          zFt: 30,
          kFactor: 5.6,
          minOperatingPressurePsi: 7,
        },
        { id: "J_2", kind: "JUNCTION", xFt: 0, yFt: 10, zFt: 30 },
        { id: "R_TOP", kind: "RISER_TOP", xFt: 0, yFt: 90, zFt: 30 },
        { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 90, zFt: 0 },
      ],
      edges: [
        {
          id: "E_BR_1_1",
          group: "BRANCH",
          fromNodeId: "H_1_1",
          toNodeId: "H_1_2",
          lengthFt: 13,
          nominalIn: "1",
          materialId: "COPPER_TYPE_L",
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
          materialId: "COPPER_TYPE_L",
          isSizeLocked: true,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "E_BR_1_3",
          group: "BRANCH",
          fromNodeId: "H_1_3",
          toNodeId: "J_1",
          lengthFt: 6.5,
          nominalIn: "1-1/2",
          materialId: "COPPER_TYPE_L",
          isSizeLocked: true,
          autoDetectFittings: false,
          fittings: [{ type: "TEE_BRANCH", count: 1 }],
        },
        {
          id: "E_BR_2_1",
          group: "BRANCH",
          fromNodeId: "H_2_1",
          toNodeId: "H_2_2",
          lengthFt: 13,
          nominalIn: "1",
          materialId: "BLACK_STEEL_SCH10",
          isSizeLocked: true,
          autoDetectFittings: false,
          fittings: [{ type: "ELBOW_90", count: 1 }],
        },
        {
          id: "E_BR_2_2",
          group: "BRANCH",
          fromNodeId: "H_2_2",
          toNodeId: "J_2",
          lengthFt: 6.5,
          nominalIn: "1-1/4",
          materialId: "BLACK_STEEL_SCH10",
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
          nominalIn: "2-1/2",
          materialId: "BLACK_STEEL_SCH10",
          isSizeLocked: true,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "E_FM_1",
          group: "FEED_MAIN",
          fromNodeId: "J_2",
          toNodeId: "R_TOP",
          lengthFt: 80,
          nominalIn: "3",
          materialId: "BLACK_STEEL_SCH10",
          isSizeLocked: true,
          autoDetectFittings: false,
          fittings: [{ type: "ELBOW_90", count: 2 }],
        },
        {
          id: "E_RISER_1",
          group: "RISER",
          fromNodeId: "R_TOP",
          toNodeId: "R_BASE",
          lengthFt: 30,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH10",
          isSizeLocked: true,
          autoDetectFittings: false,
          fittings: [{ type: "GATE_VALVE", count: 1 }],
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
    ...overrides,
  });
}

// ============================================================================
// GLD-09: Arbitrary Asymmetric Tree DAG + Exact Table 28.2.3.1.1 Adjusted Le
// ============================================================================

describe("GLD-09 — Arbitrary Asymmetric Tree DAG + Exact Table 28.2.3.1.1 Fittings & Cycle Guard", () => {
  it("computes exact (C/120)^1.85 * (d_actual/d_Sch40)^4.87 equivalent lengths and balanced asymmetric junction hydraulics", () => {
    const input = buildAsymmetricTreeGraphInput();
    const res = solve(input);

    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).toBe("OK");
    expect(res.payload).not.toBeNull();

    const payload = res.payload!;
    const stepMap = new Map(payload.hydraulicSteps.map((s) => [s.edgeId, s]));

    // 1. Exact NFPA 13 Table 28.2.3.1.1 adjusted equivalent lengths:
    //    Le = Le_Sch40_C120 * (C / 120)^1.85 * (d_actual / d_Sch40)^4.87
    const sch40Ids = pipesCatalog.materials.BLACK_STEEL_SCH40.internalDiametersIn;
    const sch10Ids = pipesCatalog.materials.BLACK_STEEL_SCH10.internalDiametersIn;
    const copperLIds = pipesCatalog.materials.COPPER_TYPE_L.internalDiametersIn;

    const expectedLeBr11 = 2 * (150 / 120) ** 1.85 * (copperLIds["1"] / sch40Ids["1"]) ** 4.87; // 2.699990 ft
    const expectedLeBr13 = 8 * (150 / 120) ** 1.85 * (copperLIds["1-1/2"] / sch40Ids["1-1/2"]) ** 4.87; // 8.704308 ft
    const expectedLeBr21 = 2 * (120 / 120) ** 1.85 * (sch10Ids["1"] / sch40Ids["1"]) ** 4.87; // 2.486908 ft
    const expectedLeBr22 = 6 * (120 / 120) ** 1.85 * (sch10Ids["1-1/4"] / sch40Ids["1-1/4"]) ** 4.87; // 7.431918 ft
    const expectedLeFm1 = 14 * (120 / 120) ** 1.85 * (sch10Ids["3"] / sch40Ids["3"]) ** 4.87; // 18.815344 ft
    const expectedLeRiser = 2 * (120 / 120) ** 1.85 * (sch10Ids["4"] / sch40Ids["4"]) ** 4.87; // 2.633416 ft

    const sBr11 = stepMap.get("E_BR_1_1")!;
    const sBr12 = stepMap.get("E_BR_1_2")!;
    const sBr13 = stepMap.get("E_BR_1_3")!;
    const sBr21 = stepMap.get("E_BR_2_1")!;
    const sBr22 = stepMap.get("E_BR_2_2")!;
    const sCm1 = stepMap.get("E_CM_1")!;
    const sFm1 = stepMap.get("E_FM_1")!;
    const sRiser = stepMap.get("E_RISER_1")!;

    expect(sBr11).toBeDefined();
    expect(sBr13).toBeDefined();
    expect(sBr21).toBeDefined();
    expect(sBr22).toBeDefined();
    expect(sCm1).toBeDefined();
    expect(sFm1).toBeDefined();
    expect(sRiser).toBeDefined();

    expect(sBr11.fittingLengthSource).toBe("EXACT_TABLE");
    expectAbsErrorWithin(sBr11.fittingEquivLengthFt, expectedLeBr11, FITTING_LE_ABS_TOL_FT, "E_BR_1_1 Le");
    expect(sBr12.fittingLengthSource).toBe("NONE");
    expect(sBr12.fittingEquivLengthFt).toBe(0);
    expect(sBr13.fittingLengthSource).toBe("EXACT_TABLE");
    expectAbsErrorWithin(sBr13.fittingEquivLengthFt, expectedLeBr13, FITTING_LE_ABS_TOL_FT, "E_BR_1_3 Le");
    expect(sBr21.fittingLengthSource).toBe("EXACT_TABLE");
    expectAbsErrorWithin(sBr21.fittingEquivLengthFt, expectedLeBr21, FITTING_LE_ABS_TOL_FT, "E_BR_2_1 Le");
    expect(sBr22.fittingLengthSource).toBe("EXACT_TABLE");
    expectAbsErrorWithin(sBr22.fittingEquivLengthFt, expectedLeBr22, FITTING_LE_ABS_TOL_FT, "E_BR_2_2 Le");
    expect(sCm1.fittingLengthSource).toBe("NONE");
    expect(sCm1.fittingEquivLengthFt).toBe(0);
    expect(sFm1.fittingLengthSource).toBe("EXACT_TABLE");
    expectAbsErrorWithin(sFm1.fittingEquivLengthFt, expectedLeFm1, FITTING_LE_ABS_TOL_FT, "E_FM_1 Le");
    expect(sRiser.fittingLengthSource).toBe("EXACT_TABLE");
    expectAbsErrorWithin(sRiser.fittingEquivLengthFt, expectedLeRiser, FITTING_LE_ABS_TOL_FT, "E_RISER_1 Le");

    // 2. Balanced asymmetric junction J_2 hydraulics (Tier B: +-0.10 psi, +-0.10 gpm)
    // Branch 1 controlling path to J_2: Q_b1 = 61.9619 gpm, P_J1 = 17.0295 psi, P_J2 = 17.1483 psi
    // Branch 2 scaled via K_sub2 = 10.3561 -> Q_b2_bal = 42.8851 gpm -> Q_total = 104.8470 gpm
    expectAbsErrorWithin(sBr13.downstreamTotalPressurePsi, 17.0295, TIER_B_NODE_PRESSURE_ABS_TOL_PSI, "P_J1");
    expectAbsErrorWithin(sCm1.cumulativeFlowGpm, 61.9619, TIER_B_NODE_FLOW_ABS_TOL_GPM, "Q_b1");
    expectAbsErrorWithin(
      sCm1.downstreamTotalPressurePsi,
      17.1483,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "P_J2 from Branch 1",
    );
    expectAbsErrorWithin(
      sFm1.upstreamTotalPressurePsi,
      17.1483,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "Balanced P_J2 at E_FM_1",
    );
    expectAbsErrorWithin(
      sFm1.cumulativeFlowGpm,
      104.847,
      TIER_B_NODE_FLOW_ABS_TOL_GPM,
      "Balanced Q_total at E_FM_1",
    );
    expectAbsErrorWithin(
      payload.demand.sprinklerFlowGpm,
      104.847,
      TIER_B_NODE_FLOW_ABS_TOL_GPM,
      "Balanced sprinklerFlowGpm",
    );
    expectAbsErrorWithin(
      sFm1.downstreamTotalPressurePsi,
      18.2502,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "P_R_TOP",
    );
    expectAbsErrorWithin(
      payload.demand.systemDemandPressurePsi,
      31.3391,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "P_R_BASE demand",
    );
  });

  it("blocks a cyclic or looped kind='graph' network with BLOCK_GRAPH_NOT_A_TREE", () => {
    const baseTree = buildAsymmetricTreeGraphInput();
    if (baseTree.network.kind !== "graph") {
      throw new Error("Expected graph network");
    }

    // Add closing loop edge J_2 -> J_1 creating a cycle (J_1 -> J_2 -> J_1)
    const cyclicInput: ProjectInput = {
      ...baseTree,
      network: {
        ...baseTree.network,
        edges: [
          ...baseTree.network.edges,
          {
            id: "E_LOOP_BACK",
            group: "CROSS_MAIN",
            fromNodeId: "J_2",
            toNodeId: "J_1",
            lengthFt: 10,
            nominalIn: "2-1/2",
            materialId: "BLACK_STEEL_SCH10",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [],
          },
        ],
      },
    };

    const resCyclic = solve(cyclicInput);
    expect(resCyclic.status).toBe("BLOCK");
    expect(resCyclic.payload).toBeNull();
    expect(resCyclic.flags.some((f) => f.code === "BLOCK_GRAPH_NOT_A_TREE" && f.severity === "BLOCK")).toBe(
      true,
    );

    // Also test non-tree diamond loop (node H_1_1 feeding two downstream paths toward root)
    const diamondInput: ProjectInput = {
      ...baseTree,
      network: {
        ...baseTree.network,
        edges: [
          ...baseTree.network.edges,
          {
            id: "E_DIAMOND_TIE",
            group: "BRANCH",
            fromNodeId: "H_1_1",
            toNodeId: "H_2_1",
            lengthFt: 10,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH10",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [],
          },
        ],
      },
    };

    const resDiamond = solve(diamondInput);
    expect(resDiamond.status).toBe("BLOCK");
    expect(resDiamond.payload).toBeNull();
    expect(resDiamond.flags.some((f) => f.code === "BLOCK_GRAPH_NOT_A_TREE" && f.severity === "BLOCK")).toBe(
      true,
    );
  });
});

// ============================================================================
// GLD-10: Manufacturer Backflow (RPZ) & Wet Alarm Check ΔP(Q) Valve Curves
// ============================================================================

describe("GLD-10 — Manufacturer Backflow (RPZ_BACKFLOW) & Wet Alarm Check Valve ΔP(Q) Curves", () => {
  it("replaces Tier 1 +10 psi heuristic with exact interpolated 4-inch RPZ + Wet Alarm Check curves", () => {
    const input = buildTier2BaselineOh1Input({
      riserValveIds: ["RPZ_BACKFLOW", "WET_ALARM_CHECK"],
    });
    const res = solve(input);

    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();

    const payload = res.payload!;
    const qRiser = payload.demand.riserBaseFlowGpm; // 261.8365 gpm on baseline OH1

    const expectedRpzPsi = interpolateValveLossPsi("RPZ_BACKFLOW", "4", qRiser); // ~11.3231 psi
    const expectedWacPsi = interpolateValveLossPsi("WET_ALARM_CHECK", "4", qRiser); // ~1.9278 psi
    const expectedTotalValvePsi = expectedRpzPsi + expectedWacPsi; // ~13.2509 psi

    expect(payload.valveLosses).toBeDefined();
    expect(payload.valveLosses!.source).toBe("VALVE_CURVE");
    expectAbsErrorWithin(
      payload.valveLosses!.totalValveLossPsi,
      expectedTotalValvePsi,
      VALVE_CURVE_ABS_TOL_PSI,
      "totalValveLossPsi",
    );
    expectAbsErrorWithin(
      payload.demand.riserValveAllowancePsi,
      expectedTotalValvePsi,
      VALVE_CURVE_ABS_TOL_PSI,
      "riserValveAllowancePsi replaces flat +10 psi heuristic",
    );

    // Individual curve items match valves.json
    const rpzItem = payload.valveLosses!.items.find((i) => i.valveId === "RPZ_BACKFLOW");
    const wacItem = payload.valveLosses!.items.find((i) => i.valveId === "WET_ALARM_CHECK");
    expect(rpzItem).toBeDefined();
    expect(wacItem).toBeDefined();
    expectAbsErrorWithin(rpzItem!.lossPsi, expectedRpzPsi, VALVE_CURVE_ABS_TOL_PSI, "RPZ_BACKFLOW lossPsi");
    expectAbsErrorWithin(
      wacItem!.lossPsi,
      expectedWacPsi,
      VALVE_CURVE_ABS_TOL_PSI,
      "WET_ALARM_CHECK lossPsi",
    );

    // Baseline OH1 without +10 heuristic is 45.4414 psi -> with valve curves is ~58.6924 psi
    expectAbsErrorWithin(
      payload.demand.systemDemandPressurePsi,
      45.4414 + expectedTotalValvePsi,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "systemDemandPressurePsi with valve curves",
    );

    // Assumption record must disclose valve-curve rather than flat +10 psi heuristic
    const valveAssumption = res.assumptions.find(
      (a) => a.id === "RISER_VALVE_ALLOWANCE" || /valve/i.test(a.id),
    );
    expect(valveAssumption).toBeDefined();
    expect(valveAssumption!.kind).not.toBe("HEURISTIC");
    const assumptionText = `${valveAssumption!.label} ${valveAssumption!.textValue ?? ""} ${valveAssumption!.citationOrReason}`;
    expect(assumptionText.toLowerCase()).toMatch(/valve[- ]?curve/);
    expectAbsErrorWithin(
      valveAssumption!.rawValueUS ?? 0,
      expectedTotalValvePsi,
      VALVE_CURVE_ABS_TOL_PSI,
      "valve assumption rawValueUS",
    );
  });

  it("applies edge-level valveCurveId on a kind='graph' edge and replaces the flat +10 psi heuristic", () => {
    const baseGraph = buildAsymmetricTreeGraphInput({
      heuristics: {
        fittingMultiplier: 1.0,
        riserValveLossPsi: 10.0, // Default heuristic that must be replaced by active valveCurveId
        safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
        customSafetyMarginPsi: 10.0,
        velocityCautionFtPerSec: 20.0,
        velocityCriticalFtPerSec: 32.0,
      },
    });
    if (baseGraph.network.kind !== "graph") {
      throw new Error("Expected graph network");
    }

    const graphWithEdgeValve: ProjectInput = {
      ...baseGraph,
      network: {
        ...baseGraph.network,
        edges: baseGraph.network.edges.map((e) =>
          e.id === "E_RISER_1" ? { ...e, valveCurveId: "RPZ_BACKFLOW" } : e,
        ),
      },
    };

    const res = solve(graphWithEdgeValve);
    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();

    const payload = res.payload!;
    const riserStep = payload.hydraulicSteps.find((s) => s.edgeId === "E_RISER_1");
    expect(riserStep).toBeDefined();

    const expectedEdgeValveLossPsi = interpolateValveLossPsi(
      "RPZ_BACKFLOW",
      "4",
      riserStep!.cumulativeFlowGpm,
    ); // ~9.5549 psi at 104.847 gpm

    expect(payload.valveLosses).toBeDefined();
    expect(payload.valveLosses!.source).toBe("VALVE_CURVE");
    expect(riserStep!.valveCurveId).toBe("RPZ_BACKFLOW");
    expectAbsErrorWithin(
      riserStep!.valveLossPsi ?? 0,
      expectedEdgeValveLossPsi,
      VALVE_CURVE_ABS_TOL_PSI,
      "edge valveLossPsi",
    );
    expectAbsErrorWithin(
      payload.valveLosses!.totalValveLossPsi,
      expectedEdgeValveLossPsi,
      VALVE_CURVE_ABS_TOL_PSI,
      "graph totalValveLossPsi",
    );
    expect(payload.valveLosses!.items.some((i) => i.valveId === "RPZ_BACKFLOW")).toBe(true);

    // Base demand of asymmetric tree without valve loss is 31.3391 psi -> with RPZ edge curve ~40.8940 psi (no extra +10 heuristic)
    expectAbsErrorWithin(
      payload.demand.systemDemandPressurePsi,
      31.3391 + expectedEdgeValveLossPsi,
      TIER_B_NODE_PRESSURE_ABS_TOL_PSI,
      "graph demand pressure includes edge valve curve without flat +10 heuristic",
    );
  });
});

// ============================================================================
// GLD-11: Darcy-Weisbach Antifreeze Solver & >40 gal Guardrail (GM-32)
// ============================================================================

describe("GLD-11 — Darcy-Weisbach Antifreeze Solver & NFPA 13 §28.2.2.1.3 Guardrail", () => {
  it("(a) blocks Propylene Glycol (> 40 gal) under Hazen-Williams with BLOCK_ANTIFREEZE_REQUIRES_DARCY", () => {
    const res = solve(
      buildTier2BaselineOh1Input({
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
    expect(
      res.flags.some((f) => f.code === "BLOCK_ANTIFREEZE_REQUIRES_DARCY" && f.severity === "BLOCK"),
    ).toBe(true);
  });

  it("(b) solves Propylene Glycol under Darcy-Weisbach with higher friction than water and exact (64.8/144)*h static head", () => {
    const hMaxFt = 45.0;

    const waterRes = solve(
      buildTier2BaselineOh1Input({
        frictionModel: "darcy-weisbach",
        fluid: {
          presetId: "WATER_68F",
          fluidType: "WATER",
          densityLbPerFt3: 62.4,
          dynamicViscosityCp: 1.0,
          antifreezeVolumeGal: 0,
        },
      }),
    );
    const pgRes = solve(
      buildTier2BaselineOh1Input({
        frictionModel: "darcy-weisbach",
        fluid: {
          presetId: "PROPYLENE_GLYCOL_38PCT_20F",
          fluidType: "PROPYLENE_GLYCOL",
          densityLbPerFt3: 64.8,
          dynamicViscosityCp: 8.5,
          antifreezeVolumeGal: 65,
        },
      }),
    );

    expect(() => AFSSResultSchema.parse(waterRes)).not.toThrow();
    expect(() => AFSSResultSchema.parse(pgRes)).not.toThrow();
    expect(waterRes.status).not.toBe("BLOCK");
    expect(pgRes.status).not.toBe("BLOCK");
    expect(waterRes.payload).not.toBeNull();
    expect(pgRes.payload).not.toBeNull();

    const waterTotalFriction = waterRes.payload!.hydraulicSteps.reduce(
      (sum, s) => sum + s.segmentFrictionLossPsi,
      0,
    );
    const pgTotalFriction = pgRes.payload!.hydraulicSteps.reduce(
      (sum, s) => sum + s.segmentFrictionLossPsi,
      0,
    );

    expect(pgTotalFriction).toBeGreaterThan(waterTotalFriction);

    // Step 1 exact Darcy-Weisbach friction loss check (1" Sch 40 d=1.049 in, eps=0.0018 in, Lt=15.6 ft, Q=19.5 gpm)
    const expectedPgStep1Loss = darcyWeisbachLossPsi(19.5, 15.6, 1.049, 64.8, 8.5, 0.0018);
    expectAbsErrorWithin(
      pgRes.payload!.hydraulicSteps[0].segmentFrictionLossPsi,
      expectedPgStep1Loss,
      EXACT_FORMULA_ABS_TOL,
      "Propylene Glycol Step 1 Darcy-Weisbach loss",
    );

    // Exact fluid static elevation head: (rho / 144.0) * hMaxFt
    const expectedPgStaticPsi = (64.8 / 144.0) * hMaxFt; // 20.25 psi
    const expectedWaterStaticPsi = (62.4 / 144.0) * hMaxFt; // 19.50 psi
    expectAbsErrorWithin(
      pgRes.payload!.demand.staticElevationLossPsi,
      expectedPgStaticPsi,
      EXACT_FORMULA_ABS_TOL,
      "Propylene Glycol static elevation loss",
    );
    expectAbsErrorWithin(
      waterRes.payload!.demand.staticElevationLossPsi,
      expectedWaterStaticPsi,
      EXACT_FORMULA_ABS_TOL,
      "Water Darcy static elevation loss",
    );
  });

  it("(c) solves Glycerin (70.5 lb/ft³, 14.2 cP) with even higher static head and friction loss than Propylene Glycol", () => {
    const hMaxFt = 45.0;

    const pgRes = solve(
      buildTier2BaselineOh1Input({
        frictionModel: "darcy-weisbach",
        fluid: {
          presetId: "PROPYLENE_GLYCOL_38PCT_20F",
          fluidType: "PROPYLENE_GLYCOL",
          densityLbPerFt3: 64.8,
          dynamicViscosityCp: 8.5,
          antifreezeVolumeGal: 65,
        },
      }),
    );
    const glycRes = solve(
      buildTier2BaselineOh1Input({
        frictionModel: "darcy-weisbach",
        fluid: {
          presetId: "GLYCERIN_48PCT_20F",
          fluidType: "GLYCERIN",
          densityLbPerFt3: 70.5,
          dynamicViscosityCp: 14.2,
          antifreezeVolumeGal: 65,
        },
      }),
    );

    expect(() => AFSSResultSchema.parse(glycRes)).not.toThrow();
    expect(glycRes.status).not.toBe("BLOCK");
    expect(glycRes.payload).not.toBeNull();

    const expectedGlycStaticPsi = (70.5 / 144.0) * hMaxFt; // 22.03125 psi
    expectAbsErrorWithin(
      glycRes.payload!.demand.staticElevationLossPsi,
      expectedGlycStaticPsi,
      EXACT_FORMULA_ABS_TOL,
      "Glycerin static elevation loss",
    );
    expect(glycRes.payload!.demand.staticElevationLossPsi).toBeGreaterThan(
      pgRes.payload!.demand.staticElevationLossPsi,
    );

    const pgTotalFriction = pgRes.payload!.hydraulicSteps.reduce(
      (sum, s) => sum + s.segmentFrictionLossPsi,
      0,
    );
    const glycTotalFriction = glycRes.payload!.hydraulicSteps.reduce(
      (sum, s) => sum + s.segmentFrictionLossPsi,
      0,
    );
    expect(glycTotalFriction).toBeGreaterThan(pgTotalFriction);

    const expectedGlycStep1Loss = darcyWeisbachLossPsi(19.5, 15.6, 1.049, 70.5, 14.2, 0.0018);
    expectAbsErrorWithin(
      glycRes.payload!.hydraulicSteps[0].segmentFrictionLossPsi,
      expectedGlycStep1Loss,
      EXACT_FORMULA_ABS_TOL,
      "Glycerin Step 1 Darcy-Weisbach loss",
    );
  });
});

// ============================================================================
// GLD-12: Optional Velocity Pressure Pv (NFPA 13 §28.2.3, GM-33)
// ============================================================================

describe("GLD-12 — Optional Velocity Pressure Pv (Pn = Pt - Pv, NFPA 13 §28.2.3)", () => {
  it("computes Pn = Pt - Pv on every branch step, enforces remote Pn >= 7.0 psi, and lowers total sprinkler flow", () => {
    const resNoPv = solve(buildTier2BaselineOh1Input({ includeVelocityPressure: false }));
    const resWithPv = solve(buildTier2BaselineOh1Input({ includeVelocityPressure: true }));

    expect(() => AFSSResultSchema.parse(resWithPv)).not.toThrow();
    expect(resNoPv.status).not.toBe("BLOCK");
    expect(resWithPv.status).not.toBe("BLOCK");
    expect(resWithPv.payload).not.toBeNull();

    const branchSteps = resWithPv.payload!.hydraulicSteps.filter((s) => s.group === "BRANCH");
    expect(branchSteps.length).toBeGreaterThanOrEqual(4);

    for (const step of branchSteps) {
      expect(step.velocityPressurePsi).toBeGreaterThan(0);
      expectAbsErrorWithin(
        step.upstreamNormalPressurePsi,
        step.upstreamTotalPressurePsi - step.velocityPressurePsi,
        EXACT_FORMULA_ABS_TOL,
        `Pn = Pt - Pv at ${step.edgeId}`,
      );
      expect(step.upstreamNormalPressurePsi).toBeLessThan(step.upstreamTotalPressurePsi);
      expectAbsErrorWithin(
        step.flowAddedGpm,
        5.6 * Math.sqrt(step.upstreamNormalPressurePsi),
        EXACT_FORMULA_ABS_TOL,
        `q = K*sqrt(Pn) at ${step.edgeId}`,
      );
    }

    // Remote head minimum normal pressure >= 7.0 psi
    expect(branchSteps[0].upstreamNormalPressurePsi).toBeGreaterThanOrEqual(7.0);

    // Since Pn < Pt reduces downstream head discharges, total sprinkler flow is strictly lower with Pv
    expect(resWithPv.payload!.demand.sprinklerFlowGpm).toBeLessThan(resNoPv.payload!.demand.sprinklerFlowGpm);

    // Verify 7.0 psi remote head normal-pressure clamp under Pv on compact LH spacing (10x10 ft)
    const resClampPv = solve(
      buildTier2BaselineOh1Input({
        hazardClass: "LH",
        includeVelocityPressure: true,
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
    expect(resClampPv.status).not.toBe("BLOCK");
    const remoteStep = resClampPv.payload!.hydraulicSteps[0];
    expect(remoteStep.upstreamNormalPressurePsi).toBeGreaterThanOrEqual(7.0);
    expectAbsErrorWithin(remoteStep.upstreamNormalPressurePsi, 7.0, EXACT_FORMULA_ABS_TOL, "Clamped Pn1");
    expectAbsErrorWithin(
      remoteStep.upstreamNormalPressurePsi,
      remoteStep.upstreamTotalPressurePsi - remoteStep.velocityPressurePsi,
      EXACT_FORMULA_ABS_TOL,
      "Clamped Pn1 = Pt1 - Pv1",
    );
  });
});

// ============================================================================
// GLD-13: Iterative Per-Segment Pipe Auto-Sizer (GM-33)
// ============================================================================

describe("GLD-13 — Iterative Per-Segment Pipe Auto-Sizer (Unlocked Velocity Limits & Locked Edge Preservation)", () => {
  it("upsizes unlocked 1-inch edges to meet 20/12/10 ft/s limits in <= 10 passes while keeping locked 2-inch edge intact", () => {
    const oh2MinHeadPressurePsi = (26.0 / 8.0) ** 2; // 10.5625 psi for OH2 (0.20 * 130 = 26 gpm, K=8.0)

    const input = buildTier2BaselineOh1Input({
      hazardClass: "OH2",
      kFactor: 8.0,
      pipeMaterialId: "BLACK_STEEL_SCH40",
      autoSizeUnlockedEdges: true,
      network: {
        kind: "graph",
        nodes: [
          // Branch 1: 4 heads
          {
            id: "H_1_1",
            kind: "SPRINKLER",
            xFt: 45.5,
            yFt: 0,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: oh2MinHeadPressurePsi,
          },
          {
            id: "H_1_2",
            kind: "SPRINKLER",
            xFt: 32.5,
            yFt: 0,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: 7,
          },
          {
            id: "H_1_3",
            kind: "SPRINKLER",
            xFt: 19.5,
            yFt: 0,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: 7,
          },
          {
            id: "H_1_4",
            kind: "SPRINKLER",
            xFt: 6.5,
            yFt: 0,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: 7,
          },
          { id: "J_1", kind: "JUNCTION", xFt: 0, yFt: 0, zFt: 30 },
          // Branch 2: 3 heads
          {
            id: "H_2_1",
            kind: "SPRINKLER",
            xFt: 32.5,
            yFt: 10,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: oh2MinHeadPressurePsi,
          },
          {
            id: "H_2_2",
            kind: "SPRINKLER",
            xFt: 19.5,
            yFt: 10,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: 7,
          },
          {
            id: "H_2_3",
            kind: "SPRINKLER",
            xFt: 6.5,
            yFt: 10,
            zFt: 30,
            kFactor: 8.0,
            minOperatingPressurePsi: 7,
          },
          { id: "J_2", kind: "JUNCTION", xFt: 0, yFt: 10, zFt: 30 },
          { id: "J_FM", kind: "JUNCTION", xFt: 0, yFt: 30, zFt: 30 },
          { id: "R_TOP", kind: "RISER_TOP", xFt: 0, yFt: 90, zFt: 30 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 90, zFt: 0 },
        ],
        edges: [
          // Intentionally undersized 1" unlocked branch edges
          {
            id: "E_BR_1_1",
            group: "BRANCH",
            fromNodeId: "H_1_1",
            toNodeId: "H_1_2",
            lengthFt: 13,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_1_2",
            group: "BRANCH",
            fromNodeId: "H_1_2",
            toNodeId: "H_1_3",
            lengthFt: 13,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_1_3",
            group: "BRANCH",
            fromNodeId: "H_1_3",
            toNodeId: "H_1_4",
            lengthFt: 13,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_1_4",
            group: "BRANCH",
            fromNodeId: "H_1_4",
            toNodeId: "J_1",
            lengthFt: 6.5,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_2_1",
            group: "BRANCH",
            fromNodeId: "H_2_1",
            toNodeId: "H_2_2",
            lengthFt: 13,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_2_2",
            group: "BRANCH",
            fromNodeId: "H_2_2",
            toNodeId: "H_2_3",
            lengthFt: 13,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          {
            id: "E_BR_2_3",
            group: "BRANCH",
            fromNodeId: "H_2_3",
            toNodeId: "J_2",
            lengthFt: 6.5,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          // Intentionally undersized 1" unlocked cross main
          {
            id: "E_CM_1",
            group: "CROSS_MAIN",
            fromNodeId: "J_1",
            toNodeId: "J_2",
            lengthFt: 10,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          // Locked 2" feed main segment (velocity > 10 ft/s, must remain untouched at 2")
          {
            id: "E_FM_LOCKED",
            group: "FEED_MAIN",
            fromNodeId: "J_2",
            toNodeId: "J_FM",
            lengthFt: 20,
            nominalIn: "2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: false,
            fittings: [],
          },
          // Unlocked 1" feed main segment
          {
            id: "E_FM_UNLOCKED",
            group: "FEED_MAIN",
            fromNodeId: "J_FM",
            toNodeId: "R_TOP",
            lengthFt: 60,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
          // Unlocked 1" riser
          {
            id: "E_RISER_1",
            group: "RISER",
            fromNodeId: "R_TOP",
            toNodeId: "R_BASE",
            lengthFt: 30,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: false,
            autoDetectFittings: false,
            fittings: [],
          },
        ],
      },
    });

    const res = solve(input);
    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();

    const payload = res.payload!;
    const summary = payload.autoSizerSummary;
    expect(summary).toBeDefined();
    expect(summary!.enabled).toBe(true);
    expect(summary!.converged).toBe(true);
    expect(summary!.iterations).toBeGreaterThanOrEqual(1);
    expect(summary!.iterations).toBeLessThanOrEqual(10);
    expect(summary!.resizedEdges.length).toBeGreaterThan(0);

    // Every unlocked edge must respect group velocity limits: BRANCH <= 20, CROSS_MAIN <= 12, FEED_MAIN/RISER <= 10 ft/s
    for (const step of payload.hydraulicSteps) {
      if (step.edgeId === "E_FM_LOCKED") {
        continue;
      }
      if (step.group === "BRANCH") {
        expect(step.velocityFtPerSec, `${step.edgeId} branch velocity <= 20 ft/s`).toBeLessThanOrEqual(20.0);
      } else if (step.group === "CROSS_MAIN") {
        expect(step.velocityFtPerSec, `${step.edgeId} cross main velocity <= 12 ft/s`).toBeLessThanOrEqual(
          12.0,
        );
      } else {
        expect(step.velocityFtPerSec, `${step.edgeId} feed/riser velocity <= 10 ft/s`).toBeLessThanOrEqual(
          10.0,
        );
      }
    }

    // Locked 2" edge must remain at 2" and NOT be resized
    const lockedStep = payload.hydraulicSteps.find((s) => s.edgeId === "E_FM_LOCKED");
    expect(lockedStep).toBeDefined();
    expect(lockedStep!.nominalIn).toBe("2");
    expect(summary!.resizedEdges.some((e) => e.edgeId === "E_FM_LOCKED")).toBe(false);
  });
});

// ============================================================================
// GLD-14: NFPA 14 / RA 9514 §10.2.6.6 Combined Standpipe Demand (GM-31)
// ============================================================================

describe("GLD-14 — NFPA 14 / RA 9514 §10.2.6.6 Combined Standpipe Demand", () => {
  it("(a) computes 2-standpipe Class I fully sprinklered high-rise demand (750 gpm @ > 100 + 0.433*60 psi) and clears Tier 1 warning", () => {
    const input = buildTier2BaselineOh1Input({
      network: {
        kind: "idealized-tree",
        highestSprinklerElevFt: 60.0,
        mainRunFt: 180.0,
        pipeGroupOverrides: {},
      },
      standpipe: {
        enabled: true,
        standpipeCount: 2,
        standpipeClass: "CLASS_I",
        fullySprinklered: true,
        topOutletResidualPsi: 100,
        standpipeRiserNominalIn: "4",
      },
    });

    const res = solve(input);
    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();

    const sp = res.payload!.standpipeDemand;
    expect(sp).toBeDefined();
    expect(sp!.standpipeCount).toBe(2);
    expect(sp!.standpipeClass).toBe("CLASS_I");
    expect(sp!.fullySprinklered).toBe(true);
    expect(sp!.totalStandpipeFlowGpm).toBe(750);
    expect(sp!.requiredTopOutletPressurePsi).toBe(100);
    expect(sp!.requiredBasePressurePsi).toBeGreaterThan(100 + 0.433 * 60);
    expect(sp!.governsOverSprinkler).toBe(true);

    // Tier 1 high-rise standpipe exclusion warning must NOT be emitted once standpipe is enabled
    expect(res.flags.some((f) => f.code === "WARN_STANDPIPE_NOT_INCLUDED_TIER1")).toBe(false);
    expect(res.payload!.equipment.ratedFlowGpm).toBeGreaterThanOrEqual(750);
  });

  it("(b) enforces 4-standpipe caps: 1,000 gpm (fully sprinklered) vs. 1,250 gpm additive (partially sprinklered)", () => {
    const resFullySprinklered = solve(
      buildTier2BaselineOh1Input({
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 60.0,
          mainRunFt: 180.0,
          pipeGroupOverrides: {},
        },
        standpipe: {
          enabled: true,
          standpipeCount: 4,
          standpipeClass: "CLASS_I",
          fullySprinklered: true,
          topOutletResidualPsi: 100,
          standpipeRiserNominalIn: "6",
        },
      }),
    );

    expect(resFullySprinklered.status).not.toBe("BLOCK");
    expect(resFullySprinklered.payload?.standpipeDemand).toBeDefined();
    expect(resFullySprinklered.payload!.standpipeDemand!.totalStandpipeFlowGpm).toBe(1000);
    expect(resFullySprinklered.payload!.equipment.ratedFlowGpm).toBeGreaterThanOrEqual(1000);

    const resPartiallySprinklered = solve(
      buildTier2BaselineOh1Input({
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 60.0,
          mainRunFt: 180.0,
          pipeGroupOverrides: {},
        },
        standpipe: {
          enabled: true,
          standpipeCount: 4,
          standpipeClass: "CLASS_I",
          fullySprinklered: false,
          topOutletResidualPsi: 100,
          standpipeRiserNominalIn: "6",
        },
      }),
    );

    expect(resPartiallySprinklered.status).not.toBe("BLOCK");
    const partPayload = resPartiallySprinklered.payload!;
    expect(partPayload.standpipeDemand).toBeDefined();
    expect(partPayload.standpipeDemand!.totalStandpipeFlowGpm).toBe(1250);
    expectAbsErrorWithin(
      partPayload.standpipeDemand!.combinedPumpFlowGpm,
      partPayload.demand.sprinklerFlowGpm + 1250,
      EXACT_FORMULA_ABS_TOL,
      "partially sprinklered additive combinedPumpFlowGpm",
    );
    expect(partPayload.equipment.ratedFlowGpm).toBeGreaterThanOrEqual(
      partPayload.demand.sprinklerFlowGpm + 1250,
    );

    // 5-standpipe partially sprinklered must also remain capped at 1,250 gpm
    const resFiveStandpipes = solve(
      buildTier2BaselineOh1Input({
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 60.0,
          mainRunFt: 180.0,
          pipeGroupOverrides: {},
        },
        standpipe: {
          enabled: true,
          standpipeCount: 5,
          standpipeClass: "CLASS_I",
          fullySprinklered: false,
          topOutletResidualPsi: 100,
          standpipeRiserNominalIn: "6",
        },
      }),
    );
    expect(resFiveStandpipes.status).not.toBe("BLOCK");
    expect(resFiveStandpipes.payload!.standpipeDemand!.totalStandpipeFlowGpm).toBe(1250);
  });
});

// ============================================================================
// GLD-15: Multi-Test Municipal Envelope, NPSHa vs. NPSHr & NFPA 22 Cistern
// ============================================================================

describe("GLD-15 — Multi-Test Municipal Lower Envelope, NPSHa vs. NPSHr & NFPA 22 Cistern L×W×H", () => {
  it("(a) governs by the weaker second municipal flow test and blocks invalid additional tests (Pr >= Ps)", () => {
    const res = solve(
      buildTier2BaselineOh1Input({
        supply: {
          mode: "MUNICIPAL",
          staticPressurePsi: 90.0,
          residualPressurePsi: 70.0,
          testFlowGpm: 1000.0,
          allowableLeakageGalPer10Min: 10.0,
          additionalFlowTests: [
            {
              staticPressurePsi: 65.0,
              residualPressurePsi: 45.0,
              testFlowGpm: 800.0,
            },
          ],
        },
      }),
    );

    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();

    const munEval = res.payload!.equipment.municipalEvaluation;
    expect(munEval).not.toBeNull();
    expect(munEval!.testCount).toBe(2);
    expect(munEval!.governingTestIndex).toBe(1);

    const expectedWeakerPsi = municipalSupplyPressureAtFlow(
      65.0,
      45.0,
      800.0,
      res.payload!.demand.tankDemandFlowGpm,
    );
    expectAbsErrorWithin(
      munEval!.availablePressureAtDemandPsi,
      expectedWeakerPsi,
      EXACT_FORMULA_ABS_TOL,
      "weaker second municipal test availablePressureAtDemandPsi",
    );

    // Invalid second test (Pr >= Ps) must return BLOCK_MUNICIPAL_PR_GTE_PS
    const resInvalidSecond = solve(
      buildTier2BaselineOh1Input({
        supply: {
          mode: "MUNICIPAL",
          staticPressurePsi: 90.0,
          residualPressurePsi: 70.0,
          testFlowGpm: 1000.0,
          allowableLeakageGalPer10Min: 10.0,
          additionalFlowTests: [
            {
              staticPressurePsi: 60.0,
              residualPressurePsi: 65.0,
              testFlowGpm: 500.0,
            },
          ],
        },
      }),
    );
    expect(resInvalidSecond.status).toBe("BLOCK");
    expect(resInvalidSecond.payload).toBeNull();
    expect(
      resInvalidSecond.flags.some((f) => f.code === "BLOCK_MUNICIPAL_PR_GTE_PS" && f.severity === "BLOCK"),
    ).toBe(true);
  });

  it("(b) evaluates exact NPSHa vs. NPSHr across flooded suction, cavitation WARN, and non-positive NPSHa BLOCK", () => {
    const floodedRes = solve(
      buildTier2BaselineOh1Input({
        suction: {
          suctionPipeLengthFt: 30,
          suctionNominalIn: "6",
          staticLiftFt: 6,
          vaporPressurePsi: 0.5,
          barometricPressurePsi: 14.7,
          tankFreeboardPct: 10,
          tankAspectRatio: 2.0,
          tankEffectiveDepthFt: 9.842519685,
        },
      }),
    );

    expect(() => AFSSResultSchema.parse(floodedRes)).not.toThrow();
    expect(floodedRes.status).not.toBe("BLOCK");
    expect(floodedRes.payload).not.toBeNull();

    const npshFlooded = floodedRes.payload!.npshEvaluation;
    expect(npshFlooded).toBeDefined();
    expect(npshFlooded!.suctionFrictionLossFt).toBeGreaterThan(0);
    const expectedFloodedNpshFt = (14.7 - 0.5) * 2.31 + 6 - npshFlooded!.suctionFrictionLossFt;
    expectAbsErrorWithin(
      npshFlooded!.npshAvailableFt,
      expectedFloodedNpshFt,
      EXACT_FORMULA_ABS_TOL,
      "flooded npshAvailableFt",
    );
    expect(npshFlooded!.cavitationRisk).toBe(false);

    // High suction lift (-20 ft) triggers cavitationRisk === true + WARN_NPSH_CAVITATION_RISK
    const cavitationRes = solve(
      buildTier2BaselineOh1Input({
        suction: {
          suctionPipeLengthFt: 30,
          suctionNominalIn: "6",
          staticLiftFt: -20,
          vaporPressurePsi: 0.5,
          barometricPressurePsi: 14.7,
          tankFreeboardPct: 10,
          tankAspectRatio: 2.0,
          tankEffectiveDepthFt: 9.842519685,
        },
      }),
    );
    expect(cavitationRes.status).toBe("WARN");
    expect(cavitationRes.payload?.npshEvaluation).toBeDefined();
    expect(cavitationRes.payload!.npshEvaluation!.cavitationRisk).toBe(true);
    expect(cavitationRes.flags.some((f) => f.code === "WARN_NPSH_CAVITATION_RISK")).toBe(true);

    // Extreme suction lift (-29 ft) + long small suction pipe (200 ft of 4") forces NPSHa <= 0 -> BLOCK_NPSH_NON_POSITIVE
    const nonPositiveRes = solve(
      buildTier2BaselineOh1Input({
        suction: {
          suctionPipeLengthFt: 200,
          suctionNominalIn: "4",
          staticLiftFt: -29,
          vaporPressurePsi: 0.5,
          barometricPressurePsi: 14.7,
          tankFreeboardPct: 10,
          tankAspectRatio: 2.0,
          tankEffectiveDepthFt: 9.842519685,
        },
      }),
    );
    expect(nonPositiveRes.status).toBe("BLOCK");
    expect(nonPositiveRes.payload).toBeNull();
    expect(
      nonPositiveRes.flags.some((f) => f.code === "BLOCK_NPSH_NON_POSITIVE" && f.severity === "BLOCK"),
    ).toBe(true);
  });

  it("(c) dimensions NFPA 22 rectangular cistern with exact L/W=2.0, volume, freeboard, dead zone, and vortex plate", () => {
    const res = solve(
      buildTier2BaselineOh1Input({
        suction: {
          suctionPipeLengthFt: 30,
          suctionNominalIn: "6",
          staticLiftFt: 6,
          vaporPressurePsi: 0.5,
          barometricPressurePsi: 14.7,
          tankFreeboardPct: 10,
          tankAspectRatio: 2.0,
          tankEffectiveDepthFt: 9.842519685,
        },
      }),
    );

    expect(res.status).not.toBe("BLOCK");
    const cistern = res.payload!.cisternDimensions;
    expect(cistern).toBeDefined();

    expectAbsErrorWithin(cistern!.lengthFt / cistern!.widthFt, 2.0, 1e-6, "cistern L / W === 2.0");
    expectAbsErrorWithin(
      cistern!.lengthFt * cistern!.widthFt * cistern!.effectiveDepthFt * 7.48051948,
      cistern!.effectiveVolumeGal,
      0.1,
      "cistern L*W*Heff*7.48051948 === effectiveVolumeGal",
    );
    expectAbsErrorWithin(
      cistern!.effectiveVolumeGal,
      res.payload!.equipment.tankEffectiveVolumeGal,
      0.1,
      "cistern effectiveVolumeGal matches equipment.tankEffectiveVolumeGal",
    );

    const expectedFreeboardFt = Math.max(0.1 * cistern!.effectiveDepthFt, 1.0);
    expectAbsErrorWithin(cistern!.freeboardFt, expectedFreeboardFt, 1e-6, "cistern freeboardFt");
    expectAbsErrorWithin(cistern!.deadZoneFt, 1.0, 1e-6, "cistern deadZoneFt === 1.0");
    expectAbsErrorWithin(
      cistern!.totalDepthFt,
      cistern!.effectiveDepthFt + cistern!.freeboardFt + cistern!.deadZoneFt,
      1e-6,
      "cistern totalDepthFt",
    );
    expect(cistern!.vortexPlateMinWidthIn).toBeGreaterThanOrEqual(12.0);
  });
});

// ============================================================================
// GLD-16: Extended Coverage (EC) & Residential Sprinkler Curves (GM-35)
// ============================================================================

describe("GLD-16 — Extended Coverage (20×20 ft, 5-Head Min) & Residential (4-Head Compartment) Curves", () => {
  it("(a) solves Extended Coverage OH1 at 20×20 ft (K=11.2) with 400 ft² coverage, 5-head minimum, and q1 >= 60 gpm", () => {
    const res = solve(
      buildTier2BaselineOh1Input({
        sprinklerCurveMode: "EXTENDED_COVERAGE",
        hazardClass: "OH1",
        kFactor: 11.2,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 45.0,
          mainRunFt: 180.0,
          spacingAlongBranchFt: 20.0,
          spacingBetweenBranchesFt: 20.0,
          pipeGroupOverrides: {},
        },
      }),
    );

    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_SPACING_EXCEEDS_NFPA13_MAX")).toBe(false);

    const ra = res.payload!.remoteArea;
    expect(ra.coveragePerHeadFt2).toBe(400);
    expect(ra.totalOperatingHeadsN).toBe(5);
    expect(ra.remoteHeadFlowGpm).toBeGreaterThanOrEqual(60.0);
  });

  it("(b) blocks Extended Coverage on Extra Hazard (EH1) with BLOCK_EC_UNSUPPORTED_HAZARD", () => {
    const res = solve(
      buildTier2BaselineOh1Input({
        sprinklerCurveMode: "EXTENDED_COVERAGE",
        hazardClass: "EH1",
        kFactor: 11.2,
      }),
    );

    expect(res.status).toBe("BLOCK");
    expect(res.payload).toBeNull();
    expect(res.flags.some((f) => f.code === "BLOCK_EC_UNSUPPORTED_HAZARD" && f.severity === "BLOCK")).toBe(
      true,
    );
  });

  it("(c) solves Residential wet LH (4-head compartment, 16×16 ft) and blocks dry-pipe Residential", () => {
    const res = solve(
      buildTier2BaselineOh1Input({
        sprinklerCurveMode: "RESIDENTIAL",
        hazardClass: "LH",
        systemType: "wet",
        residentialCompartmentHeads: 4,
        kFactor: 5.6,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 30.0,
          mainRunFt: 120.0,
          spacingAlongBranchFt: 16.0,
          spacingBetweenBranchesFt: 16.0,
          pipeGroupOverrides: {},
        },
      }),
    );

    expect(() => AFSSResultSchema.parse(res)).not.toThrow();
    expect(res.status).not.toBe("BLOCK");
    expect(res.payload).not.toBeNull();

    expect(res.payload!.remoteArea.totalOperatingHeadsN).toBe(4);
    expectAbsErrorWithin(
      res.payload!.remoteArea.remoteHeadFlowGpm,
      25.6,
      EXACT_FORMULA_ABS_TOL,
      "Residential remoteHeadFlowGpm = 0.10 * 256 = 25.6 gpm",
    );
    expect(res.payload!.demand.totalHoseGpm).toBe(100);
    expect(res.payload!.demand.durationMinutes).toBe(30);

    // Dry-pipe Residential must return BLOCK_RESIDENTIAL_REQUIRES_WET_LH
    const resDry = solve(
      buildTier2BaselineOh1Input({
        sprinklerCurveMode: "RESIDENTIAL",
        hazardClass: "LH",
        systemType: "dry",
        residentialCompartmentHeads: 4,
        kFactor: 5.6,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 30.0,
          mainRunFt: 120.0,
          spacingAlongBranchFt: 16.0,
          spacingBetweenBranchesFt: 16.0,
          pipeGroupOverrides: {},
        },
      }),
    );

    expect(resDry.status).toBe("BLOCK");
    expect(resDry.payload).toBeNull();
    expect(
      resDry.flags.some((f) => f.code === "BLOCK_RESIDENTIAL_REQUIRES_WET_LH" && f.severity === "BLOCK"),
    ).toBe(true);
  });
});

describe("GLD-33: Water Preset Residual Antifreeze Volume & Rounded Block Message (GM-50)", () => {
  it("does not block WATER fluidType with leftover antifreezeVolumeGal and rounds Darcy block volume to 1 decimal", () => {
    const waterLeftover = solve(
      buildTier2BaselineOh1Input({
        frictionModel: "hazen-williams",
        fluid: {
          presetId: "WATER_68F",
          fluidType: "WATER",
          densityLbPerFt3: 62.4,
          dynamicViscosityCp: 1.0,
          antifreezeVolumeGal: 52.83441047,
        },
      }),
    );
    expect(waterLeftover.status).not.toBe("BLOCK");
    expect(waterLeftover.flags.some((f) => f.code === "BLOCK_ANTIFREEZE_REQUIRES_DARCY")).toBe(false);

    const glycolBlocked = solve(
      buildTier2BaselineOh1Input({
        frictionModel: "hazen-williams",
        fluid: {
          presetId: "PROPYLENE_GLYCOL_38PCT_20F",
          fluidType: "PROPYLENE_GLYCOL",
          densityLbPerFt3: 64.9,
          dynamicViscosityCp: 35.0,
          antifreezeVolumeGal: 52.83441047,
        },
      }),
    );
    expect(glycolBlocked.status).toBe("BLOCK");
    const flag = glycolBlocked.flags.find((f) => f.code === "BLOCK_ANTIFREEZE_REQUIRES_DARCY");
    expect(flag).toBeDefined();
    expect(flag!.message).toContain("52.8 gal");
    expect(flag!.message).not.toContain("52.8344");
  });
});
