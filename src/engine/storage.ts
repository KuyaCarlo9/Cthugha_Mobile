import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type { ProjectInput } from "../schema/afss.schema";

export interface StorageDemandResult {
  protectionMode: "CMDA" | "CMSA" | "ESFR";
  commodityClass: string;
  arrangement: string;
  storageHeightFt: number;
  ceilingHeightFt: number;
  designDensityGpmPerFt2?: number;
  designAreaFt2: number;
  operatingHeadsN: number;
  minOperatingPressurePsi: number;
  recommendedKFactor: number;
  hoseAllowanceGpm: number;
  durationMinutes: number;
  citation: string;
}

/**
 * Evaluates NFPA 13 (2022) Chapters 20-23 high-piled ceiling-only storage demand
 * (CMDA, CMSA, ESFR) when `storageConfig.enabled === true` (GM-44).
 */
export function evaluateHighPiledStorage(input: ProjectInput): StorageDemandResult | undefined {
  const cfg = input.storageConfig;
  if (!cfg?.enabled) {
    return undefined;
  }

  const rules = nfpa13Data.storageRules;
  const rackPenalty = cfg.arrangement === "SINGLE_DOUBLE_ROW_RACK" && cfg.storageHeightFt > 20 ? 1 : 0;

  if (cfg.protectionMode === "ESFR") {
    const bands = rules.esfrByMaxCeilingFt;
    const matched =
      bands.find((b) => cfg.ceilingHeightFt <= b.maxCeilingFt + 1e-6) ?? bands[bands.length - 1];
    const extraPlasticPsi = cfg.commodityClass === "GROUP_A_PLASTIC" && rackPenalty > 0 ? 5 : 0;
    const minOperatingPressurePsi = matched.minPressurePsi + extraPlasticPsi;
    const operatingHeadsN = matched.operatingHeadsN;
    const designAreaFt2 = operatingHeadsN * 100.0;

    return {
      protectionMode: "ESFR",
      commodityClass: cfg.commodityClass,
      arrangement: cfg.arrangement,
      storageHeightFt: cfg.storageHeightFt,
      ceilingHeightFt: cfg.ceilingHeightFt,
      designAreaFt2,
      operatingHeadsN,
      minOperatingPressurePsi,
      recommendedKFactor: matched.kFactor,
      hoseAllowanceGpm: rules.hoseAllowanceGpm,
      durationMinutes: rules.defaultDurationMinutes,
      citation: "NFPA 13 (2022) Chapter 23 (ESFR Ceiling-Only Storage)",
    };
  }

  if (cfg.protectionMode === "CMSA") {
    const table = rules.cmsaHeadsByCommodity as Record<
      string,
      { operatingHeadsN: number; minPressurePsi: number; kFactor: number }
    >;
    const row = table[cfg.commodityClass] ?? table.CLASS_IV;
    const operatingHeadsN =
      row.operatingHeadsN + (cfg.commodityClass === "GROUP_A_PLASTIC" ? rackPenalty * 5 : 0);
    const designAreaFt2 = operatingHeadsN * 100.0;
    const hoseAllowanceGpm =
      cfg.commodityClass === "CLASS_IV" || cfg.commodityClass === "GROUP_A_PLASTIC" ? 500 : 250;

    return {
      protectionMode: "CMSA",
      commodityClass: cfg.commodityClass,
      arrangement: cfg.arrangement,
      storageHeightFt: cfg.storageHeightFt,
      ceilingHeightFt: cfg.ceilingHeightFt,
      designAreaFt2,
      operatingHeadsN,
      minOperatingPressurePsi: row.minPressurePsi,
      recommendedKFactor: row.kFactor,
      hoseAllowanceGpm,
      durationMinutes: 90,
      citation: "NFPA 13 (2022) Chapter 22 (CMSA Control Mode Specific Application)",
    };
  }

  // CMDA (Chapter 21)
  const cmdaDensityMap = rules.cmdaDensityGpmPerFt2ByCommodity as Record<string, number>;
  const baseDensity = cmdaDensityMap[cfg.commodityClass] ?? 0.45;
  const designDensityGpmPerFt2 = baseDensity + (rackPenalty > 0 ? 0.05 : 0);
  const dryMult = input.systemType === "dry" ? nfpa13Data.constants.dryAreaMultiplier : 1.0;
  const designAreaFt2 = rules.cmdaBaseAreaFt2 * dryMult;
  const operatingHeadsN = Math.max(1, Math.ceil(designAreaFt2 / 100.0));
  const minOperatingPressurePsi = Math.max(
    nfpa13Data.constants.minOperatingPressurePsi,
    ((designDensityGpmPerFt2 * 100.0) / Math.max(8.0, input.kFactor)) ** 2,
  );

  return {
    protectionMode: "CMDA",
    commodityClass: cfg.commodityClass,
    arrangement: cfg.arrangement,
    storageHeightFt: cfg.storageHeightFt,
    ceilingHeightFt: cfg.ceilingHeightFt,
    designDensityGpmPerFt2,
    designAreaFt2,
    operatingHeadsN,
    minOperatingPressurePsi,
    recommendedKFactor: Math.max(8.0, input.kFactor),
    hoseAllowanceGpm: 500,
    durationMinutes: 120,
    citation: "NFPA 13 (2022) Chapter 21 (CMDA Control Mode Density/Area)",
  };
}
