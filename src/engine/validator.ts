import type {
  GuardrailFlag,
  HazardClass,
  HydraulicStepRow,
  PipeScheduleRow,
  ProjectInput,
} from "../schema/afss.schema";
import type { DemandPayload, EquipmentPayload, SizeEquipmentResult } from "./equipment";
import type { RemoteAreaGeometryLike, TreeHydraulicsResult } from "./hydraulics";

// ============================================================================
// NFPA 13 (2022) Spacing & Duration Bounds for Validation
// ============================================================================

const MAX_SPACING_FT_BY_HAZARD: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 15.0,
  OH1: 15.0,
  OH2: 15.0,
  EH1: 12.0,
  EH2: 12.0,
};

const MAX_COVERAGE_FT2_BY_HAZARD: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 225.0,
  OH1: 130.0,
  OH2: 130.0,
  EH1: 100.0,
  EH2: 100.0,
};

const DEFAULT_SPACING_BY_HAZARD: Record<
  Exclude<HazardClass, "STORAGE_OVER_12FT">,
  { sFt: number; lFt: number }
> = {
  LH: { sFt: 15.0, lFt: 15.0 },
  OH1: { sFt: 13.0, lFt: 10.0 },
  OH2: { sFt: 13.0, lFt: 10.0 },
  EH1: { sFt: 10.0, lFt: 10.0 },
  EH2: { sFt: 10.0, lFt: 10.0 },
};

const UPPER_BOUND_DURATION_MIN: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 30,
  OH1: 90,
  OH2: 90,
  EH1: 120,
  EH2: 120,
};

const DEFAULT_TOTAL_HOSE_GPM: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 100,
  OH1: 250,
  OH2: 250,
  EH1: 500,
  EH2: 500,
};

const HIGH_RISE_THRESHOLD_FT = 15.0 / 0.3048; // 49.21259842519685 ft (15.0 m per RA 9514 RIRR)

// ============================================================================
// 1. Pre-Solve Guardrail Validator: validatePreSolve(input)
// ============================================================================

/**
 * Checks all hard BLOCK conditions prior to hydraulic tree execution (GM-20):
 * 1. hazardClass === 'STORAGE_OVER_12FT' (BLOCK_STORAGE_OVER_12FT)
 * 2. ceilingHeightFt !== undefined && ceilingHeightFt > 30.0 (BLOCK_CEILING_OVER_30FT)
 * 3. layout === 'gridded' (BLOCK_GRIDDED_TIER4)
 * 4. frictionModel === 'darcy-weisbach' (BLOCK_DARCY_TIER2)
 * 5. hasUnsprinkleredCombustibleConcealedSpace === true (BLOCK_CONCEALED_SPACE_3000FT2)
 * 6. pipeMaterialId === 'CPVC_SDR13_5' && (systemType === 'dry' || hazardClass === 'EH1' || hazardClass === 'EH2') (BLOCK_CPVC_PROHIBITED_DRY_OR_EH)
 * 7. supply.mode === 'MUNICIPAL' && supply.residualPressurePsi >= supply.staticPressurePsi (BLOCK_MUNICIPAL_PR_GTE_PS)
 * 8. isQuickResponse && systemType === 'wet' && (hazardClass === 'LH' || hazardClass === 'OH1' || hazardClass === 'OH2') && ceilingHeightFt === undefined (BLOCK_QR_MISSING_CEILING_HEIGHT)
 * 9. Spacing S > S_max or L > S_max or S * L > A_{s,max} (BLOCK_SPACING_EXCEEDS_NFPA13_MAX)
 * 10. heuristics.velocityCautionFtPerSec >= heuristics.velocityCriticalFtPerSec (BLOCK_INVALID_VELOCITY_THRESHOLDS)
 */
