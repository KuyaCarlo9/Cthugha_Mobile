import { ftToM, formatValueForDisplay } from "../engine/units";
import type { AFSSResult, FloorLevelSpec, NominalPipeSize, ProjectInput } from "../schema/afss.schema";
import { getNominalPipeDisplayLabel } from "./blueprintDetailsMath";
import type { PdfPageSpec } from "./blueprintPdfVector";

export interface RiserFloorEntry {
  id: string;
  name: string;
  elevationFt: number;
  elevLabel: string;
  floorToFloorFt: number;
  yNorm: number; // 0 = top floor, 1 = bottom floor
  headCount: number;
  hazardClass: string;
  branchNominalIn: string;
  branchPipeLabel: string;
  branchPipePdfLabel: string;
  fcvCount: number;
  itvCount: number;
  hasStandpipe: boolean;
  standpipeCount: number;
}

export interface RiserDiagramModel {
  title: string;
  sheetCode: "AFSS-FP-RD";
  unitSystem: "SI" | "US";
  floorsTopDown: RiserFloorEntry[];
  mainRiserNominalIn: string;
  mainRiserLabel: string;
  mainRiserPdfLabel: string;
  hasStandpipeStack: boolean;
  standpipeNominalIn: string;
  standpipeLabel: string;
  standpipePdfLabel: string;
  totalStandpipes: number;
  hasPumpRoom: boolean;
  pumpFlowLabel: string;
  pumpHeadLabel: string;
  hasCistern: boolean;
  cisternVolLabel: string;
  fdcCount: number;
  totalFcv: number;
  totalItv: number;
  totalHeads: number;
  durationMin: number;
  maxElevationLabel: string;
  notes: string[];
}

const NOM_ORDER: NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"];
const nomRank = (sz: string) => {
  const idx = NOM_ORDER.indexOf(sz as NominalPipeSize);
  return idx >= 0 ? idx : 0;
};

const fmtElev = (ft: number, u: "SI" | "US"): string => {
  const sign = ft > 0.01 ? "+" : ft < -0.01 ? "-" : "";
  const abs = Math.abs(ft);
  return u === "SI" ? `EL ${sign}${ftToM(abs).toFixed(2)} m` : `EL ${sign}${abs.toFixed(1)} ft`;
};

const cut = (s: string, m: number) => (s.length <= m ? s : `${s.slice(0, m - 3)}...`);
const n = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : "0.00");
const cleanAscii = (raw: string) =>
  raw
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\u00D8/g, "DN")
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === "\u20B1") return "PHP ";
      if (ch === "\u00B2") return "^2";
      if (ch === "\u00B3") return "^3";
      if (ch === "\u2265") return ">=";
      if (ch === "\u2264") return "<=";
      if (ch === "\u2192") return "->";
      if (ch === "\u00D7") return "x";
      if (ch === "\u2013" || ch === "\u2014" || ch === "\u2022") return "-";
      return " ";
    });

function tx(c: string[], x: number, y: number, s: string, sz: number, ft = "F1", al = "l") {
  const a = cleanAscii(s);
  const esc = a.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const px = al === "c" ? x - a.length * sz * 0.26 : al === "r" ? x - a.length * sz * 0.52 : x;
  c.push(`BT /${ft} ${n(sz)} Tf 1 0 0 1 ${n(px)} ${n(y)} Tm (${esc}) Tj ET`);
}

function ln(c: string[], x1: number, y1: number, x2: number, y2: number) {
  c.push(`${n(x1)} ${n(y1)} m ${n(x2)} ${n(y2)} l S`);
}

