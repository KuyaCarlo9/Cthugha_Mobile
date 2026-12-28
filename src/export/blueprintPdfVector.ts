import { ftToM } from "../engine/units";
import { computePipeHangerMarkers } from "../features/mobile/floorplan/fireProtectionOverlayMath";
import type {
  AFSSResult,
  CanvasEquipmentMarker,
  FloorLevelSpec,
  GraphEdge,
  NominalPipeSize,
  ProjectInput,
  RoomPolygon,
} from "../schema/afss.schema";
import {
  computeBlueprintDimensions,
  computeEquipmentCallouts,
  getNominalPipeDisplayLabel,
} from "./blueprintDetailsMath";
import { buildRiserDiagramPdfPage } from "./riserDiagramVector";

export interface PdfPageSpec {
  widthPt: number;
  heightPt: number;
  streamText: string;
}

const PAGE_W = 792;
const PAGE_H = 612;
const VP = { l: 42, b: 112, r: 750, t: 536 };
const NOM_ORDER: NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"];
const NOM_W = [0.95, 1.15, 1.35, 1.65, 1.95, 2.25, 2.65, 3.05, 3.35, 3.7];
const GRP_RGB: Record<GraphEdge["group"], string> = {
  BRANCH: "0.055 0.455 0.565",
  CROSS_MAIN: "0.114 0.373 0.604",
  FEED_MAIN: "0.059 0.227 0.427",
  RISER: "0.725 0.110 0.110",
};

const pipeIdx = (sz: NominalPipeSize) => Math.max(0, NOM_ORDER.indexOf(sz));
const n = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : "0.00");
const cut = (s: string, m: number) => (s.length <= m ? s : `${s.slice(0, m - 3)}...`);
const ln = (c: string[], x1: number, y1: number, x2: number, y2: number) =>
  c.push(`${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
const bx = (c: string[], x: number, y: number, w: number, h: number, op = "S") =>
  c.push(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re ${op}`);
const fmtLen = (ft: number, u: "SI" | "US") =>
  u === "SI" ? `${ftToM(ft).toFixed(2)} m` : `${ft.toFixed(1)} ft`;

const NON_ASCII =
  "\u20B1:PHP |\u00D8:DN|\u00B2:^2|\u00B3:^3|\u2265:>=|\u2264:<=|\u2192:->|\u00D7:x|\u00B0: deg|\u2022:-|\u2013:-|\u2014:-|\u2018:'|\u2019:'|\u201C:\"|\u201D:\"|\u00A0: ";
const ASCII_MAP = new Map(NON_ASCII.split("|").map((p) => [p[0], p.slice(2)]));
const cleanAscii = (raw: string) =>
  raw.replace(/[\r\n\t]+/g, " ").replace(/[^\x20-\x7E]/g, (ch) => ASCII_MAP.get(ch) ?? "");

