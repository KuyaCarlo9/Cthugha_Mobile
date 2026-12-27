# Project Handoff
- **Updated:** 2026-12-27 21:39
- **Milestone:** v5.0.0 Redesign — T5-P1 (L0 Multi-Floor Engine & Golden Tests) | Ledger: GM-01..GM-58
- **Status:** In Progress
- **Autopilot:** Strikes: 0/3 | Watchdog: Inactive

## Locked Decisions (Do Not Re-Debate)
- See `MASTER_PLAN.md` (`GM-01..GM-58`), `GRILL_DECISIONS.md`, and `implementation_plan.md`.
- Mobile-only shell (`max-width: 430px` centered even on PC); 2-card launcher (Quick Compute vs Floor Plan).
- Canonical US Customary engine units (`GM-03`); PHP default BOQ with USD toggle; RA 9514 / BFP General Notes Pages 1-2.
- Anti-cockpit button naming (`GM-51`): no `calculate|submit|run` in button text/aria-label.
- Strictly $0-forever offline device-local persistence; no cloud DB / no PC sync UI in v1.
- PowerShell 5.1 only: chain with `; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }`.

## Active Checklist
- [x] T5-P0: L1 Ledger GM-52..58, catalogs & Schema v5 contracts
- [ ] T5-P1: L0 Unlock -> tier5-golden -> multiFloorEnvelope & programOfWorks -> Relock
- [ ] T5-P2: L2 Modular store slices & multiFloorAutoLayout
- [ ] T5-P3: L3/L2 Mobile-only shell, 2-Card Home & Quick Compute
- [ ] T5-P4: L2 Floor tabs, explicit room forms & touch grid
- [ ] T5-P5: L2 Auto Layout vs Manual tap-to-place & zone proof
- [ ] T5-P6: L2 7-part BFP/NFPA deliverables hub & editable previews
- [ ] T5-P7: L2 Vector blueprint & 7-sheet PDF package exporter
- [ ] T5-P8: L1 E2E gates (25..27 + legacy nav), Audi-Thor audit & v5.0.0 tag

## Active Files
- `.agents/unlock-token.json` — activating path-scoped L0 unlock for T5-P1 only
- `src/engine/multiFloorEnvelope.ts` — new in T5-P1
- `src/engine/programOfWorks.ts` — new in T5-P1
- `tests/golden/tier5-golden.spec.ts` — new in T5-P1

## Open Blockers
- None

## Exact Next Step
1. Commit T5-P0, execute `T5-P1` via `phase_runner.py`, then relock `.agents/unlock-token.json` immediately.
