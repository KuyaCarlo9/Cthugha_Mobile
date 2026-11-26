import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { FT_TO_M } from "../../engine/units";
import type { GraphEdge, GraphNode, RoomPolygon } from "../../schema/afss.schema";
import { type CanvasSnapMode, type DisplayUnitSystem, useAFSSStore } from "../../store/useAFSSStore";
import {
  formatLength,
  formatPipeNominal,
  formatRatedFlow,
  formatRatedPressure,
  formatTankVolume,
} from "../outputs/formatters";

interface ViewBoxRect {
  minX: number;
  minY: number;
  width: number;
  height: number;
}

const DEFAULT_VIEWBOX: ViewBoxRect = {
  minX: -12,
  minY: -12,
  width: 84,
  height: 64,
};

const MIN_VIEW_WIDTH_FT = 8;
const MAX_VIEW_WIDTH_FT = 1200;

export function getSnapStepFt(unitSystem: DisplayUnitSystem, snapMode: CanvasSnapMode): number {
  if (snapMode === "FREE") {
    return 0;
  }
  if (unitSystem === "SI") {
    return snapMode === "FINE" ? 0.25 / FT_TO_M : 0.5 / FT_TO_M;
  }
  return snapMode === "FINE" ? 0.5 : 1.0;
}

export function snapCoordFt(valFt: number, stepFt: number): number {
  if (!Number.isFinite(valFt)) return 0;
  if (stepFt <= 0) {
    return Math.round(valFt * 1000) / 1000;
  }
  return Math.round(valFt / stepFt) * stepFt;
}

function computeSceneBounds(nodes: GraphNode[], boundaries: RoomPolygon[]): ViewBoxRect {
  const xs: number[] = [];
  const ys: number[] = [];

  for (const n of nodes) {
    if (Number.isFinite(n.xFt) && Number.isFinite(n.yFt)) {
      xs.push(n.xFt);
      ys.push(n.yFt);
    }
  }
  for (const b of boundaries) {
    for (const v of b.verticesFt) {
      if (Number.isFinite(v.xFt) && Number.isFinite(v.yFt)) {
        xs.push(v.xFt);
        ys.push(v.yFt);
      }
    }
  }

  if (xs.length === 0 || ys.length === 0) {
    return DEFAULT_VIEWBOX;
  }

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);

  const spanX = Math.max(20, maxX - minX);
  const spanY = Math.max(16, maxY - minY);
  const padX = Math.max(8, spanX * 0.22);
  const padY = Math.max(8, spanY * 0.25);

  return {
    minX: minX - padX,
    minY: minY - padY,
    width: spanX + padX * 2,
    height: spanY + padY * 2,
  };
}

function clientToWorldFt(
  svgEl: SVGSVGElement | null,
  clientX: number,
  clientY: number,
  viewBox: ViewBoxRect,
): { xFt: number; yFt: number } {
  if (!svgEl) {
    return {
      xFt: viewBox.minX + viewBox.width / 2,
      yFt: viewBox.minY + viewBox.height / 2,
    };
  }

  const ctm = typeof svgEl.getScreenCTM === "function" ? svgEl.getScreenCTM() : null;
  if (ctm && typeof svgEl.createSVGPoint === "function") {
    try {
      const pt = svgEl.createSVGPoint();
      pt.x = clientX;
      pt.y = clientY;
      const world = pt.matrixTransform(ctm.inverse());
      if (Number.isFinite(world.x) && Number.isFinite(world.y)) {
        return { xFt: world.x, yFt: world.y };
      }
    } catch {
      // Fallback to linear bounding-rect projection when CTM is non-invertible
    }
  }

  const rect = svgEl.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    return {
      xFt: viewBox.minX + ((clientX - rect.left) / rect.width) * viewBox.width,
      yFt: viewBox.minY + ((clientY - rect.top) / rect.height) * viewBox.height,
    };
  }

  return {
    xFt: viewBox.minX + viewBox.width / 2,
    yFt: viewBox.minY + viewBox.height / 2,
  };
}

function getEdgeGroupStroke(group: GraphEdge["group"]): string {
  switch (group) {
    case "BRANCH":
      return "#0284c7";
    case "CROSS_MAIN":
      return "#1d4ed8";
    case "FEED_MAIN":
      return "#7c3aed";
    case "RISER":
      return "#0f766e";
  }
}

function getPolygonAnchor(room: RoomPolygon): { xFt: number; yFt: number } {
  if (room.verticesFt.length === 0) {
    return { xFt: 0, yFt: 0 };
  }
  const minX = Math.min(...room.verticesFt.map((v) => v.xFt));
  const minY = Math.min(...room.verticesFt.map((v) => v.yFt));
  return { xFt: minX, yFt: minY };
}

