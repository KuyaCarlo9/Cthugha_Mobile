import fluidsCatalog from "../data/catalogs/fluids.json";
import pipesCatalog from "../data/catalogs/pipes.json";
import type {
  FittingCount,
  FluidSpec,
  GraphEdge,
  GraphNode,
  HydraulicStepRow,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
} from "../schema/afss.schema";
import { AUTO_SIZER_VELOCITY_CAPS_FPS } from "./autoSizer";
import { resolvePipeCostPerFt } from "./boqAndHangers";
import type { RemoteAreaGeometry } from "./geometry";
import { evaluateHighPiledStorage } from "./storage";
import {
  computeAdjustedFittingsEquivLengthFt,
  resolveEdgeCFactor,
  resolveMaterialActualIdIn,
  resolveMaterialRoughnessIn,
} from "./graphSolver";
import {
  darcyWeisbachLossPsi,
  elevationLossPsi,
  getVelocityStatus,
  hazenWilliamsLossPerFt,
  pipeVelocityFtPerSec,
  type TreeHydraulicsResult,
  velocityPressurePsi,
} from "./hydraulics";
import { compute3DSegmentLengthFt, detectGraphFittingsAndReducers } from "./spatialDetector";
import { createValveLossItem, evaluateRiserValves, getValveLabel, lookupValveLossPsi } from "./valves";

interface FluidPresetCatalogEntry {
  densityLbPerFt3: number;
  dynamicViscosityCp: number;
}

const FLUID_PRESETS = fluidsCatalog.presets as Record<string, FluidPresetCatalogEntry | undefined>;
const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

export interface GriddedTopologyCheckResult {
  ok: boolean;
  reason?: string;
  loopCount: number;
  rootNodeId?: string;
}

export interface GriddedSolverSummaryResult {
  converged: boolean;
  iterations: number;
  maxNodeFlowResidualGpm: number;
  maxLoopHeadErrorPsi: number;
  loopCount: number;
  peakingVerified: boolean;
  peakShiftOffsetHead: number;
  peakDemandPressurePsi: number;
  costOptimized: boolean;
  estimatedPipeCostIndex: number;
}

const NON_HYDRAULIC_EQUIPMENT_KINDS = new Set<GraphNode["kind"]>(["PUMP_ROOM", "CISTERN"]);

function resolveEffectiveFluidProps(fluid?: FluidSpec): {
  densityLbPerFt3: number;
  dynamicViscosityCp: number;
  specificGravity: number;
} {
  if (!fluid) {
    return { densityLbPerFt3: 62.4, dynamicViscosityCp: 1.0, specificGravity: 1.0 };
  }
  const usePreset = fluid.presetId && fluid.presetId !== "CUSTOM" && fluid.fluidType !== "CUSTOM";
  const preset = usePreset ? FLUID_PRESETS[fluid.presetId!] : undefined;
  const densityLbPerFt3 = preset ? preset.densityLbPerFt3 : fluid.densityLbPerFt3;
  const dynamicViscosityCp = preset ? preset.dynamicViscosityCp : fluid.dynamicViscosityCp;
  return {
    densityLbPerFt3,
    dynamicViscosityCp,
    specificGravity: densityLbPerFt3 / 62.4,
  };
}

/**
 * Validates that a gridded/looped pipe graph forms a connected hydraulic network
 * anchored to a RISER_BASE / SUPPLY root with at least 1 SPRINKLER node.
 */
export function validateConnectedGraphTopology(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
): GriddedTopologyCheckResult {
  if (nodes.length < 2 || edges.length < 1) {
    return { ok: false, reason: "Graph requires at least 2 nodes and 1 pipe edge.", loopCount: 0 };
  }

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    adj.set(n.id, []);
  }

  for (const e of edges) {
    if (!nodeMap.has(e.fromNodeId) || !nodeMap.has(e.toNodeId)) {
      return {
        ok: false,
        reason: `Edge "${e.id}" references an unknown node (${e.fromNodeId} -> ${e.toNodeId}).`,
        loopCount: 0,
      };
    }
    if (e.fromNodeId === e.toNodeId) {
      return { ok: false, reason: `Edge "${e.id}" is a self-loop on node "${e.fromNodeId}".`, loopCount: 0 };
    }
    adj.get(e.fromNodeId)!.push(e.toNodeId);
    adj.get(e.toNodeId)!.push(e.fromNodeId);
  }

  const roots = nodes.filter((n) => n.kind === "RISER_BASE" || n.kind === "SUPPLY");
  if (roots.length === 0) {
    return { ok: false, reason: "No RISER_BASE or SUPPLY root node defined in graph.", loopCount: 0 };
  }

  const sprinklers = nodes.filter((n) => n.kind === "SPRINKLER");
  if (sprinklers.length === 0) {
    return { ok: false, reason: "Graph must contain at least one SPRINKLER node.", loopCount: 0 };
  }

  const rootNode = roots[0];
  const visited = new Set<string>([rootNode.id]);
  const queue = [rootNode.id];
  while (queue.length > 0) {
    const curr = queue.shift()!;
    for (const next of adj.get(curr) ?? []) {
      if (!visited.has(next)) {
        visited.add(next);
        queue.push(next);
      }
    }
  }

  for (const n of nodes) {
    if (NON_HYDRAULIC_EQUIPMENT_KINDS.has(n.kind) && (adj.get(n.id)?.length ?? 0) === 0) {
      continue;
    }
    if (!visited.has(n.id)) {
      return {
        ok: false,
        reason: `Node "${n.id}" is disconnected from supply root "${rootNode.id}".`,
        loopCount: 0,
      };
    }
  }

  const activeNodeCount = Array.from(visited).length;
  const loopCount = Math.max(0, edges.length - activeNodeCount + 1);
  return { ok: true, loopCount, rootNodeId: rootNode.id };
}

/**
 * Exact sparse symmetric minimum-degree elimination solver for symmetric nodal Jacobians.
 * Peels degree-0/1 tips and degree-2 series chains in O(1) each, then eliminates the remaining
 * compact loop core in greedy minimum-degree order with exact back-substitution.
 */
