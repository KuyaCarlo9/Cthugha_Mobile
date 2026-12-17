import nfpa13Data from "../../data/standards/nfpa13-2022.json";
import { recommendSprinkler, validateSpatialLayout } from "../../engine/index";
import type { AFSSResult, GraphNode, HazardClass, ProjectInput, RoomPolygon } from "../../schema/afss.schema";
import {
  type Point2DFt,
  computePolygonAreaFt2,
  computePolygonBounds,
  findDetachedZoneIds,
  isPointInPolygon2D,
} from "./svgPointerMath";

export interface ZoneCoverageMetaInput {
  floorElevFt?: number;
  storageHeightFt?: number;
}

export interface HeadCoverageMetaInput {
  orientationOverride?: "PENDENT" | "UPRIGHT" | "SIDEWALL";
  sidewallAzimuthDeg?: number;
  isStandbyHead?: boolean;
}

export interface Nfpa13CoverageLimits {
  maxAreaFt2: number;
  maxSpacingFt: number;
  minSpacingFt: number;
  minWallDistFt: number;
  maxWallDistFt: number;
  minClearanceFt: number;
  maxCeilingHeightFt: number;
  listedMinPressurePsi: number;
  modeLabel: string;
}

export interface SolvedHeadPressure {
  pressurePsi: number;
  isSolvedPressure: boolean;
}

export interface SprinklerHeadCoverageEval {
  nodeId: string;
  xFt: number;
  yFt: number;
  zFt: number;
  zoneId: string | null;
  floorElevFt: number;
  ceilingHeightFt: number;
  storageHeightFt: number;
  clearDropFt: number;
  minRequiredClearanceFt: number;
  kFactor: number;
  pressurePsi: number;
  isSolvedPressure: boolean;
  flowGpm: number;
  effectiveReachFt: number;
  wettedAreaFt2: number;
  maxAllowedAreaFt2: number;
  maxAllowedSpacingFt: number;
  orientation: "PENDENT" | "UPRIGHT" | "SIDEWALL";
  sidewallAzimuthDeg: number;
  footprintPolygonFt?: Point2DFt[];
  isObstructedClearance: boolean;
  exceedsQrCeiling20Ft: boolean;
  exceedsModeCeilingLimit: boolean;
  complianceStatus: "COMPLIANT" | "LOW_PRESSURE" | "OBSTRUCTED_CLEARANCE" | "HIGH_CEILING";
}

export interface ZoneCoverageSummary {
  zoneId: string;
  label: string;
  zoneAreaFt2: number;
  protectedPct: number;
  overlapPct: number;
  dryCellCount: number;
  totalSampleCount: number;
  headCount: number;
  isDetached: boolean;
}

export interface CoverageInterferenceRing {
  id: string;
  kind: "COLD_SOLDERING" | "OBSTRUCTED_CLEARANCE";
  xFt: number;
  yFt: number;
  radiusFt: number;
  headIds: string[];
  label: string;
}

export interface FloorplanCoverageEvaluation {
  limits: Nfpa13CoverageLimits;
  heads: SprinklerHeadCoverageEval[];
  headById: Record<string, SprinklerHeadCoverageEval>;
  zones: ZoneCoverageSummary[];
  zoneById: Record<string, ZoneCoverageSummary>;
  interferenceRings: CoverageInterferenceRing[];
}

export interface EvaluateFloorplanCoverageParams {
  projectInput: ProjectInput;
  lastResult?: AFSSResult | null;
  nodes?: GraphNode[];
  boundaries?: RoomPolygon[];
  zoneMetaById?: Record<string, ZoneCoverageMetaInput>;
  headMetaById?: Record<string, HeadCoverageMetaInput>;
  sampleStepFt?: number;
}

function normalizeDeg360(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let norm = deg % 360;
  if (norm < 0) norm += 360;
  if (norm >= 360) norm -= 360;
  return Object.is(norm, -0) ? 0 : norm;
}

/**
 * Resolves NFPA 13 (2022) spatial, area, clearance, ceiling, and pressure limits
 * grounded in `src/data/standards/nfpa13-2022.json`.
 */
