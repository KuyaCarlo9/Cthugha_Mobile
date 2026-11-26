import { useCallback, useRef, useState } from "react";
import { Modal } from "../../components/ui/Modal";
import ra9514Data from "../../data/standards/ra9514-rirr-2019.json";
import { useAFSSStore } from "../../store/useAFSSStore";

export interface RIRROccupancyHelperModalProps {
  isOpen?: boolean;
  onClose?: () => void;
}

function RIRROccupancyModalContent({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const applyRirrOccupancySelection = useAFSSStore((s) => s.applyRirrOccupancySelection);
  const activeRirrCode = useAFSSStore((s) => s.projectInput.projectMeta.rirrOccupancyCode);

  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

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
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="RA 9514 RIRR (2019) Philippine Occupancy Guide"
      description={`Edition: ${ra9514Data.edition} — High-rise threshold ${ra9514Data.highRiseThresholdM.toFixed(1)} m / ${ra9514Data.standpipeStoreyThreshold} storeys (${ra9514Data.clauses.standpipes})`}
      size="lg"
      closeButtonLabel="Close RA 9514 Occupancy Guide"
      closeButtonTestId="rirr-close-button"
      initialFocusRef={searchRef}
      testId="rirr-occupancy-modal"
    >
      <div className="flex flex-col gap-3">
        {!ra9514Data.verified ? (
          <div
            role="note"
            className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2 text-xs text-amber-900"
          >
            <strong>Draft Mapping Notice (GM-22):</strong> Occupancy-to-hazard mappings carry{" "}
            <code>verified: false</code> until confirmed against your official printed BFP RA 9514 RIRR (2019)
            copy.
          </div>
        ) : null}

        <div>
          <label htmlFor="rirr-search-input" className="sr-only">
            Filter Philippine occupancy divisions
          </label>
          <input
            ref={searchRef}
            id="rirr-search-input"
            name="rirrSearchQuery"
            data-testid="rirr-search-input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search occupancy (e.g. Business, Mercantile, Hotel, Division 16)..."
            className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
        </div>

        <ul className="max-h-[52vh] divide-y divide-slate-100 overflow-y-auto">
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
      </div>
    </Modal>
  );
}

export function RIRROccupancyHelperModal({
  isOpen: isOpenProp,
  onClose: onCloseProp,
}: RIRROccupancyHelperModalProps = {}) {
  const storeIsOpen = useAFSSStore((s) => s.isRirrModalOpen);
  const setRirrModalOpen = useAFSSStore((s) => s.setRirrModalOpen);

  const isOpen = isOpenProp ?? storeIsOpen;
  const closeModal = useCallback(() => {
    if (onCloseProp) {
      onCloseProp();
    } else {
      setRirrModalOpen(false);
    }
  }, [onCloseProp, setRirrModalOpen]);

  if (!isOpen) {
    return null;
  }

  return <RIRROccupancyModalContent isOpen={isOpen} onClose={closeModal} />;
}
