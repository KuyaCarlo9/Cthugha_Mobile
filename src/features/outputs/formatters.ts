import {
  convertUSToSI,
  fpsToMps,
  ftToM,
  gpmToLpm,
  inToMm,
  kUsToKMetric,
  psiPerFtToBarPerM,
  psiToBar,
  roundTankVolumeGal,
  roundTankVolumeM3,
} from "../../engine/units";
import type { Nfpa20NominalPipeSize, NominalPipeSize } from "../../schema/afss.schema";

export type DisplayUnitSystem = "SI" | "US";
export type InputReadiness = "READY" | "AWAITING_REQUIRED_INPUT";

export const NOMINAL_TO_DN_MM: Record<Nfpa20NominalPipeSize, number> = {
  "1": 25,
  "1-1/4": 32,
  "1-1/2": 40,
  "2": 50,
  "2-1/2": 65,
  "3": 80,
  "3-1/2": 90,
  "4": 100,
  "5": 125,
  "6": 150,
  "8": 200,
  "10": 250,
  "12": 300,
  "14": 350,
  "16": 400,
};

export function formatPipeNominal(
  nominalIn: Nfpa20NominalPipeSize | NominalPipeSize,
  system: DisplayUnitSystem,
): string {
  const dn = NOMINAL_TO_DN_MM[nominalIn] ?? 100;
  return system === "SI" ? `${dn} mm (${nominalIn} in.)` : `${nominalIn} in. (${dn} mm)`;
}

export function formatFlow(flowGpm: number, system: DisplayUnitSystem, decimalsUS = 1): string {
  if (system === "SI") {
    return `${Math.round(gpmToLpm(flowGpm)).toLocaleString("en-US")} L/min`;
  }
  return `${flowGpm.toFixed(decimalsUS)} GPM`;
}

export function formatRatedFlow(flowGpm: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${Math.round(gpmToLpm(flowGpm)).toLocaleString("en-US")} L/min`;
  }
  const rounded = Math.round(flowGpm);
  return `${rounded.toLocaleString("en-US")} GPM`;
}

export function formatJockeyFlow(flowGpm: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${gpmToLpm(flowGpm).toFixed(1)} L/min`;
  }
  return `${flowGpm.toFixed(1)} GPM`;
}

export function formatPressure(pressurePsi: number, system: DisplayUnitSystem, decimalsUS = 1): string {
  if (system === "SI") {
    return `${psiToBar(pressurePsi).toFixed(2)} bar`;
  }
  return `${pressurePsi.toFixed(decimalsUS)} PSI`;
}

export function formatRatedPressure(pressurePsi: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${psiToBar(pressurePsi).toFixed(2)} bar`;
  }
  const val = Number.isInteger(pressurePsi) ? pressurePsi.toFixed(0) : pressurePsi.toFixed(1);
  return `${val} PSI`;
}

export function formatPressureNumberUS(pressurePsi: number): string {
  return Number.isInteger(pressurePsi) ? pressurePsi.toFixed(0) : pressurePsi.toFixed(1);
}

export function formatTankVolume(volumeGal: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${roundTankVolumeM3(volumeGal).toLocaleString("en-US")} m³`;
  }
  return `${roundTankVolumeGal(volumeGal).toLocaleString("en-US")} US Gal`;
}

export function formatVelocity(velocityFps: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${fpsToMps(velocityFps).toFixed(2)} m/s`;
  }
  return `${velocityFps.toFixed(2)} ft/s`;
}

export function formatLength(lengthFt: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${ftToM(lengthFt).toFixed(2)} m`;
  }
  return `${lengthFt.toFixed(1)} ft`;
}

export function formatDiameter(diameterIn: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${inToMm(diameterIn).toFixed(1)} mm`;
  }
  return `${diameterIn.toFixed(3)} in`;
}

export function formatFrictionGradient(psiPerFt: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${psiPerFtToBarPerM(psiPerFt).toFixed(4)} bar/m`;
  }
  return `${psiPerFt.toFixed(4)} psi/ft`;
}

export function formatKFactor(kFactorUS: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${kUsToKMetric(kFactorUS).toFixed(1)}`;
  }
  return `${kFactorUS.toFixed(1)}`;
}

export function formatDensity(densityGpmPerFt2: number, system: DisplayUnitSystem): string {
  if (system === "SI") {
    return `${convertUSToSI(densityGpmPerFt2, "DENSITY_GPM_FT2").toFixed(2)} mm/min`;
  }
  return `${densityGpmPerFt2.toFixed(2)} gpm/ft²`;
}
