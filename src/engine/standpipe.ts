import nfpa14Data from "../data/standards/nfpa14-2019.json";
import type { AFSSResult, NominalPipeSize, ProjectInput } from "../schema/afss.schema";
import { hazenWilliamsLossPerFt, resolveActualIdIn } from "./hydraulics";

// ============================================================================
// NFPA 14 (2019) §7.10.1.1 / §7.10.1.1.5 / §7.10.1.3.1 & RA 9514 §10.2.6.6
// Combined Standpipe Hydraulic Demand Module (L0-LOCKED, GM-31)
// ============================================================================

const FIRST_STANDPIPE_FLOW_GPM = nfpa14Data.firstStandpipeFlowGpm;
const ADDITIONAL_STANDPIPE_FLOW_GPM = nfpa14Data.additionalStandpipeFlowGpm;
const MAX_FLOW_FULLY_SPRINKLERED_GPM = nfpa14Data.maxFlowFullySprinkleredGpm;
const MAX_FLOW_PARTIALLY_SPRINKLERED_GPM = nfpa14Data.maxFlowPartiallySprinkleredGpm;
const DEFAULT_TOP_OUTLET_RESIDUAL_PSI = nfpa14Data.defaultTopOutletResidualPsi;
const DEFAULT_STANDPIPE_RISER_NOMINAL_IN: NominalPipeSize = nfpa14Data.minRiserNominalIn as NominalPipeSize;
const MIN_STANDPIPE_DURATION_MINUTES = nfpa14Data.minDurationMinutes;
const STATIC_HEAD_PSI_PER_FT = 0.433;

export type StandpipeDemandPayload = NonNullable<NonNullable<AFSSResult["payload"]>["standpipeDemand"]>;

export interface CombinedStandpipeParams {
  input: ProjectInput;
  sprinklerFlowGpm: number;
  totalHoseGpm: number;
  pumpSprinklerDemandFlowGpm: number;
  sprinklerDemandPressurePsi: number;
  highestSprinklerElevFt: number;
  sprinklerDurationMinutes: number;
  cFactor: number;
}

export interface CombinedStandpipeDemandResult extends StandpipeDemandPayload {
  combinedTankFlowGpm: number;
}

/**
 * Computes NFPA 14 / RA 9514 §10.2.6.6 Class I / III combined standpipe demand
 * and evaluates governing pump flow, tank flow, pressure, and duration against
 * the sprinkler demand.
 *
 * Returns `undefined` when standpipe evaluation is disabled or `standpipeCount <= 0`.
 */
export function computeCombinedStandpipeDemand(
  params: CombinedStandpipeParams,
): CombinedStandpipeDemandResult | undefined {
  const {
    input,
    sprinklerFlowGpm,
    totalHoseGpm,
    pumpSprinklerDemandFlowGpm,
    sprinklerDemandPressurePsi,
    highestSprinklerElevFt,
    sprinklerDurationMinutes,
    cFactor,
  } = params;

  const spec = input.standpipe;
  if (!spec?.enabled || spec.standpipeCount <= 0) {
    return undefined;
  }

  const standpipeCount = spec.standpipeCount;
  const standpipeClass = spec.standpipeClass ?? "CLASS_I";
  const fullySprinklered = spec.fullySprinklered ?? true;

  // NFPA 14 §7.10.1.1 & §7.10.1.1.5 standpipe flow & cap
  const rawFlow = FIRST_STANDPIPE_FLOW_GPM + ADDITIONAL_STANDPIPE_FLOW_GPM * Math.max(0, standpipeCount - 1);
  const cap = fullySprinklered ? MAX_FLOW_FULLY_SPRINKLERED_GPM : MAX_FLOW_PARTIALLY_SPRINKLERED_GPM;
  const totalStandpipeFlowGpm = Math.min(rawFlow, cap);

  // Top outlet elevation & residual pressure
  const topOutletElevFt = Math.max(0, spec.topOutletElevFt ?? highestSprinklerElevFt);
  const requiredTopOutletPressurePsi = spec.topOutletResidualPsi ?? DEFAULT_TOP_OUTLET_RESIDUAL_PSI;

  // Static elevation head loss (0.433 psi/ft)
  const standpipeStaticLossPsi = STATIC_HEAD_PSI_PER_FT * topOutletElevFt;

  // Most remote standpipe riser friction loss
  const riserNom: NominalPipeSize = spec.standpipeRiserNominalIn ?? DEFAULT_STANDPIPE_RISER_NOMINAL_IN;
  const idIn = resolveActualIdIn(input.pipeMaterialId, riserNom);
  const qRemoteRiser = Math.min(FIRST_STANDPIPE_FLOW_GPM, totalStandpipeFlowGpm);
  const eqLen = topOutletElevFt * input.heuristics.fittingMultiplier;
  const standpipeFrictionLossPsi = hazenWilliamsLossPerFt(qRemoteRiser, cFactor, idIn) * eqLen;

  const requiredBasePressurePsi =
    requiredTopOutletPressurePsi + standpipeStaticLossPsi + standpipeFrictionLossPsi;

  // Combined governing demand (NFPA 14 §7.10.1.3.1)
  const combinedPumpFlowGpm = fullySprinklered
    ? Math.max(pumpSprinklerDemandFlowGpm, totalStandpipeFlowGpm)
    : sprinklerFlowGpm + totalStandpipeFlowGpm;

  const combinedTankFlowGpm = fullySprinklered
    ? Math.max(sprinklerFlowGpm + totalHoseGpm, totalStandpipeFlowGpm)
    : sprinklerFlowGpm + totalStandpipeFlowGpm;

  const combinedDemandPressurePsi = Math.max(sprinklerDemandPressurePsi, requiredBasePressurePsi);

  const governsOverSprinkler =
    totalStandpipeFlowGpm > pumpSprinklerDemandFlowGpm ||
    requiredBasePressurePsi > sprinklerDemandPressurePsi ||
    !fullySprinklered;

  const durationMinutes = Math.max(sprinklerDurationMinutes, MIN_STANDPIPE_DURATION_MINUTES);

  return {
    standpipeCount,
    standpipeClass,
    fullySprinklered,
    topOutletElevFt,
    standpipeStaticLossPsi,
    standpipeFrictionLossPsi,
    requiredBasePressurePsi,
    totalStandpipeFlowGpm,
    requiredTopOutletPressurePsi,
    governsOverSprinkler,
    combinedPumpFlowGpm,
    combinedTankFlowGpm,
    combinedDemandPressurePsi,
    durationMinutes,
  };
}
