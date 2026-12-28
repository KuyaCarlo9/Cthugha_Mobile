import type { FloorLevelSpec, GraphEdge, GraphNode } from "../../../schema/afss.schema";

export interface PipeHangerMarker {
  id: string;
  edgeId: string;
  kind: "HANGER" | "SEISMIC_BRACE";
  xFt: number;
  yFt: number;
  angleDeg: number;
  nominalIn: string;
  floorId?: string;
}

export interface Nfpa170EquipmentMeta {
  kind: string;
  code: string;
  shortLabel: string;
  fullLabel: string;
  strokeColor: string;
  fillColor: string;
  textColor: string;
  description: string;
}

const SMALL_PIPE_MAX_HANGER_SPACING_FT = 12;
const LARGE_PIPE_MAX_HANGER_SPACING_FT = 15;
const MIN_HANGER_EDGE_LENGTH_FT = 4;
const MIN_SEISMIC_BRACE_EDGE_LENGTH_FT = 10;
const SEISMIC_BRACE_INTERVAL_FT = 30;

function roundCoord(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round(val * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function resolveFloorIdForZ(zFt: number, sortedFloors: readonly FloorLevelSpec[]): string | undefined {
  if (sortedFloors.length === 0) return undefined;
  let matched: FloorLevelSpec = sortedFloors[0];
  for (const floor of sortedFloors) {
    if (floor.slabElevationFt <= zFt + 0.5) {
      matched = floor;
    }
  }
  return matched.id;
}

/**
 * Computes evenly spaced NFPA 13 Ch. 17 pipe hanger ticks and 4-way seismic sway brace
 * markers along horizontal piping edges (BRANCH, CROSS_MAIN, FEED_MAIN).
 */
export function computePipeHangerMarkers(
  nodes: readonly GraphNode[],
  edges: readonly GraphEdge[],
  floors?: readonly FloorLevelSpec[],
): PipeHangerMarker[] {
  const nodeById = new Map<string, GraphNode>();
  for (const node of nodes) {
    nodeById.set(node.id, node);
  }

  const sortedFloors =
    floors && floors.length > 0
      ? [...floors].sort(
          (a, b) =>
            a.slabElevationFt - b.slabElevationFt || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
        )
      : [];

  const markers: PipeHangerMarker[] = [];

  for (const edge of edges) {
    if (edge.group === "RISER") {
      continue;
    }

    const from = nodeById.get(edge.fromNodeId);
    const to = nodeById.get(edge.toNodeId);
    if (!from || !to) {
      continue;
    }

    const dx = to.xFt - from.xFt;
    const dy = to.yFt - from.yFt;
    const horizLenFt = Math.hypot(dx, dy);
    if (horizLenFt < MIN_HANGER_EDGE_LENGTH_FT) {
      continue;
    }

    const angleDeg = roundCoord((Math.atan2(dy, dx) * 180) / Math.PI);
    const midZFt = (from.zFt + to.zFt) / 2;
    const floorId = resolveFloorIdForZ(midZFt, sortedFloors);

    const maxSpacingFt =
      edge.nominalIn === "1" || edge.nominalIn === "1-1/4"
        ? SMALL_PIPE_MAX_HANGER_SPACING_FT
        : LARGE_PIPE_MAX_HANGER_SPACING_FT;

    const hangerCount = Math.max(1, Math.ceil(horizLenFt / maxSpacingFt));
    for (let i = 1; i <= hangerCount; i++) {
      const t = i / (hangerCount + 1);
      markers.push({
        id: `HNG_${edge.id}_${i}`,
        edgeId: edge.id,
        kind: "HANGER",
        xFt: roundCoord(from.xFt + dx * t),
        yFt: roundCoord(from.yFt + dy * t),
        angleDeg,
        nominalIn: edge.nominalIn,
        ...(floorId !== undefined ? { floorId } : {}),
      });
    }

    if (
      (edge.group === "CROSS_MAIN" || edge.group === "FEED_MAIN") &&
      horizLenFt >= MIN_SEISMIC_BRACE_EDGE_LENGTH_FT
    ) {
      const braceCount = Math.max(1, Math.round(horizLenFt / SEISMIC_BRACE_INTERVAL_FT));
      for (let i = 1; i <= braceCount; i++) {
        const t = i / (braceCount + 1);
        markers.push({
          id: `SB_${edge.id}_${i}`,
          edgeId: edge.id,
          kind: "SEISMIC_BRACE",
          xFt: roundCoord(from.xFt + dx * t),
          yFt: roundCoord(from.yFt + dy * t),
          angleDeg,
          nominalIn: edge.nominalIn,
          ...(floorId !== undefined ? { floorId } : {}),
        });
      }
    }
  }

  return markers;
}

const NFPA170_META_MAP: Record<string, Nfpa170EquipmentMeta> = {
  PUMP_ROOM: {
    kind: "PUMP_ROOM",
    code: "FP",
    shortLabel: "Pump Rm",
    fullLabel: "Fire Pump & Jockey Room",
    strokeColor: "#b91c1c",
    fillColor: "#fee2e2",
    textColor: "#7f1d1d",
    description: "Main fire pump, jockey pump & UL/FM controllers (NFPA 20)",
  },
  CISTERN: {
    kind: "CISTERN",
    code: "WT",
    shortLabel: "Cistern",
    fullLabel: "Water Cistern / Storage Tank",
    strokeColor: "#0369a1",
    fillColor: "#e0f2fe",
    textColor: "#0c4a6e",
    description: "Dedicated fire reserve tank w/ vortex plate (NFPA 22)",
  },
  RISER: {
    kind: "RISER",
    code: "SR",
    shortLabel: "Riser",
    fullLabel: "Sprinkler / Standpipe Riser",
    strokeColor: "#c2410c",
    fillColor: "#ffedd5",
    textColor: "#7c2d12",
    description: "Vertical wet fire protection riser stack",
  },
  RISER_TOP: {
    kind: "RISER_TOP",
    code: "RT",
    shortLabel: "Riser Top",
    fullLabel: "Floor Riser Top Tee",
    strokeColor: "#ea580c",
    fillColor: "#ffedd5",
    textColor: "#7c2d12",
    description: "Floor-level riser takeoff supplying feed main",
  },
  RISER_BASE: {
    kind: "RISER_BASE",
    code: "RB",
    shortLabel: "Riser Base",
    fullLabel: "Shared Riser Base",
    strokeColor: "#9a3412",
    fillColor: "#fed7aa",
    textColor: "#7c2d12",
    description: "Base of vertical riser stack connected to supply",
  },
  FDC_SIAMESE: {
    kind: "FDC_SIAMESE",
    code: "FDC",
    shortLabel: "FDC",
    fullLabel: "2-Way FDC Siamese",
    strokeColor: "#dc2626",
    fillColor: "#fef2f2",
    textColor: "#991b1b",
    description: 'Fire Department Connection (2 x 2-1/2" NST x 4")',
  },
  FCV_ASSEMBLY: {
    kind: "FCV_ASSEMBLY",
    code: "FCV",
    shortLabel: "FCV",
    fullLabel: "Floor Control Valve Assembly",
    strokeColor: "#7c3aed",
    fillColor: "#f3e8ff",
    textColor: "#5b21b6",
    description: "OS&Y gate, check valve, flow switch & pressure gauge",
  },
  STANDPIPE_OUTLET: {
    kind: "STANDPIPE_OUTLET",
    code: "FHC",
    shortLabel: "FHC",
    fullLabel: "Fire Hose Cabinet / Standpipe",
    strokeColor: "#be123c",
    fillColor: "#ffe4e6",
    textColor: "#881337",
    description: 'Class III standpipe / FHC w/ 2-1/2" & 1-1/2" valves',
  },
  TEST_DRAIN: {
    kind: "TEST_DRAIN",
    code: "ITV",
    shortLabel: "ITV",
    fullLabel: "Inspector's Test & Drain",
    strokeColor: "#0f766e",
    fillColor: "#ccfbf1",
    textColor: "#115e59",
    description: "Remote test orifice w/ sight glass & drain connection",
  },
  JUNCTION: {
    kind: "JUNCTION",
    code: "J",
    shortLabel: "Junction",
    fullLabel: "Pipe Fitting / Junction",
    strokeColor: "#475569",
    fillColor: "#f1f5f9",
    textColor: "#1e293b",
    description: "Tee, elbow, or cross pipe connection node",
  },
  HYDRANT: {
    kind: "HYDRANT",
    code: "FH",
    shortLabel: "Hydrant",
    fullLabel: "Fire Hydrant",
    strokeColor: "#b91c1c",
    fillColor: "#fef2f2",
    textColor: "#7f1d1d",
    description: "Yard or street fire hydrant outlet",
  },
  SUPPLY: {
    kind: "SUPPLY",
    code: "WS",
    shortLabel: "Supply",
    fullLabel: "Water Supply Source",
    strokeColor: "#0284c7",
    fillColor: "#e0f2fe",
    textColor: "#075985",
    description: "Municipal main or pump discharge reference node",
  },
};

const FALLBACK_EQUIPMENT_META: Nfpa170EquipmentMeta = {
  kind: "UNKNOWN",
  code: "EQ",
  shortLabel: "Equip",
  fullLabel: "Fire Protection Equipment",
  strokeColor: "#475569",
  fillColor: "#f1f5f9",
  textColor: "#1e293b",
  description: "Auxiliary fire protection equipment marker",
};

/**
 * Returns NFPA 170 symbol metadata (code, colors, labels, description) for a node or marker kind.
 */
export function getNfpa170EquipmentMeta(kind: string): Nfpa170EquipmentMeta {
  return NFPA170_META_MAP[kind] ?? { ...FALLBACK_EQUIPMENT_META, kind };
}

/**
 * Ordered NFPA 170 legend entries for Floor Plan Canvas & Blueprint Sheet previews.
 */
export const NFPA170_LEGEND_ENTRIES: Nfpa170EquipmentMeta[] = [
  NFPA170_META_MAP.PUMP_ROOM,
  NFPA170_META_MAP.CISTERN,
  NFPA170_META_MAP.SUPPLY,
  NFPA170_META_MAP.RISER_BASE,
  NFPA170_META_MAP.RISER_TOP,
  NFPA170_META_MAP.FDC_SIAMESE,
  NFPA170_META_MAP.FCV_ASSEMBLY,
  NFPA170_META_MAP.STANDPIPE_OUTLET,
  NFPA170_META_MAP.TEST_DRAIN,
  NFPA170_META_MAP.HYDRANT,
];
