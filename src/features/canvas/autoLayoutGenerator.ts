import pipesCatalog from "../../data/catalogs/pipes.json";
import type {
  GraphEdge,
  GraphNode,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
  RoomPolygon,
} from "../../schema/afss.schema";
import { resolveNfpa13CoverageLimits, type ZoneCoverageMetaInput } from "./sprinklerCoverage";
import {
  computePolygonAreaFt2,
  computePolygonBounds,
  isPointInPolygon2D,
  type Point2DFt,
} from "./svgPointerMath";

export type AutoLayoutMode = "ALL_ZONES" | "SINGLE_ZONE";

export interface GenerateNfpa13AutoLayoutParams {
  projectInput: ProjectInput;
  zoneCadMetaById?: Record<string, ZoneCoverageMetaInput>;
  mode: AutoLayoutMode;
  targetBoundaryId?: string;
}

export interface GenerateNfpa13AutoLayoutResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  headCount: number;
  edgeCount: number;
}

interface PlacedHeadPoint {
  xFt: number;
  yFt: number;
  isFill: boolean;
}

interface ZoneHeadPlan {
  zone: RoomPolygon;
  zFt: number;
  branchAxis: "X" | "Y";
  bounds: ReturnType<typeof computePolygonBounds>;
  zoneAreaFt2: number;
  heads: PlacedHeadPoint[];
}

interface ZonePipeNetwork {
  nodes: GraphNode[];
  edges: GraphEdge[];
  outletNodeId: string;
  nearFeedNodeId: string;
  farFeedNodeId: string;
  farTieNodeId: string;
  branchCount: number;
}

const ELEVATION_BAND_TOLERANCE_FT = 4.0;
const MIN_EDGE_LENGTH_FT = 0.25;
const ADJACENT_ZONE_PREFERRED_INSET_FT = 3.05;

function roundFt(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round(val * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function dist2D(a: Point2DFt, b: Point2DFt): number {
  return Math.hypot(a.xFt - b.xFt, a.yFt - b.yFt);
}

function dist3D(
  a: { xFt: number; yFt: number; zFt: number },
  b: { xFt: number; yFt: number; zFt: number },
): number {
  return Math.hypot(a.xFt - b.xFt, a.yFt - b.yFt, a.zFt - b.zFt);
}

function minDistanceToPolygonWallsInfo(
  px: number,
  py: number,
  vertices: readonly Point2DFt[],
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

function makeUniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) {
    suffix++;
  }
  const id = `${base}_${suffix}`;
  used.add(id);
  return id;
}

function sanitizeIdToken(raw: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return cleaned.length > 0 ? cleaned : "Z";
}

function resolveZoneZFt(zone: RoomPolygon, zoneCadMetaById?: Record<string, ZoneCoverageMetaInput>): number {
  const floorElevFt = zoneCadMetaById?.[zone.id]?.floorElevFt ?? 0;
  return roundFt(floorElevFt + zone.ceilingHeightFt);
}

function resolveZoneElevationBandKey(
  zone: RoomPolygon,
  zoneCadMetaById?: Record<string, ZoneCoverageMetaInput>,
): number {
  const floorElevFt = zoneCadMetaById?.[zone.id]?.floorElevFt ?? 0;
  return Math.round(floorElevFt + zone.ceilingHeightFt);
}

/**
 * Computes evenly distributed 1D coordinates along `[minCoord, minCoord + span]`
 * for a given count `n`, respecting wall inset limits and `[sMin, sMax]` spacing bounds.
 */
function buildAxisCoordsForCount(
  minCoord: number,
  span: number,
  count: number,
  sMax: number,
  sMinSafe: number,
  dWallMax: number,
  dWallMin: number,
): { coords: number[]; spacingFt: number; insetFt: number; valid: boolean } {
  if (count <= 1) {
    const mid = roundFt(minCoord + span * 0.5);
    const insetFt = span * 0.5;
    return {
      coords: [mid],
      spacingFt: span,
      insetFt,
      valid: insetFt <= dWallMax - 0.02 && insetFt >= dWallMin - 1e-6,
    };
  }

  const targetInsetCap = Math.min(dWallMax * 0.88, span * 0.5);
  const hardInsetCap = Math.min(dWallMax - 0.05, span * 0.5);

  const spacingMinInsetHi = (span - (count - 1) * sMinSafe) * 0.5;
  const spacingMaxInsetLo = (span - (count - 1) * sMax) * 0.5;

  const baseLo = Math.max(dWallMin, spacingMaxInsetLo);
  let insetHi = Math.min(targetInsetCap, spacingMinInsetHi);

  // If the 0.88 target inset cap is slightly too tight for spacing >= sMinSafe on narrow spans,
  // relax inset cap up to hardInsetCap (still strictly <= dWallMax).
  if (insetHi < baseLo - 1e-6) {
    insetHi = Math.min(hardInsetCap, spacingMinInsetHi);
  }

  if (insetHi < baseLo - 1e-6) {
    return { coords: [], spacingFt: 0, insetFt: 0, valid: false };
  }

  const idealInset = span / (2 * count);
  const preferredLo = Math.min(ADJACENT_ZONE_PREFERRED_INSET_FT, insetHi);
  const effectiveLo = Math.max(baseLo, preferredLo);
  const insetFt = Math.max(effectiveLo, Math.min(insetHi, idealInset));
  const step = (span - 2 * insetFt) / (count - 1);

  const coords: number[] = [];
  for (let i = 0; i < count; i++) {
    coords.push(roundFt(minCoord + insetFt + i * step));
  }
  return {
    coords,
    spacingFt: step,
    insetFt,
    valid: step <= sMax + 1e-6 && step >= sMinSafe - 1e-4,
  };
}

function findMinAxisCount(
  minCoord: number,
  span: number,
  sMax: number,
  sMinSafe: number,
  dWallMax: number,
  dWallMin: number,
): number {
  const targetInsetCap = Math.min(dWallMax * 0.88, span * 0.5);
  // Single head works cleanly if span/2 <= targetInsetCap, OR if 2 heads cannot fit at >= sMinSafe.
  if (span * 0.5 <= targetInsetCap + 1e-6) {
    return 1;
  }
  if (span < sMinSafe + 2 * dWallMin && span * 0.5 <= dWallMax - 0.02) {
    return 1;
  }

  const lowerBound = Math.max(2, 1 + Math.ceil(Math.max(0, span - 2 * targetInsetCap) / sMax));
  const maxCount = Math.max(lowerBound, Math.floor((span - 2 * dWallMin) / sMinSafe) + 1);

  for (let n = lowerBound; n <= maxCount + 2; n++) {
    const attempt = buildAxisCoordsForCount(minCoord, span, n, sMax, sMinSafe, dWallMax, dWallMin);
    if (attempt.valid) {
      return n;
    }
  }
  // Narrow edge case where 2 heads can't meet sMinSafe while 1 head meets dWallMax
  if (span * 0.5 <= dWallMax - 0.02) {
    return 1;
  }
  return Math.max(1, lowerBound);
}

function maxFeasibleAxisCount(span: number, sMinSafe: number, dWallMin: number): number {
  return Math.max(1, Math.floor((span - 2 * dWallMin) / sMinSafe) + 1);
}

function isSeparatedFromAll(pt: Point2DFt, others: readonly Point2DFt[], minSpacingFt: number): boolean {
  for (const other of others) {
    if (dist2D(pt, other) < minSpacingFt - 1e-6) {
      return false;
    }
  }
  return true;
}

function hasNeighborWithin(pt: Point2DFt, others: readonly Point2DFt[], maxSpacingFt: number): boolean {
  if (others.length === 0) return true;
  for (const other of others) {
    if (dist2D(pt, other) <= maxSpacingFt + 1e-6) {
      return true;
    }
  }
  return false;
}

function isValidHeadCandidate(
  pt: Point2DFt,
  verts: readonly Point2DFt[],
  dWallMin: number,
  sMinSafe: number,
  obstacleHeads: readonly Point2DFt[],
  zoneHeads: readonly Point2DFt[],
): boolean {
  if (!isPointInPolygon2D(pt, verts as Point2DFt[])) {
    return false;
  }
  const wallInfo = minDistanceToPolygonWallsInfo(pt.xFt, pt.yFt, verts);
  if (wallInfo.distanceFt < dWallMin - 1e-6) {
    return false;
  }
  if (!isSeparatedFromAll(pt, obstacleHeads, sMinSafe)) {
    return false;
  }
  if (!isSeparatedFromAll(pt, zoneHeads, sMinSafe)) {
    return false;
  }
  return true;
}

function tryNudgePointInwardFromWall(
  pt: Point2DFt,
  verts: readonly Point2DFt[],
  dWallMin: number,
  sMinSafe: number,
  obstacleHeads: readonly Point2DFt[],
  zoneHeads: readonly Point2DFt[],
): Point2DFt | null {
  const wallInfo = minDistanceToPolygonWallsInfo(pt.xFt, pt.yFt, verts);
  const dx = pt.xFt - wallInfo.nearestXFt;
  const dy = pt.yFt - wallInfo.nearestYFt;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) {
    return null;
  }
  const ux = dx / len;
  const uy = dy / len;
  const targetOffset = dWallMin + 0.15;
  const cand: Point2DFt = {
    xFt: roundFt(wallInfo.nearestXFt + ux * targetOffset),
    yFt: roundFt(wallInfo.nearestYFt + uy * targetOffset),
  };
  if (isValidHeadCandidate(cand, verts, dWallMin, sMinSafe, obstacleHeads, zoneHeads)) {
    return cand;
  }
  return null;
}

