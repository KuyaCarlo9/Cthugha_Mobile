import type {
  AFSSResult,
  HazardClass,
  Nfpa20NominalPipeSize,
  NominalPipeSize,
  PipeScheduleRow,
  ProjectInput,
} from "../schema/afss.schema";
import {
  getVelocityStatus,
  pipeVelocityFtPerSec,
  resolveActualIdIn,
  seedBranchNominalIn,
  seedMainNominalIn,
  sprinklerDischargeFlowGpm,
  type TreeHydraulicsResult,
} from "./hydraulics";
import {
  computeNfpa22CisternDimensions,
  evaluatePumpSuctionNpsh,
  type CisternDimensionsResult,
  type NpshEvaluationResult,
} from "./npshAndTank";
import {
  type ChurnReliefResult,
  evaluateChurnRelief,
  evaluateHighRisePrvZones,
  evaluateMultiPumpAndDrivers,
  type MultiPumpResult,
  type PrvZoneEntry,
} from "./multiPumpAndPrv";
import { computeCombinedStandpipeDemand, type StandpipeDemandPayload } from "./standpipe";
import { evaluateHighPiledStorage, type StorageDemandResult } from "./storage";

// ============================================================================
// NFPA 20 (2022) §4.10.1 & Table 4.22(a) Standard Rated Capacities & Pipe Sizes
// ============================================================================

export interface Nfpa20PumpTableRow {
  ratedFlowGpm: number;
  minSuctionNominalIn: Nfpa20NominalPipeSize;
  minDischargeNominalIn: Nfpa20NominalPipeSize;
}

export const NFPA20_STANDARD_PUMPS: readonly Nfpa20PumpTableRow[] = [
  { ratedFlowGpm: 25, minSuctionNominalIn: "1", minDischargeNominalIn: "1" },
  { ratedFlowGpm: 50, minSuctionNominalIn: "1-1/2", minDischargeNominalIn: "1-1/4" },
  { ratedFlowGpm: 100, minSuctionNominalIn: "2", minDischargeNominalIn: "2" },
  { ratedFlowGpm: 150, minSuctionNominalIn: "2-1/2", minDischargeNominalIn: "2-1/2" },
  { ratedFlowGpm: 200, minSuctionNominalIn: "3", minDischargeNominalIn: "3" },
  { ratedFlowGpm: 250, minSuctionNominalIn: "3-1/2", minDischargeNominalIn: "3" },
  { ratedFlowGpm: 300, minSuctionNominalIn: "4", minDischargeNominalIn: "4" },
  { ratedFlowGpm: 400, minSuctionNominalIn: "4", minDischargeNominalIn: "4" },
  { ratedFlowGpm: 450, minSuctionNominalIn: "4", minDischargeNominalIn: "4" },
  { ratedFlowGpm: 500, minSuctionNominalIn: "5", minDischargeNominalIn: "5" },
  { ratedFlowGpm: 750, minSuctionNominalIn: "6", minDischargeNominalIn: "6" },
  { ratedFlowGpm: 1000, minSuctionNominalIn: "8", minDischargeNominalIn: "6" },
  { ratedFlowGpm: 1250, minSuctionNominalIn: "8", minDischargeNominalIn: "8" },
  { ratedFlowGpm: 1500, minSuctionNominalIn: "8", minDischargeNominalIn: "8" },
  { ratedFlowGpm: 2000, minSuctionNominalIn: "10", minDischargeNominalIn: "10" },
  { ratedFlowGpm: 2500, minSuctionNominalIn: "10", minDischargeNominalIn: "10" },
  { ratedFlowGpm: 3000, minSuctionNominalIn: "12", minDischargeNominalIn: "12" },
  { ratedFlowGpm: 3500, minSuctionNominalIn: "14", minDischargeNominalIn: "12" },
  { ratedFlowGpm: 4000, minSuctionNominalIn: "14", minDischargeNominalIn: "12" },
  { ratedFlowGpm: 4500, minSuctionNominalIn: "16", minDischargeNominalIn: "14" },
  { ratedFlowGpm: 5000, minSuctionNominalIn: "16", minDischargeNominalIn: "14" },
];

