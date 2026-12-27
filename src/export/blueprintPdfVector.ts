import { ftToM } from "../engine/units";
import type {
  AFSSResult,
  FloorLevelSpec,
  GraphEdge,
  NominalPipeSize,
  ProjectInput,
  RoomPolygon,
} from "../schema/afss.schema";

export interface PdfPageSpec {
  widthPt: number;
  heightPt: number;
  streamText: string;
}

const PAGE_W = 792;
const PAGE_H = 612;
const VP = { l: 42, b: 112, r: 750, t: 536 };
const NOM_ORDER: NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"];
const NOM_MM = [25, 32, 40, 50, 65, 80, 100, 150, 200, 250];
const NOM_W = [0.9, 1.1, 1.3, 1.6, 1.9, 2.2, 2.6, 3.0, 3.3, 3.6];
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
const fmtNom = (sz: NominalPipeSize, u: "SI" | "US") => (u === "SI" ? `${NOM_MM[pipeIdx(sz)]} mm` : `${sz}"`);

const NON_ASCII =
  "\u20B1:PHP |\u00B2:^2|\u00B3:^3|\u2265:>=|\u2264:<=|\u2192:->|\u00D7:x|\u00B0: deg|\u2022:-|\u2013:-|\u2014:-|\u2018:'|\u2019:'|\u201C:\"|\u201D:\"|\u00A0: ";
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
  if (room.sprinklerType === "EXCLUDED") return "0.925 0.935 0.945 rg";
  const hz = room.hazardClass ?? fb;
  if (hz === "LH") return "0.920 0.960 0.985 rg";
  if (hz === "OH1") return "0.935 0.972 0.935 rg";
  return hz === "OH2" ? "0.985 0.960 0.900 rg" : "0.985 0.925 0.910 rg";
}

