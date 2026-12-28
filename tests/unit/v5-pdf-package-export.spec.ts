// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildFloorBlueprintPages } from "../../src/export/blueprintPdfVector";
import * as packagePdfAssembler from "../../src/export/packagePdfAssembler";
import {
  buildCombinedSubmittalPackagePdfBytes,
  buildSingleDeliverablePdfBytes,
  type DeliverableSheetKey,
} from "../../src/export/packagePdfAssembler";
import { DeliverablesHub } from "../../src/features/mobile/deliverables/DeliverablesHub";
import type { AFSSResult, FloorLevelSpec, ProjectInput, RoomPolygon } from "../../src/schema/afss.schema";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const ALL_SHEET_KEYS: readonly DeliverableSheetKey[] = [
  "BLUEPRINT",
  "GENERAL_NOTES",
  "DETAILED_BOQ",
  "EQUIPMENT_SCHEDULE",
  "MATERIAL_TAKEOFF",
  "PROGRAM_OF_WORKS",
  "HYDRAULIC_CALC",
];

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function getPdfPageCount(pdfText: string): number {
  const match = pdfText.match(/\/Type\s+\/Pages\b[\s\S]*?\/Count\s+(\d+)/);
  return match ? Number(match[1]) : 0;
}

function makeFixture(): { input: ProjectInput; result: AFSSResult } {
  const store = useAFSSStore.getState();
  store.resetAllToDefaults();
  const baseInput = structuredClone(useAFSSStore.getState().projectInput);
  const result = structuredClone(useAFSSStore.getState().lastResult);

  const floors: FloorLevelSpec[] = [
    {
      id: "1F",
      name: "Ground Floor",
      kind: "MAIN",
      slabElevationFt: 0,
      floorToFloorHeightFt: 12,
      sortOrder: 0,
    },
    {
      id: "2F",
      name: "Second Floor",
      kind: "MAIN",
      slabElevationFt: 12,
      floorToFloorHeightFt: 12,
      sortOrder: 1,
    },
  ];

  const boundaries: RoomPolygon[] = [
    {
      id: "room-1f",
      floorId: "1F",
      label: "Lobby 1F 120 m²",
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 40, yFt: 0 },
        { xFt: 40, yFt: 30 },
        { xFt: 0, yFt: 30 },
      ],
      ceilingHeightFt: 10,
      hazardClass: "LH",
      sprinklerType: "PENDENT",
    },
    {
      id: "room-2f",
      floorId: "2F",
      label: "Server Room ≥ 20m²",
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 35, yFt: 0 },
        { xFt: 35, yFt: 25 },
        { xFt: 0, yFt: 25 },
      ],
      ceilingHeightFt: 10,
      hazardClass: "OH1",
      sprinklerType: "UPRIGHT",
    },
  ];

  const input: ProjectInput = {
    ...baseInput,
    projectMeta: {
      ...baseInput.projectMeta,
      title: "AFSS Tower ₱1.2M → Phase 1 (≥100 m²)",
      preparedByPme: "Engr. Juan Dela Cruz",
      prcLicenseNo: "PME-001234",
    },
    floors,
    submittalPackage: {
      currency: "PHP",
      ownerName: "Test Owner Corp",
      projectLocation: "Makati City → Metro Manila",
      programStartDateIso: "2026-01-15",
      unitPriceOverrides: {},
      programPhases: [],
      generalNotesPage1: [
        "Budget allowance ₱500,000 for branch piping.",
        "Minimum design area ≥ 139 m² → NFPA 13 Light Hazard.",
      ],
      generalNotesPage2: [
        "Verify hydrostatic test pressure ≥ 13.8 bar for 2 hrs.",
        "All rooms ≤ 12 m² ceiling pocket check required.",
      ],
      ...baseInput.submittalPackage,
    },
    network:
      baseInput.network.kind === "graph"
        ? {
            ...baseInput.network,
            boundaries,
            nodes: baseInput.network.nodes.map((node, idx) =>
              idx === 0 ? { ...node, zFt: 10 } : { ...node, zFt: node.zFt || 10 },
            ),
          }
        : baseInput.network,
  };

  // Ensure our non-ASCII test strings always survive even if baseInput.submittalPackage had defaults
  if (input.submittalPackage) {
    input.submittalPackage.generalNotesPage1 = [
      "Budget allowance ₱500,000 for branch piping.",
      "Minimum design area ≥ 139 m² → NFPA 13 Light Hazard.",
    ];
  }

  return { input, result };
}

