import type {
  CeilingConstruction,
  FloorLevelSpec,
  HazardClass,
  KFactor,
  NetworkSpec,
  ProjectInput,
  RoomPolygon,
  RoomSprinklerType,
} from "../../schema/afss.schema";
import type { FloorLevelKind } from "../../schema/v5Submittal.schema";

export interface AddRoomDetailsInput {
  id?: string;
  floorId?: string;
  label?: string;
  occupancyLabel?: string;
  hazardClass?: HazardClass;
  ceilingHeightFt?: number;
  sprinklerType?: RoomSprinklerType;
  kFactor?: KFactor;
  temperatureRatingF?: number;
  ceilingConstruction?: CeilingConstruction;
  widthFt?: number;
  heightFt?: number;
  originXFt?: number;
  originYFt?: number;
  verticesFt?: Array<{ xFt: number; yFt: number }>;
}

export interface MultiFloorRoomsSliceDeps {
  applyProjectInput: (updater: (prev: ProjectInput) => ProjectInput, extra?: Record<string, unknown>) => void;
  pushGraphSnapshot?: () => void;
  notifyUndo?: (label: string, onUndo: () => void) => void;
  setActiveFloorId: (id: string | null) => void;
  getState: () => {
    projectInput: ProjectInput;
    activeFloorId: string | null;
    hasManualSprinklerEdits: boolean;
  };
}

export interface MultiFloorRoomsSlice {
  hasManualSprinklerEdits: boolean;
  setHasManualSprinklerEdits: (flag: boolean) => void;
  ensureFloorsInitialized: () => void;
  addFloor: (params: {
    name: string;
    kind: FloorLevelKind;
    slabElevationFt: number;
    floorToFloorHeightFt: number;
  }) => string;
  updateFloor: (floorId: string, patch: Partial<Omit<FloorLevelSpec, "id">>) => void;
  copyFloor: (floorId: string, overrides?: { name?: string; slabElevationFt?: number }) => string | null;
  deleteFloor: (floorId: string) => void;
  addRoomWithDetails: (room: AddRoomDetailsInput) => string;
  updateRoomDetails: (roomId: string, patch: Partial<RoomPolygon>) => void;
  copyRoom: (roomId: string) => string | null;
  deleteRoom: (roomId: string) => void;
  moveRoomOnFloor: (roomId: string, deltaXFt: number, deltaYFt: number) => void;
  updateRoomVertex: (roomId: string, vertexIndex: number, xFt: number, yFt: number) => void;
}

let nextEntityCounter = 1;

