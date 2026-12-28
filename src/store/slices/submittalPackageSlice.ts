import generalNotesTemplates from "../../data/catalogs/generalNotesTemplates.json";
import type { ProjectInput } from "../../schema/afss.schema";
import type {
  ProgramPhaseInput,
  SubmittalCurrency,
  SubmittalPackageConfig,
} from "../../schema/v5Submittal.schema";

export interface SubmittalMetaPatch {
  ownerName?: string;
  projectLocation?: string;
  title?: string;
  preparedByPme?: string;
  prcLicenseNo?: string;
}

export interface SubmittalPackageSliceDeps {
  applyProjectInput: (updater: (prev: ProjectInput) => ProjectInput) => void;
}

export interface SubmittalPackageSlice {
  updateSubmittalMeta: (patch: SubmittalMetaPatch) => void;
  setSubmittalCurrency: (currency: SubmittalCurrency, resetOverrides?: boolean) => void;
  setGeneralNotesPage: (page: 1 | 2, notes: string[]) => void;
  resetGeneralNotesToStandard: (page?: 1 | 2) => void;
  setUnitPriceOverride: (itemCode: string, unitPrice: number) => void;
  clearUnitPriceOverride: (itemCode: string) => void;
  clearAllUnitPriceOverrides: () => void;
  setProgramStartDate: (isoDate: string) => void;
  setProgramPhases: (phases: ProgramPhaseInput[]) => void;
  updateProgramPhase: (phaseId: string, patch: Partial<Omit<ProgramPhaseInput, "id">>) => void;
  resetProgramPhasesToAuto: () => void;
}

export function getDefaultSubmittalPackage(): SubmittalPackageConfig {
  return {
    currency: "PHP",
    ownerName: "",
    projectLocation: "",
    generalNotesPage1: [...generalNotesTemplates.page1Notes],
    generalNotesPage2: [...generalNotesTemplates.page2Notes],
    unitPriceOverrides: {},
    programStartDateIso: "",
    programPhases: [],
  };
}

function ensureSubmittalPackage(existing?: SubmittalPackageConfig): SubmittalPackageConfig {
  if (!existing) {
    return getDefaultSubmittalPackage();
  }
  return {
    currency: existing.currency,
    ownerName: existing.ownerName,
    projectLocation: existing.projectLocation,
    generalNotesPage1: [...existing.generalNotesPage1],
    generalNotesPage2: [...existing.generalNotesPage2],
    unitPriceOverrides: { ...existing.unitPriceOverrides },
    programStartDateIso: existing.programStartDateIso,
    programPhases: existing.programPhases.map((phase) => ({ ...phase })),
    ...(existing.canvasEquipment !== undefined
      ? { canvasEquipment: existing.canvasEquipment.map((marker) => ({ ...marker })) }
      : {}),
    ...(existing.blueprintLayers !== undefined ? { blueprintLayers: { ...existing.blueprintLayers } } : {}),
  };
}

function sanitizeDurationDays(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(1, Math.round(value));
}

function sanitizeWeightPct(value: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(100, Math.max(0, value));
}

