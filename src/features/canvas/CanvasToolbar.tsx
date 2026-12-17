import { type ChangeEvent, useEffect, useRef, useState } from "react";
import { computeRemoteAreaGeometry } from "../../engine/index";
import { type CanvasSnapMode, type CanvasTool, useAFSSStore } from "../../store/useAFSSStore";

const TOOL_ITEMS: Array<{ tool: CanvasTool; testId: string; label: string }> = [
  { tool: "SELECT", testId: "canvas-tool-select", label: "Select / Drag" },
  { tool: "ADD_SPRINKLER", testId: "canvas-tool-add-sprinkler", label: "+ Sprinkler" },
  { tool: "ADD_JUNCTION", testId: "canvas-tool-add-junction", label: "+ Junction" },
  { tool: "DRAW_PIPE", testId: "canvas-tool-draw-pipe", label: "Draw Pipe" },
  { tool: "ADD_STANDPIPE", testId: "canvas-tool-add-standpipe", label: "+ Standpipe Valve" },
  { tool: "ADD_PUMP_ROOM", testId: "canvas-tool-add-pump-room", label: "+ Pump Room" },
  { tool: "ADD_CISTERN", testId: "canvas-tool-add-cistern", label: "+ Cistern" },
];

export interface CanvasToolbarProps {
  isModal?: boolean;
}