export function resolveNfpa13CoverageLimits(projectInput: ProjectInput): Nfpa13CoverageLimits {
  const spatialRules = nfpa13Data.spatialRules;
  const minSpacingFt = spatialRules.minHeadSpacingFt;
  const minWallDistFt = spatialRules.minWallClearanceFt;
  const wallRatio = spatialRules.maxWallClearanceRatio;

  const isStorageActive =
    projectInput.hazardClass === "STORAGE_OVER_12FT" || Boolean(projectInput.storageConfig?.enabled);

  if (isStorageActive) {
    const protectionMode =
      projectInput.storageConfig?.protectionMode ?? (projectInput.systemType === "dry" ? "CMSA" : "ESFR");
    const commodity = projectInput.storageConfig?.commodityClass ?? "CLASS_IV";
    const ceilingRefFt = projectInput.storageConfig?.ceilingHeightFt ?? projectInput.ceilingHeightFt ?? 30;

    if (protectionMode === "ESFR") {
      const esfrBands = nfpa13Data.storageRules.esfrByMaxCeilingFt;
      const matchedBand =
        esfrBands.find((b) => ceilingRefFt <= b.maxCeilingFt + 1e-6) ?? esfrBands[esfrBands.length - 1];
      const maxSpacingFt = ceilingRefFt > 30 ? 10 : 12;
      const maxAreaFt2 = 100;
      const minClearanceFt =
        projectInput.hazardClass === "STORAGE_OVER_12FT" || projectInput.storageConfig?.enabled ? 3.0 : 1.5;

      return {
        maxAreaFt2,
        maxSpacingFt,
        minSpacingFt,
        minWallDistFt,
        maxWallDistFt: maxSpacingFt * wallRatio,
        minClearanceFt,
        maxCeilingHeightFt: nfpa13Data.storageRules.maxStorageCeilingHeightFt,
        listedMinPressurePsi: matchedBand.minPressurePsi,
        modeLabel: "ESFR Storage (NFPA 13 Ch. 23)",
      };
    }

    if (protectionMode === "CMSA") {
      const cmsaTable = nfpa13Data.storageRules.cmsaHeadsByCommodity as Record<
        string,
        { operatingHeadsN: number; minPressurePsi: number; kFactor: number }
      >;
      const row = cmsaTable[commodity] ?? cmsaTable.CLASS_IV;
      const maxSpacingFt = 12;
      const maxAreaFt2 = 100;

      return {
        maxAreaFt2,
        maxSpacingFt,
        minSpacingFt,
        minWallDistFt,
        maxWallDistFt: maxSpacingFt * wallRatio,
        minClearanceFt: 1.5,
        maxCeilingHeightFt: 40.0,
        listedMinPressurePsi: row.minPressurePsi,
        modeLabel: "CMSA Storage (NFPA 13 Ch. 22)",
      };
    }

    // CMDA storage
    const maxSpacingFt = 12;
    const maxAreaFt2 = 100;
    return {
      maxAreaFt2,
      maxSpacingFt,
      minSpacingFt,
      minWallDistFt,
      maxWallDistFt: maxSpacingFt * wallRatio,
      minClearanceFt: 1.5,
      maxCeilingHeightFt: nfpa13Data.constants.maxCmdaCeilingHeightFt,
      listedMinPressurePsi: nfpa13Data.constants.minOperatingPressurePsi,
      modeLabel: "CMDA Storage (NFPA 13 Ch. 21)",
    };
  }

  const curveMode = projectInput.sprinklerCurveMode ?? "STANDARD_SPRAY";
  if (curveMode === "EXTENDED_COVERAGE") {
    const maxAreaFt2 = nfpa13Data.extendedCoverage.maxProtectionAreaFt2;
    const maxSpacingFt = nfpa13Data.extendedCoverage.maxSpacingFt;
    return {
      maxAreaFt2,
      maxSpacingFt,
      minSpacingFt,
      minWallDistFt,
      maxWallDistFt: maxSpacingFt * wallRatio,
      minClearanceFt: 1.5,
      maxCeilingHeightFt: spatialRules.cmdaCeilingMaxFt,
      listedMinPressurePsi: nfpa13Data.constants.minOperatingPressurePsi,
      modeLabel: "Extended Coverage (NFPA 13 §11.2)",
    };
  }

  if (curveMode === "RESIDENTIAL") {
    const maxAreaFt2 = nfpa13Data.residential.maxProtectionAreaFt2;
    const maxSpacingFt = nfpa13Data.residential.maxSpacingFt;
    return {
      maxAreaFt2,
      maxSpacingFt,
      minSpacingFt,
      minWallDistFt,
      maxWallDistFt: maxSpacingFt * wallRatio,
      minClearanceFt: 1.5,
      maxCeilingHeightFt: spatialRules.cmdaCeilingMaxFt,
      listedMinPressurePsi: nfpa13Data.residential.minOperatingPressurePsi,
      modeLabel: "Residential (NFPA 13 §19.4)",
    };
  }

  const haz: Exclude<HazardClass, "STORAGE_OVER_12FT"> =
    projectInput.hazardClass === "STORAGE_OVER_12FT" ? "OH1" : projectInput.hazardClass;
  const hazardSpec = nfpa13Data.hazards[haz];
  const effDensity = projectInput.designDensityGpmPerFt2Override ?? hazardSpec.designDensityGpmPerFt2;

  const isReducedExtraHazard = (haz === "EH1" || haz === "EH2") && effDensity < 0.25;
  const maxSpacingFt = isReducedExtraHazard ? 15.0 : hazardSpec.maxSpacingFt;
  const maxAreaFt2 = isReducedExtraHazard ? 130.0 : hazardSpec.maxProtectionAreaPerHeadFt2;

  return {
    maxAreaFt2,
    maxSpacingFt,
    minSpacingFt,
    minWallDistFt,
    maxWallDistFt: maxSpacingFt * wallRatio,
    minClearanceFt: 1.5,
    maxCeilingHeightFt: spatialRules.cmdaCeilingMaxFt,
    listedMinPressurePsi: nfpa13Data.constants.minOperatingPressurePsi,
    modeLabel: hazardSpec.label,
  };
}

