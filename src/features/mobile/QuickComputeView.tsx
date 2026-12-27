import { BookmarkPlus, FileDown, Gauge } from "lucide-react";
import { useState } from "react";
import { generateAndDownloadPdfReport } from "../../export/PdfReportDocument";
import { useAFSSStore } from "../../store/useAFSSStore";
import { EngineeringDefaultsDrawerL2 } from "../inputs/EngineeringDefaultsDrawerL2";
import { PrimaryInputsL1 } from "../inputs/PrimaryInputsL1";
import { EngineeringProofTabsL3 } from "../outputs/EngineeringProofTabsL3";
import { ExecutiveVerdictCardsL1 } from "../outputs/ExecutiveVerdictCardsL1";
import { GuardrailBanner } from "../outputs/GuardrailBanner";
import { RemoteAreaAndAssumptionsL2 } from "../outputs/RemoteAreaAndAssumptionsL2";
import { SupplyDemandChartL2 } from "../outputs/SupplyDemandChartL2";

export function QuickComputeView() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const inputReadiness = useAFSSStore((s) => s.inputReadiness);
  const saveCurrentToLibrary = useAFSSStore((s) => s.saveCurrentToLibrary);
  const showToast = useAFSSStore((s) => s.showToast);

  const [snapshotTitle, setSnapshotTitle] = useState("");
  const [isSavingSnapshot, setIsSavingSnapshot] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);

  const handleSaveSnapshot = async () => {
    if (isSavingSnapshot) {
      return;
    }
    const trimmed = snapshotTitle.trim();
    const targetTitle =
      trimmed.length > 0 ? trimmed : projectInput.projectMeta.title.trim() || "Quick Compute Snapshot";

    setIsSavingSnapshot(true);
    try {
      const saved = await saveCurrentToLibrary(targetTitle);
      setSnapshotTitle("");
      showToast({
        message: `Snapshot "${saved.title}" saved locally.`,
        tone: "success",
      });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : "Failed to save local snapshot.",
        tone: "error",
      });
    } finally {
      setIsSavingSnapshot(false);
    }
  };

  const handleExportPdf = async () => {
    if (isExportingPdf) {
      return;
    }
    if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
      showToast({
        message: "Complete all required inputs before exporting PDF.",
        tone: "warn",
      });
      return;
    }
    if (lastResult.status === "BLOCK") {
      showToast({
        message: "Clear active BLOCK guardrails before exporting PDF.",
        tone: "error",
      });
      return;
    }

    setIsExportingPdf(true);
    try {
      await generateAndDownloadPdfReport(projectInput, lastResult, displayUnitSystem);
      showToast({
        message: "Hydraulic Calc Sheet PDF exported.",
        tone: "success",
      });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : "Failed to export Calc Sheet PDF.",
        tone: "error",
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  return (
    <div data-testid="quick-compute-view" className="flex w-full flex-col gap-3 pb-24">
      <header className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <Gauge size={18} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h1 className="text-base font-bold leading-tight text-slate-900">Quick Compute</h1>
            <p className="mt-0.5 text-xs text-slate-600">
              Longest sprinkler run — instant sizing &amp; calc sheet
            </p>
          </div>
        </div>

        <input
          type="text"
          value={snapshotTitle}
          onChange={(e) => setSnapshotTitle(e.target.value)}
          placeholder={projectInput.projectMeta.title || "Optional local snapshot title"}
          aria-label="Local snapshot title"
          data-testid="quick-snapshot-title-input"
          className="mt-2.5 min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-sky-600 focus:bg-white focus:outline-none"
        />
      </header>

      <div className="flex flex-col gap-3">
        <GuardrailBanner />
        <ExecutiveVerdictCardsL1 />
        <PrimaryInputsL1 />
        <EngineeringDefaultsDrawerL2 />
        <SupplyDemandChartL2 />
        <RemoteAreaAndAssumptionsL2 />
        <EngineeringProofTabsL3 />
      </div>

      <div
        data-testid="quick-compute-action-bar"
        className="sticky bottom-0 z-20 mx-auto w-full max-w-[430px] rounded-t-xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-lg backdrop-blur"
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            data-testid="quick-save-snapshot-btn"
            onClick={handleSaveSnapshot}
            disabled={isSavingSnapshot}
            aria-label="Save Snapshot"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-200 disabled:opacity-60"
          >
            <BookmarkPlus size={16} aria-hidden="true" />
            <span>{isSavingSnapshot ? "Saving..." : "Save Snapshot"}</span>
          </button>

          <button
            type="button"
            data-testid="quick-export-pdf-btn"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            aria-label="Export Calc Sheet PDF"
            className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-sky-700 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-sky-800 disabled:opacity-60"
          >
            <FileDown size={16} aria-hidden="true" />
            <span>{isExportingPdf ? "Exporting..." : "Export Calc Sheet PDF"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