describe("Vector Blueprint & 7-Sheet PDF Package Exporter (T5-P7-D)", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("builds a combined PDF 1.4 package with valid header, trailer, and >= 8 pages", async () => {
    const { input, result } = makeFixture();
    const bytes = await buildCombinedSubmittalPackagePdfBytes({
      input,
      result,
      unitSystem: "SI",
      isDraftOverride: false,
    });
    const text = decodeLatin1(bytes);

    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("xref\n");
    expect(text).toContain("startxref\n");

    const count = getPdfPageCount(text);
    const pageObjMatches = text.match(/\/Type\s+\/Page\b(?!s)/g) ?? [];
    expect(count).toBeGreaterThanOrEqual(8);
    expect(pageObjMatches.length).toBe(count);
  });

  it("exports every single DeliverableSheetKey cleanly via buildSingleDeliverablePdfBytes", async () => {
    const { input, result } = makeFixture();

    for (const sheetKey of ALL_SHEET_KEYS) {
      const bytes = await buildSingleDeliverablePdfBytes(sheetKey, {
        input,
        result,
        unitSystem: "US",
        isDraftOverride: false,
      });
      const text = decodeLatin1(bytes);

      expect(text.startsWith("%PDF-1.4\n"), `${sheetKey} header`).toBe(true);
      expect(text.trimEnd().endsWith("%%EOF"), `${sheetKey} trailer`).toBe(true);
      expect(getPdfPageCount(text), `${sheetKey} page count`).toBeGreaterThanOrEqual(1);
    }
  });

  it("embeds DRAFT banner/watermark only when isDraftOverride is true", async () => {
    const { input, result } = makeFixture();

    const draftText = decodeLatin1(
      await buildCombinedSubmittalPackagePdfBytes({
        input,
        result,
        unitSystem: "SI",
        isDraftOverride: true,
      }),
    );
    const finalText = decodeLatin1(
      await buildCombinedSubmittalPackagePdfBytes({
        input,
        result,
        unitSystem: "SI",
        isDraftOverride: false,
      }),
    );

    expect(draftText).toContain("DRAFT - UNRESOLVED CODE WARNINGS");
    expect(finalText).not.toContain("DRAFT - UNRESOLVED CODE WARNINGS");
  });

  it("sanitizes non-ASCII characters without crashing or emitting raw UTF-8 multi-byte sequences", async () => {
    const { input, result } = makeFixture();
    const bytes = await buildCombinedSubmittalPackagePdfBytes({
      input,
      result,
      unitSystem: "SI",
      isDraftOverride: false,
    });

    for (let i = 0; i < bytes.length; i += 1) {
      expect(
        bytes[i],
        `Unexpected non-ASCII byte 0x${bytes[i].toString(16)} at offset ${i}`,
      ).toBeLessThanOrEqual(0x7f);
    }

    const text = decodeLatin1(bytes);
    expect(text).toContain("PHP");
    expect(text).toContain("^2");
    expect(text).toContain(">=");
    expect(text).toContain("->");
    expect(text).not.toContain("₱");
    expect(text).not.toContain("²");
    expect(text).not.toContain("≥");
    expect(text).not.toContain("→");
  });

  it("reports ascending onProgress callbacks ending at 100", async () => {
    const { input, result } = makeFixture();
    const progressCalls: Array<{ pct: number; label: string }> = [];

    await buildCombinedSubmittalPackagePdfBytes({
      input,
      result,
      unitSystem: "SI",
      isDraftOverride: false,
      onProgress: (pct, label) => progressCalls.push({ pct, label }),
    });

    expect(progressCalls.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < progressCalls.length; i += 1) {
      expect(progressCalls[i].pct).toBeGreaterThanOrEqual(progressCalls[i - 1].pct);
      expect(progressCalls[i].label.length).toBeGreaterThan(0);
    }
    expect(progressCalls[progressCalls.length - 1].pct).toBe(100);
  });

  it("emits 1 landscape page (792 x 612) per floor plus AFSS-FP-RD riser diagram with room names and vector draw commands", () => {
    const { input, result } = makeFixture();
    const pages = buildFloorBlueprintPages(input, result, "SI");

    expect(pages).toHaveLength(3);
    for (const page of pages) {
      expect(page.widthPt).toBe(792);
      expect(page.heightPt).toBe(612);
      expect(page.streamText).toMatch(/\b(m|l|re)\b/);
      expect(page.streamText).toMatch(/\b(S|f|B)\b/);
    }

    if (input.network.kind === "graph") {
      expect(pages[0].streamText).toContain("Lobby 1F 120 m^2");
      expect(pages[1].streamText).toContain("Server Room >= 20m^2");
    }
    expect(pages[2].streamText).toContain("AFSS-FP-RD");
  });

  it("wires DeliverablesHub default export handlers with success and error toasts", async () => {
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    const baseResult = useAFSSStore.getState().lastResult;
    useAFSSStore.setState({
      lastResult: {
        ...baseResult,
        status: "OK",
        flags: [],
        payload: baseResult.payload ? { ...baseResult.payload, spatialViolations: [] } : baseResult.payload,
      },
    });
    store.dismissToast();

    const fullSpy = vi
      .spyOn(packagePdfAssembler, "exportCombinedSubmittalPackagePdf")
      .mockResolvedValue(undefined);
    const singleSpy = vi
      .spyOn(packagePdfAssembler, "exportSingleDeliverablePdf")
      .mockResolvedValue(undefined);

    render(React.createElement(DeliverablesHub));

    await act(async () => {
      fireEvent.click(screen.getByTestId("export-full-package-btn"));
    });
    expect(fullSpy).toHaveBeenCalledTimes(1);
    expect(useAFSSStore.getState().toastBanner).toMatchObject({
      message: "PDF exported.",
      tone: "success",
    });
    expect(screen.getByTestId("export-full-package-btn")).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(screen.getByTestId("export-single-sheet-btn"));
    });
    expect(singleSpy).toHaveBeenCalledTimes(1);
    expect(useAFSSStore.getState().toastBanner).toMatchObject({
      message: "PDF exported.",
      tone: "success",
    });

    fullSpy.mockRejectedValueOnce(new Error("boom"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("export-full-package-btn"));
    });
    expect(useAFSSStore.getState().toastBanner?.tone).toBe("error");
    expect(screen.getByTestId("export-full-package-btn")).not.toBeDisabled();
    expect(screen.queryByTestId("export-progress-bar")).toBeNull();
  });
});
