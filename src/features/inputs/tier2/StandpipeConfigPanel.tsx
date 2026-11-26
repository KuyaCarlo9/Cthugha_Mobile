import { useEffect, useState } from "react";
import type { NominalPipeSize } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { UnitNumericInput } from "../UnitNumericInput";

const STANDPIPE_RISER_SIZES: NominalPipeSize[] = ["2", "2-1/2", "3", "4", "6", "8", "10"];

export function StandpipeConfigPanel() {
  const standpipe = useAFSSStore((s) => s.projectInput.standpipe);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setStandpipeConfig = useAFSSStore((s) => s.setStandpipeConfig);

  const isSI = displayUnitSystem === "SI";
  const pressureUnit = isSI ? "bar" : "psi";
  const enabled = Boolean(standpipe?.enabled);
  const count = standpipe?.standpipeCount ?? 1;
  const standpipeClass = standpipe?.standpipeClass ?? "CLASS_I";
  const fullySprinklered = standpipe?.fullySprinklered ?? true;
  const topOutletResidualPsi = standpipe?.topOutletResidualPsi ?? 100;
  const standpipeRiserNominalIn = standpipe?.standpipeRiserNominalIn ?? "4";

  const [countDraft, setCountDraft] = useState<string>(String(count));

  useEffect(() => {
    setCountDraft(String(count));
  }, [count]);

  return (
    <div className="space-y-3">
      <div className="flex items-start gap-2">
        <input
          id="tier2-standpipe-enabled"
          type="checkbox"
          data-testid="checkbox-standpipe-enabled"
          checked={enabled}
          onChange={(e) =>
            setStandpipeConfig({
              enabled: e.target.checked,
              standpipeCount: e.target.checked ? Math.max(1, count) : count,
            })
          }
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <label htmlFor="tier2-standpipe-enabled" className="text-xs font-medium text-slate-800">
          Enable Combined Standpipe System (NFPA 14 / RA 9514 §10.2.6.6)
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="tier2-standpipe-count" className="block text-xs font-medium text-slate-700">
            Standpipe Riser Count (0–20)
          </label>
          <input
            id="tier2-standpipe-count"
            type="text"
            inputMode="numeric"
            data-testid="input-standpipe-count"
            disabled={!enabled}
            value={countDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setCountDraft(raw);
              if (raw.trim() === "") return;
              const parsed = Number.parseInt(raw, 10);
              if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 20) {
                setStandpipeConfig({
                  enabled: enabled || parsed > 0,
                  standpipeCount: parsed,
                });
              }
            }}
            onBlur={() => {
              const parsed = Number.parseInt(countDraft, 10);
              if (Number.isFinite(parsed)) {
                const clamped = Math.max(0, Math.min(20, parsed));
                setStandpipeConfig({
                  enabled: enabled || clamped > 0,
                  standpipeCount: clamped,
                });
                setCountDraft(String(clamped));
              } else {
                setCountDraft(String(count));
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-standpipe-class" className="block text-xs font-medium text-slate-700">
            Standpipe Class
          </label>
          <select
            id="tier2-standpipe-class"
            data-testid="select-standpipe-class"
            disabled={!enabled}
            value={standpipeClass}
            onChange={(e) =>
              setStandpipeConfig({ standpipeClass: e.target.value as "CLASS_I" | "CLASS_III" })
            }
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
          >
            <option value="CLASS_I">Class I (2-1/2&quot; Fire Dept. Connections)</option>
            <option value="CLASS_III">Class III (Combined Class I &amp; II)</option>
          </select>
        </div>
      </div>

      <div className="flex items-start gap-2">
        <input
          id="tier2-standpipe-fully-sprinklered"
          type="checkbox"
          data-testid="checkbox-standpipe-fully-sprinklered"
          disabled={!enabled}
          checked={fullySprinklered}
          onChange={(e) => setStandpipeConfig({ fullySprinklered: e.target.checked })}
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <label htmlFor="tier2-standpipe-fully-sprinklered" className="text-xs font-medium text-slate-700">
          Building Is Fully Sprinklered (NFPA 14 §7.10.1.1.5 cap 1,000 gpm; governs max vs. additive)
        </label>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="tier2-standpipe-residual" className="block text-xs font-medium text-slate-700">
            Top Outlet Min Residual Pressure ({pressureUnit})
          </label>
          <UnitNumericInput
            id="tier2-standpipe-residual"
            data-testid="input-standpipe-residual"
            valueUS={topOutletResidualPsi}
            unitCategory="PRESSURE_PSI"
            displayUnitSystem={displayUnitSystem}
            disabled={!enabled}
            onCommitUS={(val) => {
              if (val !== undefined && val > 0) {
                setStandpipeConfig({ topOutletResidualPsi: val });
              }
            }}
            minUS={10}
            maxUS={175}
            displayDecimalsSI={2}
            displayDecimalsUS={1}
            unitBadge={pressureUnit}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-standpipe-riser-size" className="block text-xs font-medium text-slate-700">
            Standpipe Riser Nominal Size
          </label>
          <select
            id="tier2-standpipe-riser-size"
            data-testid="select-standpipe-riser-size"
            disabled={!enabled}
            value={standpipeRiserNominalIn}
            onChange={(e) =>
              setStandpipeConfig({ standpipeRiserNominalIn: e.target.value as NominalPipeSize })
            }
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900 disabled:bg-slate-100 disabled:text-slate-400"
          >
            {STANDPIPE_RISER_SIZES.map((sz) => (
              <option key={sz} value={sz}>
                {sz}&quot;
              </option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}
