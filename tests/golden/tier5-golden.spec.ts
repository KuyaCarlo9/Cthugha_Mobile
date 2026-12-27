// @governance L0-LOCKED
import { describe, expect, it } from "vitest";
import {
  buildEquipmentSchedule,
  buildPricedBoq,
  buildProgramOfWorks,
  computeBoqSummary,
  computeHangerSeismicSchedule,
  evaluateMultiFloorEnvelope,
  solve,
} from "../../src/engine/index";
import type {
  FloorLevelSpec,
  GraphEdge,
  GraphNode,
  ProjectInput,
  RoomPolygon,
  SubmittalPackageConfig,
} from "../../src/schema/afss.schema";

function rectRoom(
  id: string,
  label: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  overrides: Partial<RoomPolygon> = {},
): RoomPolygon {
  return {
    id,
    label,
    verticesFt: [
      { xFt: x0, yFt: y0 },
      { xFt: x1, yFt: y0 },
      { xFt: x1, yFt: y1 },
      { xFt: x0, yFt: y1 },
    ],
    ceilingHeightFt: 10,
    ...overrides,
  };
}

function makeSubmittalPackage(overrides: Partial<SubmittalPackageConfig> = {}): SubmittalPackageConfig {
  return {
    currency: "PHP",
    ownerName: "Test Owner Corp.",
    projectLocation: "Makati City, Metro Manila",
    generalNotesPage1: [],
    generalNotesPage2: [],
    unitPriceOverrides: {},
    programStartDateIso: "",
    programPhases: [],
    ...overrides,
  };
}

function makeGraphInput(params: {
  floors?: FloorLevelSpec[];
  boundaries?: RoomPolygon[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  hazardClass?: ProjectInput["hazardClass"];
  kFactor?: ProjectInput["kFactor"];
  submittalPackage?: SubmittalPackageConfig;
}): ProjectInput {
  return {
    schemaVersion: 5,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "Tier 5 Golden Study",
      preparedByPme: "Engr. Test PME",
      prcLicenseNo: "0012345",
    },
    hazardClass: params.hazardClass ?? "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "graph",
      nodes: params.nodes,
      edges: params.edges,
      boundaries: params.boundaries,
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    layout: "tree",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    hasUnsprinkleredCombustibleConcealedSpace: false,
    hasListedNitrogenGenerator98Pct: false,
    kFactor: params.kFactor ?? 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    heuristics: {
      fittingMultiplier: 1.2,
      riserValveLossPsi: 10.0,
      safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
      customSafetyMarginPsi: 10.0,
      velocityCautionFtPerSec: 20.0,
      velocityCriticalFtPerSec: 32.0,
    },
    floors: params.floors,
    submittalPackage: params.submittalPackage,
  };
}

function makeIdealizedTreeInput(overrides: Partial<ProjectInput> = {}): ProjectInput {
  return {
    schemaVersion: 5,
    standardsEdition: "NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019",
    projectMeta: {
      title: "Tier 5 Idealized Tree Study",
      preparedByPme: "Engr. Test PME",
      prcLicenseNo: "0012345",
    },
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: 20,
      mainRunFt: 120,
      spacingAlongBranchFt: 10,
      spacingBetweenBranchesFt: 12,
      pipeGroupOverrides: {},
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    layout: "tree",
    frictionModel: "hazen-williams",
    includeVelocityPressure: false,
    hasUnsprinkleredCombustibleConcealedSpace: false,
    hasListedNitrogenGenerator98Pct: false,
    kFactor: 5.6,
    pipeMaterialId: "BLACK_STEEL_SCH40",
    insideHoseAllowanceGpm: 0,
    pumpFeedsOutsideHose: true,
    heuristics: {
      fittingMultiplier: 1.2,
      riserValveLossPsi: 10.0,
      safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
      customSafetyMarginPsi: 10.0,
      velocityCautionFtPerSec: 20.0,
      velocityCriticalFtPerSec: 32.0,
    },
    ...overrides,
  };
}

