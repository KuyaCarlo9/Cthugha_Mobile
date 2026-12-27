import { ChevronRight, Copy, Flame, FolderOpen, HardDrive, Layers, Trash2, Zap } from "lucide-react";
import { type CSSProperties, useEffect, useState } from "react";
import type { SavedProjectRecord } from "../../storage/projectLibrary";
import { inferSavedProjectMode } from "../../store/slices/modeDraftPersistence";
import { useAFSSStore } from "../../store/useAFSSStore";

const CARD_ACTIONS = [
  {
    key: "open" as const,
    label: "Open",
    aria: "Open saved project",
    Icon: FolderOpen,
    style: { border: "1px solid #0369a1", backgroundColor: "#0369a1", color: "#ffffff" },
  },
  {
    key: "duplicate" as const,
    label: "Duplicate",
    aria: "Duplicate saved project",
    Icon: Copy,
    style: { border: "1px solid #cbd5e1", backgroundColor: "#f8fafc", color: "#0f172a" },
  },
  {
    key: "delete" as const,
    label: "Delete",
    aria: "Delete saved project",
    Icon: Trash2,
    style: { border: "1px solid #fca5a5", backgroundColor: "#fef2f2", color: "#7f1d1d" },
  },
];

const LAUNCH_CARDS = [
  {
    id: "QUICK_COMPUTE" as const,
    testId: "launch-quick-compute-btn",
    title: "Quick Compute",
    description: "Fast auto-sizing of the longest sprinkler branch & hydraulic calc sheet.",
    Icon: Zap,
    border: "1px solid #bae6fd",
    accent: "#0369a1",
    iconBg: "#e0f2fe",
  },
  {
    id: "FLOOR_PLAN" as const,
    testId: "launch-floor-plan-btn",
    title: "Floor Plan",
    description: "Multi-floor rooms, Auto Layout or Manual heads, Blueprint, BOQ, Notes & Program of Works.",
    Icon: Layers,
    border: "1px solid #cbd5e1",
    accent: "#b91c1c",
    iconBg: "#fee2e2",
  },
];

