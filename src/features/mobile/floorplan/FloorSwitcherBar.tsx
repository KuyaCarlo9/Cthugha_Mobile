import { Copy, Pencil, Plus, Trash2 } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { ftToM, mToFt } from "../../../engine/units";
import type { FloorLevelSpec } from "../../../schema/afss.schema";
import type { FloorLevelKind } from "../../../schema/v5Submittal.schema";
import { useAFSSStore } from "../../../store/useAFSSStore";

interface FloorFormState {
  mode: "add" | "edit";
  editingFloorId: string | null;
  kind: FloorLevelKind;
  name: string;
  slabElev: string;
  floorHeight: string;
  error: string | null;
}

const FLOOR_KIND_OPTIONS: ReadonlyArray<[FloorLevelKind, string]> = [
  ["MAIN", "Main"],
  ["MEZZANINE", "Mezzanine"],
  ["BASEMENT", "Basement"],
  ["ROOF", "Roof"],
];

const LABEL_CLASS = "flex flex-col gap-1 text-xs font-semibold text-slate-700";
const INPUT_CLASS =
  "min-h-[44px] rounded-lg border border-slate-300 bg-white px-2.5 text-sm font-medium text-slate-900";

function formatSlabElevation(slabElevationFt: number, unitSystem: "SI" | "US"): string {
  const raw = unitSystem === "SI" ? ftToM(slabElevationFt) : slabElevationFt;
  const normalized = Math.abs(raw) < 0.05 ? 0 : raw;
  return `${normalized >= 0 ? "+" : ""}${normalized.toFixed(1)} ${unitSystem === "SI" ? "m" : "ft"}`;
}

function toDisplayInputValue(feet: number, unitSystem: "SI" | "US"): string {
  return String(Number((unitSystem === "SI" ? ftToM(feet) : feet).toFixed(2)));
}

function convertInputBetweenUnits(rawText: string, fromUnit: "SI" | "US", toUnit: "SI" | "US"): string {
  if (fromUnit === toUnit) return rawText;
  const parsed = Number(rawText);
  return Number.isFinite(parsed)
    ? toDisplayInputValue(fromUnit === "SI" ? mToFt(parsed) : parsed, toUnit)
    : rawText;
}

function getNextFloorDefaults(floors: FloorLevelSpec[], activeFloor: FloorLevelSpec | null) {
  const topFloor =
    floors.length > 0
      ? floors.reduce((highest, curr) => (curr.slabElevationFt > highest.slabElevationFt ? curr : highest))
      : null;
  return {
    kind: "MAIN" as FloorLevelKind,
    name: `${floors.length + 1}F`,
    slabElevationFt: topFloor ? topFloor.slabElevationFt + topFloor.floorToFloorHeightFt : 0,
    floorToFloorHeightFt: activeFloor?.floorToFloorHeightFt ?? topFloor?.floorToFloorHeightFt ?? 12,
  };
}

/**
 * Horizontal floor switcher bar with + Add Floor inline form and
 * Copy / Edit / Delete actions for the active floor.
 */
