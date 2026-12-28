import { type MouseEvent as ME, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ftToM, mToFt } from "../../../engine/units";
import type { GraphEdge, GraphNode, RoomPolygon } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import {
  evaluateFloorplanCoverage,
  evaluateInstalledSpatialViolations,
} from "../../canvas/sprinklerCoverage";
import {
  type ViewBoxRect,
  clientToSvgWorld,
  computePolygonCentroid,
  isPointInPolygon2D,
  zoomViewBoxAtCursor,
} from "../../canvas/svgPointerMath";
import { TraceFloorBar } from "./TraceFloorBar";

export interface MobileSprinklerCanvasProps {
  floorId: string;
  mode: "AUTO" | "MANUAL";
}
type Tool = "SELECT" | "PLACE_HEAD" | "DRAW_PIPE";

const SIZES = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"];
const ECOL: Record<string, string> = { RISER: "#dc2626", FEED_MAIN: "#7c3aed", CROSS_MAIN: "#0284c7" };
const rank = (n: string) => Math.max(0, SIZES.indexOf(n)) * 0.35 + 1;
const snap = (v: number, s: number) => Math.round(Math.round(v / s) * s * 100) / 100;
const fmt = (ft: number, sys: "SI" | "US") =>
  sys === "SI" ? `${ftToM(ft).toFixed(2)} m` : `${ft.toFixed(1)} ft`;
const pts = (a: Array<{ xFt: number; yFt: number }>) => a.map((p) => `${p.xFt},${p.yFt}`).join(" ");
const eCol = (e: GraphEdge) => ECOL[e.group] ?? (rank(e.nominalIn) >= 1.7 ? "#2563eb" : "#0f766e");
const TOOLS: Array<[Tool, string, string]> = [
  ["SELECT", "tool-select-btn", "Select"],
  ["PLACE_HEAD", "tool-place-head-btn", "Place Head"],
  ["DRAW_PIPE", "tool-draw-pipe-btn", "Draw Pipe"],
];
const SHEET =
  ".msc-r{display:flex;flex-direction:column;gap:8px;width:100%}.msc-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.msc-b{min-width:44px;min-height:44px;padding:0 10px;border-radius:8px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}.msc-on{background:#0284c7;border-color:#0369a1;color:#fff}.msc-del{background:#fee2e2;border-color:#fca5a5;color:#991b1b}.msc-svg{width:100%;height:320px;border-radius:12px;border:1px solid #cbd5e1;background:#f8fafc;touch-action:none;user-select:none;display:block}.msc-tag{font-size:12px;font-weight:700;padding:4px 10px;border-radius:999px;background:#dcfce7;color:#166534}.msc-err{background:#fee2e2;color:#991b1b}.msc-card{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff}.msc-t{text-anchor:middle;dominant-baseline:central;font-weight:600;pointer-events:none}.msc-p{cursor:pointer}.msc-rm{fill:rgba(226,232,240,.45);stroke:#94a3b8}.msc-rmx{stroke:#64748b;opacity:.65}.msc-c{fill:rgba(16,185,129,.12);stroke:#10b981;pointer-events:none}.msc-cb{fill:rgba(239,68,68,.12);stroke:#ef4444}.msc-ring{fill:none;stroke:#f59e0b}.msc-info{font-size:12px;color:#0f172a;line-height:1.4}";

