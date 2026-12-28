// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MobileFloorGridCanvas } from "../../src/features/mobile/floorplan/MobileFloorGridCanvas";
import { MobileSprinklerCanvas } from "../../src/features/mobile/floorplan/MobileSprinklerCanvas";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const FORBIDDEN_BUTTON_WORDS = /\b(calculate|submit|run)\b/i;

function assertButtonsCompliant(container: HTMLElement) {
  const buttons = Array.from(container.querySelectorAll("button"));
  expect(buttons.length).toBeGreaterThan(0);
  for (const btn of buttons) {
    const label = `${btn.textContent ?? ""} ${btn.getAttribute("aria-label") ?? ""}`.trim();
    expect(label, `GM-51 violation on button: "${label}"`).not.toMatch(FORBIDDEN_BUTTON_WORDS);
  }
}

function seedSingleFloorWithRoom() {
  const store = useAFSSStore.getState();
  store.ensureFloorsInitialized();
  const floor1Id = useAFSSStore.getState().projectInput.floors?.[0]?.id ?? "floor-1f";
  store.addRoomWithDetails({
    floorId: floor1Id,
    label: "Office 1F",
    hazardClass: "LH",
    widthFt: 30,
    heightFt: 20,
    originXFt: 0,
    originYFt: 0,
    ceilingHeightFt: 10,
  });
  store.setActiveFloorId(floor1Id);
  return floor1Id;
}

function seedTwoFloorProject() {
  const floor1Id = seedSingleFloorWithRoom();
  const floor2Id = useAFSSStore.getState().addFloor({
    name: "2F",
    kind: "MAIN",
    slabElevationFt: 12,
    floorToFloorHeightFt: 12,
  });
  return { floor1Id, floor2Id };
}

