import { describe, expect, it } from "vitest";
import fluidsCatalog from "../../src/data/catalogs/fluids.json";
import {
  compute3DSegmentLengthFt,
  computeAdjustedFittingsEquivLengthFt,
  computeDeterministicHash64,
  computeRemoteAreaGeometry,
  darcyWeisbachLossPsi,
  detectGraphFittingsAndReducers,
  elevationLossPsi,
  evaluateHighPiledStorage,
  evaluateRiserValves,
  lookupValveLossPsi,
  resolveEdgeCFactor,
  resolveMaterialActualIdIn,
  resolveMaterialRoughnessIn,
  sizeEquipmentAndCurves,
  solve,
  type TreeHydraulicsResult,
  velocityPressurePsi,
} from "../../src/engine";
import { solveSparseSymmetricSystem } from "../../src/engine/griddedSolver";
import {
  AFSSResultSchema,
  type FittingCount,
  type FluidSpec,
  type GraphEdge,
  type GraphNode,
  type NominalPipeSize,
  type ProjectInput,
  ProjectInputSchema,
} from "../../src/schema/afss.schema";

// ============================================================================
// Local Reference Dense Gaussian Elimination Solver (Pre-Phase-1A Baseline)
// ============================================================================

function referenceDenseLinearSolve(matrixA: number[][], vectorB: number[]): number[] | null {
  const n = vectorB.length;
  if (n === 0) return [];
  const a = matrixA.map((row) => [...row]);
  const b = [...vectorB];

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(a[col][col]);
    for (let r = col + 1; r < n; r++) {
      const val = Math.abs(a[r][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-14) {
      return null;
    }
    if (pivotRow !== col) {
      [a[col], a[pivotRow]] = [a[pivotRow], a[col]];
      [b[col], b[pivotRow]] = [b[pivotRow], b[col]];
    }
    const pivot = a[col][col];
    for (let r = col + 1; r < n; r++) {
      const factor = a[r][col] / pivot;
      if (factor === 0) continue;
      for (let c = col; c < n; c++) {
        a[r][c] -= factor * a[col][c];
      }
      b[r] -= factor * b[col];
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let sum = b[r];
    for (let c = r + 1; c < n; c++) {
      sum -= a[r][c] * x[c];
    }
    x[r] = sum / a[r][r];
  }
  return x;
}

interface RefPreparedEdge {
  edge: GraphEdge;
  nominalIn: NominalPipeSize;
  actualIdIn: number;
  roughnessIn: number;
  cFactor: number;
  straightLengthFt: number;
  fittingEquivLengthFt: number;
  totalLengthFt: number;
  elevDiffPsi: number;
  hwResistance: number;
}

const FLUID_PRESETS = fluidsCatalog.presets as Record<
  string,
  { densityLbPerFt3: number; dynamicViscosityCp: number } | undefined
>;

const NON_HYDRAULIC_EQUIPMENT_KINDS = new Set<GraphNode["kind"]>(["PUMP_ROOM", "CISTERN"]);
const GEOM_FITTING_TYPES: ReadonlySet<FittingCount["type"]> = new Set([
  "ELBOW_45",
  "ELBOW_90",
  "TEE_THROUGH",
  "TEE_BRANCH",
  "REDUCER",
]);

function refFluidProps(fluid?: FluidSpec) {
  if (!fluid) return { densityLbPerFt3: 62.4, dynamicViscosityCp: 1.0, specificGravity: 1.0 };
  const usePreset = fluid.presetId && fluid.presetId !== "CUSTOM" && fluid.fluidType !== "CUSTOM";
  const preset = usePreset ? FLUID_PRESETS[fluid.presetId!] : undefined;
  const densityLbPerFt3 = preset ? preset.densityLbPerFt3 : fluid.densityLbPerFt3;
  const dynamicViscosityCp = preset ? preset.dynamicViscosityCp : fluid.dynamicViscosityCp;
  return { densityLbPerFt3, dynamicViscosityCp, specificGravity: densityLbPerFt3 / 62.4 };
}

function refEdgeLossMagnitudePsi(
  prep: RefPreparedEdge,
  absQ: number,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number },
): { pipeLossPsi: number; valveLossPsi: number; totalLossPsi: number } {
  if (absQ <= 0) return { pipeLossPsi: 0, valveLossPsi: 0, totalLossPsi: 0 };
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
  return { pipeLossPsi, valveLossPsi, totalLossPsi: pipeLossPsi + valveLossPsi };
}

function refInvertEdgeFlow(
  prep: RefPreparedEdge,
  deltaH: number,
  frictionModel: "hazen-williams" | "darcy-weisbach",
  fluidProps: { densityLbPerFt3: number; dynamicViscosityCp: number; specificGravity: number },
): { flowGpm: number; dQdH: number } {
  const EPS_H = 1e-8;
  const sign = deltaH >= 0 ? 1 : -1;
  const targetMag = Math.abs(deltaH);
  if (targetMag < 1e-11) {
    const smallQ = 1e-4;
    const baseLoss = refEdgeLossMagnitudePsi(prep, smallQ, frictionModel, fluidProps).totalLossPsi;
    const slope = smallQ / Math.max(EPS_H, baseLoss);
    return { flowGpm: deltaH * slope, dQdH: slope };
  }
  let q = Math.max(1e-6, (targetMag / Math.max(1e-12, prep.hwResistance)) ** (1 / 1.85));
  if (frictionModel === "darcy-weisbach") {
    const darcyR =
      (0.000216 * 0.025 * fluidProps.densityLbPerFt3 * prep.totalLengthFt) /
      Math.max(1e-6, prep.actualIdIn ** 5);
    q = Math.max(1e-6, Math.sqrt(targetMag / Math.max(1e-12, darcyR)));
  }
  for (let it = 0; it < 18; it++) {
    const { totalLossPsi } = refEdgeLossMagnitudePsi(prep, q, frictionModel, fluidProps);
    const err = totalLossPsi - targetMag;
    if (Math.abs(err) <= 1e-11 * (1 + targetMag)) break;
    const dq = Math.max(1e-7, q * 1e-5);
    const lossPlus = refEdgeLossMagnitudePsi(prep, q + dq, frictionModel, fluidProps).totalLossPsi;
    const dLossdQ = Math.max(1e-10, (lossPlus - totalLossPsi) / dq);
    const nextQ = q - err / dLossdQ;
    q = nextQ > 0 ? nextQ : q * 0.5;
  }
  const dq = Math.max(1e-7, q * 1e-5);
  const f0 = refEdgeLossMagnitudePsi(prep, q, frictionModel, fluidProps).totalLossPsi;
  const f1 = refEdgeLossMagnitudePsi(prep, q + dq, frictionModel, fluidProps).totalLossPsi;
  const dLossdQ = Math.max(1e-10, (f1 - f0) / dq);
  return { flowGpm: sign * q, dQdH: 1.0 / dLossdQ };
}

interface DenseReferenceResult {
  inputHash: string;
  pressuresPsi: Map<string, number>;
  edgeFlowsGpm: Map<string, number>;
  sprinklerFlowGpm: number;
  pumpDemandFlowGpm: number;
  tankDemandFlowGpm: number;
  systemDemandPressurePsi: number;
  ratedFlowGpm: number;
  ratedNetPressurePsi: number;
}

function referenceDenseSolveGridded(input: ProjectInput): DenseReferenceResult {
  if (input.network.kind !== "graph") {
    throw new Error("Dense reference requires graph network");
  }
  const geom = computeRemoteAreaGeometry(input);
  const nodes = input.network.nodes;
  const edges = input.network.edges;
  const rootNode = nodes.find((n) => n.kind === "RISER_BASE" || n.kind === "SUPPLY")!;
  const rootId = rootNode.id;
  const frictionModel = input.frictionModel ?? "hazen-williams";
  const fluidProps = refFluidProps(input.fluid);
  const detection = detectGraphFittingsAndReducers(nodes, edges);
  const edgeFittingsMap = new Map<string, FittingCount[]>(
    detection.detectedFittings.map((d) => [d.edgeId, d.fittings]),
  );

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const fFit = input.heuristics.fittingMultiplier;
  const preparedEdges: RefPreparedEdge[] = edges.map((edge) => {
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
    const merged = new Map<FittingCount["type"], number>();
    for (const a of autoList) if (a.count > 0) merged.set(a.type, a.count);
    for (const m of edge.fittings) {
      if (m.count <= 0) continue;
      if (GEOM_FITTING_TYPES.has(m.type)) merged.set(m.type, Math.max(merged.get(m.type) ?? 0, m.count));
      else merged.set(m.type, (merged.get(m.type) ?? 0) + m.count);
    }
    const activeFittings = Array.from(merged.entries()).map(([type, count]) => ({ type, count }));
    let fittingEquivLengthFt = 0;
    if (activeFittings.length > 0) {
      fittingEquivLengthFt = computeAdjustedFittingsEquivLengthFt(
        activeFittings,
        nominalIn,
        actualIdIn,
        cFactor,
      );
    } else if (!edge.autoDetectFittings && Math.abs(fFit - 1.0) > 1e-12) {
      fittingEquivLengthFt = (fFit - 1.0) * straightLengthFt;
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
      totalLengthFt,
      elevDiffPsi,
      hwResistance,
    };
  });

  const activeNodes = nodes.filter(
    (n) =>
      n.id !== rootId &&
      (!NON_HYDRAULIC_EQUIPMENT_KINDS.has(n.kind) ||
        preparedEdges.some((pe) => pe.edge.fromNodeId === n.id || pe.edge.toNodeId === n.id)),
  );
  const unknownIdx = new Map(activeNodes.map((n, idx) => [n.id, idx]));
  const nVars = activeNodes.length;
  const incidentMaxIdIn = new Map<string, number>();
  for (const pe of preparedEdges) {
    incidentMaxIdIn.set(
      pe.edge.fromNodeId,
      Math.max(incidentMaxIdIn.get(pe.edge.fromNodeId) ?? pe.actualIdIn, pe.actualIdIn),
    );
    incidentMaxIdIn.set(
      pe.edge.toNodeId,
      Math.max(incidentMaxIdIn.get(pe.edge.toNodeId) ?? pe.actualIdIn, pe.actualIdIn),
    );
  }
  const storageDemand = evaluateHighPiledStorage(input);
  const storageRecK = storageDemand?.recommendedKFactor;

  const solveAtRootDense = (
    rootPressurePsi: number,
    activeSprinklerIds: Set<string>,
    warm?: Map<string, number>,
  ) => {
    const pVec = activeNodes.map((node) => {
      if (warm?.has(node.id)) return warm.get(node.id)!;
      const dz = node.zFt - rootNode.zFt;
      const estStatic =
        frictionModel === "darcy-weisbach" ? (fluidProps.densityLbPerFt3 / 144.0) * dz : elevationLossPsi(dz);
      return Math.max(1.0, rootPressurePsi - estStatic - 2.0);
    });

    const evalDense = (pTrial: number[]) => {
      const getP = (id: string) => {
        if (id === rootId) return rootPressurePsi;
        const idx = unknownIdx.get(id);
        return idx !== undefined ? pTrial[idx] : rootPressurePsi;
      };
      const res = new Array<number>(nVars).fill(0);
      const jac: number[][] = Array.from({ length: nVars }, () => new Array<number>(nVars).fill(0));
      const flows = new Map<string, number>();
      const nodeBranchFlow = new Map<string, number>();

      for (const pe of preparedEdges) {
        const pu = getP(pe.edge.fromNodeId);
        const pv = getP(pe.edge.toNodeId);
        const { flowGpm, dQdH } = refInvertEdgeFlow(pe, pu - pv - pe.elevDiffPsi, frictionModel, fluidProps);
        flows.set(pe.edge.id, flowGpm);
        nodeBranchFlow.set(
          pe.edge.fromNodeId,
          (nodeBranchFlow.get(pe.edge.fromNodeId) ?? 0) + Math.abs(flowGpm),
        );
        nodeBranchFlow.set(pe.edge.toNodeId, (nodeBranchFlow.get(pe.edge.toNodeId) ?? 0) + Math.abs(flowGpm));
        const ui = unknownIdx.get(pe.edge.fromNodeId);
        const vi = unknownIdx.get(pe.edge.toNodeId);
        if (ui !== undefined) {
          res[ui] += flowGpm;
          jac[ui][ui] += dQdH;
        }
        if (vi !== undefined) {
          res[vi] -= flowGpm;
          jac[vi][vi] += dQdH;
        }
        if (ui !== undefined && vi !== undefined) {
          jac[ui][vi] -= dQdH;
          jac[vi][ui] -= dQdH;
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
              pvLocal = velocityPressurePsi(estFlow, incidentMaxIdIn.get(node.id) ?? 1.61);
            }
            const pNormal = Math.max(0.05, pTotal - pvLocal);
            res[i] += k * Math.sqrt(pNormal);
            jac[i][i] += pTotal - pvLocal > 0.05 ? (0.5 * k) / Math.sqrt(pNormal) : 1e-4;
          }
        } else if ((node.kind === "STANDPIPE_OUTLET" || node.kind === "HYDRANT") && (node.kFactor ?? 0) > 0) {
          const k = node.kFactor!;
          const pTotal = pTrial[i];
          const pNormal = Math.max(0.05, pTotal);
          res[i] += k * Math.sqrt(pNormal);
          jac[i][i] += pTotal > 0.05 ? (0.5 * k) / Math.sqrt(pNormal) : 1e-4;
        } else if ((node.fixedFlowGpm ?? 0) > 0) {
          res[i] += node.fixedFlowGpm!;
        }
      }

      const maxAbsRes = res.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      return { res, jac, flows, maxAbsRes };
    };

    let converged = false;
    let maxStepDeltaPsi = Number.POSITIVE_INFINITY;
    let latest = evalDense(pVec);
    for (let iter = 1; iter <= 100; iter++) {
      if (latest.maxAbsRes <= 1e-4 && maxStepDeltaPsi <= 1e-5) {
        converged = true;
        break;
      }
      const delta = referenceDenseLinearSolve(
        latest.jac,
        latest.res.map((r) => -r),
      );
      if (!delta) break;
      const stepNorm = delta.reduce((m, d) => Math.max(m, Math.abs(d)), 0);
      let alpha = 1.0;
      let accepted = false;
      for (let ls = 0; ls < 12; ls++) {
        const cand = pVec.map((v, idx) => v + alpha * delta[idx]);
        const next = evalDense(cand);
        if (next.maxAbsRes < latest.maxAbsRes || stepNorm * alpha < 1e-9) {
          for (let idx = 0; idx < nVars; idx++) pVec[idx] = cand[idx];
          latest = next;
          maxStepDeltaPsi = stepNorm * alpha;
          accepted = true;
          break;
        }
        alpha *= 0.5;
      }
      if (!accepted) break;
      if (latest.maxAbsRes <= 1e-4 && maxStepDeltaPsi <= 1e-5) {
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
          pvLocal = preparedEdges
            .filter((pe) => pe.edge.fromNodeId === node.id || pe.edge.toNodeId === node.id)
            .reduce(
              (mx, pe) =>
                Math.max(mx, velocityPressurePsi(Math.abs(latest.flows.get(pe.edge.id) ?? 0), pe.actualIdIn)),
              0,
            );
        }
        const pNormal = pVec[i] - pvLocal;
        if (pNormal < minSprinklerNormalPsi) minSprinklerNormalPsi = pNormal;
        totalDemandFlowGpm += k * Math.sqrt(Math.max(0.05, pNormal));
      } else if ((node.fixedFlowGpm ?? 0) > 0) {
        totalDemandFlowGpm += node.fixedFlowGpm!;
      }
    }

    return {
      converged,
      pressuresPsi,
      edgeFlowsGpm: latest.flows,
      minOperatingSprinklerNormalPsi: Number.isFinite(minSprinklerNormalPsi) ? minSprinklerNormalPsi : 0,
      totalDemandFlowGpm,
    };
  };

  const minRequiredSprinklerPsi = Math.max(geom.remoteHeadPressurePsi, 7.0);
  const solveBisectDense = (activeSprinklerIds: Set<string>) => {
    let loP = Math.max(minRequiredSprinklerPsi, 7.0);
    let resLo = solveAtRootDense(loP, activeSprinklerIds);
    let hiP = Math.max(loP + 40.0, loP * 2.0);
    let resHi = solveAtRootDense(hiP, activeSprinklerIds, resLo.pressuresPsi);
    for (let expand = 0; expand < 12; expand++) {
      if (resHi.minOperatingSprinklerNormalPsi >= minRequiredSprinklerPsi) break;
      loP = hiP;
      resLo = resHi;
      hiP *= 2.0;
      resHi = solveAtRootDense(hiP, activeSprinklerIds, resLo.pressuresPsi);
    }
    let bestRes = resHi;
    let bestRoot = hiP;
    for (let bis = 0; bis < 28; bis++) {
      const midP = 0.5 * (loP + hiP);
      const resMid = solveAtRootDense(midP, activeSprinklerIds, bestRes.pressuresPsi);
      bestRes = resMid;
      bestRoot = midP;
      const diff = resMid.minOperatingSprinklerNormalPsi - minRequiredSprinklerPsi;
      if (Math.abs(diff) <= 1e-5 && resMid.converged) break;
      if (diff >= 0) hiP = midP;
      else loP = midP;
    }
    return { solveInstance: bestRes, rootPressurePsi: bestRoot };
  };

  const sprinklerNodes = nodes.filter((n) => n.kind === "SPRINKLER");
  let peakRun = solveBisectDense(new Set(sprinklerNodes.map((n) => n.id)));
  if (sprinklerNodes.length > 3) {
    const sortedByX = [...sprinklerNodes].sort((a, b) => a.xFt - b.xFt || a.yFt - b.yFt);
    const activeCount = Math.min(sortedByX.length, Math.max(3, sortedByX.length - 1));
    for (const off of [-1, 1]) {
      const start = Math.max(0, Math.min(sortedByX.length - activeCount, off < 0 ? 0 : 1));
      const subset = new Set(sortedByX.slice(start, start + activeCount).map((n) => n.id));
      const shiftedRun = solveBisectDense(subset);
      if (shiftedRun.solveInstance.converged && shiftedRun.rootPressurePsi > peakRun.rootPressurePsi + 0.05) {
        peakRun = shiftedRun;
      }
    }
  }

  const riserEdge = edges.find((e) => e.group === "RISER") ?? edges[edges.length - 1];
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
  const totalSprinklerFlowGpm = peakRun.solveInstance.totalDemandFlowGpm;
  const riserValveEval = evaluateRiserValves(
    input.riserValveIds ?? [],
    riserNominalInUsed,
    totalSprinklerFlowGpm + insideHose,
    input.riserCustomValveLossPsi,
  );
  let edgeValveLossSumPsi = 0;
  for (const prep of preparedEdges) {
    const absQ = Math.abs(peakRun.solveInstance.edgeFlowsGpm.get(prep.edge.id) ?? 0);
    edgeValveLossSumPsi += refEdgeLossMagnitudePsi(prep, absQ, frictionModel, fluidProps).valveLossPsi;
  }
  const riserValveAllowancePsi =
    riserValveEval.source === "VALVE_CURVE"
      ? riserValveEval.totalLossPsi
      : edgeValveLossSumPsi > 0
        ? 0
        : input.heuristics.riserValveLossPsi;
  const systemDemandPressurePsi = peakRun.rootPressurePsi + riserValveAllowancePsi;

  const maxZFt = Math.max(
    0,
    ...nodes.filter((n) => !NON_HYDRAULIC_EQUIPMENT_KINDS.has(n.kind)).map((n) => n.zFt),
  );
  const staticElevationLossPsi =
    frictionModel === "darcy-weisbach"
      ? (fluidProps.densityLbPerFt3 / 144.0) * (maxZFt - rootNode.zFt)
      : elevationLossPsi(maxZFt - rootNode.zFt);

  const cmEdge = edges.find((e) => e.group === "CROSS_MAIN");
  const fmEdge = edges.find((e) => e.group === "FEED_MAIN");
  const denseHydraulics: TreeHydraulicsResult = {
    hydraulicSteps: [],
    sprinklerFlowGpm: totalSprinklerFlowGpm,
    systemDemandPressurePsi,
    staticElevationLossPsi,
    riserValveAllowancePsi,
    remoteHeadFlowGpm:
      input.kFactor * Math.sqrt(Math.max(7.0, peakRun.solveInstance.minOperatingSprinklerNormalPsi)),
    remoteHeadPressurePsi: Math.max(7.0, peakRun.solveInstance.minOperatingSprinklerNormalPsi),
    remoteJunctionPressurePsi: peakRun.solveInstance.minOperatingSprinklerNormalPsi,
    branchKFactorFull: input.kFactor,
    branchKFactorLast: input.kFactor,
    cFactorUsed: resolveEdgeCFactor(
      input.pipeMaterialId,
      input.systemType,
      input.hasListedNitrogenGenerator98Pct,
      input.cFactorOverride,
    ),
    recommendedCrossMainNominalIn: cmEdge?.nominalIn ?? "3",
    recommendedFeedMainNominalIn: fmEdge?.nominalIn ?? "4",
    recommendedRiserNominalIn: riserNominalInUsed,
    actualCrossMainNominalIn: cmEdge?.nominalIn ?? "3",
    actualFeedMainNominalIn: fmEdge?.nominalIn ?? "4",
    actualRiserNominalIn: riserNominalInUsed,
    remoteArea: {
      ...geom,
      remoteHeadPressurePsi: Math.max(7.0, peakRun.solveInstance.minOperatingSprinklerNormalPsi),
    },
  };
  const equipAndCurves = sizeEquipmentAndCurves(input, denseHydraulics);

  return {
    inputHash: computeDeterministicHash64(input),
    pressuresPsi: peakRun.solveInstance.pressuresPsi,
    edgeFlowsGpm: peakRun.solveInstance.edgeFlowsGpm,
    sprinklerFlowGpm: equipAndCurves.demand.sprinklerFlowGpm,
    pumpDemandFlowGpm: equipAndCurves.demand.pumpDemandFlowGpm,
    tankDemandFlowGpm: equipAndCurves.demand.tankDemandFlowGpm,
    systemDemandPressurePsi: equipAndCurves.demand.systemDemandPressurePsi,
    ratedFlowGpm: equipAndCurves.equipment.ratedFlowGpm,
    ratedNetPressurePsi: equipAndCurves.equipment.ratedNetPressurePsi,
  };
}

