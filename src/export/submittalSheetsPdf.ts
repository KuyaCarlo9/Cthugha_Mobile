import generalNotesTemplates from "../data/catalogs/generalNotesTemplates.json";
import { formatValueForDisplay, ftToM } from "../engine/units";
import {
  getSyncedEquipmentSchedule,
  getSyncedPricedBoq,
  getSyncedTakeoffExtras,
} from "../features/mobile/deliverables/submittalEquipmentSync";
import type { AFSSResult, ProjectInput } from "../schema/afss.schema";

export interface PdfPageSpec {
  widthPt: number;
  heightPt: number;
  streamText: string;
}

const PAGE_W = 612;
const PAGE_H = 792;
const M_L = 36;
const M_R = 576;
const CW = M_R - M_L;
const TOP = 708;
const BOT = 66;
const LB_TO_KG = 0.45359237;
const LB_TO_KN = 0.0044482216;
type Col = { label: string; w: number; r?: boolean };
type UnitSys = "SI" | "US";
type UnitCat = Parameters<typeof formatValueForDisplay>[1];

const CHAR_MAP: Record<string, string> = {
  "\u20B1": "PHP ",
  "\u00B2": "^2",
  "\u00B3": "^3",
  "\u2192": "->",
  "\u2014": "-",
  "\u2013": "-",
  "\u2264": "<=",
  "\u2265": ">=",
  "\u00B1": "+/-",
  "\u00D7": "x",
  "\u00B0": " deg",
  "\u2022": "*",
  "\u201C": '"',
  "\u201D": '"',
  "\u2018": "'",
  "\u2019": "'",
  "\u2026": "...",
};

function pdfStr(raw: string): string {
  let out = "";
  for (const ch of String(raw)) {
    const mapped = CHAR_MAP[ch];
    out += mapped !== undefined ? mapped : ch.charCodeAt(0) >= 0x20 && ch.charCodeAt(0) <= 0x7e ? ch : " ";
  }
  return out.replaceAll("\\", "\\\\").replaceAll("(", "\\(").replaceAll(")", "\\)");
}

