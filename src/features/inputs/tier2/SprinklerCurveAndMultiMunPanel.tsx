import { useEffect, useState } from "react";
import type { SprinklerCurveMode } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { UnitNumericInput } from "../UnitNumericInput";

export function SprinklerCurveAndMultiMunPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const supplyMode = useAFSSStore((s) => s.supplyMode);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);

  const setSprinklerCurveMode = useAFSSStore((s) => s.setSprinklerCurveMode);
  const setResidentialCompartmentHeads = useAFSSStore((s) => s.setResidentialCompartmentHeads);
  const setAdditionalFlowTests = useAFSSStore((s) => s.setAdditionalFlowTests);
  const addAdditionalFlowTest = useAFSSStore((s) => s.addAdditionalFlowTest);
  const removeAdditionalFlowTest = useAFSSStore((s) => s.removeAdditionalFlowTest);

  const isSI = displayUnitSystem === "SI";
  const pressureUnit = isSI ? "bar" : "psi";
  const flowUnit = isSI ? "L/min" : "gpm";

  const curveMode: SprinklerCurveMode = projectInput.sprinklerCurveMode ?? "STANDARD_SPRAY";
  const residentialHeads = projectInput.residentialCompartmentHeads ?? 4;
  const [headsDraft, setHeadsDraft] = useState<string>(String(residentialHeads));

  useEffect(() => {
    setHeadsDraft(String(residentialHeads));
  }, [residentialHeads]);
  const additionalTests =
    projectInput.supply.mode === "MUNICIPAL" ? (projectInput.supply.additionalFlowTests ?? []) : [];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="tier2-sprinkler-curve-mode" className="block text-xs font-medium text-slate-700">
            Sprinkler Curve Mode
          </label>
          <select
            id="tier2-sprinkler-curve-mode"
            data-testid="select-sprinkler-curve-mode"
            value={curveMode}
            onChange={(e) => setSprinklerCurveMode(e.target.value as SprinklerCurveMode)}
            className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
          >
            <option value="STANDARD_SPRAY">Standard Spray (NFPA 13 §19.2)</option>
            <option value="EXTENDED_COVERAGE">Extended Coverage (EC up to 20×20 ft)</option>
            <option value="RESIDENTIAL">Residential Compartment (NFPA 13 §19.4)</option>
          </select>
        </div>

        <div className="space-y-1">
          <label htmlFor="tier2-residential-heads" className="block text-xs font-medium text-slate-700">
            Residential Compartment Heads (1–4)
          </label>
          <input
            id="tier2-residential-heads"
            type="text"
            inputMode="numeric"
            data-testid="input-residential-heads"
            disabled={curveMode !== "RESIDENTIAL"}
            value={headsDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setHeadsDraft(raw);
              if (raw.trim() === "") return;
              const parsed = Number.parseInt(raw, 10);
              if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 4) {
                setResidentialCompartmentHeads(parsed);
              }
            }}
            onBlur={() => {
              const parsed = Number.parseInt(headsDraft, 10);
              if (Number.isFinite(parsed)) {
                const clamped = Math.max(1, Math.min(4, parsed));
                setResidentialCompartmentHeads(clamped);
                setHeadsDraft(String(clamped));
              } else {
                setHeadsDraft(String(residentialHeads));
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
      </div>

      {/* Multi-Test Municipal Flow Tests Editor */}
      <div className="space-y-2 rounded-md border border-slate-200 p-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-800">
            Additional Municipal Flow Tests (Lower-Envelope Curve)
          </span>
          <button
            type="button"
            data-testid="btn-add-municipal-test"
            disabled={supplyMode !== "MUNICIPAL"}
            onClick={() =>
              addAdditionalFlowTest({
                staticPressurePsi: 70,
                residualPressurePsi: 50,
                testFlowGpm: 800,
              })
            }
            className="rounded-md border border-blue-600 bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500"
          >
            Add Flow Test
          </button>
        </div>

        {supplyMode !== "MUNICIPAL" ? (
          <p className="text-[11px] text-slate-500">
            Switch Water Supply Mode to Municipal Supply in Primary Inputs to add extra hydrant flow tests.
          </p>
        ) : additionalTests.length === 0 ? (
          <p className="text-[11px] text-slate-500">
            Only the primary municipal flow test is active. Click &ldquo;Add Flow Test&rdquo; to evaluate a
            conservative lower-envelope supply curve.
          </p>
        ) : (
          <div className="space-y-2">
            {additionalTests.map((test, idx) => (
              <div
                key={idx}
                className="grid grid-cols-1 items-end gap-2 rounded border border-slate-200 bg-slate-50 p-2 sm:grid-cols-4"
              >
                <div className="space-y-1">
                  <label
                    htmlFor={`tier2-extra-mun-static-${idx}`}
                    className="block text-[11px] font-medium text-slate-700"
                  >
                    Static P<sub>S</sub> ({pressureUnit})
                  </label>
                  <UnitNumericInput
                    id={`tier2-extra-mun-static-${idx}`}
                    data-testid={`input-extra-mun-static-${idx}`}
                    valueUS={test.staticPressurePsi}
                    unitCategory="PRESSURE_PSI"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val !== undefined && val > 0) {
                        setAdditionalFlowTests(
                          additionalTests.map((t, i) => (i === idx ? { ...t, staticPressurePsi: val } : t)),
                        );
                      }
                    }}
                    minUS={0}
                    strictMin
                    maxUS={300}
                    displayDecimalsSI={2}
                    displayDecimalsUS={1}
                    unitBadge={pressureUnit}
                    className="!py-1 !text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`tier2-extra-mun-residual-${idx}`}
                    className="block text-[11px] font-medium text-slate-700"
                  >
                    Residual P<sub>R</sub> ({pressureUnit})
                  </label>
                  <UnitNumericInput
                    id={`tier2-extra-mun-residual-${idx}`}
                    data-testid={`input-extra-mun-residual-${idx}`}
                    valueUS={test.residualPressurePsi}
                    unitCategory="PRESSURE_PSI"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val !== undefined && val > 0) {
                        setAdditionalFlowTests(
                          additionalTests.map((t, i) => (i === idx ? { ...t, residualPressurePsi: val } : t)),
                        );
                      }
                    }}
                    minUS={0}
                    strictMin
                    maxUS={300}
                    displayDecimalsSI={2}
                    displayDecimalsUS={1}
                    unitBadge={pressureUnit}
                    className="!py-1 !text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label
                    htmlFor={`tier2-extra-mun-flow-${idx}`}
                    className="block text-[11px] font-medium text-slate-700"
                  >
                    Flow Q<sub>F</sub> ({flowUnit})
                  </label>
                  <UnitNumericInput
                    id={`tier2-extra-mun-flow-${idx}`}
                    data-testid={`input-extra-mun-flow-${idx}`}
                    valueUS={test.testFlowGpm}
                    unitCategory="FLOW_GPM"
                    displayUnitSystem={displayUnitSystem}
                    onCommitUS={(val) => {
                      if (val !== undefined && val > 0) {
                        setAdditionalFlowTests(
                          additionalTests.map((t, i) => (i === idx ? { ...t, testFlowGpm: val } : t)),
                        );
                      }
                    }}
                    minUS={0}
                    strictMin
                    maxUS={20000}
                    displayDecimalsSI={0}
                    displayDecimalsUS={1}
                    unitBadge={flowUnit}
                    className="!py-1 !text-xs"
                  />
                </div>

                <div>
                  <button
                    type="button"
                    data-testid={`btn-remove-mun-test-${idx}`}
                    onClick={() => removeAdditionalFlowTest(idx)}
                    className="w-full rounded border border-red-300 bg-white px-2 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
