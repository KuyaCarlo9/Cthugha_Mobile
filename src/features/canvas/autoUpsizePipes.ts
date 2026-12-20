import pipesCatalog from "../../data/catalogs/pipes.json";
import { pipeVelocityFtPerSec, solve } from "../../engine/index";
import type { GraphEdge, NominalPipeSize, PipeMaterialId, ProjectInput } from "../../schema/afss.schema";

export const GROUP_VELOCITY_CAPS_FPS: Record<GraphEdge["group"], number> = {
  BRANCH: 20.0,
  CROSS_MAIN: 12.0,
  FEED_MAIN: 10.0,
  RISER: 10.0,
};

export interface AutoUpsizeResult {
  nextEdges: GraphEdge[];
  resizedEdgeIds: string[];
  passes: number;
  maxVelocityFps: number;
  converged: boolean;
}

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

function getOrderedAvailableSizesForMaterial(
  materialId: PipeMaterialId,
): Array<{ nominalIn: NominalPipeSize; actualIdIn: number }> {
  const material = pipesCatalog.materials[materialId];
  if (!material) {
    return [];
  }
  const idMap = material.internalDiametersIn as Record<string, number | undefined>;
  const available: Array<{ nominalIn: NominalPipeSize; actualIdIn: number }> = [];
  for (const nominalIn of NOMINAL_SIZE_ORDER) {
    const actualIdIn = idMap[nominalIn];
    if (typeof actualIdIn === "number" && actualIdIn > 0) {
      available.push({ nominalIn, actualIdIn });
    }
  }
  return available;
}

function chooseUpsizedNominalIn(edge: GraphEdge, solvedFlowGpm: number, capFps: number): NominalPipeSize {
  const available = getOrderedAvailableSizesForMaterial(edge.materialId);
  if (available.length === 0) {
    return edge.nominalIn;
  }

  const currentOrderIdx = NOMINAL_SIZE_ORDER.indexOf(edge.nominalIn);
  const largerCandidates = available.filter(
    (entry) => NOMINAL_SIZE_ORDER.indexOf(entry.nominalIn) > currentOrderIdx,
  );
  if (largerCandidates.length === 0) {
    return edge.nominalIn;
  }

  const absFlowGpm = Math.abs(solvedFlowGpm);
  for (const candidate of largerCandidates) {
    if (pipeVelocityFtPerSec(absFlowGpm, candidate.actualIdIn) <= capFps) {
      return candidate.nominalIn;
    }
  }

  return largerCandidates[largerCandidates.length - 1].nominalIn;
}

function extractSolvedEdgeMetrics(
  hydraulicSteps: Array<{ edgeId: string; velocityFtPerSec: number; cumulativeFlowGpm: number }>,
): {
  byEdgeId: Map<string, { velocityFtPerSec: number; flowGpm: number }>;
  maxVelocityFps: number;
} {
  const byEdgeId = new Map<string, { velocityFtPerSec: number; flowGpm: number }>();
  let maxVelocityFps = 0;

  for (const step of hydraulicSteps) {
    if (step.velocityFtPerSec > maxVelocityFps) {
      maxVelocityFps = step.velocityFtPerSec;
    }
    const prev = byEdgeId.get(step.edgeId);
    if (!prev || step.velocityFtPerSec > prev.velocityFtPerSec) {
      byEdgeId.set(step.edgeId, {
        velocityFtPerSec: step.velocityFtPerSec,
        flowGpm: step.cumulativeFlowGpm,
      });
    }
  }

  return { byEdgeId, maxVelocityFps };
}

/**
 * Pure iterative high-velocity pipe upsizer for explicit graph networks.
 *
 * Repeatedly solves the network (up to `maxPasses`) and monotonically upsizes
 * unlocked edges whose velocity exceeds `min(velocityCautionFtPerSec, GROUP_VELOCITY_CAPS_FPS[group])`,
 * picking the smallest larger nominal size in the edge material's catalog that satisfies the cap.
 */
export function upsizeHighVelocityGraphEdges(projectInput: ProjectInput, maxPasses = 6): AutoUpsizeResult {
  if (projectInput.network.kind !== "graph") {
    return {
      nextEdges: [],
      resizedEdgeIds: [],
      passes: 0,
      maxVelocityFps: 0,
      converged: true,
    };
  }

  const workingEdges: GraphEdge[] = projectInput.network.edges.map((edge) => ({
    ...edge,
    fittings: edge.fittings.map((fitting) => ({ ...fitting })),
  }));
  const resizedSet = new Set<string>();
  const passLimit = Math.max(0, Math.floor(maxPasses));

  let passes = 0;
  let maxVelocityFps = 0;
  let converged = false;
  let blocked = false;
  let changedOnLastPass = false;

  for (let pass = 1; pass <= passLimit; pass++) {
    passes = pass;
    const workingInput: ProjectInput = {
      ...projectInput,
      autoSizeUnlockedEdges: false,
      network: {
        ...projectInput.network,
        edges: workingEdges,
      },
    };

    const result = solve(workingInput);
    if (result.status === "BLOCK" || !result.payload) {
      blocked = true;
      break;
    }

    const metrics = extractSolvedEdgeMetrics(result.payload.hydraulicSteps);
    maxVelocityFps = metrics.maxVelocityFps;

    let changed = false;
    for (let i = 0; i < workingEdges.length; i++) {
      const edge = workingEdges[i];
      if (edge.isSizeLocked) {
        continue;
      }

      const solved = metrics.byEdgeId.get(edge.id);
      if (!solved) {
        continue;
      }

      const cap = Math.min(
        projectInput.heuristics.velocityCautionFtPerSec,
        GROUP_VELOCITY_CAPS_FPS[edge.group] ?? 20.0,
      );

      if (solved.velocityFtPerSec > cap + 1e-6) {
        const chosenNominalIn = chooseUpsizedNominalIn(edge, solved.flowGpm, cap);
        if (chosenNominalIn !== edge.nominalIn) {
          workingEdges[i] = {
            ...edge,
            nominalIn: chosenNominalIn,
          };
          resizedSet.add(edge.id);
          changed = true;
        }
      }
    }

    changedOnLastPass = changed;
    if (!changed) {
      converged = true;
      break;
    }
  }

  if (!converged && !blocked && changedOnLastPass) {
    const finalInput: ProjectInput = {
      ...projectInput,
      autoSizeUnlockedEdges: false,
      network: {
        ...projectInput.network,
        edges: workingEdges,
      },
    };
    const finalResult = solve(finalInput);
    if (finalResult.status !== "BLOCK" && finalResult.payload) {
      const finalMetrics = extractSolvedEdgeMetrics(finalResult.payload.hydraulicSteps);
      maxVelocityFps = finalMetrics.maxVelocityFps;
      converged = workingEdges.every((edge) => {
        if (edge.isSizeLocked) {
          return true;
        }
        const solved = finalMetrics.byEdgeId.get(edge.id);
        if (!solved) {
          return true;
        }
        const cap = Math.min(
          projectInput.heuristics.velocityCautionFtPerSec,
          GROUP_VELOCITY_CAPS_FPS[edge.group] ?? 20.0,
        );
        if (solved.velocityFtPerSec <= cap + 1e-6) {
          return true;
        }
        return chooseUpsizedNominalIn(edge, solved.flowGpm, cap) === edge.nominalIn;
      });
    }
  }

  return {
    nextEdges: workingEdges,
    resizedEdgeIds: Array.from(resizedSet),
    passes,
    maxVelocityFps,
    converged,
  };
}
