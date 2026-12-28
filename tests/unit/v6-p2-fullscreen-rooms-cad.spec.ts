// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/App";
import { MobileCadSheet } from "../../src/features/mobile/floorplan/MobileCadSheet";
import { MobileFloorGridCanvas } from "../../src/features/mobile/floorplan/MobileFloorGridCanvas";
import { useAFSSStore } from "../../src/store/useAFSSStore";

beforeAll(() => {
  if (typeof globalThis.PointerEvent === "undefined") {
    class MockPointerEvent extends MouseEvent {
      readonly pointerId: number;
      readonly pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerId = init.pointerId ?? 0;
        this.pointerType = init.pointerType ?? "touch";
      }
    }
    (globalThis as unknown as { PointerEvent: typeof MockPointerEvent }).PointerEvent = MockPointerEvent;
  }
});

const FORBIDDEN_BUTTON_WORDS = /\b(calculate|submit|run)\b/i;

function assertButtonsCompliant(container: HTMLElement) {
  const buttons = Array.from(container.querySelectorAll("button"));
  for (const btn of buttons) {
    const label = `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`.trim();
    expect(label, `GM-51 violation on button: "${label}"`).not.toMatch(FORBIDDEN_BUTTON_WORDS);
  }
}

function mockSvgRect(el: Element, rect: { left: number; top: number; width: number; height: number }) {
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
    x: rect.left,
    y: rect.top,
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
    right: rect.left + rect.width,
    bottom: rect.top + rect.height,
    toJSON: () => rect,
  });
}