export function LayoutCanvas25D() {
  const gridPatternId = useId().replace(/:/g, "");
  const majorGridPatternId = `${gridPatternId}-major`;
  const svgRef = useRef<SVGSVGElement | null>(null);

  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const canvasTool = useAFSSStore((s) => s.canvasTool);
  const selectedCanvasNodeId = useAFSSStore((s) => s.selectedCanvasNodeId);
  const selectedCanvasEdgeId = useAFSSStore((s) => s.selectedCanvasEdgeId);
  const canvasSnapMode = useAFSSStore((s) => s.canvasSnapMode);
  const canvasShowFlowArrows = useAFSSStore((s) => s.canvasShowFlowArrows);
  const canvasShowPipeLabels = useAFSSStore((s) => s.canvasShowPipeLabels);
  const canvasShowSpatialFlags = useAFSSStore((s) => s.canvasShowSpatialFlags);
  const canvasUnderlay = useAFSSStore((s) => s.canvasUnderlay);
  const graphUndoStack = useAFSSStore((s) => s.graphUndoStack);

  const moveCanvasNode = useAFSSStore((s) => s.moveCanvasNode);
  const addCanvasNode = useAFSSStore((s) => s.addCanvasNode);
  const addCanvasEdge = useAFSSStore((s) => s.addCanvasEdge);
  const setSelectedCanvasNodeId = useAFSSStore((s) => s.setSelectedCanvasNodeId);
  const setSelectedCanvasEdgeId = useAFSSStore((s) => s.setSelectedCanvasEdgeId);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);

  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const isGraph = graphNetwork !== null;
  const nodes: GraphNode[] = graphNetwork ? graphNetwork.nodes : [];
  const edges: GraphEdge[] = graphNetwork ? graphNetwork.edges : [];
  const boundaries: RoomPolygon[] = graphNetwork ? (graphNetwork.boundaries ?? []) : [];

  const sceneBounds = useMemo(() => computeSceneBounds(nodes, boundaries), [nodes, boundaries]);
  const [viewBox, setViewBox] = useState<ViewBoxRect>(sceneBounds);
  const [hasUserCamera, setHasUserCamera] = useState(false);

  const [dragState, setDragState] = useState<{
    mode: "NODE" | "PAN";
    nodeId?: string;
    panOriginWorld?: { xFt: number; yFt: number };
    panStartClient?: { x: number; y: number };
    panStartViewBox?: ViewBoxRect;
  } | null>(null);

  const [pendingPipeFromId, setPendingPipeFromId] = useState<string | null>(null);
  const [pointerWorld, setPointerWorld] = useState<{ xFt: number; yFt: number } | null>(null);
  const [underlayNaturalSize, setUnderlayNaturalSize] = useState<{
    dataUrl: string;
    widthPx: number;
    heightPx: number;
  } | null>(null);

  useEffect(() => {
    if (!canvasUnderlay?.dataUrl) {
      setUnderlayNaturalSize(null);
      return;
    }
    let cancelled = false;
    const img = new window.Image();
    img.onload = () => {
      if (!cancelled && img.naturalWidth > 0 && img.naturalHeight > 0) {
        setUnderlayNaturalSize({
          dataUrl: canvasUnderlay.dataUrl,
          widthPx: img.naturalWidth,
          heightPx: img.naturalHeight,
        });
      }
    };
    img.src = canvasUnderlay.dataUrl;
    return () => {
      cancelled = true;
    };
  }, [canvasUnderlay?.dataUrl]);

  const activePendingPipeFromId = canvasTool === "DRAW_PIPE" ? pendingPipeFromId : null;

  useEffect(() => {
    if (!activePendingPipeFromId) return;
    const handleEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setPendingPipeFromId(null);
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [activePendingPipeFromId]);

  useEffect(() => {
    const handleUndoKeyDown = (e: globalThis.KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.key.toLowerCase() !== "z") return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) {
        return;
      }
      if (useAFSSStore.getState().graphUndoStack.length > 0) {
        e.preventDefault();
        undoCanvasGraphChange();
      }
    };
    window.addEventListener("keydown", handleUndoKeyDown);
    return () => window.removeEventListener("keydown", handleUndoKeyDown);
  }, [undoCanvasGraphChange]);

  const activeViewBox = hasUserCamera ? viewBox : sceneBounds;
  const snapStepFt = getSnapStepFt(displayUnitSystem, canvasSnapMode);
  const gridStepFt = snapStepFt > 0 ? snapStepFt : displayUnitSystem === "SI" ? 0.5 / FT_TO_M : 1.0;

  const zoomBy = useCallback(
    (factor: number) => {
      setHasUserCamera(true);
      setViewBox((prev) => {
        const base = hasUserCamera ? prev : sceneBounds;
        const nextW = Math.max(MIN_VIEW_WIDTH_FT, Math.min(MAX_VIEW_WIDTH_FT, base.width * factor));
        const ratio = nextW / base.width;
        const nextH = base.height * ratio;
        const cx = base.minX + base.width / 2;
        const cy = base.minY + base.height / 2;
        return {
          minX: cx - nextW / 2,
          minY: cy - nextH / 2,
          width: nextW,
          height: nextH,
        };
      });
    },
    [hasUserCamera, sceneBounds],
  );

  const handleFitView = useCallback(() => {
    setHasUserCamera(false);
    setViewBox(sceneBounds);
  }, [sceneBounds]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);

  const unconnectedNodeIds = useMemo(() => {
    const connected = new Set<string>();
    for (const e of edges) {
      connected.add(e.fromNodeId);
      connected.add(e.toNodeId);
    }
    return nodes.filter((n) => !connected.has(n.id)).map((n) => n.id);
  }, [nodes, edges]);

  const hydraulicStepByEdgeId = useMemo(() => {
    const map = new Map<string, NonNullable<typeof lastResult.payload>["hydraulicSteps"][number]>();
    for (const row of lastResult.payload?.hydraulicSteps ?? []) {
      map.set(row.edgeId, row);
    }
    return map;
  }, [lastResult]);

  const groupedViolations = useMemo(() => {
    const map = new Map<
      string,
      {
        elementId: string;
        messages: string[];
        hasError: boolean;
      }
    >();
    for (const v of lastResult.payload?.spatialViolations ?? []) {
      const existing = map.get(v.elementId);
      if (existing) {
        existing.messages.push(v.message);
        if (v.severity === "ERROR") existing.hasError = true;
      } else {
        map.set(v.elementId, {
          elementId: v.elementId,
          messages: [v.message],
          hasError: v.severity === "ERROR",
        });
      }
    }
    return Array.from(map.values());
  }, [lastResult]);

  const flaggedRoomIds = useMemo(() => {
    const set = new Set<string>();
    for (const v of lastResult.payload?.spatialViolations ?? []) {
      set.add(v.elementId);
    }
    return set;
  }, [lastResult]);

  const handlePlaceNodeAt = (rawXFt: number, rawYFt: number) => {
    const xFt = snapCoordFt(rawXFt, snapStepFt);
    const yFt = snapCoordFt(rawYFt, snapStepFt);

    const defaultSprinklerZ =
      boundaries[0]?.ceilingHeightFt ?? nodes.find((n) => n.kind === "SPRINKLER")?.zFt ?? 12;

    if (canvasTool === "ADD_SPRINKLER") {
      addCanvasNode({
        kind: "SPRINKLER",
        xFt,
        yFt,
        zFt: defaultSprinklerZ,
        kFactor: projectInput.kFactor,
      });
    } else if (canvasTool === "ADD_JUNCTION") {
      const defaultJuncZ = nodes.find((n) => n.kind === "JUNCTION")?.zFt ?? defaultSprinklerZ;
      addCanvasNode({
        kind: "JUNCTION",
        xFt,
        yFt,
        zFt: defaultJuncZ,
      });
    } else if (canvasTool === "ADD_STANDPIPE") {
      addCanvasNode({
        kind: "STANDPIPE_OUTLET",
        label: "Standpipe Hose Valve",
        xFt,
        yFt,
        zFt: projectInput.standpipe?.topOutletElevFt ?? defaultSprinklerZ,
        minOperatingPressurePsi: projectInput.standpipe?.topOutletResidualPsi ?? 100,
      });
    } else if (canvasTool === "ADD_PUMP_ROOM") {
      addCanvasNode({
        kind: "PUMP_ROOM",
        label: "Fire Pump Room",
        xFt,
        yFt,
        zFt: 0,
      });
    } else if (canvasTool === "ADD_CISTERN") {
      addCanvasNode({
        kind: "CISTERN",
        label: "Water Storage Cistern",
        xFt,
        yFt,
        zFt: 0,
      });
    }
  };

  const handleSvgPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!isGraph) return;
    const world = clientToWorldFt(svgRef.current, e.clientX, e.clientY, activeViewBox);
    setPointerWorld(world);

    if (
      canvasTool === "ADD_SPRINKLER" ||
      canvasTool === "ADD_JUNCTION" ||
      canvasTool === "ADD_STANDPIPE" ||
      canvasTool === "ADD_PUMP_ROOM" ||
      canvasTool === "ADD_CISTERN"
    ) {
      handlePlaceNodeAt(world.xFt, world.yFt);
      return;
    }

    if (canvasTool === "SELECT") {
      setSelectedCanvasNodeId(null);
      setSelectedCanvasEdgeId(null);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragState({
        mode: "PAN",
        panStartClient: { x: e.clientX, y: e.clientY },
        panStartViewBox: activeViewBox,
      });
    } else if (canvasTool === "DRAW_PIPE") {
      setPendingPipeFromId(null);
    }
  };

  const handleSvgPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const world = clientToWorldFt(svgRef.current, e.clientX, e.clientY, activeViewBox);
    setPointerWorld(world);

    if (!dragState) return;
    if ((e.buttons & 1) === 0) {
      setDragState(null);
      return;
    }

    if (dragState.mode === "NODE" && dragState.nodeId) {
      const nextX = snapCoordFt(world.xFt, snapStepFt);
      const nextY = snapCoordFt(world.yFt, snapStepFt);
      moveCanvasNode(dragState.nodeId, nextX, nextY);
    } else if (
      dragState.mode === "PAN" &&
      dragState.panStartClient &&
      dragState.panStartViewBox &&
      svgRef.current
    ) {
      const rect = svgRef.current.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const dxPx = e.clientX - dragState.panStartClient.x;
        const dyPx = e.clientY - dragState.panStartClient.y;
        const dxFt = (dxPx / rect.width) * dragState.panStartViewBox.width;
        const dyFt = (dyPx / rect.height) * dragState.panStartViewBox.height;
        setHasUserCamera(true);
        setViewBox({
          ...dragState.panStartViewBox,
          minX: dragState.panStartViewBox.minX - dxFt,
          minY: dragState.panStartViewBox.minY - dyFt,
        });
      }
    }
  };

  const handleSvgPointerUp = () => {
    setDragState(null);
  };

  const handleSvgWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    if (e.deltaY === 0) return;
    zoomBy(e.deltaY > 0 ? 1.15 : 0.87);
  };

  const handleNodePointerDown = (e: ReactPointerEvent<SVGGElement>, node: GraphNode) => {
    e.stopPropagation();
    if (canvasTool === "DRAW_PIPE") {
      if (!activePendingPipeFromId) {
        setPendingPipeFromId(node.id);
        setSelectedCanvasNodeId(node.id);
      } else if (activePendingPipeFromId !== node.id) {
        addCanvasEdge(activePendingPipeFromId, node.id);
        setPendingPipeFromId(null);
      } else {
        setPendingPipeFromId(null);
      }
      return;
    }

    if (canvasTool === "SELECT") {
      setSelectedCanvasNodeId(node.id);
      setSelectedCanvasEdgeId(null);
      setHasUserCamera(true);
      setViewBox(activeViewBox);
      e.currentTarget.setPointerCapture?.(e.pointerId);
      setDragState({ mode: "NODE", nodeId: node.id });
    }
  };

  const handleNodeClick = (e: ReactMouseEvent<SVGGElement>, node: GraphNode) => {
    e.stopPropagation();
    if (canvasTool === "SELECT") {
      setSelectedCanvasNodeId(node.id);
      setSelectedCanvasEdgeId(null);
    }
  };

  const handleNodeKeyDown = (e: ReactKeyboardEvent<SVGGElement>, node: GraphNode) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      if (canvasTool === "DRAW_PIPE") {
        if (!activePendingPipeFromId) {
          setPendingPipeFromId(node.id);
          setSelectedCanvasNodeId(node.id);
        } else if (activePendingPipeFromId !== node.id) {
          addCanvasEdge(activePendingPipeFromId, node.id);
          setPendingPipeFromId(null);
        } else {
          setPendingPipeFromId(null);
        }
      } else {
        setSelectedCanvasNodeId(node.id);
        setSelectedCanvasEdgeId(null);
      }
      return;
    }

    const nudgeStep = snapStepFt > 0 ? snapStepFt : displayUnitSystem === "SI" ? 0.5 / FT_TO_M : 1.0;
    let dx = 0;
    let dy = 0;
    if (e.key === "ArrowLeft") dx = -nudgeStep;
    else if (e.key === "ArrowRight") dx = nudgeStep;
    else if (e.key === "ArrowUp") dy = -nudgeStep;
    else if (e.key === "ArrowDown") dy = nudgeStep;
    else return;

    e.preventDefault();
    e.stopPropagation();
    setSelectedCanvasNodeId(node.id);
    const nextX = snapCoordFt(node.xFt + dx, snapStepFt);
    const nextY = snapCoordFt(node.yFt + dy, snapStepFt);
    moveCanvasNode(node.id, nextX, nextY);
  };

  const handleEdgeClick = (e: ReactMouseEvent<SVGGElement>, edge: GraphEdge) => {
    e.stopPropagation();
    setSelectedCanvasEdgeId(edge.id);
    setSelectedCanvasNodeId(null);
  };

  // Scale stroke/label sizes relative to viewBox width so canvas stays crisp across zoom levels
  const scaleUnit = Math.max(0.25, activeViewBox.width / 80);

  const equipment = lastResult.payload?.equipment;
  const cisternDimensions = lastResult.payload?.cisternDimensions;
  const reducerCallouts = lastResult.payload?.reducerCallouts ?? [];

  if (!isGraph) {
    return (
      <section
        data-testid="layout-canvas-25d"
        aria-label="2.5D Hydraulic Layout Canvas"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #cbd5e1",
          borderRadius: "10px",
          padding: "24px",
          textAlign: "center",
          color: "#475569",
          fontSize: "13px",
        }}
      >
        Switch to Graph mode or open the 2.5D Canvas from the workspace to edit nodes, pipes, and room
        polygons spatially.
      </section>
    );
  }

  const pendingFromNode = activePendingPipeFromId ? nodeMap.get(activePendingPipeFromId) : undefined;
  const underlayWidthPx =
    canvasUnderlay && underlayNaturalSize?.dataUrl === canvasUnderlay.dataUrl
      ? underlayNaturalSize.widthPx
      : 800;
  const underlayHeightPx =
    canvasUnderlay && underlayNaturalSize?.dataUrl === canvasUnderlay.dataUrl
      ? underlayNaturalSize.heightPx
      : 600;

  return (
    <section
      data-testid="layout-canvas-25d"
      aria-label="2.5D Hydraulic Layout Canvas"
      style={{
        position: "relative",
        backgroundColor: "#f8fafc",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
        overflow: "hidden",
        minHeight: "520px",
        display: "flex",
        flexDirection: "column",
      }}
    >
      {/* Corner Camera & Status HUD Overlay */}
      <div
        style={{
          position: "absolute",
          top: "10px",
          right: "10px",
          zIndex: 10,
          display: "flex",
          alignItems: "center",
          gap: "4px",
          backgroundColor: "rgba(255, 255, 255, 0.94)",
          border: "1px solid #cbd5e1",
          borderRadius: "8px",
          padding: "4px",
          boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
        }}
      >
        <button
          type="button"
          data-testid="btn-canvas-zoom-in"
          aria-label="Zoom In"
          onClick={() => zoomBy(0.8)}
          style={{
            padding: "4px 9px",
            fontSize: "13px",
            fontWeight: 700,
            border: "1px solid #cbd5e1",
            borderRadius: "5px",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          +
        </button>
        <button
          type="button"
          data-testid="btn-canvas-zoom-out"
          aria-label="Zoom Out"
          onClick={() => zoomBy(1.25)}
          style={{
            padding: "4px 9px",
            fontSize: "13px",
            fontWeight: 700,
            border: "1px solid #cbd5e1",
            borderRadius: "5px",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          -
        </button>
        <button
          type="button"
          data-testid="btn-canvas-zoom-fit"
          onClick={handleFitView}
          style={{
            padding: "4px 9px",
            fontSize: "12px",
            fontWeight: 600,
            border: "1px solid #cbd5e1",
            borderRadius: "5px",
            backgroundColor: "#ffffff",
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          Fit View
        </button>
      </div>

      {/* Floating Canvas Undo Toast (Top-left when deletions can be undone) */}
      {graphUndoStack.length > 0 ? (
        <output
          data-testid="canvas-undo-toast"
          style={{
            position: "absolute",
            top: "10px",
            left: "10px",
            zIndex: 15,
            display: "flex",
            alignItems: "center",
            gap: "8px",
            backgroundColor: "#0f172a",
            color: "#f8fafc",
            border: "1px solid #334155",
            borderRadius: "8px",
            padding: "6px 10px",
            fontSize: "12px",
            boxShadow: "0 4px 12px rgba(15, 23, 42, 0.2)",
          }}
        >
          <span>Deleted graph item</span>
          <button
            type="button"
            data-testid="btn-canvas-undo"
            onClick={undoCanvasGraphChange}
            style={{
              padding: "3px 8px",
              borderRadius: "5px",
              border: "1px solid #38bdf8",
              backgroundColor: "#e0f2fe",
              color: "#0c4a6e",
              fontWeight: 700,
              fontSize: "11px",
              cursor: "pointer",
            }}
          >
            Undo (Ctrl+Z)
          </button>
        </output>
      ) : null}

      {/* Bottom-left coordinate & pipe-draw helper pill */}
      <div
        style={{
          position: "absolute",
          bottom: "10px",
          left: "10px",
          zIndex: 10,
          pointerEvents: "none",
          display: "flex",
          flexDirection: "column",
          gap: "4px",
        }}
      >
        {unconnectedNodeIds.length > 0 ? (
          <div
            data-testid="canvas-topology-hint"
            style={{
              backgroundColor: "#fef3c7",
              color: "#92400e",
              border: "1px solid #f59e0b",
              borderRadius: "6px",
              padding: "3px 9px",
              fontSize: "11px",
              fontWeight: 600,
            }}
          >
            ⚠ Unconnected: {unconnectedNodeIds.slice(0, 3).join(", ")}
            {unconnectedNodeIds.length > 3 ? ` (+${unconnectedNodeIds.length - 3})` : ""} — use Draw Pipe to
            connect
          </div>
        ) : null}
        <div
          style={{
            backgroundColor: "rgba(15, 23, 42, 0.85)",
            color: "#f8fafc",
            borderRadius: "6px",
            padding: "4px 10px",
            fontSize: "11px",
            fontFamily: "var(--afss-font-mono)",
          }}
        >
          {pendingFromNode
            ? `Pipe start: ${pendingFromNode.id} — click target node (Esc to cancel)`
            : pointerWorld
              ? `X: ${formatLength(snapCoordFt(pointerWorld.xFt, snapStepFt), displayUnitSystem)} · Y: ${formatLength(snapCoordFt(pointerWorld.yFt, snapStepFt), displayUnitSystem)}`
              : `Grid: ${canvasSnapMode === "FREE" ? "Free" : formatLength(gridStepFt, displayUnitSystem)}`}
        </div>
      </div>

      <svg
        ref={svgRef}
        data-testid="canvas-25d-svg"
        aria-label="Interactive 2.5D Fire Sprinkler Network Layout"
        viewBox={`${activeViewBox.minX} ${activeViewBox.minY} ${activeViewBox.width} ${activeViewBox.height}`}
        onPointerDown={handleSvgPointerDown}
        onPointerMove={handleSvgPointerMove}
        onPointerUp={handleSvgPointerUp}
        onPointerCancel={handleSvgPointerUp}
        onWheel={handleSvgWheel}
        style={{
          width: "100%",
          height: "540px",
          display: "block",
          touchAction: "none",
          cursor: canvasTool === "SELECT" ? (dragState ? "grabbing" : "grab") : "crosshair",
          userSelect: "none",
        }}
      >
        <defs>
          <marker
            id="afss-flow-arrow-head"
            viewBox="0 0 10 10"
            refX="8"
            refY="5"
            markerWidth="5"
            markerHeight="5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#0369a1" />
          </marker>

          <pattern id={gridPatternId} width={gridStepFt} height={gridStepFt} patternUnits="userSpaceOnUse">
            <path
              d={`M ${gridStepFt} 0 L 0 0 0 ${gridStepFt}`}
              fill="none"
              stroke="#e2e8f0"
              strokeWidth={0.05 * scaleUnit}
            />
          </pattern>

          <pattern
            id={majorGridPatternId}
            width={gridStepFt * 5}
            height={gridStepFt * 5}
            patternUnits="userSpaceOnUse"
          >
            <rect width={gridStepFt * 5} height={gridStepFt * 5} fill={`url(#${gridPatternId})`} />
            <path
              d={`M ${gridStepFt * 5} 0 L 0 0 0 ${gridStepFt * 5}`}
              fill="none"
              stroke="#cbd5e1"
              strokeWidth={0.09 * scaleUnit}
            />
          </pattern>
        </defs>

        {/* Adaptive Snap Grid Background */}
        <rect
          x={activeViewBox.minX - activeViewBox.width}
          y={activeViewBox.minY - activeViewBox.height}
          width={activeViewBox.width * 3}
          height={activeViewBox.height * 3}
          fill={canvasSnapMode === "FREE" ? "#f8fafc" : `url(#${majorGridPatternId})`}
          pointerEvents="none"
        />

        {/* Optional Client-Side Floorplan Underlay */}
        {canvasUnderlay ? (
          <image
            data-testid="canvas-underlay-image"
            href={canvasUnderlay.dataUrl}
            x={canvasUnderlay.offsetXFt}
            y={canvasUnderlay.offsetYFt}
            width={Math.max(1, underlayWidthPx * canvasUnderlay.scaleFtPerPx)}
            height={Math.max(1, underlayHeightPx * canvasUnderlay.scaleFtPerPx)}
            opacity={canvasUnderlay.opacity}
            preserveAspectRatio="none"
            style={{ pointerEvents: "none" }}
          />
        ) : null}

        {/* Room Boundary Polygons */}
        {boundaries.map((room) => {
          const pts = room.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ");
          const anchor = getPolygonAnchor(room);
          const isFlagged = canvasShowSpatialFlags && flaggedRoomIds.has(room.id);
          return (
            <g key={room.id} data-testid={`canvas-boundary-${room.id}`}>
              <polygon
                points={pts}
                fill={isFlagged ? "rgba(239, 68, 68, 0.08)" : "rgba(14, 165, 233, 0.07)"}
                stroke={isFlagged ? "#dc2626" : "#0284c7"}
                strokeWidth={0.18 * scaleUnit}
                strokeDasharray={`${0.6 * scaleUnit} ${0.35 * scaleUnit}`}
                style={{ pointerEvents: "none" }}
              />
              <g transform={`translate(${anchor.xFt + 0.4 * scaleUnit}, ${anchor.yFt + 1.2 * scaleUnit})`}>
                <rect
                  x={0}
                  y={-1.0 * scaleUnit}
                  width={Math.max(11, (room.label.length + 10) * 0.52) * scaleUnit}
                  height={1.35 * scaleUnit}
                  rx={0.25 * scaleUnit}
                  fill="rgba(255, 255, 255, 0.9)"
                  stroke={isFlagged ? "#dc2626" : "#7dd3fc"}
                  strokeWidth={0.07 * scaleUnit}
                />
                <text
                  x={0.35 * scaleUnit}
                  y={0}
                  fontSize={0.85 * scaleUnit}
                  fontWeight={700}
                  fill={isFlagged ? "#991b1b" : "#0c4a6e"}
                >
                  {room.label} · Clg {formatLength(room.ceilingHeightFt, displayUnitSystem)}
                </text>
              </g>
            </g>
          );
        })}

        {/* Rubber-band line while drawing a pipe */}
        {pendingFromNode && pointerWorld ? (
          <line
            x1={pendingFromNode.xFt}
            y1={pendingFromNode.yFt}
            x2={snapCoordFt(pointerWorld.xFt, snapStepFt)}
            y2={snapCoordFt(pointerWorld.yFt, snapStepFt)}
            stroke="#0284c7"
            strokeWidth={0.22 * scaleUnit}
            strokeDasharray={`${0.5 * scaleUnit} ${0.3 * scaleUnit}`}
            style={{ pointerEvents: "none" }}
          />
        ) : null}

        {/* Pipe Edges */}
        {edges.map((edge) => {
          const from = nodeMap.get(edge.fromNodeId);
          const to = nodeMap.get(edge.toNodeId);
          if (!from || !to) return null;

          const isSelected = selectedCanvasEdgeId === edge.id;
          const stepInfo = hydraulicStepByEdgeId.get(edge.id);
          const velStatus = stepInfo?.velocityStatus;
          const strokeColor =
            velStatus === "WARN_32"
              ? "#dc2626"
              : velStatus === "WARN_20"
                ? "#d97706"
                : getEdgeGroupStroke(edge.group);

          const midX = (from.xFt + to.xFt) / 2;
          const midY = (from.yFt + to.yFt) / 2;
          const dx = to.xFt - from.xFt;
          const dy = to.yFt - from.yFt;
          const len2D = Math.hypot(dx, dy);
          const ux = len2D > 1e-6 ? dx / len2D : 1;
          const uy = len2D > 1e-6 ? dy / len2D : 0;

          // Solved flow runs from higher-pressure to lower-pressure (stepToNode -> stepFromNode);
          // fallback for unsolved Tree edges is to -> from (Tree DAG points head -> root).
          const flowUpstream = stepInfo ? (nodeMap.get(stepInfo.toNodeId) ?? to) : to;
          const flowDownstream = stepInfo ? (nodeMap.get(stepInfo.fromNodeId) ?? from) : from;
          const fdx = flowDownstream.xFt - flowUpstream.xFt;
          const fdy = flowDownstream.yFt - flowUpstream.yFt;
          const fLen2D = Math.hypot(fdx, fdy);
          const fux = fLen2D > 1e-6 ? fdx / fLen2D : -ux;
          const fuy = fLen2D > 1e-6 ? fdy / fLen2D : -uy;

          const arrowSize = 0.78 * scaleUnit;
          const arrowTipX = midX + fux * (arrowSize * 0.5);
          const arrowTipY = midY + fuy * (arrowSize * 0.5);
          const arrowBaseX = arrowTipX - fux * arrowSize;
          const arrowBaseY = arrowTipY - fuy * arrowSize;
          const perpX = -fuy * (arrowSize * 0.48);
          const perpY = fux * (arrowSize * 0.48);

          const effectiveNominalIn = stepInfo?.nominalIn ?? edge.nominalIn;

          const deltaZ = from.zFt - to.zFt;
          const hasVerticalChange = Math.abs(deltaZ) >= 0.1;
          const verticalText = hasVerticalChange
            ? `${deltaZ >= 0 ? "↑ +" : "↓ -"}${formatLength(Math.abs(deltaZ), displayUnitSystem)}`
            : "";

          return (
            <g key={edge.id}>
              <g
                data-testid={`canvas-edge-${edge.id}`}
                tabIndex={0}
                // biome-ignore lint/a11y/useSemanticElements: Interactive SVG <g> pipe segment requires role="button" + tabIndex for keyboard selection
                role="button"
                aria-label={`Pipe ${edge.id}: ${edge.fromNodeId} to ${edge.toNodeId}, ${effectiveNominalIn} in`}
                aria-pressed={isSelected}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setSelectedCanvasEdgeId(edge.id);
                  setSelectedCanvasNodeId(null);
                }}
                onClick={(e) => handleEdgeClick(e, edge)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedCanvasEdgeId(edge.id);
                    setSelectedCanvasNodeId(null);
                  }
                }}
                style={{ cursor: "pointer", outline: "none" }}
              >
                {/* Selection halo */}
                {isSelected ? (
                  <line
                    x1={from.xFt}
                    y1={from.yFt}
                    x2={to.xFt}
                    y2={to.yFt}
                    stroke="#f59e0b"
                    strokeWidth={0.62 * scaleUnit}
                    strokeLinecap="round"
                    opacity={0.75}
                  />
                ) : null}

                {/* Color-coded pipe stroke */}
                <line
                  x1={from.xFt}
                  y1={from.yFt}
                  x2={to.xFt}
                  y2={to.yFt}
                  stroke={strokeColor}
                  strokeWidth={
                    (edge.group === "RISER" || edge.group === "FEED_MAIN" ? 0.34 : 0.24) * scaleUnit
                  }
                  strokeLinecap="round"
                />

                {/* Generous transparent hit target */}
                <line
                  x1={from.xFt}
                  y1={from.yFt}
                  x2={to.xFt}
                  y2={to.yFt}
                  stroke="transparent"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                />

                {/* Directional Flow Arrow pointing downstream */}
                {canvasShowFlowArrows && len2D > 0.2 ? (
                  <polygon
                    data-testid={`canvas-flow-arrow-${edge.id}`}
                    points={`${arrowTipX},${arrowTipY} ${arrowBaseX + perpX},${arrowBaseY + perpY} ${arrowBaseX - perpX},${arrowBaseY - perpY}`}
                    fill={strokeColor}
                    stroke="#ffffff"
                    strokeWidth={0.05 * scaleUnit}
                    style={{ pointerEvents: "none" }}
                  />
                ) : null}
              </g>

              {/* Live on-canvas Pipe Diameter Label */}
              {canvasShowPipeLabels ? (
                <text
                  data-testid={`canvas-edge-label-${edge.id}`}
                  x={midX}
                  y={midY - 0.55 * scaleUnit}
                  textAnchor="middle"
                  fontSize={0.82 * scaleUnit}
                  fontWeight={700}
                  fill="#0f172a"
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth={0.28 * scaleUnit}
                  style={{ pointerEvents: "none" }}
                >
                  {formatPipeNominal(effectiveNominalIn, displayUnitSystem)}
                </text>
              ) : null}

              {/* Vertical Riser / Drop Badge */}
              {hasVerticalChange ? (
                <g
                  data-testid={`canvas-vertical-badge-${edge.id}`}
                  transform={`translate(${midX}, ${midY + 0.85 * scaleUnit})`}
                  style={{ pointerEvents: "none" }}
                >
                  <rect
                    x={-3.4 * scaleUnit}
                    y={-0.75 * scaleUnit}
                    width={6.8 * scaleUnit}
                    height={1.15 * scaleUnit}
                    rx={0.25 * scaleUnit}
                    fill={deltaZ >= 0 ? "#ecfeff" : "#fff7ed"}
                    stroke={deltaZ >= 0 ? "#0f766e" : "#c2410c"}
                    strokeWidth={0.08 * scaleUnit}
                  />
                  <text
                    x={0}
                    y={0.05 * scaleUnit}
                    textAnchor="middle"
                    fontSize={0.75 * scaleUnit}
                    fontWeight={700}
                    fill={deltaZ >= 0 ? "#115e59" : "#9a3412"}
                  >
                    {verticalText}
                  </text>
                </g>
              ) : null}
            </g>
          );
        })}

        {/* Reducer Callout Markers */}
        {reducerCallouts.map((callout) => {
          const node = nodeMap.get(callout.nodeId);
          if (!node) return null;
          const bw = 0.65 * scaleUnit;
          const bh = 0.42 * scaleUnit;
          return (
            <g
              key={`${callout.nodeId}-${callout.fromEdgeId}-${callout.toEdgeId}`}
              data-testid={`canvas-reducer-callout-${callout.nodeId}`}
              transform={`translate(${node.xFt}, ${node.yFt - 1.45 * scaleUnit})`}
              style={{ pointerEvents: "none" }}
            >
              {/* Bowtie reducer symbol */}
              <polygon
                points={`${-bw},${-bh} 0,0 ${-bw},${bh}`}
                fill="#fef3c7"
                stroke="#b45309"
                strokeWidth={0.09 * scaleUnit}
              />
              <polygon
                points={`${bw},${-bh} 0,0 ${bw},${bh}`}
                fill="#fde68a"
                stroke="#b45309"
                strokeWidth={0.09 * scaleUnit}
              />
              <text
                x={0}
                y={-0.65 * scaleUnit}
                textAnchor="middle"
                fontSize={0.74 * scaleUnit}
                fontWeight={700}
                fill="#92400e"
                paintOrder="stroke"
                stroke="#ffffff"
                strokeWidth={0.24 * scaleUnit}
              >
                {callout.label}
              </text>
            </g>
          );
        })}

        {/* Graph Nodes */}
        {nodes.map((node) => {
          const isSelected = selectedCanvasNodeId === node.id || activePendingPipeFromId === node.id;
          const stroke = isSelected ? "#f59e0b" : "#0f172a";
          const r = 0.68 * scaleUnit;
          const pumpLabel =
            node.kind === "PUMP_ROOM"
              ? equipment?.firePumpRequired
                ? `${formatRatedFlow(equipment.ratedFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, displayUnitSystem)}`
                : "Pump Room"
              : null;
          const tankCaption =
            node.kind === "CISTERN"
              ? equipment
                ? formatTankVolume(equipment.tankEffectiveVolumeGal, displayUnitSystem)
                : "Cistern"
              : null;
          const extraLabel = pumpLabel ? ` — ${pumpLabel}` : tankCaption ? ` — ${tankCaption}` : "";
          const ariaLabel = `${node.kind} ${node.id}${extraLabel} at X ${formatLength(node.xFt, displayUnitSystem)}, Y ${formatLength(node.yFt, displayUnitSystem)}, Z ${formatLength(node.zFt, displayUnitSystem)}`;

          const renderNodeSymbol = () => {
            if (node.kind === "STANDPIPE_OUTLET") {
              return (
                <g data-testid={`canvas-node-standpipe-${node.id}`}>
                  <polygon
                    points={`0,${-r * 1.35} ${r * 1.2},0 0,${r * 1.35} ${-r * 1.2},0`}
                    fill="#fee2e2"
                    stroke={isSelected ? "#f59e0b" : "#b91c1c"}
                    strokeWidth={0.14 * scaleUnit}
                  />
                  <circle cx={0} cy={0} r={r * 0.42} fill="#b91c1c" />
                </g>
              );
            }

            if (node.kind === "PUMP_ROOM") {
              return (
                <g data-testid={`canvas-node-pump-room-${node.id}`}>
                  <rect
                    x={-r * 1.6}
                    y={-r * 1.2}
                    width={r * 3.2}
                    height={r * 2.4}
                    rx={0.25 * scaleUnit}
                    fill="#eff6ff"
                    stroke={isSelected ? "#f59e0b" : "#1d4ed8"}
                    strokeWidth={0.14 * scaleUnit}
                  />
                  <circle
                    cx={0}
                    cy={0}
                    r={r * 0.65}
                    fill="#dbeafe"
                    stroke="#1d4ed8"
                    strokeWidth={0.1 * scaleUnit}
                  />
                </g>
              );
            }

            if (node.kind === "CISTERN") {
              // Size proportionally to cisternDimensions (or default 2:1)
              const aspectRatio = cisternDimensions
                ? Math.max(
                    1,
                    Math.min(4, cisternDimensions.lengthFt / Math.max(1, cisternDimensions.widthFt)),
                  )
                : 2;
              const baseH = r * 2.2;
              const boxW = baseH * aspectRatio;
              const boxH = baseH;
              return (
                <g data-testid={`canvas-node-cistern-${node.id}`}>
                  <rect
                    x={-boxW / 2}
                    y={-boxH / 2}
                    width={boxW}
                    height={boxH}
                    rx={0.22 * scaleUnit}
                    fill="#ecfeff"
                    stroke={isSelected ? "#f59e0b" : "#0e7490"}
                    strokeWidth={0.14 * scaleUnit}
                  />
                  <line
                    x1={-boxW / 2 + 0.15 * scaleUnit}
                    y1={0}
                    x2={boxW / 2 - 0.15 * scaleUnit}
                    y2={0}
                    stroke="#06b6d4"
                    strokeWidth={0.1 * scaleUnit}
                  />
                </g>
              );
            }

            if (node.kind === "SPRINKLER") {
              return (
                <>
                  <circle
                    cx={0}
                    cy={0}
                    r={r}
                    fill="#ffffff"
                    stroke={isSelected ? "#f59e0b" : "#0369a1"}
                    strokeWidth={0.16 * scaleUnit}
                  />
                  <line
                    x1={-r * 0.7}
                    y1={0}
                    x2={r * 0.7}
                    y2={0}
                    stroke="#0369a1"
                    strokeWidth={0.1 * scaleUnit}
                  />
                  <line
                    x1={0}
                    y1={-r * 0.7}
                    x2={0}
                    y2={r * 0.7}
                    stroke="#0369a1"
                    strokeWidth={0.1 * scaleUnit}
                  />
                </>
              );
            }

            if (
              node.kind === "RISER_TOP" ||
              node.kind === "RISER_BASE" ||
              node.kind === "SUPPLY" ||
              node.kind === "HYDRANT"
            ) {
              return (
                <rect
                  x={-r * 0.9}
                  y={-r * 0.9}
                  width={r * 1.8}
                  height={r * 1.8}
                  rx={0.18 * scaleUnit}
                  fill="#ccfbf1"
                  stroke={isSelected ? "#f59e0b" : "#0f766e"}
                  strokeWidth={0.16 * scaleUnit}
                />
              );
            }

            // JUNCTION
            return (
              <circle
                cx={0}
                cy={0}
                r={r * 0.72}
                fill="#e2e8f0"
                stroke={stroke}
                strokeWidth={0.14 * scaleUnit}
              />
            );
          };

          return (
            <g key={node.id} transform={`translate(${node.xFt}, ${node.yFt})`}>
              <g
                data-testid={`canvas-node-${node.id}`}
                tabIndex={0}
                // biome-ignore lint/a11y/useSemanticElements: Interactive SVG <g> node requires role="button" + tabIndex for keyboard spatial manipulation
                role="button"
                aria-label={ariaLabel}
                aria-pressed={isSelected}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onClick={(e) => handleNodeClick(e, node)}
                onKeyDown={(e) => handleNodeKeyDown(e, node)}
                style={{ cursor: canvasTool === "DRAW_PIPE" ? "crosshair" : "pointer", outline: "none" }}
              >
                <rect x={-r * 1.4} y={-r * 2.1} width={r * 2.8} height={r * 3.3} fill="transparent" />
                {isSelected ? (
                  <circle
                    cx={0}
                    cy={0}
                    r={r * 1.45}
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth={0.14 * scaleUnit}
                    strokeDasharray={`${0.35 * scaleUnit} ${0.2 * scaleUnit}`}
                  />
                ) : null}
                {renderNodeSymbol()}
                <text
                  x={0}
                  y={-r * 1.25}
                  textAnchor="middle"
                  fontSize={0.72 * scaleUnit}
                  fontWeight={700}
                  fill="#0f172a"
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth={0.22 * scaleUnit}
                  style={{ pointerEvents: "none" }}
                >
                  {node.id}
                </text>
              </g>
              {pumpLabel ? (
                <text
                  x={0}
                  y={r * 2.1}
                  textAnchor="middle"
                  fontSize={0.72 * scaleUnit}
                  fontWeight={700}
                  fill="#1e3a8a"
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth={0.22 * scaleUnit}
                  style={{ pointerEvents: "none" }}
                >
                  {pumpLabel}
                </text>
              ) : null}
              {tankCaption ? (
                <text
                  x={0}
                  y={r * 1.1 + 0.9 * scaleUnit}
                  textAnchor="middle"
                  fontSize={0.72 * scaleUnit}
                  fontWeight={700}
                  fill="#155e75"
                  paintOrder="stroke"
                  stroke="#ffffff"
                  strokeWidth={0.22 * scaleUnit}
                  style={{ pointerEvents: "none" }}
                >
                  {tankCaption}
                </text>
              ) : null}
            </g>
          );
        })}

        {/* Real-Time Spatial Red-Flag Badges */}
        {canvasShowSpatialFlags
          ? groupedViolations.map((v) => {
              const targetNode = nodeMap.get(v.elementId);
              const targetRoom = boundaries.find((b) => b.id === v.elementId);
              let anchorX = 0;
              let anchorY = 0;
              if (targetNode) {
                anchorX = targetNode.xFt + 0.85 * scaleUnit;
                anchorY = targetNode.yFt - 0.85 * scaleUnit;
              } else if (targetRoom) {
                const polyAnchor = getPolygonAnchor(targetRoom);
                anchorX = polyAnchor.xFt + 0.6 * scaleUnit;
                anchorY = polyAnchor.yFt - 0.6 * scaleUnit;
              } else {
                return null;
              }

              return (
                <g
                  key={v.elementId}
                  data-testid={`canvas-spatial-flag-${v.elementId}`}
                  transform={`translate(${anchorX}, ${anchorY})`}
                  style={{ pointerEvents: "none" }}
                >
                  <title>{v.messages.join(" | ")}</title>
                  <circle
                    cx={0}
                    cy={0}
                    r={0.62 * scaleUnit}
                    fill={v.hasError ? "#b91c1c" : "#dc2626"}
                    stroke="#ffffff"
                    strokeWidth={0.1 * scaleUnit}
                  />
                  <text
                    x={0}
                    y={0.25 * scaleUnit}
                    textAnchor="middle"
                    fontSize={0.75 * scaleUnit}
                    fontWeight={800}
                    fill="#ffffff"
                  >
                    {v.messages.length > 1 ? String(v.messages.length) : "!"}
                  </text>
                </g>
              );
            })
          : null}
      </svg>
    </section>
  );
}
