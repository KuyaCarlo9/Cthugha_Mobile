import { beforeEach, describe, expect, it } from "vitest";
import { solve } from "../../src/engine";
import { buildPdfReportBytes } from "../../src/export/PdfReportDocument";
import type { ProjectInput } from "../../src/schema/afss.schema";
import { useAFSSStore } from "../../src/store/useAFSSStore";

describe("L2-GUARDED Tier 2 Store Actions & PDF Report Sections (GM-30..GM-35)", () => {
  beforeEach(() => {
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
  });

  describe("1. useAFSSStore Tier 2 Graph, Valve, Auto-Sizer & Equipment Actions", () => {
    it("seedGraphFromIdealizedTree converts idealized-tree to graph DAG preserving hydraulic solution", () => {
      const baselineFlow = useAFSSStore.getState().lastResult.payload!.demand.sprinklerFlowGpm;
      const baselinePressure = useAFSSStore.getState().lastResult.payload!.demand.systemDemandPressurePsi;

      useAFSSStore.getState().seedGraphFromIdealizedTree();
      const state = useAFSSStore.getState();

      expect(state.projectInput.schemaVersion).toBe(4);
      expect(state.projectInput.network.kind).toBe("graph");
      if (state.projectInput.network.kind === "graph") {
        expect(state.projectInput.network.nodes.length).toBeGreaterThan(2);
        expect(state.projectInput.network.edges.length).toBeGreaterThan(1);
      }
      expect(state.lastResult.status).not.toBe("BLOCK");
      expect(state.lastResult.payload?.demand.sprinklerFlowGpm).toBeCloseTo(baselineFlow, 1);
      expect(state.lastResult.payload?.demand.systemDemandPressurePsi).toBeCloseTo(baselinePressure, 1);
    });

    it("updateGraphEdge and addGraphEdgeFitting mutate graph edges immutably and trigger exact table Le", () => {
      useAFSSStore.getState().seedGraphFromIdealizedTree();
      const net = useAFSSStore.getState().projectInput.network;
      if (net.kind !== "graph") {
        throw new Error("Expected graph network");
      }
      const targetEdgeId = net.edges[0].id;

      useAFSSStore.getState().updateGraphEdge(targetEdgeId, {
        nominalIn: "2",
        isSizeLocked: true,
        lengthFt: 20,
      });
      useAFSSStore.getState().addGraphEdgeFitting(targetEdgeId, "ELBOW_90", 2);
      useAFSSStore.getState().addGraphEdgeFitting(targetEdgeId, "ELBOW_90", -1);

      const updatedNet = useAFSSStore.getState().projectInput.network;
      if (updatedNet.kind !== "graph") {
        throw new Error("Expected graph network");
      }
      const updatedEdge = updatedNet.edges.find((e) => e.id === targetEdgeId)!;
      expect(updatedEdge.nominalIn).toBe("2");
      expect(updatedEdge.isSizeLocked).toBe(true);
      expect(updatedEdge.lengthFt).toBe(20);
      expect(updatedEdge.fittings).toEqual([{ type: "ELBOW_90", count: 1 }]);

      const step = useAFSSStore
        .getState()
        .lastResult.payload?.hydraulicSteps.find((s) => s.edgeId === targetEdgeId);
      expect(step?.fittingLengthSource).toBe("EXACT_TABLE");
      expect(step?.fittingEquivLengthFt).toBeGreaterThan(0);

      // Removing final count drops fitting entry cleanly
      useAFSSStore.getState().addGraphEdgeFitting(targetEdgeId, "ELBOW_90", -1);
      const afterDrop = useAFSSStore.getState().projectInput.network;
      if (afterDrop.kind !== "graph") {
        throw new Error("Expected graph network");
      }
      expect(afterDrop.edges.find((e) => e.id === targetEdgeId)?.fittings).toEqual([]);
    });

    it("setAutoSizeUnlockedEdges resizes undersized unlocked edges and emits autoSizerSummary", () => {
      useAFSSStore.getState().seedGraphFromIdealizedTree();
      const net = useAFSSStore.getState().projectInput.network;
      if (net.kind !== "graph") {
        throw new Error("Expected graph network");
      }
      const feedEdge = net.edges.find((e) => e.group === "FEED_MAIN");
      expect(feedEdge).toBeDefined();

      // Force undersized unlocked feed main ("1")
      useAFSSStore.getState().updateGraphEdge(feedEdge!.id, {
        nominalIn: "1",
        isSizeLocked: false,
      });
      useAFSSStore.getState().setAutoSizeUnlockedEdges(true);

      const state = useAFSSStore.getState();
      expect(state.projectInput.autoSizeUnlockedEdges).toBe(true);
      const summary = state.lastResult.payload?.autoSizerSummary;
      expect(summary).toBeDefined();
      expect(summary?.enabled).toBe(true);
      expect(summary?.converged).toBe(true);
      expect(summary?.iterations).toBeGreaterThanOrEqual(1);
      expect(summary?.resizedEdges.some((e) => e.edgeId === feedEdge!.id)).toBe(true);
    });

    it("toggleRiserValveId activates manufacturer valve curves and toggles back to heuristic", () => {
      useAFSSStore.getState().toggleRiserValveId("RPZ_BACKFLOW");
      useAFSSStore.getState().toggleRiserValveId("WET_ALARM_CHECK");

      let state = useAFSSStore.getState();
      expect(state.projectInput.riserValveIds).toEqual(["RPZ_BACKFLOW", "WET_ALARM_CHECK"]);
      expect(state.lastResult.payload?.valveLosses?.source).toBe("VALVE_CURVE");
      expect(state.lastResult.payload?.valveLosses?.items).toHaveLength(2);

      useAFSSStore.getState().toggleRiserValveId("RPZ_BACKFLOW");
      useAFSSStore.getState().toggleRiserValveId("WET_ALARM_CHECK");

      state = useAFSSStore.getState();
      expect(state.projectInput.riserValveIds).toEqual([]);
      expect(state.lastResult.payload?.valveLosses?.source).toBe("HEURISTIC");
    });

    it("setStandpipeConfig enables combined standpipe demand and clears Tier 1 high-rise standpipe WARN", () => {
      useAFSSStore.getState().setHighestSprinklerElevFt(60);
      expect(
        useAFSSStore.getState().lastResult.flags.some((f) => f.code === "WARN_STANDPIPE_NOT_INCLUDED_TIER1"),
      ).toBe(true);

      useAFSSStore.getState().setStandpipeConfig({
        enabled: true,
        standpipeCount: 2,
        standpipeClass: "CLASS_I",
        fullySprinklered: true,
      });

      const state = useAFSSStore.getState();
      expect(state.projectInput.standpipe?.enabled).toBe(true);
      expect(state.projectInput.standpipe?.standpipeCount).toBe(2);
      expect(state.lastResult.payload?.standpipeDemand?.totalStandpipeFlowGpm).toBe(750);
      expect(state.lastResult.payload?.standpipeDemand?.governsOverSprinkler).toBe(true);
      expect(state.lastResult.flags.some((f) => f.code === "WARN_STANDPIPE_NOT_INCLUDED_TIER1")).toBe(false);
    });

    it("setSuctionConfig populates npshEvaluation and cisternDimensions and flags cavitation risk on excessive lift", () => {
      useAFSSStore.getState().setSuctionConfig({
        staticLiftFt: 4,
        suctionPipeLengthFt: 25,
        tankAspectRatio: 2.0,
        tankEffectiveDepthFt: 10.0,
        tankFreeboardPct: 10,
      });

      let state = useAFSSStore.getState();
      expect(state.lastResult.payload?.npshEvaluation).toBeDefined();
      expect(state.lastResult.payload?.npshEvaluation?.cavitationRisk).toBe(false);
      expect(state.lastResult.payload?.cisternDimensions).toBeDefined();
      expect(state.lastResult.payload?.cisternDimensions?.aspectRatio).toBe(2.0);
      expect(state.lastResult.payload?.cisternDimensions?.effectiveDepthFt).toBe(10.0);

      // Excessive suction lift triggers cavitation warning
      useAFSSStore.getState().setSuctionConfig({ staticLiftFt: -20 });
      state = useAFSSStore.getState();
      expect(state.lastResult.payload?.npshEvaluation?.cavitationRisk).toBe(true);
      expect(state.lastResult.flags.some((f) => f.code === "WARN_NPSH_CAVITATION_RISK")).toBe(true);
    });

    it("setFluidPreset and setFrictionModel enforce antifreeze Darcy-Weisbach guardrail and solve cleanly", () => {
      useAFSSStore.getState().setFluidPreset("PROPYLENE_GLYCOL_38PCT_20F", {
        antifreezeVolumeGal: 65,
      });

      let state = useAFSSStore.getState();
      expect(state.projectInput.fluid?.presetId).toBe("PROPYLENE_GLYCOL_38PCT_20F");
      expect(state.projectInput.fluid?.densityLbPerFt3).toBe(64.8);
      expect(state.projectInput.fluid?.dynamicViscosityCp).toBe(8.5);
      expect(state.lastResult.status).toBe("BLOCK");
      expect(state.lastResult.flags.some((f) => f.code === "BLOCK_ANTIFREEZE_REQUIRES_DARCY")).toBe(true);

      useAFSSStore.getState().setFrictionModel("darcy-weisbach");
      state = useAFSSStore.getState();
      expect(state.projectInput.frictionModel).toBe("darcy-weisbach");
      expect(state.lastResult.status).not.toBe("BLOCK");
      expect(state.lastResult.payload).not.toBeNull();
    });

    it("setIncludeVelocityPressure enables Pv orifice balancing (Pn < Pt)", () => {
      const flowWithoutPv = useAFSSStore.getState().lastResult.payload!.demand.sprinklerFlowGpm;

      useAFSSStore.getState().setIncludeVelocityPressure(true);
      const state = useAFSSStore.getState();
      expect(state.projectInput.includeVelocityPressure).toBe(true);

      const branchStep = state.lastResult.payload!.hydraulicSteps.find((s) => s.group === "BRANCH");
      expect(branchStep).toBeDefined();
      expect(branchStep!.velocityPressurePsi).toBeGreaterThan(0);
      expect(branchStep!.upstreamNormalPressurePsi).toBeLessThan(branchStep!.upstreamTotalPressurePsi);
      expect(state.lastResult.payload!.demand.sprinklerFlowGpm).toBeLessThan(flowWithoutPv);
    });

    it("setSprinklerCurveMode switches between EXTENDED_COVERAGE (5-head min) and RESIDENTIAL (compartment heads)", () => {
      useAFSSStore.getState().setKFactor(11.2);
      useAFSSStore.getState().setSpacingFt(20, 20);
      useAFSSStore.getState().setSprinklerCurveMode("EXTENDED_COVERAGE");

      let state = useAFSSStore.getState();
      expect(state.projectInput.sprinklerCurveMode).toBe("EXTENDED_COVERAGE");
      expect(state.lastResult.payload?.remoteArea.sprinklerCurveMode).toBe("EXTENDED_COVERAGE");
      expect(state.lastResult.payload?.remoteArea.totalOperatingHeadsN).toBe(5);

      useAFSSStore.getState().setHazardClass("LH");
      useAFSSStore.getState().setSpacingFt(16, 16);
      useAFSSStore.getState().setSprinklerCurveMode("RESIDENTIAL", 3);

      state = useAFSSStore.getState();
      expect(state.projectInput.sprinklerCurveMode).toBe("RESIDENTIAL");
      expect(state.projectInput.residentialCompartmentHeads).toBe(3);
      expect(state.lastResult.payload?.remoteArea.sprinklerCurveMode).toBe("RESIDENTIAL");
      expect(state.lastResult.payload?.remoteArea.totalOperatingHeadsN).toBe(3);
    });

    it("addAdditionalFlowTest evaluates multi-test municipal lower envelope", () => {
      useAFSSStore.getState().setWaterSupplyMode("MUNICIPAL");
      useAFSSStore.getState().setMunicipalTestData({
        staticPressurePsi: 95,
        residualPressurePsi: 75,
        testFlowGpm: 1500,
      });

      const primaryAvail =
        useAFSSStore.getState().lastResult.payload!.equipment.municipalEvaluation!
          .availablePressureAtDemandPsi;

      useAFSSStore.getState().addAdditionalFlowTest({
        staticPressurePsi: 65,
        residualPressurePsi: 42,
        testFlowGpm: 700,
      });

      const state = useAFSSStore.getState();
      expect(state.projectInput.supply.mode).toBe("MUNICIPAL");
      if (state.projectInput.supply.mode === "MUNICIPAL") {
        expect(state.projectInput.supply.additionalFlowTests).toHaveLength(1);
      }
      const multiEval = state.lastResult.payload!.equipment.municipalEvaluation!;
      expect(multiEval.testCount).toBe(2);
      expect(multiEval.governingTestIndex).toBe(1);
      expect(multiEval.availablePressureAtDemandPsi).toBeLessThan(primaryAvail);
    });
  });

  describe("2. Tier 2 PDF Report Sections in buildPdfReportBytes", () => {
    it("renders all Tier 2 sections cleanly while preserving all Tier 1 required text strings", async () => {
      const store = useAFSSStore.getState();
      store.setProjectMeta({
        title: "BGC High-Rise Tower Tier 2 Report",
        preparedByPme: "Engr. Maria Clara, PME",
        prcLicenseNo: "0098765",
        buildingStoreys: 12,
      });
      store.setHighestSprinklerElevFt(60);
      store.seedGraphFromIdealizedTree();

      const net = useAFSSStore.getState().projectInput.network;
      if (net.kind !== "graph") {
        throw new Error("Expected graph network");
      }
      const feedEdge = net.edges.find((e) => e.group === "FEED_MAIN");
      expect(feedEdge).toBeDefined();

      // Undersize unlocked feed main so Auto-Sizer resizes it cleanly
      store.updateGraphEdge(feedEdge!.id, {
        nominalIn: "1",
        isSizeLocked: false,
      });
      store.addGraphEdgeFitting(feedEdge!.id, "ELBOW_90", 2);
      store.setAutoSizeUnlockedEdges(true);
      store.toggleRiserValveId("RPZ_BACKFLOW");
      store.toggleRiserValveId("WET_ALARM_CHECK");
      store.setStandpipeConfig({
        enabled: true,
        standpipeCount: 2,
        standpipeClass: "CLASS_I",
        fullySprinklered: true,
      });
      store.setSuctionConfig({
        staticLiftFt: 4,
        suctionPipeLengthFt: 25,
        tankAspectRatio: 2.0,
        tankEffectiveDepthFt: 10.0,
        tankFreeboardPct: 10,
      });
      store.setFluidPreset("PROPYLENE_GLYCOL_38PCT_20F", { antifreezeVolumeGal: 65 });
      store.setFrictionModel("darcy-weisbach");
      store.setIncludeVelocityPressure(true);

      const finalState = useAFSSStore.getState();
      const input: ProjectInput = finalState.projectInput;
      const result = solve(input);
      expect(result.status).not.toBe("BLOCK");
      expect(result.payload).not.toBeNull();
      expect(result.payload?.standpipeDemand).toBeDefined();
      expect(result.payload?.valveLosses?.source).toBe("VALVE_CURVE");
      expect(result.payload?.npshEvaluation).toBeDefined();
      expect(result.payload?.cisternDimensions).toBeDefined();
      expect(result.payload?.autoSizerSummary?.resizedEdges.length).toBeGreaterThan(0);

      for (const unitSystem of ["SI", "US"] as const) {
        const pdfBytes = await buildPdfReportBytes(input, result, unitSystem);
        const pdfText = new TextDecoder("windows-1252").decode(pdfBytes);

        expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
        expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);

        // Tier 1 preserved strings
        expect(pdfText).toContain("PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL");
        expect(pdfText).toContain("Prepared by / PRC License No.");
        expect(pdfText).toContain("BGC High-Rise Tower Tier 2 Report");
        expect(pdfText).toContain("0098765");
        expect(pdfText).toContain("H_1_1");
        expect(pdfText).toContain("R_BASE");
        expect(pdfText).toContain("NFPA 13 (2022)");
        expect(pdfText).toContain("NFPA 20 (2022)");
        expect(pdfText).toContain("NFPA 22 (2023)");
        expect(pdfText).toContain("RA 9514 RIRR (2019)");

        // Tier 2 sections
        expect(pdfText).toContain("COMBINED STANDPIPE DEMAND");
        expect(pdfText).toContain("NFPA 14");
        expect(pdfText).toContain("MANUFACTURER VALVE & BACKFLOW CURVE BREAKDOWN");
        expect(pdfText).toContain("RPZ_BACKFLOW");
        expect(pdfText).toContain("WET_ALARM_CHECK");
        expect(pdfText).toContain("PUMP SUCTION NPSHa vs. NPSHr & NFPA 22 CISTERN DIMENSIONS");
        expect(pdfText).toContain("L x W x H");
        expect(pdfText).toContain("Freeboard:");
        expect(pdfText).toContain("Vortex Plate Min Width:");
        expect(pdfText).toContain("Darcy-Weisbach");
        expect(pdfText).toContain("PROPYLENE_GLYCOL_38PCT_20F");
        expect(pdfText).toContain("Velocity Pressure Pv: ACTIVE");
        expect(pdfText).toContain("AUTO-SIZER SUMMARY");
        expect(pdfText).toContain("CONVERGED");
        expect(pdfText).toContain(feedEdge!.id);
      }
    });
  });
});
