import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileStack,
  FileText,
  GanttChart,
  Gauge,
  Map as MapIcon,
  Package,
  ShieldAlert,
  Wrench,
  X,
} from "lucide-react";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { formatValueForDisplay } from "../../../engine/units";
import {
  exportCombinedSubmittalPackagePdf,
  exportSingleDeliverablePdf,
} from "../../../export/packagePdfAssembler";
import type { DeliverableTabId } from "../../../store/slices/mobileAppSlice";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { BlueprintPreviewTab } from "./BlueprintPreviewTab";
import { DetailedBoqTab } from "./DetailedBoqTab";
import { EquipmentScheduleTab } from "./EquipmentScheduleTab";
import { GeneralNotesTab } from "./GeneralNotesTab";
import { HydraulicCalcSheetTab } from "./HydraulicCalcSheetTab";
import { MaterialTakeoffTab } from "./MaterialTakeoffTab";
import { ProgramOfWorksTab } from "./ProgramOfWorksTab";

export interface ExportHandlerOptions {
  isDraftOverride: boolean;
  onProgress: (pct: number, label: string) => void;
}
export interface DeliverablesHubProps {
  onExportFullPackage?: (opts: ExportHandlerOptions) => Promise<void>;
  onExportSingleSheet?: (tab: DeliverableTabId, opts: ExportHandlerOptions) => Promise<void>;
}
type ExportScope = "SINGLE" | "FULL";
type IconC = ComponentType<{ className?: string }>;

const TABS: ReadonlyArray<[DeliverableTabId, string, IconC]> = [
  ["BLUEPRINT", "Blueprint", MapIcon],
  ["GENERAL_NOTES", "Notes", FileText],
  ["DETAILED_BOQ", "BOQ", FileSpreadsheet],
  ["EQUIPMENT_SCHEDULE", "Equipment", ClipboardList],
  ["MATERIAL_TAKEOFF", "Takeoff", Package],
  ["PROGRAM_OF_WORKS", "Program", GanttChart],
  ["HYDRAULIC_CALC", "Hydraulics", Gauge],
];
const STATUS_META = {
  OK: [
    "PASS",
    "border-emerald-300 bg-emerald-50 text-emerald-950",
    "bg-emerald-600",
    CheckCircle2,
    "text-emerald-700",
  ],
  WARN: [
    "WARN",
    "border-amber-300 bg-amber-50 text-amber-950",
    "bg-amber-500",
    AlertTriangle,
    "text-amber-700",
  ],
  BLOCK: ["BLOCK", "border-rose-300 bg-rose-50 text-rose-950", "bg-rose-600", ShieldAlert, "text-rose-700"],
} as const;
const TAB_VIEW: Record<DeliverableTabId, ComponentType> = {
  BLUEPRINT: BlueprintPreviewTab,
  GENERAL_NOTES: GeneralNotesTab,
  DETAILED_BOQ: DetailedBoqTab,
  EQUIPMENT_SCHEDULE: EquipmentScheduleTab,
  MATERIAL_TAKEOFF: MaterialTakeoffTab,
  PROGRAM_OF_WORKS: ProgramOfWorksTab,
  HYDRAULIC_CALC: HydraulicCalcSheetTab,
};
const BTN =
  "inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-bold disabled:cursor-not-allowed disabled:opacity-60";
const PRI = `${BTN} border-sky-700 bg-sky-700 text-white`;
const SEC = `${BTN} border-slate-300 bg-slate-50 text-slate-900`;
const WRN = `${BTN} w-full border-amber-400 bg-amber-50 text-amber-950`;
const TAB_CLS =
  "inline-flex min-h-[42px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-bold transition-colors";
