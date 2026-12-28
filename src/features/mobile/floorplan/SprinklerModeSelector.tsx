import type { CSSProperties } from "react";
import { useAFSSStore } from "../../../store/useAFSSStore";

export type SprinklerLayoutMode = "AUTO" | "MANUAL";

export interface SprinklerModeSelectorProps {
  mode: SprinklerLayoutMode;
  onModeChange: (mode: SprinklerLayoutMode) => void;
  activeFloorId: string | null;
  onAfterApplyAutoLayout?: () => void;
}

const segmentedTrackStyle: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 6,
  margin: 0,
  minWidth: 0,
  padding: 4,
  borderRadius: 12,
  background: "#e2e8f0",
  border: "1px solid #cbd5e1",
};

const segmentButtonBaseStyle: CSSProperties = {
  minHeight: 44,
  padding: "8px 12px",
  borderRadius: 9,
  border: "1px solid transparent",
  fontSize: 13,
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  textAlign: "center",
};

export function SprinklerModeSelector({
  mode,
  onModeChange,
  activeFloorId,
  onAfterApplyAutoLayout,
}: SprinklerModeSelectorProps) {
  const hasManualSprinklerEdits = useAFSSStore((s) => s.hasManualSprinklerEdits);
  const applyMultiFloorAutoLayout = useAFSSStore((s) => s.applyMultiFloorAutoLayout);
  const openConfirmDialog = useAFSSStore((s) => s.openConfirmDialog);

  const handleApplyAutoLayout = (targetFloorId?: string) => {
    if (hasManualSprinklerEdits) {
      openConfirmDialog({
        title: "Replace Manual Sprinklers?",
        message: "Replace your manual sprinkler placements with an updated Auto Layout?",
        confirmLabel: "Replace Layout",
        destructive: true,
        onConfirm: () => {
          applyMultiFloorAutoLayout(targetFloorId);
          onAfterApplyAutoLayout?.();
        },
      });
      return;
    }
    applyMultiFloorAutoLayout(targetFloorId);
    onAfterApplyAutoLayout?.();
  };

  return (
    <section
      className="mobile-card"
      aria-label="Sprinkler placement mode"
      style={{ display: "flex", flexDirection: "column", gap: 10 }}
    >
      <fieldset
        data-testid="sprinkler-mode-selector"
        aria-label="Sprinkler layout mode"
        style={segmentedTrackStyle}
      >
        <button
          type="button"
          data-testid="mode-auto-btn"
          aria-pressed={mode === "AUTO"}
          onClick={() => onModeChange("AUTO")}
          style={{
            ...segmentButtonBaseStyle,
            background: mode === "AUTO" ? "#0f172a" : "transparent",
            color: mode === "AUTO" ? "#f8fafc" : "#1e293b",
          }}
        >
          Auto Layout
        </button>
        <button
          type="button"
          data-testid="mode-manual-btn"
          aria-pressed={mode === "MANUAL"}
          onClick={() => onModeChange("MANUAL")}
          style={{
            ...segmentButtonBaseStyle,
            background: mode === "MANUAL" ? "#0f172a" : "transparent",
            color: mode === "MANUAL" ? "#f8fafc" : "#1e293b",
          }}
        >
          Manual Placement
        </button>
      </fieldset>

      {mode === "AUTO" ? (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <button
            type="button"
            className="mobile-btn mobile-btn--primary"
            data-testid="apply-auto-layout-btn"
            onClick={() => handleApplyAutoLayout()}
            style={{ fontSize: 13, padding: "10px 10px" }}
          >
            Auto Layout All Floors
          </button>
          <button
            type="button"
            className="mobile-btn mobile-btn--secondary"
            data-testid="apply-auto-layout-floor-btn"
            disabled={!activeFloorId}
            onClick={() => {
              if (activeFloorId) {
                handleApplyAutoLayout(activeFloorId);
              }
            }}
            style={{ fontSize: 13, padding: "10px 10px" }}
          >
            Auto Layout This Floor
          </button>
        </div>
      ) : (
        <p
          style={{
            margin: 0,
            fontSize: 13,
            lineHeight: 1.45,
            color: "#334155",
          }}
        >
          Tap the floor canvas to place sprinkler heads, drag to adjust, or connect pipe segments.
        </p>
      )}
    </section>
  );
}
