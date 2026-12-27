import fluidsCatalog from "../data/catalogs/fluids.json";
import heuristicsCatalog from "../data/catalogs/heuristics.json";
import pipesCatalog from "../data/catalogs/pipes.json";
import valvesCatalog from "../data/catalogs/valves.json";
import nfpa13Data from "../data/standards/nfpa13-2022.json";
import nfpa14Data from "../data/standards/nfpa14-2019.json";
import nfpa20Data from "../data/standards/nfpa20-2022.json";
import nfpa22Data from "../data/standards/nfpa22-2023.json";
import ra9514Data from "../data/standards/ra9514-rirr-2019.json";
import {
  AFSSResultSchema,
  type AFSSResult,
  type AssumptionRecord,
  type HazardClass,
  type ProjectInput,
  ProjectInputSchema,
} from "../schema/afss.schema";
import {
  AUTO_SIZER_VELOCITY_CAPS_FPS,
  autoSizeGraphTree,
  type AutoSizeGraphTreeResult,
  type AutoSizerSummary,
} from "./autoSizer";
import {
  type BoqSummaryResult,
  computeBoqSummary,
  computeHangerSeismicSchedule,
  type HangerSeismicScheduleResult,
  resolvePipeCostPerFt,
  resolveWaterFilledWeightLbPerFt,
} from "./boqAndHangers";
import {
  evaluateFirePumpTotalPressureAtFlow,
  evaluateMunicipalLowerEnvelopeAtFlow,
  municipalSupplyPressureAtFlow,
  NFPA20_STANDARD_PUMPS,
  sizeEquipmentAndCurves,
  type CurvesPayload,
  type DemandPayload,
  type EquipmentPayload,
  type MunicipalFlowTestPoint,
  type Nfpa20PumpTableRow,
  type SizeEquipmentResult,
} from "./equipment";
import {
  computeQuickResponseReductionPct,
  computeRemoteAreaGeometry,
  type RemoteAreaGeometry,
} from "./geometry";
import {
  computeAdjustedFittingsEquivLengthFt,
  isLegacyTier1PartialGraph,
  resolveEdgeCFactor,
  resolveMaterialActualIdIn,
  resolveMaterialRoughnessIn,
  solveGeneralTreeDag,
  validateTreeDagTopology,
  type GraphTreeHydraulicsResult,
  type TreeDagValidationResult,
} from "./graphSolver";
import {
  type GriddedSolverSummaryResult,
  type GriddedTopologyCheckResult,
  solveGriddedNodalMatrix,
  validateConnectedGraphTopology,
} from "./griddedSolver";
import {
  type ChurnReliefResult,
  evaluateChurnRelief,
  evaluateHighRisePrvZones,
  evaluateMultiPumpAndDrivers,
  type MultiPumpResult,
  type PrvZoneEntry,
} from "./multiPumpAndPrv";
import type {
  EquipmentScheduleRow,
  MultiFloorEnvelopeResult,
  PricedBoqLine,
  PricedBoqResult,
  ProgramOfWorksPhase,
  ProgramOfWorksResult,
} from "../schema/v5Submittal.schema";
import { evaluateMultiFloorEnvelope } from "./multiFloorEnvelope";
import { evaluatePermitSubmittalGate, type PermitSubmittalStatusResult } from "./permitGate";
import {
  buildEquipmentSchedule,
  buildPricedBoq,
  buildProgramOfWorks,
  type EquipmentScheduleParams,
  type PricedBoqParams,
  type ProgramOfWorksParams,
} from "./programOfWorks";
import { evaluateHighPiledStorage, type StorageDemandResult } from "./storage";

export const ENGINE_VERSION = "4.0.0";
import {
  darcyWeisbachLossPsi,
  elevationLossPsi,
  getVelocityStatus,
  hazenWilliamsLossPerFt,
  pipeVelocityFtPerSec,
  resolveActualIdIn,
  resolveHazenWilliamsCFactor,
  seedBranchNominalIn,
  seedMainNominalIn,
  solveSingleBranchLine,
  solveTreeHydraulics,
  sprinklerDischargeFlowGpm,
  velocityPressurePsi,
  type RemoteAreaGeometryLike,
  type SingleBranchSolveParams,
  type SingleBranchSolveResult,
  type SynthesizedNetworkLike,
  type TreeHydraulicsResult,
} from "./hydraulics";
import {
  getActualPipeIdIn,
  materializeNetwork,
  resolveCFactor,
  seedBranchNominalSize,
  seedMainNominalSize,
  type MaterializedNetwork,
} from "./network";
import {
  computeNfpa22CisternDimensions,
  evaluatePumpSuctionNpsh,
  GAL_PER_FT3,
  lookupGenericNpshrFt,
  NFPA20_SUCTION_SCH40_ID_IN,
  parseNominalPipeSizeIn,
  type CisternDimensionsResult,
  type ComputeCisternDimensionsParams,
  type EvaluatePumpSuctionNpshParams,
  type NpshEvaluationResult,
} from "./npshAndTank";
import {
  compute3DSegmentLengthFt,
  computeDeflectionAngleDeg,
  detectGraphFittingsAndReducers,
  type SpatialDetectionResult,
  type Vector3D,
} from "./spatialDetector";
import {
  isPointInPolygon,
  minDistanceToPolygonWallsFt,
  pointToSegmentDistanceFt,
  type SpatialViolationItem,
  validateSpatialLayout,
} from "./spatialValidator";
import { recommendSprinkler, type SprinklerRecommendationResult } from "./sprinklerRecommender";
import {
  computeCombinedStandpipeDemand,
  type CombinedStandpipeDemandResult,
  type CombinedStandpipeParams,
  type StandpipeDemandPayload,
} from "./standpipe";
import {
  barPerMToPsiPerFt,
  barToPsi,
  convertSIToUS,
  convertUSToSI,
  formatValueForDisplay,
  fpsToMps,
  FT_TO_M,
  FT2_TO_M2,
  ft2ToM2,
  ftToM,
  GAL_TO_L,
  GAL_TO_M3,
  galToM3,
  GPM_PER_FT2_TO_MM_PER_MIN,
  gpmPerFt2ToMmPerMin,
  gpmToLpm,
  IN_TO_MM,
  inToMm,
  K_US_TO_K_METRIC,
  kMetricToKUs,
  kUsToKMetric,
  lpmToGpm,
  m2ToFt2,
  m3ToGal,
  mmPerMinToGpmPerFt2,
  mmToIn,
  mpsToFps,
  mToFt,
  PSI_PER_FT_TO_BAR_PER_M,
  PSI_TO_BAR,
  psiPerFtToBarPerM,
  psiToBar,
  roundTankVolumeGal,
  roundTankVolumeM3,
} from "./units";
import { validatePostSolve, validatePreSolve, type PostSolveValidationContext } from "./validator";
import {
  createValveLossItem,
  evaluateRiserValves,
  getValveLabel,
  lookupValveCvLossPsi,
  lookupValveLossPsi,
  type RiserValveEvaluationResult,
} from "./valves";

