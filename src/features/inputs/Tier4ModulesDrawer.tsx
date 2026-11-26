import { type Tier4Tab, useAFSSStore } from "../../store/useAFSSStore";
import { GriddedSolverPanel } from "./tier4/GriddedSolverPanel";
import { MultiPumpAndPrvPanel } from "./tier4/MultiPumpAndPrvPanel";
import { PermitSubmittalPanel } from "./tier4/PermitSubmittalPanel";
import { ProjectLibraryPanel } from "./tier4/ProjectLibraryPanel";
import { StorageProtectionPanel } from "./tier4/StorageProtectionPanel";

type Tier4DomId = "gridded" | "storage" | "multipump" | "permit" | "library";

const TABS: Array<{ id: Tier4DomId; storeTab: Tier4Tab; testId: string; label: string }> = [
  { id: "gridded", storeTab: "GRIDDED", testId: "tier4-tab-gridded", label: "Gridded Solver & Cost" },
  { id: "storage", storeTab: "STORAGE", testId: "tier4-tab-storage", label: "High-Piled Storage" },
  { id: "multipump", storeTab: "MULTIPUMP", testId: "tier4-tab-multipump", label: "Multi-Pump & PRV" },
  { id: "permit", storeTab: "PERMIT", testId: "tier4-tab-permit", label: "Permit Submittal" },
  { id: "library", storeTab: "LIBRARY", testId: "tier4-tab-library", label: "Project Library" },
];

export function Tier4ModulesDrawer() {
  const isTier4DrawerOpen = useAFSSStore((s) => s.isTier4DrawerOpen);
  const setTier4DrawerOpen = useAFSSStore((s) => s.setTier4DrawerOpen);
  const activeStoreTab = useAFSSStore((s) => s.activeTier4Tab);
  const setActiveTier4Tab = useAFSSStore((s) => s.setActiveTier4Tab);
  const activeTabMeta = TABS.find((t) => t.storeTab === activeStoreTab) ?? TABS[0];
  const activeTab = activeTabMeta.id;

  return (
    <section
      data-testid="tier4-modules-drawer"
      className="mt-4 rounded-lg border border-slate-200 bg-slate-50"
    >
      <button
        type="button"
        data-testid="toggle-tier4-drawer"
        aria-expanded={isTier4DrawerOpen}
        onClick={() => setTier4DrawerOpen(!isTier4DrawerOpen)}
        className="flex w-full items-center justify-between bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-800 hover:bg-slate-100"
      >
        <span>Tier 4 Gridded Matrix, Storage, Multi-Pump &amp; Permit Suite</span>
        <span className="text-slate-700">{isTier4DrawerOpen ? "Hide" : "Show"}</span>
      </button>

      {isTier4DrawerOpen ? (
        <div className="space-y-3 border-t border-slate-200 p-3">
          <div
            role="tablist"
            aria-label="Tier 4 Gridded Solver and Permit Submittal Sub-Modules"
            className="flex flex-wrap gap-1.5"
          >
            {TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`tier4-tab-btn-${tab.id}`}
                  aria-controls={`tier4-tabpanel-${tab.id}`}
                  aria-selected={selected}
                  data-testid={tab.testId}
                  onClick={() => setActiveTier4Tab(tab.storeTab)}
                  style={{
                    borderRadius: "6px",
                    border: selected ? "1px solid #0369a1" : "1px solid #cbd5e1",
                    backgroundColor: selected ? "#e0f2fe" : "#ffffff",
                    color: selected ? "#0c4a6e" : "#334155",
                    padding: "4px 10px",
                    fontSize: "12px",
                    fontWeight: 600,
                  }}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`tier4-tabpanel-${activeTab}`}
            aria-labelledby={`tier4-tab-btn-${activeTab}`}
            className="rounded-md border border-slate-200 bg-white p-3"
          >
            {activeTab === "gridded" ? <GriddedSolverPanel /> : null}
            {activeTab === "storage" ? <StorageProtectionPanel /> : null}
            {activeTab === "multipump" ? <MultiPumpAndPrvPanel /> : null}
            {activeTab === "permit" ? <PermitSubmittalPanel /> : null}
            {activeTab === "library" ? <ProjectLibraryPanel /> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
