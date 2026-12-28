// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

function openFloorPlanFromHome() {
  const result = render(React.createElement(App));
  fireEvent.click(screen.getByTestId("launch-floor-plan-btn"));
  return result;
}

describe("v5 Floor Plan Workspace: Floors, Rooms & Touch Grid (T5-P4-E)", () => {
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
    store.dismissToast();
    store.closeConfirmDialog();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("mounts FloorSwitcherBar with 1F, stepper, and navigates between placeholder steps", () => {
    const { container } = openFloorPlanFromHome();

    expect(screen.getByTestId("floor-plan-workspace")).toBeInTheDocument();
    expect(screen.getByTestId("floorplan-stepper")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-floor-grid-svg")).toBeInTheDocument();

    // Option 2 full-screen CAD: FloorSwitcherBar opens via top-strip floor picker chip
    fireEvent.click(screen.getByTestId("cad-floor-picker-btn"));
    expect(screen.getByTestId("floor-manager-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("floor-switcher-bar")).toBeInTheDocument();

    const tabs = within(screen.getByTestId("floor-switcher-bar")).getAllByRole("tab");
    expect(tabs).toHaveLength(1);
    expect(tabs[0]).toHaveTextContent("1F");

    assertButtonsCompliant(container);
    fireEvent.click(screen.getByRole("button", { name: /Close Floor Manager/i }));
    expect(screen.queryByTestId("floor-manager-sheet")).toBeNull();

    // Step 1 -> Step 2 via sticky bottom button
    fireEvent.click(screen.getByTestId("next-to-sprinklers-btn"));
    expect(screen.getByTestId("floorplan-step-sprinklers-panel")).toBeInTheDocument();
    assertButtonsCompliant(container);

    // Step 2 -> Step 3 via stepper button
    fireEvent.click(screen.getByTestId("floorplan-step-deliverables"));
    expect(screen.getByTestId("deliverables-hub")).toBeInTheDocument();
    assertButtonsCompliant(container);

    // Step 3 -> Step 1 via stepper button
    fireEvent.click(screen.getByTestId("floorplan-step-rooms"));
    expect(screen.getByTestId("floorplan-step-rooms-panel")).toBeInTheDocument();
  });

  it("adds Mezzanine and copies active floor to produce 3 floor tabs", () => {
    const { container } = openFloorPlanFromHome();

    fireEvent.click(screen.getByTestId("cad-floor-picker-btn"));
    expect(screen.getByTestId("floor-manager-sheet")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("add-floor-btn"));
    expect(screen.getByTestId("floor-editor-form")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("floor-kind-select"), { target: { value: "MEZZANINE" } });
    fireEvent.change(screen.getByTestId("floor-name-input"), { target: { value: "Mezzanine" } });
    fireEvent.click(screen.getByTestId("save-floor-btn"));

    expect(within(screen.getByTestId("floor-switcher-bar")).getAllByRole("tab")).toHaveLength(2);
    expect(screen.getByTestId("floor-switcher-bar")).toHaveTextContent("Mezzanine");

    fireEvent.click(screen.getByTestId("copy-floor-btn"));
    const tabs = within(screen.getByTestId("floor-switcher-bar")).getAllByRole("tab");
    expect(tabs).toHaveLength(3);
    expect(screen.getByTestId("floor-switcher-bar")).toHaveTextContent("Mezzanine Copy");

    assertButtonsCompliant(container);
  });

  it("shows empty state, saves a new room, copies it, and opens delete confirmation modal", () => {
    const { container } = openFloorPlanFromHome();

    expect(screen.getByTestId("room-list-empty")).toBeInTheDocument();
    const firstRoomBtn = screen.getByTestId("add-first-room-btn");
    expect(firstRoomBtn).toHaveTextContent("Add Your First Room");

    fireEvent.click(firstRoomBtn);
    const sheet = screen.getByTestId("room-form-sheet");
    expect(sheet).toBeInTheDocument();
    assertButtonsCompliant(container);

    fireEvent.change(screen.getByTestId("room-name-input"), { target: { value: "Main Lobby" } });
    fireEvent.change(within(sheet).getByLabelText(/Length \(ft\)/i), { target: { value: "40" } });
    fireEvent.change(within(sheet).getByLabelText(/Width \(ft\)/i), { target: { value: "25" } });
    fireEvent.change(screen.getByTestId("room-hazard-select"), { target: { value: "OH1" } });
    fireEvent.change(within(sheet).getByLabelText(/Ceiling Height \(ft\)/i), { target: { value: "12" } });

    fireEvent.click(screen.getByTestId("save-room-btn"));
    expect(screen.queryByTestId("room-form-sheet")).toBeNull();

    // Open Rooms slide-up sheet from right side rail
    fireEvent.click(screen.getByTestId("rail-rooms-list-btn"));
    expect(screen.getByTestId("rooms-list-sheet")).toBeInTheDocument();
    expect(screen.getByTestId("room-list-panel")).toBeInTheDocument();
    expect(screen.getByTestId("room-list-panel")).toHaveTextContent("Main Lobby");

    // Copy duplicates the room card
    const copyBtn = within(screen.getByTestId("room-list-panel")).getByRole("button", {
      name: /Copy Main Lobby/i,
    });
    fireEvent.click(copyBtn);
    expect(screen.getByTestId("room-list-panel")).toHaveTextContent("Main Lobby Copy");

    // Delete opens confirmation modal
    const deleteBtn = within(screen.getByTestId("room-list-panel")).getByRole("button", {
      name: /^Delete Main Lobby$/i,
    });
    fireEvent.click(deleteBtn);
    expect(screen.getByTestId("mobile-confirm-dialog")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("mobile-confirm-accept-btn"));
    expect(screen.queryByTestId("mobile-confirm-dialog")).toBeNull();
    expect(screen.getByTestId("room-list-panel")).toHaveTextContent("Main Lobby Copy");
    expect(screen.queryByText(/^Main Lobby$/)).toBeNull();

    assertButtonsCompliant(container);
  });

  it("displays live high-ceiling warning (> 15 ft) and ESFR/CMSA notice (> 30 ft) in RoomFormSheet", () => {
    const { container } = openFloorPlanFromHome();

    fireEvent.click(screen.getByTestId("add-first-room-btn"));
    const sheet = screen.getByTestId("room-form-sheet");
    const ceilInput = within(sheet).getByLabelText(/Ceiling Height \(ft\)/i);

    // > 15 ft and <= 30 ft -> amber warning
    fireEvent.change(ceilInput, { target: { value: "18" } });
    expect(within(sheet).getByRole("alert")).toHaveTextContent(/High ceiling/i);

    // > 30 ft -> red ESFR/CMSA rule notice
    fireEvent.change(ceilInput, { target: { value: "32" } });
    expect(within(sheet).getByRole("alert")).toHaveTextContent(/ESFR\/CMSA/i);

    assertButtonsCompliant(container);
  });

  it("allows toggling Custom Polygon shape and adding extra corners", () => {
    const { container } = openFloorPlanFromHome();

    fireEvent.click(screen.getByTestId("add-first-room-btn"));
    const sheet = screen.getByTestId("room-form-sheet");

    fireEvent.click(within(sheet).getByRole("button", { name: /Custom Polygon/i }));
    expect(within(sheet).getByText(/Corner Vertices/i)).toBeInTheDocument();
    expect(within(sheet).getAllByLabelText(/Corner \d+ X/i)).toHaveLength(4);

    fireEvent.click(within(sheet).getByRole("button", { name: /\+ Add Corner/i }));
    expect(within(sheet).getAllByLabelText(/Corner \d+ X/i)).toHaveLength(5);

    assertButtonsCompliant(container);
  });
});
