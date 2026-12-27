// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SplitWorkspace } from "../../src/features/workspace/SplitWorkspace";
import { solve } from "../../src/engine";
import { buildPdfReportBytes } from "../../src/export/PdfReportDocument";
import { NetworkDagTableEditor } from "../../src/features/inputs/tier2/NetworkDagTableEditor";
import { RemoteAreaAndAssumptionsL2 } from "../../src/features/outputs/RemoteAreaAndAssumptionsL2";
import { SpatialRedFlagsPanel } from "../../src/features/outputs/SpatialRedFlagsPanel";
import { SprinklerRecommenderCard } from "../../src/features/outputs/SprinklerRecommenderCard";
import { TopBar } from "../../src/features/workspace/TopBar";
import { ProjectInputSchema } from "../../src/schema/afss.schema";
import { useAFSSStore } from "../../src/store/useAFSSStore";

describe("Tier 3 UI Components, 2.5D Workspace & PDF Report Sections", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setWorkspaceMode("FORM_AND_VERDICT");
  });

  afterEach(() => {
    cleanup();
  });

  it("renders SprinklerRecommenderCard without <table>/<td>, supports ambient temp & ceiling controls, and shows ESFR + [Tier 4 Advisory] on BLOCK", () => {
    const { container } = render(React.createElement(SprinklerRecommenderCard));
    const card = screen.getByTestId("sprinkler-recommender-card");
    expect(card).toBeInTheDocument();
    expect(container.querySelectorAll("table, td")).toHaveLength(0);
    expect(card.textContent).toContain("STANDARD_SPRAY");
    expect(card.textContent).toContain("155°F / 68°C");

    fireEvent.change(screen.getByTestId("select-ambient-temp-preset"), { target: { value: "190" } });
    expect(useAFSSStore.getState().projectInput.maxAmbientCeilingTempF).toBe(190);
    expect(screen.getByTestId("sprinkler-recommender-card").textContent).toContain("286°F / 141°C");

    fireEvent.change(screen.getByTestId("select-ceiling-construction"), {
      target: { value: "CORRIDOR_NARROW" },
    });
    expect(useAFSSStore.getState().projectInput.ceilingConstruction).toBe("CORRIDOR_NARROW");
    expect(screen.getByTestId("sprinkler-recommender-card").textContent).toContain("SIDEWALL");

    // BLOCK condition (STORAGE_OVER_12FT) still renders ESFR + [Tier 4 Advisory]
    act(() => {
      useAFSSStore.getState().setHazardClass("STORAGE_OVER_12FT");
    });
    expect(useAFSSStore.getState().lastResult.status).toBe("BLOCK");
    expect(screen.getByTestId("sprinkler-recommender-card").textContent).toContain("ESFR");
    expect(screen.getByTestId("sprinkler-tier4-advisory-pill")).toHaveTextContent("[Tier 4 Advisory]");
  });

  it("renders SpatialRedFlagsPanel and tier3-equipment-sync without <table>/<td> when spatial violations, equipment nodes, and reducers exist", () => {
    const graphInput = ProjectInputSchema.parse({
      schemaVersion: 3,
      hazardClass: "OH1",
      systemType: "wet",
      network: {
        kind: "graph",
        nodes: [
          { id: "H_1", kind: "SPRINKLER", xFt: 5, yFt: 5, zFt: 12, kFactor: 5.6 },
          { id: "H_2", kind: "SPRINKLER", xFt: 9, yFt: 5, zFt: 12, kFactor: 5.6 }, // < 6 ft apart
          { id: "J_1", kind: "JUNCTION", xFt: 20, yFt: 5, zFt: 12 },
          { id: "SP_1", kind: "STANDPIPE_OUTLET", xFt: 22, yFt: 5, zFt: 12, fixedFlowGpm: 250 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 20, yFt: 5, zFt: 0 },
          { id: "PUMP_1", kind: "PUMP_ROOM", xFt: 25, yFt: 5, zFt: 0 },
          { id: "CIST_1", kind: "CISTERN", xFt: 30, yFt: 5, zFt: 0 },
        ],
        edges: [
          {
            id: "E_1",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "H_2",
            lengthFt: 4,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_2",
            group: "BRANCH",
            fromNodeId: "H_2",
            toNodeId: "J_1",
            lengthFt: 11,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_SP",
            group: "CROSS_MAIN",
            fromNodeId: "SP_1",
            toNodeId: "J_1",
            lengthFt: 2,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_R",
            group: "RISER",
            fromNodeId: "J_1",
            toNodeId: "R_BASE",
            lengthFt: 12,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
        ],
      },
      supply: { mode: "PUMP_AND_TANK" },
    });

    const result = solve(graphInput);
    expect(result.payload?.spatialViolations?.length).toBeGreaterThan(0);

    const { container } = render(
      React.createElement(RemoteAreaAndAssumptionsL2, {
        inputReadiness: "READY",
        lastResult: result,
        displayUnitSystem: "SI",
        projectInput: graphInput,
      }),
    );

    expect(container.querySelectorAll("table, td")).toHaveLength(0);
    const flagsPanel = screen.getByTestId("spatial-red-flags-panel");
    expect(flagsPanel).toBeInTheDocument();
    expect(flagsPanel.textContent).toContain("SPATIAL_HEAD_TOO_CLOSE");

    const equipStrip = screen.getByTestId("tier3-equipment-sync");
    expect(equipStrip).toBeInTheDocument();
    expect(equipStrip.textContent).toContain("PUMP_1");
    expect(equipStrip.textContent).toContain("CIST_1");
    expect(equipStrip.textContent).toContain("SP_1");
  });

  it("hides SpatialRedFlagsPanel when there are zero violations", () => {
    const { container } = render(React.createElement(SpatialRedFlagsPanel, { spatialViolations: [] }));
    expect(container.firstChild).toBeNull();
  });

  it("enforces cold-load E2E-01 & E2E-02 invariants on TopBar/SplitWorkspace and switches cleanly to CANVAS_25D via TopBar and NetworkDagTableEditor", () => {
    const { container } = render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(TopBar),
        React.createElement(SplitWorkspace),
      ),
    );

    // Cold load: zero <table>/<td>, zero buttons matching /calculate|submit|run/i
    expect(container.querySelectorAll("table td")).toHaveLength(0);
    const buttons = Array.from(container.querySelectorAll("button"));
    for (const btn of buttons) {
      expect(btn.textContent ?? "").not.toMatch(/calculate|submit|run/i);
    }

    // TopBar workspace toggle
    expect(screen.getByTestId("workspace-mode-form")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByTestId("workspace-mode-canvas")).toHaveAttribute("aria-checked", "false");

    fireEvent.click(screen.getByTestId("workspace-mode-canvas"));
    expect(useAFSSStore.getState().workspaceMode).toBe("CANVAS_25D");
    expect(screen.getByTestId("canvas-25d-workspace")).toBeInTheDocument();
    expect(screen.getByTestId("canvas-toolbar")).toBeInTheDocument();
    expect(screen.getByTestId("layout-canvas-25d")).toBeInTheDocument();
    expect(screen.getByTestId("canvas-inspector")).toBeInTheDocument();

    // Ensure zero forbidden buttons in CANVAS_25D mode too
    const canvasButtons = Array.from(container.querySelectorAll("button"));
    for (const btn of canvasButtons) {
      expect(btn.textContent ?? "").not.toMatch(/calculate|submit|run/i);
    }

    // Switch back via TopBar
    fireEvent.click(screen.getByTestId("workspace-mode-form"));
    expect(useAFSSStore.getState().workspaceMode).toBe("FORM_AND_VERDICT");
  });

  it("renders Open in 2.5D Canvas button inside NetworkDagTableEditor", () => {
    render(React.createElement(NetworkDagTableEditor));
    const btn = screen.getByTestId("btn-open-25d-canvas");
    expect(btn).toHaveTextContent("Open in 2.5D Canvas");
    fireEvent.click(btn);
    expect(useAFSSStore.getState().workspaceMode).toBe("CANVAS_25D");
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("graph");
  });

  it("renders TopBar mode toggle standalone", () => {
    render(React.createElement(TopBar));
    expect(screen.getByTestId("workspace-mode-form")).toBeInTheDocument();
    expect(screen.getByTestId("workspace-mode-canvas")).toBeInTheDocument();
  });

  it("appends 6E, 6F, and 6G Tier 3 PDF sections while preserving Tier 1 & Tier 2 assertions", async () => {
    const graphInput = ProjectInputSchema.parse({
      schemaVersion: 3,
      hazardClass: "OH1",
      systemType: "wet",
      maxAmbientCeilingTempF: 135,
      ceilingConstruction: "EXPOSED_UNOBSTRUCTED",
      network: {
        kind: "graph",
        nodes: [
          { id: "H_1", kind: "SPRINKLER", xFt: 5, yFt: 5, zFt: 15, kFactor: 5.6 },
          { id: "H_2", kind: "SPRINKLER", xFt: 9, yFt: 5, zFt: 15, kFactor: 5.6 },
          { id: "J_1", kind: "JUNCTION", xFt: 20, yFt: 5, zFt: 15 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: 20, yFt: 5, zFt: 0 },
          { id: "PUMP_RM_1", kind: "PUMP_ROOM", xFt: 25, yFt: 5, zFt: 0 },
        ],
        edges: [
          {
            id: "E_1",
            group: "BRANCH",
            fromNodeId: "H_1",
            toNodeId: "H_2",
            lengthFt: 4,
            nominalIn: "1",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_2",
            group: "BRANCH",
            fromNodeId: "H_2",
            toNodeId: "J_1",
            lengthFt: 11,
            nominalIn: "1-1/2",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
          {
            id: "E_R",
            group: "RISER",
            fromNodeId: "J_1",
            toNodeId: "R_BASE",
            lengthFt: 15,
            nominalIn: "4",
            materialId: "BLACK_STEEL_SCH40",
            isSizeLocked: true,
            autoDetectFittings: true,
            fittings: [],
          },
        ],
      },
      supply: { mode: "PUMP_AND_TANK" },
    });

    const res = solve(graphInput);
    const bytes = await buildPdfReportBytes(graphInput, res, "SI");
    const pdfText = new TextDecoder("windows-1252").decode(bytes);

    // H8: True single-byte WinAnsi encoding (em-dash 0x97, zero UTF-8 mojibake 0xE2 0x80 0x94)
    expect(bytes.includes(0x97)).toBe(true);
    let hasUtf8EmDash = false;
    for (let i = 0; i < bytes.length - 2; i++) {
      if (bytes[i] === 0xe2 && bytes[i + 1] === 0x80 && bytes[i + 2] === 0x94) {
        hasUtf8EmDash = true;
      }
    }
    expect(hasUtf8EmDash).toBe(false);

    expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
    expect(pdfText).toContain("PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL");
    expect(pdfText).toContain("Prepared by / PRC License No.");
    expect(pdfText).toContain("5. NODE-BY-NODE HYDRAULIC CALCULATION TABLE");
    expect(pdfText).toContain("6E. SPRINKLER RECOMMENDER MATRIX");
    expect(pdfText).toContain("6F. 2.5D SPATIAL LAYOUT, VERTICAL RISERS/DROPS, REDUCERS & EQUIPMENT NODES");
    expect(pdfText).toContain("6G. REAL-TIME SPATIAL RED-FLAG AUDIT");
    expect(pdfText).toContain("SPATIAL_HEAD_TOO_CLOSE");

    // Verify 6E still emits even on BLOCK (payload === null)
    const blockedInput = ProjectInputSchema.parse({
      schemaVersion: 3,
      hazardClass: "STORAGE_OVER_12FT",
      systemType: "wet",
      network: { kind: "idealized-tree", highestSprinklerElevFt: 25, mainRunFt: 100 },
      supply: { mode: "PUMP_AND_TANK" },
    });
    const blockedRes = solve(blockedInput);
    expect(blockedRes.payload).toBeNull();
    const blockedBytes = await buildPdfReportBytes(blockedInput, blockedRes, "SI");
    const blockedText = new TextDecoder("windows-1252").decode(blockedBytes);
    expect(blockedText).toContain("6E. SPRINKLER RECOMMENDER MATRIX");
    expect(blockedText).toContain("ESFR");
    expect(blockedText).toContain("[Tier 4 Advisory]");
  });
});
