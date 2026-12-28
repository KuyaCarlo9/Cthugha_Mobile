import { GitCommitHorizontal, Layers, Maximize2, Ruler, ShieldAlert } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  computeBlueprintDimensions,
  computeEquipmentCallouts,
  getNominalPipeDisplayLabel,
} from "../../../export/blueprintDetailsMath";
import { buildRiserDiagramModel } from "../../../export/riserDiagramVector";
import { ftToM } from "../../../engine/units";
import type {
  CanvasEquipmentMarker,
  FloorLevelSpec,
  GraphEdge,
  GraphNode,
  NominalPipeSize,
  RoomPolygon,
} from "../../../schema/afss.schema";
import { type DisplayUnitSystem, useAFSSStore } from "../../../store/useAFSSStore";
import { computePolygonCentroid, type ViewBoxRect } from "../../canvas/svgPointerMath";
import { computePipeHangerMarkers } from "../floorplan/fireProtectionOverlayMath";
import {
  type ClientPoint,
  computePanViewBox,
  computePinchZoomViewBox,
  computeWheelZoomViewBox,
  computeZoomPercent,
} from "../floorplan/touchCanvasGestures";

interface BpPipeSeg {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  group: GraphEdge["group"];
  nominalIn: NominalPipeSize;
}

interface BpScene {
  rooms: RoomPolygon[];
  pipes: BpPipeSeg[];
  nodes: GraphNode[];
  heads: Array<{ id: string; xFt: number; yFt: number }>;
  markers: CanvasEquipmentMarker[];
  riser: { xFt: number; yFt: number };
  reducers: Array<{ id: string; xFt: number; yFt: number }>;
}

const DEFAULT_FLOOR: FloorLevelSpec = {
  id: "floor-1f",
  name: "1F",
  kind: "MAIN",
  slabElevationFt: 0,
  floorToFloorHeightFt: 12,
  sortOrder: 0,
};

const NOM_ORDER: NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"];
const pipeRank = (sz: NominalPipeSize) => Math.max(0, NOM_ORDER.indexOf(sz));

const hazTag = (k: string) => (k === "STORAGE_OVER_12FT" ? "STG>12'" : k === "EXCLUDED" ? "EXCL" : k);
const formatFloorLabel = (fl: FloorLevelSpec) => {
  const raw = (fl.name || fl.id || "").trim();
  if (/^floor[-_\s]+/i.test(raw)) {
    return raw
      .replace(/^floor[-_\s]+/i, "")
      .replace(/[-_]+/g, " ")
      .toUpperCase();
  }
  return raw || "1F";
};

const roomFillHex = (room: RoomPolygon, fallbackHaz: string): string => {
  if (room.sprinklerType === "EXCLUDED") return "#eef1f4";
  const hz = room.hazardClass ?? fallbackHaz;
  if (hz === "LH") return "#eef8fd";
  if (hz === "OH1") return "#f0faf1";
  if (hz === "OH2") return "#fef7e9";
  return "#fdf0ee";
};

const coverageRadiusFt = (hazardClass: string): number => {
  if (hazardClass === "LH") return 7.5;
  if (hazardClass === "EH1" || hazardClass === "EH2" || hazardClass === "STORAGE_OVER_12FT") return 5.6;
  return 6.4;
};

const pipeColor = (group: GraphEdge["group"]): string => {
  if (group === "RISER") return "#b91c1c";
  if (group === "FEED_MAIN") return "#0f3a6d";
  if (group === "CROSS_MAIN") return "#1d5f9a";
  return "#0e7490";
};

const CSS = `
.bp-wrap{display:flex;flex-direction:column;gap:10px;max-width:100%}
.bp-chips{display:flex;gap:6px;overflow-x:auto;padding-bottom:2px;-webkit-overflow-scrolling:touch}
.bp-layer-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;border:0;padding:0;margin:0;min-width:0}
.bp-lchip{display:inline-flex;align-items:center;gap:4px;min-height:30px;padding:3px 9px;border-radius:999px;border:1px solid #cbd5e1;background:#ffffff;color:#334155;font-size:11px;font-weight:700;cursor:pointer;white-space:nowrap}
.bp-lchip--on{border-color:#0f172a;background:#0f172a;color:#ffffff}
.bp-frame{border-radius:10px;overflow:hidden;border:2px solid #0f172a;background:#ffffff;color:#0f172a;box-shadow:0 2px 6px rgba(15,23,42,.08)}
.bp-inner-border{margin:4px;border:1px solid #334155;position:relative;background:#ffffff;overflow:hidden}
.bp-sheet-hdr{display:flex;justify-content:space-between;align-items:center;gap:6px;padding:6px 8px;background:#f1f5f9;border-bottom:1px solid #0f172a;font-size:10px}
.bp-sheet-title{font-weight:800;color:#0f172a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.bp-sheet-code{font-weight:800;color:#1e3a8a;white-space:nowrap;flex-shrink:0}
.bp-svg-stage{position:relative;touch-action:none;user-select:none;background:#ffffff}
.bp-svg{width:100%;height:286px;display:block;background:#ffffff;touch-action:none}
.bp-zoom-hud{position:absolute;left:6px;top:6px;z-index:4;display:inline-flex;align-items:center;gap:4px}
.bp-fit-btn{display:inline-flex;align-items:center;gap:3px;min-height:26px;padding:2px 7px;border-radius:6px;border:1px solid #0f172a;background:rgba(255,255,255,.94);color:#0f172a;font-size:10px;font-weight:800;cursor:pointer}
.bp-zoom-pill{font-size:10px;font-weight:700;padding:2px 6px;border-radius:6px;background:rgba(15,23,42,.86);color:#fff;font-variant-numeric:tabular-nums}
.bp-north{position:absolute;right:6px;top:6px;z-index:4;display:flex;flex-direction:column;align-items:center;justify-content:center;width:36px;height:40px;border-radius:6px;border:1px solid #0f172a;background:rgba(255,255,255,.95);pointer-events:none}
.bp-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;padding:6px 8px;border-top:1px solid #0f172a;background:#f8fafc;font-size:10px;color:#0f172a}
.bp-scale{display:inline-flex;align-items:center;gap:5px;font-weight:800}
.bp-tick{display:inline-block;width:28px;height:4px;border-left:2px solid #0f172a;border-right:2px solid #0f172a;border-bottom:2px solid #0f172a}
.bp-legend{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:4px 6px;padding:7px 8px;border-top:1px solid #cbd5e1;background:#ffffff;font-size:9.5px;color:#1e293b}
.bp-lg-item{display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.bp-lg-sw{display:inline-flex;align-items:center;justify-content:center;width:14px;height:11px;flex-shrink:0;font-size:7px;font-weight:800}
.bp-hdr{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:center;gap:6px;margin-bottom:8px}
.bp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}
.bp-cell{border:1px solid #cbd5e1;border-radius:8px;padding:6px 8px;background:#f8fafc;min-width:0}
.bp-lbl{font-size:9.5px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#475569;margin-bottom:2px}
.bp-val{font-size:11.5px;font-weight:700;color:#0f172a;word-break:break-word}
`;

