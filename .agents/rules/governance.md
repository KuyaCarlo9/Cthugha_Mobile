# CTHUGHA 4-Axis Edit-Access Governance Rules (`GM-14`, `GM-15`, `GM-16`, `GM-28`)

Every path in the CTHUGHA repository is governed by the **4-Axis Edit-Access Governance Matrix** defined in `MASTER_PLAN.md` §3.1–§3.3 and enforced automatically by `scripts/check-governance.ts` and `scripts/check-engine-purity.ts`.

---

## 1. The 4-Axis Governance Matrix (`L0` .. `L3`)

| Governance Level | Axis 1: Path Scope | Axis 2: Edit Authority | Axis 3: Pre-Edit Ritual | Axis 4: Mandatory Verification Gate |
| :--- | :--- | :--- | :--- | :--- |
| **`L0-LOCKED`**<br>*(Physics & Standards Core)* | • `/src/engine/**`<br>• `/src/data/standards/**`<br>• `/tests/golden/**` (`GM-16`) | **Locked against autonomous agent edits.** May only be created or modified during an active user-authorized `UNLOCK L0` window (`GM-15`). | 1. Explicit user token: `UNLOCK L0 <path1,path2,...\|BOOTSTRAP-Tn> GM-xx`<br>2. Matching `GM-xx` row in `MASTER_PLAN.md` §0.1<br>3. Golden test authored **first (red)** in `/tests/golden/` before engine/standards change. | 1. `npm run typecheck`<br>2. `npm run test:golden`<br>3. `npm run test:property`<br>4. `npm run check:engine-purity`<br>5. `npm run check:governance` |
| **`L1-GRILL-ME`**<br>*(Contracts, Catalogs, Governance & E2E Gates)* | • `/src/schema/**`<br>• `/src/data/catalogs/**`<br>• `/scripts/**`<br>• `/e2e/**` (`GM-16`)<br>• `MASTER_PLAN.md` (`GM-28`)<br>• `.agents/rules/**`, `.github/workflows/**`, `CODEOWNERS` (`GM-28`) | Agent may edit **only after** completing a `/grill-me` clarification turn or explicit user instruction tied to `GM-xx`. | 1. Run `/grill-me` clarification turn with user<br>2. Record locked decision as `GM-xx` in `MASTER_PLAN.md` §0.1<br>3. Reference `GM-xx` in commit / PR summary. | 1. `npm run typecheck`<br>2. `npm run test:unit`<br>3. `npm run test:golden`<br>4. `npm run test:e2e`<br>5. `npm run check:governance` |
| **`L2-GUARDED`**<br>*(State, Features, Export, Unit/Property Tests & Root Configs)* | • `/src/store/**`<br>• `/src/features/**`<br>• `/src/export/**`<br>• `/tests/unit/**`, `/tests/property/**` (`GM-16`)<br>• `package.json`, `pnpm-lock.yaml`, `tsconfig*.json`, `vite.config.ts`, `vitest.config.ts`, `playwright.config.ts`, `biome.json`, `index.html`, `src/main.tsx`, `src/App.tsx`, `src/vite-env.d.ts` (`GM-28`)<br>• *Default fallback for any unmapped path* | Autonomous agent edits permitted within task scope. | Verify change does not mutate `L0-LOCKED` or `L1-GRILL-ME` contracts; provide concise diff summary. | 1. `npm run lint`<br>2. `npm run typecheck`<br>3. `npm run test:unit`<br>4. `npm run test:golden`<br>5. `npm run test:e2e` |
| **`L3-OPEN`**<br>*(Presentational UI Primitives, Styles & Static Docs)* | • `/src/components/ui/**`<br>• `/src/styles/**`<br>• `/public/**`, `/docs/**` (`GM-28`) | Unrestricted autonomous agent and developer edits. | Must remain stateless/presentational and respect the anti-cockpit $\le 7$ Input Level 1 control group cap (`GM-18`). | 1. `npm run lint`<br>2. `npm run typecheck`<br>3. `npm run test:e2e:smoke` |

