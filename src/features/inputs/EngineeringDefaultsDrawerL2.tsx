import { kUsToKMetric } from "../../engine/units";
import type { DurationMinutes, InsideHoseGpm, KFactor, PipeMaterialId } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { ExpertOverridesL3 } from "./ExpertOverridesL3";
import { getHazardDefaults, isQrEligibleCombination } from "./hazardDefaults";
import { Tier2ModulesDrawer } from "./Tier2ModulesDrawer";
import { Tier4ModulesDrawer } from "./Tier4ModulesDrawer";
import { UnitNumericInput } from "./UnitNumericInput";

const K_FACTORS: KFactor[] = [5.6, 8.0, 11.2, 14.0, 16.8, 19.6, 22.4, 25.2, 28.0, 33.6];
const INSIDE_HOSE_OPTIONS: InsideHoseGpm[] = [0, 50, 100];
const DURATION_OPTIONS: DurationMinutes[] = [30, 60, 90, 120];
const PIPE_MATERIALS: Array<{ id: PipeMaterialId; label: string }> = [
  { id: "BLACK_STEEL_SCH40", label: "Black Steel Schedule 40" },
  { id: "BLACK_STEEL_SCH10", label: "Black Steel Schedule 10" },
  { id: "GALV_STEEL_SCH40", label: "Galvanized Steel Schedule 40" },
  { id: "CPVC_SDR13_5", label: "CPVC SDR 13.5 (Wet LH/Listed OH)" },
  { id: "COPPER_TYPE_K", label: "Copper Tube Type K (ASTM B88)" },
  { id: "COPPER_TYPE_L", label: "Copper Tube Type L (ASTM B88)" },
  { id: "COPPER_TYPE_M", label: "Copper Tube Type M (ASTM B88)" },
  { id: "DUCTILE_IRON_CL", label: "Cement-Lined Ductile Iron Class 52 (AWWA C151/C104)" },
  { id: "HDPE_DR11", label: "HDPE DR 11 Underground Fire Main (AWWA C906)" },
];

