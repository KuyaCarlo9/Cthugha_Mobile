import type { FloorLevelSpec, RoomPolygon } from "../../../schema/afss.schema";

export type SnapPoint2D = { xFt: number; yFt: number };

export type SnapCorner = {
  xFt: number;
  yFt: number;
  sourceLabel: string;
  roomId: string;
};

export type SnapWall = {
  a: SnapPoint2D;
  b: SnapPoint2D;
  sourceLabel: string;
  roomId: string;
};

export type SnapKind = "CORNER" | "WALL" | "GRID";

export type SnapGuideVisual = {
  kind: "CORNER" | "WALL";
  point: SnapPoint2D;
  segment?: { a: SnapPoint2D; b: SnapPoint2D };
  label: string;
};

const EPSILON = 1e-6;
const PARALLEL_CROSS_THRESHOLD = 0.25;

function round3(n: number): number {
  const rounded = Math.round(n * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function snapCoordToGrid(value: number, gridStepFt: number): number {
  const step = gridStepFt > 0 ? gridStepFt : 1;
  return round3(Math.round(value / step) * step);
}

function projectPointOntoSegment(
  p: SnapPoint2D,
  a: SnapPoint2D,
  b: SnapPoint2D,
): { point: SnapPoint2D; dist: number } {
  const dx = b.xFt - a.xFt;
  const dy = b.yFt - a.yFt;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= EPSILON * EPSILON) {
    return {
      point: { xFt: a.xFt, yFt: a.yFt },
      dist: Math.hypot(p.xFt - a.xFt, p.yFt - a.yFt),
    };
  }
  const rawT = ((p.xFt - a.xFt) * dx + (p.yFt - a.yFt) * dy) / lenSq;
  const t = Math.max(0, Math.min(1, rawT));
  const projX = a.xFt + t * dx;
  const projY = a.yFt + t * dy;
  return {
    point: { xFt: projX, yFt: projY },
    dist: Math.hypot(p.xFt - projX, p.yFt - projY),
  };
}

function unitVector(from: SnapPoint2D, to: SnapPoint2D): SnapPoint2D | null {
  const dx = to.xFt - from.xFt;
  const dy = to.yFt - from.yFt;
  const len = Math.hypot(dx, dy);
  if (len <= EPSILON) {
    return null;
  }
  return { xFt: dx / len, yFt: dy / len };
}

function hasParallelAdjacentEdge(
  baseVertices: readonly SnapPoint2D[],
  vertexIndex: number,
  wallUnit: SnapPoint2D | null,
): boolean {
  if (!wallUnit || baseVertices.length < 2) {
    return false;
  }
  const count = baseVertices.length;
  const curr = baseVertices[vertexIndex];
  const prev = baseVertices[(vertexIndex - 1 + count) % count];
  const next = baseVertices[(vertexIndex + 1) % count];
  if (!curr) {
    return false;
  }

  const adjacentEdges: Array<SnapPoint2D | null> = [];
  if (prev) {
    adjacentEdges.push(unitVector(prev, curr));
  }
  if (next) {
    adjacentEdges.push(unitVector(curr, next));
  }

  for (const edgeUnit of adjacentEdges) {
    if (!edgeUnit) continue;
    const cross = Math.abs(edgeUnit.xFt * wallUnit.yFt - edgeUnit.yFt * wallUnit.xFt);
    if (cross < PARALLEL_CROSS_THRESHOLD) {
      return true;
    }
  }
  return false;
}

export function resolveDefaultTraceFloorId(
  floors: readonly FloorLevelSpec[] | undefined,
  activeFloorId: string | null,
): string | null {
  if (!floors || floors.length < 2) {
    return null;
  }

  const sorted = [...floors].sort((a, b) => {
    if (a.slabElevationFt !== b.slabElevationFt) {
      return a.slabElevationFt - b.slabElevationFt;
    }
    return a.sortOrder - b.sortOrder;
  });

  const idx = activeFloorId === null ? -1 : sorted.findIndex((floor) => floor.id === activeFloorId);

  if (idx > 0) {
    return sorted[idx - 1]?.id ?? null;
  }
  if (idx === 0) {
    return sorted[1]?.id ?? null;
  }
  return sorted[0]?.id ?? null;
}

export function extractSnapTargets(
  rooms: readonly RoomPolygon[],
  sourceLabel: string,
): { corners: SnapCorner[]; walls: SnapWall[] } {
  const corners: SnapCorner[] = [];
  const walls: SnapWall[] = [];

  for (const room of rooms) {
    const verts = room.verticesFt;
    for (const v of verts) {
      corners.push({
        xFt: v.xFt,
        yFt: v.yFt,
        sourceLabel,
        roomId: room.id,
      });
    }

    for (let i = 0; i < verts.length; i += 1) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      if (!a || !b) continue;
      if (Math.hypot(b.xFt - a.xFt, b.yFt - a.yFt) > EPSILON) {
        walls.push({
          a: { xFt: a.xFt, yFt: a.yFt },
          b: { xFt: b.xFt, yFt: b.yFt },
          sourceLabel,
          roomId: room.id,
        });
      }
    }
  }

  return { corners, walls };
}

