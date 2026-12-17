import { useEffect, useMemo, useState } from "react";
import pipesCatalog from "../../data/catalogs/pipes.json";
import { ft2ToM2 } from "../../engine/units";
import type { NominalPipeSize, PipeMaterialId } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { UnitNumericInput } from "../inputs/UnitNumericInput";
import {
  formatFlow,
  formatLength,
  formatPressure,
  formatRatedFlow,
  formatRatedPressure,
  formatTankVolume,
} from "../outputs/formatters";
import { evaluateFloorplanCoverage, evaluateInstalledSpatialViolations } from "./sprinklerCoverage";
import { computePolygonBounds } from "./svgPointerMath";

const EDGE_MATERIALS: Array<{ id: PipeMaterialId; label: string }> = [
  { id: "BLACK_STEEL_SCH40", label: "Black Steel Sch 40" },
  { id: "BLACK_STEEL_SCH10", label: "Black Steel Sch 10" },
  { id: "GALV_STEEL_SCH40", label: "Galvanized Sch 40" },
  { id: "CPVC_SDR13_5", label: "CPVC SDR 13.5" },
  { id: "COPPER_TYPE_K", label: "Copper Type K" },
  { id: "COPPER_TYPE_L", label: "Copper Type L" },
  { id: "COPPER_TYPE_M", label: "Copper Type M" },
  { id: "DUCTILE_IRON_CL", label: "Ductile Iron CL" },
  { id: "HDPE_DR11", label: "HDPE DR 11" },
];

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

function getAvailableNominalSizes(materialId: PipeMaterialId): NominalPipeSize[] {
  const ids = pipesCatalog.materials[materialId].internalDiametersIn as Record<string, number | undefined>;
  return NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");
}

function formatEdgeNominal(nominalIn: NominalPipeSize, isSI: boolean): string {
  const dnMap = pipesCatalog.materials.BLACK_STEEL_SCH40.dnMm as Record<string, number>;
  const dn = dnMap[nominalIn] ?? "";
  return isSI ? `DN${dn} (${nominalIn}")` : `${nominalIn}" (DN${dn})`;
}

