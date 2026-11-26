import pipesCatalog from "../data/catalogs/pipes.json";
import nfpa20Data from "../data/standards/nfpa20-2022.json";
import nfpa22Data from "../data/standards/nfpa22-2023.json";
import type {
  AFSSResult,
  Nfpa20NominalPipeSize,
  ProjectInput,
  SuctionAndTankSpec,
} from "../schema/afss.schema";
import { darcyWeisbachLossPsi, hazenWilliamsLossPerFt } from "./hydraulics";

// ============================================================================
// NFPA 20 (2022) Pump Suction NPSHa vs. NPSHr & NFPA 22 (2023) Concrete Cistern
// Auto-Dimensioning Module (L0-LOCKED, GM-34)
// ============================================================================

/** Exact US gallons per cubic foot: 1 ft³ = 1728 / 231 gal = 7.480519480519481 */
export const GAL_PER_FT3 = nfpa22Data.cisternDefaults.gallonsPerCubicFoot;

const PSI_TO_FT_WATER = 2.31;
const DEFAULT_GENERIC_NPSHR_FT = 14.0;
const NPSH_CAVITATION_SAFETY_MARGIN_FT = nfpa20Data.limits.npshSafetyMarginFt ?? 2.0;
const DEFAULT_SUCTION_PIPE_LENGTH_FT = 25.0;
const DEFAULT_BAROMETRIC_PSI = 14.7;
const DEFAULT_VAPOR_PRESSURE_PSI = 0.5;
const DEFAULT_STATIC_HEAD_FT = 4.0;
const DEFAULT_WATER_DENSITY_LB_PER_FT3 = 62.4;
const DEFAULT_WATER_VISCOSITY_CP = 1.0;
const DEFAULT_TANK_ASPECT_RATIO = nfpa22Data.cisternDefaults.defaultAspectRatio;
const DEFAULT_TANK_EFFECTIVE_DEPTH_FT = nfpa22Data.cisternDefaults.defaultEffectiveDepthFt; // 3.0 / 0.3048 = 9.84251968503937 ft
const DEFAULT_TANK_DEAD_ZONE_FT = nfpa22Data.cisternDefaults.suctionDeadZoneFt;
const MIN_FREEBOARD_FT = nfpa22Data.cisternDefaults.minFreeboardFt;
const VORTEX_PLATE_MULTIPLIER = nfpa22Data.cisternDefaults.vortexPlateWidthMultiplier;
const MIN_VORTEX_PLATE_WIDTH_IN = nfpa22Data.cisternDefaults.minVortexPlateWidthIn;

