// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  downloadProjectJsonFile,
  parseProjectFromJson,
  readProjectJsonFile,
  serializeProjectToJson,
} from "../../src/export/projectJsonIo";
import { AFSS_STORAGE_KEY, useAFSSStore } from "../../src/store/useAFSSStore";

function installMemoryStorageIfMissing(): void {
  const existing = window.localStorage;
  if (existing && typeof existing.clear === "function") {
    return;
  }
  const map = new Map<string, string>();
  const memoryStorage: Storage = {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, String(value));
    },
  };
  Object.defineProperty(window, "localStorage", {
    value: memoryStorage,
    configurable: true,
    writable: true,
  });
}

describe("useAFSSStore & projectJsonIo", () => {
  beforeAll(() => {
    installMemoryStorageIfMissing();
  });

  beforeEach(() => {
    window.localStorage.clear();
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
    useAFSSStore.getState().setActiveMobileTab("INPUTS");
    useAFSSStore.getState().setL2DrawerOpen(false);
    useAFSSStore.getState().setL3ExpertOpen(false);
    useAFSSStore.getState().setRirrModalOpen(false);
  });

  it("initializes with OH1 defaults, SI display unit system, READY state, and attaches window.__AFSS_STORE__", () => {
    const state = useAFSSStore.getState();

    expect((window as unknown as { __AFSS_STORE__: unknown }).__AFSS_STORE__).toBe(useAFSSStore);
    expect(state.displayUnitSystem).toBe("SI");
    expect(state.inputReadiness).toBe("READY");
    expect(state.missingFields).toEqual([]);
    expect(state.overrideCount).toBe(0);
    expect(state.activeMobileTab).toBe("INPUTS");
    expect(state.isL2DrawerOpen).toBe(false);
    expect(state.isL3ExpertOpen).toBe(false);
    expect(state.isRirrModalOpen).toBe(false);

    expect(state.projectInput.hazardClass).toBe("OH1");
    expect(state.projectInput.systemType).toBe("wet");
    expect(state.projectInput.isQuickResponse).toBe(false);
    expect(state.projectInput.isSlopedCeilingOver2In12).toBe(false);
    expect(state.projectInput.supply).toEqual({
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    });
    if (state.projectInput.network.kind === "idealized-tree") {
      expect(state.projectInput.network.highestSprinklerElevFt).toBeCloseTo(12.0 / 0.3048, 12);
      expect(state.projectInput.network.mainRunFt).toBeCloseTo(55.0 / 0.3048, 12);
    } else {
      expect.unreachable("Expected idealized-tree network");
    }

    expect(state.lastResult.status).toBe("OK");
    expect(state.lastResult.payload?.equipment.ratedFlowGpm).toBe(750);
  });

  it("toggles displayUnitSystem 10+ times with byte-identical inputHash and hydraulicSteps (E2E-04)", () => {
    const store = useAFSSStore.getState();
    store.setHighestSprinklerElevFt(45.123456);
    store.setMainRunFt(180.654321);

    const baselineInput = useAFSSStore.getState().projectInput;
    const baselineResult = useAFSSStore.getState().lastResult;
    const baselineHash = baselineResult.inputHash;
    const baselinePressures = baselineResult.payload?.hydraulicSteps.map((s) => s.upstreamTotalPressurePsi);

    for (let i = 0; i < 12; i++) {
      useAFSSStore.getState().setDisplayUnitSystem(i % 2 === 0 ? "US" : "SI");
    }

    const afterState = useAFSSStore.getState();
    expect(afterState.projectInput).toBe(baselineInput);
    expect(afterState.lastResult).toBe(baselineResult);
    expect(afterState.lastResult.inputHash).toBe(baselineHash);
    expect(afterState.lastResult.payload?.hydraulicSteps.map((s) => s.upstreamTotalPressurePsi)).toEqual(
      baselinePressures,
    );
  });

  it("handles Quick-Response ceiling height readiness transitions and dry-pipe QR prohibition", () => {
    useAFSSStore.getState().setQuickResponse(true);
    let state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
    expect(state.missingFields).toContain("ceilingHeightFt");

    useAFSSStore.getState().setCeilingHeightFt(0);
    state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");

    useAFSSStore.getState().setCeilingHeightFt(Number.NaN);
    state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");

    useAFSSStore.getState().setCeilingHeightFt(16);
    state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("READY");
    expect(state.missingFields).toEqual([]);
    expect(state.lastResult.payload?.remoteArea.qrReductionPct).toBeCloseTo(31.0, 9);

    // Dry pipe auto-unchecks QR
    useAFSSStore.getState().setSystemType("dry");
    state = useAFSSStore.getState();
    expect(state.projectInput.isQuickResponse).toBe(false);
    expect(state.inputReadiness).toBe("READY");
  });

  it("handles Municipal supply draft & AWAITING_REQUIRED_INPUT transitions", () => {
    useAFSSStore.getState().setWaterSupplyMode("MUNICIPAL");
    let state = useAFSSStore.getState();
    expect(state.projectInput.supply.mode).toBe("MUNICIPAL");
    expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
    expect(state.missingFields).toEqual(["staticPressurePsi", "residualPressurePsi", "testFlowGpm"]);

    useAFSSStore.getState().setMunicipalTestData({ staticPressurePsi: 85 });
    state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
    expect(state.missingFields).toEqual(["residualPressurePsi", "testFlowGpm"]);

    useAFSSStore.getState().setMunicipalTestData({ residualPressurePsi: 65, testFlowGpm: 1000 });
    state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("READY");
    expect(state.missingFields).toEqual([]);
    expect(state.lastResult.payload?.equipment.municipalEvaluation?.passesWithMargin).toBe(true);

    // Pre-populated via setMunicipalTestData before switching mode transitions immediately to READY
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setMunicipalTestData({
      staticPressurePsi: 90,
      residualPressurePsi: 70,
      testFlowGpm: 1200,
    });
    expect(useAFSSStore.getState().projectInput.supply.mode).toBe("PUMP_AND_TANK");
    useAFSSStore.getState().setWaterSupplyMode("MUNICIPAL");
    state = useAFSSStore.getState();
    expect(state.inputReadiness).toBe("READY");
    expect(state.projectInput.supply.mode).toBe("MUNICIPAL");
  });

  it("tracks L2/L3 overrideCount accurately and supports per-field reset", () => {
    expect(useAFSSStore.getState().overrideCount).toBe(0);

    useAFSSStore.getState().setDesignDensityOverride(0.18);
    useAFSSStore.getState().setHeuristic("fittingMultiplier", 1.15);
    expect(useAFSSStore.getState().overrideCount).toBe(2);

    useAFSSStore.getState().setPipeGroupOverride("riserNominalIn", "6");
    useAFSSStore.getState().setCFactorOverride(130);
    useAFSSStore.getState().setNitrogenGenerator(true);
    expect(useAFSSStore.getState().overrideCount).toBe(5);

    useAFSSStore.getState().resetFieldToDefault("designDensityGpmPerFt2Override");
    expect(useAFSSStore.getState().overrideCount).toBe(4);

    useAFSSStore.getState().resetFieldToDefault("fittingMultiplier");
    useAFSSStore.getState().resetFieldToDefault("riserNominalIn");
    useAFSSStore.getState().resetFieldToDefault("cFactorOverride");
    useAFSSStore.getState().resetFieldToDefault("hasListedNitrogenGenerator98Pct");
    expect(useAFSSStore.getState().overrideCount).toBe(0);
  });

  it("applies RIRR occupancy selection, projectMeta, concealed space, and persists/restores via localStorage", async () => {
    useAFSSStore.getState().setRirrModalOpen(true);
    useAFSSStore.getState().applyRirrOccupancySelection("MERCANTILE");
    const state = useAFSSStore.getState();
    expect(state.projectInput.hazardClass).toBe("OH2");
    expect(state.projectInput.projectMeta.rirrOccupancyCode).toBe("MERCANTILE");
    expect(state.isRirrModalOpen).toBe(false);

    useAFSSStore.getState().setProjectMeta({
      title: "Cebu Logistics Hub",
      preparedByPme: "Engr. Maria Santos",
      prcLicenseNo: "0098765",
    });
    useAFSSStore.getState().setBuildingStoreys(5);
    expect(
      useAFSSStore.getState().lastResult.flags.some((f) => f.code === "WARN_STANDPIPE_NOT_INCLUDED_TIER1"),
    ).toBe(true);

    const rawStored = window.localStorage.getItem(AFSS_STORAGE_KEY);
    expect(rawStored).not.toBeNull();
    expect(rawStored).toContain("Cebu Logistics Hub");

    // Verify startup restoration from localStorage
    vi.resetModules();
    const { useAFSSStore: reloadedStore } = await import("../../src/store/useAFSSStore");
    expect(reloadedStore.getState().projectInput.projectMeta.title).toBe("Cebu Logistics Hub");
    expect(reloadedStore.getState().projectInput.hazardClass).toBe("OH2");

    useAFSSStore.getState().setConcealedSpace(true);
    expect(useAFSSStore.getState().lastResult.status).toBe("BLOCK");
  });

  it("serializes, parses, downloads, and reads .afss.json project files with lossless AFSSResult", async () => {
    useAFSSStore.getState().setHazardClass("OH2");
    useAFSSStore.getState().setKFactor(8.0);
    useAFSSStore.getState().setHighestSprinklerElevFt(45);
    useAFSSStore.getState().setMainRunFt(180);
    useAFSSStore.getState().setProjectMeta({ title: "Makati Office Tower" });

    const originalInput = useAFSSStore.getState().projectInput;
    const originalResult = useAFSSStore.getState().lastResult;

    const jsonText = serializeProjectToJson(originalInput);
    const parsedInput = parseProjectFromJson(jsonText);

    useAFSSStore.getState().resetAllToDefaults();
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH1");

    useAFSSStore.getState().loadProjectInput(parsedInput);
    expect(useAFSSStore.getState().lastResult).toEqual(originalResult);

    // Test browser download & File upload helpers
    vi.useFakeTimers();
    const createObjectURL = vi.fn(() => "blob:mock-url");
    const revokeObjectURL = vi.fn();
    vi.stubGlobal("URL", { ...URL, createObjectURL, revokeObjectURL });
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    downloadProjectJsonFile(originalInput);
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(revokeObjectURL).toHaveBeenCalledWith("blob:mock-url");
    vi.useRealTimers();

    const mockFile = new File([jsonText], "makati-office-tower.afss.json", {
      type: "application/json",
    });
    const readBack = await readProjectJsonFile(mockFile);
    expect(readBack).toEqual(originalInput);

    vi.unstubAllGlobals();
    clickSpy.mockRestore();
  });
});
