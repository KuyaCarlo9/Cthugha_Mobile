import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { formatValueForDisplay } from "../../../engine/units";
import type { HighCeilingAlert, ZoneComparisonRow } from "../../../schema/v5Submittal.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";
import { formatGoverningZoneSummary, pluralize } from "../mobileDisplayFormatters";

function ZoneComparisonCard({
  row,
  displayUnitSystem,
  isPinnedCard,
}: {
  row: ZoneComparisonRow;
  displayUnitSystem: "SI" | "US";
  isPinnedCard: boolean;
}) {
  const elevText = formatValueForDisplay(row.maxSprinklerElevFt, "LENGTH_FT", displayUnitSystem);
  const flowText = formatValueForDisplay(row.requiredFlowGpm, "FLOW_GPM", displayUnitSystem);
  const pressureText = formatValueForDisplay(row.requiredPressurePsi, "PRESSURE_PSI", displayUnitSystem);

  const cardClass = isPinnedCard
    ? "rounded-xl border border-amber-300 bg-amber-50/40 p-3 shadow-xs"
    : row.isGoverning
      ? "rounded-xl border border-emerald-300 bg-emerald-50/70 p-3 shadow-xs"
      : "rounded-xl border border-slate-200 bg-white p-3";

  return (
    <div data-testid={`zone-comparison-card-${row.zoneKey}`} className={cardClass}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-900">{row.floorName}</div>
          <div className="text-xs font-medium text-slate-600">{row.hazardClass}</div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
          {isPinnedCard ? (
            <span className="inline-flex shrink-0 items-center rounded-full bg-amber-500 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white">
              PINNED
            </span>
          ) : null}
          {row.isGoverning ? (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white">
              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
              GOVERNS
            </span>
          ) : null}
        </div>
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="text-slate-500">Rooms</dt>
          <dd className="font-semibold text-slate-900">{pluralize(row.roomCount, "room")}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Est. Heads</dt>
          <dd className="font-semibold text-slate-900">{pluralize(row.headCountEstimate, "head")}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Max Elevation</dt>
          <dd className="font-semibold text-slate-900">{elevText}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Required Flow</dt>
          <dd className="font-semibold text-slate-900">{flowText}</dd>
        </div>
        <div className="col-span-2">
          <dt className="text-slate-500">Required Pressure</dt>
          <dd className="font-semibold text-slate-900">{pressureText}</dd>
        </div>
      </dl>
    </div>
  );
}

function HighCeilingAlertPill({
  alert,
  displayUnitSystem,
}: {
  alert: HighCeilingAlert;
  displayUnitSystem: "SI" | "US";
}) {
  const isBlock = alert.severity === "BLOCK";
  const heightText = formatValueForDisplay(alert.ceilingHeightFt, "LENGTH_FT", displayUnitSystem);

  return (
    <div
      data-testid={`high-ceiling-alert-${alert.roomId}`}
      className={
        isBlock
          ? "inline-flex items-center gap-1.5 rounded-full border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-800"
          : "inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900"
      }
      title={alert.message}
    >
      {isBlock ? (
        <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-red-600" aria-hidden="true" />
      ) : (
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
      )}
      <span className="truncate">
        {alert.floorName} · {alert.roomLabel} ({heightText}) — {alert.message}
      </span>
    </div>
  );
}

