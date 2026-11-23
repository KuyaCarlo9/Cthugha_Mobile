import pipesCatalog from "../data/catalogs/pipes.json";
import type {
  FittingCount,
  GraphEdge,
  GraphNode,
  HazardClass,
  HydraulicStepRow,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
} from "../schema/afss.schema";

// NFPA 13 (2022) Table 28.2.3.1.1 Equivalent Schedule 40 Steel Pipe Lengths (ft) at C=120
const NFPA13_FITTING_EQUIV_LENGTH_FT_C120: Record<
  FittingCount["type"],
  Partial<Record<NominalPipeSize, number>>
> = {
  ELBOW_90: {
    "1": 2,
    "1-1/4": 3,
    "1-1/2": 4,
    "2": 5,
    "2-1/2": 6,
    "3": 7,
    "4": 10,
    "6": 14,
    "8": 18,
    "10": 22,
  },
  ELBOW_45: {
    "1": 1,
    "1-1/4": 1,
    "1-1/2": 2,
    "2": 2,
    "2-1/2": 3,
    "3": 3,
    "4": 4,
    "6": 7,
    "8": 9,
    "10": 11,
  },
  TEE_THROUGH: {
    "1": 2,
    "1-1/4": 3,
    "1-1/2": 4,
    "2": 5,
    "2-1/2": 6,
    "3": 7,
    "4": 10,
    "6": 14,
    "8": 18,
    "10": 22,
  },
  TEE_BRANCH: {
    "1": 5,
    "1-1/4": 6,
    "1-1/2": 8,
    "2": 10,
    "2-1/2": 12,
    "3": 15,
    "4": 20,
    "6": 30,
    "8": 35,
    "10": 50,
  },
  GATE_VALVE: {
    "1": 0.5,
    "1-1/4": 0.5,
    "1-1/2": 1,
    "2": 1,
    "2-1/2": 1,
    "3": 1,
    "4": 2,
    "6": 3,
    "8": 4,
    "10": 5,
  },
  CHECK_VALVE: {
    "1": 5,
    "1-1/4": 7,
    "1-1/2": 9,
    "2": 11,
    "2-1/2": 14,
    "3": 16,
    "4": 22,
    "6": 32,
    "8": 45,
    "10": 55,
  },
  ALARM_VALVE: {
    "1": 5,
    "1-1/4": 7,
    "1-1/2": 9,
    "2": 11,
    "2-1/2": 14,
    "3": 16,
    "4": 22,
    "6": 32,
    "8": 45,
    "10": 55,
  },
  REDUCER: {
    "1": 0,
    "1-1/4": 0,
    "1-1/2": 0,
    "2": 0,
    "2-1/2": 0,
    "3": 0,
    "4": 0,
    "6": 0,
    "8": 0,
    "10": 0,
  },
};

const NOMINAL_SIZE_ORDER: NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"];

const DEFAULT_DENSITY_BY_HAZARD: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 0.1,
  OH1: 0.15,
  OH2: 0.2,
  EH1: 0.3,
  EH2: 0.4,
};

const DEFAULT_BASE_AREA_BY_HAZARD: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 1500,
  OH1: 1500,
  OH2: 1500,
  EH1: 2500,
  EH2: 2500,
};

const DEFAULT_SPACING_BY_HAZARD: Record<
  Exclude<HazardClass, "STORAGE_OVER_12FT">,
  { sFt: number; lFt: number }
> = {
  LH: { sFt: 15, lFt: 15 },
  OH1: { sFt: 13, lFt: 10 },
  OH2: { sFt: 13, lFt: 10 },
  EH1: { sFt: 10, lFt: 10 },
  EH2: { sFt: 10, lFt: 10 },
};

// ============================================================================
// 1. Pure Closed-Form Functions for Tier A Formula Tests (§4.2 Stage 3, §4.6.1)
// ============================================================================

/**
 * Hazen-Williams friction loss per foot of pipe (NFPA 13 §28.2.2.1.1).
 * p = (4.52 * Q^1.85) / (C^1.85 * d^4.87)
 */
export function hazenWilliamsLossPerFt(flowGpm: number, cFactor: number, actualIdIn: number): number {
  if (flowGpm <= 0) {
    return 0;
  }
  return (4.52 * flowGpm ** 1.85) / (cFactor ** 1.85 * actualIdIn ** 4.87);
}

/**
 * Darcy-Weisbach friction loss in psi over lengthFt (NFPA 13 §28.2.2.1.3).
 * Uses laminar 64/Re for Re < 2000, or Swamee-Jain seed followed by
 * Colebrook-White fixed-point iteration for turbulent regime.
 * dP = 0.000216 * f * rho * L * Q^2 / d^5
 */
export function darcyWeisbachLossPsi(
  flowGpm: number,
  lengthFt: number,
  actualIdIn: number,
  densityLbPerFt3: number,
  viscosityCp: number,
  roughnessIn: number,
): number {
  if (flowGpm <= 0 || lengthFt <= 0) {
    return 0;
  }
  const re = (50.6 * flowGpm * densityLbPerFt3) / (actualIdIn * viscosityCp);
  if (re <= 0) {
    return 0;
  }

  let f: number;
  if (re < 2000) {
    f = 64.0 / re;
  } else {
    const relRough = Math.max(0, roughnessIn) / actualIdIn;
    // Swamee-Jain explicit approximation as initial seed
    const sjTerm = relRough / 3.7 + 5.74 / re ** 0.9;
    const logSj = Math.log10(Math.max(sjTerm, 1e-16));
    let invSqrtF = -2.0 * logSj;
    // Colebrook-White fixed-point refinement: 1/sqrt(f) = -2 * log10( (eps/d)/3.7 + 2.51 / (Re * sqrt(f)) )
    for (let i = 0; i < 20; i++) {
      const nextInvSqrtF = -2.0 * Math.log10(relRough / 3.7 + (2.51 * invSqrtF) / re);
      if (Math.abs(nextInvSqrtF - invSqrtF) <= 1e-13) {
        invSqrtF = nextInvSqrtF;
        break;
      }
      invSqrtF = nextInvSqrtF;
    }
    f = 1.0 / (invSqrtF * invSqrtF);
  }

  return (0.000216 * f * densityLbPerFt3 * lengthFt * flowGpm * flowGpm) / actualIdIn ** 5;
}