// ============================================================================
// Pure Deterministic 64-bit Hex Hash (No Node crypto dependency)
// ============================================================================

function canonicalStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalStringify(item)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  const entries = keys.map((k) => `${JSON.stringify(k)}:${canonicalStringify(obj[k])}`);
  return `{${entries.join(",")}}`;
}

/**
 * Pure TypeScript 64-bit deterministic FNV-1a / dual-32-bit hash returning a 16-char lowercase hex string.
 * Runs identically in browser and Node/Vitest without importing Node's `crypto`.
 */
export function computeDeterministicHash64(data: unknown): string {
  const str = typeof data === "string" ? data : canonicalStringify(data);
  let h1 = 0x811c9dc5;
  let h2 = 0x811c9dc5 ^ 0x9e3779b9;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x01000193);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, "0");
  const hex2 = (h2 >>> 0).toString(16).padStart(8, "0");
  return `${hex1}${hex2}`;
}

const STANDARDS_EDITION_HASH = computeDeterministicHash64({
  nfpa13: nfpa13Data,
  nfpa14: nfpa14Data,
  nfpa20: nfpa20Data,
  nfpa22: nfpa22Data,
  ra9514: ra9514Data,
  pipes: pipesCatalog,
  valves: valvesCatalog,
  fluids: fluidsCatalog,
  heuristics: heuristicsCatalog,
});

// ============================================================================
// Assumptions & Citations Builders
// ============================================================================

function getSafeHazardSpec(hazardClass: HazardClass) {
  if (hazardClass === "STORAGE_OVER_12FT") {
    return nfpa13Data.hazards.OH1;
  }
  return nfpa13Data.hazards[hazardClass];
}

