import { Calendar, Clock, RotateCcw, ShieldAlert } from "lucide-react";
import type { ProgramOfWorksPhase, ProgramPhaseInput } from "../../../schema/v5Submittal.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";

const PHASE_BAR_COLORS = [
  "bg-sky-600",
  "bg-indigo-600",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-teal-600",
];

function PhaseGanttCard({
  phase,
  index,
  totalDurationDays,
  onEditPhase,
}: {
  phase: ProgramOfWorksPhase;
  index: number;
  totalDurationDays: number;
  onEditPhase: (phaseId: string, patch: Partial<Omit<ProgramPhaseInput, "id">>) => void;
}) {
  const safeTotal = Math.max(1, totalDurationDays);
  const leftPct = Math.min(100, Math.max(0, (phase.startDay / safeTotal) * 100));
  const widthPct = Math.min(100 - leftPct, Math.max(0, (phase.durationDays / safeTotal) * 100));
  const barColor = PHASE_BAR_COLORS[index % PHASE_BAR_COLORS.length];
  const durationInputId = `pow-duration-${phase.id}`;
  const weightInputId = `pow-weight-${phase.id}`;

  return (
    <li
      data-testid={`pow-phase-card-${phase.id}`}
      className="flex flex-col gap-2.5 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-slate-900 text-[11px] font-bold text-white">
              {index + 1}
            </span>
            <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-slate-900">
              {phase.title}
            </h3>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
            <span className="font-medium tabular-nums">
              Day {phase.startDay + 1}–{phase.endDay}
            </span>
            {phase.startDateIso && phase.endDateIso ? (
              <span className="tabular-nums text-slate-600">
                ({phase.startDateIso} → {phase.endDateIso})
              </span>
            ) : null}
          </div>
        </div>

        <span className="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-700">
          {phase.weightPct}%
        </span>
      </div>

      <div
        aria-label={`Timeline bar for ${phase.title}`}
        className="relative h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
      >
        <div
          data-testid={`pow-gantt-bar-${phase.id}`}
          className={`absolute top-0 bottom-0 rounded-full ${barColor}`}
          style={{
            left: `${leftPct.toFixed(2)}%`,
            width: `${widthPct.toFixed(2)}%`,
            minWidth: "6px",
          }}
        />
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="flex flex-col gap-1">
          <label htmlFor={durationInputId} className="text-[11px] font-semibold text-slate-600">
            Duration (days)
          </label>
          <input
            id={durationInputId}
            name={durationInputId}
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            data-testid={`pow-duration-input-${phase.id}`}
            aria-label={`Duration in days for ${phase.title}`}
            value={phase.durationDays}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (raw === "") return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) {
                onEditPhase(phase.id, { durationDays: parsed });
              }
            }}
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
          />
        </div>

        <div className="flex flex-col gap-1">
          <label htmlFor={weightInputId} className="text-[11px] font-semibold text-slate-600">
            Weight %
          </label>
          <input
            id={weightInputId}
            name={weightInputId}
            type="number"
            min={0}
            max={100}
            step="any"
            inputMode="decimal"
            data-testid={`pow-weight-input-${phase.id}`}
            aria-label={`Weight percentage for ${phase.title}`}
            value={phase.weightPct}
            onChange={(e) => {
              const raw = e.target.value.trim();
              if (raw === "") return;
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) {
                onEditPhase(phase.id, { weightPct: parsed });
              }
            }}
            className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm font-semibold tabular-nums text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
          />
        </div>
      </div>
    </li>
  );
}