// ============================================================================
// Network Builders: (a) 2-Loop Grid and (b) 270+ Node Multi-Zone Grid
// ============================================================================

function makeEdge(
  id: string,
  group: "BRANCH" | "CROSS_MAIN" | "FEED_MAIN" | "RISER",
  fromNodeId: string,
  toNodeId: string,
  lengthFt: number,
  nominalIn: NominalPipeSize,
): GraphEdge {
  return {
    id,
    group,
    fromNodeId,
    toNodeId,
    lengthFt,
    nominalIn,
    materialId: "BLACK_STEEL_SCH40",
    isSizeLocked: false,
    autoDetectFittings: true,
    use3DGeometryLength: true,
    fittings: [],
  };
}

function buildTwoLoopGriddedInput(overrides: Partial<ProjectInput> = {}): ProjectInput {
  const nodes: GraphNode[] = [
    { id: "M_A1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "H_1_1", kind: "SPRINKLER", xFt: 12, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "H_1_2", kind: "SPRINKLER", xFt: 24, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "M_B1", kind: "SPRINKLER", xFt: 36, yFt: 0, zFt: 15, kFactor: 5.6 },
    { id: "M_A2", kind: "SPRINKLER", xFt: 0, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "H_2_1", kind: "SPRINKLER", xFt: 12, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "H_2_2", kind: "SPRINKLER", xFt: 24, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "M_B2", kind: "SPRINKLER", xFt: 36, yFt: 12, zFt: 15, kFactor: 5.6 },
    { id: "R_TOP", kind: "RISER_TOP", xFt: -20, yFt: 0, zFt: 15 },
    { id: "R_BASE", kind: "RISER_BASE", xFt: -20, yFt: 0, zFt: 0 },
  ];

  const edges: GraphEdge[] = [
    makeEdge("E_B1_1", "BRANCH", "M_A1", "H_1_1", 12, "1-1/2"),
    makeEdge("E_B1_2", "BRANCH", "H_1_1", "H_1_2", 12, "1-1/2"),
    makeEdge("E_B1_3", "BRANCH", "H_1_2", "M_B1", 12, "1-1/2"),
    makeEdge("E_B2_1", "BRANCH", "M_A2", "H_2_1", 12, "1-1/2"),
    makeEdge("E_B2_2", "BRANCH", "H_2_1", "H_2_2", 12, "1-1/2"),
    makeEdge("E_B2_3", "BRANCH", "H_2_2", "M_B2", 12, "1-1/2"),
    makeEdge("E_CMA_1", "CROSS_MAIN", "M_A1", "M_A2", 12, "3"),
    makeEdge("E_CMB_1", "CROSS_MAIN", "M_B1", "M_B2", 12, "2-1/2"),
    makeEdge("E_FM_1", "FEED_MAIN", "R_TOP", "M_A1", 20, "4"),
    makeEdge("E_LOOP_TIE", "CROSS_MAIN", "R_TOP", "M_A2", 23.3238, "3"),
    makeEdge("E_RISER_1", "RISER", "R_TOP", "R_BASE", 15, "4"),
  ];

  return ProjectInputSchema.parse({
    schemaVersion: 4,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "Sparse vs Dense 2-Loop Gridded Parity Test",
      preparedByPme: "Engr. Sparse Parity, PME",
      prcLicenseNo: "0099112",
    },
    hazardClass: "OH1",
    systemType: "wet",
    layout: "gridded",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    riserValveIds: ["WET_ALARM_CHECK", "OSY_GATE_CV"],
    kFactor: 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    network: { kind: "graph", nodes, edges },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    ...overrides,
  });
}