export function createSubmittalPackageSlice(deps: SubmittalPackageSliceDeps): SubmittalPackageSlice {
  const { applyProjectInput } = deps;

  return {
    updateSubmittalMeta: (patch) => {
      applyProjectInput((prev) => {
        const hasProjectMetaUpdate =
          patch.title !== undefined || patch.preparedByPme !== undefined || patch.prcLicenseNo !== undefined;
        const hasPackageMetaUpdate = patch.ownerName !== undefined || patch.projectLocation !== undefined;

        if (!hasProjectMetaUpdate && !hasPackageMetaUpdate) {
          return prev;
        }

        const nextProjectMeta = hasProjectMetaUpdate
          ? {
              ...prev.projectMeta,
              ...(patch.title !== undefined && patch.title.trim().length > 0
                ? { title: patch.title.slice(0, 120) }
                : {}),
              ...(patch.preparedByPme !== undefined
                ? { preparedByPme: patch.preparedByPme.slice(0, 120) }
                : {}),
              ...(patch.prcLicenseNo !== undefined ? { prcLicenseNo: patch.prcLicenseNo.slice(0, 40) } : {}),
            }
          : prev.projectMeta;

        const nextSubmittalPackage = hasPackageMetaUpdate
          ? (() => {
              const current = ensureSubmittalPackage(prev.submittalPackage);
              return {
                ...current,
                ...(patch.ownerName !== undefined ? { ownerName: patch.ownerName } : {}),
                ...(patch.projectLocation !== undefined ? { projectLocation: patch.projectLocation } : {}),
              };
            })()
          : prev.submittalPackage;

        return {
          ...prev,
          projectMeta: nextProjectMeta,
          ...(nextSubmittalPackage !== undefined ? { submittalPackage: nextSubmittalPackage } : {}),
        };
      });
    },

    setSubmittalCurrency: (currency, resetOverrides = true) => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        if (current.currency === currency) {
          return prev;
        }
        return {
          ...prev,
          submittalPackage: {
            ...current,
            currency,
            unitPriceOverrides: resetOverrides ? {} : current.unitPriceOverrides,
          },
        };
      });
    },

    setGeneralNotesPage: (page, notes) => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        const copiedNotes = [...notes];
        return {
          ...prev,
          submittalPackage:
            page === 1
              ? { ...current, generalNotesPage1: copiedNotes }
              : { ...current, generalNotesPage2: copiedNotes },
        };
      });
    },

    resetGeneralNotesToStandard: (page) => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        return {
          ...prev,
          submittalPackage: {
            ...current,
            generalNotesPage1:
              page === undefined || page === 1
                ? [...generalNotesTemplates.page1Notes]
                : current.generalNotesPage1,
            generalNotesPage2:
              page === undefined || page === 2
                ? [...generalNotesTemplates.page2Notes]
                : current.generalNotesPage2,
          },
        };
      });
    },

    setUnitPriceOverride: (itemCode, unitPrice) => {
      const normalizedCode = itemCode.trim();
      if (normalizedCode.length === 0 || !Number.isFinite(unitPrice)) {
        return;
      }
      const clampedPrice = Math.max(0, unitPrice);
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        return {
          ...prev,
          submittalPackage: {
            ...current,
            unitPriceOverrides: {
              ...current.unitPriceOverrides,
              [normalizedCode]: clampedPrice,
            },
          },
        };
      });
    },

    clearUnitPriceOverride: (itemCode) => {
      const normalizedCode = itemCode.trim();
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        if (!(normalizedCode in current.unitPriceOverrides)) {
          return prev;
        }
        const nextOverrides = { ...current.unitPriceOverrides };
        delete nextOverrides[normalizedCode];
        return {
          ...prev,
          submittalPackage: {
            ...current,
            unitPriceOverrides: nextOverrides,
          },
        };
      });
    },

    clearAllUnitPriceOverrides: () => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        if (Object.keys(current.unitPriceOverrides).length === 0) {
          return prev;
        }
        return {
          ...prev,
          submittalPackage: {
            ...current,
            unitPriceOverrides: {},
          },
        };
      });
    },

    setProgramStartDate: (isoDate) => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        if (current.programStartDateIso === isoDate) {
          return prev;
        }
        return {
          ...prev,
          submittalPackage: {
            ...current,
            programStartDateIso: isoDate,
          },
        };
      });
    },

    setProgramPhases: (phases) => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        const sanitizedPhases: ProgramPhaseInput[] = phases.map((phase) => ({
          id: phase.id,
          title: phase.title,
          durationDays: sanitizeDurationDays(phase.durationDays, 1),
          weightPct: sanitizeWeightPct(phase.weightPct, 0),
        }));
        return {
          ...prev,
          submittalPackage: {
            ...current,
            programPhases: sanitizedPhases,
          },
        };
      });
    },

    updateProgramPhase: (phaseId, patch) => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        const idx = current.programPhases.findIndex((phase) => phase.id === phaseId);
        if (idx === -1) {
          return prev;
        }
        const existing = current.programPhases[idx];
        const updated: ProgramPhaseInput = {
          id: existing.id,
          title: patch.title !== undefined && patch.title.length > 0 ? patch.title : existing.title,
          durationDays:
            patch.durationDays !== undefined
              ? sanitizeDurationDays(patch.durationDays, existing.durationDays)
              : existing.durationDays,
          weightPct:
            patch.weightPct !== undefined
              ? sanitizeWeightPct(patch.weightPct, existing.weightPct)
              : existing.weightPct,
        };
        const nextPhases = [...current.programPhases];
        nextPhases[idx] = updated;
        return {
          ...prev,
          submittalPackage: {
            ...current,
            programPhases: nextPhases,
          },
        };
      });
    },

    resetProgramPhasesToAuto: () => {
      applyProjectInput((prev) => {
        const current = ensureSubmittalPackage(prev.submittalPackage);
        if (current.programPhases.length === 0) {
          return prev;
        }
        return {
          ...prev,
          submittalPackage: {
            ...current,
            programPhases: [],
          },
        };
      });
    },
  };
}