function sampleClippedGridForCounts(
  bounds: ReturnType<typeof computePolygonBounds>,
  verts: readonly Point2DFt[],
  nx: number,
  ny: number,
  sMax: number,
  sMinSafe: number,
  dWallMax: number,
  dWallMin: number,
  obstacleHeads: readonly Point2DFt[],
): PlacedHeadPoint[] | null {
  const xPlan = buildAxisCoordsForCount(bounds.minX, bounds.width, nx, sMax, sMinSafe, dWallMax, dWallMin);
  const yPlan = buildAxisCoordsForCount(bounds.minY, bounds.height, ny, sMax, sMinSafe, dWallMax, dWallMin);
  if (!xPlan.valid || !yPlan.valid) {
    return null;
  }

  const placed: PlacedHeadPoint[] = [];
  for (const yFt of yPlan.coords) {
    for (const xFt of xPlan.coords) {
      const pt: Point2DFt = { xFt, yFt };
      if (!isPointInPolygon2D(pt, verts as Point2DFt[])) {
        continue;
      }
      if (isValidHeadCandidate(pt, verts, dWallMin, sMinSafe, obstacleHeads, placed)) {
        placed.push({ xFt, yFt, isFill: false });
        continue;
      }
      // If slightly too close to an inner concave wall, nudge gently inward
      const wallInfo = minDistanceToPolygonWallsInfo(xFt, yFt, verts);
      if (wallInfo.distanceFt < dWallMin) {
        const nudged = tryNudgePointInwardFromWall(pt, verts, dWallMin, sMinSafe, obstacleHeads, placed);
        if (nudged) {
          placed.push({ xFt: nudged.xFt, yFt: nudged.yFt, isFill: false });
        }
      }
    }
  }
  return placed;
}

function findInwardNormalForEdge(
  a: Point2DFt,
  b: Point2DFt,
  verts: readonly Point2DFt[],
): { nx: number; ny: number } | null {
  const dx = b.xFt - a.xFt;
  const dy = b.yFt - a.yFt;
  const len = Math.hypot(dx, dy);
  if (len <= 1e-9) return null;
  const midX = (a.xFt + b.xFt) * 0.5;
  const midY = (a.yFt + b.yFt) * 0.5;
  const nx = -dy / len;
  const ny = dx / len;
  const probe = Math.min(0.5, Math.max(0.05, len * 0.1));
  const pPlus = { xFt: midX + nx * probe, yFt: midY + ny * probe };
  const pMinus = { xFt: midX - nx * probe, yFt: midY - ny * probe };
  const plusIn = isPointInPolygon2D(pPlus, verts as Point2DFt[]);
  const minusIn = isPointInPolygon2D(pMinus, verts as Point2DFt[]);
  if (plusIn && !minusIn) return { nx, ny };
  if (minusIn && !plusIn) return { nx: -nx, ny: -ny };
  return { nx, ny };
}

function findShieldFillCandidate(
  wallPt: Point2DFt,
  inwardDir: { ux: number; uy: number },
  verts: readonly Point2DFt[],
  sMax: number,
  sMinSafe: number,
  dWallMax: number,
  dWallMin: number,
  obstacleHeads: readonly Point2DFt[],
  zoneHeads: readonly PlacedHeadPoint[],
): Point2DFt | null {
  const tx = -inwardDir.uy;
  const ty = inwardDir.ux;
  const radialSteps = [
    Math.min(3.2, dWallMax * 0.45),
    dWallMax * 0.62,
    dWallMax * 0.3,
    Math.max(dWallMin + 0.25, 0.75),
    dWallMax * 0.78,
    dWallMax * 0.9,
  ];
  const tangentSteps = [0, 1.5, -1.5, 3.0, -3.0];

  for (const r of radialSteps) {
    if (r < dWallMin || r > dWallMax - 0.05) continue;
    for (const t of tangentSteps) {
      const cand: Point2DFt = {
        xFt: roundFt(wallPt.xFt + inwardDir.ux * r + tx * t),
        yFt: roundFt(wallPt.yFt + inwardDir.uy * r + ty * t),
      };
      if (dist2D(cand, wallPt) > dWallMax - 0.05) {
        continue;
      }
      if (!isValidHeadCandidate(cand, verts, dWallMin, sMinSafe, obstacleHeads, zoneHeads)) {
        continue;
      }
      if (!hasNeighborWithin(cand, zoneHeads, sMax - 0.05)) {
        continue;
      }
      return cand;
    }
  }
  return null;
}

/**
 * Generates NFPA 13 compliant sprinkler head coordinates inside a single `RoomPolygon`
 * (rectangular or concave/L-shaped), enforcing spacing, coverage area, wall clearance,
 * and cross-zone `S_min` separation on the same elevation band.
 */
