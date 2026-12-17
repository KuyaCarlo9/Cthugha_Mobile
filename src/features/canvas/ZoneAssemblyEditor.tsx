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
import {
  type Point2DFt,
  type ViewBoxRect,
  clientDeltaToWorldDelta,
  clientToSvgWorld,
  computePolygonAreaFt2,
  computePolygonCentroid,
  findDetachedZoneIds,
  polygonsOverlap,
  resolveSnappedPoint,
  syncViewBoxToContainerAspect,
  zoomViewBoxAtCursor,
} from "./svgPointerMath";

const FALLBACK_ZONES: RoomPolygon[] = [
  {
    id: "ROOM_1",
    label: "Protected Zone 1",
    ceilingHeightFt: 12,
    verticesFt: [
      { xFt: -6, yFt: -5 },
      { xFt: 36, yFt: -5 },
      { xFt: 36, yFt: 25 },
      { xFt: -6, yFt: 25 },
    ],
  },
];

function formatAreaShort(areaFt2: number, sys: DisplayUnitSystem): string {
  if (sys === "SI") {
    return `${ft2ToM2(areaFt2).toFixed(1)} m²`;
  }
  return `${Math.round(areaFt2).toLocaleString("en-US")} ft²`;
}

function formatLengthShort(lenFt: number, sys: DisplayUnitSystem): string {
  if (sys === "SI") {
    return `${ftToM(lenFt).toFixed(2)} m`;
  }
  return `${lenFt.toFixed(1)} ft`;
}

function getAssemblySnapStepFt(sys: DisplayUnitSystem, mode: CanvasSnapMode): number {
  if (mode === "FREE") return 0;
  if (sys === "SI") {
    return mode === "FINE" ? 0.1 / FT_TO_M : 0.25 / FT_TO_M;
  }
  return mode === "FINE" ? 0.25 : 0.5;
}

function getAssemblySnapLabel(sys: DisplayUnitSystem, mode: CanvasSnapMode): string {
  if (mode === "FREE") return "Free";
  if (sys === "SI") {
    return mode === "FINE" ? "0.10 m" : "0.25 m";
  }
  return mode === "FINE" ? "0.25 ft" : "0.5 ft";
}

function computeAssemblyViewBox(zones: RoomPolygon[], nodes: GraphNode[]): ViewBoxRect {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const z of zones) {
    for (const v of z.verticesFt) {
      if (Number.isFinite(v.xFt) && Number.isFinite(v.yFt)) {
        xs.push(v.xFt);
        ys.push(v.yFt);
      }
    }
  }
  for (const n of nodes) {
    if (
      (n.kind === "PUMP_ROOM" ||
        n.kind === "CISTERN" ||
        n.kind === "RISER_TOP" ||
        n.kind === "RISER_BASE" ||
        n.kind === "SUPPLY") &&
      Number.isFinite(n.xFt) &&
      Number.isFinite(n.yFt)
    ) {
      xs.push(n.xFt);
      ys.push(n.yFt);
    }
  }
  if (xs.length === 0 || ys.length === 0) {
    return { minX: -12, minY: -12, width: 84, height: 64 };
  }
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(24, maxX - minX);
  const spanY = Math.max(18, maxY - minY);
  const padX = Math.max(6, spanX * 0.22);
  const padY = Math.max(6, spanY * 0.24);
  return {
    minX: minX - padX,
    minY: minY - padY,
    width: spanX + padX * 2,
    height: spanY + padY * 2,
  };
}

function computeAssemblyDiagnostics(zones: RoomPolygon[]): {
  overlapPairs: Array<{ a: RoomPolygon; b: RoomPolygon }>;
  overlappingZoneIds: Set<string>;
  detachedZoneIds: string[];
  detachedZoneIdSet: Set<string>;
} {
  const overlapPairs: Array<{ a: RoomPolygon; b: RoomPolygon }> = [];
  const overlappingZoneIds = new Set<string>();
  for (let i = 0; i < zones.length; i++) {
    for (let j = i + 1; j < zones.length; j++) {
      if (polygonsOverlap(zones[i].verticesFt, zones[j].verticesFt)) {
        overlapPairs.push({ a: zones[i], b: zones[j] });
        overlappingZoneIds.add(zones[i].id);
        overlappingZoneIds.add(zones[j].id);
      }
    }
  }
  const detachedZoneIds = findDetachedZoneIds(zones);
  const detachedZoneIdSet = new Set(detachedZoneIds);
  return { overlapPairs, overlappingZoneIds, detachedZoneIds, detachedZoneIdSet };
}

