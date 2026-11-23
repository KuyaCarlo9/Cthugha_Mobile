import { RotateCcw } from "lucide-react";
import { formatValueForDisplay } from "../../engine/units";
import type { AFSSResult, AssumptionRecord, Nfpa20NominalPipeSize } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import {
  type DisplayUnitSystem,
  type InputReadiness,
  formatFlow,
  formatLength,
  formatPipeNominal,
  formatPressure,
} from "./formatters";

export interface RemoteAreaAndAssumptionsL2Props {
  inputReadiness?: InputReadiness;
  lastResult?: AFSSResult | null;
  displayUnitSystem?: DisplayUnitSystem;
  onResetAssumption?: (assumptionId: string) => void;
}

function resetAssumptionInStore(assumptionId: string): void {
  const store = useAFSSStore.getState();
  switch (assumptionId) {
    case "DESIGN_DENSITY":
      store.setDesignDensityOverride(undefined);
      break;
    case "BASE_DESIGN_AREA":
      store.setBaseDesignAreaOverride(undefined);
      break;
    case "SPRINKLER_K_FACTOR":
      store.setKFactor(5.6);
      break;
    case "HAZEN_WILLIAMS_C":
      store.setCFactorOverride(undefined);
      break;
    case "TOTAL_HOSE_ALLOWANCE":
      store.setTotalHoseOverride(undefined);
      break;
    case "WATER_SUPPLY_DURATION":
      store.setDurationMinutesOverride(undefined);
      break;
    case "FITTING_MULTIPLIER":
      store.setFittingMultiplier(1.2);
      break;
    case "RISER_VALVE_ALLOWANCE":
      store.setRiserValveLossPsi(10.0);
      break;
    case "SAFETY_MARGIN":
      store.setSafetyMarginMode("AUTO_MAX_10PSI_10PCT");
      break;
    case "PIPE_OVERRIDE_BRANCH":
      store.setPipeGroupOverride("branchNominalIn", undefined);
      break;
    case "PIPE_OVERRIDE_CROSS_MAIN":
      store.setPipeGroupOverride("crossMainNominalIn", undefined);
      break;
    case "PIPE_OVERRIDE_FEED_MAIN":
      store.setPipeGroupOverride("feedMainNominalIn", undefined);
      break;
    case "PIPE_OVERRIDE_RISER":
      store.setPipeGroupOverride("riserNominalIn", undefined);
      break;
  }
}

const KIND_TAG: Record<AssumptionRecord["kind"], string> = {
  HEURISTIC: "[HEURISTIC]",
  USER_OVERRIDE: "[USER OVERRIDE]",
  CODE_DEFAULT: "[CODE DEFAULT]",
};

const KIND_STYLES: Record<
  AssumptionRecord["kind"],
  { border: string; bg: string; text: string; tagBg: string }
> = {
  HEURISTIC: {
    border: "#cbd5e1",
    bg: "#f8fafc",
    text: "#334155",
    tagBg: "#e2e8f0",
  },
  USER_OVERRIDE: {
    border: "#f59e0b",
    bg: "#fffbeb",
    text: "#78350f",
    tagBg: "#fde68a",
  },
  CODE_DEFAULT: {
    border: "#bfdbfe",
    bg: "#eff6ff",
    text: "#1e3a8a",
    tagBg: "#dbeafe",
  },
};

function formatAssumptionValue(item: AssumptionRecord, system: DisplayUnitSystem): string {
  if (item.id.startsWith("PIPE_OVERRIDE_") && item.textValue) {
    const rawNominal = item.textValue.replace(/\s*in\.?$/i, "").trim() as Nfpa20NominalPipeSize;
    return formatPipeNominal(rawNominal, system);
  }
  return formatValueForDisplay(item.rawValueUS, item.unitCategory, system, item.textValue);
}

