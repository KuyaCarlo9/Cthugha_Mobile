# CTHUGHA AFSS Calculator — Engineering User Guide & RA 9514 RIRR Verification Checklist

> **PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL (GM-24)**  
> Tier 1 outputs are preliminary feasibility estimates using an idealized end-fed branch and cross-main tree topology with explicit non-code heuristics (`×1.20` fitting equivalent-length multiplier and `+10.0 psi` riser/valve loss allowance). All calculations must be reviewed, signed, and sealed by a licensed Professional Mechanical Engineer (PME) using exact project piping geometry and manufacturer valve/fitting curves before Bureau of Fire Protection (BFP) or Authority Having Jurisdiction (AHJ) permit submittal.

---

## 1. Scope & Pinned Standards (`GM-01`, `GM-02`)

CTHUGHA Tier 1 (**Smart MVP**) provides deterministic, live-reactive hydraulic feasibility calculations for Control Mode Density/Area (CMDA) automatic fire sprinkler systems. It runs 100% client-side in the browser (and offline via PWA service worker caching) using a pure TypeScript physics engine (`/src/engine/`) separated from the React presentation layer.

Pinned standards editions in Tier 1:
- **NFPA 13 (2022)** — *Standard for the Installation of Sprinkler Systems*
- **NFPA 20 (2022)** — *Standard for the Installation of Stationary Pumps for Fire Protection*
- **NFPA 22 (2023)** — *Standard for Water Tanks for Private Fire Protection*
- **RA 9514 RIRR (2019)** — *Revised Implementing Rules and Regulations of the Fire Code of the Philippines of 2008*

---

## 2. The 4-Step Anti-Cockpit Workflow (`GM-18`, `GM-23`)

CTHUGHA uses a **Single-Screen Reactive Split-Workspace** (`38%` left inputs / `62%` right verdict on desktop; two-tab `Inputs` | `Verdict` layout with a persistent sticky verdict/guardrail summary bar on mobile viewports `< 900 px`). There is **no "Calculate" or "Submit" button** — every edit recomputes all hydraulics, equipment selections, curves, and guardrails immediately.

### Step 1 — Set Project Metadata & Display Units (Top Bar)
Located in `TopBar` (`[data-testid="workspace-topbar"]`):
1. **Project Title**: Edit the project name inline (`[data-testid="input-project-title"]`).
2. **PME / PRC License Info**: Click `PME / PRC License Info` (`[data-testid="btn-pme-meta"]`) to open the metadata popover and enter:
   - `Prepared by (Professional Mechanical Engineer)`
   - `PRC License No.`
   These populate the PDF calculation report signature block.
3. **Display Unit System (`SI (Metric)` | `Imperial (US)`)**:
   - Default is **SI (Metric)** (`L/min`, `bar`, `m`, `mm`, `m²`, `mm/min`, `m³`, `m/s`) per Philippine practice (`GM-03`).
   - Internally, `useAFSSStore` stores `ProjectInput` canonically in **US Customary** floats (`gpm`, `psi`, `ft`, `in`, `ft²`, `gpm/ft²`, `gal`, `min`, `ft/s`). Toggling between `SI (Metric)` and `Imperial (US)` is a pure view projection that never mutates the underlying canonical `ProjectInput` or `inputHash`.
4. **Portability (`Export .afss.json` / `Import .afss.json`)**:
   - Work auto-persists to browser `localStorage` (`cthugha_afss_project_v1`).
   - Use `.afss.json` export/import to share or archive versioned (`schemaVersion: 1`) project files validated through `ProjectInputSchema`.

### Step 2 — Enter Primary Design Drivers (Input Level 1)
Input Level 1 (`[data-testid="input-level-1"]`) is capped at **7 primary control groups** (`[data-testid^="l1-control-"]`):
1. **`l1-control-1` — Occupancy / Hazard Class**:
   - Select `LH`, `OH1` (default), `OH2`, `EH1`, `EH2`, or `STORAGE_OVER_12FT` (triggers a hard `BLOCK`).
   - Or choose `"Browse RA 9514 Philippine Occupancy Guide..."` to open the `RIRROccupancyHelperModal`, search by Philippine occupancy division, and apply its recommended NFPA 13 hazard class.
2. **`l1-control-2` — System Pipe Type**:
   - Choose `Wet Pipe` (default) or `Dry Pipe`.
   - Selecting `Dry Pipe` applies a `+30%` remote area multiplier, drops steel $C$-factor from `120` to `100` (unless `Listed 98% Nitrogen Generator` is enabled in Level 3), and disables Quick-Response reduction (`NFPA 13 §19.2.3.2.3.1`).
3. **`l1-control-3` — Quick-Response (QR) Sprinklers**:
   - Eligible on `Wet Pipe` + `LH`, `OH1`, or `OH2`.
   - When checked, reveals one required inline sub-field: **Ceiling Height** (`[data-testid="input-qr-ceiling-height"]`). Until entered, the store enters `AWAITING_REQUIRED_INPUT` and KPI cards display `'—'` instead of guessing a silent default (`GM-26`).
4. **`l1-control-4` — Sloped Ceiling (`> 2:12` pitch / `9.5°`)**:
   - Applies a multiplicative `+30%` remote area increase (`NFPA 13 §19.2.3.2.4`, `§19.2.3.2.7`).
5. **`l1-control-5` — Highest Sprinkler Elevation ($h_{\max}$)**:
   - Elevation of the highest sprinkler branch above the pump centerline / riser base (`12.00 m` / `39.37 ft` default).
   - Values $\ge 15.0\text{ m}$ ($49.21\text{ ft}$) trigger the RA 9514 high-rise standpipe exclusion `WARN` banner (`GM-07`).
6. **`l1-control-6` — Riser-to-Remote-Area Main Run ($L_{\text{run}}$)**:
   - Total horizontal main run from system riser top $R_{\text{top}}$ to the most remote cross-main junction $J_1$ (`55.00 m` / `180.45 ft` default).
   - If $L_{\text{run}} \le L_{\text{cm}}$, the feed main length is `0` and `WARN_MAIN_RUN_SHORTER_THAN_CROSS_MAIN` is raised.
7. **`l1-control-7` — Water Supply Mode**:
   - **`Size Fire Pump & Cistern`** (`PUMP_AND_TANK`, default): Sizes an NFPA 20 centrifugal fire pump, jockey pump, and NFPA 22 effective cistern volume.
   - **`Municipal Supply`** (`MUNICIPAL`): Reveals 3 required inline hydrant flow-test fields — **Static Pressure ($P_S$)**, **Residual Pressure ($P_R$)**, and **Test Flow ($Q_F$)**. Evaluates whether city supply clears system demand + safety margin with $\ge 20\text{ psi}$ residual; if insufficient, automatically falls back to sizing a booster fire pump (`WARN_MUN_BOOSTER_FALLBACK`).

