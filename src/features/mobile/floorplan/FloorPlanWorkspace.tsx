import {
  ArrowRight,
  BarChart3,
  Layers,
  List,
  Lock,
  Maximize2,
  Package,
  Plus,
  Route,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  Unlock,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RoomPolygon } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { computePolygonCentroid } from "../../canvas/svgPointerMath";
import { evaluateInstalledSpatialViolations } from "../../canvas/sprinklerCoverage";
import { DeliverablesHub } from "../deliverables/DeliverablesHub";
import {
  type EquipmentKind,
  EquipmentPaletteSheet,
  type EquipmentPlacementTool,
} from "./EquipmentPaletteSheet";
import { FloorSwitcherBar } from "./FloorSwitcherBar";
import { MobileCadSheet } from "./MobileCadSheet";
import { MobileCadSideRail, type MobileCadSideRailItem } from "./MobileCadSideRail";
import { MobileCadTopStrip } from "./MobileCadTopStrip";
import { MobileFloorGridCanvas, type MobileFloorGridCanvasHandle } from "./MobileFloorGridCanvas";
import {
  MobileSprinklerCanvas,
  type MobileSprinklerCanvasHandle,
  type SprinklerCanvasTool,
} from "./MobileSprinklerCanvas";
import { RoomFormSheet } from "./RoomFormSheet";
import { RoomListPanel } from "./RoomListPanel";
import { SprinklerLayersSheet } from "./SprinklerLayersSheet";
import { type SprinklerLayoutMode, SprinklerModeSelector } from "./SprinklerModeSelector";
import { TraceFloorBar } from "./TraceFloorBar";
import { ZoneComparisonDrawer } from "./ZoneComparisonDrawer";

/**
 * Multi-floor Floor Plan Builder workspace with Option 2 Full-Screen Mobile CAD Layout:
 * 1. Rooms (Full-screen touch canvas, floating right side rail & slide-up sheets)
 * 2. Sprinklers (Full-screen touch CAD canvas, NFPA 170 equipment palette, layers & zones)
 * 3. Package (7-part BFP/NFPA Deliverables Hub & Editable Previews)
 */