// Schedule 40 actual IDs for NFPA 20 suction/discharge pipe velocity checks (including 3-1/2", 5", 12", 14", 16")
const NFPA20_SCH40_ACTUAL_ID_IN: Record<Nfpa20NominalPipeSize, number> = {
  "1": 1.049,
  "1-1/4": 1.38,
  "1-1/2": 1.61,
  "2": 2.067,
  "2-1/2": 2.469,
  "3": 3.068,
  "3-1/2": 3.548,
  "4": 4.026,
  "5": 5.047,
  "6": 6.065,
  "8": 7.981,
  "10": 10.02,
  "12": 11.938,
  "14": 13.124,
  "16": 15.0,
};

const NFPA20_NOMINAL_SIZE_ORDER: readonly Nfpa20NominalPipeSize[] = [
  "1",
  "1-1/4",
  "1-1/2",
  "2",
  "2-1/2",
  "3",
  "3-1/2",
  "4",
  "5",
  "6",
  "8",
  "10",
  "12",
  "14",
  "16",
];

function resolveCompliantSuctionNominalIn(
  tableMinNominalIn: Nfpa20NominalPipeSize,
  overload150FlowGpm: number,
): Nfpa20NominalPipeSize {
  const startIdx = Math.max(0, NFPA20_NOMINAL_SIZE_ORDER.indexOf(tableMinNominalIn));
  for (let i = startIdx; i < NFPA20_NOMINAL_SIZE_ORDER.length; i++) {
    const candidate = NFPA20_NOMINAL_SIZE_ORDER[i];
    const idIn = NFPA20_SCH40_ACTUAL_ID_IN[candidate];
    if (pipeVelocityFtPerSec(overload150FlowGpm, idIn) <= 15.0) {
      return candidate;
    }
  }
  return NFPA20_NOMINAL_SIZE_ORDER[NFPA20_NOMINAL_SIZE_ORDER.length - 1];
}

const DEFAULT_TOTAL_HOSE_GPM: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 100,
  OH1: 250,
  OH2: 250,
  EH1: 500,
  EH2: 500,
};

const DEFAULT_DURATION_UPPER_BOUND_MIN: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 30,
  OH1: 90,
  OH2: 90,
  EH1: 120,
  EH2: 120,
};

const OVERLOAD_CURVE_EXPONENT = Math.log(2.75) / Math.log(1.5); // ~2.494954502044226

// ============================================================================
// 1. Pure Closed-Form Municipal Water Supply Curve (§4.2 Stage 4.2, §4.6.1)
// ============================================================================

/**
 * Municipal water supply available pressure at targetFlowGpm using N^1.85 curve:
 * P_supply(Q) = P_S - (P_S - P_R) * (Q / Q_F)^1.85
 */
export function municipalSupplyPressureAtFlow(
  staticPsi: number,
  residualPsi: number,
  testFlowGpm: number,
  targetFlowGpm: number,
): number {
  if (targetFlowGpm <= 0) {
    return staticPsi;
  }
  return staticPsi - (staticPsi - residualPsi) * (targetFlowGpm / testFlowGpm) ** 1.85;
}

export interface MunicipalFlowTestPoint {
  staticPressurePsi: number;
  residualPressurePsi: number;
  testFlowGpm: number;
}

/**
 * Evaluates conservative lower envelope across multiple municipal hydrant flow tests (GM-34):
 * P_avail(Q) = min_i [ P_{S,i} - (P_{S,i} - P_{R,i}) * (Q / Q_{F,i})^1.85 ]
 */
export function evaluateMunicipalLowerEnvelopeAtFlow(
  tests: readonly MunicipalFlowTestPoint[],
  targetFlowGpm: number,
): { availablePressurePsi: number; governingTestIndex: number } {
  let minPsi = Number.POSITIVE_INFINITY;
  let governingTestIndex = 0;

  for (let i = 0; i < tests.length; i++) {
    const t = tests[i];
    const p = municipalSupplyPressureAtFlow(
      t.staticPressurePsi,
      t.residualPressurePsi,
      t.testFlowGpm,
      targetFlowGpm,
    );
    if (p < minPsi) {
      minPsi = p;
      governingTestIndex = i;
    }
  }

  return {
    availablePressurePsi: Number.isFinite(minPsi) ? minPsi : 0,
    governingTestIndex,
  };
}

/**
 * Evaluates generic NFPA 20 continuous C^0 fire pump total discharge pressure curve at flow Q.
 */