function generateZoneSprinklerPoints(
  zone: RoomPolygon,
  projectInput: ProjectInput,
  zFt: number,
  obstacleHeads: readonly Point2DFt[],
): ZoneHeadPlan {
  const limits = resolveNfpa13CoverageLimits(projectInput);
  const sMax = limits.maxSpacingFt;
  const asMax = limits.maxAreaFt2;
  const sMinSafe = Math.max(6.0, limits.minSpacingFt) + 0.05;
  const dWallMax = limits.maxWallDistFt;
  const dWallMin = Math.max(0.35, limits.minWallDistFt);

  const verts = zone.verticesFt;
  const bounds = computePolygonBounds(verts);
  const zoneAreaFt2 = computePolygonAreaFt2(verts);
  const branchAxis: "X" | "Y" = bounds.width >= bounds.height ? "X" : "Y";

  const requiredHeads = Math.max(1, Math.ceil(zoneAreaFt2 / asMax));

  let nx = findMinAxisCount(bounds.minX, bounds.width, sMax, sMinSafe, dWallMax, dWallMin);
  let ny = findMinAxisCount(bounds.minY, bounds.height, sMax, sMinSafe, dWallMax, dWallMin);
  const maxNx = maxFeasibleAxisCount(bounds.width, sMinSafe, dWallMin);
  const maxNy = maxFeasibleAxisCount(bounds.height, sMinSafe, dWallMin);

  let bestHeads: PlacedHeadPoint[] = [];

  for (let iter = 0; iter < 64; iter++) {
    const candidate = sampleClippedGridForCounts(
      bounds,
      verts,
      nx,
      ny,
      sMax,
      sMinSafe,
      dWallMax,
      dWallMin,
      obstacleHeads,
    );
    if (candidate && candidate.length > bestHeads.length) {
      bestHeads = candidate;
    }
    if (candidate && candidate.length >= requiredHeads) {
      bestHeads = candidate;
      break;
    }

    const canIncX = nx < maxNx;
    const canIncY = ny < maxNy;
    if (!canIncX && !canIncY) {
      break;
    }
    const sx = bounds.width / Math.max(1, nx);
    const sy = bounds.height / Math.max(1, ny);
    if (canIncX && (!canIncY || sx >= sy)) {
      nx++;
    } else {
      ny++;
    }
  }

  // Fallback for very small/narrow polygons where standard grid clipped all points
  if (bestHeads.length === 0) {
    const sampleSteps = 9;
    let bestFallback: Point2DFt | null = null;
    let bestWallDist = -1;
    for (let ix = 1; ix < sampleSteps; ix++) {
      for (let iy = 1; iy < sampleSteps; iy++) {
        const pt: Point2DFt = {
          xFt: roundFt(bounds.minX + (bounds.width * ix) / sampleSteps),
          yFt: roundFt(bounds.minY + (bounds.height * iy) / sampleSteps),
        };
        if (!isPointInPolygon2D(pt, verts)) continue;
        if (!isSeparatedFromAll(pt, obstacleHeads, sMinSafe)) continue;
        const wd = minDistanceToPolygonWallsInfo(pt.xFt, pt.yFt, verts).distanceFt;
        if (wd > bestWallDist) {
          bestWallDist = wd;
          bestFallback = pt;
        }
      }
    }
    if (bestFallback) {
      bestHeads.push({ xFt: bestFallback.xFt, yFt: bestFallback.yFt, isFill: false });
    }
  }

  // Repair Pass 1: Guarantee zero SPATIAL_WALL_CLEARANCE_EXCEEDS_HALF_MAX violations
  // (mirrors spatialValidator.ts lines 246-267)
  const repairUnshieldedHeads = (): void => {
    for (let pass = 0; pass < 32; pass++) {
      let added = false;
      for (const h of bestHeads) {
        const wallInfo = minDistanceToPolygonWallsInfo(h.xFt, h.yFt, verts);
        if (wallInfo.distanceFt <= dWallMax - 1e-4) {
          continue;
        }
        const wallPt: Point2DFt = { xFt: wallInfo.nearestXFt, yFt: wallInfo.nearestYFt };
        const shielded = bestHeads.some((other) => other !== h && dist2D(other, wallPt) <= dWallMax - 0.02);
        if (shielded) {
          continue;
        }
        const dx = h.xFt - wallPt.xFt;
        const dy = h.yFt - wallPt.yFt;
        const len = Math.hypot(dx, dy);
        if (len <= 1e-9) continue;
        const fill = findShieldFillCandidate(
          wallPt,
          { ux: dx / len, uy: dy / len },
          verts,
          sMax,
          sMinSafe,
          dWallMax,
          dWallMin,
          obstacleHeads,
          bestHeads,
        );
        if (fill) {
          bestHeads.push({ xFt: fill.xFt, yFt: fill.yFt, isFill: true });
          added = true;
          break;
        }
      }
      if (!added) break;
    }
  };

  repairUnshieldedHeads();

  // Repair Pass 2: Scan polygon wall segments & corners for unshielded wall stretches (> dWallMax)
  // so concave/L-shaped alcoves and corners have complete perimeter coverage.
  const isSimpleRect = verts.length === 4 && Math.abs(zoneAreaFt2 - bounds.width * bounds.height) <= 1e-2;
  if (!isSimpleRect) {
    for (let i = 0; i < verts.length; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % verts.length];
      const segLen = dist2D(a, b);
      if (segLen <= 1e-6) continue;
      const normal = findInwardNormalForEdge(a, b, verts);
      if (!normal) continue;
      const samples = Math.max(2, Math.ceil(segLen / Math.max(2.0, dWallMax * 0.5)));
      for (let s = 1; s < samples; s++) {
        const t = s / samples;
        const wp: Point2DFt = {
          xFt: a.xFt + (b.xFt - a.xFt) * t,
          yFt: a.yFt + (b.yFt - a.yFt) * t,
        };
        const nearestHeadDist = bestHeads.reduce(
          (m, h) => Math.min(m, dist2D(h, wp)),
          Number.POSITIVE_INFINITY,
        );
        if (nearestHeadDist <= dWallMax - 0.05) {
          continue;
        }
        const fill = findShieldFillCandidate(
          wp,
          { ux: normal.nx, uy: normal.ny },
          verts,
          sMax,
          sMinSafe,
          dWallMax,
          dWallMin,
          obstacleHeads,
          bestHeads,
        );
        if (fill) {
          bestHeads.push({ xFt: fill.xFt, yFt: fill.yFt, isFill: true });
        }
      }
    }
    repairUnshieldedHeads();
  }

  return {
    zone,
    zFt,
    branchAxis,
    bounds,
    zoneAreaFt2,
    heads: bestHeads,
  };
}

function createPipeEdge(params: {
  id: string;
  group: GraphEdge["group"];
  fromNode: GraphNode;
  toNode: GraphNode;
  nominalIn: NominalPipeSize;
  materialId: ProjectInput["pipeMaterialId"];
}): GraphEdge {
  const { id, group, fromNode, toNode, nominalIn, materialId } = params;
  const rawLen = dist3D(fromNode, toNode);
  return {
    id,
    group,
    fromNodeId: fromNode.id,
    toNodeId: toNode.id,
    lengthFt: roundFt(Math.max(MIN_EDGE_LENGTH_FT, rawLen)),
    nominalIn,
    materialId,
    isSizeLocked: false,
    autoDetectFittings: true,
    use3DGeometryLength: true,
    fittings: [],
  };
}

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

function clampMaterialNominal(materialId: PipeMaterialId, target: NominalPipeSize): NominalPipeSize {
  const material = pipesCatalog.materials[materialId];
  const ids = material?.internalDiametersIn as Record<string, number | undefined> | undefined;
  if (!ids || typeof ids[target] === "number") {
    return target;
  }

  const available = NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");
  if (available.length === 0) {
    return target;
  }

  const targetIdx = NOMINAL_SIZE_ORDER.indexOf(target);
  if (targetIdx === -1) {
    return available[0];
  }

  let best = available[0];
  let bestDist = Math.abs(NOMINAL_SIZE_ORDER.indexOf(best) - targetIdx);
  for (let i = 1; i < available.length; i++) {
    const cand = available[i];
    const dist = Math.abs(NOMINAL_SIZE_ORDER.indexOf(cand) - targetIdx);
    if (dist < bestDist) {
      best = cand;
      bestDist = dist;
    }
  }
  return best;
}

function isHighFlowHazard(projectInput: Pick<ProjectInput, "hazardClass" | "kFactor">): boolean {
  return (
    projectInput.hazardClass === "EH1" ||
    projectInput.hazardClass === "EH2" ||
    projectInput.hazardClass === "STORAGE_OVER_12FT" ||
    projectInput.kFactor >= 11.2
  );
}

function selectBranchNominalIn(
  cumulativeHeadsOnBranch: number,
  highFlowHazard: boolean,
  materialId: PipeMaterialId,
): NominalPipeSize {
  const target: NominalPipeSize = highFlowHazard
    ? cumulativeHeadsOnBranch >= 3
      ? "2-1/2"
      : "2"
    : cumulativeHeadsOnBranch >= 4
      ? "2"
      : "1-1/2";
  return clampMaterialNominal(materialId, target);
}