function buildAssumptions(
  input: ProjectInput,
  cFactorUsed: number,
  safetyMarginPsi: number,
  valveLosses?: TreeHydraulicsResult["valveLosses"],
  hydraulicSteps?: TreeHydraulicsResult["hydraulicSteps"],
  storageDemand?: ReturnType<typeof evaluateHighPiledStorage>,
): AssumptionRecord[] {
  const hazSpec = getSafeHazardSpec(input.hazardClass);
  const assumptions: AssumptionRecord[] = [];
  const isExactGraphNoMult =
    input.network.kind === "graph" &&
    (hydraulicSteps?.length ?? 0) > 0 &&
    hydraulicSteps!.every((s) => s.fittingLengthSource !== "HEURISTIC_MULTIPLIER");

  // 1. Design Density
  const isDensityOverridden = input.designDensityGpmPerFt2Override !== undefined;
  const densityVal =
    input.designDensityGpmPerFt2Override ??
    storageDemand?.designDensityGpmPerFt2 ??
    hazSpec.designDensityGpmPerFt2;
  assumptions.push({
    id: "DESIGN_DENSITY",
    kind: isDensityOverridden ? "USER_OVERRIDE" : "CODE_DEFAULT",
    label: "Design Application Density",
    rawValueUS: densityVal,
    unitCategory: "DENSITY_GPM_FT2",
    citationOrReason: isDensityOverridden
      ? `User override (${densityVal.toFixed(2)} gpm/ft² vs. NFPA 13 default ${hazSpec.designDensityGpmPerFt2.toFixed(2)} gpm/ft²)`
      : storageDemand
        ? `${storageDemand.citation} (${storageDemand.protectionMode})`
        : `NFPA 13 (2022) ${hazSpec.citations.densityArea} (${hazSpec.label})`,
  });

  // 2. Base Design Area
  const isBaseAreaOverridden = input.baseDesignAreaFt2Override !== undefined;
  const baseAreaVal =
    input.baseDesignAreaFt2Override ?? storageDemand?.designAreaFt2 ?? hazSpec.baseDesignAreaFt2;
  assumptions.push({
    id: "BASE_DESIGN_AREA",
    kind: isBaseAreaOverridden ? "USER_OVERRIDE" : "CODE_DEFAULT",
    label: "Base Design Area (Ad0)",
    rawValueUS: baseAreaVal,
    unitCategory: "AREA_FT2",
    citationOrReason: isBaseAreaOverridden
      ? `User override (${baseAreaVal} ft² vs. NFPA 13 default ${hazSpec.baseDesignAreaFt2} ft²)`
      : storageDemand
        ? `${storageDemand.citation} (${storageDemand.operatingHeadsN} heads)`
        : `NFPA 13 (2022) ${hazSpec.citations.densityArea} (${hazSpec.label})`,
  });

  // 3. Sprinkler K-Factor
  assumptions.push({
    id: "SPRINKLER_K_FACTOR",
    kind: input.kFactor !== 5.6 ? "USER_OVERRIDE" : "CODE_DEFAULT",
    label: "Sprinkler Discharge Coefficient (K-Factor)",
    rawValueUS: input.kFactor,
    unitCategory: "K_FACTOR_US",
    citationOrReason: "NFPA 13 (2022) Table 7.2.2.1",
  });

  // 4. Hazen-Williams C-Factor (or Darcy-Weisbach Fluid Model)
  const isCFactorOverridden = input.cFactorOverride !== undefined;
  assumptions.push({
    id: "HAZEN_WILLIAMS_C",
    kind: isCFactorOverridden ? "USER_OVERRIDE" : "CODE_DEFAULT",
    label: "Hazen-Williams Pipe Roughness C-Factor",
    rawValueUS: cFactorUsed,
    unitCategory: "ENUM_TEXT",
    textValue: `C = ${cFactorUsed}`,
    citationOrReason: isCFactorOverridden
      ? `User custom C-factor override (C = ${cFactorUsed})`
      : "NFPA 13 (2022) Table 28.2.4.8.1",
  });

  if (input.frictionModel === "darcy-weisbach") {
    const rho = input.fluid?.densityLbPerFt3 ?? 62.4;
    const mu = input.fluid?.dynamicViscosityCp ?? 1.0;
    assumptions.push({
      id: "FRICTION_MODEL_DARCY",
      kind: "CODE_DEFAULT",
      label: "Darcy-Weisbach Friction & Fluid Static Head Model",
      rawValueUS: null,
      unitCategory: "ENUM_TEXT",
      textValue: `Darcy-Weisbach (ρ=${rho.toFixed(1)} lb/ft³, μ=${mu.toFixed(1)} cP)`,
      citationOrReason: "NFPA 13 (2022) §28.2.2.1.3 Colebrook-White & fluid-density static head (GM-32)",
    });
  }

  // 5. Total Hose Stream Allowance
  const isHoseOverridden = input.totalHoseAllowanceGpmOverride !== undefined;
  const totalHoseVal =
    input.totalHoseAllowanceGpmOverride ??
    (storageDemand
      ? storageDemand.hoseAllowanceGpm
      : input.sprinklerCurveMode === "RESIDENTIAL"
        ? 100
        : hazSpec.totalHoseAllowanceGpm);
  assumptions.push({
    id: "TOTAL_HOSE_ALLOWANCE",
    kind: isHoseOverridden ? "USER_OVERRIDE" : "CODE_DEFAULT",
    label: "Total Combined Hose Stream Allowance",
    rawValueUS: totalHoseVal,
    unitCategory: "FLOW_GPM",
    citationOrReason: isHoseOverridden
      ? `User override (${totalHoseVal} gpm vs. NFPA 13 default ${hazSpec.totalHoseAllowanceGpm} gpm)`
      : storageDemand
        ? storageDemand.citation
        : `NFPA 13 (2022) ${hazSpec.citations.hoseAndDuration}`,
  });

  // 6. Water Supply Duration
  const isDurationOverridden = input.durationMinutesOverride !== undefined;
  const durationVal =
    input.durationMinutesOverride ??
    (storageDemand
      ? storageDemand.durationMinutes
      : input.sprinklerCurveMode === "RESIDENTIAL"
        ? 30
        : hazSpec.defaultDurationMinutes);
  assumptions.push({
    id: "WATER_SUPPLY_DURATION",
    kind: isDurationOverridden ? "USER_OVERRIDE" : "CODE_DEFAULT",
    label: "Water Supply Duration",
    rawValueUS: durationVal,
    unitCategory: "DURATION_MIN",
    citationOrReason: isDurationOverridden
      ? `User override (${durationVal} min vs. default upper bound ${hazSpec.defaultDurationMinutes} min)`
      : storageDemand
        ? storageDemand.citation
        : `NFPA 13 (2022) ${hazSpec.citations.hoseAndDuration} & RA 9514 RIRR`,
  });

  // 7. Fitting Equivalent-Length Multiplier (Heuristic / Override / Exact Table 28.2.3.1.1)
  const defaultFitMult = heuristicsCatalog.defaults.fittingMultiplier.value;
  const isFitMultOverridden = Math.abs(input.heuristics.fittingMultiplier - defaultFitMult) > 1e-9;
  if (isExactGraphNoMult && !isFitMultOverridden) {
    assumptions.push({
      id: "FITTING_MULTIPLIER",
      kind: "CODE_DEFAULT",
      label: "Fitting Equivalent-Length Method",
      rawValueUS: null,
      unitCategory: "ENUM_TEXT",
      textValue: "Exact Table 28.2.3.1.1 / Auto-Detected",
      citationOrReason:
        "NFPA 13 (2022) Table 28.2.3.1.1 per-segment exact & auto-detected fitting equivalent lengths",
    });
  } else {
    assumptions.push({
      id: "FITTING_MULTIPLIER",
      kind: isFitMultOverridden ? "USER_OVERRIDE" : "HEURISTIC",
      label: "Fitting Equivalent-Length Multiplier",
      rawValueUS: input.heuristics.fittingMultiplier,
      unitCategory: "MULTIPLIER",
      citationOrReason: isFitMultOverridden
        ? `User override (×${input.heuristics.fittingMultiplier.toFixed(2)} vs. default ×${defaultFitMult.toFixed(2)} heuristic)`
        : heuristicsCatalog.defaults.fittingMultiplier.label,
    });
  }

  // 8. Riser & Valve Loss Allowance (Manufacturer Valve Curve vs. Tier 1 Flat Heuristic, GM-30)
  if (valveLosses && valveLosses.source === "VALVE_CURVE") {
    const valveIdsSummary = valveLosses.items.map((item) => item.valveId).join(", ");
    assumptions.push({
      id: "RISER_VALVE_ALLOWANCE",
      kind: "CODE_DEFAULT",
      label: "Riser & Backflow Valve Curve Loss (valve-curve)",
      rawValueUS: valveLosses.totalValveLossPsi,
      unitCategory: "PRESSURE_PSI",
      textValue: `valve-curve (${valveIdsSummary})`,
      citationOrReason: `Manufacturer UL/FM valve-curve ΔP(Q) interpolation (${valveIdsSummary}, GM-30)`,
    });
  } else {
    const defaultValveLoss = heuristicsCatalog.defaults.riserValveLossPsi.value;
    const isValveLossOverridden = Math.abs(input.heuristics.riserValveLossPsi - defaultValveLoss) > 1e-9;
    assumptions.push({
      id: "RISER_VALVE_ALLOWANCE",
      kind: isValveLossOverridden ? "USER_OVERRIDE" : "HEURISTIC",
      label: "Riser & Valve Assembly Loss Allowance",
      rawValueUS: input.heuristics.riserValveLossPsi,
      unitCategory: "PRESSURE_PSI",
      citationOrReason: isValveLossOverridden
        ? `User override (+${input.heuristics.riserValveLossPsi.toFixed(1)} psi vs. default +${defaultValveLoss.toFixed(1)} psi heuristic)`
        : heuristicsCatalog.defaults.riserValveLossPsi.label,
    });
  }

  // 9. Safety Margin Cushion
  const isSafetyMarginOverridden = input.heuristics.safetyMarginMode === "FIXED_PSI";
  assumptions.push({
    id: "SAFETY_MARGIN",
    kind: isSafetyMarginOverridden ? "USER_OVERRIDE" : isExactGraphNoMult ? "CODE_DEFAULT" : "HEURISTIC",
    label: "Hydraulic Safety Margin Cushion",
    rawValueUS: safetyMarginPsi,
    unitCategory: "PRESSURE_PSI",
    citationOrReason: isSafetyMarginOverridden
      ? `User fixed safety margin override (${safetyMarginPsi.toFixed(1)} psi)`
      : heuristicsCatalog.defaults.safetyMargin.label,
  });

  // 10. Network Topology Model
  assumptions.push({
    id: "TOPOLOGY_MODEL",
    kind: input.network.kind === "graph" ? "CODE_DEFAULT" : "HEURISTIC",
    label: "Network Topology Model",
    rawValueUS: null,
    unitCategory: "ENUM_TEXT",
    textValue:
      input.network.kind === "idealized-tree"
        ? "End-fed branch line & end-fed cross main tree"
        : input.layout === "gridded"
          ? "Explicit gridded nodal matrix network"
          : "Explicit tree DAG graph network",
    citationOrReason:
      input.network.kind === "idealized-tree"
        ? "Tier 1 conservative end-fed tree synthesis heuristic (GM-12)"
        : input.layout === "gridded"
          ? "Tier 4 Newton-Raphson nodal pressure-head matrix solver (GM-43)"
          : "Tier 2 exact post-order Tree DAG hydraulic network solver (GM-33)",
  });

  // 11. Pipe Group Overrides if present
  if (input.network.kind === "idealized-tree" && input.network.pipeGroupOverrides) {
    const ov = input.network.pipeGroupOverrides;
    if (ov.branchNominalIn) {
      assumptions.push({
        id: "PIPE_OVERRIDE_BRANCH",
        kind: "USER_OVERRIDE",
        label: "Branch Line Uniform Pipe Diameter Override",
        rawValueUS: null,
        unitCategory: "ENUM_TEXT",
        textValue: `${ov.branchNominalIn} in.`,
        citationOrReason: "User expert pipe size override (Input Level 3)",
      });
    }
    if (ov.crossMainNominalIn) {
      assumptions.push({
        id: "PIPE_OVERRIDE_CROSS_MAIN",
        kind: "USER_OVERRIDE",
        label: "Cross Main Pipe Diameter Override",
        rawValueUS: null,
        unitCategory: "ENUM_TEXT",
        textValue: `${ov.crossMainNominalIn} in.`,
        citationOrReason: "User expert pipe size override (Input Level 3)",
      });
    }
    if (ov.feedMainNominalIn) {
      assumptions.push({
        id: "PIPE_OVERRIDE_FEED_MAIN",
        kind: "USER_OVERRIDE",
        label: "Feed Main Pipe Diameter Override",
        rawValueUS: null,
        unitCategory: "ENUM_TEXT",
        textValue: `${ov.feedMainNominalIn} in.`,
        citationOrReason: "User expert pipe size override (Input Level 3)",
      });
    }
    if (ov.riserNominalIn) {
      assumptions.push({
        id: "PIPE_OVERRIDE_RISER",
        kind: "USER_OVERRIDE",
        label: "System Riser Pipe Diameter Override",
        rawValueUS: null,
        unitCategory: "ENUM_TEXT",
        textValue: `${ov.riserNominalIn} in.`,
        citationOrReason: "User expert pipe size override (Input Level 3)",
      });
    }
  }

  return assumptions;
}

