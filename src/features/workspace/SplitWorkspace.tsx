import { AlertTriangle, CheckCircle2, Info, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { GraphNode, RoomPolygon } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { CanvasEditorModal } from "../canvas/CanvasEditorModal";
import { CanvasInspector } from "../canvas/CanvasInspector";
import { CanvasToolbar } from "../canvas/CanvasToolbar";
import { LayoutCanvas25D } from "../canvas/LayoutCanvas25D";
import { RoomPolylineModalEditor, RoomPolylinePreviewCard } from "../canvas/RoomPolylineEditor";
import { ZoneAssemblyModalEditor, ZoneAssemblyPreviewCard } from "../canvas/ZoneAssemblyEditor";
import { evaluateFloorplanCoverage } from "../canvas/sprinklerCoverage";
import { EngineeringDefaultsDrawerL2 } from "../inputs/EngineeringDefaultsDrawerL2";
import { PrimaryInputsL1 } from "../inputs/PrimaryInputsL1";
import { EngineeringProofTabsL3 } from "../outputs/EngineeringProofTabsL3";
import { ExecutiveVerdictCardsL1 } from "../outputs/ExecutiveVerdictCardsL1";
import { GuardrailBanner } from "../outputs/GuardrailBanner";
import { RemoteAreaAndAssumptionsL2 } from "../outputs/RemoteAreaAndAssumptionsL2";
import { SupplyDemandChartL2 } from "../outputs/SupplyDemandChartL2";
import { formatRatedFlow, formatRatedPressure, formatTankVolume } from "../outputs/formatters";

const DESKTOP_BREAKPOINT_PX = 900;

function detectIsMobileViewport(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  if (typeof window.innerWidth === "number" && window.innerWidth > 0) {
    return window.innerWidth < DESKTOP_BREAKPOINT_PX;
  }
  if (typeof window.matchMedia === "function") {
    return window.matchMedia(`(max-width: ${DESKTOP_BREAKPOINT_PX - 1}px)`).matches;
  }
  return false;
}

function computeMiniLayoutViewBox(
  nodes: GraphNode[],
  boundaries: RoomPolygon[],
): {
  minX: number;
  minY: number;
  width: number;
  height: number;
} {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const n of nodes) {
    if (Number.isFinite(n.xFt) && Number.isFinite(n.yFt)) {
      xs.push(n.xFt);
      ys.push(n.yFt);
    }
  }
  for (const b of boundaries) {
    for (const v of b.verticesFt) {
      if (Number.isFinite(v.xFt) && Number.isFinite(v.yFt)) {
        xs.push(v.xFt);
        ys.push(v.yFt);
      }
    }
  }
  if (xs.length === 0 || ys.length === 0) {
    return { minX: -12, minY: -12, width: 84, height: 64 };
  }
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const spanX = Math.max(20, maxX - minX);
  const spanY = Math.max(16, maxY - minY);
  const padX = Math.max(6, spanX * 0.18);
  const padY = Math.max(6, spanY * 0.2);
  return {
    minX: minX - padX,
    minY: minY - padY,
    width: spanX + padX * 2,
    height: spanY + padY * 2,
  };
}

