import type { AFSSResult, ProjectInput } from "../schema/afss.schema";
import { buildFloorBlueprintPages } from "./blueprintPdfVector";
import { encodeWinAnsiBytes } from "./PdfReportDocument";
import {
  buildDetailedBoqPages,
  buildEquipmentSchedulePages,
  buildGeneralNotesPages,
  buildHydraulicCalcSheetPages,
  buildMaterialTakeoffPages,
  buildProgramOfWorksPages,
} from "./submittalSheetsPdf";

export type DeliverableSheetKey =
  | "BLUEPRINT"
  | "GENERAL_NOTES"
  | "DETAILED_BOQ"
  | "EQUIPMENT_SCHEDULE"
  | "MATERIAL_TAKEOFF"
  | "PROGRAM_OF_WORKS"
  | "HYDRAULIC_CALC";

export type ProgressCallback = (pct: number, label: string) => void;

export interface PdfPageInput {
  widthPt: number;
  heightPt: number;
  streamText: string;
}

export interface AssemblePdfOptions {
  isDraftOverride?: boolean;
  footerLeft?: string;
}

export interface SubmittalExportParams {
  input: ProjectInput;
  result: AFSSResult;
  unitSystem: "SI" | "US";
  isDraftOverride?: boolean;
  onProgress?: ProgressCallback;
}

const DRAFT_OVERLAY_TEXT = "DRAFT - UNRESOLVED CODE WARNINGS";
const SHEET_META: Record<DeliverableSheetKey, { slug: string; label: string }> = {
  BLUEPRINT: { slug: "floor-plan-blueprint", label: "Drawing floor plans..." },
  GENERAL_NOTES: { slug: "general-notes", label: "Building General Notes (Pages 1-2)..." },
  DETAILED_BOQ: { slug: "detailed-boq", label: "Building Detailed BOQ..." },
  EQUIPMENT_SCHEDULE: { slug: "equipment-schedule", label: "Building Equipment Schedule..." },
  MATERIAL_TAKEOFF: { slug: "material-takeoff", label: "Building Material Takeoff..." },
  PROGRAM_OF_WORKS: { slug: "program-of-works", label: "Building Program of Works..." },
  HYDRAULIC_CALC: { slug: "hydraulic-calc-sheet", label: "Compiling Hydraulic Calculation Sheet..." },
};

const NON_WINANSI_MAP: Array<[RegExp, string]> = [
  [/\u20B1/g, "PHP "],
  [/\u00B2/g, "^2"],
  [/\u00B3/g, "^3"],
  [/\u2192/g, "->"],
  [/\u2190/g, "<-"],
  [/\u2265/g, ">="],
  [/\u2264/g, "<="],
  [/[\u2013\u2014]/g, "-"],
  [/\u00B1/g, "+/-"],
  [/\u00D7/g, "x"],
  [/\u00B0/g, " deg"],
  [/\u2026/g, "..."],
  [/[\u201C\u201D]/g, '"'],
  [/[\u2018\u2019]/g, "'"],
  [/\u00A0/g, " "],
];

function sanitizeForWinAnsi(raw: string): string {
  let out = raw;
  for (const [pattern, replacement] of NON_WINANSI_MAP) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

function escapePdfLiteral(raw: string): string {
  return sanitizeForWinAnsi(raw)
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)");
}

function buildDraftOverlayOps(widthPt: number, heightPt: number): string {
  const bannerH = 15;
  const bannerY = heightPt - bannerH - 2;
  const bannerFs = 7.8;
  const bannerTextX = Math.max(12, (widthPt - DRAFT_OVERLAY_TEXT.length * bannerFs * 0.54) / 2);

  // Diagonal angle scaled to fit both portrait (612x792) and landscape (792x612)
  const diagAngleRad = Math.atan2(heightPt * 0.42, widthPt * 0.72);
  const cosA = Math.cos(diagAngleRad);
  const sinA = Math.sin(diagAngleRad);
  const diagFs = Math.min(widthPt, heightPt) < 650 ? 22 : 25;
  const approxDiagW = DRAFT_OVERLAY_TEXT.length * diagFs * 0.56;
  const startX = widthPt / 2 - (approxDiagW / 2) * cosA;
  const startY = heightPt / 2 - (approxDiagW / 2) * sinA;
  const escaped = escapePdfLiteral(DRAFT_OVERLAY_TEXT);

  return [
    "q",
    `0.76 0.11 0.11 rg 20 ${bannerY.toFixed(2)} ${(widthPt - 40).toFixed(2)} ${bannerH.toFixed(2)} re f`,
    `0.52 0.05 0.05 RG 0.7 w 20 ${bannerY.toFixed(2)} ${(widthPt - 40).toFixed(2)} ${bannerH.toFixed(2)} re S`,
    `BT /F2 ${bannerFs.toFixed(1)} Tf 1 1 1 rg 1 0 0 1 ${bannerTextX.toFixed(2)} ${(bannerY + 4.5).toFixed(2)} Tm (${escaped}) Tj ET`,
    "Q",
    "q",
    // Stroke-only hollow diagonal watermark keeps underlying tables/drawings legible
    `BT /F2 ${diagFs.toFixed(1)} Tf 1 Tr 0.55 w 0.84 0.24 0.24 RG`,
    `${cosA.toFixed(4)} ${sinA.toFixed(4)} ${(-sinA).toFixed(4)} ${cosA.toFixed(4)} ${startX.toFixed(2)} ${startY.toFixed(2)} Tm (${escaped}) Tj ET`,
    "Q",
  ].join("\n");
}

