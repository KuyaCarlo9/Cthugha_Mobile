import { ArrowLeft, ArrowRight, FileCheck2, Grid2x2, Layers } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import type { RoomPolygon } from "../../../schema/afss.schema";
import type { FloorPlanStep } from "../../../store/slices/mobileAppSlice";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { FloorSwitcherBar } from "./FloorSwitcherBar";
import { MobileFloorGridCanvas } from "./MobileFloorGridCanvas";
import { RoomFormSheet } from "./RoomFormSheet";
import { RoomListPanel } from "./RoomListPanel";

const STEPS: ReadonlyArray<{ id: FloorPlanStep; label: string }> = [
  { id: "ROOMS", label: "1. Rooms" },
  { id: "SPRINKLERS", label: "2. Sprinklers" },
  { id: "DELIVERABLES", label: "3. Package" },
];

const STEP_BTN_BASE: CSSProperties = {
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
};

const NAV_BTN_BASE: CSSProperties = {
  minHeight: 46,
  padding: "0 16px",
  borderRadius: 12,
  fontSize: 14,
  fontWeight: 700,
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 8,
};

/**
 * Multi-floor Floor Plan Builder workspace with a 3-step mobile stepper:
 * 1. Rooms (Floors, Touch Grid, Room List & Explicit Form Sheet)
 * 2. Sprinklers (placeholder ready for Phase 5)
 * 3. Package (placeholder ready for Phase 6)
 */
