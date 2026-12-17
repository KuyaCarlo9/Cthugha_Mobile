export interface ViewBoxRect {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

export interface Point2DFt {
  xFt: number;
  yFt: number;
}

export type AngleSnapMode = "DEG_90" | "DEG_45" | "DEG_15" | "FREE";

export interface SnappedPointResult {
  rawWorld: Point2DFt;
  snappedWorld: Point2DFt;
  snapKind: "ALT_FREE" | "VERTEX" | "POLAR" | "GRID" | "FREE";
  isOffsetFromRaw: boolean;
  distanceFt: number;
  angleDeg: number;
}

function roundToPrecision(val: number, scale: number): number {
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round(val * scale) / scale;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function normalizeAngleDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let norm = deg % 360;
  if (norm < 0) norm += 360;
  if (norm >= 360) norm -= 360;
  return Object.is(norm, -0) ? 0 : norm;
}

function readValidScreenCtm(
  svgEl: SVGSVGElement | null,
): { a: number; b: number; c: number; d: number; e: number; f: number; det: number } | null {
  if (!svgEl || typeof svgEl.getScreenCTM !== "function") {
    return null;
  }
  const ctm = svgEl.getScreenCTM();
  if (!ctm) {
    return null;
  }
  const { a, b, c, d, e, f } = ctm;
  if (
    !Number.isFinite(a) ||
    !Number.isFinite(b) ||
    !Number.isFinite(c) ||
    !Number.isFinite(d) ||
    !Number.isFinite(e) ||
    !Number.isFinite(f)
  ) {
    return null;
  }
  const det = a * d - b * c;
  if (!Number.isFinite(det) || Math.abs(det) <= 1e-9) {
    return null;
  }
  return { a, b, c, d, e, f, det };
}

function computeMeetViewportMetrics(
  rect: DOMRect,
  viewBox: ViewBoxRect,
): { scale: number; offsetX: number; offsetY: number } | null {
  if (
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0 ||
    !Number.isFinite(viewBox.width) ||
    !Number.isFinite(viewBox.height) ||
    viewBox.width <= 0 ||
    viewBox.height <= 0
  ) {
    return null;
  }
  const scale = Math.min(rect.width / viewBox.width, rect.height / viewBox.height);
  if (!Number.isFinite(scale) || scale <= 0) {
    return null;
  }
  const offsetX = (rect.width - viewBox.width * scale) / 2;
  const offsetY = (rect.height - viewBox.height * scale) / 2;
  return { scale, offsetX, offsetY };
}

/**
 * Converts browser client coordinates (px) to SVG user-space world coordinates (ft).
 * Prefers the live SVG `getScreenCTM()` affine inverse and falls back to exact
 * W3C `preserveAspectRatio="xMidYMid meet"` math when `getScreenCTM()` is unavailable (e.g. jsdom).
 */
export function clientToSvgWorld(
  svgEl: SVGSVGElement | null,
  clientX: number,
  clientY: number,
  viewBox: ViewBoxRect,
): Point2DFt {
  if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) {
    return {
      xFt: viewBox.minX + viewBox.width / 2,
      yFt: viewBox.minY + viewBox.height / 2,
    };
  }
  const ctm = readValidScreenCtm(svgEl);
  if (ctm) {
    const { a, b, c, d, e, f, det } = ctm;
    const invA = d / det;
    const invB = -b / det;
    const invC = -c / det;
    const invD = a / det;
    const invE = (c * f - d * e) / det;
    const invF = (b * e - a * f) / det;
    return {
      xFt: invA * clientX + invC * clientY + invE,
      yFt: invB * clientX + invD * clientY + invF,
    };
  }

  if (svgEl && typeof svgEl.getBoundingClientRect === "function") {
    const rect = svgEl.getBoundingClientRect();
    const metrics = computeMeetViewportMetrics(rect, viewBox);
    if (metrics) {
      return {
        xFt: viewBox.minX + (clientX - rect.left - metrics.offsetX) / metrics.scale,
        yFt: viewBox.minY + (clientY - rect.top - metrics.offsetY) / metrics.scale,
      };
    }
  }

  return {
    xFt: viewBox.minX + viewBox.width / 2,
    yFt: viewBox.minY + viewBox.height / 2,
  };
}