export function evaluateFirePumpTotalPressureAtFlow(
  flowGpm: number,
  ratedFlowGpm: number,
  ratedNetPressurePsi: number,
  suctionPressurePsi: number,
): number {
  if (ratedFlowGpm <= 0 || ratedNetPressurePsi <= 0) {
    return suctionPressurePsi;
  }
  if (flowGpm <= 0) {
    return suctionPressurePsi + 1.2 * ratedNetPressurePsi;
  }
  const ratio = flowGpm / ratedFlowGpm;
  if (ratio <= 1.0) {
    return suctionPressurePsi + ratedNetPressurePsi * (1.2 - 0.2 * ratio ** 1.85);
  }
  return suctionPressurePsi + ratedNetPressurePsi * (1.2 - 0.2 * ratio ** OVERLOAD_CURVE_EXPONENT);
}

// ============================================================================
// 2. Stage 4 Equipment Sizer & Supply/Demand Curve Generator
// ============================================================================

export type DemandPayload = NonNullable<AFSSResult["payload"]>["demand"];
export type EquipmentPayload = NonNullable<AFSSResult["payload"]>["equipment"];
export type CurvesPayload = NonNullable<AFSSResult["payload"]>["curves"];

export interface SizeEquipmentResult {
  demand: DemandPayload;
  equipment: EquipmentPayload;
  curves: CurvesPayload;
  pipeSchedule: PipeScheduleRow[];
  standpipeDemand?: StandpipeDemandPayload;
  npshEvaluation?: NpshEvaluationResult;
  cisternDimensions?: CisternDimensionsResult;
  storageDemand?: StorageDemandResult;
  multiPumpSummary?: MultiPumpResult["summary"];
  driverSizing?: MultiPumpResult["driverSizing"];
  churnReliefSummary?: ChurnReliefResult;
  prvZoneSchedule?: PrvZoneEntry[];
}

