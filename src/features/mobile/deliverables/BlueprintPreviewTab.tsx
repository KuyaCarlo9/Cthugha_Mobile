import { Layers } from "lucide-react";
import { useMemo, useState } from "react";
import { ftToM } from "../../../engine/units";
import type { FloorLevelSpec, GraphEdge, RoomPolygon } from "../../../schema/afss.schema";
import { type DisplayUnitSystem, useAFSSStore } from "../../../store/useAFSSStore";
import { computePolygonCentroid, type ViewBoxRect } from "../../canvas/svgPointerMath";

type PipeSeg = [string, number, number, number, number, GraphEdge["group"]];
interface BpScene {
  rooms: RoomPolygon[];
  pipes: PipeSeg[];
  heads: Array<{ id: string; xFt: number; yFt: number }>;
  riser: { xFt: number; yFt: number };
}

const DEFAULT_FLOOR: FloorLevelSpec = {
  id: "floor-1f",
  name: "1F",
  kind: "MAIN",
  slabElevationFt: 0,
  floorToFloorHeightFt: 12,
  sortOrder: 0,
};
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
const CSS =
  ".bp-wrap{display:flex;flex-direction:column;gap:10px}.bp-frame{border-radius:12px;overflow:hidden;border:2px solid #1e40af;background:#0a2463;color:#fff}.bp-svg{width:100%;height:265px;display:block;background:#0a2463}.bp-bar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;border-top:1px solid rgba(186,230,253,.35);background:#071a4a;font-size:11px;color:#e0f2fe}.bp-scale{display:inline-flex;align-items:center;gap:6px;font-weight:700}.bp-tick{display:inline-block;width:28px;height:4px;border-left:2px solid #fff;border-right:2px solid #fff;border-bottom:2px solid #fff}.bp-hdr{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px}.bp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.bp-cell{border:1px solid #cbd5e1;border-radius:8px;padding:7px 9px;background:#f8fafc;min-width:0}.bp-lbl{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#475569;margin-bottom:2px}.bp-val{font-size:12px;font-weight:700;color:#0f172a;word-break:break-word}.bp-t1{text-anchor:middle;dominant-baseline:central;fill:#fff;font-weight:700;pointer-events:none}.bp-t2{text-anchor:middle;dominant-baseline:central;fill:#bae6fd;font-weight:600;pointer-events:none}.bp-rm{fill:rgba(56,189,248,.11);stroke:#e0f2fe}.bp-rmx{fill:rgba(148,163,184,.14);stroke:#e0f2fe}.bp-ln{stroke-linecap:round}.bp-p-r{stroke:#fca5a5}.bp-p-b{stroke:#7dd3fc}.bp-p-m{stroke:#fff}.bp-hd{fill:#fff;stroke:#0a2463}.bp-hc{fill:#0284c7}.bp-r1{fill:#0a2463;stroke:#fbbf24}.bp-r2{fill:#fbbf24}.bp-rt{text-anchor:middle;fill:#fde68a;font-weight:800}.bp-gp{fill:none;stroke:rgba(147,197,253,.2)}";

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
  const pipes: PipeSeg[] = [["m", 4, hFt / 2, ox, hFt / 2, "FEED_MAIN"]];
  const heads: BpScene["heads"] = [];
  for (let b = 0; b < bN; b += 1) {
    const y = (b + 0.75) * sL;
    pipes.push(
      [`c-${b}`, ox, hFt / 2, ox, y, "CROSS_MAIN"],
      [`b-${b}`, ox, y, ox + (hN - 0.25) * sB, y, "BRANCH"],
    );
    for (let h = 0; h < hN; h += 1) heads.push({ id: `h-${b}-${h}`, xFt: ox + (h + 0.75) * sB, yFt: y });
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
  return { rooms, pipes, heads, riser: { xFt: 4, yFt: hFt / 2 } };
}

function fitBox(sc: BpScene): ViewBoxRect {
  const roomVerts = sc.rooms.flatMap((r) => r.verticesFt);
  const pts = [...roomVerts, ...sc.heads, sc.riser];
  if (!pts.length) return { minX: -12, minY: -10, width: 72, height: 52 };
  const [xs, ys] = [pts.map((p) => p.xFt), pts.map((p) => p.yFt)];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const spanX = Math.max(24, x1 - x0);
  const spanY = Math.max(18, y1 - y0);
  const padX = Math.max(12, spanX * 0.16);
  const padY = Math.max(10, spanY * 0.16);
  const roomMinX = roomVerts.length ? Math.min(...roomVerts.map((p) => p.xFt)) : x0;
  const extraLeft = roomVerts.length > 0 && sc.riser.xFt < roomMinX - 0.1 ? Math.max(6, padX * 0.5) : 0;
  return {
    minX: x0 - padX - extraLeft,
    minY: y0 - padY,
    width: spanX + padX * 2 + extraLeft,
    height: spanY + padY * 2,
  };
}

