// @governance L0-LOCKED
import type {
  FloorLevelSpec,
  HazardClass,
  MultiFloorEnvelopeResult,
  ProjectInput,
  RoomPolygon,
} from "../schema/afss.schema";
import type { FloorSummaryRow, HighCeilingAlert, ZoneComparisonRow } from "../schema/v5Submittal.schema";

interface HazardCriteria {
  density: number;
  baseArea: number;
  maxCoverageFt2: number;
  citation: string;
}

const HAZARD_CRITERIA: Record<HazardClass, HazardCriteria> = {
  LH: {
    density: 0.1,
    baseArea: 1500,
    maxCoverageFt2: 225,
    citation: "NFPA 13 (2022) §19.2.3.1.1 / Fig. 19.2.3.1.1 (LH)",
  },
  OH1: {
    density: 0.15,
    baseArea: 1500,
    maxCoverageFt2: 130,
    citation: "NFPA 13 (2022) §19.2.3.1.1 / Fig. 19.2.3.1.1 (OH1)",
  },
  OH2: {
    density: 0.2,
    baseArea: 1500,
    maxCoverageFt2: 130,
    citation: "NFPA 13 (2022) §19.2.3.1.1 / Fig. 19.2.3.1.1 (OH2)",
  },
  EH1: {
    density: 0.3,
    baseArea: 2500,
    maxCoverageFt2: 100,
    citation: "NFPA 13 (2022) §19.2.3.1.1 / Fig. 19.2.3.1.1 (EH1)",
  },
  EH2: {
    density: 0.4,
    baseArea: 2500,
    maxCoverageFt2: 100,
    citation: "NFPA 13 (2022) §19.2.3.1.1 / Fig. 19.2.3.1.1 (EH2)",
  },
  STORAGE_OVER_12FT: {
    density: 0.45,
    baseArea: 2000,
    maxCoverageFt2: 100,
    citation: "NFPA 13 (2022) Ch. 20-23 / GM-20 (Storage > 12 ft)",
  },
};

const ELEVATION_HEAD_PSI_PER_FT = 0.433;
const DRY_SYSTEM_AREA_MULTIPLIER = 1.3;
const SLOPED_CEILING_AREA_MULTIPLIER = 1.3;
const MIN_HEAD_PRESSURE_PSI = 7;

