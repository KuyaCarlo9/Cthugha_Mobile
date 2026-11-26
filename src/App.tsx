import { SplitWorkspace } from "./features/workspace/SplitWorkspace";
import { TopBar } from "./features/workspace/TopBar";
import { useAFSSStore } from "./store/useAFSSStore";
import "./styles/app.css";

export function App() {
  const positioningBanner = useAFSSStore((s) => s.lastResult.positioningBanner);

  return (
    <div
      style={{
        minHeight: "100vh",
        backgroundColor: "#f1f5f9",
        color: "#0f172a",
        fontFamily:
          'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Oxygen, Ubuntu, Cantarell, sans-serif',
        display: "flex",
        flexDirection: "column",
      }}
    >
      <TopBar />

      <main
        aria-label="Automatic Fire Sprinkler System Hydraulic Calculator Workspace"
        style={{ flex: 1, width: "100%" }}
      >
        <SplitWorkspace />
      </main>

      <footer
        style={{
          backgroundColor: "#0f172a",
          color: "#cbd5e1",
          borderTop: "1px solid #1e293b",
          padding: "10px 16px",
          fontSize: "11px",
          textAlign: "center",
        }}
      >
        {positioningBanner} · CTHUGHA AFSS Calculator v4.0 · NFPA 13 (2022) / NFPA 20 (2022) / NFPA 22 (2023)
        / RA 9514 RIRR (2019)
      </footer>
    </div>
  );
}

export default App;