const maxChars = (w: number, fs: number) => Math.max(4, Math.floor((w - 6) / (fs * 0.54)));
const fmtMoney = (ccy: string, v: number) =>
  `${ccy} ${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const rFill = (c: string[], x: number, y: number, w: number, h: number, rgb: string) =>
  c.push(`${rgb} rg ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re f`);
const rStroke = (c: string[], x: number, y: number, w: number, h: number, rgb = "0.72 0.76 0.82", lw = 0.5) =>
  c.push(`${lw} w ${rgb} RG ${x.toFixed(1)} ${y.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)} re S`);
const hLine = (c: string[], x1: number, x2: number, y: number, rgb = "0.35 0.42 0.50", lw = 0.6) =>
  c.push(`${lw} w ${rgb} RG ${x1.toFixed(1)} ${y.toFixed(1)} m ${x2.toFixed(1)} ${y.toFixed(1)} l S`);
const txt = (c: string[], s: string, x: number, y: number, fs = 8, bold = false, rgb = "0.10 0.14 0.20") =>
  c.push(
    `BT ${bold ? "/F2" : "/F1"} ${fs} Tf ${rgb} rg 1 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)} Tm (${pdfStr(s)}) Tj ET`,
  );

function wrap(text: string, maxC: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [""];
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (w.length > maxC) {
      if (cur) {
        lines.push(cur);
        cur = "";
      }
      for (let i = 0; i < w.length; i += maxC) lines.push(w.slice(i, i + maxC));
    } else if (!cur || cur.length + 1 + w.length <= maxC) cur = cur ? `${cur} ${w}` : w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function cellTxt(c: string[], s: string, x: number, y: number, col: Col, fs = 6.8, bold = false): void {
  const mc = maxChars(col.w, fs);
  const clip = s.length > mc ? `${s.slice(0, Math.max(1, mc - 2))}..` : s;
  txt(c, clip, col.r ? Math.max(x + 2, x + col.w - clip.length * fs * 0.5 - 3) : x + 3, y, fs, bold);
}

function drawChrome(
  c: string[],
  input: ProjectInput,
  code: string,
  title: string,
  pNo: number,
  pTot: number,
): void {
  const pkg = input.submittalPackage;
  rFill(c, M_L, 728, CW, 34, "0.08 0.19 0.34");
  txt(c, code, M_L + 10, 749, 7, true, "0.65 0.80 0.96");
  txt(c, title, M_L + 10, 736, 10.5, true, "1 1 1");
  txt(c, `PAGE ${pNo} OF ${pTot}`, M_R - 74, 744, 7.5, true, "0.86 0.92 0.98");
  const meta = [
    `Project: ${input.projectMeta.title}`,
    pkg?.ownerName ? `Owner: ${pkg.ownerName}` : "",
    pkg?.projectLocation ? `Loc: ${pkg.projectLocation}` : "",
  ]
    .filter(Boolean)
    .join("  |  ");
  rFill(c, M_L, 714, CW, 14, "0.94 0.96 0.98");
  rStroke(c, M_L, 714, CW, 14, "0.80 0.84 0.89", 0.4);
  txt(c, meta.slice(0, maxChars(CW - 8, 6.8)), M_L + 6, 718.5, 6.8, false, "0.20 0.25 0.32");
  rFill(c, M_L, 32, CW, 24, "0.96 0.97 0.99");
  rStroke(c, M_L, 32, CW, 24, "0.70 0.75 0.82", 0.6);
  txt(
    c,
    `PME: ${input.projectMeta.preparedByPme || "Unassigned"}  |  PRC No.: ${input.projectMeta.prcLicenseNo || "Pending"}`,
    M_L + 8,
    46,
    7,
    true,
    "0.15 0.22 0.32",
  );
  txt(c, `${input.standardsEdition}  |  ${code}`, M_L + 8, 36.5, 6.2, false, "0.40 0.46 0.54");
  txt(c, `Sheet ${pNo}/${pTot}`, M_R - 52, 41, 7, true, "0.15 0.22 0.32");
}

const finish = (pages: string[][], input: ProjectInput, code: string, title: string): PdfPageSpec[] =>
  pages.map((body, i) => {
    const full: string[] = [];
    drawChrome(full, input, code, title, i + 1, pages.length);
    full.push(...body);
    return { widthPt: PAGE_W, heightPt: PAGE_H, streamText: full.join("\n") };
  });

const secTitle = (c: string[], y: number, title: string) => {
  rFill(c, M_L, y - 14, CW, 14, "0.88 0.92 0.97");
  txt(c, title, M_L + 6, y - 10, 7.6, true, "0.10 0.24 0.42");
  return y - 18;
};

function tblHead(c: string[], y: number, cols: Col[], h = 15): number {
  rFill(c, M_L, y - h, CW, h, "0.16 0.29 0.44");
  let x = M_L;
  for (const col of cols) {
    txt(c, col.label, x + 3, y - h + 4.5, 6.8, true, "1 1 1");
    x += col.w;
  }
  return y - h;
}

function tblRow(c: string[], y: number, cols: Col[], vals: string[], h: number, stripe: boolean): number {
  if (stripe) rFill(c, M_L, y - h, CW, h, "0.96 0.97 0.99");
  rStroke(c, M_L, y - h, CW, h, "0.85 0.88 0.92", 0.3);
  let x = M_L;
  for (let i = 0; i < cols.length; i++) {
    cellTxt(c, vals[i] ?? "", x, y - h + 4, cols[i]);
    x += cols[i].w;
  }
  return y - h;
}

function createPager() {
  const pages: string[][] = [];
  let cmds: string[] = [];
  let y = TOP;
  const need = (h: number, onBreak?: () => void) => {
    if (y - h < BOT) {
      pages.push(cmds);
      cmds = [];
      y = TOP;
      onBreak?.();
    }
  };
  const rows = (cols: Col[], data: string[][], rh: number, headH = 14) => {
    data.forEach((vals, i) => {
      need(rh, () => {
        y = tblHead(cmds, TOP, cols, headH);
      });
      y = tblRow(cmds, y, cols, vals, rh, i % 2 === 1);
    });
  };
  return {
    get c() {
      return cmds;
    },
    get y() {
      return y;
    },
    set y(v: number) {
      y = v;
    },
    need,
    rows,
    done: () => {
      pages.push(cmds);
      return pages;
    },
  };
}

export function buildGeneralNotesPages(input: ProjectInput): PdfPageSpec[] {
  const pkg = input.submittalPackage;
  const defs = [
    {
      code: "FP-01 | GENERAL NOTES (1/2)",
      title: generalNotesTemplates.page1Title,
      notes: pkg?.generalNotesPage1?.length ? pkg.generalNotesPage1 : generalNotesTemplates.page1Notes,
    },
    {
      code: "FP-02 | GENERAL NOTES (2/2)",
      title: generalNotesTemplates.page2Title,
      notes: pkg?.generalNotesPage2?.length ? pkg.generalNotesPage2 : generalNotesTemplates.page2Notes,
    },
  ];
  return defs.map((def, p) => {
    const c: string[] = [];
    drawChrome(c, input, def.code, def.title, p + 1, 2);
    let y = secTitle(c, TOP - 4, "DESIGN & INSTALLATION REQUIREMENTS");
    const mc = maxChars(CW - 28, 8);
    for (let i = 0; i < def.notes.length; i++) {
      const lines = wrap(def.notes[i], mc);
      if (y - lines.length * 10.5 - 5 < BOT) break;
      txt(c, `${i + 1}.`, M_L + 4, y - 8, 8, true, "0.12 0.28 0.48");
      for (const line of lines) {
        txt(c, line, M_L + 22, y - 8, 8, false, "0.12 0.16 0.22");
        y -= 10.5;
      }
      y -= 4.5;
    }
    return { widthPt: PAGE_W, heightPt: PAGE_H, streamText: c.join("\n") };
  });
}

export function buildDetailedBoqPages(input: ProjectInput, result: AFSSResult): PdfPageSpec[] {
  const boq = getSyncedPricedBoq(input, result);
  const pg = createPager();
  const cols: Col[] = [
    { label: "Code", w: 58 },
    { label: "Description", w: 222 },
    { label: "Qty", w: 46, r: true },
    { label: "Unit", w: 44 },
    { label: "Unit Price", w: 82, r: true },
    { label: "Amount", w: 88, r: true },
  ];
  if (!boq || boq.lines.length === 0) {
    txt(pg.c, "No priced BOQ data available in current calculation payload.", M_L + 6, pg.y - 16, 8.5, true);
    return finish(pg.done(), input, "BOQ-01 | DETAILED BOQ", "DETAILED BILL OF QUANTITIES & COST ESTIMATE");
  }
  const ccy = boq.currency;
  txt(
    pg.c,
    `Currency: ${ccy}   |   Basis: Heuristic unit prices (1 USD = ${boq.usdPerPhpRate.toFixed(2)} PHP)`,
    M_L + 4,
    pg.y - 8,
    7.2,
    true,
    "0.25 0.32 0.42",
  );
  pg.y = tblHead(pg.c, pg.y - 16, cols);
  pg.rows(
    cols,
    boq.lines.map((ln) => [
      ln.itemCode,
      `${ln.description}${ln.specification ? ` (${ln.specification})` : ""}`,
      ln.quantity.toFixed(1),
      ln.unit,
      fmtMoney(ccy, ln.unitPrice),
      fmtMoney(ccy, ln.amount),
    ]),
    13.5,
    15,
  );
  pg.need(92);
  pg.y -= 8;
  const totals: Array<[string, number, boolean]> = [
    ["Material Subtotal", boq.materialSubtotal, false],
    ["Labor & Mobilization", boq.laborMobilizationAmount, false],
    ["Overhead & Contingency", boq.overheadContingencyAmount, false],
    ["GRAND TOTAL", boq.grandTotal, true],
  ];
  for (const [label, amt, grand] of totals) {
    rFill(pg.c, M_R - 250, pg.y - 15, 250, 15, grand ? "0.08 0.19 0.34" : "0.94 0.96 0.98");
    rStroke(pg.c, M_R - 250, pg.y - 15, 250, 15, "0.72 0.77 0.84", 0.4);
    const fs = grand ? 8 : 7.4;
    const vStr = fmtMoney(ccy, amt);
    txt(pg.c, label, M_R - 242, pg.y - 10.5, fs, true, grand ? "1 1 1" : "0.14 0.20 0.28");
    txt(
      pg.c,
      vStr,
      M_R - vStr.length * fs * 0.5 - 6,
      pg.y - 10.5,
      fs,
      true,
      grand ? "1 1 1" : "0.10 0.16 0.24",
    );
    pg.y -= 15;
  }
  pg.y -= 8;
  for (const wLine of wrap(
    "HEURISTIC DISCLAIMER: Prices are planning-level estimates derived from default catalog rates or user overrides. Not a binding contractor bid; verify supplier quotes prior to procurement.",
    maxChars(CW - 8, 6.8),
  )) {
    txt(pg.c, wLine, M_L + 4, pg.y - 6, 6.8, false, "0.45 0.32 0.10");
    pg.y -= 9;
  }
  return finish(pg.done(), input, "BOQ-01 | DETAILED BOQ", "DETAILED BILL OF QUANTITIES & COST ESTIMATE");
}

export function buildEquipmentSchedulePages(input: ProjectInput, result: AFSSResult): PdfPageSpec[] {
  const rows = getSyncedEquipmentSchedule(input, result);
  const pg = createPager();
  const cols: Col[] = [
    { label: "Code", w: 54 },
    { label: "Category", w: 78 },
    { label: "Description / Spec", w: 204 },
    { label: "Qty", w: 40, r: true },
    { label: "Unit", w: 40 },
    { label: "Remarks", w: 124 },
  ];
  pg.y = tblHead(pg.c, TOP, cols);
  if (rows.length === 0)
    txt(pg.c, "No equipment schedule entries present in calculation payload.", M_L + 6, pg.y - 16, 8.5, true);
  else
    pg.rows(
      cols,
      rows.map((r) => [
        r.itemCode,
        r.category,
        `${r.description}${r.specification ? ` - ${r.specification}` : ""}`,
        r.quantity.toFixed(0),
        r.unit,
        r.remarks,
      ]),
      13.5,
      15,
    );
  return finish(pg.done(), input, "EQ-01 | EQUIPMENT", "FIRE PROTECTION EQUIPMENT SCHEDULE");
}

export function buildMaterialTakeoffPages(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: UnitSys,
): PdfPageSpec[] {
  const boq = result.payload?.boqSummary;
  const hs = result.payload?.hangerSeismicSchedule;
  const pg = createPager();
  const fmtL = (ft: number) => (unitSystem === "SI" ? `${ftToM(ft).toFixed(1)} m` : `${ft.toFixed(1)} ft`);
  const fmtW = (lb: number) =>
    unitSystem === "SI" ? `${(lb * LB_TO_KG).toFixed(0)} kg` : `${lb.toFixed(0)} lb`;
  const fmtF = (lb: number) =>
    unitSystem === "SI" ? `${(lb * LB_TO_KN).toFixed(2)} kN` : `${lb.toFixed(0)} lb`;
  if (!boq && !hs) {
    txt(
      pg.c,
      "No material takeoff data available in current calculation payload.",
      M_L + 6,
      pg.y - 16,
      8.5,
      true,
    );
    return finish(pg.done(), input, "MTO-01 | TAKEOFF", "MATERIAL TAKEOFF & SEISMIC SUPPORT SCHEDULE");
  }
  if (boq) {
    const sCols: Col[] = [
      { label: "K-Factor", w: 90 },
      { label: "Orientation", w: 170 },
      { label: "Temp Rating", w: 160 },
      { label: "Count", w: 120, r: true },
    ];
    pg.y = tblHead(
      pg.c,
      secTitle(pg.c, pg.y, `SPRINKLER HEADS (TOTAL: ${boq.totalSprinklerHeads})`),
      sCols,
      14,
    );
    pg.rows(
      sCols,
      boq.sprinklerLines.map((s) => [
        `K-${s.kFactor}`,
        s.orientation,
        `${s.temperatureRatingF} deg F`,
        String(s.count),
      ]),
      13,
    );
    pg.y -= 8;
    pg.need(40);
    const pCols: Col[] = [
      { label: "Material", w: 220 },
      { label: "Nominal Size", w: 120 },
      { label: "Total Length", w: 110, r: true },
      { label: "Cost Index", w: 90, r: true },
    ];
    pg.y = tblHead(
      pg.c,
      secTitle(pg.c, pg.y, `PIPES (TOTAL LENGTH: ${fmtL(boq.totalPipeLengthFt)})`),
      pCols,
      14,
    );
    pg.rows(
      pCols,
      boq.pipeLines.map((p) => [
        p.materialId,
        `${p.nominalIn} in`,
        fmtL(p.totalLengthFt),
        p.estimatedCostIndex.toFixed(1),
      ]),
      13,
    );
    pg.y -= 8;
    pg.need(40);
    const fCols: Col[] = [
      { label: "Group", w: 90 },
      { label: "Item / Type", w: 250 },
      { label: "Size / Kind", w: 120 },
      { label: "Count", w: 80, r: true },
    ];
    pg.y = tblHead(pg.c, secTitle(pg.c, pg.y, "FITTINGS, REDUCERS & VALVES"), fCols, 14);
    pg.rows(
      fCols,
      [
        ...boq.fittingLines.map((f) => ["FITTING", f.type, `${f.nominalIn} in`, String(f.count)]),
        ...boq.reducerLines.map((r) => ["REDUCER", r.label, r.kind, String(r.count)]),
        ...boq.valveLines.map((v) => ["VALVE", v.label, `${v.nominalIn} in`, String(v.count)]),
      ],
      13,
    );
    pg.y -= 8;
  }
  if (hs) {
    pg.need(50);
    const hCols: Col[] = [
      { label: "Size", w: 54 },
      { label: "Material", w: 130 },
      { label: "Length", w: 72, r: true },
      { label: "Max Spc", w: 64, r: true },
      { label: "Hangers", w: 54, r: true },
      { label: "Water-Filled Wt", w: 84, r: true },
      { label: "Seismic Load", w: 82, r: true },
    ];
    pg.y = tblHead(
      pg.c,
      secTitle(
        pg.c,
        pg.y,
        `HANGERS & SEISMIC (Cp=${hs.seismicFactorCp.toFixed(2)} | Hangers=${hs.totalHangers} | Wt=${fmtW(hs.totalWaterFilledWeightLb)} | Lat=${fmtF(hs.totalSeismicLateralLoadLb)})`,
      ),
      hCols,
      14,
    );
    pg.rows(
      hCols,
      hs.lines.map((l) => [
        `${l.nominalIn} in`,
        l.materialId,
        fmtL(l.totalLengthFt),
        fmtL(l.maxHangerSpacingFt),
        String(l.hangerCount),
        fmtW(l.totalWeightLb),
        fmtF(l.seismicLateralLoadLb),
      ]),
      13,
    );
    txt(pg.c, `Citation: ${hs.citation}`, M_L + 4, pg.y - 10, 6.5, false, "0.35 0.42 0.50");
    pg.y -= 18;
  }
  const extras = getSyncedTakeoffExtras(input, result);
  if (extras.length > 0) {
    pg.need(48);
    const eCols: Col[] = [
      { label: "Code", w: 74 },
      { label: "Auxiliary Equipment", w: 190 },
      { label: "Specification / Detail", w: 190 },
      { label: "Qty", w: 44, r: true },
      { label: "Unit", w: 42 },
    ];
    pg.y = tblHead(
      pg.c,
      secTitle(pg.c, pg.y, "AUXILIARY FIRE PROTECTION EQUIPMENT (CANVAS SYNC)"),
      eCols,
      14,
    );
    pg.rows(
      eCols,
      extras.map((ex) => [ex.code, ex.label, ex.detail, String(ex.count), ex.unit]),
      13,
    );
  }
  return finish(pg.done(), input, "MTO-01 | TAKEOFF", "MATERIAL TAKEOFF & SEISMIC SUPPORT SCHEDULE");
}

export function buildProgramOfWorksPages(input: ProjectInput, result: AFSSResult): PdfPageSpec[] {
  const pow = result.payload?.programOfWorks;
  const pg = createPager();
  if (!pow || pow.phases.length === 0) {
    txt(
      pg.c,
      "No Program of Works schedule available in calculation payload.",
      M_L + 6,
      pg.y - 16,
      8.5,
      true,
    );
    return finish(pg.done(), input, "POW-01 | SCHEDULE", "PROGRAM OF WORKS & GANTT SCHEDULE");
  }
  txt(
    pg.c,
    `Start Date: ${pow.startDateIso || "TBD"}   |   Total Duration: ${pow.totalDurationDays} calendar days   |   Phases: ${pow.phases.length}`,
    M_L + 4,
    pg.y - 9,
    8,
    true,
    "0.10 0.24 0.42",
  );
  pg.y -= 20;
  const cols: Col[] = [
    { label: "Phase", w: 158 },
    { label: "Start", w: 34, r: true },
    { label: "End", w: 34, r: true },
    { label: "Days", w: 34, r: true },
    { label: "Wt %", w: 36, r: true },
    { label: "Gantt Timeline (Days)", w: 244 },
  ];
  const barX0 = M_L + 302;
  const barMaxW = 232;
  const totalDays = Math.max(1, pow.totalDurationDays);
  const drawHead = () => {
    pg.y = tblHead(pg.c, pg.y, cols, 16);
    for (const f of [0, 0.25, 0.5, 0.75, 1])
      txt(
        pg.c,
        `D${Math.round(f * totalDays)}`,
        barX0 + f * barMaxW - 6,
        pg.y - 9,
        5.8,
        false,
        "0.38 0.44 0.52",
      );
    pg.y -= 12;
  };
  drawHead();
  pow.phases.forEach((ph, i) => {
    pg.need(18, drawHead);
    const rh = 17;
    if (i % 2 === 1) rFill(pg.c, M_L, pg.y - rh, CW, rh, "0.96 0.97 0.99");
    rStroke(pg.c, M_L, pg.y - rh, CW, rh, "0.84 0.88 0.92", 0.3);
    cellTxt(pg.c, `${i + 1}. ${ph.title}`, M_L, pg.y - 11.5, cols[0]);
    cellTxt(pg.c, String(ph.startDay), M_L + 158, pg.y - 11.5, cols[1]);
    cellTxt(pg.c, String(ph.endDay), M_L + 192, pg.y - 11.5, cols[2]);
    cellTxt(pg.c, String(ph.durationDays), M_L + 226, pg.y - 11.5, cols[3]);
    cellTxt(pg.c, `${ph.weightPct.toFixed(0)}%`, M_L + 260, pg.y - 11.5, cols[4]);
    rFill(pg.c, barX0, pg.y - 12.5, barMaxW, 8, "0.90 0.93 0.96");
    for (const f of [0.25, 0.5, 0.75])
      pg.c.push(
        `0.4 w 0.80 0.84 0.89 RG ${(barX0 + f * barMaxW).toFixed(1)} ${(pg.y - rh).toFixed(1)} m ${(barX0 + f * barMaxW).toFixed(1)} ${pg.y.toFixed(1)} l S`,
      );
    const bx = barX0 + (ph.startDay / totalDays) * barMaxW;
    const bw = Math.max(3, (ph.durationDays / totalDays) * barMaxW);
    rFill(
      pg.c,
      bx,
      pg.y - 12.5,
      Math.min(bw, barX0 + barMaxW - bx),
      8,
      i % 2 === 0 ? "0.10 0.38 0.68" : "0.14 0.52 0.58",
    );
    pg.y -= rh;
  });
  pg.y -= 10;
  for (const line of wrap(`Basis: ${pow.basisNote}`, maxChars(CW - 8, 6.8))) {
    txt(pg.c, line, M_L + 4, pg.y - 6, 6.8, false, "0.35 0.42 0.50");
    pg.y -= 9;
  }
  return finish(pg.done(), input, "POW-01 | SCHEDULE", "PROGRAM OF WORKS & GANTT SCHEDULE");
}

export function buildHydraulicCalcSheetPages(
  input: ProjectInput,
  result: AFSSResult,
  unitSystem: UnitSys,
): PdfPageSpec[] {
  const payload = result.payload;
  const pg = createPager();
  rFill(pg.c, M_L, pg.y - 16, CW, 16, result.status === "OK" ? "0.10 0.42 0.28" : "0.68 0.36 0.08");
  txt(pg.c, result.positioningBanner, M_L + 8, pg.y - 11, 7.6, true, "1 1 1");
  pg.y -= 24;
  if (!payload) {
    txt(pg.c, `Calculation blocked or incomplete (Status: ${result.status}).`, M_L + 6, pg.y - 10, 9, true);
    return finish(pg.done(), input, "HYD-01 | CALCULATION", "HYDRAULIC CALCULATION SUMMARY SHEET");
  }
  const mfe = payload.multiFloorEnvelope;
  if (mfe?.governingZoneKey) {
    rFill(pg.c, M_L, pg.y - 26, CW, 26, "0.93 0.96 1.0");
    rStroke(pg.c, M_L, pg.y - 26, CW, 26, "0.45 0.62 0.82", 0.6);
    txt(
      pg.c,
      `GOVERNING ZONE: ${mfe.governingZoneKey} (${mfe.governingHazardClass ?? "N/A"})`,
      M_L + 8,
      pg.y - 10,
      7.4,
      true,
      "0.08 0.22 0.42",
    );
    txt(
      pg.c,
      mfe.governingReason.slice(0, maxChars(CW - 16, 6.8)),
      M_L + 8,
      pg.y - 20.5,
      6.8,
      false,
      "0.20 0.28 0.38",
    );
    pg.y -= 34;
  }
  const fV = (v: number, cat: UnitCat) => formatValueForDisplay(v, cat, unitSystem);
  const kpis: Array<[string, string, string]> = [
    [
      "SPRINKLER DEMAND",
      fV(payload.demand.sprinklerFlowGpm, "FLOW_GPM"),
      `${payload.remoteArea.totalOperatingHeadsN} heads @ ${fV(payload.remoteArea.remoteHeadPressurePsi, "PRESSURE_PSI")}`,
    ],
    [
      "PUMP DEMAND",
      fV(payload.demand.pumpDemandFlowGpm, "FLOW_GPM"),
      `Req. P: ${fV(payload.demand.systemDemandPressurePsi, "PRESSURE_PSI")}`,
    ],
    [
      "RATED FIRE PUMP",
      fV(payload.equipment.ratedFlowGpm, "FLOW_GPM"),
      `Net: ${fV(payload.equipment.ratedNetPressurePsi, "PRESSURE_PSI")} (Churn ${fV(payload.equipment.churnNetPressurePsi, "PRESSURE_PSI")})`,
    ],
    [
      "CISTERN VOLUME",
      fV(payload.equipment.tankEffectiveVolumeGal, "VOLUME_GAL"),
      `Duration: ${payload.demand.durationMinutes} min`,
    ],
  ];
  const kw = CW / 4 - 4;
  kpis.forEach(([lbl, big, sub], i) => {
    const kx = M_L + i * (kw + 5.3);
    rFill(pg.c, kx, pg.y - 38, kw, 38, "0.97 0.98 0.99");
    rStroke(pg.c, kx, pg.y - 38, kw, 38, "0.74 0.79 0.86", 0.5);
    txt(pg.c, lbl, kx + 6, pg.y - 10, 6.2, true, "0.35 0.42 0.52");
    txt(pg.c, big, kx + 6, pg.y - 23, 9.5, true, "0.08 0.20 0.36");
    txt(pg.c, sub.slice(0, maxChars(kw - 8, 6)), kx + 6, pg.y - 33, 6, false, "0.30 0.36 0.44");
  });
  pg.y -= 48;
  pg.y = secTitle(pg.c, pg.y, "ACTIVE ASSUMPTIONS & CODE CITATIONS");
  for (const a of result.assumptions.slice(0, 6)) {
    pg.need(10);
    txt(
      pg.c,
      `[${a.kind}] ${a.label}: ${formatValueForDisplay(a.rawValueUS, a.unitCategory, unitSystem, a.textValue)} (${a.citationOrReason})`.slice(
        0,
        maxChars(CW - 8, 6.5),
      ),
      M_L + 4,
      pg.y - 6,
      6.5,
      false,
      "0.18 0.24 0.32",
    );
    pg.y -= 9;
  }
  for (const ci of result.citationsUsed.slice(0, 5)) {
    pg.need(10);
    txt(
      pg.c,
      `- ${ci.standard} ${ci.clause}: ${ci.description}`.slice(0, maxChars(CW - 8, 6.4)),
      M_L + 4,
      pg.y - 6,
      6.4,
      false,
      "0.28 0.35 0.44",
    );
    pg.y -= 9;
  }
  pg.y -= 6;
  pg.need(42);
  const cols: Col[] = [
    { label: "#", w: 22, r: true },
    { label: "Edge", w: 58 },
    { label: "Group", w: 56 },
    { label: "Nom", w: 32 },
    { label: "Flow", w: 56, r: true },
    { label: "Len", w: 46, r: true },
    { label: "dPf", w: 48, r: true },
    { label: "dPe", w: 46, r: true },
    { label: "Vel", w: 50, r: true },
    { label: "P_up", w: 63, r: true },
    { label: "P_dn", w: 63, r: true },
  ];
  pg.y = tblHead(
    pg.c,
    secTitle(pg.c, pg.y, `HYDRAULIC CALCULATION STEPS (${payload.hydraulicSteps.length} SEGMENTS)`),
    cols,
    14,
  );
  pg.rows(
    cols,
    payload.hydraulicSteps.map((st) => [
      String(st.stepIndex),
      st.edgeId,
      st.group,
      `${st.nominalIn}"`,
      fV(st.cumulativeFlowGpm, "FLOW_GPM"),
      fV(st.totalLengthFt, "LENGTH_FT"),
      fV(st.segmentFrictionLossPsi, "PRESSURE_PSI"),
      fV(st.elevationLossPsi, "PRESSURE_PSI"),
      fV(st.velocityFtPerSec, "VELOCITY_FPS"),
      fV(st.upstreamTotalPressurePsi, "PRESSURE_PSI"),
      fV(st.downstreamTotalPressurePsi, "PRESSURE_PSI"),
    ]),
    12.5,
  );
  pg.need(68);
  pg.y -= 14;
  rFill(pg.c, M_L, pg.y - 50, CW, 50, "0.97 0.98 0.99");
  rStroke(pg.c, M_L, pg.y - 50, CW, 50, "0.55 0.62 0.72", 0.6);
  txt(
    pg.c,
    "PROFESSIONAL MECHANICAL ENGINEER ATTESTATION (RA 9514 / BFP)",
    M_L + 10,
    pg.y - 12,
    7.2,
    true,
    "0.10 0.22 0.38",
  );
  hLine(pg.c, M_L + 12, M_L + 220, pg.y - 34);
  hLine(pg.c, M_L + 250, M_L + 410, pg.y - 34);
  txt(
    pg.c,
    `Prepared by: ${input.projectMeta.preparedByPme || "______________________"}`,
    M_L + 12,
    pg.y - 43,
    6.8,
  );
  txt(pg.c, `PRC Lic. No.: ${input.projectMeta.prcLicenseNo || "_____________"}`, M_L + 250, pg.y - 43, 6.8);
  txt(
    pg.c,
    `Date: ${input.permitSubmittal?.pmeAttestationDateIso ?? "____________"}`,
    M_L + 430,
    pg.y - 43,
    6.8,
  );
  txt(
    pg.c,
    `Engine v${result.engineVersion} | Hash: ${result.inputHash.slice(0, 12)}`,
    M_R - 135,
    pg.y - 12,
    6.1,
    false,
    "0.42 0.48 0.56",
  );
  return finish(pg.done(), input, "HYD-01 | CALCULATION", "HYDRAULIC CALCULATION SUMMARY SHEET");
}
