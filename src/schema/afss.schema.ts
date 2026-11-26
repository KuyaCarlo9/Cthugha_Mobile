import { z } from "zod";

export const SchemaVersionSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
export type SchemaVersion = z.infer<typeof SchemaVersionSchema>;

export const CeilingConstructionSchema = z.enum([
  "FINISHED_SUSPENDED",
  "EXPOSED_UNOBSTRUCTED",
  "CORRIDOR_NARROW",
]);
export type CeilingConstruction = z.infer<typeof CeilingConstructionSchema>;

export const HazardClassSchema = z.enum([
  "LH",
  "OH1",
  "OH2",
  "EH1",
  "EH2",
  "STORAGE_OVER_12FT", // Triggers deterministic BLOCK in Tier 1-3 (GM-20)
]);
export type HazardClass = z.infer<typeof HazardClassSchema>;

export const PipeMaterialIdSchema = z.enum([
  "BLACK_STEEL_SCH40",
  "BLACK_STEEL_SCH10",
  "GALV_STEEL_SCH40",
  "CPVC_SDR13_5",
  // Tier 2 expanded pipe catalog (GM-33)
  "COPPER_TYPE_K",
  "COPPER_TYPE_L",
  "COPPER_TYPE_M",
  "DUCTILE_IRON_CL",
  "HDPE_DR11",
]);
export type PipeMaterialId = z.infer<typeof PipeMaterialIdSchema>;

export const NominalPipeSizeSchema = z.enum(["1", "1-1/4", "1-1/2", "2", "2-1/2", "3", "4", "6", "8", "10"]);
export type NominalPipeSize = z.infer<typeof NominalPipeSizeSchema>;

export const Nfpa20NominalPipeSizeSchema = z.enum([
  "1",
  "1-1/4",
  "1-1/2",
  "2",
  "2-1/2",
  "3",
  "3-1/2",
  "4",
  "5",
  "6",
  "8",
  "10",
  "12",
  "14",
  "16",
]);
export type Nfpa20NominalPipeSize = z.infer<typeof Nfpa20NominalPipeSizeSchema>;

export const ValveAssemblyIdSchema = z.enum([
  "RPZ_BACKFLOW",
  "DCVA_BACKFLOW",
  "WET_ALARM_CHECK",
  "DRY_PIPE_VALVE",
  "BUTTERFLY_OSY_CONTROL",
  "BASKET_STRAINER",
]);
export type ValveAssemblyId = z.infer<typeof ValveAssemblyIdSchema>;

export const FluidPresetIdSchema = z.enum([
  "WATER_68F",
  "PROPYLENE_GLYCOL_38PCT_20F",
  "GLYCERIN_48PCT_20F",
  "CUSTOM",
]);
export type FluidPresetId = z.infer<typeof FluidPresetIdSchema>;

export const SprinklerCurveModeSchema = z.enum(["STANDARD_SPRAY", "EXTENDED_COVERAGE", "RESIDENTIAL"]);
export type SprinklerCurveMode = z.infer<typeof SprinklerCurveModeSchema>;

export const KFactorSchema = z.union([
  z.literal(5.6),
  z.literal(8.0),
  z.literal(11.2),
  z.literal(14.0),
  z.literal(16.8),
]);
export type KFactor = z.infer<typeof KFactorSchema>;

export const InsideHoseGpmSchema = z.union([z.literal(0), z.literal(50), z.literal(100)]);
export type InsideHoseGpm = z.infer<typeof InsideHoseGpmSchema>;

export const DurationMinutesSchema = z.union([z.literal(30), z.literal(60), z.literal(90), z.literal(120)]);
export type DurationMinutes = z.infer<typeof DurationMinutesSchema>;

export const FittingCountSchema = z.object({
  type: z.enum([
    "ELBOW_90",
    "ELBOW_45",
    "TEE_THROUGH",
    "TEE_BRANCH",
    "GATE_VALVE",
    "CHECK_VALVE",
    "ALARM_VALVE",
    "REDUCER",
  ]),
  count: z.number().int().nonnegative(),
});
export type FittingCount = z.infer<typeof FittingCountSchema>;