/** ASME B36.10M Schedule 40 actual internal diameters (in) for all NFPA 20 pipe sizes (1"–16"). */
export const NFPA20_SUCTION_SCH40_ID_IN: Record<Nfpa20NominalPipeSize, number> = {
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

export type NpshEvaluationResult = NonNullable<NonNullable<AFSSResult["payload"]>["npshEvaluation"]>;

export type CisternDimensionsResult = NonNullable<NonNullable<AFSSResult["payload"]>["cisternDimensions"]>;

export interface EvaluatePumpSuctionNpshParams {
  input: ProjectInput;
  ratedFlowGpm: number;
  minSuctionNominalIn: Nfpa20NominalPipeSize;
  cFactor: number;
}

export interface ComputeCisternDimensionsParams {
  effectiveVolumeGal: number;
  suctionNominalIn: Nfpa20NominalPipeSize;
  suction?: SuctionAndTankSpec;
}

/**
 * Looks up generic NFPA 20 pump NPSHr (ft) at 150% rated flow from `nfpa20-2022.json`
 * (`npshrByRatedFlowFt`). Falls back to `14.0 ft` when invalid or absent.
 */
export function lookupGenericNpshrFt(ratedFlowGpm: number): number {
  if (!Number.isFinite(ratedFlowGpm) || ratedFlowGpm <= 0) {
    return DEFAULT_GENERIC_NPSHR_FT;
  }

  const table = nfpa20Data.npshrByRatedFlowFt as Record<string, number> | undefined;
  if (!table) {
    return DEFAULT_GENERIC_NPSHR_FT;
  }

  const exactVal = table[String(ratedFlowGpm)];
  if (typeof exactVal === "number" && Number.isFinite(exactVal)) {
    return exactVal;
  }

  const entries = Object.entries(table)
    .map(([key, val]) => ({ flow: Number(key), npshr: val }))
    .filter((e) => Number.isFinite(e.flow) && typeof e.npshr === "number" && Number.isFinite(e.npshr))
    .sort((a, b) => a.flow - b.flow);

  if (entries.length === 0) {
    return DEFAULT_GENERIC_NPSHR_FT;
  }

  const ceilingEntry = entries.find((e) => e.flow >= ratedFlowGpm);
  return ceilingEntry ? ceilingEntry.npshr : entries[entries.length - 1].npshr;
}

/**
 * Evaluates Net Positive Suction Head Available (NPSHa) vs. Required (NPSHr)
 * at 150% of rated fire pump capacity per NFPA 20 (2022) & GM-34.
 */
export function evaluatePumpSuctionNpsh(params: EvaluatePumpSuctionNpshParams): NpshEvaluationResult {
  const { input, ratedFlowGpm, minSuctionNominalIn, cFactor } = params;

  const overload150FlowGpm = 1.5 * Math.max(0, ratedFlowGpm);
  const suctionNominalIn: Nfpa20NominalPipeSize = input.suction?.suctionNominalIn ?? minSuctionNominalIn;
  const idIn = NFPA20_SUCTION_SCH40_ID_IN[suctionNominalIn];

  const suctionPipeLengthFt = input.suction?.suctionPipeLengthFt ?? DEFAULT_SUCTION_PIPE_LENGTH_FT;
  const fittingMultiplier = Math.max(1.0, input.heuristics.fittingMultiplier);
  const effectiveLengthFt = suctionPipeLengthFt * fittingMultiplier;

  let dPSuctionPsi: number;
  if (input.frictionModel === "darcy-weisbach") {
    const densityLbPerFt3 = input.fluid?.densityLbPerFt3 ?? DEFAULT_WATER_DENSITY_LB_PER_FT3;
    const viscosityCp = input.fluid?.dynamicViscosityCp ?? DEFAULT_WATER_VISCOSITY_CP;
    const roughnessIn = pipesCatalog.materials.BLACK_STEEL_SCH40.roughnessIn;
    dPSuctionPsi = darcyWeisbachLossPsi(
      overload150FlowGpm,
      effectiveLengthFt,
      idIn,
      densityLbPerFt3,
      viscosityCp,
      roughnessIn,
    );
  } else {
    dPSuctionPsi = hazenWilliamsLossPerFt(overload150FlowGpm, cFactor, idIn) * effectiveLengthFt;
  }

  const suctionFrictionLossFt = dPSuctionPsi * PSI_TO_FT_WATER;
  const barometricPsi = input.suction?.barometricPressurePsi ?? DEFAULT_BAROMETRIC_PSI;
  const vaporPsi = input.suction?.vaporPressurePsi ?? DEFAULT_VAPOR_PRESSURE_PSI;
  const staticHeadFt = input.suction?.staticLiftFt ?? DEFAULT_STATIC_HEAD_FT;

  const npshAvailableFt = (barometricPsi - vaporPsi) * PSI_TO_FT_WATER + staticHeadFt - suctionFrictionLossFt;
  const npshRequiredFt = input.suction?.npshRequiredFtOverride ?? lookupGenericNpshrFt(ratedFlowGpm);
  const npshMarginFt = npshAvailableFt - npshRequiredFt;
  const cavitationRisk = npshAvailableFt < npshRequiredFt + NPSH_CAVITATION_SAFETY_MARGIN_FT;

  return {
    npshAvailableFt,
    npshRequiredFt,
    npshMarginFt,
    suctionFrictionLossFt,
    staticHeadFt,
    cavitationRisk,
  };
}

/**
 * Parses an NFPA 20 nominal pipe size string (e.g., "6" -> 6, "3-1/2" -> 3.5) to inches.
 */
export function parseNominalPipeSizeIn(nominalIn: Nfpa20NominalPipeSize): number {
  const trimmed = nominalIn.trim();
  const dashIdx = trimmed.indexOf("-");
  if (dashIdx !== -1) {
    const whole = Number(trimmed.slice(0, dashIdx));
    const [numStr, denStr] = trimmed.slice(dashIdx + 1).split("/");
    const num = Number(numStr);
    const den = Number(denStr);
    if (Number.isFinite(whole) && Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return whole + num / den;
    }
  }
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 6.0;
}

/**
 * Computes NFPA 22 (2023) rectangular concrete fire water cistern dimensions
 * (L × W × H_eff, freeboard, dead zone, gross volume, and anti-vortex plate width).
 */
export function computeNfpa22CisternDimensions(
  params: ComputeCisternDimensionsParams,
): CisternDimensionsResult {
  const { effectiveVolumeGal, suctionNominalIn, suction } = params;

  const aspectRatio = suction?.tankAspectRatio ?? DEFAULT_TANK_ASPECT_RATIO;
  const effectiveDepthFt = suction?.tankEffectiveDepthFt ?? DEFAULT_TANK_EFFECTIVE_DEPTH_FT;
  const freeboardPct = suction?.tankFreeboardPct ?? nfpa22Data.tier2Hooks.defaultFreeboardPct;

  const effectiveVolFt3 = Math.max(1.0, effectiveVolumeGal) / GAL_PER_FT3;
  const planAreaFt2 = effectiveVolFt3 / effectiveDepthFt;
  const widthFt = Math.sqrt(planAreaFt2 / aspectRatio);
  const lengthFt = aspectRatio * widthFt;

  const freeboardFt = Math.max((freeboardPct / 100.0) * effectiveDepthFt, MIN_FREEBOARD_FT);
  const deadZoneFt = DEFAULT_TANK_DEAD_ZONE_FT;
  const totalDepthFt = effectiveDepthFt + freeboardFt + deadZoneFt;
  const grossVolumeGal = lengthFt * widthFt * totalDepthFt * GAL_PER_FT3;

  const suctionNomNum = parseNominalPipeSizeIn(suctionNominalIn);
  const vortexPlateMinWidthIn = Math.max(MIN_VORTEX_PLATE_WIDTH_IN, VORTEX_PLATE_MULTIPLIER * suctionNomNum);

  return {
    effectiveVolumeGal: Math.max(0, effectiveVolumeGal),
    grossVolumeGal,
    lengthFt,
    widthFt,
    effectiveDepthFt,
    freeboardFt,
    deadZoneFt,
    totalDepthFt,
    aspectRatio,
    vortexPlateMinWidthIn,
  };
}