/**
 * Converts SVG user-space world coordinates (ft) to browser client coordinates (px).
 */
export function worldToSvgClient(
  svgEl: SVGSVGElement | null,
  world: Point2DFt,
  viewBox: ViewBoxRect,
): { clientX: number; clientY: number } {
  const ctm = readValidScreenCtm(svgEl);
  if (ctm) {
    return {
      clientX: ctm.a * world.xFt + ctm.c * world.yFt + ctm.e,
      clientY: ctm.b * world.xFt + ctm.d * world.yFt + ctm.f,
    };
  }

  if (svgEl && typeof svgEl.getBoundingClientRect === "function") {
    const rect = svgEl.getBoundingClientRect();
    const metrics = computeMeetViewportMetrics(rect, viewBox);
    if (metrics) {
      return {
        clientX: rect.left + metrics.offsetX + (world.xFt - viewBox.minX) * metrics.scale,
        clientY: rect.top + metrics.offsetY + (world.yFt - viewBox.minY) * metrics.scale,
      };
    }
  }

  return { clientX: 0, clientY: 0 };
}

/**
 * Converts a screen-space pixel delta to a world-space delta (ft).
 */
export function clientDeltaToWorldDelta(
  svgEl: SVGSVGElement | null,
  dxPx: number,
  dyPx: number,
  viewBox: ViewBoxRect,
): { dxFt: number; dyFt: number } {
  const ctm = readValidScreenCtm(svgEl);
  if (ctm) {
    const { a, b, c, d, det } = ctm;
    const invA = d / det;
    const invB = -b / det;
    const invC = -c / det;
    const invD = a / det;
    return {
      dxFt: invA * dxPx + invC * dyPx,
      dyFt: invB * dxPx + invD * dyPx,
    };
  }

  if (svgEl && typeof svgEl.getBoundingClientRect === "function") {
    const rect = svgEl.getBoundingClientRect();
    const metrics = computeMeetViewportMetrics(rect, viewBox);
    if (metrics) {
      return {
        dxFt: dxPx / metrics.scale,
        dyFt: dyPx / metrics.scale,
      };
    }
  }

  return { dxFt: 0, dyFt: 0 };
}

/**
 * Expands the shorter world axis symmetrically around `baseViewBox` center so the
 * returned viewBox matches `containerWidthPx / containerHeightPx` without shrinking `baseViewBox`.
 */
export function syncViewBoxToContainerAspect(
  baseViewBox: ViewBoxRect,
  containerWidthPx: number,
  containerHeightPx: number,
): ViewBoxRect {
  if (
    !Number.isFinite(containerWidthPx) ||
    !Number.isFinite(containerHeightPx) ||
    containerWidthPx <= 0 ||
    containerHeightPx <= 0 ||
    !Number.isFinite(baseViewBox.width) ||
    !Number.isFinite(baseViewBox.height) ||
    baseViewBox.width <= 0 ||
    baseViewBox.height <= 0
  ) {
    return { ...baseViewBox };
  }

  const containerAspect = containerWidthPx / containerHeightPx;
  const viewAspect = baseViewBox.width / baseViewBox.height;
  const centerX = baseViewBox.minX + baseViewBox.width / 2;
  const centerY = baseViewBox.minY + baseViewBox.height / 2;

  let nextWidth = baseViewBox.width;
  let nextHeight = baseViewBox.height;

  if (containerAspect > viewAspect) {
    nextWidth = baseViewBox.height * containerAspect;
  } else if (containerAspect < viewAspect) {
    nextHeight = baseViewBox.width / containerAspect;
  }

  return {
    minX: centerX - nextWidth / 2,
    minY: centerY - nextHeight / 2,
    width: nextWidth,
    height: nextHeight,
  };
}

/**
 * Zooms a viewBox around `cursorWorld` so the world point stays pinned under the cursor.
 */
