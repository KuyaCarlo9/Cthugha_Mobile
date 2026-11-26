import { expect, test } from "@playwright/test";

test.describe("E2E-11: Tier 2 Tree DAG Editor, Table 28.2.3.1.1 Fittings, Valve Curves & Auto-Sizer", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.clear();
    });
    await page.goto("/");
  });

  test("preserves cold-load anti-cockpit cap, then seeds DAG graph, applies ELBOW_90 + RPZ valve curve + auto-sizer", async ({
    page,
  }) => {
    // 1. Cold load anti-cockpit cap (E2E-01 preserved in Tier 2)
    await expect(page.getByTestId("input-level-1").locator('[data-testid^="l1-control-"]')).toHaveCount(7);
    await expect(page.getByTestId("l1-conditional-field")).toHaveCount(0);
    await expect(page.getByTestId("input-level-2-drawer")).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("table td")).toHaveCount(0);

    const isMobile = await page.getByTestId("split-workspace-mobile").isVisible();

    // 2. Open L2 drawer -> Tier 2 Modules Drawer (Network & Valves tab active by default)
    await page.getByTestId("toggle-l2-drawer").click();
    await expect(page.getByTestId("toggle-tier2-drawer")).toHaveAttribute("aria-expanded", "false");
    await page.getByTestId("toggle-tier2-drawer").click();
    await expect(page.getByTestId("toggle-tier2-drawer")).toHaveAttribute("aria-expanded", "true");

    // 3. Seed Graph from Idealized Tree
    await page.getByTestId("btn-seed-graph").click();
    await expect(page.getByTestId("graph-edge-table")).toBeVisible();
    await expect(page.getByTestId("btn-seed-graph")).toBeDisabled();

    // 4. Add ELBOW_90 fitting to E_BR_1_1, undersize E_FM_1 to 1", enable RPZ_BACKFLOW & Auto-Sizer
    await page.getByTestId("btn-add-elbow-E_BR_1_1").click();
    await page.getByTestId("select-edge-nominal-E_FM_1").selectOption("1");
    await page.getByTestId("checkbox-riser-valve-RPZ_BACKFLOW").check();
    await page.getByTestId("checkbox-auto-size-edges").check();

    // 5. Switch to Verdict tab on mobile and inspect Layer 2 + Layer 3 outputs
    if (isMobile) {
      await page.getByTestId("mobile-tab-verdict").click();
    }

    const valveAutoVerdict = page.getByTestId("tier2-valve-autosizer-verdict");
    await expect(valveAutoVerdict).toBeVisible();
    await expect(valveAutoVerdict).toContainText("VALVE_CURVE");
    await expect(valveAutoVerdict).toContainText("RPZ Backflow Preventer");
    await expect(valveAutoVerdict).toContainText("Auto-Sizer: Converged");
    await expect(valveAutoVerdict).toContainText(/[1-9]\d* edge\(s\) resized/);

    // Verify manufacturer valve curve replaced Tier 1 flat +10 psi heuristic in Assumptions Ledger
    const valveAssumption = page.getByTestId("assumption-pill-RISER_VALVE_ALLOWANCE");
    await expect(valveAssumption).toContainText("[CODE DEFAULT]");
    await expect(valveAssumption).toContainText("valve-curve");
    await expect(valveAssumption).not.toContainText("[HEURISTIC]");

    // Verify EXACT_TABLE fitting equivalent length in Layer 3 Hydraulic Table
    await page.getByTestId("tab-btn-hydraulic-table").click();
    const hydTable = page.getByTestId("tab-hydraulic-table");
    await expect(hydTable).toBeVisible();
    await expect(hydTable).toContainText("E_BR_1_1");
    await expect(hydTable).toContainText("EXACT_TABLE");

    // Verify Auto-Sizer summary in Layer 3 Pipe Schedule tab
    await page.getByTestId("tab-btn-pipe-schedule").click();
    await expect(page.getByTestId("auto-sizer-summary")).toContainText("E_FM_1");
  });
});
