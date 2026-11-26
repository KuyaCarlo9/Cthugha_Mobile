import { ftToM } from "../engine/units";
import type { AFSSResult, ProjectInput } from "../schema/afss.schema";

const LB_TO_KG = 0.45359237;
const FT_TO_M = 0.3048;

function kgPerMFromLbPerFt(lbPerFt: number): number {
  return (lbPerFt * LB_TO_KG) / FT_TO_M;
}

function escapeCsvCell(raw: string | number): string {
  const str = String(raw);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function escapeXml(raw: string | number): string {
  return String(raw)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function sanitizeSlug(title: string): string {
  const clean = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return clean || "cthugha-afss";
}

function triggerBrowserDownload(content: string, mimeType: string, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") {
    return;
  }
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1000);
}

/**
 * Builds an RFC-4180 compliant CSV Material Take-Off / BOQ schedule (GM-46).
 */
export function buildBoqCsv(input: ProjectInput, result: AFSSResult): string {
  const boq = result.payload?.boqSummary;
  const rows: Array<Array<string | number>> = [
    [
      "Category",
      "Item / Description",
      "Material / Orientation",
      "Size / K-Factor",
      "Quantity",
      "Unit",
      "Cost Index",
    ],
  ];

  if (!boq) {
    return rows.map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
  }

  for (const s of boq.sprinklerLines) {
    rows.push([
      "SPRINKLER_HEAD",
      `Sprinkler Head (${s.temperatureRatingF}F)`,
      s.orientation,
      `K-${s.kFactor}`,
      s.count,
      "ea",
      "0.00",
    ]);
  }
  for (const p of boq.pipeLines) {
    rows.push([
      "PIPE",
      `Fire Protection Pipe (${p.nominalIn} in)`,
      p.materialId,
      `${p.nominalIn} in`,
      Number(p.totalLengthFt.toFixed(2)),
      "ft",
      Number(p.estimatedCostIndex.toFixed(2)),
    ]);
  }
  for (const f of boq.fittingLines) {
    rows.push(["FITTING", f.type, "Catalog Fitting", `${f.nominalIn} in`, f.count, "ea", "0.00"]);
  }
  for (const r of boq.reducerLines) {
    rows.push(["REDUCER", r.label, r.kind, "Transition", r.count, "ea", "0.00"]);
  }
  for (const v of boq.valveLines) {
    rows.push(["VALVE", v.label, v.valveId, `${v.nominalIn} in`, v.count, "ea", "0.00"]);
  }

  rows.push([
    "SUMMARY",
    `${input.projectMeta.title} (${result.positioningBanner})`,
    `${boq.totalSprinklerHeads} heads`,
    "TOTAL",
    Number(boq.totalPipeLengthFt.toFixed(2)),
    "ft",
    Number(boq.totalEstimatedCostIndex.toFixed(2)),
  ]);

  return rows.map((r) => r.map(escapeCsvCell).join(",")).join("\r\n");
}

/**
 * Builds a zero-dependency Excel SpreadsheetML (.xml / .xls) multi-sheet workbook
 * containing BOQ Summary and Hanger/Seismic Load Schedule (GM-46).
 */
