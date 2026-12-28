import { beforeEach, describe, expect, it } from "vitest";
import {
  extractSnapTargets,
  resolveDefaultTraceFloorId,
  snapTranslatedRoom,
  snapVertexPoint,
} from "../../src/features/mobile/floorplan/floorTraceSnapMath";
import type { FloorLevelSpec, RoomPolygon } from "../../src/schema/afss.schema";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const FLOORS_1F_MEZZ_2F: FloorLevelSpec[] = [
  {
    id: "floor-2f",
    name: "2F",
    kind: "MAIN",
    slabElevationFt: 24,
    floorToFloorHeightFt: 12,
    sortOrder: 2,
  },
  {
    id: "floor-1f",
    name: "1F",
    kind: "MAIN",
    slabElevationFt: 0,
    floorToFloorHeightFt: 12,
    sortOrder: 0,
  },
  {
    id: "floor-mezz",
    name: "Mezz",
    kind: "MEZZANINE",
    slabElevationFt: 12,
    floorToFloorHeightFt: 12,
    sortOrder: 1,
  },
];

function makeRectRoom(
  id: string,
  originXFt: number,
  originYFt: number,
  widthFt: number,
  heightFt: number,
  floorId = "floor-1f",
): RoomPolygon {
  return {
    id,
    label: `Room ${id}`,
    verticesFt: [
      { xFt: originXFt, yFt: originYFt },
      { xFt: originXFt + widthFt, yFt: originYFt },
      { xFt: originXFt + widthFt, yFt: originYFt + heightFt },
      { xFt: originXFt, yFt: originYFt + heightFt },
    ],
    ceilingHeightFt: 10,
    floorId,
  };
}

