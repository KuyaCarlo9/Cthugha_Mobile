import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type { KFactor, ProjectInput } from "../schema/afss.schema";

export interface SprinklerRecommendationResult {
  recommendedType: "STANDARD_SPRAY" | "QUICK_RESPONSE" | "EXTENDED_COVERAGE" | "CMSA" | "ESFR";
  recommendedKFactor: KFactor;
  temperatureRatingF: number;
  temperatureClass: "ORDINARY" | "INTERMEDIATE" | "HIGH" | "EXTRA_HIGH";
  orientation: "PENDENT" | "UPRIGHT" | "SIDEWALL";
  rationale: string;
  tier4Advisory: boolean;
}

function selectTemperatureBand(maxAmbientCeilingTempF: number): {
  ratingF: number;
  temperatureClass: SprinklerRecommendationResult["temperatureClass"];
  bulbColor: string;
} {
  for (const band of nfpa13Data.temperatureRatings.bands) {
    if (maxAmbientCeilingTempF <= band.maxAmbientTempF) {
      return {
        ratingF: band.ratingF,
        temperatureClass: band.temperatureClass as SprinklerRecommendationResult["temperatureClass"],
        bulbColor: band.bulbColor,
      };
    }
  }
  return {
    ratingF: 360,
    temperatureClass: "EXTRA_HIGH",
    bulbColor: "Mauve",
  };
}

function selectOrientation(input: ProjectInput): SprinklerRecommendationResult["orientation"] {
  if (input.systemType === "dry") {
    return "UPRIGHT";
  }
  if (input.ceilingConstruction === "EXPOSED_UNOBSTRUCTED") {
    return "UPRIGHT";
  }
  if (
    input.ceilingConstruction === "CORRIDOR_NARROW" &&
    (input.hazardClass === "LH" || input.hazardClass === "OH1")
  ) {
    return "SIDEWALL";
  }
  return "PENDENT";
}

/**
 * NFPA 13 (2022) Table 7.2.4.1 & Occupancy Sprinkler Recommender Matrix (GM-41).
 */
export function recommendSprinkler(input: ProjectInput): SprinklerRecommendationResult {
  const ambientTempF = input.maxAmbientCeilingTempF ?? 100;
  const tempBand = selectTemperatureBand(ambientTempF);
  const orientation = selectOrientation(input);

  const isHighCeiling = input.ceilingHeightFt !== undefined && input.ceilingHeightFt > 30.0;
  if (input.hazardClass === "STORAGE_OVER_12FT" || isHighCeiling) {
    const recommendedType = input.systemType === "dry" ? "CMSA" : "ESFR";
    return {
      recommendedType,
      recommendedKFactor: 16.8,
      temperatureRatingF: tempBand.ratingF,
      temperatureClass: tempBand.temperatureClass,
      orientation,
      rationale: `High-piled storage (>12 ft) or ceiling >30 ft requires ${recommendedType} (K-16.8) Tier 4 evaluation; ${tempBand.temperatureClass} (${tempBand.ratingF}°F, ${tempBand.bulbColor} bulb) selected for ${ambientTempF.toFixed(0)}°F ambient.`,
      tier4Advisory: true,
    };
  }

  let recommendedType: SprinklerRecommendationResult["recommendedType"] = "STANDARD_SPRAY";
  let recommendedKFactor: KFactor = 5.6;

  if (input.sprinklerCurveMode === "EXTENDED_COVERAGE") {
    recommendedType = "EXTENDED_COVERAGE";
    recommendedKFactor = input.hazardClass === "LH" ? 5.6 : 11.2;
  } else if (
    input.isQuickResponse &&
    input.systemType === "wet" &&
    (input.hazardClass === "LH" || input.hazardClass === "OH1" || input.hazardClass === "OH2")
  ) {
    recommendedType = "QUICK_RESPONSE";
    recommendedKFactor = input.hazardClass === "OH2" ? 8.0 : 5.6;
  } else if (input.hazardClass === "LH" && input.systemType === "wet") {
    recommendedType = "QUICK_RESPONSE";
    recommendedKFactor = 5.6;
  } else if (input.hazardClass === "OH1") {
    recommendedType = "STANDARD_SPRAY";
    recommendedKFactor = 5.6;
  } else if (input.hazardClass === "OH2") {
    recommendedType = "STANDARD_SPRAY";
    recommendedKFactor = 8.0;
  } else if (input.hazardClass === "EH1") {
    recommendedType = "STANDARD_SPRAY";
    recommendedKFactor = 8.0;
  } else {
    recommendedType = "STANDARD_SPRAY";
    recommendedKFactor = 11.2;
  }

  return {
    recommendedType,
    recommendedKFactor,
    temperatureRatingF: tempBand.ratingF,
    temperatureClass: tempBand.temperatureClass,
    orientation,
    rationale: `NFPA 13 Table 7.2.4.1 ${tempBand.temperatureClass} (${tempBand.ratingF}°F, ${tempBand.bulbColor}) ${orientation.toLowerCase()} ${recommendedType.replace("_", " ").toLowerCase()} K-${recommendedKFactor} for ${input.hazardClass} (${input.systemType}).`,
    tier4Advisory: false,
  };
}
