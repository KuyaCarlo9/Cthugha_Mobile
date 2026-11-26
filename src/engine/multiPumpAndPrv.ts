import nfpa20Data from "../data/standards/nfpa20-2022.json";
import type { Nfpa20NominalPipeSize, ProjectInput } from "../schema/afss.schema";

export interface MultiPumpResult {
  summary: {
    dutyPumpCount: number;
    standbyPumpCount: number;
    perPumpRatedFlowGpm: number;
    totalRatedFlowGpm: number;
    ratedNetPressurePsi: number;
    minSuctionPipePerPumpIn: Nfpa20NominalPipeSize;
    minDischargePipePerPumpIn: Nfpa20NominalPipeSize;
  };
  driverSizing: {
    driverType: "ELECTRIC" | "DIESEL";
    brakeHorsepowerPerPump: number;
    motorKwPerPump?: number;
    fullLoadAmpsPerPump?: number;
    lockedRotorKvaPerPump?: number;
    dieselFuelTankGalPerPump?: number;
    totalDieselFuelTankGal?: number;
    citation: string;
  };
}

export interface ChurnReliefResult {
  churnTotalDischargePsi: number;
  reliefValveRequired: boolean;
  reliefValveNominalIn?: Nfpa20NominalPipeSize;
  thermalCirculationReliefGpm: number;
  exceeds250PsiHighPressure: boolean;
  citation: string;
}

export interface PrvZoneEntry {
  zoneIndex: number;
  label: string;
  minElevFt: number;
  maxElevFt: number;
  staticPressureAtBasePsi: number;
  prvRequired: boolean;
  prvSetOutletPsi: number;
  maxZoneWorkingPsi: number;
}

/**
 * Evaluates parallel NFPA 20 duty/standby fire pump staging and Electric/Diesel driver sizing (GM-45).
 */
export function evaluateMultiPumpAndDrivers(params: {
  input: ProjectInput;
  firePumpRequired: boolean;
  pumpDemandFlowGpm: number;
  ratedNetPressurePsi: number;
}): MultiPumpResult | undefined {
  const { input, firePumpRequired, pumpDemandFlowGpm, ratedNetPressurePsi } = params;
  const cfg = input.multiPumpConfig;
  if (!cfg?.enabled || !firePumpRequired) {
    return undefined;
  }

  const dutyPumpCount = cfg.dutyPumpCount;
  const standbyPumpCount = cfg.includeStandbyPump ? 1 : 0;
  const targetFlowPerPump = pumpDemandFlowGpm / dutyPumpCount;

  const standardRows = nfpa20Data.standardPumpRatings;
  const perPumpRow =
    standardRows.find((r) => r.ratedFlowGpm >= targetFlowPerPump) ?? standardRows[standardRows.length - 1];

  const perPumpRatedFlowGpm = perPumpRow.ratedFlowGpm;
  const totalRatedFlowGpm = perPumpRatedFlowGpm * dutyPumpCount;

  const drvDefaults = nfpa20Data.driverDefaults;
  const pumpEff = cfg.pumpEfficiency ?? drvDefaults.pumpEfficiency;
  const headFt = ratedNetPressurePsi * 2.31;
  const bhpPerPump = (perPumpRatedFlowGpm * headFt) / (3960.0 * pumpEff);

  if (cfg.driverType === "DIESEL") {
    const fuelPerPump = bhpPerPump * drvDefaults.dieselFuelGalPerHp * drvDefaults.dieselFuelReserveFactor;
    const totalFuel = fuelPerPump * (dutyPumpCount + standbyPumpCount);
    return {
      summary: {
        dutyPumpCount,
        standbyPumpCount,
        perPumpRatedFlowGpm,
        totalRatedFlowGpm,
        ratedNetPressurePsi,
        minSuctionPipePerPumpIn: perPumpRow.minSuctionNominalIn as Nfpa20NominalPipeSize,
        minDischargePipePerPumpIn: perPumpRow.minDischargeNominalIn as Nfpa20NominalPipeSize,
      },
      driverSizing: {
        driverType: "DIESEL",
        brakeHorsepowerPerPump: bhpPerPump,
        dieselFuelTankGalPerPump: fuelPerPump,
        totalDieselFuelTankGal: totalFuel,
        citation: "NFPA 20 (2022) §11.2 & §11.4.2 (Diesel Driver & UL-142 Fuel Supply)",
      },
    };
  }

  const motorKwPerPump = (bhpPerPump * 0.7457) / drvDefaults.electricMotorEfficiency;
  const voltage = cfg.voltageVolts ?? drvDefaults.defaultVoltageV;
  const fullLoadAmpsPerPump = (motorKwPerPump * 1000.0) / (Math.sqrt(3) * voltage * drvDefaults.powerFactor);
  const lockedRotorKvaPerPump =
    (Math.sqrt(3) * voltage * fullLoadAmpsPerPump * drvDefaults.lockedRotorMultiplier) / 1000.0;

  return {
    summary: {
      dutyPumpCount,
      standbyPumpCount,
      perPumpRatedFlowGpm,
      totalRatedFlowGpm,
      ratedNetPressurePsi,
      minSuctionPipePerPumpIn: perPumpRow.minSuctionNominalIn as Nfpa20NominalPipeSize,
      minDischargePipePerPumpIn: perPumpRow.minDischargeNominalIn as Nfpa20NominalPipeSize,
    },
    driverSizing: {
      driverType: "ELECTRIC",
      brakeHorsepowerPerPump: bhpPerPump,
      motorKwPerPump,
      fullLoadAmpsPerPump,
      lockedRotorKvaPerPump,
      citation: "NFPA 20 (2022) §9.5 & NFPA 70 Art. 695 (Electric Fire Pump Driver)",
    },
  };
}

