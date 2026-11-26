import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type { GraphEdge, GraphNode, HazardClass, ProjectInput, RoomPolygon } from "../schema/afss.schema";

export interface SpatialViolationItem {
  elementId: string;
  ruleCode: string;
  message: string;
  severity: "WARN" | "ERROR";
  citation: string;
  actualValueFt?: number;
  limitValueFt?: number;
}

const MAX_SPACING_FT_BY_HAZARD: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 15.0,
  OH1: 15.0,
  OH2: 15.0,
  EH1: 12.0,
  EH2: 12.0,
};

const MAX_COVERAGE_FT2_BY_HAZARD: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 225.0,
  OH1: 130.0,
  OH2: 130.0,
  EH1: 100.0,
  EH2: 100.0,
};

export function pointToSegmentDistanceFt(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-12) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

export function minDistanceToPolygonWallsInfo(
  px: number,
  py: number,
  vertices: Array<{ xFt: number; yFt: number }>,
): { distanceFt: number; nearestXFt: number; nearestYFt: number } {
  if (vertices.length < 2) {
    return { distanceFt: Number.POSITIVE_INFINITY, nearestXFt: px, nearestYFt: py };
  }
  let minDist = Number.POSITIVE_INFINITY;
  let nearestXFt = px;
  let nearestYFt = py;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const vx = b.xFt - a.xFt;
    const vy = b.yFt - a.yFt;
    const lenSq = vx * vx + vy * vy;
    const t = lenSq <= 1e-12 ? 0 : Math.max(0, Math.min(1, ((px - a.xFt) * vx + (py - a.yFt) * vy) / lenSq));
    const projX = a.xFt + t * vx;
    const projY = a.yFt + t * vy;
    const d = Math.hypot(px - projX, py - projY);
    if (d < minDist) {
      minDist = d;
      nearestXFt = projX;
      nearestYFt = projY;
    }
  }
  return { distanceFt: minDist, nearestXFt, nearestYFt };
}

export function minDistanceToPolygonWallsFt(
  px: number,
  py: number,
  vertices: Array<{ xFt: number; yFt: number }>,
): number {
  return minDistanceToPolygonWallsInfo(px, py, vertices).distanceFt;
}

export function isPointInPolygon(
  px: number,
  py: number,
  vertices: Array<{ xFt: number; yFt: number }>,
): boolean {
  if (vertices.length < 3) {
    return false;
  }
  if (minDistanceToPolygonWallsFt(px, py, vertices) <= 1e-6) {
    return true;
  }
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].xFt;
    const yi = vertices[i].yFt;
    const xj = vertices[j].xFt;
    const yj = vertices[j].yFt;
    const intersect =
      yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi === 0 ? 1e-12 : yj - yi) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

function polygonAreaFt2(vertices: Array<{ xFt: number; yFt: number }>): number {
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    sum += a.xFt * b.yFt - b.xFt * a.yFt;
  }
  return Math.abs(sum) * 0.5;
}

function resolveSpatialLimits(input: ProjectInput): { sMaxFt: number; asMaxFt2: number; citation: string } {
  const curveMode = input.sprinklerCurveMode ?? "STANDARD_SPRAY";
  if (curveMode === "EXTENDED_COVERAGE") {
    return {
      sMaxFt: nfpa13Data.extendedCoverage.maxSpacingFt,
      asMaxFt2: nfpa13Data.extendedCoverage.maxProtectionAreaFt2,
      citation: "NFPA 13 (2022) Table 11.2.2.1.2",
    };
  }
  if (curveMode === "RESIDENTIAL") {
    return {
      sMaxFt: nfpa13Data.residential.maxSpacingFt,
      asMaxFt2: nfpa13Data.residential.maxProtectionAreaFt2,
      citation: "NFPA 13 (2022) §19.4 & Chapter 12",
    };
  }
  const haz = input.hazardClass === "STORAGE_OVER_12FT" ? "OH1" : input.hazardClass;
  const effDensity = input.designDensityGpmPerFt2Override ?? nfpa13Data.hazards[haz].designDensityGpmPerFt2;
  if ((haz === "EH1" || haz === "EH2") && effDensity < 0.25) {
    return { sMaxFt: 15.0, asMaxFt2: 130.0, citation: "NFPA 13 (2022) Table 10.2.4.2.1(c)" };
  }
  return {
    sMaxFt: MAX_SPACING_FT_BY_HAZARD[haz],
    asMaxFt2: MAX_COVERAGE_FT2_BY_HAZARD[haz],
    citation: nfpa13Data.hazards[haz].citations.spacing,
  };
}

/**
 * Real-Time Spatial Red-Flag Engine checking:
 * - Head-to-head spacing (>= 6 ft cold-soldering, <= S_max)
 * - Head-to-wall clearance (4 in <= dw <= S_max / 2)
 * - Containment inside defined RoomPolygon boundaries
 * - Room protection coverage area per head (As <= As_max)
 * - Room ceiling height limits (<= 30 ft CMDA, <= 20 ft QR)
 */
