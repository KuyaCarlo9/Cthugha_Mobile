import { Badge } from "../../../components/ui/Badge";
import { useAFSSStore } from "../../../store/useAFSSStore";

export function PermitSubmittalPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const setProjectMeta = useAFSSStore((s) => s.setProjectMeta);
  const setPermitSubmittal = useAFSSStore((s) => s.setPermitSubmittal);
  const applyPermitReadyPreset = useAFSSStore((s) => s.applyPermitReadyPreset);

  const permitStatus = lastResult.payload?.permitSubmittalStatus;
  const isUnlocked =
    lastResult.positioningBanner === "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT";

  return (
    <div data-testid="tier4-panel-permit" className="space-y-3 text-xs text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-slate-700">
          Unlocking BFP / NFPA 13 Permit Submittal requires passing all 6 runtime checks (GM-47). Load the
          gridded benchmark below, then enter your PME / PRC credentials and verify RA 9514 clauses.
        </div>
        <button
          type="button"
          data-testid="btn-apply-permit-preset"
          onClick={applyPermitReadyPreset}
          style={{
            backgroundColor: "#047857",
            color: "#ffffff",
            border: "1px solid #065f46",
            borderRadius: "6px",
            padding: "6px 12px",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Load Gridded Hydraulic Benchmark
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor="t4-permit-pme" className="block font-medium text-slate-700">
            Signatory PME Name
          </label>
          <input
            id="t4-permit-pme"
            data-testid="input-permit-pme-name"
            type="text"
            value={projectInput.projectMeta.preparedByPme}
            onChange={(e) => setProjectMeta({ preparedByPme: e.target.value })}
            placeholder="e.g. Engr. Clara Reyes, PME"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="t4-permit-prc" className="block font-medium text-slate-700">
            PRC Registration License No.
          </label>
          <input
            id="t4-permit-prc"
            data-testid="input-permit-prc-no"
            type="text"
            value={projectInput.projectMeta.prcLicenseNo}
            onChange={(e) => setProjectMeta({ prcLicenseNo: e.target.value })}
            placeholder="e.g. 0044556"
            className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
          />
        </div>
      </div>

      <label className="flex items-start gap-2 font-semibold text-slate-900">
        <input
          type="checkbox"
          data-testid="checkbox-ra9514-verified"
          checked={projectInput.permitSubmittal?.ra9514ClausesVerifiedByPme === true}
          onChange={(e) =>
            setPermitSubmittal({
              ra9514ClausesVerifiedByPme: e.target.checked,
              pmeAttestationDateIso: e.target.checked ? new Date().toISOString().slice(0, 10) : undefined,
            })
          }
          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-700"
        />
        <span>
          PME Sign-Off Attestation: RA 9514 RIRR (2019) §10.2.6.6 / §10.2.6.7 clauses cross-checked against
          official BFP hardcopy
        </span>
      </label>

      <div className="space-y-1">
        <label htmlFor="t4-bfp-note" className="block font-medium text-slate-700">
          BFP / AHJ Jurisdiction Note (optional)
        </label>
        <input
          id="t4-bfp-note"
          data-testid="input-bfp-note"
          type="text"
          value={projectInput.permitSubmittal?.bfpJurisdictionNote ?? ""}
          onChange={(e) =>
            setPermitSubmittal({
              ra9514ClausesVerifiedByPme: projectInput.permitSubmittal?.ra9514ClausesVerifiedByPme ?? false,
              bfpJurisdictionNote: e.target.value || undefined,
            })
          }
          placeholder="e.g. BFP NCR FSEC Pre-Review Reference"
          className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs"
        />
      </div>

      <div
        data-testid="permit-verdict-banner"
        style={{
          borderRadius: "6px",
          padding: "8px 12px",
          fontWeight: 700,
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          backgroundColor: isUnlocked ? "#ecfdf5" : "#fef2f2",
          color: isUnlocked ? "#065f46" : "#7f1d1d",
          border: isUnlocked ? "1px solid #047857" : "1px solid #ef4444",
        }}
      >
        <span>{lastResult.positioningBanner}</span>
        <Badge variant={isUnlocked ? "success" : "block"} size="sm">
          {isUnlocked ? "PERMIT READY" : "PRELIMINARY"}
        </Badge>
      </div>

      {permitStatus ? (
        <ul data-testid="permit-checklist" className="space-y-1">
          {permitStatus.checks.map((chk) => (
            <li
              key={chk.id}
              data-testid={`permit-check-${chk.id}`}
              style={{
                display: "flex",
                alignItems: "flex-start",
                justifyContent: "space-between",
                gap: "8px",
                borderRadius: "6px",
                border: "1px solid #cbd5e1",
                backgroundColor: "#f8fafc",
                padding: "6px 10px",
              }}
            >
              <div>
                <div style={{ fontWeight: 600, color: "#0f172a" }}>{chk.label}</div>
                <div style={{ fontSize: "11px", color: "#334155" }}>{chk.detail}</div>
              </div>
              <span
                style={{
                  flexShrink: 0,
                  borderRadius: "4px",
                  padding: "2px 6px",
                  fontSize: "10px",
                  fontWeight: 700,
                  backgroundColor: chk.passed ? "#047857" : "#fef3c7",
                  color: chk.passed ? "#ffffff" : "#78350f",
                }}
              >
                {chk.passed ? "PASS" : "FAIL"}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <div className="text-slate-600">Permit readiness checks appear once calculation is unblocked.</div>
      )}
    </div>
  );
}
