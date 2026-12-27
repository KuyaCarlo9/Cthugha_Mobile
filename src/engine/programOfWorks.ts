// @governance L0-LOCKED
import phUnitPricing from "../data/catalogs/phUnitPricing.json";
import type { AFSSResult, ProjectInput } from "../schema/afss.schema";
import type {
  EquipmentScheduleRow,
  MultiFloorEnvelopeResult,
  PricedBoqLine,
  PricedBoqResult,
  ProgramOfWorksPhase,
  ProgramOfWorksResult,
} from "../schema/v5Submittal.schema";
import type { BoqSummaryResult, HangerSeismicScheduleResult } from "./boqAndHangers";
import { galToM3, roundTankVolumeM3 } from "./units";

type AfssPayload = NonNullable<AFSSResult["payload"]>;

export interface EquipmentScheduleParams {
  input: ProjectInput;
  demand: AfssPayload["demand"];
  equipment: AfssPayload["equipment"];
  boqSummary: BoqSummaryResult;
  hangerSeismicSchedule: HangerSeismicScheduleResult;
  cisternDimensions?: AfssPayload["cisternDimensions"];
  standpipeDemand?: AfssPayload["standpipeDemand"];
  multiPumpSummary?: AfssPayload["multiPumpSummary"];
  driverSizing?: AfssPayload["driverSizing"];
  multiFloorEnvelope?: MultiFloorEnvelopeResult;
}

export interface PricedBoqParams {
  input: ProjectInput;
  boqSummary: BoqSummaryResult;
  hangerSeismicSchedule: HangerSeismicScheduleResult;
  equipment: AfssPayload["equipment"];
  cisternDimensions?: AfssPayload["cisternDimensions"];
  standpipeDemand?: AfssPayload["standpipeDemand"];
  multiPumpSummary?: AfssPayload["multiPumpSummary"];
}

export interface ProgramOfWorksParams {
  input: ProjectInput;
  totalSprinklerHeads: number;
  floorCount: number;
  hasFirePump: boolean;
  hasCistern: boolean;
}

const DEFAULT_USD_PER_PHP_RATE = 0.0175;
const DEFAULT_LABOR_MOBILIZATION_PCT = 18;
const DEFAULT_OVERHEAD_CONTINGENCY_PCT = 12;
const DEFAULT_SPRINKLER_HEAD_PHP = 650;
const DEFAULT_PIPE_PER_FT_PHP = 140;
const DEFAULT_MATERIAL_MULTIPLIER = 1.0;
const DEFAULT_FITTING_PHP = 500;
const DEFAULT_VALVE_PHP = 25000;
const DEFAULT_HANGER_PHP = 450;
const DEFAULT_FIRE_PUMP_PHP = 650000;
const DEFAULT_JOCKEY_PUMP_PHP = 85000;
const DEFAULT_CISTERN_PER_M3_PHP = 9500;
const DEFAULT_STANDPIPE_OUTLET_PHP = 18500;
const DEFAULT_FDC_SIAMESE_PHP = 22000;

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function getRecordNumber(record: Record<string, number | undefined>, key: string, fallback: number): number {
  const val = record[key];
  return typeof val === "number" && Number.isFinite(val) && val >= 0 ? val : fallback;
}

function resolveSprinklerHeadPhp(orientation: string): number {
  const map = (phUnitPricing.sprinklerHeadPhp ?? {}) as Record<string, number | undefined>;
  return getRecordNumber(map, orientation.toUpperCase(), DEFAULT_SPRINKLER_HEAD_PHP);
}

function resolvePipePerFtPhp(materialId: string, nominalIn: string): number {
  const baseMap = (phUnitPricing.pipePerFtPhp ?? {}) as Record<string, number | undefined>;
  const multMap = (phUnitPricing.materialMultiplier ?? {}) as Record<string, number | undefined>;
  const base = getRecordNumber(baseMap, nominalIn, DEFAULT_PIPE_PER_FT_PHP);
  const mult = getRecordNumber(multMap, materialId, DEFAULT_MATERIAL_MULTIPLIER);
  return round2(base * mult);
}

function resolveFittingPhp(fittingType: string): number {
  const map = (phUnitPricing.fittingPhp ?? {}) as Record<string, number | undefined>;
  return getRecordNumber(map, fittingType, DEFAULT_FITTING_PHP);
}