export function escapePdfTextLiteral(raw: string): string {
  return cleanAscii(raw).replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

// font: "F1" = Helvetica, "F2" = Helvetica-Bold; align: "l" | "c" | "r"
function tx(c: string[], x: number, y: number, s: string, sz: number, ft = "F1", al = "l") {
  const a = cleanAscii(s);
  const esc = a.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const px = al === "c" ? x - a.length * sz * 0.26 : al === "r" ? x - a.length * sz * 0.52 : x;
  c.push(`BT /${ft} ${n(sz)} Tf 1 0 0 1 ${n(px)} ${n(y)} Tm (${esc}) Tj ET`);
}

function circ(c: string[], cx: number, cy: number, r: number) {
  const k = r * 0.55228475;
  c.push(
    `${n(cx + r)} ${n(cy)} m ${n(cx + r)} ${n(cy + k)} ${n(cx + k)} ${n(cy + r)} ${n(cx)} ${n(cy + r)} c`,
    `${n(cx - k)} ${n(cy + r)} ${n(cx - r)} ${n(cy + k)} ${n(cx - r)} ${n(cy)} c`,
    `${n(cx - r)} ${n(cy - k)} ${n(cx - k)} ${n(cy - r)} ${n(cx)} ${n(cy - r)} c`,
    `${n(cx + k)} ${n(cy - r)} ${n(cx + r)} ${n(cy - k)} ${n(cx + r)} ${n(cy)} c h`,
  );
}

function roomFill(room: RoomPolygon, fb: string): string {
  if (room.sprinklerType === "EXCLUDED") return "0.930 0.940 0.950 rg";
  const hz = room.hazardClass ?? fb;
  if (hz === "LH") return "0.935 0.970 0.992 rg";
  if (hz === "OH1") return "0.945 0.978 0.948 rg";
  return hz === "OH2" ? "0.992 0.968 0.915 rg" : "0.992 0.938 0.928 rg";
}

function coverageRadiusFt(hazardClass: string): number {
  if (hazardClass === "LH") return 7.5;
  if (hazardClass === "EH1" || hazardClass === "EH2" || hazardClass === "STORAGE_OVER_12FT") return 5.6;
  return 6.4;
}

function pickBar(maxU: number): number {
  return [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 500].reduce(
    (b, s) => (s <= maxU ? s : b),
    1,
  );
}

function drawNorthArrow(c: string[], cx: number, cy: number) {
  c.push("q");
  c.push("1 1 1 rg 0.09 0.16 0.28 RG 0.85 w");
  circ(c, cx, cy, 16);
  c.push("B");
  // Filled left half-arrow pointing North (up in PDF coords)
  c.push("0.09 0.16 0.28 rg");
  c.push(`${n(cx)} ${n(cy + 12)} m ${n(cx - 5.5)} ${n(cy - 6)} l ${n(cx)} ${n(cy - 2.5)} l h f`);
  // Outlined right half-arrow
  c.push("1 1 1 rg 0.09 0.16 0.28 RG 0.7 w");
  c.push(`${n(cx)} ${n(cy + 12)} m ${n(cx + 5.5)} ${n(cy - 6)} l ${n(cx)} ${n(cy - 2.5)} l h B`);
  c.push("0.06 0.15 0.29 rg");
  tx(c, cx, cy - 13.5, "N", 6.2, "F2", "c");
  tx(c, cx, cy - 23, "NORTH", 4.6, "F2", "c");
  c.push("Q");
}

function drawFooter(
  c: string[],
  inp: ProjectInput,
  fl: FloorLevelSpec,
  u: "SI" | "US",
  ptFt: number,
  ok: boolean,
) {
  const y = 26;
  c.push("1 1 1 rg 26 26 740 78 re f 0.09 0.16 0.28 RG 0.8 w");
  c.push("26 104 m 766 104 l S 276 26 m 276 104 l S 410 26 m 410 104 l S");

  // Expanded NFPA 170 Symbol Legend
  c.push("0.060 0.150 0.290 rg");
  tx(c, 34, y + 66, "NFPA 170 SYMBOL LEGEND", 6.6, "F2");

  // Column 1: Symbols
  c.push("0.08 0.22 0.36 RG 1 1 1 rg 0.7 w");
  circ(c, 42, y + 52, 3.3);
  c.push("B 38 78 m 46 78 l S 42 74 m 42 82 l S");
  c.push(`${GRP_RGB.RISER} RG 1 0.93 0.93 rg 0.8 w 38 61 8 8 re B ${GRP_RGB.RISER} rg`);
  tx(c, 42, y + 37, "R", 5.2, "F2", "c");
  c.push("0.725 0.110 0.110 RG 0.996 0.886 0.886 rg 0.7 w");
  circ(c, 42, y + 26, 3.4);
  c.push("B 0.498 0.114 0.114 rg");
  tx(c, 42, y + 24.3, "P", 4.6, "F2", "c");
  c.push("0.012 0.412 0.631 RG 0.878 0.949 0.996 rg 0.7 w 38 35 8 7 re B 0.047 0.290 0.431 rg");
  tx(c, 42, y + 10.8, "T", 4.4, "F2", "c");

  c.push("0.120 0.180 0.260 rg");
  tx(c, 50, y + 50, "Sprinkler (Red=Alert)", 5.1);
  tx(c, 50, y + 37, "Wet Riser Stack", 5.1);
  tx(c, 50, y + 24, "Fire/Jockey Pump", 5.1);
  tx(c, 50, y + 11, "Cistern / Tank", 5.1);

  // Column 2: Auxiliary Equipment Symbols
  c.push("0.863 0.149 0.149 RG 0.996 0.949 0.949 rg 0.7 w 118 74 11 7 re B 0.600 0.106 0.106 rg");
  tx(c, 123.5, y + 49.5, "FDC", 3.8, "F2", "c");
  c.push("0.486 0.227 0.929 RG 0.953 0.910 1 rg 0.7 w 118 61 11 7 re B 0.357 0.129 0.714 rg");
  tx(c, 123.5, y + 36.8, "FCV", 3.8, "F2", "c");
  c.push("0.745 0.071 0.235 RG 1 0.894 0.902 rg 0.7 w 118 48 11 7 re B 0.533 0.075 0.216 rg");
  tx(c, 123.5, y + 23.8, "FHC", 3.8, "F2", "c");
  c.push("0.059 0.463 0.431 RG 0.80 0.98 0.95 rg 0.7 w");
  circ(c, 123.5, y + 12.5, 3.8);
  c.push("B 0.067 0.369 0.349 rg");
  tx(c, 123.5, y + 10.7, "ITV", 3.5, "F2", "c");

  c.push("0.120 0.180 0.260 rg");
  tx(c, 132, y + 50, "2-Way FDC", 5.1);
  tx(c, 132, y + 37, "FCV Assembly", 5.1);
  tx(c, 132, y + 24, "Standpipe / FHC", 5.1);
  tx(c, 132, y + 11, "Test & Drain", 5.1);

  // Column 3: Piping & Supports
  c.push(`${GRP_RGB.FEED_MAIN} RG 2.2 w 194 78 m 214 78 l S`);
  c.push(`${GRP_RGB.CROSS_MAIN} RG 1.6 w 194 65 m 214 65 l S`);
  c.push(`${GRP_RGB.BRANCH} RG 1.0 w 194 52 m 214 52 l S`);
  c.push("0.30 0.38 0.48 RG 0.8 w 200 35 m 200 43 l S");
  c.push("0.92 0.35 0.05 RG 0.9 w 209 35 m 213 39 l 209 43 l 205 39 l h S");
  c.push("q [2 1.5] 0 d 0.925 0.935 0.945 rg 0.45 0.50 0.56 RG 0.6 w 195 30 18 0 re S Q");
  c.push("0.120 0.180 0.260 rg");
  tx(c, 218, y + 50, "Feed Main", 5.1);
  tx(c, 218, y + 37, "Cross Main", 5.1);
  tx(c, 218, y + 24, "Branch Line", 5.1);
  tx(c, 218, y + 11, "Hanger / Brace", 5.1);

  // Scale Bar
  c.push("0.060 0.150 0.290 rg");
  tx(c, 343, y + 66, "SCALE BAR (FIT-TO-SHEET)", 6.2, "F2", "c");
  if (ok && ptFt > 0) {
    const ppu = u === "SI" ? ptFt / 0.3048 : ptFt;
    const barU = pickBar(104 / ppu);
    const barW = Math.min(104, Math.max(36, barU * ppu));
    const bx0 = 343 - barW / 2;
    for (let k = 0; k < 4; k++) {
      c.push(k % 2 === 0 ? "0.09 0.16 0.28 rg" : "1 1 1 rg", "0.09 0.16 0.28 RG 0.6 w");
      bx(c, bx0 + (k * barW) / 4, y + 36, barW / 4, 6.5, "B");
    }
    const mid = Number.isInteger(barU / 2) ? `${barU / 2}` : (barU / 2).toFixed(1);
    const ratio = Math.max(1, Math.round((u === "SI" ? 2834.6457 : 864) / ppu));
    c.push("0.120 0.180 0.260 rg");
    tx(c, bx0, y + 27, "0", 5.6, "F1", "c");
    tx(c, bx0 + barW / 2, y + 27, mid, 5.6, "F1", "c");
    tx(c, bx0 + barW, y + 27, `${barU} ${u === "SI" ? "m" : "ft"}`, 5.6, "F1", "c");
    tx(c, 343, y + 11, `APPROX. SCALE 1:${ratio}`, 5.6, "F2", "c");
  } else {
    c.push("0.350 0.420 0.500 rg");
    tx(c, 343, y + 36, "NTS / NO SCALED GEOMETRY", 5.8, "F1", "c");
  }

  // BFP / PME Title Block
  c.push("0.68 0.74 0.82 RG 0.5 w 410 78 m 766 78 l S 410 52 m 766 52 l S 588 26 m 588 78 l S");
  const pkg = inp.submittalPackage;
  const meta = inp.projectMeta;
  const dt = inp.permitSubmittal?.pmeAttestationDateIso || pkg?.programStartDateIso || "DRAFT";
  const flInfo = `${fl.name} (${fmtLen(fl.slabElevationFt, u)}) | ${meta.preparedByPme || "-"}`;
  const prcInfo = `PRC ${meta.prcLicenseNo || "-"} | ${dt} | NFPA 13/20/22 & RA 9514`;
  c.push("0.350 0.420 0.500 rg");
  tx(c, 417, y + 68, "PROJECT TITLE", 5.0, "F2");
  tx(c, 417, y + 42, "OWNER / CLIENT", 5.0, "F2");
  tx(c, 595, y + 42, "PROJECT LOCATION", 5.0, "F2");
  tx(c, 417, y + 16, "FLOOR / PREPARED BY PME", 5.0, "F2");
  tx(c, 595, y + 16, "PRC LICENSE / DATE & EDITION", 5.0, "F2");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 417, y + 57, cut(meta.title, 60), 7.6, "F2");
  c.push("0.100 0.160 0.240 rg");
  tx(c, 417, y + 31.5, cut(pkg?.ownerName || "-", 32), 6.4);
  tx(c, 595, y + 31.5, cut(pkg?.projectLocation || "-", 32), 6.4);
  tx(c, 417, y + 5.5, cut(flInfo, 34), 6.0);
  tx(c, 595, y + 5.5, cut(prcInfo, 36), 5.4);
}

