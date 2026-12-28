import type { StateCreator } from "zustand";

export type AppMode = "HOME" | "QUICK_COMPUTE" | "FLOOR_PLAN";

export type FloorPlanStep = "ROOMS" | "SPRINKLERS" | "DELIVERABLES";

export type DeliverableTabId =
  | "BLUEPRINT"
  | "GENERAL_NOTES"
  | "DETAILED_BOQ"
  | "EQUIPMENT_SCHEDULE"
  | "MATERIAL_TAKEOFF"
  | "PROGRAM_OF_WORKS"
  | "HYDRAULIC_CALC";

export type ToastTone = "info" | "success" | "warn" | "error";

export interface ToastBannerState {
  id: string;
  message: string;
  tone: ToastTone;
  undoLabel?: string;
  onUndo?: () => void;
}

export interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
}

export interface MobileAppSlice {
  appMode: AppMode;
  floorPlanStep: FloorPlanStep;
  activeFloorId: string | null;
  activeDeliverableTab: DeliverableTabId;
  toastBanner: ToastBannerState | null;
  pendingConfirmDialog: ConfirmDialogState | null;
  lastAutoSavedIso: string | null;
  pinnedGoverningZoneKey: string | null;
  traceFloorEnabled: boolean;
  traceFloorId: string | null;
  traceSnapEnabled: boolean;
  canvasLayoutLocked: boolean;
  setAppMode: (mode: AppMode) => void;
  setFloorPlanStep: (step: FloorPlanStep) => void;
  setActiveFloorId: (floorId: string | null) => void;
  setActiveDeliverableTab: (tab: DeliverableTabId) => void;
  showToast: (toast: Omit<ToastBannerState, "id">) => void;
  dismissToast: () => void;
  openConfirmDialog: (dialog: ConfirmDialogState) => void;
  closeConfirmDialog: () => void;
  confirmPendingDialog: () => void;
  setLastAutoSavedIso: (iso: string) => void;
  setPinnedGoverningZoneKey: (zoneKey: string | null) => void;
  toggleTraceFloor: (defaultFloorId?: string | null) => void;
  setTraceFloorEnabled: (enabled: boolean) => void;
  setTraceFloorId: (floorId: string | null) => void;
  setTraceSnapEnabled: (enabled: boolean) => void;
  setCanvasLayoutLocked: (locked: boolean) => void;
  toggleCanvasLayoutLocked: () => void;
}

let nextToastSequence = 1;

function createToastId(): string {
  const id = `toast-${Date.now()}-${nextToastSequence}`;
  nextToastSequence += 1;
  return id;
}

export const createMobileAppSlice: StateCreator<MobileAppSlice, [], [], MobileAppSlice> = (set, get) => ({
  appMode: "HOME",
  floorPlanStep: "ROOMS",
  activeFloorId: null,
  activeDeliverableTab: "BLUEPRINT",
  toastBanner: null,
  pendingConfirmDialog: null,
  lastAutoSavedIso: null,
  pinnedGoverningZoneKey: null,
  traceFloorEnabled: false,
  traceFloorId: null,
  traceSnapEnabled: true,
  canvasLayoutLocked: false,

  setAppMode: (mode) => {
    set({ appMode: mode });
  },

  setFloorPlanStep: (step) => {
    set({ floorPlanStep: step });
  },

  setActiveFloorId: (floorId) => {
    set({ activeFloorId: floorId });
  },

  setActiveDeliverableTab: (tab) => {
    set({ activeDeliverableTab: tab });
  },

  showToast: (toast) => {
    set({
      toastBanner: {
        ...toast,
        id: createToastId(),
      },
    });
  },

  dismissToast: () => {
    set({ toastBanner: null });
  },

  openConfirmDialog: (dialog) => {
    set({ pendingConfirmDialog: dialog });
  },

  closeConfirmDialog: () => {
    set({ pendingConfirmDialog: null });
  },

  confirmPendingDialog: () => {
    const dialog = get().pendingConfirmDialog;
    if (!dialog) {
      return;
    }
    set({ pendingConfirmDialog: null });
    dialog.onConfirm();
  },

  setLastAutoSavedIso: (iso) => {
    set({ lastAutoSavedIso: iso });
  },

  setPinnedGoverningZoneKey: (zoneKey) => {
    set({ pinnedGoverningZoneKey: zoneKey });
  },

  toggleTraceFloor: (defaultFloorId) => {
    set((state) => {
      const nextEnabled = !state.traceFloorEnabled;
      return {
        traceFloorEnabled: nextEnabled,
        traceFloorId: nextEnabled ? (state.traceFloorId ?? defaultFloorId ?? null) : state.traceFloorId,
      };
    });
  },

  setTraceFloorEnabled: (enabled) => {
    set({ traceFloorEnabled: enabled });
  },

  setTraceFloorId: (floorId) => {
    set({ traceFloorId: floorId });
  },

  setTraceSnapEnabled: (enabled) => {
    set({ traceSnapEnabled: enabled });
  },

  setCanvasLayoutLocked: (locked) => {
    set({ canvasLayoutLocked: locked });
  },

  toggleCanvasLayoutLocked: () => {
    set((state) => ({ canvasLayoutLocked: !state.canvasLayoutLocked }));
  },
});