### Step 3 — Refine Defaults & Expert Overrides (Input Levels 2 & 3, Optional)
1. **Input Level 2 (`Advanced Engineering Defaults` Drawer, collapsed by default)**:
   - Displays an active override badge count (`[data-testid="l2-override-badge"]`).
   - Allows editing and per-field resetting of:
     - Sprinkler $K$-Factor (`5.6`, `8.0`, `11.2`, `14.0`, `16.8` $\text{gpm/psi}^{0.5}$)
     - Sprinkler Spacing ($S$ along branch, $L$ between branches)
     - Ceiling Height (single-source synced with Level 1 when QR is active)
     - Building Storeys ($\ge 4$ triggers RA 9514 standpipe `WARN`)
     - Pipe Material & Schedule (`Black Steel Sch 40`, `Black Steel Sch 10`, `Galvanized Steel Sch 40`, `CPVC SDR 13.5`)
     - Code Overrides (`Design Density`, `Base Design Area`, `Total Hose Allowance`, `Water Supply Duration`) — modifying these emits `WARN_MANUAL_CODE_OVERRIDE_ACTIVE`
     - Inside Hose Allowance (`0`, `50`, or `100 gpm`) & `Fire Pump Feeds Outside Hose / Yard Hydrants` toggle (default `ON` for Philippine dedicated cistern practice)
     - Safety Margin Mode (`Auto: max(10 psi, 10% Demand)` vs. `Fixed Custom Margin`)
     - Non-code Heuristics (`Fitting Multiplier`, `Riser / Valve Loss`)
     - `Min Suction Pressure` & `Allowable Leakage` (gal/10 min or L/10 min)
     - `Unsprinklered Combustible Concealed Space` checkbox (triggers `BLOCK_CONCEALED_SPACE_3000FT2` in Tier 1)
2. **Input Level 3 (`Expert Overrides`, nested inside Level 2)**:
   - Nominal Pipe Size Overrides for all 4 pipe groups (`Branch Line`, `Cross Main`, `Feed Main`, `System Riser`) with CPVC capped at `3"` (`DN80`).
   - Custom Hazen-Williams $C$-Factor override (`60–160`).
   - `Listed 98% Nitrogen Generator` checkbox (restores $C = 120$ on Dry Steel systems per `NFPA 13 Table 28.2.4.8.1`).
   - Advisory Velocity Caution (`20.0 ft/s` / `6.10 m/s`) and Critical (`32.0 ft/s` / `9.75 m/s`) thresholds.

### Step 4 — Inspect Verdict, Guardrails, Hydraulic Proof & Export PDF (Output Layers 1–3)
1. **Output Layer 1 (`GuardrailBanner` + `ExecutiveVerdictCardsL1`)**:
   - **Guardrail Banner**: Neutral info when awaiting required inputs, amber `WARN` (numbers remain visible), or red `BLOCK` (numerical KPIs replaced with `'—'` plus remediation).
   - **4 KPI Verdict Cards** (simultaneous primary + alternate unit display):
     - Card 1: **Fire Pump Verdict** (or `MUNICIPAL SUPPLY ADEQUATE` / `BOOSTER PUMP`)
     - Card 2: **Jockey Pump & Pressure Switch Settings** (`Stop`, `Jockey Start`, `Fire Pump Start`, and `1%` advisory note)
     - Card 3: **Water Storage Cistern — Effective Volume** (or direct city supply advisory equivalent volume)
     - Card 4: **Main Riser & Feed Nominal Size** with velocity check
2. **Output Layer 2 (`SupplyDemandChartL2` + `RemoteAreaAndAssumptionsL2`)**:
   - Interactive **$N^{1.85}$ Supply vs. Demand Graph** (`d3.scalePow().exponent(1.85)` horizontal flow axis) showing System Demand Curve, NFPA 20 Pump / Municipal Supply Curve, and Safety Margin cushion.
   - **Controlling Remote Area Summary** ($A_{d0}$, modifiers, $A_d$, $N$, $N_b$, $n_{\text{br}}$, remote head $q_1, P_1$).
   - **Assumptions, Heuristics & Overrides Strip** (`[data-testid="assumptions-strip"]`) tagging every active parameter `[CODE DEFAULT]`, `[HEURISTIC]`, or `[USER OVERRIDE]`.
3. **Output Layer 3 (`EngineeringProofTabsL3` + PDF Export)**:
   - **Tab 1**: `NFPA 13 Node-by-Node Hydraulic Table` (16 columns from remote head $H_{1,1}$ to riser base $R_{\text{base}}$).
   - **Tab 2**: `Pipe Sizing Schedule & Velocity Audit` (including NFPA 20 Table 4.22(a) pump suction at $150\%$ flow and discharge headers).
   - **Tab 3**: `Authoritative Code Citations & Audit Trail` (`engineVersion`, `standardsEditionHash`, `inputHash`, and `verified` status per standard).
   - **Export PDF Report**: Click `Export PDF Report` (`[data-testid="btn-export-pdf"]`) to generate a client-side PDF offline or online, including the permanent preliminary banner, PME signature block, full tables, and conditional `"WARNING: OVERRIDES / HEURISTICS ACTIVE"` watermark whenever any `WARN` flag is active.

---

## 3. Authoritative Engineering Formulas (`/src/engine/`)

All internal calculations run in **canonical US Customary double precision** (`gpm`, `psi`, `ft`, `in`, `ft²`, `gpm/ft²`, `gal`, `min`, `ft/s`).

### 3.1 Unit Conversions & Display Rounding (`src/engine/units.ts`)
Derived algebraically from 4 exact NIST base constants:
- $\text{FT\_TO\_M} = 0.3048$ (exact)
- $\text{IN\_TO\_MM} = 25.4$ (exact)
- $\text{GAL\_TO\_L} = 3.785411784$ (exact)
- $\text{PSI\_TO\_BAR} = \dfrac{0.45359237 \times 9.80665}{0.0254^2 \times 100000} = 0.06894757293168361$
- Derived compound ratios:
  - $\text{FT2\_TO\_M2} = 0.3048^2 = 0.09290304$
  - $\text{GPM\_PER\_FT2\_TO\_MM\_PER\_MIN} = \text{GAL\_TO\_L} / \text{FT2\_TO\_M2} = 40.74583333333333$
  - $K_{\text{US}} \to K_{\text{metric}} = \text{GAL\_TO\_L} / \sqrt{\text{PSI\_TO\_BAR}} = 14.416294257371694$
- Tank display rounding (`GM-27`):
  - SI: $\lceil V_{\text{gal}} \times 0.003785411784 \rceil$ (nearest $1\text{ m}^3$ upward)
  - US: $\lceil V_{\text{gal}} / 250 \rceil \times 250$ (nearest $250\text{ US Gal}$ upward)

### 3.2 Stage 1 — Remote Area & Sprinkler Count Geometry (`src/engine/geometry.ts`)
1. **Per-Head Coverage & Bounds (`NFPA 13 Tables 10.2.4.2.1(a)–(c)`)**:
   $$A_s = S \times L$$
   Defaults (`GM-27`): LH $15\times 15\text{ ft}$ ($225\text{ ft}^2$), OH1/OH2 $13\times 10\text{ ft}$ ($130\text{ ft}^2$), EH1/EH2 $10\times 10\text{ ft}$ ($100\text{ ft}^2$).