function buildFooterOps(
  widthPt: number,
  pageNumber: number,
  totalPages: number,
  footerLeft?: string,
): string {
  const fs = 6.8;
  const y = 9.5;
  const rightLabel = `Page ${pageNumber} of ${totalPages}`;
  const rightX = Math.max(26, widthPt - 26 - rightLabel.length * fs * 0.52);
  const ops = ["q", "0.35 0.40 0.48 rg"];

  if (footerLeft && footerLeft.trim().length > 0) {
    const maxChars = Math.max(24, Math.floor((rightX - 42) / (fs * 0.52)));
    const trimmed = footerLeft.trim();
    const clipped = trimmed.length <= maxChars ? trimmed : `${trimmed.slice(0, maxChars - 3)}...`;
    ops.push(
      `BT /F1 ${fs.toFixed(1)} Tf 1 0 0 1 26.00 ${y.toFixed(2)} Tm (${escapePdfLiteral(clipped)}) Tj ET`,
    );
  }
  ops.push(
    `BT /F2 ${fs.toFixed(1)} Tf 1 0 0 1 ${rightX.toFixed(2)} ${y.toFixed(2)} Tm (${escapePdfLiteral(rightLabel)}) Tj ET`,
    "Q",
  );
  return ops.join("\n");
}

function decoratePageStream(
  page: PdfPageInput,
  pageNumber: number,
  totalPages: number,
  opts?: AssemblePdfOptions,
): string {
  const segments = ["q", sanitizeForWinAnsi(page.streamText).trimEnd(), "Q"];
  if (opts?.isDraftOverride === true) {
    segments.push(buildDraftOverlayOps(page.widthPt, page.heightPt));
  }
  segments.push(buildFooterOps(page.widthPt, pageNumber, totalPages, opts?.footerLeft));
  return `${segments.join("\n")}\n`;
}

/**
 * Assembles heterogeneous portrait/landscape vector page streams into an uncompressed
 * PDF 1.4 binary using WinAnsi Type1 Helvetica/Helvetica-Bold fonts with exact xref offsets.
 */