function selectCrossMainNominalIn(highFlowHazard: boolean, materialId: PipeMaterialId): NominalPipeSize {
  return clampMaterialNominal(materialId, highFlowHazard ? "6" : "4");
}

function selectFeedMainNominalIn(materialId: PipeMaterialId): NominalPipeSize {
  return clampMaterialNominal(materialId, "6");
}

function selectRiserNominalIn(
  totalHeadCount: number,
  highFlowHazard: boolean,
  materialId: PipeMaterialId,
): NominalPipeSize {
  const target: NominalPipeSize = highFlowHazard || totalHeadCount >= 80 ? "8" : "6";
  return clampMaterialNominal(materialId, target);
}

/**
 * Builds branch lines and cross-main(s) for a single zone in either `"tree"` (acyclic DAG)
 * or `"gridded"` (parallel cross-mains forming closed hydraulic loops) topology.
 */
function buildZonePipeNetwork(params: {
  plan: ZoneHeadPlan;
  projectInput: ProjectInput;
  rBase: GraphNode;
  usedNodeIds: Set<string>;
  usedEdgeIds: Set<string>;
}): ZonePipeNetwork {
  const { plan, projectInput, rBase, usedNodeIds, usedEdgeIds } = params;
  const limits = resolveNfpa13CoverageLimits(projectInput);
  const sMax = limits.maxSpacingFt;
  const materialId = projectInput.pipeMaterialId;
  const highFlowHazard = isHighFlowHazard(projectInput);
  const crossMainNominalIn = selectCrossMainNominalIn(highFlowHazard, materialId);
  const layout = projectInput.layout;
  const zoneTag = sanitizeIdToken(plan.zone.id);

  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeById = new Map<string, GraphNode>();

  const registerNode = (node: GraphNode): GraphNode => {
    nodes.push(node);
    nodeById.set(node.id, node);
    return node;
  };

  const along = (p: Point2DFt): number => (plan.branchAxis === "X" ? p.xFt : p.yFt);
  const across = (p: Point2DFt): number => (plan.branchAxis === "X" ? p.yFt : p.xFt);
  const makeCoord = (alongVal: number, acrossVal: number): Point2DFt =>
    plan.branchAxis === "X"
      ? { xFt: roundFt(alongVal), yFt: roundFt(acrossVal) }
      : { xFt: roundFt(acrossVal), yFt: roundFt(alongVal) };

  // Create SPRINKLER nodes
  const gridHeadNodes: GraphNode[] = [];
  const fillHeadNodes: GraphNode[] = [];

  plan.heads.forEach((pt, idx) => {
    const id = makeUniqueId(`H_${zoneTag}_${idx + 1}`, usedNodeIds);
    const node = registerNode({
      id,
      kind: "SPRINKLER",
      label: `${plan.zone.label} H${idx + 1}`,
      xFt: pt.xFt,
      yFt: pt.yFt,
      zFt: plan.zFt,
      kFactor: projectInput.kFactor,
      minOperatingPressurePsi: limits.listedMinPressurePsi,
    });
    if (pt.isFill) {
      fillHeadNodes.push(node);
    } else {
      gridHeadNodes.push(node);
    }
  });

  // If all heads were fill (degenerate fallback), promote them to grid heads
  const primaryHeads = gridHeadNodes.length > 0 ? gridHeadNodes : fillHeadNodes.splice(0);

  // Cluster primary heads into branch lines by `across` coordinate (within 0.25 ft)
  interface BranchCluster {
    acrossCoord: number;
    heads: GraphNode[];
  }
  const clusters: BranchCluster[] = [];
  const sortedPrimary = [...primaryHeads].sort((a, b) => across(a) - across(b) || along(a) - along(b));
  for (const h of sortedPrimary) {
    const aVal = across(h);
    const existing = clusters.find((c) => Math.abs(c.acrossCoord - aVal) <= 0.25);
    if (existing) {
      existing.heads.push(h);
    } else {
      clusters.push({ acrossCoord: aVal, heads: [h] });
    }
  }

  // Attach any off-grid fill heads either to nearest primary head (if <= sMax - 0.05)
  // or into their own branch cluster so no SPRINKLER-SPRINKLER edge exceeds sMax.
  const attachedFillEdges: Array<{ fillNode: GraphNode; targetNode: GraphNode }> = [];
  for (const fillNode of fillHeadNodes) {
    let bestTarget: GraphNode | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const primary of primaryHeads) {
      const d = dist2D(fillNode, primary);
      if (d <= sMax - 0.05 && d < bestDist) {
        bestDist = d;
        bestTarget = primary;
      }
    }
    if (bestTarget) {
      attachedFillEdges.push({ fillNode, targetNode: bestTarget });
    } else {
      clusters.push({ acrossCoord: across(fillNode), heads: [fillNode] });
    }
  }

  clusters.sort((a, b) => a.acrossCoord - b.acrossCoord);

  // Compute clean cross-main header coordinates along `branchAxis`
  const minBoundAlong = plan.branchAxis === "X" ? plan.bounds.minX : plan.bounds.minY;
  const maxBoundAlong = plan.branchAxis === "X" ? plan.bounds.maxX : plan.bounds.maxY;
  const allAlongVals = primaryHeads.map((h) => along(h));
  const minHeadAlong = Math.min(...allAlongVals);
  const maxHeadAlong = Math.max(...allAlongVals);
  const riserAlong = along(rBase);
  const riserAcross = across(rBase);

  const computeNearOffsetAlong = (): number => {
    const margin = minHeadAlong - minBoundAlong;
    const offset = margin >= 1.5 ? Math.min(2.0, margin * 0.55) : 1.5;
    return roundFt(minHeadAlong - Math.max(0.75, offset));
  };
  const computeFarOffsetAlong = (): number => {
    const margin = maxBoundAlong - maxHeadAlong;
    const offset = margin >= 1.5 ? Math.min(2.0, margin * 0.55) : 1.5;
    return roundFt(maxHeadAlong + Math.max(0.75, offset));
  };

  // Helper to chain a branch sequence of nodes with intermediate JUNCTION bridges
  // whenever two consecutive SPRINKLER nodes span a concave gap > sMax - 0.02.
  const chainBranchSequence = (orderedNodes: GraphNode[], branchIdx: number): void => {
    let headsSoFar = 0;
    for (let i = 0; i < orderedNodes.length - 1; i++) {
      const u = orderedNodes[i];
      const v = orderedNodes[i + 1];
      if (u.kind === "SPRINKLER") {
        headsSoFar++;
      }
      const nom = selectBranchNominalIn(Math.max(1, headsSoFar), highFlowHazard, materialId);
      if (u.kind === "SPRINKLER" && v.kind === "SPRINKLER" && dist2D(u, v) > sMax - 0.02) {
        const midId = makeUniqueId(`J_${zoneTag}_BR${branchIdx}_GAP${i}`, usedNodeIds);
        const midNode = registerNode({
          id: midId,
          kind: "JUNCTION",
          label: `${plan.zone.label} Gap Bridge`,
          xFt: roundFt((u.xFt + v.xFt) * 0.5),
          yFt: roundFt((u.yFt + v.yFt) * 0.5),
          zFt: plan.zFt,
        });
        edges.push(
          createPipeEdge({
            id: makeUniqueId(`E_BR_${zoneTag}_${branchIdx}_${i}a`, usedEdgeIds),
            group: "BRANCH",
            fromNode: u,
            toNode: midNode,
            nominalIn: nom,
            materialId,
          }),
        );
        edges.push(
          createPipeEdge({
            id: makeUniqueId(`E_BR_${zoneTag}_${branchIdx}_${i}b`, usedEdgeIds),
            group: "BRANCH",
            fromNode: midNode,
            toNode: v,
            nominalIn: nom,
            materialId,
          }),
        );
      } else {
        edges.push(
          createPipeEdge({
            id: makeUniqueId(`E_BR_${zoneTag}_${branchIdx}_${i}`, usedEdgeIds),
            group: "BRANCH",
            fromNode: u,
            toNode: v,
            nominalIn: nom,
            materialId,
          }),
        );
      }
    }
  };

  // Attach fill head spurs (fillNode -> targetNode) so fillNode is always an active discharge leaf (in-degree 0, out-degree 1)
  attachedFillEdges.forEach(({ fillNode, targetNode }, idx) => {
    edges.push(
      createPipeEdge({
        id: makeUniqueId(`E_BR_${zoneTag}_FILL_${idx + 1}`, usedEdgeIds),
        group: "BRANCH",
        fromNode: fillNode,
        toNode: targetNode,
        nominalIn: selectBranchNominalIn(1, highFlowHazard, materialId),
        materialId,
      }),
    );
  });

  if (layout === "gridded") {
    const nearAlong = computeNearOffsetAlong();
    const farAlong = computeFarOffsetAlong();

    const nearJunctions: GraphNode[] = [];
    const farJunctions: GraphNode[] = [];

    clusters.forEach((cluster, bIdx) => {
      const sortedHeads = [...cluster.heads].sort((a, b) => along(a) - along(b));
      const nearPt = makeCoord(nearAlong, cluster.acrossCoord);
      const farPt = makeCoord(farAlong, cluster.acrossCoord);

      const jNear = registerNode({
        id: makeUniqueId(`JA_${zoneTag}_${bIdx + 1}`, usedNodeIds),
        kind: "JUNCTION",
        label: `${plan.zone.label} Main A-${bIdx + 1}`,
        xFt: nearPt.xFt,
        yFt: nearPt.yFt,
        zFt: plan.zFt,
      });
      const jFar = registerNode({
        id: makeUniqueId(`JB_${zoneTag}_${bIdx + 1}`, usedNodeIds),
        kind: "JUNCTION",
        label: `${plan.zone.label} Main B-${bIdx + 1}`,
        xFt: farPt.xFt,
        yFt: farPt.yFt,
        zFt: plan.zFt,
      });

      nearJunctions.push(jNear);
      farJunctions.push(jFar);

      // Branch line spans between parallel cross-mains: JA_b -> H_0 -> ... -> H_{m-1} -> JB_b
      chainBranchSequence([jNear, ...sortedHeads, jFar], bIdx + 1);
    });

    // Connect West/South Cross-Main (JA_0 -> JA_1 -> ...)
    for (let i = 0; i < nearJunctions.length - 1; i++) {
      edges.push(
        createPipeEdge({
          id: makeUniqueId(`E_CMA_${zoneTag}_${i + 1}`, usedEdgeIds),
          group: "CROSS_MAIN",
          fromNode: nearJunctions[i],
          toNode: nearJunctions[i + 1],
          nominalIn: crossMainNominalIn,
          materialId,
        }),
      );
    }

    // Connect East/North Cross-Main (JB_0 -> JB_1 -> ...)
    for (let i = 0; i < farJunctions.length - 1; i++) {
      edges.push(
        createPipeEdge({
          id: makeUniqueId(`E_CMB_${zoneTag}_${i + 1}`, usedEdgeIds),
          group: "CROSS_MAIN",
          fromNode: farJunctions[i],
          toNode: farJunctions[i + 1],
          nominalIn: crossMainNominalIn,
          materialId,
        }),
      );
    }

    const pickClosest = (list: GraphNode[]): GraphNode =>
      list.reduce((best, cand) => (dist2D(cand, rBase) < dist2D(best, rBase) ? cand : best), list[0]);
    const pickFarthest = (list: GraphNode[]): GraphNode =>
      list.reduce((best, cand) => (dist2D(cand, rBase) > dist2D(best, rBase) ? cand : best), list[0]);

    const nearFeed = pickClosest(nearJunctions);
    const farFeed = pickFarthest(nearJunctions);
    const farTie = pickClosest(farJunctions);

    return {
      nodes,
      edges,
      outletNodeId: nearFeed.id,
      nearFeedNodeId: nearFeed.id,
      farFeedNodeId: farFeed.id,
      farTieNodeId: farTie.id,
      branchCount: clusters.length,
    };
  }

  // Strict Tree DAG topology: place single cross-main on the side closer to R_BASE
  const headerAtMinSide = Math.abs(riserAlong - minBoundAlong) <= Math.abs(riserAlong - maxBoundAlong);
  const headerAlong = headerAtMinSide ? computeNearOffsetAlong() : computeFarOffsetAlong();

  // Order branch lines from FARTHEST from R_BASE along cross-main axis to CLOSEST to R_BASE
  const acrossLowCloser =
    Math.abs(riserAcross - clusters[0].acrossCoord) <=
    Math.abs(riserAcross - clusters[clusters.length - 1].acrossCoord);
  const orderedClusters = acrossLowCloser ? [...clusters].reverse() : [...clusters];

  const crossMainJunctions: GraphNode[] = [];

  orderedClusters.forEach((cluster, bIdx) => {
    // Order heads from FAR TIP (in-degree 0) toward HEADER JUNCTION
    const sortedHeads = [...cluster.heads].sort((a, b) =>
      headerAtMinSide ? along(b) - along(a) : along(a) - along(b),
    );
    const jPt = makeCoord(headerAlong, cluster.acrossCoord);
    const jNode = registerNode({
      id: makeUniqueId(`J_${zoneTag}_${bIdx + 1}`, usedNodeIds),
      kind: "JUNCTION",
      label: `${plan.zone.label} Header ${bIdx + 1}`,
      xFt: jPt.xFt,
      yFt: jPt.yFt,
      zFt: plan.zFt,
    });
    crossMainJunctions.push(jNode);

    chainBranchSequence([...sortedHeads, jNode], bIdx + 1);
  });

  // Cross-main chains from farthest junction -> ... -> closest junction (zone outlet)
  for (let i = 0; i < crossMainJunctions.length - 1; i++) {
    edges.push(
      createPipeEdge({
        id: makeUniqueId(`E_CM_${zoneTag}_${i + 1}`, usedEdgeIds),
        group: "CROSS_MAIN",
        fromNode: crossMainJunctions[i],
        toNode: crossMainJunctions[i + 1],
        nominalIn: crossMainNominalIn,
        materialId,
      }),
    );
  }

  const outlet = crossMainJunctions[crossMainJunctions.length - 1];
  return {
    nodes,
    edges,
    outletNodeId: outlet.id,
    nearFeedNodeId: outlet.id,
    farFeedNodeId: crossMainJunctions[0].id,
    farTieNodeId: outlet.id,
    branchCount: orderedClusters.length,
  };
}