/**
 * Static elevation head pressure change in psi (0.433 psi/ft).
 */
export function elevationLossPsi(elevDiffFt: number): number {
  return 0.433 * elevDiffFt;
}

/**
 * Mean pipe fluid velocity in ft/s: V = 0.4085 * Q / d^2
 */
export function pipeVelocityFtPerSec(flowGpm: number, actualIdIn: number): number {
  if (flowGpm <= 0) {
    return 0;
  }
  return (0.4085 * flowGpm) / (actualIdIn * actualIdIn);
}

/**
 * Velocity pressure in psi: Pv = 0.001123 * Q^2 / d^4
 */
export function velocityPressurePsi(flowGpm: number, actualIdIn: number): number {
  if (flowGpm <= 0) {
    return 0;
  }
  return (0.001123 * flowGpm * flowGpm) / actualIdIn ** 4;
}

/**
 * Sprinkler orifice discharge flow in gpm: q = K * sqrt(P)
 */
export function sprinklerDischargeFlowGpm(kFactor: number, pressurePsi: number): number {
  if (pressurePsi <= 0 || kFactor <= 0) {
    return 0;
  }
  return kFactor * Math.sqrt(pressurePsi);
}

// ============================================================================
// Helpers for Catalog Lookups, C-Factor, and Pipe Schedule Seeding
// ============================================================================

export function resolveActualIdIn(materialId: PipeMaterialId, nominalIn: NominalPipeSize): number {
  const mat = pipesCatalog.materials[materialId];
  const ids = mat.internalDiametersIn as Record<string, number | undefined>;
  const id = ids[nominalIn];
  if (typeof id === "number") {
    return id;
  }
  // Fallback for CPVC if nominal exceeds 3" (capped at 3")
  if (materialId === "CPVC_SDR13_5") {
    return ids["3"] ?? 2.95;
  }
  const sch40 = pipesCatalog.materials.BLACK_STEEL_SCH40.internalDiametersIn as Record<string, number>;
  return sch40[nominalIn] ?? 4.026;
}

export function resolveHazenWilliamsCFactor(input: {
  pipeMaterialId: PipeMaterialId;
  systemType: "wet" | "dry";
  hasListedNitrogenGenerator98Pct?: boolean;
  cFactorOverride?: number;
}): number {
  if (typeof input.cFactorOverride === "number") {
    return input.cFactorOverride;
  }
  if (input.pipeMaterialId === "CPVC_SDR13_5") {
    return 150;
  }
  if (input.systemType === "dry") {
    return input.hasListedNitrogenGenerator98Pct ? 120 : 100;
  }
  return 120;
}

export function getVelocityStatus(
  velocityFtPerSec: number,
  cautionThreshold = 20.0,
  criticalThreshold = 32.0,
): "OK" | "WARN_20" | "WARN_32" {
  if (velocityFtPerSec > criticalThreshold) {
    return "WARN_32";
  }
  if (velocityFtPerSec > cautionThreshold) {
    return "WARN_20";
  }
  return "OK";
}

/**
 * Seeds a single branch segment nominal size for cumulative head count `headIndex` (1-based)
 * per NFPA 13 Chapter 27 Pipe Schedule (LH/OH) or velocity <= 20 ft/s (EH or overflow).
 */
export function seedBranchNominalIn(
  headIndex: number,
  hazardClass: HazardClass,
  materialId: PipeMaterialId,
  estimatedFlowGpm: number,
  overrideNominalIn?: NominalPipeSize,
): NominalPipeSize {
  const maxAllowedSizes: NominalPipeSize[] =
    materialId === "CPVC_SDR13_5" ? ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3"] : NOMINAL_SIZE_ORDER;

  if (overrideNominalIn) {
    if (materialId === "CPVC_SDR13_5" && !maxAllowedSizes.includes(overrideNominalIn)) {
      return "3";
    }
    return overrideNominalIn;
  }

  if (hazardClass === "LH") {
    if (headIndex <= 1) return "1";
    if (headIndex <= 2) return "1-1/4";
    if (headIndex <= 5) return "1-1/2";
    if (headIndex <= 10) return "2";
    if (headIndex <= 30) return "2-1/2";
  } else if (hazardClass === "OH1" || hazardClass === "OH2") {
    if (headIndex <= 1) return "1";
    if (headIndex <= 2) return "1-1/4";
    if (headIndex <= 5) return "1-1/2";
    if (headIndex <= 10) return "2";
    if (headIndex <= 20) return "2-1/2";
    if (headIndex <= 40) return "3";
  }

  // EH1/EH2 or head counts beyond schedule: smallest catalog diameter with V <= 20.0 ft/s
  for (const size of maxAllowedSizes) {
    const idIn = resolveActualIdIn(materialId, size);
    if (pipeVelocityFtPerSec(estimatedFlowGpm, idIn) <= 20.0) {
      return size;
    }
  }
  return maxAllowedSizes[maxAllowedSizes.length - 1];
}

/**
 * Seeds Cross Main (V <= 12 ft/s, min 1-1/2") or Feed Main / Riser (V <= 10 ft/s, min 2").
 */
export function seedMainNominalIn(
  flowGpm: number,
  materialId: PipeMaterialId,
  maxVelocityFtPerSec: number,
  minNominalIn: NominalPipeSize,
): NominalPipeSize {
  const minIdx = NOMINAL_SIZE_ORDER.indexOf(minNominalIn);
  const candidates = NOMINAL_SIZE_ORDER.slice(Math.max(0, minIdx)).filter((sz) =>
    materialId === "CPVC_SDR13_5" ? NOMINAL_SIZE_ORDER.indexOf(sz) <= NOMINAL_SIZE_ORDER.indexOf("3") : true,
  );
  for (const size of candidates) {
    const idIn = resolveActualIdIn(materialId, size);
    if (pipeVelocityFtPerSec(flowGpm, idIn) <= maxVelocityFtPerSec) {
      return size;
    }
  }
  return candidates[candidates.length - 1] ?? "3";
}