function drawEquipmentMarkerSymbol(c: string[], marker: CanvasEquipmentMarker, px: number, py: number) {
  if (marker.kind === "FDC_SIAMESE") {
    c.push("0.863 0.149 0.149 RG 0.996 0.949 0.949 rg 1.1 w");
    bx(c, px - 8.5, py - 5, 17, 10, "B");
    // Twin Siamese inlet ticks
    ln(c, px - 4, py + 5, px - 4, py + 8);
    ln(c, px + 4, py + 5, px + 4, py + 8);
    c.push("0.600 0.106 0.106 rg");
    tx(c, px, py - 2.0, "FDC", 5.0, "F2", "c");
  } else if (marker.kind === "FCV_ASSEMBLY") {
    c.push("0.486 0.227 0.929 RG 0.953 0.910 1 rg 1.0 w");
    bx(c, px - 8.5, py - 5, 17, 10, "B");
    c.push("0.357 0.129 0.714 rg");
    tx(c, px, py - 2.0, "FCV", 5.0, "F2", "c");
  } else {
    c.push("0.059 0.463 0.431 RG 0.80 0.98 0.95 rg 1.0 w");
    circ(c, px, py, 6.2);
    c.push("B");
    c.push("0.067 0.369 0.349 rg");
    tx(c, px, py - 2.0, "ITV", 4.6, "F2", "c");
  }
}