function findOrCreateRiserBase(
  existingNodes: readonly GraphNode[],
  boundaries: readonly RoomPolygon[],
): GraphNode {
  const existingRBase =
    existingNodes.find((n) => n.id === "R_BASE" && (n.kind === "RISER_BASE" || n.kind === "SUPPLY")) ??
    existingNodes.find((n) => n.kind === "RISER_BASE") ??
    existingNodes.find((n) => n.kind === "SUPPLY");
  if (existingRBase) {
    return { ...existingRBase };
  }

  let minX = 0;
  let minY = 0;
  if (boundaries.length > 0) {
    minX = Number.POSITIVE_INFINITY;
    minY = Number.POSITIVE_INFINITY;
    for (const b of boundaries) {
      const bnd = computePolygonBounds(b.verticesFt);
      if (bnd.minX < minX) minX = bnd.minX;
      if (bnd.minY < minY) minY = bnd.minY;
    }
  }
  return {
    id: "R_BASE",
    kind: "RISER_BASE",
    label: "System Riser Base",
    xFt: roundFt(minX - 8),
    yFt: roundFt(minY),
    zFt: 0,
  };
}

function generateAllZonesLayout(
  projectInput: ProjectInput,
  boundaries: readonly RoomPolygon[],
  existingNodes: readonly GraphNode[],
  zoneCadMetaById?: Record<string, ZoneCoverageMetaInput>,
): GenerateNfpa13AutoLayoutResult {
  const layout = projectInput.layout;
  const materialId = projectInput.pipeMaterialId;
  const highFlowHazard = isHighFlowHazard(projectInput);
  const feedMainNominalIn = selectFeedMainNominalIn(materialId);

  const usedNodeIds = new Set<string>();
  const usedEdgeIds = new Set<string>();
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  const nodeById = new Map<string, GraphNode>();

  const addNode = (node: GraphNode): GraphNode => {
    usedNodeIds.add(node.id);
    nodes.push(node);
    nodeById.set(node.id, node);
    return node;
  };

  // 1. Preserve R_BASE and non-sprinkler equipment markers (PUMP_ROOM, CISTERN, STANDPIPE_OUTLET)
  const rBase = addNode(findOrCreateRiserBase(existingNodes, boundaries));
  const preservedEquipment = existingNodes.filter(
    (n) =>
      n.id !== rBase.id && (n.kind === "PUMP_ROOM" || n.kind === "CISTERN" || n.kind === "STANDPIPE_OUTLET"),
  );
  for (const eq of preservedEquipment) {
    addNode({ ...eq });
  }

  // 2. Group zones by elevation band: Math.round(floorElevFt + ceilingHeightFt)
  const bandMap = new Map<number, RoomPolygon[]>();
  for (const zone of boundaries) {
    const bandKey = resolveZoneElevationBandKey(zone, zoneCadMetaById);
    const list = bandMap.get(bandKey) ?? [];
    list.push(zone);
    bandMap.set(bandKey, list);
  }

  const sortedBandKeys = Array.from(bandMap.keys()).sort((a, b) => b - a); // Highest elevation first

  interface BuiltBand {
    bandKey: number;
    zFt: number;
    riserTopNode: GraphNode;
    zoneNetworks: ZonePipeNetwork[];
  }

  const builtBands: BuiltBand[] = [];
  let totalHeadCount = 0;

  for (let bandIdx = 0; bandIdx < sortedBandKeys.length; bandIdx++) {
    const bandKey = sortedBandKeys[bandIdx];
    const bandZones = bandMap.get(bandKey)!;
    const bandObstacleHeads: Point2DFt[] = [];
    const zoneNetworks: ZonePipeNetwork[] = [];
    let bandMaxZFt = Number.NEGATIVE_INFINITY;

    for (const zone of bandZones) {
      const zFt = resolveZoneZFt(zone, zoneCadMetaById);
      if (zFt > bandMaxZFt) bandMaxZFt = zFt;

      const plan = generateZoneSprinklerPoints(zone, projectInput, zFt, bandObstacleHeads);
      for (const h of plan.heads) {
        bandObstacleHeads.push({ xFt: h.xFt, yFt: h.yFt });
      }
      totalHeadCount += plan.heads.length;

      const net = buildZonePipeNetwork({
        plan,
        projectInput,
        rBase,
        usedNodeIds,
        usedEdgeIds,
      });
      for (const n of net.nodes) {
        nodes.push(n);
        nodeById.set(n.id, n);
      }
      edges.push(...net.edges);
      zoneNetworks.push(net);
    }

    const bandZFt = Number.isFinite(bandMaxZFt) ? roundFt(bandMaxZFt) : roundFt(bandKey);
    const riserTopId =
      bandIdx === 0 ? makeUniqueId("R_TOP", usedNodeIds) : makeUniqueId(`R_TOP_Z${bandKey}`, usedNodeIds);
    const riserTopNode = addNode({
      id: riserTopId,
      kind: "RISER_TOP",
      label: bandIdx === 0 ? "System Riser Top" : `Riser Tap (${bandKey} ft)`,
      xFt: rBase.xFt,
      yFt: rBase.yFt,
      zFt: bandZFt,
    });

    builtBands.push({ bandKey, zFt: bandZFt, riserTopNode, zoneNetworks });
  }

  // 3. Connect each band's zone headers to its band Riser Top via FEED_MAIN (6")
  for (const band of builtBands) {
    const { riserTopNode, zoneNetworks } = band;
    // Sort zones farthest-to-closest from riserTopNode so each zone feeds toward a strictly closer node
    const sortedNets = [...zoneNetworks].sort((a, b) => {
      const nA = nodeById.get(a.outletNodeId)!;
      const nB = nodeById.get(b.outletNodeId)!;
      return dist2D(nB, riserTopNode) - dist2D(nA, riserTopNode);
    });

    for (let i = 0; i < sortedNets.length; i++) {
      const net = sortedNets[i];
      const outletNode = nodeById.get(net.outletNodeId)!;
      const closerCandidates: GraphNode[] = [riserTopNode];
      for (let j = i + 1; j < sortedNets.length; j++) {
        closerCandidates.push(nodeById.get(sortedNets[j].outletNodeId)!);
      }
      const bestTarget = closerCandidates.reduce(
        (best, cand) => (dist2D(outletNode, cand) < dist2D(outletNode, best) ? cand : best),
        riserTopNode,
      );

      edges.push(
        createPipeEdge({
          id: makeUniqueId(`E_FM_B${band.bandKey}_${i + 1}`, usedEdgeIds),
          group: "FEED_MAIN",
          fromNode: outletNode,
          toNode: bestTarget,
          nominalIn: feedMainNominalIn,
          materialId,
        }),
      );

      if (layout === "gridded") {
        // Ensure closed loop even for single-branch gridded zones, and add feed loop tie on gridded bands
        if (net.branchCount <= 1) {
          const farTieNode = nodeById.get(net.farTieNodeId)!;
          if (farTieNode.id !== bestTarget.id) {
            edges.push(
              createPipeEdge({
                id: makeUniqueId(`E_LOOP_TIE_B${band.bandKey}_${i + 1}`, usedEdgeIds),
                group: "FEED_MAIN",
                fromNode: farTieNode,
                toNode: bestTarget,
                nominalIn: feedMainNominalIn,
                materialId,
              }),
            );
          }
        } else if (i === sortedNets.length - 1) {
          const farFeedNode = nodeById.get(net.farFeedNodeId)!;
          if (farFeedNode.id !== outletNode.id && farFeedNode.id !== riserTopNode.id) {
            edges.push(
              createPipeEdge({
                id: makeUniqueId(`E_FM_TIE_B${band.bandKey}_${i + 1}`, usedEdgeIds),
                group: "FEED_MAIN",
                fromNode: farFeedNode,
                toNode: riserTopNode,
                nominalIn: feedMainNominalIn,
                materialId,
              }),
            );
          }
        }
      }
    }
  }

  // 4. Stack vertical RISER (6"-8") from highest band Riser Top down through lower band taps to R_BASE
  const riserNominalIn = selectRiserNominalIn(totalHeadCount, highFlowHazard, materialId);
  const riserChain: GraphNode[] = [
    ...builtBands.map((b) => b.riserTopNode).sort((a, b) => b.zFt - a.zFt),
    rBase,
  ];
  for (let i = 0; i < riserChain.length - 1; i++) {
    edges.push(
      createPipeEdge({
        id: makeUniqueId(`E_RISER_${i + 1}`, usedEdgeIds),
        group: "RISER",
        fromNode: riserChain[i],
        toNode: riserChain[i + 1],
        nominalIn: riserNominalIn,
        materialId,
      }),
    );
  }

  // 5. In gridded mode, tie any preserved STANDPIPE_OUTLET to R_BASE so validateConnectedGraphTopology passes
  if (layout === "gridded") {
    for (const eq of preservedEquipment) {
      if (eq.kind === "STANDPIPE_OUTLET") {
        edges.push(
          createPipeEdge({
            id: makeUniqueId(`E_SP_${sanitizeIdToken(eq.id)}`, usedEdgeIds),
            group: "RISER",
            fromNode: nodeById.get(eq.id)!,
            toNode: rBase,
            nominalIn: riserNominalIn,
            materialId,
          }),
        );
      }
    }
  }

  return {
    nodes,
    edges,
    headCount: nodes.filter((n) => n.kind === "SPRINKLER").length,
    edgeCount: edges.length,
  };
}

