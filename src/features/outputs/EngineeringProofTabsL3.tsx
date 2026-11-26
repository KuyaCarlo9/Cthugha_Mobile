import { ChevronDown, ChevronUp } from "lucide-react";
import { useState } from "react";
import { ftToM } from "../../engine/units";
import {
  downloadBoqCsvFile,
  downloadBoqSpreadsheetFile,
  downloadHangerSeismicJsonFile,
} from "../../export/boqExporter";
import type { AFSSResult } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";

const LB_TO_KG = 0.45359237;
const FT_TO_M = 0.3048;

function lbToKg(lb: number): number {
  return lb * LB_TO_KG;
}

function kgPerMFromLbPerFt(lbPerFt: number): number {
  return (lbPerFt * LB_TO_KG) / FT_TO_M;
}
import {
  type DisplayUnitSystem,
  type InputReadiness,
  formatDiameter,
  formatFlow,
  formatFrictionGradient,
  formatKFactor,
  formatLength,
  formatPipeNominal,
  formatPressure,
  formatVelocity,
} from "./formatters";

export interface EngineeringProofTabsL3Props {
  inputReadiness?: InputReadiness;
  lastResult?: AFSSResult | null;
  displayUnitSystem?: DisplayUnitSystem;
  includeVelocityPressure?: boolean;
}

type ProofTabId = "hydraulic-table" | "pipe-schedule" | "boq-hangers" | "code-citations";

const TH_STYLE: React.CSSProperties = {
  textAlign: "left",
  padding: "8px 10px",
  borderBottom: "2px solid #cbd5e1",
  backgroundColor: "#f8fafc",
  fontSize: "11px",
  fontWeight: 700,
  color: "#334155",
  whiteSpace: "nowrap",
};

const TD_STYLE: React.CSSProperties = {
  padding: "7px 10px",
  borderBottom: "1px solid #e2e8f0",
  fontSize: "12px",
  color: "#0f172a",
  whiteSpace: "nowrap",
};

