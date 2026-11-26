import { useAFSSStore } from "../../../store/useAFSSStore";
import { formatPipeNominal, formatPressure } from "../../outputs/formatters";

export function GriddedSolverPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setLayout = useAFSSStore((s) => s.setLayout);
  const setCostOptimizeGrid = useAFSSStore((s) => s.setCostOptimizeGrid);
  const seedGriddedNetwork = useAFSSStore((s) => s.seedGriddedNetwork);

  const gridded = lastResult.payload?.griddedSolverSummary;
  const isGraph = projectInput.network.kind === "graph";

  return (
    <div data-testid="tier4-panel-gridded" className="space-y-3 text-xs text-slate-700">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="t4-network-layout" className="block font-semibold text-slate-800">
            Network Hydraulic Topology
          </label>
          <select
            id="t4-network-layout"
            data-testid="select-network-layout"
            value={projectInput.layout}
            onChange={(e) => setLayout(e.target.value as "tree" | "gridded")}
            className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
          >
            <option value="tree">Tree / Branched DAG</option>
            <option value="gridded">Looped / Gridded Matrix (Newton-Raphson)</option>
          </select>
        </div>

        <div className="flex flex-col justify-end gap-2">
          <button
            type="button"
            data-testid="btn-seed-gridded-network"
            onClick={seedGriddedNetwork}
            style={{
              borderRadius: "6px",
              border: "1px solid #075985",
              backgroundColor: "#0369a1",
              color: "#ffffff",
              padding: "6px 12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Seed Closed 2-Loop Gridded Network
          </button>
        </div>
      </div>

      <label className="flex items-center gap-2 font-medium text-slate-800">
        <input
          type="checkbox"
          data-testid="checkbox-cost-optimize-grid"
          checked={projectInput.costOptimizeGrid === true}
          onChange={(e) => setCostOptimizeGrid(e.target.checked)}
          className="h-4 w-4 rounded border-slate-300 text-sky-700"
        />
        <span>Enable Cost-Aware Loop Pipe Optimization (NFPA 13 velocity-constrained downsize)</span>
      </label>

      {projectInput.layout === "gridded" && !isGraph ? (
        <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-amber-900">
          Switch to an explicit Graph or click <strong>Seed Closed 2-Loop Gridded Network</strong> to unlock
          the Newton-Raphson matrix solver (idealized-tree mode blocks gridded mode).
        </div>
      ) : null}

      {gridded ? (
        <div
          data-testid="gridded-solver-status"
          className="grid grid-cols-2 gap-2 rounded border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-3"
        >
          <div>
            <div className="text-[11px] text-slate-500">Convergence</div>
            <div className="font-semibold text-slate-900">
              {gridded.converged ? "CONVERGED" : "UNCONVERGED"} ({gridded.iterations} iter)
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Closed Loops / Max |Σhf|</div>
            <div className="font-semibold text-slate-900">
              {gridded.loopCount} loops · {gridded.maxLoopHeadErrorPsi.toExponential(1)} psi
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Max Node Residual |ΣQ|</div>
            <div className="font-semibold text-slate-900">
              {gridded.maxNodeFlowResidualGpm.toExponential(1)} gpm
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Branch Peaking (§28.2.4.4)</div>
            <div className="font-semibold text-slate-900">
              {gridded.peakingVerified ? "PEAK VERIFIED" : "PENDING"} (shift {gridded.peakShiftOffsetHead})
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Peak System Demand</div>
            <div className="font-semibold text-slate-900">
              {formatPressure(gridded.peakDemandPressurePsi, displayUnitSystem)}
            </div>
          </div>
          <div>
            <div className="text-[11px] text-slate-500">Pipe Cost Index</div>
            <div className="font-semibold text-slate-900">
              {gridded.estimatedPipeCostIndex !== undefined
                ? `${gridded.estimatedPipeCostIndex.toFixed(1)} units`
                : "N/A"}{" "}
              {gridded.costOptimized ? "(Optimized)" : ""}
            </div>
          </div>
        </div>
      ) : null}

      {isGraph && projectInput.network.kind === "graph" ? (
        <div className="text-[11px] text-slate-600">
          Graph has {projectInput.network.nodes.length} nodes, {projectInput.network.edges.length} pipes
          (first edge: {formatPipeNominal(projectInput.network.edges[0]?.nominalIn ?? "2", displayUnitSystem)}
          ).
        </div>
      ) : null}
    </div>
  );
}