/**
 * Builds a 278-node multi-zone gridded network:
 * - High-bay 11x11 grid (121 nodes at z=28 ft, 22 active sprinklers + 99 standby junctions)
 * - West wing 5x12 looped grid (60 nodes at z=16 ft, 6 active sprinklers + 54 standby junctions)
 * - East wing 5x12 looped grid (60 nodes at z=16 ft, 3 active sprinklers + 57 standby junctions)
 * - Mezzanine 4x8 looped sub-grid (32 nodes at z=12 ft, 2 active sprinklers + 30 standby junctions)
 * - Riser & feed header backbone (5 nodes: R_BASE, R_TOP, HDR_HB, HDR_W, HDR_E)
 * Total: 278 nodes (33 active sprinklers + 243 standby/header junctions + 2 riser nodes).
 */
function buildMultiZone278NodeGriddedInput(): ProjectInput {
  const nodes: GraphNode[] = [];
  const edges: GraphEdge[] = [];
  let edgeSeq = 1;
  const addEdge = (
    group: "BRANCH" | "CROSS_MAIN" | "FEED_MAIN" | "RISER",
    u: string,
    v: string,
    lenFt: number,
    nom: NominalPipeSize,
  ) => {
    edges.push(makeEdge(`E_${edgeSeq++}`, group, u, v, lenFt, nom));
  };

  // 1. Riser & header backbone (5 nodes)
  nodes.push(
    { id: "R_BASE", kind: "RISER_BASE", xFt: -40, yFt: 0, zFt: 0 },
    { id: "R_TOP", kind: "RISER_TOP", xFt: -40, yFt: 0, zFt: 28 },
    { id: "HDR_HB", kind: "JUNCTION", xFt: -15, yFt: 0, zFt: 28 },
    { id: "HDR_W", kind: "JUNCTION", xFt: -15, yFt: 160, zFt: 16 },
    { id: "HDR_E", kind: "JUNCTION", xFt: 145, yFt: 0, zFt: 16 },
  );
  addEdge("RISER", "R_TOP", "R_BASE", 28, "6");
  addEdge("FEED_MAIN", "R_TOP", "HDR_HB", 25, "6");
  addEdge("FEED_MAIN", "HDR_HB", "HDR_W", 160.45, "4");
  addEdge("FEED_MAIN", "HDR_HB", "HDR_E", 160.45, "4");

  // 2. High-bay 11x11 grid (121 nodes, z=28 ft, 22 active sprinklers in remote corner)
  const hbId = (r: number, c: number) => `HB_${r}_${c}`;
  let hbActiveCount = 0;
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 11; c++) {
      const isSprinkler = r >= 7 && c >= 5 && hbActiveCount < 22;
      if (isSprinkler) hbActiveCount++;
      nodes.push({
        id: hbId(r, c),
        kind: isSprinkler ? "SPRINKLER" : "JUNCTION",
        xFt: c * 12,
        yFt: r * 10,
        zFt: 28,
        ...(isSprinkler ? { kFactor: 8.0 } : {}),
      });
    }
  }
  // Branch lines across all 11 rows
  for (let r = 0; r < 11; r++) {
    for (let c = 0; c < 10; c++) {
      addEdge("BRANCH", hbId(r, c), hbId(r, c + 1), 12, "1-1/2");
    }
  }
  // Cross mains at c=0, c=5, and c=10 (full closed multi-bay grid)
  for (let r = 0; r < 10; r++) {
    addEdge("CROSS_MAIN", hbId(r, 0), hbId(r + 1, 0), 10, "4");
    addEdge("CROSS_MAIN", hbId(r, 5), hbId(r + 1, 5), 10, "3");
    addEdge("CROSS_MAIN", hbId(r, 10), hbId(r + 1, 10), 10, "3");
  }
  addEdge("FEED_MAIN", "HDR_HB", hbId(0, 0), 15, "6");
  addEdge("FEED_MAIN", "HDR_HB", hbId(5, 0), 52.2, "4");

  // 3. West Wing 5x12 grid (60 nodes, z=16 ft, 6 active sprinklers)
  const wwId = (r: number, c: number) => `WW_${r}_${c}`;
  let wwActiveCount = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 12; c++) {
      const isSprinkler = r >= 3 && c >= 9 && wwActiveCount < 6;
      if (isSprinkler) wwActiveCount++;
      nodes.push({
        id: wwId(r, c),
        kind: isSprinkler ? "SPRINKLER" : "JUNCTION",
        xFt: c * 10,
        yFt: 160 + r * 10,
        zFt: 16,
        ...(isSprinkler ? { kFactor: 8.0 } : {}),
      });
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 11; c++) {
      addEdge("BRANCH", wwId(r, c), wwId(r, c + 1), 10, "1-1/2");
    }
  }
  for (let r = 0; r < 4; r++) {
    addEdge("CROSS_MAIN", wwId(r, 0), wwId(r + 1, 0), 10, "3");
    addEdge("CROSS_MAIN", wwId(r, 11), wwId(r + 1, 11), 10, "2-1/2");
  }
  addEdge("FEED_MAIN", "HDR_W", wwId(0, 0), 15, "4");

  // 4. East Wing 5x12 grid (60 nodes, z=16 ft, 3 active sprinklers)
  const ewId = (r: number, c: number) => `EW_${r}_${c}`;
  let ewActiveCount = 0;
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 12; c++) {
      const isSprinkler = r === 4 && c >= 9 && ewActiveCount < 3;
      if (isSprinkler) ewActiveCount++;
      nodes.push({
        id: ewId(r, c),
        kind: isSprinkler ? "SPRINKLER" : "JUNCTION",
        xFt: 160 + c * 10,
        yFt: r * 10,
        zFt: 16,
        ...(isSprinkler ? { kFactor: 8.0 } : {}),
      });
    }
  }
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 11; c++) {
      addEdge("BRANCH", ewId(r, c), ewId(r, c + 1), 10, "1-1/2");
    }
  }
  for (let r = 0; r < 4; r++) {
    addEdge("CROSS_MAIN", ewId(r, 0), ewId(r + 1, 0), 10, "3");
    addEdge("CROSS_MAIN", ewId(r, 11), ewId(r + 1, 11), 10, "2-1/2");
  }
  addEdge("FEED_MAIN", "HDR_E", ewId(0, 0), 15, "4");

  // 5. Mezzanine 4x8 sub-grid (32 nodes, z=12 ft, 2 active sprinklers)
  const mzId = (r: number, c: number) => `MZ_${r}_${c}`;
  let mzActiveCount = 0;
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 8; c++) {
      const isSprinkler = r === 3 && c >= 6 && mzActiveCount < 2;
      if (isSprinkler) mzActiveCount++;
      nodes.push({
        id: mzId(r, c),
        kind: isSprinkler ? "SPRINKLER" : "JUNCTION",
        xFt: 160 + c * 10,
        yFt: 80 + r * 10,
        zFt: 12,
        ...(isSprinkler ? { kFactor: 8.0 } : {}),
      });
    }
  }
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 7; c++) {
      addEdge("BRANCH", mzId(r, c), mzId(r, c + 1), 10, "1-1/2");
    }
  }
  for (let r = 0; r < 3; r++) {
    addEdge("CROSS_MAIN", mzId(r, 0), mzId(r + 1, 0), 10, "2-1/2");
    addEdge("CROSS_MAIN", mzId(r, 7), mzId(r + 1, 7), 10, "2");
  }
  addEdge("FEED_MAIN", "HDR_E", mzId(0, 0), 81.5, "3");

  return ProjectInputSchema.parse({
    schemaVersion: 4,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "278-Node Multi-Zone High-Bay + Wings + Mezzanine Gridded Parity Test",
      preparedByPme: "Engr. Sparse Parity, PME",
      prcLicenseNo: "0099112",
    },
    hazardClass: "OH2",
    systemType: "wet",
    layout: "gridded",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    riserValveIds: ["WET_ALARM_CHECK", "OSY_GATE_CV"],
    kFactor: 8.0,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    network: { kind: "graph", nodes, edges },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
  });
}