function buildSchematic(
  haz: string,
  runFt: number,
  bIn: number,
  hIn: number,
  sB: number,
  sL: number,
): BpScene {
  const [bN, hN] = [Math.max(2, Math.min(6, bIn)), Math.max(2, Math.min(6, hIn))];
  const [wFt, hFt, ox] = [
    Math.max(20, (hN + 0.5) * sB),
    Math.max(20, (bN + 0.5) * sL),
    Math.min(24, Math.max(10, runFt * 0.15)),
  ];
  const pipes: BpPipeSeg[] = [
    { id: "m", x1: 4, y1: hFt / 2, x2: ox, y2: hFt / 2, group: "FEED_MAIN", nominalIn: "4" },
  ];
  const heads: BpScene["heads"] = [];
  const nodes: GraphNode[] = [{ id: "sch-riser", kind: "RISER_BASE", xFt: 4, yFt: hFt / 2, zFt: 0 }];
  for (let b = 0; b < bN; b += 1) {
    const y = (b + 0.75) * sL;
    pipes.push(
      { id: `c-${b}`, x1: ox, y1: hFt / 2, x2: ox, y2: y, group: "CROSS_MAIN", nominalIn: "2-1/2" },
      { id: `b-${b}`, x1: ox, y1: y, x2: ox + (hN - 0.25) * sB, y2: y, group: "BRANCH", nominalIn: "1-1/2" },
    );
    for (let h = 0; h < hN; h += 1) {
      const id = `h-${b}-${h}`;
      const xFt = ox + (h + 0.75) * sB;
      heads.push({ id, xFt, yFt: y });
      nodes.push({ id, kind: "SPRINKLER", xFt, yFt: y, zFt: 12 });
    }
  }
  const v = [
    { xFt: ox - 2, yFt: 0 },
    { xFt: ox + wFt, yFt: 0 },
    { xFt: ox + wFt, yFt: hFt },
    { xFt: ox - 2, yFt: hFt },
  ];
  const rooms: RoomPolygon[] = [
    {
      id: "sch-z",
      label: "Design Remote Area",
      hazardClass: haz as RoomPolygon["hazardClass"],
      ceilingHeightFt: 12,
      verticesFt: v,
    },
  ];
  return { rooms, pipes, nodes, heads, markers: [], riser: { xFt: 4, yFt: hFt / 2 }, reducers: [] };
}

function fitBox(sc: BpScene, includeDims: boolean, includeCallouts: boolean): ViewBoxRect {
  const roomVerts = sc.rooms.flatMap((r) => r.verticesFt);
  const pts: Array<{ x: number; y: number }> = [
    ...roomVerts.map((p) => ({ x: p.xFt, y: p.yFt })),
    ...sc.heads.map((p) => ({ x: p.xFt, y: p.yFt })),
    ...sc.nodes.map((p) => ({ x: p.xFt, y: p.yFt })),
    ...sc.markers.map((m) => ({ x: m.xFt, y: m.yFt })),
    { x: sc.riser.xFt, y: sc.riser.yFt },
  ];
  if (!pts.length) return { minX: -12, minY: -10, width: 72, height: 52 };
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = Math.max(24, x1 - x0);
  const spanY = Math.max(18, y1 - y0);
  const padX = Math.max(includeCallouts ? 18 : 11, spanX * (includeCallouts ? 0.28 : 0.16));
  const padY = Math.max(includeDims ? 15 : 10, spanY * (includeDims ? 0.24 : 0.16));
  return {
    minX: x0 - padX,
    minY: y0 - padY * 0.85,
    width: spanX + padX * 2,
    height: spanY + padY * 1.9,
  };
}

const scaleText = (wFt: number, sys: DisplayUnitSystem) =>
  sys === "SI"
    ? `${[1, 2, 5, 10, 20, 50].find((v) => v >= ftToM(wFt * 0.22) * 0.7) ?? 10} m`
    : `${[5, 10, 20, 30, 50, 100].find((v) => v >= wFt * 0.22 * 0.7) ?? 20} ft`;