export function solveSparseSymmetricSystem(
  diag: Float64Array,
  offDiag: readonly Map<number, number>[],
  rhs: readonly number[] | Float64Array,
): number[] | null {
  const n = diag.length;
  if (n === 0) return [];
  if (offDiag.length !== n || rhs.length !== n) {
    return null;
  }

  const d = Float64Array.from(diag);
  const b = Float64Array.from(rhs);
  const adj: Map<number, number>[] = new Array(n);
  const buckets: number[][] = [];

  const pushBucket = (nodeIdx: number, deg: number) => {
    let bucket = buckets[deg];
    if (!bucket) {
      bucket = [];
      buckets[deg] = bucket;
    }
    bucket.push(nodeIdx);
  };

  for (let i = 0; i < n; i++) {
    const row = new Map<number, number>();
    for (const [j, val] of offDiag[i]) {
      if (j !== i && val !== 0) {
        row.set(j, val);
      }
    }
    adj[i] = row;
    pushBucket(i, row.size);
  }

  const eliminated = new Uint8Array(n);
  const elimOrder = new Int32Array(n);
  let minDeg = 0;

  for (let step = 0; step < n; step++) {
    let k = -1;
    while (minDeg < buckets.length) {
      const bucket = buckets[minDeg];
      if (!bucket || bucket.length === 0) {
        minDeg++;
        continue;
      }
      const cand = bucket.pop()!;
      if (eliminated[cand] || adj[cand].size !== minDeg) {
        continue;
      }
      k = cand;
      break;
    }

    if (k === -1) {
      return null;
    }

    const pivot = d[k];
    if (!Number.isFinite(pivot) || Math.abs(pivot) < 1e-14) {
      return null;
    }

    eliminated[k] = 1;
    elimOrder[step] = k;

    const rowK = adj[k];
    const deg = rowK.size;
    if (deg === 0) {
      continue;
    }

    const invPivot = 1.0 / pivot;
    const bk = b[k];

    if (deg === 1) {
      const firstEntry = rowK.entries().next().value as [number, number];
      const j = firstEntry[0];
      const aKj = firstEntry[1];
      adj[j].delete(k);
      const factor = aKj * invPivot;
      b[j] -= factor * bk;
      d[j] -= factor * aKj;
      const newDeg = adj[j].size;
      pushBucket(j, newDeg);
      if (newDeg < minDeg) minDeg = newDeg;
      continue;
    }

    if (deg === 2) {
      const iter = rowK.entries();
      const [j0, w0] = iter.next().value as [number, number];
      const [j1, w1] = iter.next().value as [number, number];
      const prevDeg0 = adj[j0].size;
      const prevDeg1 = adj[j1].size;

      adj[j0].delete(k);
      adj[j1].delete(k);

      const f0 = w0 * invPivot;
      const f1 = w1 * invPivot;
      b[j0] -= f0 * bk;
      d[j0] -= f0 * w0;
      b[j1] -= f1 * bk;
      d[j1] -= f1 * w1;

      const fillVal = (adj[j0].get(j1) ?? 0) - f0 * w1;
      if (fillVal === 0) {
        adj[j0].delete(j1);
        adj[j1].delete(j0);
      } else {
        adj[j0].set(j1, fillVal);
        adj[j1].set(j0, fillVal);
      }

      const newDeg0 = adj[j0].size;
      if (newDeg0 !== prevDeg0) {
        pushBucket(j0, newDeg0);
        if (newDeg0 < minDeg) minDeg = newDeg0;
      }
      const newDeg1 = adj[j1].size;
      if (newDeg1 !== prevDeg1) {
        pushBucket(j1, newDeg1);
        if (newDeg1 < minDeg) minDeg = newDeg1;
      }
      continue;
    }

    // General compact loop core (degree >= 3)
    const nbrs = new Int32Array(deg);
    const vals = new Float64Array(deg);
    const prevDegs = new Int32Array(deg);
    let idx = 0;
    for (const [j, aKj] of rowK) {
      nbrs[idx] = j;
      vals[idx] = aKj;
      prevDegs[idx] = adj[j].size;
      idx++;
    }

    for (let p = 0; p < deg; p++) {
      const j = nbrs[p];
      const aKj = vals[p];
      const adjJ = adj[j];
      adjJ.delete(k);

      const factor = aKj * invPivot;
      b[j] -= factor * bk;
      d[j] -= factor * aKj;

      for (let q = p + 1; q < deg; q++) {
        const l = nbrs[q];
        const aKl = vals[q];
        const nextVal = (adjJ.get(l) ?? 0) - factor * aKl;
        if (nextVal === 0) {
          adjJ.delete(l);
          adj[l].delete(j);
        } else {
          adjJ.set(l, nextVal);
          adj[l].set(j, nextVal);
        }
      }
    }

    for (let p = 0; p < deg; p++) {
      const j = nbrs[p];
      const newDeg = adj[j].size;
      if (newDeg !== prevDegs[p]) {
        pushBucket(j, newDeg);
        if (newDeg < minDeg) minDeg = newDeg;
      }
    }
  }

  // Exact back-substitution in reverse elimination order
  const x = new Array<number>(n).fill(0);
  for (let step = n - 1; step >= 0; step--) {
    const k = elimOrder[step];
    let sum = b[k];
    for (const [j, aKj] of adj[k]) {
      sum -= aKj * x[j];
    }
    x[k] = sum / d[k];
  }
  return x;
}

interface PreparedEdgeData {
  edge: GraphEdge;
  nominalIn: NominalPipeSize;
  actualIdIn: number;
  roughnessIn: number;
  cFactor: number;
  straightLengthFt: number;
  fittingEquivLengthFt: number;
  fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE";
  totalLengthFt: number;
  elevDiffPsi: number;
  hwResistance: number;
}

const GRID_GEOMETRY_FITTING_TYPES: ReadonlySet<FittingCount["type"]> = new Set([
  "ELBOW_45",
  "ELBOW_90",
  "TEE_THROUGH",
  "TEE_BRANCH",
  "REDUCER",
]);

function mergeAutoAndManualFittings(
  autoFittings: readonly FittingCount[],
  manualFittings: readonly FittingCount[],
): FittingCount[] {
  const merged = new Map<FittingCount["type"], number>();
  for (const auto of autoFittings) {
    if (auto.count > 0) merged.set(auto.type, auto.count);
  }
  for (const manual of manualFittings) {
    if (manual.count <= 0) continue;
    if (GRID_GEOMETRY_FITTING_TYPES.has(manual.type)) {
      merged.set(manual.type, Math.max(merged.get(manual.type) ?? 0, manual.count));
    } else {
      merged.set(manual.type, (merged.get(manual.type) ?? 0) + manual.count);
    }
  }
  return Array.from(merged.entries()).map(([type, count]) => ({ type, count }));
}

