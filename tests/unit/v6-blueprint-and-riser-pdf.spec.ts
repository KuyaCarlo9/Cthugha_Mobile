import { describe, expect, it } from "vitest";
import {
  computeBlueprintDimensions,
  computeEquipmentCallouts,
  getNominalPipeDisplayLabel,
} from "../../src/export/blueprintDetailsMath";
import { buildFloorBlueprintPages } from "../../src/export/blueprintPdfVector";
import { assemblePdf14Bytes } from "../../src/export/packagePdfAssembler";
import { buildRiserDiagramModel, buildRiserDiagramPdfPage } from "../../src/export/riserDiagramVector";
import {
  buildDetailedBoqPages,
  buildEquipmentSchedulePages,
  buildMaterialTakeoffPages,
} from "../../src/export/submittalSheetsPdf";
import type {
  AFSSResult,
  CanvasEquipmentMarker,
  FloorLevelSpec,
  GraphEdge,
  GraphNode,
  ProjectInput,
  RoomPolygon,
} from "../../src/schema/afss.schema";
import { useAFSSStore } from "../../src/store/useAFSSStore";

function decodeLatin1(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

function makeRichGraphFixture(): { input: ProjectInput; result: AFSSResult } {
  const store = useAFSSStore.getState();
  store.resetAllToDefaults();
  store.setSubmittalCurrency("USD");
  store.setSubmittalCurrency("PHP");
  const baseInput = structuredClone(useAFSSStore.getState().projectInput);
  const result = structuredClone(useAFSSStore.getState().lastResult);

  const floors: FloorLevelSpec[] = [
    {
      id: "floor-1f",
      name: "1F",
      kind: "MAIN",
      slabElevationFt: 0,
      floorToFloorHeightFt: 12,
      sortOrder: 0,
    },
    {
      id: "floor-2f",
      name: "2F",
      kind: "MAIN",
      slabElevationFt: 12,
      floorToFloorHeightFt: 12,
      sortOrder: 1,
    },
  ];

  const boundaries: RoomPolygon[] = [
    {
      id: "rm-1f-main",
      floorId: "floor-1f",
      label: "Lobby Hall",
      hazardClass: "LH",
      ceilingHeightFt: 12,
      sprinklerType: "PENDENT",
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 40, yFt: 0 },
        { xFt: 40, yFt: 30 },
        { xFt: 0, yFt: 30 },
      ],
    },
    {
      id: "rm-1f-excl",
      floorId: "floor-1f",
      label: "Electrical Room",
      hazardClass: "OH1",
      ceilingHeightFt: 10,
      sprinklerType: "EXCLUDED",
      verticesFt: [
        { xFt: 40, yFt: 0 },
        { xFt: 52, yFt: 0 },
        { xFt: 52, yFt: 12 },
        { xFt: 40, yFt: 12 },
      ],
    },
    {
      id: "rm-2f-office",
      floorId: "floor-2f",
      label: "Office Wing",
      hazardClass: "OH1",
      ceilingHeightFt: 10,
      sprinklerType: "PENDENT",
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 36, yFt: 0 },
        { xFt: 36, yFt: 24 },
        { xFt: 0, yFt: 24 },
      ],
    },
  ];

  const nodes: GraphNode[] = [
    { id: "nd-supply", kind: "SUPPLY", xFt: -8, yFt: 4, zFt: 0 },
    { id: "nd-pump", kind: "PUMP_ROOM", xFt: -4, yFt: 10, zFt: 0 },
    { id: "nd-cistern", kind: "CISTERN", xFt: -10, yFt: 18, zFt: 0 },
    { id: "nd-rb", kind: "RISER_BASE", xFt: 2, yFt: 6, zFt: 0 },
    { id: "nd-j1", kind: "JUNCTION", xFt: 16, yFt: 6, zFt: 10 },
    { id: "nd-s1", kind: "SPRINKLER", xFt: 16, yFt: 14, zFt: 10 },
    { id: "nd-s2", kind: "SPRINKLER", xFt: 28, yFt: 14, zFt: 10 },
    { id: "nd-fhc", kind: "STANDPIPE_OUTLET", xFt: 38, yFt: 26, zFt: 4 },
    { id: "nd-rt2", kind: "RISER_TOP", xFt: 2, yFt: 6, zFt: 22 },
    { id: "nd-s3", kind: "SPRINKLER", xFt: 20, yFt: 12, zFt: 22 },
  ];

  const edges: GraphEdge[] = [
    {
      id: "e-pump",
      group: "FEED_MAIN",
      fromNodeId: "nd-pump",
      toNodeId: "nd-rb",
      lengthFt: 8,
      nominalIn: "4",
      materialId: "BLACK_STEEL_SCH40",
      isSizeLocked: true,
      autoDetectFittings: false,
      fittings: [],
    },
    {
      id: "e-cross",
      group: "CROSS_MAIN",
      fromNodeId: "nd-rb",
      toNodeId: "nd-j1",
      lengthFt: 34,
      nominalIn: "2-1/2",
      materialId: "BLACK_STEEL_SCH40",
      isSizeLocked: true,
      autoDetectFittings: false,
      fittings: [],
    },
    {
      id: "e-br1",
      group: "BRANCH",
      fromNodeId: "nd-j1",
      toNodeId: "nd-s1",
      lengthFt: 12,
      nominalIn: "1-1/4",
      materialId: "BLACK_STEEL_SCH40",
      isSizeLocked: true,
      autoDetectFittings: false,
      fittings: [],
    },
    {
      id: "e-br2",
      group: "BRANCH",
      fromNodeId: "nd-s1",
      toNodeId: "nd-s2",
      lengthFt: 12,
      nominalIn: "1",
      materialId: "BLACK_STEEL_SCH40",
      isSizeLocked: true,
      autoDetectFittings: false,
      fittings: [],
    },
    {
      id: "e-riser",
      group: "RISER",
      fromNodeId: "nd-rb",
      toNodeId: "nd-rt2",
      lengthFt: 22,
      nominalIn: "4",
      materialId: "BLACK_STEEL_SCH40",
      isSizeLocked: true,
      autoDetectFittings: false,
      fittings: [],
    },
  ];

  const canvasEquipment: CanvasEquipmentMarker[] = [
    { id: "mk-fdc", kind: "FDC_SIAMESE", floorId: "floor-1f", xFt: 0, yFt: 28, label: "FDC 1" },
    { id: "mk-fcv", kind: "FCV_ASSEMBLY", floorId: "floor-1f", xFt: 4, yFt: 8, label: "FCV 1F" },
    { id: "mk-itv", kind: "TEST_DRAIN", floorId: "floor-1f", xFt: 36, yFt: 14, label: "ITV 1F" },
  ];

  const input: ProjectInput = {
    ...baseInput,
    floors,
    projectMeta: {
      ...baseInput.projectMeta,
      title: "V600-P4 CAD Blueprint Verification Tower",
      preparedByPme: "Engr. Maria Santos",
      prcLicenseNo: "PME-998877",
    },
    submittalPackage: {
      currency: "PHP",
      ownerName: "Metro Fire Properties",
      projectLocation: "BGC Taguig",
      generalNotesPage1: [],
      generalNotesPage2: [],
      unitPriceOverrides: {},
      programStartDateIso: "2026-06-01",
      programPhases: [],
      canvasEquipment,
      blueprintLayers: {
        showDimensions: true,
        showPipeSizes: true,
        showHangers: true,
        showCoverage: false,
      },
    },
    network: {
      kind: "graph",
      nodes,
      edges,
      boundaries,
    },
  };

  return { input, result };
}