function makeSimpleTwoHeadGraph(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  return {
    nodes: [
      { id: "sup", kind: "SUPPLY", xFt: 0, yFt: 0, zFt: 0 },
      { id: "rb", kind: "RISER_BASE", xFt: 5, yFt: 0, zFt: 0 },
      { id: "rt", kind: "RISER_TOP", xFt: 5, yFt: 0, zFt: 10 },
      { id: "j1", kind: "JUNCTION", xFt: 15, yFt: 10, zFt: 10 },
      { id: "s1", kind: "SPRINKLER", xFt: 10, yFt: 10, zFt: 10, kFactor: 5.6 },
      { id: "s2", kind: "SPRINKLER", xFt: 45, yFt: 10, zFt: 10, kFactor: 5.6 },
    ],
    edges: [
      {
        id: "e-feed",
        group: "FEED_MAIN",
        fromNodeId: "rb",
        toNodeId: "sup",
        lengthFt: 5,
        nominalIn: "4",
        materialId: "BLACK_STEEL_SCH40",
        isSizeLocked: false,
        autoDetectFittings: false,
        fittings: [],
      },
      {
        id: "e-riser",
        group: "RISER",
        fromNodeId: "rt",
        toNodeId: "rb",
        lengthFt: 10,
        nominalIn: "4",
        materialId: "BLACK_STEEL_SCH40",
        isSizeLocked: false,
        autoDetectFittings: false,
        fittings: [],
      },
      {
        id: "e-cross",
        group: "CROSS_MAIN",
        fromNodeId: "j1",
        toNodeId: "rt",
        lengthFt: 14.14,
        nominalIn: "2-1/2",
        materialId: "BLACK_STEEL_SCH40",
        isSizeLocked: false,
        autoDetectFittings: false,
        fittings: [],
      },
      {
        id: "e-b1",
        group: "BRANCH",
        fromNodeId: "s1",
        toNodeId: "j1",
        lengthFt: 5,
        nominalIn: "1-1/2",
        materialId: "BLACK_STEEL_SCH40",
        isSizeLocked: false,
        autoDetectFittings: false,
        fittings: [],
      },
      {
        id: "e-b2",
        group: "BRANCH",
        fromNodeId: "s2",
        toNodeId: "j1",
        lengthFt: 30,
        nominalIn: "1-1/2",
        materialId: "BLACK_STEEL_SCH40",
        isSizeLocked: false,
        autoDetectFittings: false,
        fittings: [],
      },
    ],
  };
}

