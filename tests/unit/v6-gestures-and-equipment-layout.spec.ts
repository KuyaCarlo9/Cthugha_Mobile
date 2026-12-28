import { beforeEach, describe, expect, it } from "vitest";
import { solve, validateTreeDagTopology } from "../../src/engine/index";
import { generateMultiFloorAutoLayout } from "../../src/features/canvas/multiFloorAutoLayout";
import {
  countCanvasComponents,
  getSyncedEquipmentSchedule,
  getSyncedPricedBoq,
  getSyncedTakeoffExtras,
} from "../../src/features/mobile/deliverables/submittalEquipmentSync";
import {
  computePipeHangerMarkers,
  getNfpa170EquipmentMeta,
  NFPA170_LEGEND_ENTRIES,
} from "../../src/features/mobile/floorplan/fireProtectionOverlayMath";
import {
  computePanViewBox,
  computePinchZoomViewBox,
  computeWheelZoomViewBox,
  computeZoomPercent,
  hasExceededTapThreshold,
} from "../../src/features/mobile/floorplan/touchCanvasGestures";
import type { FloorLevelSpec, GraphEdge, GraphNode, ProjectInput } from "../../src/schema/afss.schema";
import { createDefaultProjectInput, useAFSSStore } from "../../src/store/useAFSSStore";

function buildTwoFloorProjectInput(): ProjectInput {
  const base = createDefaultProjectInput();
  return {
    ...base,
    floors: [
      {
        id: "1F",
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
        sortOrder: 0,
      },
      {
        id: "2F",
        name: "2F",
        kind: "MAIN",
        slabElevationFt: 12,
        floorToFloorHeightFt: 12,
        sortOrder: 1,
      },
    ],
    network: {
      kind: "graph",
      nodes: [],
      edges: [],
      boundaries: [
        {
          id: "ROOM_1F_LOBBY",
          floorId: "1F",
          label: "1F Lobby",
          hazardClass: "LH",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 10,
          verticesFt: [
            { xFt: 0, yFt: 0 },
            { xFt: 30, yFt: 0 },
            { xFt: 30, yFt: 24 },
            { xFt: 0, yFt: 24 },
          ],
        },
        {
          id: "ROOM_2F_OFFICE",
          floorId: "2F",
          label: "2F Office",
          hazardClass: "OH1",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 10,
          verticesFt: [
            { xFt: 0, yFt: 0 },
            { xFt: 30, yFt: 0 },
            { xFt: 30, yFt: 24 },
            { xFt: 0, yFt: 24 },
          ],
        },
      ],
    },
  };
}

