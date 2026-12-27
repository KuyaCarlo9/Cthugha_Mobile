// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { evaluateMultiFloorEnvelope } from "../../src/engine/index";
import { EquipmentScheduleTab } from "../../src/features/mobile/deliverables/EquipmentScheduleTab";
import { ZoneComparisonDrawer } from "../../src/features/mobile/floorplan/ZoneComparisonDrawer";
import {
  formatEnumLabel,
  formatEquipmentTextForUnits,
  formatGoverningZoneSummary,
  formatHydraulicStepNodes,
  pluralize,
} from "../../src/features/mobile/mobileDisplayFormatters";
import { SprinklerRecommenderCard } from "../../src/features/outputs/SprinklerRecommenderCard";
import type { GraphNode, HydraulicStepRow } from "../../src/schema/afss.schema";
import type {
  EquipmentScheduleRow,
  FloorLevelSpec,
  ZoneComparisonRow,
} from "../../src/schema/v5Submittal.schema";
import { useAFSSStore } from "../../src/store/useAFSSStore";

const SAMPLE_FLOORS: FloorLevelSpec[] = [
  {
    id: "floor-my5abc-1",
    name: "Ground Floor",
    kind: "MAIN",
    slabElevationFt: 0,
    floorToFloorHeightFt: 12,
    sortOrder: 0,
  },
  {
    id: "floor-my5abc-2",
    name: "Second Floor",
    kind: "MAIN",
    slabElevationFt: 12,
    floorToFloorHeightFt: 12,
    sortOrder: 1,
  },
];

const SAMPLE_OH2_ROW: ZoneComparisonRow = {
  zoneKey: "floor-my5abc-2::OH2",
  floorId: "floor-my5abc-2",
  floorName: "Second Floor",
  hazardClass: "OH2",
  roomIds: ["room-1"],
  roomNames: ["Mechanical Bay"],
  maxSprinklerElevFt: 22.5,
  roomCount: 1,
  headCountEstimate: 12,
  designDensityGpmPerFt2: 0.2,
  designAreaFt2: 1500,
  requiredFlowGpm: 300,
  requiredPressurePsi: 112.5,
  demandIndex: 33750,
  isGoverning: true,
  citation: "NFPA 13 Fig. 19.2.3.1.1",
};

const SAMPLE_LH_ROW: ZoneComparisonRow = {
  zoneKey: "floor-my5abc-1::LH",
  floorId: "floor-my5abc-1",
  floorName: "Ground Floor",
  hazardClass: "LH",
  roomIds: ["room-2"],
  roomNames: ["Lobby"],
  maxSprinklerElevFt: 10,
  roomCount: 1,
  headCountEstimate: 6,
  designDensityGpmPerFt2: 0.1,
  designAreaFt2: 1500,
  requiredFlowGpm: 150,
  requiredPressurePsi: 65,
  demandIndex: 9750,
  isGoverning: false,
  citation: "NFPA 13 Fig. 19.2.3.1.1",
};

const BASE_STEP: HydraulicStepRow = {
  stepIndex: 1,
  edgeId: "edge-1",
  group: "BRANCH",
  fromNodeId: "floor_my5abc_1_room_my5xyz_9_H1",
  toNodeId: "floor_my5abc_1_room_my5xyz_9_J1",
  elevFromFt: 10,
  elevToFt: 10,
  headOrBranchKFactor: 5.6,
  flowAddedGpm: 15,
  cumulativeFlowGpm: 15,
  nominalIn: "1",
  actualIdIn: 1.049,
  cFactor: 120,
  straightLengthFt: 12,
  fittingEquivLengthFt: 2,
  fittingLengthSource: "EXACT_TABLE",
  totalLengthFt: 14,
  frictionLossPerFtPsi: 0.1,
  segmentFrictionLossPsi: 1.4,
  elevationLossPsi: 0,
  velocityFtPerSec: 5.6,
  velocityPressurePsi: 0.2,
  velocityStatus: "OK",
  upstreamTotalPressurePsi: 12,
  upstreamNormalPressurePsi: 11.8,
  downstreamTotalPressurePsi: 13.4,
};

