import pipesCatalog from "../data/catalogs/pipes.json";
import nfpa13Data from "../data/standards/nfpa13-2022.json";
import type {
  FloorLevelSpec,
  HydraulicStepRow,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
  ReducerCallout,
  RoomPolygon,
  ValveLossBreakdownItem,
} from "../schema/afss.schema";
import { getValveLabel } from "./valves";

interface PipeCatalogCostWeightEntry {
  relativeCostPerFt?: Record<string, number | undefined>;
  waterFilledWeightLbPerFt?: Record<string, number | undefined>;
}

const DEFAULT_COST_PER_FT: Record<NominalPipeSize, number> = {
  "1": 3.5,
  "1-1/4": 4.5,
  "1-1/2": 5.5,
  "2": 7.5,
  "2-1/2": 10.5,
  "3": 13.5,
  "4": 20.0,
  "6": 36.0,
  "8": 58.0,
  "10": 85.0,
};

const DEFAULT_WATER_FILLED_LB_PER_FT: Record<NominalPipeSize, number> = {
  "1": 2.05,
  "1-1/4": 2.92,
  "1-1/2": 3.6,
  "2": 5.1,
  "2-1/2": 7.86,
  "3": 10.78,
  "4": 16.31,
  "6": 31.49,
  "8": 50.25,
  "10": 74.66,
};

const MATERIAL_COST_FACTOR: Record<PipeMaterialId, number> = {
  BLACK_STEEL_SCH40: 1.0,
  BLACK_STEEL_SCH10: 0.85,
  GALV_STEEL_SCH40: 1.2,
  CPVC_SDR13_5: 0.72,
  COPPER_TYPE_K: 1.85,
  COPPER_TYPE_L: 1.65,
  COPPER_TYPE_M: 1.45,
  DUCTILE_IRON_CL: 1.35,
  HDPE_DR11: 0.9,
};

const SMALL_PIPE_NOMINALS = new Set<NominalPipeSize>(["1", "1-1/4"]);

function isPointInRoomPolygon(
  xFt: number,
  yFt: number,
  vertices: ReadonlyArray<{ xFt: number; yFt: number }>,
): boolean {
  if (vertices.length < 3) {
    return false;
  }
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i]?.xFt ?? 0;
    const yi = vertices[i]?.yFt ?? 0;
    const xj = vertices[j]?.xFt ?? 0;
    const yj = vertices[j]?.yFt ?? 0;
    const intersect = yi > yFt !== yj > yFt && xFt < ((xj - xi) * (yFt - yi)) / (yj - yi || 1e-12) + xi;
    if (intersect) {
      inside = !inside;
    }
  }
  return inside;
}

function findMatchingRoomForNode(
  node: { xFt: number; yFt: number; zFt: number },
  boundaries: ReadonlyArray<RoomPolygon>,
  floorById: Map<string, FloorLevelSpec>,
): RoomPolygon | undefined {
  const candidates = boundaries.filter((room) => isPointInRoomPolygon(node.xFt, node.yFt, room.verticesFt));
  if (candidates.length === 0) {
    return undefined;
  }
  if (candidates.length === 1) {
    return candidates[0];
  }

  let bestRoom = candidates[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const room of candidates) {
    const floor = room.floorId ? floorById.get(room.floorId) : undefined;
    const slabZ = floor ? floor.slabElevationFt : 0;
    const ceilZ = slabZ + room.ceilingHeightFt;
    const withinFloor = node.zFt >= slabZ - 1e-6 && node.zFt <= ceilZ + 1e-6;
    const score = Math.abs(node.zFt - ceilZ) + (withinFloor ? 0 : 1000);
    if (score < bestScore) {
      bestScore = score;
      bestRoom = room;
    }
  }
  return bestRoom;
}

export function resolvePipeCostPerFt(materialId: PipeMaterialId, nominalIn: NominalPipeSize): number {
  const mat = (pipesCatalog.materials as Record<string, PipeCatalogCostWeightEntry | undefined>)[materialId];
  const catalogVal = mat?.relativeCostPerFt?.[nominalIn];
  if (typeof catalogVal === "number" && catalogVal > 0) {
    return catalogVal;
  }
  return DEFAULT_COST_PER_FT[nominalIn] * (MATERIAL_COST_FACTOR[materialId] ?? 1.0);
}