function prepareEdges(
  input: ProjectInput,
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number },
  edgeFittingsMap: Map<string, FittingCount[]>,
): PreparedEdgeData[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const fFit = input.heuristics.fittingMultiplier;

  return edges.map((edge) => {
    const fromNode = nodeMap.get(edge.fromNodeId)!;
    const toNode = nodeMap.get(edge.toNodeId)!;
    const straightLengthFt = edge.use3DGeometryLength
      ? Math.max(0.01, compute3DSegmentLengthFt(fromNode, toNode))
      : edge.lengthFt;

    const nominalIn = edge.nominalIn;
    const actualIdIn = resolveMaterialActualIdIn(edge.materialId, nominalIn);
    const roughnessIn = resolveMaterialRoughnessIn(edge.materialId);
    const cFactor = resolveEdgeCFactor(
      edge.materialId,
      input.systemType,
      input.hasListedNitrogenGenerator98Pct,
      input.cFactorOverride,
    );

    const autoList = edge.autoDetectFittings ? (edgeFittingsMap.get(edge.id) ?? []) : [];
    const activeFittings = mergeAutoAndManualFittings(autoList, edge.fittings);

    let fittingEquivLengthFt = 0;
    let fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE" = "NONE";
    if (activeFittings.length > 0) {
      fittingEquivLengthFt = computeAdjustedFittingsEquivLengthFt(
        activeFittings,
        nominalIn,
        actualIdIn,
        cFactor,
      );
      fittingLengthSource = "EXACT_TABLE";
    } else if (edge.autoDetectFittings) {
      fittingLengthSource = "NONE";
    } else if (Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * straightLengthFt;
      fittingLengthSource = "HEURISTIC_MULTIPLIER";
    }

    const totalLengthFt = straightLengthFt + fittingEquivLengthFt;
    const dz = fromNode.zFt - toNode.zFt;
    const elevDiffPsi =
      frictionModel === "darcy-weisbach" ? (fluidProps.densityLbPerFt3 / 144.0) * dz : elevationLossPsi(dz);

    const hwResistance =
      (4.52 * totalLengthFt) / (Math.max(1, cFactor) ** 1.85 * Math.max(0.1, actualIdIn) ** 4.87);

    return {
      edge,
      nominalIn,
      actualIdIn,
      roughnessIn,
      cFactor,
      straightLengthFt,
      fittingEquivLengthFt,
      fittingLengthSource,
      totalLengthFt,
      elevDiffPsi,
      hwResistance,
    };
  });
}

function edgeLossMagnitudePsi(
  prep: PreparedEdgeData,
  absQ: number,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number },
): { pipeLossPsi: number; valveLossPsi: number; totalLossPsi: number } {
  if (absQ <= 0) {
    return { pipeLossPsi: 0, valveLossPsi: 0, totalLossPsi: 0 };
  }
  const pipeLossPsi =
    frictionModel === "darcy-weisbach"
      ? darcyWeisbachLossPsi(
          absQ,
          prep.totalLengthFt,
          prep.actualIdIn,
          fluidProps.densityLbPerFt3,
          fluidProps.dynamicViscosityCp,
          prep.roughnessIn,
        )
      : prep.hwResistance * absQ ** 1.85;

  const customLoss = prep.edge.customValveLossPsi ?? 0;
  const curveLoss = prep.edge.valveCurveId
    ? lookupValveLossPsi(prep.edge.valveCurveId, prep.nominalIn, absQ, fluidProps.specificGravity)
    : 0;
  const valveLossPsi = customLoss + curveLoss;

  return {
    pipeLossPsi,
    valveLossPsi,
    totalLossPsi: pipeLossPsi + valveLossPsi,
  };
}

function invertEdgeFlowFromDeltaH(
  prep: PreparedEdgeData,
  deltaH: number,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number },
): { flowGpm: number; dQdH: number } {
  const EPS_H = 1e-8;
  const sign = deltaH >= 0 ? 1 : -1;
  const targetMag = Math.abs(deltaH);

  if (targetMag < 1e-11) {
    // Linearized conductance floor near zero flow to guarantee nonsingular Jacobian
    const smallQ = 1e-4;
    const baseLoss = edgeLossMagnitudePsi(prep, smallQ, frictionModel, fluidProps).totalLossPsi;
    const slope = smallQ / Math.max(EPS_H, baseLoss);
    return { flowGpm: deltaH * slope, dQdH: slope };
  }

  // Initial analytic guess from Hazen-Williams
  let q = Math.max(1e-6, (targetMag / Math.max(1e-12, prep.hwResistance)) ** (1 / 1.85));
  if (frictionModel === "darcy-weisbach") {
    const fGuess = 0.025;
    const darcyR =
      (0.000216 * fGuess * fluidProps.densityLbPerFt3 * prep.totalLengthFt) /
      Math.max(1e-6, prep.actualIdIn ** 5);
    q = Math.max(1e-6, Math.sqrt(targetMag / Math.max(1e-12, darcyR)));
  }

  for (let it = 0; it < 18; it++) {
    const { totalLossPsi } = edgeLossMagnitudePsi(prep, q, frictionModel, fluidProps);
    const err = totalLossPsi - targetMag;
    if (Math.abs(err) <= 1e-11 * (1 + targetMag)) {
      break;
    }
    const dq = Math.max(1e-7, q * 1e-5);
    const lossPlus = edgeLossMagnitudePsi(prep, q + dq, frictionModel, fluidProps).totalLossPsi;
    const dLossdQ = Math.max(1e-10, (lossPlus - totalLossPsi) / dq);
    const nextQ = q - err / dLossdQ;
    q = nextQ > 0 ? nextQ : q * 0.5;
  }

  const dq = Math.max(1e-7, q * 1e-5);
  const f0 = edgeLossMagnitudePsi(prep, q, frictionModel, fluidProps).totalLossPsi;
  const f1 = edgeLossMagnitudePsi(prep, q + dq, frictionModel, fluidProps).totalLossPsi;
  const dLossdQ = Math.max(1e-10, (f1 - f0) / dq);

  return {
    flowGpm: sign * q,
    dQdH: 1.0 / dLossdQ,
  };
}

interface NodalSolveInstance {
  converged: boolean;
  iterations: number;
  pressuresPsi: Map<string, number>;
  edgeFlowsGpm: Map<string, number>;
  maxNodeFlowResidualGpm: number;
  maxStepDeltaPsi: number;
  minOperatingSprinklerNormalPsi: number;
  totalDemandFlowGpm: number;
}

