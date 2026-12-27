// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "../../src/App";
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

function seedTwoFloorRooms() {
  const store = useAFSSStore.getState();
  store.ensureFloorsInitialized();
  const floor1Id = useAFSSStore.getState().activeFloorId ?? "floor-1f";

  store.addRoomWithDetails({
    floorId: floor1Id,
    label: "Main Lobby",
    hazardClass: "LH",
    widthFt: 30,
    heightFt: 20,
    originXFt: 0,
    originYFt: 0,
    ceilingHeightFt: 10,
  });
  store.addRoomWithDetails({
    floorId: floor1Id,
    label: "Electrical Room",
    hazardClass: "LH",
    sprinklerType: "EXCLUDED",
    widthFt: 12,
    heightFt: 10,
    originXFt: 40,
    originYFt: 0,
    ceilingHeightFt: 10,
  });

  const floor2Id = store.addFloor({
    name: "2F",
    kind: "MAIN",
    slabElevationFt: 12,
    floorToFloorHeightFt: 12,
  });
  store.addRoomWithDetails({
    floorId: floor2Id,
    label: "Storage Suite",
    hazardClass: "OH1",
    widthFt: 30,
    heightFt: 20,
    originXFt: 0,
    originYFt: 0,
    ceilingHeightFt: 10,
  });

  store.setActiveFloorId(floor1Id);
  return { floor1Id, floor2Id };
}

function openSprinklersStep() {
  const result = render(React.createElement(App));
  fireEvent.click(screen.getByTestId("launch-floor-plan-btn"));
  fireEvent.click(screen.getByTestId("next-to-sprinklers-btn"));
  return result;
}

