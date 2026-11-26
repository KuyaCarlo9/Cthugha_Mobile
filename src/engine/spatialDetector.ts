import type {
  CanvasEquipmentSummary,
  DetectedEdgeFittings,
  FittingCount,
  GraphEdge,
  GraphNode,
  NominalPipeSize,
  ReducerCallout,
} from "../schema/afss.schema";

export interface Vector3D {
  x: number;
  y: number;
  z: number;
}

export interface SpatialDetectionResult {
  effectiveEdges: GraphEdge[];
  detectedFittings: DetectedEdgeFittings[];
  reducerCallouts: ReducerCallout[];
  canvasEquipmentSummary: CanvasEquipmentSummary;
}

const GEOMETRY_FITTING_TYPES: ReadonlySet<FittingCount["type"]> = new Set([
  "ELBOW_45",
  "ELBOW_90",
  "TEE_THROUGH",
  "TEE_BRANCH",
  "REDUCER",
]);

/**
 * 3D Euclidean length between two nodes in canonical feet: sqrt(dx^2 + dy^2 + dz^2).
 */
export function compute3DSegmentLengthFt(from: GraphNode, to: GraphNode): number {
  return Math.hypot(to.xFt - from.xFt, to.yFt - from.yFt, to.zFt - from.zFt);
}

/**
 * Computes deflection angle in degrees [0, 180] between two 3D directed vectors.
 */
export function computeDeflectionAngleDeg(vIn: Vector3D, vOut: Vector3D): number {
  const magIn = Math.hypot(vIn.x, vIn.y, vIn.z);
  const magOut = Math.hypot(vOut.x, vOut.y, vOut.z);
  if (magIn <= 1e-9 || magOut <= 1e-9) {
    return 0;
  }
  const dot = (vIn.x * vOut.x + vIn.y * vOut.y + vIn.z * vOut.z) / (magIn * magOut);
  const clamped = Math.max(-1, Math.min(1, dot));
  return (Math.acos(clamped) * 180) / Math.PI;
}

function edgeVector(from: GraphNode, to: GraphNode): Vector3D {
  return {
    x: to.xFt - from.xFt,
    y: to.yFt - from.yFt,
    z: to.zFt - from.zFt,
  };
}

function classifyReducerKind(
  fromNode: GraphNode,
  junctionNode: GraphNode,
  toNode: GraphNode,
  inEdge: GraphEdge,
  outEdge: GraphEdge,
): "CONCENTRIC" | "ECCENTRIC" {
  const touchesSupplyOrPump =
    fromNode.kind === "SUPPLY" ||
    fromNode.kind === "PUMP_ROOM" ||
    fromNode.kind === "CISTERN" ||
    junctionNode.kind === "SUPPLY" ||
    junctionNode.kind === "PUMP_ROOM" ||
    junctionNode.kind === "CISTERN" ||
    toNode.kind === "SUPPLY" ||
    toNode.kind === "PUMP_ROOM" ||
    toNode.kind === "CISTERN";

  const isHorizontalAtDatum =
    Math.abs(fromNode.zFt) < 0.01 &&
    Math.abs(junctionNode.zFt) < 0.01 &&
    Math.abs(toNode.zFt) < 0.01 &&
    (inEdge.group === "FEED_MAIN" || outEdge.group === "FEED_MAIN");

  return touchesSupplyOrPump || isHorizontalAtDatum ? "ECCENTRIC" : "CONCENTRIC";
}

function formatReducerLabel(
  fromNom: NominalPipeSize,
  toNom: NominalPipeSize,
  kind: "CONCENTRIC" | "ECCENTRIC",
): string {
  const prefix = kind === "ECCENTRIC" ? "ECC" : "CON";
  return `${prefix} ${fromNom}" -> ${toNom}"`;
}

/**
 * Automatic Node-Angle & Diameter-Change Detector (GM-40) + 3D Riser/Drop & Equipment Extractor (GM-38, GM-42):
 * - 3D deflection angles at bend nodes: <22.5 deg straight, 22.5..67.5 ELBOW_45, >67.5 ELBOW_90
 * - Degree >= 3 junctions: <45 deg incoming run => TEE_THROUGH (max 1 per junction), >=45 deg => TEE_BRANCH
 * - Adjacent diameter changes => CONCENTRIC / ECCENTRIC ReducerCallout + REDUCER fitting when autoDetectFittings=true
 */