function computeExactFittingsEquivLengthFt(
  fittings: FittingCount[],
  nominalIn: NominalPipeSize,
  actualIdIn: number,
  cFactor: number,
): number {
  const sch40Id = resolveActualIdIn("BLACK_STEEL_SCH40", nominalIn);
  const cMultiplier = (cFactor / 120.0) ** 1.85;
  const dMultiplier = (actualIdIn / sch40Id) ** 4.87;
  let totalLe = 0;
  for (const fit of fittings) {
    if (fit.count <= 0) continue;
    const baseLe = NFPA13_FITTING_EQUIV_LENGTH_FT_C120[fit.type]?.[nominalIn] ?? 0;
    totalLe += fit.count * baseLe * cMultiplier * dMultiplier;
  }
  return totalLe;
}

// ============================================================================
// 2. Single-Branch Line Hydraulic Walk: solveSingleBranchLine(...)
// ============================================================================

export interface SingleBranchSolveParams {
  branchIndex?: number;
  headCount: number;
  spacingAlongBranchFt: number;
  starterLengthFt?: number;
  designDensityGpmPerFt2: number;
  coveragePerHeadFt2: number;
  kFactor: number;
  cFactor: number;
  pipeMaterialId: PipeMaterialId;
  hazardClass?: HazardClass;
  branchSegmentNominalSizes?: NominalPipeSize[];
  branchNominalOverride?: NominalPipeSize;
  fittingMultiplier: number;
  elevationFt?: number;
  headElevationsFt?: number[];
  junctionElevationFt?: number;
  velocityCautionFtPerSec?: number;
  velocityCriticalFtPerSec?: number;
  includeVelocityPressure?: boolean;
  startStepIndex?: number;
  branchEdgeIds?: string[];
  headNodeIds?: string[];
  junctionNodeId?: string;
  segmentFittings?: FittingCount[][];
}

export interface SingleBranchSolveResult {
  steps: HydraulicStepRow[];
  totalBranchFlowGpm: number;
  junctionPressurePsi: number;
  branchKFactor: number;
  remoteHeadFlowGpm: number;
  remoteHeadPressurePsi: number;
}

/**
 * Walks m heads on a branch line (k = 1 ... m) at spacing S plus the starter segment
 * of length S/2 to the cross-main junction J.
 * - At head 1: q_1 = max(d_design * A_s, K * sqrt(7.0)), P_1 = (q_1 / K)^2.
 * - For each segment k: Le,k = (f_fit - 1.0) * L_k, Lt,k = f_fit * L_k,
 *   p_k = hazenWilliamsLossPerFt(Q_k, C, d_k), Pf,k = p_k * Lt,k,
 *   Pe,k = 0.433 * (z_from - z_to), P_next = P_k + Pf,k + Pe,k.
 * - Returns branch step rows, total branch flow Q_b, junction pressure P_J,
 *   and branch equivalent K-factor K_branch(m) = Q_b / sqrt(P_J).
 */
export function solveSingleBranchLine(params: SingleBranchSolveParams): SingleBranchSolveResult {
  const m = Math.max(0, Math.floor(params.headCount));
  const sFt = params.spacingAlongBranchFt;
  const starterLengthFt = params.starterLengthFt ?? sFt / 2.0;
  const kFactor = params.kFactor;
  const cFactor = params.cFactor;
  const fFit = params.fittingMultiplier;
  const bIdx = params.branchIndex ?? 1;
  const baseElevFt = params.elevationFt ?? 0;
  const cautionV = params.velocityCautionFtPerSec ?? 20.0;
  const criticalV = params.velocityCriticalFtPerSec ?? 32.0;
  const hazard = params.hazardClass ?? "OH1";

  // Head 1 initialization (NFPA 13 §28.2.4.9.1 minimum 7.0 psi)
  const minHeadFlow7Psi = sprinklerDischargeFlowGpm(kFactor, 7.0);
  const densityFlow = params.designDensityGpmPerFt2 * params.coveragePerHeadFt2;
  const q1 = Math.max(densityFlow, minHeadFlow7Psi);
  const p1 = (q1 / kFactor) ** 2;

  if (m === 0) {
    return {
      steps: [],
      totalBranchFlowGpm: 0,
      junctionPressurePsi: p1,
      branchKFactor: 0,
      remoteHeadFlowGpm: q1,
      remoteHeadPressurePsi: p1,
    };
  }

  const steps: HydraulicStepRow[] = [];
  let currentPressurePsi = p1;
  let cumulativeFlowGpm = 0;
  const startStep = params.startStepIndex ?? 1;

  for (let k = 1; k <= m; k++) {
    const idx = k - 1;
    const qHead = k === 1 ? q1 : sprinklerDischargeFlowGpm(kFactor, currentPressurePsi);
    cumulativeFlowGpm += qHead;

    const nominalIn =
      params.branchSegmentNominalSizes?.[idx] ??
      seedBranchNominalIn(k, hazard, params.pipeMaterialId, cumulativeFlowGpm, params.branchNominalOverride);
    const actualIdIn = resolveActualIdIn(params.pipeMaterialId, nominalIn);
    const straightLengthFt = k < m ? sFt : starterLengthFt;

    const segFittings = params.segmentFittings?.[idx];
    let fittingEquivLengthFt: number;
    let fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE";

    if (segFittings && segFittings.length > 0) {
      fittingEquivLengthFt = computeExactFittingsEquivLengthFt(segFittings, nominalIn, actualIdIn, cFactor);
      fittingLengthSource = "EXACT_TABLE";
    } else if (Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * straightLengthFt;
      fittingLengthSource = "HEURISTIC_MULTIPLIER";
    } else {
      fittingEquivLengthFt = 0;
      fittingLengthSource = "NONE";
    }

    const totalLengthFt = straightLengthFt + fittingEquivLengthFt;
    const frictionLossPerFtPsi = hazenWilliamsLossPerFt(cumulativeFlowGpm, cFactor, actualIdIn);
    const segmentFrictionLossPsi = frictionLossPerFtPsi * totalLengthFt;

    const elevFromFt = params.headElevationsFt?.[idx] ?? baseElevFt;
    const elevToFt =
      k < m ? (params.headElevationsFt?.[idx + 1] ?? baseElevFt) : (params.junctionElevationFt ?? baseElevFt);
    const elevLossPsi = elevationLossPsi(elevFromFt - elevToFt);

    const velocityFtPerSec = pipeVelocityFtPerSec(cumulativeFlowGpm, actualIdIn);
    const velPressurePsi = velocityPressurePsi(cumulativeFlowGpm, actualIdIn);
    const velocityStatus = getVelocityStatus(velocityFtPerSec, cautionV, criticalV);

    const upstreamTotalPressurePsi = currentPressurePsi;
    const upstreamNormalPressurePsi = params.includeVelocityPressure
      ? Math.max(0.01, upstreamTotalPressurePsi - velPressurePsi)
      : upstreamTotalPressurePsi;
    const downstreamTotalPressurePsi = upstreamTotalPressurePsi + segmentFrictionLossPsi + elevLossPsi;

    const fromNodeId = params.headNodeIds?.[idx] ?? `H_${bIdx}_${k}`;
    const toNodeId =
      k < m
        ? (params.headNodeIds?.[idx + 1] ?? `H_${bIdx}_${k + 1}`)
        : (params.junctionNodeId ?? `J_${bIdx}`);
    const edgeId = params.branchEdgeIds?.[idx] ?? `E_BR_${bIdx}_${k}`;

    steps.push({
      stepIndex: startStep + idx,
      edgeId,
      group: "BRANCH",
      fromNodeId,
      toNodeId,
      elevFromFt,
      elevToFt,
      headOrBranchKFactor: kFactor,
      flowAddedGpm: qHead,
      cumulativeFlowGpm,
      nominalIn,
      actualIdIn,
      cFactor,
      straightLengthFt,
      fittingEquivLengthFt,
      fittingLengthSource,
      totalLengthFt,
      frictionLossPerFtPsi,
      segmentFrictionLossPsi,
      elevationLossPsi: elevLossPsi,
      velocityFtPerSec,
      velocityPressurePsi: velPressurePsi,
      velocityStatus,
      upstreamTotalPressurePsi,
      upstreamNormalPressurePsi,
      downstreamTotalPressurePsi,
    });

    currentPressurePsi = downstreamTotalPressurePsi;
  }

  const junctionPressurePsi = currentPressurePsi;
  const branchKFactor = junctionPressurePsi > 0 ? cumulativeFlowGpm / Math.sqrt(junctionPressurePsi) : 0;

  return {
    steps,
    totalBranchFlowGpm: cumulativeFlowGpm,
    junctionPressurePsi,
    branchKFactor,
    remoteHeadFlowGpm: q1,
    remoteHeadPressurePsi: p1,
  };
}

