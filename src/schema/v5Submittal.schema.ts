import { z } from "zod";

export const FloorLevelKindSchema = z.enum(["BASEMENT", "MAIN", "MEZZANINE", "ROOF"]);
export type FloorLevelKind = z.infer<typeof FloorLevelKindSchema>;

export const FloorLevelSpecSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: FloorLevelKindSchema,
  slabElevationFt: z.number().finite(),
  floorToFloorHeightFt: z.number().positive(),
  sortOrder: z.number().int(),
});
export type FloorLevelSpec = z.infer<typeof FloorLevelSpecSchema>;

export const RoomSprinklerTypeSchema = z.enum(["PENDENT", "UPRIGHT", "SIDEWALL", "CONCEALED", "EXCLUDED"]);
export type RoomSprinklerType = z.infer<typeof RoomSprinklerTypeSchema>;

export const ProgramPhaseInputSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  durationDays: z.number().int().positive(),
  weightPct: z.number().min(0).max(100),
});
export type ProgramPhaseInput = z.infer<typeof ProgramPhaseInputSchema>;

export const SubmittalCurrencySchema = z.enum(["PHP", "USD"]);
export type SubmittalCurrency = z.infer<typeof SubmittalCurrencySchema>;

export const CanvasEquipmentMarkerKindSchema = z.enum(["FDC_SIAMESE", "FCV_ASSEMBLY", "TEST_DRAIN"]);
export type CanvasEquipmentMarkerKind = z.infer<typeof CanvasEquipmentMarkerKindSchema>;

export const CanvasEquipmentMarkerSchema = z.object({
  id: z.string().min(1),
  kind: CanvasEquipmentMarkerKindSchema,
  floorId: z.string().min(1),
  xFt: z.number().finite(),
  yFt: z.number().finite(),
  label: z.string().min(1),
  nominalIn: z.string().optional(),
  remarks: z.string().optional(),
});
export type CanvasEquipmentMarker = z.infer<typeof CanvasEquipmentMarkerSchema>;

export const BlueprintLayerTogglesSchema = z.object({
  showDimensions: z.boolean().default(true),
  showPipeSizes: z.boolean().default(true),
  showHangers: z.boolean().default(true),
  showCoverage: z.boolean().default(false),
});
export type BlueprintLayerToggles = z.infer<typeof BlueprintLayerTogglesSchema>;

export const SubmittalPackageConfigSchema = z.object({
  currency: SubmittalCurrencySchema.default("PHP"),
  ownerName: z.string().default(""),
  projectLocation: z.string().default(""),
  generalNotesPage1: z.array(z.string()).default([]),
  generalNotesPage2: z.array(z.string()).default([]),
  unitPriceOverrides: z.record(z.string(), z.number().nonnegative()).default({}),
  programStartDateIso: z.string().default(""),
  programPhases: z.array(ProgramPhaseInputSchema).default([]),
  canvasEquipment: z.array(CanvasEquipmentMarkerSchema).optional(),
  blueprintLayers: BlueprintLayerTogglesSchema.optional(),
});
export type SubmittalPackageConfig = z.infer<typeof SubmittalPackageConfigSchema>;

export const ZoneComparisonRowSchema = z.object({
  zoneKey: z.string(),
  floorId: z.string(),
  floorName: z.string(),
  hazardClass: z.string(),
  roomIds: z.array(z.string()),
  roomNames: z.array(z.string()),
  maxSprinklerElevFt: z.number(),
  roomCount: z.number().int().nonnegative(),
  headCountEstimate: z.number().int().nonnegative(),
  designDensityGpmPerFt2: z.number().positive(),
  designAreaFt2: z.number().positive(),
  requiredFlowGpm: z.number().nonnegative(),
  requiredPressurePsi: z.number().nonnegative(),
  demandIndex: z.number().nonnegative(),
  isGoverning: z.boolean(),
  citation: z.string(),
});
export type ZoneComparisonRow = z.infer<typeof ZoneComparisonRowSchema>;

export const HighCeilingAlertSchema = z.object({
  roomId: z.string(),
  roomLabel: z.string(),
  floorName: z.string(),
  ceilingHeightFt: z.number().positive(),
  severity: z.enum(["WARN", "BLOCK"]),
  message: z.string(),
  citation: z.string(),
});
export type HighCeilingAlert = z.infer<typeof HighCeilingAlertSchema>;

export const FloorSummaryRowSchema = z.object({
  floorId: z.string(),
  floorName: z.string(),
  kind: FloorLevelKindSchema,
  slabElevationFt: z.number(),
  roomCount: z.number().int().nonnegative(),
  excludedRoomCount: z.number().int().nonnegative(),
  estimatedHeadCount: z.number().int().nonnegative(),
  maxCeilingHeightFt: z.number().nonnegative(),
});
export type FloorSummaryRow = z.infer<typeof FloorSummaryRowSchema>;

export const MultiFloorEnvelopeResultSchema = z.object({
  governingZoneKey: z.string().nullable(),
  governingFloorId: z.string().nullable(),
  governingHazardClass: z.string().nullable(),
  governingReason: z.string(),
  totalRooms: z.number().int().nonnegative(),
  excludedRooms: z.number().int().nonnegative(),
  zoneComparisons: z.array(ZoneComparisonRowSchema),
  floorSummaries: z.array(FloorSummaryRowSchema),
  highCeilingAlerts: z.array(HighCeilingAlertSchema),
});
export type MultiFloorEnvelopeResult = z.infer<typeof MultiFloorEnvelopeResultSchema>;

export const EquipmentScheduleRowSchema = z.object({
  itemCode: z.string(),
  category: z.string(),
  description: z.string(),
  specification: z.string(),
  quantity: z.number().nonnegative(),
  unit: z.string(),
  remarks: z.string(),
});
export type EquipmentScheduleRow = z.infer<typeof EquipmentScheduleRowSchema>;

export const PricedBoqLineSchema = z.object({
  itemCode: z.string(),
  category: z.string(),
  description: z.string(),
  specification: z.string(),
  quantity: z.number().nonnegative(),
  unit: z.string(),
  unitPrice: z.number().nonnegative(),
  amount: z.number().nonnegative(),
  isOverridden: z.boolean(),
});
export type PricedBoqLine = z.infer<typeof PricedBoqLineSchema>;

export const PricedBoqResultSchema = z.object({
  currency: SubmittalCurrencySchema,
  usdPerPhpRate: z.number().positive(),
  source: z.literal("heuristic"),
  lines: z.array(PricedBoqLineSchema),
  materialSubtotal: z.number().nonnegative(),
  laborMobilizationAmount: z.number().nonnegative(),
  overheadContingencyAmount: z.number().nonnegative(),
  grandTotal: z.number().nonnegative(),
});
export type PricedBoqResult = z.infer<typeof PricedBoqResultSchema>;

export const ProgramOfWorksPhaseSchema = z.object({
  id: z.string(),
  title: z.string(),
  startDay: z.number().int().nonnegative(),
  durationDays: z.number().int().positive(),
  endDay: z.number().int().positive(),
  weightPct: z.number().min(0).max(100),
  startDateIso: z.string().optional(),
  endDateIso: z.string().optional(),
});
export type ProgramOfWorksPhase = z.infer<typeof ProgramOfWorksPhaseSchema>;

export const ProgramOfWorksResultSchema = z.object({
  totalDurationDays: z.number().int().positive(),
  startDateIso: z.string(),
  phases: z.array(ProgramOfWorksPhaseSchema),
  basisNote: z.string(),
});
export type ProgramOfWorksResult = z.infer<typeof ProgramOfWorksResultSchema>;
