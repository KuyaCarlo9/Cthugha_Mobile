import { generateNfpa13AutoLayout } from "../features/canvas/autoLayoutGenerator";
import { upsizeHighVelocityGraphEdges } from "../features/canvas/autoUpsizePipes";
import { generateMultiFloorAutoLayout } from "../features/canvas/multiFloorAutoLayout";
import {
  computePolygonBounds,
  rotatePolygonVertices,
  translatePolygonVertices,
} from "../features/canvas/svgPointerMath";
import { create } from "zustand";
import fluidsCatalog from "../data/catalogs/fluids.json";
import pipesCatalog from "../data/catalogs/pipes.json";
import nfpa13Data from "../data/standards/nfpa13-2022.json";
import ra9514Data from "../data/standards/ra9514-rirr-2019.json";
import {
  compute3DSegmentLengthFt,
  computeRemoteAreaGeometry,
  evaluateMultiFloorEnvelope,
  materializeNetwork,
  solve,
} from "../engine/index";
import {
  type AFSSResult,
  type BlueprintLayerToggles,
  type CanvasEquipmentMarker,
  type CeilingConstruction,
  type DurationMinutes,
  type FittingCount,
  type FlowTestPoint,
  FlowTestPointSchema,
  type FluidPresetId,
  type FluidSpec,
  type GraphEdge,
  type GraphNode,
  type HazardClass,
  type HighRisePrvConfig,
  type InsideHoseGpm,
  type KFactor,
  type MultiPumpConfig,
  type NominalPipeSize,
  type PermitSubmittalConfig,
  type PipeMaterialId,
  type ProjectInput,
  ProjectInputSchema,
  type RoomPolygon,
  type SprinklerCurveMode,
  type StandpipeSpec,
  type StorageProtectionConfig,
  type SuctionAndTankSpec,
  SuctionAndTankSpecSchema,
  type ValveAssemblyId,
} from "../schema/afss.schema";
import { CURRENT_SCHEMA_VERSION, parseAndMigrateProjectInput } from "../schema/migrations/index";
import { defaultProjectLibrary, type SavedProjectRecord } from "../storage/projectLibrary";
import { type AppMode, createMobileAppSlice, type MobileAppSlice } from "./slices/mobileAppSlice";
import {
  clearModeDrafts,
  type FloorPlanDraftSnapshot,
  inferSavedProjectMode,
  loadFloorPlanDraft,
  loadQuickDraft,
  saveFloorPlanDraft,
  saveQuickDraft,
} from "./slices/modeDraftPersistence";
import {
  createDefaultFloor1F,
  createMultiFloorRoomsSlice,
  type MultiFloorRoomsSlice,
} from "./slices/multiFloorRoomsSlice";
import {
  createSubmittalPackageSlice,
  getDefaultSubmittalPackage,
  type SubmittalPackageSlice,
} from "./slices/submittalPackageSlice";
import type { SolverWorkerRequest, SolverWorkerResponse } from "./solverWorker";

export const AFSS_STORAGE_KEY = "cthugha_afss_project_v1" as const;

export type DisplayUnitSystem = "SI" | "US";
export type InputReadiness = "READY" | "AWAITING_REQUIRED_INPUT";
export type MobileTab = "INPUTS" | "VERDICT";
export type Tier2Tab = "NETWORK" | "STANDPIPE" | "SUCTION" | "FLUID" | "CURVES";
export type Tier4Tab = "GRIDDED" | "STORAGE" | "MULTIPUMP" | "PERMIT" | "LIBRARY";
export type WorkspaceMode = "FORM_AND_VERDICT" | "CANVAS_25D";
export type CanvasTool =
  | "SELECT"
  | "ADD_SPRINKLER"
  | "ADD_JUNCTION"
  | "DRAW_PIPE"
  | "ADD_STANDPIPE"
  | "ADD_PUMP_ROOM"
  | "ADD_CISTERN";
export type CanvasSnapMode = "STANDARD" | "FINE" | "FREE";
export type CadModalKind = "NONE" | "ROOM_POLYLINE" | "ZONE_ASSEMBLY" | "LAYOUT_25D";
export type ZoneFootprintMode = "BOX" | "POLYLINE";

export interface ZoneCadMeta {
  footprintMode: ZoneFootprintMode;
  rotationDeg: number;
  floorElevFt: number;
  storageHeightFt: number;
}

export interface HeadCadMeta {
  orientationOverride?: "PENDENT" | "UPRIGHT" | "SIDEWALL";
  sidewallAzimuthDeg?: number;
  isStandbyHead?: boolean;
}

export interface GraphHistorySnapshot {
  nodes: GraphNode[];
  edges: GraphEdge[];
  boundaries?: RoomPolygon[];
  zoneCadMetaById?: Record<string, ZoneCadMeta>;
  headCadMetaById?: Record<string, HeadCadMeta>;
  canvasEquipment?: CanvasEquipmentMarker[];
  standpipe?: StandpipeSpec;
}

export interface CadModalRevertSnapshot {
  projectInput: ProjectInput;
  graphUndoStack: GraphHistorySnapshot[];
  graphRedoStack: GraphHistorySnapshot[];
  zoneCadMetaById: Record<string, ZoneCadMeta>;
  headCadMetaById: Record<string, HeadCadMeta>;
}

export interface AddZoneBoundaryOptions {
  label?: string;
  originXFt?: number;
  originYFt?: number;
  widthFt?: number;
  heightFt?: number;
  ceilingHeightFt?: number;
  floorElevFt?: number;
  storageHeightFt?: number;
}

export interface CanvasUnderlayState {
  name: string;
  dataUrl: string;
  opacity: number;
  scaleFtPerPx: number;
  offsetXFt: number;
  offsetYFt: number;
}

export interface IdealizedExtent {
  highestSprinklerElevFt: number;
  mainRunFt: number;
  spacingAlongBranchFt?: number;
  spacingBetweenBranchesFt?: number;
}

export interface MunicipalDraft {
  staticPressurePsi?: number;
  residualPressurePsi?: number;
  testFlowGpm?: number;
  additionalFlowTests?: FlowTestPoint[];
}

export type PipeGroupKey = "branchNominalIn" | "crossMainNominalIn" | "feedMainNominalIn" | "riserNominalIn";

export interface AFSSStoreState extends MobileAppSlice, MultiFloorRoomsSlice, SubmittalPackageSlice {
  projectInput: ProjectInput;
  displayUnitSystem: DisplayUnitSystem;
  supplyMode: "PUMP_AND_TANK" | "MUNICIPAL";
  municipalDraft: MunicipalDraft;
  pumpMinSuctionDraftPsi: number;
  inputReadiness: InputReadiness;
  missingFields: string[];
  lastResult: AFSSResult;
  isSolvingBackground: boolean;
  activeMobileTab: MobileTab;
  isL2DrawerOpen: boolean;
  isL3ExpertOpen: boolean;
  isTier2DrawerOpen: boolean;
  activeTier2Tab: Tier2Tab;
  isTier4DrawerOpen: boolean;
  activeTier4Tab: Tier4Tab;
  savedProjects: SavedProjectRecord[];
  activeSavedProjectId: string | null;
  graphUndoStack: GraphHistorySnapshot[];
  graphRedoStack: GraphHistorySnapshot[];
  activeCadModal: CadModalKind;
  activeBoundaryId: string | null;
  zoneCadMetaById: Record<string, ZoneCadMeta>;
  headCadMetaById: Record<string, HeadCadMeta>;
  modalRevertSnapshot: CadModalRevertSnapshot | null;
  lastIdealizedExtent: IdealizedExtent;
  isRirrModalOpen: boolean;
  overrideCount: number;
  workspaceMode: WorkspaceMode;
  canvasTool: CanvasTool;
  selectedCanvasNodeId: string | null;
  selectedCanvasEdgeId: string | null;
  canvasSnapMode: CanvasSnapMode;
  canvasShowFlowArrows: boolean;
  canvasShowPipeLabels: boolean;
  canvasShowSpatialFlags: boolean;
  canvasShowCoverage: boolean;
  canvasUnderlay: CanvasUnderlayState | null;

  // Primary Actions (per specification)
  setDisplayUnitSystem: (sys: DisplayUnitSystem) => void;
  setHazardClass: (hazardClass: HazardClass) => void;
  setSystemType: (systemType: "wet" | "dry") => void;
  setQuickResponse: (isQuickResponse: boolean) => void;
  setSlopedCeiling: (isSlopedCeilingOver2In12: boolean) => void;
  setCeilingHeightFt: (heightFt?: number) => void;
  setHighestSprinklerElevFt: (elevFt: number) => void;
  setMainRunFt: (runFt: number) => void;
  setWaterSupplyMode: (mode: "PUMP_AND_TANK" | "MUNICIPAL") => void;
  setMunicipalTestData: (data: Partial<MunicipalDraft>) => void;
  setKFactor: (kFactor: KFactor) => void;
  setSpacingFt: (spacingAlongBranchFt?: number, spacingBetweenBranchesFt?: number) => void;
  setBuildingStoreys: (storeys?: number) => void;
  setPipeMaterialId: (materialId: PipeMaterialId) => void;
  setDesignDensityOverride: (densityGpmPerFt2?: number) => void;
  setBaseAreaOverride: (areaFt2?: number) => void;
  setTotalHoseOverride: (hoseGpm?: number) => void;
  setInsideHoseGpm: (insideHoseGpm: InsideHoseGpm) => void;
  setPumpFeedsOutsideHose: (pumpFeedsOutsideHose: boolean) => void;
  setDurationOverride: (durationMin?: DurationMinutes) => void;
  setHeuristic: {
    <K extends keyof ProjectInput["heuristics"]>(key: K, value: ProjectInput["heuristics"][K]): void;
    (patch: Partial<ProjectInput["heuristics"]>): void;
  };
  setMinSuctionPressurePsi: (psi: number) => void;
  setAllowableLeakageGalPer10Min: (galPer10Min: number) => void;
  setPipeGroupOverride: (group: PipeGroupKey, nominalIn?: NominalPipeSize) => void;
  setCFactorOverride: (cFactor?: number) => void;
  setNitrogenGenerator: (enabled: boolean) => void;
  setConcealedSpace: (enabled: boolean) => void;
  setProjectMeta: (meta: Partial<ProjectInput["projectMeta"]>) => void;
  applyRirrOccupancySelection: (occupancyCode: string) => void;
  setActiveMobileTab: (tab: MobileTab) => void;
  setL2DrawerOpen: (isOpen: boolean) => void;
  setL3ExpertOpen: (isOpen: boolean) => void;
  setRirrModalOpen: (isOpen: boolean) => void;
  resetFieldToDefault: (fieldKey: string) => void;
  resetAllToDefaults: () => void;
  loadProjectInput: (input: ProjectInput) => void;

  // Tier 2 Exact-Network & Equipment Actions (GM-29..GM-36)
  setTier2DrawerOpen: (isOpen: boolean) => void;
  toggleTier2Drawer: () => void;
  setActiveTier2Tab: (tab: Tier2Tab) => void;
  seedGraphFromIdealizedTree: () => void;
  resetNetworkToIdealizedTree: () => void;
  resetToIdealizedTree: () => void;
  updateGraphEdge: (edgeId: string, patch: Partial<GraphEdge>) => void;
  addGraphEdgeFitting: (edgeId: string, fittingType: FittingCount["type"], countDelta?: number) => void;
  addEdgeFitting: (edgeId: string, fittingType: FittingCount["type"], countDelta?: number) => void;
  clearGraphEdgeFittings: (edgeId: string) => void;
  clearEdgeFittings: (edgeId: string) => void;
  setAutoSizeUnlockedEdges: (enabled: boolean) => void;
  upsizeHighVelocityPipes: () => { resizedCount: number; passes: number };
  setRiserValveIds: (ids: ValveAssemblyId[]) => void;
  toggleRiserValveId: (id: ValveAssemblyId) => void;
  setRiserCustomValveLossPsi: (psi?: number) => void;
  setStandpipeEnabled: (enabled: boolean) => void;
  setStandpipeConfig: (patch: Partial<StandpipeSpec> | undefined) => void;
  setSuctionConfig: (patch: Partial<SuctionAndTankSpec> | undefined) => void;
  clearSuctionConfig: () => void;
  setFluidPreset: (presetId: FluidPresetId, customPatch?: Partial<FluidSpec>) => void;
  selectFluidPreset: (presetId: FluidPresetId, customPatch?: Partial<FluidSpec>) => void;
  setFluidCustom: (patch: Partial<FluidSpec>) => void;
  setFluidConfig: (patch: Partial<FluidSpec>) => void;
  setFrictionModel: (model: "hazen-williams" | "darcy-weisbach") => void;
  setIncludeVelocityPressure: (enabled: boolean) => void;
  setSprinklerCurveMode: (mode: SprinklerCurveMode, residentialCompartmentHeads?: number) => void;
  setResidentialCompartmentHeads: (count: number) => void;
  setAdditionalFlowTests: (tests: FlowTestPoint[]) => void;
  addAdditionalFlowTest: (test?: Partial<FlowTestPoint>) => void;
  updateAdditionalFlowTest: (index: number, patch: Partial<FlowTestPoint>) => void;
  addMunicipalFlowTest: (test?: Partial<FlowTestPoint>) => void;
  updateMunicipalFlowTest: (index: number, patch: Partial<FlowTestPoint>) => void;
  removeAdditionalFlowTest: (index: number) => void;
  removeMunicipalFlowTest: (index: number) => void;

  // Tier 3 2.5D Layout Canvas & Recommender Matrix Actions (GM-37..GM-42)
  setWorkspaceMode: (mode: WorkspaceMode) => void;
  openIn25DCanvas: () => void;
  setCanvasTool: (tool: CanvasTool) => void;
  setSelectedCanvasNodeId: (nodeId: string | null) => void;
  setSelectedCanvasEdgeId: (edgeId: string | null) => void;
  setCanvasSnapMode: (mode: CanvasSnapMode) => void;
  setCanvasOverlayToggles: (
    patch: Partial<{
      canvasShowFlowArrows: boolean;
      canvasShowPipeLabels: boolean;
      canvasShowSpatialFlags: boolean;
      canvasShowCoverage: boolean;
    }>,
  ) => void;
  setCanvasShowCoverage: (enabled: boolean) => void;
  toggleCanvasShowCoverage: () => void;
  setCanvasUnderlay: (underlay: CanvasUnderlayState | null) => void;
  pushCanvasUndoSnapshot: () => void;
  openCadModal: (modal: Exclude<CadModalKind, "NONE">, boundaryId?: string) => void;
  closeCadModal: () => void;
  revertCadModalChanges: () => boolean;
  setActiveBoundaryId: (boundaryId: string | null) => void;
  setZoneFootprintMode: (boundaryId: string, mode: ZoneFootprintMode) => void;
  convertZonePolylineToBox: (boundaryId: string) => void;
  setCanvasBoundaryVertices: (boundaryId: string, verticesFt: Array<{ xFt: number; yFt: number }>) => void;
  addCanvasZoneBoundary: (opts?: AddZoneBoundaryOptions) => string | null;
  deleteCanvasZoneBoundary: (boundaryId: string) => boolean;
  translateCanvasBoundary: (boundaryId: string, dxFt: number, dyFt: number, recordUndo?: boolean) => void;
  rotateCanvasBoundary: (boundaryId: string, targetRotationDeg: number) => void;
  updateZoneCadMeta: (boundaryId: string, patch: Partial<ZoneCadMeta>) => void;
  updateHeadCadMeta: (nodeId: string, patch: Partial<HeadCadMeta>) => void;
  toggleStandbyHead: (nodeId: string) => void;
  isolateRemoteAreaByRadius: (targetHeadCount?: number) => number;
  restoreAllStandbyHeads: () => void;
  generateAutoLayoutAllZones: () => { headCount: number; edgeCount: number };
  generateAutoLayoutForZone: (boundaryId: string) => { headCount: number; edgeCount: number };
  addCanvasNode: (node: Omit<GraphNode, "id"> & { id?: string }) => string | null;
  moveCanvasNode: (nodeId: string, xFt: number, yFt: number, zFt?: number, deferSolve?: boolean) => void;
  flushDeferredCanvasSolve: () => void;
  updateCanvasNode: (nodeId: string, patch: Partial<GraphNode>) => void;
  deleteCanvasNode: (nodeId: string) => void;
  addCanvasEdge: (fromNodeId: string, toNodeId: string, partial?: Partial<GraphEdge>) => string | null;
  deleteCanvasEdge: (edgeId: string) => void;
  updateCanvasBoundary: (
    boundaryId: string,
    patch: {
      label?: string;
      originXFt?: number;
      originYFt?: number;
      widthFt?: number;
      heightFt?: number;
      ceilingHeightFt?: number;
    },
  ) => void;
  addDefaultCanvasBoundary: () => void;
  setMaxAmbientCeilingTempF: (tempF?: number) => void;
  setCeilingConstruction: (construction?: CeilingConstruction) => void;

  // Tier 4 Gridded Matrix, Storage, Multi-Pump/PRV, Permit Gate & Project Library Actions (GM-43..GM-48)
  setTier4DrawerOpen: (isOpen: boolean) => void;
  toggleTier4Drawer: () => void;
  setActiveTier4Tab: (tab: Tier4Tab) => void;
  setLayout: (layout: "tree" | "gridded") => void;
  setCostOptimizeGrid: (enabled: boolean) => void;
  setStorageConfig: (patch: Partial<StorageProtectionConfig> | undefined) => void;
  setMultiPumpConfig: (patch: Partial<MultiPumpConfig> | undefined) => void;
  setHighRisePrvConfig: (patch: Partial<HighRisePrvConfig> | undefined) => void;
  setPermitSubmittal: (patch: Partial<PermitSubmittalConfig> | undefined) => void;
  seedGriddedNetwork: () => void;
  applyPermitReadyPreset: () => void;
  undoCanvasGraphChange: () => boolean;
  redoCanvasGraphChange: () => boolean;
  refreshSavedProjects: () => Promise<SavedProjectRecord[]>;
  saveCurrentToLibrary: (title?: string, overwriteId?: string) => Promise<SavedProjectRecord>;
  loadSavedProject: (id: string) => Promise<boolean>;
  openSavedProjectInMatchingMode: (id: string) => Promise<boolean>;
  renameSavedProject: (id: string, newTitle: string) => Promise<SavedProjectRecord | null>;
  duplicateSavedProject: (id: string) => Promise<SavedProjectRecord | null>;
  deleteSavedProject: (id: string) => Promise<boolean>;

  // Compatibility aliases
  setSupplyMode: (mode: "PUMP_AND_TANK" | "MUNICIPAL") => void;
  setMunicipalField: (
    field: "staticPressurePsi" | "residualPressurePsi" | "testFlowGpm",
    value: number | undefined,
  ) => void;
  setSpacingAlongBranchFt: (sFt: number | undefined) => void;
  setSpacingBetweenBranchesFt: (lFt: number | undefined) => void;
  setBaseDesignAreaOverride: (areaFt2: number | undefined) => void;
  setInsideHoseAllowanceGpm: (hoseGpm: InsideHoseGpm) => void;
  setDurationMinutesOverride: (minutes: DurationMinutes | undefined) => void;
  setSafetyMarginMode: (mode: "AUTO_MAX_10PSI_10PCT" | "FIXED_PSI") => void;
  setCustomSafetyMarginPsi: (psi: number) => void;
  setFittingMultiplier: (multiplier: number) => void;
  setRiserValveLossPsi: (psi: number) => void;
  setListedNitrogenGenerator98Pct: (enabled: boolean) => void;
  setVelocityCautionFtPerSec: (fps: number) => void;
  setVelocityCriticalFtPerSec: (fps: number) => void;
  toggleL2Drawer: () => void;
  applyRirrOccupancy: (code: string, recommendedHazardClass: HazardClass) => void;
  importProjectInput: (raw: unknown) => { ok: true } | { ok: false; error: string };
  resetToDefaults: () => void;

  // Tier 5 Multi-Floor Auto-Layout & Manual Edit Tracking
  applyMultiFloorAutoLayout: (targetFloorId?: string) => void;
  recordManualSprinklerEdit: () => void;

  // v6.0.0 Canvas Equipment Markers & Blueprint Layer Toggles
  addCanvasEquipmentMarker: (marker: Omit<CanvasEquipmentMarker, "id"> & { id?: string }) => string;
  moveCanvasEquipmentMarker: (id: string, xFt: number, yFt: number, deferUndo?: boolean) => void;
  updateCanvasEquipmentMarker: (id: string, patch: Partial<CanvasEquipmentMarker>) => void;
  deleteCanvasEquipmentMarker: (id: string) => void;
  setBlueprintLayerToggles: (patch: Partial<BlueprintLayerToggles>) => void;
}

const DEFAULT_ELEVATION_FT = 12.0 / 0.3048;
const DEFAULT_MAIN_RUN_FT = 55.0 / 0.3048;

export function createDefaultProjectInput(): ProjectInput {
  return ProjectInputSchema.parse({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    hazardClass: "OH1",
    systemType: "wet",
    isQuickResponse: false,
    isSlopedCeilingOver2In12: false,
    sprinklerCurveMode: "STANDARD_SPRAY",
    autoSizeUnlockedEdges: false,
    riserValveIds: [],
    network: {
      kind: "idealized-tree",
      highestSprinklerElevFt: DEFAULT_ELEVATION_FT,
      mainRunFt: DEFAULT_MAIN_RUN_FT,
      pipeGroupOverrides: {},
    },
    supply: {
      mode: "PUMP_AND_TANK",
      minSuctionPressurePsi: 0,
      allowableLeakageGalPer10Min: 10,
    },
  });
}

export const DEFAULT_PROJECT_INPUT: ProjectInput = createDefaultProjectInput();

