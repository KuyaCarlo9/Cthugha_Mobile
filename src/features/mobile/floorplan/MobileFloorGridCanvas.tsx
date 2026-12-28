import { Copy, Lock, Pencil, Plus, Trash2 } from "lucide-react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, WheelEvent as ReactWheelEvent } from "react";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { ftToM, mToFt } from "../../../engine/units";
import type { RoomPolygon } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import {
  type ViewBoxRect,
  clientToSvgWorld,
  computePolygonBounds,
  computePolygonCentroid,
  zoomViewBoxAtCursor,
} from "../../canvas/svgPointerMath";
import { TraceFloorBar } from "./TraceFloorBar";
import {
  type SnapGuideVisual,
  type SnapPoint2D,
  extractSnapTargets,
  snapTranslatedRoom,
  snapVertexPoint,
} from "./floorTraceSnapMath";
import {
  type ClientPoint,
  computePanViewBox,
  computePinchZoomViewBox,
  computeWheelZoomViewBox,
  computeZoomPercent,
  hasExceededTapThreshold,
} from "./touchCanvasGestures";

export interface MobileFloorGridCanvasProps {
  floorId: string;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
  onAddRoom?: () => void;
  onEditRoom?: (room: RoomPolygon) => void;
  /** Keep inline TraceFloorBar hidden in full-screen CAD mode where it lives inside a slide-up sheet. */
  showInlineTraceBar?: boolean;
}

export interface MobileFloorGridCanvasHandle {
  fit: () => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

const HAZARD_MAP: Record<string, [string, string, string, string, boolean?]> = {
  LH: ["LH", "rgba(59,130,246,0.22)", "#1d4ed8", "#1e3a8a"],
  OH1: ["OH1", "rgba(16,185,129,0.22)", "#047857", "#064e3b"],
  OH2: ["OH2", "rgba(245,158,11,0.24)", "#b45309", "#78350f"],
  EH1: ["EH1", "rgba(249,115,22,0.24)", "#c2410c", "#7c2d12"],
  EH2: ["EH2", "rgba(239,68,68,0.24)", "#b91c1c", "#7f1d1d"],
  STORAGE_OVER_12FT: ["STG>12'", "rgba(168,85,247,0.24)", "#7e22ce", "#581c87"],
  EXCLUDED: ["EXCLUDED", "rgba(148,163,184,0.28)", "#475569", "#334155", true],
};

const round3 = (n: number) => (Object.is(Math.round(n * 1000) / 1000, -0) ? 0 : Math.round(n * 1000) / 1000);

const hazardStyle = (k?: string) => {
  const [tag, fill, stroke, text, dashed] = (k && HAZARD_MAP[k]) || HAZARD_MAP.EXCLUDED;
  return { tag, fill, stroke, text, dashed };
};

function computeFitViewBox(rooms: RoomPolygon[], riser: { xFt: number; yFt: number }): ViewBoxRect {
  if (rooms.length === 0) {
    return { minX: Math.min(-6, riser.xFt - 10), minY: Math.min(-6, riser.yFt - 10), width: 64, height: 50 };
  }
  const pts = [...rooms.flatMap((r) => r.verticesFt), riser];
  const xs = pts.map((p) => p.xFt);
  const ys = pts.map((p) => p.yFt);
  const spanX = Math.max(24, Math.max(...xs) - Math.min(...xs));
  const spanY = Math.max(20, Math.max(...ys) - Math.min(...ys));
  // Reserve extra right-side margin so the floating side rail never obscures rooms on fit
  const railPadX = Math.max(10, spanX * 0.24);
  const minX = Math.min(...xs) - 8;
  const minY = Math.min(...ys) - 8;
  return {
    minX,
    minY,
    width: spanX + 8 + railPadX,
    height: spanY + 16,
  };
}

type GestureState =
  | { mode: "idle" }
  | {
      mode: "pan";
      pointerId: number;
      startClient: ClientPoint;
      lastClient: ClientPoint;
      startedOnRoomId: string | null;
      movedPastThreshold: boolean;
    }
  | {
      mode: "room-drag";
      pointerId: number;
      roomId: string;
      baseVertices: SnapPoint2D[];
      startWorldX: number;
      startWorldY: number;
      appliedDx: number;
      appliedDy: number;
      hasPushedUndo: boolean;
    }
  | {
      mode: "vertex-drag";
      pointerId: number;
      roomId: string;
      idx: number;
      hasPushedUndo: boolean;
    }
  | {
      mode: "pinch";
      prevP1: ClientPoint;
      prevP2: ClientPoint;
    };

const ROOT_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  flex: 1,
  minHeight: 0,
  position: "relative",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column",
  backgroundColor: "#f8fafc",
};

