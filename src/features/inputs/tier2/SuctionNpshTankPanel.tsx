import { ftToM } from "../../../engine/units";
import type { Nfpa20NominalPipeSize } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { UnitNumericInput } from "../UnitNumericInput";

const NFPA20_SUCTION_SIZES: Nfpa20NominalPipeSize[] = [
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
];

const DEFAULT_TANK_DEPTH_FT = 3.0 / 0.3048;

export function SuctionNpshTankPanel() {
  const suction = useAFSSStore((s) => s.projectInput.suction);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setSuctionConfig = useAFSSStore((s) => s.setSuctionConfig);

  const isSI = displayUnitSystem === "SI";
  const lengthUnit = isSI ? "m" : "ft";

  const staticLiftFt = suction?.staticLiftFt ?? 4;
  const suctionPipeLengthFt = suction?.suctionPipeLengthFt ?? 25;
  const suctionNominalIn = suction?.suctionNominalIn ?? "";
  const npshRequiredFtOverride = suction?.npshRequiredFtOverride;
  const tankAspectRatio = suction?.tankAspectRatio ?? 2.0;
  const tankEffectiveDepthFt = suction?.tankEffectiveDepthFt ?? DEFAULT_TANK_DEPTH_FT;
  const tankFreeboardPct = suction?.tankFreeboardPct ?? 10;

  const cistern = lastResult.payload?.cisternDimensions;
  const npsh = lastResult.payload?.npshEvaluation;

  const fmtDim = (ft: number) => (isSI ? `${ftToM(ft).toFixed(2)} m` : `${ft.toFixed(1)} ft`);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-800">
          NFPA 20 Suction / NPSHa &amp; NFPA 22 Concrete Cistern Geometry
        </span>
        <button
          type="button"
          data-testid="btn-reset-suction"
          disabled={suction === undefined}
          onClick={() => setSuctionConfig(undefined)}
          className="bg-white text-xs font-medium text-blue-700 hover:underline disabled:text-slate-500 disabled:no-underline"
        >
          Reset Defaults
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="tier2-suction-static-lift" className="block text-xs font-medium text-slate-700">
            Static Suction Head / Lift ({lengthUnit})
          </label>
          <UnitNumericInput
            id="tier2-suction-static-lift"
            data-testid="input-suction-static-lift"
            valueUS={staticLiftFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            onCommitUS={(val) => {
              if (val !== undefined) {
                setSuctionConfig({ staticLiftFt: val });
              }
            }}
            minUS={-30}
            maxUS={150}
            displayDecimalsSI={2}
            displayDecimalsUS={1}
            unitBadge={lengthUnit}
          />
          <p className="text-[11px] text-slate-500">Positive = flooded suction; negative = suction lift.</p>
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-suction-length" className="block text-xs font-medium text-slate-700">
            Suction Pipe Length ({lengthUnit})
          </label>
          <UnitNumericInput
            id="tier2-suction-length"
            data-testid="input-suction-length"
            valueUS={suctionPipeLengthFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            onCommitUS={(val) => {
              if (val !== undefined && val > 0) {
                setSuctionConfig({ suctionPipeLengthFt: val });
              }
            }}
            minUS={0.5}
            maxUS={500}
            displayDecimalsSI={2}
            displayDecimalsUS={1}
            unitBadge={lengthUnit}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="tier2-suction-nominal" className="block text-xs font-medium text-slate-700">
            Suction Header Size
          </label>
          <select
            id="tier2-suction-nominal"
            data-testid="select-suction-nominal"
            value={suctionNominalIn}
            onChange={(e) =>
              setSuctionConfig({
                suctionNominalIn: e.target.value ? (e.target.value as Nfpa20NominalPipeSize) : undefined,
              })
            }
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
          >
            <option value="">Auto (NFPA 20 Table 4.22(a) / V ≤ 15 ft/s)</option>
            {NFPA20_SUCTION_SIZES.map((sz) => (
              <option key={sz} value={sz}>
                {sz}&quot;
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-npshr-override" className="block text-xs font-medium text-slate-700">
            Pump NPSHr Override ({lengthUnit})
          </label>
          <UnitNumericInput
            id="tier2-npshr-override"
            data-testid="input-npshr-override"
            valueUS={npshRequiredFtOverride}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            onCommitUS={(val) => setSuctionConfig({ npshRequiredFtOverride: val })}
            allowEmpty
            minUS={0.1}
            strictMin
            maxUS={60}
            displayDecimalsSI={2}
            displayDecimalsUS={1}
            unitBadge={lengthUnit}
            placeholder="Auto (NFPA 20 Generic)"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="space-y-1">
          <label htmlFor="tier2-tank-aspect" className="block text-xs font-medium text-slate-700">
            Cistern L:W Ratio
          </label>
          <UnitNumericInput
            id="tier2-tank-aspect"
            data-testid="input-tank-aspect-ratio"
            valueUS={tankAspectRatio}
            unitCategory="MULTIPLIER"
            displayUnitSystem={displayUnitSystem}
            onCommitUS={(val) => {
              if (val !== undefined) {
                setSuctionConfig({ tankAspectRatio: val });
              }
            }}
            minUS={1.0}
            maxUS={5.0}
            displayDecimalsSI={2}
            displayDecimalsUS={2}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-tank-depth" className="block text-xs font-medium text-slate-700">
            Effective Depth H ({lengthUnit})
          </label>
          <UnitNumericInput
            id="tier2-tank-depth"
            data-testid="input-tank-depth"
            valueUS={tankEffectiveDepthFt}
            unitCategory="LENGTH_FT"
            displayUnitSystem={displayUnitSystem}
            onCommitUS={(val) => {
              if (val !== undefined && val > 0) {
                setSuctionConfig({ tankEffectiveDepthFt: val });
              }
            }}
            minUS={1.0}
            maxUS={50.0}
            displayDecimalsSI={2}
            displayDecimalsUS={1}
            unitBadge={lengthUnit}
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-tank-freeboard" className="block text-xs font-medium text-slate-700">
            Freeboard (%)
          </label>
          <UnitNumericInput
            id="tier2-tank-freeboard"
            data-testid="input-tank-freeboard"
            valueUS={tankFreeboardPct}
            unitCategory="MULTIPLIER"
            displayUnitSystem={displayUnitSystem}
            onCommitUS={(val) => {
              if (val !== undefined) {
                setSuctionConfig({ tankFreeboardPct: val });
              }
            }}
            minUS={0}
            maxUS={50}
            displayDecimalsSI={1}
            displayDecimalsUS={1}
            unitBadge="%"
          />
        </div>
      </div>

      {cistern || npsh ? (
        <div
          data-testid="tier2-suction-cistern-summary"
          className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-700 space-y-1"
        >
          {cistern ? (
            <div>
              <strong>NFPA 22 Cistern Dimensions:</strong> L {fmtDim(cistern.lengthFt)} × W{" "}
              {fmtDim(cistern.widthFt)} × H<sub>eff</sub> {fmtDim(cistern.effectiveDepthFt)} (Total depth{" "}
              {fmtDim(cistern.totalDepthFt)}, Vortex plate ≥{" "}
              {isSI
                ? `${(cistern.vortexPlateMinWidthIn * 25.4).toFixed(0)} mm`
                : `${cistern.vortexPlateMinWidthIn.toFixed(1)} in`}
              )
            </div>
          ) : null}
          {npsh ? (
            <div>
              <strong>NPSH Check (@ 150%):</strong> NPSHa {fmtDim(npsh.npshAvailableFt)} vs. NPSHr{" "}
              {fmtDim(npsh.npshRequiredFt)} (Margin {fmtDim(npsh.npshMarginFt)} —{" "}
              {npsh.cavitationRisk ? "CAVITATION RISK" : "OK"})
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