function assertFullParity(
  input: ProjectInput,
  sparseRes: ReturnType<typeof solve>,
  denseRef: DenseReferenceResult,
) {
  expect(AFSSResultSchema.safeParse(sparseRes).success).toBe(true);
  expect(sparseRes.status).not.toBe("BLOCK");
  expect(sparseRes.payload).not.toBeNull();
  expect(sparseRes.inputHash).toBe(denseRef.inputHash);

  const payload = sparseRes.payload!;
  expect(payload.griddedSolverSummary?.converged).toBe(true);

  // Total demand flow & system demand pressure parity (<= 1e-6)
  expect(Math.abs(payload.demand.sprinklerFlowGpm - denseRef.sprinklerFlowGpm)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(payload.demand.pumpDemandFlowGpm - denseRef.pumpDemandFlowGpm)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(payload.demand.tankDemandFlowGpm - denseRef.tankDemandFlowGpm)).toBeLessThanOrEqual(1e-6);
  expect(
    Math.abs(payload.demand.systemDemandPressurePsi - denseRef.systemDemandPressurePsi),
  ).toBeLessThanOrEqual(1e-6);

  // Rated pump flow & pressure parity (<= 1e-6)
  expect(Math.abs(payload.equipment.ratedFlowGpm - denseRef.ratedFlowGpm)).toBeLessThanOrEqual(1e-6);
  expect(Math.abs(payload.equipment.ratedNetPressurePsi - denseRef.ratedNetPressurePsi)).toBeLessThanOrEqual(
    1e-6,
  );

  // Pipe flows & all nodal pressures parity (<= 1e-6)
  const sparseNodePressures = new Map<string, number>();
  for (const step of payload.hydraulicSteps) {
    const refFlow = Math.abs(denseRef.edgeFlowsGpm.get(step.edgeId) ?? 0);
    expect(Math.abs(step.cumulativeFlowGpm - refFlow)).toBeLessThanOrEqual(1e-6);

    const refPFrom = denseRef.pressuresPsi.get(step.fromNodeId);
    const refPTo = denseRef.pressuresPsi.get(step.toNodeId);
    expect(refPFrom).toBeDefined();
    expect(refPTo).toBeDefined();
    expect(Math.abs(step.upstreamTotalPressurePsi - refPFrom!)).toBeLessThanOrEqual(1e-6);
    expect(Math.abs(step.downstreamTotalPressurePsi - refPTo!)).toBeLessThanOrEqual(1e-6);

    sparseNodePressures.set(step.fromNodeId, step.upstreamTotalPressurePsi);
    sparseNodePressures.set(step.toNodeId, step.downstreamTotalPressurePsi);
  }

  // Ensure every hydraulic node in the dense reference was checked with <= 1e-6 error
  expect(sparseNodePressures.size).toBe(denseRef.pressuresPsi.size);
  for (const [nodeId, refPsi] of denseRef.pressuresPsi.entries()) {
    const sparsePsi = sparseNodePressures.get(nodeId);
    expect(sparsePsi).toBeDefined();
    expect(Math.abs(sparsePsi! - refPsi)).toBeLessThanOrEqual(1e-6);
  }
}

