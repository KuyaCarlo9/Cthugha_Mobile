// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FT_TO_M } from "../../src/engine/units";
import { CanvasInspector } from "../../src/features/canvas/CanvasInspector";
import { CanvasToolbar } from "../../src/features/canvas/CanvasToolbar";
import { LayoutCanvas25D, getSnapStepFt, snapCoordFt } from "../../src/features/canvas/LayoutCanvas25D";
import { useAFSSStore } from "../../src/store/useAFSSStore";

function mockSvgRect(svg: SVGSVGElement) {
  Object.defineProperty(svg, "getBoundingClientRect", {
    configurable: true,
    value: () => ({
      left: 0,
      top: 0,
      width: 800,
      height: 540,
      right: 800,
      bottom: 540,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    }),
  });
}

describe("Tier 3 2.5D Canvas Components", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
    useAFSSStore.getState().openIn25DCanvas();
  });

  afterEach(() => {
    cleanup();
  });

  it("computes adaptive SI (0.50 m / 0.25 m) and US (1.0 ft / 0.5 ft) snap steps accurately", () => {
    expect(getSnapStepFt("SI", "STANDARD")).toBeCloseTo(0.5 / FT_TO_M, 9);
    expect(getSnapStepFt("SI", "FINE")).toBeCloseTo(0.25 / FT_TO_M, 9);
    expect(getSnapStepFt("SI", "FREE")).toBe(0);

    expect(getSnapStepFt("US", "STANDARD")).toBe(1.0);
    expect(getSnapStepFt("US", "FINE")).toBe(0.5);
    expect(getSnapStepFt("US", "FREE")).toBe(0);

    const siStep = getSnapStepFt("SI", "STANDARD");
    expect(snapCoordFt(siStep * 3.1, siStep)).toBeCloseTo(siStep * 3, 9);
    expect(snapCoordFt(12.37, 0)).toBe(12.37);
  });

  it("renders SVG canvas with defs marker, edges, labels, flow arrows, vertical riser badges, and no E2E-01/02 violations", () => {
    render(
      React.createElement(
        "div",
        null,
        React.createElement(CanvasToolbar),
        React.createElement(LayoutCanvas25D),
        React.createElement(CanvasInspector),
      ),
    );

    const svg = screen.getByTestId("canvas-25d-svg") as unknown as SVGSVGElement;
    expect(svg).toBeInTheDocument();
    expect(svg.querySelector("defs marker#afss-flow-arrow-head")).not.toBeNull();

    // E2E-01: zero <table> or <td>
    expect(document.querySelectorAll("table, td").length).toBe(0);

    // E2E-02: zero buttons matching /calculate|submit|run/i
    const allButtons = screen.getAllByRole("button");
    for (const btn of allButtons) {
      const label = btn.getAttribute("aria-label") || btn.textContent || "";
      expect(label).not.toMatch(/calculate|submit|run/i);
    }

    const net = useAFSSStore.getState().projectInput.network;
    expect(net.kind).toBe("graph");
    if (net.kind !== "graph") return;

    const firstEdge = net.edges[0];
    expect(screen.getByTestId(`canvas-edge-label-${firstEdge.id}`)).toBeInTheDocument();
    expect(screen.getByTestId(`canvas-flow-arrow-${firstEdge.id}`)).toBeInTheDocument();

    // Vertical riser badge on RISER edge (which drops from z=39.37 ft to z=0)
    const riserEdge = net.edges.find((e) => e.group === "RISER");
    expect(riserEdge).toBeDefined();
    if (riserEdge) {
      expect(screen.getByTestId(`canvas-vertical-badge-${riserEdge.id}`)).toHaveTextContent(/↑ \+/);
    }

    // Zoom HUD buttons
    fireEvent.click(screen.getByTestId("btn-canvas-zoom-in"));
    const zoomedVb = svg.getAttribute("viewBox");
    expect(zoomedVb).toBeTruthy();
    fireEvent.click(screen.getByTestId("btn-canvas-zoom-out"));
    fireEvent.click(screen.getByTestId("btn-canvas-zoom-fit"));
  });

  it("supports tool placement for sprinkler, standpipe, pump room, cistern, and pipe drawing", () => {
    render(
      React.createElement(
        "div",
        null,
        React.createElement(CanvasToolbar),
        React.createElement(LayoutCanvas25D),
      ),
    );

    const svg = screen.getByTestId("canvas-25d-svg") as unknown as SVGSVGElement;
    mockSvgRect(svg);

    // Add Standpipe Valve
    fireEvent.click(screen.getByTestId("canvas-tool-add-standpipe"));
    fireEvent.pointerDown(svg, { clientX: 200, clientY: 150 });
    let net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const standpipeNode = net.nodes.find((n) => n.kind === "STANDPIPE_OUTLET");
    expect(standpipeNode).toBeDefined();
    if (standpipeNode) {
      expect(screen.getByTestId(`canvas-node-standpipe-${standpipeNode.id}`)).toBeInTheDocument();
    }

    // Add Pump Room
    fireEvent.click(screen.getByTestId("canvas-tool-add-pump-room"));
    fireEvent.pointerDown(svg, { clientX: 300, clientY: 200 });
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const pumpRoomNode = net.nodes.find((n) => n.kind === "PUMP_ROOM");
    expect(pumpRoomNode).toBeDefined();
    if (pumpRoomNode) {
      expect(screen.getByTestId(`canvas-node-pump-room-${pumpRoomNode.id}`)).toBeInTheDocument();
    }

    // Add Cistern
    fireEvent.click(screen.getByTestId("canvas-tool-add-cistern"));
    fireEvent.pointerDown(svg, { clientX: 400, clientY: 250 });
    net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const cisternNode = net.nodes.find((n) => n.kind === "CISTERN");
    expect(cisternNode).toBeDefined();
    if (cisternNode) {
      expect(screen.getByTestId(`canvas-node-cistern-${cisternNode.id}`)).toBeInTheDocument();
    }

    // Draw Pipe between Standpipe and Pump Room
    expect(standpipeNode && pumpRoomNode).toBeTruthy();
    if (standpipeNode && pumpRoomNode) {
      const prevEdgeCount = net.edges.length;
      fireEvent.click(screen.getByTestId("canvas-tool-draw-pipe"));
      fireEvent.pointerDown(screen.getByTestId(`canvas-node-${standpipeNode.id}`), {
        clientX: 200,
        clientY: 150,
      });
      fireEvent.pointerDown(screen.getByTestId(`canvas-node-${pumpRoomNode.id}`), {
        clientX: 300,
        clientY: 200,
      });
      const updatedNet = useAFSSStore.getState().projectInput.network;
      if (updatedNet.kind !== "graph") throw new Error("Expected graph");
      expect(updatedNet.edges.length).toBe(prevEdgeCount + 1);
    }
  });

  it("supports keyboard nudging, pointer dragging, reducer callouts, and spatial red-flag badges", () => {
    render(React.createElement(LayoutCanvas25D));

    const svg = screen.getByTestId("canvas-25d-svg") as unknown as SVGSVGElement;
    mockSvgRect(svg);

    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const sprinkler = net.nodes.find((n) => n.kind === "SPRINKLER");
    expect(sprinkler).toBeDefined();
    if (!sprinkler) return;

    const initialX = sprinkler.xFt;
    const initialY = sprinkler.yFt;
    const nodeEl = screen.getByTestId(`canvas-node-${sprinkler.id}`);

    // Keyboard ArrowRight + Shift+ArrowUp nudges by 1 grid step
    fireEvent.keyDown(nodeEl, { key: "ArrowRight" });
    fireEvent.keyDown(nodeEl, { key: "ArrowUp", shiftKey: true });

    const stepFt = getSnapStepFt("SI", "STANDARD");
    const updatedNet = useAFSSStore.getState().projectInput.network;
    if (updatedNet.kind !== "graph") throw new Error("Expected graph");
    const moved = updatedNet.nodes.find((n) => n.id === sprinkler.id)!;
    expect(moved.xFt).toBeCloseTo(snapCoordFt(initialX + stepFt, stepFt), 6);
    expect(moved.yFt).toBeCloseTo(snapCoordFt(initialY - stepFt, stepFt), 6);

    // Move sprinkler outside room boundary to trigger spatial red-flag badge
    act(() => {
      useAFSSStore.getState().moveCanvasNode(sprinkler.id, -50, -50);
    });
    const violations = useAFSSStore.getState().lastResult.payload?.spatialViolations ?? [];
    expect(violations.some((v) => v.elementId === sprinkler.id)).toBe(true);
    expect(screen.getByTestId(`canvas-spatial-flag-${sprinkler.id}`)).toBeInTheDocument();

    // Verify reducer callout marker renders when reducerCallouts exist
    const callouts = useAFSSStore.getState().lastResult.payload?.reducerCallouts ?? [];
    if (callouts.length > 0) {
      expect(screen.getByTestId(`canvas-reducer-callout-${callouts[0].nodeId}`)).toBeInTheDocument();
    }
  });

  it("wires CanvasToolbar toggles, snap selector, underlay popover, reset graph, and back button", () => {
    render(React.createElement(CanvasToolbar));

    fireEvent.click(screen.getByTestId("btn-canvas-view-options"));
    fireEvent.change(screen.getByTestId("select-canvas-snap"), { target: { value: "FINE" } });
    expect(useAFSSStore.getState().canvasSnapMode).toBe("FINE");

    fireEvent.click(screen.getByTestId("checkbox-canvas-flow-arrows"));
    expect(useAFSSStore.getState().canvasShowFlowArrows).toBe(false);

    fireEvent.click(screen.getByTestId("checkbox-canvas-pipe-labels"));
    expect(useAFSSStore.getState().canvasShowPipeLabels).toBe(false);

    fireEvent.click(screen.getByTestId("checkbox-canvas-spatial-flags"));
    expect(useAFSSStore.getState().canvasShowSpatialFlags).toBe(false);

    fireEvent.click(screen.getByTestId("btn-canvas-underlay"));
    expect(screen.getByTestId("canvas-underlay-popover")).toBeInTheDocument();

    act(() => {
      useAFSSStore.getState().setCanvasUnderlay({
        name: "floor1.png",
        dataUrl: "data:image/png;base64,AAA=",
        opacity: 0.4,
        scaleFtPerPx: 0.1,
        offsetXFt: 0,
        offsetYFt: 0,
      });
    });
    expect(screen.getByTestId("input-canvas-underlay-opacity")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("btn-canvas-underlay-clear"));
    expect(useAFSSStore.getState().canvasUnderlay).toBeNull();

    fireEvent.click(screen.getByTestId("btn-canvas-reset-graph"));
    fireEvent.click(screen.getByTestId("btn-confirm-reset-graph"));
    expect(useAFSSStore.getState().workspaceMode).toBe("CANVAS_25D");

    fireEvent.click(screen.getByTestId("btn-back-to-form"));
    expect(useAFSSStore.getState().workspaceMode).toBe("FORM_AND_VERDICT");
  });

  it("edits node X/Y/Z/K, edge properties, room boundary, and updates live verdict in CanvasInspector", () => {
    render(
      React.createElement(
        "div",
        null,
        React.createElement(LayoutCanvas25D),
        React.createElement(CanvasInspector),
      ),
    );

    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const sprinkler = net.nodes.find((n) => n.kind === "SPRINKLER")!;
    act(() => {
      useAFSSStore.getState().setSelectedCanvasNodeId(sprinkler.id);
    });

    // Edit Z elevation in SI meters (e.g. 5.0 m) and verify 3D length / riser badge updates
    const zInput = screen.getByTestId("inspector-node-z");
    fireEvent.focus(zInput);
    fireEvent.change(zInput, { target: { value: "5" } });
    fireEvent.blur(zInput);

    const updatedNet = useAFSSStore.getState().projectInput.network;
    if (updatedNet.kind !== "graph") throw new Error("Expected graph");
    const updatedSprinkler = updatedNet.nodes.find((n) => n.id === sprinkler.id)!;
    expect(updatedSprinkler.zFt).toBeCloseTo(5 / FT_TO_M, 5);

    const connectedEdge = updatedNet.edges.find(
      (e) => e.fromNodeId === sprinkler.id || e.toNodeId === sprinkler.id,
    )!;
    expect(screen.getByTestId(`canvas-vertical-badge-${connectedEdge.id}`)).toBeInTheDocument();

    // Edit Edge properties
    act(() => {
      useAFSSStore.getState().setSelectedCanvasEdgeId(connectedEdge.id);
    });
    fireEvent.change(screen.getByTestId("inspector-edge-nominal"), { target: { value: "2" } });
    fireEvent.click(screen.getByTestId("inspector-edge-lock"));
    const edgeAfter = (
      useAFSSStore.getState().projectInput.network as Extract<typeof updatedNet, { kind: "graph" }>
    ).edges.find((e) => e.id === connectedEdge.id)!;
    expect(edgeAfter.nominalIn).toBe("2");
    expect(edgeAfter.isSizeLocked).toBe(true);

    // Edit Room Boundary #1 ceiling height to 10 m (> 9.14 m CMDA limit) and verify live red-flag list updates
    fireEvent.click(screen.getByTestId("inspector-tab-room"));
    const ceilingInput = screen.getByTestId("inspector-boundary-ceiling");
    fireEvent.focus(ceilingInput);
    fireEvent.change(ceilingInput, { target: { value: "10" } });
    fireEvent.blur(ceilingInput);

    expect(screen.getByTestId("canvas-live-verdict")).toBeInTheDocument();
    expect(screen.getByTestId("canvas-red-flag-list")).toHaveTextContent(
      "SPATIAL_CEILING_HEIGHT_EXCEEDS_CMDA",
    );
  });

  it("pushes Undo snapshot on Delete Node / Delete Edge and restores via Undo button or Ctrl+Z", () => {
    render(
      React.createElement(
        "div",
        null,
        React.createElement(LayoutCanvas25D),
        React.createElement(CanvasInspector),
      ),
    );

    const netBefore = useAFSSStore.getState().projectInput.network;
    if (netBefore.kind !== "graph") throw new Error("Expected graph");
    const edgeCountBefore = netBefore.edges.length;
    const nodeCountBefore = netBefore.nodes.length;

    const sprinkler = netBefore.nodes.find((n) => n.kind === "SPRINKLER")!;
    act(() => {
      useAFSSStore.getState().setSelectedCanvasNodeId(sprinkler.id);
    });
    fireEvent.click(screen.getByTestId("btn-delete-node"));
    const afterNodeDelete = useAFSSStore.getState().projectInput.network;
    if (afterNodeDelete.kind !== "graph") throw new Error("Expected graph");
    expect(afterNodeDelete.nodes.length).toBeLessThan(nodeCountBefore);
    expect(screen.getByTestId("canvas-undo-toast")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("btn-canvas-undo"));
    const restoredAfterClick = useAFSSStore.getState().projectInput.network;
    if (restoredAfterClick.kind !== "graph") throw new Error("Expected graph");
    expect(restoredAfterClick.nodes.length).toBe(nodeCountBefore);
    expect(restoredAfterClick.edges.length).toBe(edgeCountBefore);

    // Delete edge and restore via Ctrl+Z
    const firstEdge = restoredAfterClick.edges[0];
    act(() => {
      useAFSSStore.getState().setSelectedCanvasEdgeId(firstEdge.id);
    });
    fireEvent.click(screen.getByTestId("btn-delete-edge"));
    const afterEdgeDelete = useAFSSStore.getState().projectInput.network;
    if (afterEdgeDelete.kind !== "graph") throw new Error("Expected graph");
    expect(afterEdgeDelete.edges.length).toBe(edgeCountBefore - 1);

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    const restoredAfterCtrlZ = useAFSSStore.getState().projectInput.network;
    if (restoredAfterCtrlZ.kind !== "graph") throw new Error("Expected graph");
    expect(restoredAfterCtrlZ.edges.length).toBe(edgeCountBefore);
  });

  it("supports manual edge length editing when 3D length is disabled (C2) and adds default boundary (H7)", () => {
    render(
      React.createElement(
        "div",
        null,
        React.createElement(LayoutCanvas25D),
        React.createElement(CanvasInspector),
      ),
    );

    const net = useAFSSStore.getState().projectInput.network;
    if (net.kind !== "graph") throw new Error("Expected graph");
    const firstEdge = net.edges[0];
    act(() => {
      useAFSSStore.getState().setSelectedCanvasEdgeId(firstEdge.id);
    });

    fireEvent.click(screen.getByTestId("inspector-edge-3d-length"));
    const lengthInput = screen.getByTestId("inspector-edge-length");
    fireEvent.focus(lengthInput);
    fireEvent.change(lengthInput, { target: { value: "9.5" } });
    fireEvent.blur(lengthInput);

    const updatedNet = useAFSSStore.getState().projectInput.network;
    if (updatedNet.kind !== "graph") throw new Error("Expected graph");
    const updatedEdge = updatedNet.edges.find((e) => e.id === firstEdge.id)!;
    expect(updatedEdge.use3DGeometryLength).toBe(false);
    expect(updatedEdge.lengthFt).toBeCloseTo(9.5 / FT_TO_M, 5);

    // Strip boundaries in store and verify btn-add-default-boundary restores ROOM_1
    act(() => {
      useAFSSStore.setState((s) => ({
        projectInput:
          s.projectInput.network.kind === "graph"
            ? {
                ...s.projectInput,
                network: { ...s.projectInput.network, boundaries: [] },
              }
            : s.projectInput,
      }));
    });
    fireEvent.click(screen.getByTestId("inspector-tab-room"));
    fireEvent.click(screen.getByTestId("btn-add-default-boundary"));
    const netAfterRoom = useAFSSStore.getState().projectInput.network;
    if (netAfterRoom.kind !== "graph") throw new Error("Expected graph");
    expect(netAfterRoom.boundaries?.length).toBe(1);
  });
});