function renderFacilityMarker(node: GraphNode, unitScale: number, fontSize: number) {
  const isPump = node.kind === "PUMP_ROOM";
  const isCistern = node.kind === "CISTERN";
  const isRiser = node.kind === "RISER_TOP" || node.kind === "RISER_BASE";
  const fill = isPump ? "#7c3aed" : isCistern ? "#0369a1" : isRiser ? "#0f766e" : "#475569";
  const tag = isPump ? "PUMP" : isCistern ? "CISTERN" : isRiser ? "RISER" : "SUPPLY";
  const size = unitScale * 2.1;

  return (
    <g key={`facility-${node.id}`} pointerEvents="none">
      {isCistern ? (
        <circle
          cx={node.xFt}
          cy={node.yFt}
          r={size * 0.65}
          fill={fill}
          stroke="#ffffff"
          strokeWidth={unitScale * 0.3}
        />
      ) : (
        <rect
          x={node.xFt - size * 0.55}
          y={node.yFt - size * 0.55}
          width={size * 1.1}
          height={size * 1.1}
          rx={unitScale * 0.25}
          fill={fill}
          stroke="#ffffff"
          strokeWidth={unitScale * 0.3}
        />
      )}
      <text
        x={node.xFt}
        y={node.yFt - size * 0.85}
        textAnchor="middle"
        fontSize={fontSize * 0.8}
        fontWeight={700}
        fill={fill}
        stroke="#ffffff"
        strokeWidth={fontSize * 0.2}
        paintOrder="stroke"
      >
        {tag}
      </text>
    </g>
  );
}

