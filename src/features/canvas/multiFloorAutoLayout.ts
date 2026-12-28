import type {
  CanvasEquipmentMarker,
  FloorLevelSpec,
  GraphEdge,
  GraphNode,
  NominalPipeSize,
  PipeMaterialId,
  ProjectInput,
  RoomPolygon,
  StandpipeSpec,
  ValveAssemblyId,
} from "../../schema/afss.schema";
import { generateNfpa13AutoLayout } from "./autoLayoutGenerator";
import type { ZoneCoverageMetaInput } from "./sprinklerCoverage";
import { computePolygonBounds } from "./svgPointerMath";

export interface GenerateMultiFloorAutoLayoutParams {
  projectInput: ProjectInput;
  zoneCadMetaById?: Record<string, ZoneCoverageMetaInput>;
  targetFloorId?: string;
}

export interface GenerateMultiFloorAutoLayoutResult {
  nodes: GraphNode[];
  edges: GraphEdge[];
  headCount: number;
  edgeCount: number;
  skippedExcludedRooms: number;
  canvasEquipment: CanvasEquipmentMarker[];
  riserValveIds: ValveAssemblyId[];
  standpipeConfig: StandpipeSpec;
}

const DISABLED_STANDPIPE_CONFIG: StandpipeSpec = {
  enabled: false,
  standpipeCount: 0,
  standpipeClass: "CLASS_III",
  fullySprinklered: true,
  topOutletResidualPsi: 100,
};

const MIN_EDGE_LENGTH_FT = 0.25;
const RISER_SUPPLY_OFFSET_FT = 4;
const RISER_CLEARANCE_X_FT = 12;

function roundFt(val: number): number {
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round(val * 1000) / 1000;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function dist3D(a: GraphNode, b: GraphNode): number {
  return Math.hypot(a.xFt - b.xFt, a.yFt - b.yFt, a.zFt - b.zFt);
}

function sanitizeIdToken(raw: string): string {
  const cleaned = raw
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
  return cleaned.length > 0 ? cleaned : "F";
}

function makeUniqueId(base: string, used: Set<string>): string {
  if (!used.has(base)) {
    used.add(base);
    return base;
  }
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) suffix++;
  const id = `${base}_${suffix}`;
  used.add(id);
  return id;
}

function createPipeEdge(
  id: string,
  group: GraphEdge["group"],
  fromNode: GraphNode,
  toNode: GraphNode,
  nominalIn: NominalPipeSize,
  materialId: PipeMaterialId,
): GraphEdge {
  return {
    id,
    group,
    fromNodeId: fromNode.id,
    toNodeId: toNode.id,
    lengthFt: roundFt(Math.max(MIN_EDGE_LENGTH_FT, dist3D(fromNode, toNode))),
    nominalIn,
    materialId,
    isSizeLocked: false,
    autoDetectFittings: true,
    use3DGeometryLength: true,
    fittings: [],
  };
}

function resolveSortedFloors(
  projectInput: ProjectInput,
  activeRooms: readonly RoomPolygon[],
): FloorLevelSpec[] {
  if (projectInput.floors && projectInput.floors.length > 0) {
    return [...projectInput.floors].sort(
      (a, b) =>
        a.sortOrder - b.sortOrder || a.slabElevationFt - b.slabElevationFt || a.id.localeCompare(b.id),
    );
  }
  const maxCeilingFt = activeRooms.reduce(
    (maxVal, room) => Math.max(maxVal, room.ceilingHeightFt),
    projectInput.ceilingHeightFt ?? 12,
  );
  return [
    {
      id: "1F",
      name: "1F",
      kind: "MAIN",
      slabElevationFt: 0,
      floorToFloorHeightFt: roundFt(Math.max(10, maxCeilingFt)),
      sortOrder: 0,
    },
  ];
}

