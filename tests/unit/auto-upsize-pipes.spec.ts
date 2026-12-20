// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { solve } from "../../src/engine";
import {
  GROUP_VELOCITY_CAPS_FPS,
  upsizeHighVelocityGraphEdges,
} from "../../src/features/canvas/autoUpsizePipes";
import { NetworkDagTableEditor } from "../../src/features/inputs/tier2/NetworkDagTableEditor";
import { GuardrailBanner } from "../../src/features/outputs/GuardrailBanner";
import type { GraphEdge, GraphNode, NominalPipeSize, ProjectInput } from "../../src/schema/afss.schema";
import { createDefaultProjectInput, useAFSSStore } from "../../src/store/useAFSSStore";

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

function buildUndersizedEh1GriddedInput(opts?: {
  autoSizeUnlockedEdges?: boolean;
  lockedEdgeIds?: string[];
  extraBranchRow?: boolean;
}): ProjectInput {
  const base = createDefaultProjectInput();
  const locked = new Set(opts?.lockedEdgeIds ?? []);
  const kFactor = 8.0 as const;

  const nodes: GraphNode[] = [
    { id: "M_A1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 15, kFactor },
    { id: "H_1_1", kind: "SPRINKLER", xFt: 10, yFt: 0, zFt: 15, kFactor },
    { id: "H_1_2", kind: "SPRINKLER", xFt: 20, yFt: 0, zFt: 15, kFactor },
    { id: "M_B1", kind: "SPRINKLER", xFt: 30, yFt: 0, zFt: 15, kFactor },
    { id: "M_A2", kind: "SPRINKLER", xFt: 0, yFt: 10, zFt: 15, kFactor },
    { id: "H_2_1", kind: "SPRINKLER", xFt: 10, yFt: 10, zFt: 15, kFactor },
    { id: "H_2_2", kind: "SPRINKLER", xFt: 20, yFt: 10, zFt: 15, kFactor },
    { id: "M_B2", kind: "SPRINKLER", xFt: 30, yFt: 10, zFt: 15, kFactor },
    ...(opts?.extraBranchRow
      ? ([
          { id: "M_A3", kind: "SPRINKLER", xFt: 0, yFt: 20, zFt: 15, kFactor },
          { id: "H_3_1", kind: "SPRINKLER", xFt: 10, yFt: 20, zFt: 15, kFactor },
          { id: "H_3_2", kind: "SPRINKLER", xFt: 20, yFt: 20, zFt: 15, kFactor },
          { id: "M_B3", kind: "SPRINKLER", xFt: 30, yFt: 20, zFt: 15, kFactor },
        ] satisfies GraphNode[])
      : []),
    { id: "R_TOP", kind: "RISER_TOP", xFt: -20, yFt: 0, zFt: 15 },
    { id: "R_BASE", kind: "RISER_BASE", xFt: -20, yFt: 0, zFt: 0 },
  ];

  const mkEdge = (
    id: string,
    group: GraphEdge["group"],
    fromNodeId: string,
    toNodeId: string,
    lengthFt: number,
    nominalIn: NominalPipeSize,
  ): GraphEdge => ({
    id,
    group,
    fromNodeId,
    toNodeId,
    lengthFt,
    nominalIn,
    materialId: "BLACK_STEEL_SCH40",
    isSizeLocked: locked.has(id),
    autoDetectFittings: true,
    use3DGeometryLength: true,
    fittings: [],
  });

  const edges: GraphEdge[] = [
    mkEdge("E_B1_1", "BRANCH", "M_A1", "H_1_1", 10, "1"),
    mkEdge("E_B1_2", "BRANCH", "H_1_1", "H_1_2", 10, "1"),
    mkEdge("E_B1_3", "BRANCH", "H_1_2", "M_B1", 10, "1"),
    mkEdge("E_B2_1", "BRANCH", "M_A2", "H_2_1", 10, "1"),
    mkEdge("E_B2_2", "BRANCH", "H_2_1", "H_2_2", 10, "1"),
    mkEdge("E_B2_3", "BRANCH", "H_2_2", "M_B2", 10, "1"),
    mkEdge("E_CMA_1", "CROSS_MAIN", "M_A1", "M_A2", 10, "1-1/2"),
    mkEdge("E_CMB_1", "CROSS_MAIN", "M_B1", "M_B2", 10, "1-1/2"),
    ...(opts?.extraBranchRow
      ? [
          mkEdge("E_B3_1", "BRANCH", "M_A3", "H_3_1", 10, "1"),
          mkEdge("E_B3_2", "BRANCH", "H_3_1", "H_3_2", 10, "1"),
          mkEdge("E_B3_3", "BRANCH", "H_3_2", "M_B3", 10, "1"),
          mkEdge("E_CMA_2", "CROSS_MAIN", "M_A2", "M_A3", 10, "1-1/2"),
          mkEdge("E_CMB_2", "CROSS_MAIN", "M_B2", "M_B3", 10, "1-1/2"),
        ]
      : []),
    mkEdge("E_FM_1", "FEED_MAIN", "R_TOP", "M_A1", 20, "2"),
    mkEdge("E_LOOP_TIE", "CROSS_MAIN", "R_TOP", "M_A2", 22.3607, "1-1/2"),
    mkEdge("E_RISER_1", "RISER", "R_TOP", "R_BASE", 15, "2"),
  ];

  return {
    ...base,
    hazardClass: "EH1",
    kFactor,
    layout: "gridded",
    autoSizeUnlockedEdges: opts?.autoSizeUnlockedEdges ?? false,
    network: {
      kind: "graph",
      nodes,
      edges,
      boundaries: [
        {
          id: "ROOM_EH1_GRID",
          label: "EH1 Gridded Bay",
          ceilingHeightFt: 15,
          verticesFt: [
            { xFt: -5, yFt: -5 },
            { xFt: 35, yFt: -5 },
            { xFt: 35, yFt: opts?.extraBranchRow ? 25 : 15 },
            { xFt: -5, yFt: opts?.extraBranchRow ? 25 : 15 },
          ],
        },
      ],
    },
  };
}

function hasVelocityWarningFlag(flags: Array<{ code: string }>): boolean {
  return flags.some(
    (f) => f.code === "WARN_VELOCITY_CAUTION_20FPS" || f.code === "WARN_VELOCITY_CRITICAL_32FPS",
  );
}

describe("Auto-Upsize High-Velocity Pipes (Phase B)", () => {
  beforeAll(() => {
    installMemoryStorageIfMissing();
  });

  beforeEach(() => {
    installMemoryStorageIfMissing();
    window.localStorage.clear();
    useAFSSStore.getState().resetAllToDefaults();
  });

  afterEach(() => {
    cleanup();
  });

  it("Test 1: pure upsizeHighVelocityGraphEdges clears velocity warnings within <= 6 passes and meets group velocity caps", () => {
    const input = buildUndersizedEh1GriddedInput();
    const beforeSolve = solve(input);
    expect(beforeSolve.status).not.toBe("BLOCK");
    expect(hasVelocityWarningFlag(beforeSolve.flags)).toBe(true);

    const res = upsizeHighVelocityGraphEdges(input);
    expect(res.passes).toBeGreaterThanOrEqual(1);
    expect(res.passes).toBeLessThanOrEqual(6);
    expect(res.converged).toBe(true);
    expect(res.resizedEdgeIds.length).toBeGreaterThan(0);

    const afterInput: ProjectInput = {
      ...input,
      network: {
        ...input.network,
        kind: "graph",
        nodes: input.network.kind === "graph" ? input.network.nodes : [],
        edges: res.nextEdges,
        boundaries: input.network.kind === "graph" ? input.network.boundaries : undefined,
      },
    };
    const afterSolve = solve(afterInput);
    expect(afterSolve.status).not.toBe("BLOCK");
    expect(hasVelocityWarningFlag(afterSolve.flags)).toBe(false);

    const edgeById = new Map(res.nextEdges.map((edge) => [edge.id, edge]));
    for (const step of afterSolve.payload?.hydraulicSteps ?? []) {
      const edge = edgeById.get(step.edgeId);
      if (!edge || edge.isSizeLocked) continue;
      const cap = GROUP_VELOCITY_CAPS_FPS[edge.group];
      expect(step.velocityFtPerSec).toBeLessThanOrEqual(cap + 1e-6);
    }
  });

  it("Test 2: respects isSizeLocked: true so locked edges never change diameter", () => {
    const lockedIds = ["E_RISER_1", "E_FM_1", "E_B1_1"];
    const input = buildUndersizedEh1GriddedInput({ lockedEdgeIds: lockedIds });
    if (input.network.kind !== "graph") throw new Error("Expected graph");
    const originalById = new Map(input.network.edges.map((e) => [e.id, e.nominalIn]));

    const res = upsizeHighVelocityGraphEdges(input);
    expect(res.resizedEdgeIds.length).toBeGreaterThan(0);

    for (const lockedId of lockedIds) {
      expect(res.resizedEdgeIds).not.toContain(lockedId);
      const afterEdge = res.nextEdges.find((e) => e.id === lockedId);
      expect(afterEdge?.nominalIn).toBe(originalById.get(lockedId));
    }
  });

  it("Test 3: store upsizeHighVelocityPipes updates diameters and undoCanvasGraphChange restores exact prior sizes", () => {
    const input = buildUndersizedEh1GriddedInput();
    useAFSSStore.getState().loadProjectInput(input);

    const beforeNet = useAFSSStore.getState().projectInput.network;
    if (beforeNet.kind !== "graph") throw new Error("Expected graph");
    const beforeSizes = beforeNet.edges.map((e) => ({ id: e.id, nominalIn: e.nominalIn }));

    const outcome = useAFSSStore.getState().upsizeHighVelocityPipes();
    expect(outcome.resizedCount).toBeGreaterThan(0);
    expect(outcome.passes).toBeGreaterThanOrEqual(1);
    expect(outcome.passes).toBeLessThanOrEqual(6);

    const afterNet = useAFSSStore.getState().projectInput.network;
    if (afterNet.kind !== "graph") throw new Error("Expected graph");
    const afterSizes = afterNet.edges.map((e) => ({ id: e.id, nominalIn: e.nominalIn }));
    expect(afterSizes).not.toEqual(beforeSizes);
    expect(hasVelocityWarningFlag(useAFSSStore.getState().lastResult.flags)).toBe(false);
    expect(useAFSSStore.getState().graphUndoStack.length).toBeGreaterThanOrEqual(1);

    const undone = useAFSSStore.getState().undoCanvasGraphChange();
    expect(undone).toBe(true);

    const restoredNet = useAFSSStore.getState().projectInput.network;
    if (restoredNet.kind !== "graph") throw new Error("Expected graph");
    const restoredSizes = restoredNet.edges.map((e) => ({ id: e.id, nominalIn: e.nominalIn }));
    expect(restoredSizes).toEqual(beforeSizes);
  });

  it("Test 4: isolateRemoteAreaByRadius automatically upsizes gridded unlocked pipes when autoSizeUnlockedEdges is enabled", () => {
    const input = buildUndersizedEh1GriddedInput({
      autoSizeUnlockedEdges: true,
      extraBranchRow: true,
    });
    useAFSSStore.getState().loadProjectInput(input);

    const beforeNet = useAFSSStore.getState().projectInput.network;
    if (beforeNet.kind !== "graph") throw new Error("Expected graph");
    const beforeSizes = beforeNet.edges.map((e) => ({ id: e.id, nominalIn: e.nominalIn }));
    const undoDepthBefore = useAFSSStore.getState().graphUndoStack.length;

    const activeCount = useAFSSStore.getState().isolateRemoteAreaByRadius(8);
    expect(activeCount).toBe(8);

    const afterState = useAFSSStore.getState();
    expect(afterState.graphUndoStack.length).toBe(undoDepthBefore + 1);
    expect(afterState.projectInput.network.kind).toBe("graph");
    if (afterState.projectInput.network.kind !== "graph") throw new Error("Expected graph");

    const activeSprinklers = afterState.projectInput.network.nodes.filter((n) => n.kind === "SPRINKLER");
    expect(activeSprinklers).toHaveLength(8);

    const afterSizes = afterState.projectInput.network.edges.map((e) => ({
      id: e.id,
      nominalIn: e.nominalIn,
    }));
    expect(afterSizes).not.toEqual(beforeSizes);
    expect(hasVelocityWarningFlag(afterState.lastResult.flags)).toBe(false);

    // Single undo restores both original heads and original undersized pipe diameters
    expect(useAFSSStore.getState().undoCanvasGraphChange()).toBe(true);
    const undoneNet = useAFSSStore.getState().projectInput.network;
    if (undoneNet.kind !== "graph") throw new Error("Expected graph");
    expect(undoneNet.nodes.filter((n) => n.kind === "SPRINKLER")).toHaveLength(12);
    expect(undoneNet.edges.map((e) => ({ id: e.id, nominalIn: e.nominalIn }))).toEqual(beforeSizes);
  });

  it("Test 5: GuardrailBanner renders btn-remediate-upsize-velocity on graph velocity warning and clicking it clears the warning", () => {
    const input = buildUndersizedEh1GriddedInput();
    useAFSSStore.getState().loadProjectInput(input);
    expect(hasVelocityWarningFlag(useAFSSStore.getState().lastResult.flags)).toBe(true);

    render(React.createElement(GuardrailBanner));

    const btn = screen.getByTestId("btn-remediate-upsize-velocity");
    expect(btn).toBeInTheDocument();
    expect(btn.textContent).toBe("Upsize High-Velocity Pipes");

    fireEvent.click(btn);

    expect(hasVelocityWarningFlag(useAFSSStore.getState().lastResult.flags)).toBe(false);
    expect(screen.queryByTestId("btn-remediate-upsize-velocity")).toBeNull();
  });

  it("NetworkDagTableEditor renders btn-upsize-high-velocity-pipes when high-velocity edges exist and clears them on click", () => {
    const input = buildUndersizedEh1GriddedInput();
    useAFSSStore.getState().loadProjectInput(input);
    expect(hasVelocityWarningFlag(useAFSSStore.getState().lastResult.flags)).toBe(true);

    render(React.createElement(NetworkDagTableEditor));

    const btn = screen.getByTestId("btn-upsize-high-velocity-pipes");
    expect(btn).toBeInTheDocument();
    expect(btn.textContent).toBe("Upsize High-Velocity Pipes");

    fireEvent.click(btn);

    expect(hasVelocityWarningFlag(useAFSSStore.getState().lastResult.flags)).toBe(false);
    expect(screen.queryByTestId("btn-upsize-high-velocity-pipes")).toBeNull();
  });
});
