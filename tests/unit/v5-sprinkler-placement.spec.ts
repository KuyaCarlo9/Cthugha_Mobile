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

  it("renders Option 2 full-screen canvas, side rail, sheets (FloorSwitcher, SprinklerMode, Zones), and stepper nav", () => {
    const { container } = openSprinklersStep();

    expect(screen.getByTestId("floorplan-step-sprinklers-panel")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-sprinkler-canvas-svg")).toBeInTheDocument();
    expect(screen.getByTestId("sprinklers-side-rail")).toBeInTheDocument();
    expect(screen.getByTestId("next-to-deliverables-btn")).toBeInTheDocument();

    // Floor Manager sheet
    fireEvent.click(screen.getByTestId("cad-floor-picker-btn"));
    expect(screen.getByTestId("floor-manager-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("floor-switcher-bar")).toBeInTheDocument();
    assertButtonsCompliant(container);
    fireEvent.click(screen.getByRole("button", { name: /Close Floor Manager/i }));

    // Auto & Placement Mode sheet
    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    expect(screen.getByTestId("sprinkler-mode-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("sprinkler-mode-selector")).toBeInTheDocument();
    assertButtonsCompliant(container);
    fireEvent.click(screen.getByRole("button", { name: /Close Auto & Placement Mode/i }));

    // Zone Comparison sheet
    fireEvent.click(screen.getByTestId("rail-zones-btn"));
    expect(screen.getByTestId("zone-comparison-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("zone-comparison-drawer")).toBeInTheDocument();
    assertButtonsCompliant(container);
    fireEvent.click(screen.getByRole("button", { name: /Close Zone Comparison/i }));

    // Equipment Palette sheet
    fireEvent.click(screen.getByTestId("rail-equipment-btn"));
    expect(screen.getByTestId("equipment-palette-sheet")).toBeInTheDocument();
    assertButtonsCompliant(container);
    fireEvent.click(screen.getByRole("button", { name: /Close Fire Protection Equipment/i }));

    // Layers & Trace sheet
    fireEvent.click(screen.getByTestId("rail-layers-btn"));
    expect(screen.getByTestId("sprinkler-layers-sheet")).toBeInTheDocument();
    assertButtonsCompliant(container);
    fireEvent.click(screen.getByRole("button", { name: /Close Layers & Trace/i }));

    // Navigate back to Step 1 via top-strip stepper
    fireEvent.click(screen.getByTestId("floorplan-step-rooms"));
    expect(screen.getByTestId("floorplan-step-rooms-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("next-to-sprinklers-btn"));
    expect(screen.getByTestId("floorplan-step-sprinklers-panel")).toBeInTheDocument();

    // Navigate forward to Step 3 via rail Next button
    fireEvent.click(screen.getByTestId("next-to-deliverables-btn"));
    expect(screen.getByTestId("deliverables-hub")).toBeInTheDocument();
  });

  it("places heads across non-excluded rooms on Auto Layout All Floors and auto-closes mode sheet", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    expect(screen.queryByTestId("sprinkler-mode-sheet")).toBeNull();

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

    fireEvent.click(screen.getByTestId("rail-zones-btn"));
    const drawer = screen.getByTestId("zone-comparison-drawer");
    expect(drawer).toHaveTextContent(/Governing Zone:/i);

    fireEvent.click(screen.getByTestId("zone-comparison-toggle"));
    expect(screen.getByTestId("zone-comparison-cards")).toBeInTheDocument();

    assertButtonsCompliant(container);
  });

  it("shows Replace Manual Sprinklers? confirm modal after manual edit and proceeds on confirm", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    const applySpy = vi.spyOn(useAFSSStore.getState(), "applyMultiFloorAutoLayout");

    // Simulate manual sprinkler edit
    act(() => {
      useAFSSStore.getState().recordManualSprinklerEdit();
    });
    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);

    // Reopen Auto sheet and click Auto Layout All Floors -> confirmation dialog opens
    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));

    const dialog = screen.getByTestId("mobile-confirm-dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent("Replace Manual Sprinklers?");
    expect(dialog).toHaveTextContent("Replace your manual sprinkler placements");
    expect(applySpy).not.toHaveBeenCalled();
    assertButtonsCompliant(container);

    // Confirm proceeds with Auto Layout and closes sheet
    fireEvent.click(screen.getByTestId("mobile-confirm-accept-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(screen.queryByTestId("sprinkler-mode-sheet")).toBeNull();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(false);
  });

  it("marks manual edits when placing a head via rail +Head tool and guards overwrite", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    expect(screen.getByTestId("tool-place-head-btn")).toBeInTheDocument();
    expect(screen.getByTestId("tool-draw-pipe-btn")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("tool-place-head-btn"));
    expect(screen.getByTestId("sprinklers-active-tool-pill")).toHaveTextContent("Tap canvas to place Head");

    const svg = screen.getByTestId("mobile-sprinkler-canvas-svg");
    fireEvent.click(svg, { clientX: 100, clientY: 100 });

    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);
    const net = useAFSSStore.getState().projectInput.network;
    expect(net.kind).toBe("graph");
    if (net.kind === "graph") {
      expect(net.nodes.filter((n) => n.kind === "SPRINKLER").length).toBeGreaterThanOrEqual(1);
    }

    assertButtonsCompliant(container);

    // Opening Auto Layout sheet and applying triggers overwrite guard
    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    fireEvent.click(screen.getByTestId("mode-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    expect(screen.getByTestId("mobile-confirm-dialog")).toHaveTextContent("Replace Manual Sprinklers?");

    // Cancel keeps dialog closed without clearing manual flag
    fireEvent.click(screen.getByTestId("mobile-confirm-cancel-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(useAFSSStore.getState().hasManualSprinklerEdits).toBe(true);
  });

  it("toggles Coverage overlay from Layers sheet cleanly without crashing", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));

    fireEvent.click(screen.getByTestId("rail-layers-btn"));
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

  it("keeps every rendered button compliant with GM-51 including equipment drop and mini inspector", () => {
    seedTwoFloorRooms();
    const { container } = openSprinklersStep();

    fireEvent.click(screen.getByTestId("rail-auto-btn"));
    fireEvent.click(screen.getByTestId("apply-auto-layout-btn"));
    assertButtonsCompliant(container);

    // Drop an FDC marker from Equipment Palette
    fireEvent.click(screen.getByTestId("rail-equipment-btn"));
    assertButtonsCompliant(container);
    fireEvent.click(screen.getByTestId("palette-add-FDC_SIAMESE"));
    expect(screen.getByTestId("sprinkler-mini-inspector")).toBeInTheDocument();
    assertButtonsCompliant(container);

    // Select a sprinkler node to open mini inspector (renders Delete button)
    const svg = screen.getByTestId("mobile-sprinkler-canvas-svg");
    const firstHead = within(svg).getAllByTestId(/^canvas-node-/)[0];
    fireEvent.click(firstHead);
    expect(screen.getByTestId("sprinkler-mini-inspector")).toBeInTheDocument();
    assertButtonsCompliant(container);

    // Select a pipe edge to show inline pipe size selector
    const firstEdge = within(svg).getAllByTestId(/^pipe-edge-/)[0];
    fireEvent.click(firstEdge);
    expect(screen.getByTestId("inspector-pipe-size-select")).toBeInTheDocument();
    assertButtonsCompliant(container);
  });
});
