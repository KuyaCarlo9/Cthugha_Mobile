# Project Handoff
- **Updated:** 2026-12-28 08:08
- **Milestone:** v5.1.0 Update — V510-P2 (TraceFloorBar & Ghost Overlays) | Ledger: GM-01..GM-58
- **Status:** In Progress
- **Autopilot:** Strikes: 0/3 | Watchdog: Inactive

## Locked Decisions (Do Not Re-Debate)
- Zero `L0-LOCKED` edits (`.agents/unlock-token.json` remains `active: false`; `GLD-01..GLD-22` untouched).
- Trace Floor toggle + floor picker (defaults to floor below, hidden when < 2 floors, auto-fallback on switch/delete).
- 100% click-through ghost rooms in BOTH `1. Rooms` and `2. Sprinklers`.
- Smart magnet snap priority: Corners -> Flush Walls -> Grid (`0.5 m` / `1 ft`) + Snap pill toggle + visual guides.

## Active Checklist
- [x] V510-P1: Pure snap geometry engine & store trace state (240/240 unit, 82/82 golden)
- [ ] V510-P2: `TraceFloorBar` + click-through ghost overlays & magnetic snapping in Steps 1 & 2
- [ ] V510-P3: `E2E-29`, 10-gate check, visual check, tag `v5.1.0`, push GitHub & verify Vercel

## Active Files
- `src/features/mobile/floorplan/TraceFloorBar.tsx` — new in V510-P2
- `src/features/mobile/floorplan/MobileFloorGridCanvas.tsx` — ghost overlay + magnet snap
- `src/features/mobile/floorplan/MobileSprinklerCanvas.tsx` — ghost overlay

## Open Blockers
- None

## Exact Next Step
1. Commit `V510-P1`, then execute `V510-P2` via `phase_runner.py`.
