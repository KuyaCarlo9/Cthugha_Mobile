---
description: CTHUGHA-specific UI, shell, and 2.5D CAD workflow invariants (GM-51).
---

# CTHUGHA Workflow & UI Invariants (`GM-51`)

1. **Anti-Cockpit Button Naming (`E2E-02`)**:
   - Never include `calculate`, `submit`, or `run` (case-insensitive) in any `<button>` text or `aria-label` (e.g., use `Auto-Layout` / `Auto-Layout Zone`, never `Run Auto-Layout`).
   - Preserve cold-load `Form & Verdict` invariants: `<= 7` `[data-testid^="l1-control-"]` groups, `0` visible conditional fields, collapsed L2 drawer, and `0` `table`/`td` cells on cold load and inside 2.5D canvas views.

2. **Shell & Verification Discipline (Windows PowerShell 5.1)**:
   - Never run inline `npx tsx -e` or `node -e` commands; write a temporary script file in the conversation `scratch/` directory and execute `npx tsx <scriptPath>` instead.
   - Never chain PowerShell 5.1 commands with `&&` or `||`; use `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.

3. **Standby (`STBY`) & Multi-Elevation Spatial Audit**:
   - Keep `src/engine/spatialValidator.ts` (`L0-LOCKED`) untouched; route UI spatial audits (`CanvasInspector`, `SpatialRedFlagsPanel`, `GuardrailBanner`, `LayoutCanvas25D`) through the shared `L2-GUARDED` `evaluateInstalledSpatialViolations` helper so Standby heads and overlapping multi-elevation zones (e.g., mezzanines) stay consistent across every panel.
