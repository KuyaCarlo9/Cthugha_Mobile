import { AlertTriangle, ChevronDown, ChevronUp, Info, ShieldAlert } from "lucide-react";
import { useState } from "react";
import type { AFSSResult, GuardrailFlag, ProjectInput } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { evaluateInstalledSpatialViolations } from "../canvas/sprinklerCoverage";
import { type DisplayUnitSystem, type InputReadiness, formatDensity, formatFlow } from "./formatters";

export interface GuardrailBannerProps {
  inputReadiness?: InputReadiness;
  missingFields?: string[];
  lastResult?: AFSSResult | null;
  compact?: boolean;
}

const MISSING_FIELD_LABELS: Record<string, string> = {
  ceilingHeightFt: "Ceiling Height (required for Quick-Response area reduction)",
  municipalStaticPressure: "Municipal Static Pressure (Ps)",
  municipalResidualPressure: "Municipal Residual Pressure (Pr)",
  municipalTestFlow: "Municipal Hydrant Test Flow (Qf)",
  staticPressurePsi: "Municipal Static Pressure (Ps)",
  residualPressurePsi: "Municipal Residual Pressure (Pr)",
  testFlowGpm: "Municipal Hydrant Test Flow (Qf)",
};

function formatMissingField(field: string): string {
  return MISSING_FIELD_LABELS[field] ?? field;
}

function formatFlagMessage(
  flag: GuardrailFlag,
  projectInput: ProjectInput,
  unitSystem: DisplayUnitSystem,
): string {
  if (flag.code !== "WARN_MANUAL_CODE_OVERRIDE_ACTIVE") {
    return flag.message;
  }
  const parts: string[] = [];
  if (projectInput.designDensityGpmPerFt2Override !== undefined) {
    parts.push(`Design Density (${formatDensity(projectInput.designDensityGpmPerFt2Override, unitSystem)})`);
  }
  if (projectInput.baseDesignAreaFt2Override !== undefined) {
    const areaTxt =
      unitSystem === "SI"
        ? `${(projectInput.baseDesignAreaFt2Override * 0.09290304).toFixed(1)} m²`
        : `${projectInput.baseDesignAreaFt2Override.toFixed(0)} ft²`;
    parts.push(`Base Design Area (${areaTxt})`);
  }
  if (projectInput.totalHoseAllowanceGpmOverride !== undefined) {
    parts.push(
      `Total Hose Allowance (${formatFlow(projectInput.totalHoseAllowanceGpmOverride, unitSystem)})`,
    );
  }
  if (projectInput.durationMinutesOverride !== undefined) {
    parts.push(`Water Supply Duration (${projectInput.durationMinutesOverride.toFixed(0)} min)`);
  }
  if (projectInput.cFactorOverride !== undefined) {
    parts.push(`Hazen-Williams C-Factor (C=${projectInput.cFactorOverride})`);
  }
  if (parts.length === 0) {
    return flag.message;
  }
  return `Custom user overrides applied to: ${parts.join(", ")}. Calculation deviates from standard NFPA 13 table defaults.`;
}

