import { AlertTriangle, CheckCircle2, Droplets, FileText, Gauge, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { formatValueForDisplay } from "../../../engine/units";
import type { HydraulicStepRow, UnitCategory } from "../../../schema/afss.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { formatGoverningZoneSummary, formatHydraulicStepNodes } from "../mobileDisplayFormatters";

const GROUPS: Record<HydraulicStepRow["group"], string> = {
  BRANCH: "Branch",
  CROSS_MAIN: "Cross Main",
  FEED_MAIN: "Feed Main",
  RISER: "Riser",
};
const VEL_CLS: Record<HydraulicStepRow["velocityStatus"], string> = {
  OK: "bg-slate-100 text-slate-700",
  WARN_20: "bg-amber-100 text-amber-800",
  WARN_32: "bg-red-100 text-red-800",
};
const CARD = "rounded-xl border border-slate-200 bg-white p-3 shadow-xs";
const INPUT =
  "mt-1 min-h-[40px] w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-sm text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none";

export function HydraulicCalcSheetTab() {
  const input = useAFSSStore((s) => s.projectInput);
  const result = useAFSSStore((s) => s.lastResult);
  const unit = useAFSSStore((s) => s.displayUnitSystem);
  const pinnedGoverningZoneKey = useAFSSStore((s) => s.pinnedGoverningZoneKey);
  const updateMeta = useAFSSStore((s) => s.updateSubmittalMeta);
  const [titleDraft, setTitleDraft] = useState(input.projectMeta.title);

  useEffect(() => setTitleDraft(input.projectMeta.title), [input.projectMeta.title]);

  const fmt = (v: number | null, c: UnitCategory, t?: string) => formatValueForDisplay(v, c, unit, t);
  const payload = result.payload;
  const env = payload?.multiFloorEnvelope;
  const zoneComparisons = env?.zoneComparisons ?? [];
  const autoWorstCaseRow =
    zoneComparisons.find((r) => r.isGoverning) ??
    (zoneComparisons.length > 0
      ? zoneComparisons.reduce((best, r) => (r.demandIndex > best.demandIndex ? r : best))
      : undefined);
  const pinnedRow = pinnedGoverningZoneKey
    ? zoneComparisons.find((r) => r.zoneKey === pinnedGoverningZoneKey)
    : undefined;
  const isPinned = Boolean(pinnedRow);
  const gov = pinnedRow ?? autoWorstCaseRow;
  const isLowerThanWorstCase = Boolean(
    isPinned && gov && autoWorstCaseRow && gov.demandIndex < autoWorstCaseRow.demandIndex - 1e-6,
  );
  const nodes = input.network.kind === "graph" ? input.network.nodes : undefined;
  const isOk = result.positioningBanner.includes("COMPLIANT");
  const steps = payload?.hydraulicSteps ?? [];
  const eq = payload?.equipment;
  const dm = payload?.demand;
  const pkg = input.submittalPackage;
  const meta = input.projectMeta;

  const pumpVal = eq?.firePumpRequired
    ? `${fmt(eq.ratedFlowGpm, "FLOW_GPM")} @ ${fmt(eq.ratedNetPressurePsi, "PRESSURE_PSI")}`
    : payload
      ? "Not Required"
      : "—";
  const pumpSub = eq?.firePumpRequired
    ? eq.isBoosterOnMunicipal
      ? "Municipal Booster Pump"
      : "NFPA 20 Fire Pump"
    : eq?.municipalEvaluation
      ? `Municipal (${fmt(eq.municipalEvaluation.availablePressureAtDemandPsi, "PRESSURE_PSI")} avail.)`
      : "Direct Supply";

  const onField = (k: string, v: string) => {
    if (k === "title") {
      setTitleDraft(v);
      if (v.trim()) updateMeta({ title: v });
    } else updateMeta({ [k]: v });
  };
  const fields: Array<[string, string, string, string, string, boolean?]> = [
    ["title", "calc-meta-title", "Project Title", titleDraft, "Project title"],
    ["ownerName", "calc-meta-owner", "Owner Name", pkg?.ownerName ?? "", "Owner / client name"],
    [
      "projectLocation",
      "calc-meta-location",
      "Project Location",
      pkg?.projectLocation ?? "",
      "Street, City / Province",
    ],
    ["preparedByPme", "calc-meta-pme", "Prepared by PME", meta.preparedByPme, "Engr. Name, PME", true],
    ["prcLicenseNo", "calc-meta-prc", "PRC License No.", meta.prcLicenseNo, "PRC No.", true],
  ];

  const kpis =
    dm && eq
      ? [
          ["Total Demand Flow", fmt(dm.pumpDemandFlowGpm, "FLOW_GPM"), `Duration: ${dm.durationMinutes} min`],
          [
            "Demand Pressure",
            fmt(dm.systemDemandPressurePsi, "PRESSURE_PSI"),
            `Margin: ${fmt(dm.safetyMarginPsi, "PRESSURE_PSI")}`,
          ],
          [
            "Cistern Tank Volume",
            fmt(eq.tankEffectiveVolumeGal, "VOLUME_GAL"),
            input.supply.mode === "MUNICIPAL" ? "Municipal Mode" : "NFPA 22 Effective",
          ],
          ["Fire Pump Rating", pumpVal, pumpSub],
        ]
      : [];

  const Icon = isOk ? CheckCircle2 : result.status === "BLOCK" ? ShieldAlert : AlertTriangle;
  const bannerCls = isOk
    ? "border-emerald-300 bg-emerald-50 text-emerald-900"
    : "border-amber-300 bg-amber-50 text-amber-950";
  const iconCls = isOk ? "text-emerald-700" : result.status === "BLOCK" ? "text-red-600" : "text-amber-700";

  return (
    <div data-testid="hydraulic-calc-sheet-tab" className="flex w-full flex-col gap-3">
      <div
        data-testid="calc-sheet-positioning-banner"
        className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${bannerCls}`}
      >
        <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconCls}`} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <div className="font-bold tracking-tight">{result.positioningBanner}</div>
          <div className="mt-0.5 text-[11px] opacity-85">
            CTHUGHA v5.0 (Engine {result.engineVersion}) · Status: {result.status}
          </div>
        </div>
      </div>

      <section className={CARD}>
        <div className="mb-2 flex items-center gap-1.5">
          <FileText className="h-4 w-4 text-sky-700" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900">Project &amp; Signatory Metadata</h2>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          {fields.map(([k, tid, lbl, val, ph, half]) => (
            <label key={tid} htmlFor={tid} className={half ? "col-span-1 block" : "col-span-2 block"}>
              <span className="text-[11px] font-semibold text-slate-600">{lbl}</span>
              <input
                id={tid}
                name={k}
                type="text"
                data-testid={tid}
                value={val}
                onChange={(e) => onField(k, e.target.value)}
                onBlur={k === "title" && !titleDraft.trim() ? () => setTitleDraft(meta.title) : undefined}
                placeholder={ph}
                className={INPUT}
              />
            </label>
          ))}
        </div>
      </section>

      {env && (
        <section
          data-testid="calc-governing-zone"
          className={
            isLowerThanWorstCase
              ? "rounded-xl border border-amber-300 bg-amber-50 p-3 shadow-xs"
              : "rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 shadow-xs"
          }
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <div className="text-xs font-bold text-emerald-900">
              Governing Zone: {gov?.floorName ?? env.governingFloorId ?? "Single-Zone"} ·{" "}
              {gov?.hazardClass ?? env.governingHazardClass ?? input.hazardClass}
            </div>
            {isPinned ? (
              <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                Manual Override
              </span>
            ) : null}
            {isLowerThanWorstCase && autoWorstCaseRow ? (
              <span
                data-testid="calc-lower-demand-pin-warning"
                className="inline-flex items-center gap-1 rounded-full border border-amber-400 bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-950"
              >
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-700" aria-hidden="true" />
                Lower than worst-case ({autoWorstCaseRow.floorName} · {autoWorstCaseRow.hazardClass})
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-emerald-950/90">
            {gov
              ? formatGoverningZoneSummary(gov, unit, {
                  isPinned,
                  isLowerThanWorstCase,
                  autoWorstCaseRow,
                })
              : env.governingReason}
          </p>
          {gov && (
            <dl className="mt-2 grid grid-cols-2 gap-2 border-t border-emerald-200/80 pt-2 text-xs">
              <div>
                <dt className="text-emerald-800/80">Zone Flow</dt>
                <dd className="font-bold text-emerald-950">{fmt(gov.requiredFlowGpm, "FLOW_GPM")}</dd>
              </div>
              <div>
                <dt className="text-emerald-800/80">Zone Pressure</dt>
                <dd className="font-bold text-emerald-950">{fmt(gov.requiredPressurePsi, "PRESSURE_PSI")}</dd>
              </div>
            </dl>
          )}
        </section>
      )}

      {payload ? (
        <section data-testid="calc-demand-supply-kpis" className={CARD}>
          <div className="mb-2 flex items-center gap-1.5">
            <Gauge className="h-4 w-4 text-sky-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">Demand vs Supply Summary</h2>
          </div>
          <div className="grid grid-cols-2 gap-2">
            {kpis.map(([lbl, val, sub]) => (
              <div key={lbl} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                <div className="text-[11px] font-medium text-slate-500">{lbl}</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900">{val}</div>
                <div className="mt-0.5 text-[11px] text-slate-600">{sub}</div>
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          Hydraulic demand results are unavailable until required inputs are complete.
        </div>
      )}

      <section className={CARD}>
        <h2 className="text-sm font-bold text-slate-900">Active Assumptions &amp; Citations</h2>
        <div className="mt-2 space-y-1.5">
          {result.assumptions.map((a) => (
            <div key={a.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">{a.label}</span>
                <span className="shrink-0 font-bold text-sky-800">
                  {fmt(a.rawValueUS, a.unitCategory, a.textValue)}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-600">
                {a.kind} · {a.citationOrReason}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-100 pt-2">
          {result.citationsUsed.map((c) => (
            <span
              key={`${c.standard}-${c.clause}`}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700"
              title={c.description}
            >
              {c.standard} {c.clause}
            </span>
          ))}
        </div>
      </section>

      <section className={CARD}>
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Droplets className="h-4 w-4 text-sky-700" aria-hidden="true" />
            <h2 className="text-sm font-bold text-slate-900">Hydraulic Steps ({steps.length})</h2>
          </div>
          <span className="text-[11px] font-medium text-slate-500">
            {unit === "SI" ? "SI (L/min, bar, m/s)" : "US (GPM, PSI, ft/s)"}
          </span>
        </div>
        {steps.length === 0 ? (
          <p className="text-xs text-slate-500">No hydraulic segment steps available.</p>
        ) : (
          <div data-testid="hydraulic-steps-list" className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {steps.map((s) => {
              const loss = s.segmentFrictionLossPsi + s.elevationLossPsi + (s.valveLossPsi ?? 0);
              const rows = [
                ["Segment Flow", fmt(s.cumulativeFlowGpm, "FLOW_GPM"), ""],
                ["Pressure Loss (ΔP)", fmt(loss, "PRESSURE_PSI"), ""],
                ["Velocity", fmt(s.velocityFtPerSec, "VELOCITY_FPS"), VEL_CLS[s.velocityStatus]],
                ["Total Equiv. Len", fmt(s.totalLengthFt, "LENGTH_FT"), ""],
              ];
              return (
                <article
                  key={`${s.stepIndex}-${s.edgeId}`}
                  data-testid={`hydraulic-step-card-${s.stepIndex}`}
                  className="rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="shrink-0 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        #{s.stepIndex}
                      </span>
                      <span
                        className="shrink-0 whitespace-nowrap rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900"
                        style={{ whiteSpace: "nowrap" }}
                      >
                        {GROUPS[s.group]}
                      </span>
                      <span className="truncate font-semibold text-slate-900">
                        {formatHydraulicStepNodes(s, nodes, input.floors)}
                      </span>
                    </div>
                    <span className="shrink-0 font-bold text-slate-700">{s.nominalIn}&quot;</span>
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                    {rows.map(([dt, dd, b]) => (
                      <div key={dt}>
                        <dt className="text-slate-500">{dt}</dt>
                        <dd className="font-semibold text-slate-900">
                          {b ? <span className={`inline-block rounded px-1.5 py-0.5 ${b}`}>{dd}</span> : dd}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