export function buildBoqSpreadsheetXml(input: ProjectInput, result: AFSSResult): string {
  const boq = result.payload?.boqSummary;
  const hangers = result.payload?.hangerSeismicSchedule;

  const boqRows: Array<Array<string | number>> = [
    ["Category", "Description", "Spec / Material", "Size / K-Factor", "Qty", "Unit", "Cost Index"],
  ];
  if (boq) {
    for (const s of boq.sprinklerLines) {
      boqRows.push([
        "SPRINKLER_HEAD",
        `Sprinkler Head (${s.temperatureRatingF}F)`,
        s.orientation,
        `K-${s.kFactor}`,
        s.count,
        "ea",
        0,
      ]);
    }
    for (const p of boq.pipeLines) {
      boqRows.push([
        "PIPE",
        `Pipe (${p.nominalIn} in)`,
        p.materialId,
        `${p.nominalIn} in`,
        Number(p.totalLengthFt.toFixed(2)),
        "ft",
        Number(p.estimatedCostIndex.toFixed(2)),
      ]);
    }
    for (const f of boq.fittingLines) {
      boqRows.push(["FITTING", f.type, "NFPA 13", `${f.nominalIn} in`, f.count, "ea", 0]);
    }
    for (const r of boq.reducerLines) {
      boqRows.push(["REDUCER", r.label, r.kind, "Reducer", r.count, "ea", 0]);
    }
    for (const v of boq.valveLines) {
      boqRows.push(["VALVE", v.label, v.valveId, `${v.nominalIn} in`, v.count, "ea", 0]);
    }
  }

  const hangerRows: Array<Array<string | number>> = [
    [
      "Nominal (in)",
      "Material",
      "Length (ft)",
      "Length (m)",
      "Max Spacing (ft)",
      "Hangers",
      "Wt (lb/ft)",
      "Wt (kg/m)",
      "Total Water-Filled Wt (lb)",
      "Seismic Lateral Fpw (lb)",
    ],
  ];
  if (hangers) {
    for (const line of hangers.lines) {
      hangerRows.push([
        line.nominalIn,
        line.materialId,
        Number(line.totalLengthFt.toFixed(2)),
        Number(ftToM(line.totalLengthFt).toFixed(2)),
        Number(line.maxHangerSpacingFt.toFixed(1)),
        line.hangerCount,
        Number(line.waterFilledWeightLbPerFt.toFixed(2)),
        Number(kgPerMFromLbPerFt(line.waterFilledWeightLbPerFt).toFixed(2)),
        Number(line.totalWeightLb.toFixed(1)),
        Number(line.seismicLateralLoadLb.toFixed(1)),
      ]);
    }
  }

  const renderRowsXml = (rows: Array<Array<string | number>>) =>
    rows
      .map(
        (row) =>
          `<Row>${row
            .map((cell) => {
              const type = typeof cell === "number" && Number.isFinite(cell) ? "Number" : "String";
              return `<Cell><Data ss:Type="${type}">${escapeXml(cell)}</Data></Cell>`;
            })
            .join("")}</Row>`,
      )
      .join("\n");

  return [
    '<?xml version="1.0"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    `<Worksheet ss:Name="BOQ_Schedule"><Table><Row><Cell><Data ss:Type="String">${escapeXml(
      input.projectMeta.title,
    )}</Data></Cell></Row>${renderRowsXml(boqRows)}</Table></Worksheet>`,
    `<Worksheet ss:Name="Hanger_Seismic_NFPA13"><Table>${renderRowsXml(hangerRows)}</Table></Worksheet>`,
    "</Workbook>",
  ].join("\n");
}

/**
 * Builds structured JSON payload for structural / BIM NFPA 13 Ch. 17-18 Hanger & Seismic hook export (GM-46).
 */
export function buildHangerSeismicJson(input: ProjectInput, result: AFSSResult): string {
  return JSON.stringify(
    {
      schemaVersion: result.schemaVersion,
      projectTitle: input.projectMeta.title,
      positioningBanner: result.positioningBanner,
      inputHash: result.inputHash,
      hangerSeismicSchedule: result.payload?.hangerSeismicSchedule ?? null,
    },
    null,
    2,
  );
}

export function downloadBoqCsvFile(input: ProjectInput, result: AFSSResult): void {
  const csv = buildBoqCsv(input, result);
  triggerBrowserDownload(csv, "text/csv;charset=utf-8", `${sanitizeSlug(input.projectMeta.title)}-boq.csv`);
}

export function downloadBoqSpreadsheetFile(input: ProjectInput, result: AFSSResult): void {
  const xml = buildBoqSpreadsheetXml(input, result);
  triggerBrowserDownload(
    xml,
    "application/vnd.ms-excel;charset=utf-8",
    `${sanitizeSlug(input.projectMeta.title)}-boq.xls`,
  );
}

export function downloadHangerSeismicJsonFile(input: ProjectInput, result: AFSSResult): void {
  const json = buildHangerSeismicJson(input, result);
  triggerBrowserDownload(
    json,
    "application/json;charset=utf-8",
    `${sanitizeSlug(input.projectMeta.title)}-hangers-seismic.json`,
  );
}