export function zoomViewBoxAtCursor(
  currentViewBox: ViewBoxRect,
  cursorWorld: Point2DFt,
  zoomFactor: number,
  minWidthFt = 8,
  maxWidthFt = 1200,
): ViewBoxRect {
  if (
    !Number.isFinite(currentViewBox.width) ||
    !Number.isFinite(currentViewBox.height) ||
    currentViewBox.width <= 0 ||
    currentViewBox.height <= 0 ||
    !Number.isFinite(zoomFactor) ||
    zoomFactor <= 0
  ) {
    return { ...currentViewBox };
  }

  const nextWidth = Math.max(minWidthFt, Math.min(maxWidthFt, currentViewBox.width * zoomFactor));
  const ratio = nextWidth / currentViewBox.width;
  const nextHeight = currentViewBox.height * ratio;

  const relX = (cursorWorld.xFt - currentViewBox.minX) / currentViewBox.width;
  const relY = (cursorWorld.yFt - currentViewBox.minY) / currentViewBox.height;

  return {
    minX: cursorWorld.xFt - relX * nextWidth,
    minY: cursorWorld.yFt - relY * nextHeight,
    width: nextWidth,
    height: nextHeight,
  };
}

/**
 * Resolves pointer snapping in priority order:
 * 1) Alt free-snap bypass (`ALT_FREE`)
 * 2) Magnetic vertex snap within `vertexSnapRadiusFt` (`VERTEX`)
 * 3) Polar angle + optional radial step snap relative to `anchorWorld` (`POLAR`)
 * 4) Cartesian grid snap (`GRID`) or free (`FREE`) when `snapStepFt <= 0`
 */
