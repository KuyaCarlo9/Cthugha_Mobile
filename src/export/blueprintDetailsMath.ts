import { ftToM } from "../engine/units";
import type { CanvasEquipmentMarker, GraphNode, NominalPipeSize, RoomPolygon } from "../schema/afss.schema";

export interface Point2D {
  x: number;
  y: number;
}

export interface Bounds2D {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface DimensionSegment {
  id: string;
  axis: "X" | "Y";
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  extA1: Point2D;
  extA2: Point2D;
  extB1: Point2D;
  extB2: Point2D;
  label: string;
  isOverall: boolean;
}

export interface RoomDimensionLabel {
  roomId: string;
  widthFt: number;
  heightFt: number;
  widthLabel: string;
  heightLabel: string;
  summaryLabel: string;
  cx: number;
  cy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface BlueprintDimensionsResult {
  overall: DimensionSegment[];
  roomDims: RoomDimensionLabel[];
  bounds: Bounds2D | null;
}

export interface EquipmentCalloutItem {
  id: string;
  kind: string;
  code: string;
  anchorX: number;
  anchorY: number;
  boxX: number;
  boxY: number;
  line1: string;
  line2?: string;
}

const NOMINAL_MM_MAP: Record<string, number> = {
  "1": 25,
  "1-1/4": 32,
  "1-1/2": 40,
  "2": 50,
  "2-1/2": 65,
  "3": 80,
  "4": 100,
  "6": 150,
  "8": 200,
  "10": 250,
};

function round2(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const r = Math.round(v * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

function fmtLen(ft: number, unitSystem: "SI" | "US"): string {
  const safeFt = Number.isFinite(ft) ? Math.max(0, ft) : 0;
  return unitSystem === "SI" ? `${ftToM(safeFt).toFixed(2)} m` : `${safeFt.toFixed(1)} ft`;
}

/**
 * Formats a nominal pipe size for CAD blueprint labels.
 * - SI default (SVG): `Ø25mm`, `Ø32mm`, ..., `Ø250mm`
 * - SI pdfAscii (WinAnsi PDF 1.4): `DN25`, `DN32`, ..., `DN250`
 * - US: `1"`, `1-1/4"`, ...
 */
export function getNominalPipeDisplayLabel(
  nominalIn: NominalPipeSize | string,
  unitSystem: "SI" | "US",
  opts?: { pdfAscii?: boolean },
): string {
  const key = String(nominalIn).trim();
  if (unitSystem === "SI") {
    const mm = NOMINAL_MM_MAP[key];
    if (mm !== undefined) {
      return opts?.pdfAscii ? `DN${mm}` : `Ø${mm}mm`;
    }
    return opts?.pdfAscii ? `DN${key}` : `Ø${key}`;
  }
  return key.endsWith('"') ? key : `${key}"`;
}

/**
 * Computes exterior overall building X/Y dimension chains (offset outside the room bounding box)
 * plus per-room L x W dimension labels. Shared by both SVG preview and PDF 1.4 vector export.
 */
export function computeBlueprintDimensions(
  rooms: readonly RoomPolygon[],
  unitSystem: "SI" | "US",
): BlueprintDimensionsResult {
  const validRooms = rooms.filter((r) => r.verticesFt.length >= 2);
  if (validRooms.length === 0) {
    return { overall: [], roomDims: [], bounds: null };
  }

  let bMinX = Number.POSITIVE_INFINITY;
  let bMinY = Number.POSITIVE_INFINITY;
  let bMaxX = Number.NEGATIVE_INFINITY;
  let bMaxY = Number.NEGATIVE_INFINITY;

  const roomDims: RoomDimensionLabel[] = [];

  for (const room of validRooms) {
    let rMinX = Number.POSITIVE_INFINITY;
    let rMinY = Number.POSITIVE_INFINITY;
    let rMaxX = Number.NEGATIVE_INFINITY;
    let rMaxY = Number.NEGATIVE_INFINITY;

    for (const v of room.verticesFt) {
      if (!Number.isFinite(v.xFt) || !Number.isFinite(v.yFt)) continue;
      if (v.xFt < rMinX) rMinX = v.xFt;
      if (v.xFt > rMaxX) rMaxX = v.xFt;
      if (v.yFt < rMinY) rMinY = v.yFt;
      if (v.yFt > rMaxY) rMaxY = v.yFt;
    }

    if (
      !Number.isFinite(rMinX) ||
      !Number.isFinite(rMaxX) ||
      !Number.isFinite(rMinY) ||
      !Number.isFinite(rMaxY)
    ) {
      continue;
    }

    bMinX = Math.min(bMinX, rMinX);
    bMaxX = Math.max(bMaxX, rMaxX);
    bMinY = Math.min(bMinY, rMinY);
    bMaxY = Math.max(bMaxY, rMaxY);

    const widthFt = Math.max(0, rMaxX - rMinX);
    const heightFt = Math.max(0, rMaxY - rMinY);
    const widthLabel = fmtLen(widthFt, unitSystem);
    const heightLabel = fmtLen(heightFt, unitSystem);

    roomDims.push({
      roomId: room.id,
      widthFt: round2(widthFt),
      heightFt: round2(heightFt),
      widthLabel,
      heightLabel,
      summaryLabel: `${widthLabel} x ${heightLabel}`,
      cx: round2((rMinX + rMaxX) / 2),
      cy: round2((rMinY + rMaxY) / 2),
      minX: round2(rMinX),
      minY: round2(rMinY),
      maxX: round2(rMaxX),
      maxY: round2(rMaxY),
    });
  }

  if (
    !Number.isFinite(bMinX) ||
    !Number.isFinite(bMaxX) ||
    !Number.isFinite(bMinY) ||
    !Number.isFinite(bMaxY)
  ) {
    return { overall: [], roomDims: [], bounds: null };
  }

  const spanX = Math.max(10, bMaxX - bMinX);
  const spanY = Math.max(10, bMaxY - bMinY);
  const offset = round2(Math.max(4.5, Math.min(10, Math.max(spanX, spanY) * 0.085)));
  const extGap = round2(Math.max(0.8, offset * 0.16));
  const extOvershoot = round2(Math.max(1.0, offset * 0.22));

  const overall: DimensionSegment[] = [];

  if (bMaxX - bMinX > 0.1) {
    const dimY = round2(bMaxY + offset);
    overall.push({
      id: "dim-overall-x",
      axis: "X",
      x1: round2(bMinX),
      y1: dimY,
      x2: round2(bMaxX),
      y2: dimY,
      extA1: { x: round2(bMinX), y: round2(bMaxY + extGap) },
      extA2: { x: round2(bMinX), y: round2(dimY + extOvershoot) },
      extB1: { x: round2(bMaxX), y: round2(bMaxY + extGap) },
      extB2: { x: round2(bMaxX), y: round2(dimY + extOvershoot) },
      label: fmtLen(bMaxX - bMinX, unitSystem),
      isOverall: true,
    });
  }

  if (bMaxY - bMinY > 0.1) {
    const dimX = round2(bMinX - offset);
    overall.push({
      id: "dim-overall-y",
      axis: "Y",
      x1: dimX,
      y1: round2(bMinY),
      x2: dimX,
      y2: round2(bMaxY),
      extA1: { x: round2(bMinX - extGap), y: round2(bMinY) },
      extA2: { x: round2(dimX - extOvershoot), y: round2(bMinY) },
      extB1: { x: round2(bMinX - extGap), y: round2(bMaxY) },
      extB2: { x: round2(dimX - extOvershoot), y: round2(bMaxY) },
      label: fmtLen(bMaxY - bMinY, unitSystem),
      isOverall: true,
    });
  }

  return {
    overall,
    roomDims,
    bounds: {
      minX: round2(bMinX),
      minY: round2(bMinY),
      maxX: round2(bMaxX),
      maxY: round2(bMaxY),
    },
  };
}

interface RawCalloutTarget {
  id: string;
  kind: string;
  code: string;
  anchorX: number;
  anchorY: number;
  line1: string;
  line2?: string;
}

const NODE_CALLOUT_META: Record<string, { code: string; line1: string; line2?: string }> = {
  PUMP_ROOM: { code: "PUMP", line1: "FIRE PUMP RM", line2: "Main + Jockey" },
  CISTERN: { code: "CISTERN", line1: "WATER CISTERN", line2: "NFPA 22 Tank" },
  STANDPIPE_OUTLET: { code: "FHC", line1: "FHC / STANDPIPE", line2: '2-1/2" + 1-1/2"' },
  RISER_BASE: { code: "RISER", line1: "RISER BASE", line2: "Wet Main Stack" },
  RISER_TOP: { code: "RISER", line1: "RISER TOP", line2: "Floor Takeoff" },
};

const MARKER_CALLOUT_META: Record<string, { code: string; line1: string; line2?: string }> = {
  FDC_SIAMESE: { code: "FDC", line1: "2-WAY FDC", line2: '2x2-1/2" NST' },
  FCV_ASSEMBLY: { code: "FCV", line1: "FCV ASSEMBLY", line2: "OS&Y / Flow Sw" },
  TEST_DRAIN: { code: "ITV", line1: "TEST & DRAIN", line2: '1" K-5.6 Orifice' },
};

type CalloutSide = "LEFT" | "RIGHT" | "TOP" | "BOTTOM";

function spreadPositions(items: Array<{ idx: number; coord: number }>, minGap: number): Map<number, number> {
  const sorted = [...items].sort((a, b) => a.coord - b.coord || a.idx - b.idx);
  const result = new Map<number, number>();
  let last = Number.NEGATIVE_INFINITY;
  for (const item of sorted) {
    const placed = Math.max(item.coord, last + minGap);
    result.set(item.idx, placed);
    last = placed;
  }
  return result;
}

/**
 * Generates crisp, non-overlapping leader-line callout positions distributed cleanly
 * around the perimeter outside the building room footprint when possible.
 */
export function computeEquipmentCallouts(
  nodes: readonly GraphNode[],
  markers: readonly CanvasEquipmentMarker[],
  bounds: Bounds2D,
): EquipmentCalloutItem[] {
  const rawTargets: RawCalloutTarget[] = [];
  const seenIds = new Set<string>();

  for (const node of nodes) {
    const meta = NODE_CALLOUT_META[node.kind];
    if (!meta || !Number.isFinite(node.xFt) || !Number.isFinite(node.yFt)) continue;
    if (seenIds.has(node.id)) continue;
    seenIds.add(node.id);
    rawTargets.push({
      id: node.id,
      kind: node.kind,
      code: meta.code,
      anchorX: node.xFt,
      anchorY: node.yFt,
      line1: meta.line1,
      line2: meta.line2,
    });
  }

  for (const marker of markers) {
    const meta = MARKER_CALLOUT_META[marker.kind];
    if (!meta || !Number.isFinite(marker.xFt) || !Number.isFinite(marker.yFt)) continue;
    if (seenIds.has(marker.id)) continue;
    seenIds.add(marker.id);
    rawTargets.push({
      id: marker.id,
      kind: marker.kind,
      code: meta.code,
      anchorX: marker.xFt,
      anchorY: marker.yFt,
      line1: meta.line1,
      line2: marker.nominalIn ? `${marker.nominalIn}" ${meta.line2 ?? ""}`.trim() : meta.line2,
    });
  }

  // Deduplicate overlapping identical callouts (e.g. stacked floor risers/ITVs in All Floors view)
  const grouped = new Map<string, { target: RawCalloutTarget; count: number }>();
  for (const t of rawTargets) {
    const key = `${t.kind}:${Math.round(t.anchorX)}:${Math.round(t.anchorY)}`;
    const existing = grouped.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      grouped.set(key, { target: t, count: 1 });
    }
  }
  const targets: RawCalloutTarget[] = Array.from(grouped.values()).map(({ target, count }) =>
    count > 1 ? { ...target, line1: `${target.line1} (x${count})` } : target,
  );

  if (targets.length === 0) return [];

  const minX = Number.isFinite(bounds.minX) ? bounds.minX : 0;
  const maxX = Number.isFinite(bounds.maxX) ? bounds.maxX : 40;
  const minY = Number.isFinite(bounds.minY) ? bounds.minY : 0;
  const maxY = Number.isFinite(bounds.maxY) ? bounds.maxY : 30;
  const spanX = Math.max(12, maxX - minX);
  const spanY = Math.max(12, maxY - minY);
  const outOffset = Math.max(6.5, Math.min(13, Math.max(spanX, spanY) * 0.14));
  const minGapY = Math.max(5.5, spanY * 0.18);
  const minGapX = Math.max(12.5, spanX * 0.34);

  const sideGroups: Record<CalloutSide, Array<{ idx: number; coord: number }>> = {
    LEFT: [],
    RIGHT: [],
    TOP: [],
    BOTTOM: [],
  };

  targets.forEach((t, idx) => {
    const dLeft = Math.abs(t.anchorX - minX);
    const dRight = Math.abs(maxX - t.anchorX);
    const dTop = Math.abs(t.anchorY - minY);
    const dBottom = Math.abs(maxY - t.anchorY);
    const best = Math.min(dLeft, dRight, dTop, dBottom);

    // Avoid crowding the top-right North Arrow quadrant
    if (best === dTop && t.anchorX > maxX - spanX * 0.35) sideGroups.RIGHT.push({ idx, coord: t.anchorY });
    else if (best === dLeft) sideGroups.LEFT.push({ idx, coord: t.anchorY });
    else if (best === dRight) sideGroups.RIGHT.push({ idx, coord: t.anchorY });
    else if (best === dTop) sideGroups.TOP.push({ idx, coord: t.anchorX });
    else sideGroups.BOTTOM.push({ idx, coord: t.anchorX });
  });

  const leftY = spreadPositions(sideGroups.LEFT, minGapY);
  const rightY = spreadPositions(sideGroups.RIGHT, minGapY);
  const topX = spreadPositions(sideGroups.TOP, minGapX);
  const bottomX = spreadPositions(sideGroups.BOTTOM, minGapX);

  return targets.map((t, idx) => {
    let boxX = t.anchorX;
    let boxY = t.anchorY;
    if (leftY.has(idx)) {
      boxX = minX - outOffset - 3.5;
      boxY = leftY.get(idx)!;
    } else if (rightY.has(idx)) {
      boxX = maxX + outOffset;
      boxY = rightY.get(idx)!;
    } else if (topX.has(idx)) {
      // Keep top callout labels safely left of the North Arrow corner
      boxX = Math.min(maxX - spanX * 0.25, topX.get(idx)!);
      boxY = minY - outOffset;
    } else if (bottomX.has(idx)) {
      boxX = bottomX.get(idx)!;
      boxY = maxY + outOffset + 2.5;
    }

    return {
      id: t.id,
      kind: t.kind,
      code: t.code,
      anchorX: round2(t.anchorX),
      anchorY: round2(t.anchorY),
      boxX: round2(boxX),
      boxY: round2(boxY),
      line1: t.line1,
      ...(t.line2 ? { line2: t.line2 } : {}),
    };
  });
}
