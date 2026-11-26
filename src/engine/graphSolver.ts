import fluidsCatalog from "../data/catalogs/fluids.json";
import pipesCatalog from "../data/catalogs/pipes.json";
import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type {
  CanvasEquipmentSummary,
  DetectedEdgeFittings,
  FittingCount,
  GraphEdge,
  GraphNode,
  HazardClass,
  HydraulicStepRow,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
  ReducerCallout,
  ValveLossBreakdownItem,
} from "../schema/afss.schema";
import {
  darcyWeisbachLossPsi,
  elevationLossPsi,
  getVelocityStatus,
  hazenWilliamsLossPerFt,
  pipeVelocityFtPerSec,
  sprinklerDischargeFlowGpm,
  velocityPressurePsi,
  type RemoteAreaGeometryLike,
  type TreeHydraulicsResult,
} from "./hydraulics";
import { materializeNetwork } from "./network";
import { compute3DSegmentLengthFt, detectGraphFittingsAndReducers } from "./spatialDetector";
import { evaluateHighPiledStorage } from "./storage";
import { createValveLossItem, evaluateRiserValves, getValveLabel, lookupValveLossPsi } from "./valves";

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

const DEFAULT_TOTAL_HOSE_GPM: Record<Exclude<HazardClass, "STORAGE_OVER_12FT">, number> = {
  LH: 100,
  OH1: 250,
  OH2: 250,
  EH1: 500,
  EH2: 500,
};

const FITTING_TABLE_C120 = nfpa13Data.fittingEquivalentLengthsSch40C120Ft as Record<
  NominalPipeSize,
  Record<FittingCount["type"], number>
>;

interface FluidPresetEntry {
  densityLbPerFt3: number;
  dynamicViscosityCp: number;
}

const FLUID_PRESETS = fluidsCatalog.presets as Record<string, FluidPresetEntry | undefined>;

export type TreeDagValidationResult = { ok: true; rootNodeId: string } | { ok: false; reason: string };

export interface GraphTreeHydraulicsResult extends TreeHydraulicsResult {
  valveLosses: {
    source: "HEURISTIC" | "VALVE_CURVE";
    totalValveLossPsi: number;
    items: ValveLossBreakdownItem[];
  };
  edgeVelocities: Record<string, number>;
  reducerCallouts?: ReducerCallout[];
  autoDetectedFittings?: DetectedEdgeFittings[];
  canvasEquipmentSummary?: CanvasEquipmentSummary;
}

// ============================================================================
// 1. Material, Fitting & Fluid Helpers
// ============================================================================

/**
 * Resolves actual internal diameter (in.) for any Tier 1 or Tier 2 pipe material.
 * Clamps gracefully to the material's available nominal size range if out-of-range.
 */
export function resolveMaterialActualIdIn(materialId: PipeMaterialId, nominalIn: NominalPipeSize): number {
  const material = pipesCatalog.materials[materialId];
  const ids = material.internalDiametersIn as Record<string, number | undefined>;
  const direct = ids[nominalIn];
  if (typeof direct === "number") {
    return direct;
  }

  const targetIdx = NOMINAL_SIZE_ORDER.indexOf(nominalIn);
  const available = NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");
  if (available.length > 0) {
    const firstAvailIdx = NOMINAL_SIZE_ORDER.indexOf(available[0]);
    if (targetIdx >= 0 && targetIdx < firstAvailIdx) {
      return ids[available[0]] as number;
    }
    return ids[available[available.length - 1]] as number;
  }

  const sch40 = pipesCatalog.materials.BLACK_STEEL_SCH40.internalDiametersIn as Record<string, number>;
  return sch40[nominalIn] ?? 4.026;
}

/**
 * Resolves Darcy-Weisbach absolute pipe wall roughness (in.) from pipes.json.
 */
export function resolveMaterialRoughnessIn(materialId: PipeMaterialId): number {
  const material = pipesCatalog.materials[materialId];
  return typeof material?.roughnessIn === "number" ? material.roughnessIn : 0.0018;
}

/**
 * Resolves Hazen-Williams C-factor per NFPA 13 (2022) Table 28.2.4.8.1 across all
 * Tier 1 and Tier 2 pipe materials (GM-21, GM-33).
 */
export function resolveEdgeCFactor(
  materialId: PipeMaterialId,
  systemType: "wet" | "dry",
  hasListedNitrogenGenerator98Pct: boolean,
  cFactorOverride?: number,
): number {
  if (typeof cFactorOverride === "number") {
    return cFactorOverride;
  }
  switch (materialId) {
    case "CPVC_SDR13_5":
    case "COPPER_TYPE_K":
    case "COPPER_TYPE_L":
    case "COPPER_TYPE_M":
    case "HDPE_DR11":
      return 150;
    case "DUCTILE_IRON_CL":
      return 140;
    case "BLACK_STEEL_SCH40":
    case "BLACK_STEEL_SCH10":
    case "GALV_STEEL_SCH40":
      if (systemType === "dry") {
        return hasListedNitrogenGenerator98Pct ? 120 : 100;
      }
      return 120;
  }
}

/**
 * NFPA 13 (2022) Table 28.2.3.1.1 & §28.2.3.2 adjusted fitting equivalent length:
 *   Le = sum( n_j * Le_Sch40_C120(j, D_nom) * (C / 120)^1.85 * (d_actual / d_Sch40)^4.87 )
 */
export function computeAdjustedFittingsEquivLengthFt(
  fittings: FittingCount[],
  nominalIn: NominalPipeSize,
  actualIdIn: number,
  cFactor: number,
): number {
  const sch40Id = resolveMaterialActualIdIn("BLACK_STEEL_SCH40", nominalIn);
  const cMultiplier = (cFactor / 120.0) ** 1.85;
  const dMultiplier = (actualIdIn / sch40Id) ** 4.87;
  const tableRow = FITTING_TABLE_C120[nominalIn];
  if (!tableRow) {
    return 0;
  }

  let totalLe = 0;
  for (const fit of fittings) {
    if (fit.count <= 0) {
      continue;
    }
    const baseLe = tableRow[fit.type] ?? 0;
    totalLe += fit.count * baseLe * cMultiplier * dMultiplier;
  }
  return totalLe;
}

function resolveFluidProperties(input: ProjectInput): FluidPresetEntry {
  const defaultWater = fluidsCatalog.presets.WATER_68F;
  if (!input.fluid) {
    return {
      densityLbPerFt3: defaultWater.densityLbPerFt3,
      dynamicViscosityCp: defaultWater.dynamicViscosityCp,
    };
  }
  const preset = input.fluid.presetId ? FLUID_PRESETS[input.fluid.presetId] : undefined;
  return {
    densityLbPerFt3: input.fluid.densityLbPerFt3 ?? preset?.densityLbPerFt3 ?? 62.4,
    dynamicViscosityCp: input.fluid.dynamicViscosityCp ?? preset?.dynamicViscosityCp ?? 1.0,
  };
}

