import { type ReactNode, useEffect, useRef } from "react";

export interface CanvasEditorModalProps {
  isOpen: boolean;
  modalTestId: string;
  title: string;
  contextSubtitle?: string;
  canUndo: boolean;
  canRedo: boolean;
  canRevert: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onRevert: () => void;
  onDone: () => void;
  onCancelActiveStep?: () => boolean;
  toolbarSlot?: ReactNode;
  inspectorSlot?: ReactNode;
  children: ReactNode;
}

export function CanvasEditorModal({
  isOpen,
  modalTestId,
  title,
  contextSubtitle,
  canUndo,
  canRedo,
  canRevert,
  onUndo,
  onRedo,
  onRevert,
  onDone,
  onCancelActiveStep,
  toolbarSlot,
  inspectorSlot,
  children,
}: CanvasEditorModalProps) {
  const callbacksRef = useRef({
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onDone,
    onCancelActiveStep,
  });
  callbacksRef.current = {
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    onDone,
    onCancelActiveStep,
  };

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;

    const handler = (e: KeyboardEvent) => {
      const cb = callbacksRef.current;

      if (e.key === "Escape") {
        const canceledActiveStep = cb.onCancelActiveStep?.() ?? false;
        e.preventDefault();
        e.stopPropagation();
        if (!canceledActiveStep) {
          cb.onDone();
        }
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
          (target.tagName === "INPUT" ||
            target.tagName === "SELECT" ||
            target.tagName === "TEXTAREA" ||
            target.isContentEditable),
      );
      if (isEditable || e.altKey) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.stopPropagation();
        if (e.shiftKey) {
          if (cb.canRedo) cb.onRedo();
        } else if (cb.canUndo) {
          cb.onUndo();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "y") {
        e.preventDefault();
        e.stopPropagation();
        if (cb.canRedo) cb.onRedo();
      }
    };

    window.addEventListener("keydown", handler, true);
    return () => {
      window.removeEventListener("keydown", handler, true);
    };
  }, [isOpen]);

  if (!isOpen) {
    return null;
  }

  return (
    <dialog
      open
      className="afss-cad-modal-backdrop"
      data-testid={modalTestId}
      aria-modal="true"
      aria-label={title}
    >
      <div className="afss-cad-modal-shell">
        <header className="afss-cad-modal-topbar">
          <div className="afss-cad-modal-topbar__title-group">
            <h2 className="afss-cad-modal-topbar__title">{title}</h2>
            {contextSubtitle ? (
              <span className="afss-cad-modal-topbar__subtitle">{contextSubtitle}</span>
            ) : null}
            <span className="afss-badge afss-badge--sm afss-badge--success">Auto-Saved Live</span>
          </div>

          <div className="afss-cad-modal-topbar__actions">
            <button
              type="button"
              data-testid="btn-cad-modal-undo"
              onClick={onUndo}
              disabled={!canUndo}
              className="afss-cad-modal-btn"
              title="Undo (Ctrl+Z)"
            >
              Undo
            </button>
            <button
              type="button"
              data-testid="btn-cad-modal-redo"
              onClick={onRedo}
              disabled={!canRedo}
              className="afss-cad-modal-btn"
              title="Redo (Ctrl+Y)"
            >
              Redo
            </button>
            <button
              type="button"
              data-testid="btn-cad-modal-revert"
              onClick={onRevert}
              disabled={!canRevert}
              className="afss-cad-modal-btn afss-cad-modal-btn--warn"
              title="Discard changes made in this editor session"
            >
              Revert
            </button>
            <button
              type="button"
              data-testid="btn-cad-modal-done"
              onClick={onDone}
              className="afss-cad-modal-btn afss-cad-modal-btn--primary"
            >
              Done (Esc)
            </button>
          </div>
        </header>

        {toolbarSlot ? <div className="afss-cad-modal-toolbar">{toolbarSlot}</div> : null}

        <div className="afss-cad-modal-body">
          <div className="afss-cad-modal-stage">{children}</div>
          {inspectorSlot ? <aside className="afss-cad-modal-sidebar">{inspectorSlot}</aside> : null}
        </div>
      </div>
    </dialog>
  );
}