const pl = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function DeliverablesHub({ onExportFullPackage, onExportSingleSheet }: DeliverablesHubProps) {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const unitSys = useAFSSStore((s) => s.displayUnitSystem);
  const activeTab = useAFSSStore((s) => s.activeDeliverableTab);
  const setActiveTab = useAFSSStore((s) => s.setActiveDeliverableTab);
  const setFloorPlanStep = useAFSSStore((s) => s.setFloorPlanStep);
  const showToast = useAFSSStore((s) => s.showToast);
  const [pending, setPending] = useState<ExportScope | null>(null);
  const [exporting, setExporting] = useState(false);
  const [prog, setProg] = useState({ pct: 0, label: "" });
  const tabRefs = useRef<Partial<Record<DeliverableTabId, HTMLButtonElement | null>>>({});

  useEffect(() => {
    tabRefs.current[activeTab]?.scrollIntoView?.({
      inline: "nearest",
      block: "nearest",
      behavior: "smooth",
    });
  }, [activeTab]);

  const spatial = lastResult.payload?.spatialViolations ?? [];
  const flags = lastResult.flags;
  const hasWarn = lastResult.status !== "OK" || spatial.length > 0;
  const warnCount = spatial.length + (flags.length || (lastResult.status !== "OK" ? 1 : 0));
  const [sLbl, boxCls, badgeCls, StatusIcon, iconCls] = STATUS_META[lastResult.status];
  const ActiveTab = TAB_VIEW[activeTab];
  const demand = lastResult.payload?.demand;
  const eq = lastResult.payload?.equipment;
  const fmt = (v: number, c: "FLOW_GPM" | "PRESSURE_PSI") => formatValueForDisplay(v, c, unitSys);
  const demandTxt = demand
    ? `${fmt(demand.pumpDemandFlowGpm, "FLOW_GPM")} @ ${fmt(demand.systemDemandPressurePsi, "PRESSURE_PSI")}`
    : "Pending hydraulic inputs";
  const pumpTxt = eq
    ? eq.firePumpRequired
      ? `${fmt(eq.ratedFlowGpm, "FLOW_GPM")} @ ${fmt(eq.ratedNetPressurePsi, "PRESSURE_PSI")}`
      : "Direct Supply"
    : "—";

  const execute = async (scope: ExportScope, isDraftOverride: boolean) => {
    const baseOpts = { input: projectInput, result: lastResult, unitSystem: unitSys };
    const fn =
      scope === "FULL"
        ? (onExportFullPackage ??
          ((o: ExportHandlerOptions) => exportCombinedSubmittalPackagePdf({ ...baseOpts, ...o })))
        : onExportSingleSheet
          ? (o: ExportHandlerOptions) => onExportSingleSheet(activeTab, o)
          : (o: ExportHandlerOptions) => exportSingleDeliverablePdf(activeTab, { ...baseOpts, ...o });
    setExporting(true);
    setProg({ pct: 5, label: scope === "FULL" ? "Preparing 7-part package..." : "Preparing sheet..." });
    try {
      await fn({
        isDraftOverride,
        onProgress: (p, l) => setProg({ pct: Math.max(0, Math.min(100, p)), label: l }),
      });
      showToast({
        message: "PDF exported.",
        tone: "success",
      });
    } catch {
      showToast({ message: "Export failed. Please try again.", tone: "error" });
    } finally {
      setExporting(false);
      setProg({ pct: 0, label: "" });
    }
  };
  const onExp = (s: ExportScope) => {
    if (!exporting) return hasWarn ? setPending(s) : void execute(s, false);
  };
  const onFix = () => {
    setPending(null);
    setFloorPlanStep("SPRINKLERS");
  };
  const onDraft = () => {
    if (!pending) return;
    const s = pending;
    setPending(null);
    void execute(s, true);
  };
  const pct = Math.round(prog.pct);

  return (
    <section
      data-testid="deliverables-hub"
      aria-label="Deliverables Package Hub"
      className="flex w-full flex-col gap-3"
    >
      <header data-testid="deliverables-verdict-header" className={`rounded-xl border p-3 ${boxCls}`}>
        <div className="flex items-center gap-2">
          <StatusIcon className={`h-5 w-5 shrink-0 ${iconCls}`} aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-extrabold text-white ${badgeCls}`}>
                {sLbl}
              </span>
              <span className="truncate text-xs font-bold">Package Verdict</span>
            </div>
            <p className="mt-0.5 text-[11px] opacity-85">
              {pl(spatial.length, "spatial issue")} · {pl(flags.length, "code flag")}
            </p>
          </div>
        </div>
        <dl className="mt-2.5 grid grid-cols-2 gap-2 border-t border-black/10 pt-2 text-[11px]">
          <div>
            <dt className="font-medium opacity-75">Total Demand</dt>
            <dd className="truncate font-bold">{demandTxt}</dd>
          </div>
          <div>
            <dt className="font-medium opacity-75">Fire Pump</dt>
            <dd className="truncate font-bold">{pumpTxt}</dd>
          </div>
        </dl>
      </header>

      <div className="relative">
        <div
          data-testid="deliverables-tab-bar"
          role="tablist"
          aria-label="Deliverable sheets"
          className="flex gap-1.5 overflow-x-auto pb-1"
          style={{ paddingRight: "20px" }}
        >
          {TABS.map(([id, label, Icon]) => {
            const on = activeTab === id;
            return (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={on}
                data-testid={`deliverable-tab-${id}`}
                onClick={() => setActiveTab(id)}
                className={`${TAB_CLS} ${on ? "border-sky-700 bg-sky-700 text-white shadow-xs" : "border-slate-300 bg-white text-slate-700"}`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <div
          aria-hidden="true"
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            bottom: 0,
            width: "24px",
            pointerEvents: "none",
            background: "linear-gradient(to left, #f8fafc, transparent)",
          }}
        />
      </div>

      <div role="tabpanel" data-testid="deliverable-tab-panel" className="min-w-0">
        <ActiveTab />
      </div>

      <div
        data-testid="deliverables-export-bar"
        className="sticky bottom-0 z-20 flex flex-col gap-2 rounded-t-xl border border-slate-200 bg-white/95 p-2.5 shadow-md backdrop-blur-xs"
      >
        {exporting && (
          <div data-testid="export-progress-bar" className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px] font-semibold text-slate-700">
              <span className="truncate">{prog.label || "Exporting..."}</span>
              <span className="tabular-nums">{pct}%</span>
            </div>
            <progress
              max={100}
              value={pct}
              aria-label="Export progress"
              className="h-2 w-full overflow-hidden rounded-full accent-sky-600"
            />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            data-testid="export-single-sheet-btn"
            disabled={exporting}
            onClick={() => onExp("SINGLE")}
            className={SEC}
          >
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
            Export This Sheet
          </button>
          <button
            type="button"
            data-testid="export-full-package-btn"
            disabled={exporting}
            onClick={() => onExp("FULL")}
            className={PRI}
          >
            <FileStack className="h-4 w-4 shrink-0" aria-hidden="true" />
            Export Full Package
          </button>
        </div>
      </div>

      {pending && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/55 p-4">
          <dialog
            open
            data-testid="soft-draft-warning-modal"
            aria-labelledby="soft-draft-title"
            className="m-0 w-full max-w-[400px] rounded-2xl border border-amber-300 bg-white p-4 text-slate-900 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
                <h3 id="soft-draft-title" className="text-sm font-bold">
                  Export Warning ({pl(warnCount, "issue")})
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close warning dialog"
                onClick={() => setPending(null)}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-700">
              Current status is <strong>{lastResult.status}</strong> with{" "}
              <strong>{pl(spatial.length, "spatial issue")}</strong> and{" "}
              <strong>{pl(flags.length, "code flag")}</strong>. Exporting now marks the document as a{" "}
              <strong>DRAFT</strong>.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                data-testid="soft-draft-fix-issues-btn"
                onClick={onFix}
                className={`${PRI} w-full`}
              >
                <Wrench className="h-4 w-4" aria-hidden="true" />
                Fix Issues
              </button>
              <button
                type="button"
                data-testid="soft-draft-export-anyway-btn"
                onClick={onDraft}
                className={WRN}
              >
                <Download className="h-4 w-4" aria-hidden="true" />
                Export as Draft Anyway
              </button>
            </div>
          </dialog>
        </div>
      )}
    </section>
  );
}