export function ZoneComparisonDrawer() {
  const [isExpanded, setIsExpanded] = useState(false);
  const lastResult = useAFSSStore((state) => state.lastResult);
  const displayUnitSystem = useAFSSStore((state) => state.displayUnitSystem);
  const pinnedGoverningZoneKey = useAFSSStore((state) => state.pinnedGoverningZoneKey);
  const setPinnedGoverningZoneKey = useAFSSStore((state) => state.setPinnedGoverningZoneKey);

  const envelope = lastResult.payload?.multiFloorEnvelope;
  const zoneComparisons = envelope?.zoneComparisons ?? [];
  const highCeilingAlerts = envelope?.highCeilingAlerts ?? [];
  const hasGoverningZone = Boolean(envelope?.governingZoneKey);

  const autoWorstCaseRow =
    zoneComparisons.find((row) => row.isGoverning) ??
    (zoneComparisons.length > 0
      ? zoneComparisons.reduce((best, row) => (row.demandIndex > best.demandIndex ? row : best))
      : undefined);

  const pinnedRow = pinnedGoverningZoneKey
    ? zoneComparisons.find((row) => row.zoneKey === pinnedGoverningZoneKey)
    : undefined;
  const isPinned = Boolean(pinnedRow);
  const activeRow = pinnedRow ?? autoWorstCaseRow;
  const isLowerThanWorstCase = Boolean(
    isPinned && activeRow && autoWorstCaseRow && activeRow.demandIndex < autoWorstCaseRow.demandIndex - 1e-6,
  );

  const governingFloorLabel = activeRow?.floorName ?? envelope?.governingFloorId ?? "Unknown Floor";
  const governingHazardLabel = activeRow?.hazardClass ?? envelope?.governingHazardClass ?? "Unknown Hazard";

  return (
    <section
      data-testid="zone-comparison-drawer"
      className="rounded-2xl border border-slate-200 bg-slate-50/90 p-3 shadow-xs"
    >
      <div className="flex flex-col gap-2">
        {hasGoverningZone && envelope ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                    <span>
                      Governing Zone: {governingFloorLabel} · {governingHazardLabel}
                    </span>
                  </div>
                  {isPinned ? (
                    <span className="inline-flex items-center rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-900">
                      Manual Override
                    </span>
                  ) : null}
                </div>
                {activeRow ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
                    {formatGoverningZoneSummary(activeRow, displayUnitSystem, {
                      isPinned,
                      isLowerThanWorstCase,
                      autoWorstCaseRow,
                    })}
                  </p>
                ) : envelope.governingReason ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{envelope.governingReason}</p>
                ) : null}
              </div>

              <button
                type="button"
                data-testid="zone-comparison-toggle"
                onClick={() => setIsExpanded((prev) => !prev)}
                aria-expanded={isExpanded}
                className="inline-flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 active:bg-slate-100"
              >
                <span>{isExpanded ? "Hide Comparison" : "Compare All Zones"}</span>
                {isExpanded ? (
                  <ChevronUp className="h-4 w-4 text-slate-600" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-slate-600" aria-hidden="true" />
                )}
              </button>
            </div>

            {zoneComparisons.length > 0 ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                <label htmlFor="governing-zone-pin-select" className="block min-w-0 flex-1">
                  <span className="text-[11px] font-semibold text-slate-600">Governing Zone Override</span>
                  <select
                    id="governing-zone-pin-select"
                    name="governingZonePin"
                    data-testid="governing-zone-pin-select"
                    value={isPinned ? (activeRow?.zoneKey ?? "") : ""}
                    onChange={(e) => setPinnedGoverningZoneKey(e.target.value ? e.target.value : null)}
                    className="mt-1 block min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-900 focus:border-sky-600 focus:outline-none"
                    style={{ minHeight: "44px" }}
                  >
                    <option value="">Auto (Worst-Case)</option>
                    {zoneComparisons.map((row) => (
                      <option key={row.zoneKey} value={row.zoneKey}>
                        {row.floorName} · {row.hazardClass}
                      </option>
                    ))}
                  </select>
                </label>

                {isPinned ? (
                  <button
                    type="button"
                    data-testid="reset-governing-pin-btn"
                    onClick={() => setPinnedGoverningZoneKey(null)}
                    className="inline-flex min-h-[44px] shrink-0 items-center justify-center rounded-xl border border-amber-300 bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900 active:bg-slate-100"
                    style={{ minHeight: "44px" }}
                  >
                    Auto (Worst-Case)
                  </button>
                ) : null}
              </div>
            ) : null}

            {isLowerThanWorstCase && autoWorstCaseRow ? (
              <div
                data-testid="lower-demand-pin-warning"
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs leading-relaxed text-amber-950"
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
                <p className="min-w-0 flex-1">
                  The pinned zone demands less than worst-case{" "}
                  <strong>
                    {autoWorstCaseRow.floorName} · {autoWorstCaseRow.hazardClass}
                  </strong>
                  . Pump and tank are currently sized to the pinned zone.
                </p>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-slate-500">Add rooms &amp; place heads to view zone demand proof.</p>
        )}

        {highCeilingAlerts.length > 0 ? (
          <div data-testid="high-ceiling-alerts" className="flex flex-wrap gap-1.5">
            {highCeilingAlerts.map((alert) => (
              <HighCeilingAlertPill
                key={`${alert.roomId}-${alert.severity}`}
                alert={alert}
                displayUnitSystem={displayUnitSystem}
              />
            ))}
          </div>
        ) : null}
      </div>

      {hasGoverningZone && isExpanded && zoneComparisons.length > 0 ? (
        <div data-testid="zone-comparison-cards" className="mt-3 flex flex-col gap-2.5">
          {zoneComparisons.map((row) => (
            <ZoneComparisonCard
              key={row.zoneKey}
              row={row}
              displayUnitSystem={displayUnitSystem}
              isPinnedCard={isPinned && row.zoneKey === activeRow?.zoneKey}
            />
          ))}
        </div>
      ) : null}
    </section>
  );
}