export function snapVertexPoint(params: {
  rawXFt: number;
  rawYFt: number;
  corners: readonly SnapCorner[];
  walls: readonly SnapWall[];
  gridStepFt: number;
  magnetRadiusFt: number;
  enableRefSnap: boolean;
}): {
  xFt: number;
  yFt: number;
  snappedKind: SnapKind;
  guide: SnapGuideVisual | null;
} {
  const { rawXFt, rawYFt, corners, walls, gridStepFt, magnetRadiusFt, enableRefSnap } = params;

  if (enableRefSnap) {
    let bestCorner: SnapCorner | null = null;
    let bestCornerDist = Number.POSITIVE_INFINITY;

    for (const corner of corners) {
      const dist = Math.hypot(rawXFt - corner.xFt, rawYFt - corner.yFt);
      if (dist <= magnetRadiusFt && dist < bestCornerDist) {
        bestCornerDist = dist;
        bestCorner = corner;
      }
    }

    if (bestCorner) {
      return {
        xFt: round3(bestCorner.xFt),
        yFt: round3(bestCorner.yFt),
        snappedKind: "CORNER",
        guide: {
          kind: "CORNER",
          point: { xFt: bestCorner.xFt, yFt: bestCorner.yFt },
          label: `Snapped: ${bestCorner.sourceLabel} corner`,
        },
      };
    }

    const rawPoint: SnapPoint2D = { xFt: rawXFt, yFt: rawYFt };
    let bestWall: SnapWall | null = null;
    let bestProj: SnapPoint2D | null = null;
    let bestWallDist = Number.POSITIVE_INFINITY;

    for (const wall of walls) {
      const { point, dist } = projectPointOntoSegment(rawPoint, wall.a, wall.b);
      if (dist <= magnetRadiusFt && dist < bestWallDist) {
        bestWallDist = dist;
        bestWall = wall;
        bestProj = point;
      }
    }

    if (bestWall && bestProj) {
      return {
        xFt: round3(bestProj.xFt),
        yFt: round3(bestProj.yFt),
        snappedKind: "WALL",
        guide: {
          kind: "WALL",
          point: bestProj,
          segment: { a: bestWall.a, b: bestWall.b },
          label: `Snapped: ${bestWall.sourceLabel} wall`,
        },
      };
    }
  }

  return {
    xFt: snapCoordToGrid(rawXFt, gridStepFt),
    yFt: snapCoordToGrid(rawYFt, gridStepFt),
    snappedKind: "GRID",
    guide: null,
  };
}