describe("v5.1.0 Phase 1 Floor Trace Snap Math & Store State", () => {
  describe("1. resolveDefaultTraceFloorId", () => {
    it("returns null for undefined, 0, or 1 floor", () => {
      expect(resolveDefaultTraceFloorId(undefined, "floor-1f")).toBeNull();
      expect(resolveDefaultTraceFloorId([], "floor-1f")).toBeNull();
      expect(resolveDefaultTraceFloorId([FLOORS_1F_MEZZ_2F[1]], "floor-1f")).toBeNull();
    });

    it("resolves adjacent reference floors across 1F + Mezz + 2F regardless of array order", () => {
      expect(resolveDefaultTraceFloorId(FLOORS_1F_MEZZ_2F, "floor-2f")).toBe("floor-mezz");
      expect(resolveDefaultTraceFloorId(FLOORS_1F_MEZZ_2F, "floor-mezz")).toBe("floor-1f");
      expect(resolveDefaultTraceFloorId(FLOORS_1F_MEZZ_2F, "floor-1f")).toBe("floor-mezz");
    });

    it("falls back to the lowest sorted floor when activeFloorId is null or not found", () => {
      expect(resolveDefaultTraceFloorId(FLOORS_1F_MEZZ_2F, null)).toBe("floor-1f");
      expect(resolveDefaultTraceFloorId(FLOORS_1F_MEZZ_2F, "missing-floor")).toBe("floor-1f");
    });

    it("uses sortOrder as a tiebreaker when slabElevationFt values match", () => {
      const tiedFloors: FloorLevelSpec[] = [
        {
          id: "floor-b",
          name: "1F Wing B",
          kind: "MAIN",
          slabElevationFt: 0,
          floorToFloorHeightFt: 12,
          sortOrder: 2,
        },
        {
          id: "floor-a",
          name: "1F Wing A",
          kind: "MAIN",
          slabElevationFt: 0,
          floorToFloorHeightFt: 12,
          sortOrder: 1,
        },
      ];
      expect(resolveDefaultTraceFloorId(tiedFloors, "floor-b")).toBe("floor-a");
      expect(resolveDefaultTraceFloorId(tiedFloors, "floor-a")).toBe("floor-b");
    });
  });

  describe("2. extractSnapTargets", () => {
    it("extracts 4 corners and 4 walls from a rectangle with sourceLabel and roomId", () => {
      const rect = makeRectRoom("room-main", 10, 20, 30, 15);
      const { corners, walls } = extractSnapTargets([rect], "1F");

      expect(corners).toHaveLength(4);
      expect(walls).toHaveLength(4);

      for (const corner of corners) {
        expect(corner.sourceLabel).toBe("1F");
        expect(corner.roomId).toBe("room-main");
      }
      expect(corners.map(({ xFt, yFt }) => ({ xFt, yFt }))).toEqual([
        { xFt: 10, yFt: 20 },
        { xFt: 40, yFt: 20 },
        { xFt: 40, yFt: 35 },
        { xFt: 10, yFt: 35 },
      ]);

      for (const wall of walls) {
        expect(wall.sourceLabel).toBe("1F");
        expect(wall.roomId).toBe("room-main");
      }
      expect(walls.map(({ a, b }) => ({ a, b }))).toEqual([
        { a: { xFt: 10, yFt: 20 }, b: { xFt: 40, yFt: 20 } },
        { a: { xFt: 40, yFt: 20 }, b: { xFt: 40, yFt: 35 } },
        { a: { xFt: 40, yFt: 35 }, b: { xFt: 10, yFt: 35 } },
        { a: { xFt: 10, yFt: 35 }, b: { xFt: 10, yFt: 20 } },
      ]);
    });
  });

  describe("3. snapVertexPoint", () => {
    const rect = makeRectRoom("room-ref", 0, 0, 20, 10);
    const { corners, walls } = extractSnapTargets([rect], "1F");

    it("prefers corner snap over wall snap when both are within magnet radius", () => {
      const snapped = snapVertexPoint({
        rawXFt: 0.4,
        rawYFt: 0.2,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 1.5,
        enableRefSnap: true,
      });

      expect(snapped.snappedKind).toBe("CORNER");
      expect(snapped.xFt).toBe(0);
      expect(snapped.yFt).toBe(0);
      expect(snapped.guide).toEqual({
        kind: "CORNER",
        point: { xFt: 0, yFt: 0 },
        label: "Snapped: 1F corner",
      });
    });

    it("snaps to wall over grid when no corner is within magnet radius", () => {
      const snapped = snapVertexPoint({
        rawXFt: 10.3,
        rawYFt: 0.8,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 1.5,
        enableRefSnap: true,
      });

      expect(snapped.snappedKind).toBe("WALL");
      expect(snapped.xFt).toBe(10.3);
      expect(snapped.yFt).toBe(0);
      expect(snapped.guide).toEqual({
        kind: "WALL",
        point: { xFt: 10.3, yFt: 0 },
        segment: { a: { xFt: 0, yFt: 0 }, b: { xFt: 20, yFt: 0 } },
        label: "Snapped: 1F wall",
      });
    });

    it("falls back to grid snap when outside magnet radius", () => {
      const snapped = snapVertexPoint({
        rawXFt: 12.6,
        rawYFt: 5.4,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 1.5,
        enableRefSnap: true,
      });

      expect(snapped.snappedKind).toBe("GRID");
      expect(snapped.xFt).toBe(13);
      expect(snapped.yFt).toBe(5);
      expect(snapped.guide).toBeNull();
    });

    it("forces grid snap cleanly when enableRefSnap is false", () => {
      const snapped = snapVertexPoint({
        rawXFt: 0.4,
        rawYFt: 0.6,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 5,
        enableRefSnap: false,
      });

      expect(snapped.snappedKind).toBe("GRID");
      expect(snapped.xFt).toBe(0);
      expect(snapped.yFt).toBe(1);
      expect(snapped.guide).toBeNull();
    });
  });

  describe("4. snapTranslatedRoom", () => {
    const refRect = makeRectRoom("room-ref", 0, 0, 20, 10);
    const { corners, walls } = extractSnapTargets([refRect], "1F");
    const movingRect = [
      { xFt: 2, yFt: 2 },
      { xFt: 12, yFt: 2 },
      { xFt: 12, yFt: 8 },
      { xFt: 2, yFt: 8 },
    ];

    it("locks exact corner alignment when translating near a reference corner", () => {
      const snapped = snapTranslatedRoom({
        baseVertices: movingRect,
        rawDeltaXFt: -1.6,
        rawDeltaYFt: -1.7,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 1.5,
        enableRefSnap: true,
      });

      expect(snapped.snappedKind).toBe("CORNER");
      expect(snapped.deltaXFt).toBe(-2);
      expect(snapped.deltaYFt).toBe(-2);
      expect(snapped.guide).toEqual({
        kind: "CORNER",
        point: { xFt: 0, yFt: 0 },
        label: "Snapped: 1F corner",
      });
    });

    it("locks flush against a parallel wall when no corner is within magnet radius", () => {
      const snapped = snapTranslatedRoom({
        baseVertices: movingRect,
        rawDeltaXFt: 2.3,
        rawDeltaYFt: -1.4,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 1.5,
        enableRefSnap: true,
      });

      expect(snapped.snappedKind).toBe("WALL");
      expect(snapped.deltaXFt).toBe(2.3);
      expect(snapped.deltaYFt).toBe(-2);
      expect(snapped.guide).toEqual({
        kind: "WALL",
        point: { xFt: 4.3, yFt: 0 },
        segment: { a: { xFt: 0, yFt: 0 }, b: { xFt: 20, yFt: 0 } },
        label: "Snapped: 1F wall",
      });
    });

    it("falls back to grid snap when translated far from reference geometry", () => {
      const snapped = snapTranslatedRoom({
        baseVertices: movingRect,
        rawDeltaXFt: 30.6,
        rawDeltaYFt: 19.4,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 1.5,
        enableRefSnap: true,
      });

      expect(snapped.snappedKind).toBe("GRID");
      expect(snapped.deltaXFt).toBe(31);
      expect(snapped.deltaYFt).toBe(19);
      expect(snapped.guide).toBeNull();
    });

    it("falls back to grid snap when enableRefSnap is false even near a corner", () => {
      const snapped = snapTranslatedRoom({
        baseVertices: movingRect,
        rawDeltaXFt: -1.6,
        rawDeltaYFt: -1.4,
        corners,
        walls,
        gridStepFt: 1,
        magnetRadiusFt: 5,
        enableRefSnap: false,
      });

      expect(snapped.snappedKind).toBe("GRID");
      expect(snapped.deltaXFt).toBe(-2);
      expect(snapped.deltaYFt).toBe(-1);
      expect(snapped.guide).toBeNull();
    });
  });

  describe("5. mobileAppSlice trace actions via useAFSSStore", () => {
    beforeEach(() => {
      const state = useAFSSStore.getState();
      state.setTraceFloorEnabled(false);
      state.setTraceFloorId(null);
      state.setTraceSnapEnabled(true);
    });

    it("toggles trace floor ON with default floor ID and toggles OFF cleanly", () => {
      useAFSSStore.getState().toggleTraceFloor("floor-1f");
      let state = useAFSSStore.getState();
      expect(state.traceFloorEnabled).toBe(true);
      expect(state.traceFloorId).toBe("floor-1f");

      useAFSSStore.getState().toggleTraceFloor("floor-mezz");
      state = useAFSSStore.getState();
      expect(state.traceFloorEnabled).toBe(false);
      expect(state.traceFloorId).toBe("floor-1f");
    });

    it("updates traceSnapEnabled cleanly", () => {
      expect(useAFSSStore.getState().traceSnapEnabled).toBe(true);
      useAFSSStore.getState().setTraceSnapEnabled(false);
      expect(useAFSSStore.getState().traceSnapEnabled).toBe(false);
      useAFSSStore.getState().setTraceSnapEnabled(true);
      expect(useAFSSStore.getState().traceSnapEnabled).toBe(true);
    });
  });
});