export function createDefaultFloorPlanProjectInput(): ProjectInput {
  const base = createDefaultProjectInput();
  const floor1F = createDefaultFloor1F();
  return ProjectInputSchema.parse({
    ...base,
    hazardClass: "OH1",
    floors: [floor1F],
    network: {
      kind: "graph",
      nodes: [
        { id: "node-supply", kind: "SUPPLY", label: "Water Supply", xFt: 0, yFt: 0, zFt: 0 },
        { id: "node-riser-base", kind: "RISER_BASE", label: "Riser Base", xFt: 4, yFt: 0, zFt: 0 },
      ],
      edges: [
        {
          id: "edge-riser-base-to-supply",
          group: "FEED_MAIN",
          fromNodeId: "node-riser-base",
          toNodeId: "node-supply",
          lengthFt: 4,
          nominalIn: "4",
          materialId: base.pipeMaterialId,
          isSizeLocked: false,
          autoDetectFittings: false,
          fittings: [],
        },
      ],
      boundaries: [],
    },
  });
}

const VALID_HAZARD_CLASSES = new Set<string>(["LH", "OH1", "OH2", "EH1", "EH2", "STORAGE_OVER_12FT"]);

function syncFloorPlanGoverningHazard(
  input: ProjectInput,
  pinnedZoneKey: string | null,
): { nextInput: ProjectInput; nextPinnedKey: string | null } {
  const envelope = evaluateMultiFloorEnvelope(input);
  if (envelope.zoneComparisons.length === 0) {
    return { nextInput: input, nextPinnedKey: null };
  }

  if (pinnedZoneKey) {
    const pinnedRow = envelope.zoneComparisons.find((row) => row.zoneKey === pinnedZoneKey);
    if (pinnedRow && VALID_HAZARD_CLASSES.has(pinnedRow.hazardClass)) {
      const nextHazard = pinnedRow.hazardClass as HazardClass;
      return {
        nextInput: input.hazardClass === nextHazard ? input : { ...input, hazardClass: nextHazard },
        nextPinnedKey: pinnedZoneKey,
      };
    }
  }

  if (envelope.governingHazardClass && VALID_HAZARD_CLASSES.has(envelope.governingHazardClass)) {
    const nextHazard = envelope.governingHazardClass as HazardClass;
    return {
      nextInput: input.hazardClass === nextHazard ? input : { ...input, hazardClass: nextHazard },
      nextPinnedKey: null,
    };
  }

  return { nextInput: input, nextPinnedKey: null };
}

type FloorPlanStoreDraft = FloorPlanDraftSnapshot<Record<string, ZoneCadMeta>, Record<string, HeadCadMeta>>;

let quickDraftInput: ProjectInput | null = loadQuickDraft();
let floorPlanDraft: FloorPlanStoreDraft | null = loadFloorPlanDraft<
  Record<string, ZoneCadMeta>,
  Record<string, HeadCadMeta>
>();

function buildDefaultFloorPlanDraft(): FloorPlanStoreDraft {
  const defaultInput = createDefaultFloorPlanProjectInput();
  return {
    projectInput: defaultInput,
    activeFloorId: defaultInput.floors?.[0]?.id ?? "floor-1f",
    zoneCadMetaById: {},
    headCadMetaById: {},
    hasManualSprinklerEdits: false,
    pinnedGoverningZoneKey: null,
  };
}

function persistModeDraftForState(
  state: AFSSStoreState,
  overrides?: {
    appMode?: AppMode;
    projectInput?: ProjectInput;
    activeFloorId?: string | null;
    zoneCadMetaById?: Record<string, ZoneCadMeta>;
    headCadMetaById?: Record<string, HeadCadMeta>;
    hasManualSprinklerEdits?: boolean;
    pinnedGoverningZoneKey?: string | null;
  },
): void {
  const mode = overrides?.appMode ?? state.appMode;
  const projectInput = overrides?.projectInput ?? state.projectInput;
  if (mode === "QUICK_COMPUTE") {
    if (projectInput.network.kind !== "idealized-tree") {
      return;
    }
    quickDraftInput = projectInput;
    saveQuickDraft(quickDraftInput);
  } else if (mode === "FLOOR_PLAN") {
    if (projectInput.network.kind !== "graph") {
      return;
    }
    floorPlanDraft = {
      projectInput,
      activeFloorId: overrides?.activeFloorId !== undefined ? overrides.activeFloorId : state.activeFloorId,
      zoneCadMetaById: overrides?.zoneCadMetaById ?? state.zoneCadMetaById,
      headCadMetaById: overrides?.headCadMetaById ?? state.headCadMetaById,
      hasManualSprinklerEdits:
        overrides?.hasManualSprinklerEdits !== undefined
          ? overrides.hasManualSprinklerEdits
          : state.hasManualSprinklerEdits,
      pinnedGoverningZoneKey:
        overrides?.pinnedGoverningZoneKey !== undefined
          ? overrides.pinnedGoverningZoneKey
          : state.pinnedGoverningZoneKey,
    };
    saveFloorPlanDraft(floorPlanDraft);
  }
}

function isPositiveFinite(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val) && val > 0;
}

function isQrCeilingHeightRequired(input: ProjectInput): boolean {
  return (
    input.isQuickResponse === true &&
    input.systemType === "wet" &&
    (input.hazardClass === "LH" || input.hazardClass === "OH1" || input.hazardClass === "OH2")
  );
}

export function computeReadiness(
  input: ProjectInput,
  municipalDraft: MunicipalDraft,
): { inputReadiness: InputReadiness; missingFields: string[] } {
  const missingFields: string[] = [];

  if (isQrCeilingHeightRequired(input) && !isPositiveFinite(input.ceilingHeightFt)) {
    missingFields.push("ceilingHeightFt");
  }

  if (input.supply.mode === "MUNICIPAL") {
    if (!isPositiveFinite(municipalDraft.staticPressurePsi)) {
      missingFields.push("staticPressurePsi");
    }
    if (!isPositiveFinite(municipalDraft.residualPressurePsi)) {
      missingFields.push("residualPressurePsi");
    }
    if (!isPositiveFinite(municipalDraft.testFlowGpm)) {
      missingFields.push("testFlowGpm");
    }
  }

  return {
    inputReadiness: missingFields.length > 0 ? "AWAITING_REQUIRED_INPUT" : "READY",
    missingFields,
  };
}

export function extractIdealizedExtent(input: ProjectInput): IdealizedExtent {
  if (input.network.kind === "idealized-tree") {
    return {
      highestSprinklerElevFt: input.network.highestSprinklerElevFt,
      mainRunFt: input.network.mainRunFt,
      ...(input.network.spacingAlongBranchFt !== undefined
        ? { spacingAlongBranchFt: input.network.spacingAlongBranchFt }
        : {}),
      ...(input.network.spacingBetweenBranchesFt !== undefined
        ? { spacingBetweenBranchesFt: input.network.spacingBetweenBranchesFt }
        : {}),
    };
  }
  const maxElevFt =
    input.network.nodes.length > 0
      ? Math.max(0, ...input.network.nodes.map((n) => n.zFt))
      : DEFAULT_ELEVATION_FT;
  const mainRunFt = input.network.edges
    .filter((e) => e.group === "CROSS_MAIN" || e.group === "FEED_MAIN")
    .reduce((sum, e) => sum + e.lengthFt, 0);
  return {
    highestSprinklerElevFt: maxElevFt,
    mainRunFt: mainRunFt > 0 ? mainRunFt : DEFAULT_MAIN_RUN_FT,
  };
}

export function computeOverrideCount(input: ProjectInput): number {
  let count = 0;

  if (input.kFactor !== 5.6) count++;
  if (input.pipeMaterialId !== "BLACK_STEEL_SCH40") count++;
  if (input.cFactorOverride !== undefined) count++;
  if (input.designDensityGpmPerFt2Override !== undefined) count++;
  if (input.baseDesignAreaFt2Override !== undefined) count++;
  if (input.totalHoseAllowanceGpmOverride !== undefined) count++;
  if (input.insideHoseAllowanceGpm !== 0) count++;
  if (input.pumpFeedsOutsideHose !== true) count++;
  if (input.durationMinutesOverride !== undefined) count++;
  if (input.hasUnsprinkleredCombustibleConcealedSpace) count++;
  if (input.hasListedNitrogenGenerator98Pct) count++;

  if (Math.abs(input.heuristics.fittingMultiplier - 1.2) > 1e-9) count++;
  if (Math.abs(input.heuristics.riserValveLossPsi - 10.0) > 1e-9) count++;
  if (input.heuristics.safetyMarginMode !== "AUTO_MAX_10PSI_10PCT") count++;
  if (Math.abs(input.heuristics.velocityCautionFtPerSec - 20.0) > 1e-9) count++;
  if (Math.abs(input.heuristics.velocityCriticalFtPerSec - 32.0) > 1e-9) count++;

  if (input.supply.mode === "PUMP_AND_TANK" && Math.abs(input.supply.minSuctionPressurePsi - 0) > 1e-9) {
    count++;
  }
  if (Math.abs(input.supply.allowableLeakageGalPer10Min - 10) > 1e-9) count++;

  if (input.network.kind === "idealized-tree") {
    const hazSpec = input.hazardClass === "STORAGE_OVER_12FT" ? null : nfpa13Data.hazards[input.hazardClass];
    const hasCustomS =
      input.network.spacingAlongBranchFt !== undefined &&
      (!hazSpec || Math.abs(input.network.spacingAlongBranchFt - hazSpec.defaultSpacingAlongBranchFt) > 1e-9);
    const hasCustomL =
      input.network.spacingBetweenBranchesFt !== undefined &&
      (!hazSpec ||
        Math.abs(input.network.spacingBetweenBranchesFt - hazSpec.defaultSpacingBetweenBranchesFt) > 1e-9);
    if (hasCustomS || hasCustomL) {
      count++;
    }

    const overrides = input.network.pipeGroupOverrides;
    if (overrides.branchNominalIn !== undefined) count++;
    if (overrides.crossMainNominalIn !== undefined) count++;
    if (overrides.feedMainNominalIn !== undefined) count++;
    if (overrides.riserNominalIn !== undefined) count++;
  }

  // Tier 2 overrides (strictly 0 on cold load)
  if (input.network.kind === "graph") count++;
  if (input.autoSizeUnlockedEdges === true) count++;
  if (input.riserValveIds !== undefined && input.riserValveIds.length > 0) count++;
  if (input.riserCustomValveLossPsi !== undefined) count++;
  if (input.standpipe?.enabled === true) count++;
  if (
    input.suction !== undefined &&
    (Math.abs(input.suction.suctionPipeLengthFt - 25) > 1e-9 ||
      input.suction.suctionNominalIn !== undefined ||
      Math.abs(input.suction.staticLiftFt - 4) > 1e-9 ||
      Math.abs(input.suction.vaporPressurePsi - 0.5) > 1e-9 ||
      Math.abs(input.suction.barometricPressurePsi - 14.7) > 1e-9 ||
      input.suction.npshRequiredFtOverride !== undefined ||
      Math.abs(input.suction.tankFreeboardPct - 10) > 1e-9 ||
      input.suction.tankAspectRatio !== undefined ||
      input.suction.tankEffectiveDepthFt !== undefined)
  ) {
    count++;
  }
  if (
    input.fluid !== undefined &&
    ((input.fluid.presetId !== undefined && input.fluid.presetId !== "WATER_68F") ||
      input.fluid.fluidType !== "WATER" ||
      Math.abs(input.fluid.densityLbPerFt3 - 62.4) > 1e-9 ||
      Math.abs(input.fluid.dynamicViscosityCp - 1.0) > 1e-9 ||
      input.fluid.antifreezeVolumeGal > 0)
  ) {
    count++;
  }
  if (input.frictionModel === "darcy-weisbach") count++;
  if (input.includeVelocityPressure === true) count++;
  if (input.sprinklerCurveMode !== undefined && input.sprinklerCurveMode !== "STANDARD_SPRAY") count++;
  if (input.residentialCompartmentHeads !== undefined && input.residentialCompartmentHeads !== 4) count++;
  if (
    input.supply.mode === "MUNICIPAL" &&
    input.supply.additionalFlowTests !== undefined &&
    input.supply.additionalFlowTests.length > 0
  ) {
    count++;
  }
  if (input.maxAmbientCeilingTempF !== undefined) count++;
  if (input.ceilingConstruction !== undefined) count++;

  // Tier 4 overrides (strictly 0 on cold load)
  if (input.layout === "gridded") count++;
  if (input.costOptimizeGrid === true) count++;
  if (input.storageConfig?.enabled === true) count++;
  if (input.multiPumpConfig?.enabled === true) count++;
  if (input.highRisePrvConfig?.enabled === true) count++;
  if (input.permitSubmittal?.ra9514ClausesVerifiedByPme === true) count++;

  return count;
}

const NOMINAL_SIZE_ORDER = pipesCatalog.nominalSizeOrder as NominalPipeSize[];

function clampEdgeNominalSize(materialId: PipeMaterialId, nominalIn: NominalPipeSize): NominalPipeSize {
  const ids = pipesCatalog.materials[materialId].internalDiametersIn as Record<string, number | undefined>;
  const available = NOMINAL_SIZE_ORDER.filter((sz) => typeof ids[sz] === "number");
  if (available.length === 0 || available.includes(nominalIn)) {
    return nominalIn;
  }
  const targetIdx = NOMINAL_SIZE_ORDER.indexOf(nominalIn);
  const minIdx = NOMINAL_SIZE_ORDER.indexOf(available[0]);
  if (targetIdx < minIdx) {
    return available[0];
  }
  return (
    available.find((sz) => NOMINAL_SIZE_ORDER.indexOf(sz) >= targetIdx) ?? available[available.length - 1]
  );
}

function extractMunicipalDraft(input: ProjectInput): MunicipalDraft {
  if (input.supply.mode === "MUNICIPAL") {
    return {
      staticPressurePsi: isPositiveFinite(input.supply.staticPressurePsi)
        ? input.supply.staticPressurePsi
        : undefined,
      residualPressurePsi: isPositiveFinite(input.supply.residualPressurePsi)
        ? input.supply.residualPressurePsi
        : undefined,
      testFlowGpm: isPositiveFinite(input.supply.testFlowGpm) ? input.supply.testFlowGpm : undefined,
      ...(input.supply.additionalFlowTests?.length
        ? { additionalFlowTests: input.supply.additionalFlowTests.map((t) => ({ ...t })) }
        : {}),
    };
  }
  return {};
}

interface PersistedSnapshot {
  projectInput: ProjectInput;
  displayUnitSystem: DisplayUnitSystem;
  municipalDraft: MunicipalDraft;
  zoneCadMetaById?: Record<string, ZoneCadMeta>;
  headCadMetaById?: Record<string, HeadCadMeta>;
}

function normalizeDeg360(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  let norm = deg % 360;
  if (norm < 0) norm += 360;
  if (norm >= 360) norm -= 360;
  return Object.is(norm, -0) ? 0 : norm;
}

function defaultZoneCadMeta(): ZoneCadMeta {
  return {
    footprintMode: "BOX",
    rotationDeg: 0,
    floorElevFt: 0,
    storageHeightFt: 0,
  };
}

function sanitizeZoneCadMetaMap(raw: unknown): Record<string, ZoneCadMeta> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, ZoneCadMeta> = {};
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !val || typeof val !== "object" || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const footprintMode: ZoneFootprintMode = rec.footprintMode === "POLYLINE" ? "POLYLINE" : "BOX";
    const rotationDeg =
      typeof rec.rotationDeg === "number" && Number.isFinite(rec.rotationDeg)
        ? normalizeDeg360(rec.rotationDeg)
        : 0;
    const floorElevFt =
      typeof rec.floorElevFt === "number" && Number.isFinite(rec.floorElevFt) ? rec.floorElevFt : 0;
    const storageHeightFt =
      typeof rec.storageHeightFt === "number" &&
      Number.isFinite(rec.storageHeightFt) &&
      rec.storageHeightFt >= 0
        ? rec.storageHeightFt
        : 0;
    out[id] = { footprintMode, rotationDeg, floorElevFt, storageHeightFt };
  }
  return out;
}

function sanitizeHeadCadMetaMap(raw: unknown): Record<string, HeadCadMeta> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, HeadCadMeta> = {};
  for (const [id, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || !val || typeof val !== "object" || Array.isArray(val)) continue;
    const rec = val as Record<string, unknown>;
    const entry: HeadCadMeta = {};
    if (
      rec.orientationOverride === "PENDENT" ||
      rec.orientationOverride === "UPRIGHT" ||
      rec.orientationOverride === "SIDEWALL"
    ) {
      entry.orientationOverride = rec.orientationOverride;
    }
    if (typeof rec.sidewallAzimuthDeg === "number" && Number.isFinite(rec.sidewallAzimuthDeg)) {
      entry.sidewallAzimuthDeg = normalizeDeg360(rec.sidewallAzimuthDeg);
    }
    if (typeof rec.isStandbyHead === "boolean") {
      entry.isStandbyHead = rec.isStandbyHead;
    }
    out[id] = entry;
  }
  return out;
}

function captureGraphSnapshot(state: AFSSStoreState): GraphHistorySnapshot | null {
  if (state.projectInput.network.kind !== "graph") {
    return null;
  }
  const canvasEquipment = state.projectInput.submittalPackage?.canvasEquipment;
  return {
    nodes: structuredClone(state.projectInput.network.nodes),
    edges: structuredClone(state.projectInput.network.edges),
    ...(state.projectInput.network.boundaries
      ? { boundaries: structuredClone(state.projectInput.network.boundaries) }
      : {}),
    zoneCadMetaById: structuredClone(state.zoneCadMetaById),
    headCadMetaById: structuredClone(state.headCadMetaById),
    ...(canvasEquipment !== undefined ? { canvasEquipment: structuredClone(canvasEquipment) } : {}),
    ...(state.projectInput.standpipe !== undefined
      ? { standpipe: structuredClone(state.projectInput.standpipe) }
      : {}),
  };
}

function syncStandpipeFromNodes(
  prevStandpipe: StandpipeSpec | undefined,
  nodes: readonly GraphNode[],
): StandpipeSpec {
  const standpipeNodes = nodes.filter((n) => n.kind === "STANDPIPE_OUTLET");
  const hasOutlets = standpipeNodes.length > 0;
  const maxElevFt = hasOutlets ? Math.max(...standpipeNodes.map((n) => n.zFt)) : undefined;
  const base: StandpipeSpec = prevStandpipe
    ? { ...prevStandpipe }
    : {
        enabled: false,
        standpipeCount: 0,
        standpipeClass: "CLASS_III",
        fullySprinklered: true,
        topOutletResidualPsi: 100,
      };
  if (hasOutlets) {
    return {
      ...base,
      enabled: true,
      standpipeCount: Math.max(1, prevStandpipe?.standpipeCount ?? 1),
      topOutletElevFt: maxElevFt,
    };
  }
  return {
    ...base,
    enabled: false,
    standpipeCount: 0,
    topOutletElevFt: undefined,
  };
}

function restoreSnapshotSubmittalPackage(
  current: ProjectInput["submittalPackage"],
  snapshotEquipment: CanvasEquipmentMarker[] | undefined,
): ProjectInput["submittalPackage"] {
  if (snapshotEquipment !== undefined) {
    return {
      ...(current ?? getDefaultSubmittalPackage()),
      canvasEquipment: structuredClone(snapshotEquipment),
    };
  }
  if (current?.canvasEquipment !== undefined) {
    return {
      ...current,
      canvasEquipment: undefined,
    };
  }
  return current;
}

function getBrowserStorage(): Storage | null {
  if (typeof window === "undefined") {
    return null;
  }
  try {
    const storage = window.localStorage;
    if (storage && typeof storage.getItem === "function" && typeof storage.setItem === "function") {
      return storage;
    }
  } catch {
    return null;
  }
  return null;
}

const STORAGE_DEBOUNCE_MS = 250;
const WORKER_NODE_THRESHOLD = 60;
const DRAG_DEFER_IDLE_MS = 150;

let pendingStorageSnapshot: PersistedSnapshot | null = null;
let storageSaveTimer: ReturnType<typeof setTimeout> | null = null;

let solverWorkerInstance: Worker | null = null;
let solverWorkerDisabled = false;
let latestSolveRequestId = 0;

function isTestMode(): boolean {
  return import.meta.env?.MODE === "test";
}

function shouldUseSolverWorker(input: ProjectInput): boolean {
  if (solverWorkerDisabled) {
    return false;
  }
  if (typeof Worker === "undefined" || isTestMode()) {
    return false;
  }
  return input.network.kind === "graph" && input.network.nodes.length >= WORKER_NODE_THRESHOLD;
}

