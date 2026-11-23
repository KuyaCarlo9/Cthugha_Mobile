import nfpa13Data from "../../data/standards/nfpa13-2022.json";
import type { DurationMinutes, HazardClass } from "../../schema/afss.schema";

export interface HazardDefaultsInfo {
  designDensityGpmPerFt2: number;
  baseDesignAreaFt2: number;
  totalHoseAllowanceGpm: number;
  defaultDurationMinutes: DurationMinutes;
  defaultSpacingAlongBranchFt: number;
  defaultSpacingBetweenBranchesFt: number;
  maxSpacingFt: number;
  maxProtectionAreaPerHeadFt2: number;
  qrReductionEligible: boolean;
}

export function getHazardDefaults(hazardClass: HazardClass): HazardDefaultsInfo {
  const key = hazardClass === "STORAGE_OVER_12FT" ? "OH1" : hazardClass;
  const spec = nfpa13Data.hazards[key];
  return {
    designDensityGpmPerFt2: spec.designDensityGpmPerFt2,
    baseDesignAreaFt2: spec.baseDesignAreaFt2,
    totalHoseAllowanceGpm: spec.totalHoseAllowanceGpm,
    defaultDurationMinutes: spec.defaultDurationMinutes as DurationMinutes,
    defaultSpacingAlongBranchFt: spec.defaultSpacingAlongBranchFt,
    defaultSpacingBetweenBranchesFt: spec.defaultSpacingBetweenBranchesFt,
    maxSpacingFt: spec.maxSpacingFt,
    maxProtectionAreaPerHeadFt2: spec.maxProtectionAreaPerHeadFt2,
    qrReductionEligible: spec.qrReductionEligible,
  };
}

export function isQrEligibleCombination(systemType: "wet" | "dry", hazardClass: HazardClass): boolean {
  return systemType === "wet" && (hazardClass === "LH" || hazardClass === "OH1" || hazardClass === "OH2");
}
