# Project Handoff
- **Updated:** 2026-12-27 23:51
- **Milestone:** v5.0.1 Update — V501-P2 (SI/US Readability, Label Cleanup & Canvas Polish) | Ledger: GM-01..GM-58
- **Status:** In Progress
- **Autopilot:** Strikes: 0/3 | Watchdog: Inactive

## Locked Decisions (Do Not Re-Debate)
- Zero `L0-LOCKED` edits (`.agents/unlock-token.json` remains `active: false`; `GLD-01..GLD-22` untouched).
- Auto-sync Floor Plan `hazardClass` to `multiFloorEnvelope.governingHazardClass` + manual pin dropdown with amber warning on lower-demand pin & 1-tap `Auto (Worst-Case)` reset.
- Completely separate local drafts for Quick Compute & Floor Plan; Saved Projects show mode badge and auto-route cleanly.
- Anti-cockpit button naming (`GM-51`): no `calculate|submit|run` in button text/aria-label.
- PowerShell 5.1 only: chain with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.

## Active Checklist
- [x] V501-P1: Independent mode drafts, governing hazard auto-sync & Home mode routing (217/217 unit, 82/82 golden)
- [ ] V501-P2: SI/US readability, readable floor/pipe labels, canvas label pills & mobile UX polish
- [ ] V501-P3: E2E updates, 10-gate check, live browser audit, tag `v5.0.1`, push GitHub & verify Vercel

## Active Files
- `src/features/mobile/mobileDisplayFormatters.ts` — new in V501-P2
- `src/features/mobile/floorplan/ZoneComparisonDrawer.tsx` — pin dropdown & SI/US prose
- `src/features/mobile/floorplan/MobileSprinklerCanvas.tsx` — label pills & riser left padding

## Open Blockers
- None

## Exact Next Step
1. Commit `V501-P1`, then execute `V501-P2` via `phase_runner.py`.
