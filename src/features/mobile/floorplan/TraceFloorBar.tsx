import { Layers, Magnet } from "lucide-react";
import { useEffect } from "react";
import type { FloorLevelSpec } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { resolveDefaultTraceFloorId } from "./floorTraceSnapMath";

export interface TraceFloorBarProps {
  activeFloorId: string;
  showSnapToggle?: boolean;
}

const EMPTY_FLOORS: readonly FloorLevelSpec[] = [];

/**
 * Compact multi-floor trace & magnetic snap control bar for floor-plan editors.
 */
export function TraceFloorBar({ activeFloorId, showSnapToggle = false }: TraceFloorBarProps) {
  const floors = useAFSSStore((s) => s.projectInput.floors) ?? EMPTY_FLOORS;
  const traceFloorEnabled = useAFSSStore((s) => s.traceFloorEnabled);
  const traceFloorId = useAFSSStore((s) => s.traceFloorId);
  const traceSnapEnabled = useAFSSStore((s) => s.traceSnapEnabled);
  const toggleTraceFloor = useAFSSStore((s) => s.toggleTraceFloor);
  const setTraceFloorEnabled = useAFSSStore((s) => s.setTraceFloorEnabled);
  const setTraceFloorId = useAFSSStore((s) => s.setTraceFloorId);
  const setTraceSnapEnabled = useAFSSStore((s) => s.setTraceSnapEnabled);

  useEffect(() => {
    if (floors.length < 2) {
      if (traceFloorEnabled) {
        setTraceFloorEnabled(false);
        setTraceFloorId(null);
      }
      return;
    }

    if (
      traceFloorEnabled &&
      (!traceFloorId || traceFloorId === activeFloorId || !floors.some((f) => f.id === traceFloorId))
    ) {
      const fallbackId = resolveDefaultTraceFloorId(floors, activeFloorId);
      if (fallbackId !== traceFloorId) {
        setTraceFloorId(fallbackId);
      }
    }
  }, [floors, activeFloorId, traceFloorEnabled, traceFloorId, setTraceFloorEnabled, setTraceFloorId]);

  if (floors.length < 2) {
    return null;
  }

  const otherFloors = floors.filter((f) => f.id !== activeFloorId);
  const defaultTraceFloorId = resolveDefaultTraceFloorId(floors, activeFloorId);
  const effectiveTraceId =
    traceFloorId && otherFloors.some((f) => f.id === traceFloorId)
      ? traceFloorId
      : (defaultTraceFloorId ?? otherFloors[0]?.id ?? "");

  return (
    <div
      data-testid="trace-floor-bar"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: 6,
        padding: "6px 8px",
        borderRadius: 10,
        border: "1px solid #cbd5e1",
        backgroundColor: traceFloorEnabled ? "#eef2ff" : "#f8fafc",
      }}
    >
      <button
        type="button"
        data-testid="trace-floor-toggle-btn"
        aria-pressed={traceFloorEnabled}
        onClick={() => toggleTraceFloor(defaultTraceFloorId)}
        style={{
          minHeight: 40,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          padding: "0 10px",
          borderRadius: 8,
          border: traceFloorEnabled ? "1px solid #4f46e5" : "1px solid #cbd5e1",
          backgroundColor: traceFloorEnabled ? "#4f46e5" : "#ffffff",
          color: traceFloorEnabled ? "#ffffff" : "#334155",
          fontSize: 12,
          fontWeight: 600,
          cursor: "pointer",
        }}
      >
        <Layers size={15} aria-hidden="true" />
        <span>Trace Floor</span>
      </button>

      {traceFloorEnabled ? (
        <select
          id="trace-floor-select"
          name="traceFloorId"
          data-testid="trace-floor-select"
          aria-label="Reference floor to trace"
          value={effectiveTraceId}
          onChange={(e) => setTraceFloorId(e.target.value)}
          style={{
            minHeight: 40,
            borderRadius: 8,
            border: "1px solid #a5b4fc",
            backgroundColor: "#fff",
            color: "#1e1b4b",
            fontSize: 12,
            fontWeight: 600,
            padding: "0 8px",
          }}
        >
          {otherFloors.map((floor) => (
            <option key={floor.id} value={floor.id}>
              {floor.name}
            </option>
          ))}
        </select>
      ) : null}

      {traceFloorEnabled && showSnapToggle ? (
        <button
          type="button"
          data-testid="trace-snap-toggle-btn"
          aria-pressed={traceSnapEnabled}
          onClick={() => setTraceSnapEnabled(!traceSnapEnabled)}
          style={{
            minHeight: 40,
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "0 10px",
            borderRadius: 8,
            border: traceSnapEnabled ? "1px solid #0284c7" : "1px solid #cbd5e1",
            backgroundColor: traceSnapEnabled ? "#0284c7" : "#ffffff",
            color: traceSnapEnabled ? "#ffffff" : "#475569",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          <Magnet size={15} aria-hidden="true" />
          <span>Snap</span>
        </button>
      ) : null}
    </div>
  );
}