// Tier 2 / Tier 3 Graph Node, Edge & Boundary Schemas (GM-25, GM-30, GM-33, GM-42)
export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum([
    "SPRINKLER",
    "JUNCTION",
    "RISER_TOP",
    "RISER_BASE",
    "SUPPLY",
    "STANDPIPE_OUTLET",
    "HYDRANT",
    "PUMP_ROOM",
    "CISTERN",
  ]),
  label: z.string().optional(),
  xFt: z.number().finite(),
  yFt: z.number().finite(),
  zFt: z.number().finite(),
  kFactor: z.number().positive().optional(),
  fixedFlowGpm: z.number().nonnegative().optional(),
  minOperatingPressurePsi: z.number().nonnegative().optional(),
  wallClearanceFt: z.number().nonnegative().optional(),
});
export type GraphNode = z.infer<typeof GraphNodeSchema>;

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  group: z.enum(["BRANCH", "CROSS_MAIN", "FEED_MAIN", "RISER"]),
  fromNodeId: z.string().min(1),
  toNodeId: z.string().min(1),
  lengthFt: z.number().positive(),
  nominalIn: NominalPipeSizeSchema,
  materialId: PipeMaterialIdSchema,
  isSizeLocked: z.boolean().default(false),
  autoDetectFittings: z.boolean().default(false),
  use3DGeometryLength: z.boolean().optional(),
  fittings: z.array(FittingCountSchema).default([]),
  valveCurveId: z.string().optional(),
  customValveLossPsi: z.number().nonnegative().max(100).optional(),
});
export type GraphEdge = z.infer<typeof GraphEdgeSchema>;

export const RoomPolygonSchema = z.object({
  id: z.string().min(1),
  label: z.string().default("Protected Zone"),
  verticesFt: z.array(z.object({ xFt: z.number().finite(), yFt: z.number().finite() })).min(3),
  ceilingHeightFt: z.number().positive(),
});
export type RoomPolygon = z.infer<typeof RoomPolygonSchema>;

export const NetworkSpecSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("idealized-tree"),
    highestSprinklerElevFt: z.number().nonnegative().max(1000),
    mainRunFt: z.number().positive().max(10000),
    spacingAlongBranchFt: z.number().min(6).max(25).optional(),
    spacingBetweenBranchesFt: z.number().min(6).max(25).optional(),
    pipeGroupOverrides: z
      .object({
        branchNominalIn: NominalPipeSizeSchema.optional(),
        crossMainNominalIn: NominalPipeSizeSchema.optional(),
        feedMainNominalIn: NominalPipeSizeSchema.optional(),
        riserNominalIn: NominalPipeSizeSchema.optional(),
      })
      .default({}),
  }),
  z.object({
    kind: z.literal("graph"),
    nodes: z.array(GraphNodeSchema).min(2),
    edges: z.array(GraphEdgeSchema).min(1),
    boundaries: z.array(RoomPolygonSchema).optional(),
  }),
]);
export type NetworkSpec = z.infer<typeof NetworkSpecSchema>;

export const FlowTestPointSchema = z.object({
  staticPressurePsi: z.number().positive().max(300),
  residualPressurePsi: z.number().positive().max(300),
  testFlowGpm: z.number().positive().max(20000),
});
export type FlowTestPoint = z.infer<typeof FlowTestPointSchema>;

export const WaterSupplySpecSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("PUMP_AND_TANK"),
    minSuctionPressurePsi: z.number().min(-5).max(150).default(0),
    allowableLeakageGalPer10Min: z.number().nonnegative().max(200).default(10),
  }),
  z.object({
    mode: z.literal("MUNICIPAL"),
    staticPressurePsi: z.number().positive().max(300),
    residualPressurePsi: z.number().positive().max(300),
    testFlowGpm: z.number().positive().max(20000),
    allowableLeakageGalPer10Min: z.number().nonnegative().max(200).default(10),
    additionalFlowTests: z.array(FlowTestPointSchema).optional(),
  }),
]);
export type WaterSupplySpec = z.infer<typeof WaterSupplySpecSchema>;