export function validatePreSolve(input: ProjectInput): GuardrailFlag[] {
  const flags: GuardrailFlag[] = [];

  // 1. Storage over 12 ft (3.66 m)
  if (input.hazardClass === "STORAGE_OVER_12FT") {
    flags.push({
      code: "BLOCK_STORAGE_OVER_12FT",
      severity: "BLOCK",
      title: "High-Piled Storage (> 12 ft / 3.66 m) Outside Tier 1 CMDA Scope",
      message:
        "High-piled storage above 12 ft (3.66 m) is governed by NFPA 13 Chapters 20–25 (CMDA commodity classes, CMSA, ESFR, and in-rack sprinklers), which cannot be sized using Occupancy Hazard density/area curves.",
      citation: "NFPA 13 (2022) §4.3.1.4 & Chapters 20–25",
      remediation:
        "Select Light, Ordinary, or Extra Hazard for non-storage or Miscellaneous Storage <= 12 ft, or upgrade to Tier 4 for ESFR/CMSA/in-rack storage calculations.",
    });
  }

  // 2. Ceiling height > 30.0 ft (9.14 m)
  if (input.ceilingHeightFt !== undefined && input.ceilingHeightFt > 30.0) {
    flags.push({
      code: "BLOCK_CEILING_OVER_30FT",
      severity: "BLOCK",
      title: "Ceiling Height Exceeds 30 ft (9.14 m) CMDA Limit",
      message: `Entered ceiling height (${input.ceilingHeightFt.toFixed(1)} ft) exceeds the 30.0 ft (9.14 m) practical ceiling limit for standard spray CMDA feasibility without CMSA/ESFR or high-challenge design curves.`,
      citation: "NFPA 13 (2022) §19.2.3.1.1 & Chapter 20",
      remediation: "Reduce ceiling height to <= 30.0 ft (9.14 m) or use Tier 4 CMSA/ESFR design curves.",
    });
  }

  // 3. Gridded / looped layout (Tier 4 hook)
  if (input.layout === "gridded") {
    flags.push({
      code: "BLOCK_GRIDDED_TIER4",
      severity: "BLOCK",
      title: "Gridded / Looped Pipe Network Requires Tier 4 Hardy Cross Solver",
      message:
        "Gridded and looped networks require iterative Hardy Cross / Newton-Raphson loop balancing and peaking remote area translation.",
      citation: "NFPA 13 (2022) §28.2.4.3",
      remediation:
        'Switch layout to "tree" for Tier 1 end-fed tree sizing or unlock the Tier 4 nodal matrix solver.',
    });
  }

  // 4. Darcy-Weisbach antifreeze friction model (Tier 2 hook)
  if (input.frictionModel === "darcy-weisbach") {
    flags.push({
      code: "BLOCK_DARCY_TIER2",
      severity: "BLOCK",
      title: "Darcy-Weisbach Antifreeze Solver Requires Tier 2 Engine",
      message:
        "Antifreeze systems > 40 gal (150 L) require Darcy-Weisbach temperature-dependent viscosity and density pipe segment solving in Tier 2.",
      citation: "NFPA 13 (2022) §28.2.2.1.3",
      remediation: 'Switch frictionModel to "hazen-williams" for water-filled or dry-pipe systems.',
    });
  }

  // 5. Unsprinklered combustible concealed spaces requiring 3000 ft² design area
  if (input.hasUnsprinkleredCombustibleConcealedSpace === true) {
    flags.push({
      code: "BLOCK_CONCEALED_SPACE_3000FT2",
      severity: "BLOCK",
      title: "Unsprinklered Combustible Concealed Space Requires 3,000 ft² Design Area Rule",
      message:
        "Buildings with unsprinklered combustible concealed spaces fail the §19.2.3.1.5.2 exception criteria and require a minimum 3,000 ft² (278.7 m²) hydraulic design area.",
      citation: "NFPA 13 (2022) §19.2.3.1.5.2",
      remediation:
        "Provide sprinkler protection inside the concealed space or uncheck the unsprinklered combustible concealed space flag if an NFPA 13 §9.2.1 exemption applies.",
    });
  }

  // 6. CPVC prohibited in Dry Pipe or Extra Hazard (EH1/EH2)
  if (
    input.pipeMaterialId === "CPVC_SDR13_5" &&
    (input.systemType === "dry" || input.hazardClass === "EH1" || input.hazardClass === "EH2")
  ) {
    flags.push({
      code: "BLOCK_CPVC_PROHIBITED_DRY_OR_EH",
      severity: "BLOCK",
      title: "CPVC Pipe Prohibited in Dry-Pipe or Extra Hazard Systems",
      message:
        "ASTM F442 / UL 1821 listed CPVC fire sprinkler pipe is restricted to wet-pipe Light Hazard (and specifically listed Ordinary Hazard) occupancies and cannot be used in dry-pipe or Extra Hazard systems.",
      citation: "NFPA 13 (2022) §7.3.2 & UL 1821 Listing",
      remediation:
        "Change pipe material to Black Steel (Schedule 40 or Schedule 10) or Galvanized Steel Schedule 40.",
    });
  }

  // 7. Invalid municipal flow test: P_R >= P_S
  if (
    input.supply.mode === "MUNICIPAL" &&
    input.supply.residualPressurePsi >= input.supply.staticPressurePsi
  ) {
    flags.push({
      code: "BLOCK_MUNICIPAL_PR_GTE_PS",
      severity: "BLOCK",
      title: "Invalid Municipal Hydrant Flow Test (Residual >= Static Pressure)",
      message: `Municipal residual pressure (${input.supply.residualPressurePsi} psi) must be strictly less than static pressure (${input.supply.staticPressurePsi} psi) during flow Q_F.`,
      citation: "NFPA 13 (2022) §28.2.1 & NFPA 291",
      remediation: "Enter a valid hydrant flow test where residual pressure P_R < static pressure P_S.",
    });
  }

  // 8. Quick-Response checked on eligible wet LH/OH system without ceilingHeightFt
  if (
    input.isQuickResponse &&
    input.systemType === "wet" &&
    (input.hazardClass === "LH" || input.hazardClass === "OH1" || input.hazardClass === "OH2") &&
    input.ceilingHeightFt === undefined
  ) {
    flags.push({
      code: "BLOCK_QR_MISSING_CEILING_HEIGHT",
      severity: "BLOCK",
      title: "Ceiling Height Required for Quick-Response Design Area Reduction",
      message:
        "NFPA 13 §19.2.3.2.3.1 Quick-Response area reduction depends directly on ceiling height h (10 ft <= h <= 20 ft) and cannot assume a silent default.",
      citation: "NFPA 13 (2022) §19.2.3.2.3.1 & Figure 19.2.3.2.3.1",
      remediation: "Enter the ceiling height (ft / m) or uncheck Quick-Response (QR) Sprinklers.",
    });
  }

  // 9. Sprinkler spacing S > S_max or L > S_max or S * L > A_{s,max}
  if (input.hazardClass !== "STORAGE_OVER_12FT") {
    const haz = input.hazardClass;
    const defSp = DEFAULT_SPACING_BY_HAZARD[haz];
    const sFt =
      input.network.kind === "idealized-tree" ? (input.network.spacingAlongBranchFt ?? defSp.sFt) : defSp.sFt;
    const lFt =
      input.network.kind === "idealized-tree"
        ? (input.network.spacingBetweenBranchesFt ?? defSp.lFt)
        : defSp.lFt;

    // NFPA 13 Table 10.2.4.2.1(c): EH allows 130 ft² / 15 ft spacing if design density < 0.25 gpm/ft²
    const effDensity =
      input.designDensityGpmPerFt2Override ??
      (haz === "LH" ? 0.1 : haz === "OH1" ? 0.15 : haz === "OH2" ? 0.2 : haz === "EH1" ? 0.3 : 0.4);
    const sMaxFt =
      (haz === "EH1" || haz === "EH2") && effDensity < 0.25 ? 15.0 : MAX_SPACING_FT_BY_HAZARD[haz];
    const asMaxFt2 =
      (haz === "EH1" || haz === "EH2") && effDensity < 0.25 ? 130.0 : MAX_COVERAGE_FT2_BY_HAZARD[haz];
    const coverageFt2 = sFt * lFt;

    if (sFt > sMaxFt + 1e-9 || lFt > sMaxFt + 1e-9 || coverageFt2 > asMaxFt2 + 1e-9) {
      flags.push({
        code: "BLOCK_SPACING_EXCEEDS_NFPA13_MAX",
        severity: "BLOCK",
        title: "Sprinkler Spacing or Protection Area Exceeds NFPA 13 Maximum",
        message: `Spacing ${sFt} ft x ${lFt} ft (${coverageFt2.toFixed(1)} ft²) exceeds NFPA 13 limit for ${haz} (max distance ${sMaxFt} ft, max coverage ${asMaxFt2} ft²).`,
        citation: "NFPA 13 (2022) Tables 10.2.4.2.1(a)–(c)",
        remediation: `Reduce sprinkler spacing S and L to <= ${sMaxFt} ft and head coverage S x L to <= ${asMaxFt2} ft².`,
      });
    }
  }

  // 10. Invalid advisory velocity thresholds (caution >= critical)
  if (input.heuristics.velocityCautionFtPerSec >= input.heuristics.velocityCriticalFtPerSec) {
    flags.push({
      code: "BLOCK_INVALID_VELOCITY_THRESHOLDS",
      severity: "BLOCK",
      title: "Invalid Velocity Threshold Configuration",
      message: `Velocity caution threshold (${input.heuristics.velocityCautionFtPerSec} ft/s) must be strictly less than critical velocity threshold (${input.heuristics.velocityCriticalFtPerSec} ft/s).`,
      citation: "Engineering Configuration Guardrail (GM-11)",
      remediation:
        "Set velocityCautionFtPerSec < velocityCriticalFtPerSec (default 20.0 ft/s caution, 32.0 ft/s critical).",
    });
  }

  return flags;
}