function nextUniqueId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${nextEntityCounter++}`;
}

export function createDefaultFloor1F(): FloorLevelSpec {
  return {
    id: "floor-1f",
    name: "1F",
    kind: "MAIN",
    slabElevationFt: 0,
    floorToFloorHeightFt: 12,
    sortOrder: 0,
  };
}

function sortFloorsByElevation(floors: FloorLevelSpec[]): FloorLevelSpec[] {
  return [...floors]
    .sort((a, b) => a.slabElevationFt - b.slabElevationFt || a.sortOrder - b.sortOrder)
    .map((floor, sortOrder) => ({ ...floor, sortOrder }));
}

function cloneRoom(room: RoomPolygon): RoomPolygon {
  return { ...room, verticesFt: room.verticesFt.map((v) => ({ xFt: v.xFt, yFt: v.yFt })) };
}

function getEffectiveFloors(input: ProjectInput): FloorLevelSpec[] {
  return input.floors && input.floors.length > 0 ? input.floors : [createDefaultFloor1F()];
}

function ensureGraphNetwork(prev: ProjectInput): Extract<NetworkSpec, { kind: "graph" }> {
  if (prev.network.kind === "graph") return prev.network;
  const riserNominal = prev.network.pipeGroupOverrides.riserNominalIn ?? "4";
  const riserLengthFt = Math.max(1, prev.network.highestSprinklerElevFt || 12);
  return {
    kind: "graph",
    nodes: [
      { id: "node-supply", kind: "SUPPLY", label: "Water Supply", xFt: 0, yFt: 0, zFt: 0 },
      { id: "node-riser-base", kind: "RISER_BASE", label: "Riser Base", xFt: 4, yFt: 0, zFt: 0 },
    ],
    edges: [
      {
        id: "edge-supply-to-riser",
        group: "RISER",
        fromNodeId: "node-supply",
        toNodeId: "node-riser-base",
        lengthFt: riserLengthFt,
        nominalIn: riserNominal,
        materialId: prev.pipeMaterialId,
        isSizeLocked: false,
        autoDetectFittings: false,
        fittings: [],
      },
    ],
    boundaries: [],
  };
}

function buildRoomVertices(input: AddRoomDetailsInput): Array<{ xFt: number; yFt: number }> {
  if (input.verticesFt && input.verticesFt.length >= 3) {
    return input.verticesFt.map((v) => ({ xFt: v.xFt, yFt: v.yFt }));
  }
  const ox = input.originXFt ?? 0;
  const oy = input.originYFt ?? 0;
  const w = Math.max(1, input.widthFt ?? 20);
  const h = Math.max(1, input.heightFt ?? 20);
  return [
    { xFt: ox, yFt: oy },
    { xFt: ox + w, yFt: oy },
    { xFt: ox + w, yFt: oy + h },
    { xFt: ox, yFt: oy + h },
  ];
}

function getGraphRooms(input: ProjectInput): RoomPolygon[] | null {
  return input.network.kind === "graph" ? (input.network.boundaries ?? []) : null;
}

function withGraphRooms(prev: ProjectInput, updater: (rooms: RoomPolygon[]) => RoomPolygon[]): ProjectInput {
  if (prev.network.kind !== "graph") return prev;
  return { ...prev, network: { ...prev.network, boundaries: updater(prev.network.boundaries ?? []) } };
}

export function createMultiFloorRoomsSlice(deps: MultiFloorRoomsSliceDeps): MultiFloorRoomsSlice {
  return {
    hasManualSprinklerEdits: false,

    setHasManualSprinklerEdits: (flag) => {
      deps.applyProjectInput((prev) => prev, { hasManualSprinklerEdits: flag });
    },

    ensureFloorsInitialized: () => {
      const { projectInput, activeFloorId } = deps.getState();
      const existing = projectInput.floors;
      if (!existing || existing.length === 0) {
        const floor1f = createDefaultFloor1F();
        deps.applyProjectInput((prev) => ({ ...prev, floors: [floor1f] }));
        deps.setActiveFloorId(floor1f.id);
        return;
      }
      if (!activeFloorId || !existing.some((f) => f.id === activeFloorId)) {
        deps.setActiveFloorId(existing[0].id);
      }
    },

    addFloor: (params) => {
      const newFloorId = nextUniqueId("floor");
      deps.applyProjectInput((prev) => {
        const current = getEffectiveFloors(prev);
        const newFloor: FloorLevelSpec = {
          id: newFloorId,
          name: params.name.trim() || "Floor",
          kind: params.kind,
          slabElevationFt: params.slabElevationFt,
          floorToFloorHeightFt: Math.max(1, params.floorToFloorHeightFt),
          sortOrder: current.length,
        };
        return { ...prev, floors: sortFloorsByElevation([...current, newFloor]) };
      });
      deps.setActiveFloorId(newFloorId);
      return newFloorId;
    },

    updateFloor: (floorId, patch) => {
      if (!deps.getState().projectInput.floors?.some((f) => f.id === floorId)) return;
      deps.applyProjectInput((prev) => {
        const updated = (prev.floors ?? []).map((f) => (f.id === floorId ? { ...f, ...patch } : f));
        const floors =
          patch.slabElevationFt !== undefined
            ? sortFloorsByElevation(updated)
            : [...updated].sort((a, b) => a.sortOrder - b.sortOrder || a.slabElevationFt - b.slabElevationFt);
        return { ...prev, floors };
      });
    },

    copyFloor: (floorId, overrides) => {
      const { projectInput } = deps.getState();
      if (!getEffectiveFloors(projectInput).some((f) => f.id === floorId)) return null;
      const newFloorId = nextUniqueId("floor");
      if (getGraphRooms(projectInput)?.some((r) => r.floorId === floorId)) deps.pushGraphSnapshot?.();

      deps.applyProjectInput((prev) => {
        const floors = getEffectiveFloors(prev);
        const src = floors.find((f) => f.id === floorId);
        if (!src) return prev;
        const copiedFloor: FloorLevelSpec = {
          id: newFloorId,
          name: overrides?.name?.trim() || `${src.name} Copy`,
          kind: src.kind,
          slabElevationFt: overrides?.slabElevationFt ?? src.slabElevationFt + src.floorToFloorHeightFt,
          floorToFloorHeightFt: src.floorToFloorHeightFt,
          sortOrder: src.sortOrder + 1,
        };
        const nextFloors = sortFloorsByElevation([...floors, copiedFloor]);
        if (prev.network.kind !== "graph") return { ...prev, floors: nextFloors };
        const rooms = prev.network.boundaries ?? [];
        const copiedRooms = rooms
          .filter((r) => r.floorId === floorId)
          .map((r) => ({ ...cloneRoom(r), id: nextUniqueId("room"), floorId: newFloorId }));
        return {
          ...prev,
          floors: nextFloors,
          network: { ...prev.network, boundaries: [...rooms, ...copiedRooms] },
        };
      });
      deps.setActiveFloorId(newFloorId);
      return newFloorId;
    },

    deleteFloor: (floorId) => {
      const { projectInput, activeFloorId } = deps.getState();
      const currentFloors = projectInput.floors ?? [];
      const targetFloor = currentFloors.find((f) => f.id === floorId);
      if (!targetFloor) return;

      const prevFloorsSnapshot = currentFloors.map((f) => ({ ...f }));
      const prevRoomsSnapshot = getGraphRooms(projectInput)?.map(cloneRoom);
      const prevActiveFloorId = activeFloorId;
      deps.pushGraphSnapshot?.();

      const remaining = sortFloorsByElevation(currentFloors.filter((f) => f.id !== floorId));
      const nextActiveFloorId = activeFloorId === floorId ? (remaining[0]?.id ?? null) : activeFloorId;
      deps.applyProjectInput((prev) => {
        const floors = sortFloorsByElevation((prev.floors ?? []).filter((f) => f.id !== floorId));
        return withGraphRooms({ ...prev, floors }, (rooms) => rooms.filter((r) => r.floorId !== floorId));
      });
      deps.setActiveFloorId(nextActiveFloorId);

      deps.notifyUndo?.(`Deleted floor "${targetFloor.name}"`, () => {
        deps.applyProjectInput((prev) => {
          const next = { ...prev, floors: prevFloorsSnapshot.map((f) => ({ ...f })) };
          return prevRoomsSnapshot ? withGraphRooms(next, () => prevRoomsSnapshot.map(cloneRoom)) : next;
        });
        deps.setActiveFloorId(prevActiveFloorId);
      });
    },

    addRoomWithDetails: (room) => {
      const newRoomId = room.id?.trim() || nextUniqueId("room");
      const { activeFloorId, projectInput } = deps.getState();
      const shouldSeedDefaultFloor = !projectInput.floors || projectInput.floors.length === 0;
      deps.pushGraphSnapshot?.();

      deps.applyProjectInput((prev) => {
        const floors = getEffectiveFloors(prev);
        const floorId = room.floorId ?? activeFloorId ?? floors[0].id;
        const targetFloor = floors.find((f) => f.id === floorId);
        const graph = ensureGraphNetwork(prev);
        const newRoom: RoomPolygon = {
          id: newRoomId,
          floorId,
          label: room.label?.trim() || "Protected Zone",
          verticesFt: buildRoomVertices(room),
          ceilingHeightFt:
            room.ceilingHeightFt ?? targetFloor?.floorToFloorHeightFt ?? prev.ceilingHeightFt ?? 12,
          hazardClass: room.hazardClass ?? prev.hazardClass,
          sprinklerType: room.sprinklerType ?? "PENDENT",
          kFactor: room.kFactor ?? prev.kFactor,
          temperatureRatingF: room.temperatureRatingF ?? 155,
          ceilingConstruction: room.ceilingConstruction ?? prev.ceilingConstruction,
          ...(room.occupancyLabel !== undefined ? { occupancyLabel: room.occupancyLabel } : {}),
        };
        return { ...prev, floors, network: { ...graph, boundaries: [...(graph.boundaries ?? []), newRoom] } };
      });
      if (shouldSeedDefaultFloor && !activeFloorId) {
        deps.setActiveFloorId(room.floorId ?? createDefaultFloor1F().id);
      }
      return newRoomId;
    },

    updateRoomDetails: (roomId, patch) => {
      if (!getGraphRooms(deps.getState().projectInput)?.some((r) => r.id === roomId)) return;
      deps.applyProjectInput((prev) =>
        withGraphRooms(prev, (rooms) =>
          rooms.map((r) => {
            if (r.id !== roomId) return r;
            const verticesFt = patch.verticesFt
              ? patch.verticesFt.map((v) => ({ xFt: v.xFt, yFt: v.yFt }))
              : r.verticesFt;
            return { ...r, ...patch, id: roomId, verticesFt };
          }),
        ),
      );
    },

    copyRoom: (roomId) => {
      if (!getGraphRooms(deps.getState().projectInput)?.some((r) => r.id === roomId)) return null;
      const newRoomId = nextUniqueId("room");
      deps.pushGraphSnapshot?.();
      deps.applyProjectInput((prev) =>
        withGraphRooms(prev, (rooms) => {
          const src = rooms.find((r) => r.id === roomId);
          if (!src) return rooms;
          return [
            ...rooms,
            {
              ...cloneRoom(src),
              id: newRoomId,
              label: `${src.label} Copy`,
              verticesFt: src.verticesFt.map((v) => ({ xFt: v.xFt + 4, yFt: v.yFt + 4 })),
            },
          ];
        }),
      );
      return newRoomId;
    },

    deleteRoom: (roomId) => {
      const rooms = getGraphRooms(deps.getState().projectInput);
      const target = rooms?.find((r) => r.id === roomId);
      if (!rooms || !target) return;
      const snapshot = rooms.map(cloneRoom);
      deps.pushGraphSnapshot?.();
      deps.applyProjectInput((prev) => withGraphRooms(prev, (list) => list.filter((r) => r.id !== roomId)));
      deps.notifyUndo?.(`Deleted room "${target.label}"`, () => {
        deps.applyProjectInput((prev) => withGraphRooms(prev, () => snapshot.map(cloneRoom)));
      });
    },

    moveRoomOnFloor: (roomId, deltaXFt, deltaYFt) => {
      if (!Number.isFinite(deltaXFt) || !Number.isFinite(deltaYFt)) return;
      if (!getGraphRooms(deps.getState().projectInput)?.some((r) => r.id === roomId)) return;
      deps.applyProjectInput((prev) =>
        withGraphRooms(prev, (rooms) =>
          rooms.map((r) =>
            r.id === roomId
              ? {
                  ...r,
                  verticesFt: r.verticesFt.map((v) => ({ xFt: v.xFt + deltaXFt, yFt: v.yFt + deltaYFt })),
                }
              : r,
          ),
        ),
      );
    },

    updateRoomVertex: (roomId, vertexIndex, xFt, yFt) => {
      if (!Number.isFinite(xFt) || !Number.isFinite(yFt)) return;
      const target = getGraphRooms(deps.getState().projectInput)?.find((r) => r.id === roomId);
      if (!target || vertexIndex < 0 || vertexIndex >= target.verticesFt.length) return;
      deps.applyProjectInput((prev) =>
        withGraphRooms(prev, (rooms) =>
          rooms.map((r) =>
            r.id !== roomId || vertexIndex < 0 || vertexIndex >= r.verticesFt.length
              ? r
              : { ...r, verticesFt: r.verticesFt.map((v, i) => (i === vertexIndex ? { xFt, yFt } : v)) },
          ),
        ),
      );
    },
  };
}