export const StandpipeSpecSchema = z.object({
  enabled: z.boolean(),
  standpipeCount: z.number().int().nonnegative().max(20),
  standpipeClass: z.enum(["CLASS_I", "CLASS_III"]).optional(),
  fullySprinklered: z.boolean().optional(),
  topOutletResidualPsi: z.number().positive().max(175).default(100),
  standpipeRiserNominalIn: NominalPipeSizeSchema.optional(),
  topOutletElevFt: z.number().nonnegative().max(1000).optional(),
});
export type StandpipeSpec = z.infer<typeof StandpipeSpecSchema>;

export const SuctionAndTankSpecSchema = z.object({
  suctionPipeLengthFt: z.number().positive().max(500).default(25),
  suctionNominalIn: Nfpa20NominalPipeSizeSchema.optional(),
  staticLiftFt: z.number().min(-30).max(150).default(4), // > 0 flooded suction head, < 0 suction lift
  vaporPressurePsi: z.number().nonnegative().max(14.0).default(0.5),
  barometricPressurePsi: z.number().positive().max(20.0).default(14.7),
  npshRequiredFtOverride: z.number().positive().max(60).optional(),
  tankFreeboardPct: z.number().min(0).max(50).default(10),
  tankAspectRatio: z.number().min(1.0).max(5.0).optional(),
  tankEffectiveDepthFt: z.number().positive().max(50).optional(),
});
export type SuctionAndTankSpec = z.infer<typeof SuctionAndTankSpecSchema>;

export const FluidSpecSchema = z.object({
  presetId: FluidPresetIdSchema.optional(),
  fluidType: z.enum(["WATER", "GLYCERIN", "PROPYLENE_GLYCOL", "CUSTOM"]).default("WATER"),
  densityLbPerFt3: z.number().positive().max(150).default(62.4),
  dynamicViscosityCp: z.number().positive().max(500).default(1.0),
  antifreezeVolumeGal: z.number().nonnegative().max(50000).default(0),
});
export type FluidSpec = z.infer<typeof FluidSpecSchema>;