export function resolveSnappedPoint(params: {
  rawWorld: Point2DFt;
  anchorWorld?: Point2DFt | null;
  snapStepFt: number;
  angleSnapMode?: AngleSnapMode;
  altKeyPressed?: boolean;
  snapVertices?: Point2DFt[];
  vertexSnapRadiusFt?: number;
}): SnappedPointResult {
  const {
    rawWorld,
    anchorWorld,
    snapStepFt,
    angleSnapMode,
    altKeyPressed,
    snapVertices,
    vertexSnapRadiusFt,
  } = params;
  const origin = anchorWorld ?? { xFt: 0, yFt: 0 };

  const computePolarMetrics = (pt: Point2DFt): { distanceFt: number; angleDeg: number } => {
    const dx = pt.xFt - origin.xFt;
    const dy = pt.yFt - origin.yFt;
    const distanceFt = Math.hypot(dx, dy);
    const angleDeg = distanceFt <= 1e-12 ? 0 : normalizeAngleDeg((Math.atan2(dy, dx) * 180) / Math.PI);
    return { distanceFt, angleDeg };
  };

  if (altKeyPressed) {
    const snappedWorld: Point2DFt = {
      xFt: roundToPrecision(rawWorld.xFt, 1000),
      yFt: roundToPrecision(rawWorld.yFt, 1000),
    };
    const { distanceFt, angleDeg } = computePolarMetrics(snappedWorld);
    return {
      rawWorld,
      snappedWorld,
      snapKind: "ALT_FREE",
      isOffsetFromRaw: false,
      distanceFt,
      angleDeg,
    };
  }

  const radiusFt = vertexSnapRadiusFt ?? 0.75;
  if (snapVertices && snapVertices.length > 0 && radiusFt > 0) {
    let bestVertex: Point2DFt | null = null;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const v of snapVertices) {
      if (!Number.isFinite(v.xFt) || !Number.isFinite(v.yFt)) continue;
      const d = Math.hypot(v.xFt - rawWorld.xFt, v.yFt - rawWorld.yFt);
      if (d <= radiusFt && d < bestDist) {
        bestDist = d;
        bestVertex = v;
      }
    }
    if (bestVertex) {
      const snappedWorld: Point2DFt = { xFt: bestVertex.xFt, yFt: bestVertex.yFt };
      const { distanceFt, angleDeg } = computePolarMetrics(snappedWorld);
      return {
        rawWorld,
        snappedWorld,
        snapKind: "VERTEX",
        isOffsetFromRaw: Math.hypot(snappedWorld.xFt - rawWorld.xFt, snappedWorld.yFt - rawWorld.yFt) > 1e-6,
        distanceFt,
        angleDeg,
      };
    }
  }

  if (
    anchorWorld &&
    (angleSnapMode === "DEG_90" || angleSnapMode === "DEG_45" || angleSnapMode === "DEG_15")
  ) {
    const dx = rawWorld.xFt - anchorWorld.xFt;
    const dy = rawWorld.yFt - anchorWorld.yFt;
    const rawDist = Math.hypot(dx, dy);
    if (rawDist <= 1e-9) {
      const snappedWorld: Point2DFt = { xFt: anchorWorld.xFt, yFt: anchorWorld.yFt };
      return {
        rawWorld,
        snappedWorld,
        snapKind: "POLAR",
        isOffsetFromRaw: Math.hypot(snappedWorld.xFt - rawWorld.xFt, snappedWorld.yFt - rawWorld.yFt) > 1e-6,
        distanceFt: 0,
        angleDeg: 0,
      };
    }

    const incDeg = angleSnapMode === "DEG_90" ? 90 : angleSnapMode === "DEG_45" ? 45 : 15;
    const rawAngleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
    const snappedAngleDeg = Math.round(rawAngleDeg / incDeg) * incDeg;
    const snappedDist = snapStepFt > 0 ? Math.round(rawDist / snapStepFt) * snapStepFt : rawDist;
    const rad = (snappedAngleDeg * Math.PI) / 180;
    const snappedWorld: Point2DFt = {
      xFt: roundToPrecision(anchorWorld.xFt + Math.cos(rad) * snappedDist, 1_000_000),
      yFt: roundToPrecision(anchorWorld.yFt + Math.sin(rad) * snappedDist, 1_000_000),
    };
    const { distanceFt, angleDeg } = computePolarMetrics(snappedWorld);
    return {
      rawWorld,
      snappedWorld,
      snapKind: "POLAR",
      isOffsetFromRaw: Math.hypot(snappedWorld.xFt - rawWorld.xFt, snappedWorld.yFt - rawWorld.yFt) > 1e-6,
      distanceFt,
      angleDeg,
    };
  }

  if (snapStepFt > 0) {
    const snappedWorld: Point2DFt = {
      xFt: roundToPrecision(Math.round(rawWorld.xFt / snapStepFt) * snapStepFt, 1_000_000),
      yFt: roundToPrecision(Math.round(rawWorld.yFt / snapStepFt) * snapStepFt, 1_000_000),
    };
    const { distanceFt, angleDeg } = computePolarMetrics(snappedWorld);
    return {
      rawWorld,
      snappedWorld,
      snapKind: "GRID",
      isOffsetFromRaw: Math.hypot(snappedWorld.xFt - rawWorld.xFt, snappedWorld.yFt - rawWorld.yFt) > 1e-6,
      distanceFt,
      angleDeg,
    };
  }

  const snappedWorld: Point2DFt = {
    xFt: roundToPrecision(rawWorld.xFt, 1000),
    yFt: roundToPrecision(rawWorld.yFt, 1000),
  };
  const { distanceFt, angleDeg } = computePolarMetrics(snappedWorld);
  return {
    rawWorld,
    snappedWorld,
    snapKind: "FREE",
    isOffsetFromRaw: Math.hypot(snappedWorld.xFt - rawWorld.xFt, snappedWorld.yFt - rawWorld.yFt) > 1e-6,
    distanceFt,
    angleDeg,
  };
}

export function computePolygonSignedAreaFt2(vertices: Point2DFt[]): number {
  if (vertices.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    sum += a.xFt * b.yFt - b.xFt * a.yFt;
  }
  return sum * 0.5;
}

export function computePolygonAreaFt2(vertices: Point2DFt[]): number {
  return Math.abs(computePolygonSignedAreaFt2(vertices));
}

