import { AlertTriangle } from "lucide-react";
import type { AFSSResult } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { evaluateInstalledSpatialViolations } from "../canvas/sprinklerCoverage";

type SpatialViolation = NonNullable<NonNullable<AFSSResult["payload"]>["spatialViolations"]>[number];

export interface SpatialRedFlagsPanelProps {
  spatialViolations?: SpatialViolation[];
}

export function SpatialRedFlagsPanel(props: SpatialRedFlagsPanelProps) {
  const storeViolations = useAFSSStore((s) => s.lastResult?.payload?.spatialViolations);
  const projectInput = useAFSSStore((s) => s.projectInput);
  const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);
  const restoreAllStandbyHeads = useAFSSStore((s) => s.restoreAllStandbyHeads);
  const violations =
    props.spatialViolations !== undefined
      ? props.spatialViolations
      : evaluateInstalledSpatialViolations(projectInput, headCadMetaById, storeViolations ?? []);
  const standbyCount = Object.values(headCadMetaById).filter((m) => m?.isStandbyHead === true).length;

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
        {standbyCount > 0 ? (
          <button
            type="button"
            data-testid="btn-restore-standby-heads"
            onClick={restoreAllStandbyHeads}
            style={{
              padding: "4px 8px",
              fontSize: "11px",
              fontWeight: 600,
              borderRadius: "6px",
              border: "1px solid #b45309",
              backgroundColor: "#ffffff",
              color: "#78350f",
              cursor: "pointer",
            }}
          >
            Restore All Heads (Spatial Audit)
          </button>
        ) : null}
      </div>

      {standbyCount > 0 ? (
        <div
          data-testid="spatial-standby-audit-note"
          style={{
            marginBottom: "8px",
            padding: "6px 8px",
            borderRadius: "6px",
            backgroundColor: "#fef3c7",
            fontSize: "11px",
            color: "#78350f",
          }}
        >
          Note: <strong>{standbyCount}</strong> Standby (STBY) heads are currently excluded from hydraulic
          flow. The engine spatial audit only evaluates the active flowing remote-area heads until all heads
          are restored.
        </div>
      ) : null}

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