function FlagList({
  flags,
  accentColor,
  projectInput,
  unitSystem,
}: {
  flags: GuardrailFlag[];
  accentColor: string;
  projectInput: ProjectInput;
  unitSystem: DisplayUnitSystem;
}) {
  return (
    <ul
      style={{
        margin: "8px 0 0 0",
        paddingLeft: "18px",
        display: "flex",
        flexDirection: "column",
        gap: "8px",
      }}
    >
      {flags.map((flag) => (
        <li key={flag.code} style={{ lineHeight: 1.4 }}>
          <div style={{ fontWeight: 700, color: accentColor }}>
            {flag.title}{" "}
            <span style={{ fontWeight: 500, fontSize: "12px", opacity: 0.85 }}>({flag.code})</span>
          </div>
          <div style={{ fontSize: "13px", marginTop: "2px" }}>
            {formatFlagMessage(flag, projectInput, unitSystem)}
          </div>
          <div style={{ fontSize: "12px", marginTop: "3px", opacity: 0.9 }}>
            <strong>Citation:</strong> {flag.citation} · <strong>Remediation:</strong> {flag.remediation}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function GuardrailBanner(props: GuardrailBannerProps) {
  const [isCompactExpanded, setIsCompactExpanded] = useState(false);

  const storeInputReadiness = useAFSSStore((s) => s.inputReadiness);
  const storeMissingFields = useAFSSStore((s) => s.missingFields);
  const storeLastResult = useAFSSStore((s) => s.lastResult);
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);
  const setLayout = useAFSSStore((s) => s.setLayout);
  const openIn25DCanvas = useAFSSStore((s) => s.openIn25DCanvas);
  const openCadModal = useAFSSStore((s) => s.openCadModal);
  const setMultiPumpConfig = useAFSSStore((s) => s.setMultiPumpConfig);
  const upsizeHighVelocityPipes = useAFSSStore((s) => s.upsizeHighVelocityPipes);

  const inputReadiness = props.inputReadiness ?? storeInputReadiness;
  const missingFields = props.missingFields ?? storeMissingFields;
  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;
  const compact = props.compact === true;

  if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
    const items = missingFields.map(formatMissingField);
    return (
      <div
        data-testid="guardrail-banner-awaiting"
        // biome-ignore lint/a11y/useSemanticElements: Spec requires <div data-testid="guardrail-banner-awaiting" role="status">
        role="status"
        aria-live="polite"
        style={{
          border: "1px solid #0284c7",
          backgroundColor: "#f0f9ff",
          color: "#0c4a6e",
          borderRadius: "8px",
          padding: compact ? "6px 10px" : "12px 16px",
          display: "flex",
          alignItems: "flex-start",
          gap: "10px",
        }}
      >
        <Info size={18} style={{ flexShrink: 0, marginTop: "1px", color: "#0369a1" }} aria-hidden="true" />
        <div>
          <div style={{ fontWeight: 700, fontSize: compact ? "12px" : "14px" }}>
            Awaiting Required Conditional Input — Calculations Paused
          </div>
          {!compact ? (
            <div style={{ fontSize: "13px", marginTop: "4px" }}>
              {items.length > 0
                ? `Enter the required highlighted field(s) to compute equipment sizing: ${items.join("; ")}.`
                : "Enter the required conditional input field(s) to resume hydraulic calculation."}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  if (!lastResult || lastResult.status === "OK") {
    return null;
  }

  if (lastResult.status === "BLOCK") {
    const blockFlags = lastResult.flags.filter((f) => f.severity === "BLOCK");
    if (compact) {
      return (
        <div
          data-testid="guardrail-banner-block"
          role="alert"
          aria-live="assertive"
          style={{
            border: "1px solid #b91c1c",
            backgroundColor: "#fef2f2",
            color: "#7f1d1d",
            borderRadius: "6px",
            padding: "4px 8px",
            fontSize: "11px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
            <span
              style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
            >
              {blockFlags.map((f) => `${f.title} (${f.code})`).join(" · ")}
            </span>
            <button
              type="button"
              data-testid="btn-mobile-expand-notice"
              aria-expanded={isCompactExpanded}
              onClick={() => setIsCompactExpanded((p) => !p)}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "3px",
                border: "1px solid #b91c1c",
                backgroundColor: "#ffffff",
                color: "#7f1d1d",
                borderRadius: "4px",
                padding: "1px 6px",
                fontSize: "10px",
                fontWeight: 700,
                flexShrink: 0,
                cursor: "pointer",
              }}
            >
              <span>{isCompactExpanded ? "Hide" : "Details"}</span>
              {isCompactExpanded ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
            </button>
          </div>
          {isCompactExpanded ? (
            <div style={{ maxHeight: "16vh", overflowY: "auto", marginTop: "4px" }}>
              <FlagList
                flags={blockFlags}
                accentColor="#7f1d1d"
                projectInput={projectInput}
                unitSystem={displayUnitSystem}
              />
            </div>
          ) : null}
        </div>
      );
    }

    return (
      <div
        data-testid="guardrail-banner-block"
        role="alert"
        aria-live="assertive"
        style={{
          border: "2px solid #b91c1c",
          backgroundColor: "#fef2f2",
          color: "#7f1d1d",
          borderRadius: "8px",
          padding: "14px 16px",
          display: "flex",
          alignItems: "flex-start",
          gap: "12px",
        }}
      >
        <ShieldAlert
          size={22}
          style={{ flexShrink: 0, marginTop: "2px", color: "#b91c1c" }}
          aria-hidden="true"
        />
        <div style={{ flex: 1 }}>
          <div style={{ fontWeight: 700, fontSize: "14px", letterSpacing: "0.01em" }}>
            HARD BOUNDARY BLOCK — Tier 1 Calculation Halted ({blockFlags.length}{" "}
            {blockFlags.length === 1 ? "issue" : "issues"})
          </div>
          <FlagList
            flags={blockFlags}
            accentColor="#7f1d1d"
            projectInput={projectInput}
            unitSystem={displayUnitSystem}
          />
          {blockFlags.some(
            (f) =>
              f.code === "BLOCK_GRAPH_NOT_A_TREE" || f.code === "BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP",
          ) ? (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: "8px",
                marginTop: "10px",
              }}
            >
              {blockFlags.some((f) => f.code === "BLOCK_GRAPH_NOT_A_TREE") ? (
                <button
                  type="button"
                  data-testid="btn-remediate-gridded"
                  onClick={() => setLayout("gridded")}
                  style={{
                    padding: "6px 10px",
                    fontSize: "12px",
                    fontWeight: 600,
                    borderRadius: "6px",
                    border: "1px solid #991b1b",
                    backgroundColor: "#ffffff",
                    color: "#7f1d1d",
                    cursor: "pointer",
                  }}
                >
                  Switch to Looped / Gridded Solver
                </button>
              ) : null}
              {blockFlags.some((f) => f.code === "BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP") ? (
                <>
                  <button
                    type="button"
                    data-testid="btn-remediate-isolate-remote"
                    onClick={() => {
                      openIn25DCanvas();
                      openCadModal("LAYOUT_25D");
                    }}
                    style={{
                      padding: "6px 10px",
                      fontSize: "12px",
                      fontWeight: 600,
                      borderRadius: "6px",
                      border: "1px solid #0f766e",
                      backgroundColor: "#f0fdfa",
                      color: "#115e59",
                      cursor: "pointer",
                    }}
                  >
                    Isolate Remote Area in 2.5D Canvas
                  </button>
                  <button
                    type="button"
                    data-testid="btn-remediate-multipump"
                    onClick={() => setMultiPumpConfig({ enabled: true })}
                    style={{
                      padding: "6px 10px",
                      fontSize: "12px",
                      fontWeight: 600,
                      borderRadius: "6px",
                      border: "1px solid #991b1b",
                      backgroundColor: "#ffffff",
                      color: "#7f1d1d",
                      cursor: "pointer",
                    }}
                  >
                    Enable Multi-Pump Staging
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  const rawWarnFlags = lastResult.flags.filter((f) => f.severity === "WARN");
  const hasStandbyHeads = Object.values(headCadMetaById).some((m) => m?.isStandbyHead === true);
  const warnFlags = rawWarnFlags.flatMap((f) => {
    if (f.code !== "WARN_SPATIAL_RED_FLAGS" || !hasStandbyHeads) {
      return [f];
    }
    const installed = evaluateInstalledSpatialViolations(
      projectInput,
      headCadMetaById,
      lastResult.payload?.spatialViolations ?? [],
    );
    if (installed.length === 0) {
      return [];
    }
    const ruleList = Array.from(new Set(installed.map((v) => v.ruleCode))).join(", ");
    return [
      {
        ...f,
        message: `${installed.length} spatial code violation(s) detected on the 2.5D layout (${ruleList}). See Spatial Red-Flag panel for per-element remediation.`,
      },
    ];
  });
  if (warnFlags.length === 0) {
    return null;
  }
  if (compact) {
    return (
      <div
        data-testid="guardrail-banner-warn"
        // biome-ignore lint/a11y/useSemanticElements: Spec requires <div data-testid="guardrail-banner-warn" role="status">
        role="status"
        aria-live="polite"
        style={{
          border: "1px solid #d97706",
          backgroundColor: "#fffbeb",
          color: "#78350f",
          borderRadius: "6px",
          padding: "4px 8px",
          fontSize: "11px",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}>
          <span
            style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          >
            {warnFlags.map((f) => `${f.title} (${f.code})`).join(" · ")}
          </span>
          <button
            type="button"
            data-testid="btn-mobile-expand-notice"
            aria-expanded={isCompactExpanded}
            onClick={() => setIsCompactExpanded((p) => !p)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "3px",
              border: "1px solid #d97706",
              backgroundColor: "#ffffff",
              color: "#78350f",
              borderRadius: "4px",
              padding: "1px 6px",
              fontSize: "10px",
              fontWeight: 700,
              flexShrink: 0,
              cursor: "pointer",
            }}
          >
            <span>{isCompactExpanded ? "Hide" : "Details"}</span>
            {isCompactExpanded ? <ChevronDown size={11} /> : <ChevronUp size={11} />}
          </button>
        </div>
        {isCompactExpanded ? (
          <div style={{ maxHeight: "16vh", overflowY: "auto", marginTop: "4px" }}>
            <FlagList
              flags={warnFlags}
              accentColor="#78350f"
              projectInput={projectInput}
              unitSystem={displayUnitSystem}
            />
          </div>
        ) : null}
      </div>
    );
  }

  const hasVelocityWarning =
    projectInput.network.kind === "graph" &&
    warnFlags.some(
      (f) => f.code === "WARN_VELOCITY_CAUTION_20FPS" || f.code === "WARN_VELOCITY_CRITICAL_32FPS",
    );

  return (
    <div
      data-testid="guardrail-banner-warn"
      // biome-ignore lint/a11y/useSemanticElements: Spec requires <div data-testid="guardrail-banner-warn" role="status">
      role="status"
      aria-live="polite"
      style={{
        border: "1px solid #d97706",
        backgroundColor: "#fffbeb",
        color: "#78350f",
        borderRadius: "8px",
        padding: "12px 16px",
        display: "flex",
        alignItems: "flex-start",
        gap: "12px",
      }}
    >
      <AlertTriangle
        size={20}
        style={{ flexShrink: 0, marginTop: "2px", color: "#b45309" }}
        aria-hidden="true"
      />
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, fontSize: "14px" }}>
          Engineering Advisory Warning ({warnFlags.length} {warnFlags.length === 1 ? "flag" : "flags"})
        </div>
        <FlagList
          flags={warnFlags}
          accentColor="#78350f"
          projectInput={projectInput}
          unitSystem={displayUnitSystem}
        />
        {hasVelocityWarning ? (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: "8px",
              marginTop: "10px",
            }}
          >
            <button
              type="button"
              data-testid="btn-remediate-upsize-velocity"
              onClick={() => upsizeHighVelocityPipes()}
              style={{
                padding: "6px 10px",
                fontSize: "12px",
                fontWeight: 600,
                borderRadius: "6px",
                border: "1px solid #b45309",
                backgroundColor: "#ffffff",
                color: "#78350f",
                cursor: "pointer",
              }}
            >
              Upsize High-Velocity Pipes
            </button>
          </div>
        ) : null}
      </div>
    </div>
  );
}
