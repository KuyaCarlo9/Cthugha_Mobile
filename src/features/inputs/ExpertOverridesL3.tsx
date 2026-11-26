import type { NominalPipeSize } from "../../schema/afss.schema";
import { useAFSSStore } from "../../store/useAFSSStore";
import { UnitNumericInput } from "./UnitNumericInput";

const BRANCH_SIZES: NominalPipeSize[] = ["1", "1-1/4", "1-1/2", "2", "2-1/2"];
const CROSS_MAIN_SIZES: NominalPipeSize[] = ["1-1/2", "2", "2-1/2", "3", "4", "6", "8"];
const FEED_AND_RISER_SIZES: NominalPipeSize[] = ["2", "2-1/2", "3", "4", "6", "8", "10"];

function formatPipeOptionLabel(nominalIn: NominalPipeSize, isSI: boolean): string {
  const dnMap: Record<NominalPipeSize, number> = {
    "1": 25,
    "1-1/4": 32,
    "1-1/2": 40,
    "2": 50,
    "2-1/2": 65,
    "3": 80,
    "4": 100,
    "6": 150,
    "8": 200,
    "10": 250,
  };
  return isSI ? `DN${dnMap[nominalIn]} (${nominalIn} in.)` : `${nominalIn}" (DN${dnMap[nominalIn]})`;
}

