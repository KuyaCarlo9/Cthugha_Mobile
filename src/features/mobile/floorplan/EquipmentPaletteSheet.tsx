import { Plus, Crosshair } from "lucide-react";
import { type CSSProperties, useMemo } from "react";
import type { CanvasEquipmentMarkerKind } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { getNfpa170EquipmentMeta } from "./fireProtectionOverlayMath";
import { MobileCadSheet } from "./MobileCadSheet";

export type EquipmentNodeKind = "PUMP_ROOM" | "CISTERN" | "STANDPIPE_OUTLET" | "JUNCTION";
export type EquipmentKind = EquipmentNodeKind | CanvasEquipmentMarkerKind;
export type EquipmentPlacementTool =
  | "PLACE_PUMP_ROOM"
  | "PLACE_CISTERN"
  | "PLACE_FDC_SIAMESE"
  | "PLACE_FCV_ASSEMBLY"
  | "PLACE_STANDPIPE_OUTLET"
  | "PLACE_TEST_DRAIN"
  | "PLACE_JUNCTION";

export interface EquipmentPaletteItem {
  kind: EquipmentKind;
  tool: EquipmentPlacementTool;
  storageType: "node" | "marker";
  title: string;
  subtitle: string;
}

export const EQUIPMENT_PALETTE_ITEMS: readonly EquipmentPaletteItem[] = [
  {
    kind: "PUMP_ROOM",
    tool: "PLACE_PUMP_ROOM",
    storageType: "node",
    title: "Fire Pump & Jockey Room",
    subtitle: "NFPA 20 main pump, jockey & controllers",
  },
  {
    kind: "CISTERN",
    tool: "PLACE_CISTERN",
    storageType: "node",
    title: "Water Cistern / Tank",
    subtitle: "NFPA 22 dedicated fire reserve tank",
  },
  {
    kind: "FDC_SIAMESE",
    tool: "PLACE_FDC_SIAMESE",
    storageType: "marker",
    title: "2-Way FDC Siamese",
    subtitle: 'Fire Dept. Connection (2 × 2-1/2" × 4")',
  },
  {
    kind: "FCV_ASSEMBLY",
    tool: "PLACE_FCV_ASSEMBLY",
    storageType: "marker",
    title: "Floor Control Valve Assembly",
    subtitle: "OS&Y gate, check valve, flow switch & gauge",
  },
  {
    kind: "STANDPIPE_OUTLET",
    tool: "PLACE_STANDPIPE_OUTLET",
    storageType: "node",
    title: "Standpipe / Fire Hose Cabinet",
    subtitle: "Class III FHC · auto-syncs standpipe spec",
  },
  {
    kind: "TEST_DRAIN",
    tool: "PLACE_TEST_DRAIN",
    storageType: "marker",
    title: "Inspector's Test & Drain",
    subtitle: "Remote orifice with sight glass & drain",
  },
  {
    kind: "JUNCTION",
    tool: "PLACE_JUNCTION",
    storageType: "node",
    title: "Pipe Junction",
    subtitle: "Tee, elbow, or cross connection node",
  },
];

export interface EquipmentPaletteSheetProps {
  isOpen: boolean;
  floorId: string;
  activeTool?: string;
  onClose: () => void;
  onDropEquipment: (kind: EquipmentKind) => void;
  onPickTool: (tool: EquipmentPlacementTool) => void;
  dataTestId?: string;
}

const LIST_STYLE: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
};

const CARD_STYLE: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "8px 8px 8px 10px",
  borderRadius: 12,
  border: "1px solid #cbd5e1",
  backgroundColor: "#ffffff",
};

const ARM_BTN_STYLE: CSSProperties = {
  flex: 1,
  minWidth: 0,
  minHeight: 44,
  padding: 0,
  border: "none",
  backgroundColor: "transparent",
  display: "flex",
  alignItems: "center",
  gap: 10,
  textAlign: "left",
  cursor: "pointer",
};

const DROP_BTN_STYLE: CSSProperties = {
  minHeight: 44,
  padding: "0 10px",
  borderRadius: 10,
  border: "1px solid #0369a1",
  backgroundColor: "#e0f2fe",
  color: "#0c4a6e",
  fontSize: 11.5,
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 4,
  whiteSpace: "nowrap",
  cursor: "pointer",
  flexShrink: 0,
};

/**
 * Slide-up palette listing complete NFPA 170 fire protection components.
 * Supports 1-tap instant drop or arming a tap-on-canvas placement tool.
 */
