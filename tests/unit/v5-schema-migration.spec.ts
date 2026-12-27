import { describe, expect, it } from "vitest";
import {
  type ProjectInput,
  ProjectInputSchema,
  RoomPolygonSchema,
  SchemaVersionSchema,
  SubmittalPackageConfigSchema,
} from "../../src/schema/afss.schema";
import {
  CURRENT_SCHEMA_VERSION,
  migrateProjectInputV1ToV2,
  migrateProjectInputV2ToV3,
  migrateProjectInputV3ToV4,
  migrateProjectInputV4ToV5,
  parseAndMigrateProjectInput,
  SCHEMA_VERSION_DISPATCH_TABLE,
} from "../../src/schema/migrations/index";

function buildMinimalV4Tree(): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: 4,
    hazardClass: "OH1",
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: 40,
      mainRunFt: 160,
    },
    supply: {
      mode: "PUMP_AND_TANK",
    },
  });
}

function buildGraphWithBoundaries(floorId?: string): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: 4,
    hazardClass: "OH1",
    network: {
      kind: "graph",
      nodes: [
        { id: "H_1", kind: "SPRINKLER", xFt: 10, yFt: 10, zFt: 12 },
        { id: "R_BASE", kind: "RISER_BASE", xFt: 0, yFt: 0, zFt: 0 },
      ],
      edges: [
        {
          id: "E_1",
          group: "RISER",
          fromNodeId: "H_1",
          toNodeId: "R_BASE",
          lengthFt: 18,
          nominalIn: "4",
          materialId: "BLACK_STEEL_SCH40",
          fittings: [],
        },
      ],
      boundaries: [
        {
          id: "RM_1",
          label: "Main Lobby",
          verticesFt: [
            { xFt: 0, yFt: 0 },
            { xFt: 30, yFt: 0 },
            { xFt: 30, yFt: 20 },
            { xFt: 0, yFt: 20 },
          ],
          ceilingHeightFt: 12,
          ...(floorId ? { floorId } : {}),
        },
      ],
    },
    supply: {
      mode: "PUMP_AND_TANK",
    },
  });
}

