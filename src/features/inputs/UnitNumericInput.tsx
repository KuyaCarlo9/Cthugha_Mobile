import { useState, type InputHTMLAttributes } from "react";
import { convertSIToUS, convertUSToSI } from "../../engine/units";
import type { UnitCategory } from "../../schema/afss.schema";
import type { DisplayUnitSystem } from "../../store/useAFSSStore";

export interface UnitNumericInputProps
  extends Omit<
    InputHTMLAttributes<HTMLInputElement>,
    "value" | "onChange" | "type" | "min" | "max" | "step"
  > {
  valueUS: number | undefined;
  unitCategory: UnitCategory;
  displayUnitSystem: DisplayUnitSystem;
  onCommitUS: (nextValueUS: number | undefined) => void;
  allowEmpty?: boolean;
  /** Minimum accepted value in canonical US units before committing to the store. */
  minUS?: number;
  /** Maximum accepted value in canonical US units before committing to the store. */
  maxUS?: number;
  /** Whether minUS is strictly exclusive (> minUS) rather than inclusive (>= minUS). */
  strictMin?: boolean;
  /** Decimal precision shown when unfocused. */
  displayDecimalsSI?: number;
  displayDecimalsUS?: number;
  /** Optional unit badge text rendered inside the input wrapper. */
  unitBadge?: string;
}

function formatUnfocusedDraft(
  valueUS: number | undefined,
  unitCategory: UnitCategory,
  displayUnitSystem: DisplayUnitSystem,
  decimalsSI: number,
  decimalsUS: number,
): string {
  if (valueUS === undefined || !Number.isFinite(valueUS)) {
    return "";
  }
  const rawDisplay = displayUnitSystem === "SI" ? convertUSToSI(valueUS, unitCategory) : valueUS;
  const maxDecimals = displayUnitSystem === "SI" ? decimalsSI : decimalsUS;
  const rounded = Number(rawDisplay.toFixed(maxDecimals));
  return String(rounded);
}

export function UnitNumericInput({
  valueUS,
  unitCategory,
  displayUnitSystem,
  onCommitUS,
  allowEmpty = false,
  minUS,
  maxUS,
  strictMin = false,
  displayDecimalsSI = 3,
  displayDecimalsUS = 3,
  unitBadge,
  className = "",
  readOnly,
  id,
  name,
  onFocus,
  onBlur,
  ...rest
}: UnitNumericInputProps) {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState("");

  const syncedDisplay = formatUnfocusedDraft(
    valueUS,
    unitCategory,
    displayUnitSystem,
    displayDecimalsSI,
    displayDecimalsUS,
  );

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setDraft(syncedDisplay);
    setIsFocused(true);
    onFocus?.(e);
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);

    const trimmed = raw.trim();
    if (trimmed === "") {
      if (allowEmpty) {
        onCommitUS(undefined);
      }
      return;
    }

    const parsedDisplay = Number(trimmed);
    if (!Number.isFinite(parsedDisplay)) {
      return;
    }

    const canonicalUS =
      displayUnitSystem === "SI" ? convertSIToUS(parsedDisplay, unitCategory) : parsedDisplay;

    if (!Number.isFinite(canonicalUS)) {
      return;
    }

    if (minUS !== undefined) {
      if (strictMin ? canonicalUS <= minUS : canonicalUS < minUS) {
        return;
      }
    }
    if (maxUS !== undefined && canonicalUS > maxUS) {
      return;
    }

    onCommitUS(canonicalUS);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    if (draft.trim() === "" && allowEmpty) {
      onCommitUS(undefined);
    }
    onBlur?.(e);
  };

  return (
    <div className="relative flex items-center w-full">
      <input
        {...rest}
        id={id}
        name={name ?? id}
        type="text"
        inputMode="decimal"
        readOnly={readOnly}
        value={isFocused && !readOnly ? draft : syncedDisplay}
        onFocus={handleFocus}
        onChange={handleChange}
        onBlur={handleBlur}
        className={`w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 shadow-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20 disabled:bg-slate-100 disabled:text-slate-500 read-only:bg-slate-100 read-only:text-slate-600 ${unitBadge ? "pr-14" : ""} ${className}`}
      />
      {unitBadge ? (
        <span className="pointer-events-none absolute right-2.5 text-xs font-medium text-slate-500">
          {unitBadge}
        </span>
      ) : null}
    </div>
  );
}