function isProtectedNodeKind(kind: GraphNode["kind"]): boolean {
  return (
    kind === "RISER_BASE" ||
    kind === "SUPPLY" ||
    kind === "RISER_TOP" ||
    kind === "PUMP_ROOM" ||
    kind === "CISTERN" ||
    kind === "STANDPIPE_OUTLET" ||
    kind === "HYDRANT"
  );
}

function collectReachableUndirected(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  rootId: string,
  removedIds: ReadonlySet<string>,
): Set<string> {
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    if (!removedIds.has(n.id)) {
      adj.set(n.id, []);
    }
  }
  for (const e of edges) {
    if (removedIds.has(e.fromNodeId) || removedIds.has(e.toNodeId)) continue;
    adj.get(e.fromNodeId)?.push(e.toNodeId);
    adj.get(e.toNodeId)?.push(e.fromNodeId);
  }

  const visited = new Set<string>();
  if (!adj.has(rootId)) return visited;
  visited.add(rootId);
  const queue = [rootId];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adj.get(curr) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }
  return visited;
}

function areEssentialNodesConnected(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  rootId: string,
  removedIds: ReadonlySet<string>,
  essentialIds: ReadonlySet<string>,
): boolean {
  const visited = collectReachableUndirected(nodes, edges, rootId, removedIds);
  for (const id of essentialIds) {
    if (!removedIds.has(id) && !visited.has(id)) {
      return false;
    }
  }
  return true;
}

