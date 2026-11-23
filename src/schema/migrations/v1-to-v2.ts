import { computeRemoteAreaGeometry } from "../../engine/geometry";
import { materializeNetwork } from "../../engine/network";
import {
  type GraphEdge,
  type GraphNode,
  type ProjectInput,
  ProjectInputSchema,
  type RoomPolygon,
} from "../afss.schema";

export interface ProjectInputV2Preview extends Omit<ProjectInput, "schemaVersion" | "network"> {
  schemaVersion: 2;
  network: {
    kind: "graph";
    nodes: GraphNode[];
    edges: GraphEdge[];
    boundaries?: RoomPolygon[];
  };
  v1MigrationMetadata: {
    migratedFromSchemaVersion: 1;
    sourceNetworkKind: "idealized-tree" | "graph";
    preservedHighestSprinklerElevFt: number;
    preservedMainRunFt: number;
  };
}

/**
 * Pure deterministic migration function demonstrating lossless forward upgrade
 * of an `idealized-tree` v1 project into a graph-ready structure while preserving
 * all canonical US Customary fields (GM-25, HOOK-01..05).
 */
export function migrateV1ToV2Preview(rawInput: ProjectInput): ProjectInputV2Preview {
  const parsed = ProjectInputSchema.parse(rawInput);

  if (parsed.network.kind === "graph") {
    const highestElevFt = Math.max(0, ...parsed.network.nodes.map((n) => n.zFt));
    const mainRunFt = parsed.network.edges
      .filter((e) => e.group === "CROSS_MAIN" || e.group === "FEED_MAIN")
      .reduce((sum, e) => sum + e.lengthFt, 0);

    return {
      ...parsed,
      schemaVersion: 2,
      network: {
        kind: "graph",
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
      },
      v1MigrationMetadata: {
        migratedFromSchemaVersion: 1,
        sourceNetworkKind: "graph",
        preservedHighestSprinklerElevFt: highestElevFt,
        preservedMainRunFt: mainRunFt,
      },
    };
  }

  const geom = computeRemoteAreaGeometry(parsed);
  const materialized = materializeNetwork(parsed, geom);

  return {
    ...parsed,
    schemaVersion: 2,
    network: {
      kind: "graph",
      nodes: materialized.nodes.map((node) => ({ ...node })),
      edges: materialized.edges.map((edge) => ({
        ...edge,
        fittings: edge.fittings.map((f) => ({ ...f })),
      })),
    },
    v1MigrationMetadata: {
      migratedFromSchemaVersion: 1,
      sourceNetworkKind: "idealized-tree",
      preservedHighestSprinklerElevFt: parsed.network.highestSprinklerElevFt,
      preservedMainRunFt: parsed.network.mainRunFt,
    },
  };
}