2. **Quick-Response (QR) Reduction (`NFPA 13 §19.2.3.2.3.1 & Fig. 19.2.3.2.3.1`, `ERR-01`)**:
   Eligible only when `systemType === 'wet'` and `hazardClass` $\in \{\text{LH}, \text{OH1}, \text{OH2}\}$ and $h_{\text{ceil,ft}} \le 20.0\text{ ft}$:
   $$y = \begin{cases} 40.0\% & \text{if } h_{\text{ceil,ft}} \le 10.0 \\ 55.0 - 1.5 \cdot h_{\text{ceil,ft}} & \text{if } 10.0 < h_{\text{ceil,ft}} \le 20.0 \\ 0.0\% & \text{if } h_{\text{ceil,ft}} > 20.0 \text{ or ineligible} \end{cases}$$
3. **Compounded Design Area (`NFPA 13 §19.2.3.2.2, §19.2.3.2.4, §19.2.3.2.7`, `ERR-05`)**:
   $$A_d = A_{d0} \times (\text{dry} ? 1.30 : 1.00) \times (\text{sloped} > 2:12 ? 1.30 : 1.00) \times \left(1.00 - \frac{y}{100.0}\right)$$
4. **Operating Sprinklers & Branch Count (`NFPA 13 §28.2.4.2.1`, `ERR-02`)**:
   $$N = \left\lceil \frac{A_d}{A_s} \right\rceil, \quad N_b = \left\lceil \frac{1.2 \sqrt{A_d}}{S} \right\rceil, \quad n_{\text{br}} = \left\lceil \frac{N}{N_b} \right\rceil$$
   The last active branch line carries $N_{\text{last}} = N - (n_{\text{br}} - 1) N_b$ heads.
5. **Most Remote Head Initialization (`NFPA 13 §28.2.4.9.1`)**:
   $$q_{1,1} = \max\left(d_{\text{design}} \cdot A_s,\; K\sqrt{7.0}\right), \quad P_{1,1} = \left(\frac{q_{1,1}}{K}\right)^2 \ge 7.0\text{ psi}$$