/**
 * Extracts solved normal pressures (psi) per node from `lastResult.payload.hydraulicSteps`.
 * Falls back to `Math.max(7.0, node.minOperatingPressurePsi ?? limits.listedMinPressurePsi)`
 * with `isSolvedPressure: false` when blocked or unpiped.
 */
export function extractSolvedHeadPressures(
  nodes: GraphNode[],
  projectInput: ProjectInput,
  lastResult?: AFSSResult | null,
): Record<string, SolvedHeadPressure> {
  const limits = resolveNfpa13CoverageLimits(projectInput);
  const steps = lastResult?.payload?.hydraulicSteps ?? [];
  const isBlocked = !lastResult || lastResult.status === "BLOCK" || steps.length === 0;

  const solvedNormalPsiByNode = new Map<string, number>();
  if (!isBlocked) {
    for (const step of steps) {
      const downstreamNormal = projectInput.includeVelocityPressure
        ? Math.max(0.01, step.downstreamTotalPressurePsi - step.velocityPressurePsi)
        : step.downstreamTotalPressurePsi;
      if (Number.isFinite(downstreamNormal)) {
        solvedNormalPsiByNode.set(step.toNodeId, Math.max(0, downstreamNormal));
      }
    }
    for (const step of steps) {
      if (Number.isFinite(step.upstreamNormalPressurePsi)) {
        solvedNormalPsiByNode.set(step.fromNodeId, Math.max(0, step.upstreamNormalPressurePsi));
      }
    }
  }

  const out: Record<string, SolvedHeadPressure> = {};
  for (const node of nodes) {
    const solved = solvedNormalPsiByNode.get(node.id);
    if (solved !== undefined) {
      out[node.id] = {
        pressurePsi: solved,
        isSolvedPressure: true,
      };
    } else {
      out[node.id] = {
        pressurePsi: Math.max(7.0, node.minOperatingPressurePsi ?? limits.listedMinPressurePsi),
        isSolvedPressure: false,
      };
    }
  }
  return out;
}

