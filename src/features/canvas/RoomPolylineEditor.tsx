import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { FT_TO_M, ft2ToM2, ftToM } from "../../engine/units";
import type { GraphNode, RoomPolygon } from "../../schema/afss.schema";
import { type CanvasSnapMode, type DisplayUnitSystem, useAFSSStore } from "../../store/useAFSSStore";
import { UnitNumericInput } from "../inputs/UnitNumericInput";
import { CanvasEditorModal } from "./CanvasEditorModal";
import { resolveNfpa13CoverageLimits } from "./sprinklerCoverage";
import {
  type AngleSnapMode,
  type Point2DFt,
  type SnappedPointResult,
  type ViewBoxRect,
  clientDeltaToWorldDelta,
  clientToSvgWorld,
  computePolygonAreaFt2,
  computePolygonBounds,
  computePolygonCentroid,
  isPointInPolygon2D,
  pointToSegmentDistance2DFt,
  resolveSnappedPoint,
  syncViewBoxToContainerAspect,
  zoomViewBoxAtCursor,
} from "./svgPointerMath";

type PolylineModalTool = "BOX" | "DRAW_POLYLINE" | "EDIT_VERTICES";

const FALLBACK_ROOM: RoomPolygon = {
  id: "ROOM_1",
  label: "Protected Zone 1",
  ceilingHeightFt: 12,
  verticesFt: [
    { xFt: -6, yFt: -5 },
    { xFt: 36, yFt: -5 },
    { xFt: 36, yFt: 25 },
    { xFt: -6, yFt: 25 },
  ],
};

function formatLengthPair(lenFt: number, sys: DisplayUnitSystem): string {
  if (sys === "SI") {
    return `${ftToM(lenFt).toFixed(2)} m (${lenFt.toFixed(1)} ft)`;
  }
  return `${lenFt.toFixed(1)} ft (${ftToM(lenFt).toFixed(2)} m)`;
}

function formatLengthShort(lenFt: number, sys: DisplayUnitSystem): string {
  if (sys === "SI") {
    return `${ftToM(lenFt).toFixed(2)} m`;
  }
  return `${lenFt.toFixed(1)} ft`;
}

function formatAreaPair(areaFt2: number, sys: DisplayUnitSystem): string {
  const m2 = ft2ToM2(areaFt2);
  if (sys === "SI") {
    return `${m2.toFixed(1)} m² (${Math.round(areaFt2).toLocaleString("en-US")} ft²)`;
  }
  return `${Math.round(areaFt2).toLocaleString("en-US")} ft² (${m2.toFixed(1)} m²)`;
}

function computeBearingDeg(a: Point2DFt, b: Point2DFt): number {
  const deg = (Math.atan2(b.yFt - a.yFt, b.xFt - a.xFt) * 180) / Math.PI;
  let norm = deg % 360;
  if (norm < 0) norm += 360;
  if (norm >= 360) norm -= 360;
  return Object.is(norm, -0) ? 0 : norm;
}

function getPolylineSnapStepFt(sys: DisplayUnitSystem, mode: CanvasSnapMode): number {
  if (mode === "FREE") return 0;
  if (sys === "SI") {
    return mode === "FINE" ? 0.25 / FT_TO_M : 0.5 / FT_TO_M;
  }
  return mode === "FINE" ? 0.5 : 1.0;
}

function getSnapStepLabel(sys: DisplayUnitSystem, mode: CanvasSnapMode): string {
  if (mode === "FREE") return "Free";
  if (sys === "SI") {
    return mode === "FINE" ? "0.25 m" : "0.50 m";
  }
  return mode === "FINE" ? "0.5 ft" : "1.0 ft";
}

function computePolygonViewBox(vertices: Point2DFt[], sprinklers: GraphNode[]): ViewBoxRect {
  const xs: number[] = vertices.map((v) => v.xFt);
  const ys: number[] = vertices.map((v) => v.yFt);
  for (const s of sprinklers) {
    if (Number.isFinite(s.xFt) && Number.isFinite(s.yFt)) {
      xs.push(s.xFt);
      ys.push(s.yFt);
    }
  }
  if (xs.length === 0 || ys.length === 0) {
    return { minX: -10, minY: -10, width: 60, height: 45 };
  }
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(16, maxX - minX);
  const spanY = Math.max(12, maxY - minY);
  const padX = Math.max(4, spanX * 0.22);
  const padY = Math.max(4, spanY * 0.24);
  return {
    minX: minX - padX,
    minY: minY - padY,
    width: spanX + padX * 2,
    height: spanY + padY * 2,
  };
}

interface WallInspectionStats {
  wallIndex: number;
  lengthFt: number;
  bearingDeg: number;
  nearestHeadDistFt: number | null;
  nearestHeadId: string | null;
  isClearanceCompliant: boolean;
  minWallDistFt: number;
  maxWallDistFt: number;
}

function inspectWallSegment(
  vertices: Point2DFt[],
  wallIndex: number,
  sprinklers: GraphNode[],
  minWallDistFt: number,
  maxWallDistFt: number,
): WallInspectionStats | null {
  if (vertices.length < 3 || wallIndex < 0 || wallIndex >= vertices.length) {
    return null;
  }
  const a = vertices[wallIndex];
  const b = vertices[(wallIndex + 1) % vertices.length];
  const lengthFt = Math.hypot(b.xFt - a.xFt, b.yFt - a.yFt);
  const bearingDeg = computeBearingDeg(a, b);

  const insideHeads = sprinklers.filter((h) => isPointInPolygon2D({ xFt: h.xFt, yFt: h.yFt }, vertices));
  const candidateHeads = insideHeads.length > 0 ? insideHeads : sprinklers;

  let nearestHeadDistFt: number | null = null;
  let nearestHeadId: string | null = null;
  for (const h of candidateHeads) {
    const d = pointToSegmentDistance2DFt({ xFt: h.xFt, yFt: h.yFt }, a, b);
    if (nearestHeadDistFt === null || d < nearestHeadDistFt) {
      nearestHeadDistFt = d;
      nearestHeadId = h.id;
    }
  }

  const isClearanceCompliant =
    nearestHeadDistFt !== null &&
    nearestHeadDistFt >= minWallDistFt - 1e-6 &&
    nearestHeadDistFt <= maxWallDistFt + 1e-6;

  return {
    wallIndex,
    lengthFt,
    bearingDeg,
    nearestHeadDistFt,
    nearestHeadId,
    isClearanceCompliant,
    minWallDistFt,
    maxWallDistFt,
  };
}

