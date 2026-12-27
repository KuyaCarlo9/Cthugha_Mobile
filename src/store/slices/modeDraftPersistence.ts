import type { ProjectInput } from "../../schema/afss.schema";
import { parseAndMigrateProjectInput } from "../../schema/migrations";

export const QUICK_DRAFT_STORAGE_KEY = "cthugha_afss_quick_draft_v5" as const;
export const FLOORPLAN_DRAFT_STORAGE_KEY = "cthugha_afss_floorplan_draft_v5" as const;

export type ProjectModeKind = "QUICK_COMPUTE" | "FLOOR_PLAN";

export interface FloorPlanDraftSnapshot<TZone = Record<string, unknown>, THead = Record<string, unknown>> {
  projectInput: ProjectInput;
  activeFloorId: string | null;
  zoneCadMetaById: TZone;
  headCadMetaById: THead;
  hasManualSprinklerEdits: boolean;
  pinnedGoverningZoneKey: string | null;
}

function getSafeLocalStorage(): Storage | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return null;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Infers which v5 mode (`QUICK_COMPUTE` vs `FLOOR_PLAN`) owns a saved project input.
 */
export function inferSavedProjectMode(input: ProjectInput): ProjectModeKind {
  if (input.network.kind === "graph" || (input.floors !== undefined && input.floors.length > 0)) {
    return "FLOOR_PLAN";
  }
  return "QUICK_COMPUTE";
}

export function loadQuickDraft(): ProjectInput | null {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(QUICK_DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    return parseAndMigrateProjectInput(raw);
  } catch {
    return null;
  }
}

export function saveQuickDraft(input: ProjectInput): void {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(QUICK_DRAFT_STORAGE_KEY, JSON.stringify(input));
  } catch {
    // Ignore storage quota or restricted-environment errors gracefully.
  }
}

export function loadFloorPlanDraft<
  TZone = Record<string, unknown>,
  THead = Record<string, unknown>,
>(): FloorPlanDraftSnapshot<TZone, THead> | null {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return null;
  }
  try {
    const raw = storage.getItem(FLOORPLAN_DRAFT_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed)) {
      return null;
    }

    const projectInput = parseAndMigrateProjectInput(parsed.projectInput);
    const activeFloorId = parsed.activeFloorId;
    if (activeFloorId !== null && typeof activeFloorId !== "string") {
      return null;
    }
    if (!isPlainRecord(parsed.zoneCadMetaById) || !isPlainRecord(parsed.headCadMetaById)) {
      return null;
    }
    if (typeof parsed.hasManualSprinklerEdits !== "boolean") {
      return null;
    }
    const pinnedGoverningZoneKey = parsed.pinnedGoverningZoneKey;
    if (pinnedGoverningZoneKey !== null && typeof pinnedGoverningZoneKey !== "string") {
      return null;
    }

    return {
      projectInput,
      activeFloorId,
      zoneCadMetaById: parsed.zoneCadMetaById as TZone,
      headCadMetaById: parsed.headCadMetaById as THead,
      hasManualSprinklerEdits: parsed.hasManualSprinklerEdits,
      pinnedGoverningZoneKey,
    };
  } catch {
    return null;
  }
}

export function saveFloorPlanDraft<TZone = Record<string, unknown>, THead = Record<string, unknown>>(
  snapshot: FloorPlanDraftSnapshot<TZone, THead>,
): void {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return;
  }
  try {
    storage.setItem(FLOORPLAN_DRAFT_STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota or restricted-environment errors gracefully.
  }
}

export function clearModeDrafts(): void {
  const storage = getSafeLocalStorage();
  if (!storage) {
    return;
  }
  try {
    storage.removeItem(QUICK_DRAFT_STORAGE_KEY);
    storage.removeItem(FLOORPLAN_DRAFT_STORAGE_KEY);
  } catch {
    // Ignore storage access errors gracefully.
  }
}
