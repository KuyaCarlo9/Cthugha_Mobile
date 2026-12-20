import { useState } from "react";
import pipesCatalog from "../../../data/catalogs/pipes.json";
import valvesCatalog from "../../../data/catalogs/valves.json";
import type { NominalPipeSize, PipeMaterialId, ValveAssemblyId } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { UnitNumericInput } from "../UnitNumericInput";

const PAGE_SIZE = 25;

type EdgeFilterMode = "ALL" | "MAINS" | "HIGH_VEL";

const RISER_VALVE_ORDER: ValveAssemblyId[] = [
  "RPZ_BACKFLOW",
  "WET_ALARM_CHECK",
  "DCVA_BACKFLOW",
  "DRY_PIPE_VALVE",
  "BUTTERFLY_OSY_CONTROL",
  "BASKET_STRAINER",
  "OSY_GATE_CV",
  "SWING_CHECK_CV",
  "PRV_PRESSURE_REDUCING",
  "DELUGE_VALVE",
];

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

export function NetworkDagTableEditor() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const lastResult = useAFSSStore((s) => s.lastResult);

  const solvedNominalByEdgeId = new Map<string, NominalPipeSize>();
  const solvedVelocityByEdgeId = new Map<string, number>();
  for (const row of lastResult.payload?.hydraulicSteps ?? []) {
    solvedNominalByEdgeId.set(row.edgeId, row.nominalIn);
    const prevVelocity = solvedVelocityByEdgeId.get(row.edgeId);
    if (prevVelocity === undefined || row.velocityFtPerSec > prevVelocity) {
      solvedVelocityByEdgeId.set(row.edgeId, row.velocityFtPerSec);
    }
  }

  const seedGraphFromIdealizedTree = useAFSSStore((s) => s.seedGraphFromIdealizedTree);
  const resetNetworkToIdealizedTree = useAFSSStore((s) => s.resetNetworkToIdealizedTree);
  const openIn25DCanvas = useAFSSStore((s) => s.openIn25DCanvas);
  const setAutoSizeUnlockedEdges = useAFSSStore((s) => s.setAutoSizeUnlockedEdges);
  const upsizeHighVelocityPipes = useAFSSStore((s) => s.upsizeHighVelocityPipes);
  const toggleRiserValveId = useAFSSStore((s) => s.toggleRiserValveId);
  const updateGraphEdge = useAFSSStore((s) => s.updateGraphEdge);
  const addGraphEdgeFitting = useAFSSStore((s) => s.addGraphEdgeFitting);
  const clearGraphEdgeFittings = useAFSSStore((s) => s.clearGraphEdgeFittings);

  const isSI = displayUnitSystem === "SI";
  const lengthUnit = isSI ? "m" : "ft";
  const isGraphMode = projectInput.network.kind === "graph";
  const riserValves = projectInput.riserValveIds ?? [];

  const [confirmResetTree, setConfirmResetTree] = useState(false);
  const [edgePage, setEdgePage] = useState(0);
  const [edgeFilter, setEdgeFilter] = useState<EdgeFilterMode>("ALL");
  const [edgeSearch, setEdgeSearch] = useState("");

  const allEdges = projectInput.network.kind === "graph" ? projectInput.network.edges : [];
  const velocityCautionFps = projectInput.heuristics.velocityCautionFtPerSec;
  const highVelocityEdgeIds = new Set<string>();
  for (const edge of allEdges) {
    const velocity = solvedVelocityByEdgeId.get(edge.id);
    if (velocity !== undefined && velocity > velocityCautionFps) {
      highVelocityEdgeIds.add(edge.id);
    }
  }
  const normalizedSearch = edgeSearch.trim().toLowerCase();
  const filteredEdges = allEdges.filter((edge) => {
    if (edgeFilter === "MAINS") {
      if (edge.group !== "RISER" && edge.group !== "FEED_MAIN" && edge.group !== "CROSS_MAIN") {
        return false;
      }
    } else if (edgeFilter === "HIGH_VEL") {
      if (!highVelocityEdgeIds.has(edge.id)) {
        return false;
      }
    }

    if (normalizedSearch.length > 0) {
      const matchesId = edge.id.toLowerCase().includes(normalizedSearch);
      const matchesFrom = edge.fromNodeId.toLowerCase().includes(normalizedSearch);
      const matchesTo = edge.toNodeId.toLowerCase().includes(normalizedSearch);
      if (!matchesId && !matchesFrom && !matchesTo) {
        return false;
      }
    }

    return true;
  });

  const totalFiltered = filteredEdges.length;
  const totalPages = Math.max(1, Math.ceil(totalFiltered / PAGE_SIZE));
  const safePage = Math.min(Math.max(0, edgePage), totalPages - 1);
  const startIdx = safePage * PAGE_SIZE;
  const endIdx = Math.min(startIdx + PAGE_SIZE, totalFiltered);
  const pagedEdges = filteredEdges.slice(startIdx, endIdx);

  return (
    <div className="space-y-4">
      {/* Mode Conversion Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          data-testid="btn-seed-graph"
          disabled={isGraphMode}
          onClick={seedGraphFromIdealizedTree}
          className="rounded-md border border-blue-600 bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500"
        >
          Seed Graph from Idealized Tree
        </button>
        {confirmResetTree && isGraphMode ? (
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              data-testid="btn-confirm-reset-idealized"
              onClick={() => {
                resetNetworkToIdealizedTree();
                setConfirmResetTree(false);
              }}
              className="rounded-md border border-red-600 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-900 hover:bg-red-100"
            >
              Confirm Return to Tree
            </button>
            <button
              type="button"
              data-testid="btn-cancel-reset-idealized"
              onClick={() => setConfirmResetTree(false)}
              className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="btn-reset-idealized"
            disabled={!isGraphMode}
            onClick={() => setConfirmResetTree(true)}
            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Return to Idealized Tree
          </button>
        )}
        <button
          type="button"
          data-testid="btn-open-25d-canvas"
          onClick={openIn25DCanvas}
          className="rounded-md border border-sky-600 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
        >
          Open in 2.5D Canvas
        </button>
      </div>

      {/* Auto-Sizer Toggle */}
      <div className="flex items-start gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5">
        <input
          id="tier2-auto-size-edges"
          name="tier2AutoSizeEdges"
          type="checkbox"
          data-testid="checkbox-auto-size-edges"
          checked={Boolean(projectInput.autoSizeUnlockedEdges)}
          onChange={(e) => setAutoSizeUnlockedEdges(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <label htmlFor="tier2-auto-size-edges" className="text-xs font-medium text-slate-800">
          Auto-Size Unlocked Pipes (Iterative Velocity Target: Branch ≤ 20 ft/s, Cross Main ≤ 12 ft/s,
          Feed/Riser ≤ 10 ft/s)
        </label>
      </div>

      {/* Riser Valve Assembly Multi-Select */}
      <fieldset className="space-y-2 rounded-md border border-slate-200 p-2.5">
        <legend className="px-1 text-xs font-semibold text-slate-700">
          Riser Valve &amp; Backflow Assemblies (Replaces +10 psi Heuristic)
        </legend>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {RISER_VALVE_ORDER.map((valveId) => {
            const entry = valvesCatalog.assemblies[valveId];
            const checked = riserValves.includes(valveId);
            const inputId = `tier2-riser-valve-${valveId}`;
            return (
              <div key={valveId} className="flex items-start gap-2">
                <input
                  id={inputId}
                  name={`tier2RiserValve-${valveId}`}
                  type="checkbox"
                  data-testid={`checkbox-riser-valve-${valveId}`}
                  checked={checked}
                  onChange={() => toggleRiserValveId(valveId)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <label htmlFor={inputId} className="text-xs text-slate-700">
                  {entry.label}
                </label>
              </div>
            );
          })}
        </div>
      </fieldset>

      {/* Editable Graph Segment Editor (desktop table, stacks to mobile cards <640px via CSS) */}
      {projectInput.network.kind === "graph" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
            <span className="font-semibold text-slate-800">
              Graph Pipe Segments ({projectInput.network.edges.length} edges)
            </span>
            <span>Exact NFPA 13 Table 28.2.3.1.1 fittings &amp; valve curves</span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="btn-edge-filter-all"
                aria-pressed={edgeFilter === "ALL"}
                onClick={() => {
                  setEdgeFilter("ALL");
                  setEdgePage(0);
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  edgeFilter === "ALL"
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                All
              </button>
              <button
                type="button"
                data-testid="btn-edge-filter-mains"
                aria-pressed={edgeFilter === "MAINS"}
                onClick={() => {
                  setEdgeFilter("MAINS");
                  setEdgePage(0);
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  edgeFilter === "MAINS"
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                Mains &amp; Risers
              </button>
              <button
                type="button"
                data-testid="btn-edge-filter-high-vel"
                aria-pressed={edgeFilter === "HIGH_VEL"}
                onClick={() => {
                  setEdgeFilter("HIGH_VEL");
                  setEdgePage(0);
                }}
                className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                  edgeFilter === "HIGH_VEL"
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                High Velocity
              </button>
              {highVelocityEdgeIds.size > 0 ? (
                <button
                  type="button"
                  data-testid="btn-upsize-high-velocity-pipes"
                  onClick={() => upsizeHighVelocityPipes()}
                  className="rounded-md border border-amber-600 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
                >
                  Upsize High-Velocity Pipes
                </button>
              ) : null}
            </div>
            <input
              id="network-edge-search"
              name="networkEdgeSearch"
              type="search"
              aria-label="Filter by edge or node ID"
              data-testid="input-edge-search"
              value={edgeSearch}
              onChange={(e) => {
                setEdgeSearch(e.target.value);
                setEdgePage(0);
              }}
              placeholder="Filter by edge or node ID..."
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 sm:w-56"
            />
          </div>
          <div
            className="max-h-96 overflow-x-auto overflow-y-auto rounded-md border border-slate-200"
            style={{ maxHeight: "360px", overflow: "auto" }}
          >
            <table data-testid="graph-edge-table" className="min-w-full border-collapse text-xs">
              <thead className="sticky top-0 bg-slate-100 text-left text-slate-700" style={{ zIndex: 5 }}>
                <tr>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">Segment</th>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">Size</th>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">Material</th>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">
                    Length ({lengthUnit})
                  </th>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">Lock</th>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">Fittings</th>
                  <th className="border-b border-slate-200 px-2 py-1.5 font-semibold">Valve Curve</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 bg-white">
                {pagedEdges.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-3 py-4 text-center text-xs text-slate-500">
                      No pipe segments match the current filter.
                    </td>
                  </tr>
                ) : (
                  pagedEdges.map((edge) => {
                    const availSizes = getAvailableNominalSizes(edge.materialId);
                    const elbowCount = edge.fittings.find((f) => f.type === "ELBOW_90")?.count ?? 0;
                    const totalFittings = edge.fittings.reduce((acc, f) => acc + f.count, 0);

                    return (
                      <tr key={edge.id} className="align-middle">
                        <td
                          data-label="Segment"
                          className="whitespace-nowrap px-2 py-1.5 font-medium text-slate-800"
                        >
                          <div>{edge.id}</div>
                          <div className="text-[10px] text-slate-500">
                            {edge.group} ({edge.fromNodeId} → {edge.toNodeId})
                          </div>
                        </td>
                        <td data-label="Size" className="px-2 py-1.5">
                          {(() => {
                            const solvedNominal = solvedNominalByEdgeId.get(edge.id);
                            const isAutoResized =
                              Boolean(projectInput.autoSizeUnlockedEdges) &&
                              !edge.isSizeLocked &&
                              solvedNominal !== undefined &&
                              solvedNominal !== edge.nominalIn;
                            return (
                              <>
                                <select
                                  id={`edge-nominal-${edge.id}`}
                                  name={`edgeNominal-${edge.id}`}
                                  aria-label={`Nominal size for ${edge.id}`}
                                  data-testid={`select-edge-nominal-${edge.id}`}
                                  value={edge.nominalIn}
                                  onChange={(e) =>
                                    updateGraphEdge(edge.id, { nominalIn: e.target.value as NominalPipeSize })
                                  }
                                  className="min-w-[84px] rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-900"
                                >
                                  {availSizes.map((sz) => (
                                    <option key={sz} value={sz}>
                                      {formatEdgeNominal(sz, isSI)}
                                    </option>
                                  ))}
                                </select>
                                {isAutoResized ? (
                                  <div
                                    data-testid={`edge-solved-size-${edge.id}`}
                                    className="mt-0.5 text-[10px] font-semibold text-sky-700"
                                  >
                                    Solved: {formatEdgeNominal(solvedNominal, isSI)}
                                  </div>
                                ) : null}
                              </>
                            );
                          })()}
                        </td>
                        <td data-label="Material" className="px-2 py-1.5">
                          <select
                            id={`edge-material-${edge.id}`}
                            name={`edgeMaterial-${edge.id}`}
                            aria-label={`Material for ${edge.id}`}
                            data-testid={`select-edge-material-${edge.id}`}
                            value={edge.materialId}
                            onChange={(e) =>
                              updateGraphEdge(edge.id, { materialId: e.target.value as PipeMaterialId })
                            }
                            className="min-w-[112px] rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-900"
                          >
                            {EDGE_MATERIALS.map((mat) => (
                              <option key={mat.id} value={mat.id}>
                                {mat.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td data-label={`Length (${lengthUnit})`} className="min-w-[82px] px-2 py-1.5">
                          <UnitNumericInput
                            id={`edge-length-${edge.id}`}
                            name={`edgeLength-${edge.id}`}
                            aria-label={`Length for ${edge.id}`}
                            data-testid={`input-edge-length-${edge.id}`}
                            valueUS={edge.lengthFt}
                            unitCategory="LENGTH_FT"
                            displayUnitSystem={displayUnitSystem}
                            onCommitUS={(val) => {
                              if (val !== undefined && val > 0) {
                                updateGraphEdge(edge.id, { lengthFt: val });
                              }
                            }}
                            minUS={0.1}
                            strictMin
                            maxUS={10000}
                            displayDecimalsSI={2}
                            displayDecimalsUS={1}
                            className="!px-2 !py-1 !text-xs"
                          />
                        </td>
                        <td data-label="Lock" className="px-2 py-1.5 text-center">
                          <input
                            id={`edge-lock-${edge.id}`}
                            type="checkbox"
                            name={`edgeLock-${edge.id}`}
                            aria-label={`Lock size for ${edge.id}`}
                            data-testid={`checkbox-edge-lock-${edge.id}`}
                            checked={edge.isSizeLocked}
                            onChange={(e) => updateGraphEdge(edge.id, { isSizeLocked: e.target.checked })}
                            className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                          />
                        </td>
                        <td data-label="Fittings" className="whitespace-nowrap px-2 py-1.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              data-testid={`btn-add-elbow-${edge.id}`}
                              onClick={() => addGraphEdgeFitting(edge.id, "ELBOW_90", 1)}
                              className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              +90° Ell{elbowCount > 0 ? ` (${elbowCount})` : ""}
                            </button>
                            {totalFittings > 0 ? (
                              <button
                                type="button"
                                aria-label={`Clear fittings on ${edge.id}`}
                                data-testid={`btn-clear-fittings-${edge.id}`}
                                onClick={() => clearGraphEdgeFittings(edge.id)}
                                className="rounded border border-slate-300 bg-white px-1 py-0.5 text-[10px] text-slate-700 hover:bg-slate-100"
                              >
                                ×
                              </button>
                            ) : null}
                          </div>
                        </td>
                        <td data-label="Valve Curve" className="px-2 py-1.5">
                          <select
                            id={`edge-valve-${edge.id}`}
                            name={`edgeValve-${edge.id}`}
                            aria-label={`Valve curve for ${edge.id}`}
                            data-testid={`select-edge-valve-${edge.id}`}
                            value={edge.valveCurveId ?? ""}
                            onChange={(e) =>
                              updateGraphEdge(edge.id, {
                                valveCurveId: e.target.value ? e.target.value : undefined,
                              })
                            }
                            className="min-w-[120px] rounded border border-slate-300 bg-white px-1.5 py-1 text-xs text-slate-900"
                          >
                            <option value="">None</option>
                            {RISER_VALVE_ORDER.map((vId) => (
                              <option key={vId} value={vId}>
                                {valvesCatalog.assemblies[vId].label}
                              </option>
                            ))}
                          </select>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          {totalFiltered > PAGE_SIZE ? (
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
              <span>
                Showing {startIdx + 1}-{endIdx} of {totalFiltered} pipes
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="btn-edge-page-prev"
                  disabled={safePage === 0}
                  onClick={() => setEdgePage((p) => Math.max(0, Math.min(p, totalPages - 1) - 1))}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Prev
                </button>
                <button
                  type="button"
                  data-testid="btn-edge-page-next"
                  disabled={safePage >= totalPages - 1}
                  onClick={() => setEdgePage((p) => Math.min(totalPages - 1, p + 1))}
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Next
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          Currently in Idealized End-Fed Tree mode. Click &ldquo;Seed Graph from Idealized Tree&rdquo; above
          to materialize editable per-segment pipe sizes, fittings, and valve curves.
        </p>
      )}
    </div>
  );
}