function fitBox(rooms: RoomPolygon[], nodes: GraphNode[]): ViewBoxRect {
  const roomVerts = rooms.flatMap((r) => r.verticesFt);
  const all = [...roomVerts, ...nodes];
  if (!all.length) return { minX: -12, minY: -10, width: 72, height: 52 };
  const [xs, ys] = [all.map((p) => p.xFt), all.map((p) => p.yFt)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = Math.max(24, x1 - x0);
  const spanY = Math.max(20, y1 - y0);
  const padX = Math.max(12, spanX * 0.16);
  const padY = Math.max(10, spanY * 0.16);
  const roomMinX = roomVerts.length ? Math.min(...roomVerts.map((p) => p.xFt)) : x0;
  const extraLeft =
    roomVerts.length > 0 && nodes.some((n) => n.xFt < roomMinX - 0.1) ? Math.max(6, padX * 0.5) : 0;
  return {
    minX: x0 - padX - extraLeft,
    minY: y0 - padY,
    width: spanX + padX * 2 + extraLeft,
    height: spanY + padY * 2,
  };
}

const hazTag = (k: string) => (k === "STORAGE_OVER_12FT" ? "STG>12'" : k === "EXCLUDED" ? "EXCLUDED" : k);

export function MobileSprinklerCanvas({ floorId, mode }: MobileSprinklerCanvasProps) {
  const s = useAFSSStore();
  const [inp, sys, svgRef] = [s.projectInput, s.displayUnitSystem, useRef<SVGSVGElement | null>(null)];
  const [tool, setTool] = useState<Tool>("SELECT");
  const [pipeStart, setPipeStart] = useState<string | null>(null);
  useEffect(() => {
    void floorId;
    if (mode !== "MANUAL") setTool("SELECT");
    setPipeStart(null);
  }, [mode, floorId]);

  const floors = inp.floors ?? [];
  const floor = floors.find((f) => f.id === floorId) ?? floors[0];
  const sortedFloors = [...floors].sort((a, b) => a.slabElevationFt - b.slabElevationFt);
  const lowId = sortedFloors[0]?.id ?? floorId;
  const [isLow, slabZ, floorH] = [
    !floor || floor.id === lowId,
    floor?.slabElevationFt ?? 0,
    floor?.floorToFloorHeightFt ?? 12,
  ];
  const firstId = floors[0]?.id ?? "floor-1f";
  const single = floors.length <= 1;

  const traceFloorEnabled = s.traceFloorEnabled;
  const traceFloorId = s.traceFloorId;
  const activeFloorIdx = sortedFloors.findIndex((f) => f.id === floorId);
  const fallbackTraceId =
    activeFloorIdx > 0
      ? sortedFloors[activeFloorIdx - 1].id
      : (sortedFloors.find((f) => f.id !== floorId)?.id ?? null);
  const effectiveTraceFloorId =
    traceFloorEnabled && floors.length >= 2
      ? traceFloorId && traceFloorId !== floorId && floors.some((f) => f.id === traceFloorId)
        ? traceFloorId
        : fallbackTraceId
      : null;
  const traceFloor = effectiveTraceFloorId
    ? (floors.find((f) => f.id === effectiveTraceFloorId) ?? null)
    : null;
  const traceFloorName = traceFloor?.name ?? "";
  const traceIsLow = Boolean(traceFloor && traceFloor.id === lowId);
  const traceIsTop = Boolean(traceFloor && sortedFloors[sortedFloors.length - 1]?.id === traceFloor.id);
  const traceSlabZ = traceFloor?.slabElevationFt ?? 0;
  const traceFloorH = traceFloor?.floorToFloorHeightFt ?? 12;

  const { traceRooms, traceNodeMap, traceEdges } = useMemo(() => {
    const net = inp.network;
    if (!effectiveTraceFloorId || !traceFloor || net.kind !== "graph") {
      return {
        traceRooms: [] as RoomPolygon[],
        traceNodeMap: new Map<string, GraphNode>(),
        traceEdges: [] as GraphEdge[],
      };
    }
    const rooms = (net.boundaries ?? []).filter(
      (r) => r.floorId === effectiveTraceFloorId || (!r.floorId && effectiveTraceFloorId === firstId),
    );
    const maxZ = traceSlabZ + traceFloorH + (traceIsTop ? 40 : 0.5);
    const traceNodes = net.nodes.filter(
      (n) =>
        ((n.kind === "RISER_BASE" || n.kind === "SUPPLY") && traceIsLow) ||
        (n.zFt >= traceSlabZ - 1 && n.zFt <= maxZ),
    );
    const nodeMap = new Map(traceNodes.map((n) => [n.id, n]));
    const edges = net.edges.filter(
      (e) =>
        nodeMap.has(e.fromNodeId) &&
        nodeMap.has(e.toNodeId) &&
        (e.group === "RISER" || e.group === "FEED_MAIN" || e.group === "CROSS_MAIN"),
    );
    return { traceRooms: rooms, traceNodeMap: nodeMap, traceEdges: edges };
  }, [
    inp.network,
    effectiveTraceFloorId,
    traceFloor,
    firstId,
    traceIsLow,
    traceIsTop,
    traceSlabZ,
    traceFloorH,
  ]);

  const d = useMemo(() => {
    const net = inp.network;
    const g = net.kind === "graph";
    const rooms = g
      ? (net.boundaries ?? []).filter((r) => r.floorId === floorId || (!r.floorId && floorId === firstId))
      : [];
    const nodes = g
      ? net.nodes.filter(
          (n) =>
            ((n.kind === "RISER_BASE" || n.kind === "SUPPLY") && isLow) ||
            (n.zFt >= slabZ - 1 && n.zFt <= slabZ + floorH + 40),
        )
      : [];
    const map = new Map(nodes.map((n) => [n.id, n]));
    const edges = g ? net.edges.filter((e) => map.has(e.fromNodeId) && map.has(e.toNodeId)) : [];
    const rIds = new Set(rooms.map((r) => r.id));
    const bad = new Set<string>();
    let flags = 0;
    const fb = s.lastResult.payload?.spatialViolations ?? [];
    for (const v of evaluateInstalledSpatialViolations(inp, s.headCadMetaById, fb)) {
      const toks = v.elementId.split(/(?:<->|->|--|[\s,/|:]+)/).filter(Boolean);
      const hit =
        single ||
        map.has(v.elementId) ||
        rIds.has(v.elementId) ||
        toks.some((t) => map.has(t) || rIds.has(t));
      if (hit) flags++;
      for (const id of [v.elementId, ...toks]) if (map.has(id)) bad.add(id);
    }
    return { rooms, nodes, map, edges, heads: nodes.filter((n) => n.kind === "SPRINKLER"), bad, flags };
  }, [inp, s.headCadMetaById, s.lastResult, floorId, firstId, slabZ, floorH, isLow, single]);

  const cov = useMemo(() => {
    if (!s.canvasShowCoverage) return null;
    const p = {
      projectInput: inp,
      lastResult: s.lastResult,
      nodes: d.nodes,
      boundaries: d.rooms,
      zoneMetaById: s.zoneCadMetaById,
      headMetaById: s.headCadMetaById,
    };
    return evaluateFloorplanCoverage(p);
  }, [s.canvasShowCoverage, inp, s.lastResult, d.nodes, d.rooms, s.zoneCadMetaById, s.headCadMetaById]);

  const [vb, setVb] = useState<ViewBoxRect>(() => fitBox(d.rooms, d.nodes));
  const nodeCount = d.nodes.length;
  const hasLayoutNodes = d.heads.length > 0 && d.edges.length > 0;
  const fitRef = useRef({ r: d.rooms, n: d.nodes });
  fitRef.current = { r: d.rooms, n: d.nodes };
  const prevFitRef = useRef({ floorId, nodeCount, hasLayoutNodes });
  useEffect(() => {
    const prev = prevFitRef.current;
    const floorChanged = prev.floorId !== floorId;
    const layoutAppeared = !prev.hasLayoutNodes && hasLayoutNodes;
    const significantNodeDelta = Math.abs(nodeCount - prev.nodeCount) >= 2;
    prevFitRef.current = { floorId, nodeCount, hasLayoutNodes };
    if (floorChanged || significantNodeDelta || (layoutAppeared && mode === "AUTO")) {
      setVb(fitBox(fitRef.current.r, fitRef.current.n));
    }
  }, [floorId, nodeCount, hasLayoutNodes, mode]);

  const zoom = useCallback(
    (f: number) =>
      setVb((v) =>
        zoomViewBoxAtCursor(v, { xFt: v.minX + v.width / 2, yFt: v.minY + v.height / 2 }, f, 8, 600),
      ),
    [],
  );
  const fit = useCallback(() => setVb(fitBox(d.rooms, d.nodes)), [d.rooms, d.nodes]);
  const hatch = `excl-${floorId.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const sw = Math.max(0.08, vb.width / 220);
  const hR = Math.max(0.7, Math.min(2.2, vb.width / 44));
  const fs = Math.max(0.85, Math.min(2.8, vb.width / 32));
  const step = sys === "SI" ? mToFt(0.5) : 1;
  const dash = `${sw * 2} ${sw * 1.5}`;

  const onBgClick = (e: ME<SVGSVGElement>) => {
    if (mode === "MANUAL" && tool === "PLACE_HEAD") {
      const w = clientToSvgWorld(svgRef.current, e.clientX, e.clientY, vb);
      const [xFt, yFt] = [snap(w.xFt, step), snap(w.yFt, step)];
      const rm = d.rooms.find((r) => isPointInPolygon2D({ xFt, yFt }, r.verticesFt));
      const zFt = slabZ + (rm?.ceilingHeightFt ?? floorH);
      s.addCanvasNode({ kind: "SPRINKLER", xFt, yFt, zFt, kFactor: rm?.kFactor ?? inp.kFactor });
      return s.recordManualSprinklerEdit();
    }
    s.setSelectedCanvasNodeId(null);
    s.setSelectedCanvasEdgeId(null);
    setPipeStart(null);
  };
  const onNodeClick = (e: ME<SVGGElement>, n: GraphNode) => {
    e.stopPropagation();
    if (mode === "MANUAL" && tool === "DRAW_PIPE") {
      if (!pipeStart || pipeStart === n.id) return setPipeStart(pipeStart === n.id ? null : n.id);
      s.addCanvasEdge(pipeStart, n.id, { group: "BRANCH" });
      s.recordManualSprinklerEdit();
      return setPipeStart(null);
    }
    s.setSelectedCanvasNodeId(n.id);
    s.setSelectedCanvasEdgeId(null);
  };
  const onEdgeClick = (e: ME<SVGGElement>, edge: GraphEdge) => {
    e.stopPropagation();
    if (mode === "MANUAL" && tool === "DRAW_PIPE") return;
    s.setSelectedCanvasEdgeId(edge.id);
    s.setSelectedCanvasNodeId(null);
  };
  const selN = s.selectedCanvasNodeId ? (d.map.get(s.selectedCanvasNodeId) ?? null) : null;
  const selE = s.selectedCanvasEdgeId ? (d.edges.find((e) => e.id === s.selectedCanvasEdgeId) ?? null) : null;
  const onDel = () => {
    if (selN) s.deleteCanvasNode(selN.id);
    else if (selE) s.deleteCanvasEdge(selE.id);
    else return;
    s.recordManualSprinklerEdit();
  };
  const btn = (id: string, l: string, fn: () => void, a = l, on?: boolean, red?: boolean) => {
    const c = `msc-b${on ? " msc-on" : ""}${red ? " msc-del" : ""}`;
    const bp = {
      type: "button" as const,
      "data-testid": id,
      "aria-label": a,
      "aria-pressed": on,
      onClick: fn,
      className: c,
    };
    return (
      <button key={id} {...bp}>
        {l}
      </button>
    );
  };
  const t1 = selN
    ? `${selN.id} · ${selN.kind}${selN.kFactor ? ` · K${selN.kFactor}` : ""}`
    : selE
      ? `${selE.id} · ${selE.group} · ${selE.nominalIn}"`
      : "";
  const t2 = selN
    ? `(${fmt(selN.xFt, sys)}, ${fmt(selN.yFt, sys)}, ${fmt(selN.zFt, sys)})${d.bad.has(selN.id) ? " · Spatial Flag" : ""}`
    : selE
      ? `${selE.fromNodeId} → ${selE.toNodeId} · ${fmt(selE.lengthFt, sys)}`
      : "";
  const vbS = `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;
  const tagC = `msc-tag${d.flags ? " msc-err" : ""}`;
  const pick = (t: Tool) => () => {
    setTool(t);
    setPipeStart(null);
  };
  const covSt = { strokeWidth: sw * 0.9, strokeDasharray: dash };
  const svgP = { ref: svgRef, className: "msc-svg", viewBox: vbS, onClick: onBgClick };

  return (
    <div className="msc-r">
      <style>{SHEET}</style>
      <TraceFloorBar activeFloorId={floorId} showSnapToggle={false} />
      <div className="msc-bar">
        {mode === "MANUAL" && TOOLS.map(([t, id, l]) => btn(id, l, pick(t), l, tool === t))}
        {btn(
          "toggle-coverage-btn",
          "Coverage",
          s.toggleCanvasShowCoverage,
          "Toggle coverage overlay",
          s.canvasShowCoverage,
        )}
        <div className="msc-bar" style={{ marginLeft: "auto", gap: 4 }}>
          {btn("sprinkler-zoom-out-btn", "-", () => zoom(1.25), "Zoom out canvas")}
          {btn("sprinkler-zoom-in-btn", "+", () => zoom(0.8), "Zoom in canvas")}
          {btn("sprinkler-zoom-fit-btn", "Fit", fit, "Fit canvas to floor")}
        </div>
      </div>
      <div className="msc-bar" style={{ justifyContent: "space-between" }}>
        <span data-testid="sprinkler-summary-badge" className={tagC}>
          {d.heads.length} heads · {d.flags} flags
        </span>
        {mode === "MANUAL" && tool === "DRAW_PIPE" && pipeStart && (
          <span style={{ fontSize: 12, fontWeight: 600, color: "#0369a1" }}>
            From {pipeStart} → tap target
          </span>
        )}
      </div>
      <svg data-testid="mobile-sprinkler-canvas-svg" {...svgP}>
        <defs>
          <pattern
            id={hatch}
            width={3}
            height={3}
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1={0} y1={0} x2={0} y2={3} stroke="#94a3b8" strokeWidth={0.6} />
          </pattern>
        </defs>
        {effectiveTraceFloorId && (
          <g data-testid="sprinkler-trace-ghost-layer" style={{ pointerEvents: "none" }}>
            {traceRooms.map((r) => {
              if (!r.verticesFt.length) return null;
              return (
                <polygon
                  key={`trace-room-${r.id}`}
                  points={pts(r.verticesFt)}
                  fill="rgba(99, 102, 241, 0.06)"
                  stroke="#6366f1"
                  strokeOpacity={0.44}
                  strokeWidth={sw * 1.15}
                  strokeDasharray={dash}
                />
              );
            })}
            {traceEdges.map((e) => {
              const [f, t] = [traceNodeMap.get(e.fromNodeId), traceNodeMap.get(e.toNodeId)];
              if (!f || !t) return null;
              return (
                <line
                  key={`trace-edge-${e.id}`}
                  x1={f.xFt}
                  y1={f.yFt}
                  x2={t.xFt}
                  y2={t.yFt}
                  stroke="#6366f1"
                  strokeOpacity={0.34}
                  strokeWidth={sw * (rank(e.nominalIn) + 0.6)}
                  strokeDasharray={dash}
                  strokeLinecap="round"
                />
              );
            })}
            {traceRooms.map((r) => {
              if (!r.verticesFt.length) return null;
              const c = computePolygonCentroid(r.verticesFt);
              return (
                <text
                  key={`trace-label-${r.id}`}
                  x={c.xFt}
                  y={c.yFt}
                  fontSize={fs * 0.78}
                  fill="#4338ca"
                  fillOpacity={0.62}
                  className="msc-t"
                >
                  {traceFloorName ? `${r.label} (${traceFloorName})` : r.label}
                </text>
              );
            })}
          </g>
        )}
        {d.rooms.map((r) => {
          const ex = r.sprinklerType === "EXCLUDED";
          const da = ex ? dash : undefined;
          const rf = ex ? `url(#${hatch})` : undefined;
          return (
            <g key={r.id} data-testid={`sprinkler-room-${r.id}`}>
              <polygon
                points={pts(r.verticesFt)}
                className={ex ? "msc-rmx" : "msc-rm"}
                fill={rf}
                strokeWidth={sw * 1.2}
                strokeDasharray={da}
              />
            </g>
          );
        })}
        {cov &&
          d.heads.map((n) => {
            const [ev, t] = [cov.headById[n.id], `coverage-shape-${n.id}`];
            const c = `msc-c${d.bad.has(n.id) ? " msc-cb" : ""}`;
            const rr = ev?.effectiveReachFt ?? cov.limits.maxSpacingFt / Math.SQRT2;
            if (ev?.orientation === "SIDEWALL" && ev.footprintPolygonFt?.length) {
              return (
                <polygon
                  key={t}
                  data-testid={t}
                  points={pts(ev.footprintPolygonFt)}
                  className={c}
                  {...covSt}
                />
              );
            }
            return <circle key={t} data-testid={t} cx={n.xFt} cy={n.yFt} r={rr} className={c} {...covSt} />;
          })}
        {d.edges.map((e) => {
          const [f, t] = [d.map.get(e.fromNodeId), d.map.get(e.toNodeId)];
          if (!f || !t) return null;
          const [sel, ln] = [e.id === s.selectedCanvasEdgeId, { x1: f.xFt, y1: f.yFt, x2: t.xFt, y2: t.yFt }];
          const [sc, lw] = [sel ? "#f59e0b" : eCol(e), sw * (rank(e.nominalIn) + (sel ? 1.8 : 0.8))];
          return (
            <g
              key={e.id}
              data-testid={`pipe-edge-${e.id}`}
              className="msc-p"
              onClick={(ev) => onEdgeClick(ev, e)}
            >
              <line {...ln} stroke="transparent" strokeWidth={Math.max(sw * 6, hR * 1.8)} />
              <line {...ln} stroke={sc} strokeWidth={lw} strokeLinecap="round" />
            </g>
          );
        })}
        {d.nodes.map((n) => {
          const isH = n.kind === "SPRINKLER";
          const low = n.kind === "RISER_BASE" || n.kind === "SUPPLY";
          const bad = d.bad.has(n.id);
          const sel = n.id === s.selectedCanvasNodeId || n.id === pipeStart;
          const ds = isH ? (bad ? "violation" : "ok") : n.kind;
          const fl = isH ? (bad ? "#dc2626" : "#16a34a") : low ? "#94a3b8" : "#334155";
          const [nt, op, oc] = [
            `canvas-node-${n.id}`,
            low ? 0.55 : 1,
            (ev: ME<SVGGElement>) => onNodeClick(ev, n),
          ];
          return (
            <g key={n.id} data-testid={nt} data-status={ds} className="msc-p" onClick={oc} opacity={op}>
              <circle cx={n.xFt} cy={n.yFt} r={hR * 1.9} fill="transparent" />
              {sel && (
                <circle cx={n.xFt} cy={n.yFt} r={hR * 1.45} className="msc-ring" strokeWidth={sw * 1.8} />
              )}
              <circle
                cx={n.xFt}
                cy={n.yFt}
                r={isH ? hR : hR * 0.85}
                fill={fl}
                stroke="#fff"
                strokeWidth={sw * 1.1}
              />
            </g>
          );
        })}
        <g data-testid="sprinkler-room-labels-layer" style={{ pointerEvents: "none" }}>
          {d.rooms.map((r) => {
            if (!r.verticesFt.length) return null;
            const ex = r.sprinklerType === "EXCLUDED";
            const hazText = hazTag(ex ? "EXCLUDED" : (r.hazardClass ?? inp.hazardClass));
            const xs = r.verticesFt.map((v) => v.xFt);
            const ys = r.verticesFt.map((v) => v.yFt);
            const [rMinX, rMaxX] = [Math.min(...xs), Math.max(...xs)];
            const [rMinY, rMaxY] = [Math.min(...ys), Math.max(...ys)];
            const rH = Math.max(0, rMaxY - rMinY);
            const c = computePolygonCentroid(r.verticesFt);
            const nameFs = fs * 0.85;
            const hazFs = fs * 0.68;
            const pillW = Math.max(r.label.length * nameFs * 0.56, hazText.length * hazFs * 0.56) + fs * 1.1;
            const pillH = fs * 2.15;
            const labelX =
              rMaxX - rMinX > pillW + sw * 2
                ? Math.max(rMinX + pillW / 2 + sw, Math.min(rMaxX - pillW / 2 - sw, c.xFt))
                : c.xFt;
            const offset = Math.min(rH * 0.28, pillH / 2 + Math.max(fs * 0.35, sw * 2.5));
            const labelY = rH > pillH * 1.4 ? rMinY + offset : c.yFt;
            return (
              <g key={r.id} data-testid={`sprinkler-room-label-${r.id}`}>
                <rect
                  x={labelX - pillW / 2}
                  y={labelY - pillH / 2}
                  width={pillW}
                  height={pillH}
                  rx={fs * 0.35}
                  ry={fs * 0.35}
                  fill="rgba(255,255,255,0.92)"
                  stroke="#cbd5e1"
                  strokeWidth={sw * 0.9}
                />
                <text
                  x={labelX}
                  y={labelY - fs * 0.42}
                  fontSize={nameFs}
                  fill={ex ? "#475569" : "#0f172a"}
                  className="msc-t"
                >
                  {r.label}
                </text>
                <text
                  x={labelX}
                  y={labelY + fs * 0.46}
                  fontSize={hazFs}
                  fill={ex ? "#64748b" : "#475569"}
                  className="msc-t"
                >
                  {hazText}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
      {(selN || selE) && (
        <div data-testid="sprinkler-mini-inspector" className="msc-card">
          <div className="msc-info">
            <b>{t1}</b>
            <div style={{ color: "#475569" }}>{t2}</div>
          </div>
          {btn("inspector-delete-btn", "Delete", onDel, "Delete selected element", undefined, true)}
        </div>
      )}
    </div>
  );
}