function generateSingleZoneLayout(
  projectInput: ProjectInput,
  boundaries: readonly RoomPolygon[],
  existingNodes: readonly GraphNode[],
  existingEdges: readonly GraphEdge[],
  targetBoundaryId: string | undefined,
  zoneCadMetaById?: Record<string, ZoneCoverageMetaInput>,
): GenerateNfpa13AutoLayoutResult {
  const targetZone = targetBoundaryId ? boundaries.find((b) => b.id === targetBoundaryId) : undefined;

  if (!targetZone) {
    return {
      nodes: existingNodes.map((n) => ({ ...n })),
      edges: existingEdges.map((e) => ({ ...e })),
      headCount: existingNodes.filter((n) => n.kind === "SPRINKLER").length,
      edgeCount: existingEdges.length,
    };
  }

  const targetZFt = resolveZoneZFt(targetZone, zoneCadMetaById);
  const targetBandKey = resolveZoneElevationBandKey(targetZone, zoneCadMetaById);
  const layout = projectInput.layout;
  const materialId = projectInput.pipeMaterialId;
  const highFlowHazard = isHighFlowHazard(projectInput);
  const feedMainNominalIn = selectFeedMainNominalIn(materialId);

  // 1. Identify existing SPRINKLERs belonging to targetZone on its elevation plane
  const removedIds = new Set<string>();
  for (const node of existingNodes) {
    if (
      node.kind === "SPRINKLER" &&
      Math.abs(node.zFt - targetZFt) <= ELEVATION_BAND_TOLERANCE_FT &&
      isPointInPolygon2D({ xFt: node.xFt, yFt: node.yFt }, targetZone.verticesFt)
    ) {
      removedIds.add(node.id);
    }
  }

  // 2. Safely peel branch/cross-main JUNCTION nodes belonging exclusively to targetZone on its elevation plane
  const existingRoot =
    existingNodes.find((n) => n.id === "R_BASE" && (n.kind === "RISER_BASE" || n.kind === "SUPPLY")) ??
    existingNodes.find((n) => n.kind === "RISER_BASE") ??
    existingNodes.find((n) => n.kind === "SUPPLY");

  if (layout === "tree") {
    // In a Tree DAG, iteratively peel JUNCTIONs on targetZone's plane whose incoming edges
    // all originate from removedIds (so no preserved upstream zone is ever disconnected!).
    const inEdgesByNode = new Map<string, GraphEdge[]>();
    for (const n of existingNodes) {
      inEdgesByNode.set(n.id, []);
    }
    for (const e of existingEdges) {
      inEdgesByNode.get(e.toNodeId)?.push(e);
    }

    let changed = true;
    while (changed) {
      changed = false;
      for (const node of existingNodes) {
        if (removedIds.has(node.id)) continue;
        if (node.kind !== "JUNCTION" || isProtectedNodeKind(node.kind)) continue;
        if (Math.abs(node.zFt - targetZFt) > ELEVATION_BAND_TOLERANCE_FT) continue;

        const incoming = inEdgesByNode.get(node.id) ?? [];
        const allIncomingRemoved = incoming.length > 0 && incoming.every((e) => removedIds.has(e.fromNodeId));
        const deadInsideZone =
          incoming.length === 0 &&
          isPointInPolygon2D({ xFt: node.xFt, yFt: node.yFt }, targetZone.verticesFt);

        if (allIncomingRemoved || deadInsideZone) {
          removedIds.add(node.id);
          changed = true;
        }
      }
    }
  } else if (existingRoot) {
    // Gridded mode: remove same-plane JUNCTIONs belonging to targetZone while keeping all
    // preserved non-target hydraulic nodes connected to existingRoot, and prune any orphaned junctions.
    const adjByNode = new Map<string, string[]>();
    for (const n of existingNodes) adjByNode.set(n.id, []);
    for (const e of existingEdges) {
      adjByNode.get(e.fromNodeId)?.push(e.toNodeId);
      adjByNode.get(e.toNodeId)?.push(e.fromNodeId);
    }

    const candidateJunctionIds = new Set<string>();
    for (const n of existingNodes) {
      if (removedIds.has(n.id) || n.kind !== "JUNCTION" || isProtectedNodeKind(n.kind)) continue;
      if (Math.abs(n.zFt - targetZFt) > ELEVATION_BAND_TOLERANCE_FT) continue;
      const inTarget = isPointInPolygon2D({ xFt: n.xFt, yFt: n.yFt }, targetZone.verticesFt);
      const touchesRemovedHead = (adjByNode.get(n.id) ?? []).some((nb) => removedIds.has(nb));
      if (inTarget || touchesRemovedHead) {
        candidateJunctionIds.add(n.id);
      }
    }

    // Essential preserved nodes = all non-equipment nodes outside targetZone & candidate junctions
    const essentialIds = new Set<string>();
    for (const n of existingNodes) {
      if (removedIds.has(n.id) || candidateJunctionIds.has(n.id)) continue;
      if (n.kind === "PUMP_ROOM" || n.kind === "CISTERN") continue;
      essentialIds.add(n.id);
    }

    // Fast path: if removing all targetZone candidate junctions keeps all essential nodes connected, remove them all
    const removeAllTrial = new Set<string>([...removedIds, ...candidateJunctionIds]);
    if (
      areEssentialNodesConnected(existingNodes, existingEdges, existingRoot.id, removeAllTrial, essentialIds)
    ) {
      for (const id of candidateJunctionIds) {
        removedIds.add(id);
      }
    } else {
      // Bridge protection: remove only candidate junctions not required to keep essential nodes connected
      for (const id of candidateJunctionIds) {
        const trial = new Set(removedIds);
        trial.add(id);
        if (areEssentialNodesConnected(existingNodes, existingEdges, existingRoot.id, trial, essentialIds)) {
          removedIds.add(id);
        }
      }
    }

    // Prune any remaining same-plane JUNCTION nodes left unreachable from existingRoot
    const reachable = collectReachableUndirected(existingNodes, existingEdges, existingRoot.id, removedIds);
    for (const n of existingNodes) {
      if (
        !removedIds.has(n.id) &&
        n.kind === "JUNCTION" &&
        Math.abs(n.zFt - targetZFt) <= ELEVATION_BAND_TOLERANCE_FT &&
        !reachable.has(n.id)
      ) {
        removedIds.add(n.id);
      }
    }
  }

  // 3. Build preserved graph subset
  const keptNodes = existingNodes.filter((n) => !removedIds.has(n.id)).map((n) => ({ ...n }));
  const keptEdges = existingEdges
    .filter((e) => !removedIds.has(e.fromNodeId) && !removedIds.has(e.toNodeId))
    .map((e) => ({ ...e }));

  const usedNodeIds = new Set<string>(keptNodes.map((n) => n.id));
  const usedEdgeIds = new Set<string>(keptEdges.map((e) => e.id));
  const nodeById = new Map<string, GraphNode>(keptNodes.map((n) => [n.id, n]));

  // Ensure a valid R_BASE root exists
  let rBase = keptNodes.find((n) => n.kind === "RISER_BASE" || n.kind === "SUPPLY");
  if (!rBase) {
    rBase = findOrCreateRiserBase(existingNodes, boundaries);
    rBase.id = makeUniqueId(rBase.id, usedNodeIds);
    keptNodes.push(rBase);
    nodeById.set(rBase.id, rBase);
  }

  // 4. Generate new sprinkler heads & pipe network for targetZone, respecting preserved same-band heads
  const obstacleHeads: Point2DFt[] = keptNodes
    .filter((n) => n.kind === "SPRINKLER" && Math.abs(n.zFt - targetZFt) <= ELEVATION_BAND_TOLERANCE_FT)
    .map((n) => ({ xFt: n.xFt, yFt: n.yFt }));

  const plan = generateZoneSprinklerPoints(targetZone, projectInput, targetZFt, obstacleHeads);
  const zoneNet = buildZonePipeNetwork({
    plan,
    projectInput,
    rBase,
    usedNodeIds,
    usedEdgeIds,
  });

  const allNodes: GraphNode[] = [...keptNodes, ...zoneNet.nodes];
  const allEdges: GraphEdge[] = [...keptEdges, ...zoneNet.edges];
  for (const n of zoneNet.nodes) {
    nodeById.set(n.id, n);
  }

  // 5. Connect the new zone header to the nearest existing main junction or R_TOP / R_BASE
  // Identify preserved nodes already connected to rBase
  const connectedToRoot = new Set<string>([rBase.id]);
  if (layout === "tree") {
    const revAdj = new Map<string, string[]>();
    for (const n of keptNodes) revAdj.set(n.id, []);
    for (const e of keptEdges) {
      revAdj.get(e.toNodeId)?.push(e.fromNodeId);
    }
    const queue = [rBase.id];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const prev of revAdj.get(curr) ?? []) {
        if (!connectedToRoot.has(prev)) {
          connectedToRoot.add(prev);
          queue.push(prev);
        }
      }
    }
  } else {
    const undir = new Map<string, string[]>();
    for (const n of keptNodes) undir.set(n.id, []);
    for (const e of keptEdges) {
      undir.get(e.fromNodeId)?.push(e.toNodeId);
      undir.get(e.toNodeId)?.push(e.fromNodeId);
    }
    const queue = [rBase.id];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const nb of undir.get(curr) ?? []) {
        if (!connectedToRoot.has(nb)) {
          connectedToRoot.add(nb);
          queue.push(nb);
        }
      }
    }
  }

  const outletNode = nodeById.get(zoneNet.outletNodeId)!;
  const sameBandAnchors = keptNodes.filter(
    (n) =>
      connectedToRoot.has(n.id) &&
      (n.kind === "JUNCTION" || n.kind === "RISER_TOP") &&
      Math.abs(n.zFt - targetZFt) <= ELEVATION_BAND_TOLERANCE_FT,
  );

  let anchorNode: GraphNode | undefined;
  if (sameBandAnchors.length > 0) {
    anchorNode = sameBandAnchors.reduce((best, cand) =>
      dist3D(outletNode, cand) < dist3D(outletNode, best) ? cand : best,
    );
  } else {
    // No connected main/riser on this elevation plane: create a RISER_TOP tap above R_BASE
    const riserTap = {
      id: makeUniqueId(`R_TOP_Z${targetBandKey}`, usedNodeIds),
      kind: "RISER_TOP" as const,
      label: `Riser Tap (${targetBandKey} ft)`,
      xFt: rBase.xFt,
      yFt: rBase.yFt,
      zFt: targetZFt,
    };
    allNodes.push(riserTap);
    nodeById.set(riserTap.id, riserTap);
    const totalHeads = allNodes.filter((n) => n.kind === "SPRINKLER").length;
    allEdges.push(
      createPipeEdge({
        id: makeUniqueId(`E_RISER_${sanitizeIdToken(targetZone.id)}`, usedEdgeIds),
        group: "RISER",
        fromNode: riserTap,
        toNode: rBase,
        nominalIn: selectRiserNominalIn(totalHeads, highFlowHazard, materialId),
        materialId,
      }),
    );
    anchorNode = riserTap;
  }

  allEdges.push(
    createPipeEdge({
      id: makeUniqueId(`E_FM_${sanitizeIdToken(targetZone.id)}`, usedEdgeIds),
      group: "FEED_MAIN",
      fromNode: outletNode,
      toNode: anchorNode,
      nominalIn: feedMainNominalIn,
      materialId,
    }),
  );

  if (layout === "gridded" && zoneNet.branchCount <= 1) {
    const farTieNode = nodeById.get(zoneNet.farTieNodeId)!;
    if (farTieNode.id !== anchorNode.id) {
      allEdges.push(
        createPipeEdge({
          id: makeUniqueId(`E_LOOP_TIE_${sanitizeIdToken(targetZone.id)}`, usedEdgeIds),
          group: "FEED_MAIN",
          fromNode: farTieNode,
          toNode: anchorNode,
          nominalIn: feedMainNominalIn,
          materialId,
        }),
      );
    }
  }

  return {
    nodes: allNodes,
    edges: allEdges,
    headCount: allNodes.filter((n) => n.kind === "SPRINKLER").length,
    edgeCount: allEdges.length,
  };
}

