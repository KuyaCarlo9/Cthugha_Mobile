import type { UnitCategory } from "../schema/afss.schema";

// 4 Exact NIST Base Constants (GM-03, §4.3)
export const FT_TO_M = 0.3048;
export const IN_TO_MM = 25.4;
export const GAL_TO_L = 3.785411784;
export const PSI_TO_BAR = (0.45359237 * 9.80665) / (0.0254 * 0.0254 * 100000);

// Algebraically Derived Constants in IEEE-754 Double Precision (§4.3)
export const FT2_TO_M2 = FT_TO_M * FT_TO_M;
export const PSI_PER_FT_TO_BAR_PER_M = PSI_TO_BAR / FT_TO_M;
export const GPM_PER_FT2_TO_MM_PER_MIN = GAL_TO_L / FT2_TO_M2;
export const K_US_TO_K_METRIC = GAL_TO_L / Math.sqrt(PSI_TO_BAR);
export const GAL_TO_M3 = GAL_TO_L / 1000;

// Pure Bidirectional Conversion Helpers
export function ftToM(ft: number): number {
  return ft * FT_TO_M;
}

export function mToFt(m: number): number {
  return m / FT_TO_M;
}

export function inToMm(inches: number): number {
  return inches * IN_TO_MM;
}

export function mmToIn(mm: number): number {
  return mm / IN_TO_MM;
}

export function ft2ToM2(ft2: number): number {
  return ft2 * FT2_TO_M2;
}

export function m2ToFt2(m2: number): number {
  return m2 / FT2_TO_M2;
}

export function gpmToLpm(gpm: number): number {
  return gpm * GAL_TO_L;
}

export function lpmToGpm(lpm: number): number {
  return lpm / GAL_TO_L;
}

export function psiToBar(psi: number): number {
  return psi * PSI_TO_BAR;
}

export function barToPsi(bar: number): number {
  return bar / PSI_TO_BAR;
}

export function psiPerFtToBarPerM(psiPerFt: number): number {
  return psiPerFt * PSI_PER_FT_TO_BAR_PER_M;
}

export function barPerMToPsiPerFt(barPerM: number): number {
  return barPerM / PSI_PER_FT_TO_BAR_PER_M;
}

export function gpmPerFt2ToMmPerMin(gpmPerFt2: number): number {
  return gpmPerFt2 * GPM_PER_FT2_TO_MM_PER_MIN;
}

export function mmPerMinToGpmPerFt2(mmPerMin: number): number {
  return mmPerMin / GPM_PER_FT2_TO_MM_PER_MIN;
}

export function kUsToKMetric(kUs: number): number {
  return kUs * K_US_TO_K_METRIC;
}

export function kMetricToKUs(kMetric: number): number {
  return kMetric / K_US_TO_K_METRIC;
}

export function fpsToMps(fps: number): number {
  return fps * FT_TO_M;
}

export function mpsToFps(mps: number): number {
  return mps / FT_TO_M;
}

export function galToM3(gal: number): number {
  return gal * GAL_TO_M3;
}

export function m3ToGal(m3: number): number {
  return m3 / GAL_TO_M3;
}

export function convertUSToSI(value: number, category: UnitCategory): number {
  switch (category) {
    case "LENGTH_FT":
      return ftToM(value);
    case "DIAMETER_IN":
      return inToMm(value);
    case "AREA_FT2":
      return ft2ToM2(value);
    case "FLOW_GPM":
      return gpmToLpm(value);
    case "PRESSURE_PSI":
      return psiToBar(value);
    case "DENSITY_GPM_FT2":
      return gpmPerFt2ToMmPerMin(value);
    case "K_FACTOR_US":
      return kUsToKMetric(value);
    case "VELOCITY_FPS":
      return fpsToMps(value);
    case "VOLUME_GAL":
      return galToM3(value);
    case "DURATION_MIN":
    case "MULTIPLIER":
    case "ENUM_TEXT":
      return value;
  }
}