const scaleText = (wFt: number, sys: DisplayUnitSystem) =>
  sys === "SI"
    ? `${[1, 2, 5, 10, 20, 50].find((v) => v >= ftToM(wFt * 0.22) * 0.7) ?? 10} m`
    : `${[5, 10, 20, 30, 50, 100].find((v) => v >= wFt * 0.22 * 0.7) ?? 20} ft`;

export function BlueprintPreviewTab() {
  const inp = useAFSSStore((s) => s.projectInput);
  const res = useAFSSStore((s) => s.lastResult);
  const sys = useAFSSStore((s) => s.displayUnitSystem);
  const [selFloor, setSelFloor] = useState("ALL");

  const floors = useMemo(() => {
    const raw = inp.floors;
    return raw?.length
      ? [...raw].sort((a, b) => a.sortOrder - b.sortOrder || a.slabElevationFt - b.slabElevationFt)
      : [DEFAULT_FLOOR];
  }, [inp.floors]);

  const floorId = selFloor === "ALL" || floors.some((f) => f.id === selFloor) ? selFloor : "ALL";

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
    if (floorId !== "ALL") {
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
    const pipes: PipeSeg[] = allE.flatMap((e) => {
      const [a, b] = [map.get(e.fromNodeId), map.get(e.toNodeId)];
      return a && b ? [[e.id, a.xFt, a.yFt, b.xFt, b.yFt, e.group]] : [];
    });
    const rn =
      nodes.find((n) => n.kind === "RISER_BASE" || n.kind === "RISER_TOP") ??
      allN.find((n) => n.kind === "RISER_BASE" || n.kind === "SUPPLY");
    return {
      rooms,
      pipes,
      heads: nodes.filter((n) => n.kind === "SPRINKLER"),
      riser: rn ? { xFt: rn.xFt, yFt: rn.yFt } : { xFt: 0, yFt: 0 },
    };
  }, [inp.network, inp.hazardClass, res.payload?.remoteArea, floors, floorId]);

  const vb = useMemo(() => fitBox(scene), [scene]);
  const [sw, headR, riserR, fs] = [
    Math.max(0.1, vb.width / 220),
    Math.max(0.55, Math.min(1.6, vb.width / 54)),
    Math.max(1.0, Math.min(2.4, vb.width / 32)),
    Math.max(0.85, Math.min(2.6, vb.width / 32)),
  ];
  const { xFt: rx, yFt: ry } = scene.riser;
  const vbAttr = `${vb.minX} ${vb.minY} ${vb.width} ${vb.height}`;
  const step = sys === "SI" ? 6.5617 : 5;
  const { projectMeta: meta, submittalPackage: sub } = inp;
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
      <div className="mobile-chip-row" role="tablist" aria-label="Blueprint floor selector">
        <button
          type="button"
          data-testid="blueprint-floor-all"
          className={`mobile-chip${floorId === "ALL" ? " mobile-chip--active" : ""}`}
          aria-pressed={floorId === "ALL"}
          onClick={() => setSelFloor("ALL")}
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
              onClick={() => setSelFloor(fl.id)}
            >
              {flLabel}
            </button>
          );
        })}
      </div>
      <div className="bp-frame">
        <svg
          data-testid="blueprint-preview-svg"
          className="bp-svg"
          viewBox={vbAttr}
          role="img"
          aria-label="AFSS Blueprint"
        >
          <defs>
            <pattern id="bp-grid" width={step} height={step} patternUnits="userSpaceOnUse">
              <path className="bp-gp" d={`M ${step} 0 L 0 0 0 ${step}`} strokeWidth={sw * 0.5} />
            </pattern>
          </defs>
          <rect x={vb.minX} y={vb.minY} width={vb.width} height={vb.height} fill="url(#bp-grid)" />
          {scene.rooms.map((rm) => {
            const ex = rm.sprinklerType === "EXCLUDED";
            const pts = rm.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ");
            return (
              <g key={rm.id}>
                <polygon
                  className={ex ? "bp-rmx" : "bp-rm"}
                  points={pts}
                  strokeWidth={sw * 1.3}
                  strokeDasharray={ex ? `${sw * 3} ${sw * 2}` : undefined}
                />
              </g>
            );
          })}
          {scene.pipes.map(([id, x1, y1, x2, y2, grp]) => {
            const cls = grp === "RISER" ? "bp-ln bp-p-r" : grp === "BRANCH" ? "bp-ln bp-p-b" : "bp-ln bp-p-m";
            const wm = grp === "RISER" ? 2.2 : grp === "BRANCH" ? 1.1 : 1.75;
            return <line key={id} className={cls} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={sw * wm} />;
          })}
          {scene.heads.map((h) => (
            <g key={h.id}>
              <circle className="bp-hd" cx={h.xFt} cy={h.yFt} r={headR} strokeWidth={sw * 0.7} />
              <circle className="bp-hc" cx={h.xFt} cy={h.yFt} r={headR * 0.35} />
            </g>
          ))}
          <g data-testid="blueprint-riser-marker">
            <circle className="bp-r1" cx={rx} cy={ry} r={riserR} strokeWidth={sw * 1.4} />
            <circle className="bp-r2" cx={rx} cy={ry} r={riserR * 0.45} />
            <text className="bp-rt" x={rx} y={ry - riserR - fs * 0.4} fontSize={fs * 0.85}>
              RISER
            </text>
          </g>
          <g data-testid="blueprint-room-labels-layer" style={{ pointerEvents: "none" }}>
            {scene.rooms.map((rm) => {
              if (!rm.verticesFt.length) return null;
              const ex = rm.sprinklerType === "EXCLUDED";
              const hz = hazTag(ex ? "EXCLUDED" : (rm.hazardClass ?? inp.hazardClass));
              const xs = rm.verticesFt.map((v) => v.xFt);
              const ys = rm.verticesFt.map((v) => v.yFt);
              const [rMinX, rMaxX] = [Math.min(...xs), Math.max(...xs)];
              const [rMinY, rMaxY] = [Math.min(...ys), Math.max(...ys)];
              const rH = Math.max(0, rMaxY - rMinY);
              const c = computePolygonCentroid(rm.verticesFt);
              const nameFs = fs * 0.85;
              const hazFs = fs * 0.68;
              const pillW = Math.max(rm.label.length * nameFs * 0.56, hz.length * hazFs * 0.56) + fs * 1.1;
              const pillH = fs * 2.15;
              const labelX =
                rMaxX - rMinX > pillW + sw * 2
                  ? Math.max(rMinX + pillW / 2 + sw, Math.min(rMaxX - pillW / 2 - sw, c.xFt))
                  : c.xFt;
              const offset = Math.min(rH * 0.28, pillH / 2 + Math.max(fs * 0.35, sw * 2.5));
              const labelY = rH > pillH * 1.4 ? rMinY + offset : c.yFt;
              return (
                <g key={rm.id} data-testid={`blueprint-room-label-${rm.id}`}>
                  <rect
                    x={labelX - pillW / 2}
                    y={labelY - pillH / 2}
                    width={pillW}
                    height={pillH}
                    rx={fs * 0.35}
                    ry={fs * 0.35}
                    fill="rgba(15, 23, 42, 0.86)"
                    stroke="#38bdf8"
                    strokeWidth={sw * 0.85}
                  />
                  <text className="bp-t1" x={labelX} y={labelY - fs * 0.42} fontSize={nameFs}>
                    {rm.label}
                  </text>
                  <text className="bp-t2" x={labelX} y={labelY + fs * 0.46} fontSize={hazFs}>
                    {hz}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
        <div className="bp-bar" data-testid="blueprint-scale-note">
          <span className="bp-scale">
            <span className="bp-tick" />
            Scale Bar ≈ {scaleText(vb.width, sys)} (NTS)
          </span>
          <span>
            {scene.rooms.length} zones · {scene.heads.length} heads · {scene.pipes.length} pipes
          </span>
        </div>
      </div>
      <section className="mobile-card" data-testid="blueprint-title-block" style={{ padding: 12 }}>
        <div className="bp-hdr">
          <span style={{ fontSize: 12, fontWeight: 800, color: "#0f172a" }}>SHEET FP-01 · TITLE BLOCK</span>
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