function buildCitationsUsed(
  input: ProjectInput,
  options?: { hasCisternDimensions?: boolean },
): AFSSResult["citationsUsed"] {
  const citations: AFSSResult["citationsUsed"] = [
    {
      standard: nfpa13Data.edition,
      clause: "Figure 19.2.3.1.1 & Table 19.2.3.1.2",
      description:
        "Occupancy hazard minimum design density, base design area, hose stream allowance, and water supply duration.",
      verified: nfpa13Data.verified,
    },
    {
      standard: nfpa13Data.edition,
      clause: "Tables 10.2.4.2.1(a)–(c), Table 7.2.2.1 & §28.2.4.9.1",
      description:
        "Maximum protection area and spacing per sprinkler, nominal K-factors, and 7.0 psi minimum operating head pressure.",
      verified: nfpa13Data.verified,
    },
    {
      standard: nfpa13Data.edition,
      clause: "§28.2.2.1.1, §28.2.4.2.1 & Table 28.2.4.8.1",
      description:
        "Hazen-Williams pipe friction loss formula, remote area branch-line head count 1.2*sqrt(Ad)/S, and pipe C-factors.",
      verified: nfpa13Data.verified,
    },
    {
      standard: nfpa13Data.edition,
      clause: "Chapter 27 (Tables 27.2.2.1.1 & 27.2.3.1.1) & Table 28.2.3.1.1",
      description:
        "Pipe schedule head-count tables for branch seeding and equivalent Schedule 40 pipe lengths for fittings and valves.",
      verified: nfpa13Data.verified,
    },
  ];

  if (input.isQuickResponse) {
    citations.push({
      standard: nfpa13Data.edition,
      clause: "§19.2.3.2.3.1 & Figure 19.2.3.2.3.1",
      description:
        "Quick-Response sprinkler design area reduction y = 55 - 1.5*h for wet-pipe LH/OH systems with ceiling height 10–20 ft.",
      verified: nfpa13Data.verified,
    });
  }

  if (input.systemType === "dry" || input.isSlopedCeilingOver2In12) {
    citations.push({
      standard: nfpa13Data.edition,
      clause: "§19.2.3.2.2, §19.2.3.2.4 & §19.2.3.2.7",
      description:
        "Multiplicative +30% design area modifiers for dry-pipe systems and sloped ceilings exceeding 2 in 12 pitch.",
      verified: nfpa13Data.verified,
    });
  }

  if (input.frictionModel === "darcy-weisbach") {
    citations.push({
      standard: nfpa13Data.edition,
      clause: "§28.2.2.1.3 & §8.6",
      description:
        "Darcy-Weisbach Colebrook-White pipe friction loss and fluid-density static head for antifreeze systems (> 40 gal).",
      verified: nfpa13Data.verified,
    });
  }

  if (input.includeVelocityPressure) {
    citations.push({
      standard: nfpa13Data.edition,
      clause: "§28.2.3",
      description:
        "Velocity pressure (Pv = 0.001123 * Q^2 / d^4) and normal pressure (Pn = Pt - Pv) iterative orifice discharge calculation.",
      verified: nfpa13Data.verified,
    });
  }

  if (input.sprinklerCurveMode === "EXTENDED_COVERAGE") {
    citations.push({
      standard: nfpa13Data.edition,
      clause: nfpa13Data.extendedCoverage.clause,
      description:
        "Extended Coverage (EC) sprinkler spacing up to 20x20 ft (400 ft²), 5-head minimum remote area, and minimum listed head flows.",
      verified: nfpa13Data.verified,
    });
  } else if (input.sprinklerCurveMode === "RESIDENTIAL") {
    citations.push({
      standard: nfpa13Data.edition,
      clause: nfpa13Data.residential.clause,
      description:
        "Residential sprinkler compartment design (up to 4 heads, 0.10 gpm/ft² / 13 gpm minimum, 100 gpm hose, 30-min duration).",
      verified: nfpa13Data.verified,
    });
  }

  if (input.standpipe?.enabled && input.standpipe.standpipeCount > 0) {
    citations.push({
      standard: nfpa14Data.edition,
      clause: "§7.8.1, §7.10.1.1, §7.10.1.1.5, §7.10.1.3.1 & §9.2",
      description:
        "Class I / III combined standpipe flow demand (500 gpm first + 250 gpm additional, 1,000/1,250 gpm cap, 100 psi top outlet, 30-min min duration).",
      verified: nfpa14Data.verified,
    });
  }

  citations.push(
    {
      standard: nfpa20Data.edition,
      clause: "§4.10.1, Table 4.22(a), §4.16.3.2, §4.16.3.4, §4.28 & §6.2.1",
      description:
        "Standard centrifugal fire pump rated capacities, suction/discharge headers, 15 ft/s suction limit, performance curve envelope, and jockey pump pressure settings.",
      verified: nfpa20Data.verified,
    },
    {
      standard: nfpa22Data.edition,
      clause: nfpa22Data.clause,
      description: nfpa22Data.rules.effectiveVolumeDescription,
      verified: nfpa22Data.verified,
    },
  );

  if (options?.hasCisternDimensions) {
    citations.push({
      standard: nfpa22Data.edition,
      clause: "§14.2.13",
      description:
        "Concrete fire water cistern freeboard, suction dead zone, and anti-vortex plate sizing (>= 2D suction diameter).",
      verified: nfpa22Data.verified,
    });
  }

  citations.push({
    standard: nfpa13Data.edition,
    clause: "Table 7.2.4.1 & §10.2.5",
    description:
      "Sprinkler temperature rating classifications (155°F–360°F), head spacing (>= 6 ft, <= S_max), and wall clearance (4 in. to S/2).",
    verified: nfpa13Data.verified,
  });

  citations.push({
    standard: ra9514Data.edition,
    clause: "Rule 10 Division 6 (§10.2.6.6 & §10.2.6.7)",
    description:
      "Philippine Fire Code automatic sprinkler system, water supply reserve, and >= 15.0 m high-rise standpipe threshold.",
    verified: ra9514Data.verified,
  });

  if (input.layout === "gridded") {
    citations.push({
      standard: nfpa13Data.edition,
      clause: "§28.2.4.3 & §28.2.4.4",
      description:
        "Gridded/looped nodal hydraulic network matrix balance (ΣQ = 0, Σhf = 0) and branch-line peaking verification.",
      verified: nfpa13Data.verified,
    });
  }

  if (input.storageConfig?.enabled) {
    citations.push({
      standard: nfpa13Data.edition,
      clause: "Chapters 20–23",
      description:
        "High-piled ceiling-only CMDA, CMSA, and ESFR storage protection density/area and operating head schedules.",
      verified: nfpa13Data.verified,
    });
  }

  if (input.multiPumpConfig?.enabled) {
    citations.push({
      standard: nfpa20Data.edition,
      clause: "§4.20, §9.5, §11.2 & §11.4.2",
      description:
        "Parallel fire pump staging, electric/diesel driver sizing, UL-142 fuel supply, and churn pressure relief.",
      verified: nfpa20Data.verified,
    });
  }

  citations.push({
    standard: nfpa13Data.edition,
    clause: "Chapters 17 & 18",
    description:
      "Sprinkler pipe hanger maximum spacing schedules, water-filled pipe dead loads, and seismic lateral bracing Fpw = Cp * Wp.",
    verified: nfpa13Data.verified,
  });

  return citations;
}

