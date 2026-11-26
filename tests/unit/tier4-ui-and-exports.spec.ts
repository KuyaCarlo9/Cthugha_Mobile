// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildBoqCsv, buildBoqSpreadsheetXml, buildHangerSeismicJson } from "../../src/export/boqExporter";
import { buildPdfReportBytes } from "../../src/export/PdfReportDocument";
import { ProjectLibraryPanel } from "../../src/features/inputs/tier4/ProjectLibraryPanel";
import { Tier4ModulesDrawer } from "../../src/features/inputs/Tier4ModulesDrawer";
import { EngineeringProofTabsL3 } from "../../src/features/outputs/EngineeringProofTabsL3";
import { RemoteAreaAndAssumptionsL2 } from "../../src/features/outputs/RemoteAreaAndAssumptionsL2";
import { TopBar } from "../../src/features/workspace/TopBar";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const DECODER = new TextDecoder("windows-1252");

describe("Tier 4 UI Components, BOQ Exporters & Permit PDF Verification", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders Tier4ModulesDrawer collapsed on cold load and allows switching all 5 sub-tabs", () => {
    render(React.createElement(Tier4ModulesDrawer));
    const toggle = screen.getByTestId("toggle-tier4-drawer");
    expect(toggle).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(toggle);
    expect(screen.getByTestId("tier4-panel-gridded")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("btn-seed-gridded-network"));
    expect(screen.getByTestId("gridded-solver-status")).toHaveTextContent("CONVERGED");

    fireEvent.click(screen.getByTestId("tier4-tab-storage"));
    fireEvent.click(screen.getByTestId("checkbox-storage-enabled"));
    expect(screen.getByTestId("storage-demand-summary")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tier4-tab-multipump"));
    fireEvent.click(screen.getByTestId("checkbox-multipump-enabled"));
    fireEvent.click(screen.getByTestId("checkbox-prv-enabled"));
    expect(screen.getByTestId("multipump-prv-summary")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tier4-tab-permit"));
    expect(screen.getByTestId("permit-checklist")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tier4-tab-library"));
    expect(screen.getByTestId("library-sync-badge")).toHaveTextContent("local-only");
  });

  it("updates TopBar positioning badge & PDF report wording + watermark suppression on permit unlock", async () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(TopBar),
        React.createElement(RemoteAreaAndAssumptionsL2),
      ),
    );

    const badge = screen.getByTestId("positioning-badge");
    expect(badge).toHaveTextContent("PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL");

    const prelimState = useAFSSStore.getState();
    const prelimPdfText = DECODER.decode(
      await buildPdfReportBytes(prelimState.projectInput, prelimState.lastResult, "SI"),
    );
    expect(prelimPdfText).toContain("PRELIMINARY DESIGN & FEASIBILITY");
    expect(prelimPdfText).not.toContain("PERMIT SUBMITTAL CALCULATION");

    act(() => {
      useAFSSStore.getState().applyPermitReadyPreset();
      useAFSSStore.getState().setProjectMeta({
        preparedByPme: "Engr. Clara Reyes, PME",
        prcLicenseNo: "0044556",
      });
      useAFSSStore.getState().setPermitSubmittal({
        ra9514ClausesVerifiedByPme: true,
      });
    });

    expect(screen.getByTestId("positioning-badge")).toHaveTextContent(
      "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT",
    );
    expect(screen.getByTestId("verdict-chip-gridded")).toBeInTheDocument();

    const permitState = useAFSSStore.getState();
    const permitPdfText = DECODER.decode(
      await buildPdfReportBytes(permitState.projectInput, permitState.lastResult, "US"),
    );
    expect(permitPdfText).toContain("PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT");
    expect(permitPdfText).toContain("6H. GRIDDED NODAL MATRIX");
    expect(permitPdfText).toContain("6J. MATERIAL TAKE-OFF (BOQ)");
    expect(permitPdfText).not.toContain("WARNING: OVERRIDES / HEURISTICS ACTIVE");
  });

  it("exports non-empty BOQ CSV, Excel SpreadsheetML XML, and Hangers JSON + renders BOQ proof tab", () => {
    act(() => {
      useAFSSStore.getState().applyPermitReadyPreset();
      useAFSSStore.getState().setProjectMeta({
        preparedByPme: "Engr. Clara Reyes, PME",
        prcLicenseNo: "0044556",
      });
      useAFSSStore.getState().setPermitSubmittal({
        ra9514ClausesVerifiedByPme: true,
      });
    });

    const state = useAFSSStore.getState();
    const csv = buildBoqCsv(state.projectInput, state.lastResult);
    expect(csv).toContain("SPRINKLER_HEAD");
    expect(csv).toContain("PIPE");

    const xml = buildBoqSpreadsheetXml(state.projectInput, state.lastResult);
    expect(xml).toContain('ss:Name="BOQ_Schedule"');
    expect(xml).toContain('ss:Name="Hanger_Seismic_NFPA13"');

    const json = buildHangerSeismicJson(state.projectInput, state.lastResult);
    expect(json).toContain("hangerSeismicSchedule");

    render(React.createElement(EngineeringProofTabsL3));
    fireEvent.click(screen.getByTestId("tab-btn-boq-hangers"));
    expect(screen.getByTestId("tab-boq-hangers")).toBeInTheDocument();
    expect(screen.getByTestId("btn-export-boq-csv")).toBeInTheDocument();
    expect(screen.getByTestId("btn-export-boq-xls")).toBeInTheDocument();
    expect(screen.getByTestId("btn-export-hangers-json")).toBeInTheDocument();
  });

  it("shows Undo Delete toast in ProjectLibraryPanel and restores deleted record cleanly", async () => {
    render(React.createElement(ProjectLibraryPanel));

    fireEvent.change(screen.getByTestId("input-library-save-title"), {
      target: { value: "Warehouse Annex B" },
    });
    fireEvent.click(screen.getByTestId("btn-library-save"));

    await waitFor(() => {
      expect(useAFSSStore.getState().savedProjects).toHaveLength(1);
    });

    const savedId = useAFSSStore.getState().savedProjects[0].id;
    expect(screen.getByTestId(`library-item-${savedId}`)).toBeInTheDocument();

    fireEvent.click(screen.getByTestId(`library-delete-${savedId}`));
    await waitFor(() => {
      expect(useAFSSStore.getState().savedProjects).toHaveLength(0);
    });
    expect(screen.getByTestId("library-undo-toast")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("btn-library-undo-delete"));
    await waitFor(() => {
      expect(useAFSSStore.getState().savedProjects).toHaveLength(1);
    });
    expect(useAFSSStore.getState().savedProjects[0].title).toBe("Warehouse Annex B");
  });
});