export function FloorPlanWorkspace() {
  const floors = useAFSSStore((s) => s.projectInput.floors);
  const activeFloorId = useAFSSStore((s) => s.activeFloorId);
  const floorPlanStep = useAFSSStore((s) => s.floorPlanStep);
  const setFloorPlanStep = useAFSSStore((s) => s.setFloorPlanStep);
  const ensureFloorsInitialized = useAFSSStore((s) => s.ensureFloorsInitialized);

  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [isRoomFormOpen, setIsRoomFormOpen] = useState(false);
  const [editingRoom, setEditingRoom] = useState<RoomPolygon | null>(null);

  useEffect(() => {
    if (!floors || floors.length === 0 || !activeFloorId) {
      ensureFloorsInitialized();
    }
  }, [floors, activeFloorId, ensureFloorsInitialized]);

  const effectiveFloorId = activeFloorId ?? floors?.[0]?.id ?? "floor-1f";

  useEffect(() => {
    void effectiveFloorId;
    setSelectedRoomId(null);
  }, [effectiveFloorId]);

  const handleOpenAddRoom = () => {
    setEditingRoom(null);
    setIsRoomFormOpen(true);
  };

  const handleOpenEditRoom = (room: RoomPolygon) => {
    setEditingRoom(room);
    setIsRoomFormOpen(true);
  };

  const handleCloseRoomForm = () => {
    setIsRoomFormOpen(false);
    setEditingRoom(null);
  };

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
        }}
      >
        {STEPS.map((step) => {
          const isActive = floorPlanStep === step.id;
          return (
            <button
              key={step.id}
              type="button"
              data-testid={`floorplan-step-${step.id.toLowerCase()}`}
              aria-current={isActive ? "step" : undefined}
              onClick={() => setFloorPlanStep(step.id)}
              style={{
                ...STEP_BTN_BASE,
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

      {floorPlanStep === "ROOMS" && (
        <div
          data-testid="floorplan-step-rooms-panel"
          style={{ display: "flex", flexDirection: "column", gap: 12, width: "100%" }}
        >
          <FloorSwitcherBar />

          <MobileFloorGridCanvas
            floorId={effectiveFloorId}
            selectedRoomId={selectedRoomId}
            onSelectRoom={setSelectedRoomId}
          />

          <RoomListPanel
            floorId={effectiveFloorId}
            onAddRoom={handleOpenAddRoom}
            onEditRoom={handleOpenEditRoom}
            selectedRoomId={selectedRoomId}
            onSelectRoom={setSelectedRoomId}
          />

          <div
            style={{
              position: "sticky",
              bottom: 0,
              zIndex: 20,
              padding: "10px 0 calc(8px + env(safe-area-inset-bottom, 0px))",
              background: "linear-gradient(180deg, rgba(241,245,249,0) 0%, #f1f5f9 30%)",
            }}
          >
            <button
              type="button"
              data-testid="next-to-sprinklers-btn"
              onClick={() => setFloorPlanStep("SPRINKLERS")}
              style={{
                ...NAV_BTN_BASE,
                width: "100%",
                minHeight: 48,
                border: "1px solid #0369a1",
                backgroundColor: "#0369a1",
                color: "#ffffff",
                boxShadow: "0 4px 12px rgba(3, 105, 161, 0.25)",
              }}
            >
              <span>Next: Sprinklers</span>
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>

          <RoomFormSheet
            isOpen={isRoomFormOpen}
            floorId={effectiveFloorId}
            editingRoom={editingRoom}
            onClose={handleCloseRoomForm}
          />
        </div>
      )}

      {floorPlanStep === "SPRINKLERS" && (
        <section
          data-testid="step-sprinklers-placeholder"
          aria-label="Sprinklers Layout Step"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            padding: 20,
            textAlign: "center",
            borderRadius: 12,
            border: "1px solid #cbd5e1",
            backgroundColor: "#ffffff",
            boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 48,
              height: 48,
              borderRadius: 12,
              backgroundColor: "#e0f2fe",
              color: "#0369a1",
            }}
          >
            <Grid2x2 size={24} aria-hidden="true" />
          </div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
            Sprinkler &amp; Piping Layout
          </h2>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "#475569" }}>
            Automatic NFPA 13 head placement, branch line routing, and touch editing will appear here in the
            next phase.
          </p>
          <div style={{ display: "flex", width: "100%", gap: 8, marginTop: 4 }}>
            <button
              type="button"
              data-testid="back-to-rooms-btn"
              onClick={() => setFloorPlanStep("ROOMS")}
              style={{
                ...NAV_BTN_BASE,
                flex: 1,
                border: "1px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                color: "#0f172a",
                fontSize: 13,
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Rooms</span>
            </button>
            <button
              type="button"
              data-testid="next-to-deliverables-btn"
              onClick={() => setFloorPlanStep("DELIVERABLES")}
              style={{
                ...NAV_BTN_BASE,
                flex: 1,
                border: "1px solid #0369a1",
                backgroundColor: "#0369a1",
                color: "#ffffff",
                fontSize: 13,
              }}
            >
              <span>Next: Package</span>
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      {floorPlanStep === "DELIVERABLES" && (
        <section
          data-testid="step-deliverables-placeholder"
          aria-label="Deliverables Package Step"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 12,
            padding: 20,
            textAlign: "center",
            borderRadius: 12,
            border: "1px solid #cbd5e1",
            backgroundColor: "#ffffff",
            boxShadow: "0 1px 2px rgba(15, 23, 42, 0.06)",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 48,
              height: 48,
              borderRadius: 12,
              backgroundColor: "#f0fdf4",
              color: "#15803d",
            }}
          >
            <FileCheck2 size={24} aria-hidden="true" />
          </div>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#0f172a" }}>
            Package &amp; Deliverables
          </h2>
          <p style={{ margin: 0, fontSize: 12, lineHeight: 1.5, color: "#475569" }}>
            Blueprint, general notes, detailed BOQ, equipment schedule, material takeoff, and program of works
            will appear here in the next phase.
          </p>
          <div style={{ display: "flex", width: "100%", gap: 8, marginTop: 4 }}>
            <button
              type="button"
              data-testid="back-to-sprinklers-btn"
              onClick={() => setFloorPlanStep("SPRINKLERS")}
              style={{
                ...NAV_BTN_BASE,
                flex: 1,
                border: "1px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                color: "#0f172a",
                fontSize: 13,
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              <span>Back to Sprinklers</span>
            </button>
            <button
              type="button"
              data-testid="back-to-rooms-from-package-btn"
              onClick={() => setFloorPlanStep("ROOMS")}
              style={{
                ...NAV_BTN_BASE,
                flex: 1,
                border: "1px solid #cbd5e1",
                backgroundColor: "#ffffff",
                color: "#334155",
                fontSize: 13,
              }}
            >
              <Layers size={16} aria-hidden="true" />
              <span>Edit Rooms</span>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