### 3.3 Stage 2 & 3 — Network Seeding & Node-to-Node Hydraulics (`src/engine/network.ts`, `src/engine/hydraulics.ts`)
1. **Pipe Nominal Size Seeding (`GM-12`, when Level 3 overrides are unset)**:
   - **Branch Lines**:
     - `LH`: `1"` (1–2 heads), `1-1/4"` (3), `1-1/2"` (4–5), `2"` (6–10), `2-1/2"` (11–30).
     - `OH1` / `OH2`: `1"` (1–2 heads), `1-1/4"` (3), `1-1/2"` (4–5), `2"` (6–10), `2-1/2"` (11–20), `3"` (21–40).
     - `EH1` / `EH2` or overflow: smallest catalog size achieving $V \le 20.0\text{ ft/s}$.
   - **Cross Main**: Smallest catalog size $\ge 1\text{-}1/2\text{"}$ with $V \le 12.0\text{ ft/s}$ (CPVC capped at `3"`).
   - **Feed Main & System Riser**: Smallest catalog size $\ge 2\text{"}$ with $V \le 10.0\text{ ft/s}$ (CPVC capped at `3"`).
2. **Hazen-Williams Friction Loss (`NFPA 13 §28.2.2.1.1`)**:
   $$p = \frac{4.52 \cdot Q^{1.85}}{C^{1.85} \cdot d^{4.87}}\;\text{(psi/ft)}, \quad P_f = p \cdot (L_{\text{straight}} + L_e)$$
   In Tier 1 heuristic mode, $L_e = (f_{\text{fit}} - 1.0) \cdot L_{\text{straight}}$ (default $f_{\text{fit}} = 1.20 \implies L_t = 1.20 L_{\text{straight}}$).
   *(Hazen-Williams $C$ per `NFPA 13 Table 28.2.4.8.1`: Steel wet = `120`, Steel dry = `100` or `120` with 98% $\text{N}_2$ generator, CPVC = `150`.)*
3. **Elevation, Velocity & Velocity Pressure**:
   $$P_e = 0.433 \cdot (z_{\text{upstream}} - z_{\text{downstream}})\;\text{(psi)}, \quad V = \frac{0.4085 \cdot Q}{d^2}\;\text{(ft/s)}, \quad P_v = \frac{0.001123 \cdot Q^2}{d^4}\;\text{(psi)}$$
4. **Branch-Line $K$-Factor Balancing**:
   Walking remote branch $b = 1$ ($N_b$ heads spaced at $S$, plus starter segment $S/2$ to $J_1$) determines $Q_{b,1}$ and $P_{J_1}$, giving:
   $$K_{\text{branch}}(N_b) = \frac{Q_{b,1}}{\sqrt{P_{J_1}}}$$
   Each downstream cross-main junction $J_b \to J_{b+1}$ (length $L$, total $L_{\text{cm}} = (n_{\text{br}} - 1)L$) adds branch flow $Q_{b+1} = K_{\text{branch}}(m_{b+1}) \sqrt{P_{J_{b+1}}}$.
5. **Feed Main, Riser & Valve Summation**:
   $$L_{\text{fm}} = \max(0, L_{\text{run}} - L_{\text{cm}})$$
   $$P_{\text{demand}} = P_{J_{n_{\text{br}}}} + \Delta P_{\text{fm}} + \Delta P_{\text{riser,f}} + 0.433 \cdot h_{\max} + P_{\text{valve}}$$

### 3.4 Stage 4 — Hose Accounting, Municipal Curve, Fire Pump, Jockey & Tank (`src/engine/equipment.ts`)
1. **Hose Stream Split (`GM-08`, `NFPA 13 §19.2.3.1.5.1`)**:
   - Defaults (`NFPA 13 Table 19.2.3.1.2`): LH `100 gpm` (30 min), OH `250 gpm` (90 min), EH `500 gpm` (120 min).
   - $Q_{\text{hose,in,eff}} = \min(Q_{\text{hose,in}}, Q_{\text{hose,total}})$, $Q_{\text{hose,out}} = \max(0, Q_{\text{hose,total}} - Q_{\text{hose,in,eff}})$
   - $Q_{\text{riser,base}} = Q_{\text{sprinkler}} + Q_{\text{hose,in,eff}}$
   - $Q_{\text{pump,demand}} = Q_{\text{sprinkler}} + Q_{\text{hose,in,eff}} + (\text{pumpFeedsOutsideHose} ? Q_{\text{hose,out}} : 0)$
   - $Q_{\text{tank,demand}} = Q_{\text{sprinkler}} + Q_{\text{hose,total}}$
2. **Municipal Supply $N^{1.85}$ Evaluation (`GM-19`)**:
   $$P_{\text{supply}}(Q) = P_S - (P_S - P_R) \cdot \left(\frac{Q}{Q_F}\right)^{1.85}$$
   Passes iff $P_{\text{supply}}(Q_{\text{tank,demand}}) - P_{\text{demand}} \ge P_{\text{margin}}$ **and** $P_{\text{supply}}(Q_{\text{tank,demand}}) \ge 20.0\text{ psi}$ (`NFPA 20 §4.16.3.4`).
3. **NFPA 20 Fire Pump Selection & Generic Curve (`GM-09`, `ERR-03`)**:
   - Select smallest standard capacity $Q_{\text{rated}} \in \{25, 50, 100, 150, 200, 250, 300, 400, 450, 500, 750, 1000, 1250, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000\}\text{ gpm} \ge Q_{\text{pump,demand}}$.
   - $P_{\text{margin}} = \max(10.0, 0.10 \cdot P_{\text{demand}})$ (or fixed custom margin).
   - $P_{\text{rated}} = \max\left(40.0,\; \left\lceil \frac{\max(0, P_{\text{demand}} + P_{\text{margin}} - P_{\text{suction,min}})}{5.0} \right\rceil \times 5.0\right)\text{ psi}$.
   - Generic curve ($a = \ln(2.75)/\ln(1.5) \approx 2.4949545$):
     $$P_{\text{pump}}(Q) = \begin{cases} P_{\text{suction,min}} + P_{\text{rated}}\left[1.20 - 0.20\left(\dfrac{Q}{Q_{\text{rated}}}\right)^{1.85}\right] & 0 \le Q \le Q_{\text{rated}} \\[6pt] P_{\text{suction,min}} + P_{\text{rated}}\left[1.20 - 0.20\left(\dfrac{Q}{Q_{\text{rated}}}\right)^{a}\right] & Q_{\text{rated}} < Q \le 1.50 Q_{\text{rated}} \end{cases}$$
4. **Jockey Pump & Pressure Settings (`GM-10`, `NFPA 20 §4.28 / Annex A.4.28 & A.14.2.6`)**:
   $$Q_{\text{jockey}} = \min\left(0.95 \cdot K\sqrt{7.0},\; \max\left(1.0,\; \frac{Q_{\text{leak,10min}}}{10.0}\right)\right)\;\text{gpm}$$
   $$P_{\text{jockey,stop}} = 1.20 P_{\text{rated}} + P_{\text{suction,static}}, \quad P_{\text{jockey,start}} = P_{\text{jockey,stop}} - 10.0\text{ psi}, \quad P_{\text{fp,start}} = P_{\text{jockey,start}} - 5.0\text{ psi}$$
5. **Water Tank Effective Volume (`NFPA 22 Chapter 4`)**:
   $$V_{\text{eff,gal}} = Q_{\text{tank,demand}} \times t_{\text{duration,min}}$$

### 3.5 Guarded Source Transcript Errata (`ERR-01`..`ERR-06`, `GM-05`)
CTHUGHA explicitly rejects and tests against these historical transcript errors:
- **`ERR-01`**: Rejects $y = -\frac{2}{3}x + 55$ (`41.67%` at $20\text{ ft}$); enforces $y = 55 - 1.5h$ capped at $40\%$ ($\le 10\text{ ft}$) and $25\%$ ($20\text{ ft}$).
- **`ERR-02`**: Enforces $N_b = \lceil 1.2\sqrt{A_d} / S \rceil$ (never omitting the square root).
- **`ERR-03`**: Includes all NFPA 20 intermediate pump sizes (`100, 150, 200, 300, 400, 450 gpm`).
- **`ERR-04`**: Uses `130 ft²` OH max protection area (`13 × 10 ft` default) and `90 min` upper-bound OH duration.
- **`ERR-05`**: Compounds dry-pipe (`×1.30`) and sloped ceiling (`×1.30` $\to$ `×1.69`) multiplicatively, while blocking QR reduction on dry systems.
- **`ERR-06`**: Distinguishes non-code engineering heuristics (`×1.20` fittings, `+10 psi` valve loss, `20 ft/s` branch velocity, `1%` jockey cross-check) from NFPA code mandates.

---

## 4. Explicit Non-Code Heuristics & Guardrails Disclosure (`GM-04`, `GM-20`)

Every heuristic active in Tier 1 is stored in `/src/data/catalogs/heuristics.json` (`source: "heuristic"`) and disclosed in Output Layer 2 and the PDF calculation sheet:

| Heuristic / Assumption | Tier 1 Default | Allowed Override Range | Engineering Rationale & Disclosure |
| :--- | :--- | :--- | :--- |
| **Fitting Equivalent-Length Multiplier** | `×1.20` (`+20%` straight length) | `1.00` – `2.00` (Level 2) | Preliminary allowance for elbows, tees, and reducers in lieu of Tier 2 per-fitting `NFPA 13 Table 28.2.3.1.1` take-offs. |
| **Riser & Valve Assembly Loss Allowance** | `+10.0 psi` (`0.69 bar`) | `0.0` – `50.0 psi` (Level 2) | Preliminary allowance for alarm/check valve, control gate valves, and backflow preventer losses in lieu of Tier 2 manufacturer $\Delta P(Q)$ curves. |
| **Hydraulic Safety Margin Cushion** | `max(10.0 psi, 10% of P_demand)` | `0.0` – `100.0 psi` fixed (Level 2) | Preliminary pump/supply cushion above calculated riser-base demand pressure (`GM-09`). |
| **Network Topology Model** | End-fed branch & end-fed cross main | Fixed in Tier 1 | Conservative tree topology; excludes looped/gridded flow splitting (`GM-12`). |
| **Main & Riser Velocity Seeding** | Cross main $\le 12\text{ ft/s}$; Feed/Riser $\le 10\text{ ft/s}$ | Per-group nominal override (Level 3) | Preliminary sizing targets to keep friction gradients reasonable prior to detailed layout (`GM-12`). |
| **Pipe Velocity Advisories** | Caution `> 20.0 ft/s` (`6.10 m/s`), Critical `> 32.0 ft/s` (`9.75 m/s`) | Caution `< Critical` (Level 3) | Industry hydraulic velocity limits (distinct from NFPA 20 §4.16.3.2 code suction limit of `15.0 ft/s` at `150%` flow) (`GM-11`). |
| **Pump Feeds Outside Hose / Yard Hydrants** | `ON (true)` | Toggleable (Level 2) | Reflects Philippine dedicated fire cistern & yard hydrant practice (`GM-08`). |
| **Static Suction Pressure (Pump & Tank)** | `0.0 psi` (`0.00 bar`) | `-5.0` – `150.0 psi` (Level 2) | Assumes flooded suction at ground cistern level with zero static lift credit (`GM-27`). |
| **Jockey 1% Advisory Cross-Check** | `0.01 × Q_rated` | Advisory display only | Shown alongside the NFPA 20 §4.28 leakage-based jockey sizing (`< K√7`) as a cross-check note (`GM-10`). |

### Hard-Boundary Guardrail Summary (`src/engine/validator.ts`)
- **`BLOCK` Conditions (Suppresses numerical KPIs, renders `'—'`)**:
  - `BLOCK_STORAGE_OVER_12FT`: High-piled storage `> 12 ft (3.66 m)` (requires Tier 4 CMDA/CMSA/ESFR).
  - `BLOCK_CEILING_OVER_30FT`: Ceiling height `> 30.0 ft (9.14 m)`.
  - `BLOCK_GRIDDED_TIER4`: Gridded/looped layout selected in Tier 1.
  - `BLOCK_DARCY_TIER2`: Darcy-Weisbach antifreeze model selected in Tier 1.
  - `BLOCK_CONCEALED_SPACE_3000FT2`: Unsprinklered combustible concealed space (`NFPA 13 §19.2.3.1.5.2`).
  - `BLOCK_CPVC_PROHIBITED_DRY_OR_EH`: CPVC SDR 13.5 combined with Dry Pipe or `EH1`/`EH2`.
  - `BLOCK_MUNICIPAL_PR_GTE_PS`: Municipal hydrant residual pressure $P_R \ge$ static pressure $P_S$.
  - `BLOCK_QR_MISSING_CEILING_HEIGHT`: QR checked on eligible Wet LH/OH without ceiling height.
  - `BLOCK_SPACING_EXCEEDS_NFPA13_MAX`: $S > S_{\max}$, $L > S_{\max}$, or $S \times L > A_{s,\max}$.
  - `BLOCK_INVALID_VELOCITY_THRESHOLDS`: Velocity caution $\ge$ velocity critical.
  - `BLOCK_DEMAND_EXCEEDS_SINGLE_NFPA20_PUMP`: $Q_{\text{pump,demand}} > 5000\text{ gpm}$.
- **`WARN` Conditions (Renders KPIs + amber banner + PDF diagonal watermark)**:
  - `WARN_VELOCITY_CAUTION_20FPS` / `WARN_VELOCITY_CRITICAL_32FPS`
  - `WARN_SUCTION_VELOCITY_OVER_15FPS` (`NFPA 20 §4.16.3.2`)
  - `WARN_DURATION_LOWER_BOUND_SUPERVISION` (`NFPA 13 §19.2.3.1.2.1`)
  - `WARN_STANDPIPE_NOT_INCLUDED_TIER1` ($h_{\max} \ge 15.0\text{ m}$ or `buildingStoreys >= 4`)
  - `WARN_CPVC_ORDINARY_HAZARD_LISTING`
  - `WARN_PRESSURE_EXCEEDS_175_PSI` / `WARN_PRESSURE_EXCEEDS_250_PSI`
  - `WARN_MAIN_RUN_SHORTER_THAN_CROSS_MAIN`
  - `WARN_INSIDE_HOSE_CLAMPED_TO_TOTAL`
  - `WARN_MUN_BOOSTER_FALLBACK` / `WARN_MUN_RESIDUAL_BELOW_20PSI`
  - `WARN_MANUAL_CODE_OVERRIDE_ACTIVE`

---

## 5. RA 9514 RIRR (2019) Rule 10 Division 6 & Division 20 Verification Checklist (`GM-22`)

> [!IMPORTANT]
> **Hardcopy Verification Notice (`verified: false`)**: In `/src/data/standards/ra9514-rirr-2019.json`, `verified` is currently `false` for all Philippine Fire Code clauses and occupancy mappings. Per **GM-22**, the PME **must verify every applicable clause below against their official printed BFP RA 9514 RIRR (2019) copy** before relying on any occupancy classification, duration, or threshold for formal design or BFP Fire Safety Evaluation Clearance (FSEC) submittal.

### 5.1 Statutory & Rule 10 Division 6 / Division 20 Verification Matrix

| Check | Code Reference (Stored) | Rule / Threshold Implemented in CTHUGHA | Verification Task Against Printed RA 9514 RIRR (2019) | Status |
| :-: | :--- | :--- | :--- | :---: |
| [ ] | **Rule 3 & Rule 10 Division 20** | **High-Rise Threshold**: Buildings with topmost floor / highest sprinkler elevation $\ge 15.0\text{ m}$ ($49.21\text{ ft}$) trigger high-rise provisions (`highRiseThresholdM: 15.0`). | Confirm exact definition of "High-Rise Building" ($15\text{ m}$ measured from lowest level of fire department vehicle access to floor of highest occupiable storey) and special fire pump / reserve tank rules under Division 20. | `verified: false` |
| [ ] | **Rule 10 Division 6 §10.2.6.6** | **Wet / Combination Standpipe Trigger**: Storeys $\ge 4$ (`standpipeStoreyThreshold: 4`) or elevation $\ge 15.0\text{ m}$ emits `WARN_STANDPIPE_NOT_INCLUDED_TIER1`. | Verify storey/height/occupancy triggers for Class I / II / III standpipes, minimum $500\text{ gpm}$ ($1,893\text{ L/min}$) first riser + $250\text{ gpm}$ ($946\text{ L/min}$) each additional riser @ $100\text{ psi}$ ($6.9\text{ bar}$) residual, and whether combined AFSS/standpipe demand governs pump & cistern sizing. | `verified: false` |
| [ ] | **Rule 10 Division 6 §10.2.6.7** | **Automatic Fire Sprinkler System (AFSS) & Water Supply Reserve**: Enforces $\max(\text{NFPA 13}, \text{RA 9514 RIRR})$ water supply duration and reserve volume (`GM-06`, `GM-22`). | Confirm mandatory AFSS occupancy area/height/occupant-load thresholds, minimum dedicated fire reserve duration (e.g., 30 / 60 / 90 / 120 min), and whether BFP requires dedicated on-site cistern even when municipal hydrant flow test passes. | `verified: false` |
| [ ] | **Rule 10 Division 6 §10.2.6.7** | **Reduced Duration Supervision**: Stepping OH duration from `90 min` to `60 min` or EH from `120 min` to `90 min` emits `WARN_DURATION_LOWER_BOUND_SUPERVISION`. | Confirm local BFP / AHJ acceptance criteria for constantly attended waterflow alarm supervision (Central Station / Proprietary Supervising Station) before using lower-bound NFPA 13 durations. | `verified: false` |
| [ ] | **Rule 10 Division 6** | **Fire Pump & Yard Hydrant Practice**: Defaults `pumpFeedsOutsideHose = true` so pump capacity covers combined sprinkler + inside + outside hose demand (`GM-08`). | Verify whether project site includes yard hydrants or FDC/siamese connections fed by the fire pump or directly by municipal supply/BFP pumper. | `verified: false` |

### 5.2 RA 9514 RIRR (2019) Occupancy-to-NFPA 13 Mapping Audit (`ra9514-rirr-2019.json`)

| Check | RIRR Clause | Occupancy Division Label (`code`) | Recommended NFPA 13 Class | Default Min Duration | Verified vs. Hardcopy? |
| :-: | :--- | :--- | :--- | :---: | :---: |
| [ ] | **Rule 10 Division 8** | Assembly — Theaters, Auditoriums, Convention Halls, Restaurants (`ASSEMBLY`) | `LH` *(verify stage/back-of-house OH1/OH2)* | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 9** | Educational — Schools, Universities, Academies (`EDUCATIONAL`) | `LH` *(verify labs/workshops OH1)* | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 10** | Day Care Facilities — Nurseries, Child Care Centers (`DAY_CARE`) | `LH` | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 11** | Health Care — Hospitals, Nursing Homes, Medical Centers (`HEALTH_CARE`) | `LH` *(verify utility/storage rooms)* | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 12** | Residential Board & Care — Assisted Living, Group Homes (`RESIDENTIAL_BOARD_AND_CARE`) | `LH` | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 13** | Detention & Correctional Facilities (`DETENTION_AND_CORRECTIONAL`) | `LH` | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 14** | Residential / Hotel / Condominium / Apartment / Dormitory (`RESIDENTIAL_HOTEL_APARTMENT`) | `LH` *(verify podium parking OH1)* | `30 min` | `verified: false` |
| [ ] | **Rule 10 Division 15** | Mercantile — Shopping Malls, Department Stores, Supermarkets (`MERCANTILE`) | `OH2` | `90 min` | `verified: false` |
| [ ] | **Rule 10 Division 16** | Business / BPO / IT Park / Commercial Office & Parking Podium (`BUSINESS_BPO_OFFICE`) | `OH1` *(verify office areas LH vs. parking/storage OH1)* | `90 min` | `verified: false` |
| [ ] | **Rule 10 Division 17** | Industrial / General Manufacturing / Processing Plant (`INDUSTRIAL_FACTORY`) | `OH2` *(verify Extra Hazard processes EH1/EH2)* | `90 min` | `verified: false` |
| [ ] | **Rule 10 Division 18** | Storage / High-Piled Warehouse `> 3.66 m / 12 ft` (`STORAGE_WAREHOUSE`) | `STORAGE_OVER_12FT` *(triggers Tier 1 `BLOCK`)* | `120 min` | `verified: false` |

### 5.3 PME Pre-Submittal Audit Sign-Off Block

```text
Project Title          : __________________________________________________
CTHUGHA Engine Version : 1.0.0
Standards Edition Hash : (copy from Proof Tab 3 or PDF Header) ____________
Project Input Hash     : (copy from Proof Tab 3 or PDF Header) ____________
Printed BFP RA 9514 RIRR (2019) Clauses Verified?  [ ] Yes   [ ] No (Pending)
Standpipe Combined Demand (NFPA 14 / §10.2.6.6) Checked Separately? [ ] Yes [ ] N/A
Prepared by (PME)      : __________________________________________________
PRC License No.        : ______________________  PTR No.: _________________
Date                   : ______________________  Signature: _______________
```

---

## 6. Tier 2 Exact-Network & Equipment Engineering Guide (`GM-29` – `GM-36`)

> **PRELIMINARY DESIGN & FEASIBILITY — NOT FOR PERMIT SUBMITTAL (`GM-24`)**  
> Tier 2 replaces Tier 1's preliminary `×1.20` fitting and `+10.0 psi` valve heuristics with explicit tree-network fittings, manufacturer valve $\Delta P(Q)$ curves, Darcy-Weisbach antifreeze friction, velocity pressure $P_v$, iterative segment auto-sizing, NFPA 14 combined standpipes, multi-test municipal envelopes, pump NPSHa/NPSHr verification, NFPA 22 rectangular cistern geometry, and Extended Coverage / Residential sprinkler curves. Tier 3 2.5D spatial collision checking and Tier 4 Hardy Cross gridded/looped solvers remain outside Tier 2 scope.

### 6.1 Progressive Disclosure & Schema Migration (`GM-29`, `GM-36`)
- **UI Access**: Expand **Input Level 2 (`Advanced Engineering Defaults`)** $\to$ **Tier 2 Exact-Network & Equipment Modules** (`[data-testid="tier2-modules-drawer"]`), which houses 5 sub-tabs (`Network & Valves`, `Standpipe`, `Suction & Cistern`, `Fluid & Darcy / Pv`, `Curves & Municipal`). Cold load preserves all Tier 1 anti-cockpit limits ($\le 7$ L1 controls, 0 conditional fields, collapsed L2/Tier 2 drawers).
- **Schema Portability**: Tier 2 exports emit `schemaVersion: 2`. Legacy `schemaVersion: 1` `.afss.json` files are deterministically upgraded on import (`v1-to-v2`) with zero mutation of canonical US Customary hydraulics.

### 6.2 Exact Tree DAG Modeling & NFPA 13 Table 28.2.3.1.1 Fittings (`GM-01`, `GM-33`)
1. **Materialized Tree DAG (`Network & Valves` Sub-Tab)**:
   - Click **`Seed Graph from Idealized Tree`** to convert the end-fed idealized tree into an editable directed acyclic graph (`network.kind = 'graph'`).
   - Every directed edge (`fromNodeId → toNodeId`) must form a single-root acyclic tree flowing toward `RISER_BASE` / `SUPPLY`; cycles or multi-outgoing looped nodes trigger `BLOCK_GRAPH_NOT_A_TREE`.
   - At converging junctions, the highest downstream subtree pressure governs ($P_{t,v} = \max_i P_{v,\min}^{(i)}$) and non-controlling subtrees scale via $Q_i = K_{\text{sub},i}\sqrt{P_{t,v}}$ (or $\sqrt{P_{n,v}}$ with $P_v$).
   - **Expanded Pipe Catalog**: Supports `Black Steel Sch 40/10`, `Galvanized Sch 40`, `CPVC SDR 13.5` (wet LH/OH, max `3"`), `Copper Type K/L/M` (ASTM B88, $C=150$), `Cement-Lined Ductile Iron` (AWWA C151/C104, $C=140$), and `HDPE DR 11` (AWWA C906, $C=150$).
2. **Exact Fitting Equivalent Lengths (`NFPA 13 Table 28.2.3.1.1` & `§28.2.3.2`)**:
   - Assigning per-edge fittings (e.g., `ELBOW_90`, `TEE_BRANCH`, `GATE_VALVE`) switches `fittingLengthSource` to `EXACT_TABLE` and computes adjusted equivalent length:
     $$L_{e,\text{adj}} = \sum_{j} n_j \cdot L_{e,\text{Sch40,C120}}(j, D_{\text{nom}}) \cdot \left(\frac{C}{120}\right)^{1.85} \cdot \left(\frac{d_{\text{actual}}}{d_{\text{Sch40}}}\right)^{4.87}$$

### 6.3 Manufacturer Valve $\Delta P(Q)$ Curves & Iterative Pipe Auto-Sizing (`GM-30`, `GM-33`)
1. **Manufacturer Valve & Backflow Curves (`VALVE_CURVE`)**:
   - Select riser assemblies (`RPZ_BACKFLOW`, `WET_ALARM_CHECK`, `DCVA_BACKFLOW`, `DRY_PIPE_VALVE`, `BUTTERFLY_OSY_CONTROL`, `BASKET_STRAINER`) or assign per-edge `valveCurveId` in the DAG table.
   - Piecewise-linear interpolation of `(flowGpm, lossPsi)` breakpoints automatically replaces Tier 1's flat `+10.0 psi` valve heuristic (`riserValveAllowancePsi = sum(riserValveLosses)`).
2. **Iterative Per-Segment Pipe Auto-Sizer**:
   - Enable **`Auto-Size Unlocked Pipes`** in graph mode to monotonically size unlocked edges (`isSizeLocked === false`, up to `10` passes) against velocity targets: **Branch $\le 20.0\text{ ft/s}$**, **Cross Main $\le 12.0\text{ ft/s}$**, **Feed Main & Riser $\le 10.0\text{ ft/s}$**, respecting material catalog size caps while leaving locked segments untouched.

### 6.4 Darcy-Weisbach Antifreeze Friction & Velocity Pressure $P_v$ (`GM-32`, `GM-33`)
1. **Darcy-Weisbach & Antifreeze Fluid Presets (`Fluid & Darcy / Pv` Sub-Tab)**:
   - Choose `Darcy-Weisbach (Colebrook-White / Antifreeze)` with presets `WATER_68F`, `PROPYLENE_GLYCOL_38PCT_20F`, `GLYCERIN_48PCT_20F`, or `CUSTOM` ($\rho$ and $\mu$).
   - Evaluates $\Delta P_f = 0.000216 \cdot f \cdot \rho \cdot (L + L_e) \cdot Q^2 / d^5$ via laminar flow ($64/\text{Re}$ for $\text{Re} < 2000$) or Colebrook-White iteration, plus fluid-density static head $\Delta P_{\text{elev}} = (\rho / 144.0)\cdot (z_{\text{from}} - z_{\text{to}})$.
   - **NFPA 13 §28.2.2.1.3 Guardrail**: Selecting `antifreezeVolumeGal > 40 gal` (`151.4 L`) under Hazen-Williams triggers `BLOCK_ANTIFREEZE_REQUIRES_DARCY` until switched to Darcy-Weisbach.
2. **Velocity Pressure $P_v$ (`NFPA 13 §28.2.3`)**:
   - Enabling **`Include Velocity Pressure Pv`** computes $P_v = 0.001123 \, Q^2 / d^4$ and solves normal pressure $P_n = P_t - P_v$ feeding $q = K\sqrt{P_n}$ iteratively to $|\Delta P_n| < 10^{-6}\text{ psi}$ (clamping remote head $P_{n,1} \ge 7.0\text{ psi}$). Output Layer 3 highlights $P_n$ vs. $P_t$.

### 6.5 NFPA 14 Combined Standpipe Demand (`GM-31`)
- In the **`Standpipe`** sub-tab, enable `Class I` or `Class III` combined standpipe demand (`NFPA 14 / RA 9514 §10.2.6.6`), clearing `WARN_STANDPIPE_NOT_INCLUDED_TIER1`:
  - **Flow**: $Q_{\text{sp}} = 500 + 250 \cdot \max(0, N_{\text{sp}} - 1)\text{ gpm}$, capped at `1,000 gpm` (fully sprinklered, NFPA 14 §7.10.1.1.5) or `1,250 gpm` (partially sprinklered).
  - **Base Pressure**: $P_{\text{sp,base}} = P_{\text{outlet}} + 0.433 \, H_{\text{sp}} + \Delta P_{f,\text{sp}}$ (default $P_{\text{outlet}} = 100\text{ psi}$ / `6.90 bar`).
  - **Governing Rule (`NFPA 14 §7.10.1.3.1`)**: Fully sprinklered buildings use $\max(\text{sprinkler+hose}, \text{standpipe})$; partially sprinklered buildings add sprinkler + standpipe flow. Cistern duration uses $\max(t_{\text{sprinkler}}, 30\text{ min})$.

### 6.6 Multi-Test Municipal Supply, Pump NPSHa vs. NPSHr & NFPA 22 Cistern $L \times W \times H$ (`GM-34`)
1. **Multi-Test Municipal Lower Envelope (`Curves & Municipal` Sub-Tab)**:
   - Add extra hydrant flow tests to evaluate the conservative lower-envelope pressure $P_{\text{avail}}(Q) = \min_i P_{\text{supply},i}(Q)$; every test must satisfy $P_{R,i} < P_{S,i}$ (else `BLOCK_MUNICIPAL_PR_GTE_PS`).
2. **Pump Suction NPSHa vs. NPSHr (`Suction & Cistern` Sub-Tab)**:
   - At $150\%$ rated pump flow, computes $\text{NPSHa}_{\text{ft}} = (P_{\text{atm}} - P_{\text{vapor}})\times 2.31 + h_{\text{static,ft}} - h_{f,\text{suction,ft}}$ against NFPA 20 generic `NPSHr` (or custom override) plus a `2.0 ft` safety margin:
     - $\text{NPSHa} < \text{NPSHr} + 2.0\text{ ft} \implies$ `WARN_NPSH_CAVITATION_RISK`
     - $\text{NPSHa} \le 0 \implies$ `BLOCK_NPSH_NON_POSITIVE`
3. **NFPA 22 Rectangular Cistern $L \times W \times H$ & Vortex Plate**:
   - Auto-sizes concrete tank plan dimensions from effective volume using $L:W$ ratio (default `2.0:1`) and effective depth $H_{\text{eff}}$ (default `3.0 m` / `9.84 ft`), adding freeboard $\max(\text{freeboard\%}\cdot H_{\text{eff}}, 1.0\text{ ft})$, `1.0 ft` suction dead zone, and anti-vortex plate minimum width $\ge \max(2 D_{\text{suction}}, 12\text{ in})$ (`NFPA 22 §14.2.13`).

### 6.7 Extended Coverage & Residential Sprinkler Curves (`GM-35`)
- In **`Curves & Municipal`** sub-tab (`sprinklerCurveMode`):
  - **`EXTENDED_COVERAGE` (`NFPA 13 Table 11.2.2.1.2`, `§19.2.3.2.5`)**: Permitted for `LH`, `OH1`, `OH2` (`EH1`/`EH2` triggers `BLOCK_EC_UNSUPPORTED_HAZARD`) up to `20 × 20 ft` (`400 ft²`), enforces $N = \max(5, \lceil A_d / A_s \rceil)$ operating heads and listed minimum per-head flows by hazard/spacing (`20×20`: LH $\ge 40$, OH1 $\ge 60$, OH2 $\ge 80\text{ gpm}$ at $P_1 \ge 7.0\text{ psi}$), and emits `WARN_EC_K_FACTOR_LOW` if $K < 11.2$ in OH (or $K < 5.6$ in LH).
  - **`RESIDENTIAL` (`NFPA 13 §19.4.1`, `§19.4.2`)**: Permitted on wet-pipe `LH` dwelling units (`BLOCK_RESIDENTIAL_REQUIRES_WET_LH` otherwise), designing up to $N = \min(4, \max(1, N_{\text{comp}}))$ compartment sprinklers with $q_1 = \max(0.10 \cdot A_s, 13.0\text{ gpm}, K\sqrt{7.0})$, `100 gpm` hose allowance, and `30 min` default duration.

---

## 7. Tier 3: 2.5D Interactive Top-View Layout Canvas, Spatial Red-Flag Engine & Sprinkler Recommender (`v3.0.0`)

### 7.1 Workspace Switcher & Progressive Disclosure (`GM-37`, `GM-42`)
- **Zero-Clutter Cold Load Preserved**: CTHUGHA opens in **`Form & Verdict`** mode (`workspace-mode-form`) with all Tier 2/3 spatial controls cleanly separated until activated.
- Switch to the interactive **2.5D Top-View Canvas** anytime via **`2.5D Layout Canvas`** (`workspace-mode-canvas`) in the top bar or **`Open in 2.5D Canvas`** inside the Tier 2 `Network DAG` drawer. Return cleanly via **`← Back to Form & Verdict`** (`btn-back-to-form`).

### 7.2 2.5D Node/Pipe Geometry & Underlay Calibration (`GM-38`, `GM-39`)
- **True 3D Vector Lengths**: Every node carries `(x, y, z)` coordinates (plan coordinates + ceiling/floor elevation). With `use3DGeometryLength` enabled (default on canvas), pipe segment lengths auto-compute from $L_{3D} = \sqrt{\Delta x^2 + \Delta y^2 + \Delta z^2}$ and vertical elevation head follows $\Delta P_{\text{elev}} = 0.433\,\Delta z_{\text{ft}}$.
- **Snap-to-Grid & Vertical Badges**: Toggle **`Standard`** (`0.50 m` / `1.0 ft`), **`Fine`** (`0.25 m` / `0.5 ft`), or **`Freehand`** snap, inspect live vertical riser/drop badges (`↑ +...` / `↓ -...`), nominal diameter callouts, and flow direction arrows.
- **Optional Plan Underlay**: Click **`Underlay`** (`btn-canvas-underlay`) to load a client-side `PNG`/`JPG`/`SVG` architectural plan with opacity slider and scale calibration (no network upload).

### 7.3 Automatic Fitting, Reducer & Spatial Red-Flag Engines (`GM-40`)
- **Node-Angle & Reducer Detector**: Automatically resolves 3D vector deflection angles at nodes (`22.5°–67.5°` $\to$ 45° Elbow, `> 67.5°` $\to$ 90° Elbow, branch junctions $\to$ Tee Through/Branch) and inserts `CONCENTRIC` or `ECCENTRIC` reducer callouts on diameter transitions when `autoDetectFittings` is enabled.
- **Real-Time Spatial Red-Flag Engine (`NFPA 13 §10.2.5`)**: Evaluates active sprinkler coordinates against compartment room boundaries and adjacent operating heads (`>= 6 ft` head-to-head anti-cold-soldering, `<= S_max` spacing, `4 in <= d_wall <= S_max/2` perimeter clearance, `As <= max coverage`), highlighting violations directly on the canvas and issuing `WARN_SPATIAL_RED_FLAGS`.

### 7.4 Sprinkler Recommender Matrix & Equipment Nodes (`GM-41`, `GM-42`)
- **Sprinkler Recommender Card**: Always available in L2/Outputs using NFPA 13 Table 7.2.4.1 ambient temperature presets (`155°F` Ordinary through `360°F` Extra High) and ceiling construction (`PENDENT`, `UPRIGHT`, `SIDEWALL`). High-piled `> 12 ft` storage or ceilings `> 30 ft` surface a clear **`ESFR / CMSA — Tier 4 Deferred`** advisory pill (`tier4Advisory: true`) while hydraulic `solve()` safely remains `BLOCK` (`Tier 4`).
- **Equipment Nodes Synced to Verdict & PDF**: Place visual **`Standpipe Valve`** (`STANDPIPE_OUTLET`), **`Pump Room`** (`PUMP_ROOM`), and **`Cistern`** (`CISTERN`) nodes directly on the 2.5D plan; counts and elevations sync live to L2 Dashboard equipment cards and Sections `6E`–`6G` of the PDF engineering submittal.

## 8. Tier 4 Gridded/Looped Matrix, High-Piled Storage, Multi-Pump/PRV, BOQ & Permit Submittal Suite (`v4.0.0`)

Tier 4 lives under **L2 -> Tier 4 Gridded Matrix, Storage, Multi-Pump & Permit Suite** (collapsed by default so cold load preserves zero table bloat):

### 8.1 Newton-Raphson Gridded Solver & Peaking (`GM-43`)
- Select **`gridded`** layout with an explicit Graph (or click **Seed Closed 2-Loop Gridded Network**) to solve looped networks via Global Gradient Newton-Raphson matrix (`|dP| <= 1e-5 psi`, `|sumQ| <= 1e-4 gpm`, automated NFPA 13 §28.2.4.4 branch-shift peaking check). Enabling **Cost-Aware Loop Pipe Optimization** performs velocity-constrained downsizing using `pipes.json` `relativeCostPerFt`.

### 8.2 High-Piled / Rack Storage (`GM-44`)
- Toggle **Enable High-Piled / Rack Storage Mode** (`CMDA`, `CMSA`, `ESFR` up to `45 ft` ceiling across `Class I-IV` & `Group A Plastics`) to evaluate NFPA 13 Ch. 20–23 ceiling-only storage demand and cleanly lift `BLOCK_STORAGE_OVER_12FT` / `BLOCK_CEILING_OVER_30FT`.

### 8.3 Parallel Multi-Pump Staging, Drivers, Churn Relief & High-Rise PRVs (`GM-45`)
- Configure `1–4` parallel duty pumps (+ N+1 standby) for large industrial/storage flows (`> 5,000 gpm`), Electric (`BHP`, `kW`, `FLA @ 460V`, `LRC kVA`) or Diesel (`BHP`, UL-142 fuel tank), NFPA 20 §4.20 churn relief sizing, and High-Rise PRV zoning (`<= 175 psi` working pressure per zone).

### 8.4 BOQ, Hanger/Seismic Exports & Local-First Project Library (`GM-46`, `GM-48`)
- Open Proof Tab **BOQ, Hangers & Seismic** to inspect itemized sprinkler/pipe/fitting/reducer/valve schedules + NFPA 13 Ch. 17–18 hanger counts and seismic lateral bracing loads (`Fpw = Cp * Wp`) and download **BOQ CSV**, **Excel XML (.xls)**, and **Hangers & Seismic JSON**.
- Use **Project Library** (`IndexedDB` + `localStorage` fallback, `LocalOnlyCloudSyncAdapter` seam) to save, rename, duplicate, load, and delete projects locally with deterministic `v1 -> v2 -> v3 -> v4` migration.

### 8.5 Strict 6-Part Permit Submittal Gate (`GM-47`)
- **`PERMIT SUBMITTAL CALCULATION — NFPA 13 / BFP COMPLIANT`** unlocks on both TopBar and PDF Header/Footer (with warning watermark suppression) **only** when all 6 checks pass simultaneously: (1) explicit Graph, (2) zero `HEURISTIC` assumptions/steps, (3) zero `BLOCK` or spatial red-flag violations, (4) non-empty PME Name & PRC License No., (5) PME RA 9514 attestation checked, and (6) gridded convergence + peaking verified when `layout = "gridded"`.