export const ProjectInputSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  standardsEdition: z
    .literal("NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019")
    .default("NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019"),
  projectMeta: z
    .object({
      title: z.string().min(1).max(120).default("Untitled AFSS Feasibility Study"),
      preparedByPme: z.string().max(120).default(""),
      prcLicenseNo: z.string().max(40).default(""),
      rirrOccupancyCode: z.string().optional(),
      buildingStoreys: z.number().int().positive().max(150).optional(),
    })
    .default({
      title: "Untitled AFSS Feasibility Study",
      preparedByPme: "",
      prcLicenseNo: "",
    }),
  // Input Level 1
  hazardClass: HazardClassSchema,
  systemType: z.enum(["wet", "dry"]).default("wet"),
  isQuickResponse: z.boolean().default(false),
  isSlopedCeilingOver2In12: z.boolean().default(false),
  ceilingHeightFt: z.number().positive().max(200).optional(), // Required when isQuickResponse=true
  maxAmbientCeilingTempF: z.number().min(32).max(400).optional(), // Tier 3 Recommender Matrix (GM-41)
  ceilingConstruction: CeilingConstructionSchema.optional(), // Tier 3 Recommender Matrix (GM-41)
  network: NetworkSpecSchema,
  supply: WaterSupplySpecSchema,
  // Input Level 2 & 3 Overrides & Heuristics
  layout: z.enum(["tree", "gridded"]).default("tree"), // Tier 4 Forward Hook
  frictionModel: z.enum(["hazen-williams", "darcy-weisbach"]).default("hazen-williams"), // Tier 2 (GM-32)
  includeVelocityPressure: z.boolean().default(false), // Tier 2 (GM-33)
  sprinklerCurveMode: SprinklerCurveModeSchema.optional(), // Tier 2 (GM-35), default STANDARD_SPRAY
  residentialCompartmentHeads: z.number().int().min(1).max(4).optional(), // Tier 2 (GM-35), default 4
  autoSizeUnlockedEdges: z.boolean().optional(), // Tier 2 (GM-33), default false
  riserValveIds: z.array(ValveAssemblyIdSchema).optional(), // Tier 2 (GM-30), default []
  riserCustomValveLossPsi: z.number().nonnegative().max(100).optional(), // Tier 2 (GM-30)
  hasUnsprinkleredCombustibleConcealedSpace: z.boolean().default(false),
  hasListedNitrogenGenerator98Pct: z.boolean().default(false),
  kFactor: KFactorSchema.default(5.6),
  pipeMaterialId: PipeMaterialIdSchema.default("BLACK_STEEL_SCH40"),
  cFactorOverride: z.number().int().min(60).max(160).optional(),
  designDensityGpmPerFt2Override: z.number().min(0.05).max(1.0).optional(),
  baseDesignAreaFt2Override: z.number().min(500).max(10000).optional(),
  totalHoseAllowanceGpmOverride: z.number().nonnegative().max(2000).optional(),
  insideHoseAllowanceGpm: InsideHoseGpmSchema.default(0),
  pumpFeedsOutsideHose: z.boolean().default(true),
  durationMinutesOverride: DurationMinutesSchema.optional(),
  heuristics: z
    .object({
      fittingMultiplier: z.number().min(1.0).max(2.0).default(1.2),
      riserValveLossPsi: z.number().nonnegative().max(50).default(10.0),
      safetyMarginMode: z.enum(["AUTO_MAX_10PSI_10PCT", "FIXED_PSI"]).default("AUTO_MAX_10PSI_10PCT"),
      customSafetyMarginPsi: z.number().nonnegative().max(100).default(10.0),
      velocityCautionFtPerSec: z.number().positive().default(20.0),
      velocityCriticalFtPerSec: z.number().positive().default(32.0),
    })
    .default({
      fittingMultiplier: 1.2,
      riserValveLossPsi: 10.0,
      safetyMarginMode: "AUTO_MAX_10PSI_10PCT",
      customSafetyMarginPsi: 10.0,
      velocityCautionFtPerSec: 20.0,
      velocityCriticalFtPerSec: 32.0,
    }),
  // Tier 2 Equipment & Fluid Specs (GM-31, GM-32, GM-34)
  standpipe: StandpipeSpecSchema.optional(),
  suction: SuctionAndTankSpecSchema.optional(),
  fluid: FluidSpecSchema.optional(),
});

export type ProjectInput = z.infer<typeof ProjectInputSchema>;
export type ProjectInputDraft = z.input<typeof ProjectInputSchema>;

export const GuardrailFlagSchema = z.object({
  code: z.string(),
  severity: z.enum(["BLOCK", "WARN", "INFO"]),
  title: z.string(),
  message: z.string(),
  citation: z.string(),
  remediation: z.string(),
});
export type GuardrailFlag = z.infer<typeof GuardrailFlagSchema>;

export const UnitCategorySchema = z.enum([
  "LENGTH_FT",
  "DIAMETER_IN",
  "AREA_FT2",
  "FLOW_GPM",
  "PRESSURE_PSI",
  "DENSITY_GPM_FT2",
  "K_FACTOR_US",
  "VELOCITY_FPS",
  "VOLUME_GAL",
  "DURATION_MIN",
  "MULTIPLIER",
  "ENUM_TEXT",
]);
export type UnitCategory = z.infer<typeof UnitCategorySchema>;

export const AssumptionRecordSchema = z.object({
  id: z.string(),
  kind: z.enum(["CODE_DEFAULT", "HEURISTIC", "USER_OVERRIDE"]),
  label: z.string(),
  rawValueUS: z.number().nullable(),
  unitCategory: UnitCategorySchema,
  textValue: z.string().optional(),
  citationOrReason: z.string(),
});
export type AssumptionRecord = z.infer<typeof AssumptionRecordSchema>;

