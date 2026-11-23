import { AlertTriangle, Info, ShieldAlert } from "lucide-react";
import type { AFSSResult, GuardrailFlag } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import type { InputReadiness } from "./formatters";

export interface GuardrailBannerProps {
  inputReadiness?: InputReadiness;
  missingFields?: string[];
  lastResult?: AFSSResult | null;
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

function FlagList({ flags, accentColor }: { flags: GuardrailFlag[]; accentColor: string }) {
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
          <div style={{ fontSize: "13px", marginTop: "2px" }}>{flag.message}</div>
          <div style={{ fontSize: "12px", marginTop: "3px", opacity: 0.9 }}>
            <strong>Citation:</strong> {flag.citation} · <strong>Remediation:</strong> {flag.remediation}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function GuardrailBanner(props: GuardrailBannerProps) {
  const storeInputReadiness = useAFSSStore((s) => s.inputReadiness);
  const storeMissingFields = useAFSSStore((s) => s.missingFields);
  const storeLastResult = useAFSSStore((s) => s.lastResult);

  const inputReadiness = props.inputReadiness ?? storeInputReadiness;
  const missingFields = props.missingFields ?? storeMissingFields;
  const lastResult = props.lastResult !== undefined ? props.lastResult : storeLastResult;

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
          padding: "12px 16px",
          display: "flex",
          alignItems: "flex-start",
          gap: "12px",
        }}
      >
        <Info size={20} style={{ flexShrink: 0, marginTop: "2px", color: "#0369a1" }} aria-hidden="true" />
        <div>
          <div style={{ fontWeight: 700, fontSize: "14px" }}>
            Awaiting Required Conditional Input — Calculations Paused
          </div>
          <div style={{ fontSize: "13px", marginTop: "4px" }}>
            {items.length > 0
              ? `Enter the required highlighted field(s) to compute equipment sizing: ${items.join("; ")}.`
              : "Enter the required conditional input field(s) to resume hydraulic calculation."}
          </div>
        </div>
      </div>
    );
  }

  if (!lastResult || lastResult.status === "OK") {
    return null;
  }

  if (lastResult.status === "BLOCK") {
    const blockFlags = lastResult.flags.filter((f) => f.severity === "BLOCK");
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
          <FlagList flags={blockFlags} accentColor="#7f1d1d" />
        </div>
      </div>
    );
  }

  const warnFlags = lastResult.flags.filter((f) => f.severity === "WARN");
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
        <FlagList flags={warnFlags} accentColor="#78350f" />
      </div>
    </div>
  );
}
