import { Anchor, CircleDot, Ruler, Tag, Wrench } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { TraceFloorBar } from "./TraceFloorBar";

export interface SprinklerLayersSheetProps {
  floorId: string;
  showFittings?: boolean;
  onToggleFittings?: () => void;
}

const CONTAINER_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 10,
};

const ROW_BASE_STYLE: CSSProperties = {
  width: "100%",
  minHeight: 50,
  padding: "8px 12px",
  borderRadius: 12,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
  color: "#0f172a",
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  textAlign: "left",
  cursor: "pointer",
};

const ICON_BADGE_STYLE: CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 9,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  flexShrink: 0,
};

const SWITCH_TRACK_BASE: CSSProperties = {
  width: 42,
  height: 24,
  borderRadius: 9999,
  padding: 2,
  display: "inline-flex",
  alignItems: "center",
  flexShrink: 0,
  transition: "background-color 140ms ease, justify-content 140ms ease",
};

const SWITCH_THUMB_STYLE: CSSProperties = {
  width: 20,
  height: 20,
  borderRadius: 9999,
  backgroundColor: "#ffffff",
  boxShadow: "0 1px 3px rgba(15, 23, 42, 0.25)",
};

function LayerToggleRow({
  testId,
  label,
  description,
  icon,
  enabled,
  onToggle,
}: {
  testId: string;
  label: string;
  description: string;
  icon: ReactNode;
  enabled: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-pressed={enabled}
      aria-label={`Toggle ${label}`}
      onClick={onToggle}
      style={{
        ...ROW_BASE_STYLE,
        borderColor: enabled ? "#0284c7" : "#cbd5e1",
        backgroundColor: enabled ? "#f0f9ff" : "#ffffff",
      }}
    >
      <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0, flex: 1 }}>
        <span
          aria-hidden="true"
          style={{
            ...ICON_BADGE_STYLE,
            backgroundColor: enabled ? "#e0f2fe" : "#f1f5f9",
            color: enabled ? "#0369a1" : "#475569",
          }}
        >
          {icon}
        </span>
        <span style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: 1 }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: "#0f172a" }}>{label}</span>
          <span style={{ fontSize: 11, color: "#64748b", lineHeight: 1.25 }}>{description}</span>
        </span>
      </span>

      <span
        aria-hidden="true"
        style={{
          ...SWITCH_TRACK_BASE,
          backgroundColor: enabled ? "#0284c7" : "#cbd5e1",
          justifyContent: enabled ? "flex-end" : "flex-start",
        }}
      >
        <span style={SWITCH_THUMB_STYLE} />
      </span>
    </button>
  );
}

/**
 * Slide-up sheet content for toggling live canvas & blueprint overlays plus multi-floor Trace.
 */
export function SprinklerLayersSheet({
  floorId,
  showFittings = true,
  onToggleFittings,
}: SprinklerLayersSheetProps) {
  const floors = useAFSSStore((s) => s.projectInput.floors);
  const canvasShowCoverage = useAFSSStore((s) => s.canvasShowCoverage);
  const toggleCanvasShowCoverage = useAFSSStore((s) => s.toggleCanvasShowCoverage);
  const blueprintLayers = useAFSSStore((s) => s.projectInput.submittalPackage?.blueprintLayers);
  const setBlueprintLayerToggles = useAFSSStore((s) => s.setBlueprintLayerToggles);

  const showPipeSizes = blueprintLayers?.showPipeSizes ?? true;
  const showHangers = blueprintLayers?.showHangers ?? true;
  const showDimensions = blueprintLayers?.showDimensions ?? true;

  return (
    <div data-testid="sprinkler-layers-content" style={CONTAINER_STYLE}>
      <LayerToggleRow
        testId="toggle-coverage-btn"
        label="Coverage Circles"
        description="NFPA 13 head protection radii & footprints"
        icon={<CircleDot size={17} />}
        enabled={canvasShowCoverage}
        onToggle={toggleCanvasShowCoverage}
      />

      <LayerToggleRow
        testId="toggle-pipe-sizes-btn"
        label="Pipe Size Labels"
        description="Inline DN / nominal diameter pills on pipes"
        icon={<Tag size={17} />}
        enabled={showPipeSizes}
        onToggle={() => setBlueprintLayerToggles({ showPipeSizes: !showPipeSizes })}
      />

      <LayerToggleRow
        testId="toggle-hangers-btn"
        label="Hangers & Seismic"
        description="NFPA 13 pipe hangers & 4-way sway braces"
        icon={<Anchor size={17} />}
        enabled={showHangers}
        onToggle={() => setBlueprintLayerToggles({ showHangers: !showHangers })}
      />

      <LayerToggleRow
        testId="toggle-fittings-btn"
        label="Fittings & Reducers"
        description="Concentric & eccentric pipe reducer callouts"
        icon={<Wrench size={17} />}
        enabled={showFittings}
        onToggle={() => onToggleFittings?.()}
      />

      <LayerToggleRow
        testId="toggle-dimensions-btn"
        label="Dimension Lines"
        description="Overall room width & depth callouts"
        icon={<Ruler size={17} />}
        enabled={showDimensions}
        onToggle={() => setBlueprintLayerToggles({ showDimensions: !showDimensions })}
      />

      {(floors?.length ?? 0) >= 2 ? (
        <div
          style={{
            marginTop: 2,
            paddingTop: 10,
            borderTop: "1px solid #e2e8f0",
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: "#475569",
              textTransform: "uppercase",
              letterSpacing: "0.04em",
            }}
          >
            Trace Reference Floor
          </span>
          <TraceFloorBar activeFloorId={floorId} showSnapToggle={false} />
        </div>
      ) : null}
    </div>
  );
}