export function RemoteAreaAndAssumptionsL2(props: RemoteAreaAndAssumptionsL2Props) {
  const storeInputReadiness = useAFSSStore((s) => s.inputReadiness);
  const storeLastResult = useAFSSStore((s) => s.lastResult);
  const storeDisplayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);

  const inputReadiness = props.inputReadiness ?? storeInputReadiness;
  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;
  const displayUnitSystem = props.displayUnitSystem ?? storeDisplayUnitSystem;
  const handleReset = props.onResetAssumption ?? resetAssumptionInStore;

  const isSuppressed =
    inputReadiness === "AWAITING_REQUIRED_INPUT" ||
    lastResult === null ||
    lastResult.status === "BLOCK" ||
    lastResult.payload === null;

  const ra = !isSuppressed ? lastResult.payload!.remoteArea : null;

  const activeModifiers: string[] = [];
  if (ra) {
    if (ra.dryMultiplier !== 1) {
      activeModifiers.push(`Dry ×${ra.dryMultiplier.toFixed(2)}`);
    }
    if (ra.slopeMultiplier !== 1) {
      activeModifiers.push(`Slope ×${ra.slopeMultiplier.toFixed(2)}`);
    }
    if (ra.qrReductionPct > 0) {
      activeModifiers.push(`QR −${ra.qrReductionPct.toFixed(1)}%`);
    }
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      {/* Controlling Remote Area Summary Strip */}
      <section
        data-testid="remote-area-strip"
        aria-label="Controlling Remote Area Summary"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #cbd5e1",
          borderRadius: "10px",
          padding: "14px 16px",
        }}
      >
        <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a", marginBottom: "10px" }}>
          Controlling Remote Area Summary
        </div>

        {ra ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(145px, 1fr))",
              gap: "10px",
              fontSize: "12px",
            }}
          >
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Base Area (Ad0)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatValueForDisplay(ra.baseAreaFt2, "AREA_FT2", displayUnitSystem)}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Area Modifiers</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {activeModifiers.length > 0 ? activeModifiers.join(" · ") : "None (×1.00)"}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Final Design Area (Ad)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatValueForDisplay(ra.finalAreaFt2, "AREA_FT2", displayUnitSystem)}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Coverage / Head (As)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatValueForDisplay(ra.coveragePerHeadFt2, "AREA_FT2", displayUnitSystem)}
              </div>
              <div style={{ color: "#475569", fontSize: "11px" }}>
                {formatLength(ra.spacingAlongBranchFt, displayUnitSystem)} ×{" "}
                {formatLength(ra.spacingBetweenBranchesFt, displayUnitSystem)}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Operating Heads (N)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {ra.totalOperatingHeadsN} heads
              </div>
              <div style={{ color: "#475569", fontSize: "11px" }}>
                {formatValueForDisplay(ra.designDensityGpmPerFt2, "DENSITY_GPM_FT2", displayUnitSystem)}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Heads / Branch (Nb)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {ra.headsPerBranchNb} heads/branch
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Branch Lines (n_br)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {ra.activeBranchLines} branches
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Remote Head (q₁ @ P₁)</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatFlow(ra.remoteHeadFlowGpm, displayUnitSystem)} @{" "}
                {formatPressure(ra.remoteHeadPressurePsi, displayUnitSystem)}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ fontSize: "13px", color: "#64748b" }}>—</div>
        )}
      </section>

      {/* Explicit Assumptions, Heuristics & Overrides Disclosure Strip */}
      <section
        data-testid="assumptions-strip"
        aria-label="Assumptions, Heuristics, and Overrides Ledger"
        style={{
          backgroundColor: "#ffffff",
          border: "1px solid #cbd5e1",
          borderRadius: "10px",
          padding: "14px 16px",
        }}
      >
        <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a", marginBottom: "10px" }}>
          Active Assumptions, Heuristics & Code Overrides
        </div>

        {lastResult && lastResult.assumptions.length > 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            {lastResult.assumptions.map((item) => {
              const palette = KIND_STYLES[item.kind];
              const formattedValue = formatAssumptionValue(item, displayUnitSystem);

              return (
                <div
                  key={item.id}
                  data-testid={`assumption-pill-${item.id}`}
                  title={item.citationOrReason}
                  style={{
                    border: `1px solid ${palette.border}`,
                    backgroundColor: palette.bg,
                    color: palette.text,
                    borderRadius: "9999px",
                    padding: "5px 10px",
                    fontSize: "12px",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    lineHeight: 1.3,
                  }}
                >
                  <span
                    style={{
                      fontWeight: 700,
                      fontSize: "10px",
                      backgroundColor: palette.tagBg,
                      padding: "2px 5px",
                      borderRadius: "4px",
                    }}
                  >
                    {KIND_TAG[item.kind]}
                  </span>
                  <span style={{ fontWeight: 600 }}>{item.label}:</span>
                  <span>{formattedValue}</span>
                  {item.kind === "USER_OVERRIDE" ? (
                    <button
                      type="button"
                      data-testid={`reset-assumption-${item.id}`}
                      aria-label={`Reset ${item.label}`}
                      onClick={() => handleReset(item.id)}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "3px",
                        border: "1px solid #d97706",
                        backgroundColor: "#ffffff",
                        color: "#92400e",
                        borderRadius: "9999px",
                        padding: "1px 7px",
                        fontSize: "11px",
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      <RotateCcw size={11} aria-hidden="true" />
                      Reset
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ fontSize: "13px", color: "#64748b" }}>
            Assumptions ledger will populate once calculation runs.
          </div>
        )}
      </section>
    </div>
  );
}