const STAGE_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  flex: 1,
  minHeight: 0,
  position: "relative",
  overflow: "hidden",
};

const SVG_STYLE: CSSProperties = {
  width: "100%",
  height: "100%",
  border: "none",
  borderRadius: 0,
  backgroundColor: "#f8fafc",
  touchAction: "none",
  userSelect: "none",
  display: "block",
};

const CENTER = {
  textAnchor: "middle" as const,
  dominantBaseline: "central" as const,
  style: { pointerEvents: "none" as const },
};

const PILL_ACTION_BTN: CSSProperties = {
  minHeight: 36,
  padding: "0 9px",
  borderRadius: 8,
  fontSize: 11.5,
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 4,
  cursor: "pointer",
  whiteSpace: "nowrap",
  flex: 1,
};

export const MobileFloorGridCanvas = forwardRef<MobileFloorGridCanvasHandle, MobileFloorGridCanvasProps>(
  function MobileFloorGridCanvas(
    { floorId, selectedRoomId, onSelectRoom, onAddRoom, onEditRoom, showInlineTraceBar = true },
    ref,
  ) {
    const projectInput = useAFSSStore((s) => s.projectInput);
    const unitSystem = useAFSSStore((s) => s.displayUnitSystem);
    const traceFloorEnabled = useAFSSStore((s) => s.traceFloorEnabled);
    const traceFloorId = useAFSSStore((s) => s.traceFloorId);
    const traceSnapEnabled = useAFSSStore((s) => s.traceSnapEnabled);
    const canvasLayoutLocked = useAFSSStore((s) => s.canvasLayoutLocked);
    const moveRoomOnFloor = useAFSSStore((s) => s.moveRoomOnFloor);
    const updateRoomVertex = useAFSSStore((s) => s.updateRoomVertex);
    const pushCanvasUndoSnapshot = useAFSSStore((s) => s.pushCanvasUndoSnapshot);
    const copyRoom = useAFSSStore((s) => s.copyRoom);
    const deleteRoom = useAFSSStore((s) => s.deleteRoom);
    const openConfirmDialog = useAFSSStore((s) => s.openConfirmDialog);

    const svgRef = useRef<SVGSVGElement | null>(null);
    const activePointersRef = useRef<Map<number, ClientPoint>>(new Map());
    const gestureRef = useRef<GestureState>({ mode: "idle" });
    const [activeSnapGuide, setActiveSnapGuide] = useState<SnapGuideVisual | null>(null);

    const minorId = `mgrid-${floorId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
    const majorId = `${minorId}-maj`;
    const snapStepFt = unitSystem === "SI" ? mToFt(0.5) : 1;
    const majorStepFt = unitSystem === "SI" ? mToFt(2) : 5;
    const floors = projectInput.floors ?? [];
    const firstFloorId = floors[0]?.id ?? "floor-1f";
    const effectiveTraceFloorId =
      traceFloorEnabled &&
      traceFloorId &&
      traceFloorId !== floorId &&
      floors.some((f) => f.id === traceFloorId)
        ? traceFloorId
        : null;
    const traceFloorName = floors.find((f) => f.id === effectiveTraceFloorId)?.name ?? "Ref";

    const roomsOnFloor = useMemo(() => {
      if (projectInput.network.kind !== "graph") return [];
      return (projectInput.network.boundaries ?? []).filter(
        (r) => r.floorId === floorId || (!r.floorId && floorId === firstFloorId),
      );
    }, [projectInput.network, floorId, firstFloorId]);

    const traceRooms = useMemo(() => {
      if (!effectiveTraceFloorId || projectInput.network.kind !== "graph") return [];
      return (projectInput.network.boundaries ?? []).filter(
        (r) => r.floorId === effectiveTraceFloorId || (!r.floorId && effectiveTraceFloorId === firstFloorId),
      );
    }, [projectInput.network, effectiveTraceFloorId, firstFloorId]);

    const riserPos = useMemo(() => {
      if (projectInput.network.kind === "graph") {
        const n =
          projectInput.network.nodes.find((x) => x.kind === "RISER_BASE") ??
          projectInput.network.nodes.find((x) => x.kind === "RISER_TOP") ??
          projectInput.network.nodes.find((x) => x.kind === "SUPPLY");
        if (n) return { xFt: n.xFt, yFt: n.yFt };
      }
      return { xFt: 0, yFt: 0 };
    }, [projectInput.network]);

    const fitRooms = roomsOnFloor.length > 0 ? roomsOnFloor : traceRooms;
    const fitViewBox = useMemo(() => computeFitViewBox(fitRooms, riserPos), [fitRooms, riserPos]);
    const [viewBox, setViewBox] = useState<ViewBoxRect>(() => computeFitViewBox(fitRooms, riserPos));
    const viewBoxRef = useRef<ViewBoxRect>(viewBox);
    viewBoxRef.current = viewBox;

    const applyViewBox = useCallback((next: ViewBoxRect) => {
      viewBoxRef.current = next;
      setViewBox(next);
    }, []);

    const fitRef = useRef({ rooms: roomsOnFloor, traceRooms, riser: riserPos });
    fitRef.current = { rooms: roomsOnFloor, traceRooms, riser: riserPos };
    const prevFitKeyRef = useRef({ floorId, effectiveTraceFloorId });

    useEffect(() => {
      const floorChanged = prevFitKeyRef.current.floorId !== floorId;
      const traceChanged = prevFitKeyRef.current.effectiveTraceFloorId !== effectiveTraceFloorId;
      prevFitKeyRef.current = { floorId, effectiveTraceFloorId };
      if (floorChanged) {
        const targetRooms =
          fitRef.current.rooms.length > 0 ? fitRef.current.rooms : fitRef.current.traceRooms;
        applyViewBox(computeFitViewBox(targetRooms, fitRef.current.riser));
      } else if (traceChanged && fitRef.current.rooms.length === 0) {
        applyViewBox(computeFitViewBox(fitRef.current.traceRooms, fitRef.current.riser));
      }
    }, [floorId, effectiveTraceFloorId, applyViewBox]);

    const handleZoom = useCallback(
      (f: number) => {
        const v = viewBoxRef.current;
        applyViewBox(
          zoomViewBoxAtCursor(v, { xFt: v.minX + v.width / 2, yFt: v.minY + v.height / 2 }, f, 10, 600),
        );
      },
      [applyViewBox],
    );

    const handleFit = useCallback(() => {
      applyViewBox(computeFitViewBox(roomsOnFloor.length > 0 ? roomsOnFloor : traceRooms, riserPos));
    }, [applyViewBox, roomsOnFloor, traceRooms, riserPos]);

    useImperativeHandle(
      ref,
      () => ({
        fit: handleFit,
        zoomIn: () => handleZoom(0.8),
        zoomOut: () => handleZoom(1.25),
      }),
      [handleFit, handleZoom],
    );

    const traceTargets = useMemo(
      () => extractSnapTargets(traceRooms, traceFloorName),
      [traceRooms, traceFloorName],
    );

    const selectedRoom = useMemo(
      () => (selectedRoomId ? (roomsOnFloor.find((r) => r.id === selectedRoomId) ?? null) : null),
      [roomsOnFloor, selectedRoomId],
    );

    const zoomPct = computeZoomPercent(viewBox, fitViewBox);
    const stroke = Math.max(0.08, viewBox.width / 220);
    const fs = Math.max(0.9, Math.min(3.2, viewBox.width / 28));
    const handleR = Math.max(0.75, viewBox.width / 36);
    const riserR = Math.max(1.1, viewBox.width / 26);

    const getSvgRect = () => {
      const el = svgRef.current;
      return el ? el.getBoundingClientRect() : null;
    };

    const enterPinchIfReady = () => {
      const pts = Array.from(activePointersRef.current.values());
      if (pts.length >= 2) {
        gestureRef.current = {
          mode: "pinch",
          prevP1: pts[0],
          prevP2: pts[1],
        };
        setActiveSnapGuide(null);
        return true;
      }
      return false;
    };

    const capturePointerSafe = (target: Element | null, pointerId: number) => {
      try {
        (svgRef.current ?? target)?.setPointerCapture?.(pointerId);
      } catch {
        /* Ignore in jsdom */
      }
    };

    const handleBackgroundPointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
      activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      capturePointerSafe(e.currentTarget, e.pointerId);
      if (enterPinchIfReady()) return;

      gestureRef.current = {
        mode: "pan",
        pointerId: e.pointerId,
        startClient: { clientX: e.clientX, clientY: e.clientY },
        lastClient: { clientX: e.clientX, clientY: e.clientY },
        startedOnRoomId: null,
        movedPastThreshold: false,
      };
    };

    const handleRoomPointerDown = (e: ReactPointerEvent<SVGGElement>, room: RoomPolygon) => {
      e.stopPropagation();
      activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      capturePointerSafe(e.currentTarget, e.pointerId);
      if (enterPinchIfReady()) return;

      if (selectedRoomId !== room.id || canvasLayoutLocked) {
        // Pan smoothly when dragging an unselected room or while locked; quick tap selects on pointerUp.
        gestureRef.current = {
          mode: "pan",
          pointerId: e.pointerId,
          startClient: { clientX: e.clientX, clientY: e.clientY },
          lastClient: { clientX: e.clientX, clientY: e.clientY },
          startedOnRoomId: room.id,
          movedPastThreshold: false,
        };
        return;
      }

      const w = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, viewBoxRef.current);
      gestureRef.current = {
        mode: "room-drag",
        pointerId: e.pointerId,
        roomId: room.id,
        baseVertices: room.verticesFt.map((v) => ({ xFt: v.xFt, yFt: v.yFt })),
        startWorldX: w.xFt,
        startWorldY: w.yFt,
        appliedDx: 0,
        appliedDy: 0,
        hasPushedUndo: false,
      };
    };

    const handleVertexPointerDown = (e: ReactPointerEvent<SVGGElement>, room: RoomPolygon, idx: number) => {
      e.stopPropagation();
      if (canvasLayoutLocked) return;
      activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      capturePointerSafe(e.currentTarget, e.pointerId);
      if (enterPinchIfReady()) return;

      onSelectRoom(room.id);
      gestureRef.current = {
        mode: "vertex-drag",
        pointerId: e.pointerId,
        roomId: room.id,
        idx,
        hasPushedUndo: false,
      };
    };

    const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
      }

      const rect = getSvgRect();
      if (activePointersRef.current.size >= 2) {
        const pts = Array.from(activePointersRef.current.values());
        const g = gestureRef.current;
        if (g.mode !== "pinch") {
          gestureRef.current = { mode: "pinch", prevP1: pts[0], prevP2: pts[1] };
          setActiveSnapGuide(null);
          return;
        }
        if (rect && rect.width > 0 && rect.height > 0) {
          applyViewBox(
            computePinchZoomViewBox(viewBoxRef.current, g.prevP1, g.prevP2, pts[0], pts[1], rect, 10, 600),
          );
        }
        gestureRef.current = { mode: "pinch", prevP1: pts[0], prevP2: pts[1] };
        return;
      }

      const g = gestureRef.current;
      if (g.mode === "idle" || g.mode === "pinch" || g.pointerId !== e.pointerId) return;

      if (g.mode === "pan") {
        const curr: ClientPoint = { clientX: e.clientX, clientY: e.clientY };
        const dx = curr.clientX - g.lastClient.clientX;
        const dy = curr.clientY - g.lastClient.clientY;
        const movedPastThreshold = g.movedPastThreshold || hasExceededTapThreshold(g.startClient, curr);
        gestureRef.current = { ...g, lastClient: curr, movedPastThreshold };
        if (rect && rect.width > 0 && rect.height > 0 && (dx !== 0 || dy !== 0)) {
          applyViewBox(computePanViewBox(viewBoxRef.current, dx, dy, rect));
        }
        return;
      }

      if (canvasLayoutLocked) {
        gestureRef.current = { mode: "idle" };
        setActiveSnapGuide(null);
        return;
      }

      const w = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, viewBoxRef.current);
      const neighborRooms = roomsOnFloor.filter((r) => r.id !== g.roomId);
      const neighborTargets = extractSnapTargets(neighborRooms, "Room");
      const corners = [...traceTargets.corners, ...neighborTargets.corners];
      const walls = [...traceTargets.walls, ...neighborTargets.walls];
      const magnetRadiusFt = Math.max(1.5, viewBoxRef.current.width * 0.032);

      if (g.mode === "room-drag") {
        const res = snapTranslatedRoom({
          baseVertices: g.baseVertices,
          rawDeltaXFt: w.xFt - g.startWorldX,
          rawDeltaYFt: w.yFt - g.startWorldY,
          corners,
          walls,
          gridStepFt: snapStepFt,
          magnetRadiusFt,
          enableRefSnap: traceSnapEnabled,
        });
        const stepDx = round3(res.deltaXFt - g.appliedDx);
        const stepDy = round3(res.deltaYFt - g.appliedDy);
        if (Math.abs(stepDx) > 1e-6 || Math.abs(stepDy) > 1e-6) {
          if (!g.hasPushedUndo) {
            pushCanvasUndoSnapshot();
            g.hasPushedUndo = true;
          }
          moveRoomOnFloor(g.roomId, stepDx, stepDy);
          g.appliedDx = res.deltaXFt;
          g.appliedDy = res.deltaYFt;
        }
        setActiveSnapGuide(res.guide);
      } else if (g.mode === "vertex-drag") {
        const res = snapVertexPoint({
          rawXFt: w.xFt,
          rawYFt: w.yFt,
          corners,
          walls,
          gridStepFt: snapStepFt,
          magnetRadiusFt,
          enableRefSnap: traceSnapEnabled,
        });
        if (!g.hasPushedUndo) {
          pushCanvasUndoSnapshot();
          g.hasPushedUndo = true;
        }
        updateRoomVertex(g.roomId, g.idx, res.xFt, res.yFt);
        setActiveSnapGuide(res.guide);
      }
    };

    const endDrag = (e: ReactPointerEvent<SVGSVGElement>) => {
      const g = gestureRef.current;
      if (g.mode === "pan" && g.pointerId === e.pointerId && !g.movedPastThreshold) {
        onSelectRoom(g.startedOnRoomId);
      }
      activePointersRef.current.delete(e.pointerId);

      if (g.mode === "pinch") {
        if (activePointersRef.current.size < 2) {
          gestureRef.current = { mode: "idle" };
          setActiveSnapGuide(null);
        }
        return;
      }

      if (g.mode !== "idle" && g.pointerId === e.pointerId) {
        gestureRef.current = { mode: "idle" };
        setActiveSnapGuide(null);
      }
    };

    const handleWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
      const rect = getSvgRect();
      if (!rect || rect.width <= 0 || rect.height <= 0 || e.deltaY === 0) return;
      e.preventDefault();
      applyViewBox(
        computeWheelZoomViewBox(viewBoxRef.current, e.clientX, e.clientY, e.deltaY, rect, 10, 600),
      );
    };

    const dims = (wFt: number, hFt: number) =>
      unitSystem === "SI"
        ? `${ftToM(wFt).toFixed(1)}×${ftToM(hFt).toFixed(1)} m`
        : `${wFt.toFixed(1)}×${hFt.toFixed(1)} ft`;

    const handleDeleteSelectedRoom = () => {
      if (!selectedRoom) return;
      openConfirmDialog({
        title: "Delete Room",
        message: `Remove "${selectedRoom.label}" from this floor? You can restore it from the undo toast if needed.`,
        confirmLabel: "Delete",
        cancelLabel: "Cancel",
        destructive: true,
        onConfirm: () => {
          deleteRoom(selectedRoom.id);
          onSelectRoom(null);
        },
      });
    };

    return (
      <div style={ROOT_STYLE}>
        {showInlineTraceBar ? (
          <div style={{ padding: "6px 8px 0", flexShrink: 0 }}>
            <TraceFloorBar activeFloorId={floorId} showSnapToggle />
          </div>
        ) : null}

        <div style={STAGE_STYLE}>
          {/* Top-left floating zoom, lock & snap status badges */}
          <div
            style={{
              position: "absolute",
              top: 8,
              left: 8,
              zIndex: 25,
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 6,
              pointerEvents: "none",
              maxWidth: "calc(100% - 78px)",
            }}
          >
            <span
              data-testid="rooms-zoom-badge"
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: "3px 8px",
                borderRadius: 9999,
                backgroundColor: "rgba(255, 255, 255, 0.92)",
                color: "#0f172a",
                border: "1px solid #cbd5e1",
                boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
                fontVariantNumeric: "tabular-nums",
              }}
            >
              {zoomPct}%
            </span>

            {canvasLayoutLocked ? (
              <span
                data-testid="rooms-lock-badge"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "3px 8px",
                  borderRadius: 9999,
                  backgroundColor: "#fef3c7",
                  color: "#78350f",
                  border: "1px solid #d97706",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 3,
                  boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
                }}
              >
                <Lock size={11} aria-hidden="true" />
                Locked
              </span>
            ) : null}

            {activeSnapGuide ? (
              <span
                data-testid="snap-status-pill"
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  padding: "3px 8px",
                  borderRadius: 9999,
                  backgroundColor: "#fef3c7",
                  color: "#92400e",
                  border: "1px solid #f59e0b",
                  boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
                }}
              >
                {activeSnapGuide.label}
              </span>
            ) : null}
          </div>

          <svg
            ref={svgRef}
            data-testid="mobile-floor-grid-svg"
            viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={handleBackgroundPointerDown}
            onPointerMove={onMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onWheel={handleWheel}
            style={SVG_STYLE}
          >
            <defs>
              <pattern id={minorId} width={snapStepFt} height={snapStepFt} patternUnits="userSpaceOnUse">
                <path
                  d={`M ${snapStepFt} 0 L 0 0 0 ${snapStepFt}`}
                  fill="none"
                  stroke="#e2e8f0"
                  strokeWidth={stroke * 0.45}
                />
              </pattern>
              <pattern id={majorId} width={majorStepFt} height={majorStepFt} patternUnits="userSpaceOnUse">
                <rect width={majorStepFt} height={majorStepFt} fill={`url(#${minorId})`} />
                <path
                  d={`M ${majorStepFt} 0 L 0 0 0 ${majorStepFt}`}
                  fill="none"
                  stroke="#cbd5e1"
                  strokeWidth={stroke * 0.85}
                />
              </pattern>
            </defs>
            <rect
              x={viewBox.minX}
              y={viewBox.minY}
              width={viewBox.width}
              height={viewBox.height}
              fill={`url(#${majorId})`}
            />

            {traceRooms.length > 0 ? (
              <g data-testid="trace-floor-ghost-layer" style={{ pointerEvents: "none" }}>
                {traceRooms.map((room) => {
                  const c = computePolygonCentroid(room.verticesFt);
                  return (
                    <g key={`ghost-${room.id}`}>
                      <polygon
                        points={room.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ")}
                        fill="rgba(99, 102, 241, 0.08)"
                        stroke="#6366f1"
                        strokeOpacity={0.6}
                        strokeWidth={stroke * 1.3}
                        strokeDasharray={`${stroke * 2.2} ${stroke * 1.4}`}
                      />
                      {room.verticesFt.map((v, idx) => (
                        <circle
                          key={`ghost-pt-${room.id}-${idx}`}
                          cx={v.xFt}
                          cy={v.yFt}
                          r={handleR * 0.35}
                          fill="#6366f1"
                          fillOpacity={0.65}
                        />
                      ))}
                      <text
                        {...CENTER}
                        x={c.xFt}
                        y={c.yFt}
                        fontSize={fs * 0.85}
                        fontWeight={600}
                        fill="#4338ca"
                        fillOpacity={0.78}
                      >
                        {`${room.label} (${traceFloorName})`}
                      </text>
                    </g>
                  );
                })}
              </g>
            ) : null}

            {roomsOnFloor.map((room) => {
              const st = hazardStyle(room.hazardClass);
              const sel = room.id === selectedRoomId;
              const c = computePolygonCentroid(room.verticesFt);
              const b = computePolygonBounds(room.verticesFt);
              const lines: [number, number, number, string, string][] = [
                [c.yFt - fs * 0.75, fs, 700, st.text, room.label],
                [c.yFt + fs * 0.25, fs * 0.78, 700, st.stroke, st.tag],
                [c.yFt + fs * 1.15, fs * 0.72, 500, "#334155", dims(b.width, b.height)],
              ];
              return (
                <g
                  key={room.id}
                  data-testid={`floor-room-${room.id}`}
                  onPointerDown={(e) => handleRoomPointerDown(e, room)}
                  style={{ cursor: sel && !canvasLayoutLocked ? "grab" : "pointer" }}
                >
                  <polygon
                    points={room.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ")}
                    fill={st.fill}
                    stroke={sel ? "#0284c7" : st.stroke}
                    strokeWidth={sel ? stroke * 2.4 : stroke * 1.4}
                    strokeDasharray={st.dashed ? `${stroke * 3} ${stroke * 2}` : undefined}
                  />
                  {lines.map(([y, size, weight, fill, text], i) => (
                    <text key={i} {...CENTER} x={c.xFt} y={y} fontSize={size} fontWeight={weight} fill={fill}>
                      {text}
                    </text>
                  ))}
                  {sel &&
                    !canvasLayoutLocked &&
                    room.verticesFt.map((v, idx) => (
                      <g
                        key={idx}
                        data-testid={`room-vertex-handle-${room.id}-${idx}`}
                        data-vertex-index={idx}
                        onPointerDown={(e) => handleVertexPointerDown(e, room, idx)}
                        style={{ cursor: "move" }}
                      >
                        <circle cx={v.xFt} cy={v.yFt} r={handleR * 1.85} fill="transparent" />
                        <circle
                          cx={v.xFt}
                          cy={v.yFt}
                          r={handleR}
                          fill="#fff"
                          stroke="#0284c7"
                          strokeWidth={stroke * 1.6}
                        />
                      </g>
                    ))}
                </g>
              );
            })}

            <g data-testid="riser-entry-marker" style={{ pointerEvents: "none" }}>
              <circle
                cx={riserPos.xFt}
                cy={riserPos.yFt}
                r={riserR}
                fill="#dc2626"
                stroke="#fff"
                strokeWidth={stroke * 1.5}
              />
              <text
                {...CENTER}
                x={riserPos.xFt}
                y={riserPos.yFt}
                fontSize={riserR * 1.15}
                fontWeight={800}
                fill="#fff"
              >
                R
              </text>
            </g>

            {activeSnapGuide ? (
              <g style={{ pointerEvents: "none" }}>
                {activeSnapGuide.segment ? (
                  <line
                    data-testid="snap-guide-line"
                    x1={activeSnapGuide.segment.a.xFt}
                    y1={activeSnapGuide.segment.a.yFt}
                    x2={activeSnapGuide.segment.b.xFt}
                    y2={activeSnapGuide.segment.b.yFt}
                    stroke="#f59e0b"
                    strokeWidth={stroke * 2.4}
                    strokeDasharray={`${stroke * 2} ${stroke * 1.2}`}
                  />
                ) : null}
                {activeSnapGuide.point ? (
                  <g data-testid="snap-guide-dot">
                    <circle
                      cx={activeSnapGuide.point.xFt}
                      cy={activeSnapGuide.point.yFt}
                      r={handleR * 1.4}
                      fill="rgba(245, 158, 11, 0.28)"
                    />
                    <circle
                      cx={activeSnapGuide.point.xFt}
                      cy={activeSnapGuide.point.yFt}
                      r={handleR * 0.65}
                      fill="#f59e0b"
                      stroke="#ffffff"
                      strokeWidth={stroke * 1.2}
                    />
                  </g>
                ) : null}
              </g>
            ) : null}
          </svg>

          {/* Empty-floor floating starter CTA */}
          {roomsOnFloor.length === 0 && onAddRoom ? (
            <div
              data-testid="room-list-empty"
              style={{
                position: "absolute",
                bottom: 16,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 25,
                width: "calc(100% - 92px)",
                maxWidth: 280,
                padding: "10px 12px",
                borderRadius: 14,
                backgroundColor: "rgba(255, 255, 255, 0.96)",
                backdropFilter: "blur(8px)",
                WebkitBackdropFilter: "blur(8px)",
                border: "1px solid #cbd5e1",
                boxShadow: "0 8px 24px rgba(15, 23, 42, 0.16)",
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: 8,
                textAlign: "center",
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 700, color: "#0f172a" }}>
                No rooms on this floor yet
              </span>
              <button
                type="button"
                data-testid="add-first-room-btn"
                onClick={onAddRoom}
                style={{
                  width: "100%",
                  minHeight: 44,
                  padding: "0 14px",
                  borderRadius: 10,
                  border: "1px solid #0369a1",
                  backgroundColor: "#0369a1",
                  color: "#ffffff",
                  fontSize: 13,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 6,
                  cursor: "pointer",
                }}
              >
                <Plus size={16} aria-hidden="true" />
                <span>Add Your First Room</span>
              </button>
            </div>
          ) : null}

          {/* Selected room floating bottom pill */}
          {selectedRoom ? (
            <div
              data-testid="selected-room-pill"
              style={{
                position: "absolute",
                bottom: 14,
                left: 10,
                right: 70,
                zIndex: 25,
                padding: "8px 10px",
                borderRadius: 14,
                backgroundColor: "rgba(255, 255, 255, 0.96)",
                backdropFilter: "blur(8px)",
                WebkitBackdropFilter: "blur(8px)",
                border: "1.5px solid #0284c7",
                boxShadow: "0 8px 24px rgba(15, 23, 42, 0.18)",
                display: "flex",
                flexDirection: "column",
                gap: 7,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "baseline",
                  justifyContent: "space-between",
                  gap: 6,
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: "#0f172a",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {selectedRoom.label}
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#475569",
                    whiteSpace: "nowrap",
                    flexShrink: 0,
                  }}
                >
                  {`${hazardStyle(selectedRoom.hazardClass).tag} · ${dims(
                    computePolygonBounds(selectedRoom.verticesFt).width,
                    computePolygonBounds(selectedRoom.verticesFt).height,
                  )}`}
                </span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button
                  type="button"
                  data-testid="selected-room-edit-btn"
                  aria-label={`Edit ${selectedRoom.label}`}
                  onClick={() => onEditRoom?.(selectedRoom)}
                  style={{
                    ...PILL_ACTION_BTN,
                    border: "1px solid #0369a1",
                    backgroundColor: "#e0f2fe",
                    color: "#0c4a6e",
                  }}
                >
                  <Pencil size={13} aria-hidden="true" />
                  <span>Edit</span>
                </button>
                <button
                  type="button"
                  data-testid="selected-room-copy-btn"
                  aria-label={`Copy ${selectedRoom.label}`}
                  onClick={() => {
                    const nextId = copyRoom(selectedRoom.id);
                    if (nextId) onSelectRoom(nextId);
                  }}
                  style={{
                    ...PILL_ACTION_BTN,
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#f8fafc",
                    color: "#0f172a",
                  }}
                >
                  <Copy size={13} aria-hidden="true" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  data-testid="selected-room-delete-btn"
                  aria-label={`Delete ${selectedRoom.label}`}
                  onClick={handleDeleteSelectedRoom}
                  style={{
                    ...PILL_ACTION_BTN,
                    border: "1px solid #fca5a5",
                    backgroundColor: "#fef2f2",
                    color: "#991b1b",
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    );
  },
);