export const HydraulicStepRowSchema = z.object({
  stepIndex: z.number().int().positive(),
  edgeId: z.string(),
  group: z.enum(["BRANCH", "CROSS_MAIN", "FEED_MAIN", "RISER"]),
  fromNodeId: z.string(),
  toNodeId: z.string(),
  elevFromFt: z.number(),
  elevToFt: z.number(),
  headOrBranchKFactor: z.number().nullable(),
  flowAddedGpm: z.number().nonnegative(),
  cumulativeFlowGpm: z.number().nonnegative(),
  nominalIn: NominalPipeSizeSchema,
  actualIdIn: z.number().positive(),
  cFactor: z.number().positive(),
  straightLengthFt: z.number().positive(),
  fittingEquivLengthFt: z.number().nonnegative(),
  fittingLengthSource: z.enum(["HEURISTIC_MULTIPLIER", "EXACT_TABLE", "NONE"]),
  totalLengthFt: z.number().positive(),
  frictionLossPerFtPsi: z.number().nonnegative(),
  segmentFrictionLossPsi: z.number().nonnegative(),
  valveLossPsi: z.number().nonnegative().optional(),
  valveCurveId: z.string().optional(),
  elevationLossPsi: z.number(),
  velocityFtPerSec: z.number().nonnegative(),
  velocityPressurePsi: z.number().nonnegative(),
  velocityStatus: z.enum(["OK", "WARN_20", "WARN_32"]),
  upstreamTotalPressurePsi: z.number().positive(),
  upstreamNormalPressurePsi: z.number().positive(),
  downstreamTotalPressurePsi: z.number().positive(),
});
export type HydraulicStepRow = z.infer<typeof HydraulicStepRowSchema>;

export const PipeScheduleRowSchema = z.object({
  group: z.enum(["BRANCH", "CROSS_MAIN", "FEED_MAIN", "RISER", "PUMP_SUCTION", "PUMP_DISCHARGE"]),
  segmentLabel: z.string(),
  recommendedNominalIn: Nfpa20NominalPipeSizeSchema,
  actualNominalIn: Nfpa20NominalPipeSizeSchema,
  isOverridden: z.boolean(),
  designFlowGpm: z.number().nonnegative(),
  velocityFtPerSec: z.number().nonnegative(),
  limitFtPerSec: z.number().positive(),
  status: z.enum(["OK", "WARN_20", "WARN_32", "WARN_SUCTION_15"]),
});
export type PipeScheduleRow = z.infer<typeof PipeScheduleRowSchema>;

export const ValveLossBreakdownItemSchema = z.object({
  location: z.string(),
  valveId: z.string(),
  label: z.string(),
  nominalIn: NominalPipeSizeSchema,
  flowGpm: z.number().nonnegative(),
  lossPsi: z.number().nonnegative(),
});
export type ValveLossBreakdownItem = z.infer<typeof ValveLossBreakdownItemSchema>;

export const AutoSizerResizedEdgeSchema = z.object({
  edgeId: z.string(),
  group: z.enum(["BRANCH", "CROSS_MAIN", "FEED_MAIN", "RISER"]),
  fromNominalIn: NominalPipeSizeSchema,
  toNominalIn: NominalPipeSizeSchema,
  velocityFtPerSec: z.number().nonnegative(),
});
export type AutoSizerResizedEdge = z.infer<typeof AutoSizerResizedEdgeSchema>;

export const ReducerCalloutSchema = z.object({
  nodeId: z.string(),
  fromEdgeId: z.string(),
  toEdgeId: z.string(),
  fromNominalIn: NominalPipeSizeSchema,
  toNominalIn: NominalPipeSizeSchema,
  kind: z.enum(["CONCENTRIC", "ECCENTRIC"]),
  label: z.string(),
});
export type ReducerCallout = z.infer<typeof ReducerCalloutSchema>;

export const DetectedEdgeFittingsSchema = z.object({
  edgeId: z.string(),
  fittings: z.array(FittingCountSchema),
  angleDeg: z.number().nonnegative().optional(),
});
export type DetectedEdgeFittings = z.infer<typeof DetectedEdgeFittingsSchema>;