function round4(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function polygonAreaFt2(vertices: ReadonlyArray<{ xFt: number; yFt: number }>): number {
  if (vertices.length < 3) {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < vertices.length; i++) {
    const curr = vertices[i];
    const next = vertices[(i + 1) % vertices.length];
    if (!curr || !next) {
      continue;
    }
    sum += curr.xFt * next.yFt - next.xFt * curr.yFt;
  }
  return Math.abs(sum) / 2;
}

function compareZoneDemandDesc(a: ZoneComparisonRow, b: ZoneComparisonRow): number {
  if (b.demandIndex !== a.demandIndex) {
    return b.demandIndex - a.demandIndex;
  }
  if (b.maxSprinklerElevFt !== a.maxSprinklerElevFt) {
    return b.maxSprinklerElevFt - a.maxSprinklerElevFt;
  }
  if (b.requiredFlowGpm !== a.requiredFlowGpm) {
    return b.requiredFlowGpm - a.requiredFlowGpm;
  }
  return a.zoneKey.localeCompare(b.zoneKey);
}

interface ZoneAccumulator {
  zoneKey: string;
  floor: FloorLevelSpec;
  hazardClass: HazardClass;
  rooms: RoomPolygon[];
  maxSprinklerElevFt: number;
  headCountEstimate: number;
}

interface FloorAccumulator {
  floor: FloorLevelSpec;
  roomCount: number;
  excludedRoomCount: number;
  estimatedHeadCount: number;
  maxCeilingHeightFt: number;
}

export function evaluateMultiFloorEnvelope(
  input: ProjectInput,
  baseDemand?: { systemDemandPressurePsi?: number; sprinklerFlowGpm?: number },
): MultiFloorEnvelopeResult {
  void baseDemand;

  const rawFloors =
    input.floors && input.floors.length > 0
      ? [...input.floors].sort((a, b) => a.sortOrder - b.sortOrder || a.slabElevationFt - b.slabElevationFt)
      : [
          {
            id: "floor-1f",
            name: "1F",
            kind: "MAIN" as const,
            slabElevationFt: 0,
            floorToFloorHeightFt: input.ceilingHeightFt ?? 12,
            sortOrder: 0,
          },
        ];

  const defaultFloor = rawFloors[0];
  if (!defaultFloor) {
    throw new Error("Expected at least one floor level.");
  }

  const floorById = new Map<string, FloorLevelSpec>();
  const floorAccMap = new Map<string, FloorAccumulator>();
  for (const floor of rawFloors) {
    floorById.set(floor.id, floor);
    floorAccMap.set(floor.id, {
      floor,
      roomCount: 0,
      excludedRoomCount: 0,
      estimatedHeadCount: 0,
      maxCeilingHeightFt: 0,
    });
  }

  const boundaries = input.network.kind === "graph" ? (input.network.boundaries ?? []) : [];
  const totalRooms = boundaries.length;
  let excludedRooms = 0;

  const zoneAccMap = new Map<string, ZoneAccumulator>();
  const highCeilingAlerts: HighCeilingAlert[] = [];

  for (const room of boundaries) {
    const floor = (room.floorId ? floorById.get(room.floorId) : undefined) ?? defaultFloor;
    const floorAcc = floorAccMap.get(floor.id);
    if (!floorAcc) {
      continue;
    }

    floorAcc.roomCount += 1;
    if (room.ceilingHeightFt > floorAcc.maxCeilingHeightFt) {
      floorAcc.maxCeilingHeightFt = room.ceilingHeightFt;
    }

    if (room.sprinklerType === "EXCLUDED") {
      excludedRooms += 1;
      floorAcc.excludedRoomCount += 1;
      continue;
    }

    const hazardClass: HazardClass = room.hazardClass ?? input.hazardClass;
    const criteria = HAZARD_CRITERIA[hazardClass];
    const areaFt2 = polygonAreaFt2(room.verticesFt);
    const roomElevFt = floor.slabElevationFt + room.ceilingHeightFt;
    const estimatedHeads = Math.max(1, Math.ceil(areaFt2 / criteria.maxCoverageFt2));

    floorAcc.estimatedHeadCount += estimatedHeads;

    if (room.ceilingHeightFt > 30 && !input.storageConfig?.enabled) {
      highCeilingAlerts.push({
        roomId: room.id,
        roomLabel: room.label,
        floorName: floor.name,
        ceilingHeightFt: room.ceilingHeightFt,
        severity: "BLOCK",
        message: `${room.label} on ${floor.name} has a ${room.ceilingHeightFt} ft ceiling (> 30 ft) without storage protection configuration enabled.`,
        citation: "NFPA 13 (2022) Ch. 20-23 / GM-20",
      });
    } else if (room.ceilingHeightFt > 15) {
      highCeilingAlerts.push({
        roomId: room.id,
        roomLabel: room.label,
        floorName: floor.name,
        ceilingHeightFt: room.ceilingHeightFt,
        severity: "WARN",
        message: `${room.label} on ${floor.name} has a ${room.ceilingHeightFt} ft ceiling (> 15 ft); verify sprinkler drop lengths, seismic bracing, and hanger sizing.`,
        citation: "NFPA 13 (2022) §19.2.3.2 / Drop & Hanger Advisory",
      });
    }

    const zoneKey = `${floor.id}|${hazardClass}`;
    const existing = zoneAccMap.get(zoneKey);
    if (existing) {
      existing.rooms.push(room);
      existing.maxSprinklerElevFt = Math.max(existing.maxSprinklerElevFt, roomElevFt);
      existing.headCountEstimate += estimatedHeads;
    } else {
      zoneAccMap.set(zoneKey, {
        zoneKey,
        floor,
        hazardClass,
        rooms: [room],
        maxSprinklerElevFt: roomElevFt,
        headCountEstimate: estimatedHeads,
      });
    }
  }

  const floorSummaries: FloorSummaryRow[] = rawFloors.map((floor) => {
    const acc = floorAccMap.get(floor.id);
    return {
      floorId: floor.id,
      floorName: floor.name,
      kind: floor.kind,
      slabElevationFt: floor.slabElevationFt,
      roomCount: acc?.roomCount ?? 0,
      excludedRoomCount: acc?.excludedRoomCount ?? 0,
      estimatedHeadCount: acc?.estimatedHeadCount ?? 0,
      maxCeilingHeightFt: round4(acc?.maxCeilingHeightFt ?? 0),
    };
  });

  if (zoneAccMap.size === 0) {
    return {
      governingZoneKey: null,
      governingFloorId: null,
      governingHazardClass: null,
      governingReason: "No sprinklered rooms defined yet.",
      totalRooms,
      excludedRooms,
      zoneComparisons: [],
      floorSummaries,
      highCeilingAlerts,
    };
  }

  const dryMultiplier = input.systemType === "dry" ? DRY_SYSTEM_AREA_MULTIPLIER : 1.0;
  const slopeMultiplier = input.isSlopedCeilingOver2In12 ? SLOPED_CEILING_AREA_MULTIPLIER : 1.0;

  const zoneComparisons: ZoneComparisonRow[] = [];
  for (const zone of zoneAccMap.values()) {
    const criteria = HAZARD_CRITERIA[zone.hazardClass];
    const effectiveArea = round4(criteria.baseArea * dryMultiplier * slopeMultiplier);
    const requiredFlowGpm = round4(criteria.density * effectiveArea);
    const kFactor = Math.min(...zone.rooms.map((r) => r.kFactor ?? input.kFactor));
    const headFlow = criteria.density * criteria.maxCoverageFt2;
    const headP = Math.max(MIN_HEAD_PRESSURE_PSI, (headFlow / kFactor) ** 2);
    const maxSprinklerElevFt = round4(zone.maxSprinklerElevFt);
    const elevPsi = Math.max(0, maxSprinklerElevFt) * ELEVATION_HEAD_PSI_PER_FT;
    const approxFrictionPsi = 0.0005 * requiredFlowGpm * 10 + 10;
    const requiredPressurePsi = round4(headP + elevPsi + approxFrictionPsi);
    const demandIndex = round4(requiredFlowGpm * Math.sqrt(Math.max(1, requiredPressurePsi)));

    zoneComparisons.push({
      zoneKey: zone.zoneKey,
      floorId: zone.floor.id,
      floorName: zone.floor.name,
      hazardClass: zone.hazardClass,
      roomIds: zone.rooms.map((r) => r.id),
      roomNames: zone.rooms.map((r) => r.label),
      maxSprinklerElevFt,
      roomCount: zone.rooms.length,
      headCountEstimate: zone.headCountEstimate,
      designDensityGpmPerFt2: criteria.density,
      designAreaFt2: effectiveArea,
      requiredFlowGpm,
      requiredPressurePsi,
      demandIndex,
      isGoverning: false,
      citation: criteria.citation,
    });
  }

  zoneComparisons.sort(compareZoneDemandDesc);
  const governing = zoneComparisons[0];
  if (!governing) {
    return {
      governingZoneKey: null,
      governingFloorId: null,
      governingHazardClass: null,
      governingReason: "No sprinklered rooms defined yet.",
      totalRooms,
      excludedRooms,
      zoneComparisons: [],
      floorSummaries,
      highCeilingAlerts,
    };
  }

  governing.isGoverning = true;
  const governingReason = `${governing.floorName} (${governing.hazardClass}) governs with demand index ${governing.demandIndex.toFixed(1)} (${governing.requiredFlowGpm.toFixed(1)} gpm at ${governing.requiredPressurePsi.toFixed(1)} psi, highest sprinkler at ${governing.maxSprinklerElevFt.toFixed(1)} ft).`;

  return {
    governingZoneKey: governing.zoneKey,
    governingFloorId: governing.floorId,
    governingHazardClass: governing.hazardClass,
    governingReason,
    totalRooms,
    excludedRooms,
    zoneComparisons,
    floorSummaries,
    highCeilingAlerts,
  };
}
