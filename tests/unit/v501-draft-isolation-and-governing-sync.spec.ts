import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { evaluateMultiFloorEnvelope } from "../../src/engine/index";
import { defaultProjectLibrary } from "../../src/storage/projectLibrary";
import { inferSavedProjectMode } from "../../src/store/slices/modeDraftPersistence";
import { createDefaultFloor1F } from "../../src/store/slices/multiFloorRoomsSlice";
import {
  createDefaultFloorPlanProjectInput,
  createDefaultProjectInput,
  useAFSSStore,
} from "../../src/store/useAFSSStore";

const createdProjectIds: string[] = [];

function getSolvedPayload() {
  const result = useAFSSStore.getState().lastResult;
  expect(result.status).not.toBe("BLOCK");
  expect(result.payload).toBeDefined();
  if (!result.payload) {
    throw new Error("Expected a solved hydraulic payload.");
  }
  return result.payload;
}

function resetStoreToHome(): void {
  useAFSSStore.getState().resetAllToDefaults();
  useAFSSStore.setState({ appMode: "HOME", activeSavedProjectId: null });
}

describe("v5.0.1 draft isolation, governing hazard auto-sync & home mode routing", () => {
  beforeEach(() => {
    resetStoreToHome();
  });

  afterEach(async () => {
    while (createdProjectIds.length > 0) {
      const id = createdProjectIds.pop();
      if (id) {
        await defaultProjectLibrary.deleteProject(id);
      }
    }
    resetStoreToHome();
  });

  it("classifies idealized-tree without floors as QUICK_COMPUTE and graph or floors as FLOOR_PLAN", () => {
    const quickDefault = createDefaultProjectInput();
    expect(quickDefault.network.kind).toBe("idealized-tree");
    expect(quickDefault.floors).toBeUndefined();
    expect(inferSavedProjectMode(quickDefault)).toBe("QUICK_COMPUTE");

    const quickEmptyFloors = { ...createDefaultProjectInput(), floors: [] };
    expect(inferSavedProjectMode(quickEmptyFloors)).toBe("QUICK_COMPUTE");

    const treeWithFloor = {
      ...createDefaultProjectInput(),
      floors: [createDefaultFloor1F()],
    };
    expect(inferSavedProjectMode(treeWithFloor)).toBe("FLOOR_PLAN");

    const floorPlanDefault = createDefaultFloorPlanProjectInput();
    expect(floorPlanDefault.network.kind).toBe("graph");
    expect(inferSavedProjectMode(floorPlanDefault)).toBe("FLOOR_PLAN");

    const graphWithoutFloors = {
      ...createDefaultFloorPlanProjectInput(),
      floors: undefined,
    };
    expect(inferSavedProjectMode(graphWithoutFloors)).toBe("FLOOR_PLAN");
  });

  it("auto-syncs governing hazardClass to OH2 and raises demand when adding an OH2 room after LH", () => {
    const store = useAFSSStore.getState();
    store.setAppMode("FLOOR_PLAN");

    store.addRoomWithDetails({
      label: "Lobby",
      hazardClass: "LH",
      originXFt: 0,
      originYFt: 0,
      widthFt: 30,
      heightFt: 25,
    });

    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("LH");
    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBeNull();
    store.applyMultiFloorAutoLayout();
    const lhPayload = getSolvedPayload();

    store.addRoomWithDetails({
      label: "Mechanical Bay",
      hazardClass: "OH2",
      originXFt: 40,
      originYFt: 0,
      widthFt: 40,
      heightFt: 30,
    });

    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH2");
    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBeNull();
    store.applyMultiFloorAutoLayout();
    const oh2Payload = getSolvedPayload();

    expect(oh2Payload.demand.sprinklerFlowGpm).toBeGreaterThan(lhPayload.demand.sprinklerFlowGpm);
    expect(oh2Payload.equipment.ratedFlowGpm).toBeGreaterThan(lhPayload.equipment.ratedFlowGpm);
  });

  it("pins LH zone via setPinnedGoverningZoneKey and restores OH2 when reset to null", () => {
    const store = useAFSSStore.getState();
    store.setAppMode("FLOOR_PLAN");

    store.addRoomWithDetails({
      label: "Office Suite",
      hazardClass: "LH",
      originXFt: 0,
      originYFt: 0,
      widthFt: 28,
      heightFt: 22,
    });
    store.addRoomWithDetails({
      label: "Workshop",
      hazardClass: "OH2",
      originXFt: 36,
      originYFt: 0,
      widthFt: 40,
      heightFt: 28,
    });

    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH2");
    store.applyMultiFloorAutoLayout();
    const envelope = evaluateMultiFloorEnvelope(useAFSSStore.getState().projectInput);
    const lhZone = envelope.zoneComparisons.find((row) => row.hazardClass === "LH");
    expect(lhZone).toBeDefined();
    const oh2Payload = getSolvedPayload();

    store.setPinnedGoverningZoneKey(lhZone!.zoneKey);

    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("LH");
    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBe(lhZone!.zoneKey);
    const pinnedPayload = getSolvedPayload();
    expect(pinnedPayload.demand.sprinklerFlowGpm).toBeLessThan(oh2Payload.demand.sprinklerFlowGpm);

    store.setPinnedGoverningZoneKey(null);

    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH2");
    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBeNull();
    const restoredOh2Payload = getSolvedPayload();
    expect(restoredOh2Payload.demand.sprinklerFlowGpm).toBeCloseTo(oh2Payload.demand.sprinklerFlowGpm, 6);
  });

  it("clears pinnedGoverningZoneKey and syncs to the remaining worst-case zone when the pinned room is deleted", () => {
    const store = useAFSSStore.getState();
    store.setAppMode("FLOOR_PLAN");

    const lhRoomId = store.addRoomWithDetails({
      label: "Reception",
      hazardClass: "LH",
      originXFt: 0,
      originYFt: 0,
      widthFt: 25,
      heightFt: 20,
    });
    store.addRoomWithDetails({
      label: "Assembly Hall",
      hazardClass: "OH2",
      originXFt: 30,
      originYFt: 0,
      widthFt: 35,
      heightFt: 25,
    });

    const lhZone = evaluateMultiFloorEnvelope(useAFSSStore.getState().projectInput).zoneComparisons.find(
      (row) => row.hazardClass === "LH",
    );
    expect(lhZone).toBeDefined();
    store.setPinnedGoverningZoneKey(lhZone!.zoneKey);
    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBe(lhZone!.zoneKey);
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("LH");

    // Adding a higher-hazard room while LH is pinned should preserve the pin until deleted
    store.addRoomWithDetails({
      label: "Paint Booth",
      hazardClass: "EH1",
      originXFt: 70,
      originYFt: 0,
      widthFt: 30,
      heightFt: 25,
    });
    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBe(lhZone!.zoneKey);
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("LH");

    store.deleteRoom(lhRoomId);

    expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBeNull();
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("EH1");
  });

  it("isolates QUICK_COMPUTE and FLOOR_PLAN drafts across HOME navigation", () => {
    const store = useAFSSStore.getState();

    store.setAppMode("QUICK_COMPUTE");
    store.setHazardClass("EH1");
    store.setMainRunFt(260);
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("idealized-tree");
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("EH1");

    store.setAppMode("HOME");
    expect(useAFSSStore.getState().appMode).toBe("HOME");

    store.setAppMode("FLOOR_PLAN");
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("graph");
    const workshopId = store.addRoomWithDetails({
      label: "Workshop OH2",
      hazardClass: "OH2",
      originXFt: 0,
      originYFt: 0,
      widthFt: 35,
      heightFt: 25,
    });
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH2");

    store.setAppMode("HOME");
    expect(useAFSSStore.getState().appMode).toBe("HOME");

    store.setAppMode("QUICK_COMPUTE");
    const restoredQuick = useAFSSStore.getState().projectInput;
    expect(restoredQuick.network.kind).toBe("idealized-tree");
    expect(restoredQuick.hazardClass).toBe("EH1");
    if (restoredQuick.network.kind === "idealized-tree") {
      expect(restoredQuick.network.mainRunFt).toBe(260);
    }

    store.setAppMode("HOME");
    expect(useAFSSStore.getState().appMode).toBe("HOME");

    store.setAppMode("FLOOR_PLAN");
    const restoredFloorPlan = useAFSSStore.getState().projectInput;
    expect(restoredFloorPlan.network.kind).toBe("graph");
    expect(restoredFloorPlan.hazardClass).toBe("OH2");
    if (restoredFloorPlan.network.kind === "graph") {
      const room = restoredFloorPlan.network.boundaries?.find((r) => r.id === workshopId);
      expect(room).toBeDefined();
      expect(room?.label).toBe("Workshop OH2");
      expect(room?.hazardClass).toBe("OH2");
    }
  });

  it("openSavedProjectInMatchingMode opens a saved QUICK_COMPUTE project without overwriting the active FLOOR_PLAN draft", async () => {
    const store = useAFSSStore.getState();

    // Save a Quick Compute project to the local library
    store.setAppMode("QUICK_COMPUTE");
    store.setHazardClass("EH2");
    store.setMainRunFt(310);
    const savedQuick = await store.saveCurrentToLibrary("Saved Quick EH2");
    createdProjectIds.push(savedQuick.id);

    // Build an active Floor Plan draft
    store.setAppMode("FLOOR_PLAN");
    const draftRoomId = store.addRoomWithDetails({
      label: "Active FloorPlan Room",
      hazardClass: "OH2",
      originXFt: 10,
      originYFt: 15,
      widthFt: 32,
      heightFt: 24,
    });
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("graph");
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH2");

    // Open the saved Quick Compute project directly while FLOOR_PLAN is active
    const opened = await useAFSSStore.getState().openSavedProjectInMatchingMode(savedQuick.id);
    expect(opened).toBe(true);

    const afterOpen = useAFSSStore.getState();
    expect(afterOpen.appMode).toBe("QUICK_COMPUTE");
    expect(afterOpen.activeSavedProjectId).toBe(savedQuick.id);
    expect(afterOpen.projectInput.network.kind).toBe("idealized-tree");
    expect(afterOpen.projectInput.hazardClass).toBe("EH2");
    if (afterOpen.projectInput.network.kind === "idealized-tree") {
      expect(afterOpen.projectInput.network.mainRunFt).toBe(310);
    }

    // Returning to FLOOR_PLAN must preserve the previously active draft intact
    afterOpen.setAppMode("FLOOR_PLAN");
    const restored = useAFSSStore.getState();
    expect(restored.appMode).toBe("FLOOR_PLAN");
    expect(restored.projectInput.network.kind).toBe("graph");
    expect(restored.projectInput.hazardClass).toBe("OH2");
    if (restored.projectInput.network.kind === "graph") {
      const preservedRoom = restored.projectInput.network.boundaries?.find((r) => r.id === draftRoomId);
      expect(preservedRoom).toBeDefined();
      expect(preservedRoom?.label).toBe("Active FloorPlan Room");
      expect(preservedRoom?.hazardClass).toBe("OH2");
    }
  });
});
