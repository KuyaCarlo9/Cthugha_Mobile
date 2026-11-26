import { beforeEach, describe, expect, it } from "vitest";
import { solve } from "../../src/engine";
import { buildPdfReportBytes } from "../../src/export/PdfReportDocument";
import {
  parseProjectFromJson,
  readProjectJsonFile,
  serializeProjectToJson,
} from "../../src/export/projectJsonIo";
import type { ProjectInput } from "../../src/schema/afss.schema";
import { computeOverrideCount, DEFAULT_PROJECT_INPUT, useAFSSStore } from "../../src/store/useAFSSStore";

describe("L2-GUARDED Store, JSON IO & PDF Report Export (GM-03, GM-26, E2E-04, E2E-06, E2E-07, E2E-08)", () => {
  beforeEach(() => {
    useAFSSStore.getState().resetToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
  });

  describe("1. useAFSSStore canonical US state & lossless SI <-> US toggle", () => {
    it("initializes in SI display mode with READY status and 0 overrides", () => {
      const state = useAFSSStore.getState();
      expect(state.displayUnitSystem).toBe("SI");
      expect(state.inputReadiness).toBe("READY");
      expect(state.missingFields).toEqual([]);
      expect(state.overrideCount).toBe(0);
      expect(state.projectInput).toEqual(DEFAULT_PROJECT_INPUT);
      expect(state.lastResult).not.toBeNull();
      expect(state.lastResult?.status).toBe("OK");
    });

    it("toggling SI <-> US never mutates projectInput or lastResult.inputHash", () => {
      const store = useAFSSStore.getState();
      store.setHighestSprinklerElevFt(45.123456);
      store.setMainRunFt(180.987654);
      store.setKFactor(8.0);
      store.setProjectMeta({
        title: "Cebu Logistics Hub",
        preparedByPme: "Engr. Maria Santos",
        prcLicenseNo: "0054321",
      });

      const snapshotBefore = structuredClone(useAFSSStore.getState().projectInput);
      const resultBefore = structuredClone(useAFSSStore.getState().lastResult);
      expect(resultBefore).not.toBeNull();

      for (let i = 0; i < 10; i++) {
        useAFSSStore.getState().setDisplayUnitSystem("US");
        expect(useAFSSStore.getState().displayUnitSystem).toBe("US");
        expect(useAFSSStore.getState().projectInput).toEqual(snapshotBefore);
        expect(useAFSSStore.getState().lastResult?.inputHash).toBe(resultBefore?.inputHash);
        expect(useAFSSStore.getState().lastResult).toEqual(resultBefore);

        useAFSSStore.getState().setDisplayUnitSystem("SI");
        expect(useAFSSStore.getState().displayUnitSystem).toBe("SI");
        expect(useAFSSStore.getState().projectInput).toEqual(snapshotBefore);
        expect(useAFSSStore.getState().lastResult?.inputHash).toBe(resultBefore?.inputHash);
        expect(useAFSSStore.getState().lastResult).toEqual(resultBefore);
      }
    });
  });

  describe("2. Conditional AWAITING_REQUIRED_INPUT transitions (QR & Municipal modes)", () => {
    it("transitions to AWAITING_REQUIRED_INPUT when QR is checked without ceilingHeightFt, then READY once filled", () => {
      useAFSSStore.getState().setQuickResponse(true);

      let state = useAFSSStore.getState();
      expect(state.projectInput.isQuickResponse).toBe(true);
      expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
      expect(state.missingFields).toContain("ceilingHeightFt");
      expect(state.lastResult?.payload ?? null).toBeNull();

      useAFSSStore.getState().setCeilingHeightFt(14.0);
      state = useAFSSStore.getState();
      expect(state.inputReadiness).toBe("READY");
      expect(state.missingFields).toEqual([]);
      expect(state.lastResult).not.toBeNull();
      expect(state.lastResult?.payload?.remoteArea.qrReductionPct).toBeCloseTo(34.0, 9);

      // Clearing ceiling height while QR is still checked returns to AWAITING_REQUIRED_INPUT
      useAFSSStore.getState().setCeilingHeightFt(undefined);
      state = useAFSSStore.getState();
      expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
      expect(state.lastResult?.payload ?? null).toBeNull();

      // Unchecking QR restores READY state
      useAFSSStore.getState().setQuickResponse(false);
      state = useAFSSStore.getState();
      expect(state.inputReadiness).toBe("READY");
      expect(state.lastResult).not.toBeNull();
    });

    it("auto-disables QR when switching to dry-pipe or Extra Hazard", () => {
      useAFSSStore.getState().setQuickResponse(true);
      useAFSSStore.getState().setCeilingHeightFt(15);
      expect(useAFSSStore.getState().projectInput.isQuickResponse).toBe(true);

      useAFSSStore.getState().setSystemType("dry");
      expect(useAFSSStore.getState().projectInput.isQuickResponse).toBe(false);
      expect(useAFSSStore.getState().inputReadiness).toBe("READY");

      // Attempting to re-enable QR on dry pipe is ignored
      useAFSSStore.getState().setQuickResponse(true);
      expect(useAFSSStore.getState().projectInput.isQuickResponse).toBe(false);
    });

    it("transitions to AWAITING_REQUIRED_INPUT in MUNICIPAL mode until all 3 flow-test fields are positive", () => {
      useAFSSStore.getState().setSupplyMode("MUNICIPAL");

      let state = useAFSSStore.getState();
      expect(state.supplyMode).toBe("MUNICIPAL");
      expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
      expect(state.missingFields).toEqual(["staticPressurePsi", "residualPressurePsi", "testFlowGpm"]);

      useAFSSStore.getState().setMunicipalField("staticPressurePsi", 85);
      useAFSSStore.getState().setMunicipalField("residualPressurePsi", 65);
      state = useAFSSStore.getState();
      expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
      expect(state.missingFields).toEqual(["testFlowGpm"]);

      useAFSSStore.getState().setMunicipalField("testFlowGpm", 1000);
      state = useAFSSStore.getState();
      expect(state.inputReadiness).toBe("READY");
      expect(state.missingFields).toEqual([]);
      expect(state.projectInput.supply.mode).toBe("MUNICIPAL");
      expect(state.lastResult).not.toBeNull();
      expect(state.lastResult?.payload?.equipment.municipalEvaluation).not.toBeNull();

      // Switching back to PUMP_AND_TANK keeps READY state
      useAFSSStore.getState().setSupplyMode("PUMP_AND_TANK");
      state = useAFSSStore.getState();
      expect(state.supplyMode).toBe("PUMP_AND_TANK");
      expect(state.projectInput.supply.mode).toBe("PUMP_AND_TANK");
      expect(state.inputReadiness).toBe("READY");
      expect(state.lastResult).not.toBeNull();
    });
  });

  describe("3. L2/L3 override counter & per-field / full reset", () => {
    it("accurately increments overrideCount and decrements on per-field reset", () => {
      const store = useAFSSStore.getState();
      expect(useAFSSStore.getState().overrideCount).toBe(0);

      store.setDesignDensityOverride(0.18);
      expect(useAFSSStore.getState().overrideCount).toBe(1);

      store.setFittingMultiplier(1.15);
      expect(useAFSSStore.getState().overrideCount).toBe(2);

      store.setPipeGroupOverride("feedMainNominalIn", "6");
      expect(useAFSSStore.getState().overrideCount).toBe(3);

      store.setKFactor(11.2);
      expect(useAFSSStore.getState().overrideCount).toBe(4);

      store.setSafetyMarginMode("FIXED_PSI");
      store.setCustomSafetyMarginPsi(15);
      expect(useAFSSStore.getState().overrideCount).toBe(5);
      expect(computeOverrideCount(useAFSSStore.getState().projectInput)).toBe(5);

      // Per-field resets
      useAFSSStore.getState().setDesignDensityOverride(undefined);
      expect(useAFSSStore.getState().overrideCount).toBe(4);

      useAFSSStore.getState().setFittingMultiplier(1.2);
      expect(useAFSSStore.getState().overrideCount).toBe(3);

      useAFSSStore.getState().setPipeGroupOverride("feedMainNominalIn", undefined);
      expect(useAFSSStore.getState().overrideCount).toBe(2);

      useAFSSStore.getState().setKFactor(5.6);
      expect(useAFSSStore.getState().overrideCount).toBe(1);

      useAFSSStore.getState().setSafetyMarginMode("AUTO_MAX_10PSI_10PCT");
      expect(useAFSSStore.getState().overrideCount).toBe(0);
    });

    it("resetToDefaults clears all overrides, drafts, and modal/drawer state", () => {
      const store = useAFSSStore.getState();
      store.setHazardClass("EH1");
      store.setKFactor(11.2);
      store.setDesignDensityOverride(0.35);
      store.setL2DrawerOpen(true);
      store.setSupplyMode("MUNICIPAL");
      store.setMunicipalField("staticPressurePsi", 75);

      useAFSSStore.getState().resetToDefaults();

      const state = useAFSSStore.getState();
      expect(state.projectInput).toEqual(DEFAULT_PROJECT_INPUT);
      expect(state.supplyMode).toBe("PUMP_AND_TANK");
      expect(state.municipalDraft).toEqual({});
      expect(state.overrideCount).toBe(0);
      expect(state.isL2DrawerOpen).toBe(false);
      expect(state.isRirrModalOpen).toBe(false);
      expect(state.inputReadiness).toBe("READY");
      expect(state.lastResult?.status).toBe("OK");
    });
  });

  describe("4. projectJsonIo lossless export/import round-trip", () => {
    it("exports and re-imports complex ProjectInput with byte-identical AFSSResult", async () => {
      const store = useAFSSStore.getState();
      store.setProjectMeta({
        title: "Makati Tower B",
        preparedByPme: "Engr. Jose Rizal, PME",
        prcLicenseNo: "0077889",
        buildingStoreys: 6,
        rirrOccupancyCode: "BUSINESS",
      });
      store.setHazardClass("OH2");
      store.setQuickResponse(true);
      store.setCeilingHeightFt(16.0);
      store.setSlopedCeiling(true);
      store.setKFactor(8.0);
      store.setPipeMaterialId("BLACK_STEEL_SCH10");
      store.setInsideHoseAllowanceGpm(50);
      store.setFittingMultiplier(1.15);
      store.setSupplyMode("MUNICIPAL");
      store.setMunicipalField("staticPressurePsi", 82.5);
      store.setMunicipalField("residualPressurePsi", 58.25);
      store.setMunicipalField("testFlowGpm", 1150);

      const exportedInput: ProjectInput = structuredClone(useAFSSStore.getState().projectInput);
      const expectedResult = structuredClone(useAFSSStore.getState().lastResult);
      expect(expectedResult).not.toBeNull();

      const jsonText = serializeProjectToJson(exportedInput);
      const parsedBack = parseProjectFromJson(jsonText);
      expect(parsedBack).toEqual(exportedInput);

      // Verify File reader path as well
      const mockFile = { text: async () => jsonText } as unknown as File;
      const parsedFromFile = await readProjectJsonFile(mockFile);
      expect(parsedFromFile).toEqual(exportedInput);

      // Reset store to defaults, then import back into store
      useAFSSStore.getState().resetToDefaults();
      expect(useAFSSStore.getState().projectInput).toEqual(DEFAULT_PROJECT_INPUT);

      const importOutcome = useAFSSStore.getState().importProjectInput(jsonText);
      expect(importOutcome).toEqual({ ok: true });

      const restoredState = useAFSSStore.getState();
      expect(restoredState.projectInput).toEqual(exportedInput);
      expect(restoredState.supplyMode).toBe("MUNICIPAL");
      expect(restoredState.municipalDraft).toEqual({
        staticPressurePsi: 82.5,
        residualPressurePsi: 58.25,
        testFlowGpm: 1150,
      });
      expect(restoredState.inputReadiness).toBe("READY");
      expect(restoredState.lastResult?.inputHash).toBe(expectedResult?.inputHash);
      expect(restoredState.lastResult).toEqual(expectedResult);
    });

    it("rejects malformed JSON and unsupported schemaVersion cleanly without corrupting store", () => {
      const before = useAFSSStore.getState().projectInput;
      const badJsonRes = useAFSSStore.getState().importProjectInput("{ invalid json");
      expect(badJsonRes.ok).toBe(false);

      const badVersionRes = useAFSSStore
        .getState()
        .importProjectInput(JSON.stringify({ ...before, schemaVersion: 99 }));
      expect(badVersionRes.ok).toBe(false);
      expect(useAFSSStore.getState().projectInput).toEqual(before);
    });
  });

  describe("5. PdfReportDocument uncompressed PDF 1.4 text & watermark verification", () => {
    it("generates deterministic uncompressed PDF bytes with all required sections and conditional watermark", async () => {
      const cleanInput: ProjectInput = {
        ...DEFAULT_PROJECT_INPUT,
        projectMeta: {
          title: "GLD-01 Clean Commercial Project",
          preparedByPme: "Engr. Juan Dela Cruz, PME",
          prcLicenseNo: "0012345",
        },
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 45.0,
          mainRunFt: 180.0,
          pipeGroupOverrides: {},
        },
      };
      const cleanResult = solve(cleanInput);
      expect(cleanResult.status).toBe("OK");

      const bytesA = await buildPdfReportBytes(cleanInput, cleanResult, "SI");
      const bytesB = await buildPdfReportBytes(cleanInput, cleanResult, "SI");
      expect(bytesA).toEqual(bytesB);

      const textClean = new TextDecoder("windows-1252").decode(bytesA);
      expect(textClean.startsWith("%PDF-1.4")).toBe(true);
      expect(textClean.trimEnd().endsWith("%%EOF")).toBe(true);
      expect(textClean).toContain("PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL");
      expect(textClean).toContain("Prepared by / PRC License No.");
      expect(textClean).toContain("GLD-01 Clean Commercial Project");
      expect(textClean).toContain("0012345");
      expect(textClean).toContain(cleanResult.engineVersion);
      expect(textClean).toContain(cleanResult.standardsEditionHash);
      expect(textClean).toContain(cleanResult.inputHash);
      expect(textClean).toContain("H_1_1");
      expect(textClean).toContain("J_1");
      expect(textClean).toContain("R_BASE");
      expect(textClean).toContain("NFPA 13 (2022)");
      expect(textClean).toContain("NFPA 20 (2022)");
      expect(textClean).toContain("NFPA 22 (2023)");
      expect(textClean).toContain("RA 9514 RIRR (2019)");
      expect(textClean).not.toContain("WARNING: OVERRIDES / HEURISTICS ACTIVE");

      // Now trigger a WARN / Override state and verify watermark is embedded
      const warnInput: ProjectInput = {
        ...cleanInput,
        designDensityGpmPerFt2Override: 0.18,
      };
      const warnResult = solve(warnInput);
      expect(warnResult.status).toBe("WARN");

      const warnBytes = await buildPdfReportBytes(warnInput, warnResult, "US");
      const textWarn = new TextDecoder("windows-1252").decode(warnBytes);
      expect(textWarn).toContain("WARNING: OVERRIDES / HEURISTICS ACTIVE");
    });

    it("enforces GM-50 store state integrity (C6 layout reset, Live #2 water preset clear, H7 boundary seed)", () => {
      const store = useAFSSStore.getState();

      // C6: resetNetworkToIdealizedTree clears gridded layout & costOptimizeGrid
      store.applyPermitReadyPreset();
      expect(useAFSSStore.getState().projectInput.layout).toBe("gridded");
      useAFSSStore.getState().setCostOptimizeGrid(true);
      useAFSSStore.getState().resetNetworkToIdealizedTree();
      expect(useAFSSStore.getState().projectInput.network.kind).toBe("idealized-tree");
      expect(useAFSSStore.getState().projectInput.layout).toBe("tree");
      expect(useAFSSStore.getState().projectInput.costOptimizeGrid).toBe(false);

      // Live #2: Switching back to WATER_68F clears leftover antifreezeVolumeGal
      useAFSSStore.getState().setFluidPreset("PROPYLENE_GLYCOL_38PCT_20F");
      useAFSSStore.getState().setFluidCustom({ antifreezeVolumeGal: 80 });
      useAFSSStore.getState().setFluidPreset("WATER_68F");
      expect(useAFSSStore.getState().projectInput.fluid?.fluidType).toBe("WATER");
      expect(useAFSSStore.getState().projectInput.fluid?.antifreezeVolumeGal).toBe(0);

      // H7: openIn25DCanvas auto-seeds boundary on graph without boundaries, and addDefaultCanvasBoundary works
      useAFSSStore.getState().seedGraphFromIdealizedTree();
      useAFSSStore.getState().openIn25DCanvas();
      const seededNet = useAFSSStore.getState().projectInput.network;
      if (seededNet.kind !== "graph") throw new Error("Expected graph");
      expect((seededNet.boundaries ?? []).length).toBeGreaterThan(0);

      useAFSSStore.getState().resetToDefaults();
      useAFSSStore.getState().seedGraphFromIdealizedTree();
      useAFSSStore.getState().addDefaultCanvasBoundary();
      const manualNet = useAFSSStore.getState().projectInput.network;
      if (manualNet.kind !== "graph") throw new Error("Expected graph");
      expect(manualNet.boundaries?.[0]?.id).toBe("ROOM_1");
    });
  });
});
