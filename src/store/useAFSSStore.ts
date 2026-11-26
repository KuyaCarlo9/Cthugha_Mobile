import { create } from "zustand";
import fluidsCatalog from "../data/catalogs/fluids.json";
import pipesCatalog from "../data/catalogs/pipes.json";
import nfpa13Data from "../data/standards/nfpa13-2022.json";
import ra9514Data from "../data/standards/ra9514-rirr-2019.json";
import {
  compute3DSegmentLengthFt,
  computeRemoteAreaGeometry,
  materializeNetwork,
  solve,
} from "../engine/index";
import {
  type AFSSResult,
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

export interface AFSSStoreState {
  projectInput: ProjectInput;
  displayUnitSystem: DisplayUnitSystem;
  supplyMode: "PUMP_AND_TANK" | "MUNICIPAL";
  municipalDraft: MunicipalDraft;
  pumpMinSuctionDraftPsi: number;
  inputReadiness: InputReadiness;
  missingFields: string[];
  lastResult: AFSSResult;
  activeMobileTab: MobileTab;
  isL2DrawerOpen: boolean;
  isL3ExpertOpen: boolean;
  isTier2DrawerOpen: boolean;
  activeTier2Tab: Tier2Tab;
  isTier4DrawerOpen: boolean;
  activeTier4Tab: Tier4Tab;
  savedProjects: SavedProjectRecord[];
  activeSavedProjectId: string | null;
  graphUndoStack: Array<{ nodes: GraphNode[]; edges: GraphEdge[]; boundaries?: RoomPolygon[] }>;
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
    }>,
  ) => void;
  setCanvasUnderlay: (underlay: CanvasUnderlayState | null) => void;
  addCanvasNode: (node: Omit<GraphNode, "id"> & { id?: string }) => string | null;
  moveCanvasNode: (nodeId: string, xFt: number, yFt: number, zFt?: number) => void;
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
  refreshSavedProjects: () => Promise<SavedProjectRecord[]>;
  saveCurrentToLibrary: (title?: string, overwriteId?: string) => Promise<SavedProjectRecord>;
  loadSavedProject: (id: string) => Promise<boolean>;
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

function saveToStorage(snapshot: PersistedSnapshot): void {
  const storage = getBrowserStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(AFSS_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota / security errors in restricted contexts
  }
}

function loadInitialState(): {
  projectInput: ProjectInput;
  displayUnitSystem: DisplayUnitSystem;
  municipalDraft: MunicipalDraft;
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
    inputReadiness,
    missingFields,
    lastResult,
    lastIdealizedExtent,
    overrideCount,
  };
}

function buildDerivedUpdate(
  nextInput: ProjectInput,
  nextMunicipalDraft: MunicipalDraft,
  prevState: AFSSStoreState,
): Pick<
  AFSSStoreState,
  | "projectInput"
  | "supplyMode"
  | "municipalDraft"
  | "pumpMinSuctionDraftPsi"
  | "inputReadiness"
  | "missingFields"
  | "lastResult"
  | "lastIdealizedExtent"
  | "overrideCount"
> {
  const { inputReadiness, missingFields } = computeReadiness(nextInput, nextMunicipalDraft);
  const parsed = ProjectInputSchema.safeParse(nextInput);

  let nextResult: AFSSResult = {
    ...prevState.lastResult,
    status: "BLOCK",
    positioningBanner: "PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL",
    payload: null,
  };
  if (parsed.success) {
    nextResult = solve(parsed.data);
  }

  const effectiveInput = parsed.success ? parsed.data : nextInput;
  const overrideCount = computeOverrideCount(effectiveInput);
  const lastIdealizedExtent =
    effectiveInput.network.kind === "idealized-tree"
      ? extractIdealizedExtent(effectiveInput)
      : prevState.lastIdealizedExtent;

  saveToStorage({
    projectInput: effectiveInput,
    displayUnitSystem: prevState.displayUnitSystem,
    municipalDraft: nextMunicipalDraft,
  });

  return {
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
    lastIdealizedExtent,
    overrideCount,
  };
}

const initial = loadInitialState();

