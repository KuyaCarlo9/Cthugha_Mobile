import { FloorPlanWorkspace } from "./features/mobile/floorplan/FloorPlanWorkspace";
import { HomeLauncher } from "./features/mobile/HomeLauncher";
import { MobileViewportShell } from "./features/mobile/MobileViewportShell";
import { QuickComputeView } from "./features/mobile/QuickComputeView";
import { useAFSSStore } from "./store/useAFSSStore";
import "./styles/app.css";

export function App() {
  const appMode = useAFSSStore((s) => s.appMode);

  return (
    <MobileViewportShell>
      {appMode === "HOME" && <HomeLauncher />}
      {appMode === "QUICK_COMPUTE" && <QuickComputeView />}
      {appMode === "FLOOR_PLAN" && <FloorPlanWorkspace />}
    </MobileViewportShell>
  );
}

export default App;