export function computePolygonCentroid(vertices: Point2DFt[]): Point2DFt {
  if (vertices.length === 0) {
    return { xFt: 0, yFt: 0 };
  }
  if (vertices.length < 3) {
    const avgX = vertices.reduce((acc, v) => acc + v.xFt, 0) / vertices.length;
    const avgY = vertices.reduce((acc, v) => acc + v.yFt, 0) / vertices.length;
    return { xFt: avgX, yFt: avgY };
  }
  const signedArea = computePolygonSignedAreaFt2(vertices);
  if (Math.abs(signedArea) <= 1e-9) {
    const avgX = vertices.reduce((acc, v) => acc + v.xFt, 0) / vertices.length;
    const avgY = vertices.reduce((acc, v) => acc + v.yFt, 0) / vertices.length;
    return { xFt: avgX, yFt: avgY };
  }
  let cxSum = 0;
  let cySum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % vertices.length];
    const cross = a.xFt * b.yFt - b.xFt * a.yFt;
    cxSum += (a.xFt + b.xFt) * cross;
    cySum += (a.yFt + b.yFt) * cross;
  }
  const factor = 1 / (6 * signedArea);
  return {
    xFt: cxSum * factor,
    yFt: cySum * factor,
  };
}

export function computePolygonBounds(vertices: Point2DFt[]): {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  width: number;
  height: number;
} {
  if (vertices.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0 };
  }
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const v of vertices) {
    if (v.xFt < minX) minX = v.xFt;
    if (v.yFt < minY) minY = v.yFt;
    if (v.xFt > maxX) maxX = v.xFt;
    if (v.yFt > maxY) maxY = v.yFt;
  }
  return {
    minX,
    minY,
    maxX,
    maxY,
    width: maxX - minX,
    height: maxY - minY,
  };
}

export function translatePolygonVertices(vertices: Point2DFt[], dxFt: number, dyFt: number): Point2DFt[] {
  return vertices.map((v) => ({
    xFt: v.xFt + dxFt,
    yFt: v.yFt + dyFt,
  }));
}

export function rotatePolygonVertices(
  vertices: Point2DFt[],
  deltaDeg: number,
  pivot?: Point2DFt,
): Point2DFt[] {
  if (vertices.length === 0) return [];
  const center = pivot ?? computePolygonCentroid(vertices);
  const rad = (deltaDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return vertices.map((v) => {
    const dx = v.xFt - center.xFt;
    const dy = v.yFt - center.yFt;
    return {
      xFt: center.xFt + dx * cos - dy * sin,
      yFt: center.yFt + dx * sin + dy * cos,
    };
  });
}

export function pointToSegmentDistance2DFt(pt: Point2DFt, a: Point2DFt, b: Point2DFt): number {
  const vx = b.xFt - a.xFt;
  const vy = b.yFt - a.yFt;
  const lenSq = vx * vx + vy * vy;
  if (lenSq <= 1e-12) {
    return Math.hypot(pt.xFt - a.xFt, pt.yFt - a.yFt);
  }
  const t = Math.max(0, Math.min(1, ((pt.xFt - a.xFt) * vx + (pt.yFt - a.yFt) * vy) / lenSq));
  return Math.hypot(pt.xFt - (a.xFt + t * vx), pt.yFt - (a.yFt + t * vy));
}

function minDistanceToPolygonBoundary(pt: Point2DFt, vertices: Point2DFt[]): number {
  if (vertices.length < 2) return Number.POSITIVE_INFINITY;
  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < vertices.length; i++) {
    const d = pointToSegmentDistance2DFt(pt, vertices[i], vertices[(i + 1) % vertices.length]);
    if (d < minDist) {
      minDist = d;
    }
  }
  return minDist;
}

function rayCastInside(pt: Point2DFt, vertices: Point2DFt[]): boolean {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].xFt;
    const yi = vertices[i].yFt;
    const xj = vertices[j].xFt;
    const yj = vertices[j].yFt;
    const denom = yj - yi === 0 ? 1e-12 : yj - yi;
    const intersect = yi > pt.yFt !== yj > pt.yFt && pt.xFt < ((xj - xi) * (pt.yFt - yi)) / denom + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

