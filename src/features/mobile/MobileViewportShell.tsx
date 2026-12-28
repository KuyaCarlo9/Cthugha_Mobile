import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { type ReactNode, useEffect } from "react";
import type { ToastTone } from "../../store/slices/mobileAppSlice";
import { useAFSSStore } from "../../store/useAFSSStore";
import "../../styles/mobile-shell.css";
import "../../styles/mobile-utilities.css";
import { MobileTopBar } from "./MobileTopBar";

export interface MobileViewportShellProps {
  children: ReactNode;
}

const TOAST_TONE_STYLES: Record<
  ToastTone,
  { backgroundColor: string; borderColor: string; accentColor: string }
> = {
  info: {
    backgroundColor: "#0f172a",
    borderColor: "#38bdf8",
    accentColor: "#38bdf8",
  },
  success: {
    backgroundColor: "#052e16",
    borderColor: "#22c55e",
    accentColor: "#4ade80",
  },
  warn: {
    backgroundColor: "#451a03",
    borderColor: "#f59e0b",
    accentColor: "#fbbf24",
  },
  error: {
    backgroundColor: "#450a0a",
    borderColor: "#ef4444",
    accentColor: "#f87171",
  },
};

function ToastToneIcon({ tone, color }: { tone: ToastTone; color: string }) {
  if (tone === "success") {
    return <CheckCircle2 size={18} color={color} aria-hidden="true" style={{ flexShrink: 0 }} />;
  }
  if (tone === "warn") {
    return <AlertTriangle size={18} color={color} aria-hidden="true" style={{ flexShrink: 0 }} />;
  }
  if (tone === "error") {
    return <AlertCircle size={18} color={color} aria-hidden="true" style={{ flexShrink: 0 }} />;
  }
  return <Info size={18} color={color} aria-hidden="true" style={{ flexShrink: 0 }} />;
}

/**
 * Mobile-only 430px centered viewport shell with persistent top bar,
 * compliance footer, undoable toast banner, and accessible confirmation sheet.
 */