describe("Tier 5 Schema v5 Contracts & v4 -> v5 Migration", () => {
  it("exposes CURRENT_SCHEMA_VERSION = 5 and migrates v1, v2, v3, v4, and v5 cleanly", () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(5);
    expect(SchemaVersionSchema.parse(5)).toBe(5);
    for (const v of [1, 2, 3, 4, 5]) {
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[v]).toBe("function");
    }

    const v1Raw = {
      schemaVersion: 1,
      hazardClass: "OH1",
      network: {
        kind: "idealized-tree",
        highestSprinklerElevFt: 45,
        mainRunFt: 180,
      },
      supply: {
        mode: "PUMP_AND_TANK",
      },
    };

    const v1 = parseAndMigrateProjectInput(v1Raw, { preserveV1: true });
    const v2 = migrateProjectInputV1ToV2(v1);
    const v3 = migrateProjectInputV2ToV3(v2);
    const v4 = migrateProjectInputV3ToV4(v3);
    const v5Step = migrateProjectInputV4ToV5(v4);

    expect(v5Step.schemaVersion).toBe(5);
    expect(v5Step.floors).toBeUndefined();
    expect(parseAndMigrateProjectInput(v1)).toEqual(v5Step);
    expect(parseAndMigrateProjectInput(v2)).toEqual(v5Step);
    expect(parseAndMigrateProjectInput(v3)).toEqual(v5Step);
    expect(parseAndMigrateProjectInput(v4)).toEqual(v5Step);
    expect(parseAndMigrateProjectInput(v5Step)).toEqual(v5Step);
  });

  it("supports preserveV4: true for v1, v2, v3, and v4 inputs", () => {
    const v1Raw = {
      schemaVersion: 1,
      hazardClass: "LH",
      network: {
        kind: "idealized-tree",
        highestSprinklerElevFt: 24,
        mainRunFt: 120,
      },
      supply: { mode: "PUMP_AND_TANK" },
    };

    const v1ToV4 = parseAndMigrateProjectInput(v1Raw, { preserveV4: true });
    const v2ToV4 = parseAndMigrateProjectInput({ ...v1Raw, schemaVersion: 2 }, { preserveV4: true });
    const v3ToV4 = parseAndMigrateProjectInput({ ...v1Raw, schemaVersion: 3 }, { preserveV4: true });
    const v4ToV4 = parseAndMigrateProjectInput(buildMinimalV4Tree(), { preserveV4: true });

    expect(v1ToV4.schemaVersion).toBe(4);
    expect(v2ToV4.schemaVersion).toBe(4);
    expect(v3ToV4.schemaVersion).toBe(4);
    expect(v4ToV4.schemaVersion).toBe(4);
  });

  it("initializes default 1F floor and assigns missing floorId on graph boundaries without mutating input", () => {
    const graphInput = buildGraphWithBoundaries();
    const snapshot = structuredClone(graphInput);

    const migrated = migrateProjectInputV4ToV5(graphInput);
    expect(graphInput).toEqual(snapshot);
    expect(migrated.schemaVersion).toBe(5);
    expect(migrated.floors).toEqual([
      {
        id: "floor-1f",
        name: "1F",
        kind: "MAIN",
        slabElevationFt: 0,
        floorToFloorHeightFt: 12,
        sortOrder: 0,
      },
    ]);
    if (migrated.network.kind === "graph") {
      expect(migrated.network.boundaries?.[0].floorId).toBe("floor-1f");
    } else {
      expect.unreachable("Expected graph network");
    }

    // Idempotent when re-migrated
    expect(migrateProjectInputV4ToV5(migrated)).toEqual(migrated);

    // Mutating migrated floor does not mutate original
    migrated.floors![0].name = "Renamed";
    expect(graphInput.floors).toBeUndefined();
  });

  it("preserves existing floors and submittalPackage with deep cloning", () => {
    const input = ProjectInputSchema.parse({
      ...buildGraphWithBoundaries("floor-2f"),
      floors: [
        {
          id: "floor-2f",
          name: "2F",
          kind: "MAIN",
          slabElevationFt: 12,
          floorToFloorHeightFt: 12,
          sortOrder: 1,
        },
      ],
      submittalPackage: {
        ownerName: "ACME Corp",
        projectLocation: "Makati City",
        generalNotesPage1: ["Note A"],
        unitPriceOverrides: { "PIPE-4": 1500 },
        programPhases: [{ id: "p1", title: "Mobilization", durationDays: 7, weightPct: 10 }],
      },
    });

    const migrated = migrateProjectInputV4ToV5(input);
    expect(migrated.floors).toEqual(input.floors);
    expect(migrated.submittalPackage).toEqual(input.submittalPackage);
    if (migrated.network.kind === "graph") {
      expect(migrated.network.boundaries?.[0].floorId).toBe("floor-2f");
    }

    migrated.floors![0].name = "Modified";
    migrated.submittalPackage!.generalNotesPage1.push("Note B");
    migrated.submittalPackage!.unitPriceOverrides["PIPE-4"] = 9999;
    migrated.submittalPackage!.programPhases[0].durationDays = 30;

    expect(input.floors![0].name).toBe("2F");
    expect(input.submittalPackage!.generalNotesPage1).toEqual(["Note A"]);
    expect(input.submittalPackage!.unitPriceOverrides["PIPE-4"]).toBe(1500);
    expect(input.submittalPackage!.programPhases[0].durationDays).toBe(7);
  });

  it("validates RoomPolygon optional v5 fields including EXCLUDED sprinklerType", () => {
    const room = RoomPolygonSchema.parse({
      id: "RM_UTIL",
      label: "Electrical Room",
      verticesFt: [
        { xFt: 0, yFt: 0 },
        { xFt: 12, yFt: 0 },
        { xFt: 12, yFt: 12 },
        { xFt: 0, yFt: 12 },
      ],
      ceilingHeightFt: 10,
      floorId: "floor-1f",
      hazardClass: "OH2",
      sprinklerType: "EXCLUDED",
      kFactor: 8.0,
      temperatureRatingF: 200,
      ceilingConstruction: "EXPOSED_UNOBSTRUCTED",
      occupancyLabel: "Dry Transformer Vault",
    });

    expect(room.floorId).toBe("floor-1f");
    expect(room.hazardClass).toBe("OH2");
    expect(room.sprinklerType).toBe("EXCLUDED");
    expect(room.kFactor).toBe(8.0);
    expect(room.temperatureRatingF).toBe(200);
    expect(room.ceilingConstruction).toBe("EXPOSED_UNOBSTRUCTED");
    expect(room.occupancyLabel).toBe("Dry Transformer Vault");

    expect(() =>
      RoomPolygonSchema.parse({
        ...room,
        temperatureRatingF: 50,
      }),
    ).toThrow();
  });

  it("applies PHP defaults on SubmittalPackageConfigSchema", () => {
    const cfg = SubmittalPackageConfigSchema.parse({});
    expect(cfg).toEqual({
      currency: "PHP",
      ownerName: "",
      projectLocation: "",
      generalNotesPage1: [],
      generalNotesPage2: [],
      unitPriceOverrides: {},
      programStartDateIso: "",
      programPhases: [],
    });
  });

  it("rejects invalid schemaVersion values", () => {
    expect(() => SchemaVersionSchema.parse(6)).toThrow();
    expect(() => SchemaVersionSchema.parse(0)).toThrow();
    expect(() => parseAndMigrateProjectInput({ ...buildMinimalV4Tree(), schemaVersion: 6 })).toThrow(
      /Unsupported schemaVersion 6/,
    );
    expect(() => parseAndMigrateProjectInput({ ...buildMinimalV4Tree(), schemaVersion: 4.5 })).toThrow(
      /Invalid schemaVersion/,
    );
    expect(() => parseAndMigrateProjectInput({ ...buildMinimalV4Tree(), schemaVersion: "5" })).toThrow(
      /Invalid schemaVersion/,
    );
  });
});