function computeSharedRiserOrigin(activeRooms: readonly RoomPolygon[]): { xRiser: number; yRiser: number } {
  if (activeRooms.length === 0) return { xRiser: -RISER_CLEARANCE_X_FT, yRiser: 0 };
  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  for (const room of activeRooms) {
    const bnd = computePolygonBounds(room.verticesFt);
    if (bnd.minX < minX) minX = bnd.minX;
    if (bnd.minY < minY) minY = bnd.minY;
  }
  if (!Number.isFinite(minX) || !Number.isFinite(minY)) return { xRiser: -RISER_CLEARANCE_X_FT, yRiser: 0 };
  return { xRiser: roundFt(minX - RISER_CLEARANCE_X_FT), yRiser: roundFt(minY) };
}

function isHighFlowRoom(hazardClass: ProjectInput["hazardClass"], kFactor: number): boolean {
  return (
    hazardClass === "EH1" || hazardClass === "EH2" || hazardClass === "STORAGE_OVER_12FT" || kFactor >= 11.2
  );
}

/**
 * Generates a unified multi-floor Tree DAG sprinkler network with a shared vertical riser stack
 * (`topFloorRiser -> ... -> mezzRiser -> floor1Riser -> RISER_BASE -> SUPPLY`).
 * Reuses `generateNfpa13AutoLayout` per non-excluded room so spacing math stays single-source.
 */
