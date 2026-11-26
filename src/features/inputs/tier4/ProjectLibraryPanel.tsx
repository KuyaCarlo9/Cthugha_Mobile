import { useEffect, useState } from "react";
import { defaultProjectLibrary, type SavedProjectRecord } from "../../../storage/projectLibrary";
import { useAFSSStore } from "../../../store/useAFSSStore";

export function ProjectLibraryPanel() {
  const projectInput = useAFSSStore((s) => s.projectInput);
  const inputReadiness = useAFSSStore((s) => s.inputReadiness);
  const savedProjects = useAFSSStore((s) => s.savedProjects);
  const activeSavedProjectId = useAFSSStore((s) => s.activeSavedProjectId);
  const refreshSavedProjects = useAFSSStore((s) => s.refreshSavedProjects);
  const saveCurrentToLibrary = useAFSSStore((s) => s.saveCurrentToLibrary);
  const loadSavedProject = useAFSSStore((s) => s.loadSavedProject);
  const renameSavedProject = useAFSSStore((s) => s.renameSavedProject);
  const duplicateSavedProject = useAFSSStore((s) => s.duplicateSavedProject);
  const deleteSavedProject = useAFSSStore((s) => s.deleteSavedProject);

  const [saveTitle, setSaveTitle] = useState(projectInput.projectMeta.title);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [deletedUndoRecord, setDeletedUndoRecord] = useState<SavedProjectRecord | null>(null);

  useEffect(() => {
    void refreshSavedProjects();
  }, [refreshSavedProjects]);

  useEffect(() => {
    setSaveTitle(projectInput.projectMeta.title);
  }, [projectInput.projectMeta.title]);

  const handleSave = async () => {
    if (inputReadiness === "AWAITING_REQUIRED_INPUT") {
      setStatusMessage("Complete required conditional fields before saving to Project Library.");
      return;
    }
    try {
      const rec = await saveCurrentToLibrary(saveTitle);
      setDeletedUndoRecord(null);
      setStatusMessage(`Saved "${rec.title}" (v${rec.schemaVersion})`);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Failed to save project.");
    }
  };

  const handleDeleteWithUndo = async (rec: SavedProjectRecord) => {
    try {
      const ok = await deleteSavedProject(rec.id);
      if (ok) {
        setDeletedUndoRecord(rec);
        setStatusMessage(`Deleted "${rec.title}".`);
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Failed to delete project.");
    }
  };

  const handleUndoDelete = async () => {
    if (!deletedUndoRecord) return;
    try {
      await defaultProjectLibrary.saveProject(deletedUndoRecord.payload, {
        id: deletedUndoRecord.id,
        title: deletedUndoRecord.title,
      });
      await refreshSavedProjects();
      setStatusMessage(`Restored "${deletedUndoRecord.title}".`);
      setDeletedUndoRecord(null);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Failed to restore deleted project.");
    }
  };

  return (
    <div data-testid="tier4-panel-library" className="space-y-3 text-xs text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span
          data-testid="library-sync-badge"
          className="rounded border border-slate-300 bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-800"
        >
          Local-First Persistence ({defaultProjectLibrary.syncAdapter.kind})
        </span>
        {statusMessage ? (
          <span data-testid="library-status-msg" className="font-medium text-emerald-800">
            {statusMessage}
          </span>
        ) : null}
      </div>

      {deletedUndoRecord ? (
        <output
          data-testid="library-undo-toast"
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "8px",
            borderRadius: "6px",
            border: "1px solid #d97706",
            backgroundColor: "#fffbeb",
            color: "#78350f",
            padding: "6px 10px",
          }}
        >
          <span>Deleted &ldquo;{deletedUndoRecord.title}&rdquo;.</span>
          <button
            type="button"
            data-testid="btn-library-undo-delete"
            onClick={() => void handleUndoDelete()}
            style={{
              borderRadius: "4px",
              border: "1px solid #b45309",
              backgroundColor: "#ffffff",
              color: "#78350f",
              padding: "2px 8px",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            Undo Delete
          </button>
        </output>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <input
          id="t4-library-save-title"
          name="t4LibrarySaveTitle"
          type="text"
          data-testid="input-library-save-title"
          aria-label="Library Save Title"
          value={saveTitle}
          onChange={(e) => setSaveTitle(e.target.value)}
          className="min-w-[180px] flex-1 rounded border border-slate-300 px-2.5 py-1.5 text-xs"
        />
        <button
          type="button"
          data-testid="btn-library-save"
          disabled={inputReadiness === "AWAITING_REQUIRED_INPUT"}
          onClick={() => void handleSave()}
          style={{
            borderRadius: "6px",
            border: "1px solid #075985",
            backgroundColor: "#0369a1",
            color: "#ffffff",
            padding: "6px 12px",
            fontWeight: 600,
            opacity: inputReadiness === "AWAITING_REQUIRED_INPUT" ? 0.55 : 1,
            cursor: inputReadiness === "AWAITING_REQUIRED_INPUT" ? "not-allowed" : "pointer",
          }}
        >
          Save Current Project
        </button>
      </div>

      <div data-testid="library-project-list" className="space-y-1.5">
        {savedProjects.length === 0 ? (
          <div className="rounded border border-dashed border-slate-300 p-3 text-slate-600">
            No saved projects in local library yet. Click <strong>Save Current Project</strong> to store a
            snapshot locally.
          </div>
        ) : (
          savedProjects.map((rec) => (
            <div
              key={rec.id}
              data-testid={`library-item-${rec.id}`}
              className={`rounded border p-2.5 ${
                activeSavedProjectId === rec.id ? "border-sky-600 bg-sky-50" : "border-slate-200 bg-white"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                {renamingId === rec.id ? (
                  <div className="flex flex-1 items-center gap-1.5">
                    <input
                      id={`library-rename-${rec.id}`}
                      name={`libraryRename_${rec.id}`}
                      type="text"
                      aria-label={`Rename ${rec.title}`}
                      data-testid={`input-library-rename-${rec.id}`}
                      value={renameDraft}
                      onChange={(e) => setRenameDraft(e.target.value)}
                      className="flex-1 rounded border border-slate-300 px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      data-testid={`btn-library-confirm-rename-${rec.id}`}
                      onClick={() => {
                        void renameSavedProject(rec.id, renameDraft)
                          .then(() => {
                            setRenamingId(null);
                            setStatusMessage(`Renamed to "${renameDraft.trim() || rec.title}"`);
                          })
                          .catch((err) => {
                            setStatusMessage(
                              err instanceof Error ? err.message : "Failed to rename project.",
                            );
                          });
                      }}
                      style={{
                        borderRadius: "4px",
                        border: "1px solid #065f46",
                        backgroundColor: "#047857",
                        color: "#ffffff",
                        padding: "4px 8px",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      OK
                    </button>
                  </div>
                ) : (
                  <div>
                    <div className="font-semibold text-slate-900">{rec.title}</div>
                    <div className="text-[11px] text-slate-500">
                      Schema v{rec.schemaVersion} · {rec.updatedAtIso.slice(0, 19).replace("T", " ")}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    data-testid={`library-load-${rec.id}`}
                    onClick={() =>
                      void loadSavedProject(rec.id)
                        .then((ok) => {
                          if (ok) setStatusMessage(`Loaded "${rec.title}"`);
                        })
                        .catch((err) => {
                          setStatusMessage(err instanceof Error ? err.message : "Failed to load project.");
                        })
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800 hover:bg-slate-100"
                  >
                    Load
                  </button>
                  <button
                    type="button"
                    data-testid={`library-rename-${rec.id}`}
                    onClick={() => {
                      setRenamingId(rec.id);
                      setRenameDraft(rec.title);
                    }}
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800 hover:bg-slate-100"
                  >
                    Rename
                  </button>
                  <button
                    type="button"
                    data-testid={`library-duplicate-${rec.id}`}
                    onClick={() =>
                      void duplicateSavedProject(rec.id)
                        .then((copy) => {
                          if (copy) setStatusMessage(`Duplicated as "${copy.title}"`);
                        })
                        .catch((err) => {
                          setStatusMessage(
                            err instanceof Error ? err.message : "Failed to duplicate project.",
                          );
                        })
                    }
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-medium text-slate-800 hover:bg-slate-100"
                  >
                    Duplicate
                  </button>
                  <button
                    type="button"
                    data-testid={`library-delete-${rec.id}`}
                    onClick={() => void handleDeleteWithUndo(rec)}
                    className="rounded border border-rose-300 bg-white px-2 py-1 font-medium text-rose-800 hover:bg-rose-50"
                  >
                    Delete
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