export function ExpertOverridesL3() {
  const isL3Open = useAFSSStore((s) => s.isL3ExpertOpen);
  const setL3ExpertOpen = useAFSSStore((s) => s.setL3ExpertOpen);

  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);

  const setPipeGroupOverride = useAFSSStore((s) => s.setPipeGroupOverride);
  const setCFactorOverride = useAFSSStore((s) => s.setCFactorOverride);
  const setListedNitrogenGenerator98Pct = useAFSSStore((s) => s.setListedNitrogenGenerator98Pct);
  const setVelocityCautionFtPerSec = useAFSSStore((s) => s.setVelocityCautionFtPerSec);
  const setVelocityCriticalFtPerSec = useAFSSStore((s) => s.setVelocityCriticalFtPerSec);

  const isSI = displayUnitSystem === "SI";
  const velUnit = isSI ? "m/s" : "ft/s";
  const isCpvc = projectInput.pipeMaterialId === "CPVC_SDR13_5";
  const isNitrogenEligible = projectInput.systemType === "dry" && !isCpvc;

  const isGraphMode = projectInput.network.kind === "graph";
  const pipeOverrides =
    projectInput.network.kind === "idealized-tree" ? projectInput.network.pipeGroupOverrides : {};

  const isCautionOverridden = Math.abs(projectInput.heuristics.velocityCautionFtPerSec - 20.0) > 1e-6;
  const isCriticalOverridden = Math.abs(projectInput.heuristics.velocityCriticalFtPerSec - 32.0) > 1e-6;

  const isSizeDisabledForCpvc = (size: NominalPipeSize) =>
    isCpvc && (size === "4" || size === "6" || size === "8" || size === "10");

  return (
    <section className="mt-4 rounded-lg border border-slate-200 bg-slate-50">
      <button
        type="button"
        data-testid="input-level-3-section"
        aria-expanded={isL3Open}
        onClick={() => setL3ExpertOpen(!isL3Open)}
        className="flex w-full items-center justify-between px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-700 hover:bg-slate-100"
      >
        <span data-testid="toggle-l3-section">
          Expert Overrides (Pipe Sizes, C-Factor &amp; Velocity Limits)
        </span>
        <span className="text-slate-500">{isL3Open ? "Hide" : "Show"}</span>
      </button>

      {isL3Open ? (
        <div className="space-y-3 border-t border-slate-200 p-3">
          {isGraphMode ? (
            <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-600">
              Pipe group overrides apply only to Idealized Tree mode; edit segment sizes in the Graph DAG
              table or 2.5D Canvas Inspector.
            </div>
          ) : null}
          {/* Branch Line Nominal Size Override */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="l3-override-branch" className="text-xs font-medium text-slate-700">
                Branch Line Nominal Size Override
              </label>
              <button
                type="button"
                aria-label="Reset Branch Line Nominal Size Override"
                data-testid="reset-override-branch"
                disabled={isGraphMode || pipeOverrides.branchNominalIn === undefined}
                onClick={() => setPipeGroupOverride("branchNominalIn", undefined)}
                className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Reset
              </button>
            </div>
            <select
              id="l3-override-branch"
              name="l3OverrideBranch"
              data-testid="select-override-branch"
              disabled={isGraphMode}
              value={pipeOverrides.branchNominalIn ?? ""}
              onChange={(e) =>
                setPipeGroupOverride(
                  "branchNominalIn",
                  e.target.value ? (e.target.value as NominalPipeSize) : undefined,
                )
              }
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="">Auto (NFPA 13 Pipe Schedule / V ≤ 20 ft/s)</option>
              {BRANCH_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {formatPipeOptionLabel(sz, isSI)}
                </option>
              ))}
            </select>
          </div>

          {/* Cross Main Nominal Size Override */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="l3-override-cross-main" className="text-xs font-medium text-slate-700">
                Cross Main Nominal Size Override
              </label>
              <button
                type="button"
                aria-label="Reset Cross Main Nominal Size Override"
                data-testid="reset-override-cross-main"
                disabled={isGraphMode || pipeOverrides.crossMainNominalIn === undefined}
                onClick={() => setPipeGroupOverride("crossMainNominalIn", undefined)}
                className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Reset
              </button>
            </div>
            <select
              id="l3-override-cross-main"
              name="l3OverrideCrossMain"
              data-testid="select-override-cross-main"
              disabled={isGraphMode}
              value={pipeOverrides.crossMainNominalIn ?? ""}
              onChange={(e) =>
                setPipeGroupOverride(
                  "crossMainNominalIn",
                  e.target.value ? (e.target.value as NominalPipeSize) : undefined,
                )
              }
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="">Auto (Seeded V ≤ 12 ft/s)</option>
              {CROSS_MAIN_SIZES.map((sz) => (
                <option key={sz} value={sz} disabled={isSizeDisabledForCpvc(sz)}>
                  {formatPipeOptionLabel(sz, isSI)}
                  {isSizeDisabledForCpvc(sz) ? " — N/A for CPVC" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Feed Main Nominal Size Override */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="l3-override-feed-main" className="text-xs font-medium text-slate-700">
                Feed Main Nominal Size Override
              </label>
              <button
                type="button"
                aria-label="Reset Feed Main Nominal Size Override"
                data-testid="reset-override-feed-main"
                disabled={isGraphMode || pipeOverrides.feedMainNominalIn === undefined}
                onClick={() => setPipeGroupOverride("feedMainNominalIn", undefined)}
                className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Reset
              </button>
            </div>
            <select
              id="l3-override-feed-main"
              name="l3OverrideFeedMain"
              data-testid="select-override-feed-main"
              disabled={isGraphMode}
              value={pipeOverrides.feedMainNominalIn ?? ""}
              onChange={(e) =>
                setPipeGroupOverride(
                  "feedMainNominalIn",
                  e.target.value ? (e.target.value as NominalPipeSize) : undefined,
                )
              }
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="">Auto (Seeded V ≤ 10 ft/s)</option>
              {FEED_AND_RISER_SIZES.map((sz) => (
                <option key={sz} value={sz} disabled={isSizeDisabledForCpvc(sz)}>
                  {formatPipeOptionLabel(sz, isSI)}
                  {isSizeDisabledForCpvc(sz) ? " — N/A for CPVC" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* System Riser Nominal Size Override */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="l3-override-riser" className="text-xs font-medium text-slate-700">
                System Riser Nominal Size Override
              </label>
              <button
                type="button"
                aria-label="Reset System Riser Nominal Size Override"
                data-testid="reset-override-riser"
                disabled={isGraphMode || pipeOverrides.riserNominalIn === undefined}
                onClick={() => setPipeGroupOverride("riserNominalIn", undefined)}
                className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Reset
              </button>
            </div>
            <select
              id="l3-override-riser"
              name="l3OverrideRiser"
              data-testid="select-override-riser"
              disabled={isGraphMode}
              value={pipeOverrides.riserNominalIn ?? ""}
              onChange={(e) =>
                setPipeGroupOverride(
                  "riserNominalIn",
                  e.target.value ? (e.target.value as NominalPipeSize) : undefined,
                )
              }
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="">Auto (Seeded V ≤ 10 ft/s)</option>
              {FEED_AND_RISER_SIZES.map((sz) => (
                <option key={sz} value={sz} disabled={isSizeDisabledForCpvc(sz)}>
                  {formatPipeOptionLabel(sz, isSI)}
                  {isSizeDisabledForCpvc(sz) ? " — N/A for CPVC" : ""}
                </option>
              ))}
            </select>
          </div>

          {/* Custom Hazen-Williams C-Factor Override */}
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <label htmlFor="l3-override-c-factor" className="text-xs font-medium text-slate-700">
                Hazen-Williams C-Factor Override (60–160)
              </label>
              <button
                type="button"
                aria-label="Reset Hazen-Williams C-Factor Override"
                data-testid="reset-c-factor"
                disabled={projectInput.cFactorOverride === undefined}
                onClick={() => setCFactorOverride(undefined)}
                className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
              >
                Reset
              </button>
            </div>
            <UnitNumericInput
              id="l3-override-c-factor"
              data-testid="input-override-c-factor"
              valueUS={projectInput.cFactorOverride}
              unitCategory="MULTIPLIER"
              displayUnitSystem={displayUnitSystem}
              onCommitUS={(val) => {
                if (val === undefined) {
                  setCFactorOverride(undefined);
                } else {
                  setCFactorOverride(Math.round(val));
                }
              }}
              allowEmpty
              minUS={60}
              maxUS={160}
              displayDecimalsSI={0}
              displayDecimalsUS={0}
              placeholder="Auto (from Material & Wet/Dry)"
            />
          </div>

          {/* 98% Nitrogen Generator */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="flex items-start gap-2">
              <input
                id="l3-nitrogen-98"
                name="l3Nitrogen98"
                type="checkbox"
                data-testid="checkbox-nitrogen-98"
                checked={projectInput.hasListedNitrogenGenerator98Pct}
                disabled={!isNitrogenEligible}
                onChange={(e) => setListedNitrogenGenerator98Pct(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 disabled:opacity-50"
              />
              <label
                htmlFor="l3-nitrogen-98"
                className={`text-xs font-medium ${isNitrogenEligible ? "text-slate-800" : "text-slate-400"}`}
              >
                Listed 98% Nitrogen Generator (Dry Steel C = 120)
              </label>
            </div>
            <button
              type="button"
              aria-label="Reset Listed 98% Nitrogen Generator"
              data-testid="reset-nitrogen-98"
              disabled={!projectInput.hasListedNitrogenGenerator98Pct}
              onClick={() => setListedNitrogenGenerator98Pct(false)}
              className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
            >
              Reset
            </button>
          </div>

          {/* Velocity Advisory Thresholds */}
          <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="l3-velocity-caution" className="text-xs font-medium text-slate-700">
                  Velocity Caution ({velUnit})
                </label>
                <button
                  type="button"
                  aria-label="Reset Velocity Caution"
                  data-testid="reset-velocity-caution"
                  disabled={!isCautionOverridden}
                  onClick={() => setVelocityCautionFtPerSec(20.0)}
                  className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                >
                  Reset
                </button>
              </div>
              <UnitNumericInput
                id="l3-velocity-caution"
                data-testid="input-velocity-caution"
                valueUS={projectInput.heuristics.velocityCautionFtPerSec}
                unitCategory="VELOCITY_FPS"
                displayUnitSystem={displayUnitSystem}
                onCommitUS={(val) => {
                  if (val !== undefined) setVelocityCautionFtPerSec(val);
                }}
                minUS={1}
                displayDecimalsSI={2}
                displayDecimalsUS={1}
                unitBadge={velUnit}
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="l3-velocity-critical" className="text-xs font-medium text-slate-700">
                  Velocity Critical ({velUnit})
                </label>
                <button
                  type="button"
                  aria-label="Reset Velocity Critical"
                  data-testid="reset-velocity-critical"
                  disabled={!isCriticalOverridden}
                  onClick={() => setVelocityCriticalFtPerSec(32.0)}
                  className="text-xs font-medium text-blue-600 hover:underline disabled:text-slate-400 disabled:no-underline"
                >
                  Reset
                </button>
              </div>
              <UnitNumericInput
                id="l3-velocity-critical"
                data-testid="input-velocity-critical"
                valueUS={projectInput.heuristics.velocityCriticalFtPerSec}
                unitCategory="VELOCITY_FPS"
                displayUnitSystem={displayUnitSystem}
                onCommitUS={(val) => {
                  if (val !== undefined) setVelocityCriticalFtPerSec(val);
                }}
                minUS={1}
                displayDecimalsSI={2}
                displayDecimalsUS={1}
                unitBadge={velUnit}
              />
            </div>
          </div>

          <div className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-500">
            Standards Edition Pin: NFPA 13 (2022) / NFPA 20 (2022) / NFPA 22 (2023) / RA 9514 RIRR (2019)
          </div>
        </div>
      ) : null}
    </section>
  );
}
