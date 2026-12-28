import { Anchor, Boxes, CircleDot, GitMerge, PackageOpen, Ruler, ShieldCheck, Wrench } from "lucide-react";
import type { ReactNode } from "react";
import pipesCatalog from "../../../data/catalogs/pipes.json";
import { ftToM } from "../../../engine/units";
import type { NominalPipeSize, PipeMaterialId } from "../../../schema/afss.schema";
import { type DisplayUnitSystem, useAFSSStore } from "../../../store/useAFSSStore";
import { formatEnumLabel, formatEquipmentTextForUnits, pluralize } from "../mobileDisplayFormatters";
import { getSyncedTakeoffExtras } from "./submittalEquipmentSync";

const LB_TO_KG = 0.45359237;

function formatPipeLength(lengthFt: number, unitSystem: DisplayUnitSystem): string {
  return unitSystem === "SI" ? `${ftToM(lengthFt).toFixed(2)} m` : `${lengthFt.toFixed(1)} ft`;
}

function formatWeight(weightLb: number, unitSystem: DisplayUnitSystem): string {
  return unitSystem === "SI" ? `${(weightLb * LB_TO_KG).toFixed(1)} kg` : `${weightLb.toFixed(1)} lb`;
}

function getMaterialLabel(materialId: PipeMaterialId): string {
  const mat = (pipesCatalog.materials as Record<string, { label?: string } | undefined>)[materialId];
  return mat?.label ?? materialId.replace(/_/g, " ");
}

function formatDiameter(
  nominalIn: NominalPipeSize,
  materialId: PipeMaterialId,
  unitSystem: DisplayUnitSystem,
): string {
  if (unitSystem === "SI") {
    const mat = (
      pipesCatalog.materials as Record<string, { dnMm?: Record<string, number | undefined> } | undefined>
    )[materialId];
    const dn = mat?.dnMm?.[nominalIn];
    if (typeof dn === "number") {
      return `DN ${dn} (${nominalIn}")`;
    }
  }
  return `${nominalIn}" nominal`;
}

interface GroupCardProps {
  title: string;
  badge: string;
  icon: ReactNode;
  testId: string;
  emptyText: string;
  isEmpty: boolean;
  children: ReactNode;
}

function TakeoffGroupCard({ title, badge, icon, testId, emptyText, isEmpty, children }: GroupCardProps) {
  return (
    <section data-testid={testId} className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-xs">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700">
            {icon}
          </span>
          <h3 className="truncate text-sm font-bold text-slate-900">{title}</h3>
        </div>
        <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
          {badge}
        </span>
      </div>
      <div className="mt-2.5 flex flex-col gap-2">
        {isEmpty ? <p className="text-xs text-slate-500">{emptyText}</p> : children}
      </div>
    </section>
  );
}

function TakeoffRow({ title, subtitle, value }: { title: string; subtitle: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2">
      <div className="min-w-0">
        <div className="truncate text-xs font-semibold text-slate-900">{title}</div>
        <div className="text-[11px] text-slate-600">{subtitle}</div>
      </div>
      <span className="shrink-0 text-sm font-bold text-slate-900">{value}</span>
    </div>
  );
}

