import type { StorageProtectionConfig } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { formatFlow, formatKFactor, formatPressure } from "../../outputs/formatters";
import { UnitNumericInput } from "../UnitNumericInput";

export function StorageProtectionPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setStorageConfig = useAFSSStore((s) => s.setStorageConfig);

  const isSI = displayUnitSystem === "SI";
  const lengthUnit = isSI ? "m" : "ft";
  const cfg: StorageProtectionConfig = projectInput.storageConfig ?? {
    enabled: false,
    protectionMode: "CMDA",
    commodityClass: "CLASS_III",
    arrangement: "SINGLE_DOUBLE_ROW_RACK",
    storageHeightFt: 20,
    ceilingHeightFt: 25,
  };

  const storageDemand = lastResult.payload?.storageDemand;

  return (
    <div data-testid="tier4-panel-storage" className="space-y-3 text-xs text-slate-700">
      <label className="flex items-center gap-2 font-semibold text-slate-900">
        <input
          type="checkbox"
          data-testid="checkbox-storage-enabled"
          checked={cfg.enabled}
          onChange={(e) => setStorageConfig({ ...cfg, enabled: e.target.checked })}
          className="h-4 w-4 rounded border-slate-300 text-sky-700"
        />
        <span>Enable High-Piled / Rack Storage Mode (NFPA 13 Ch. 20–23, &gt; 12 ft up to 45 ft)</span>
      </label>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="t4-storage-mode" className="block font-medium text-slate-700">
            Protection Scheme
          </label>
          <select
            id="t4-storage-mode"
            data-testid="select-storage-mode"
            disabled={!cfg.enabled}
            value={cfg.protectionMode}
            onChange={(e) =>
              setStorageConfig({
                ...cfg,
                protectionMode: e.target.value as StorageProtectionConfig["protectionMode"],
              })
            }
            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
          >
            <option value="CMDA">CMDA (Control Mode Density Area)</option>
            <option value="CMSA">CMSA (Specific Application)</option>
            <option value="ESFR">ESFR (Early Suppression Fast Response)</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="t4-storage-commodity" className="block font-medium text-slate-700">
            Commodity Class
          </label>
          <select
            id="t4-storage-commodity"
            data-testid="select-storage-commodity"
            disabled={!cfg.enabled}
            value={cfg.commodityClass}
            onChange={(e) =>
              setStorageConfig({
                ...cfg,
                commodityClass: e.target.value as StorageProtectionConfig["commodityClass"],
              })
            }
            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
          >
            <option value="CLASS_I_II">Class I – II</option>
            <option value="CLASS_III">Class III</option>
            <option value="CLASS_IV">Class IV</option>
            <option value="GROUP_A_PLASTIC">Group A Expanded / Unexpanded Plastic</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="t4-storage-arrangement" className="block font-medium text-slate-700">
            Storage Arrangement
          </label>
          <select
            id="t4-storage-arrangement"
            data-testid="select-storage-arrangement"
            disabled={!cfg.enabled}
            value={cfg.arrangement}
            onChange={(e) =>
              setStorageConfig({
                ...cfg,
                arrangement: e.target.value as StorageProtectionConfig["arrangement"],
              })
            }
            className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
          >
            <option value="PALLETIZED_SOLID_PILE">Palletized / Solid-Pile</option>
            <option value="SINGLE_DOUBLE_ROW_RACK">Single- / Double-Row Rack</option>
          </select>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="t4-storage-height" className="block font-medium text-slate-700">
            Max Storage Height ({lengthUnit}, max 40 ft / 12.2 m)
          </label>
          <UnitNumericInput
            id="t4-storage-height"
            data-testid="input-storage-height-ft"
            valueUS={cfg.storageHeightFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            disabled={!cfg.enabled}
            minUS={1}
            maxUS={40.05}
            unitBadge={lengthUnit}
            onCommitUS={(val) => {
              if (val !== undefined && val > 0) {
                setStorageConfig({
                  ...cfg,
                  storageHeightFt: Math.min(40, Math.max(1, val)),
                });
              }
            }}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="t4-storage-ceiling" className="block font-medium text-slate-700">
            Roof / Ceiling Height ({lengthUnit}, max 45 ft / 13.7 m)
          </label>
          <UnitNumericInput
            id="t4-storage-ceiling"
            data-testid="input-storage-ceiling-ft"
            valueUS={cfg.ceilingHeightFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            disabled={!cfg.enabled}
            minUS={1}
            maxUS={45}
            unitBadge={lengthUnit}
            onCommitUS={(val) => {
              if (val !== undefined && val > 0) {
                setStorageConfig({
                  ...cfg,
                  ceilingHeightFt: Math.min(45, Math.max(1, val)),
                });
              }
            }}
          />
        </div>
      </div>

      {storageDemand ? (
        <div
          data-testid="storage-demand-summary"
          style={{
            borderRadius: "6px",
            border: "1px solid #6ee7b7",
            backgroundColor: "#ecfdf5",
            color: "#064e3b",
            padding: "10px",
          }}
        >
          <div className="font-semibold">
            Active Storage Design ({storageDemand.protectionMode} · {storageDemand.citation})
          </div>
          <div className="mt-1 grid grid-cols-2 gap-1 sm:grid-cols-4">
            <span>Heads: {storageDemand.operatingHeadsN}</span>
            <span>Min P: {formatPressure(storageDemand.minOperatingPressurePsi, displayUnitSystem)}</span>
            <span>Rec K: {formatKFactor(storageDemand.recommendedKFactor, displayUnitSystem)}</span>
            <span>
              Hose / Dur: {formatFlow(storageDemand.hoseAllowanceGpm, displayUnitSystem)} /{" "}
              {storageDemand.durationMinutes} min
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}
