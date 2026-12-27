import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, ShieldAlert } from "lucide-react";
import { useState } from "react";
import { formatValueForDisplay } from "../../../engine/units";
import type { HighCeilingAlert, ZoneComparisonRow } from "../../../schema/v5Submittal.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";

function ZoneComparisonCard({
  row,
  displayUnitSystem,
}: {
  row: ZoneComparisonRow;
  displayUnitSystem: "SI" | "US";
}) {
  const elevText = formatValueForDisplay(row.maxSprinklerElevFt, "LENGTH_FT", displayUnitSystem);
  const flowText = formatValueForDisplay(row.requiredFlowGpm, "FLOW_GPM", displayUnitSystem);
  const pressureText = formatValueForDisplay(row.requiredPressurePsi, "PRESSURE_PSI", displayUnitSystem);

  return (
    <div
      data-testid={`zone-comparison-card-${row.zoneKey}`}
      className={
        row.isGoverning
          ? "rounded-xl border border-emerald-300 bg-emerald-50/70 p-3 shadow-xs"
          : "rounded-xl border border-slate-200 bg-white p-3"
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold text-slate-900">{row.floorName}</div>
          <div className="text-xs font-medium text-slate-600">{row.hazardClass}</div>
        </div>
        {row.isGoverning ? (
          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-white">
            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
            GOVERNS
          </span>
        ) : null}
      </div>

      <dl className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
        <div>
          <dt className="text-slate-500">Rooms</dt>
          <dd className="font-semibold text-slate-900">{row.roomCount}</dd>
        </div>
        <div>
          <dt className="text-slate-500">Est. Heads</dt>
          <dd className="font-semibold text-slate-900">{row.headCountEstimate}</dd>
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

  const envelope = lastResult.payload?.multiFloorEnvelope;
  const zoneComparisons = envelope?.zoneComparisons ?? [];
  const highCeilingAlerts = envelope?.highCeilingAlerts ?? [];
  const hasGoverningZone = Boolean(envelope?.governingZoneKey);

  const governingRow = hasGoverningZone
    ? zoneComparisons.find((row) => row.isGoverning || row.zoneKey === envelope?.governingZoneKey)
    : undefined;

  const governingFloorLabel = governingRow?.floorName ?? envelope?.governingFloorId ?? "Unknown Floor";
  const governingHazardLabel =
    governingRow?.hazardClass ?? envelope?.governingHazardClass ?? "Unknown Hazard";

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
                <div className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-900">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" aria-hidden="true" />
                  <span>
                    Governing Zone: {governingFloorLabel} · {governingHazardLabel}
                  </span>
                </div>
                {envelope.governingReason ? (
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
            <ZoneComparisonCard key={row.zoneKey} row={row} displayUnitSystem={displayUnitSystem} />
          ))}
        </div>
      ) : null}
    </section>
  );
}