export function ProgramOfWorksTab() {
  const submittalPackage = useAFSSStore((s) => s.projectInput.submittalPackage);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const setProgramStartDate = useAFSSStore((s) => s.setProgramStartDate);
  const updateProgramPhase = useAFSSStore((s) => s.updateProgramPhase);
  const setProgramPhases = useAFSSStore((s) => s.setProgramPhases);
  const resetProgramPhasesToAuto = useAFSSStore((s) => s.resetProgramPhasesToAuto);

  const programOfWorks = lastResult.payload?.programOfWorks;
  const isBlocked = lastResult.status === "BLOCK";
  const startDateIso = submittalPackage?.programStartDateIso ?? programOfWorks?.startDateIso ?? "";
  const isOverridden = (submittalPackage?.programPhases.length ?? 0) > 0;
  const totalWeightPct = programOfWorks?.phases.reduce((sum, phase) => sum + phase.weightPct, 0) ?? 0;
  const weightBalanced = Math.abs(totalWeightPct - 100) <= 0.1;

  const handlePhaseEdit = (phaseId: string, patch: Partial<Omit<ProgramPhaseInput, "id">>) => {
    if (!isOverridden && programOfWorks) {
      const seeded: ProgramPhaseInput[] = programOfWorks.phases.map((p) => ({
        id: p.id,
        title: p.title,
        durationDays: p.durationDays,
        weightPct: p.weightPct,
      }));
      setProgramPhases(seeded);
    }
    updateProgramPhase(phaseId, patch);
  };

  return (
    <section data-testid="program-of-works-tab" className="flex flex-col gap-3">
      <header className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
              <Calendar className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-slate-900">Program of Works</h2>
              <p className="text-xs text-slate-500">
                {isOverridden ? "Custom phase schedule" : "Auto-scaled construction schedule"}
              </p>
            </div>
          </div>

          {programOfWorks ? (
            <span
              data-testid="pow-total-duration-badge"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-200 bg-sky-50 px-2.5 py-1 text-xs font-bold tabular-nums text-sky-900"
            >
              <Clock className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
              {programOfWorks.totalDurationDays} calendar days
            </span>
          ) : null}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
          <div className="flex flex-1 flex-col gap-1">
            <label htmlFor="pow-start-date-input" className="text-xs font-semibold text-slate-700">
              Target Start Date
            </label>
            <input
              id="pow-start-date-input"
              name="pow-start-date-input"
              type="date"
              data-testid="pow-start-date-input"
              value={startDateIso}
              onChange={(e) => setProgramStartDate(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-sky-600 focus:bg-white focus:outline-none"
            />
          </div>

          <button
            type="button"
            data-testid="pow-auto-duration-btn"
            onClick={() => resetProgramPhasesToAuto()}
            className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors ${
              isOverridden
                ? "border-sky-600 bg-sky-600 text-white active:bg-sky-700"
                : "border-slate-300 bg-slate-100 text-slate-700 active:bg-slate-200"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Auto Duration
          </button>
        </div>

        {programOfWorks ? (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-[11px] text-slate-600">
            <span>{programOfWorks.basisNote}</span>
            <span
              data-testid="pow-weight-sum"
              className={`rounded-full px-2 py-0.5 font-semibold tabular-nums ${
                weightBalanced ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800"
              }`}
            >
              Total Weight: {Number(totalWeightPct.toFixed(1))}%
            </span>
          </div>
        ) : null}
      </header>

      {isBlocked || !programOfWorks || programOfWorks.phases.length === 0 ? (
        <div
          data-testid="program-of-works-empty"
          className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center"
        >
          <span
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${
              isBlocked ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500"
            }`}
          >
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
          </span>
          <p className="text-sm font-semibold text-slate-900">
            {isBlocked ? "Schedule paused by BLOCK guardrail" : "Program of Works not ready yet"}
          </p>
          <p className="max-w-xs text-xs leading-relaxed text-slate-500">
            {isBlocked
              ? "Resolve the active BLOCK guardrail in your project inputs to generate the construction schedule."
              : "Complete your floor plan or hydraulic inputs to generate the phased schedule."}
          </p>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {programOfWorks.phases.map((phase, idx) => (
            <PhaseGanttCard
              key={phase.id}
              phase={phase}
              index={idx}
              totalDurationDays={programOfWorks.totalDurationDays}
              onEditPhase={handlePhaseEdit}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