export function resolveWaterFilledWeightLbPerFt(
  materialId: PipeMaterialId,
  nominalIn: NominalPipeSize,
): number {
  const mat = (pipesCatalog.materials as Record<string, PipeCatalogCostWeightEntry | undefined>)[materialId];
  const catalogVal = mat?.waterFilledWeightLbPerFt?.[nominalIn];
  if (typeof catalogVal === "number" && catalogVal > 0) {
    return catalogVal;
  }
  const weightAdj = materialId.startsWith("CPVC") || materialId === "HDPE_DR11" ? 0.55 : 1.0;
  return DEFAULT_WATER_FILLED_LB_PER_FT[nominalIn] * weightAdj;
}

export interface BoqSummaryResult {
  totalSprinklerHeads: number;
  sprinklerLines: Array<{
    kFactor: number;
    orientation: string;
    temperatureRatingF: number;
    count: number;
  }>;
  pipeLines: Array<{
    materialId: PipeMaterialId;
    nominalIn: NominalPipeSize;
    totalLengthFt: number;
    estimatedCostIndex: number;
  }>;
  fittingLines: Array<{
    type: string;
    nominalIn: NominalPipeSize;
    count: number;
  }>;
  reducerLines: Array<{
    label: string;
    kind: "CONCENTRIC" | "ECCENTRIC";
    count: number;
  }>;
  valveLines: Array<{
    valveId: string;
    label: string;
    nominalIn: NominalPipeSize;
    count: number;
  }>;
  totalPipeLengthFt: number;
  totalEstimatedCostIndex: number;
}

export interface HangerSeismicScheduleResult {
  seismicFactorCp: number;
  totalHangers: number;
  totalWaterFilledWeightLb: number;
  totalSeismicLateralLoadLb: number;
  lines: Array<{
    nominalIn: NominalPipeSize;
    materialId: PipeMaterialId;
    totalLengthFt: number;
    maxHangerSpacingFt: number;
    hangerCount: number;
    waterFilledWeightLbPerFt: number;
    totalWeightLb: number;
    seismicLateralLoadLb: number;
  }>;
  citation: string;
}

/**
 * Aggregates automated Material Take-Off / Bill of Quantities from solved hydraulics & graph geometry (GM-46).
 */