describe("Sparse Symmetric Minimum-Degree Solver Parity & Performance (Phase 1A)", () => {
  it("matches dense Gaussian elimination on direct linear systems and handles edge cases", () => {
    // Empty system
    expect(solveSparseSymmetricSystem(new Float64Array(0), [], [])).toEqual([]);

    // Singular zero-pivot guard (|pivot| < 1e-14 -> null)
    const singularDiag = new Float64Array([2, 1e-15]);
    const singularOff = [new Map<number, number>(), new Map<number, number>()];
    expect(solveSparseSymmetricSystem(singularDiag, singularOff, [1, 1])).toBeNull();

    // Mixed graph: degree-1 stub (0) -> degree-2 chain (1) -> 4-node loop core (2,3,4,5) -> degree-1 stub (6)
    const n = 7;
    const diag = new Float64Array(n);
    const offDiag: Map<number, number>[] = Array.from({ length: n }, () => new Map<number, number>());
    const edges: Array<[number, number, number]> = [
      [0, 1, 2.5],
      [1, 2, 3.0],
      [2, 3, 4.2],
      [3, 4, 1.8],
      [4, 5, 3.6],
      [5, 2, 2.1],
      [2, 4, 1.4],
      [5, 6, 5.0],
    ];
    for (const [u, v, g] of edges) {
      diag[u] += g;
      diag[v] += g;
      offDiag[u].set(v, (offDiag[u].get(v) ?? 0) - g);
      offDiag[v].set(u, (offDiag[v].get(u) ?? 0) - g);
    }
    // Anchor node 2 to supply + sprinkler conductances on 0, 4, 6
    diag[2] += 10.0;
    diag[0] += 0.8;
    diag[4] += 1.2;
    diag[6] += 0.9;

    const rhs = [1.5, -0.4, 12.0, 0.3, -2.1, 0.7, -1.1];
    const denseA: number[][] = Array.from({ length: n }, (_, i) => {
      const row = new Array<number>(n).fill(0);
      row[i] = diag[i];
      for (const [j, val] of offDiag[i]) row[j] = val;
      return row;
    });

    const sparseX = solveSparseSymmetricSystem(diag, offDiag, rhs);
    const denseX = referenceDenseLinearSolve(denseA, rhs);
    expect(sparseX).not.toBeNull();
    expect(denseX).not.toBeNull();
    for (let i = 0; i < n; i++) {
      expect(Math.abs(sparseX![i] - denseX![i])).toBeLessThanOrEqual(1e-12);
    }
  });

  it("achieves exact parity (<= 1e-6) against dense solver on a 2-loop gridded network", () => {
    const input = buildTwoLoopGriddedInput();
    const sparseRes = solve(input);
    const denseRef = referenceDenseSolveGridded(input);
    assertFullParity(input, sparseRes, denseRef);
  });

  it("achieves exact parity (<= 1e-6) on a 2-loop gridded network with velocity pressure enabled", () => {
    const input = buildTwoLoopGriddedInput({ includeVelocityPressure: true });
    const sparseRes = solve(input);
    const denseRef = referenceDenseSolveGridded(input);
    assertFullParity(input, sparseRes, denseRef);
  });

  it(
    "achieves exact parity (<= 1e-6) and < 1000 ms runtime on a 278-node multi-zone gridded network",
    { timeout: 30000 },
    () => {
      const input = buildMultiZone278NodeGriddedInput();
      expect(input.network.kind).toBe("graph");
      if (input.network.kind === "graph") {
        expect(input.network.nodes.length).toBeGreaterThanOrEqual(270);
        const activeSprinklers = input.network.nodes.filter((n) => n.kind === "SPRINKLER");
        expect(activeSprinklers.length).toBe(33);
      }

      const t0 = performance.now();
      const sparseRes = solve(input);
      const elapsedMs = performance.now() - t0;

      expect(elapsedMs).toBeLessThan(1000);

      const denseRef = referenceDenseSolveGridded(input);
      assertFullParity(input, sparseRes, denseRef);
    },
  );
});
