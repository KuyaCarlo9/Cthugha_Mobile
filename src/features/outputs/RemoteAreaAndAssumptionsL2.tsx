import { RotateCcw } from "lucide-react";
import { formatValueForDisplay } from "../../engine/units";
import type {
  AFSSResult,
  AssumptionRecord,
  Nfpa20NominalPipeSize,
  ProjectInput,
} from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { SpatialRedFlagsPanel } from "./SpatialRedFlagsPanel";
import { SprinklerRecommenderCard } from "./SprinklerRecommenderCard";
import {
  type DisplayUnitSystem,
  type InputReadiness,
  formatDiameter,
  formatFlow,
  formatLength,
  formatPipeNominal,
  formatPressure,
} from "./formatters";

export interface RemoteAreaAndAssumptionsL2Props {
  inputReadiness?: InputReadiness;
  lastResult?: AFSSResult | null;
  displayUnitSystem?: DisplayUnitSystem;
  projectInput?: ProjectInput;
  isTier2DrawerOpen?: boolean;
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
  const storeProjectInput = useAFSSStore((s) => s.projectInput);
  const storeIsTier2DrawerOpen = useAFSSStore((s) => s.isTier2DrawerOpen);

  const inputReadiness = props.inputReadiness ?? storeInputReadiness;
  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;
  const displayUnitSystem = props.displayUnitSystem ?? storeDisplayUnitSystem;
  const projectInput = props.projectInput ?? storeProjectInput;
  const isTier2DrawerOpen = props.isTier2DrawerOpen ?? storeIsTier2DrawerOpen;
  const handleReset = props.onResetAssumption ?? resetAssumptionInStore;

  const isSuppressed =
    inputReadiness === "AWAITING_REQUIRED_INPUT" ||
    lastResult === null ||
    lastResult.status === "BLOCK" ||
    lastResult.payload === null;

  const payload = !isSuppressed ? lastResult.payload : null;
  const ra = payload ? payload.remoteArea : null;
  const standpipe = payload?.standpipeDemand;
  const npsh = payload?.npshEvaluation;
  const cistern = payload?.cisternDimensions;
  const showNpshCistern =
    payload !== null &&
    (npsh !== undefined || cistern !== undefined) &&
    (projectInput.suction !== undefined || isTier2DrawerOpen);
  const showValveAutoSizer =
    payload !== null &&
    (payload.valveLosses?.source === "VALVE_CURVE" || Boolean(payload.autoSizerSummary?.enabled));

  const eqSummary = payload?.canvasEquipmentSummary;
  const reducerCallouts = payload?.reducerCallouts ?? [];
  const hasPlacedEquipmentNodes = Boolean(
    eqSummary &&
      (eqSummary.pumpRoomNodeIds.length > 0 ||
        eqSummary.cisternNodeIds.length > 0 ||
        eqSummary.standpipeOutletIds.length > 0 ||
        eqSummary.riserDropEdges.length > 0),
  );
  const showTier3EquipmentSync = Boolean(payload && (hasPlacedEquipmentNodes || reducerCallouts.length > 0));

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