function Layout25DPreviewCard() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const canvasShowCoverage = useAFSSStore((s) => s.canvasShowCoverage);
  const zoneCadMetaById = useAFSSStore((s) => s.zoneCadMetaById);
  const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);

  const toggleCanvasShowCoverage = useAFSSStore((s) => s.toggleCanvasShowCoverage);
  const openCadModal = useAFSSStore((s) => s.openCadModal);

  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const nodes = useMemo(() => (graphNetwork ? graphNetwork.nodes : []), [graphNetwork]);
  const edges = useMemo(() => (graphNetwork ? graphNetwork.edges : []), [graphNetwork]);
  const boundaries = useMemo(() => (graphNetwork ? (graphNetwork.boundaries ?? []) : []), [graphNetwork]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const viewBox = useMemo(() => computeMiniLayoutViewBox(nodes, boundaries), [nodes, boundaries]);
  const coverageEval = useMemo(() => {
    if (!canvasShowCoverage || !graphNetwork) return null;
    return evaluateFloorplanCoverage({
      projectInput,
      lastResult,
      nodes,
      boundaries,
      zoneMetaById: zoneCadMetaById,
      headMetaById: headCadMetaById,
    });
  }, [
    canvasShowCoverage,
    graphNetwork,
    projectInput,
    lastResult,
    nodes,
    boundaries,
    zoneCadMetaById,
    headCadMetaById,
  ]);

  const equipment = lastResult.payload?.equipment;
  const demand = lastResult.payload?.demand;
  const pumpPill = (() => {
    if (lastResult.status === "BLOCK" || !equipment) {
      return "Pump: Pending";
    }
    if (!equipment.firePumpRequired || equipment.municipalEvaluation?.passesWithMargin) {
      return "Municipal Pass";
    }
    return `Pump: ${formatRatedFlow(equipment.ratedFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, displayUnitSystem)}`;
  })();
  const demandPill = demand
    ? `Demand: ${formatRatedFlow(demand.pumpDemandFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(demand.systemDemandPressurePsi, displayUnitSystem)}`
    : `${nodes.length} nodes · ${edges.length} pipes`;

  const strokeUnit = Math.max(0.25, viewBox.width * 0.009);
  const nodeRadius = Math.max(0.45, viewBox.width * 0.015);

  return (
    <section
      data-testid="cad-preview-card-layout-25d"
      className="afss-cad-preview-card"
      aria-label="2.5D Sprinkler and Pipe Layout Preview"
    >
      <div className="afss-cad-preview-card__header">
        <div className="afss-cad-preview-card__title-row">
          <h3 className="afss-cad-preview-card__title">3. 2.5D Sprinkler &amp; Pipe Layout</h3>
          <div className="afss-cad-preview-card__pills">
            <span className="afss-badge afss-badge--sm afss-badge--info">{pumpPill}</span>
            <span className="afss-badge afss-badge--sm afss-badge--neutral">{demandPill}</span>
          </div>
        </div>
      </div>

      <div className="afss-cad-preview-card__svg-wrap">
        <svg
          data-testid="preview-layout-25d-svg"
          viewBox={`${viewBox.minX} ${viewBox.minY} ${viewBox.width} ${viewBox.height}`}
          preserveAspectRatio="xMidYMid meet"
          className="afss-cad-preview-svg"
        >
          <title>2.5D Sprinkler and Pipe Layout Preview</title>
          {boundaries.map((room) => (
            <polygon
              key={`mini-room-${room.id}`}
              points={room.verticesFt.map((v) => `${v.xFt},${v.yFt}`).join(" ")}
              fill="#eff6ff"
              fillOpacity={0.65}
              stroke="#0284c7"
              strokeWidth={strokeUnit}
              strokeDasharray={`${strokeUnit * 2} ${strokeUnit * 1.4}`}
            />
          ))}
          {coverageEval
            ? coverageEval.heads.map((head) =>
                head.orientation === "SIDEWALL" && head.footprintPolygonFt?.length ? (
                  <polygon
                    key={`mini-cov-${head.nodeId}`}
                    points={head.footprintPolygonFt.map((p) => `${p.xFt},${p.yFt}`).join(" ")}
                    fill="#0ea5e9"
                    fillOpacity={0.2}
                    stroke="#0284c7"
                    strokeWidth={strokeUnit * 0.7}
                  />
                ) : (
                  <circle
                    key={`mini-cov-${head.nodeId}`}
                    cx={head.xFt}
                    cy={head.yFt}
                    r={head.effectiveReachFt}
                    fill="#0ea5e9"
                    fillOpacity={0.2}
                    stroke="#0284c7"
                    strokeWidth={strokeUnit * 0.7}
                  />
                ),
              )
            : null}
          {edges.map((edge) => {
            const from = nodeMap.get(edge.fromNodeId);
            const to = nodeMap.get(edge.toNodeId);
            if (!from || !to) return null;
            return (
              <line
                key={`mini-edge-${edge.id}`}
                x1={from.xFt}
                y1={from.yFt}
                x2={to.xFt}
                y2={to.yFt}
                stroke={
                  edge.group === "RISER" ? "#0f766e" : edge.group === "FEED_MAIN" ? "#7c3aed" : "#1d4ed8"
                }
                strokeWidth={strokeUnit * 1.3}
                strokeLinecap="round"
              />
            );
          })}
          {nodes.map((node) => (
            <circle
              key={`mini-node-${node.id}`}
              cx={node.xFt}
              cy={node.yFt}
              r={node.kind === "SPRINKLER" ? nodeRadius : nodeRadius * 0.9}
              fill={
                node.kind === "STANDPIPE_OUTLET"
                  ? "#b91c1c"
                  : node.kind === "PUMP_ROOM"
                    ? "#1d4ed8"
                    : node.kind === "CISTERN"
                      ? "#0e7490"
                      : node.kind === "SPRINKLER"
                        ? "#ffffff"
                        : "#334155"
              }
              stroke="#0369a1"
              strokeWidth={strokeUnit * 0.8}
            />
          ))}
        </svg>
        <p className="afss-cad-preview-hint">
          {nodes.length} nodes · {edges.length} pipes · {boundaries.length}{" "}
          {boundaries.length === 1 ? "zone" : "zones"}
        </p>
      </div>

      <div className="afss-cad-preview-card__footer afss-cad-preview-card__footer--split">
        <button
          type="button"
          data-testid="btn-preview-toggle-coverage"
          aria-pressed={canvasShowCoverage}
          onClick={toggleCanvasShowCoverage}
          className={`afss-cad-mode-btn ${canvasShowCoverage ? "is-active" : ""}`}
        >
          Sprinkler Coverage
        </button>
        <button
          type="button"
          data-testid="btn-open-layout-25d-modal"
          className="afss-btn-open-editor"
          onClick={() => openCadModal("LAYOUT_25D")}
        >
          Open 2.5D Layout Editor
        </button>
      </div>
    </section>
  );
}