// ============================================================================
// 2. Post-Solve Guardrail & Warning Validator: validatePostSolve(...)
// ============================================================================

export interface PostSolveValidationContext {
  input: ProjectInput;
  remoteArea?: RemoteAreaGeometryLike;
  hydraulics?: TreeHydraulicsResult;
  equipmentResult?: SizeEquipmentResult;
  demand?: DemandPayload;
  equipment?: EquipmentPayload;
  hydraulicSteps?: HydraulicStepRow[];
  pipeSchedule?: PipeScheduleRow[];
}

/**
 * Checks post-solve BLOCK (`Q_pump_demand > 5000`) and all WARN conditions (§4.2, GM-06..GM-20):
 * - BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP (Q_pump_demand > 5000 gpm)
 * - Velocity > 20 ft/s (caution) / > 32 ft/s (critical)
 * - Suction velocity > 15 ft/s at 150% rated pump flow (NFPA 20 §4.16.3.2)
 * - Water supply duration stepped down below upper bound (NFPA 13 §19.2.3.1.2.1)
 * - High-rise elevation >= 49.21 ft (15.0 m) or storeys >= 4 standpipe exclusion (GM-07)
 * - CPVC in OH1 / OH2 (NFPA 13 §7.3.2 / UL 1821 listing warning)
 * - Total churn discharge pressure > 175 psi / > 250 psi
 * - Main run L_run <= active cross main length L_cm
 * - Inside hose clamped to total hose allowance
 * - Municipal supply booster pump fallback (GM-19)
 * - Municipal residual pressure < 20 psi (NFPA 20 §4.16.3.4)
 * - Manual overrides of design density, base area, total hose, duration, or C-factor
 */