describe("v5 Sprinkler Placement: Auto vs Manual & Zone Proof (T5-P5-D)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    store.setDisplayUnitSystem("US");
    store.setAppMode("HOME");
    store.setFloorPlanStep("ROOMS");
    store.setActiveFloorId(null);
    store.setHasManualSprinklerEdits(false);
    store.dismissToast();
    store.closeConfirmDialog();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders FloorSwitcherBar, SprinklerModeSelector, MobileSprinklerCanvas, ZoneComparisonDrawer, and bottom nav", () => {
    const { container } = openSprinklersStep();

    expect(screen.getByTestId("floorplan-step-sprinklers-panel")).toBeInTheDocument();
    expect(screen.getByTestId("floor-switcher-bar")).toBeInTheDocument();
    expect(screen.getByTestId("sprinkler-mode-selector")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-sprinkler-canvas-svg")).toBeInTheDocument();
    expect(screen.getByTestId("zone-comparison-drawer")).toBeInTheDocument();

    expect(screen.getByTestId("back-to-rooms-btn")).toHaveTextContent("Back: Rooms");
    expect(screen.getByTestId("next-to-deliverables-btn")).toHaveTextContent("Next: Package");

    assertButtonsCompliant(container);

    fireEvent.click(screen.getByTestId("back-to-rooms-btn"));
    expect(screen.getByTestId("floorplan-step-rooms-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("next-to-sprinklers-btn"));
    expect(screen.getByTestId("floorplan-step-sprinklers-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("next-to-deliverables-btn"));
    expect(screen.getByTestId("step-deliverables-placeholder")).toBeInTheDocument();
  });

  it("places heads across non-excluded rooms on Auto Layout All Floors and updates ZoneComparisonDrawer", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));

    const net = useAFSSStore.getState().projectInput.network;
    expect(net.kind).toBe("graph");
    if (net.kind === "graph") {
      const heads = net.nodes.filter((n) => n.kind === "SPRINKLER");
      expect(heads.length).toBeGreaterThan(0);

      // No heads placed inside the excluded Electrical Room (x: 40..52, y: 0..10 on 1F)
      const headsInExcluded = heads.filter(
        (h) => h.zFt <= 12 && h.xFt >= 40 && h.xFt <= 52 && h.yFt >= 0 && h.yFt <= 10,
      );
      expect(headsInExcluded).toHaveLength(0);

      // Heads placed on both floors (1F at z <= 12, 2F at z > 12)
      expect(heads.some((h) => h.zFt <= 12)).toBe(true);
      expect(heads.some((h) => h.zFt > 12)).toBe(true);
    }

    const badge = screen.getByTestId("sprinkler-summary-badge");
    expect(badge.textContent).not.toMatch(/^0 heads/);

    const drawer = screen.getByTestId("zone-comparison-drawer");
    expect(drawer).toHaveTextContent(/Governing Zone:/i);

    fireEvent.click(screen.getByTestId("zone-comparison-toggle"));
    expect(screen.getByTestId("zone-comparison-cards")).toBeInTheDocument();

    assertButtonsCompliant(container);
  });

  it("shows Replace Manual Sprinklers? confirm modal after manual edit and proceeds on confirm", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    const applySpy = vi.spyOn(useAFSSStore.getState(), "applyMultiFloorAutoLayout");

    // Simulate manual sprinkler edit
    act(() => {
      useAFSSStore.getState().recordManualSprinklerEdit();
    });
    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);

    // Clicking Auto Layout All Floors must open confirmation dialog instead of overwriting immediately
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));

    const dialog = screen.getByTestId("mobile-confirm-dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Replace Manual Sprinklers?");
    expect(dialog).toHaveTextContent("Replace your manual sprinkler placements");
    expect(applySpy).not.toHaveBeenCalled();
    assertButtonsCompliant(container);

    // Confirm proceeds with Auto Layout
    fireEvent.click(screen.getByTestId("mobile-confirm-accept-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(false);
  });

  it("marks manual edits when placing a head in Manual Placement mode and guards overwrite", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("mode-manual-btn"));
    expect(screen.getByTestId("tool-select-btn")).toBeInTheDocument();
    expect(screen.getByTestId("tool-place-head-btn")).toBeInTheDocument();
    expect(screen.getByTestId("tool-draw-pipe-btn")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tool-place-head-btn"));
    const svg = screen.getByTestId("mobile-sprinkler-canvas-svg");
    fireEvent.click(svg, { clientX: 100, clientY: 100 });

    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);
    const net = useAFSSStore.getState().projectInput.network;
    expect(net.kind).toBe("graph");
    if (net.kind === "graph") {
      expect(net.nodes.filter((n) => n.kind === "SPRINKLER").length).toBeGreaterThanOrEqual(1);
    }

    assertButtonsCompliant(container);

    // Switching back to Auto Layout and clicking Auto Layout All Floors opens overwrite guard
    fireEvent.click(screen.getByTestId("mode-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    expect(screen.getByTestId("mobile-confirm-dialog")).toHaveTextContent("Replace Manual Sprinklers?");

    // Cancel keeps dialog closed without clearing manual flag
    fireEvent.click(screen.getByTestId("mobile-confirm-cancel-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);
  });

  it("toggles Coverage overlay cleanly without crashing", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    const toggleBtn = screen.getByTestId("toggle-coverage-btn");
    const svg = screen.getByTestId("mobile-sprinkler-canvas-svg");

    const initiallyPressed = toggleBtn.getAttribute("aria-pressed") === "true";
    fireEvent.click(toggleBtn);
    const afterFirstClick = toggleBtn.getAttribute("aria-pressed") === "true";
    expect(afterFirstClick).toBe(!initiallyPressed);

    if (afterFirstClick) {
      expect(svg.querySelectorAll('[data-testid^="coverage-shape-"]').length).toBeGreaterThan(0);
    } else {
      expect(svg.querySelectorAll('[data-testid^="coverage-shape-"]').length).toBe(0);
    }

    fireEvent.click(toggleBtn);
    const afterSecondClick = toggleBtn.getAttribute("aria-pressed") === "true";
    expect(afterSecondClick).toBe(initiallyPressed);

    assertButtonsCompliant(container);
  });

  it("keeps every rendered button compliant with GM-51 in AUTO and MANUAL modes including inspector", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    assertButtonsCompliant(container);

    // Select a sprinkler node to open mini inspector (renders Delete button)
    const svg = screen.getByTestId("mobile-sprinkler-canvas-svg");
    const firstHead = within(svg).getAllByTestId(/^canvas-node-/)[0];
    fireEvent.click(firstHead);
    expect(screen.getByTestId("sprinkler-mini-inspector")).toBeInTheDocument();
    assertButtonsCompliant(container);

    // Manual mode toolbar buttons
    fireEvent.click(screen.getByTestId("mode-manual-btn"));
    assertButtonsCompliant(container);
  });
});
