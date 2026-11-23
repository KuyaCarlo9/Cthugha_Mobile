// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { solve } from "../../src/engine";
import { EngineeringProofTabsL3 } from "../../src/features/outputs/EngineeringProofTabsL3";
import { ExecutiveVerdictCardsL1 } from "../../src/features/outputs/ExecutiveVerdictCardsL1";
import { GuardrailBanner } from "../../src/features/outputs/GuardrailBanner";
import { RemoteAreaAndAssumptionsL2 } from "../../src/features/outputs/RemoteAreaAndAssumptionsL2";
import { SupplyDemandChartL2 } from "../../src/features/outputs/SupplyDemandChartL2";
import type { ProjectInput } from "../../src/schema/afss.schema";

afterEach(() => {
  cleanup();
});

function buildGld01Input(overrides: Partial<ProjectInput> = {}): ProjectInput {
  return {
    schemaVersion: 1,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "GLD-01 Baseline OH1 Wet Commercial Building",
      preparedByPme: "Engr. Juan Dela Cruz, PME",
      prcLicenseNo: "0012345",
    },
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: 45.0,
      mainRunFt: 180.0,
      pipeGroupOverrides: {},
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    layout: "tree",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    hasUnsprinkleredCombustibleConcealedSpace: false,
    hasListedNitrogenGenerator98Pct: false,
    kFactor: 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    heuristics: {
      fittingMultiplier: 1.2,
      riserValveLossPsi: 10.0,
      safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
      customSafetyMarginPsi: 10.0,
      velocityCautionFtPerSec: 20.0,
      velocityCriticalFtPerSec: 32.0,
    },
    ...overrides,
  };
}