export function CanvasToolbar({ isModal = false }: CanvasToolbarProps = {}) {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const canvasTool = useAFSSStore((s) => s.canvasTool);
  const canvasSnapMode = useAFSSStore((s) => s.canvasSnapMode);
  const canvasShowFlowArrows = useAFSSStore((s) => s.canvasShowFlowArrows);
  const canvasShowPipeLabels = useAFSSStore((s) => s.canvasShowPipeLabels);
  const canvasShowSpatialFlags = useAFSSStore((s) => s.canvasShowSpatialFlags);
  const canvasShowCoverage = useAFSSStore((s) => s.canvasShowCoverage);
  const canvasUnderlay = useAFSSStore((s) => s.canvasUnderlay);
  const graphUndoStack = useAFSSStore((s) => s.graphUndoStack);
  const graphRedoStack = useAFSSStore((s) => s.graphRedoStack);

  const setCanvasTool = useAFSSStore((s) => s.setCanvasTool);
  const setCanvasSnapMode = useAFSSStore((s) => s.setCanvasSnapMode);
  const setCanvasOverlayToggles = useAFSSStore((s) => s.setCanvasOverlayToggles);
  const toggleCanvasShowCoverage = useAFSSStore((s) => s.toggleCanvasShowCoverage);
  const setCanvasUnderlay = useAFSSStore((s) => s.setCanvasUnderlay);
  const resetNetworkToIdealizedTree = useAFSSStore((s) => s.resetNetworkToIdealizedTree);
  const openIn25DCanvas = useAFSSStore((s) => s.openIn25DCanvas);
  const openCadModal = useAFSSStore((s) => s.openCadModal);
  const closeCadModal = useAFSSStore((s) => s.closeCadModal);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);
  const redoCanvasGraphChange = useAFSSStore((s) => s.redoCanvasGraphChange);
  const isolateRemoteAreaByRadius = useAFSSStore((s) => s.isolateRemoteAreaByRadius);
  const generateAutoLayoutAllZones = useAFSSStore((s) => s.generateAutoLayoutAllZones);
  const setWorkspaceMode = useAFSSStore((s) => s.setWorkspaceMode);

  const isGraph = projectInput.network.kind === "graph";
  const existingEdgeCount = projectInput.network.kind === "graph" ? projectInput.network.edges.length : 0;
  const hasBoundaries =
    projectInput.network.kind === "graph" && (projectInput.network.boundaries?.length ?? 0) > 0;
  const activeSprinklerCount =
    projectInput.network.kind === "graph"
      ? projectInput.network.nodes.filter((n) => n.kind === "SPRINKLER").length
      : 0;
  const remoteN = isGraph ? Math.max(1, computeRemoteAreaGeometry(projectInput).totalOperatingHeadsN) : 0;

  const [isUnderlayOpen, setIsUnderlayOpen] = useState(false);
  const [isViewOptionsOpen, setIsViewOptionsOpen] = useState(false);
  const [confirmAutoLayoutAll, setConfirmAutoLayoutAll] = useState(false);
  const [confirmResetGraph, setConfirmResetGraph] = useState(false);
  const [underlayScaleDraft, setUnderlayScaleDraft] = useState<string>(
    String(canvasUnderlay?.scaleFtPerPx ?? 0.1),
  );

  const underlayScale = canvasUnderlay?.scaleFtPerPx;
  useEffect(() => {
    if (underlayScale !== undefined) {
      setUnderlayScaleDraft(String(underlayScale));
    }
  }, [underlayScale]);

  const viewOptionsContainerRef = useRef<HTMLDivElement>(null);
  const underlayContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isUnderlayOpen && !isViewOptionsOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsUnderlayOpen(false);
        setIsViewOptionsOpen(false);
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (isViewOptionsOpen && !viewOptionsContainerRef.current?.contains(target)) {
        setIsViewOptionsOpen(false);
      }
      if (isUnderlayOpen && !underlayContainerRef.current?.contains(target)) {
        setIsUnderlayOpen(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handlePointerDown);
    };
  }, [isUnderlayOpen, isViewOptionsOpen]);

  const handleUnderlayUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === "string" ? reader.result : "";
      if (!dataUrl) return;
      setCanvasUnderlay({
        name: file.name,
        dataUrl,
        opacity: canvasUnderlay?.opacity ?? 0.35,
        scaleFtPerPx: canvasUnderlay?.scaleFtPerPx ?? 0.1,
        offsetXFt: canvasUnderlay?.offsetXFt ?? -10,
        offsetYFt: canvasUnderlay?.offsetYFt ?? -10,
      });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  };

  const handleResetGraph = () => {
    resetNetworkToIdealizedTree();
    openIn25DCanvas();
    setConfirmResetGraph(false);
  };

  const handleAutoLayoutAllClick = () => {
    if (!isGraph || !hasBoundaries) return;
    if (existingEdgeCount > 0) {
      setConfirmAutoLayoutAll(true);
      setConfirmResetGraph(false);
      return;
    }
    generateAutoLayoutAllZones();
  };

  const handleConfirmAutoLayoutAll = () => {
    generateAutoLayoutAllZones();
    setConfirmAutoLayoutAll(false);
  };

  const isSI = displayUnitSystem === "SI";

  return (
    <div
      data-testid="canvas-toolbar"
      role="toolbar"
      aria-label="2.5D Layout Canvas Tools"
      style={{
        position: "relative",
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "8px",
        padding: "10px 12px",
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
      }}
    >
      {/* Tool Palette Buttons */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
        {TOOL_ITEMS.map((item) => {
          const active = canvasTool === item.tool;
          return (
            <button
              key={item.tool}
              type="button"
              data-testid={item.testId}
              aria-pressed={active}
              onClick={() => setCanvasTool(item.tool)}
              style={{
                padding: "6px 10px",
                fontSize: "12px",
                fontWeight: active ? 700 : 600,
                borderRadius: "6px",
                border: active ? "1.5px solid #0369a1" : "1px solid #cbd5e1",
                backgroundColor: active ? "#e0f2fe" : "#f8fafc",
                color: active ? "#0c4a6e" : "#0f172a",
                cursor: "pointer",
              }}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* View Options Popover, Coverage, Undo/Redo, Underlay Popover, Reset & Modal/Back */}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
        <button
          type="button"
          data-testid="btn-toggle-sprinkler-coverage"
          aria-pressed={canvasShowCoverage}
          onClick={toggleCanvasShowCoverage}
          style={{
            padding: "6px 10px",
            fontSize: "12px",
            fontWeight: canvasShowCoverage ? 700 : 600,
            borderRadius: "6px",
            border: canvasShowCoverage ? "1.5px solid #0369a1" : "1px solid #cbd5e1",
            backgroundColor: canvasShowCoverage ? "#e0f2fe" : "#ffffff",
            color: canvasShowCoverage ? "#0c4a6e" : "#0f172a",
            cursor: "pointer",
          }}
        >
          Sprinkler Coverage
        </button>

        {confirmAutoLayoutAll ? (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <button
              type="button"
              data-testid="btn-confirm-auto-layout-all"
              onClick={handleConfirmAutoLayoutAll}
              style={{
                padding: "6px 10px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border: "1px solid #d97706",
                backgroundColor: "#fffbeb",
                color: "#92400e",
                cursor: "pointer",
              }}
            >
              Confirm Auto-Layout
            </button>
            <button
              type="button"
              data-testid="btn-cancel-auto-layout-all"
              onClick={() => setConfirmAutoLayoutAll(false)}
              style={{
                padding: "6px 8px",
                fontSize: "12px",
                fontWeight: 600,
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="btn-auto-layout-all"
            disabled={!isGraph || !hasBoundaries}
            onClick={handleAutoLayoutAllClick}
            title="Generate NFPA 13 sprinkler heads and piping across all room zones"
            style={{
              padding: "6px 10px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: "1px solid #0284c7",
              backgroundColor: "#f0f9ff",
              color: "#0369a1",
              opacity: !isGraph || !hasBoundaries ? 0.5 : 1,
              cursor: !isGraph || !hasBoundaries ? "not-allowed" : "pointer",
            }}
          >
            Auto-Layout
          </button>
        )}

        {isGraph && activeSprinklerCount > remoteN ? (
          <button
            type="button"
            data-testid="btn-isolate-remote-area"
            onClick={() => isolateRemoteAreaByRadius(remoteN)}
            title={`Flow only the ${remoteN} hydraulically remote heads and set the remaining ${activeSprinklerCount - remoteN} heads to Standby`}
            style={{
              padding: "6px 10px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: "1px solid #0f766e",
              backgroundColor: "#f0fdfa",
              color: "#115e59",
              cursor: "pointer",
            }}
          >
            Isolate Remote Area ({remoteN} Heads)
          </button>
        ) : null}

        <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
          <button
            type="button"
            data-testid="btn-toolbar-undo"
            disabled={graphUndoStack.length === 0}
            onClick={undoCanvasGraphChange}
            title="Undo (Ctrl+Z)"
            style={{
              padding: "6px 9px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              opacity: graphUndoStack.length === 0 ? 0.5 : 1,
              cursor: graphUndoStack.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            Undo
          </button>
          <button
            type="button"
            data-testid="btn-toolbar-redo"
            disabled={graphRedoStack.length === 0}
            onClick={redoCanvasGraphChange}
            title="Redo (Ctrl+Y)"
            style={{
              padding: "6px 9px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#0f172a",
              opacity: graphRedoStack.length === 0 ? 0.5 : 1,
              cursor: graphRedoStack.length === 0 ? "not-allowed" : "pointer",
            }}
          >
            Redo
          </button>
        </div>

        <div ref={viewOptionsContainerRef} style={{ position: "relative" }}>
          <button
            type="button"
            data-testid="btn-canvas-view-options"
            aria-expanded={isViewOptionsOpen}
            onClick={() => {
              setIsViewOptionsOpen((prev) => !prev);
              setIsUnderlayOpen(false);
            }}
            style={{
              padding: "6px 10px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: isViewOptionsOpen ? "1.5px solid #0369a1" : "1px solid #cbd5e1",
              backgroundColor: isViewOptionsOpen ? "#e0f2fe" : "#ffffff",
              color: isViewOptionsOpen ? "#0c4a6e" : "#0f172a",
              cursor: "pointer",
            }}
          >
            View Options
          </button>

          {isViewOptionsOpen ? (
            <dialog
              open
              data-testid="canvas-view-options-popover"
              aria-label="Canvas View Options"
              style={{
                position: "absolute",
                top: "calc(100% + 6px)",
                right: 0,
                left: "auto",
                margin: 0,
                zIndex: 35,
                width: "240px",
                backgroundColor: "#ffffff",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                padding: "12px",
                boxShadow: "0 10px 25px rgba(15, 23, 42, 0.2)",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                fontSize: "12px",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}
              >
                <span style={{ fontWeight: 700, color: "#0f172a" }}>View &amp; Snap Options</span>
                <button
                  type="button"
                  data-testid="btn-close-view-options"
                  aria-label="Close View Options"
                  onClick={() => setIsViewOptionsOpen(false)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#475569",
                    fontWeight: 700,
                    fontSize: "14px",
                    cursor: "pointer",
                    lineHeight: 1,
                    padding: "2px 4px",
                  }}
                >
                  ×
                </button>
              </div>

              <label
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "4px",
                  fontSize: "12px",
                  fontWeight: 600,
                  color: "#334155",
                }}
              >
                <span>Snap Grid</span>
                <select
                  name="canvasSnapMode"
                  data-testid="select-canvas-snap"
                  aria-label="Snap Grid"
                  value={canvasSnapMode}
                  onChange={(e) => setCanvasSnapMode(e.target.value as CanvasSnapMode)}
                  style={{
                    padding: "5px 8px",
                    fontSize: "12px",
                    borderRadius: "6px",
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#ffffff",
                    color: "#0f172a",
                  }}
                >
                  <option value="STANDARD">{isSI ? "Standard (0.50 m)" : "Standard (1.0 ft)"}</option>
                  <option value="FINE">{isSI ? "Fine (0.25 m)" : "Fine (0.5 ft)"}</option>
                  <option value="FREE">Free (No Snap)</option>
                </select>
              </label>

              <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    color: "#0f172a",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    name="canvasShowFlowArrows"
                    data-testid="checkbox-canvas-flow-arrows"
                    checked={canvasShowFlowArrows}
                    onChange={(e) => setCanvasOverlayToggles({ canvasShowFlowArrows: e.target.checked })}
                  />
                  <span>Flow Arrows</span>
                </label>

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    color: "#0f172a",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    name="canvasShowPipeLabels"
                    data-testid="checkbox-canvas-pipe-labels"
                    checked={canvasShowPipeLabels}
                    onChange={(e) => setCanvasOverlayToggles({ canvasShowPipeLabels: e.target.checked })}
                  />
                  <span>Pipe Labels</span>
                </label>

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    color: "#0f172a",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    name="canvasShowSpatialFlags"
                    data-testid="checkbox-canvas-spatial-flags"
                    checked={canvasShowSpatialFlags}
                    onChange={(e) => setCanvasOverlayToggles({ canvasShowSpatialFlags: e.target.checked })}
                  />
                  <span>Spatial Flags</span>
                </label>

                <label
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "6px",
                    fontSize: "12px",
                    color: "#0f172a",
                    cursor: "pointer",
                  }}
                >
                  <input
                    type="checkbox"
                    name="canvasShowCoverage"
                    data-testid="checkbox-canvas-coverage"
                    checked={canvasShowCoverage}
                    onChange={(e) => setCanvasOverlayToggles({ canvasShowCoverage: e.target.checked })}
                  />
                  <span>Sprinkler Coverage</span>
                </label>
              </div>
            </dialog>
          ) : null}
        </div>

        {/* Floorplan Underlay Button + Popover */}
        <div ref={underlayContainerRef} style={{ position: "relative" }}>
          <button
            type="button"
            data-testid="btn-canvas-underlay"
            aria-expanded={isUnderlayOpen}
            onClick={() => {
              setIsUnderlayOpen((prev) => !prev);
              setIsViewOptionsOpen(false);
            }}
            style={{
              padding: "6px 10px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: canvasUnderlay ? "1px solid #0284c7" : "1px solid #cbd5e1",
              backgroundColor: canvasUnderlay ? "#e0f2fe" : "#ffffff",
              color: "#0f172a",
              cursor: "pointer",
            }}
          >
            Floorplan Underlay
          </button>

          {isUnderlayOpen ? (
            <dialog
              open
              data-testid="canvas-underlay-popover"
              aria-label="Floorplan Underlay Controls"
              style={{
                position: "absolute",
                top: "calc(100% + 6px)",
                right: 0,
                left: "auto",
                margin: 0,
                zIndex: 40,
                width: "280px",
                backgroundColor: "#ffffff",
                border: "1px solid #cbd5e1",
                borderRadius: "8px",
                padding: "12px",
                boxShadow: "0 10px 25px rgba(15, 23, 42, 0.2)",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
                fontSize: "12px",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}
              >
                <span style={{ fontWeight: 700, color: "#0f172a" }}>Client-Side Floorplan Underlay</span>
                <button
                  type="button"
                  data-testid="btn-close-underlay"
                  aria-label="Close Floorplan Underlay"
                  onClick={() => setIsUnderlayOpen(false)}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#475569",
                    fontWeight: 700,
                    fontSize: "14px",
                    cursor: "pointer",
                    lineHeight: 1,
                    padding: "2px 4px",
                  }}
                >
                  ×
                </button>
              </div>
              <label style={{ display: "flex", flexDirection: "column", gap: "4px", color: "#334155" }}>
                <span>Upload PNG / JPG / SVG</span>
                <input
                  data-testid="input-canvas-underlay-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/svg+xml"
                  onChange={handleUnderlayUpload}
                  style={{ fontSize: "11px" }}
                />
              </label>

              {canvasUnderlay ? (
                <>
                  <div style={{ fontSize: "11px", color: "#475569", wordBreak: "break-all" }}>
                    Active: {canvasUnderlay.name}
                  </div>
                  <label style={{ display: "flex", flexDirection: "column", gap: "2px", color: "#334155" }}>
                    <span>Opacity ({Math.round(canvasUnderlay.opacity * 100)}%)</span>
                    <input
                      data-testid="input-canvas-underlay-opacity"
                      type="range"
                      min={0.05}
                      max={1}
                      step={0.05}
                      value={canvasUnderlay.opacity}
                      onChange={(e) =>
                        setCanvasUnderlay({
                          ...canvasUnderlay,
                          opacity: Number(e.target.value),
                        })
                      }
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: "2px", color: "#334155" }}>
                    <span>Scale (ft / px)</span>
                    <input
                      data-testid="input-canvas-underlay-scale"
                      type="text"
                      inputMode="decimal"
                      value={underlayScaleDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setUnderlayScaleDraft(raw);
                        if (raw.trim() === "" || raw.endsWith(".")) return;
                        const val = Number(raw);
                        if (Number.isFinite(val) && val >= 0.005 && val <= 5) {
                          setCanvasUnderlay({ ...canvasUnderlay, scaleFtPerPx: val });
                        }
                      }}
                      onBlur={() => {
                        const val = Number(underlayScaleDraft);
                        if (Number.isFinite(val) && val > 0) {
                          const clamped = Math.max(0.005, Math.min(5, val));
                          setCanvasUnderlay({ ...canvasUnderlay, scaleFtPerPx: clamped });
                          setUnderlayScaleDraft(String(clamped));
                        } else {
                          setUnderlayScaleDraft(String(canvasUnderlay.scaleFtPerPx));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      style={{
                        padding: "4px 6px",
                        border: "1px solid #cbd5e1",
                        borderRadius: "4px",
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="btn-canvas-underlay-clear"
                    onClick={() => setCanvasUnderlay(null)}
                    style={{
                      padding: "5px 8px",
                      fontSize: "11px",
                      fontWeight: 600,
                      borderRadius: "5px",
                      border: "1px solid #fca5a5",
                      backgroundColor: "#fef2f2",
                      color: "#991b1b",
                      cursor: "pointer",
                    }}
                  >
                    Remove Underlay
                  </button>
                </>
              ) : null}
            </dialog>
          ) : null}
        </div>

        {confirmResetGraph ? (
          <div style={{ display: "inline-flex", alignItems: "center", gap: "4px" }}>
            <button
              type="button"
              data-testid="btn-confirm-reset-graph"
              onClick={handleResetGraph}
              style={{
                padding: "6px 10px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border: "1px solid #dc2626",
                backgroundColor: "#fef2f2",
                color: "#991b1b",
                cursor: "pointer",
              }}
            >
              Confirm Reset
            </button>
            <button
              type="button"
              data-testid="btn-cancel-reset-graph"
              onClick={() => setConfirmResetGraph(false)}
              style={{
                padding: "6px 8px",
                fontSize: "12px",
                fontWeight: 600,
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                cursor: "pointer",
              }}
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="btn-canvas-reset-graph"
            onClick={() => {
              setConfirmResetGraph(true);
              setConfirmAutoLayoutAll(false);
            }}
            style={{
              padding: "6px 10px",
              fontSize: "12px",
              fontWeight: 600,
              borderRadius: "6px",
              border: "1px solid #cbd5e1",
              backgroundColor: "#ffffff",
              color: "#334155",
              cursor: "pointer",
            }}
          >
            Reset Graph
          </button>
        )}

        {!isModal ? (
          <>
            <button
              type="button"
              data-testid="btn-toolbar-open-25d-modal"
              className="afss-btn-open-editor"
              onClick={() => openCadModal("LAYOUT_25D")}
            >
              Full-Screen CAD
            </button>
            <button
              type="button"
              data-testid="btn-back-to-form"
              onClick={() => {
                closeCadModal();
                setWorkspaceMode("FORM_AND_VERDICT");
              }}
              style={{
                padding: "6px 12px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border: "1px solid #0f172a",
                backgroundColor: "#0f172a",
                color: "#ffffff",
                cursor: "pointer",
              }}
            >
              Back to Form &amp; Verdict
            </button>
          </>
        ) : null}
      </div>
    </div>
  );
}
