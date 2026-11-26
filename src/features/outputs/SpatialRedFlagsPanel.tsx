import { AlertTriangle } from "lucide-react";
import type { AFSSResult } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";

type SpatialViolation = NonNullable<NonNullable<AFSSResult["payload"]>["spatialViolations"]>[number];

export interface SpatialRedFlagsPanelProps {
  spatialViolations?: SpatialViolation[];
}

export function SpatialRedFlagsPanel(props: SpatialRedFlagsPanelProps) {
  const storeViolations = useAFSSStore((s) => s.lastResult?.payload?.spatialViolations);
  const violations = props.spatialViolations !== undefined ? props.spatialViolations : storeViolations;

  if (!violations || violations.length === 0) {
    return null;
  }

  return (
    <section
      data-testid="spatial-red-flags-panel"
      aria-label="Real-Time Spatial Red-Flag Audit"
      style={{
        backgroundColor: "#fffbeb",
        border: "1px solid #f59e0b",
        borderRadius: "10px",
        padding: "14px 16px",
        color: "#78350f",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          marginBottom: "8px",
        }}
      >
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "6px",
            fontSize: "13px",
            fontWeight: 700,
          }}
        >
          <AlertTriangle size={16} aria-hidden="true" style={{ color: "#b45309", flexShrink: 0 }} />
          <span>Real-Time Spatial Red-Flag Audit ({violations.length})</span>
        </div>
      </div>

      <ul
        style={{
          margin: 0,
          paddingLeft: "18px",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
          fontSize: "12px",
        }}
      >
        {violations.map((v, idx) => (
          <li key={`${v.ruleCode}-${v.elementId}-${idx}`} style={{ lineHeight: 1.4 }}>
            <div style={{ fontWeight: 700, color: "#92400e" }}>
              <span>{v.ruleCode}</span> · <span>Element: {v.elementId}</span>
            </div>
            <div style={{ color: "#78350f", marginTop: "2px" }}>{v.message}</div>
            {v.citation ? (
              <div style={{ color: "#92400e", fontSize: "11px", marginTop: "2px" }}>
                <strong>Citation:</strong> {v.citation}
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