describe("Output Layer Components (src/features/outputs/)", () => {
  describe("1. GuardrailBanner", () => {
    it("renders awaiting banner when inputReadiness is AWAITING_REQUIRED_INPUT", () => {
      const res = solve(buildGld01Input());
      render(
        React.createElement(GuardrailBanner, {
          inputReadiness: "AWAITING_REQUIRED_INPUT",
          missingFields: ["ceilingHeightFt"],
          lastResult: res,
        }),
      );

      const banner = screen.getByTestId("guardrail-banner-awaiting");
      expect(banner).toHaveAttribute("role", "status");
      expect(banner.textContent).toMatch(/Ceiling Height/i);
    });

    it("renders BLOCK banner with title, message, citation, and remediation", () => {
      const res = solve(buildGld01Input({ hazardClass: "STORAGE_OVER_12FT" }));
      expect(res.status).toBe("BLOCK");

      render(
        React.createElement(GuardrailBanner, {
          inputReadiness: "READY",
          lastResult: res,
        }),
      );

      const banner = screen.getByTestId("guardrail-banner-block");
      expect(banner).toHaveAttribute("role", "alert");
      expect(banner.textContent).toContain(res.flags[0].title);
      expect(banner.textContent).toContain(res.flags[0].message);
      expect(banner.textContent).toContain(res.flags[0].citation);
      expect(banner.textContent).toContain(res.flags[0].remediation);
    });

    it("renders WARN banner when status is WARN and nothing when OK", () => {
      const warnRes = solve(
        buildGld01Input({
          network: {
            kind: "idealized-tree",
            highestSprinklerElevFt: 60.0,
            mainRunFt: 180.0,
            pipeGroupOverrides: {},
          },
        }),
      );
      expect(warnRes.status).toBe("WARN");

      const { rerender } = render(
        React.createElement(GuardrailBanner, {
          inputReadiness: "READY",
          lastResult: warnRes,
        }),
      );
      const warnBanner = screen.getByTestId("guardrail-banner-warn");
      expect(warnBanner).toHaveAttribute("role", "status");
      expect(warnBanner.textContent).toContain("Standpipe Demand");

      const okRes = solve(buildGld01Input());
      expect(okRes.status).toBe("OK");
      rerender(
        React.createElement(GuardrailBanner, {
          inputReadiness: "READY",
          lastResult: okRes,
        }),
      );
      expect(screen.queryByTestId("guardrail-banner-warn")).toBeNull();
      expect(screen.queryByTestId("guardrail-banner-block")).toBeNull();
      expect(screen.queryByTestId("guardrail-banner-awaiting")).toBeNull();
    });
  });

  describe("2. ExecutiveVerdictCardsL1", () => {
    it("renders '—' placeholders on all 4 KPI cards when awaiting input or blocked", () => {
      const blockedRes = solve(buildGld01Input({ hazardClass: "STORAGE_OVER_12FT" }));
      const { rerender } = render(
        React.createElement(ExecutiveVerdictCardsL1, {
          inputReadiness: "READY",
          lastResult: blockedRes,
          displayUnitSystem: "SI",
        }),
      );

      expect(screen.getByTestId("kpi-card-fire-pump")).toBeInTheDocument();
      expect(screen.getByTestId("kpi-card-jockey-pump")).toBeInTheDocument();
      expect(screen.getByTestId("kpi-card-cistern-tank")).toBeInTheDocument();
      expect(screen.getByTestId("kpi-card-main-riser")).toBeInTheDocument();
      expect(screen.getAllByTestId("kpi-value-placeholder")).toHaveLength(4);
      for (const el of screen.getAllByTestId("kpi-value-placeholder")) {
        expect(el.textContent).toBe("—");
      }

      const okRes = solve(buildGld01Input());
      rerender(
        React.createElement(ExecutiveVerdictCardsL1, {
          inputReadiness: "AWAITING_REQUIRED_INPUT",
          lastResult: okRes,
          displayUnitSystem: "US",
        }),
      );
      expect(screen.getAllByTestId("kpi-value-placeholder")).toHaveLength(4);
    });

    it("renders exact GLD-01 State A (Pump & Tank) SI and Imperial strings in both unit modes", () => {
      const okRes = solve(buildGld01Input());
      for (const unit of ["SI", "US"] as const) {
        const { unmount } = render(
          React.createElement(ExecutiveVerdictCardsL1, {
            inputReadiness: "READY",
            lastResult: okRes,
            displayUnitSystem: unit,
          }),
        );

        const pumpCard = screen.getByTestId("kpi-card-fire-pump");
        expect(pumpCard.textContent).toContain("750 GPM @ 70 PSI");
        expect(pumpCard.textContent).toContain("2,839 L/min @ 4.83 bar");

        const jockeyCard = screen.getByTestId("kpi-card-jockey-pump");
        expect(jockeyCard.textContent).toContain("1.0 GPM");
        expect(jockeyCard.textContent).toContain("3.8 L/min");

        const tankCard = screen.getByTestId("kpi-card-cistern-tank");
        expect(tankCard.textContent).toContain("175 m³");
        expect(tankCard.textContent).toContain("46,250 US Gal");

        const riserCard = screen.getByTestId("kpi-card-main-riser");
        expect(riserCard.textContent).toContain("100 mm (4 in.)");
        unmount();
      }
    });

    it("renders State B (Municipal Pass) and State C (Municipal Fail -> Booster Pump)", () => {
      const munPassRes = solve(
        buildGld01Input({
          supply: {
            mode: "MUNICIPAL",
            staticPressurePsi: 85,
            residualPressurePsi: 65,
            testFlowGpm: 1000,
            allowableLeakageGalPer10Min: 10,
          },
        }),
      );
      const { rerender } = render(
        React.createElement(ExecutiveVerdictCardsL1, {
          inputReadiness: "READY",
          lastResult: munPassRes,
          displayUnitSystem: "SI",
        }),
      );

      expect(screen.getByTestId("kpi-card-fire-pump").textContent).toContain("MUNICIPAL SUPPLY ADEQUATE");
      expect(screen.getByTestId("kpi-card-jockey-pump").textContent).toContain(
        "NO FIRE / JOCKEY PUMP REQUIRED",
      );
      expect(screen.getByTestId("kpi-card-cistern-tank").textContent).toContain(
        "NO PRIVATE CISTERN REQUIRED (DIRECT CITY SUPPLY)",
      );

      const munFailRes = solve(
        buildGld01Input({
          supply: {
            mode: "MUNICIPAL",
            staticPressurePsi: 55,
            residualPressurePsi: 35,
            testFlowGpm: 600,
            allowableLeakageGalPer10Min: 10,
          },
        }),
      );
      rerender(
        React.createElement(ExecutiveVerdictCardsL1, {
          inputReadiness: "READY",
          lastResult: munFailRes,
          displayUnitSystem: "US",
        }),
      );

      expect(screen.getByTestId("kpi-card-fire-pump").textContent).toContain(
        "MUNICIPAL INSUFFICIENT — BOOSTER PUMP:",
      );
      expect(screen.getByTestId("kpi-card-cistern-tank").textContent).toContain(
        "Break Tank / Cistern Volume",
      );
    });
  });

  describe("3. SupplyDemandChartL2", () => {
    it("renders responsive N^1.85 SVG chart with curves and safety margin bracket in SI & US", () => {
      const okRes = solve(buildGld01Input());
      const { rerender } = render(
        React.createElement(SupplyDemandChartL2, {
          inputReadiness: "READY",
          lastResult: okRes,
          displayUnitSystem: "SI",
        }),
      );

      const chart = screen.getByTestId("supply-demand-chart");
      expect(chart.querySelector("svg")).not.toBeNull();
      expect(chart.querySelectorAll("path").length).toBeGreaterThanOrEqual(2);
      expect(screen.getByTestId("safety-margin-bracket")).toBeInTheDocument();
      expect(chart.textContent).toContain("L/min");
      expect(chart.textContent).toContain("bar");

      rerender(
        React.createElement(SupplyDemandChartL2, {
          inputReadiness: "READY",
          lastResult: okRes,
          displayUnitSystem: "US",
        }),
      );
      expect(chart.textContent).toContain("GPM");
      expect(chart.textContent).toContain("PSI");
    });
  });

  describe("4. RemoteAreaAndAssumptionsL2", () => {
    it("renders remote area summary and assumption pills with reset buttons on [USER OVERRIDE]", () => {
      const onReset = vi.fn();
      const overriddenRes = solve(
        buildGld01Input({
          designDensityGpmPerFt2Override: 0.18,
          isSlopedCeilingOver2In12: true,
          heuristics: {
            fittingMultiplier: 1.15,
            riserValveLossPsi: 10.0,
            safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
            customSafetyMarginPsi: 10.0,
            velocityCautionFtPerSec: 20.0,
            velocityCriticalFtPerSec: 32.0,
          },
        }),
      );

      render(
        React.createElement(RemoteAreaAndAssumptionsL2, {
          inputReadiness: "READY",
          lastResult: overriddenRes,
          displayUnitSystem: "US",
          onResetAssumption: onReset,
        }),
      );

      const remoteStrip = screen.getByTestId("remote-area-strip");
      expect(remoteStrip.textContent).toContain("1,500 ft²");
      expect(remoteStrip.textContent).toContain("Slope ×1.30");
      expect(remoteStrip.textContent).toContain("1,950 ft²");
      expect(remoteStrip.textContent).toContain("15 heads");

      const assumptionsStrip = screen.getByTestId("assumptions-strip");
      expect(assumptionsStrip.textContent).toContain("[USER OVERRIDE]");
      expect(assumptionsStrip.textContent).toContain("[HEURISTIC]");
      expect(assumptionsStrip.textContent).toContain("[CODE DEFAULT]");

      const resetBtn = screen.getByTestId("reset-assumption-DESIGN_DENSITY");
      fireEvent.click(resetBtn);
      expect(onReset).toHaveBeenCalledWith("DESIGN_DENSITY");
    });
  });

  describe("5. EngineeringProofTabsL3", () => {
    it("starts collapsed on cold load with zero table cells and expands all 3 tabs on click", () => {
      const okRes = solve(buildGld01Input());
      const { container } = render(
        React.createElement(EngineeringProofTabsL3, {
          inputReadiness: "READY",
          lastResult: okRes,
          displayUnitSystem: "SI",
        }),
      );

      expect(screen.getByTestId("engineering-proof-tabs")).toBeInTheDocument();
      // Cold load: ZERO <table> / <td> elements visible (E2E-01)
      expect(container.querySelectorAll("table")).toHaveLength(0);
      expect(container.querySelectorAll("td")).toHaveLength(0);

      // Click Tab 1: Hydraulic Table (16 columns)
      fireEvent.click(screen.getByTestId("tab-btn-hydraulic-table"));
      const hydTab = screen.getByTestId("tab-hydraulic-table");
      expect(hydTab).toBeInTheDocument();
      expect(hydTab.querySelectorAll("th")).toHaveLength(16);
      expect(hydTab.querySelectorAll("tbody tr")).toHaveLength(okRes.payload!.hydraulicSteps.length);

      // Click Tab 2: Pipe Schedule & Velocity Audit (includes pump suction/discharge)
      fireEvent.click(screen.getByTestId("tab-btn-pipe-schedule"));
      const pipeTab = screen.getByTestId("tab-pipe-schedule");
      expect(pipeTab).toBeInTheDocument();
      expect(pipeTab.textContent).toContain("PUMP_SUCTION");
      expect(pipeTab.textContent).toContain("PUMP_DISCHARGE");

      // Click Tab 3: Code Citations & Audit Trail
      fireEvent.click(screen.getByTestId("tab-btn-code-citations"));
      const citTab = screen.getByTestId("tab-code-citations");
      expect(citTab).toBeInTheDocument();
      expect(citTab.textContent).toContain(okRes.engineVersion);
      expect(citTab.textContent).toContain(okRes.standardsEditionHash);
      expect(citTab.textContent).toContain(okRes.inputHash);
      expect(citTab.textContent).toContain("NFPA 13");
      expect(citTab.textContent).toContain("NFPA 20");
      expect(citTab.textContent).toContain("NFPA 22");
      expect(citTab.textContent).toContain("RA 9514");

      // Clicking active tab again collapses drawer back to 0 tables
      fireEvent.click(screen.getByTestId("tab-btn-code-citations"));
      expect(container.querySelectorAll("table")).toHaveLength(0);
    });
  });

  describe("6. Store-connected zero-prop rendering", () => {
    it("reads state from useAFSSStore when props are omitted and resets overrides in store", async () => {
      const { useAFSSStore } = await import("../../src/store/useAFSSStore");
      useAFSSStore.getState().resetToDefaults();
      useAFSSStore.getState().setDesignDensityOverride(0.18);

      render(
        React.createElement(
          "div",
          null,
          React.createElement(GuardrailBanner, {}),
          React.createElement(ExecutiveVerdictCardsL1, {}),
          React.createElement(SupplyDemandChartL2, {}),
          React.createElement(RemoteAreaAndAssumptionsL2, {}),
          React.createElement(EngineeringProofTabsL3, {}),
        ),
      );

      expect(screen.getByTestId("guardrail-banner-warn")).toBeInTheDocument();
      expect(screen.getByTestId("kpi-card-fire-pump")).toBeInTheDocument();
      expect(screen.getByTestId("supply-demand-chart")).toBeInTheDocument();
      expect(screen.getByTestId("reset-assumption-DESIGN_DENSITY")).toBeInTheDocument();

      fireEvent.click(screen.getByTestId("reset-assumption-DESIGN_DENSITY"));
      expect(useAFSSStore.getState().projectInput.designDensityGpmPerFt2Override).toBeUndefined();
      expect(screen.queryByTestId("guardrail-banner-warn")).toBeNull();
      cleanup();
      useAFSSStore.getState().resetToDefaults();
    });
  });
});