export function validatePostSolve(
  arg1: ProjectInput | PostSolveValidationContext,
  arg2?: TreeHydraulicsResult | SizeEquipmentResult,
  arg3?: SizeEquipmentResult,
): GuardrailFlag[] {
  let input: ProjectInput;
  let hydraulics: TreeHydraulicsResult | undefined;
  let demand: DemandPayload | undefined;
  let equipment: EquipmentPayload | undefined;
  let hydraulicSteps: HydraulicStepRow[] = [];
  let remoteArea: RemoteAreaGeometryLike | undefined;

  if ("schemaVersion" in arg1 && "hazardClass" in arg1) {
    input = arg1;
    if (arg2 && "hydraulicSteps" in arg2 && "sprinklerFlowGpm" in arg2) {
      hydraulics = arg2;
      hydraulicSteps = arg2.hydraulicSteps;
      remoteArea = arg2.remoteArea;
    } else if (arg2 && "demand" in arg2 && "equipment" in arg2) {
      demand = arg2.demand;
      equipment = arg2.equipment;
    }
    if (arg3) {
      demand = arg3.demand;
      equipment = arg3.equipment;
    }
  } else {
    input = arg1.input;
    hydraulics = arg1.hydraulics;
    remoteArea = arg1.remoteArea ?? arg1.hydraulics?.remoteArea;
    demand = arg1.demand ?? arg1.equipmentResult?.demand;
    equipment = arg1.equipment ?? arg1.equipmentResult?.equipment;
    hydraulicSteps = arg1.hydraulicSteps ?? arg1.hydraulics?.hydraulicSteps ?? [];
  }

  const flags: GuardrailFlag[] = [];

  // 1. Hard BLOCK: Pump demand exceeds single NFPA 20 centrifugal pump capacity (> 5000 gpm)
  const pumpDemandGpm = demand?.pumpDemandFlowGpm ?? hydraulics?.sprinklerFlowGpm ?? 0;
  if (pumpDemandGpm > 5000.0) {
    flags.push({
      code: "BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP",
      severity: "BLOCK",
      title: "Pump Flow Demand Exceeds Maximum Single NFPA 20 Pump Rating (5,000 GPM)",
      message: `Total fire pump demand (${pumpDemandGpm.toFixed(1)} gpm) exceeds the maximum standard single centrifugal fire pump rating of 5,000 gpm in NFPA 20 Table 4.22(a).`,
      citation: "NFPA 20 (2022) §4.10.1 & Table 4.22(a)",
      remediation:
        "Subdivide the system into multiple zones or use Tier 4 multi-pump parallel fire pump sizing.",
    });
  }

  // 2. Pipe Velocity Warnings (> caution 20 ft/s and > critical 32 ft/s)
  const cautionV = input.heuristics.velocityCautionFtPerSec;
  const criticalV = input.heuristics.velocityCriticalFtPerSec;
  const maxStepVelocity =
    hydraulicSteps.length > 0 ? Math.max(...hydraulicSteps.map((s) => s.velocityFtPerSec)) : 0;

  if (maxStepVelocity > criticalV) {
    flags.push({
      code: "WARN_VELOCITY_CRITICAL_32FPS",
      severity: "WARN",
      title: `Critical Pipe Velocity Exceeded (> ${criticalV.toFixed(1)} ft/s)`,
      message: `Maximum segment fluid velocity reaches ${maxStepVelocity.toFixed(2)} ft/s, exceeding the critical threshold of ${criticalV.toFixed(1)} ft/s (9.75 m/s) and causing severe friction loss and water-hammer risk.`,
      citation: "Engineering Hydraulic Heuristic (GM-11)",
      remediation:
        "Upsize the overridden branch or main nominal pipe diameter in Input Level 3 or reset pipe sizes to Auto.",
    });
  } else if (maxStepVelocity > cautionV) {
    flags.push({
      code: "WARN_VELOCITY_CAUTION_20FPS",
      severity: "WARN",
      title: `High Pipe Velocity Advisory (> ${cautionV.toFixed(1)} ft/s)`,
      message: `Maximum segment fluid velocity reaches ${maxStepVelocity.toFixed(2)} ft/s, exceeding the recommended ${cautionV.toFixed(1)} ft/s (6.10 m/s) advisory threshold.`,
      citation: "Engineering Hydraulic Heuristic (GM-11)",
      remediation:
        "Consider upsizing the affected pipe group in Input Level 3 to reduce friction loss gradient.",
    });
  }

  // 3. NFPA 20 §4.16.3.2 Suction Velocity > 15 ft/s at 150% rated pump flow
  if (equipment?.firePumpRequired && equipment.suctionVelocityAt150PctFtPerSec > 15.0) {
    flags.push({
      code: "WARN_SUCTION_VELOCITY_OVER_15FPS",
      severity: "WARN",
      title: "Fire Pump Suction Velocity Exceeds 15 ft/s at 150% Rated Flow",
      message: `Suction pipe velocity at 150% rated capacity (${equipment.overload150FlowGpm.toFixed(0)} gpm) is ${equipment.suctionVelocityAt150PctFtPerSec.toFixed(2)} ft/s, exceeding the NFPA 20 §4.16.3.2 maximum of 15.0 ft/s (4.57 m/s).`,
      citation: "NFPA 20 (2022) §4.16.3.2 & Table 4.22(a)",
      remediation: `Upsize the pump suction header to at least ${equipment.minSuctionPipeNominalIn}" nominal diameter.`,
    });
  }

  // 4. Water Supply Duration stepped down below upper bound (GM-06)
  if (input.hazardClass !== "STORAGE_OVER_12FT") {
    const upperDuration = UPPER_BOUND_DURATION_MIN[input.hazardClass];
    const activeDuration = demand?.durationMinutes ?? input.durationMinutesOverride ?? upperDuration;
    if (activeDuration < upperDuration) {
      flags.push({
        code: "WARN_DURATION_LOWER_BOUND_SUPERVISION",
        severity: "WARN",
        title: "Reduced Water Supply Duration Requires Constantly Attended Supervision",
        message: `Water supply duration is stepped down to ${activeDuration} min (below the ${upperDuration} min upper bound for ${input.hazardClass}). Requires AHJ acceptance & constantly attended waterflow alarm supervision.`,
        citation: "NFPA 13 (2022) Table 19.2.3.1.2 & §19.2.3.1.2.1",
        remediation: `Use ${upperDuration} min duration unless constantly attended waterflow alarm supervision is provided and accepted by the BFP / AHJ.`,
      });
    }
  }

  // 5. High-Rise Elevation >= 15.0 m (49.21 ft) or Storeys >= 4 Standpipe Exclusion (GM-07)
  const hMaxFt =
    input.network.kind === "idealized-tree"
      ? input.network.highestSprinklerElevFt
      : Math.max(0, ...input.network.nodes.map((n) => n.zFt));
  const storeys = input.projectMeta?.buildingStoreys;

  if (hMaxFt >= HIGH_RISE_THRESHOLD_FT - 0.005 || (storeys !== undefined && storeys >= 4)) {
    flags.push({
      code: "WARN_STANDPIPE_NOT_INCLUDED_TIER1",
      severity: "WARN",
      title: "Standpipe Demand (NFPA 14 / RA 9514 §10.2.6.6) Not Included in Tier 1",
      message:
        "Standpipe demand (NFPA 14 / RA 9514 §10.2.6.6) not included in Tier 1. Buildings with highest floor/sprinkler elevation >= 15.0 m (49.21 ft) or >= 4 storeys typically require wet/combination standpipe risers (500 gpm first + 250 gpm additional @ 100 psi top outlet).",
      citation: "RA 9514 RIRR (2019) §10.2.6.6 & NFPA 14 (2019)",
      remediation:
        "Account for combined standpipe flow and 100 psi residual pressure separately, or use the Tier 2 combined standpipe solver.",
    });
  }

  // 6. CPVC in Ordinary Hazard (OH1 / OH2) Listing Advisory (GM-20, GM-21)
  if (
    input.pipeMaterialId === "CPVC_SDR13_5" &&
    (input.hazardClass === "OH1" || input.hazardClass === "OH2")
  ) {
    flags.push({
      code: "WARN_CPVC_ORDINARY_HAZARD_LISTING",
      severity: "WARN",
      title: "CPVC in Ordinary Hazard Requires Specific Listing & Thermal Barrier Compliance",
      message:
        "CPVC SDR 13.5 piping in Ordinary Hazard (OH1/OH2) is permitted only where specifically listed for OH installation with approved ceiling thermal barriers and compartmentation.",
      citation: "NFPA 13 (2022) §7.3.2 & UL 1821 Listing",
      remediation: "Verify UL 1821 Ordinary Hazard listing constraints or switch to Black Steel Schedule 40.",
    });
  }

  // 7. Churn Total Discharge Pressure > 175 psi / > 250 psi (GM-20)
  const churnTotalPsi = equipment?.churnTotalDischargePressurePsi ?? 0;
  if (churnTotalPsi > 250.0) {
    flags.push({
      code: "WARN_PRESSURE_EXCEEDS_250_PSI",
      severity: "WARN",
      title: "System Churn Discharge Pressure Exceeds 250 PSI High-Pressure Limit",
      message: `Estimated total discharge pressure at pump churn (${churnTotalPsi.toFixed(1)} psi) exceeds 250.0 psi (17.2 bar), surpassing extra-heavy listed sprinkler and fitting ratings.`,
      citation: "NFPA 13 (2022) §7.2.3 & NFPA 20 (2022) §4.20",
      remediation:
        "Provide pressure-regulating valves, lower pump rated net pressure, or split into vertical pressure zones.",
    });
  } else if (churnTotalPsi > 175.0) {
    flags.push({
      code: "WARN_PRESSURE_EXCEEDS_175_PSI",
      severity: "WARN",
      title: "System Churn Discharge Pressure Exceeds 175 PSI Standard Component Rating",
      message: `Estimated total discharge pressure at pump churn (${churnTotalPsi.toFixed(1)} psi) exceeds the standard 175.0 psi (12.1 bar) working pressure rating of standard-listed sprinklers, valves, and CPVC pipe.`,
      citation: "NFPA 13 (2022) §7.2.3 & Table 7.2.2.1",
      remediation:
        "Specify 250-psi/300-psi high-pressure listed components and valves, or reduce pump shutoff pressure.",
    });
  }

  // 8. Main Run L_run <= Active Cross-Main Length L_cm (GM-20)
  if (input.network.kind === "idealized-tree" && remoteArea) {
    const activeCrossMainLengthFt = Math.max(
      0,
      (remoteArea.activeBranchLines - 1) * remoteArea.spacingBetweenBranchesFt,
    );
    if (input.network.mainRunFt <= activeCrossMainLengthFt) {
      flags.push({
        code: "WARN_MAIN_RUN_SHORTER_THAN_CROSS_MAIN",
        severity: "WARN",
        title: "Total Main Run Shorter Than or Equal to Active Cross-Main Span",
        message: `Entered Riser-to-Remote-Area Main Run (${input.network.mainRunFt.toFixed(1)} ft) is <= the active cross-main span (${activeCrossMainLengthFt.toFixed(1)} ft), leaving 0 ft for the Feed Main.`,
        citation: "Network Geometry Consistency Check (GM-12)",
        remediation: `Increase Riser-to-Remote-Area Main Run above ${activeCrossMainLengthFt.toFixed(1)} ft to include feed-main friction loss.`,
      });
    }
  }

  // 9. Inside Hose Allowance Clamped to Total Hose Allowance (GM-08)
  if (input.hazardClass !== "STORAGE_OVER_12FT") {
    const totalHoseGpm = input.totalHoseAllowanceGpmOverride ?? DEFAULT_TOTAL_HOSE_GPM[input.hazardClass];
    if (input.insideHoseAllowanceGpm > totalHoseGpm) {
      flags.push({
        code: "WARN_INSIDE_HOSE_CLAMPED_TO_TOTAL",
        severity: "WARN",
        title: "Inside Hose Allowance Clamped to Total Hose Stream Allowance",
        message: `Selected inside hose allowance (${input.insideHoseAllowanceGpm} gpm) exceeded total hose stream allowance (${totalHoseGpm} gpm) and was clamped to ${totalHoseGpm} gpm.`,
        citation: "NFPA 13 (2022) §19.2.3.1.5.1",
        remediation: "Reduce inside hose allowance or increase total hose allowance override.",
      });
    }
  }

  // 10. Municipal Booster Pump Fallback & Municipal Residual < 20 psi (GM-19)
  if (input.supply.mode === "MUNICIPAL" && equipment?.municipalEvaluation) {
    if (!equipment.municipalEvaluation.passesWithMargin) {
      flags.push({
        code: "WARN_MUN_BOOSTER_FALLBACK",
        severity: "WARN",
        title: "Municipal Supply Insufficient Alone — Booster Fire Pump Sized",
        message: `Available municipal pressure at total demand (${equipment.municipalEvaluation.availablePressureAtDemandPsi.toFixed(1)} psi) does not meet required demand + safety margin. Sized a booster fire pump using positive suction pressure.`,
        citation: "NFPA 13 (2022) §28.2.1 & NFPA 20 (2022) §4.16.3.4",
        remediation:
          "Install the recommended booster fire pump (or dedicated break tank + fire pump if required by local water utility).",
      });
    }

    if (equipment.municipalEvaluation.availablePressureAtDemandPsi < 20.0) {
      flags.push({
        code: "WARN_MUN_RESIDUAL_BELOW_20PSI",
        severity: "WARN",
        title: "Municipal Residual Pressure Drops Below 20 PSI Minimum Limit",
        message: `Municipal supply pressure at total demand drops to ${equipment.municipalEvaluation.availablePressureAtDemandPsi.toFixed(1)} psi (< 20.0 psi minimum required by NFPA 20 §4.16.3.4 to prevent public main backflow/collapse).`,
        citation: "NFPA 20 (2022) §4.16.3.4",
        remediation: "Provide an on-site break tank / cistern rather than direct municipal suction boosting.",
      });
    }
  }

  // 11. Manual Code Overrides (Density, Base Area, Total Hose, Duration, C-Factor)
  const overriddenFields: string[] = [];
  if (input.designDensityGpmPerFt2Override !== undefined) {
    overriddenFields.push(`Design Density (${input.designDensityGpmPerFt2Override} gpm/ft²)`);
  }
  if (input.baseDesignAreaFt2Override !== undefined) {
    overriddenFields.push(`Base Design Area (${input.baseDesignAreaFt2Override} ft²)`);
  }
  if (input.totalHoseAllowanceGpmOverride !== undefined) {
    overriddenFields.push(`Total Hose Allowance (${input.totalHoseAllowanceGpmOverride} gpm)`);
  }
  if (input.durationMinutesOverride !== undefined) {
    overriddenFields.push(`Water Supply Duration (${input.durationMinutesOverride} min)`);
  }
  if (input.cFactorOverride !== undefined) {
    overriddenFields.push(`Hazen-Williams C-Factor (C=${input.cFactorOverride})`);
  }

  if (overriddenFields.length > 0) {
    flags.push({
      code: "WARN_MANUAL_CODE_OVERRIDE_ACTIVE",
      severity: "WARN",
      title: "Manual Engineering Override Active on Code Default Parameter(s)",
      message: `Custom user overrides applied to: ${overriddenFields.join(", ")}. Calculation deviates from standard NFPA 13 table defaults.`,
      citation: "NFPA 13 (2022) Chapter 19 & Chapter 28 (Audit Traceability GM-20)",
      remediation:
        "Document engineering justification for all overridden parameters in the PME submittal notes, or reset fields to Auto.",
    });
  }

  return flags;
}