function RiserDiagramSvgView({
  viewBox,
}: {
  viewBox: ViewBoxRect;
}) {
  const inp = useAFSSStore((s) => s.projectInput);
  const res = useAFSSStore((s) => s.lastResult);
  const sys = useAFSSStore((s) => s.displayUnitSystem);
  const model = useMemo(() => buildRiserDiagramModel(inp, res, sys), [inp, res, sys]);

  const W = 520;
  const H = 360;
  const riserX = 186;
  const spX = 230;
  const baseY = 266;
  const topSlabY = 74;
  const botSlabY = Math.min(218, baseY - 46);
  const floorCount = model.floorsTopDown.length;
  const slabY = (idx: number) =>
    floorCount <= 1 ? 156 : topSlabY + (idx * (botSlabY - topSlabY)) / Math.max(1, floorCount - 1);

  return (
    <svg
      data-testid="riser-diagram-svg"
      className="bp-svg"
      viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="AFSS Vertical Riser Diagram"
    >
      <defs>
        <pattern id="bp-rd-grid" width="20" height="20" patternUnits="userSpaceOnUse">
          <path d="M 20 0 L 0 0 0 20" fill="none" stroke="#e2e8f0" strokeWidth="0.6" />
        </pattern>
      </defs>
      <rect x={0} y={0} width={W} height={H} fill="url(#bp-rd-grid)" />

      {/* Top-right schematic badge */}
      <g>
        <rect
          x={384}
          y={14}
          width={124}
          height={28}
          rx={4}
          fill="#f8fafc"
          stroke="#0f172a"
          strokeWidth="0.9"
        />
        <text x={446} y={26} textAnchor="middle" fontSize="8" fontWeight="800" fill="#0f172a">
          ELEVATION SCHEMATIC
        </text>
        <text x={446} y={36} textAnchor="middle" fontSize="7" fontWeight="600" fill="#475569">
          NTS · {model.maxElevationLabel}
        </text>
      </g>

      {/* Floor slabs + per-floor assemblies */}
      {model.floorsTopDown.map((fl, idx) => {
        const sy = slabY(idx);
        const branchY = sy - 18;
        const fcvX = riserX + 18;
        const branchEnd = 394;
        const ticks = Math.max(2, Math.min(5, fl.headCount || 3));
        return (
          <g key={fl.id}>
            <line x1={84} y1={sy} x2={504} y2={sy} stroke="#64748b" strokeWidth="1" strokeDasharray="6 4" />
            <text x={78} y={sy - 2} textAnchor="end" fontSize="9.5" fontWeight="800" fill="#0f172a">
              {fl.name}
            </text>
            <text x={78} y={sy + 9} textAnchor="end" fontSize="7.2" fontWeight="600" fill="#475569">
              {fl.elevLabel}
            </text>

            {/* Riser takeoff */}
            <line x1={riserX} y1={branchY} x2={fcvX} y2={branchY} stroke="#b91c1c" strokeWidth="2.4" />

            {/* FCV Assembly */}
            <rect
              x={fcvX}
              y={branchY - 8}
              width={30}
              height={16}
              rx={2}
              fill="#f3e8ff"
              stroke="#7c3aed"
              strokeWidth="1.2"
            />
            <text
              x={fcvX + 15}
              y={branchY + 3}
              textAnchor="middle"
              fontSize="7.5"
              fontWeight="800"
              fill="#5b21b6"
            >
              FCV
            </text>

            {/* Branch line */}
            <line
              x1={fcvX + 30}
              y1={branchY}
              x2={branchEnd}
              y2={branchY}
              stroke="#0e7490"
              strokeWidth="1.8"
            />
            {Array.from({ length: ticks }).map((_, t) => {
              const hx = fcvX + 48 + (t * (branchEnd - fcvX - 66)) / Math.max(1, ticks - 1);
              return (
                <g key={t}>
                  <line x1={hx} y1={branchY} x2={hx} y2={branchY - 8} stroke="#0f172a" strokeWidth="0.9" />
                  <circle cx={hx} cy={branchY - 11} r={3.2} fill="#fff" stroke="#0f172a" strokeWidth="1" />
                </g>
              );
            })}
            <text
              x={(fcvX + 30 + branchEnd) / 2}
              y={branchY - 18}
              textAnchor="middle"
              fontSize="7"
              fontWeight="700"
              fill="#0e7490"
            >
              {fl.branchPipeLabel} · {fl.headCount} heads · {fl.hazardClass}
            </text>

            {/* Remote ITV */}
            <line
              x1={branchEnd}
              y1={branchY}
              x2={branchEnd + 14}
              y2={branchY}
              stroke="#0f766e"
              strokeWidth="1.3"
            />
            <circle
              cx={branchEnd + 22}
              cy={branchY}
              r={8.5}
              fill="#ccfbf1"
              stroke="#0f766e"
              strokeWidth="1.2"
            />
            <text
              x={branchEnd + 22}
              y={branchY + 2.8}
              textAnchor="middle"
              fontSize="6.8"
              fontWeight="800"
              fill="#115e59"
            >
              ITV
            </text>
            <text x={branchEnd + 36} y={branchY + 2} fontSize="6.4" fontWeight="700" fill="#334155">
              T&amp;D
            </text>

            {/* Standpipe / FHC takeoff */}
            {model.hasStandpipeStack && (fl.hasStandpipe || fl.standpipeCount > 0) ? (
              <g>
                <line x1={spX} y1={sy - 6} x2={spX + 14} y2={sy - 6} stroke="#be123c" strokeWidth="1.6" />
                <rect
                  x={spX + 14}
                  y={sy - 13}
                  width={26}
                  height={13}
                  rx={2}
                  fill="#ffe4e6"
                  stroke="#be123c"
                  strokeWidth="1"
                />
                <text
                  x={spX + 27}
                  y={sy - 4}
                  textAnchor="middle"
                  fontSize="6.5"
                  fontWeight="800"
                  fill="#881337"
                >
                  FHC
                </text>
              </g>
            ) : null}
          </g>
        );
      })}

      {/* Main Wet Riser */}
      <line x1={riserX} y1={baseY} x2={riserX} y2={topSlabY - 34} stroke="#b91c1c" strokeWidth="3.6" />
      <line
        x1={riserX - 8}
        y1={topSlabY - 34}
        x2={riserX + 8}
        y2={topSlabY - 34}
        stroke="#b91c1c"
        strokeWidth="2"
      />
      <text x={riserX} y={topSlabY - 40} textAnchor="middle" fontSize="8" fontWeight="800" fill="#b91c1c">
        RISER {model.mainRiserLabel}
      </text>

      {/* Parallel Standpipe Stack */}
      {model.hasStandpipeStack ? (
        <g>
          <line x1={spX} y1={baseY} x2={spX} y2={topSlabY - 22} stroke="#be123c" strokeWidth="2.6" />
          <line x1={riserX} y1={baseY} x2={spX} y2={baseY} stroke="#be123c" strokeWidth="2" />
          <rect
            x={spX + 5}
            y={topSlabY - 35}
            width={48}
            height={11}
            rx={2}
            fill="rgba(255,255,255,0.95)"
            stroke="#fecdd3"
            strokeWidth="0.6"
          />
          <text
            x={spX + 29}
            y={topSlabY - 27}
            textAnchor="middle"
            fontSize="6.6"
            fontWeight="800"
            fill="#be123c"
          >
            SP {model.standpipeLabel}
          </text>
        </g>
      ) : null}

      {/* Base Assembly: Cistern + Fire Pump + Jockey Pump + FDC */}
      <g>
        <rect
          x={22}
          y={276}
          width={78}
          height={52}
          rx={3}
          fill="#e0f2fe"
          stroke="#0369a1"
          strokeWidth="1.6"
        />
        <line x1={26} y1={290} x2={96} y2={290} stroke="#0369a1" strokeWidth="1" strokeDasharray="4 2" />
        <text x={61} y={306} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#0c4a6e">
          CISTERN
        </text>
        <text x={61} y={317} textAnchor="middle" fontSize="6.6" fontWeight="700" fill="#0369a1">
          {model.cisternVolLabel}
        </text>
        <text x={61} y={338} textAnchor="middle" fontSize="6.2" fontWeight="700" fill="#475569">
          {model.durationMin} MIN RESERVE
        </text>

        {/* Suction header */}
        <line x1={100} y1={302} x2={122} y2={302} stroke="#0f3a6d" strokeWidth="2.6" />
        {/* Fire Pump */}
        <circle cx={138} cy={302} r={16} fill="#fee2e2" stroke="#b91c1c" strokeWidth="1.6" />
        <text x={138} y={305} textAnchor="middle" fontSize="8.5" fontWeight="800" fill="#7f1d1d">
          FP
        </text>
        <text x={138} y={329} textAnchor="middle" fontSize="6.2" fontWeight="700" fill="#0f172a">
          {model.pumpFlowLabel}
        </text>
        <text x={138} y={338} textAnchor="middle" fontSize="6" fontWeight="600" fill="#475569">
          {model.pumpHeadLabel}
        </text>

        {/* Jockey Pump */}
        <circle cx={162} cy={282} r={9} fill="#f1f5f9" stroke="#334155" strokeWidth="1.2" />
        <text x={162} y={284.5} textAnchor="middle" fontSize="6.2" fontWeight="800" fill="#0f172a">
          JP
        </text>

        {/* Discharge to riser base */}
        <line x1={154} y1={302} x2={riserX} y2={302} stroke="#b91c1c" strokeWidth="2.6" />
        <line x1={riserX} y1={302} x2={riserX} y2={baseY} stroke="#b91c1c" strokeWidth="2.6" />

        {/* Check valve triangle */}
        <polygon
          points={`${riserX - 6},${baseY + 18} ${riserX + 6},${baseY + 18} ${riserX},${baseY + 6}`}
          fill="#fff"
          stroke="#b91c1c"
          strokeWidth="1.2"
        />

        {/* 2-Way FDC Siamese */}
        <line x1={riserX} y1={296} x2={316} y2={296} stroke="#dc2626" strokeWidth="2.2" />
        <rect
          x={316}
          y={285}
          width={44}
          height={22}
          rx={3}
          fill="#fef2f2"
          stroke="#dc2626"
          strokeWidth="1.4"
        />
        <text x={338} y={299} textAnchor="middle" fontSize="8" fontWeight="800" fill="#991b1b">
          FDC
        </text>
        <text x={368} y={294} fontSize="7" fontWeight="800" fill="#0f172a">
          2-WAY SIAMESE
        </text>
        <text x={368} y={304} fontSize="6.2" fontWeight="600" fill="#475569">
          {model.fdcCount > 0 ? `${model.fdcCount}x placed on plan` : '2 x 2-1/2" NST x 4"'}
        </text>
      </g>
    </svg>
  );
}