export function computeBoqSummary(params: {
  input: ProjectInput;
  hydraulicSteps: HydraulicStepRow[];
  operatingHeadsN: number;
  recommendedOrientation: string;
  recommendedTempF: number;
  autoDetectedFittings?: Array<{ edgeId: string; fittings: Array<{ type: string; count: number }> }>;
  reducerCallouts?: ReducerCallout[];
  valveItems?: ValveLossBreakdownItem[];
}): BoqSummaryResult {
  const {
    input,
    hydraulicSteps,
    operatingHeadsN,
    recommendedOrientation,
    recommendedTempF,
    autoDetectedFittings,
    reducerCallouts,
    valveItems,
  } = params;

  // 1. Sprinkler heads
  const headMap = new Map<
    string,
    { kFactor: number; orientation: string; temperatureRatingF: number; count: number }
  >();
  if (input.network.kind === "graph") {
    const boundaries = input.network.boundaries ?? [];
    const floorById = new Map<string, FloorLevelSpec>((input.floors ?? []).map((floor) => [floor.id, floor]));
    const sprinklerNodes = input.network.nodes.filter((n) => n.kind === "SPRINKLER");
    for (const node of sprinklerNodes) {
      const matchedRoom =
        boundaries.length > 0 ? findMatchingRoomForNode(node, boundaries, floorById) : undefined;
      const useRoomProps = matchedRoom !== undefined && matchedRoom.sprinklerType !== "EXCLUDED";
      const orientation = useRoomProps
        ? (matchedRoom.sprinklerType ?? recommendedOrientation)
        : recommendedOrientation;
      const k = node.kFactor ?? (useRoomProps ? matchedRoom.kFactor : undefined) ?? input.kFactor;
      const tempF = useRoomProps ? (matchedRoom.temperatureRatingF ?? recommendedTempF) : recommendedTempF;
      const key = `${k}|${orientation}|${tempF}`;
      const existing = headMap.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        headMap.set(key, {
          kFactor: k,
          orientation,
          temperatureRatingF: tempF,
          count: 1,
        });
      }
    }
  } else {
    headMap.set(`${input.kFactor}|${recommendedOrientation}|${recommendedTempF}`, {
      kFactor: input.kFactor,
      orientation: recommendedOrientation,
      temperatureRatingF: recommendedTempF,
      count: operatingHeadsN,
    });
  }
  const sprinklerLines = Array.from(headMap.values());
  const totalSprinklerHeads = sprinklerLines.reduce((sum, l) => sum + l.count, 0);

  // 2. Pipe runs
  const pipeMap = new Map<
    string,
    {
      materialId: PipeMaterialId;
      nominalIn: NominalPipeSize;
      totalLengthFt: number;
      estimatedCostIndex: number;
    }
  >();
  if (input.network.kind === "graph") {
    const stepByEdge = new Map(hydraulicSteps.map((s) => [s.edgeId, s]));
    for (const edge of input.network.edges) {
      const step = stepByEdge.get(edge.id);
      const nom = step?.nominalIn ?? edge.nominalIn;
      const len = step?.straightLengthFt ?? edge.lengthFt;
      const key = `${edge.materialId}|${nom}`;
      const costAdd = len * resolvePipeCostPerFt(edge.materialId, nom);
      const existing = pipeMap.get(key);
      if (existing) {
        existing.totalLengthFt += len;
        existing.estimatedCostIndex += costAdd;
      } else {
        pipeMap.set(key, {
          materialId: edge.materialId,
          nominalIn: nom,
          totalLengthFt: len,
          estimatedCostIndex: costAdd,
        });
      }
    }
  } else {
    for (const step of hydraulicSteps) {
      const key = `${input.pipeMaterialId}|${step.nominalIn}`;
      const costAdd = step.straightLengthFt * resolvePipeCostPerFt(input.pipeMaterialId, step.nominalIn);
      const existing = pipeMap.get(key);
      if (existing) {
        existing.totalLengthFt += step.straightLengthFt;
        existing.estimatedCostIndex += costAdd;
      } else {
        pipeMap.set(key, {
          materialId: input.pipeMaterialId,
          nominalIn: step.nominalIn,
          totalLengthFt: step.straightLengthFt,
          estimatedCostIndex: costAdd,
        });
      }
    }
  }
  const pipeLines = Array.from(pipeMap.values());
  const totalPipeLengthFt = pipeLines.reduce((s, p) => s + p.totalLengthFt, 0);
  const totalEstimatedCostIndex = pipeLines.reduce((s, p) => s + p.estimatedCostIndex, 0);

  // 3. Fittings (merge auto-detected + manual identical to spatialDetector / griddedSolver)
  const geometryFittingTypes = new Set(["ELBOW_45", "ELBOW_90", "TEE_THROUGH", "TEE_BRANCH", "REDUCER"]);
  const fittingMap = new Map<string, { type: string; nominalIn: NominalPipeSize; count: number }>();
  if (input.network.kind === "graph") {
    const detectedByEdge = new Map((autoDetectedFittings ?? []).map((d) => [d.edgeId, d.fittings]));
    const stepByEdge = new Map(hydraulicSteps.map((s) => [s.edgeId, s]));
    for (const edge of input.network.edges) {
      const nom = stepByEdge.get(edge.id)?.nominalIn ?? edge.nominalIn;
      const autoList = edge.autoDetectFittings ? (detectedByEdge.get(edge.id) ?? []) : [];
      const mergedByType = new Map<string, number>();
      for (const a of autoList) {
        if (a.count > 0) mergedByType.set(a.type, a.count);
      }
      for (const m of edge.fittings) {
        if (m.count <= 0) continue;
        if (geometryFittingTypes.has(m.type)) {
          mergedByType.set(m.type, Math.max(mergedByType.get(m.type) ?? 0, m.count));
        } else {
          mergedByType.set(m.type, (mergedByType.get(m.type) ?? 0) + m.count);
        }
      }
      for (const [type, count] of mergedByType.entries()) {
        if (count <= 0) continue;
        const key = `${type}|${nom}`;
        const prev = fittingMap.get(key);
        if (prev) {
          prev.count += count;
        } else {
          fittingMap.set(key, { type, nominalIn: nom, count });
        }
      }
    }
  }
  const fittingLines = Array.from(fittingMap.values());

  // 4. Reducers
  const reducerMap = new Map<string, { label: string; kind: "CONCENTRIC" | "ECCENTRIC"; count: number }>();
  for (const rc of reducerCallouts ?? []) {
    const key = `${rc.label}|${rc.kind}`;
    const prev = reducerMap.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      reducerMap.set(key, { label: rc.label, kind: rc.kind, count: 1 });
    }
  }
  const reducerLines = Array.from(reducerMap.values());

  // 5. Valves
  const valveMap = new Map<
    string,
    { valveId: string; label: string; nominalIn: NominalPipeSize; count: number }
  >();
  for (const item of valveItems ?? []) {
    const key = `${item.valveId}|${item.nominalIn}`;
    const prev = valveMap.get(key);
    if (prev) {
      prev.count += 1;
    } else {
      valveMap.set(key, {
        valveId: item.valveId,
        label: item.label,
        nominalIn: item.nominalIn,
        count: 1,
      });
    }
  }
  if (valveMap.size === 0 && input.riserValveIds && input.riserValveIds.length > 0) {
    const riserNom =
      hydraulicSteps.find((s) => s.group === "RISER")?.nominalIn ??
      hydraulicSteps[hydraulicSteps.length - 1]?.nominalIn ??
      "4";
    for (const vId of input.riserValveIds) {
      const key = `${vId}|${riserNom}`;
      const prev = valveMap.get(key);
      if (prev) {
        prev.count += 1;
      } else {
        valveMap.set(key, {
          valveId: vId,
          label: getValveLabel(vId),
          nominalIn: riserNom,
          count: 1,
        });
      }
    }
  }
  const valveLines = Array.from(valveMap.values());

  return {
    totalSprinklerHeads,
    sprinklerLines,
    pipeLines,
    fittingLines,
    reducerLines,
    valveLines,
    totalPipeLengthFt,
    totalEstimatedCostIndex,
  };
}