function buildPipeSchedule(
  input: ProjectInput,
  hydraulics: TreeHydraulicsResult,
  pumpRow: Nfpa20PumpTableRow,
  recommendedSuctionNominalIn: Nfpa20NominalPipeSize,
  firePumpRequired: boolean,
  overload150FlowGpm: number,
  suctionVelocityAt150PctFtPerSec: number,
): PipeScheduleRow[] {
  const rows: PipeScheduleRow[] = [];
  const cautionV = input.heuristics.velocityCautionFtPerSec;
  const criticalV = input.heuristics.velocityCriticalFtPerSec;
  const overrides = input.network.kind === "idealized-tree" ? (input.network.pipeGroupOverrides ?? {}) : {};

  // 1. Branch line rows (worst-case / starter segment of remote branch line)
  const branchSteps = hydraulics.hydraulicSteps.filter((s) => s.group === "BRANCH");
  if (branchSteps.length > 0) {
    // Include each distinct branch segment or controlling branch segments
    let maxBranchStep = branchSteps[branchSteps.length - 1];
    for (const s of branchSteps) {
      if (s.velocityFtPerSec > maxBranchStep.velocityFtPerSec) {
        maxBranchStep = s;
      }
    }
    const recBranchNom = seedBranchNominalIn(
      branchSteps.length,
      input.hazardClass,
      input.pipeMaterialId,
      maxBranchStep.cumulativeFlowGpm,
      undefined,
    );
    rows.push({
      group: "BRANCH",
      segmentLabel: `Remote Branch Line (${maxBranchStep.fromNodeId} -> ${maxBranchStep.toNodeId})`,
      recommendedNominalIn: recBranchNom,
      actualNominalIn: maxBranchStep.nominalIn,
      isOverridden: Boolean(overrides.branchNominalIn),
      designFlowGpm: maxBranchStep.cumulativeFlowGpm,
      velocityFtPerSec: maxBranchStep.velocityFtPerSec,
      limitFtPerSec: cautionV,
      status: getVelocityStatus(maxBranchStep.velocityFtPerSec, cautionV, criticalV),
    });
  }

  // 2. Cross Main row
  const cmSteps = hydraulics.hydraulicSteps.filter((s) => s.group === "CROSS_MAIN");
  const maxCmFlow =
    cmSteps.length > 0 ? Math.max(...cmSteps.map((s) => s.cumulativeFlowGpm)) : hydraulics.sprinklerFlowGpm;
  const cmActualId = resolveActualIdIn(input.pipeMaterialId, hydraulics.actualCrossMainNominalIn);
  const cmVel =
    cmSteps.length > 0
      ? Math.max(...cmSteps.map((s) => s.velocityFtPerSec))
      : pipeVelocityFtPerSec(maxCmFlow, cmActualId);

  rows.push({
    group: "CROSS_MAIN",
    segmentLabel: "Cross Main",
    recommendedNominalIn: hydraulics.recommendedCrossMainNominalIn,
    actualNominalIn: hydraulics.actualCrossMainNominalIn,
    isOverridden: Boolean(overrides.crossMainNominalIn),
    designFlowGpm: maxCmFlow,
    velocityFtPerSec: cmVel,
    limitFtPerSec: 12.0,
    status: getVelocityStatus(cmVel, cautionV, criticalV),
  });

  // 3. Feed Main row
  const fmStep = hydraulics.hydraulicSteps.find((s) => s.group === "FEED_MAIN");
  const fmActualId = resolveActualIdIn(input.pipeMaterialId, hydraulics.actualFeedMainNominalIn);
  const fmVel = fmStep
    ? fmStep.velocityFtPerSec
    : pipeVelocityFtPerSec(hydraulics.sprinklerFlowGpm, fmActualId);

  rows.push({
    group: "FEED_MAIN",
    segmentLabel: "Feed Main",
    recommendedNominalIn: hydraulics.recommendedFeedMainNominalIn,
    actualNominalIn: hydraulics.actualFeedMainNominalIn,
    isOverridden: Boolean(overrides.feedMainNominalIn),
    designFlowGpm: hydraulics.sprinklerFlowGpm,
    velocityFtPerSec: fmVel,
    limitFtPerSec: 10.0,
    status: getVelocityStatus(fmVel, cautionV, criticalV),
  });

  // 4. System Riser row
  const riserStep = hydraulics.hydraulicSteps.find((s) => s.group === "RISER");
  const riserActualId = resolveActualIdIn(input.pipeMaterialId, hydraulics.actualRiserNominalIn);
  const riserVel = riserStep
    ? riserStep.velocityFtPerSec
    : pipeVelocityFtPerSec(hydraulics.sprinklerFlowGpm, riserActualId);

  rows.push({
    group: "RISER",
    segmentLabel: "Vertical System Riser",
    recommendedNominalIn: hydraulics.recommendedRiserNominalIn,
    actualNominalIn: hydraulics.actualRiserNominalIn,
    isOverridden: Boolean(overrides.riserNominalIn),
    designFlowGpm: hydraulics.sprinklerFlowGpm,
    velocityFtPerSec: riserVel,
    limitFtPerSec: 10.0,
    status: getVelocityStatus(riserVel, cautionV, criticalV),
  });

  // 5. Pump Suction & Discharge rows (NFPA 20 Table 4.22(a) & §4.16.3.2)
  if (firePumpRequired) {
    const actualSuctionNom = input.suction?.suctionNominalIn ?? recommendedSuctionNominalIn;
    const dischargeId = NFPA20_SCH40_ACTUAL_ID_IN[pumpRow.minDischargeNominalIn];
    const dischargeVel = pipeVelocityFtPerSec(pumpRow.ratedFlowGpm, dischargeId);

    rows.push({
      group: "PUMP_SUCTION",
      segmentLabel: "Fire Pump Suction (@ 150% Rated Flow)",
      recommendedNominalIn: recommendedSuctionNominalIn,
      actualNominalIn: actualSuctionNom,
      isOverridden: Boolean(
        input.suction?.suctionNominalIn && input.suction.suctionNominalIn !== recommendedSuctionNominalIn,
      ),
      designFlowGpm: overload150FlowGpm,
      velocityFtPerSec: suctionVelocityAt150PctFtPerSec,
      limitFtPerSec: 15.0,
      status: suctionVelocityAt150PctFtPerSec > 15.0 ? "WARN_SUCTION_15" : "OK",
    });

    rows.push({
      group: "PUMP_DISCHARGE",
      segmentLabel: "Fire Pump Discharge (@ 100% Rated Flow)",
      recommendedNominalIn: pumpRow.minDischargeNominalIn,
      actualNominalIn: pumpRow.minDischargeNominalIn,
      isOverridden: false,
      designFlowGpm: pumpRow.ratedFlowGpm,
      velocityFtPerSec: dischargeVel,
      limitFtPerSec: cautionV,
      status: getVelocityStatus(dischargeVel, cautionV, criticalV),
    });
  }

  return rows;
}

/**
 * Stage 4: System Demand, Municipal Supply Curve & Equipment Sizing (§4.2 Stage 4).
 * Accepts either `(input, hydraulics)` or `({ input, hydraulics })`.
 */
