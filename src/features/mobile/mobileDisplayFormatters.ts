import { formatValueForDisplay, ftToM, gpmToLpm, psiToBar } from "../../engine/units";
import type { GraphNode, HydraulicStepRow } from "../../schema/afss.schema";
import type { FloorLevelSpec, ZoneComparisonRow } from "../../schema/v5Submittal.schema";

const LB_TO_KG = 0.45359237;

const ENUM_LABELS: Record<string, string> = {
  STANDARD_SPRAY: "Standard Spray",
  EXTENDED_COVERAGE: "Extended Coverage",
  RESIDENTIAL: "Residential",
  ORDINARY: "Ordinary",
  INTERMEDIATE: "Intermediate",
  HIGH: "High",
  EXTRA_HIGH: "Extra High",
  PENDENT: "Pendent",
  UPRIGHT: "Upright",
  SIDEWALL: "Sidewall",
  CONCEALED: "Concealed",
  EXCLUDED: "Excluded",
  FINISHED_SUSPENDED: "Finished / Suspended",
  EXPOSED_UNOBSTRUCTED: "Exposed / Unobstructed",
  CORRIDOR_NARROW: "Corridor / Narrow",
};

export function pluralize(count: number, singular: string, plural?: string): string {
  return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function formatEnumLabel(raw: string): string {
  const key = raw.trim().toUpperCase();
  const mapped = ENUM_LABELS[key];
  if (mapped) {
    return mapped;
  }
  return raw
    .trim()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}

export function formatGoverningZoneSummary(
  govRow: ZoneComparisonRow,
  unitSystem: "SI" | "US",
  opts?: {
    isPinned?: boolean;
    isLowerThanWorstCase?: boolean;
    autoWorstCaseRow?: ZoneComparisonRow;
  },
): string {
  const flow = formatValueForDisplay(govRow.requiredFlowGpm, "FLOW_GPM", unitSystem);
  const pressure = formatValueForDisplay(govRow.requiredPressurePsi, "PRESSURE_PSI", unitSystem);
  const elev = formatValueForDisplay(govRow.maxSprinklerElevFt, "LENGTH_FT", unitSystem);

  if (opts?.isPinned) {
    const lowerNote =
      opts.isLowerThanWorstCase && opts.autoWorstCaseRow
        ? ` (lower demand than ${opts.autoWorstCaseRow.floorName} · ${opts.autoWorstCaseRow.hazardClass})`
        : "";
    return `Manually pinned zone${lowerNote}: ${flow} @ ${pressure}, highest sprinkler at ${elev}.`;
  }

  return `Highest demand envelope: ${flow} @ ${pressure}, highest sprinkler at ${elev}.`;
}

function parseNumericToken(raw: string): number | null {
  const parsed = Number(raw.replaceAll(",", ""));
  return Number.isFinite(parsed) ? parsed : null;
}

export function formatEquipmentTextForUnits(
  text: string,
  unitSystem: "SI" | "US",
  floors?: readonly FloorLevelSpec[],
): string {
  let result = text;

  if (floors && floors.length > 0) {
    const floorNameById = new Map<string, string>();
    for (const floor of floors) {
      floorNameById.set(floor.id, floor.name);
      floorNameById.set(floor.id.toLowerCase(), floor.name);
    }
    result = result.replace(/\bfloor[-_][a-z0-9_-]+/gi, (match) => {
      return floorNameById.get(match) ?? floorNameById.get(match.toLowerCase()) ?? match;
    });
  }

  result = result
    .replace(/(?<![A-Za-z])m3\b/g, "m³")
    .replace(/(?<![A-Za-z])ft2\b/g, "ft²")
    .replace(/(?<![A-Za-z])m2\b/g, "m²");

  if (unitSystem === "SI") {
    result = result
      .replace(/(\d[\d,]*\.?\d*)\s*GPM\b(?!\/)/gi, (match, numStr: string) => {
        const val = parseNumericToken(numStr);
        if (val === null) return match;
        return `${Math.round(gpmToLpm(val)).toLocaleString("en-US")} L/min`;
      })
      .replace(/(\d[\d,]*\.?\d*)\s*psi\b(?![/^])/gi, (match, numStr: string) => {
        const val = parseNumericToken(numStr);
        if (val === null) return match;
        return `${psiToBar(val).toFixed(2)} bar`;
      })
      .replace(/(\d[\d,]*\.?\d*)\s*ft\b(?![²2³3/])/gi, (match, numStr: string) => {
        const val = parseNumericToken(numStr);
        if (val === null) return match;
        return `${ftToM(val).toFixed(2)} m`;
      })
      .replace(/(\d[\d,]*\.?\d*)\s*lb\b(?!\/)/gi, (match, numStr: string) => {
        const val = parseNumericToken(numStr);
        if (val === null) return match;
        const kg = val * LB_TO_KG;
        const formatted = kg >= 100 ? Math.round(kg).toLocaleString("en-US") : kg.toFixed(1);
        return `${formatted} kg`;
      });
  }

  return result;
}

export function formatPipeQuantityForUnits(
  quantity: number,
  unit: string,
  unitSystem: "SI" | "US",
): { quantity: number; unit: string } {
  const trimmedUnit = unit.trim();
  if (unitSystem === "SI" && trimmedUnit === "ft") {
    return {
      quantity: Math.round(ftToM(quantity) * 100) / 100,
      unit: "m",
    };
  }
  if (trimmedUnit === "m3") {
    return { quantity, unit: "m³" };
  }
  if (trimmedUnit === "pcs" && quantity === 1) {
    return { quantity, unit: "pc" };
  }
  return { quantity, unit: trimmedUnit };
}

function findFloorNameForElevation(
  zFt: number | undefined,
  floors?: readonly FloorLevelSpec[],
): string | null {
  if (zFt === undefined || !Number.isFinite(zFt) || !floors || floors.length === 0) {
    return null;
  }
  const sorted = [...floors].sort((a, b) => a.slabElevationFt - b.slabElevationFt);
  for (const floor of sorted) {
    const minElev = floor.slabElevationFt - 0.01;
    const maxElev = floor.slabElevationFt + floor.floorToFloorHeightFt - 0.01;
    if (zFt >= minElev && zFt < maxElev) {
      return floor.name;
    }
  }
  let nearest: FloorLevelSpec | null = null;
  let nearestDist = Number.POSITIVE_INFINITY;
  for (const floor of sorted) {
    const dist = Math.abs(zFt - floor.slabElevationFt);
    if (dist < nearestDist && dist <= floor.floorToFloorHeightFt + 2) {
      nearest = floor;
      nearestDist = dist;
    }
  }
  return nearest ? nearest.name : null;
}

function stripInternalNodePrefix(raw: string): string {
  let cleaned = raw.trim();
  const roomTailMatch = cleaned.match(
    /^floor[-_][a-z0-9_-]+[-_]room[-_][a-z0-9_-]+[-_]((?:cross[-_]?jct|riser[-_]?(?:top|base)|supply|[hjsc]\d+|head[-_]?\d+|spr[-_]?\d+|jct[-_]?\d+))$/i,
  );
  if (roomTailMatch?.[1]) {
    cleaned = roomTailMatch[1];
  } else {
    cleaned = cleaned.replace(/^floor[-_][a-z0-9_]+?[-_]room[-_][a-z0-9]+[-_]/i, "");
    cleaned = cleaned.replace(/^floor[-_][a-z0-9]{4,}[-_]/i, "");
  }
  return cleaned.trim() || raw.trim();
}

function normalizeShortNodeToken(raw: string): string {
  const stripped = stripInternalNodePrefix(raw);
  if (/^supply$/i.test(stripped)) return "Supply";
  if (/^riser[-_]?base$/i.test(stripped)) return "Riser Base";
  if (/^riser[-_]?top$/i.test(stripped)) return "Riser Top";
  if (/^cross[-_]?jct$/i.test(stripped)) return "Cross Jct";
  if (/^[a-z]\d+$/i.test(stripped)) return stripped.toUpperCase();
  return stripped;
}

function formatSingleHydraulicNode(
  nodeId: string,
  nodeMap: ReadonlyMap<string, GraphNode>,
  fallbackZFt: number | undefined,
  floors?: readonly FloorLevelSpec[],
): string {
  const node = nodeMap.get(nodeId);
  if (node) {
    switch (node.kind) {
      case "SUPPLY":
        return "Supply";
      case "RISER_BASE":
        return "Riser Base";
      case "RISER_TOP": {
        const floorName = findFloorNameForElevation(node.zFt, floors);
        return floorName ? `Riser Top (${floorName})` : "Riser Top";
      }
      case "JUNCTION":
      case "SPRINKLER": {
        const candidate = node.label && node.label.trim().length > 0 ? node.label : node.id;
        return normalizeShortNodeToken(candidate);
      }
      default: {
        const candidate = node.label && node.label.trim().length > 0 ? node.label : node.id;
        return normalizeShortNodeToken(candidate);
      }
    }
  }

  const normalized = normalizeShortNodeToken(nodeId);
  if (normalized === "Riser Top") {
    const floorName = findFloorNameForElevation(fallbackZFt, floors);
    return floorName ? `Riser Top (${floorName})` : "Riser Top";
  }
  return normalized;
}

export function formatHydraulicStepNodes(
  step: HydraulicStepRow & { nodeRangeLabel?: string },
  nodes?: readonly GraphNode[],
  floors?: readonly FloorLevelSpec[],
): string {
  const nodeMap = new Map<string, GraphNode>();
  if (nodes) {
    for (const node of nodes) {
      nodeMap.set(node.id, node);
    }
  }

  const rawParts =
    typeof step.nodeRangeLabel === "string" && step.nodeRangeLabel.trim().length > 0
      ? step.nodeRangeLabel
          .split(/\s*(?:->|→)\s*/)
          .map((part) => part.trim())
          .filter(Boolean)
      : [step.fromNodeId, step.toNodeId];

  const formatted = rawParts.map((part, index) => {
    const fallbackZFt =
      index === 0 ? step.elevFromFt : index === rawParts.length - 1 ? step.elevToFt : undefined;
    return formatSingleHydraulicNode(part, nodeMap, fallbackZFt, floors);
  });

  return formatted.join(" → ");
}