function inferInwardSidewallAzimuthDeg(head: Point2DFt, zone: RoomPolygon | undefined): number {
  if (!zone || zone.verticesFt.length < 3) {
    return 0;
  }
  const verts = zone.verticesFt;
  let bestDist = Number.POSITIVE_INFINITY;
  let bestAzimuth = 0;

  for (let i = 0; i < verts.length; i++) {
    const a = verts[i];
    const b = verts[(i + 1) % verts.length];
    const dx = b.xFt - a.xFt;
    const dy = b.yFt - a.yFt;
    const lenSq = dx * dx + dy * dy;
    if (lenSq <= 1e-12) continue;
    const t = Math.max(0, Math.min(1, ((head.xFt - a.xFt) * dx + (head.yFt - a.yFt) * dy) / lenSq));
    const projX = a.xFt + t * dx;
    const projY = a.yFt + t * dy;
    const dist = Math.hypot(head.xFt - projX, head.yFt - projY);
    if (dist < bestDist) {
      bestDist = dist;
      const len = Math.sqrt(lenSq);
      const nx = -dy / len;
      const ny = dx / len;
      const probeDist = Math.max(0.25, Math.min(1.0, len * 0.25));
      const pPlus = { xFt: projX + nx * probeDist, yFt: projY + ny * probeDist };
      const pMinus = { xFt: projX - nx * probeDist, yFt: projY - ny * probeDist };
      const usePlus = isPointInPolygon2D(pPlus, verts) && !isPointInPolygon2D(pMinus, verts);
      const inX = usePlus ? nx : -nx;
      const inY = usePlus ? ny : -ny;
      bestAzimuth = normalizeDeg360((Math.atan2(inY, inX) * 180) / Math.PI);
    }
  }
  return bestAzimuth;
}

function buildSidewallSectorPolygon(
  xFt: number,
  yFt: number,
  azimuthDeg: number,
  effectiveReachFt: number,
  halfSpanDeg = 75,
  arcSegments = 16,
): Point2DFt[] {
  if (effectiveReachFt <= 1e-6) {
    return [];
  }
  const poly: Point2DFt[] = [{ xFt, yFt }];
  const startDeg = azimuthDeg - halfSpanDeg;
  const stepDeg = (halfSpanDeg * 2) / arcSegments;
  for (let i = 0; i <= arcSegments; i++) {
    const rad = ((startDeg + i * stepDeg) * Math.PI) / 180;
    poly.push({
      xFt: xFt + Math.cos(rad) * effectiveReachFt,
      yFt: yFt + Math.sin(rad) * effectiveReachFt,
    });
  }
  return poly;
}

/**
 * Evaluates full-floorplan NFPA 13 hydraulic & spatial coverage:
 * per-head effective spray reach, directional sidewall sectors, zone protection/overlap percentages,
 * detached zone detection, and cold-soldering / obstructed-clearance interference rings.
 */
