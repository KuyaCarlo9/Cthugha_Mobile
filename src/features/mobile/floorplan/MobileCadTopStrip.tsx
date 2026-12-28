import { ChevronDown, Layers } from "lucide-react";
import type { CSSProperties } from "react";
import { ftToM } from "../../../engine/units";
import type { FloorLevelSpec } from "../../../schema/afss.schema";
import type { FloorPlanStep } from "../../../store/slices/mobileAppSlice";
import type { DisplayUnitSystem } from "../../../store/useAFSSStore";

export interface MobileCadTopStripProps {
  activeStep: FloorPlanStep;
  onSelectStep: (step: FloorPlanStep) => void;
  floors: readonly FloorLevelSpec[];
  activeFloorId: string;
  displayUnitSystem: DisplayUnitSystem;
  traceFloorEnabled: boolean;
  traceFloorId: string | null;
  onOpenFloorManager: () => void;
  onOpenTraceSheet: () => void;
  summaryText?: string;
  summaryTestId?: string;
  summaryTone?: "default" | "info" | "warn" | "ok";
}

const STEPS: ReadonlyArray<{ id: FloorPlanStep; label: string }> = [
  { id: "ROOMS", label: "1. Rooms" },
  { id: "SPRINKLERS", label: "2. Sprinklers" },
  { id: "DELIVERABLES", label: "3. Package" },
];

const STRIP_STYLE: CSSProperties = {
  padding: "6px 8px",
  backgroundColor: "#f8fafc",
  borderBottom: "1px solid #cbd5e1",
  zIndex: 32,
  flexShrink: 0,
  display: "flex",
  flexDirection: "column",
  gap: 5,
  width: "100%",
};

const STEPPER_STYLE: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
  gap: 3,
  padding: 2,
  borderRadius: 10,
  backgroundColor: "#e2e8f0",
  border: "1px solid #cbd5e1",
};

const STEP_BTN_BASE: CSSProperties = {
  minHeight: 36,
  padding: "4px 6px",
  borderRadius: 8,
  fontSize: 11.5,
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const CONTEXT_ROW_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 6,
  minWidth: 0,
};

const SUMMARY_TONE_STYLES: Record<NonNullable<MobileCadTopStripProps["summaryTone"]>, CSSProperties> = {
  default: { backgroundColor: "#f1f5f9", borderColor: "#cbd5e1", color: "#334155" },
  info: { backgroundColor: "#e0f2fe", borderColor: "#7dd3fc", color: "#0c4a6e" },
  warn: { backgroundColor: "#fef3c7", borderColor: "#f59e0b", color: "#78350f" },
  ok: { backgroundColor: "#dcfce7", borderColor: "#86efac", color: "#14532d" },
};

function formatFloorElevation(slabElevationFt: number, unitSystem: DisplayUnitSystem): string {
  const raw = unitSystem === "SI" ? ftToM(slabElevationFt) : slabElevationFt;
  const normalized = Math.abs(raw) < 0.05 ? 0 : raw;
  return `${normalized >= 0 ? "+" : ""}${normalized.toFixed(1)} ${unitSystem === "SI" ? "m" : "ft"}`;
}

/**
 * Slim 2-row CAD top strip combining the 3-step floor-plan pill bar with
 * active floor picker, Trace reference pill, and optional summary badge.
 */
export function MobileCadTopStrip({
  activeStep,
  onSelectStep,
  floors,
  activeFloorId,
  displayUnitSystem,
  traceFloorEnabled,
  traceFloorId,
  onOpenFloorManager,
  onOpenTraceSheet,
  summaryText,
  summaryTestId,
  summaryTone = "default",
}: MobileCadTopStripProps) {
  const activeFloor = floors.find((f) => f.id === activeFloorId) ?? floors[0] ?? null;
  const floorLabel = activeFloor
    ? `${activeFloor.name} (${formatFloorElevation(activeFloor.slabElevationFt, displayUnitSystem)})`
    : "1F (+0.0)";

  const tracedFloor =
    traceFloorEnabled && traceFloorId
      ? (floors.find((f) => f.id === traceFloorId && f.id !== activeFloorId) ?? null)
      : null;

  return (
    <header style={STRIP_STYLE}>
      <nav data-testid="floorplan-stepper" aria-label="Floor plan steps" style={STEPPER_STYLE}>
        {STEPS.map((step) => {
          const isActive = activeStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              data-testid={`floorplan-step-${step.id.toLowerCase()}`}
              aria-current={isActive ? "step" : undefined}
              onClick={() => onSelectStep(step.id)}
              style={{
                ...STEP_BTN_BASE,
                border: isActive ? "1px solid #0369a1" : "1px solid transparent",
                backgroundColor: isActive ? "#0369a1" : "transparent",
                color: isActive ? "#ffffff" : "#334155",
                boxShadow: isActive ? "0 1px 2px rgba(15, 23, 42, 0.14)" : "none",
              }}
            >
              {step.label}
            </button>
          );
        })}
      </nav>

      <div style={CONTEXT_ROW_STYLE}>
        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0, flex: 1 }}>
          <button
            type="button"
            data-testid="cad-floor-picker-btn"
            aria-label={`Select floor, current ${floorLabel}`}
            onClick={onOpenFloorManager}
            style={{
              minHeight: 34,
              maxWidth: "100%",
              padding: "0 9px",
              borderRadius: 9999,
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              fontSize: 12,
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              gap: 4,
              cursor: "pointer",
              minWidth: 0,
            }}
          >
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {floorLabel}
            </span>
            <ChevronDown size={14} aria-hidden="true" style={{ flexShrink: 0, color: "#475569" }} />
          </button>

          {floors.length >= 2 ? (
            <button
              type="button"
              data-testid="cad-trace-chip-btn"
              aria-label={
                tracedFloor
                  ? `Trace floor active: ${tracedFloor.name}. Open trace options`
                  : "Trace floor off. Open trace options"
              }
              aria-pressed={traceFloorEnabled}
              onClick={onOpenTraceSheet}
              style={{
                minHeight: 34,
                padding: "0 9px",
                borderRadius: 9999,
                border: traceFloorEnabled ? "1px solid #4f46e5" : "1px solid #cbd5e1",
                backgroundColor: traceFloorEnabled ? "#eef2ff" : "#ffffff",
                color: traceFloorEnabled ? "#312e81" : "#475569",
                fontSize: 11.5,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                gap: 4,
                cursor: "pointer",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <Layers size={13} aria-hidden="true" />
              <span>{tracedFloor ? `Trace: ${tracedFloor.name}` : "Trace: Off"}</span>
            </button>
          ) : null}
        </div>

        {summaryText ? (
          <span
            data-testid={summaryTestId}
            style={{
              minHeight: 26,
              padding: "0 8px",
              borderRadius: 9999,
              border: "1px solid",
              fontSize: 11,
              fontWeight: 700,
              display: "inline-flex",
              alignItems: "center",
              whiteSpace: "nowrap",
              flexShrink: 0,
              ...SUMMARY_TONE_STYLES[summaryTone],
            }}
          >
            {summaryText}
          </span>
        ) : null}
      </div>
    </header>
  );
}
