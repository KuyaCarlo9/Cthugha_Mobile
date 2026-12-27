import { describe, expect, it } from "vitest";
import fluidsCatalog from "../../src/data/catalogs/fluids.json";
import pipesCatalog from "../../src/data/catalogs/pipes.json";
import valvesCatalog from "../../src/data/catalogs/valves.json";
import { solve } from "../../src/engine/index";
import {
  AFSSResultSchema,
  type FluidPresetId,
  FluidPresetIdSchema,
  type NominalPipeSize,
  NominalPipeSizeSchema,
  type PipeMaterialId,
  PipeMaterialIdSchema,
  type ProjectInput,
  ProjectInputSchema,
  type ValveAssemblyId,
  ValveAssemblyIdSchema,
} from "../../src/schema/afss.schema";
import {
  CURRENT_SCHEMA_VERSION,
  migrateProjectInputV1ToV2,
  migrateProjectInputV2ToV3,
  migrateV1ToV2Preview,
  parseAndMigrateProjectInput,
  SCHEMA_VERSION_DISPATCH_TABLE,
} from "../../src/schema/migrations/index";

function buildV1Project(overrides: Partial<ProjectInput> = {}): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: 1,
    projectMeta: {
      title: "Tier 1 Legacy Project Fixture",
      preparedByPme: "Engr. Juan Dela Cruz, PME",
      prcLicenseNo: "0012345",
    },
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: 45.0,
      mainRunFt: 180.0,
      pipeGroupOverrides: {},
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
    ...overrides,
  });
}

