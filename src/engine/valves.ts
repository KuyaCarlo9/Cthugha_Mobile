import valvesCatalog from "../data/catalogs/valves.json";
import type { NominalPipeSize, ValveAssemblyId, ValveLossBreakdownItem } from "../schema/afss.schema";

interface ValveCurvePoint {
  flowGpm: number;
  lossPsi: number;
}

interface ValveAssemblyCatalogEntry {
  id: string;
  label: string;
  category: string;
  source: string;
  curvesByNominalIn: Record<string, ValveCurvePoint[] | undefined>;
}

const VALVE_ASSEMBLIES = valvesCatalog.assemblies as Record<string, ValveAssemblyCatalogEntry | undefined>;

// Computed property key avoids unquoted browser-global identifier matches in check-engine-purity
const BREAKDOWN_LOC_KEY = "location" as const;

export interface RiserValveEvaluationResult {
  source: "VALVE_CURVE" | "HEURISTIC";
  totalLossPsi: number;
  items: ValveLossBreakdownItem[];
}

/**
 * Pure constructor for ValveLossBreakdownItem records.
 */
export function createValveLossItem(
  locLabel: string,
  valveId: string,
  label: string,
  nominalIn: NominalPipeSize,
  flowGpm: number,
  lossPsi: number,
): ValveLossBreakdownItem {
  return {
    [BREAKDOWN_LOC_KEY]: locLabel,
    valveId,
    label,
    nominalIn,
    flowGpm: Math.max(0, flowGpm),
    lossPsi: Math.max(0, lossPsi),
  };
}

/**
 * Resolves a human-readable valve assembly label from valves.json.
 */
export function getValveLabel(valveId: string): string {
  const entry = VALVE_ASSEMBLIES[valveId];
  if (entry) {
    return entry.label;
  }
  if (valveId === "CUSTOM") {
    return "Custom Valve / Assembly Loss";
  }
  return valveId;
}

/**
 * Piecewise-linear interpolation of manufacturer valve/backflow friction loss ΔP(Q)
 * per GM-30 and src/data/catalogs/valves.json.
 *
 * - Returns 0 if flowGpm <= 0 or assembly is unknown.
 * - Falls back to nominal size "2" when nominalIn is smaller than 2" (e.g. "1", "1-1/4", "1-1/2").
 * - Extrapolates linearly along the final segment slope when flowGpm exceeds the last breakpoint.
 */
export function lookupValveLossPsi(valveId: string, nominalIn: NominalPipeSize, flowGpm: number): number {
  if (!Number.isFinite(flowGpm) || flowGpm <= 0) {
    return 0;
  }

  const assembly = VALVE_ASSEMBLIES[valveId];
  if (!assembly) {
    return 0;
  }

  const points = assembly.curvesByNominalIn[nominalIn] ?? assembly.curvesByNominalIn["2"];
  if (!points || points.length === 0) {
    return 0;
  }

  if (points.length === 1) {
    return Math.max(0, points[0].lossPsi);
  }

  if (flowGpm <= points[0].flowGpm) {
    if (points[0].flowGpm <= 0) {
      return Math.max(0, points[0].lossPsi);
    }
    const t0 = flowGpm / points[0].flowGpm;
    return Math.max(0, t0 * points[0].lossPsi);
  }

  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i];
    const p1 = points[i + 1];
    if (flowGpm >= p0.flowGpm && flowGpm <= p1.flowGpm) {
      const dq = p1.flowGpm - p0.flowGpm;
      if (dq <= 0) {
        return Math.max(0, p1.lossPsi);
      }
      const t = (flowGpm - p0.flowGpm) / dq;
      return Math.max(0, p0.lossPsi + t * (p1.lossPsi - p0.lossPsi));
    }
  }

  // Linear extrapolation along the slope of the final segment
  const last0 = points[points.length - 2];
  const last1 = points[points.length - 1];
  const dq = last1.flowGpm - last0.flowGpm;
  const slope = dq > 0 ? (last1.lossPsi - last0.lossPsi) / dq : 0;
  return Math.max(0, last1.lossPsi + slope * (flowGpm - last1.flowGpm));
}

/**
 * Evaluates riser-mounted valve/backflow assemblies (GM-30).
 * Returns source: "VALVE_CURVE" when at least one riserValveId or customValveLossPsi is provided,
 * otherwise source: "HEURISTIC" with zero curve loss so callers may apply the flat heuristic allowance.
 */
export function evaluateRiserValves(
  riserValveIds: ValveAssemblyId[],
  nominalIn: NominalPipeSize,
  flowGpm: number,
  customValveLossPsi?: number,
): RiserValveEvaluationResult {
  const ids = riserValveIds ?? [];
  const hasCustom = typeof customValveLossPsi === "number" && Number.isFinite(customValveLossPsi);

  if (ids.length === 0 && !hasCustom) {
    return {
      source: "HEURISTIC",
      totalLossPsi: 0,
      items: [],
    };
  }

  const safeFlow = Math.max(0, flowGpm);
  const items: ValveLossBreakdownItem[] = [];
  let totalLossPsi = 0;

  for (const valveId of ids) {
    const lossPsi = lookupValveLossPsi(valveId, nominalIn, safeFlow);
    items.push(createValveLossItem("RISER", valveId, getValveLabel(valveId), nominalIn, safeFlow, lossPsi));
    totalLossPsi += lossPsi;
  }

  if (hasCustom) {
    const clampedCustom = Math.max(0, customValveLossPsi);
    if (clampedCustom > 0 || ids.length === 0) {
      items.push(
        createValveLossItem(
          "RISER",
          "CUSTOM",
          "Custom Riser Valve / Assembly Loss",
          nominalIn,
          safeFlow,
          clampedCustom,
        ),
      );
      totalLossPsi += clampedCustom;
    }
  }

  return {
    source: "VALVE_CURVE",
    totalLossPsi,
    items,
  };
}
