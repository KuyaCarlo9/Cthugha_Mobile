import type { ViewBoxRect } from "../../canvas/svgPointerMath";

export interface ClientPoint {
  clientX: number;
  clientY: number;
}

export interface RectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface MeetMetrics {
  scale: number;
  offsetX: number;
  offsetY: number;
}

function isValidRect(rect: RectLike): boolean {
  return (
    Number.isFinite(rect.left) &&
    Number.isFinite(rect.top) &&
    Number.isFinite(rect.width) &&
    Number.isFinite(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

function isValidViewBox(viewBox: ViewBoxRect): boolean {
  return (
    Number.isFinite(viewBox.minX) &&
    Number.isFinite(viewBox.minY) &&
    Number.isFinite(viewBox.width) &&
    Number.isFinite(viewBox.height) &&
    viewBox.width > 0 &&
    viewBox.height > 0
  );
}

function computeMeetMetrics(svgRect: RectLike, viewBox: ViewBoxRect): MeetMetrics | null {
  if (!isValidRect(svgRect) || !isValidViewBox(viewBox)) {
    return null;
  }
  const scale = Math.min(svgRect.width / viewBox.width, svgRect.height / viewBox.height);
  if (!Number.isFinite(scale) || scale <= 0) {
    return null;
  }
  return {
    scale,
    offsetX: (svgRect.width - viewBox.width * scale) / 2,
    offsetY: (svgRect.height - viewBox.height * scale) / 2,
  };
}

function clampWidth(width: number, minWidth: number, maxWidth: number): number {
  const safeMin = Number.isFinite(minWidth) && minWidth > 0 ? minWidth : 10;
  const safeMax = Number.isFinite(maxWidth) && maxWidth >= safeMin ? maxWidth : 600;
  return Math.max(safeMin, Math.min(safeMax, width));
}

/**
 * Pans a viewBox by screen-space pixel deltas using uniform scale matching
 * `preserveAspectRatio="xMidYMid meet"`.
 */
export function computePanViewBox(
  viewBox: ViewBoxRect,
  dxClientPx: number,
  dyClientPx: number,
  svgRect: RectLike,
): ViewBoxRect {
  const metrics = computeMeetMetrics(svgRect, viewBox);
  if (!metrics || !Number.isFinite(dxClientPx) || !Number.isFinite(dyClientPx)) {
    return { ...viewBox };
  }
  return {
    minX: viewBox.minX - dxClientPx / metrics.scale,
    minY: viewBox.minY - dyClientPx / metrics.scale,
    width: viewBox.width,
    height: viewBox.height,
  };
}

/**
 * Performs simultaneous 2-finger pinch zoom and midpoint pan while maintaining aspect ratio.
 * Maps the world point beneath the previous midpoint directly beneath the next midpoint.
 * Falls back to pan-only if `prevDist < 1` or `nextDist < 1`.
 */
export function computePinchZoomViewBox(
  prevViewBox: ViewBoxRect,
  prevP1: ClientPoint,
  prevP2: ClientPoint,
  nextP1: ClientPoint,
  nextP2: ClientPoint,
  svgRect: RectLike,
  minWidth = 10,
  maxWidth = 600,
): ViewBoxRect {
  const prevMetrics = computeMeetMetrics(svgRect, prevViewBox);
  if (!prevMetrics) {
    return { ...prevViewBox };
  }

  const prevMidX = (prevP1.clientX + prevP2.clientX) / 2;
  const prevMidY = (prevP1.clientY + prevP2.clientY) / 2;
  const nextMidX = (nextP1.clientX + nextP2.clientX) / 2;
  const nextMidY = (nextP1.clientY + nextP2.clientY) / 2;

  const prevDist = Math.hypot(prevP2.clientX - prevP1.clientX, prevP2.clientY - prevP1.clientY);
  const nextDist = Math.hypot(nextP2.clientX - nextP1.clientX, nextP2.clientY - nextP1.clientY);

  if (!Number.isFinite(prevDist) || !Number.isFinite(nextDist) || prevDist < 1 || nextDist < 1) {
    return computePanViewBox(prevViewBox, nextMidX - prevMidX, nextMidY - prevMidY, svgRect);
  }

  const anchorWorldX = prevViewBox.minX + (prevMidX - svgRect.left - prevMetrics.offsetX) / prevMetrics.scale;
  const anchorWorldY = prevViewBox.minY + (prevMidY - svgRect.top - prevMetrics.offsetY) / prevMetrics.scale;

  const zoomRatio = prevDist / nextDist;
  const nextWidth = clampWidth(prevViewBox.width * zoomRatio, minWidth, maxWidth);
  const nextHeight = nextWidth * (prevViewBox.height / prevViewBox.width);

  const nextMetrics = computeMeetMetrics(svgRect, {
    minX: prevViewBox.minX,
    minY: prevViewBox.minY,
    width: nextWidth,
    height: nextHeight,
  });
  if (!nextMetrics) {
    return { ...prevViewBox };
  }

  return {
    minX: anchorWorldX - (nextMidX - svgRect.left - nextMetrics.offsetX) / nextMetrics.scale,
    minY: anchorWorldY - (nextMidY - svgRect.top - nextMetrics.offsetY) / nextMetrics.scale,
    width: nextWidth,
    height: nextHeight,
  };
}

/**
 * Zooms a viewBox smoothly around the mouse wheel cursor position in client space.
 */
export function computeWheelZoomViewBox(
  viewBox: ViewBoxRect,
  clientX: number,
  clientY: number,
  deltaY: number,
  svgRect: RectLike,
  minWidth = 10,
  maxWidth = 600,
): ViewBoxRect {
  const prevMetrics = computeMeetMetrics(svgRect, viewBox);
  if (
    !prevMetrics ||
    !Number.isFinite(clientX) ||
    !Number.isFinite(clientY) ||
    !Number.isFinite(deltaY) ||
    deltaY === 0
  ) {
    return { ...viewBox };
  }

  const anchorWorldX = viewBox.minX + (clientX - svgRect.left - prevMetrics.offsetX) / prevMetrics.scale;
  const anchorWorldY = viewBox.minY + (clientY - svgRect.top - prevMetrics.offsetY) / prevMetrics.scale;

  const clampedDelta = Math.max(-240, Math.min(240, deltaY));
  const zoomFactor = Math.exp(clampedDelta * 0.0015);
  const nextWidth = clampWidth(viewBox.width * zoomFactor, minWidth, maxWidth);
  const nextHeight = nextWidth * (viewBox.height / viewBox.width);

  const nextMetrics = computeMeetMetrics(svgRect, {
    minX: viewBox.minX,
    minY: viewBox.minY,
    width: nextWidth,
    height: nextHeight,
  });
  if (!nextMetrics) {
    return { ...viewBox };
  }

  return {
    minX: anchorWorldX - (clientX - svgRect.left - nextMetrics.offsetX) / nextMetrics.scale,
    minY: anchorWorldY - (clientY - svgRect.top - nextMetrics.offsetY) / nextMetrics.scale,
    width: nextWidth,
    height: nextHeight,
  };
}

/**
 * Computes rounded zoom percentage relative to the fit-to-plan viewBox (100 when equal).
 */
export function computeZoomPercent(viewBox: ViewBoxRect, fitViewBox: ViewBoxRect): number {
  if (!isValidViewBox(viewBox) || !isValidViewBox(fitViewBox)) {
    return 100;
  }
  return Math.round((fitViewBox.width / viewBox.width) * 100);
}

/**
 * Returns true when pointer movement exceeds the tap threshold (pixels).
 */
export function hasExceededTapThreshold(
  startClient: ClientPoint,
  currClient: ClientPoint,
  thresholdPx = 6,
): boolean {
  const safeThreshold = Number.isFinite(thresholdPx) && thresholdPx >= 0 ? thresholdPx : 6;
  return (
    Math.hypot(currClient.clientX - startClient.clientX, currClient.clientY - startClient.clientY) >
    safeThreshold
  );
}
