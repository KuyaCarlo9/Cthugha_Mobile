import pipesCatalog from "../data/catalogs/pipes.json";
import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type {
  GraphEdge,
  GraphNode,
  HazardClass,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
} from "../schema/afss.schema";
import type { RemoteAreaGeometry } from "./geometry";

export interface MaterializedNetwork {
  nodes: GraphNode[];
  edges: GraphEdge[];
  branchLineHeadCounts: number[];
  cFactor: number;
  recommendedCrossMainNominalIn: NominalPipeSize;
  recommendedFeedMainNominalIn: NominalPipeSize;
  recommendedRiserNominalIn: NominalPipeSize;
  actualCrossMainNominalIn: NominalPipeSize;
  actualFeedMainNominalIn: NominalPipeSize;
  actualRiserNominalIn: NominalPipeSize;
  crossMainNominalIn: NominalPipeSize;
  feedMainNominalIn: NominalPipeSize;
  riserNominalIn: NominalPipeSize;
  crossMainSpanFt: number;
  crossMainLengthFt: number;
  feedMainLengthFt: number;
  riserLengthFt: number;
  isMainRunShorterThanCrossMain: boolean;
}

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

function getMaterialAvailableSizes(materialId: PipeMaterialId): NominalPipeSize[] {
  const material = pipesCatalog.materials[materialId];
  const ids = material.internalDiametersIn as Record<string, number | undefined>;
  return NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");
}

function clampToMaterialSizeRange(materialId: PipeMaterialId, nominalIn: NominalPipeSize): NominalPipeSize {
  const available = getMaterialAvailableSizes(materialId);
  if (available.length === 0) {
    return nominalIn;
  }
  const targetIdx = NOMINAL_SIZE_ORDER.indexOf(nominalIn);
  const minAvail = available[0];
  const maxAvail = available[available.length - 1];
  const minIdx = NOMINAL_SIZE_ORDER.indexOf(minAvail);
  const maxIdx = NOMINAL_SIZE_ORDER.indexOf(maxAvail);

  if (targetIdx >= 0 && targetIdx < minIdx) {
    return minAvail;
  }
  if (targetIdx > maxIdx) {
    return maxAvail;
  }
  if (available.includes(nominalIn)) {
    return nominalIn;
  }
  return available.find((sz) => NOMINAL_SIZE_ORDER.indexOf(sz) >= targetIdx) ?? maxAvail;
}

export function getActualPipeIdIn(materialId: PipeMaterialId, nominalIn: NominalPipeSize): number {
  const effectiveSize = clampToMaterialSizeRange(materialId, nominalIn);
  const material = pipesCatalog.materials[materialId];
  const ids = material.internalDiametersIn as Record<string, number | undefined>;
  const direct = ids[effectiveSize];
  if (typeof direct === "number") {
    return direct;
  }
  const available = getMaterialAvailableSizes(materialId);
  if (available.length > 0) {
    return ids[available[available.length - 1]] as number;
  }
  const sch40 = pipesCatalog.materials.BLACK_STEEL_SCH40.internalDiametersIn as Record<string, number>;
  return sch40[nominalIn] ?? 4.026;
}

export function resolveCFactor(input: ProjectInput): number {
  if (input.cFactorOverride !== undefined) {
    return input.cFactorOverride;
  }
  const cSpec = nfpa13Data.cFactors[input.pipeMaterialId];
  if (input.systemType === "dry") {
    if (input.hasListedNitrogenGenerator98Pct && cSpec.dryNitrogen98 !== null) {
      return cSpec.dryNitrogen98;
    }
    return cSpec.dry ?? cSpec.wet;
  }
  return cSpec.wet;
}

function computeVelocityFps(flowGpm: number, internalDiameterIn: number): number {
  return (0.4085 * flowGpm) / (internalDiameterIn * internalDiameterIn);
}