/**
 * Pure NFPA 13 automatic sprinkler & pipe layout generator.
 * Produces solver-ready Tree DAG or Gridded pipe networks with zero spatial violations
 * across rectangular, concave L-shaped, and multi-elevation zone footprints.
 */
export function generateNfpa13AutoLayout(
  params: GenerateNfpa13AutoLayoutParams,
): GenerateNfpa13AutoLayoutResult {
  const { projectInput, zoneCadMetaById, mode, targetBoundaryId } = params;
  if (projectInput.network.kind !== "graph") {
    return { nodes: [], edges: [], headCount: 0, edgeCount: 0 };
  }

  const existingNodes = projectInput.network.nodes;
  const existingEdges = projectInput.network.edges;
  const boundaries = projectInput.network.boundaries ?? [];

  if (boundaries.length === 0) {
    return {
      nodes: existingNodes.map((n) => ({ ...n })),
      edges: existingEdges.map((e) => ({ ...e })),
      headCount: existingNodes.filter((n) => n.kind === "SPRINKLER").length,
      edgeCount: existingEdges.length,
    };
  }

  if (mode === "SINGLE_ZONE") {
    return generateSingleZoneLayout(
      projectInput,
      boundaries,
      existingNodes,
      existingEdges,
      targetBoundaryId,
      zoneCadMetaById,
    );
  }

  return generateAllZonesLayout(projectInput, boundaries, existingNodes, zoneCadMetaById);
}