export function evaluateFloorplanCoverage(
  params: EvaluateFloorplanCoverageParams,
): FloorplanCoverageEvaluation {
  const { projectInput, lastResult, zoneMetaById, headMetaById, sampleStepFt } = params;
  const networkNodes =
    params.nodes ?? (projectInput.network.kind === "graph" ? projectInput.network.nodes : []);
  const boundaries =
    params.boundaries ??
    (projectInput.network.kind === "graph" ? (projectInput.network.boundaries ?? []) : []);

  const limits = resolveNfpa13CoverageLimits(projectInput);
  const solvedPressures = extractSolvedHeadPressures(networkNodes, projectInput, lastResult);
  const recommendedOrientation =
    lastResult?.payload?.sprinklerRecommendation?.orientation ?? recommendSprinkler(projectInput).orientation;

  const baseRadiusFt = Math.min(limits.maxSpacingFt / Math.SQRT2, Math.sqrt(limits.maxAreaFt2 / 2));
  const pMinRef = Math.max(1, limits.listedMinPressurePsi);
  const qrCeilingMaxFt = nfpa13Data.spatialRules.qrCeilingMaxFt;

  const sprinklerNodes = networkNodes.filter(
    (n) => n.kind === "SPRINKLER" || (n.kind === "JUNCTION" && headMetaById?.[n.id]?.isStandbyHead === true),
  );
  const heads: SprinklerHeadCoverageEval[] = [];
  const headById: Record<string, SprinklerHeadCoverageEval> = {};

  for (const node of sprinklerNodes) {
    const matchingZones = boundaries.filter((z) =>
      isPointInPolygon2D({ xFt: node.xFt, yFt: node.yFt }, z.verticesFt),
    );
    const enclosingZone =
      matchingZones.length <= 1
        ? matchingZones[0]
        : matchingZones.reduce((best, candidate) => {
            const bestCeilZ = (zoneMetaById?.[best.id]?.floorElevFt ?? 0) + best.ceilingHeightFt;
            const candCeilZ = (zoneMetaById?.[candidate.id]?.floorElevFt ?? 0) + candidate.ceilingHeightFt;
            return Math.abs(node.zFt - candCeilZ) < Math.abs(node.zFt - bestCeilZ) ? candidate : best;
          });
    const zoneMeta = enclosingZone ? zoneMetaById?.[enclosingZone.id] : undefined;
    const headMeta = headMetaById?.[node.id];

    const floorElevFt = zoneMeta?.floorElevFt ?? 0;
    const ceilingHeightFt =
      enclosingZone?.ceilingHeightFt ?? projectInput.ceilingHeightFt ?? Math.max(0, node.zFt - floorElevFt);
    const storageHeightFt = Math.max(
      0,
      zoneMeta?.storageHeightFt ??
        (projectInput.storageConfig?.enabled ? projectInput.storageConfig.storageHeightFt : 0),
    );

    const clearDropFt = node.zFt - floorElevFt - storageHeightFt;
    const minRequiredClearanceFt = limits.minClearanceFt;
    const isObstructedClearance = clearDropFt < minRequiredClearanceFt - 1e-6;

    const kFactor = node.kFactor ?? projectInput.kFactor;
    const solved = solvedPressures[node.id] ?? {
      pressurePsi: Math.max(7.0, node.minOperatingPressurePsi ?? limits.listedMinPressurePsi),
      isSolvedPressure: false,
    };
    const pressurePsi = Math.max(0, solved.pressurePsi);
    const flowGpm = pressurePsi > 0 ? kFactor * Math.sqrt(pressurePsi) : 0;

    const exceedsQrCeiling20Ft =
      Boolean(projectInput.isQuickResponse) && ceilingHeightFt > qrCeilingMaxFt + 1e-6;
    const exceedsModeCeilingLimit = ceilingHeightFt > limits.maxCeilingHeightFt + 1e-6;

    const pressureFactor = pressurePsi <= 0 ? 0 : Math.min(2.0, Math.sqrt(pressurePsi / pMinRef));
    const clearanceFactor =
      clearDropFt <= 0
        ? 0
        : clearDropFt < minRequiredClearanceFt - 1e-6
          ? clearDropFt / minRequiredClearanceFt
          : 1.0;
    const ceilingFactor = exceedsModeCeilingLimit
      ? Math.max(0.4, limits.maxCeilingHeightFt / Math.max(ceilingHeightFt, 1e-6))
      : 1.0;

    const effectiveReachFt = Math.max(0, baseRadiusFt * pressureFactor * clearanceFactor * ceilingFactor);

    const orientation = headMeta?.orientationOverride ?? recommendedOrientation;
    const sidewallAzimuthDeg =
      headMeta?.sidewallAzimuthDeg !== undefined
        ? normalizeDeg360(headMeta.sidewallAzimuthDeg)
        : orientation === "SIDEWALL"
          ? inferInwardSidewallAzimuthDeg({ xFt: node.xFt, yFt: node.yFt }, enclosingZone)
          : 0;

    let footprintPolygonFt: Point2DFt[] | undefined;
    let wettedAreaFt2: number;

    if (orientation === "SIDEWALL") {
      footprintPolygonFt = buildSidewallSectorPolygon(
        node.xFt,
        node.yFt,
        sidewallAzimuthDeg,
        effectiveReachFt,
      );
      wettedAreaFt2 = Math.min(limits.maxAreaFt2, computePolygonAreaFt2(footprintPolygonFt));
    } else {
      wettedAreaFt2 = Math.min(limits.maxAreaFt2, Math.PI * effectiveReachFt * effectiveReachFt);
    }

    let complianceStatus: SprinklerHeadCoverageEval["complianceStatus"] = "COMPLIANT";
    if (isObstructedClearance) {
      complianceStatus = "OBSTRUCTED_CLEARANCE";
    } else if (pressurePsi < limits.listedMinPressurePsi - 1e-6) {
      complianceStatus = "LOW_PRESSURE";
    } else if (exceedsModeCeilingLimit || exceedsQrCeiling20Ft) {
      complianceStatus = "HIGH_CEILING";
    }

    const evalItem: SprinklerHeadCoverageEval = {
      nodeId: node.id,
      xFt: node.xFt,
      yFt: node.yFt,
      zFt: node.zFt,
      zoneId: enclosingZone?.id ?? null,
      floorElevFt,
      ceilingHeightFt,
      storageHeightFt,
      clearDropFt,
      minRequiredClearanceFt,
      kFactor,
      pressurePsi,
      isSolvedPressure: solved.isSolvedPressure,
      flowGpm,
      effectiveReachFt,
      wettedAreaFt2,
      maxAllowedAreaFt2: limits.maxAreaFt2,
      maxAllowedSpacingFt: limits.maxSpacingFt,
      orientation,
      sidewallAzimuthDeg,
      ...(footprintPolygonFt !== undefined ? { footprintPolygonFt } : {}),
      isObstructedClearance,
      exceedsQrCeiling20Ft,
      exceedsModeCeilingLimit,
      complianceStatus,
    };

    heads.push(evalItem);
    headById[node.id] = evalItem;
  }

  const detachedZoneIdSet = new Set(findDetachedZoneIds(boundaries));
  const zones: ZoneCoverageSummary[] = [];
  const zoneById: Record<string, ZoneCoverageSummary> = {};

  for (const zone of boundaries) {
    const zoneAreaFt2 = computePolygonAreaFt2(zone.verticesFt);
    const bounds = computePolygonBounds(zone.verticesFt);
    const zoneHeads = heads.filter((h) => h.zoneId === zone.id);

    const targetStep = Math.sqrt(Math.max(1, bounds.width * bounds.height) / 900);
    const step =
      sampleStepFt !== undefined && sampleStepFt > 0
        ? sampleStepFt
        : Math.max(0.5, Math.min(4.0, targetStep));

    let totalSampleCount = 0;
    let coveredCount = 0;
    let overlapCount = 0;
    let dryCellCount = 0;

    if (bounds.width > 0 && bounds.height > 0 && zoneAreaFt2 > 1e-9) {
      const cols = Math.max(1, Math.floor(bounds.width / step));
      const rows = Math.max(1, Math.floor(bounds.height / step));
      const stepX = bounds.width / cols;
      const stepY = bounds.height / rows;

      for (let ix = 0; ix < cols; ix++) {
        const cx = bounds.minX + (ix + 0.5) * stepX;
        for (let iy = 0; iy < rows; iy++) {
          const cy = bounds.minY + (iy + 0.5) * stepY;
          const pt: Point2DFt = { xFt: cx, yFt: cy };
          if (!isPointInPolygon2D(pt, zone.verticesFt)) {
            continue;
          }

          totalSampleCount++;
          let hits = 0;
          for (const h of zoneHeads) {
            if (h.effectiveReachFt <= 1e-6) continue;
            if (h.orientation === "SIDEWALL") {
              if (
                h.footprintPolygonFt &&
                h.footprintPolygonFt.length >= 3 &&
                isPointInPolygon2D(pt, h.footprintPolygonFt)
              ) {
                hits++;
              }
            } else if (Math.hypot(cx - h.xFt, cy - h.yFt) <= h.effectiveReachFt + 1e-6) {
              hits++;
            }
          }

          if (hits === 0) {
            dryCellCount++;
          } else {
            coveredCount++;
            if (hits >= 2) {
              overlapCount++;
            }
          }
        }
      }
    }

    const protectedPct = totalSampleCount > 0 ? (coveredCount / totalSampleCount) * 100 : 0;
    const overlapPct = totalSampleCount > 0 ? (overlapCount / totalSampleCount) * 100 : 0;

    const summary: ZoneCoverageSummary = {
      zoneId: zone.id,
      label: zone.label,
      zoneAreaFt2,
      protectedPct,
      overlapPct,
      dryCellCount,
      totalSampleCount,
      headCount: zoneHeads.length,
      isDetached: detachedZoneIdSet.has(zone.id),
    };

    zones.push(summary);
    zoneById[zone.id] = summary;
  }

  const interferenceRings: CoverageInterferenceRing[] = [];
  for (let i = 0; i < heads.length; i++) {
    for (let j = i + 1; j < heads.length; j++) {
      const a = heads[i];
      const b = heads[j];
      const dist2d = Math.hypot(a.xFt - b.xFt, a.yFt - b.yFt);
      if (dist2d < limits.minSpacingFt - 1e-6) {
        interferenceRings.push({
          id: `COLD_SOLDERING_${a.nodeId}_${b.nodeId}`,
          kind: "COLD_SOLDERING",
          xFt: (a.xFt + b.xFt) * 0.5,
          yFt: (a.yFt + b.yFt) * 0.5,
          radiusFt: limits.minSpacingFt * 0.5,
          headIds: [a.nodeId, b.nodeId],
          label: `Cold-soldering risk: ${a.nodeId} <-> ${b.nodeId} (${dist2d.toFixed(1)} ft < ${limits.minSpacingFt.toFixed(1)} ft)`,
        });
      }
    }
  }

  for (const head of heads) {
    if (head.isObstructedClearance) {
      interferenceRings.push({
        id: `OBSTRUCTED_CLEARANCE_${head.nodeId}`,
        kind: "OBSTRUCTED_CLEARANCE",
        xFt: head.xFt,
        yFt: head.yFt,
        radiusFt: Math.max(2.0, limits.minClearanceFt),
        headIds: [head.nodeId],
        label: `Obstructed clearance at ${head.nodeId} (${head.clearDropFt.toFixed(1)} ft < ${head.minRequiredClearanceFt.toFixed(1)} ft)`,
      });
    }
  }

  return {
    limits,
    heads,
    headById,
    zones,
    zoneById,
    interferenceRings,
  };
}