function resolveValvePhp(valveId: string): number {
  const map = (phUnitPricing.valvePhp ?? {}) as Record<string, number | undefined>;
  return getRecordNumber(map, valveId, DEFAULT_VALVE_PHP);
}

function resolveFirePumpPhp(ratedFlowGpm: number): number {
  const map = (phUnitPricing.firePumpPhpByGpm ?? {}) as Record<string, number | undefined>;
  const tiers = Object.entries(map)
    .map(([k, v]) => ({ gpm: Number(k), pricePhp: v }))
    .filter(
      (entry): entry is { gpm: number; pricePhp: number } =>
        Number.isFinite(entry.gpm) &&
        entry.gpm > 0 &&
        typeof entry.pricePhp === "number" &&
        Number.isFinite(entry.pricePhp) &&
        entry.pricePhp >= 0,
    )
    .sort((a, b) => a.gpm - b.gpm);

  if (tiers.length === 0) {
    return DEFAULT_FIRE_PUMP_PHP;
  }

  for (const tier of tiers) {
    if (tier.gpm >= ratedFlowGpm) {
      return tier.pricePhp;
    }
  }

  const maxTier = tiers[tiers.length - 1];
  return round2(maxTier.pricePhp * (ratedFlowGpm / maxTier.gpm));
}

function formatReadableLabel(code: string): string {
  return code
    .toLowerCase()
    .split("_")
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(" ");
}

function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function addUtcDays(isoDate: string, days: number): string {
  const match = ISO_DATE_RE.exec(isoDate);
  if (!match) return isoDate;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day + days));
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Builds the submittal Equipment Schedule from solved hydraulics, BOQ takeoff, and hanger calculations.
 */