export const useAFSSStore = create<AFSSStoreState>((set, get) => {
  const applyInputUpdate = (
    updater: (state: AFSSStoreState) => {
      projectInput: ProjectInput;
      municipalDraft?: MunicipalDraft;
      extra?: Partial<AFSSStoreState>;
    },
  ) => {
    set((state) => {
      const { projectInput, municipalDraft, extra } = updater(state);
      const nextDraft = municipalDraft ?? state.municipalDraft;
      return {
        ...buildDerivedUpdate(projectInput, nextDraft, state),
        ...extra,
      };
    });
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

  const resetAllToDefaults = () =>
    applyInputUpdate(() => {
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
          canvasUnderlay: null,
        },
      };
    });

  const loadProjectInput = (input: ProjectInput) =>
    applyInputUpdate((state) => {
      const validated = ProjectInputSchema.parse(input);
      return {
        projectInput: validated,
        municipalDraft: extractMunicipalDraft(validated),
        extra: {
          lastIdealizedExtent: extractIdealizedExtent(validated),
          graphUndoStack: [],
          selectedCanvasNodeId: null,
          selectedCanvasEdgeId: null,
          canvasUnderlay: null,
          workspaceMode:
            validated.network.kind === "idealized-tree" ? "FORM_AND_VERDICT" : state.workspaceMode,
        },
      };
    });

  return {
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
    canvasUnderlay: null,

    // Pure view projection toggle: never mutates projectInput or lastResult (GM-03, E2E-04)
    setDisplayUnitSystem: (sys) =>
      set((state) => {
        saveToStorage({
          projectInput: state.projectInput,
          displayUnitSystem: sys,
          municipalDraft: state.municipalDraft,
        });
        return { displayUnitSystem: sys };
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
          return {
            projectInput: hasBoundaries ? pi : { ...pi, network: nextNetwork },
            extra: {
              workspaceMode: "CANVAS_25D",
              selectedCanvasNodeId: defaultNodeId,
              selectedCanvasEdgeId: defaultEdgeId,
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
          },
        };
      }),

    setCanvasTool: (canvasTool) => set({ canvasTool }),
    setSelectedCanvasNodeId: (selectedCanvasNodeId) => set({ selectedCanvasNodeId }),
    setSelectedCanvasEdgeId: (selectedCanvasEdgeId) => set({ selectedCanvasEdgeId }),
    setCanvasSnapMode: (canvasSnapMode) => set({ canvasSnapMode }),
    setCanvasOverlayToggles: (patch) => set((s) => ({ ...s, ...patch })),
    setCanvasUnderlay: (canvasUnderlay) => set({ canvasUnderlay }),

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
        const newNode: GraphNode = {
          ...nodeInput,
          id: nextId,
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: [...state.projectInput.network.nodes, newNode],
            },
          },
          extra: {
            selectedCanvasNodeId: nextId,
          },
        };
      });
      return createdId;
    },

    moveCanvasNode: (nodeId, xFt, yFt, zFt) =>
      applyInputUpdate((state) => {
        if (state.projectInput.network.kind !== "graph") {
          return { projectInput: state.projectInput };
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
        const remainingNodes = state.projectInput.network.nodes.filter((n) => n.id !== nodeId);
        const remainingEdges = state.projectInput.network.edges.filter(
          (e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId,
        );
        if (remainingNodes.length < 2 || remainingEdges.length < 1) {
          return { projectInput: state.projectInput };
        }
        const undoSnapshot = {
          nodes: structuredClone(state.projectInput.network.nodes),
          edges: structuredClone(state.projectInput.network.edges),
          ...(state.projectInput.network.boundaries
            ? { boundaries: structuredClone(state.projectInput.network.boundaries) }
            : {}),
        };
        return {
          projectInput: {
            ...state.projectInput,
            schemaVersion: CURRENT_SCHEMA_VERSION,
            network: {
              ...state.projectInput.network,
              nodes: remainingNodes,
              edges: remainingEdges,
            },
          },
          extra: {
            selectedCanvasNodeId: state.selectedCanvasNodeId === nodeId ? null : state.selectedCanvasNodeId,
            graphUndoStack: [...state.graphUndoStack.slice(-14), undoSnapshot],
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
        const len3d = Math.max(0.1, compute3DSegmentLengthFt(effFromNode, effToNode));
        const newEdge: GraphEdge = {
          id: nextId,
          group: partial?.group ?? "BRANCH",
          fromNodeId: effectiveFromId,
          toNodeId: effectiveToId,
          lengthFt: len3d,
          nominalIn: partial?.nominalIn ?? "1-1/2",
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
        const undoSnapshot = {
          nodes: structuredClone(state.projectInput.network.nodes),
          edges: structuredClone(state.projectInput.network.edges),
          ...(state.projectInput.network.boundaries
            ? { boundaries: structuredClone(state.projectInput.network.boundaries) }
            : {}),
        };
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
            graphUndoStack: [...state.graphUndoStack.slice(-14), undoSnapshot],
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
      const stack = get().graphUndoStack;
      if (stack.length === 0) {
        return false;
      }
      const snapshot = stack[stack.length - 1];
      applyInputUpdate((state) => ({
        projectInput: {
          ...state.projectInput,
          schemaVersion: CURRENT_SCHEMA_VERSION,
          network: {
            kind: "graph",
            nodes: snapshot.nodes,
            edges: snapshot.edges,
            ...(snapshot.boundaries ? { boundaries: snapshot.boundaries } : {}),
          },
        },
        extra: {
          graphUndoStack: state.graphUndoStack.slice(0, -1),
        },
      }));
      return true;
    },
    refreshSavedProjects: async () => {
      const list = await defaultProjectLibrary.listProjects();
      set({ savedProjects: list });
      return list;
    },
    saveCurrentToLibrary: async (title, overwriteId) => {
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
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Invalid project JSON payload",
        };
      }
    },
    resetToDefaults: resetAllToDefaults,
  };
});

if (typeof window !== "undefined") {
  (window as unknown as { __AFSS_STORE__?: typeof useAFSSStore }).__AFSS_STORE__ = useAFSSStore;
}