// ============================================================================
// Primary Pure Solver Entry Point: solve(rawInput: ProjectInput): AFSSResult
// ============================================================================

export function solve(rawInput: ProjectInput): AFSSResult {
  const input = ProjectInputSchema.parse(rawInput);
  const inputHash = computeDeterministicHash64(input);
  const cFactorUsed = resolveHazenWilliamsCFactor(input);

  // Stage 0: Pre-Solve Hard BLOCK Validation
  const preFlags = validatePreSolve(input);
  const hasPreBlock = preFlags.some((f) => f.severity === "BLOCK");

  if (hasPreBlock) {
    const initialSafetyMargin =
      input.heuristics.safetyMarginMode === "FIXED_PSI" ? input.heuristics.customSafetyMarginPsi : 10.0;
    const assumptions = buildAssumptions(input, cFactorUsed, initialSafetyMargin);
    const citationsUsed = buildCitationsUsed(input);

    const blockedResult: AFSSResult = {
      schemaVersion: input.schemaVersion,
      engineVersion: ENGINE_VERSION,
      standardsEditionHash: STANDARDS_EDITION_HASH,
      inputHash,
      status: "BLOCK",
      positioningBanner: "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      flags: preFlags,
      assumptions,
      citationsUsed,
      payload: null,
    };

    return AFSSResultSchema.parse(blockedResult);
  }

  // Stage 1: Remote Area & Head Count Geometry
  const geom = computeRemoteAreaGeometry(input);

  // Stage 2: Idealized Tree / Graph Network Materialization
  const network = materializeNetwork(input, geom);

  // Stage 3: Node-to-Node Hydraulic Walk (Idealized Tree, Legacy Partial Graph, General Tree DAG, or Auto-Sizer)
  const hydraulics = solveTreeHydraulics(input, geom, network);

  // Stage 3b: Tier 3 Real-Time Spatial Red-Flag Audit & Sprinkler Recommender Matrix
  const spatialViolations =
    input.network.kind === "graph"
      ? validateSpatialLayout(input, input.network.nodes, input.network.edges, input.network.boundaries)
      : undefined;
  const sprinklerRecommendation = recommendSprinkler(input);

  // Stage 4: System Demand, Multi-Test Municipal, Combined Standpipe, Equipment, NPSH & Cistern Sizing
  const equipAndCurves = sizeEquipmentAndCurves(input, hydraulics);

  // Stage 5: Post-Solve Validation (Post-solve BLOCKs & WARNs)
  const postFlags = validatePostSolve({
    input,
    remoteArea: geom,
    hydraulics,
    equipmentResult: equipAndCurves,
    demand: equipAndCurves.demand,
    equipment: equipAndCurves.equipment,
    hydraulicSteps: hydraulics.hydraulicSteps,
    pipeSchedule: equipAndCurves.pipeSchedule,
    npshEvaluation: equipAndCurves.npshEvaluation,
    spatialViolations,
  });

  const allFlags = [...preFlags, ...postFlags];
  const hasBlock = allFlags.some((f) => f.severity === "BLOCK");
  const hasWarn = allFlags.some((f) => f.severity === "WARN");
  const status: AFSSResult["status"] = hasBlock ? "BLOCK" : hasWarn ? "WARN" : "OK";

  const storageDemand = evaluateHighPiledStorage(input);
  const assumptions = buildAssumptions(
    input,
    cFactorUsed,
    equipAndCurves.demand.safetyMarginPsi,
    hydraulics.valveLosses,
    hydraulics.hydraulicSteps,
    storageDemand,
  );
  const citationsUsed = buildCitationsUsed(input, {
    hasCisternDimensions: equipAndCurves.cisternDimensions !== undefined,
  });

  const boqSummary = computeBoqSummary({
    input,
    hydraulicSteps: hydraulics.hydraulicSteps,
    operatingHeadsN: geom.totalOperatingHeadsN,
    recommendedOrientation: sprinklerRecommendation.orientation,
    recommendedTempF: sprinklerRecommendation.temperatureRatingF,
    autoDetectedFittings: hydraulics.autoDetectedFittings,
    reducerCallouts: hydraulics.reducerCallouts,
    valveItems: hydraulics.valveLosses?.items,
  });
  const hangerSeismicSchedule = computeHangerSeismicSchedule(boqSummary);

  const hasMultiFloorData =
    (input.floors && input.floors.length > 0) ||
    (input.network.kind === "graph" &&
      input.network.boundaries !== undefined &&
      input.network.boundaries.some((b) => Boolean(b.floorId || b.hazardClass || b.sprinklerType)));

  const multiFloorEnvelope =
    status !== "BLOCK" && hasMultiFloorData
      ? evaluateMultiFloorEnvelope(input, {
          systemDemandPressurePsi: equipAndCurves.demand.systemDemandPressurePsi,
          sprinklerFlowGpm: equipAndCurves.demand.sprinklerFlowGpm,
        })
      : undefined;

  const shouldBuildSubmittal =
    status !== "BLOCK" && (multiFloorEnvelope !== undefined || input.submittalPackage !== undefined);

  const equipmentSchedule = shouldBuildSubmittal
    ? buildEquipmentSchedule({
        input,
        demand: equipAndCurves.demand,
        equipment: equipAndCurves.equipment,
        boqSummary,
        hangerSeismicSchedule,
        cisternDimensions: equipAndCurves.cisternDimensions,
        standpipeDemand: equipAndCurves.standpipeDemand,
        multiPumpSummary: equipAndCurves.multiPumpSummary,
        driverSizing: equipAndCurves.driverSizing,
        multiFloorEnvelope,
      })
    : undefined;

  const pricedBoq = shouldBuildSubmittal
    ? buildPricedBoq({
        input,
        boqSummary,
        hangerSeismicSchedule,
        equipment: equipAndCurves.equipment,
        cisternDimensions: equipAndCurves.cisternDimensions,
        standpipeDemand: equipAndCurves.standpipeDemand,
        multiPumpSummary: equipAndCurves.multiPumpSummary,
      })
    : undefined;

  const programOfWorks = shouldBuildSubmittal
    ? buildProgramOfWorks({
        input,
        totalSprinklerHeads: boqSummary.totalSprinklerHeads,
        floorCount: input.floors && input.floors.length > 0 ? input.floors.length : 1,
        hasFirePump:
          equipAndCurves.equipment.firePumpRequired || equipAndCurves.multiPumpSummary !== undefined,
        hasCistern:
          equipAndCurves.cisternDimensions !== undefined ||
          equipAndCurves.equipment.tankEffectiveVolumeGal > 0,
      })
    : undefined;

  const permitSubmittalStatus = evaluatePermitSubmittalGate({
    input,
    assumptions,
    hydraulicSteps: hydraulics.hydraulicSteps,
    flags: allFlags,
    spatialViolations,
    griddedSolverSummary: hydraulics.griddedSolverSummary,
  });

  const effectiveBanner =
    status === "BLOCK"
      ? "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"
      : permitSubmittalStatus.positioningBanner;

  const result: AFSSResult = {
    schemaVersion: input.schemaVersion,
    engineVersion: ENGINE_VERSION,
    standardsEditionHash: STANDARDS_EDITION_HASH,
    inputHash,
    status,
    positioningBanner: effectiveBanner,
    flags: allFlags,
    assumptions,
    citationsUsed,
    payload:
      status === "BLOCK"
        ? null
        : {
            remoteArea: {
              baseAreaFt2: geom.baseAreaFt2,
              dryMultiplier: geom.dryMultiplier,
              slopeMultiplier: geom.slopeMultiplier,
              qrReductionPct: geom.qrReductionPct,
              finalAreaFt2: geom.finalAreaFt2,
              designDensityGpmPerFt2: geom.designDensityGpmPerFt2,
              spacingAlongBranchFt: geom.spacingAlongBranchFt,
              spacingBetweenBranchesFt: geom.spacingBetweenBranchesFt,
              coveragePerHeadFt2: geom.coveragePerHeadFt2,
              totalOperatingHeadsN: geom.totalOperatingHeadsN,
              headsPerBranchNb: geom.headsPerBranchNb,
              activeBranchLines: geom.activeBranchLines,
              remoteHeadFlowGpm: hydraulics.remoteHeadFlowGpm,
              remoteHeadPressurePsi: hydraulics.remoteHeadPressurePsi,
              sprinklerCurveMode: geom.sprinklerCurveMode,
            },
            demand: equipAndCurves.demand,
            equipment: equipAndCurves.equipment,
            curves: equipAndCurves.curves,
            hydraulicSteps: hydraulics.hydraulicSteps,
            pipeSchedule: equipAndCurves.pipeSchedule,
            ...(equipAndCurves.standpipeDemand ? { standpipeDemand: equipAndCurves.standpipeDemand } : {}),
            ...(equipAndCurves.npshEvaluation ? { npshEvaluation: equipAndCurves.npshEvaluation } : {}),
            ...(equipAndCurves.cisternDimensions
              ? { cisternDimensions: equipAndCurves.cisternDimensions }
              : {}),
            ...(hydraulics.valveLosses ? { valveLosses: hydraulics.valveLosses } : {}),
            ...(hydraulics.autoSizerSummary ? { autoSizerSummary: hydraulics.autoSizerSummary } : {}),
            sprinklerRecommendation,
            ...(spatialViolations !== undefined ? { spatialViolations } : {}),
            ...(hydraulics.reducerCallouts ? { reducerCallouts: hydraulics.reducerCallouts } : {}),
            ...(hydraulics.autoDetectedFittings
              ? { autoDetectedFittings: hydraulics.autoDetectedFittings }
              : {}),
            ...(hydraulics.canvasEquipmentSummary
              ? { canvasEquipmentSummary: hydraulics.canvasEquipmentSummary }
              : {}),
            ...(hydraulics.griddedSolverSummary
              ? { griddedSolverSummary: hydraulics.griddedSolverSummary }
              : {}),
            ...(equipAndCurves.storageDemand ? { storageDemand: equipAndCurves.storageDemand } : {}),
            ...(equipAndCurves.multiPumpSummary ? { multiPumpSummary: equipAndCurves.multiPumpSummary } : {}),
            ...(equipAndCurves.driverSizing ? { driverSizing: equipAndCurves.driverSizing } : {}),
            ...(equipAndCurves.churnReliefSummary
              ? { churnReliefSummary: equipAndCurves.churnReliefSummary }
              : {}),
            ...(equipAndCurves.prvZoneSchedule ? { prvZoneSchedule: equipAndCurves.prvZoneSchedule } : {}),
            boqSummary,
            hangerSeismicSchedule,
            permitSubmittalStatus,
            ...(multiFloorEnvelope !== undefined ? { multiFloorEnvelope } : {}),
            ...(equipmentSchedule !== undefined ? { equipmentSchedule } : {}),
            ...(pricedBoq !== undefined ? { pricedBoq } : {}),
            ...(programOfWorks !== undefined ? { programOfWorks } : {}),
          },
  };

  return AFSSResultSchema.parse(result);
}