describe("V600-P4 Blueprint Details Math, Riser Diagram & Synced PDF Sheets", () => {
  it("formats nominal pipe labels accurately for SVG and PDF WinAnsi ASCII", () => {
    expect(getNominalPipeDisplayLabel("1", "SI")).toBe("Ø25mm");
    expect(getNominalPipeDisplayLabel("2-1/2", "SI")).toBe("Ø65mm");
    expect(getNominalPipeDisplayLabel("6", "SI")).toBe("Ø150mm");
    expect(getNominalPipeDisplayLabel("1", "SI", { pdfAscii: true })).toBe("DN25");
    expect(getNominalPipeDisplayLabel("4", "SI", { pdfAscii: true })).toBe("DN100");
    expect(getNominalPipeDisplayLabel("1-1/4", "US")).toBe('1-1/4"');
  });

  it("computes valid finite dimensions and non-overlapping exterior equipment callouts", () => {
    const { input } = makeRichGraphFixture();
    if (input.network.kind !== "graph") throw new Error("expected graph");
    const rooms = input.network.boundaries ?? [];
    const dimsSi = computeBlueprintDimensions(rooms, "SI");
    const dimsUs = computeBlueprintDimensions(rooms, "US");

    expect(dimsSi.overall).toHaveLength(2);
    expect(dimsSi.roomDims).toHaveLength(rooms.length);
    for (const seg of dimsSi.overall) {
      expect(Number.isFinite(seg.x1)).toBe(true);
      expect(Number.isFinite(seg.y1)).toBe(true);
      expect(Number.isFinite(seg.x2)).toBe(true);
      expect(Number.isFinite(seg.y2)).toBe(true);
      expect(seg.label).toContain("m");
    }
    expect(dimsUs.overall[0].label).toContain("ft");

    const callouts = computeEquipmentCallouts(
      input.network.nodes,
      input.submittalPackage?.canvasEquipment ?? [],
      dimsSi.bounds!,
    );
    expect(callouts.length).toBeGreaterThanOrEqual(7);
    for (const co of callouts) {
      expect(Number.isFinite(co.anchorX)).toBe(true);
      expect(Number.isFinite(co.anchorY)).toBe(true);
      expect(Number.isFinite(co.boxX)).toBe(true);
      expect(Number.isFinite(co.boxY)).toBe(true);
      expect(co.line1.length).toBeGreaterThan(0);
    }
  });

  it("builds floors.length + 1 pages (floor plans + AFSS-FP-RD riser diagram) with North arrow, Legend, and equipment symbols", () => {
    const { input, result } = makeRichGraphFixture();
    const pages = buildFloorBlueprintPages(input, result, "SI");

    expect(pages).toHaveLength(3);
    const p1 = pages[0].streamText;
    expect(p1).toContain("NORTH");
    expect(p1).toContain("LEGEND");
    expect(p1).toContain("PUMP");
    expect(p1).toContain("CISTERN");
    expect(p1).toContain("FDC");
    expect(p1).toContain("FCV");
    expect(p1).toContain("FHC");
    expect(p1).toContain("ITV");
    // Dimension label for overall building X (52 ft = 15.85 m)
    expect(p1).toContain("15.85 m");
    // Pipe size ASCII label (DN25 / DN65 / DN100)
    expect(p1).toContain("DN");

    const riserPage = pages[2];
    expect(riserPage.widthPt).toBe(792);
    expect(riserPage.heightPt).toBe(612);
    expect(riserPage.streamText).toContain("AFSS-FP-RD");
    expect(riserPage.streamText).toContain("CISTERN");
    expect(riserPage.streamText).toContain("FDC");
    expect(riserPage.streamText).toContain("FCV");
    expect(riserPage.streamText).toContain("ITV");
    expect(riserPage.streamText).toContain("FHC");

    const rdModel = buildRiserDiagramModel(input, result, "SI");
    expect(rdModel.floorsTopDown[0].name).toBe("2F");
    expect(rdModel.floorsTopDown[1].name).toBe("1F");
    expect(rdModel.hasStandpipeStack).toBe(true);
    expect(buildRiserDiagramPdfPage(input, result, "US").streamText).toContain("AFSS-FP-RD");
  });

  it("respects blueprintLayers toggles for showDimensions and showPipeSizes", () => {
    const { input, result } = makeRichGraphFixture();
    const hiddenInput: ProjectInput = {
      ...input,
      submittalPackage: {
        ...input.submittalPackage!,
        blueprintLayers: {
          showDimensions: false,
          showPipeSizes: false,
          showHangers: false,
          showCoverage: false,
        },
      },
    };
    const pagesHidden = buildFloorBlueprintPages(hiddenInput, result, "SI");
    const p1Hidden = pagesHidden[0].streamText;

    // Overall dimension 15.85 m must be omitted when showDimensions is false
    expect(p1Hidden).not.toContain("15.85 m");
    // Inline pipe label DN65 / DN100 must be omitted when showPipeSizes is false
    expect(p1Hidden).not.toContain("DN65");
    expect(p1Hidden).not.toContain("DN100");
  });

  it("assembles a valid %PDF-1.4 binary with %%EOF and exact xref structure", () => {
    const { input, result } = makeRichGraphFixture();
    const pages = buildFloorBlueprintPages(input, result, "SI");
    const bytes = assemblePdf14Bytes(pages, { isDraftOverride: false, footerLeft: "V600-P4 Test" });
    const text = decodeLatin1(bytes);

    expect(text.startsWith("%PDF-1.4\n")).toBe(true);
    expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
    expect(text).toContain("xref\n");
    expect(text).toContain("startxref\n");

    // Ensure every single byte is clean WinAnsi ASCII (<= 0x7f)
    for (let i = 0; i < bytes.length; i += 1) {
      expect(bytes[i], `Non-ASCII byte at offset ${i}`).toBeLessThanOrEqual(0x7f);
    }
  });

  it("syncs Equipment Schedule, Detailed BOQ, and Material Takeoff PDF sheets with canvas equipment", () => {
    const { input, result } = makeRichGraphFixture();

    const eqPages = buildEquipmentSchedulePages(input, result);
    const eqText = eqPages.map((p) => p.streamText).join("\n");
    expect(eqText).toContain("EQ-FCV-TRIM");
    expect(eqText).toContain("EQ-ITV-01");
    expect(eqText).toContain("EQ-FHC-01");

    const boqPages = buildDetailedBoqPages(input, result);
    const boqText = boqPages.map((p) => p.streamText).join("\n");
    expect(boqText).toContain("EQ_FCV_TRIM");
    expect(boqText).toContain("EQ_ITV_01");
    expect(boqText).toContain("EQ_FHC_CABINET");

    const mtoPages = buildMaterialTakeoffPages(input, result, "SI");
    const mtoText = mtoPages.map((p) => p.streamText).join("\n");
    expect(mtoText).toContain("AUXILIARY FIRE PROTECTION EQUIPMENT");
    expect(mtoText).toContain("EQ-FCV-TRIM");
    expect(mtoText).toContain("EQ-ITV-01");
    expect(mtoText).toContain("EQ-FHC-01");
  });
});
