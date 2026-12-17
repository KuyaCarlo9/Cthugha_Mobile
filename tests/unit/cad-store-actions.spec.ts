// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  computePolygonBounds,
  findDetachedZoneIds,
  polygonsOverlap,
} from "../../src/features/canvas/svgPointerMath";
import { AFSS_STORAGE_KEY, useAFSSStore } from "../../src/store/useAFSSStore";

function installMemoryStorageIfMissing(): void {
  const existing = window.localStorage;
  if (existing && typeof existing.clear === "function" && typeof existing.getItem === "function") {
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

describe("Phase 2 CAD Store Actions", () => {
  beforeAll(() => {
    installMemoryStorageIfMissing();
  });

  beforeEach(() => {
    installMemoryStorageIfMissing();
    window.localStorage.clear();
    useAFSSStore.getState().resetAllToDefaults();
  });

  it("defaults canvasShowCoverage to false and toggles cleanly via dedicated and overlay actions", () => {
    expect(useAFSSStore.getState().canvasShowCoverage).toBe(false);
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
    expect(useAFSSStore.getState().activeBoundaryId).toBe("ROOM_1");
    expect(useAFSSStore.getState().zoneCadMetaById).toEqual({});
    expect(useAFSSStore.getState().headCadMetaById).toEqual({});
    expect(useAFSSStore.getState().graphRedoStack).toEqual([]);
    expect(useAFSSStore.getState().modalRevertSnapshot).toBeNull();

    useAFSSStore.getState().toggleCanvasShowCoverage();
    expect(useAFSSStore.getState().canvasShowCoverage).toBe(true);

    useAFSSStore.getState().setCanvasShowCoverage(false);
    expect(useAFSSStore.getState().canvasShowCoverage).toBe(false);

    useAFSSStore.getState().setCanvasOverlayToggles({ canvasShowCoverage: true });
    expect(useAFSSStore.getState().canvasShowCoverage).toBe(true);

    useAFSSStore.getState().resetAllToDefaults();
    expect(useAFSSStore.getState().canvasShowCoverage).toBe(false);
  });

  it("auto-opens ROOM_POLYLINE modal on BOX -> POLYLINE switch and captures pre-switch BOX revert snapshot", () => {
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("idealized-tree");

    useAFSSStore.getState().setZoneFootprintMode("ROOM_1", "POLYLINE");

    const stateAfterSwitch = useAFSSStore.getState();
    expect(stateAfterSwitch.projectInput.network.kind).toBe("graph");
    expect(stateAfterSwitch.activeCadModal).toBe("ROOM_POLYLINE");
    expect(stateAfterSwitch.activeBoundaryId).toBe("ROOM_1");
    expect(stateAfterSwitch.zoneCadMetaById.ROOM_1?.footprintMode).toBe("POLYLINE");
    expect(stateAfterSwitch.modalRevertSnapshot).not.toBeNull();
    expect(stateAfterSwitch.modalRevertSnapshot?.zoneCadMetaById.ROOM_1).toBeUndefined();

    // Reverting restores pre-switch BOX state and closes the modal
    const reverted = useAFSSStore.getState().revertCadModalChanges();
    expect(reverted).toBe(true);
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
    expect(useAFSSStore.getState().modalRevertSnapshot).toBeNull();
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_1).toBeUndefined();

    // Explicit BOX switch updates mode without opening modal
    useAFSSStore.getState().updateZoneCadMeta("ROOM_1", { footprintMode: "POLYLINE" });
    useAFSSStore.getState().setZoneFootprintMode("ROOM_1", "BOX");
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_1?.footprintMode).toBe("BOX");
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
  });

  it("supports L-shape vertices and convertZonePolylineToBox with min 2ft span", () => {
    useAFSSStore.getState().openIn25DCanvas();
    useAFSSStore.getState().setZoneFootprintMode("ROOM_1", "POLYLINE");
    useAFSSStore.getState().closeCadModal();

    const lShape = [
      { xFt: 0, yFt: 0 },
      { xFt: 30, yFt: 0 },
      { xFt: 30, yFt: 12 },
      { xFt: 16, yFt: 12 },
      { xFt: 16, yFt: 26 },
      { xFt: 0, yFt: 26 },
    ];
    useAFSSStore.getState().setCanvasBoundaryVertices("ROOM_1", lShape);

    // Invalid vertex arrays (< 3 or non-finite) are ignored
    useAFSSStore.getState().setCanvasBoundaryVertices("ROOM_1", [
      { xFt: 0, yFt: 0 },
      { xFt: 10, yFt: 0 },
    ]);
    useAFSSStore.getState().setCanvasBoundaryVertices("ROOM_1", [
      { xFt: 0, yFt: 0 },
      { xFt: Number.NaN, yFt: 0 },
      { xFt: 10, yFt: 10 },
    ]);

    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries?.[0].verticesFt).toEqual(lShape);

    // Rotate before converting to ensure rotationDeg resets to 0
    useAFSSStore.getState().rotateCanvasBoundary("ROOM_1", 45);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_1?.rotationDeg).toBe(45);

    const boundsBeforeBox = computePolygonBounds(
      (useAFSSStore.getState().projectInput.network as Extract<typeof net, { kind: "graph" }>).boundaries![0]
        .verticesFt,
    );

    useAFSSStore.getState().convertZonePolylineToBox("ROOM_1");

    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const boxVerts = net.boundaries?.[0].verticesFt ?? [];
    expect(boxVerts).toHaveLength(4);
    expect(boxVerts[0].xFt).toBeCloseTo(boundsBeforeBox.minX, 6);
    expect(boxVerts[0].yFt).toBeCloseTo(boundsBeforeBox.minY, 6);
    expect(boxVerts[2].xFt).toBeCloseTo(boundsBeforeBox.maxX, 6);
    expect(boxVerts[2].yFt).toBeCloseTo(boundsBeforeBox.maxY, 6);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_1?.footprintMode).toBe("BOX");
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_1?.rotationDeg).toBe(0);

    // Enforce minimum 2ft span on degenerate tiny polygon
    useAFSSStore.getState().setCanvasBoundaryVertices("ROOM_1", [
      { xFt: 5, yFt: 5 },
      { xFt: 5.5, yFt: 5 },
      { xFt: 5.5, yFt: 5.4 },
    ]);
    useAFSSStore.getState().convertZonePolylineToBox("ROOM_1");
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const minSpanBounds = computePolygonBounds(net.boundaries![0].verticesFt);
    expect(minSpanBounds.width).toBeCloseTo(2, 6);
    expect(minSpanBounds.height).toBeCloseTo(2, 6);
  });

  it("supports multi-step undoCanvasGraphChange and redoCanvasGraphChange across graph and CAD metadata", () => {
    useAFSSStore.getState().openIn25DCanvas();

    expect(useAFSSStore.getState().undoCanvasGraphChange()).toBe(false);
    expect(useAFSSStore.getState().redoCanvasGraphChange()).toBe(false);

    const addedNodeId = useAFSSStore.getState().addCanvasNode({
      kind: "SPRINKLER",
      xFt: 10,
      yFt: 10,
      zFt: 12,
      kFactor: 5.6,
    });
    expect(addedNodeId).toBeTruthy();
    expect(useAFSSStore.getState().graphUndoStack).toHaveLength(1);
    expect(useAFSSStore.getState().graphRedoStack).toHaveLength(0);

    const addedZoneId = useAFSSStore.getState().addCanvasZoneBoundary({
      label: "Loading Bay",
      widthFt: 20,
      heightFt: 15,
    });
    expect(addedZoneId).toBe("ROOM_2");
    expect(useAFSSStore.getState().graphUndoStack).toHaveLength(2);

    // Undo zone add
    expect(useAFSSStore.getState().undoCanvasGraphChange()).toBe(true);
    expect(useAFSSStore.getState().graphUndoStack).toHaveLength(1);
    expect(useAFSSStore.getState().graphRedoStack).toHaveLength(1);
    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries?.map((b) => b.id)).toEqual(["ROOM_1"]);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2).toBeUndefined();

    // Redo zone add
    expect(useAFSSStore.getState().redoCanvasGraphChange()).toBe(true);
    expect(useAFSSStore.getState().graphUndoStack).toHaveLength(2);
    expect(useAFSSStore.getState().graphRedoStack).toHaveLength(0);
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries?.map((b) => b.id)).toEqual(["ROOM_1", "ROOM_2"]);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2).toBeDefined();

    // New mutation clears redo stack
    expect(useAFSSStore.getState().undoCanvasGraphChange()).toBe(true);
    expect(useAFSSStore.getState().graphRedoStack).toHaveLength(1);
    useAFSSStore.getState().pushCanvasUndoSnapshot();
    expect(useAFSSStore.getState().graphRedoStack).toHaveLength(0);
  });

  it("performs non-destructive modal revert while preserving pre-modal graphUndoStack entries intact", () => {
    useAFSSStore.getState().openIn25DCanvas();

    // Build pre-modal undo history
    const preNodeId = useAFSSStore.getState().addCanvasNode({
      kind: "JUNCTION",
      xFt: 5,
      yFt: 5,
      zFt: 12,
    });
    expect(preNodeId).toBeTruthy();
    useAFSSStore.getState().translateCanvasBoundary("ROOM_1", 2, 0);

    const preModalUndoLen = useAFSSStore.getState().graphUndoStack.length;
    expect(preModalUndoLen).toBe(2);
    const preModalUndoCopy = structuredClone(useAFSSStore.getState().graphUndoStack);
    const preModalProjectCopy = structuredClone(useAFSSStore.getState().projectInput);

    // Open modal and make destructive edits inside modal
    useAFSSStore.getState().openCadModal("ZONE_ASSEMBLY", "ROOM_1");
    expect(useAFSSStore.getState().activeCadModal).toBe("ZONE_ASSEMBLY");

    const modalZoneId = useAFSSStore.getState().addCanvasZoneBoundary({ label: "Temp Mezzanine" });
    expect(modalZoneId).toBe("ROOM_2");
    useAFSSStore.getState().rotateCanvasBoundary("ROOM_1", 90);
    useAFSSStore.getState().updateZoneCadMeta("ROOM_1", { floorElevFt: 12, storageHeightFt: 8 });
    useAFSSStore.getState().updateHeadCadMeta("H_1_1", {
      orientationOverride: "SIDEWALL",
      sidewallAzimuthDeg: 180,
    });
    expect(useAFSSStore.getState().graphUndoStack.length).toBeGreaterThan(preModalUndoLen);

    // Revert modal changes
    const reverted = useAFSSStore.getState().revertCadModalChanges();
    expect(reverted).toBe(true);
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
    expect(useAFSSStore.getState().modalRevertSnapshot).toBeNull();
    expect(useAFSSStore.getState().projectInput).toEqual(preModalProjectCopy);
    expect(useAFSSStore.getState().zoneCadMetaById).toEqual({});
    expect(useAFSSStore.getState().headCadMetaById).toEqual({});

    // Pre-modal undo stack length & entries survive Revert intact
    expect(useAFSSStore.getState().graphUndoStack).toHaveLength(preModalUndoLen);
    expect(useAFSSStore.getState().graphUndoStack).toEqual(preModalUndoCopy);

    // Closing modal without revert keeps edits and clears modalRevertSnapshot
    useAFSSStore.getState().openCadModal("LAYOUT_25D", "ROOM_1");
    useAFSSStore.getState().updateHeadCadMeta("H_1_1", { orientationOverride: "UPRIGHT" });
    useAFSSStore.getState().closeCadModal();
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
    expect(useAFSSStore.getState().modalRevertSnapshot).toBeNull();
    expect(useAFSSStore.getState().headCadMetaById.H_1_1?.orientationOverride).toBe("UPRIGHT");
  });

  it("supports multi-zone add, translate (with/without undo), rotate (normalized [0,360)), and delete", () => {
    useAFSSStore.getState().openIn25DCanvas();

    // Cannot delete sole remaining boundary
    expect(useAFSSStore.getState().deleteCanvasZoneBoundary("ROOM_1")).toBe(false);

    // Add ROOM_2 adjacent to ROOM_1 (zero overlap, non-detached)
    const room2Id = useAFSSStore.getState().addCanvasZoneBoundary({
      label: "East Wing",
      widthFt: 20,
      heightFt: 16,
      floorElevFt: 4,
      storageHeightFt: 6,
    });
    expect(room2Id).toBe("ROOM_2");
    expect(useAFSSStore.getState().activeBoundaryId).toBe("ROOM_2");
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2).toEqual({
      footprintMode: "BOX",
      rotationDeg: 0,
      floorElevFt: 4,
      storageHeightFt: 6,
    });

    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const boundaries = net.boundaries!;
    expect(boundaries).toHaveLength(2);
    expect(polygonsOverlap(boundaries[0].verticesFt, boundaries[1].verticesFt)).toBe(false);
    expect(findDetachedZoneIds(boundaries, 1.5)).toEqual([]);

    // Translate with recordUndo = false should not increase graphUndoStack
    const undoCountBeforeDrag = useAFSSStore.getState().graphUndoStack.length;
    const room2BeforeMove = structuredClone(boundaries[1].verticesFt);
    useAFSSStore.getState().translateCanvasBoundary("ROOM_2", 3, -2, false);
    expect(useAFSSStore.getState().graphUndoStack.length).toBe(undoCountBeforeDrag);
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries![1].verticesFt[0].xFt).toBeCloseTo(room2BeforeMove[0].xFt + 3, 6);
    expect(net.boundaries![1].verticesFt[0].yFt).toBeCloseTo(room2BeforeMove[0].yFt - 2, 6);

    // Rotate with negative and >360 degrees -> normalized [0, 360)
    useAFSSStore.getState().rotateCanvasBoundary("ROOM_2", -30);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2?.rotationDeg).toBeCloseTo(330, 6);

    useAFSSStore.getState().rotateCanvasBoundary("ROOM_2", 450);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2?.rotationDeg).toBeCloseTo(90, 6);

    // Delete ROOM_2 succeeds when boundaries.length > 1
    expect(useAFSSStore.getState().deleteCanvasZoneBoundary("ROOM_2")).toBe(true);
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries?.map((b) => b.id)).toEqual(["ROOM_1"]);
    expect(useAFSSStore.getState().activeBoundaryId).toBe("ROOM_1");
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2).toBeUndefined();
  });

  it("roundtrips zoneCadMetaById and headCadMetaById through localStorage across store reload", async () => {
    useAFSSStore.getState().openIn25DCanvas();
    useAFSSStore.getState().updateZoneCadMeta("ROOM_1", {
      footprintMode: "POLYLINE",
      rotationDeg: 22.5,
      floorElevFt: 6,
      storageHeightFt: 10,
    });
    useAFSSStore.getState().updateHeadCadMeta("H_1_1", {
      orientationOverride: "SIDEWALL",
      sidewallAzimuthDeg: 270,
    });

    const raw = window.localStorage.getItem(AFSS_STORAGE_KEY);
    expect(raw).not.toBeNull();
    const parsed = JSON.parse(raw!) as Record<string, unknown>;
    expect(parsed.zoneCadMetaById).toEqual({
      ROOM_1: {
        footprintMode: "POLYLINE",
        rotationDeg: 22.5,
        floorElevFt: 6,
        storageHeightFt: 10,
      },
    });
    expect(parsed.headCadMetaById).toEqual({
      H_1_1: {
        orientationOverride: "SIDEWALL",
        sidewallAzimuthDeg: 270,
      },
    });

    vi.resetModules();
    const { useAFSSStore: reloadedStore } = await import("../../src/store/useAFSSStore");
    expect(reloadedStore.getState().zoneCadMetaById).toEqual({
      ROOM_1: {
        footprintMode: "POLYLINE",
        rotationDeg: 22.5,
        floorElevFt: 6,
        storageHeightFt: 10,
      },
    });
    expect(reloadedStore.getState().headCadMetaById).toEqual({
      H_1_1: {
        orientationOverride: "SIDEWALL",
        sidewallAzimuthDeg: 270,
      },
    });
  });

  it("toggles standby heads and isolates remote area by hydraulic radius", () => {
    useAFSSStore.getState().openIn25DCanvas();
    const initialNet = useAFSSStore.getState().projectInput.network;
    if (initialNet.kind !== "graph") throw new Error("Expected graph");
    const sprinklers = initialNet.nodes.filter((n) => n.kind === "SPRINKLER");
    expect(sprinklers.length).toBeGreaterThanOrEqual(4);

    // Toggle first sprinkler to standby -> becomes JUNCTION with isStandbyHead: true
    const targetId = sprinklers[0].id;
    useAFSSStore.getState().toggleStandbyHead(targetId);
    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.nodes.find((n) => n.id === targetId)?.kind).toBe("JUNCTION");
    expect(useAFSSStore.getState().headCadMetaById[targetId]?.isStandbyHead).toBe(true);

    // Toggle back to flowing SPRINKLER
    useAFSSStore.getState().toggleStandbyHead(targetId);
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.nodes.find((n) => n.id === targetId)?.kind).toBe("SPRINKLER");
    expect(useAFSSStore.getState().headCadMetaById[targetId]?.isStandbyHead).toBe(false);

    // Isolate remote area to 2 heads -> only 2 SPRINKLER nodes remain active
    const kept = useAFSSStore.getState().isolateRemoteAreaByRadius(2);
    expect(kept).toBe(2);
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.nodes.filter((n) => n.kind === "SPRINKLER")).toHaveLength(2);
    const standbyCount = net.nodes.filter(
      (n) => n.kind === "JUNCTION" && useAFSSStore.getState().headCadMetaById[n.id]?.isStandbyHead,
    ).length;
    expect(standbyCount).toBe(sprinklers.length - 2);
  });

  it("infers pipe group and nominal diameter when addCanvasEdge omits them", () => {
    useAFSSStore.getState().openIn25DCanvas();
    const j1 = useAFSSStore.getState().addCanvasNode({ kind: "JUNCTION", xFt: 20, yFt: 10, zFt: 12 });
    const j2 = useAFSSStore.getState().addCanvasNode({ kind: "JUNCTION", xFt: 45, yFt: 10, zFt: 12 });
    expect(j1).not.toBeNull();
    expect(j2).not.toBeNull();
    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const riserBase = net.nodes.find((n) => n.kind === "RISER_BASE");
    expect(riserBase).toBeDefined();

    const crossMainEdgeId = useAFSSStore.getState().addCanvasEdge(j1!, j2!);
    const riserEdgeId = useAFSSStore.getState().addCanvasEdge(j1!, riserBase!.id);

    const updatedNet = useAFSSStore.getState().projectInput.network;
    if (updatedNet.kind !== "graph") throw new Error("Expected graph");
    const crossEdge = updatedNet.edges.find((e) => e.id === crossMainEdgeId);
    const riserEdge = updatedNet.edges.find((e) => e.id === riserEdgeId);
    expect(crossEdge?.group).toBe("CROSS_MAIN");
    expect(crossEdge?.nominalIn).toBe("3");
    expect(riserEdge?.group).toBe("RISER");
    expect(riserEdge?.nominalIn).toBe("4");
  });

  it("restoreAllStandbyHeads restores all STBY heads to SPRINKLER and preserves undo", () => {
    useAFSSStore.getState().openIn25DCanvas();
    const initialNet = useAFSSStore.getState().projectInput.network;
    if (initialNet.kind !== "graph") throw new Error("Expected graph");
    const totalSprinklers = initialNet.nodes.filter((n) => n.kind === "SPRINKLER").length;
    expect(totalSprinklers).toBeGreaterThanOrEqual(4);

    useAFSSStore.getState().isolateRemoteAreaByRadius(2);
    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.nodes.filter((n) => n.kind === "SPRINKLER")).toHaveLength(2);

    useAFSSStore.getState().restoreAllStandbyHeads();
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.nodes.filter((n) => n.kind === "SPRINKLER")).toHaveLength(totalSprinklers);
    expect(Object.values(useAFSSStore.getState().headCadMetaById).some((m) => m?.isStandbyHead)).toBe(false);

    // Undo restores the 2-head isolated remote area
    expect(useAFSSStore.getState().undoCanvasGraphChange()).toBe(true);
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.nodes.filter((n) => n.kind === "SPRINKLER")).toHaveLength(2);
  });
});