export function isPointInPolygon2D(pt: Point2DFt, vertices: Point2DFt[]): boolean {
  if (vertices.length < 3) return false;
  if (minDistanceToPolygonBoundary(pt, vertices) <= 1e-6) {
    return true;
  }
  return rayCastInside(pt, vertices);
}

function isPointStrictlyInPolygon2D(pt: Point2DFt, vertices: Point2DFt[], eps = 1e-6): boolean {
  if (vertices.length < 3) return false;
  if (minDistanceToPolygonBoundary(pt, vertices) <= eps) {
    return false;
  }
  return rayCastInside(pt, vertices);
}

function orient2D(a: Point2DFt, b: Point2DFt, c: Point2DFt): number {
  return (b.xFt - a.xFt) * (c.yFt - a.yFt) - (b.yFt - a.yFt) * (c.xFt - a.xFt);
}

function segmentsProperlyCross(a1: Point2DFt, a2: Point2DFt, b1: Point2DFt, b2: Point2DFt): boolean {
  const lenA = Math.hypot(a2.xFt - a1.xFt, a2.yFt - a1.yFt);
  const lenB = Math.hypot(b2.xFt - b1.xFt, b2.yFt - b1.yFt);
  if (lenA <= 1e-9 || lenB <= 1e-9) return false;
  const epsA = lenA * 1e-8;
  const epsB = lenB * 1e-8;
  const o1 = orient2D(a1, a2, b1);
  const o2 = orient2D(a1, a2, b2);
  const o3 = orient2D(b1, b2, a1);
  const o4 = orient2D(b1, b2, a2);
  return (
    ((o1 > epsA && o2 < -epsA) || (o1 < -epsA && o2 > epsA)) &&
    ((o3 > epsB && o4 < -epsB) || (o3 < -epsB && o4 > epsB))
  );
}

function segmentsIntersectOrTouch(a1: Point2DFt, a2: Point2DFt, b1: Point2DFt, b2: Point2DFt): boolean {
  if (segmentsProperlyCross(a1, a2, b1, b2)) return true;
  return (
    pointToSegmentDistance2DFt(a1, b1, b2) <= 1e-7 ||
    pointToSegmentDistance2DFt(a2, b1, b2) <= 1e-7 ||
    pointToSegmentDistance2DFt(b1, a1, a2) <= 1e-7 ||
    pointToSegmentDistance2DFt(b2, a1, a2) <= 1e-7
  );
}

function sampleInteriorWitnessPoints(poly: Point2DFt[]): Point2DFt[] {
  const witnesses: Point2DFt[] = [];
  const centroid = computePolygonCentroid(poly);
  if (isPointStrictlyInPolygon2D(centroid, poly, 1e-7)) {
    witnesses.push(centroid);
  }
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const dx = b.xFt - a.xFt;
    const dy = b.yFt - a.yFt;
    const len = Math.hypot(dx, dy);
    if (len <= 1e-9) continue;
    const midX = (a.xFt + b.xFt) * 0.5;
    const midY = (a.yFt + b.yFt) * 0.5;
    const nx = -dy / len;
    const ny = dx / len;
    const nudge = Math.min(1e-4, len * 0.01);
    const p1 = { xFt: midX + nx * nudge, yFt: midY + ny * nudge };
    const p2 = { xFt: midX - nx * nudge, yFt: midY - ny * nudge };
    if (isPointStrictlyInPolygon2D(p1, poly, 1e-7)) witnesses.push(p1);
    if (isPointStrictlyInPolygon2D(p2, poly, 1e-7)) witnesses.push(p2);
  }
  return witnesses;
}

/**
 * Strict interior polygon overlap test.
 * Returns `true` only when the two polygons share positive-area interior space;
 * touching along shared collinear edges or corners returns `false`.
 */