export function sizeEquipmentAndCurves(
  inputOrParams:
    | ProjectInput
    | {
        input: ProjectInput;
        hydraulics: TreeHydraulicsResult;
      },
  maybeHydraulics?: TreeHydraulicsResult,
): SizeEquipmentResult {
  const input: ProjectInput =
    "schemaVersion" in inputOrParams && "hazardClass" in inputOrParams ? inputOrParams : inputOrParams.input;
  const hydraulics: TreeHydraulicsResult =
    "schemaVersion" in inputOrParams && "hazardClass" in inputOrParams
      ? maybeHydraulics!
      : inputOrParams.hydraulics;

  const haz: Exclude<HazardClass, "STORAGE_OVER_12FT"> =
    input.hazardClass === "STORAGE_OVER_12FT" ? "OH1" : input.hazardClass;

  const storageDemand = evaluateHighPiledStorage(input);

  // 1. Inside / Outside Hose Split & Total Water Demand Accounting (GM-08, GM-35, GM-44)
  const isResidential = input.sprinklerCurveMode === "RESIDENTIAL";
  const defaultHose = storageDemand
    ? storageDemand.hoseAllowanceGpm
    : isResidential
      ? 100
      : DEFAULT_TOTAL_HOSE_GPM[haz];
  const totalHoseGpm = input.totalHoseAllowanceGpmOverride ?? defaultHose;
  const insideHoseGpm = Math.min(input.insideHoseAllowanceGpm, totalHoseGpm);
  const outsideHoseGpm = Math.max(0, totalHoseGpm - insideHoseGpm);

  const sprinklerFlowGpm = hydraulics.sprinklerFlowGpm;
  const riserBaseFlowGpm = sprinklerFlowGpm + insideHoseGpm;
  const basePumpDemandFlowGpm =
    sprinklerFlowGpm + insideHoseGpm + (input.pumpFeedsOutsideHose ? outsideHoseGpm : 0);
  const baseTankDemandFlowGpm = sprinklerFlowGpm + totalHoseGpm;

  const baseSystemDemandPressurePsi = hydraulics.systemDemandPressurePsi;
  const staticElevationLossPsi = hydraulics.staticElevationLossPsi;
  const riserValveAllowancePsi = hydraulics.riserValveAllowancePsi;

  // Duration (GM-06, GM-35, GM-44): default upper bound (LH: 30, OH: 90, EH: 120; Residential: 30; Storage: Ch. 21-23)
  const defaultDuration = storageDemand
    ? storageDemand.durationMinutes
    : isResidential
      ? 30
      : DEFAULT_DURATION_UPPER_BOUND_MIN[haz];
  const sprinklerDurationMinutes = input.durationMinutesOverride ?? defaultDuration;

  // 1b. NFPA 14 / RA 9514 §10.2.6.6 Combined Standpipe Demand (GM-31)
  const highestSprinklerElevFt =
    input.network.kind === "idealized-tree"
      ? input.network.highestSprinklerElevFt
      : Math.max(0, ...input.network.nodes.map((n) => n.zFt));

  const standpipeResult = computeCombinedStandpipeDemand({
    input,
    sprinklerFlowGpm,
    totalHoseGpm,
    pumpSprinklerDemandFlowGpm: basePumpDemandFlowGpm,
    sprinklerDemandPressurePsi: baseSystemDemandPressurePsi,
    highestSprinklerElevFt,
    sprinklerDurationMinutes,
    cFactor: hydraulics.cFactorUsed,
  });

  let pumpDemandFlowGpm = basePumpDemandFlowGpm;
  let tankDemandFlowGpm = baseTankDemandFlowGpm;
  let systemDemandPressurePsi = baseSystemDemandPressurePsi;
  let durationMinutes = sprinklerDurationMinutes;
  let standpipeDemand: StandpipeDemandPayload | undefined;

  if (standpipeResult) {
    const { combinedTankFlowGpm, ...standpipePayload } = standpipeResult;
    pumpDemandFlowGpm = standpipeResult.combinedPumpFlowGpm;
    tankDemandFlowGpm = combinedTankFlowGpm;
    systemDemandPressurePsi = standpipeResult.combinedDemandPressurePsi;
    durationMinutes = standpipeResult.durationMinutes;
    standpipeDemand = standpipePayload;
  }

  // 2. Safety Margin P_margin (GM-09)
  const safetyMarginPsi =
    input.heuristics.safetyMarginMode === "AUTO_MAX_10PSI_10PCT"
      ? Math.max(10.0, 0.1 * systemDemandPressurePsi)
      : input.heuristics.customSafetyMarginPsi;

  // 3. Multi-Test Municipal Lower Envelope Evaluation (GM-19, GM-34)
  let municipalEvaluation: EquipmentPayload["municipalEvaluation"] = null;
  let municipalTests: MunicipalFlowTestPoint[] = [];
  let firePumpRequired = true;
  let isBoosterOnMunicipal = false;
  let minSuctionPressurePsi = input.supply.mode === "PUMP_AND_TANK" ? input.supply.minSuctionPressurePsi : 0;
  let staticSuctionPressureForJockeyPsi = minSuctionPressurePsi;

  if (input.supply.mode === "MUNICIPAL") {
    municipalTests = [
      {
        staticPressurePsi: input.supply.staticPressurePsi,
        residualPressurePsi: input.supply.residualPressurePsi,
        testFlowGpm: input.supply.testFlowGpm,
      },
      ...(input.supply.additionalFlowTests ?? []),
    ];

    const envelopeAtDemand = evaluateMunicipalLowerEnvelopeAtFlow(municipalTests, tankDemandFlowGpm);
    const availablePressureAtDemandPsi = envelopeAtDemand.availablePressurePsi;
    const cushionPsi = availablePressureAtDemandPsi - systemDemandPressurePsi;
    const passesWithMargin = cushionPsi >= safetyMarginPsi && availablePressureAtDemandPsi >= 20.0;

    municipalEvaluation = {
      availablePressureAtDemandPsi,
      cushionPsi,
      passesWithMargin,
      testCount: municipalTests.length,
      governingTestIndex: envelopeAtDemand.governingTestIndex,
    };

    if (passesWithMargin) {
      firePumpRequired = false;
      isBoosterOnMunicipal = false;
      minSuctionPressurePsi = availablePressureAtDemandPsi;
      staticSuctionPressureForJockeyPsi = Math.min(...municipalTests.map((t) => t.staticPressurePsi));
    } else {
      firePumpRequired = true;
      isBoosterOnMunicipal = true;
      minSuctionPressurePsi = Math.max(0, availablePressureAtDemandPsi);
      staticSuctionPressureForJockeyPsi = Math.max(...municipalTests.map((t) => t.staticPressurePsi));
    }
  }

  // 4. NFPA 20 Fire Pump Selection & Parallel Multi-Pump Staging (GM-09, ERR-03, GM-45)
  const isMultiPump = input.multiPumpConfig?.enabled === true;
  const dutyCount = isMultiPump ? input.multiPumpConfig!.dutyPumpCount : 1;
  const targetPerPumpFlowGpm = pumpDemandFlowGpm / dutyCount;
  const selectedPumpRow =
    NFPA20_STANDARD_PUMPS.find((row) => row.ratedFlowGpm >= targetPerPumpFlowGpm) ??
    NFPA20_STANDARD_PUMPS[NFPA20_STANDARD_PUMPS.length - 1];

  let ratedFlowGpm = 0;
  let ratedNetPressurePsi = 0;
  let churnNetPressurePsi = 0;
  let churnTotalDischargePressurePsi =
    input.supply.mode === "MUNICIPAL" ? Math.max(...municipalTests.map((t) => t.staticPressurePsi)) : 0;
  let overload150FlowGpm = 0;
  let overload150NetPressurePsi = 0;
  let suctionVelocityAt150PctFtPerSec = 0;
  let recommendedSuctionNominalIn: Nfpa20NominalPipeSize = selectedPumpRow.minSuctionNominalIn;

  if (firePumpRequired) {
    ratedFlowGpm = selectedPumpRow.ratedFlowGpm * dutyCount;
    const netRequiredPsi = Math.max(0, systemDemandPressurePsi + safetyMarginPsi - minSuctionPressurePsi);
    ratedNetPressurePsi = Math.max(40.0, Math.ceil(netRequiredPsi / 5.0) * 5.0);
    churnNetPressurePsi = 1.2 * ratedNetPressurePsi;
    const boosterStaticSuctionPsi = isBoosterOnMunicipal
      ? Math.max(...municipalTests.map((t) => t.staticPressurePsi))
      : minSuctionPressurePsi;
    churnTotalDischargePressurePsi = churnNetPressurePsi + boosterStaticSuctionPsi;
    overload150FlowGpm = 1.5 * ratedFlowGpm;
    overload150NetPressurePsi = 0.65 * ratedNetPressurePsi;

    const perPumpOverloadFlow = 1.5 * selectedPumpRow.ratedFlowGpm;
    recommendedSuctionNominalIn = resolveCompliantSuctionNominalIn(
      selectedPumpRow.minSuctionNominalIn,
      perPumpOverloadFlow,
    );
    const suctionNominalToUse = input.suction?.suctionNominalIn ?? recommendedSuctionNominalIn;
    const suctionActualIdIn = NFPA20_SCH40_ACTUAL_ID_IN[suctionNominalToUse];
    suctionVelocityAt150PctFtPerSec = pipeVelocityFtPerSec(perPumpOverloadFlow, suctionActualIdIn);
  }

  const exceeds175PsiStandardRating = churnTotalDischargePressurePsi > 175.0;
  const multiPumpResult = evaluateMultiPumpAndDrivers({
    input,
    firePumpRequired,
    pumpDemandFlowGpm,
    ratedNetPressurePsi,
  });
  const churnReliefSummary =
    firePumpRequired &&
    (exceeds175PsiStandardRating || isMultiPump || input.highRisePrvConfig?.enabled === true)
      ? evaluateChurnRelief({
          firePumpRequired,
          churnTotalDischargePsi: churnTotalDischargePressurePsi,
          perPumpRatedFlowGpm: multiPumpResult?.summary.perPumpRatedFlowGpm ?? ratedFlowGpm,
        })
      : undefined;
  const prvZoneSchedule = evaluateHighRisePrvZones({
    input,
    highestElevFt: highestSprinklerElevFt,
    churnTotalDischargePressurePsi,
    systemDemandPressurePsi,
  });

  // 5. Jockey Pump Sizing (GM-10, NFPA 20 §4.28 / Annex A.4.28 & A.14.2.6)
  const singleHeadMinFlowGpm = sprinklerDischargeFlowGpm(input.kFactor, 7.0);
  const leakageMakeUpGpm = Math.max(1.0, input.supply.allowableLeakageGalPer10Min / 10.0);
  const jockeyFlowGpm = firePumpRequired ? Math.min(0.95 * singleHeadMinFlowGpm, leakageMakeUpGpm) : 0;
  const jockeyAdvisory1PctGpm = firePumpRequired ? 0.01 * ratedFlowGpm : 0;

  const jockeyStopPsi = firePumpRequired ? churnNetPressurePsi + staticSuctionPressureForJockeyPsi : 0;
  const jockeyStartPsi = firePumpRequired ? Math.max(0, jockeyStopPsi - 10.0) : 0;
  const firePumpStartPsi = firePumpRequired ? Math.max(0, jockeyStartPsi - 5.0) : 0;

  // 6. Water Storage Cistern Raw Volume & NFPA 22 Dimensions (GM-06, GM-08, GM-27, GM-34)
  const tankEffectiveVolumeGal = tankDemandFlowGpm * durationMinutes;

  const npshEvaluation: NpshEvaluationResult | undefined =
    firePumpRequired && input.suction !== undefined
      ? evaluatePumpSuctionNpsh({
          input,
          ratedFlowGpm: selectedPumpRow.ratedFlowGpm,
          minSuctionNominalIn: recommendedSuctionNominalIn,
          cFactor: hydraulics.cFactorUsed,
        })
      : undefined;

  const suctionNominalForCistern: Nfpa20NominalPipeSize =
    input.suction?.suctionNominalIn ?? recommendedSuctionNominalIn;
  const cisternDimensions: CisternDimensionsResult | undefined =
    tankEffectiveVolumeGal > 0 && (input.suction !== undefined || input.schemaVersion >= 2)
      ? computeNfpa22CisternDimensions({
          effectiveVolumeGal: tankEffectiveVolumeGal,
          suctionNominalIn: suctionNominalForCistern,
          suction: input.suction,
        })
      : undefined;

  // 7. 25-Point System Demand & Supply Curves for N^1.85 Chart
  const POINT_COUNT = 25;
  const maxMunicipalTestFlow =
    municipalTests.length > 0 ? Math.max(...municipalTests.map((t) => t.testFlowGpm)) : 0;
  const maxCurveFlowGpm = firePumpRequired
    ? Math.max(overload150FlowGpm, tankDemandFlowGpm * 1.15)
    : Math.max(
        tankDemandFlowGpm * 1.25,
        input.supply.mode === "MUNICIPAL" ? maxMunicipalTestFlow * 1.2 : 500,
      );

  const staticBasePsi = staticElevationLossPsi + riserValveAllowancePsi;
  const dynamicFrictionAtDemandPsi = Math.max(0, systemDemandPressurePsi - staticBasePsi);
  const kSysEq = sprinklerFlowGpm > 0 ? dynamicFrictionAtDemandPsi / sprinklerFlowGpm ** 1.85 : 0;

  const systemDemandPoints: Array<{ flowGpm: number; pressurePsi: number }> = [];
  const supplyPoints: Array<{ flowGpm: number; pressurePsi: number }> = [];

  for (let i = 0; i < POINT_COUNT; i++) {
    const q = (maxCurveFlowGpm * i) / (POINT_COUNT - 1);
    const demandPsi = staticBasePsi + kSysEq * q ** 1.85;
    systemDemandPoints.push({ flowGpm: q, pressurePsi: demandPsi });

    let supplyPsi: number;
    if (!firePumpRequired && input.supply.mode === "MUNICIPAL") {
      supplyPsi = Math.max(0, evaluateMunicipalLowerEnvelopeAtFlow(municipalTests, q).availablePressurePsi);
    } else {
      supplyPsi = evaluateFirePumpTotalPressureAtFlow(
        q,
        ratedFlowGpm,
        ratedNetPressurePsi,
        minSuctionPressurePsi,
      );
    }
    supplyPoints.push({ flowGpm: q, pressurePsi: supplyPsi });
  }

  // 8. Pipe Schedule Rows
  const pipeSchedule = buildPipeSchedule(
    input,
    hydraulics,
    selectedPumpRow,
    recommendedSuctionNominalIn,
    firePumpRequired,
    overload150FlowGpm,
    suctionVelocityAt150PctFtPerSec,
  );

  const recommendedRiserNominalIn: NominalPipeSize =
    hydraulics.recommendedRiserNominalIn ??
    seedMainNominalIn(sprinklerFlowGpm, input.pipeMaterialId, 10.0, "2");
  const recommendedFeedMainNominalIn: NominalPipeSize =
    hydraulics.recommendedFeedMainNominalIn ??
    seedMainNominalIn(sprinklerFlowGpm, input.pipeMaterialId, 10.0, "2");
  const recommendedCrossMainNominalIn: NominalPipeSize =
    hydraulics.recommendedCrossMainNominalIn ??
    seedMainNominalIn(sprinklerFlowGpm, input.pipeMaterialId, 12.0, "1-1/2");

  return {
    demand: {
      sprinklerFlowGpm,
      insideHoseGpm,
      outsideHoseGpm,
      totalHoseGpm,
      riserBaseFlowGpm,
      pumpDemandFlowGpm,
      tankDemandFlowGpm,
      systemDemandPressurePsi,
      safetyMarginPsi,
      staticElevationLossPsi,
      riserValveAllowancePsi,
      durationMinutes,
    },
    equipment: {
      firePumpRequired,
      isBoosterOnMunicipal,
      ratedFlowGpm,
      ratedNetPressurePsi,
      churnNetPressurePsi,
      churnTotalDischargePressurePsi,
      exceeds175PsiStandardRating,
      overload150FlowGpm,
      overload150NetPressurePsi,
      minSuctionPipeNominalIn: recommendedSuctionNominalIn,
      minDischargePipeNominalIn: selectedPumpRow.minDischargeNominalIn,
      suctionVelocityAt150PctFtPerSec,
      jockeyFlowGpm,
      jockeyAdvisory1PctGpm,
      jockeyStopPsi,
      jockeyStartPsi,
      firePumpStartPsi,
      tankEffectiveVolumeGal,
      recommendedRiserNominalIn,
      recommendedFeedMainNominalIn,
      recommendedCrossMainNominalIn,
      municipalEvaluation,
    },
    curves: {
      systemDemandPoints,
      supplyPoints,
    },
    pipeSchedule,
    ...(standpipeDemand ? { standpipeDemand } : {}),
    ...(npshEvaluation ? { npshEvaluation } : {}),
    ...(cisternDimensions ? { cisternDimensions } : {}),
    ...(storageDemand ? { storageDemand } : {}),
    ...(multiPumpResult
      ? { multiPumpSummary: multiPumpResult.summary, driverSizing: multiPumpResult.driverSizing }
      : {}),
    ...(churnReliefSummary ? { churnReliefSummary } : {}),
    ...(prvZoneSchedule ? { prvZoneSchedule } : {}),
  };
}