// ============================================================================
// 3. Full Tree Hydraulic Walk: solveTreeHydraulics(...)
// ============================================================================

export interface RemoteAreaGeometryLike {
  baseAreaFt2: number;
  dryMultiplier: number;
  slopeMultiplier: number;
  qrReductionPct: number;
  finalAreaFt2: number;
  designDensityGpmPerFt2: number;
  spacingAlongBranchFt: number;
  spacingBetweenBranchesFt: number;
  coveragePerHeadFt2: number;
  totalOperatingHeadsN: number;
  headsPerBranchNb: number;
  activeBranchLines: number;
  headsOnLastBranch?: number;
}

export interface SynthesizedNetworkLike {
  nodes?: GraphNode[];
  edges?: GraphEdge[];
  branchLineHeadCounts?: number[];
  crossMainNominalIn?: NominalPipeSize;
  feedMainNominalIn?: NominalPipeSize;
  riserNominalIn?: NominalPipeSize;
  recommendedCrossMainNominalIn?: NominalPipeSize;
  recommendedFeedMainNominalIn?: NominalPipeSize;
  recommendedRiserNominalIn?: NominalPipeSize;
  crossMainLengthFt?: number;
  feedMainLengthFt?: number;
  riserLengthFt?: number;
}

export interface TreeHydraulicsResult {
  hydraulicSteps: HydraulicStepRow[];
  sprinklerFlowGpm: number;
  systemDemandPressurePsi: number;
  staticElevationLossPsi: number;
  riserValveAllowancePsi: number;
  remoteHeadFlowGpm: number;
  remoteHeadPressurePsi: number;
  remoteJunctionPressurePsi: number;
  branchKFactorFull: number;
  branchKFactorLast: number;
  cFactorUsed: number;
  recommendedCrossMainNominalIn: NominalPipeSize;
  recommendedFeedMainNominalIn: NominalPipeSize;
  recommendedRiserNominalIn: NominalPipeSize;
  actualCrossMainNominalIn: NominalPipeSize;
  actualFeedMainNominalIn: NominalPipeSize;
  actualRiserNominalIn: NominalPipeSize;
  remoteArea: RemoteAreaGeometryLike & {
    remoteHeadFlowGpm: number;
    remoteHeadPressurePsi: number;
  };
}

function computeFallbackRemoteAreaGeometry(input: ProjectInput): RemoteAreaGeometryLike {
  const haz: Exclude<HazardClass, "STORAGE_OVER_12FT"> =
    input.hazardClass === "STORAGE_OVER_12FT" ? "OH1" : input.hazardClass;
  const baseAreaFt2 = input.baseDesignAreaFt2Override ?? DEFAULT_BASE_AREA_BY_HAZARD[haz];
  const designDensityGpmPerFt2 = input.designDensityGpmPerFt2Override ?? DEFAULT_DENSITY_BY_HAZARD[haz];

  const dryMultiplier = input.systemType === "dry" ? 1.3 : 1.0;
  const slopeMultiplier = input.isSlopedCeilingOver2In12 ? 1.3 : 1.0;

  let qrReductionPct = 0.0;
  const qrEligible =
    input.systemType === "wet" &&
    (haz === "LH" || haz === "OH1" || haz === "OH2") &&
    input.isQuickResponse &&
    typeof input.ceilingHeightFt === "number" &&
    input.ceilingHeightFt <= 20.0;

  if (qrEligible && typeof input.ceilingHeightFt === "number") {
    if (input.ceilingHeightFt <= 10.0) {
      qrReductionPct = 40.0;
    } else {
      qrReductionPct = Math.min(40.0, Math.max(25.0, 55.0 - 1.5 * input.ceilingHeightFt));
    }
  }

  const finalAreaFt2 = baseAreaFt2 * dryMultiplier * slopeMultiplier * (1.0 - qrReductionPct / 100.0);

  const defSpacing = DEFAULT_SPACING_BY_HAZARD[haz];
  const spacingAlongBranchFt =
    input.network.kind === "idealized-tree"
      ? (input.network.spacingAlongBranchFt ?? defSpacing.sFt)
      : defSpacing.sFt;
  const spacingBetweenBranchesFt =
    input.network.kind === "idealized-tree"
      ? (input.network.spacingBetweenBranchesFt ?? defSpacing.lFt)
      : defSpacing.lFt;

  const coveragePerHeadFt2 = spacingAlongBranchFt * spacingBetweenBranchesFt;
  const totalOperatingHeadsN = Math.ceil(finalAreaFt2 / coveragePerHeadFt2);
  const headsPerBranchNb = Math.ceil((1.2 * Math.sqrt(finalAreaFt2)) / spacingAlongBranchFt);
  const activeBranchLines = Math.ceil(totalOperatingHeadsN / headsPerBranchNb);
  const headsOnLastBranch = totalOperatingHeadsN - (activeBranchLines - 1) * headsPerBranchNb;

  return {
    baseAreaFt2,
    dryMultiplier,
    slopeMultiplier,
    qrReductionPct,
    finalAreaFt2,
    designDensityGpmPerFt2,
    spacingAlongBranchFt,
    spacingBetweenBranchesFt,
    coveragePerHeadFt2,
    totalOperatingHeadsN,
    headsPerBranchNb,
    activeBranchLines,
    headsOnLastBranch,
  };
}

