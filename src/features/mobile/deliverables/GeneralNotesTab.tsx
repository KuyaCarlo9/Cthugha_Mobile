import { FileText, Plus, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import generalNotesTemplates from "../../../data/catalogs/generalNotesTemplates.json";
import { useAFSSStore } from "../../../store/useAFSSStore";

function parseNoteLines(rawText: string): string[] {
  return rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Deliverables Tab #2: Editable BFP / NFPA General Notes (Plan Pages 1 & 2).
 */
export function GeneralNotesTab() {
  const submittalPackage = useAFSSStore((s) => s.projectInput.submittalPackage);
  const setGeneralNotesPage = useAFSSStore((s) => s.setGeneralNotesPage);
  const resetGeneralNotesToStandard = useAFSSStore((s) => s.resetGeneralNotesToStandard);

  const [activePage, setActivePage] = useState<1 | 2>(1);

  const storedNotes =
    activePage === 1 ? submittalPackage?.generalNotesPage1 : submittalPackage?.generalNotesPage2;
  const standardNotes =
    activePage === 1 ? generalNotesTemplates.page1Notes : generalNotesTemplates.page2Notes;
  const sheetTitle = activePage === 1 ? generalNotesTemplates.page1Title : generalNotesTemplates.page2Title;

  const isUsingStandardFallback = !storedNotes || storedNotes.length === 0;
  const effectiveNotes = isUsingStandardFallback ? standardNotes : storedNotes;
  const joinedEffective = effectiveNotes.join("\n");

  const [draftText, setDraftText] = useState<string>(joinedEffective);
  const prevPageRef = useRef<1 | 2>(activePage);
  const lastCommittedRef = useRef<string>(joinedEffective);

  useEffect(() => {
    const pageChanged = prevPageRef.current !== activePage;
    prevPageRef.current = activePage;
    if (pageChanged || joinedEffective !== lastCommittedRef.current) {
      lastCommittedRef.current = joinedEffective;
      setDraftText(joinedEffective);
    }
  }, [activePage, joinedEffective]);

  const handleTextChange = (nextText: string) => {
    setDraftText(nextText);
    const parsed = parseNoteLines(nextText);
    lastCommittedRef.current = parsed.join("\n");
    setGeneralNotesPage(activePage, parsed);
  };

  const handleAddNote = () => {
    const base = parseNoteLines(draftText);
    const nextNotes = [
      ...(base.length > 0 ? base : effectiveNotes),
      "Verify final site conditions, ceiling clearances, and BFP inspector requirements prior to testing.",
    ];
    const joined = nextNotes.join("\n");
    lastCommittedRef.current = joined;
    setDraftText(joined);
    setGeneralNotesPage(activePage, nextNotes);
  };

  const handleResetStandard = () => {
    const joined = standardNotes.join("\n");
    lastCommittedRef.current = joined;
    setDraftText(joined);
    resetGeneralNotesToStandard(activePage);
  };

  const activeCount = parseNoteLines(draftText).length || effectiveNotes.length;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} data-testid="general-notes-tab">
      <div
        style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}
        role="tablist"
        aria-label="General notes page selector"
      >
        <button
          type="button"
          data-testid="notes-page-1-btn"
          aria-label="Page 1 Notes"
          aria-pressed={activePage === 1}
          onClick={() => setActivePage(1)}
          className={`mobile-btn ${activePage === 1 ? "mobile-btn--primary" : "mobile-btn--secondary"}`}
        >
          Page 1 Notes
        </button>
        <button
          type="button"
          data-testid="notes-page-2-btn"
          aria-label="Page 2 Notes"
          aria-pressed={activePage === 2}
          onClick={() => setActivePage(2)}
          className={`mobile-btn ${activePage === 2 ? "mobile-btn--primary" : "mobile-btn--secondary"}`}
        >
          Page 2 Notes
        </button>
      </div>

      <section className="mobile-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 12,
                fontWeight: 800,
                color: "#0f172a",
              }}
            >
              <FileText size={15} color="#0369a1" aria-hidden="true" />
              Sheet {activePage} of 2
            </span>
            <span
              className={`mobile-pill ${isUsingStandardFallback ? "mobile-pill--info" : "mobile-pill--ok"}`}
            >
              {activeCount} notes · {isUsingStandardFallback ? "BFP/NFPA Standard" : "Edited"}
            </span>
          </div>
          <p style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "#334155", lineHeight: 1.35 }}>
            {sheetTitle}
          </p>
        </div>

        <label style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 700, color: "#475569" }}>
            One note per line (saved automatically to deliverables package)
          </span>
          <textarea
            data-testid="general-notes-textarea"
            aria-label={`Editable General Notes Page ${activePage}`}
            rows={12}
            value={draftText}
            onChange={(e) => handleTextChange(e.target.value)}
            style={{
              width: "100%",
              boxSizing: "border-box",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              backgroundColor: "#f8fafc",
              color: "#0f172a",
              padding: "10px 12px",
              fontSize: 13,
              lineHeight: 1.5,
              fontFamily: "inherit",
              resize: "vertical",
            }}
          />
        </label>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button
            type="button"
            data-testid="notes-add-btn"
            aria-label="Add Note"
            onClick={handleAddNote}
            className="mobile-btn mobile-btn--primary"
            style={{ flex: "1 1 140px" }}
          >
            <Plus size={16} aria-hidden="true" />
            Add Note
          </button>
          <button
            type="button"
            data-testid="notes-reset-btn"
            aria-label="Reset to BFP/NFPA Standard"
            onClick={handleResetStandard}
            className="mobile-btn mobile-btn--secondary"
            style={{ flex: "1 1 180px" }}
          >
            <RotateCcw size={15} aria-hidden="true" />
            Reset to BFP/NFPA Standard
          </button>
        </div>
      </section>
    </div>
  );
}
