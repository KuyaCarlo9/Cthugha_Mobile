import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import generalNotesTemplates from "../../src/data/catalogs/generalNotesTemplates.json";
import { solve, validateTreeDagTopology } from "../../src/engine/index";
import { generateMultiFloorAutoLayout } from "../../src/features/canvas/multiFloorAutoLayout";
import { AFSS_STORAGE_KEY, createDefaultProjectInput, useAFSSStore } from "../../src/store/useAFSSStore";

function installMemoryLocalStorage() {
  const data = new Map<string, string>();
  const mockStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value);
    },
    removeItem: (key: string) => {
      data.delete(key);
    },
    clear: () => {
      data.clear();
    },
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;

  vi.stubGlobal("window", { localStorage: mockStorage });
  return { mockStorage, data };
}

describe("T5-P2-E: v5 store slices & multi-floor auto-layout integration", () => {
  beforeEach(() => {
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setAppMode("HOME");
    useAFSSStore.getState().setFloorPlanStep("ROOMS");
    useAFSSStore.getState().setActiveFloorId(null);
    useAFSSStore.getState().setActiveDeliverableTab("BLUEPRINT");
    useAFSSStore.getState().dismissToast();
    useAFSSStore.getState().closeConfirmDialog();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  describe("mobileAppSlice", () => {
    it("switches app modes, floor plan steps, deliverable tabs, and handles confirm dialog flow", () => {
      const store = useAFSSStore.getState();

      expect(store.appMode).toBe("HOME");
      store.setAppMode("QUICK_COMPUTE");
      expect(useAFSSStore.getState().appMode).toBe("QUICK_COMPUTE");
      store.setAppMode("FLOOR_PLAN");
      expect(useAFSSStore.getState().appMode).toBe("FLOOR_PLAN");

      store.setFloorPlanStep("SPRINKLERS");
      expect(useAFSSStore.getState().floorPlanStep).toBe("SPRINKLERS");

      store.setActiveDeliverableTab("GENERAL_NOTES");
      expect(useAFSSStore.getState().activeDeliverableTab).toBe("GENERAL_NOTES");
      store.setActiveDeliverableTab("DETAILED_BOQ");
      expect(useAFSSStore.getState().activeDeliverableTab).toBe("DETAILED_BOQ");
      store.setActiveDeliverableTab("PROGRAM_OF_WORKS");
      expect(useAFSSStore.getState().activeDeliverableTab).toBe("PROGRAM_OF_WORKS");

      const onConfirm = vi.fn();
      store.openConfirmDialog({
        title: "Reset Plan",
        message: "Clear all rooms?",
        confirmLabel: "Reset",
        destructive: true,
        onConfirm,
      });
      expect(useAFSSStore.getState().pendingConfirmDialog?.title).toBe("Reset Plan");

      useAFSSStore.getState().closeConfirmDialog();
      expect(useAFSSStore.getState().pendingConfirmDialog).toBeNull();
      expect(onConfirm).not.toHaveBeenCalled();

      store.openConfirmDialog({
        title: "Delete Room",
        message: "Delete Lobby?",
        confirmLabel: "Delete",
        onConfirm,
      });
      useAFSSStore.getState().confirmPendingDialog();
      expect(useAFSSStore.getState().pendingConfirmDialog).toBeNull();
      expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it("shows toast banners and invokes undo callback", () => {
      const onUndo = vi.fn();
      useAFSSStore.getState().showToast({
        message: "Removed item",
        tone: "info",
        undoLabel: "Undo",
        onUndo,
      });

      const toast = useAFSSStore.getState().toastBanner;
      expect(toast).not.toBeNull();
      expect(toast?.message).toBe("Removed item");
      expect(toast?.tone).toBe("info");
      expect(toast?.undoLabel).toBe("Undo");

      toast?.onUndo?.();
      expect(onUndo).toHaveBeenCalledTimes(1);

      useAFSSStore.getState().dismissToast();
      expect(useAFSSStore.getState().toastBanner).toBeNull();
    });

    it("updates lastAutoSavedIso when persisting to localStorage", () => {
      const { mockStorage } = installMemoryLocalStorage();
      useAFSSStore.getState().setHazardClass("OH2");
      const raw = mockStorage.getItem(AFSS_STORAGE_KEY);
      expect(raw).not.toBeNull();
      expect(useAFSSStore.getState().lastAutoSavedIso).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    });
  });

  describe("multiFloorRoomsSlice", () => {
    it("adds 1F, Mezzanine, and 2F sorted by elevation and duplicates rooms on copyFloor", () => {
      const store = useAFSSStore.getState();

      store.ensureFloorsInitialized();
      const id1F = useAFSSStore.getState().activeFloorId as string;
      const id2F = store.addFloor({
        name: "2F",
        kind: "MAIN",
        slabElevationFt: 22.5,
        floorToFloorHeightFt: 12,
      });
      const idMezz = store.addFloor({
        name: "Mezzanine",
        kind: "MEZZANINE",
        slabElevationFt: 10.5,
        floorToFloorHeightFt: 12,
      });

      const floors = useAFSSStore.getState().projectInput.floors ?? [];
      expect(floors.map((f) => f.name)).toEqual(["1F", "Mezzanine", "2F"]);
      expect(floors.map((f) => f.slabElevationFt)).toEqual([0, 10.5, 22.5]);

      const officeId = store.addRoomWithDetails({
        floorId: id1F,
        label: "Lobby",
        hazardClass: "LH",
        widthFt: 30,
        heightFt: 20,
        originXFt: 0,
        originYFt: 0,
        ceilingHeightFt: 10,
      });
      expect(officeId).toBeTruthy();

      const copiedFloorId = store.copyFloor(id1F, { name: "Typical 3F" });
      expect(copiedFloorId).not.toBeNull();

      const stateAfterCopy = useAFSSStore.getState();
      const copiedFloor = stateAfterCopy.projectInput.floors?.find((f) => f.id === copiedFloorId);
      expect(copiedFloor?.name).toBe("Typical 3F");
      expect(copiedFloor?.slabElevationFt).toBe(12);

      const net = stateAfterCopy.projectInput.network;
      expect(net.kind).toBe("graph");
      if (net.kind === "graph") {
        const copiedRooms = (net.boundaries ?? []).filter((r) => r.floorId === copiedFloorId);
        expect(copiedRooms).toHaveLength(1);
        expect(copiedRooms[0].label).toBe("Lobby");
        expect(copiedRooms[0].id).not.toBe(officeId);
        expect(copiedRooms[0].hazardClass).toBe("LH");
      }

      expect(idMezz).toBeTruthy();
      expect(id2F).toBeTruthy();
    });

    it("supports rectangle, custom polygon, explicit hazardClass, EXCLUDED rooms, and copyRoom offset", () => {
      const store = useAFSSStore.getState();
      const id1F = store.addFloor({
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
      });

      const rectId = store.addRoomWithDetails({
        floorId: id1F,
        label: "Storage Bay",
        hazardClass: "OH2",
        originXFt: 0,
        originYFt: 0,
        widthFt: 24,
        heightFt: 18,
      });

      const polyId = store.addRoomWithDetails({
        floorId: id1F,
        label: "L-Shaped Hall",
        hazardClass: "LH",
        verticesFt: [
          { xFt: 30, yFt: 0 },
          { xFt: 50, yFt: 0 },
          { xFt: 50, yFt: 10 },
          { xFt: 40, yFt: 10 },
          { xFt: 40, yFt: 20 },
          { xFt: 30, yFt: 20 },
        ],
      });

      const excludedId = store.addRoomWithDetails({
        floorId: id1F,
        label: "Electrical Room",
        sprinklerType: "EXCLUDED",
        originXFt: 60,
        originYFt: 0,
        widthFt: 12,
        heightFt: 10,
      });

      const copiedRectId = store.copyRoom(rectId);
      expect(copiedRectId).not.toBeNull();

      const net = useAFSSStore.getState().projectInput.network;
      expect(net.kind).toBe("graph");
      if (net.kind === "graph") {
        const boundaries = net.boundaries ?? [];
        const rect = boundaries.find((r) => r.id === rectId);
        const copied = boundaries.find((r) => r.id === copiedRectId);
        const poly = boundaries.find((r) => r.id === polyId);
        const excluded = boundaries.find((r) => r.id === excludedId);

        expect(rect?.hazardClass).toBe("OH2");
        expect(rect?.verticesFt).toHaveLength(4);
        expect(poly?.verticesFt).toHaveLength(6);
        expect(poly?.hazardClass).toBe("LH");
        expect(excluded?.sprinklerType).toBe("EXCLUDED");

        expect(copied?.label).toBe("Storage Bay Copy");
        expect(copied?.verticesFt[0]).toEqual({
          xFt: (rect?.verticesFt[0].xFt ?? 0) + 4,
          yFt: (rect?.verticesFt[0].yFt ?? 0) + 4,
        });
      }
    });

    it("restores deleted rooms and deleted floors via toast undo banner callback", () => {
      const store = useAFSSStore.getState();
      const id1F = store.addFloor({
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
      });
      const idMezz = store.addFloor({
        name: "Mezzanine",
        kind: "MEZZANINE",
        slabElevationFt: 10.5,
        floorToFloorHeightFt: 10,
      });

      const roomA = store.addRoomWithDetails({
        floorId: id1F,
        label: "Office",
        hazardClass: "LH",
        widthFt: 20,
        heightFt: 15,
      });
      const roomB = store.addRoomWithDetails({
        floorId: idMezz,
        label: "Archive",
        hazardClass: "OH2",
        widthFt: 18,
        heightFt: 14,
      });

      // Delete room and restore via toast Undo
      store.deleteRoom(roomA);
      const afterDeleteRoom = useAFSSStore.getState();
      if (afterDeleteRoom.projectInput.network.kind === "graph") {
        expect((afterDeleteRoom.projectInput.network.boundaries ?? []).some((r) => r.id === roomA)).toBe(
          false,
        );
      }
      expect(afterDeleteRoom.toastBanner?.undoLabel).toBe("Undo");
      afterDeleteRoom.toastBanner?.onUndo?.();
      expect(useAFSSStore.getState().toastBanner).toBeNull();
      const afterUndoRoom = useAFSSStore.getState().projectInput.network;
      expect(afterUndoRoom.kind).toBe("graph");
      if (afterUndoRoom.kind === "graph") {
        expect((afterUndoRoom.boundaries ?? []).some((r) => r.id === roomA)).toBe(true);
      }

      // Delete floor and restore floors + rooms via toast Undo
      useAFSSStore.getState().deleteFloor(idMezz);
      const afterDeleteFloor = useAFSSStore.getState();
      expect(afterDeleteFloor.projectInput.floors?.some((f) => f.id === idMezz)).toBe(false);
      if (afterDeleteFloor.projectInput.network.kind === "graph") {
        expect((afterDeleteFloor.projectInput.network.boundaries ?? []).some((r) => r.id === roomB)).toBe(
          false,
        );
      }
      expect(afterDeleteFloor.toastBanner?.undoLabel).toBe("Undo");
      afterDeleteFloor.toastBanner?.onUndo?.();
      expect(useAFSSStore.getState().toastBanner).toBeNull();
      const restored = useAFSSStore.getState().projectInput;
      expect(restored.floors?.some((f) => f.id === idMezz)).toBe(true);
      if (restored.network.kind === "graph") {
        expect((restored.network.boundaries ?? []).some((r) => r.id === roomB)).toBe(true);
      }
    });
  });

  describe("submittalPackageSlice", () => {
    it("defaults to PHP, loads and resets General Notes templates, switches currency, overrides prices and phases", () => {
      const store = useAFSSStore.getState();

      // Trigger lazy initialization via owner meta patch
      store.updateSubmittalMeta({ ownerName: "ACME Corp", projectLocation: "Makati City" });
      let pkg = useAFSSStore.getState().projectInput.submittalPackage;
      expect(pkg?.currency).toBe("PHP");
      expect(pkg?.ownerName).toBe("ACME Corp");
      expect(pkg?.projectLocation).toBe("Makati City");
      expect(pkg?.generalNotesPage1).toEqual(generalNotesTemplates.page1Notes);
      expect(pkg?.generalNotesPage2).toEqual(generalNotesTemplates.page2Notes);

      // Edit and reset General Notes
      store.setGeneralNotesPage(1, ["Custom note A", "Custom note B"]);
      expect(useAFSSStore.getState().projectInput.submittalPackage?.generalNotesPage1).toEqual([
        "Custom note A",
        "Custom note B",
      ]);
      store.resetGeneralNotesToStandard(1);
      expect(useAFSSStore.getState().projectInput.submittalPackage?.generalNotesPage1).toEqual(
        generalNotesTemplates.page1Notes,
      );

      // Set and clear unit price overrides, and switch currency PHP -> USD
      store.setUnitPriceOverride("PIPE-SCH40-4IN", 1250);
      expect(
        useAFSSStore.getState().projectInput.submittalPackage?.unitPriceOverrides["PIPE-SCH40-4IN"],
      ).toBe(1250);

      store.clearUnitPriceOverride("PIPE-SCH40-4IN");
      expect(
        useAFSSStore.getState().projectInput.submittalPackage?.unitPriceOverrides["PIPE-SCH40-4IN"],
      ).toBeUndefined();

      store.setUnitPriceOverride("HEAD-K56-PEND", 850);
      store.setSubmittalCurrency("USD");
      pkg = useAFSSStore.getState().projectInput.submittalPackage;
      expect(pkg?.currency).toBe("USD");
      expect(pkg?.unitPriceOverrides).toEqual({});

      // Program of Works phase override & reset
      store.setProgramStartDate("2027-01-15");
      store.setProgramPhases([
        { id: "phase-1", title: "Mobilization", durationDays: 7, weightPct: 10 },
        { id: "phase-2", title: "Rough-In Piping", durationDays: 30, weightPct: 50 },
      ]);
      store.updateProgramPhase("phase-2", { durationDays: 45, weightPct: 60 });
      pkg = useAFSSStore.getState().projectInput.submittalPackage;
      expect(pkg?.programStartDateIso).toBe("2027-01-15");
      expect(pkg?.programPhases.find((p) => p.id === "phase-2")).toEqual({
        id: "phase-2",
        title: "Rough-In Piping",
        durationDays: 45,
        weightPct: 60,
      });

      store.resetProgramPhasesToAuto();
      expect(useAFSSStore.getState().projectInput.submittalPackage?.programPhases).toEqual([]);
    });
  });

  describe("generateMultiFloorAutoLayout + solve() integration", () => {
    it("generates a strict tree DAG across 2 floors, skips EXCLUDED rooms, solves non-BLOCK, and populates multiFloorEnvelope", () => {
      const base = createDefaultProjectInput();
      const input = {
        ...base,
        floors: [
          {
            id: "1F",
            name: "1F",
            kind: "MAIN" as const,
            slabElevationFt: 0,
            floorToFloorHeightFt: 12,
            sortOrder: 0,
          },
          {
            id: "MEZZ",
            name: "Mezzanine",
            kind: "MEZZANINE" as const,
            slabElevationFt: 10.5,
            floorToFloorHeightFt: 12,
            sortOrder: 1,
          },
        ],
        network: {
          kind: "graph" as const,
          nodes: [],
          edges: [],
          boundaries: [
            {
              id: "ROOM_LH_OFFICE",
              floorId: "1F",
              label: "LH Office",
              hazardClass: "LH" as const,
              sprinklerType: "PENDENT" as const,
              ceilingHeightFt: 10,
              verticesFt: [
                { xFt: 0, yFt: 0 },
                { xFt: 30, yFt: 0 },
                { xFt: 30, yFt: 24 },
                { xFt: 0, yFt: 24 },
              ],
            },
            {
              id: "ROOM_ELEC_EXCLUDED",
              floorId: "1F",
              label: "Electrical Room",
              hazardClass: "LH" as const,
              sprinklerType: "EXCLUDED" as const,
              ceilingHeightFt: 10,
              verticesFt: [
                { xFt: 32, yFt: 0 },
                { xFt: 44, yFt: 0 },
                { xFt: 44, yFt: 14 },
                { xFt: 32, yFt: 14 },
              ],
            },
            {
              id: "ROOM_OH2_STORAGE",
              floorId: "MEZZ",
              label: "OH2 Storage",
              hazardClass: "OH2" as const,
              sprinklerType: "UPRIGHT" as const,
              ceilingHeightFt: 11,
              verticesFt: [
                { xFt: 0, yFt: 0 },
                { xFt: 32, yFt: 0 },
                { xFt: 32, yFt: 24 },
                { xFt: 0, yFt: 24 },
              ],
            },
          ],
        },
      };

      const layout = generateMultiFloorAutoLayout({ projectInput: input });
      expect(layout.skippedExcludedRooms).toBe(1);
      expect(layout.headCount).toBeGreaterThan(0);
      expect(layout.edgeCount).toBe(layout.edges.length);

      // Verify strict tree DAG validity: every connected non-SUPPLY node has out-degree === 1 leading to SUPPLY
      // (standalone visual equipment nodes PUMP_ROOM, CISTERN, and unpiped STANDPIPE_OUTLET are excluded per DAG rules)
      expect(validateTreeDagTopology(layout.nodes, layout.edges).ok).toBe(true);
      const supplyNodes = layout.nodes.filter((n) => n.kind === "SUPPLY");
      expect(supplyNodes).toHaveLength(1);
      const supplyId = supplyNodes[0].id;

      const outEdgesByNode = new Map<string, string[]>();
      const inEdgesByNode = new Map<string, string[]>();
      for (const edge of layout.edges) {
        const targets = outEdgesByNode.get(edge.fromNodeId) ?? [];
        targets.push(edge.toNodeId);
        outEdgesByNode.set(edge.fromNodeId, targets);
        const sources = inEdgesByNode.get(edge.toNodeId) ?? [];
        sources.push(edge.fromNodeId);
        inEdgesByNode.set(edge.toNodeId, sources);
      }

      expect(outEdgesByNode.get(supplyId) ?? []).toHaveLength(0);
      for (const node of layout.nodes) {
        if (node.id === supplyId) continue;
        const isIsolatedEquipment =
          (outEdgesByNode.get(node.id) ?? []).length === 0 &&
          (inEdgesByNode.get(node.id) ?? []).length === 0 &&
          (node.kind === "PUMP_ROOM" || node.kind === "CISTERN" || node.kind === "STANDPIPE_OUTLET");
        if (isIsolatedEquipment) continue;
        const outgoing = outEdgesByNode.get(node.id) ?? [];
        expect(outgoing).toHaveLength(1);

        const visited = new Set<string>([node.id]);
        let cursor = outgoing[0];
        while (cursor !== supplyId) {
          expect(visited.has(cursor)).toBe(false);
          visited.add(cursor);
          const next = outEdgesByNode.get(cursor) ?? [];
          expect(next).toHaveLength(1);
          cursor = next[0];
        }
      }

      const solvedProject = {
        ...input,
        network: {
          ...input.network,
          nodes: layout.nodes,
          edges: layout.edges,
        },
      };
      const result = solve(solvedProject);
      expect(result.status).not.toBe("BLOCK");
      expect(result.payload).not.toBeNull();
      expect(result.payload?.multiFloorEnvelope).toBeDefined();
    });

    it("wires applyMultiFloorAutoLayout and recordManualSprinklerEdit on useAFSSStore", () => {
      const store = useAFSSStore.getState();
      const id1F = store.addFloor({
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
      });
      const idMezz = store.addFloor({
        name: "Mezzanine",
        kind: "MEZZANINE",
        slabElevationFt: 10.5,
        floorToFloorHeightFt: 12,
      });

      store.addRoomWithDetails({
        floorId: id1F,
        label: "Office",
        hazardClass: "LH",
        ceilingHeightFt: 10,
        widthFt: 28,
        heightFt: 20,
      });
      store.addRoomWithDetails({
        floorId: idMezz,
        label: "Storage",
        hazardClass: "OH2",
        ceilingHeightFt: 11,
        widthFt: 28,
        heightFt: 20,
      });
      store.addRoomWithDetails({
        floorId: id1F,
        label: "Electrical Room",
        sprinklerType: "EXCLUDED",
        originXFt: 32,
        originYFt: 0,
        widthFt: 10,
        heightFt: 10,
      });

      store.recordManualSprinklerEdit();
      expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);

      const undoDepthBefore = useAFSSStore.getState().graphUndoStack.length;
      store.applyMultiFloorAutoLayout();

      const after = useAFSSStore.getState();
      expect(after.hasManualSprinklerEdits).toBe(false);
      expect(after.graphUndoStack.length).toBeGreaterThan(undoDepthBefore);
      expect(after.toastBanner?.tone).toBe("success");
      expect(after.toastBanner?.message).toMatch(/^Auto Layout placed \d+ heads$/);
      expect(after.lastResult.status).not.toBe("BLOCK");
      expect(after.lastResult.payload?.multiFloorEnvelope).toBeDefined();
    });
  });
});