describe("v5.1.0 Phase 2 TraceFloorBar & Ghost Overlay UI (V510-P2-D)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    store.setDisplayUnitSystem("US");
    store.setAppMode("FLOOR_PLAN");
    store.setFloorPlanStep("ROOMS");
    store.setActiveFloorId(null);
    store.setTraceFloorEnabled(false);
    store.setTraceFloorId(null);
    store.setTraceSnapEnabled(true);
    store.dismissToast();
    store.closeConfirmDialog();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("does not render trace-floor-bar on a single-floor project (1F only) in Step 1 or Step 2", () => {
    const floor1Id = seedSingleFloorWithRoom();

    const step1 = render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );
    expect(screen.queryByTestId("trace-floor-bar")).toBeNull();
    expect(screen.queryByTestId("trace-floor-ghost-layer")).toBeNull();
    assertButtonsCompliant(step1.container);
    step1.unmount();

    const step2 = render(
      React.createElement(MobileSprinklerCanvas, {
        floorId: floor1Id,
        mode: "AUTO",
      }),
    );
    expect(screen.queryByTestId("trace-floor-bar")).toBeNull();
    expect(screen.queryByTestId("sprinkler-trace-ghost-layer")).toBeNull();
    assertButtonsCompliant(step2.container);
  });

  it("renders trace-floor-bar on multi-floor project, defaults select to 1F, and shows click-through ghost layers in Step 1 and Step 2", () => {
    const { floor1Id, floor2Id } = seedTwoFloorProject();

    const step1 = render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor2Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );

    expect(screen.getByTestId("trace-floor-bar")).toBeInTheDocument();
    const toggleBtn = screen.getByTestId("trace-floor-toggle-btn");
    expect(toggleBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByTestId("trace-floor-select")).toBeNull();
    expect(screen.queryByTestId("trace-floor-ghost-layer")).toBeNull();

    fireEvent.click(toggleBtn);

    expect(useAFSSStore.getState().traceFloorEnabled).toBe(true);
    expect(useAFSSStore.getState().traceFloorId).toBe(floor1Id);
    expect(toggleBtn).toHaveAttribute("aria-pressed", "true");

    const selectEl = screen.getByTestId("trace-floor-select") as HTMLSelectElement;
    expect(selectEl.value).toBe(floor1Id);

    const step1Ghost = screen.getByTestId("trace-floor-ghost-layer");
    expect(step1Ghost).toBeInTheDocument();
    expect(step1Ghost).toHaveStyle({ pointerEvents: "none" });
    expect(step1Ghost).toHaveTextContent(/Office 1F/);
    assertButtonsCompliant(step1.container);
    step1.unmount();

    const step2 = render(
      React.createElement(MobileSprinklerCanvas, {
        floorId: floor2Id,
        mode: "AUTO",
      }),
    );
    expect(screen.getByTestId("trace-floor-bar")).toBeInTheDocument();
    expect(screen.queryByTestId("trace-snap-toggle-btn")).toBeNull();

    const step2Ghost = screen.getByTestId("sprinkler-trace-ghost-layer");
    expect(step2Ghost).toBeInTheDocument();
    expect(step2Ghost).toHaveStyle({ pointerEvents: "none" });
    expect(step2Ghost).toHaveTextContent(/Office 1F/);
    assertButtonsCompliant(step2.container);
  });

  it("auto-updates traceFloorId to 2F when switching active floor onto 1F while tracing 1F", () => {
    const { floor1Id, floor2Id } = seedTwoFloorProject();

    const { rerender } = render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor2Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByTestId("trace-floor-toggle-btn"));
    expect(useAFSSStore.getState().traceFloorEnabled).toBe(true);
    expect(useAFSSStore.getState().traceFloorId).toBe(floor1Id);

    act(() => {
      useAFSSStore.getState().setActiveFloorId(floor1Id);
    });
    rerender(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );

    expect(useAFSSStore.getState().traceFloorId).toBe(floor2Id);
    const selectEl = screen.getByTestId("trace-floor-select") as HTMLSelectElement;
    expect(selectEl.value).toBe(floor2Id);
  });

  it("auto-turns Trace Floor off cleanly when deleting the traced floor (2F) leaves only 1F", () => {
    const { floor1Id, floor2Id } = seedTwoFloorProject();
    act(() => {
      useAFSSStore.getState().setActiveFloorId(floor1Id);
    });

    render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor1Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByTestId("trace-floor-toggle-btn"));
    expect(useAFSSStore.getState().traceFloorEnabled).toBe(true);
    expect(useAFSSStore.getState().traceFloorId).toBe(floor2Id);

    act(() => {
      useAFSSStore.getState().deleteFloor(floor2Id);
    });

    expect(useAFSSStore.getState().projectInput.floors).toHaveLength(1);
    expect(useAFSSStore.getState().traceFloorEnabled).toBe(false);
    expect(useAFSSStore.getState().traceFloorId).toBeNull();
    expect(screen.queryByTestId("trace-floor-bar")).toBeNull();
  });

  it("toggles traceSnapEnabled and aria-pressed when clicking trace-snap-toggle-btn", () => {
    const { floor2Id } = seedTwoFloorProject();

    const { container } = render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor2Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );

    fireEvent.click(screen.getByTestId("trace-floor-toggle-btn"));
    const snapBtn = screen.getByTestId("trace-snap-toggle-btn");
    expect(snapBtn).toHaveAttribute("aria-pressed", "true");
    expect(useAFSSStore.getState().traceSnapEnabled).toBe(true);

    fireEvent.click(snapBtn);
    expect(snapBtn).toHaveAttribute("aria-pressed", "false");
    expect(useAFSSStore.getState().traceSnapEnabled).toBe(false);

    fireEvent.click(snapBtn);
    expect(snapBtn).toHaveAttribute("aria-pressed", "true");
    expect(useAFSSStore.getState().traceSnapEnabled).toBe(true);

    assertButtonsCompliant(container);
  });

  it("ensures zero <button> elements contain calculate, submit, or run (GM-51) across Step 1 and Step 2 modes", () => {
    const { floor2Id } = seedTwoFloorProject();

    const step1 = render(
      React.createElement(MobileFloorGridCanvas, {
        floorId: floor2Id,
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
      }),
    );
    fireEvent.click(screen.getByTestId("trace-floor-toggle-btn"));
    assertButtonsCompliant(step1.container);
    step1.unmount();

    const step2Manual = render(
      React.createElement(MobileSprinklerCanvas, {
        floorId: floor2Id,
        mode: "MANUAL",
      }),
    );
    assertButtonsCompliant(step2Manual.container);
  });
});
