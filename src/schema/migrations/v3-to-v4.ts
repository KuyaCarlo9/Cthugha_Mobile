import { type ProjectInput, ProjectInputSchema } from "../afss.schema";

/**
 * Pure deterministic upgrade from `schemaVersion: 3` to `schemaVersion: 4` (GM-48).
 * Deep-clones network/supply/heuristics/Tier 4 configs without mutating the source payload.
 */
export function migrateProjectInputV3ToV4(input: ProjectInput): ProjectInput {
  const parsed = ProjectInputSchema.parse(input);

  const clonedNetwork: ProjectInput["network"] =
    parsed.network.kind === "idealized-tree"
      ? {
          ...parsed.network,
          pipeGroupOverrides: { ...parsed.network.pipeGroupOverrides },
        }
      : {
          ...parsed.network,
          nodes: parsed.network.nodes.map((node) => ({ ...node })),
          edges: parsed.network.edges.map((edge) => ({
            ...edge,
            fittings: edge.fittings.map((f) => ({ ...f })),
          })),
          ...(parsed.network.boundaries
            ? {
                boundaries: parsed.network.boundaries.map((b) => ({
                  ...b,
                  verticesFt: b.verticesFt.map((v) => ({ ...v })),
                })),
              }
            : {}),
        };

  const clonedSupply: ProjectInput["supply"] =
    parsed.supply.mode === "MUNICIPAL"
      ? {
          ...parsed.supply,
          ...(parsed.supply.additionalFlowTests
            ? {
                additionalFlowTests: parsed.supply.additionalFlowTests.map((t) => ({ ...t })),
              }
            : {}),
        }
      : { ...parsed.supply };

  const migrated: ProjectInput = {
    ...parsed,
    schemaVersion: 4,
    projectMeta: { ...parsed.projectMeta },
    network: clonedNetwork,
    supply: clonedSupply,
    heuristics: { ...parsed.heuristics },
    sprinklerCurveMode: parsed.sprinklerCurveMode ?? "STANDARD_SPRAY",
    autoSizeUnlockedEdges: parsed.autoSizeUnlockedEdges ?? false,
    riserValveIds: parsed.riserValveIds ? [...parsed.riserValveIds] : [],
    ...(parsed.standpipe ? { standpipe: { ...parsed.standpipe } } : {}),
    ...(parsed.suction ? { suction: { ...parsed.suction } } : {}),
    ...(parsed.fluid ? { fluid: { ...parsed.fluid } } : {}),
    ...(parsed.storageConfig ? { storageConfig: { ...parsed.storageConfig } } : {}),
    ...(parsed.multiPumpConfig ? { multiPumpConfig: { ...parsed.multiPumpConfig } } : {}),
    ...(parsed.highRisePrvConfig ? { highRisePrvConfig: { ...parsed.highRisePrvConfig } } : {}),
    ...(parsed.permitSubmittal ? { permitSubmittal: { ...parsed.permitSubmittal } } : {}),
  };

  return ProjectInputSchema.parse(migrated);
}
