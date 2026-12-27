import { beforeEach, describe, expect, it } from "vitest";
import { AFSSResultSchema, ProjectInputSchema } from "../../src/schema/afss.schema";
import { LocalOnlyCloudSyncAdapter, ProjectLibraryStorage } from "../../src/storage/projectLibrary";
import { useAFSSStore } from "../../src/store/useAFSSStore";

describe("Tier 4 Store Actions & Local-First Project Library (GM-43..GM-48)", () => {
  beforeEach(() => {
    useAFSSStore.getState().resetAllToDefaults();
  });

  describe("1. Cold-load invariants & Tier 4 store actions", () => {
    it("starts on schemaVersion 5 with collapsed Tier 4 drawer, overrideCount === 0, and preliminary banner", () => {
      const s = useAFSSStore.getState();
      expect(s.projectInput.schemaVersion).toBe(5);
      expect(s.isTier4DrawerOpen).toBe(false);
      expect(s.overrideCount).toBe(0);
      expect(s.lastResult.positioningBanner).toBe(
        "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      );
    });

    it("seedGriddedNetwork + setCostOptimizeGrid produces converged Newton-Raphson loop summary", () => {
      const store = useAFSSStore.getState();
      store.seedGriddedNetwork();
      store.setCostOptimizeGrid(true);

      const updated = useAFSSStore.getState();
      expect(updated.projectInput.layout).toBe("gridded");
      expect(updated.projectInput.network.kind).toBe("graph");
      expect(updated.projectInput.costOptimizeGrid).toBe(true);
      expect(AFSSResultSchema.safeParse(updated.lastResult).success).toBe(true);
      expect(updated.lastResult.status).not.toBe("BLOCK");
      expect(updated.lastResult.payload?.griddedSolverSummary?.converged).toBe(true);
      expect(updated.lastResult.payload?.griddedSolverSummary?.costOptimized).toBe(true);
      expect(updated.lastResult.payload?.boqSummary?.totalSprinklerHeads).toBe(8);
    });

    it("setStorageConfig enables STORAGE_OVER_12FT ESFR without triggering BLOCK_STORAGE_OVER_12FT", () => {
      useAFSSStore.getState().setStorageConfig({
        enabled: true,
        protectionMode: "ESFR",
        commodityClass: "GROUP_A_PLASTIC",
        arrangement: "SINGLE_DOUBLE_ROW_RACK",
        storageHeightFt: 30,
        ceilingHeightFt: 35,
      });

      const updated = useAFSSStore.getState();
      expect(updated.projectInput.hazardClass).toBe("STORAGE_OVER_12FT");
      expect(updated.lastResult.status).not.toBe("BLOCK");
      expect(updated.lastResult.payload?.storageDemand?.protectionMode).toBe("ESFR");
    });

    it("setMultiPumpConfig & setHighRisePrvConfig compute parallel pumps, drivers, churn relief, and PRV zones", () => {
      const store = useAFSSStore.getState();
      store.setHighestSprinklerElevFt(280);
      store.setMultiPumpConfig({
        enabled: true,
        dutyPumpCount: 3,
        includeStandbyPump: true,
        driverType: "DIESEL",
      });
      store.setHighRisePrvConfig({
        enabled: true,
        maxZoneWorkingPressurePsi: 175,
        zoneHeightFt: 140,
      });

      const payload = useAFSSStore.getState().lastResult.payload!;
      expect(payload.multiPumpSummary?.dutyPumpCount).toBe(3);
      expect(payload.driverSizing?.driverType).toBe("DIESEL");
      expect(payload.driverSizing?.totalDieselFuelTankGal).toBeGreaterThan(0);
      expect(payload.churnReliefSummary).toBeDefined();
      expect(payload.prvZoneSchedule?.length).toBeGreaterThanOrEqual(2);
    });

    it("applyPermitReadyPreset seeds hydraulic benchmark and keeps PERMIT locked until PME attestation", () => {
      useAFSSStore.getState().applyPermitReadyPreset();
      let s = useAFSSStore.getState();
      expect(s.lastResult.status).toBe("OK");
      expect(s.lastResult.positioningBanner).toBe(
        "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
      );
      expect(s.lastResult.payload?.permitSubmittalStatus?.eligible).toBe(false);

      useAFSSStore.getState().setProjectMeta({
        preparedByPme: "Engr. Juan Dela Cruz, PME",
        prcLicenseNo: "PME-123456",
      });
      useAFSSStore.getState().setPermitSubmittal({
        ra9514ClausesVerifiedByPme: true,
      });
      s = useAFSSStore.getState();
      expect(s.lastResult.positioningBanner).toBe("PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT");
      expect(s.lastResult.payload?.permitSubmittalStatus?.eligible).toBe(true);
    });
  });

  describe("2. Local-First ProjectLibraryStorage CRUD & v1->v5 migration", () => {
    it("saves, lists, renames, duplicates, exports, and deletes projects deterministically", async () => {
      const lib = new ProjectLibraryStorage(new LocalOnlyCloudSyncAdapter());
      expect(lib.syncAdapter.kind).toBe("local-only");
      expect(lib.syncAdapter.isEnabled).toBe(false);

      const v1Legacy = ProjectInputSchema.parse({
        schemaVersion: 1,
        hazardClass: "OH1",
        systemType: "wet",
        projectMeta: { title: "Legacy Depot Study", preparedByPme: "Engr. A", prcLicenseNo: "1234" },
        network: { kind: "idealized-tree", highestSprinklerElevFt: 30, mainRunFt: 120 },
        supply: { mode: "PUMP_AND_TANK", minSuctionPressurePsi: 0, allowableLeakageGalPer10Min: 10 },
      });

      const saved = await lib.saveProject(v1Legacy);
      expect(saved.schemaVersion).toBe(5);
      expect(saved.title).toBe("Legacy Depot Study");

      const renamed = await lib.renameProject(saved.id, "Renamed Depot Tower");
      expect(renamed?.title).toBe("Renamed Depot Tower");

      const copy = await lib.duplicateProject(saved.id);
      expect(copy?.title).toBe("Renamed Depot Tower (Copy)");
      expect(copy?.id).not.toBe(saved.id);

      const exported = await lib.exportProjectJson(saved.id);
      expect(exported).toContain('"schemaVersion": 5');

      const all = await lib.listProjects();
      expect(all.some((r) => r.id === saved.id)).toBe(true);
      expect(all.some((r) => r.id === copy!.id)).toBe(true);

      expect(await lib.deleteProject(saved.id)).toBe(true);
      expect(await lib.deleteProject(copy!.id)).toBe(true);
      expect(await lib.getProject(saved.id)).toBeNull();
    });
  });
});
