import { type ProjectInput, ProjectInputSchema } from "../afss.schema";

const DEFAULT_FLOOR_1F = {
  id: "floor-1f",
  name: "1F",
  kind: "MAIN" as const,
  slabElevationFt: 0,
  floorToFloorHeightFt: 12,
  sortOrder: 0,
};

/**
 * Pure deterministic upgrade from `schemaVersion: 4` to `schemaVersion: 5`.
 * Deep-clones arrays/objects without mutating the source payload.
 * Leaves `floors` undefined unless a graph network has boundaries and no floors are configured.
 */
export function migrateProjectInputV4ToV5(input: ProjectInput): ProjectInput {
  const parsed = ProjectInputSchema.parse(input);

  const shouldInitDefaultFloor =
    parsed.network.kind === "graph" && Boolean(parsed.network.boundaries?.length) && !parsed.floors?.length;

  const clonedFloors: ProjectInput["floors"] = shouldInitDefaultFloor
    ? [{ ...DEFAULT_FLOOR_1F }]
    : parsed.floors
      ? parsed.floors.map((floor) => ({ ...floor }))
      : undefined;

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
                  ...(shouldInitDefaultFloor && !b.floorId ? { floorId: DEFAULT_FLOOR_1F.id } : {}),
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
    schemaVersion: 5,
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
    ...(clonedFloors !== undefined ? { floors: clonedFloors } : {}),
    ...(parsed.submittalPackage
      ? {
          submittalPackage: {
            ...parsed.submittalPackage,
            generalNotesPage1: [...parsed.submittalPackage.generalNotesPage1],
            generalNotesPage2: [...parsed.submittalPackage.generalNotesPage2],
            unitPriceOverrides: { ...parsed.submittalPackage.unitPriceOverrides },
            programPhases: parsed.submittalPackage.programPhases.map((p) => ({ ...p })),
          },
        }
      : {}),
  };

  return ProjectInputSchema.parse(migrated);
}