export function seedBranchNominalSize(
  hazard: HazardClass,
  cumulativeHeads: number,
  estFlowGpm: number,
  materialId: PipeMaterialId,
  override?: NominalPipeSize,
): NominalPipeSize {
  if (override !== undefined) {
    return clampToMaterialSizeRange(materialId, override);
  }

  // NFPA 13 Chapter 27 Pipe Schedule tables (Tables 27.2.2.1.1 & 27.2.3.1.1) per §4.2 Stage 2.2
  if (hazard === "LH") {
    if (cumulativeHeads <= 1) return clampToMaterialSizeRange(materialId, "1");
    if (cumulativeHeads <= 2) return clampToMaterialSizeRange(materialId, "1-1/4");
    if (cumulativeHeads <= 5) return clampToMaterialSizeRange(materialId, "1-1/2");
    const lhSchedule = nfpa13Data.pipeScheduleMaxHeads.LH.filter((row) => row.maxHeads <= 10);
    for (const row of lhSchedule) {
      if (cumulativeHeads <= row.maxHeads) {
        return clampToMaterialSizeRange(materialId, row.nominalIn as NominalPipeSize);
      }
    }
  } else if (hazard === "OH1" || hazard === "OH2") {
    if (cumulativeHeads <= 1) return clampToMaterialSizeRange(materialId, "1");
    if (cumulativeHeads <= 2) return clampToMaterialSizeRange(materialId, "1-1/4");
    if (cumulativeHeads <= 5) return clampToMaterialSizeRange(materialId, "1-1/2");
    const ohSchedule = nfpa13Data.pipeScheduleMaxHeads.OH.filter((row) => row.maxHeads <= 20);
    for (const row of ohSchedule) {
      if (cumulativeHeads <= row.maxHeads) {
        return clampToMaterialSizeRange(materialId, row.nominalIn as NominalPipeSize);
      }
    }
  }

  // Fallback for EH1/EH2 or overflow head counts: smallest available catalog size with V <= 20.0 ft/s
  const available = getMaterialAvailableSizes(materialId);
  for (const candidate of available) {
    const idIn = getActualPipeIdIn(materialId, candidate);
    if (computeVelocityFps(estFlowGpm, idIn) <= 20.0) {
      return candidate;
    }
  }
  return available[available.length - 1] ?? "3";
}

export function seedMainNominalSize(
  flowGpm: number,
  maxVelocityFps: number,
  minNominalIn: NominalPipeSize,
  materialId: PipeMaterialId,
  override?: NominalPipeSize,
): NominalPipeSize {
  if (override !== undefined) {
    return clampToMaterialSizeRange(materialId, override);
  }

  const minIdx = Math.max(0, NOMINAL_SIZE_ORDER.indexOf(minNominalIn));
  const available = getMaterialAvailableSizes(materialId);
  const candidates = available.filter((sz) => NOMINAL_SIZE_ORDER.indexOf(sz) >= minIdx);
  const searchPool = candidates.length > 0 ? candidates : available;

  for (const candidate of searchPool) {
    const idIn = getActualPipeIdIn(materialId, candidate);
    if (computeVelocityFps(flowGpm, idIn) <= maxVelocityFps) {
      return candidate;
    }
  }
  return searchPool[searchPool.length - 1] ?? "3";
}