/**
 * Evaluates NFPA 20 churn pressure-relief valve & thermal circulation relief sizing (GM-45).
 */
export function evaluateChurnRelief(params: {
  firePumpRequired: boolean;
  churnTotalDischargePsi: number;
  perPumpRatedFlowGpm: number;
}): ChurnReliefResult | undefined {
  const { firePumpRequired, churnTotalDischargePsi, perPumpRatedFlowGpm } = params;
  if (!firePumpRequired) {
    return undefined;
  }

  const reliefTable = nfpa20Data.reliefValveByRatedFlowIn;
  const reliefRow =
    reliefTable.find((r) => perPumpRatedFlowGpm <= r.maxRatedFlowGpm) ?? reliefTable[reliefTable.length - 1];
  const reliefValveRequired = churnTotalDischargePsi > 175.0;
  const exceeds250PsiHighPressure = churnTotalDischargePsi > 250.0;

  return {
    churnTotalDischargePsi,
    reliefValveRequired,
    ...(reliefValveRequired
      ? { reliefValveNominalIn: reliefRow.reliefNominalIn as Nfpa20NominalPipeSize }
      : {}),
    thermalCirculationReliefGpm: nfpa20Data.driverDefaults.thermalCirculationReliefGpm,
    exceeds250PsiHighPressure,
    citation: "NFPA 20 (2022) §4.20 & Table 4.22(a) (Churn & Circulation Relief)",
  };
}

/**
 * Evaluates high-rise vertical PRV pressure zoning capping each zone at <= 175 psi working pressure (GM-45).
 */
export function evaluateHighRisePrvZones(params: {
  input: ProjectInput;
  highestElevFt: number;
  churnTotalDischargePressurePsi: number;
  systemDemandPressurePsi: number;
}): PrvZoneEntry[] | undefined {
  const { input, highestElevFt, churnTotalDischargePressurePsi, systemDemandPressurePsi } = params;
  const cfg = input.highRisePrvConfig;
  if (!cfg?.enabled || highestElevFt <= 0) {
    return undefined;
  }

  const maxZoneWorkPsi = cfg.maxZoneWorkingPressurePsi ?? 175.0;
  const defaultSpan = Math.max(80, Math.min(220, Math.floor((maxZoneWorkPsi - 65) / 0.433)));
  const zoneSpanFt = cfg.zoneHeightFt ?? defaultSpan;
  const supplySourcePsi = Math.max(churnTotalDischargePressurePsi, systemDemandPressurePsi);

  const zones: PrvZoneEntry[] = [];
  let minElevFt = 0;
  let zoneIndex = 1;

  while (minElevFt < highestElevFt - 1e-6 || zones.length === 0) {
    const maxElevFt = Math.min(highestElevFt, minElevFt + zoneSpanFt);
    const staticPressureAtBasePsi = Math.max(0, supplySourcePsi - 0.433 * minElevFt);
    const prvRequired = staticPressureAtBasePsi > maxZoneWorkPsi;
    const neededOutletPsi = Math.min(maxZoneWorkPsi, 100.0 + 0.433 * (maxElevFt - minElevFt) + 15.0);
    const prvSetOutletPsi = prvRequired ? neededOutletPsi : staticPressureAtBasePsi;
    const maxZoneWorkingPsi = prvRequired ? prvSetOutletPsi : staticPressureAtBasePsi;

    zones.push({
      zoneIndex,
      label: `Zone ${zoneIndex} (${minElevFt.toFixed(0)}–${maxElevFt.toFixed(0)} ft)`,
      minElevFt,
      maxElevFt,
      staticPressureAtBasePsi,
      prvRequired,
      prvSetOutletPsi,
      maxZoneWorkingPsi,
    });

    minElevFt = maxElevFt;
    zoneIndex += 1;
    if (zoneIndex > 30) {
      break;
    }
  }

  return zones;
}
