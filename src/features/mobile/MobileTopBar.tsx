import { ArrowLeft, Flame } from "lucide-react";
import type { AppMode } from "../../store/slices/mobileAppSlice";
import { useAFSSStore } from "../../store/useAFSSStore";

function getModePillLabel(mode: AppMode): string {
  if (mode === "QUICK_COMPUTE") {
    return "Quick Compute";
  }
  if (mode === "FLOOR_PLAN") {
    return "Floor Plan";
  }
  return "Mobile AFSS";
}

function formatSavedOfflineTitle(lastAutoSavedIso: string | null): string {
  if (!lastAutoSavedIso) {
    return "Saved offline";
  }
  const parsed = new Date(lastAutoSavedIso);
  if (Number.isNaN(parsed.getTime())) {
    return "Saved offline";
  }
  const timeLabel = parsed.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  return `Saved offline · ${timeLabel}`;
}

/**
 * Compact 430px-safe mobile header with Back-to-Home navigation,
 * active mode pill, offline-save indicator, and 1-tap SI | US toggle.
 */
export function MobileTopBar() {
  const appMode = useAFSSStore((s) => s.appMode);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const lastAutoSavedIso = useAFSSStore((s) => s.lastAutoSavedIso);
  const setAppMode = useAFSSStore((s) => s.setAppMode);
  const setDisplayUnitSystem = useAFSSStore((s) => s.setDisplayUnitSystem);

  const modeLabel = getModePillLabel(appMode);
  const savedTitle = formatSavedOfflineTitle(lastAutoSavedIso);
  const nextUnit = displayUnitSystem === "SI" ? "US" : "SI";

  return (
    <header
      className="mobile-topbar"
      data-testid="mobile-topbar"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
        padding: "8px 12px",
        backgroundColor: "#0f172a",
        color: "#f8fafc",
        borderBottom: "1px solid #1e293b",
        flexShrink: 0,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          minWidth: 0,
        }}
      >
        {appMode !== "HOME" && (
          <button
            type="button"
            className="mobile-topbar__back-btn"
            data-testid="mobile-back-home-btn"
            aria-label="Back to Home"
            onClick={() => setAppMode("HOME")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              minWidth: 44,
              minHeight: 44,
              padding: 0,
              borderRadius: 8,
              border: "1px solid #334155",
              backgroundColor: "#1e293b",
              color: "#f8fafc",
              cursor: "pointer",
              flexShrink: 0,
            }}
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
        )}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            minWidth: 0,
          }}
        >
          <Flame size={16} color="#38bdf8" aria-hidden="true" style={{ flexShrink: 0 }} />
          <span
            style={{
              fontWeight: 700,
              fontSize: 15,
              letterSpacing: "0.04em",
              color: "#f8fafc",
              whiteSpace: "nowrap",
            }}
          >
            CTHUGHA
          </span>
          <span
            className="mobile-topbar__mode-pill"
            data-testid="mobile-mode-pill"
            style={{
              fontSize: 11,
              fontWeight: 600,
              padding: "2px 8px",
              borderRadius: 999,
              backgroundColor: "#1e293b",
              color: "#cbd5e1",
              border: "1px solid #334155",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {modeLabel}
          </span>
        </div>
      </div>

      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          flexShrink: 0,
        }}
      >
        <span
          className="mobile-topbar__offline-indicator"
          data-testid="mobile-offline-indicator"
          title={savedTitle}
          aria-label="Saved offline"
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            width: 24,
            height: 24,
            borderRadius: 999,
            backgroundColor: "#1e293b",
            border: "1px solid #334155",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: "50%",
              backgroundColor: lastAutoSavedIso ? "#22c55e" : "#4ade80",
              display: "inline-block",
            }}
          />
          <span className="sr-only">Saved offline</span>
        </span>

        <button
          type="button"
          className="mobile-topbar__unit-toggle"
          data-testid="mobile-unit-toggle"
          aria-label={`SI US unit toggle (current: ${displayUnitSystem}, switch to ${nextUnit})`}
          aria-pressed={displayUnitSystem === "US"}
          onClick={() => setDisplayUnitSystem(nextUnit)}
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 4,
            minHeight: 44,
            minWidth: 64,
            padding: "0 10px",
            borderRadius: 8,
            border: "1px solid #334155",
            backgroundColor: "#1e293b",
            color: "#f8fafc",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          <span style={{ color: displayUnitSystem === "SI" ? "#38bdf8" : "#94a3b8" }}>SI</span>
          <span aria-hidden="true" style={{ color: "#475569" }}>
            |
          </span>
          <span style={{ color: displayUnitSystem === "US" ? "#38bdf8" : "#94a3b8" }}>US</span>
        </button>
      </div>
    </header>
  );
}