export function validateSpatialLayout(
  input: ProjectInput,
  nodes: GraphNode[],
  edges: GraphEdge[],
  boundaries?: RoomPolygon[],
): SpatialViolationItem[] {
  if (input.network.kind !== "graph") {
    return [];
  }

  const violations: SpatialViolationItem[] = [];
  const { sMaxFt, asMaxFt2, citation } = resolveSpatialLimits(input);
  const rules = nfpa13Data.spatialRules;
  const minHeadSpacingFt = rules.minHeadSpacingFt;
  const minWallFt = rules.minWallClearanceFt;
  const maxWallFt = sMaxFt * rules.maxWallClearanceRatio;

  const sprinklerNodes = nodes.filter((n) => n.kind === "SPRINKLER");
  const roomList = boundaries ?? [];

  // 1. Room ceiling height & coverage area audits
  for (const room of roomList) {
    if (room.ceilingHeightFt > rules.cmdaCeilingMaxFt + 1e-6) {
      violations.push({
        elementId: room.id,
        ruleCode: "SPATIAL_CEILING_HEIGHT_EXCEEDS_CMDA",
        message: `Zone "${room.label}" ceiling height (${room.ceilingHeightFt.toFixed(1)} ft) exceeds ${rules.cmdaCeilingMaxFt} ft standard CMDA limit.`,
        severity: "WARN",
        citation: "NFPA 13 (2022) §19.2.3.1.1 & Chapter 20",
        actualValueFt: room.ceilingHeightFt,
        limitValueFt: rules.cmdaCeilingMaxFt,
      });
    }
    if (input.isQuickResponse && room.ceilingHeightFt > rules.qrCeilingMaxFt + 1e-6) {
      violations.push({
        elementId: room.id,
        ruleCode: "SPATIAL_CEILING_HEIGHT_EXCEEDS_QR",
        message: `Zone "${room.label}" ceiling height (${room.ceilingHeightFt.toFixed(1)} ft) exceeds ${rules.qrCeilingMaxFt} ft Quick-Response area reduction limit.`,
        severity: "WARN",
        citation: "NFPA 13 (2022) §19.2.3.2.3.1",
        actualValueFt: room.ceilingHeightFt,
        limitValueFt: rules.qrCeilingMaxFt,
      });
    }

    const headsInside = sprinklerNodes.filter((h) => isPointInPolygon(h.xFt, h.yFt, room.verticesFt));
    if (headsInside.length >= 4) {
      const areaFt2 = polygonAreaFt2(room.verticesFt);
      const areaPerHead = areaFt2 / headsInside.length;
      if (areaPerHead > asMaxFt2 + 1e-3) {
        violations.push({
          elementId: room.id,
          ruleCode: "SPATIAL_COVERAGE_AREA_EXCEEDS_MAX",
          message: `Zone "${room.label}" average coverage per head (${areaPerHead.toFixed(1)} ft²) exceeds NFPA 13 maximum ${asMaxFt2} ft².`,
          severity: "WARN",
          citation,
          actualValueFt: areaPerHead,
          limitValueFt: asMaxFt2,
        });
      }
    }
  }

  // 2. Wall clearance & boundary containment per sprinkler head
  for (const head of sprinklerNodes) {
    if (roomList.length > 0) {
      const enclosing = roomList.find((room) => isPointInPolygon(head.xFt, head.yFt, room.verticesFt));
      if (!enclosing) {
        violations.push({
          elementId: head.id,
          ruleCode: "SPATIAL_HEAD_OUTSIDE_BOUNDARY",
          message: `Sprinkler "${head.id}" at (${head.xFt.toFixed(1)}, ${head.yFt.toFixed(1)}) lies outside all defined room boundary polygons.`,
          severity: "WARN",
          citation: "NFPA 13 (2022) §10.2.5",
        });
      } else {
        const wallInfo = minDistanceToPolygonWallsInfo(head.xFt, head.yFt, enclosing.verticesFt);
        const dWall = wallInfo.distanceFt;
        if (dWall < minWallFt - 1e-6) {
          violations.push({
            elementId: head.id,
            ruleCode: "SPATIAL_WALL_CLEARANCE_TOO_CLOSE",
            message: `Sprinkler "${head.id}" wall clearance (${(dWall * 12).toFixed(1)} in) is below the 4.0 in (0.33 ft) NFPA 13 minimum.`,
            severity: "WARN",
            citation: "NFPA 13 (2022) §10.2.5.2.1",
            actualValueFt: dWall,
            limitValueFt: minWallFt,
          });
        } else if (dWall > maxWallFt + 1e-6) {
          // Only flag if no other same-plane sprinkler inside this room shields the nearest wall point within S_max/2
          const coveredByPerimeterHead = sprinklerNodes.some(
            (other) =>
              other.id !== head.id &&
              Math.abs(other.zFt - head.zFt) <= 4.0 &&
              isPointInPolygon(other.xFt, other.yFt, enclosing.verticesFt) &&
              Math.hypot(other.xFt - wallInfo.nearestXFt, other.yFt - wallInfo.nearestYFt) <=
                maxWallFt + 1e-6,
          );
          if (!coveredByPerimeterHead) {
            violations.push({
              elementId: head.id,
              ruleCode: "SPATIAL_WALL_CLEARANCE_EXCEEDS_HALF_MAX",
              message: `Sprinkler "${head.id}" wall clearance (${dWall.toFixed(2)} ft) exceeds S_max / 2 (${maxWallFt.toFixed(2)} ft).`,
              severity: "WARN",
              citation: "NFPA 13 (2022) §10.2.5.1",
              actualValueFt: dWall,
              limitValueFt: maxWallFt,
            });
          }
        }
      }
    } else if (head.wallClearanceFt !== undefined) {
      if (head.wallClearanceFt < minWallFt - 1e-6) {
        violations.push({
          elementId: head.id,
          ruleCode: "SPATIAL_WALL_CLEARANCE_TOO_CLOSE",
          message: `Sprinkler "${head.id}" wall clearance (${(head.wallClearanceFt * 12).toFixed(1)} in) is below 4.0 in minimum.`,
          severity: "WARN",
          citation: "NFPA 13 (2022) §10.2.5.2.1",
          actualValueFt: head.wallClearanceFt,
          limitValueFt: minWallFt,
        });
      } else if (head.wallClearanceFt > maxWallFt + 1e-6) {
        violations.push({
          elementId: head.id,
          ruleCode: "SPATIAL_WALL_CLEARANCE_EXCEEDS_HALF_MAX",
          message: `Sprinkler "${head.id}" wall clearance (${head.wallClearanceFt.toFixed(2)} ft) exceeds S_max / 2 (${maxWallFt.toFixed(2)} ft).`,
          severity: "WARN",
          citation: "NFPA 13 (2022) §10.2.5.1",
          actualValueFt: head.wallClearanceFt,
          limitValueFt: maxWallFt,
        });
      }
    }
  }

  // 3. Pairwise head-to-head minimum distance (< 6 ft cold soldering) & nearest-neighbor > S_max
  const connectedHeadPairs = new Set<string>();
  const nodeKindById = new Map(nodes.map((n) => [n.id, n]));
  for (const edge of edges) {
    const a = nodeKindById.get(edge.fromNodeId);
    const b = nodeKindById.get(edge.toNodeId);
    if (a?.kind === "SPRINKLER" && b?.kind === "SPRINKLER") {
      const dist = Math.hypot(a.xFt - b.xFt, a.yFt - b.yFt);
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      connectedHeadPairs.add(key);
      if (Math.abs(a.zFt - b.zFt) <= 4.0 && dist > sMaxFt + 1e-6) {
        violations.push({
          elementId: b.id,
          ruleCode: "SPATIAL_HEAD_SPACING_EXCEEDS_MAX",
          message: `Connected sprinklers "${a.id}" and "${b.id}" are spaced ${dist.toFixed(2)} ft apart (> S_max ${sMaxFt.toFixed(1)} ft).`,
          severity: "WARN",
          citation,
          actualValueFt: dist,
          limitValueFt: sMaxFt,
        });
      }
    }
  }

  if (sprinklerNodes.length >= 2) {
    for (let i = 0; i < sprinklerNodes.length; i++) {
      const a = sprinklerNodes[i];
      let nearestSamePlaneDist = Number.POSITIVE_INFINITY;
      let samePlaneCount = 0;

      for (let j = 0; j < sprinklerNodes.length; j++) {
        if (i === j) continue;
        const b = sprinklerNodes[j];
        if (Math.abs(a.zFt - b.zFt) > 4.0) continue;
        samePlaneCount++;
        const d2 = Math.hypot(a.xFt - b.xFt, a.yFt - b.yFt);
        if (d2 < nearestSamePlaneDist) {
          nearestSamePlaneDist = d2;
        }
        if (j > i && d2 < minHeadSpacingFt - 1e-6) {
          violations.push({
            elementId: b.id,
            ruleCode: "SPATIAL_HEAD_TOO_CLOSE",
            message: `Sprinklers "${a.id}" and "${b.id}" are only ${d2.toFixed(2)} ft apart (< ${minHeadSpacingFt.toFixed(1)} ft minimum cold-soldering separation).`,
            severity: "WARN",
            citation: "NFPA 13 (2022) §10.2.5.4.1",
            actualValueFt: d2,
            limitValueFt: minHeadSpacingFt,
          });
        }
      }

      if (samePlaneCount > 0 && nearestSamePlaneDist > sMaxFt + 1e-6) {
        const alreadyFlaggedConnected = [...connectedHeadPairs].some((pair) => pair.includes(a.id));
        if (!alreadyFlaggedConnected) {
          violations.push({
            elementId: a.id,
            ruleCode: "SPATIAL_HEAD_SPACING_EXCEEDS_MAX",
            message: `Sprinkler "${a.id}" nearest neighbor is ${nearestSamePlaneDist.toFixed(2)} ft away (> S_max ${sMaxFt.toFixed(1)} ft).`,
            severity: "WARN",
            citation,
            actualValueFt: nearestSamePlaneDist,
            limitValueFt: sMaxFt,
          });
        }
      }
    }
  }

  return violations;
}