export function MaterialTakeoffTab() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);

  const boqSummary = lastResult.payload?.boqSummary;
  const hangerSchedule = lastResult.payload?.hangerSeismicSchedule;
  const takeoffExtras = getSyncedTakeoffExtras(projectInput, lastResult);

  if (!boqSummary) {
    return (
      <div
        data-testid="takeoff-empty-state"
        className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center"
      >
        <PackageOpen className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
        <h3 className="mt-2 text-sm font-semibold text-slate-900">Quantity of Materials is not ready yet</h3>
        <p className="mt-1 text-xs text-slate-600">
          {lastResult.status === "BLOCK"
            ? "Resolve active guardrail blocks to generate the grouped material takeoff."
            : "Complete required system inputs to generate the grouped material takeoff."}
        </p>
      </div>
    );
  }

  const totalFittings = boqSummary.fittingLines.reduce((sum, item) => sum + item.count, 0);
  const totalReducers = boqSummary.reducerLines.reduce((sum, item) => sum + item.count, 0);
  const totalValves = boqSummary.valveLines.reduce((sum, item) => sum + item.count, 0);

  return (
    <div data-testid="material-takeoff-tab" className="flex flex-col gap-3">
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
        <h2 className="text-sm font-bold text-slate-900">Quantity of Materials</h2>
        <p className="mt-0.5 text-xs text-slate-600">
          Grouped takeoff in {displayUnitSystem === "SI" ? "Metric (m, kg, DN)" : "US Customary (ft, lb, in)"}
        </p>
      </div>

      <TakeoffGroupCard
        title="Sprinkler Heads"
        badge={pluralize(boqSummary.totalSprinklerHeads, "head")}
        icon={<CircleDot className="h-4 w-4" aria-hidden="true" />}
        testId="takeoff-group-sprinklers"
        isEmpty={boqSummary.sprinklerLines.length === 0}
        emptyText="No sprinkler heads scheduled."
      >
        {boqSummary.sprinklerLines.map((line, idx) => (
          <TakeoffRow
            key={`${line.orientation}-${line.kFactor}-${line.temperatureRatingF}-${idx}`}
            title={`${formatEnumLabel(line.orientation)} Head · K-${line.kFactor.toFixed(1)}`}
            subtitle={`${line.temperatureRatingF}°F rating`}
            value={pluralize(line.count, "head")}
          />
        ))}
      </TakeoffGroupCard>

      <TakeoffGroupCard
        title="Pipes by Material & Size"
        badge={formatPipeLength(boqSummary.totalPipeLengthFt, displayUnitSystem)}
        icon={<Ruler className="h-4 w-4" aria-hidden="true" />}
        testId="takeoff-group-pipes"
        isEmpty={boqSummary.pipeLines.length === 0}
        emptyText="No pipe runs scheduled."
      >
        {boqSummary.pipeLines.map((line) => (
          <TakeoffRow
            key={`${line.materialId}-${line.nominalIn}`}
            title={formatEquipmentTextForUnits(getMaterialLabel(line.materialId), displayUnitSystem)}
            subtitle={formatDiameter(line.nominalIn, line.materialId, displayUnitSystem)}
            value={formatPipeLength(line.totalLengthFt, displayUnitSystem)}
          />
        ))}
      </TakeoffGroupCard>

      <TakeoffGroupCard
        title="Fittings"
        badge={pluralize(totalFittings, "pc")}
        icon={<Wrench className="h-4 w-4" aria-hidden="true" />}
        testId="takeoff-group-fittings"
        isEmpty={boqSummary.fittingLines.length === 0}
        emptyText="No fittings scheduled."
      >
        {boqSummary.fittingLines.map((line) => (
          <TakeoffRow
            key={`${line.type}-${line.nominalIn}`}
            title={formatEnumLabel(line.type)}
            subtitle={`${line.nominalIn}" nominal`}
            value={pluralize(line.count, "pc")}
          />
        ))}
      </TakeoffGroupCard>

      <TakeoffGroupCard
        title="Reducers"
        badge={pluralize(totalReducers, "pc")}
        icon={<GitMerge className="h-4 w-4" aria-hidden="true" />}
        testId="takeoff-group-reducers"
        isEmpty={boqSummary.reducerLines.length === 0}
        emptyText="No reducers scheduled."
      >
        {boqSummary.reducerLines.map((line, idx) => (
          <TakeoffRow
            key={`${line.kind}-${line.label}-${idx}`}
            title={formatEquipmentTextForUnits(line.label, displayUnitSystem)}
            subtitle={formatEnumLabel(line.kind)}
            value={pluralize(line.count, "pc")}
          />
        ))}
      </TakeoffGroupCard>

      <TakeoffGroupCard
        title="Valves & Trim"
        badge={pluralize(totalValves, "pc")}
        icon={<Boxes className="h-4 w-4" aria-hidden="true" />}
        testId="takeoff-group-valves"
        isEmpty={boqSummary.valveLines.length === 0}
        emptyText="No riser or system valves scheduled."
      >
        {boqSummary.valveLines.map((line) => (
          <TakeoffRow
            key={`${line.valveId}-${line.nominalIn}`}
            title={formatEquipmentTextForUnits(line.label, displayUnitSystem)}
            subtitle={`${line.nominalIn}" nominal`}
            value={pluralize(line.count, "pc")}
          />
        ))}
      </TakeoffGroupCard>

      <TakeoffGroupCard
        title="Hangers & Seismic Bracing"
        badge={pluralize(hangerSchedule?.totalHangers ?? 0, "hanger")}
        icon={<Anchor className="h-4 w-4" aria-hidden="true" />}
        testId="takeoff-group-hangers"
        isEmpty={!hangerSchedule || hangerSchedule.lines.length === 0}
        emptyText="No hanger or seismic bracing lines computed."
      >
        {hangerSchedule ? (
          <>
            <dl className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
              <div>
                <dt className="text-slate-500">Water-Filled Weight</dt>
                <dd className="font-bold text-slate-900">
                  {formatWeight(hangerSchedule.totalWaterFilledWeightLb, displayUnitSystem)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Seismic Lateral Load</dt>
                <dd className="font-bold text-slate-900">
                  {formatWeight(hangerSchedule.totalSeismicLateralLoadLb, displayUnitSystem)}
                </dd>
              </div>
              <div className="col-span-2 text-slate-500">
                Seismic Factor Cp = {hangerSchedule.seismicFactorCp.toFixed(2)} · {hangerSchedule.citation}
              </div>
            </dl>
            {hangerSchedule.lines.map((line) => (
              <div
                key={`${line.materialId}-${line.nominalIn}`}
                className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {formatDiameter(line.nominalIn, line.materialId, displayUnitSystem)} ·{" "}
                    {formatPipeLength(line.totalLengthFt, displayUnitSystem)}
                  </span>
                  <span className="shrink-0 font-bold text-slate-900">
                    {pluralize(line.hangerCount, "hanger")}
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-slate-600">
                  <span>Max spacing: {formatPipeLength(line.maxHangerSpacingFt, displayUnitSystem)}</span>
                  <span>Weight: {formatWeight(line.totalWeightLb, displayUnitSystem)}</span>
                  <span>Lateral: {formatWeight(line.seismicLateralLoadLb, displayUnitSystem)}</span>
                </div>
              </div>
            ))}
          </>
        ) : null}
      </TakeoffGroupCard>

      {takeoffExtras.length > 0 ? (
        <TakeoffGroupCard
          title="Auxiliary Fire Protection Equipment"
          badge={pluralize(
            takeoffExtras.reduce((sum, item) => sum + item.count, 0),
            "item",
          )}
          icon={<ShieldCheck className="h-4 w-4" aria-hidden="true" />}
          testId="takeoff-group-auxiliary-equipment"
          isEmpty={false}
          emptyText="No auxiliary fire protection equipment placed."
        >
          {takeoffExtras.map((extra) => (
            <TakeoffRow
              key={extra.code}
              title={`${extra.code} · ${extra.label}`}
              subtitle={extra.detail}
              value={pluralize(extra.count, extra.unit)}
            />
          ))}
        </TakeoffGroupCard>
      ) : null}
    </div>
  );
}
