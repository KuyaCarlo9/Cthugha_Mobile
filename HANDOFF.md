# Project Handoff
- **Updated:** 2026-12-28 00:00
- **Milestone:** v5.0.1 Update — V501-P3 (E2E, Live Audit, Tag & Deploy) | Ledger: GM-01..GM-58
- **Status:** In Progress
- **Autopilot:** Strikes: 0/3 | Watchdog: Inactive

## Locked Decisions (Do Not Re-Debate)
- Zero `L0-LOCKED` edits (`.agents/unlock-token.json` remains `active: false`; `GLD-01..GLD-22` untouched).
- Auto-sync Floor Plan `hazardClass` to `multiFloorEnvelope.governingHazardClass` + manual pin dropdown with amber warning on lower-demand pin & 1-tap `Auto (Worst-Case)` reset.
- Completely separate local drafts for Quick Compute & Floor Plan; Saved Projects show mode badge and auto-route cleanly.
- Anti-cockpit button naming (`GM-51`): no `calculate|submit|run` in button text/aria-label.

## Active Checklist
- [x] V501-P1: Independent mode drafts, governing hazard auto-sync & Home mode routing (`2c399d0`)
- [x] V501-P2: SI/US readability, readable floor/pipe labels, canvas label pills & mobile UX polish (225/225 unit, build ok)
- [ ] V501-P3: E2E updates, 10-gate check, live browser audit, tag `v5.0.1`, push GitHub & verify Vercel

## Active Files
- `e2e/26-v5-multifloor-rooms-and-sprinklers.spec.ts` — adding governing zone pin E2E
- `e2e/28-v5-a11y-offline-and-golden-parity.spec.ts` — adding draft isolation E2E

## Open Blockers
- None

## Exact Next Step
1. Commit `V501-P2`, extend E2E-26 & E2E-28, run 10-gate suite + live browser check, tag `v5.0.1`, push & verify Vercel.
