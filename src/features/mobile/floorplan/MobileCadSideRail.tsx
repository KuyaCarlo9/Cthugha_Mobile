import type { CSSProperties, ReactNode } from "react";

export type MobileCadSideRailTone = "default" | "info" | "amber" | "indigo";

export interface MobileCadSideRailItem {
  id: string;
  testId: string;
  label: string;
  ariaLabel: string;
  icon: ReactNode;
  active?: boolean;
  activeTone?: MobileCadSideRailTone;
  danger?: boolean;
  primary?: boolean;
  disabled?: boolean;
  badge?: number | string;
  onClick: () => void;
}

export interface MobileCadSideRailProps {
  items: readonly MobileCadSideRailItem[];
  ariaLabel?: string;
  dataTestId?: string;
}

const RAIL_STYLE: CSSProperties = {
  position: "absolute",
  right: 8,
  top: "50%",
  transform: "translateY(-50%)",
  zIndex: 30,
  maxHeight: "calc(100% - 20px)",
  overflowY: "auto",
  overflowX: "hidden",
  scrollbarWidth: "none",
  width: 54,
  padding: 4,
  borderRadius: 14,
  border: "1px solid #cbd5e1",
  backgroundColor: "rgba(255, 255, 255, 0.94)",
  backdropFilter: "blur(8px)",
  WebkitBackdropFilter: "blur(8px)",
  boxShadow: "0 6px 20px rgba(15, 23, 42, 0.16)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 4,
};

const BUTTON_BASE: CSSProperties = {
  position: "relative",
  width: 44,
  minWidth: 44,
  minHeight: 44,
  padding: "4px 2px",
  borderRadius: 10,
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  justifyContent: "center",
  gap: 2,
  cursor: "pointer",
  flexShrink: 0,
  transition: "background-color 120ms ease, border-color 120ms ease, color 120ms ease",
};

const MICRO_LABEL_STYLE: CSSProperties = {
  fontSize: 9,
  fontWeight: 700,
  lineHeight: 1.05,
  letterSpacing: "-0.01em",
  whiteSpace: "nowrap",
  textAlign: "center",
};

const BADGE_STYLE: CSSProperties = {
  position: "absolute",
  top: 1,
  right: 1,
  minWidth: 15,
  height: 15,
  padding: "0 3px",
  borderRadius: 9999,
  backgroundColor: "#0f172a",
  color: "#ffffff",
  fontSize: 9,
  fontWeight: 800,
  lineHeight: "15px",
  textAlign: "center",
  pointerEvents: "none",
  boxShadow: "0 0 0 1.5px #ffffff",
};

function resolveButtonColors(item: MobileCadSideRailItem): CSSProperties {
  if (item.primary) {
    return {
      backgroundColor: "#0369a1",
      border: "1px solid #0369a1",
      color: "#ffffff",
    };
  }
  if (item.danger) {
    return item.active
      ? {
          backgroundColor: "#b91c1c",
          border: "1px solid #991b1b",
          color: "#ffffff",
        }
      : {
          backgroundColor: "#fef2f2",
          border: "1px solid #fca5a5",
          color: "#991b1b",
        };
  }
  if (item.active) {
    if (item.activeTone === "amber") {
      return {
        backgroundColor: "#fef3c7",
        border: "1px solid #d97706",
        color: "#78350f",
      };
    }
    if (item.activeTone === "indigo") {
      return {
        backgroundColor: "#eef2ff",
        border: "1px solid #4f46e5",
        color: "#312e81",
      };
    }
    return {
      backgroundColor: "#e0f2fe",
      border: "1px solid #0284c7",
      color: "#0c4a6e",
    };
  }
  return {
    backgroundColor: "transparent",
    border: "1px solid transparent",
    color: "#334155",
  };
}

/**
 * Reusable narrow floating right icon rail pinned inside the full-screen CAD canvas stage.
 */
export function MobileCadSideRail({
  items,
  ariaLabel = "Canvas tools",
  dataTestId = "mobile-cad-side-rail",
}: MobileCadSideRailProps) {
  if (items.length === 0) {
    return null;
  }

  return (
    <div role="toolbar" aria-label={ariaLabel} data-testid={dataTestId} style={RAIL_STYLE}>
      {items.map((item) => {
        const hasBadge = item.badge !== undefined && item.badge !== "";
        const colors = resolveButtonColors(item);
        return (
          <button
            key={item.id}
            type="button"
            data-testid={item.testId}
            aria-label={item.ariaLabel}
            aria-pressed={item.active !== undefined ? item.active : undefined}
            disabled={item.disabled}
            onClick={item.onClick}
            style={{
              ...BUTTON_BASE,
              ...colors,
              opacity: item.disabled ? 0.4 : 1,
              cursor: item.disabled ? "not-allowed" : "pointer",
            }}
          >
            <span
              aria-hidden="true"
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: 18,
                height: 18,
                flexShrink: 0,
              }}
            >
              {item.icon}
            </span>
            <span style={MICRO_LABEL_STYLE}>{item.label}</span>
            {hasBadge ? (
              <span aria-hidden="true" style={BADGE_STYLE}>
                {item.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