export function ZoneAssemblyPreviewCard() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const activeBoundaryId = useAFSSStore((s) => s.activeBoundaryId);

  const setActiveBoundaryId = useAFSSStore((s) => s.setActiveBoundaryId);
  const openIn25DCanvas = useAFSSStore((s) => s.openIn25DCanvas);
  const addCanvasZoneBoundary = useAFSSStore((s) => s.addCanvasZoneBoundary);
  const openCadModal = useAFSSStore((s) => s.openCadModal);

  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const boundaries = graphNetwork?.boundaries?.length ? graphNetwork.boundaries : FALLBACK_ZONES;
  const facilityNodes = useMemo(
    () =>
      graphNetwork
        ? graphNetwork.nodes.filter(
            (n) =>
              n.kind === "PUMP_ROOM" ||
              n.kind === "CISTERN" ||
              n.kind === "RISER_TOP" ||
              n.kind === "RISER_BASE" ||
              n.kind === "SUPPLY",
          )
        : [],
    [graphNetwork],
  );

  const diagnostics = useMemo(() => computeAssemblyDiagnostics(boundaries), [boundaries]);
  const previewViewBox = useMemo(
    () => computeAssemblyViewBox(boundaries, facilityNodes),
    [boundaries, facilityNodes],
  );

  const hasOverlap = diagnostics.overlapPairs.length > 0;
  const hasDetached = diagnostics.detachedZoneIds.length > 0;
  const activeId = boundaries.some((b) => b.id === activeBoundaryId) ? activeBoundaryId : boundaries[0]?.id;

  const strokeUnit = Math.max(0.25, previewViewBox.width * 0.008);
  const markerScale = Math.max(0.8, previewViewBox.width * 0.018);
  const labelFontSize = Math.max(1.2, previewViewBox.width * 0.032);

  const handleQuickAddZone = () => {
    if (projectInput.network.kind !== "graph") {
      openIn25DCanvas();
    }
    addCanvasZoneBoundary();
  };

  return (
    <section
      data-testid="cad-preview-card-zone-assembly"
      className="afss-cad-preview-card"
      aria-label="Multi-Zone Floorplan Assembly Preview"
    >
      <div className="afss-cad-preview-card__header">
        <div className="afss-cad-preview-card__title-row">
          <h3 className="afss-cad-preview-card__title">2. Multi-Zone Floorplan Assembly</h3>
          <div className="afss-cad-preview-card__pills">
            <span className="afss-badge afss-badge--sm afss-badge--info">
              {boundaries.length} {boundaries.length === 1 ? "Zone" : "Zones"}
            </span>
            <span
              className={`afss-badge afss-badge--sm ${
                hasOverlap ? "afss-badge--block" : hasDetached ? "afss-badge--warn" : "afss-badge--success"
              }`}
            >
              {hasOverlap ? "Overlap" : hasDetached ? "Detached" : "OK"}
            </span>
          </div>
        </div>
      </div>

      <div className="afss-cad-preview-card__svg-wrap">
        <svg
          data-testid="preview-zone-assembly-svg"
          viewBox={`${previewViewBox.minX} ${previewViewBox.minY} ${previewViewBox.width} ${previewViewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="afss-cad-preview-svg"
        >
          <title>Multi-Zone Assembly Preview</title>
          {boundaries.map((zone) => {
            const isActive = zone.id === activeId;
            const isOverlapping = diagnostics.overlappingZoneIds.has(zone.id);
            const isDetached = diagnostics.detachedZoneIdSet.has(zone.id);
            const centroid = computePolygonCentroid(zone.verticesFt);
            const fill = isOverlapping
              ? "#fee2e2"
              : isDetached
                ? "#fef3c7"
                : isActive
                  ? "#dbeafe"
                  : "#f1f5f9";
            const stroke = isOverlapping
              ? "#b91c1c"
              : isDetached
                ? "#b45309"
                : isActive
                  ? "#0369a1"
                  : "#475569";

            return (
              <g
                key={`preview-zone-${zone.id}`}
                // biome-ignore lint/a11y/useSemanticElements: SVG <g> cannot be replaced with HTML <button> inside <svg>
                role="button"
                tabIndex={0}
                aria-label={`Select ${zone.label}`}
                style={{ cursor: "pointer" }}
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveBoundaryId(zone.id);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveBoundaryId(zone.id);
                  }
                }}
              >
                <polygon
                  points={zone.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ")}
                  fill={fill}
                  fillOpacity={0.82}
                  stroke={stroke}
                  strokeWidth={isActive ? strokeUnit * 2 : strokeUnit * 1.2}
                  strokeDasharray={
                    isDetached && !isOverlapping ? `${strokeUnit * 3} ${strokeUnit * 2}` : undefined
                  }
                />
                <text
                  x={centroid.xFt}
                  y={centroid.yFt}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fontSize={labelFontSize}
                  fontWeight={700}
                  fill="#0f172a"
                  pointerEvents="none"
                >
                  {zone.label}
                </text>
              </g>
            );
          })}
          {facilityNodes.map((n) => renderFacilityMarker(n, markerScale, labelFontSize))}
        </svg>
        <p className="afss-cad-preview-hint">
          Total Footprint:{" "}
          <strong>
            {formatAreaShort(
              boundaries.reduce((sum, z) => sum + computePolygonAreaFt2(z.verticesFt), 0),
              displayUnitSystem,
            )}
          </strong>
          {hasOverlap
            ? " · Overlapping zones detected"
            : hasDetached
              ? " · Detached zone gap > 1.5 ft"
              : " · Zones aligned"}
        </p>
      </div>

      <div className="afss-cad-preview-card__footer afss-cad-preview-card__footer--split">
        <button
          type="button"
          data-testid="btn-preview-add-zone"
          className="afss-cad-mode-btn"
          onClick={handleQuickAddZone}
        >
          + Add Zone
        </button>
        <button
          type="button"
          data-testid="btn-open-zone-assembly-modal"
          className="afss-btn-open-editor"
          onClick={() => openCadModal("ZONE_ASSEMBLY", activeId ?? undefined)}
        >
          Open Assembly Editor
        </button>
      </div>
    </section>
  );
}

export function ZoneAssemblyModalEditor() {
  const idPrefix = useId().replace(/:/g, "");
  const gridPatternId = idPrefix;
  const majorPatternId = `${gridPatternId}-major`;
  const ceilingInputId = `${idPrefix}-ceiling`;
  const floorElevInputId = `${idPrefix}-floor-elev`;
  const storageHeightInputId = `${idPrefix}-storage-height`;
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
  const pushCanvasUndoSnapshot = useAFSSStore((s) => s.pushCanvasUndoSnapshot);
  const addCanvasZoneBoundary = useAFSSStore((s) => s.addCanvasZoneBoundary);
  const deleteCanvasZoneBoundary = useAFSSStore((s) => s.deleteCanvasZoneBoundary);
  const translateCanvasBoundary = useAFSSStore((s) => s.translateCanvasBoundary);
  const rotateCanvasBoundary = useAFSSStore((s) => s.rotateCanvasBoundary);
  const updateCanvasBoundary = useAFSSStore((s) => s.updateCanvasBoundary);
  const updateZoneCadMeta = useAFSSStore((s) => s.updateZoneCadMeta);
  const openCadModal = useAFSSStore((s) => s.openCadModal);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);
  const redoCanvasGraphChange = useAFSSStore((s) => s.redoCanvasGraphChange);
  const revertCadModalChanges = useAFSSStore((s) => s.revertCadModalChanges);
  const closeCadModal = useAFSSStore((s) => s.closeCadModal);

  const isOpen = activeCadModal === "ZONE_ASSEMBLY";
  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const boundaries = graphNetwork?.boundaries?.length ? graphNetwork.boundaries : FALLBACK_ZONES;
  const facilityNodes = useMemo(
    () =>
      graphNetwork
        ? graphNetwork.nodes.filter(
            (n) =>
              n.kind === "PUMP_ROOM" ||
              n.kind === "CISTERN" ||
              n.kind === "RISER_TOP" ||
              n.kind === "RISER_BASE" ||
              n.kind === "SUPPLY",
          )
        : [],
    [graphNetwork],
  );
  const activeBoundary =
    boundaries.find((b) => b.id === activeBoundaryId) ?? boundaries[0] ?? FALLBACK_ZONES[0];
  const activeMeta = zoneCadMetaById[activeBoundary.id] ?? {
    footprintMode: "BOX" as const,
    rotationDeg: 0,
    floorElevFt: 0,
    storageHeightFt: 0,
  };

  const [magneticSnapEnabled, setMagneticSnapEnabled] = useState(true);
  const [customRotDraft, setCustomRotDraft] = useState<string>(String(Math.round(activeMeta.rotationDeg)));
  const [pointerRawWorld, setPointerRawWorld] = useState<Point2DFt | null>(null);
  const [snapGuideLine, setSnapGuideLine] = useState<{ from: Point2DFt; to: Point2DFt } | null>(null);
  const [stageSize, setStageSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 640,
  });
  const [baseViewBox, setBaseViewBox] = useState<ViewBoxRect>(() =>
    computeAssemblyViewBox(boundaries, facilityNodes),
  );

  const dragZoneRef = useRef<{
    zoneId: string;
    startWorld: Point2DFt;
    initialVertices: Point2DFt[];
    lastAppliedOffset: { dxFt: number; dyFt: number };
    hasPushedUndo: boolean;
  } | null>(null);
  const panRef = useRef<{ lastClientX: number; lastClientY: number } | null>(null);
  const latestSceneRef = useRef({ boundaries, facilityNodes });
  latestSceneRef.current = { boundaries, facilityNodes };

  useEffect(() => {
    setCustomRotDraft(String(Math.round(activeMeta.rotationDeg * 10) / 10));
  }, [activeMeta.rotationDeg]);

  useEffect(() => {
    if (!isOpen) {
      dragZoneRef.current = null;
      panRef.current = null;
      setPointerRawWorld(null);
      setSnapGuideLine(null);
      return;
    }
    const latest = latestSceneRef.current;
    setBaseViewBox(computeAssemblyViewBox(latest.boundaries, latest.facilityNodes));
  }, [isOpen]);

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

  const snapStepFt = getAssemblySnapStepFt(displayUnitSystem, canvasSnapMode);
  const vertexSnapRadiusFt = Math.max(0.75, effectiveViewBox.width * 0.02);

  const diagnostics = useMemo(() => computeAssemblyDiagnostics(boundaries), [boundaries]);

  const handleCancelActiveStep = useCallback(() => {
    if (dragZoneRef.current) {
      const drag = dragZoneRef.current;
      const { dxFt, dyFt } = drag.lastAppliedOffset;
      if (Math.abs(dxFt) > 1e-6 || Math.abs(dyFt) > 1e-6) {
        translateCanvasBoundary(drag.zoneId, -dxFt, -dyFt, false);
      }
      dragZoneRef.current = null;
      setSnapGuideLine(null);
      return true;
    }
    return false;
  }, [translateCanvasBoundary]);

  const handleFitView = () => {
    setBaseViewBox(computeAssemblyViewBox(boundaries, facilityNodes));
  };

  const handleSvgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!isOpen) return;
    if (e.button === undefined || e.button === 1 || e.button === 0) {
      const rawWorld = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, effectiveViewBox);
      setPointerRawWorld(rawWorld);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      panRef.current = { lastClientX: e.clientX, lastClientY: e.clientY };
    }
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

    const rawWorld = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, effectiveViewBox);
    setPointerRawWorld(rawWorld);

    const drag = dragZoneRef.current;
    if (drag) {
      const rawDx = rawWorld.xFt - drag.startWorld.xFt;
      const rawDy = rawWorld.yFt - drag.startWorld.yFt;

      let targetDx = rawDx;
      let targetDy = rawDy;
      let guide: { from: Point2DFt; to: Point2DFt } | null = null;

      if (!e.altKey) {
        let matchedMagnetic = false;
        if (magneticSnapEnabled) {
          let bestDist = Number.POSITIVE_INFINITY;
          let bestDx = rawDx;
          let bestDy = rawDy;
          let bestFrom: Point2DFt | null = null;
          let bestTo: Point2DFt | null = null;

          const otherZones = boundaries.filter((b) => b.id !== drag.zoneId);
          for (const v of drag.initialVertices) {
            const candX = v.xFt + rawDx;
            const candY = v.yFt + rawDy;
            for (const other of otherZones) {
              for (const ov of other.verticesFt) {
                const dist = Math.hypot(ov.xFt - candX, ov.yFt - candY);
                if (dist <= vertexSnapRadiusFt && dist < bestDist) {
                  bestDist = dist;
                  bestDx = ov.xFt - v.xFt;
                  bestDy = ov.yFt - v.yFt;
                  bestFrom = { xFt: candX, yFt: candY };
                  bestTo = { xFt: ov.xFt, yFt: ov.yFt };
                }
              }
            }
          }

          if (bestFrom && bestTo) {
            matchedMagnetic = true;
            targetDx = bestDx;
            targetDy = bestDy;
            guide = { from: bestFrom, to: bestTo };
          }
        }

        if (!matchedMagnetic && snapStepFt > 0) {
          targetDx = Math.round(rawDx / snapStepFt) * snapStepFt;
          targetDy = Math.round(rawDy / snapStepFt) * snapStepFt;
          const snappedCursor = {
            xFt: drag.startWorld.xFt + targetDx,
            yFt: drag.startWorld.yFt + targetDy,
          };
          if (Math.hypot(snappedCursor.xFt - rawWorld.xFt, snappedCursor.yFt - rawWorld.yFt) > 1e-4) {
            guide = { from: rawWorld, to: snappedCursor };
          }
        }
      }

      setSnapGuideLine(guide);

      const stepDx = targetDx - drag.lastAppliedOffset.dxFt;
      const stepDy = targetDy - drag.lastAppliedOffset.dyFt;
      if (Math.abs(stepDx) > 1e-6 || Math.abs(stepDy) > 1e-6) {
        if (!drag.hasPushedUndo) {
          pushCanvasUndoSnapshot();
          drag.hasPushedUndo = true;
        }
        translateCanvasBoundary(drag.zoneId, stepDx, stepDy, false);
        drag.lastAppliedOffset = { dxFt: targetDx, dyFt: targetDy };
      }
      return;
    }

    // Hover snap preview when not dragging
    const otherVertices = boundaries.flatMap((b) => b.verticesFt);
    const hoverSnap = resolveSnappedPoint({
      rawWorld,
      snapStepFt,
      altKeyPressed: e.altKey,
      snapVertices: magneticSnapEnabled ? otherVertices : [],
      vertexSnapRadiusFt,
    });
    if (hoverSnap.isOffsetFromRaw) {
      setSnapGuideLine({ from: rawWorld, to: hoverSnap.snappedWorld });
    } else {
      setSnapGuideLine(null);
    }
  };

  const handleSvgPointerUp = () => {
    panRef.current = null;
    dragZoneRef.current = null;
    setSnapGuideLine(null);
  };

  const commitCustomRotation = (rawStr: string) => {
    const val = Number(rawStr.trim());
    if (Number.isFinite(val)) {
      rotateCanvasBoundary(activeBoundary.id, val);
    }
  };

  const minorGridFt = displayUnitSystem === "SI" ? 0.5 / FT_TO_M : 1.0;
  const majorGridFt = minorGridFt * 5;
  const strokeUnit = Math.max(0.06, effectiveViewBox.width * 0.0022);
  const crosshairDotRadius = Math.max(0.18, effectiveViewBox.width * 0.005);
  const markerScale = Math.max(0.55, effectiveViewBox.width * 0.011);
  const fontSizeWorld = Math.max(0.75, effectiveViewBox.width * 0.018);

  const toolbarSlot = (
    <div className="afss-cad-toolbar-row" role="toolbar" aria-label="Zone Assembly CAD Tools">
      <div className="afss-cad-toolbar-group">
        <button
          type="button"
          data-testid="btn-assembly-grid-snap"
          onClick={() => {
            const next: CanvasSnapMode =
              canvasSnapMode === "STANDARD" ? "FINE" : canvasSnapMode === "FINE" ? "FREE" : "STANDARD";
            setCanvasSnapMode(next);
          }}
          className="afss-cad-tool-btn"
        >
          Grid: {getAssemblySnapLabel(displayUnitSystem, canvasSnapMode)}
        </button>
        <button
          type="button"
          data-testid="btn-assembly-magnetic-snap"
          aria-pressed={magneticSnapEnabled}
          onClick={() => setMagneticSnapEnabled((prev) => !prev)}
          className={`afss-cad-tool-btn ${magneticSnapEnabled ? "is-active" : ""}`}
        >
          Vertex Snap: {magneticSnapEnabled ? "ON" : "OFF"}
        </button>
        <button
          type="button"
          data-testid="btn-assembly-fit-view"
          onClick={handleFitView}
          className="afss-cad-tool-btn"
        >
          Fit View
        </button>
      </div>

      <div className="afss-cad-toolbar-group">
        {diagnostics.overlapPairs.length > 0 ? (
          <span
            data-testid="assembly-overlap-warning"
            role="alert"
            className="afss-badge afss-badge--md afss-badge--block"
          >
            Overlap Detected ({diagnostics.overlapPairs.length})
          </span>
        ) : null}
        {diagnostics.detachedZoneIds.length > 0 ? (
          <output
            data-testid="assembly-detached-warning"
            className="afss-badge afss-badge--md afss-badge--warn"
          >
            Detached Zones ({diagnostics.detachedZoneIds.length})
          </output>
        ) : null}
      </div>
    </div>
  );

  const inspectorSlot = (
    <div className="afss-cad-inspector-stack">
      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Zones ({boundaries.length})</h3>
        <div className="afss-cad-btn-row">
          <button
            type="button"
            data-testid="btn-assembly-add-zone"
            onClick={() => addCanvasZoneBoundary()}
            className="afss-cad-sidebar-btn afss-cad-sidebar-btn--primary"
          >
            + Add Fire Zone
          </button>
          <button
            type="button"
            data-testid="btn-assembly-delete-zone"
            disabled={boundaries.length <= 1}
            onClick={() => deleteCanvasZoneBoundary(activeBoundary.id)}
            className="afss-cad-sidebar-btn afss-cad-sidebar-btn--danger"
          >
            Delete Zone
          </button>
        </div>

        <div className="afss-cad-zone-chip-list">
          {boundaries.map((z) => {
            const isSelected = z.id === activeBoundary.id;
            const isOverlap = diagnostics.overlappingZoneIds.has(z.id);
            const isDetached = diagnostics.detachedZoneIdSet.has(z.id);
            return (
              <button
                type="button"
                key={`sidebar-zone-${z.id}`}
                onClick={() => setActiveBoundaryId(z.id)}
                className={`afss-cad-zone-chip ${isSelected ? "is-selected" : ""}`}
              >
                <span>{z.label}</span>
                <span className="afss-cad-zone-chip__meta">
                  {formatAreaShort(computePolygonAreaFt2(z.verticesFt), displayUnitSystem)}
                  {isOverlap ? " · Overlap" : isDetached ? " · Detached" : ""}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Active Zone Properties</h3>
        <label className="afss-cad-field">
          <span>Zone Label</span>
          <input
            type="text"
            data-testid="input-assembly-zone-label"
            value={activeBoundary.label}
            onChange={(e) => updateCanvasBoundary(activeBoundary.id, { label: e.target.value })}
            className="afss-cad-text-input"
          />
        </label>

        <div className="afss-cad-field">
          <span>Rotation ({Math.round(activeMeta.rotationDeg)}°)</span>
          <div className="afss-cad-rot-row">
            {([0, 90, 180, 270] as const).map((deg) => (
              <button
                key={`rot-${deg}`}
                type="button"
                data-testid={`btn-zone-rot-${deg}`}
                aria-pressed={Math.abs(activeMeta.rotationDeg - deg) < 0.5}
                onClick={() => rotateCanvasBoundary(activeBoundary.id, deg)}
                className={`afss-cad-mini-btn ${
                  Math.abs(activeMeta.rotationDeg - deg) < 0.5 ? "is-active" : ""
                }`}
              >
                {deg}°
              </button>
            ))}
            <input
              type="number"
              data-testid="input-zone-rot-custom"
              aria-label="Custom Rotation Degrees"
              value={customRotDraft}
              min={0}
              max={360}
              step={1}
              onChange={(e) => {
                setCustomRotDraft(e.target.value);
                commitCustomRotation(e.target.value);
              }}
              onBlur={() => commitCustomRotation(customRotDraft)}
              className="afss-cad-rot-input"
            />
          </div>
        </div>

        <div className="afss-cad-field-grid">
          <div className="afss-cad-field">
            <label htmlFor={ceilingInputId}>Ceiling Height ({displayUnitSystem === "SI" ? "m" : "ft"})</label>
            <UnitNumericInput
              id={ceilingInputId}
              data-testid="input-assembly-ceiling"
              valueUS={activeBoundary.ceilingHeightFt}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              minUS={4}
              strictMin
              onCommitUS={(val) => {
                if (val !== undefined) {
                  updateCanvasBoundary(activeBoundary.id, { ceilingHeightFt: val });
                }
              }}
            />
          </div>
          <div className="afss-cad-field">
            <label htmlFor={floorElevInputId}>
              Floor Elevation ({displayUnitSystem === "SI" ? "m" : "ft"})
            </label>
            <UnitNumericInput
              id={floorElevInputId}
              data-testid="input-assembly-floor-elev"
              valueUS={activeMeta.floorElevFt}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              onCommitUS={(val) => {
                updateZoneCadMeta(activeBoundary.id, { floorElevFt: val ?? 0 });
              }}
            />
          </div>
          <div className="afss-cad-field">
            <label htmlFor={storageHeightInputId}>
              Storage Top Height ({displayUnitSystem === "SI" ? "m" : "ft"})
            </label>
            <UnitNumericInput
              id={storageHeightInputId}
              data-testid="input-assembly-storage-height"
              valueUS={activeMeta.storageHeightFt}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              minUS={0}
              onCommitUS={(val) => {
                updateZoneCadMeta(activeBoundary.id, { storageHeightFt: Math.max(0, val ?? 0) });
              }}
            />
          </div>
        </div>

        <button
          type="button"
          data-testid="btn-assembly-edit-polyline"
          onClick={() => openCadModal("ROOM_POLYLINE", activeBoundary.id)}
          className="afss-cad-sidebar-btn"
        >
          Edit Zone Polyline
        </button>
      </div>

      <div className="afss-cad-inspector-section">
        <h3 className="afss-cad-inspector-heading">Overlap &amp; Adjacency Diagnostics</h3>
        <div className="afss-cad-card-list">
          {diagnostics.overlapPairs.length === 0 && diagnostics.detachedZoneIds.length === 0 ? (
            <div className="afss-cad-diag-ok">
              All {boundaries.length} zones are properly positioned with zero overlaps and valid adjacency.
            </div>
          ) : null}
          {diagnostics.overlapPairs.map(({ a, b }) => (
            <div key={`ov-${a.id}-${b.id}`} className="afss-cad-diag-item is-error">
              <strong>Overlap:</strong> {a.label} intersects {b.label}. Drag one zone apart to clear.
            </div>
          ))}
          {diagnostics.detachedZoneIds.map((id) => {
            const z = boundaries.find((item) => item.id === id);
            return (
              <div key={`det-${id}`} className="afss-cad-diag-item is-warn">
                <strong>Detached:</strong> {z?.label ?? id} is &gt; 1.5 ft from the main footprint cluster.
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );

  return (
    <CanvasEditorModal
      isOpen={isOpen}
      modalTestId="cad-modal-zone-assembly"
      title="Multi-Zone Floorplan Assembly CAD Editor"
      contextSubtitle={`${boundaries.length} ${boundaries.length === 1 ? "Zone" : "Zones"} · Active: ${activeBoundary.label}`}
      canUndo={graphUndoStack.length > 0}
      canRedo={graphRedoStack.length > 0}
      canRevert={modalRevertSnapshot !== null}
      onUndo={undoCanvasGraphChange}
      onRedo={redoCanvasGraphChange}
      onRevert={() => {
        dragZoneRef.current = null;
        setSnapGuideLine(null);
        revertCadModalChanges();
      }}
      onDone={() => {
        dragZoneRef.current = null;
        setSnapGuideLine(null);
        closeCadModal();
      }}
      onCancelActiveStep={handleCancelActiveStep}
      toolbarSlot={toolbarSlot}
      inspectorSlot={inspectorSlot}
    >
      <div ref={stageContainerRef} className="afss-cad-stage-viewport">
        <svg
          ref={svgRef}
          data-testid="zone-assembly-modal-svg"
          viewBox={`${effectiveViewBox.minX} ${effectiveViewBox.minY} ${effectiveViewBox.width} ${effectiveViewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="afss-cad-modal-svg"
          onPointerDown={handleSvgPointerDown}
          onPointerMove={handleSvgPointerMove}
          onPointerUp={handleSvgPointerUp}
          onPointerCancel={handleSvgPointerUp}
        >
          <title>Multi-Zone Assembly CAD Editor Stage</title>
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

          {/* Draggable zone polygons */}
          {boundaries.map((zone) => {
            const isActive = zone.id === activeBoundary.id;
            const isOverlapping = diagnostics.overlappingZoneIds.has(zone.id);
            const isDetached = diagnostics.detachedZoneIdSet.has(zone.id);
            const centroid = computePolygonCentroid(zone.verticesFt);
            const areaFt2 = computePolygonAreaFt2(zone.verticesFt);
            const meta = zoneCadMetaById[zone.id];

            const fill = isOverlapping
              ? "#fecaca"
              : isDetached
                ? "#fde68a"
                : isActive
                  ? "#bfdbfe"
                  : "#e2e8f0";
            const stroke = isOverlapping
              ? "#b91c1c"
              : isDetached
                ? "#b45309"
                : isActive
                  ? "#1d4ed8"
                  : "#475569";

            return (
              <g
                key={`modal-zone-${zone.id}`}
                data-testid={`assembly-zone-polygon-${zone.id}`}
                style={{ cursor: "move" }}
                onPointerDown={(e) => {
                  if (e.button !== undefined && e.button !== 0) return;
                  e.stopPropagation();
                  svgRef.current?.setPointerCapture?.(e.pointerId);
                  setActiveBoundaryId(zone.id);
                  const startWorld = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, effectiveViewBox);
                  setPointerRawWorld(startWorld);
                  dragZoneRef.current = {
                    zoneId: zone.id,
                    startWorld,
                    initialVertices: zone.verticesFt.map((v) => ({ ...v })),
                    lastAppliedOffset: { dxFt: 0, dyFt: 0 },
                    hasPushedUndo: false,
                  };
                }}
              >
                <polygon
                  points={zone.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ")}
                  fill={fill}
                  fillOpacity={0.62}
                  stroke={stroke}
                  strokeWidth={isActive ? strokeUnit * 2.4 : strokeUnit * 1.5}
                  strokeDasharray={
                    isDetached && !isOverlapping ? `${strokeUnit * 4} ${strokeUnit * 2}` : undefined
                  }
                />
                <text
                  x={centroid.xFt}
                  y={centroid.yFt - fontSizeWorld * 0.55}
                  textAnchor="middle"
                  fontSize={fontSizeWorld * 1.05}
                  fontWeight={700}
                  fill="#0f172a"
                  stroke="#ffffff"
                  strokeWidth={fontSizeWorld * 0.22}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {zone.label}
                </text>
                <text
                  x={centroid.xFt}
                  y={centroid.yFt + fontSizeWorld * 0.65}
                  textAnchor="middle"
                  fontSize={fontSizeWorld * 0.82}
                  fontWeight={600}
                  fill="#334155"
                  stroke="#ffffff"
                  strokeWidth={fontSizeWorld * 0.18}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {formatAreaShort(areaFt2, displayUnitSystem)} · H:{" "}
                  {formatLengthShort(zone.ceilingHeightFt, displayUnitSystem)}
                  {meta && Math.abs(meta.rotationDeg) > 0.1 ? ` · ${Math.round(meta.rotationDeg)}°` : ""}
                </text>
              </g>
            );
          })}

          {/* Pump Room, Cistern & Riser Markers */}
          {facilityNodes.map((n) => renderFacilityMarker(n, markerScale, fontSizeWorld))}

          {/* Snap guide line */}
          {snapGuideLine ? (
            <g pointerEvents="none">
              <line
                data-testid="assembly-snap-guide"
                x1={snapGuideLine.from.xFt}
                y1={snapGuideLine.from.yFt}
                x2={snapGuideLine.to.xFt}
                y2={snapGuideLine.to.yFt}
                stroke="#b45309"
                strokeWidth={strokeUnit * 1.3}
                strokeDasharray={`${strokeUnit * 2.5} ${strokeUnit * 2}`}
              />
              <circle
                cx={snapGuideLine.to.xFt}
                cy={snapGuideLine.to.yFt}
                r={crosshairDotRadius * 1.4}
                fill="none"
                stroke="#b45309"
                strokeWidth={strokeUnit * 1.4}
              />
            </g>
          ) : null}

          {/* Raw-cursor CAD crosshair */}
          {pointerRawWorld ? (
            <g data-testid="assembly-raw-crosshair" pointerEvents="none">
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
                data-testid="assembly-raw-crosshair-dot"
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

        <div className="afss-cad-hud">
          <span>
            <strong>Drag any zone</strong> to reposition · Magnetic vertex-to-vertex wall snap · Hold Alt for
            Free Drag
          </span>
          {pointerRawWorld ? (
            <span>
              <strong>Cursor:</strong> ({formatLengthShort(pointerRawWorld.xFt, displayUnitSystem)},{" "}
              {formatLengthShort(pointerRawWorld.yFt, displayUnitSystem)})
            </span>
          ) : null}
        </div>
      </div>
    </CanvasEditorModal>
  );
}
