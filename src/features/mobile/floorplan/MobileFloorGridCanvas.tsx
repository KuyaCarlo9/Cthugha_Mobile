import type { CSSProperties, PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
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

export interface MobileFloorGridCanvasProps {
  floorId: string;
  selectedRoomId: string | null;
  onSelectRoom: (roomId: string | null) => void;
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
const snap = (n: number, step: number) => round3(Math.round(n / step) * step);
const hazardStyle = (k?: string) => {
  const [tag, fill, stroke, text, dashed] = (k && HAZARD_MAP[k]) || HAZARD_MAP.EXCLUDED;
  return { tag, fill, stroke, text, dashed };
};

function computeFitViewBox(rooms: RoomPolygon[], riser: { xFt: number; yFt: number }): ViewBoxRect {
  if (rooms.length === 0) {
    return { minX: Math.min(-6, riser.xFt - 10), minY: Math.min(-6, riser.yFt - 10), width: 60, height: 50 };
  }
  const pts = [...rooms.flatMap((r) => r.verticesFt), riser];
  const xs = pts.map((p) => p.xFt);
  const ys = pts.map((p) => p.yFt);
  const minX = Math.min(...xs) - 8;
  const minY = Math.min(...ys) - 8;
  return {
    minX,
    minY,
    width: Math.max(24, Math.max(...xs) - Math.min(...xs)) + 16,
    height: Math.max(20, Math.max(...ys) - Math.min(...ys)) + 16,
  };
}

const BTN_STYLE: CSSProperties = {
  minWidth: 44,
  minHeight: 44,
  padding: "0 10px",
  borderRadius: 8,
  border: "1px solid #cbd5e1",
  backgroundColor: "#fff",
  color: "#0f172a",
  fontWeight: 700,
  cursor: "pointer",
};

const SVG_STYLE: CSSProperties = {
  width: "100%",
  height: 300,
  borderRadius: 12,
  border: "1px solid #cbd5e1",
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

export function MobileFloorGridCanvas({ floorId, selectedRoomId, onSelectRoom }: MobileFloorGridCanvasProps) {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const unitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const moveRoomOnFloor = useAFSSStore((s) => s.moveRoomOnFloor);
  const updateRoomVertex = useAFSSStore((s) => s.updateRoomVertex);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    roomId: string;
    idx: number;
    lastX: number;
    lastY: number;
  } | null>(null);
  const minorId = `mgrid-${floorId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const majorId = `${minorId}-maj`;
  const snapStepFt = unitSystem === "SI" ? mToFt(0.5) : 1;
  const majorStepFt = unitSystem === "SI" ? mToFt(2) : 5;
  const firstFloorId = projectInput.floors?.[0]?.id ?? "floor-1f";

  const roomsOnFloor = useMemo(() => {
    if (projectInput.network.kind !== "graph") return [];
    return (projectInput.network.boundaries ?? []).filter(
      (r) => r.floorId === floorId || (!r.floorId && floorId === firstFloorId),
    );
  }, [projectInput.network, floorId, firstFloorId]);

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

  const [viewBox, setViewBox] = useState<ViewBoxRect>(() => computeFitViewBox(roomsOnFloor, riserPos));
  const fitRef = useRef({ rooms: roomsOnFloor, riser: riserPos });
  fitRef.current = { rooms: roomsOnFloor, riser: riserPos };

  useEffect(() => {
    void floorId;
    setViewBox(computeFitViewBox(fitRef.current.rooms, fitRef.current.riser));
  }, [floorId]);

  const handleZoom = useCallback((f: number) => {
    setViewBox((v) =>
      zoomViewBoxAtCursor(v, { xFt: v.minX + v.width / 2, yFt: v.minY + v.height / 2 }, f, 10, 600),
    );
  }, []);
  const handleFit = useCallback(
    () => setViewBox(computeFitViewBox(roomsOnFloor, riserPos)),
    [roomsOnFloor, riserPos],
  );

  const stroke = Math.max(0.08, viewBox.width / 220);
  const fs = Math.max(0.9, Math.min(3.2, viewBox.width / 28));
  const handleR = Math.max(0.75, viewBox.width / 36);
  const riserR = Math.max(1.1, viewBox.width / 26);

  const startDrag = (e: ReactPointerEvent<SVGGElement>, room: RoomPolygon, idx = -1) => {
    e.stopPropagation();
    if (idx < 0 && selectedRoomId !== room.id) return onSelectRoom(room.id);
    if (idx >= 0) onSelectRoom(room.id);
    const w = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, viewBox);
    const lastX = idx >= 0 ? room.verticesFt[idx].xFt : snap(w.xFt, snapStepFt);
    const lastY = idx >= 0 ? room.verticesFt[idx].yFt : snap(w.yFt, snapStepFt);
    dragRef.current = { pointerId: e.pointerId, roomId: room.id, idx, lastX, lastY };
    try {
      (svgRef.current ?? e.currentTarget).setPointerCapture?.(e.pointerId);
    } catch {
      /* Ignore in jsdom */
    }
  };

  const onMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const w = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, viewBox);
    const sx = snap(w.xFt, snapStepFt);
    const sy = snap(w.yFt, snapStepFt);
    if (Math.abs(sx - d.lastX) <= 1e-6 && Math.abs(sy - d.lastY) <= 1e-6) return;
    if (d.idx < 0) moveRoomOnFloor(d.roomId, round3(sx - d.lastX), round3(sy - d.lastY));
    else updateRoomVertex(d.roomId, d.idx, sx, sy);
    d.lastX = sx;
    d.lastY = sy;
  };

  const endDrag = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) dragRef.current = null;
  };

  const dims = (wFt: number, hFt: number) =>
    unitSystem === "SI"
      ? `${ftToM(wFt).toFixed(1)}×${ftToM(hFt).toFixed(1)} m`
      : `${wFt.toFixed(1)}×${hFt.toFixed(1)} ft`;

  const zoomBtns = [
    ["grid-zoom-out-btn", "Zoom out grid", "-", () => handleZoom(1.25), 15],
    ["grid-zoom-in-btn", "Zoom in grid", "+", () => handleZoom(0.8), 15],
    ["grid-zoom-fit-btn", "Fit grid to rooms", "Fit", handleFit, 13],
  ] as const;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, width: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 600, color: "#475569" }}>
          Snap: {unitSystem === "SI" ? "0.5 m" : "1 ft"} · R = Riser
        </span>
        <div style={{ display: "flex", gap: 6 }}>
          {zoomBtns.map(([id, aria, label, fn, fontSize]) => (
            <button
              key={id}
              type="button"
              data-testid={id}
              aria-label={aria}
              onClick={fn}
              style={{ ...BTN_STYLE, fontSize }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <svg
        ref={svgRef}
        data-testid="mobile-floor-grid-svg"
        viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerDown={() => onSelectRoom(null)}
        onPointerMove={onMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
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
              onPointerDown={(e) => startDrag(e, room)}
              style={{ cursor: sel ? "grab" : "pointer" }}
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
                room.verticesFt.map((v, idx) => (
                  <g
                    key={idx}
                    data-testid={`room-vertex-handle-${room.id}-${idx}`}
                    data-vertex-index={idx}
                    onPointerDown={(e) => startDrag(e, room, idx)}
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
      </svg>
    </div>
  );
}
