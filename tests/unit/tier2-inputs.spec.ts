// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

describe("Tier 1 L2 Fixes & Tier 2 Modules Drawer UI (GM-30 .. GM-36)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
    useAFSSStore.getState().setL2DrawerOpen(false);
    useAFSSStore.getState().setTier2DrawerOpen(false);
    useAFSSStore.getState().setL3ExpertOpen(false);
  });

  afterEach(() => {
    cleanup();
  });

  it("preserves cold-load anti-cockpit budget, 0 table cells, and radiogroup aria-labelledby fixes", () => {
    const { container } = renderInputsWorkspace();

    const l1 = screen.getByTestId("input-level-1");
    expect(l1.querySelectorAll('[data-testid^="l1-control-"]').length).toBe(7);
    expect(l1.querySelectorAll('[data-testid="l1-conditional-field"]').length).toBe(0);

    // Tier 1 L2 Fix #2: radiogroup uses aria-labelledby pointing to span id
    expect(screen.getByTestId("toggle-system-type")).toHaveAttribute(
      "aria-labelledby",
      "l1-system-type-label",
    );
    expect(document.getElementById("l1-system-type-label")?.tagName).toBe("SPAN");

    expect(screen.getByTestId("toggle-supply-mode")).toHaveAttribute(
      "aria-labelledby",
      "l1-supply-mode-label",
    );
    expect(document.getElementById("l1-supply-mode-label")?.tagName).toBe("SPAN");

    expect(screen.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("tier2-modules-drawer")).toBeNull();
    expect(container.querySelectorAll("table td").length).toBe(0);
  });

  it("exposes all 9 pipe materials in L2 and keeps Tier2ModulesDrawer collapsed by default", () => {
    const { container } = renderInputsWorkspace();

    fireEvent.click(screen.getByTestId("toggle-l2-drawer"));
    const materialSelect = screen.getByTestId("select-pipe-material") as HTMLSelectElement;
    const optionValues = Array.from(materialSelect.options).map((o) => o.value);
    expect(optionValues).toEqual([
      "BLACK_STEEL_SCH40",
      "BLACK_STEEL_SCH10",
      "GALV_STEEL_SCH40",
      "CPVC_SDR13_5",
      "COPPER_TYPE_K",
      "COPPER_TYPE_L",
      "COPPER_TYPE_M",
      "DUCTILE_IRON_CL",
      "HDPE_DR11",
    ]);

    expect(screen.getByTestId("tier2-modules-drawer")).toBeInTheDocument();
    expect(screen.getByTestId("toggle-tier2-drawer")).toHaveAttribute("aria-expanded", "false");
    expect(container.querySelectorAll("table td").length).toBe(0);
  });

  it("handles Network DAG seeding, elbow fitting, valve curves, auto-sizer, and reset to idealized tree", () => {
    renderInputsWorkspace();
    fireEvent.click(screen.getByTestId("toggle-l2-drawer"));
    fireEvent.click(screen.getByTestId("toggle-tier2-drawer"));

    expect(screen.getByTestId("toggle-tier2-drawer")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByTestId("tier2-tab-network")).toHaveAttribute("aria-selected", "true");

    // Seed Graph from Idealized Tree
    fireEvent.click(screen.getByTestId("btn-seed-graph"));
    const net = useAFSSStore.getState().projectInput.network;
    expect(net.kind).toBe("graph");
    expect(screen.getByTestId("graph-edge-table")).toBeInTheDocument();

    if (net.kind !== "graph") throw new Error("Expected graph");
    const firstEdgeId = net.edges[0].id;

    fireEvent.click(screen.getByTestId(`btn-add-elbow-${firstEdgeId}`));
    fireEvent.change(screen.getByTestId(`select-edge-valve-${firstEdgeId}`), {
      target: { value: "RPZ_BACKFLOW" },
    });
    fireEvent.click(screen.getByTestId("checkbox-riser-valve-WET_ALARM_CHECK"));
    fireEvent.click(screen.getByTestId("checkbox-auto-size-edges"));

    const stateAfter = useAFSSStore.getState();
    expect(stateAfter.projectInput.autoSizeUnlockedEdges).toBe(true);
    expect(stateAfter.projectInput.riserValveIds).toContain("WET_ALARM_CHECK");
    expect(stateAfter.lastResult.payload?.valveLosses?.source).toBe("VALVE_CURVE");
    const step = stateAfter.lastResult.payload?.hydraulicSteps.find((s) => s.edgeId === firstEdgeId);
    expect(step?.fittingLengthSource).toBe("EXACT_TABLE");

    fireEvent.click(screen.getByTestId("btn-reset-idealized"));
    fireEvent.click(screen.getByTestId("btn-confirm-reset-idealized"));
    expect(useAFSSStore.getState().projectInput.network.kind).toBe("idealized-tree");
  });

  it("handles Standpipe, Suction/NPSH/Cistern, Fluid/Darcy/Pv, and Sprinkler Curve + Multi-Municipal panels", () => {
    renderInputsWorkspace();
    fireEvent.click(screen.getByTestId("toggle-l2-drawer"));
    fireEvent.click(screen.getByTestId("toggle-tier2-drawer"));

    // 1. Standpipe tab
    fireEvent.click(screen.getByTestId("tier2-tab-standpipe"));
    fireEvent.click(screen.getByTestId("checkbox-standpipe-enabled"));
    fireEvent.change(screen.getByTestId("input-standpipe-count"), { target: { value: "2" } });
    fireEvent.change(screen.getByTestId("select-standpipe-class"), { target: { value: "CLASS_III" } });
    expect(useAFSSStore.getState().projectInput.standpipe?.enabled).toBe(true);
    expect(useAFSSStore.getState().projectInput.standpipe?.standpipeCount).toBe(2);
    expect(useAFSSStore.getState().projectInput.standpipe?.standpipeClass).toBe("CLASS_III");
    expect(useAFSSStore.getState().lastResult.payload?.standpipeDemand?.totalStandpipeFlowGpm).toBe(750);

    // 2. Suction & Cistern tab (SI m <-> US ft)
    fireEvent.click(screen.getByTestId("tier2-tab-suction"));
    const liftInput = screen.getByTestId("input-suction-static-lift");
    fireEvent.focus(liftInput);
    fireEvent.change(liftInput, { target: { value: "-6" } });
    fireEvent.blur(liftInput);
    expect(useAFSSStore.getState().projectInput.suction?.staticLiftFt).toBeCloseTo(-6 / 0.3048, 6);
    expect(useAFSSStore.getState().lastResult.flags.some((f) => f.code === "WARN_NPSH_CAVITATION_RISK")).toBe(
      true,
    );
    expect(screen.getByTestId("tier2-suction-cistern-summary")).toBeInTheDocument();

    // 3. Fluid & Darcy / Pv tab (antifreeze L <-> gal)
    fireEvent.click(screen.getByTestId("tier2-tab-fluid"));
    fireEvent.change(screen.getByTestId("select-fluid-preset"), {
      target: { value: "PROPYLENE_GLYCOL_38PCT_20F" },
    });
    const volInput = screen.getByTestId("input-antifreeze-volume");
    fireEvent.focus(volInput);
    fireEvent.change(volInput, { target: { value: "250" } }); // 250 L > 40 gal
    fireEvent.blur(volInput);
    expect(
      useAFSSStore.getState().lastResult.flags.some((f) => f.code === "BLOCK_ANTIFREEZE_REQUIRES_DARCY"),
    ).toBe(true);

    fireEvent.change(screen.getByTestId("select-friction-model"), { target: { value: "darcy-weisbach" } });
    expect(useAFSSStore.getState().lastResult.status).not.toBe("BLOCK");

    fireEvent.change(screen.getByTestId("select-fluid-preset"), { target: { value: "CUSTOM" } });
    expect(screen.getByTestId("input-fluid-density")).toBeInTheDocument();
    expect(screen.getByTestId("input-fluid-viscosity")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("checkbox-velocity-pressure"));
    expect(useAFSSStore.getState().projectInput.includeVelocityPressure).toBe(true);

    // 4. Curves & Multi-Test Municipal tab
    fireEvent.click(screen.getByTestId("tier2-tab-curves"));
    fireEvent.change(screen.getByTestId("select-sprinkler-curve-mode"), {
      target: { value: "EXTENDED_COVERAGE" },
    });
    expect(useAFSSStore.getState().projectInput.sprinklerCurveMode).toBe("EXTENDED_COVERAGE");

    fireEvent.change(screen.getByTestId("select-sprinkler-curve-mode"), {
      target: { value: "RESIDENTIAL" },
    });
    fireEvent.change(screen.getByTestId("input-residential-heads"), { target: { value: "3" } });
    expect(useAFSSStore.getState().projectInput.residentialCompartmentHeads).toBe(3);

    // Switch to Municipal Supply in L1 and add/edit/remove an extra test
    fireEvent.click(screen.getByTestId("supply-mode-municipal"));
    const pS = screen.getByTestId("input-municipal-static");
    const pR = screen.getByTestId("input-municipal-residual");
    const qF = screen.getByTestId("input-municipal-flow");
    fireEvent.focus(pS);
    fireEvent.change(pS, { target: { value: "6.0" } });
    fireEvent.blur(pS);
    fireEvent.focus(pR);
    fireEvent.change(pR, { target: { value: "4.5" } });
    fireEvent.blur(pR);
    fireEvent.focus(qF);
    fireEvent.change(qF, { target: { value: "4000" } });
    fireEvent.blur(qF);

    fireEvent.click(screen.getByTestId("btn-add-municipal-test"));
    expect(screen.getByTestId("input-extra-mun-static-0")).toBeInTheDocument();
    expect(screen.getByTestId("input-extra-mun-residual-0")).toBeInTheDocument();
    expect(screen.getByTestId("input-extra-mun-flow-0")).toBeInTheDocument();

    fireEvent.click(screen.getByTestId("btn-remove-mun-test-0"));
    expect(screen.queryByTestId("input-extra-mun-static-0")).toBeNull();
  });

  it("allows empty-draft typing in standpipe/residential inputs (C4) and disables shadowed controls in Graph mode (H2)", () => {
    renderInputsWorkspace();
    fireEvent.click(screen.getByTestId("toggle-l2-drawer"));
    fireEvent.click(screen.getByTestId("toggle-tier2-drawer"));

    // C4: Backspace -> empty -> type new value on standpipe count and residential heads
    fireEvent.click(screen.getByTestId("tier2-tab-standpipe"));
    fireEvent.click(screen.getByTestId("checkbox-standpipe-enabled"));
    const spCount = screen.getByTestId("input-standpipe-count") as HTMLInputElement;
    fireEvent.change(spCount, { target: { value: "" } });
    expect(spCount.value).toBe("");
    fireEvent.change(spCount, { target: { value: "3" } });
    fireEvent.blur(spCount);
    expect(useAFSSStore.getState().projectInput.standpipe?.standpipeCount).toBe(3);

    fireEvent.click(screen.getByTestId("tier2-tab-curves"));
    fireEvent.change(screen.getByTestId("select-sprinkler-curve-mode"), {
      target: { value: "RESIDENTIAL" },
    });
    const resHeads = screen.getByTestId("input-residential-heads") as HTMLInputElement;
    fireEvent.change(resHeads, { target: { value: "" } });
    expect(resHeads.value).toBe("");
    fireEvent.change(resHeads, { target: { value: "2" } });
    fireEvent.blur(resHeads);
    expect(useAFSSStore.getState().projectInput.residentialCompartmentHeads).toBe(2);

    // H2: Seeding Graph disables shadowed K-Factor, Pipe Material, Base Design Area, QR & Sloped Ceiling
    fireEvent.click(screen.getByTestId("tier2-tab-network"));
    fireEvent.click(screen.getByTestId("btn-seed-graph"));
    expect(screen.getByTestId("select-k-factor")).toBeDisabled();
    expect(screen.getByTestId("select-pipe-material")).toBeDisabled();
    expect(screen.getByTestId("input-override-area")).toBeDisabled();
    expect(screen.getByTestId("checkbox-qr-heads")).toBeDisabled();
    expect(screen.getByTestId("checkbox-sloped-ceiling")).toBeDisabled();
  });
});