export function buildEquipmentSchedule(params: EquipmentScheduleParams): EquipmentScheduleRow[] {
  const {
    input,
    demand,
    equipment,
    boqSummary,
    hangerSeismicSchedule,
    cisternDimensions,
    standpipeDemand,
    multiPumpSummary,
    driverSizing,
    multiFloorEnvelope,
  } = params;

  const rows: EquipmentScheduleRow[] = [];
  const governingNote = multiFloorEnvelope?.governingHazardClass
    ? `Governing zone: ${multiFloorEnvelope.governingHazardClass}${
        multiFloorEnvelope.governingFloorId ? ` (${multiFloorEnvelope.governingFloorId})` : ""
      }`
    : `System hazard: ${input.hazardClass}`;

  // 1. Fire Pump(s)
  if (equipment.firePumpRequired || multiPumpSummary) {
    const qty = multiPumpSummary ? multiPumpSummary.dutyPumpCount + multiPumpSummary.standbyPumpCount : 1;
    const perPumpFlow = multiPumpSummary ? multiPumpSummary.perPumpRatedFlowGpm : equipment.ratedFlowGpm;
    const netPsi = multiPumpSummary ? multiPumpSummary.ratedNetPressurePsi : equipment.ratedNetPressurePsi;
    const driverPart = driverSizing
      ? driverSizing.driverType === "DIESEL"
        ? `, Diesel ${driverSizing.brakeHorsepowerPerPump.toFixed(1)} BHP (${driverSizing.dieselFuelTankGalPerPump ?? 0} gal tank ea.)`
        : `, Electric ${driverSizing.brakeHorsepowerPerPump.toFixed(1)} BHP${
            driverSizing.motorKwPerPump !== undefined ? ` / ${driverSizing.motorKwPerPump.toFixed(1)} kW` : ""
          }`
      : "";
    const suctionIn = multiPumpSummary
      ? multiPumpSummary.minSuctionPipePerPumpIn
      : equipment.minSuctionPipeNominalIn;
    const dischargeIn = multiPumpSummary
      ? multiPumpSummary.minDischargePipePerPumpIn
      : equipment.minDischargePipeNominalIn;

    rows.push({
      itemCode: "EQ-PUMP-01",
      category: "PUMP",
      description: multiPumpSummary
        ? `Fire Pump Set (${multiPumpSummary.dutyPumpCount} Duty + ${multiPumpSummary.standbyPumpCount} Standby)`
        : equipment.isBoosterOnMunicipal
          ? "Booster Fire Pump Set"
          : "Main Fire Pump Set",
      specification: `${Math.round(perPumpFlow)} GPM @ ${netPsi.toFixed(1)} psi net${driverPart}; ${suctionIn}" suct / ${dischargeIn}" disch`,
      quantity: Math.max(0, qty),
      unit: "set",
      remarks: `NFPA 20 listed; churn ${equipment.churnNetPressurePsi.toFixed(1)} psi; ${governingNote}`,
    });
  }

  // 2. Jockey Pump
  if (equipment.firePumpRequired) {
    rows.push({
      itemCode: "EQ-JOCKEY-01",
      category: "PUMP",
      description: "Jockey (Pressure Maintenance) Pump",
      specification: `${equipment.jockeyFlowGpm.toFixed(1)} GPM; Start ${equipment.jockeyStartPsi.toFixed(1)} psi / Stop ${equipment.jockeyStopPsi.toFixed(1)} psi`,
      quantity: 1,
      unit: "set",
      remarks: `Fire pump cut-in ${equipment.firePumpStartPsi.toFixed(1)} psi; auto-controller included`,
    });
  }

  // 3. Water Tank / Cistern
  if (cisternDimensions || equipment.tankEffectiveVolumeGal > 0) {
    const effGal = cisternDimensions?.effectiveVolumeGal ?? equipment.tankEffectiveVolumeGal;
    const grossGal = cisternDimensions?.grossVolumeGal ?? effGal;
    const effM3 = galToM3(effGal).toFixed(1);
    const grossM3 = roundTankVolumeM3(grossGal);
    const dimsText = cisternDimensions
      ? `; ${cisternDimensions.lengthFt.toFixed(1)} ft x ${cisternDimensions.widthFt.toFixed(1)} ft x ${cisternDimensions.totalDepthFt.toFixed(1)} ft total depth`
      : "";

    rows.push({
      itemCode: "EQ-TANK-01",
      category: "TANK",
      description: "Fire Water Storage Tank / Cistern",
      specification: `${Math.round(effGal).toLocaleString("en-US")} gal (${effM3} m³) effective / ${grossM3} m³ gross${dimsText}`,
      quantity: 1,
      unit: "unit",
      remarks: `NFPA 22; ${demand.durationMinutes} min demand duration; vortex plate required`,
    });
  }

  // 4. Fire Department Connection (Siamese)
  if (boqSummary.totalSprinklerHeads > 0 || equipment.firePumpRequired || standpipeDemand) {
    rows.push({
      itemCode: "EQ-FDC-01",
      category: "FDC",
      description: "Fire Department Connection (2-Way Siamese)",
      specification: `2 x 2-1/2" NST female inlets x 4" outlet w/ check valve & caps`,
      quantity: 1,
      unit: "set",
      remarks: "RA 9514 / NFPA 13 exterior accessible mounting",
    });
  }

  // 5. Standpipe Risers / Outlets
  if (standpipeDemand && standpipeDemand.standpipeCount > 0) {
    const classLabel = standpipeDemand.standpipeClass === "CLASS_III" ? "Class III" : "Class I";
    rows.push({
      itemCode: "EQ-STDP-01",
      category: "STANDPIPE",
      description: `Standpipe Riser Assembly (${classLabel})`,
      specification: `${Math.round(standpipeDemand.totalStandpipeFlowGpm)} GPM total @ ${standpipeDemand.requiredTopOutletPressurePsi.toFixed(0)} psi top outlet residual; ${standpipeDemand.topOutletElevFt.toFixed(1)} ft elev`,
      quantity: Math.max(0, standpipeDemand.standpipeCount),
      unit: "riser",
      remarks: standpipeDemand.governsOverSprinkler
        ? "Governs over sprinkler demand"
        : "Combined w/ sprinkler system",
    });
  }

  // 6. Sprinkler Heads
  boqSummary.sprinklerLines.forEach((line, idx) => {
    const orientLabel = formatReadableLabel(line.orientation);
    rows.push({
      itemCode: `EQ-HEAD-${idx + 1}`,
      category: "SPRINKLER",
      description: `Automatic Sprinkler Head (${orientLabel})`,
      specification: `K-${line.kFactor.toFixed(1)}, ${orientLabel}, ${line.temperatureRatingF}°F rated`,
      quantity: Math.max(0, line.count),
      unit: "pcs",
      remarks: "UL/FM listed; include escutcheons & spare head cabinet per NFPA 13",
    });
  });

  // 7. Pipes
  boqSummary.pipeLines.forEach((line, idx) => {
    const matLabel = formatReadableLabel(line.materialId);
    rows.push({
      itemCode: `EQ-PIPE-${idx + 1}`,
      category: "PIPE",
      description: `Fire Protection Pipe (${matLabel})`,
      specification: `${line.nominalIn}" nominal, ${matLabel}`,
      quantity: round2(Math.max(0, line.totalLengthFt)),
      unit: "ft",
      remarks: "Hydrostatic test to 200 psi for 2 hours per NFPA 13",
    });
  });

  // 8. Valves
  boqSummary.valveLines.forEach((line, idx) => {
    rows.push({
      itemCode: `EQ-VALVE-${idx + 1}`,
      category: "VALVE",
      description: line.label,
      specification: `${line.nominalIn}" nominal (${line.valveId})`,
      quantity: Math.max(0, line.count),
      unit: "pcs",
      remarks: "UL/FM listed w/ tamper/supervisory switch where applicable",
    });
  });

  // 9. Fittings & Reducers (summarized)
  const totalFittings = boqSummary.fittingLines.reduce((sum, f) => sum + Math.max(0, f.count), 0);
  if (totalFittings > 0) {
    const summaryTypes = boqSummary.fittingLines.length;
    rows.push({
      itemCode: "EQ-FIT-01",
      category: "FITTING",
      description: "Pipe Fittings (Elbows, Tees, Check & Gate Fittings)",
      specification: `${summaryTypes} fitting line item(s) across network`,
      quantity: totalFittings,
      unit: "pcs",
      remarks: "Grooved / threaded / flanged compatible w/ pipe schedule",
    });
  }

  const totalReducers = boqSummary.reducerLines.reduce((sum, r) => sum + Math.max(0, r.count), 0);
  if (totalReducers > 0) {
    rows.push({
      itemCode: "EQ-RED-01",
      category: "FITTING",
      description: "Pipe Reducers (Concentric / Eccentric)",
      specification: `${boqSummary.reducerLines.length} reducer transition group(s)`,
      quantity: totalReducers,
      unit: "pcs",
      remarks: "Matched to branch/main transitions",
    });
  }

  // 10. Hangers & Seismic Bracing
  if (hangerSeismicSchedule.totalHangers > 0) {
    rows.push({
      itemCode: "EQ-HANGER-01",
      category: "SUPPORT",
      description: "Pipe Hangers, Rods & Seismic Sway Bracing",
      specification: `Cp=${hangerSeismicSchedule.seismicFactorCp.toFixed(2)}; Wp=${Math.round(hangerSeismicSchedule.totalWaterFilledWeightLb).toLocaleString("en-US")} lb; Fpw=${Math.round(hangerSeismicSchedule.totalSeismicLateralLoadLb).toLocaleString("en-US")} lb`,
      quantity: Math.max(0, hangerSeismicSchedule.totalHangers),
      unit: "pcs",
      remarks: hangerSeismicSchedule.citation,
    });
  }

  return rows;
}