function computeSegmentStaticLossPsi(
  elevDiffFt: number,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidDensityLbPerFt3: number,
): number {
  if (frictionModel === "darcy-weisbach") {
    return (fluidDensityLbPerFt3 / 144.0) * elevDiffFt;
  }
  return elevationLossPsi(elevDiffFt);
}

function computeSegmentFriction(
  flowGpm: number,
  totalLengthFt: number,
  actualIdIn: number,
  cFactor: number,
  roughnessIn: number,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluid: FluidPresetEntry,
): { frictionLossPerFtPsi: number; segmentFrictionLossPsi: number } {
  if (flowGpm <= 0 || totalLengthFt <= 0) {
    return { frictionLossPerFtPsi: 0, segmentFrictionLossPsi: 0 };
  }
  if (frictionModel === "darcy-weisbach") {
    const segmentFrictionLossPsi = darcyWeisbachLossPsi(
      flowGpm,
      totalLengthFt,
      actualIdIn,
      fluid.densityLbPerFt3,
      fluid.dynamicViscosityCp,
      roughnessIn,
    );
    return {
      frictionLossPerFtPsi: segmentFrictionLossPsi / totalLengthFt,
      segmentFrictionLossPsi,
    };
  }
  const frictionLossPerFtPsi = hazenWilliamsLossPerFt(flowGpm, cFactor, actualIdIn);
  return {
    frictionLossPerFtPsi,
    segmentFrictionLossPsi: frictionLossPerFtPsi * totalLengthFt,
  };
}

function seedRecommendedMainForMaterial(
  flowGpm: number,
  materialId: PipeMaterialId,
  maxVelocityFtPerSec: number,
  minNominalIn: NominalPipeSize,
): NominalPipeSize {
  const mat = pipesCatalog.materials[materialId];
  const ids = mat.internalDiametersIn as Record<string, number | undefined>;
  const minIdx = Math.max(0, NOMINAL_SIZE_ORDER.indexOf(minNominalIn));
  const candidates = NOMINAL_SIZE_ORDER.filter((sz, idx) => idx >= minIdx && typeof ids[sz] === "number");
  const searchPool =
    candidates.length > 0 ? candidates : NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");

  for (const size of searchPool) {
    const actualId = ids[size] as number;
    if (pipeVelocityFtPerSec(flowGpm, actualId) <= maxVelocityFtPerSec) {
      return size;
    }
  }
  return searchPool[searchPool.length - 1] ?? "4";
}

// ============================================================================
// 2. Tree DAG Topology Validator
// ============================================================================

function isDischargeNodeKind(kind: GraphNode["kind"]): boolean {
  return kind === "SPRINKLER" || kind === "STANDPIPE_OUTLET" || kind === "HYDRANT";
}

function rootKindPriority(kind: GraphNode["kind"]): number {
  if (kind === "RISER_BASE") return 0;
  if (kind === "SUPPLY") return 1;
  return 2;
}

/**
 * Validates that (nodes, edges) forms a connected, acyclic directed in-tree (Tree DAG)
 * flowing downstream into a single root node with out-degree 0 and at least 1 active discharge leaf.
 */
export function validateTreeDagTopology(nodes: GraphNode[], edges: GraphEdge[]): TreeDagValidationResult {
  if (nodes.length < 2) {
    return { ok: false, reason: "Tree graph must contain at least 2 nodes." };
  }
  if (edges.length < 1) {
    return { ok: false, reason: "Tree graph must contain at least 1 pipe edge." };
  }

  const nodeById = new Map<string, GraphNode>();
  const outEdges = new Map<string, GraphEdge[]>();
  const inEdges = new Map<string, GraphEdge[]>();

  for (const node of nodes) {
    if (nodeById.has(node.id)) {
      return { ok: false, reason: `Duplicate graph node ID "${node.id}".` };
    }
    nodeById.set(node.id, node);
    outEdges.set(node.id, []);
    inEdges.set(node.id, []);
  }

  const edgeIds = new Set<string>();
  for (const edge of edges) {
    if (edgeIds.has(edge.id)) {
      return { ok: false, reason: `Duplicate graph edge ID "${edge.id}".` };
    }
    edgeIds.add(edge.id);

    if (!nodeById.has(edge.fromNodeId)) {
      return {
        ok: false,
        reason: `Edge "${edge.id}" references missing fromNodeId "${edge.fromNodeId}".`,
      };
    }
    if (!nodeById.has(edge.toNodeId)) {
      return {
        ok: false,
        reason: `Edge "${edge.id}" references missing toNodeId "${edge.toNodeId}".`,
      };
    }
    if (edge.fromNodeId === edge.toNodeId) {
      return {
        ok: false,
        reason: `Edge "${edge.id}" forms a self-loop on node "${edge.fromNodeId}".`,
      };
    }

    outEdges.get(edge.fromNodeId)!.push(edge);
    inEdges.get(edge.toNodeId)!.push(edge);
  }

  // Exclude standalone visual equipment footprints (PUMP_ROOM, CISTERN, or unpiped STANDPIPE_OUTLET
  // when a piped hydraulic tree already exists) so placing canvas equipment markers never breaks DAG checks.
  const connectedDischargeCount = nodes.filter(
    (n) => (inEdges.get(n.id)!.length > 0 || outEdges.get(n.id)!.length > 0) && isDischargeNodeKind(n.kind),
  ).length;
  const hydraulicNodes = nodes.filter((n) => {
    const isIsolated = inEdges.get(n.id)!.length === 0 && outEdges.get(n.id)!.length === 0;
    if (!isIsolated) return true;
    if (n.kind === "PUMP_ROOM" || n.kind === "CISTERN") return false;
    if (n.kind === "STANDPIPE_OUTLET" && connectedDischargeCount >= 1) return false;
    return true;
  });

  if (hydraulicNodes.length < 2) {
    return { ok: false, reason: "Tree graph must contain at least 2 connected hydraulic nodes." };
  }

  // Every hydraulic node must have out-degree <= 1 (out-degree > 1 indicates a looped/gridded branch)
  const roots: GraphNode[] = [];
  for (const node of hydraulicNodes) {
    const outDeg = outEdges.get(node.id)!.length;
    if (outDeg > 1) {
      return {
        ok: false,
        reason: `Node "${node.id}" has out-degree ${outDeg} > 1 (gridded/looped path detected).`,
      };
    }
    if (outDeg === 0) {
      roots.push(node);
    }
  }

  if (roots.length === 0) {
    return {
      ok: false,
      reason: "Graph has no root node with out-degree 0 (directed cycle detected).",
    };
  }

  // Prefer RISER_BASE / SUPPLY when ordering root candidates before enforcing uniqueness
  roots.sort((a, b) => rootKindPriority(a.kind) - rootKindPriority(b.kind));

  if (roots.length > 1) {
    const ids = roots.map((r) => r.id).join(", ");
    return {
      ok: false,
      reason: `Graph has ${roots.length} root nodes with out-degree 0 (${ids}); a tree DAG must have exactly 1 root.`,
    };
  }

  const rootNode = roots[0];

  // Verify acyclicity via Kahn's topological pass
  const inDegree = new Map<string, number>();
  const kahnQueue: string[] = [];
  for (const node of hydraulicNodes) {
    const deg = inEdges.get(node.id)!.length;
    inDegree.set(node.id, deg);
    if (deg === 0) {
      kahnQueue.push(node.id);
    }
  }

  let processedCount = 0;
  let queueHead = 0;
  while (queueHead < kahnQueue.length) {
    const u = kahnQueue[queueHead++];
    processedCount++;
    for (const e of outEdges.get(u)!) {
      const nextDeg = (inDegree.get(e.toNodeId) ?? 0) - 1;
      inDegree.set(e.toNodeId, nextDeg);
      if (nextDeg === 0) {
        kahnQueue.push(e.toNodeId);
      }
    }
  }

  if (processedCount !== hydraulicNodes.length) {
    return {
      ok: false,
      reason: "Graph contains a directed cycle and is not a valid tree DAG.",
    };
  }

  // Verify every hydraulic node reaches the unique root via reverse DFS along incoming edges
  const visited = new Set<string>([rootNode.id]);
  const stack: string[] = [rootNode.id];
  while (stack.length > 0) {
    const curr = stack.pop()!;
    for (const e of inEdges.get(curr)!) {
      if (!visited.has(e.fromNodeId)) {
        visited.add(e.fromNodeId);
        stack.push(e.fromNodeId);
      }
    }
  }

  if (visited.size !== hydraulicNodes.length) {
    const unreachable = hydraulicNodes
      .filter((n) => !visited.has(n.id))
      .map((n) => n.id)
      .join(", ");
    return {
      ok: false,
      reason: `Graph is disconnected; node(s) do not reach root "${rootNode.id}": ${unreachable}.`,
    };
  }

  // Require at least 1 active discharge leaf (SPRINKLER, STANDPIPE_OUTLET, or HYDRANT)
  const hasDischargeLeaf = hydraulicNodes.some(
    (n) => inEdges.get(n.id)!.length === 0 && isDischargeNodeKind(n.kind),
  );
  if (!hasDischargeLeaf) {
    return {
      ok: false,
      reason:
        "Tree graph must include at least 1 active discharge leaf node (SPRINKLER, STANDPIPE_OUTLET, or HYDRANT).",
    };
  }

  return { ok: true, rootNodeId: rootNode.id };
}