---

## 2. `UNLOCK L0` Token Ritual & Bootstrap Lifecycle (`GM-15`)

1. **Zero Autonomous L0 Mutation**:
   * Never modify `/src/engine/**`, `/src/data/standards/**`, or `/tests/golden/**` unless the user has explicitly issued an `UNLOCK L0` token or `.agents/unlock-token.json` has `"active": true` with a valid token.
2. **Token Grammar**:
   ```text
   UNLOCK L0 <path1,path2,...|BOOTSTRAP-T1|BOOTSTRAP-T2|BOOTSTRAP-T3|BOOTSTRAP-T4> GM-<number>
   ```
3. **Bootstrap Lockout After Release Tags (`v1.0.0` & `v2.0.0`)**:
   * `UNLOCK L0 BOOTSTRAP-T1 GM-15` is valid **only** prior to the `v1.0.0` git release tag (`git tag -l "v1.0.0"` must be empty). Once `v1.0.0` is tagged, `scripts/check-governance.ts` permanently rejects `BOOTSTRAP-T1`.
   * `UNLOCK L0 BOOTSTRAP-T2 GM-15` is valid **only** prior to the `v2.0.0` git release tag (`git tag -l "v2.0.0"` must be empty). Once `v2.0.0` is tagged, `scripts/check-governance.ts` permanently rejects `BOOTSTRAP-T2`.
   * Before tagging each Tier release (`v1.0.0`, `v2.0.0`, etc.), `.agents/unlock-token.json` must be cleared or deactivated (`"active": false`).
4. **Post-Release `L0_PATCH_OPEN` Co-Modification Rule**:
   * After `v1.0.0`, any `UNLOCK L0` patch modifying `/src/engine/**` or `/src/data/standards/**` must enumerate the exact target paths and co-modify `/tests/golden/**` (red-before-green test update).
5. **Engine Purity Invariant (`scripts/check-engine-purity.ts`)**:
   * Files under `/src/engine/**` may **only** import from `/src/engine/`, `/src/schema/`, or `/src/data/`.
   * Any import of `react`, `zustand`, `node:*`, `fs`, `crypto`, or reference to browser globals (`window`, `document`, `localStorage`) is strictly forbidden and fails CI.

---

## 3. `/grill-me` `L1-GRILL-ME` Ritual (`GM-14`)

1. Before modifying any `L1-GRILL-ME` file (`/src/schema/**`, `/src/data/catalogs/**`, `/scripts/**`, `/e2e/**`, `MASTER_PLAN.md`, `.agents/rules/**`, `.github/workflows/**`, `CODEOWNERS`), align design decisions with the user via `/grill-me` (or follow an explicit user specification tied to `MASTER_PLAN.md` Decision Ledger entries `GM-01`..`GM-42`).
2. Ensure every locked decision is recorded in `MASTER_PLAN.md` §0.1 (`GM-01`..`GM-42`) and every source transcript discrepancy is recorded in `MASTER_PLAN.md` §0.2 (`ERR-01`..`ERR-06`).
3. Note: `.agents/unlock-token.json` is classified as a **transient** governance artifact and is excluded from `L1-GRILL-ME` diff triggering so token cleanup never deadlocks.

---

## 4. Mandatory Verification Commands

Run these commands to verify compliance across all governance gates:

```bash
# 1. 4-Axis Governance & Decision Ledger Audit
npm run check:governance

# 2. L0 Engine Import & Global Purity Audit
npm run check:engine-purity

# 3. TypeScript Strict Typecheck
npm run typecheck

# 4. L0 Golden Benchmark Suite (GLD-01..GLD-16)
npm run test:golden

# 5. L2 Unit Test Suite (Schema, Store, Formatters, Migrations)
npm run test:unit

# 6. L2 Property-Based Invariant Suite (fast-check)
npm run test:property

# 7. Production Bundle Build
npm run build

# 8. L1 Playwright E2E Release Gates (E2E-01..E2E-14)
npm run test:e2e
```