function getOrCreateSolverWorker(
  onResult: (requestId: number, result: AFSSResult) => void,
  onError: () => void,
): Worker | null {
  if (solverWorkerDisabled || typeof Worker === "undefined" || isTestMode()) {
    return null;
  }
  if (solverWorkerInstance) {
    return solverWorkerInstance;
  }
  try {
    const worker = new Worker(new URL("./solverWorker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<SolverWorkerResponse>) => {
      if (!event.data || typeof event.data.requestId !== "number") {
        return;
      }
      onResult(event.data.requestId, event.data.result);
    };
    worker.onerror = () => {
      solverWorkerDisabled = true;
      try {
        worker.terminate();
      } catch {
        // Ignore worker termination errors
      }
      solverWorkerInstance = null;
      onError();
    };
    solverWorkerInstance = worker;
    return worker;
  } catch {
    solverWorkerDisabled = true;
    solverWorkerInstance = null;
    return null;
  }
}

let onStoragePersisted: ((iso: string) => void) | null = null;

function writeSnapshotToStorageNow(snapshot: PersistedSnapshot): boolean {
  const storage = getBrowserStorage();
  if (!storage) {
    return false;
  }
  try {
    storage.setItem(AFSS_STORAGE_KEY, JSON.stringify(snapshot));
    return true;
  } catch {
    // Ignore storage quota / security errors in restricted contexts
    return false;
  }
}

export function flushPendingStorageSave(): void {
  if (storageSaveTimer !== null) {
    clearTimeout(storageSaveTimer);
    storageSaveTimer = null;
  }
  if (pendingStorageSnapshot !== null) {
    const snapshot = pendingStorageSnapshot;
    pendingStorageSnapshot = null;
    if (writeSnapshotToStorageNow(snapshot)) {
      onStoragePersisted?.(new Date().toISOString());
    }
  }
}

function saveToStorage(snapshot: PersistedSnapshot, options?: { immediate?: boolean }): boolean {
  if (options?.immediate || isTestMode()) {
    if (storageSaveTimer !== null) {
      clearTimeout(storageSaveTimer);
      storageSaveTimer = null;
    }
    pendingStorageSnapshot = null;
    return writeSnapshotToStorageNow(snapshot);
  }

  pendingStorageSnapshot = snapshot;
  if (storageSaveTimer !== null) {
    clearTimeout(storageSaveTimer);
  }
  storageSaveTimer = setTimeout(() => {
    storageSaveTimer = null;
    if (pendingStorageSnapshot !== null) {
      const toWrite = pendingStorageSnapshot;
      pendingStorageSnapshot = null;
      if (writeSnapshotToStorageNow(toWrite)) {
        onStoragePersisted?.(new Date().toISOString());
      }
    }
  }, STORAGE_DEBOUNCE_MS);
  return false;
}

function loadInitialState(): {
  projectInput: ProjectInput;
  displayUnitSystem: DisplayUnitSystem;
  municipalDraft: MunicipalDraft;
  zoneCadMetaById: Record<string, ZoneCadMeta>;
  headCadMetaById: Record<string, HeadCadMeta>;
  inputReadiness: InputReadiness;
  missingFields: string[];
  lastResult: AFSSResult;
  lastIdealizedExtent: IdealizedExtent;
  overrideCount: number;
} {
  const defaultInput = createDefaultProjectInput();
  let projectInput = defaultInput;
  let displayUnitSystem: DisplayUnitSystem = "SI";
  let municipalDraft: MunicipalDraft = {};
  let zoneCadMetaById: Record<string, ZoneCadMeta> = {};
  let headCadMetaById: Record<string, HeadCadMeta> = {};

  const storage = getBrowserStorage();
  if (storage) {
    try {
      const raw = storage.getItem(AFSS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>;
          if ("projectInput" in obj && obj.projectInput && typeof obj.projectInput === "object") {
            if (obj.displayUnitSystem === "SI" || obj.displayUnitSystem === "US") {
              displayUnitSystem = obj.displayUnitSystem;
            }
            zoneCadMetaById = sanitizeZoneCadMetaMap(obj.zoneCadMetaById);
            headCadMetaById = sanitizeHeadCadMetaMap(obj.headCadMetaById);
            const rawDraft =
              obj.municipalDraft && typeof obj.municipalDraft === "object"
                ? (obj.municipalDraft as MunicipalDraft)
                : {};
            const rawPi = obj.projectInput as Record<string, unknown>;
            const rawSupply =
              rawPi.supply && typeof rawPi.supply === "object"
                ? (rawPi.supply as Record<string, unknown>)
                : null;

            if (
              rawSupply?.mode === "MUNICIPAL" &&
              (!isPositiveFinite(rawSupply.staticPressurePsi) ||
                !isPositiveFinite(rawSupply.residualPressurePsi) ||
                !isPositiveFinite(rawSupply.testFlowGpm))
            ) {
              const sanitized = parseAndMigrateProjectInput({
                ...rawPi,
                supply: {
                  mode: "PUMP_AND_TANK",
                  minSuctionPressurePsi: 0,
                  allowableLeakageGalPer10Min:
                    typeof rawSupply.allowableLeakageGalPer10Min === "number"
                      ? rawSupply.allowableLeakageGalPer10Min
                      : 10,
                },
              });
              municipalDraft = {
                staticPressurePsi: isPositiveFinite(rawDraft.staticPressurePsi)
                  ? rawDraft.staticPressurePsi
                  : undefined,
                residualPressurePsi: isPositiveFinite(rawDraft.residualPressurePsi)
                  ? rawDraft.residualPressurePsi
                  : undefined,
                testFlowGpm: isPositiveFinite(rawDraft.testFlowGpm) ? rawDraft.testFlowGpm : undefined,
              };
              projectInput = {
                ...sanitized,
                supply: {
                  mode: "MUNICIPAL",
                  staticPressurePsi: municipalDraft.staticPressurePsi as number,
                  residualPressurePsi: municipalDraft.residualPressurePsi as number,
                  testFlowGpm: municipalDraft.testFlowGpm as number,
                  allowableLeakageGalPer10Min: sanitized.supply.allowableLeakageGalPer10Min,
                },
              };
            } else {
              projectInput = parseAndMigrateProjectInput(rawPi);
              municipalDraft =
                projectInput.supply.mode === "MUNICIPAL"
                  ? extractMunicipalDraft(projectInput)
                  : {
                      staticPressurePsi: isPositiveFinite(rawDraft.staticPressurePsi)
                        ? rawDraft.staticPressurePsi
                        : undefined,
                      residualPressurePsi: isPositiveFinite(rawDraft.residualPressurePsi)
                        ? rawDraft.residualPressurePsi
                        : undefined,
                      testFlowGpm: isPositiveFinite(rawDraft.testFlowGpm) ? rawDraft.testFlowGpm : undefined,
                    };
            }
          } else {
            projectInput = parseAndMigrateProjectInput(parsed);
            municipalDraft = extractMunicipalDraft(projectInput);
          }
        }
      }
    } catch {
      projectInput = defaultInput;
      displayUnitSystem = "SI";
      municipalDraft = {};
      zoneCadMetaById = {};
      headCadMetaById = {};
    }
  }

  const { inputReadiness, missingFields } = computeReadiness(projectInput, municipalDraft);
  const safeParse = ProjectInputSchema.safeParse(projectInput);
  const lastResult = safeParse.success ? solve(safeParse.data) : solve(defaultInput);
  const lastIdealizedExtent = extractIdealizedExtent(projectInput);
  const overrideCount = computeOverrideCount(projectInput);

  return {
    projectInput,
    displayUnitSystem,
    municipalDraft,
    zoneCadMetaById,
    headCadMetaById,
    inputReadiness,
    missingFields,
    lastResult,
    lastIdealizedExtent,
    overrideCount,
  };
}

interface WorkerSolveDispatch {
  worker: Worker;
  requestId: number;
  input: ProjectInput;
}

function buildDerivedUpdate(
  nextInput: ProjectInput,
  nextMunicipalDraft: MunicipalDraft,
  prevState: AFSSStoreState,
  options?: {
    zoneCadMetaById?: Record<string, ZoneCadMeta>;
    headCadMetaById?: Record<string, HeadCadMeta>;
    activeFloorId?: string | null;
    hasManualSprinklerEdits?: boolean;
    pinnedGoverningZoneKey?: string | null;
    appMode?: AppMode;
    skipModeDraftSave?: boolean;
    flushStorageSync?: boolean;
    getWorker?: () => Worker | null;
  },
): {
  patch: Pick<
    AFSSStoreState,
    | "projectInput"
    | "supplyMode"
    | "municipalDraft"
    | "pumpMinSuctionDraftPsi"
    | "inputReadiness"
    | "missingFields"
    | "lastResult"
    | "isSolvingBackground"
    | "lastIdealizedExtent"
    | "overrideCount"
    | "lastAutoSavedIso"
  >;
  workerDispatch: WorkerSolveDispatch | null;
} {
  const { inputReadiness, missingFields } = computeReadiness(nextInput, nextMunicipalDraft);
  const parsed = ProjectInputSchema.safeParse(nextInput);

  const requestId = ++latestSolveRequestId;
  let nextResult: AFSSResult = {
    ...prevState.lastResult,
    status: "BLOCK",
    positioningBanner: "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    payload: null,
  };
  let isSolvingBackground = false;
  let workerDispatch: WorkerSolveDispatch | null = null;

  if (parsed.success) {
    if (shouldUseSolverWorker(parsed.data)) {
      const worker = options?.getWorker ? options.getWorker() : null;
      if (worker) {
        nextResult = prevState.lastResult;
        isSolvingBackground = true;
        workerDispatch = {
          worker,
          requestId,
          input: parsed.data,
        };
      } else {
        nextResult = solve(parsed.data);
      }
    } else {
      nextResult = solve(parsed.data);
    }
  }

  const effectiveInput = parsed.success ? parsed.data : nextInput;
  const overrideCount = computeOverrideCount(effectiveInput);
  const lastIdealizedExtent =
    effectiveInput.network.kind === "idealized-tree"
      ? extractIdealizedExtent(effectiveInput)
      : prevState.lastIdealizedExtent;

  const savedNow = saveToStorage(
    {
      projectInput: effectiveInput,
      displayUnitSystem: prevState.displayUnitSystem,
      municipalDraft: nextMunicipalDraft,
      zoneCadMetaById: options?.zoneCadMetaById ?? prevState.zoneCadMetaById,
      headCadMetaById: options?.headCadMetaById ?? prevState.headCadMetaById,
    },
    { immediate: options?.flushStorageSync },
  );

  if (!options?.skipModeDraftSave) {
    persistModeDraftForState(prevState, {
      appMode: options?.appMode,
      projectInput: effectiveInput,
      activeFloorId: options?.activeFloorId,
      zoneCadMetaById: options?.zoneCadMetaById,
      headCadMetaById: options?.headCadMetaById,
      hasManualSprinklerEdits: options?.hasManualSprinklerEdits,
      pinnedGoverningZoneKey: options?.pinnedGoverningZoneKey,
    });
  }

  return {
    patch: {
      projectInput: effectiveInput,
      supplyMode: effectiveInput.supply.mode,
      municipalDraft: nextMunicipalDraft,
      pumpMinSuctionDraftPsi:
        effectiveInput.supply.mode === "PUMP_AND_TANK"
          ? effectiveInput.supply.minSuctionPressurePsi
          : prevState.pumpMinSuctionDraftPsi,
      inputReadiness,
      missingFields,
      lastResult: nextResult,
      isSolvingBackground,
      lastIdealizedExtent,
      overrideCount,
      lastAutoSavedIso: savedNow ? new Date().toISOString() : prevState.lastAutoSavedIso,
    },
    workerDispatch,
  };
}

const initial = loadInitialState();

