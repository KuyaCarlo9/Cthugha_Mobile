import { AlertTriangle, Copy, Layers, Pencil, Plus, Trash2 } from "lucide-react";
import type { CSSProperties } from "react";
import { ft2ToM2, ftToM } from "../../../engine/units";
import type { HazardClass, RoomPolygon, RoomSprinklerType } from "../../../schema/afss.schema";
import { type DisplayUnitSystem, useAFSSStore } from "../../../store/useAFSSStore";

export interface RoomListPanelProps {
  floorId: string;
  onAddRoom: () => void;
  onEditRoom: (room: RoomPolygon) => void;
  selectedRoomId?: string | null;
  onSelectRoom?: (roomId: string) => void;
}

interface HazardBadgeStyle {
  label: string;
  bg: string;
  color: string;
  border: string;
}

const HAZARD_BADGE_MAP: Record<HazardClass, HazardBadgeStyle> = {
  LH: { label: "LH", bg: "#dcfce7", color: "#166534", border: "#86efac" },
  OH1: { label: "OH1", bg: "#e0f2fe", color: "#075985", border: "#7dd3fc" },
  OH2: { label: "OH2", bg: "#dbeafe", color: "#1e40af", border: "#93c5fd" },
  EH1: { label: "EH1", bg: "#ffedd5", color: "#9a3412", border: "#fdba74" },
  EH2: { label: "EH2", bg: "#fee2e2", color: "#991b1b", border: "#fca5a5" },
  STORAGE_OVER_12FT: { label: "STORAGE", bg: "#f3e8ff", color: "#6b21a8", border: "#d8b4fe" },
};

const SPRINKLER_TYPE_LABELS: Record<RoomSprinklerType, string> = {
  PENDENT: "Pendent",
  UPRIGHT: "Upright",
  SIDEWALL: "Sidewall",
  CONCEALED: "Concealed",
  EXCLUDED: "Excluded",
};

function computePolygonAreaFt2(vertices: Array<{ xFt: number; yFt: number }>): number {
  if (vertices.length < 3) return 0;
  let twiceArea = 0;
  for (let i = 0; i < vertices.length; i += 1) {
    const curr = vertices[i];
    const next = vertices[(i + 1) % vertices.length];
    twiceArea += curr.xFt * next.yFt - next.xFt * curr.yFt;
  }
  return Math.abs(twiceArea) / 2;
}

function formatArea(areaFt2: number, unitSystem: DisplayUnitSystem): string {
  if (unitSystem === "SI") {
    return `${ft2ToM2(areaFt2).toFixed(1)} m²`;
  }
  return `${Math.round(areaFt2).toLocaleString("en-US")} ft²`;
}

function formatHeight(heightFt: number, unitSystem: DisplayUnitSystem): string {
  if (unitSystem === "SI") {
    return `${ftToM(heightFt).toFixed(2)} m`;
  }
  return `${heightFt.toFixed(1)} ft`;
}

const TOUCH_BUTTON_BASE: CSSProperties = {
  minHeight: "44px",
  padding: "8px 10px",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: "6px",
  borderRadius: "8px",
  fontSize: "12px",
  fontWeight: 600,
  cursor: "pointer",
};