function formatUpdatedDate(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "Saved locally";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function SavedProjectCard(props: {
  project: SavedProjectRecord;
  isActive: boolean;
  isBusy: boolean;
  onAction: (action: "open" | "duplicate" | "delete", project: SavedProjectRecord) => void;
}) {
  const { project, isActive, isBusy, onAction } = props;
  const titleId = `saved-project-title-${project.id}`;
  const stateStyle: CSSProperties = { cursor: isBusy ? "wait" : "pointer", opacity: isBusy ? 0.65 : 1 };
  const savedMode = inferSavedProjectMode(project.payload);
  const isFloorPlan = savedMode === "FLOOR_PLAN";

  return (
    <li
      data-testid={`saved-project-card-${project.id}`}
      className="flex flex-col gap-2.5 rounded-xl bg-white p-3 shadow-sm"
      style={{ border: isActive ? "1.5px solid #0369a1" : "1px solid #cbd5e1" }}
    >
      <div className="flex items-start justify-between gap-2">
        <div style={{ minWidth: 0 }}>
          <div className="flex flex-wrap items-center gap-1.5">
            <div
              id={titleId}
              className="text-sm font-semibold text-slate-900"
              style={{ wordBreak: "break-word" }}
            >
              {project.title}
            </div>
            <span
              data-testid={`saved-project-mode-${project.id}`}
              className="shrink-0 rounded-full text-[10px] font-semibold"
              style={
                isFloorPlan
                  ? {
                      padding: "2px 7px",
                      backgroundColor: "#dcfce7",
                      color: "#047857",
                      border: "1px solid #86efac",
                    }
                  : {
                      padding: "2px 7px",
                      backgroundColor: "#e0f2fe",
                      color: "#0369a1",
                      border: "1px solid #bae6fd",
                    }
              }
            >
              {isFloorPlan ? "Floor Plan" : "Quick Compute"}
            </span>
          </div>
          <div className="text-[11px] text-slate-500" style={{ marginTop: "2px" }}>
            Updated {formatUpdatedDate(project.updatedAtIso)}
          </div>
        </div>
        {isActive ? (
          <span
            className="shrink-0 rounded-full text-[10px] font-semibold uppercase"
            style={{
              padding: "2px 7px",
              backgroundColor: "#e0f2fe",
              color: "#0c4a6e",
              border: "1px solid #7dd3fc",
            }}
          >
            Active
          </span>
        ) : null}
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "8px" }}>
        {CARD_ACTIONS.map(({ key, label, aria, Icon, style }) => (
          <button
            key={key}
            type="button"
            data-testid={`saved-project-${key}-${project.id}`}
            aria-label={aria}
            aria-describedby={titleId}
            disabled={isBusy}
            onClick={() => onAction(key, project)}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg text-xs font-semibold"
            style={{ minHeight: "44px", padding: "8px 10px", ...style, ...stateStyle }}
          >
            <Icon size={14} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </div>
    </li>
  );
}

export function HomeLauncher() {
  const savedProjects = useAFSSStore((s) => s.savedProjects);
  const activeSavedProjectId = useAFSSStore((s) => s.activeSavedProjectId);
  const openSavedProjectInMatchingMode = useAFSSStore((s) => s.openSavedProjectInMatchingMode);
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);

  useEffect(() => {
    void useAFSSStore.getState().refreshSavedProjects();
  }, []);

  const withBusyProject = async (projectId: string, fn: () => Promise<void>) => {
    setBusyProjectId(projectId);
    try {
      await fn();
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleOpenProject = (project: SavedProjectRecord) =>
    void withBusyProject(project.id, async () => {
      const s = useAFSSStore.getState();
      const ok = await openSavedProjectInMatchingMode(project.id);
      if (!ok) {
        s.showToast({ message: "Unable to open saved project on this device.", tone: "error" });
        return;
      }
      if (inferSavedProjectMode(project.payload) === "FLOOR_PLAN") {
        s.setFloorPlanStep("ROOMS");
      }
      s.showToast({ message: `Opened "${project.title}".`, tone: "success" });
    });

  const handleDuplicateProject = (project: SavedProjectRecord) =>
    void withBusyProject(project.id, async () => {
      const s = useAFSSStore.getState();
      const copy = await s.duplicateSavedProject(project.id);
      s.showToast(
        copy
          ? { message: `Duplicated as "${copy.title}".`, tone: "info" }
          : { message: "Unable to duplicate saved project.", tone: "error" },
      );
    });

  const handleDeleteProject = (project: SavedProjectRecord) => {
    const s = useAFSSStore.getState();
    s.openConfirmDialog({
      title: "Delete Saved Project",
      message: `Delete "${project.title}" from this device? This removes the local copy permanently.`,
      confirmLabel: "Delete",
      cancelLabel: "Cancel",
      destructive: true,
      onConfirm: () =>
        void withBusyProject(project.id, async () => {
          const ok = await s.deleteSavedProject(project.id);
          s.showToast(
            ok
              ? { message: `Deleted "${project.title}".`, tone: "info" }
              : { message: "Unable to delete saved project.", tone: "error" },
          );
        }),
    });
  };

  const handleProjectAction = (action: "open" | "duplicate" | "delete", rec: SavedProjectRecord) => {
    if (action === "open") handleOpenProject(rec);
    else if (action === "duplicate") handleDuplicateProject(rec);
    else handleDeleteProject(rec);
  };

  const handleLaunchCard = (mode: "QUICK_COMPUTE" | "FLOOR_PLAN") => {
    const s = useAFSSStore.getState();
    if (mode === "FLOOR_PLAN") {
      s.ensureFloorsInitialized();
      s.setAppMode("FLOOR_PLAN");
      s.setFloorPlanStep("ROOMS");
      return;
    }
    s.setAppMode("QUICK_COMPUTE");
  };

  return (
    <section
      data-testid="home-launcher"
      aria-label="CTHUGHA Home Launcher"
      className="flex w-full flex-col gap-3 p-4"
      style={{ gap: "16px" }}
    >
      <header
        className="flex flex-col gap-2.5 rounded-xl p-4"
        style={{ backgroundColor: "#0f172a", color: "#f8fafc", border: "1px solid #1e293b" }}
      >
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden="true"
            className="inline-flex shrink-0 items-center justify-center rounded-lg"
            style={{ width: "38px", height: "38px", backgroundColor: "#b91c1c", color: "#ffffff" }}
          >
            <Flame size={20} />
          </span>
          <div style={{ minWidth: 0 }}>
            <h1 className="m-0 text-base font-semibold" style={{ fontSize: "18px", color: "#f8fafc" }}>
              CTHUGHA Fire Sprinkler
            </h1>
            <p className="m-0 text-xs" style={{ color: "#cbd5e1", marginTop: "2px" }}>
              NFPA 13 / NFPA 20 / RA 9514 Field Companion
            </p>
          </div>
        </div>
        <div
          data-testid="home-offline-badge"
          className="inline-flex items-center gap-1.5 rounded-full text-[11px] font-semibold"
          style={{
            alignSelf: "flex-start",
            padding: "4px 10px",
            backgroundColor: "#1e293b",
            border: "1px solid #334155",
            color: "#bae6fd",
          }}
        >
          <HardDrive size={13} aria-hidden="true" />
          <span>Offline • Device-Local • $0 Forever</span>
        </div>
      </header>

      <div className="flex flex-col gap-3">
        {LAUNCH_CARDS.map(({ id, testId, title, description, Icon, border, accent, iconBg }) => (
          <button
            key={testId}
            type="button"
            data-testid={testId}
            onClick={() => handleLaunchCard(id)}
            className="flex w-full items-center gap-3 rounded-xl bg-white p-4 text-left shadow-sm"
            style={{ minHeight: "84px", cursor: "pointer", border, borderLeft: `5px solid ${accent}` }}
          >
            <span
              aria-hidden="true"
              className="inline-flex shrink-0 items-center justify-center rounded-xl"
              style={{ width: "44px", height: "44px", backgroundColor: iconBg, color: accent }}
            >
              <Icon size={22} />
            </span>
            <span className="flex flex-1 flex-col gap-1" style={{ minWidth: 0 }}>
              <span className="text-base font-semibold text-slate-900">{title}</span>
              <span className="text-xs text-slate-700">{description}</span>
            </span>
            <ChevronRight size={20} aria-hidden="true" className="shrink-0 text-slate-500" />
          </button>
        ))}
      </div>

      <section aria-labelledby="saved-projects-heading" className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2
            id="saved-projects-heading"
            className="m-0 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-800"
          >
            <FolderOpen size={15} aria-hidden="true" />
            <span>Saved Projects (Device-Local)</span>
          </h2>
          <span
            className="rounded-full text-[11px] font-semibold text-slate-600"
            style={{ backgroundColor: "#e2e8f0", padding: "2px 8px" }}
          >
            {savedProjects.length}
          </span>
        </div>

        {savedProjects.length === 0 ? (
          <div
            data-testid="saved-projects-empty"
            className="rounded-xl bg-white p-4 text-center text-xs text-slate-700"
            style={{ border: "1px dashed #94a3b8", fontSize: "13px" }}
          >
            No saved projects yet — start with Quick Compute or Floor Plan above.
          </div>
        ) : (
          <ul
            data-testid="saved-projects-list"
            className="m-0 flex flex-col gap-2.5 p-0"
            style={{ listStyle: "none" }}
          >
            {savedProjects.map((project) => (
              <SavedProjectCard
                key={project.id}
                project={project}
                isActive={activeSavedProjectId === project.id}
                isBusy={busyProjectId === project.id}
                onAction={handleProjectAction}
              />
            ))}
          </ul>
        )}
      </section>
    </section>
  );
}