function isRemoteAreaGeometryLike(obj: unknown): obj is RemoteAreaGeometryLike {
  return (
    typeof obj === "object" &&
    obj !== null &&
    "totalOperatingHeadsN" in obj &&
    "headsPerBranchNb" in obj &&
    "activeBranchLines" in obj
  );
}

/**
 * Full tree hydraulic walk (§4.2 Stage 3):
 * - Walks remote branch b=1 (Nb heads) to J_1, recording steps 1..Nb.
 * - If N_last < Nb, computes K_branch(N_last) via a separate branch walk of N_last heads.
 * - Walks cross main junctions J_1 -> J_2 ... -> J_{n_br} (at seeded or overridden cross-main diameter),
 *   balancing branch inflows Q_b = K_branch(m_b) * sqrt(P_{J_b}) at each junction and recording each
 *   cross-main segment in hydraulicSteps.
 * - Computes total sprinkler flow Q_sprinkler = Q_{cm, n_br}.
 * - Walks Feed Main (J_{n_br} -> R_top, if L_fm > 0) and Vertical Riser (R_top -> R_base, if h_max > 0,
 *   adding static elevation head P_elev = 0.433 * h_max) and adds P_valve (riserValveLossPsi) to obtain
 *   systemDemandPressurePsi (P_demand).
 *
 * Accepts flexible argument ordering so callers passing `(input, geometry?, network?)`
 * or `( { input, geometry, network } )` both work seamlessly.
 */
