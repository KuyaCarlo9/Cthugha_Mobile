import { beforeEach, describe, expect, it } from "vitest";
import { compute3DSegmentLengthFt } from "../../src/engine";
import { buildPdfReportBytes } from "../../src/export/PdfReportDocument";
import { useAFSSStore } from "../../src/store/useAFSSStore";

describe("L2-GUARDED Tier 3 2.5D Canvas Store Actions & PDF Report Sections (GM-37..GM-42)", () => {
  beforeEach(() => {
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
  });

  it("openIn25DCanvas() converts idealized-tree to current graph schema with ROOM_1 boundary, 3D/auto-detect flags, CANVAS_25D mode, and 0 initial violations", () => {
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("idealized-tree");
    expect(useAFSSStore.getState().workspaceMode).toBe("FORM_AND_VERDICT");

    useAFSSStore.getState().openIn25DCanvas();
    const state = useAFSSStore.getState();

    expect(state.workspaceMode).toBe("CANVAS_25D");
    expect(state.projectInput.schemaVersion).toBe(4);
    expect(state.projectInput.network.kind).toBe("graph");
    if (state.projectInput.network.kind !== "graph") {
      throw new Error("Expected graph network after openIn25DCanvas()");
    }

    const { nodes, edges, boundaries } = state.projectInput.network;
    expect(nodes.length).toBeGreaterThan(2);
    expect(edges.length).toBeGreaterThan(1);
    expect(boundaries?.some((b) => b.id === "ROOM_1")).toBe(true);
    expect(edges.every((e) => e.autoDetectFittings === true)).toBe(true);
    expect(edges.every((e) => e.use3DGeometryLength === true)).toBe(true);

    expect(state.lastResult.status).not.toBe("BLOCK");
    expect(state.lastResult.payload?.spatialViolations).toEqual([]);
  });

  it("moveCanvasNode and updateCanvasNode updating zFt sync connected edge lengthFt to exact 3D Euclidean length and update riserDropEdges", () => {
    useAFSSStore.getState().openIn25DCanvas();
    const initialNet = useAFSSStore.getState().projectInput.network;
    if (initialNet.kind !== "graph") {
      throw new Error("Expected graph network");
    }

    const sprinklerNode = initialNet.nodes.find((n) => n.kind === "SPRINKLER");
    expect(sprinklerNode).toBeDefined();
    const targetId = sprinklerNode!.id;

    // 1. moveCanvasNode with new zFt (+5 ft elevation change)
    const movedX = sprinklerNode!.xFt + 2;
    const movedY = sprinklerNode!.yFt + 1;
    const movedZ = sprinklerNode!.zFt + 5;
    useAFSSStore.getState().moveCanvasNode(targetId, movedX, movedY, movedZ);

    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph network");
    let nodeMap = new Map(net.nodes.map((n) => [n.id, n]));
    let connectedEdges = net.edges.filter((e) => e.fromNodeId === targetId || e.toNodeId === targetId);
    expect(connectedEdges.length).toBeGreaterThan(0);

    for (const edge of connectedEdges) {
      const from = nodeMap.get(edge.fromNodeId)!;
      const to = nodeMap.get(edge.toNodeId)!;
      expect(edge.lengthFt).toBeCloseTo(compute3DSegmentLengthFt(from, to), 9);
    }

    let riserDropEdges =
      useAFSSStore.getState().lastResult.payload?.canvasEquipmentSummary?.riserDropEdges ?? [];
    for (const edge of connectedEdges) {
      const from = nodeMap.get(edge.fromNodeId)!;
      const to = nodeMap.get(edge.toNodeId)!;
      const entry = riserDropEdges.find((r) => r.edgeId === edge.id);
      expect(entry).toBeDefined();
      expect(entry!.deltaZFt).toBeCloseTo(from.zFt - to.zFt, 9);
      expect(entry!.length3DFt).toBeCloseTo(compute3DSegmentLengthFt(from, to), 9);
    }

    // 2. updateCanvasNode with further zFt change (+9 ft relative to original)
    const updatedZ = sprinklerNode!.zFt + 9;
    useAFSSStore.getState().updateCanvasNode(targetId, { zFt: updatedZ });

    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph network");
    nodeMap = new Map(net.nodes.map((n) => [n.id, n]));
    connectedEdges = net.edges.filter((e) => e.fromNodeId === targetId || e.toNodeId === targetId);
    riserDropEdges = useAFSSStore.getState().lastResult.payload?.canvasEquipmentSummary?.riserDropEdges ?? [];

    for (const edge of connectedEdges) {
      const from = nodeMap.get(edge.fromNodeId)!;
      const to = nodeMap.get(edge.toNodeId)!;
      const expected3D = compute3DSegmentLengthFt(from, to);
      expect(edge.lengthFt).toBeCloseTo(expected3D, 9);
      const entry = riserDropEdges.find((r) => r.edgeId === edge.id);
      expect(entry).toBeDefined();
      expect(entry!.deltaZFt).toBeCloseTo(from.zFt - to.zFt, 9);
      expect(entry!.length3DFt).toBeCloseTo(expected3D, 9);
    }
  });

  it("placing STANDPIPE_OUTLET, PUMP_ROOM, and CISTERN nodes syncs into canvasEquipmentSummary without breaking tree topology", () => {
    useAFSSStore.getState().openIn25DCanvas();

    const spId = useAFSSStore.getState().addCanvasNode({
      kind: "STANDPIPE_OUTLET",
      label: "2-1/2 in. Landing Valve",
      xFt: 5,
      yFt: 0,
      zFt: 39,
      fixedFlowGpm: 250,
      minOperatingPressurePsi: 100,
    });
    const pumpId = useAFSSStore.getState().addCanvasNode({
      kind: "PUMP_ROOM",
      label: "NFPA 20 Pump Room",
      xFt: -10,
      yFt: 0,
      zFt: 0,
    });
    const cisternId = useAFSSStore.getState().addCanvasNode({
      kind: "CISTERN",
      label: "NFPA 22 Cistern",
      xFt: -20,
      yFt: 0,
      zFt: 0,
    });

    expect(spId).toMatch(/^SP_LV_/);
    expect(pumpId).toMatch(/^PUMP_RM_/);
    expect(cisternId).toMatch(/^CISTERN_/);

    const state = useAFSSStore.getState();
    expect(state.lastResult.status).not.toBe("BLOCK");
    expect(state.lastResult.payload).not.toBeNull();
    expect(state.lastResult.payload?.canvasEquipmentSummary).toMatchObject({
      standpipeOutletIds: [spId],
      pumpRoomNodeIds: [pumpId],
      cisternNodeIds: [cisternId],
    });
  });

  it("updating maxAmbientCeilingTempF and ceilingConstruction updates sprinklerRecommendation and overrideCount", () => {
    expect(useAFSSStore.getState().overrideCount).toBe(0);
    expect(useAFSSStore.getState().lastResult.payload?.sprinklerRecommendation).toMatchObject({
      temperatureRatingF: 155,
      temperatureClass: "ORDINARY",
      orientation: "PENDENT",
    });

    useAFSSStore.getState().setMaxAmbientCeilingTempF(190);
    let state = useAFSSStore.getState();
    expect(state.overrideCount).toBe(1);
    expect(state.lastResult.payload?.sprinklerRecommendation).toMatchObject({
      temperatureRatingF: 286,
      temperatureClass: "HIGH",
      orientation: "PENDENT",
    });

    useAFSSStore.getState().setCeilingConstruction("CORRIDOR_NARROW");
    state = useAFSSStore.getState();
    expect(state.overrideCount).toBe(2);
    expect(state.lastResult.payload?.sprinklerRecommendation).toMatchObject({
      temperatureRatingF: 286,
      temperatureClass: "HIGH",
      orientation: "SIDEWALL",
    });

    useAFSSStore.getState().setMaxAmbientCeilingTempF(undefined);
    useAFSSStore.getState().setCeilingConstruction(undefined);
    state = useAFSSStore.getState();
    expect(state.overrideCount).toBe(0);
    expect(state.lastResult.payload?.sprinklerRecommendation).toMatchObject({
      temperatureRatingF: 155,
      temperatureClass: "ORDINARY",
      orientation: "PENDENT",
    });
  });

  it("buildPdfReportBytes emits Tier 3 PDF sections cleanly (SPRINKLER RECOMMENDER, 2.5D SPATIAL, equipment nodes, and reducer callouts)", async () => {
    const store = useAFSSStore.getState();
    store.setProjectMeta({
      title: "Tier 3 2.5D Canvas Feasibility Report",
      preparedByPme: "Engr. Jose Rizal, PME",
      prcLicenseNo: "0043210",
    });
    store.setMaxAmbientCeilingTempF(140);
    store.setCeilingConstruction("EXPOSED_UNOBSTRUCTED");
    store.openIn25DCanvas();

    const spId = store.addCanvasNode({
      kind: "STANDPIPE_OUTLET",
      label: "Landing Valve",
      xFt: 4,
      yFt: 0,
      zFt: 39,
    });
    const pumpId = store.addCanvasNode({
      kind: "PUMP_ROOM",
      label: "Fire Pump Room",
      xFt: -12,
      yFt: 0,
      zFt: 0,
    });
    const cisternId = store.addCanvasNode({
      kind: "CISTERN",
      label: "Concrete Cistern",
      xFt: -22,
      yFt: 0,
      zFt: 0,
    });

    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph network");
    const branchEdge = net.edges.find((e) => e.group === "BRANCH");
    const riserEdge = net.edges.find((e) => e.group === "RISER");
    expect(branchEdge).toBeDefined();
    expect(riserEdge).toBeDefined();

    // Ensure a clear diameter transition so reducerCallouts is populated
    store.updateGraphEdge(branchEdge!.id, { nominalIn: "1-1/4", isSizeLocked: true });
    store.updateGraphEdge(riserEdge!.id, { nominalIn: "6", isSizeLocked: true });

    const finalState = useAFSSStore.getState();
    expect(finalState.lastResult.status).not.toBe("BLOCK");
    expect(finalState.lastResult.payload).not.toBeNull();
    expect(finalState.lastResult.payload?.reducerCallouts?.length).toBeGreaterThan(0);

    const firstReducerLabel = finalState.lastResult.payload!.reducerCallouts![0].label;

    for (const unitSystem of ["SI", "US"] as const) {
      const bytes = await buildPdfReportBytes(finalState.projectInput, finalState.lastResult, unitSystem);
      const pdfText = new TextDecoder("windows-1252").decode(bytes);

      expect(pdfText.startsWith("%PDF-1.4")).toBe(true);
      expect(pdfText.trimEnd().endsWith("%%EOF")).toBe(true);
      expect(pdfText).toContain("SPRINKLER RECOMMENDER");
      expect(pdfText).toContain("2.5D SPATIAL");
      expect(pdfText).toContain(pumpId!);
      expect(pdfText).toContain(cisternId!);
      expect(pdfText).toContain(spId!);
      expect(pdfText).toContain(firstReducerLabel);
    }
  });
});