export function EngineeringDefaultsDrawerL2() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const supplyMode = useAFSSStore((s) => s.supplyMode);
  const pumpMinSuctionDraftPsi = useAFSSStore((s) => s.pumpMinSuctionDraftPsi);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const isL2DrawerOpen = useAFSSStore((s) => s.isL2DrawerOpen);
  const overrideCount = useAFSSStore((s) => s.overrideCount);
  const toggleL2Drawer = useAFSSStore((s) => s.toggleL2Drawer);

  const setKFactor = useAFSSStore((s) => s.setKFactor);
  const setSpacingAlongBranchFt = useAFSSStore((s) => s.setSpacingAlongBranchFt);
  const setSpacingBetweenBranchesFt = useAFSSStore((s) => s.setSpacingBetweenBranchesFt);
  const setCeilingHeightFt = useAFSSStore((s) => s.setCeilingHeightFt);
  const setBuildingStoreys = useAFSSStore((s) => s.setBuildingStoreys);
  const setPipeMaterialId = useAFSSStore((s) => s.setPipeMaterialId);
  const setDesignDensityOverride = useAFSSStore((s) => s.setDesignDensityOverride);
  const setBaseDesignAreaOverride = useAFSSStore((s) => s.setBaseDesignAreaOverride);
  const setTotalHoseOverride = useAFSSStore((s) => s.setTotalHoseOverride);
  const setInsideHoseAllowanceGpm = useAFSSStore((s) => s.setInsideHoseAllowanceGpm);
  const setPumpFeedsOutsideHose = useAFSSStore((s) => s.setPumpFeedsOutsideHose);
  const setDurationMinutesOverride = useAFSSStore((s) => s.setDurationMinutesOverride);
  const setSafetyMarginMode = useAFSSStore((s) => s.setSafetyMarginMode);
  const setCustomSafetyMarginPsi = useAFSSStore((s) => s.setCustomSafetyMarginPsi);
  const setFittingMultiplier = useAFSSStore((s) => s.setFittingMultiplier);
  const setRiserValveLossPsi = useAFSSStore((s) => s.setRiserValveLossPsi);
  const setMinSuctionPressurePsi = useAFSSStore((s) => s.setMinSuctionPressurePsi);
  const setAllowableLeakageGalPer10Min = useAFSSStore((s) => s.setAllowableLeakageGalPer10Min);
  const setConcealedSpace = useAFSSStore((s) => s.setConcealedSpace);

  const isSI = displayUnitSystem === "SI";
  const lengthUnit = isSI ? "m" : "ft";
  const areaUnit = isSI ? "m²" : "ft²";
  const densityUnit = isSI ? "mm/min" : "gpm/ft²";
  const flowUnit = isSI ? "L/min" : "gpm";
  const pressureUnit = isSI ? "bar" : "psi";
  const leakageUnit = isSI ? "L/10m" : "gal/10m";

  const hazardDefaults = getHazardDefaults(projectInput.hazardClass);
  const isQrMirrorActive =
    projectInput.isQuickResponse &&
    isQrEligibleCombination(projectInput.systemType, projectInput.hazardClass);

  const netTree = projectInput.network.kind === "idealized-tree" ? projectInput.network : null;
  const isGraphMode = projectInput.network.kind === "graph";
  const effectiveSFt = netTree?.spacingAlongBranchFt ?? hazardDefaults.defaultSpacingAlongBranchFt;
  const effectiveLFt = netTree?.spacingBetweenBranchesFt ?? hazardDefaults.defaultSpacingBetweenBranchesFt;
  const effectiveDensity =
    projectInput.designDensityGpmPerFt2Override ?? hazardDefaults.designDensityGpmPerFt2;
  const effectiveBaseArea = projectInput.baseDesignAreaFt2Override ?? hazardDefaults.baseDesignAreaFt2;
  const effectiveTotalHose =
    projectInput.totalHoseAllowanceGpmOverride ?? hazardDefaults.totalHoseAllowanceGpm;
  const effectiveDuration = projectInput.durationMinutesOverride ?? hazardDefaults.defaultDurationMinutes;

  const isMarginOverridden =
    projectInput.heuristics.safetyMarginMode !== "AUTO_MAX_10PSI_10PCT" ||
    Math.abs(projectInput.heuristics.customSafetyMarginPsi - 10.0) > 1e-6;
  const isFittingOverridden = Math.abs(projectInput.heuristics.fittingMultiplier - 1.2) > 1e-6;
  const isValveLossOverridden = Math.abs(projectInput.heuristics.riserValveLossPsi - 10.0) > 1e-6;
  const isMinSuctionOverridden = supplyMode === "PUMP_AND_TANK" && Math.abs(pumpMinSuctionDraftPsi) > 1e-6;
  const isLeakageOverridden = Math.abs(projectInput.supply.allowableLeakageGalPer10Min - 10.0) > 1e-6;

  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <button
        type="button"
        data-testid="input-level-2-drawer"
        aria-expanded={isL2DrawerOpen}
        onClick={toggleL2Drawer}
        className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50"
      >
        <div className="flex items-center gap-2.5">
          <span data-testid="toggle-l2-drawer" className="text-sm font-semibold text-slate-800">
            Advanced Engineering Defaults
          </span>
          <span
            data-testid="l2-override-badge"
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold ${
              overrideCount > 0 ? "bg-amber-100 text-amber-800" : "bg-slate-100 text-slate-600"
            }`}
          >
            {overrideCount}
          </span>
        </div>
        <span className="text-xs font-medium text-slate-500">{isL2DrawerOpen ? "Collapse" : "Expand"}</span>
      </button>

      {isL2DrawerOpen ? (
        <div className="space-y-4 border-t border-slate-200 p-4">
          <details open data-testid="l2-sub-accordion" className="afss-l2-accordion">
            <summary className="afss-l2-accordion__summary">Sprinkler &amp; Geometry Defaults</summary>
            <div className="space-y-3 pt-2.5">
              {/* Sprinkler K-Factor */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="l2-k-factor" className="text-xs font-medium text-slate-700">
                    Sprinkler K-Factor{isGraphMode ? " (Managed by Graph)" : ""}
                  </label>
                  <button
                    type="button"
                    aria-label="Reset Sprinkler K-Factor"
                    data-testid="reset-k-factor"
                    disabled={isGraphMode || projectInput.kFactor === 5.6}
                    onClick={() => setKFactor(5.6)}
                    className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                  >
                    Reset
                  </button>
                </div>
                <select
                  id="l2-k-factor"
                  name="l2KFactor"
                  data-testid="select-k-factor"
                  disabled={isGraphMode}
                  value={String(projectInput.kFactor)}
                  onChange={(e) => setKFactor(Number(e.target.value) as KFactor)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  {K_FACTORS.map((k) => (
                    <option key={k} value={String(k)}>
                      {isSI
                        ? `Km ${kUsToKMetric(k).toFixed(1)} (K ${k.toFixed(1)})`
                        : `K ${k.toFixed(1)} gpm/psi^0.5`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Spacing S and L */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-spacing-s" className="text-xs font-medium text-slate-700">
                      Spacing Along Branch S ({lengthUnit}){isGraphMode ? " (Managed by Graph)" : ""}
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Spacing Along Branch S"
                      data-testid="reset-spacing-s"
                      disabled={isGraphMode || netTree?.spacingAlongBranchFt === undefined}
                      onClick={() => setSpacingAlongBranchFt(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-spacing-s"
                    name="l2SpacingS"
                    data-testid="input-spacing-s"
                    valueUS={effectiveSFt}
                    unitCategory="LENGTH_FT"
                    displayUnitSystem={displayUnitSystem}
                    disabled={isGraphMode}
                    onCommitUS={(val) => {
                      if (val !== undefined) setSpacingAlongBranchFt(val);
                    }}
                    minUS={6}
                    maxUS={25}
                    unitBadge={lengthUnit}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-spacing-l" className="text-xs font-medium text-slate-700">
                      Branch Line Spacing L ({lengthUnit}){isGraphMode ? " (Managed by Graph)" : ""}
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Branch Line Spacing L"
                      data-testid="reset-spacing-l"
                      disabled={isGraphMode || netTree?.spacingBetweenBranchesFt === undefined}
                      onClick={() => setSpacingBetweenBranchesFt(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-spacing-l"
                    name="l2SpacingL"
                    data-testid="input-spacing-l"
                    valueUS={effectiveLFt}
                    unitCategory="LENGTH_FT"
                    displayUnitSystem={displayUnitSystem}
                    disabled={isGraphMode}
                    onCommitUS={(val) => {
                      if (val !== undefined) setSpacingBetweenBranchesFt(val);
                    }}
                    minUS={6}
                    maxUS={25}
                    unitBadge={lengthUnit}
                  />
                </div>
              </div>

              {/* Ceiling Height (single-source synced with L1) & Building Storeys */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-ceiling-height" className="text-xs font-medium text-slate-700">
                      Ceiling Height ({lengthUnit}){isQrMirrorActive ? " (Synced with L1)" : ""}
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Ceiling Height"
                      data-testid="reset-l2-ceiling-height"
                      disabled={isQrMirrorActive || projectInput.ceilingHeightFt === undefined}
                      onClick={() => setCeilingHeightFt(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-ceiling-height"
                    name="l2CeilingHeight"
                    data-testid="input-l2-ceiling-height"
                    valueUS={projectInput.ceilingHeightFt}
                    unitCategory="LENGTH_FT"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={setCeilingHeightFt}
                    allowEmpty
                    readOnly={isQrMirrorActive}
                    minUS={0}
                    strictMin
                    maxUS={200}
                    unitBadge={lengthUnit}
                    placeholder="Optional"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-building-storeys" className="text-xs font-medium text-slate-700">
                      Building Storeys
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Building Storeys"
                      data-testid="reset-building-storeys"
                      disabled={projectInput.projectMeta.buildingStoreys === undefined}
                      onClick={() => setBuildingStoreys(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-building-storeys"
                    name="l2BuildingStoreys"
                    data-testid="input-building-storeys"
                    valueUS={projectInput.projectMeta.buildingStoreys}
                    unitCategory="MULTIPLIER"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val === undefined) {
                        setBuildingStoreys(undefined);
                      } else {
                        setBuildingStoreys(Math.max(1, Math.min(150, Math.round(val))));
                      }
                    }}
                    allowEmpty
                    minUS={1}
                    maxUS={150}
                    displayDecimalsSI={0}
                    displayDecimalsUS={0}
                    placeholder="Optional"
                  />
                </div>
              </div>

              {/* Unsprinklered Combustible Concealed Space */}
              <div className="flex items-center justify-between gap-2 pt-1">
                <div className="flex items-start gap-2">
                  <input
                    id="l2-concealed-space"
                    name="l2ConcealedSpace"
                    type="checkbox"
                    data-testid="checkbox-concealed-space"
                    checked={projectInput.hasUnsprinkleredCombustibleConcealedSpace}
                    onChange={(e) => setConcealedSpace(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <label htmlFor="l2-concealed-space" className="text-xs font-medium text-slate-700">
                    Unsprinklered Combustible Concealed Space (NFPA 13 §19.2.3.1.5.2)
                  </label>
                </div>
                <button
                  type="button"
                  aria-label="Reset Unsprinklered Combustible Concealed Space"
                  data-testid="reset-concealed-space"
                  disabled={!projectInput.hasUnsprinkleredCombustibleConcealedSpace}
                  onClick={() => setConcealedSpace(false)}
                  className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                >
                  Reset
                </button>
              </div>
            </div>
          </details>

          <details open data-testid="l2-sub-accordion" className="afss-l2-accordion">
            <summary className="afss-l2-accordion__summary">Pipe &amp; Hydraulic Allowances</summary>
            <div className="space-y-3 pt-2.5">
              {/* Pipe Material */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="l2-pipe-material" className="text-xs font-medium text-slate-700">
                    Pipe Material &amp; Schedule{isGraphMode ? " (Managed by Graph)" : ""}
                  </label>
                  <button
                    type="button"
                    aria-label="Reset Pipe Material and Schedule"
                    data-testid="reset-pipe-material"
                    disabled={isGraphMode || projectInput.pipeMaterialId === "BLACK_STEEL_SCH40"}
                    onClick={() => setPipeMaterialId("BLACK_STEEL_SCH40")}
                    className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                  >
                    Reset
                  </button>
                </div>
                <select
                  id="l2-pipe-material"
                  name="l2PipeMaterial"
                  data-testid="select-pipe-material"
                  disabled={isGraphMode}
                  value={projectInput.pipeMaterialId}
                  onChange={(e) => setPipeMaterialId(e.target.value as PipeMaterialId)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
                >
                  {PIPE_MATERIALS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Design Density & Base Design Area Overrides */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-override-density" className="text-xs font-medium text-slate-700">
                      Design Density ({densityUnit})
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Design Density"
                      data-testid="reset-density"
                      disabled={projectInput.designDensityGpmPerFt2Override === undefined}
                      onClick={() => setDesignDensityOverride(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-override-density"
                    name="l2OverrideDensity"
                    data-testid="input-override-density"
                    valueUS={effectiveDensity}
                    unitCategory="DENSITY_GPM_FT2"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => setDesignDensityOverride(val)}
                    minUS={0.05}
                    maxUS={1.0}
                    displayDecimalsSI={2}
                    displayDecimalsUS={2}
                    unitBadge={densityUnit}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-override-area" className="text-xs font-medium text-slate-700">
                      Base Design Area ({areaUnit}){isGraphMode ? " (Managed by Graph)" : ""}
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Base Design Area"
                      data-testid="reset-area"
                      disabled={isGraphMode || projectInput.baseDesignAreaFt2Override === undefined}
                      onClick={() => setBaseDesignAreaOverride(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-override-area"
                    name="l2OverrideArea"
                    data-testid="input-override-area"
                    disabled={isGraphMode}
                    valueUS={effectiveBaseArea}
                    unitCategory="AREA_FT2"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => setBaseDesignAreaOverride(val)}
                    minUS={500}
                    maxUS={10000}
                    displayDecimalsSI={1}
                    displayDecimalsUS={0}
                    unitBadge={areaUnit}
                  />
                </div>
              </div>

              {/* Heuristics: Fitting Multiplier & Riser/Valve Loss */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-fitting-multiplier" className="text-xs font-medium text-slate-700">
                      Fitting Multiplier (Heuristic)
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Fitting Multiplier"
                      data-testid="reset-fitting-multiplier"
                      disabled={!isFittingOverridden}
                      onClick={() => setFittingMultiplier(1.2)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-fitting-multiplier"
                    name="l2FittingMultiplier"
                    data-testid="input-fitting-multiplier"
                    valueUS={projectInput.heuristics.fittingMultiplier}
                    unitCategory="MULTIPLIER"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val !== undefined) setFittingMultiplier(val);
                    }}
                    minUS={1.0}
                    maxUS={2.0}
                    displayDecimalsSI={2}
                    displayDecimalsUS={2}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-valve-loss" className="text-xs font-medium text-slate-700">
                      Riser / Valve Loss ({pressureUnit})
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Riser / Valve Loss"
                      data-testid="reset-valve-loss"
                      disabled={!isValveLossOverridden}
                      onClick={() => setRiserValveLossPsi(10.0)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-valve-loss"
                    name="l2ValveLoss"
                    data-testid="input-valve-loss"
                    valueUS={projectInput.heuristics.riserValveLossPsi}
                    unitCategory="PRESSURE_PSI"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val !== undefined) setRiserValveLossPsi(val);
                    }}
                    minUS={0}
                    maxUS={50}
                    displayDecimalsSI={2}
                    displayDecimalsUS={1}
                    unitBadge={pressureUnit}
                  />
                </div>
              </div>
            </div>
          </details>

          <details open data-testid="l2-sub-accordion" className="afss-l2-accordion">
            <summary className="afss-l2-accordion__summary">Supply, Hose &amp; Safety Margins</summary>
            <div className="space-y-3 pt-2.5">
              {/* Hose Allowances & Duration */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-override-hose" className="text-xs font-medium text-slate-700">
                      Total Hose Allowance ({flowUnit})
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Total Hose Allowance"
                      data-testid="reset-hose"
                      disabled={projectInput.totalHoseAllowanceGpmOverride === undefined}
                      onClick={() => setTotalHoseOverride(undefined)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-override-hose"
                    name="l2OverrideHose"
                    data-testid="input-override-hose"
                    valueUS={effectiveTotalHose}
                    unitCategory="FLOW_GPM"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => setTotalHoseOverride(val)}
                    minUS={0}
                    maxUS={2000}
                    displayDecimalsSI={0}
                    displayDecimalsUS={0}
                    unitBadge={flowUnit}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-inside-hose" className="text-xs font-medium text-slate-700">
                      Inside Hose Allowance
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Inside Hose Allowance"
                      data-testid="reset-inside-hose"
                      disabled={projectInput.insideHoseAllowanceGpm === 0}
                      onClick={() => setInsideHoseAllowanceGpm(0)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <select
                    id="l2-inside-hose"
                    name="l2InsideHose"
                    data-testid="select-inside-hose"
                    value={String(projectInput.insideHoseAllowanceGpm)}
                    onChange={(e) => setInsideHoseAllowanceGpm(Number(e.target.value) as InsideHoseGpm)}
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  >
                    {INSIDE_HOSE_OPTIONS.map((gpm) => (
                      <option key={gpm} value={String(gpm)}>
                        {isSI ? `${Math.round(gpm * 3.785411784)} L/min (${gpm} gpm)` : `${gpm} gpm`}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <input
                    id="l2-pump-outside-hose"
                    name="l2PumpOutsideHose"
                    type="checkbox"
                    data-testid="checkbox-pump-outside-hose"
                    checked={projectInput.pumpFeedsOutsideHose}
                    onChange={(e) => setPumpFeedsOutsideHose(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <label htmlFor="l2-pump-outside-hose" className="text-xs font-medium text-slate-700">
                    Fire Pump Feeds Outside Hose / Yard Hydrants
                  </label>
                </div>
                <button
                  type="button"
                  aria-label="Reset Fire Pump Outside Hose"
                  data-testid="reset-pump-outside-hose"
                  disabled={projectInput.pumpFeedsOutsideHose === true}
                  onClick={() => setPumpFeedsOutsideHose(true)}
                  className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                >
                  Reset
                </button>
              </div>

              {/* Duration */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="l2-duration" className="text-xs font-medium text-slate-700">
                    Water Supply Duration (min)
                  </label>
                  <button
                    type="button"
                    aria-label="Reset Water Supply Duration"
                    data-testid="reset-duration"
                    disabled={projectInput.durationMinutesOverride === undefined}
                    onClick={() => setDurationMinutesOverride(undefined)}
                    className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                  >
                    Reset
                  </button>
                </div>
                <select
                  id="l2-duration"
                  name="l2Duration"
                  data-testid="select-duration"
                  value={String(effectiveDuration)}
                  onChange={(e) => setDurationMinutesOverride(Number(e.target.value) as DurationMinutes)}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  {DURATION_OPTIONS.map((d) => (
                    <option key={d} value={String(d)}>
                      {d} min
                    </option>
                  ))}
                </select>
              </div>

              {/* Safety Margin Mode & Custom PSI */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-safety-margin-mode" className="text-xs font-medium text-slate-700">
                      Safety Margin Mode
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Safety Margin Mode"
                      data-testid="reset-safety-margin"
                      disabled={!isMarginOverridden}
                      onClick={() => {
                        setSafetyMarginMode("AUTO_MAX_10PSI_10PCT");
                        setCustomSafetyMarginPsi(10.0);
                      }}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <select
                    id="l2-safety-margin-mode"
                    name="l2SafetyMarginMode"
                    data-testid="select-safety-margin-mode"
                    value={projectInput.heuristics.safetyMarginMode}
                    onChange={(e) =>
                      setSafetyMarginMode(e.target.value as "AUTO_MAX_10PSI_10PCT" | "FIXED_PSI")
                    }
                    className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  >
                    <option value="AUTO_MAX_10PSI_10PCT">Auto: max(10 psi, 10% Demand)</option>
                    <option value="FIXED_PSI">Fixed Custom Margin</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="l2-safety-margin-value" className="text-xs font-medium text-slate-700">
                    Custom Safety Margin ({pressureUnit})
                  </label>
                  <UnitNumericInput
                    id="l2-safety-margin-value"
                    name="l2SafetyMarginValue"
                    data-testid="input-safety-margin"
                    valueUS={projectInput.heuristics.customSafetyMarginPsi}
                    unitCategory="PRESSURE_PSI"
                    displayUnitSystem={displayUnitSystem}
                    disabled={projectInput.heuristics.safetyMarginMode !== "FIXED_PSI"}
                    onCommitUS={(val) => {
                      if (val !== undefined) setCustomSafetyMarginPsi(val);
                    }}
                    minUS={0}
                    maxUS={100}
                    displayDecimalsSI={2}
                    displayDecimalsUS={1}
                    unitBadge={pressureUnit}
                  />
                </div>
              </div>

              {/* Min Suction Pressure & Allowable Leakage */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-min-suction" className="text-xs font-medium text-slate-700">
                      Min Suction Pressure ({pressureUnit})
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Min Suction Pressure"
                      data-testid="reset-min-suction"
                      disabled={!isMinSuctionOverridden}
                      onClick={() => setMinSuctionPressurePsi(0)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-min-suction"
                    name="l2MinSuction"
                    data-testid="input-min-suction"
                    valueUS={pumpMinSuctionDraftPsi}
                    unitCategory="PRESSURE_PSI"
                    displayUnitSystem={displayUnitSystem}
                    disabled={supplyMode === "MUNICIPAL"}
                    onCommitUS={(val) => {
                      if (val !== undefined) setMinSuctionPressurePsi(val);
                    }}
                    minUS={-5}
                    maxUS={150}
                    displayDecimalsSI={2}
                    displayDecimalsUS={1}
                    unitBadge={pressureUnit}
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label htmlFor="l2-leakage" className="text-xs font-medium text-slate-700">
                      Allowable Leakage ({leakageUnit})
                    </label>
                    <button
                      type="button"
                      aria-label="Reset Allowable Leakage"
                      data-testid="reset-leakage"
                      disabled={!isLeakageOverridden}
                      onClick={() => setAllowableLeakageGalPer10Min(10.0)}
                      className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                    >
                      Reset
                    </button>
                  </div>
                  <UnitNumericInput
                    id="l2-leakage"
                    name="l2Leakage"
                    data-testid="input-leakage"
                    valueUS={projectInput.supply.allowableLeakageGalPer10Min}
                    unitCategory="FLOW_GPM"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val !== undefined) setAllowableLeakageGalPer10Min(val);
                    }}
                    minUS={0}
                    maxUS={200}
                    displayDecimalsSI={1}
                    displayDecimalsUS={1}
                    unitBadge={leakageUnit}
                  />
                </div>
              </div>
            </div>
          </details>

          <Tier2ModulesDrawer />
          <Tier4ModulesDrawer />
          <ExpertOverridesL3 />
        </div>
      ) : null}
    </section>
  );
}