export function FloorPlanWorkspace() {
  const floors = useAFSSStore((s) => s.projectInput.floors);
  const projectInput = useAFSSStore((s) => s.projectInput);
  const network = useAFSSStore((s) => s.projectInput.network);
  const activeFloorId = useAFSSStore((s) => s.activeFloorId);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const floorPlanStep = useAFSSStore((s) => s.floorPlanStep);
  const traceFloorEnabled = useAFSSStore((s) => s.traceFloorEnabled);
  const traceFloorId = useAFSSStore((s) => s.traceFloorId);
  const canvasLayoutLocked = useAFSSStore((s) => s.canvasLayoutLocked);
  const graphUndoStack = useAFSSStore((s) => s.graphUndoStack);
  const headCadMetaById = useAFSSStore((s) => s.headCadMetaById);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const setFloorPlanStep = useAFSSStore((s) => s.setFloorPlanStep);
  const ensureFloorsInitialized = useAFSSStore((s) => s.ensureFloorsInitialized);
  const toggleCanvasLayoutLocked = useAFSSStore((s) => s.toggleCanvasLayoutLocked);
  const undoCanvasGraphChange = useAFSSStore((s) => s.undoCanvasGraphChange);
  const addCanvasNode = useAFSSStore((s) => s.addCanvasNode);
  const addCanvasEquipmentMarker = useAFSSStore((s) => s.addCanvasEquipmentMarker);
  const setSelectedCanvasNodeId = useAFSSStore((s) => s.setSelectedCanvasNodeId);
  const setSelectedCanvasEdgeId = useAFSSStore((s) => s.setSelectedCanvasEdgeId);
  const recordManualSprinklerEdit = useAFSSStore((s) => s.recordManualSprinklerEdit);
  const showToast = useAFSSStore((s) => s.showToast);

  const gridCanvasRef = useRef<MobileFloorGridCanvasHandle | null>(null);
  const sprinklerCanvasRef = useRef<MobileSprinklerCanvasHandle | null>(null);

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [isRoomFormOpen, setIsRoomFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomPolygon | null>(null);
  const [sprinklerMode, setSprinklerMode] = useState<SprinklerLayoutMode>("AUTO");
  const [sprinklerTool, setSprinklerTool] = useState<SprinklerCanvasTool>("SELECT");
  const [selectedMarkerId, setSelectedMarkerId] = useState<string | null>(null);
  const [showFittings, setShowFittings] = useState(true);

  const [isFloorManagerOpen, setIsFloorManagerOpen] = useState(false);
  const [isRoomsListOpen, setIsRoomsListOpen] = useState(false);
  const [isTraceSheetOpen, setIsTraceSheetOpen] = useState(false);
  const [isAutoModeSheetOpen, setIsAutoModeSheetOpen] = useState(false);
  const [isEquipmentPaletteOpen, setIsEquipmentPaletteOpen] = useState(false);
  const [isLayersSheetOpen, setIsLayersSheetOpen] = useState(false);
  const [isZonesSheetOpen, setIsZonesSheetOpen] = useState(false);

  useEffect(() => {
    if (!floors || floors.length === 0 || !activeFloorId) {
      ensureFloorsInitialized();
    }
  }, [floors, activeFloorId, ensureFloorsInitialized]);

  const effectiveFloors = useMemo(() => floors ?? [], [floors]);
  const effectiveFloorId = activeFloorId ?? effectiveFloors[0]?.id ?? "floor-1f";
  const firstFloorId = effectiveFloors[0]?.id ?? "floor-1f";
  const activeFloor = effectiveFloors.find((f) => f.id === effectiveFloorId) ?? effectiveFloors[0];
  const sortedFloors = useMemo(
    () => [...effectiveFloors].sort((a, b) => a.slabElevationFt - b.slabElevationFt),
    [effectiveFloors],
  );
  const lowFloorId = sortedFloors[0]?.id ?? effectiveFloorId;
  const isLowFloor = !activeFloor || activeFloor.id === lowFloorId;
  const activeSlabZ = activeFloor?.slabElevationFt ?? 0;
  const activeFloorH = activeFloor?.floorToFloorHeightFt ?? 12;

  const roomsOnFloor = useMemo(() => {
    if (network.kind !== "graph") return [];
    return (network.boundaries ?? []).filter(
      (r) => r.floorId === effectiveFloorId || (!r.floorId && effectiveFloorId === firstFloorId),
    );
  }, [network, effectiveFloorId, firstFloorId]);

  const sprinklerSummary = useMemo(() => {
    if (network.kind !== "graph") return { heads: 0, flags: 0 };
    const nodes = network.nodes.filter(
      (n) =>
        ((n.kind === "RISER_BASE" || n.kind === "SUPPLY") && isLowFloor) ||
        (n.zFt >= activeSlabZ - 1 && n.zFt <= activeSlabZ + activeFloorH + 40),
    );
    const map = new Map(nodes.map((n) => [n.id, n]));
    const rIds = new Set(roomsOnFloor.map((r) => r.id));
    const single = effectiveFloors.length <= 1;
    const fb = lastResult.payload?.spatialViolations ?? [];
    let flags = 0;
    for (const v of evaluateInstalledSpatialViolations(projectInput, headCadMetaById, fb)) {
      const toks = v.elementId.split(/(?:<->|->|--|[\s,/|:]+)/).filter(Boolean);
      const hit =
        single ||
        map.has(v.elementId) ||
        rIds.has(v.elementId) ||
        toks.some((t) => map.has(t) || rIds.has(t));
      if (hit) flags++;
    }
    return {
      heads: nodes.filter((n) => n.kind === "SPRINKLER").length,
      flags,
    };
  }, [
    network,
    isLowFloor,
    activeSlabZ,
    activeFloorH,
    roomsOnFloor,
    effectiveFloors.length,
    projectInput,
    headCadMetaById,
    lastResult,
  ]);

  useEffect(() => {
    void effectiveFloorId;
    setSelectedRoomId(null);
    setSelectedMarkerId(null);
    setSprinklerTool("SELECT");
  }, [effectiveFloorId]);

  const handleOpenAddRoom = () => {
    setIsRoomsListOpen(false);
    setEditingRoom(null);
    setIsRoomFormOpen(true);
  };

  const handleOpenEditRoom = (room: RoomPolygon) => {
    setIsRoomsListOpen(false);
    setEditingRoom(room);
    setIsRoomFormOpen(true);
  };

  const handleCloseRoomForm = () => {
    setIsRoomFormOpen(false);
    setEditingRoom(null);
  };

  const handleDropEquipment = (kind: EquipmentKind) => {
    let baseX = 8;
    let baseY = 6;
    if (network.kind === "graph") {
      const riser =
        network.nodes.find(
          (n) => n.kind === "RISER_TOP" && Math.abs(n.zFt - activeSlabZ) <= activeFloorH + 2,
        ) ??
        network.nodes.find((n) => n.kind === "RISER_BASE") ??
        network.nodes.find((n) => n.kind === "SUPPLY");
      if (riser) {
        baseX = riser.xFt + 4;
        baseY = riser.yFt + 4;
      } else if (roomsOnFloor.length > 0 && roomsOnFloor[0].verticesFt.length > 0) {
        const c = computePolygonCentroid(roomsOnFloor[0].verticesFt);
        baseX = c.xFt;
        baseY = c.yFt;
      }
    }

    const jitter = ((graphUndoStack.length + (network.kind === "graph" ? network.nodes.length : 0)) % 5) * 2;
    const xFt = Math.round((baseX + jitter) * 10) / 10;
    const yFt = Math.round((baseY + (jitter > 4 ? 2 : 0)) * 10) / 10;

    if (kind === "FDC_SIAMESE" || kind === "FCV_ASSEMBLY" || kind === "TEST_DRAIN") {
      const label = kind === "FDC_SIAMESE" ? "FDC" : kind === "FCV_ASSEMBLY" ? "FCV" : "ITV";
      const id = addCanvasEquipmentMarker({
        kind,
        floorId: effectiveFloorId,
        xFt,
        yFt,
        label,
      });
      setSelectedCanvasNodeId(null);
      setSelectedCanvasEdgeId(null);
      setSelectedMarkerId(id);
      recordManualSprinklerEdit();
      setSprinklerTool("SELECT");
      showToast({ message: `Placed ${label} on floor — drag to adjust`, tone: "success" });
      return;
    }

    const label =
      kind === "PUMP_ROOM"
        ? "Pump Rm"
        : kind === "CISTERN"
          ? "Cistern"
          : kind === "STANDPIPE_OUTLET"
            ? "FHC"
            : "Junction";
    const zFt = kind === "PUMP_ROOM" || kind === "CISTERN" ? activeSlabZ : activeSlabZ + activeFloorH;
    const id = addCanvasNode({
      kind,
      label,
      xFt,
      yFt,
      zFt,
    });
    if (id) {
      setSelectedMarkerId(null);
      setSelectedCanvasEdgeId(null);
      setSelectedCanvasNodeId(id);
    }
    recordManualSprinklerEdit();
    setSprinklerTool("SELECT");
    showToast({ message: `Placed ${label} on floor — drag to adjust`, tone: "success" });
  };

  const handlePickEquipmentTool = (tool: EquipmentPlacementTool) => {
    setSprinklerMode("MANUAL");
    setSprinklerTool(tool);
  };

  if (floorPlanStep === "ROOMS") {
    const railItems: MobileCadSideRailItem[] = [
      {
        id: "add-room",
        testId: "rail-add-room-btn",
        label: "Add",
        ariaLabel: "Add room",
        primary: true,
        icon: <Plus size={18} />,
        onClick: handleOpenAddRoom,
      },
      {
        id: "rooms-list",
        testId: "rail-rooms-list-btn",
        label: "List",
        ariaLabel: `Open rooms list (${roomsOnFloor.length})`,
        icon: <List size={18} />,
        badge: roomsOnFloor.length > 0 ? roomsOnFloor.length : undefined,
        onClick: () => setIsRoomsListOpen(true),
      },
      ...(effectiveFloors.length >= 2
        ? [
            {
              id: "trace",
              testId: "rail-trace-btn",
              label: "Trace",
              ariaLabel: traceFloorEnabled
                ? "Trace floor active. Open trace controls"
                : "Open trace floor controls",
              active: traceFloorEnabled,
              activeTone: "indigo" as const,
              icon: <Layers size={18} />,
              onClick: () => setIsTraceSheetOpen(true),
            },
          ]
        : []),
      {
        id: "undo",
        testId: "rail-undo-btn",
        label: "Undo",
        ariaLabel: "Undo last change",
        disabled: graphUndoStack.length === 0,
        icon: <Undo2 size={18} />,
        onClick: () => {
          undoCanvasGraphChange();
        },
      },
      {
        id: "lock",
        testId: "rail-lock-btn",
        label: canvasLayoutLocked ? "Unlock" : "Lock",
        ariaLabel: canvasLayoutLocked ? "Unlock room positions" : "Lock room positions to pan freely",
        active: canvasLayoutLocked,
        activeTone: "amber",
        icon: canvasLayoutLocked ? <Lock size={18} /> : <Unlock size={18} />,
        onClick: toggleCanvasLayoutLocked,
      },
      {
        id: "fit",
        testId: "rail-fit-btn",
        label: "Fit",
        ariaLabel: "Fit canvas to rooms",
        icon: <Maximize2 size={18} />,
        onClick: () => gridCanvasRef.current?.fit(),
      },
      {
        id: "next",
        testId: "next-to-sprinklers-btn",
        label: "Next",
        ariaLabel: "Next: Sprinklers",
        icon: <ArrowRight size={18} />,
        onClick: () => setFloorPlanStep("SPRINKLERS"),
      },
    ];

    return (
      <div
        data-testid="floor-plan-workspace"
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          flex: 1,
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        <div
          data-testid="floorplan-step-rooms-panel"
          style={{
            display: "flex",
            flexDirection: "column",
            width: "100%",
            height: "100%",
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          <MobileCadTopStrip
            activeStep={floorPlanStep}
            onSelectStep={setFloorPlanStep}
            floors={effectiveFloors}
            activeFloorId={effectiveFloorId}
            displayUnitSystem={displayUnitSystem}
            traceFloorEnabled={traceFloorEnabled}
            traceFloorId={traceFloorId}
            onOpenFloorManager={() => setIsFloorManagerOpen(true)}
            onOpenTraceSheet={() => setIsTraceSheetOpen(true)}
            summaryText={`${roomsOnFloor.length} ${roomsOnFloor.length === 1 ? "room" : "rooms"}`}
            summaryTestId="cad-rooms-count-chip"
            summaryTone={roomsOnFloor.length > 0 ? "info" : "default"}
          />

          <div
            style={{
              flex: 1,
              minHeight: 0,
              position: "relative",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <MobileFloorGridCanvas
              ref={gridCanvasRef}
              floorId={effectiveFloorId}
              selectedRoomId={selectedRoomId}
              onSelectRoom={setSelectedRoomId}
              onAddRoom={handleOpenAddRoom}
              onEditRoom={handleOpenEditRoom}
              showInlineTraceBar={false}
            />

            <MobileCadSideRail
              items={railItems}
              ariaLabel="Floor plan room tools"
              dataTestId="rooms-side-rail"
            />
          </div>

          <MobileCadSheet
            isOpen={isFloorManagerOpen}
            title="Floor Manager"
            subtitle="Switch, add, copy, edit, or delete building levels"
            onClose={() => setIsFloorManagerOpen(false)}
            dataTestId="floor-manager-sheet"
          >
            <FloorSwitcherBar />
          </MobileCadSheet>

          <MobileCadSheet
            isOpen={isRoomsListOpen}
            title="Rooms"
            subtitle={`${roomsOnFloor.length} ${roomsOnFloor.length === 1 ? "room" : "rooms"} on this floor`}
            onClose={() => setIsRoomsListOpen(false)}
            dataTestId="rooms-list-sheet"
          >
            <RoomListPanel
              floorId={effectiveFloorId}
              onAddRoom={handleOpenAddRoom}
              onEditRoom={handleOpenEditRoom}
              selectedRoomId={selectedRoomId}
              onSelectRoom={(id) => {
                setSelectedRoomId(id);
              }}
            />
          </MobileCadSheet>

          <MobileCadSheet
            isOpen={isTraceSheetOpen}
            title="Trace Floor"
            subtitle="Overlay another floor as a faint guide with magnetic snap"
            onClose={() => setIsTraceSheetOpen(false)}
            dataTestId="trace-floor-sheet"
          >
            <TraceFloorBar activeFloorId={effectiveFloorId} showSnapToggle />
          </MobileCadSheet>

          <RoomFormSheet
            isOpen={isRoomFormOpen}
            floorId={effectiveFloorId}
            editingRoom={editingRoom}
            onClose={handleCloseRoomForm}
          />
        </div>
      </div>
    );
  }

  if (floorPlanStep === "SPRINKLERS") {
    const isPlaceHeadArmed = sprinklerTool === "PLACE_HEAD";
    const isDrawPipeArmed = sprinklerTool === "DRAW_PIPE";
    const isEquipToolArmed = sprinklerTool.startsWith("PLACE_") && sprinklerTool !== "PLACE_HEAD";

    const sprinklerRailItems: MobileCadSideRailItem[] = [
      {
        id: "auto",
        testId: "rail-auto-btn",
        label: "Auto",
        ariaLabel: "Open Auto Layout and placement mode",
        primary: true,
        icon: <Sparkles size={18} />,
        onClick: () => setIsAutoModeSheetOpen(true),
      },
      {
        id: "place-head",
        testId: "tool-place-head-btn",
        label: "+Head",
        ariaLabel: isPlaceHeadArmed ? "Stop placing sprinkler heads" : "Place sprinkler head on canvas",
        active: isPlaceHeadArmed,
        activeTone: "info",
        icon: <Plus size={18} />,
        onClick: () => {
          if (isPlaceHeadArmed) {
            setSprinklerTool("SELECT");
          } else {
            setSprinklerMode("MANUAL");
            setSprinklerTool("PLACE_HEAD");
          }
        },
      },
      {
        id: "equipment",
        testId: "rail-equipment-btn",
        label: "Eq",
        ariaLabel: "Open fire protection equipment palette",
        active: isEquipToolArmed,
        activeTone: "info",
        icon: <Package size={18} />,
        onClick: () => setIsEquipmentPaletteOpen(true),
      },
      {
        id: "draw-pipe",
        testId: "tool-draw-pipe-btn",
        label: "Pipe",
        ariaLabel: isDrawPipeArmed ? "Stop drawing pipes" : "Draw pipe between nodes",
        active: isDrawPipeArmed,
        activeTone: "info",
        icon: <Route size={18} />,
        onClick: () => {
          if (isDrawPipeArmed) {
            setSprinklerTool("SELECT");
          } else {
            setSprinklerMode("MANUAL");
            setSprinklerTool("DRAW_PIPE");
          }
        },
      },
      {
        id: "layers",
        testId: "rail-layers-btn",
        label: "Layers",
        ariaLabel: "Open canvas layers and trace options",
        icon: <SlidersHorizontal size={18} />,
        onClick: () => setIsLayersSheetOpen(true),
      },
      {
        id: "zones",
        testId: "rail-zones-btn",
        label: "Zones",
        ariaLabel: "Open zone comparison drawer",
        icon: <BarChart3 size={18} />,
        onClick: () => setIsZonesSheetOpen(true),
      },
      {
        id: "undo",
        testId: "rail-undo-btn",
        label: "Undo",
        ariaLabel: "Undo last change",
        disabled: graphUndoStack.length === 0,
        icon: <Undo2 size={18} />,
        onClick: () => {
          undoCanvasGraphChange();
        },
      },
      {
        id: "lock",
        testId: "rail-lock-btn",
        label: canvasLayoutLocked ? "Unlock" : "Lock",
        ariaLabel: canvasLayoutLocked ? "Unlock layout elements" : "Lock layout elements to pan freely",
        active: canvasLayoutLocked,
        activeTone: "amber",
        icon: canvasLayoutLocked ? <Lock size={18} /> : <Unlock size={18} />,
        onClick: toggleCanvasLayoutLocked,
      },
      {
        id: "fit",
        testId: "rail-fit-btn",
        label: "Fit",
        ariaLabel: "Fit canvas to sprinkler layout",
        icon: <Maximize2 size={18} />,
        onClick: () => sprinklerCanvasRef.current?.fit(),
      },
      {
        id: "next",
        testId: "next-to-deliverables-btn",
        label: "Next",
        ariaLabel: "Next: Package",
        icon: <ArrowRight size={18} />,
        onClick: () => setFloorPlanStep("DELIVERABLES"),
      },
    ];

    const summaryText =
      sprinklerSummary.flags > 0
        ? `${sprinklerSummary.heads} hd · ${sprinklerSummary.flags} flg`
        : `${sprinklerSummary.heads} ${sprinklerSummary.heads === 1 ? "head" : "heads"}`;

    return (
      <div
        data-testid="floor-plan-workspace"
        style={{
          display: "flex",
          flexDirection: "column",
          width: "100%",
          height: "100%",
          flex: 1,
          minHeight: 0,
          overflow: "hidden",
        }}
      >
        <section
          data-testid="floorplan-step-sprinklers-panel"
          aria-label="Sprinklers Layout Step"
          style={{
            display: "flex",
            flexDirection: "column",
            width: "100%",
            height: "100%",
            flex: 1,
            minHeight: 0,
            overflow: "hidden",
          }}
        >
          <MobileCadTopStrip
            activeStep={floorPlanStep}
            onSelectStep={setFloorPlanStep}
            floors={effectiveFloors}
            activeFloorId={effectiveFloorId}
            displayUnitSystem={displayUnitSystem}
            traceFloorEnabled={traceFloorEnabled}
            traceFloorId={traceFloorId}
            onOpenFloorManager={() => setIsFloorManagerOpen(true)}
            onOpenTraceSheet={() => setIsTraceSheetOpen(true)}
            summaryText={summaryText}
            summaryTestId="cad-sprinklers-count-chip"
            summaryTone={sprinklerSummary.flags > 0 ? "warn" : sprinklerSummary.heads > 0 ? "ok" : "default"}
          />

          <div
            style={{
              flex: 1,
              minHeight: 0,
              position: "relative",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <MobileSprinklerCanvas
              ref={sprinklerCanvasRef}
              floorId={effectiveFloorId}
              mode={sprinklerMode}
              activeTool={sprinklerTool}
              onToolChange={setSprinklerTool}
              showFittings={showFittings}
              selectedMarkerId={selectedMarkerId}
              onSelectMarker={setSelectedMarkerId}
            />

            <MobileCadSideRail
              items={sprinklerRailItems}
              ariaLabel="Sprinkler CAD tools"
              dataTestId="sprinklers-side-rail"
            />
          </div>

          <MobileCadSheet
            isOpen={isFloorManagerOpen}
            title="Floor Manager"
            subtitle="Switch, add, copy, edit, or delete building levels"
            onClose={() => setIsFloorManagerOpen(false)}
            dataTestId="floor-manager-sheet"
          >
            <FloorSwitcherBar />
          </MobileCadSheet>

          <MobileCadSheet
            isOpen={isAutoModeSheetOpen}
            title="Auto & Placement Mode"
            subtitle="Generate complete fire protection layout or edit manually"
            onClose={() => setIsAutoModeSheetOpen(false)}
            dataTestId="sprinkler-mode-sheet"
          >
            <SprinklerModeSelector
              mode={sprinklerMode}
              onModeChange={setSprinklerMode}
              activeFloorId={effectiveFloorId}
              onAfterApplyAutoLayout={() => setIsAutoModeSheetOpen(false)}
            />
          </MobileCadSheet>

          <EquipmentPaletteSheet
            isOpen={isEquipmentPaletteOpen}
            floorId={effectiveFloorId}
            activeTool={sprinklerTool}
            onClose={() => setIsEquipmentPaletteOpen(false)}
            onDropEquipment={handleDropEquipment}
            onPickTool={handlePickEquipmentTool}
            dataTestId="equipment-palette-sheet"
          />

          <MobileCadSheet
            isOpen={isLayersSheetOpen}
            title="Layers & Trace"
            subtitle="Toggle live CAD overlays and floor reference guides"
            onClose={() => setIsLayersSheetOpen(false)}
            dataTestId="sprinkler-layers-sheet"
          >
            <SprinklerLayersSheet
              floorId={effectiveFloorId}
              showFittings={showFittings}
              onToggleFittings={() => setShowFittings((prev) => !prev)}
            />
          </MobileCadSheet>

          <MobileCadSheet
            isOpen={isZonesSheetOpen}
            title="Zone Comparison"
            subtitle="Multi-floor hydraulic demand proof & governing override"
            onClose={() => setIsZonesSheetOpen(false)}
            dataTestId="zone-comparison-sheet"
          >
            <ZoneComparisonDrawer />
          </MobileCadSheet>

          <MobileCadSheet
            isOpen={isTraceSheetOpen}
            title="Trace Floor"
            subtitle="Overlay another floor's rooms and mains as a faint guide"
            onClose={() => setIsTraceSheetOpen(false)}
            dataTestId="trace-floor-sheet"
          >
            <TraceFloorBar activeFloorId={effectiveFloorId} showSnapToggle={false} />
          </MobileCadSheet>
        </section>
      </div>
    );
  }

  return (
    <div
      data-testid="floor-plan-workspace"
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 12,
        width: "100%",
        maxWidth: 430,
        margin: "0 auto",
      }}
    >
      <nav
        data-testid="floorplan-stepper"
        aria-label="Floor plan steps"
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
          gap: 6,
          padding: 4,
          borderRadius: 12,
          backgroundColor: "#e2e8f0",
          border: "1px solid #cbd5e1",
          flexShrink: 0,
        }}
      >
        {(
          [
            { id: "ROOMS", label: "1. Rooms" },
            { id: "SPRINKLERS", label: "2. Sprinklers" },
            { id: "DELIVERABLES", label: "3. Package" },
          ] as const
        ).map((step) => {
          const isActive = floorPlanStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              data-testid={`floorplan-step-${step.id.toLowerCase()}`}
              aria-current={isActive ? "step" : undefined}
              onClick={() => setFloorPlanStep(step.id)}
              style={{
                minHeight: 44,
                padding: "6px 8px",
                borderRadius: 10,
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                whiteSpace: "nowrap",
                border: isActive ? "1px solid #0369a1" : "1px solid transparent",
                backgroundColor: isActive ? "#0369a1" : "transparent",
                color: isActive ? "#ffffff" : "#334155",
                boxShadow: isActive ? "0 1px 2px rgba(15, 23, 42, 0.14)" : "none",
              }}
            >
              {step.label}
            </button>
          );
        })}
      </nav>

      {floorPlanStep === "DELIVERABLES" && <DeliverablesHub />}
    </div>
  );
}
