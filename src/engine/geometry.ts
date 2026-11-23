import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type { HazardClass, ProjectInput } from "../schema/afss.schema";

export interface RemoteAreaGeometry {
  baseAreaFt2: number;
  dryMultiplier: number;
  slopeMultiplier: number;
  qrReductionPct: number;
  finalAreaFt2: number;
  designDensityGpmPerFt2: number;
  spacingAlongBranchFt: number;
  spacingBetweenBranchesFt: number;
  coveragePerHeadFt2: number;
  totalOperatingHeadsN: number;
  headsPerBranchNb: number;
  activeBranchLines: number;
  headsOnLastBranch: number;
  remoteHeadFlowGpm: number;
  remoteHeadPressurePsi: number;
}

interface HazardDefaultSpec {
  designDensityGpmPerFt2: number;
  baseDesignAreaFt2: number;
  defaultSpacingAlongBranchFt: number;
  defaultSpacingBetweenBranchesFt: number;
  qrReductionEligible: boolean;
}

function getHazardSpec(hazardClass: HazardClass): HazardDefaultSpec {
  if (hazardClass === "STORAGE_OVER_12FT") {
    return nfpa13Data.hazards.EH1;
  }
  return nfpa13Data.hazards[hazardClass];
}

export function computeQuickResponseReductionPct(
  systemType: "wet" | "dry",
  hazardClass: HazardClass,
  isQuickResponse: boolean,
  ceilingHeightFt?: number,
): number {
  const isEligibleHazard = hazardClass === "LH" || hazardClass === "OH1" || hazardClass === "OH2";
  if (
    systemType !== "wet" ||
    !isEligibleHazard ||
    !isQuickResponse ||
    ceilingHeightFt === undefined ||
    ceilingHeightFt > nfpa13Data.constants.maxQrCeilingHeightFt
  ) {
    return 0.0;
  }
  if (ceilingHeightFt <= 10.0) {
    return 40.0;
  }
  return 55.0 - 1.5 * ceilingHeightFt;
}

export function computeRemoteAreaGeometry(input: ProjectInput): RemoteAreaGeometry {
  const hazardDef = getHazardSpec(input.hazardClass);

  const designDensityGpmPerFt2 = input.designDensityGpmPerFt2Override ?? hazardDef.designDensityGpmPerFt2;
  const baseAreaFt2 = input.baseDesignAreaFt2Override ?? hazardDef.baseDesignAreaFt2;

  const spacingAlongBranchFt =
    input.network.kind === "idealized-tree" && input.network.spacingAlongBranchFt !== undefined
      ? input.network.spacingAlongBranchFt
      : hazardDef.defaultSpacingAlongBranchFt;

  const spacingBetweenBranchesFt =
    input.network.kind === "idealized-tree" && input.network.spacingBetweenBranchesFt !== undefined
      ? input.network.spacingBetweenBranchesFt
      : hazardDef.defaultSpacingBetweenBranchesFt;

  const coveragePerHeadFt2 = spacingAlongBranchFt * spacingBetweenBranchesFt;

  const qrReductionPct = computeQuickResponseReductionPct(
    input.systemType,
    input.hazardClass,
    input.isQuickResponse,
    input.ceilingHeightFt,
  );

  const dryMultiplier = input.systemType === "dry" ? nfpa13Data.constants.dryAreaMultiplier : 1.0;
  const slopeMultiplier = input.isSlopedCeilingOver2In12 ? nfpa13Data.constants.slopedCeilingMultiplier : 1.0;
  const qrMultiplier = 1.0 - qrReductionPct / 100.0;

  const finalAreaFt2 = baseAreaFt2 * dryMultiplier * slopeMultiplier * qrMultiplier;

  const totalOperatingHeadsN = Math.ceil(finalAreaFt2 / coveragePerHeadFt2);
  const headsPerBranchNb = Math.ceil((1.2 * Math.sqrt(finalAreaFt2)) / spacingAlongBranchFt);
  const activeBranchLines = Math.ceil(totalOperatingHeadsN / headsPerBranchNb);
  const headsOnLastBranch = totalOperatingHeadsN - (activeBranchLines - 1) * headsPerBranchNb;

  const kFactor = input.kFactor;
  const minOperatingPressurePsi = nfpa13Data.constants.minOperatingPressurePsi;
  const minHeadFlow7Psi = kFactor * Math.sqrt(minOperatingPressurePsi);
  const densityFlowGpm = designDensityGpmPerFt2 * coveragePerHeadFt2;
  const remoteHeadFlowGpm = Math.max(densityFlowGpm, minHeadFlow7Psi);
  const remoteHeadPressurePsi = (remoteHeadFlowGpm / kFactor) ** 2;

  return {
    baseAreaFt2,
    dryMultiplier,
    slopeMultiplier,
    qrReductionPct,
    finalAreaFt2,
    designDensityGpmPerFt2,
    spacingAlongBranchFt,
    spacingBetweenBranchesFt,
    coveragePerHeadFt2,
    totalOperatingHeadsN,
    headsPerBranchNb,
    activeBranchLines,
    headsOnLastBranch,
    remoteHeadFlowGpm,
    remoteHeadPressurePsi,
  };
}