/**
 * Builds a heuristic Priced Bill of Quantities in PHP or USD with per-line override support.
 */
export function buildPricedBoq(params: PricedBoqParams): PricedBoqResult {
  const {
    input,
    boqSummary,
    hangerSeismicSchedule,
    equipment,
    cisternDimensions,
    standpipeDemand,
    multiPumpSummary,
  } = params;

  const currency = input.submittalPackage?.currency ?? "PHP";
  const overrides = input.submittalPackage?.unitPriceOverrides ?? {};
  const usdPerPhpRate =
    typeof phUnitPricing.usdPerPhpRate === "number" && phUnitPricing.usdPerPhpRate > 0
      ? phUnitPricing.usdPerPhpRate
      : DEFAULT_USD_PER_PHP_RATE;
  const laborPct =
    typeof phUnitPricing.laborMobilizationPct === "number" && phUnitPricing.laborMobilizationPct >= 0
      ? phUnitPricing.laborMobilizationPct
      : DEFAULT_LABOR_MOBILIZATION_PCT;
  const overheadPct =
    typeof phUnitPricing.overheadContingencyPct === "number" && phUnitPricing.overheadContingencyPct >= 0
      ? phUnitPricing.overheadContingencyPct
      : DEFAULT_OVERHEAD_CONTINGENCY_PCT;

  const resolveUnitPrice = (
    itemCode: string,
    phpDefault: number,
  ): { unitPrice: number; isOverridden: boolean } => {
    const override = overrides[itemCode];
    if (typeof override === "number" && Number.isFinite(override) && override >= 0) {
      return { unitPrice: round2(override), isOverridden: true };
    }
    const raw = currency === "USD" ? phpDefault * usdPerPhpRate : phpDefault;
    return { unitPrice: round2(raw), isOverridden: false };
  };

  const lines: PricedBoqLine[] = [];

  const pushLine = (
    itemCode: string,
    category: string,
    description: string,
    specification: string,
    quantity: number,
    unit: string,
    phpDefaultUnitPrice: number,
  ): void => {
    const safeQty = Math.max(0, quantity);
    const { unitPrice, isOverridden } = resolveUnitPrice(itemCode, phpDefaultUnitPrice);
    lines.push({
      itemCode,
      category,
      description,
      specification,
      quantity: safeQty,
      unit,
      unitPrice,
      amount: round2(safeQty * unitPrice),
      isOverridden,
    });
  };

  // 1. Sprinkler Heads
  for (const line of boqSummary.sprinklerLines) {
    const orient = line.orientation.toUpperCase();
    const itemCode = `HEAD_${orient}_${line.kFactor}_${line.temperatureRatingF}`;
    pushLine(
      itemCode,
      "SPRINKLER",
      `Automatic Sprinkler Head (${formatReadableLabel(orient)})`,
      `K-${line.kFactor.toFixed(1)}, ${orient}, ${line.temperatureRatingF}°F`,
      line.count,
      "pcs",
      resolveSprinklerHeadPhp(orient),
    );
  }

  // 2. Pipes
  for (const line of boqSummary.pipeLines) {
    const itemCode = `PIPE_${line.materialId}_${line.nominalIn}`;
    pushLine(
      itemCode,
      "PIPE",
      `Fire Protection Pipe (${formatReadableLabel(line.materialId)})`,
      `${line.nominalIn}" nominal`,
      round2(line.totalLengthFt),
      "ft",
      resolvePipePerFtPhp(line.materialId, line.nominalIn),
    );
  }

  // 3. Fittings
  for (const line of boqSummary.fittingLines) {
    const itemCode = `FIT_${line.type}_${line.nominalIn}`;
    pushLine(
      itemCode,
      "FITTING",
      formatReadableLabel(line.type),
      `${line.nominalIn}" nominal`,
      line.count,
      "pcs",
      resolveFittingPhp(line.type),
    );
  }

  // 4. Reducers
  boqSummary.reducerLines.forEach((line, idx) => {
    const itemCode = `RED_${line.kind}_${idx + 1}`;
    pushLine(
      itemCode,
      "FITTING",
      `Reducer (${formatReadableLabel(line.kind)})`,
      line.label,
      line.count,
      "pcs",
      resolveFittingPhp("REDUCER"),
    );
  });

  // 5. Valves
  for (const line of boqSummary.valveLines) {
    const itemCode = `VALVE_${line.valveId}_${line.nominalIn}`;
    pushLine(
      itemCode,
      "VALVE",
      line.label,
      `${line.nominalIn}" nominal`,
      line.count,
      "pcs",
      resolveValvePhp(line.valveId),
    );
  }

  // 6. Hangers & Supports
  if (hangerSeismicSchedule.totalHangers > 0) {
    const hangerPhp =
      typeof phUnitPricing.hangerPhp === "number" && phUnitPricing.hangerPhp >= 0
        ? phUnitPricing.hangerPhp
        : DEFAULT_HANGER_PHP;
    pushLine(
      "HANGER_ALL",
      "SUPPORT",
      "Pipe Hangers & Seismic Bracing Assembly",
      `NFPA 13 Ch. 17-18 (Cp=${hangerSeismicSchedule.seismicFactorCp.toFixed(2)})`,
      hangerSeismicSchedule.totalHangers,
      "pcs",
      hangerPhp,
    );
  }

  // 7. Fire Pump
  if (equipment.firePumpRequired || multiPumpSummary) {
    const pumpQty = multiPumpSummary ? multiPumpSummary.dutyPumpCount + multiPumpSummary.standbyPumpCount : 1;
    const perPumpFlow = multiPumpSummary ? multiPumpSummary.perPumpRatedFlowGpm : equipment.ratedFlowGpm;
    const ratedPsi = multiPumpSummary ? multiPumpSummary.ratedNetPressurePsi : equipment.ratedNetPressurePsi;
    pushLine(
      "EQ_FIRE_PUMP",
      "EQUIPMENT",
      "Fire Pump Assembly w/ Controller",
      `${Math.round(perPumpFlow)} GPM @ ${ratedPsi.toFixed(1)} psi net`,
      pumpQty,
      "set",
      resolveFirePumpPhp(perPumpFlow),
    );
  }

  // 8. Jockey Pump
  if (equipment.firePumpRequired) {
    const jockeyPhp =
      typeof phUnitPricing.jockeyPumpPhp === "number" && phUnitPricing.jockeyPumpPhp >= 0
        ? phUnitPricing.jockeyPumpPhp
        : DEFAULT_JOCKEY_PUMP_PHP;
    pushLine(
      "EQ_JOCKEY_PUMP",
      "EQUIPMENT",
      "Jockey Pump Assembly",
      `${equipment.jockeyFlowGpm.toFixed(1)} GPM @ ${equipment.jockeyStopPsi.toFixed(1)} psi stop`,
      1,
      "set",
      jockeyPhp,
    );
  }

  // 9. Cistern / Water Storage Tank
  const tankGal = cisternDimensions?.grossVolumeGal ?? equipment.tankEffectiveVolumeGal;
  if (tankGal > 0) {
    const tankM3 = roundTankVolumeM3(tankGal);
    const cisternPerM3Php =
      typeof phUnitPricing.cisternPerM3Php === "number" && phUnitPricing.cisternPerM3Php >= 0
        ? phUnitPricing.cisternPerM3Php
        : DEFAULT_CISTERN_PER_M3_PHP;
    pushLine(
      "EQ_CISTERN",
      "EQUIPMENT",
      "Fire Water Cistern / Storage Tank",
      `${tankM3} m³ gross storage capacity`,
      tankM3,
      "m3",
      cisternPerM3Php,
    );
  }

  // 10. Standpipe Outlets / Risers
  if (standpipeDemand && standpipeDemand.standpipeCount > 0) {
    const standpipePhp =
      typeof phUnitPricing.standpipeOutletPhp === "number" && phUnitPricing.standpipeOutletPhp >= 0
        ? phUnitPricing.standpipeOutletPhp
        : DEFAULT_STANDPIPE_OUTLET_PHP;
    pushLine(
      "EQ_STANDPIPE",
      "EQUIPMENT",
      `Standpipe Riser / Outlet (${standpipeDemand.standpipeClass})`,
      `${Math.round(standpipeDemand.totalStandpipeFlowGpm)} GPM @ ${standpipeDemand.requiredTopOutletPressurePsi.toFixed(0)} psi`,
      standpipeDemand.standpipeCount,
      "set",
      standpipePhp,
    );
  }

  // 11. FDC Siamese
  if (boqSummary.totalSprinklerHeads > 0 || equipment.firePumpRequired || standpipeDemand) {
    const fdcPhp =
      typeof phUnitPricing.fdcSiamesePhp === "number" && phUnitPricing.fdcSiamesePhp >= 0
        ? phUnitPricing.fdcSiamesePhp
        : DEFAULT_FDC_SIAMESE_PHP;
    pushLine(
      "EQ_FDC",
      "EQUIPMENT",
      "Fire Department Connection (2-Way Siamese)",
      `2 x 2-1/2" NST x 4" check valve assembly`,
      1,
      "set",
      fdcPhp,
    );
  }

  const materialSubtotal = round2(lines.reduce((sum, l) => sum + l.amount, 0));
  const laborMobilizationAmount = round2((materialSubtotal * laborPct) / 100);
  const overheadContingencyAmount = round2((materialSubtotal * overheadPct) / 100);
  const grandTotal = round2(materialSubtotal + laborMobilizationAmount + overheadContingencyAmount);

  return {
    currency,
    usdPerPhpRate,
    source: "heuristic",
    lines,
    materialSubtotal,
    laborMobilizationAmount,
    overheadContingencyAmount,
    grandTotal,
  };
}