export const CanvasEquipmentSummarySchema = z.object({
  standpipeOutletIds: z.array(z.string()),
  pumpRoomNodeIds: z.array(z.string()),
  cisternNodeIds: z.array(z.string()),
  riserDropEdges: z.array(
    z.object({
      edgeId: z.string(),
      fromNodeId: z.string(),
      toNodeId: z.string(),
      deltaZFt: z.number(),
      length3DFt: z.number(),
    }),
  ),
});
export type CanvasEquipmentSummary = z.infer<typeof CanvasEquipmentSummarySchema>;

export const AFSSResultSchema = z.object({
  schemaVersion: SchemaVersionSchema,
  engineVersion: z.string(),
  standardsEditionHash: z.string(),
  inputHash: z.string(),
  status: z.enum(["OK", "WARN", "BLOCK"]),
  positioningBanner: z.enum([
    "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT",
  ]),
  flags: z.array(GuardrailFlagSchema),
  assumptions: z.array(AssumptionRecordSchema),
  citationsUsed: z.array(
    z.object({
      standard: z.string(),
      clause: z.string(),
      description: z.string(),
      verified: z.boolean(),
    }),
  ),
  payload: z
    .object({
      remoteArea: z.object({
        baseAreaFt2: z.number(),
        dryMultiplier: z.number(),
        slopeMultiplier: z.number(),
        qrReductionPct: z.number(),
        finalAreaFt2: z.number(),
        designDensityGpmPerFt2: z.number(),
        spacingAlongBranchFt: z.number(),
        spacingBetweenBranchesFt: z.number(),
        coveragePerHeadFt2: z.number(),
        totalOperatingHeadsN: z.number().int(),
        headsPerBranchNb: z.number().int(),
        activeBranchLines: z.number().int(),
        remoteHeadFlowGpm: z.number(),
        remoteHeadPressurePsi: z.number(),
        sprinklerCurveMode: SprinklerCurveModeSchema.optional(),
      }),
      demand: z.object({
        sprinklerFlowGpm: z.number(),
        insideHoseGpm: z.number(),
        outsideHoseGpm: z.number(),
        totalHoseGpm: z.number(),
        riserBaseFlowGpm: z.number(),
        pumpDemandFlowGpm: z.number(),
        tankDemandFlowGpm: z.number(),
        systemDemandPressurePsi: z.number(),
        safetyMarginPsi: z.number(),
        staticElevationLossPsi: z.number(),
        riserValveAllowancePsi: z.number(),
        durationMinutes: z.number(),
      }),
      equipment: z.object({
        firePumpRequired: z.boolean(),
        isBoosterOnMunicipal: z.boolean(),
        ratedFlowGpm: z.number(),
        ratedNetPressurePsi: z.number(),
        churnNetPressurePsi: z.number(),
        churnTotalDischargePressurePsi: z.number(),
        exceeds175PsiStandardRating: z.boolean(),
        overload150FlowGpm: z.number(),
        overload150NetPressurePsi: z.number(),
        minSuctionPipeNominalIn: Nfpa20NominalPipeSizeSchema,
        minDischargePipeNominalIn: Nfpa20NominalPipeSizeSchema,
        suctionVelocityAt150PctFtPerSec: z.number(),
        jockeyFlowGpm: z.number(),
        jockeyAdvisory1PctGpm: z.number(),
        jockeyStopPsi: z.number(),
        jockeyStartPsi: z.number(),
        firePumpStartPsi: z.number(),
        tankEffectiveVolumeGal: z.number(),
        recommendedRiserNominalIn: NominalPipeSizeSchema,
        recommendedFeedMainNominalIn: NominalPipeSizeSchema,
        recommendedCrossMainNominalIn: NominalPipeSizeSchema,
        municipalEvaluation: z
          .object({
            availablePressureAtDemandPsi: z.number(),
            cushionPsi: z.number(),
            passesWithMargin: z.boolean(),
            testCount: z.number().int().positive().optional(),
            governingTestIndex: z.number().int().nonnegative().optional(),
          })
          .nullable(),
      }),
      curves: z.object({
        systemDemandPoints: z.array(z.object({ flowGpm: z.number(), pressurePsi: z.number() })),
        supplyPoints: z.array(z.object({ flowGpm: z.number(), pressurePsi: z.number() })),
      }),
      hydraulicSteps: z.array(HydraulicStepRowSchema),
      pipeSchedule: z.array(PipeScheduleRowSchema),
      standpipeDemand: z
        .object({
          standpipeCount: z.number().int().nonnegative(),
          standpipeClass: z.enum(["CLASS_I", "CLASS_III"]),
          fullySprinklered: z.boolean(),
          topOutletElevFt: z.number().nonnegative(),
          standpipeStaticLossPsi: z.number().nonnegative(),
          standpipeFrictionLossPsi: z.number().nonnegative(),
          requiredBasePressurePsi: z.number().nonnegative(),
          totalStandpipeFlowGpm: z.number().nonnegative(),
          requiredTopOutletPressurePsi: z.number().nonnegative(),
          governsOverSprinkler: z.boolean(),
          combinedPumpFlowGpm: z.number().nonnegative(),
          combinedDemandPressurePsi: z.number().nonnegative(),
          durationMinutes: z.number().positive(),
        })
        .optional(),
      npshEvaluation: z
        .object({
          npshAvailableFt: z.number(),
          npshRequiredFt: z.number().nonnegative(),
          npshMarginFt: z.number(),
          suctionFrictionLossFt: z.number().nonnegative(),
          staticHeadFt: z.number(),
          cavitationRisk: z.boolean(),
        })
        .optional(),
      cisternDimensions: z
        .object({
          effectiveVolumeGal: z.number().nonnegative(),
          grossVolumeGal: z.number().nonnegative(),
          lengthFt: z.number().positive(),
          widthFt: z.number().positive(),
          effectiveDepthFt: z.number().positive(),
          freeboardFt: z.number().nonnegative(),
          deadZoneFt: z.number().nonnegative(),
          totalDepthFt: z.number().positive(),
          aspectRatio: z.number().positive(),
          vortexPlateMinWidthIn: z.number().positive(),
        })
        .optional(),
      valveLosses: z
        .object({
          source: z.enum(["HEURISTIC", "VALVE_CURVE"]),
          totalValveLossPsi: z.number().nonnegative(),
          items: z.array(ValveLossBreakdownItemSchema),
        })
        .optional(),
      autoSizerSummary: z
        .object({
          enabled: z.boolean(),
          iterations: z.number().int().nonnegative(),
          converged: z.boolean(),
          resizedEdges: z.array(AutoSizerResizedEdgeSchema),
        })
        .optional(),
      sprinklerRecommendation: z
        .object({
          recommendedType: z.enum(["STANDARD_SPRAY", "QUICK_RESPONSE", "EXTENDED_COVERAGE", "CMSA", "ESFR"]),
          recommendedKFactor: KFactorSchema,
          temperatureRatingF: z.number(),
          temperatureClass: z.enum(["ORDINARY", "INTERMEDIATE", "HIGH", "EXTRA_HIGH"]).optional(),
          orientation: z.enum(["PENDENT", "UPRIGHT", "SIDEWALL"]),
          rationale: z.string().optional(),
          tier4Advisory: z.boolean().optional(),
        })
        .optional(),
      spatialViolations: z
        .array(
          z.object({
            elementId: z.string(),
            ruleCode: z.string(),
            message: z.string(),
            severity: z.enum(["WARN", "ERROR"]).optional(),
            citation: z.string().optional(),
            actualValueFt: z.number().optional(),
            limitValueFt: z.number().optional(),
          }),
        )
        .optional(),
      reducerCallouts: z.array(ReducerCalloutSchema).optional(),
      autoDetectedFittings: z.array(DetectedEdgeFittingsSchema).optional(),
      canvasEquipmentSummary: CanvasEquipmentSummarySchema.optional(),
    })
    .nullable(),
});

export type AFSSResult = z.infer<typeof AFSSResultSchema>;