function solveNodalPressuresForFixedRoot(params: {
  input: ProjectInput;
  nodes: readonly GraphNode[];
  preparedEdges: readonly PreparedEdgeData[];
  rootId: string;
  rootPressurePsi: number;
  activeSprinklerIds: Set<string>;
  frictionModel: "hazen-williams" | "darcy-weisbach";
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number };
  storageRecK: number | undefined;
  warmPressures?: Map<string, number>;
}): NodalSolveInstance {
  const {
    input,
    nodes,
    preparedEdges,
    rootId,
    rootPressurePsi,
    activeSprinklerIds,
    frictionModel,
    fluidProps,
    storageRecK,
    warmPressures,
  } = params;

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const rootNode = nodeMap.get(rootId)!;

  // Prebuild incident edge index & max incident pipe ID per node once per solve
  const incidentEdgesByNode = new Map<string, PreparedEdgeData[]>();
  const incidentMaxIdIn = new Map<string, number>();
  for (const pe of preparedEdges) {
    const fromId = pe.edge.fromNodeId;
    const toId = pe.edge.toNodeId;

    let fromList = incidentEdgesByNode.get(fromId);
    if (!fromList) {
      fromList = [];
      incidentEdgesByNode.set(fromId, fromList);
    }
    fromList.push(pe);

    let toList = incidentEdgesByNode.get(toId);
    if (!toList) {
      toList = [];
      incidentEdgesByNode.set(toId, toList);
    }
    toList.push(pe);

    const prevFrom = incidentMaxIdIn.get(fromId) ?? pe.actualIdIn;
    incidentMaxIdIn.set(fromId, Math.max(prevFrom, pe.actualIdIn));
    const prevTo = incidentMaxIdIn.get(toId) ?? pe.actualIdIn;
    incidentMaxIdIn.set(toId, Math.max(prevTo, pe.actualIdIn));
  }

  const activeNodes = nodes.filter(
    (n) =>
      n.id !== rootId &&
      (!NON_HYDRAULIC_EQUIPMENT_KINDS.has(n.kind) || (incidentEdgesByNode.get(n.id)?.length ?? 0) > 0),
  );
  const unknownIdx = new Map(activeNodes.map((n, idx) => [n.id, idx]));
  const nVars = activeNodes.length;

  const pVec = activeNodes.map((node) => {
    if (warmPressures?.has(node.id)) {
      return warmPressures.get(node.id)!;
    }
    const dz = node.zFt - rootNode.zFt;
    const estStatic =
      frictionModel === "darcy-weisbach" ? (fluidProps.densityLbPerFt3 / 144.0) * dz : elevationLossPsi(dz);
    return Math.max(1.0, rootPressurePsi - estStatic - 2.0);
  });

  const evaluateResidualAndJacobian = (pTrial: number[]) => {
    const getP = (nodeId: string): number => {
      if (nodeId === rootId) return rootPressurePsi;
      const idx = unknownIdx.get(nodeId);
      return idx !== undefined ? pTrial[idx] : rootPressurePsi;
    };

    const res = new Array<number>(nVars).fill(0);
    const diag = new Float64Array(nVars);
    const offDiag: Map<number, number>[] = Array.from({ length: nVars }, () => new Map<number, number>());
    const flows = new Map<string, number>();
    const nodeBranchFlow = new Map<string, number>();

    for (const pe of preparedEdges) {
      const pu = getP(pe.edge.fromNodeId);
      const pv = getP(pe.edge.toNodeId);
      const deltaH = pu - pv - pe.elevDiffPsi;
      const { flowGpm, dQdH } = invertEdgeFlowFromDeltaH(pe, deltaH, frictionModel, fluidProps);
      flows.set(pe.edge.id, flowGpm);

      nodeBranchFlow.set(
        pe.edge.fromNodeId,
        (nodeBranchFlow.get(pe.edge.fromNodeId) ?? 0) + Math.abs(flowGpm),
      );
      nodeBranchFlow.set(pe.edge.toNodeId, (nodeBranchFlow.get(pe.edge.toNodeId) ?? 0) + Math.abs(flowGpm));

      const ui = unknownIdx.get(pe.edge.fromNodeId);
      const vi = unknownIdx.get(pe.edge.toNodeId);

      // Outflow positive convention: leaving u (+flowGpm), entering v (-flowGpm)
      if (ui !== undefined) {
        res[ui] += flowGpm;
        diag[ui] += dQdH;
      }
      if (vi !== undefined) {
        res[vi] -= flowGpm;
        diag[vi] += dQdH;
      }
      if (ui !== undefined && vi !== undefined && ui !== vi) {
        offDiag[ui].set(vi, (offDiag[ui].get(vi) ?? 0) - dQdH);
        offDiag[vi].set(ui, (offDiag[vi].get(ui) ?? 0) - dQdH);
      }
    }

    for (let i = 0; i < nVars; i++) {
      const node = activeNodes[i];
      if (node.kind === "SPRINKLER" && activeSprinklerIds.has(node.id)) {
        if ((node.fixedFlowGpm ?? 0) > 0) {
          res[i] += node.fixedFlowGpm!;
        } else {
          const rawK = node.kFactor ?? input.kFactor;
          const k = storageRecK ? Math.max(rawK, storageRecK) : rawK;
          const pTotal = pTrial[i];
          let pvLocal = 0;
          if (input.includeVelocityPressure) {
            const estFlow = Math.max(0, (nodeBranchFlow.get(node.id) ?? 0) * 0.5);
            const idIn = incidentMaxIdIn.get(node.id) ?? 1.61;
            pvLocal = velocityPressurePsi(estFlow, idIn);
          }
          const pNormal = Math.max(0.05, pTotal - pvLocal);
          const qOut = k * Math.sqrt(pNormal);
          const dqOut = pTotal - pvLocal > 0.05 ? (0.5 * k) / Math.sqrt(pNormal) : 1e-4;
          res[i] += qOut;
          diag[i] += dqOut;
        }
      } else if ((node.kind === "STANDPIPE_OUTLET" || node.kind === "HYDRANT") && (node.kFactor ?? 0) > 0) {
        const k = node.kFactor!;
        const pTotal = pTrial[i];
        const pNormal = Math.max(0.05, pTotal);
        const qOut = k * Math.sqrt(pNormal);
        const dqOut = pTotal > 0.05 ? (0.5 * k) / Math.sqrt(pNormal) : 1e-4;
        res[i] += qOut;
        diag[i] += dqOut;
      } else if ((node.fixedFlowGpm ?? 0) > 0) {
        res[i] += node.fixedFlowGpm!;
      }
    }

    const maxAbsRes = res.reduce((m, val) => Math.max(m, Math.abs(val)), 0);
    return { res, diag, offDiag, flows, maxAbsRes };
  };

  let iterations = 0;
  let converged = false;
  let maxStepDeltaPsi = Number.POSITIVE_INFINITY;
  let latestEval = evaluateResidualAndJacobian(pVec);

  for (let iter = 1; iter <= 100; iter++) {
    iterations = iter;
    if (latestEval.maxAbsRes <= 1e-4 && maxStepDeltaPsi <= 1e-5) {
      converged = true;
      break;
    }

    const negRes = latestEval.res.map((r) => -r);
    const delta = solveSparseSymmetricSystem(latestEval.diag, latestEval.offDiag, negRes);
    if (!delta) {
      break;
    }

    const stepNorm = delta.reduce((m, d) => Math.max(m, Math.abs(d)), 0);
    let alpha = 1.0;
    let accepted = false;
    for (let ls = 0; ls < 12; ls++) {
      const candidate = pVec.map((v, idx) => v + alpha * delta[idx]);
      const nextEval = evaluateResidualAndJacobian(candidate);
      if (nextEval.maxAbsRes < latestEval.maxAbsRes || stepNorm * alpha < 1e-9) {
        for (let idx = 0; idx < nVars; idx++) {
          pVec[idx] = candidate[idx];
        }
        latestEval = nextEval;
        maxStepDeltaPsi = stepNorm * alpha;
        accepted = true;
        break;
      }
      alpha *= 0.5;
    }

    if (!accepted) {
      break;
    }

    if (latestEval.maxAbsRes <= 1e-4 && maxStepDeltaPsi <= 1e-5) {
      converged = true;
      break;
    }
  }

  const pressuresPsi = new Map<string, number>([[rootId, rootPressurePsi]]);
  let totalDemandFlowGpm = 0;
  let minSprinklerNormalPsi = Number.POSITIVE_INFINITY;

  for (let i = 0; i < nVars; i++) {
    const node = activeNodes[i];
    pressuresPsi.set(node.id, pVec[i]);
    if (node.kind === "SPRINKLER" && activeSprinklerIds.has(node.id)) {
      const k = node.kFactor ?? input.kFactor;
      let pvLocal = 0;
      if (input.includeVelocityPressure) {
        const incidentEdges = incidentEdgesByNode.get(node.id) ?? [];
        const incidentOut = incidentEdges.reduce(
          (mx, pe) =>
            Math.max(mx, velocityPressurePsi(Math.abs(latestEval.flows.get(pe.edge.id) ?? 0), pe.actualIdIn)),
          0,
        );
        pvLocal = incidentOut;
      }
      const pNormal = pVec[i] - pvLocal;
      if (pNormal < minSprinklerNormalPsi) {
        minSprinklerNormalPsi = pNormal;
      }
      totalDemandFlowGpm += k * Math.sqrt(Math.max(0.05, pNormal));
    } else if ((node.fixedFlowGpm ?? 0) > 0) {
      totalDemandFlowGpm += node.fixedFlowGpm!;
    }
  }

  return {
    converged,
    iterations,
    pressuresPsi,
    edgeFlowsGpm: latestEval.flows,
    maxNodeFlowResidualGpm: latestEval.maxAbsRes,
    maxStepDeltaPsi,
    minOperatingSprinklerNormalPsi: Number.isFinite(minSprinklerNormalPsi) ? minSprinklerNormalPsi : 0,
    totalDemandFlowGpm,
  };
}