      {/* Tier 2 Combined Standpipe Demand Verdict Strip */}
      {standpipe ? (
        <section
          data-testid="tier2-standpipe-verdict"
          aria-label="Tier 2 Combined Standpipe Demand Verdict"
          style={{
            backgroundColor: "#ffffff",
            border: standpipe.governsOverSprinkler ? "1px solid #0284c7" : "1px solid #cbd5e1",
            borderRadius: "10px",
            padding: "14px 16px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              marginBottom: "10px",
            }}
          >
            <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
              Combined Standpipe Demand (NFPA 14 / RA 9514)
            </div>
            <span
              style={{
                fontSize: "11px",
                fontWeight: 700,
                padding: "2px 8px",
                borderRadius: "9999px",
                whiteSpace: "nowrap",
                backgroundColor: standpipe.governsOverSprinkler ? "#e0f2fe" : "#f1f5f9",
                color: standpipe.governsOverSprinkler ? "#0369a1" : "#334155",
              }}
            >
              {standpipe.governsOverSprinkler ? "Standpipe Governs" : "Sprinkler Governs"}
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
              gap: "10px",
              fontSize: "12px",
            }}
          >
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Standpipe Flow</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatFlow(standpipe.totalStandpipeFlowGpm, displayUnitSystem)}
              </div>
              <div style={{ color: "#475569", fontSize: "11px" }}>
                {standpipe.standpipeClass === "CLASS_III" ? "Class III" : "Class I"} ·{" "}
                {standpipe.standpipeCount} standpipe(s)
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Top Outlet Residual</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatPressure(standpipe.requiredTopOutletPressurePsi, displayUnitSystem)}
              </div>
              <div style={{ color: "#475569", fontSize: "11px" }}>
                Elev: {formatLength(standpipe.topOutletElevFt, displayUnitSystem)}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Required Base Pressure</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatPressure(standpipe.requiredBasePressurePsi, displayUnitSystem)}
              </div>
              <div style={{ color: "#475569", fontSize: "11px" }}>
                {standpipe.fullySprinklered ? "Fully Sprinklered (Max)" : "Partially Sprinklered (Sum)"}
              </div>
            </div>
            <div>
              <div style={{ color: "#64748b", fontWeight: 600 }}>Combined Governing Demand</div>
              <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                {formatFlow(standpipe.combinedPumpFlowGpm, displayUnitSystem)} @{" "}
                {formatPressure(standpipe.combinedDemandPressurePsi, displayUnitSystem)}
              </div>
              <div style={{ color: "#475569", fontSize: "11px" }}>
                Duration: {standpipe.durationMinutes} min
              </div>
            </div>
          </div>
        </section>
      ) : null}

      {/* Tier 2 Suction NPSH & NFPA 22 Rectangular Cistern Verdict Strip */}
      {showNpshCistern ? (
        <section
          data-testid="tier2-npsh-cistern-verdict"
          aria-label="Tier 2 Suction NPSH and Cistern Dimensions Verdict"
          style={{
            backgroundColor: "#ffffff",
            border: npsh?.cavitationRisk ? "1px solid #f59e0b" : "1px solid #cbd5e1",
            borderRadius: "10px",
            padding: "14px 16px",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              justifyContent: "space-between",
              alignItems: "center",
              gap: "8px",
              marginBottom: "10px",
            }}
          >
            <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
              Pump Suction NPSH &amp; NFPA 22 Cistern Geometry
            </div>
            {npsh ? (
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 700,
                  padding: "2px 8px",
                  borderRadius: "9999px",
                  whiteSpace: "nowrap",
                  backgroundColor: npsh.cavitationRisk ? "#fef3c7" : "#dcfce7",
                  color: npsh.cavitationRisk ? "#92400e" : "#166534",
                }}
              >
                {npsh.cavitationRisk ? "Cavitation Risk" : "NPSH Adequate"}
              </span>
            ) : null}
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(165px, 1fr))",
              gap: "10px",
              fontSize: "12px",
            }}
          >
            {npsh ? (
              <>
                <div>
                  <div style={{ color: "#64748b", fontWeight: 600 }}>NPSHa vs. NPSHr</div>
                  <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                    {formatLength(npsh.npshAvailableFt, displayUnitSystem)} vs.{" "}
                    {formatLength(npsh.npshRequiredFt, displayUnitSystem)}
                  </div>
                </div>
                <div>
                  <div style={{ color: "#64748b", fontWeight: 600 }}>NPSH Margin</div>
                  <div
                    style={{
                      color: npsh.cavitationRisk ? "#b45309" : "#15803d",
                      fontWeight: 700,
                      fontSize: "14px",
                    }}
                  >
                    {npsh.npshMarginFt >= 0 ? "+" : ""}
                    {formatLength(npsh.npshMarginFt, displayUnitSystem)}
                  </div>
                  <div style={{ color: "#475569", fontSize: "11px" }}>
                    {npsh.cavitationRisk ? "Below 2.0 ft (0.61 m) margin" : "Meets ≥ 2.0 ft (0.61 m) margin"}
                  </div>
                </div>
              </>
            ) : null}
            {cistern ? (
              <>
                <div>
                  <div style={{ color: "#64748b", fontWeight: 600 }}>Cistern L × W × H_total</div>
                  <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                    {formatLength(cistern.lengthFt, displayUnitSystem)} ×{" "}
                    {formatLength(cistern.widthFt, displayUnitSystem)} ×{" "}
                    {formatLength(cistern.totalDepthFt, displayUnitSystem)}
                  </div>
                  <div style={{ color: "#475569", fontSize: "11px" }}>
                    Ratio {cistern.aspectRatio.toFixed(1)}:1 · Eff. depth{" "}
                    {formatLength(cistern.effectiveDepthFt, displayUnitSystem)}
                  </div>
                </div>
                <div>
                  <div style={{ color: "#64748b", fontWeight: 600 }}>Freeboard &amp; Vortex Plate</div>
                  <div style={{ color: "#0f172a", fontWeight: 700, fontSize: "14px" }}>
                    FB {formatLength(cistern.freeboardFt, displayUnitSystem)} · Vortex ≥{" "}
                    {formatDiameter(cistern.vortexPlateMinWidthIn, displayUnitSystem)}
                  </div>
                  <div style={{ color: "#475569", fontSize: "11px" }}>
                    Dead zone {formatLength(cistern.deadZoneFt, displayUnitSystem)} (NFPA 22 §14.2.13)
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Tier 2 Manufacturer Valve Curve & Pipe Auto-Sizer Verdict Strip */}
      {showValveAutoSizer && payload ? (
        <section
          data-testid="tier2-valve-autosizer-verdict"
          aria-label="Tier 2 Valve Curve and Auto-Sizer Verdict"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: "10px",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a", marginBottom: "10px" }}>
            Valve ΔP Curves &amp; Iterative Pipe Auto-Sizer
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px", fontSize: "12px" }}>
            {payload.valveLosses?.source === "VALVE_CURVE" ? (
              <div>
                <div style={{ fontWeight: 600, color: "#334155", marginBottom: "4px" }}>
                  Manufacturer Valve Loss (VALVE_CURVE):{" "}
                  <strong style={{ color: "#0f172a" }}>
                    {formatPressure(payload.valveLosses.totalValveLossPsi, displayUnitSystem)}
                  </strong>
                </div>
                {payload.valveLosses.items.length > 0 ? (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                    {payload.valveLosses.items.map((item, idx) => (
                      <span
                        key={`${item.location}-${item.valveId}-${idx}`}
                        style={{
                          backgroundColor: "#f8fafc",
                          border: "1px solid #cbd5e1",
                          borderRadius: "6px",
                          padding: "3px 8px",
                          color: "#334155",
                        }}
                      >
                        {item.label} ({formatPipeNominal(item.nominalIn, displayUnitSystem)}):{" "}
                        <strong>{formatPressure(item.lossPsi, displayUnitSystem)}</strong>
                      </span>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}

            {payload.autoSizerSummary?.enabled ? (
              <div style={{ color: "#334155" }}>
                <strong>Auto-Sizer:</strong>{" "}
                {payload.autoSizerSummary.converged ? "Converged" : "Did Not Converge"} in{" "}
                {payload.autoSizerSummary.iterations} pass(es) ·{" "}
                {payload.autoSizerSummary.resizedEdges.length} edge(s) resized
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Tier 3 Real-Time Spatial Red-Flag Audit */}
      <SpatialRedFlagsPanel
        spatialViolations={
          props.lastResult !== undefined ? props.lastResult?.payload?.spatialViolations : undefined
        }
      />

      {/* Tier 3 NFPA 13 Sprinkler Recommender Matrix */}
      <SprinklerRecommenderCard lastResult={lastResult} projectInput={projectInput} />

      {/* Tier 3 2.5D Equipment Nodes & Reducer Callouts Sync Strip */}
      {showTier3EquipmentSync ? (
        <section
          data-testid="tier3-equipment-sync"
          aria-label="2.5D Canvas Equipment and Reducer Sync"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: "10px",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a", marginBottom: "10px" }}>
            2.5D Spatial Equipment, Vertical Transitions &amp; Reducers
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "10px",
              fontSize: "12px",
            }}
          >
            {eqSummary && eqSummary.pumpRoomNodeIds.length > 0 ? (
              <div>
                <div style={{ color: "#64748b", fontWeight: 600 }}>Pump Room Nodes</div>
                <div style={{ color: "#0f172a", fontWeight: 700 }}>
                  {eqSummary.pumpRoomNodeIds.join(", ")}
                </div>
              </div>
            ) : null}
            {eqSummary && eqSummary.cisternNodeIds.length > 0 ? (
              <div>
                <div style={{ color: "#64748b", fontWeight: 600 }}>Cistern Nodes</div>
                <div style={{ color: "#0f172a", fontWeight: 700 }}>{eqSummary.cisternNodeIds.join(", ")}</div>
              </div>
            ) : null}
            {eqSummary && eqSummary.standpipeOutletIds.length > 0 ? (
              <div>
                <div style={{ color: "#64748b", fontWeight: 600 }}>Standpipe Outlets</div>
                <div style={{ color: "#0f172a", fontWeight: 700 }}>
                  {eqSummary.standpipeOutletIds.join(", ")}
                </div>
              </div>
            ) : null}
            {eqSummary && eqSummary.riserDropEdges.length > 0 ? (
              <div>
                <div style={{ color: "#64748b", fontWeight: 600 }}>Vertical Risers / Drops</div>
                <div style={{ color: "#0f172a", fontWeight: 700 }}>
                  {eqSummary.riserDropEdges.length} transition(s)
                </div>
              </div>
            ) : null}
          </div>
          {reducerCallouts.length > 0 ? (
            <div
              style={{ display: "flex", flexWrap: "wrap", gap: "6px", marginTop: "8px", fontSize: "12px" }}
            >
              {reducerCallouts.map((rc, idx) => (
                <span
                  key={`${rc.nodeId}-${rc.fromEdgeId}-${idx}`}
                  style={{
                    backgroundColor: "#fef3c7",
                    border: "1px solid #f59e0b",
                    color: "#92400e",
                    borderRadius: "6px",
                    padding: "2px 8px",
                    fontWeight: 600,
                  }}
                >
                  {rc.nodeId}: {rc.label} ({rc.kind})
                </span>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Explicit Assumptions, Heuristics & Overrides Disclosure Strip */}
      {lastResult?.payload &&
      (lastResult.payload.griddedSolverSummary ||
        lastResult.payload.storageDemand ||
        lastResult.payload.multiPumpSummary ||
        lastResult.payload.driverSizing ||
        lastResult.payload.churnReliefSummary ||
        (lastResult.payload.prvZoneSchedule && lastResult.payload.prvZoneSchedule.length > 0)) ? (
        <section
          data-testid="tier4-verdict-summary"
          aria-label="Tier 4 Gridded Solver, Storage, Multi-Pump and PRV Verdicts"
          style={{
            backgroundColor: "#ffffff",
            border: "1px solid #bae6fd",
            borderRadius: "10px",
            padding: "14px 16px",
          }}
        >
          <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a", marginBottom: "8px" }}>
            Tier 4 Advanced System Verdicts
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", fontSize: "12px", color: "#0f172a" }}>
            {lastResult.payload.griddedSolverSummary ? (
              <div
                data-testid="verdict-chip-gridded"
                style={{
                  border: "1px solid #7dd3fc",
                  backgroundColor: "#f0f9ff",
                  borderRadius: "8px",
                  padding: "6px 10px",
                }}
              >
                <strong>Gridded Matrix:</strong>{" "}
                {lastResult.payload.griddedSolverSummary.converged ? "CONVERGED" : "UNCONVERGED"} (
                {lastResult.payload.griddedSolverSummary.iterations} iter,{" "}
                {lastResult.payload.griddedSolverSummary.loopCount} loops, Peaking{" "}
                {lastResult.payload.griddedSolverSummary.peakingVerified ? "Verified" : "Pending"})
              </div>
            ) : null}

            {lastResult.payload.storageDemand ? (
              <div
                data-testid="verdict-chip-storage"
                style={{
                  border: "1px solid #6ee7b7",
                  backgroundColor: "#ecfdf5",
                  borderRadius: "8px",
                  padding: "6px 10px",
                }}
              >
                <strong>Storage ({lastResult.payload.storageDemand.protectionMode}):</strong>{" "}
                {lastResult.payload.storageDemand.operatingHeadsN} heads @{" "}
                {formatPressure(lastResult.payload.storageDemand.minOperatingPressurePsi, displayUnitSystem)}{" "}
                (Hose {formatFlow(lastResult.payload.storageDemand.hoseAllowanceGpm, displayUnitSystem)})
              </div>
            ) : null}

            {lastResult.payload.multiPumpSummary ? (
              <div
                data-testid="verdict-chip-multipump"
                style={{
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#f8fafc",
                  borderRadius: "8px",
                  padding: "6px 10px",
                }}
              >
                <strong>Parallel Pumps:</strong> {lastResult.payload.multiPumpSummary.dutyPumpCount} duty +{" "}
                {lastResult.payload.multiPumpSummary.standbyPumpCount} standby @{" "}
                {formatFlow(lastResult.payload.multiPumpSummary.perPumpRatedFlowGpm, displayUnitSystem)} each
              </div>
            ) : null}

            {lastResult.payload.driverSizing ? (
              <div
                data-testid="verdict-chip-driver"
                style={{
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#f8fafc",
                  borderRadius: "8px",
                  padding: "6px 10px",
                }}
              >
                <strong>Driver ({lastResult.payload.driverSizing.driverType}):</strong>{" "}
                {lastResult.payload.driverSizing.brakeHorsepowerPerPump.toFixed(1)} BHP/pump
              </div>
            ) : null}

            {lastResult.payload.churnReliefSummary ? (
              <div
                data-testid="verdict-chip-churn"
                style={{
                  border: "1px solid #fde68a",
                  backgroundColor: "#fffbeb",
                  borderRadius: "8px",
                  padding: "6px 10px",
                }}
              >
                <strong>Churn Relief:</strong>{" "}
                {lastResult.payload.churnReliefSummary.reliefValveRequired
                  ? `Main ${formatPipeNominal(
                      lastResult.payload.churnReliefSummary.reliefValveNominalIn ?? "2",
                      displayUnitSystem,
                    )} + `
                  : ""}
                {formatFlow(
                  lastResult.payload.churnReliefSummary.thermalCirculationReliefGpm,
                  displayUnitSystem,
                )}{" "}
                circ
              </div>
            ) : null}

            {lastResult.payload.prvZoneSchedule && lastResult.payload.prvZoneSchedule.length > 0 ? (
              <div
                data-testid="verdict-chip-prv"
                style={{
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#f8fafc",
                  borderRadius: "8px",
                  padding: "6px 10px",
                }}
              >
                <strong>High-Rise PRV Zones:</strong> {lastResult.payload.prvZoneSchedule.length} zone(s)
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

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
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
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
                    borderRadius: "10px",
                    padding: "8px 12px",
                    fontSize: "12px",
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "6px 10px",
                    lineHeight: 1.35,
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: "6px",
                      minWidth: 0,
                      flex: "1 1 200px",
                    }}
                  >
                    <span
                      style={{
                        fontWeight: 700,
                        fontSize: "10px",
                        backgroundColor: palette.tagBg,
                        padding: "2px 6px",
                        borderRadius: "6px",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                      }}
                    >
                      {KIND_TAG[item.kind]}
                    </span>
                    <span style={{ fontWeight: 600 }}>{item.label}:</span>
                  </div>
                  <div
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "8px",
                      flexShrink: 0,
                      marginLeft: "auto",
                    }}
                  >
                    <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{formattedValue}</span>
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
                          borderRadius: "8px",
                          padding: "2px 8px",
                          fontSize: "11px",
                          fontWeight: 700,
                          whiteSpace: "nowrap",
                          cursor: "pointer",
                        }}
                      >
                        <RotateCcw size={11} aria-hidden="true" />
                        Reset
                      </button>
                    ) : null}
                  </div>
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