describe("Tier 5 Golden Suite (GLD-17..GLD-22)", () => {
  it("GLD-17: Mixed-hazard floor excludes EXCLUDED rooms and lets OH2 govern over LH", () => {
    const { nodes, edges } = makeSimpleTwoHeadGraph();
    const input = makeGraphInput({
      hazardClass: "OH2",
      floors: [
        {
          id: "f1",
          name: "1F",
          kind: "MAIN",
          slabElevationFt: 0,
          floorToFloorHeightFt: 10,
          sortOrder: 0,
        },
      ],
      boundaries: [
        rectRoom("room-lh", "Office", 0, 0, 30, 20, {
          floorId: "f1",
          hazardClass: "LH",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 10,
        }),
        rectRoom("room-oh2", "Storage", 30, 0, 60, 20, {
          floorId: "f1",
          hazardClass: "OH2",
          sprinklerType: "UPRIGHT",
          ceilingHeightFt: 10,
        }),
        rectRoom("room-elec", "Electrical Room", 60, 0, 75, 15, {
          floorId: "f1",
          hazardClass: "LH",
          sprinklerType: "EXCLUDED",
          ceilingHeightFt: 10,
        }),
      ],
      nodes,
      edges,
      submittalPackage: makeSubmittalPackage(),
    });

    const envelope = evaluateMultiFloorEnvelope(input);

    expect(envelope.totalRooms).toBe(3);
    expect(envelope.excludedRooms).toBe(1);
    expect(envelope.governingHazardClass).toBe("OH2");

    const allIncludedRoomIds = envelope.zoneComparisons.flatMap((z) => z.roomIds);
    expect(allIncludedRoomIds).not.toContain("room-elec");

    const lhZone = envelope.zoneComparisons.find((z) => z.hazardClass === "LH");
    const oh2Zone = envelope.zoneComparisons.find((z) => z.hazardClass === "OH2");
    expect(lhZone).toBeDefined();
    expect(oh2Zone).toBeDefined();
    if (!lhZone || !oh2Zone) {
      throw new Error("Expected both LH and OH2 zones in zoneComparisons");
    }
    expect(oh2Zone.requiredFlowGpm).toBeGreaterThan(lhZone.requiredFlowGpm);

    const solved = solve(input);
    expect(solved.status).not.toBe("BLOCK");
    expect(solved.payload?.multiFloorEnvelope?.governingHazardClass).toBe("OH2");
    expect(solved.payload?.equipmentSchedule?.length).toBeGreaterThan(0);
    expect(solved.payload?.pricedBoq).toBeDefined();
    expect(solved.payload?.programOfWorks).toBeDefined();
  });

  it("GLD-18: Multi-floor + Mezzanine applies 20 ft static head delta so 2F governs", () => {
    const { nodes, edges } = makeSimpleTwoHeadGraph();
    const input = makeGraphInput({
      hazardClass: "OH1",
      floors: [
        {
          id: "f1",
          name: "1F",
          kind: "MAIN",
          slabElevationFt: 0,
          floorToFloorHeightFt: 10,
          sortOrder: 0,
        },
        {
          id: "mezz",
          name: "Mezzanine",
          kind: "MEZZANINE",
          slabElevationFt: 10.5,
          floorToFloorHeightFt: 10,
          sortOrder: 1,
        },
        {
          id: "f2",
          name: "2F",
          kind: "MAIN",
          slabElevationFt: 20,
          floorToFloorHeightFt: 10,
          sortOrder: 2,
        },
      ],
      boundaries: [
        rectRoom("r-1f", "1F Bay", 0, 0, 30, 20, {
          floorId: "f1",
          hazardClass: "OH1",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 10,
        }),
        rectRoom("r-mezz", "Mezzanine Bay", 0, 0, 30, 20, {
          floorId: "mezz",
          hazardClass: "OH1",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 10,
        }),
        rectRoom("r-2f", "2F Bay", 0, 0, 30, 20, {
          floorId: "f2",
          hazardClass: "OH1",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 10,
        }),
      ],
      nodes,
      edges,
    });

    const envelope = evaluateMultiFloorEnvelope(input);

    expect(envelope.floorSummaries).toHaveLength(3);

    const zone1F = envelope.zoneComparisons.find((z) => z.floorId === "f1");
    const zone2F = envelope.zoneComparisons.find((z) => z.floorId === "f2");
    expect(zone1F).toBeDefined();
    expect(zone2F).toBeDefined();
    if (!zone1F || !zone2F) {
      throw new Error("Expected zone comparison rows for 1F and 2F");
    }

    expect(zone1F.maxSprinklerElevFt).toBe(10);
    expect(zone2F.maxSprinklerElevFt).toBe(30);

    const staticDeltaPsi = zone2F.requiredPressurePsi - zone1F.requiredPressurePsi;
    expect(Math.abs(staticDeltaPsi - 20 * 0.433)).toBeLessThanOrEqual(0.05);

    expect(zone2F.isGoverning).toBe(true);
    expect(envelope.governingFloorId).toBe("f2");
  });

  it("GLD-19: High-ceiling room alerts emit WARN at 24 ft and BLOCK at 32 ft without storageConfig", () => {
    const { nodes, edges } = makeSimpleTwoHeadGraph();
    const input = makeGraphInput({
      hazardClass: "OH2",
      floors: [
        {
          id: "f1",
          name: "1F",
          kind: "MAIN",
          slabElevationFt: 0,
          floorToFloorHeightFt: 35,
          sortOrder: 0,
        },
      ],
      boundaries: [
        rectRoom("r-lobby", "Atrium Lobby", 0, 0, 30, 30, {
          floorId: "f1",
          hazardClass: "LH",
          sprinklerType: "PENDENT",
          ceilingHeightFt: 24,
        }),
        rectRoom("r-whse", "High-Bay Warehouse", 30, 0, 70, 40, {
          floorId: "f1",
          hazardClass: "OH2",
          sprinklerType: "UPRIGHT",
          ceilingHeightFt: 32,
        }),
      ],
      nodes,
      edges,
    });

    const envelope = evaluateMultiFloorEnvelope(input);

    const lobbyAlert = envelope.highCeilingAlerts.find((a) => a.roomId === "r-lobby");
    const whseAlert = envelope.highCeilingAlerts.find((a) => a.roomId === "r-whse");

    expect(lobbyAlert).toBeDefined();
    expect(lobbyAlert?.severity).toBe("WARN");
    expect(lobbyAlert?.ceilingHeightFt).toBe(24);

    expect(whseAlert).toBeDefined();
    expect(whseAlert?.severity).toBe("BLOCK");
    expect(whseAlert?.ceilingHeightFt).toBe(32);
  });

  it("GLD-20: Full-building graph BOQ counts all 6 sprinklers grouped by K/orientation/temp", () => {
    const graphInput = makeGraphInput({
      hazardClass: "OH2",
      floors: [
        {
          id: "f1",
          name: "1F",
          kind: "MAIN",
          slabElevationFt: 0,
          floorToFloorHeightFt: 12,
          sortOrder: 0,
        },
        {
          id: "f2",
          name: "2F",
          kind: "MAIN",
          slabElevationFt: 12,
          floorToFloorHeightFt: 10,
          sortOrder: 1,
        },
      ],
      boundaries: [
        rectRoom("r-upright", "1F Mechanical", 0, 0, 30, 20, {
          floorId: "f1",
          hazardClass: "OH2",
          sprinklerType: "UPRIGHT",
          temperatureRatingF: 200,
          ceilingHeightFt: 12,
        }),
        rectRoom("r-sidewall", "1F Corridor", 30, 0, 60, 20, {
          floorId: "f1",
          hazardClass: "LH",
          sprinklerType: "SIDEWALL",
          temperatureRatingF: 155,
          ceilingHeightFt: 10,
        }),
        rectRoom("r-pendent", "2F Office", 0, 25, 30, 45, {
          floorId: "f2",
          hazardClass: "OH1",
          sprinklerType: "PENDENT",
          temperatureRatingF: 155,
          ceilingHeightFt: 10,
        }),
      ],
      nodes: [
        { id: "sup", kind: "SUPPLY", xFt: 0, yFt: 0, zFt: 0 },
        { id: "rb", kind: "RISER_BASE", xFt: 2, yFt: 2, zFt: 0 },
        { id: "rt", kind: "RISER_TOP", xFt: 2, yFt: 2, zFt: 12 },
        { id: "j1", kind: "JUNCTION", xFt: 15, yFt: 10, zFt: 12 },
        { id: "j2", kind: "JUNCTION", xFt: 45, yFt: 10, zFt: 10 },
        { id: "j3", kind: "JUNCTION", xFt: 15, yFt: 35, zFt: 22 },
        { id: "s1", kind: "SPRINKLER", xFt: 10, yFt: 10, zFt: 12, kFactor: 8.0 },
        { id: "s2", kind: "SPRINKLER", xFt: 20, yFt: 10, zFt: 12, kFactor: 8.0 },
        { id: "s3", kind: "SPRINKLER", xFt: 40, yFt: 10, zFt: 10, kFactor: 5.6 },
        { id: "s4", kind: "SPRINKLER", xFt: 50, yFt: 10, zFt: 10, kFactor: 5.6 },
        { id: "s5", kind: "SPRINKLER", xFt: 10, yFt: 35, zFt: 22, kFactor: 5.6 },
        { id: "s6", kind: "SPRINKLER", xFt: 20, yFt: 35, zFt: 22, kFactor: 8.0 },
      ],
      edges: [
        {
          id: "e-feed",
          group: "FEED_MAIN",
          fromNodeId: "sup",
          toNodeId: "rb",
          lengthFt: 3,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-riser",
          group: "RISER",
          fromNodeId: "rb",
          toNodeId: "rt",
          lengthFt: 12,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-cm1",
          group: "CROSS_MAIN",
          fromNodeId: "rt",
          toNodeId: "j1",
          lengthFt: 15,
          nominalIn: "2-1/2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-cm2",
          group: "CROSS_MAIN",
          fromNodeId: "j1",
          toNodeId: "j2",
          lengthFt: 30,
          nominalIn: "2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-cm3",
          group: "CROSS_MAIN",
          fromNodeId: "j1",
          toNodeId: "j3",
          lengthFt: 27,
          nominalIn: "2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-b1",
          group: "BRANCH",
          fromNodeId: "j1",
          toNodeId: "s1",
          lengthFt: 5,
          nominalIn: "1-1/2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-b2",
          group: "BRANCH",
          fromNodeId: "j1",
          toNodeId: "s2",
          lengthFt: 5,
          nominalIn: "1-1/2",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-b3",
          group: "BRANCH",
          fromNodeId: "j2",
          toNodeId: "s3",
          lengthFt: 5,
          nominalIn: "1-1/4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-b4",
          group: "BRANCH",
          fromNodeId: "j2",
          toNodeId: "s4",
          lengthFt: 5,
          nominalIn: "1-1/4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-b5",
          group: "BRANCH",
          fromNodeId: "j3",
          toNodeId: "s5",
          lengthFt: 5,
          nominalIn: "1-1/4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
        {
          id: "e-b6",
          group: "BRANCH",
          fromNodeId: "j3",
          toNodeId: "s6",
          lengthFt: 5,
          nominalIn: "1-1/4",
          materialId: "BLACK_STEEL_SCH40",
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
      ],
    });

    const graphBoq = computeBoqSummary({
      input: graphInput,
      hydraulicSteps: [],
      operatingHeadsN: 2,
      recommendedOrientation: "PENDENT",
      recommendedTempF: 155,
    });

    expect(graphBoq.totalSprinklerHeads).toBe(6);

    const findGroup = (kFactor: number, orientation: string, temperatureRatingF: number) =>
      graphBoq.sprinklerLines.find(
        (l) =>
          l.kFactor === kFactor &&
          l.orientation === orientation &&
          l.temperatureRatingF === temperatureRatingF,
      );

    expect(findGroup(8.0, "UPRIGHT", 200)?.count).toBe(2);
    expect(findGroup(5.6, "SIDEWALL", 155)?.count).toBe(2);
    expect(findGroup(5.6, "PENDENT", 155)?.count).toBe(1);
    expect(findGroup(8.0, "PENDENT", 155)?.count).toBe(1);

    const treeInput = makeIdealizedTreeInput();
    const treeBoq = computeBoqSummary({
      input: treeInput,
      hydraulicSteps: [],
      operatingHeadsN: 12,
      recommendedOrientation: "PENDENT",
      recommendedTempF: 155,
    });
    expect(treeBoq.totalSprinklerHeads).toBe(12);
  });

  it("GLD-21: Equipment Schedule and Priced BOQ support PHP default, USD scaling, and unit price overrides", () => {
    const baseInput = makeIdealizedTreeInput();
    const solved = solve(baseInput);
    expect(solved.payload).not.toBeNull();
    const payload = solved.payload;
    if (!payload) {
      throw new Error("Expected non-null solve payload");
    }

    const boqSummary =
      payload.boqSummary ??
      computeBoqSummary({
        input: baseInput,
        hydraulicSteps: payload.hydraulicSteps,
        operatingHeadsN: payload.remoteArea.totalOperatingHeadsN,
        recommendedOrientation: payload.sprinklerRecommendation?.orientation ?? "PENDENT",
        recommendedTempF: payload.sprinklerRecommendation?.temperatureRatingF ?? 155,
        autoDetectedFittings: payload.autoDetectedFittings,
        reducerCallouts: payload.reducerCallouts,
        valveItems: payload.valveLosses?.items,
      });
    const hangerSeismicSchedule = payload.hangerSeismicSchedule ?? computeHangerSeismicSchedule(boqSummary);

    const schedule = buildEquipmentSchedule({
      input: baseInput,
      demand: payload.demand,
      equipment: payload.equipment,
      boqSummary,
      hangerSeismicSchedule,
      cisternDimensions: payload.cisternDimensions,
      standpipeDemand: payload.standpipeDemand,
      multiPumpSummary: payload.multiPumpSummary,
      driverSizing: payload.driverSizing,
      multiFloorEnvelope: payload.multiFloorEnvelope,
    });

    expect(schedule.length).toBeGreaterThan(0);
    for (const row of schedule) {
      expect(row.itemCode.length).toBeGreaterThan(0);
      expect(row.quantity).toBeGreaterThanOrEqual(0);
    }

    const phpBoq = buildPricedBoq({
      input: baseInput,
      boqSummary,
      hangerSeismicSchedule,
      equipment: payload.equipment,
      cisternDimensions: payload.cisternDimensions,
      standpipeDemand: payload.standpipeDemand,
      multiPumpSummary: payload.multiPumpSummary,
    });

    expect(phpBoq.currency).toBe("PHP");
    expect(phpBoq.source).toBe("heuristic");
    expect(phpBoq.lines.length).toBeGreaterThan(0);
    expect(phpBoq.grandTotal).toBeCloseTo(
      phpBoq.materialSubtotal + phpBoq.laborMobilizationAmount + phpBoq.overheadContingencyAmount,
      2,
    );

    const usdInput = makeIdealizedTreeInput({
      submittalPackage: makeSubmittalPackage({ currency: "USD" }),
    });
    const usdBoq = buildPricedBoq({
      input: usdInput,
      boqSummary,
      hangerSeismicSchedule,
      equipment: payload.equipment,
      cisternDimensions: payload.cisternDimensions,
      standpipeDemand: payload.standpipeDemand,
      multiPumpSummary: payload.multiPumpSummary,
    });

    expect(usdBoq.currency).toBe("USD");
    expect(Math.abs(usdBoq.usdPerPhpRate - 0.0175)).toBeLessThanOrEqual(1e-3);
    expect(Math.abs(usdBoq.grandTotal / phpBoq.grandTotal - usdBoq.usdPerPhpRate)).toBeLessThanOrEqual(1e-3);

    const targetLine =
      phpBoq.lines.find(
        (l) => l.category.toUpperCase().includes("SPRINKLER") || l.category.toUpperCase().includes("PIPE"),
      ) ?? phpBoq.lines[0];
    expect(targetLine).toBeDefined();
    if (!targetLine) {
      throw new Error("Expected at least one line in Priced BOQ");
    }

    const overridePrice = 1234.5;
    const overrideInput = makeIdealizedTreeInput({
      submittalPackage: makeSubmittalPackage({
        currency: "PHP",
        unitPriceOverrides: { [targetLine.itemCode]: overridePrice },
      }),
    });
    const overriddenBoq = buildPricedBoq({
      input: overrideInput,
      boqSummary,
      hangerSeismicSchedule,
      equipment: payload.equipment,
      cisternDimensions: payload.cisternDimensions,
      standpipeDemand: payload.standpipeDemand,
      multiPumpSummary: payload.multiPumpSummary,
    });

    const overriddenLine = overriddenBoq.lines.find((l) => l.itemCode === targetLine.itemCode);
    expect(overriddenLine).toBeDefined();
    expect(overriddenLine?.isOverridden).toBe(true);
    expect(overriddenLine?.unitPrice).toBeCloseTo(overridePrice, 2);
    expect(overriddenLine?.amount).toBeCloseTo(overridePrice * targetLine.quantity, 2);
  });

  it("GLD-22: Program of Works sequences phases, scales with head count, and preserves custom phases and ISO dates", () => {
    const baseInput = makeIdealizedTreeInput();

    const powSmall = buildProgramOfWorks({
      input: baseInput,
      totalSprinklerHeads: 12,
      floorCount: 1,
      hasFirePump: false,
      hasCistern: false,
    });

    expect(powSmall.phases.length).toBeGreaterThan(0);
    for (let i = 0; i < powSmall.phases.length; i++) {
      const phase = powSmall.phases[i];
      if (!phase) continue;
      expect(phase.endDay).toBe(phase.startDay + phase.durationDays);
      if (i > 0) {
        expect(phase.startDay).toBe(powSmall.phases[i - 1]?.endDay);
      }
    }
    const sumDays = powSmall.phases.reduce((sum, p) => sum + p.durationDays, 0);
    expect(powSmall.totalDurationDays).toBe(sumDays);

    const powLarge = buildProgramOfWorks({
      input: baseInput,
      totalSprinklerHeads: 120,
      floorCount: 1,
      hasFirePump: false,
      hasCistern: false,
    });
    expect(powLarge.totalDurationDays).toBeGreaterThan(powSmall.totalDurationDays);

    const customPhases = [
      { id: "p1", title: "Permits & Engineering", durationDays: 10, weightPct: 20 },
      { id: "p2", title: "Pipe Rough-In", durationDays: 25, weightPct: 50 },
      { id: "p3", title: "Hydrotest & Commissioning", durationDays: 15, weightPct: 30 },
    ];
    const customInput = makeIdealizedTreeInput({
      submittalPackage: makeSubmittalPackage({
        programStartDateIso: "2026-06-01",
        programPhases: customPhases,
      }),
    });

    const powCustom = buildProgramOfWorks({
      input: customInput,
      totalSprinklerHeads: 40,
      floorCount: 2,
      hasFirePump: true,
      hasCistern: true,
    });

    expect(powCustom.startDateIso).toBe("2026-06-01");
    expect(powCustom.totalDurationDays).toBe(50);
    expect(powCustom.phases).toHaveLength(3);

    for (let i = 0; i < customPhases.length; i++) {
      const expectedPhase = customPhases[i];
      const actualPhase = powCustom.phases[i];
      expect(actualPhase).toBeDefined();
      expect(actualPhase?.id).toBe(expectedPhase?.id);
      expect(actualPhase?.title).toBe(expectedPhase?.title);
      expect(actualPhase?.durationDays).toBe(expectedPhase?.durationDays);
      expect(actualPhase?.weightPct).toBe(expectedPhase?.weightPct);
      expect(actualPhase?.startDateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(actualPhase?.endDateIso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      if (i > 0) {
        expect(actualPhase?.startDay).toBe(powCustom.phases[i - 1]?.endDay);
      }
    }
    expect(powCustom.phases[0]?.startDateIso).toBe("2026-06-01");
  });
});