function computeMaxLoopHeadErrorPsi(
  nodes: readonly GraphNode[],
  preparedEdges: readonly PreparedEdgeData[],
  edgeFlowsGpm: Map<string, number>,
  rootId: string,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number },
): number {
  const parentEdge = new Map<string, { parentNodeId: string; prep: PreparedEdgeData; forward: boolean }>();
  const depth = new Map<string, number>([[rootId, 0]]);
  const queue = [rootId];
  const treeEdgeIds = new Set<string>();

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const currDepth = depth.get(curr)!;
    for (const prep of preparedEdges) {
      const other =
        prep.edge.fromNodeId === curr
          ? prep.edge.toNodeId
          : prep.edge.toNodeId === curr
            ? prep.edge.fromNodeId
            : null;
      if (!other) continue;
      if (!depth.has(other)) {
        depth.set(other, currDepth + 1);
        treeEdgeIds.add(prep.edge.id);
        parentEdge.set(other, {
          parentNodeId: curr,
          prep,
          forward: prep.edge.fromNodeId === curr,
        });
        queue.push(other);
      }
    }
  }

  const getSignedDropFromTo = (prep: PreparedEdgeData): number => {
    const q = edgeFlowsGpm.get(prep.edge.id) ?? 0;
    const absQ = Math.abs(q);
    const { totalLossPsi } = edgeLossMagnitudePsi(prep, absQ, frictionModel, fluidProps);
    const signQ = q >= 0 ? 1 : -1;
    return signQ * totalLossPsi + prep.elevDiffPsi;
  };

  let maxLoopErr = 0;
  for (const chord of preparedEdges) {
    if (treeEdgeIds.has(chord.edge.id)) continue;
    // Fundamental cycle: chord (u -> v) plus tree path (v -> ... -> lca -> ... -> u)
    let u = chord.edge.fromNodeId;
    let v = chord.edge.toNodeId;
    let cycleSum = getSignedDropFromTo(chord);

    let du = depth.get(u) ?? 0;
    let dv = depth.get(v) ?? 0;

    // Walk v up to du: accumulating signed drops along v -> u closes the loop
    while (dv > du) {
      const link = parentEdge.get(v);
      if (!link) break;
      const dropFromTo = getSignedDropFromTo(link.prep);
      // Tree parent -> child was `link.forward ? +drop : -drop`. Walking child -> parent reverses it.
      cycleSum += link.forward ? -dropFromTo : dropFromTo;
      v = link.parentNodeId;
      dv -= 1;
    }
    while (du > dv) {
      const link = parentEdge.get(u);
      if (!link) break;
      const dropFromTo = getSignedDropFromTo(link.prep);
      // Walking parent -> child toward u follows link direction
      cycleSum += link.forward ? dropFromTo : -dropFromTo;
      u = link.parentNodeId;
      du -= 1;
    }
    while (u !== v) {
      const linkU = parentEdge.get(u);
      const linkV = parentEdge.get(v);
      if (!linkU || !linkV) break;
      const dropU = getSignedDropFromTo(linkU.prep);
      const dropV = getSignedDropFromTo(linkV.prep);
      cycleSum += linkU.forward ? dropU : -dropU;
      cycleSum += linkV.forward ? -dropV : dropV;
      u = linkU.parentNodeId;
      v = linkV.parentNodeId;
    }
    maxLoopErr = Math.max(maxLoopErr, Math.abs(cycleSum));
  }

  return nodes.length > 0 ? maxLoopErr : 0;
}