function buildFloorPage(
  inp: ProjectInput,
  res: AFSSResult,
  fl: FloorLevelSpec,
  idx: number,
  floors: FloorLevelSpec[],
  u: "SI" | "US",
): PdfPageSpec {
  const c: string[] = [];
  const vw = VP.r - VP.l;
  const vh = VP.t - VP.b;
  const layers = {
    showDimensions: inp.submittalPackage?.blueprintLayers?.showDimensions ?? true,
    showPipeSizes: inp.submittalPackage?.blueprintLayers?.showPipeSizes ?? true,
    showHangers: inp.submittalPackage?.blueprintLayers?.showHangers ?? true,
    showCoverage: inp.submittalPackage?.blueprintLayers?.showCoverage ?? false,
  };
  const shTag = `SHEET AFSS-FP-${String(idx + 1).padStart(2, "0")} OF ${String(floors.length).padStart(2, "0")}`;

  // White CAD Paper double border & header banner
  c.push("1 j 1 J 0.09 0.16 0.28 RG 1.5 w 20 20 752 572 re S 0.6 w 26 26 740 560 re S");
  c.push("0.95 0.965 0.985 rg 26 542 740 44 re f 0.09 0.16 0.28 RG 0.8 w 26 542 m 766 542 l S");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 38, 567, cut(inp.projectMeta.title, 62), 11, "F2");
  tx(c, PAGE_W - 38, 567, cut(`${fl.name} | EL ${fmtLen(fl.slabElevationFt, u)}`, 36), 9.5, "F2", "r");
  c.push("0.280 0.360 0.460 rg");
  tx(c, 38, 552, `AUTOMATIC FIRE SPRINKLER SYSTEM - FLOOR PLAN (${u} UNITS)`, 7.5);
  tx(c, PAGE_W - 38, 552, shTag, 7.2, "F2", "r");

  // White CAD viewport + subtle engineering grid
  c.push(`1 1 1 rg ${VP.l} ${VP.b} ${vw} ${vh} re f 0.91 0.935 0.965 RG 0.32 w`);
  for (let x = VP.l + 24; x < VP.r; x += 24) ln(c, x, VP.b, x, VP.t);
  for (let y = VP.b + 24; y < VP.t; y += 24) ln(c, VP.l, y, VP.r, y);
  c.push(`0.20 0.30 0.44 RG 0.8 w ${VP.l} ${VP.b} ${vw} ${vh} re S`);

  const single = floors.length === 1;
  const minZ = fl.slabElevationFt - 0.5;
  const maxZ = fl.slabElevationFt + fl.floorToFloorHeightFt + 0.5;
  const net = inp.network.kind === "graph" ? inp.network : null;
  const rooms = net
    ? (net.boundaries ?? []).filter((r) =>
        single ? !r.floorId || r.floorId === fl.id : r.floorId === fl.id || (!r.floorId && idx === 0),
      )
    : [];
  const inBand = new Set(
    net ? net.nodes.filter((nd) => single || (nd.zFt >= minZ && nd.zFt <= maxZ)).map((nd) => nd.id) : [],
  );
  const edges = net
    ? net.edges.filter(
        (e) =>
          (inBand.has(e.fromNodeId) && inBand.has(e.toNodeId)) ||
          (e.group === "RISER" && (inBand.has(e.fromNodeId) || inBand.has(e.toNodeId))),
      )
    : [];
  const need = new Set(inBand);
  for (const e of edges) {
    need.add(e.fromNodeId);
    need.add(e.toNodeId);
  }
  const nodes = net ? net.nodes.filter((nd) => need.has(nd.id)) : [];
  const nodeMap = new Map(nodes.map((nd) => [nd.id, nd]));
  const floorMarkers = (inp.submittalPackage?.canvasEquipment ?? []).filter(
    (m) => single || m.floorId === fl.id || (idx === 0 && !floors.some((f) => f.id === m.floorId)),
  );
  const badIds = new Set((res.payload?.spatialViolations ?? []).map((v) => v.elementId));

  const dims = layers.showDimensions ? computeBlueprintDimensions(rooms, u) : null;
  const allPts: Array<readonly [number, number]> = [
    ...rooms.flatMap((r) => r.verticesFt.map((v) => [v.xFt, v.yFt] as const)),
    ...nodes.map((nd) => [nd.xFt, nd.yFt] as const),
    ...floorMarkers.map((m) => [m.xFt, m.yFt] as const),
  ];
  const hasGeom = allPts.length > 0;
  let ptPerFt = 0;

  c.push("q", `${VP.l} ${VP.b} ${vw} ${vh} re W n`);
  if (!hasGeom) {
    const msg = net
      ? `NO FLOOR GEOMETRY OR NODES IN ${fl.name.toUpperCase()} ELEVATION BAND`
      : "IDEALIZED-TREE INPUT - NO GRAPH FLOOR PLAN COORDINATES PROVIDED";
    const sub = `Hazard: ${inp.hazardClass} | ${inp.systemType.toUpperCase()} | Slab EL: ${fmtLen(fl.slabElevationFt, u)}`;
    c.push("0.320 0.390 0.480 rg");
    tx(c, (VP.l + VP.r) / 2, (VP.t + VP.b) / 2 + 6, msg, 9.5, "F2", "c");
    tx(c, (VP.l + VP.r) / 2, (VP.t + VP.b) / 2 - 10, sub, 7.5, "F1", "c");
  } else {
    const xs = allPts.map((p) => p[0]);
    const ys = allPts.map((p) => p[1]);
    const rawMinX = Math.min(...xs);
    const rawMaxX = Math.max(...xs);
    const rawMinY = Math.min(...ys);
    const rawMaxY = Math.max(...ys);

    const callouts = computeEquipmentCallouts(nodes, floorMarkers, {
      minX: rawMinX,
      minY: rawMinY,
      maxX: rawMaxX,
      maxY: rawMaxY,
    });

    const fitPts = [
      ...allPts,
      ...(dims?.overall.flatMap((d) => [[d.x1, d.y1] as const, [d.x2, d.y2] as const]) ?? []),
      ...callouts.map((co) => [co.boxX, co.boxY] as const),
    ];
    const minX = Math.min(...fitPts.map((p) => p[0]));
    const minY = Math.min(...fitPts.map((p) => p[1]));
    const spanX = Math.max(Math.max(...fitPts.map((p) => p[0])) - minX, 10);
    const spanY = Math.max(Math.max(...fitPts.map((p) => p[1])) - minY, 10);
    ptPerFt = Math.min((vw - 92) / spanX, (vh - 76) / spanY);
    const ox = VP.l + (vw - spanX * ptPerFt) / 2;
    const oy = VP.b + (vh - spanY * ptPerFt) / 2;
    const txP = (x: number) => ox + (x - minX) * ptPerFt;
    const tyP = (y: number) => oy + (y - minY) * ptPerFt;

    // 1. Thick architectural rooms + EXCLUDED diagonal hatching
    for (const room of rooms) {
      const pts = room.verticesFt.map((v) => ({ x: txP(v.xFt), y: tyP(v.yFt) }));
      if (pts.length < 3) continue;
      const excl = room.sprinklerType === "EXCLUDED";
      const path = `${n(pts[0].x)} ${n(pts[0].y)} m ${pts
        .slice(1)
        .map((p) => `${n(p.x)} ${n(p.y)} l`)
        .join(" ")} h`;
      c.push(roomFill(room, inp.hazardClass), `${path} f`);

      if (excl) {
        c.push("q", `${path} W n`, "0.62 0.68 0.75 RG 0.4 w");
        const rMinX = Math.min(...pts.map((p) => p.x));
        const rMaxX = Math.max(...pts.map((p) => p.x));
        const rMinY = Math.min(...pts.map((p) => p.y));
        const rMaxY = Math.max(...pts.map((p) => p.y));
        const span = rMaxX - rMinX + (rMaxY - rMinY);
        for (let d = -span; d <= span; d += 9) {
          ln(c, rMinX + d, rMinY, rMinX + d + (rMaxY - rMinY), rMaxY);
        }
        c.push("Q");
      }

      // Thick architectural walls
      c.push("q", excl ? "[5 3] 0 d 1.3 w 0.35 0.42 0.50 RG" : "1.9 w 0.09 0.16 0.28 RG", `${path} S`, "Q");

      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      c.push("0.09 0.16 0.28 rg");
      tx(c, cx, cy + (excl ? 8 : 5), cut(room.label, 24), 6.8, "F2", "c");
      c.push("0.30 0.38 0.48 rg");
      tx(
        c,
        cx,
        cy - (excl ? 1 : 3.5),
        `${room.hazardClass ?? inp.hazardClass} | CLG ${fmtLen(room.ceilingHeightFt, u)}`,
        5.3,
        "F1",
        "c",
      );
      if (excl) {
        c.push("0.62 0.14 0.14 rg");
        tx(c, cx, cy - 10, "EXCLUDED", 5.5, "F2", "c");
      }
    }

    // 2. Per-room L x W dimension summaries (when showDimensions)
    if (layers.showDimensions && dims) {
      for (const rd of dims.roomDims) {
        const rx = txP(rd.cx);
        const ry = tyP(rd.cy);
        c.push("0.114 0.306 0.533 rg");
        tx(c, rx, ry - 11.5, rd.summaryLabel, 5.0, "F2", "c");
      }
    }

    // 3. Exterior overall building X/Y dimension chains with 45 deg tick marks
    if (layers.showDimensions && dims) {
      c.push("q", "0.14 0.24 0.38 RG 0.65 w");
      for (const d of dims.overall) {
        const x1 = txP(d.x1);
        const y1 = tyP(d.y1);
        const x2 = txP(d.x2);
        const y2 = tyP(d.y2);
        ln(c, txP(d.extA1.x), tyP(d.extA1.y), txP(d.extA2.x), tyP(d.extA2.y));
        ln(c, txP(d.extB1.x), tyP(d.extB1.y), txP(d.extB2.x), tyP(d.extB2.y));
        ln(c, x1, y1, x2, y2);
        // Architectural 45 degree ticks
        ln(c, x1 - 3, y1 - 3, x1 + 3, y1 + 3);
        ln(c, x2 - 3, y2 - 3, x2 + 3, y2 + 3);

        const midX = (x1 + x2) / 2;
        const midY = (y1 + y2) / 2;
        const lblW = Math.max(28, d.label.length * 3.8 + 8);
        c.push("1 1 1 rg");
        bx(c, midX - lblW / 2, midY - 4.5, lblW, 9, "f");
        c.push("0.08 0.18 0.34 rg");
        tx(c, midX, midY - 2.1, d.label, 5.8, "F2", "c");
        c.push("0.14 0.24 0.38 RG");
      }
      c.push("Q");
    }

    // 4. NFPA 13 Coverage circles (optional)
    if (layers.showCoverage) {
      const covR = coverageRadiusFt(inp.hazardClass) * ptPerFt;
      c.push("q", "[3 2.5] 0 d 0.12 0.52 0.80 RG 0.55 w");
      for (const nd of nodes) {
        if (nd.kind !== "SPRINKLER") continue;
        circ(c, txP(nd.xFt), tyP(nd.yFt), Math.max(6, covR));
        c.push("S");
      }
      c.push("Q");
    }

    // 5. Color-coded & thickness-scaled pipes + inline nominal diameter tags
    for (const e of edges) {
      const a = nodeMap.get(e.fromNodeId);
      const b = nodeMap.get(e.toNodeId);
      if (!a || !b) continue;
      const [x1, y1, x2, y2] = [txP(a.xFt), tyP(a.yFt), txP(b.xFt), tyP(b.yFt)];
      c.push(`${GRP_RGB[e.group]} RG ${n(NOM_W[pipeIdx(e.nominalIn)])} w`);
      ln(c, x1, y1, x2, y2);
      const seg = Math.hypot(x2 - x1, y2 - y1);
      if (layers.showPipeSizes && seg >= 18) {
        const pLabel = getNominalPipeDisplayLabel(e.nominalIn, u, { pdfAscii: true });
        const lx = (x1 + x2) / 2 - ((y2 - y1) / seg) * 7.2;
        const ly = (y1 + y2) / 2 + ((x2 - x1) / seg) * 7.2 - 1.5;
        const pw = pLabel.length * 3.1 + 4;
        c.push("1 1 1 rg");
        bx(c, lx - pw / 2, ly - 1.5, pw, 6.8, "f");
        c.push(`${GRP_RGB[e.group]} rg`);
        tx(c, lx, ly, pLabel, 4.9, "F2", "c");
      }
    }

    // 6. Reducers at size transitions
    const edgesByNode = new Map<string, GraphEdge[]>();
    for (const e of edges) {
      const la = edgesByNode.get(e.fromNodeId) ?? [];
      la.push(e);
      edgesByNode.set(e.fromNodeId, la);
      const lb = edgesByNode.get(e.toNodeId) ?? [];
      lb.push(e);
      edgesByNode.set(e.toNodeId, lb);
    }
    for (const nd of nodes) {
      if (nd.kind !== "JUNCTION") continue;
      const conn = edgesByNode.get(nd.id) ?? [];
      const sizes = new Set(conn.map((e) => e.nominalIn));
      if (sizes.size >= 2) {
        const px = txP(nd.xFt);
        const py = tyP(nd.yFt);
        c.push("0.09 0.16 0.28 RG 1 1 1 rg 0.7 w");
        c.push(
          `${n(px - 3.5)} ${n(py - 2.5)} m ${n(px + 3.5)} ${n(py + 2.5)} l ${n(px + 3.5)} ${n(py - 2.5)} l ${n(px - 3.5)} ${n(py + 2.5)} l h B`,
        );
      }
    }

    // 7. Pipe hanger ticks & seismic sway brace diamonds (optional)
    if (layers.showHangers) {
      const hangers = computePipeHangerMarkers(nodes, edges, floors);
      for (const h of hangers) {
        const hx = txP(h.xFt);
        const hy = tyP(h.yFt);
        if (h.kind === "HANGER") {
          const perp = ((h.angleDeg + 90) * Math.PI) / 180;
          const dx = Math.cos(perp) * 3.2;
          const dy = Math.sin(perp) * 3.2;
          c.push("0.30 0.38 0.48 RG 0.75 w");
          ln(c, hx - dx, hy - dy, hx + dx, hy + dy);
        } else {
          c.push("0.92 0.35 0.05 RG 1 0.96 0.92 rg 0.85 w");
          c.push(
            `${n(hx)} ${n(hy + 4.2)} m ${n(hx + 4.2)} ${n(hy)} l ${n(hx)} ${n(hy - 4.2)} l ${n(hx - 4.2)} ${n(hy)} l h B`,
          );
        }
      }
    }

    // 8. Equipment callout leader lines (outside building footprint)
    for (const co of callouts) {
      const ax = txP(co.anchorX);
      const ay = tyP(co.anchorY);
      const bxC = txP(co.boxX);
      const byC = tyP(co.boxY);
      c.push("0.28 0.36 0.48 RG 0.55 w");
      ln(c, ax, ay, bxC, byC);
      c.push("0.28 0.36 0.48 rg");
      circ(c, ax, ay, 1.4);
      c.push("f");

      const bw = Math.max(co.line1.length, (co.line2 ?? "").length) * 3.0 + 10;
      const bh = co.line2 ? 14 : 9;
      c.push("1 1 1 rg 0.14 0.24 0.38 RG 0.6 w");
      bx(c, bxC - bw / 2, byC - bh / 2, bw, bh, "B");
      c.push("0.06 0.15 0.29 rg");
      tx(c, bxC, byC + (co.line2 ? 1.5 : -1.8), co.line1, 4.6, "F2", "c");
      if (co.line2) {
        c.push("0.32 0.40 0.50 rg");
        tx(c, bxC, byC - 4.5, co.line2, 4.0, "F1", "c");
      }
    }

    // 9. Full NFPA 170 Node Symbols
    let alerts = 0;
    for (const nd of nodes) {
      const [px, py] = [txP(nd.xFt), tyP(nd.yFt)];
      const bad = badIds.has(nd.id);
      if (bad) alerts += 1;
      if (nd.kind === "SPRINKLER") {
        c.push(bad ? "0.84 0.14 0.14 RG 1 0.88 0.88 rg 1.2 w" : "0.08 0.22 0.36 RG 1 1 1 rg 0.75 w");
        circ(c, px, py, bad ? 4.8 : 3.9);
        c.push("B");
        const ch = bad ? 6 : 5;
        ln(c, px - ch, py, px + ch, py);
        ln(c, px, py - ch, px, py + ch);
      } else if (nd.kind === "RISER_TOP" || nd.kind === "RISER_BASE") {
        c.push(`${GRP_RGB.RISER} RG 1 0.93 0.93 rg 1.1 w`);
        bx(c, px - 5.5, py - 5.5, 11, 11, "B");
        c.push(`${GRP_RGB.RISER} rg`);
        tx(c, px, py - 2.3, "R", 6.5, "F2", "c");
      } else if (nd.kind === "PUMP_ROOM") {
        c.push("0.725 0.110 0.110 RG 0.996 0.886 0.886 rg 1.1 w");
        circ(c, px, py, 7.5);
        c.push("B");
        c.push("0.498 0.114 0.114 rg");
        tx(c, px, py - 2.1, "PUMP", 4.4, "F2", "c");
      } else if (nd.kind === "CISTERN") {
        c.push("0.012 0.412 0.631 RG 0.878 0.949 0.996 rg 1.1 w");
        bx(c, px - 10, py - 6.5, 20, 13, "B");
        c.push("q [3 1.5] 0 d 0.012 0.412 0.631 RG 0.6 w");
        ln(c, px - 8, py + 2.5, px + 8, py + 2.5);
        c.push("Q 0.047 0.290 0.431 rg");
        tx(c, px, py - 3.2, "CISTERN", 3.9, "F2", "c");
      } else if (nd.kind === "STANDPIPE_OUTLET") {
        c.push("0.745 0.071 0.235 RG 1 0.894 0.902 rg 1.0 w");
        bx(c, px - 8, py - 5, 16, 10, "B");
        c.push("0.533 0.075 0.216 rg");
        tx(c, px, py - 2.0, "FHC", 4.9, "F2", "c");
      } else if (nd.kind === "HYDRANT") {
        c.push("0.725 0.110 0.110 RG 0.996 0.949 0.949 rg 0.9 w");
        circ(c, px, py, 5.5);
        c.push("B 0.498 0.114 0.114 rg");
        tx(c, px, py - 2.0, "FH", 4.9, "F2", "c");
      } else if (nd.kind === "SUPPLY") {
        c.push("0.008 0.518 0.780 RG 0.878 0.949 0.996 rg 0.9 w");
        circ(c, px, py, 5.5);
        c.push("B 0.027 0.349 0.522 rg");
        tx(c, px, py - 2.0, "WS", 4.8, "F2", "c");
      }
    }

    // 10. Canvas Equipment Overlay Markers (FDC, FCV, ITV)
    for (const marker of floorMarkers) {
      drawEquipmentMarkerSymbol(c, marker, txP(marker.xFt), tyP(marker.yFt));
    }

    if (alerts > 0) {
      c.push("0.99 0.92 0.92 rg 0.82 0.16 0.16 RG 0.8 w");
      bx(c, VP.r - 180, VP.t - 22, 118, 15, "B");
      c.push("0.72 0.10 0.10 rg");
      tx(c, VP.r - 121, VP.t - 17, `${alerts} SPATIAL ALERT(S)`, 5.6, "F2", "c");
    }
  }

  // Top-right North Arrow inside viewport
  drawNorthArrow(c, VP.r - 32, VP.t - 28);

  c.push("Q");
  drawFooter(c, inp, fl, u, ptPerFt, hasGeom);
  return { widthPt: PAGE_W, heightPt: PAGE_H, streamText: c.join("\n") };
}

export function buildFloorBlueprintPages(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: "SI" | "US",
): PdfPageSpec[] {
  const floors = input.floors?.length
    ? [...input.floors].sort((a, b) => a.sortOrder - b.sortOrder || a.slabElevationFt - b.slabElevationFt)
    : [
        {
          id: "1F",
          name: "1F",
          kind: "MAIN" as const,
          slabElevationFt: 0,
          floorToFloorHeightFt: Math.max(input.ceilingHeightFt ?? 12, 10),
          sortOrder: 0,
        },
      ];
  const floorPages = floors.map((fl, idx) => buildFloorPage(input, result, fl, idx, floors, unitSystem));
  const riserPage = buildRiserDiagramPdfPage(input, result, unitSystem);
  return [...floorPages, riserPage];
}