// Re-export all helper functions and types from engine modules
export {
  // units.ts
  FT_TO_M,
  IN_TO_MM,
  GAL_TO_L,
  PSI_TO_BAR,
  FT2_TO_M2,
  PSI_PER_FT_TO_BAR_PER_M,
  GPM_PER_FT2_TO_MM_PER_MIN,
  K_US_TO_K_METRIC,
  GAL_TO_M3,
  ftToM,
  mToFt,
  inToMm,
  mmToIn,
  ft2ToM2,
  m2ToFt2,
  gpmToLpm,
  lpmToGpm,
  psiToBar,
  barToPsi,
  psiPerFtToBarPerM,
  barPerMToPsiPerFt,
  gpmPerFt2ToMmPerMin,
  mmPerMinToGpmPerFt2,
  kUsToKMetric,
  kMetricToKUs,
  fpsToMps,
  mpsToFps,
  galToM3,
  m3ToGal,
  convertUSToSI,
  convertSIToUS,
  roundTankVolumeM3,
  roundTankVolumeGal,
  formatValueForDisplay,
  // geometry.ts
  computeQuickResponseReductionPct,
  computeRemoteAreaGeometry,
  type RemoteAreaGeometry,
  // network.ts
  getActualPipeIdIn,
  resolveCFactor,
  seedBranchNominalSize,
  seedMainNominalSize,
  materializeNetwork,
  type MaterializedNetwork,
  // hydraulics.ts
  hazenWilliamsLossPerFt,
  darcyWeisbachLossPsi,
  elevationLossPsi,
  pipeVelocityFtPerSec,
  velocityPressurePsi,
  sprinklerDischargeFlowGpm,
  resolveActualIdIn,
  resolveHazenWilliamsCFactor,
  getVelocityStatus,
  seedBranchNominalIn,
  seedMainNominalIn,
  solveSingleBranchLine,
  solveTreeHydraulics,
  type SingleBranchSolveParams,
  type SingleBranchSolveResult,
  type RemoteAreaGeometryLike,
  type SynthesizedNetworkLike,
  type TreeHydraulicsResult,
  // valves.ts
  createValveLossItem,
  getValveLabel,
  lookupValveCvLossPsi,
  lookupValveLossPsi,
  evaluateRiserValves,
  type RiserValveEvaluationResult,
  // graphSolver.ts
  resolveMaterialActualIdIn,
  resolveMaterialRoughnessIn,
  resolveEdgeCFactor,
  computeAdjustedFittingsEquivLengthFt,
  validateTreeDagTopology,
  isLegacyTier1PartialGraph,
  solveGeneralTreeDag,
  type TreeDagValidationResult,
  type GraphTreeHydraulicsResult,
  // autoSizer.ts
  AUTO_SIZER_VELOCITY_CAPS_FPS,
  autoSizeGraphTree,
  type AutoSizerSummary,
  type AutoSizeGraphTreeResult,
  // standpipe.ts
  computeCombinedStandpipeDemand,
  type StandpipeDemandPayload,
  type CombinedStandpipeParams,
  type CombinedStandpipeDemandResult,
  // npshAndTank.ts
  GAL_PER_FT3,
  NFPA20_SUCTION_SCH40_ID_IN,
  lookupGenericNpshrFt,
  evaluatePumpSuctionNpsh,
  parseNominalPipeSizeIn,
  computeNfpa22CisternDimensions,
  type NpshEvaluationResult,
  type CisternDimensionsResult,
  type EvaluatePumpSuctionNpshParams,
  type ComputeCisternDimensionsParams,
  // equipment.ts
  NFPA20_STANDARD_PUMPS,
  municipalSupplyPressureAtFlow,
  evaluateMunicipalLowerEnvelopeAtFlow,
  evaluateFirePumpTotalPressureAtFlow,
  sizeEquipmentAndCurves,
  type MunicipalFlowTestPoint,
  type Nfpa20PumpTableRow,
  type DemandPayload,
  type EquipmentPayload,
  type CurvesPayload,
  type SizeEquipmentResult,
  // validator.ts
  validatePreSolve,
  validatePostSolve,
  type PostSolveValidationContext,
  // spatialDetector.ts
  compute3DSegmentLengthFt,
  computeDeflectionAngleDeg,
  detectGraphFittingsAndReducers,
  type Vector3D,
  type SpatialDetectionResult,
  // spatialValidator.ts
  pointToSegmentDistanceFt,
  minDistanceToPolygonWallsFt,
  isPointInPolygon,
  validateSpatialLayout,
  type SpatialViolationItem,
  // sprinklerRecommender.ts
  recommendSprinkler,
  type SprinklerRecommendationResult,
  // Tier 4 modules (griddedSolver, storage, multiPumpAndPrv, boqAndHangers, permitGate)
  validateConnectedGraphTopology,
  solveGriddedNodalMatrix,
  type GriddedTopologyCheckResult,
  type GriddedSolverSummaryResult,
  evaluateHighPiledStorage,
  type StorageDemandResult,
  evaluateMultiPumpAndDrivers,
  evaluateChurnRelief,
  evaluateHighRisePrvZones,
  type MultiPumpResult,
  type ChurnReliefResult,
  type PrvZoneEntry,
  resolvePipeCostPerFt,
  resolveWaterFilledWeightLbPerFt,
  computeBoqSummary,
  computeHangerSeismicSchedule,
  type BoqSummaryResult,
  type HangerSeismicScheduleResult,
  evaluatePermitSubmittalGate,
  type PermitSubmittalStatusResult,
  // Tier 5 modules (multiFloorEnvelope, programOfWorks)
  evaluateMultiFloorEnvelope,
  buildEquipmentSchedule,
  buildPricedBoq,
  buildProgramOfWorks,
  type EquipmentScheduleParams,
  type PricedBoqParams,
  type ProgramOfWorksParams,
  type MultiFloorEnvelopeResult,
  type EquipmentScheduleRow,
  type PricedBoqLine,
  type PricedBoqResult,
  type ProgramOfWorksPhase,
  type ProgramOfWorksResult,
};