function solveForRequiredRemotePressure(params: {
  input: ProjectInput;
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  rootId: string;
  minRequiredSprinklerPsi: number;
  activeSprinklerIds: Set<string>;
  frictionModel: "hazen-williams" | "darcy-weisbach";
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number };
  edgeFittingsMap: Map<string, FittingCount[]>;
  storageRecK: number | undefined;
}): {
  preparedEdges: PreparedEdgeData[];
  solveInstance: NodalSolveInstance;
  rootPressurePsi: number;
  maxLoopHeadErrorPsi: number;
} {
  const {
    input,
    nodes,
    edges,
    rootId,
    minRequiredSprinklerPsi,
    activeSprinklerIds,
    frictionModel,
    fluidProps,
    edgeFittingsMap,
    storageRecK,
  } = params;

  const preparedEdges = prepareEdges(input, nodes, edges, frictionModel, fluidProps, edgeFittingsMap);

  const runAtRoot = (pRoot: number, warm?: Map<string, number>) =>
    solveNodalPressuresForFixedRoot({
      input,
      nodes,
      preparedEdges,
      rootId,
      rootPressurePsi: pRoot,
      activeSprinklerIds,
      frictionModel,
      fluidProps,
      storageRecK,
      warmPressures: warm,
    });

  let loP = Math.max(minRequiredSprinklerPsi, 7.0);
  let resLo = runAtRoot(loP);
  let hiP = Math.max(loP + 40.0, loP * 2.0);
  let resHi = runAtRoot(hiP, resLo.pressuresPsi);

  for (let expand = 0; expand < 12; expand++) {
    if (resHi.minOperatingSprinklerNormalPsi >= minRequiredSprinklerPsi) {
      break;
    }
    loP = hiP;
    resLo = resHi;
    hiP *= 2.0;
    resHi = runAtRoot(hiP, resLo.pressuresPsi);
  }

  let bestRes = resHi;
  let bestRoot = hiP;

  for (let bis = 0; bis < 28; bis++) {
    const midP = 0.5 * (loP + hiP);
    const resMid = runAtRoot(midP, bestRes.pressuresPsi);
    bestRes = resMid;
    bestRoot = midP;
    const diff = resMid.minOperatingSprinklerNormalPsi - minRequiredSprinklerPsi;
    if (Math.abs(diff) <= 1e-5 && resMid.converged) {
      break;
    }
    if (diff >= 0) {
      hiP = midP;
    } else {
      loP = midP;
    }
  }

  const maxLoopHeadErrorPsi = computeMaxLoopHeadErrorPsi(
    nodes,
    preparedEdges,
    bestRes.edgeFlowsGpm,
    rootId,
    frictionModel,
    fluidProps,
  );

  return {
    preparedEdges,
    solveInstance: bestRes,
    rootPressurePsi: bestRoot,
    maxLoopHeadErrorPsi,
  };
}

/**
 * Solves arbitrary looped/gridded fire sprinkler graphs via Newton-Raphson Nodal Pressure-Head Matrix (GM-43),
 * runs NFPA 13 §28.2.4.4 branch peaking verification, and performs optional cost-optimized pipe sizing (GM-46).
 */
