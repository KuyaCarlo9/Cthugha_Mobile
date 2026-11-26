import { FileDown, FileUp, FolderDown, UserCheck } from "lucide-react";
import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { generateAndDownloadPdfReport } from "../../export/PdfReportDocument";
import { downloadProjectJsonFile, readProjectJsonFile } from "../../export/projectJsonIo";
import { useAFSSStore } from "../../store/useAFSSStore";

export function TopBar() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const inputReadiness = useAFSSStore((s) => s.inputReadiness);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const workspaceMode = useAFSSStore((s) => s.workspaceMode);
  const setDisplayUnitSystem = useAFSSStore((s) => s.setDisplayUnitSystem);
  const setProjectMeta = useAFSSStore((s) => s.setProjectMeta);
  const loadProjectInput = useAFSSStore((s) => s.loadProjectInput);
  const setWorkspaceMode = useAFSSStore((s) => s.setWorkspaceMode);
  const openIn25DCanvas = useAFSSStore((s) => s.openIn25DCanvas);

  const [isPmePopoverOpen, setIsPmePopoverOpen] = useState(false);
  const [importError, setImportError] = useState<{ kind: "Import" | "Export"; message: string } | null>(null);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);

  const displayedTitle = titleDraft !== null ? titleDraft : projectInput.projectMeta.title;

  const handleTitleChange = (raw: string) => {
    setTitleDraft(raw);
    if (raw.trim().length > 0) {
      setProjectMeta({ title: raw });
    }
  };

  const handleTitleBlur = () => {
    if (titleDraft !== null) {
      setProjectMeta({ title: titleDraft });
      setTitleDraft(null);
    }
  };

  const popoverRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isPmePopoverOpen) return;
    const handleKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsPmePopoverOpen(false);
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setIsPmePopoverOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("mousedown", handleClickOutside);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isPmePopoverOpen]);

  const handleUnitKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setDisplayUnitSystem("US");
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setDisplayUnitSystem("SI");
    }
  };

  const handleExportJson = () => {
    if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
      setImportError({
        kind: "Export",
        message: "Complete all required conditional fields before exporting .afss.json.",
      });
      return;
    }
    setImportError(null);
    try {
      downloadProjectJsonFile(projectInput);
    } catch (err) {
      setImportError({
        kind: "Export",
        message: err instanceof Error ? err.message : "Failed to export .afss.json file.",
      });
    }
  };

  const handleImportJsonChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError(null);
    try {
      const migrated = await readProjectJsonFile(file);
      loadProjectInput(migrated);
    } catch (err) {
      setImportError({
        kind: "Import",
        message: err instanceof Error ? err.message : "Failed to import .afss.json file.",
      });
    } finally {
      e.target.value = "";
    }
  };

  const handleExportPdf = async () => {
    if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
      setImportError({
        kind: "Export",
        message: "Complete all required conditional fields before exporting PDF report.",
      });
      return;
    }
    if (lastResult.status === "BLOCK") {
      setImportError({
        kind: "Export",
        message: "Clear active engineering BLOCK conditions before exporting PDF report.",
      });
      return;
    }
    setImportError(null);
    setIsExportingPdf(true);
    try {
      await generateAndDownloadPdfReport(projectInput, lastResult, displayUnitSystem);
    } catch (err) {
      setImportError({
        kind: "Export",
        message: err instanceof Error ? err.message : "Failed to generate PDF report.",
      });
    } finally {
      setIsExportingPdf(false);
    }
  };

  const hasPmeDetails =
    projectInput.projectMeta.preparedByPme.trim().length > 0 ||
    projectInput.projectMeta.prcLicenseNo.trim().length > 0;

  const isPermitGrade =
    lastResult.positioningBanner === "PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT";

  return (
    <header
      data-testid="workspace-topbar"
      style={{
        backgroundColor: "#0f172a",
        color: "#f8fafc",
        borderBottom: "1px solid #1e293b",
        padding: "10px 16px",
      }}
    >
      {/* Liability & Positioning Banner (GM-24) */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          paddingBottom: "8px",
          marginBottom: "8px",
          borderBottom: "1px solid #1e293b",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
          <span
            style={{
              fontWeight: 800,
              fontSize: "14px",
              letterSpacing: "0.06em",
              color: "#ffffff",
            }}
          >
            CTHUGHA AFSS
          </span>
          <span
            data-testid="positioning-badge"
            style={{
              display: "inline-block",
              backgroundColor: isPermitGrade ? "#047857" : "#7f1d1d",
              color: isPermitGrade ? "#ffffff" : "#fecaca",
              border: isPermitGrade ? "1px solid #10b981" : "1px solid #ef4444",
              borderRadius: "4px",
              padding: "2px 8px",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.03em",
            }}
          >
            {lastResult.positioningBanner}
          </span>
        </div>

        <div style={{ fontSize: "11px", color: "#cbd5e1" }}>
          NFPA 13 (2022) · NFPA 20 (2022) · NFPA 22 (2023) · RA 9514 RIRR (2019)
        </div>
      </div>

      {/* Interactive Controls Bar */}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
        }}
      >
        {/* Project Title & PME / PRC Popover Button */}
        <div
          ref={popoverRef}
          style={{
            position: "relative",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "8px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
            <label
              htmlFor="topbar-project-title"
              style={{ fontSize: "12px", fontWeight: 600, color: "#cbd5e1" }}
            >
              Project:
            </label>
            <input
              id="topbar-project-title"
              data-testid="input-project-title"
              type="text"
              value={displayedTitle}
              onChange={(e) => handleTitleChange(e.target.value)}
              onBlur={handleTitleBlur}
              aria-label="Project Title"
              style={{
                backgroundColor: "#1e293b",
                color: "#ffffff",
                border: "1px solid #334155",
                borderRadius: "6px",
                padding: "5px 10px",
                fontSize: "13px",
                fontWeight: 600,
                minWidth: "210px",
              }}
            />
          </div>

          <button
            type="button"
            data-testid="btn-pme-meta"
            aria-expanded={isPmePopoverOpen}
            aria-haspopup="dialog"
            onClick={() => setIsPmePopoverOpen((prev) => !prev)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              backgroundColor: hasPmeDetails ? "#1e3a8a" : "#1e293b",
              color: "#f8fafc",
              border: "1px solid #475569",
              borderRadius: "6px",
              padding: "5px 10px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <UserCheck size={14} aria-hidden="true" />
            <span>
              {hasPmeDetails
                ? `PME: ${projectInput.projectMeta.preparedByPme || "Set"} (${projectInput.projectMeta.prcLicenseNo || "PRC"})`
                : "PME / PRC License Info"}
            </span>
          </button>

          {isPmePopoverOpen ? (
            <dialog
              open
              aria-label="Project & PME Submittal Metadata"
              data-testid="pme-meta-popover"
              style={{
                position: "absolute",
                top: "calc(100% + 8px)",
                left: 0,
                margin: 0,
                zIndex: 50,
                width: "320px",
                backgroundColor: "#ffffff",
                color: "#0f172a",
                border: "1px solid #cbd5e1",
                borderRadius: "10px",
                padding: "14px",
                boxShadow: "0 10px 25px rgba(15, 23, 42, 0.25)",
                display: "flex",
                flexDirection: "column",
                gap: "10px",
              }}
            >
              <div style={{ fontSize: "13px", fontWeight: 700, color: "#0f172a" }}>
                PME &amp; Project Submittal Metadata
              </div>

              <div>
                <label
                  htmlFor="popover-project-title"
                  style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#334155" }}
                >
                  Project Title
                </label>
                <input
                  id="popover-project-title"
                  data-testid="popover-input-title"
                  type="text"
                  value={displayedTitle}
                  onChange={(e) => handleTitleChange(e.target.value)}
                  onBlur={handleTitleBlur}
                  style={{
                    width: "100%",
                    marginTop: "3px",
                    padding: "6px 8px",
                    fontSize: "13px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    color: "#0f172a",
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="popover-pme-name"
                  style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#334155" }}
                >
                  Prepared by (Professional Mechanical Engineer)
                </label>
                <input
                  id="popover-pme-name"
                  data-testid="input-pme-name"
                  type="text"
                  placeholder="e.g. Engr. Juan Dela Cruz, PME"
                  value={projectInput.projectMeta.preparedByPme}
                  onChange={(e) => setProjectMeta({ preparedByPme: e.target.value })}
                  style={{
                    width: "100%",
                    marginTop: "3px",
                    padding: "6px 8px",
                    fontSize: "13px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    color: "#0f172a",
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="popover-prc-license"
                  style={{ display: "block", fontSize: "11px", fontWeight: 600, color: "#334155" }}
                >
                  PRC License No.
                </label>
                <input
                  id="popover-prc-license"
                  data-testid="input-prc-license"
                  type="text"
                  placeholder="e.g. 0012345"
                  value={projectInput.projectMeta.prcLicenseNo}
                  onChange={(e) => setProjectMeta({ prcLicenseNo: e.target.value })}
                  style={{
                    width: "100%",
                    marginTop: "3px",
                    padding: "6px 8px",
                    fontSize: "13px",
                    border: "1px solid #cbd5e1",
                    borderRadius: "6px",
                    color: "#0f172a",
                  }}
                />
              </div>

              <div style={{ display: "flex", justifyContent: "flex-end", marginTop: "4px" }}>
                <button
                  type="button"
                  data-testid="btn-close-pme-meta"
                  onClick={() => setIsPmePopoverOpen(false)}
                  style={{
                    backgroundColor: "#0284c7",
                    color: "#ffffff",
                    border: "none",
                    borderRadius: "6px",
                    padding: "5px 12px",
                    fontSize: "12px",
                    fontWeight: 600,
                    cursor: "pointer",
                  }}
                >
                  Done
                </button>
              </div>
            </dialog>
          ) : null}
        </div>

        {/* Unit System Toggle, Workspace Mode Toggle, JSON Export/Import & PDF Export */}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px" }}>
          {/* 2-Way Workspace Mode Toggle */}
          <div
            role="radiogroup"
            aria-label="Workspace View Mode"
            data-testid="toggle-workspace-mode"
            style={{
              display: "inline-flex",
              backgroundColor: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "8px",
              padding: "2px",
            }}
          >
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] matching unit toggle
              role="radio"
              aria-checked={workspaceMode === "FORM_AND_VERDICT"}
              data-testid="workspace-mode-form"
              onClick={() => setWorkspaceMode("FORM_AND_VERDICT")}
              style={{
                padding: "4px 10px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border:
                  workspaceMode === "FORM_AND_VERDICT" ? "1.5px solid #38bdf8" : "1.5px solid transparent",
                cursor: "pointer",
                backgroundColor: workspaceMode === "FORM_AND_VERDICT" ? "#0f172a" : "transparent",
                color: workspaceMode === "FORM_AND_VERDICT" ? "#e0f2fe" : "#cbd5e1",
              }}
            >
              Form &amp; Verdict
            </button>
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] matching unit toggle
              role="radio"
              aria-checked={workspaceMode === "CANVAS_25D"}
              data-testid="workspace-mode-canvas"
              onClick={() => openIn25DCanvas()}
              style={{
                padding: "4px 10px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border: workspaceMode === "CANVAS_25D" ? "1.5px solid #38bdf8" : "1.5px solid transparent",
                cursor: "pointer",
                backgroundColor: workspaceMode === "CANVAS_25D" ? "#0f172a" : "transparent",
                color: workspaceMode === "CANVAS_25D" ? "#e0f2fe" : "#cbd5e1",
              }}
            >
              2.5D Layout Canvas
            </button>
          </div>

          {/* SI / US Unit System Segmented Toggle */}
          <div
            role="radiogroup"
            aria-label="Display Unit System"
            data-testid="toggle-unit-system"
            onKeyDown={handleUnitKeyDown}
            style={{
              display: "inline-flex",
              backgroundColor: "#1e293b",
              border: "1px solid #334155",
              borderRadius: "8px",
              padding: "2px",
            }}
          >
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] per spec
              role="radio"
              aria-checked={displayUnitSystem === "SI"}
              data-testid="unit-btn-SI"
              onClick={() => setDisplayUnitSystem("SI")}
              style={{
                padding: "4px 10px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border: displayUnitSystem === "SI" ? "1.5px solid #38bdf8" : "1.5px solid transparent",
                cursor: "pointer",
                backgroundColor: displayUnitSystem === "SI" ? "#0f172a" : "transparent",
                color: displayUnitSystem === "SI" ? "#e0f2fe" : "#cbd5e1",
              }}
            >
              SI (Metric)
            </button>
            <button
              type="button"
              // biome-ignore lint/a11y/useSemanticElements: Segmented radio group uses button[role="radio"] per spec
              role="radio"
              aria-checked={displayUnitSystem === "US"}
              data-testid="unit-btn-US"
              onClick={() => setDisplayUnitSystem("US")}
              style={{
                padding: "4px 10px",
                fontSize: "12px",
                fontWeight: 700,
                borderRadius: "6px",
                border: displayUnitSystem === "US" ? "1.5px solid #38bdf8" : "1.5px solid transparent",
                cursor: "pointer",
                backgroundColor: displayUnitSystem === "US" ? "#0f172a" : "transparent",
                color: displayUnitSystem === "US" ? "#e0f2fe" : "#cbd5e1",
              }}
            >
              Imperial (US)
            </button>
          </div>

          {/* Export JSON */}
          <button
            type="button"
            data-testid="btn-export-json"
            disabled={inputReadiness === "AWAITING_REQUIRED_INPUT"}
            onClick={handleExportJson}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              backgroundColor: "#1e293b",
              color: "#f8fafc",
              border: "1px solid #475569",
              borderRadius: "6px",
              padding: "5px 10px",
              fontSize: "12px",
              fontWeight: 600,
              opacity: inputReadiness === "AWAITING_REQUIRED_INPUT" ? 0.55 : 1,
              cursor: inputReadiness === "AWAITING_REQUIRED_INPUT" ? "not-allowed" : "pointer",
            }}
          >
            <FolderDown size={14} aria-hidden="true" />
            <span>Export .afss.json</span>
          </button>

          {/* Import JSON */}
          <label
            htmlFor="topbar-import-json"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              backgroundColor: "#1e293b",
              color: "#f8fafc",
              border: "1px solid #475569",
              borderRadius: "6px",
              padding: "5px 10px",
              fontSize: "12px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            <FileUp size={14} aria-hidden="true" />
            <span>Import .afss.json</span>
            <input
              ref={fileInputRef}
              id="topbar-import-json"
              data-testid="input-import-json"
              type="file"
              accept=".json,.afss.json,application/json"
              onChange={handleImportJsonChange}
              style={{
                position: "absolute",
                width: "1px",
                height: "1px",
                padding: 0,
                margin: "-1px",
                overflow: "hidden",
                clip: "rect(0, 0, 0, 0)",
                whiteSpace: "nowrap",
                border: 0,
              }}
            />
          </label>

          {/* Export PDF Report */}
          <button
            type="button"
            data-testid="btn-export-pdf"
            disabled={
              isExportingPdf || inputReadiness === "AWAITING_REQUIRED_INPUT" || lastResult.status === "BLOCK"
            }
            onClick={handleExportPdf}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              backgroundColor: "#0284c7",
              color: "#ffffff",
              border: "1px solid #38bdf8",
              borderRadius: "6px",
              padding: "5px 12px",
              fontSize: "12px",
              fontWeight: 700,
              opacity:
                isExportingPdf ||
                inputReadiness === "AWAITING_REQUIRED_INPUT" ||
                lastResult.status === "BLOCK"
                  ? 0.55
                  : 1,
              cursor:
                isExportingPdf ||
                inputReadiness === "AWAITING_REQUIRED_INPUT" ||
                lastResult.status === "BLOCK"
                  ? "not-allowed"
                  : "pointer",
            }}
          >
            <FileDown size={14} aria-hidden="true" />
            <span>{isExportingPdf ? "Generating PDF..." : "Export PDF Report"}</span>
          </button>
        </div>
      </div>

      {importError ? (
        <div
          role="alert"
          data-testid="json-import-error"
          style={{
            marginTop: "8px",
            padding: "6px 10px",
            backgroundColor: "#7f1d1d",
            color: "#fecaca",
            borderRadius: "6px",
            fontSize: "12px",
          }}
        >
          {importError.kind} Error: {importError.message}
        </div>
      ) : null}
    </header>
  );
}
