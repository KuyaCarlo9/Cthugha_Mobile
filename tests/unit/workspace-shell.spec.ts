// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SplitWorkspace } from "../../src/features/workspace/SplitWorkspace";
import { TopBar } from "../../src/features/workspace/TopBar";
import { useAFSSStore } from "../../src/store/useAFSSStore";

describe("Workspace Shell Components (TopBar, SplitWorkspace)", () => {
  beforeEach(() => {
    if (window.localStorage && typeof window.localStorage.clear === "function") {
      window.localStorage.clear();
    }
    useAFSSStore.getState().resetAllToDefaults();
    useAFSSStore.getState().setDisplayUnitSystem("SI");
    useAFSSStore.getState().setActiveMobileTab("INPUTS");
  });

  afterEach(() => {
    cleanup();
  });

  it("renders TopBar positioning badge, PME metadata popover, unit toggle, and JSON/PDF export controls", () => {
    render(React.createElement(TopBar));

    expect(screen.getByTestId("positioning-badge")).toHaveTextContent(
      "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    );

    const pmeBtn = screen.getByTestId("btn-pme-meta");
    fireEvent.click(pmeBtn);
    expect(screen.getByTestId("pme-meta-popover")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("input-pme-name"), {
      target: { value: "Engr. Juan Dela Cruz, PME" },
    });
    fireEvent.change(screen.getByTestId("input-prc-license"), {
      target: { value: "0012345" },
    });
    expect(useAFSSStore.getState().projectInput.projectMeta.preparedByPme).toBe("Engr. Juan Dela Cruz, PME");
    expect(useAFSSStore.getState().projectInput.projectMeta.prcLicenseNo).toBe("0012345");

    fireEvent.click(screen.getByTestId("btn-close-pme-meta"));
    expect(screen.queryByTestId("pme-meta-popover")).toBeNull();

    // Unit toggle
    expect(screen.getByTestId("toggle-unit-system")).toBeInTheDocument();
    const btnSI = screen.getByTestId("unit-btn-SI");
    const btnUS = screen.getByTestId("unit-btn-US");
    expect(btnSI).toHaveAttribute("aria-checked", "true");
    expect(btnUS).toHaveAttribute("aria-checked", "false");

    fireEvent.click(btnUS);
    expect(useAFSSStore.getState().displayUnitSystem).toBe("US");
    expect(btnUS).toHaveAttribute("aria-checked", "true");

    fireEvent.click(btnSI);
    expect(useAFSSStore.getState().displayUnitSystem).toBe("SI");

    expect(screen.getByTestId("btn-export-json")).toBeInTheDocument();
    expect(screen.getByTestId("input-import-json")).toBeInTheDocument();
    expect(screen.getByTestId("btn-export-pdf")).toBeInTheDocument();

    // Switching to municipal mode without required test pressures disables exports cleanly
    act(() => {
      useAFSSStore.getState().setSupplyMode("MUNICIPAL");
    });
    expect(useAFSSStore.getState().inputReadiness).toBe("AWAITING_REQUIRED_INPUT");
    expect(screen.getByTestId("btn-export-json")).toBeDisabled();
    expect(screen.getByTestId("btn-export-pdf")).toBeDisabled();
  });

  it("renders desktop 38%/62% SplitWorkspace when viewport width >= 900px and mobile two-tab + sticky bar when < 900px", () => {
    const originalInnerWidth = window.innerWidth;

    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 1440,
    });

    const { unmount } = render(React.createElement(SplitWorkspace));
    expect(screen.getByTestId("split-workspace-desktop")).toBeInTheDocument();
    expect(screen.getByTestId("workspace-left-pane")).toBeInTheDocument();
    expect(screen.getByTestId("workspace-right-pane")).toBeInTheDocument();
    expect(screen.getByTestId("input-level-1")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-fire-pump")).toBeInTheDocument();
    unmount();

    // Switch viewport to mobile (< 900px)
    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: 390,
    });

    render(React.createElement(SplitWorkspace));
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });

    expect(screen.getByTestId("split-workspace-mobile")).toBeInTheDocument();
    const stickyBar = screen.getByTestId("mobile-sticky-verdict-bar");
    expect(stickyBar).toBeInTheDocument();
    expect(stickyBar.style.minWidth).toBe("0");
    expect(stickyBar.style.overflowWrap).toBe("anywhere");
    expect(screen.getByTestId("mobile-tab-inputs")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-tab-verdict")).toBeInTheDocument();
    expect(screen.getByTestId("mobile-pane-inputs")).toBeInTheDocument();

    // Trigger BLOCK while on Inputs tab and verify sticky bar surfaces guardrail-banner-block
    fireEvent.change(screen.getByTestId("select-hazard-class"), {
      target: { value: "STORAGE_OVER_12FT" },
    });
    expect(screen.getByTestId("guardrail-banner-block")).toBeInTheDocument();

    // Switch to Verdict tab
    fireEvent.click(screen.getByTestId("mobile-tab-verdict"));
    expect(screen.getByTestId("mobile-pane-verdict")).toBeInTheDocument();
    expect(screen.getByTestId("kpi-card-fire-pump")).toBeInTheDocument();

    Object.defineProperty(window, "innerWidth", {
      writable: true,
      configurable: true,
      value: originalInnerWidth,
    });
    vi.restoreAllMocks();
  });

  it("disables btn-export-pdf when lastResult.status is BLOCK (Live #3)", () => {
    render(
      React.createElement(
        React.Fragment,
        null,
        React.createElement(TopBar),
        React.createElement(SplitWorkspace),
      ),
    );
    expect(screen.getByTestId("btn-export-pdf")).not.toBeDisabled();

    fireEvent.change(screen.getByTestId("select-hazard-class"), {
      target: { value: "STORAGE_OVER_12FT" },
    });
    expect(useAFSSStore.getState().lastResult.status).toBe("BLOCK");
    expect(screen.getByTestId("btn-export-pdf")).toBeDisabled();
  });
});