/**
 * Generates a sequential Program of Works schedule with optional UTC ISO calendar dates.
 */
export function buildProgramOfWorks(params: ProgramOfWorksParams): ProgramOfWorksResult {
  const { input, totalSprinklerHeads, floorCount, hasFirePump, hasCistern } = params;

  const rawStartDate = input.submittalPackage?.programStartDateIso ?? "";
  const hasCalendarDates = isValidIsoDate(rawStartDate);
  const customPhases = input.submittalPackage?.programPhases;

  const safeHeads = Math.max(0, Math.round(totalSprinklerHeads));
  const safeFloors = Math.max(1, Math.round(floorCount));
  const extraFloors = safeFloors - 1;

  const basePhases =
    customPhases && customPhases.length > 0
      ? customPhases.map((phase) => ({
          id: phase.id,
          title: phase.title,
          durationDays: Math.max(1, Math.round(phase.durationDays)),
          weightPct: phase.weightPct,
        }))
      : [
          {
            id: "mob-submittal",
            title: "Mobilization, Shop Drawings & BFP Pre-Evaluation",
            durationDays: Math.max(5, 5 + extraFloors * 2),
            weightPct: 10,
          },
          {
            id: "riser-pump",
            title: "Fire Pump, Cistern & Main Riser Works",
            durationDays: Math.max(4, 4 + (hasFirePump ? 8 : 0) + (hasCistern ? 10 : 0) + extraFloors * 2),
            weightPct: 25,
          },
          {
            id: "branch-piping",
            title: "Overhead Branch Lines, Mains & Hangers",
            durationDays: Math.max(5, 4 + Math.ceil(safeHeads / 12) + extraFloors * 3),
            weightPct: 30,
          },
          {
            id: "heads-trim",
            title: "Sprinkler Heads, Valves & Trim Installation",
            durationDays: Math.max(3, 2 + Math.ceil(safeHeads / 20)),
            weightPct: 15,
          },
          {
            id: "testing-flush",
            title: "Flushing, 200 psi Hydrostatic Test & Pump Commissioning",
            durationDays: Math.max(4, 4 + (hasFirePump ? 3 : 0) + extraFloors),
            weightPct: 10,
          },
          {
            id: "bfp-handover",
            title: "BFP Final Inspection, As-Built Plans & Turnover",
            durationDays: Math.max(5, 5 + extraFloors),
            weightPct: 10,
          },
        ];

  let cursorDay = 0;
  const phases: ProgramOfWorksPhase[] = basePhases.map((phase) => {
    const startDay = cursorDay;
    const endDay = startDay + phase.durationDays;
    cursorDay = endDay;

    if (hasCalendarDates) {
      return {
        id: phase.id,
        title: phase.title,
        startDay,
        durationDays: phase.durationDays,
        endDay,
        weightPct: phase.weightPct,
        startDateIso: addUtcDays(rawStartDate, startDay),
        endDateIso: addUtcDays(rawStartDate, endDay),
      };
    }

    return {
      id: phase.id,
      title: phase.title,
      startDay,
      durationDays: phase.durationDays,
      endDay,
      weightPct: phase.weightPct,
    };
  });

  const totalDurationDays = Math.max(1, cursorDay);
  const basisNote =
    customPhases && customPhases.length > 0
      ? `Custom submittal schedule (${phases.length} phase(s), ${totalDurationDays} calendar days).`
      : `Standard 6-phase BFP/AFSS construction schedule scaled for ${safeHeads} sprinkler head(s), ${safeFloors} floor(s)${
          hasFirePump ? ", fire pump" : ""
        }${hasCistern ? ", cistern" : ""}.`;

  return {
    totalDurationDays,
    startDateIso: rawStartDate,
    phases,
    basisNote,
  };
}