export function MobileViewportShell({ children }: MobileViewportShellProps) {
  const appMode = useAFSSStore((s) => s.appMode);
  const floorPlanStep = useAFSSStore((s) => s.floorPlanStep);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const toastBanner = useAFSSStore((s) => s.toastBanner);
  const pendingConfirmDialog = useAFSSStore((s) => s.pendingConfirmDialog);
  const dismissToast = useAFSSStore((s) => s.dismissToast);
  const closeConfirmDialog = useAFSSStore((s) => s.closeConfirmDialog);
  const confirmPendingDialog = useAFSSStore((s) => s.confirmPendingDialog);

  const isCadFullscreen =
    appMode === "FLOOR_PLAN" && (floorPlanStep === "ROOMS" || floorPlanStep === "SPRINKLERS");

  useEffect(() => {
    if (!pendingConfirmDialog) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeConfirmDialog();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [pendingConfirmDialog, closeConfirmDialog]);

  useEffect(() => {
    if (!toastBanner) {
      return;
    }
    const ms = toastBanner.onUndo ? 6500 : 4500;
    const timer = window.setTimeout(() => {
      dismissToast();
    }, ms);
    return () => {
      window.clearTimeout(timer);
    };
  }, [toastBanner, dismissToast]);

  const isPermitGrade =
    lastResult.positioningBanner === "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT";
  const toastStyle = toastBanner ? TOAST_TONE_STYLES[toastBanner.tone] : null;

  return (
    <div className="mobile-backdrop">
      <div
        className={isCadFullscreen ? "mobile-frame mobile-frame--cad-fullscreen" : "mobile-frame"}
        data-testid="mobile-viewport-frame"
      >
        <MobileTopBar />

        <main className={isCadFullscreen ? "mobile-body mobile-body--cad-fullscreen" : "mobile-body"}>
          {children}
        </main>

        {!isCadFullscreen && (
          <footer
            className="mobile-footer"
            data-testid="mobile-footer"
            style={{
              padding: "10px 12px",
              borderTop: "1px solid #e2e8f0",
              backgroundColor: "#f8fafc",
              color: "#475569",
              fontSize: 11,
              lineHeight: 1.4,
              textAlign: "center",
              flexShrink: 0,
            }}
          >
            <div
              data-testid="mobile-positioning-banner"
              style={{
                fontWeight: 700,
                color: isPermitGrade ? "#14532d" : "#334155",
                marginBottom: 2,
              }}
            >
              {lastResult.positioningBanner}
            </div>
            <div>CTHUGHA v6.0 · Offline Local · NFPA 13/14/20/22 · RA 9514</div>
          </footer>
        )}

        {toastBanner && toastStyle && (
          <div
            style={{
              position: "fixed",
              left: "50%",
              bottom: 16,
              transform: "translateX(-50%)",
              width: "100%",
              maxWidth: 430,
              paddingLeft: 12,
              paddingRight: isCadFullscreen ? 70 : 12,
              zIndex: 60,
              pointerEvents: "none",
            }}
          >
            <output
              className="mobile-toast-banner"
              data-testid="mobile-toast-banner"
              aria-live="polite"
              style={{
                pointerEvents: "auto",
                width: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
                padding: "10px 12px",
                borderRadius: 10,
                backgroundColor: toastStyle.backgroundColor,
                color: "#f8fafc",
                border: `1px solid ${toastStyle.borderColor}`,
                boxShadow: "0 12px 28px rgba(15, 23, 42, 0.36)",
                fontSize: 13,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0, flex: 1 }}>
                <ToastToneIcon tone={toastBanner.tone} color={toastStyle.accentColor} />
                <span style={{ wordBreak: "break-word" }}>{toastBanner.message}</span>
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                {toastBanner.onUndo && (
                  <button
                    type="button"
                    data-testid="mobile-toast-undo-btn"
                    onClick={() => {
                      toastBanner.onUndo?.();
                      dismissToast();
                    }}
                    style={{
                      minHeight: 44,
                      padding: "0 12px",
                      borderRadius: 8,
                      border: "1px solid #38bdf8",
                      backgroundColor: "#0369a1",
                      color: "#ffffff",
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    {toastBanner.undoLabel ?? "Undo"}
                  </button>
                )}

                <button
                  type="button"
                  data-testid="mobile-toast-close-btn"
                  aria-label="Dismiss notification"
                  onClick={dismissToast}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    minWidth: 44,
                    minHeight: 44,
                    padding: 0,
                    borderRadius: 8,
                    border: "1px solid #475569",
                    backgroundColor: "transparent",
                    color: "#f8fafc",
                    cursor: "pointer",
                  }}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </div>
            </output>
          </div>
        )}

        {pendingConfirmDialog && (
          <div
            className="mobile-confirm-backdrop"
            onClick={(event) => {
              if (event.target === event.currentTarget) {
                closeConfirmDialog();
              }
            }}
            style={{
              position: "fixed",
              inset: 0,
              zIndex: 110,
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "center",
              backgroundColor: "rgba(15, 23, 42, 0.64)",
              padding: "16px 12px",
            }}
          >
            <dialog
              open
              className="mobile-confirm-sheet"
              aria-modal="true"
              aria-labelledby="mobile-confirm-dialog-title"
              aria-describedby="mobile-confirm-dialog-desc"
              data-testid="mobile-confirm-dialog"
              style={{
                width: "100%",
                maxWidth: 406,
                margin: 0,
                backgroundColor: "#ffffff",
                color: "#0f172a",
                borderRadius: 14,
                border: "1px solid #cbd5e1",
                padding: "18px 16px 16px",
                boxShadow: "0 20px 44px rgba(15, 23, 42, 0.35)",
              }}
            >
              <h2
                id="mobile-confirm-dialog-title"
                style={{
                  margin: 0,
                  fontSize: 16,
                  fontWeight: 700,
                  color: "#0f172a",
                }}
              >
                {pendingConfirmDialog.title}
              </h2>
              <p
                id="mobile-confirm-dialog-desc"
                style={{
                  margin: "8px 0 16px",
                  fontSize: 13,
                  lineHeight: 1.5,
                  color: "#334155",
                }}
              >
                {pendingConfirmDialog.message}
              </p>

              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: 10,
                }}
              >
                <button
                  type="button"
                  data-testid="mobile-confirm-cancel-btn"
                  onClick={closeConfirmDialog}
                  style={{
                    minHeight: 44,
                    padding: "0 16px",
                    borderRadius: 8,
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#f8fafc",
                    color: "#0f172a",
                    fontSize: 14,
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  {pendingConfirmDialog.cancelLabel ?? "Cancel"}
                </button>

                <button
                  type="button"
                  data-testid="mobile-confirm-accept-btn"
                  onClick={confirmPendingDialog}
                  style={{
                    minHeight: 44,
                    padding: "0 16px",
                    borderRadius: 8,
                    border: "none",
                    backgroundColor: pendingConfirmDialog.destructive ? "#b91c1c" : "#1d4ed8",
                    color: "#ffffff",
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {pendingConfirmDialog.confirmLabel}
                </button>
              </div>
            </dialog>
          </div>
        )}
      </div>
    </div>
  );
}
