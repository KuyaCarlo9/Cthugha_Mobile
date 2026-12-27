import { ArrowLeft, Layers } from "lucide-react";
import { HomeLauncher } from "./features/mobile/HomeLauncher";
import { MobileViewportShell } from "./features/mobile/MobileViewportShell";
import { QuickComputeView } from "./features/mobile/QuickComputeView";
import { useAFSSStore } from "./store/useAFSSStore";
import "./styles/app.css";

function FloorPlanPlaceholder() {
  const setAppMode = useAFSSStore((s) => s.setAppMode);

  return (
    <section
      data-testid="floor-plan-placeholder"
      aria-label="Floor Plan Workspace Preview"
      className="flex w-full flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm"
    >
      <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 text-red-700">
        <Layers size={24} aria-hidden="true" />
      </div>
      <h1 className="m-0 text-base font-bold text-slate-900">Floor Plan Workspace</h1>
      <p className="m-0 text-xs leading-relaxed text-slate-600">
        Multi-floor rooms, sprinkler layout, blueprint, BOQ, notes, and program of works are loading in the
        next workspace update.
      </p>
      <button
        type="button"
        data-testid="floor-plan-placeholder-back-btn"
        onClick={() => setAppMode("HOME")}
        className="mx-auto mt-1 inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-slate-100 px-4 py-2 text-xs font-semibold text-slate-900 transition-colors hover:bg-slate-200"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        <span>Back to Home</span>
      </button>
    </section>
  );
}

export function App() {
  const appMode = useAFSSStore((s) => s.appMode);

  return (
    <MobileViewportShell>
      {appMode === "HOME" && <HomeLauncher />}
      {appMode === "QUICK_COMPUTE" && <QuickComputeView />}
      {appMode === "FLOOR_PLAN" && <FloorPlanPlaceholder />}
    </MobileViewportShell>
  );
}

export default App;
