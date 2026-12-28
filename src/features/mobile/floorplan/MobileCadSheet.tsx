import { X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useId } from "react";

export interface MobileCadSheetProps {
  isOpen: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  dataTestId?: string;
  children?: ReactNode;
}

const BACKDROP_STYLE: CSSProperties = {
  position: "fixed",
  inset: 0,
  zIndex: 90,
  backgroundColor: "rgba(15, 23, 42, 0.42)",
  display: "flex",
  alignItems: "flex-end",
  justifyContent: "center",
};

const SHEET_STYLE: CSSProperties = {
  width: "100%",
  maxWidth: 430,
  maxHeight: "68dvh",
  margin: 0,
  padding: 0,
  border: 0,
  backgroundColor: "#ffffff",
  color: "#0f172a",
  borderRadius: "16px 16px 0 0",
  boxShadow: "0 -12px 32px rgba(15, 23, 42, 0.28)",
  display: "flex",
  flexDirection: "column",
  overflow: "hidden",
};

const HANDLE_STYLE: CSSProperties = {
  width: 36,
  height: 4,
  borderRadius: 9999,
  backgroundColor: "#cbd5e1",
  margin: "8px auto 2px",
  flexShrink: 0,
};

const HEADER_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 8,
  padding: "6px 12px 8px 14px",
  borderBottom: "1px solid #e2e8f0",
  flexShrink: 0,
};

const BODY_STYLE: CSSProperties = {
  flex: 1,
  minHeight: 0,
  overflowY: "auto",
  padding: "12px 14px calc(16px + env(safe-area-inset-bottom, 0px))",
};

const CLOSE_BTN_STYLE: CSSProperties = {
  minWidth: 44,
  minHeight: 44,
  padding: 0,
  borderRadius: 10,
  border: "1px solid #cbd5e1",
  backgroundColor: "#f8fafc",
  color: "#0f172a",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  cursor: "pointer",
  flexShrink: 0,
};

/**
 * Reusable slide-up half-screen modal sheet for mobile CAD editors.
 * Keeps top of the canvas visible behind a translucent backdrop (z-index 90).
 */
export function MobileCadSheet({
  isOpen,
  title,
  subtitle,
  onClose,
  dataTestId,
  children,
}: MobileCadSheetProps) {
  const titleId = useId();

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  return (
    <div
      style={BACKDROP_STYLE}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <dialog open aria-modal="true" aria-labelledby={titleId} data-testid={dataTestId} style={SHEET_STYLE}>
        <div aria-hidden="true" style={HANDLE_STYLE} />
        <div style={HEADER_STYLE}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <h2
              id={titleId}
              style={{
                margin: 0,
                fontSize: 15,
                fontWeight: 700,
                color: "#0f172a",
                lineHeight: 1.25,
              }}
            >
              {title}
            </h2>
            {subtitle ? (
              <p
                style={{
                  margin: "2px 0 0",
                  fontSize: 11.5,
                  color: "#64748b",
                  lineHeight: 1.3,
                }}
              >
                {subtitle}
              </p>
            ) : null}
          </div>
          <button type="button" aria-label={`Close ${title}`} onClick={onClose} style={CLOSE_BTN_STYLE}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div style={BODY_STYLE}>{children}</div>
      </dialog>
    </div>
  );
}