export function generateMultiFloorAutoLayout(
  params: GenerateMultiFloorAutoLayoutParams,
): GenerateMultiFloorAutoLayoutResult {
  const { projectInput, zoneCadMetaById } = params;
  const materialId = projectInput.pipeMaterialId;
  const boundaries = projectInput.network.kind === "graph" ? (projectInput.network.boundaries ?? []) : [];

  const activeRooms: RoomPolygon[] = [];
  let skippedExcludedRooms = 0;
  for (const room of boundaries) {
    if (room.sprinklerType === "EXCLUDED") {
      skippedExcludedRooms++;
    } else {
      activeRooms.push(room);
    }
  }

  const { xRiser, yRiser } = computeSharedRiserOrigin(activeRooms);
  const supplyNode: GraphNode = {
    id: "SUPPLY",
    kind: "SUPPLY",
    label: "Water Supply",
    xFt: xRiser,
    yFt: yRiser,
    zFt: 0,
  };
  const riserBaseNode: GraphNode = {
    id: "RISER_BASE",
    kind: "RISER_BASE",
    label: "Shared Riser Base",
    xFt: roundFt(xRiser + RISER_SUPPLY_OFFSET_FT),
    yFt: yRiser,
    zFt: 0,
  };
  const supplyEdge = createPipeEdge("E_SUPPLY_MAIN", "FEED_MAIN", riserBaseNode, supplyNode, "4", materialId);

  if (activeRooms.length === 0) {
    return {
      nodes: [supplyNode, riserBaseNode],
      edges: [supplyEdge],
      headCount: 0,
      edgeCount: 1,
      skippedExcludedRooms,
      canvasEquipment: [],
      riserValveIds: [],
      standpipeConfig: { ...DISABLED_STANDPIPE_CONFIG },
    };
  }

  const sortedFloors = resolveSortedFloors(projectInput, activeRooms);
  const floorById = new Map<string, FloorLevelSpec>(sortedFloors.map((f) => [f.id, f]));
  const fallbackFloor = sortedFloors.find((f) => f.kind === "MAIN") ?? sortedFloors[0];

  const roomsByFloorId = new Map<string, RoomPolygon[]>();
  for (const room of activeRooms) {
    const floor = (room.floorId ? floorById.get(room.floorId) : undefined) ?? fallbackFloor;
    const list = roomsByFloorId.get(floor.id) ?? [];
    list.push(room);
    roomsByFloorId.set(floor.id, list);
  }

  const usedNodeIds = new Set<string>([supplyNode.id, riserBaseNode.id]);
  const usedEdgeIds = new Set<string>([supplyEdge.id]);
  const nodes: GraphNode[] = [supplyNode, riserBaseNode];
  const edges: GraphEdge[] = [supplyEdge];
  const nodeById = new Map<string, GraphNode>([
    [supplyNode.id, supplyNode],
    [riserBaseNode.id, riserBaseNode],
  ]);

  const builtFloorRisers: GraphNode[] = [];
  const activeFloorEntries: Array<{
    floor: FloorLevelSpec;
    floorToken: string;
    riserTopNode: GraphNode;
    sprinklerNodes: GraphNode[];
    firstFeedEdgeIndex: number;
  }> = [];
  let hasHighFlowHazard = false;

  // Physical order ascending by slabElevationFt so riser stack chains strictly top-down
  const elevationOrderedFloors = [...sortedFloors].sort(
    (a, b) => a.slabElevationFt - b.slabElevationFt || a.sortOrder - b.sortOrder || a.id.localeCompare(b.id),
  );

  for (const floor of elevationOrderedFloors) {
    const floorRooms = roomsByFloorId.get(floor.id);
    if (!floorRooms || floorRooms.length === 0) continue;

    const floorToken = sanitizeIdToken(floor.id);
    const floorNodes: GraphNode[] = [];
    const floorEdges: GraphEdge[] = [];
    const outletLinks: Array<{ outletNode: GraphNode; nominalIn: NominalPipeSize }> = [];
    let floorMaxZFt = Number.NEGATIVE_INFINITY;

    for (const room of floorRooms) {
      const effectiveHazard = room.hazardClass ?? projectInput.hazardClass;
      const effectiveKFactor = room.kFactor ?? projectInput.kFactor;
      const roomZFt = roundFt(floor.slabElevationFt + room.ceilingHeightFt);
      const roomToken = sanitizeIdToken(room.id);
      if (isHighFlowRoom(effectiveHazard, effectiveKFactor)) hasHighFlowHazard = true;

      const tempBase: GraphNode = {
        id: "R_BASE",
        kind: "RISER_BASE",
        xFt: riserBaseNode.xFt,
        yFt: riserBaseNode.yFt,
        zFt: 0,
      };
      const tempSupply: GraphNode = {
        id: "TEMP_SUP",
        kind: "SUPPLY",
        xFt: supplyNode.xFt,
        yFt: supplyNode.yFt,
        zFt: 0,
      };
      const roomLayout = generateNfpa13AutoLayout({
        projectInput: {
          ...projectInput,
          hazardClass: effectiveHazard,
          kFactor: effectiveKFactor,
          layout: "tree",
          ceilingHeightFt: room.ceilingHeightFt,
          storageConfig: effectiveHazard === "STORAGE_OVER_12FT" ? projectInput.storageConfig : undefined,
          network: {
            kind: "graph",
            nodes: [tempBase, tempSupply],
            edges: [createPipeEdge("TEMP_E_SUP", "FEED_MAIN", tempBase, tempSupply, "4", materialId)],
            boundaries: [room],
          },
        },
        zoneCadMetaById: {
          [room.id]: {
            floorElevFt: floor.slabElevationFt,
            storageHeightFt: zoneCadMetaById?.[room.id]?.storageHeightFt ?? 0,
          },
        },
        mode: "ALL_ZONES",
      });

      const excludedTempIds = new Set(
        roomLayout.nodes
          .filter((n) => n.kind === "RISER_BASE" || n.kind === "SUPPLY" || n.kind === "RISER_TOP")
          .map((n) => n.id),
      );
      const internalNodes = roomLayout.nodes.filter((n) => !excludedTempIds.has(n.id));
      if (!internalNodes.some((n) => n.kind === "SPRINKLER")) continue;
      if (roomZFt > floorMaxZFt) floorMaxZFt = roomZFt;

      const idMap = new Map<string, string>();
      for (const n of internalNodes) {
        const mappedId = makeUniqueId(`${floorToken}_${roomToken}_${n.id}`, usedNodeIds);
        idMap.set(n.id, mappedId);
        const mappedNode: GraphNode =
          n.kind === "SPRINKLER"
            ? { ...n, id: mappedId, zFt: roomZFt, kFactor: effectiveKFactor }
            : { ...n, id: mappedId, zFt: roomZFt };
        floorNodes.push(mappedNode);
        nodeById.set(mappedId, mappedNode);
      }

      for (const e of roomLayout.edges) {
        const fromExcluded = excludedTempIds.has(e.fromNodeId);
        const toExcluded = excludedTempIds.has(e.toNodeId);
        if (!fromExcluded && !toExcluded) {
          const mappedFromId = idMap.get(e.fromNodeId);
          const mappedToId = idMap.get(e.toNodeId);
          if (!mappedFromId || !mappedToId) continue;
          floorEdges.push({
            ...e,
            id: makeUniqueId(`${floorToken}_${roomToken}_${e.id}`, usedEdgeIds),
            fromNodeId: mappedFromId,
            toNodeId: mappedToId,
          });
        } else if (!fromExcluded && toExcluded) {
          const mappedFromId = idMap.get(e.fromNodeId);
          const outletNode = mappedFromId ? nodeById.get(mappedFromId) : undefined;
          if (outletNode) outletLinks.push({ outletNode, nominalIn: e.nominalIn });
        }
      }
    }

    if (outletLinks.length === 0) continue;

    const riserTopNode: GraphNode = {
      id: makeUniqueId(`RISER_TOP_${floorToken}`, usedNodeIds),
      kind: "RISER_TOP",
      label: `${floor.name} Riser Top`,
      xFt: riserBaseNode.xFt,
      yFt: riserBaseNode.yFt,
      zFt: Number.isFinite(floorMaxZFt) ? floorMaxZFt : roundFt(floor.slabElevationFt + 12),
    };
    nodes.push(riserTopNode, ...floorNodes);
    nodeById.set(riserTopNode.id, riserTopNode);
    edges.push(...floorEdges);

    const firstFeedEdgeIndex = edges.length;
    outletLinks.forEach((link, idx) => {
      edges.push(
        createPipeEdge(
          makeUniqueId(`E_FM_${floorToken}_${idx + 1}`, usedEdgeIds),
          "FEED_MAIN",
          link.outletNode,
          riserTopNode,
          link.nominalIn,
          materialId,
        ),
      );
    });
    builtFloorRisers.push(riserTopNode);
    activeFloorEntries.push({
      floor,
      floorToken,
      riserTopNode,
      sprinklerNodes: floorNodes.filter((n) => n.kind === "SPRINKLER"),
      firstFeedEdgeIndex,
    });
  }

  if (builtFloorRisers.length === 0) {
    return {
      nodes: [supplyNode, riserBaseNode],
      edges: [supplyEdge],
      headCount: 0,
      edgeCount: 1,
      skippedExcludedRooms,
      canvasEquipment: [],
      riserValveIds: [],
      standpipeConfig: { ...DISABLED_STANDPIPE_CONFIG },
    };
  }

  const headCount = nodes.filter((n) => n.kind === "SPRINKLER").length;
  const riserNominalIn: NominalPipeSize = hasHighFlowHazard || headCount >= 80 ? "6" : "4";
  // topFloorRiser -> ... -> mezzRiser -> floor1Riser -> RISER_BASE
  const riserChain = [...builtFloorRisers.reverse(), riserBaseNode];
  for (let i = 0; i < riserChain.length - 1; i++) {
    edges.push(
      createPipeEdge(
        makeUniqueId(`E_RISER_STACK_${i + 1}`, usedEdgeIds),
        "RISER",
        riserChain[i],
        riserChain[i + 1],
        riserNominalIn,
        materialId,
      ),
    );
  }

  const canvasEquipment: CanvasEquipmentMarker[] = [];
  const usedMarkerIds = new Set<string>();
  const lowestEntry = activeFloorEntries[0];
  const lowestSlabZ = roundFt(lowestEntry.floor.slabElevationFt);

  // Equipment footprints on lowest elevation floor (matching RISER_BASE)
  nodes.push(
    {
      id: makeUniqueId("EQ_PUMP_ROOM", usedNodeIds),
      kind: "PUMP_ROOM",
      label: "Fire Pump & Jockey Room",
      xFt: roundFt(xRiser - 7),
      yFt: roundFt(yRiser + 5),
      zFt: lowestSlabZ,
    },
    {
      id: makeUniqueId("EQ_CISTERN", usedNodeIds),
      kind: "CISTERN",
      label: "Water Cistern / Tank",
      xFt: roundFt(xRiser - 7),
      yFt: roundFt(yRiser + 14),
      zFt: lowestSlabZ,
    },
  );
  canvasEquipment.push({
    id: makeUniqueId("MKR_FDC_1", usedMarkerIds),
    kind: "FDC_SIAMESE",
    floorId: lowestEntry.floor.id,
    xFt: roundFt(xRiser - 2),
    yFt: roundFt(yRiser - 6),
    label: "2-Way FDC Siamese",
    nominalIn: "4",
  });

  // Per-active-floor FCV trim, FHC / standpipe outlet, and remote inspector's test & drain
  let maxFhcElevFt = lowestSlabZ;
  for (const entry of activeFloorEntries) {
    const firstFeedEdge = edges[entry.firstFeedEdgeIndex];
    if (firstFeedEdge && firstFeedEdge.group === "FEED_MAIN") {
      edges[entry.firstFeedEdgeIndex] = {
        ...firstFeedEdge,
        valveCurveId: "WET_ALARM_CHECK",
        fittings: [
          { type: "GATE_VALVE", count: 1 },
          { type: "CHECK_VALVE", count: 1 },
        ],
      };
    }

    canvasEquipment.push({
      id: makeUniqueId(`MKR_FCV_${entry.floorToken}`, usedMarkerIds),
      kind: "FCV_ASSEMBLY",
      floorId: entry.floor.id,
      xFt: roundFt(riserBaseNode.xFt + 2.5),
      yFt: roundFt(riserBaseNode.yFt + 2),
      label: `${entry.floor.name} FCV Assembly`,
      nominalIn: riserNominalIn,
    });

    const fhcElevFt = roundFt(entry.floor.slabElevationFt + 4);
    if (fhcElevFt > maxFhcElevFt) {
      maxFhcElevFt = fhcElevFt;
    }
    nodes.push({
      id: makeUniqueId(`FHC_${entry.floorToken}`, usedNodeIds),
      kind: "STANDPIPE_OUTLET",
      label: `${entry.floor.name} FHC / Standpipe`,
      xFt: roundFt(riserBaseNode.xFt + 4.5),
      yFt: roundFt(riserBaseNode.yFt - 2.5),
      zFt: fhcElevFt,
    });

    let farHead: GraphNode | undefined;
    let farDist = -1;
    for (const head of entry.sprinklerNodes) {
      const d = Math.hypot(head.xFt - entry.riserTopNode.xFt, head.yFt - entry.riserTopNode.yFt);
      if (d > farDist) {
        farDist = d;
        farHead = head;
      }
    }
    if (farHead) {
      canvasEquipment.push({
        id: makeUniqueId(`MKR_ITV_${entry.floorToken}`, usedMarkerIds),
        kind: "TEST_DRAIN",
        floorId: entry.floor.id,
        xFt: roundFt(farHead.xFt + 1.5),
        yFt: roundFt(farHead.yFt),
        label: `${entry.floor.name} Inspector's Test & Drain`,
        nominalIn: "1",
      });
    }
  }

  const riserValveIds: ValveAssemblyId[] = ["WET_ALARM_CHECK", "OSY_GATE_CV"];
  const standpipeConfig: StandpipeSpec = {
    enabled: true,
    standpipeCount: 1,
    standpipeClass: "CLASS_III",
    fullySprinklered: true,
    topOutletResidualPsi: 100,
    topOutletElevFt: maxFhcElevFt,
  };

  return {
    nodes,
    edges,
    headCount,
    edgeCount: edges.length,
    skippedExcludedRooms,
    canvasEquipment,
    riserValveIds,
    standpipeConfig,
  };
}