export function FloorSwitcherBar() {
  const floors = useAFSSStore((s) => s.projectInput.floors);
  const activeFloorId = useAFSSStore((s) => s.activeFloorId);
  const displayUnitSystem = useAFSSStore((s) => s.displayUnitSystem);
  const setActiveFloorId = useAFSSStore((s) => s.setActiveFloorId);
  const addFloor = useAFSSStore((s) => s.addFloor);
  const updateFloor = useAFSSStore((s) => s.updateFloor);
  const copyFloor = useAFSSStore((s) => s.copyFloor);
  const deleteFloor = useAFSSStore((s) => s.deleteFloor);
  const openConfirmDialog = useAFSSStore((s) => s.openConfirmDialog);

  const effectiveFloors = floors ?? [];
  const activeFloor = effectiveFloors.find((f) => f.id === activeFloorId) ?? effectiveFloors[0] ?? null;
  const [formState, setFormState] = useState<FloorFormState | null>(null);
  const prevUnitRef = useRef(displayUnitSystem);

  useEffect(() => {
    const prevUnit = prevUnitRef.current;
    if (prevUnit === displayUnitSystem) return;
    prevUnitRef.current = displayUnitSystem;
    setFormState((curr) =>
      curr
        ? {
            ...curr,
            slabElev: convertInputBetweenUnits(curr.slabElev, prevUnit, displayUnitSystem),
            floorHeight: convertInputBetweenUnits(curr.floorHeight, prevUnit, displayUnitSystem),
          }
        : null,
    );
  }, [displayUnitSystem]);

  useEffect(() => {
    if (formState?.mode === "edit" && (!activeFloor || activeFloor.id !== formState.editingFloorId)) {
      setFormState(null);
    }
  }, [formState, activeFloor]);

  const unitLabel = displayUnitSystem === "SI" ? "m" : "ft";

  const openFloorForm = (
    mode: "add" | "edit",
    values: { kind: FloorLevelKind; name: string; slabElevationFt: number; floorToFloorHeightFt: number },
    editingFloorId: string | null,
  ) => {
    setFormState({
      mode,
      editingFloorId,
      kind: values.kind,
      name: values.name,
      slabElev: toDisplayInputValue(values.slabElevationFt, displayUnitSystem),
      floorHeight: toDisplayInputValue(values.floorToFloorHeightFt, displayUnitSystem),
      error: null,
    });
  };

  const handleToggleAdd = () => {
    if (formState?.mode === "add") {
      setFormState(null);
      return;
    }
    openFloorForm("add", getNextFloorDefaults(effectiveFloors, activeFloor), null);
  };

  const handleToggleEdit = () => {
    if (!activeFloor) return;
    if (formState?.mode === "edit" && formState.editingFloorId === activeFloor.id) {
      setFormState(null);
      return;
    }
    openFloorForm("edit", activeFloor, activeFloor.id);
  };

  const handleSaveFloor = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!formState) return;
    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      setFormState({ ...formState, error: "Enter a floor name (e.g. 1F, Mezzanine)." });
      return;
    }
    const parsedElev = Number(formState.slabElev);
    const parsedHeight = Number(formState.floorHeight);
    if (!Number.isFinite(parsedElev) || !Number.isFinite(parsedHeight) || parsedHeight <= 0) {
      setFormState({ ...formState, error: "Enter valid elevation and positive height values." });
      return;
    }

    const slabElevationFt = displayUnitSystem === "SI" ? mToFt(parsedElev) : parsedElev;
    const floorToFloorHeightFt = Math.max(1, displayUnitSystem === "SI" ? mToFt(parsedHeight) : parsedHeight);
    if (formState.mode === "edit" && formState.editingFloorId) {
      updateFloor(formState.editingFloorId, {
        name: trimmedName,
        kind: formState.kind,
        slabElevationFt,
        floorToFloorHeightFt,
      });
    } else {
      addFloor({ name: trimmedName, kind: formState.kind, slabElevationFt, floorToFloorHeightFt });
    }
    setFormState(null);
  };

  const handleDeleteFloor = () => {
    if (!activeFloor || effectiveFloors.length <= 1) return;
    openConfirmDialog({
      title: `Delete ${activeFloor.name}?`,
      message: `Remove "${activeFloor.name}" and any rooms on this floor?`,
      confirmLabel: "Delete Floor",
      cancelLabel: "Cancel",
      destructive: true,
      onConfirm: () => deleteFloor(activeFloor.id),
    });
  };

  return (
    <section className="flex w-full flex-col gap-2" aria-label="Floor levels">
      <div
        className="mobile-chip-row"
        data-testid="floor-switcher-bar"
        role="tablist"
        aria-label="Floor tabs"
      >
        {effectiveFloors.map((floor) => {
          const isActive = activeFloor?.id === floor.id;
          const elevText = formatSlabElevation(floor.slabElevationFt, displayUnitSystem);
          return (
            <button
              key={floor.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-testid={`floor-tab-${floor.id}`}
              onClick={() => setActiveFloorId(floor.id)}
              className={isActive ? "mobile-chip mobile-chip--active" : "mobile-chip"}
            >
              <span>{floor.name}</span>
              <span className={isActive ? "text-xs text-slate-300" : "text-xs text-slate-500"}>
                {elevText}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          data-testid="add-floor-btn"
          aria-label="Add Floor"
          aria-expanded={formState?.mode === "add"}
          onClick={handleToggleAdd}
          className="mobile-chip border-sky-300 bg-sky-50 text-sky-900"
        >
          <Plus size={15} aria-hidden="true" />
          <span>Add Floor</span>
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="copy-floor-btn"
          disabled={!activeFloor}
          onClick={() => activeFloor && copyFloor(activeFloor.id)}
          className="mobile-btn mobile-btn--secondary flex-1 px-2.5 text-xs"
        >
          <Copy size={14} aria-hidden="true" />
          <span>Copy Floor</span>
        </button>

        <button
          type="button"
          data-testid="edit-floor-btn"
          disabled={!activeFloor}
          aria-expanded={formState?.mode === "edit"}
          onClick={handleToggleEdit}
          className="mobile-btn mobile-btn--secondary flex-1 px-2.5 text-xs"
        >
          <Pencil size={14} aria-hidden="true" />
          <span>Edit Floor</span>
        </button>

        <button
          type="button"
          data-testid="delete-floor-btn"
          disabled={!activeFloor || effectiveFloors.length <= 1}
          onClick={handleDeleteFloor}
          className="mobile-btn mobile-btn--secondary flex-1 border-red-200 bg-red-50 px-2.5 text-xs text-red-800"
        >
          <Trash2 size={14} aria-hidden="true" />
          <span>Delete Floor</span>
        </button>
      </div>

      {formState && (
        <form
          onSubmit={handleSaveFloor}
          data-testid="floor-editor-form"
          className="mobile-card flex flex-col gap-3 border-sky-200"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-900">
              {formState.mode === "edit" ? `Edit ${activeFloor?.name ?? "Floor"}` : "Add Floor Level"}
            </h2>
            <span className="mobile-pill mobile-pill--info">{unitLabel}</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className={LABEL_CLASS}>
              <span>Floor Type</span>
              <select
                value={formState.kind}
                onChange={(e) => setFormState({ ...formState, kind: e.target.value as FloorLevelKind })}
                data-testid="floor-kind-select"
                className={INPUT_CLASS}
              >
                {FLOOR_KIND_OPTIONS.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            <label className={LABEL_CLASS}>
              <span>Floor Name</span>
              <input
                type="text"
                value={formState.name}
                onChange={(e) => setFormState({ ...formState, name: e.target.value })}
                placeholder="e.g. 2F"
                data-testid="floor-name-input"
                className={INPUT_CLASS}
              />
            </label>

            {(
              [
                ["slabElev", `Slab Elevation (${unitLabel})`, "floor-elevation-input", undefined],
                [
                  "floorHeight",
                  `Floor Height (${unitLabel})`,
                  "floor-height-input",
                  displayUnitSystem === "SI" ? "0.4" : "1",
                ],
              ] as const
            ).map(([fieldKey, labelText, testId, minVal]) => (
              <label key={fieldKey} className={LABEL_CLASS}>
                <span>{labelText}</span>
                <input
                  type="number"
                  step="0.1"
                  min={minVal}
                  value={formState[fieldKey]}
                  onChange={(e) => setFormState({ ...formState, [fieldKey]: e.target.value })}
                  data-testid={testId}
                  className={INPUT_CLASS}
                />
              </label>
            ))}
          </div>

          {formState.error && (
            <p className="text-xs font-medium text-red-700" role="alert">
              {formState.error}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              data-testid="cancel-floor-btn"
              onClick={() => setFormState(null)}
              className="mobile-btn mobile-btn--secondary"
            >
              Cancel
            </button>
            <button type="submit" data-testid="save-floor-btn" className="mobile-btn mobile-btn--primary">
              Save Floor
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