/**
 * Audits spatial spacing, coverage area, and wall clearances across ALL installed heads
 * (including Standby `STBY` heads that were converted to `JUNCTION` for hydraulic isolation),
 * so isolating a remote area does not trigger false missing-coverage spatial warnings.
 */
export type SpatialViolationDisplayItem = NonNullable<
  NonNullable<AFSSResult["payload"]>["spatialViolations"]
>[number];

const EMPTY_SPATIAL_VIOLATIONS: SpatialViolationDisplayItem[] = [];

let lastInstalledSpatialCache: {
  projectInput: ProjectInput;
  headMetaById: Record<string, HeadCoverageMetaInput> | undefined;
  fallbackViolations: SpatialViolationDisplayItem[];
  result: SpatialViolationDisplayItem[];
} | null = null;

export function evaluateInstalledSpatialViolations(
  projectInput: ProjectInput,
  headMetaById: Record<string, HeadCoverageMetaInput> | undefined,
  fallbackViolations: SpatialViolationDisplayItem[] = EMPTY_SPATIAL_VIOLATIONS,
): SpatialViolationDisplayItem[] {
  if (
    lastInstalledSpatialCache !== null &&
    lastInstalledSpatialCache.projectInput === projectInput &&
    lastInstalledSpatialCache.headMetaById === headMetaById &&
    lastInstalledSpatialCache.fallbackViolations === fallbackViolations
  ) {
    return lastInstalledSpatialCache.result;
  }

  let result: SpatialViolationDisplayItem[];
  if (projectInput.network.kind !== "graph") {
    result = fallbackViolations;
  } else {
    const boundaries = projectInput.network.boundaries ?? [];
    const hasStandby = projectInput.network.nodes.some(
      (n) => n.kind === "JUNCTION" && headMetaById?.[n.id]?.isStandbyHead === true,
    );
    const hasDistinctElevations =
      boundaries.length > 1 && new Set(boundaries.map((b) => Math.round(b.ceilingHeightFt))).size > 1;
    if (!hasStandby && !hasDistinctElevations) {
      result = fallbackViolations;
    } else {
      const installedNodes = projectInput.network.nodes.map((n) =>
        n.kind === "JUNCTION" && headMetaById?.[n.id]?.isStandbyHead === true
          ? { ...n, kind: "SPRINKLER" as const }
          : n,
      );
      if (!hasDistinctElevations) {
        result = validateSpatialLayout(projectInput, installedNodes, projectInput.network.edges, boundaries);
      } else {
        // Group boundaries by ceiling elevation band so overlapping multi-level zones (e.g. 3m Mezzanine inside 9m Lobby)
        // are audited against the sprinkler heads on their own elevation plane.
        const bands = new Map<number, typeof boundaries>();
        for (const b of boundaries) {
          const key = Math.round(b.ceilingHeightFt);
          const list = bands.get(key) ?? [];
          list.push(b);
          bands.set(key, list);
        }
        const out: SpatialViolationDisplayItem[] = [];
        for (const [bandFt, bandRooms] of bands.entries()) {
          const bandNodes = installedNodes.filter(
            (n) => n.kind !== "SPRINKLER" || Math.abs(n.zFt - bandFt) <= 4.0,
          );
          out.push(...validateSpatialLayout(projectInput, bandNodes, projectInput.network.edges, bandRooms));
        }
        result = out;
      }
    }
  }

  lastInstalledSpatialCache = {
    projectInput,
    headMetaById,
    fallbackViolations,
    result,
  };
  return result;
}
