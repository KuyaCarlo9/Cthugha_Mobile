import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type { HazardClass, ProjectInput, SprinklerCurveMode } from "../schema/afss.schema";
import { evaluateHighPiledStorage, type StorageDemandResult } from "./storage";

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
  sprinklerCurveMode: SprinklerCurveMode;
  storageDemand?: StorageDemandResult;
}

interface HazardDefaultSpec {
  designDensityGpmPerFt2: number;
  baseDesignAreaFt2: number;
  defaultSpacingAlongBranchFt: number;
  defaultSpacingBetweenBranchesFt: number;
  qrReductionEligible: boolean;
}

interface ExtendedCoverageFlowEntry {
  maxSpanFt: number;
  minFlowGpm: number;
}

function getHazardSpec(hazardClass: HazardClass): HazardDefaultSpec {
  if (hazardClass === "STORAGE_OVER_12FT") {
    return nfpa13Data.hazards.EH1;
  }
  return nfpa13Data.hazards[hazardClass];
}

function lookupExtendedCoverageMinFlowGpm(hazardClass: HazardClass, maxSpanFt: number): number {
  const table = nfpa13Data.extendedCoverage.minFlowGpmByHazardAndMaxSpanFt as Record<
    string,
    ExtendedCoverageFlowEntry[] | undefined
  >;
  const entries = table[hazardClass];
  if (!entries || entries.length === 0) {
    return 0;
  }
  for (const entry of entries) {
    if (maxSpanFt <= entry.maxSpanFt + 1e-9) {
      return entry.minFlowGpm;
    }
  }
  return entries[entries.length - 1].minFlowGpm;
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
  const storageDemand = evaluateHighPiledStorage(input);
  if (storageDemand) {
    const spacingAlongBranchFt = 10.0;
    const spacingBetweenBranchesFt = 10.0;
    const coveragePerHeadFt2 = 100.0;
    const totalOperatingHeadsN = storageDemand.operatingHeadsN;
    const headsPerBranchNb = Math.min(
      totalOperatingHeadsN,
      Math.max(1, Math.ceil((1.2 * Math.sqrt(storageDemand.designAreaFt2)) / spacingAlongBranchFt)),
    );
    const activeBranchLines = Math.ceil(totalOperatingHeadsN / headsPerBranchNb);
    const headsOnLastBranch = totalOperatingHeadsN - (activeBranchLines - 1) * headsPerBranchNb;
    const kEff = Math.max(input.kFactor, storageDemand.recommendedKFactor);
    const remoteHeadPressurePsi = storageDemand.minOperatingPressurePsi;
    const remoteHeadFlowGpm = kEff * Math.sqrt(remoteHeadPressurePsi);

    return {
      baseAreaFt2: storageDemand.designAreaFt2,
      dryMultiplier: 1.0,
      slopeMultiplier: 1.0,
      qrReductionPct: 0.0,
      finalAreaFt2: storageDemand.designAreaFt2,
      designDensityGpmPerFt2: storageDemand.designDensityGpmPerFt2 ?? remoteHeadFlowGpm / coveragePerHeadFt2,
      spacingAlongBranchFt,
      spacingBetweenBranchesFt,
      coveragePerHeadFt2,
      totalOperatingHeadsN,
      headsPerBranchNb,
      activeBranchLines,
      headsOnLastBranch,
      remoteHeadFlowGpm,
      remoteHeadPressurePsi,
      sprinklerCurveMode: "STANDARD_SPRAY",
      storageDemand,
    };
  }

  const hazardDef = getHazardSpec(input.hazardClass);
  const sprinklerCurveMode: SprinklerCurveMode = input.sprinklerCurveMode ?? "STANDARD_SPRAY";
  const kFactor = input.kFactor;
  const minOperatingPressurePsi = nfpa13Data.constants.minOperatingPressurePsi;
  const minHeadFlow7Psi = kFactor * Math.sqrt(minOperatingPressurePsi);

  // RESIDENTIAL mode (NFPA 13 §19.4.1 / §19.4.2, GM-35)
  if (sprinklerCurveMode === "RESIDENTIAL") {
    const designDensityGpmPerFt2 =
      input.designDensityGpmPerFt2Override ?? nfpa13Data.residential.minDesignDensityGpmPerFt2;

    const spacingAlongBranchFt =
      input.network.kind === "idealized-tree" && input.network.spacingAlongBranchFt !== undefined
        ? input.network.spacingAlongBranchFt
        : hazardDef.defaultSpacingAlongBranchFt;

    const spacingBetweenBranchesFt =
      input.network.kind === "idealized-tree" && input.network.spacingBetweenBranchesFt !== undefined
        ? input.network.spacingBetweenBranchesFt
        : hazardDef.defaultSpacingBetweenBranchesFt;

    const coveragePerHeadFt2 = spacingAlongBranchFt * spacingBetweenBranchesFt;
    const totalOperatingHeadsN = Math.min(
      nfpa13Data.residential.maxCompartmentHeads,
      Math.max(1, input.residentialCompartmentHeads ?? nfpa13Data.residential.maxCompartmentHeads),
    );
    const headsPerBranchNb = Math.min(
      totalOperatingHeadsN,
      Math.max(1, Math.ceil(Math.sqrt(totalOperatingHeadsN))),
    );
    const activeBranchLines = Math.ceil(totalOperatingHeadsN / headsPerBranchNb);
    const headsOnLastBranch = totalOperatingHeadsN - (activeBranchLines - 1) * headsPerBranchNb;

    const finalAreaFt2 = totalOperatingHeadsN * coveragePerHeadFt2;
    const baseAreaFt2 = input.baseDesignAreaFt2Override ?? finalAreaFt2;

    const remoteHeadFlowGpm = Math.max(
      designDensityGpmPerFt2 * coveragePerHeadFt2,
      nfpa13Data.residential.minHeadFlowGpm,
      minHeadFlow7Psi,
    );
    const remoteHeadPressurePsi = (remoteHeadFlowGpm / kFactor) ** 2;

    return {
      baseAreaFt2,
      dryMultiplier: 1.0,
      slopeMultiplier: 1.0,
      qrReductionPct: 0.0,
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
      sprinklerCurveMode,
    };
  }

  const designDensityGpmPerFt2 = input.designDensityGpmPerFt2Override ?? hazardDef.designDensityGpmPerFt2;
  const baseAreaFt2 = input.baseDesignAreaFt2Override ?? hazardDef.baseDesignAreaFt2;

  const defaultSpacingAlongFt =
    sprinklerCurveMode === "EXTENDED_COVERAGE"
      ? nfpa13Data.extendedCoverage.maxSpacingFt
      : hazardDef.defaultSpacingAlongBranchFt;
  const defaultSpacingBetweenFt =
    sprinklerCurveMode === "EXTENDED_COVERAGE"
      ? nfpa13Data.extendedCoverage.maxSpacingFt
      : hazardDef.defaultSpacingBetweenBranchesFt;

  const spacingAlongBranchFt =
    input.network.kind === "idealized-tree" && input.network.spacingAlongBranchFt !== undefined
      ? input.network.spacingAlongBranchFt
      : defaultSpacingAlongFt;

  const spacingBetweenBranchesFt =
    input.network.kind === "idealized-tree" && input.network.spacingBetweenBranchesFt !== undefined
      ? input.network.spacingBetweenBranchesFt
      : defaultSpacingBetweenFt;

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

  // EXTENDED_COVERAGE mode (NFPA 13 Table 11.2.2.1.2 & §19.2.3.2.5, GM-35)
  if (sprinklerCurveMode === "EXTENDED_COVERAGE") {
    const totalOperatingHeadsN = Math.max(
      nfpa13Data.extendedCoverage.minOperatingHeads,
      Math.ceil(finalAreaFt2 / coveragePerHeadFt2),
    );
    const headsPerBranchNb = Math.min(
      totalOperatingHeadsN,
      Math.max(1, Math.ceil((1.2 * Math.sqrt(finalAreaFt2)) / spacingAlongBranchFt)),
    );
    const activeBranchLines = Math.ceil(totalOperatingHeadsN / headsPerBranchNb);
    const headsOnLastBranch = totalOperatingHeadsN - (activeBranchLines - 1) * headsPerBranchNb;

    const maxSpanFt = Math.max(spacingAlongBranchFt, spacingBetweenBranchesFt);
    const ecMinListedFlowGpm = lookupExtendedCoverageMinFlowGpm(input.hazardClass, maxSpanFt);
    const densityFlowGpm = designDensityGpmPerFt2 * coveragePerHeadFt2;
    const remoteHeadFlowGpm = Math.max(densityFlowGpm, minHeadFlow7Psi, ecMinListedFlowGpm);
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
      sprinklerCurveMode,
    };
  }

  // STANDARD_SPRAY mode (100% identical to Tier 1)
  const totalOperatingHeadsN = Math.ceil(finalAreaFt2 / coveragePerHeadFt2);
  const headsPerBranchNb = Math.ceil((1.2 * Math.sqrt(finalAreaFt2)) / spacingAlongBranchFt);
  const activeBranchLines = Math.ceil(totalOperatingHeadsN / headsPerBranchNb);
  const headsOnLastBranch = totalOperatingHeadsN - (activeBranchLines - 1) * headsPerBranchNb;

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
    sprinklerCurveMode,
  };
}