export function materializeNetwork(input: ProjectInput, geom: RemoteAreaGeometry): MaterializedNetwork {
  const cFactor = resolveCFactor(input);
  const materialId = input.pipeMaterialId;
  const estTotalSprinklerFlowGpm = geom.totalOperatingHeadsN * geom.remoteHeadFlowGpm;

  const recommendedCrossMainNominalIn = seedMainNominalSize(
    estTotalSprinklerFlowGpm,
    12.0,
    "1-1/2",
    materialId,
  );
  const recommendedFeedMainNominalIn = seedMainNominalSize(estTotalSprinklerFlowGpm, 10.0, "2", materialId);
  const recommendedRiserNominalIn = seedMainNominalSize(estTotalSprinklerFlowGpm, 10.0, "2", materialId);

  if (input.network.kind === "graph") {
    const crossMainEdge = input.network.edges.find((e) => e.group === "CROSS_MAIN");
    const feedMainEdge = input.network.edges.find((e) => e.group === "FEED_MAIN");
    const riserEdge = input.network.edges.find((e) => e.group === "RISER");

    const crossMainSpanFt = input.network.edges
      .filter((e) => e.group === "CROSS_MAIN")
      .reduce((acc, e) => acc + e.lengthFt, 0);
    const feedMainLengthFt = input.network.edges
      .filter((e) => e.group === "FEED_MAIN")
      .reduce((acc, e) => acc + e.lengthFt, 0);

    const riserLengthFt = input.network.edges
      .filter((e) => e.group === "RISER")
      .reduce((acc, e) => acc + e.lengthFt, 0);

    const actualCrossMain = crossMainEdge?.nominalIn ?? recommendedCrossMainNominalIn;
    const actualFeedMain = feedMainEdge?.nominalIn ?? recommendedFeedMainNominalIn;
    const actualRiser = riserEdge?.nominalIn ?? recommendedRiserNominalIn;

    return {
      nodes: input.network.nodes,
      edges: input.network.edges,
      branchLineHeadCounts: [],
      cFactor,
      recommendedCrossMainNominalIn,
      recommendedFeedMainNominalIn,
      recommendedRiserNominalIn,
      actualCrossMainNominalIn: actualCrossMain,
      actualFeedMainNominalIn: actualFeedMain,
      actualRiserNominalIn: actualRiser,
      crossMainNominalIn: actualCrossMain,
      feedMainNominalIn: actualFeedMain,
      riserNominalIn: actualRiser,
      crossMainSpanFt,
      crossMainLengthFt: crossMainSpanFt,
      feedMainLengthFt,
      riserLengthFt,
      isMainRunShorterThanCrossMain: false,
    };
  }

  const overrides = input.network.pipeGroupOverrides ?? {};
  const actualCrossMainNominalIn = seedMainNominalSize(
    estTotalSprinklerFlowGpm,
    12.0,
    "1-1/2",
    materialId,
    overrides.crossMainNominalIn,
  );
  const actualFeedMainNominalIn = seedMainNominalSize(
    estTotalSprinklerFlowGpm,
    10.0,
    "2",
    materialId,
    overrides.feedMainNominalIn,
  );
  const actualRiserNominalIn = seedMainNominalSize(
    estTotalSprinklerFlowGpm,
    10.0,
    "2",
    materialId,
    overrides.riserNominalIn,
  );

  const zTopFt = input.network.highestSprinklerElevFt;
  const S = geom.spacingAlongBranchFt;
  const L = geom.spacingBetweenBranchesFt;
  const nBr = geom.activeBranchLines;
  const Nb = geom.headsPerBranchNb;

  const crossMainSpanFt = (nBr - 1) * L;
  const mainRunFt = input.network.mainRunFt;
  const isMainRunShorterThanCrossMain = mainRunFt < crossMainSpanFt;
  const feedMainLengthFt = Math.max(0, mainRunFt - crossMainSpanFt);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const branchLineHeadCounts: number[] = [];

  for (let b = 1; b <= nBr; b++) {
    const headsOnThisBranch = b === nBr ? geom.headsOnLastBranch : Nb;
    branchLineHeadCounts.push(headsOnThisBranch);
    const yFt = (b - 1) * L;

    for (let k = 1; k <= headsOnThisBranch; k++) {
      const distFromCrossMainFt = (headsOnThisBranch - k) * S + S / 2;
      nodes.push({
        id: `H_${b}_${k}`,
        kind: "SPRINKLER",
        xFt: distFromCrossMainFt,
        yFt,
        zFt: zTopFt,
        kFactor: input.kFactor,
        minOperatingPressurePsi: nfpa13Data.constants.minOperatingPressurePsi,
      });
    }

    nodes.push({
      id: `J_${b}`,
      kind: "JUNCTION",
      xFt: 0,
      yFt,
      zFt: zTopFt,
    });

    for (let k = 1; k <= headsOnThisBranch; k++) {
      const fromNodeId = `H_${b}_${k}`;
      const toNodeId = k < headsOnThisBranch ? `H_${b}_${k + 1}` : `J_${b}`;
      const lengthFt = k < headsOnThisBranch ? S : S / 2;
      const estSegmentFlowGpm = k * geom.remoteHeadFlowGpm;
      const branchNominalIn = seedBranchNominalSize(
        input.hazardClass,
        k,
        estSegmentFlowGpm,
        materialId,
        overrides.branchNominalIn,
      );

      edges.push({
        id: `E_BR_${b}_${k}`,
        group: "BRANCH",
        fromNodeId,
        toNodeId,
        lengthFt,
        nominalIn: branchNominalIn,
        materialId,
        isSizeLocked: overrides.branchNominalIn !== undefined,
        autoDetectFittings: false,
        fittings: [],
      });
    }
  }

  // Cross-Main edges J_1 -> J_2 -> ... -> J_{n_br}
  for (let b = 1; b < nBr; b++) {
    edges.push({
      id: `E_CM_${b}`,
      group: "CROSS_MAIN",
      fromNodeId: `J_${b}`,
      toNodeId: `J_${b + 1}`,
      lengthFt: L,
      nominalIn: actualCrossMainNominalIn,
      materialId,
      isSizeLocked: overrides.crossMainNominalIn !== undefined,
      autoDetectFittings: false,
      fittings: [],
    });
  }

  // Riser Top and Riser Base nodes
  nodes.push({
    id: "R_TOP",
    kind: "RISER_TOP",
    xFt: 0,
    yFt: crossMainSpanFt + feedMainLengthFt,
    zFt: zTopFt,
  });

  nodes.push({
    id: "R_BASE",
    kind: "RISER_BASE",
    xFt: 0,
    yFt: crossMainSpanFt + feedMainLengthFt,
    zFt: 0,
  });

  // Feed Main edge J_{n_br} -> R_TOP (omitted if feedMainLengthFt <= 0 per §4.2 Stage 2.3)
  if (feedMainLengthFt > 0) {
    edges.push({
      id: "E_FM_1",
      group: "FEED_MAIN",
      fromNodeId: `J_${nBr}`,
      toNodeId: "R_TOP",
      lengthFt: feedMainLengthFt,
      nominalIn: actualFeedMainNominalIn,
      materialId,
      isSizeLocked: overrides.feedMainNominalIn !== undefined,
      autoDetectFittings: false,
      fittings: [],
    });
  }

  // Vertical System Riser edge R_TOP -> R_BASE (omitted if zTopFt <= 0 per §4.2 Stage 2.3)
  if (zTopFt > 0) {
    edges.push({
      id: "E_RISER_1",
      group: "RISER",
      fromNodeId: "R_TOP",
      toNodeId: "R_BASE",
      lengthFt: zTopFt,
      nominalIn: actualRiserNominalIn,
      materialId,
      isSizeLocked: overrides.riserNominalIn !== undefined,
      autoDetectFittings: false,
      fittings: [],
    });
  }

  return {
    nodes,
    edges,
    branchLineHeadCounts,
    cFactor,
    recommendedCrossMainNominalIn,
    recommendedFeedMainNominalIn,
    recommendedRiserNominalIn,
    actualCrossMainNominalIn,
    actualFeedMainNominalIn,
    actualRiserNominalIn,
    crossMainNominalIn: actualCrossMainNominalIn,
    feedMainNominalIn: actualFeedMainNominalIn,
    riserNominalIn: actualRiserNominalIn,
    crossMainSpanFt,
    crossMainLengthFt: crossMainSpanFt,
    feedMainLengthFt,
    riserLengthFt: zTopFt,
    isMainRunShorterThanCrossMain,
  };
}