/**
 * Computes NFPA 13 Chapters 17–18 hanger counts, water-filled pipe weight Wp,
 * and seismic lateral bracing force Fpw = Cp * Wp (GM-46).
 */
export function computeHangerSeismicSchedule(boq: BoqSummaryResult): HangerSeismicScheduleResult {
  const hsRules = nfpa13Data.hangerSeismicRules;
  const seismicFactorCp = hsRules.defaultSeismicCp;

  const lines = boq.pipeLines.map((line) => {
    const isSmall = SMALL_PIPE_NOMINALS.has(line.nominalIn);
    const maxHangerSpacingFt = isSmall
      ? hsRules.maxHangerSpacingFtSmallPipe
      : hsRules.maxHangerSpacingFtLargePipe;
    const hangerCount =
      line.totalLengthFt > 0 ? Math.max(1, Math.ceil(line.totalLengthFt / maxHangerSpacingFt)) : 0;
    const waterFilledWeightLbPerFt = resolveWaterFilledWeightLbPerFt(line.materialId, line.nominalIn);
    const totalWeightLb = line.totalLengthFt * waterFilledWeightLbPerFt;
    const seismicLateralLoadLb = totalWeightLb * seismicFactorCp;

    return {
      nominalIn: line.nominalIn,
      materialId: line.materialId,
      totalLengthFt: line.totalLengthFt,
      maxHangerSpacingFt,
      hangerCount,
      waterFilledWeightLbPerFt,
      totalWeightLb,
      seismicLateralLoadLb,
    };
  });

  const totalHangers = lines.reduce((s, l) => s + l.hangerCount, 0);
  const totalWaterFilledWeightLb = lines.reduce((s, l) => s + l.totalWeightLb, 0);
  const totalSeismicLateralLoadLb = lines.reduce((s, l) => s + l.seismicLateralLoadLb, 0);

  return {
    seismicFactorCp,
    totalHangers,
    totalWaterFilledWeightLb,
    totalSeismicLateralLoadLb,
    lines,
    citation: "NFPA 13 (2022) Chapters 17 & 18 (Hanger Spacing & Seismic Lateral Load Fpw = Cp * Wp)",
  };
}
