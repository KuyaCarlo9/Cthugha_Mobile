import { z } from "zod";

export const HazardClassSchema = z.enum([
  "LH",
  "OH1",
  "OH2",
  "EH1",
  "EH2",
  "STORAGE_OVER_12FT", // Triggers deterministic BLOCK in Tier 1 (GM-20)
]);
export type HazardClass = z.infer<typeof HazardClassSchema>;

export const PipeMaterialIdSchema = z.enum([
  "BLACK_STEEL_SCH40",
  "BLACK_STEEL_SCH10",
  "GALV_STEEL_SCH40",
  "CPVC_SDR13_5",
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

// Forward Hook: Tier 2/3 2.5D Graph Node, Edge & Boundary Schemas (GM-25, HOOK-01, HOOK-02)
export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["SPRINKLER", "JUNCTION", "RISER_TOP", "RISER_BASE", "SUPPLY", "STANDPIPE_OUTLET", "HYDRANT"]),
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
  fittings: z.array(FittingCountSchema).default([]),
  valveCurveId: z.string().optional(),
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
    kind: z.literal("graph"), // Tier 2 / Tier 3 Forward Hook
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
    additionalFlowTests: z.array(FlowTestPointSchema).optional(), // Tier 2 multi-test hook
  }),
]);
export type WaterSupplySpec = z.infer<typeof WaterSupplySpecSchema>;

export const ProjectInputSchema = z.object({
  schemaVersion: z.literal(1),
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
  network: NetworkSpecSchema,
  supply: WaterSupplySpecSchema,
  // Input Level 2 & 3 Overrides & Heuristics
  layout: z.enum(["tree", "gridded"]).default("tree"), // Tier 4 Forward Hook
  frictionModel: z.enum(["hazen-williams", "darcy-weisbach"]).default("hazen-williams"), // Tier 2 Hook
  includeVelocityPressure: z.boolean().default(false), // Tier 2 Hook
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
  // Tier 2 Forward Hooks (HOOK-03)
  standpipe: z
    .object({
      enabled: z.boolean(),
      standpipeCount: z.number().int().nonnegative(),
      topOutletResidualPsi: z.number().positive().default(100),
    })
    .optional(),
  suction: z
    .object({
      suctionPipeLengthFt: z.number().positive(),
      suctionNominalIn: Nfpa20NominalPipeSizeSchema,
      staticLiftFt: z.number(),
      vaporPressurePsi: z.number().nonnegative().default(0.5),
      barometricPressurePsi: z.number().positive().default(14.7),
      tankFreeboardPct: z.number().min(0).max(50).default(10),
    })
    .optional(),
  fluid: z
    .object({
      fluidType: z.enum(["WATER", "GLYCERIN", "PROPYLENE_GLYCOL"]).default("WATER"),
      densityLbPerFt3: z.number().positive().default(62.4),
      dynamicViscosityCp: z.number().positive().default(1.0),
      antifreezeVolumeGal: z.number().nonnegative().default(0),
    })
    .optional(),
});

export type ProjectInput = z.infer<typeof ProjectInputSchema>;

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

export const AFSSResultSchema = z.object({
  schemaVersion: z.literal(1),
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
          totalStandpipeFlowGpm: z.number(),
          requiredTopOutletPressurePsi: z.number(),
          governsOverSprinkler: z.boolean(),
        })
        .optional(),
      npshEvaluation: z
        .object({
          npshAvailableFt: z.number(),
          cavitationRisk: z.boolean(),
        })
        .optional(),
      sprinklerRecommendation: z
        .object({
          recommendedType: z.enum(["STANDARD_SPRAY", "QUICK_RESPONSE", "EXTENDED_COVERAGE", "CMSA", "ESFR"]),
          recommendedKFactor: KFactorSchema,
          temperatureRatingF: z.number(),
          orientation: z.enum(["PENDENT", "UPRIGHT", "SIDEWALL"]),
        })
        .optional(),
      spatialViolations: z
        .array(
          z.object({
            elementId: z.string(),
            ruleCode: z.string(),
            message: z.string(),
          }),
        )
        .optional(),
    })
    .nullable(),
});

export type AFSSResult = z.infer<typeof AFSSResultSchema>;
