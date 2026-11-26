import { type Tier2Tab, useAFSSStore } from "../../store/useAFSSStore";
import { FluidDarcyPvPanel } from "./tier2/FluidDarcyPvPanel";
import { NetworkDagTableEditor } from "./tier2/NetworkDagTableEditor";
import { SprinklerCurveAndMultiMunPanel } from "./tier2/SprinklerCurveAndMultiMunPanel";
import { StandpipeConfigPanel } from "./tier2/StandpipeConfigPanel";
import { SuctionNpshTankPanel } from "./tier2/SuctionNpshTankPanel";

type Tier2DomId = "network" | "standpipe" | "suction" | "fluid" | "curves";

const TABS: Array<{ id: Tier2DomId; storeTab: Tier2Tab; testId: string; label: string }> = [
  { id: "network", storeTab: "NETWORK", testId: "tier2-tab-network", label: "Network & Valves" },
  { id: "standpipe", storeTab: "STANDPIPE", testId: "tier2-tab-standpipe", label: "Standpipe" },
  { id: "suction", storeTab: "SUCTION", testId: "tier2-tab-suction", label: "Suction & Cistern" },
  { id: "fluid", storeTab: "FLUID", testId: "tier2-tab-fluid", label: "Fluid & Darcy / Pv" },
  { id: "curves", storeTab: "CURVES", testId: "tier2-tab-curves", label: "Curves & Municipal" },
];

export function Tier2ModulesDrawer() {
  const isTier2DrawerOpen = useAFSSStore((s) => s.isTier2DrawerOpen);
  const setTier2DrawerOpen = useAFSSStore((s) => s.setTier2DrawerOpen);
  const activeStoreTab = useAFSSStore((s) => s.activeTier2Tab);
  const setActiveTier2Tab = useAFSSStore((s) => s.setActiveTier2Tab);
  const activeTabMeta = TABS.find((t) => t.storeTab === activeStoreTab) ?? TABS[0];
  const activeTab = activeTabMeta.id;

  return (
    <section
      data-testid="tier2-modules-drawer"
      className="mt-4 rounded-lg border border-slate-200 bg-slate-50"
    >
      <button
        type="button"
        data-testid="toggle-tier2-drawer"
        aria-expanded={isTier2DrawerOpen}
        onClick={() => setTier2DrawerOpen(!isTier2DrawerOpen)}
        className="flex w-full items-center justify-between bg-slate-50 px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-slate-800 hover:bg-slate-100"
      >
        <span>Tier 2 Exact-Network &amp; Equipment Modules</span>
        <span className="text-slate-700">{isTier2DrawerOpen ? "Hide" : "Show"}</span>
      </button>

      {isTier2DrawerOpen ? (
        <div className="space-y-3 border-t border-slate-200 p-3">
          <div
            role="tablist"
            aria-label="Tier 2 Exact-Network and Equipment Sub-Modules"
            className="flex flex-wrap gap-1.5"
          >
            {TABS.map((tab) => {
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  id={`tier2-tab-btn-${tab.id}`}
                  aria-controls={`tier2-tabpanel-${tab.id}`}
                  aria-selected={selected}
                  data-testid={tab.testId}
                  onClick={() => setActiveTier2Tab(tab.storeTab)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                    selected
                      ? "border-blue-600 bg-blue-50 text-blue-800 shadow-sm"
                      : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div
            role="tabpanel"
            id={`tier2-tabpanel-${activeTab}`}
            aria-labelledby={`tier2-tab-btn-${activeTab}`}
            className="rounded-md border border-slate-200 bg-white p-3"
          >
            {activeTab === "network" ? <NetworkDagTableEditor /> : null}
            {activeTab === "standpipe" ? <StandpipeConfigPanel /> : null}
            {activeTab === "suction" ? <SuctionNpshTankPanel /> : null}
            {activeTab === "fluid" ? <FluidDarcyPvPanel /> : null}
            {activeTab === "curves" ? <SprinklerCurveAndMultiMunPanel /> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