export const useAFSSStore = create<AFSSStoreState>((set, get, api) => {
  onStoragePersisted = (iso) => {
    set({ lastAutoSavedIso: iso });
  };
  let deferredSolveTimer: ReturnType<typeof setTimeout> | null = null;
  let hasDeferredCanvasSolve = false;

  const clearDeferredSolveTimer = () => {
    if (deferredSolveTimer !== null) {
      clearTimeout(deferredSolveTimer);
      deferredSolveTimer = null;
    }
    hasDeferredCanvasSolve = false;
  };

  const handleWorkerResult = (requestId: number, result: AFSSResult) => {
    if (requestId !== latestSolveRequestId) {
      return;
    }
    set({
      lastResult: result,
      isSolvingBackground: false,
    });
  };

  const handleWorkerError = () => {
    const state = get();
    if (!state.isSolvingBackground) {
      return;
    }
    const parsed = ProjectInputSchema.safeParse(state.projectInput);
    const fallbackResult: AFSSResult = parsed.success
      ? solve(parsed.data)
      : {
          ...state.lastResult,
          status: "BLOCK",
          positioningBanner: "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
          payload: null,
        };
    set({
      lastResult: fallbackResult,
      isSolvingBackground: false,
    });
  };

  const getStoreWorker = () => getOrCreateSolverWorker(handleWorkerResult, handleWorkerError);

  const applyInputUpdate = (
    updater: (state: AFSSStoreState) => {
      projectInput: ProjectInput;
      municipalDraft?: MunicipalDraft;
      extra?: Partial<AFSSStoreState>;
    },
    options?: {
      flushStorageSync?: boolean;
      skipModeDraftSave?: boolean;
    },
  ) => {
    clearDeferredSolveTimer();

    let workerDispatch: WorkerSolveDispatch | null = null;

    set((state) => {
      const { projectInput, municipalDraft, extra } = updater(state);
      const nextDraft = municipalDraft ?? state.municipalDraft;
      const derived = buildDerivedUpdate(projectInput, nextDraft, state, {
        zoneCadMetaById: extra?.zoneCadMetaById,
        headCadMetaById: extra?.headCadMetaById,
        activeFloorId: extra?.activeFloorId,
        hasManualSprinklerEdits: extra?.hasManualSprinklerEdits,
        pinnedGoverningZoneKey: extra?.pinnedGoverningZoneKey,
        appMode: extra?.appMode,
        skipModeDraftSave: options?.skipModeDraftSave,
        flushStorageSync: options?.flushStorageSync,
        getWorker: getStoreWorker,
      });
      workerDispatch = derived.workerDispatch;
      return {
        ...derived.patch,
        ...extra,
      };
    });

    if (workerDispatch) {
      const dispatch = workerDispatch as WorkerSolveDispatch;
      try {
        dispatch.worker.postMessage({
          requestId: dispatch.requestId,
          projectInput: dispatch.input,
        } satisfies SolverWorkerRequest);
      } catch {
        solverWorkerDisabled = true;
        if (dispatch.requestId === latestSolveRequestId) {
          set({
            lastResult: solve(dispatch.input),
            isSolvingBackground: false,
          });
        }
      }
    }
  };

  const flushDeferredCanvasSolve = () => {
    if (deferredSolveTimer !== null) {
      clearTimeout(deferredSolveTimer);
      deferredSolveTimer = null;
    }
    if (!hasDeferredCanvasSolve) {
      return;
    }
    hasDeferredCanvasSolve = false;
    applyInputUpdate((state) => ({
      projectInput: state.projectInput,
    }));
  };

  const setWaterSupplyMode = (mode: "PUMP_AND_TANK" | "MUNICIPAL") =>
    applyInputUpdate((state) => {
      const leakage = state.projectInput.supply.allowableLeakageGalPer10Min;
      if (mode === "PUMP_AND_TANK") {
        return {
          projectInput: {
            ...state.projectInput,
            supply: {
              mode: "PUMP_AND_TANK",
              minSuctionPressurePsi:
                state.projectInput.supply.mode === "PUMP_AND_TANK"
                  ? state.projectInput.supply.minSuctionPressurePsi
                  : state.pumpMinSuctionDraftPsi,
              allowableLeakageGalPer10Min: leakage,
            },
          },
        };
      }

      const draft = state.municipalDraft;
      return {
        projectInput: {
          ...state.projectInput,
          supply: {
            mode: "MUNICIPAL",
            staticPressurePsi: draft.staticPressurePsi as number,
            residualPressurePsi: draft.residualPressurePsi as number,
            testFlowGpm: draft.testFlowGpm as number,
            allowableLeakageGalPer10Min: leakage,
            ...(draft.additionalFlowTests?.length ? { additionalFlowTests: draft.additionalFlowTests } : {}),
          },
        },
      };
    });

  const setMunicipalTestData = (data: Partial<MunicipalDraft>) =>
    applyInputUpdate((state) => {
      const nextDraft: MunicipalDraft = { ...state.municipalDraft };
      if ("staticPressurePsi" in data) {
        nextDraft.staticPressurePsi = isPositiveFinite(data.staticPressurePsi)
          ? data.staticPressurePsi
          : undefined;
      }
      if ("residualPressurePsi" in data) {
        nextDraft.residualPressurePsi = isPositiveFinite(data.residualPressurePsi)
          ? data.residualPressurePsi
          : undefined;
      }
      if ("testFlowGpm" in data) {
        nextDraft.testFlowGpm = isPositiveFinite(data.testFlowGpm) ? data.testFlowGpm : undefined;
      }

      if (state.projectInput.supply.mode === "MUNICIPAL") {
        return {
          municipalDraft: nextDraft,
          projectInput: {
            ...state.projectInput,
            supply: {
              ...state.projectInput.supply,
              mode: "MUNICIPAL",
              staticPressurePsi: nextDraft.staticPressurePsi as number,
              residualPressurePsi: nextDraft.residualPressurePsi as number,
              testFlowGpm: nextDraft.testFlowGpm as number,
            },
          },
        };
      }

      return {
        municipalDraft: nextDraft,
        projectInput: state.projectInput,
      };
    });

  const setSpacingFt = (spacingAlongBranchFt?: number, spacingBetweenBranchesFt?: number) =>
    applyInputUpdate((state) => {
      if (state.projectInput.network.kind !== "idealized-tree") {
        return { projectInput: state.projectInput };
      }
      return {
        projectInput: {
          ...state.projectInput,
          network: {
            ...state.projectInput.network,
            spacingAlongBranchFt: isPositiveFinite(spacingAlongBranchFt) ? spacingAlongBranchFt : undefined,
            spacingBetweenBranchesFt: isPositiveFinite(spacingBetweenBranchesFt)
              ? spacingBetweenBranchesFt
              : undefined,
          },
        },
      };
    });

  const setBaseAreaOverride = (areaFt2?: number) =>
    applyInputUpdate((state) => ({
      projectInput: {
        ...state.projectInput,
        baseDesignAreaFt2Override: isPositiveFinite(areaFt2) ? areaFt2 : undefined,
      },
    }));

  const setInsideHoseGpm = (insideHoseAllowanceGpm: InsideHoseGpm) =>
    applyInputUpdate((state) => ({
      projectInput: {
        ...state.projectInput,
        insideHoseAllowanceGpm,
      },
    }));

  const setDurationOverride = (durationMinutesOverride?: DurationMinutes) =>
    applyInputUpdate((state) => ({
      projectInput: {
        ...state.projectInput,
        durationMinutesOverride,
      },
    }));

  const setHeuristic = (
    keyOrPatch: keyof ProjectInput["heuristics"] | Partial<ProjectInput["heuristics"]>,
    value?: ProjectInput["heuristics"][keyof ProjectInput["heuristics"]],
  ) =>
    applyInputUpdate((state) => {
      const patch = typeof keyOrPatch === "string" ? { [keyOrPatch]: value } : keyOrPatch;
      return {
        projectInput: {
          ...state.projectInput,
          heuristics: {
            ...state.projectInput.heuristics,
            ...patch,
          },
        },
      };
    });

  const setNitrogenGenerator = (hasListedNitrogenGenerator98Pct: boolean) =>
    applyInputUpdate((state) => ({
      projectInput: {
        ...state.projectInput,
        hasListedNitrogenGenerator98Pct,
      },
    }));

  const resetAllToDefaults = () => {
    quickDraftInput = null;
    floorPlanDraft = null;
    clearModeDrafts();
    applyInputUpdate(
      () => {
        const defaultInput = createDefaultProjectInput();
        return {
          projectInput: defaultInput,
          municipalDraft: {},
          extra: {
            pumpMinSuctionDraftPsi: 0,
            isL2DrawerOpen: false,
            isL3ExpertOpen: false,
            isTier2DrawerOpen: false,
            activeTier2Tab: "NETWORK",
            isTier4DrawerOpen: false,
            activeTier4Tab: "GRIDDED",
            graphUndoStack: [],
            graphRedoStack: [],
            activeCadModal: "NONE",
            activeBoundaryId: "ROOM_1",
            zoneCadMetaById: {},
            headCadMetaById: {},
            modalRevertSnapshot: null,
            lastIdealizedExtent: extractIdealizedExtent(defaultInput),
            isRirrModalOpen: false,
            workspaceMode: "FORM_AND_VERDICT",
            canvasTool: "SELECT",
            selectedCanvasNodeId: null,
            selectedCanvasEdgeId: null,
            canvasSnapMode: "STANDARD",
            canvasShowFlowArrows: true,
            canvasShowPipeLabels: true,
            canvasShowSpatialFlags: true,
            canvasShowCoverage: false,
            canvasUnderlay: null,
            hasManualSprinklerEdits: false,
            pinnedGoverningZoneKey: null,
          },
        };
      },
      { flushStorageSync: true, skipModeDraftSave: true },
    );
    flushPendingStorageSave();
  };

  const loadProjectInput = (input: ProjectInput) => {
    applyInputUpdate(
      (state) => {
        const validated = ProjectInputSchema.parse(input);
        const nextBoundaryId =
          validated.network.kind === "graph" ? (validated.network.boundaries?.[0]?.id ?? "ROOM_1") : "ROOM_1";
        return {
          projectInput: validated,
          municipalDraft: extractMunicipalDraft(validated),
          extra: {
            lastIdealizedExtent: extractIdealizedExtent(validated),
            graphUndoStack: [],
            graphRedoStack: [],
            activeCadModal: "NONE",
            activeBoundaryId: nextBoundaryId,
            zoneCadMetaById: {},
            headCadMetaById: {},
            modalRevertSnapshot: null,
            selectedCanvasNodeId: null,
            selectedCanvasEdgeId: null,
            canvasUnderlay: null,
            hasManualSprinklerEdits: false,
            workspaceMode:
              validated.network.kind === "idealized-tree" ? "FORM_AND_VERDICT" : state.workspaceMode,
          },
        };
      },
      { flushStorageSync: true },
    );
    flushPendingStorageSave();
  };

  return {
    ...createMobileAppSlice(
      set as unknown as Parameters<typeof createMobileAppSlice>[0],
      get as unknown as Parameters<typeof createMobileAppSlice>[1],
      api as unknown as Parameters<typeof createMobileAppSlice>[2],
    ),
    ...createMultiFloorRoomsSlice({
      applyProjectInput: (updater, extra) =>
        applyInputUpdate((state) => {
          const updated = updater(state.projectInput);
          const mergedExtra = extra as Partial<AFSSStoreState> | undefined;
          if (state.appMode === "FLOOR_PLAN" && updated !== state.projectInput) {
            const synced = syncFloorPlanGoverningHazard(updated, state.pinnedGoverningZoneKey);
            return {
              projectInput: synced.nextInput,
              extra: {
                ...mergedExtra,
                pinnedGoverningZoneKey: synced.nextPinnedKey,
              },
            };
          }
          return {
            projectInput: updated,
            extra: mergedExtra,
          };
        }),
      pushGraphSnapshot: () => get().pushCanvasUndoSnapshot(),
      notifyUndo: (label, onUndo) =>
        get().showToast({
          message: label,
          tone: "info",
          undoLabel: "Undo",
          onUndo: () => {
            get().dismissToast();
            onUndo();
          },
        }),
      setActiveFloorId: (id) =>
        set((state) => {
          if (state.appMode === "FLOOR_PLAN") {
            persistModeDraftForState(state, { activeFloorId: id });
          }
          return { activeFloorId: id };
        }),
      getState: () => {
        const s = get();
        return {
          projectInput: s.projectInput,
          activeFloorId: s.activeFloorId,
          hasManualSprinklerEdits: s.hasManualSprinklerEdits,
        };
      },
    }),
    ...createSubmittalPackageSlice({
      applyProjectInput: (updater) =>
        applyInputUpdate((state) => ({
          projectInput: updater(state.projectInput),
        })),
    }),
    projectInput: initial.projectInput,
    displayUnitSystem: initial.displayUnitSystem,
    supplyMode: initial.projectInput.supply.mode,
    municipalDraft: initial.municipalDraft,
    pumpMinSuctionDraftPsi:
      initial.projectInput.supply.mode === "PUMP_AND_TANK"
        ? initial.projectInput.supply.minSuctionPressurePsi
        : 0,
    inputReadiness: initial.inputReadiness,
    missingFields: initial.missingFields,
    lastResult: initial.lastResult,
    isSolvingBackground: false,
    activeMobileTab: "INPUTS",
    isL2DrawerOpen: false,
    isL3ExpertOpen: false,
    isTier2DrawerOpen: false,
    activeTier2Tab: "NETWORK",
    isTier4DrawerOpen: false,
    activeTier4Tab: "GRIDDED",
    savedProjects: [],
    activeSavedProjectId: null,
    graphUndoStack: [],
    graphRedoStack: [],
    activeCadModal: "NONE",
    activeBoundaryId:
      initial.projectInput.network.kind === "graph"
        ? (initial.projectInput.network.boundaries?.[0]?.id ?? "ROOM_1")
        : "ROOM_1",
    zoneCadMetaById: initial.zoneCadMetaById,
    headCadMetaById: initial.headCadMetaById,
    modalRevertSnapshot: null,
    lastIdealizedExtent: initial.lastIdealizedExtent,
    isRirrModalOpen: false,
    overrideCount: initial.overrideCount,
    workspaceMode: "FORM_AND_VERDICT",
    canvasTool: "SELECT",
    selectedCanvasNodeId: null,
    selectedCanvasEdgeId: null,
    canvasSnapMode: "STANDARD",
    canvasShowFlowArrows: true,
    canvasShowPipeLabels: true,
    canvasShowSpatialFlags: true,
    canvasShowCoverage: false,
    canvasUnderlay: null,

    setAppMode: (nextMode) => {
      const state = get();
      const prevMode = state.appMode;
      if (prevMode === nextMode) {
        return;
      }

      // Persist outgoing mode draft first
      if (prevMode === "QUICK_COMPUTE" || prevMode === "FLOOR_PLAN") {
        persistModeDraftForState(state);
      }

      if (nextMode === "HOME") {
        set({ appMode: "HOME" });
        return;
      }

      if (nextMode === "QUICK_COMPUTE") {
        const validQuickDraft =
          quickDraftInput && quickDraftInput.network.kind === "idealized-tree" ? quickDraftInput : null;
        const targetInput =
          prevMode === "FLOOR_PLAN"
            ? (validQuickDraft ?? createDefaultProjectInput())
            : (validQuickDraft ??
              (state.projectInput.network.kind === "idealized-tree"
                ? state.projectInput
                : createDefaultProjectInput()));
        applyInputUpdate(() => ({
          projectInput: targetInput,
          municipalDraft: extractMunicipalDraft(targetInput),
          extra: {
            appMode: "QUICK_COMPUTE",
            lastIdealizedExtent: extractIdealizedExtent(targetInput),
            graphUndoStack: [],
            graphRedoStack: [],
            activeCadModal: "NONE",
            modalRevertSnapshot: null,
            selectedCanvasNodeId: null,
            selectedCanvasEdgeId: null,
            workspaceMode: "FORM_AND_VERDICT",
            pinnedGoverningZoneKey: null,
            hasManualSprinklerEdits: false,
            zoneCadMetaById: {},
            headCadMetaById: {},
          },
        }));
        return;
      }

      // nextMode === "FLOOR_PLAN"
      const validFloorPlanDraft =
        floorPlanDraft && floorPlanDraft.projectInput.network.kind === "graph" ? floorPlanDraft : null;
      let targetDraft: FloorPlanStoreDraft;
      if (prevMode === "QUICK_COMPUTE") {
        targetDraft = validFloorPlanDraft ?? buildDefaultFloorPlanDraft();
      } else if (validFloorPlanDraft) {
        targetDraft = validFloorPlanDraft;
      } else if (state.projectInput.network.kind === "graph") {
        targetDraft = {
          projectInput: state.projectInput,
          activeFloorId: state.activeFloorId,
          zoneCadMetaById: state.zoneCadMetaById,
          headCadMetaById: state.headCadMetaById,
          hasManualSprinklerEdits: state.hasManualSprinklerEdits,
          pinnedGoverningZoneKey: state.pinnedGoverningZoneKey,
        };
      } else {
        targetDraft = buildDefaultFloorPlanDraft();
      }

      const synced = syncFloorPlanGoverningHazard(
        targetDraft.projectInput,
        targetDraft.pinnedGoverningZoneKey,
      );
      const nextInput = synced.nextInput;
      const nextActiveFloorId =
        targetDraft.activeFloorId && nextInput.floors?.some((f) => f.id === targetDraft.activeFloorId)
          ? targetDraft.activeFloorId
          : (nextInput.floors?.[0]?.id ?? "floor-1f");
      const nextBoundaryId =
        nextInput.network.kind === "graph" ? (nextInput.network.boundaries?.[0]?.id ?? "ROOM_1") : "ROOM_1";

      applyInputUpdate(() => ({
        projectInput: nextInput,
        municipalDraft: extractMunicipalDraft(nextInput),
        extra: {
          appMode: "FLOOR_PLAN",
          activeFloorId: nextActiveFloorId,
          activeBoundaryId: nextBoundaryId,
          zoneCadMetaById: targetDraft.zoneCadMetaById,
          headCadMetaById: targetDraft.headCadMetaById,
          hasManualSprinklerEdits: targetDraft.hasManualSprinklerEdits,
          pinnedGoverningZoneKey: synced.nextPinnedKey,
          lastIdealizedExtent: extractIdealizedExtent(nextInput),
          graphUndoStack: [],
          graphRedoStack: [],
          activeCadModal: "NONE",
          modalRevertSnapshot: null,
          selectedCanvasNodeId: null,
          selectedCanvasEdgeId: null,
        },
      }));
    },

    setActiveFloorId: (floorId) =>
      set((state) => {
        if (state.appMode === "FLOOR_PLAN") {
          persistModeDraftForState(state, { activeFloorId: floorId });
        }
        return { activeFloorId: floorId };
      }),

    setPinnedGoverningZoneKey: (zoneKey) =>
      applyInputUpdate((state) => {
        const synced = syncFloorPlanGoverningHazard(state.projectInput, zoneKey);
        return {
          projectInput: synced.nextInput,
          extra: {
            pinnedGoverningZoneKey: synced.nextPinnedKey,
          },
        };
      }),

    // Pure view projection toggle: never mutates projectInput or lastResult (GM-03, E2E-04)
    setDisplayUnitSystem: (sys) =>
      set((state) => {
        const savedNow = saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: sys,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: state.zoneCadMetaById,
          headCadMetaById: state.headCadMetaById,
        });
        return {
          displayUnitSystem: sys,
          ...(savedNow ? { lastAutoSavedIso: new Date().toISOString() } : {}),
        };
      }),

    setHazardClass: (hazardClass) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          hazardClass,
          ...(hazardClass !== "STORAGE_OVER_12FT" && state.projectInput.storageConfig?.enabled
            ? {
                storageConfig: {
                  ...state.projectInput.storageConfig,
                  enabled: false,
                },
              }
            : {}),
        },
      })),

    setSystemType: (systemType) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          systemType,
          isQuickResponse: systemType === "dry" ? false : state.projectInput.isQuickResponse,
          hasListedNitrogenGenerator98Pct:
            systemType === "wet" ? false : state.projectInput.hasListedNitrogenGenerator98Pct,
        },
      })),

    setQuickResponse: (isQuickResponse) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          isQuickResponse: state.projectInput.systemType === "dry" ? false : isQuickResponse,
        },
      })),

    setSlopedCeiling: (isSlopedCeilingOver2In12) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          isSlopedCeilingOver2In12,
        },
      })),

    setCeilingHeightFt: (heightFt) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          ceilingHeightFt: isPositiveFinite(heightFt) ? heightFt : undefined,
        },
      })),

    setHighestSprinklerElevFt: (elevFt) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "idealized-tree") {
          return { projectInput: state.projectInput };
        }
        const safeElev =
          typeof elevFt === "number" && Number.isFinite(elevFt)
            ? Math.max(0, Math.min(1000, elevFt))
            : state.projectInput.network.highestSprinklerElevFt;
        return {
          projectInput: {
            ...state.projectInput,
            network: {
              ...state.projectInput.network,
              highestSprinklerElevFt: safeElev,
            },
          },
        };
      }),

    setMainRunFt: (runFt) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "idealized-tree") {
          return { projectInput: state.projectInput };
        }
        const safeRun =
          isPositiveFinite(runFt) && runFt <= 10000 ? runFt : state.projectInput.network.mainRunFt;
        return {
          projectInput: {
            ...state.projectInput,
            network: {
              ...state.projectInput.network,
              mainRunFt: safeRun,
            },
          },
        };
      }),

    setWaterSupplyMode,
    setMunicipalTestData,

    setKFactor: (kFactor) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          kFactor,
        },
      })),

    setSpacingFt,

    setBuildingStoreys: (storeys) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          projectMeta: {
            ...state.projectInput.projectMeta,
            buildingStoreys: isPositiveFinite(storeys)
              ? Math.min(150, Math.max(1, Math.round(storeys)))
              : undefined,
          },
        },
      })),

    setPipeMaterialId: (pipeMaterialId) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          pipeMaterialId,
          hasListedNitrogenGenerator98Pct:
            pipeMaterialId === "CPVC_SDR13_5" ? false : state.projectInput.hasListedNitrogenGenerator98Pct,
        },
      })),

    setDesignDensityOverride: (densityGpmPerFt2) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          designDensityGpmPerFt2Override: isPositiveFinite(densityGpmPerFt2) ? densityGpmPerFt2 : undefined,
        },
      })),

    setBaseAreaOverride,

    setTotalHoseOverride: (hoseGpm) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          totalHoseAllowanceGpmOverride:
            typeof hoseGpm === "number" && Number.isFinite(hoseGpm) && hoseGpm >= 0 ? hoseGpm : undefined,
        },
      })),

    setInsideHoseGpm,

    setPumpFeedsOutsideHose: (pumpFeedsOutsideHose) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          pumpFeedsOutsideHose,
        },
      })),

    setDurationOverride,
    setHeuristic,

    setMinSuctionPressurePsi: (psi) =>
      applyInputUpdate((state) => {
        if (state.projectInput.supply.mode !== "PUMP_AND_TANK") {
          return { projectInput: state.projectInput };
        }
        const safePsi =
          typeof psi === "number" && Number.isFinite(psi) ? Math.max(-5, Math.min(150, psi)) : 0;
        return {
          projectInput: {
            ...state.projectInput,
            supply: {
              ...state.projectInput.supply,
              minSuctionPressurePsi: safePsi,
            },
          },
        };
      }),

    setAllowableLeakageGalPer10Min: (galPer10Min) =>
      applyInputUpdate((state) => {
        const safeLeak =
          typeof galPer10Min === "number" && Number.isFinite(galPer10Min)
            ? Math.max(0, Math.min(200, galPer10Min))
            : 10;
        return {
          projectInput: {
            ...state.projectInput,
            supply: {
              ...state.projectInput.supply,
              allowableLeakageGalPer10Min: safeLeak,
            },
          },
        };
      }),

    setPipeGroupOverride: (group, nominalIn) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "idealized-tree") {
          return { projectInput: state.projectInput };
        }
        const nextOverrides = { ...state.projectInput.network.pipeGroupOverrides };
        if (nominalIn === undefined) {
          delete nextOverrides[group];
        } else {
          nextOverrides[group] = nominalIn;
        }
        return {
          projectInput: {
            ...state.projectInput,
            network: {
              ...state.projectInput.network,
              pipeGroupOverrides: nextOverrides,
            },
          },
        };
      }),

    setCFactorOverride: (cFactor) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          cFactorOverride: isPositiveFinite(cFactor) ? Math.round(cFactor) : undefined,
        },
      })),

    setNitrogenGenerator,

    setConcealedSpace: (hasUnsprinkleredCombustibleConcealedSpace) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          hasUnsprinkleredCombustibleConcealedSpace,
        },
      })),

    setProjectMeta: (meta) =>
      applyInputUpdate((state) => {
        const nextTitle =
          meta.title !== undefined
            ? meta.title.trim().length > 0
              ? meta.title.slice(0, 120)
              : "Untitled AFSS Feasibility Study"
            : state.projectInput.projectMeta.title;
        return {
          projectInput: {
            ...state.projectInput,
            projectMeta: {
              ...state.projectInput.projectMeta,
              ...meta,
              title: nextTitle,
            },
          },
        };
      }),

    applyRirrOccupancySelection: (occupancyCode) =>
      applyInputUpdate((state) => {
        const match = ra9514Data.occupancies.find((o) => o.code === occupancyCode);
        if (!match) {
          return { projectInput: state.projectInput };
        }
        const nextHazard = match.recommendedHazardClass as HazardClass;
        const currentDur = state.projectInput.durationMinutesOverride;
        const nextDurationOverride =
          currentDur !== undefined && currentDur < match.minDurationMinutes ? undefined : currentDur;
        return {
          projectInput: {
            ...state.projectInput,
            hazardClass: nextHazard,
            durationMinutesOverride: nextDurationOverride,
            projectMeta: {
              ...state.projectInput.projectMeta,
              rirrOccupancyCode: match.code,
            },
          },
          extra: {
            isRirrModalOpen: false,
          },
        };
      }),

    setActiveMobileTab: (activeMobileTab) => set({ activeMobileTab }),
    setL2DrawerOpen: (isL2DrawerOpen) => set({ isL2DrawerOpen }),
    setL3ExpertOpen: (isL3ExpertOpen) => set({ isL3ExpertOpen }),
    setTier2DrawerOpen: (isTier2DrawerOpen) => set({ isTier2DrawerOpen }),
    toggleTier2Drawer: () => set((s) => ({ isTier2DrawerOpen: !s.isTier2DrawerOpen })),
    setActiveTier2Tab: (activeTier2Tab) => set({ activeTier2Tab }),
    setRirrModalOpen: (isRirrModalOpen) => set({ isRirrModalOpen }),

    resetFieldToDefault: (fieldKey) =>
      applyInputUpdate((state) => {
        const defaults = createDefaultProjectInput();
        const pi = state.projectInput;

        switch (fieldKey) {
          case "kFactor":
            return { projectInput: { ...pi, kFactor: defaults.kFactor } };
          case "spacing":
          case "spacingAlongBranchFt":
          case "spacingBetweenBranchesFt":
            if (pi.network.kind !== "idealized-tree") return { projectInput: pi };
            return {
              projectInput: {
                ...pi,
                network: {
                  ...pi.network,
                  spacingAlongBranchFt: undefined,
                  spacingBetweenBranchesFt: undefined,
                },
              },
            };
          case "buildingStoreys":
            return {
              projectInput: {
                ...pi,
                projectMeta: { ...pi.projectMeta, buildingStoreys: undefined },
              },
            };
          case "ceilingHeightFt":
            return { projectInput: { ...pi, ceilingHeightFt: undefined } };
          case "pipeMaterialId":
            return {
              projectInput: {
                ...pi,
                pipeMaterialId: defaults.pipeMaterialId,
                hasListedNitrogenGenerator98Pct:
                  defaults.pipeMaterialId === "CPVC_SDR13_5" ? false : pi.hasListedNitrogenGenerator98Pct,
              },
            };
          case "designDensityGpmPerFt2Override":
          case "designDensity":
            return { projectInput: { ...pi, designDensityGpmPerFt2Override: undefined } };
          case "baseDesignAreaFt2Override":
          case "baseDesignArea":
            return { projectInput: { ...pi, baseDesignAreaFt2Override: undefined } };
          case "totalHoseAllowanceGpmOverride":
          case "totalHoseAllowance":
            return { projectInput: { ...pi, totalHoseAllowanceGpmOverride: undefined } };
          case "insideHoseAllowanceGpm":
            return { projectInput: { ...pi, insideHoseAllowanceGpm: 0 } };
          case "pumpFeedsOutsideHose":
            return { projectInput: { ...pi, pumpFeedsOutsideHose: true } };
          case "durationMinutesOverride":
          case "durationMinutes":
            return { projectInput: { ...pi, durationMinutesOverride: undefined } };
          case "fittingMultiplier":
          case "heuristics.fittingMultiplier":
            return {
              projectInput: {
                ...pi,
                heuristics: {
                  ...pi.heuristics,
                  fittingMultiplier: defaults.heuristics.fittingMultiplier,
                },
              },
            };
          case "riserValveLossPsi":
          case "heuristics.riserValveLossPsi":
            return {
              projectInput: {
                ...pi,
                heuristics: {
                  ...pi.heuristics,
                  riserValveLossPsi: defaults.heuristics.riserValveLossPsi,
                },
              },
            };
          case "safetyMargin":
          case "safetyMarginMode":
          case "customSafetyMarginPsi":
          case "heuristics.safetyMarginMode":
            return {
              projectInput: {
                ...pi,
                heuristics: {
                  ...pi.heuristics,
                  safetyMarginMode: defaults.heuristics.safetyMarginMode,
                  customSafetyMarginPsi: defaults.heuristics.customSafetyMarginPsi,
                },
              },
            };
          case "velocityCautionFtPerSec":
          case "heuristics.velocityCautionFtPerSec":
            return {
              projectInput: {
                ...pi,
                heuristics: {
                  ...pi.heuristics,
                  velocityCautionFtPerSec: defaults.heuristics.velocityCautionFtPerSec,
                },
              },
            };
          case "velocityCriticalFtPerSec":
          case "heuristics.velocityCriticalFtPerSec":
            return {
              projectInput: {
                ...pi,
                heuristics: {
                  ...pi.heuristics,
                  velocityCriticalFtPerSec: defaults.heuristics.velocityCriticalFtPerSec,
                },
              },
            };
          case "minSuctionPressurePsi":
          case "supply.minSuctionPressurePsi":
            if (pi.supply.mode !== "PUMP_AND_TANK") return { projectInput: pi };
            return {
              projectInput: {
                ...pi,
                supply: { ...pi.supply, minSuctionPressurePsi: 0 },
              },
            };
          case "allowableLeakageGalPer10Min":
          case "supply.allowableLeakageGalPer10Min":
            return {
              projectInput: {
                ...pi,
                supply: { ...pi.supply, allowableLeakageGalPer10Min: 10 },
              },
            };
          case "hasUnsprinkleredCombustibleConcealedSpace":
            return {
              projectInput: { ...pi, hasUnsprinkleredCombustibleConcealedSpace: false },
            };
          case "branchNominalIn":
          case "pipeGroupOverrides.branchNominalIn":
          case "crossMainNominalIn":
          case "pipeGroupOverrides.crossMainNominalIn":
          case "feedMainNominalIn":
          case "pipeGroupOverrides.feedMainNominalIn":
          case "riserNominalIn":
          case "pipeGroupOverrides.riserNominalIn": {
            if (pi.network.kind !== "idealized-tree") return { projectInput: pi };
            const key = fieldKey.replace("pipeGroupOverrides.", "") as PipeGroupKey;
            const nextOverrides = { ...pi.network.pipeGroupOverrides };
            delete nextOverrides[key];
            return {
              projectInput: {
                ...pi,
                network: { ...pi.network, pipeGroupOverrides: nextOverrides },
              },
            };
          }
          case "pipeGroupOverrides":
            if (pi.network.kind !== "idealized-tree") return { projectInput: pi };
            return {
              projectInput: {
                ...pi,
                network: { ...pi.network, pipeGroupOverrides: {} },
              },
            };
          case "cFactorOverride":
            return { projectInput: { ...pi, cFactorOverride: undefined } };
          case "hasListedNitrogenGenerator98Pct":
            return { projectInput: { ...pi, hasListedNitrogenGenerator98Pct: false } };
          case "frictionModel":
            return { projectInput: { ...pi, frictionModel: "hazen-williams" } };
          case "includeVelocityPressure":
            return { projectInput: { ...pi, includeVelocityPressure: false } };
          case "sprinklerCurveMode":
            return { projectInput: { ...pi, sprinklerCurveMode: "STANDARD_SPRAY" } };
          case "residentialCompartmentHeads":
            return { projectInput: { ...pi, residentialCompartmentHeads: undefined } };
          case "autoSizeUnlockedEdges":
            return { projectInput: { ...pi, autoSizeUnlockedEdges: false } };
          case "riserValveIds":
            return { projectInput: { ...pi, riserValveIds: [] } };
          case "riserCustomValveLossPsi":
            return { projectInput: { ...pi, riserCustomValveLossPsi: undefined } };
          case "standpipe":
            return { projectInput: { ...pi, standpipe: undefined } };
          case "suction":
            return { projectInput: { ...pi, suction: undefined } };
          case "fluid":
            return { projectInput: { ...pi, fluid: undefined } };
          case "maxAmbientCeilingTempF":
            return { projectInput: { ...pi, maxAmbientCeilingTempF: undefined } };
          case "ceilingConstruction":
            return { projectInput: { ...pi, ceilingConstruction: undefined } };
          default:
            return { projectInput: pi };
        }
      }),

    resetAllToDefaults,
    loadProjectInput,

    // Tier 2 Exact-Network & Equipment Actions (GM-29..GM-36)
    seedGraphFromIdealizedTree: () =>
      applyInputUpdate((state) => {
        const geom = computeRemoteAreaGeometry(state.projectInput);
        const materialized = materializeNetwork(state.projectInput, geom);
        const referenced = new Set<string>();
        for (const edge of materialized.edges) {
          referenced.add(edge.fromNodeId);
          referenced.add(edge.toNodeId);
        }
        const nextExtent =
          state.projectInput.network.kind === "idealized-tree"
            ? extractIdealizedExtent(state.projectInput)
            : state.lastIdealizedExtent;
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              kind: "graph",
              nodes: materialized.nodes.filter((n) => referenced.has(n.id)).map((node) => ({ ...node })),
              edges: materialized.edges.map((edge) => ({
                ...edge,
                fittings: edge.fittings.map((f) => ({ ...f })),
              })),
            },
          },
          extra: {
            lastIdealizedExtent: nextExtent,
          },
        };
      }),

    resetNetworkToIdealizedTree: () =>
      applyInputUpdate((state) => {
        const ext = state.lastIdealizedExtent;
        return {
          projectInput: {
            ...state.projectInput,
            layout: "tree",
            costOptimizeGrid: false,
            autoSizeUnlockedEdges: false,
            network: {
              kind: "idealized-tree",
              highestSprinklerElevFt: ext.highestSprinklerElevFt,
              mainRunFt: ext.mainRunFt,
              ...(ext.spacingAlongBranchFt !== undefined
                ? { spacingAlongBranchFt: ext.spacingAlongBranchFt }
                : {}),
              ...(ext.spacingBetweenBranchesFt !== undefined
                ? { spacingBetweenBranchesFt: ext.spacingBetweenBranchesFt }
                : {}),
              pipeGroupOverrides: {},
            },
          },
        };
      }),

    updateGraphEdge: (edgeId, patch) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        return {
          projectInput: {
            ...state.projectInput,
            network: {
              ...state.projectInput.network,
              edges: state.projectInput.network.edges.map((edge) => {
                if (edge.id !== edgeId) {
                  return edge;
                }
                const next: GraphEdge = { ...edge };
                if ("lengthFt" in patch && isPositiveFinite(patch.lengthFt)) {
                  next.lengthFt = patch.lengthFt;
                  if (patch.use3DGeometryLength === undefined) {
                    next.use3DGeometryLength = false;
                  }
                }
                if ("nominalIn" in patch && patch.nominalIn !== undefined) {
                  next.nominalIn = patch.nominalIn;
                }
                if ("group" in patch && patch.group !== undefined) {
                  next.group = patch.group;
                }
                if ("materialId" in patch && patch.materialId !== undefined) {
                  next.materialId = patch.materialId;
                  next.nominalIn = clampEdgeNominalSize(next.materialId, next.nominalIn);
                } else if ("nominalIn" in patch && patch.nominalIn !== undefined) {
                  next.nominalIn = clampEdgeNominalSize(next.materialId, next.nominalIn);
                }
                if ("isSizeLocked" in patch && typeof patch.isSizeLocked === "boolean") {
                  next.isSizeLocked = patch.isSizeLocked;
                }
                if ("autoDetectFittings" in patch && typeof patch.autoDetectFittings === "boolean") {
                  next.autoDetectFittings = patch.autoDetectFittings;
                }
                if ("use3DGeometryLength" in patch && typeof patch.use3DGeometryLength === "boolean") {
                  next.use3DGeometryLength = patch.use3DGeometryLength;
                }
                if ("valveCurveId" in patch) {
                  next.valveCurveId =
                    typeof patch.valveCurveId === "string" && patch.valveCurveId.trim().length > 0
                      ? patch.valveCurveId
                      : undefined;
                }
                if ("customValveLossPsi" in patch) {
                  next.customValveLossPsi =
                    typeof patch.customValveLossPsi === "number" &&
                    Number.isFinite(patch.customValveLossPsi) &&
                    patch.customValveLossPsi >= 0
                      ? Math.min(100, patch.customValveLossPsi)
                      : undefined;
                }
                if ("fittings" in patch && Array.isArray(patch.fittings)) {
                  next.fittings = patch.fittings
                    .filter((f) => f && typeof f.count === "number" && Number.isFinite(f.count))
                    .map((f) => ({
                      type: f.type,
                      count: Math.max(0, Math.round(f.count)),
                    }))
                    .filter((f) => f.count > 0);
                }
                return next;
              }),
            },
          },
        };
      }),

    addGraphEdgeFitting: (edgeId, fittingType, countDelta = 1) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const roundedDelta = Number.isFinite(countDelta) ? Math.round(countDelta) : 1;
        return {
          projectInput: {
            ...state.projectInput,
            network: {
              ...state.projectInput.network,
              edges: state.projectInput.network.edges.map((edge) => {
                if (edge.id !== edgeId) {
                  return edge;
                }
                const existing = edge.fittings.find((f) => f.type === fittingType);
                const nextCount = Math.max(0, (existing?.count ?? 0) + roundedDelta);
                const others = edge.fittings.filter((f) => f.type !== fittingType).map((f) => ({ ...f }));
                const nextFittings: FittingCount[] =
                  nextCount > 0 ? [...others, { type: fittingType, count: nextCount }] : others;
                return {
                  ...edge,
                  fittings: nextFittings,
                };
              }),
            },
          },
        };
      }),

    clearGraphEdgeFittings: (edgeId) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        return {
          projectInput: {
            ...state.projectInput,
            network: {
              ...state.projectInput.network,
              edges: state.projectInput.network.edges.map((edge) =>
                edge.id === edgeId ? { ...edge, fittings: [] } : edge,
              ),
            },
          },
        };
      }),

    setAutoSizeUnlockedEdges: (enabled) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          autoSizeUnlockedEdges: enabled,
        },
      })),

    upsizeHighVelocityPipes: () => {
      let resizedCount = 0;
      let passes = 0;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const res = upsizeHighVelocityGraphEdges(state.projectInput);
        passes = res.passes;
        resizedCount = res.resizedEdgeIds.length;
        if (res.resizedEdgeIds.length === 0) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              edges: res.nextEdges,
            },
          },
          extra: undoSnapshot
            ? {
                graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                graphRedoStack: [],
              }
            : undefined,
        };
      });
      return { resizedCount, passes };
    },

    setRiserValveIds: (ids) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          riserValveIds: [...ids],
        },
      })),

    toggleRiserValveId: (valveId) =>
      applyInputUpdate((state) => {
        const current = state.projectInput.riserValveIds ?? [];
        const exists = current.includes(valveId);
        const nextIds = exists ? current.filter((id) => id !== valveId) : [...current, valveId];
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            riserValveIds: nextIds,
          },
        };
      }),

    setRiserCustomValveLossPsi: (psi) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          riserCustomValveLossPsi:
            typeof psi === "number" && Number.isFinite(psi) && psi >= 0 ? Math.min(100, psi) : undefined,
        },
      })),

    setStandpipeConfig: (patch) =>
      applyInputUpdate((state) => {
        if (patch === undefined) {
          return {
            projectInput: {
              ...state.projectInput,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              standpipe: undefined,
            },
          };
        }
        const base: StandpipeSpec = state.projectInput.standpipe ?? {
          enabled: false,
          standpipeCount: 1,
          standpipeClass: "CLASS_I",
          fullySprinklered: true,
          topOutletResidualPsi: 100,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            standpipe: {
              ...base,
              ...patch,
            },
          },
        };
      }),

    setStandpipeEnabled: (enabled) =>
      applyInputUpdate((state) => {
        const base: StandpipeSpec = state.projectInput.standpipe ?? {
          enabled,
          standpipeCount: 1,
          standpipeClass: "CLASS_I",
          fullySprinklered: true,
          topOutletResidualPsi: 100,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            standpipe: {
              ...base,
              enabled,
            },
          },
        };
      }),

    setSuctionConfig: (patch) =>
      applyInputUpdate((state) => {
        if (patch === undefined) {
          return {
            projectInput: {
              ...state.projectInput,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              suction: undefined,
            },
          };
        }
        const base = state.projectInput.suction ?? SuctionAndTankSpecSchema.parse({});
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            suction: {
              ...base,
              ...patch,
            },
          },
        };
      }),

    clearSuctionConfig: () =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          suction: undefined,
        },
      })),

    setFluidPreset: (presetId, customPatch) =>
      applyInputUpdate((state) => {
        const preset = fluidsCatalog.presets[presetId];
        const nextFluidType = preset.fluidType as FluidSpec["fluidType"];
        const preservedVolume =
          nextFluidType === "WATER" ? 0 : (state.projectInput.fluid?.antifreezeVolumeGal ?? 0);
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            fluid: {
              presetId,
              fluidType: nextFluidType,
              densityLbPerFt3: preset.densityLbPerFt3,
              dynamicViscosityCp: preset.dynamicViscosityCp,
              antifreezeVolumeGal: preservedVolume,
              ...customPatch,
            },
          },
        };
      }),

    setFluidCustom: (patch) =>
      applyInputUpdate((state) => {
        const base: FluidSpec = state.projectInput.fluid ?? {
          presetId: "WATER_68F",
          fluidType: "WATER",
          densityLbPerFt3: 62.4,
          dynamicViscosityCp: 1.0,
          antifreezeVolumeGal: 0,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            fluid: {
              ...base,
              ...patch,
            },
          },
        };
      }),

    setFrictionModel: (frictionModel) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          frictionModel,
        },
      })),

    setIncludeVelocityPressure: (includeVelocityPressure) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          includeVelocityPressure,
        },
      })),

    setSprinklerCurveMode: (sprinklerCurveMode, residentialCompartmentHeads) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          sprinklerCurveMode,
          ...(residentialCompartmentHeads !== undefined && Number.isFinite(residentialCompartmentHeads)
            ? {
                residentialCompartmentHeads: Math.min(
                  4,
                  Math.max(1, Math.round(residentialCompartmentHeads)),
                ),
              }
            : {}),
        },
      })),

    setResidentialCompartmentHeads: (count) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          residentialCompartmentHeads: Number.isFinite(count)
            ? Math.min(4, Math.max(1, Math.round(count)))
            : state.projectInput.residentialCompartmentHeads,
        },
      })),

    setAdditionalFlowTests: (tests) =>
      applyInputUpdate((state) => {
        if (state.projectInput.supply.mode !== "MUNICIPAL") {
          return { projectInput: state.projectInput };
        }
        const validTests = tests
          .map((t) => FlowTestPointSchema.safeParse(t))
          .filter((r): r is { success: true; data: FlowTestPoint } => r.success)
          .map((r) => r.data);
        const nextDraft: MunicipalDraft = { ...state.municipalDraft };
        if (validTests.length > 0) {
          nextDraft.additionalFlowTests = validTests;
        } else {
          nextDraft.additionalFlowTests = undefined;
        }
        return {
          municipalDraft: nextDraft,
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            supply: {
              ...state.projectInput.supply,
              additionalFlowTests: validTests.length > 0 ? validTests : undefined,
            },
          },
        };
      }),

    addAdditionalFlowTest: (test) =>
      applyInputUpdate((state) => {
        if (state.projectInput.supply.mode !== "MUNICIPAL") {
          return { projectInput: state.projectInput };
        }
        const baseStatic = isPositiveFinite(state.projectInput.supply.staticPressurePsi)
          ? state.projectInput.supply.staticPressurePsi
          : 75;
        const baseResidual = isPositiveFinite(state.projectInput.supply.residualPressurePsi)
          ? state.projectInput.supply.residualPressurePsi
          : Math.max(20, baseStatic - 15);
        const baseFlow = isPositiveFinite(state.projectInput.supply.testFlowGpm)
          ? state.projectInput.supply.testFlowGpm
          : 1000;
        const candidate: FlowTestPoint = {
          staticPressurePsi: test?.staticPressurePsi ?? baseStatic,
          residualPressurePsi: test?.residualPressurePsi ?? baseResidual,
          testFlowGpm: test?.testFlowGpm ?? baseFlow,
        };
        const parsed = FlowTestPointSchema.safeParse(candidate);
        if (!parsed.success) {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.supply.additionalFlowTests ?? [];
        const nextTests = [...existing.map((t) => ({ ...t })), parsed.data];
        return {
          municipalDraft: {
            ...state.municipalDraft,
            additionalFlowTests: nextTests,
          },
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            supply: {
              ...state.projectInput.supply,
              additionalFlowTests: nextTests,
            },
          },
        };
      }),

    updateAdditionalFlowTest: (index, patch) =>
      applyInputUpdate((state) => {
        if (state.projectInput.supply.mode !== "MUNICIPAL") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.supply.additionalFlowTests ?? [];
        if (index < 0 || index >= existing.length) {
          return { projectInput: state.projectInput };
        }
        const parsed = FlowTestPointSchema.safeParse({ ...existing[index], ...patch });
        if (!parsed.success) {
          return { projectInput: state.projectInput };
        }
        const nextTests = existing.map((t, i) => (i === index ? parsed.data : { ...t }));
        return {
          municipalDraft: {
            ...state.municipalDraft,
            additionalFlowTests: nextTests,
          },
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            supply: {
              ...state.projectInput.supply,
              additionalFlowTests: nextTests,
            },
          },
        };
      }),

    removeAdditionalFlowTest: (index) =>
      applyInputUpdate((state) => {
        if (state.projectInput.supply.mode !== "MUNICIPAL") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.supply.additionalFlowTests ?? [];
        if (index < 0 || index >= existing.length) {
          return { projectInput: state.projectInput };
        }
        const nextTests = existing.filter((_, idx) => idx !== index).map((t) => ({ ...t }));
        const nextDraft: MunicipalDraft = { ...state.municipalDraft };
        if (nextTests.length > 0) {
          nextDraft.additionalFlowTests = nextTests;
        } else {
          nextDraft.additionalFlowTests = undefined;
        }
        return {
          municipalDraft: nextDraft,
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            supply: {
              ...state.projectInput.supply,
              additionalFlowTests: nextTests.length > 0 ? nextTests : undefined,
            },
          },
        };
      }),

    // Tier 3 2.5D Layout Canvas & Recommender Matrix Actions (GM-37..GM-42)
    setWorkspaceMode: (workspaceMode) => set({ workspaceMode }),

    openIn25DCanvas: () =>
      applyInputUpdate((state) => {
        const pi = state.projectInput;
        const buildDefaultBoundary = (nodesForBox: GraphNode[]): RoomPolygon => {
          const sprinklerNodes = nodesForBox.filter((n) => n.kind === "SPRINKLER");
          const boxNodes = sprinklerNodes.length > 0 ? sprinklerNodes : nodesForBox;
          const minX = boxNodes.length > 0 ? Math.min(...boxNodes.map((n) => n.xFt)) : 0;
          const maxX = boxNodes.length > 0 ? Math.max(...boxNodes.map((n) => n.xFt)) : 30;
          const minY = boxNodes.length > 0 ? Math.min(...boxNodes.map((n) => n.yFt)) : 0;
          const maxY = boxNodes.length > 0 ? Math.max(...boxNodes.map((n) => n.yFt)) : 20;
          const padX = 6.0;
          const padY = 5.0;
          const maxZ = boxNodes.length > 0 ? Math.max(...boxNodes.map((n) => n.zFt)) : 12;
          return {
            id: "ROOM_1",
            label: "Protected Zone 1",
            verticesFt: [
              { xFt: minX - padX, yFt: minY - padY },
              { xFt: maxX + padX, yFt: minY - padY },
              { xFt: maxX + padX, yFt: maxY + padY },
              { xFt: minX - padX, yFt: maxY + padY },
            ],
            ceilingHeightFt: pi.ceilingHeightFt ?? Math.min(30, Math.max(10, maxZ > 30 ? 12 : maxZ)),
          };
        };

        if (pi.network.kind === "graph") {
          const defaultNodeId =
            state.selectedCanvasNodeId && pi.network.nodes.some((n) => n.id === state.selectedCanvasNodeId)
              ? state.selectedCanvasNodeId
              : (pi.network.nodes.find((n) => n.kind === "RISER_TOP")?.id ?? pi.network.nodes[0]?.id ?? null);
          const defaultEdgeId =
            state.selectedCanvasEdgeId && pi.network.edges.some((e) => e.id === state.selectedCanvasEdgeId)
              ? state.selectedCanvasEdgeId
              : (pi.network.edges[pi.network.edges.length - 1]?.id ?? null);
          const hasBoundaries = (pi.network.boundaries?.length ?? 0) > 0;
          const nextNetwork = hasBoundaries
            ? pi.network
            : {
                ...pi.network,
                boundaries: [buildDefaultBoundary(pi.network.nodes)],
              };
          const nextBoundaries = nextNetwork.boundaries ?? [];
          const nextActiveBoundaryId =
            state.activeBoundaryId && nextBoundaries.some((b) => b.id === state.activeBoundaryId)
              ? state.activeBoundaryId
              : (nextBoundaries[0]?.id ?? "ROOM_1");
          return {
            projectInput: hasBoundaries ? pi : { ...pi, network: nextNetwork },
            extra: {
              workspaceMode: "CANVAS_25D",
              selectedCanvasNodeId: defaultNodeId,
              selectedCanvasEdgeId: defaultEdgeId,
              activeBoundaryId: nextActiveBoundaryId,
            },
          };
        }

        const geom = computeRemoteAreaGeometry(pi);
        const materialized = materializeNetwork(pi, geom);
        const referenced = new Set<string>();
        for (const edge of materialized.edges) {
          referenced.add(edge.fromNodeId);
          referenced.add(edge.toNodeId);
        }
        const activeNodes = materialized.nodes
          .filter((n) => referenced.has(n.id))
          .map((node) => ({ ...node }));
        const boundaries: RoomPolygon[] = [buildDefaultBoundary(activeNodes)];

        const edges = materialized.edges.map((edge) => ({
          ...edge,
          autoDetectFittings: true,
          use3DGeometryLength: true,
          fittings: edge.fittings.map((f) => ({ ...f })),
        }));
        const nextExtent = extractIdealizedExtent(pi);
        const defaultNodeId =
          activeNodes.find((n) => n.kind === "RISER_TOP")?.id ?? activeNodes[0]?.id ?? null;
        const defaultEdgeId = edges[edges.length - 1]?.id ?? null;

        return {
          projectInput: {
            ...pi,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              kind: "graph",
              nodes: activeNodes,
              edges,
              ...(boundaries ? { boundaries } : {}),
            },
          },
          extra: {
            workspaceMode: "CANVAS_25D",
            lastIdealizedExtent: nextExtent,
            selectedCanvasNodeId: defaultNodeId,
            selectedCanvasEdgeId: defaultEdgeId,
            activeBoundaryId: "ROOM_1",
          },
        };
      }),

    setCanvasTool: (canvasTool) => set({ canvasTool }),
    setSelectedCanvasNodeId: (selectedCanvasNodeId) => set({ selectedCanvasNodeId }),
    setSelectedCanvasEdgeId: (selectedCanvasEdgeId) => set({ selectedCanvasEdgeId }),
    setCanvasSnapMode: (canvasSnapMode) => set({ canvasSnapMode }),
    setCanvasOverlayToggles: (patch) => set((s) => ({ ...s, ...patch })),
    setCanvasShowCoverage: (canvasShowCoverage) => set({ canvasShowCoverage }),
    toggleCanvasShowCoverage: () => set((s) => ({ canvasShowCoverage: !s.canvasShowCoverage })),
    setCanvasUnderlay: (canvasUnderlay) => set({ canvasUnderlay }),

    pushCanvasUndoSnapshot: () => {
      const state = get();
      const snap = captureGraphSnapshot(state);
      if (!snap) return;
      set({
        graphUndoStack: [...state.graphUndoStack.slice(-24), snap],
        graphRedoStack: [],
      });
    },

    openCadModal: (modal, boundaryId) => {
      if (get().projectInput.network.kind !== "graph") {
        get().openIn25DCanvas();
      }
      const state = get();
      const boundaries =
        state.projectInput.network.kind === "graph" ? (state.projectInput.network.boundaries ?? []) : [];
      let nextBoundaryId = state.activeBoundaryId;
      if (boundaryId !== undefined) {
        nextBoundaryId = boundaryId;
      } else if (
        !nextBoundaryId ||
        (boundaries.length > 0 && !boundaries.some((b) => b.id === nextBoundaryId))
      ) {
        nextBoundaryId = boundaries[0]?.id ?? "ROOM_1";
      }
      const modalRevertSnapshot: CadModalRevertSnapshot = structuredClone({
        projectInput: state.projectInput,
        graphUndoStack: state.graphUndoStack,
        graphRedoStack: state.graphRedoStack,
        zoneCadMetaById: state.zoneCadMetaById,
        headCadMetaById: state.headCadMetaById,
      });
      set({
        activeCadModal: modal,
        activeBoundaryId: nextBoundaryId,
        modalRevertSnapshot,
      });
    },

    closeCadModal: () => set({ activeCadModal: "NONE", modalRevertSnapshot: null, canvasTool: "SELECT" }),

    revertCadModalChanges: () => {
      const snap = get().modalRevertSnapshot;
      if (!snap) {
        set({ activeCadModal: "NONE", modalRevertSnapshot: null, canvasTool: "SELECT" });
        return false;
      }
      const cloned = structuredClone(snap);
      applyInputUpdate((state) => {
        const boundaries =
          cloned.projectInput.network.kind === "graph" ? (cloned.projectInput.network.boundaries ?? []) : [];
        const nextActiveBoundaryId =
          state.activeBoundaryId && boundaries.some((b) => b.id === state.activeBoundaryId)
            ? state.activeBoundaryId
            : (boundaries[0]?.id ?? "ROOM_1");
        return {
          projectInput: cloned.projectInput,
          extra: {
            graphUndoStack: cloned.graphUndoStack,
            graphRedoStack: cloned.graphRedoStack,
            zoneCadMetaById: cloned.zoneCadMetaById,
            headCadMetaById: cloned.headCadMetaById,
            activeCadModal: "NONE",
            activeBoundaryId: nextActiveBoundaryId,
            modalRevertSnapshot: null,
            canvasTool: "SELECT",
          },
        };
      });
      return true;
    },

    setActiveBoundaryId: (activeBoundaryId) => set({ activeBoundaryId }),

    setZoneFootprintMode: (boundaryId, mode) => {
      if (mode === "POLYLINE" && get().projectInput.network.kind !== "graph") {
        get().openIn25DCanvas();
      }
      const state = get();
      const prevMeta = state.zoneCadMetaById[boundaryId] ?? defaultZoneCadMeta();
      const nextZoneCadMetaById: Record<string, ZoneCadMeta> = {
        ...state.zoneCadMetaById,
        [boundaryId]: {
          ...prevMeta,
          footprintMode: mode,
        },
      };

      if (mode === "POLYLINE" && prevMeta.footprintMode !== "POLYLINE") {
        const modalRevertSnapshot: CadModalRevertSnapshot =
          state.activeCadModal !== "NONE" && state.modalRevertSnapshot
            ? state.modalRevertSnapshot
            : structuredClone({
                projectInput: state.projectInput,
                graphUndoStack: state.graphUndoStack,
                graphRedoStack: state.graphRedoStack,
                zoneCadMetaById: state.zoneCadMetaById,
                headCadMetaById: state.headCadMetaById,
              });
        saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: state.displayUnitSystem,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: nextZoneCadMetaById,
          headCadMetaById: state.headCadMetaById,
        });
        set({
          zoneCadMetaById: nextZoneCadMetaById,
          activeCadModal: "ROOM_POLYLINE",
          activeBoundaryId: boundaryId,
          modalRevertSnapshot,
        });
        return;
      }

      saveToStorage({
        projectInput: state.projectInput,
        displayUnitSystem: state.displayUnitSystem,
        municipalDraft: state.municipalDraft,
        zoneCadMetaById: nextZoneCadMetaById,
        headCadMetaById: state.headCadMetaById,
      });
      set({ zoneCadMetaById: nextZoneCadMetaById });
    },

    convertZonePolylineToBox: (boundaryId) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const currentBoundaries = state.projectInput.network.boundaries ?? [];
        const target = currentBoundaries.find((b) => b.id === boundaryId);
        if (!target) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const bounds = computePolygonBounds(target.verticesFt);
        const widthFt = Math.max(2, bounds.width);
        const heightFt = Math.max(2, bounds.height);
        const boxVertices = [
          { xFt: bounds.minX, yFt: bounds.minY },
          { xFt: bounds.minX + widthFt, yFt: bounds.minY },
          { xFt: bounds.minX + widthFt, yFt: bounds.minY + heightFt },
          { xFt: bounds.minX, yFt: bounds.minY + heightFt },
        ];
        const nextBoundaries = currentBoundaries.map((b) =>
          b.id === boundaryId ? { ...b, verticesFt: boxVertices } : b,
        );
        const prevMeta = state.zoneCadMetaById[boundaryId] ?? defaultZoneCadMeta();
        const nextZoneCadMetaById: Record<string, ZoneCadMeta> = {
          ...state.zoneCadMetaById,
          [boundaryId]: {
            ...prevMeta,
            footprintMode: "BOX",
            rotationDeg: 0,
          },
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: nextBoundaries,
            },
          },
          extra: {
            zoneCadMetaById: nextZoneCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      }),

    setCanvasBoundaryVertices: (boundaryId, verticesFt) => {
      if (
        !Array.isArray(verticesFt) ||
        verticesFt.length < 3 ||
        !verticesFt.every((v) => v && Number.isFinite(v.xFt) && Number.isFinite(v.yFt))
      ) {
        return;
      }
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const currentBoundaries = state.projectInput.network.boundaries ?? [];
        if (!currentBoundaries.some((b) => b.id === boundaryId)) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const sanitizedVertices = verticesFt.map((v) => ({ xFt: v.xFt, yFt: v.yFt }));
        const nextBoundaries = currentBoundaries.map((b) =>
          b.id === boundaryId ? { ...b, verticesFt: sanitizedVertices } : b,
        );
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: nextBoundaries,
            },
          },
          ...(undoSnapshot
            ? {
                extra: {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                },
              }
            : {}),
        };
      });
    },

    addCanvasZoneBoundary: (opts) => {
      let createdId: string | null = null;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.network.boundaries ?? [];
        const existingIds = new Set(existing.map((b) => b.id));
        let idx = 1;
        while (existingIds.has(`ROOM_${idx}`)) {
          idx++;
        }
        const nextId = `ROOM_${idx}`;
        createdId = nextId;
        const undoSnapshot = captureGraphSnapshot(state);

        let originXFt = -6;
        let originYFt = -5;
        if (existing.length > 0) {
          const allBounds = computePolygonBounds(existing.flatMap((b) => b.verticesFt));
          originXFt = allBounds.maxX;
          originYFt = allBounds.minY;
        }
        if (opts?.originXFt !== undefined && Number.isFinite(opts.originXFt)) {
          originXFt = opts.originXFt;
        }
        if (opts?.originYFt !== undefined && Number.isFinite(opts.originYFt)) {
          originYFt = opts.originYFt;
        }
        const widthFt =
          opts?.widthFt !== undefined && Number.isFinite(opts.widthFt) ? Math.max(2, opts.widthFt) : 24;
        const heightFt =
          opts?.heightFt !== undefined && Number.isFinite(opts.heightFt) ? Math.max(2, opts.heightFt) : 20;
        const defaultCeiling = existing[0]?.ceilingHeightFt ?? state.projectInput.ceilingHeightFt ?? 12;
        const ceilingHeightFt =
          opts?.ceilingHeightFt !== undefined &&
          Number.isFinite(opts.ceilingHeightFt) &&
          opts.ceilingHeightFt > 0
            ? opts.ceilingHeightFt
            : defaultCeiling;
        const floorElevFt =
          opts?.floorElevFt !== undefined && Number.isFinite(opts.floorElevFt) ? opts.floorElevFt : 0;
        const storageHeightFt =
          opts?.storageHeightFt !== undefined &&
          Number.isFinite(opts.storageHeightFt) &&
          opts.storageHeightFt >= 0
            ? opts.storageHeightFt
            : 0;
        const label = opts?.label?.trim() ? opts.label.trim() : `Protected Zone ${idx}`;

        const newBoundary: RoomPolygon = {
          id: nextId,
          label,
          ceilingHeightFt,
          verticesFt: [
            { xFt: originXFt, yFt: originYFt },
            { xFt: originXFt + widthFt, yFt: originYFt },
            { xFt: originXFt + widthFt, yFt: originYFt + heightFt },
            { xFt: originXFt, yFt: originYFt + heightFt },
          ],
        };
        const nextZoneCadMetaById: Record<string, ZoneCadMeta> = {
          ...state.zoneCadMetaById,
          [nextId]: {
            footprintMode: "BOX",
            rotationDeg: 0,
            floorElevFt,
            storageHeightFt,
          },
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: [...existing, newBoundary],
            },
          },
          extra: {
            activeBoundaryId: nextId,
            zoneCadMetaById: nextZoneCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return createdId;
    },

    deleteCanvasZoneBoundary: (boundaryId) => {
      let deleted = false;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.network.boundaries ?? [];
        if (existing.length <= 1 || !existing.some((b) => b.id === boundaryId)) {
          return { projectInput: state.projectInput };
        }
        deleted = true;
        const undoSnapshot = captureGraphSnapshot(state);
        const remaining = existing.filter((b) => b.id !== boundaryId);
        const { [boundaryId]: _removed, ...nextZoneCadMetaById } = state.zoneCadMetaById;
        const nextActiveBoundaryId =
          state.activeBoundaryId === boundaryId ? (remaining[0]?.id ?? null) : state.activeBoundaryId;
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: remaining,
            },
          },
          extra: {
            activeBoundaryId: nextActiveBoundaryId,
            zoneCadMetaById: nextZoneCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return deleted;
    },

    translateCanvasBoundary: (boundaryId, dxFt, dyFt, recordUndo = true) => {
      if (!Number.isFinite(dxFt) || !Number.isFinite(dyFt) || (dxFt === 0 && dyFt === 0)) {
        return;
      }
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.network.boundaries ?? [];
        if (!existing.some((b) => b.id === boundaryId)) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = recordUndo !== false ? captureGraphSnapshot(state) : null;
        const nextBoundaries = existing.map((b) =>
          b.id === boundaryId ? { ...b, verticesFt: translatePolygonVertices(b.verticesFt, dxFt, dyFt) } : b,
        );
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: nextBoundaries,
            },
          },
          ...(undoSnapshot
            ? {
                extra: {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                },
              }
            : {}),
        };
      });
    },

    rotateCanvasBoundary: (boundaryId, targetRotationDeg) => {
      if (!Number.isFinite(targetRotationDeg)) {
        return;
      }
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.network.boundaries ?? [];
        const target = existing.find((b) => b.id === boundaryId);
        if (!target) {
          return { projectInput: state.projectInput };
        }
        const prevMeta = state.zoneCadMetaById[boundaryId] ?? defaultZoneCadMeta();
        const normalizedTarget = normalizeDeg360(targetRotationDeg);
        const deltaDeg = normalizedTarget - normalizeDeg360(prevMeta.rotationDeg);
        if (
          Math.abs(deltaDeg) <= 1e-9 &&
          state.zoneCadMetaById[boundaryId]?.rotationDeg === normalizedTarget
        ) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const nextVertices =
          Math.abs(deltaDeg) > 1e-9 ? rotatePolygonVertices(target.verticesFt, deltaDeg) : target.verticesFt;
        const nextBoundaries = existing.map((b) =>
          b.id === boundaryId ? { ...b, verticesFt: nextVertices } : b,
        );
        const nextZoneCadMetaById: Record<string, ZoneCadMeta> = {
          ...state.zoneCadMetaById,
          [boundaryId]: {
            ...prevMeta,
            rotationDeg: normalizedTarget,
          },
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: nextBoundaries,
            },
          },
          extra: {
            zoneCadMetaById: nextZoneCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
    },

    updateZoneCadMeta: (boundaryId, patch) =>
      set((state) => {
        const prev = state.zoneCadMetaById[boundaryId] ?? defaultZoneCadMeta();
        const nextEntry: ZoneCadMeta = {
          ...prev,
          ...patch,
          rotationDeg:
            patch.rotationDeg !== undefined && Number.isFinite(patch.rotationDeg)
              ? normalizeDeg360(patch.rotationDeg)
              : prev.rotationDeg,
          floorElevFt:
            patch.floorElevFt !== undefined && Number.isFinite(patch.floorElevFt)
              ? patch.floorElevFt
              : prev.floorElevFt,
          storageHeightFt:
            patch.storageHeightFt !== undefined &&
            Number.isFinite(patch.storageHeightFt) &&
            patch.storageHeightFt >= 0
              ? patch.storageHeightFt
              : prev.storageHeightFt,
        };
        const nextZoneCadMetaById = {
          ...state.zoneCadMetaById,
          [boundaryId]: nextEntry,
        };
        const savedNow = saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: state.displayUnitSystem,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: nextZoneCadMetaById,
          headCadMetaById: state.headCadMetaById,
        });
        if (state.appMode === "FLOOR_PLAN") {
          persistModeDraftForState(state, { zoneCadMetaById: nextZoneCadMetaById });
        }
        return {
          zoneCadMetaById: nextZoneCadMetaById,
          ...(savedNow ? { lastAutoSavedIso: new Date().toISOString() } : {}),
        };
      }),

    updateHeadCadMeta: (nodeId, patch) =>
      set((state) => {
        const prev = state.headCadMetaById[nodeId] ?? {};
        const nextEntry: HeadCadMeta = {
          ...prev,
          ...patch,
        };
        if ("sidewallAzimuthDeg" in patch) {
          nextEntry.sidewallAzimuthDeg =
            patch.sidewallAzimuthDeg !== undefined && Number.isFinite(patch.sidewallAzimuthDeg)
              ? normalizeDeg360(patch.sidewallAzimuthDeg)
              : undefined;
        }
        const nextHeadCadMetaById = {
          ...state.headCadMetaById,
          [nodeId]: nextEntry,
        };
        const savedNow = saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: state.displayUnitSystem,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: state.zoneCadMetaById,
          headCadMetaById: nextHeadCadMetaById,
        });
        if (state.appMode === "FLOOR_PLAN") {
          persistModeDraftForState(state, { headCadMetaById: nextHeadCadMetaById });
        }
        return {
          headCadMetaById: nextHeadCadMetaById,
          ...(savedNow ? { lastAutoSavedIso: new Date().toISOString() } : {}),
        };
      }),

    toggleStandbyHead: (nodeId) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const target = state.projectInput.network.nodes.find((n) => n.id === nodeId);
        if (!target) return { projectInput: state.projectInput };
        const prevMeta = state.headCadMetaById[nodeId];
        const isCurrentlyStandby = target.kind === "JUNCTION" && Boolean(prevMeta?.isStandbyHead);
        if (target.kind !== "SPRINKLER" && !isCurrentlyStandby) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const nextKind: GraphNode["kind"] = target.kind === "SPRINKLER" ? "JUNCTION" : "SPRINKLER";
        const nextStandby = nextKind === "JUNCTION";
        const nextNodes = state.projectInput.network.nodes.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                kind: nextKind,
                ...(nextKind === "SPRINKLER" ? { kFactor: n.kFactor ?? state.projectInput.kFactor } : {}),
              }
            : n,
        );
        const nextHeadCadMetaById: Record<string, HeadCadMeta> = {
          ...state.headCadMetaById,
          [nodeId]: {
            ...prevMeta,
            isStandbyHead: nextStandby,
          },
        };
        saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: state.displayUnitSystem,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: state.zoneCadMetaById,
          headCadMetaById: nextHeadCadMetaById,
        });
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: nextNodes,
            },
          },
          extra: {
            headCadMetaById: nextHeadCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      }),

    isolateRemoteAreaByRadius: (targetHeadCount) => {
      let activeCount = 0;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const nodes = state.projectInput.network.nodes;
        const headNodes = nodes.filter(
          (n) =>
            n.kind === "SPRINKLER" || (n.kind === "JUNCTION" && state.headCadMetaById[n.id]?.isStandbyHead),
        );
        if (headNodes.length === 0) {
          return { projectInput: state.projectInput };
        }
        const computedN = computeRemoteAreaGeometry(state.projectInput).totalOperatingHeadsN;
        const keepN = Math.max(1, Math.min(headNodes.length, targetHeadCount ?? computedN));
        const riser =
          nodes.find((n) => n.kind === "RISER_TOP") ?? nodes.find((n) => n.kind === "RISER_BASE") ?? nodes[0];
        const sortedHeads = [...headNodes].sort((a, b) => {
          const scoreA = a.zFt * 4 + Math.hypot(a.xFt - riser.xFt, a.yFt - riser.yFt);
          const scoreB = b.zFt * 4 + Math.hypot(b.xFt - riser.xFt, b.yFt - riser.yFt);
          return scoreB - scoreA;
        });
        const activeIds = new Set(sortedHeads.slice(0, keepN).map((n) => n.id));
        activeCount = activeIds.size;

        const undoSnapshot = captureGraphSnapshot(state);
        const nextHeadCadMetaById: Record<string, HeadCadMeta> = { ...state.headCadMetaById };
        const nextNodes = nodes.map((n) => {
          const isHead =
            n.kind === "SPRINKLER" || (n.kind === "JUNCTION" && state.headCadMetaById[n.id]?.isStandbyHead);
          if (!isHead) return n;
          const isFlowing = activeIds.has(n.id);
          nextHeadCadMetaById[n.id] = {
            ...nextHeadCadMetaById[n.id],
            isStandbyHead: !isFlowing,
          };
          return {
            ...n,
            kind: isFlowing ? ("SPRINKLER" as const) : ("JUNCTION" as const),
            ...(isFlowing ? { kFactor: n.kFactor ?? state.projectInput.kFactor } : {}),
          };
        });
        let nextEdges = state.projectInput.network.edges;
        if (state.projectInput.autoSizeUnlockedEdges && state.projectInput.layout === "gridded") {
          const candidateInput: ProjectInput = {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: nextNodes,
            },
          };
          const upsizeRes = upsizeHighVelocityGraphEdges(candidateInput);
          if (upsizeRes.resizedEdgeIds.length > 0) {
            nextEdges = upsizeRes.nextEdges;
          }
        }
        const nextProjectInput: ProjectInput = {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          network: {
            ...state.projectInput.network,
            nodes: nextNodes,
            edges: nextEdges,
          },
        };
        saveToStorage({
          projectInput: nextProjectInput,
          displayUnitSystem: state.displayUnitSystem,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: state.zoneCadMetaById,
          headCadMetaById: nextHeadCadMetaById,
        });
        return {
          projectInput: nextProjectInput,
          extra: {
            headCadMetaById: nextHeadCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return activeCount;
    },

    restoreAllStandbyHeads: () => {
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const hasStandby = state.projectInput.network.nodes.some(
          (n) => n.kind === "JUNCTION" && state.headCadMetaById[n.id]?.isStandbyHead === true,
        );
        if (!hasStandby) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const nextHeadCadMetaById: Record<string, HeadCadMeta> = { ...state.headCadMetaById };
        const nextNodes = state.projectInput.network.nodes.map((n) => {
          if (n.kind !== "JUNCTION" || nextHeadCadMetaById[n.id]?.isStandbyHead !== true) {
            return n;
          }
          nextHeadCadMetaById[n.id] = {
            ...nextHeadCadMetaById[n.id],
            isStandbyHead: false,
          };
          return {
            ...n,
            kind: "SPRINKLER" as const,
            kFactor: n.kFactor ?? state.projectInput.kFactor,
          };
        });
        saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: state.displayUnitSystem,
          municipalDraft: state.municipalDraft,
          zoneCadMetaById: state.zoneCadMetaById,
          headCadMetaById: nextHeadCadMetaById,
        });
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: nextNodes,
            },
          },
          extra: {
            headCadMetaById: nextHeadCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
    },

    generateAutoLayoutAllZones: () => {
      let summary = { headCount: 0, edgeCount: 0 };
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const boundaries = state.projectInput.network.boundaries ?? [];
        if (boundaries.length === 0) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const generated = generateNfpa13AutoLayout({
          projectInput: state.projectInput,
          zoneCadMetaById: state.zoneCadMetaById,
          mode: "ALL_ZONES",
        });
        summary = {
          headCount: generated.headCount,
          edgeCount: generated.edgeCount,
        };

        const nextNodeMap = new Map(generated.nodes.map((n) => [n.id, n]));
        const nextEdgeIds = new Set(generated.edges.map((e) => e.id));
        const nextHeadCadMetaById: Record<string, HeadCadMeta> = {};
        for (const [nodeId, meta] of Object.entries(state.headCadMetaById)) {
          const survivingNode = nextNodeMap.get(nodeId);
          if (!survivingNode) {
            continue;
          }
          if (meta.isStandbyHead) {
            const { isStandbyHead: _staleStandby, ...rest } = meta;
            if (Object.keys(rest).length > 0) {
              nextHeadCadMetaById[nodeId] = rest;
            }
            continue;
          }
          nextHeadCadMetaById[nodeId] = meta;
        }

        const nextSelectedNodeId =
          state.selectedCanvasNodeId && nextNodeMap.has(state.selectedCanvasNodeId)
            ? state.selectedCanvasNodeId
            : null;
        const nextSelectedEdgeId =
          state.selectedCanvasEdgeId && nextEdgeIds.has(state.selectedCanvasEdgeId)
            ? state.selectedCanvasEdgeId
            : null;

        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: generated.nodes,
              edges: generated.edges,
            },
          },
          extra: {
            headCadMetaById: nextHeadCadMetaById,
            selectedCanvasNodeId: nextSelectedNodeId,
            selectedCanvasEdgeId: nextSelectedEdgeId,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return summary;
    },

    generateAutoLayoutForZone: (boundaryId) => {
      let summary = { headCount: 0, edgeCount: 0 };
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const boundaries = state.projectInput.network.boundaries ?? [];
        if (boundaries.length === 0 || !boundaries.some((b) => b.id === boundaryId)) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const generated = generateNfpa13AutoLayout({
          projectInput: state.projectInput,
          zoneCadMetaById: state.zoneCadMetaById,
          mode: "SINGLE_ZONE",
          targetBoundaryId: boundaryId,
        });
        summary = {
          headCount: generated.headCount,
          edgeCount: generated.edgeCount,
        };

        const nextNodeMap = new Map(generated.nodes.map((n) => [n.id, n]));
        const nextEdgeIds = new Set(generated.edges.map((e) => e.id));
        const nextHeadCadMetaById: Record<string, HeadCadMeta> = {};
        for (const [nodeId, meta] of Object.entries(state.headCadMetaById)) {
          const survivingNode = nextNodeMap.get(nodeId);
          if (!survivingNode) {
            continue;
          }
          if (meta.isStandbyHead && survivingNode.kind !== "JUNCTION") {
            const { isStandbyHead: _staleStandby, ...rest } = meta;
            if (Object.keys(rest).length > 0) {
              nextHeadCadMetaById[nodeId] = rest;
            }
            continue;
          }
          nextHeadCadMetaById[nodeId] = meta;
        }

        const nextSelectedNodeId =
          state.selectedCanvasNodeId && nextNodeMap.has(state.selectedCanvasNodeId)
            ? state.selectedCanvasNodeId
            : null;
        const nextSelectedEdgeId =
          state.selectedCanvasEdgeId && nextEdgeIds.has(state.selectedCanvasEdgeId)
            ? state.selectedCanvasEdgeId
            : null;

        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: generated.nodes,
              edges: generated.edges,
            },
          },
          extra: {
            headCadMetaById: nextHeadCadMetaById,
            selectedCanvasNodeId: nextSelectedNodeId,
            selectedCanvasEdgeId: nextSelectedEdgeId,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return summary;
    },

    addCanvasNode: (nodeInput) => {
      let createdId: string | null = null;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const existingIds = new Set(state.projectInput.network.nodes.map((n) => n.id));
        const prefix =
          nodeInput.kind === "SPRINKLER"
            ? "H_C"
            : nodeInput.kind === "STANDPIPE_OUTLET"
              ? "SP_LV"
              : nodeInput.kind === "PUMP_ROOM"
                ? "PUMP_RM"
                : nodeInput.kind === "CISTERN"
                  ? "CISTERN"
                  : "J_C";
        let idx = 1;
        let nextId = nodeInput.id && !existingIds.has(nodeInput.id) ? nodeInput.id : `${prefix}_${idx}`;
        while (existingIds.has(nextId)) {
          idx++;
          nextId = `${prefix}_${idx}`;
        }
        createdId = nextId;
        const undoSnapshot = captureGraphSnapshot(state);
        const newNode: GraphNode = {
          ...nodeInput,
          id: nextId,
        };
        const nextNodes = [...state.projectInput.network.nodes, newNode];
        const nextStandpipe =
          newNode.kind === "STANDPIPE_OUTLET"
            ? syncStandpipeFromNodes(state.projectInput.standpipe, nextNodes)
            : state.projectInput.standpipe;
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            ...(newNode.kind === "STANDPIPE_OUTLET" ? { standpipe: nextStandpipe } : {}),
            network: {
              ...state.projectInput.network,
              nodes: nextNodes,
            },
          },
          extra: {
            selectedCanvasNodeId: nextId,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return createdId;
    },

    moveCanvasNode: (nodeId, xFt, yFt, zFt, deferSolve = false) => {
      const buildMovedProjectInput = (state: AFSSStoreState): ProjectInput => {
        if (state.projectInput.network.kind !== "graph") {
          return state.projectInput;
        }
        const nextNodes = state.projectInput.network.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                xFt: Number.isFinite(xFt) ? xFt : node.xFt,
                yFt: Number.isFinite(yFt) ? yFt : node.yFt,
                zFt: zFt !== undefined && Number.isFinite(zFt) ? zFt : node.zFt,
              }
            : node,
        );
        const nodeMap = new Map(nextNodes.map((n) => [n.id, n]));
        const nextEdges = state.projectInput.network.edges.map((edge) => {
          if (edge.fromNodeId !== nodeId && edge.toNodeId !== nodeId) {
            return edge;
          }
          if (edge.use3DGeometryLength === false) {
            return edge;
          }
          const from = nodeMap.get(edge.fromNodeId);
          const to = nodeMap.get(edge.toNodeId);
          if (!from || !to) return edge;
          const len3d = Math.max(0.1, compute3DSegmentLengthFt(from, to));
          return { ...edge, lengthFt: len3d };
        });

        return {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          network: {
            ...state.projectInput.network,
            nodes: nextNodes,
            edges: nextEdges,
          },
        };
      };

      if (deferSolve) {
        if (get().projectInput.network.kind !== "graph") {
          return;
        }
        latestSolveRequestId++;
        set((state) => ({
          projectInput: buildMovedProjectInput(state),
        }));
        hasDeferredCanvasSolve = true;
        if (deferredSolveTimer !== null) {
          clearTimeout(deferredSolveTimer);
        }
        deferredSolveTimer = setTimeout(() => {
          flushDeferredCanvasSolve();
        }, DRAG_DEFER_IDLE_MS);
        return;
      }

      applyInputUpdate((state) => ({
        projectInput: buildMovedProjectInput(state),
      }));
    },

    flushDeferredCanvasSolve,

    updateCanvasNode: (nodeId, patch) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const nextNodes = state.projectInput.network.nodes.map((node) =>
          node.id === nodeId
            ? {
                ...node,
                ...patch,
                id: node.id,
              }
            : node,
        );
        const nodeMap = new Map(nextNodes.map((n) => [n.id, n]));
        const nextEdges = state.projectInput.network.edges.map((edge) => {
          if (edge.fromNodeId !== nodeId && edge.toNodeId !== nodeId) {
            return edge;
          }
          if (edge.use3DGeometryLength === false) {
            return edge;
          }
          const from = nodeMap.get(edge.fromNodeId);
          const to = nodeMap.get(edge.toNodeId);
          if (!from || !to) return edge;
          const len3d = Math.max(0.1, compute3DSegmentLengthFt(from, to));
          return { ...edge, lengthFt: len3d };
        });

        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: nextNodes,
              edges: nextEdges,
            },
          },
        };
      }),

    deleteCanvasNode: (nodeId) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const deletedNode = state.projectInput.network.nodes.find((n) => n.id === nodeId);
        const remainingNodes = state.projectInput.network.nodes.filter((n) => n.id !== nodeId);
        const remainingEdges = state.projectInput.network.edges.filter(
          (e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId,
        );
        if (remainingNodes.length < 2 || remainingEdges.length < 1) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const { [nodeId]: _removedHeadMeta, ...nextHeadCadMetaById } = state.headCadMetaById;
        const nextStandpipe =
          deletedNode?.kind === "STANDPIPE_OUTLET"
            ? syncStandpipeFromNodes(state.projectInput.standpipe, remainingNodes)
            : state.projectInput.standpipe;
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            ...(deletedNode?.kind === "STANDPIPE_OUTLET" ? { standpipe: nextStandpipe } : {}),
            network: {
              ...state.projectInput.network,
              nodes: remainingNodes,
              edges: remainingEdges,
            },
          },
          extra: {
            selectedCanvasNodeId: state.selectedCanvasNodeId === nodeId ? null : state.selectedCanvasNodeId,
            headCadMetaById: nextHeadCadMetaById,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      }),

    addCanvasEdge: (fromNodeId, toNodeId, partial) => {
      let createdEdgeId: string | null = null;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph" || fromNodeId === toNodeId) {
          return { projectInput: state.projectInput };
        }
        const from = state.projectInput.network.nodes.find((n) => n.id === fromNodeId);
        const to = state.projectInput.network.nodes.find((n) => n.id === toNodeId);
        if (!from || !to) {
          return { projectInput: state.projectInput };
        }
        const edges = state.projectInput.network.edges;
        let effectiveFromId = fromNodeId;
        let effectiveToId = toNodeId;
        if ((state.projectInput.layout ?? "tree") === "tree") {
          const outDeg = new Map<string, number>();
          const inDeg = new Map<string, number>();
          for (const e of edges) {
            outDeg.set(e.fromNodeId, (outDeg.get(e.fromNodeId) ?? 0) + 1);
            inDeg.set(e.toNodeId, (inDeg.get(e.toNodeId) ?? 0) + 1);
          }
          if (
            (outDeg.get(fromNodeId) ?? 0) >= 1 &&
            (outDeg.get(toNodeId) ?? 0) === 0 &&
            (inDeg.get(toNodeId) ?? 0) === 0
          ) {
            effectiveFromId = toNodeId;
            effectiveToId = fromNodeId;
          }
        }
        const effFromNode = effectiveFromId === fromNodeId ? from : to;
        const effToNode = effectiveToId === toNodeId ? to : from;
        const existingIds = new Set(edges.map((e) => e.id));
        let idx = 1;
        let nextId = partial?.id && !existingIds.has(partial.id) ? partial.id : `E_C_${idx}`;
        while (existingIds.has(nextId)) {
          idx++;
          nextId = `E_C_${idx}`;
        }
        createdEdgeId = nextId;
        const undoSnapshot = captureGraphSnapshot(state);
        const len3d = Math.max(0.1, compute3DSegmentLengthFt(effFromNode, effToNode));
        const haz = state.projectInput.hazardClass;
        const inferredGroup: GraphEdge["group"] =
          effFromNode.kind === "RISER_BASE" ||
          effToNode.kind === "RISER_BASE" ||
          effFromNode.kind === "SUPPLY" ||
          effToNode.kind === "SUPPLY" ||
          Math.abs(effFromNode.zFt - effToNode.zFt) >= 3
            ? "RISER"
            : effFromNode.kind === "RISER_TOP" ||
                effToNode.kind === "RISER_TOP" ||
                effFromNode.kind === "PUMP_ROOM" ||
                effToNode.kind === "PUMP_ROOM" ||
                effFromNode.kind === "CISTERN" ||
                effToNode.kind === "CISTERN"
              ? "FEED_MAIN"
              : effFromNode.kind === "JUNCTION" && effToNode.kind === "JUNCTION" && len3d >= 20
                ? "CROSS_MAIN"
                : "BRANCH";
        const effectiveGroup = partial?.group ?? inferredGroup;
        const inferredNominal: NominalPipeSize =
          effectiveGroup === "RISER" || effectiveGroup === "FEED_MAIN"
            ? haz === "EH1" || haz === "EH2"
              ? "6"
              : "4"
            : effectiveGroup === "CROSS_MAIN"
              ? "3"
              : "1-1/2";
        const newEdge: GraphEdge = {
          id: nextId,
          group: effectiveGroup,
          fromNodeId: effectiveFromId,
          toNodeId: effectiveToId,
          lengthFt: len3d,
          nominalIn: partial?.nominalIn ?? inferredNominal,
          materialId: partial?.materialId ?? state.projectInput.pipeMaterialId,
          isSizeLocked: partial?.isSizeLocked ?? false,
          autoDetectFittings: partial?.autoDetectFittings ?? true,
          use3DGeometryLength: partial?.use3DGeometryLength ?? true,
          fittings: partial?.fittings ?? [],
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              edges: [...state.projectInput.network.edges, newEdge],
            },
          },
          extra: {
            selectedCanvasEdgeId: nextId,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      return createdEdgeId;
    },

    deleteCanvasEdge: (edgeId) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        if (state.projectInput.network.edges.length <= 1) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              edges: state.projectInput.network.edges.filter((e) => e.id !== edgeId),
            },
          },
          extra: {
            selectedCanvasEdgeId: state.selectedCanvasEdgeId === edgeId ? null : state.selectedCanvasEdgeId,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      }),

    updateCanvasBoundary: (boundaryId, patch) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const currentBoundaries = state.projectInput.network.boundaries ?? [];
        const target = currentBoundaries.find((b) => b.id === boundaryId);
        if (!target) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const xs = target.verticesFt.map((v) => v.xFt);
        const ys = target.verticesFt.map((v) => v.yFt);
        const curMinX = Math.min(...xs);
        const curMaxX = Math.max(...xs);
        const curMinY = Math.min(...ys);
        const curMaxY = Math.max(...ys);

        const nextMinX = patch.originXFt ?? curMinX;
        const nextMinY = patch.originYFt ?? curMinY;
        const nextWidth = Math.max(1, patch.widthFt ?? Math.max(1, curMaxX - curMinX));
        const nextHeight = Math.max(1, patch.heightFt ?? Math.max(1, curMaxY - curMinY));
        const nextCeiling =
          patch.ceilingHeightFt !== undefined && patch.ceilingHeightFt > 0
            ? patch.ceilingHeightFt
            : target.ceilingHeightFt;

        const nextBoundaries = currentBoundaries.map((b) =>
          b.id === boundaryId
            ? {
                ...b,
                label: patch.label ?? b.label,
                ceilingHeightFt: nextCeiling,
                verticesFt: [
                  { xFt: nextMinX, yFt: nextMinY },
                  { xFt: nextMinX + nextWidth, yFt: nextMinY },
                  { xFt: nextMinX + nextWidth, yFt: nextMinY + nextHeight },
                  { xFt: nextMinX, yFt: nextMinY + nextHeight },
                ],
              }
            : b,
        );

        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: nextBoundaries,
            },
          },
          ...(undoSnapshot
            ? {
                extra: {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                },
              }
            : {}),
        };
      }),

    addDefaultCanvasBoundary: () =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const existing = state.projectInput.network.boundaries ?? [];
        if (existing.length > 0) {
          return { projectInput: state.projectInput };
        }
        const nodes = state.projectInput.network.nodes;
        const sprinklerNodes = nodes.filter((n) => n.kind === "SPRINKLER");
        const boxNodes = sprinklerNodes.length > 0 ? sprinklerNodes : nodes;
        const minX = boxNodes.length > 0 ? Math.min(...boxNodes.map((n) => n.xFt)) : 0;
        const maxX = boxNodes.length > 0 ? Math.max(...boxNodes.map((n) => n.xFt)) : 30;
        const minY = boxNodes.length > 0 ? Math.min(...boxNodes.map((n) => n.yFt)) : 0;
        const maxY = boxNodes.length > 0 ? Math.max(...boxNodes.map((n) => n.yFt)) : 20;
        const maxZ = boxNodes.length > 0 ? Math.max(...boxNodes.map((n) => n.zFt)) : 12;
        const nextBoundary: RoomPolygon = {
          id: "ROOM_1",
          label: "Protected Zone 1",
          verticesFt: [
            { xFt: minX - 6, yFt: minY - 5 },
            { xFt: maxX + 6, yFt: minY - 5 },
            { xFt: maxX + 6, yFt: maxY + 5 },
            { xFt: minX - 6, yFt: maxY + 5 },
          ],
          ceilingHeightFt:
            state.projectInput.ceilingHeightFt ?? Math.min(30, Math.max(10, maxZ > 30 ? 12 : maxZ)),
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              boundaries: [nextBoundary],
            },
          },
        };
      }),

    setMaxAmbientCeilingTempF: (tempF) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          maxAmbientCeilingTempF:
            typeof tempF === "number" && Number.isFinite(tempF)
              ? Math.max(32, Math.min(400, tempF))
              : undefined,
        },
      })),

    setCeilingConstruction: (ceilingConstruction) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          ceilingConstruction,
        },
      })),

    // Tier 4 Gridded Matrix, Storage, Multi-Pump/PRV, Permit Gate & Project Library Actions (GM-43..GM-48)
    setTier4DrawerOpen: (isTier4DrawerOpen) => set({ isTier4DrawerOpen }),
    toggleTier4Drawer: () => set((s) => ({ isTier4DrawerOpen: !s.isTier4DrawerOpen })),
    setActiveTier4Tab: (activeTier4Tab) => set({ activeTier4Tab }),
    setLayout: (layout) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          layout,
        },
      })),
    setCostOptimizeGrid: (costOptimizeGrid) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          costOptimizeGrid,
        },
      })),
    setStorageConfig: (patch) =>
      applyInputUpdate((state) => {
        if (!patch) {
          return {
            projectInput: {
              ...state.projectInput,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              storageConfig: undefined,
            },
          };
        }
        const prev = state.projectInput.storageConfig ?? {
          enabled: true,
          protectionMode: "CMDA",
          commodityClass: "CLASS_III",
          arrangement: "SINGLE_DOUBLE_ROW_RACK",
          storageHeightFt: 20,
          ceilingHeightFt: 25,
        };
        const merged: StorageProtectionConfig = {
          ...prev,
          ...patch,
        };
        const nextHazard: HazardClass = merged.enabled
          ? "STORAGE_OVER_12FT"
          : state.projectInput.hazardClass === "STORAGE_OVER_12FT"
            ? "OH2"
            : state.projectInput.hazardClass;
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            hazardClass: nextHazard,
            storageConfig: merged,
          },
        };
      }),
    setMultiPumpConfig: (patch) =>
      applyInputUpdate((state) => {
        if (!patch) {
          return {
            projectInput: {
              ...state.projectInput,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              multiPumpConfig: undefined,
            },
          };
        }
        const prev: MultiPumpConfig = state.projectInput.multiPumpConfig ?? {
          enabled: true,
          dutyPumpCount: 2,
          includeStandbyPump: true,
          driverType: "ELECTRIC",
          voltageVolts: 460,
          pumpEfficiency: 0.78,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            multiPumpConfig: { ...prev, ...patch },
          },
        };
      }),
    setHighRisePrvConfig: (patch) =>
      applyInputUpdate((state) => {
        if (!patch) {
          return {
            projectInput: {
              ...state.projectInput,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              highRisePrvConfig: undefined,
            },
          };
        }
        const prev: HighRisePrvConfig = state.projectInput.highRisePrvConfig ?? {
          enabled: true,
          maxZoneWorkingPressurePsi: 175,
          zoneHeightFt: 150,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            highRisePrvConfig: { ...prev, ...patch },
          },
        };
      }),
    setPermitSubmittal: (patch) =>
      applyInputUpdate((state) => {
        if (!patch) {
          return {
            projectInput: {
              ...state.projectInput,
              schemaVersion: CURRENT_SCHEMA_VERSION,
              permitSubmittal: undefined,
            },
          };
        }
        const prev: PermitSubmittalConfig = state.projectInput.permitSubmittal ?? {
          ra9514ClausesVerifiedByPme: false,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            permitSubmittal: { ...prev, ...patch },
          },
        };
      }),
    seedGriddedNetwork: () =>
      applyInputUpdate((state) => {
        const kFac = state.projectInput.kFactor;
        const mat = state.projectInput.pipeMaterialId;
        const nodes: GraphNode[] = [
          { id: "M_A1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "H_1_1", kind: "SPRINKLER", xFt: 12, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "H_1_2", kind: "SPRINKLER", xFt: 24, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "M_B1", kind: "SPRINKLER", xFt: 36, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "M_A2", kind: "SPRINKLER", xFt: 0, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "H_2_1", kind: "SPRINKLER", xFt: 12, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "H_2_2", kind: "SPRINKLER", xFt: 24, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "M_B2", kind: "SPRINKLER", xFt: 36, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "R_TOP", kind: "RISER_TOP", xFt: -20, yFt: 0, zFt: 15 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: -20, yFt: 0, zFt: 0 },
        ];
        const mkEdge = (
          id: string,
          group: GraphEdge["group"],
          fromNodeId: string,
          toNodeId: string,
          lengthFt: number,
          nominalIn: NominalPipeSize,
        ): GraphEdge => ({
          id,
          group,
          fromNodeId,
          toNodeId,
          lengthFt,
          nominalIn,
          materialId: mat,
          isSizeLocked: false,
          autoDetectFittings: true,
          use3DGeometryLength: true,
          fittings: [],
        });
        const edges: GraphEdge[] = [
          mkEdge("E_B1_1", "BRANCH", "M_A1", "H_1_1", 12, "1-1/2"),
          mkEdge("E_B1_2", "BRANCH", "H_1_1", "H_1_2", 12, "1-1/2"),
          mkEdge("E_B1_3", "BRANCH", "H_1_2", "M_B1", 12, "1-1/2"),
          mkEdge("E_B2_1", "BRANCH", "M_A2", "H_2_1", 12, "1-1/2"),
          mkEdge("E_B2_2", "BRANCH", "H_2_1", "H_2_2", 12, "1-1/2"),
          mkEdge("E_B2_3", "BRANCH", "H_2_2", "M_B2", 12, "1-1/2"),
          mkEdge("E_CMA_1", "CROSS_MAIN", "M_A1", "M_A2", 12, "3"),
          mkEdge("E_CMB_1", "CROSS_MAIN", "M_B1", "M_B2", 12, "2-1/2"),
          mkEdge("E_FM_1", "FEED_MAIN", "R_TOP", "M_A1", 20, "4"),
          mkEdge("E_LOOP_TIE", "CROSS_MAIN", "R_TOP", "M_A2", 23.3238, "3"),
          mkEdge("E_RISER_1", "RISER", "R_TOP", "R_BASE", 15, "4"),
        ];
        const boundaries: RoomPolygon[] = [
          {
            id: "ROOM_GRID",
            label: "Gridded Warehouse Bay",
            ceilingHeightFt: 15,
            verticesFt: [
              { xFt: -5, yFt: -5 },
              { xFt: 41, yFt: -5 },
              { xFt: 41, yFt: 17 },
              { xFt: -5, yFt: 17 },
            ],
          },
        ];
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            layout: "gridded",
            network: { kind: "graph", nodes, edges, boundaries },
          },
        };
      }),
    applyPermitReadyPreset: () => {
      applyInputUpdate((state) => {
        const kFac = state.projectInput.kFactor;
        const mat: PipeMaterialId = "BLACK_STEEL_SCH40";
        const nodes: GraphNode[] = [
          { id: "M_A1", kind: "SPRINKLER", xFt: 0, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "H_1_1", kind: "SPRINKLER", xFt: 12, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "H_1_2", kind: "SPRINKLER", xFt: 24, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "M_B1", kind: "SPRINKLER", xFt: 36, yFt: 0, zFt: 15, kFactor: kFac },
          { id: "M_A2", kind: "SPRINKLER", xFt: 0, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "H_2_1", kind: "SPRINKLER", xFt: 12, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "H_2_2", kind: "SPRINKLER", xFt: 24, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "M_B2", kind: "SPRINKLER", xFt: 36, yFt: 12, zFt: 15, kFactor: kFac },
          { id: "R_TOP", kind: "RISER_TOP", xFt: -20, yFt: 0, zFt: 15 },
          { id: "R_BASE", kind: "RISER_BASE", xFt: -20, yFt: 0, zFt: 0 },
        ];
        const mkEdge = (
          id: string,
          group: GraphEdge["group"],
          fromNodeId: string,
          toNodeId: string,
          lengthFt: number,
          nominalIn: NominalPipeSize,
        ): GraphEdge => ({
          id,
          group,
          fromNodeId,
          toNodeId,
          lengthFt,
          nominalIn,
          materialId: mat,
          isSizeLocked: false,
          autoDetectFittings: true,
          use3DGeometryLength: true,
          fittings: [],
        });
        const edges: GraphEdge[] = [
          mkEdge("E_B1_1", "BRANCH", "M_A1", "H_1_1", 12, "1-1/2"),
          mkEdge("E_B1_2", "BRANCH", "H_1_1", "H_1_2", 12, "1-1/2"),
          mkEdge("E_B1_3", "BRANCH", "H_1_2", "M_B1", 12, "1-1/2"),
          mkEdge("E_B2_1", "BRANCH", "M_A2", "H_2_1", 12, "1-1/2"),
          mkEdge("E_B2_2", "BRANCH", "H_2_1", "H_2_2", 12, "1-1/2"),
          mkEdge("E_B2_3", "BRANCH", "H_2_2", "M_B2", 12, "1-1/2"),
          mkEdge("E_CMA_1", "CROSS_MAIN", "M_A1", "M_A2", 12, "3"),
          mkEdge("E_CMB_1", "CROSS_MAIN", "M_B1", "M_B2", 12, "2-1/2"),
          mkEdge("E_FM_1", "FEED_MAIN", "R_TOP", "M_A1", 20, "4"),
          mkEdge("E_LOOP_TIE", "CROSS_MAIN", "R_TOP", "M_A2", 23.3238, "3"),
          mkEdge("E_RISER_1", "RISER", "R_TOP", "R_BASE", 15, "4"),
        ];
        const boundaries: RoomPolygon[] = [
          {
            id: "ROOM_GRID",
            label: "Gridded Warehouse Bay",
            ceilingHeightFt: 15,
            verticesFt: [
              { xFt: -5, yFt: -5 },
              { xFt: 41, yFt: -5 },
              { xFt: 41, yFt: 17 },
              { xFt: -5, yFt: 17 },
            ],
          },
        ];
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            hazardClass: "OH1",
            systemType: "wet",
            isQuickResponse: false,
            isSlopedCeilingOver2In12: false,
            sprinklerCurveMode: "STANDARD_SPRAY",
            storageConfig: undefined,
            fluid: undefined,
            hasUnsprinkleredCombustibleConcealedSpace: false,
            pipeMaterialId: "BLACK_STEEL_SCH40",
            ceilingHeightFt: 12,
            layout: "gridded",
            frictionModel: "hazen-williams",
            network: { kind: "graph", nodes, edges, boundaries },
            riserValveIds:
              state.projectInput.riserValveIds && state.projectInput.riserValveIds.length > 0
                ? state.projectInput.riserValveIds
                : ["WET_ALARM_CHECK", "OSY_GATE_CV"],
            supply: {
              mode: "PUMP_AND_TANK",
              minSuctionPressurePsi: 0,
              allowableLeakageGalPer10Min: 10,
            },
          },
        };
      });
    },
    undoCanvasGraphChange: () => {
      const current = get();
      const stack = current.graphUndoStack;
      if (stack.length === 0) {
        return false;
      }
      const snapshot = stack[stack.length - 1];
      const redoSnapshot = captureGraphSnapshot(current);
      applyInputUpdate((state) => {
        const boundaries = snapshot.boundaries ?? [];
        const nextActiveBoundaryId =
          boundaries.length > 0
            ? boundaries.some((b) => b.id === state.activeBoundaryId)
              ? state.activeBoundaryId
              : boundaries[0].id
            : state.activeBoundaryId;
        const nextSubmittalPackage = restoreSnapshotSubmittalPackage(
          state.projectInput.submittalPackage,
          snapshot.canvasEquipment,
        );
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            standpipe: snapshot.standpipe !== undefined ? structuredClone(snapshot.standpipe) : undefined,
            ...(nextSubmittalPackage !== undefined ? { submittalPackage: nextSubmittalPackage } : {}),
            network: {
              kind: "graph",
              nodes: structuredClone(snapshot.nodes),
              edges: structuredClone(snapshot.edges),
              ...(snapshot.boundaries ? { boundaries: structuredClone(snapshot.boundaries) } : {}),
            },
          },
          extra: {
            activeBoundaryId: nextActiveBoundaryId,
            graphUndoStack: state.graphUndoStack.slice(0, -1),
            graphRedoStack: redoSnapshot
              ? [...state.graphRedoStack.slice(-24), redoSnapshot]
              : state.graphRedoStack,
            ...(snapshot.zoneCadMetaById !== undefined
              ? { zoneCadMetaById: structuredClone(snapshot.zoneCadMetaById) }
              : {}),
            ...(snapshot.headCadMetaById !== undefined
              ? { headCadMetaById: structuredClone(snapshot.headCadMetaById) }
              : {}),
          },
        };
      });
      return true;
    },
    redoCanvasGraphChange: () => {
      const current = get();
      const redoStack = current.graphRedoStack;
      if (redoStack.length === 0) {
        return false;
      }
      const snapshot = redoStack[redoStack.length - 1];
      const undoSnapshot = captureGraphSnapshot(current);
      applyInputUpdate((state) => {
        const boundaries = snapshot.boundaries ?? [];
        const nextActiveBoundaryId =
          boundaries.length > 0
            ? boundaries.some((b) => b.id === state.activeBoundaryId)
              ? state.activeBoundaryId
              : boundaries[0].id
            : state.activeBoundaryId;
        const nextSubmittalPackage = restoreSnapshotSubmittalPackage(
          state.projectInput.submittalPackage,
          snapshot.canvasEquipment,
        );
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            standpipe: snapshot.standpipe !== undefined ? structuredClone(snapshot.standpipe) : undefined,
            ...(nextSubmittalPackage !== undefined ? { submittalPackage: nextSubmittalPackage } : {}),
            network: {
              kind: "graph",
              nodes: structuredClone(snapshot.nodes),
              edges: structuredClone(snapshot.edges),
              ...(snapshot.boundaries ? { boundaries: structuredClone(snapshot.boundaries) } : {}),
            },
          },
          extra: {
            activeBoundaryId: nextActiveBoundaryId,
            graphUndoStack: undoSnapshot
              ? [...state.graphUndoStack.slice(-24), undoSnapshot]
              : state.graphUndoStack,
            graphRedoStack: state.graphRedoStack.slice(0, -1),
            ...(snapshot.zoneCadMetaById !== undefined
              ? { zoneCadMetaById: structuredClone(snapshot.zoneCadMetaById) }
              : {}),
            ...(snapshot.headCadMetaById !== undefined
              ? { headCadMetaById: structuredClone(snapshot.headCadMetaById) }
              : {}),
          },
        };
      });
      return true;
    },
    refreshSavedProjects: async () => {
      const list = await defaultProjectLibrary.listProjects();
      set({ savedProjects: list });
      return list;
    },
    saveCurrentToLibrary: async (title, overwriteId) => {
      flushPendingStorageSave();
      const saved = await defaultProjectLibrary.saveProject(get().projectInput, {
        id: overwriteId,
        title,
      });
      const list = await defaultProjectLibrary.listProjects();
      set({ savedProjects: list, activeSavedProjectId: saved.id });
      return saved;
    },
    loadSavedProject: async (id) => {
      const rec = await defaultProjectLibrary.getProject(id);
      if (!rec) return false;
      loadProjectInput(rec.payload);
      set({ activeSavedProjectId: rec.id });
      return true;
    },
    openSavedProjectInMatchingMode: async (id) => {
      const rec =
        get().savedProjects.find((item) => item.id === id) ?? (await defaultProjectLibrary.getProject(id));
      if (!rec) {
        return false;
      }

      const current = get();
      if (current.appMode === "QUICK_COMPUTE" || current.appMode === "FLOOR_PLAN") {
        persistModeDraftForState(current);
      }

      const validated = ProjectInputSchema.parse(rec.payload);
      const targetMode = inferSavedProjectMode(validated);

      if (targetMode === "FLOOR_PLAN") {
        const synced = syncFloorPlanGoverningHazard(validated, null);
        const nextInput = synced.nextInput;
        const nextActiveFloorId = nextInput.floors?.[0]?.id ?? "floor-1f";
        const nextBoundaryId =
          nextInput.network.kind === "graph" ? (nextInput.network.boundaries?.[0]?.id ?? "ROOM_1") : "ROOM_1";
        applyInputUpdate(
          () => ({
            projectInput: nextInput,
            municipalDraft: extractMunicipalDraft(nextInput),
            extra: {
              appMode: "FLOOR_PLAN",
              activeSavedProjectId: rec.id,
              activeFloorId: nextActiveFloorId,
              pinnedGoverningZoneKey: synced.nextPinnedKey,
              hasManualSprinklerEdits: false,
              lastIdealizedExtent: extractIdealizedExtent(nextInput),
              graphUndoStack: [],
              graphRedoStack: [],
              activeCadModal: "NONE",
              activeBoundaryId: nextBoundaryId,
              zoneCadMetaById: {},
              headCadMetaById: {},
              modalRevertSnapshot: null,
              selectedCanvasNodeId: null,
              selectedCanvasEdgeId: null,
              canvasUnderlay: null,
            },
          }),
          { flushStorageSync: true },
        );
        flushPendingStorageSave();
        return true;
      }

      applyInputUpdate(
        () => ({
          projectInput: validated,
          municipalDraft: extractMunicipalDraft(validated),
          extra: {
            appMode: "QUICK_COMPUTE",
            activeSavedProjectId: rec.id,
            pinnedGoverningZoneKey: null,
            hasManualSprinklerEdits: false,
            lastIdealizedExtent: extractIdealizedExtent(validated),
            graphUndoStack: [],
            graphRedoStack: [],
            activeCadModal: "NONE",
            activeBoundaryId: "ROOM_1",
            zoneCadMetaById: {},
            headCadMetaById: {},
            modalRevertSnapshot: null,
            selectedCanvasNodeId: null,
            selectedCanvasEdgeId: null,
            canvasUnderlay: null,
            workspaceMode: "FORM_AND_VERDICT",
          },
        }),
        { flushStorageSync: true },
      );
      flushPendingStorageSave();
      return true;
    },
    renameSavedProject: async (id, newTitle) => {
      const updated = await defaultProjectLibrary.renameProject(id, newTitle);
      const list = await defaultProjectLibrary.listProjects();
      set({ savedProjects: list });
      return updated;
    },
    duplicateSavedProject: async (id) => {
      const copy = await defaultProjectLibrary.duplicateProject(id);
      const list = await defaultProjectLibrary.listProjects();
      set({ savedProjects: list });
      return copy;
    },
    deleteSavedProject: async (id) => {
      const ok = await defaultProjectLibrary.deleteProject(id);
      const list = await defaultProjectLibrary.listProjects();
      set((s) => ({
        savedProjects: list,
        activeSavedProjectId: s.activeSavedProjectId === id ? null : s.activeSavedProjectId,
      }));
      return ok;
    },

    // Compatibility aliases
    setSupplyMode: setWaterSupplyMode,
    setMunicipalField: (field, value) => setMunicipalTestData({ [field]: value }),
    setSpacingAlongBranchFt: (sFt) => {
      const net = get().projectInput.network;
      const curL = net.kind === "idealized-tree" ? net.spacingBetweenBranchesFt : undefined;
      setSpacingFt(sFt, curL);
    },
    setSpacingBetweenBranchesFt: (lFt) => {
      const net = get().projectInput.network;
      const curS = net.kind === "idealized-tree" ? net.spacingAlongBranchFt : undefined;
      setSpacingFt(curS, lFt);
    },
    setBaseDesignAreaOverride: setBaseAreaOverride,
    setInsideHoseAllowanceGpm: setInsideHoseGpm,
    setDurationMinutesOverride: setDurationOverride,
    setSafetyMarginMode: (mode) =>
      setHeuristic({
        safetyMarginMode: mode,
        customSafetyMarginPsi:
          mode === "AUTO_MAX_10PSI_10PCT" ? 10.0 : get().projectInput.heuristics.customSafetyMarginPsi,
      }),
    setCustomSafetyMarginPsi: (psi) => setHeuristic("customSafetyMarginPsi", Math.max(0, Math.min(100, psi))),
    setFittingMultiplier: (m) => setHeuristic("fittingMultiplier", Math.max(1.0, Math.min(2.0, m))),
    setRiserValveLossPsi: (psi) => setHeuristic("riserValveLossPsi", Math.max(0, Math.min(50, psi))),
    setListedNitrogenGenerator98Pct: setNitrogenGenerator,
    setVelocityCautionFtPerSec: (fps) => {
      if (fps > 0) setHeuristic("velocityCautionFtPerSec", fps);
    },
    setVelocityCriticalFtPerSec: (fps) => {
      if (fps > 0) setHeuristic("velocityCriticalFtPerSec", fps);
    },
    toggleL2Drawer: () => set((s) => ({ isL2DrawerOpen: !s.isL2DrawerOpen })),
    resetToIdealizedTree: () => get().resetNetworkToIdealizedTree(),
    addEdgeFitting: (edgeId, fittingType, countDelta) =>
      get().addGraphEdgeFitting(edgeId, fittingType, countDelta),
    clearEdgeFittings: (edgeId) => get().clearGraphEdgeFittings(edgeId),
    selectFluidPreset: (presetId, customPatch) => get().setFluidPreset(presetId, customPatch),
    setFluidConfig: (patch) => get().setFluidCustom(patch),
    addMunicipalFlowTest: (test) => {
      const supply = get().projectInput.supply;
      const baseStatic =
        supply.mode === "MUNICIPAL" && isPositiveFinite(supply.staticPressurePsi)
          ? supply.staticPressurePsi
          : 75;
      const baseResidual =
        supply.mode === "MUNICIPAL" && isPositiveFinite(supply.residualPressurePsi)
          ? supply.residualPressurePsi
          : Math.max(20, baseStatic - 15);
      const baseFlow =
        supply.mode === "MUNICIPAL" && isPositiveFinite(supply.testFlowGpm) ? supply.testFlowGpm : 1000;
      get().addAdditionalFlowTest({
        staticPressurePsi: test?.staticPressurePsi ?? baseStatic,
        residualPressurePsi: test?.residualPressurePsi ?? baseResidual,
        testFlowGpm: test?.testFlowGpm ?? baseFlow,
      });
    },
    updateMunicipalFlowTest: (index, patch) => {
      const supply = get().projectInput.supply;
      if (supply.mode !== "MUNICIPAL") {
        return;
      }
      const existing = supply.additionalFlowTests ?? [];
      if (index < 0 || index >= existing.length) {
        return;
      }
      const nextTests = existing.map((t, i) => (i === index ? { ...t, ...patch } : t));
      get().setAdditionalFlowTests(nextTests);
    },
    removeMunicipalFlowTest: (index) => get().removeAdditionalFlowTest(index),
    applyRirrOccupancy: (code, recommendedHazardClass) =>
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          hazardClass: recommendedHazardClass,
          projectMeta: {
            ...state.projectInput.projectMeta,
            rirrOccupancyCode: code,
          },
        },
        extra: { isRirrModalOpen: false },
      })),
    importProjectInput: (raw) => {
      try {
        const migrated = parseAndMigrateProjectInput(raw);
        loadProjectInput(migrated);
        flushPendingStorageSave();
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Invalid project JSON payload",
        };
      }
    },
    resetToDefaults: resetAllToDefaults,

    // Tier 5 Multi-Floor Auto-Layout & Manual Edit Tracking
    applyMultiFloorAutoLayout: (targetFloorId) => {
      let placedHeads = 0;
      let didUpdate = false;
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
        }
        const boundaries = state.projectInput.network.boundaries ?? [];
        if (boundaries.length === 0) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const generated = generateMultiFloorAutoLayout({
          projectInput: state.projectInput,
          zoneCadMetaById: state.zoneCadMetaById,
          targetFloorId,
        });
        placedHeads = generated.headCount;
        didUpdate = true;

        const nextNodeMap = new Map(generated.nodes.map((n) => [n.id, n]));
        const nextEdgeIds = new Set(generated.edges.map((e) => e.id));
        const nextHeadCadMetaById: Record<string, HeadCadMeta> = {};
        for (const [nodeId, meta] of Object.entries(state.headCadMetaById)) {
          const survivingNode = nextNodeMap.get(nodeId);
          if (!survivingNode) {
            continue;
          }
          if (meta.isStandbyHead) {
            const { isStandbyHead: _staleStandby, ...rest } = meta;
            if (Object.keys(rest).length > 0) {
              nextHeadCadMetaById[nodeId] = rest;
            }
            continue;
          }
          nextHeadCadMetaById[nodeId] = meta;
        }

        const nextSelectedNodeId =
          state.selectedCanvasNodeId && nextNodeMap.has(state.selectedCanvasNodeId)
            ? state.selectedCanvasNodeId
            : null;
        const nextSelectedEdgeId =
          state.selectedCanvasEdgeId && nextEdgeIds.has(state.selectedCanvasEdgeId)
            ? state.selectedCanvasEdgeId
            : null;

        const existingPkg = state.projectInput.submittalPackage ?? getDefaultSubmittalPackage();
        const baseNextInput: ProjectInput = {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          riserValveIds: generated.riserValveIds,
          standpipe: generated.standpipeConfig,
          submittalPackage: {
            ...existingPkg,
            canvasEquipment: generated.canvasEquipment,
          },
          network: {
            ...state.projectInput.network,
            nodes: generated.nodes,
            edges: generated.edges,
          },
        };
        const synced =
          state.appMode === "FLOOR_PLAN"
            ? syncFloorPlanGoverningHazard(baseNextInput, state.pinnedGoverningZoneKey)
            : { nextInput: baseNextInput, nextPinnedKey: state.pinnedGoverningZoneKey };

        return {
          projectInput: synced.nextInput,
          extra: {
            hasManualSprinklerEdits: false,
            ...(state.appMode === "FLOOR_PLAN" ? { pinnedGoverningZoneKey: synced.nextPinnedKey } : {}),
            headCadMetaById: nextHeadCadMetaById,
            selectedCanvasNodeId: nextSelectedNodeId,
            selectedCanvasEdgeId: nextSelectedEdgeId,
            ...(undoSnapshot
              ? {
                  graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                  graphRedoStack: [],
                }
              : {}),
          },
        };
      });
      if (didUpdate) {
        get().showToast({
          message: `Auto Layout placed ${placedHeads} heads`,
          tone: "success",
        });
      }
    },

    recordManualSprinklerEdit: () => {
      set({ hasManualSprinklerEdits: true });
    },

    addCanvasEquipmentMarker: (marker) => {
      let createdId = "";
      applyInputUpdate((state) => {
        const existingPkg = state.projectInput.submittalPackage ?? getDefaultSubmittalPackage();
        const currentMarkers = existingPkg.canvasEquipment ?? [];
        const existingIds = new Set(currentMarkers.map((m) => m.id));
        let nextId = marker.id && !existingIds.has(marker.id) ? marker.id : `MKR_${marker.kind}_1`;
        if (existingIds.has(nextId) || !marker.id) {
          let seq = 1;
          while (existingIds.has(`MKR_${marker.kind}_${seq}`)) {
            seq++;
          }
          nextId = `MKR_${marker.kind}_${seq}`;
        }
        createdId = nextId;
        const undoSnapshot = captureGraphSnapshot(state);
        const nextMarker: CanvasEquipmentMarker = { ...marker, id: nextId };
        return {
          projectInput: {
            ...state.projectInput,
            submittalPackage: {
              ...existingPkg,
              canvasEquipment: [...currentMarkers, nextMarker],
            },
          },
          extra: undoSnapshot
            ? {
                graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                graphRedoStack: [],
              }
            : undefined,
        };
      });
      return createdId;
    },

    moveCanvasEquipmentMarker: (id, xFt, yFt, deferUndo = false) => {
      applyInputUpdate((state) => {
        const existingPkg = state.projectInput.submittalPackage;
        const currentMarkers = existingPkg?.canvasEquipment;
        if (!existingPkg || !currentMarkers || !currentMarkers.some((m) => m.id === id)) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = !deferUndo ? captureGraphSnapshot(state) : null;
        const nextMarkers = currentMarkers.map((m) =>
          m.id === id
            ? {
                ...m,
                xFt: Number.isFinite(xFt) ? xFt : m.xFt,
                yFt: Number.isFinite(yFt) ? yFt : m.yFt,
              }
            : m,
        );
        return {
          projectInput: {
            ...state.projectInput,
            submittalPackage: {
              ...existingPkg,
              canvasEquipment: nextMarkers,
            },
          },
          extra: undoSnapshot
            ? {
                graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                graphRedoStack: [],
              }
            : undefined,
        };
      });
    },

    updateCanvasEquipmentMarker: (id, patch) => {
      applyInputUpdate((state) => {
        const existingPkg = state.projectInput.submittalPackage;
        const currentMarkers = existingPkg?.canvasEquipment;
        if (!existingPkg || !currentMarkers || !currentMarkers.some((m) => m.id === id)) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        const nextMarkers = currentMarkers.map((m) => (m.id === id ? { ...m, ...patch, id: m.id } : m));
        return {
          projectInput: {
            ...state.projectInput,
            submittalPackage: {
              ...existingPkg,
              canvasEquipment: nextMarkers,
            },
          },
          extra: undoSnapshot
            ? {
                graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                graphRedoStack: [],
              }
            : undefined,
        };
      });
    },

    deleteCanvasEquipmentMarker: (id) => {
      applyInputUpdate((state) => {
        const existingPkg = state.projectInput.submittalPackage;
        const currentMarkers = existingPkg?.canvasEquipment;
        if (!existingPkg || !currentMarkers || !currentMarkers.some((m) => m.id === id)) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = captureGraphSnapshot(state);
        return {
          projectInput: {
            ...state.projectInput,
            submittalPackage: {
              ...existingPkg,
              canvasEquipment: currentMarkers.filter((m) => m.id !== id),
            },
          },
          extra: undoSnapshot
            ? {
                graphUndoStack: [...state.graphUndoStack.slice(-24), undoSnapshot],
                graphRedoStack: [],
              }
            : undefined,
        };
      });
    },

    setBlueprintLayerToggles: (patch) => {
      applyInputUpdate((state) => {
        const existingPkg = state.projectInput.submittalPackage ?? getDefaultSubmittalPackage();
        const prevLayers: BlueprintLayerToggles = existingPkg.blueprintLayers ?? {
          showDimensions: true,
          showPipeSizes: true,
          showHangers: true,
          showCoverage: false,
        };
        return {
          projectInput: {
            ...state.projectInput,
            submittalPackage: {
              ...existingPkg,
              blueprintLayers: {
                ...prevLayers,
                ...patch,
              },
            },
          },
        };
      });
    },
  };
});

if (typeof window !== "undefined") {
  const win = window as unknown as {
    __AFSS_STORE__?: typeof useAFSSStore;
    __AFSS_BEFOREUNLOAD_FLUSH__?: () => void;
  };
  win.__AFSS_STORE__ = useAFSSStore;
  if (typeof window.addEventListener === "function") {
    if (win.__AFSS_BEFOREUNLOAD_FLUSH__ && typeof window.removeEventListener === "function") {
      window.removeEventListener("beforeunload", win.__AFSS_BEFOREUNLOAD_FLUSH__);
    }
    win.__AFSS_BEFOREUNLOAD_FLUSH__ = flushPendingStorageSave;
    window.addEventListener("beforeunload", flushPendingStorageSave);
  }
}