function bx(c: string[], x: number, y: number, w: number, h: number, op = "S") {
  c.push(`${n(x)} ${n(y)} ${n(w)} ${n(h)} re ${op}`);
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

/**
 * Builds structured SVG- and PDF-ready schematic data for the Vertical Riser Diagram (AFSS-FP-RD).
 */
export function buildRiserDiagramModel(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: "SI" | "US",
): RiserDiagramModel {
  const defaultFloors: FloorLevelSpec[] = [
    {
      id: "floor-1f",
      name: "1F",
      kind: "MAIN",
      slabElevationFt: 0,
      floorToFloorHeightFt: Math.max(input.ceilingHeightFt ?? 12, 10),
      sortOrder: 0,
    },
  ];
  const floors = input.floors?.length
    ? [...input.floors].sort((a, b) => b.slabElevationFt - a.slabElevationFt || b.sortOrder - a.sortOrder)
    : defaultFloors;

  const net = input.network.kind === "graph" ? input.network : null;
  const markers = input.submittalPackage?.canvasEquipment ?? [];
  const lowestFloorId = floors[floors.length - 1]?.id ?? "floor-1f";

  const nodes = net?.nodes ?? [];
  const edges = net?.edges ?? [];
  const rooms = net?.boundaries ?? [];

  const nodeById = new Map(nodes.map((nd) => [nd.id, nd]));
  const riserEdges = edges.filter((e) => e.group === "RISER");
  let mainRiserNominalIn = "4";
  if (riserEdges.length > 0) {
    mainRiserNominalIn = riserEdges.reduce(
      (best, e) => (nomRank(e.nominalIn) > nomRank(best) ? e.nominalIn : best),
      riserEdges[0].nominalIn,
    );
  } else {
    const riserStep = result.payload?.hydraulicSteps.find((s) => s.group === "RISER");
    if (riserStep) {
      mainRiserNominalIn = riserStep.nominalIn;
    }
  }

  let totalStandpipes = 0;
  let hasPumpRoom = false;
  let hasCistern = false;
  for (const nd of nodes) {
    if (nd.kind === "STANDPIPE_OUTLET") totalStandpipes++;
    else if (nd.kind === "PUMP_ROOM") hasPumpRoom = true;
    else if (nd.kind === "CISTERN") hasCistern = true;
  }

  if (input.supply.mode === "PUMP_AND_TANK") {
    hasPumpRoom = true;
    hasCistern = true;
  }

  const fdcCount = markers.filter((m) => m.kind === "FDC_SIAMESE").length;
  const totalFcv = markers.filter((m) => m.kind === "FCV_ASSEMBLY").length;
  const totalItv = markers.filter((m) => m.kind === "TEST_DRAIN").length;

  const floorsTopDown: RiserFloorEntry[] = floors.map((fl, idx) => {
    const flRooms = rooms.filter((r) => r.floorId === fl.id || (!r.floorId && fl.id === lowestFloorId));
    const maxCeil = Math.max(fl.floorToFloorHeightFt, ...flRooms.map((r) => r.ceilingHeightFt), 10);
    const minZ = fl.slabElevationFt - 0.5;
    const maxZ = fl.slabElevationFt + maxCeil + 1.5;

    const flNodes = floors.length === 1 ? nodes : nodes.filter((nd) => nd.zFt >= minZ && nd.zFt <= maxZ);
    const flHeadCount = flNodes.filter((nd) => nd.kind === "SPRINKLER").length;
    const fallbackHeads =
      net === null && idx === 0 ? (result.payload?.remoteArea.totalOperatingHeadsN ?? 0) : 0;
    const headCount = flHeadCount > 0 ? flHeadCount : fallbackHeads;

    const flStandpipes = flNodes.filter((nd) => nd.kind === "STANDPIPE_OUTLET").length;
    const flFcv = markers.filter((m) => m.kind === "FCV_ASSEMBLY" && m.floorId === fl.id).length;
    const flItv = markers.filter((m) => m.kind === "TEST_DRAIN" && m.floorId === fl.id).length;

    const hazRoom = flRooms.find((r) => r.sprinklerType !== "EXCLUDED");
    const hazardClass = hazRoom?.hazardClass ?? input.hazardClass;

    const flNodeIds = new Set(flNodes.map((nd) => nd.id));
    const flBranchEdges = edges.filter(
      (e) => e.group === "BRANCH" && (flNodeIds.has(e.fromNodeId) || flNodeIds.has(e.toNodeId)),
    );
    let branchNominalIn = "1-1/2";
    if (flBranchEdges.length > 0) {
      branchNominalIn = flBranchEdges.reduce(
        (best, e) => (nomRank(e.nominalIn) > nomRank(best) ? e.nominalIn : best),
        flBranchEdges[0].nominalIn,
      );
    } else {
      const branchStep = result.payload?.hydraulicSteps.find((s) => s.group === "BRANCH");
      if (branchStep) {
        branchNominalIn = branchStep.nominalIn;
      }
    }

    const totalBranchHeads =
      headCount > 0 ? headCount : flRooms.length > 0 ? Math.max(1, flRooms.length * 4) : 0;

    // Reference nodeById safely so TS doesn't complain if unused
    const _hasBranchEnd = flBranchEdges.some((e) => nodeById.has(e.toNodeId));
    void _hasBranchEnd;

    return {
      id: fl.id,
      name: fl.name || fl.id,
      elevationFt: fl.slabElevationFt,
      elevLabel: fmtElev(fl.slabElevationFt, unitSystem),
      floorToFloorFt: fl.floorToFloorHeightFt,
      yNorm: floors.length === 1 ? 0.5 : idx / (floors.length - 1),
      headCount: totalBranchHeads,
      hazardClass,
      branchNominalIn,
      branchPipeLabel: getNominalPipeDisplayLabel(branchNominalIn, unitSystem),
      branchPipePdfLabel: getNominalPipeDisplayLabel(branchNominalIn, unitSystem, { pdfAscii: true }),
      fcvCount: flFcv,
      itvCount: flItv,
      hasStandpipe: flStandpipes > 0 || Boolean(input.standpipe?.enabled),
      standpipeCount: flStandpipes,
    };
  });

  const equip = result.payload?.equipment;
  const demand = result.payload?.demand;
  const pumpFlowLabel = equip
    ? formatValueForDisplay(equip.ratedFlowGpm, "FLOW_GPM", unitSystem)
    : unitSystem === "SI"
      ? "TBD L/min"
      : "TBD gpm";
  const pumpHeadLabel = equip
    ? formatValueForDisplay(equip.ratedNetPressurePsi, "PRESSURE_PSI", unitSystem)
    : unitSystem === "SI"
      ? "TBD bar"
      : "TBD psi";
  const cisternVolLabel = equip
    ? formatValueForDisplay(equip.tankEffectiveVolumeGal, "VOLUME_GAL", unitSystem)
    : unitSystem === "SI"
      ? "TBD m^3"
      : "TBD gal";

  const hasStandpipeStack = totalStandpipes > 0 || Boolean(input.standpipe?.enabled);
  const standpipeNominalIn = hasStandpipeStack ? "4" : "4";
  const totalHeads = floorsTopDown.reduce((s, f) => s + f.headCount, 0);
  const maxElevFt = floorsTopDown.length > 0 ? floorsTopDown[0].elevationFt : 0;

  return {
    title: input.projectMeta.title || "Untitled AFSS Feasibility Study",
    sheetCode: "AFSS-FP-RD",
    unitSystem,
    floorsTopDown,
    mainRiserNominalIn,
    mainRiserLabel: getNominalPipeDisplayLabel(mainRiserNominalIn, unitSystem),
    mainRiserPdfLabel: getNominalPipeDisplayLabel(mainRiserNominalIn, unitSystem, { pdfAscii: true }),
    hasStandpipeStack,
    standpipeNominalIn,
    standpipeLabel: getNominalPipeDisplayLabel(standpipeNominalIn, unitSystem),
    standpipePdfLabel: getNominalPipeDisplayLabel(standpipeNominalIn, unitSystem, { pdfAscii: true }),
    totalStandpipes,
    hasPumpRoom,
    pumpFlowLabel,
    pumpHeadLabel,
    hasCistern,
    cisternVolLabel,
    fdcCount,
    totalFcv,
    totalItv,
    totalHeads,
    durationMin: demand?.durationMinutes ?? 60,
    maxElevationLabel: fmtElev(maxElevFt, unitSystem),
    notes: [
      "SCHEMATIC ONLY (NOT TO SCALE) - VERIFY SITE ELEVATIONS BEFORE FABRICATION.",
      "ALL FLOOR CONTROL VALVES MONITORED BY FACP (OS&Y, CHECK, VANE FLOW SW, GAUGE).",
      `STANDARD BASIS: ${input.standardsEdition || "NFPA 13 / 14 / 20 / 22 & RA 9514"}.`,
    ],
  };
}

/**
 * Generates a crisp landscape White CAD Paper (792 x 612 pt) PDF 1.4 vector sheet
 * for the Vertical Riser Diagram (`SHEET AFSS-FP-RD`).
 */
export function buildRiserDiagramPdfPage(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: "SI" | "US",
): PdfPageSpec {
  const model = buildRiserDiagramModel(input, result, unitSystem);
  const c: string[] = [];
  const PAGE_W = 792;
  const PAGE_H = 612;
  const VP = { l: 42, b: 112, r: 750, t: 536 };
  const vw = VP.r - VP.l;
  const vh = VP.t - VP.b;

  // Double border & header banner (matches blueprintPdfVector.ts White CAD Paper)
  c.push("1 j 1 J 0.09 0.16 0.28 RG 1.5 w 20 20 752 572 re S 0.6 w 26 26 740 560 re S");
  c.push("0.95 0.965 0.985 rg 26 542 740 44 re f 0.09 0.16 0.28 RG 0.8 w 26 542 m 766 542 l S");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 38, 567, cut(model.title, 62), 11, "F2");
  tx(c, PAGE_W - 38, 567, "VERTICAL RISER DIAGRAM (NTS)", 9.5, "F2", "r");
  c.push("0.280 0.360 0.460 rg");
  tx(c, 38, 552, `AUTOMATIC FIRE SPRINKLER SYSTEM - SCHEMATIC RISER STACK (${unitSystem} UNITS)`, 7.5);
  tx(c, PAGE_W - 38, 552, "SHEET AFSS-FP-RD", 7.2, "F2", "r");

  // White CAD viewport + subtle drafting grid
  c.push(`1 1 1 rg ${VP.l} ${VP.b} ${vw} ${vh} re f 0.91 0.935 0.965 RG 0.32 w`);
  for (let x = VP.l + 24; x < VP.r; x += 24) ln(c, x, VP.b, x, VP.t);
  for (let y = VP.b + 24; y < VP.t; y += 24) ln(c, VP.l, y, VP.r, y);
  c.push(`0.20 0.30 0.44 RG 0.8 w ${VP.l} ${VP.b} ${vw} ${vh} re S`);

  // Top-right NTS / Elevation Scale badge
  c.push("0.95 0.97 0.99 rg 0.20 0.30 0.44 RG 0.7 w");
  bx(c, VP.r - 166, VP.t - 34, 154, 24, "B");
  c.push("0.06 0.15 0.29 rg");
  tx(c, VP.r - 89, VP.t - 20, "ELEVATION SCHEMATIC", 6.4, "F2", "c");
  c.push("0.32 0.40 0.50 rg");
  tx(c, VP.r - 89, VP.t - 29, `NTS | MAX ${model.maxElevationLabel}`, 5.5, "F1", "c");

  // Coordinate frame inside viewport
  const riserX = 278;
  const standpipeX = 338;
  const baseY = 188;
  const topSlabY = 472;
  const slabCount = model.floorsTopDown.length;

  const getSlabY = (idx: number): number => {
    if (slabCount <= 1) return 320;
    const step = (topSlabY - 255) / Math.max(1, slabCount - 1);
    return topSlabY - idx * step;
  };

  // Floor slab dashed datum lines & elevation labels
  model.floorsTopDown.forEach((fl, idx) => {
    const sy = getSlabY(idx);
    c.push("q [6 4] 0 d 0.52 0.60 0.70 RG 0.9 w");
    ln(c, 128, sy, VP.r - 22, sy);
    c.push("Q");

    // Elevation datum flag on left
    c.push("0.08 0.18 0.34 rg");
    tx(c, 120, sy + 2, fl.name, 7.6, "F2", "r");
    c.push("0.32 0.40 0.50 rg");
    tx(c, 120, sy - 7, fl.elevLabel, 5.8, "F1", "r");

    // Per-floor FCV assembly + Branch line stub + ITV stub
    const branchY = sy + 24;
    const fcvX = riserX + 22;
    const branchEndX = model.hasStandpipeStack ? 565 : 535;

    // Takeoff from main wet riser
    c.push("0.725 0.110 0.110 RG 2.0 w");
    ln(c, riserX, branchY, fcvX, branchY);

    // FCV box
    c.push("0.486 0.227 0.929 RG 0.953 0.910 1 rg 0.9 w");
    bx(c, fcvX, branchY - 7, 26, 14, "B");
    c.push("0.357 0.129 0.714 rg");
    tx(c, fcvX + 13, branchY - 2.3, "FCV", 5.8, "F2", "c");
    c.push("0.35 0.42 0.52 rg");
    tx(c, fcvX + 13, branchY - 14, fl.fcvCount > 0 ? `(${fl.fcvCount}x)` : "OS&Y/FS", 4.6, "F1", "c");

    // Branch main line
    c.push("0.055 0.455 0.565 RG 1.4 w");
    ln(c, fcvX + 26, branchY, branchEndX, branchY);

    // Sprinkler head ticks along branch stub
    const ticks = Math.max(2, Math.min(6, fl.headCount || 3));
    for (let t = 0; t < ticks; t++) {
      const hx = fcvX + 54 + (t * (branchEndX - fcvX - 84)) / Math.max(1, ticks - 1);
      c.push("0.08 0.22 0.36 RG 0.8 w");
      ln(c, hx, branchY, hx, branchY + 8);
      c.push("1 1 1 rg 0.08 0.22 0.36 RG 0.7 w");
      circ(c, hx, branchY + 10.5, 2.8);
      c.push("B");
    }

    // Branch annotation pill
    c.push("0.055 0.455 0.565 rg");
    const branchDesc = `${fl.branchPipePdfLabel} | ${fl.headCount} HEADS | ${fl.hazardClass}`;
    tx(c, (fcvX + 26 + branchEndX) / 2, branchY + 17, branchDesc, 5.4, "F2", "c");

    // Remote Inspector's Test & Drain (ITV) stub
    const itvX = branchEndX + 12;
    c.push("0.059 0.463 0.431 RG 1.1 w");
    ln(c, branchEndX, branchY, itvX, branchY);
    c.push("0.80 0.98 0.95 rg 0.059 0.463 0.431 RG 0.85 w");
    circ(c, itvX + 7, branchY, 6.5);
    c.push("B");
    c.push("0.067 0.369 0.349 rg");
    tx(c, itvX + 7, branchY - 2.2, "ITV", 4.9, "F2", "c");
    c.push("0.28 0.36 0.46 rg");
    tx(c, itvX + 20, branchY + 1, "TEST & DRAIN", 4.8, "F2");
    tx(c, itvX + 20, branchY - 6, fl.itvCount > 0 ? `Placed: ${fl.itvCount}` : "NFPA 13", 4.4);

    // Parallel Standpipe / FHC outlet tick
    if (model.hasStandpipeStack && (fl.hasStandpipe || fl.standpipeCount > 0)) {
      c.push("0.745 0.071 0.235 RG 1.4 w");
      ln(c, standpipeX, sy + 11, standpipeX + 16, sy + 11);
      c.push("1 0.894 0.902 rg 0.745 0.071 0.235 RG 0.8 w");
      bx(c, standpipeX + 16, sy + 5, 22, 12, "B");
      c.push("0.533 0.075 0.216 rg");
      tx(c, standpipeX + 27, sy + 9, "FHC", 5.0, "F2", "c");
    }
  });

  // Main Wet Riser vertical line
  const riserTopY = getSlabY(0) + 46;
  c.push("0.725 0.110 0.110 RG 3.0 w");
  ln(c, riserX, baseY, riserX, riserTopY);
  // Air vent / cap at top of main riser
  c.push("0.725 0.110 0.110 RG 1.2 w");
  ln(c, riserX - 6, riserTopY, riserX + 6, riserTopY);
  c.push("0.725 0.110 0.110 rg");
  tx(c, riserX, riserTopY + 6, `WET RISER (${model.mainRiserPdfLabel})`, 6.2, "F2", "c");

  // Optional parallel Standpipe / FHC Riser stack
  if (model.hasStandpipeStack) {
    c.push("0.745 0.071 0.235 RG 2.2 w");
    ln(c, standpipeX, baseY, standpipeX, riserTopY - 8);
    c.push("0.745 0.071 0.235 rg");
    tx(c, standpipeX + 4, riserTopY - 1, `SP (${model.standpipePdfLabel})`, 5.4, "F2", "l");
    // Cross-tie header at base
    c.push("0.745 0.071 0.235 RG 1.6 w");
    ln(c, riserX, baseY, standpipeX, baseY);
  }

  // Pump Room & Cistern Base Assembly
  // Cistern tank
  const tankX = 62;
  const tankY = 128;
  const tankW = 78;
  const tankH = 44;
  c.push("0.878 0.949 0.996 rg 0.012 0.412 0.631 RG 1.4 w");
  bx(c, tankX, tankY, tankW, tankH, "B");
  // Water level line
  c.push("q [4 2] 0 d 0.012 0.412 0.631 RG 0.8 w");
  ln(c, tankX + 4, tankY + 32, tankX + tankW - 4, tankY + 32);
  c.push("Q");
  c.push("0.047 0.290 0.431 rg");
  tx(c, tankX + tankW / 2, tankY + 20, "CISTERN", 6.8, "F2", "c");
  tx(c, tankX + tankW / 2, tankY + 11, cut(model.cisternVolLabel, 14), 5.4, "F1", "c");
  tx(c, tankX + tankW / 2, tankY - 8, `${model.durationMin} MIN RESERVE`, 4.8, "F2", "c");

  // Suction header: Cistern -> Fire Pump
  c.push("0.059 0.227 0.427 RG 2.2 w");
  ln(c, tankX + tankW, tankY + 18, 178, tankY + 18);
  ln(c, 178, tankY + 18, 178, baseY);

  // Main Fire Pump symbol
  c.push("0.996 0.886 0.886 rg 0.725 0.110 0.110 RG 1.3 w");
  circ(c, 198, tankY + 18, 13);
  c.push("B");
  c.push("0.498 0.114 0.114 rg");
  tx(c, 198, tankY + 15.8, "FP", 6.5, "F2", "c");
  tx(c, 198, tankY - 1, cut(model.pumpFlowLabel, 14), 4.9, "F2", "c");
  tx(c, 198, tankY - 8, cut(model.pumpHeadLabel, 14), 4.7, "F1", "c");

  // Jockey Pump symbol
  c.push("0.945 0.961 0.976 rg 0.278 0.333 0.412 RG 0.9 w");
  circ(c, 224, tankY + 34, 7.5);
  c.push("B");
  c.push("0.118 0.161 0.231 rg");
  tx(c, 224, tankY + 32, "JP", 5.0, "F2", "c");
  tx(c, 240, tankY + 32, "JOCKEY", 4.6, "F2");

  // Pump discharge header -> Riser Base
  c.push("0.725 0.110 0.110 RG 2.2 w");
  ln(c, 211, tankY + 18, riserX, tankY + 18);
  ln(c, riserX, tankY + 18, riserX, baseY);
  // Check valve triangle at riser base
  c.push("1 1 1 rg 0.725 0.110 0.110 RG 0.9 w");
  c.push(
    `${n(riserX - 5)} ${n(baseY - 14)} m ${n(riserX + 5)} ${n(baseY - 14)} l ${n(riserX)} ${n(baseY - 4)} l h B`,
  );

  // 2-Way FDC Siamese connection feeding into riser base
  const fdcX = 416;
  const fdcY = tankY + 26;
  c.push("0.863 0.149 0.149 RG 1.8 w");
  ln(c, riserX, tankY + 26, fdcX - 18, fdcY);
  c.push("0.996 0.949 0.949 rg 0.863 0.149 0.149 RG 1.1 w");
  bx(c, fdcX - 18, fdcY - 9, 36, 18, "B");
  c.push("0.600 0.106 0.106 rg");
  tx(c, fdcX, fdcY - 2.3, "FDC", 6.2, "F2", "c");
  c.push("0.32 0.38 0.46 rg");
  tx(c, fdcX + 24, fdcY + 1, "2-WAY SIAMESE", 5.0, "F2");
  tx(
    c,
    fdcX + 24,
    fdcY - 6,
    model.fdcCount > 0 ? `${model.fdcCount}x ON PLAN (CHECK VALVE)` : '2 x 2-1/2" NST x 4"',
    4.6,
  );

  // Notes box at bottom-right inside viewport
  c.push("0.97 0.98 0.99 rg 0.55 0.62 0.72 RG 0.6 w");
  bx(c, 534, 122, 206, 46, "B");
  c.push("0.06 0.15 0.29 rg");
  tx(c, 542, 158, "RISER SCHEMATIC NOTES:", 5.6, "F2");
  c.push("0.20 0.27 0.36 rg");
  model.notes.forEach((note, idx) => {
    tx(c, 542, 148 - idx * 8.5, cut(`${idx + 1}. ${note}`, 48), 4.8);
  });

  // Footer Legend + NTS + Title Block (matching blueprintPdfVector.ts)
  const y = 26;
  c.push("1 1 1 rg 26 26 740 78 re f 0.09 0.16 0.28 RG 0.8 w");
  c.push("26 104 m 766 104 l S 246 26 m 246 104 l S 396 26 m 396 104 l S");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 36, y + 66, "LEGEND", 7.2, "F2");
  c.push("0.12 0.18 0.26 rg");
  tx(c, 36, y + 51, "FP  = Main Fire Pump (NFPA 20)", 5.8);
  tx(c, 36, y + 39, "JP  = Jockey Pump", 5.8);
  tx(c, 36, y + 27, "FDC = 2-Way Siamese Connection", 5.8);
  tx(c, 36, y + 15, "FCV = Floor Control Valve Assembly", 5.8);
  tx(c, 152, y + 51, "ITV = Test & Drain", 5.8);
  tx(c, 152, y + 39, "FHC = Fire Hose Cab.", 5.8);
  tx(c, 152, y + 27, "SP  = Standpipe Stack", 5.8);
  tx(c, 152, y + 15, "R   = Wet Main Riser", 5.8);

  c.push("0.060 0.150 0.290 rg");
  tx(c, 321, y + 66, "SCALE / ELEVATION", 6.8, "F2", "c");
  c.push("0.32 0.40 0.50 rg");
  tx(c, 321, y + 44, "NOT TO SCALE (NTS)", 6.4, "F2", "c");
  tx(c, 321, y + 30, `${slabCount} FLOOR LEVEL(S)`, 5.8, "F1", "c");
  tx(c, 321, y + 16, `TOTAL HEADS: ${model.totalHeads}`, 5.8, "F2", "c");

  c.push("0.68 0.74 0.82 RG 0.5 w 396 78 m 766 78 l S 396 52 m 766 52 l S 581 26 m 581 78 l S");
  const pkg = input.submittalPackage;
  const meta = input.projectMeta;
  const dt = input.permitSubmittal?.pmeAttestationDateIso || pkg?.programStartDateIso || "DRAFT";
  c.push("0.350 0.420 0.500 rg");
  tx(c, 404, y + 68, "PROJECT TITLE", 5.2, "F2");
  tx(c, 404, y + 42, "OWNER / CLIENT", 5.2, "F2");
  tx(c, 589, y + 42, "PROJECT LOCATION", 5.2, "F2");
  tx(c, 404, y + 16, "SHEET / PREPARED BY PME", 5.2, "F2");
  tx(c, 589, y + 16, "PRC LICENSE / DATE & EDITION", 5.2, "F2");
  c.push("0.060 0.150 0.290 rg");
  tx(c, 404, y + 57, cut(meta.title, 62), 7.8, "F2");
  c.push("0.100 0.160 0.240 rg");
  tx(c, 404, y + 31.5, cut(pkg?.ownerName || "-", 34), 6.6);
  tx(c, 589, y + 31.5, cut(pkg?.projectLocation || "-", 34), 6.6);
  tx(c, 404, y + 5.5, cut(`AFSS-FP-RD | ${meta.preparedByPme || "-"}`, 36), 6.1);
  tx(c, 589, y + 5.5, cut(`PRC ${meta.prcLicenseNo || "-"} | ${dt} | NFPA 13/20/22`, 38), 5.6);

  return { widthPt: PAGE_W, heightPt: PAGE_H, streamText: c.join("\n") };
}