describe("V600-P1: touch gestures, NFPA overlays, equipment auto-layout & sync", () => {
  beforeEach(() => {
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setAppMode("FLOOR_PLAN");
    useAFSSStore.getState().setCanvasLayoutLocked(false);
  });

  describe("touchCanvasGestures", () => {
    const svgRect = { left: 10, top: 20, width: 400, height: 200 };
    const baseViewBox = { minX: 0, minY: 0, width: 100, height: 50 };

    it("computes simultaneous pinch zoom and 2-finger pan mapping prev midpoint world to next midpoint", () => {
      const prevP1 = { clientX: 160, clientY: 120 };
      const prevP2 = { clientX: 260, clientY: 120 }; // dist = 100, mid = (210, 120)
      const nextP1 = { clientX: 140, clientY: 140 };
      const nextP2 = { clientX: 340, clientY: 140 }; // dist = 200 (2x zoom in), mid = (240, 140)

      const next = computePinchZoomViewBox(baseViewBox, prevP1, prevP2, nextP1, nextP2, svgRect);
      expect(next.width).toBeCloseTo(50, 5);
      expect(next.height).toBeCloseTo(25, 5);

      // Verify world coordinate under prev midpoint equals world coordinate under next midpoint
      const prevScale = Math.min(svgRect.width / baseViewBox.width, svgRect.height / baseViewBox.height);
      const nextScale = Math.min(svgRect.width / next.width, svgRect.height / next.height);
      const prevWorldX = baseViewBox.minX + (210 - svgRect.left) / prevScale;
      const prevWorldY = baseViewBox.minY + (120 - svgRect.top) / prevScale;
      const nextWorldX = next.minX + (240 - svgRect.left) / nextScale;
      const nextWorldY = next.minY + (140 - svgRect.top) / nextScale;
      expect(nextWorldX).toBeCloseTo(prevWorldX, 5);
      expect(nextWorldY).toBeCloseTo(prevWorldY, 5);
    });

    it("falls back to pan when pinch distance is tiny and guards zero rect dimensions", () => {
      const panFallback = computePinchZoomViewBox(
        baseViewBox,
        { clientX: 100, clientY: 100 },
        { clientX: 100.2, clientY: 100.2 },
        { clientX: 140, clientY: 120 },
        { clientX: 140.2, clientY: 120.2 },
        svgRect,
      );
      expect(panFallback.width).toBeCloseTo(baseViewBox.width, 5);
      expect(panFallback.minX).toBeCloseTo(-10, 5); // 40px / 4 px-per-ft = 10 ft
      expect(panFallback.minY).toBeCloseTo(-5, 5); // 20px / 4 px-per-ft = 5 ft

      const zeroRect = computePanViewBox(baseViewBox, 20, 20, { left: 0, top: 0, width: 0, height: 0 });
      expect(zeroRect).toEqual(baseViewBox);
    });

    it("computes wheel zoom pinned at cursor, zoom percent, and tap threshold", () => {
      const zoomedIn = computeWheelZoomViewBox(baseViewBox, 210, 120, -120, svgRect, 10, 600);
      expect(zoomedIn.width).toBeLessThan(baseViewBox.width);
      expect(computeZoomPercent(baseViewBox, baseViewBox)).toBe(100);
      expect(computeZoomPercent({ ...baseViewBox, width: 50, height: 25 }, baseViewBox)).toBe(200);

      // Anchor point (center of viewport) stays fixed
      expect(zoomedIn.minX + zoomedIn.width / 2).toBeCloseTo(50, 5);
      expect(zoomedIn.minY + zoomedIn.height / 2).toBeCloseTo(25, 5);

      expect(hasExceededTapThreshold({ clientX: 10, clientY: 10 }, { clientX: 13, clientY: 14 }, 6)).toBe(
        false,
      );
      expect(hasExceededTapThreshold({ clientX: 10, clientY: 10 }, { clientX: 18, clientY: 10 }, 6)).toBe(
        true,
      );
    });
  });

  describe("fireProtectionOverlayMath", () => {
    it("places hanger ticks per NFPA 13 Ch. 17 spacing (12 ft small / 15 ft large) and seismic braces on mains", () => {
      const floors: FloorLevelSpec[] = [
        { id: "1F", name: "1F", kind: "MAIN", slabElevationFt: 0, floorToFloorHeightFt: 12, sortOrder: 0 },
      ];
      const nodes: GraphNode[] = [
        { id: "A", kind: "JUNCTION", xFt: 0, yFt: 0, zFt: 10 },
        { id: "B", kind: "JUNCTION", xFt: 30, yFt: 0, zFt: 10 },
        { id: "C", kind: "JUNCTION", xFt: 30, yFt: 30, zFt: 10 },
        { id: "D", kind: "JUNCTION", xFt: 30, yFt: 30, zFt: 22 },
      ];
      const edges: GraphEdge[] = [
        {
          id: "E_SMALL",
          group: "BRANCH",
          fromNodeId: "A",
          toNodeId: "B",
          lengthFt: 30,
          nominalIn: "1",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "E_MAIN",
          group: "CROSS_MAIN",
          fromNodeId: "B",
          toNodeId: "C",
          lengthFt: 30,
          nominalIn: "2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "E_RISER",
          group: "RISER",
          fromNodeId: "C",
          toNodeId: "D",
          lengthFt: 12,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
      ];

      const markers = computePipeHangerMarkers(nodes, edges, floors);
      const smallHangers = markers.filter((m) => m.edgeId === "E_SMALL" && m.kind === "HANGER");
      const mainHangers = markers.filter((m) => m.edgeId === "E_MAIN" && m.kind === "HANGER");
      const mainBraces = markers.filter((m) => m.edgeId === "E_MAIN" && m.kind === "SEISMIC_BRACE");
      const riserMarkers = markers.filter((m) => m.edgeId === "E_RISER");

      // 30 ft @ 12 ft max => 3 hangers (<= 7.5 ft apart); 30 ft @ 15 ft max => 2 hangers (10 ft apart)
      expect(smallHangers).toHaveLength(3);
      expect(mainHangers).toHaveLength(2);
      expect(mainBraces).toHaveLength(1);
      expect(mainBraces[0].floorId).toBe("1F");
      expect(riserMarkers).toHaveLength(0);

      expect(getNfpa170EquipmentMeta("FDC_SIAMESE").code).toBe("FDC");
      expect(getNfpa170EquipmentMeta("FCV_ASSEMBLY").code).toBe("FCV");
      expect(getNfpa170EquipmentMeta("TEST_DRAIN").code).toBe("ITV");
      expect(NFPA170_LEGEND_ENTRIES.length).toBeGreaterThanOrEqual(8);
    });
  });

  describe("multiFloorAutoLayout equipment generation & DAG validity", () => {
    it("places PUMP_ROOM, CISTERN, FDC_SIAMESE, FCV_ASSEMBLY, STANDPIPE_OUTLET, TEST_DRAIN across 2 floors and solves cleanly", () => {
      const input = buildTwoFloorProjectInput();
      const layout = generateMultiFloorAutoLayout({ projectInput: input });

      expect(layout.headCount).toBeGreaterThan(0);
      expect(layout.nodes.some((n) => n.kind === "PUMP_ROOM")).toBe(true);
      expect(layout.nodes.some((n) => n.kind === "CISTERN")).toBe(true);
      expect(layout.nodes.filter((n) => n.kind === "STANDPIPE_OUTLET")).toHaveLength(2);

      expect(layout.canvasEquipment.filter((m) => m.kind === "FDC_SIAMESE")).toHaveLength(1);
      expect(layout.canvasEquipment.filter((m) => m.kind === "FCV_ASSEMBLY")).toHaveLength(2);
      expect(layout.canvasEquipment.filter((m) => m.kind === "TEST_DRAIN")).toHaveLength(2);

      expect(layout.riserValveIds).toEqual(["WET_ALARM_CHECK", "OSY_GATE_CV"]);
      expect(layout.standpipeConfig.enabled).toBe(true);
      expect(layout.standpipeConfig.topOutletElevFt).toBeCloseTo(16, 3);

      expect(validateTreeDagTopology(layout.nodes, layout.edges).ok).toBe(true);

      const solvedInput: ProjectInput = {
        ...input,
        riserValveIds: layout.riserValveIds,
        standpipe: layout.standpipeConfig,
        submittalPackage: {
          currency: "PHP",
          ownerName: "",
          projectLocation: "",
          generalNotesPage1: [],
          generalNotesPage2: [],
          unitPriceOverrides: {},
          programStartDateIso: "",
          programPhases: [],
          canvasEquipment: layout.canvasEquipment,
        },
        network: {
          ...input.network,
          kind: "graph",
          nodes: layout.nodes,
          edges: layout.edges,
        },
      };

      const result = solve(solvedInput);
      expect(result.flags.some((f) => f.code === "BLOCK_GRAPH_NOT_A_TREE")).toBe(false);
      expect(result.payload).not.toBeNull();
    });

    it("emits no isolated equipment when headCount === 0", () => {
      const base = createDefaultProjectInput();
      const emptyInput: ProjectInput = {
        ...base,
        network: { kind: "graph", nodes: [], edges: [], boundaries: [] },
      };
      const layout = generateMultiFloorAutoLayout({ projectInput: emptyInput });
      expect(layout.headCount).toBe(0);
      expect(layout.nodes.some((n) => n.kind === "STANDPIPE_OUTLET")).toBe(false);
      expect(layout.canvasEquipment).toEqual([]);
      expect(layout.riserValveIds).toEqual([]);
      expect(layout.standpipeConfig.enabled).toBe(false);
    });
  });

  describe("store equipment marker actions, undo/redo, standpipe sync & canvasLayoutLocked", () => {
    it("supports add / move / update / delete marker with undo/redo, standpipe node sync, and lock toggle", () => {
      const store = useAFSSStore.getState();
      expect(store.canvasLayoutLocked).toBe(false);
      store.toggleCanvasLayoutLocked();
      expect(useAFSSStore.getState().canvasLayoutLocked).toBe(true);
      store.setCanvasLayoutLocked(false);

      const f1 = store.addFloor({
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
      });
      store.addRoomWithDetails({
        floorId: f1,
        label: "Lobby",
        hazardClass: "LH",
        ceilingHeightFt: 10,
        widthFt: 28,
        heightFt: 20,
      });
      store.applyMultiFloorAutoLayout();

      const beforeAdd = useAFSSStore.getState().projectInput.submittalPackage?.canvasEquipment?.length ?? 0;
      const newId = useAFSSStore.getState().addCanvasEquipmentMarker({
        kind: "FDC_SIAMESE",
        floorId: f1,
        xFt: 12,
        yFt: -4,
        label: "Extra FDC",
        nominalIn: "4",
      });
      expect(newId).toBeTruthy();
      expect(useAFSSStore.getState().projectInput.submittalPackage?.canvasEquipment).toHaveLength(
        beforeAdd + 1,
      );

      useAFSSStore.getState().moveCanvasEquipmentMarker(newId, 18, -2);
      const moved = useAFSSStore
        .getState()
        .projectInput.submittalPackage?.canvasEquipment?.find((m) => m.id === newId);
      expect(moved?.xFt).toBe(18);
      expect(moved?.yFt).toBe(-2);

      useAFSSStore.getState().deleteCanvasEquipmentMarker(newId);
      expect(useAFSSStore.getState().projectInput.submittalPackage?.canvasEquipment).toHaveLength(beforeAdd);

      // Undo delete restores marker
      expect(useAFSSStore.getState().undoCanvasGraphChange()).toBe(true);
      expect(useAFSSStore.getState().projectInput.submittalPackage?.canvasEquipment).toHaveLength(
        beforeAdd + 1,
      );

      // Standpipe node add/delete sync
      const extraFhcId = useAFSSStore.getState().addCanvasNode({
        kind: "STANDPIPE_OUTLET",
        label: "Roof FHC",
        xFt: 10,
        yFt: 10,
        zFt: 36,
      });
      expect(extraFhcId).toBeTruthy();
      expect(useAFSSStore.getState().projectInput.standpipe?.enabled).toBe(true);
      expect(useAFSSStore.getState().projectInput.standpipe?.topOutletElevFt).toBe(36);

      if (extraFhcId) {
        useAFSSStore.getState().deleteCanvasNode(extraFhcId);
      }
      expect(useAFSSStore.getState().projectInput.standpipe?.topOutletElevFt).toBeCloseTo(4, 3);

      // Blueprint layer toggle
      useAFSSStore.getState().setBlueprintLayerToggles({ showHangers: false, showCoverage: true });
      expect(useAFSSStore.getState().projectInput.submittalPackage?.blueprintLayers).toEqual({
        showDimensions: true,
        showPipeSizes: true,
        showHangers: false,
        showCoverage: true,
      });
    });
  });

  describe("submittalEquipmentSync", () => {
    it("syncs exact canvas counts into equipment schedule, takeoff extras, and recomputes BOQ in PHP and USD with overrides", () => {
      const store = useAFSSStore.getState();
      const f1 = store.addFloor({
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
      });
      const f2 = store.addFloor({
        name: "2F",
        kind: "MAIN",
        slabElevationFt: 12,
        floorToFloorHeightFt: 12,
      });
      store.addRoomWithDetails({
        floorId: f1,
        label: "1F Room",
        hazardClass: "LH",
        ceilingHeightFt: 10,
        widthFt: 28,
        heightFt: 20,
      });
      store.addRoomWithDetails({
        floorId: f2,
        label: "2F Room",
        hazardClass: "OH1",
        ceilingHeightFt: 10,
        widthFt: 28,
        heightFt: 20,
      });
      store.applyMultiFloorAutoLayout();
      store.addCanvasEquipmentMarker({
        kind: "FDC_SIAMESE",
        floorId: f1,
        xFt: -5,
        yFt: -6,
        label: "2nd FDC",
        nominalIn: "4",
      });

      const statePhp = useAFSSStore.getState();
      const counts = countCanvasComponents(statePhp.projectInput);
      expect(counts).toEqual({
        pumpRooms: 1,
        cisterns: 1,
        standpipes: 2,
        fdcSiamese: 2,
        fcvAssemblies: 2,
        testDrains: 2,
      });

      const origBoq = statePhp.lastResult.payload?.pricedBoq;
      const schedule = getSyncedEquipmentSchedule(statePhp.projectInput, statePhp.lastResult);
      expect(schedule.find((r) => r.itemCode === "EQ-FDC-01")?.quantity).toBe(2);
      expect(schedule.find((r) => r.itemCode === "EQ-FCV-TRIM")?.quantity).toBe(2);
      expect(schedule.find((r) => r.itemCode === "EQ-ITV-01")?.quantity).toBe(2);
      expect(schedule.find((r) => r.itemCode === "EQ-FHC-01")?.quantity).toBe(2);

      const extras = getSyncedTakeoffExtras(statePhp.projectInput, statePhp.lastResult);
      expect(extras.find((e) => e.code === "EQ-FCV-TRIM")?.count).toBe(2);
      expect(extras.find((e) => e.code === "EQ-ITV-01")?.count).toBe(2);

      // PHP with custom override on EQ_FCV_TRIM
      store.setUnitPriceOverride("EQ_FCV_TRIM", 30000);
      const phpAfterOverride = useAFSSStore.getState();
      const boqPhp = getSyncedPricedBoq(phpAfterOverride.projectInput, phpAfterOverride.lastResult);
      expect(boqPhp).toBeDefined();
      expect(boqPhp?.lines.find((l) => l.itemCode === "EQ_FDC")?.quantity).toBe(2);
      expect(boqPhp?.lines.find((l) => l.itemCode === "EQ_FCV_TRIM")?.unitPrice).toBe(30000);
      expect(boqPhp?.lines.find((l) => l.itemCode === "EQ_FCV_TRIM")?.isOverridden).toBe(true);
      expect(boqPhp?.lines.find((l) => l.itemCode === "EQ_ITV_01")?.unitPrice).toBe(8500);
      expect(boqPhp?.lines.find((l) => l.itemCode === "EQ_FHC_CABINET")?.unitPrice).toBe(19500);
      expect(boqPhp?.grandTotal).toBeGreaterThan(origBoq?.grandTotal ?? 0);

      // Ensure L0 solver result was never mutated
      expect(
        phpAfterOverride.lastResult.payload?.pricedBoq?.lines.some((l) => l.itemCode === "EQ_FCV_TRIM"),
      ).toBe(false);

      // USD currency conversion
      store.setSubmittalCurrency("USD");
      const stateUsd = useAFSSStore.getState();
      const boqUsd = getSyncedPricedBoq(stateUsd.projectInput, stateUsd.lastResult);
      expect(boqUsd?.currency).toBe("USD");
      const expectedFcvUsd = Math.round(28500 * (boqUsd?.usdPerPhpRate ?? 0) * 100) / 100;
      expect(boqUsd?.lines.find((l) => l.itemCode === "EQ_FCV_TRIM")?.unitPrice).toBeCloseTo(
        expectedFcvUsd,
        2,
      );
      expect(boqUsd?.materialSubtotal).toBeCloseTo(boqUsd?.lines.reduce((s, l) => s + l.amount, 0) ?? 0, 2);
    });
  });
});