export function solveTreeHydraulics(
  inputOrParams:
    | ProjectInput
    | {
        input: ProjectInput;
        geometry?: RemoteAreaGeometryLike;
        remoteArea?: RemoteAreaGeometryLike;
        network?: SynthesizedNetworkLike;
      },
  maybeGeometryOrNetwork?: RemoteAreaGeometryLike | SynthesizedNetworkLike,
  maybeNetwork?: SynthesizedNetworkLike,
): TreeHydraulicsResult {
  let input: ProjectInput;
  let geometry: RemoteAreaGeometryLike | undefined;
  let network: SynthesizedNetworkLike | undefined;

  if ("schemaVersion" in inputOrParams && "hazardClass" in inputOrParams) {
    input = inputOrParams;
    if (isRemoteAreaGeometryLike(maybeGeometryOrNetwork)) {
      geometry = maybeGeometryOrNetwork;
      network = maybeNetwork;
    } else {
      network = maybeGeometryOrNetwork as SynthesizedNetworkLike | undefined;
    }
  } else {
    input = inputOrParams.input;
    geometry = inputOrParams.geometry ?? inputOrParams.remoteArea;
    network = inputOrParams.network;
  }

  const geom = geometry ?? computeFallbackRemoteAreaGeometry(input);
  const cFactor = resolveHazenWilliamsCFactor(input);
  const fFit = input.heuristics.fittingMultiplier;
  const cautionV = input.heuristics.velocityCautionFtPerSec;
  const criticalV = input.heuristics.velocityCriticalFtPerSec;

  const hMaxFt =
    input.network.kind === "idealized-tree"
      ? input.network.highestSprinklerElevFt
      : Math.max(0, ...input.network.nodes.map((n) => n.zFt));

  const mainRunFt = input.network.kind === "idealized-tree" ? input.network.mainRunFt : 180;

  const overrides = input.network.kind === "idealized-tree" ? (input.network.pipeGroupOverrides ?? {}) : {};

  // Check if network has explicit graph edges (e.g., GLD-08 or synthesized graph)
  const graphEdges = network?.edges ?? (input.network.kind === "graph" ? input.network.edges : undefined);
  const graphNodes = network?.nodes ?? (input.network.kind === "graph" ? input.network.nodes : undefined);

  const nb = geom.headsPerBranchNb;
  const nBr = geom.activeBranchLines;
  const nTotal = geom.totalOperatingHeadsN;
  const nLast = geom.headsOnLastBranch ?? Math.max(1, nTotal - (nBr - 1) * nb);

  // Extract branch 1 edges if synthesized graph edges exist
  const branch1Edges = graphEdges?.filter(
    (e) =>
      e.group === "BRANCH" &&
      (e.id.startsWith("E_BR_1_") ||
        e.id.startsWith("branch-1-") ||
        e.fromNodeId.startsWith("H_1_") ||
        e.fromNodeId.startsWith("H1_")),
  );

  const nodeMap = new Map<string, GraphNode>();
  if (graphNodes) {
    for (const node of graphNodes) {
      nodeMap.set(node.id, node);
    }
  }

  const branch1NominalSizes =
    branch1Edges && branch1Edges.length === nb ? branch1Edges.map((e) => e.nominalIn) : undefined;
  const branch1EdgeIds =
    branch1Edges && branch1Edges.length === nb ? branch1Edges.map((e) => e.id) : undefined;
  const branch1HeadIds =
    branch1Edges && branch1Edges.length === nb ? branch1Edges.map((e) => e.fromNodeId) : undefined;
  const branch1JunctionId =
    branch1Edges && branch1Edges.length === nb ? branch1Edges[branch1Edges.length - 1].toNodeId : "J_1";
  const branch1Fittings =
    branch1Edges && branch1Edges.length === nb ? branch1Edges.map((e) => e.fittings) : undefined;

  // Step 1: Walk remote branch b = 1 (Nb heads) to J_1
  const branch1Solve = solveSingleBranchLine({
    branchIndex: 1,
    headCount: nb,
    spacingAlongBranchFt: geom.spacingAlongBranchFt,
    starterLengthFt:
      branch1Edges && branch1Edges.length === nb
        ? branch1Edges[branch1Edges.length - 1].lengthFt
        : geom.spacingAlongBranchFt / 2.0,
    designDensityGpmPerFt2: geom.designDensityGpmPerFt2,
    coveragePerHeadFt2: geom.coveragePerHeadFt2,
    kFactor: input.kFactor,
    cFactor,
    pipeMaterialId: input.pipeMaterialId,
    hazardClass: input.hazardClass,
    branchSegmentNominalSizes: branch1NominalSizes,
    branchNominalOverride: overrides.branchNominalIn,
    fittingMultiplier: fFit,
    elevationFt: hMaxFt,
    velocityCautionFtPerSec: cautionV,
    velocityCriticalFtPerSec: criticalV,
    includeVelocityPressure: input.includeVelocityPressure,
    startStepIndex: 1,
    branchEdgeIds: branch1EdgeIds,
    headNodeIds: branch1HeadIds,
    junctionNodeId: branch1JunctionId,
    segmentFittings: branch1Fittings,
  });

  const hydraulicSteps: HydraulicStepRow[] = [...branch1Solve.steps];
  let stepCounter = hydraulicSteps.length + 1;

  const kBranchFull = branch1Solve.branchKFactor;
  let kBranchLast = kBranchFull;

  // Step 2: If N_last < Nb, compute K_branch(N_last) via a separate branch walk of N_last heads
  if (nLast < nb && nLast > 0) {
    const lastBranchSolve = solveSingleBranchLine({
      branchIndex: nBr,
      headCount: nLast,
      spacingAlongBranchFt: geom.spacingAlongBranchFt,
      designDensityGpmPerFt2: geom.designDensityGpmPerFt2,
      coveragePerHeadFt2: geom.coveragePerHeadFt2,
      kFactor: input.kFactor,
      cFactor,
      pipeMaterialId: input.pipeMaterialId,
      hazardClass: input.hazardClass,
      branchNominalOverride: overrides.branchNominalIn,
      fittingMultiplier: fFit,
      elevationFt: hMaxFt,
      velocityCautionFtPerSec: cautionV,
      velocityCriticalFtPerSec: criticalV,
      includeVelocityPressure: input.includeVelocityPressure,
    });
    kBranchLast = lastBranchSolve.branchKFactor;
  }

  // Estimate total sprinkler flow for seeding main diameters if not pre-seeded
  const estimatedTotalSprinklerFlowGpm = branch1Solve.totalBranchFlowGpm * (nBr - 1 + nLast / nb);

  const recommendedCrossMainNominalIn =
    network?.recommendedCrossMainNominalIn ??
    seedMainNominalIn(estimatedTotalSprinklerFlowGpm, input.pipeMaterialId, 12.0, "1-1/2");
  const actualCrossMainNominalIn =
    overrides.crossMainNominalIn ?? network?.crossMainNominalIn ?? recommendedCrossMainNominalIn;

  // Step 3: Walk cross main junctions J_1 -> J_2 ... -> J_{n_br}
  let currentJunctionPressurePsi = branch1Solve.junctionPressurePsi;
  let cumulativeMainFlowGpm = branch1Solve.totalBranchFlowGpm;

  const cmEdges = graphEdges?.filter((e) => e.group === "CROSS_MAIN");

  for (let b = 1; b <= nBr - 1; b++) {
    const cmEdge = cmEdges?.[b - 1];
    const cmNominalIn = overrides.crossMainNominalIn ?? cmEdge?.nominalIn ?? actualCrossMainNominalIn;
    const cmActualIdIn = resolveActualIdIn(input.pipeMaterialId, cmNominalIn);
    const straightLengthFt = cmEdge?.lengthFt ?? geom.spacingBetweenBranchesFt;

    let fittingEquivLengthFt: number;
    let fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE";

    if (cmEdge?.fittings && cmEdge.fittings.length > 0) {
      fittingEquivLengthFt = computeExactFittingsEquivLengthFt(
        cmEdge.fittings,
        cmNominalIn,
        cmActualIdIn,
        cFactor,
      );
      fittingLengthSource = "EXACT_TABLE";
    } else if (Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * straightLengthFt;
      fittingLengthSource = "HEURISTIC_MULTIPLIER";
    } else {
      fittingEquivLengthFt = 0;
      fittingLengthSource = "NONE";
    }

    const totalLengthFt = straightLengthFt + fittingEquivLengthFt;
    const frictionLossPerFtPsi = hazenWilliamsLossPerFt(cumulativeMainFlowGpm, cFactor, cmActualIdIn);
    const segmentFrictionLossPsi = frictionLossPerFtPsi * totalLengthFt;

    const fromNodeId = cmEdge?.fromNodeId ?? `J_${b}`;
    const toNodeId = cmEdge?.toNodeId ?? `J_${b + 1}`;
    const elevFromFt = nodeMap.get(fromNodeId)?.zFt ?? hMaxFt;
    const elevToFt = nodeMap.get(toNodeId)?.zFt ?? hMaxFt;
    const elevLossPsi = elevationLossPsi(elevFromFt - elevToFt);

    const velocityFtPerSec = pipeVelocityFtPerSec(cumulativeMainFlowGpm, cmActualIdIn);
    const velPressurePsi = velocityPressurePsi(cumulativeMainFlowGpm, cmActualIdIn);
    const velocityStatus = getVelocityStatus(velocityFtPerSec, cautionV, criticalV);

    const upstreamTotalPressurePsi = currentJunctionPressurePsi;
    const upstreamNormalPressurePsi = input.includeVelocityPressure
      ? Math.max(0.01, upstreamTotalPressurePsi - velPressurePsi)
      : upstreamTotalPressurePsi;
    const downstreamTotalPressurePsi = upstreamTotalPressurePsi + segmentFrictionLossPsi + elevLossPsi;

    const flowAddedAtThisJunction =
      b === 1
        ? branch1Solve.totalBranchFlowGpm
        : (b === nBr ? kBranchLast : kBranchFull) * Math.sqrt(upstreamTotalPressurePsi);

    const kUsedForUpstreamBranch = b === nBr ? kBranchLast : kBranchFull;

    hydraulicSteps.push({
      stepIndex: stepCounter++,
      edgeId: cmEdge?.id ?? `E_CM_${b}`,
      group: "CROSS_MAIN",
      fromNodeId,
      toNodeId,
      elevFromFt,
      elevToFt,
      headOrBranchKFactor: kUsedForUpstreamBranch,
      flowAddedGpm: flowAddedAtThisJunction,
      cumulativeFlowGpm: cumulativeMainFlowGpm,
      nominalIn: cmNominalIn,
      actualIdIn: cmActualIdIn,
      cFactor,
      straightLengthFt,
      fittingEquivLengthFt,
      fittingLengthSource,
      totalLengthFt,
      frictionLossPerFtPsi,
      segmentFrictionLossPsi,
      elevationLossPsi: elevLossPsi,
      velocityFtPerSec,
      velocityPressurePsi: velPressurePsi,
      velocityStatus,
      upstreamTotalPressurePsi,
      upstreamNormalPressurePsi,
      downstreamTotalPressurePsi,
    });

    currentJunctionPressurePsi = downstreamTotalPressurePsi;
    const nextBranchIndex = b + 1;
    const nextBranchK = nextBranchIndex === nBr ? kBranchLast : kBranchFull;
    const nextBranchFlowGpm = nextBranchK * Math.sqrt(currentJunctionPressurePsi);
    cumulativeMainFlowGpm += nextBranchFlowGpm;
  }

  const sprinklerFlowGpm = cumulativeMainFlowGpm;
  const lastBranchInflowGpm =
    nBr === 1
      ? branch1Solve.totalBranchFlowGpm
      : (nLast < nb ? kBranchLast : kBranchFull) * Math.sqrt(currentJunctionPressurePsi);

  // Re-verify recommended main sizes using actual solved sprinklerFlowGpm (or keep consistent)
  const finalRecommendedCrossMainNominalIn =
    network?.recommendedCrossMainNominalIn ??
    seedMainNominalIn(sprinklerFlowGpm, input.pipeMaterialId, 12.0, "1-1/2");
  const finalRecommendedFeedMainNominalIn =
    network?.recommendedFeedMainNominalIn ??
    seedMainNominalIn(sprinklerFlowGpm, input.pipeMaterialId, 10.0, "2");
  const finalRecommendedRiserNominalIn =
    network?.recommendedRiserNominalIn ??
    seedMainNominalIn(sprinklerFlowGpm, input.pipeMaterialId, 10.0, "2");

  const actualFeedMainNominalIn =
    overrides.feedMainNominalIn ?? network?.feedMainNominalIn ?? finalRecommendedFeedMainNominalIn;
  const actualRiserNominalIn =
    overrides.riserNominalIn ?? network?.riserNominalIn ?? finalRecommendedRiserNominalIn;

  // Step 4: Walk Feed Main (J_{n_br} -> R_top, if L_fm > 0)
  const activeCrossMainLengthFt =
    network?.crossMainLengthFt ?? Math.max(0, (nBr - 1) * geom.spacingBetweenBranchesFt);
  const fmEdge = graphEdges?.find((e) => e.group === "FEED_MAIN");
  const feedMainLengthFt =
    fmEdge?.lengthFt ?? network?.feedMainLengthFt ?? Math.max(0, mainRunFt - activeCrossMainLengthFt);

  let currentPressurePsi = currentJunctionPressurePsi;
  let lastJunctionFlowAddedRecorded = false;

  if (feedMainLengthFt > 0) {
    const fmNominalIn = overrides.feedMainNominalIn ?? fmEdge?.nominalIn ?? actualFeedMainNominalIn;
    const fmActualIdIn = resolveActualIdIn(input.pipeMaterialId, fmNominalIn);

    let fittingEquivLengthFt: number;
    let fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE";

    if (fmEdge?.fittings && fmEdge.fittings.length > 0) {
      fittingEquivLengthFt = computeExactFittingsEquivLengthFt(
        fmEdge.fittings,
        fmNominalIn,
        fmActualIdIn,
        cFactor,
      );
      fittingLengthSource = "EXACT_TABLE";
    } else if (Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * feedMainLengthFt;
      fittingLengthSource = "HEURISTIC_MULTIPLIER";
    } else {
      fittingEquivLengthFt = 0;
      fittingLengthSource = "NONE";
    }

    const totalLengthFt = feedMainLengthFt + fittingEquivLengthFt;
    const frictionLossPerFtPsi = hazenWilliamsLossPerFt(sprinklerFlowGpm, cFactor, fmActualIdIn);
    const segmentFrictionLossPsi = frictionLossPerFtPsi * totalLengthFt;

    const fromNodeId = fmEdge?.fromNodeId ?? `J_${nBr}`;
    const toNodeId = fmEdge?.toNodeId ?? "R_TOP";
    const elevFromFt = nodeMap.get(fromNodeId)?.zFt ?? hMaxFt;
    const elevToFt = nodeMap.get(toNodeId)?.zFt ?? hMaxFt;
    const elevLossPsi = elevationLossPsi(elevFromFt - elevToFt);

    const velocityFtPerSec = pipeVelocityFtPerSec(sprinklerFlowGpm, fmActualIdIn);
    const velPressurePsi = velocityPressurePsi(sprinklerFlowGpm, fmActualIdIn);
    const velocityStatus = getVelocityStatus(velocityFtPerSec, cautionV, criticalV);

    const upstreamTotalPressurePsi = currentPressurePsi;
    const upstreamNormalPressurePsi = input.includeVelocityPressure
      ? Math.max(0.01, upstreamTotalPressurePsi - velPressurePsi)
      : upstreamTotalPressurePsi;
    const downstreamTotalPressurePsi = upstreamTotalPressurePsi + segmentFrictionLossPsi + elevLossPsi;

    hydraulicSteps.push({
      stepIndex: stepCounter++,
      edgeId: fmEdge?.id ?? "E_FM_1",
      group: "FEED_MAIN",
      fromNodeId,
      toNodeId,
      elevFromFt,
      elevToFt,
      headOrBranchKFactor: nLast < nb ? kBranchLast : kBranchFull,
      flowAddedGpm: lastBranchInflowGpm,
      cumulativeFlowGpm: sprinklerFlowGpm,
      nominalIn: fmNominalIn,
      actualIdIn: fmActualIdIn,
      cFactor,
      straightLengthFt: feedMainLengthFt,
      fittingEquivLengthFt,
      fittingLengthSource,
      totalLengthFt,
      frictionLossPerFtPsi,
      segmentFrictionLossPsi,
      elevationLossPsi: elevLossPsi,
      velocityFtPerSec,
      velocityPressurePsi: velPressurePsi,
      velocityStatus,
      upstreamTotalPressurePsi,
      upstreamNormalPressurePsi,
      downstreamTotalPressurePsi,
    });

    currentPressurePsi = downstreamTotalPressurePsi;
    lastJunctionFlowAddedRecorded = true;
  }

  // Step 5: Walk Vertical Riser (R_top -> R_base, if h_max > 0)
  const riserEdge = graphEdges?.find((e) => e.group === "RISER");
  const riserLengthFt = riserEdge?.lengthFt ?? network?.riserLengthFt ?? hMaxFt;
  let staticElevationLossPsi = 0;

  if (riserLengthFt > 0) {
    const riserNominalIn = overrides.riserNominalIn ?? riserEdge?.nominalIn ?? actualRiserNominalIn;
    const riserActualIdIn = resolveActualIdIn(input.pipeMaterialId, riserNominalIn);

    let fittingEquivLengthFt: number;
    let fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE";

    if (riserEdge?.fittings && riserEdge.fittings.length > 0) {
      fittingEquivLengthFt = computeExactFittingsEquivLengthFt(
        riserEdge.fittings,
        riserNominalIn,
        riserActualIdIn,
        cFactor,
      );
      fittingLengthSource = "EXACT_TABLE";
    } else if (Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * riserLengthFt;
      fittingLengthSource = "HEURISTIC_MULTIPLIER";
    } else {
      fittingEquivLengthFt = 0;
      fittingLengthSource = "NONE";
    }

    const totalLengthFt = riserLengthFt + fittingEquivLengthFt;
    const frictionLossPerFtPsi = hazenWilliamsLossPerFt(sprinklerFlowGpm, cFactor, riserActualIdIn);
    const segmentFrictionLossPsi = frictionLossPerFtPsi * totalLengthFt;

    const fromNodeId = riserEdge?.fromNodeId ?? "R_TOP";
    const toNodeId = riserEdge?.toNodeId ?? "R_BASE";
    const elevFromFt = nodeMap.get(fromNodeId)?.zFt ?? riserLengthFt;
    const elevToFt = nodeMap.get(toNodeId)?.zFt ?? 0;
    staticElevationLossPsi = elevationLossPsi(elevFromFt - elevToFt);

    const velocityFtPerSec = pipeVelocityFtPerSec(sprinklerFlowGpm, riserActualIdIn);
    const velPressurePsi = velocityPressurePsi(sprinklerFlowGpm, riserActualIdIn);
    const velocityStatus = getVelocityStatus(velocityFtPerSec, cautionV, criticalV);

    const upstreamTotalPressurePsi = currentPressurePsi;
    const upstreamNormalPressurePsi = input.includeVelocityPressure
      ? Math.max(0.01, upstreamTotalPressurePsi - velPressurePsi)
      : upstreamTotalPressurePsi;
    const downstreamTotalPressurePsi =
      upstreamTotalPressurePsi + segmentFrictionLossPsi + staticElevationLossPsi;

    hydraulicSteps.push({
      stepIndex: stepCounter++,
      edgeId: riserEdge?.id ?? "E_RISER_1",
      group: "RISER",
      fromNodeId,
      toNodeId,
      elevFromFt,
      elevToFt,
      headOrBranchKFactor: lastJunctionFlowAddedRecorded ? null : nLast < nb ? kBranchLast : kBranchFull,
      flowAddedGpm: lastJunctionFlowAddedRecorded ? 0 : lastBranchInflowGpm,
      cumulativeFlowGpm: sprinklerFlowGpm,
      nominalIn: riserNominalIn,
      actualIdIn: riserActualIdIn,
      cFactor,
      straightLengthFt: riserLengthFt,
      fittingEquivLengthFt,
      fittingLengthSource,
      totalLengthFt,
      frictionLossPerFtPsi,
      segmentFrictionLossPsi,
      elevationLossPsi: staticElevationLossPsi,
      velocityFtPerSec,
      velocityPressurePsi: velPressurePsi,
      velocityStatus,
      upstreamTotalPressurePsi,
      upstreamNormalPressurePsi,
      downstreamTotalPressurePsi,
    });

    currentPressurePsi = downstreamTotalPressurePsi;
  }

  const riserValveAllowancePsi = input.heuristics.riserValveLossPsi;
  const systemDemandPressurePsi = currentPressurePsi + riserValveAllowancePsi;

  return {
    hydraulicSteps,
    sprinklerFlowGpm,
    systemDemandPressurePsi,
    staticElevationLossPsi,
    riserValveAllowancePsi,
    remoteHeadFlowGpm: branch1Solve.remoteHeadFlowGpm,
    remoteHeadPressurePsi: branch1Solve.remoteHeadPressurePsi,
    remoteJunctionPressurePsi: branch1Solve.junctionPressurePsi,
    branchKFactorFull: kBranchFull,
    branchKFactorLast: kBranchLast,
    cFactorUsed: cFactor,
    recommendedCrossMainNominalIn: finalRecommendedCrossMainNominalIn,
    recommendedFeedMainNominalIn: finalRecommendedFeedMainNominalIn,
    recommendedRiserNominalIn: finalRecommendedRiserNominalIn,
    actualCrossMainNominalIn,
    actualFeedMainNominalIn,
    actualRiserNominalIn,
    remoteArea: {
      ...geom,
      remoteHeadFlowGpm: branch1Solve.remoteHeadFlowGpm,
      remoteHeadPressurePsi: branch1Solve.remoteHeadPressurePsi,
    },
  };
}
