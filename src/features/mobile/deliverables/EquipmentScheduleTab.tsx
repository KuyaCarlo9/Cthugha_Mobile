import { ClipboardList, Package, ShieldAlert } from "lucide-react";
import type { EquipmentScheduleRow, FloorLevelSpec } from "../../../schema/v5Submittal.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import {
  formatEquipmentTextForUnits,
  formatPipeQuantityForUnits,
  pluralize,
} from "../mobileDisplayFormatters";
import { getSyncedEquipmentSchedule } from "./submittalEquipmentSync";

const CATEGORY_BADGE_STYLES: Record<string, string> = {
  PUMP: "border-rose-200 bg-rose-50 text-rose-800",
  TANK: "border-sky-200 bg-sky-50 text-sky-800",
  SPRINKLER: "border-emerald-200 bg-emerald-50 text-emerald-800",
  PIPING: "border-indigo-200 bg-indigo-50 text-indigo-800",
  VALVE: "border-amber-200 bg-amber-50 text-amber-900",
  HANGER: "border-violet-200 bg-violet-50 text-violet-800",
  STANDPIPE: "border-orange-200 bg-orange-50 text-orange-900",
};

function getCategoryBadgeClass(category: string): string {
  const key = category.trim().toUpperCase();
  return CATEGORY_BADGE_STYLES[key] ?? "border-slate-200 bg-slate-100 text-slate-700";
}

function formatQuantity(qty: number): string {
  if (Number.isInteger(qty)) {
    return qty.toLocaleString("en-US");
  }
  return qty.toLocaleString("en-US", { maximumFractionDigits: 2 });
}

function EquipmentScheduleCard({
  row,
  displayUnitSystem,
  floors,
}: {
  row: EquipmentScheduleRow;
  displayUnitSystem: "SI" | "US";
  floors?: readonly FloorLevelSpec[];
}) {
  const qtyDisplay = formatPipeQuantityForUnits(row.quantity, row.unit, displayUnitSystem);
  const descriptionText = formatEquipmentTextForUnits(row.description, displayUnitSystem, floors);
  const specText = row.specification
    ? formatEquipmentTextForUnits(row.specification, displayUnitSystem, floors)
    : "";
  const remarksText = row.remarks ? formatEquipmentTextForUnits(row.remarks, displayUnitSystem, floors) : "";

  return (
    <li
      data-testid={`equipment-card-${row.itemCode}`}
      className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
            {row.itemCode}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide uppercase ${getCategoryBadgeClass(row.category)}`}
          >
            {row.category}
          </span>
        </div>

        <div
          data-testid={`equipment-qty-${row.itemCode}`}
          className="shrink-0 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1 text-right"
        >
          <span className="font-mono text-sm font-bold tabular-nums text-sky-900">
            {formatQuantity(qtyDisplay.quantity)}
          </span>
          <span className="ml-1 text-[11px] font-semibold text-sky-700">{qtyDisplay.unit}</span>
        </div>
      </div>

      <h3 className="min-w-0 break-words text-sm font-semibold leading-snug text-slate-900">
        {descriptionText}
      </h3>

      {specText ? (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs leading-relaxed text-slate-700">
          {specText}
        </div>
      ) : null}

      {remarksText ? (
        <p className="min-w-0 break-words text-[11px] leading-relaxed text-slate-500">{remarksText}</p>
      ) : null}
    </li>
  );
}

export function EquipmentScheduleTab() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const floors = projectInput.floors;
  const equipmentSchedule = getSyncedEquipmentSchedule(projectInput, lastResult);
  const isBlocked = lastResult.status === "BLOCK";

  return (
    <section data-testid="equipment-schedule-tab" className="flex flex-col gap-3">
      <header className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="break-words text-sm font-bold leading-snug text-slate-900">
              Schedule of Equipment &amp; Materials
            </h2>
            <p className="text-xs text-slate-500">BFP / NFPA 13 &amp; 20 equipment summary</p>
          </div>
        </div>
        <span
          data-testid="equipment-schedule-count"
          className="shrink-0 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-semibold tabular-nums text-slate-700"
        >
          {pluralize(equipmentSchedule?.length ?? 0, "item")}
        </span>
      </header>

      {isBlocked || !equipmentSchedule || equipmentSchedule.length === 0 ? (
        <div
          data-testid="equipment-schedule-empty"
          className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-slate-300 bg-white p-5 text-center"
        >
          <span
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full ${
              isBlocked ? "bg-rose-50 text-rose-600" : "bg-slate-100 text-slate-500"
            }`}
          >
            {isBlocked ? (
              <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Package className="h-5 w-5" aria-hidden="true" />
            )}
          </span>
          <p className="text-sm font-semibold text-slate-900">
            {isBlocked ? "Equipment schedule paused by BLOCK guardrail" : "No equipment items available yet"}
          </p>
          <p className="max-w-xs text-xs leading-relaxed text-slate-500">
            {isBlocked
              ? "Resolve the active BLOCK issue in your design or water supply inputs to generate the equipment schedule."
              : "Add rooms, sprinkler heads, or hydraulic inputs to populate the AFSS equipment schedule."}
          </p>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {equipmentSchedule.map((row) => (
            <EquipmentScheduleCard
              key={row.itemCode}
              row={row}
              displayUnitSystem={displayUnitSystem}
              floors={floors}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