export function EquipmentPaletteSheet({
  isOpen,
  floorId,
  activeTool,
  onClose,
  onDropEquipment,
  onPickTool,
  dataTestId = "equipment-palette-sheet",
}: EquipmentPaletteSheetProps) {
  const network = useAFSSStore((s) => s.projectInput.network);
  const floors = useAFSSStore((s) => s.projectInput.floors);
  const canvasEquipment = useAFSSStore((s) => s.projectInput.submittalPackage?.canvasEquipment);

  const counts = useMemo(() => {
    const floorCounts: Record<EquipmentKind, number> = {
      PUMP_ROOM: 0,
      CISTERN: 0,
      FDC_SIAMESE: 0,
      FCV_ASSEMBLY: 0,
      STANDPIPE_OUTLET: 0,
      TEST_DRAIN: 0,
      JUNCTION: 0,
    };
    const totalCounts: Record<EquipmentKind, number> = { ...floorCounts };

    const safeFloors = floors ?? [];
    const activeFloor = safeFloors.find((f) => f.id === floorId) ?? safeFloors[0];
    const sortedFloors = [...safeFloors].sort((a, b) => a.slabElevationFt - b.slabElevationFt);
    const lowId = sortedFloors[0]?.id ?? floorId;
    const isLow = !activeFloor || activeFloor.id === lowId;
    const slabZ = activeFloor?.slabElevationFt ?? 0;
    const floorH = activeFloor?.floorToFloorHeightFt ?? 12;

    if (network.kind === "graph") {
      for (const n of network.nodes) {
        if (
          n.kind === "PUMP_ROOM" ||
          n.kind === "CISTERN" ||
          n.kind === "STANDPIPE_OUTLET" ||
          n.kind === "JUNCTION"
        ) {
          totalCounts[n.kind] += 1;
          const onFloor =
            ((n.kind === "PUMP_ROOM" || n.kind === "CISTERN") && isLow && n.zFt <= slabZ + floorH + 1) ||
            (n.zFt >= slabZ - 1 && n.zFt <= slabZ + floorH + 1);
          if (onFloor) {
            floorCounts[n.kind] += 1;
          }
        }
      }
    }

    for (const m of canvasEquipment ?? []) {
      totalCounts[m.kind] += 1;
      if (m.floorId === floorId) {
        floorCounts[m.kind] += 1;
      }
    }

    return { floorCounts, totalCounts };
  }, [network, floors, floorId, canvasEquipment]);

  const isMultiFloor = (floors?.length ?? 0) >= 2;

  return (
    <MobileCadSheet
      isOpen={isOpen}
      title="Fire Protection Equipment"
      subtitle="Drop on floor right away, or tap a card to place precisely"
      onClose={onClose}
      dataTestId={dataTestId}
    >
      <div style={LIST_STYLE}>
        {EQUIPMENT_PALETTE_ITEMS.map((item) => {
          const meta = getNfpa170EquipmentMeta(item.kind);
          const isArmed = activeTool === item.tool;
          const total = counts.totalCounts[item.kind];
          const onFloor = counts.floorCounts[item.kind];

          return (
            <div
              key={item.kind}
              style={{
                ...CARD_STYLE,
                borderColor: isArmed ? "#0284c7" : "#cbd5e1",
                backgroundColor: isArmed ? "#f0f9ff" : "#ffffff",
              }}
            >
              <button
                type="button"
                data-testid={`palette-arm-${item.kind}`}
                aria-label={`Arm tap placement for ${item.title}`}
                aria-pressed={isArmed}
                onClick={() => {
                  onPickTool(item.tool);
                  onClose();
                }}
                style={ARM_BTN_STYLE}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: 10,
                    border: `2px solid ${meta.strokeColor}`,
                    backgroundColor: meta.fillColor,
                    color: meta.textColor,
                    fontSize: meta.code.length > 2 ? 10 : 12,
                    fontWeight: 800,
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                  }}
                >
                  {meta.code}
                </span>

                <span style={{ minWidth: 0, flex: 1, display: "flex", flexDirection: "column", gap: 2 }}>
                  <span
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      minWidth: 0,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: "#0f172a",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {item.title}
                    </span>
                    <span
                      data-testid={`palette-count-${item.kind}`}
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        padding: "1px 6px",
                        borderRadius: 9999,
                        backgroundColor: total > 0 ? "#0f172a" : "#f1f5f9",
                        color: total > 0 ? "#ffffff" : "#64748b",
                        whiteSpace: "nowrap",
                        flexShrink: 0,
                      }}
                    >
                      {isMultiFloor ? `${onFloor}/${total}` : `${total}`}
                    </span>
                  </span>
                  <span
                    style={{
                      fontSize: 11,
                      color: "#475569",
                      lineHeight: 1.25,
                      display: "flex",
                      alignItems: "center",
                      gap: 4,
                    }}
                  >
                    {isArmed ? (
                      <>
                        <Crosshair size={11} aria-hidden="true" style={{ color: "#0284c7", flexShrink: 0 }} />
                        <span style={{ color: "#0369a1", fontWeight: 700 }}>Armed — tap canvas to place</span>
                      </>
                    ) : (
                      item.subtitle
                    )}
                  </span>
                </span>
              </button>

              <button
                type="button"
                data-testid={`palette-add-${item.kind}`}
                aria-label={`Drop ${item.title} on floor`}
                onClick={() => {
                  onDropEquipment(item.kind);
                  onClose();
                }}
                style={DROP_BTN_STYLE}
              >
                <Plus size={14} aria-hidden="true" />
                <span>Drop</span>
              </button>
            </div>
          );
        })}
      </div>
    </MobileCadSheet>
  );
}
