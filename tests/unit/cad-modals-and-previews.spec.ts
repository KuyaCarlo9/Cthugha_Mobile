// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SplitWorkspace } from "../../src/features/workspace/SplitWorkspace";
import { useAFSSStore } from "../../src/store/useAFSSStore";

beforeAll(() => {
  if (typeof globalThis.PointerEvent === "undefined") {
    (globalThis as unknown as { PointerEvent: typeof MouseEvent }).PointerEvent = window.MouseEvent;
  }
});

function mockSvgRect(svg: SVGSVGElement, width = 1080, height = 720) {
  Object.defineProperty(svg, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      width,
      height,
      right: width,
      bottom: height,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  });
}

describe("Tier 3/4 CAD Pop-up Modals, Interactive Previews, Two-Stage Esc & Sprinkler Coverage", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
  });

  afterEach(() => {
    cleanup();
  });

  it("keeps cold-load Form & Verdict clean with canvasShowCoverage OFF by default and renders 3 interactive preview cards in CANVAS_25D", () => {
    render(React.createElement(SplitWorkspace));

    expect(useAFSSStore.getState().workspaceMode).toBe("FORM_AND_VERDICT");
    expect(useAFSSStore.getState().canvasShowCoverage).toBe(false);
    expect(screen.queryByTestId("cad-preview-cards-strip")).toBeNull();
    expect(document.querySelectorAll("table, td").length).toBe(0);

    act(() => {
      useAFSSStore.getState().openIn25DCanvas();
    });

    expect(screen.getByTestId("cad-preview-cards-strip")).toBeInTheDocument();
    expect(screen.getByTestId("cad-preview-card-room-polyline")).toBeInTheDocument();
    expect(screen.getByTestId("cad-preview-card-zone-assembly")).toBeInTheDocument();
    expect(screen.getByTestId("cad-preview-card-layout-25d")).toBeInTheDocument();
    expect(screen.queryByTestId("canvas-sprinkler-coverage-layer")).toBeNull();

    // Anti-cockpit invariants on CANVAS_25D cards + inline workspace
    expect(document.querySelectorAll("table, td").length).toBe(0);
    const buttons = screen.getAllByRole("button");
    for (const btn of buttons) {
      const label = btn.getAttribute("aria-label") || btn.textContent || "";
      expect(label).not.toMatch(/calculate|submit|run/i);
    }
  });

  it("auto-opens Room Polyline modal on Box -> Polyline, converts Polyline -> Box, supports two-stage Esc, and inspects walls on closed preview card", () => {
    useAFSSStore.getState().openIn25DCanvas();
    render(React.createElement(SplitWorkspace));

    // Simple Box -> Draw Polyline auto-opens ROOM_POLYLINE modal
    fireEvent.click(screen.getByTestId("btn-preview-mode-polyline"));
    expect(screen.getByTestId("cad-modal-room-polyline")).toBeInTheDocument();
    expect(useAFSSStore.getState().activeCadModal).toBe("ROOM_POLYLINE");

    const svg = screen.getByTestId("room-polyline-modal-svg") as unknown as SVGSVGElement;
    mockSvgRect(svg, 1000, 680);

    // Draw 2 draft vertices, press Esc once -> cancels draft WITHOUT closing modal
    fireEvent.pointerDown(svg, { clientX: 250, clientY: 200, button: 0 });
    fireEvent.pointerDown(svg, { clientX: 520, clientY: 200, button: 0 });
    expect(screen.getByTestId("btn-finish-polyline")).toHaveTextContent("(2)");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("cad-modal-room-polyline")).toBeInTheDocument();
    expect(screen.getByTestId("btn-finish-polyline")).toHaveTextContent("(0)");

    // Apply L-Shape preset (6 vertices), then convert Polyline -> Box (4 vertices)
    fireEvent.click(screen.getByTestId("btn-preset-l-shape"));
    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries?.[0]?.verticesFt.length).toBe(6);

    fireEvent.click(screen.getByTestId("btn-convert-polyline-to-box"));
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    expect(net.boundaries?.[0]?.verticesFt.length).toBe(4);
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_1?.footprintMode).toBe("BOX");

    // Re-apply L-shape and test second Esc closes modal when idle
    fireEvent.click(screen.getByTestId("btn-preset-l-shape"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
    expect(screen.queryByTestId("cad-modal-room-polyline")).toBeNull();

    // Click wall segment directly on compact preview card without reopening modal
    fireEvent.click(screen.getByTestId("preview-wall-segment-0"));
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
    const wallPill = screen.getByTestId("preview-wall-inspection-pill");
    expect(wallPill).toBeInTheDocument();
    expect(wallPill).toHaveTextContent(/Wall #1:/);
    expect(wallPill).toHaveTextContent(/Nearest Sprinkler Clearance/);
  });

  it("supports Multi-Zone Assembly modal add/rotate/overlap warnings and non-destructive Revert in 2.5D Layout modal", () => {
    useAFSSStore.getState().openIn25DCanvas();
    const initNet = useAFSSStore.getState().projectInput.network;
    if (initNet.kind !== "graph") throw new Error("Expected graph");
    const firstSprinkler = initNet.nodes.find((n) => n.kind === "SPRINKLER")!;
    expect(firstSprinkler).toBeDefined();
    // Create 1 pre-modal undo entry
    useAFSSStore.getState().pushCanvasUndoSnapshot();
    useAFSSStore.getState().moveCanvasNode(firstSprinkler.id, firstSprinkler.xFt + 1, firstSprinkler.yFt);
    const preModalUndoLen = useAFSSStore.getState().graphUndoStack.length;
    expect(preModalUndoLen).toBe(1);

    render(React.createElement(SplitWorkspace));

    // Open Zone Assembly modal, add a zone, rotate 90 deg, and check overlap when moved on top
    fireEvent.click(screen.getByTestId("btn-open-zone-assembly-modal"));
    expect(screen.getByTestId("cad-modal-zone-assembly")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("btn-assembly-add-zone"));
    fireEvent.click(screen.getByTestId("btn-zone-rot-90"));
    expect(useAFSSStore.getState().zoneCadMetaById.ROOM_2?.rotationDeg).toBe(90);

    // Move ROOM_2 far away to trigger Detached warning
    act(() => {
      useAFSSStore.getState().translateCanvasBoundary("ROOM_2", 120, 0);
    });
    expect(screen.getByTestId("assembly-detached-warning")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("btn-cad-modal-done"));
    const preLayoutUndoLen = useAFSSStore.getState().graphUndoStack.length;

    // Open 2.5D Layout modal, test two-stage Esc for pending pipe, edit, then Revert preserves pre-modal undo stack
    fireEvent.click(screen.getByTestId("btn-open-layout-25d-modal"));
    expect(screen.getByTestId("cad-modal-layout-25d")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("canvas-tool-draw-pipe"));
    fireEvent.pointerDown(screen.getByTestId("canvas-node-R_TOP"));
    expect(screen.getByText(/Pipe start: R_TOP/i)).toBeInTheDocument();

    // First Esc cancels pending pipe ONLY; modal stays open
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.getByTestId("cad-modal-layout-25d")).toBeInTheDocument();
    expect(screen.queryByText(/Pipe start: R_TOP/i)).toBeNull();

    // Mutate inside modal then Revert (restores pre-open snapshot and closes cleanly, preserving prior undo history)
    const netBeforeModalEdit = useAFSSStore.getState().projectInput.network;
    const countBeforeModalEdit = netBeforeModalEdit.kind === "graph" ? netBeforeModalEdit.nodes.length : 0;
    act(() => {
      useAFSSStore.getState().addCanvasNode({ kind: "JUNCTION", xFt: 5, yFt: 5, zFt: 12 });
    });
    fireEvent.click(screen.getByTestId("btn-cad-modal-revert"));
    const netAfterRevert = useAFSSStore.getState().projectInput.network;
    const countAfterRevert = netAfterRevert.kind === "graph" ? netAfterRevert.nodes.length : 0;
    expect(countAfterRevert).toBe(countBeforeModalEdit);
    expect(useAFSSStore.getState().graphUndoStack.length).toBe(preLayoutUndoLen);
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");

    // Re-open 2.5D Layout modal and test idle Esc closes modal
    fireEvent.click(screen.getByTestId("btn-open-layout-25d-modal"));
    fireEvent.keyDown(window, { key: "Escape" });
    expect(useAFSSStore.getState().activeCadModal).toBe("NONE");
  });

  it("toggles Sprinkler Coverage ON with clipPath, Protected % badge, cold-soldering rings, and CanvasInspector head metrics", () => {
    useAFSSStore.getState().openIn25DCanvas();
    render(React.createElement(SplitWorkspace));

    expect(screen.queryByTestId("canvas-sprinkler-coverage-layer")).toBeNull();
    fireEvent.click(screen.getByTestId("btn-preview-toggle-coverage"));

    expect(screen.getByTestId("canvas-sprinkler-coverage-layer")).toBeInTheDocument();
    expect(screen.getByTestId("canvas-zone-coverage-badge-ROOM_1")).toHaveTextContent(/Protected: \d+%/);

    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const sprinklers = net.nodes.filter((n) => n.kind === "SPRINKLER");
    expect(sprinklers.length).toBeGreaterThanOrEqual(2);

    // Select first sprinkler in inspector -> verify Head Coverage & Clearances card
    act(() => {
      useAFSSStore.getState().setSelectedCanvasNodeId(sprinklers[0].id);
    });
    const covCard = screen.getByTestId("inspector-sprinkler-coverage-card");
    expect(covCard).toBeInTheDocument();
    expect(covCard).toHaveTextContent(/z_head \/ H_clear/);
    expect(covCard).toHaveTextContent(/Solved P_i & Q_i/);
    expect(covCard).toHaveTextContent(/R_eff & A_wet/);
    expect(covCard).toHaveTextContent(/NFPA 13 Max/);

    // Move two sprinklers within 4 ft (< 6 ft cold soldering) -> red interference ring renders
    act(() => {
      useAFSSStore.getState().moveCanvasNode(sprinklers[0].id, sprinklers[1].xFt + 3, sprinklers[1].yFt);
    });
    expect(
      document.querySelector('[data-testid^="canvas-coverage-interference-COLD_SOLDERING_"]'),
    ).toBeInTheDocument();
  });

  it("supports Standby Head toggle, Pipe Group selector, and Isolate Remote Area in 2.5D Layout", () => {
    useAFSSStore.getState().openIn25DCanvas();
    // Add extra sprinklers so active count exceeds remote area head count
    for (let i = 0; i < 16; i += 1) {
      useAFSSStore.getState().addCanvasNode({
        kind: "SPRINKLER",
        xFt: 5 + i * 8,
        yFt: 5,
        zFt: 12,
      });
    }

    render(React.createElement(SplitWorkspace));
    fireEvent.click(screen.getByRole("button", { name: /Open 2\.5D Layout Editor/i }));

    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const firstSprinkler = net.nodes.find((n) => n.kind === "SPRINKLER");
    const firstEdge = net.edges[0];
    expect(firstSprinkler).toBeDefined();
    expect(firstEdge).toBeDefined();

    // Select sprinkler -> toggle Standby Head
    act(() => {
      useAFSSStore.getState().setSelectedCanvasNodeId(firstSprinkler!.id);
    });
    const standbyBtn = screen.getByTestId("btn-toggle-standby-head");
    expect(standbyBtn).toHaveTextContent("Set Standby");
    fireEvent.click(standbyBtn);
    expect(screen.getByTestId(`canvas-node-standby-${firstSprinkler!.id}`)).toBeInTheDocument();
    expect(screen.getByTestId("btn-toggle-standby-head")).toHaveTextContent("Set Flowing");

    // Select edge -> change Pipe Group
    act(() => {
      useAFSSStore.getState().setSelectedCanvasEdgeId(firstEdge.id);
    });
    const groupSelect = screen.getByTestId("inspector-edge-group") as HTMLSelectElement;
    fireEvent.change(groupSelect, { target: { value: "FEED_MAIN" } });
    const updatedNet = useAFSSStore.getState().projectInput.network;
    if (updatedNet.kind !== "graph") throw new Error("Expected graph");
    expect(updatedNet.edges.find((e) => e.id === firstEdge.id)?.group).toBe("FEED_MAIN");

    // Isolate Remote Area button visible when active sprinklers > remoteN
    const isolateBtn = screen.getByTestId("btn-isolate-remote-area");
    fireEvent.click(isolateBtn);
    const postIsolateNet = useAFSSStore.getState().projectInput.network;
    if (postIsolateNet.kind !== "graph") throw new Error("Expected graph");
    expect(postIsolateNet.nodes.filter((n) => n.kind === "SPRINKLER").length).toBeLessThan(
      net.nodes.filter((n) => n.kind === "SPRINKLER").length,
    );
  });

  it("supports toolbar Auto-Layout confirmation, Undo restoration, Room Boundary Auto-Layout Zone, and enforces anti-cockpit canvas invariants", () => {
    useAFSSStore.getState().openIn25DCanvas();
    const room2Id = useAFSSStore.getState().addCanvasZoneBoundary({
      label: "East Wing",
      widthFt: 30,
      heightFt: 24,
      ceilingHeightFt: 12,
    });
    expect(room2Id).toBe("ROOM_2");

    const preNet = useAFSSStore.getState().projectInput.network;
    if (preNet.kind !== "graph") throw new Error("Expected graph");
    const origSprinkler = preNet.nodes.find((n) => n.kind === "SPRINKLER")!;
    const origEdge = preNet.edges[0]!;
    expect(origSprinkler).toBeDefined();
    expect(origEdge).toBeDefined();

    // Mark an existing sprinkler as standby and select a node + edge so we verify stale cleanup
    useAFSSStore.getState().toggleStandbyHead(origSprinkler.id);
    useAFSSStore.getState().setSelectedCanvasNodeId(origSprinkler.id);
    useAFSSStore.getState().setSelectedCanvasEdgeId(origEdge.id);

    const beforeAutoNet = useAFSSStore.getState().projectInput.network;
    if (beforeAutoNet.kind !== "graph") throw new Error("Expected graph");
    const beforeNodeIds = beforeAutoNet.nodes.map((n) => n.id);
    const beforeEdgeIds = beforeAutoNet.edges.map((e) => e.id);
    const beforeUndoLen = useAFSSStore.getState().graphUndoStack.length;
    expect(useAFSSStore.getState().headCadMetaById[origSprinkler.id]?.isStandbyHead).toBe(true);

    render(React.createElement(SplitWorkspace));

    const assertAntiCockpit = () => {
      expect(document.querySelectorAll("table, td").length).toBe(0);
      const buttons = screen.getAllByRole("button");
      for (const btn of buttons) {
        const label = btn.getAttribute("aria-label") || btn.textContent || "";
        expect(label).not.toMatch(/calculate|submit|run/i);
      }
    };

    assertAntiCockpit();

    // Clicking Auto-Layout when pipes exist opens inline two-click confirmation
    fireEvent.click(screen.getByTestId("btn-auto-layout-all"));
    expect(screen.getByTestId("btn-confirm-auto-layout-all")).toBeInTheDocument();
    expect(screen.getByTestId("btn-cancel-auto-layout-all")).toBeInTheDocument();
    assertAntiCockpit();

    // Cancel leaves graph untouched
    fireEvent.click(screen.getByTestId("btn-cancel-auto-layout-all"));
    expect(screen.getByTestId("btn-auto-layout-all")).toBeInTheDocument();
    const afterCancelNet = useAFSSStore.getState().projectInput.network;
    if (afterCancelNet.kind !== "graph") throw new Error("Expected graph");
    expect(afterCancelNet.nodes.map((n) => n.id)).toEqual(beforeNodeIds);

    // Confirm Auto-Layout generates heads/pipes across all zones, pushes Undo, and clears stale metadata/selection
    fireEvent.click(screen.getByTestId("btn-auto-layout-all"));
    fireEvent.click(screen.getByTestId("btn-confirm-auto-layout-all"));

    const afterAllState = useAFSSStore.getState();
    const afterAllNet = afterAllState.projectInput.network;
    if (afterAllNet.kind !== "graph") throw new Error("Expected graph");
    expect(afterAllNet.nodes.some((n) => n.id.startsWith("H_ROOM_1_"))).toBe(true);
    expect(afterAllNet.nodes.some((n) => n.id.startsWith("H_ROOM_2_"))).toBe(true);
    expect(afterAllState.graphUndoStack.length).toBe(beforeUndoLen + 1);
    expect(afterAllState.graphRedoStack.length).toBe(0);
    expect(afterAllState.headCadMetaById[origSprinkler.id]).toBeUndefined();
    expect(afterAllState.selectedCanvasNodeId).toBeNull();
    expect(afterAllState.selectedCanvasEdgeId).toBeNull();

    // Undo via toolbar button restores prior layout + standby metadata cleanly
    fireEvent.click(screen.getByTestId("btn-toolbar-undo"));
    const afterUndoState = useAFSSStore.getState();
    const afterUndoNet = afterUndoState.projectInput.network;
    if (afterUndoNet.kind !== "graph") throw new Error("Expected graph");
    expect(afterUndoNet.nodes.map((n) => n.id)).toEqual(beforeNodeIds);
    expect(afterUndoNet.edges.map((e) => e.id)).toEqual(beforeEdgeIds);
    expect(afterUndoState.headCadMetaById[origSprinkler.id]?.isStandbyHead).toBe(true);
    expect(afterUndoState.graphRedoStack.length).toBe(1);

    // Switch to Room Boundary inspector tab and trigger single-zone Auto-Layout Zone on ROOM_2
    fireEvent.click(screen.getByTestId("inspector-tab-room"));
    const zoneSelect = screen.getByTestId("inspector-select-zone") as HTMLSelectElement;
    fireEvent.change(zoneSelect, { target: { value: "ROOM_2" } });
    const autoZoneBtn = screen.getByTestId("btn-auto-layout-zone");
    expect(autoZoneBtn).toHaveTextContent("Auto-Layout Zone");
    assertAntiCockpit();

    fireEvent.click(autoZoneBtn);
    const afterZoneState = useAFSSStore.getState();
    const afterZoneNet = afterZoneState.projectInput.network;
    if (afterZoneNet.kind !== "graph") throw new Error("Expected graph");
    expect(afterZoneNet.nodes.some((n) => n.id.startsWith("H_ROOM_2_"))).toBe(true);
    // ROOM_1 standby node outside ROOM_2 is preserved
    expect(afterZoneNet.nodes.some((n) => n.id === origSprinkler.id)).toBe(true);
    expect(afterZoneState.headCadMetaById[origSprinkler.id]?.isStandbyHead).toBe(true);
    expect(afterZoneState.graphRedoStack.length).toBe(0);

    assertAntiCockpit();
  });
});