export function convertSIToUS(value: number, category: UnitCategory): number {
  switch (category) {
    case "LENGTH_FT":
      return mToFt(value);
    case "DIAMETER_IN":
      return mmToIn(value);
    case "AREA_FT2":
      return m2ToFt2(value);
    case "FLOW_GPM":
      return lpmToGpm(value);
    case "PRESSURE_PSI":
      return barToPsi(value);
    case "DENSITY_GPM_FT2":
      return mmPerMinToGpmPerFt2(value);
    case "K_FACTOR_US":
      return kMetricToKUs(value);
    case "VELOCITY_FPS":
      return mpsToFps(value);
    case "VOLUME_GAL":
      return m3ToGal(value);
    case "DURATION_MIN":
    case "MULTIPLIER":
    case "ENUM_TEXT":
      return value;
  }
}

// Display Rounding & Formatting Helpers (§4.3 & GM-27)
export function roundTankVolumeM3(volumeGal: number): number {
  return Math.ceil(galToM3(volumeGal));
}

export function roundTankVolumeGal(volumeGal: number): number {
  return Math.ceil(volumeGal / 250) * 250;
}

export function formatValueForDisplay(
  rawValueUS: number | null,
  category: UnitCategory,
  system: "SI" | "US",
  textValue?: string,
): string {
  if (category === "ENUM_TEXT") {
    return textValue ?? (rawValueUS !== null ? String(rawValueUS) : "—");
  }
  if (rawValueUS === null || !Number.isFinite(rawValueUS)) {
    return textValue ?? "—";
  }

  if (system === "SI") {
    const valSI = convertUSToSI(rawValueUS, category);
    switch (category) {
      case "LENGTH_FT":
        return `${valSI.toFixed(2)} m`;
      case "DIAMETER_IN":
        return `${valSI.toFixed(1)} mm`;
      case "AREA_FT2":
        return `${valSI.toFixed(1)} m²`;
      case "FLOW_GPM":
        return `${Math.round(valSI).toLocaleString("en-US")} L/min`;
      case "PRESSURE_PSI":
        return `${valSI.toFixed(2)} bar`;
      case "DENSITY_GPM_FT2":
        return `${valSI.toFixed(1)} mm/min`;
      case "K_FACTOR_US":
        return `${valSI.toFixed(1)} L/min/bar^0.5`;
      case "VELOCITY_FPS":
        return `${valSI.toFixed(2)} m/s`;
      case "VOLUME_GAL":
        return `${roundTankVolumeM3(rawValueUS).toLocaleString("en-US")} m³`;
      case "DURATION_MIN":
        return `${Math.round(rawValueUS)} min`;
      case "MULTIPLIER":
        return `×${rawValueUS.toFixed(2)}`;
    }
  }
  switch (category) {
    case "LENGTH_FT":
      return `${rawValueUS.toFixed(1)} ft`;
    case "DIAMETER_IN":
      return `${rawValueUS.toFixed(3)} in`;
    case "AREA_FT2":
      return `${Math.round(rawValueUS).toLocaleString("en-US")} ft²`;
    case "FLOW_GPM":
      return `${rawValueUS.toFixed(1)} GPM`;
    case "PRESSURE_PSI":
      return `${rawValueUS.toFixed(1)} PSI`;
    case "DENSITY_GPM_FT2":
      return `${rawValueUS.toFixed(2)} gpm/ft²`;
    case "K_FACTOR_US":
      return `${rawValueUS.toFixed(1)} gpm/psi^0.5`;
    case "VELOCITY_FPS":
      return `${rawValueUS.toFixed(1)} ft/s`;
    case "VOLUME_GAL":
      return `${roundTankVolumeGal(rawValueUS).toLocaleString("en-US")} US Gal`;
    case "DURATION_MIN":
      return `${Math.round(rawValueUS)} min`;
    case "MULTIPLIER":
      return `×${rawValueUS.toFixed(2)}`;
  }
}