describe("v5.0.1 display formatters & UX polish (V501-P2-F)", () => {
  beforeEach(() => {
    window.localStorage?.clear();
    const store = useAFSSStore.getState();
    store.resetAllToDefaults();
    store.setDisplayUnitSystem("US");
    store.setAppMode("HOME");
    store.dismissToast();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  describe("pluralize", () => {
    it("formats singular and plural counts cleanly", () => {
      expect(pluralize(1, "zone")).toBe("1 zone");
      expect(pluralize(2, "zone")).toBe("2 zones");
      expect(pluralize(1, "hanger")).toBe("1 hanger");
      expect(pluralize(3, "hanger")).toBe("3 hangers");
      expect(pluralize(1, "pc")).toBe("1 pc");
      expect(pluralize(4, "pc")).toBe("4 pcs");
    });
  });

  describe("formatEnumLabel", () => {
    it("maps known sprinkler enums to human-readable labels", () => {
      expect(formatEnumLabel("STANDARD_SPRAY")).toBe("Standard Spray");
      expect(formatEnumLabel("ORDINARY")).toBe("Ordinary");
      expect(formatEnumLabel("PENDENT")).toBe("Pendent");
    });
  });

  describe("formatGoverningZoneSummary", () => {
    it("formats SI and US units and appends manual override notice when pinned lower than worst-case", () => {
      const siSummary = formatGoverningZoneSummary(SAMPLE_OH2_ROW, "SI");
      expect(siSummary).toContain("L/min");
      expect(siSummary).toContain("bar");
      expect(siSummary).toMatch(/\bm\b/);
      expect(siSummary).not.toMatch(/gpm|psi|\bft\b/i);

      const usSummary = formatGoverningZoneSummary(SAMPLE_OH2_ROW, "US");
      expect(usSummary).toMatch(/\bgpm\b/i);
      expect(usSummary).toMatch(/\bpsi\b/i);
      expect(usSummary).toMatch(/\bft\b/i);
      expect(usSummary).not.toContain("L/min");
      expect(usSummary).not.toContain("bar");

      const pinnedLowerSummary = formatGoverningZoneSummary(SAMPLE_LH_ROW, "SI", {
        isPinned: true,
        isLowerThanWorstCase: true,
        autoWorstCaseRow: SAMPLE_OH2_ROW,
      });
      expect(pinnedLowerSummary).toMatch(/manually pinned/i);
      expect(pinnedLowerSummary).toContain("lower demand than Second Floor · OH2");
      expect(pinnedLowerSummary).toContain("L/min");
      expect(pinnedLowerSummary).toContain("bar");
    });
  });

  describe("formatEquipmentTextForUnits", () => {
    it("replaces internal floor IDs, upgrades m3 to m³, and converts US tokens to SI", () => {
      const raw =
        "Tank serving floor-my5abc-1 (120 m3) rated 500 GPM at 120 psi, 20 ft static lift, 300 lb weight";

      const siText = formatEquipmentTextForUnits(raw, "SI", SAMPLE_FLOORS);
      expect(siText).toContain("Ground Floor");
      expect(siText).not.toContain("floor-my5abc-1");
      expect(siText).toContain("m³");
      expect(siText).not.toMatch(/\bm3\b/);
      expect(siText).toContain("L/min");
      expect(siText).toContain("bar");
      expect(siText).toMatch(/\d+\.\d{2}\s*m\b/);
      expect(siText).toContain("kg");
      expect(siText).not.toMatch(/\bGPM\b|\bpsi\b|\bft\b|\blb\b/i);

      const usText = formatEquipmentTextForUnits(raw, "US", SAMPLE_FLOORS);
      expect(usText).toContain("Ground Floor");
      expect(usText).not.toContain("floor-my5abc-1");
      expect(usText).toContain("m³");
      expect(usText).toContain("500 GPM");
      expect(usText).toContain("120 psi");
      expect(usText).toContain("20 ft");
      expect(usText).toContain("300 lb");
    });
  });

  describe("formatHydraulicStepNodes", () => {
    it("strips raw floor_my5..._room_my5... prefixes cleanly", () => {
      const formatted = formatHydraulicStepNodes(BASE_STEP, undefined, SAMPLE_FLOORS);
      expect(formatted).toBe("H1 → J1");
      expect(formatted).not.toMatch(/floor_my5/i);
      expect(formatted).not.toMatch(/room_my5/i);

      const nodes: GraphNode[] = [
        {
          id: "floor_my5abc_1_room_my5xyz_9_cross_jct",
          kind: "JUNCTION",
          label: "floor_my5abc_1_room_my5xyz_9_cross_jct",
          xFt: 0,
          yFt: 0,
          zFt: 10,
        },
        {
          id: "floor_my5abc_2_riser_top",
          kind: "RISER_TOP",
          xFt: 0,
          yFt: 0,
          zFt: 14,
        },
      ];
      const formattedWithNodes = formatHydraulicStepNodes(
        {
          ...BASE_STEP,
          fromNodeId: nodes[0].id,
          toNodeId: nodes[1].id,
          elevToFt: 14,
        },
        nodes,
        SAMPLE_FLOORS,
      );
      expect(formattedWithNodes).toBe("Cross Jct → Riser Top (Second Floor)");
      expect(formattedWithNodes).not.toMatch(/floor_my5/i);
    });
  });

  describe("ZoneComparisonDrawer", () => {
    it("renders pin selector, warns when pinning a lower-demand zone, and resets to auto worst-case", () => {
      const store = useAFSSStore.getState();
      store.setAppMode("FLOOR_PLAN");
      store.addRoomWithDetails({
        label: "Office Lobby",
        hazardClass: "LH",
        originXFt: 0,
        originYFt: 0,
        widthFt: 28,
        heightFt: 22,
      });
      store.addRoomWithDetails({
        label: "Workshop Bay",
        hazardClass: "OH2",
        originXFt: 36,
        originYFt: 0,
        widthFt: 40,
        heightFt: 28,
      });
      store.applyMultiFloorAutoLayout();

      const envelope = evaluateMultiFloorEnvelope(useAFSSStore.getState().projectInput);
      const lhZone = envelope.zoneComparisons.find((row) => row.hazardClass === "LH");
      const oh2Zone = envelope.zoneComparisons.find((row) => row.hazardClass === "OH2");
      expect(lhZone).toBeDefined();
      expect(oh2Zone).toBeDefined();

      render(React.createElement(ZoneComparisonDrawer));

      const pinSelect = screen.getByTestId("governing-zone-pin-select") as HTMLSelectElement;
      expect(pinSelect).toBeInTheDocument();
      expect(pinSelect.value).toBe("");
      expect(screen.queryByTestId("lower-demand-pin-warning")).not.toBeInTheDocument();
      expect(screen.queryByTestId("reset-governing-pin-btn")).not.toBeInTheDocument();

      fireEvent.change(pinSelect, { target: { value: lhZone!.zoneKey } });

      expect(screen.getByTestId("lower-demand-pin-warning")).toBeInTheDocument();
      expect(screen.getByTestId("lower-demand-pin-warning")).toHaveTextContent(
        new RegExp(`${oh2Zone!.floorName}.*OH2`),
      );
      expect(screen.getByText("Manual Override")).toBeInTheDocument();

      const resetBtn = screen.getByTestId("reset-governing-pin-btn");
      expect(resetBtn).toBeInTheDocument();
      fireEvent.click(resetBtn);

      expect(useAFSSStore.getState().pinnedGoverningZoneKey).toBeNull();
      expect(screen.queryByTestId("lower-demand-pin-warning")).not.toBeInTheDocument();
      expect(screen.queryByTestId("reset-governing-pin-btn")).not.toBeInTheDocument();
    });
  });

  describe("EquipmentScheduleTab", () => {
    it("renders full non-truncated heading and formats SI units with m³", () => {
      const store = useAFSSStore.getState();
      store.setDisplayUnitSystem("SI");
      store.setAppMode("FLOOR_PLAN");
      store.addRoomWithDetails({
        label: "Storage",
        hazardClass: "OH2",
        originXFt: 0,
        originYFt: 0,
        widthFt: 30,
        heightFt: 25,
      });
      store.applyMultiFloorAutoLayout();

      const currentState = useAFSSStore.getState();
      const firstFloor = currentState.projectInput.floors?.[0];
      expect(currentState.lastResult.payload).toBeDefined();

      const schedule: EquipmentScheduleRow[] = [
        ...(currentState.lastResult.payload?.equipmentSchedule ?? []),
        {
          itemCode: "TANK-TEST",
          category: "TANK",
          description: `Fire Water Tank (${firstFloor?.id ?? "floor-my5abc-1"})`,
          specification: "Effective capacity 100 m3, pump duty 500 GPM at 100 psi",
          quantity: 100,
          unit: "m3",
          remarks: "Elevated 15 ft above slab",
        },
      ];

      useAFSSStore.setState({
        lastResult: {
          ...currentState.lastResult,
          payload: {
            ...currentState.lastResult.payload!,
            equipmentSchedule: schedule,
          },
        },
      });

      render(React.createElement(EquipmentScheduleTab));

      const heading = screen.getByRole("heading", {
        name: "Schedule of Equipment & Materials",
      });
      expect(heading).toBeInTheDocument();
      expect(heading.className).not.toContain("truncate");

      const tankCard = screen.getByTestId("equipment-card-TANK-TEST");
      expect(tankCard).toHaveTextContent("m³");
      expect(tankCard).toHaveTextContent("L/min");
      expect(tankCard).toHaveTextContent("bar");
      expect(tankCard).not.toHaveTextContent(/\bm3\b/);
      if (firstFloor) {
        expect(tankCard).toHaveTextContent(firstFloor.name);
        expect(tankCard).not.toHaveTextContent(firstFloor.id);
      }
      expect(screen.getByTestId("equipment-qty-TANK-TEST")).toHaveTextContent("100m³");
    });
  });

  describe("SprinklerRecommenderCard", () => {
    it("displays human-readable Standard Spray and Pendent labels", () => {
      render(React.createElement(SprinklerRecommenderCard));

      const card = screen.getByTestId("sprinkler-recommender-card");
      expect(card).toBeInTheDocument();

      const typeEl = card.querySelector('[data-recommended-type="STANDARD_SPRAY"]');
      const orientationEl = card.querySelector('[data-orientation="PENDENT"]');
      expect(typeEl).toHaveTextContent("Standard Spray");
      expect(orientationEl).toHaveTextContent("Pendent");
    });
  });
});