function parseViewBoxWidth(svg: Element): number {
  const parts = (svg.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
  return parts[2] ?? Number.NaN;
}

function parseViewBoxMinX(svg: Element): number {
  const parts = (svg.getAttribute("viewBox") ?? "").split(/\s+/).map(Number);
  return parts[0] ?? Number.NaN;
}

function seedFloorWithRoom() {
  const store = useAFSSStore.getState();
  store.ensureFloorsInitialized();
  const floor1Id = useAFSSStore.getState().projectInput.floors?.[0]?.id ?? "floor-1f";
  const roomId = store.addRoomWithDetails({
    floorId: floor1Id,
    label: "Main Office",
    hazardClass: "LH",
    widthFt: 20,
    heightFt: 16,
    originXFt: 0,
    originYFt: 0,
    ceilingHeightFt: 10,
  });
  store.setActiveFloorId(floor1Id);
  return { floor1Id, roomId };
}

function getRoomById(roomId: string) {
  const net = useAFSSStore.getState().projectInput.network;
  if (net.kind !== "graph") return undefined;
  return (net.boundaries ?? []).find((r) => r.id === roomId);
}

describe("v6.0.0 Phase V600-P2 Full-Screen Mobile CAD Layout (Step 1: Rooms)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    store.setDisplayUnitSystem("SI");
    store.setAppMode("HOME");
    store.setFloorPlanStep("ROOMS");
    store.setActiveFloorId(null);
    store.setCanvasLayoutLocked(false);
    store.setTraceFloorEnabled(false);
    store.setTraceFloorId(null);
    store.dismissToast();
    store.closeConfirmDialog();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("locks viewport frame fullscreen and hides footer on ROOMS and SPRINKLERS, restores on DELIVERABLES and HOME", () => {
    const { container } = render(React.createElement(App));

    // HOME: normal shell, footer visible
    expect(screen.getByTestId("mobile-viewport-frame")).not.toHaveClass("mobile-frame--cad-fullscreen");
    expect(screen.getByTestId("mobile-footer")).toBeInTheDocument();

    // FLOOR_PLAN -> ROOMS: fullscreen locked, footer hidden
    fireEvent.click(screen.getByTestId("launch-floor-plan-btn"));
    expect(screen.getByTestId("mobile-viewport-frame")).toHaveClass("mobile-frame--cad-fullscreen");
    expect(screen.queryByTestId("mobile-footer")).toBeNull();
    expect(screen.getByTestId("floorplan-stepper")).toBeInTheDocument();
    expect(screen.getByTestId("cad-floor-picker-btn")).toBeInTheDocument();
    expect(screen.getByTestId("cad-rooms-count-chip")).toHaveTextContent("0 rooms");
    expect(screen.getByTestId("rooms-side-rail")).toBeInTheDocument();
    // Single floor: trace chip & trace rail button hidden
    expect(screen.queryByTestId("cad-trace-chip-btn")).toBeNull();
    expect(screen.queryByTestId("rail-trace-btn")).toBeNull();
    assertButtonsCompliant(container);

    // Step 2: SPRINKLERS stays fullscreen, footer hidden
    fireEvent.click(screen.getByTestId("next-to-sprinklers-btn"));
    expect(screen.getByTestId("mobile-viewport-frame")).toHaveClass("mobile-frame--cad-fullscreen");
    expect(screen.queryByTestId("mobile-footer")).toBeNull();
    assertButtonsCompliant(container);

    // Step 3: DELIVERABLES restores normal shell and footer
    fireEvent.click(screen.getByTestId("floorplan-step-deliverables"));
    expect(screen.getByTestId("mobile-viewport-frame")).not.toHaveClass("mobile-frame--cad-fullscreen");
    expect(screen.getByTestId("mobile-footer")).toBeInTheDocument();
  });

  it("shows Trace chip and rail button when 2+ floors exist and opens TraceFloorBar sheet cleanly", () => {
    const store = useAFSSStore.getState();
    store.setAppMode("FLOOR_PLAN");
    const { floor1Id } = seedFloorWithRoom();
    store.addFloor({ name: "2F", kind: "MAIN", slabElevationFt: 12, floorToFloorHeightFt: 12 });

    const { container } = render(React.createElement(App));
    expect(screen.getByTestId("cad-trace-chip-btn")).toHaveTextContent("Trace: Off");
    expect(screen.getByTestId("rail-trace-btn")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("rail-trace-btn"));
    expect(screen.getByTestId("trace-floor-sheet")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("trace-floor-toggle-btn"));
    expect(useAFSSStore.getState().traceFloorEnabled).toBe(true);
    expect(useAFSSStore.getState().traceFloorId).toBe(floor1Id);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("trace-floor-sheet")).toBeNull();
    expect(screen.getByTestId("cad-trace-chip-btn")).toHaveTextContent("Trace: 1F");
    assertButtonsCompliant(container);
  });

  it("closes Rooms list sheet cleanly before opening RoomFormSheet on Edit", () => {
    const store = useAFSSStore.getState();
    store.setAppMode("FLOOR_PLAN");
    const { roomId } = seedFloorWithRoom();

    render(React.createElement(App));
    expect(screen.getByTestId("cad-rooms-count-chip")).toHaveTextContent("1 room");

    fireEvent.click(screen.getByTestId("rail-rooms-list-btn"));
    expect(screen.getByTestId("rooms-list-sheet")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId(`edit-room-btn-${roomId}`));
    expect(screen.queryByTestId("rooms-list-sheet")).toBeNull();
    expect(screen.getByTestId("room-form-sheet")).toBeInTheDocument();
  });

  it("supports MobileCadSheet Escape and backdrop dismissal at z-index >= 90", () => {
    const onClose = vi.fn();
    render(
      React.createElement(
        MobileCadSheet,
        {
          isOpen: true,
          title: "Test Sheet",
          dataTestId: "test-cad-sheet",
          onClose,
        },
        React.createElement("div", null, "Body"),
      ),
    );

    const dialog = screen.getByTestId("test-cad-sheet");
    expect(dialog.parentElement).toHaveStyle({ zIndex: "90" });

    fireEvent.click(dialog.parentElement as Element);
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("supports 2-finger pinch zoom even when locked, and hides vertex handles when locked", () => {
    const { floor1Id, roomId } = seedFloorWithRoom();
    act(() => {
      useAFSSStore.getState().setCanvasLayoutLocked(true);
    });

    render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: roomId,
        onSelectRoom: vi.fn(),
        showInlineTraceBar: false,
      }),
    );

    const svg = screen.getByTestId("mobile-floor-grid-svg");
    mockSvgRect(svg, { left: 0, top: 0, width: 390, height: 500 });
    expect(screen.getByTestId("rooms-lock-badge")).toBeInTheDocument();
    expect(screen.queryByTestId(`room-vertex-handle-${roomId}-0`)).toBeNull();

    const widthBefore = parseViewBoxWidth(svg);
    fireEvent.pointerDown(svg, { pointerId: 1, clientX: 120, clientY: 250 });
    fireEvent.pointerDown(svg, { pointerId: 2, clientX: 220, clientY: 250 });
    fireEvent.pointerMove(svg, { pointerId: 2, clientX: 320, clientY: 250 });
    fireEvent.pointerUp(svg, { pointerId: 1, clientX: 120, clientY: 250 });
    fireEvent.pointerUp(svg, { pointerId: 2, clientX: 320, clientY: 250 });

    const widthAfter = parseViewBoxWidth(svg);
    expect(widthAfter).toBeLessThan(widthBefore);
  });

  it("pans when dragging a locked selected room instead of moving it, and drags + undoes once when unlocked", () => {
    const { floor1Id, roomId } = seedFloorWithRoom();
    const initialUndoLen = useAFSSStore.getState().graphUndoStack.length;
    const roomBefore = getRoomById(roomId);
    const initialX0 = roomBefore?.verticesFt[0].xFt ?? 0;

    // 1. Locked: dragging room pans canvas, never moves room
    act(() => {
      useAFSSStore.getState().setCanvasLayoutLocked(true);
    });
    const locked = render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: roomId,
        onSelectRoom: vi.fn(),
        showInlineTraceBar: false,
      }),
    );
    const svgLocked = screen.getByTestId("mobile-floor-grid-svg");
    mockSvgRect(svgLocked, { left: 0, top: 0, width: 390, height: 500 });
    const minXBefore = parseViewBoxMinX(svgLocked);
    const roomElLocked = screen.getByTestId(`floor-room-${roomId}`);
    fireEvent.pointerDown(roomElLocked, { pointerId: 10, clientX: 150, clientY: 250 });
    fireEvent.pointerMove(svgLocked, { pointerId: 10, clientX: 200, clientY: 250 });
    fireEvent.pointerUp(svgLocked, { pointerId: 10, clientX: 200, clientY: 250 });
    expect(parseViewBoxMinX(svgLocked)).toBeLessThan(minXBefore);
    expect(useAFSSStore.getState().graphUndoStack.length).toBe(initialUndoLen);
    locked.unmount();

    // 2. Unlocked: dragging selected room moves it and pushes undo snapshot ONCE per gesture
    act(() => {
      useAFSSStore.getState().setCanvasLayoutLocked(false);
    });
    render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: roomId,
        onSelectRoom: vi.fn(),
        showInlineTraceBar: false,
      }),
    );
    const svg = screen.getByTestId("mobile-floor-grid-svg");
    mockSvgRect(svg, { left: 0, top: 0, width: 390, height: 500 });
    const roomEl = screen.getByTestId(`floor-room-${roomId}`);
    fireEvent.pointerDown(roomEl, { pointerId: 11, clientX: 150, clientY: 250 });
    fireEvent.pointerMove(svg, { pointerId: 11, clientX: 210, clientY: 250 });
    fireEvent.pointerMove(svg, { pointerId: 11, clientX: 260, clientY: 250 });
    fireEvent.pointerUp(svg, { pointerId: 11, clientX: 260, clientY: 250 });

    const roomAfterDrag = getRoomById(roomId);
    expect((roomAfterDrag?.verticesFt[0].xFt ?? 0) - initialX0).not.toBe(0);
    expect(useAFSSStore.getState().graphUndoStack.length).toBe(initialUndoLen + 1);

    act(() => {
      useAFSSStore.getState().undoCanvasGraphChange();
    });
    const roomAfterUndo = getRoomById(roomId);
    expect(roomAfterUndo?.verticesFt[0].xFt).toBeCloseTo(initialX0, 5);
  });

  it("renders selected room floating pill and handles Copy and Delete confirm dialog", () => {
    const { floor1Id, roomId } = seedFloorWithRoom();
    const onSelectRoom = vi.fn();
    const onEditRoom = vi.fn();

    render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: roomId,
        onSelectRoom,
        onEditRoom,
        showInlineTraceBar: false,
      }),
    );

    const pill = screen.getByTestId("selected-room-pill");
    expect(pill).toHaveTextContent("Main Office");
    expect(pill).toHaveTextContent("LH");

    fireEvent.click(within(pill).getByTestId("selected-room-edit-btn"));
    expect(onEditRoom).toHaveBeenCalledTimes(1);

    fireEvent.click(within(pill).getByTestId("selected-room-copy-btn"));
    expect(onSelectRoom).toHaveBeenCalledTimes(1);

    fireEvent.click(within(pill).getByTestId("selected-room-delete-btn"));
    expect(useAFSSStore.getState().pendingConfirmDialog?.title).toBe("Delete Room");
  });
});
