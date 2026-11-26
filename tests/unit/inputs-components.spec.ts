// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { EngineeringDefaultsDrawerL2 } from "../../src/features/inputs/EngineeringDefaultsDrawerL2";
import { PrimaryInputsL1 } from "../../src/features/inputs/PrimaryInputsL1";
import { useAFSSStore } from "../../src/store/useAFSSStore";

function renderInputsWorkspace() {
  return render(
    React.createElement(
      "div",
      null,
      React.createElement(PrimaryInputsL1),
      React.createElement(EngineeringDefaultsDrawerL2),
    ),
  );
}

describe("AFSS Input Feature Components (L1, L2, L3, RIRR Modal)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
    useAFSSStore.getState().setL2DrawerOpen(false);
    useAFSSStore.getState().setL3ExpertOpen(false);
    useAFSSStore.getState().setRirrModalOpen(false);
  });

  afterEach(() => {
    cleanup();
  });

  it("renders strictly 7 L1 controls, 0 conditional fields, collapsed L2 drawer, and no Calculate/Submit button on cold load (E2E-01, E2E-02)", () => {
    const { container } = renderInputsWorkspace();

    const l1 = screen.getByTestId("input-level-1");
    const controls = l1.querySelectorAll('[data-testid^="l1-control-"]');
    expect(controls.length).toBe(7);

    for (let i = 1; i <= 7; i++) {
      const group = screen.getByTestId(`l1-control-${i}`);
      const label = group.querySelector("label[for]");
      if (label) {
        const targetId = label.getAttribute("for");
        expect(targetId).toBeTruthy();
        expect(group.querySelector(`#${targetId}`)).not.toBeNull();
      } else {
        const radioGroup = group.querySelector('[role="radiogroup"][aria-labelledby]');
        expect(radioGroup).not.toBeNull();
        const labelId = radioGroup!.getAttribute("aria-labelledby");
        expect(labelId).toBeTruthy();
        expect(group.querySelector(`#${labelId}`)).not.toBeNull();
      }
    }

    expect(l1.querySelectorAll('[data-testid="l1-conditional-field"]').length).toBe(0);

    const l2Drawer = screen.getByTestId("input-level-2-drawer");
    expect(l2Drawer).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("l2-override-badge")).toHaveTextContent("0");

    const buttons = Array.from(container.querySelectorAll("button"));
    for (const btn of buttons) {
      expect(btn.textContent ?? "").not.toMatch(/calculate|submit|run/i);
    }
  });

  it("handles QR conditional ceiling height, AWAITING_REQUIRED_INPUT readiness, and Dry/EH disabling", () => {
    renderInputsWorkspace();

    const qrCheckbox = screen.getByTestId("checkbox-qr-heads") as HTMLInputElement;
    expect(qrCheckbox.disabled).toBe(false);
    expect(qrCheckbox.checked).toBe(false);

    fireEvent.click(qrCheckbox);
    expect(useAFSSStore.getState().inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
    expect(useAFSSStore.getState().missingFields).toContain("ceilingHeightFt");

    const qrCeilingInput = screen.getByTestId("input-qr-ceiling-height") as HTMLInputElement;
    expect(qrCeilingInput).toHaveAttribute("aria-invalid", "true");

    fireEvent.focus(qrCeilingInput);
    fireEvent.change(qrCeilingInput, { target: { value: "3.5" } });
    fireEvent.blur(qrCeilingInput);

    expect(qrCeilingInput).toHaveAttribute("aria-invalid", "false");
    expect(useAFSSStore.getState().inputReadiness).toBe("READY");
    expect(useAFSSStore.getState().projectInput.ceilingHeightFt).toBeCloseTo(3.5 / 0.3048, 10);
    expect(useAFSSStore.getState().lastResult).not.toBeNull();

    // Switching to Dry Pipe auto-unchecks and disables QR checkbox
    fireEvent.click(screen.getByTestId("system-type-dry"));
    expect(qrCheckbox.disabled).toBe(true);
    expect(qrCheckbox.checked).toBe(false);
    expect(screen.queryByTestId("input-qr-ceiling-height")).toBeNull();

    // Switching back to Wet and selecting EH1 disables QR checkbox
    fireEvent.click(screen.getByTestId("system-type-wet"));
    expect(qrCheckbox.disabled).toBe(false);
    fireEvent.change(screen.getByTestId("select-hazard-class"), {
      target: { value: "EH1" },
    });
    expect(qrCheckbox.disabled).toBe(true);
  });

  it("reveals 3 conditional fields for Municipal Supply and preserves decimal draft & lossless unit toggle round-trips (E2E-03, E2E-04)", () => {
    renderInputsWorkspace();

    // Enter GLD-01 elevation (13.716 m = 45.0 ft) & main run (54.864 m = 180.0 ft)
    const elevInput = screen.getByTestId("input-elevation") as HTMLInputElement;
    fireEvent.focus(elevInput);
    fireEvent.change(elevInput, { target: { value: "13." } });
    expect(elevInput.value).toBe("13.");
    fireEvent.change(elevInput, { target: { value: "13.716" } });
    expect(elevInput.value).toBe("13.716");
    fireEvent.blur(elevInput);

    const runInput = screen.getByTestId("input-main-run") as HTMLInputElement;
    fireEvent.focus(runInput);
    fireEvent.change(runInput, { target: { value: "54.864" } });
    fireEvent.blur(runInput);

    const hashBeforeToggles = useAFSSStore.getState().lastResult?.inputHash;
    expect(hashBeforeToggles).toBeTruthy();

    act(() => {
      for (let i = 0; i < 10; i++) {
        useAFSSStore.getState().setDisplayUnitSystem(i % 2 === 0 ? "US" : "SI");
      }
    });
    expect(useAFSSStore.getState().lastResult?.inputHash).toBe(hashBeforeToggles);

    // Switch to Municipal Supply
    fireEvent.click(screen.getByTestId("supply-mode-municipal"));
    expect(
      screen.getByTestId("input-level-1").querySelectorAll('[data-testid="l1-conditional-field"]').length,
    ).toBe(3);
    expect(useAFSSStore.getState().inputReadiness).toBe("AWAITING_REQUIRED_INPUT");

    const pS = screen.getByTestId("input-municipal-static");
    const pR = screen.getByTestId("input-municipal-residual");
    const qF = screen.getByTestId("input-municipal-flow");
    expect(pS).toHaveAttribute("aria-invalid", "true");
    expect(pR).toHaveAttribute("aria-invalid", "true");
    expect(qF).toHaveAttribute("aria-invalid", "true");

    fireEvent.focus(pS);
    fireEvent.change(pS, { target: { value: "5.86" } });
    fireEvent.blur(pS);
    fireEvent.focus(pR);
    fireEvent.change(pR, { target: { value: "4.48" } });
    fireEvent.blur(pR);
    fireEvent.focus(qF);
    fireEvent.change(qF, { target: { value: "3785" } });
    fireEvent.blur(qF);

    expect(useAFSSStore.getState().inputReadiness).toBe("READY");
    expect(useAFSSStore.getState().lastResult?.status).toBe("OK");
  });

  it("tracks L2 override badge count, per-field resets, single-source ceiling height mirror, and L3 expert overrides (E2E-06)", () => {
    useAFSSStore.getState().setDisplayUnitSystem("US");
    renderInputsWorkspace();

    // Check QR and enter ceiling height in L1 first
    fireEvent.click(screen.getByTestId("checkbox-qr-heads"));
    const qrCeil = screen.getByTestId("input-qr-ceiling-height");
    fireEvent.focus(qrCeil);
    fireEvent.change(qrCeil, { target: { value: "12" } });
    fireEvent.blur(qrCeil);

    // Expand L2 drawer
    fireEvent.click(screen.getByTestId("toggle-l2-drawer"));
    expect(screen.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "true");

    const l2Ceil = screen.getByTestId("input-l2-ceiling-height") as HTMLInputElement;
    expect(l2Ceil.readOnly).toBe(true);
    expect(l2Ceil.value).toBe("12");

    // Override density (0.15 -> 0.18) and fitting multiplier (1.20 -> 1.15)
    const densityInput = screen.getByTestId("input-override-density");
    fireEvent.focus(densityInput);
    fireEvent.change(densityInput, { target: { value: "0.18" } });
    fireEvent.blur(densityInput);

    const fittingInput = screen.getByTestId("input-fitting-multiplier");
    fireEvent.focus(fittingInput);
    fireEvent.change(fittingInput, { target: { value: "1.15" } });
    fireEvent.blur(fittingInput);

    expect(screen.getByTestId("l2-override-badge")).toHaveTextContent("2");

    // Expand L3 section and override branch pipe & C-factor
    fireEvent.click(screen.getByTestId("toggle-l3-section"));
    fireEvent.change(screen.getByTestId("select-override-branch"), {
      target: { value: "1-1/2" },
    });
    const cInput = screen.getByTestId("input-override-c-factor");
    fireEvent.focus(cInput);
    fireEvent.change(cInput, { target: { value: "130" } });
    fireEvent.blur(cInput);

    expect(screen.getByTestId("l2-override-badge")).toHaveTextContent("4");

    // Reset all 4 overrides
    fireEvent.click(screen.getByTestId("reset-density"));
    fireEvent.click(screen.getByTestId("reset-fitting-multiplier"));
    fireEvent.click(screen.getByTestId("reset-override-branch"));
    fireEvent.click(screen.getByTestId("reset-c-factor"));
    expect(screen.getByTestId("l2-override-badge")).toHaveTextContent("0");
  });

  it("opens RIRROccupancyHelperModal from select-hazard-class without adding buttons to L1 and applies recommended hazard", () => {
    renderInputsWorkspace();

    const hazardSelect = screen.getByTestId("select-hazard-class") as HTMLSelectElement;
    fireEvent.change(hazardSelect, { target: { value: "RIRR_HELPER" } });

    // Hazard select remains OH1 while modal opens
    expect(hazardSelect.value).toBe("OH1");
    const modal = screen.getByTestId("rirr-occupancy-modal");
    expect(modal).toBeInTheDocument();

    const searchInput = screen.getByTestId("rirr-search-input");
    fireEvent.change(searchInput, { target: { value: "Mercantile" } });

    const applyBtn = screen.getByTestId("rirr-apply-MERCANTILE");
    fireEvent.click(applyBtn);

    expect(screen.queryByTestId("rirr-occupancy-modal")).toBeNull();
    expect(useAFSSStore.getState().projectInput.hazardClass).toBe("OH2");
    expect(useAFSSStore.getState().projectInput.projectMeta.rirrOccupancyCode).toBe("MERCANTILE");
  });
});