export function EngineeringProofTabsL3(props: EngineeringProofTabsL3Props) {
  const [isProofOpen, setIsProofOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<ProofTabId>("hydraulic-table");

  const storeInputReadiness = useAFSSStore((s) => s.inputReadiness);
  const storeProjectInput = useAFSSStore((s) => s.projectInput);
  const storeLastResult = useAFSSStore((s) => s.lastResult);
  const storeDisplayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const storeIncludeVelocityPressure = useAFSSStore((s) => s.projectInput.includeVelocityPressure);

  const inputReadiness = props.inputReadiness ?? storeInputReadiness;
  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;
  const displayUnitSystem = props.displayUnitSystem ?? storeDisplayUnitSystem;
  const includeVelocityPressure = props.includeVelocityPressure ?? storeIncludeVelocityPressure;

  const handleTabClick = (tab: ProofTabId) => {
    if (!isProofOpen) {
      setActiveTab(tab);
      setIsProofOpen(true);
    } else if (activeTab === tab) {
      setIsProofOpen(false);
    } else {
      setActiveTab(tab);
    }
  };

  const payload =
    inputReadiness === "READY" && lastResult && lastResult.status !== "BLOCK" ? lastResult.payload : null;

  const unitFlowHdr = displayUnitSystem === "SI" ? "L/min" : "GPM";
  const unitLenHdr = displayUnitSystem === "SI" ? "m" : "ft";
  const unitPressHdr = displayUnitSystem === "SI" ? "bar" : "PSI";
  const unitGradHdr = displayUnitSystem === "SI" ? "bar/m" : "psi/ft";
  const unitVelHdr = displayUnitSystem === "SI" ? "m/s" : "ft/s";
  const unitDiaHdr = displayUnitSystem === "SI" ? "mm" : "in";

  const tabButtonStyle = (tab: ProofTabId): React.CSSProperties => {
    const selected = isProofOpen && activeTab === tab;
    return {
      display: "inline-flex",
      alignItems: "center",
      gap: "6px",
      padding: "8px 14px",
      borderRadius: "8px",
      border: selected ? "1px solid #0284c7" : "1px solid #cbd5e1",
      backgroundColor: selected ? "#e0f2fe" : "#ffffff",
      color: selected ? "#0369a1" : "#334155",
      fontSize: "13px",
      fontWeight: 600,
      cursor: "pointer",
    };
  };

  return (
    <section
      data-testid="engineering-proof-tabs"
      aria-label="Engineering Proof Tables and Code Citations"
      style={{
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
        padding: "14px 16px",
      }}
    >
      <div
        role="tablist"
        aria-label="Engineering Proof Views"
        style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}
      >
        <button
          type="button"
          role="tab"
          data-testid="tab-btn-hydraulic-table"
          aria-selected={isProofOpen && activeTab === "hydraulic-table"}
          aria-expanded={isProofOpen && activeTab === "hydraulic-table"}
          onClick={() => handleTabClick("hydraulic-table")}
          style={tabButtonStyle("hydraulic-table")}
        >
          NFPA 13 Node-by-Node Hydraulic Table
          {isProofOpen && activeTab === "hydraulic-table" ? (
            <ChevronUp size={15} aria-hidden="true" />
          ) : (
            <ChevronDown size={15} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          data-testid="tab-btn-pipe-schedule"
          aria-selected={isProofOpen && activeTab === "pipe-schedule"}
          aria-expanded={isProofOpen && activeTab === "pipe-schedule"}
          onClick={() => handleTabClick("pipe-schedule")}
          style={tabButtonStyle("pipe-schedule")}
        >
          Pipe Sizing Schedule & Velocity Audit
          {isProofOpen && activeTab === "pipe-schedule" ? (
            <ChevronUp size={15} aria-hidden="true" />
          ) : (
            <ChevronDown size={15} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          data-testid="tab-btn-boq-hangers"
          aria-selected={isProofOpen && activeTab === "boq-hangers"}
          aria-expanded={isProofOpen && activeTab === "boq-hangers"}
          onClick={() => handleTabClick("boq-hangers")}
          style={tabButtonStyle("boq-hangers")}
        >
          BOQ, Hangers &amp; Seismic
          {isProofOpen && activeTab === "boq-hangers" ? (
            <ChevronUp size={15} aria-hidden="true" />
          ) : (
            <ChevronDown size={15} aria-hidden="true" />
          )}
        </button>

        <button
          type="button"
          role="tab"
          data-testid="tab-btn-code-citations"
          aria-selected={isProofOpen && activeTab === "code-citations"}
          aria-expanded={isProofOpen && activeTab === "code-citations"}
          onClick={() => handleTabClick("code-citations")}
          style={tabButtonStyle("code-citations")}
        >
          Authoritative Code Citations & Audit Trail
          {isProofOpen && activeTab === "code-citations" ? (
            <ChevronUp size={15} aria-hidden="true" />
          ) : (
            <ChevronDown size={15} aria-hidden="true" />
          )}
        </button>
      </div>

      {isProofOpen ? (
        <div role="tabpanel" style={{ marginTop: "14px" }}>
          {activeTab === "hydraulic-table" ? (
            <div data-testid="tab-hydraulic-table" style={{ overflowX: "auto" }}>
              {payload && payload.hydraulicSteps.length > 0 ? (
                <>
                  {includeVelocityPressure ? (
                    <div
                      data-testid="pv-active-indicator"
                      style={{
                        marginBottom: "8px",
                        padding: "6px 10px",
                        borderRadius: "6px",
                        backgroundColor: "#eff6ff",
                        border: "1px solid #bfdbfe",
                        color: "#1e40af",
                        fontSize: "12px",
                        fontWeight: 600,
                      }}
                    >
                      Velocity Pressure Pᵥ Active (NFPA 13 §28.2.3): Normal Pressure Pₙ = Pₜ − Pᵥ highlighted
                      for comparison against Total Pressure Pₜ.
                    </div>
                  ) : null}
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        <th style={TH_STYLE}>Step / Segment ID</th>
                        <th style={TH_STYLE}>Upstream → Downstream</th>
                        <th style={TH_STYLE}>Elev z₁ → z₂ ({unitLenHdr})</th>
                        <th style={TH_STYLE}>Head/Branch K</th>
                        <th style={TH_STYLE}>Flow Added q ({unitFlowHdr})</th>
                        <th style={TH_STYLE}>Cum. Flow Q ({unitFlowHdr})</th>
                        <th style={TH_STYLE}>Nom. Size & ID ({unitDiaHdr})</th>
                        <th style={TH_STYLE}>C-Factor</th>
                        <th style={TH_STYLE}>Length L ({unitLenHdr})</th>
                        <th style={TH_STYLE}>Fitting Equiv. Le ({unitLenHdr})</th>
                        <th style={TH_STYLE}>Total Lt = L + Le ({unitLenHdr})</th>
                        <th style={TH_STYLE}>Loss/Unit p ({unitGradHdr})</th>
                        <th style={TH_STYLE}>Seg. Loss Pf ({unitPressHdr})</th>
                        <th style={TH_STYLE}>Valve ΔP ({unitPressHdr})</th>
                        <th style={TH_STYLE}>Elev. Head Pe ({unitPressHdr})</th>
                        <th style={TH_STYLE}>Velocity V ({unitVelHdr})</th>
                        <th style={TH_STYLE}>Vel. Press. Pv ({unitPressHdr})</th>
                        <th
                          style={
                            includeVelocityPressure
                              ? { ...TH_STYLE, backgroundColor: "#dbeafe", color: "#1e3a8a" }
                              : TH_STYLE
                          }
                        >
                          Normal Press. Pn ({unitPressHdr})
                        </th>
                        <th style={TH_STYLE}>Node Pressure Pt ({unitPressHdr})</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payload.hydraulicSteps.map((row) => {
                        const isPnLowerThanPt =
                          includeVelocityPressure &&
                          row.upstreamNormalPressurePsi < row.upstreamTotalPressurePsi - 1e-6;
                        return (
                          <tr key={row.stepIndex}>
                            <td style={TD_STYLE}>
                              #{row.stepIndex} · {row.edgeId} ({row.group})
                            </td>
                            <td style={TD_STYLE}>
                              {row.fromNodeId} → {row.toNodeId}
                            </td>
                            <td style={TD_STYLE}>
                              {formatLength(row.elevFromFt, displayUnitSystem)} →{" "}
                              {formatLength(row.elevToFt, displayUnitSystem)}
                            </td>
                            <td style={TD_STYLE}>
                              {row.headOrBranchKFactor !== null
                                ? formatKFactor(row.headOrBranchKFactor, displayUnitSystem)
                                : "—"}
                            </td>
                            <td style={TD_STYLE}>{formatFlow(row.flowAddedGpm, displayUnitSystem)}</td>
                            <td style={TD_STYLE}>{formatFlow(row.cumulativeFlowGpm, displayUnitSystem)}</td>
                            <td style={TD_STYLE}>
                              {formatPipeNominal(row.nominalIn, displayUnitSystem)} ·{" "}
                              {formatDiameter(row.actualIdIn, displayUnitSystem)}
                            </td>
                            <td style={TD_STYLE}>{row.cFactor}</td>
                            <td style={TD_STYLE}>{formatLength(row.straightLengthFt, displayUnitSystem)}</td>
                            <td style={TD_STYLE}>
                              {formatLength(row.fittingEquivLengthFt, displayUnitSystem)} (
                              {row.fittingLengthSource})
                            </td>
                            <td style={TD_STYLE}>{formatLength(row.totalLengthFt, displayUnitSystem)}</td>
                            <td style={TD_STYLE}>
                              {formatFrictionGradient(row.frictionLossPerFtPsi, displayUnitSystem)}
                            </td>
                            <td style={TD_STYLE}>
                              {formatPressure(row.segmentFrictionLossPsi, displayUnitSystem)}
                            </td>
                            <td style={TD_STYLE}>
                              {row.valveLossPsi !== undefined && row.valveLossPsi > 0
                                ? `${formatPressure(row.valveLossPsi, displayUnitSystem)}${row.valveCurveId ? ` (${row.valveCurveId})` : ""}`
                                : "—"}
                            </td>
                            <td style={TD_STYLE}>
                              {formatPressure(row.elevationLossPsi, displayUnitSystem)}
                            </td>
                            <td
                              style={{
                                ...TD_STYLE,
                                color:
                                  row.velocityStatus === "WARN_32"
                                    ? "#b91c1c"
                                    : row.velocityStatus === "WARN_20"
                                      ? "#b45309"
                                      : "#15803d",
                                fontWeight: row.velocityStatus === "OK" ? 500 : 700,
                              }}
                            >
                              {formatVelocity(row.velocityFtPerSec, displayUnitSystem)} ({row.velocityStatus})
                            </td>
                            <td style={TD_STYLE}>
                              {formatPressure(row.velocityPressurePsi, displayUnitSystem)}
                            </td>
                            <td
                              style={
                                includeVelocityPressure
                                  ? {
                                      ...TD_STYLE,
                                      backgroundColor: "#eff6ff",
                                      color: "#1d4ed8",
                                      fontWeight: 700,
                                    }
                                  : TD_STYLE
                              }
                            >
                              {formatPressure(row.upstreamNormalPressurePsi, displayUnitSystem)}
                              {isPnLowerThanPt ? " (Pn < Pt)" : ""}
                            </td>
                            <td
                              style={
                                includeVelocityPressure
                                  ? { ...TD_STYLE, backgroundColor: "#f8fafc" }
                                  : TD_STYLE
                              }
                            >
                              {formatPressure(row.upstreamTotalPressurePsi, displayUnitSystem)} →{" "}
                              <strong>
                                {formatPressure(row.downstreamTotalPressurePsi, displayUnitSystem)}
                              </strong>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </>
              ) : (
                <div style={{ fontSize: "13px", color: "#64748b", padding: "10px 0" }}>
                  No hydraulic calculation steps available in the current state.
                </div>
              )}
            </div>
          ) : null}

          {activeTab === "pipe-schedule" ? (
            <div data-testid="tab-pipe-schedule" style={{ overflowX: "auto" }}>
              {payload && payload.pipeSchedule.length > 0 ? (
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={TH_STYLE}>Group</th>
                      <th style={TH_STYLE}>Segment</th>
                      <th style={TH_STYLE}>Recommended Nominal</th>
                      <th style={TH_STYLE}>Actual Nominal</th>
                      <th style={TH_STYLE}>Design Flow ({unitFlowHdr})</th>
                      <th style={TH_STYLE}>Velocity ({unitVelHdr})</th>
                      <th style={TH_STYLE}>Limit ({unitVelHdr})</th>
                      <th style={TH_STYLE}>Audit Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {payload.pipeSchedule.map((row) => (
                      <tr key={`${row.group}-${row.segmentLabel}`}>
                        <td style={TD_STYLE}>{row.group}</td>
                        <td style={TD_STYLE}>{row.segmentLabel}</td>
                        <td style={TD_STYLE}>
                          {formatPipeNominal(row.recommendedNominalIn, displayUnitSystem)}
                        </td>
                        <td style={TD_STYLE}>
                          {formatPipeNominal(row.actualNominalIn, displayUnitSystem)}
                          {row.isOverridden ? " [USER OVERRIDE]" : ""}
                        </td>
                        <td style={TD_STYLE}>{formatFlow(row.designFlowGpm, displayUnitSystem)}</td>
                        <td style={TD_STYLE}>{formatVelocity(row.velocityFtPerSec, displayUnitSystem)}</td>
                        <td style={TD_STYLE}>{formatVelocity(row.limitFtPerSec, displayUnitSystem)}</td>
                        <td
                          style={{
                            ...TD_STYLE,
                            fontWeight: 700,
                            color:
                              row.status === "OK"
                                ? "#15803d"
                                : row.status === "WARN_32"
                                  ? "#b91c1c"
                                  : "#b45309",
                          }}
                        >
                          {row.status}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ fontSize: "13px", color: "#64748b", padding: "10px 0" }}>
                  No pipe schedule available in the current state.
                </div>
              )}

              {payload?.autoSizerSummary?.enabled ? (
                <div
                  data-testid="auto-sizer-summary"
                  style={{
                    marginTop: "12px",
                    padding: "10px 12px",
                    borderRadius: "8px",
                    border: "1px solid #bfdbfe",
                    backgroundColor: "#eff6ff",
                    fontSize: "12px",
                    color: "#1e3a8a",
                  }}
                >
                  <div style={{ fontWeight: 700, marginBottom: "6px" }}>
                    Iterative Pipe Auto-Sizer Summary:{" "}
                    {payload.autoSizerSummary.converged ? "Converged" : "Max Iterations Reached"} (
                    {payload.autoSizerSummary.iterations} pass
                    {payload.autoSizerSummary.iterations === 1 ? "" : "es"},{" "}
                    {payload.autoSizerSummary.resizedEdges.length} resized edge
                    {payload.autoSizerSummary.resizedEdges.length === 1 ? "" : "s"})
                  </div>
                  {payload.autoSizerSummary.resizedEdges.length > 0 ? (
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
                      {payload.autoSizerSummary.resizedEdges.map((edge) => (
                        <div
                          key={edge.edgeId}
                          style={{
                            backgroundColor: "#ffffff",
                            border: "1px solid #93c5fd",
                            borderRadius: "6px",
                            padding: "4px 8px",
                            color: "#0f172a",
                          }}
                        >
                          <strong>{edge.edgeId}</strong> ({edge.group}):{" "}
                          {formatPipeNominal(edge.fromNominalIn, displayUnitSystem)} →{" "}
                          <strong>{formatPipeNominal(edge.toNominalIn, displayUnitSystem)}</strong> @{" "}
                          {formatVelocity(edge.velocityFtPerSec, displayUnitSystem)}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div>All unlocked segments already met velocity thresholds on pass 0.</div>
                  )}
                </div>
              ) : null}
            </div>
          ) : null}

          {activeTab === "boq-hangers" ? (
            <div
              data-testid="tab-boq-hangers"
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
            >
              {payload?.boqSummary && payload.hangerSeismicSchedule && lastResult ? (
                <>
                  <div
                    style={{
                      display: "flex",
                      flexWrap: "wrap",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: "8px",
                    }}
                  >
                    <div style={{ fontSize: "12px", color: "#0f172a" }}>
                      <strong>Heads:</strong> {payload.boqSummary.totalSprinklerHeads} |{" "}
                      <strong>Pipe:</strong>{" "}
                      {formatLength(payload.boqSummary.totalPipeLengthFt, displayUnitSystem)} |{" "}
                      <strong>Cost Index:</strong> {payload.boqSummary.totalEstimatedCostIndex.toFixed(1)} |{" "}
                      <strong>Hangers:</strong> {payload.hangerSeismicSchedule.totalHangers} |{" "}
                      <strong>Seismic Fpw:</strong>{" "}
                      {displayUnitSystem === "SI"
                        ? `${lbToKg(payload.hangerSeismicSchedule.totalSeismicLateralLoadLb).toFixed(1)} kg`
                        : `${payload.hangerSeismicSchedule.totalSeismicLateralLoadLb.toFixed(1)} lb`}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                      <button
                        type="button"
                        data-testid="btn-export-boq-csv"
                        onClick={() => downloadBoqCsvFile(storeProjectInput, lastResult)}
                        style={{
                          padding: "5px 10px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "6px",
                          border: "1px solid #0369a1",
                          backgroundColor: "#0369a1",
                          color: "#ffffff",
                          cursor: "pointer",
                        }}
                      >
                        Export BOQ CSV
                      </button>
                      <button
                        type="button"
                        data-testid="btn-export-boq-xls"
                        onClick={() => downloadBoqSpreadsheetFile(storeProjectInput, lastResult)}
                        style={{
                          padding: "5px 10px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "6px",
                          border: "1px solid #047857",
                          backgroundColor: "#047857",
                          color: "#ffffff",
                          cursor: "pointer",
                        }}
                      >
                        Export Excel XML (.xls)
                      </button>
                      <button
                        type="button"
                        data-testid="btn-export-hangers-json"
                        onClick={() => downloadHangerSeismicJsonFile(storeProjectInput, lastResult)}
                        style={{
                          padding: "5px 10px",
                          fontSize: "12px",
                          fontWeight: 600,
                          borderRadius: "6px",
                          border: "1px solid #334155",
                          backgroundColor: "#ffffff",
                          color: "#0f172a",
                          cursor: "pointer",
                        }}
                      >
                        Hangers &amp; Seismic JSON
                      </button>
                    </div>
                  </div>

                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>
                          <th style={TH_STYLE}>Nominal</th>
                          <th style={TH_STYLE}>Material</th>
                          <th style={TH_STYLE}>Length ({unitLenHdr})</th>
                          <th style={TH_STYLE}>Max Spacing ({unitLenHdr})</th>
                          <th style={TH_STYLE}>Hangers</th>
                          <th style={TH_STYLE}>
                            Filled Wt ({displayUnitSystem === "SI" ? "kg/m" : "lb/ft"})
                          </th>
                          <th style={TH_STYLE}>Seismic Fpw ({displayUnitSystem === "SI" ? "kg" : "lb"})</th>
                        </tr>
                      </thead>
                      <tbody>
                        {payload.hangerSeismicSchedule.lines.map((line) => (
                          <tr key={`${line.materialId}-${line.nominalIn}`}>
                            <td style={TD_STYLE}>{formatPipeNominal(line.nominalIn, displayUnitSystem)}</td>
                            <td style={TD_STYLE}>{line.materialId}</td>
                            <td style={TD_STYLE}>
                              {(displayUnitSystem === "SI"
                                ? ftToM(line.totalLengthFt)
                                : line.totalLengthFt
                              ).toFixed(2)}
                            </td>
                            <td style={TD_STYLE}>
                              {(displayUnitSystem === "SI"
                                ? ftToM(line.maxHangerSpacingFt)
                                : line.maxHangerSpacingFt
                              ).toFixed(2)}
                            </td>
                            <td style={TD_STYLE}>{line.hangerCount}</td>
                            <td style={TD_STYLE}>
                              {(displayUnitSystem === "SI"
                                ? kgPerMFromLbPerFt(line.waterFilledWeightLbPerFt)
                                : line.waterFilledWeightLbPerFt
                              ).toFixed(2)}
                            </td>
                            <td style={TD_STYLE}>
                              {(displayUnitSystem === "SI"
                                ? lbToKg(line.seismicLateralLoadLb)
                                : line.seismicLateralLoadLb
                              ).toFixed(1)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: "13px", color: "#64748b" }}>
                  No BOQ &amp; Hanger Schedule available yet.
                </div>
              )}
            </div>
          ) : null}

          {activeTab === "code-citations" ? (
            <div
              data-testid="tab-code-citations"
              style={{ display: "flex", flexDirection: "column", gap: "12px" }}
            >
              {lastResult ? (
                <>
                  <div
                    style={{
                      padding: "10px 12px",
                      backgroundColor: "#f8fafc",
                      border: "1px solid #cbd5e1",
                      borderRadius: "8px",
                      fontSize: "12px",
                      color: "#334155",
                      display: "flex",
                      flexWrap: "wrap",
                      gap: "16px",
                    }}
                  >
                    <div>
                      <strong>Notice:</strong> {lastResult.positioningBanner}
                    </div>
                    <div>
                      <strong>engineVersion:</strong> <code>{lastResult.engineVersion}</code>
                    </div>
                    <div>
                      <strong>standardsEditionHash:</strong> <code>{lastResult.standardsEditionHash}</code>
                    </div>
                    <div>
                      <strong>inputHash:</strong> <code>{lastResult.inputHash}</code>
                    </div>
                  </div>

                  <div style={{ overflowX: "auto" }}>
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>
                          <th style={TH_STYLE}>Standard / Edition</th>
                          <th style={TH_STYLE}>Clause / Table</th>
                          <th style={TH_STYLE}>Engineering Rule</th>
                          <th style={TH_STYLE}>Verification</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lastResult.citationsUsed.map((c, idx) => (
                          <tr key={`${c.standard}-${c.clause}-${idx}`}>
                            <td style={TD_STYLE}>{c.standard}</td>
                            <td style={TD_STYLE}>{c.clause}</td>
                            <td style={{ ...TD_STYLE, whiteSpace: "normal", minWidth: "260px" }}>
                              {c.description}
                            </td>
                            <td style={TD_STYLE}>
                              <span
                                style={{
                                  fontWeight: 700,
                                  color: c.verified ? "#15803d" : "#b45309",
                                }}
                              >
                                {c.verified ? "Verified" : "Pending Hardcopy Verification"}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : (
                <div style={{ fontSize: "13px", color: "#64748b" }}>No audit trail available yet.</div>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
