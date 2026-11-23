import { useCallback, useEffect, useRef, useState } from "react";
import ra9514Data from "../../data/standards/ra9514-rirr-2019.json";
import { useAFSSStore } from "../../store/useAFSSStore";

export interface RIRROccupancyHelperModalProps {
  isOpen?: boolean;
  onClose?: () => void;
}

export function RIRROccupancyHelperModal({
  isOpen: isOpenProp,
  onClose: onCloseProp,
}: RIRROccupancyHelperModalProps = {}) {
  const storeIsOpen = useAFSSStore((s) => s.isRirrModalOpen);
  const setRirrModalOpen = useAFSSStore((s) => s.setRirrModalOpen);
  const applyRirrOccupancySelection = useAFSSStore((s) => s.applyRirrOccupancySelection);
  const activeRirrCode = useAFSSStore((s) => s.projectInput.projectMeta.rirrOccupancyCode);

  const isOpen = isOpenProp ?? storeIsOpen;
  const closeModal = useCallback(() => {
    if (onCloseProp) {
      onCloseProp();
    } else {
      setRirrModalOpen(false);
    }
  }, [onCloseProp, setRirrModalOpen]);

  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    searchRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeModal();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, closeModal]);

  if (!isOpen) {
    return null;
  }

  const normalizedQuery = query.trim().toLowerCase();
  const filteredOccupancies = ra9514Data.occupancies.filter((occ) => {
    if (!normalizedQuery) return true;
    return (
      occ.label.toLowerCase().includes(normalizedQuery) ||
      occ.code.toLowerCase().includes(normalizedQuery) ||
      occ.clause.toLowerCase().includes(normalizedQuery) ||
      occ.recommendedHazardClass.toLowerCase().includes(normalizedQuery)
    );
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          closeModal();
        }
      }}
    >
      <dialog
        open
        aria-modal="true"
        aria-labelledby="rirr-modal-title"
        data-testid="rirr-occupancy-modal"
        className="static m-0 flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white p-0 shadow-xl"
      >
        <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 id="rirr-modal-title" className="text-base font-semibold text-slate-900">
              RA 9514 RIRR (2019) Philippine Occupancy Guide
            </h2>
            <p className="mt-0.5 text-xs text-slate-600">
              Edition: {ra9514Data.edition} — High-rise threshold {ra9514Data.highRiseThresholdM.toFixed(1)} m
              / {ra9514Data.standpipeStoreyThreshold} storeys ({ra9514Data.clauses.standpipes})
            </p>
          </div>
          <button
            type="button"
            data-testid="rirr-close-button"
            aria-label="Close RA 9514 Occupancy Guide"
            onClick={closeModal}
            className="rounded-md px-2.5 py-1 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            Close
          </button>
        </div>

        {!ra9514Data.verified ? (
          <div
            role="note"
            className="border-b border-amber-200 bg-amber-50 px-5 py-2.5 text-xs text-amber-900"
          >
            <strong>Draft Mapping Notice (GM-22):</strong> Occupancy-to-hazard mappings carry{" "}
            <code>verified: false</code> until confirmed against your official printed BFP RA 9514 RIRR (2019)
            copy.
          </div>
        ) : null}

        <div className="border-b border-slate-200 px-5 py-3">
          <label htmlFor="rirr-search-input" className="sr-only">
            Filter Philippine occupancy divisions
          </label>
          <input
            ref={searchRef}
            id="rirr-search-input"
            data-testid="rirr-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search occupancy (e.g. Business, Mercantile, Hotel, Division 16)..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <ul className="flex-1 divide-y divide-slate-100 overflow-y-auto px-5 py-2">
          {filteredOccupancies.length === 0 ? (
            <li className="py-6 text-center text-sm text-slate-500">
              No matching RA 9514 occupancy divisions found.
            </li>
          ) : (
            filteredOccupancies.map((occ) => {
              const isSelected = activeRirrCode === occ.code;
              return (
                <li
                  key={occ.code}
                  className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium text-slate-900">{occ.label}</span>
                      {isSelected ? (
                        <span className="rounded bg-blue-100 px-1.5 py-0.5 text-[11px] font-semibold text-blue-800">
                          Active
                        </span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                      <span>{occ.clause}</span>
                      <span>•</span>
                      <span>
                        Suggested NFPA 13:{" "}
                        <strong className="text-slate-800">{occ.recommendedHazardClass}</strong>
                      </span>
                      <span>•</span>
                      <span>Min Duration: {occ.minDurationMinutes} min</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid={`rirr-apply-${occ.code}`}
                    onClick={() => applyRirrOccupancySelection(occ.code)}
                    className="shrink-0 rounded-md bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    Apply {occ.recommendedHazardClass}
                  </button>
                </li>
              );
            })
          )}
        </ul>
      </dialog>
    </div>
  );
}