// ============================================================================
// 3. Legacy Tier 1 Partial Graph Compatibility Detector (GLD-08)
// ============================================================================

/**
 * Returns true ONLY for legacy Tier 1 partial 1-branch graphs (such as GLD-08)
 * that rely on the Tier 1 K_branch cross-main replicator rather than an explicit full tree DAG.
 */
export function isLegacyTier1PartialGraph(input: ProjectInput, totalOperatingHeadsN: number): boolean {
  if (input.schemaVersion !== 1) return false;
  if (input.network.kind !== "graph") return false;
  if (input.frictionModel !== "hazen-williams") return false;
  if (input.includeVelocityPressure) return false;
  if (input.autoSizeUnlockedEdges) return false;
  if (input.riserValveIds && input.riserValveIds.length > 0) return false;
  if (input.riserCustomValveLossPsi !== undefined) return false;

  const { nodes, edges } = input.network;
  if (edges.some((e) => Boolean(e.valveCurveId) || e.customValveLossPsi !== undefined)) {
    return false;
  }

  const sprinklerCount = nodes.filter((n) => n.kind === "SPRINKLER").length;
  if (sprinklerCount >= totalOperatingHeadsN) {
    return false;
  }

  const nodeById = new Map<string, GraphNode>(nodes.map((n) => [n.id, n]));
  const incomingBranchCounts = new Map<string, number>();
  for (const edge of edges) {
    if (edge.group === "BRANCH") {
      incomingBranchCounts.set(edge.toNodeId, (incomingBranchCounts.get(edge.toNodeId) ?? 0) + 1);
    }
  }

  const hasCrossMainFeedingBranchlessJunction = edges.some((edge) => {
    if (edge.group !== "CROSS_MAIN") return false;
    const target = nodeById.get(edge.toNodeId);
    return target?.kind === "JUNCTION" && (incomingBranchCounts.get(edge.toNodeId) ?? 0) === 0;
  });

  return hasCrossMainFeedingBranchlessJunction;
}

// ============================================================================
// 4. Velocity Pressure Bisection Solver (NFPA 13 §28.2.3)
// ============================================================================

/**
 * Solves the monotonic equation:
 *   q = K_total * sqrt(max(0.01, P_total - Pv(Q_base + q, d_out)))
 * to pressure residual well below 1e-7 psi using bracketed bisection.
 */