export function assemblePdf14Bytes(pages: PdfPageInput[], opts?: AssemblePdfOptions): Uint8Array {
  const effectivePages: PdfPageInput[] =
    pages.length > 0
      ? pages
      : [
          {
            widthPt: 612,
            heightPt: 792,
            streamText:
              "BT /F2 10 Tf 0.2 0.25 0.32 rg 1 0 0 1 36 720 Tm (No deliverable pages generated.) Tj ET",
          },
        ];

  const pageCount = effectivePages.length;
  const pageObjIds = effectivePages.map((_, i) => 5 + i * 2);
  const chunks: Uint8Array[] = [];
  const offsets: number[] = [0];
  let byteOffset = 0;

  const pushBytes = (bytes: Uint8Array) => {
    chunks.push(bytes);
    byteOffset += bytes.length;
  };
  const pushAscii = (text: string) => pushBytes(encodeWinAnsiBytes(text));
  const writeObject = (id: number, body: string) => {
    offsets[id] = byteOffset;
    pushAscii(`${id} 0 obj\n${body}\nendobj\n`);
  };

  pushAscii("%PDF-1.4\n");
  writeObject(1, "<< /Type /Catalog /Pages 2 0 R >>");
  writeObject(
    2,
    `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pageCount} >>`,
  );
  writeObject(3, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  writeObject(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");

  for (let i = 0; i < pageCount; i++) {
    const page = effectivePages[i];
    const pageId = 5 + i * 2;
    const contentId = pageId + 1;
    const streamBytes = encodeWinAnsiBytes(decoratePageStream(page, i + 1, pageCount, opts));
    const w = Number.isFinite(page.widthPt) && page.widthPt > 0 ? page.widthPt.toFixed(2) : "612.00";
    const h = Number.isFinite(page.heightPt) && page.heightPt > 0 ? page.heightPt.toFixed(2) : "792.00";

    writeObject(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
    );
    offsets[contentId] = byteOffset;
    pushAscii(`${contentId} 0 obj\n<< /Length ${streamBytes.length} >>\nstream\n`);
    pushBytes(streamBytes);
    pushAscii("endstream\nendobj\n");
  }

  const totalObjects = 4 + pageCount * 2 + 1;
  const xrefOffset = byteOffset;
  pushAscii(`xref\n0 ${totalObjects}\n0000000000 65535 f \n`);
  for (let id = 1; id < totalObjects; id++) {
    pushAscii(`${String(offsets[id] ?? 0).padStart(10, "0")} 00000 n \n`);
  }
  pushAscii(`trailer\n<< /Size ${totalObjects} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const output = new Uint8Array(byteOffset);
  let cursor = 0;
  for (const chunk of chunks) {
    output.set(chunk, cursor);
    cursor += chunk.length;
  }
  return output;
}

const yieldToUi = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));
const buildFooterLeft = (input: ProjectInput, result: AFSSResult, unitSystem: "SI" | "US") =>
  `${input.projectMeta.title} | ${unitSystem} Units | Engine v${result.engineVersion} | Hash ${result.inputHash.slice(0, 12)}`;

/** Builds the complete 7-deliverable AFSS submittal package PDF 1.4 in 6 yielded stages. */
export async function buildCombinedSubmittalPackagePdfBytes(
  params: SubmittalExportParams,
): Promise<Uint8Array> {
  const { input, result, unitSystem, isDraftOverride, onProgress } = params;
  const pages: PdfPageInput[] = [];

  onProgress?.(15, "Drawing floor plans...");
  pages.push(...buildFloorBlueprintPages(input, result, unitSystem));
  await yieldToUi();

  onProgress?.(35, "Building General Notes (Pages 1-2)...");
  pages.push(...buildGeneralNotesPages(input));
  await yieldToUi();

  onProgress?.(55, "Building BOQ, Equipment & Takeoff...");
  pages.push(
    ...buildDetailedBoqPages(input, result),
    ...buildEquipmentSchedulePages(input, result),
    ...buildMaterialTakeoffPages(input, result, unitSystem),
  );
  await yieldToUi();

  onProgress?.(75, "Building Program of Works...");
  pages.push(...buildProgramOfWorksPages(input, result));
  await yieldToUi();

  onProgress?.(90, "Compiling Hydraulic Calculation Sheet...");
  pages.push(...buildHydraulicCalcSheetPages(input, result, unitSystem));
  await yieldToUi();

  onProgress?.(100, "Finalizing PDF package...");
  return assemblePdf14Bytes(pages, {
    isDraftOverride,
    footerLeft: buildFooterLeft(input, result, unitSystem),
  });
}

function buildDeliverablePages(sheetKey: DeliverableSheetKey, params: SubmittalExportParams): PdfPageInput[] {
  const { input, result, unitSystem } = params;
  switch (sheetKey) {
    case "BLUEPRINT":
      return buildFloorBlueprintPages(input, result, unitSystem);
    case "GENERAL_NOTES":
      return buildGeneralNotesPages(input);
    case "DETAILED_BOQ":
      return buildDetailedBoqPages(input, result);
    case "EQUIPMENT_SCHEDULE":
      return buildEquipmentSchedulePages(input, result);
    case "MATERIAL_TAKEOFF":
      return buildMaterialTakeoffPages(input, result, unitSystem);
    case "PROGRAM_OF_WORKS":
      return buildProgramOfWorksPages(input, result);
    case "HYDRAULIC_CALC":
      return buildHydraulicCalcSheetPages(input, result, unitSystem);
  }
}

/** Builds an individual deliverable sheet PDF 1.4 binary for single-sheet export. */
export async function buildSingleDeliverablePdfBytes(
  sheetKey: DeliverableSheetKey,
  params: SubmittalExportParams,
): Promise<Uint8Array> {
  const { input, result, unitSystem, isDraftOverride, onProgress } = params;
  onProgress?.(35, SHEET_META[sheetKey].label);
  const pages = buildDeliverablePages(sheetKey, params);
  await yieldToUi();
  onProgress?.(100, "Finalizing PDF package...");
  return assemblePdf14Bytes(pages, {
    isDraftOverride,
    footerLeft: buildFooterLeft(input, result, unitSystem),
  });
}

function toSafePdfFilename(title: string, suffix: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${slug || "cthugha-afss"}-${suffix}.pdf`;
}

function triggerBrowserPdfDownload(bytes: Uint8Array, filename: string): void {
  if (typeof document === "undefined" || typeof URL === "undefined") return;
  if (typeof URL.createObjectURL !== "function") return;
  const objectUrl = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/pdf" }));
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

/** Generates the combined AFSS submittal package PDF and triggers browser download. */
export async function exportCombinedSubmittalPackagePdf(params: SubmittalExportParams): Promise<void> {
  const bytes = await buildCombinedSubmittalPackagePdfBytes(params);
  triggerBrowserPdfDownload(bytes, toSafePdfFilename(params.input.projectMeta.title, "submittal-package"));
}

/** Generates a single deliverable sheet PDF and triggers browser download. */
export async function exportSingleDeliverablePdf(
  sheetKey: DeliverableSheetKey,
  params: SubmittalExportParams,
): Promise<void> {
  const bytes = await buildSingleDeliverablePdfBytes(sheetKey, params);
  triggerBrowserPdfDownload(
    bytes,
    toSafePdfFilename(params.input.projectMeta.title, SHEET_META[sheetKey].slug),
  );
}