describe("Tier 2 Catalog Contracts & Deterministic v1 -> v2 Schema Migrations (GM-29..GM-35)", () => {
  describe("1. pipes.json expanded 9-material catalog invariants (GM-33)", () => {
    it("covers all 9 PipeMaterialIdSchema values with strictly monotonic internal diameters", () => {
      const allMaterialIds = PipeMaterialIdSchema.options;
      const orderedNominalSizes = NominalPipeSizeSchema.options;

      expect(allMaterialIds).toHaveLength(9);
      expect(pipesCatalog.nominalSizeOrder).toEqual(orderedNominalSizes);

      for (const materialId of allMaterialIds) {
        const spec = pipesCatalog.materials[materialId as PipeMaterialId] as {
          id: string;
          label: string;
          roughnessIn: number;
          minNominalIn?: string;
          maxNominalIn: string;
          internalDiametersIn: Record<string, number>;
          dnMm: Record<string, number>;
        };

        expect(spec, `Missing pipe material ${materialId}`).toBeDefined();
        expect(spec.id).toBe(materialId);
        expect(spec.label.length).toBeGreaterThan(0);
        expect(Number.isFinite(spec.roughnessIn) && spec.roughnessIn > 0).toBe(true);

        const startIdx = spec.minNominalIn
          ? orderedNominalSizes.indexOf(spec.minNominalIn as NominalPipeSize)
          : 0;
        const endIdx = orderedNominalSizes.indexOf(spec.maxNominalIn as NominalPipeSize);
        expect(startIdx).toBeGreaterThanOrEqual(0);
        expect(endIdx).toBeGreaterThanOrEqual(startIdx);

        const expectedMaterialSizes = orderedNominalSizes.slice(startIdx, endIdx + 1);
        // Integer-like JSON keys ("1", "2", ...) are always enumerated first by JS engines,
        // so compare key sets in canonical nominal order rather than raw insertion order.
        const byNominalOrder = (keys: string[]) =>
          [...keys].sort(
            (a, b) =>
              orderedNominalSizes.indexOf(a as NominalPipeSize) -
              orderedNominalSizes.indexOf(b as NominalPipeSize),
          );
        expect(byNominalOrder(Object.keys(spec.internalDiametersIn))).toEqual(expectedMaterialSizes);
        expect(byNominalOrder(Object.keys(spec.dnMm))).toEqual(expectedMaterialSizes);

        let previousIdIn = 0;
        let previousDnMm = 0;
        for (const nomSize of expectedMaterialSizes) {
          const actualIdIn = spec.internalDiametersIn[nomSize];
          const actualDnMm = spec.dnMm[nomSize];

          expect(
            actualIdIn,
            `${materialId} size ${nomSize} ID (${actualIdIn}) must exceed previous (${previousIdIn})`,
          ).toBeGreaterThan(previousIdIn);
          expect(
            actualDnMm,
            `${materialId} size ${nomSize} DN (${actualDnMm}) must exceed previous (${previousDnMm})`,
          ).toBeGreaterThan(previousDnMm);

          previousIdIn = actualIdIn;
          previousDnMm = actualDnMm;
        }
      }
    });
  });

  describe("2. valves.json 10-assembly ΔP(Q) catalog invariants (GM-30, GM-46)", () => {
    it("covers all 10 ValveAssemblyIdSchema values across sizes 2 in.–10 in. with strictly non-decreasing (flowGpm, lossPsi) curves", () => {
      const allValveIds = ValveAssemblyIdSchema.options;
      const requiredSizes: NominalPipeSize[] = ["2", "2-1/2", "3", "4", "6", "8", "10"];

      expect(allValveIds).toHaveLength(10);

      for (const valveId of allValveIds) {
        const assembly = valvesCatalog.assemblies[valveId as ValveAssemblyId];
        expect(assembly, `Missing valve assembly ${valveId}`).toBeDefined();
        expect(assembly.id).toBe(valveId);
        expect(assembly.label.length).toBeGreaterThan(0);
        expect(assembly.source).toBe("valve-curve");

        const curves = assembly.curvesByNominalIn as Record<
          string,
          Array<{ flowGpm: number; lossPsi: number }>
        >;

        for (const nomSize of requiredSizes) {
          const curve = curves[nomSize];
          expect(curve, `Missing curve for ${valveId} at ${nomSize} in.`).toBeDefined();
          expect(curve.length).toBeGreaterThanOrEqual(2);
          expect(curve[0].flowGpm).toBe(0);
          expect(curve[0].lossPsi).toBe(0);

          for (let i = 1; i < curve.length; i++) {
            const prev = curve[i - 1];
            const curr = curve[i];

            expect(curr.flowGpm).toBeGreaterThan(prev.flowGpm);
            expect(curr.lossPsi).toBeGreaterThanOrEqual(prev.lossPsi);
            expect(curr.lossPsi).toBeGreaterThan(0);
          }
        }
      }
    });
  });

  describe("3. fluids.json 4-preset antifreeze catalog invariants (GM-32)", () => {
    it("covers all 4 FluidPresetIdSchema values with positive density and dynamic viscosity", () => {
      const allFluidPresetIds = FluidPresetIdSchema.options;
      expect(allFluidPresetIds).toHaveLength(4);

      for (const presetId of allFluidPresetIds) {
        const preset = fluidsCatalog.presets[presetId as FluidPresetId];
        expect(preset, `Missing fluid preset ${presetId}`).toBeDefined();
        expect(preset.id).toBe(presetId);
        expect(preset.label.length).toBeGreaterThan(0);
        expect(Number.isFinite(preset.densityLbPerFt3) && preset.densityLbPerFt3 > 0).toBe(true);
        expect(Number.isFinite(preset.dynamicViscosityCp) && preset.dynamicViscosityCp > 0).toBe(true);
      }

      // Antifreeze solutions at 20°F must be denser and more viscous than water at 68°F
      const water = fluidsCatalog.presets.WATER_68F;
      const pg = fluidsCatalog.presets.PROPYLENE_GLYCOL_38PCT_20F;
      const glycerin = fluidsCatalog.presets.GLYCERIN_48PCT_20F;

      expect(pg.densityLbPerFt3).toBeGreaterThan(water.densityLbPerFt3);
      expect(pg.dynamicViscosityCp).toBeGreaterThan(water.dynamicViscosityCp);
      expect(glycerin.densityLbPerFt3).toBeGreaterThan(pg.densityLbPerFt3);
      expect(glycerin.dynamicViscosityCp).toBeGreaterThan(pg.dynamicViscosityCp);
    });
  });

  describe("4. Deterministic migrateProjectInputV1ToV2, V2ToV3, V3ToV4, V4ToV5 & parseAndMigrateProjectInput contracts (GM-29, GM-42, GM-48)", () => {
    it("upgrades v1 to v2 purely and idempotently with explicit Tier 2 defaults and zero input mutation", () => {
      expect(CURRENT_SCHEMA_VERSION).toBe(5);
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[1]).toBe("function");
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[2]).toBe("function");
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[3]).toBe("function");
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[4]).toBe("function");
      expect(typeof SCHEMA_VERSION_DISPATCH_TABLE[5]).toBe("function");

      const originalV1 = buildV1Project({
        kFactor: 8.0,
        insideHoseAllowanceGpm: 50,
        designDensityGpmPerFt2Override: 0.17,
        network: {
          kind: "idealized-tree",
          highestSprinklerElevFt: 42.3456789,
          mainRunFt: 195.8765432,
          spacingAlongBranchFt: 12.5,
          spacingBetweenBranchesFt: 10.25,
          pipeGroupOverrides: {
            crossMainNominalIn: "3",
          },
        },
      });
      const v1Snapshot = structuredClone(originalV1);

      const migratedA = migrateProjectInputV1ToV2(originalV1);
      const migratedB = migrateProjectInputV1ToV2(originalV1);
      const migratedAgain = migrateProjectInputV1ToV2(migratedA);

      // Pure: original v1 input is never mutated
      expect(originalV1).toEqual(v1Snapshot);

      // Deterministic and idempotent
      expect(migratedA).toEqual(migratedB);
      expect(migratedAgain).toEqual(migratedA);

      // Explicit Tier 2 defaults populated
      expect(migratedA.schemaVersion).toBe(2);
      expect(migratedA.sprinklerCurveMode).toBe("STANDARD_SPRAY");
      expect(migratedA.autoSizeUnlockedEdges).toBe(false);
      expect(migratedA.riserValveIds).toEqual([]);

      // Byte-for-byte US Customary numeric preservation
      expect(migratedA.kFactor).toBe(originalV1.kFactor);
      expect(migratedA.insideHoseAllowanceGpm).toBe(originalV1.insideHoseAllowanceGpm);
      expect(migratedA.designDensityGpmPerFt2Override).toBe(originalV1.designDensityGpmPerFt2Override);
      expect(migratedA.network).toEqual(originalV1.network);
      expect(migratedA.supply).toEqual(originalV1.supply);
      expect(migratedA.heuristics).toEqual(originalV1.heuristics);
      expect(migratedA.projectMeta).toEqual(originalV1.projectMeta);

      // Mutating migrated clone does not affect original v1
      migratedA.riserValveIds?.push("RPZ_BACKFLOW");
      expect(originalV1.riserValveIds).toBeUndefined();
    });

    it("preserves explicit Tier 2 fields during migration and parses v1, v2, v3, JSON strings, preserveV1 and preserveV2", () => {
      const customV1 = buildV1Project({
        sprinklerCurveMode: "EXTENDED_COVERAGE",
        autoSizeUnlockedEdges: true,
        riserValveIds: ["RPZ_BACKFLOW", "WET_ALARM_CHECK"],
      });

      const migrated = parseAndMigrateProjectInput(JSON.stringify(customV1));
      expect(migrated.schemaVersion).toBe(5);
      expect(migrated.sprinklerCurveMode).toBe("EXTENDED_COVERAGE");
      expect(migrated.autoSizeUnlockedEdges).toBe(true);
      expect(migrated.riserValveIds).toEqual(["RPZ_BACKFLOW", "WET_ALARM_CHECK"]);

      // Preserving v1, v2, v3, or v4 when explicitly requested
      const preserved = parseAndMigrateProjectInput(customV1, { preserveV1: true });
      expect(preserved.schemaVersion).toBe(1);
      expect(preserved).toEqual(customV1);

      const preservedV2 = parseAndMigrateProjectInput(customV1, { preserveV2: true });
      expect(preservedV2.schemaVersion).toBe(2);
      const preservedV3 = parseAndMigrateProjectInput(customV1, { preserveV3: true });
      expect(preservedV3.schemaVersion).toBe(3);
      const preservedV4 = parseAndMigrateProjectInput(customV1, { preserveV4: true });
      expect(preservedV4.schemaVersion).toBe(4);
      expect(migrateProjectInputV2ToV3(preservedV2)).toEqual(preservedV3);

      // Omitting schemaVersion defaults to CURRENT_SCHEMA_VERSION (5)
      const { schemaVersion: _omitted, ...versionless } = customV1;
      const defaultedV5 = parseAndMigrateProjectInput(versionless);
      expect(defaultedV5.schemaVersion).toBe(5);

      // Unsupported versions rejected cleanly
      expect(() => parseAndMigrateProjectInput({ ...customV1, schemaVersion: 6 })).toThrow(
        /Unsupported schemaVersion 6/,
      );
      expect(() => parseAndMigrateProjectInput({ ...customV1, schemaVersion: 1.5 })).toThrow(
        /Invalid schemaVersion/,
      );

      // Backwards-compatible preview migration remains exported
      const preview = migrateV1ToV2Preview(buildV1Project());
      expect(preview.schemaVersion).toBe(2);
      expect(preview.network.kind).toBe("graph");
    });
  });

  describe("5. Hydraulic demand parity across v1 -> v2 migration (baseline OH1, dry/sloped, QR, municipal)", () => {
    const scenarios: Array<{ name: string; input: ProjectInput }> = [
      {
        name: "Baseline OH1 Wet Commercial Building",
        input: buildV1Project(),
      },
      {
        name: "Dry Pipe + Sloped Ceiling (>2:12) OH2 System",
        input: buildV1Project({
          projectMeta: {
            title: "Dry Sloped Warehouse Mezzanine",
            preparedByPme: "Engr. Maria Santos, PME",
            prcLicenseNo: "0054321",
          },
          hazardClass: "OH2",
          systemType: "dry",
          isSlopedCeilingOver2In12: true,
          network: {
            kind: "idealized-tree",
            highestSprinklerElevFt: 40.0,
            mainRunFt: 210.0,
            pipeGroupOverrides: {},
          },
        }),
      },
      {
        name: "Quick-Response (QR) Wet OH1 System (16 ft Ceiling)",
        input: buildV1Project({
          projectMeta: {
            title: "QR Office Fit-Out",
            preparedByPme: "Engr. Jose Rizal, PME",
            prcLicenseNo: "0077889",
          },
          hazardClass: "OH1",
          systemType: "wet",
          isQuickResponse: true,
          ceilingHeightFt: 16.0,
          kFactor: 8.0,
          insideHoseAllowanceGpm: 50,
          network: {
            kind: "idealized-tree",
            highestSprinklerElevFt: 36.0,
            mainRunFt: 160.0,
            pipeGroupOverrides: {},
          },
        }),
      },
      {
        name: "Municipal Supply Pass (Direct City Supply)",
        input: buildV1Project({
          projectMeta: {
            title: "Municipal Direct-Supply Retail",
            preparedByPme: "Engr. Juan Dela Cruz, PME",
            prcLicenseNo: "0012345",
          },
          supply: {
            mode: "MUNICIPAL",
            staticPressurePsi: 85.0,
            residualPressurePsi: 65.0,
            testFlowGpm: 1000.0,
            allowableLeakageGalPer10Min: 10.0,
          },
        }),
      },
      {
        name: "Municipal Supply Fail -> Booster Pump Fallback",
        input: buildV1Project({
          projectMeta: {
            title: "Municipal Booster Commercial Building",
            preparedByPme: "Engr. Juan Dela Cruz, PME",
            prcLicenseNo: "0012345",
          },
          supply: {
            mode: "MUNICIPAL",
            staticPressurePsi: 55.0,
            residualPressurePsi: 35.0,
            testFlowGpm: 600.0,
            allowableLeakageGalPer10Min: 10.0,
          },
        }),
      },
    ];

    for (const scenario of scenarios) {
      it(`preserves solve(v1).payload.demand identically in solve(v2).payload.demand for: ${scenario.name}`, () => {
        const v1 = scenario.input;
        expect(v1.schemaVersion).toBe(1);

        const v2FromDirect = migrateProjectInputV1ToV2(v1);
        const v2FromJson = parseAndMigrateProjectInput(JSON.stringify(v1), { preserveV2: true });
        const v3FromJson = parseAndMigrateProjectInput(JSON.stringify(v1), { preserveV3: true });
        const v4FromJson = parseAndMigrateProjectInput(JSON.stringify(v1), { preserveV4: true });
        const v5FromJson = parseAndMigrateProjectInput(JSON.stringify(v1));

        expect(v2FromJson).toEqual(v2FromDirect);
        expect(v2FromDirect.schemaVersion).toBe(2);
        expect(v3FromJson.schemaVersion).toBe(3);
        expect(v4FromJson.schemaVersion).toBe(4);
        expect(v5FromJson.schemaVersion).toBe(5);

        const resV1 = AFSSResultSchema.parse(solve(v1));
        const resV2 = AFSSResultSchema.parse(solve(v2FromDirect));

        expect(resV1.schemaVersion).toBe(1);
        expect(resV2.schemaVersion).toBe(2);
        expect(resV1.status).toBe(resV2.status);
        expect(resV1.payload).not.toBeNull();
        expect(resV2.payload).not.toBeNull();

        // Exact demand parity (every field in payload.demand identical)
        expect(resV2.payload!.demand).toEqual(resV1.payload!.demand);

        // Remote area, equipment verdicts, and hydraulic walk steps remain identical
        expect(resV2.payload!.remoteArea).toEqual(resV1.payload!.remoteArea);
        expect(resV2.payload!.equipment).toEqual(resV1.payload!.equipment);
        expect(resV2.payload!.hydraulicSteps).toEqual(resV1.payload!.hydraulicSteps);
      });
    }
  });
});
