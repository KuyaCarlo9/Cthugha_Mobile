import type { HighRisePrvConfig, MultiPumpConfig } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { formatFlow, formatPipeNominal, formatPressure } from "../../outputs/formatters";
import { UnitNumericInput } from "../UnitNumericInput";

export function MultiPumpAndPrvPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setMultiPumpConfig = useAFSSStore((s) => s.setMultiPumpConfig);
  const setHighRisePrvConfig = useAFSSStore((s) => s.setHighRisePrvConfig);

  const mp: MultiPumpConfig = projectInput.multiPumpConfig ?? {
    enabled: false,
    dutyPumpCount: 2,
    includeStandbyPump: true,
    driverType: "ELECTRIC",
    voltageVolts: 460,
    pumpEfficiency: 0.78,
  };

  const prv: HighRisePrvConfig = projectInput.highRisePrvConfig ?? {
    enabled: false,
    maxZoneWorkingPressurePsi: 175,
    zoneHeightFt: 150,
  };

  const multiPump = lastResult.payload?.multiPumpSummary;
  const driver = lastResult.payload?.driverSizing;
  const churn = lastResult.payload?.churnReliefSummary;
  const prvZones = lastResult.payload?.prvZoneSchedule;

  return (
    <div data-testid="tier4-panel-multipump" className="space-y-3 text-xs text-slate-700">
      <div className="space-y-2 rounded border border-slate-200 p-2.5">
        <label className="flex items-center gap-2 font-semibold text-slate-900">
          <input
            type="checkbox"
            data-testid="checkbox-multipump-enabled"
            checked={mp.enabled}
            onChange={(e) => setMultiPumpConfig({ ...mp, enabled: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-sky-700"
          />
          <span>Parallel Multi-Pump NFPA 20 Staging (&gt; 5,000 gpm supported)</span>
        </label>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          <div className="space-y-1">
            <label htmlFor="t4-duty-pumps" className="block font-medium text-slate-700">
              Duty Pump Units
            </label>
            <select
              id="t4-duty-pumps"
              data-testid="select-duty-pump-count"
              disabled={!mp.enabled}
              value={mp.dutyPumpCount}
              onChange={(e) =>
                setMultiPumpConfig({
                  ...mp,
                  dutyPumpCount: Number(e.target.value) as 1 | 2 | 3 | 4,
                })
              }
              className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
            >
              <option value={1}>1 Duty Pump</option>
              <option value={2}>2 Parallel Duty Pumps</option>
              <option value={3}>3 Parallel Duty Pumps</option>
              <option value={4}>4 Parallel Duty Pumps</option>
            </select>
          </div>

          <div className="space-y-1">
            <label htmlFor="t4-driver-type" className="block font-medium text-slate-700">
              Driver Type (NFPA 20 Ch. 9/11)
            </label>
            <select
              id="t4-driver-type"
              name="t4DriverType"
              data-testid="select-driver-type"
              disabled={!mp.enabled}
              value={mp.driverType}
              onChange={(e) =>
                setMultiPumpConfig({
                  ...mp,
                  driverType: e.target.value as "ELECTRIC" | "DIESEL",
                })
              }
              className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs disabled:bg-slate-100"
            >
              <option value="ELECTRIC">Electric Motor (460V, NEC Art. 695)</option>
              <option value="DIESEL">Diesel Engine + UL-142 Fuel Tank</option>
            </select>
          </div>

          <label className="flex items-end gap-2 pb-1.5 font-medium text-slate-700">
            <input
              type="checkbox"
              data-testid="checkbox-standby-pump"
              disabled={!mp.enabled}
              checked={mp.includeStandbyPump}
              onChange={(e) => setMultiPumpConfig({ ...mp, includeStandbyPump: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-sky-700"
            />
            <span>Include N+1 Standby Pump</span>
          </label>
        </div>
      </div>

      <div className="space-y-2 rounded border border-slate-200 p-2.5">
        <label className="flex items-center gap-2 font-semibold text-slate-900">
          <input
            type="checkbox"
            data-testid="checkbox-prv-enabled"
            checked={prv.enabled}
            onChange={(e) => setHighRisePrvConfig({ ...prv, enabled: e.target.checked })}
            className="h-4 w-4 rounded border-slate-300 text-sky-700"
          />
          <span>High-Rise Multi-Zone PRV Schedule (NFPA 14 / NFPA 13 ≤ 175 psi Zone Cap)</span>
        </label>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="space-y-1">
            <label htmlFor="t4-prv-max-psi" className="block font-medium text-slate-700">
              Max Zone Working Pressure ({displayUnitSystem === "SI" ? "bar" : "psi"})
            </label>
            <UnitNumericInput
              id="t4-prv-max-psi"
              data-testid="input-prv-max-working-psi"
              valueUS={prv.maxZoneWorkingPressurePsi ?? 175}
              unitCategory="PRESSURE_PSI"
              displayUnitSystem={displayUnitSystem}
              disabled={!prv.enabled}
              minUS={100}
              maxUS={250}
              displayDecimalsSI={2}
              displayDecimalsUS={0}
              onCommitUS={(v) => {
                if (v !== undefined) {
                  setHighRisePrvConfig({
                    ...prv,
                    maxZoneWorkingPressurePsi: Math.max(100, Math.min(250, v)),
                  });
                }
              }}
              className="!px-2 !py-1.5 !text-xs"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="t4-prv-zone-ft" className="block font-medium text-slate-700">
              Zone Vertical Interval ({displayUnitSystem === "SI" ? "m" : "ft"})
            </label>
            <UnitNumericInput
              id="t4-prv-zone-ft"
              data-testid="input-prv-zone-height-ft"
              valueUS={prv.zoneHeightFt ?? 150}
              unitCategory="LENGTH_FT"
              displayUnitSystem={displayUnitSystem}
              disabled={!prv.enabled}
              minUS={30}
              maxUS={500}
              displayDecimalsSI={1}
              displayDecimalsUS={0}
              onCommitUS={(v) => {
                if (v !== undefined) {
                  setHighRisePrvConfig({
                    ...prv,
                    zoneHeightFt: Math.max(30, Math.min(500, v)),
                  });
                }
              }}
              className="!px-2 !py-1.5 !text-xs"
            />
          </div>
        </div>
      </div>

      {driver || churn || multiPump || (prvZones && prvZones.length > 0) ? (
        <div
          data-testid="multipump-prv-summary"
          className="space-y-1.5 rounded border border-slate-200 bg-slate-50 p-2.5"
        >
          {multiPump ? (
            <div>
              <strong>Multi-Pump Array:</strong> {multiPump.dutyPumpCount} duty + {multiPump.standbyPumpCount}{" "}
              standby @ {formatFlow(multiPump.perPumpRatedFlowGpm, displayUnitSystem)} each (Total{" "}
              {formatFlow(multiPump.totalRatedFlowGpm, displayUnitSystem)}, Suc/Disch{" "}
              {formatPipeNominal(multiPump.minSuctionPipePerPumpIn, displayUnitSystem)} /{" "}
              {formatPipeNominal(multiPump.minDischargePipePerPumpIn, displayUnitSystem)})
            </div>
          ) : null}
          {driver ? (
            <div>
              <strong>Driver Sizing ({driver.driverType}):</strong> {driver.brakeHorsepowerPerPump.toFixed(1)}{" "}
              BHP/pump
              {driver.driverType === "ELECTRIC"
                ? ` · ${(driver.motorKwPerPump ?? 0).toFixed(1)} kW · ${(driver.fullLoadAmpsPerPump ?? 0).toFixed(1)} A @ 460V · LRC ${(driver.lockedRotorKvaPerPump ?? 0).toFixed(1)} kVA`
                : ` · UL-142 Tank ${(driver.totalDieselFuelTankGal ?? 0).toFixed(1)} gal total`}
            </div>
          ) : null}
          {churn ? (
            <div>
              <strong>Churn &amp; Relief:</strong> Churn Discharge{" "}
              {formatPressure(churn.churnTotalDischargePsi, displayUnitSystem)} · Circulation Relief{" "}
              {formatFlow(churn.thermalCirculationReliefGpm, displayUnitSystem)} · Main Relief{" "}
              {churn.reliefValveRequired
                ? `REQUIRED (${formatPipeNominal(churn.reliefValveNominalIn ?? "2", displayUnitSystem)})`
                : "Not required (≤ 175 psi)"}
            </div>
          ) : null}
          {prvZones && prvZones.length > 0 ? (
            <div>
              <strong>High-Rise PRV Zones ({prvZones.length}):</strong>{" "}
              {prvZones
                .map(
                  (z) =>
                    `${z.label}: Base ${formatPressure(z.staticPressureAtBasePsi, displayUnitSystem)}${
                      z.prvRequired ? ` → PRV @ ${z.prvSetOutletPsi.toFixed(0)} psi` : " (Direct)"
                    }`,
                )
                .join(" | ")}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
