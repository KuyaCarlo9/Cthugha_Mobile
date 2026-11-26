import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { useAFSSStore } from "../../store/useAFSSStore";
import { CanvasInspector } from "../canvas/CanvasInspector";
import { CanvasToolbar } from "../canvas/CanvasToolbar";
import { LayoutCanvas25D } from "../canvas/LayoutCanvas25D";
import { EngineeringDefaultsDrawerL2 } from "../inputs/EngineeringDefaultsDrawerL2";
import { PrimaryInputsL1 } from "../inputs/PrimaryInputsL1";
import { EngineeringProofTabsL3 } from "../outputs/EngineeringProofTabsL3";
import { ExecutiveVerdictCardsL1 } from "../outputs/ExecutiveVerdictCardsL1";
import { GuardrailBanner } from "../outputs/GuardrailBanner";
import { RemoteAreaAndAssumptionsL2 } from "../outputs/RemoteAreaAndAssumptionsL2";
import { SupplyDemandChartL2 } from "../outputs/SupplyDemandChartL2";
import { formatRatedFlow, formatRatedPressure, formatTankVolume } from "../outputs/formatters";

const DESKTOP_BREAKPOINT_PX = 900;

function detectIsMobileViewport(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (typeof window.innerWidth === "number" && window.innerWidth > 0) {
    return window.innerWidth < DESKTOP_BREAKPOINT_PX;
  }
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(max-width: ${DESKTOP_BREAKPOINT_PX - 1}px)`).matches;
  }
  return false;
}

export function SplitWorkspace() {
  const [isMobile, setIsMobile] = useState<boolean>(detectIsMobileViewport);

  const activeMobileTab = useAFSSStore((s) => s.activeMobileTab);
  const setActiveMobileTab = useAFSSStore((s) => s.setActiveMobileTab);
  const inputReadiness = useAFSSStore((s) => s.inputReadiness);
  const missingFields = useAFSSStore((s) => s.missingFields);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const workspaceMode = useAFSSStore((s) => s.workspaceMode);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(detectIsMobileViewport());
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  if (workspaceMode === "CANVAS_25D") {
    return (
      <div
        data-testid="canvas-25d-workspace"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          maxWidth: "1600px",
          margin: "0 auto",
          padding: isMobile ? "12px" : "16px",
        }}
      >
        <GuardrailBanner />
        <CanvasToolbar />
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "1fr" : "minmax(0, 1fr) 340px",
            alignItems: "start",
            gap: "14px",
          }}
        >
          <LayoutCanvas25D />
          <CanvasInspector />
        </div>
      </div>
    );
  }

  const renderMobileStickySummaryBar = () => {
    if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
      return (
        <div
          data-testid="mobile-sticky-verdict-bar"
          style={{
            backgroundColor: "#f0f9ff",
            borderTop: "2px solid #0284c7",
            color: "#0c4a6e",
            padding: "8px 12px",
            fontSize: "12px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px",
              fontWeight: 700,
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            <Info size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              Awaiting Required Input ({missingFields.join(", ")})
            </span>
          </div>
          <span style={{ fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}>KPIs: —</span>
        </div>
      );
    }

    if (lastResult.status === "BLOCK" || lastResult.payload === null) {
      const firstBlock = lastResult.flags.find((f) => f.severity === "BLOCK");
      return (
        <div
          data-testid="mobile-sticky-verdict-bar"
          style={{
            backgroundColor: "#fef2f2",
            borderTop: "2px solid #b91c1c",
            color: "#7f1d1d",
            padding: "8px 12px",
            fontSize: "12px",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            <span
              style={{
                display: "inline-flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "6px",
                fontWeight: 700,
                minWidth: 0,
                overflowWrap: "anywhere",
              }}
            >
              <ShieldAlert size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
                BLOCK: {firstBlock ? firstBlock.title : "Engineering Boundary Exceeded"}
              </span>
            </span>
            <span style={{ fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}>KPIs: —</span>
          </div>
          {activeMobileTab === "INPUTS" ? (
            <section
              aria-label="Active engineering notice"
              // biome-ignore lint/a11y/noNoninteractiveTabindex: Required for Safari/WebKit scrollable-region-focusable WCAG 2.1 AA compliance
              tabIndex={0}
              style={{ maxHeight: "24vh", overflowY: "auto" }}
            >
              <GuardrailBanner />
            </section>
          ) : null}
        </div>
      );
    }

    const { equipment } = lastResult.payload;
    const isWarn = lastResult.status === "WARN";
    const pumpSummary = equipment.firePumpRequired
      ? `${formatRatedFlow(equipment.ratedFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, displayUnitSystem)}`
      : "Municipal Pass";
    const tankSummary = formatTankVolume(equipment.tankEffectiveVolumeGal, displayUnitSystem);

    return (
      <div
        data-testid="mobile-sticky-verdict-bar"
        style={{
          backgroundColor: isWarn ? "#fffbeb" : "#f0fdf4",
          borderTop: isWarn ? "2px solid #d97706" : "2px solid #16a34a",
          color: isWarn ? "#78350f" : "#14532d",
          padding: "8px 12px",
          fontSize: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "6px",
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px",
              fontWeight: 700,
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            {isWarn ? (
              <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            ) : (
              <CheckCircle2 size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            )}
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {isWarn ? `WARN (${lastResult.flags.length})` : "OK"}
            </span>
          </span>
          <span style={{ fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}>
            Pump: {pumpSummary} · Tank: {tankSummary}
          </span>
        </div>
        {isWarn && activeMobileTab === "INPUTS" ? (
          <section
            aria-label="Active engineering notice"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: Required for Safari/WebKit scrollable-region-focusable WCAG 2.1 AA compliance
            tabIndex={0}
            style={{ maxHeight: "24vh", overflowY: "auto" }}
          >
            <GuardrailBanner />
          </section>
        ) : null}
      </div>
    );
  };

  if (isMobile) {
    const switchMobileTab = (tab: "INPUTS" | "VERDICT") => {
      setActiveMobileTab(tab);
      if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0 });
      }
    };

    return (
      <div
        data-testid="split-workspace-mobile"
        style={{
          display: "flex",
          flexDirection: "column",
          minHeight: "calc(100vh - 88px)",
          paddingBottom: 0,
        }}
      >
        {activeMobileTab === "INPUTS" ? (
          <div
            data-testid="mobile-pane-inputs"
            style={{
              flex: "1 0 auto",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <PrimaryInputsL1 />
            <EngineeringDefaultsDrawerL2 />
          </div>
        ) : (
          <div
            data-testid="mobile-pane-verdict"
            style={{
              flex: "1 0 auto",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <GuardrailBanner />
            <ExecutiveVerdictCardsL1 />
            <SupplyDemandChartL2 />
            <RemoteAreaAndAssumptionsL2 />
            <EngineeringProofTabsL3 />
          </div>
        )}

        {/* Docked Sticky Verdict Bar + Two-Tab Navigation */}
        <div
          style={{
            position: "sticky",
            bottom: 0,
            zIndex: 40,
            backgroundColor: "#ffffff",
            boxShadow: "0 -2px 10px rgba(15, 23, 42, 0.1)",
          }}
        >
          {renderMobileStickySummaryBar()}

          <nav
            aria-label="Mobile Workspace Navigation"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              borderTop: "1px solid #cbd5e1",
              backgroundColor: "#0f172a",
            }}
          >
            <button
              type="button"
              data-testid="mobile-tab-inputs"
              aria-current={activeMobileTab === "INPUTS" ? "page" : undefined}
              onClick={() => switchMobileTab("INPUTS")}
              style={{
                padding: "10px 12px",
                fontSize: "13px",
                fontWeight: 700,
                border: "none",
                cursor: "pointer",
                backgroundColor: activeMobileTab === "INPUTS" ? "#0369a1" : "#0f172a",
                color: "#ffffff",
              }}
            >
              Inputs
            </button>
            <button
              type="button"
              data-testid="mobile-tab-verdict"
              aria-current={activeMobileTab === "VERDICT" ? "page" : undefined}
              onClick={() => switchMobileTab("VERDICT")}
              style={{
                padding: "10px 12px",
                fontSize: "13px",
                fontWeight: 700,
                border: "none",
                cursor: "pointer",
                backgroundColor: activeMobileTab === "VERDICT" ? "#0369a1" : "#0f172a",
                color: "#ffffff",
              }}
            >
              Verdict
            </button>
          </nav>
        </div>
      </div>
    );
  }

  // Desktop (>= 900px): 38% Left Pane / 62% Right Pane Split Workspace
  return (
    <div
      data-testid="split-workspace-desktop"
      style={{
        display: "grid",
        gridTemplateColumns: "38% 62%",
        alignItems: "start",
        maxWidth: "1600px",
        margin: "0 auto",
        padding: "16px",
        gap: "16px",
      }}
    >
      <div
        data-testid="workspace-left-pane"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          paddingRight: "8px",
        }}
      >
        <PrimaryInputsL1 />
        <EngineeringDefaultsDrawerL2 />
      </div>

      <div
        data-testid="workspace-right-pane"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          paddingLeft: "8px",
        }}
      >
        <GuardrailBanner />
        <ExecutiveVerdictCardsL1 />
        <SupplyDemandChartL2 />
        <RemoteAreaAndAssumptionsL2 />
        <EngineeringProofTabsL3 />
      </div>
    </div>
  );
}
