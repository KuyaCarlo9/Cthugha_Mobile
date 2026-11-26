import type { KeyboardEvent } from "react";
import type { HazardClass } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { isQrEligibleCombination } from "./hazardDefaults";
import { RIRROccupancyHelperModal } from "./RIRROccupancyHelperModal";
import { UnitNumericInput } from "./UnitNumericInput";

const HAZARD_OPTIONS: Array<{ value: HazardClass; label: string }> = [
  { value: "LH", label: "Light Hazard (LH)" },
  { value: "OH1", label: "Ordinary Hazard Group 1 (OH1)" },
  { value: "OH2", label: "Ordinary Hazard Group 2 (OH2)" },
  { value: "EH1", label: "Extra Hazard Group 1 (EH1)" },
  { value: "EH2", label: "Extra Hazard Group 2 (EH2)" },
  { value: "STORAGE_OVER_12FT", label: "Storage / Warehouse > 12 ft (3.66 m)" },
];

export function PrimaryInputsL1() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const supplyMode = useAFSSStore((s) => s.supplyMode);
  const municipalDraft = useAFSSStore((s) => s.municipalDraft);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);

  const setHazardClass = useAFSSStore((s) => s.setHazardClass);
  const setSystemType = useAFSSStore((s) => s.setSystemType);
  const setQuickResponse = useAFSSStore((s) => s.setQuickResponse);
  const setSlopedCeiling = useAFSSStore((s) => s.setSlopedCeiling);
  const setCeilingHeightFt = useAFSSStore((s) => s.setCeilingHeightFt);
  const setHighestSprinklerElevFt = useAFSSStore((s) => s.setHighestSprinklerElevFt);
  const setMainRunFt = useAFSSStore((s) => s.setMainRunFt);
  const setSupplyMode = useAFSSStore((s) => s.setSupplyMode);
  const setMunicipalField = useAFSSStore((s) => s.setMunicipalField);
  const setRirrModalOpen = useAFSSStore((s) => s.setRirrModalOpen);

  const isSI = displayUnitSystem === "SI";
  const lengthUnit = isSI ? "m" : "ft";
  const pressureUnit = isSI ? "bar" : "psi";
  const flowUnit = isSI ? "L/min" : "gpm";

  const isQrDisabled =
    projectInput.systemType === "dry" ||
    projectInput.hazardClass === "EH1" ||
    projectInput.hazardClass === "EH2" ||
    projectInput.hazardClass === "STORAGE_OVER_12FT";

  const showQrConditionalField =
    projectInput.isQuickResponse &&
    isQrEligibleCombination(projectInput.systemType, projectInput.hazardClass);

  const isGraphMode = projectInput.network.kind === "graph";
  const elevFt =
    projectInput.network.kind === "idealized-tree"
      ? projectInput.network.highestSprinklerElevFt
      : projectInput.network.nodes.length > 0
        ? Math.max(0, ...projectInput.network.nodes.map((n) => n.zFt))
        : 0;
  const mainRunFt =
    projectInput.network.kind === "idealized-tree"
      ? projectInput.network.mainRunFt
      : projectInput.network.edges.reduce((sum, e) => sum + e.lengthFt, 0);

  const handleHazardChange = (val: string) => {
    if (val === "RIRR_HELPER") {
      setRirrModalOpen(true);
      return;
    }
    setHazardClass(val as HazardClass);
  };

  const handleSystemTypeKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setSystemType("dry");
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setSystemType("wet");
    }
  };

  const handleSupplyModeKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setSupplyMode("MUNICIPAL");
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setSupplyMode("PUMP_AND_TANK");
    }
  };

  return (
    <>
      <section
        data-testid="input-level-1"
        aria-label="Primary Design Inputs"
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-700">
            Primary Design Inputs
          </h2>
          <span className="text-xs text-slate-500">Auto-calculates live</span>
        </div>

        {/* Control 1: Occupancy / Hazard Class */}
        <div data-testid="l1-control-1" className="space-y-1.5">
          <label htmlFor="l1-hazard-class" className="block text-sm font-medium text-slate-800">
            Occupancy / Hazard Class
          </label>
          <select
            id="l1-hazard-class"
            data-testid="select-hazard-class"
            value={projectInput.hazardClass}
            onChange={(e) => handleHazardChange(e.target.value)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          >
            {HAZARD_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
            <option value="RIRR_HELPER">Browse RA 9514 Philippine Occupancy Guide...</option>
          </select>
        </div>

        {/* Control 2: System Pipe Type */}
        <div data-testid="l1-control-2" className="space-y-1.5">
          <span id="l1-system-type-label" className="block text-sm font-medium text-slate-800">
            System Pipe Type
          </span>
          <div
            id="l1-system-type-group"
            role="radiogroup"
            aria-labelledby="l1-system-type-label"
            aria-label="System Pipe Type"
            data-testid="toggle-system-type"
            onKeyDown={handleSystemTypeKeyDown}
            className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1"
          >
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] per spec
              role="radio"
              aria-checked={projectInput.systemType === "wet"}
              data-testid="system-type-wet"
              onClick={() => setSystemType("wet")}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                projectInput.systemType === "wet"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Wet Pipe
            </button>
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] per spec
              role="radio"
              aria-checked={projectInput.systemType === "dry"}
              data-testid="system-type-dry"
              onClick={() => setSystemType("dry")}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                projectInput.systemType === "dry"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Dry Pipe
            </button>
          </div>
        </div>

        {/* Control 3: Quick-Response (QR) Sprinklers */}
        <div data-testid="l1-control-3" className="space-y-2">
          <div className="flex items-start gap-2.5">
            <input
              id="l1-qr-heads"
              type="checkbox"
              data-testid="checkbox-qr-heads"
              checked={projectInput.isQuickResponse && !isQrDisabled}
              disabled={isQrDisabled || isGraphMode}
              title={
                isGraphMode
                  ? "Managed by Graph topology in Graph / 2.5D mode"
                  : isQrDisabled
                    ? "NFPA 13 §19.2.3.2.3.1 prohibits QR area reduction on dry or Extra Hazard systems"
                    : "Apply Quick-Response sprinkler design area reduction (NFPA 13 §19.2.3.2.3.1)"
              }
              onChange={(e) => setQuickResponse(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            />
            <label
              htmlFor="l1-qr-heads"
              className={`text-sm font-medium ${isQrDisabled || isGraphMode ? "text-slate-400" : "text-slate-800"}`}
            >
              Quick-Response (QR) Sprinklers{isGraphMode ? " (Managed by Graph)" : ""}
            </label>
          </div>

          {showQrConditionalField ? (
            <div
              data-testid="l1-conditional-field"
              className="ml-6 space-y-1 rounded-md border border-blue-200 bg-blue-50/50 p-3"
            >
              <label htmlFor="l1-qr-ceiling-height" className="block text-xs font-medium text-slate-800">
                Ceiling Height ({lengthUnit}) — Required for QR Reduction
              </label>
              <UnitNumericInput
                id="l1-qr-ceiling-height"
                data-testid="input-qr-ceiling-height"
                valueUS={projectInput.ceilingHeightFt}
                unitCategory="LENGTH_FT"
                displayUnitSystem={displayUnitSystem}
                onCommitUS={setCeilingHeightFt}
                allowEmpty
                minUS={0}
                strictMin
                maxUS={200}
                unitBadge={lengthUnit}
                aria-invalid={projectInput.ceilingHeightFt === undefined}
                aria-required="true"
                placeholder={isSI ? "e.g. 3.50" : "e.g. 11.5"}
              />
            </div>
          ) : null}
        </div>

        {/* Control 4: Sloped Ceiling (> 2:12 pitch / 9.5°) */}
        <div data-testid="l1-control-4" className="flex items-start gap-2.5">
          <input
            id="l1-sloped-ceiling"
            type="checkbox"
            data-testid="checkbox-sloped-ceiling"
            disabled={isGraphMode}
            checked={projectInput.isSlopedCeilingOver2In12}
            onChange={(e) => setSlopedCeiling(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
          />
          <label
            htmlFor="l1-sloped-ceiling"
            className={`text-sm font-medium ${isGraphMode ? "text-slate-400" : "text-slate-800"}`}
          >
            Sloped Ceiling (&gt; 2:12 pitch / 9.5°){isGraphMode ? " (Managed by Graph)" : ""}
          </label>
        </div>

        {/* Control 5: Highest Sprinkler Elevation */}
        <div data-testid="l1-control-5" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="l1-elevation" className="block text-sm font-medium text-slate-800">
              Highest Sprinkler Elevation ({lengthUnit})
            </label>
            {isGraphMode ? (
              <span className="text-[11px] font-medium text-slate-500">Managed by Graph / 2.5D Z</span>
            ) : null}
          </div>
          <UnitNumericInput
            id="l1-elevation"
            data-testid="input-elevation"
            valueUS={elevFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            disabled={isGraphMode}
            onCommitUS={(val) => {
              if (val !== undefined) setHighestSprinklerElevFt(val);
            }}
            minUS={0}
            maxUS={1000}
            unitBadge={lengthUnit}
          />
        </div>

        {/* Control 6: Riser-to-Remote-Area Main Run */}
        <div data-testid="l1-control-6" className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="l1-main-run" className="block text-sm font-medium text-slate-800">
              Riser-to-Remote-Area Main Run ({lengthUnit})
            </label>
            {isGraphMode ? (
              <span className="text-[11px] font-medium text-slate-500">Managed by Graph Edges</span>
            ) : null}
          </div>
          <UnitNumericInput
            id="l1-main-run"
            data-testid="input-main-run"
            valueUS={mainRunFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            disabled={isGraphMode}
            onCommitUS={(val) => {
              if (val !== undefined) setMainRunFt(val);
            }}
            minUS={0}
            strictMin
            maxUS={10000}
            unitBadge={lengthUnit}
          />
        </div>

        {/* Control 7: Water Supply Mode */}
        <div data-testid="l1-control-7" className="space-y-2">
          <span id="l1-supply-mode-label" className="block text-sm font-medium text-slate-800">
            Water Supply Mode
          </span>
          <div
            id="l1-supply-mode-group"
            role="radiogroup"
            aria-labelledby="l1-supply-mode-label"
            aria-label="Water Supply Mode"
            data-testid="toggle-supply-mode"
            onKeyDown={handleSupplyModeKeyDown}
            className="grid grid-cols-2 gap-2 rounded-lg bg-slate-100 p-1"
          >
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] per spec
              role="radio"
              aria-checked={supplyMode === "PUMP_AND_TANK"}
              data-testid="supply-mode-pump"
              onClick={() => setSupplyMode("PUMP_AND_TANK")}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                supplyMode === "PUMP_AND_TANK"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Size Fire Pump &amp; Cistern
            </button>
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] per spec
              role="radio"
              aria-checked={supplyMode === "MUNICIPAL"}
              data-testid="supply-mode-municipal"
              onClick={() => setSupplyMode("MUNICIPAL")}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors sm:text-sm ${
                supplyMode === "MUNICIPAL"
                  ? "bg-white text-slate-900 shadow-sm"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Municipal Supply
            </button>
          </div>

          {supplyMode === "MUNICIPAL" ? (
            <div className="space-y-2.5 rounded-md border border-slate-200 bg-slate-50 p-3">
              <div data-testid="l1-conditional-field" className="space-y-1">
                <label htmlFor="l1-municipal-static" className="block text-xs font-medium text-slate-700">
                  Static Pressure P<sub>S</sub> ({pressureUnit})
                </label>
                <UnitNumericInput
                  id="l1-municipal-static"
                  data-testid="input-municipal-static"
                  valueUS={municipalDraft.staticPressurePsi}
                  unitCategory="PRESSURE_PSI"
                  displayUnitSystem={displayUnitSystem}
                  onCommitUS={(val) => setMunicipalField("staticPressurePsi", val)}
                  allowEmpty
                  minUS={0}
                  strictMin
                  maxUS={300}
                  unitBadge={pressureUnit}
                  aria-invalid={municipalDraft.staticPressurePsi === undefined}
                  aria-required="true"
                  placeholder={isSI ? "e.g. 5.86" : "e.g. 85.0"}
                />
              </div>

              <div data-testid="l1-conditional-field" className="space-y-1">
                <label htmlFor="l1-municipal-residual" className="block text-xs font-medium text-slate-700">
                  Residual Pressure P<sub>R</sub> ({pressureUnit})
                </label>
                <UnitNumericInput
                  id="l1-municipal-residual"
                  data-testid="input-municipal-residual"
                  valueUS={municipalDraft.residualPressurePsi}
                  unitCategory="PRESSURE_PSI"
                  displayUnitSystem={displayUnitSystem}
                  onCommitUS={(val) => setMunicipalField("residualPressurePsi", val)}
                  allowEmpty
                  minUS={0}
                  strictMin
                  maxUS={300}
                  unitBadge={pressureUnit}
                  aria-invalid={municipalDraft.residualPressurePsi === undefined}
                  aria-required="true"
                  placeholder={isSI ? "e.g. 4.48" : "e.g. 65.0"}
                />
              </div>

              <div data-testid="l1-conditional-field" className="space-y-1">
                <label htmlFor="l1-municipal-flow" className="block text-xs font-medium text-slate-700">
                  Test Flow Q<sub>F</sub> ({flowUnit})
                </label>
                <UnitNumericInput
                  id="l1-municipal-flow"
                  data-testid="input-municipal-flow"
                  valueUS={municipalDraft.testFlowGpm}
                  unitCategory="FLOW_GPM"
                  displayUnitSystem={displayUnitSystem}
                  onCommitUS={(val) => setMunicipalField("testFlowGpm", val)}
                  allowEmpty
                  minUS={0}
                  strictMin
                  maxUS={20000}
                  displayDecimalsSI={0}
                  displayDecimalsUS={1}
                  unitBadge={flowUnit}
                  aria-invalid={municipalDraft.testFlowGpm === undefined}
                  aria-required="true"
                  placeholder={isSI ? "e.g. 3785" : "e.g. 1000"}
                />
              </div>
            </div>
          ) : null}
        </div>
      </section>

      <RIRROccupancyHelperModal />
    </>
  );
}