export function SplitWorkspace() {
  const [isMobile, setIsMobile] = useState<boolean>(detectIsMobileViewport);
  const layoutModalCancelRef = useRef<(() => boolean) | null>(null);

  const registerLayoutModalCancel = useCallback((fn: () => boolean) => {
    layoutModalCancelRef.current = fn;
  }, []);

  const handleLayoutModalCancelActiveStep = useCallback(() => {
    return layoutModalCancelRef.current?.() ?? false;
  }, []);

  const activeMobileTab = useAFSSStore((s) => s.activeMobileTab);
  const setActiveMobileTab = useAFSSStore((s) => s.setActiveMobileTab);
  const inputReadiness = useAFSSStore((s) => s.inputReadiness);
  const missingFields = useAFSSStore((s) => s.missingFields);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const workspaceMode = useAFSSStore((s) => s.workspaceMode);
  const activeCadModal = useAFSSStore((s) => s.activeCadModal);
  const projectInput = useAFSSStore((s) => s.projectInput);
  const graphUndoStack = useAFSSStore((s) => s.graphUndoStack);
  const graphRedoStack = useAFSSStore((s) => s.graphRedoStack);
  const modalRevertSnapshot = useAFSSStore((s) => s.modalRevertSnapshot);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);
  const redoCanvasGraphChange = useAFSSStore((s) => s.redoCanvasGraphChange);
  const revertCadModalChanges = useAFSSStore((s) => s.revertCadModalChanges);
  const closeCadModal = useAFSSStore((s) => s.closeCadModal);

  useEffect(() => {
    const handleResize = () => {
      setIsMobile(detectIsMobileViewport());
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  if (workspaceMode === "CANVAS_25D") {
    const graphNet = projectInput.network.kind === "graph" ? projectInput.network : null;
    const layoutSubtitle = graphNet
      ? `${graphNet.nodes.length} nodes · ${graphNet.edges.length} pipes · ${graphNet.boundaries?.length ?? 0} zones`
      : undefined;

    return (
      <div
        data-testid="canvas-25d-workspace"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "12px",
          maxWidth: "1600px",
          margin: "0 auto",
          padding: isMobile ? "12px" : "16px",
        }}
      >
        <GuardrailBanner />

        {activeCadModal === "NONE" ? (
          <>
            <div
              className="afss-cad-preview-strip"
              data-testid="cad-preview-cards-strip"
              style={isMobile ? undefined : { gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}
            >
              <RoomPolylinePreviewCard />
              <ZoneAssemblyPreviewCard />
              <Layout25DPreviewCard />
            </div>

            <CanvasToolbar />
            <div className="afss-canvas-workspace-grid">
              <LayoutCanvas25D />
              <CanvasInspector />
            </div>
          </>
        ) : null}

        {activeCadModal === "ROOM_POLYLINE" ? <RoomPolylineModalEditor /> : null}
        {activeCadModal === "ZONE_ASSEMBLY" ? <ZoneAssemblyModalEditor /> : null}
        {activeCadModal === "LAYOUT_25D" ? (
          <CanvasEditorModal
            isOpen
            modalTestId="cad-modal-layout-25d"
            title="2.5D Sprinkler & Pipe Layout CAD Editor"
            contextSubtitle={layoutSubtitle}
            canUndo={graphUndoStack.length > 0}
            canRedo={graphRedoStack.length > 0}
            canRevert={modalRevertSnapshot !== null}
            onUndo={undoCanvasGraphChange}
            onRedo={redoCanvasGraphChange}
            onRevert={revertCadModalChanges}
            onDone={closeCadModal}
            onCancelActiveStep={handleLayoutModalCancelActiveStep}
            toolbarSlot={<CanvasToolbar isModal />}
            inspectorSlot={<CanvasInspector />}
          >
            <LayoutCanvas25D isFullScreenModal onRegisterCancelActiveStep={registerLayoutModalCancel} />
          </CanvasEditorModal>
        ) : null}
      </div>
    );
  }

  const renderMobileStickySummaryBar = () => {
    if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
      return (
        <div
          data-testid="mobile-sticky-verdict-bar"
          style={{
            backgroundColor: "#f0f9ff",
            borderTop: "2px solid #0284c7",
            color: "#0c4a6e",
            padding: "8px 12px",
            fontSize: "12px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px",
              fontWeight: 700,
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            <Info size={16} aria-hidden="true" style={{ flexShrink: 0 }} />
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              Awaiting Required Input ({missingFields.join(", ")})
            </span>
          </div>
          <span style={{ fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}>KPIs: —</span>
        </div>
      );
    }

    if (lastResult.status === "BLOCK" || lastResult.payload === null) {
      const firstBlock = lastResult.flags.find((f) => f.severity === "BLOCK");
      return (
        <div
          data-testid="mobile-sticky-verdict-bar"
          style={{
            backgroundColor: "#fef2f2",
            borderTop: "2px solid #b91c1c",
            color: "#7f1d1d",
            padding: "8px 12px",
            fontSize: "12px",
            display: "flex",
            flexDirection: "column",
            gap: "4px",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <div
            style={{
              display: "flex",
              flexWrap: "nowrap",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
              minWidth: 0,
            }}
          >
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                fontWeight: 700,
                minWidth: 0,
                flex: "1 1 auto",
                overflow: "hidden",
              }}
            >
              <ShieldAlert size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
              <span
                style={{
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                }}
              >
                BLOCK: {firstBlock ? firstBlock.title : "Engineering Boundary Exceeded"}
              </span>
            </span>
            <span style={{ fontWeight: 700, flexShrink: 0 }}>KPIs: —</span>
          </div>
          {activeMobileTab === "INPUTS" ? <GuardrailBanner compact /> : null}
        </div>
      );
    }

    const { equipment } = lastResult.payload;
    const isWarn = lastResult.status === "WARN";
    const pumpSummary = equipment.firePumpRequired
      ? `${formatRatedFlow(equipment.ratedFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, displayUnitSystem)}`
      : "Municipal Pass";
    const tankSummary = formatTankVolume(equipment.tankEffectiveVolumeGal, displayUnitSystem);

    return (
      <div
        data-testid="mobile-sticky-verdict-bar"
        style={{
          backgroundColor: isWarn ? "#fffbeb" : "#f0fdf4",
          borderTop: isWarn ? "2px solid #d97706" : "2px solid #16a34a",
          color: isWarn ? "#78350f" : "#14532d",
          padding: "6px 10px",
          fontSize: "12px",
          display: "flex",
          flexDirection: "column",
          gap: "4px",
          minWidth: 0,
          overflowWrap: "anywhere",
        }}
      >
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "6px",
            minWidth: 0,
            overflowWrap: "anywhere",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "6px",
              fontWeight: 700,
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            {isWarn ? (
              <AlertTriangle size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            ) : (
              <CheckCircle2 size={15} aria-hidden="true" style={{ flexShrink: 0 }} />
            )}
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
              {isWarn ? `WARN (${lastResult.flags.length})` : "OK"}
            </span>
          </span>
          <span style={{ fontWeight: 700, minWidth: 0, overflowWrap: "anywhere" }}>
            Pump: {pumpSummary} · Tank: {tankSummary}
          </span>
        </div>
        {isWarn && activeMobileTab === "INPUTS" ? <GuardrailBanner compact /> : null}
      </div>
    );
  };

  if (isMobile) {
    const switchMobileTab = (tab: "INPUTS" | "VERDICT") => {
      setActiveMobileTab(tab);
      if (typeof window !== "undefined" && typeof window.scrollTo === "function") {
        window.scrollTo({ top: 0 });
      }
    };

    return (
      <div
        data-testid="split-workspace-mobile"
        style={{
          display: "flex",
          flexDirection: "column",
          minHeight: "calc(100vh - 88px)",
          paddingBottom: 0,
        }}
      >
        {activeMobileTab === "INPUTS" ? (
          <div
            data-testid="mobile-pane-inputs"
            style={{
              flex: "1 0 auto",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <PrimaryInputsL1 />
            <EngineeringDefaultsDrawerL2 />
          </div>
        ) : (
          <div
            data-testid="mobile-pane-verdict"
            style={{
              flex: "1 0 auto",
              padding: "12px",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
            }}
          >
            <GuardrailBanner />
            <ExecutiveVerdictCardsL1 />
            <SupplyDemandChartL2 />
            <RemoteAreaAndAssumptionsL2 />
            <EngineeringProofTabsL3 />
          </div>
        )}

        {/* Docked Sticky Verdict Bar + Two-Tab Navigation */}
        <div
          style={{
            position: "sticky",
            bottom: 0,
            zIndex: 40,
            backgroundColor: "#ffffff",
            boxShadow: "0 -2px 10px rgba(15, 23, 42, 0.1)",
          }}
        >
          {renderMobileStickySummaryBar()}

          <nav
            aria-label="Mobile Workspace Navigation"
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              borderTop: "1px solid #cbd5e1",
              backgroundColor: "#0f172a",
            }}
          >
            <button
              type="button"
              data-testid="mobile-tab-inputs"
              aria-current={activeMobileTab === "INPUTS" ? "page" : undefined}
              onClick={() => switchMobileTab("INPUTS")}
              style={{
                padding: "10px 12px",
                fontSize: "13px",
                fontWeight: 700,
                border: "none",
                cursor: "pointer",
                backgroundColor: activeMobileTab === "INPUTS" ? "#0369a1" : "#0f172a",
                color: "#ffffff",
              }}
            >
              Inputs
            </button>
            <button
              type="button"
              data-testid="mobile-tab-verdict"
              aria-current={activeMobileTab === "VERDICT" ? "page" : undefined}
              onClick={() => switchMobileTab("VERDICT")}
              style={{
                padding: "10px 12px",
                fontSize: "13px",
                fontWeight: 700,
                border: "none",
                cursor: "pointer",
                backgroundColor: activeMobileTab === "VERDICT" ? "#0369a1" : "#0f172a",
                color: "#ffffff",
              }}
            >
              Verdict
            </button>
          </nav>
        </div>
      </div>
    );
  }

  // Desktop (>= 900px): 38% Left Pane / 62% Right Pane Split Workspace
  return (
    <div
      data-testid="split-workspace-desktop"
      style={{
        display: "grid",
        gridTemplateColumns: "minmax(0, 38fr) minmax(0, 62fr)",
        alignItems: "start",
        maxWidth: "1600px",
        margin: "0 auto",
        padding: "16px",
        gap: "16px",
      }}
    >
      <div
        data-testid="workspace-left-pane"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          paddingRight: "8px",
        }}
      >
        <PrimaryInputsL1 />
        <EngineeringDefaultsDrawerL2 />
      </div>

      <div
        data-testid="workspace-right-pane"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "14px",
          paddingLeft: "8px",
        }}
      >
        <GuardrailBanner />
        <ExecutiveVerdictCardsL1 />
        <SupplyDemandChartL2 />
        <RemoteAreaAndAssumptionsL2 />
        <EngineeringProofTabsL3 />
      </div>
    </div>
  );
}