function solveOrificeFlowWithVelocityPressure(
  kTotal: number,
  pTotalPsi: number,
  qBaseGpm: number,
  outPipeIdIn: number,
): { flowAddedGpm: number; normalPressurePsi: number } {
  if (kTotal <= 0) {
    const pv = velocityPressurePsi(qBaseGpm, outPipeIdIn);
    return {
      flowAddedGpm: 0,
      normalPressurePsi: Math.max(0.01, pTotalPsi - pv),
    };
  }

  const pSafe = Math.max(0.01, pTotalPsi);
  const evalNormalP = (qAdd: number): number => {
    const qTotal = qBaseGpm + qAdd;
    const pv = velocityPressurePsi(qTotal, outPipeIdIn);
    return Math.max(0.01, pSafe - pv);
  };

  let lo = 0;
  let hi = kTotal * Math.sqrt(pSafe);

  // f(q) = q - kTotal * sqrt(evalNormalP(q)) is strictly monotonically increasing in q
  for (let iter = 0; iter < 64; iter++) {
    const mid = 0.5 * (lo + hi);
    const pNormMid = evalNormalP(mid);
    const rhs = kTotal * Math.sqrt(pNormMid);
    const diff = mid - rhs;
    if (Math.abs(diff) <= 1e-11) {
      return { flowAddedGpm: mid, normalPressurePsi: pNormMid };
    }
    if (diff < 0) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const qFinal = 0.5 * (lo + hi);
  return {
    flowAddedGpm: qFinal,
    normalPressurePsi: evalNormalP(qFinal),
  };
}

// ============================================================================
// 5. Post-Order Recursive General Tree DAG Hydraulic Solver
// ============================================================================

interface SolvedStepBundle {
  step: HydraulicStepRow;
  edge: GraphEdge;
  cFactor: number;
  roughnessIn: number;
  hasEdgeValve: boolean;
}

interface SubtreeEdgeResult {
  edge: GraphEdge;
  edgeIndex: number;
  minPressureAtToNodePsi: number;
  minFlowGpm: number;
  kSub: number;
  stepBundles: SolvedStepBundle[];
  valveItems: ValveLossBreakdownItem[];
  hasEdgeValve: boolean;
  staticElevationLossPsi: number;
  remoteHeadFlowGpm: number;
  remoteHeadPressurePsi: number;
  remoteJunctionPressurePsi: number | null;
  branchKFactor: number | null;
}

function resolveMaterializedIdealizedGraph(
  input: ProjectInput,
  geom: RemoteAreaGeometryLike,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const densityFlow = geom.designDensityGpmPerFt2 * geom.coveragePerHeadFt2;
  const minFlow7 = sprinklerDischargeFlowGpm(input.kFactor, 7.0);
  const remoteHeadFlowGpm =
    "remoteHeadFlowGpm" in geom &&
    typeof (geom as { remoteHeadFlowGpm?: unknown }).remoteHeadFlowGpm === "number"
      ? (geom as { remoteHeadFlowGpm: number }).remoteHeadFlowGpm
      : Math.max(densityFlow, minFlow7);
  const remoteHeadPressurePsi =
    "remoteHeadPressurePsi" in geom &&
    typeof (geom as { remoteHeadPressurePsi?: unknown }).remoteHeadPressurePsi === "number"
      ? (geom as { remoteHeadPressurePsi: number }).remoteHeadPressurePsi
      : (remoteHeadFlowGpm / input.kFactor) ** 2;

  const fullGeom = {
    ...geom,
    headsOnLastBranch:
      geom.headsOnLastBranch ??
      Math.max(1, geom.totalOperatingHeadsN - (geom.activeBranchLines - 1) * geom.headsPerBranchNb),
    remoteHeadFlowGpm,
    remoteHeadPressurePsi,
    sprinklerCurveMode: geom.sprinklerCurveMode ?? input.sprinklerCurveMode ?? "STANDARD_SPRAY",
  };

  const mat = materializeNetwork(input, fullGeom);
  const referenced = new Set<string>();
  for (const e of mat.edges) {
    referenced.add(e.fromNodeId);
    referenced.add(e.toNodeId);
  }
  const activeNodes = mat.nodes.filter((n) => referenced.has(n.id));
  return { nodes: activeNodes, edges: mat.edges };
}

function evaluateEdgeValveLosses(
  edge: GraphEdge,
  flowGpm: number,
): {
  totalEdgeValveLossPsi: number;
  items: ValveLossBreakdownItem[];
  hasValve: boolean;
  recordedCurveId?: string;
} {
  const safeFlow = Math.max(0, flowGpm);
  const items: ValveLossBreakdownItem[] = [];
  let totalLoss = 0;
  let hasValve = false;
  let recordedCurveId: string | undefined;

  if (edge.valveCurveId && edge.valveCurveId.length > 0) {
    const curveLoss = lookupValveLossPsi(edge.valveCurveId, edge.nominalIn, safeFlow);
    items.push(
      createValveLossItem(
        edge.id,
        edge.valveCurveId,
        getValveLabel(edge.valveCurveId),
        edge.nominalIn,
        safeFlow,
        curveLoss,
      ),
    );
    totalLoss += curveLoss;
    hasValve = true;
    recordedCurveId = edge.valveCurveId;
  }

  if (typeof edge.customValveLossPsi === "number" && Number.isFinite(edge.customValveLossPsi)) {
    const customLoss = Math.max(0, edge.customValveLossPsi);
    items.push(
      createValveLossItem(edge.id, "CUSTOM", getValveLabel("CUSTOM"), edge.nominalIn, safeFlow, customLoss),
    );
    totalLoss += customLoss;
    hasValve = true;
    if (!recordedCurveId) {
      recordedCurveId = "CUSTOM";
    }
  }

  return {
    totalEdgeValveLossPsi: totalLoss,
    items,
    hasValve,
    recordedCurveId,
  };
}

function scaleNonControllingSubtree(
  subtree: SubtreeEdgeResult,
  flowScaleRatio: number,
  input: ProjectInput,
  fluid: FluidPresetEntry,
): { stepBundles: SolvedStepBundle[]; valveItems: ValveLossBreakdownItem[] } {
  if (!Number.isFinite(flowScaleRatio) || Math.abs(flowScaleRatio - 1.0) <= 1e-12) {
    return { stepBundles: subtree.stepBundles, valveItems: subtree.valveItems };
  }

  const r = Math.max(0, flowScaleRatio);
  const r2 = r * r;
  const cautionV = input.heuristics.velocityCautionFtPerSec;
  const criticalV = input.heuristics.velocityCriticalFtPerSec;

  const scaledBundles: SolvedStepBundle[] = [];
  const scaledValveItems: ValveLossBreakdownItem[] = [];

  for (const bundle of subtree.stepBundles) {
    const s = bundle.step;
    const scaledAdded = s.flowAddedGpm * r;
    const scaledCumFlow = s.cumulativeFlowGpm * r;
    const scaledVel = pipeVelocityFtPerSec(scaledCumFlow, s.actualIdIn);
    const scaledPv = velocityPressurePsi(scaledCumFlow, s.actualIdIn);
    const scaledUpTotal = Math.max(0.01, s.upstreamTotalPressurePsi * r2);
    const scaledUpNormal = input.includeVelocityPressure
      ? Math.max(0.01, s.upstreamNormalPressurePsi * r2)
      : scaledUpTotal;
    const scaledDownTotal = Math.max(0.01, s.downstreamTotalPressurePsi * r2);

    const { frictionLossPerFtPsi, segmentFrictionLossPsi } = computeSegmentFriction(
      scaledCumFlow,
      s.totalLengthFt,
      s.actualIdIn,
      bundle.cFactor,
      bundle.roughnessIn,
      input.frictionModel,
      fluid,
    );

    const edgeValveEval = evaluateEdgeValveLosses(bundle.edge, scaledCumFlow);
    if (edgeValveEval.hasValve) {
      scaledValveItems.push(...edgeValveEval.items);
    }

    const scaledStep: HydraulicStepRow = {
      ...s,
      flowAddedGpm: scaledAdded,
      cumulativeFlowGpm: scaledCumFlow,
      frictionLossPerFtPsi,
      segmentFrictionLossPsi,
      velocityFtPerSec: scaledVel,
      velocityPressurePsi: scaledPv,
      velocityStatus: getVelocityStatus(scaledVel, cautionV, criticalV),
      upstreamTotalPressurePsi: scaledUpTotal,
      upstreamNormalPressurePsi: scaledUpNormal,
      downstreamTotalPressurePsi: scaledDownTotal,
      ...(edgeValveEval.hasValve
        ? {
            valveLossPsi: edgeValveEval.totalEdgeValveLossPsi,
            valveCurveId: edgeValveEval.recordedCurveId,
          }
        : {}),
    };

    scaledBundles.push({
      ...bundle,
      step: scaledStep,
    });
  }

  return {
    stepBundles: scaledBundles,
    valveItems: scaledValveItems,
  };
}

/**
 * Pure post-order recursive Tree DAG hydraulic solver supporting:
 * - Arbitrary multi-material, asymmetric tree networks
 * - Exact NFPA 13 Table 28.2.3.1.1 adjusted fitting equivalent lengths
 * - Per-edge and riser manufacturer valve/backflow ΔP(Q) curves
 * - Hazen-Williams (0.433 psi/ft) and Darcy-Weisbach Colebrook-White ((rho/144) psi/ft)
 * - Optional Velocity Pressure Pv (Pn = Pt - Pv via monotonic bisection)
 * - Exact junction K-factor balancing for arbitrary in-degree >= 2 junctions
 */
export function solveGeneralTreeDag(
  input: ProjectInput,
  geom: RemoteAreaGeometryLike,
  overrideEdges?: GraphEdge[],
): GraphTreeHydraulicsResult {
  let nodes: GraphNode[];
  let edges: GraphEdge[];
  let spatialDetection: ReturnType<typeof detectGraphFittingsAndReducers> | undefined;

  if (input.network.kind === "graph") {
    nodes = input.network.nodes;
    const rawEdges = overrideEdges ?? input.network.edges;
    spatialDetection = detectGraphFittingsAndReducers(nodes, rawEdges);
    edges = spatialDetection.effectiveEdges;
  } else {
    const materialized = resolveMaterializedIdealizedGraph(input, geom);
    nodes = materialized.nodes;
    edges = overrideEdges ?? materialized.edges;
  }

  const topo = validateTreeDagTopology(nodes, edges);
  if (!topo.ok) {
    throw new Error(`Invalid Tree DAG topology: ${topo.reason}`);
  }

  // Exclude unpiped standalone visual equipment markers so they do not pollute node maps
  const activeEdgeNodes = new Set<string>();
  for (const e of edges) {
    activeEdgeNodes.add(e.fromNodeId);
    activeEdgeNodes.add(e.toNodeId);
  }
  const activeNodes = nodes.filter((n) => activeEdgeNodes.has(n.id));

  const rootNodeId = topo.rootNodeId;
  const nodeById = new Map<string, GraphNode>(activeNodes.map((n) => [n.id, n]));
  const inEdgesByNode = new Map<string, Array<{ edge: GraphEdge; index: number }>>();
  const outEdgeByNode = new Map<string, GraphEdge>();

  for (const node of activeNodes) {
    inEdgesByNode.set(node.id, []);
  }
  edges.forEach((edge, index) => {
    inEdgesByNode.get(edge.toNodeId)!.push({ edge, index });
    outEdgeByNode.set(edge.fromNodeId, edge);
  });

  const fluid = resolveFluidProperties(input);
  const fFit = input.heuristics.fittingMultiplier;
  const cautionV = input.heuristics.velocityCautionFtPerSec;
  const criticalV = input.heuristics.velocityCriticalFtPerSec;
  const includePv = input.includeVelocityPressure;

  const densityFlowDefault = geom.designDensityGpmPerFt2 * geom.coveragePerHeadFt2;
  const geomRemoteFlowOpt =
    "remoteHeadFlowGpm" in geom &&
    typeof (geom as { remoteHeadFlowGpm?: unknown }).remoteHeadFlowGpm === "number"
      ? (geom as { remoteHeadFlowGpm: number }).remoteHeadFlowGpm
      : undefined;
  const storageRecK =
    "storageDemand" in geom
      ? (geom as { storageDemand?: { recommendedKFactor?: number } }).storageDemand?.recommendedKFactor
      : undefined;
  const effectiveDefaultK = storageRecK ? Math.max(input.kFactor, storageRecK) : input.kFactor;

  function computeLeafInit(
    node: GraphNode,
    outEdge: GraphEdge | undefined,
  ): {
    qLeaf: number;
    pTotalLeaf: number;
    pNormalLeaf: number;
    kFactorUsed: number | null;
  } {
    const outIdIn = outEdge
      ? resolveMaterialActualIdIn(outEdge.materialId, outEdge.nominalIn)
      : resolveMaterialActualIdIn(input.pipeMaterialId, "1");

    if (node.kind === "SPRINKLER") {
      const kNode =
        node.kFactor !== undefined
          ? storageRecK
            ? Math.max(node.kFactor, storageRecK)
            : node.kFactor
          : effectiveDefaultK;
      const pMinNode = Math.max(7.0, node.minOperatingPressurePsi ?? 7.0);

      let q1: number;
      let pNormal1: number;
      if (typeof node.fixedFlowGpm === "number" && node.fixedFlowGpm > 0) {
        q1 = node.fixedFlowGpm;
        pNormal1 = Math.max(pMinNode, (q1 / kNode) ** 2);
      } else {
        const useGeomFlow =
          geomRemoteFlowOpt !== undefined &&
          (node.kFactor === undefined ||
            Math.abs(node.kFactor - input.kFactor) < 1e-9 ||
            (storageRecK !== undefined && kNode >= storageRecK));
        const minFlowFromPressure = sprinklerDischargeFlowGpm(kNode, pMinNode);
        q1 = Math.max(
          densityFlowDefault,
          useGeomFlow ? geomRemoteFlowOpt : densityFlowDefault,
          minFlowFromPressure,
        );
        pNormal1 = Math.max(pMinNode, (q1 / kNode) ** 2);
      }

      const pv1 = velocityPressurePsi(q1, outIdIn);
      const pTotal1 = includePv ? pNormal1 + pv1 : pNormal1;
      return {
        qLeaf: q1,
        pTotalLeaf: pTotal1,
        pNormalLeaf: includePv ? pNormal1 : pTotal1,
        kFactorUsed: kNode,
      };
    }

    if (node.kind === "STANDPIPE_OUTLET" || node.kind === "HYDRANT") {
      const pMinNode = node.minOperatingPressurePsi ?? (node.kind === "STANDPIPE_OUTLET" ? 100.0 : 20.0);
      let qLeaf: number;
      let kUsed: number | null = null;
      if (typeof node.fixedFlowGpm === "number" && node.fixedFlowGpm > 0) {
        qLeaf = node.fixedFlowGpm;
      } else if (typeof node.kFactor === "number" && node.kFactor > 0) {
        qLeaf = sprinklerDischargeFlowGpm(node.kFactor, pMinNode);
        kUsed = node.kFactor;
      } else {
        qLeaf = 250.0;
      }
      const pv = velocityPressurePsi(qLeaf, outIdIn);
      const pTotal = includePv ? pMinNode + pv : pMinNode;
      return {
        qLeaf,
        pTotalLeaf: pTotal,
        pNormalLeaf: includePv ? pMinNode : pTotal,
        kFactorUsed: kUsed,
      };
    }

    const qFallback = Math.max(0, node.fixedFlowGpm ?? 0);
    const pMinFallback = Math.max(0.01, node.minOperatingPressurePsi ?? 7.0);
    const pv = velocityPressurePsi(qFallback, outIdIn);
    const pTotal = includePv ? pMinFallback + pv : pMinFallback;
    return {
      qLeaf: qFallback,
      pTotalLeaf: pTotal,
      pNormalLeaf: includePv ? pMinFallback : pTotal,
      kFactorUsed: null,
    };
  }

  interface NodeStateResult {
    pTotalAtNodePsi: number;
    pNormalAtNodePsi: number;
    totalOutFlowGpm: number;
    flowAddedAtNodeGpm: number;
    headOrBranchKFactor: number | null;
    stepBundles: SolvedStepBundle[];
    valveItems: ValveLossBreakdownItem[];
    hasEdgeValve: boolean;
    staticElevationLossPsi: number;
    remoteHeadFlowGpm: number;
    remoteHeadPressurePsi: number;
    remoteJunctionPressurePsi: number | null;
    branchKFactorFull: number | null;
    branchKFactorLast: number | null;
  }

  function solveEdge(edge: GraphEdge, edgeIndex: number): SubtreeEdgeResult {
    const fromNode = nodeById.get(edge.fromNodeId)!;
    const toNode = nodeById.get(edge.toNodeId)!;
    const upState = solveNode(fromNode, edge);

    const actualIdIn = resolveMaterialActualIdIn(edge.materialId, edge.nominalIn);
    const roughnessIn = resolveMaterialRoughnessIn(edge.materialId);
    const cFactor = resolveEdgeCFactor(
      edge.materialId,
      input.systemType,
      input.hasListedNitrogenGenerator98Pct,
      input.cFactorOverride,
    );

    const hasExplicitFittings = edge.fittings.some((f) => f.count > 0);
    let fittingEquivLengthFt: number;
    let fittingLengthSource: "HEURISTIC_MULTIPLIER" | "EXACT_TABLE" | "NONE";

    if (hasExplicitFittings) {
      fittingEquivLengthFt = computeAdjustedFittingsEquivLengthFt(
        edge.fittings,
        edge.nominalIn,
        actualIdIn,
        cFactor,
      );
      fittingLengthSource = "EXACT_TABLE";
    } else if (Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * edge.lengthFt;
      fittingLengthSource = "HEURISTIC_MULTIPLIER";
    } else {
      fittingEquivLengthFt = 0;
      fittingLengthSource = "NONE";
    }

    const totalLengthFt = edge.lengthFt + fittingEquivLengthFt;
    const cumulativeFlowGpm = upState.totalOutFlowGpm;

    const { frictionLossPerFtPsi, segmentFrictionLossPsi } = computeSegmentFriction(
      cumulativeFlowGpm,
      totalLengthFt,
      actualIdIn,
      cFactor,
      roughnessIn,
      input.frictionModel,
      fluid,
    );

    const edgeValveEval = evaluateEdgeValveLosses(edge, cumulativeFlowGpm);
    const elevLossPsi = computeSegmentStaticLossPsi(
      fromNode.zFt - toNode.zFt,
      input.frictionModel,
      fluid.densityLbPerFt3,
    );

    const velFps = pipeVelocityFtPerSec(cumulativeFlowGpm, actualIdIn);
    const pvPsi = velocityPressurePsi(cumulativeFlowGpm, actualIdIn);
    const velStatus = getVelocityStatus(velFps, cautionV, criticalV);

    const upstreamTotalPressurePsi = Math.max(0.01, upState.pTotalAtNodePsi);
    const upstreamNormalPressurePsi = includePv
      ? Math.max(0.01, upState.pNormalAtNodePsi)
      : upstreamTotalPressurePsi;
    const downstreamTotalPressurePsi = Math.max(
      0.01,
      upstreamTotalPressurePsi + segmentFrictionLossPsi + edgeValveEval.totalEdgeValveLossPsi + elevLossPsi,
    );

    const stepRow: HydraulicStepRow = {
      stepIndex: 1, // Re-indexed sequentially after assembly
      edgeId: edge.id,
      group: edge.group,
      fromNodeId: edge.fromNodeId,
      toNodeId: edge.toNodeId,
      elevFromFt: fromNode.zFt,
      elevToFt: toNode.zFt,
      headOrBranchKFactor: upState.headOrBranchKFactor,
      flowAddedGpm: upState.flowAddedAtNodeGpm,
      cumulativeFlowGpm,
      nominalIn: edge.nominalIn,
      actualIdIn,
      cFactor,
      straightLengthFt: edge.lengthFt,
      fittingEquivLengthFt,
      fittingLengthSource,
      totalLengthFt,
      frictionLossPerFtPsi,
      segmentFrictionLossPsi,
      ...(edgeValveEval.hasValve
        ? {
            valveLossPsi: edgeValveEval.totalEdgeValveLossPsi,
            valveCurveId: edgeValveEval.recordedCurveId,
          }
        : {}),
      elevationLossPsi: elevLossPsi,
      velocityFtPerSec: velFps,
      velocityPressurePsi: pvPsi,
      velocityStatus: velStatus,
      upstreamTotalPressurePsi,
      upstreamNormalPressurePsi,
      downstreamTotalPressurePsi,
    };

    const kSub =
      downstreamTotalPressurePsi > 0 ? cumulativeFlowGpm / Math.sqrt(downstreamTotalPressurePsi) : 0;

    const remoteJunctionPressurePsi =
      upState.remoteJunctionPressurePsi !== null
        ? upState.remoteJunctionPressurePsi
        : toNode.kind === "JUNCTION"
          ? downstreamTotalPressurePsi
          : null;

    const branchKFactor =
      edge.group === "BRANCH" && toNode.kind === "JUNCTION" ? kSub : upState.branchKFactorFull;

    return {
      edge,
      edgeIndex,
      minPressureAtToNodePsi: downstreamTotalPressurePsi,
      minFlowGpm: cumulativeFlowGpm,
      kSub,
      stepBundles: [
        ...upState.stepBundles,
        {
          step: stepRow,
          edge,
          cFactor,
          roughnessIn,
          hasEdgeValve: edgeValveEval.hasValve,
        },
      ],
      valveItems: [...upState.valveItems, ...edgeValveEval.items],
      hasEdgeValve: upState.hasEdgeValve || edgeValveEval.hasValve,
      staticElevationLossPsi: upState.staticElevationLossPsi + elevLossPsi,
      remoteHeadFlowGpm: upState.remoteHeadFlowGpm,
      remoteHeadPressurePsi: upState.remoteHeadPressurePsi,
      remoteJunctionPressurePsi,
      branchKFactor,
    };
  }

  function solveNode(node: GraphNode, outEdge: GraphEdge | undefined): NodeStateResult {
    const incoming = inEdgesByNode.get(node.id)!;

    // Leaf node (in-degree 0)
    if (incoming.length === 0) {
      const leaf = computeLeafInit(node, outEdge);
      return {
        pTotalAtNodePsi: leaf.pTotalLeaf,
        pNormalAtNodePsi: leaf.pNormalLeaf,
        totalOutFlowGpm: leaf.qLeaf,
        flowAddedAtNodeGpm: leaf.qLeaf,
        headOrBranchKFactor: leaf.kFactorUsed,
        stepBundles: [],
        valveItems: [],
        hasEdgeValve: false,
        staticElevationLossPsi: 0,
        remoteHeadFlowGpm: leaf.qLeaf,
        remoteHeadPressurePsi: leaf.pNormalLeaf,
        remoteJunctionPressurePsi: null,
        branchKFactorFull: null,
        branchKFactorLast: null,
      };
    }

    // Recursively solve all incoming child subtrees first (post-order)
    const childResults: SubtreeEdgeResult[] = incoming.map(({ edge, index }) => solveEdge(edge, index));

    // Select controlling subtree i* maximizing required pressure at this node
    // Tie-break: prefer non-BRANCH (CROSS_MAIN / FEED_MAIN) over BRANCH, then smaller edgeIndex
    let ctrlIdx = 0;
    for (let i = 1; i < childResults.length; i++) {
      const curr = childResults[i];
      const best = childResults[ctrlIdx];
      const diff = curr.minPressureAtToNodePsi - best.minPressureAtToNodePsi;
      if (diff > 1e-12) {
        ctrlIdx = i;
      } else if (Math.abs(diff) <= 1e-12) {
        const currIsMain = curr.edge.group !== "BRANCH" ? 1 : 0;
        const bestIsMain = best.edge.group !== "BRANCH" ? 1 : 0;
        if (currIsMain > bestIsMain || (currIsMain === bestIsMain && curr.edgeIndex < best.edgeIndex)) {
          ctrlIdx = i;
        }
      }
    }

    const ctrlChild = childResults[ctrlIdx];
    let pTotalNode = ctrlChild.minPressureAtToNodePsi;
    if (
      isDischargeNodeKind(node.kind) &&
      typeof node.minOperatingPressurePsi === "number" &&
      node.minOperatingPressurePsi > pTotalNode
    ) {
      pTotalNode = node.minOperatingPressurePsi;
    }

    const outPipeIdIn = outEdge
      ? resolveMaterialActualIdIn(outEdge.materialId, outEdge.nominalIn)
      : resolveMaterialActualIdIn(ctrlChild.edge.materialId, ctrlChild.edge.nominalIn);

    // Node's own discharge orifice (if node is an interior SPRINKLER / STANDPIPE_OUTLET / HYDRANT)
    let nodeOwnK = 0;
    let nodeFixedFlow = 0;
    if (node.kind === "SPRINKLER") {
      if (typeof node.fixedFlowGpm === "number" && node.fixedFlowGpm > 0) {
        nodeFixedFlow = node.fixedFlowGpm;
      } else {
        nodeOwnK = node.kFactor ?? input.kFactor;
      }
    } else if (node.kind === "STANDPIPE_OUTLET" || node.kind === "HYDRANT") {
      if (typeof node.fixedFlowGpm === "number" && node.fixedFlowGpm > 0) {
        nodeFixedFlow = node.fixedFlowGpm;
      } else if (typeof node.kFactor === "number" && node.kFactor > 0) {
        nodeOwnK = node.kFactor;
      }
    } else if (typeof node.fixedFlowGpm === "number" && node.fixedFlowGpm > 0) {
      nodeFixedFlow = node.fixedFlowGpm;
    }

    // Sum K_sub of all non-controlling incoming subtrees
    const nonCtrlChildren: SubtreeEdgeResult[] = [];
    let nonCtrlKSum = 0;
    for (let i = 0; i < childResults.length; i++) {
      if (i === ctrlIdx) continue;
      nonCtrlChildren.push(childResults[i]);
      nonCtrlKSum += childResults[i].kSub;
    }

    // Scale controlling subtree ONLY if node.minOperatingPressurePsi raised pTotalNode strictly above ctrlChild
    const ctrlFlowScale =
      pTotalNode > ctrlChild.minPressureAtToNodePsi + 1e-12 && ctrlChild.minPressureAtToNodePsi > 0
        ? Math.sqrt(pTotalNode / ctrlChild.minPressureAtToNodePsi)
        : 1.0;
    const qCtrlGpm = ctrlChild.minFlowGpm * ctrlFlowScale;

    let pNormalNode: number;
    let qNodeDischargeGpm: number;
    const balancedNonCtrlFlows: number[] = [];

    if (includePv && outEdge) {
      const kCombined = nonCtrlKSum + nodeOwnK;
      const qBase = qCtrlGpm + nodeFixedFlow;
      const solved = solveOrificeFlowWithVelocityPressure(kCombined, pTotalNode, qBase, outPipeIdIn);
      pNormalNode = solved.normalPressurePsi;
      const sqrtPn = Math.sqrt(pNormalNode);
      qNodeDischargeGpm = nodeFixedFlow + nodeOwnK * sqrtPn;
      for (const nc of nonCtrlChildren) {
        balancedNonCtrlFlows.push(nc.kSub * sqrtPn);
      }
    } else {
      pNormalNode = pTotalNode;
      const sqrtPt = Math.sqrt(Math.max(0.01, pTotalNode));
      qNodeDischargeGpm = nodeFixedFlow + nodeOwnK * sqrtPt;
      for (const nc of nonCtrlChildren) {
        balancedNonCtrlFlows.push(nc.kSub * sqrtPt);
      }
    }

    const totalNonCtrlFlowGpm = balancedNonCtrlFlows.reduce((acc, q) => acc + q, 0);
    const totalOutFlowGpm = qCtrlGpm + totalNonCtrlFlowGpm + qNodeDischargeGpm;

    // Assemble ordered step bundles: controlling subtree first, then non-controlling subtrees (scaled)
    const scaledCtrl = scaleNonControllingSubtree(ctrlChild, ctrlFlowScale, input, fluid);
    const combinedBundles: SolvedStepBundle[] = [...scaledCtrl.stepBundles];
    const combinedValveItems: ValveLossBreakdownItem[] = [...scaledCtrl.valveItems];
    let hasEdgeValve = ctrlChild.hasEdgeValve;
    let lastBranchK: number | null = ctrlChild.branchKFactor;

    for (let i = 0; i < nonCtrlChildren.length; i++) {
      const nc = nonCtrlChildren[i];
      const qBal = balancedNonCtrlFlows[i];
      const ratio = nc.minFlowGpm > 0 ? qBal / nc.minFlowGpm : 1.0;
      const scaled = scaleNonControllingSubtree(nc, ratio, input, fluid);
      combinedBundles.push(...scaled.stepBundles);
      combinedValveItems.push(...scaled.valveItems);
      if (nc.hasEdgeValve) {
        hasEdgeValve = true;
      }
      if (nc.branchKFactor !== null) {
        lastBranchK = nc.branchKFactor;
      }
    }

    // Determine step-row flowAddedGpm and headOrBranchKFactor metadata for the outgoing edge
    let flowAddedAtNodeGpm: number;
    let headOrBranchKFactor: number | null;
    if (nodeOwnK > 0 || nodeFixedFlow > 0) {
      flowAddedAtNodeGpm = qNodeDischargeGpm;
      headOrBranchKFactor = nodeOwnK > 0 ? nodeOwnK : null;
    } else if (nonCtrlChildren.length > 0) {
      flowAddedAtNodeGpm = totalNonCtrlFlowGpm;
      headOrBranchKFactor = nonCtrlKSum > 0 ? nonCtrlKSum : null;
    } else if (node.kind === "JUNCTION" && ctrlChild.edge.group === "BRANCH") {
      flowAddedAtNodeGpm = qCtrlGpm;
      headOrBranchKFactor = ctrlChild.kSub > 0 ? ctrlChild.kSub : null;
    } else {
      flowAddedAtNodeGpm = 0;
      headOrBranchKFactor = null;
    }

    return {
      pTotalAtNodePsi: pTotalNode,
      pNormalAtNodePsi: pNormalNode,
      totalOutFlowGpm,
      flowAddedAtNodeGpm,
      headOrBranchKFactor,
      stepBundles: combinedBundles,
      valveItems: combinedValveItems,
      hasEdgeValve,
      staticElevationLossPsi: ctrlChild.staticElevationLossPsi,
      remoteHeadFlowGpm: ctrlChild.remoteHeadFlowGpm,
      remoteHeadPressurePsi: ctrlChild.remoteHeadPressurePsi,
      remoteJunctionPressurePsi:
        ctrlChild.remoteJunctionPressurePsi ?? (node.kind === "JUNCTION" ? pTotalNode : null),
      branchKFactorFull: ctrlChild.branchKFactor,
      branchKFactorLast: lastBranchK ?? ctrlChild.branchKFactor,
    };
  }

  const rootNode = nodeById.get(rootNodeId)!;
  const rootState = solveNode(rootNode, undefined);

  // Number steps sequentially 1..N and build edgeVelocities map
  const hydraulicSteps: HydraulicStepRow[] = [];
  const edgeVelocities: Record<string, number> = {};
  for (let i = 0; i < rootState.stepBundles.length; i++) {
    const step: HydraulicStepRow = {
      ...rootState.stepBundles[i].step,
      stepIndex: i + 1,
    };
    hydraulicSteps.push(step);
    edgeVelocities[step.edgeId] = step.velocityFtPerSec;
  }

  const sprinklerFlowGpm = rootState.totalOutFlowGpm;

  // Determine actual and recommended main sizes
  const lastCrossMainEdge = [...edges].reverse().find((e) => e.group === "CROSS_MAIN");
  const lastFeedMainEdge = [...edges].reverse().find((e) => e.group === "FEED_MAIN");
  const lastRiserEdge = [...edges].reverse().find((e) => e.group === "RISER");

  const recommendedCrossMainNominalIn = seedRecommendedMainForMaterial(
    sprinklerFlowGpm,
    lastCrossMainEdge?.materialId ?? input.pipeMaterialId,
    12.0,
    "1-1/2",
  );
  const recommendedFeedMainNominalIn = seedRecommendedMainForMaterial(
    sprinklerFlowGpm,
    lastFeedMainEdge?.materialId ?? input.pipeMaterialId,
    10.0,
    "2",
  );
  const recommendedRiserNominalIn = seedRecommendedMainForMaterial(
    sprinklerFlowGpm,
    lastRiserEdge?.materialId ?? input.pipeMaterialId,
    10.0,
    "2",
  );

  const actualCrossMainNominalIn = lastCrossMainEdge?.nominalIn ?? recommendedCrossMainNominalIn;
  const actualFeedMainNominalIn = lastFeedMainEdge?.nominalIn ?? recommendedFeedMainNominalIn;
  const actualRiserNominalIn = lastRiserEdge?.nominalIn ?? recommendedRiserNominalIn;

  // Evaluate riser valves at root using riserBaseFlowGpm (sprinkler + inside hose per GM-08)
  const storageDemand = evaluateHighPiledStorage(input);
  const safeHaz: Exclude<HazardClass, "STORAGE_OVER_12FT"> =
    input.hazardClass === "STORAGE_OVER_12FT" ? "OH1" : input.hazardClass;
  const totalHoseGpm =
    input.totalHoseAllowanceGpmOverride ??
    (storageDemand ? storageDemand.hoseAllowanceGpm : DEFAULT_TOTAL_HOSE_GPM[safeHaz]);
  const insideHoseGpm = Math.min(input.insideHoseAllowanceGpm, totalHoseGpm);
  const riserBaseFlowGpm = sprinklerFlowGpm + insideHoseGpm;

  const riserValveEval = evaluateRiserValves(
    input.riserValveIds ?? [],
    actualRiserNominalIn,
    riserBaseFlowGpm,
    input.riserCustomValveLossPsi,
  );

  const edgeValveLossSumPsi = rootState.valveItems.reduce((acc, item) => acc + item.lossPsi, 0);
  const usesValveCurves = riserValveEval.source === "VALVE_CURVE" || rootState.hasEdgeValve;

  let systemDemandPressurePsi: number;
  let riserValveAllowancePsi: number;
  let valveLosses: GraphTreeHydraulicsResult["valveLosses"];

  if (usesValveCurves) {
    // Edge valves are already incorporated into rootState.pTotalAtNodePsi;
    // add only root-level riser valve losses and suppress Tier 1 flat +10 psi heuristic.
    systemDemandPressurePsi = rootState.pTotalAtNodePsi + riserValveEval.totalLossPsi;
    const totalValveLossPsi = edgeValveLossSumPsi + riserValveEval.totalLossPsi;
    riserValveAllowancePsi = totalValveLossPsi;
    valveLosses = {
      source: "VALVE_CURVE",
      totalValveLossPsi,
      items: [...rootState.valveItems, ...riserValveEval.items],
    };
  } else {
    const heuristicValveLossPsi = input.heuristics.riserValveLossPsi;
    systemDemandPressurePsi = rootState.pTotalAtNodePsi + heuristicValveLossPsi;
    riserValveAllowancePsi = heuristicValveLossPsi;
    valveLosses = {
      source: "HEURISTIC",
      totalValveLossPsi: heuristicValveLossPsi,
      items: [],
    };
  }

  const cFactorUsed = resolveEdgeCFactor(
    input.pipeMaterialId,
    input.systemType,
    input.hasListedNitrogenGenerator98Pct,
    input.cFactorOverride,
  );

  const remoteHeadFlowGpm = rootState.remoteHeadFlowGpm;
  const remoteHeadPressurePsi = rootState.remoteHeadPressurePsi;
  const remoteJunctionPressurePsi =
    rootState.remoteJunctionPressurePsi ??
    hydraulicSteps[0]?.downstreamTotalPressurePsi ??
    remoteHeadPressurePsi;
  const branchKFactorFull = rootState.branchKFactorFull ?? 0;
  const branchKFactorLast = rootState.branchKFactorLast ?? branchKFactorFull;

  return {
    hydraulicSteps,
    sprinklerFlowGpm,
    systemDemandPressurePsi,
    staticElevationLossPsi: rootState.staticElevationLossPsi,
    riserValveAllowancePsi,
    remoteHeadFlowGpm,
    remoteHeadPressurePsi,
    remoteJunctionPressurePsi,
    branchKFactorFull,
    branchKFactorLast,
    cFactorUsed,
    recommendedCrossMainNominalIn,
    recommendedFeedMainNominalIn,
    recommendedRiserNominalIn,
    actualCrossMainNominalIn,
    actualFeedMainNominalIn,
    actualRiserNominalIn,
    remoteArea: {
      ...geom,
      remoteHeadFlowGpm,
      remoteHeadPressurePsi,
    },
    valveLosses,
    edgeVelocities,
    ...(spatialDetection
      ? {
          reducerCallouts: spatialDetection.reducerCallouts,
          autoDetectedFittings: spatialDetection.detectedFittings,
          canvasEquipmentSummary: spatialDetection.canvasEquipmentSummary,
        }
      : {}),
  };
}