export function detectGraphFittingsAndReducers(
  nodes: GraphNode[],
  edges: GraphEdge[],
): SpatialDetectionResult {
  const nodeById = new Map<string, GraphNode>(nodes.map((n) => [n.id, n]));
  const inEdgesByNode = new Map<string, GraphEdge[]>();
  const outEdgesByNode = new Map<string, GraphEdge[]>();

  for (const node of nodes) {
    inEdgesByNode.set(node.id, []);
    outEdgesByNode.set(node.id, []);
  }
  for (const edge of edges) {
    inEdgesByNode.get(edge.toNodeId)?.push(edge);
    outEdgesByNode.get(edge.fromNodeId)?.push(edge);
  }

  const autoCountsByEdge = new Map<string, Map<FittingCount["type"], number>>();
  const angleByEdge = new Map<string, number>();
  const ensureCounts = (edgeId: string): Map<FittingCount["type"], number> => {
    let map = autoCountsByEdge.get(edgeId);
    if (!map) {
      map = new Map<FittingCount["type"], number>();
      autoCountsByEdge.set(edgeId, map);
    }
    return map;
  };
  const incCount = (edgeId: string, type: FittingCount["type"], delta = 1) => {
    const map = ensureCounts(edgeId);
    map.set(type, (map.get(type) ?? 0) + delta);
  };

  const reducerCallouts: ReducerCallout[] = [];

  for (const node of nodes) {
    const inEdges = inEdgesByNode.get(node.id) ?? [];
    const outEdges = outEdgesByNode.get(node.id) ?? [];
    if (outEdges.length === 0) {
      continue;
    }

    if (outEdges.length === 1 && inEdges.length >= 1) {
      const outEdge = outEdges[0];
      const outTarget = nodeById.get(outEdge.toNodeId);
      if (!outTarget) {
        continue;
      }
      const vOut = edgeVector(node, outTarget);

      if (inEdges.length === 1) {
        const inEdge = inEdges[0];
        const inSource = nodeById.get(inEdge.fromNodeId);
        if (inSource) {
          const theta = computeDeflectionAngleDeg(edgeVector(inSource, node), vOut);
          angleByEdge.set(outEdge.id, theta);
          if (outEdge.autoDetectFittings) {
            if (theta > 67.5) {
              incCount(outEdge.id, "ELBOW_90", 1);
            } else if (theta >= 22.5) {
              incCount(outEdge.id, "ELBOW_45", 1);
            }
          }
        }
      } else {
        // Tee / multi-inlet junction: at most 1 collinear TEE_THROUGH (<45 deg), rest TEE_BRANCH
        const candidates = inEdges
          .map((inEdge) => {
            const inSource = nodeById.get(inEdge.fromNodeId);
            const theta = inSource ? computeDeflectionAngleDeg(edgeVector(inSource, node), vOut) : 90;
            return { inEdge, theta };
          })
          .sort((a, b) => a.theta - b.theta);

        let throughAssigned = false;
        for (const item of candidates) {
          if (!outEdge.autoDetectFittings) {
            continue;
          }
          if (!throughAssigned && item.theta < 45.0) {
            incCount(outEdge.id, "TEE_THROUGH", 1);
            throughAssigned = true;
          } else {
            incCount(outEdge.id, "TEE_BRANCH", 1);
          }
        }
        if (candidates.length > 0) {
          angleByEdge.set(outEdge.id, candidates[candidates.length - 1].theta);
        }
      }

      // Diameter-change reducer detection across incoming -> single outgoing pair
      for (const inEdge of inEdges) {
        if (inEdge.nominalIn !== outEdge.nominalIn) {
          const inSource = nodeById.get(inEdge.fromNodeId) ?? node;
          const kind = classifyReducerKind(inSource, node, outTarget, inEdge, outEdge);
          reducerCallouts.push({
            nodeId: node.id,
            fromEdgeId: inEdge.id,
            toEdgeId: outEdge.id,
            fromNominalIn: inEdge.nominalIn,
            toNominalIn: outEdge.nominalIn,
            kind,
            label: formatReducerLabel(inEdge.nominalIn, outEdge.nominalIn, kind),
          });
          if (outEdge.autoDetectFittings) {
            incCount(outEdge.id, "REDUCER", 1);
          }
        }
      }
    } else if (outEdges.length >= 2) {
      // Split junction or source manifold (e.g., gridded cross-main / riser manifold split)
      for (const outEdge of outEdges) {
        const outTarget = nodeById.get(outEdge.toNodeId);
        if (!outTarget) continue;
        const vOut = edgeVector(node, outTarget);

        if (inEdges.length >= 1) {
          const primaryIn = inEdges[0];
          const inSource = nodeById.get(primaryIn.fromNodeId);
          const theta = inSource ? computeDeflectionAngleDeg(edgeVector(inSource, node), vOut) : 90;
          angleByEdge.set(outEdge.id, theta);
          if (outEdge.autoDetectFittings) {
            incCount(outEdge.id, theta < 45.0 ? "TEE_THROUGH" : "TEE_BRANCH", 1);
          }
          for (const inEdge of inEdges) {
            if (inEdge.nominalIn !== outEdge.nominalIn) {
              const srcNode = nodeById.get(inEdge.fromNodeId) ?? node;
              const kind = classifyReducerKind(srcNode, node, outTarget, inEdge, outEdge);
              reducerCallouts.push({
                nodeId: node.id,
                fromEdgeId: inEdge.id,
                toEdgeId: outEdge.id,
                fromNominalIn: inEdge.nominalIn,
                toNominalIn: outEdge.nominalIn,
                kind,
                label: formatReducerLabel(inEdge.nominalIn, outEdge.nominalIn, kind),
              });
              if (outEdge.autoDetectFittings) {
                incCount(outEdge.id, "REDUCER", 1);
              }
            }
          }
        } else if (outEdge.autoDetectFittings) {
          // Source manifold with >= 2 outgoing branches (assign TEE_THROUGH to first, TEE_BRANCH to rest)
          const idx = outEdges.indexOf(outEdge);
          incCount(outEdge.id, idx === 0 ? "TEE_THROUGH" : "TEE_BRANCH", 1);
        }
      }
    }
  }

  const detectedFittings: DetectedEdgeFittings[] = [];
  const riserDropEdges: CanvasEquipmentSummary["riserDropEdges"] = [];

  const effectiveEdges: GraphEdge[] = edges.map((edge) => {
    const fromNode = nodeById.get(edge.fromNodeId);
    const toNode = nodeById.get(edge.toNodeId);
    const length3DFt = fromNode && toNode ? compute3DSegmentLengthFt(fromNode, toNode) : edge.lengthFt;
    const deltaZFt = fromNode && toNode ? fromNode.zFt - toNode.zFt : 0;

    if (fromNode && toNode && Math.abs(deltaZFt) >= 0.1) {
      riserDropEdges.push({
        edgeId: edge.id,
        fromNodeId: edge.fromNodeId,
        toNodeId: edge.toNodeId,
        deltaZFt,
        length3DFt,
      });
    }

    const resolvedLengthFt = edge.use3DGeometryLength && length3DFt > 0.01 ? length3DFt : edge.lengthFt;

    if (!edge.autoDetectFittings) {
      return resolvedLengthFt !== edge.lengthFt ? { ...edge, lengthFt: resolvedLengthFt } : edge;
    }

    const autoMap = autoCountsByEdge.get(edge.id) ?? new Map<FittingCount["type"], number>();
    const autoList: FittingCount[] = [];
    for (const [type, count] of autoMap.entries()) {
      if (count > 0) {
        autoList.push({ type, count });
      }
    }

    const mergedCountByType = new Map<FittingCount["type"], number>();
    for (const item of autoList) {
      mergedCountByType.set(item.type, item.count);
    }
    for (const manual of edge.fittings) {
      if (manual.count <= 0) continue;
      if (GEOMETRY_FITTING_TYPES.has(manual.type)) {
        mergedCountByType.set(manual.type, Math.max(mergedCountByType.get(manual.type) ?? 0, manual.count));
      } else {
        mergedCountByType.set(manual.type, (mergedCountByType.get(manual.type) ?? 0) + manual.count);
      }
    }
    const mergedFittings: FittingCount[] = Array.from(mergedCountByType.entries()).map(([type, count]) => ({
      type,
      count,
    }));

    const angleDeg = angleByEdge.get(edge.id);
    detectedFittings.push({
      edgeId: edge.id,
      fittings: autoList,
      ...(angleDeg !== undefined ? { angleDeg } : {}),
    });

    return {
      ...edge,
      lengthFt: resolvedLengthFt,
      fittings: mergedFittings,
    };
  });

  const canvasEquipmentSummary: CanvasEquipmentSummary = {
    standpipeOutletIds: nodes.filter((n) => n.kind === "STANDPIPE_OUTLET").map((n) => n.id),
    pumpRoomNodeIds: nodes.filter((n) => n.kind === "PUMP_ROOM").map((n) => n.id),
    cisternNodeIds: nodes.filter((n) => n.kind === "CISTERN").map((n) => n.id),
    riserDropEdges,
  };

  return {
    effectiveEdges,
    detectedFittings,
    reducerCallouts,
    canvasEquipmentSummary,
  };
}
