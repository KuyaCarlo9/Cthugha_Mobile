# CTHUGHA — Automatic Fire Sprinkler System (AFSS) Calculator: Master Architecture & Engineering Specification (`MASTER_PLAN.md`)

> [!IMPORTANT]
> **Product Positioning & Liability Boundary (GM-24)**: Tier 1–3 outputs are locked to **"Preliminary Design & Feasibility — Not for Permit Submittal"**. Every exported PDF report and UI verdict must display the engine version, standards edition hash, full assumptions/heuristics disclosure, code citations, a `"Prepared by / PRC License No."` signature block for the Professional Mechanical Engineer (PME), and a permanent footer disclaimer. Permit-grade language unlocks **only** in Tier 4 once exact 3D fitting/valve curves and nodal/Hardy Cross solvers are active.

---

## 0. Decision Ledger (`GM-01` .. `GM-63`), Source Transcript Errata (`ERR-01` .. `ERR-06`) & Audit Log

### 0.1 Decision Ledger (`GM-01` .. `GM-63`)

| ID | Topic | Locked Decision |
| :--- | :--- | :--- |
| **GM-01** | Production Tier Map | **T1**: Smart MVP (form-driven, idealized end-fed tree, explicit heuristic allowances, QR/slope/dry adjustments, municipal supply curve). **Never ship Barebones MVP.** **T2**: Exact-network engine (per-segment fittings $L_e$, velocity pressure $P_v$, manufacturer valve/backflow curves, Darcy-Weisbach antifreeze, multi-test municipal booster, NFPA 14 combined standpipe demand, segment auto-sizing). **T3**: 2.5D top-view drawing canvas (`{x, y, z}` nodes) + spatial code validator + sprinkler recommender + automatic fitting/reducer detection. **T4**: Gridded/looped solver (Hardy Cross / nodal matrix) + permit-grade BFP/NFPA 13 submittal report + BOQ & cloud projects. |
| **GM-02** | Pinned Code Editions | **NFPA 13 (2022)**, **NFPA 20 (2022)**, **NFPA 22 (2023)**, **RA 9514 RIRR (2019)**. All `/src/data/standards/` files carry an `edition` string so 2025 editions can be added side-by-side without mutating existing data. |
| **GM-03** | Canonical Internal Units | **US Customary** (`gpm`, `psi`, `ft`, `in`, `ft²`, `gpm/ft²`, `gal`, `min`, `ft/s`) inside `/src/engine/`. Metric/SI conversions (`L/min`, `bar`, `m`, `mm`, `m²`, `mm/min`, `m³`, `m/s`) occur **only** at the UI/Export display boundary via pure functions in `/src/engine/units.ts`. `useAFSSStore` stores `ProjectInput` canonically in US Customary units as the single source of truth; toggling `displayUnitSystem: 'SI' \| 'US'` is a pure view projection that never mutates `ProjectInput`. Default display unit system: **SI (Metric)** (Philippine engineering practice) with instant 1-click Imperial toggle. |
| **GM-04** | Tier 1 Heuristic Allowances | Keep the $\times 1.20$ pipe equivalent-length fitting multiplier and $+10\text{ psi}$ riser/valve pressure loss allowance as **NON-CODE heuristics** (`source: 'heuristic'`), stored in `/src/data/catalogs/heuristics.json` (`L1-GRILL-ME`), disclosed explicitly in Output Layer 2 and PDF exports, and overridable in Input Level 2. |
| **GM-05** | Source Transcript Errata Policy | **Code Wins**: Every discrepancy in `automatic fire sprinkler system calculator.txt` is logged as an explicit Errata entry (`ERR-01`..`ERR-06`) in §0.2, implemented in its code-correct mathematical form, and guarded by a golden test that fails if the transcript's flawed formula is used. |
| **GM-06** | Water-Supply Duration Policy | Default to the **upper bound** of the NFPA 13 (2022) Table 19.2.3.1.2 duration range (**LH: 30 min, OH: 90 min, EH: 120 min**), then take $\max(\text{NFPA 13}, \text{RA 9514 RIRR})$. User may step down to the lower bound (OH: 60 min, EH: 90 min per §19.2.3.1.2.1) in Input Level 2, which triggers a `WARN` flag (`"Requires AHJ acceptance & constantly attended waterflow alarm supervision"`). |
| **GM-07** | Standpipe Scope (NFPA 14 / RA 9514) | Tier 1 computes **sprinkler demand + NFPA 13 hose stream allowance only**. When highest sprinkler elevation $\ge 15\text{ m}$ ($49.21\text{ ft}$, RA 9514 high-rise threshold) or storeys $\ge 4$, display a persistent `WARN` banner: `"Standpipe demand (NFPA 14 / RA 9514 §10.2.6.6) not included in Tier 1"`. Full NFPA 14 combined demand is a Tier 2 forward hook. |
| **GM-08** | Hose-Allowance Accounting | Total NFPA 13 hose allowance (LH: 100, OH: 250, EH: 500 gpm) splits into **Inside Hose** ($0, 50,\text{ or }100\text{ gpm}$, default $0\text{ gpm}$ in L1, configurable in L2, clamped to $\le Q_{\text{hose,total}}$ and added at the base of the system riser $R_{\text{base}}$) and **Outside Hose** ($\max(0, Q_{\text{hose,total}} - Q_{\text{hose,in}})$, added at the water supply). Vertical riser pipe carries $Q_{\text{sprinkler}}$; combined supply flow at $R_{\text{base}}$ is $Q_{\text{riser,base}} = Q_{\text{sprinkler}} + Q_{\text{hose,in}}$. Fire pump flow demand includes Outside Hose **iff** `"Pump feeds yard hydrants / outside hose"` is ON (default **ON** for PH dedicated cistern practice). Water tank volume **always** uses $(Q_{\text{sprinkler}} + Q_{\text{hose,total}}) \times \text{Duration}$. |
| **GM-09** | Fire Pump Selection & Safety Margin | Select the smallest standard NFPA 20 rated capacity $Q_{\text{rated}} \ge Q_{\text{pump,demand}}$ (if $Q_{\text{pump,demand}} > 5000\text{ gpm}$, trigger `BLOCK: DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP`). Rated net pressure $P_{\text{rated}} = \max(40, \lceil (P_{\text{demand}} + P_{\text{margin}} - P_{\text{suction,min}}) / 5 \rceil \times 5)\text{ psi}$. Default safety margin: $P_{\text{margin}} = \max(10\text{ psi}, 0.10 \cdot P_{\text{demand}})$, overridable in L2. Verify generic NFPA 20 curve ($120\%$ nominal churn / $140\%$ max churn cap, $\ge 65\%$ at $150\%$ flow) clears demand. |
| **GM-10** | Jockey Pump Sizing Rule | Flow $Q_{\text{jockey}} = \min(0.95 \cdot K\sqrt{7},\; \max(1.0\text{ gpm}, Q_{\text{leakage}} / 10\text{ min}))$ strictly capped below single-head minimum flow ($< K\sqrt{7}$). Show $1\%$ of rated fire pump flow as an advisory cross-check note. Pressure settings per NFPA 20 (2022) §4.28 / Annex A.4.28 & A.14.2.6: $\text{Stop} = P_{\text{churn,net}} + P_{\text{suction,static}}$, $\text{Jockey Start} = \text{Stop} - 10\text{ psi}$, $\text{Fire Pump Start} = \text{Jockey Start} - 5\text{ psi}$. |
| **GM-11** | Pipe Velocity Limits & Auto-Upsizing | Tier 1 issues **advisory flags only** (no automatic iterative re-solve of user-overridden sizes): `WARN` (amber) when segment velocity $V > 20\text{ ft/s}$ ($6.10\text{ m/s}$), severe `WARN` (red) when $V > 32\text{ ft/s}$ ($9.75\text{ m/s}$), plus an NFPA 20 (2022) §4.16.3.2 suction-pipe check ($V \le 15\text{ ft/s}$ at $150\%$ rated pump flow). |
| **GM-12** | Tier 1 Idealized Network & Pipe Seeding | Synthesize a conservative **end-fed branch-line, end-fed cross-main tree**: remote area length parallel to branch lines $= 1.2\sqrt{A_d}$; $N_b = \lceil 1.2\sqrt{A_d} / S \rceil$ heads per branch at spacing $S$; $n_{\text{br}} = \lceil N / N_b \rceil$ branch lines spaced at $L$. **Seeding rules**: (1) Branch segments seeded from **NFPA 13 Chapter 27 Pipe Schedule head-count tables** for LH/OH (and $\le 20\text{ ft/s}$ velocity rule for EH or overflow head counts); (2) Cross Main seeded from the smallest nominal diameter meeting main design velocity $V \le 12.0\text{ ft/s}$ (or NFPA 13 Ch. 27 schedule up to `3"`); (3) Feed Main & Riser seeded from the smallest nominal diameter meeting supply main design velocity $V \le 10.0\text{ ft/s}$ (capped at `3"` for CPVC). User can override any of the 4 pipe groups in Input Level 3. |
| **GM-13** | Technology Stack | **Vite + React 19 + TypeScript (strict)** static SPA; **Zustand** store; **Zod** schemas; **Vitest + fast-check** unit/property/golden suites; **Playwright** E2E; **Recharts** + `d3-scale` (`scalePow().exponent(1.85)`) for $N^{1.85}$ supply/demand graph; **`@react-pdf/renderer`** client-side PDF export; **pnpm**; **Biome** format/lint; **PWA** offline service worker. |
| **GM-14** | 4-Axis Edit-Access Governance | 4 levels (`L0-LOCKED`, `L1-GRILL-ME`, `L2-GUARDED`, `L3-OPEN`) evaluated across 4 axes: (1) Path Scope, (2) Edit Authority, (3) Pre-Edit Ritual, (4) Verification Gate. Enforced via `.agents/rules/governance.md`, `CODEOWNERS`, and `scripts/check-governance.ts` in CI. |
| **GM-15** | L0 Bootstrap Protocol | L0 opens once per Tier via an explicit user prompt token `UNLOCK L0 BOOTSTRAP-T<n> GM-15`. Golden tests (`/tests/golden/`) are authored **first (red)**, then `/src/data/standards/` and `/src/engine/` are implemented to turn them **green**, and L0 automatically re-locks at the Tier release tag (`v1.0.0`). |
| **GM-16** | Test Suite Governance Classification | `/tests/golden/` (fixtures, expected values, tolerances) = **`L0-LOCKED`**; `/e2e/` (Playwright acceptance specs) = **`L1-GRILL-ME`**; `/tests/unit/` and `/tests/property/` = **`L2-GUARDED`**. |
| **GM-17** | Golden Test Tolerance Tiers | **Tier A (Closed-form formulas)**: relative error $\le 10^{-9}$. **Tier B (Independent step-by-step hand/spreadsheet calcs)**: per-node pressure $\pm 0.10\text{ psi}$, per-node flow $\pm 0.10\text{ gpm}$, final system demand $\pm 0.50\%$. **Tier C (Published worked examples — NFPA 13 Handbook / Pat Brock)**: total flow $\pm 1.0\%$, total pressure $\max(\pm 2.0\%, \pm 1.0\text{ psi})$. **Equipment selection** (NFPA 20 rated capacity, tank $\text{m}^3$ rounded): **exact match**. **Unit round-trip** ($\text{SI} \leftrightarrow \text{US}$): relative error $\le 10^{-12}$. |
| **GM-18** | Progressive-Disclosure UI Map | **Input L1**: Hard cap of $\le 7$ primary control groups (`[data-testid^="l1-control-"]`) visible on initial load. **Input L2**: Collapsed `"Advanced Engineering Defaults"` drawer. **Input L3**: Nested `"Expert Overrides"` section with per-field reset badges. **Output Layer 1**: $\le 4$ KPI Verdict Cards + Guardrail Banner slot. **Output Layer 2**: Interactive $N^{1.85}$ Supply vs. Demand chart, Controlling Remote Area summary, Active Assumptions & Overrides pill list. **Output Layer 3**: Node-by-Node Hydraulic Table, Pipe Sizing Schedule, Standards Citations, and PDF Report Exporter. |
| **GM-19** | Municipal Supply Check in Tier 1 | Included in **Tier 1**: 3-input closed-form $N^{1.85}$ water supply curve ($Q_{\text{avail}}(P) = Q_F \cdot ((P_S - P)/(P_S - P_R))^{0.54}$ for $P_S > P_R > 0$). Evaluates pass/fail + pressure cushion at total demand; if insufficient, falls through to booster pump sizing using $P_{\text{suction}} = \max(0, P_{\text{avail}})$ (emitting a `WARN` if municipal residual drops below $20\text{ psi}$ per NFPA 20 §4.16.3.4). |
| **GM-20** | Hard-Boundary Guardrail Severities | **`BLOCK`** (suppresses KPI numerical cards, renders high-contrast explanation + required Tier/engine): Storage/warehouse $> 12\text{ ft}$ ($3.66\text{ m}$), ceiling height $> 30\text{ ft}$ ($9.14\text{ m}$, ESFR/CMSA domain), antifreeze systems (`darcy-weisbach`), gridded/looped layout in Tier 1, unprotected combustible concealed spaces requiring $3000\text{ ft}^2$ design area, CPVC combined with Dry Pipe or Extra Hazard (`EH1`/`EH2`), invalid municipal test $P_R \ge P_S$, or pump demand $> 5000\text{ gpm}$. **`WARN`** (renders KPI numbers + amber banner + PDF watermark): velocity $> 20\text{ ft/s}$ (or $> 32\text{ ft/s}$), duration below upper bound, standpipe not included, CPVC in `OH1`/`OH2`, total churn discharge pressure $> 175\text{ psi}$ (or $> 250\text{ psi}$), $L_{\text{run}} < L_{\text{cm}}$, municipal residual $< 20\text{ psi}$, or any manual code override. Remote head $< 7\text{ psi}$ is auto-clamped to $7\text{ psi}$ ($Q_1 = K\sqrt{7}$). |
| **GM-21** | Tier 1 Pipe Material Catalog | **Black Steel Sch 40** (ASTM A53/A795, $C=120$ wet / $100$ dry), **Black Steel Sch 10** (ASTM A135/A795, $C=120$ wet / $100$ dry), **Galvanized Steel Sch 40** ($C=120$ wet / $100$ dry), **CPVC SDR 13.5** (ASTM F442, $C=150$, wet + LH/listed OH only, max catalog size `3"`). $C$-factors live in `/src/data/standards/` (`L0-LOCKED`); nominal-to-internal diameters and Darcy absolute roughness $\varepsilon$ live in `/src/data/catalogs/pipes.json` (`L1-GRILL-ME`). |
| **GM-22** | RA 9514 RIRR (2019) Role | Provides: (a) RIRR Occupancy Division picker that recommends an NFPA 13 hazard class, (b) statutory AFSS/standpipe trigger banners (Rule 10 Division 6, $\ge 15\text{ m}$ high-rise threshold), and (c) $\max(\text{NFPA}, \text{RIRR})$ override rule. Every RIRR clause carries a `verified: boolean` flag until verified against the user's printed BFP RIRR copy. |
| **GM-23** | Playwright E2E Matrix & 10 Release Gates | Browsers: **Chromium desktop** ($1440\times 900$), **WebKit iPhone 13** (mobile two-tab layout), **Firefox desktop** smoke. 10 mandatory gates: L1 $\le 7$ control groups cap, zero-button reactivity $\le 150\text{ ms}$ p95, OH1 golden KPI parity in SI & Imperial, byte-identical unit toggle round-trip, `BLOCK`/`WARN` banner assertions (desktop & mobile sticky bar), override disclosure in Layer 2 & PDF, PDF download & watermark verification, `localStorage` + JSON export/import round-trip, `axe-core` zero serious/critical a11y + keyboard-only flow, PWA offline calculation. |
| **GM-24** | Preliminary Positioning & PDF Disclaimer | Every screen and PDF displays `"PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"` (Tier 1–3), engine/data hash, heuristics disclosure, citations, PME PRC license signature block, and liability footer. |
| **GM-25** | Versioned Zod Schema & Forward Hooks | Single deterministic contract: `ProjectInputSchema` (`schemaVersion: 1`, canonical US units) $\rightarrow$ `solve(input)` $\rightarrow$ `AFSSResultSchema` (`schemaVersion: 1`). Forward hooks reserved via discriminated unions (`network.kind: 'idealized-tree' \| 'graph'`, `layout: 'tree' \| 'gridded'`, `supply`, `fittings[]`, `standpipe?`, `suction?`, `fluid?`) and pure migration functions (`src/schema/migrations/index.ts` & `v1-to-v2.ts`). |
| **GM-26** | Design-Area Adjustments & Ceiling Height | Checking `"Quick-Response (QR) Heads"` reveals a required inline `"Ceiling Height"` input (no silent default; store enters `inputReadiness = 'AWAITING_REQUIRED_INPUT'` and KPIs render `'—'` with a neutral prompt until entered). Area modifiers compound multiplicatively on base $A_{d0}$: $A_d = A_{d0} \times (1.30\text{ if dry}) \times (1.30\text{ if slope} > 2:12) \times (1 - y/100\text{ if QR eligible})$, where $y = \text{clamp}(55 - 1.5h_{\text{ft}}, 25, 40)$. |
| **GM-27** | Bundled Engineering & UX Defaults | Default wet pipe, $K=5.6$, Black Steel Sch 40, $S \times L$ at max permitted spacing per hazard (LH $15\times 15=225\text{ ft}^2$, OH $13\times 10=130\text{ ft}^2$, EH $10\times 10=100\text{ ft}^2$ — conservative for per-head flow), min suction pressure $0\text{ psi}$, $P_v$ ignored in T1, full floating-point internal math with domain-specific display rounding, effective tank volume on KPI card, Recharts $N^{1.85}$ axis, `localStorage` + JSON file persistence. |
| **GM-28** | Governance of Unmapped Workspace Paths | `/tests/golden/` = `L0-LOCKED`; `MASTER_PLAN.md`, `.agents/` (excluding transient `.agents/unlock-token.json`), `.github/workflows/`, `CODEOWNERS`, `/e2e/` = `L1-GRILL-ME`; root build/lint/test configs & SPA entry points (`package.json`, `pnpm-lock.yaml`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `biome.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/vite-env.d.ts`) = `L2-GUARDED`; `/public/` and `/docs/` = `L3-OPEN`; any unmapped path defaults to `L2-GUARDED`. |
| **GM-29** | Tier 2 Schema Versioning & v1->v2 Migration | `ProjectInputSchema` and `AFSSResultSchema` accept `schemaVersion: z.union([z.literal(1), z.literal(2)])` so all Tier 1 `v1` golden fixtures and `.afss.json` files remain 100% backwards-compatible. `parseAndMigrateProjectInput()` deterministically upgrades `v1 -> v2` via `src/schema/migrations/v1-to-v2.ts`; new Tier 2 JSON exports emit `schemaVersion: 2`. |
| **GM-30** | Manufacturer Valve & Backflow ΔP(Q) Curves | Store representative UL/FM piecewise-linear $\Delta P(Q)$ tables (`2"`–`10"`) in `/src/data/catalogs/valves.json` (`L1-GRILL-ME`) for `RPZ_BACKFLOW`, `DCVA_BACKFLOW`, `WET_ALARM_CHECK`, `DRY_PIPE_VALVE`, `BUTTERFLY_OSY_CONTROL`, and `BASKET_STRAINER`, plus custom $\Delta P$ override. Assigning explicit riser or edge valve assemblies replaces Tier 1's flat $+10\text{ psi}$ heuristic (`source: 'valve-curve'`). |
| **GM-31** | NFPA 14 / RA 9514 §10.2.6.6 Combined Standpipe | Default Class I / III combined system: `500 gpm` first standpipe + `250 gpm` each additional standpipe, capped at `1,000 gpm` (fully sprinklered, NFPA 14 §7.10.1.1.5) or `1,250 gpm` (partially sprinklered); `100 psi` (`6.90 bar`) min residual at topmost `2-1/2"` outlet + static elevation & standpipe riser friction loss; min `30 min` standpipe duration (tank uses $\max(t_{\text{sprinkler}}, t_{\text{standpipe}})$). Fully sprinklered (default) uses $\max(\text{sprinkler+hose}, \text{standpipe})$ per NFPA 14 §7.10.1.3.1; partially sprinklered adds sprinkler + standpipe flows. Enabling standpipe resolves `WARN_STANDPIPE_NOT_INCLUDED_TIER1`. |
| **GM-32** | Antifreeze Catalog & Darcy-Weisbach Solver | Unlock `frictionModel: 'darcy-weisbach'` in Tier 2 (replacing Tier 1's `BLOCK_DARCY_TIER2` with `BLOCK_ANTIFREEZE_REQUIRES_DARCY` when `antifreezeVolumeGal > 40` under Hazen-Williams per NFPA 13 §28.2.2.1.3). Ship `/src/data/catalogs/fluids.json` (`L1-GRILL-ME`) with presets `WATER_68F` ($\rho=62.4\text{ lb/ft}^3, \mu=1.00\text{ cP}$), `PROPYLENE_GLYCOL_38PCT_20F` ($\rho=64.8, \mu=8.50$), `GLYCERIN_48PCT_20F` ($\rho=70.5, \mu=14.2$), and `CUSTOM`. Darcy mode computes Colebrook-White pipe friction + fluid-density static head ($\rho/144\text{ psi/ft}$). |
| **GM-33** | Velocity Pressure $P_v$, Iterative Auto-Sizer & Expanded Pipe Catalog | Optional NFPA 13 §28.2.3 Velocity Pressure (`includeVelocityPressure: true`): computes $P_v = 0.001123 Q^2/d^4$ and solves $P_n = P_t - P_v$ iteratively to $|\Delta P_n| < 10^{-6}\text{ psi}$ (clamping remote head $P_n \ge 7.0\text{ psi}$). Iterative Auto-Sizer (`autoSizeUnlockedEdges: true` in graph mode): optimizes unlocked edges (`isSizeLocked: false`) bottom-up targeting $V \le 20\text{ ft/s}$ (branch), $\le 12\text{ ft/s}$ (cross main), $\le 10\text{ ft/s}$ (feed/riser) with monotonic upsize guard ($\le 10$ passes). Expand `pipes.json` (`L1-GRILL-ME`) with `COPPER_TYPE_K`, `COPPER_TYPE_L`, `COPPER_TYPE_M` (ASTM B88, $C=150$), `DUCTILE_IRON_CL` (AWWA C151/C104, $C=140$), and `HDPE_DR11` (AWWA C906, $C=150$, underground supply). |
| **GM-34** | Multi-Test Municipal Supply, NPSHa vs. NPSHr & NFPA 22 Cistern $L\times W\times H$ | Multi-test municipal supply evaluates conservative lower envelope $P_{\text{avail}}(Q) = \min_i P_{\text{supply},i}(Q)$ across primary + `additionalFlowTests[]` (`BLOCK` if any test has $P_R \ge P_S$). NPSHa at $150\%$ rated pump flow: $\text{NPSHa}_{\text{ft}} = (P_{\text{atm}} - P_{\text{vapor}})\times 2.31 + h_{\text{static,ft}} - h_{f,\text{suction,ft}}$, compared against NFPA 20 generic `NPSHr` table (or override) + $2.0\text{ ft}$ safety margin (`WARN_NPSH_CAVITATION_RISK` when $\text{NPSHa} < \text{NPSHr} + 2.0\text{ ft}$, `BLOCK_NPSH_NON_POSITIVE` when $\text{NPSHa} \le 0$). NFPA 22 concrete cistern auto-dimensioning: default rectangular $L:W = 2:1$, effective depth $H_{\text{eff}} = 3.0\text{ m}$ ($9.8425\text{ ft}$, overridable), freeboard $= \max(10\% H_{\text{eff}}, 1.0\text{ ft})$, dead zone $= 1.0\text{ ft}$ below suction centerline, vortex plate width $\ge 2 D_{\text{suction}}$ (NFPA 22 §14.2.13). |
| **GM-35** | Extended Coverage (EC) & Residential Sprinkler Curves | Add `sprinklerCurveMode: 'STANDARD_SPRAY' \| 'EXTENDED_COVERAGE' \| 'RESIDENTIAL'`. `EXTENDED_COVERAGE` (NFPA 13 Table 11.2.2.1.2 & §19.2.3.2.5): allows spacing up to `20×20 ft` (`400 ft²`) for LH & OH1/OH2 (LH $K \ge 5.6$, OH $K \ge 11.2$), enforces $\ge 5$ operating sprinklers ($\max(5, \lceil A_d/A_s \rceil)$), and enforces listed minimum head flow by spacing/hazard (LH 20×20 $\ge 40\text{ gpm}$, OH1 20×20 $\ge 60\text{ gpm}$, OH2 20×20 $\ge 80\text{ gpm}$, $P_1 \ge 7\text{ psi}$). `RESIDENTIAL` (NFPA 13 §19.4.1 / §19.4.2): wet LH dwelling units, designs up to $N = \min(4, \max(1, N_{\text{comp}}))$ sprinklers in compartment, min density $0.10\text{ gpm/ft}^2$ and min listed flow $\ge 13\text{ gpm}$ at $\ge 7\text{ psi}$, $100\text{ gpm}$ hose, $30\text{ min}$ duration. |
| **GM-36** | Tier 2 Anti-Cockpit UX Placement & Tier 1 L2 Polish Fixes | Preserve Tier 1 cold-load invariants (`<= 7` L1 control groups, `0` conditional fields, collapsed L2 drawer, `0` `table td` cells on cold load). Place Tier 2 features inside a collapsed `"Tier 2 Exact-Network & Equipment Modules"` accordion inside L2 with 5 sub-tabs (Network DAG Table Editor, Combined Standpipe, Suction/NPSH & Cistern $L\times W\times H$, Fluid/Darcy & $P_v$, Sprinkler Curve & Multi-Test Municipal). Surface active Tier 2 verdicts in Output Layer 2/3 & PDF only when enabled. Include 4 Tier 1 L2 fixes: favicon link in `index.html`, `<label htmlFor>` -> `aria-labelledby` in `PrimaryInputsL1.tsx`, `SupplyDemandChartL2.tsx` Y-axis scaling + SVG `<clipPath>`, and `SplitWorkspace.tsx` narrow mobile sticky bar wrapping. |
| **GM-37** | 2.5D Canvas Rendering Engine | Native interactive React SVG (`<svg>` with pan/zoom `viewBox`, zero new npm dependencies, crisp vector zoom, full DOM `data-testid` & Playwright/axe inspectability). No 3D WebGL / Three.js. |
| **GM-38** | Snap-to-Grid Precision & 3D Length Sync | Adaptive unit-matched snap grid (`0.50 m` default / `0.25 m` fine in SI; `1.0 ft` default / `0.5 ft` fine in Imperial; toggleable freehand) + auto-sync edge straight length to 3D Euclidean $\sqrt{\Delta x^2 + \Delta y^2 + \Delta z^2}$ when drawing/moving nodes (per-edge `use3DGeometryLength` flag). |
| **GM-39** | Optional Client-Side Floorplan Underlay | Optional client-side image underlay (`PNG`/`JPG`/`SVG` with 2-point real-world scale calibration, X/Y offset, and opacity slider — 100% offline, zero extra npm bundle weight; transient session state). |
| **GM-40** | Automatic Node-Angle & Diameter-Change Detector | 3D vector angle thresholds at nodes (`< 22.5°` straight, `22.5°–67.5°` `ELBOW_45`, `> 67.5°` `ELBOW_90`; degree $\ge 3$ junction assigns `TEE_THROUGH` to collinear incoming $< 45^\circ$ and `TEE_BRANCH` to side inlets $\ge 45^\circ$) + diameter-step `REDUCER` detection (`CONCENTRIC` default, `ECCENTRIC` on horizontal suction/air-trap transitions) active whenever `edge.autoDetectFittings = true`. |
| **GM-41** | Sprinkler Recommender Matrix | Full NFPA 13 Table 7.2.4.1 & occupancy matrix driven by hazard class, ceiling height, system type, optional `maxAmbientCeilingTempF` ($\le 100^\circ\text{F} \to 155^\circ\text{F}$ Ordinary, $101\text{–}150^\circ\text{F} \to 200^\circ\text{F}$ Intermediate, $151\text{–}225^\circ\text{F} \to 286^\circ\text{F}$ High, $> 225^\circ\text{F} \to 360^\circ\text{F}$ Extra High), and optional `ceilingConstruction` (`FINISHED_SUSPENDED -> PENDENT`, `EXPOSED_UNOBSTRUCTED` or `dry -> UPRIGHT`, `CORRIDOR_NARROW` on LH/OH1 `-> SIDEWALL`), including `CMSA`/`ESFR` Tier 4 advisory rows when `STORAGE_OVER_12FT` or ceiling $> 30\text{ ft}$ while keeping KPIs `BLOCK`ed (`payload: null`) per `GM-20`. |
| **GM-42** | Workspace Integration, Visual Equipment Nodes & Schema v3 | Preserve default cold-load `Form & Verdict` view (`<= 7` L1 control groups, `0` conditional fields, collapsed L2 drawer, `0` `table td` cells so `E2E-01..14` stay green) + add TopBar mode switcher (`Form & Verdict` \| `2.5D Layout Canvas`) + `"Open in 2.5D Canvas"` button in Tier 2 Network DAG tab; extend `GraphNode.kind` with `"PUMP_ROOM"` & `"CISTERN"` synced to Dashboard/PDF; bump `SchemaVersionSchema` to `1 \| 2 \| 3` with deterministic `v1 -> v2 -> v3` migration (`v2-to-v3.ts`). |
| **GM-43** | Gridded / Looped Hydraulic Solver | Newton-Raphson Nodal Pressure-Head Matrix (Global Gradient Algorithm via Gaussian elimination with partial pivoting) converging to $|\Delta P| \le 10^{-5}\text{ psi}$ and $|\sum Q| \le 10^{-4}\text{ gpm}$ in $\le 100$ iterations across Hazen-Williams and Darcy-Weisbach pipes + exact fittings + valve curves/$C_v$, plus automated NFPA 13 §28.2.4.4 branch-shift peaking verification. Unlocks when `layout === 'gridded'` AND `network.kind === 'graph'` (preserving `idealized-tree` + `gridded` `BLOCK_GRIDDED_TIER4` regression). |
| **GM-44** | High-Piled / Rack Storage (`> 12 ft`, NFPA 13 Ch. 20–23) | Full ceiling-only `CMDA`, `CMSA` (`K11.2/16.8/19.6/25.2`), and `ESFR` (`K14.0/16.8/22.4/25.2/28.0/33.6`) up to `45 ft` ceiling for Class I–IV & Group A Plastics (palletized + single/double-row racks). Lifts `BLOCK_STORAGE_OVER_12FT` and `BLOCK_CEILING_OVER_30FT` **only** when `storageConfig?.enabled === true`, preserving all Tier 1–3 `BLOCK` tests when omitted. |
| **GM-45** | Multi-Pump Staging, Drivers, Churn Relief & High-Rise PRVs | Parallel duty NFPA 20 pumps (`2–4` equal units + optional standby) lifting `BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP` **only** when `multiPumpConfig?.enabled === true`; Electric motor (`BHP`, `kW`, `FLA @ 460V`, locked-rotor kVA) and Diesel engine (`BHP` + UL-142 fuel tank `1.0 gal/hp + 5%` per NFPA 20 §11.4.2) sizing; churn relief valve sizing (`> 175` / `> 250 psi` per Table 4.22(a)) + thermal circulation relief; and multi-zone high-rise PRV zone schedule capping every zone at `<= 175 psi`. |
| **GM-46** | Manufacturer $C_v$ Catalog, Cost-Optimized Grid, BOQ & Hangers | Expand `valves.json` with $C_v$ assemblies (`PRV_PRESSURE_REDUCING`, `DELUGE_VALVE`, `SWING_CHECK_CV`, `OSY_GATE_CV`: $\Delta P = (Q/C_v)^2 \cdot \text{SG}$); add cost-weight loop/grid auto-sizer using `pipes.json` `relativeCostPerFt`; export BOQ via zero-dependency RFC-4180 `.csv`, Excel-compatible SpreadsheetML `.xml`, PDF Appendix, and JSON Hanger/Seismic Schedule (NFPA 13 Ch. 17–18, $F_{pw} = C_p W_p$). |
| **GM-47** | Strict 6-Part Permit-Grade Submittal Unlock Gate | Unlocks `"PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT"` **only** when all 6 checks pass simultaneously: (1) `network.kind === 'graph'`, (2) zero `HEURISTIC` assumptions (exact Table 28.2.3.1.1 fittings + explicit valve curves/$C_v$), (3) zero `BLOCK` flags & zero `spatialViolations`, (4) non-empty `preparedByPme` & `prcLicenseNo`, (5) user-signed `permitSubmittal.ra9514ClausesVerifiedByPme === true` attestation (keeping static `ra9514-rirr-2019.json` `verified: false` intact), and (6) if `gridded`, Newton-Raphson solver converged with peaking verified. |
| **GM-48** | Local-First Multi-Project Workspace & Schema v4 | Local-first multi-project library (`IndexedDB` with `localStorage` fallback: save/load/rename/duplicate/delete + `.afss.json` round-trip) paired with a typed `CloudSyncAdapter` (`LocalOnlyCloudSyncAdapter` default, zero secret blockers); bump `SchemaVersionSchema` to `1 \| 2 \| 3 \| 4` with deterministic `v1 -> v2 -> v3 -> v4` migration (`v3-to-v4.ts`). |
| **GM-49** | Audi-Thor `v4.0.1` Targeted Post-Release L0 Remediation | Authorize post-release `v4.0.1` targeted L0 fixes for Audi-Thor findings strictly scoped to `src/engine/{griddedSolver.ts,spatialDetector.ts,equipment.ts,index.ts,validator.ts,hydraulics.ts,graphSolver.ts}` and `tests/golden/tier4-golden.spec.ts` (Darcy argument order & custom fluid properties, gridded `costOptimizeGrid` post-resize checks & step pressure orientation, fixed/standpipe node flows & edge valve items, preserving manual fittings + detecting split junctions in `spatialDetector.ts`, multi-pump per-pump NPSH & municipal static churn, Chapter 20–23 `storageDemand` assumptions & hose clamping, `storageHeightFt >= ceilingHeightFt` guard, and rounded override flag values). |
| **GM-50** | Audi-Thor `v4.0.2` Functional & Physics Remediation | Authorize post-release `v4.0.2` path-scoped L0 fixes across `src/engine/{hydraulics.ts,graphSolver.ts,griddedSolver.ts,validator.ts,boqAndHangers.ts}` and `tests/golden/{tier2-golden.spec.ts,tier4-golden.spec.ts}` (governing `effectiveKFactor` in ESFR/CMSA/CMDA storage calculations without inflating branch pressure to `input.kFactor = 5.6`, gating `BLOCK_ANTIFREEZE_REQUIRES_DARCY` on `fluidType !== "WATER"` with `toFixed(1)` rounding, preventing gridded `+10 psi` double-counting alongside edge valve curves, and merging manual + auto-detected fittings identically across gridded/BOQ), paired with L1 WinAnsi PDF test updates and `E2E-23` functional regression coverage. |
| **GM-51** | CTHUGHA Workflow & UI Invariants Rule (`.agents/rules/workflow-invariants.md`) | Lock anti-cockpit button naming (`!/calculate\|submit\|run/i`), no inline `npx tsx -e`/`node -e` (PowerShell 5.1 script-file discipline), and shared `L2-GUARDED` Standby/multi-elevation spatial audit conventions via `/learn` + `/grill-me`. |
| **GM-52** | Mobile-Only Viewport Shell | Render strictly inside a centered mobile-format frame (`max-width: 430px`) on both phone and PC browsers; zero desktop multi-column sidebars. |
| **GM-53** | Separated Quick Compute & Floor Plan Launcher | Home screen presents 2 separate calculators: Quick Compute (fast longest-run sizing + calc sheet only) and Floor Plan (full multi-floor project builder unlocking all 7 BFP/NFPA deliverables). |
| **GM-54** | Multi-Floor, Mezzanine & Explicit Per-Room Schema | Floors switcher (`BASEMENT`, `MAIN`, `MEZZANINE`, `ROOF`) with slab elevation, floor-to-floor height, Copy Floor; explicit per-room details (name, occupancy label, rectangle or custom polygon, hazardClass, ceilingHeightFt, sprinklerType including `EXCLUDED`, kFactor, temperatureRatingF, ceilingConstruction) with Copy Room. |
| **GM-55** | Mixed-Hazard Worst-Case Hydraulic Envelope & Full-Building Takeoff | Core NFPA 13/14/20/22 & RA 9514 formulas stay untouched; Floor Plan mode evaluates each `(floorId, hazardClass)` zone (skipping `EXCLUDED`), uses true `zFt = slabElevationFt + ceilingHeightFt`, proves the governing worst-case remote zone, and aggregates ALL installed non-standby heads/pipes/fittings/valves/hangers across every room and floor into BOQ and schedules. |
| **GM-56** | Auto Layout vs. Manual Sprinklers & Overwrite Guard | Users choose Auto Layout (per-room hazard spacing, connected to shared vertical riser stack, tap-editable afterward) or Manual Tap-to-Place with live spacing validation; triggering Auto Layout after manual edits requires confirmation. |
| **GM-57** | 7-Part BFP/NFPA Submittal Package & Soft Draft Warning | Deliverables Hub provides tabbed previews, editable metadata/General Notes (Plan Pages 1-2, RA 9514 + NFPA default), PHP/USD Detailed BOQ (default PHP), Equipment & Materials Schedule, Material Quantities Takeoff, Program of Works, and Hydraulic Calc Sheet, exportable as Combined PDF or Individual Sheets; unresolved code fails prompt Fix Issues vs Export as Draft (stamped DRAFT). |
| **GM-58** | $0-Forever Offline Device-Local Persistence & Schema v5 | Zero cloud database/account/billing risk and no PC sync UI in v1; 100% offline local auto-save with undo/confirm guards. Bump `SchemaVersionSchema` to `1 \| 2 \| 3 \| 4 \| 5` with deterministic `v4 -> v5` migration. |
| **GM-59** | Full-Screen Mobile CAD Layout & Pinch-Zoom | Option 2: Slim floating top strip, ~85% viewport pinch-zoom canvas, narrow right floating side icon rail, slide-up sheets for 1. Rooms & 2. Sprinklers. |
| **GM-60** | Touch Safety Guardrails | 2-finger pinch-zoom/pan always active; 1-finger pan-by-default with tap-to-select-then-drag; 1-tap Undo covering graph & equipment markers; Lock Layout toggle; Auto Layout overwrite confirmation. |
| **GM-61** | Complete Fire Protection Equipment Auto+Manual & Standpipe Sync | 1F `PUMP_ROOM`, `CISTERN`, wet riser, `FDC_SIAMESE`; per-floor `FCV_ASSEMBLY` with `valveCurveId` `WET_ALARM_CHECK`, `STANDPIPE_OUTLET`/FHC ON by default synced to `projectInput.standpipe`, remote `TEST_DRAIN`, auto fittings/reducers, hangers/seismic markers. |
| **GM-62** | Detailed BFP/PRC Blueprint & Vertical Riser Diagram | White CAD Paper `AFSS-FP-01..NN` sheets with dimensions, NFPA 170 symbols, pipe sizes, callout leaders, North arrow, scale bar, expanded legend, BFP/PME title block + `AFSS-FP-RD` Vertical Riser Diagram + synced layer toggles. |
| **GM-63** | 1-to-1 Canvas-to-Deliverable Sync | Equipment Schedule, Detailed BOQ, Material Takeoff & PDF exports sync exact counts of Pump, Cistern, FDC, FCV, FHC, ITV, Sprinklers, Pipes, Fittings, Reducers, Hangers without modifying L0 engine. |

---

### 0.2 Source Transcript Errata (`ERR-01` .. `ERR-06`)

Per **GM-05**, the following errors in `automatic fire sprinkler system calculator.txt` are overridden by the authoritative code formulas and locked with negative golden tests:

| Errata ID | Transcript Statement (Lines) | Authoritative Code Requirement | Mathematical & Engineering Impact |
| :--- | :--- | :--- | :--- |
| **ERR-01** | Lines 515–519 state the Quick-Response (QR) ceiling height area reduction formula is $y = -\frac{2}{3}x + 55$. | **NFPA 13 (2022) §19.2.3.2.3.1 & Figure 19.2.3.2.3.1**: For ceiling height $10\text{ ft} \le h \le 20\text{ ft}$, the percentage reduction is $y = \frac{-3h}{2} + 55 = 55 - 1.5h$, capped at $40\%$ for $h \le 10\text{ ft}$ and $25\%$ at $h = 20\text{ ft}$ ($0\%$ for $h > 20\text{ ft}$). | Transcript's $-\frac{2}{3}x + 55$ yields $41.7\%$ at $20\text{ ft}$ (exceeding the code maximum $40\%$ and the $20\text{ ft}$ limit of $25\%$), dangerously **undersizing** the design area by up to $22\%$. |
| **ERR-02** | Lines 74–95 render the branch-line sprinkler count formula as $N_b = \lceil \frac{1.2 A_d}{S} \rceil$ (losing the radical sign during OCR/copy). | **NFPA 13 (2022) §28.2.4.2.1**: The length of the design area parallel to branch lines must be at least $1.2\sqrt{A_d}$, so $N_b = \left\lceil \frac{1.2\sqrt{A_d}}{S} \right\rceil$. | Omitting $\sqrt{\cdot}$ for $A_d = 1500\text{ ft}^2, S = 12\text{ ft}$ computes $N_b = 150$ heads per branch line instead of $N_b = 4$, completely breaking tree hydraulics. |
| **ERR-03** | Lines 363, 682, 754 list standard NFPA 20 fire pump sizes as `250, 500, 750, 1000 GPM...` only. | **NFPA 20 (2022) §4.10.1 & Table 4.22(a)**: Standard rated capacities are `25, 50, 100, 150, 200, 250, 300, 400, 450, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000 gpm`. | Omitting `100, 150, 200, 300, 400, 450 gpm` forces a $260\text{ gpm}$ Light/Ordinary Hazard system into a $500\text{ gpm}$ pump instead of a $300\text{ gpm}$ pump ($+67\%$ pump oversizing). |
| **ERR-04** | Lines 453, 730 state Ordinary Hazard (OH1) default max spacing is $12\text{ ft} \times 10\text{ ft}$ ($120\text{ ft}^2$) and default duration is $60\text{ min}$. | **NFPA 13 (2022) Table 10.2.4.2.1(b)**: Max protection area per standard spray sprinkler for OH is **$130\text{ ft}^2$** (max spacing $15\text{ ft}$). **Table 19.2.3.1.2 (§19.2.3.1.2.1)**: OH duration is **$60\text{–}90\text{ min}$** ($60\text{ min}$ only with constantly attended waterflow supervision). | Using $120\text{ ft}^2$ under-predicts per-head minimum flow $Q_1 = d \times A_s$ by $7.7\%$ when $A_s = 130\text{ ft}^2$ is installed; defaulting to $60\text{ min}$ without disclosing the supervision requirement can under-size the cistern by $33\%$. |
| **ERR-05** | Lines 811–815 imply Quick-Response reduction or $+30\%$ dry-pipe/sloped-ceiling penalty are mutually exclusive alternatives (`"Applies QR reduction ... or +30% penalty"`). | **NFPA 13 (2022) §19.2.3.2.3.1, §19.2.3.2.2, §19.2.3.2.4, §19.2.3.2.7**: QR reduction is **prohibited** on dry-pipe systems; however, QR reduction **can** coexist with a sloped ceiling ($> 2:12$) on a wet system, and dry-pipe ($+30\%$) **compounds multiplicatively** with sloped ceiling ($+30\% \rightarrow \times 1.69$). | Failing to compound dry + sloped ceiling under-sizes the remote area by $13\%$ ($1.30\times$ vs $1.69\times$). |
| **ERR-06** | Lines 392, 563–572, 595 treat $1\%$ jockey pump sizing, $20\text{ ft/s}$ velocity limit, $\times 1.20$ fitting factor, and $+10\text{ psi}$ valve loss as NFPA code rules. | None of these four values are mandated by NFPA 13 or NFPA 20 (except NFPA 20 (2022) §4.16.3.2's $15\text{ ft/s}$ **suction** limit at $150\%$ flow). They are industry heuristics. | Presenting heuristics as code citations violates engineering audit traceability (**GM-04, GM-10, GM-11**). All heuristics are tagged `source: 'heuristic'` and separated into `/src/data/catalogs/`. |

---

### 0.3 3-Reviewer Parallel Audit Resolution Summary

All objective defects identified by the three parallel audit subagents have been resolved directly in this document:
* **Reviewer 1 (NFPA 13 / Hydraulic Physics & Math)**:
  * Recomputed every node and segment of `GLD-01` (§4.6.2) and `E2E-03` (§4.7) in exact IEEE-754 double precision ($Q_{b,1} = 86.7684\text{ gpm}$, $P_{J_1} = 20.0357\text{ psi}$, $K_{\text{branch}}(4) = 19.3847$, $P_{J_2} = 20.1624\text{ psi}$, $P_{J_3} = 20.6205\text{ psi}$, $Q_{\text{sprinkler}} = 261.8365\text{ gpm}$, $\Delta P_{\text{fm}} = 4.1646\text{ psi}$, $\Delta P_{\text{riser,f}} = 1.1713\text{ psi}$, $P_{\text{demand}} = 55.4414\text{ psi}$, $Q_{\text{pump,demand}} = 511.8365\text{ gpm}$, Fire Pump $= \mathbf{750\text{ GPM @ }70\text{ PSI}}$, Cistern Tank $= \mathbf{175\text{ m}^3}$ / $46,250\text{ US Gal}$).
  * Updated NFPA 20 (2022) citations to `§4.10.1 & Table 4.22(a)` (pump capacities & pipe sizes), `§4.16.3.2` ($15\text{ ft/s}$ suction velocity at $150\%$ flow), and `§4.28 / Annex A.4.28 & A.14.2.6` (jockey pump & controller pressure settings), and NFPA 13 (2022) fitting $C$-multiplier citation to `§28.2.3.2 / Table 28.2.3.2.1`.
  * Corrected derived conversion constants in §4.3 (`GPM_PER_FT2_TO_MM_PER_MIN = 3.785411784 / 0.09290304 = 40.74583333333333` and `K_US_TO_K_METRIC = 3.785411784 / Math.sqrt(0.06894757293168361) = 14.416294257371694`) and mandated algebraic derivation from the exact NIST base constants.
  * Added the closed-form overload pump curve equation for $Q_{\text{rated}} < Q \le 1.50 Q_{\text{rated}}$ with exponent $a = \ln(2.75)/\ln(1.5) \approx 2.4949545$ and explicit main-pipe seeding rules ($V \le 12\text{ ft/s}$ cross main, $V \le 10\text{ ft/s}$ feed main & riser).
* **Reviewer 2 (Canonical Schema & Tier 1 $\to$ 4 Forward Hooks)**:
  * Kept `AFSSResultSchema` strictly in canonical US Customary floats (moving SI conversions and display rounding to `/src/engine/units.ts` at the view/PDF boundary) and ensured `useAFSSStore` holds `ProjectInput` canonically in US Customary units so `SI ↔ Imperial` toggling never mutates `ProjectInput`.
  * Converted string-typed numeric fields (`kFactor`, `insideHoseAllowanceGpm`, `durationMinutesOverride`) to numeric literals (`5.6 | 8.0 | 11.2 | 14.0 | 16.8`, `0 | 50 | 100`, `30 | 60 | 90 | 120`), added `Nfpa20NominalPipeSizeSchema` (`'3-1/2'`, `'5'`, `'12'`), and supplied complete default object literals on all `.default({...})` calls for TypeScript `strict: true` compatibility.
  * Added `standardsEditionHash`, `fittingLengthSource`, `velocityPressurePsi`, `normalPressurePsi`, `pipeSchedule`, `churnNetPressurePsi`, `churnTotalDischargePressurePsi`, `exceeds175PsiStandardRating`, and Tier 2–4 forward hooks (`suction?`, `fluid?`, `valveCurveId?`, `isSizeLocked`, `autoDetectFittings`, `'STANDPIPE_OUTLET'`, `boundaries?`, and optional Tier 2–4 output payload slots).
* **Reviewer 3 (Anti-Cockpit UX, Edge-Case & Verification Gates)**:
  * Formalized the `[data-testid^="l1-control-"]` ($\le 7$ primary control groups) contract, the store's pre-solver `inputReadiness: 'READY' | 'AWAITING_REQUIRED_INPUT'` state (for empty conditional QR ceiling height or municipal test fields), the 3 KPI card states for Municipal Supply (`Pass`, `Fail -> Booster Pump`, `Pump & Tank`), single-source binding for `ceilingHeightFt`, mobile sticky guardrail/verdict summary bar, and top-bar PME metadata popover.
  * Hardened `scripts/check-governance.ts` for local dirty working trees, multi-path `UNLOCK L0` tokens, red-before-green `/tests/golden/` co-modification requirement, and post-`v1.0.0` `BOOTSTRAP-T1` lockout.
  * Added edge-case guardrails for $L_{\text{run}} < L_{\text{cm}}$, $P_R \ge P_S$, CPVC $>3\text{"}$ / Dry / EH combinations, $Q_{\text{hose,in}} > Q_{\text{hose,total}}$ clamping, $>175\text{ psi}$ / $>250\text{ psi}$ churn pressure warnings, and $Q_{\text{pump,demand}} > 5000\text{ gpm}$ single-pump limit.

---

## 1. Anti-Cockpit Progressive-Disclosure Architecture & Engine Decoupling

### 1.1 Architectural Separation Principle

To eliminate "cockpit syndrome" (dumping 30+ knobs and a 15-column table onto the main screen) while avoiding "wizard fatigue" (multi-step modal forms), CTHUGHA enforces a strict **Single-Screen Reactive Split-Workspace** backed by a **100% pure, UI-agnostic TypeScript Physics Engine** (`/src/engine/`).

```mermaid
flowchart LR
  subgraph UI["Frontend Presentation Layer (/src/components/, /src/features/, /src/export/)"]
    direction TB
    TOP["Top Bar: Project/PME Metadata Popover + SI/US Toggle + Export PDF/JSON"]
    IL1["Input Level 1: Primary Drivers (<= 7 Control Groups)"]
    IL2["Input Level 2: Engineering Defaults Drawer (Collapsed)"]
    IL3["Input Level 3: Expert Overrides (Per-Field Reset)"]
    OL1["Output Layer 1: 4 KPI Verdict Cards + Guardrail Banner"]
    OL2["Output Layer 2: N^1.85 Supply/Demand Chart + Assumptions"]
    OL3["Output Layer 3: Node-by-Node Proof Table + PDF Export"]
  end

  subgraph STATE["Reactive Boundary (/src/store/, /src/schema/, /src/engine/units.ts)"]
    UNIT_IN["User Edit in SI/US -> Canonical US Converter (units.ts)"]
    STORE["Zustand Store (useAFSSStore.ts): Canonical US ProjectInput + inputReadiness"]
    ZOD["Zod Boundary Validation (ProjectInputSchema v1)"]
    UNIT_OUT["Canonical US Result -> Display SI/US Formatter & Rounder (units.ts)"]
  end

  subgraph ENGINE["L0-LOCKED Pure Physics Engine (/src/engine/, /src/data/standards/)"]
    direction TB
    STD["NFPA 13 / 20 / 22 / RA 9514 Standards JSON"]
    GEOM["1. Remote Area & Head Geometry (geometry.ts)"]
    NET["2. Tree / Graph Network Synthesizer (network.ts)"]
    HYD["3. Node-to-Node Hazen-Williams / K-Balance (hydraulics.ts)"]
    EQUIP["4. NFPA 20 Pump, Jockey & NFPA 22 Tank Sizer (equipment.ts)"]
    VAL["5. Guardrail & Velocity Validator (validator.ts)"]
    STD --> GEOM --> NET --> HYD --> EQUIP --> VAL
  end

  TOP & IL1 & IL2 & IL3 --> UNIT_IN --> STORE
  STORE --> ZOD --> GEOM
  VAL --> UNIT_OUT --> OL1 & OL2 & OL3
```

#### Hard Decoupling Invariants
1. **Zero UI/DOM/Framework Imports in `/src/engine/`**: `/src/engine/**` may only import from `/src/schema/` and `/src/data/`. Importing `react`, `zustand`, `window`, `localStorage`, or any formatting library inside `/src/engine/` fails `scripts/check-engine-purity.ts` in CI.
2. **Deterministic Pure Execution**: `solve(input: ProjectInput): AFSSResult` is a pure synchronous function with zero side effects, zero `Date.now()`, and zero `Math.random()`. Identical `ProjectInput` payloads yield byte-identical `AFSSResult` JSON across all platforms.
3. **Canonical US Customary Core & Lossless Unit Toggling (GM-03, UNIT-01, UNIT-02)**:
   * Every variable inside `ProjectInput`, `/src/engine/`, and `AFSSResult` is strictly in **canonical US Customary units** (`gpm`, `psi`, `ft`, `in`, `ft²`, `gpm/ft²`, `gal`, `min`, `ft/s`) as raw IEEE-754 double-precision floats.
   * `useAFSSStore` stores `projectInput: ProjectInput` in canonical US Customary units as the single source of truth. Toggling `displayUnitSystem: 'SI' | 'US'` in the store **never mutates `projectInput`**; it only switches the view projection in `/src/engine/units.ts`, guaranteeing that `inputHash` and `AFSSResult` remain bit-for-bit identical across arbitrary unit toggles (`E2E-04`).
4. **Pre-Solver Input Readiness State (`inputReadiness`, ZOD-03)**:
   * When a user enables a conditional mode requiring additional inputs that have no silent defaults (checking `Quick-Response Sprinklers` before entering `Ceiling Height`, or selecting `Municipal Supply` before entering $P_S, P_R, Q_F$), `useAFSSStore` sets `inputReadiness = 'AWAITING_REQUIRED_INPUT'` with `missingFields: string[]`. While in this state, Output Layer 1 renders `'—'` on the 4 KPI cards and a neutral info prompt highlighting the required inline field (`aria-invalid="true"`), rather than firing a red engineering `BLOCK` banner.

---

### 1.2 Progressive-Disclosure Input Hierarchy (Input Levels 1–3)

#### Top Bar — Project & PME Submittal Header (Outside `[data-testid="input-level-1"]`)
* Project Title inline editor (`projectMeta.title`), `"PME / Submittal Info"` popover (`preparedByPme`, `prcLicenseNo`, `rirrOccupancyCode`), global `SI (Metric) | Imperial (US)` segmented toggle, `.afss.json` Import/Export buttons, and `Export PDF Report` button.

#### Input Level 1 — Primary Design Drivers (Always Visible; Hard Cap $\le 7$ Control Groups `[data-testid^="l1-control-"]`, GM-18)

| Group ID | Control Label | Widget Type | Default Value (SI / Imperial) | Conditional Inline Sub-Fields (`[data-testid="l1-conditional-field"]`, Hidden on Cold Load) |
| :-: | :--- | :--- | :--- | :--- |
| **`l1-control-1`** | **Occupancy / Hazard Class** | Combobox Dropdown (includes option `"Open RA 9514 Occupancy Helper..."` to launch helper modal without adding a second button) | `Ordinary Hazard Group 1 (OH1)` | Selecting `Storage / Warehouse > 12 ft (3.66 m)` immediately triggers a `BLOCK` banner (**GM-20**). |
| **`l1-control-2`** | **System Pipe Type** | 2-Way Segmented Radio Group (`role="radiogroup"`) | `Wet Pipe` (`Wet` \| `Dry`) | Selecting `Dry Pipe` auto-unchecks and disables `l1-control-3` (`QR Heads`) with tooltip: `"NFPA 13 §19.2.3.2.3.1 prohibits QR area reduction on dry systems"`. |
| **`l1-control-3`** | **Quick-Response (QR) Sprinklers** | Checkbox | `Unchecked (false)` | **GM-26**: When checked (and system is `Wet` + `LH/OH`), reveals 1 required inline **Ceiling Height** input (`m` / `ft`). Store enters `AWAITING_REQUIRED_INPUT` (`'—'` on KPIs) until entered. |
| **`l1-control-4`** | **Sloped Ceiling ($> 2:12$ pitch / $9.5^\circ$)** | Checkbox | `Unchecked (false)` | Applies $\times 1.30$ area multiplier per NFPA 13 §19.2.3.2.4. |
| **`l1-control-5`** | **Highest Sprinkler Elevation ($h_{\max}$)** | Numeric Input with unit badge | `12.00 m` (`39.37 ft`) above pump centerline | When $\ge 15.0\text{ m}$ ($49.21\text{ ft}$), triggers RA 9514 High-Rise & NFPA 14 Standpipe `WARN` banner (**GM-07**). |
| **`l1-control-6`** | **Riser-to-Remote-Area Main Run ($L_{\text{run}}$)** | Numeric Input with unit badge | `55.00 m` (`180.45 ft`) total feed + cross main length | Must be $> 0$. If $L_{\text{run}} < L_{\text{cm}}$, emits `WARN: MAIN_RUN_SHORTER_THAN_CROSS_MAIN`. |
| **`l1-control-7`** | **Water Supply Mode** | 2-Way Segmented Radio Group (`role="radiogroup"`) | `Size Fire Pump & Cistern` (`Pump & Tank` \| `Municipal Supply`) | **GM-19**: Selecting `Municipal Supply` reveals 3 required inline test inputs: **Static Pressure ($P_S$)**, **Residual Pressure ($P_R$)**, and **Test Flow ($Q_F$)**. |

#### Input Level 2 — Engineering Defaults Drawer (Collapsed Accordion by Default)
Shows an active badge count in the accordion header whenever any L2/L3 parameter deviates from its code/catalog default (e.g., `Advanced Engineering Defaults • 2 Overridden`).

| Parameter | Default (Auto-Populated from L1) | Allowed Range / Options | Code / Heuristic Source Tag |
| :--- | :--- | :--- | :--- |
| **Sprinkler $K$-Factor** | `5.6` ($K_m = 80.7$) | `5.6, 8.0, 11.2, 14.0, 16.8` $\text{gpm/psi}^{0.5}$ | `NFPA 13 Table 7.2.2.1` |
| **Sprinkler Spacing ($S \times L$)** | LH: $15\times 15\text{ ft}$ ($4.57\times 4.57\text{ m}$)<br>OH: $13\times 10\text{ ft}$ ($3.96\times 3.05\text{ m}$)<br>EH: $10\times 10\text{ ft}$ ($3.05\times 3.05\text{ m}$) | $6.0\text{ ft} \le S, L \le S_{\max}(\text{hazard})$ ($> S_{\max}$ or $S\times L > A_{s,\max}$ triggers `BLOCK: SPACING_EXCEEDS_NFPA13_MAX`) | `NFPA 13 Tables 10.2.4.2.1(a)–(c)` (**ERR-04, GM-27**) |
| **Ceiling Height ($h_{\text{ceil}}$)** | Optional unless QR is checked (single-source synced with L1 inline field; read-only mirror in L2 when QR is checked) | $2.4\text{ m} \le h_{\text{ceil}} \le 30.0\text{ m}$ ($> 9.14\text{ m} / 30\text{ ft} \rightarrow \text{BLOCK}$) | `NFPA 13 §19.2.3.2.3.1` (**GM-20, GM-26**) |
| **Building Storeys** | Optional (`undefined`) | $1 \le \text{storeys} \le 150$ ($\ge 4 \rightarrow$ triggers RA 9514 Standpipe `WARN`) | `RA 9514 RIRR §10.2.6.6` (**GM-07**) |
| **Pipe Material & Schedule** | `Black Steel Schedule 40` ($C=120$ wet / $100$ dry) | `Black Steel Sch 40`, `Black Steel Sch 10`, `Galvanized Sch 40`, `CPVC SDR 13.5` (CPVC + Dry or EH $\rightarrow \text{BLOCK}$; CPVC + OH $\rightarrow \text{WARN}$) | `NFPA 13 Table 28.2.4.8.1` + `ASTM Catalog` (**GM-20, GM-21**) |
| **Design Density ($d_{\text{design}}$) Override** | LH: $0.10$, OH1: $0.15$, OH2: $0.20$, EH1: $0.30$, EH2: $0.40\text{ gpm/ft}^2$ | $0.05 \le d \le 0.60\text{ gpm/ft}^2$ | `NFPA 13 Figure 19.2.3.1.1` (Override triggers `WARN`) |
| **Base Design Area ($A_{d0}$) Override** | LH/OH1/OH2: $1500\text{ ft}^2$; EH1/EH2: $2500\text{ ft}^2$ | $900 \le A_{d0} \le 5000\text{ ft}^2$ | `NFPA 13 Figure 19.2.3.1.1` (Override triggers `WARN`) |
| **Total Hose Allowance Override** | LH: $100$, OH: $250$, EH: $500\text{ gpm}$ | $0 \le Q_{\text{hose,total}} \le 1000\text{ gpm}$ | `NFPA 13 Table 19.2.3.1.2` |
| **Inside Hose Allowance ($Q_{\text{hose,in}}$)** | `0 gpm` | `0`, `50`, or `100 gpm` (auto-clamped to $\le Q_{\text{hose,total}}$ with `WARN` if clamped) | `NFPA 13 §19.2.3.1.5.1` (**GM-08**) |
| **Pump Feeds Outside Hose / Yard Hydrants** | `ON (true)` | Boolean toggle | `PH Practice Heuristic` (**GM-08**) |
| **Water Supply Duration** | Upper bound: LH `30`, OH `90`, EH `120 min` | `30`, `60`, `90`, `120 min` (stepping down to OH `60` or EH `90` triggers supervision `WARN`) | `NFPA 13 Table 19.2.3.1.2 (§19.2.3.1.2.1)` + `RA 9514` (**GM-06**) |
| **Safety Margin ($P_{\text{margin}}$)** | $\max(10\text{ psi}, 10\%\text{ of }P_{\text{demand}})$ | $0 \le P_{\text{margin}} \le 50\text{ psi}$ | `Design Heuristic` (**GM-09**) |
| **Fitting Equivalent-Length Multiplier** | `×1.20` ($+20\%$ straight pipe length) | $1.00 \le f_{\text{fit}} \le 1.50$ | `Heuristic (GM-04)` |
| **Riser & Valve Assembly Loss Allowance** | `+10.0 psi` ($0.69\text{ bar}$) | $0.0 \le P_{\text{valve}} \le 30.0\text{ psi}$ | `Heuristic (GM-04)` |
| **Minimum Static Suction Pressure ($P_{\text{suction,min}}$)** | `0.0 psi` (flooded ground cistern) | $-5.0 \le P_{\text{suction,min}} \le 100.0\text{ psi}$ | `Heuristic (GM-09, GM-27)` |
| **Allowable System Leakage Rate ($Q_{\text{leak}}$)** | `10.0 gal / 10 min` ($\rightarrow 1.0\text{ gpm}$ jockey) | $0.0 \le Q_{\text{leak}} \le 100.0\text{ gal / 10 min}$ | `NFPA 20 §4.28 / Annex A.4.28` (**GM-10**) |
| **Unsprinklered Combustible Concealed Space** | `Unchecked (false)` | Boolean checkbox (checking triggers $3000\text{ ft}^2$ `BLOCK` in Tier 1) | `NFPA 13 §19.2.3.1.5.2` (**GM-26, GM-27**) |

#### Input Level 3 — Expert Overrides (Nested Inside Level 2 with Per-Field `"Reset to Auto"` Button)
* **4 Pipe-Group Nominal Size Overrides (GM-12)**:
  * Branch Line Uniform Override (`Auto: NFPA 13 Pipe Schedule / Velocity <= 20 ft/s` or fixed nominal size `1"`, `1-1/4"`, `1-1/2"`, `2"`, `2-1/2"`).
  * Cross Main Nominal Size Override (`Auto: V <= 12 ft/s` or fixed nominal size `1-1/2"`..`8"`, capped at `3"` when material is CPVC).
  * Feed Main Nominal Size Override (`Auto: V <= 10 ft/s` or fixed nominal size `2"`..`10"`, capped at `3"` when material is CPVC).
  * System Riser Nominal Size Override (`Auto: V <= 10 ft/s` or fixed nominal size `2"`..`10"`, capped at `3"` when material is CPVC).
* **Custom Hazen-Williams $C$-Factor Override**: `Auto (from Material & Wet/Dry)` or custom integer $60 \le C \le 160$ (triggers `WARN`).
* **Nitrogen-Supervised Dry Pipe ($98\%\text{ N}_2$ Generator)**: Checkbox (only when `Dry Pipe` + `Steel`); sets $C = 120$ instead of $100$ per **NFPA 13 (2022) Table 28.2.4.8.1**.
* **Advisory Velocity Thresholds**: Caution default `20.0 ft/s` ($6.10\text{ m/s}$), Critical default `32.0 ft/s` ($9.75\text{ m/s}$); enforces `velocityCautionFtPerSec < velocityCriticalFtPerSec`.
* **Standards Edition Pin**: Locked to `NFPA 13-2022 / NFPA 20-2022 / NFPA 22-2023 / RA 9514-2019` in Tier 1; selector hook ready for 2025 editions (**GM-02**).

---

### 1.3 Layered Output Hierarchy (Output Layers 1–3 & Mobile Sticky Bar)

#### Mobile Responsive Parity (`WebKit iPhone 13` Two-Tab Layout)
* On viewports $< 900\text{ px}$, `SplitWorkspace.tsx` renders two bottom navigation tabs (`Inputs` | `Verdict`) plus a **persistent sticky Verdict & Guardrail Summary Bar** docked directly above the bottom tab bar so any `BLOCK` or `WARN` flag or KPI change triggered while editing on the `Inputs` tab is immediately visible without switching tabs (`E2E-05`, `E2E-09`).

#### Output Layer 1 — Executive Verdict Cards & Guardrail Banner (Top Right Pane)
* **Guardrail Banner Slot**:
  * Hidden when `status === 'OK'` and `inputReadiness === 'READY'`.
  * **Neutral Info Banner (`AWAITING_REQUIRED_INPUT`)**: Shown when conditional required inputs (QR Ceiling Height or Municipal Test numbers) are blank; displays `'—'` on KPI cards.
  * **Amber `WARN` Banner (`[data-testid="guardrail-banner-warn"]`)**: Lists all active warnings while keeping KPI cards visible.
  * **Red `BLOCK` Banner (`[data-testid="guardrail-banner-block"]`)**: Replaces numerical KPI values with `'—'` and displays the exact engineering boundary violated + remediation.
* **4 Standardized KPI Verdict Cards** (simultaneous Primary Display Unit + Secondary Sub-Label in the alternate unit system) across the **3 Water Supply States**:
  * **State A — Pump & Tank Mode (`supply.mode === 'PUMP_AND_TANK'`)**:
    1. **Card 1 (Fire Pump Verdict)**: e.g., **`750 GPM @ 70 PSI`** (`2,839 L/min @ 4.83 bar`) + sub-label showing raw hydraulic demand (`511.8 GPM @ 55.4 PSI`) and `NFPA 20 §4.10.1 & Table 4.22(a)` citation.
    2. **Card 2 (Jockey Pump Verdict)**: e.g., **`1.0 GPM @ 84 PSI Stop / 74 PSI Start`** (`3.8 L/min @ 5.79 / 5.10 bar`) + Main Fire Pump cut-in (`69 PSI`) + advisory $1\%$ rule comparison note (`7.5 GPM`, **GM-10**).
    3. **Card 3 (Water Storage Cistern — Effective Volume)**: e.g., **`175 m³`** (`46,250 US Gal`) + sub-label: `90-min duration @ 511.8 GPM total water demand (NFPA 13 Table 19.2.3.1.2 & NFPA 22)` (**GM-06, GM-08, GM-27**).
    4. **Card 4 (Main Riser & Feed Nominal Size)**: e.g., **`100 mm (4 in.) Sch 40`** + actual velocity in vertical riser (`2.09 m/s / 6.87 ft/s — OK ≤ 6.10 m/s`).
  * **State B — Municipal Supply Pass Mode (`supply.mode === 'MUNICIPAL'` and `passesWithMargin === true`)**:
    1. **Card 1**: **`MUNICIPAL SUPPLY ADEQUATE`** + available pressure $P_{\text{avail}}$ vs. required $P_{\text{demand}}$ (`+ΔP cushion` above safety margin).
    2. **Card 2**: **`NO FIRE / JOCKEY PUMP REQUIRED`** + sub-label showing static municipal pressure $P_S$ vs. $175\text{ psi}$ component pressure limit.
    3. **Card 3**: **`NO PRIVATE CISTERN REQUIRED (DIRECT CITY SUPPLY)`** + advisory sub-label showing equivalent NFPA 13 demand volume ($V_{\text{eff}}$ in $\text{m}^3$ / $\text{Gal}$) in case BFP/AHJ requires on-site reserve storage.
    4. **Card 4**: Same as State A (**Main Riser & Feed Nominal Size**).
  * **State C — Municipal Supply Fail $\to$ Booster Pump Mode (`supply.mode === 'MUNICIPAL'` and `passesWithMargin === false`)**:
    1. **Card 1**: **`MUNICIPAL INSUFFICIENT — BOOSTER PUMP: <Q_rated> GPM @ <P_rated> PSI NET`** + sub-label showing municipal pressure deficit and positive suction pressure $P_{\text{suction}} = \max(0, P_{\text{avail}})$ (plus automatic `WARN: MUN_BOOSTER_FALLBACK`).
    2. **Card 2**: **Jockey Pump Verdict** (including $P_{\text{suction}} = P_S$ static city pressure in $P_{\text{jockey,stop}} = P_{\text{churn,net}} + P_S$, flagging `WARN: PRESSURE_EXCEEDS_175_PSI` if $>175\text{ psi}$).
    3. **Card 3**: **Break Tank / Cistern Volume ($V_{\text{eff}}$)** required if city main residual drops below $20\text{ psi}$ (`NFPA 20 §4.16.3.4`).
    4. **Card 4**: Same as State A (**Main Riser & Feed Nominal Size**).

#### Output Layer 2 — Hydraulic Verdict, $N^{1.85}$ Supply/Demand Graph & Assumptions Ledger (Middle Right Pane)
* **Interactive $N^{1.85}$ Hydraulic Supply vs. Demand Chart**:
  * Horizontal axis: Flow $Q$ scaled via $Q^{1.85}$ (`d3.scalePow().exponent(1.85)`), labeled at readable engineering ticks.
  * Vertical axis: Pressure $P$ (`bar` or `psi`).
  * Plotted series:
    1. **System Demand Curve**: $P_{\text{sys}}(Q) = P_{\text{elev}} + P_{\text{valve}} + K_{\text{sys,eq}} \cdot Q^{1.85}$ passing through the sprinkler demand point $(Q_{\text{sprinkler}}, P_{\text{demand}})$ and shifted horizontally by $+Q_{\text{hose,in}} + Q_{\text{hose,out}}$ to the total demand point.
    2. **NFPA 20 Fire Pump Curve** (or **Municipal Water Supply Curve**): Straight line on $Q^{1.85}$ coordinates for municipal supply, or continuous NFPA 20 envelope ($0\%$ churn $= 1.20 P_{\text{rated}}$, $100\%$ rated $(Q_{\text{rated}}, P_{\text{rated}})$, $150\%$ overload $(1.50 Q_{\text{rated}}, 0.65 P_{\text{rated}})$).
    3. **Safety Margin Cushion Bracket**: Vertical shaded delta between available supply pressure at $Q_{\text{pump,demand}}$ and required $P_{\text{demand}}$.
* **Controlling Remote Area Summary Strip**:
  * Base area $A_{d0}$, active modifiers ($\text{Dry }\times 1.30$, $\text{Slope }\times 1.30$, $\text{QR }-y\%$), final design area $A_d$, per-head coverage $A_s = S \times L$, total operating sprinklers $N = \lceil A_d / A_s \rceil$, sprinklers per branch line $N_b = \lceil 1.2\sqrt{A_d} / S \rceil$, operating branch lines $n_{\text{br}} = \lceil N / N_b \rceil$, and most remote sprinkler operating state $(q_1, P_1, K)$.
* **Explicit Assumptions, Heuristics & Overrides Disclosure Strip (`[data-testid="assumptions-strip"]`, GM-04, GM-23)**:
  * Always lists active non-code heuristics (`×1.20 fitting equivalent length multiplier`, `+10.0 psi riser/valve loss allowance`, `Safety margin: max(10 psi, 10%)`, `End-fed tree topology`) alongside any user L2/L3 overrides, each tagged with `[HEURISTIC]` or `[USER OVERRIDE]`.

#### Output Layer 3 — Engineering Proof Tabs & PDF Submittal Exporter (Bottom Expandable Tabs)
1. **Tab 1 — NFPA 13 Node-by-Node Hydraulic Table**:
   * Columns: `Step / Segment ID`, `Upstream Node -> Downstream Node`, `Elev z1 -> z2 (m/ft)`, `Head/Branch K-Factor`, `Flow Added q (L/min / gpm)`, `Cumulative Flow Q (L/min / gpm)`, `Nominal Size & Actual ID (mm / in)`, `Hazen-Williams C`, `Straight Pipe Length L (m / ft)`, `Fitting Equiv. Length Le (m / ft + Source Tag)`, `Total Length Lt = L + Le`, `Friction Loss per Unit Length p (bar/m / psi/ft)`, `Segment Friction Loss Pf`, `Elevation Head Pe`, `Velocity V (m/s / ft/s + Flag)`, `Required Node Total Pressure Pt (bar / psi)`.
2. **Tab 2 — Pipe Sizing Schedule & Velocity Audit**:
   * Summarizes every branch-line segment, cross-main segment, feed main, riser, and NFPA 20 Table 4.22(a) pump suction/discharge size (actual vs. recommended) against velocity limits ($20\text{ ft/s}$ caution, $32\text{ ft/s}$ critical, $15\text{ ft/s}$ suction at $150\%$ rated flow per NFPA 20 §4.16.3.2).
3. **Tab 3 — Authoritative Code Citations & Audit Trail**:
   * Renders the exact clause, table, and equation numbers from NFPA 13 (2022), NFPA 20 (2022), NFPA 22 (2023), and RA 9514 RIRR (2019) invoked by the current calculation, plus `engineVersion`, `standardsEditionHash`, and `inputHash`.
4. **Action — Client-Side PDF Calculation Report (`@react-pdf/renderer`)**:
   * Generates a multi-page engineering calculation sheet containing: Header block with `"PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"` banner, Project metadata, PME signature block (`Prepared by / PRC License No. / PTR No. / Date`), Executive Verdict table, $N^{1.85}$ Supply vs. Demand vector chart, Assumptions & Heuristics ledger, complete Node-by-Node Hydraulic Table, Pipe Schedule, Code Citations, and conditional diagonal `"WARNING: OVERRIDES / HEURISTICS ACTIVE"` watermark whenever any `WARN` flag is present (**GM-20, GM-23, GM-24**).

---

## 2. Production Tiers 1–4 Roadmap & Forward Hooks

Per **GM-01**, CTHUGHA is engineered across four sequential production tiers. The **Barebones MVP** described in Turn 2 of the source transcript (which omits fitting losses, valve losses, and QR/slope adjustments, yielding $-15\%\text{ to }-35\%$ unconservative pressure error) is **permanently banned from shipment**.

| Capability / Module | Tier 1: Smart MVP (Shipped First) | Tier 2: Exact-Network & Standpipe Engine | Tier 3: 2.5D Interactive Layout Canvas | Tier 4: Gridded Solver & Permit Suite |
| :--- | :--- | :--- | :--- | :--- |
| **Input Paradigm** | Single-screen progressive disclosure form (Levels 1–3) | Form + tabular segment/fitting editor + standpipe config | 2D top-view vector drawing canvas with per-node $z$ elevation (`{x, y, z}`) | 2.5D canvas with loop/grid closure + cloud project workspace |
| **Network Topology** | Idealized conservative end-fed branch & cross-main tree (`network.kind = 'idealized-tree'`) | Arbitrary user-defined tree DAG (`network.kind = 'graph'`, `layout = 'tree'`) | Canvas-extracted tree DAG with automatic 3D segment length $\sqrt{\Delta x^2 + \Delta y^2 + \Delta z^2}$ | Looped & gridded pipe networks (`layout = 'gridded'`) + storage racks |
| **Hydraulic Solver** | Node-to-node Hazen-Williams + branch $K$-factor balancing ($K_b = Q_b / \sqrt{P_j}$) | Exact Hazen-Williams OR **Darcy-Weisbach** (for $>40\text{ gal}$ antifreeze) + optional Velocity Pressure $P_v$ ($P_n = P_t - P_v$) | Graph traversal from automatically identified most hydraulically remote head(s) | **Hardy Cross / Newton-Raphson Nodal Matrix Solver** ($\sum h_f = 0, \sum Q = 0$) + ESFR/CMSA storage |
| **Fittings & Valves** | Heuristic $\times 1.20$ pipe length multiplier + $+10\text{ psi}$ riser/valve allowance (disclosed & overridable) | Exact per-segment fitting counts using **NFPA 13 Table 28.2.3.1.1** ($C$ & $d^{4.87}$ adjusted) + manufacturer backflow/alarm valve $\Delta P(Q)$ curves | **Automatic Node-Angle & Diameter-Change Detector** (auto-tags $90^\circ/45^\circ$ elbows, tees, and concentric/eccentric reducers on canvas) | Full manufacturer submittal valve/fitting K-factor & $C_v$ library |
| **Pipe Sizing** | Seeded from NFPA 13 Ch. 27 Pipe Schedule (LH/OH branches), $V \le 12\text{ ft/s}$ (cross main), $V \le 10\text{ ft/s}$ (feed/riser); advisory velocity flags at $20/32\text{ ft/s}$ | Iterative per-segment auto-sizer (`isSizeLocked = false`) targeting $V \le 20\text{ ft/s}$ and optimal friction gradient | Live on-canvas nominal diameter labels (`2"`, `1-1/2"`) + automatic reducer callout badges (`2" → 1-1/2"`) | Cost-optimized loop/grid diameter optimizer + hanger/seismic load export |
| **Standpipe & Hose** | NFPA 13 inside/outside hose split + RA 9514 $\ge 15\text{ m}$ / $\ge 4$ storeys standpipe exclusion warning (**GM-07, GM-08**) | **NFPA 14 / RA 9514 §10.2.6.6 Combined System**: $500\text{ gpm}$ first standpipe + $250\text{ gpm}$ additional @ $100\text{ psi}$ ($6.9\text{ bar}$) top outlet | Visual riser & landing valve (`STANDPIPE_OUTLET`) placement on 2.5D canvas | Multi-zone high-rise pressure-reducing valve (PRV) & series/parallel pump staging |
| **Water Supply & Pumps** | Single NFPA 20 pump + jockey + effective tank volume OR single municipal flow test check + booster fallback (**GM-09, GM-10, GM-19**) | Multi-test municipal supply + **NPSHa vs. NPSHr** cavitation check + **NFPA 22** tank $L\times W\times H$ & freeboard | On-canvas pump room & cistern footprint node | Parallel fire pumps ($>5000\text{ gpm}$), diesel/electric driver sizing, pressure relief & churn thermal checks |
| **Code Spatial & Head Rules** | Hazard/QR/slope/dry area math + hard `BLOCK` on storage $>12\text{ ft}$ or ceiling $>30\text{ ft}$ | Extended coverage (EC) & residential sprinkler curves | **Real-Time Spatial Red-Flag Engine** ($6\text{ ft} \le S \le S_{\max}$, wall distance $4\text{ in} \le d_w \le S/2$) + **Sprinkler Recommender Matrix** | Full permit-ready BFP / NFPA 13 hydraulic calculation submittal package + automated BOQ / material take-off |

### 2.1 Forward Hooks Built Into Tier 1 (`schemaVersion: 1`, HOOK-01..HOOK-05)
To guarantee that Tier 1 projects upgrade cleanly into Tiers 2–4 without rewriting `/src/engine/` or invalidating saved JSON files (**GM-25**):
1. **Discriminated Network Union (`NetworkSpecSchema`)**: Tier 1 consumes `network: { kind: 'idealized-tree', ... }`, while reserving `network: { kind: 'graph', nodes: GraphNode[], edges: GraphEdge[], boundaries?: RoomPolygon[] }` where every `GraphNode` carries `{ id, kind: 'SPRINKLER' | 'JUNCTION' | 'RISER_TOP' | 'RISER_BASE' | 'SUPPLY' | 'STANDPIPE_OUTLET' | 'HYDRANT', xFt, yFt, zFt, kFactor?, fixedFlowGpm?, minOperatingPressurePsi?, wallClearanceFt? }` and every `GraphEdge` carries `{ id, group, fromNodeId, toNodeId, lengthFt, nominalIn, materialId, isSizeLocked, autoDetectFittings, fittings: FittingCount[], valveCurveId? }`.
2. **Idealized-Tree Materializer (`/src/engine/network.ts`, HOOK-05)**: In Tier 1, `network.ts` materializes all $N$ active heads across all $n_{\text{br}}$ branch lines into the canonical `GraphNode[]` and `GraphEdge[]` structure (ensuring compatibility with Tier 3/4 canvas & BOQ modules), while `hydraulics.ts` solves the controlling hydraulic spine (remote branch $b=1$ head-by-head walk $H_{1,1} \to J_1$, cross-main junction balance $J_1 \to J_{n_{\text{br}}}$ using $K_{\text{branch}}(m_b)$, feed main $J_{n_{\text{br}}} \to R_{\text{top}}$, and riser $R_{\text{top}} \to R_{\text{base}}$) and emits those controlling steps into `hydraulicSteps`.
3. **Solver Strategy Hook (`layout: 'tree' | 'gridded'`, `frictionModel: 'hazen-williams' | 'darcy-weisbach'`, `includeVelocityPressure: boolean`)**: Reserved in `ProjectInputSchema` with Tier 1 defaults (`'tree'`, `'hazen-williams'`, `false`). Passing `'gridded'` or `'darcy-weisbach'` in Tier 1 triggers a deterministic `BLOCK` result pointing to Tier 2/4.
4. **Optional Tier 2–4 Input & Output Sub-Schemas (`standpipe?`, `suction?`, `fluid?`, `additionalFlowTests?`)**: Present as optional fields on `ProjectInputSchema` and `AFSSResultSchema.payload` so Tier 2–4 modules plug into `equipment.ts` and `hydraulics.ts` additively without breaking `schemaVersion: 1`.

---

## 3. 4-Axis Edit-Access Governance (`L0` .. `L3`)

Per **GM-14, GM-15, GM-16, GM-28**, every path in the repository is classified into one of four governance levels and policed across four orthogonal axes.

### 3.1 The 4-Axis Governance Matrix

| Governance Level | Axis 1: Path Scope (Exhaustive Glob Map) | Axis 2: Edit Authority | Axis 3: Pre-Edit Ritual | Axis 4: Mandatory Verification Gate |
| :--- | :--- | :--- | :--- | :--- |
| **`L0-LOCKED`**<br>*(Physics & Standards Core)* | • `/src/engine/**`<br>• `/src/data/standards/**`<br>• `/tests/golden/**` (**GM-16**) | **Locked against autonomous agent edits.** May only be created or modified during an active user-authorized unlock window (**GM-15**). | Requires an explicit user prompt token:<br>`UNLOCK L0 <path1,path2,...\|BOOTSTRAP-Tn> GM-xx`<br>+ new Decision Ledger entry in `MASTER_PLAN.md`<br>+ golden test authored **first (red)** before code change. | 1. `pnpm typecheck`<br>2. `pnpm test:golden` ($100\%$ green across Tier A/B/C tolerances)<br>3. `pnpm test:property` ($10,000$ fast-check runs)<br>4. `pnpm check:engine-purity` (zero non-engine imports)<br>5. `pnpm check:governance` |
| **`L1-GRILL-ME`**<br>*(Contracts, Catalogs, Governance & E2E Gates)* | • `/src/schema/**`<br>• `/src/data/catalogs/**`<br>• `/scripts/**`<br>• `/e2e/**` (**GM-16**)<br>• `MASTER_PLAN.md` (**GM-28**)<br>• `.agents/rules/**`, `.github/workflows/**`, `CODEOWNERS` (**GM-28**) | Agent may edit **only after** completing a `/grill-me` clarification turn with the user. | Run `/grill-me` via `ask_question`, record the locked decision as `GM-xx` in `MASTER_PLAN.md` §0.1, and reference `GM-xx` in the commit message / PR summary. | 1. `pnpm typecheck`<br>2. `pnpm test:unit` (including Zod schema & migration round-trips)<br>3. `pnpm test:golden`<br>4. `pnpm test:e2e` (all 10 Playwright gates)<br>5. `pnpm check:governance` |
| **`L2-GUARDED`**<br>*(State, Features, Export, Unit Tests & Root Configs)* | • `/src/store/**`<br>• `/src/features/**`<br>• `/src/export/**`<br>• `/tests/unit/**`, `/tests/property/**` (**GM-16**)<br>• `package.json`, `pnpm-lock.yaml`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `biome.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/vite-env.d.ts` (**GM-28**)<br>• *Default fallback for any unmapped path* | Autonomous agent edits permitted within task scope. | Verify change does not mutate `L0` or `L1` contracts; include concise diff summary in response. | 1. `pnpm lint` (Biome)<br>2. `pnpm typecheck`<br>3. `pnpm test:unit`<br>4. `pnpm test:golden`<br>5. `pnpm test:e2e` |
| **`L3-OPEN`**<br>*(Presentational UI Primitives, Styles & Static Docs)* | • `/src/components/ui/**`<br>• `/src/styles/**`<br>• `/public/**`, `/docs/**` (**GM-28**) | Unrestricted autonomous agent & developer edits. | None (must remain stateless/presentational and respect anti-cockpit $\le 7$ L1 control group cap). | 1. `pnpm lint`<br>2. `pnpm typecheck`<br>3. `pnpm test:e2e:smoke` (Gate #1 control count + Gate #9 `axe-core` a11y) |

### 3.2 L0 Bootstrap Lifecycle (`BOOTSTRAP-T1`, GM-15)
```mermaid
stateDiagram-v2
  [*] --> L0_EMPTY: Repo initialized (No application code)
  L0_EMPTY --> L0_BOOTSTRAP_OPEN: User issues "UNLOCK L0 BOOTSTRAP-T1 GM-15"
  L0_BOOTSTRAP_OPEN --> GOLDEN_RED: Author /tests/golden/*.spec.ts & /src/data/standards/*.json
  GOLDEN_RED --> ENGINE_GREEN: Implement /src/engine/*.ts until 100% golden & property tests pass
  ENGINE_GREEN --> L0_LOCKED_V1: Clear unlock-token.json & tag release v1.0.0 (Lock re-engages)
  L0_LOCKED_V1 --> L0_PATCH_OPEN: User issues "UNLOCK L0 <path1,path2> GM-xx" for specific bug/tier hook
  L0_PATCH_OPEN --> L0_LOCKED_V1: Golden test added + all gates green + token cleared
```

### 3.3 Automated Governance Enforcement (`scripts/check-governance.ts`)
1. **Git Diff & Working-Tree Classification**:
   * In CI mode, parses `git diff --name-only BASE..HEAD`.
   * In local pre-commit/gate mode, unions `git diff --name-only HEAD` (staged + unstaged) and untracked files (`git ls-files --others --exclude-standard`) so uncommitted local edits cannot bypass verification.
   * Maps every changed file against the §3.1 glob table (ignoring transient `.agents/unlock-token.json` from `L1-GRILL-ME` triggering so token cleanup never deadlocks).
2. **Commit / PR Token & Red-First Verification**:
   * If any `L0-LOCKED` path is modified:
     * The commit message or `.agents/unlock-token.json` must contain a valid `UNLOCK L0 (<path-csv>|BOOTSTRAP-T[1-4]) GM-\d+` token covering every modified `L0` path, and `MASTER_PLAN.md` must contain the matching `GM-\d+` row.
     * **Post-Release Bootstrap Lockout**: If the token is `BOOTSTRAP-T<n>`, `check-governance.ts` verifies via `git tag -l "v<n>.0.0"` that tag `v<n>.0.0` does **not** exist yet. Once `v1.0.0` is tagged, `BOOTSTRAP-T1` is permanently rejected.
     * **Golden Co-Modification Rule**: During `L0_PATCH_OPEN` (post-`v1.0.0`), any diff modifying `/src/engine/**` or `/src/data/standards/**` must also include a corresponding test update in `/tests/golden/**`.
   * If any `L1-GRILL-ME` path is modified, the commit message (or `.agents/unlock-token.json` in local mode) must reference `GM-\d+` and `MASTER_PLAN.md` must include that `GM-\d+` entry.
3. **Engine Purity AST/Import Check (`scripts/check-engine-purity.ts`)**: Scans all `/src/engine/**/*.ts` files and fails if any import specifier resolves outside `/src/engine/`, `/src/schema/`, or `/src/data/`.

---

## 4. Authoritative Standards, Mathematical Physics Engine, Units, Zod Contracts & Verification Gates

### 4.1 Pinned Standards & Clause-Level Citations (GM-02, GM-22)

Every value in `/src/data/standards/` and every formula in `/src/engine/` is traceable to the exact pinned clause below:

| Standard & Edition | Clause / Table / Figure | Engineering Rule / Data Extracted | Governance Path |
| :--- | :--- | :--- | :--- |
| **NFPA 13 (2022)** | **Figure 19.2.3.1.1** *(historically Fig. 19.3.3.1.1)* | Control Mode Density/Area (CMDA) curves: minimum design density $d_{\text{design}}$ ($\text{gpm/ft}^2$) and base design area $A_{d0}$ ($\text{ft}^2$) for LH ($0.10 / 1500$), OH1 ($0.15 / 1500$), OH2 ($0.20 / 1500$), EH1 ($0.30 / 2500$), EH2 ($0.40 / 2500$). | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 13 (2022)** | **Table 19.2.3.1.2 & §19.2.3.1.2.1** *(historically Table 19.3.3.1.2)* | Total hose stream allowance (LH: $100\text{ gpm}$, OH: $250\text{ gpm}$, EH: $500\text{ gpm}$) and water supply duration (LH: $30\text{ min}$, OH: $60\text{–}90\text{ min}$, EH: $90\text{–}120\text{ min}$; lower duration permitted only with constantly attended waterflow supervision). | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 13 (2022)** | **§19.2.3.1.5.1** | Inside hose connection allowance ($0, 50,\text{ or }100\text{ gpm}$) subtracted from total hose allowance and added at the system riser connection. | `/src/engine/equipment.ts` (`L0`) |
| **NFPA 13 (2022)** | **§19.2.3.1.5.2** | Unsprinklered combustible concealed spaces: requires minimum $3000\text{ ft}^2$ design area (`BLOCK` in Tier 1 per **GM-26**). | `/src/engine/validator.ts` (`L0`) |
| **NFPA 13 (2022)** | **§19.2.3.2.2** | Dry-pipe and double-interlock preaction system design area increase: $+30\%$ ($\times 1.30$). | `/src/engine/geometry.ts` (`L0`) |
| **NFPA 13 (2022)** | **§19.2.3.2.3.1 & Fig. 19.2.3.2.3.1** | Quick-Response (QR) sprinkler design area reduction on wet-pipe LH/OH systems with ceiling height $h \le 20\text{ ft}$: $y\% = 55 - 1.5h_{\text{ft}}$ for $10 \le h_{\text{ft}} \le 20$, capped at $40\%$ for $h_{\text{ft}} \le 10$ (**ERR-01**). | `/src/engine/geometry.ts` (`L0`) |
| **NFPA 13 (2022)** | **§19.2.3.2.4** | Sloped ceiling ($> 2\text{ in }12$ pitch) design area increase: $+30\%$ ($\times 1.30$). | `/src/engine/geometry.ts` (`L0`) |
| **NFPA 13 (2022)** | **§19.2.3.2.7** | Compounding multiple design area adjustments against the initial base area $A_{d0}$ (**GM-26, ERR-05**). | `/src/engine/geometry.ts` (`L0`) |
| **NFPA 13 (2022)** | **Tables 10.2.4.2.1(a)–(c) & §10.2.5.2–10.2.5.4.1** | Maximum protection area $A_{s,\max}$ and maximum spacing $S_{\max}$ for standard spray upright/pendent sprinklers: LH $225\text{ ft}^2$ ($15\text{ ft}$), OH $130\text{ ft}^2$ ($15\text{ ft}$), EH $100\text{ ft}^2$ ($12\text{ ft}$, or $130\text{ ft}^2$ if density $< 0.25\text{ gpm/ft}^2$). Minimum head spacing $6.0\text{ ft}$ (§10.2.5.4.1); wall distance $4\text{ in}$ to $S/2$ (§10.2.5.2–10.2.5.3). | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 13 (2022)** | **Table 7.2.2.1 & §7.2.3 / §7.3.2** | Nominal sprinkler discharge coefficients ($K$-factors): $5.6, 8.0, 11.2, 14.0, 16.8\text{ gpm/psi}^{0.5}$; standard $175\text{ psi}$ ($12.1\text{ bar}$) vs. $250\text{ psi}$ component pressure ratings; CPVC wet-pipe listing restrictions. | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 13 (2022)** | **§28.2.2.1.1 & §28.2.2.1.3** | Hazen-Williams friction loss formula ($p = 4.52 Q^{1.85} / (C^{1.85} d^{4.87})$) and Darcy-Weisbach requirement for antifreeze systems $> 40\text{ gal}$ ($150\text{ L}$). | `/src/engine/hydraulics.ts` (`L0`) |
| **NFPA 13 (2022)** | **Table 28.2.3.1.1, Annex A.28.2.3.1.1 & §28.2.3.2 / Table 28.2.3.2.1** | Equivalent Schedule 40 steel pipe lengths ($L_e$) for fittings and valves at $C=120$, plus $(C/120)^{1.85}$ multiplier (Table 28.2.3.2.1) and $(d_{\text{actual}}/d_{\text{Sch40}})^{4.87}$ internal diameter correction factor (Tier 2 hook; pre-populated in standards JSON). | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 13 (2022)** | **§28.2.4.2.1** | Rectangular remote design area length parallel to branch lines $\ge 1.2\sqrt{A_d}$, yielding $N_b = \lceil 1.2\sqrt{A_d} / S \rceil$ (**ERR-02**). | `/src/engine/geometry.ts` (`L0`) |
| **NFPA 13 (2022)** | **Table 28.2.4.8.1** | Hazen-Williams $C$ values: Black/Galvanized steel wet $= 120$, dry/preaction $= 100$ (or $120$ with listed $98\%\text{ N}_2$ generator), CPVC/Copper $= 150$, Cement-lined ductile iron $= 140$. | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 13 (2022)** | **§28.2.4.9.1** | Minimum operating pressure at any sprinkler head: $P_{\min} = 7.0\text{ psi}$ ($0.48\text{ bar}$). | `/src/engine/hydraulics.ts` (`L0`) |
| **NFPA 13 (2022)** | **Chapter 27 (Tables 27.2.2.1.1 & 27.2.3.1.1)** | Pipe Schedule head-count tables used to seed Tier 1 branch-line nominal diameters for Light Hazard (`1"`: 2 heads, `1-1/4"`: 3, `1-1/2"`: 5, `2"`: 10) and Ordinary Hazard (`1"`: 2, `1-1/4"`: 3, `1-1/2"`: 5, `2"`: 10, `2-1/2"`: 20, `3"`: 40, `4"`: 100) (**GM-12**). | `/src/data/standards/nfpa13-2022.json` (`L0`) |
| **NFPA 20 (2022)** | **§4.10.1, Table 4.22(a), §4.16.3.2 & §4.16.3.4** | Standard centrifugal fire pump rated capacities ($25\text{–}5000\text{ gpm}$), minimum suction/discharge pipe sizes (Table 4.22(a)), maximum suction velocity $15\text{ ft/s}$ ($4.57\text{ m/s}$) at $150\%$ rated capacity (§4.16.3.2), and $20\text{ psi}$ minimum public main residual pressure (§4.16.3.4) (**ERR-03, GM-11, GM-19**). | `/src/data/standards/nfpa20-2022.json` (`L0`) |
| **NFPA 20 (2022)** | **§6.2.1, §4.28, Annex A.4.28 & Annex A.14.2.6** | Pump performance curve limits: max churn pressure $\le 140\%$ of rated net pressure; pressure at $150\%$ rated flow $\ge 65\%$ of rated net pressure. Jockey pump make-up sizing (§4.28 / A.4.28) and controller pressure-switch sequence (A.14.2.6) (**GM-09, GM-10**). | `/src/engine/equipment.ts` (`L0`) |
| **NFPA 22 (2023)** | **Chapter 4 (§4.1.1)** | Private fire protection water tank effective storage capacity above suction outlet elevation ($V_{\text{eff}} = Q_{\text{total}} \times t_{\text{duration}}$); Tier 2 hooks for freeboard and vortex plate clearance. | `/src/engine/equipment.ts` (`L0`) |
| **RA 9514 RIRR (2019)** | **Rule 3, Rule 10 Division 6 (§10.2.6.6 Standpipes, §10.2.6.7 Automatic Sprinklers) & Division 20** | Philippine occupancy classification mapping, high-rise threshold ($\ge 15.0\text{ m}$ topmost floor to ground level), wet/combination standpipe triggers, and $\max(\text{NFPA}, \text{RIRR})$ water supply reserve rule. Entries carry `verified: false` until verified against user's hardcopy (**GM-22**). | `/src/data/standards/ra9514-rirr-2019.json` (`L0`) |

---

### 4.2 Mathematical Physics Engine Specification (`/src/engine/`)

#### Stage 1: Remote Area & Sprinkler Count Geometry (`/src/engine/geometry.ts`)
1. **Sprinkler Spacing & Coverage Validation**:
   $$A_s = S \times L \le A_{s,\max}(\text{hazard}), \quad 6.0\text{ ft} \le S \le S_{\max}(\text{hazard}), \quad 6.0\text{ ft} \le L \le S_{\max}(\text{hazard})$$
   *(If $S > S_{\max}$, $L > S_{\max}$, or $A_s > A_{s,\max}$, `validator.ts` emits `BLOCK: SPACING_EXCEEDS_NFPA13_MAX`.)*
2. **Quick-Response Percentage Reduction ($y$, ERR-01, GM-26)**:
   * Eligible iff `systemType === 'wet'` AND `hazard in {'LH', 'OH1', 'OH2'}` AND `isQuickResponse === true` AND $h_{\text{ceil,ft}} \le 20.0\text{ ft}$:
   $$y = \begin{cases} 40.0 & \text{if } h_{\text{ceil,ft}} \le 10.0 \\ 55.0 - 1.5 \cdot h_{\text{ceil,ft}} & \text{if } 10.0 < h_{\text{ceil,ft}} \le 20.0 \\ 0.0 & \text{if } h_{\text{ceil,ft}} > 20.0 \text{ or ineligible} \end{cases}$$
3. **Compounded Design Area ($A_d$, ERR-05, GM-26)**:
   $$m_{\text{dry}} = (\text{systemType} === \text{'dry'} \text{ ? } 1.30 : 1.00), \quad m_{\text{slope}} = (\text{isSlopedCeiling} \text{ ? } 1.30 : 1.00), \quad m_{\text{qr}} = 1.00 - \frac{y}{100.0}$$
   $$A_d = A_{d0} \cdot m_{\text{dry}} \cdot m_{\text{slope}} \cdot m_{\text{qr}}$$
4. **Operating Sprinklers ($N$) and Sprinklers per Branch Line ($N_b$, ERR-02)**:
   $$N = \left\lceil \frac{A_d}{A_s} \right\rceil, \quad N_b = \left\lceil \frac{1.2 \sqrt{A_d}}{S} \right\rceil, \quad n_{\text{br}} = \left\lceil \frac{N}{N_b} \right\rceil$$
   *(The first $n_{\text{br}} - 1$ branch lines carry $N_b$ active heads; the least-remote active branch line $b = n_{\text{br}}$ carries $N_{\text{last}} = N - (n_{\text{br}} - 1) N_b$ active heads.)*

#### Stage 2: Idealized End-Fed Tree Network Synthesis (`/src/engine/network.ts`, GM-12, HOOK-05)
1. **Full Graph Materialization & Controlling Hydraulic Spine**:
   * `network.ts` materializes all $N$ active sprinkler nodes across all $n_{\text{br}}$ branch lines into `GraphNode[]` and `GraphEdge[]` (at $z = h_{\max}$), connected to cross-main junctions $J_1 \dots J_{n_{\text{br}}}$, feed main $J_{n_{\text{br}}} \to R_{\text{top}}$, and vertical riser $R_{\text{top}} \to R_{\text{base}}$ ($z = 0$).
   * Remote branch line ($b = 1$) contains $N_b$ sprinkler nodes $H_{1,1}$ (most remote) through $H_{1,N_b}$ (closest to cross main), spaced by $S$ along the branch line, plus a starter segment $H_{1,N_b} \to J_1$ of length $S/2$.
2. **Deterministic Pipe Nominal Diameter Seeding (When L3 Overrides Are Unset)**:
   * **Branch Line Segments ($k = 1 \dots N_b$ cumulative heads)**:
     * For `LH`, `OH1`, `OH2`: lookup nominal size from NFPA 13 Chapter 27 Pipe Schedule table for $k$ heads (`1"`: $\le 2$ heads, `1-1/4"`: $3$ heads, `1-1/2"`: $4\text{–}5$ heads, `2"`: $6\text{–}10$ heads, `2-1/2"`: $11\text{–}20$ heads in OH); if $k$ exceeds the branch schedule limit or for `EH1`/`EH2`, select the smallest catalog diameter with $V(Q_{\text{est},k}) \le 20.0\text{ ft/s}$.
   * **Cross Main Segments**: Select the smallest catalog nominal diameter (`>= 1-1/2"`) where velocity at total sprinkler flow satisfies $V \le 12.0\text{ ft/s}$ (capped at `3"` if material is `CPVC_SDR13_5`).
   * **Feed Main & System Riser Segments**: Select the smallest catalog nominal diameter (`>= 2"`) where velocity at total sprinkler flow satisfies $V \le 10.0\text{ ft/s}$ (capped at `3"` if material is `CPVC_SDR13_5`).
3. **Cross Main & Feed Main Length Accounting**:
   * $n_{\text{br}}$ branch junction nodes $J_1, J_2, \dots, J_{n_{\text{br}}}$ along the cross main at spacing $L$ give active cross-main length $L_{\text{cm}} = (n_{\text{br}} - 1) L$ (if $n_{\text{br}} = 1$, $L_{\text{cm}} = 0$ and zero cross-main edges are emitted).
   * Remaining main run $L_{\text{fm}} = \max(0, L_{\text{run}} - L_{\text{cm}})$ is assigned to the horizontal Feed Main from $J_{n_{\text{br}}}$ to $R_{\text{top}}$. If $L_{\text{run}} \le L_{\text{cm}}$, no `FEED_MAIN` edge is emitted (avoiding zero-length edges) and `validator.ts` emits `WARN: MAIN_RUN_SHORTER_THAN_CROSS_MAIN`.
   * Vertical System Riser runs from $R_{\text{top}}$ ($z = h_{\max}$) to $R_{\text{base}}$ ($z = 0$, length $= h_{\max}$). If $h_{\max} = 0$, the vertical riser friction/elevation step is omitted.

#### Stage 3: Node-to-Node Hydraulic Solver (`/src/engine/hydraulics.ts`)
1. **Most Remote Sprinkler ($H_{1,1}$) Initialization (NFPA 13 §28.2.4.9.1)**:
   $$q_{1,1} = \max\left(d_{\text{design}} \cdot A_s,\; K \sqrt{7.0}\right), \quad P_{1,1} = \left(\frac{q_{1,1}}{K}\right)^2 \ge 7.0\text{ psi}$$
2. **Single Branch-Line Walk ($k = 1 \dots m$ heads on a branch)**:
   * At head $k$ (with known pressure $P_k$ and flow $q_k = K\sqrt{P_k}$), cumulative flow entering segment $k \to (k+1)$ is $Q_k = \sum_{i=1}^k q_i$.
   * **Effective Segment Length ($L_{t,k}$)**:
     * Tier 1 Heuristic Mode (**GM-04**): $L_{e,k} = (f_{\text{fit}} - 1.0) \cdot L_k$, so $L_{t,k} = f_{\text{fit}} \cdot L_k$ (default $1.20 L_k$, tagged `fittingLengthSource: 'HEURISTIC_MULTIPLIER'`).
     * Tier 2 Exact Mode Hook: $L_{e,k} = \sum_{\text{fittings}} L_{e,\text{table}}(\text{type}, \text{nom}) \cdot \left(\frac{C}{120}\right)^{1.85} \cdot \left(\frac{d_{\text{actual}}}{d_{\text{Sch40}}}\right)^{4.87}$ (tagged `'EXACT_TABLE'`).
   * **Friction Loss per Foot ($p_k$)** — Hazen-Williams (**NFPA 13 §28.2.2.1.1**):
     $$p_k = \frac{4.52 \cdot Q_k^{1.85}}{C^{1.85} \cdot d_k^{4.87}}\;\text{(psi/ft)}, \quad P_{f,k} = p_k \cdot L_{t,k}$$
   * *(Tier 2 Darcy-Weisbach Hook per **NFPA 13 §28.2.2.1.3**)*:
     $$\Delta P_{f,\text{DW}} = 0.000216 \cdot \frac{f \cdot \rho_{\text{lb/ft}^3} \cdot L_t \cdot Q^2}{d^5}, \quad \text{Re} = \frac{50.6 \cdot Q \cdot \rho_{\text{lb/ft}^3}}{d \cdot \mu_{\text{cP}}}, \quad \frac{1}{\sqrt{f}} = -2\log_{10}\left(\frac{\varepsilon / d}{3.7} + \frac{2.51}{\text{Re}\sqrt{f}}\right)$$
   * **Elevation Pressure Change ($P_{e,k}$)**:
     $$P_{e,k} = 0.433 \cdot (z_{\text{up}} - z_{\text{down}})$$
   * **Next Node Pressure**:
     $$P_{k+1} = P_k + P_{f,k} + P_{e,k}$$
3. **Branch-Line Equivalent $K$-Factor Balancing at Cross-Main Junctions**:
   * Completing the remote branch line ($b=1$ with $N_b$ heads) to Junction $J_1$ yields total branch flow $Q_{b,1}$ and junction pressure $P_{J_1}$, defining the branch equivalent discharge coefficient:
     $$K_{\text{branch}}(N_b) = \frac{Q_{b,1}}{\sqrt{P_{J_1}}}$$
   * If the last branch line $b = n_{\text{br}}$ has fewer heads ($N_{\text{last}} < N_b$), a separate single-branch walk of $N_{\text{last}}$ heads determines $K_{\text{branch}}(N_{\text{last}})$.
   * Moving downstream from $J_b$ to $J_{b+1}$ ($b = 1 \dots n_{\text{br}}-1$) along the cross main with cumulative main flow $Q_{\text{cm},b}$:
     $$P_{J_{b+1}} = P_{J_b} + p(Q_{\text{cm},b}, d_{\text{cm}}, C) \cdot (f_{\text{fit}} \cdot L) + 0.433(z_{J_b} - z_{J_{b+1}})$$
     $$Q_{b+1} = K_{\text{branch}}(m_{b+1}) \cdot \sqrt{P_{J_{b+1}}}, \quad Q_{\text{cm},b+1} = Q_{\text{cm},b} + Q_{b+1}$$
4. **Feed Main, Riser, Elevation & Valve Losses to Base of Riser ($R_{\text{base}}$)**:
   * Total sprinkler flow $Q_{\text{sprinkler}} = Q_{\text{cm},n_{\text{br}}}$.
   * Feed main loss ($J_{n_{\text{br}}} \to R_{\text{top}}$): $\Delta P_{\text{fm}} = p(Q_{\text{sprinkler}}, d_{\text{fm}}, C) \cdot (f_{\text{fit}} \cdot L_{\text{fm}})$.
   * Vertical riser friction + static elevation + valve loss ($R_{\text{top}} \to R_{\text{base}}$, carrying $Q_{\text{sprinkler}}$ with inside hose $Q_{\text{hose,in}}$ connected at $R_{\text{base}}$ per **GM-08**):
     $$\Delta P_{\text{riser,f}} = p(Q_{\text{sprinkler}}, d_{\text{riser}}, C) \cdot (f_{\text{fit}} \cdot h_{\max}), \quad P_{\text{elev}} = 0.433 \cdot h_{\max}$$
     $$P_{\text{demand}} = P_{J_{n_{\text{br}}}} + \Delta P_{\text{fm}} + \Delta P_{\text{riser,f}} + P_{\text{elev}} + P_{\text{valve}}$$
5. **Pipe Velocity & Velocity Pressure Calculation**:
   $$V_k = \frac{0.4085 \cdot Q_k}{d_k^2}\;\text{(ft/s)}, \quad P_{v,k} = \frac{0.001123 \cdot Q_k^2}{d_k^4}\;\text{(psi)}$$

#### Stage 4: System Demand, Municipal Supply Curve & Equipment Sizing (`/src/engine/equipment.ts`)
1. **Hose Stream & Total Water Demand Accounting (GM-08)**:
   $$Q_{\text{hose,in,eff}} = \min(Q_{\text{hose,in}},\; Q_{\text{hose,total}}), \quad Q_{\text{hose,out}} = \max(0,\; Q_{\text{hose,total}} - Q_{\text{hose,in,eff}})$$
   $$Q_{\text{riser,base}} = Q_{\text{sprinkler}} + Q_{\text{hose,in,eff}}$$
   $$Q_{\text{pump,demand}} = Q_{\text{sprinkler}} + Q_{\text{hose,in,eff}} + (\text{pumpFeedsOutsideHose} \text{ ? } Q_{\text{hose,out}} : 0)$$
   $$Q_{\text{tank,demand}} = Q_{\text{sprinkler}} + Q_{\text{hose,total}}$$
   *(If $Q_{\text{hose,in}} > Q_{\text{hose,total}}$, emit `WARN: INSIDE_HOSE_CLAMPED_TO_TOTAL`.)*
2. **Municipal Water Supply Curve Evaluation (GM-19)**:
   * If $P_R \ge P_S$, emit `BLOCK: MUNICIPAL_PR_GTE_PS`. Otherwise, for $P_S > P_R > 0$ and $Q_F > 0$:
     $$P_{\text{supply}}(Q) = P_S - (P_S - P_R) \cdot \left(\frac{Q}{Q_F}\right)^{1.85}$$
   * Available pressure at total demand $Q_{\text{total}} = Q_{\text{sprinkler}} + Q_{\text{hose,total}}$:
     $$P_{\text{avail}} = P_{\text{supply}}(Q_{\text{total}}), \quad \Delta P_{\text{cushion}} = P_{\text{avail}} - P_{\text{demand}}$$
   * **Pass Criterion**: $\Delta P_{\text{cushion}} \ge P_{\text{margin}}$ and $P_{\text{avail}} \ge 20.0\text{ psi}$ (`NFPA 20 §4.16.3.4`). If false, municipal supply alone is insufficient and the engine computes a booster fire pump using $P_{\text{suction}} = \max(0, P_{\text{avail}})$ (emitting `WARN: MUN_BOOSTER_FALLBACK`, plus `WARN: MUN_RESIDUAL_BELOW_20PSI` if $P_{\text{avail}} < 20.0\text{ psi}$).
3. **NFPA 20 Fire Pump Selection & Generic Curve Synthesis (GM-09, ERR-03)**:
   * If $Q_{\text{pump,demand}} > 5000\text{ gpm}$, emit `BLOCK: DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP`.
   * Select smallest $Q_{\text{rated}} \in \{25, 50, 100, 150, 200, 250, 300, 400, 450, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000\}\text{ gpm}$ such that $Q_{\text{rated}} \ge Q_{\text{pump,demand}}$.
   * Required net pressure with safety margin:
     $$P_{\text{margin}} = \text{marginMode} === \text{'AUTO\_MAX\_10PSI\_10PCT'} \text{ ? } \max(10.0,\; 0.10 \cdot P_{\text{demand}}) : P_{\text{margin,custom}}$$
     $$P_{\text{net,req}} = \max(0,\; P_{\text{demand}} + P_{\text{margin}} - P_{\text{suction,min}})$$
     $$P_{\text{rated}} = \max\left(40.0,\; \left\lceil \frac{P_{\text{net,req}}}{5.0} \right\rceil \times 5.0\right)\;\text{psi}$$
   * Generic NFPA 20 envelope curve points:
     * Shutoff / Churn ($Q = 0$): $P_{\text{churn,net}} = 1.20 \cdot P_{\text{rated}}$ (code ceiling $1.40 \cdot P_{\text{rated}}$); total discharge churn pressure $P_{\text{churn,total}} = P_{\text{churn,net}} + P_{\text{suction,min}}$. If $P_{\text{churn,total}} > 175.0\text{ psi}$, emit `WARN: PRESSURE_EXCEEDS_175_PSI` (and `WARN: PRESSURE_EXCEEDS_250_PSI` if $> 250.0\text{ psi}$).
     * Rated Point ($Q = Q_{\text{rated}}$): $P_{\text{net}} = P_{\text{rated}}$.
     * Overload Point ($Q = 1.50 \cdot Q_{\text{rated}}$): $P_{\text{overload,net}} = 0.65 \cdot P_{\text{rated}}$.
     * Continuous $C^0$ curve interpolation across $0 \le Q \le 1.50 Q_{\text{rated}}$:
       $$P_{\text{pump}}(Q) = \begin{cases} P_{\text{suction,min}} + P_{\text{rated}} \cdot \left[1.20 - 0.20 \left(\dfrac{Q}{Q_{\text{rated}}}\right)^{1.85}\right] & \text{for } 0 \le Q \le Q_{\text{rated}} \\[8pt] P_{\text{suction,min}} + P_{\text{rated}} \cdot \left[1.20 - 0.20 \left(\dfrac{Q}{Q_{\text{rated}}}\right)^{\ln(2.75)/\ln(1.5)}\right] & \text{for } Q_{\text{rated}} < Q \le 1.50 Q_{\text{rated}} \end{cases}$$
       *(where $\ln(2.75)/\ln(1.5) = 2.494954502044226$ so $P_{\text{pump}}(Q_{\text{rated}}) = P_{\text{suction,min}} + P_{\text{rated}}$ and $P_{\text{pump}}(1.50 Q_{\text{rated}}) = P_{\text{suction,min}} + 0.65 P_{\text{rated}}$ exactly).*
4. **Jockey (Pressure-Maintenance) Pump Sizing (GM-10, NFPA 20 §4.28 / Annex A.4.28 & A.14.2.6)**:
   $$Q_{\text{jockey}} = \min\left(0.95 \cdot K\sqrt{7.0},\; \max\left(1.0,\; \frac{Q_{\text{leak,10min}}}{10.0}\right)\right)\;\text{gpm}$$
   $$P_{\text{jockey,stop}} = P_{\text{churn,net}} + P_{\text{suction,min}}, \quad P_{\text{jockey,start}} = P_{\text{jockey,stop}} - 10.0\text{ psi}, \quad P_{\text{fp,start}} = P_{\text{jockey,start}} - 5.0\text{ psi}$$
5. **Water Storage Cistern Effective Volume (GM-06, GM-08, GM-27)**:
   $$V_{\text{eff,gal}} = Q_{\text{tank,demand}} \cdot t_{\text{duration,min}}$$
   *(Raw `tankEffectiveVolumeGal` is stored in `AFSSResult`; `/src/engine/units.ts` computes $V_{\text{eff,m}^3} = V_{\text{eff,gal}} \times 0.003785411784$ and applies display rounding $\lceil V_{\text{eff,m}^3} \rceil$ and $\lceil V_{\text{eff,gal}} / 250 \rceil \times 250$.)*

---

### 4.3 Canonical Units & Exact Conversion Factors (`/src/engine/units.ts`, GM-03, UNIT-03)

To guarantee round-trip conversion $\text{US} \to \text{SI} \to \text{US}$ achieves relative error $\le 10^{-12}$ (**GM-17**), `/src/engine/units.ts` defines the **4 exact NIST base constants** and derives all compound ratios algebraically in IEEE-754 double precision:
* `FT_TO_M = 0.3048` *(exact)*
* `IN_TO_MM = 25.4` *(exact)*
* `GAL_TO_L = 3.785411784` *(exact, $231 \times 0.0254^3 \times 1000$)*
* `PSI_TO_BAR = (0.45359237 * 9.80665) / (0.0254 * 0.0254 * 100000)` (`= 0.06894757293168361`)

| Physical Quantity | Canonical Internal Unit (US) | SI Display Unit | Algebraic Definition & IEEE-754 Value ($\text{SI} = \text{US} \times k$) | Display Rounding (SI / US, **GM-27**) |
| :--- | :--- | :--- | :--- | :--- |
| **Length / Elevation** | `ft` | `m` | `FT_TO_M = 0.3048` *(exact)* | $0.01\text{ m}$ / $0.1\text{ ft}$ |
| **Pipe Internal Diameter** | `in` | `mm` | `IN_TO_MM = 25.4` *(exact)* | $0.1\text{ mm}$ / $0.001\text{ in}$ |
| **Area** | `ft²` | `m²` | `FT_TO_M ** 2 = 0.09290304` *(exact)* | $0.1\text{ m}^2$ / $1\text{ ft}^2$ |
| **Volumetric Flow Rate** | `gpm` (US) | `L/min` | `GAL_TO_L = 3.785411784` *(exact)* | $1\text{ L/min}$ / $0.1\text{ gpm}$ |
| **Pressure** | `psi` | `bar` | `PSI_TO_BAR = 0.06894757293168361` | $0.01\text{ bar}$ / $0.1\text{ psi}$ |
| **Friction Gradient** | `psi/ft` | `bar/m` | `PSI_TO_BAR / FT_TO_M = 0.22620594793859453` | $0.001\text{ bar/m}$ / $0.001\text{ psi/ft}$ |
| **Application Density** | `gpm/ft²` | `mm/min` ($\text{L/min/m}^2$) | `GAL_TO_L / (FT_TO_M ** 2) = 40.74583333333333` | $0.1\text{ mm/min}$ / $0.01\text{ gpm/ft}^2$ |
| **Sprinkler $K$-Factor** | $\text{gpm/psi}^{0.5}$ | $\text{L/min/bar}^{0.5}$ ($K_m$) | `GAL_TO_L / Math.sqrt(PSI_TO_BAR) = 14.416294257371694` | Nominal ($80, 115, 160\dots$) / ($5.6, 8.0, 11.2\dots$) |
| **Velocity** | `ft/s` | `m/s` | `FT_TO_M = 0.3048` *(exact)* | $0.01\text{ m/s}$ / $0.1\text{ ft/s}$ |
| **Tank Volume** | `gal` (US) | `m³` | `GAL_TO_L / 1000 = 0.003785411784` *(exact)* | $\lceil V \rceil\text{ to }1\text{ m}^3$ / $\lceil V / 250 \rceil \times 250\text{ gal}$ |

---

### 4.4 Canonical Reference Datasets (`/src/data/`)

#### 4.4.1 Pipe Catalog Internal Diameters & Darcy Roughness (`/src/data/catalogs/pipes.json` — `L1-GRILL-ME`, GM-21, HOOK-02)
Actual internal diameters $d$ (in inches) used in $d^{4.87}$ and $V = 0.4085 Q / d^2$, plus absolute pipe wall roughness $\varepsilon$ (`roughnessIn`) for Tier 2 Darcy-Weisbach (`0.0018 in` for steel, `0.00006 in` for CPVC):

| Nominal Size | DN (mm) | Steel Sch 40 ID (in) | Steel Sch 10 ID (in) | Galvanized Sch 40 ID (in) | CPVC SDR 13.5 ID (in) |
| :---: | :---: | :---: | :---: | :---: | :---: |
| **`1"`** | DN25 | `1.049` | `1.097` | `1.049` | `1.101` |
| **`1-1/4"`** | DN32 | `1.380` | `1.442` | `1.380` | `1.394` |
| **`1-1/2"`** | DN40 | `1.610` | `1.682` | `1.610` | `1.598` |
| **`2"`** | DN50 | `2.067` | `2.157` | `2.067` | `2.003` |
| **`2-1/2"`** | DN65 | `2.469` | `2.635` | `2.469` | `2.423` |
| **`3"`** | DN80 | `3.068` | `3.260` | `3.068` | `2.950` |
| **`4"`** | DN100 | `4.026` | `4.260` | `4.026` | *N/A (Listed to 3")* |
| **`6"`** | DN150 | `6.065` | `6.357` | `6.065` | *N/A* |
| **`8"`** | DN200 | `7.981` | `8.249` | `7.981` | *N/A* |
| **`10"`** | DN250 | `10.020` | `10.420` | `10.020` | *N/A* |

#### 4.4.2 NFPA 20 Standard Centrifugal Fire Pump Capacities (`/src/data/standards/nfpa20-2022.json` — `L0-LOCKED`, ERR-03)
* **Rated Flow Steps (`gpm`, NFPA 20 §4.10.1 & Table 4.22(a))**: `[25, 50, 100, 150, 200, 250, 300, 400, 450, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000]`
* **Minimum Nominal Suction / Discharge Pipe Diameter (`in`, NFPA 20 Table 4.22(a))**:
  * `25 gpm`: `1" / 1"`, `50 gpm`: `1-1/2" / 1-1/4"`, `100 gpm`: `2" / 2"`, `150 gpm`: `2-1/2" / 2-1/2"`, `200 gpm`: `3" / 3"`, `250 gpm`: `3-1/2" / 3"`, `300 gpm`: `4" / 4"`, `400–450 gpm`: `4" / 4"`, `500 gpm`: `5" / 5"`, `750 gpm`: `6" / 6"`, `1000 gpm`: `8" / 6"`, `1250–1500 gpm`: `8" / 8"`, `2000–2500 gpm`: `10" / 10"`, `3000 gpm`: `12" / 12"`, `3500–4000 gpm`: `14" / 12"`, `4500–5000 gpm`: `16" / 14"`.

---

### 4.5 Zod Contracts (`/src/schema/afss.schema.ts` — `L1-GRILL-ME`, GM-25, ZOD-01..04, HOOK-01..04)

```typescript
import { z } from 'zod';

export const HazardClassSchema = z.enum([
  'LH',
  'OH1',
  'OH2',
  'EH1',
  'EH2',
  'STORAGE_OVER_12FT', // Triggers deterministic BLOCK in Tier 1 (GM-20)
]);

export const PipeMaterialIdSchema = z.enum([
  'BLACK_STEEL_SCH40',
  'BLACK_STEEL_SCH10',
  'GALV_STEEL_SCH40',
  'CPVC_SDR13_5',
]);

export const NominalPipeSizeSchema = z.enum([
  '1', '1-1/4', '1-1/2', '2', '2-1/2', '3', '4', '6', '8', '10',
]);

export const Nfpa20NominalPipeSizeSchema = z.enum([
  '1', '1-1/4', '1-1/2', '2', '2-1/2', '3', '3-1/2', '4', '5', '6', '8', '10', '12', '14', '16',
]);

export const KFactorSchema = z.union([
  z.literal(5.6),
  z.literal(8.0),
  z.literal(11.2),
  z.literal(14.0),
  z.literal(16.8),
]);

export const InsideHoseGpmSchema = z.union([
  z.literal(0),
  z.literal(50),
  z.literal(100),
]);

export const DurationMinutesSchema = z.union([
  z.literal(30),
  z.literal(60),
  z.literal(90),
  z.literal(120),
]);

export const FittingCountSchema = z.object({
  type: z.enum([
    'ELBOW_90',
    'ELBOW_45',
    'TEE_THROUGH',
    'TEE_BRANCH',
    'GATE_VALVE',
    'CHECK_VALVE',
    'ALARM_VALVE',
    'REDUCER',
  ]),
  count: z.number().int().nonnegative(),
});

// Forward Hook: Tier 2/3 2.5D Graph Node, Edge & Boundary Schemas (GM-25, HOOK-01, HOOK-02)
export const GraphNodeSchema = z.object({
  id: z.string().min(1),
  kind: z.enum([
    'SPRINKLER',
    'JUNCTION',
    'RISER_TOP',
    'RISER_BASE',
    'SUPPLY',
    'STANDPIPE_OUTLET',
    'HYDRANT',
  ]),
  xFt: z.number().finite(),
  yFt: z.number().finite(),
  zFt: z.number().finite(),
  kFactor: z.number().positive().optional(),
  fixedFlowGpm: z.number().nonnegative().optional(),
  minOperatingPressurePsi: z.number().nonnegative().optional(),
  wallClearanceFt: z.number().nonnegative().optional(),
});

export const GraphEdgeSchema = z.object({
  id: z.string().min(1),
  group: z.enum(['BRANCH', 'CROSS_MAIN', 'FEED_MAIN', 'RISER']),
  fromNodeId: z.string().min(1),
  toNodeId: z.string().min(1),
  lengthFt: z.number().positive(),
  nominalIn: NominalPipeSizeSchema,
  materialId: PipeMaterialIdSchema,
  isSizeLocked: z.boolean().default(false),
  autoDetectFittings: z.boolean().default(false),
  fittings: z.array(FittingCountSchema).default([]),
  valveCurveId: z.string().optional(),
});

export const RoomPolygonSchema = z.object({
  id: z.string().min(1),
  label: z.string().default('Protected Zone'),
  verticesFt: z.array(z.object({ xFt: z.number().finite(), yFt: z.number().finite() })).min(3),
  ceilingHeightFt: z.number().positive(),
});

export const NetworkSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('idealized-tree'),
    highestSprinklerElevFt: z.number().nonnegative().max(1000),
    mainRunFt: z.number().positive().max(10000),
    spacingAlongBranchFt: z.number().min(6).max(25).optional(),
    spacingBetweenBranchesFt: z.number().min(6).max(25).optional(),
    pipeGroupOverrides: z.object({
      branchNominalIn: NominalPipeSizeSchema.optional(),
      crossMainNominalIn: NominalPipeSizeSchema.optional(),
      feedMainNominalIn: NominalPipeSizeSchema.optional(),
      riserNominalIn: NominalPipeSizeSchema.optional(),
    }).default({}),
  }),
  z.object({
    kind: z.literal('graph'), // Tier 2 / Tier 3 Forward Hook
    nodes: z.array(GraphNodeSchema).min(2),
    edges: z.array(GraphEdgeSchema).min(1),
    boundaries: z.array(RoomPolygonSchema).optional(),
  }),
]);

export const FlowTestPointSchema = z.object({
  staticPressurePsi: z.number().positive().max(300),
  residualPressurePsi: z.number().positive().max(300),
  testFlowGpm: z.number().positive().max(20000),
});

export const WaterSupplySpecSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('PUMP_AND_TANK'),
    minSuctionPressurePsi: z.number().min(-5).max(150).default(0),
    allowableLeakageGalPer10Min: z.number().nonnegative().max(200).default(10),
  }),
  z.object({
    mode: z.literal('MUNICIPAL'),
    staticPressurePsi: z.number().positive().max(300),
    residualPressurePsi: z.number().positive().max(300),
    testFlowGpm: z.number().positive().max(20000),
    allowableLeakageGalPer10Min: z.number().nonnegative().max(200).default(10),
    additionalFlowTests: z.array(FlowTestPointSchema).optional(), // Tier 2 multi-test hook
  }),
]);

export const ProjectInputSchema = z.object({
  schemaVersion: z.literal(1),
  standardsEdition: z
    .literal('NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019')
    .default('NFPA13_2022_NFPA20_2022_NFPA22_2023_RA9514_2019'),
  projectMeta: z
    .object({
      title: z.string().min(1).max(120).default('Untitled AFSS Feasibility Study'),
      preparedByPme: z.string().max(120).default(''),
      prcLicenseNo: z.string().max(40).default(''),
      rirrOccupancyCode: z.string().optional(),
      buildingStoreys: z.number().int().positive().max(150).optional(),
    })
    .default({
      title: 'Untitled AFSS Feasibility Study',
      preparedByPme: '',
      prcLicenseNo: '',
    }),
  // Input Level 1
  hazardClass: HazardClassSchema,
  systemType: z.enum(['wet', 'dry']).default('wet'),
  isQuickResponse: z.boolean().default(false),
  isSlopedCeilingOver2In12: z.boolean().default(false),
  ceilingHeightFt: z.number().positive().max(200).optional(), // Required when isQuickResponse=true
  network: NetworkSpecSchema,
  supply: WaterSupplySpecSchema,
  // Input Level 2 & 3 Overrides & Heuristics
  layout: z.enum(['tree', 'gridded']).default('tree'), // Tier 4 Forward Hook
  frictionModel: z.enum(['hazen-williams', 'darcy-weisbach']).default('hazen-williams'), // Tier 2 Hook
  includeVelocityPressure: z.boolean().default(false), // Tier 2 Hook
  hasUnsprinkleredCombustibleConcealedSpace: z.boolean().default(false),
  hasListedNitrogenGenerator98Pct: z.boolean().default(false),
  kFactor: KFactorSchema.default(5.6),
  pipeMaterialId: PipeMaterialIdSchema.default('BLACK_STEEL_SCH40'),
  cFactorOverride: z.number().int().min(60).max(160).optional(),
  designDensityGpmPerFt2Override: z.number().min(0.05).max(1.0).optional(),
  baseDesignAreaFt2Override: z.number().min(500).max(10000).optional(),
  totalHoseAllowanceGpmOverride: z.number().nonnegative().max(2000).optional(),
  insideHoseAllowanceGpm: InsideHoseGpmSchema.default(0),
  pumpFeedsOutsideHose: z.boolean().default(true),
  durationMinutesOverride: DurationMinutesSchema.optional(),
  heuristics: z
    .object({
      fittingMultiplier: z.number().min(1.0).max(2.0).default(1.20),
      riserValveLossPsi: z.number().nonnegative().max(50).default(10.0),
      safetyMarginMode: z.enum(['AUTO_MAX_10PSI_10PCT', 'FIXED_PSI']).default('AUTO_MAX_10PSI_10PCT'),
      customSafetyMarginPsi: z.number().nonnegative().max(100).default(10.0),
      velocityCautionFtPerSec: z.number().positive().default(20.0),
      velocityCriticalFtPerSec: z.number().positive().default(32.0),
    })
    .default({
      fittingMultiplier: 1.20,
      riserValveLossPsi: 10.0,
      safetyMarginMode: 'AUTO_MAX_10PSI_10PCT',
      customSafetyMarginPsi: 10.0,
      velocityCautionFtPerSec: 20.0,
      velocityCriticalFtPerSec: 32.0,
    }),
  // Tier 2 Forward Hooks (HOOK-03)
  standpipe: z
    .object({
      enabled: z.boolean(),
      standpipeCount: z.number().int().nonnegative(),
      topOutletResidualPsi: z.number().positive().default(100),
    })
    .optional(),
  suction: z
    .object({
      suctionPipeLengthFt: z.number().positive(),
      suctionNominalIn: Nfpa20NominalPipeSizeSchema,
      staticLiftFt: z.number(),
      vaporPressurePsi: z.number().nonnegative().default(0.5),
      barometricPressurePsi: z.number().positive().default(14.7),
      tankFreeboardPct: z.number().min(0).max(50).default(10),
    })
    .optional(),
  fluid: z
    .object({
      fluidType: z.enum(['WATER', 'GLYCERIN', 'PROPYLENE_GLYCOL']).default('WATER'),
      densityLbPerFt3: z.number().positive().default(62.4),
      dynamicViscosityCp: z.number().positive().default(1.0),
      antifreezeVolumeGal: z.number().nonnegative().default(0),
    })
    .optional(),
});

export type ProjectInput = z.infer<typeof ProjectInputSchema>;
```

#### Output Contract (`AFSSResultSchema` — Canonical US Customary Units)
```typescript
export const GuardrailFlagSchema = z.object({
  code: z.string(),
  severity: z.enum(['BLOCK', 'WARN', 'INFO']),
  title: z.string(),
  message: z.string(),
  citation: z.string(),
  remediation: z.string(),
});

export const AssumptionRecordSchema = z.object({
  id: z.string(),
  kind: z.enum(['CODE_DEFAULT', 'HEURISTIC', 'USER_OVERRIDE']),
  label: z.string(),
  rawValueUS: z.number().nullable(),
  unitCategory: z.enum([
    'LENGTH_FT',
    'DIAMETER_IN',
    'AREA_FT2',
    'FLOW_GPM',
    'PRESSURE_PSI',
    'DENSITY_GPM_FT2',
    'K_FACTOR_US',
    'VELOCITY_FPS',
    'VOLUME_GAL',
    'DURATION_MIN',
    'MULTIPLIER',
    'ENUM_TEXT',
  ]),
  textValue: z.string().optional(),
  citationOrReason: z.string(),
});

export const HydraulicStepRowSchema = z.object({
  stepIndex: z.number().int().positive(),
  edgeId: z.string(),
  group: z.enum(['BRANCH', 'CROSS_MAIN', 'FEED_MAIN', 'RISER']),
  fromNodeId: z.string(),
  toNodeId: z.string(),
  elevFromFt: z.number(),
  elevToFt: z.number(),
  headOrBranchKFactor: z.number().nullable(),
  flowAddedGpm: z.number().nonnegative(),
  cumulativeFlowGpm: z.number().nonnegative(), // .nonnegative() for Tier 4 balanced loop compatibility (HOOK-04)
  nominalIn: NominalPipeSizeSchema,
  actualIdIn: z.number().positive(),
  cFactor: z.number().positive(),
  straightLengthFt: z.number().positive(),
  fittingEquivLengthFt: z.number().nonnegative(),
  fittingLengthSource: z.enum(['HEURISTIC_MULTIPLIER', 'EXACT_TABLE', 'NONE']),
  totalLengthFt: z.number().positive(),
  frictionLossPerFtPsi: z.number().nonnegative(),
  segmentFrictionLossPsi: z.number().nonnegative(),
  elevationLossPsi: z.number(),
  velocityFtPerSec: z.number().nonnegative(),
  velocityPressurePsi: z.number().nonnegative(),
  velocityStatus: z.enum(['OK', 'WARN_20', 'WARN_32']),
  upstreamTotalPressurePsi: z.number().positive(),
  upstreamNormalPressurePsi: z.number().positive(),
  downstreamTotalPressurePsi: z.number().positive(),
});

export const PipeScheduleRowSchema = z.object({
  group: z.enum(['BRANCH', 'CROSS_MAIN', 'FEED_MAIN', 'RISER', 'PUMP_SUCTION', 'PUMP_DISCHARGE']),
  segmentLabel: z.string(),
  recommendedNominalIn: Nfpa20NominalPipeSizeSchema,
  actualNominalIn: Nfpa20NominalPipeSizeSchema,
  isOverridden: z.boolean(),
  designFlowGpm: z.number().nonnegative(),
  velocityFtPerSec: z.number().nonnegative(),
  limitFtPerSec: z.number().positive(),
  status: z.enum(['OK', 'WARN_20', 'WARN_32', 'WARN_SUCTION_15']),
});

export const AFSSResultSchema = z.object({
  schemaVersion: z.literal(1),
  engineVersion: z.string(),
  standardsEditionHash: z.string(),
  inputHash: z.string(),
  status: z.enum(['OK', 'WARN', 'BLOCK']),
  positioningBanner: z.enum([
    'PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL',
    'PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT', // Unlocked in Tier 4 only (GM-24, HOOK-04)
  ]),
  flags: z.array(GuardrailFlagSchema),
  assumptions: z.array(AssumptionRecordSchema),
  citationsUsed: z.array(
    z.object({
      standard: z.string(),
      clause: z.string(),
      description: z.string(),
      verified: z.boolean(),
    }),
  ),
  payload: z
    .object({
      remoteArea: z.object({
        baseAreaFt2: z.number(),
        dryMultiplier: z.number(),
        slopeMultiplier: z.number(),
        qrReductionPct: z.number(),
        finalAreaFt2: z.number(),
        designDensityGpmPerFt2: z.number(),
        spacingAlongBranchFt: z.number(),
        spacingBetweenBranchesFt: z.number(),
        coveragePerHeadFt2: z.number(),
        totalOperatingHeadsN: z.number().int(),
        headsPerBranchNb: z.number().int(),
        activeBranchLines: z.number().int(),
        remoteHeadFlowGpm: z.number(),
        remoteHeadPressurePsi: z.number(),
      }),
      demand: z.object({
        sprinklerFlowGpm: z.number(),
        insideHoseGpm: z.number(),
        outsideHoseGpm: z.number(),
        totalHoseGpm: z.number(),
        riserBaseFlowGpm: z.number(),
        pumpDemandFlowGpm: z.number(),
        tankDemandFlowGpm: z.number(),
        systemDemandPressurePsi: z.number(),
        safetyMarginPsi: z.number(),
        staticElevationLossPsi: z.number(),
        riserValveAllowancePsi: z.number(),
        durationMinutes: z.number(),
      }),
      equipment: z.object({
        firePumpRequired: z.boolean(),
        isBoosterOnMunicipal: z.boolean(),
        ratedFlowGpm: z.number(),
        ratedNetPressurePsi: z.number(),
        churnNetPressurePsi: z.number(),
        churnTotalDischargePressurePsi: z.number(),
        exceeds175PsiStandardRating: z.boolean(),
        overload150FlowGpm: z.number(),
        overload150NetPressurePsi: z.number(),
        minSuctionPipeNominalIn: Nfpa20NominalPipeSizeSchema,
        minDischargePipeNominalIn: Nfpa20NominalPipeSizeSchema,
        suctionVelocityAt150PctFtPerSec: z.number(),
        jockeyFlowGpm: z.number(),
        jockeyAdvisory1PctGpm: z.number(),
        jockeyStopPsi: z.number(),
        jockeyStartPsi: z.number(),
        firePumpStartPsi: z.number(),
        tankEffectiveVolumeGal: z.number(), // Raw US Gal; units.ts formats rounded Gal & m³ (UNIT-01)
        recommendedRiserNominalIn: NominalPipeSizeSchema,
        recommendedFeedMainNominalIn: NominalPipeSizeSchema,
        recommendedCrossMainNominalIn: NominalPipeSizeSchema,
        municipalEvaluation: z
          .object({
            availablePressureAtDemandPsi: z.number(),
            cushionPsi: z.number(),
            passesWithMargin: z.boolean(),
          })
          .nullable(),
      }),
      curves: z.object({
        systemDemandPoints: z.array(z.object({ flowGpm: z.number(), pressurePsi: z.number() })),
        supplyPoints: z.array(z.object({ flowGpm: z.number(), pressurePsi: z.number() })),
      }),
      hydraulicSteps: z.array(HydraulicStepRowSchema),
      pipeSchedule: z.array(PipeScheduleRowSchema),
      // Tier 2-4 Forward Hook Result Slots (HOOK-04)
      standpipeDemand: z
        .object({
          totalStandpipeFlowGpm: z.number(),
          requiredTopOutletPressurePsi: z.number(),
          governsOverSprinkler: z.boolean(),
        })
        .optional(),
      npshEvaluation: z
        .object({
          npshAvailableFt: z.number(),
          cavitationRisk: z.boolean(),
        })
        .optional(),
      sprinklerRecommendation: z
        .object({
          recommendedType: z.enum(['STANDARD_SPRAY', 'QUICK_RESPONSE', 'EXTENDED_COVERAGE', 'CMSA', 'ESFR']),
          recommendedKFactor: KFactorSchema,
          temperatureRatingF: z.number(),
          orientation: z.enum(['PENDENT', 'UPRIGHT', 'SIDEWALL']),
        })
        .optional(),
      spatialViolations: z
        .array(
          z.object({
            elementId: z.string(),
            ruleCode: z.string(),
            message: z.string(),
          }),
        )
        .optional(),
    })
    .nullable(), // Null iff status === 'BLOCK'
});

export type AFSSResult = z.infer<typeof AFSSResultSchema>;
```

---

### 4.6 Golden Test Suite & Tolerance Matrix (`/tests/golden/` — `L0-LOCKED`, GM-17)

#### 4.6.1 Three-Tier Golden Tolerance Specification

| Tolerance Tier | Scope & Reference Benchmark | Numerical Tolerance Band |
| :--- | :--- | :--- |
| **Tier A: Closed-Form Unit & Formula Suites** | Elementary equations in isolation (`hazenWilliamsLossPerFt`, `elevationPsi`, `qrReductionPct`, `sprinklerFlow`, `pipeVelocity`, `municipalAvailablePressure`, `units.ts` round-trips). | • Formula relative error $\le 10^{-9}$<br>• Unit conversion round-trip ($\text{US} \to \text{SI} \to \text{US}$) relative error $\le 10^{-12}$ |
| **Tier B: Independent Hand-Calc Golden Cases** | Step-by-step independently worked reference spreadsheets (`GLD-01` .. `GLD-08` below) with exact node coordinates and IEEE-754 double intermediate values. | • Per-node pressure $P_t$: $\pm 0.10\text{ psi}$<br>• Per-node flow $q, Q$: $\pm 0.10\text{ gpm}$<br>• Total system demand $(Q_{\text{total}}, P_{\text{demand}})$: $\pm 0.50\%$<br>• Equipment verdict ($Q_{\text{rated}}$, $P_{\text{rated}}$, tank $\text{m}^3$ rounded): **Exact match ($0$ tolerance)** |
| **Tier C: Published Textbook / Handbook Worked Examples** | Worked tree calculation examples from **Pat Brock (*Fire Protection Hydraulics and Water Supply Analysis*)** and **NFPA 13 Handbook** (where published tables round intermediate pressures to $0.1\text{ psi}$). | • Total sprinkler demand flow: $\pm 1.0\%$<br>• Total demand pressure at riser base: $\max(\pm 2.0\%, \pm 1.0\text{ psi})$<br>• Selected NFPA 20 pump capacity: **Exact match** |

#### 4.6.2 Mandatory Golden Test Cases (`GLD-01` .. `GLD-08`)

1. **`GLD-01` — Baseline OH1 Wet Commercial Building (Exact IEEE-754 Reference Case)**:
   * **Inputs**: `OH1`, `Wet Pipe`, `QR = false`, `Sloped = false`, $h_{\max} = 45.0\text{ ft}$ ($13.716\text{ m}$), $L_{\text{run}} = 180.0\text{ ft}$ ($54.864\text{ m}$), `Black Steel Sch 40` ($C=120 \implies C^{1.85} = 7022.395823167721$), $K=5.6$, default OH spacing $S=13\text{ ft}, L=10\text{ ft}$ ($A_s = 130\text{ ft}^2$), $f_{\text{fit}} = 1.20$, $P_{\text{valve}} = 10.0\text{ psi}$, $Q_{\text{hose,in}} = 0$, `pumpFeedsOutsideHose = true`, duration $= 90\text{ min}$.
   * **Expected Remote Area Geometry**:
     * $A_d = 1500\text{ ft}^2$, $d_{\text{design}} = 0.15\text{ gpm/ft}^2$.
     * $N = \lceil 1500 / 130 \rceil = 12$ sprinklers; $N_b = \lceil 1.2\sqrt{1500} / 13 \rceil = \lceil 46.475800 / 13 \rceil = 4$ heads/branch; $n_{\text{br}} = \lceil 12 / 4 \rceil = 3$ active branch lines (4 heads each).
   * **Expected Remote Branch Walk ($b = 1$, Sch 40 pipe schedule sizes: `1"`, `1-1/4"`, `1-1/2"`, `1-1/2"`)**:
     * Head $H_{1,1}$: $q_{1,1} = \max(0.15 \times 130, 5.6\sqrt{7}) = \max(19.50, 14.8162) = \mathbf{19.5000\text{ gpm}}$, $P_{1,1} = (19.5 / 5.6)^2 = \mathbf{12.1253\text{ psi}}$.
     * Segment $H_{1,1} \to H_{1,2}$ (`1"` Sch 40, $d=1.049\text{ in}$, $L_t = 1.20 \times 13 = 15.6\text{ ft}$, $Q_1=19.5000\text{ gpm}$): $p_1 = 0.124177\text{ psi/ft}$, $P_{f,1} = 1.9372\text{ psi} \implies P_{1,2} = \mathbf{14.0625\text{ psi}}$, $q_{1,2} = 5.6\sqrt{14.062477} = \mathbf{21.0000\text{ gpm}}$, $Q_2 = \mathbf{40.5000\text{ gpm}}$.
     * Segment $H_{1,2} \to H_{1,3}$ (`1-1/4"` Sch 40, $d=1.380\text{ in}$, $L_t = 15.6\text{ ft}$, $Q_2=40.5000\text{ gpm}$): $p_2 = 0.126251\text{ psi/ft}$, $P_{f,2} = 1.9695\text{ psi} \implies P_{1,3} = \mathbf{16.0320\text{ psi}}$, $q_{1,3} = 5.6\sqrt{16.031987} = \mathbf{22.4224\text{ gpm}}$, $Q_3 = \mathbf{62.9224\text{ gpm}}$.
     * Segment $H_{1,3} \to H_{1,4}$ (`1-1/2"` Sch 40, $d=1.610\text{ in}$, $L_t = 15.6\text{ ft}$, $Q_3=62.9224\text{ gpm}$): $p_3 = 0.134648\text{ psi/ft}$, $P_{f,3} = 2.1005\text{ psi} \implies P_{1,4} = \mathbf{18.1325\text{ psi}}$, $q_{1,4} = 5.6\sqrt{18.132498} = \mathbf{23.8461\text{ gpm}}$, $Q_{b,1} = \mathbf{86.7684\text{ gpm}}$.
     * Segment $H_{1,4} \to J_1$ (`1-1/2"` Sch 40, $L = 6.5\text{ ft}, L_t = 7.8\text{ ft}$, $Q_{b,1} = 86.7684\text{ gpm}$): $p_4 = 0.243995\text{ psi/ft}$, $P_{f,4} = 1.9032\text{ psi} \implies P_{J_1} = \mathbf{20.0357\text{ psi}}$, $K_{\text{branch}}(4) = 86.768434 / \sqrt{20.035656} = \mathbf{19.3847\text{ gpm/psi}^{0.5}}$.
   * **Expected Cross Main, Feed Main, Riser & Equipment Verdict**:
     * Cross Main $J_1 \to J_2$ (`3"` Sch 40 seeded by $V \le 12\text{ ft/s}$, $d=3.068\text{ in}$, $L = 10\text{ ft}, L_t = 12.0\text{ ft}$, $Q_{\text{cm},1} = 86.7684\text{ gpm}$): $p_{\text{cm},1} = 0.010559\text{ psi/ft}$, $P_{f,\text{cm}1} = 0.1267\text{ psi} \implies P_{J_2} = \mathbf{20.1624\text{ psi}}$, $Q_{b,2} = 19.384740\sqrt{20.162368} = \mathbf{87.0424\text{ gpm}}$, $Q_{\text{cm},2} = \mathbf{173.8108\text{ gpm}}$.
     * Cross Main $J_2 \to J_3$ (`3"` Sch 40, $L = 10\text{ ft}, L_t = 12.0\text{ ft}$, $Q_{\text{cm},2} = 173.8108\text{ gpm}$): $p_{\text{cm},2} = 0.038178\text{ psi/ft}$, $P_{f,\text{cm}2} = 0.4581\text{ psi} \implies P_{J_3} = \mathbf{20.6205\text{ psi}}$, $Q_{b,3} = 19.384740\sqrt{20.620501} = \mathbf{88.0257\text{ gpm}}$, $Q_{\text{sprinkler}} = \mathbf{261.8365\text{ gpm}}$.
     * Feed Main $J_3 \to R_{\text{top}}$ (`4"` Sch 40 seeded by $V \le 10\text{ ft/s}$, $d=4.026\text{ in}$, $L_{\text{fm}} = 180 - 20 = 160\text{ ft}, L_t = 192.0\text{ ft}$, $Q = 261.8365\text{ gpm}$): $p_{\text{fm}} = 0.021691\text{ psi/ft}$, $\Delta P_{\text{fm}} = \mathbf{4.1646\text{ psi}} \implies P_{R_{\text{top}}} = \mathbf{24.7851\text{ psi}}$.
     * Vertical Riser $R_{\text{top}} \to R_{\text{base}}$ (`4"` Sch 40, $h_{\max} = 45.0\text{ ft}, L_t = 54.0\text{ ft}$, $Q = 261.8365\text{ gpm}$): $\Delta P_{\text{riser,f}} = \mathbf{1.1713\text{ psi}}$, $P_{\text{elev}} = 0.433 \times 45 = \mathbf{19.4850\text{ psi}}$, $P_{\text{valve}} = \mathbf{10.0000\text{ psi}} \implies P_{\text{demand}} = \mathbf{55.4414\text{ psi}}$ ($3.82\text{ bar}$).
     * Total Pump & Tank Demand: $Q_{\text{hose,total}} = 250.0\text{ gpm} \implies Q_{\text{pump,demand}} = Q_{\text{tank,demand}} = \mathbf{511.8365\text{ gpm}}$ ($1,937.5\text{ L/min}$).
     * Safety Margin & Pump Rating: $P_{\text{margin}} = \max(10.0, 5.5441) = 10.0\text{ psi} \implies P_{\text{net,req}} = 65.4414\text{ psi} \implies$ Selected NFPA 20 Fire Pump: **`750 GPM @ 70 PSI`** (`2,839 L/min @ 4.83 bar`).
     * Jockey Pump: **`1.0 GPM @ 84 PSI Stop / 74 PSI Start`** (Fire pump cut-in `69 PSI`; advisory $1\%$ note: `7.5 GPM`).
     * Cistern Tank Effective Volume ($90\text{ min}$): raw $V_{\text{eff}} = 511.83653 \times 90 = 46,065.29\text{ gal}$ ($174.3761\text{ m}^3$) $\implies$ Display rounded: **`175 m³`** / **`46,250 US Gal`**.
2. **`GLD-02` — Errata Guard: QR Ceiling-Height Reduction (`ERR-01`)**:
   * Verifies $h_{\text{ceil}} = 20.0\text{ ft}$ on wet OH1 yields $y = 25.0\%$ ($A_d = 1125\text{ ft}^2$), **failing** if the transcript's $-\frac{2}{3}x + 55$ ($41.67\%$) is used, and verifies $h_{\text{ceil}} = 10.0\text{ ft}$ yields $y = 40.0\%$ ($A_d = 900\text{ ft}^2$).
3. **`GLD-03` — Errata Guard: Compounded Dry + Sloped Ceiling (`ERR-05`, `GM-26`)**:
   * Verifies `Dry Pipe` + `Sloped Ceiling > 2:12` on OH2 compounds to $A_d = 1500 \times 1.30 \times 1.30 = 2535\text{ ft}^2$ with $C=100$ and rejects QR reduction.
4. **`GLD-04` — Errata Guard: Small Light Hazard System & Intermediate NFPA 20 Pump (`ERR-03`)**:
   * Verifies a Light Hazard system with total demand $Q_{\text{pump,demand}} = 272\text{ gpm}$ selects a **`300 GPM`** NFPA 20 fire pump (not `500 GPM`).
5. **`GLD-05` — Minimum 7 psi Head Clamp (`NFPA 13 §28.2.4.9.1`)**:
   * Verifies Light Hazard ($d = 0.10\text{ gpm/ft}^2$) at compact spacing $S=10\text{ ft}, L=10\text{ ft}$ ($d \times A_s = 10.0\text{ gpm}$) with $K=5.6$ clamps $q_{1,1}$ up to $5.6\sqrt{7} = 14.8162\text{ gpm}$ at $P_{1,1} = 7.0000\text{ psi}$.
6. **`GLD-06` — Municipal Supply Pass vs. Fail Crossover & Invalid $P_R \ge P_S$ Guard (`GM-19`, `GM-20`)**:
   * Case 6A ($P_S = 85\text{ psi}, P_R = 65\text{ psi}, Q_F = 1000\text{ gpm}$): passes with margin (`firePumpRequired = false`).
   * Case 6B ($P_S = 55\text{ psi}, P_R = 35\text{ psi}, Q_F = 600\text{ gpm}$): fails margin (`firePumpRequired = true`, `isBoosterOnMunicipal = true`, sizes booster pump with municipal residual as suction pressure).
   * Case 6C ($P_S = 50\text{ psi}, P_R = 55\text{ psi}, Q_F = 500\text{ gpm}$): returns `status === 'BLOCK'` with code `MUNICIPAL_PR_GTE_PS`.
7. **`GLD-07` — Hard-Boundary `BLOCK` Matrix (`GM-20`)**:
   * Asserts `status === 'BLOCK'` and `payload === null` for: (a) `STORAGE_OVER_12FT`, (b) `ceilingHeightFt = 32` ($>30\text{ ft}$), (c) `layout = 'gridded'`, (d) `frictionModel = 'darcy-weisbach'`, (e) `hasUnsprinkleredCombustibleConcealedSpace = true`, (f) `pipeMaterialId = 'CPVC_SDR13_5'` combined with `systemType = 'dry'` or `hazardClass = 'EH1'`, (g) $Q_{\text{pump,demand}} > 5000\text{ gpm}$.
8. **`GLD-08` — Published Textbook Benchmark (Tier C Tolerance)**:
   * Tree calculation benchmark from Pat Brock / NFPA 13 Handbook with $f_{\text{fit}} = 1.00$ and exact equivalent lengths injected via the graph hook, verified within $\pm 1.0\%$ flow and $\max(\pm 2.0\%, \pm 1.0\text{ psi})$ pressure.

---

### 4.7 Playwright E2E Acceptance Criteria (`E2E-01` .. `E2E-10` — `L1-GRILL-ME`, GM-23)

All 10 specs must pass across **Chromium Desktop ($1440\times 900$)**, **WebKit Mobile (`iPhone 13`, two-tab layout)**, and **Firefox Desktop** before any Tier 1 release:

| Gate ID | Spec File | Exact Automated Assertion |
| :--- | :--- | :--- |
| **`E2E-01`** | `e2e/01-anti-cockpit-budget.spec.ts` | On cold load, `[data-testid="input-level-1"]` contains **$\le 7$ visible primary control groups (`[data-testid^="l1-control-"]`)** and **0 visible conditional sub-fields (`[data-testid="l1-conditional-field"]`)**; `[data-testid="input-level-2-drawer"]` has `aria-expanded="false"`; checking QR reveals exactly $+1$ conditional field (`Ceiling Height`) and enters `AWAITING_REQUIRED_INPUT` (`'—'` on KPIs) until filled; selecting Municipal reveals $+3$ conditional fields ($P_S, P_R, Q_F$); no hydraulic table cells are visible above the fold. |
| **`E2E-02`** | `e2e/02-zero-button-reactivity.spec.ts` | Asserts zero buttons matching `/calculate|submit|run/i` exist in the DOM. Changing Hazard Class or Elevation updates all 4 KPI cards within **$\le 150\text{ ms}$ (p95)** measured via `performance.mark` / `performance.measure`. |
| **`E2E-03`** | `e2e/03-golden-oh1-parity.spec.ts` | Enters `GLD-01` inputs in SI mode and asserts exact KPI card text (`750 GPM @ 70 PSI` / `2,839 L/min @ 4.83 bar`, `1.0 GPM` / `3.8 L/min` jockey, `175 m³` / `46,250 US Gal`, `100 mm (4 in.)`), then toggles to Imperial and asserts exact Imperial strings. |
| **`E2E-04`** | `e2e/04-unit-roundtrip-determinism.spec.ts` | Toggles `SI → Imperial → SI → Imperial` 10 times after typing decimal inputs and asserts `window.__AFSS_STORE__.getState().lastResult.inputHash` and every node pressure in `hydraulicSteps` remain **byte-identical**. |
| **`E2E-05`** | `e2e/05-guardrail-block-warn.spec.ts` | Triggers each `BLOCK` condition (Storage $>12\text{ ft}$, Ceiling $>30\text{ ft}$, Unsprinklered Concealed Space, CPVC + Dry Pipe, Municipal $P_R \ge P_S$) and asserts KPI numeric values are replaced by `'—'` and `[data-testid="guardrail-banner-block"]` is visible (including on the mobile sticky bar while on the `Inputs` tab). Triggers each `WARN` condition (elevation $18\text{ m} \ge 15\text{ m}$ standpipe warning, OH duration stepped down to $60\text{ min}$, small pipe velocity $> 20\text{ ft/s}$, $L_{\text{run}} < L_{\text{cm}}$, churn pressure $> 175\text{ psi}$) and asserts `[data-testid="guardrail-banner-warn"]` is visible while KPIs remain rendered. |
| **`E2E-06`** | `e2e/06-assumptions-override-disclosure.spec.ts` | Opens Input Level 2, overrides Design Density from $0.15$ to $0.18\text{ gpm/ft}^2$ and Fitting Multiplier from $1.20$ to $1.15$, and asserts `[data-testid="assumptions-strip"]` renders both `[USER OVERRIDE]` pills and increments the drawer header badge count to `2`. Clicking per-field Reset restores `[HEURISTIC]` / `[CODE DEFAULT]`. |
| **`E2E-07`** | `e2e/07-pdf-export-audit.spec.ts` | Clicks `Export PDF Report`, intercepts the browser download stream, parses the PDF text buffer, and verifies presence of: `"PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"`, `"Prepared by / PRC License No."`, all node-by-node table rows, NFPA 13/20/22/RA 9514 citations, and the `"WARNING: OVERRIDES / HEURISTICS ACTIVE"` watermark when a warning is active. |
| **`E2E-08`** | `e2e/08-persistence-json-portability.spec.ts` | Modifies inputs, reloads the page (`page.reload()`), and asserts state is restored from `localStorage`. Exports project `.afss.json`, resets store to defaults, imports the `.afss.json` file, and asserts byte-identical `AFSSResult`. |
| **`E2E-09`** | `e2e/09-a11y-keyboard-ergonomics.spec.ts` | Runs `@axe-core/playwright` across default, L2-expanded, `WARN`, and `BLOCK` states asserting **0 serious or critical violations**. Completes the entire `GLD-01` workflow using only `Tab`, `Shift+Tab`, `Arrow` keys, `Space`, and `Enter`. On mobile (`iPhone 13`), verifies the bottom two-tab switcher (`Inputs` \| `Verdict`) and sticky verdict summary bar. |
| **`E2E-10`** | `e2e/10-pwa-offline-resilience.spec.ts` | Waits for service worker registration, sets `context.setOffline(true)`, changes inputs across 3 hazard classes, and verifies instant recalculation and PDF generation offline. |

---

## 5. Complete Target Repository File Tree & Governance Map

```text
CTHUGHA/
├── MASTER_PLAN.md                                  # [L1-GRILL-ME] Single source of truth & Decision Ledger (GM-01..GM-28)
├── CODEOWNERS                                      # [L1-GRILL-ME] Path ownership mapped to L0..L3
├── .agents/
│   ├── rules/
│   │   └── governance.md                           # [L1-GRILL-ME] Agent edit-access rules & UNLOCK token protocol
│   └── unlock-token.json                           # [TRANSIENT] Optional local L0/L1 unlock token file (cleared before v1.0.0 tag)
├── .github/
│   └── workflows/
│       └── ci.yml                                  # [L1-GRILL-ME] Runs governance, purity, typecheck, golden, property & E2E gates
├── scripts/                                        # [L1-GRILL-ME] Governance & build verification scripts
│   ├── check-governance.ts                         # Enforces L0/L1 tokens, golden co-modification, & post-v1.0.0 bootstrap lockout
│   └── check-engine-purity.ts                      # AST check ensuring /src/engine/ has zero UI/store imports
├── index.html                                      # [L2-GUARDED] Vite SPA HTML entry point
├── src/
│   ├── main.tsx                                    # [L2-GUARDED] React 19 root mount & PWA service worker registration
│   ├── App.tsx                                     # [L2-GUARDED] Top-level app shell mounting TopBar + SplitWorkspace
│   ├── vite-env.d.ts                               # [L2-GUARDED] Vite TypeScript ambient declarations
│   ├── engine/                                     # [L0-LOCKED] Pure deterministic TypeScript physics engine (US Customary)
│   │   ├── index.ts                                # Pure solve(input: ProjectInput): AFSSResult entry point
│   │   ├── units.ts                                # Exact NIST US <-> SI boundary converters & display rounders
│   │   ├── geometry.ts                             # As, N, Nb, QR reduction (ERR-01), compounded dry/slope area (ERR-05)
│   │   ├── network.ts                              # Idealized end-fed tree synthesizer -> canonical GraphNode[] / GraphEdge[]
│   │   ├── hydraulics.ts                           # Node-to-node Hazen-Williams, K-branch balancing, 7 psi clamp, Darcy hook
│   │   ├── equipment.ts                            # NFPA 20 pump & curve, jockey pump (§4.28), municipal N^1.85, NFPA 22 tank
│   │   └── validator.ts                            # BLOCK/WARN guardrails, velocity audit (20/32/15 ft/s), 175 psi, RIRR triggers
│   ├── data/
│   │   ├── standards/                              # [L0-LOCKED] Authoritative pinned code tables (with edition & clause refs)
│   │   │   ├── nfpa13-2022.json                    # Density/area, hose, durations, max S*L, C-factors, pipe schedules, Le table
│   │   │   ├── nfpa20-2022.json                    # §4.10.1 & Table 4.22(a) rated capacities (25..5000 gpm), suction/discharge sizes
│   │   │   ├── nfpa22-2023.json                    # Effective capacity rules & Tier 2 freeboard/vortex hooks
│   │   │   └── ra9514-rirr-2019.json               # Occupancy mapping, 15m high-rise threshold, standpipe triggers (verified flag)
│   │   └── catalogs/                               # [L1-GRILL-ME] Commercial pipe dimensions & non-code heuristics
│   │       ├── pipes.json                          # ASTM/ASME actual internal diameters & Darcy roughness (Sch 40/10, Galv, CPVC)
│   │       └── heuristics.json                     # Default x1.20 fitting factor, +10 psi valve loss, safety margin defaults
│   ├── schema/                                     # [L1-GRILL-ME] Versioned Zod contracts & Tier 1->4 forward migrations
│   │   ├── afss.schema.ts                          # ProjectInputSchema (v1) & AFSSResultSchema (v1)
│   │   └── migrations/
│   │       ├── index.ts                            # Pure deterministic schema migrator entry point
│   │       └── v1-to-v2.ts                         # Forward migration hook template
│   ├── store/                                      # [L2-GUARDED] Reactive state management
│   │   └── useAFSSStore.ts                         # Zustand store: canonical US ProjectInput, inputReadiness, SI/US projection
│   ├── features/                                   # [L2-GUARDED] Domain-connected UI views
│   │   ├── workspace/
│   │   │   ├── TopBar.tsx                          # Project title, PME/PRC metadata popover, SI/US toggle, PDF & JSON actions
│   │   │   └── SplitWorkspace.tsx                  # Desktop 38%/62% split pane & mobile two-tab + sticky verdict bar container
│   │   ├── inputs/
│   │   │   ├── PrimaryInputsL1.tsx                 # Strictly <= 7 primary control groups + conditional QR ceiling & municipal
│   │   │   ├── EngineeringDefaultsDrawerL2.tsx     # Collapsed accordion with override badge counter
│   │   │   ├── ExpertOverridesL3.tsx               # 4 pipe-group overrides, C override, N2 generator, per-field reset
│   │   │   └── RIRROccupancyHelperModal.tsx        # RA 9514 occupancy picker -> suggested NFPA 13 hazard class
│   │   └── outputs/
│   │       ├── GuardrailBanner.tsx                 # High-contrast BLOCK (red), WARN (amber), and AWAITING_INPUT banner renderer
│   │       ├── ExecutiveVerdictCardsL1.tsx         # 4 KPI cards across Pump & Tank, Municipal Pass, and Municipal Booster states
│   │       ├── SupplyDemandChartL2.tsx             # Recharts + d3 scalePow(1.85) curve with safety margin bracket
│   │       ├── RemoteAreaAndAssumptionsL2.tsx      # Remote area summary strip + [HEURISTIC] / [USER OVERRIDE] pill ledger
│   │       └── EngineeringProofTabsL3.tsx          # Node-by-node table, pipe velocity schedule, code citations tab
│   ├── export/                                     # [L2-GUARDED] Submittal & file portability
│   │   ├── PdfReportDocument.tsx                   # @react-pdf/renderer preliminary calculation sheet + warning watermark
│   │   └── projectJsonIo.ts                        # Lossless .afss.json export/import with Zod validation
│   ├── components/
│   │   └── ui/                                     # [L3-OPEN] Stateless accessible UI primitives (buttons, inputs, badges, tabs)
│   └── styles/                                     # [L3-OPEN] Design tokens & responsive split-screen/mobile layout CSS
├── tests/
│   ├── golden/                                     # [L0-LOCKED] Golden fixtures & Tier A/B/C tolerance assertions (GLD-01..08)
│   ├── property/                                   # [L2-GUARDED] fast-check monotonicity & unit round-trip invariants
│   └── unit/                                       # [L2-GUARDED] Store, schema, migration, and formatter unit tests
├── e2e/                                            # [L1-GRILL-ME] Playwright E2E acceptance gates (E2E-01..10)
├── public/                                         # [L3-OPEN] PWA manifest & static icons
├── docs/                                           # [L3-OPEN] Engineering user guide & BFP RIRR verification checklist
├── package.json                                    # [L2-GUARDED]
├── pnpm-lock.yaml                                  # [L2-GUARDED]
├── tsconfig.json                                   # [L2-GUARDED]
├── vite.config.ts                                  # [L2-GUARDED]
├── vitest.config.ts                                # [L2-GUARDED]
├── playwright.config.ts                            # [L2-GUARDED]
└── biome.json                                      # [L2-GUARDED]
```

---

## 6. Tier 2 Exact-Network & Equipment Specification (`GM-29` .. `GM-36`)

> [!IMPORTANT]
> **Tier 2 Scope Boundary (`UNLOCK L0 BOOTSTRAP-T2 GM-15`)**: Tier 2 implements exact tree-network DAG hydraulics, NFPA 13 Table 28.2.3.1.1 per-segment fittings, manufacturer valve/backflow $\Delta P(Q)$ curves, Darcy-Weisbach antifreeze friction, Velocity Pressure $P_v$, iterative per-segment pipe auto-sizing, NFPA 14 / RA 9514 combined standpipe demand, multi-test municipal lower-envelope supply, pump suction NPSHa vs. NPSHr cavitation verification, NFPA 22 rectangular cistern $L \times W \times H$ & vortex-plate sizing, and Extended Coverage / Residential sprinkler curves. **Strictly excluded from Tier 2**: Tier 3 2.5D top-view interactive drawing canvas & spatial head/wall collision engine, and Tier 4 Hardy Cross gridded/looped matrix solver, ESFR/CMSA high-piled storage, BOQ, and permit-grade submittal language (`positioningBanner` remains locked to `"PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"`).

### 6.1 Tier 2 Engine Architecture & Mathematical Equations (`L0-LOCKED`)

1. **Arbitrary Tree DAG Post-Order Hydraulic Solver (`src/engine/graphSolver.ts`)**:
   * **Topology validation**: Every directed edge `fromNodeId -> toNodeId` flows downstream toward a single root (`RISER_BASE` or `SUPPLY` with out-degree `0`). Every non-root node must have out-degree `1` and the graph must be acyclic; cycles or multi-outgoing looped nodes emit `BLOCK_GRAPH_NOT_A_TREE`.
   * **Exact Fitting Equivalent Length (NFPA 13 §28.2.3.1 & §28.2.3.2)**:
     $$L_{e,\text{adj}} = \sum_{j} n_j \cdot L_{e,\text{Sch40,C120}}(j, D_{\text{nom}}) \cdot \left(\frac{C}{120}\right)^{1.85} \cdot \left(\frac{d_{\text{actual}}}{d_{\text{Sch40}}}\right)^{4.87}$$
     Used whenever an edge specifies explicit `fittings[]` (`fittingLengthSource = 'EXACT_TABLE'`).
   * **Manufacturer Valve & Backflow Assembly $\Delta P(Q)$ (`src/engine/valves.ts`, `GM-30`)**:
     * Piecewise-linear interpolation on `(flowGpm, lossPsi)` breakpoints per `(valveAssemblyId, nominalIn)` from `/src/data/catalogs/valves.json` (clamped at $Q=0 \to 0\text{ psi}$, linear extrapolation along the final slope above max table flow).
     * When `riserValveIds[]` or any graph edge `valveCurveId` is active, exact interpolated valve losses (`source: 'valve-curve'`) automatically replace Tier 1's flat `+10 psi` heuristic allowance (`riserValveAllowancePsi = sum(riserValveLosses)`).
   * **Darcy-Weisbach Antifreeze Solver (`GM-32`, NFPA 13 §28.2.2.1.3)**:
     * Fluid properties $(\rho\text{ [lb/ft}^3],\; \mu\text{ [cP]})$ sourced from `/src/data/catalogs/fluids.json` (`WATER_68F`, `PROPYLENE_GLYCOL_38PCT_20F`, `GLYCERIN_48PCT_20F`, or `CUSTOM`).
     * Segment friction loss: $\Delta P_f = 0.000216 \cdot f \cdot \rho \cdot (L_{\text{straight}} + L_e) \cdot Q^2 / d^5$, where $f$ is solved via laminar $64/\text{Re}$ ($\text{Re} < 2000$) or Colebrook-White iteration ($|\Delta(1/\sqrt{f})| \le 10^{-13}$).
     * Static elevation loss in Darcy mode uses fluid density: $\Delta P_{\text{elev}} = (\rho / 144.0) \cdot (z_{\text{from}} - z_{\text{to}})$ (Hazen-Williams water mode preserves exact `0.433` psi/ft for Tier 1 golden parity).
     * Hard guardrail: if `fluid.antifreezeVolumeGal > 40` and `frictionModel === 'hazen-williams'`, emit `BLOCK_ANTIFREEZE_REQUIRES_DARCY` (NFPA 13 §28.2.2.1.3).
   * **Optional Velocity Pressure $P_v$ (`GM-33`, NFPA 13 §28.2.3)**:
     * When `includeVelocityPressure === true`, velocity pressure $P_v = 0.001123 \, Q^2 / d^4$ is subtracted from total pressure $P_t$ to obtain normal pressure $P_n = P_t - P_v$ feeding sprinkler discharge $q = K\sqrt{P_n}$.
     * At remote leaf head 1: $P_{n,1} = \max(P_{\min}, (q_1/K)^2)$ and $P_{t,1} = P_{n,1} + P_v(q_1, d_1)$.
     * At downstream intermediate heads/junctions: solve $q_u = K_u \sqrt{\max(0.01, P_{t,u} - P_v(Q_{\text{in}} + q_u, d_{\text{out}}))}$ via monotonic bisection/fixed-point to $|\Delta P_n| < 10^{-6}\text{ psi}$.
   * **Junction Balancing**: At any node $v$ with $k \ge 2$ incoming subtrees, $P_{t,v} = \max_i P_{v,\min}^{(i)}$, controlling subtree $i^*$ delivers $Q_{i^*,\min}$, and every non-controlling subtree $i$ scales via $Q_i = K_{\text{sub},i}\sqrt{P_{t,v}}$ (or $\sqrt{P_{n,v}}$ under $P_v$) where $K_{\text{sub},i} = Q_{i,\min}/\sqrt{P_{v,\min}^{(i)}}$.
   * **Legacy Tier 1 Partial Graph Compatibility**: Existing `GLD-08` (`schemaVersion: 1` partial 1-branch fixture where `J_2`/`J_3` have zero incoming branch edges and `sprinklerNodes < totalOperatingHeadsN`) routes cleanly to the Tier 1 `K_branch` replicator so `GLD-08` passes bit-for-bit without relaxation.

2. **Iterative Per-Segment Pipe Auto-Sizer (`src/engine/autoSizer.ts`, `GM-33`)**:
   * Active when `network.kind === 'graph'` and `autoSizeUnlockedEdges === true`.
   * Velocity caps by edge group: `BRANCH <= 20.0 ft/s`, `CROSS_MAIN <= 12.0 ft/s`, `FEED_MAIN <= 10.0 ft/s`, `RISER <= 10.0 ft/s` (respecting material max catalog nominal size, e.g. `3"` for CPVC).
   * Only modifies edges with `isSizeLocked === false`. Uses a monotonic upsize/downsize pass guard (converges in $\le 10$ iterations with no oscillation) and outputs `autoSizerSummary` (`iterations`, `converged`, `resizedEdges[]`).

3. **NFPA 14 (2019) / RA 9514 §10.2.6.6 Combined Standpipe Demand (`src/engine/standpipe.ts`, `GM-31`)**:
   * Standards table stored in `/src/data/standards/nfpa14-2019.json` (`L0-LOCKED`).
   * Class I / III combined standpipe flow:
     $$Q_{\text{sp,raw}} = 500 + 250 \cdot \max(0, N_{\text{sp}} - 1)$$
     capped at $1,000\text{ gpm}$ when `fullySprinklered === true` (NFPA 14 §7.10.1.1.5) or $1,250\text{ gpm}$ when `fullySprinklered === false`.
   * Required standpipe base pressure:
     $$P_{\text{sp,base}} = P_{\text{outlet}} + 0.433 \cdot H_{\text{sp}} + \Delta P_{f,\text{sp}}(Q_{\text{sp,riser}}, D_{\text{sp}}, H_{\text{sp}})$$
     where default $P_{\text{outlet}} = 100\text{ psi}$ (`6.90 bar`), $H_{\text{sp}} = \text{topOutletElevFt} ?? h_{\max}$, and $Q_{\text{sp,riser}} = \min(500, Q_{\text{sp}})$ through the most remote `4"`/`6"` standpipe riser (plus fitting allowance).
   * Combined Governing Demand (NFPA 14 §7.10.1.3.1):
     * `fullySprinklered === true` (default): governing flow $= \max(Q_{\text{sprinkler+hose}}, Q_{\text{sp}})$ and governing pressure $= \max(P_{\text{sprinkler}}, P_{\text{sp,base}})$ (tracked separately with `governsOverSprinkler` flag).
     * `fullySprinklered === false`: combined flow $= Q_{\text{sprinkler}} + Q_{\text{sp}}$ and governing pressure $= \max(P_{\text{sprinkler}}, P_{\text{sp,base}})$.
   * Duration for tank sizing: $t_{\text{tank}} = \max(t_{\text{sprinkler}}, 30\text{ min})$.
   * When `standpipe.enabled === true`, suppresses `WARN_STANDPIPE_NOT_INCLUDED_TIER1`.

4. **Multi-Test Municipal Lower-Envelope, Pump Suction NPSHa vs. NPSHr & NFPA 22 Cistern $L \times W \times H$ (`src/engine/npshAndTank.ts`, `GM-34`)**:
   * **Multi-Test Municipal**: For tests $i = 0 \dots m$, validate $P_{R,i} < P_{S,i}$ (else `BLOCK_MUNICIPAL_PR_GTE_PS`) and evaluate $P_{\text{avail}}(Q) = \min_i \left(P_{S,i} - (P_{S,i} - P_{R,i})(Q/Q_{F,i})^{1.85}\right)$.
   * **NPSHa vs. NPSHr at $Q_{150} = 1.50 \cdot Q_{\text{rated}}$**:
     $$\text{NPSHa}_{\text{ft}} = (P_{\text{atm}} - P_{\text{vapor}}) \times 2.31 + h_{\text{static,ft}} - h_{f,\text{suction,ft}}$$
     where $h_{\text{static,ft}} > 0$ denotes flooded suction head and $h_{\text{static,ft}} < 0$ denotes suction lift, and $h_{f,\text{suction,ft}} = 2.31 \cdot \Delta P_{f,\text{suction}}(Q_{150})$ over `suctionPipeLengthFt` with `suctionNominalIn` (NFPA 13 Hazen-Williams / Darcy).
     Compare against `nfpa20-2022.json` generic `npshrByRatedFlowFt` table (or user `npshRequiredFtOverride`) + `2.0 ft` safety margin:
     * $\text{NPSHa} \le 0 \implies$ `BLOCK_NPSH_NON_POSITIVE`.
     * $\text{NPSHa} < \text{NPSHr} + 2.0\text{ ft} \implies$ `WARN_NPSH_CAVITATION_RISK` (`cavitationRisk = true`).
   * **NFPA 22 Concrete Cistern Auto-Dimensioning**:
     * Given $V_{\text{eff,ft}^3} = V_{\text{eff,gal}} / 7.48051948$, aspect ratio $r = L/W$ (default `2.0`), and effective water depth $H_{\text{eff}}$ (default `3.0 m = 9.84252 ft`):
       $$A_{\text{plan}} = \frac{V_{\text{eff,ft}^3}}{H_{\text{eff}}}, \quad W = \sqrt{\frac{A_{\text{plan}}}{r}}, \quad L = r \cdot W$$
     * Freeboard $H_{\text{fb}} = \max\left(\frac{\text{freeboardPct}}{100} \cdot H_{\text{eff}},\; 1.0\text{ ft}\right)$; vortex/suction dead zone $H_{\text{dead}} = 1.0\text{ ft}$; gross interior height $H_{\text{total}} = H_{\text{eff}} + H_{\text{fb}} + H_{\text{dead}}$; gross volume $V_{\text{gross,gal}} = L \cdot W \cdot H_{\text{total}} \cdot 7.48051948$; anti-vortex plate minimum width $= \max(2 \cdot D_{\text{suction,in}}, 12\text{ in})$ (NFPA 22 §14.2.13).

5. **Extended Coverage (EC) & Residential Sprinkler Curves (`src/engine/geometry.ts`, `GM-35`)**:
   * `EXTENDED_COVERAGE` (NFPA 13 Table 11.2.2.1.2 & §19.2.3.2.5):
     * Permitted for `LH`, `OH1`, `OH2` (`BLOCK_EC_UNSUPPORTED_HAZARD` on `EH1`/`EH2`).
     * Max spacing $S, L \le 20.0\text{ ft}$, max $A_s \le 400\text{ ft}^2$. Minimum operating head count $N = \max(5, \lceil A_d / A_s \rceil)$.
     * Minimum listed per-head flow by hazard & spacing (e.g., LH: 16×16 $\ge 26$, 18×18 $\ge 33$, 20×20 $\ge 40\text{ gpm}$; OH1: 16×16 $\ge 39$, 18×18 $\ge 49$, 20×20 $\ge 60\text{ gpm}$; OH2: 16×16 $\ge 52$, 18×18 $\ge 65$, 20×20 $\ge 80\text{ gpm}$; plus $P_1 \ge 7.0\text{ psi}$).
     * OH EC requires $K \ge 11.2$ (emit `WARN_EC_K_FACTOR_LOW` if $K < 11.2$ in OH or $K < 5.6$ in LH).
   * `RESIDENTIAL` (NFPA 13 §19.4.1 / §19.4.2):
     * Permitted on wet-pipe `LH` dwelling units (`BLOCK_RESIDENTIAL_REQUIRES_WET_LH` otherwise).
     * Designs $N = \min(4, \max(1, N_{\text{comp}}))$ most hydraulically demanding sprinklers in a compartment (default $N_{\text{comp}} = 4$), $q_1 = \max(0.10 \cdot A_s, 13.0\text{ gpm}, K\sqrt{7.0})$, `100 gpm` hose allowance, `30 min` default duration.

### 6.2 Tier 2 Golden Test Suite (`GLD-09` .. `GLD-16` — `L0-LOCKED`)

All 8 Tier 2 golden cases live in `/tests/golden/tier2-golden.spec.ts` (`L0-LOCKED`) and must pass alongside all Tier 1 `GLD-01..GLD-08` tests with zero skipped or relaxed assertions:

1. **`GLD-09` — Arbitrary Asymmetric Tree DAG + Exact Table 28.2.3.1.1 $(C/120)^{1.85}(d/d_{\text{Sch40}})^{4.87}$ Fittings**:
   * Multi-branch asymmetric CPVC / Sch 10 / Copper tree DAG (`schemaVersion: 2`) with distinct head counts and explicit per-edge `ELBOW_90`, `TEE_BRANCH`, `GATE_VALVE` fittings; verifies exact $(C/120)^{1.85}(d_{\text{actual}}/d_{\text{Sch40}})^{4.87}$ adjusted $L_e$ and junction $K_{\text{sub}}$ balancing within Tier B tolerances ($\pm 0.10\text{ psi}$, $\pm 0.10\text{ gpm}$).
2. **`GLD-10` — Manufacturer Backflow (RPZ) & Alarm Check Valve $\Delta P(Q)$ Curve**:
   * Assigns `RPZ_BACKFLOW` + `WET_ALARM_CHECK` on a `4"` riser; verifies interpolated $\Delta P(Q)$ from `valves.json` replaces Tier 1's `+10 psi` heuristic (`assumption.kind === 'CODE_DEFAULT'` / `'valve-curve'`, exact $\pm 0.01\text{ psi}$ match).
3. **`GLD-11` — Darcy-Weisbach Antifreeze (>40 gal) Solver & Guardrail**:
   * (a) `PROPYLENE_GLYCOL_38PCT_20F` (`antifreezeVolumeGal = 65`) with `frictionModel = 'hazen-williams'` returns `status === 'BLOCK'` (`BLOCK_ANTIFREEZE_REQUIRES_DARCY`).
   * (b) Same system with `frictionModel = 'darcy-weisbach'` solves cleanly with higher friction loss than water (`62.4 lb/ft³, 1.0 cP`) and exact fluid static head $\Delta P_{\text{elev}} = (64.8 / 144.0) \cdot h_{\max}$ within Tier A/B tolerances.
4. **`GLD-12` — Optional Velocity Pressure $P_v$ ($P_n = P_t - P_v$, NFPA 13 §28.2.3)**:
   * Solves baseline OH1 tree with `includeVelocityPressure = true`; asserts every branch step satisfies $P_n = P_t - P_v$ to $< 10^{-5}\text{ psi}$, remote head satisfies $P_{n,1} \ge 7.0\text{ psi}$, and total sprinkler flow is strictly lower than the $P_v$-ignored solve.
5. **`GLD-13` — Iterative Per-Segment Pipe Auto-Sizer**:
   * Starts with undersized `1"` unlocked edges (`isSizeLocked = false`) on a high-flow tree DAG (`autoSizeUnlockedEdges = true`) plus 1 locked `2"` edge (`isSizeLocked = true`); verifies convergence in $\le 10$ passes, all unlocked segments meet velocity limits ($\le 20 / 12 / 10\text{ ft/s}$), and the locked edge stays untouched at `2"`.
6. **`GLD-14` — NFPA 14 / RA 9514 Combined Standpipe System**:
   * (a) 2-standpipe fully sprinklered high-rise ($h = 60\text{ ft}$, OH1): $Q_{\text{sp}} = 750\text{ gpm}$ @ $100\text{ psi}$ top outlet + elevation & riser friction $\to$ standpipe governs pressure/pump (`governsOverSprinkler = true`, `WARN_STANDPIPE_NOT_INCLUDED_TIER1` absent).
   * (b) 4-standpipe cap check: fully sprinklered caps at `1,000 gpm`; partially sprinklered caps at `1,250 gpm` and adds sprinkler + standpipe flow.
7. **`GLD-15` — Multi-Test Municipal Lower Envelope, Pump NPSHa vs. NPSHr & NFPA 22 Cistern $L \times W \times H$**:
   * (a) 2 municipal flow tests where test 2 is weaker than test 1: verifies $P_{\text{avail}}(Q) = \min(P_1(Q), P_2(Q))$ governs; invalid second test ($P_{R,2} \ge P_{S,2}$) returns `BLOCK_MUNICIPAL_PR_GTE_PS`.
   * (b) Flooded suction vs. high suction lift: verifies exact $\text{NPSHa}_{\text{ft}}$ formula, triggers `WARN_NPSH_CAVITATION_RISK` when $\text{NPSHa} < \text{NPSHr} + 2.0\text{ ft}$, and `BLOCK_NPSH_NON_POSITIVE` when $\text{NPSHa} \le 0$.
   * (c) Verifies NFPA 22 rectangular cistern $L:W = 2:1$ dimensions, freeboard $\max(10\%, 1\text{ ft})$, $1\text{ ft}$ dead zone, and vortex-plate width $\ge 2D$.
8. **`GLD-16` — Extended Coverage (20×20 ft, 5-Head Min) & Residential (4-Head Compartment)**:
   * (a) EC OH1 $20\times 20\text{ ft}$ ($K=11.2$): $A_s = 400\text{ ft}^2$, $N = \max(5, \lceil 1500/400 \rceil) = 5$ heads, $q_1 \ge 60\text{ gpm}$ (`BLOCK_SPACING_EXCEEDS_NFPA13_MAX` not triggered).
   * (b) Residential wet LH (4-head compartment, $S=16, L=16$): $N = 4$, $q_1 = \max(0.10 \times 256, 13.0) = 25.6\text{ gpm}$, `100 gpm` hose, `30 min` duration; dry-pipe Residential returns `BLOCK_RESIDENTIAL_REQUIRES_WET_LH`.

### 6.3 Tier 2 Playwright E2E Acceptance Criteria (`E2E-11` .. `E2E-14` — `L1-GRILL-ME`)

All 4 new Tier 2 specs run alongside `E2E-01..E2E-10` across Chromium Desktop, WebKit Mobile (`iPhone 13`), and Firefox Desktop:

| Gate ID | Spec File | Exact Automated Assertion |
| :--- | :--- | :--- |
| **`E2E-11`** | `e2e/11-tier2-graph-and-autosizer.spec.ts` | Cold load still passes `E2E-01` anti-cockpit cap; opens L2 $\to$ `"Tier 2 Exact-Network & Equipment Modules"` accordion $\to$ Network DAG sub-tab, clicks `"Seed Graph from Idealized Tree"`, adds an `ELBOW_90` fitting and selects `RPZ_BACKFLOW` valve curve, toggles `"Auto-Size Unlocked Pipes"`, and verifies `EXACT_TABLE` fitting source, `valve-curve` replacement of `+10 psi` heuristic, and instant hydraulic table update. |
| **`E2E-12`** | `e2e/12-tier2-standpipe-and-npsh.spec.ts` | Sets elevation to `18 m` (high-rise), confirms `WARN_STANDPIPE_NOT_INCLUDED_TIER1` appears, then enables NFPA 14 Combined Standpipe (`2` standpipes) and asserts `WARN_STANDPIPE_NOT_INCLUDED_TIER1` clears and Standpipe Demand verdict renders; switches to Suction/NPSH & Cistern sub-tab, verifies NFPA 22 $L \times W \times H$ cistern dimensions render, then enters excessive suction lift (`-6 m`) and asserts `WARN_NPSH_CAVITATION_RISK` / cavitation alert. |
| **`E2E-13`** | `e2e/13-tier2-darcy-pv-ec-residential.spec.ts` | Enables Propylene Glycol antifreeze (`65 gal`) with Hazen-Williams $\to$ asserts `BLOCK_ANTIFREEZE_REQUIRES_DARCY`, switches to Darcy-Weisbach $\to$ asserts `BLOCK` clears and solver updates; toggles Velocity Pressure $P_v$ $\to$ verifies `Pn < Pt` in Output Layer 3; switches to Extended Coverage `20×20 ft` and Residential `4`-head mode and verifies remote head counts (`5` and `4`). |
| **`E2E-14`** | `e2e/14-tier2-v1-migration-and-multimun.spec.ts` | Imports a legacy `schemaVersion: 1` `.afss.json` payload, asserts clean `v1 -> v2` migration and byte-consistent hydraulic output, exports `.afss.json` verifying `schemaVersion: 2`, and adds a weaker second municipal flow test verifying lower-envelope pressure governs. |


---

## 7. Tier 3 — 2.5D Interactive Top-View Layout Canvas Specification (`GM-37` .. `GM-42`)

> [!IMPORTANT]
> **Tier 3 Scope Boundary (`UNLOCK L0 BOOTSTRAP-T3 GM-15`)**: Tier 3 implements the interactive native React SVG 2.5D top-view layout canvas (`{x, y, z}` nodes), automatic 3D Euclidean length & elevation head synchronization with vertical riser/drop badges (`↑ +...` / `↓ -...`), Automatic Node-Angle Elbow/Tee & Diameter-Change Concentric/Eccentric Reducer Detector (`GM-40`), live on-canvas pipe labels / flow arrows / reducer callouts, Real-Time Spatial Red-Flag Engine (`SPATIAL_HEAD_TOO_CLOSE`, `SPATIAL_HEAD_SPACING_EXCEEDS_MAX`, `SPATIAL_WALL_CLEARANCE_TOO_CLOSE`, `SPATIAL_WALL_CLEARANCE_EXCEEDS_HALF_MAX`, `SPATIAL_HEAD_OUTSIDE_BOUNDARY`, `SPATIAL_COVERAGE_AREA_EXCEEDS_MAX`, `SPATIAL_CEILING_HEIGHT_EXCEEDS_CMDA`, `SPATIAL_CEILING_HEIGHT_EXCEEDS_QR`), Full NFPA 13 Sprinkler Recommender Matrix (`GM-41`), visual standpipe landing valve (`STANDPIPE_OUTLET`), pump room (`PUMP_ROOM`), and cistern (`CISTERN`) footprint nodes synced to Dashboard & PDF, and deterministic `v1 -> v2 -> v3` schema migrations. **Strictly excluded from Tier 3**: 3D WebGL/Three.js rendering, Tier 4 Hardy Cross gridded/looped solver, high-piled `> 12 ft` ESFR/CMSA hydraulic solver, BOQ / material take-off, cloud accounts, and permit-grade banner unlock (`positioningBanner` remains `"PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL"`).

### 7.1 Tier 3 Spatial Physics & Recommender Equations (`L0-LOCKED`)

1. **3D Segment Length & Vertical Riser/Drop Sync (`src/engine/spatialDetector.ts`, `GM-38`)**:
   * For every edge $e = (u \to v)$:
     $$L_{3\text{D}} = \sqrt{(x_v - x_u)^2 + (y_v - y_u)^2 + (z_v - z_u)^2}, \quad \Delta z = z_u - z_v$$
   * When `edge.use3DGeometryLength === true`, the solver uses $L_{\text{straight}} = \max(0.01, L_{3\text{D}})$ dynamically. Elevation static head preserves Tier 1–2 behavior ($0.433 \cdot \Delta z$ in Hazen-Williams; $(\rho / 144.0) \cdot \Delta z$ in Darcy-Weisbach). Vertical transitions ($|\Delta z| \ge 0.1\text{ ft}$) populate `canvasEquipmentSummary.riserDropEdges[]` and render `↑` / `↓` badges on canvas.

2. **Automatic Node-Angle & Diameter-Change Detector (`src/engine/spatialDetector.ts`, `GM-40`)**:
   * Unit 3D direction vector along edge $u \to v$: $\hat{\mathbf{d}} = \frac{(x_v - x_u,\, y_v - y_u,\, z_v - z_u)}{L_{3\text{D}}}$.
   * At each node $v$ with 1 incoming edge $e_{\text{in}}$ and 1 outgoing edge $e_{\text{out}}$, deflection angle $\theta = \arccos(\text{clamp}(\hat{\mathbf{d}}_{\text{in}} \cdot \hat{\mathbf{d}}_{\text{out}}, -1, 1)) \times \frac{180}{\pi}$:
     * $\theta < 22.5^\circ$: straight run (no elbow).
     * $22.5^\circ \le \theta \le 67.5^\circ$: `ELBOW_45` assigned to downstream edge $e_{\text{out}}$ when `e_out.autoDetectFittings === true`.
     * $\theta > 67.5^\circ$: `ELBOW_90` assigned to downstream edge $e_{\text{out}}$ when `e_out.autoDetectFittings === true`.
   * At each tree junction node $v$ with incoming edges $e_1, \dots, e_k$ ($k \ge 2$) and outgoing edge $e_{\text{out}}$:
     * Each incoming edge whose deflection relative to $\hat{\mathbf{d}}_{\text{out}}$ is $< 45^\circ$ receives `TEE_THROUGH` on $e_{\text{out}}$ (capped to at most 1 collinear through run per junction, excess treated as `TEE_BRANCH`); each side inlet $\ge 45^\circ$ adds `TEE_BRANCH` to $e_{\text{out}}$.
   * Whenever $D_{\text{nom}}(e_{\text{in}}) \ne D_{\text{nom}}(e_{\text{out}})$, emit a `ReducerCallout` (`fromNominalIn -> toNominalIn`): `"ECCENTRIC"` on horizontal air-trap/suction transitions (connecting `SUPPLY`/`PUMP_ROOM`/`CISTERN` or at $z = 0$ horizontal main entry), otherwise `"CONCENTRIC"`. Add `REDUCER` to $e_{\text{out}}$ when `e_out.autoDetectFittings === true`.

3. **Real-Time Spatial Red-Flag Engine (`src/engine/spatialValidator.ts`)**:
   * Checks active `SPRINKLER` nodes and optional `boundaries[]` polygons:
     * **`SPATIAL_HEAD_TOO_CLOSE`**: Pairwise head-to-head distance $< 6.0\text{ ft}$ (NFPA 13 §10.2.5.4.1 / Cold Soldering rule).
     * **`SPATIAL_HEAD_SPACING_EXCEEDS_MAX`**: Nearest connected/adjacent head distance $> S_{\max}$ ($15\text{ ft}$ LH/OH, $12\text{ ft}$ EH, $20\text{ ft}$ EC/Residential).
     * **`SPATIAL_WALL_CLEARANCE_TOO_CLOSE`**: Minimum wall distance $< 4\text{ in}$ ($0.3333\text{ ft}$, NFPA 13 §10.2.5.2.1).
     * **`SPATIAL_WALL_CLEARANCE_EXCEEDS_HALF_MAX`**: Wall distance $> S_{\max}/2$ (NFPA 13 §10.2.5.1).
     * **`SPATIAL_HEAD_OUTSIDE_BOUNDARY`**: Sprinkler $(x, y)$ lies outside every defined `RoomPolygon` boundary.
     * **`SPATIAL_COVERAGE_AREA_EXCEEDS_MAX`**: Estimated per-head protection area $A_s > A_{s,\max}$.
     * **`SPATIAL_CEILING_HEIGHT_EXCEEDS_CMDA`** / **`SPATIAL_CEILING_HEIGHT_EXCEEDS_QR`**: Room polygon ceiling height $> 30\text{ ft}$ ($> 20\text{ ft}$ when QR active).
   * Any non-empty `spatialViolations[]` triggers `WARN_SPATIAL_RED_FLAGS` (`severity: 'WARN'`), preserving KPI numbers while alerting the engineer on Canvas, Dashboard, and PDF.

4. **Sprinkler Recommender Matrix (`src/engine/sprinklerRecommender.ts`, `GM-41`)**:
   * Populates `sprinklerRecommendation` using NFPA 13 Table 7.2.4.1 ambient temperature ratings ($\le 100^\circ\text{F} \to 155^\circ\text{F}$ `ORDINARY`, $101\text{–}150^\circ\text{F} \to 200^\circ\text{F}$ `INTERMEDIATE`, $151\text{–}225^\circ\text{F} \to 286^\circ\text{F}$ `HIGH`, $> 225^\circ\text{F} \to 360^\circ\text{F}$ `EXTRA_HIGH`), ceiling orientation (`FINISHED_SUSPENDED -> PENDENT`, `EXPOSED_UNOBSTRUCTED` or `dry -> UPRIGHT`, `CORRIDOR_NARROW` on wet LH/OH1 `-> SIDEWALL`), and occupancy/height type + K-factor selection (`LH -> QUICK_RESPONSE K=5.6`, `OH1 -> STANDARD_SPRAY K=5.6`, `OH2 -> STANDARD_SPRAY K=8.0`, `EH1/EH2 -> STANDARD_SPRAY K=8.0/11.2`, `STORAGE_OVER_12FT` or ceiling $> 30\text{ ft} ->$ `CMSA`/`ESFR` with `tier4Advisory: true`).

### 7.2 Tier 3 Golden & Playwright E2E Gates (`GLD-17` .. `GLD-22`, `E2E-15` .. `E2E-18`)

* **`GLD-17`**: 3D Euclidean length $\sqrt{12^2+9^2+20^2} = 25\text{ ft}$ + vertical riser/drop static heads (`Hazen-Williams` & `Darcy`) + `riserDropEdges[]`.
* **`GLD-18`**: Node-angle $90^\circ$ elbow, $45^\circ$ elbow, straight run $< 22.5^\circ$, and `TEE_THROUGH` / `TEE_BRANCH` detector impact on `EXACT_TABLE` hydraulics.
* **`GLD-19`**: Concentric & Eccentric diameter-step reducer detection (`2" -> 1-1/2"`).
* **`GLD-20`**: Real-Time Spatial Red-Flag Engine violations (spacing `< 6 ft` / `> S_max`, wall `< 4 in` / `> S_max/2`, outside boundary, ceiling `> 30 ft` / `> 20 ft`) & zero-violation clean grid.
* **`GLD-21`**: Full Sprinkler Recommender Matrix across hazard, ambient temperature (`95/135/190/260°F`), ceiling construction (`Suspended/Exposed/Corridor`), `Dry`, and `Storage > 12 ft` (`ESFR`/`CMSA` advisory while `solve()` stays `BLOCK`).
* **`GLD-22`**: Visual `STANDPIPE_OUTLET`, `PUMP_ROOM`, and `CISTERN` equipment nodes synced into `canvasEquipmentSummary` alongside live hydraulics.
* **`E2E-15`..`E2E-18`**: Interactive SVG 2.5D canvas & 3D `z` elevation badges (`E2E-15`), live auto-detected fittings & reducer callouts (`E2E-16`), real-time red-flag spacing/wall alerts (`E2E-17`), and Sprinkler Recommender + visual equipment nodes + PDF export + `@axe-core/playwright` (`E2E-18`) across Chromium Desktop, WebKit Mobile (`iPhone 13`), and Firefox Desktop.

---

## 8. Tier 4 — Gridded/Looped Solver & Permit-Grade Submittal Suite Specification (`GM-43` .. `GM-48`)

> [!IMPORTANT]
> **Tier 4 Scope Boundary (`UNLOCK L0 BOOTSTRAP-T4 GM-15`)**: Tier 4 delivers the complete production engineering suite: Newton-Raphson nodal pressure-head matrix solver for gridded/looped pipe networks (`layout = 'gridded'`) with NFPA 13 §28.2.4.4 peaking verification and cost-optimized loop/grid sizing, High-Piled / Rack Storage (`> 12 ft` up to `45 ft` ceiling) CMDA / CMSA / ESFR ceiling-only solver (`GM-44`), Parallel Multi-Pump staging (`> 5000 gpm`), Electric/Diesel drivers, Churn relief valves, Multi-Zone High-Rise PRVs (`GM-45`), Manufacturer $C_v$ valve catalog, Automated BOQ & NFPA 13 Ch. 17–18 Hanger/Seismic Load schedules (`GM-46`), Strict 6-part Permit-Grade Submittal unlock gate (`"PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT"`, `GM-47`), and Local-First Multi-Project Workspace + `CloudSyncAdapter` + Schema v4 migrations (`GM-48`). All Tier 1–3 golden and E2E invariants remain 100% preserved unless explicitly unlocked by Tier 4 mode flags.

### 8.1 Tier 4 Engine Equations & Contracts (`L0-LOCKED`)
1. **Gridded Nodal Matrix Solver (`src/engine/griddedSolver.ts`, `GM-43`)**:
   * Unknown pressure $P_i$ at every non-root node (`SPRINKLER`, `JUNCTION`, `RISER_TOP`, `STANDPIPE_OUTLET`), solving $\sum_{e \ni i} Q_e(P_u, P_v) - q_i(P_i) = 0$ by Newton-Raphson / Global Gradient Jacobian with partial pivoting to $|\Delta P| \le 10^{-5}\text{ psi}$ and $|\sum Q| \le 10^{-4}\text{ gpm}$ (`<= 100` iterations).
   * Supports Hazen-Williams, Darcy-Weisbach, exact adjusted fittings, valve $\Delta P(Q)$ / $C_v$ losses, and Velocity Pressure $P_v$.
   * Verifies NFPA 13 §28.2.4.4 gridded branch-line peaking shifts and reports `maxLoopHeadErrorPsi`, `loopCount`, and optional `costOptimizeGrid` (`estimatedPipeCostIndex`).
2. **High-Piled Storage Ch. 20–23 (`src/engine/storage.ts`, `GM-44`)**:
   * Solves ceiling-only `CMDA`, `CMSA`, and `ESFR` across Class I–IV & Group A Plastics up to `45 ft` ceiling when `storageConfig.enabled === true`.
3. **Multi-Pump Staging, Drivers, Churn Relief & PRV Zones (`src/engine/multiPumpAndPrv.ts`, `GM-45`)**:
   * Splits pump demand across $N_{\text{duty}} \in \{1..4\}$ equal NFPA 20 units (+ standby), sizes electric motor ($\text{BHP}, \text{kW}, \text{FLA}@460\text{V}, \text{LRC}$) and diesel engine ($\text{BHP}, \text{UL-142 fuel } = 1.0\text{ gal/hp}\times 1.05$), churn relief valves (`> 175 psi` / `> 250 psi`), and multi-zone high-rise PRVs capping every zone working pressure $\le 175\text{ psi}$.
4. **BOQ & NFPA 13 Ch. 17–18 Hanger/Seismic Schedule (`src/engine/boqAndHangers.ts`, `GM-46`)**:
   * Aggregates exact sprinkler heads, pipe runs by `(material, nominalIn)` with relative cost weights, fittings, reducers, and valves, plus hanger counts (`12 ft` max for `<= 1-1/4"`, `15 ft` max for `>= 1-1/2"` steel), water-filled pipe dead weight $W_p$, and seismic lateral load $F_{pw} = C_p W_p$.
5. **Strict 6-Part Permit-Grade Gate (`src/engine/permitGate.ts`, `GM-47`)**:
   * Emits `"PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT"` iff: (1) explicit `graph`, (2) zero `HEURISTIC` assumptions, (3) zero `BLOCK` flags & zero `spatialViolations`, (4) PME Name & PRC License entered, (5) `permitSubmittal.ra9514ClausesVerifiedByPme === true`, and (6) if `gridded`, Newton-Raphson converged & peaking verified.

### 8.2 Tier 4 Golden & Playwright E2E Gates (`GLD-23` .. `GLD-30`, `E2E-19` .. `E2E-22`)
* **`GLD-23`**: Gridded `2x3` loop Newton-Raphson convergence (`|ΔP| <= 1e-5 psi`, `|ΣQ| <= 1e-4 gpm`, Kirchhoff loop closure, peaking check) while `idealized-tree + gridded` keeps `BLOCK_GRIDDED_TIER4`.
* **`GLD-24`**: High-piled `> 12 ft` CMDA / CMSA / ESFR storage (`<= 45 ft` ceiling) while unconfigured `STORAGE_OVER_12FT` keeps `BLOCK_STORAGE_OVER_12FT`.
* **`GLD-25`**: Parallel multi-pump (`> 5000 gpm` split into 2–4 pumps + electric/diesel driver + fuel tank + churn relief + PRV zone schedule) while unconfigured `> 5000 gpm` keeps `BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP`.
* **`GLD-26`**: Manufacturer $C_v$ valve loss ($\Delta P = (Q/C_v)^2 \cdot \text{SG}$) & cost-optimized gridded loop pipe sizing.
* **`GLD-27`**: Automated BOQ totals & NFPA 13 Ch. 17–18 hanger/seismic schedule ($F_{pw} = C_p W_p$).
* **`GLD-28`**: Strict 6-part Permit-Grade Submittal unlock verification (locks preliminary on any missing condition; unlocks only when all 6 pass).
* **`GLD-29`**: Gridded Darcy-Weisbach antifreeze + Velocity Pressure $P_v$ matrix convergence.
* **`GLD-30`**: Deterministic `v1 -> v2 -> v3 -> v4` migration & `AFSSResult` hash parity.
* **`E2E-19`..`E2E-22`**: Gridded Newton-Raphson & peaking UI (`E2E-19`), High-Piled ESFR Storage + Multi-Pump/Diesel + High-Rise PRV Zones (`E2E-20`), Zero-dep BOQ CSV/Excel XML/Hanger JSON exports + Local-First Multi-Project Library (`E2E-21`), and Full 6-part Permit-Grade PDF unlock + `@axe-core/playwright` (`E2E-22`) across Chromium Desktop, WebKit Mobile, and Firefox Desktop.