export function BlueprintPreviewTab() {
  const inp = useAFSSStore((s) => s.projectInput);
  const res = useAFSSStore((s) => s.lastResult);
  const sys = useAFSSStore((s) => s.displayUnitSystem);
  const setBlueprintLayerToggles = useAFSSStore((s) => s.setBlueprintLayerToggles);

  const [selSheet, setSelSheet] = useState("ALL");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const pointersRef = useRef<Map<number, ClientPoint>>(new Map());

  const layers = {
    showDimensions: inp.submittalPackage?.blueprintLayers?.showDimensions ?? true,
    showPipeSizes: inp.submittalPackage?.blueprintLayers?.showPipeSizes ?? true,
    showHangers: inp.submittalPackage?.blueprintLayers?.showHangers ?? true,
    showCoverage: inp.submittalPackage?.blueprintLayers?.showCoverage ?? false,
  };

  const floors = useMemo(() => {
    const raw = inp.floors;
    return raw?.length
      ? [...raw].sort((a, b) => a.sortOrder - b.sortOrder || a.slabElevationFt - b.slabElevationFt)
      : [DEFAULT_FLOOR];
  }, [inp.floors]);

  const isRiserSheet = selSheet === "RISER";
  const floorId =
    selSheet === "ALL" || selSheet === "RISER" || floors.some((f) => f.id === selSheet) ? selSheet : "ALL";

  const scene: BpScene = useMemo(() => {
    if (inp.network.kind !== "graph") {
      const ra = res.payload?.remoteArea;
      return buildSchematic(
        inp.hazardClass,
        inp.network.mainRunFt,
        ra?.activeBranchLines ?? 3,
        ra?.headsPerBranchNb ?? 4,
        ra?.spacingAlongBranchFt ?? 10,
        ra?.spacingBetweenBranchesFt ?? 12,
      );
    }
    const { boundaries = [], nodes: allN, edges: allE } = inp.network;
    const firstId = floors[0]?.id ?? "floor-1f";
    const lowId = [...floors].sort((a, b) => a.slabElevationFt - b.slabElevationFt)[0]?.id ?? firstId;
    let [rooms, nodes] = [boundaries, allN];
    if (floorId !== "ALL" && floorId !== "RISER") {
      const fl = floors.find((f) => f.id === floorId) ?? floors[0];
      rooms = boundaries.filter((r) => r.floorId === fl.id || (!r.floorId && fl.id === firstId));
      if (floors.length > 1) {
        const maxC = Math.max(fl.floorToFloorHeightFt, ...rooms.map((r) => r.ceilingHeightFt));
        nodes = allN.filter(
          (n) =>
            (["RISER_BASE", "SUPPLY", "PUMP_ROOM", "CISTERN"].includes(n.kind) && fl.id === lowId) ||
            (n.zFt >= fl.slabElevationFt - 0.5 && n.zFt <= fl.slabElevationFt + maxC + 1.5),
        );
      }
    }
    const map = new Map(nodes.map((n) => [n.id, n]));
    const pipes: BpPipeSeg[] = allE.flatMap((e) => {
      const [a, b] = [map.get(e.fromNodeId), map.get(e.toNodeId)];
      return a && b
        ? [{ id: e.id, x1: a.xFt, y1: a.yFt, x2: b.xFt, y2: b.yFt, group: e.group, nominalIn: e.nominalIn }]
        : [];
    });
    const rn =
      nodes.find((n) => n.kind === "RISER_BASE" || n.kind === "RISER_TOP") ??
      allN.find((n) => n.kind === "RISER_BASE" || n.kind === "SUPPLY");

    const allMarkers = inp.submittalPackage?.canvasEquipment ?? [];
    const markers =
      floorId === "ALL" || floorId === "RISER"
        ? allMarkers
        : allMarkers.filter(
            (m) => m.floorId === floorId || (floorId === firstId && !floors.some((f) => f.id === m.floorId)),
          );

    const edgesByNode = new Map<string, GraphEdge[]>();
    for (const e of allE) {
      if (!map.has(e.fromNodeId) || !map.has(e.toNodeId)) continue;
      const aList = edgesByNode.get(e.fromNodeId) ?? [];
      aList.push(e);
      edgesByNode.set(e.fromNodeId, aList);
      const bList = edgesByNode.get(e.toNodeId) ?? [];
      bList.push(e);
      edgesByNode.set(e.toNodeId, bList);
    }
    const reducers = nodes
      .filter(
        (nd) =>
          nd.kind === "JUNCTION" && new Set((edgesByNode.get(nd.id) ?? []).map((e) => e.nominalIn)).size >= 2,
      )
      .map((nd) => ({ id: nd.id, xFt: nd.xFt, yFt: nd.yFt }));

    return {
      rooms,
      pipes,
      nodes,
      heads: nodes.filter((n) => n.kind === "SPRINKLER"),
      markers,
      riser: rn ? { xFt: rn.xFt, yFt: rn.yFt } : { xFt: 0, yFt: 0 },
      reducers,
    };
  }, [
    inp.network,
    inp.hazardClass,
    inp.submittalPackage?.canvasEquipment,
    res.payload?.remoteArea,
    floors,
    floorId,
  ]);

  const dims = useMemo(
    () => (layers.showDimensions ? computeBlueprintDimensions(scene.rooms, sys) : null),
    [layers.showDimensions, scene.rooms, sys],
  );

  const callouts = useMemo(() => {
    const basePts = [
      ...scene.rooms.flatMap((r) => r.verticesFt.map((v) => ({ x: v.xFt, y: v.yFt }))),
      ...scene.nodes.map((n) => ({ x: n.xFt, y: n.yFt })),
      ...scene.markers.map((m) => ({ x: m.xFt, y: m.yFt })),
    ];
    if (!basePts.length) return [];
    return computeEquipmentCallouts(scene.nodes, scene.markers, {
      minX: Math.min(...basePts.map((p) => p.x)),
      maxX: Math.max(...basePts.map((p) => p.x)),
      minY: Math.min(...basePts.map((p) => p.y)),
      maxY: Math.max(...basePts.map((p) => p.y)),
    });
  }, [scene.rooms, scene.nodes, scene.markers]);

  const hangers = useMemo(() => {
    if (!layers.showHangers || inp.network.kind !== "graph") return [];
    return computePipeHangerMarkers(scene.nodes, inp.network.edges, floors);
  }, [layers.showHangers, inp.network, scene.nodes, floors]);

  const fitViewBox = useMemo<ViewBoxRect>(() => {
    if (isRiserSheet) return { minX: 0, minY: 0, width: 520, height: 360 };
    return fitBox(scene, layers.showDimensions, callouts.length > 0);
  }, [isRiserSheet, scene, layers.showDimensions, callouts.length]);

  const [activeVb, setActiveVb] = useState<ViewBoxRect>(fitViewBox);

  useEffect(() => {
    setActiveVb(fitViewBox);
    pointersRef.current.clear();
  }, [fitViewBox]);

  const zoomPct = computeZoomPercent(activeVb, fitViewBox);
  const minZoomW = Math.max(8, fitViewBox.width * 0.16);
  const maxZoomW = Math.max(fitViewBox.width * 2.5, 420);

  const handlePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointersRef.current.set(e.pointerId, { clientX: e.clientX, clientY: e.clientY });
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore in synthetic test environments
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const prevMap = pointersRef.current;
    const prevEntries = Array.from(prevMap.entries());
    const prevPt = prevMap.get(e.pointerId)!;
    const nextPt = { clientX: e.clientX, clientY: e.clientY };

    if (prevEntries.length >= 2) {
      const other = prevEntries.find(([id]) => id !== e.pointerId);
      if (other) {
        setActiveVb((cur) =>
          computePinchZoomViewBox(cur, prevPt, other[1], nextPt, other[1], rect, minZoomW, maxZoomW),
        );
      }
    } else {
      const dx = nextPt.clientX - prevPt.clientX;
      const dy = nextPt.clientY - prevPt.clientY;
      setActiveVb((cur) => computePanViewBox(cur, dx, dy, rect));
    }
    prevMap.set(e.pointerId, nextPt);
  };

  const handlePointerEnd = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointersRef.current.delete(e.pointerId);
  };

  const handleWheel = (e: ReactWheelEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setActiveVb((cur) =>
      computeWheelZoomViewBox(cur, e.clientX, e.clientY, e.deltaY, rect, minZoomW, maxZoomW),
    );
  };

  const sw = Math.max(0.08, fitViewBox.width / 240);
  const headR = Math.max(0.55, Math.min(1.5, fitViewBox.width / 62));
  const riserR = Math.max(1.0, Math.min(2.2, fitViewBox.width / 38));
  const fs = Math.max(0.85, Math.min(2.2, fitViewBox.width / 40));
  const { xFt: rx, yFt: ry } = scene.riser;
  const vbAttr = `${activeVb.minX} ${activeVb.minY} ${activeVb.width} ${activeVb.height}`;
  const step = sys === "SI" ? 6.5617 : 5;
  const { projectMeta: meta, submittalPackage: sub } = inp;
  const badIds = new Set((res.payload?.spatialViolations ?? []).map((v) => v.elementId));
  const sheetCode = isRiserSheet
    ? "AFSS-FP-RD"
    : `AFSS-FP-${floorId === "ALL" ? "01" : String(Math.max(1, floors.findIndex((f) => f.id === floorId) + 1)).padStart(2, "0")}`;

  const pme = [meta.preparedByPme, meta.prcLicenseNo ? `PRC #${meta.prcLicenseNo}` : ""]
    .filter(Boolean)
    .join(" · ");
  const titleRows: Array<[string, string]> = [
    ["Project", meta.title || "Untitled AFSS Feasibility Study"],
    ["Owner", sub?.ownerName?.trim() || "—"],
    ["Location", sub?.projectLocation?.trim() || "—"],
    ["PME / PRC License", pme || "Unassigned"],
  ];

  return (
    <div className="bp-wrap" data-testid="blueprint-preview-tab">
      <style>{CSS}</style>

      {/* Sheet selector chips */}
      <div className="bp-chips" role="tablist" aria-label="Blueprint sheet selector">
        <button
          type="button"
          data-testid="blueprint-floor-all"
          className={`mobile-chip${floorId === "ALL" ? " mobile-chip--active" : ""}`}
          aria-pressed={floorId === "ALL"}
          onClick={() => setSelSheet("ALL")}
        >
          <Layers size={14} aria-hidden="true" /> All Floors ({floors.length})
        </button>
        {floors.map((fl) => {
          const flLabel = formatFloorLabel(fl);
          return (
            <button
              key={fl.id}
              type="button"
              data-testid={`blueprint-floor-${fl.id}`}
              className={`mobile-chip${floorId === fl.id ? " mobile-chip--active" : ""}`}
              aria-pressed={floorId === fl.id}
              aria-label={`Show ${flLabel} blueprint`}
              onClick={() => setSelSheet(fl.id)}
            >
              {flLabel}
            </button>
          );
        })}
        <button
          type="button"
          data-testid="blueprint-sheet-riser"
          className={`mobile-chip${isRiserSheet ? " mobile-chip--active" : ""}`}
          aria-pressed={isRiserSheet}
          onClick={() => setSelSheet("RISER")}
        >
          <GitCommitHorizontal size={14} aria-hidden="true" /> Riser Diagram
        </button>
      </div>

      {/* Synced Layer Toggle chips */}
      {!isRiserSheet ? (
        <fieldset className="bp-layer-row" aria-label="Blueprint layer toggles">
          <button
            type="button"
            data-testid="bp-layer-dimensions"
            aria-pressed={layers.showDimensions}
            className={`bp-lchip${layers.showDimensions ? " bp-lchip--on" : ""}`}
            onClick={() => setBlueprintLayerToggles({ showDimensions: !layers.showDimensions })}
          >
            <Ruler size={12} aria-hidden="true" /> Dimensions
          </button>
          <button
            type="button"
            data-testid="bp-layer-pipes"
            aria-pressed={layers.showPipeSizes}
            className={`bp-lchip${layers.showPipeSizes ? " bp-lchip--on" : ""}`}
            onClick={() => setBlueprintLayerToggles({ showPipeSizes: !layers.showPipeSizes })}
          >
            Pipe Sizes
          </button>
          <button
            type="button"
            data-testid="bp-layer-hangers"
            aria-pressed={layers.showHangers}
            className={`bp-lchip${layers.showHangers ? " bp-lchip--on" : ""}`}
            onClick={() => setBlueprintLayerToggles({ showHangers: !layers.showHangers })}
          >
            Hangers
          </button>
          <button
            type="button"
            data-testid="bp-layer-coverage"
            aria-pressed={layers.showCoverage}
            className={`bp-lchip${layers.showCoverage ? " bp-lchip--on" : ""}`}
            onClick={() => setBlueprintLayerToggles({ showCoverage: !layers.showCoverage })}
          >
            <ShieldAlert size={12} aria-hidden="true" /> Coverage
          </button>
        </fieldset>
      ) : null}

      {/* White CAD Paper Frame */}
      <div className="bp-frame">
        <div className="bp-inner-border">
          <div className="bp-sheet-hdr">
            <span className="bp-sheet-title">{meta.title || "Untitled AFSS Feasibility Study"}</span>
            <span className="bp-sheet-code">SHEET {sheetCode}</span>
          </div>

          <div className="bp-svg-stage">
            <div className="bp-zoom-hud">
              <button
                type="button"
                data-testid="blueprint-fit-btn"
                className="bp-fit-btn"
                aria-label="Fit blueprint to sheet"
                onClick={() => setActiveVb(fitViewBox)}
              >
                <Maximize2 size={11} aria-hidden="true" /> Fit
              </button>
              <span className="bp-zoom-pill" data-testid="blueprint-zoom-pct">
                {zoomPct}%
              </span>
            </div>

            {!isRiserSheet ? (
              <div className="bp-north" data-testid="blueprint-north-arrow" aria-label="North arrow">
                <svg width="24" height="26" viewBox="0 0 24 26" aria-hidden="true">
                  <polygon points="12,1 6,18 12,14" fill="#0f172a" />
                  <polygon points="12,1 18,18 12,14" fill="#ffffff" stroke="#0f172a" strokeWidth="1" />
                  <text x="12" y="25" textAnchor="middle" fontSize="8" fontWeight="900" fill="#0f172a">
                    N
                  </text>
                </svg>
              </div>
            ) : null}

            <div
              onPointerDown={(e) => handlePointerDown(e as unknown as ReactPointerEvent<SVGSVGElement>)}
              onPointerMove={(e) => handlePointerMove(e as unknown as ReactPointerEvent<SVGSVGElement>)}
              onPointerUp={(e) => handlePointerEnd(e as unknown as ReactPointerEvent<SVGSVGElement>)}
              onPointerCancel={(e) => handlePointerEnd(e as unknown as ReactPointerEvent<SVGSVGElement>)}
              onWheel={(e) => handleWheel(e as unknown as ReactWheelEvent<SVGSVGElement>)}
            >
              {isRiserSheet ? (
                <RiserDiagramSvgView viewBox={activeVb} />
              ) : (
                <svg
                  ref={svgRef}
                  data-testid="blueprint-preview-svg"
                  className="bp-svg"
                  viewBox={vbAttr}
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label="AFSS Blueprint"
                >
                  <defs>
                    <pattern id="bp-grid" width={step} height={step} patternUnits="userSpaceOnUse">
                      <path
                        d={`M ${step} 0 L 0 0 0 ${step}`}
                        fill="none"
                        stroke="#e2e8f0"
                        strokeWidth={sw * 0.45}
                      />
                    </pattern>
                    <pattern
                      id="bp-hatch-excl"
                      width={Math.max(1.5, sw * 5)}
                      height={Math.max(1.5, sw * 5)}
                      patternTransform="rotate(45)"
                      patternUnits="userSpaceOnUse"
                    >
                      <line
                        x1="0"
                        y1="0"
                        x2="0"
                        y2={Math.max(1.5, sw * 5)}
                        stroke="#94a3b8"
                        strokeWidth={sw * 0.55}
                      />
                    </pattern>
                  </defs>

                  <rect
                    x={activeVb.minX - 200}
                    y={activeVb.minY - 200}
                    width={activeVb.width + 400}
                    height={activeVb.height + 400}
                    fill="url(#bp-grid)"
                  />

                  {/* Rooms & architectural walls */}
                  {scene.rooms.map((rm) => {
                    const ex = rm.sprinklerType === "EXCLUDED";
                    const pts = rm.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ");
                    return (
                      <g key={rm.id}>
                        <polygon points={pts} fill={roomFillHex(rm, inp.hazardClass)} stroke="none" />
                        {ex ? <polygon points={pts} fill="url(#bp-hatch-excl)" stroke="none" /> : null}
                        <polygon
                          points={pts}
                          fill="none"
                          stroke={ex ? "#64748b" : "#0f172a"}
                          strokeWidth={ex ? sw * 1.4 : sw * 2.1}
                          strokeDasharray={ex ? `${sw * 3.5} ${sw * 2}` : undefined}
                        />
                      </g>
                    );
                  })}

                  {/* NFPA 13 Coverage circles */}
                  {layers.showCoverage ? (
                    <g data-testid="blueprint-coverage-layer" opacity={0.45}>
                      {scene.heads.map((h) => (
                        <circle
                          key={`cov-${h.id}`}
                          cx={h.xFt}
                          cy={h.yFt}
                          r={coverageRadiusFt(inp.hazardClass)}
                          fill="rgba(14,165,233,0.14)"
                          stroke="#0284c7"
                          strokeWidth={sw * 0.7}
                          strokeDasharray={`${sw * 2.5} ${sw * 1.8}`}
                        />
                      ))}
                    </g>
                  ) : null}

                  {/* Exterior Overall X/Y Dimension Chains */}
                  {layers.showDimensions && dims ? (
                    <g data-testid="blueprint-dimensions-layer">
                      {dims.overall.map((d) => {
                        const mx = (d.x1 + d.x2) / 2;
                        const my = (d.y1 + d.y2) / 2;
                        const tick = sw * 2.2;
                        const bw = Math.max(fs * 3.6, d.label.length * fs * 0.52 + fs * 0.9);
                        return (
                          <g key={d.id} stroke="#1e293b" strokeWidth={sw * 0.75}>
                            <line x1={d.extA1.x} y1={d.extA1.y} x2={d.extA2.x} y2={d.extA2.y} />
                            <line x1={d.extB1.x} y1={d.extB1.y} x2={d.extB2.x} y2={d.extB2.y} />
                            <line x1={d.x1} y1={d.y1} x2={d.x2} y2={d.y2} />
                            <line x1={d.x1 - tick} y1={d.y1 + tick} x2={d.x1 + tick} y2={d.y1 - tick} />
                            <line x1={d.x2 - tick} y1={d.y2 + tick} x2={d.x2 + tick} y2={d.y2 - tick} />
                            <rect
                              x={mx - bw / 2}
                              y={my - fs * 0.65}
                              width={bw}
                              height={fs * 1.3}
                              rx={sw * 0.8}
                              fill="#ffffff"
                              stroke="none"
                            />
                            <text
                              x={mx}
                              y={my + fs * 0.28}
                              textAnchor="middle"
                              fontSize={fs * 0.8}
                              fontWeight="800"
                              fill="#0f172a"
                              stroke="none"
                            >
                              {d.label}
                            </text>
                          </g>
                        );
                      })}
                    </g>
                  ) : null}

                  {/* Pipes & inline nominal diameter labels */}
                  {scene.pipes.map((p) => {
                    const col = pipeColor(p.group);
                    const wMul = 1.0 + pipeRank(p.nominalIn) * 0.28;
                    const len = Math.hypot(p.x2 - p.x1, p.y2 - p.y1);
                    const lx = (p.x1 + p.x2) / 2 - ((p.y2 - p.y1) / Math.max(1e-3, len)) * (fs * 0.62);
                    const ly = (p.y1 + p.y2) / 2 + ((p.x2 - p.x1) / Math.max(1e-3, len)) * (fs * 0.62);
                    const lbl = getNominalPipeDisplayLabel(p.nominalIn, sys);
                    const pillW = lbl.length * fs * 0.48 + fs * 0.5;
                    return (
                      <g key={p.id}>
                        <line
                          x1={p.x1}
                          y1={p.y1}
                          x2={p.x2}
                          y2={p.y2}
                          stroke={col}
                          strokeWidth={sw * wMul}
                          strokeLinecap="round"
                        />
                        {layers.showPipeSizes && len >= fs * 4.5 ? (
                          <g>
                            <rect
                              x={lx - pillW / 2}
                              y={ly - fs * 0.45}
                              width={pillW}
                              height={fs * 0.9}
                              fill="rgba(255,255,255,0.92)"
                              rx={sw * 0.5}
                            />
                            <text
                              x={lx}
                              y={ly + fs * 0.22}
                              textAnchor="middle"
                              fontSize={fs * 0.62}
                              fontWeight="800"
                              fill={col}
                            >
                              {lbl}
                            </text>
                          </g>
                        ) : null}
                      </g>
                    );
                  })}

                  {/* Reducers */}
                  {scene.reducers.map((red) => (
                    <polygon
                      key={`red-${red.id}`}
                      points={`${red.xFt - headR * 0.7},${red.yFt - headR * 0.5} ${red.xFt + headR * 0.7},${red.yFt + headR * 0.5} ${red.xFt + headR * 0.7},${red.yFt - headR * 0.5} ${red.xFt - headR * 0.7},${red.yFt + headR * 0.5}`}
                      fill="#ffffff"
                      stroke="#0f172a"
                      strokeWidth={sw * 0.7}
                    />
                  ))}

                  {/* Pipe Hangers & Seismic Sway Braces */}
                  {layers.showHangers && hangers.length > 0 ? (
                    <g data-testid="blueprint-hangers-layer">
                      {hangers.map((h) => {
                        if (h.kind === "HANGER") {
                          const rad = ((h.angleDeg + 90) * Math.PI) / 180;
                          const dx = Math.cos(rad) * headR * 0.85;
                          const dy = Math.sin(rad) * headR * 0.85;
                          return (
                            <line
                              key={h.id}
                              x1={h.xFt - dx}
                              y1={h.yFt - dy}
                              x2={h.xFt + dx}
                              y2={h.yFt + dy}
                              stroke="#475569"
                              strokeWidth={sw * 0.85}
                            />
                          );
                        }
                        const d = headR * 0.95;
                        return (
                          <polygon
                            key={h.id}
                            points={`${h.xFt},${h.yFt - d} ${h.xFt + d},${h.yFt} ${h.xFt},${h.yFt + d} ${h.xFt - d},${h.yFt}`}
                            fill="#fff7ed"
                            stroke="#ea580c"
                            strokeWidth={sw * 0.85}
                          />
                        );
                      })}
                    </g>
                  ) : null}

                  {/* Callout leader lines outside footprint */}
                  {callouts.length > 0 ? (
                    <g data-testid="blueprint-callouts-layer">
                      {callouts.map((co) => {
                        const bw = Math.max(co.line1.length, (co.line2 ?? "").length) * fs * 0.42 + fs * 1.1;
                        const bh = co.line2 ? fs * 1.9 : fs * 1.2;
                        return (
                          <g key={`co-${co.id}`}>
                            <line
                              x1={co.anchorX}
                              y1={co.anchorY}
                              x2={co.boxX}
                              y2={co.boxY}
                              stroke="#334155"
                              strokeWidth={sw * 0.65}
                            />
                            <circle cx={co.anchorX} cy={co.anchorY} r={sw * 1.2} fill="#334155" />
                            <rect
                              x={co.boxX - bw / 2}
                              y={co.boxY - bh / 2}
                              width={bw}
                              height={bh}
                              rx={sw * 0.8}
                              fill="#ffffff"
                              stroke="#0f172a"
                              strokeWidth={sw * 0.7}
                            />
                            <text
                              x={co.boxX}
                              y={co.boxY + (co.line2 ? -fs * 0.16 : fs * 0.22)}
                              textAnchor="middle"
                              fontSize={fs * 0.62}
                              fontWeight="800"
                              fill="#0f172a"
                            >
                              {co.line1}
                            </text>
                            {co.line2 ? (
                              <text
                                x={co.boxX}
                                y={co.boxY + fs * 0.56}
                                textAnchor="middle"
                                fontSize={fs * 0.52}
                                fontWeight="600"
                                fill="#475569"
                              >
                                {co.line2}
                              </text>
                            ) : null}
                          </g>
                        );
                      })}
                    </g>
                  ) : null}

                  {/* Sprinkler Heads */}
                  {scene.heads.map((h) => {
                    const isAlert = badIds.has(h.id);
                    return (
                      <g key={h.id}>
                        <circle
                          cx={h.xFt}
                          cy={h.yFt}
                          r={isAlert ? headR * 1.15 : headR}
                          fill={isAlert ? "#fee2e2" : "#ffffff"}
                          stroke={isAlert ? "#dc2626" : "#0f172a"}
                          strokeWidth={sw * (isAlert ? 1.2 : 0.85)}
                        />
                        <line
                          x1={h.xFt - headR * 1.25}
                          y1={h.yFt}
                          x2={h.xFt + headR * 1.25}
                          y2={h.yFt}
                          stroke={isAlert ? "#dc2626" : "#0f172a"}
                          strokeWidth={sw * 0.65}
                        />
                        <line
                          x1={h.xFt}
                          y1={h.yFt - headR * 1.25}
                          x2={h.xFt}
                          y2={h.yFt + headR * 1.25}
                          stroke={isAlert ? "#dc2626" : "#0f172a"}
                          strokeWidth={sw * 0.65}
                        />
                      </g>
                    );
                  })}

                  {/* Graph equipment nodes (Pump, Cistern, FHC, Hydrant, Supply) */}
                  {scene.nodes.map((nd) => {
                    if (nd.kind === "PUMP_ROOM") {
                      return (
                        <g key={nd.id}>
                          <circle
                            cx={nd.xFt}
                            cy={nd.yFt}
                            r={riserR * 1.15}
                            fill="#fee2e2"
                            stroke="#b91c1c"
                            strokeWidth={sw * 1.1}
                          />
                          <text
                            x={nd.xFt}
                            y={nd.yFt + fs * 0.2}
                            textAnchor="middle"
                            fontSize={fs * 0.56}
                            fontWeight="800"
                            fill="#7f1d1d"
                          >
                            PUMP
                          </text>
                        </g>
                      );
                    }
                    if (nd.kind === "CISTERN") {
                      return (
                        <g key={nd.id}>
                          <rect
                            x={nd.xFt - riserR * 1.5}
                            y={nd.yFt - riserR}
                            width={riserR * 3}
                            height={riserR * 2}
                            rx={sw}
                            fill="#e0f2fe"
                            stroke="#0369a1"
                            strokeWidth={sw * 1.1}
                          />
                          <text
                            x={nd.xFt}
                            y={nd.yFt + fs * 0.2}
                            textAnchor="middle"
                            fontSize={fs * 0.52}
                            fontWeight="800"
                            fill="#0c4a6e"
                          >
                            CISTERN
                          </text>
                        </g>
                      );
                    }
                    if (nd.kind === "STANDPIPE_OUTLET") {
                      return (
                        <g key={nd.id}>
                          <rect
                            x={nd.xFt - riserR * 1.1}
                            y={nd.yFt - riserR * 0.7}
                            width={riserR * 2.2}
                            height={riserR * 1.4}
                            rx={sw}
                            fill="#ffe4e6"
                            stroke="#be123c"
                            strokeWidth={sw}
                          />
                          <text
                            x={nd.xFt}
                            y={nd.yFt + fs * 0.2}
                            textAnchor="middle"
                            fontSize={fs * 0.56}
                            fontWeight="800"
                            fill="#881337"
                          >
                            FHC
                          </text>
                        </g>
                      );
                    }
                    return null;
                  })}

                  {/* Canvas equipment overlay markers (FDC, FCV, ITV) */}
                  {scene.markers.map((m) => {
                    if (m.kind === "FDC_SIAMESE") {
                      return (
                        <g key={m.id}>
                          <rect
                            x={m.xFt - riserR * 1.15}
                            y={m.yFt - riserR * 0.72}
                            width={riserR * 2.3}
                            height={riserR * 1.44}
                            rx={sw}
                            fill="#fef2f2"
                            stroke="#dc2626"
                            strokeWidth={sw * 1.1}
                          />
                          <text
                            x={m.xFt}
                            y={m.yFt + fs * 0.2}
                            textAnchor="middle"
                            fontSize={fs * 0.56}
                            fontWeight="800"
                            fill="#991b1b"
                          >
                            FDC
                          </text>
                        </g>
                      );
                    }
                    if (m.kind === "FCV_ASSEMBLY") {
                      return (
                        <g key={m.id}>
                          <rect
                            x={m.xFt - riserR * 1.15}
                            y={m.yFt - riserR * 0.72}
                            width={riserR * 2.3}
                            height={riserR * 1.44}
                            rx={sw}
                            fill="#f3e8ff"
                            stroke="#7c3aed"
                            strokeWidth={sw * 1.1}
                          />
                          <text
                            x={m.xFt}
                            y={m.yFt + fs * 0.2}
                            textAnchor="middle"
                            fontSize={fs * 0.56}
                            fontWeight="800"
                            fill="#5b21b6"
                          >
                            FCV
                          </text>
                        </g>
                      );
                    }
                    return (
                      <g key={m.id}>
                        <circle
                          cx={m.xFt}
                          cy={m.yFt}
                          r={riserR * 0.92}
                          fill="#ccfbf1"
                          stroke="#0f766e"
                          strokeWidth={sw * 1.1}
                        />
                        <text
                          x={m.xFt}
                          y={m.yFt + fs * 0.2}
                          textAnchor="middle"
                          fontSize={fs * 0.54}
                          fontWeight="800"
                          fill="#115e59"
                        >
                          ITV
                        </text>
                      </g>
                    );
                  })}

                  {/* Primary Riser Marker */}
                  <g data-testid="blueprint-riser-marker">
                    <rect
                      x={rx - riserR}
                      y={ry - riserR}
                      width={riserR * 2}
                      height={riserR * 2}
                      fill="#fef2f2"
                      stroke="#b91c1c"
                      strokeWidth={sw * 1.3}
                    />
                    <text
                      x={rx}
                      y={ry + fs * 0.3}
                      textAnchor="middle"
                      fontSize={fs * 0.78}
                      fontWeight="900"
                      fill="#b91c1c"
                    >
                      R
                    </text>
                  </g>

                  {/* Room labels + L x W dimensions */}
                  <g data-testid="blueprint-room-labels-layer" style={{ pointerEvents: "none" }}>
                    {scene.rooms.map((rm) => {
                      if (!rm.verticesFt.length) return null;
                      const ex = rm.sprinklerType === "EXCLUDED";
                      const hz = hazTag(ex ? "EXCLUDED" : (rm.hazardClass ?? inp.hazardClass));
                      const rd = dims?.roomDims.find((d) => d.roomId === rm.id);
                      const c = computePolygonCentroid(rm.verticesFt);
                      const nameFs = fs * 0.74;
                      const subFs = fs * 0.58;
                      const subLine = rd ? `${hz} · ${rd.summaryLabel}` : hz;
                      const pillW =
                        Math.max(rm.label.length * nameFs * 0.55, subLine.length * subFs * 0.52) + fs * 0.9;
                      const pillH = fs * 1.85;
                      return (
                        <g key={rm.id} data-testid={`blueprint-room-label-${rm.id}`}>
                          <rect
                            x={c.xFt - pillW / 2}
                            y={c.yFt - pillH / 2}
                            width={pillW}
                            height={pillH}
                            rx={fs * 0.25}
                            fill="rgba(255,255,255,0.90)"
                            stroke="#0f172a"
                            strokeWidth={sw * 0.65}
                          />
                          <text
                            x={c.xFt}
                            y={c.yFt - fs * 0.14}
                            textAnchor="middle"
                            fontSize={nameFs}
                            fontWeight="800"
                            fill="#0f172a"
                          >
                            {rm.label}
                          </text>
                          <text
                            x={c.xFt}
                            y={c.yFt + fs * 0.52}
                            textAnchor="middle"
                            fontSize={subFs}
                            fontWeight="700"
                            fill="#1e40af"
                          >
                            {subLine}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                </svg>
              )}
            </div>
          </div>

          <div className="bp-bar" data-testid="blueprint-scale-note">
            <span className="bp-scale">
              <span className="bp-tick" />
              {isRiserSheet
                ? "Elevation Schematic (NTS)"
                : `Scale Bar ≈ ${scaleText(activeVb.width, sys)} (NTS)`}
            </span>
            <span>
              {isRiserSheet
                ? `${floors.length} floor(s) · Wet Riser + Base`
                : `${scene.rooms.length} zones · ${scene.heads.length} heads · ${scene.pipes.length} pipes`}
            </span>
          </div>

          {/* Expanded NFPA 170 Symbol Legend */}
          <div className="bp-legend" data-testid="blueprint-legend">
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{ borderRadius: 99, border: "1.2px solid #0f172a", background: "#fff" }}
              >
                +
              </span>
              Sprinkler
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{ border: "1.2px solid #b91c1c", background: "#fef2f2", color: "#b91c1c" }}
              >
                R
              </span>
              Wet Riser
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{
                  borderRadius: 99,
                  border: "1.2px solid #b91c1c",
                  background: "#fee2e2",
                  color: "#7f1d1d",
                }}
              >
                P
              </span>
              Pump / JP
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{ border: "1.2px solid #0369a1", background: "#e0f2fe", color: "#0c4a6e" }}
              >
                T
              </span>
              Cistern
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{
                  border: "1.2px solid #dc2626",
                  background: "#fef2f2",
                  color: "#991b1b",
                  fontSize: 6,
                }}
              >
                FDC
              </span>
              2-Way FDC
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{
                  border: "1.2px solid #7c3aed",
                  background: "#f3e8ff",
                  color: "#5b21b6",
                  fontSize: 6,
                }}
              >
                FCV
              </span>
              FCV Trim
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{
                  border: "1.2px solid #be123c",
                  background: "#ffe4e6",
                  color: "#881337",
                  fontSize: 6,
                }}
              >
                FHC
              </span>
              Standpipe
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{
                  borderRadius: 99,
                  border: "1.2px solid #0f766e",
                  background: "#ccfbf1",
                  color: "#115e59",
                  fontSize: 6,
                }}
              >
                ITV
              </span>
              Test/Drain
            </span>
            <span className="bp-lg-item">
              <span className="bp-lg-sw" style={{ background: "#0e7490", height: 2.5 }} />
              Branch Line
            </span>
            <span className="bp-lg-item">
              <span className="bp-lg-sw" style={{ background: "#1d5f9a", height: 3 }} />
              Cross Main
            </span>
            <span className="bp-lg-item">
              <span className="bp-lg-sw" style={{ background: "#0f3a6d", height: 4 }} />
              Feed Main
            </span>
            <span className="bp-lg-item">
              <span
                className="bp-lg-sw"
                style={{ border: "1.2px solid #ea580c", background: "#fff7ed", color: "#ea580c" }}
              >
                ◇
              </span>
              Hanger/Brace
            </span>
          </div>
        </div>
      </div>

      {/* BFP / PME Title Block */}
      <section className="mobile-card" data-testid="blueprint-title-block" style={{ padding: 12 }}>
        <div className="bp-hdr">
          <span style={{ fontSize: 12, fontWeight: 800, color: "#0f172a" }}>
            SHEET {sheetCode} · TITLE BLOCK
          </span>
          <span className="mobile-pill mobile-pill--info">
            {hazTag(inp.hazardClass)} · {inp.systemType.replace(/_/g, " ").toUpperCase()}
          </span>
        </div>
        <div className="bp-grid">
          {titleRows.map(([lbl, val]) => (
            <div key={lbl} className="bp-cell">
              <div className="bp-lbl">{lbl}</div>
              <div className="bp-val">{val}</div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
