import { useState } from "react";
import fluidsCatalog from "../../../data/catalogs/fluids.json";
import { GAL_TO_L } from "../../../engine/units";
import type { FluidPresetId } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";

const PRESET_ORDER: FluidPresetId[] = [
  "WATER_68F",
  "PROPYLENE_GLYCOL_38PCT_20F",
  "GLYCERIN_48PCT_20F",
  "CUSTOM",
];

// 1 lb/ft^3 = 16.01846337396014 kg/m^3
const LB_FT3_TO_KG_M3 = 0.45359237 / (0.3048 * 0.3048 * 0.3048);

function formatVolumeValue(gal: number, isSI: boolean): string {
  if (!Number.isFinite(gal)) return "0";
  const display = isSI ? gal * GAL_TO_L : gal;
  return String(Number(display.toFixed(isSI ? 1 : 1)));
}

function formatDensityValue(lbPerFt3: number, isSI: boolean): string {
  if (!Number.isFinite(lbPerFt3)) return "";
  const display = isSI ? lbPerFt3 * LB_FT3_TO_KG_M3 : lbPerFt3;
  return String(Number(display.toFixed(isSI ? 1 : 2)));
}

export function FluidDarcyPvPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setFrictionModel = useAFSSStore((s) => s.setFrictionModel);
  const setIncludeVelocityPressure = useAFSSStore((s) => s.setIncludeVelocityPressure);
  const setFluidPreset = useAFSSStore((s) => s.setFluidPreset);
  const setFluidCustom = useAFSSStore((s) => s.setFluidCustom);

  const isSI = displayUnitSystem === "SI";
  const volumeUnit = isSI ? "L" : "gal";
  const densityUnit = isSI ? "kg/m³" : "lb/ft³";

  const presetId: FluidPresetId =
    projectInput.fluid?.presetId ?? (projectInput.fluid?.fluidType === "CUSTOM" ? "CUSTOM" : "WATER_68F");
  const antifreezeVolumeGal = projectInput.fluid?.antifreezeVolumeGal ?? 0;
  const densityLbPerFt3 = projectInput.fluid?.densityLbPerFt3 ?? 62.4;
  const dynamicViscosityCp = projectInput.fluid?.dynamicViscosityCp ?? 1.0;

  const [volFocused, setVolFocused] = useState(false);
  const [volDraft, setVolDraft] = useState("");
  const [densFocused, setDensFocused] = useState(false);
  const [densDraft, setDensDraft] = useState("");
  const [viscFocused, setViscFocused] = useState(false);
  const [viscDraft, setViscDraft] = useState("");

  const syncedVol = formatVolumeValue(antifreezeVolumeGal, isSI);
  const syncedDens = formatDensityValue(densityLbPerFt3, isSI);
  const syncedVisc = String(Number(dynamicViscosityCp.toFixed(2)));

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="tier2-friction-model" className="block text-xs font-medium text-slate-700">
            Friction Loss Model
          </label>
          <select
            id="tier2-friction-model"
            data-testid="select-friction-model"
            value={projectInput.frictionModel}
            onChange={(e) => setFrictionModel(e.target.value as "hazen-williams" | "darcy-weisbach")}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
          >
            <option value="hazen-williams">Hazen-Williams (Water)</option>
            <option value="darcy-weisbach">Darcy-Weisbach (Colebrook-White / Antifreeze)</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-fluid-preset" className="block text-xs font-medium text-slate-700">
            Fluid / Antifreeze Preset
          </label>
          <select
            id="tier2-fluid-preset"
            data-testid="select-fluid-preset"
            value={presetId}
            onChange={(e) => setFluidPreset(e.target.value as FluidPresetId)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
          >
            {PRESET_ORDER.map((id) => (
              <option key={id} value={id}>
                {fluidsCatalog.presets[id].label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="tier2-antifreeze-volume" className="block text-xs font-medium text-slate-700">
          Antifreeze System Volume ({volumeUnit})
        </label>
        <div className="relative flex w-full items-center">
          <input
            id="tier2-antifreeze-volume"
            type="text"
            inputMode="decimal"
            data-testid="input-antifreeze-volume"
            value={volFocused ? volDraft : syncedVol}
            onFocus={() => {
              setVolDraft(syncedVol);
              setVolFocused(true);
            }}
            onChange={(e) => {
              const raw = e.target.value;
              setVolDraft(raw);
              const parsed = Number(raw.trim());
              if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 0) {
                const gal = isSI ? parsed / GAL_TO_L : parsed;
                if (gal <= 50000) {
                  setFluidCustom({ antifreezeVolumeGal: gal });
                }
              }
            }}
            onBlur={() => setVolFocused(false)}
            className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 pr-12 text-sm text-slate-900 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
          <span className="pointer-events-none absolute right-2.5 text-xs font-medium text-slate-500">
            {volumeUnit}
          </span>
        </div>
        <p className="text-[11px] text-slate-500">
          NFPA 13 §28.2.2.1.3 requires Darcy-Weisbach when antifreeze volume exceeds 40 gal (151.4 L).
        </p>
      </div>

      {presetId === "CUSTOM" ? (
        <div className="grid grid-cols-1 gap-3 rounded-md border border-slate-200 bg-slate-50 p-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="tier2-fluid-density" className="block text-xs font-medium text-slate-700">
              Fluid Density ({densityUnit})
            </label>
            <div className="relative flex w-full items-center">
              <input
                id="tier2-fluid-density"
                type="text"
                inputMode="decimal"
                data-testid="input-fluid-density"
                value={densFocused ? densDraft : syncedDens}
                onFocus={() => {
                  setDensDraft(syncedDens);
                  setDensFocused(true);
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  setDensDraft(raw);
                  const parsed = Number(raw.trim());
                  if (raw.trim() !== "" && Number.isFinite(parsed) && parsed > 0) {
                    const lbFt3 = isSI ? parsed / LB_FT3_TO_KG_M3 : parsed;
                    if (lbFt3 >= 1 && lbFt3 <= 150) {
                      setFluidCustom({ presetId: "CUSTOM", fluidType: "CUSTOM", densityLbPerFt3: lbFt3 });
                    }
                  }
                }}
                onBlur={() => setDensFocused(false)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 pr-14 text-sm text-slate-900"
              />
              <span className="pointer-events-none absolute right-2.5 text-xs font-medium text-slate-500">
                {densityUnit}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="tier2-fluid-viscosity" className="block text-xs font-medium text-slate-700">
              Dynamic Viscosity (cP)
            </label>
            <div className="relative flex w-full items-center">
              <input
                id="tier2-fluid-viscosity"
                type="text"
                inputMode="decimal"
                data-testid="input-fluid-viscosity"
                value={viscFocused ? viscDraft : syncedVisc}
                onFocus={() => {
                  setViscDraft(syncedVisc);
                  setViscFocused(true);
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  setViscDraft(raw);
                  const parsed = Number(raw.trim());
                  if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 0.1 && parsed <= 500) {
                    setFluidCustom({ presetId: "CUSTOM", fluidType: "CUSTOM", dynamicViscosityCp: parsed });
                  }
                }}
                onBlur={() => setViscFocused(false)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-1.5 pr-10 text-sm text-slate-900"
              />
              <span className="pointer-events-none absolute right-2.5 text-xs font-medium text-slate-500">
                cP
              </span>
            </div>
          </div>
        </div>
      ) : null}

      <div className="flex items-start gap-2 pt-1">
        <input
          id="tier2-velocity-pressure"
          type="checkbox"
          data-testid="checkbox-velocity-pressure"
          checked={projectInput.includeVelocityPressure}
          onChange={(e) => setIncludeVelocityPressure(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <label htmlFor="tier2-velocity-pressure" className="text-xs font-medium text-slate-800">
          Include Velocity Pressure P<sub>v</sub> (NFPA 13 §28.2.3: P<sub>n</sub> = P<sub>t</sub> &minus; P
          <sub>v</sub>)
        </label>
      </div>
    </div>
  );
}