export function polygonsOverlap(polyA: Point2DFt[], polyB: Point2DFt[]): boolean {
  if (polyA.length < 3 || polyB.length < 3) return false;
  if (computePolygonAreaFt2(polyA) <= 1e-9 || computePolygonAreaFt2(polyB) <= 1e-9) return false;

  const boundsA = computePolygonBounds(polyA);
  const boundsB = computePolygonBounds(polyB);
  if (
    boundsA.maxX <= boundsB.minX + 1e-9 ||
    boundsB.maxX <= boundsA.minX + 1e-9 ||
    boundsA.maxY <= boundsB.minY + 1e-9 ||
    boundsB.maxY <= boundsA.minY + 1e-9
  ) {
    return false;
  }

  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsProperlyCross(a1, a2, b1, b2)) {
        return true;
      }
    }
  }

  for (let i = 0; i < polyA.length; i++) {
    if (isPointStrictlyInPolygon2D(polyA[i], polyB)) return true;
    const mid = {
      xFt: (polyA[i].xFt + polyA[(i + 1) % polyA.length].xFt) * 0.5,
      yFt: (polyA[i].yFt + polyA[(i + 1) % polyA.length].yFt) * 0.5,
    };
    if (isPointStrictlyInPolygon2D(mid, polyB)) return true;
  }

  for (let j = 0; j < polyB.length; j++) {
    if (isPointStrictlyInPolygon2D(polyB[j], polyA)) return true;
    const mid = {
      xFt: (polyB[j].xFt + polyB[(j + 1) % polyB.length].xFt) * 0.5,
      yFt: (polyB[j].yFt + polyB[(j + 1) % polyB.length].yFt) * 0.5,
    };
    if (isPointStrictlyInPolygon2D(mid, polyA)) return true;
  }

  for (const w of sampleInteriorWitnessPoints(polyA)) {
    if (isPointStrictlyInPolygon2D(w, polyB, 1e-7)) return true;
  }
  for (const w of sampleInteriorWitnessPoints(polyB)) {
    if (isPointStrictlyInPolygon2D(w, polyA, 1e-7)) return true;
  }

  return false;
}

function polygonPerimeterDistanceFt(polyA: Point2DFt[], polyB: Point2DFt[]): number {
  if (polyA.length === 0 || polyB.length === 0) return Number.POSITIVE_INFINITY;
  if (polygonsOverlap(polyA, polyB)) return 0;

  let minDist = Number.POSITIVE_INFINITY;
  for (let i = 0; i < polyA.length; i++) {
    const a1 = polyA[i];
    const a2 = polyA[(i + 1) % polyA.length];
    for (let j = 0; j < polyB.length; j++) {
      const b1 = polyB[j];
      const b2 = polyB[(j + 1) % polyB.length];
      if (segmentsIntersectOrTouch(a1, a2, b1, b2)) {
        return 0;
      }
      minDist = Math.min(
        minDist,
        pointToSegmentDistance2DFt(a1, b1, b2),
        pointToSegmentDistance2DFt(a2, b1, b2),
        pointToSegmentDistance2DFt(b1, a1, a2),
        pointToSegmentDistance2DFt(b2, a1, a2),
      );
    }
  }
  return minDist;
}

/**
 * Performs BFS starting from `zones[0]` and returns IDs of zones unreachable
 * within perimeter distance `<= maxGapFt`.
 */
export function findDetachedZoneIds(
  zones: Array<{ id: string; verticesFt: Point2DFt[] }>,
  maxGapFt = 1.5,
): string[] {
  if (zones.length <= 1) return [];

  const visited = new Set<number>([0]);
  const queue: number[] = [0];

  while (queue.length > 0) {
    const currentIdx = queue.shift()!;
    const currentZone = zones[currentIdx];
    for (let nextIdx = 0; nextIdx < zones.length; nextIdx++) {
      if (visited.has(nextIdx)) continue;
      const dist = polygonPerimeterDistanceFt(currentZone.verticesFt, zones[nextIdx].verticesFt);
      if (dist <= maxGapFt + 1e-6) {
        visited.add(nextIdx);
        queue.push(nextIdx);
      }
    }
  }

  const detached: string[] = [];
  for (let i = 0; i < zones.length; i++) {
    if (!visited.has(i)) {
      detached.push(zones[i].id);
    }
  }
  return detached;
}