export function RoomPolylinePreviewCard() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const activeBoundaryId = useAFSSStore((s) => s.activeBoundaryId);
  const zoneCadMetaById = useAFSSStore((s) => s.zoneCadMetaById);

  const setActiveBoundaryId = useAFSSStore((s) => s.setActiveBoundaryId);
  const setZoneFootprintMode = useAFSSStore((s) => s.setZoneFootprintMode);
  const openCadModal = useAFSSStore((s) => s.openCadModal);

  const [inspectedWallIdx, setInspectedWallIdx] = useState<number | null>(null);

  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const boundaries = graphNetwork?.boundaries ?? [];
  const sprinklers = useMemo(
    () => (graphNetwork ? graphNetwork.nodes.filter((n) => n.kind === "SPRINKLER") : []),
    [graphNetwork],
  );

  const activeBoundary = boundaries.find((b) => b.id === activeBoundaryId) ?? boundaries[0] ?? FALLBACK_ROOM;
  const zoneMeta = zoneCadMetaById[activeBoundary.id];
  const footprintMode = zoneMeta?.footprintMode ?? "BOX";
  const vertices = activeBoundary.verticesFt;

  const areaFt2 = useMemo(() => computePolygonAreaFt2(vertices), [vertices]);
  const limits = useMemo(() => resolveNfpa13CoverageLimits(projectInput), [projectInput]);

  const previewViewBox = useMemo(() => computePolygonViewBox(vertices, sprinklers), [vertices, sprinklers]);

  const inspectedWall = useMemo(() => {
    if (inspectedWallIdx === null) return null;
    return inspectWallSegment(
      vertices,
      inspectedWallIdx,
      sprinklers,
      limits.minWallDistFt,
      limits.maxWallDistFt,
    );
  }, [inspectedWallIdx, vertices, sprinklers, limits.minWallDistFt, limits.maxWallDistFt]);

  const unitStroke = Math.max(0.25, previewViewBox.width * 0.008);
  const hitStroke = Math.max(1.4, previewViewBox.width * 0.045);
  const headRadius = Math.max(0.45, previewViewBox.width * 0.015);

  const polygonPointsAttr = vertices.map((v) => `${v.xFt},${v.yFt}`).join(" ");

  return (
    <section
      data-testid="cad-preview-card-room-polyline"
      className="afss-cad-preview-card"
      aria-label="Room and Zone Footprint Preview"
    >
      <div className="afss-cad-preview-card__header">
        <div className="afss-cad-preview-card__title-row">
          <h3 className="afss-cad-preview-card__title">1. Room / Zone Footprint</h3>
          <div className="afss-cad-preview-card__pills">
            <span className="afss-badge afss-badge--sm afss-badge--info">
              {formatAreaPair(areaFt2, displayUnitSystem)}
            </span>
            <span className="afss-badge afss-badge--sm afss-badge--neutral">{vertices.length} pts</span>
          </div>
        </div>

        <div className="afss-cad-preview-card__controls">
          {boundaries.length > 1 ? (
            <select
              data-testid="select-preview-zone"
              aria-label="Select Zone Footprint"
              value={activeBoundary.id}
              onChange={(e) => {
                setActiveBoundaryId(e.target.value);
                setInspectedWallIdx(null);
              }}
              className="afss-cad-mini-select"
            >
              {boundaries.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          ) : null}

          <fieldset className="afss-cad-mode-group afss-cad-fieldset-reset">
            <legend className="sr-only">Zone Footprint Mode</legend>
            <button
              type="button"
              data-testid="btn-preview-mode-box"
              aria-pressed={footprintMode === "BOX"}
              onClick={() => {
                setZoneFootprintMode(activeBoundary.id, "BOX");
              }}
              className={`afss-cad-mode-btn ${footprintMode === "BOX" ? "is-active" : ""}`}
            >
              Simple Box
            </button>
            <button
              type="button"
              data-testid="btn-preview-mode-polyline"
              aria-pressed={footprintMode === "POLYLINE"}
              onClick={() => {
                setZoneFootprintMode(activeBoundary.id, "POLYLINE");
              }}
              className={`afss-cad-mode-btn ${footprintMode === "POLYLINE" ? "is-active" : ""}`}
            >
              Draw Polyline
            </button>
          </fieldset>
        </div>
      </div>

      <div className="afss-cad-preview-card__svg-wrap">
        <svg
          data-testid="preview-room-polyline-svg"
          viewBox={`${previewViewBox.minX} ${previewViewBox.minY} ${previewViewBox.width} ${previewViewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="afss-cad-preview-svg"
        >
          <title>Interactive Room Polyline Preview</title>
          <polygon points={polygonPointsAttr} fill="#eff6ff" fillOpacity={0.72} stroke="none" />
          {vertices.map((a, idx) => {
            const b = vertices[(idx + 1) % vertices.length];
            const isSelected = inspectedWallIdx === idx;
            const dx = b.xFt - a.xFt;
            const dy = b.yFt - a.yFt;
            const segLen = Math.hypot(dx, dy);
            const halfBand = hitStroke * 0.5;
            const nx = segLen > 1e-6 ? (-dy / segLen) * halfBand : 0;
            const ny = segLen > 1e-6 ? (dx / segLen) * halfBand : halfBand;
            const hitPolyPoints = `${a.xFt + nx},${a.yFt + ny} ${b.xFt + nx},${b.yFt + ny} ${b.xFt - nx},${b.yFt - ny} ${a.xFt - nx},${a.yFt - ny}`;
            return (
              <g
                key={`preview-wall-${idx}`}
                data-testid={`preview-wall-segment-${idx}`}
                // biome-ignore lint/a11y/useSemanticElements: SVG <g> cannot be replaced with HTML <button> inside <svg>
                role="button"
                tabIndex={0}
                aria-label={`Inspect Wall ${idx + 1}`}
                style={{ cursor: "pointer" }}
                onClick={(e) => {
                  e.stopPropagation();
                  setInspectedWallIdx((prev) => (prev === idx ? null : idx));
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    setInspectedWallIdx((prev) => (prev === idx ? null : idx));
                  }
                }}
              >
                <polygon points={hitPolyPoints} fill="transparent" stroke="none" />
                <line
                  x1={a.xFt}
                  y1={a.yFt}
                  x2={b.xFt}
                  y2={b.yFt}
                  stroke={isSelected ? "#0369a1" : "#334155"}
                  strokeWidth={isSelected ? unitStroke * 2.1 : unitStroke * 1.15}
                  strokeLinecap="round"
                />
              </g>
            );
          })}
          {sprinklers.map((h) => (
            <circle
              key={`preview-head-${h.id}`}
              cx={h.xFt}
              cy={h.yFt}
              r={headRadius}
              fill="#0284c7"
              stroke="#ffffff"
              strokeWidth={headRadius * 0.35}
              pointerEvents="none"
            />
          ))}
        </svg>

        {inspectedWall ? (
          <div data-testid="preview-wall-inspection-pill" className="afss-cad-inspection-pill">
            <div>
              <strong>Wall #{inspectedWall.wallIndex + 1}:</strong>{" "}
              {formatLengthPair(inspectedWall.lengthFt, displayUnitSystem)} · Bearing{" "}
              {inspectedWall.bearingDeg.toFixed(1)}°
            </div>
            <div>
              <strong>Nearest Sprinkler Clearance (d_w):</strong>{" "}
              {inspectedWall.nearestHeadDistFt !== null ? (
                <>
                  {formatLengthPair(inspectedWall.nearestHeadDistFt, displayUnitSystem)} (
                  {inspectedWall.nearestHeadId}){" · NFPA 13 ["}
                  {displayUnitSystem === "SI"
                    ? `${ftToM(inspectedWall.minWallDistFt).toFixed(2)} m .. ${ftToM(inspectedWall.maxWallDistFt).toFixed(2)} m`
                    : `4 in .. ${inspectedWall.maxWallDistFt.toFixed(1)} ft`}
                  {"] "}
                  <span
                    className={`afss-badge afss-badge--sm ${
                      inspectedWall.isClearanceCompliant ? "afss-badge--success" : "afss-badge--warn"
                    }`}
                  >
                    {inspectedWall.isClearanceCompliant ? "OK" : "Check"}
                  </span>
                </>
              ) : (
                "No sprinkler heads placed"
              )}
            </div>
          </div>
        ) : (
          <p className="afss-cad-preview-hint">
            Click any wall segment above to inspect length, bearing &amp; NFPA 13 clearance.
          </p>
        )}
      </div>

      <div className="afss-cad-preview-card__footer">
        <button
          type="button"
          data-testid="btn-open-room-polyline-modal"
          className="afss-btn-open-editor"
          onClick={() => openCadModal("ROOM_POLYLINE", activeBoundary.id)}
        >
          Open Footprint Editor
        </button>
      </div>
    </section>
  );
}

export function RoomPolylineModalEditor() {
  const idPrefix = useId().replace(/:/g, "");
  const gridPatternId = idPrefix;
  const majorPatternId = `${gridPatternId}-major`;
  const widthInputId = `${idPrefix}-box-width`;
  const lengthInputId = `${idPrefix}-box-length`;
  const ceilingInputId = `${idPrefix}-ceiling-height`;
  const stageContainerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const activeCadModal = useAFSSStore((s) => s.activeCadModal);
  const activeBoundaryId = useAFSSStore((s) => s.activeBoundaryId);
  const zoneCadMetaById = useAFSSStore((s) => s.zoneCadMetaById);
  const graphUndoStack = useAFSSStore((s) => s.graphUndoStack);
  const graphRedoStack = useAFSSStore((s) => s.graphRedoStack);
  const modalRevertSnapshot = useAFSSStore((s) => s.modalRevertSnapshot);
  const canvasSnapMode = useAFSSStore((s) => s.canvasSnapMode);

  const setActiveBoundaryId = useAFSSStore((s) => s.setActiveBoundaryId);
  const setCanvasSnapMode = useAFSSStore((s) => s.setCanvasSnapMode);
  const setZoneFootprintMode = useAFSSStore((s) => s.setZoneFootprintMode);
  const convertZonePolylineToBox = useAFSSStore((s) => s.convertZonePolylineToBox);
  const setCanvasBoundaryVertices = useAFSSStore((s) => s.setCanvasBoundaryVertices);
  const updateCanvasBoundary = useAFSSStore((s) => s.updateCanvasBoundary);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);
  const redoCanvasGraphChange = useAFSSStore((s) => s.redoCanvasGraphChange);
  const revertCadModalChanges = useAFSSStore((s) => s.revertCadModalChanges);
  const closeCadModal = useAFSSStore((s) => s.closeCadModal);

  const isOpen = activeCadModal === "ROOM_POLYLINE";
  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const boundaries = graphNetwork?.boundaries ?? [];
  const sprinklers = useMemo(
    () => (graphNetwork ? graphNetwork.nodes.filter((n) => n.kind === "SPRINKLER") : []),
    [graphNetwork],
  );
  const activeBoundary = boundaries.find((b) => b.id === activeBoundaryId) ?? boundaries[0] ?? FALLBACK_ROOM;
  const zoneMeta = zoneCadMetaById[activeBoundary.id];
  const footprintMode = zoneMeta?.footprintMode ?? "BOX";

  const [modalTool, setModalTool] = useState<PolylineModalTool>("EDIT_VERTICES");
  const [angleSnapMode, setAngleSnapMode] = useState<AngleSnapMode>("DEG_90");
  const [draftVertices, setDraftVertices] = useState<Point2DFt[]>([]);
  const [draggingVertexIdx, setDraggingVertexIdx] = useState<number | null>(null);
  const [localDragVertices, setLocalDragVertices] = useState<Point2DFt[] | null>(null);
  const [highlightedWallIdx, setHighlightedWallIdx] = useState<number | null>(null);

  const [pointerRawWorld, setPointerRawWorld] = useState<Point2DFt | null>(null);
  const [snapResult, setSnapResult] = useState<SnappedPointResult | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 640,
  });
  const [baseViewBox, setBaseViewBox] = useState<ViewBoxRect>(() =>
    computePolygonViewBox(activeBoundary.verticesFt, sprinklers),
  );

  const panRef = useRef<{
    lastClientX: number;
    lastClientY: number;
  } | null>(null);
  const didDragVertexRef = useRef(false);
  const latestSceneRef = useRef({
    vertices: activeBoundary.verticesFt,
    sprinklers,
    footprintMode,
  });
  latestSceneRef.current = {
    vertices: activeBoundary.verticesFt,
    sprinklers,
    footprintMode,
  };

  const activeVertices = localDragVertices ?? activeBoundary.verticesFt;

  // Sync tool & fit view when modal opens
  useEffect(() => {
    if (!isOpen) {
      setDraftVertices([]);
      setDraggingVertexIdx(null);
      setLocalDragVertices(null);
      setPointerRawWorld(null);
      setSnapResult(null);
      panRef.current = null;
      return;
    }
    const latest = latestSceneRef.current;
    if (activeBoundary.id) {
      setModalTool(latest.footprintMode === "POLYLINE" ? "DRAW_POLYLINE" : "EDIT_VERTICES");
    }
    setDraftVertices([]);
    setDraggingVertexIdx(null);
    setLocalDragVertices(null);
    setBaseViewBox(computePolygonViewBox(latest.vertices, latest.sprinklers));
  }, [isOpen, activeBoundary.id]);

  // Observe container dimensions for aspect-ratio synced viewBox
  useEffect(() => {
    if (!isOpen || !stageContainerRef.current) return;
    const el = stageContainerRef.current;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setStageSize({ width: rect.width, height: rect.height });
      }
    };
    updateSize();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, [isOpen]);

  const effectiveViewBox = useMemo(
    () => syncViewBoxToContainerAspect(baseViewBox, stageSize.width, stageSize.height),
    [baseViewBox, stageSize.width, stageSize.height],
  );
  const effectiveViewBoxRef = useRef(effectiveViewBox);
  effectiveViewBoxRef.current = effectiveViewBox;

  useEffect(() => {
    const svg = svgRef.current;
    if (!isOpen || !svg) return;
    const onNativeWheel = (e: globalThis.WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      const vb = effectiveViewBoxRef.current;
      const cursorWorld = clientToSvgWorld(svg, e.clientX, e.clientY, vb);
      const factor = e.deltaY < 0 ? 0.88 : 1.14;
      setBaseViewBox(zoomViewBoxAtCursor(vb, cursorWorld, factor));
    };
    svg.addEventListener("wheel", onNativeWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onNativeWheel);
  }, [isOpen]);

  const snapStepFt = getPolylineSnapStepFt(displayUnitSystem, canvasSnapMode);
  const vertexSnapRadiusFt = Math.max(0.45, effectiveViewBox.width * 0.015);
  const limits = useMemo(() => resolveNfpa13CoverageLimits(projectInput), [projectInput]);

  const allSnapVertices = useMemo(() => {
    const pts: Point2DFt[] = [];
    for (const b of boundaries) {
      for (const v of b.verticesFt) {
        pts.push(v);
      }
    }
    for (const v of draftVertices) {
      pts.push(v);
    }
    return pts;
  }, [boundaries, draftVertices]);

  const computeSnapForEvent = useCallback(
    (clientX: number, clientY: number, altKey: boolean): SnappedPointResult => {
      const rawWorld = clientToSvgWorld(svgRef.current, clientX, clientY, effectiveViewBox);
      let anchorWorld: Point2DFt | null = null;
      if (modalTool === "DRAW_POLYLINE" && draftVertices.length > 0) {
        anchorWorld = draftVertices[draftVertices.length - 1];
      } else if (draggingVertexIdx !== null && activeVertices.length > 1) {
        const prevIdx = (draggingVertexIdx - 1 + activeVertices.length) % activeVertices.length;
        anchorWorld = activeVertices[prevIdx];
      }

      const filteredSnapVerts =
        draggingVertexIdx !== null
          ? allSnapVertices.filter(
              (v) =>
                Math.hypot(
                  v.xFt - activeVertices[draggingVertexIdx].xFt,
                  v.yFt - activeVertices[draggingVertexIdx].yFt,
                ) > 1e-4,
            )
          : allSnapVertices;

      return resolveSnappedPoint({
        rawWorld,
        anchorWorld,
        snapStepFt,
        angleSnapMode,
        altKeyPressed: altKey,
        snapVertices: filteredSnapVerts,
        vertexSnapRadiusFt,
      });
    },
    [
      effectiveViewBox,
      modalTool,
      draftVertices,
      draggingVertexIdx,
      activeVertices,
      allSnapVertices,
      snapStepFt,
      angleSnapMode,
      vertexSnapRadiusFt,
    ],
  );

  const commitDraftPolygon = useCallback(
    (verticesToCommit: Point2DFt[]) => {
      if (verticesToCommit.length < 3) return;
      setCanvasBoundaryVertices(activeBoundary.id, verticesToCommit);
      setZoneFootprintMode(activeBoundary.id, "POLYLINE");
      setDraftVertices([]);
      setModalTool("EDIT_VERTICES");
    },
    [activeBoundary.id, setCanvasBoundaryVertices, setZoneFootprintMode],
  );

  const handleCancelActiveStep = useCallback(() => {
    if (draftVertices.length > 0 || draggingVertexIdx !== null) {
      setDraftVertices([]);
      setDraggingVertexIdx(null);
      setLocalDragVertices(null);
      return true;
    }
    return false;
  }, [draftVertices.length, draggingVertexIdx]);

  const handleFitView = () => {
    setBaseViewBox(computePolygonViewBox(activeVertices, sprinklers));
  };

  const handleSvgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!isOpen) return;
    const btn = e.button;
    if (btn === 1 || ((btn === undefined || btn === 0) && e.shiftKey)) {
      e.currentTarget.setPointerCapture?.(e.pointerId);
      panRef.current = { lastClientX: e.clientX, lastClientY: e.clientY };
      return;
    }
    if (btn !== undefined && btn !== 0) return;

    const res = computeSnapForEvent(e.clientX, e.clientY, e.altKey);
    setPointerRawWorld(res.rawWorld);
    setSnapResult(res);

    if (modalTool === "DRAW_POLYLINE") {
      // Check if clicking the first draft vertex to close polygon when >= 3 vertices exist
      if (draftVertices.length >= 3) {
        const first = draftVertices[0];
        if (Math.hypot(res.snappedWorld.xFt - first.xFt, res.snappedWorld.yFt - first.yFt) <= 0.05) {
          commitDraftPolygon(draftVertices);
          return;
        }
      }
      // Avoid duplicate point at exact same location as last vertex
      if (draftVertices.length > 0) {
        const last = draftVertices[draftVertices.length - 1];
        if (Math.hypot(res.snappedWorld.xFt - last.xFt, res.snappedWorld.yFt - last.yFt) <= 1e-4) {
          return;
        }
      }
      setDraftVertices((prev) => [...prev, res.snappedWorld]);
      return;
    }

    // Background pan when in BOX or EDIT_VERTICES mode
    e.currentTarget.setPointerCapture?.(e.pointerId);
    panRef.current = { lastClientX: e.clientX, lastClientY: e.clientY };
  };

  const handleSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!isOpen) return;

    if (panRef.current) {
      const dxPx = e.clientX - panRef.current.lastClientX;
      const dyPx = e.clientY - panRef.current.lastClientY;
      panRef.current = { lastClientX: e.clientX, lastClientY: e.clientY };
      const { dxFt, dyFt } = clientDeltaToWorldDelta(svgRef.current, dxPx, dyPx, effectiveViewBox);
      setBaseViewBox({
        ...effectiveViewBox,
        minX: effectiveViewBox.minX - dxFt,
        minY: effectiveViewBox.minY - dyFt,
      });
      return;
    }

    const res = computeSnapForEvent(e.clientX, e.clientY, e.altKey);
    setPointerRawWorld(res.rawWorld);
    setSnapResult(res);

    if (draggingVertexIdx !== null) {
      didDragVertexRef.current = true;
      setLocalDragVertices((prev) => {
        const base = prev ?? activeBoundary.verticesFt.map((v) => ({ ...v }));
        return base.map((v, idx) => (idx === draggingVertexIdx ? res.snappedWorld : v));
      });
    }
  };

  const handleSvgPointerUp = () => {
    panRef.current = null;
    if (draggingVertexIdx !== null) {
      if (didDragVertexRef.current && localDragVertices && localDragVertices.length >= 3) {
        setCanvasBoundaryVertices(activeBoundary.id, localDragVertices);
      }
      setDraggingVertexIdx(null);
      setLocalDragVertices(null);
      didDragVertexRef.current = false;
    }
  };

  const handleSvgDoubleClick = () => {
    if (modalTool === "DRAW_POLYLINE" && draftVertices.length >= 3) {
      commitDraftPolygon(draftVertices);
    }
  };

  const handleApplyLShapePreset = () => {
    const bounds = computePolygonBounds(activeVertices);
    const widthFt = Math.max(24, bounds.width);
    const heightFt = Math.max(20, bounds.height);
    const cutW = Math.round(widthFt * 0.55 * 10) / 10;
    const cutH = Math.round(heightFt * 0.5 * 10) / 10;
    const lVertices: Point2DFt[] = [
      { xFt: bounds.minX, yFt: bounds.minY },
      { xFt: bounds.minX + widthFt, yFt: bounds.minY },
      { xFt: bounds.minX + widthFt, yFt: bounds.minY + cutH },
      { xFt: bounds.minX + cutW, yFt: bounds.minY + cutH },
      { xFt: bounds.minX + cutW, yFt: bounds.minY + heightFt },
      { xFt: bounds.minX, yFt: bounds.minY + heightFt },
    ];
    setDraftVertices([]);
    setCanvasBoundaryVertices(activeBoundary.id, lVertices);
    setZoneFootprintMode(activeBoundary.id, "POLYLINE");
    setModalTool("EDIT_VERTICES");
  };

  const bounds = useMemo(() => computePolygonBounds(activeVertices), [activeVertices]);
  const areaFt2 = useMemo(() => computePolygonAreaFt2(activeVertices), [activeVertices]);
  const centroid = useMemo(() => computePolygonCentroid(activeVertices), [activeVertices]);

  const minorGridFt = displayUnitSystem === "SI" ? 0.5 / FT_TO_M : 1.0;
  const majorGridFt = minorGridFt * 5;
  const strokeUnit = Math.max(0.06, effectiveViewBox.width * 0.0022);
  const crosshairDotRadius = Math.max(0.18, effectiveViewBox.width * 0.005);
  const vertexHandleRadius = Math.max(0.32, effectiveViewBox.width * 0.009);
  const headRadius = Math.max(0.35, effectiveViewBox.width * 0.01);
  const fontSizeWorld = Math.max(0.65, effectiveViewBox.width * 0.018);

  const wallAudits = useMemo(() => {
    return activeVertices
      .map((_, idx) =>
        inspectWallSegment(activeVertices, idx, sprinklers, limits.minWallDistFt, limits.maxWallDistFt),
      )
      .filter((item): item is WallInspectionStats => item !== null);
  }, [activeVertices, sprinklers, limits.minWallDistFt, limits.maxWallDistFt]);

  const toolbarSlot = (
    <div className="afss-cad-toolbar-row" role="toolbar" aria-label="Polyline CAD Tools">
      {boundaries.length > 1 ? (
        <select
          data-testid="select-modal-polyline-zone"
          aria-label="Active Zone"
          value={activeBoundary.id}
          onChange={(e) => {
            setActiveBoundaryId(e.target.value);
            setDraftVertices([]);
          }}
          className="afss-cad-mini-select"
        >
          {boundaries.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
      ) : null}

      <fieldset className="afss-cad-toolbar-group afss-cad-fieldset-reset">
        <legend className="sr-only">Editing Mode</legend>
        <button
          type="button"
          data-testid="btn-modal-mode-box"
          aria-pressed={modalTool === "BOX"}
          onClick={() => {
            setDraftVertices([]);
            setZoneFootprintMode(activeBoundary.id, "BOX");
            setModalTool("BOX");
          }}
          className={`afss-cad-tool-btn ${modalTool === "BOX" ? "is-active" : ""}`}
        >
          Simple Box
        </button>
        <button
          type="button"
          data-testid="btn-modal-mode-polyline"
          aria-pressed={modalTool === "DRAW_POLYLINE"}
          onClick={() => {
            setZoneFootprintMode(activeBoundary.id, "POLYLINE");
            setModalTool("DRAW_POLYLINE");
          }}
          className={`afss-cad-tool-btn ${modalTool === "DRAW_POLYLINE" ? "is-active" : ""}`}
        >
          Draw Polyline
        </button>
        <button
          type="button"
          data-testid="btn-modal-edit-vertices"
          aria-pressed={modalTool === "EDIT_VERTICES"}
          onClick={() => {
            setDraftVertices([]);
            setModalTool("EDIT_VERTICES");
          }}
          className={`afss-cad-tool-btn ${modalTool === "EDIT_VERTICES" ? "is-active" : ""}`}
        >
          Edit Vertices
        </button>
        <button
          type="button"
          data-testid="btn-convert-polyline-to-box"
          onClick={() => {
            setDraftVertices([]);
            convertZonePolylineToBox(activeBoundary.id);
            setModalTool("BOX");
          }}
          className="afss-cad-tool-btn"
        >
          Polyline -&gt; Box
        </button>
      </fieldset>

      <fieldset className="afss-cad-toolbar-group afss-cad-fieldset-reset">
        <legend className="sr-only">Angle Snap</legend>
        <button
          type="button"
          data-testid="btn-angle-snap-90"
          aria-pressed={angleSnapMode === "DEG_90"}
          onClick={() => setAngleSnapMode("DEG_90")}
          className={`afss-cad-tool-btn ${angleSnapMode === "DEG_90" ? "is-active" : ""}`}
        >
          90°
        </button>
        <button
          type="button"
          data-testid="btn-angle-snap-45"
          aria-pressed={angleSnapMode === "DEG_45"}
          onClick={() => setAngleSnapMode("DEG_45")}
          className={`afss-cad-tool-btn ${angleSnapMode === "DEG_45" ? "is-active" : ""}`}
        >
          45°
        </button>
        <button
          type="button"
          data-testid="btn-angle-snap-15"
          aria-pressed={angleSnapMode === "DEG_15"}
          onClick={() => setAngleSnapMode("DEG_15")}
          className={`afss-cad-tool-btn ${angleSnapMode === "DEG_15" ? "is-active" : ""}`}
        >
          15°
        </button>
        <button
          type="button"
          data-testid="btn-angle-snap-free"
          aria-pressed={angleSnapMode === "FREE"}
          onClick={() => setAngleSnapMode("FREE")}
          className={`afss-cad-tool-btn ${angleSnapMode === "FREE" ? "is-active" : ""}`}
        >
          Free
        </button>
      </fieldset>

      <div className="afss-cad-toolbar-group">
        <button
          type="button"
          data-testid="btn-polyline-grid-snap"
          onClick={() => {
            const next: CanvasSnapMode =
              canvasSnapMode === "STANDARD" ? "FINE" : canvasSnapMode === "FINE" ? "FREE" : "STANDARD";
            setCanvasSnapMode(next);
          }}
          className="afss-cad-tool-btn"
        >
          Grid: {getSnapStepLabel(displayUnitSystem, canvasSnapMode)}
        </button>
        <button
          type="button"
          data-testid="btn-finish-polyline"
          disabled={draftVertices.length < 3}
          onClick={() => commitDraftPolygon(draftVertices)}
          className="afss-cad-tool-btn afss-cad-tool-btn--accent"
        >
          Close Polygon ({draftVertices.length})
        </button>
        <button
          type="button"
          data-testid="btn-polyline-fit-view"
          onClick={handleFitView}
          className="afss-cad-tool-btn"
        >
          Fit View
        </button>
      </div>
    </div>
  );

  const inspectorSlot = (
    <div className="afss-cad-inspector-stack">
      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Zone Summary</h3>
        <div className="afss-cad-kv-list">
          <div className="afss-cad-kv-row">
            <span>Zone</span>
            <strong>{activeBoundary.label}</strong>
          </div>
          <div className="afss-cad-kv-row">
            <span>Footprint Area</span>
            <strong>{formatAreaPair(areaFt2, displayUnitSystem)}</strong>
          </div>
          <div className="afss-cad-kv-row">
            <span>Mode &amp; Vertices</span>
            <strong>
              {footprintMode} · {activeVertices.length} pts
            </strong>
          </div>
        </div>
      </div>

      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Box &amp; Ceiling Dimensions</h3>
        <div className="afss-cad-field-grid">
          <div className="afss-cad-field">
            <label htmlFor={widthInputId}>Width ({displayUnitSystem === "SI" ? "m" : "ft"})</label>
            <UnitNumericInput
              id={widthInputId}
              data-testid="input-polyline-box-width"
              valueUS={bounds.width}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              minUS={2}
              onCommitUS={(nextW) => {
                if (nextW !== undefined) {
                  updateCanvasBoundary(activeBoundary.id, { widthFt: nextW });
                }
              }}
            />
          </div>
          <div className="afss-cad-field">
            <label htmlFor={lengthInputId}>Length ({displayUnitSystem === "SI" ? "m" : "ft"})</label>
            <UnitNumericInput
              id={lengthInputId}
              data-testid="input-polyline-box-length"
              valueUS={bounds.height}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              minUS={2}
              onCommitUS={(nextH) => {
                if (nextH !== undefined) {
                  updateCanvasBoundary(activeBoundary.id, { heightFt: nextH });
                }
              }}
            />
          </div>
          <div className="afss-cad-field">
            <label htmlFor={ceilingInputId}>Ceiling Height ({displayUnitSystem === "SI" ? "m" : "ft"})</label>
            <UnitNumericInput
              id={ceilingInputId}
              data-testid="input-polyline-ceiling-height"
              valueUS={activeBoundary.ceilingHeightFt}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              minUS={4}
              strictMin
              onCommitUS={(nextCeil) => {
                if (nextCeil !== undefined) {
                  updateCanvasBoundary(activeBoundary.id, { ceilingHeightFt: nextCeil });
                }
              }}
            />
          </div>
        </div>
        <button
          type="button"
          data-testid="btn-preset-l-shape"
          onClick={handleApplyLShapePreset}
          className="afss-cad-sidebar-btn"
        >
          Apply L-Shape Room
        </button>
      </div>

      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Vertices ({activeVertices.length})</h3>
        <div className="afss-cad-card-list">
          {activeVertices.map((v, idx) => (
            <div key={`v-card-${idx}`} className="afss-cad-vertex-card">
              <div className="afss-cad-vertex-card__head">
                <strong>V{idx + 1}</strong>
                <div className="afss-cad-vertex-card__btns">
                  <button
                    type="button"
                    className="afss-cad-mini-btn"
                    onClick={() => {
                      const nextV = activeVertices[(idx + 1) % activeVertices.length];
                      const mid: Point2DFt = {
                        xFt: (v.xFt + nextV.xFt) / 2,
                        yFt: (v.yFt + nextV.yFt) / 2,
                      };
                      const nextList = [
                        ...activeVertices.slice(0, idx + 1),
                        mid,
                        ...activeVertices.slice(idx + 1),
                      ];
                      setCanvasBoundaryVertices(activeBoundary.id, nextList);
                      setZoneFootprintMode(activeBoundary.id, "POLYLINE");
                    }}
                  >
                    + Midpoint
                  </button>
                  {activeVertices.length > 3 ? (
                    <button
                      type="button"
                      className="afss-cad-mini-btn afss-cad-mini-btn--danger"
                      onClick={() => {
                        const nextList = activeVertices.filter((_, vIdx) => vIdx !== idx);
                        setCanvasBoundaryVertices(activeBoundary.id, nextList);
                      }}
                    >
                      Remove
                    </button>
                  ) : null}
                </div>
              </div>
              <div className="afss-cad-vertex-card__coords">
                <div className="afss-cad-field">
                  <label htmlFor={`${idPrefix}-vx-${idx}`}>X</label>
                  <UnitNumericInput
                    id={`${idPrefix}-vx-${idx}`}
                    valueUS={v.xFt}
                    unitCategory="LENGTH_FT"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(nextX) => {
                      if (nextX === undefined) return;
                      const updated = activeVertices.map((pt, pIdx) =>
                        pIdx === idx ? { ...pt, xFt: nextX } : pt,
                      );
                      setCanvasBoundaryVertices(activeBoundary.id, updated);
                    }}
                  />
                </div>
                <div className="afss-cad-field">
                  <label htmlFor={`${idPrefix}-vy-${idx}`}>Y</label>
                  <UnitNumericInput
                    id={`${idPrefix}-vy-${idx}`}
                    valueUS={v.yFt}
                    unitCategory="LENGTH_FT"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(nextY) => {
                      if (nextY === undefined) return;
                      const updated = activeVertices.map((pt, pIdx) =>
                        pIdx === idx ? { ...pt, yFt: nextY } : pt,
                      );
                      setCanvasBoundaryVertices(activeBoundary.id, updated);
                    }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Wall Clearance Audit (NFPA 13)</h3>
        <div className="afss-cad-card-list">
          {wallAudits.map((w) => (
            <button
              type="button"
              key={`wall-audit-${w.wallIndex}`}
              onClick={() => setHighlightedWallIdx((prev) => (prev === w.wallIndex ? null : w.wallIndex))}
              className={`afss-cad-audit-item ${highlightedWallIdx === w.wallIndex ? "is-highlighted" : ""}`}
            >
              <div className="afss-cad-audit-item__top">
                <strong>Wall #{w.wallIndex + 1}</strong>
                <span
                  className={`afss-badge afss-badge--sm ${
                    w.isClearanceCompliant ? "afss-badge--success" : "afss-badge--warn"
                  }`}
                >
                  {w.nearestHeadDistFt === null ? "No Heads" : w.isClearanceCompliant ? "OK" : "Check"}
                </span>
              </div>
              <div className="afss-cad-audit-item__meta">
                <span>
                  L: {formatLengthShort(w.lengthFt, displayUnitSystem)} · {w.bearingDeg.toFixed(0)}°
                </span>
                {w.nearestHeadDistFt !== null ? (
                  <span>d_w: {formatLengthShort(w.nearestHeadDistFt, displayUnitSystem)}</span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );

  const polygonPointsAttr = activeVertices.map((v) => `${v.xFt},${v.yFt}`).join(" ");
  const lastDraft = draftVertices.length > 0 ? draftVertices[draftVertices.length - 1] : null;

  return (
    <CanvasEditorModal
      isOpen={isOpen}
      modalTestId="cad-modal-room-polyline"
      title="Room / Zone Polyline CAD Editor"
      contextSubtitle={`${activeBoundary.label} · ${formatAreaPair(areaFt2, displayUnitSystem)}`}
      canUndo={graphUndoStack.length > 0}
      canRedo={graphRedoStack.length > 0}
      canRevert={modalRevertSnapshot !== null}
      onUndo={undoCanvasGraphChange}
      onRedo={redoCanvasGraphChange}
      onRevert={() => {
        setDraftVertices([]);
        setDraggingVertexIdx(null);
        setLocalDragVertices(null);
        revertCadModalChanges();
      }}
      onDone={() => {
        setDraftVertices([]);
        setDraggingVertexIdx(null);
        setLocalDragVertices(null);
        closeCadModal();
      }}
      onCancelActiveStep={handleCancelActiveStep}
      toolbarSlot={toolbarSlot}
      inspectorSlot={inspectorSlot}
    >
      <div ref={stageContainerRef} className="afss-cad-stage-viewport">
        <svg
          ref={svgRef}
          data-testid="room-polyline-modal-svg"
          viewBox={`${effectiveViewBox.minX} ${effectiveViewBox.minY} ${effectiveViewBox.width} ${effectiveViewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="afss-cad-modal-svg"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
          onDoubleClick={handleSvgDoubleClick}
        >
          <title>Room Polyline CAD Editor Stage</title>
          <defs>
            <pattern
              id={gridPatternId}
              width={minorGridFt}
              height={minorGridFt}
              patternUnits="userSpaceOnUse"
            >
              <path
                d={`M ${minorGridFt} 0 L 0 0 0 ${minorGridFt}`}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth={strokeUnit * 0.6}
              />
            </pattern>
            <pattern
              id={majorPatternId}
              width={majorGridFt}
              height={majorGridFt}
              patternUnits="userSpaceOnUse"
            >
              <rect width={majorGridFt} height={majorGridFt} fill={`url(#${gridPatternId})`} />
              <path
                d={`M ${majorGridFt} 0 L 0 0 0 ${majorGridFt}`}
                fill="none"
                stroke="#cbd5e1"
                strokeWidth={strokeUnit * 1.1}
              />
            </pattern>
          </defs>

          <rect
            x={effectiveViewBox.minX - effectiveViewBox.width}
            y={effectiveViewBox.minY - effectiveViewBox.height}
            width={effectiveViewBox.width * 3}
            height={effectiveViewBox.height * 3}
            fill={`url(#${majorPatternId})`}
          />

          {/* Current zone polygon */}
          <polygon
            points={polygonPointsAttr}
            fill="#dbeafe"
            fillOpacity={0.55}
            stroke="#1d4ed8"
            strokeWidth={strokeUnit * 1.8}
          />

          {/* Wall segments & dimension labels */}
          {activeVertices.map((a, idx) => {
            const b = activeVertices[(idx + 1) % activeVertices.length];
            const midX = (a.xFt + b.xFt) * 0.5;
            const midY = (a.yFt + b.yFt) * 0.5;
            const lenFt = Math.hypot(b.xFt - a.xFt, b.yFt - a.yFt);
            const isHighlighted = highlightedWallIdx === idx;
            return (
              <g key={`modal-wall-${idx}`}>
                <line
                  x1={a.xFt}
                  y1={a.yFt}
                  x2={b.xFt}
                  y2={b.yFt}
                  stroke={isHighlighted ? "#b45309" : "#1e3a8a"}
                  strokeWidth={isHighlighted ? strokeUnit * 3.4 : strokeUnit * 1.8}
                  strokeLinecap="round"
                />
                {lenFt > 0.5 ? (
                  <text
                    x={midX}
                    y={midY - fontSizeWorld * 0.3}
                    textAnchor="middle"
                    fontSize={fontSizeWorld}
                    fontWeight={700}
                    fill="#0f172a"
                    stroke="#ffffff"
                    strokeWidth={fontSizeWorld * 0.22}
                    paintOrder="stroke"
                    pointerEvents="none"
                  >
                    {formatLengthShort(lenFt, displayUnitSystem)}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* Zone centroid area badge */}
          <text
            x={centroid.xFt}
            y={centroid.yFt}
            textAnchor="middle"
            dominantBaseline="middle"
            fontSize={fontSizeWorld * 1.05}
            fontWeight={700}
            fill="#1e3a8a"
            pointerEvents="none"
          >
            {activeBoundary.label} ({formatAreaPair(areaFt2, displayUnitSystem)})
          </text>

          {/* Sprinkler heads */}
          {sprinklers.map((h) => (
            <g key={`modal-head-${h.id}`} pointerEvents="none">
              <circle
                cx={h.xFt}
                cy={h.yFt}
                r={headRadius}
                fill="#0284c7"
                stroke="#ffffff"
                strokeWidth={strokeUnit}
              />
              <text
                x={h.xFt}
                y={h.yFt - headRadius * 1.35}
                textAnchor="middle"
                fontSize={fontSizeWorld * 0.85}
                fontWeight={600}
                fill="#0c4a6e"
              >
                {h.id}
              </text>
            </g>
          ))}

          {/* Editable vertex handles */}
          {modalTool !== "DRAW_POLYLINE"
            ? activeVertices.map((v, idx) => (
                <circle
                  key={`vertex-handle-${idx}`}
                  data-testid={`polyline-vertex-handle-${idx}`}
                  cx={v.xFt}
                  cy={v.yFt}
                  r={vertexHandleRadius}
                  fill={draggingVertexIdx === idx ? "#0369a1" : "#ffffff"}
                  stroke="#1d4ed8"
                  strokeWidth={strokeUnit * 1.6}
                  style={{ cursor: "grab" }}
                  onPointerDown={(e) => {
                    if (e.button !== undefined && e.button !== 0) return;
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture?.(e.pointerId);
                    didDragVertexRef.current = false;
                    setDraggingVertexIdx(idx);
                    setLocalDragVertices(activeVertices.map((pt) => ({ ...pt })));
                  }}
                />
              ))
            : null}

          {/* Draft polyline segments & vertices */}
          {draftVertices.length > 0 ? (
            <g pointerEvents="none">
              <polyline
                points={draftVertices.map((v) => `${v.xFt},${v.yFt}`).join(" ")}
                fill="none"
                stroke="#0369a1"
                strokeWidth={strokeUnit * 2.2}
                strokeLinejoin="round"
              />
              {draftVertices.map((v, idx) => (
                <circle
                  key={`draft-v-${idx}`}
                  cx={v.xFt}
                  cy={v.yFt}
                  r={idx === 0 ? vertexHandleRadius * 1.25 : vertexHandleRadius * 0.9}
                  fill={idx === 0 ? "#15803d" : "#0369a1"}
                  stroke="#ffffff"
                  strokeWidth={strokeUnit * 1.2}
                />
              ))}
            </g>
          ) : null}

          {/* Dashed rubber-band preview line */}
          {modalTool === "DRAW_POLYLINE" && lastDraft && snapResult ? (
            <line
              data-testid="polyline-rubberband-line"
              x1={lastDraft.xFt}
              y1={lastDraft.yFt}
              x2={snapResult.snappedWorld.xFt}
              y2={snapResult.snappedWorld.yFt}
              stroke="#0284c7"
              strokeWidth={strokeUnit * 1.8}
              strokeDasharray={`${strokeUnit * 4} ${strokeUnit * 3}`}
              pointerEvents="none"
            />
          ) : null}

          {/* Dotted snap-projection guide */}
          {pointerRawWorld && snapResult && snapResult.isOffsetFromRaw ? (
            <g pointerEvents="none">
              <line
                data-testid="polyline-snap-guide"
                x1={pointerRawWorld.xFt}
                y1={pointerRawWorld.yFt}
                x2={snapResult.snappedWorld.xFt}
                y2={snapResult.snappedWorld.yFt}
                stroke="#b45309"
                strokeWidth={strokeUnit * 1.2}
                strokeDasharray={`${strokeUnit * 2} ${strokeUnit * 2}`}
              />
              <circle
                cx={snapResult.snappedWorld.xFt}
                cy={snapResult.snappedWorld.yFt}
                r={crosshairDotRadius * 1.35}
                fill="none"
                stroke="#b45309"
                strokeWidth={strokeUnit * 1.4}
              />
            </g>
          ) : null}

          {/* Raw-cursor CAD crosshair */}
          {pointerRawWorld ? (
            <g data-testid="polyline-raw-crosshair" pointerEvents="none">
              <line
                x1={effectiveViewBox.minX}
                y1={pointerRawWorld.yFt}
                x2={effectiveViewBox.minX + effectiveViewBox.width}
                y2={pointerRawWorld.yFt}
                stroke="#475569"
                strokeOpacity={0.45}
                strokeWidth={strokeUnit * 0.8}
              />
              <line
                x1={pointerRawWorld.xFt}
                y1={effectiveViewBox.minY}
                x2={pointerRawWorld.xFt}
                y2={effectiveViewBox.minY + effectiveViewBox.height}
                stroke="#475569"
                strokeOpacity={0.45}
                strokeWidth={strokeUnit * 0.8}
              />
              <circle
                data-testid="polyline-raw-crosshair-dot"
                cx={pointerRawWorld.xFt}
                cy={pointerRawWorld.yFt}
                r={crosshairDotRadius}
                fill="#0f172a"
                stroke="#ffffff"
                strokeWidth={strokeUnit * 0.8}
              />
            </g>
          ) : null}
        </svg>

        {/* AutoCAD-style Length + Angle HUD */}
        <div data-testid="polyline-cad-hud" className="afss-cad-hud">
          <span>
            <strong>Tool:</strong>{" "}
            {modalTool === "DRAW_POLYLINE"
              ? "Draw Polyline (Click vertices, click start or Close Polygon)"
              : modalTool === "BOX"
                ? "Simple Box"
                : "Edit Vertices (Drag handles)"}
          </span>
          {snapResult ? (
            <span>
              <strong>Cursor:</strong> ({formatLengthShort(snapResult.snappedWorld.xFt, displayUnitSystem)},{" "}
              {formatLengthShort(snapResult.snappedWorld.yFt, displayUnitSystem)})
              {lastDraft || draggingVertexIdx !== null ? (
                <>
                  {" · "}
                  <strong>Seg:</strong> {formatLengthShort(snapResult.distanceFt, displayUnitSystem)} @{" "}
                  {snapResult.angleDeg.toFixed(1)}°
                </>
              ) : null}{" "}
              <span className="afss-badge afss-badge--sm afss-badge--info">{snapResult.snapKind}</span>
            </span>
          ) : (
            <span>Move pointer onto stage · Hold Alt for Free Snap · Wheel to Zoom</span>
          )}
        </div>
      </div>
    </CanvasEditorModal>
  );
}