export function CanvasInspector() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const selectedCanvasNodeId = useAFSSStore((s) => s.selectedCanvasNodeId);
  const selectedCanvasEdgeId = useAFSSStore((s) => s.selectedCanvasEdgeId);
  const activeBoundaryId = useAFSSStore((s) => s.activeBoundaryId);
  const zoneCadMetaById = useAFSSStore((s) => s.zoneCadMetaById);
  const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);

  const updateCanvasNode = useAFSSStore((s) => s.updateCanvasNode);
  const deleteCanvasNode = useAFSSStore((s) => s.deleteCanvasNode);
  const updateGraphEdge = useAFSSStore((s) => s.updateGraphEdge);
  const deleteCanvasEdge = useAFSSStore((s) => s.deleteCanvasEdge);
  const updateCanvasBoundary = useAFSSStore((s) => s.updateCanvasBoundary);
  const addDefaultCanvasBoundary = useAFSSStore((s) => s.addDefaultCanvasBoundary);
  const setActiveBoundaryId = useAFSSStore((s) => s.setActiveBoundaryId);
  const setZoneFootprintMode = useAFSSStore((s) => s.setZoneFootprintMode);
  const updateHeadCadMeta = useAFSSStore((s) => s.updateHeadCadMeta);
  const toggleStandbyHead = useAFSSStore((s) => s.toggleStandbyHead);
  const restoreAllStandbyHeads = useAFSSStore((s) => s.restoreAllStandbyHeads);
  const generateAutoLayoutForZone = useAFSSStore((s) => s.generateAutoLayoutForZone);
  const openCadModal = useAFSSStore((s) => s.openCadModal);

  const isSI = displayUnitSystem === "SI";
  const lengthUnit = isSI ? "m" : "ft";
  const graphNetwork = projectInput.network.kind === "graph" ? projectInput.network : null;
  const nodes = graphNetwork ? graphNetwork.nodes : [];
  const edges = graphNetwork ? graphNetwork.edges : [];
  const boundaries = graphNetwork ? (graphNetwork.boundaries ?? []) : [];

  const selectedNode = selectedCanvasNodeId ? nodes.find((n) => n.id === selectedCanvasNodeId) : undefined;
  const selectedEdge = selectedCanvasEdgeId ? edges.find((e) => e.id === selectedCanvasEdgeId) : undefined;
  const activeZone =
    (activeBoundaryId ? boundaries.find((b) => b.id === activeBoundaryId) : undefined) ?? boundaries[0];

  const activeZoneBounds = activeZone
    ? (() => {
        const b = computePolygonBounds(activeZone.verticesFt);
        return {
          widthFt: Math.max(1, b.width),
          lengthFt: Math.max(1, b.height),
        };
      })()
    : null;
  const activeZoneMode = activeZone ? (zoneCadMetaById[activeZone.id]?.footprintMode ?? "BOX") : "BOX";

  const coverageEval = useMemo(() => {
    if (!graphNetwork || selectedNode?.kind !== "SPRINKLER") {
      return null;
    }
    return evaluateFloorplanCoverage({
      projectInput,
      lastResult,
      nodes,
      boundaries,
      zoneMetaById: zoneCadMetaById,
      headMetaById: headCadMetaById,
    });
  }, [
    graphNetwork,
    selectedNode?.kind,
    projectInput,
    lastResult,
    nodes,
    boundaries,
    zoneCadMetaById,
    headCadMetaById,
  ]);

  const selectedHeadCoverage =
    selectedNode?.kind === "SPRINKLER" && coverageEval ? coverageEval.headById[selectedNode.id] : undefined;
  const selectedHeadZoneSummary = selectedHeadCoverage?.zoneId
    ? coverageEval?.zoneById[selectedHeadCoverage.zoneId]
    : coverageEval?.zones[0];

  const [azimuthDraft, setAzimuthDraft] = useState<string>(
    selectedHeadCoverage ? String(Math.round(selectedHeadCoverage.sidewallAzimuthDeg)) : "0",
  );
  const headAzimuthValue = selectedHeadCoverage?.sidewallAzimuthDeg;
  const selectedHeadNodeId = selectedNode?.kind === "SPRINKLER" ? selectedNode.id : undefined;
  useEffect(() => {
    if (selectedHeadNodeId && headAzimuthValue !== undefined) {
      setAzimuthDraft(String(Math.round(headAzimuthValue)));
    }
  }, [selectedHeadNodeId, headAzimuthValue]);

  const detectedEdgeEntry = selectedEdge
    ? lastResult.payload?.autoDetectedFittings?.find((d) => d.edgeId === selectedEdge.id)
    : undefined;

  const equipment = lastResult.payload?.equipment;
  const cisternDimensions = lastResult.payload?.cisternDimensions;
  const standpipeDemand = lastResult.payload?.standpipeDemand;
  const equipmentSummary = lastResult.payload?.canvasEquipmentSummary;
  const spatialViolations = useMemo(
    () =>
      evaluateInstalledSpatialViolations(
        projectInput,
        headCadMetaById,
        lastResult.payload?.spatialViolations ?? [],
      ),
    [projectInput, headCadMetaById, lastResult.payload?.spatialViolations],
  );

  const pumpVerdictText = (() => {
    if (lastResult.status === "BLOCK" || !equipment) {
      return "Blocked / Pending";
    }
    if (equipment.municipalEvaluation?.passesWithMargin) {
      return "Municipal Pass (No Pump)";
    }
    return `${formatRatedFlow(equipment.ratedFlowGpm, displayUnitSystem)} @ ${formatRatedPressure(equipment.ratedNetPressurePsi, displayUnitSystem)}`;
  })();

  const cisternDimText = cisternDimensions
    ? `${formatLength(cisternDimensions.lengthFt, displayUnitSystem)} × ${formatLength(cisternDimensions.widthFt, displayUnitSystem)} × ${formatLength(cisternDimensions.totalDepthFt, displayUnitSystem)}`
    : equipment
      ? formatTankVolume(equipment.tankEffectiveVolumeGal, displayUnitSystem)
      : "—";

  const standpipeText = standpipeDemand
    ? `${formatRatedFlow(standpipeDemand.totalStandpipeFlowGpm, displayUnitSystem)} @ ${formatPressure(standpipeDemand.requiredBasePressurePsi, displayUnitSystem)}`
    : "Disabled";

  const [activeTab, setActiveTab] = useState<"SELECTION" | "ROOM">("SELECTION");

  return (
    <aside
      data-testid="canvas-inspector"
      aria-label="2.5D Layout Inspector and Live Verdict"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "10px",
        backgroundColor: "#ffffff",
        border: "1px solid #cbd5e1",
        borderRadius: "10px",
        padding: "12px",
        fontSize: "12px",
      }}
    >
      <div role="tablist" aria-label="Inspector Tabs" style={{ display: "flex", gap: "6px" }}>
        <button
          type="button"
          role="tab"
          data-testid="inspector-tab-selection"
          aria-selected={activeTab === "SELECTION"}
          onClick={() => setActiveTab("SELECTION")}
          className="afss-inspector-tab"
        >
          Node &amp; Pipe
        </button>
        <button
          type="button"
          role="tab"
          data-testid="inspector-tab-room"
          aria-selected={activeTab === "ROOM"}
          onClick={() => setActiveTab("ROOM")}
          className="afss-inspector-tab"
        >
          Room Boundary
        </button>
      </div>

      {/* Selected Node Inspector */}
      {activeTab === "SELECTION" ? (
        <section
          aria-label="Selected Node Inspector"
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "10px",
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ fontWeight: 700, color: "#0f172a" }}>
              {selectedNode ? `Node: ${selectedNode.id} (${selectedNode.kind})` : "Selected Node"}
            </span>
            {selectedNode ? (
              <button
                type="button"
                data-testid="btn-delete-node"
                disabled={nodes.length <= 2}
                onClick={() => deleteCanvasNode(selectedNode.id)}
                style={{
                  padding: "3px 8px",
                  fontSize: "11px",
                  fontWeight: 600,
                  borderRadius: "5px",
                  border: "1px solid #fca5a5",
                  backgroundColor: "#fef2f2",
                  color: "#991b1b",
                  cursor: nodes.length <= 2 ? "not-allowed" : "pointer",
                }}
              >
                Delete Node
              </button>
            ) : null}
          </div>

          {selectedNode ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                gap: "8px",
              }}
            >
              <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                <label htmlFor="inspector-node-x-input">X ({lengthUnit})</label>
                <UnitNumericInput
                  id="inspector-node-x-input"
                  data-testid="inspector-node-x"
                  aria-label="Node X Coordinate"
                  valueUS={selectedNode.xFt}
                  unitCategory="LENGTH_FT"
                  displayUnitSystem={displayUnitSystem}
                  onCommitUS={(val) => {
                    if (val !== undefined) updateCanvasNode(selectedNode.id, { xFt: val });
                  }}
                  displayDecimalsSI={2}
                  displayDecimalsUS={1}
                  className="!px-2 !py-1 !text-xs"
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                <label htmlFor="inspector-node-y-input">Y ({lengthUnit})</label>
                <UnitNumericInput
                  id="inspector-node-y-input"
                  data-testid="inspector-node-y"
                  aria-label="Node Y Coordinate"
                  valueUS={selectedNode.yFt}
                  unitCategory="LENGTH_FT"
                  displayUnitSystem={displayUnitSystem}
                  onCommitUS={(val) => {
                    if (val !== undefined) updateCanvasNode(selectedNode.id, { yFt: val });
                  }}
                  displayDecimalsSI={2}
                  displayDecimalsUS={1}
                  className="!px-2 !py-1 !text-xs"
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                <label htmlFor="inspector-node-z-input">Z Elevation ({lengthUnit})</label>
                <UnitNumericInput
                  id="inspector-node-z-input"
                  data-testid="inspector-node-z"
                  aria-label="Node Z Elevation"
                  valueUS={selectedNode.zFt}
                  unitCategory="LENGTH_FT"
                  displayUnitSystem={displayUnitSystem}
                  onCommitUS={(val) => {
                    if (val !== undefined) updateCanvasNode(selectedNode.id, { zFt: val });
                  }}
                  displayDecimalsSI={2}
                  displayDecimalsUS={1}
                  className="!px-2 !py-1 !text-xs"
                />
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                <label htmlFor="inspector-node-k-input">K-Factor ({isSI ? "Metric" : "US"})</label>
                <UnitNumericInput
                  id="inspector-node-k-input"
                  data-testid="inspector-node-k"
                  aria-label="Node K-Factor"
                  valueUS={selectedNode.kFactor}
                  unitCategory="K_FACTOR_US"
                  displayUnitSystem={displayUnitSystem}
                  allowEmpty
                  minUS={0.1}
                  strictMin
                  onCommitUS={(val) => {
                    updateCanvasNode(selectedNode.id, { kFactor: val });
                  }}
                  displayDecimalsSI={1}
                  displayDecimalsUS={1}
                  className="!px-2 !py-1 !text-xs"
                />
              </div>
            </div>
          ) : (
            <div style={{ color: "#64748b" }}>Select a node on the canvas to edit X / Y / Z or K-factor.</div>
          )}

          {selectedNode?.kind === "SPRINKLER" && selectedHeadCoverage ? (
            <div
              data-testid="inspector-sprinkler-coverage-card"
              style={{
                marginTop: "4px",
                padding: "8px",
                borderRadius: "6px",
                border: "1px solid #bae6fd",
                backgroundColor: "#ffffff",
                display: "flex",
                flexDirection: "column",
                gap: "6px",
              }}
            >
              <div
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}
              >
                <span style={{ fontWeight: 700, color: "#0f172a" }}>Head Coverage &amp; Clearances</span>
                <span
                  className={`afss-badge afss-badge--sm ${
                    (selectedHeadZoneSummary?.protectedPct ?? 0) >= 90
                      ? "afss-badge--success"
                      : "afss-badge--warn"
                  }`}
                >
                  Protected: {Math.round(selectedHeadZoneSummary?.protectedPct ?? 0)}%
                </span>
              </div>

              <div className="afss-cad-kv-list">
                <div className="afss-cad-kv-row">
                  <span>z_head / H_clear</span>
                  <strong>
                    {formatLength(selectedHeadCoverage.zFt, displayUnitSystem)} /{" "}
                    {formatLength(selectedHeadCoverage.clearDropFt, displayUnitSystem)}
                  </strong>
                </div>
                <div className="afss-cad-kv-row">
                  <span>Solved P_i &amp; Q_i</span>
                  <strong>
                    {formatPressure(selectedHeadCoverage.pressurePsi, displayUnitSystem)} ·{" "}
                    {formatFlow(selectedHeadCoverage.flowGpm, displayUnitSystem)}
                    {selectedHeadCoverage.isSolvedPressure ? "" : " (min)"}
                  </strong>
                </div>
                <div className="afss-cad-kv-row">
                  <span>R_eff &amp; A_wet</span>
                  <strong>
                    {formatLength(selectedHeadCoverage.effectiveReachFt, displayUnitSystem)} ·{" "}
                    {isSI
                      ? `${ft2ToM2(selectedHeadCoverage.wettedAreaFt2).toFixed(1)} m²`
                      : `${selectedHeadCoverage.wettedAreaFt2.toFixed(0)} ft²`}
                  </strong>
                </div>
                <div className="afss-cad-kv-row">
                  <span>NFPA 13 Max (As_max · S_max)</span>
                  <strong>
                    {isSI
                      ? `${ft2ToM2(selectedHeadCoverage.maxAllowedAreaFt2).toFixed(1)} m²`
                      : `${selectedHeadCoverage.maxAllowedAreaFt2.toFixed(0)} ft²`}{" "}
                    · {formatLength(selectedHeadCoverage.maxAllowedSpacingFt, displayUnitSystem)}
                  </strong>
                </div>
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "8px" }}>
                <label style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                  <span>Orientation</span>
                  <select
                    data-testid="inspector-head-orientation"
                    aria-label="Sprinkler Head Orientation"
                    value={
                      headCadMetaById[selectedNode.id]?.orientationOverride ??
                      selectedHeadCoverage.orientation
                    }
                    onChange={(e) =>
                      updateHeadCadMeta(selectedNode.id, {
                        orientationOverride: e.target.value as "PENDENT" | "UPRIGHT" | "SIDEWALL",
                      })
                    }
                    style={{
                      padding: "4px 6px",
                      fontSize: "12px",
                      borderRadius: "5px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#0f172a",
                    }}
                  >
                    <option value="PENDENT">Pendent</option>
                    <option value="UPRIGHT">Upright</option>
                    <option value="SIDEWALL">Sidewall</option>
                  </select>
                </label>

                {selectedHeadCoverage.orientation === "SIDEWALL" ? (
                  <label style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                    <span>Sidewall Azimuth (°)</span>
                    <input
                      data-testid="inspector-head-azimuth"
                      aria-label="Sidewall Spray Azimuth Degrees"
                      type="text"
                      inputMode="decimal"
                      value={azimuthDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setAzimuthDraft(raw);
                        if (raw.trim() === "" || raw === "-" || raw.endsWith(".")) return;
                        const parsed = Number(raw);
                        if (Number.isFinite(parsed)) {
                          updateHeadCadMeta(selectedNode.id, { sidewallAzimuthDeg: parsed });
                        }
                      }}
                      onBlur={() => {
                        const parsed = Number(azimuthDraft);
                        if (Number.isFinite(parsed)) {
                          updateHeadCadMeta(selectedNode.id, { sidewallAzimuthDeg: parsed });
                        } else {
                          setAzimuthDraft(String(Math.round(selectedHeadCoverage.sidewallAzimuthDeg)));
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      style={{
                        padding: "4px 6px",
                        fontSize: "12px",
                        borderRadius: "5px",
                        border: "1px solid #cbd5e1",
                        backgroundColor: "#ffffff",
                        color: "#0f172a",
                      }}
                    />
                  </label>
                ) : null}
              </div>
            </div>
          ) : null}

          {selectedNode &&
          (selectedNode.kind === "SPRINKLER" ||
            (selectedNode.kind === "JUNCTION" && headCadMetaById[selectedNode.id]?.isStandbyHead)) ? (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "8px",
                padding: "8px",
                borderRadius: "6px",
                backgroundColor: selectedNode.kind === "SPRINKLER" ? "#f0f9ff" : "#f8fafc",
                border: selectedNode.kind === "SPRINKLER" ? "1px solid #bae6fd" : "1px dashed #94a3b8",
              }}
            >
              <div style={{ fontSize: "11px", color: "#334155" }}>
                <strong>
                  {selectedNode.kind === "SPRINKLER" ? "Active Flowing Head" : "Standby Head (Non-Flowing)"}
                </strong>
                <div style={{ color: "#64748b", marginTop: "2px" }}>
                  {selectedNode.kind === "SPRINKLER"
                    ? "Included in remote area hydraulic demand."
                    : "Drawn for layout spacing only; excluded from flow."}
                </div>
              </div>
              <button
                type="button"
                data-testid="btn-toggle-standby-head"
                onClick={() => toggleStandbyHead(selectedNode.id)}
                style={{
                  padding: "5px 8px",
                  fontSize: "11px",
                  fontWeight: 600,
                  borderRadius: "6px",
                  border: "1px solid #cbd5e1",
                  backgroundColor: "#ffffff",
                  color: "#0f172a",
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                }}
              >
                {selectedNode.kind === "SPRINKLER" ? "Set Standby" : "Set Flowing"}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Selected Edge Inspector */}
      {activeTab === "SELECTION" ? (
        <section
          aria-label="Selected Pipe Edge Inspector"
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "10px",
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ fontWeight: 700, color: "#0f172a" }}>
              {selectedEdge
                ? `Pipe: ${selectedEdge.id} (${selectedEdge.fromNodeId} → ${selectedEdge.toNodeId})`
                : "Selected Pipe Segment"}
            </span>
            {selectedEdge ? (
              <button
                type="button"
                data-testid="btn-delete-edge"
                disabled={edges.length <= 1}
                onClick={() => deleteCanvasEdge(selectedEdge.id)}
                style={{
                  padding: "3px 8px",
                  fontSize: "11px",
                  fontWeight: 600,
                  borderRadius: "5px",
                  border: "1px solid #fca5a5",
                  backgroundColor: "#fef2f2",
                  color: "#991b1b",
                  cursor: edges.length <= 1 ? "not-allowed" : "pointer",
                }}
              >
                Delete Edge
              </button>
            ) : null}
          </div>

          {selectedEdge ? (
            <>
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
                  gap: "8px",
                }}
              >
                <label style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                  <span>Pipe Group</span>
                  <select
                    name="inspectorEdgeGroup"
                    data-testid="inspector-edge-group"
                    value={selectedEdge.group}
                    onChange={(e) =>
                      updateGraphEdge(selectedEdge.id, {
                        group: e.target.value as "BRANCH" | "CROSS_MAIN" | "FEED_MAIN" | "RISER",
                      })
                    }
                    style={{
                      padding: "5px 6px",
                      fontSize: "12px",
                      borderRadius: "5px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#0f172a",
                    }}
                  >
                    <option value="BRANCH">Branch Line</option>
                    <option value="CROSS_MAIN">Cross Main</option>
                    <option value="FEED_MAIN">Feed Main</option>
                    <option value="RISER">Riser</option>
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                  <span>Nominal Size</span>
                  <select
                    name="inspectorEdgeNominal"
                    data-testid="inspector-edge-nominal"
                    aria-label="Pipe Nominal Size"
                    value={selectedEdge.nominalIn}
                    onChange={(e) =>
                      updateGraphEdge(selectedEdge.id, { nominalIn: e.target.value as NominalPipeSize })
                    }
                    style={{
                      padding: "5px 6px",
                      fontSize: "12px",
                      borderRadius: "5px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#0f172a",
                    }}
                  >
                    {getAvailableNominalSizes(selectedEdge.materialId).map((sz) => (
                      <option key={sz} value={sz}>
                        {formatEdgeNominal(sz, isSI)}
                      </option>
                    ))}
                  </select>
                </label>

                <label style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                  <span>Pipe Material</span>
                  <select
                    name="inspectorEdgeMaterial"
                    data-testid="inspector-edge-material"
                    aria-label="Pipe Material"
                    value={selectedEdge.materialId}
                    onChange={(e) =>
                      updateGraphEdge(selectedEdge.id, { materialId: e.target.value as PipeMaterialId })
                    }
                    style={{
                      padding: "5px 6px",
                      fontSize: "12px",
                      borderRadius: "5px",
                      border: "1px solid #cbd5e1",
                      backgroundColor: "#ffffff",
                      color: "#0f172a",
                    }}
                  >
                    {EDGE_MATERIALS.map((mat) => (
                      <option key={mat.id} value={mat.id}>
                        {mat.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "12px" }}>
                <label
                  style={{ display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    name="inspectorEdgeAutoDetect"
                    data-testid="inspector-edge-autodetect"
                    checked={selectedEdge.autoDetectFittings}
                    onChange={(e) =>
                      updateGraphEdge(selectedEdge.id, { autoDetectFittings: e.target.checked })
                    }
                  />
                  <span>Auto-Detect Fittings</span>
                </label>

                <label
                  style={{ display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    name="inspectorEdge3DLength"
                    data-testid="inspector-edge-3d-length"
                    checked={selectedEdge.use3DGeometryLength ?? true}
                    onChange={(e) =>
                      updateGraphEdge(selectedEdge.id, { use3DGeometryLength: e.target.checked })
                    }
                  />
                  <span>3D Length ({formatLength(selectedEdge.lengthFt, displayUnitSystem)})</span>
                </label>

                <label
                  style={{ display: "inline-flex", alignItems: "center", gap: "4px", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    name="inspectorEdgeLock"
                    data-testid="inspector-edge-lock"
                    checked={selectedEdge.isSizeLocked}
                    onChange={(e) => updateGraphEdge(selectedEdge.id, { isSizeLocked: e.target.checked })}
                  />
                  <span>Lock Size</span>
                </label>
              </div>

              {!(selectedEdge.use3DGeometryLength ?? true) ? (
                <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
                  <label htmlFor="inspector-edge-length-input">Manual Length ({lengthUnit})</label>
                  <UnitNumericInput
                    id="inspector-edge-length-input"
                    data-testid="inspector-edge-length"
                    aria-label="Manual Pipe Segment Length"
                    valueUS={selectedEdge.lengthFt}
                    unitCategory="LENGTH_FT"
                    displayUnitSystem={displayUnitSystem}
                    minUS={0.1}
                    strictMin
                    onCommitUS={(val) => {
                      if (val !== undefined && val > 0) {
                        updateGraphEdge(selectedEdge.id, {
                          lengthFt: val,
                          use3DGeometryLength: false,
                        });
                      }
                    }}
                    displayDecimalsSI={2}
                    displayDecimalsUS={1}
                    className="!px-2 !py-1 !text-xs"
                  />
                </div>
              ) : null}

              {/* Auto-Detected Fitting Pills */}
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "5px" }}>
                <span style={{ fontSize: "11px", fontWeight: 600, color: "#475569" }}>Fittings:</span>
                {detectedEdgeEntry && detectedEdgeEntry.fittings.length > 0 ? (
                  detectedEdgeEntry.fittings.map((f) => (
                    <span
                      key={f.type}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        padding: "2px 7px",
                        borderRadius: "9999px",
                        backgroundColor: "#e0f2fe",
                        border: "1px solid #7dd3fc",
                        color: "#0c4a6e",
                        fontSize: "11px",
                        fontWeight: 600,
                      }}
                    >
                      {f.count}× {f.type}
                    </span>
                  ))
                ) : selectedEdge.fittings.length > 0 ? (
                  selectedEdge.fittings.map((f) => (
                    <span
                      key={f.type}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        padding: "2px 7px",
                        borderRadius: "9999px",
                        backgroundColor: "#f1f5f9",
                        border: "1px solid #cbd5e1",
                        color: "#334155",
                        fontSize: "11px",
                        fontWeight: 600,
                      }}
                    >
                      {f.count}× {f.type}
                    </span>
                  ))
                ) : (
                  <span style={{ fontSize: "11px", color: "#64748b" }}>None</span>
                )}
                {detectedEdgeEntry?.angleDeg !== undefined ? (
                  <span style={{ fontSize: "11px", color: "#475569" }}>
                    ({detectedEdgeEntry.angleDeg.toFixed(1)}° bend)
                  </span>
                ) : null}
              </div>
            </>
          ) : (
            <div style={{ color: "#64748b" }}>
              Click a pipe segment on the canvas to edit size, material, or lock.
            </div>
          )}
        </section>
      ) : null}

      {/* Active Room Boundary Inspector */}
      {activeTab === "ROOM" && activeZone && activeZoneBounds ? (
        <section
          aria-label="Room Boundary Inspector"
          style={{
            border: "1px solid #e2e8f0",
            borderRadius: "8px",
            padding: "10px",
            backgroundColor: "#f8fafc",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
            <span style={{ fontWeight: 700, color: "#0f172a" }}>Zone: {activeZone.label}</span>
            <select
              data-testid="inspector-select-zone"
              aria-label="Active Protected Zone"
              value={activeZone.id}
              onChange={(e) => setActiveBoundaryId(e.target.value)}
              className="afss-cad-mini-select"
            >
              {boundaries.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.label}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}>
            <button
              type="button"
              data-testid="inspector-zone-mode-box"
              aria-pressed={activeZoneMode === "BOX"}
              onClick={() => setZoneFootprintMode(activeZone.id, "BOX")}
              className={`afss-cad-mode-btn ${activeZoneMode === "BOX" ? "is-active" : ""}`}
            >
              Simple Box
            </button>
            <button
              type="button"
              data-testid="inspector-zone-mode-polyline"
              aria-pressed={activeZoneMode === "POLYLINE"}
              onClick={() => setZoneFootprintMode(activeZone.id, "POLYLINE")}
              className={`afss-cad-mode-btn ${activeZoneMode === "POLYLINE" ? "is-active" : ""}`}
            >
              Draw Polyline
            </button>
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: "8px",
            }}
          >
            <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
              <label htmlFor="inspector-boundary-width-input">Width ({lengthUnit})</label>
              <UnitNumericInput
                id="inspector-boundary-width-input"
                data-testid="inspector-boundary-width"
                aria-label="Room Boundary Width"
                valueUS={activeZoneBounds.widthFt}
                unitCategory="LENGTH_FT"
                displayUnitSystem={displayUnitSystem}
                minUS={1}
                onCommitUS={(val) => {
                  if (val !== undefined && val >= 1) {
                    updateCanvasBoundary(activeZone.id, { widthFt: val });
                  }
                }}
                displayDecimalsSI={2}
                displayDecimalsUS={1}
                className="!px-2 !py-1 !text-xs"
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
              <label htmlFor="inspector-boundary-length-input">Length ({lengthUnit})</label>
              <UnitNumericInput
                id="inspector-boundary-length-input"
                data-testid="inspector-boundary-length"
                aria-label="Room Boundary Length"
                valueUS={activeZoneBounds.lengthFt}
                unitCategory="LENGTH_FT"
                displayUnitSystem={displayUnitSystem}
                minUS={1}
                onCommitUS={(val) => {
                  if (val !== undefined && val >= 1) {
                    updateCanvasBoundary(activeZone.id, { heightFt: val });
                  }
                }}
                displayDecimalsSI={2}
                displayDecimalsUS={1}
                className="!px-2 !py-1 !text-xs"
              />
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: "3px", color: "#334155" }}>
              <label htmlFor="inspector-boundary-ceiling-input">Ceiling ({lengthUnit})</label>
              <UnitNumericInput
                id="inspector-boundary-ceiling-input"
                data-testid="inspector-boundary-ceiling"
                aria-label="Room Boundary Ceiling Height"
                valueUS={activeZone.ceilingHeightFt}
                unitCategory="LENGTH_FT"
                displayUnitSystem={displayUnitSystem}
                minUS={1}
                strictMin
                onCommitUS={(val) => {
                  if (val !== undefined && val > 0) {
                    updateCanvasBoundary(activeZone.id, { ceilingHeightFt: val });
                  }
                }}
                displayDecimalsSI={2}
                displayDecimalsUS={1}
                className="!px-2 !py-1 !text-xs"
              />
            </div>
          </div>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
            <button
              type="button"
              data-testid="btn-auto-layout-zone"
              onClick={() => generateAutoLayoutForZone(activeZone.id)}
              title="Generate NFPA 13 sprinkler heads and piping inside this room zone"
              style={{
                padding: "6px 10px",
                fontSize: "12px",
                fontWeight: 600,
                borderRadius: "6px",
                border: "1px solid #0284c7",
                backgroundColor: "#e0f2fe",
                color: "#0c4a6e",
                cursor: "pointer",
              }}
            >
              Auto-Layout Zone
            </button>
            <button
              type="button"
              data-testid="inspector-open-zone-assembly"
              className="afss-btn-open-editor"
              onClick={() => openCadModal("ZONE_ASSEMBLY", activeZone.id)}
            >
              Open Assembly Editor
            </button>
          </div>
        </section>
      ) : activeTab === "ROOM" ? (
        <div
          style={{
            padding: "10px",
            color: "#475569",
            backgroundColor: "#f8fafc",
            borderRadius: "8px",
            border: "1px solid #e2e8f0",
            display: "flex",
            flexDirection: "column",
            gap: "8px",
          }}
        >
          <div>No room boundary defined.</div>
          <button
            type="button"
            data-testid="btn-add-default-boundary"
            onClick={addDefaultCanvasBoundary}
            style={{
              padding: "6px 10px",
              borderRadius: "6px",
              border: "1px solid #0284c7",
              backgroundColor: "#e0f2fe",
              color: "#0c4a6e",
              fontWeight: 600,
              fontSize: "12px",
              cursor: "pointer",
              alignSelf: "flex-start",
            }}
          >
            + Add Default Room Boundary
          </button>
        </div>
      ) : null}

      {/* Live Synced Dashboard Summary & Spatial Red-Flags */}
      <section
        data-testid="canvas-live-verdict"
        aria-label="Live Canvas Engineering Verdict"
        style={{
          border: "1px solid #cbd5e1",
          borderTop: "3px solid #0369a1",
          borderRadius: "8px",
          padding: "10px",
          backgroundColor: "#ffffff",
          display: "flex",
          flexDirection: "column",
          gap: "8px",
        }}
      >
        <div style={{ fontWeight: 700, color: "#0f172a" }}>Live Hydraulic &amp; Equipment Verdict</div>
        {lastResult.status === "BLOCK" || !lastResult.payload ? (
          <div
            data-testid="canvas-verdict-blocked-notice"
            style={{
              padding: "6px 8px",
              borderRadius: "6px",
              backgroundColor: "#fef2f2",
              border: "1px solid #fca5a5",
              color: "#991b1b",
              fontSize: "11px",
              fontWeight: 600,
            }}
          >
            Solver paused due to active BLOCK — placed equipment counts reflect drawn nodes below; fix the
            blocker in the banner to resume live hydraulic results.
          </div>
        ) : null}
        <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "4px", color: "#334155" }}>
          <div>
            <strong>Pump:</strong> {pumpVerdictText}
          </div>
          <div>
            <strong>Cistern L × W × H:</strong> {cisternDimText}
          </div>
          <div>
            <strong>Standpipe Demand:</strong> {standpipeText}
          </div>
          <div>
            <strong>Placed Equipment:</strong> {(() => {
              if (equipmentSummary) {
                return `${equipmentSummary.standpipeOutletIds.length} Standpipe · ${equipmentSummary.pumpRoomNodeIds.length} Pump Room · ${equipmentSummary.cisternNodeIds.length} Cistern · ${equipmentSummary.riserDropEdges.length} 3D Risers/Drops`;
              }
              const spCount = nodes.filter((n) => n.kind === "STANDPIPE_OUTLET").length;
              const prCount = nodes.filter((n) => n.kind === "PUMP_ROOM").length;
              const csCount = nodes.filter((n) => n.kind === "CISTERN").length;
              const nodeById = new Map(nodes.map((n) => [n.id, n]));
              const riserCount = edges.filter((e) => {
                const f = nodeById.get(e.fromNodeId);
                const t = nodeById.get(e.toNodeId);
                return f && t && Math.abs(f.zFt - t.zFt) >= 0.1;
              }).length;
              return `${spCount} Standpipe · ${prCount} Pump Room · ${csCount} Cistern · ${riserCount} 3D Risers/Drops`;
            })()}
          </div>
        </div>

        <div
          data-testid="canvas-red-flag-list"
          aria-label="Spatial Red-Flag Violations"
          style={{
            borderTop: "1px solid #e2e8f0",
            paddingTop: "8px",
            display: "flex",
            flexDirection: "column",
            gap: "6px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "8px",
            }}
          >
            <div style={{ fontWeight: 700, color: spatialViolations.length > 0 ? "#991b1b" : "#166534" }}>
              Spatial Red-Flags ({spatialViolations.length})
            </div>
            {Object.values(headCadMetaById).some((m) => m?.isStandbyHead === true) ? (
              <button
                type="button"
                data-testid="inspector-btn-restore-standby-heads"
                onClick={restoreAllStandbyHeads}
                style={{
                  padding: "3px 7px",
                  fontSize: "11px",
                  fontWeight: 600,
                  borderRadius: "5px",
                  border: "1px solid #b45309",
                  backgroundColor: "#ffffff",
                  color: "#78350f",
                  cursor: "pointer",
                }}
              >
                Restore All Heads
              </button>
            ) : null}
          </div>
          {Object.values(headCadMetaById).some((m) => m?.isStandbyHead === true) ? (
            <div
              style={{
                padding: "5px 7px",
                borderRadius: "5px",
                backgroundColor: "#fef3c7",
                color: "#78350f",
                fontSize: "11px",
              }}
            >
              Standby (STBY) heads are excluded from flow; engine spatial audit checks only active flowing
              heads.
            </div>
          ) : null}
          {spatialViolations.length === 0 ? (
            <div style={{ color: "#15803d" }}>
              All sprinkler spacing &amp; wall clearances pass NFPA 13 rules.
            </div>
          ) : (
            spatialViolations.map((v, idx) => (
              <div
                key={`${v.elementId}-${v.ruleCode}-${idx}`}
                style={{
                  padding: "6px 8px",
                  borderRadius: "6px",
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fca5a5",
                  color: "#7f1d1d",
                }}
              >
                <div style={{ fontWeight: 700 }}>
                  [{v.severity ?? "WARN"}] {v.elementId} · {v.ruleCode}
                </div>
                <div>{v.message}</div>
                {v.citation ? <div style={{ fontSize: "11px", color: "#991b1b" }}>{v.citation}</div> : null}
              </div>
            ))
          )}
        </div>
      </section>
    </aside>
  );
}