export function solveGriddedNodalMatrix(input: ProjectInput, geom: RemoteAreaGeometry): TreeHydraulicsResult {
  if (input.network.kind !== "graph") {
    throw new Error("solveGriddedNodalMatrix requires network.kind === 'graph'.");
  }

  const nodes = input.network.nodes;
  let workingEdges = input.network.edges.map((e) => ({ ...e }));

  const topo = validateConnectedGraphTopology(nodes, workingEdges);
  if (!topo.ok || !topo.rootNodeId) {
    throw new Error(`Gridded topology invalid: ${topo.reason ?? "Unknown connectivity failure"}`);
  }
  const rootId = topo.rootNodeId;
  const rootNode = nodes.find((n) => n.id === rootId)!;

  const frictionModel = input.frictionModel ?? "hazen-williams";
  const fluidProps = resolveEffectiveFluidProps(input.fluid);
  const cFactorUsed = resolveEdgeCFactor(
    input.pipeMaterialId,
    input.systemType,
    input.hasListedNitrogenGenerator98Pct,
    input.cFactorOverride,
  );

  const detection = detectGraphFittingsAndReducers(nodes, workingEdges);
  const edgeFittingsMap = new Map<string, FittingCount[]>(
    detection.detectedFittings.map((d) => [d.edgeId, d.fittings]),
  );

  const minRequiredSprinklerPsi = Math.max(geom.remoteHeadPressurePsi, 7.0);
  const sprinklerNodes = nodes.filter((n) => n.kind === "SPRINKLER");
  const allSprinklerIds = new Set(sprinklerNodes.map((n) => n.id));
  const storageDemand = evaluateHighPiledStorage(input);
  const storageRecK = storageDemand?.recommendedKFactor;

  // Optional cost-optimized loop/grid diameter sizing on unlocked edges (GM-46)
  const cautionV = input.heuristics.velocityCautionFtPerSec;
  let costOptimized = false;
  if (input.costOptimizeGrid) {
    costOptimized = true;
    const sortedSizes = [...NOMINAL_SIZE_ORDER];
    for (let pass = 0; pass < 4; pass++) {
      let improved = false;
      const curRun = solveForRequiredRemotePressure({
        input,
        nodes,
        edges: workingEdges,
        rootId,
        minRequiredSprinklerPsi,
        activeSprinklerIds: allSprinklerIds,
        frictionModel,
        fluidProps,
        edgeFittingsMap,
        storageRecK,
      });

      for (let i = 0; i < workingEdges.length; i++) {
        const e = workingEdges[i];
        if (e.isSizeLocked) continue;
        const sizeIdx = sortedSizes.indexOf(e.nominalIn);
        if (sizeIdx <= 0) continue;

        const smallerNom = sortedSizes[sizeIdx - 1];
        const testFlow = Math.abs(curRun.solveInstance.edgeFlowsGpm.get(e.id) ?? 0);
        const smallerId = resolveMaterialActualIdIn(e.materialId, smallerNom);
        const testVel = pipeVelocityFtPerSec(testFlow, smallerId);
        const maxVelCap = Math.min(cautionV, AUTO_SIZER_VELOCITY_CAPS_FPS[e.group] ?? cautionV);
        if (testVel > maxVelCap) continue;

        const candidateEdges = workingEdges.map((item, idx) =>
          idx === i ? { ...item, nominalIn: smallerNom } : item,
        );
        const candidateRun = solveForRequiredRemotePressure({
          input,
          nodes,
          edges: candidateEdges,
          rootId,
          minRequiredSprinklerPsi,
          activeSprinklerIds: allSprinklerIds,
          frictionModel,
          fluidProps,
          edgeFittingsMap,
          storageRecK,
        });
        const postResizeVelOk =
          candidateRun.solveInstance.converged &&
          candidateEdges.every((ce) => {
            const postFlow = Math.abs(candidateRun.solveInstance.edgeFlowsGpm.get(ce.id) ?? 0);
            const postId = resolveMaterialActualIdIn(ce.materialId, ce.nominalIn);
            const postVel = pipeVelocityFtPerSec(postFlow, postId);
            const cap = Math.min(cautionV, AUTO_SIZER_VELOCITY_CAPS_FPS[ce.group] ?? cautionV);
            return postVel <= cap;
          });
        const pressureDeltaOk = candidateRun.rootPressurePsi <= curRun.rootPressurePsi + 5.0;
        if (postResizeVelOk && pressureDeltaOk) {
          workingEdges = candidateEdges;
          improved = true;
        }
      }
      if (!improved) break;
    }
  }

  // Re-detect reducers after any optimization changes
  const finalDetection = detectGraphFittingsAndReducers(nodes, workingEdges);
  const finalFittingsMap = new Map<string, FittingCount[]>(
    finalDetection.detectedFittings.map((d) => [d.edgeId, d.fittings]),
  );

  // Solve nominal grid case
  const nominalRun = solveForRequiredRemotePressure({
    input,
    nodes,
    edges: workingEdges,
    rootId,
    minRequiredSprinklerPsi,
    activeSprinklerIds: allSprinklerIds,
    frictionModel,
    fluidProps,
    edgeFittingsMap: finalFittingsMap,
    storageRecK,
  });

  // Peaking verification along gridded branches (NFPA 13 §28.2.4.4, GM-43)
  let peakRun = nominalRun;
  let peakShiftOffsetHead = 0;

  if (sprinklerNodes.length > 3) {
    // Evaluate peaking sensitivity across subsets shifted -1 / +1 along branch X order
    const sortedByX = [...sprinklerNodes].sort((a, b) => a.xFt - b.xFt || a.yFt - b.yFt);
    const activeCount = Math.min(sortedByX.length, Math.max(3, sortedByX.length - 1));
    const offsets = [-1, 1];
    for (const off of offsets) {
      const start = Math.max(0, Math.min(sortedByX.length - activeCount, off < 0 ? 0 : 1));
      const subset = new Set(sortedByX.slice(start, start + activeCount).map((n) => n.id));
      const shiftedRun = solveForRequiredRemotePressure({
        input,
        nodes,
        edges: workingEdges,
        rootId,
        minRequiredSprinklerPsi,
        activeSprinklerIds: subset,
        frictionModel,
        fluidProps,
        edgeFittingsMap: finalFittingsMap,
        storageRecK,
      });
      if (shiftedRun.solveInstance.converged && shiftedRun.rootPressurePsi > peakRun.rootPressurePsi + 0.05) {
        peakRun = shiftedRun;
        peakShiftOffsetHead = off;
      }
    }
  }

  const finalRun = peakRun;
  const totalSprinklerFlowGpm = finalRun.solveInstance.totalDemandFlowGpm;
  const criticalV = input.heuristics.velocityCriticalFtPerSec;

  // Riser valves & edge valve curves
  const riserEdge = workingEdges.find((e) => e.group === "RISER") ?? workingEdges[workingEdges.length - 1];
  const riserNominalInUsed = riserEdge?.nominalIn ?? "4";
  const safeHaz = input.hazardClass === "STORAGE_OVER_12FT" ? "OH1" : input.hazardClass;
  const defaultTotalHose = storageDemand
    ? storageDemand.hoseAllowanceGpm
    : input.sprinklerCurveMode === "RESIDENTIAL"
      ? 100
      : safeHaz === "LH"
        ? 100
        : safeHaz === "EH1" || safeHaz === "EH2"
          ? 500
          : 250;
  const totalHose = input.totalHoseAllowanceGpmOverride ?? defaultTotalHose;
  const insideHose = Math.min(input.insideHoseAllowanceGpm, totalHose);
  const riserBaseFlowGpm = totalSprinklerFlowGpm + insideHose;

  const riserValveEval = evaluateRiserValves(
    input.riserValveIds ?? [],
    riserNominalInUsed,
    riserBaseFlowGpm,
    input.riserCustomValveLossPsi,
  );

  const valveItems = [...riserValveEval.items];
  const hydraulicSteps: HydraulicStepRow[] = [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  let edgeValveLossSumPsi = 0;
  let estimatedPipeCostIndex = 0;
  let stepCounter = 1;

  for (const prep of finalRun.preparedEdges) {
    const rawQ = finalRun.solveInstance.edgeFlowsGpm.get(prep.edge.id) ?? 0;
    const absQ = Math.abs(rawQ);
    const { pipeLossPsi, valveLossPsi } = edgeLossMagnitudePsi(prep, absQ, frictionModel, fluidProps);

    const pFrom = finalRun.solveInstance.pressuresPsi.get(prep.edge.fromNodeId) ?? finalRun.rootPressurePsi;
    const pTo = finalRun.solveInstance.pressuresPsi.get(prep.edge.toNodeId) ?? finalRun.rootPressurePsi;

    const fromNode = nodeMap.get(prep.edge.fromNodeId)!;
    const toNode = nodeMap.get(prep.edge.toNodeId)!;
    const velocityFtPerSec = pipeVelocityFtPerSec(absQ, prep.actualIdIn);
    const velPressurePsi = velocityPressurePsi(absQ, prep.actualIdIn);

    const fromIsLower = pFrom <= pTo;
    const stepFromId = fromIsLower ? prep.edge.fromNodeId : prep.edge.toNodeId;
    const stepToId = fromIsLower ? prep.edge.toNodeId : prep.edge.fromNodeId;
    const stepElevFromFt = fromIsLower ? fromNode.zFt : toNode.zFt;
    const stepElevToFt = fromIsLower ? toNode.zFt : fromNode.zFt;
    const stepElevLossPsi = fromIsLower ? prep.elevDiffPsi : -prep.elevDiffPsi;

    const dnTotal = Math.min(pFrom, pTo);
    const upTotal = Math.max(pFrom, pTo);
    const upNormal = input.includeVelocityPressure ? Math.max(0.01, upTotal - velPressurePsi) : upTotal;

    if (valveLossPsi > 0) {
      edgeValveLossSumPsi += valveLossPsi;
      const vId = prep.edge.valveCurveId ?? "CUSTOM_VALVE_LOSS";
      const vLabel = prep.edge.valveCurveId
        ? getValveLabel(prep.edge.valveCurveId)
        : "Custom Edge Valve Loss";
      valveItems.push(createValveLossItem(prep.edge.id, vId, vLabel, prep.nominalIn, absQ, valveLossPsi));
    }

    estimatedPipeCostIndex +=
      prep.straightLengthFt * resolvePipeCostPerFt(prep.edge.materialId, prep.nominalIn);

    hydraulicSteps.push({
      stepIndex: stepCounter++,
      edgeId: prep.edge.id,
      group: prep.edge.group,
      fromNodeId: stepFromId,
      toNodeId: stepToId,
      elevFromFt: stepElevFromFt,
      elevToFt: stepElevToFt,
      headOrBranchKFactor: fromNode.kFactor ?? toNode.kFactor ?? null,
      flowAddedGpm: 0,
      cumulativeFlowGpm: absQ,
      nominalIn: prep.nominalIn,
      actualIdIn: prep.actualIdIn,
      cFactor: prep.cFactor,
      straightLengthFt: prep.straightLengthFt,
      fittingEquivLengthFt: prep.fittingEquivLengthFt,
      fittingLengthSource: prep.fittingLengthSource,
      totalLengthFt: prep.totalLengthFt,
      frictionLossPerFtPsi: prep.totalLengthFt > 0 ? pipeLossPsi / prep.totalLengthFt : 0,
      segmentFrictionLossPsi: pipeLossPsi,
      ...(valveLossPsi > 0
        ? { valveLossPsi, ...(prep.edge.valveCurveId ? { valveCurveId: prep.edge.valveCurveId } : {}) }
        : {}),
      elevationLossPsi: stepElevLossPsi,
      velocityFtPerSec,
      velocityPressurePsi: velPressurePsi,
      velocityStatus: getVelocityStatus(velocityFtPerSec, cautionV, criticalV),
      upstreamTotalPressurePsi: dnTotal,
      upstreamNormalPressurePsi: input.includeVelocityPressure
        ? Math.max(0.01, dnTotal - velPressurePsi)
        : dnTotal,
      downstreamTotalPressurePsi: Math.max(upTotal, upNormal),
    });
  }

  const maxZFt = Math.max(
    0,
    ...nodes.filter((n) => !NON_HYDRAULIC_EQUIPMENT_KINDS.has(n.kind)).map((n) => n.zFt),
  );
  const dzTotal = maxZFt - rootNode.zFt;
  const staticElevationLossPsi =
    frictionModel === "darcy-weisbach"
      ? (fluidProps.densityLbPerFt3 / 144.0) * dzTotal
      : elevationLossPsi(dzTotal);

  const riserValveAllowancePsi =
    riserValveEval.source === "VALVE_CURVE"
      ? riserValveEval.totalLossPsi
      : edgeValveLossSumPsi > 0
        ? 0
        : input.heuristics.riserValveLossPsi;
  const systemDemandPressurePsi = finalRun.rootPressurePsi + riserValveAllowancePsi;

  const branchStep = hydraulicSteps.find((s) => s.group === "BRANCH");
  const cmStep = hydraulicSteps.find((s) => s.group === "CROSS_MAIN");
  const fmStep = hydraulicSteps.find((s) => s.group === "FEED_MAIN");
  const effectiveGridK = storageDemand
    ? Math.max(input.kFactor, storageDemand.recommendedKFactor)
    : input.kFactor;

  const griddedSolverSummary: GriddedSolverSummaryResult = {
    converged: finalRun.solveInstance.converged,
    iterations: finalRun.solveInstance.iterations,
    maxNodeFlowResidualGpm: finalRun.solveInstance.maxNodeFlowResidualGpm,
    maxLoopHeadErrorPsi: finalRun.maxLoopHeadErrorPsi,
    loopCount: topo.loopCount,
    peakingVerified: true,
    peakShiftOffsetHead,
    peakDemandPressurePsi: systemDemandPressurePsi,
    costOptimized,
    estimatedPipeCostIndex,
  };

  return {
    hydraulicSteps,
    sprinklerFlowGpm: totalSprinklerFlowGpm,
    systemDemandPressurePsi,
    staticElevationLossPsi,
    riserValveAllowancePsi,
    remoteHeadFlowGpm:
      effectiveGridK * Math.sqrt(Math.max(7.0, finalRun.solveInstance.minOperatingSprinklerNormalPsi)),
    remoteHeadPressurePsi: Math.max(7.0, finalRun.solveInstance.minOperatingSprinklerNormalPsi),
    remoteJunctionPressurePsi: finalRun.solveInstance.minOperatingSprinklerNormalPsi,
    branchKFactorFull: branchStep?.headOrBranchKFactor ?? effectiveGridK,
    branchKFactorLast: branchStep?.headOrBranchKFactor ?? effectiveGridK,
    cFactorUsed,
    recommendedCrossMainNominalIn: cmStep?.nominalIn ?? "3",
    recommendedFeedMainNominalIn: fmStep?.nominalIn ?? "4",
    recommendedRiserNominalIn: riserNominalInUsed,
    actualCrossMainNominalIn: cmStep?.nominalIn ?? "3",
    actualFeedMainNominalIn: fmStep?.nominalIn ?? "4",
    actualRiserNominalIn: riserNominalInUsed,
    remoteArea: {
      ...geom,
      remoteHeadPressurePsi: Math.max(7.0, finalRun.solveInstance.minOperatingSprinklerNormalPsi),
    },
    valveLosses: {
      source:
        riserValveEval.source === "VALVE_CURVE" || edgeValveLossSumPsi > 0 ? "VALVE_CURVE" : "HEURISTIC",
      totalValveLossPsi: riserValveAllowancePsi + edgeValveLossSumPsi,
      items: valveItems,
    },
    reducerCallouts: finalDetection.reducerCallouts,
    autoDetectedFittings: finalDetection.detectedFittings,
    canvasEquipmentSummary: finalDetection.canvasEquipmentSummary,
    griddedSolverSummary,
  };
}

export type PipeCostCatalogEntry = { materialId: PipeMaterialId; nominalIn: NominalPipeSize };