export function snapTranslatedRoom(params: {
  baseVertices: readonly SnapPoint2D[];
  rawDeltaXFt: number;
  rawDeltaYFt: number;
  corners: readonly SnapCorner[];
  walls: readonly SnapWall[];
  gridStepFt: number;
  magnetRadiusFt: number;
  enableRefSnap: boolean;
}): {
  deltaXFt: number;
  deltaYFt: number;
  snappedKind: SnapKind;
  guide: SnapGuideVisual | null;
} {
  const {
    baseVertices,
    rawDeltaXFt,
    rawDeltaYFt,
    corners,
    walls,
    gridStepFt,
    magnetRadiusFt,
    enableRefSnap,
  } = params;

  if (enableRefSnap && baseVertices.length > 0) {
    let bestCorner: SnapCorner | null = null;
    let bestCornerTv: SnapPoint2D | null = null;
    let bestCornerDist = Number.POSITIVE_INFINITY;

    for (const baseVertex of baseVertices) {
      const tvX = baseVertex.xFt + rawDeltaXFt;
      const tvY = baseVertex.yFt + rawDeltaYFt;

      for (const corner of corners) {
        const dist = Math.hypot(tvX - corner.xFt, tvY - corner.yFt);
        if (dist <= magnetRadiusFt && dist < bestCornerDist) {
          bestCornerDist = dist;
          bestCorner = corner;
          bestCornerTv = { xFt: tvX, yFt: tvY };
        }
      }
    }

    if (bestCorner && bestCornerTv) {
      return {
        deltaXFt: round3(rawDeltaXFt + bestCorner.xFt - bestCornerTv.xFt),
        deltaYFt: round3(rawDeltaYFt + bestCorner.yFt - bestCornerTv.yFt),
        snappedKind: "CORNER",
        guide: {
          kind: "CORNER",
          point: { xFt: bestCorner.xFt, yFt: bestCorner.yFt },
          label: `Snapped: ${bestCorner.sourceLabel} corner`,
        },
      };
    }

    type WallCandidate = {
      wall: SnapWall;
      tv: SnapPoint2D;
      proj: SnapPoint2D;
      dist: number;
    };

    let bestParallel: WallCandidate | null = null;
    let bestFallback: WallCandidate | null = null;

    for (const wall of walls) {
      const wallUnit = unitVector(wall.a, wall.b);

      for (let i = 0; i < baseVertices.length; i += 1) {
        const baseVertex = baseVertices[i];
        if (!baseVertex) continue;
        const tv: SnapPoint2D = {
          xFt: baseVertex.xFt + rawDeltaXFt,
          yFt: baseVertex.yFt + rawDeltaYFt,
        };
        const { point, dist } = projectPointOntoSegment(tv, wall.a, wall.b);
        if (dist > magnetRadiusFt) continue;

        if (hasParallelAdjacentEdge(baseVertices, i, wallUnit)) {
          if (!bestParallel || dist < bestParallel.dist) {
            bestParallel = { wall, tv, proj: point, dist };
          }
        } else if (!bestFallback || dist < bestFallback.dist) {
          bestFallback = { wall, tv, proj: point, dist };
        }
      }
    }

    const bestWallMatch = bestParallel ?? bestFallback;
    if (bestWallMatch) {
      return {
        deltaXFt: round3(rawDeltaXFt + bestWallMatch.proj.xFt - bestWallMatch.tv.xFt),
        deltaYFt: round3(rawDeltaYFt + bestWallMatch.proj.yFt - bestWallMatch.tv.yFt),
        snappedKind: "WALL",
        guide: {
          kind: "WALL",
          point: bestWallMatch.proj,
          segment: { a: bestWallMatch.wall.a, b: bestWallMatch.wall.b },
          label: `Snapped: ${bestWallMatch.wall.sourceLabel} wall`,
        },
      };
    }
  }

  return {
    deltaXFt: snapCoordToGrid(rawDeltaXFt, gridStepFt),
    deltaYFt: snapCoordToGrid(rawDeltaYFt, gridStepFt),
    snappedKind: "GRID",
    guide: null,
  };
}
