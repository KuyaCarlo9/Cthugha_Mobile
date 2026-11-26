import pipesCatalog from "../data/catalogs/pipes.json";
import type {
  AutoSizerResizedEdge,
  GraphEdge,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
} from "../schema/afss.schema";
import {
  resolveMaterialActualIdIn,
  solveGeneralTreeDag,
  type GraphTreeHydraulicsResult,
} from "./graphSolver";
import { pipeVelocityFtPerSec, type RemoteAreaGeometryLike } from "./hydraulics";

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

const MAX_AUTO_SIZER_ITERATIONS = 10;

export const AUTO_SIZER_VELOCITY_CAPS_FPS: Record<GraphEdge["group"], number> = {
  BRANCH: 20.0,
  CROSS_MAIN: 12.0,
  FEED_MAIN: 10.0,
  RISER: 10.0,
};

export interface AutoSizerSummary {
  enabled: true;
  iterations: number;
  converged: boolean;
  resizedEdges: AutoSizerResizedEdge[];
}

export interface AutoSizeGraphTreeResult {
  edges: GraphEdge[];
  hydraulicsResult: GraphTreeHydraulicsResult;
  summary: AutoSizerSummary;
}

function getAvailableNominalSizes(materialId: PipeMaterialId): NominalPipeSize[] {
  const material = pipesCatalog.materials[materialId];
  const ids = material.internalDiametersIn as Record<string, number | undefined>;
  return NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");
}

function findSmallestCompliantSizeIndex(
  flowGpm: number,
  materialId: PipeMaterialId,
  availableSizes: NominalPipeSize[],
  velocityCapFps: number,
): number {
  for (let i = 0; i < availableSizes.length; i++) {
    const idIn = resolveMaterialActualIdIn(materialId, availableSizes[i]);
    if (pipeVelocityFtPerSec(flowGpm, idIn) <= velocityCapFps) {
      return i;
    }
  }
  return Math.max(0, availableSizes.length - 1);
}

/**
 * Iterative per-segment pipe auto-sizer for kind="graph" Tree DAG networks (GM-33).
 *
 * - Evaluates solveGeneralTreeDag up to 10 passes.
 * - Enforces velocity caps: BRANCH <= 20.0 ft/s, CROSS_MAIN <= 12.0 ft/s,
 *   FEED_MAIN <= 10.0 ft/s, RISER <= 10.0 ft/s.
 * - Adjusts ONLY edges where edge.isSizeLocked === false within the edge material's catalog sizes.
 * - Uses a monotonic upsize floor per edge so once an edge is upsized to clear a velocity
 *   exceedance it is never downsized back below that floor, guaranteeing oscillation-free convergence.
 */
export function autoSizeGraphTree(
  input: ProjectInput,
  geom: RemoteAreaGeometryLike,
): AutoSizeGraphTreeResult {
  if (input.network.kind !== "graph") {
    const hydraulicsResult = solveGeneralTreeDag(input, geom);
    return {
      edges: [],
      hydraulicsResult,
      summary: {
        enabled: true,
        iterations: 1,
        converged: true,
        resizedEdges: [],
      },
    };
  }

  const originalEdges = input.network.edges;
  const originalNominalByEdgeId = new Map<string, NominalPipeSize>(
    originalEdges.map((e) => [e.id, e.nominalIn]),
  );

  // Clone edges so input is never mutated (Engine Purity invariant)
  const workingEdges: GraphEdge[] = originalEdges.map((e) => ({
    ...e,
    fittings: e.fittings.map((f) => ({ ...f })),
  }));

  // Monotonic floor index per edgeId prevents upsize/downsize ping-pong oscillation
  const minFloorIdxByEdgeId = new Map<string, number>();

  let hydraulicsResult = solveGeneralTreeDag(input, geom, workingEdges);
  let iterations = 0;
  let converged = false;

  for (let iter = 1; iter <= MAX_AUTO_SIZER_ITERATIONS; iter++) {
    iterations = iter;
    if (iter > 1) {
      hydraulicsResult = solveGeneralTreeDag(input, geom, workingEdges);
    }

    const stepByEdgeId = new Map(hydraulicsResult.hydraulicSteps.map((s) => [s.edgeId, s]));
    let anyChanged = false;

    for (const edge of workingEdges) {
      if (edge.isSizeLocked) {
        continue;
      }

      const step = stepByEdgeId.get(edge.id);
      if (!step) {
        continue;
      }

      const availableSizes = getAvailableNominalSizes(edge.materialId);
      if (availableSizes.length === 0) {
        continue;
      }

      const rawCurrentIdx = availableSizes.indexOf(edge.nominalIn);
      const currentIdx = rawCurrentIdx >= 0 ? rawCurrentIdx : 0;
      const capFps = AUTO_SIZER_VELOCITY_CAPS_FPS[edge.group];
      const neededIdx = findSmallestCompliantSizeIndex(
        step.cumulativeFlowGpm,
        edge.materialId,
        availableSizes,
        capFps,
      );

      const currentFloorIdx = minFloorIdxByEdgeId.get(edge.id) ?? 0;

      if (step.velocityFtPerSec > capFps || neededIdx > currentIdx) {
        const targetIdx = Math.max(neededIdx, currentFloorIdx);
        minFloorIdxByEdgeId.set(edge.id, targetIdx);
        if (targetIdx !== currentIdx) {
          edge.nominalIn = availableSizes[targetIdx];
          anyChanged = true;
        }
      } else if (neededIdx < currentIdx) {
        const targetIdx = Math.max(neededIdx, currentFloorIdx);
        if (targetIdx < currentIdx) {
          edge.nominalIn = availableSizes[targetIdx];
          anyChanged = true;
        }
      }
    }

    if (!anyChanged) {
      converged = true;
      break;
    }
  }

  // If the final pass modified sizes, re-solve once so hydraulicsResult matches the final edges
  if (!converged) {
    hydraulicsResult = solveGeneralTreeDag(input, geom, workingEdges);
    const finalStepByEdgeId = new Map(hydraulicsResult.hydraulicSteps.map((s) => [s.edgeId, s]));
    converged = workingEdges.every((edge) => {
      if (edge.isSizeLocked) return true;
      const step = finalStepByEdgeId.get(edge.id);
      if (!step) return true;
      const availableSizes = getAvailableNominalSizes(edge.materialId);
      const isAtMaterialMax =
        availableSizes.length > 0 && edge.nominalIn === availableSizes[availableSizes.length - 1];
      return isAtMaterialMax || step.velocityFtPerSec <= AUTO_SIZER_VELOCITY_CAPS_FPS[edge.group];
    });
  }

  const finalStepByEdgeId = new Map(hydraulicsResult.hydraulicSteps.map((s) => [s.edgeId, s]));
  const resizedEdges: AutoSizerResizedEdge[] = [];

  for (const edge of workingEdges) {
    const origNominal = originalNominalByEdgeId.get(edge.id);
    if (origNominal && origNominal !== edge.nominalIn) {
      resizedEdges.push({
        edgeId: edge.id,
        group: edge.group,
        fromNominalIn: origNominal,
        toNominalIn: edge.nominalIn,
        velocityFtPerSec: finalStepByEdgeId.get(edge.id)?.velocityFtPerSec ?? 0,
      });
    }
  }

  return {
    edges: workingEdges,
    hydraulicsResult,
    summary: {
      enabled: true,
      iterations,
      converged,
      resizedEdges,
    },
  };
}