export function RoomListPanel({
  floorId,
  onAddRoom,
  onEditRoom,
  selectedRoomId,
  onSelectRoom,
}: RoomListPanelProps) {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const copyRoom = useAFSSStore((s) => s.copyRoom);
  const deleteRoom = useAFSSStore((s) => s.deleteRoom);
  const openConfirmDialog = useAFSSStore((s) => s.openConfirmDialog);

  const firstFloorId =
    projectInput.floors && projectInput.floors.length > 0 ? projectInput.floors[0].id : "floor-1f";
  const allBoundaries = projectInput.network.kind === "graph" ? (projectInput.network.boundaries ?? []) : [];
  const floorRooms = allBoundaries.filter((room) => (room.floorId ?? firstFloorId) === floorId);

  if (floorRooms.length === 0) {
    return (
      <section
        data-testid="room-list-empty"
        className="flex flex-col items-center justify-center gap-3 rounded-xl bg-white p-5 text-center shadow-sm"
        style={{ border: "1px dashed #cbd5e1" }}
      >
        <div
          className="flex items-center justify-center rounded-full"
          style={{ width: "44px", height: "44px", backgroundColor: "#f1f5f9", color: "#475569" }}
        >
          <Layers size={20} />
        </div>
        <div>
          <p className="text-sm font-semibold text-slate-900">No rooms on this floor yet</p>
          <p className="mt-1 text-xs text-slate-500">
            Define room dimensions, occupancy hazard, and ceiling height to lay out sprinklers.
          </p>
        </div>
        <button
          type="button"
          data-testid="add-first-room-btn"
          onClick={onAddRoom}
          className="inline-flex w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold text-white shadow-sm"
          style={{
            minHeight: "46px",
            backgroundColor: "#0369a1",
            border: "1px solid #0369a1",
            cursor: "pointer",
          }}
        >
          <Plus size={18} />
          Add Your First Room
        </button>
      </section>
    );
  }

  return (
    <section data-testid="room-list-panel" className="flex flex-col gap-3">
      <ul className="flex flex-col gap-2.5" style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {floorRooms.map((room) => {
          const hazardClass = room.hazardClass ?? projectInput.hazardClass;
          const hazardBadge = HAZARD_BADGE_MAP[hazardClass];
          const sprinklerType = room.sprinklerType ?? "PENDENT";
          const isExcluded = sprinklerType === "EXCLUDED";
          const kFactor = room.kFactor ?? projectInput.kFactor;
          const areaFt2 = computePolygonAreaFt2(room.verticesFt);
          const isHighCeiling = room.ceilingHeightFt > 15;
          const isSelected = selectedRoomId === room.id;

          const handleDeleteClick = () => {
            openConfirmDialog({
              title: "Delete Room",
              message: `Remove "${room.label}" from this floor? You can restore it from the undo toast if needed.`,
              confirmLabel: "Delete",
              cancelLabel: "Cancel",
              destructive: true,
              onConfirm: () => deleteRoom(room.id),
            });
          };

          return (
            <li
              key={room.id}
              data-testid={`room-card-${room.id}`}
              onClick={onSelectRoom ? () => onSelectRoom(room.id) : undefined}
              className="flex flex-col gap-2.5 rounded-xl bg-white p-3 shadow-sm"
              style={{
                border: isSelected ? "1.5px solid #0369a1" : "1px solid #cbd5e1",
                backgroundColor: isSelected ? "#f0f9ff" : "#ffffff",
                cursor: onSelectRoom ? "pointer" : "default",
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div style={{ minWidth: 0 }}>
                  <div className="text-sm font-semibold text-slate-900" style={{ wordBreak: "break-word" }}>
                    {room.label}
                  </div>
                  {room.occupancyLabel ? (
                    <div className="text-[11px] text-slate-500" style={{ marginTop: "2px" }}>
                      {room.occupancyLabel}
                    </div>
                  ) : null}
                </div>

                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
                  <span
                    className="rounded-full text-[10px] font-bold uppercase"
                    style={{
                      padding: "2px 7px",
                      backgroundColor: hazardBadge.bg,
                      color: hazardBadge.color,
                      border: `1px solid ${hazardBadge.border}`,
                    }}
                  >
                    {hazardBadge.label}
                  </span>
                  {isExcluded ? (
                    <span
                      className="rounded-full text-[10px] font-bold uppercase"
                      style={{
                        padding: "2px 7px",
                        backgroundColor: "#f1f5f9",
                        color: "#334155",
                        border: "1px solid #94a3b8",
                      }}
                    >
                      EXCLUDED
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                <span>
                  <strong className="font-semibold text-slate-800">
                    {formatArea(areaFt2, displayUnitSystem)}
                  </strong>
                </span>
                <span aria-hidden="true">•</span>
                <span>Ceiling {formatHeight(room.ceilingHeightFt, displayUnitSystem)}</span>
                <span aria-hidden="true">•</span>
                <span>
                  {SPRINKLER_TYPE_LABELS[sprinklerType]}
                  {isExcluded ? "" : ` (K-${kFactor.toFixed(1)})`}
                </span>
              </div>

              {isHighCeiling ? (
                <div>
                  <span
                    data-testid={`room-high-ceiling-pill-${room.id}`}
                    className="inline-flex items-center gap-1 rounded-full text-[11px] font-semibold"
                    style={{
                      padding: "2px 8px",
                      backgroundColor: "#fef3c7",
                      color: "#92400e",
                      border: "1px solid #fcd34d",
                    }}
                  >
                    <AlertTriangle size={12} />
                    High Ceiling (&gt;{displayUnitSystem === "SI" ? `${ftToM(15).toFixed(2)} m` : "15 ft"})
                  </span>
                </div>
              ) : null}

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                  gap: "8px",
                }}
              >
                <button
                  type="button"
                  data-testid={`edit-room-btn-${room.id}`}
                  aria-label={`Edit ${room.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEditRoom(room);
                  }}
                  style={{
                    ...TOUCH_BUTTON_BASE,
                    border: "1px solid #0369a1",
                    backgroundColor: "#ffffff",
                    color: "#0369a1",
                  }}
                >
                  <Pencil size={14} />
                  Edit
                </button>
                <button
                  type="button"
                  data-testid={`copy-room-btn-${room.id}`}
                  aria-label={`Copy ${room.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    copyRoom(room.id);
                  }}
                  style={{
                    ...TOUCH_BUTTON_BASE,
                    border: "1px solid #cbd5e1",
                    backgroundColor: "#f8fafc",
                    color: "#0f172a",
                  }}
                >
                  <Copy size={14} />
                  Copy
                </button>
                <button
                  type="button"
                  data-testid={`delete-room-btn-${room.id}`}
                  aria-label={`Delete ${room.label}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteClick();
                  }}
                  style={{
                    ...TOUCH_BUTTON_BASE,
                    border: "1px solid #fca5a5",
                    backgroundColor: "#fef2f2",
                    color: "#7f1d1d",
                  }}
                >
                  <Trash2 size={14} />
                  Delete
                </button>
              </div>
            </li>
          );
        })}
      </ul>

      <button
        type="button"
        data-testid="add-room-btn"
        onClick={onAddRoom}
        className="inline-flex w-full items-center justify-center gap-2 rounded-xl text-sm font-semibold shadow-xs"
        style={{
          minHeight: "46px",
          backgroundColor: "#f0f9ff",
          color: "#0369a1",
          border: "1.5px solid #0369a1",
          cursor: "pointer",
        }}
      >
        <Plus size={18} />
        Add Room
      </button>
    </section>
  );
}