function pickBar(maxU: number): number {
  return [1, 2, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 500].reduce(
    (b, s) => (s <= maxU ? s : b),
    1,
  );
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
  c.push("26 104 m 766 104 l S 246 26 m 246 104 l S 396 26 m 396 104 l S");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 36, y + 66, "LEGEND", 7.2, "F2");
  c.push("0.08 0.22 0.36 RG 1 1 1 rg 0.7 w");
  circ(c, 44, y + 50, 3.8);
  c.push("B 39 76 m 49 76 l S 44 71 m 44 81 l S");
  c.push(`${GRP_RGB.RISER} RG 1 0.94 0.94 rg 0.9 w 39.5 55 9 9 re B ${GRP_RGB.RISER} rg`);
  tx(c, 44, y + 31, "R", 6, "F2", "c");
  c.push("q [2 1.5] 0 d 0.925 0.935 0.945 rg 0.45 0.50 0.56 RG 0.7 w 38.5 37 11 8 re B Q");
  c.push(`${GRP_RGB.FEED_MAIN} RG 2.4 w 146 76 m 174 76 l S`);
  c.push(
    `${GRP_RGB.BRANCH} RG 1 w 146 59.5 m 174 59.5 l S ${GRP_RGB.CROSS_MAIN} RG 1.7 w 146 41 m 174 41 l S`,
  );
  c.push("0.120 0.180 0.260 rg");
  tx(c, 55, y + 47.5, "Sprinkler (Red=Alert)", 6.4);
  tx(c, 55, y + 31, "Riser", 6.4);
  tx(c, 55, y + 12.5, "Excluded", 6.4);
  tx(c, 180, y + 47.5, "Main", 6.4);
  tx(c, 180, y + 31, "Branch", 6.4);
  tx(c, 180, y + 12.5, "Cross Main", 6.4);
  c.push("0.060 0.150 0.290 rg");
  tx(c, 321, y + 66, "SCALE BAR (FIT-TO-SHEET)", 6.8, "F2", "c");
  if (ok && ptFt > 0) {
    const ppu = u === "SI" ? ptFt / 0.3048 : ptFt;
    const barU = pickBar(112 / ppu);
    const barW = Math.min(112, Math.max(36, barU * ppu));
    const bx0 = 321 - barW / 2;
    for (let k = 0; k < 4; k++) {
      c.push(k % 2 === 0 ? "0.09 0.16 0.28 rg" : "1 1 1 rg", "0.09 0.16 0.28 RG 0.6 w");
      bx(c, bx0 + (k * barW) / 4, y + 36, barW / 4, 6.5, "B");
    }
    const mid = Number.isInteger(barU / 2) ? `${barU / 2}` : (barU / 2).toFixed(1);
    const ratio = Math.max(1, Math.round((u === "SI" ? 2834.6457 : 864) / ppu));
    c.push("0.120 0.180 0.260 rg");
    tx(c, bx0, y + 27, "0", 5.8, "F1", "c");
    tx(c, bx0 + barW / 2, y + 27, mid, 5.8, "F1", "c");
    tx(c, bx0 + barW, y + 27, `${barU} ${u === "SI" ? "m" : "ft"}`, 5.8, "F1", "c");
    tx(c, 321, y + 11, `APPROX. SCALE 1:${ratio}`, 5.8, "F2", "c");
  } else {
    c.push("0.350 0.420 0.500 rg");
    tx(c, 321, y + 36, "NTS / NO SCALED GEOMETRY", 6.2, "F1", "c");
  }
  c.push("0.68 0.74 0.82 RG 0.5 w 396 78 m 766 78 l S 396 52 m 766 52 l S 581 26 m 581 78 l S");
  const pkg = inp.submittalPackage;
  const meta = inp.projectMeta;
  const dt = inp.permitSubmittal?.pmeAttestationDateIso || pkg?.programStartDateIso || "DRAFT";
  const flInfo = `${fl.name} (${fmtLen(fl.slabElevationFt, u)}) | ${meta.preparedByPme || "-"}`;
  const prcInfo = `PRC ${meta.prcLicenseNo || "-"} | ${dt} | NFPA 13/20/22 & RA 9514`;
  c.push("0.350 0.420 0.500 rg");
  tx(c, 404, y + 68, "PROJECT TITLE", 5.2, "F2");
  tx(c, 404, y + 42, "OWNER / CLIENT", 5.2, "F2");
  tx(c, 589, y + 42, "PROJECT LOCATION", 5.2, "F2");
  tx(c, 404, y + 16, "FLOOR / PREPARED BY PME", 5.2, "F2");
  tx(c, 589, y + 16, "PRC LICENSE / DATE & EDITION", 5.2, "F2");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 404, y + 57, cut(meta.title, 62), 7.8, "F2");
  c.push("0.100 0.160 0.240 rg");
  tx(c, 404, y + 31.5, cut(pkg?.ownerName || "-", 34), 6.6);
  tx(c, 589, y + 31.5, cut(pkg?.projectLocation || "-", 34), 6.6);
  tx(c, 404, y + 5.5, cut(flInfo, 36), 6.1);
  tx(c, 589, y + 5.5, cut(prcInfo, 38), 5.6);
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
  const shTag = `SHEET AFSS-FP-${String(idx + 1).padStart(2, "0")} OF ${String(floors.length).padStart(2, "0")}`;
  c.push("1 j 1 J 0.09 0.16 0.28 RG 1.5 w 20 20 752 572 re S 0.6 w 26 26 740 560 re S");
  c.push("0.95 0.965 0.985 rg 26 542 740 44 re f 0.09 0.16 0.28 RG 0.8 w 26 542 m 766 542 l S");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 38, 567, cut(inp.projectMeta.title, 62), 11, "F2");
  tx(c, PAGE_W - 38, 567, cut(`${fl.name} | EL ${fmtLen(fl.slabElevationFt, u)}`, 36), 9.5, "F2", "r");
  c.push("0.280 0.360 0.460 rg");
  tx(c, 38, 552, `AUTOMATIC FIRE SPRINKLER SYSTEM - FLOOR PLAN (${u} UNITS)`, 7.5);
  tx(c, PAGE_W - 38, 552, shTag, 7, "F1", "r");
  c.push(`0.995 0.998 1 rg ${VP.l} ${VP.b} ${vw} ${vh} re f 0.89 0.92 0.955 RG 0.35 w`);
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
  const badIds = new Set((res.payload?.spatialViolations ?? []).map((v) => v.elementId));
  const allPts = [
    ...rooms.flatMap((r) => r.verticesFt.map((v) => [v.xFt, v.yFt] as const)),
    ...nodes.map((nd) => [nd.xFt, nd.yFt] as const),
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
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const spanX = Math.max(Math.max(...xs) - minX, 10);
    const spanY = Math.max(Math.max(...ys) - minY, 10);
    ptPerFt = Math.min((vw - 56) / spanX, (vh - 56) / spanY);
    const ox = VP.l + (vw - spanX * ptPerFt) / 2;
    const oy = VP.b + (vh - spanY * ptPerFt) / 2;
    const txP = (x: number) => ox + (x - minX) * ptPerFt;
    const tyP = (y: number) => oy + (y - minY) * ptPerFt;

    for (const room of rooms) {
      const pts = room.verticesFt.map((v) => ({ x: txP(v.xFt), y: tyP(v.yFt) }));
      if (pts.length < 3) continue;
      const excl = room.sprinklerType === "EXCLUDED";
      const path = `${n(pts[0].x)} ${n(pts[0].y)} m ${pts
        .slice(1)
        .map((p) => `${n(p.x)} ${n(p.y)} l`)
        .join(" ")} h`;
      c.push(
        roomFill(room, inp.hazardClass),
        `${path} f`,
        "q",
        excl ? "[4 3] 0 d 0.9 w 0.42 0.47 0.54 RG" : "0.9 w 0.28 0.38 0.50 RG",
        `${path} S`,
        "Q",
      );
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      c.push("0.14 0.21 0.31 rg");
      tx(c, cx, cy + (excl ? 7 : 3), cut(room.label, 24), 6.8, "F2", "c");
      c.push("0.32 0.39 0.48 rg");
      tx(
        c,
        cx,
        cy - (excl ? 2 : 6),
        `${room.hazardClass ?? inp.hazardClass} | CLG ${fmtLen(room.ceilingHeightFt, u)}`,
        5.6,
        "F1",
        "c",
      );
      if (excl) {
        c.push("0.62 0.14 0.14 rg");
        tx(c, cx, cy - 11, "EXCLUDED", 5.8, "F2", "c");
      }
    }

    for (const e of edges) {
      const a = nodeMap.get(e.fromNodeId);
      const b = nodeMap.get(e.toNodeId);
      if (!a || !b) continue;
      const [x1, y1, x2, y2] = [txP(a.xFt), tyP(a.yFt), txP(b.xFt), tyP(b.yFt)];
      c.push(`${GRP_RGB[e.group]} RG ${n(NOM_W[pipeIdx(e.nominalIn)])} w`);
      ln(c, x1, y1, x2, y2);
      const seg = Math.hypot(x2 - x1, y2 - y1);
      if (seg >= 22) {
        c.push(`${GRP_RGB[e.group]} rg`);
        tx(
          c,
          (x1 + x2) / 2 - ((y2 - y1) / seg) * 6.5,
          (y1 + y2) / 2 + ((x2 - x1) / seg) * 6.5 - 2,
          fmtNom(e.nominalIn, u),
          5,
          "F1",
          "c",
        );
      }
    }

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
        tx(c, px, py + 7.5, "RISER", 4.8, "F2", "c");
      } else if (nd.kind !== "JUNCTION") {
        const tag =
          nd.kind === "STANDPIPE_OUTLET"
            ? "SP"
            : nd.kind === "PUMP_ROOM"
              ? "P"
              : nd.kind === "CISTERN"
                ? "T"
                : nd.kind === "HYDRANT"
                  ? "H"
                  : "S";
        c.push("0.18 0.27 0.38 RG 0.95 0.97 0.99 rg 0.8 w");
        bx(c, px - 5, py - 5, 10, 10, "B");
        c.push("0.12 0.20 0.32 rg");
        tx(c, px, py - 2.1, tag, 5.4, "F2", "c");
      }
    }
    if (alerts > 0) {
      c.push("0.99 0.92 0.92 rg 0.82 0.16 0.16 RG 0.8 w");
      bx(c, VP.r - 134, VP.t - 22, 126, 15, "B");
      c.push("0.72 0.10 0.10 rg");
      tx(c, VP.r - 71, VP.t - 17, `${alerts} SPATIAL ALERT(S)`, 5.8, "F2", "c");
    }
  }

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
  return floors.map((fl, idx) => buildFloorPage(input, result, fl, idx, floors, unitSystem));
}
