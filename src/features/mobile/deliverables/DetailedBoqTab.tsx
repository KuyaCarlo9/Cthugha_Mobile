import { AlertCircle, PackageOpen, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import type { FloorLevelSpec, PricedBoqLine, SubmittalCurrency } from "../../../schema/v5Submittal.schema";
import { type DisplayUnitSystem, useAFSSStore } from "../../../store/useAFSSStore";
import { formatEquipmentTextForUnits, formatPipeQuantityForUnits } from "../mobileDisplayFormatters";
import { getSyncedPricedBoq } from "./submittalEquipmentSync";

function formatMoney(amount: number, currency: SubmittalCurrency): string {
  const symbol = currency === "USD" ? "$" : "₱";
  const safe = Number.isFinite(amount) ? amount : 0;
  return `${symbol}${safe.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

interface BoqLineCardProps {
  line: PricedBoqLine;
  currency: SubmittalCurrency;
  unitSystem: DisplayUnitSystem;
  floors?: readonly FloorLevelSpec[];
  onOverrideChange: (itemCode: string, unitPrice: number) => void;
  onResetLine: (itemCode: string) => void;
}

function BoqLineCard({
  line,
  currency,
  unitSystem,
  floors,
  onOverrideChange,
  onResetLine,
}: BoqLineCardProps) {
  const [draft, setDraft] = useState(() => String(line.unitPrice));
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) {
      setDraft(String(line.unitPrice));
    }
  }, [line.unitPrice, isFocused]);

  const symbol = currency === "USD" ? "$" : "₱";
  const displayDescription = formatEquipmentTextForUnits(line.description, unitSystem, floors);
  const displaySpecification = formatEquipmentTextForUnits(line.specification, unitSystem, floors);
  const displayQty = formatPipeQuantityForUnits(line.quantity, line.unit, unitSystem);

  const handleInputChange = (raw: string) => {
    setDraft(raw);
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed) && parsed >= 0) {
      onOverrideChange(line.itemCode, parsed);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const parsed = Number(draft.trim());
    if (draft.trim().length === 0 || !Number.isFinite(parsed) || parsed < 0) {
      setDraft(String(line.unitPrice));
    }
  };

  return (
    <article
      data-testid={`boq-line-card-${line.itemCode}`}
      className={
        line.isOverridden
          ? "rounded-xl border border-amber-300 bg-amber-50/40 p-3 shadow-xs"
          : "rounded-xl border border-slate-200 bg-white p-3 shadow-xs"
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-700">
              {line.category}
            </span>
            <span className="font-mono text-[11px] text-slate-500">{line.itemCode}</span>
            {line.isOverridden ? (
              <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                Custom Rate
              </span>
            ) : null}
          </div>
          <h3 className="mt-1 text-sm font-semibold leading-snug text-slate-900">{displayDescription}</h3>
          <p className="mt-0.5 text-xs text-slate-600">{displaySpecification}</p>
        </div>

        <div className="shrink-0 text-right">
          <div className="text-[11px] font-medium text-slate-500">Amount</div>
          <div className="text-sm font-bold text-slate-900">{formatMoney(line.amount, currency)}</div>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-100 pt-2.5">
        <div>
          <div className="text-[11px] font-medium text-slate-500">Quantity</div>
          <div className="mt-1 text-sm font-semibold text-slate-900">
            {displayQty.quantity.toLocaleString("en-US", { maximumFractionDigits: 2 })} {displayQty.unit}
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between gap-1">
            <label
              htmlFor={`boq-unit-price-${line.itemCode}`}
              className="text-[11px] font-medium text-slate-600"
            >
              Unit Price ({symbol})
            </label>
            {line.isOverridden ? (
              <button
                type="button"
                data-testid={`boq-reset-line-${line.itemCode}`}
                onClick={() => onResetLine(line.itemCode)}
                aria-label={`Reset unit price for ${displayDescription}`}
                className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                Reset
              </button>
            ) : null}
          </div>
          <input
            id={`boq-unit-price-${line.itemCode}`}
            name={`boqUnitPrice_${line.itemCode}`}
            data-testid={`boq-unit-price-${line.itemCode}`}
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={draft}
            onFocus={() => setIsFocused(true)}
            onBlur={handleBlur}
            onChange={(e) => handleInputChange(e.target.value)}
            aria-label={`Unit price in ${currency} for ${displayDescription}`}
            className="mt-1 min-h-[38px] w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-right text-sm font-semibold text-slate-900 focus:border-sky-600 focus:outline-none"
          />
        </div>
      </div>
    </article>
  );
}

export function DetailedBoqTab() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const lastResult = useAFSSStore((s) => s.lastResult);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setSubmittalCurrency = useAFSSStore((s) => s.setSubmittalCurrency);
  const setUnitPriceOverride = useAFSSStore((s) => s.setUnitPriceOverride);
  const clearUnitPriceOverride = useAFSSStore((s) => s.clearUnitPriceOverride);
  const clearAllUnitPriceOverrides = useAFSSStore((s) => s.clearAllUnitPriceOverrides);

  const pricedBoq = getSyncedPricedBoq(projectInput, lastResult);
  const activeCurrency: SubmittalCurrency =
    projectInput.submittalPackage?.currency ?? pricedBoq?.currency ?? "PHP";
  const overrideCount = Object.keys(projectInput.submittalPackage?.unitPriceOverrides ?? {}).length;

  return (
    <section data-testid="detailed-boq-tab" className="flex flex-col gap-3">
      <div className="rounded-xl border border-slate-200 bg-white p-3 shadow-xs">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Detailed Bill of Quantities</h2>
            <p className="text-xs text-slate-600">Editable unit rates with automatic totals</p>
          </div>
          {overrideCount > 0 ? (
            <button
              type="button"
              data-testid="boq-reset-all-overrides"
              onClick={clearAllUnitPriceOverrides}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-900 hover:bg-amber-100"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Reset to Standard
            </button>
          ) : null}
        </div>

        <fieldset
          aria-label="Bill of quantities currency"
          className="mt-2.5 grid grid-cols-2 gap-1.5 rounded-lg border-0 bg-slate-100 p-1"
        >
          <button
            type="button"
            data-testid="boq-currency-toggle-php"
            aria-pressed={activeCurrency === "PHP"}
            onClick={() => setSubmittalCurrency("PHP")}
            className={
              activeCurrency === "PHP"
                ? "min-h-[40px] rounded-md border border-sky-700 bg-sky-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs"
                : "min-h-[40px] rounded-md border-0 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            }
          >
            PHP (₱)
          </button>
          <button
            type="button"
            data-testid="boq-currency-toggle-usd"
            aria-pressed={activeCurrency === "USD"}
            onClick={() => setSubmittalCurrency("USD")}
            className={
              activeCurrency === "USD"
                ? "min-h-[40px] rounded-md border border-sky-700 bg-sky-700 px-3 py-1.5 text-xs font-bold text-white shadow-xs"
                : "min-h-[40px] rounded-md border-0 bg-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
            }
          >
            USD ($)
          </button>
        </fieldset>
      </div>

      {!pricedBoq || pricedBoq.lines.length === 0 ? (
        <div
          data-testid="boq-empty-state"
          className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center"
        >
          <PackageOpen className="mx-auto h-7 w-7 text-slate-400" aria-hidden="true" />
          <h3 className="mt-2 text-sm font-semibold text-slate-900">Bill of Quantities is not ready yet</h3>
          <p className="mt-1 text-xs text-slate-600">
            {lastResult.status === "BLOCK"
              ? "Resolve active guardrail blocks or add protected rooms/sprinkler heads to generate priced BOQ lines."
              : "Add protected rooms or sprinkler heads in the floor plan to generate priced BOQ lines."}
          </p>
        </div>
      ) : (
        <>
          <div
            data-testid="boq-summary-card"
            className="rounded-xl border border-slate-200 bg-slate-900 p-3.5 text-white shadow-xs"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-300">
                Cost Summary ({pricedBoq.currency})
              </span>
              <span className="text-xs text-slate-400">{pricedBoq.lines.length} line items</span>
            </div>

            <dl className="mt-2.5 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-300">Material Subtotal</dt>
                <dd className="font-semibold text-white">
                  {formatMoney(pricedBoq.materialSubtotal, pricedBoq.currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-300">Labor &amp; Mobilization</dt>
                <dd className="font-semibold text-white">
                  {formatMoney(pricedBoq.laborMobilizationAmount, pricedBoq.currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <dt className="text-slate-300">Overhead &amp; Contingency</dt>
                <dd className="font-semibold text-white">
                  {formatMoney(pricedBoq.overheadContingencyAmount, pricedBoq.currency)}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-slate-700 pt-2 text-sm">
                <dt className="font-bold text-slate-100">Grand Total</dt>
                <dd data-testid="boq-grand-total" className="font-bold text-emerald-400">
                  {formatMoney(pricedBoq.grandTotal, pricedBoq.currency)}
                </dd>
              </div>
            </dl>

            <p className="mt-2.5 flex items-start gap-1.5 rounded-lg bg-slate-800/90 px-2.5 py-2 text-[11px] text-amber-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
              <span>Heuristic baseline rates — verify with supplier quotes.</span>
            </p>
          </div>

          <div className="flex flex-col gap-2.5">
            {pricedBoq.lines.map((line) => (
              <BoqLineCard
                key={line.itemCode}
                line={line}
                currency={pricedBoq.currency}
                unitSystem={displayUnitSystem}
                floors={projectInput.floors}
                onOverrideChange={setUnitPriceOverride}
                onResetLine={clearUnitPriceOverride}
              />
            ))}
          </div>
        </>
      )}
    </section>
  );
}
